/**
 * SSH-туннели для доступа к серверу Project Tor на компьютере без UPnP
 * и без Cloudflare: обратный проброс порта (ssh -R) на свой сервер
 * или быстрый публичный SSH-туннель localhost.run (выдаёт https-ссылку).
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

export interface SshConfig {
  enabled: boolean;
  host: string;
  port: number;
  user: string;
  password?: string;
  key?: string;
  /** Порт на удалённом сервере (по умолчанию совпадает с портом сервера). */
  remotePort: number;
  /** Публичный адрес для телефона (если перед SSH-портом стоит nginx/HTTPS). */
  publicUrl?: string;
}

export interface SshConfigPublic {
  enabled: boolean;
  host: string;
  port: number;
  user: string;
  remotePort: number;
  publicUrl?: string;
  hasPassword: boolean;
  hasKey: boolean;
}

export interface SshStatus {
  state: 'off' | 'starting' | 'on' | 'error';
  url?: string;
  error?: string;
  mode?: 'own' | 'quick';
}

const DEFAULT_CFG: SshConfig = { enabled: false, host: '', port: 22, user: '', remotePort: 0 };

function dataDir(): string {
  const dir = process.env.PANEL_DATA_DIR || resolve(process.cwd(), '.data');
  try {
    mkdirSync(dir, { recursive: true });
  } catch {
    /* уже есть или нет доступа */
  }
  return dir;
}

function cfgPath(): string {
  return resolve(dataDir(), 'ssh-tunnel.json');
}

export function loadSshConfig(): SshConfig {
  try {
    const raw = JSON.parse(readFileSync(cfgPath(), 'utf8')) as Partial<SshConfig>;
    return {
      enabled: !!raw.enabled,
      host: String(raw.host ?? '').trim(),
      port: Number(raw.port) > 0 ? Number(raw.port) : 22,
      user: String(raw.user ?? '').trim(),
      password: typeof raw.password === 'string' ? raw.password : undefined,
      key: typeof raw.key === 'string' ? raw.key : undefined,
      remotePort: Number(raw.remotePort) > 0 ? Number(raw.remotePort) : 0,
      publicUrl: String(raw.publicUrl ?? '').trim() || undefined
    };
  } catch {
    return { ...DEFAULT_CFG };
  }
}

export function publicSshConfig(cfg = loadSshConfig()): SshConfigPublic {
  return {
    enabled: cfg.enabled,
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    remotePort: cfg.remotePort,
    ...(cfg.publicUrl ? { publicUrl: cfg.publicUrl } : {}),
    hasPassword: !!cfg.password,
    hasKey: !!cfg.key
  };
}

export function saveSshConfig(input: Record<string, unknown>): SshConfig {
  const cur = loadSshConfig();
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const num = (v: unknown, def: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 && n < 65536 ? Math.round(n) : def;
  };
  const next: SshConfig = {
    enabled: input.enabled === undefined ? cur.enabled : !!input.enabled,
    host: input.host === undefined ? cur.host : str(input.host),
    port: input.port === undefined ? cur.port : num(input.port, 22),
    user: input.user === undefined ? cur.user : str(input.user),
    password: input.password === undefined ? cur.password : typeof input.password === 'string' && input.password ? input.password : undefined,
    key: input.key === undefined ? cur.key : typeof input.key === 'string' && input.key.trim() ? input.key : undefined,
    remotePort: input.remotePort === undefined ? cur.remotePort : num(input.remotePort, 0),
    publicUrl: input.publicUrl === undefined ? cur.publicUrl : str(input.publicUrl) || undefined
  };
  try {
    writeFileSync(cfgPath(), JSON.stringify(next, null, 2), 'utf8');
    try {
      chmodSync(cfgPath(), 0o600);
    } catch {
      /* Windows ACL */
    }
  } catch {
    /* не смогли сохранить — останется в памяти процесса */
  }
  return next;
}

let child: ChildProcess | null = null;
let status: SshStatus = { state: 'off' };
let gen = 0;
let stopTimer: NodeJS.Timeout | null = null;

