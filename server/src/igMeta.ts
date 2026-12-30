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
 */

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

export async function igPublish(input: IgPublishInput): Promise<IgPublishResult> {
  const caption = String(input.caption ?? '').trim();
  const imageUrl = String(input.imageUrl ?? '').trim();
  const carousel = Array.isArray(input.carousel) ? input.carousel.map((u) => String(u).trim()).filter(Boolean) : [];

  if (!imageUrl && !carousel.length) {
    return { ok: false, error: 'Instagram не публикует пост без картинки: нужна ссылка на изображение' };
  }
  if (imageUrl && !/^https?:\/\//i.test(imageUrl)) return { ok: false, error: 'Ссылка на картинку должна начинаться с http(s)://' };
  if (carousel.some((u) => !/^https?:\/\//i.test(u))) return { ok: false, error: 'Все ссылки карусели должны начинаться с http(s)://' };
  if (caption.length > 2200) return { ok: false, error: 'Подпись длиннее 2200 символов — Instagram столько не примет (' + caption.length + ')' };

  const body: Record<string, unknown> = { caption };
  if (carousel.length) body.carousel = carousel;
  else body.image_url = imageUrl;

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
