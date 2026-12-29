/**
 * Хостинг владельца для настроек и агента: выбор платформы, сохранение доступов,
 * создание SSH-ключа и вызовы действий (команды, загрузка файлов, DNS и т. п.).
 *
 * Все секреты хранит личный сервер Project Tor (data/hosting.json, права 0600):
 * браузер получает только признак «пароль задан / ключ есть» и сам никогда
 * не отправляет пароль в модель.
 */
import { getServerUrl, getToken } from './api';
import { clearHostToken, hostToken } from './hostAuth';

export type HostPlatform = 'ssh' | 'isp' | 'hoster' | 'cf';

export interface HostingSshStatus {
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
}

export interface HostingStatus {
  ok?: boolean;
  platform: HostPlatform | '';
  platformLabel: string;
  configured: boolean;
  ready: boolean;
  ssh: HostingSshStatus;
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

export interface HostingTestResult {
  ok: boolean;
  summary?: string;
  error?: string;
}

export const HOSTING_PLATFORMS: { id: HostPlatform; title: string; sub: string }[] = [
  {
    id: 'ssh',
    title: 'SSH / SFTP',
    sub: 'Свой сервер или shared-хостинг (Hoster.by, Beget, Timeweb…): файлы, команды и выкладка сайта'
  },
  {
    id: 'isp',
    title: 'ISPmanager',
    sub: 'Панель хостинга: сайты, домены и базы данных по логину и паролю'
  },
  {
    id: 'hoster',
    title: 'Hoster.by API',
    sub: 'DNS-записи и облачные серверы по Access-Key и Secret-Key'
  },
  {
    id: 'cf',
    title: 'Cloudflare',
    sub: 'DNS-записи с оранжевым облаком, SSL и очистка кэша по API-токену или Global API Key'
  }
];

/** Понятное сообщение, когда хостинг не настроен. */
export const HOSTING_NEED_SETUP =
  'Хостинг не настроен. Пользователю нужно открыть Интеграции → Хостинг, выбрать платформу (SSH/SFTP, ISPmanager, Hoster.by API или Cloudflare) и авторизоваться: вставить данные доступа. Для SSH можно создать ключ кнопкой «Создать SSH-ключ» и добавить его в панель хостинга, для Cloudflare — вставить API-токен с правами Zone:Read, Zone:DNS:Edit и Cache Purge или email и Global API Key.';

/**
 * Вызов личного сервера. null — сервера рядом нет (статическая версия сайта).
 * Ошибки с текстом (неверный пароль, нет связи) пробрасывает наружу.
 */
async function srv(path: string, init: RequestInit = {}, timeoutMs = 25000): Promise<Record<string, unknown> | null> {
  let token = '';
  try {
    token = getToken() || (await hostToken()) || '';
  } catch {
    token = '';
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const send = (tk: string) =>
      fetch(getServerUrl() + path, {
        ...init,
        signal: ctrl.signal,
        headers: {
          ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...(tk ? { authorization: 'Bearer ' + tk } : {}),
          ...(init.headers ?? {})
        }
      });
    let res: Response;
    try {
      res = await send(token);
    } catch {
      return null;
    }
    if (res.status === 401 && token) {
      clearHostToken();
      try {
        const fresh = await hostToken(true);
        if (fresh) res = await send(fresh);
      } catch {
        /* нет свежего токена */
      }
    }
    const ct = (res.headers.get('content-type') ?? '').toLowerCase();
    if (!ct.includes('application/json')) return null;
    let data: unknown = null;
    try {
      data = await res.json();
    } catch {
      return null;
    }
    if (!res.ok) {
      const err = data && typeof data === 'object' ? String((data as Record<string, unknown>).error ?? '') : '';
      throw new Error(err || 'Сервер ответил ' + res.status);
    }
    return (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  } finally {
    clearTimeout(timer);
  }
}

async function needSrv(path: string, init: RequestInit = {}, timeoutMs = 25000): Promise<Record<string, unknown>> {
  const r = await srv(path, init, timeoutMs);
  if (!r) throw new Error('Личный сервер Project Tor не отвечает: хостинг настраивается только на нём');
  return r;
}

const jsonInit = (method: string, body?: unknown): RequestInit => ({
  method,
  ...(body !== undefined ? { body: JSON.stringify(body) } : {})
});

export async function hostingStatus(): Promise<HostingStatus> {
  return (await needSrv('/api/hosting/status')) as unknown as HostingStatus;
}

export async function hostingPlatform(platform: HostPlatform): Promise<HostingStatus> {
  return (await needSrv('/api/hosting/platform', jsonInit('POST', { platform }))) as unknown as HostingStatus;
}

export async function hostingSave(patch: Record<string, unknown>): Promise<HostingStatus> {
  return (await needSrv('/api/hosting/config', jsonInit('POST', patch))) as unknown as HostingStatus;
}

export async function hostingReset(): Promise<HostingStatus> {
  return (await needSrv('/api/hosting/reset', jsonInit('POST', {}))) as unknown as HostingStatus;
}

export async function hostingKeygen(force = false): Promise<{ ok: boolean; publicKey?: string; keyPath?: string; created?: boolean; error?: string }> {
  const r = await needSrv('/api/hosting/keygen', jsonInit('POST', { force }), 30000);
  return r as unknown as { ok: boolean; publicKey?: string; keyPath?: string; created?: boolean; error?: string };
}

export async function hostingTest(platform?: HostPlatform): Promise<HostingTestResult> {
  const r = await needSrv('/api/hosting/test', jsonInit('POST', platform ? { platform } : {}), 40000);
  return r as unknown as HostingTestResult;
}

export async function hostingRun(action: string, params: Record<string, unknown> = {}, timeoutMs = 120000): Promise<Record<string, unknown>> {
  return await needSrv('/api/hosting/run', jsonInit('POST', { ...params, action }), timeoutMs);
}
