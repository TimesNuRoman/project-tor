/**
 * Хостинг владельца: настраиваемое подключение (SSH/SFTP, ISPmanager, Hoster.by API)
 * и действия для агента — команды и файлы по SSH, выкладка папки сайта, сайты
 * и базы ISPmanager, DNS-записи и облачные серверы Hoster.by.
 *
 * Пароли, ключи и токены хранятся только на личном сервере в
 * dataHosting/hosting.json (права 0600) и никогда не возвращаются в браузер:
 * статус показывает лишь «пароль задан / ключ есть». SSH идёт через системный
 * OpenSSH (ssh, ssh-keygen), пароль передаётся через SSH_ASKPASS, а не в аргументах.
 */
import { spawn } from 'node:child_process';
import {
  cfReady,
  cfVerify,
  cfZonesAction,
  cfDnsRecords,
  cfDnsAdd,
  cfDnsUpdate,
  cfDnsDelete,
  cfZoneSettings,
  cfZoneSet,
  cfPurgeCache,
  type CfCfg
} from './cloudflare';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, chmodSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { homedir } from 'node:os';
import { join, posix, resolve } from 'node:path';

export type HostPlatform = 'ssh' | 'isp' | 'hoster' | 'cf';

const PLATFORMS: HostPlatform[] = ['ssh', 'isp', 'hoster', 'cf'];
const PLATFORM_LABELS: Record<HostPlatform, string> = {
  ssh: 'SSH / SFTP',
  isp: 'ISPmanager',
  hoster: 'Hoster.by API',
  cf: 'Cloudflare'
};

interface SshCfg {
  host?: string;
  port?: number;
  user?: string;
  password?: string;
  useKey?: boolean;
  keyPath?: string;
  remoteDir?: string;
}
interface IspCfg {
  url?: string;
  user?: string;
  password?: string;
}
interface HosterCfg {
  accessKey?: string;
  secretKey?: string;
}
interface HostingConfig {
  platform?: HostPlatform;
  ssh?: SshCfg;
  isp?: IspCfg;
  hoster?: HosterCfg;
  cf?: CfCfg;
  updatedAt?: number;
}

function dataRoot(): string {
  return process.env.PANEL_DATA_DIR ?? resolve(process.cwd(), 'data');
}
function configFile(): string {
  return join(dataRoot(), 'hosting.json');
}
function loadConfig(): HostingConfig {
  try {
    const raw = JSON.parse(readFileSync(configFile(), 'utf8')) as HostingConfig;
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}
function saveConfig(cfg: HostingConfig): void {
  try {
    mkdirSync(dataRoot(), { recursive: true });
    cfg.updatedAt = Date.now();
    writeFileSync(configFile(), JSON.stringify(cfg, null, 1), { encoding: 'utf8', mode: 0o600 });
  } catch {
    /* диск недоступен — настройки останутся в памяти до перезапуска */
  }
}

/* ---------------- SSH: OpenSSH через системные ssh и ssh-keygen ---------------- */

function sshDir(): string {
  return join(dataRoot(), 'hosting-ssh');
}
function keyBase(): string {
  return join(sshDir(), 'id_ed25519');
}
function sshBin(): string {
  return process.env.PANEL_HOSTING_SSH || 'ssh';
}
function keygenBin(): string {
  return process.env.PANEL_HOSTING_SSH_KEYGEN || 'ssh-keygen';
}
function publicKeyText(): string {
  try {
    return readFileSync(keyBase() + '.pub', 'utf8').trim();
  } catch {
    return '';
  }
}

function shQuote(s: string): string {
  return "'" + String(s).replace(/'/g, "'\\''") + "'";
}

function validHost(host: string): boolean {
  return /^[A-Za-z0-9._:\-\[\]]{2,120}$/.test(host) && !host.includes('..');
}

function sshReady(ssh: SshCfg | undefined): boolean {
  if (!ssh?.host || !ssh?.user || !validHost(ssh.host)) return false;
  if (ssh.password) return true;
  if (ssh.useKey === false) return false;
  if (ssh.keyPath) return existsSync(ssh.keyPath);
  return existsSync(keyBase());
}

type Askpass = { path: string; file: string; contents: string; isWin: boolean };
function askpassScript(): Askpass {
  const isWin = process.platform === 'win32';
  const dir = sshDir();
  const file = join(dir, isWin ? 'askpass.cmd' : 'askpass.sh');
  const contents = isWin ? '@echo %PANEL_TOR_SSH_PASS%\r\n' : '#!/bin/sh\nprintf \'%s\\n\' "$PANEL_TOR_SSH_PASS"\n';
  try {
    mkdirSync(dir, { recursive: true });
    let need = true;
    try {
      need = readFileSync(file, 'utf8') !== contents;
    } catch {
      need = true;
    }
    if (need) {
      writeFileSync(file, contents, { encoding: 'utf8', mode: 0o700 });
      if (!isWin) chmodSync(file, 0o700);
    }
  } catch {
    /* если файл не записать — ssh сам спросит пароль в терминале */
  }
  return { path: file, file, contents, isWin };
}

interface SshRun {
  ok: boolean;
  code: number | null;
  stdout: string;
  stderr: string;
  error?: string;
}

/** Выполнить команду на сервере по SSH; stdin можно передать как Buffer. */
function runSsh(ssh: SshCfg, cmd: string, opts: { input?: Buffer; timeoutMs?: number } = {}): Promise<SshRun> {
  return new Promise((res) => {
    if (!ssh?.host || !ssh?.user) {
      res({ ok: false, code: null, stdout: '', stderr: '', error: 'SSH не настроен: нужны адрес сервера и логин' });
      return;
    }
    if (!validHost(ssh.host)) {
      res({ ok: false, code: null, stdout: '', stderr: '', error: 'Некорректный адрес сервера SSH' });
      return;
    }
    const timeoutMs = opts.timeoutMs ?? 60000;
    const args: string[] = [
      '-o',
      'StrictHostKeyChecking=accept-new',
      '-o',
      'UserKnownHostsFile=' + join(sshDir(), 'known_hosts'),
      '-o',
      'ConnectTimeout=10',
      '-o',
      'LogLevel=ERROR',
      '-o',
      'NumberOfPasswordPrompts=1',
      '-p',
      String(ssh.port || 22),
      '-l',
      String(ssh.user)
    ];
    const keyFile = ssh.keyPath?.trim() || (existsSync(keyBase()) ? keyBase() : '');
    const useKey = ssh.useKey !== false && !!keyFile && existsSync(keyFile);
    if (useKey) {
      args.push('-i', keyFile, '-o', 'IdentitiesOnly=yes');
      args.push('-o', ssh.password ? 'PreferredAuthentications=publickey,password,keyboard-interactive' : 'PreferredAuthentications=publickey');
    } else {
      args.push('-o', 'PubkeyAuthentication=no', '-o', 'PreferredAuthentications=password,keyboard-interactive');
    }
    args.push(ssh.host, '--', cmd);

    let env: NodeJS.ProcessEnv = { ...process.env };
    delete env.PANEL_TOR_SSH_PASS;
    const secret = ssh.password ?? '';
    const script = askpassScript();
    if (secret) {
      env = {
        ...env,
        SSH_ASKPASS: script.path,
        SSH_ASKPASS_REQUIRE: 'force',
        DISPLAY: env.DISPLAY || ':0',
        PANEL_TOR_SSH_PASS: secret
      };
    }

    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(sshBin(), args, { env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (e) {
      res({ ok: false, code: null, stdout: '', stderr: '', error: 'Не удалось запустить ssh: ' + String((e as Error)?.message || e) });
      return;
    }
    let out = '';
    let err = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill('SIGKILL');
      } catch {
        /* уже завершился */
      }
    }, timeoutMs);
    child.stdout?.on('data', (d: Buffer) => {
      if (out.length < 200000) out += d.toString('utf8');
    });
    child.stderr?.on('data', (d: Buffer) => {
      if (err.length < 40000) err += d.toString('utf8');
    });
    child.on('error', (e: Error) => {
      clearTimeout(timer);
      res({
        ok: false,
        code: null,
        stdout: out,
        stderr: err,
        error: 'Не удалось запустить ssh (' + sshBin() + '): ' + e.message + '. Проверь, установлен ли клиент OpenSSH.'
      });
    });
    child.on('close', (code: number | null) => {
      clearTimeout(timer);
      const ok = code === 0 && !timedOut;
      const msg = timedOut
        ? 'Команда не успела выполниться за ' + Math.round(timeoutMs / 1000) + ' с'
        : (err.trim() || out.trim() || ('ssh завершился с кодом ' + code)).slice(0, 400);
      res({ ok, code, stdout: out, stderr: err, ...(ok ? {} : { error: msg }) });
    });
    try {
      if (opts.input !== undefined) child.stdin?.end(opts.input);
      else child.stdin?.end();
    } catch {
      /* stdin уже закрыт */
    }
  });
}

/** Сгенерировать ключ ed25519 через ssh-keygen (или вернуть уже созданный). */
function createKey(force = false): Promise<{ ok: boolean; publicKey?: string; keyPath?: string; created?: boolean; error?: string }> {
  return new Promise((res) => {
    try {
      mkdirSync(sshDir(), { recursive: true });
    } catch {
      /* ignore */
    }
    if (!force && existsSync(keyBase()) && existsSync(keyBase() + '.pub')) {
      res({ ok: true, publicKey: publicKeyText(), keyPath: keyBase(), created: false });
      return;
    }
    for (const f of [keyBase(), keyBase() + '.pub']) {
      try {
        if (existsSync(f)) rmSync(f, { force: true });
      } catch {
        /* ignore */
      }
    }
    let out = '';
    let err = '';
    let done = false;
    const finish = (r: { ok: boolean; publicKey?: string; keyPath?: string; created?: boolean; error?: string }) => {
      if (done) return;
      done = true;
      res(r);
    };
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(keygenBin(), ['-t', 'ed25519', '-N', '', '-C', 'project-tor', '-f', keyBase()], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      });
    } catch (e) {
      finish({ ok: false, error: 'Не удалось запустить ssh-keygen: ' + String((e as Error)?.message || e) });
      return;
    }
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        /* ignore */
      }
      finish({ ok: false, error: 'ssh-keygen не ответил вовремя' });
    }, 15000);
    child.stdout?.on('data', (d: Buffer) => (out += d.toString('utf8')));
    child.stderr?.on('data', (d: Buffer) => (err += d.toString('utf8')));
    child.on('error', (e: Error) => {
      clearTimeout(timer);
      finish({ ok: false, error: 'Не удалось запустить ssh-keygen: ' + e.message + '. Установлен ли OpenSSH?' });
    });
    child.on('close', (code: number | null) => {
      clearTimeout(timer);
      const pub = publicKeyText();
      if (code === 0 && pub) {
        try {
          if (existsSync(keyBase())) chmodSync(keyBase(), 0o600);
        } catch {
          /* ignore */
        }
        finish({ ok: true, publicKey: pub, keyPath: keyBase(), created: true });
      } else {
        finish({ ok: false, error: 'ssh-keygen не создал ключ: ' + (err || out || 'код ' + code).trim().slice(0, 300) });
      }
    });
  });
}