export function sshStatus(): SshStatus {
  return { ...status };
}

function sshBin(): string {
  if (process.platform === 'win32') {
    const p = 'C:\\Windows\\System32\\OpenSSH\\ssh.exe';
    if (existsSync(p)) return p;
  }
  return 'ssh';
}

function cleanAnsi(s: string): string {
  return s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/[\r\n]+/g, ' ').trim();
}

export function stopSshTunnel(): void {
  gen++;
  if (stopTimer) {
    clearTimeout(stopTimer);
    stopTimer = null;
  }
  if (child) {
    try {
      child.kill();
    } catch {
      /* уже завершён */
    }
    child = null;
  }
  status = { state: 'off' };
}

interface SpawnOpts {
  args: string[];
  env: NodeJS.ProcessEnv;
  mode: 'own' | 'quick';
  urlResolver: (line: string) => string | null;
  fallbackUrl?: string;
  settleMs: number;
}

function spawnTunnel(opts: SpawnOpts): Promise<SshStatus> {
  return new Promise((resolveStart) => {
    const myGen = ++gen;
    status = { state: 'starting', mode: opts.mode };
    const out: string[] = [];
    let settled = false;
    let startedOn = false;
    const fail = (msg: string) => {
      if (myGen !== gen) return;
      status = { state: 'error', mode: opts.mode, error: msg || 'SSH-туннель не поднялся' };
      if (!settled) {
        settled = true;
        resolveStart(sshStatus());
      }
    };
    const markOn = (url?: string) => {
      if (myGen !== gen || status.state === 'error') return;
      startedOn = true;
      const u = url || opts.fallbackUrl || '';
      status = { state: 'on', mode: opts.mode, ...(u ? { url: u } : {}) };
      if (!settled) {
        settled = true;
        resolveStart(sshStatus());
      }
    };
    let proc: ChildProcess;
    try {
      proc = spawn(sshBin(), opts.args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: opts.env });
    } catch (e) {
      fail('Не удалось запустить ssh: ' + String((e as Error)?.message || e));
      return;
    }
    child = proc;
    const onData = (buf: Buffer) => {
      const text = buf.toString('utf8');
      out.push(text);
      if (out.length > 60) out.shift();
      for (const rawLine of text.split(/\r?\n/)) {
        const u = opts.urlResolver(rawLine);
        if (u) {
          markOn(u);
          break;
        }
      }
    };
    proc.stdout?.on('data', onData);
    proc.stderr?.on('data', onData);
    proc.on('error', (err) => fail('Не удалось запустить ssh: ' + err.message + (process.platform === 'win32' ? '. Проверь, что в Windows включён клиент OpenSSH.' : '')));
    proc.on('exit', (code) => {
      if (child === proc) child = null;
      if (myGen !== gen) return;
      if (status.state === 'on') {
        status = { state: 'error', mode: opts.mode, error: 'SSH-туннель оборвался (код ' + (code ?? '?') + ')' };
        return;
      }
      const tail = cleanAnsi(out.join(' ')).slice(-300);
      fail(tail || 'ssh завершился с кодом ' + (code ?? '?'));
    });
    stopTimer = setTimeout(() => {
      if (myGen !== gen) return;
      if (!startedOn) markOn();
      else if (!settled) {
        settled = true;
        resolveStart(sshStatus());
      }
    }, opts.settleMs);
  });
}

function writeSecretFile(name: string, content: string): string {
  const p = resolve(dataDir(), name);
  writeFileSync(p, content, 'utf8');
  try {
    chmodSync(p, 0o600);
  } catch {
    /* Windows */
  }
  return p;
}

