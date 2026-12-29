/**
 * Песочница агента: изолированная рабочая папка на личном сервере
 * (dataRoot()/sandbox). Агент сам вызывает её инструментом sandbox:
 * файлы (list/read/write/mkdir/move/delete/search) и команды (exec) —
 * только внутри папки, с чистым окружением без секретов, лимитами времени,
 * вывода и объёма. Это не системный контейнер: изоляция на уровне рабочей
 * папки, окружения и проверок путей и команд.
 */
import { execFile, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  appendFileSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { githubConsoleEnv } from './github.js';
import { decodeOutput } from './wincodec.js';

const MAX_FILES = 2000;
const MAX_BYTES = 200 * 1024 * 1024;
const MAX_FILE = 2 * 1024 * 1024;
const READ_LIMIT = 120000;
const OUT_LIMIT = 16000;
const CMD_LIMIT = 16000;
const TIMEOUT_DEFAULT = 30000;
const TIMEOUT_MAX = 120000;
const LIST_LIMIT = 300;
const SEARCH_LIMIT = 80;
const INTERNAL_DIRS = new Set(['.home', '.tmp', '.npm']);

function dataRoot(): string {
  return resolve(process.env.PANEL_DATA_DIR ?? resolve(process.cwd(), 'data'));
}
function sandboxRoot(): string {
  const root = resolve(dataRoot(), 'sandbox');
  mkdirSync(root, { recursive: true });
  return root;
}

/** Относительный путь внутри песочницы; null — если путь пытается выйти наружу. */
function relPath(raw: unknown): string | null {
  let s = String(raw ?? '').trim().replace(/\\/g, '/');
  if (s === '' || s === '.' || s === '/') return '';
  if (/^[a-zA-Z]:/.test(s) || s.startsWith('/') || s.startsWith('~')) return null;
  s = s.replace(/^(\.\/)+/, '');
  const out: string[] = [];
  for (const p of s.split('/')) {
    if (!p || p === '.') continue;
    if (p === '..') return null;
    if (/[<>:"|?*\u0000-\u001f]/.test(p)) return null;
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(p)) return null;
    out.push(p);
  }
  return out.join('/');
}

interface SafePath {
  rel: string;
  abs: string;
  root: string;
}

function resolveSafe(raw: unknown): SafePath {
  const root = sandboxRoot();
  const rel = relPath(raw);
  if (rel === null) throw new Error('Путь должен быть внутри песочницы — без .., абсолютных путей и диска');
  const abs = resolve(root, rel);
  if (abs !== root && !abs.startsWith(root + sep)) throw new Error('Путь за пределами песочницы');
  const realRoot = realpathSync(root);
  let cur = abs;
  while (cur !== root && cur.startsWith(root + sep)) {
    let st: ReturnType<typeof lstatSync> | null = null;
    try {
      st = lstatSync(cur);
    } catch {
      st = null;
    }
    if (st) {
      if (st.isSymbolicLink()) throw new Error('Ссылки (симлинки) в песочнице запрещены');
      const rp = realpathSync(cur);
      if (rp !== realRoot && !rp.startsWith(realRoot + sep)) throw new Error('Путь за пределами песочницы');
    }
    cur = dirname(cur);
  }
  return { rel, abs, root };
}

function walkStats(dir: string): { files: number; dirs: number; bytes: number } {
  let files = 0;
  let dirs = 0;
  let bytes = 0;
  const stack: string[] = [dir];
  while (stack.length) {
    const d = stack.pop() as string;
    let names: string[] = [];
    try {
      names = readdirSync(d);
    } catch {
      continue;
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
        dirs++;
        stack.push(p);
      } else if (st.isFile()) {
        files++;
        bytes += st.size;
      }
    }
  }
  return { files, dirs, bytes };
}

function notFound(rel: string): Error {
  return new Error('Не найдено в песочнице: ' + (rel || '.'));
}

/* ---------------- окружение и запуск команд ---------------- */

function sandboxEnv(root: string): NodeJS.ProcessEnv {
  const home = join(root, '.home');
  const tmp = join(root, '.tmp');
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH ?? process.env.Path ?? '/usr/local/bin:/usr/bin:/bin',
    HOME: home,
    USERPROFILE: home,
    TMP: tmp,
    TEMP: tmp,
    TMPDIR: tmp,
    SANDBOX: '1',
    SANDBOX_DIR: root,
    NO_COLOR: '1',
    LANG: 'C.UTF-8',
    LC_ALL: 'C.UTF-8',
    PYTHONIOENCODING: 'utf-8',
    npm_config_cache: join(root, '.npm'),
    npm_config_update_notifier: 'false',
    NODE_OPTIONS: '',
    // Токен GitHub владельца — чтобы git, curl и gh работали из консоли агента.
    ...githubConsoleEnv()
  };
  if (process.platform === 'win32') {
    for (const k of [
      'SystemRoot',
      'SystemDrive',
      'ComSpec',
      'PATHEXT',
      'OS',
      'NUMBER_OF_PROCESSORS',
      'PROCESSOR_ARCHITECTURE',
      'ProgramFiles',
      'ProgramFiles(x86)',
      'ProgramData'
    ]) {
      const v = process.env[k];
      if (v) env[k] = v;
    }
    env.APPDATA = join(home, 'AppData', 'Roaming');
    env.LOCALAPPDATA = join(home, 'AppData', 'Local');
    env.HOMEDRIVE = '';
    env.HOMEPATH = '';
  }
  return env;
}

