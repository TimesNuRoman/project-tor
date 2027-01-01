/**
 * Instagram владельца (Meta): прокси к страницам сайта projecttor.sparkfly.org/api/ig/*.
 *
 * Своего входа у Instagram нет — используется уже выданный токен Meta
 * (meta:token в Cloudflare KV, вход через /api/meta/start). Приложению выданы
 * права instagram_basic и instagram_content_publish, поэтому доступны профиль,
 * последние публикации и публикация (картинка или карусель по ссылкам).
 *
 * Браузер не может звать эти страницы напрямую (CORS), поэтому запросы идут
 * через личный сервер — как у Threads, GitHub, хостинга, Телеграма и диска.
 *
 * Для публикации локальных фото с ПК: сервер сам загружает картинку на сайт
 * (POST /api/ig/upload → публичная ссылка /api/ig/media/<id>.jpg, живёт 6 часов)
 * и передаёт Instagram уже готовую публичную ссылку.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, extname, resolve } from 'node:path';

export interface IgAccount {
  user_id: string;
  username: string | null;
  name: string | null;
  picture: string | null;
  page?: { id: string; name: string } | null;
  followers?: number | null;
  media_count?: number | null;
  obtained_at?: number | null;
  expires_at?: number | null;
  days_left?: number | null;
  expired?: boolean;
}

export interface IgStatus {
  ok: true;
  configured: boolean;
  accounts: IgAccount[];
  startUrl: string;
  error?: string;
}

export interface IgPost {
  id: string;
  type?: string;
  text: string;
  permalink?: string;
  timestamp?: string;
  likes?: number | null;
  comments?: number | null;
  image?: string | null;
}

export interface IgProfile {
  ok: boolean;
  connected: boolean;
  account?: IgAccount | null;
  profile?: {
    id?: string;
    username?: string;
    name?: string;
    picture?: string;
    biography?: string;
    website?: string;
    followers?: number | null;
    follows?: number | null;
    media_count?: number | null;
  };
  recent: IgPost[];
  insights?: { metric: string; value: number | null }[];
  error?: string;
}

export interface IgPublishInput {
  caption?: string;
  imageUrl?: string;
  carousel?: string[];
}

export interface IgPublishResult {
  ok: boolean;
  id?: string;
  permalink?: string;
  error?: string;
}

export interface UpRes {
  ok: boolean;
  status: number;
  data: any;
  error?: string;
}

export function webBase(): string {
  return (process.env.IG_WEB_BASE ?? 'https://projecttor.sparkfly.org').replace(/\/+$/, '');
}

/** Куда вести пользователя, чтобы выдать доступ Meta (общий вход). */
export function igStartUrl(): string {
  return webBase() + '/api/meta/start';
}

/** Понятный текст ошибки из ответа Graph/Cloudflare. */
export function errText(data: any): string {
  if (!data || typeof data !== 'object') return '';
  const e = data.error;
  if (typeof e === 'string') return e;
  if (e && typeof e === 'object') {
    const msg = String(e.message ?? e.error_user_msg ?? '').trim();
    if (msg) return msg;
    try {
      return JSON.stringify(e).slice(0, 300);
    } catch {
      return '';
    }
  }
  if (typeof data.hint === 'string' && data.hint) return data.hint;
  return '';
}

