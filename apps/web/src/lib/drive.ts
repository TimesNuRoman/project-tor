/**
 * Облачный диск пользователя (Яндекс.Диск, Google Drive, Dropbox, OneDrive, WebDAV)
 * для настроек и агента: единый набор действий. Доступы хранит только личный сервер
 * Project Tor (data/drive.json, права 0600), в запросы к ИИ они не попадают.
 */
import { getServerUrl, getToken } from './api';
import { clearHostToken, hostToken } from './hostAuth';

export type DriveProviderId = 'yandex' | 'google' | 'dropbox' | 'onedrive' | 'webdav';

export interface DriveEntry {
  name: string;
  path: string;
  dir: boolean;
  size: number;
  modified?: number;
  mime?: string;
}

export interface DriveStatus {
  ok?: boolean;
  provider: DriveProviderId | '';
  providerLabel: string;
  configured: boolean;
  ready: boolean;
  account: string;
  used?: number;
  total?: number;
  updatedAt?: number;
}

export interface DriveProviderField {
  key: string;
  label: string;
  placeholder?: string;
  hint?: string;
  secret?: boolean;
}

export interface DriveProviderMeta {
  id: DriveProviderId;
  title: string;
  sub: string;
  help: string;
  helpUrl?: string;
  helpLabel?: string;
  fields: DriveProviderField[];
}

export const DRIVE_NEED_SETUP =
  'Облачный диск не подключён. Пользователю нужно открыть Интеграции → Облачный диск, выбрать сервис (Яндекс.Диск, Google Drive, Dropbox, OneDrive или WebDAV) и вставить доступы. После этого станут доступны список файлов, папки, загрузка, скачивание, удаление и перемещение.';

export const DRIVE_PROVIDERS: DriveProviderMeta[] = [
  {
    id: 'yandex',
    title: 'Яндекс.Диск',
    sub: 'REST API Диска по OAuth-токену',
    help: 'Создай приложение на oauth.yandex.ru с правом «Доступ к REST API Яндекс.Диска» и получи OAuth-токен — или вставь токен из приложения, где Диск уже разрешён.',
    helpUrl: 'https://oauth.yandex.ru/client/new',
    helpLabel: 'Приложение в Яндексе',
    fields: [
      {
        key: 'token',
        label: 'OAuth-токен',
        placeholder: 'y0_Ag… или токен приложения',
        secret: true,
        hint: 'Токен видит только твой Диск и не даёт доступа к почте и другим сервисам.'
      }
    ]
  },
  {
    id: 'google',
    title: 'Google Drive',
    sub: 'Google Drive API по OAuth-приложению',
    help: 'Создай OAuth-клиент в Google Cloud, включи Google Drive API и получи refresh token (удобно на OAuth Playground с галочкой «Use your own OAuth credentials» и scope https://www.googleapis.com/auth/drive).',
    helpUrl: 'https://developers.google.com/oauthplayground/',
    helpLabel: 'OAuth Playground',
    fields: [
      { key: 'clientId', label: 'Client ID', placeholder: '…apps.googleusercontent.com' },
      { key: 'clientSecret', label: 'Client secret', placeholder: 'GOCSPX-…', secret: true },
      { key: 'refreshToken', label: 'Refresh token', placeholder: '1//0…', secret: true }
    ]
  },
  {
    id: 'dropbox',
    title: 'Dropbox',
    sub: 'Dropbox API v2 по ключам приложения',
    help: 'В Dropbox Developers создай приложение, включи Permissions files.read.all и files.write, возьми App key и App secret на вкладке Settings, а refresh token — в разделе OAuth. Короткий access token тоже подойдёт.',
    helpUrl: 'https://www.dropbox.com/developers/apps',
    helpLabel: 'Dropbox Developers',
    fields: [
      { key: 'appKey', label: 'App key', placeholder: '••••••' },
      { key: 'appSecret', label: 'App secret', placeholder: '••••••', secret: true },
      { key: 'refreshToken', label: 'Refresh token', placeholder: '••••••', secret: true },
      { key: 'accessToken', label: 'Access token (если нет refresh)', placeholder: 'sl.…', secret: true }
    ]
  },
  {
    id: 'onedrive',
    title: 'OneDrive',
    sub: 'Microsoft Graph по OAuth-приложению',
    help: 'Зарегистрируй приложение в Microsoft Entra ID (Azure), добавь разрешения Microsoft Graph Files.ReadWrite и offline_access, получи refresh token. Tenant — common или id арендатора.',
    helpUrl: 'https://portal.azure.com/#blade/Microsoft_AAD_RegisteredApps/ApplicationsListBlade',
    helpLabel: 'Регистрация приложений',
    fields: [
      { key: 'clientId', label: 'Client ID', placeholder: 'Application (client) ID' },
      { key: 'clientSecret', label: 'Client secret', placeholder: 'значение секрета', secret: true },
      { key: 'refreshToken', label: 'Refresh token', placeholder: 'M.R3…', secret: true },
      { key: 'tenant', label: 'Tenant', placeholder: 'common' }
    ]
  },
  {
    id: 'webdav',
    title: 'WebDAV',
    sub: 'Nextcloud, ownCloud и любые серверы WebDAV',
    help: 'Адрес WebDAV: у Nextcloud — https://host/remote.php/dav/files/логин, у ownCloud — https://host/remote.php/webdav, у Яндекса — https://webdav.yandex.ru (нужен пароль приложения из Яндекс ID).',
    fields: [
      { key: 'url', label: 'Адрес WebDAV', placeholder: 'https://cloud.example.com/remote.php/dav/files/me' },
      { key: 'user', label: 'Логин', placeholder: 'логин или почта' },
      { key: 'password', label: 'Пароль', placeholder: 'пароль или пароль приложения', secret: true }
    ]
  }
];