function safeRelPath(p: string): string | null {
  const norm = String(p ?? '').replace(/\\/g, '/').replace(/^\/+/, '').trim();
  if (!norm || norm.includes('\0') || norm.length > 300) return null;
  const parts = norm.split('/');
  if (parts.some((s) => s === '..' || s === '')) return null;
  return parts.join('/');
}

interface UploadFile {
  path: string;
  data: Buffer;
}

function sshUpload(
  ssh: SshCfg,
  files: UploadFile[],
  remoteDirRaw?: string
): Promise<{ ok: boolean; written: string[]; bytes: number; failed?: { path: string; error: string }; error?: string }> {
  return new Promise((res) => {
    const baseDir = String(remoteDirRaw ?? ssh.remoteDir ?? '').trim() || 'www';
    const cleanBase = safeRelPath(baseDir) ?? null;
    if (!cleanBase) {
      res({ ok: false, written: [], bytes: 0, error: 'Некорректная папка на хостинге: ' + baseDir });
      return;
    }
    const written: string[] = [];
    let bytes = 0;
    let idx = 0;
    let failed: { path: string; error: string } | undefined;
    const next = (): void => {
      if (failed || idx >= files.length) {
        res({
          ok: !failed && written.length === files.length,
          written,
          bytes,
          ...(failed ? { failed, error: failed.error } : {})
        });
        return;
      }
      const f = files[idx++];
      const rel = safeRelPath(f.path);
      if (!rel) {
        failed = { path: f.path, error: 'Некорректный путь файла' };
        next();
        return;
      }
      const target = posix.join(cleanBase, rel);
      const dir = posix.dirname(target);
      const cmd = 'mkdir -p ' + shQuote(dir) + ' && cat > ' + shQuote(target);
      runSsh(ssh, cmd, { input: f.data, timeoutMs: 30000 }).then((r) => {
        if (!r.ok) {
          failed = { path: rel, error: r.error || 'SSH не записал файл' };
        } else {
          written.push(rel);
          bytes += f.data.length;
        }
        next();
      });
    };
    next();
  });
}

const SKIP_DIRS = new Set(['node_modules', '.git', '.svn', '.hg', 'download', '.cache', '.next', 'dist-windows']);

