/**
 * Threads владельца (Meta): прокси к OAuth-страницам Threads на сайте
 * projecttor.sparkfly.org/api/threads/*.
 *
 * Вход в Threads уже работает там (Cloudflare Pages Functions): после входа
 * долгоживущий токен (~60 дней) лежит в KV (привязка META_TOKENS) и наружу
 * не отдаётся. Браузер не может звать те страницы напрямую (CORS), поэтому
 * запросы идут через личный сервер — как у остальных интеграций.
 *
 * Маршруты требуют guard (как у GitHub, хостинга, Телеграма и диска).
 */

export interface ThreadsAccount {
  user_id: string;
  username: string | null;
  name: string | null;
  picture: string | null;
  scopes?: string[] | null;
  obtained_at?: number | null;
  expires_at?: number | null;
  days_left?: number | null;
  expired?: boolean;
}

export interface ThreadsStatus {
  ok: true;
  configured: boolean;
  accounts: ThreadsAccount[];
  startUrl: string;
  error?: string;
}

export interface ThreadsPost {
  id: string;
  type?: string;
  text: string;
  permalink?: string;
  timestamp?: string;
  likes?: number | null;
  replies?: number | null;
  views?: number | null;
}

export interface ThreadsProfile {
  ok: boolean;
  connected: boolean;
  account?: ThreadsAccount | null;
  profile?: { id?: string; username?: string; name?: string; picture?: string; biography?: string };
  recent: ThreadsPost[];
  error?: string;
}

export interface ThreadsPublishResult {
  ok: boolean;
  id?: string;
  permalink?: string;
  error?: string;
}

interface UpRes {
  ok: boolean;
  status: number;
  data: any;
  error?: string;
}

function webBase(): string {
  return (process.env.THREADS_WEB_BASE ?? 'https://projecttor.sparkfly.org').replace(/\/+$/, '');
}

/** Куда вести пользователя для входа в Threads (обычная OAuth-страница сайта). */
export function threadsStartUrl(): string {
  return webBase() + '/api/threads/start';
}

/** Понятный текст ошибки из ответа Threads/Cloudflare (поле error бывает и строкой, и объектом Meta). */
function errText(data: any): string {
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
  return '';
}

