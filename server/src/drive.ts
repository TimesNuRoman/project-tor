/**
 * Облачный диск пользователя: Яндекс.Диск, Google Drive, Dropbox, OneDrive и WebDAV
 * (Nextcloud, ownCloud и любые другие). Доступы хранятся только на личном сервере
 * (data/drive.json, права 0600) и не попадают в запросы к ИИ.
 *
 * Единый набор операций для всех провайдеров: статус, список, скачивание, загрузка,
 * папка, удаление, перемещение. Маршруты требуют guard (как у других интеграций).
 */
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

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
  ok: true;
  provider: DriveProviderId | '';
  providerLabel: string;
  configured: boolean;
  ready: boolean;
  account: string;
  used?: number;
  total?: number;
  updatedAt?: number;
}

interface YandexCfg {
  token?: string;
}
interface GoogleCfg {
  clientId?: string;
  clientSecret?: string;
  refreshToken?: string;
}
interface DropboxCfg {
  accessToken?: string;
  appKey?: string;
  appSecret?: string;
  refreshToken?: string;
}
interface OneDriveCfg {
  clientId?: string;
  clientSecret?: string;
  refreshToken?: string;
  tenant?: string;
}
interface WebdavCfg {
  url?: string;
  user?: string;
  password?: string;
}

interface DriveConfig {
  provider?: DriveProviderId;
  yandex?: YandexCfg;
  google?: GoogleCfg;
  dropbox?: DropboxCfg;
  onedrive?: OneDriveCfg;
  webdav?: WebdavCfg;
  account?: string;
  used?: number;
  total?: number;
  updatedAt?: number;
}

const PROVIDER_LABELS: Record<DriveProviderId, string> = {
  yandex: 'Яндекс.Диск',
  google: 'Google Drive',
  dropbox: 'Dropbox',
  onedrive: 'OneDrive',
  webdav: 'WebDAV'
};

const DRIVE_MAX_BYTES = 25 * 1024 * 1024;

function dataRoot(): string {
  return process.env.PANEL_DATA_DIR ?? resolve(process.cwd(), 'data');
}
function configFile(): string {
  return join(dataRoot(), 'drive.json');
}
function loadConfig(): DriveConfig {
  try {
    const raw = JSON.parse(readFileSync(configFile(), 'utf8')) as DriveConfig;
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}
function saveConfig(cfg: DriveConfig): void {
  try {
    mkdirSync(dataRoot(), { recursive: true });
    cfg.updatedAt = Date.now();
    writeFileSync(configFile(), JSON.stringify(cfg, null, 1), { encoding: 'utf8', mode: 0o600 });
    try {
      chmodSync(configFile(), 0o600);
    } catch {
      /* Windows */
    }
  } catch {
    /* не смогли сохранить — сообщим при следующем чтении */
  }
}

function providerConfigured(cfg: DriveConfig, id: DriveProviderId): boolean {
  if (id === 'yandex') return !!cfg.yandex?.token;
  if (id === 'google') return !!(cfg.google?.clientId && cfg.google.clientSecret && cfg.google.refreshToken);
  if (id === 'dropbox') return !!(cfg.dropbox?.accessToken || (cfg.dropbox?.appKey && cfg.dropbox.appSecret && cfg.dropbox.refreshToken));
  if (id === 'onedrive') return !!(cfg.onedrive?.clientId && cfg.onedrive.clientSecret && cfg.onedrive.refreshToken);
  if (id === 'webdav') return !!cfg.webdav?.url;
  return false;
}

/* ---------------- пути и имена ---------------- */

function normPath(p: unknown): string {
  let s = String(p ?? '').replace(/\\/g, '/').trim();
  const parts = s.split('/').filter((x) => x && x !== '.');
  const out: string[] = [];
  for (const seg of parts) {
    if (seg === '..') {
      if (out.length) out.pop();
    } else out.push(seg);
  }
  return '/' + out.join('/');
}
function joinPath(dir: string, name: string): string {
  const d = normPath(dir);
  return d === '/' ? '/' + name : d + '/' + name;
}
function baseName(p: string): string {
  const s = normPath(p);
  return s.slice(s.lastIndexOf('/') + 1);
}
function dirName(p: string): string {
  const s = normPath(p);
  const i = s.lastIndexOf('/');
  return i <= 0 ? '/' : s.slice(0, i);
}
function safeName(v: unknown): string {
  let s = String(v ?? '').trim().replace(/[\\/]+/g, '_').replace(/[\u0000-\u001f\u007f]/g, '');
  if (s === '.' || s === '..') s = '_';
  if (!s) throw new Error('Пустое имя файла');
  return s.slice(0, 200);
}
function enc(s: string): string {
  return encodeURIComponent(s);
}
function encPath(p: string): string {
  return normPath(p)
    .split('/')
    .filter(Boolean)
    .map(encodeURIComponent)
    .join('/');
}

/* ---------------- HTTP ---------------- */

interface HttpRes {
  status: number;
  ok: boolean;
  headers: Headers;
  text: string;
  json: any;
}

async function http(url: string, init: RequestInit = {}, timeoutMs = 30000): Promise<HttpRes> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    let res: Response;
    try {
      res = await fetch(url, { ...init, signal: ctrl.signal });
    } catch (e) {
      const err = e as Error;
      throw new Error('нет связи с облаком: ' + (err?.name === 'AbortError' ? 'таймаут' : err?.message || String(e)));
    }
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: res.status, ok: res.ok, headers: res.headers, text, json };
  } finally {
    clearTimeout(timer);
  }
}

async function httpBin(
  url: string,
  init: RequestInit = {},
  timeoutMs = 60000
): Promise<{ status: number; ok: boolean; headers: Headers; data: Buffer }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    let res: Response;
    try {
      res = await fetch(url, { ...init, signal: ctrl.signal });
    } catch (e) {
      const err = e as Error;
      throw new Error('нет связи с облаком: ' + (err?.name === 'AbortError' ? 'таймаут' : err?.message || String(e)));
    }
    const ab = await res.arrayBuffer();
    return { status: res.status, ok: res.ok, headers: res.headers, data: Buffer.from(ab) };
  } finally {
    clearTimeout(timer);
  }
}