export async function up(path: string, init: RequestInit = {}, timeoutMs = 30000): Promise<UpRes> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    let res: Response;
    try {
      res = await fetch(webBase() + path, {
        ...init,
        signal: ctrl.signal,
        headers: {
          accept: 'application/json',
          ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...(init.headers ?? {})
        }
      });
    } catch (e) {
      const err = e as Error;
      const msg = err?.name === 'AbortError' ? 'таймаут' : err?.message || String(e);
      return { ok: false, status: 0, data: null, error: 'Сайт Project Tor не отвечает: ' + msg };
    }
    const text = await res.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    if (!res.ok) {
      return { ok: false, status: res.status, data, error: errText(data) || 'Сайт ответил кодом ' + res.status };
    }
    return { ok: true, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

function toAccounts(data: any): IgAccount[] {
  const list = Array.isArray(data?.accounts) ? data.accounts : [];
  return list
    .filter((a: any) => a && a.user_id)
    .map((a: any) => ({
      user_id: String(a.user_id),
      username: a.username ? String(a.username) : null,
      name: a.name ? String(a.name) : null,
      picture: a.picture ? String(a.picture) : null,
      page: a.page && a.page.id ? { id: String(a.page.id), name: String(a.page.name ?? '') } : null,
      followers: a.followers === null || a.followers === undefined ? null : Number(a.followers),
      media_count: a.media_count === null || a.media_count === undefined ? null : Number(a.media_count),
      obtained_at: Number(a.obtained_at) || null,
      expires_at: Number(a.expires_at) || null,
      days_left: a.days_left === null || a.days_left === undefined ? null : Number(a.days_left),
      expired: !!a.expired
    }));
}

export async function igStatus(): Promise<IgStatus> {
  const r = await up('/api/ig/status', { method: 'GET' }, 20000);
  if (!r.ok) {
    return { ok: true, configured: false, accounts: [], startUrl: igStartUrl(), error: r.error };
  }
  const accounts = toAccounts(r.data);
  return {
    ok: true,
    configured: accounts.length > 0,
    accounts,
    startUrl: r.data?.startUrl || igStartUrl(),
    ...(r.data?.error ? { error: String(r.data.error) } : {})
  };
}

/** Профиль Instagram и последние публикации. */
export async function igProfile(): Promise<IgProfile> {
  const r = await up('/api/ig/profile', { method: 'GET' }, 30000);
  if (!r.ok) {
    if (r.status === 401) {
      return { ok: false, connected: false, recent: [], error: r.error || 'Instagram не подключён — войди через Facebook' };
    }
    return { ok: false, connected: true, recent: [], error: r.error };
  }
  const d = r.data ?? {};
  const p = d.profile && !d.profile.error ? d.profile : {};
  const recent = Array.isArray(d.recent)
    ? d.recent.map((x: any) => ({
        id: String(x.id ?? ''),
        type: x.type ? String(x.type) : undefined,
        text: String(x.text ?? ''),
        permalink: x.permalink ? String(x.permalink) : undefined,
        timestamp: x.timestamp ? String(x.timestamp) : undefined,
        likes: x.likes ?? null,
        comments: x.comments ?? null,
        image: x.image ? String(x.image) : null
      }))
    : [];
  return {
    ok: true,
    connected: !!d.connected,
    account: toAccounts({ accounts: d.account ? [d.account] : [] })[0] ?? null,
    profile: {
      id: p.id ? String(p.id) : undefined,
      username: p.username ? String(p.username) : undefined,
      name: p.name ? String(p.name) : undefined,
      picture: p.picture ? String(p.picture) : undefined,
      biography: p.biography ? String(p.biography) : undefined,
      website: p.website ? String(p.website) : undefined,
      followers: p.followers ?? null,
      follows: p.follows ?? null,
      media_count: p.media_count ?? null
    },
    recent,
    ...(Array.isArray(d.insights)
      ? { insights: d.insights.map((i: any) => ({ metric: String(i.metric ?? ''), value: i.value ?? null })) }
      : {}),
    ...(d.media_error ? { error: String(d.media_error) } : {}),
    ...(d.profile?.error ? { error: String(d.profile.error) } : {})
  };
}

const IG_MAX_IMAGE_BYTES = 8 * 1024 * 1024;

function imageMimeByName(name: string): string {
  const ext = extname(name).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  return '';
}

function imageMimeByBytes(buf: Buffer): string {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return '';
}

async function uploadForInstagram(mime: string, b64: string): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const r = await up('/api/ig/upload', { method: 'POST', body: JSON.stringify({ mime, data: b64 }) }, 60000);
  if (!r.ok) return { ok: false, error: 'не удалось загрузить картинку на сайт Project Tor: ' + (r.error || ('код ' + r.status)) };
  const d = r.data ?? {};
  if (!d.ok || !d.url) return { ok: false, error: errText(d) || 'сайт не вернул публичную ссылку на картинку' };
  return { ok: true, url: String(d.url) };
}

/**
 * Картинка для Instagram в публичной ссылке: http(s):// оставляем как есть,
 * data:image/...base64 и локальный файл с ПК загружаем на сайт и получаем ссылку.
 */
