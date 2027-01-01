/**
 * Облачный аккаунт Project Tor (Cloudflare Pages: projecttor.sparkfly.org/api/account).
 * Один аккаунт для сайта и приложений: вход через GitHub и Google, профиль,
 * привязанные способы входа, выход и удаление аккаунта.
 * Токен сессии хранится только в localStorage устройства.
 */
import { create } from 'zustand';
import { openExternal } from './externalLinks';

export interface AccountProvider {
  id: string;
  label: string;
  login?: string;
  email?: string;
}

export interface AccountUser {
  id: string;
  name: string;
  email: string;
  avatar: string;
  /** Фото загружено пользователем (можно сбросить к фото провайдера). */
  avatarCustom?: boolean;
  createdAt: number;
  providers: Record<string, AccountProvider>;
}

const KEY = 'panel.account.v1';
const DEFAULT_BASE = 'https://projecttor.sparkfly.org';

function baseUrl(): string {
  try {
    return (localStorage.getItem('panel.accountApi') || DEFAULT_BASE).replace(/\/+$/, '');
  } catch {
    return DEFAULT_BASE;
  }
}

interface Saved {
  token: string;
  user: AccountUser | null;
}

function loadSaved(): Saved {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { token: '', user: null };
    const o = JSON.parse(raw) as Partial<Saved>;
    return { token: String(o.token || ''), user: (o.user as AccountUser | null) || null };
  } catch {
    return { token: '', user: null };
  }
}

function saveSaved(s: Saved): void {
  try {
    if (!s.token) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* нет доступа к localStorage */
  }
}

async function req(path: string, init: RequestInit = {}, token = ''): Promise<Record<string, unknown>> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 25000);
  try {
    const res = await fetch(baseUrl() + '/api/account' + path, {
      ...init,
      signal: ctrl.signal,
      headers: {
        accept: 'application/json',
        ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: 'Bearer ' + token } : {}),
        ...(init.headers ?? {})
      }
    });
    const text = await res.text();
    let data: Record<string, unknown> = {};
    try {
      data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      data = { error: text.slice(0, 200) };
    }
    if (!res.ok || data.ok === false) {
      const err = new Error(String(data.error || 'Сервер аккаунтов ответил ' + res.status)) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    return data;
  } catch (e) {
    if ((e as { name?: string })?.name === 'AbortError') throw new Error('Сервер аккаунтов не отвечает');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* ---------------- устройства аккаунта (подключение к своему компьютеру) ---------------- */

export interface AccountDevice {
  id: string;
  name: string;
  kind: 'desktop' | 'mobile' | 'web' | string;
  platform?: string;
  updatedAt: number;
  online: boolean;
  /** Компьютер с включённым доступом — к нему можно подключиться по P2P. */
  host: boolean;
  peerId?: string;
  /** Прямой интернет-адрес компьютера (туннель/UPnP) — запасной путь подключения. */
  url?: string;
}

function tokenOrSaved(token?: string): string {
  return String(token ?? loadSaved().token ?? '').trim();
}

/** Список устройств аккаунта (компьютеры с включённым доступом). */
export async function fetchAccountDevices(token?: string): Promise<AccountDevice[]> {
  const r = await req('/devices', {}, tokenOrSaved(token));
  return Array.isArray(r.devices) ? (r.devices as AccountDevice[]) : [];
}

/**
 * Опубликовать это устройство в аккаунте: имя, вид, платформа и пульс.
 * Компьютер с включённым доступом с других устройств дополнительно передаёт
 * P2P-адрес (peerId) и токен доступа; при host: false запись остаётся в списке,
 * но без данных для подключения.
 */
export async function registerAccountDevice(
  input: {
    id: string;
    name?: string;
    kind?: 'desktop' | 'mobile' | 'web';
    platform?: string;
    peerId?: string;
    token?: string;
    /** Прямой интернет-адрес компьютера (туннель/UPnP). */
    url?: string;
    /** true — компьютер принимает подключения; false — только присутствие в списке. */
    host?: boolean;
  },
  token?: string
): Promise<AccountDevice[]> {
  const body = { action: 'register', ...input };
  const r = await req('/devices', { method: 'POST', body: JSON.stringify(body) }, tokenOrSaved(token));
  return Array.isArray(r.devices) ? (r.devices as AccountDevice[]) : [];
}

/** Получить данные для подключения к своему компьютеру: P2P-адрес и токен владельца. */
export async function connectAccountDevice(
  deviceId: string,
  token?: string
): Promise<{ device: AccountDevice; hostId: string; token: string; url?: string }> {
  const r = await req('/devices', { method: 'POST', body: JSON.stringify({ action: 'connect', deviceId }) }, tokenOrSaved(token));
  const hostId = String(r.hostId || '');
  const tok = String(r.token || '');
  if (!hostId || !tok) throw new Error('Сервер аккаунта не выдал данные подключения');
  const url = String(r.url || '').trim();
  return { device: r.device as AccountDevice, hostId, token: tok, ...(url ? { url } : {}) };
}

/** Убрать устройство из списка аккаунта. */
export async function removeAccountDevice(deviceId: string, token?: string): Promise<AccountDevice[]> {
  const r = await req('/devices', { method: 'POST', body: JSON.stringify({ action: 'remove', deviceId }) }, tokenOrSaved(token));
  return Array.isArray(r.devices) ? (r.devices as AccountDevice[]) : [];
}

interface AccountStore {
  ready: boolean;
  token: string;
  user: AccountUser | null;
  busy: boolean;
  note: { ok: boolean; text: string } | null;
  load: () => Promise<void>;
  refresh: () => Promise<void>;
  login: (provider: 'github' | 'google') => Promise<void>;
  link: (provider: 'github' | 'google') => Promise<void>;
  unlink: (provider: 'github' | 'google') => Promise<void>;
  saveName: (name: string) => Promise<void>;
  saveAvatar: (file: File) => Promise<void>;
  removeAvatar: () => Promise<void>;
  logout: () => Promise<void>;
  remove: () => Promise<void>;
  clearNote: () => void;
}

/** Уменьшить фото профиля до квадрата size×size и вернуть data URL (JPEG). */
export async function avatarDataUrl(file: File, size = 256): Promise<string> {
  if (!file || !/^image\//i.test(file.type || '')) throw new Error('Выберите картинку JPEG, PNG или WebP');
  let source: ImageBitmap | HTMLImageElement;
  try {
    source = await createImageBitmap(file);
  } catch {
    source = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Не удалось прочитать картинку'));
      };
      img.src = url;
    });
  }
  const w = 'width' in source ? source.width : 0;
  const h = 'height' in source ? source.height : 0;
  if (!w || !h) throw new Error('Не удалось прочитать картинку');
  const side = Math.min(w, h);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Холст недоступен');
  ctx.drawImage(source, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
  return canvas.toDataURL('image/jpeg', 0.86);
}

