/**
 * Рабочая среда разработчика на сервере: настоящие файлы на диске, терминал,
 * долгие процессы (dev-сервер), git, тесты, секреты.
 *
 * Всё под /api/workspace/:projectId и только для вошедшего пользователя:
 * у каждого свой каталог data/ws/<userId>/<projectId>. Пути проверяются,
 * наружу из каталога не выйти. Команды — только если PANEL_WS_EXEC не '0'
 * (на публичном сервере с чужими пользователями выполнение лучше отключить).
 */
import type { FastifyInstance } from 'fastify';
import { spawn, execFile } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  rmSync,
  renameSync,
  statSync
} from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { verifyToken } from './auth.js';
import { githubConsoleEnv } from './github.js';

const DATA_ROOT = process.env.PANEL_WS_DIR ?? resolve(process.cwd(), 'data', 'ws');
const EXEC_ENABLED = process.env.PANEL_WS_EXEC !== '0';

interface Issue {
  path: string;
  line?: number;
  col?: number;
  level: 'error' | 'warning';
  message: string;
}

function relPath(raw: unknown): string | null {
  let s = String(raw ?? '').trim().replace(/\\/g, '/');
  if (!s) return null;
  if (/^[a-zA-Z]:/.test(s)) return null;
  s = s.replace(/^(\.\/)+/, '').replace(/^\/+/, '');
  const out: string[] = [];
  for (const p of s.split('/')) {
    if (!p || p === '.') continue;
    if (p === '..') return null;
    if (/[<>:"|?*\u0000-\u001f]/.test(p)) return null;
    out.push(p);
  }
  return out.length ? out.join('/') : null;
}

function safeId(raw: unknown): string | null {
  const s = String(raw ?? '').trim();
  return /^[a-zA-Z0-9_-]{1,80}$/.test(s) ? s : null;
}

function inDir(base: string, rel: string): string | null {
  const abs = resolve(base, rel);
  if (abs === base || abs.startsWith(base + sep)) return abs;
  return null;
}

function stripAnsi(s: string): string {
  return s.replace(/\u001b\[[0-9;]*m/g, '');
}

function parseIssues(text: string): Issue[] {
  const out: Issue[] = [];
  const seen = new Set<string>();
  const clean = stripAnsi(text);
  const add = (path: string, line: number, col: number, level: string, message: string) => {
    const key = path + ':' + line + ':' + message;
    if (seen.has(key) || out.length >= 80) return;
    seen.add(key);
    out.push({ path, line, col, level: level === 'error' ? 'error' : 'warning', message: message.trim().slice(0, 240) });
  };
  for (const m of clean.matchAll(/^(.+?)\((\d+),(\d+)\):\s+(error|warning)\s+(.+)$/gm)) {
    add(m[1].trim(), Number(m[2]), Number(m[3]), m[4], m[5]);
  }
  for (const m of clean.matchAll(/^(.+?):(\d+):(\d+):\s+(error|warning)\s+(.+)$/gm)) {
    if (!m[1].includes(':')) add(m[1].trim(), Number(m[2]), Number(m[3]), m[4], m[5]);
  }
  return out;
}

function parseTestCases(text: string): { ok: boolean; name: string }[] {
  const out: { ok: boolean; name: string }[] = [];
  for (const raw of stripAnsi(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const tap = /^(ok|not ok)\s+\d+\s*-\s*(.+)$/.exec(line);
    if (tap) {
      out.push({ ok: tap[1] === 'ok', name: tap[2].trim().slice(0, 160) });
      continue;
    }
    const v = /^([✓✔✕✖×✗]|PASS|FAIL|passed|failed)\s+(.+)$/.exec(line);
    if (v) {
      const ok = v[1] === '✓' || v[1] === '✔' || v[1] === 'PASS' || v[1] === 'passed';
      out.push({ ok, name: v[2].trim().slice(0, 160) });
    }
    if (out.length >= 200) break;
  }
  return out;
}

interface RunOut {
  ok: boolean;
  code: number | null;
  signal: string | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
  truncated: boolean;
}

const OUT_CAP = 150000;

/** Запускает команду в оболочке и возвращает вывод, код и время. */
function runCmd(cmd: string, cwd: string, env: NodeJS.ProcessEnv, timeoutMs: number): Promise<RunOut> {
  return new Promise((resolveP) => {
    const started = Date.now();
    const isWin = process.platform === 'win32';
    let child: ReturnType<typeof spawn>;
    try {
      child = isWin
        ? spawn('cmd.exe', ['/d', '/s', '/c', cmd], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
        : spawn('/bin/sh', ['-lc', cmd], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    } catch (e) {
      resolveP({ ok: false, code: -1, signal: null, stdout: '', stderr: String((e as Error)?.message || e), durationMs: 0, timedOut: false, truncated: false });
      return;
    }
    let out = '';
    let err = '';
    let truncated = false;
    let timedOut = false;
    let done = false;
    const killTree = (sig: NodeJS.Signals) => {
      try {
        if (!isWin && child.pid) process.kill(-child.pid, sig);
        else child.kill(sig);
      } catch {
        /* уже вышли */
      }
    };
    const timer = setTimeout(() => {
      timedOut = true;
      killTree('SIGTERM');
      setTimeout(() => killTree('SIGKILL'), 1500);
    }, Math.max(500, timeoutMs));
    child.stdout?.on('data', (d: Buffer) => {
      if (out.length < OUT_CAP) out += d.toString('utf8');
      else truncated = true;
    });
    child.stderr?.on('data', (d: Buffer) => {
      if (err.length < OUT_CAP) err += d.toString('utf8');
      else truncated = true;
    });
    const finish = (code: number | null, signal: string | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolveP({
        ok: code === 0 && !timedOut,
        code,
        signal,
        stdout: out.slice(0, OUT_CAP),
        stderr: err.slice(0, OUT_CAP),
        durationMs: Date.now() - started,
        timedOut,
        truncated
      });
    };
    child.on('error', (e: Error) => {
      err += '\n' + String(e?.message || e);
      finish(-1, null);
    });
    child.on('close', (code: number | null, signal: string | null) => finish(code, signal));
  });
}

function gitBin(): string {
  return 'git';
}

function runGit(cwd: string, args: string[], timeoutMs = 15000): Promise<{ ok: boolean; code: number; stdout: string; stderr: string }> {
  return new Promise((resolveP) => {
    execFile(
      gitBin(),
      args,
      {
        cwd,
        timeout: timeoutMs,
        maxBuffer: 2 * 1024 * 1024,
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: '0',
          GIT_AUTHOR_NAME: process.env.GIT_AUTHOR_NAME || 'Project Tor',
          GIT_AUTHOR_EMAIL: process.env.GIT_AUTHOR_EMAIL || 'tor@local',
          GIT_COMMITTER_NAME: process.env.GIT_COMMITTER_NAME || 'Project Tor',
          GIT_COMMITTER_EMAIL: process.env.GIT_COMMITTER_EMAIL || 'tor@local'
        }
      },
      (error, stdout, stderr) => {
        const code = error ? (typeof (error as { code?: unknown }).code === 'number' ? (error as { code: number }).code : 1) : 0;
        resolveP({ ok: !error, code, stdout: String(stdout ?? ''), stderr: String(stderr ?? '').slice(0, 4000) });
      }
    );
  });
}

interface ProcRec {
  id: string;
  user: string;
  pid: string;
  cmd: string;
  status: 'running' | 'exited' | 'stopped';
  exitCode: number | null;
  startedAt: number;
  logs: string[];
  child: ReturnType<typeof spawn>;
}

const PROCS = new Map<string, ProcRec>();
let procSeq = 1;

function listProcs(user: string, pid: string): ProcRec[] {
  return Array.from(PROCS.values()).filter((p) => p.user === user && p.pid === pid);
}

export function registerWorkspace(app: FastifyInstance): void {
  const requireAuth = async (req: any, reply: any): Promise<void> => {
    const header = String(req.headers.authorization ?? '');
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    const uid = token ? verifyToken(token)?.uid : null;
    if (!uid) {
      reply.code(401).send({ error: 'unauthorized' });
      return;
    }
    req.user = { id: uid };
  };

  const userRoot = (user: string) => resolve(DATA_ROOT, user.replace(/[^a-zA-Z0-9_-]/g, '_'));
  const secretsFile = (user: string) => resolve(userRoot(user), '_secrets.json');
  const readSecrets = (user: string): Record<string, string> => {
    try {
      const raw = JSON.parse(readFileSync(secretsFile(user), 'utf8'));
      if (!raw || typeof raw !== 'object') return {};
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(raw)) out[k] = String(v);
      return out;
    } catch {
      return {};
    }
  };
  const writeSecrets = (user: string, data: Record<string, string>) => {
    mkdirSync(userRoot(user), { recursive: true });
    writeFileSync(secretsFile(user), JSON.stringify(data, null, 2), 'utf8');
  };

  /** Каталог проекта: гарантированно существует и только внутри data/ws. */
  const projectDir = (user: string, rawPid: unknown): string | null => {
    const pid = safeId(rawPid);
    if (!pid) return null;
    const dir = resolve(userRoot(user), pid);
    try {
      mkdirSync(dir, { recursive: true });
    } catch {
      return null;
    }
    return dir;
  };

  const envFor = (user: string, pid: string): NodeJS.ProcessEnv => ({
    ...process.env,
    ...githubConsoleEnv(),
    ...readSecrets(user),
    PANEL_WORKSPACE: pid,
    FORCE_COLOR: '0',
    NO_COLOR: '1',
    CI: '1'
  });

  // ---- Дерево файлов ----
  app.get('/api/workspace/:pid/tree', { preHandler: requireAuth }, async (req: any, reply: any) => {
    const dir = projectDir(req.user.id, req.params.pid);
    if (!dir) return reply.code(400).send({ error: 'некорректный id проекта' });
    const entries: { path: string; dir: boolean; size: number }[] = [];
    const SKIP = new Set(['node_modules', '.git', '.DS_Store', '__pycache__', '.venv', 'dist', '.cache']);
    const walk = (abs: string, rel: string, depth: number) => {
      if (depth > 6 || entries.length >= 2000) return;
      let names: string[] = [];
      try {
        names = readdirSync(abs).sort((a, b) => a.localeCompare(b, 'ru'));
      } catch {
        return;
      }
      for (const name of names) {
        if (SKIP.has(name)) continue;
        const childAbs = resolve(abs, name);
        const childRel = rel ? rel + '/' + name : name;
        try {
          const st = statSync(childAbs);
          if (st.isDirectory()) {
            entries.push({ path: childRel, dir: true, size: 0 });
            walk(childAbs, childRel, depth + 1);
          } else if (st.isFile()) {
            entries.push({ path: childRel, dir: false, size: st.size });
          }
        } catch {
          /* пропускаем нечитаемое */
        }
      }
    };
    walk(dir, '', 0);
    return { ok: true, entries };
  });

  // ---- Файловые операции ----
  app.post('/api/workspace/:pid/fs', { preHandler: requireAuth }, async (req: any, reply: any) => {
    const dir = projectDir(req.user.id, req.params.pid);
    if (!dir) return reply.code(400).send({ error: 'некорректный id проекта' });
    const b = (req.body ?? {}) as Record<string, unknown>;
    const op = String(b.op ?? '');
    const rel = relPath(b.path);
    if (!rel) return reply.code(400).send({ error: 'некорректный путь' });
    const abs = inDir(dir, rel);
    if (!abs) return reply.code(400).send({ error: 'путь вне проекта' });
    try {
      if (op === 'read') {
        if (!existsSync(abs) || !statSync(abs).isFile()) return reply.code(404).send({ error: 'файл не найден' });
        const st = statSync(abs);
        if (st.size > 1024 * 1024) return reply.code(413).send({ error: 'файл больше 1 МБ' });
        return { ok: true, path: rel, content: readFileSync(abs, 'utf8') };
      }
      if (op === 'write') {
        const content = String(b.content ?? '');
        if (content.length > 2 * 1024 * 1024) return reply.code(413).send({ error: 'слишком большой файл' });
        mkdirSync(dirname(abs), { recursive: true });
        writeFileSync(abs, content, 'utf8');
        return { ok: true, path: rel, bytes: Buffer.byteLength(content) };
      }
      if (op === 'mkdir') {
        mkdirSync(abs, { recursive: true });
        return { ok: true, path: rel };
      }
      if (op === 'move') {
        const toRel = relPath(b.to);
        const toAbs = toRel ? inDir(dir, toRel) : null;
        if (!toRel || !toAbs) return reply.code(400).send({ error: 'некорректный путь назначения' });
        if (!existsSync(abs)) return reply.code(404).send({ error: 'источник не найден' });
        mkdirSync(dirname(toAbs), { recursive: true });
        renameSync(abs, toAbs);
        return { ok: true, from: rel, to: toRel };
      }
      if (op === 'delete') {
        rmSync(abs, { recursive: true, force: true });
        return { ok: true, path: rel };
      }
      return reply.code(400).send({ error: 'неизвестная операция: ' + op });
    } catch (e) {
      return reply.code(400).send({ error: String((e as Error)?.message || e) });
    }
  });

  // ---- Терминал: одна команда ----
  app.post('/api/workspace/:pid/exec', { preHandler: requireAuth }, async (req: any, reply: any) => {
    if (!EXEC_ENABLED) return reply.code(403).send({ error: 'Выполнение команд отключено на сервере (PANEL_WS_EXEC=0)' });
    const pid = safeId(req.params.pid);
    const dir = projectDir(req.user.id, pid);
    if (!dir || !pid) return reply.code(400).send({ error: 'некорректный id проекта' });
    const b = (req.body ?? {}) as Record<string, unknown>;
    const cmd = String(b.cmd ?? '').trim();
    if (!cmd) return reply.code(400).send({ error: 'пустая команда' });
    if (cmd.length > 4000) return reply.code(400).send({ error: 'слишком длинная команда' });
    const timeoutMs = Math.max(500, Math.min(120000, Number(b.timeoutMs) || 30000));
    const res = await runCmd(cmd, dir, envFor(req.user.id, pid), timeoutMs);
    return { ...res, issues: parseIssues(res.stdout + '\n' + res.stderr) };
  });

  // ---- Тесты ----
  app.post('/api/workspace/:pid/test', { preHandler: requireAuth }, async (req: any, reply: any) => {
    if (!EXEC_ENABLED) return reply.code(403).send({ error: 'Выполнение команд отключено на сервере (PANEL_WS_EXEC=0)' });
    const pid = safeId(req.params.pid);
    const dir = projectDir(req.user.id, pid);
    if (!dir || !pid) return reply.code(400).send({ error: 'некорректный id проекта' });
    const b = (req.body ?? {}) as Record<string, unknown>;
    const want = String(b.script ?? '').trim();
    let cmd = '';
    let source = '';
    try {
      const pkg = JSON.parse(readFileSync(resolve(dir, 'package.json'), 'utf8'));
      const scripts = pkg && typeof pkg.scripts === 'object' && pkg.scripts ? pkg.scripts : {};
      const scriptName = want || 'test';
      if (scripts[scriptName]) {
        cmd = 'npm run ' + scriptName + ' --silent';
        source = 'package.json → scripts.' + scriptName;
      }
    } catch {
      /* нет package.json */
    }
    if (!cmd) {
      const hasTests: string[] = [];
      const scan = (abs: string, rel: string, depth: number) => {
        if (depth > 4 || hasTests.length > 0) return;
        let names: string[] = [];
        try {
          names = readdirSync(abs);
        } catch {
          return;
        }
        for (const nm of names) {
          if (nm === 'node_modules' || nm === '.git') continue;
          const p = resolve(abs, nm);
          if (statSync(p).isDirectory()) scan(p, rel ? rel + '/' + nm : nm, depth + 1);
          else if (/\.(test|spec)\.(m?js|cjs|ts)$/.test(nm)) hasTests.push(rel ? rel + '/' + nm : nm);
        }
      };
      scan(dir, '', 0);
      if (hasTests.length) {
        cmd = 'node --test';
        source = 'найдены тесты: ' + hasTests.slice(0, 3).join(', ');
      }
    }
    if (!cmd) {
      return reply.code(400).send({ error: 'Тестов нет: добавь скрипт «test» в package.json или файл *.test.js' });
    }
    const res = await runCmd(cmd, dir, envFor(req.user.id, pid), 120000);
    const cases = parseTestCases(res.stdout + '\n' + res.stderr);
    const passed = cases.filter((c) => c.ok).length;
    const failed = cases.length - passed;
    return { ...res, cmd, source, cases, passed, failed };
  });

  // ---- Секреты и переменные окружения (вне файлов проекта) ----
  app.get('/api/workspace/:pid/secrets', { preHandler: requireAuth }, async (req: any) => {
    const data = readSecrets(req.user.id);
    return { ok: true, names: Object.keys(data).sort() };
  });
  app.post('/api/workspace/:pid/secrets', { preHandler: requireAuth }, async (req: any, reply: any) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const name = String(b.name ?? '').trim();
    const value = String(b.value ?? '');
    if (!/^[A-Z_][A-Z0-9_]{0,60}$/.test(name)) return reply.code(400).send({ error: 'Имя должно быть ЗАГЛАВНЫМИ_ЛАТИНСКИМИ (например API_URL)' });
    if (value.length > 4000) return reply.code(400).send({ error: 'слишком длинное значение' });
    const data = readSecrets(req.user.id);
    data[name] = value;
    writeSecrets(req.user.id, data);
    return { ok: true, names: Object.keys(data).sort() };
  });
  app.delete('/api/workspace/:pid/secrets', { preHandler: requireAuth }, async (req: any, reply: any) => {
    const name = String(req.query?.name ?? '').trim();
    if (!/^[A-Z_][A-Z0-9_]{0,60}$/.test(name)) return reply.code(400).send({ error: 'некорректное имя' });
    const data = readSecrets(req.user.id);
    delete data[name];
    writeSecrets(req.user.id, data);
    return { ok: true, names: Object.keys(data).sort() };
  });

  // ---- Долгие процессы: dev-сервер и т.п. ----
  app.post('/api/workspace/:pid/proc', { preHandler: requireAuth }, async (req: any, reply: any) => {
    const pid = safeId(req.params.pid);
    const dir = projectDir(req.user.id, pid);
    if (!dir || !pid) return reply.code(400).send({ error: 'некорректный id проекта' });
    const b = (req.body ?? {}) as Record<string, unknown>;
    const action = String(b.action ?? 'list');
    const user = req.user.id;
    const mine = listProcs(user, pid);
    const info = (p: ProcRec) => ({ id: p.id, cmd: p.cmd, status: p.status, exitCode: p.exitCode, startedAt: p.startedAt, lines: p.logs.length });
    if (action === 'list') return { ok: true, procs: mine.map(info) };
    if (action === 'logs') {
      const rec = mine.find((p) => p.id === String(b.id ?? '')) ?? mine[mine.length - 1];
      if (!rec) return reply.code(404).send({ error: 'процесс не найден' });
      const limit = Math.max(1, Math.min(500, Number(b.lines) || 120));
      return { ok: true, id: rec.id, status: rec.status, exitCode: rec.exitCode, cmd: rec.cmd, lines: rec.logs.slice(-limit) };
    }
    if (action === 'stop') {
      const rec = mine.find((p) => p.id === String(b.id ?? '')) ?? mine[mine.length - 1];
      if (!rec) return reply.code(404).send({ error: 'процесс не найден' });
      try {
        if (process.platform !== 'win32' && rec.child.pid) process.kill(-rec.child.pid, 'SIGTERM');
        else rec.child.kill('SIGTERM');
      } catch {
        /* уже вышел */
      }
      setTimeout(() => {
        try {
          if (process.platform !== 'win32' && rec.child.pid) process.kill(-rec.child.pid, 'SIGKILL');
          else rec.child.kill('SIGKILL');
        } catch {
          /* */
        }
      }, 1500);
      rec.status = 'stopped';
      return { ok: true, id: rec.id };
    }
    if (action === 'start') {
      if (!EXEC_ENABLED) return reply.code(403).send({ error: 'Выполнение команд отключено на сервере (PANEL_WS_EXEC=0)' });
      const cmd = String(b.cmd ?? '').trim();
      if (!cmd) return reply.code(400).send({ error: 'пустая команда' });
      if (mine.some((p) => p.status === 'running')) return reply.code(409).send({ error: 'Уже работает процесс: сначала останови его' });
      const isWin = process.platform === 'win32';
      let child: ReturnType<typeof spawn>;
      try {
        child = isWin
          ? spawn('cmd.exe', ['/d', '/s', '/c', cmd], { cwd: dir, env: envFor(user, pid), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
          : spawn('/bin/sh', ['-lc', cmd], { cwd: dir, env: envFor(user, pid), stdio: ['ignore', 'pipe', 'pipe'], detached: true });
      } catch (e) {
        return reply.code(400).send({ error: String((e as Error)?.message || e) });
      }
      const id = 'p' + procSeq++;
      const rec: ProcRec = { id, user, pid, cmd, status: 'running', exitCode: null, startedAt: Date.now(), logs: [], child };
      const push = (chunk: Buffer, isErr: boolean) => {
        for (const line of stripAnsi(chunk.toString('utf8')).split(/\r?\n/)) {
          const t = line.trimEnd();
          if (!t) continue;
          rec.logs.push((isErr ? '[err] ' : '') + t.slice(0, 400));
        }
        if (rec.logs.length > 500) rec.logs.splice(0, rec.logs.length - 500);
      };
      child.stdout?.on('data', (d: Buffer) => push(d, false));
      child.stderr?.on('data', (d: Buffer) => push(d, true));
      child.on('error', (e: Error) => {
        rec.logs.push('[err] ' + String(e?.message || e));
        rec.status = 'exited';
        rec.exitCode = -1;
      });
      child.on('close', (code: number | null) => {
        if (rec.status === 'running') rec.status = 'exited';
        rec.exitCode = code;
      });
      PROCS.set(id, rec);
      return { ok: true, id, cmd };
    }
    return reply.code(400).send({ error: 'неизвестное действие: ' + action });
  });

  // ---- Git ----
  app.post('/api/workspace/:pid/git', { preHandler: requireAuth }, async (req: any, reply: any) => {
    const pid = safeId(req.params.pid);
    const dir = projectDir(req.user.id, pid);
    if (!dir || !pid) return reply.code(400).send({ error: 'некорректный id проекта' });
    const b = (req.body ?? {}) as Record<string, unknown>;
    const action = String(b.action ?? 'status');
    const status = async () => {
      const r = await runGit(dir, ['status', '--porcelain=v1', '-b']);
      if (!r.ok && /not a git repository/i.test(r.stderr)) return { initialized: false, branch: '', files: [] as { path: string; status: string }[] };
      const lines = r.stdout.split(/\r?\n/).filter(Boolean);
      let branch = '';
      const files: { path: string; status: string }[] = [];
      for (const ln of lines) {
        if (ln.startsWith('## ')) {
          const m = /^## ([^.\s]+)/.exec(ln);
          branch = m ? m[1] : ln.slice(3).trim();
        } else if (ln.length > 3) {
          files.push({ path: ln.slice(3).trim(), status: ln.slice(0, 2).trim() });
        }
      }
      return { initialized: true, branch, files };
    };
    try {
      if (action === 'status') return { ok: true, ...(await status()) };
      if (action === 'init') {
        const r = await runGit(dir, ['init', '-q']);
        if (!r.ok) return reply.code(400).send({ error: r.stderr || 'git init не удался' });
        return { ok: true, ...(await status()) };
      }
      if (action === 'diff') {
        const rel = relPath(b.path);
        if (b.path && !rel) return reply.code(400).send({ error: 'некорректный путь' });
        const r = await runGit(dir, rel ? ['diff', '--no-color', '--', rel] : ['diff', '--no-color'], 15000);
        // новые (неотслеживаемые) файлы в git diff не попадают — показываем их как добавленные
        const st = await runGit(dir, ['status', '--porcelain=v1']);
        const untracked = st.stdout
          .split(/\r?\n/)
          .filter((ln) => ln.startsWith('?? '))
          .map((ln) => ln.slice(3).trim());
        const filesNew: string[] = [];
        const expand = (relPathStr: string, depth: number) => {
          if (depth > 5 || filesNew.length >= 20) return;
          const abs = inDir(dir, relPathStr);
          if (!abs || !existsSync(abs)) return;
          const s = statSync(abs);
          if (s.isDirectory()) {
            let names: string[] = [];
            try {
              names = readdirSync(abs).sort();
            } catch {
              return;
            }
            for (const nm of names) {
              if (nm === 'node_modules' || nm === '.git') continue;
              expand(relPathStr + '/' + nm, depth + 1);
            }
          } else if (s.isFile()) filesNew.push(relPathStr);
        };
        for (const u of untracked) expand(u, 0);
        const added: string[] = [];
        for (const f of filesNew) {
          if (rel && f !== rel) continue;
          const full = inDir(dir, f);
          if (!full || !existsSync(full) || !statSync(full).isFile()) continue;
          if (statSync(full).size > 60000) {
            added.push('diff --git a/' + f + ' b/' + f + '\nновый файл ' + f + ' — слишком большой для показа');
            continue;
          }
          const content = readFileSync(full, 'utf8');
          const lines = content.split(/\r?\n/);
          added.push(
            ['diff --git a/' + f + ' b/' + f, 'новый файл', '--- /dev/null', '+++ b/' + f, '@@ -0,0 +1,' + lines.length + ' @@']
              .concat(lines.map((l) => '+' + l))
              .join('\n')
          );
        }
        const text = r.stdout + (added.length ? '\n' + added.join('\n') : '');
        return { ok: true, text: text.slice(0, 60000), stderr: r.stderr };
      }
      if (action === 'log') {
        const r = await runGit(dir, ['log', '--pretty=format:%h%x09%an%x09%ar%x09%s', '-n', '30']);
        const commits = r.stdout
          .split(/\r?\n/)
          .filter(Boolean)
          .map((ln) => {
            const [hash = '', author = '', when = '', ...rest] = ln.split('\t');
            return { hash, author, when, subject: rest.join(' ') };
          });
        return { ok: true, commits };
      }
      if (action === 'commit') {
        const message = String(b.message ?? '').trim().slice(0, 500);
        if (!message) return reply.code(400).send({ error: 'нужно сообщение коммита' });
        await runGit(dir, ['add', '-A']);
        const r = await runGit(dir, ['commit', '-m', message]);
        if (!r.ok) {
          if (/nothing to commit/i.test(r.stdout + r.stderr)) return reply.code(400).send({ error: 'нечего коммитить: изменений нет' });
          return reply.code(400).send({ error: (r.stderr || r.stdout || 'коммит не удался').slice(0, 600) });
        }
        const h = await runGit(dir, ['rev-parse', '--short', 'HEAD']);
        return { ok: true, hash: h.stdout.trim(), ...(await status()) };
      }
      if (action === 'branches') {
        const r = await runGit(dir, ['branch', '--format=%(refname:short)']);
        const st = await status();
        return { ok: true, current: st.branch, list: r.stdout.split(/\r?\n/).filter(Boolean) };
      }
      if (action === 'checkout') {
        const branch = String(b.branch ?? '').trim();
        if (!/^[A-Za-z0-9_./-]{1,80}$/.test(branch)) return reply.code(400).send({ error: 'некорректное имя ветки' });
        const r = await runGit(dir, b.create ? ['checkout', '-b', branch] : ['checkout', branch]);
        if (!r.ok) return reply.code(400).send({ error: (r.stderr || r.stdout || 'checkout не удался').slice(0, 600) });
        return { ok: true, ...(await status()) };
      }
      if (action === 'reset') {
        const rev = String(b.rev ?? '').trim();
        if (!/^[0-9a-zA-Z._^~-]{1,60}$/.test(rev)) return reply.code(400).send({ error: 'некорректная точка отката' });
        const r = await runGit(dir, ['reset', '--hard', rev]);
        if (!r.ok) return reply.code(400).send({ error: (r.stderr || r.stdout || 'откат не удался').slice(0, 600) });
        return { ok: true, ...(await status()) };
      }
      return reply.code(400).send({ error: 'неизвестное действие git: ' + action });
    } catch (e) {
      return reply.code(400).send({ error: String((e as Error)?.message || e) });
    }
  });
}

/** Останавливает все фоновые процессы при выключении сервера. */
export function stopAllWorkspaceProcs(): void {
  for (const rec of PROCS.values()) {
    try {
      if (process.platform !== 'win32' && rec.child.pid) process.kill(-rec.child.pid, 'SIGKILL');
      else rec.child.kill('SIGKILL');
    } catch {
      /* */
    }
  }
  PROCS.clear();
}