function apiMsg(r: HttpRes): string {
  const j = r.json;
  let msg = '';
  if (j && typeof j === 'object') {
    const e = (j as Record<string, unknown>).error;
    msg = String(
      (j as Record<string, unknown>).description ??
        (j as Record<string, unknown>).error_description ??
        (typeof e === 'string' ? e : e && typeof e === 'object' ? (e as Record<string, unknown>).message : '') ??
        (j as Record<string, unknown>).message ??
        ''
    );
  }
  if (!msg) msg = String(r.text ?? '').trim().slice(0, 200);
  if (!msg || msg === 'null') msg = 'ответ ' + r.status;
  return msg;
}

function apiErr(label: string, r: HttpRes): Error {
  if (r.status === 401) return new Error(label + ': доступ не принят (401) — проверь токен или ключи: ' + apiMsg(r));
  if (r.status === 403) return new Error(label + ': доступ запрещён (403): ' + apiMsg(r));
  if (r.status === 404) return new Error(label + ': не найдено (404): ' + apiMsg(r));
  if (r.status === 409) return new Error(label + ': уже существует (409)');
  return new Error(label + ': ' + apiMsg(r));
}

function driveErrorText(e: unknown): string {
  const msg = String((e as Error)?.message ?? e ?? '').trim();
  return msg || 'Ошибка облачного диска';
}

const tokenCache = new Map<string, { token: string; exp: number }>();

async function getAccessToken(
  cacheId: string,
  url: string,
  form: Record<string, string>,
  headers: Record<string, string> = {}
): Promise<string> {
  const hit = tokenCache.get(cacheId);
  if (hit && hit.exp > Date.now() + 30000) return hit.token;
  const r = await http(url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
    body: new URLSearchParams(form).toString()
  });
  if (!r.ok || !r.json?.access_token) throw new Error('не удалось обновить токен: ' + apiMsg(r));
  const token = String(r.json.access_token);
  const ttl = Math.max(60, Number(r.json.expires_in) || 3600);
  tokenCache.set(cacheId, { token, exp: Date.now() + ttl * 1000 });
  return token;
}

/* ---------------- провайдеры ---------------- */

interface DriveOps {
  me(cfg: DriveConfig): Promise<{ account: string; used?: number; total?: number }>;
  list(cfg: DriveConfig, path: string): Promise<DriveEntry[]>;
  download(cfg: DriveConfig, path: string): Promise<{ name: string; mime?: string; data: Buffer }>;
  upload(cfg: DriveConfig, dir: string, name: string, data: Buffer, mime?: string): Promise<DriveEntry>;
  mkdir(cfg: DriveConfig, path: string): Promise<void>;
  remove(cfg: DriveConfig, path: string): Promise<void>;
  move(cfg: DriveConfig, from: string, to: string): Promise<void>;
}

/* ---- Яндекс.Диск ---- */

const yandexBase = (): string => (process.env.DRIVE_YANDEX_BASE ?? 'https://cloud-api.yandex.net/v1/disk').replace(/\/+$/, '');
function yandexHeaders(cfg: DriveConfig): Record<string, string> {
  const token = String(cfg.yandex?.token ?? '').trim();
  if (!token) throw new Error('Не указан токен Яндекс.Диска');
  return { authorization: 'OAuth ' + token };
}
const yandex: DriveOps = {
  async me(cfg) {
    const r = await http(yandexBase() + '/?fields=user,used_space,total_space', { headers: yandexHeaders(cfg) });
    if (!r.ok) throw apiErr('Яндекс.Диск', r);
    const j = r.json ?? {};
    const user = j.user ?? {};
    return {
      account: String(user.login ?? user.display_name ?? 'Яндекс.Диск'),
      used: Number(j.used_space) || undefined,
      total: Number(j.total_space) || undefined
    };
  },
  async list(cfg, path) {
    const url = yandexBase() + '/resources?limit=200&sort=name&path=' + enc('disk:' + path);
    const r = await http(url, { headers: yandexHeaders(cfg) });
    if (!r.ok) throw apiErr('Яндекс.Диск', r);
    const items = Array.isArray(r.json?._embedded?.items) ? r.json._embedded.items : [];
    return items.map((it: Record<string, any>) => ({
      name: String(it.name ?? ''),
      path: it.path ? normPath(String(it.path).replace(/^disk:/, '')) : joinPath(path, String(it.name ?? '')),
      dir: it.type === 'dir',
      size: Number(it.size) || 0,
      modified: it.modified ? Date.parse(String(it.modified)) || undefined : undefined,
      mime: it.mime_type ? String(it.mime_type) : undefined
    }));
  },
  async download(cfg, path) {
    const r = await http(yandexBase() + '/resources/download?path=' + enc('disk:' + path), { headers: yandexHeaders(cfg) });
    if (!r.ok) throw apiErr('Яндекс.Диск', r);
    const href = String(r.json?.href ?? '');
    if (!href) throw new Error('Яндекс.Диск не выдал ссылку на скачивание');
    const b = await httpBin(href);
    if (!b.ok) throw new Error('Яндекс.Диск: не удалось скачать файл (' + b.status + ')');
    return { name: baseName(path), mime: b.headers.get('content-type') ?? undefined, data: b.data };
  },
  async upload(cfg, dir, name, data, mime) {
    const dest = joinPath(dir, safeName(name));
    const r = await http(yandexBase() + '/resources/upload?overwrite=true&path=' + enc('disk:' + dest), {
      headers: yandexHeaders(cfg)
    });
    if (!r.ok) throw apiErr('Яндекс.Диск', r);
    const href = String(r.json?.href ?? '');
    if (!href) throw new Error('Яндекс.Диск не выдал ссылку на загрузку');
    const b = await httpBin(href, {
      method: 'PUT',
      headers: { 'content-type': mime || 'application/octet-stream' },
      body: data as unknown as BodyInit
    });
    if (!b.ok) throw new Error('Яндекс.Диск: не удалось загрузить файл (' + b.status + ')');
    return { name: baseName(dest), path: dest, dir: false, size: data.length, mime };
  },
  async mkdir(cfg, path) {
    const r = await http(yandexBase() + '/resources?path=' + enc('disk:' + path), {
      method: 'PUT',
      headers: yandexHeaders(cfg)
    });
    if (!r.ok) throw apiErr('Яндекс.Диск', r);
  },
  async remove(cfg, path) {
    const r = await http(yandexBase() + '/resources?path=' + enc('disk:' + path) + '&permanently=true', {
      method: 'DELETE',
      headers: yandexHeaders(cfg)
    });
    if (!r.ok) throw apiErr('Яндекс.Диск', r);
  },
  async move(cfg, from, to) {
    const r = await http(
      yandexBase() + '/resources/move?from=' + enc('disk:' + from) + '&path=' + enc('disk:' + to) + '&overwrite=true',
      { method: 'POST', headers: yandexHeaders(cfg) }
    );
    if (!r.ok) throw apiErr('Яндекс.Диск', r);
  }
};