const BLOCKED_CMDS = new Set([
  'sudo', 'su', 'doas', 'shutdown', 'reboot', 'halt', 'poweroff', 'diskpart', 'format', 'bcdedit', 'reg', 'regedit',
  'taskkill', 'icacls', 'takeown', 'schtasks', 'systemctl', 'launchctl', 'mount', 'umount', 'mkfs', 'fdisk', 'parted',
  'dd', 'kill', 'killall', 'pkill', 'wmic', 'bitsadmin', 'certutil', 'vssadmin', 'wbadmin', 'net', 'sc', 'chown', 'chgrp'
]);

/** Проверка команды: только относительные пути внутри песочницы, без опасных системных команд. */
export function checkSandboxCommand(cmdRaw: string): string {
  const cmd = String(cmdRaw ?? '').trim();
  if (!cmd) return 'Пустая команда: передай cmd';
  if (cmd.length > CMD_LIMIT) {
    return 'Слишком длинная команда (до ' + CMD_LIMIT + ' знаков) — длинный код или скрипт запиши файлом (write) и запусти его';
  }
  // /dev/null (и NUL на Windows) — штатный «чёрный ящик» для лишнего вывода, не выход из песочницы.
  const guarded = cmd.replace(/(?:2?>\s*)?\/dev\/null\b/g, ' ').replace(/(?:2?>\s*)?\bnul\b/gi, ' ');
  if (/(^|[\\/\s"'=:(])[.][.]([\\/\s"'),;&|]|$)/.test(guarded)) {
    return 'Выход за папку песочницы запрещён: .. в команде';
  }
  if (/(^|[\s"'=(<>|&;,])\//.test(guarded)) return 'Абсолютные пути в песочнице запрещены — используй относительные (например scripts/app.js)';
  if (/[A-Za-z]:[\\/]/.test(guarded)) return 'Пути с диском (C:…) в песочнице запрещены — используй относительные';
  if (/(^|[\s"'=(<>|&;,])\\/.test(guarded)) return 'Абсолютные пути в песочнице запрещены — используй относительные';
  if (/(^|[\s"'=(<>|&;,])(~|\$\{?HOME|}?\$\{?USERPROFILE|%USERPROFILE%|%APPDATA%|%TEMP%|%TMP%|%HOMEPATH%|%USERNAME%)/i.test(guarded)) {
    return 'Домашние папки и профиль пользователя в песочнице запрещены';
  }
  if (/\|\s*(?:sudo\s+)?(?:sh|bash|zsh|dash|ksh|fish|cmd(?:\.exe)?|powershell(?:\.exe)?|pwsh(?:\.exe)?)(?:\s|$)/i.test(cmd)) {
    return 'Скачивать и сразу запускать скрипты из сети в песочнице нельзя';
  }
  const segments = cmd.split(/(?:&&|\|\||[;|\n\r])/);
  for (const seg of segments) {
    const t = seg.trim().replace(/^[(&{]\s*/, '');
    if (!t) continue;
    const first = t.split(/\s+/)[0].replace(/^["']|["']$/g, '').toLowerCase().replace(/\.exe$/, '');
    if (BLOCKED_CMDS.has(first)) return 'Команда «' + first + '» в песочнице запрещена';
  }
  return '';
}

interface ExecOut {
  ok: boolean;
  code: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
  truncated: boolean;
}

function execInSandbox(cmd: string, root: string, timeoutMs: number): Promise<ExecOut> {
  return new Promise((resolveP) => {
    const started = Date.now();
    const env = sandboxEnv(root);
    const isWin = process.platform === 'win32';
    let bat = '';
    let bin = '/bin/sh';
    let args: string[] = ['-lc', cmd];
    if (isWin) {
      bat = join(root, '.tmp', 'cmd-' + Date.now().toString(36) + '-' + randomBytes(3).toString('hex') + '.cmd');
      try {
        writeFileSync(bat, '@echo off\r\nchcp 65001>nul\r\n' + cmd + '\r\n', 'utf8');
      } catch (e) {
        resolveP({
          ok: false,
          code: null,
          stdout: '',
          stderr: 'не удалось создать файл команды: ' + String((e as Error)?.message || e),
          durationMs: 0,
          timedOut: false,
          truncated: false
        });
        return;
      }
      bin = process.env.ComSpec || 'cmd.exe';
      args = ['/d', '/s', '/c', '"' + bat + '"'];
    }
    const cleanup = () => {
      if (bat) {
        try {
          rmSync(bat, { force: true });
        } catch {
          /* ignore */
        }
      }
    };
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(bin, args, {
        cwd: root,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        detached: !isWin,
        ...(isWin ? { verbatim: true } : {})
      } as any);
    } catch (e) {
      cleanup();
      resolveP({ ok: false, code: null, stdout: '', stderr: String((e as Error)?.message || e), durationMs: 0, timedOut: false, truncated: false });
      return;
    }
    const outBufs: Buffer[] = [];
    const errBufs: Buffer[] = [];
    let outSize = 0;
    let errSize = 0;
    let truncated = false;
    let timedOut = false;
    let finished = false;
    const collect = (buf: Buffer, toErr: boolean) => {
      const cap = toErr ? 8000 : OUT_LIMIT;
      if (toErr) {
        if (errSize >= cap) {
          truncated = true;
          return;
        }
        const room = cap - errSize;
        const part = buf.length > room ? buf.subarray(0, room) : buf;
        errBufs.push(part);
        errSize += part.length;
        if (buf.length > room) truncated = true;
      } else {
        if (outSize >= cap) {
          truncated = true;
          return;
        }
        const room = cap - outSize;
        const part = buf.length > room ? buf.subarray(0, room) : buf;
        outBufs.push(part);
        outSize += part.length;
        if (buf.length > room) truncated = true;
      }
    };
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        if (!isWin && child.pid) process.kill(-child.pid, 'SIGKILL');
        else child.kill('SIGKILL');
      } catch {
        try {
          child.kill('SIGKILL');
        } catch {
          /* ignore */
        }
      }
    }, timeoutMs);
    const finish = (code: number | null, errorMsg?: string) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      cleanup();
      resolveP({
        ok: code === 0 && !timedOut && !errorMsg,
        code: code ?? null,
        stdout: decodeOutput(Buffer.concat(outBufs)),
        stderr: decodeOutput(Buffer.concat(errBufs)) || errorMsg || '',
        durationMs: Date.now() - started,
        timedOut,
        truncated
      });
    };
    child.stdout?.on('data', (b: Buffer) => collect(b, false));
    child.stderr?.on('data', (b: Buffer) => collect(b, true));
    child.on('error', (e: Error) => finish(null, e.message));
    child.on('close', (code: number | null) => finish(code));
  });
}

/* ---------------- версии сред ---------------- */

let runtimeCache: { node: string; python: string } | null = null;

function versionOf(bin: string, args: string[]): Promise<string> {
  return new Promise((res) => {
    try {
      execFile(bin, args, { timeout: 1800, windowsHide: true }, (err, stdout, stderr) => {
        if (err && !stdout && !stderr) {
          res('');
          return;
        }
        res(String(stdout || stderr || '').trim().split(/\r?\n/)[0].slice(0, 60));
      });
    } catch {
      res('');
    }
  });
}

async function runtimes(): Promise<{ node: string; python: string }> {
  if (runtimeCache) return runtimeCache;
  let python = '';
  for (const bin of process.platform === 'win32' ? ['python', 'py', 'python3'] : ['python3', 'python']) {
    const v = await versionOf(bin, ['--version']);
    if (v) {
      python = v;
      break;
    }
  }
  runtimeCache = { node: process.version, python };
  return runtimeCache;
}

/* ---------------- статус ---------------- */

export async function sandboxStatus(): Promise<Record<string, unknown>> {
  const root = sandboxRoot();
  const stats = walkStats(root);
  const rt = await runtimes();
  return {
    ok: true,
    name: 'main',
    path: root,
    files: stats.files,
    dirs: stats.dirs,
    bytes: stats.bytes,
    limits: { files: MAX_FILES, bytes: MAX_BYTES, fileBytes: MAX_FILE, timeoutMs: TIMEOUT_MAX },
    runtimes: { node: rt.node, python: rt.python }
  };
}

/* ---------------- действия ---------------- */

export function normalizeSandboxAction(a: string): string {
  const s = String(a ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!s) return '';
  const map: Record<string, string> = {
    info: 'status', state: 'status', ping: 'status',
    ls: 'list', dir: 'list', tree: 'list', files: 'list', list_files: 'list',
    cat: 'read', open: 'read', view: 'read', get: 'read', show: 'read', read_file: 'read',
    save: 'write', create: 'write', put: 'write', write_file: 'write',
    md: 'mkdir', mkdirs: 'mkdir', make_dir: 'mkdir',
    rm: 'delete', remove: 'delete', del: 'delete', delete_file: 'delete',
    mv: 'move', rename: 'move',
    grep: 'search', find: 'search', find_text: 'search',
    clear: 'reset', wipe: 'reset', clean: 'reset', cleanup: 'reset',
    sh: 'exec', shell: 'exec', cmd: 'exec', run: 'exec', command: 'exec', bash: 'exec', terminal: 'exec', exec_command: 'exec'
  };
  return map[s] ?? s;
}

function fmtErr(e: unknown): string {
  const raw = String((e as Error)?.message || e || 'ошибка песочницы');
  if (/ENOENT/.test(raw)) return 'Не найдено в песочнице';
  if (/EACCES|EPERM/.test(raw)) return 'Нет доступа к файлу в песочнице';
  if (/ENOSPC/.test(raw)) return 'На диске нет места';
  return raw.slice(0, 400);
}

export async function runSandboxAction(input: Record<string, unknown>): Promise<Record<string, unknown>> {
  const action = normalizeSandboxAction(String(input.action ?? ''));
  try {
    if (!action || action === 'status') return await sandboxStatus();

    if (action === 'list') {
      const { rel, abs } = resolveSafe(input.path);
      let st: ReturnType<typeof statSync>;
      try {
        st = statSync(abs);
      } catch {
        throw notFound(rel || '.');
      }
      if (!st.isDirectory()) throw new Error('Это файл, а не папка: ' + rel);
      const entries: { name: string; kind: 'file' | 'dir'; size: number; mtime: number }[] = [];
      let names: string[] = [];
      try {
        names = readdirSync(abs);
      } catch {
        names = [];
      }
      for (const n of names) {
        const p = join(abs, n);
        let ls: ReturnType<typeof lstatSync>;
        try {
          ls = lstatSync(p);
        } catch {
          continue;
        }
        if (ls.isSymbolicLink()) continue;
        entries.push({
          name: n,
          kind: ls.isDirectory() ? 'dir' : 'file',
          size: ls.isDirectory() ? 0 : ls.size,
          mtime: Math.floor(ls.mtimeMs / 1000)
        });
      }
      entries.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name, 'ru') : a.kind === 'dir' ? -1 : 1));
      return { ok: true, path: rel || '.', entries: entries.slice(0, LIST_LIMIT), total: entries.length };
    }

    if (action === 'read') {
      const { rel, abs } = resolveSafe(input.path);
      if (!rel) throw new Error('Укажи путь к файлу: path');
      let st: ReturnType<typeof statSync>;
      try {
        st = statSync(abs);
      } catch {
        throw notFound(rel);
      }
      if (st.isDirectory()) throw new Error('Это папка — выбери файл внутри: ' + rel);
      if (st.size > 6 * 1024 * 1024) throw new Error('Файл слишком большой (' + Math.max(1, Math.round(st.size / 1048576)) + ' МБ) — прочитай часть командой (head, tail…)');
      const buf = readFileSync(abs);
      if (buf.includes(0)) throw new Error('Файл бинарный — его нельзя показать текстом: ' + rel);
      const full = buf.toString('utf8');
      const truncated = full.length > READ_LIMIT;
      return { ok: true, path: rel, size: st.size, text: truncated ? full.slice(0, READ_LIMIT) : full, truncated };
    }

    if (action === 'write' || action === 'append') {
      const { rel, abs, root } = resolveSafe(input.path);
      if (!rel) throw new Error('Укажи путь файла: path');
      const content = input.content ?? input.text ?? '';
      if (typeof content !== 'string') throw new Error('content — содержимое файла строкой');
      const append = !!input.append || action === 'append';
      const data = Buffer.from(content, 'utf8');
      if (data.length > MAX_FILE) throw new Error('Файл больше 2 МБ — разбей на части или используй команду');
      let existed = false;
      let prevSize = 0;
      try {
        const st = lstatSync(abs);
        existed = true;
        if (st.isSymbolicLink()) throw new Error('Ссылки (симлинки) в песочнице запрещены');
        if (st.isDirectory()) throw new Error('По этому пути уже есть папка: ' + rel);
        prevSize = st.size;
      } catch (e) {
        if (existed) throw e;
      }
      const stats = walkStats(root);
      const nextBytes = stats.bytes - (append ? 0 : prevSize) + data.length;
      if (!existed && stats.files >= MAX_FILES) throw new Error('В песочнице уже ' + stats.files + ' файлов (лимит ' + MAX_FILES + ') — очисти лишнее');
      if (nextBytes > MAX_BYTES) throw new Error('Песочница заполнена: лимит ' + Math.round(MAX_BYTES / 1048576) + ' МБ — очисти лишние файлы (reset)');
      mkdirSync(dirname(abs), { recursive: true });
      if (append) appendFileSync(abs, data);
      else writeFileSync(abs, data);
      return { ok: true, path: rel, size: statSync(abs).size, appended: append };
    }

    if (action === 'mkdir') {
      const { rel, abs } = resolveSafe(input.path);
      if (!rel) throw new Error('Укажи путь папки: path');
      let st: ReturnType<typeof statSync> | null = null;
      try {
        st = statSync(abs);
      } catch {
        st = null;
      }
      if (st && !st.isDirectory()) throw new Error('По этому пути уже есть файл: ' + rel);
      mkdirSync(abs, { recursive: true });
      return { ok: true, path: rel };
    }

    if (action === 'delete') {
      const { rel, abs } = resolveSafe(input.path);
      if (!rel) throw new Error('Нельзя удалить корень песочницы — используй action reset');
      let st: ReturnType<typeof lstatSync>;
      try {
        st = lstatSync(abs);
      } catch {
        throw notFound(rel);
      }
      let removed = 1;
      if (st.isDirectory()) {
        const s = walkStats(abs);
        removed = s.files;
        if (!input.recursive) {
          let names: string[] = [];
          try {
            names = readdirSync(abs);
          } catch {
            names = [];
          }
          if (names.length) throw new Error('Папка не пуста: ' + rel + ' — передай recursive: true');
        }
        rmSync(abs, { recursive: true, force: true });
      } else {
        rmSync(abs, { force: true });
      }
      return { ok: true, path: rel, removed };
    }

    if (action === 'move') {
      const src = resolveSafe(input.path);
      const dst = resolveSafe(input.to);
      if (!src.rel) throw new Error('Укажи что переместить: path');
      if (!dst.rel) throw new Error('Укажи куда переместить: to');
      try {
        lstatSync(src.abs);
      } catch {
        throw notFound(src.rel);
      }
      try {
        lstatSync(dst.abs);
        throw new Error('Путь назначения уже существует: ' + dst.rel);
      } catch (e) {
        if (String((e as Error)?.message || '').startsWith('Путь назначения')) throw e;
      }
      mkdirSync(dirname(dst.abs), { recursive: true });
      renameSync(src.abs, dst.abs);
      return { ok: true, path: src.rel, to: dst.rel };
    }

    if (action === 'search') {
      const q = String(input.query ?? input.text ?? '').trim();
      if (!q) throw new Error('Укажи что искать: query');
      const { rel, abs, root } = resolveSafe(input.path);
      try {
        statSync(abs);
      } catch {
        throw notFound(rel || '.');
      }
      const useRegex = !!input.regex;
      let re: RegExp | null = null;
      if (useRegex) {
        try {
          re = new RegExp(q, 'i');
        } catch {
          throw new Error('Неверное регулярное выражение: ' + q.slice(0, 60));
        }
      }
      const needle = q.toLowerCase();
      const maxMatches = Math.min(200, Math.max(1, Number(input.limit) || SEARCH_LIMIT));
      const matches: { path: string; line: number; text: string }[] = [];
      let scanned = 0;
      let truncated = false;
      const files: string[] = [];
      const collectFiles = (dir: string, depth: number) => {
        let names: string[] = [];
        try {
          names = readdirSync(dir);
        } catch {
          return;
        }
        for (const n of names) {
          if (files.length >= 3000 || depth > 20) return;
          const p = join(dir, n);
          let st: ReturnType<typeof lstatSync>;
          try {
            st = lstatSync(p);
          } catch {
            continue;
          }
          if (st.isSymbolicLink()) continue;
          if (st.isDirectory()) {
            if (dir === root && INTERNAL_DIRS.has(n)) continue;
            collectFiles(p, depth + 1);
          } else if (st.isFile() && st.size <= 1024 * 1024) {
            files.push(p);
          }
        }
      };
      collectFiles(abs, 0);
      for (const f of files) {
        if (scanned >= 1200) {
          truncated = true;
          break;
        }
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
          const hit = re ? re.test(line) : line.toLowerCase().includes(needle);
          if (!hit) continue;
          if (matches.length >= maxMatches) {
            truncated = true;
            break;
          }
          matches.push({
            path: f.slice(root.length + 1).replace(/\\/g, '/'),
            line: i + 1,
            text: line.trim().slice(0, 240)
          });
        }
        if (truncated) break;
      }
      return { ok: true, query: q, matches, scanned, truncated };
    }

    if (action === 'reset') {
      const root = sandboxRoot();
      const before = walkStats(root);
      rmSync(root, { recursive: true, force: true });
      mkdirSync(root, { recursive: true });
      return { ok: true, removedFiles: before.files, removedBytes: before.bytes };
    }

    if (action === 'exec') {
      const cmd = String(input.cmd ?? input.command ?? '').trim();
      const guard = checkSandboxCommand(cmd);
      if (guard) return { ok: false, error: guard };
      const timeoutMs = Math.max(500, Math.min(TIMEOUT_MAX, Math.round(Number(input.timeoutMs) || TIMEOUT_DEFAULT)));
      const root = sandboxRoot();
      mkdirSync(join(root, '.tmp'), { recursive: true });
      mkdirSync(join(root, '.home'), { recursive: true });
      if (process.platform === 'win32') {
        mkdirSync(join(root, '.home', 'AppData', 'Roaming'), { recursive: true });
        mkdirSync(join(root, '.home', 'AppData', 'Local'), { recursive: true });
      }
      const r = await execInSandbox(cmd, root, timeoutMs);
      if (!r.ok && r.code === null && !r.timedOut && r.stderr && !r.stdout) {
        return { ok: false, error: 'Команда не запустилась: ' + r.stderr.slice(0, 300) };
      }
      return {
        ok: true,
        cmd,
        code: r.code,
        stdout: r.stdout,
        stderr: r.stderr,
        durationMs: r.durationMs,
        timedOut: r.timedOut,
        truncated: r.truncated,
        cwd: root
      };
    }

    return {
      ok: false,
      error:
        'Неизвестное действие песочницы: ' +
        action +
        ' (можно: status, list, read, write, append, mkdir, delete, move, search, exec, reset)'
    };
  } catch (e) {
    return { ok: false, error: fmtErr(e) };
  }
}

/* ---------------- маршруты ---------------- */

type Guard = (req: any, reply: any) => Promise<void>;

export function registerSandbox(app: any, guard: Guard): void {
  app.get('/api/sandbox/status', { preHandler: guard }, async () => await sandboxStatus());
  app.post('/api/sandbox/run', { preHandler: guard, bodyLimit: 6 * 1024 * 1024 }, async (req: any) => {
    try {
      return await runSandboxAction((req.body ?? {}) as Record<string, unknown>);
    } catch (e) {
      return { ok: false, error: fmtErr(e) };
    }
  });
}
