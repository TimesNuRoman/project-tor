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
import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync, renameSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { verifyToken } from './auth.js';
import { githubConsoleEnv } from './github.js';
import { decodeOutput } from './wincodec.js';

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

/** Дописать .panel/ в локальный .git/info/exclude проекта (файлы репозитория не меняются). */
function ignorePanelInGit(dir: string): void {
  try {
    const gitDir = join(dir, '.git');
    if (!existsSync(gitDir) || !statSync(gitDir).isDirectory()) return;
    const file = join(gitDir, 'info', 'exclude');
    mkdirSync(dirname(file), { recursive: true });
    const cur = existsSync(file) ? readFileSync(file, 'utf8') : '';
    if (/(^|\n)\.panel\/?(\r?\n|$)/.test(cur)) return;
    writeFileSync(file, cur + (cur && !cur.endsWith('\n') ? '\n' : '') + '.panel/\n', 'utf8');
  } catch {
    /* не смогли — просто останется untracked */
  }
}

function stripAnsi(s: string): string {
  return s.replace(/\u001b\[[0-9;]*m/g, '');
}

/** Простой glob (*, **, ?) → регулярное выражение по относительному пути. */
function globToRe(glob: string): RegExp | null {
  const g = String(glob ?? '').trim();
  if (!g) return null;
  let re = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*') {
      if (g[i + 1] === '*') {
        re += '.*';
        i++;
        if (g[i + 1] === '/') i++;
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else re += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp('^' + re + '$', 'i');
}

function matchGlob(glob: string, rel: string): boolean {
  const masks = glob.split(',').map((x) => x.trim()).filter(Boolean);
  if (!masks.length) return true;
  const base = rel.split('/').pop() ?? rel;
  return masks.some((m) => {
    const re = globToRe(m);
    if (!re) return true;
    return re.test(rel) || (!m.includes('/') && re.test(base));
  });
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
  /** Папка, в которой выполнилась команда. */
  cwd: string;
}

const OUT_CAP = 150000;
const WS_CMD_LIMIT = 16000;

/** Временный .cmd для Windows: UTF-8, многострочный ввод и кавычки доходят как есть. */
function winBat(cmd: string): string {
  const bat = join(tmpdir(), 'panel-cmd-' + Date.now().toString(36) + '-' + randomBytes(3).toString('hex') + '.cmd');
  writeFileSync(bat, '@echo off\r\nchcp 65001>nul\r\n' + cmd + '\r\n', 'utf8');
  return bat;
}

/** Запускает команду в оболочке и возвращает вывод, код и время. */
function runCmd(cmd: string, cwd: string, env: NodeJS.ProcessEnv, timeoutMs: number): Promise<RunOut> {
  return new Promise((resolveP) => {
    const started = Date.now();
    const isWin = process.platform === 'win32';
    let child: ReturnType<typeof spawn>;
    let bat = '';
    try {
      if (isWin) {
        try {
          bat = winBat(cmd);
        } catch (e) {
          resolveP({ ok: false, code: -1, signal: null, stdout: '', stderr: 'не удалось создать файл команды: ' + String((e as Error)?.message || e), durationMs: 0, timedOut: false, truncated: false, cwd });
          return;
        }
        child = spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', '"' + bat + '"'], {
          cwd,
          env,
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
          windowsVerbatimArguments: true
        });
      } else {
        child = spawn('/bin/sh', ['-lc', cmd], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
      }
    } catch (e) {
      if (bat) {
        try {
          rmSync(bat, { force: true });
        } catch {
          /* */
        }
      }
      resolveP({ ok: false, code: -1, signal: null, stdout: '', stderr: String((e as Error)?.message || e), durationMs: 0, timedOut: false, truncated: false, cwd });
      return;
    }
    const outBufs: Buffer[] = [];
    const errBufs: Buffer[] = [];
    let outBytes = 0;
    let errBytes = 0;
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
    // Копим байты и декодируем один раз: кириллица не рвётся на границе кусков,
    // а на Windows подбирается кодировка консоли (UTF-8 / cp866 / cp1251).
    const CAPB = OUT_CAP * 4;
    child.stdout?.on('data', (d: Buffer) => {
      if (outBytes < CAPB) {
        outBufs.push(d);
        outBytes += d.length;
      } else truncated = true;
    });
    child.stderr?.on('data', (d: Buffer) => {
      if (errBytes < CAPB) {
        errBufs.push(d);
        errBytes += d.length;
      } else truncated = true;
    });
    const finish = (code: number | null, signal: string | null, spawnErr?: string) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (bat) {
        try {
          rmSync(bat, { force: true });
        } catch {
          /* */
        }
      }
      const fullOut = decodeOutput(Buffer.concat(outBufs));
      const fullErr = decodeOutput(Buffer.concat(errBufs)) + (spawnErr ? '\n' + spawnErr : '');
      if (fullOut.length > OUT_CAP || fullErr.length > OUT_CAP) truncated = true;
      resolveP({
        ok: code === 0 && !timedOut,
        code,
        signal,
        stdout: fullOut.slice(0, OUT_CAP),
        stderr: fullErr.slice(0, OUT_CAP),
        durationMs: Date.now() - started,
        timedOut,
        truncated,
        cwd
      });
    };
    child.on('error', (e: Error) => {
      finish(-1, null, String(e?.message || e));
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
          ...githubConsoleEnv(),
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
    const SKIP = new Set(['node_modules', '.git', '.DS_Store', '__pycache__', '.venv', 'dist', '.cache', '.panel']);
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
    return { ok: true, entries, dir };
  });

  // ---- Файловые операции ----
  app.post('/api/workspace/:pid/fs', { preHandler: requireAuth }, async (req: any, reply: any) => {
    const dir = projectDir(req.user.id, req.params.pid);
    if (!dir) return reply.code(400).send({ error: 'некорректный id проекта' });
    const b = (req.body ?? {}) as Record<string, unknown>;
    const op = String(b.op ?? '');
    const optionalPath = op === 'search' || op === 'find';
    const rel = optionalPath ? (String(b.path ?? '').trim() ? relPath(b.path) : '') : relPath(b.path);
    if (rel === null || (!optionalPath && !rel)) return reply.code(400).send({ error: 'некорректный путь' });
    const abs = rel ? inDir(dir, rel) : dir;
    if (!abs) return reply.code(400).send({ error: 'путь вне проекта' });
    try {
      if (op === 'read') {
        if (!existsSync(abs) || !statSync(abs).isFile()) return reply.code(404).send({ error: 'файл не найден' });
        const st = statSync(abs);
        if (st.size > 32 * 1024 * 1024) return reply.code(413).send({ error: 'файл больше 32 МБ — прочитай его часть командой (head, tail, sed)' });
        const full = readFileSync(abs, 'utf8');
        const all = full.split(/\r?\n/);
        const totalLines = all.length;
        const offRaw = Math.trunc(Number(b.offset ?? b.from ?? 0));
        const limRaw = Math.trunc(Number(b.limit ?? b.lines ?? 0));
        const off = Number.isFinite(offRaw) && offRaw > 0 ? Math.min(offRaw, totalLines) : 0;
        const end = Number.isFinite(limRaw) && limRaw > 0 ? Math.min(totalLines, off + limRaw) : totalLines;
        const content = off === 0 && end === totalLines ? full : all.slice(off, end).join('\n');
        const hasMore = end < totalLines;
        return {
          ok: true,
          path: rel,
          content,
          totalLines,
          offset: off,
          lineFrom: totalLines ? off + 1 : 0,
          lineTo: end,
          hasMore,
          truncated: off > 0 || hasMore
        };
      }
      if (op === 'write') {
        const content = String(b.content ?? '');
        if (content.length > 2 * 1024 * 1024) return reply.code(413).send({ error: 'слишком большой файл' });
        mkdirSync(dirname(abs), { recursive: true });
        writeFileSync(abs, content, 'utf8');
        // Логи агента в .panel/ не должны попадать в git status проекта.
        if (rel.startsWith('.panel/')) ignorePanelInGit(dir);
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
      if (op === 'search') {
        const q = String(b.query ?? b.text ?? '').trim();
        if (!q) return reply.code(400).send({ error: 'нужен запрос query' });
        const cs = b.caseSensitive === true;
        let re: RegExp | null = null;
        if (b.regex) {
          try {
            re = new RegExp(q, cs ? '' : 'i');
          } catch {
            return reply.code(400).send({ error: 'неверное регулярное выражение' });
          }
        }
        const needle = cs ? q : q.toLowerCase();
        const glob = String(b.glob ?? '').trim();
        const ctxN = Math.max(0, Math.min(5, Math.trunc(Number(b.context) || 0)));
        const maxMatches = Math.min(300, Math.max(1, Number(b.limit) || 80));
        const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.cache', '__pycache__', '.venv']);
        const matches: { path: string; line: number; text: string; before?: string[]; after?: string[] }[] = [];
        let scanned = 0;
        let truncated = false;
        const files: string[] = [];
        const collect = (d: string, depth: number) => {
          if (files.length >= 4000 || depth > 12) return;
          let names: string[] = [];
          try {
            names = readdirSync(d);
          } catch {
            return;
          }
          for (const n of names) {
            const p = join(d, n);
            let st: ReturnType<typeof lstatSync>;
            try {
              st = lstatSync(p);
            } catch {
              continue;
            }
            if (st.isSymbolicLink()) continue;
            if (st.isDirectory()) {
              if (SKIP_DIRS.has(n)) continue;
              collect(p, depth + 1);
            } else if (st.isFile() && st.size <= 1024 * 1024) files.push(p);
          }
        };
        let start = dir;
        if (rel) {
          let st: ReturnType<typeof statSync> | null = null;
          try {
            st = statSync(abs);
          } catch {
            st = null;
          }
          if (!st) return reply.code(404).send({ error: 'папка не найдена: ' + rel });
          if (st.isFile()) files.push(abs);
          else start = abs;
        }
        if (rel === '' || !files.length) collect(start, 0);
        for (const f of files) {
          if (scanned >= 1500 || matches.length >= maxMatches) {
            truncated = true;
            break;
          }
          const relF = f.slice(dir.length + 1).replace(/\\/g, '/');
          if (glob && !matchGlob(glob, relF)) continue;
          let buf: Buffer;
          try {
            buf = readFileSync(f);
          } catch {
            continue;
          }
          if (buf.includes(0)) continue;
          scanned++;
          const lines = buf.toString('utf8').split(/\r?\n/);
          for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            const hit = re ? re.test(line) : (cs ? line : line.toLowerCase()).includes(needle);
            if (!hit) continue;
            if (matches.length >= maxMatches) {
              truncated = true;
              break;
            }
            const m: { path: string; line: number; text: string; before?: string[]; after?: string[] } = {
              path: relF,
              line: i + 1,
              text: line.trim().slice(0, 240)
            };
            if (ctxN) {
              m.before = lines.slice(Math.max(0, i - ctxN), i).map((l) => l.slice(0, 240));
              m.after = lines.slice(i + 1, i + 1 + ctxN).map((l) => l.slice(0, 240));
            }
            matches.push(m);
          }
          if (truncated) break;
        }
        return { ok: true, query: q, matches, scanned, truncated, ...(glob ? { glob } : {}), ...(ctxN ? { context: ctxN } : {}) };
      }
      if (op === 'find') {
        // Поиск файлов по маске/подстроке пути (glob: *.tsx, src/**/*.ts; query: часть имени).
        const pattern = String(b.pattern ?? b.glob ?? b.query ?? '').trim();
        if (!pattern) return reply.code(400).send({ error: 'нужен pattern — маска или часть пути (например *.tsx или src/**/*.ts)' });
        const isGlob = /[*?]/.test(pattern);
        const re = isGlob ? globToRe(pattern) : null;
        const isRe = b.regex === true;
        let customRe: RegExp | null = null;
        if (isRe && !isGlob) {
          try {
            customRe = new RegExp(pattern, 'i');
          } catch {
            return reply.code(400).send({ error: 'неверное регулярное выражение' });
          }
        }
        const maxFiles = Math.min(500, Math.max(1, Number(b.limit) || 120));
        const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.cache', '__pycache__', '.venv']);
        const found: { path: string; size: number; dir?: boolean }[] = [];
        let truncated = false;
        const walk = (d: string, depth: number) => {
          if (found.length >= maxFiles || depth > 12) {
            if (found.length >= maxFiles) truncated = true;
            return;
          }
          let names: string[] = [];
          try {
            names = readdirSync(d).sort((a, b) => a.localeCompare(b, 'ru'));
          } catch {
            return;
          }
          for (const n of names) {
            const p = join(d, n);
            let st: ReturnType<typeof lstatSync>;
            try {
              st = lstatSync(p);
            } catch {
              continue;
            }
            if (st.isSymbolicLink()) continue;
            const relP = p.slice(dir.length + 1).replace(/\\/g, '/');
            if (st.isDirectory()) {
              if (SKIP_DIRS.has(n)) continue;
              const baseName = relP.split('/').pop() ?? relP;
              if (!isGlob && !customRe && (relP.toLowerCase().includes(pattern.toLowerCase()) || n.toLowerCase().includes(pattern.toLowerCase()))) {
                found.push({ path: relP, size: 0, dir: true });
              } else if (isGlob && re && re.test(relP + '/')) {
                found.push({ path: relP, size: 0, dir: true });
              }
              walk(p, depth + 1);
            } else if (st.isFile()) {
              const base = relP.split('/').pop() ?? relP;
              let hit: boolean;
              if (isGlob && re) hit = re.test(relP) || (!pattern.includes('/') && re.test(base));
              else if (customRe) hit = customRe.test(relP);
              else hit = relP.toLowerCase().includes(pattern.toLowerCase());
              if (hit) found.push({ path: relP, size: st.size });
            }
            if (found.length >= maxFiles) {
              truncated = true;
              break;
            }
          }
        };
        let start = dir;
        let startRel = '';
        if (rel) {
          let st: ReturnType<typeof statSync> | null = null;
          try {
            st = statSync(abs);
          } catch {
            st = null;
          }
          if (!st) return reply.code(404).send({ error: 'папка не найдена: ' + rel });
          if (st.isFile()) return { ok: true, files: [{ path: rel, size: st.size }], truncated: false };
          start = abs;
          startRel = rel;
        }
        walk(start, 0);
        // relP в walk уже считается от корня проекта (включая startRel) — префикс не добавляем.
        void startRel;
        return { ok: true, files: found, truncated };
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
    if (cmd.length > WS_CMD_LIMIT) {
      return reply.code(400).send({ error: 'слишком длинная команда (до ' + WS_CMD_LIMIT + ' знаков) — длинный скрипт запиши файлом и запусти его' });
    }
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
      let bat = '';
      try {
        if (isWin) {
          bat = winBat(cmd);
          child = spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', '"' + bat + '"'], {
            cwd: dir,
            env: envFor(user, pid),
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
            windowsVerbatimArguments: true
          });
        } else {
          child = spawn('/bin/sh', ['-lc', cmd], { cwd: dir, env: envFor(user, pid), stdio: ['ignore', 'pipe', 'pipe'], detached: true });
        }
      } catch (e) {
        return reply.code(400).send({ error: String((e as Error)?.message || e) });
      }
      const id = 'p' + procSeq++;
      const rec: ProcRec = { id, user, pid, cmd, status: 'running', exitCode: null, startedAt: Date.now(), logs: [], child };
      const push = (chunk: Buffer, isErr: boolean) => {
        for (const line of stripAnsi(decodeOutput(chunk)).split(/\r?\n/)) {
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
        if (bat) {
          try {
            rmSync(bat, { force: true });
          } catch {
            /* */
          }
        }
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
      if (action === 'clone') {
        if (!EXEC_ENABLED) return reply.code(403).send({ error: 'Выполнение команд отключено на сервере (PANEL_WS_EXEC=0)' });
        const url = String(b.url ?? '').trim();
        if (!/^(https?:\/\/|git@|ssh:\/\/|file:\/\/)[^\s]{2,500}$/i.test(url)) {
          return reply.code(400).send({ error: 'нужен адрес репозитория url: https://github.com/…, git@…, ssh://… или file://…' });
        }
        const root = userRoot(req.user.id);
        const stage = resolve(root, pid + '.clone.' + Date.now().toString(36));
        const r = await runGit(root, ['clone', '--', url, stage], 120000);
        if (!r.ok) {
          try {
            rmSync(stage, { recursive: true, force: true });
          } catch {
            /* */
          }
          return reply.code(400).send({ error: (r.stderr || r.stdout || 'git clone не удался').slice(0, 800) });
        }
        try {
          cpSync(stage, dir, { recursive: true, force: true });
        } catch (e) {
          return reply.code(400).send({ error: 'склонировано, но не перенеслось в папку проекта: ' + String((e as Error)?.message || e) });
        } finally {
          try {
            rmSync(stage, { recursive: true, force: true });
          } catch {
            /* */
          }
        }
        return { ok: true, cloned: url, ...(await status()) };
      }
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
        const n = Math.max(1, Math.min(60, Math.trunc(Number(b.limit) || 30)));
        const lp = String(b.path ?? '').trim();
        const lrel = lp ? relPath(lp) : null;
        if (lp && !lrel) return reply.code(400).send({ error: 'некорректный путь' });
        const args = ['log', '--pretty=format:%h%x09%an%x09%ar%x09%s', '-n', String(n)];
        if (lrel) args.push('--', lrel);
        const r = await runGit(dir, args);
        const commits = r.stdout
          .split(/\r?\n/)
          .filter(Boolean)
          .map((ln) => {
            const [hash = '', author = '', when = '', ...rest] = ln.split('\t');
            return { hash, author, when, subject: rest.join(' ') };
          });
        return { ok: true, commits };
      }
      if (action === 'add') {
        const ap = String(b.path ?? '').trim();
        const arel = ap ? relPath(ap) : null;
        if (ap && !arel) return reply.code(400).send({ error: 'некорректный путь' });
        const r = await runGit(dir, arel ? ['add', '--', arel] : ['add', '-A']);
        if (!r.ok) return reply.code(400).send({ error: (r.stderr || r.stdout || 'git add не удался').slice(0, 600) });
        return { ok: true, ...(await status()) };
      }
      if (action === 'commit') {
        const message = String(b.message ?? '').trim().slice(0, 500);
        if (!message) return reply.code(400).send({ error: 'нужно сообщение коммита' });
        if (b.stage !== false) await runGit(dir, ['add', '-A']);
        const r = await runGit(dir, ['commit', '-m', message]);
        if (!r.ok) {
          if (/nothing to commit/i.test(r.stdout + r.stderr)) return reply.code(400).send({ error: 'нечего коммитить: изменений нет' });
          return reply.code(400).send({ error: (r.stderr || r.stdout || 'коммит не удался').slice(0, 600) });
        }
        const h = await runGit(dir, ['rev-parse', '--short', 'HEAD']);
        return { ok: true, hash: h.stdout.trim(), ...(await status()) };
      }
      if (action === 'push') {
        if (!EXEC_ENABLED) return reply.code(403).send({ error: 'Выполнение команд отключено на сервере (PANEL_WS_EXEC=0)' });
        const cur = await runGit(dir, ['rev-parse', '--abbrev-ref', 'HEAD']);
        const branch = String(b.branch ?? '').trim() || cur.stdout.trim();
        if (!branch || branch === 'HEAD') return reply.code(400).send({ error: 'Не удалось определить ветку для push — укажи branch.' });
        if (!/^[A-Za-z0-9_./-]{1,80}$/.test(branch)) return reply.code(400).send({ error: 'некорректное имя ветки' });
        const r = await runGit(dir, ['push', '-u', 'origin', branch], 120000);
        if (!r.ok) {
          const msg = (r.stderr || r.stdout || 'git push не удался').slice(0, 800);
          return reply.code(400).send({ error: /Authentication|could not read Username|403/i.test(msg) ? msg + ' — проверь, что GitHub подключён (Интеграции → GitHub) или токен в GH_TOKEN; в песочнице токенов нет.' : msg });
        }
        const stt = await status();
        return { ok: true, ...stt, branch: String(stt.branch || branch), text: (r.stderr || r.stdout || '').trim() };
      }
      if (action === 'pull') {
        if (!EXEC_ENABLED) return reply.code(403).send({ error: 'Выполнение команд отключено на сервере (PANEL_WS_EXEC=0)' });
        const args = b.rebase ? ['pull', '--rebase'] : ['pull', '--ff-only'];
        const r = await runGit(dir, args, 120000);
        if (!r.ok) return reply.code(400).send({ error: (r.stderr || r.stdout || 'git pull не удался').slice(0, 800) });
        return { ok: true, text: (r.stdout || r.stderr || '').trim().slice(0, 4000), ...(await status()) };
      }
      if (action === 'fetch') {
        if (!EXEC_ENABLED) return reply.code(403).send({ error: 'Выполнение команд отключено на сервере (PANEL_WS_EXEC=0)' });
        const r = await runGit(dir, ['fetch', '--prune'], 120000);
        if (!r.ok) return reply.code(400).send({ error: (r.stderr || r.stdout || 'git fetch не удался').slice(0, 800) });
        return { ok: true, text: (r.stderr || r.stdout || '').trim().slice(0, 2000) };
      }
      if (action === 'show') {
        const rev = String(b.rev ?? 'HEAD').trim() || 'HEAD';
        if (!/^[0-9a-zA-Z._^~:\/-]{1,80}$/.test(rev)) return reply.code(400).send({ error: 'некорректная ревизия' });
        const r = await runGit(dir, ['show', '--stat', '--patch', '--no-color', rev], 20000);
        if (!r.ok) return reply.code(400).send({ error: (r.stderr || r.stdout || 'git show не удался').slice(0, 600) });
        return { ok: true, rev, text: r.stdout.slice(0, 60000) };
      }
      if (action === 'stash') {
        const sub = String(b.sub ?? 'list').trim().toLowerCase();
        let args: string[];
        if (sub === 'save' || sub === 'push') {
          const msg = String(b.message ?? '').trim().slice(0, 200);
          args = ['stash', 'push', '-u', ...(msg ? ['-m', msg] : [])];
        } else if (sub === 'pop') args = ['stash', 'pop'];
        else if (sub === 'apply') args = ['stash', 'apply'];
        else if (sub === 'drop') args = ['stash', 'drop'];
        else if (sub === 'list') args = ['stash', 'list'];
        else return reply.code(400).send({ error: 'stash sub: save | pop | apply | drop | list' });
        const r = await runGit(dir, args, 30000);
        if (!r.ok) return reply.code(400).send({ error: (r.stderr || r.stdout || 'git stash не удался').slice(0, 800) });
        return { ok: true, sub, text: (r.stdout || r.stderr || '').trim().slice(0, 4000), ...(await status()) };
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