/* ---- Google Drive ---- */

const googleBase = (): string => (process.env.DRIVE_GOOGLE_BASE ?? 'https://www.googleapis.com/drive/v3').replace(/\/+$/, '');
const googleUploadBase = (): string =>
  (process.env.DRIVE_GOOGLE_UPLOAD_BASE ?? 'https://www.googleapis.com/upload/drive/v3').replace(/\/+$/, '');
const googleTokenUrl = (): string => process.env.DRIVE_GOOGLE_TOKEN_URL ?? 'https://oauth2.googleapis.com/token';

async function googleAuth(cfg: DriveConfig): Promise<Record<string, string>> {
  const c = cfg.google ?? {};
  if (!c.clientId || !c.clientSecret || !c.refreshToken) throw new Error('Не заполнены client id, client secret или refresh token Google');
  const token = await getAccessToken(
    'google:' + c.clientId + ':' + c.refreshToken.slice(-12),
    googleTokenUrl(),
    { client_id: c.clientId, client_secret: c.clientSecret, refresh_token: c.refreshToken, grant_type: 'refresh_token' }
  );
  return { authorization: 'Bearer ' + token };
}

async function gResolve(cfg: DriveConfig, path: string): Promise<string> {
  const p = normPath(path);
  if (p === '/') return 'root';
  const headers = await googleAuth(cfg);
  let parent = 'root';
  for (const seg of p.split('/').filter(Boolean)) {
    const q = "'" + parent + "' in parents and name = '" + seg.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "' and trashed = false";
    const r = await http(
      googleBase() + '/files?q=' + enc(q) + '&fields=' + enc('files(id,name,mimeType)') + '&pageSize=1',
      { headers }
    );
    if (!r.ok) throw apiErr('Google Drive', r);
    const first = Array.isArray(r.json?.files) ? r.json.files[0] : null;
    if (!first) throw new Error('Google Drive: не найдено «' + p + '»');
    parent = String(first.id);
  }
  return parent;
}
const google: DriveOps = {
  async me(cfg) {
    const headers = await googleAuth(cfg);
    const r = await http(googleBase() + '/about?fields=' + enc('user(emailAddress,displayName),storageQuota(limit,usage)'), { headers });
    if (!r.ok) throw apiErr('Google Drive', r);
    const j = r.json ?? {};
    const user = j.user ?? {};
    const quota = j.storageQuota ?? {};
    return {
      account: String(user.emailAddress ?? user.displayName ?? 'Google Drive'),
      used: Number(quota.usage) || undefined,
      total: Number(quota.limit) || undefined
    };
  },
  async list(cfg, path) {
    const headers = await googleAuth(cfg);
    const id = await gResolve(cfg, path);
    const out: DriveEntry[] = [];
    let pageToken = '';
    for (let page = 0; page < 5; page++) {
      const q = "'" + id + "' in parents and trashed = false";
      const url =
        googleBase() +
        '/files?q=' +
        enc(q) +
        '&fields=' +
        enc('files(id,name,mimeType,size,modifiedTime),nextPageToken') +
        '&pageSize=200' +
        (pageToken ? '&pageToken=' + enc(pageToken) : '');
      const r = await http(url, { headers });
      if (!r.ok) throw apiErr('Google Drive', r);
      for (const f of Array.isArray(r.json?.files) ? r.json.files : []) {
        out.push({
          name: String(f.name ?? ''),
          path: joinPath(path, String(f.name ?? '')),
          dir: String(f.mimeType ?? '') === 'application/vnd.google-apps.folder',
          size: Number(f.size) || 0,
          modified: f.modifiedTime ? Date.parse(String(f.modifiedTime)) || undefined : undefined,
          mime: f.mimeType ? String(f.mimeType) : undefined
        });
      }
      pageToken = String(r.json?.nextPageToken ?? '');
      if (!pageToken) break;
    }
    return out;
  },
  async download(cfg, path) {
    const headers = await googleAuth(cfg);
    const id = await gResolve(cfg, path);
    const b = await httpBin(googleBase() + '/files/' + enc(id) + '?alt=media', { headers });
    if (!b.ok) throw new Error('Google Drive: не удалось скачать файл (' + b.status + ')');
    return { name: baseName(path), mime: b.headers.get('content-type') ?? undefined, data: b.data };
  },
  async upload(cfg, dir, name, data, mime) {
    const headers = await googleAuth(cfg);
    const nm = safeName(name);
    const parentId = await gResolve(cfg, dir);
    const q = "'" + parentId + "' in parents and name = '" + nm.replace(/'/g, "\\'") + "' and trashed = false";
    const f = await http(googleBase() + '/files?q=' + enc(q) + '&fields=' + enc('files(id)') + '&pageSize=1', { headers });
    const existing = f.ok && Array.isArray(f.json?.files) && f.json.files[0] ? String(f.json.files[0].id) : '';
    const boundary = 'tor' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const meta = existing ? JSON.stringify({ name: nm }) : JSON.stringify({ name: nm, parents: [parentId] });
    const body = Buffer.concat([
      Buffer.from(
        '--' + boundary + '\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n' + meta +
          '\r\n--' + boundary + '\r\ncontent-type: ' + (mime || 'application/octet-stream') + '\r\n\r\n',
        'utf8'
      ),
      data,
      Buffer.from('\r\n--' + boundary + '--\r\n', 'utf8')
    ]);
    const url =
      googleUploadBase() +
      '/files' +
      (existing ? '/' + enc(existing) : '') +
      '?uploadType=multipart&fields=' +
      enc('id,name,mimeType,size,modifiedTime');
    const r = await http(url, {
      method: existing ? 'PATCH' : 'POST',
      headers: { ...headers, 'content-type': 'multipart/related; boundary=' + boundary },
      body: body as unknown as BodyInit
    });
    if (!r.ok) throw apiErr('Google Drive', r);
    const dest = joinPath(dir, nm);
    return { name: nm, path: dest, dir: false, size: data.length, mime };
  },
  async mkdir(cfg, path) {
    const headers = await googleAuth(cfg);
    const nm = baseName(path);
    const parentId = await gResolve(cfg, dirName(path));
    const r = await http(googleBase() + '/files?fields=' + enc('id,name'), {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ name: nm, mimeType: 'application/vnd.google-apps.folder', parents: [parentId] })
    });
    if (!r.ok) throw apiErr('Google Drive', r);
  },
  async remove(cfg, path) {
    const headers = await googleAuth(cfg);
    const id = await gResolve(cfg, path);
    const r = await http(googleBase() + '/files/' + enc(id), { method: 'DELETE', headers });
    if (!r.ok) throw apiErr('Google Drive', r);
  },
  async move(cfg, from, to) {
    const headers = await googleAuth(cfg);
    const id = await gResolve(cfg, from);
    const addP = await gResolve(cfg, dirName(to));
    const remP = await gResolve(cfg, dirName(from));
    const r = await http(
      googleBase() + '/files/' + enc(id) + '?addParents=' + enc(addP) + '&removeParents=' + enc(remP) + '&fields=' + enc('id'),
      {
        method: 'PATCH',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({ name: baseName(to) })
      }
    );
    if (!r.ok) throw apiErr('Google Drive', r);
  }
};

