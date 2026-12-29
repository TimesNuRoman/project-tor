/**
 * Telegram пользователя (режим аккаунта): вход по MTProto через GramJS, сессия
 * хранится только на личном сервере (data/telegram.json, права 0600), а агент
 * получает инструменты для прямой работы с чатами: список диалогов, чтение,
 * поиск, отправка и пересылка сообщений, вложения.
 *
 * Вход: api_id и api_hash с my.telegram.org → номер → код из Telegram → облачный
 * пароль (если включён). Код и пароль в модель и в журнал не попадают.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, chmodSync } from 'node:fs';
import { join, resolve } from 'node:path';

export interface TgMe {
  id: string;
  username: string;
  firstName: string;
  lastName: string;
  phone: string;
}

export interface TgCfg {
  apiId?: number;
  apiHash?: string;
  phone?: string;
  session?: string;
  me?: TgMe;
  connectedAt?: number;
  updatedAt?: number;
}

export interface TgDialog {
  id: string;
  title: string;
  type: 'user' | 'group' | 'channel' | 'bot';
  username?: string;
  unread?: number;
  pinned?: boolean;
  archived?: boolean;
  lastText?: string;
  lastDate?: number;
}

export interface TgMessage {
  id: number;
  chatId: string;
  date: number;
  from: string;
  fromId?: string;
  text: string;
  out: boolean;
  replyTo?: number;
  topic?: number;
  media?: string;
}

export interface TgMember {
  id: string;
  name: string;
  username?: string;
  bot?: boolean;
  role?: string;
}

export interface TgLoginPending {
  apiId: number;
  apiHash: string;
  phone: string;
  phoneCodeHash: string;
  viaApp?: boolean;
  at: number;
}

export interface TgAuthResult {
  session: string;
  me: TgMe;
}

export type TgCodeResult = { ok: true; auth: TgAuthResult } | { ok: false; needPassword: true };

export interface TgBackend {
  sendCode(apiId: number, apiHash: string, phone: string): Promise<{ phoneCodeHash: string; maskedPhone: string; viaApp: boolean }>;
  signInCode(pending: TgLoginPending, code: string): Promise<TgCodeResult>;
  signInPassword(pending: TgLoginPending, password: string): Promise<TgAuthResult>;
  cancelPending(): Promise<void>;
  connect(session: string, apiId: number, apiHash: string): Promise<void>;
  isConnected(): boolean;
  me(): Promise<TgMe>;
  listChats(opts: { query?: string; filter?: 'all' | 'unread' | 'archive'; limit?: number }): Promise<{ chats: TgDialog[]; total?: number }>;
  chatInfo(ref: string): Promise<{ chat: TgDialog; about?: string; membersCount?: number }>;
  members(ref: string, limit: number): Promise<TgMember[]>;
  readMessages(ref: string, opts: { limit: number; offsetId?: number; topic?: number }): Promise<{ chat: TgDialog; messages: TgMessage[] }>;
  searchMessages(opts: { chat?: string; query: string; limit: number }): Promise<{ chat?: TgDialog; messages: TgMessage[] }>;
  sendMessage(opts: { chat: string; text: string; replyTo?: number }): Promise<{ chat: TgDialog; message: TgMessage }>;
  forwardMessages(opts: { from: string; to: string; ids: number[] }): Promise<{ chat: TgDialog; ids: number[] }>;
  deleteMessages(ref: string, ids: number[]): Promise<{ chat: TgDialog; deleted: number }>;
  markRead(ref: string, maxId?: number): Promise<{ chat: TgDialog }>;
  downloadMedia(ref: string, id: number): Promise<{ path: string; name: string; kind: string; size: number; mime?: string }>;
  disconnect(): Promise<void>;
}

const PENDING_TTL = 15 * 60 * 1000;

function dataRoot(): string {
  return process.env.PANEL_DATA_DIR ?? resolve(process.cwd(), 'data');
}
function configFile(): string {
  return join(dataRoot(), 'telegram.json');
}
function loadConfig(): TgCfg {
  try {
    const raw = JSON.parse(readFileSync(configFile(), 'utf8')) as TgCfg;
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}
function saveConfig(cfg: TgCfg): void {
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

function maskPhone(v: string): string {
  const s = String(v ?? '');
  const digits = s.replace(/[^0-9]/g, '');
  if (digits.length <= 6) return s ? '+' + '•'.repeat(Math.max(1, digits.length - 2)) + digits.slice(-2) : '';
  return '+' + digits.slice(0, 3) + '•'.repeat(Math.max(3, digits.length - 6)) + digits.slice(-3);
}
function maskKey(v: string): string {
  const s = String(v ?? '');
  if (!s) return '';
  if (s.length <= 8) return '…';
  return s.slice(0, 4) + '…' + s.slice(-4);
}
function utf8ToB64(s: string): string {
  return Buffer.from(String(s ?? ''), 'utf8').toString('base64');
}

/* ---------------- проверки ---------------- */