function askpassEnv(password: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  try {
    const passFile = writeSecretFile('ssh_pass.txt', password);
    if (process.platform === 'win32') {
      const bat = resolve(dataDir(), 'ssh_askpass.cmd');
      writeFileSync(bat, '@echo off\r\ntype "' + passFile + '"\r\n', 'utf8');
      env.SSH_ASKPASS = bat;
      env.SSH_ASKPASS_REQUIRE = 'force';
      env.DISPLAY = '1';
    } else {
      const sh = resolve(dataDir(), 'ssh_askpass.sh');
      writeFileSync(sh, '#!/bin/sh\ncat "' + passFile + '"\n', 'utf8');
      try {
        chmodSync(sh, 0o700);
      } catch {
        /* ок */
      }
      env.SSH_ASKPASS = sh;
      env.SSH_ASKPASS_REQUIRE = 'force';
      env.DISPLAY = ':0';
    }
  } catch {
    /* пароль не сохранить — ssh спросит и не сможет */
  }
  return env;
}

function baseArgs(cfg: SshConfig): string[] {
  const knownHosts = resolve(dataDir(), 'ssh_known_hosts');
  return [
    '-N',
    '-T',
    '-o',
    'StrictHostKeyChecking=no',
    '-o',
    'UserKnownHostsFile=' + knownHosts,
    '-o',
    'ExitOnForwardFailure=yes',
    '-o',
    'ConnectTimeout=12',
    '-o',
    'ServerAliveInterval=20',
    '-o',
    'ServerAliveCountMax=3'
  ];
}

/** Подключить обратный SSH-туннель на свой сервер. */
export function startOwnSshTunnel(localPort: number): Promise<SshStatus> {
  stopSshTunnel();
  const cfg = loadSshConfig();
  if (!cfg.host || !cfg.user) {
    status = { state: 'error', mode: 'own', error: 'Укажи SSH-сервер и логин' };
    return Promise.resolve(sshStatus());
  }
  const remotePort = cfg.remotePort > 0 ? cfg.remotePort : localPort;
  const env = cfg.password ? askpassEnv(cfg.password) : { ...process.env };
  const args = baseArgs(cfg);
  if (cfg.key) {
    const keyFile = writeSecretFile(process.platform === 'win32' ? 'ssh_key' : 'ssh_key', cfg.key.trim() + '\n');
    args.push('-i', keyFile);
  }
  if (!cfg.password && !cfg.key) args.push('-o', 'BatchMode=yes');
  args.push(
    '-o',
    'PreferredAuthentications=' + (cfg.password ? 'password,keyboard-interactive,publickey' : 'publickey,keyboard-interactive,password'),
    '-p',
    String(cfg.port || 22),
    '-R',
    '0.0.0.0:' + remotePort + ':127.0.0.1:' + localPort,
    cfg.user + '@' + cfg.host
  );
  const url = cfg.publicUrl ? cfg.publicUrl.replace(/\/+$/, '') : 'http://' + cfg.host + ':' + remotePort;
  return spawnTunnel({
    args,
    env,
    mode: 'own',
    urlResolver: () => null,
    fallbackUrl: url,
    settleMs: 4200
  });
}

/** Быстрый SSH-туннель без своего сервера: localhost.run выдаёт https-ссылку. */
export function startQuickSshTunnel(localPort: number): Promise<SshStatus> {
  stopSshTunnel();
  const knownHosts = resolve(dataDir(), 'ssh_known_hosts');
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.SSH_ASKPASS;
  const args = [
    '-T',
    '-o',
    'StrictHostKeyChecking=no',
    '-o',
    'UserKnownHostsFile=' + knownHosts,
    '-o',
    'ExitOnForwardFailure=yes',
    '-o',
    'ConnectTimeout=12',
    '-o',
    'ServerAliveInterval=20',
    '-o',
    'ServerAliveCountMax=3',
    '-o',
    'BatchMode=yes',
    '-R',
    '80:127.0.0.1:' + localPort,
    'nokey@localhost.run'
  ];
  return spawnTunnel({
    args,
    env,
    mode: 'quick',
    urlResolver: (line) => {
      const m = line.match(/https:\/\/(?!admin\.|docs\.|www\.|api\.)([a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:lhr\.life|localhost\.run))/i);
      return m ? m[0] : null;
    },
    settleMs: 12000
  });
}