function collectDir(root: string, maxFiles = 400, maxBytes = 40 * 1024 * 1024): { files: { rel: string; abs: string; size: number }[]; skipped: number; error?: string } {
  const files: { rel: string; abs: string; size: number }[] = [];
  let skipped = 0;
  let total = 0;
  const walk = (dir: string, rel: string, depth: number): string | undefined => {
    if (depth > 12) return undefined;
    let names: string[] = [];
    try {
      names = readdirSync(dir);
    } catch {
      return 'Не удалось прочитать папку ' + dir;
    }
    for (const name of names) {
      if (name === '.DS_Store' || name === 'Thumbs.db' || name.startsWith('.git')) {
        skipped++;
        continue;
      }
      if (SKIP_DIRS.has(name)) {
        skipped += 100;
        continue;
      }
      const abs = join(dir, name);
      let st: ReturnType<typeof statSync>;
      try {
        st = statSync(abs);
      } catch {
        skipped++;
        continue;
      }
      const r = rel ? rel + '/' + name : name;
      if (st.isDirectory()) {
        const err = walk(abs, r, depth + 1);
        if (err) return err;
      } else if (st.isFile()) {
        if (files.length >= maxFiles) {
          skipped++;
          continue;
        }
        if (total + st.size > maxBytes) {
          skipped++;
          continue;
        }
        total += st.size;
        files.push({ rel: r, abs, size: st.size });
      }
    }
    return undefined;
  };
  const err = walk(root, '', 0);
  return { files, skipped, ...(err ? { error: err } : {}) };
}

async function deployFolder(
  ssh: SshCfg,
  dirRaw: string,
  remoteDirRaw?: string
): Promise<{ ok: boolean; files?: number; bytes?: number; remoteDir?: string; written?: string[]; skipped?: number; error?: string }> {
  let dir = String(dirRaw ?? '').trim();
  if (!dir) return { ok: false, error: 'Укажи папку сайта: dir' };
  if (dir === '~' || dir.startsWith('~/')) dir = join(homedir(), dir.slice(1));
  if (!resolve(dir).startsWith(resolve(homedir())) && !resolve(dir).startsWith('/')) {
    /* относительный путь — от текущей папки сервера */
  }
  dir = resolve(dir);
  let st: ReturnType<typeof statSync>;
  try {
    st = statSync(dir);
  } catch {
    return { ok: false, error: 'Папка не найдена: ' + dir };
  }
  if (!st.isDirectory()) return { ok: false, error: 'Это не папка: ' + dir };
  const col = collectDir(dir);
  if (col.error) return { ok: false, error: col.error };
  if (!col.files.length) return { ok: false, error: 'В папке нет файлов для выкладки: ' + dir };
  const upload: UploadFile[] = [];
  for (const f of col.files) {
    try {
      upload.push({ path: f.rel, data: readFileSync(f.abs) });
    } catch {
      return { ok: false, error: 'Не удалось прочитать файл ' + f.rel };
    }
  }
  const r = await sshUpload(ssh, upload, remoteDirRaw);
  const baseDir = String(remoteDirRaw ?? ssh.remoteDir ?? '').trim() || 'www';
  return {
    ok: r.ok,
    files: r.written.length,
    bytes: r.bytes,
    remoteDir: baseDir,
    written: r.written.slice(0, 30),
    skipped: col.skipped,
    ...(r.ok ? {} : { error: r.error })
  };
}

/* ---------------- HTTP-клиент для API хостингов (без проверки самоподписанного TLS) ---------------- */

interface HttpRes {
  ok: boolean;
  status: number;
  text: string;
  error?: string;
}

function rawRequest(
  urlStr: string,
  opts: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number; insecure?: boolean }
): Promise<HttpRes> {
  return new Promise((res) => {
    let u: URL;
    try {
      u = new URL(urlStr);
    } catch {
      res({ ok: false, status: 0, text: '', error: 'Некорректный адрес: ' + urlStr });
      return;
    }
    const isHttps = u.protocol === 'https:';
    const reqFn = isHttps ? httpsRequest : httpRequest;
    const timeoutMs = opts.timeoutMs ?? 15000;
    const body = opts.body;
    const req = reqFn(
      {
        protocol: u.protocol,
        hostname: u.hostname,
        port: u.port || (isHttps ? 443 : 80),
        path: u.pathname + u.search,
        method: (opts.method || 'GET').toUpperCase(),
        headers: {
          'user-agent': 'Project-Tor',
          accept: 'application/json',
          ...(body !== undefined ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } : {}),
          ...(opts.headers ?? {})
        },
        ...(isHttps ? { rejectUnauthorized: !(opts.insecure ?? true) } : {})
      },
      (resp) => {
        let text = '';
        resp.setEncoding('utf8');
        resp.on('data', (d: string) => {
          if (text.length < 500000) text += d;
        });
        resp.on('end', () => {
          const code = resp.statusCode ?? 0;
          res({ ok: code >= 200 && code < 300, status: code, text });
        });
      }
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error('таймаут ' + Math.round(timeoutMs / 1000) + ' с'));
    });
    req.on('error', (e: Error) => {
      res({ ok: false, status: 0, text: '', error: 'Сервер не отвечает: ' + e.message.slice(0, 200) });
    });
    if (body !== undefined) req.write(body);
    req.end();
  });
}