async function srv(path: string, init: RequestInit = {}, timeoutMs = 30000): Promise<Record<string, unknown> | null> {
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

async function needSrv(path: string, init: RequestInit = {}, timeoutMs = 30000): Promise<Record<string, unknown>> {
  const r = await srv(path, init, timeoutMs);
  if (!r) throw new Error('Личный сервер Project Tor не отвечает: облачный диск настраивается только на нём');
  return r;
}

const jsonInit = (method: string, body?: unknown): RequestInit => ({
  method,
  ...(body !== undefined ? { body: JSON.stringify(body) } : {})
});

export async function driveStatus(): Promise<DriveStatus> {
  return (await needSrv('/api/drive/status')) as unknown as DriveStatus;
}

export async function driveConnect(
  provider: DriveProviderId,
  fields: Record<string, string>
): Promise<{ ok: boolean; status?: DriveStatus; error?: string }> {
  try {
    const r = await needSrv('/api/drive/connect', jsonInit('POST', { provider, ...fields }), 45000);
    return { ok: true, status: r.status as unknown as DriveStatus };
  } catch (e) {
    return { ok: false, error: (e as Error)?.message ?? 'Не удалось подключить диск' };
  }
}

export async function driveReset(): Promise<DriveStatus> {
  const r = await needSrv('/api/drive/reset', jsonInit('POST', {}), 30000);
  return r.status as unknown as DriveStatus;
}

export async function driveTest(): Promise<{ ok: boolean; account?: string; used?: number; total?: number; error?: string }> {
  const r = await needSrv('/api/drive/test', jsonInit('POST', {}), 45000);
  return r as unknown as { ok: boolean; account?: string; used?: number; total?: number; error?: string };
}

export async function driveRun(
  action: string,
  params: Record<string, unknown> = {},
  timeoutMs = 60000
): Promise<Record<string, unknown>> {
  return await needSrv('/api/drive/run', jsonInit('POST', { ...params, action }), timeoutMs);
}