async function up(path: string, init: RequestInit = {}, timeoutMs = 30000): Promise<UpRes> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    let res: Response;
    try {
      res = await fetch(webBase() + path, {
        ...init,
        signal: ctrl.signal,
        headers: { accept: 'application/json', ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}), ...(init.headers ?? {}) }
      });
    } catch (e) {
      const err = e as Error;
      const msg = err?.name === 'AbortError' ? 'таймаут' : err?.message || String(e);
      return { ok: false, status: 0, data: null, error: 'Threads не отвечает: ' + msg };
    }
    const text = await res.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    if (!res.ok) {
      return { ok: false, status: res.status, data, error: errText(data) || 'Threads ответил кодом ' + res.status };
    }
    return { ok: true, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

/* ---------------- действия ---------------- */

function toAccounts(data: any): ThreadsAccount[] {
  const list = Array.isArray(data?.accounts) ? data.accounts : [];
  return list
    .filter((a: any) => a && a.user_id)
    .map((a: any) => ({
      user_id: String(a.user_id),
      username: a.username ? String(a.username) : null,
      name: a.name ? String(a.name) : null,
      picture: a.picture ? String(a.picture) : null,
      scopes: Array.isArray(a.scopes) ? (a.scopes as string[]) : null,
      obtained_at: Number(a.obtained_at) || null,
      expires_at: Number(a.expires_at) || null,
      days_left: a.days_left === null || a.days_left === undefined ? null : Number(a.days_left),
      expired: !!a.expired
    }));
}

export async function threadsStatus(): Promise<ThreadsStatus> {
  const r = await up('/api/threads/accounts', { method: 'GET' }, 15000);
  if (!r.ok) {
    return { ok: true, configured: false, accounts: [], startUrl: threadsStartUrl(), error: r.error };
  }
  const accounts = toAccounts(r.data);
  return { ok: true, configured: accounts.length > 0, accounts, startUrl: threadsStartUrl() };
}

/** Профиль и последние публикации подключённого аккаунта (без аккаунтов — connected: false). */
export async function threadsProfile(user?: string): Promise<ThreadsProfile> {
  const q = user ? '?user=' + encodeURIComponent(user) : '';
  const r = await up('/api/threads/profile' + q, { method: 'GET' }, 25000);
  if (!r.ok) {
    // 401 у страницы профиля значит «нет такого подключённого аккаунта», а не сбой.
    if (r.status === 401) {
      return {
        ok: false,
        connected: false,
        recent: [],
        error: user
          ? 'Аккаунт Threads не найден среди подключённых: ' + user
          : 'Нет подключённого аккаунта Threads — войди заново'
      };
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
        replies: x.replies ?? null,
        views: x.views ?? null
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
      picture: p.threads_profile_picture_url ? String(p.threads_profile_picture_url) : undefined,
      biography: p.threads_biography ? String(p.threads_biography) : undefined
    },
    recent,
    ...(d.recent && d.recent.error ? { error: String(d.recent.error) } : {})
  };
}

export interface ThreadsPublishInput {
  text?: string;
  user?: string;
  imageUrl?: string;
  videoUrl?: string;
  replyTo?: string;
}

export async function threadsPublish(input: ThreadsPublishInput): Promise<ThreadsPublishResult> {
  const text = String(input.text ?? '').trim();
  const imageUrl = String(input.imageUrl ?? '').trim();
  const videoUrl = String(input.videoUrl ?? '').trim();
  const replyTo = String(input.replyTo ?? '').trim();
  if (!text && !imageUrl && !videoUrl) return { ok: false, error: 'Нужен текст поста (или ссылка на картинку / видео)' };
  if (text.length > 500) return { ok: false, error: 'Текст длиннее 500 символов — Threads столько не примет (' + text.length + ')' };
  if (imageUrl && !/^https?:\/\//i.test(imageUrl)) return { ok: false, error: 'Ссылка на картинку должна начинаться с http(s)://' };
  if (videoUrl && !/^https?:\/\//i.test(videoUrl)) return { ok: false, error: 'Ссылка на видео должна начинаться с http(s)://' };
  if (imageUrl && videoUrl) return { ok: false, error: 'У поста может быть или картинка, или видео — не оба сразу' };

  const body: Record<string, string> = { text };
  if (input.user) body.user = String(input.user);
  if (imageUrl) body.image_url = imageUrl;
  if (videoUrl) body.video_url = videoUrl;
  if (replyTo) body.reply_to_id = replyTo;

  const r = await up('/api/threads/publish', { method: 'POST', body: JSON.stringify(body) }, 60000);
  if (!r.ok) return { ok: false, error: r.error || 'Threads не принял пост' };
  const d = r.data ?? {};
  if (!d.ok) return { ok: false, error: errText(d) || 'Threads не принял пост' };
  return { ok: true, id: d.id ? String(d.id) : undefined, permalink: d.permalink ? String(d.permalink) : undefined };
}

/** Продлить долгоживущий токен ещё на ~60 дней. */
export async function threadsRefresh(user?: string): Promise<{ ok: boolean; error?: string; accounts?: ThreadsAccount[] }> {
  const body: Record<string, string> = {};
  if (user) body.user = String(user);
  const r = await up('/api/threads/refresh', { method: 'POST', body: JSON.stringify(body) }, 45000);
  if (!r.ok) return { ok: false, error: r.error || 'Не удалось продлить токен' };
  const d = r.data ?? {};
  if (d.ok === false) return { ok: false, error: errText(d) || 'Не удалось продлить токен' };
  const st = await threadsStatus();
  return { ok: true, accounts: st.accounts };
}

/** Отключить аккаунт (или все, если user не указан) — токен удаляется из KV. */
export async function threadsDisconnect(user?: string): Promise<{ ok: boolean; disconnected?: string[]; error?: string; accounts?: ThreadsAccount[] }> {
  const body: Record<string, string> = {};
  if (user) body.user = String(user);
  const r = await up('/api/threads/disconnect', { method: 'POST', body: JSON.stringify(body) }, 25000);
  if (!r.ok) return { ok: false, error: r.error || 'Не удалось отключить аккаунт' };
  const d = r.data ?? {};
  if (d.ok === false) return { ok: false, error: errText(d) || 'Не удалось отключить аккаунт' };
  const st = await threadsStatus();
  return { ok: true, disconnected: Array.isArray(d.disconnected) ? (d.disconnected as string[]) : [], accounts: st.accounts };
}

/* ---------------- маршруты ---------------- */

type Guard = (req: any, reply: any) => Promise<void>;

export function registerThreadsMeta(app: any, guard: Guard): void {
  app.get('/api/threads/status', { preHandler: guard }, async () => await threadsStatus());

  app.get('/api/threads/profile', { preHandler: guard }, async (req: any) =>
    await threadsProfile(String(req.query?.user ?? '').trim() || undefined)
  );

  app.post('/api/threads/publish', { preHandler: guard }, async (req: any) => {
    const b = req.body ?? {};
    return await threadsPublish({
      text: b.text,
      user: b.user,
      imageUrl: b.imageUrl,
      videoUrl: b.videoUrl,
      replyTo: b.replyTo
    });
  });

  app.post('/api/threads/refresh', { preHandler: guard }, async (req: any) =>
    await threadsRefresh(String(req.body?.user ?? '').trim() || undefined)
  );

  app.post('/api/threads/disconnect', { preHandler: guard }, async (req: any) =>
    await threadsDisconnect(String(req.body?.user ?? '').trim() || undefined)
  );
}