export function validApiId(v: unknown): number | null {
  const n = Number(String(v ?? '').trim());
  if (!Number.isInteger(n) || n <= 0 || n > 999999999) return null;
  return n;
}
export function validApiHash(v: unknown): string {
  const s = String(v ?? '').trim();
  return /^[0-9a-f]{16,64}$/i.test(s) ? s : '';
}
export function normPhone(v: unknown): string {
  let s = String(v ?? '').trim().replace(/[\s()\-]/g, '');
  if (s && !s.startsWith('+')) s = '+' + s;
  return s;
}
export function validPhone(p: string): boolean {
  return /^\+\d{7,15}$/.test(p);
}

/* ---------------- backend (GramJS или тестовый) ---------------- */

let backend: TgBackend | null = null;
let connKey = '';

async function getBackend(): Promise<TgBackend> {
  if (!backend) {
    const mod = process.env.PANEL_TELEGRAM_FAKE ? await import('./telegramFake') : await import('./telegramGram');
    backend = mod.createTelegramBackend();
  }
  return backend;
}

function authorized(cfg: TgCfg = loadConfig()): boolean {
  return !!(cfg.apiId && cfg.apiHash && cfg.session && cfg.me);
}

/** Понятный текст ошибки Telegram (MTProto) или сети. */
export function tgErrorText(e: unknown): string {
  const raw = String((e as Error)?.message || e || 'ошибка Telegram');
  const m = /FLOOD_WAIT_(\d+)/.exec(raw);
  if (m) return 'Telegram просит подождать ' + m[1] + ' с: слишком много запросов подряд';
  if (/SESSION_PASSWORD_NEEDED/.test(raw)) return 'Включён облачный пароль — введи пароль Telegram (2FA)';
  if (/PASSWORD_HASH_INVALID/.test(raw)) return 'Неверный облачный пароль Telegram (2FA)';
  if (/PHONE_CODE_INVALID/.test(raw)) return 'Неверный код из Telegram';
  if (/PHONE_CODE_EXPIRED/.test(raw)) return 'Код устарел — запроси новый код';
  if (/PHONE_CODE_EMPTY|PHONE_CODE_DELETE|CODE_HASH/.test(raw)) return 'Код не подошёл — запроси новый код';
  if (/API_ID_INVALID/.test(raw)) return 'Неверный api_id — проверь его на my.telegram.org';
  if (/API_ID_PUBLISHED_FLOOD/.test(raw)) return 'Этот api_id уже «засветился» — создай приложение на my.telegram.org и возьми свои данные';
  if (/API_HASH_INVALID|API_ID_HASH/.test(raw)) return 'Неверный api_hash — скопируй его из my.telegram.org → API development tools';
  if (/PHONE_NUMBER_INVALID/.test(raw)) return 'Неверный номер телефона — укажи номер с кодом страны, например +375291112233';
  if (/PHONE_NUMBER_BANNED/.test(raw)) return 'Номер заблокирован Telegram';
  if (/AUTH_KEY_UNREGISTERED|SESSION_REVOKED|AUTH_KEY_INVALID|USER_DEACTIVATED|SESSION_EXPIRED/.test(raw)) {
    return 'Сессия Telegram недействительна — войди в аккаунт заново в Интеграции → Телеграм';
  }
  if (/USERNAME_NOT_OCCUPIED|USERNAME_INVALID|USERNAME_PURCHASE_AVAILABLE/.test(raw)) return 'Такого @username нет в Telegram';
  if (/CHAT_WRITE_FORBIDDEN/.test(raw)) return 'Нет прав писать в этот чат (канал только для чтения или ты не участник)';
  if (/CHAT_FORBIDDEN|CHANNEL_PRIVATE|CHANNEL_INVALID/.test(raw)) return 'Чат недоступен: закрытый канал или ты не в нём';
  if (/PEER_ID_INVALID|CHAT_ID_INVALID/.test(raw)) return 'Чат не найден — проверь имя или id';
  if (/MESSAGE_ID_INVALID/.test(raw)) return 'Сообщение не найдено — проверь id сообщения';
  if (/MESSAGE_TOO_LONG/.test(raw)) return 'Слишком длинное сообщение для Telegram (больше 4096 символов)';
  if (/MESSAGE_EMPTY/.test(raw)) return 'Пустое сообщение — напиши текст';
  if (/USER_BANNED_IN_CHANNEL|CHAT_SEND_PLAIN_FORBIDDEN/.test(raw)) return 'Telegram не даёт писать в этот чат';
  if (/FILE_PARTS_INVALID|FILE_ID_INVALID|DOWNLOAD/.test(raw)) return 'Не удалось скачать вложение из Telegram';
  if (/ECONNREFUSED|ENOTFOUND|ETIMEDOUT|fetch failed|network|socket|TIMEOUT/i.test(raw)) {
    return 'Telegram не отвечает: проверь интернет на компьютере';
  }
  return 'Телеграм: ' + raw.slice(0, 300);
}