/* ---- Dropbox ---- */

const dropboxBase = (): string => (process.env.DRIVE_DROPBOX_BASE ?? 'https://api.dropboxapi.com/2').replace(/\/+$/, '');
const dropboxContentBase = (): string =>
  (process.env.DRIVE_DROPBOX_CONTENT_BASE ?? 'https://content.dropboxapi.com/2').replace(/\/+$/, '');
const dropboxTokenUrl = (): string => process.env.DRIVE_DROPBOX_OAUTH_BASE ?? 'https://api.dropboxapi.com/oauth2/token';

function dbxPath(path: string): string {
  const p = normPath(path);
  return p === '/' ? '' : p;
}

/** Заголовок Dropbox-API-Arg должен быть ASCII: кириллицу экранируем как \uXXXX. */
function dbxArg(obj: unknown): string {
  return JSON.stringify(obj).replace(/[\u0080-\uffff]/g, (ch) => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'));
}

async function dropboxAuth(cfg: DriveConfig): Promise<Record<string, string>> {
  const c = cfg.dropbox ?? {};
  if (c.accessToken) return { authorization: 'Bearer ' + c.accessToken };
  if (!c.appKey || !c.appSecret || !c.refreshToken) throw new Error('Не заполнены ключи приложения Dropbox или refresh token');
  const basic = Buffer.from(c.appKey + ':' + c.appSecret, 'utf8').toString('base64');
  const token = await getAccessToken(
    'dropbox:' + c.appKey + ':' + c.refreshToken.slice(-12),
    dropboxTokenUrl(),
    { grant_type: 'refresh_token', refresh_token: c.refreshToken, client_id: c.appKey, client_secret: c.appSecret },
    { authorization: 'Basic ' + basic }
  );
  return { authorization: 'Bearer ' + token };
}

const dropbox: DriveOps = {
  async me(cfg) {
    const headers = await dropboxAuth(cfg);
    const r = await http(dropboxBase() + '/users/get_current_account', {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: 'null'
    });
    if (!r.ok) throw apiErr('Dropbox', r);
    const j = r.json ?? {};
    const account = String(j.email ?? j.name?.display_name ?? 'Dropbox');
    let used: number | undefined;
    let total: number | undefined;
    const sp = await http(dropboxBase() + '/users/get_space_usage', {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: 'null'
    });
    if (sp.ok) {
      used = Number(sp.json?.used) || undefined;
      const alloc = Number(sp.json?.allocation?.allocated);
      total = Number.isFinite(alloc) && alloc > 0 ? alloc : undefined;
    }
    return { account, used, total };
  },
  async list(cfg, path) {
    const headers = await dropboxAuth(cfg);
    const base = dropboxBase();
    const first = await http(base + '/files/list_folder', {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ path: dbxPath(path), limit: 200 })
    });
    if (!first.ok) throw apiErr('Dropbox', first);
    let entries: any[] = Array.isArray(first.json?.entries) ? first.json.entries : [];
    let cursor = String(first.json?.cursor ?? '');
    let hasMore = !!first.json?.has_more;
    for (let i = 0; hasMore && cursor && i < 10; i++) {
      const cont = await http(base + '/files/list_folder/continue', {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({ cursor })
      });
      if (!cont.ok) break;
      entries = entries.concat(Array.isArray(cont.json?.entries) ? cont.json.entries : []);
      cursor = String(cont.json?.cursor ?? '');
      hasMore = !!cont.json?.has_more;
    }
    const out: DriveEntry[] = [];
    for (const e of entries) {
      const tag = String(e['.tag'] ?? '');
      if (tag !== 'file' && tag !== 'folder') continue;
      const name = String(e.name ?? '');
      out.push({
        name,
        path: normPath(String(e.path_display ?? joinPath(path, name))),
        dir: tag === 'folder',
        size: Number(e.size) || 0,
        modified: e.server_modified ? Date.parse(String(e.server_modified)) || undefined : undefined
      });
    }
    return out;
  },
  async download(cfg, path) {
    const headers = await dropboxAuth(cfg);
    const b = await httpBin(dropboxContentBase() + '/files/download', {
      method: 'POST',
      headers: { ...headers, 'Dropbox-API-Arg': dbxArg({ path: dbxPath(path) }) }
    });
    if (!b.ok) throw new Error('Dropbox: не удалось скачать файл (' + b.status + ')');
    return { name: baseName(path), mime: b.headers.get('content-type') ?? undefined, data: b.data };
  },
  async upload(cfg, dir, name, data, mime) {
    const headers = await dropboxAuth(cfg);
    const dest = joinPath(dir, safeName(name));
    const b = await httpBin(dropboxContentBase() + '/files/upload', {
      method: 'POST',
      headers: {
        ...headers,
        'Dropbox-API-Arg': dbxArg({ path: dest, mode: 'overwrite', mute: false }),
        'content-type': 'application/octet-stream'
      },
      body: data as unknown as BodyInit
    });
    if (!b.ok) throw new Error('Dropbox: не удалось загрузить файл (' + b.status + ')');
    return { name: baseName(dest), path: dest, dir: false, size: data.length, mime };
  },
  async mkdir(cfg, path) {
    const headers = await dropboxAuth(cfg);
    const r = await http(dropboxBase() + '/files/create_folder_v2', {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ path: dbxPath(path), autorename: false })
    });
    if (!r.ok) throw apiErr('Dropbox', r);
  },
  async remove(cfg, path) {
    const headers = await dropboxAuth(cfg);
    const r = await http(dropboxBase() + '/files/delete_v2', {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ path: dbxPath(path) })
    });
    if (!r.ok) throw apiErr('Dropbox', r);
  },
  async move(cfg, from, to) {
    const headers = await dropboxAuth(cfg);
    const r = await http(dropboxBase() + '/files/move_v2', {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ from_path: dbxPath(from), to_path: dbxPath(to), autorename: false })
    });
    if (!r.ok) throw apiErr('Dropbox', r);
  }
};