async function publicImageForIg(src: string): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const raw = String(src ?? '').trim();
  if (!raw) return { ok: false, error: 'пустая ссылка на картинку' };
  if (/^https?:\/\//i.test(raw)) return { ok: true, url: raw };
  if (/^data:image\//i.test(raw)) {
    const m = /^data:([^;,]+)?(;base64)?,([\s\S]*)$/i.exec(raw);
    if (!m || !m[2]) return { ok: false, error: 'data-картинка должна быть в base64 (data:image/jpeg;base64,…)' };
    const mime = String(m[1] || 'image/jpeg').toLowerCase();
    const b64 = String(m[3] || '').replace(/\s+/g, '');
    if (!b64) return { ok: false, error: 'пустые данные картинки' };
    const size = Buffer.from(b64, 'base64').length;
    if (!size) return { ok: false, error: 'не удалось разобрать data-картинку' };
    if (size > IG_MAX_IMAGE_BYTES) return { ok: false, error: 'картинка больше 8 МБ — Instagram такую не примет' };
    return await uploadForInstagram(mime, b64);
  }
  // Локальный путь с компьютера (абсолютный, ~/… или file:///…)
  let p = raw.replace(/^file:\/\/\//i, '').replace(/^file:\/\//i, '');
  try {
    p = decodeURIComponent(p);
  } catch {
    /* путь как есть */
  }
  if (p.startsWith('~')) p = homedir() + p.slice(1);
  const abs = resolve(p);
  if (!existsSync(abs)) return { ok: false, error: 'файл не найден: ' + raw };
  let st;
  try {
    st = statSync(abs);
  } catch {
    return { ok: false, error: 'не удалось открыть файл: ' + raw };
  }
  if (!st.isFile()) return { ok: false, error: 'это не файл: ' + raw };
  if (st.size > IG_MAX_IMAGE_BYTES) return { ok: false, error: 'файл больше 8 МБ — Instagram такую картинку не примет' };
  let buf: Buffer;
  try {
    buf = readFileSync(abs);
  } catch {
    return { ok: false, error: 'не удалось прочитать файл: ' + raw };
  }
  const mime = imageMimeByName(abs) || imageMimeByBytes(buf);
  if (!mime) return { ok: false, error: 'формат не поддерживается (нужны JPG, PNG или WebP): ' + basename(abs) };
  return await uploadForInstagram(mime, buf.toString('base64'));
}

export async function igPublish(input: IgPublishInput): Promise<IgPublishResult> {
  const caption = String(input.caption ?? '').trim();
  const imageUrl = String(input.imageUrl ?? '').trim();
  const carousel = Array.isArray(input.carousel) ? input.carousel.map((u) => String(u).trim()).filter(Boolean) : [];
  const sources = carousel.length ? carousel : imageUrl ? [imageUrl] : [];

  if (!sources.length) {
    return { ok: false, error: 'Instagram не публикует пост без картинки: нужна ссылка, путь к файлу или data-картинка' };
  }
  if (sources.length > 10) return { ok: false, error: 'В карусели Instagram максимум 10 картинок' };
  if (caption.length > 2200) return { ok: false, error: 'Подпись длиннее 2200 символов — Instagram столько не примет (' + caption.length + ')' };

  // Локальные файлы и data-картинки загружаем на сайт — Instagram принимает только публичный URL.
  const urls: string[] = [];
  for (let i = 0; i < sources.length; i++) {
    const u = await publicImageForIg(sources[i]);
    if (!u.ok) {
      return { ok: false, error: (sources.length > 1 ? 'Картинка ' + (i + 1) + ': ' : '') + u.error };
    }
    urls.push(u.url);
  }

  const body: Record<string, unknown> = { caption };
  if (urls.length > 1) body.carousel = urls;
  else body.image_url = urls[0];

  const r = await up('/api/ig/publish', { method: 'POST', body: JSON.stringify(body) }, 90000);
  if (!r.ok) return { ok: false, error: r.error || 'Instagram не принял пост' };
  const d = r.data ?? {};
  if (!d.ok) return { ok: false, error: errText(d) || 'Instagram не принял пост' };
  return { ok: true, id: d.id ? String(d.id) : undefined, permalink: d.permalink ? String(d.permalink) : undefined };
}

/** Продлить долгоживущий токен Meta ещё на ~60 дней. */
export async function igRefresh(): Promise<{ ok: boolean; error?: string; accounts?: IgAccount[]; days?: number | null }> {
  const r = await up('/api/ig/refresh', { method: 'POST', body: JSON.stringify({}) }, 50000);
  if (!r.ok) return { ok: false, error: r.error || 'Не удалось продлить токен' };
  const d = r.data ?? {};
  if (d.ok === false) return { ok: false, error: errText(d) || 'Не удалось продлить токен' };
  const st = await igStatus();
  return {
    ok: true,
    accounts: st.accounts,
    ...(d.expires_in_days !== undefined ? { days: Number(d.expires_in_days) } : {})
  };
}

/** Отключить Instagram (удаляет общий токен Meta). */
export async function igDisconnect(): Promise<{ ok: boolean; error?: string; note?: string; accounts?: IgAccount[] }> {
  const r = await up('/api/ig/disconnect', { method: 'POST', body: JSON.stringify({}) }, 30000);
  if (!r.ok) return { ok: false, error: r.error || 'Не удалось отключить Instagram' };
  const d = r.data ?? {};
  if (d.ok === false) return { ok: false, error: errText(d) || 'Не удалось отключить Instagram' };
  const st = await igStatus();
  return { ok: true, note: d.note ? String(d.note) : undefined, accounts: st.accounts };
}

/* ---------------- маршруты ---------------- */

type Guard = (req: any, reply: any) => Promise<void>;

export function registerIgMeta(app: any, guard: Guard): void {
  app.get('/api/ig/status', { preHandler: guard }, async () => await igStatus());

  app.get('/api/ig/profile', { preHandler: guard }, async () => await igProfile());

  app.post('/api/ig/publish', { preHandler: guard }, async (req: any) => {
    const b = req.body ?? {};
    return await igPublish({
      caption: b.caption ?? b.text,
      imageUrl: b.imageUrl ?? b.image_url,
      carousel: b.carousel
    });
  });

  app.post('/api/ig/refresh', { preHandler: guard }, async () => await igRefresh());

  app.post('/api/ig/disconnect', { preHandler: guard }, async () => await igDisconnect());
}