/** Подключиться к Telegram с сохранённой сессией (если ещё не подключены). */
async function ensureConnected(cfg: TgCfg): Promise<TgBackend> {
  if (!cfg.apiId || !cfg.apiHash || !cfg.session || !cfg.me) {
    throw new Error('TELEGRAM_NEEDS_LOGIN');
  }
  const be = await getBackend();
  const key = String(cfg.apiId) + ':' + cfg.session.slice(0, 16) + ':' + cfg.session.length;
  if (!be.isConnected() || connKey !== key) {
    await be.connect(cfg.session, cfg.apiId, cfg.apiHash);
    connKey = key;
  }
  return be;
}

/* ---------------- статус ---------------- */

export interface TelegramStatus {
  ok: true;
  configured: boolean;
  hasSession: boolean;
  connected: boolean;
  apiId: string;
  apiHashHint: string;
  phone: string;
  me: TgMe | null;
}

export function telegramStatus(): TelegramStatus {
  const cfg = loadConfig();
  const hasSession = !!cfg.session;
  return {
    ok: true,
    configured: authorized(cfg),
    hasSession,
    connected: !!backend && backend.isConnected(),
    apiId: cfg.apiId ? String(cfg.apiId) : '',
    apiHashHint: maskKey(String(cfg.apiHash ?? '')),
    phone: maskPhone(String(cfg.phone ?? '')),
    me: cfg.me && cfg.me.id ? { ...cfg.me, phone: cfg.me.phone ? maskPhone(cfg.me.phone) : '' } : null
  };
}

/* ---------------- вход ---------------- */

let pending: TgLoginPending | null = null;

function cleanPending(): void {
  if (pending && Date.now() - pending.at > PENDING_TTL) pending = null;
}

export async function loginStart(
  apiIdRaw: unknown,
  apiHashRaw: unknown,
  phoneRaw: unknown
): Promise<{ ok: boolean; phoneCodeHash?: string; phone?: string; viaApp?: boolean; error?: string }> {
  const apiId = validApiId(apiIdRaw);
  if (!apiId) return { ok: false, error: 'api_id — это число из my.telegram.org (например 12345678)' };
  const apiHash = validApiHash(apiHashRaw);
  if (!apiHash) return { ok: false, error: 'api_hash — 32 шестнадцатеричных символа из my.telegram.org' };
  const phone = normPhone(phoneRaw);
  if (!validPhone(phone)) return { ok: false, error: 'Номер телефона — с кодом страны, например +375291112233' };
  const cfg = loadConfig();
  const be = await getBackend();
  try {
    await be.cancelPending();
    const r = await be.sendCode(apiId, apiHash, phone);
    pending = { apiId, apiHash, phone, phoneCodeHash: r.phoneCodeHash, viaApp: r.viaApp, at: Date.now() };
    cfg.apiId = apiId;
    cfg.apiHash = apiHash;
    cfg.phone = phone;
    saveConfig(cfg);
    return { ok: true, phoneCodeHash: r.phoneCodeHash, phone: maskPhone(phone), viaApp: r.viaApp };
  } catch (e) {
    return { ok: false, error: tgErrorText(e) };
  }
}

function saveLogin(cfg: TgCfg, auth: TgAuthResult, apiId: number, apiHash: string, phone: string): void {
  cfg.apiId = apiId;
  cfg.apiHash = apiHash;
  cfg.phone = phone;
  cfg.session = auth.session;
  cfg.me = auth.me;
  cfg.connectedAt = Date.now();
  saveConfig(cfg);
  connKey = '';
}