/* ---- OneDrive (Microsoft Graph) ---- */

const oneBase = (): string => (process.env.DRIVE_ONEDRIVE_BASE ?? 'https://graph.microsoft.com/v1.0').replace(/\/+$/, '');
const oneTokenBase = (): string => (process.env.DRIVE_ONEDRIVE_TOKEN_BASE ?? 'https://login.microsoftonline.com').replace(/\/+$/, '');

async function oneAuth(cfg: DriveConfig): Promise<Record<string, string>> {
  const c = cfg.onedrive ?? {};
  if (!c.clientId || !c.clientSecret || !c.refreshToken) throw new Error('Не заполнены client id, client secret или refresh token OneDrive');
  const tenant = String(c.tenant || 'common').replace(/[^A-Za-z0-9.-]/g, '') || 'common';
  const token = await getAccessToken(
    'onedrive:' + c.clientId + ':' + c.refreshToken.slice(-12),
    oneTokenBase() + '/' + tenant + '/oauth2/v2.0/token',
    {
      client_id: c.clientId,
      client_secret: c.clientSecret,
      refresh_token: c.refreshToken,
      grant_type: 'refresh_token',
      scope: 'Files.ReadWrite offline_access'
    }
  );
  return { authorization: 'Bearer ' + token };
}

function oneItemUrl(path: string): string {
  const p = normPath(path);
  return oneBase() + (p === '/' ? '/me/drive/root' : '/me/drive/root:/' + encPath(p));
}

const onedrive: DriveOps = {
  async me(cfg) {
    const headers = await oneAuth(cfg);
    const r = await http(oneBase() + '/me/drive?$select=owner,quota', { headers });
    if (!r.ok) throw apiErr('OneDrive', r);
    const j = r.json ?? {};
    const u = j.owner?.user ?? {};
    return {
      account: String(u.email ?? u.displayName ?? 'OneDrive'),
      used: Number(j.quota?.used) || undefined,
      total: Number(j.quota?.total) || undefined
    };
  },
  async list(cfg, path) {
    const headers = await oneAuth(cfg);
    const p = normPath(path);
    const url = p === '/' ? oneBase() + '/me/drive/root/children?$top=200' : oneItemUrl(p) + ':/children?$top=200';
    const r = await http(url, { headers });
    if (!r.ok) throw apiErr('OneDrive', r);
    const out: DriveEntry[] = [];
    for (const it of Array.isArray(r.json?.value) ? r.json.value : []) {
      out.push({
        name: String(it.name ?? ''),
        path: joinPath(p, String(it.name ?? '')),
        dir: !!it.folder,
        size: Number(it.size) || 0,
        modified: it.lastModifiedDateTime ? Date.parse(String(it.lastModifiedDateTime)) || undefined : undefined,
        mime: it.file?.mimeType ? String(it.file.mimeType) : undefined
      });
    }
    return out;
  },
  async download(cfg, path) {
    const headers = await oneAuth(cfg);
    const b = await httpBin(oneItemUrl(path) + ':/content', { headers });
    if (!b.ok) throw new Error('OneDrive: не удалось скачать файл (' + b.status + ')');
    return { name: baseName(path), mime: b.headers.get('content-type') ?? undefined, data: b.data };
  },
  async upload(cfg, dir, name, data, mime) {
    const headers = await oneAuth(cfg);
    const dest = joinPath(dir, safeName(name));
    const b = await httpBin(oneItemUrl(dest) + ':/content', {
      method: 'PUT',
      headers: { ...headers, 'content-type': mime || 'application/octet-stream' },
      body: data as unknown as BodyInit
    });
    if (!b.ok) throw new Error('OneDrive: не удалось загрузить файл (' + b.status + ')');
    return { name: baseName(dest), path: dest, dir: false, size: data.length, mime };
  },
  async mkdir(cfg, path) {
    const headers = await oneAuth(cfg);
    const parent = dirName(path);
    const url = parent === '/' ? oneBase() + '/me/drive/root/children' : oneItemUrl(parent) + ':/children';
    const r = await http(url, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ name: baseName(path), folder: {}, '@microsoft.graph.conflictBehavior': 'rename' })
    });
    if (!r.ok) throw apiErr('OneDrive', r);
  },
  async remove(cfg, path) {
    const headers = await oneAuth(cfg);
    const item = await http(oneItemUrl(path) + '?$select=id', { headers });
    if (!item.ok) throw apiErr('OneDrive', item);
    const id = String(item.json?.id ?? '');
    if (!id) throw new Error('OneDrive: не найдено «' + path + '»');
    const r = await http(oneBase() + '/me/drive/items/' + enc(id), { method: 'DELETE', headers });
    if (!r.ok) throw apiErr('OneDrive', r);
  },
  async move(cfg, from, to) {
    const headers = await oneAuth(cfg);
    const item = await http(oneItemUrl(from) + '?$select=id', { headers });
    if (!item.ok) throw apiErr('OneDrive', item);
    const id = String(item.json?.id ?? '');
    if (!id) throw new Error('OneDrive: не найдено «' + from + '»');
    const par = await http(oneItemUrl(dirName(to)) + '?$select=id', { headers });
    if (!par.ok) throw apiErr('OneDrive', par);
    const parentId = String(par.json?.id ?? '');
    const r = await http(oneBase() + '/me/drive/items/' + enc(id), {
      method: 'PATCH',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ name: baseName(to), parentReference: { id: parentId } })
    });
    if (!r.ok) throw apiErr('OneDrive', r);
  }
};