function parseJson(text: string): any {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/* ---------------- ISPmanager ---------------- */

function ispReady(isp: IspCfg | undefined): boolean {
  return !!(isp?.url && isp?.user && isp?.password);
}

function ispBase(urlRaw: string): string {
  let url = String(urlRaw ?? '').trim();
  if (!url) return '';
  if (!/^https?:\/\//i.test(url)) {
    const hasPort = /:\d+$/.test(url);
    url = 'https://' + url + (hasPort ? '' : ':1500');
  }
  return url.replace(/\/+$/, '');
}

interface IspResult {
  ok: boolean;
  status?: number;
  data?: any;
  error?: string;
}

async function ispCall(isp: IspCfg, func: string, params: Record<string, string> = {}): Promise<IspResult> {
  if (!ispReady(isp)) return { ok: false, error: 'ISPmanager не настроен: нужны адрес панели, логин и пароль' };
  const base = ispBase(isp.url || '');
  const q = new URLSearchParams({ authinfo: String(isp.user) + ':' + String(isp.password), out: 'json', func });
  for (const [k, v] of Object.entries(params)) q.set(k, v);
  const r = await rawRequest(base + '/ispmgr?' + q.toString(), { method: 'GET', timeoutMs: 15000, insecure: true });
  if (r.error) return { ok: false, error: r.error };
  const data = parseJson(r.text);
  if (!data) return { ok: false, status: r.status, error: 'ISPmanager ответил не JSON (код ' + r.status + ')' };
  const doc = data.doc ?? data;
  if (!r.ok || doc?.result === 'error' || doc?.error) {
    const e = doc?.error;
    let msg = '';
    if (typeof e === 'string') msg = e;
    else if (e && typeof e === 'object') msg = String(e.$object ?? e.msg ?? e.param ?? e.$key ?? JSON.stringify(e)).slice(0, 200);
    if (doc && doc.$object) msg = msg || String(doc.$object).slice(0, 200);
    return { ok: false, status: r.status, data, error: 'ISPmanager: ' + (msg || 'код ' + r.status) };
  }
  return { ok: true, status: r.status, data };
}

function ispElems(data: any): any[] {
  const doc = data?.doc ?? data ?? {};
  const el = doc.elem;
  if (Array.isArray(el)) return el;
  if (el && typeof el === 'object') return [el];
  return [];
}

async function ispSites(isp: IspCfg): Promise<{ ok: boolean; sites?: { name: string; docroot?: string; php?: string; ssl?: boolean }[]; error?: string }> {
  const r = await ispCall(isp, 'webdomain');
  if (!r.ok) return { ok: false, error: r.error };
  const sites = ispElems(r.data).map((e: any) => ({
    name: String(e.name ?? e.domain ?? ''),
    ...(e.docroot ? { docroot: String(e.docroot) } : {}),
    ...(e.php ? { php: String(e.php) } : {}),
    ...(e.ssl !== undefined ? { ssl: e.ssl === 'on' || e.ssl === true || e.ssl === '1' } : {})
  }));
  return { ok: true, sites };
}

async function ispDatabases(isp: IspCfg): Promise<{ ok: boolean; databases?: { name: string; owner?: string; type?: string }[]; error?: string }> {
  const r = await ispCall(isp, 'db');
  if (!r.ok) return { ok: false, error: r.error };
  const databases = ispElems(r.data).map((e: any) => ({
    name: String(e.name ?? ''),
    ...(e.owner ? { owner: String(e.owner) } : {}),
    ...(e.type ? { type: String(e.type) } : {})
  }));
  return { ok: true, databases };
}

/* ---------------- Hoster.by API ---------------- */

function hosterReady(h: HosterCfg | undefined): boolean {
  return !!(h?.accessKey && h?.secretKey);
}
function hosterBase(): string {
  return (process.env.HOSTER_API_BASE ?? 'https://serviceapi.hoster.by').replace(/\/$/, '');
}

interface HosterToken {
  accessToken: string;
  refreshToken: string;
  userId: string;
  exp: number;
}
let hosterCache: { key: string; token: HosterToken } | null = null;

async function hosterAuth(h: HosterCfg, force = false): Promise<{ ok: boolean; token?: HosterToken; error?: string }> {
  if (!hosterReady(h)) return { ok: false, error: 'Hoster.by API не настроен: нужны Access-Key и Secret-Key' };
  const key = createHash('sha1').update(String(h.accessKey) + ':' + String(h.secretKey)).digest('hex');
  if (!force && hosterCache && hosterCache.key === key && Date.now() < hosterCache.token.exp - 30000) {
    return { ok: true, token: hosterCache.token };
  }
  const r = await rawRequest(hosterBase() + '/service/account/create/token', {
    method: 'POST',
    headers: { 'Access-Key': String(h.accessKey), 'Secret-Key': String(h.secretKey) },
    body: '{}'
  });
  if (r.error) return { ok: false, error: r.error };
  const data = parseJson(r.text);
  const p = data?.payload ?? data;
  if (!r.ok || !p?.accessToken) {
    const msg = String(p?.message ?? data?.message ?? data?.error ?? '').slice(0, 200);
    return { ok: false, error: 'Hoster.by API не принял ключи: ' + (msg || 'код ' + r.status) };
  }
  const expRaw = Date.parse(String(p.dateExpires ?? ''));
  const token: HosterToken = {
    accessToken: String(p.accessToken),
    refreshToken: String(p.refreshToken ?? ''),
    userId: String(p.userId ?? ''),
    exp: Number.isFinite(expRaw) && expRaw > Date.now() ? expRaw : Date.now() + 30 * 60 * 1000
  };
  hosterCache = { key, token };
  return { ok: true, token };
}

interface HosterResult {
  ok: boolean;
  status: number;
  data: any;
  error?: string;
}

async function hosterCall(h: HosterCfg, method: string, path: string, body?: unknown): Promise<HosterResult> {
  const auth = await hosterAuth(h);
  if (!auth.ok || !auth.token) return { ok: false, status: 0, data: null, error: auth.error };
  const t = auth.token;
  const send = async (tok: HosterToken) =>
    rawRequest(hosterBase() + path, {
      method,
      headers: { 'Access-Token': tok.accessToken, 'X-User-Id': tok.userId, ...(body !== undefined ? {} : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      timeoutMs: 20000
    });
  let r = await send(t);
  if ((r.status === 401 || r.status === 403) && t.refreshToken) {
    const ref = await rawRequest(hosterBase() + '/token/refresh', {
      method: 'PATCH',
      headers: { 'Refresh-Token': t.refreshToken, 'X-User-Id': t.userId }
    });
    const rp = parseJson(ref.text)?.payload ?? parseJson(ref.text);
    if (ref.ok && rp?.accessToken) {
      t.accessToken = String(rp.accessToken);
      if (rp.refreshToken) t.refreshToken = String(rp.refreshToken);
      const expRaw = Date.parse(String(rp.dateExpires ?? ''));
      t.exp = Number.isFinite(expRaw) && expRaw > Date.now() ? expRaw : Date.now() + 30 * 60 * 1000;
      r = await send(t);
    }
  }
  if (r.error) return { ok: false, status: 0, data: null, error: r.error };
  const data = parseJson(r.text);
  if (!r.ok) {
    const msg = String(data?.payload?.message ?? data?.message ?? data?.error ?? '').slice(0, 200);
    return { ok: false, status: r.status, data, error: 'Hoster.by API: ' + (msg || 'код ' + r.status) };
  }
  return { ok: true, status: r.status, data: data?.payload ?? data };
}

function normDomain(d: string): string {
  return String(d ?? '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/.*$/, '')
    .replace(/\.$/, '');
}

async function hosterOrders(h: HosterCfg): Promise<{ ok: boolean; orders?: { id: string; domainName: string }[]; error?: string }> {
  const r = await hosterCall(h, 'GET', '/dns/orders');
  if (!r.ok) return { ok: false, error: r.error };
  const orders = Array.isArray(r.data?.orders) ? r.data.orders : Array.isArray(r.data) ? r.data : [];
  return {
    ok: true,
    orders: orders.map((o: any) => ({ id: String(o.id ?? o.orderId ?? ''), domainName: String(o.domainName ?? o.domain ?? o.name ?? '') }))
  };
}

async function hosterOrderId(h: HosterCfg, domainRaw: string): Promise<{ ok: boolean; id?: string; domain?: string; error?: string }> {
  const domain = normDomain(domainRaw);
  if (!domain) return { ok: false, error: 'Укажи домен: domain' };
  const o = await hosterOrders(h);
  if (!o.ok) return { ok: false, error: o.error };
  const found = (o.orders ?? []).find((x) => normDomain(x.domainName) === domain);
  if (!found) return { ok: false, error: 'Домен ' + domain + ' не найден в DNS-заказах Hoster.by' };
  return { ok: true, id: found.id, domain: normDomain(found.domainName) };
}

const DNS_TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS', 'SPF', 'SRV', 'CAA', 'PTR'];

function fqdnFor(nameRaw: string, domain: string, type: string): string {
  const name = String(nameRaw ?? '').trim().toLowerCase();
  const t = type.toUpperCase();
  const dom = normDomain(domain);
  if (!name || name === '@') return dom + '.';
  if (name.endsWith('.')) return name;
  if (name === dom || name.endsWith('.' + dom)) return name + '.';
  if (t === 'TXT' || t === 'SRV' || t === 'MX') return name + '.' + dom + '.';
  return name + '.' + dom + '.';
}

async function hosterRecords(h: HosterCfg, domainRaw: string, typeRaw?: string): Promise<{ ok: boolean; domain?: string; type?: string; records?: { name: string; type: string; ttl: number; content: string; disabled?: boolean }[]; error?: string }> {
  const type = String(typeRaw ?? 'A').trim().toUpperCase();
  if (!DNS_TYPES.includes(type)) return { ok: false, error: 'Неизвестный тип записи: ' + type + ' (можно ' + DNS_TYPES.join(', ') + ')' };
  const o = await hosterOrderId(h, domainRaw);
  if (!o.ok || !o.id) return { ok: false, error: o.error };
  const r = await hosterCall(h, 'GET', '/dns/orders/' + encodeURIComponent(o.id) + '/records/' + type);
  if (!r.ok) return { ok: false, error: r.error };
  const raw = Array.isArray(r.data?.records) ? r.data.records : Array.isArray(r.data) ? r.data : [];
  const records: { name: string; type: string; ttl: number; content: string; disabled?: boolean }[] = [];
  for (const row of raw) {
    const ttl = Number(row.ttl) || 3600;
    const name = String(row.name ?? row.fqdn ?? '');
    if (Array.isArray(row.records)) {
      for (const rec of row.records) {
        records.push({ name, type, ttl, content: String(rec.content ?? rec.value ?? ''), ...(rec.disabled ? { disabled: true } : {}) });
      }
    } else {
      records.push({ name, type, ttl, content: String(row.content ?? row.value ?? ''), ...(row.disabled ? { disabled: true } : {}) });
    }
  }
  return { ok: true, domain: o.domain, type, records };
}

async function hosterVps(h: HosterCfg): Promise<{ ok: boolean; orders?: { id: string; name: string; status?: string; ip?: string }[]; error?: string }> {
  const r = await hosterCall(h, 'GET', '/cloud/orders');
  if (!r.ok) return { ok: false, error: r.error };
  const orders = Array.isArray(r.data?.orders) ? r.data.orders : Array.isArray(r.data) ? r.data : [];
  return {
    ok: true,
    orders: orders.map((o: any) => ({
      id: String(o.id ?? ''),
      name: String(o.name ?? o.domainName ?? o.id ?? ''),
      ...(o.status ? { status: String(o.status) } : {}),
      ...(o.ip ? { ip: String(o.ip) } : {})
    }))
  };
}

/* ---------------- статус и действия ---------------- */

export interface HostingStatus {
  ok: true;
  platform: HostPlatform | '';
  platformLabel: string;
  configured: boolean;
  ready: boolean;
  ssh: {
    host: string;
    port: number;
    user: string;
    remoteDir: string;
    useKey: boolean;
    hasPassword: boolean;
    hasKey: boolean;
    keyPath: string;
    publicKey: string;
    passwordMode: boolean;
  };
  isp: { url: string; user: string; hasPassword: boolean };
  hoster: { hasKeys: boolean; accessKeyHint: string; hasAccessKey: boolean; hasSecretKey: boolean };
  cf: {
    mode: 'token' | 'key';
    hasToken: boolean;
    hasKey: boolean;
    email: string;
    tokenHint: string;
    accountName: string;
    zoneCount: number;
    ready: boolean;
  };
}

function maskKey(v: string): string {
  const s = String(v ?? '');
  if (!s) return '';
  if (s.length <= 8) return '…';
  return s.slice(0, 4) + '…' + s.slice(-4);
}

export function hostingStatus(): HostingStatus {
  const cfg = loadConfig();
  const platform: HostPlatform | '' = PLATFORMS.includes(cfg.platform as HostPlatform) ? (cfg.platform as HostPlatform) : '';
  const ssh = cfg.ssh ?? {};
  const isp = cfg.isp ?? {};
  const h = cfg.hoster ?? {};
  const cf = cfg.cf ?? {};
  const keyExists = existsSync(keyBase());
  const ready =
    platform === 'ssh'
      ? sshReady(ssh)
      : platform === 'isp'
        ? ispReady(isp)
        : platform === 'hoster'
          ? hosterReady(h)
          : platform === 'cf'
            ? cfReady(cf)
            : false;
  return {
    ok: true,
    platform,
    platformLabel: platform ? PLATFORM_LABELS[platform] : '',
    configured: ready,
    ready,
    ssh: {
      host: String(ssh.host ?? ''),
      port: Number(ssh.port) || 22,
      user: String(ssh.user ?? ''),
      remoteDir: String(ssh.remoteDir ?? '') || 'www',
      useKey: ssh.useKey !== false,
      hasPassword: !!ssh.password,
      keyPath: String(ssh.keyPath ?? ''),
      publicKey: publicKeyText(),
      passwordMode: ssh.useKey === false || (!ssh.keyPath && !keyExists && !!ssh.password),
      hasKey: !!(ssh.keyPath && existsSync(ssh.keyPath)) || keyExists
    },
    isp: { url: String(isp.url ?? ''), user: String(isp.user ?? ''), hasPassword: !!isp.password },
    hoster: {
      hasAccessKey: !!h.accessKey,
      hasSecretKey: !!h.secretKey,
      hasKeys: hosterReady(h),
      accessKeyHint: maskKey(String(h.accessKey ?? ''))
    },
    cf: {
      mode: cf.mode === 'key' ? 'key' : 'token',
      hasToken: !!cf.token,
      hasKey: !!(cf.email && cf.apiKey),
      email: String(cf.email ?? ''),
      tokenHint: maskKey(String(cf.token ?? '')),
      accountName: String(cf.accountName ?? ''),
      zoneCount: Number(cf.zoneCount) || 0,
      ready: cfReady(cf)
    }
  };
}

function activePlatform(cfg?: HostingConfig): HostPlatform | '' {
  const c = cfg ?? loadConfig();
  return PLATFORMS.includes(c.platform as HostPlatform) ? (c.platform as HostPlatform) : '';
}

interface ActionOut {
  ok: boolean;
  error?: string;
  [k: string]: unknown;
}

function cap(s: string, n: number): string {
  const t = String(s ?? '');
  return t.length > n ? t.slice(0, n) + '\n… (обрезано)' : t;
}

async function testSsh(ssh: SshCfg): Promise<ActionOut> {
  if (!ssh.host || !ssh.user) return { ok: false, error: 'Не заполнены адрес сервера или логин SSH' };
  const r = await runSsh(ssh, 'echo PANEL_TOR_OK; uname -sr 2>/dev/null || true', { timeoutMs: 25000 });
  const lines = r.stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && l !== 'PANEL_TOR_OK');
  if (r.stdout.includes('PANEL_TOR_OK')) {
    return { ok: true, summary: 'SSH-подключение работает' + (lines[0] ? ' (' + lines[0].slice(0, 80) + ')' : '') };
  }
  return { ok: false, error: r.error || 'SSH не ответил подтверждением' };
}

async function testIsp(isp: IspCfg): Promise<ActionOut> {
  if (!ispReady(isp)) return { ok: false, error: 'Не заполнены адрес панели, логин или пароль ISPmanager' };
  const r = await ispCall(isp, 'webdomain');
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, summary: 'ISPmanager на связи, сайтов: ' + ispElems(r.data).length };
}

async function testHoster(h: HosterCfg): Promise<ActionOut> {
  if (!hosterReady(h)) return { ok: false, error: 'Не заполнены Access-Key и Secret-Key Hoster.by API' };
  const o = await hosterOrders(h);
  if (!o.ok) return { ok: false, error: o.error };
  return { ok: true, summary: 'Hoster.by API на связи, DNS-заказов: ' + (o.orders?.length ?? 0) };
}

async function testCf(cf: CfCfg): Promise<ActionOut> {
  const r = await cfVerify(cf);
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, summary: r.summary };
}

async function runAction(input: Record<string, unknown>): Promise<ActionOut> {
  const cfg = loadConfig();
  const action = String(input.action ?? '').trim().toLowerCase();
  const platform = activePlatform(cfg);
  if (!platform) return { ok: false, error: 'Хостинг не настроен: выбери платформу в Интеграции → Хостинг' };
  const platformLabel = PLATFORM_LABELS[platform];
  const need = (p: HostPlatform, what: string): ActionOut | null => {
    if (platform === p) return null;
    return {
      ok: false,
      error: 'Действие «' + what + '» работает на платформе ' + PLATFORM_LABELS[p] + ', а сейчас выбрана ' + platformLabel + '. Сменить платформу или действие можно в Интеграции → Хостинг.'
    };
  };

  if (action === 'status' || action === 'info') {
    const st = hostingStatus();
    return { ok: true, status: st };
  }
  if (action === 'test') {
    if (platform === 'ssh') return await testSsh(cfg.ssh ?? {});
    if (platform === 'isp') return await testIsp(cfg.isp ?? {});
    if (platform === 'cf') return await testCf(cfg.cf ?? {});
    return await testHoster(cfg.hoster ?? {});
  }

  if (action === 'ssh_exec' || action === 'exec') {
    const bad = need('ssh', 'ssh_exec');
    if (bad) return bad;
    const cmd = String(input.cmd ?? input.command ?? '').trim();
    if (!cmd) return { ok: false, error: 'Укажи команду: cmd' };
    const r = await runSsh(cfg.ssh ?? {}, cmd, { timeoutMs: 60000 });
    return {
      ok: r.ok,
      code: r.code,
      stdout: cap(r.stdout, 8000),
      stderr: cap(r.stderr, 3000),
      ...(r.error ? { error: cap(r.error, 600) } : {})
    };
  }

  if (action === 'ssh_upload' || action === 'upload') {
    const bad = need('ssh', 'ssh_upload');
    if (bad) return bad;
    const raw = Array.isArray(input.files) ? (input.files as Record<string, unknown>[]) : [];
    if (!raw.length) return { ok: false, error: 'Передай файлы: files [{path, content} или {path, contentBase64}]' };
    if (raw.length > 300) return { ok: false, error: 'Слишком много файлов за раз: ' + raw.length + ' (можно до 300)' };
    let total = 0;
    const files: UploadFile[] = [];
    for (const f of raw) {
      const rel = safeRelPath(String(f.path ?? ''));
      if (!rel) return { ok: false, error: 'Некорректный путь файла: ' + String(f.path ?? '').slice(0, 80) };
      let data: Buffer;
      if (typeof f.contentBase64 === 'string') data = Buffer.from(f.contentBase64, 'base64');
      else if (typeof f.content === 'string') data = Buffer.from(f.content, 'utf8');
      else return { ok: false, error: 'У файла ' + rel + ' нет содержимого (content или contentBase64)' };
      total += data.length;
      if (total > 20 * 1024 * 1024) return { ok: false, error: 'Слишком большой объём за раз (больше 20 МБ)' };
      files.push({ path: rel, data });
    }
    const r = await sshUpload(cfg.ssh ?? {}, files, typeof input.remoteDir === 'string' ? input.remoteDir : undefined);
    return {
      ok: r.ok,
      written: r.written,
      bytes: r.bytes,
      ...(r.failed ? { failed: r.failed } : {}),
      ...(r.error ? { error: r.error } : {})
    };
  }

  if (action === 'deploy' || action === 'publish') {
    const bad = need('ssh', 'deploy');
    if (bad) return bad;
    const r = await deployFolder(cfg.ssh ?? {}, String(input.dir ?? ''), typeof input.remoteDir === 'string' ? input.remoteDir : undefined);
    return { ...r, ok: r.ok };
  }

  if (action === 'sites') {
    const bad = need('isp', 'sites');
    if (bad) return bad;
    return (await ispSites(cfg.isp ?? {})) as ActionOut;
  }
  if (action === 'databases') {
    const bad = need('isp', 'databases');
    if (bad) return bad;
    return (await ispDatabases(cfg.isp ?? {})) as ActionOut;
  }

  if (action === 'dns_list' || action === 'dns_records' || action === 'dns_add' || action === 'dns_update' || action === 'dns_delete' || action === 'vps_list') {
    const bad = need('hoster', action);
    if (bad) return bad;
    const h = cfg.hoster ?? {};
    if (action === 'dns_list') {
      return (await hosterOrders(h)) as ActionOut;
    }
    if (action === 'vps_list') {
      return (await hosterVps(h)) as ActionOut;
    }
    if (action === 'dns_records') {
      return (await hosterRecords(h, String(input.domain ?? ''), String(input.type ?? 'A'))) as ActionOut;
    }
    if (action === 'dns_add') {
      const type = String(input.type ?? 'A').trim().toUpperCase();
      if (!DNS_TYPES.includes(type)) return { ok: false, error: 'Неизвестный тип записи: ' + type };
      const content = String(input.content ?? input.value ?? '').trim();
      if (!content) return { ok: false, error: 'Укажи значение записи: content' };
      const o = await hosterOrderId(h, String(input.domain ?? ''));
      if (!o.ok || !o.id || !o.domain) return { ok: false, error: o.error };
      const ttl = Math.min(86400, Math.max(60, Number(input.ttl) || 3600));
      const fqdn = fqdnFor(String(input.name ?? ''), o.domain, type);
      const r = await hosterCall(h, 'POST', '/dns/orders/' + encodeURIComponent(o.id) + '/records/' + type, {
        name: fqdn,
        ttl,
        records: [{ content, disabled: false }]
      });
      return {
        ok: r.ok,
        domain: o.domain,
        type,
        fqdn,
        content,
        ttl,
        ...(r.ok ? {} : { error: r.error })
      };
    }
    if (action === 'dns_update') {
      const type = String(input.type ?? 'A').trim().toUpperCase();
      if (!DNS_TYPES.includes(type)) return { ok: false, error: 'Неизвестный тип записи: ' + type };
      const content = String(input.content ?? input.value ?? '').trim();
      if (!content) return { ok: false, error: 'Укажи новое значение записи: content' };
      const o = await hosterOrderId(h, String(input.domain ?? ''));
      if (!o.ok || !o.id || !o.domain) return { ok: false, error: o.error };
      const fqdn = input.fqdn ? String(input.fqdn) : fqdnFor(String(input.name ?? ''), o.domain, type);
      const ttl = Math.min(86400, Math.max(60, Number(input.ttl) || 3600));
      const r = await hosterCall(h, 'PATCH', '/dns/orders/' + encodeURIComponent(o.id) + '/records/' + type + '/' + encodeURIComponent(fqdn), {
        ttl,
        records: [{ content, disabled: false }]
      });
      return { ok: r.ok, domain: o.domain, type, fqdn, content, ttl, ...(r.ok ? {} : { error: r.error }) };
    }
    // dns_delete
    const type = String(input.type ?? 'A').trim().toUpperCase();
    const o = await hosterOrderId(h, String(input.domain ?? ''));
    if (!o.ok || !o.id || !o.domain) return { ok: false, error: o.error };
    const fqdn = input.fqdn ? String(input.fqdn) : fqdnFor(String(input.name ?? ''), o.domain, type);
    const r = await hosterCall(h, 'DELETE', '/dns/orders/' + encodeURIComponent(o.id) + '/records/' + type + '/' + encodeURIComponent(fqdn));
    return { ok: r.ok, domain: o.domain, type, fqdn, ...(r.ok ? {} : { error: r.error }) };
  }

  if (
    action === 'cf_zones' ||
    action === 'cf_dns_records' ||
    action === 'cf_dns_add' ||
    action === 'cf_dns_update' ||
    action === 'cf_dns_delete' ||
    action === 'cf_zone_settings' ||
    action === 'cf_zone_set' ||
    action === 'cf_purge_cache'
  ) {
    const bad = need('cf', action);
    if (bad) return bad;
    const c = cfg.cf ?? {};
    if (!cfReady(c)) {
      return { ok: false, error: 'Cloudflare не настроен: вставь API-токен или email и Global API Key в Интеграции → Хостинг' };
    }
    if (action === 'cf_zones') return (await cfZonesAction(c)) as ActionOut;
    if (action === 'cf_dns_records') return (await cfDnsRecords(c, input.domain, input.type)) as ActionOut;
    if (action === 'cf_dns_add') return (await cfDnsAdd(c, input)) as ActionOut;
    if (action === 'cf_dns_update') return (await cfDnsUpdate(c, input)) as ActionOut;
    if (action === 'cf_dns_delete') return (await cfDnsDelete(c, input)) as ActionOut;
    if (action === 'cf_zone_settings') return (await cfZoneSettings(c, input.domain)) as ActionOut;
    if (action === 'cf_zone_set') {
      let changes: Record<string, unknown> = {};
      if (input.settings && typeof input.settings === 'object' && !Array.isArray(input.settings)) {
        changes = { ...(input.settings as Record<string, unknown>) };
      } else if (typeof input.settings === 'string' && input.settings.trim()) {
        try {
          const parsed = JSON.parse(input.settings);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) changes = parsed as Record<string, unknown>;
        } catch {
          return { ok: false, error: 'settings должен быть объектом вида {"ssl":"full","always_use_https":"on"}' };
        }
      }
      if (input.setting !== undefined) changes[String(input.setting)] = input.value;
      return (await cfZoneSet(c, input.domain, changes)) as ActionOut;
    }
    return (await cfPurgeCache(c, input.domain, input.urls ?? input.files ?? input.url)) as ActionOut;
  }

  return { ok: false, error: 'Неизвестное действие хостинга: ' + action };
}