export async function loginCode(
  codeRaw: unknown
): Promise<{ ok: boolean; needPassword?: boolean; error?: string }> {
  cleanPending();
  if (!pending) return { ok: false, error: 'Сначала запроси код: «Получить код» (или код уже устарел)' };
  const code = String(codeRaw ?? '').replace(/[\s\-]/g, '');
  if (!/^\d{4,8}$/.test(code)) return { ok: false, error: 'Код из Telegram — от 4 до 8 цифр' };
  const be = await getBackend();
  try {
    const r = await be.signInCode(pending, code);
    if (!r.ok) return { ok: false, needPassword: true, error: 'Включён облачный пароль — введи пароль Telegram' };
    const p = pending;
    pending = null;
    const cfg = loadConfig();
    saveLogin(cfg, r.auth, p.apiId, p.apiHash, p.phone);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: tgErrorText(e) };
  }
}

export async function loginPassword(
  pwdRaw: unknown
): Promise<{ ok: boolean; error?: string }> {
  cleanPending();
  if (!pending) return { ok: false, error: 'Код устарел — запроси новый и войди снова' };
  const password = String(pwdRaw ?? '');
  if (!password) return { ok: false, error: 'Введи облачный пароль Telegram' };
  const be = await getBackend();
  try {
    const auth = await be.signInPassword(pending, password);
    const p = pending;
    pending = null;
    const cfg = loadConfig();
    saveLogin(cfg, auth, p.apiId, p.apiHash, p.phone);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: tgErrorText(e) };
  }
}

export async function loginCancel(): Promise<{ ok: true }> {
  pending = null;
  try {
    const be = await getBackend();
    await be.cancelPending();
  } catch {
    /* ignore */
  }
  return { ok: true };
}

export async function testTelegram(): Promise<{ ok: boolean; summary?: string; error?: string }> {
  const cfg = loadConfig();
  if (!authorized(cfg)) {
    return { ok: false, error: 'Телеграм не подключён: войди в аккаунт в Интеграции → Телеграм' };
  }
  try {
    const be = await ensureConnected(cfg);
    const me = await be.me();
    cfg.me = me;
    cfg.connectedAt = Date.now();
    saveConfig(cfg);
    const name = [me.firstName, me.lastName].filter(Boolean).join(' ');
    const who = me.username ? '@' + me.username : name || me.id;
    return { ok: true, summary: 'Telegram на связи: ' + (name ? name + ' (' + who + ')' : who) + (me.phone ? ' · ' + funcMaskPhone(me.phone) : '') };
  } catch (e) {
    return { ok: false, error: tgErrorText(e) };
  }
}

function funcMaskPhone(v: string): string {
  return maskPhone(v);
}

export async function resetTelegram(): Promise<TelegramStatus> {
  pending = null;
  connKey = '';
  try {
    if (backend) await backend.disconnect();
  } catch {
    /* ignore */
  }
  backend = null;
  try {
    if (existsSync(configFile())) rmSync(configFile(), { force: true });
  } catch {
    /* ignore */
  }
  return telegramStatus();
}

/* ---------------- действия агента ---------------- */

interface ActionOut {
  ok: boolean;
  error?: string;
  [k: string]: unknown;
}

export function normalizeTelegramAction(a: string): string {
  const s = String(a ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!s) return '';
  const map: Record<string, string> = {
    info: 'status', state: 'status', setup: 'status', auth: 'status',
    ping: 'test', check: 'test',
    list_chats: 'chats', dialogs: 'chats', chats_list: 'chats', list_dialogs: 'chats', chat_list: 'chats', list: 'chats', диалоги: 'chats',
    chat: 'chat_info', info_chat: 'chat_info', chat_get: 'chat_info', get_chat: 'chat_info',
    participants: 'members', members_list: 'members', list_members: 'members', участники: 'members',
    messages: 'read', read_messages: 'read', get_messages: 'read', history: 'read', read_chat: 'read',
    find: 'search', search_messages: 'search', find_messages: 'search', поиск: 'search',
    send_message: 'send', write: 'send', message: 'send', write_message: 'send', reply: 'send', напиши: 'send',
    forward: 'forward', forward_messages: 'forward', переслать: 'forward',
    delete: 'delete', delete_messages: 'delete', remove: 'delete', удалить: 'delete',
    read_mark: 'mark_read', mark_as_read: 'mark_read', seen: 'mark_read', mark: 'mark_read',
    download: 'download', download_media: 'download', media: 'download', file: 'download', скачать: 'download'
  };
  return map[s] ?? s;
}