/* ---- WebDAV (Nextcloud, ownCloud и другие) ---- */

const DAV_PROPFIND =
  '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/><d:getlastmodified/><d:getcontenttype/></d:prop></d:propfind>';

function davHeaders(c: WebdavCfg): Record<string, string> {
  const u = String(c.user ?? '');
  const p = String(c.password ?? '');
  return u || p ? { authorization: 'Basic ' + Buffer.from(u + ':' + p, 'utf8').toString('base64') } : {};
}
function webdavUrl(c: WebdavCfg, path: string): string {
  const base = String(c.url ?? '').replace(/\/+$/, '');
  const p = normPath(path);
  return base + (p === '/' ? '' : '/' + encPath(p));
}
function webdavRel(c: WebdavCfg, href: string): string {
  let pathname = href;
  try {
    if (/^https?:\/\//i.test(href)) pathname = new URL(href).pathname;
  } catch {
    /* ignore */
  }
  let basePath = '';
  try {
    basePath = new URL(String(c.url ?? '')).pathname.replace(/\/+$/, '');
  } catch {
    /* ignore */
  }
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    /* ignore */
  }
  if (basePath && decoded.startsWith(basePath)) decoded = decoded.slice(basePath.length);
  return normPath(decoded);
}
function stripTags(s: string): string {
  return s.replace(/<[^>]*>/g, '').trim();
}
function xmlDecode(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}
interface DavItem {
  href: string;
  dir: boolean;
  size: number;
  modified?: number;
  mime?: string;
}
function parseDav(xml: string): DavItem[] {
  const out: DavItem[] = [];
  const re = /<(?:[a-z0-9-]+:)?response\b[^>]*>([\s\S]*?)<\/(?:[a-z0-9-]+:)?response>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const block = m[1];
    const hm = /<(?:[a-z0-9-]+:)?href\b[^>]*>([\s\S]*?)<\/(?:[a-z0-9-]+:)?href>/i.exec(block);
    if (!hm) continue;
    const href = xmlDecode(stripTags(hm[1]));
    const dir = /<(?:[a-z0-9-]+:)?collection\b/i.test(block);
    const sz = /<(?:[a-z0-9-]+:)?getcontentlength\b[^>]*>([\s\S]*?)<\/(?:[a-z0-9-]+:)?getcontentlength>/i.exec(block);
    const md = /<(?:[a-z0-9-]+:)?getlastmodified\b[^>]*>([\s\S]*?)<\/(?:[a-z0-9-]+:)?getlastmodified>/i.exec(block);
    const mt = /<(?:[a-z0-9-]+:)?getcontenttype\b[^>]*>([\s\S]*?)<\/(?:[a-z0-9-]+:)?getcontenttype>/i.exec(block);
    out.push({
      href,
      dir,
      size: sz ? Number(stripTags(sz[1])) || 0 : 0,
      modified: md ? Date.parse(stripTags(md[1])) || undefined : undefined,
      mime: mt ? stripTags(mt[1]) : undefined
    });
  }
  return out;
}

const webdav: DriveOps = {
  async me(cfg) {
    const c = cfg.webdav ?? {};
    if (!c.url) throw new Error('Не указан адрес WebDAV');
    const r = await http(webdavUrl(c, '/'), {
      method: 'PROPFIND',
      headers: { ...davHeaders(c), depth: '0', 'content-type': 'application/xml; charset=utf-8' },
      body: DAV_PROPFIND
    });
    if (r.status === 401 || r.status === 403) throw new Error('WebDAV: неверный логин или пароль');
    if (r.status !== 207 && !r.ok) throw new Error('WebDAV: сервер ответил ' + r.status);
    let host = String(c.url);
    try {
      host = new URL(String(c.url)).host;
    } catch {
      /* ignore */
    }
    return { account: (c.user ? String(c.user) + ' · ' : '') + host };
  },
  async list(cfg, path) {
    const c = cfg.webdav ?? {};
    const r = await http(webdavUrl(c, path), {
      method: 'PROPFIND',
      headers: { ...davHeaders(c), depth: '1', 'content-type': 'application/xml; charset=utf-8' },
      body: DAV_PROPFIND
    });
    if (!r.ok && r.status !== 207) throw new Error('WebDAV: список не получен (' + r.status + ')');
    const items = parseDav(r.text ?? '');
    const cur = normPath(path);
    const out: DriveEntry[] = [];
    for (const it of items) {
      const rel = webdavRel(c, it.href);
      if (rel === cur) continue;
      if (cur !== '/' && !rel.startsWith(cur + '/')) continue;
      const name = baseName(rel);
      if (!name) continue;
      out.push({ name, path: rel, dir: it.dir, size: it.size, modified: it.modified, mime: it.mime });
    }
    return out;
  },
  async download(cfg, path) {
    const c = cfg.webdav ?? {};
    const b = await httpBin(webdavUrl(c, path), { headers: davHeaders(c) });
    if (!b.ok) throw new Error('WebDAV: не удалось скачать файл (' + b.status + ')');
    return { name: baseName(path), mime: b.headers.get('content-type') ?? undefined, data: b.data };
  },
  async upload(cfg, dir, name, data, mime) {
    const c = cfg.webdav ?? {};
    const dest = joinPath(dir, safeName(name));
    const b = await httpBin(webdavUrl(c, dest), {
      method: 'PUT',
      headers: { ...davHeaders(c), 'content-type': mime || 'application/octet-stream' },
      body: data as unknown as BodyInit
    });
    if (!b.ok) throw new Error('WebDAV: не удалось загрузить файл (' + b.status + ')');
    return { name: baseName(dest), path: dest, dir: false, size: data.length, mime };
  },
  async mkdir(cfg, path) {
    const c = cfg.webdav ?? {};
    const r = await http(webdavUrl(c, path), { method: 'MKCOL', headers: davHeaders(c) });
    if (!r.ok && r.status !== 201 && r.status !== 204) throw new Error('WebDAV: не удалось создать папку (' + r.status + ')');
  },
  async remove(cfg, path) {
    const c = cfg.webdav ?? {};
    const r = await http(webdavUrl(c, path), { method: 'DELETE', headers: davHeaders(c) });
    if (!r.ok && r.status !== 204) throw new Error('WebDAV: не удалось удалить (' + r.status + ')');
  },
  async move(cfg, from, to) {
    const c = cfg.webdav ?? {};
    const r = await http(webdavUrl(c, from), {
      method: 'MOVE',
      headers: { ...davHeaders(c), destination: webdavUrl(c, to), overwrite: 'T' }
    });
    if (!r.ok && r.status !== 201 && r.status !== 204) throw new Error('WebDAV: не удалось переместить (' + r.status + ')');
  }
};