function labelOf(provider: string): string {
  return provider === 'github' ? 'GitHub' : provider === 'google' ? 'Google' : provider;
}

/** Пройти flow входа/привязки: открыть браузер и ждать подтверждения. */
async function runFlow(
  provider: 'github' | 'google',
  opts: { link?: boolean; token?: string } = {}
): Promise<{ token: string; user: AccountUser | null }> {
  const started = await req(
    '/flow/start',
    { method: 'POST', body: JSON.stringify({ provider, ...(opts.link ? { link: true } : {}) }) },
    opts.link ? opts.token || '' : ''
  );
  const flowId = String(started.flowId || '');
  const secret = String(started.secret || '');
  const url = String(started.url || '');
  if (!flowId || !secret || !url) throw new Error('Сервер не выдал ссылку входа');
  if (!openExternal(url)) throw new Error('Не удалось открыть браузер для входа');
  const t0 = Date.now();
  for (;;) {
    await sleep(1600);
    if (Date.now() - t0 > 5 * 60 * 1000) throw new Error('Время на вход истекло — попробуйте снова');
    let r: Record<string, unknown>;
    try {
      r = await req('/flow/check', { method: 'POST', body: JSON.stringify({ flowId, secret }) });
    } catch (e) {
      const status = (e as { status?: number })?.status;
      if (status === 404 || status === 403) throw e;
      continue; // сеть моргнула — пробуем ещё
    }
    if (String(r.status) === 'done') {
      return { token: String(r.token || ''), user: (r.user as AccountUser | null) || null };
    }
  }
}