/* ---------------- маршруты ---------------- */

type Guard = (req: any, reply: any) => Promise<void>;

function setOrDelete(obj: Record<string, any>, key: string, val: unknown, opts: { keepEmpty?: boolean } = {}): void {
  if (val === undefined) return;
  if (val === null) {
    delete obj[key];
    return;
  }
  const s = typeof val === 'string' ? val.trim() : val;
  if (s === '' && opts.keepEmpty) return;
  if (s === '') {
    delete obj[key];
    return;
  }
  obj[key] = s;
}

export function registerHosting(app: any, guard: Guard): void {
  app.get('/api/hosting/status', { preHandler: guard }, async () => hostingStatus());

  app.post('/api/hosting/platform', { preHandler: guard }, async (req: any, reply: any) => {
    const p = String(req.body?.platform ?? '').trim();
    if (!PLATFORMS.includes(p as HostPlatform)) {
      return reply.code(400).send({ ok: false, error: 'Неизвестная платформа: ' + p + ' (можно ssh, isp, hoster, cf)' });
    }
    const cfg = loadConfig();
    cfg.platform = p as HostPlatform;
    saveConfig(cfg);
    return hostingStatus();
  });

  app.post('/api/hosting/config', { preHandler: guard }, async (req: any, reply: any) => {
    const b = req.body ?? {};
    const cfg = loadConfig();
    if (b.platform !== undefined) {
      const p = String(b.platform).trim();
      if (!PLATFORMS.includes(p as HostPlatform)) {
        return reply.code(400).send({ ok: false, error: 'Неизвестная платформа: ' + p });
      }
      cfg.platform = p as HostPlatform;
    }
    if (b.ssh && typeof b.ssh === 'object') {
      const s: SshCfg = cfg.ssh ?? {};
      const p = b.ssh as Record<string, unknown>;
      if (p.host !== undefined) {
        const host = String(p.host ?? '').trim();
        if (host && !validHost(host)) {
          return reply.code(400).send({ ok: false, error: 'Некорректный адрес сервера SSH: ' + host.slice(0, 60) });
        }
        setOrDelete(s as Record<string, any>, 'host', host);
      }
      if (p.port !== undefined && p.port !== null && p.port !== '') {
        const port = Number(p.port);
        if (!Number.isInteger(port) || port < 1 || port > 65535) {
          return reply.code(400).send({ ok: false, error: 'Порт SSH должен быть числом от 1 до 65535' });
        }
        s.port = port;
      }
      if (p.user !== undefined) setOrDelete(s as Record<string, any>, 'user', String(p.user ?? '').trim());
      if (p.password !== undefined) {
        if (p.password === null) delete s.password;
        else if (String(p.password) !== '') s.password = String(p.password);
      }
      if (p.useKey !== undefined) s.useKey = !!p.useKey;
      if (p.remoteDir !== undefined) {
        const dir = String(p.remoteDir ?? '').trim();
        if (dir && !safeRelPath(dir)) {
          return reply.code(400).send({ ok: false, error: 'Папка на хостинге: только относительный путь без .., например www или public_html' });
        }
        s.remoteDir = dir;
      }
      if (p.keyPath !== undefined) {
        if (p.keyPath === null || String(p.keyPath) === '') delete s.keyPath;
        else s.keyPath = String(p.keyPath).trim();
      }
      cfg.ssh = s;
    }
    if (b.isp && typeof b.isp === 'object') {
      const s: IspCfg = cfg.isp ?? {};
      const p = b.isp as Record<string, unknown>;
      if (p.url !== undefined) {
        const url = String(p.url ?? '').trim();
        if (url && !/^(https?:\/\/)?[A-Za-z0-9._:\-\[\]]+(\/[^\s]*)?$/i.test(url)) {
          return reply.code(400).send({ ok: false, error: 'Некорректный адрес панели ISPmanager' });
        }
        setOrDelete(s as Record<string, any>, 'url', url);
      }
      if (p.user !== undefined) setOrDelete(s as Record<string, any>, 'user', String(p.user ?? '').trim());
      if (p.password !== undefined) {
        if (p.password === null) delete s.password;
        else if (String(p.password) !== '') s.password = String(p.password);
      }
      cfg.isp = s;
    }
    if (b.hoster && typeof b.hoster === 'object') {
      const s: HosterCfg = cfg.hoster ?? {};
      const p = b.hoster as Record<string, unknown>;
      if (p.accessKey !== undefined) {
        if (p.accessKey === null) delete s.accessKey;
        else if (String(p.accessKey).trim() !== '') s.accessKey = String(p.accessKey).trim();
      }
      if (p.secretKey !== undefined) {
        if (p.secretKey === null) delete s.secretKey;
        else if (String(p.secretKey).trim() !== '') s.secretKey = String(p.secretKey).trim();
      }
      cfg.hoster = s;
    }
    if (b.cf && typeof b.cf === 'object') {
      const s: CfCfg = cfg.cf ?? {};
      const p = b.cf as Record<string, unknown>;
      if (p.mode !== undefined) s.mode = String(p.mode).trim().toLowerCase() === 'key' ? 'key' : 'token';
      if (p.token !== undefined) {
        if (p.token === null) delete s.token;
        else if (String(p.token).trim() !== '') s.token = String(p.token).trim();
      }
      if (p.email !== undefined) {
        if (p.email === null) delete s.email;
        else if (String(p.email).trim() !== '') s.email = String(p.email).trim();
      }
      if (p.apiKey !== undefined) {
        if (p.apiKey === null) delete s.apiKey;
        else if (String(p.apiKey).trim() !== '') s.apiKey = String(p.apiKey).trim();
      }
      if (p.accountName !== undefined) s.accountName = String(p.accountName ?? '').trim();
      if (p.zoneCount !== undefined) s.zoneCount = Number(p.zoneCount) || 0;
      if (p.verifiedAt !== undefined) s.verifiedAt = Number(p.verifiedAt) || undefined;
      if (s.mode === undefined) s.mode = s.email && s.apiKey && !s.token ? 'key' : 'token';
      cfg.cf = s;
    }
    saveConfig(cfg);
    hosterCache = null;
    return hostingStatus();
  });

  app.post('/api/hosting/reset', { preHandler: guard }, async () => {
    try {
      if (existsSync(configFile())) rmSync(configFile(), { force: true });
    } catch {
      /* ignore */
    }
    hosterCache = null;
    return hostingStatus();
  });

  app.post('/api/hosting/keygen', { preHandler: guard }, async (req: any) => {
    const r = await createKey(!!req.body?.force);
    return { ...r, status: hostingStatus() };
  });

  app.post('/api/hosting/test', { preHandler: guard }, async (req: any) => {
    const cfg = loadConfig();
    const p = String(req.body?.platform ?? '').trim();
    const platform = p && PLATFORMS.includes(p as HostPlatform) ? (p as HostPlatform) : activePlatform(cfg);
    if (!platform) return { ok: false, error: 'Хостинг не настроен: выбери платформу в Интеграции → Хостинг' };
    if (platform === 'ssh') return await testSsh(cfg.ssh ?? {});
    if (platform === 'isp') return await testIsp(cfg.isp ?? {});
    if (platform === 'cf') {
      const r = await testCf(cfg.cf ?? {});
      if (r.ok) {
        const cur = loadConfig();
        const c = cur.cf ?? {};
        if (typeof r.summary === 'string') {
          const summary = r.summary;
          const acc = /аккаунт (.+)$/.exec(summary);
          const zc = /зон: (\d+)/.exec(summary);
          if (acc) c.accountName = acc[1].trim();
          if (zc) c.zoneCount = Number(zc[1]) || c.zoneCount;
          c.verifiedAt = Date.now();
          cur.cf = c;
          saveConfig(cur);
        }
      }
      return r;
    }
    return await testHoster(cfg.hoster ?? {});
  });

  app.post('/api/hosting/run', { preHandler: guard }, async (req: any) => {
    try {
      return await runAction((req.body ?? {}) as Record<string, unknown>);
    } catch (e) {
      return { ok: false, error: 'Ошибка хостинга: ' + String((e as Error)?.message || e).slice(0, 300) };
    }
  });
}