export async function runTelegramAction(input: Record<string, unknown>): Promise<ActionOut> {
  const action = normalizeTelegramAction(String(input.action ?? ''));
  if (action === 'status') return { ok: true, status: telegramStatus() };
  if (action === 'test') return await testTelegram();
  if (!action) return { ok: false, error: 'Укажи действие: status | chats | chat_info | members | read | search | send | forward | delete | mark_read | download' };

  const cfg = loadConfig();
  if (!authorized(cfg)) {
    return { ok: false, error: 'Телеграм не подключён: войди в аккаунт в Интеграции → Телеграм' };
  }
  try {
    const be = await ensureConnected(cfg);
    if (action === 'chats') {
      const filterRaw = String(input.filter ?? 'all').trim().toLowerCase();
      const filter = filterRaw === 'unread' || filterRaw === 'archive' ? filterRaw : 'all';
      const limit = Math.min(100, Math.max(1, Number(input.limit) || 30));
      const r = await be.listChats({ query: String(input.query ?? input.chat ?? '').trim(), filter, limit });
      return { ok: true, filter, chats: r.chats, total: r.total ?? r.chats.length };
    }
    if (action === 'chat_info') {
      const chat = String(input.chat ?? '').trim();
      if (!chat) return { ok: false, error: 'Укажи чат: chat — имя, @username, id или ссылка t.me/…' };
      const r = await be.chatInfo(chat);
      return { ok: true, ...r };
    }
    if (action === 'members') {
      const chat = String(input.chat ?? '').trim();
      if (!chat) return { ok: false, error: 'Укажи чат: chat' };
      const limit = Math.min(100, Math.max(1, Number(input.limit) || 30));
      const r = await be.chatInfo(chat);
      const list = await be.members(chat, limit);
      return { ok: true, chat: r.chat, members: list };
    }
    if (action === 'read') {
      const chat = String(input.chat ?? '').trim();
      if (!chat) return { ok: false, error: 'Укажи чат: chat' };
      const limit = Math.min(100, Math.max(1, Number(input.limit) || 20));
      const offsetId = Number(input.offsetId ?? input.before ?? 0) || undefined;
      const topic = Number(input.topic ?? 0) || undefined;
      const r = await be.readMessages(chat, { limit, offsetId, topic });
      return { ok: true, chat: r.chat, messages: r.messages };
    }
    if (action === 'search') {
      const query = String(input.query ?? input.text ?? '').trim();
      if (!query) return { ok: false, error: 'Укажи что искать: query' };
      const limit = Math.min(100, Math.max(1, Number(input.limit) || 20));
      const chat = String(input.chat ?? '').trim() || undefined;
      const r = await be.searchMessages({ chat, query, limit });
      return { ok: true, query, ...(r.chat ? { chat: r.chat } : {}), messages: r.messages };
    }
    if (action === 'send') {
      const chat = String(input.chat ?? input.to ?? '').trim();
      if (!chat) return { ok: false, error: 'Укажи чат: chat — имя, @username, id или ссылка t.me/…' };
      const text = String(input.text ?? input.message ?? input.content ?? '').trim();
      if (!text) return { ok: false, error: 'Укажи текст сообщения: text' };
      if (text.length > 4096) return { ok: false, error: 'Слишком длинное сообщение для Telegram (больше 4096 символов) — сократи или разбей на части' };
      const replyTo = Number(input.replyTo ?? input.reply_to ?? 0) || undefined;
      const r = await be.sendMessage({ chat, text, replyTo });
      return { ok: true, chat: r.chat, message: r.message };
    }
    if (action === 'forward') {
      const from = String(input.from ?? '').trim();
      const to = String(input.to ?? input.chat ?? '').trim();
      if (!from || !to) return { ok: false, error: 'Укажи исходный чат (from) и куда переслать (to)' };
      const rawIds = Array.isArray(input.ids) ? input.ids : input.id !== undefined ? [input.id] : [];
      const ids = rawIds.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0).slice(0, 100);
      if (!ids.length) return { ok: false, error: 'Укажи id сообщений для пересылки: ids [1, 2]' };
      const r = await be.forwardMessages({ from, to, ids });
      return { ok: true, chat: r.chat, ids: r.ids, from };
    }
    if (action === 'delete') {
      const chat = String(input.chat ?? '').trim();
      if (!chat) return { ok: false, error: 'Укажи чат: chat' };
      const rawIds = Array.isArray(input.ids) ? input.ids : input.id !== undefined ? [input.id] : [];
      const ids = rawIds.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0).slice(0, 100);
      if (!ids.length) return { ok: false, error: 'Укажи id сообщений для удаления: ids [1, 2]' };
      const r = await be.deleteMessages(chat, ids);
      return { ok: true, chat: r.chat, deleted: r.deleted, ids };
    }
    if (action === 'mark_read') {
      const chat = String(input.chat ?? '').trim();
      if (!chat) return { ok: false, error: 'Укажи чат: chat' };
      const maxId = Number(input.maxId ?? input.id ?? 0) || undefined;
      const r = await be.markRead(chat, maxId);
      return { ok: true, chat: r.chat };
    }
    if (action === 'download') {
      const chat = String(input.chat ?? '').trim();
      const id = Number(input.id ?? input.messageId ?? 0);
      if (!chat) return { ok: false, error: 'Укажи чат: chat' };
      if (!Number.isInteger(id) || id <= 0) return { ok: false, error: 'Укажи id сообщения с вложением: id' };
      const r = await be.downloadMedia(chat, id);
      return { ok: true, chat, messageId: id, ...r };
    }
    return { ok: false, error: 'Неизвестное действие Телеграма: ' + action + ' (можно: status, chats, chat_info, members, read, search, send, forward, delete, mark_read, download)' };
  } catch (e) {
    if (String((e as Error)?.message) === 'TELEGRAM_NEEDS_LOGIN') {
      return { ok: false, error: 'Телеграм не подключён: войди в аккаунт в Интеграции → Телеграм' };
    }
    return { ok: false, error: tgErrorText(e) };
  }
}