const OPS: Record<DriveProviderId, DriveOps> = { yandex, google, dropbox, onedrive, webdav };

/* ---------------- статус и подключение ---------------- */

export function driveStatus(): DriveStatus {
  const cfg = loadConfig();
  const provider = cfg.provider && PROVIDER_LABELS[cfg.provider] ? cfg.provider : '';
  const configured = !!(provider && providerConfigured(cfg, provider));
  return {
    ok: true,
    provider: configured ? provider : '',
    providerLabel: configured && provider ? PROVIDER_LABELS[provider] : '',
    configured,
    ready: configured,
    account: configured ? String(cfg.account ?? '') : '',
    used: configured ? cfg.used : undefined,
    total: configured ? cfg.total : undefined,
    updatedAt: cfg.updatedAt
  };
}

export async function connectDrive(
  body: Record<string, unknown>
): Promise<{ ok: boolean; error?: string; status?: DriveStatus }> {
  const id = String(body.provider ?? '').trim().toLowerCase() as DriveProviderId;
  if (!PROVIDER_LABELS[id]) {
    return { ok: false, error: 'Неизвестный облачный диск: выбери Яндекс.Диск, Google Drive, Dropbox, OneDrive или WebDAV' };
  }
  const s = (k: string) => String(body[k] ?? '').trim();
  const cfg = loadConfig();
  if (id === 'yandex') {
    const token = s('token');
    if (!token) return { ok: false, error: 'Вставь OAuth-токен Яндекса' };
    cfg.yandex = { token };
  } else if (id === 'google') {
    const clientId = s('clientId');
    const clientSecret = s('clientSecret');
    const refreshToken = s('refreshToken');
    if (!clientId || !clientSecret || !refreshToken) return { ok: false, error: 'Для Google Drive нужны client id, client secret и refresh token' };
    cfg.google = { clientId, clientSecret, refreshToken };
  } else if (id === 'dropbox') {
    const accessToken = s('accessToken');
    const appKey = s('appKey');
    const appSecret = s('appSecret');
    const refreshToken = s('refreshToken');
    if (!accessToken && !(appKey && appSecret && refreshToken)) {
      return { ok: false, error: 'Для Dropbox нужен access token или app key, app secret и refresh token' };
    }
    cfg.dropbox = {
      ...(accessToken ? { accessToken } : {}),
      ...(appKey ? { appKey } : {}),
      ...(appSecret ? { appSecret } : {}),
      ...(refreshToken ? { refreshToken } : {})
    };
  } else if (id === 'onedrive') {
    const clientId = s('clientId');
    const clientSecret = s('clientSecret');
    const refreshToken = s('refreshToken');
    if (!clientId || !clientSecret || !refreshToken) return { ok: false, error: 'Для OneDrive нужны client id, client secret и refresh token' };
    cfg.onedrive = { clientId, clientSecret, refreshToken, tenant: s('tenant') || 'common' };
  } else if (id === 'webdav') {
    let url = s('url');
    if (!/^https?:\/\//i.test(url)) return { ok: false, error: 'Адрес WebDAV должен начинаться с http:// или https://' };
    url = url.replace(/\/+$/, '');
    cfg.webdav = { url, user: s('user'), password: s('password') };
  }
  const trial: DriveConfig = { ...cfg, provider: id };
  if (!providerConfigured(trial, id)) return { ok: false, error: 'Заполни доступы для ' + PROVIDER_LABELS[id] };
  try {
    const m = await OPS[id].me(trial);
    cfg.provider = id;
    cfg.account = m.account;
    cfg.used = m.used;
    cfg.total = m.total;
    saveConfig(cfg);
    return { ok: true, status: driveStatus() };
  } catch (e) {
    return { ok: false, error: driveErrorText(e) };
  }
}

export function resetDrive(): DriveStatus {
  tokenCache.clear();
  try {
    rmSync(configFile(), { force: true });
  } catch {
    /* ignore */
  }
  return driveStatus();
}

/* ---------------- действия ---------------- */

const ACTION_MAP: Record<string, string> = {
  list: 'list',
  ls: 'list',
  files: 'list',
  download: 'download',
  get: 'download',
  read: 'download',
  upload: 'upload',
  put: 'upload',
  save: 'upload',
  mkdir: 'mkdir',
  folder: 'mkdir',
  create_folder: 'mkdir',
  delete: 'delete',
  remove: 'delete',
  del: 'delete',
  rm: 'delete',
  move: 'move',
  rename: 'move',
  mv: 'move',
  status: 'status',
  test: 'test',
  ping: 'test',
  providers: 'providers'
};

export async function runDriveAction(input: Record<string, unknown>): Promise<Record<string, unknown>> {
  const raw = String(input.action ?? '').trim().toLowerCase();
  const action = ACTION_MAP[raw] ?? raw;
  if (action === 'status' || action === '') return { ok: true, status: driveStatus() };
  if (action === 'providers') {
    return {
      ok: true,
      providers: (Object.keys(PROVIDER_LABELS) as DriveProviderId[]).map((id) => ({ id, label: PROVIDER_LABELS[id] }))
    };
  }
  const cfg = loadConfig();
  const provider = cfg.provider && PROVIDER_LABELS[cfg.provider] ? cfg.provider : undefined;
  if (!provider || !providerConfigured(cfg, provider)) {
    return { ok: false, error: 'Облачный диск не подключён: открой Интеграции → Облачный диск и выбери сервис' };
  }
  const ops = OPS[provider];
  try {
    if (action === 'test') {
      const m = await ops.me(cfg);
      cfg.account = m.account;
      cfg.used = m.used;
      cfg.total = m.total;
      saveConfig(cfg);
      return { ok: true, provider, providerLabel: PROVIDER_LABELS[provider], account: m.account, used: m.used, total: m.total };
    }
    if (action === 'list') {
      const path = normPath(input.path ?? input.dir ?? '/');
      const entries = await ops.list(cfg, path);
      entries.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name, 'ru') : a.dir ? -1 : 1));
      return { ok: true, provider, providerLabel: PROVIDER_LABELS[provider], path, entries };
    }
    if (action === 'download') {
      const path = normPath(input.path ?? '');
      if (path === '/') return { ok: false, error: 'Укажи файл: path' };
      const f = await ops.download(cfg, path);
      if (f.data.length > DRIVE_MAX_BYTES) {
        return { ok: false, error: 'Файл больше ' + Math.round(DRIVE_MAX_BYTES / 1048576) + ' МБ — слишком большой для передачи через панель' };
      }
      const mime = f.mime || '';
      const isText =
        /^text\//i.test(mime) || /json|xml|javascript|svg/i.test(mime) || /\.(txt|md|json|js|ts|tsx|css|html?|xml|ya?ml|svg|csv|log|ini|toml)$/i.test(f.name);
      return {
        ok: true,
        provider,
        path,
        name: f.name,
        mime: mime || 'application/octet-stream',
        size: f.data.length,
        data: f.data.toString('base64'),
        ...(isText ? { text: f.data.toString('utf8').slice(0, 200000) } : {})
      };
    }
    if (action === 'upload') {
      const dir = normPath(input.path ?? input.dir ?? '/');
      const name = safeName(input.name ?? input.filename ?? '');
      const mime = String(input.mime ?? '').trim() || 'application/octet-stream';
      let buf: Buffer;
      if (typeof input.data === 'string' && input.data) buf = Buffer.from(input.data.replace(/^data:[^;]+;base64,/, ''), 'base64');
      else if (typeof input.text === 'string') buf = Buffer.from(input.text, 'utf8');
      else if (Array.isArray(input.bytes)) buf = Buffer.from(input.bytes as number[]);
      else return { ok: false, error: 'Передай содержимое файла: text (для текста) или data (base64)' };
      if (!buf.length) return { ok: false, error: 'Пустой файл — нечего загружать' };
      if (buf.length > DRIVE_MAX_BYTES) return { ok: false, error: 'Файл больше ' + Math.round(DRIVE_MAX_BYTES / 1048576) + ' МБ' };
      const entry = await ops.upload(cfg, dir, name, buf, mime);
      return { ok: true, provider, entry };
    }
    if (action === 'mkdir') {
      const path = normPath(input.path ?? '');
      if (path === '/') return { ok: false, error: 'Укажи путь новой папки: path, например /документы' };
      await ops.mkdir(cfg, path);
      return { ok: true, provider, path };
    }
    if (action === 'delete') {
      const path = normPath(input.path ?? '');
      if (path === '/') return { ok: false, error: 'Нельзя удалить корень диска — укажи path' };
      await ops.remove(cfg, path);
      return { ok: true, provider, path };
    }
    if (action === 'move') {
      const from = normPath(input.from ?? input.path ?? '');
      if (from === '/') return { ok: false, error: 'Укажи откуда переместить: from или path' };
      let to = '';
      if (input.to) to = normPath(input.to);
      else if (input.name) to = joinPath(dirName(from), safeName(input.name));
      if (!to || to === '/') return { ok: false, error: 'Укажи куда переместить: to (полный путь) или name (новое имя)' };
      await ops.move(cfg, from, to);
      return { ok: true, provider, from, to };
    }
    return { ok: false, error: 'Неизвестное действие: ' + raw + ' (можно: status, test, list, download, upload, mkdir, delete, move)' };
  } catch (e) {
    return { ok: false, error: driveErrorText(e) };
  }
}

/* ---------------- маршруты ---------------- */

type Guard = (req: any, reply: any) => Promise<void>;

export function registerDrive(app: any, guard: Guard): void {
  app.get('/api/drive/status', { preHandler: guard }, async () => driveStatus());

  app.post('/api/drive/connect', { preHandler: guard }, async (req: any, reply: any) => {
    const r = await connectDrive((req.body ?? {}) as Record<string, unknown>);
    if (!r.ok) return reply.code(400).send({ ok: false, error: r.error ?? 'Не удалось подключить облачный диск' });
    return { ok: true, status: r.status };
  });

  app.post('/api/drive/reset', { preHandler: guard }, async () => ({ ok: true, status: resetDrive() }));

  app.post('/api/drive/test', { preHandler: guard }, async () => await runDriveAction({ action: 'test' }));

  app.post(
    '/api/drive/run',
    { preHandler: guard, bodyLimit: DRIVE_MAX_BYTES * 2 + 4 * 1024 * 1024 },
    async (req: any) => await runDriveAction((req.body ?? {}) as Record<string, unknown>)
  );
}