export const useAccount = create<AccountStore>((set, get) => {
  const saved = loadSaved();
  const persist = (token: string, user: AccountUser | null) => {
    saveSaved({ token, user });
    set({ token, user });
  };
  return {
    ready: false,
    token: saved.token,
    user: saved.user,
    busy: false,
    note: null,
    clearNote: () => set({ note: null }),
    load: async () => {
      await get().refresh();
      set({ ready: true });
    },
    refresh: async () => {
      const token = get().token;
      if (!token) {
        set({ user: null });
        return;
      }
      try {
        const r = await req('/me', {}, token);
        set({ user: (r.user as AccountUser | null) || null });
      } catch (e) {
        const status = (e as { status?: number })?.status;
        if (status === 401) {
          persist('', null);
        }
      }
    },
    login: async (provider) => {
      if (get().busy) return;
      set({ busy: true, note: { ok: true, text: 'Открыли ' + labelOf(provider) + ' в браузере — подтвердите вход. Ждём…' } });
      try {
        const r = await runFlow(provider, {});
        if (!r.token) throw new Error('Сервер не вернул токен сессии');
        persist(r.token, r.user);
        try {
          const me = await req('/me', {}, r.token);
          persist(r.token, (me.user as AccountUser | null) || r.user);
        } catch {
          /* профиль подтянется позже */
        }
        set({ busy: false, note: { ok: true, text: 'Вход выполнен' + (get().user?.name ? ': ' + get().user!.name : '') } });
      } catch (e) {
        set({ busy: false, note: { ok: false, text: String((e as Error)?.message || e || 'Не удалось войти') } });
      }
    },
    link: async (provider) => {
      if (get().busy || !get().token) return;
      set({ busy: true, note: { ok: true, text: 'Открыли ' + labelOf(provider) + ' в браузере — подтвердите привязку. Ждём…' } });
      try {
        await runFlow(provider, { link: true, token: get().token });
        await get().refresh();
        set({ busy: false, note: { ok: true, text: labelOf(provider) + ' привязан' } });
      } catch (e) {
        set({ busy: false, note: { ok: false, text: String((e as Error)?.message || e || 'Не удалось привязать') } });
      }
    },
    unlink: async (provider) => {
      if (get().busy) return;
      set({ busy: true, note: null });
      try {
        const r = await req('/unlink', { method: 'POST', body: JSON.stringify({ provider }) }, get().token);
        persist(get().token, (r.user as AccountUser | null) || get().user);
        set({ busy: false, note: { ok: true, text: labelOf(provider) + ' отвязан' } });
      } catch (e) {
        set({ busy: false, note: { ok: false, text: String((e as Error)?.message || e || 'Не удалось отвязать') } });
      }
    },
    saveName: async (name) => {
      const clean = String(name || '').trim();
      if (!clean) {
        set({ note: { ok: false, text: 'Имя не может быть пустым' } });
        return;
      }
      set({ busy: true, note: null });
      try {
        const r = await req('/profile', { method: 'POST', body: JSON.stringify({ name: clean }) }, get().token);
        persist(get().token, (r.user as AccountUser | null) || get().user);
        set({ busy: false, note: { ok: true, text: 'Имя сохранено' } });
      } catch (e) {
        set({ busy: false, note: { ok: false, text: String((e as Error)?.message || e || 'Не удалось сохранить') } });
      }
    },
    saveAvatar: async (file) => {
      if (!get().token) {
        set({ note: { ok: false, text: 'Войдите в аккаунт, чтобы изменить фото' } });
        return;
      }
      set({ busy: true, note: null });
      try {
        const data = await avatarDataUrl(file, 256);
        const r = await req('/avatar', { method: 'POST', body: JSON.stringify({ data }) }, get().token);
        persist(get().token, (r.user as AccountUser | null) || get().user);
        set({ busy: false, note: { ok: true, text: 'Фото профиля обновлено' } });
      } catch (e) {
        set({ busy: false, note: { ok: false, text: String((e as Error)?.message || e || 'Не удалось сохранить фото') } });
      }
    },
    removeAvatar: async () => {
      const token = get().token;
      if (!token) return;
      set({ busy: true, note: null });
      try {
        const r = await req('/avatar', { method: 'POST', body: JSON.stringify({ reset: true }) }, token);
        persist(token, (r.user as AccountUser | null) || get().user);
        set({ busy: false, note: { ok: true, text: 'Фото профиля удалено' } });
      } catch (e) {
        set({ busy: false, note: { ok: false, text: String((e as Error)?.message || e || 'Не удалось удалить фото') } });
      }
    },
    logout: async () => {
      const token = get().token;
      set({ busy: true });
      try {
        if (token) await req('/logout', { method: 'POST', body: '{}' }, token);
      } catch {
        /* даже если сервер не ответил, локально выходим */
      }
      persist('', null);
      set({ busy: false, note: { ok: true, text: 'Вы вышли из аккаунта' } });
    },
    remove: async () => {
      const token = get().token;
      if (!token) return;
      set({ busy: true, note: null });
      try {
        await req('/delete', { method: 'POST', body: '{}' }, token);
        persist('', null);
        set({ busy: false, note: { ok: true, text: 'Аккаунт удалён' } });
      } catch (e) {
        set({ busy: false, note: { ok: false, text: String((e as Error)?.message || e || 'Не удалось удалить аккаунт') } });
      }
    }
  };
});