/* ---------------- маршруты ---------------- */

type Guard = (req: any, reply: any) => Promise<void>;

export function registerTelegram(app: any, guard: Guard): void {
  app.get('/api/telegram/status', { preHandler: guard }, async () => telegramStatus());

  app.post('/api/telegram/config', { preHandler: guard }, async (req: any, reply: any) => {
    const b = req.body ?? {};
    const cfg = loadConfig();
    if (b.apiId !== undefined) {
      if (b.apiId === null || String(b.apiId).trim() === '') delete cfg.apiId;
      else {
        const id = validApiId(b.apiId);
        if (!id) return reply.code(400).send({ ok: false, error: 'api_id — число из my.telegram.org' });
        cfg.apiId = id;
      }
    }
    if (b.apiHash !== undefined) {
      if (b.apiHash === null || String(b.apiHash).trim() === '') delete cfg.apiHash;
      else {
        const h = validApiHash(b.apiHash);
        if (!h) return reply.code(400).send({ ok: false, error: 'api_hash — 32 шестнадцатеричных символа из my.telegram.org' });
        cfg.apiHash = h;
      }
    }
    if (b.phone !== undefined) {
      if (b.phone === null || String(b.phone).trim() === '') delete cfg.phone;
      else {
        const p = normPhone(b.phone);
        if (!validPhone(p)) return reply.code(400).send({ ok: false, error: 'Номер телефона — с кодом страны, например +375291112233' });
        cfg.phone = p;
      }
    }
    saveConfig(cfg);
    return telegramStatus();
  });

  app.post('/api/telegram/login/start', { preHandler: guard }, async (req: any) => {
    const b = req.body ?? {};
    return await loginStart(b.apiId, b.apiHash, b.phone);
  });

  app.post('/api/telegram/login/code', { preHandler: guard }, async (req: any) => {
    const r = await loginCode(req.body?.code);
    return r.ok ? { ...r, status: telegramStatus() } : r;
  });

  app.post('/api/telegram/login/password', { preHandler: guard }, async (req: any) => {
    const r = await loginPassword(req.body?.password);
    return r.ok ? { ...r, status: telegramStatus() } : r;
  });

  app.post('/api/telegram/login/cancel', { preHandler: guard }, async () => await loginCancel());

  app.post('/api/telegram/test', { preHandler: guard }, async () => await testTelegram());

  app.post('/api/telegram/reset', { preHandler: guard }, async () => await resetTelegram());

  app.post('/api/telegram/run', { preHandler: guard }, async (req: any) => {
    try {
      return await runTelegramAction((req.body ?? {}) as Record<string, unknown>);
    } catch (e) {
      return { ok: false, error: tgErrorText(e) };
    }
  });
}

export { utf8ToB64 as _tgB64 };
