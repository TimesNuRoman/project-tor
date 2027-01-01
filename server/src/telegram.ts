/**
 * Telegram пользователя (режим аккаунта): вход по MTProto через GramJS, сессия
 * хранится только на личном сервере (data/telegram.json, права 0600), а агент
 * получает инструменты для прямой работы с чатами: список диалогов, чтение,
 * поиск, отправка и пересылка сообщений, вложения.
 *
 * Аккаунтов может быть несколько. У каждого свой api_id/api_hash, номер и
 * сессия; один из них — основной (defaultId), с ним агент работает по
 * умолчанию, если в запросе не указан account. Формат файла:
 *   { accounts: { [id]: { id, label, apiId, apiHash, phone, session, me } }, defaultId }
 * Старый одиночный формат { apiId, apiHash, phone, session, me } читается как
 * один аккаунт с id «default».
 *
 * Вход: номер → код из Telegram → облачный пароль (если включён). api_id и
 * api_hash уже встроены (приложение Project Tor), свои можно указать вручную
 * или задать через PANEL_TG_API_ID / PANEL_TG_API_HASH. Код и пароль в модель и
 * в журнал не попадают.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync, chmodSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { speakLocal } from './tts.js';
import { encodeOggOpusFromWav } from './voiceOgg.js';
import { runBotAction, addBotByToken, pollAllBots, simulateBotIncoming, type BotRef, type BotIncomingMessage } from './telegramBots.js';

export interface TgMe {
  id: string;
  username: string;
  firstName: string;
  lastName: string;
  phone: string;
}

export interface TgAccount {
  id: string;
  label?: string;
  apiId?: number;
  apiHash?: string;
  phone?: string;
  session?: string;
  me?: TgMe;
  connectedAt?: number;
  /** Последний обработанный id своего сообщения в «Избранном» (для догрузки пропущенного). */
  selfSeenId?: number;
}

export interface TgCfg {
  accounts: Record<string, TgAccount>;
  defaultId: string;
  updatedAt?: number;
  /** Присылать уведомления о входящих сообщениях (по умолчанию включено). */
  notify?: boolean;
  /** Агент сам отвечает на личные входящие сообщения (по умолчанию включено; false — выключено). */
  autoReply?: boolean;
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

/** Колбэки QR-входа (сканирование в приложении Telegram). */
export interface TgQrHandlers {
  /** Новый QR-токен (ссылка tg://login?token=…), живёт ~30 секунд. */
  onQr(url: string, expiresAt: number): void;
  /** Аккаунт с облачным паролем: спрашиваем пароль у пользователя. */
  onPassword(hint: string): Promise<string>;
  onPasswordHint?(hint: string): void;
  /** Неверный пароль — GramJS спросит ещё раз через onPassword. */
  onPasswordError(message: string): void;
  isCancelled(): boolean;
}

export type TgCodeResult = { ok: true; auth: TgAuthResult } | { ok: false; needPassword: true };

/** Входящее сообщение от бэкенда Telegram (ещё без учёта аккаунта и очереди). */
export interface TgIncomingRaw {
  chatId: string;
  chatTitle: string;
  chatType: string;
  chatUsername?: string;
  messageId: number;
  from: string;
  text: string;
  media?: string;
  date: number;
  /** Сообщение отправлено самим владельцем (исходящее). */
  out?: boolean;
  /** Чат «Избранное» (переписка с самим собой). */
  self?: boolean;
  /** В групповом чате упомянут владелец (@username или именем). */
  mentionsMe?: boolean;
  /** В групповом чате ответили на сообщение владельца. */
  replyToMe?: boolean;
  /** Текст получен расшифровкой голосового. */
  transcribed?: boolean;
}

/** Входящее сообщение в очереди сервера — его забирает приложение для уведомлений. */
export interface TgIncomingEvent extends TgIncomingRaw {
  seq: number;
  accountId: string;
  accountLabel: string;
  accountUsername?: string;
  receivedAt: number;
  /** Сообщение пришло боту (не аккаунту): id, @username и имя бота. */
  botId?: string;
  botUsername?: string;
  botName?: string;
}

export interface TgBackend {
  sendCode(apiId: number, apiHash: string, phone: string): Promise<{ phoneCodeHash: string; maskedPhone: string; viaApp: boolean }>;
  signInCode(pending: TgLoginPending, code: string): Promise<TgCodeResult>;
  signInPassword(pending: TgLoginPending, password: string): Promise<TgAuthResult>;
  /** Вход по QR-коду приложения Telegram. */
  qrLogin?(apiId: number, apiHash: string, handlers: TgQrHandlers): Promise<TgAuthResult>;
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
  sendVoice(opts: { chat: string; ogg: Buffer; durationSec?: number; replyTo?: number }): Promise<{ chat: TgDialog; message: TgMessage }>;
  /** Отправить фото или файл с компьютера как вложение (photo/document). */
  sendMedia(opts: { chat: string; path: string; kind?: 'photo' | 'document' | 'auto'; caption?: string; replyTo?: number }): Promise<{ chat: TgDialog; message: TgMessage; kind: string }>;
  forwardMessages(opts: { from: string; to: string; ids: number[] }): Promise<{ chat: TgDialog; ids: number[] }>;
  deleteMessages(ref: string, ids: number[]): Promise<{ chat: TgDialog; deleted: number }>;
  markRead(ref: string, maxId?: number): Promise<{ chat: TgDialog }>;
  downloadMedia(ref: string, id: number): Promise<{ path: string; name: string; kind: string; size: number; mime?: string }>;
  /** Расшифровать голосовое сообщение (сначала сервер Telegram, затем локальный STT). */
  transcribeVoice?(ref: string, id: number): Promise<string>;
  /** Отправлено ли это сообщение самим агентом (чтобы не принять эхо за входящее). */
  wasSentByAgent?(chatId: string, id: number): boolean;
  /** Создать нового бота через диалог с @BotFather. */
  createBot?(opts: { name: string; username: string }): Promise<{ ok: boolean; token?: string; username?: string; name?: string; error?: string }>;
  /** Голосовой звонок Telegram: позвонить пользователю и говорить голосом. */
  callStart?(opts: { chat: string; goal?: string; greeting?: string; waitMs?: number }): Promise<Record<string, unknown>>;
  callAnswer?(opts: { callId?: string; goal?: string; greeting?: string; waitMs?: number }): Promise<Record<string, unknown>>;
  callHangup?(): Promise<Record<string, unknown>>;
  callSay?(text: string): Promise<Record<string, unknown>>;
  callStatus?(): Record<string, unknown>;
  /** Подписаться на входящие сообщения; бэкенд зовёт cb на каждое новое входящее. */
  onIncoming(cb: (msg: TgIncomingRaw) => void): void;
  /** Тестовый бэкенд: вызвать cb, будто пришло сообщение. */
  simulateIncoming?(msg: TgIncomingRaw): void;
  disconnect(): Promise<void>;
}

const PENDING_TTL = 15 * 60 * 1000;
const PENDING_MAX = 8;

function dataRoot(): string {
  return process.env.PANEL_DATA_DIR ?? resolve(process.cwd(), 'data');
}
function configFile(): string {
  return join(dataRoot(), 'telegram.json');
}

function str(v: unknown): string {
  return String(v ?? '').trim();
}

/** Привести запись аккаунта из файла к TgAccount. */
function normAccount(id: string, raw: any): TgAccount {
  const a: TgAccount = { id };
  if (!raw || typeof raw !== 'object') return a;
  if (str(raw.label)) a.label = str(raw.label).slice(0, 40);
  const apiId = Number(raw.apiId);
  if (Number.isInteger(apiId) && apiId > 0) a.apiId = apiId;
  if (str(raw.apiHash)) a.apiHash = str(raw.apiHash);
  if (str(raw.phone)) a.phone = str(raw.phone);
  if (str(raw.session)) a.session = str(raw.session);
  if (raw.me && typeof raw.me === 'object' && raw.me.id) {
    a.me = {
      id: String(raw.me.id ?? ''),
      username: String(raw.me.username ?? ''),
      firstName: String(raw.me.firstName ?? ''),
      lastName: String(raw.me.lastName ?? ''),
      phone: String(raw.me.phone ?? '')
    };
  }
  const at = Number(raw.connectedAt);
  if (Number.isFinite(at) && at > 0) a.connectedAt = at;
  const ss = Number(raw.selfSeenId);
  if (Number.isFinite(ss) && ss > 0) a.selfSeenId = ss;
  return a;
}

export function loadConfig(): TgCfg {
  let raw: any = null;
  try {
    raw = JSON.parse(readFileSync(configFile(), 'utf8'));
  } catch {
    raw = null;
  }
  if (!raw || typeof raw !== 'object') return { accounts: {}, defaultId: '' };
  if (raw.accounts && typeof raw.accounts === 'object' && !Array.isArray(raw.accounts)) {
    const accounts: Record<string, TgAccount> = {};
    for (const id of Object.keys(raw.accounts)) {
      if (!id) continue;
      accounts[id] = normAccount(id, raw.accounts[id]);
    }
    const ids = Object.keys(accounts);
    const def = str(raw.defaultId) && accounts[str(raw.defaultId)] ? str(raw.defaultId) : ids[0] ?? '';
    return {
      accounts,
      defaultId: def,
      ...(Number(raw.updatedAt) ? { updatedAt: Number(raw.updatedAt) } : {}),
      ...(raw.notify === false ? { notify: false } : {}),
      ...(raw.autoReply === false ? { autoReply: false } : {})
    };
  }
  // Старый одиночный формат: { apiId, apiHash, phone, session, me }
  if (raw.apiId || raw.apiHash || raw.phone || raw.session || raw.me) {
    return { accounts: { default: normAccount('default', raw) }, defaultId: 'default' };
  }
  return { accounts: {}, defaultId: '' };
}

export function saveConfig(cfg: TgCfg): void {
  try {
    mkdirSync(dataRoot(), { recursive: true });
    cfg.updatedAt = Date.now();
    const ids = Object.keys(cfg.accounts);
    if (!cfg.defaultId || !cfg.accounts[cfg.defaultId]) cfg.defaultId = ids[0] ?? '';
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

/**
 * Встроенное приложение Telegram (my.telegram.org → API development tools):
 * благодаря ему вход идёт только по номеру и коду — свои api_id/api_hash
 * вводить не нужно. Свои значения можно переопределить переменными
 * окружения PANEL_TG_API_ID и PANEL_TG_API_HASH.
 */
export const DEFAULT_TG_API_ID = validApiId(process.env.PANEL_TG_API_ID) || 32509674;
export const DEFAULT_TG_API_HASH =
  validApiHash(process.env.PANEL_TG_API_HASH) || '57df6071eec8b8425315b85673a1135e';

/** api_id/api_hash аккаунта, а если не заданы — встроенные. */
export function tgCreds(a: { apiId?: number; apiHash?: string } | null | undefined): { apiId: number; apiHash: string } {
  return {
    apiId: validApiId(a?.apiId) || DEFAULT_TG_API_ID,
    apiHash: validApiHash(a?.apiHash) || DEFAULT_TG_API_HASH,
  };
}
export function normPhone(v: unknown): string {
  let s = String(v ?? '').trim().replace(/[\s()\-]/g, '');
  if (s && !s.startsWith('+')) s = '+' + s;
  return s;
}
export function validPhone(p: string): boolean {
  return /^\+\d{7,15}$/.test(p);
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
  if (/Connection cannot be initialized more than once/i.test(raw)) {
    return 'Аудиосоединение звонка уже занято (ntgcalls) — заверши активный звонок (call_hangup) и повтори; если не помогло, перезапусти сервер Project Tor';
  }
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

/* ---------------- пул бэкендов ---------------- */

interface PoolEntry {
  be: TgBackend;
  connKey: string;
}

const pool = new Map<string, PoolEntry>();

async function newBackend(): Promise<TgBackend> {
  const mod = process.env.PANEL_TELEGRAM_FAKE ? await import('./telegramFake') : await import('./telegramGram');
  return mod.createTelegramBackend();
}

function entryOf(accountId: string): PoolEntry | undefined {
  return pool.get(accountId);
}

export function authorized(a: TgAccount | null | undefined): boolean {
  // api_id/api_hash необязательны: без них используется встроенное приложение.
  return !!(a && a.session && a.me);
}

function newAccountId(cfg: TgCfg): string {
  for (let n = 1; n < 1000; n++) {
    const id = 'acc' + n;
    if (!cfg.accounts[id]) return id;
  }
  return 'acc' + Date.now().toString(36);
}

/** Найти аккаунт по id, подписи, @username, телефону или id пользователя. */
export function findAccount(cfg: TgCfg, ref: unknown): TgAccount | null {
  const s = str(ref);
  if (!s) return cfg.defaultId && cfg.accounts[cfg.defaultId] ? cfg.accounts[cfg.defaultId] : Object.values(cfg.accounts)[0] ?? null;
  if (cfg.accounts[s]) return cfg.accounts[s];
  const low = s.toLowerCase().replace(/^@/, '');
  for (const a of Object.values(cfg.accounts)) {
    if ((a.label ?? '').toLowerCase() === s.toLowerCase()) return a;
    if ((a.me?.username ?? '').toLowerCase() === low) return a;
    if (a.phone && (a.phone === s || a.phone.replace(/\D/g, '') === s.replace(/\D/g, ''))) return a;
    if (a.me?.id && a.me.id === s) return a;
  }
  return null;
}

function accountTag(a: TgAccount): Record<string, unknown> {
  return { id: a.id, label: a.label ?? '', ...(a.me?.username ? { username: a.me.username } : {}) };
}

/** Подключиться к Telegram с сохранённой сессией аккаунта (если ещё не подключён). */
async function ensureConnected(acct: TgAccount): Promise<TgBackend> {
  if (!acct.session || !acct.me) {
    throw new Error('TELEGRAM_NEEDS_LOGIN');
  }
  const creds = tgCreds(acct);
  let e = pool.get(acct.id);
  if (!e) {
    e = { be: await newBackend(), connKey: '' };
    pool.set(acct.id, e);
  }
  const key = String(creds.apiId) + ':' + acct.session.slice(0, 16) + ':' + acct.session.length;
  if (!e.be.isConnected() || e.connKey !== key) {
    await e.be.connect(acct.session, creds.apiId, creds.apiHash);
    e.connKey = key;
  }
  return e.be;
}

/* ---------------- входящие сообщения и наблюдение ---------------- */

const INBOX_MAX = 200;
const inbox: TgIncomingEvent[] = [];
let inboxSeq = 0;
/** Уже виденные входящие (аккаунт:чат:id) — чтобы одно сообщение не всплывало дважды, даже вытесненное из очереди. */
const seenIncoming = new Set<string>();
const SEEN_FILE_MAX = 5000;
let seenLoaded = false;
let seenSaveTimer: ReturnType<typeof setTimeout> | null = null;
function seenFile(): string {
  return join(dataRoot(), 'telegram', 'seen-incoming.json');
}
/** Загрузить запомненные входящие с диска: после перезапуска сервера старые
 *  непрочитанные сообщения не должны второй раз уходить агенту. */
function loadSeenIncoming(): void {
  if (seenLoaded) return;
  seenLoaded = true;
  try {
    const raw: any = JSON.parse(readFileSync(seenFile(), 'utf8'));
    const arr: unknown[] = Array.isArray(raw) ? raw : Array.isArray(raw?.keys) ? raw.keys : [];
    for (const k of arr) if (typeof k === 'string' && k) seenIncoming.add(k);
    while (seenIncoming.size > SEEN_FILE_MAX) {
      const first = seenIncoming.values().next().value;
      if (first === undefined) break;
      seenIncoming.delete(first);
    }
  } catch {
    /* первый запуск или файл ещё не создан */
  }
}
function saveSeenIncomingSoon(): void {
  if (seenSaveTimer) return;
  seenSaveTimer = setTimeout(() => {
    seenSaveTimer = null;
    try {
      mkdirSync(join(dataRoot(), 'telegram'), { recursive: true });
      const arr = [...seenIncoming];
      const tail = arr.length > SEEN_FILE_MAX ? arr.slice(arr.length - SEEN_FILE_MAX) : arr;
      writeFileSync(seenFile(), JSON.stringify(tail), { encoding: 'utf8', mode: 0o600 });
    } catch {
      /* не смогли сохранить — переживём, просто после перезапуска возможен повтор */
    }
  }, 300);
  try {
    seenSaveTimer.unref?.();
  } catch {
    /* не Node-таймер */
  }
}
let lastSweepAt = 0;
let sweepPromise: Promise<number> | null = null;
let sweepDeadline = 0;
/** Бюджет одной фоновой сверки: входящие приходят потоком событий, сверка — только страховка. */
const SWEEP_BUDGET_MS = 6000;
const watchedBackends = new WeakSet<TgBackend>();
const inboxWaiters = new Set<() => void>();
let watchTimer: ReturnType<typeof setInterval> | null = null;
let watchSyncing = false;
let botTimer: ReturnType<typeof setInterval> | null = null;
let botPolling = false;

function watchEnabled(cfg: TgCfg): boolean {
  return cfg.notify !== false || cfg.autoReply !== false;
}

function wakeInbox(): void {
  for (const fn of [...inboxWaiters]) {
    try {
      fn();
    } catch {
      /* слушатель уже закрыт */
    }
  }
  inboxWaiters.clear();
}

/** Положить входящее сообщение в очередь для приложения (с дедупликацией по чату и id). */
function pushIncoming(accountId: string, raw: TgIncomingRaw): void {
  if (!raw || raw.chatType === 'channel' || !raw.chatId) return;
  const cfg = loadConfig();
  if (!watchEnabled(cfg)) return;
  const acct = cfg.accounts[accountId];
  if (!acct) return;
  loadSeenIncoming();
  const dedupKey = accountId + ':' + raw.chatId + ':' + raw.messageId;
  if (seenIncoming.has(dedupKey)) return;
  seenIncoming.add(dedupKey);
  if (seenIncoming.size > 5000) {
    const first = seenIncoming.values().next().value;
    if (first !== undefined) seenIncoming.delete(first);
  }
  saveSeenIncomingSoon();
  const ev: TgIncomingEvent = {
    seq: ++inboxSeq,
    accountId,
    accountLabel: acct.label || accountId,
    ...(acct.me?.username ? { accountUsername: acct.me.username } : {}),
    ...raw,
    receivedAt: Date.now()
  };
  inbox.push(ev);
  while (inbox.length > INBOX_MAX) inbox.shift();
  wakeInbox();
}

/** Входящее сообщение боту (Bot API getUpdates) — в ту же очередь, что и сообщения аккаунта. */
function pushBotIncoming(bot: BotRef, m: BotIncomingMessage): void {
  const cfg = loadConfig();
  if (!watchEnabled(cfg)) return;
  loadSeenIncoming();
  const dedupKey = 'bot:' + bot.id + ':' + m.chatId + ':' + m.messageId;
  if (seenIncoming.has(dedupKey)) return;
  seenIncoming.add(dedupKey);
  if (seenIncoming.size > 5000) {
    const first = seenIncoming.values().next().value;
    if (first !== undefined) seenIncoming.delete(first);
  }
  saveSeenIncomingSoon();
  const ev: TgIncomingEvent = {
    seq: ++inboxSeq,
    accountId: 'bot:' + bot.id,
    accountLabel: '@' + (bot.username || bot.name || bot.id),
    chatId: m.chatId,
    chatTitle: m.chatType === 'group' ? m.chatTitle || m.from : m.from || m.chatId,
    chatType: m.chatType === 'group' ? 'group' : 'user',
    ...(m.username ? { chatUsername: m.username } : {}),
    messageId: m.messageId,
    from: m.from || 'собеседник',
    text: m.text,
    ...(m.media ? { media: m.media } : {}),
    date: m.date,
    receivedAt: Date.now(),
    botId: bot.id,
    botUsername: bot.username,
    botName: bot.name
  };
  inbox.push(ev);
  while (inbox.length > INBOX_MAX) inbox.shift();
  wakeInbox();
}

const claims = new Map<string, number>();
const CLAIM_TTL_MS = 5 * 60 * 1000;

/**
 * «Застолбить» входящее сообщение за одним окном приложения: при двух открытых
 * окнах (приложение в трее и браузер) автоответ отправит только первое.
 */
export function claimTelegramEvent(accountId: string, chatId: string, messageId: number): boolean {
  const now = Date.now();
  for (const [k, t] of claims) if (now - t > CLAIM_TTL_MS) claims.delete(k);
  if (!chatId || !Number(messageId)) return true;
  const key = String(accountId || '') + ':' + String(chatId) + ':' + String(messageId);
  const prev = claims.get(key);
  if (prev !== undefined && now - prev <= CLAIM_TTL_MS) return false;
  claims.set(key, now);
  if (claims.size > 1000) {
    const first = claims.keys().next().value;
    if (first !== undefined) claims.delete(first);
  }
  return true;
}

function attachWatch(accountId: string, be: TgBackend): void {
  if (watchedBackends.has(be)) return;
  watchedBackends.add(be);
  try {
    be.onIncoming((m) => pushIncoming(accountId, m));
  } catch {
    /* бэкенд без наблюдения — не критично */
  }
}

/**
 * Сверка непрочитанных чатов через Telegram: события NewMessage могли не дойти
 * (обрыв, перезапуск, пропущенный апдейт). Непрочитанные входящие сообщения
 * попадают в очередь как обычные события — с дедупликацией по чату и id.
 */
async function sweepInbox(minIntervalMs = 0): Promise<number> {
  // Одна сверка за раз: если она уже идёт, ждём её же — параллельные проходы
  // заваливают Telegram запросами, и события начинают приходить с задержкой.
  if (sweepPromise) return sweepPromise;
  const now = Date.now();
  if (minIntervalMs > 0 && now - lastSweepAt < minIntervalMs) return 0;
  const cfg = loadConfig();
  if (!watchEnabled(cfg)) return 0;
  const list = Object.values(cfg.accounts).filter((a) => authorized(a));
  if (!list.length) return 0;
  lastSweepAt = now;
  sweepDeadline = now + SWEEP_BUDGET_MS;
  sweepPromise = sweepInboxRun().finally(() => {
    sweepPromise = null;
  });
  return sweepPromise;
}

/** Сама сверка: ограничена по времени, остаток чатов доберут следующие проходы. */
async function sweepInboxRun(): Promise<number> {
  const cfg = loadConfig();
  if (!watchEnabled(cfg)) return 0;
  loadSeenIncoming();
  const list = Object.values(cfg.accounts).filter((a) => authorized(a));
  if (!list.length) return 0;
  let added = 0;
  const selfSeenUpdates: Record<string, number> = {};
  /** Расшифровать голосовое при сверке (если ещё не расшифровано). */
  const transcribeSweep = async (be: TgBackend, chatId: string, m: TgMessage): Promise<{ text: string; transcribed: boolean }> => {
    let text = String(m.text ?? '');
    let transcribed = false;
    if (!text && m.media === 'voice' && typeof be.transcribeVoice === 'function') {
      try {
        const t = await be.transcribeVoice(chatId, m.id);
        if (t) {
          text = t;
          transcribed = true;
        }
      } catch {
        /* не удалось расшифровать — придёт как [голосовое] */
      }
    }
    return { text, transcribed };
  };
  const mentionRe = (username: string): RegExp | null => {
    if (!username) return null;
    const u = username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp('@' + u + '(?![A-Za-z0-9_])', 'i');
  };
  for (const acct of list) {
    if (Date.now() > sweepDeadline) break;
    try {
      const be = await ensureConnected(acct);
      const res = await be.listChats({ filter: 'unread', limit: 30 });
      const unameRe = mentionRe(String(acct.me?.username ?? ''));
      for (const chat of res.chats ?? []) {
        if (Date.now() > sweepDeadline) break;
        if (!chat || !chat.id || !chat.unread) continue;
        if (chat.type === 'channel') continue;
        try {
          // Читаем все непрочитанные (в пределах разумного), а не только последние 10:
          // иначе старые сообщения из длинной пачки терялись навсегда.
          const limit = Math.min(80, Math.max(1, chat.unread || 3));
          const r = await be.readMessages(String(chat.id), { limit });
          const msgs = (r.messages ?? []).slice();
          const byId = new Map<number, TgMessage>();
          for (const m of msgs) if (m && m.id) byId.set(Number(m.id), m);
          for (const m of msgs) {
            if (!m || m.out || !m.id) continue;
            const key = acct.id + ':' + String(chat.id) + ':' + String(m.id);
            // Уже видели — не тратим время на повторную расшифровку.
            if (seenIncoming.has(key)) continue;
            const before = inboxSeq;
            const { text, transcribed } = await transcribeSweep(be, String(chat.id), m);
            let mentionsMe = false;
            let replyToMe = false;
            if ((chat.type || 'user') === 'group') {
              if (unameRe && unameRe.test(String(m.text ?? ''))) mentionsMe = true;
              if (!mentionsMe && m.replyTo) {
                const target = byId.get(Number(m.replyTo));
                if (target && target.out) replyToMe = true;
              }
            }
            pushIncoming(acct.id, {
              chatId: String(chat.id),
              chatTitle: chat.title || m.from || String(chat.id),
              chatType: chat.type || 'user',
              ...(chat.username ? { chatUsername: chat.username } : {}),
              messageId: m.id,
              from: m.from || 'собеседник',
              text,
              ...(m.media ? { media: m.media } : {}),
              ...(transcribed ? { transcribed: true } : {}),
              ...(mentionsMe ? { mentionsMe: true } : {}),
              ...(replyToMe ? { replyToMe: true } : {}),
              date: Number(m.date) || 0
            });
            if (inboxSeq > before) added++;
          }
        } catch {
          /* один чат не должен ломать сверку остальных */
        }
      }
      // «Избранное»: сообщения владельца не попадают в непрочитанные, поэтому догружаем
      // их отдельно — чтобы написанное в «Избранное» не терялось (например, после перезапуска).
      const selfId = String(acct.me?.id ?? '');
      if (selfId && typeof be.wasSentByAgent === 'function') {
        try {
          const r = await be.readMessages(selfId, { limit: 12 });
          const own = (r.messages ?? [])
            .filter((m) => m && m.out && m.id && !be.wasSentByAgent!(selfId, Number(m.id)))
            .sort((a, b) => Number(a.id) - Number(b.id));
          const maxId = own.reduce((mx, m) => Math.max(mx, Number(m.id)), 0);
          const prev = Number(acct.selfSeenId ?? 0);
          if (!prev) {
            // Первый запуск: запоминаем текущую границу без рассылки старой переписки.
            if (maxId) selfSeenUpdates[acct.id] = maxId;
          } else if (maxId > prev) {
            for (const m of own) {
              if (Number(m.id) <= prev) continue;
              const key = acct.id + ':' + selfId + ':' + String(m.id);
              if (seenIncoming.has(key)) continue;
              const before = inboxSeq;
              const { text, transcribed } = await transcribeSweep(be, selfId, m);
              pushIncoming(acct.id, {
                chatId: selfId,
                chatTitle: 'Избранное',
                chatType: 'user',
                messageId: Number(m.id),
                from: 'Вы',
                text,
                ...(m.media ? { media: m.media } : {}),
                ...(transcribed ? { transcribed: true } : {}),
                out: true,
                self: true,
                date: Number(m.date) || 0
              });
              if (inboxSeq > before) added++;
            }
            if (maxId > prev) selfSeenUpdates[acct.id] = maxId;
          }
        } catch {
          /* «Избранное» недоступно — не критично */
        }
      }
    } catch {
      /* нет связи с аккаунтом — попробуем в следующий раз */
    }
  }
  // Границу «Избранного» сохраняем в свежую копию конфига, чтобы не затереть
  // изменения настроек, сделанные во время долгой сверки.
  if (Object.keys(selfSeenUpdates).length) {
    const fresh = loadConfig();
    let changed = false;
    for (const id of Object.keys(selfSeenUpdates)) {
      const a = fresh.accounts[id];
      if (a && (!a.selfSeenId || selfSeenUpdates[id] > a.selfSeenId)) {
        a.selfSeenId = selfSeenUpdates[id];
        changed = true;
      }
    }
    if (changed) saveConfig(fresh);
  }
  return added;
}

/**
 * Подключить наблюдателей за входящими для всех авторизованных аккаунтов.
 * Повторяется по таймеру: после перезапуска сервера, нового входа или обрыва связи
 * соединение восстанавливается, и на него снова вешается обработчик сообщений.
 */
async function syncWatch(): Promise<void> {
  if (watchSyncing) return;
  watchSyncing = true;
  try {
    const cfg = loadConfig();
    if (!watchEnabled(cfg)) return;
    for (const acct of Object.values(cfg.accounts)) {
      if (!authorized(acct)) continue;
      try {
        const be = await ensureConnected(acct);
        attachWatch(acct.id, be);
      } catch {
        /* нет связи с Telegram — попробуем на следующем тике */
      }
    }
  } finally {
    watchSyncing = false;
  }
  // Иногда сверяем непрочитанные чаты (в фоне): пропущенные события всё равно дойдут.
  void sweepInbox(20000).catch(() => 0);
}

/** Опросить ботов: их сообщения попадают в ту же очередь входящих. */
async function pollBots(): Promise<void> {
  if (botPolling) return;
  botPolling = true;
  try {
    if (!watchEnabled(loadConfig())) return;
    await pollAllBots((bot, m) => pushBotIncoming(bot, m));
  } catch {
    /* опрос ботов не должен ронять наблюдение */
  } finally {
    botPolling = false;
  }
}

/** Опросить ботов прямо сейчас (тесты и ручная сверка). */
export async function pollTelegramBotsNow(): Promise<number> {
  await pollBots();
  return inboxSeq;
}

/** Запустить фоновое наблюдение за входящими (вызывается при старте сервера). */
export function startTelegramWatch(): void {
  if (watchTimer) return;
  void syncWatch();
  watchTimer = setInterval(() => void syncWatch(), 8000);
  try {
    watchTimer.unref?.();
  } catch {
    /* не Node-таймер */
  }
  void pollBots();
  botTimer = setInterval(() => void pollBots(), 3000);
  try {
    botTimer.unref?.();
  } catch {
    /* не Node-таймер */
  }
}

export interface TgInboxPoll {
  ok: true;
  events: TgIncomingEvent[];
  cursor: number;
  notify: boolean;
  autoReply: boolean;
  watching: boolean;
}

/**
 * Отдать новые входящие сообщения после cursor. Если after не задан — только
 * запомнить текущую позицию (старые сообщения не прилетают при первом запуске).
 * wait — сколько миллисекунд держать long-poll в ожидании нового сообщения.
 */
export async function pollTelegramInbox(afterRaw?: unknown, waitRaw?: unknown): Promise<TgInboxPoll> {
  const waitMs = Math.min(25000, Math.max(0, Number(waitRaw) || 0));
  const afterNum = afterRaw === undefined || afterRaw === null || afterRaw === '' ? NaN : Number(afterRaw);
  const hasAfter = Number.isFinite(afterNum);
  if (hasAfter) {
    // Сверку непрочитанных запускаем ЗА КАДРОМ и не ждём её: иначе каждый long-poll
    // сначала стоял на запросах к Telegram, и входящее приходило с задержкой. Новые
    // сообщения будят ожидание сразу через pushIncoming, а сверка (если что-то
    // пропущено) тоже разбудит его, как только найдёт сообщение.
    void sweepInbox(6000).catch(() => 0);
  } else {
    // Первый опрос окна (курса ещё нет): даём сверке закончиться и только потом
    // запоминаем границу очереди — старые непрочитанные не прилетят как новые.
    try {
      await sweepInbox(6000);
    } catch {
      /* */
    }
  }
  // Сервер мог перезапуститься (нумерация началась заново) — тогда отдаём то, что есть.
  let baseline = !hasAfter ? inboxSeq : afterNum > inboxSeq ? 0 : afterNum;
  const snapshot = () => inbox.filter((e) => e.seq > baseline).slice(0, 50);
  let events = snapshot();
  if (!events.length && waitMs > 0) {
    await new Promise<void>((resolveWait) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(t);
        inboxWaiters.delete(finish);
        resolveWait();
      };
      const t = setTimeout(finish, waitMs);
      try {
        t.unref?.();
      } catch {
        /* не Node-таймер */
      }
      inboxWaiters.add(finish);
    });
    events = snapshot();
  }
  const cfg = loadConfig();
  return {
    ok: true,
    events,
    cursor: events.length ? events[events.length - 1].seq : baseline,
    notify: cfg.notify !== false,
    autoReply: cfg.autoReply !== false,
    watching: watchTimer !== null
  };
}

/** Настройки уведомлений и автоответа агента. */
export function setTelegramWatch(patch: { notify?: unknown; autoReply?: unknown }): TelegramStatus {
  const cfg = loadConfig();
  if (patch.notify !== undefined) {
    const off = patch.notify === false || patch.notify === 'false' || patch.notify === 0 || patch.notify === '0';
    if (off) cfg.notify = false;
    else delete cfg.notify;
  }
  if (patch.autoReply !== undefined) {
    const on = patch.autoReply === true || patch.autoReply === 'true' || patch.autoReply === 1 || patch.autoReply === '1';
    if (on) delete cfg.autoReply;
    else cfg.autoReply = false;
  }
  saveConfig(cfg);
  void syncWatch();
  return telegramStatus();
}

/* ---------------- статус ---------------- */

export interface TgAccountView {
  id: string;
  label: string;
  isDefault: boolean;
  configured: boolean;
  hasSession: boolean;
  connected: boolean;
  apiId: string;
  apiHashHint: string;
  phone: string;
  me: TgMe | null;
  connectedAt?: number;
}

export interface TelegramStatus {
  ok: true;
  configured: boolean;
  hasSession: boolean;
  connected: boolean;
  apiId: string;
  apiHashHint: string;
  phone: string;
  me: TgMe | null;
  defaultId: string;
  accounts: TgAccountView[];
  /** Уведомления о входящих (по умолчанию true). */
  notify: boolean;
  /** Агент сам отвечает на личные входящие (по умолчанию true). */
  autoReply: boolean;
  /** Вход возможен без своих api_id/api_hash — приложение уже встроено. */
  builtinApp: boolean;
  /** Встроенный api_id (не секрет: он и так в сборке приложения). */
  builtinApiId: string;
}

function maskMe(me: TgMe | undefined): TgMe | null {
  if (!me || !me.id) return null;
  return { ...me, phone: me.phone ? maskPhone(me.phone) : '' };
}

function accountView(cfg: TgCfg, a: TgAccount): TgAccountView {
  const e = pool.get(a.id);
  return {
    id: a.id,
    label: a.label ?? '',
    isDefault: cfg.defaultId === a.id,
    configured: authorized(a),
    hasSession: !!a.session,
    connected: !!e && e.be.isConnected(),
    apiId: a.apiId ? String(a.apiId) : '',
    apiHashHint: maskKey(String(a.apiHash ?? '')),
    phone: maskPhone(String(a.phone ?? '')),
    me: maskMe(a.me),
    ...(a.connectedAt ? { connectedAt: a.connectedAt } : {})
  };
}

export function telegramStatus(): TelegramStatus {
  const cfg = loadConfig();
  const accounts = Object.values(cfg.accounts).map((a) => accountView(cfg, a));
  const main = (cfg.defaultId && cfg.accounts[cfg.defaultId]) || Object.values(cfg.accounts)[0];
  return {
    ok: true,
    configured: authorized(main),
    hasSession: !!main?.session,
    connected: !!main && !!pool.get(main.id)?.be.isConnected(),
    apiId: main?.apiId ? String(main.apiId) : '',
    apiHashHint: maskKey(String(main?.apiHash ?? '')),
    phone: maskPhone(String(main?.phone ?? '')),
    me: maskMe(main?.me),
    defaultId: cfg.defaultId,
    accounts,
    notify: cfg.notify !== false,
    autoReply: cfg.autoReply !== false,
    builtinApp: true,
    builtinApiId: String(DEFAULT_TG_API_ID)
  };
}

/* ---------------- вход ---------------- */

interface PendingEntry extends TgLoginPending {
  accountId: string;
  label?: string;
}

const pendings = new Map<string, PendingEntry>();

function cleanPending(): void {
  const now = Date.now();
  for (const [k, p] of pendings) {
    if (now - p.at > PENDING_TTL) pendings.delete(k);
  }
  while (pendings.size > PENDING_MAX) {
    const first = pendings.keys().next().value;
    if (first === undefined) break;
    pendings.delete(first);
  }
}

/** Взять pending: по аккаунту, либо единственный/последний. */
function pickPending(accountRef: unknown): PendingEntry | null {
  cleanPending();
  const ref = str(accountRef);
  if (ref) {
    const p = pendings.get(ref);
    if (p) return p;
    const cfg = loadConfig();
    const a = findAccount(cfg, ref);
    if (a) {
      const p2 = pendings.get(a.id);
      if (p2) return p2;
    }
  }
  let last: PendingEntry | null = null;
  for (const p of pendings.values()) if (!last || p.at > last.at) last = p;
  return last;
}

export async function loginStart(
  apiIdRaw: unknown,
  apiHashRaw: unknown,
  phoneRaw: unknown,
  labelRaw?: unknown,
  accountRef?: unknown
): Promise<{ ok: boolean; accountId?: string; phoneCodeHash?: string; phone?: string; viaApp?: boolean; error?: string }> {
  // Свои api_id/api_hash необязательны: без них вход идёт через встроенное
  // приложение Project Tor (только номер и код).
  const apiId = validApiId(apiIdRaw) || DEFAULT_TG_API_ID;
  const apiHash = validApiHash(apiHashRaw) || DEFAULT_TG_API_HASH;
  const phone = normPhone(phoneRaw);
  if (!validPhone(phone)) return { ok: false, error: 'Номер телефона — с кодом страны, например +375291112233' };
  const cfg = loadConfig();
  let acct = accountRef ? findAccount(cfg, accountRef) : null;
  if (!acct) acct = Object.values(cfg.accounts).find((a) => a.phone === phone) ?? null;
  const accountId = acct ? acct.id : newAccountId(cfg);
  // Бэкенд входа живёт в пуле: состояние ожидания кода (phoneCodeHash) привязано
  // к экземпляру, поэтому loginCode/loginPassword должны взять тот же самый.
  let loginEntry = pool.get(accountId);
  if (!loginEntry) {
    loginEntry = { be: await newBackend(), connKey: '' };
    pool.set(accountId, loginEntry);
  }
  const be = loginEntry.be;
  try {
    await be.cancelPending();
    const r = await be.sendCode(apiId, apiHash, phone);
    const label = str(labelRaw).slice(0, 40);
    pendings.set(accountId, {
      apiId,
      apiHash,
      phone,
      phoneCodeHash: r.phoneCodeHash,
      viaApp: r.viaApp,
      at: Date.now(),
      accountId,
      ...(label ? { label } : {})
    });
    return { ok: true, accountId, phoneCodeHash: r.phoneCodeHash, phone: maskPhone(phone), viaApp: r.viaApp };
  } catch (e) {
    return { ok: false, error: tgErrorText(e) };
  }
}

function saveLogin(p: PendingEntry, auth: TgAuthResult, cfg: TgCfg): TgAccount {
  const prev = cfg.accounts[p.accountId] ?? { id: p.accountId };
  const acct: TgAccount = {
    ...prev,
    id: p.accountId,
    apiId: p.apiId,
    apiHash: p.apiHash,
    phone: p.phone,
    session: auth.session,
    me: auth.me,
    connectedAt: Date.now(),
    ...(p.label ? { label: p.label } : prev.label ? { label: prev.label } : {})
  };
  cfg.accounts[acct.id] = acct;
  if (!cfg.defaultId || !cfg.accounts[cfg.defaultId]) cfg.defaultId = acct.id;
  saveConfig(cfg);
  const e = pool.get(acct.id);
  if (e) e.connKey = '';
  // Вход завершён — сразу подключаем наблюдение за входящими сообщениями.
  void syncWatch();
  return acct;
}

export async function loginCode(
  codeRaw: unknown,
  accountRef?: unknown
): Promise<{ ok: boolean; accountId?: string; needPassword?: boolean; error?: string }> {
  const p = pickPending(accountRef);
  if (!p) return { ok: false, error: 'Сначала запроси код: «Получить код» (или код уже устарел)' };
  const code = String(codeRaw ?? '').replace(/[\s\-]/g, '');
  if (!/^\d{4,8}$/.test(code)) return { ok: false, error: 'Код из Telegram — от 4 до 8 цифр' };
  let cEntry = pool.get(p.accountId);
  if (!cEntry) {
    cEntry = { be: await newBackend(), connKey: '' };
    pool.set(p.accountId, cEntry);
  }
  const be = cEntry.be;
  try {
    const r = await be.signInCode(p, code);
    if (!r.ok) return { ok: false, needPassword: true, accountId: p.accountId, error: 'Включён облачный пароль — введи пароль Telegram' };
    pendings.delete(p.accountId);
    const cfg = loadConfig();
    saveLogin(p, r.auth, cfg);
    return { ok: true, accountId: p.accountId };
  } catch (e) {
    return { ok: false, accountId: p.accountId, error: tgErrorText(e) };
  }
}

export async function loginPassword(
  pwdRaw: unknown,
  accountRef?: unknown
): Promise<{ ok: boolean; accountId?: string; error?: string }> {
  const p = pickPending(accountRef);
  if (!p) return { ok: false, error: 'Код устарел — запроси новый и войди снова' };
  const password = String(pwdRaw ?? '');
  if (!password) return { ok: false, error: 'Введи облачный пароль Telegram' };
  let pEntry = pool.get(p.accountId);
  if (!pEntry) {
    pEntry = { be: await newBackend(), connKey: '' };
    pool.set(p.accountId, pEntry);
  }
  const be = pEntry.be;
  try {
    const auth = await be.signInPassword(p, password);
    pendings.delete(p.accountId);
    const cfg = loadConfig();
    saveLogin(p, auth, cfg);
    return { ok: true, accountId: p.accountId };
  } catch (e) {
    return { ok: false, accountId: p.accountId, error: tgErrorText(e) };
  }
}

export async function loginCancel(accountRef?: unknown): Promise<{ ok: true }> {
  if (str(accountRef)) {
    const p = pickPending(accountRef);
    if (p) pendings.delete(p.accountId);
  } else {
    pendings.clear();
  }
  return { ok: true };
}

/* ---------------- вход по QR (как OAuth-кнопка в Telegram) ---------------- */

export interface TelegramQrState {
  state: 'idle' | 'starting' | 'waiting' | 'password' | 'error' | 'done';
  url: string;
  expiresAt: number;
  hint: string;
  error: string;
  accountId: string;
  at: number;
}

let qrState: TelegramQrState = { state: 'idle', url: '', expiresAt: 0, hint: '', error: '', accountId: '', at: 0 };
let qrPasswordWaiter: { resolve: (p: string) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> } | null =
  null;
let qrCancelled = false;
let qrRun = 0;

function qrSet(patch: Partial<TelegramQrState>): void {
  qrState = { ...qrState, ...patch, at: Date.now() };
}

function qrResolvePassword(password: string): void {
  const w = qrPasswordWaiter;
  qrPasswordWaiter = null;
  if (w) {
    clearTimeout(w.timer);
    w.resolve(password);
  }
}

function qrRejectPassword(message: string): void {
  const w = qrPasswordWaiter;
  qrPasswordWaiter = null;
  if (w) {
    clearTimeout(w.timer);
    w.reject(new Error(message));
  }
}

export async function loginQrCancel(): Promise<{ ok: true }> {
  const oldId = qrState.accountId;
  qrCancelled = true;
  qrRun += 1;
  qrRejectPassword('AUTH_USER_CANCEL');
  qrSet({ state: 'idle', url: '', expiresAt: 0, hint: '', error: '' });
  try {
    const e = oldId ? pool.get(oldId) : null;
    if (e) await e.be.cancelPending();
  } catch {
    /* уже отключён */
  }
  return { ok: true };
}

export async function loginQrStart(
  apiIdRaw: unknown,
  apiHashRaw: unknown,
  labelRaw?: unknown,
  accountRef?: unknown
): Promise<{ ok: boolean; error?: string; accountId?: string; state?: string }> {
  const apiId = validApiId(apiIdRaw) || DEFAULT_TG_API_ID;
  const apiHash = validApiHash(apiHashRaw) || DEFAULT_TG_API_HASH;
  const cfg = loadConfig();
  const acct = accountRef ? findAccount(cfg, accountRef) : null;
  const accountId = acct ? acct.id : newAccountId(cfg);
  const label = str(labelRaw).slice(0, 40);
  await loginQrCancel().catch(() => undefined);
  qrCancelled = false;
  const gen = ++qrRun;
  qrSet({ state: 'starting', url: '', expiresAt: 0, hint: '', error: '', accountId });
  let entry = pool.get(accountId);
  if (!entry) {
    entry = { be: await newBackend(), connKey: '' };
    pool.set(accountId, entry);
  }
  const be = entry.be;
  if (!be.qrLogin) return { ok: false, error: 'QR-вход недоступен в этом режиме', accountId };
  const run = gen;
  void (async () => {
    try {
      const auth = await be.qrLogin!(apiId, apiHash, {
        onQr(url, expiresAt) {
          if (qrCancelled || run !== qrRun) return;
          qrSet({ state: 'waiting', url, expiresAt, error: '' });
        },
        onPasswordHint(hint) {
          if (!qrCancelled && run === qrRun) qrSet({ state: 'password', hint: hint || qrState.hint });
        },
        async onPassword(hint) {
          if (qrCancelled || run !== qrRun) throw new Error('AUTH_USER_CANCEL');
          qrSet({ state: 'password', hint: hint || qrState.hint });
          return await new Promise<string>((resolve, reject) => {
            const timer = setTimeout(() => {
              qrPasswordWaiter = null;
              reject(new Error('Время на ввод пароля истекло'));
            }, 3 * 60 * 1000);
            qrPasswordWaiter = { resolve, reject, timer };
          });
        },
        onPasswordError(message) {
          if (!qrCancelled && run === qrRun) qrSet({ state: 'password', error: message });
        },
        isCancelled() {
          return qrCancelled || run !== qrRun;
        }
      });
      if (qrCancelled || run !== qrRun) return;
      const pending: PendingEntry = {
        apiId,
        apiHash,
        phone: auth.me.phone || '',
        phoneCodeHash: '',
        at: Date.now(),
        accountId,
        ...(label ? { label } : {})
      };
      saveLogin(pending, auth, loadConfig());
      pendings.delete(accountId);
      qrSet({ state: 'done', url: '', expiresAt: 0, error: '' });
    } catch (e) {
      if (qrCancelled || run !== qrRun) return;
      if (qrState.state === 'done') return;
      qrSet({ state: 'error', error: tgErrorText(e) });
    }
  })();
  return { ok: true, accountId, state: qrState.state };
}

export function loginQrStatus(): TelegramQrState & { status?: TelegramStatus } {
  return { ...qrState, ...(qrState.state === 'done' ? { status: telegramStatus() } : {}) };
}

export function loginQrPassword(pwdRaw: unknown): { ok: boolean; error?: string; state?: string } {
  const password = String(pwdRaw ?? '');
  if (!password) return { ok: false, error: 'Введи облачный пароль Telegram' };
  if (qrState.state !== 'password' || !qrPasswordWaiter) return { ok: false, error: 'Сейчас пароль не запрашивается' };
  qrSet({ error: '' });
  qrResolvePassword(password);
  return { ok: true, state: qrState.state };
}

export async function testTelegram(
  accountRef?: unknown
): Promise<{ ok: boolean; accountId?: string; summary?: string; error?: string }> {
  const cfg = loadConfig();
  const acct = findAccount(cfg, accountRef);
  if (!acct) return { ok: false, error: 'Телеграм не подключён: войди в аккаунт в Интеграции → Телеграм' };
  if (!authorized(acct)) {
    const name = acct.label || acct.id;
    return { ok: false, error: 'Аккаунт «' + name + '» не подключён: войди в него в Интеграции → Телеграм' };
  }
  try {
    const be = await ensureConnected(acct);
    const me = await be.me();
    acct.me = me;
    acct.connectedAt = Date.now();
    saveConfig(cfg);
    const name = [me.firstName, me.lastName].filter(Boolean).join(' ');
    const who = me.username ? '@' + me.username : name || me.id;
    const label = acct.label || acct.id;
    return {
      ok: true,
      accountId: acct.id,
      summary: 'Telegram на связи (' + label + '): ' + (name ? name + ' (' + who + ')' : who) + (me.phone ? ' · ' + maskPhone(me.phone) : '')
    };
  } catch (e) {
    return { ok: false, accountId: acct.id, error: tgErrorText(e) };
  }
}

/** Задать подпись аккаунту. */
export function renameAccount(accountRef: unknown, labelRaw: unknown): TelegramStatus | { ok: false; error: string } {
  const cfg = loadConfig();
  const acct = findAccount(cfg, accountRef);
  if (!acct) return { ok: false, error: 'Аккаунт не найден' };
  const label = str(labelRaw).slice(0, 40);
  if (label) acct.label = label;
  else delete acct.label;
  saveConfig(cfg);
  return telegramStatus();
}

/** Сделать аккаунт основным. */
export function setDefaultAccount(accountRef: unknown): TelegramStatus | { ok: false; error: string } {
  const cfg = loadConfig();
  const acct = findAccount(cfg, accountRef);
  if (!acct) return { ok: false, error: 'Аккаунт не найден' };
  cfg.defaultId = acct.id;
  saveConfig(cfg);
  return telegramStatus();
}

/** Выйти из аккаунта (сессия и запись удаляются). Без account — все аккаунты. */
export async function resetTelegram(accountRef?: unknown): Promise<TelegramStatus | { ok: false; error: string }> {
  const ref = str(accountRef);
  if (ref) {
    const cfg = loadConfig();
    const acct = findAccount(cfg, ref);
    if (!acct) return { ok: false, error: 'Аккаунт не найден' };
    const e = pool.get(acct.id);
    if (e) {
      try {
        await e.be.disconnect();
      } catch {
        /* ignore */
      }
      pool.delete(acct.id);
    }
    delete cfg.accounts[acct.id];
    const ids = Object.keys(cfg.accounts);
    if (!ids.length) {
      try {
        if (existsSync(configFile())) rmSync(configFile(), { force: true });
      } catch {
        /* ignore */
      }
    } else {
      if (!cfg.accounts[cfg.defaultId]) cfg.defaultId = ids[0];
      saveConfig(cfg);
    }
    void syncWatch();
    return telegramStatus();
  }
  pendings.clear();
  const entries = [...pool.values()];
  pool.clear();
  for (const e of entries) {
    try {
      await e.be.disconnect();
    } catch {
      /* ignore */
    }
  }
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
    list_accounts: 'accounts', account_list: 'accounts', аккаунты: 'accounts',
    list_chats: 'chats', dialogs: 'chats', chats_list: 'chats', list_dialogs: 'chats', chat_list: 'chats', list: 'chats', диалоги: 'chats',
    chat: 'chat_info', info_chat: 'chat_info', chat_get: 'chat_info', get_chat: 'chat_info',
    participants: 'members', members_list: 'members', list_members: 'members', участники: 'members',
    messages: 'read', read_messages: 'read', get_messages: 'read', history: 'read', read_chat: 'read',
    find: 'search', search_messages: 'search', find_messages: 'search', поиск: 'search',
    send_message: 'send', write: 'send', message: 'send', write_message: 'send', reply: 'send', напиши: 'send',
    send_photo: 'send_photo', photo: 'send_photo', sendpicture: 'send_photo', photo_message: 'send_photo', send_picture: 'send_photo', отправь_фото: 'send_photo', фото: 'send_photo',
    send_file: 'send_file', send_document: 'send_file', document: 'send_file', send_doc: 'send_file', file_message: 'send_file', отправь_файл: 'send_file',
    send_media: 'send_media', media_message: 'send_media', attach: 'send_media',
    send_voice: 'send_voice', voice: 'send_voice', voice_message: 'send_voice', send_voice_message: 'send_voice', голосовое: 'send_voice', озвучь: 'send_voice',
    call: 'call', call_start: 'call', phone_call: 'call', позвони: 'call', звонок: 'call',
    call_answer: 'call_answer', answer_call: 'call_answer', ответь_на_звонок: 'call_answer',
    call_hangup: 'call_hangup', hangup: 'call_hangup', drop_call: 'call_hangup', положить_трубку: 'call_hangup',
    call_say: 'call_say', say_call: 'call_say', скажи_в_звонок: 'call_say',
    call_status: 'call_status', call_info: 'call_status', статус_звонка: 'call_status',
    forward: 'forward', forward_messages: 'forward', переслать: 'forward',
    delete: 'delete', delete_messages: 'delete', remove: 'delete', удалить: 'delete',
    read_mark: 'mark_read', mark_as_read: 'mark_read', seen: 'mark_read', mark: 'mark_read',
    download: 'download', download_media: 'download', media: 'download', file: 'download', скачать: 'download',
    inbox: 'inbox', incoming: 'inbox', unread_messages: 'inbox', новые: 'inbox', входящие: 'inbox',
    bots: 'bots', bot_list: 'bots', list_bots: 'bots', боты: 'bots', мои_боты: 'bots',
    bot_add: 'bot_add', add_bot: 'bot_add', bot_connect: 'bot_add', connect_bot: 'bot_add', подключить_бота: 'bot_add',
    bot_create: 'bot_create', create_bot: 'bot_create', new_bot: 'bot_create', bot_new: 'bot_create', создай_бота: 'bot_create',
    bot_remove: 'bot_remove', remove_bot: 'bot_remove', bot_delete: 'bot_remove', delete_bot: 'bot_remove', удалить_бота: 'bot_remove',
    bot_info: 'bot_info', bot_get: 'bot_info', get_bot: 'bot_info', bot_status: 'bot_info',
    bot_set: 'bot_set', bot_update: 'bot_set', update_bot: 'bot_set',
    bot_commands: 'bot_commands', bot_set_commands: 'bot_commands', set_commands: 'bot_commands', bot_get_commands: 'bot_commands',
    bot_webhook: 'bot_webhook', bot_set_webhook: 'bot_webhook', set_webhook: 'bot_webhook', bot_get_webhook: 'bot_webhook',
    bot_send: 'bot_send', send_bot_message: 'bot_send', bot_message: 'bot_send',
    bot_updates: 'bot_updates', bot_get_updates: 'bot_updates', get_bot_updates: 'bot_updates',
    test_bot_incoming: 'test_bot_incoming', bot_test_incoming: 'test_bot_incoming'
  };
  return map[s] ?? s;
}

/** Разбить текст голосового на части не длиннее max (TTS читает до ~600 символов за раз). */
function splitVoiceText(text: string, max: number): string[] {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= max) return [clean];
  const parts: string[] = [];
  const sentences = clean.split(/(?<=[.!?…])\s+/);
  let cur = '';
  const push = () => {
    if (cur.trim()) parts.push(cur.trim());
    cur = '';
  };
  for (const s of sentences) {
    if (s.length > max) {
      push();
      for (let i = 0; i < s.length; i += max) parts.push(s.slice(i, i + max).trim());
      continue;
    }
    if ((cur + ' ' + s).trim().length > max) push();
    cur = (cur ? cur + ' ' : '') + s;
  }
  push();
  return parts.filter(Boolean).slice(0, 12);
}

/** Аккаунт из запроса: account / accountId / fromAccount. */
function requestedAccount(input: Record<string, unknown>): unknown {
  const raw = input.account ?? input.accountId ?? input.fromAccount ?? input.tgAccount;
  return typeof raw === 'object' && raw && (raw as any).id !== undefined ? (raw as any).id : raw;
}

function accountMissingError(cfg: TgCfg, ref: unknown): string {
  const names = Object.values(cfg.accounts).map((a) => '«' + (a.label || a.me?.username || a.id) + '» (' + a.id + ')');
  if (!names.length) return 'Телеграм не подключён: войди в аккаунт в Интеграции → Телеграм';
  return 'Аккаунт ' + String(ref) + ' не найден. Подключены: ' + names.join(', ');
}

export async function runTelegramAction(input: Record<string, unknown>): Promise<ActionOut> {
  const action = normalizeTelegramAction(String(input.action ?? ''));
  if (action === 'status') return { ok: true, status: telegramStatus() };
  if (action === 'accounts') {
    const st = telegramStatus();
    return {
      ok: true,
      defaultId: st.defaultId,
      accounts: st.accounts.map((a) => ({
        id: a.id,
        label: a.label,
        isDefault: a.isDefault,
        connected: a.connected,
        username: a.me?.username ?? '',
        name: [a.me?.firstName, a.me?.lastName].filter(Boolean).join(' '),
        phone: a.phone
      }))
    };
  }
  if (action === 'inbox') {
    // Сверяем непрочитанные чаты: если событие не дошло, inbox всё равно покажет входящие.
    try {
      await sweepInbox();
    } catch {
      /* */
    }
    const cfg0 = loadConfig();
    const limit = Math.min(50, Math.max(1, Number(input.limit) || 20));
    const sinceRaw = input.since ?? input.after;
    const since = sinceRaw !== undefined && sinceRaw !== null && sinceRaw !== '' ? Number(sinceRaw) : NaN;
    const list = Number.isFinite(since) ? inbox.filter((e) => e.seq > since) : inbox;
    return {
      ok: true,
      events: list.slice(-limit),
      cursor: inboxSeq,
      notify: cfg0.notify !== false,
      autoReply: cfg0.autoReply !== false
    };
  }
  if (action === 'test') return await testTelegram(requestedAccount(input));
  if (action === 'test_bot_incoming') {
    return simulateBotIncoming(input.bot, {
      chatId: input.chat ?? input.chatId ?? '1',
      chatType: input.chatType ?? 'private',
      chatTitle: input.chatTitle ?? input.title,
      from: input.from ?? 'Иван',
      username: input.username ?? 'owner',
      text: input.text ?? 'Привет, бот!',
      messageId: input.messageId ?? input.id,
      media: input.media
    });
  }
  if (!action) {
    return { ok: false, error: 'Укажи действие: status | accounts | inbox | chats | chat_info | members | read | search | send | send_voice | call | call_answer | call_hangup | call_say | call_status | send_photo | send_file | forward | delete | mark_read | download | bots | bot_create | bot_add | bot_info | bot_set | bot_commands | bot_webhook | bot_send | bot_updates | bot_remove | test_bot_incoming' };
  }
  // Действия с ботами (кроме создания через @BotFather) не требуют аккаунта Telegram.
  if (action !== 'bot_create') {
    const botRes = await runBotAction(action, input);
    if (botRes) return botRes;
  }

  const cfg = loadConfig();
  const ref = requestedAccount(input);
  const acct = findAccount(cfg, ref);
  if (!acct) {
    return { ok: false, error: str(ref) ? accountMissingError(cfg, ref) : 'Телеграм не подключён: войди в аккаунт в Интеграции → Телеграм' };
  }
  if (!authorized(acct)) {
    return { ok: false, error: 'Аккаунт «' + (acct.label || acct.id) + '» не подключён: войди в него в Интеграции → Телеграм' };
  }
  const tag = accountTag(acct);
  try {
    const be = await ensureConnected(acct);
    if (action === 'bot_create') {
      const name = str(input.name ?? input.botName ?? input.title);
      const username = str(input.username ?? input.botUsername).replace(/^@/, '');
      if (!name) return { ok: false, error: 'Укажи имя бота: name (видимое имя в Telegram)' };
      if (!username) return { ok: false, error: 'Укажи username бота: username (латиница, заканчивается на bot)' };
      if (!/^[A-Za-z][A-Za-z0-9_]{3,30}bot$/i.test(username)) {
        return { ok: false, error: 'Username бота: 5–32 символа, латиница/цифры/подчёркивание и обязательно заканчивается на «bot»' };
      }
      if (typeof be.createBot !== 'function') {
        return { ok: false, error: 'Создание ботов через @BotFather не поддерживается этим подключением' };
      }
      const created = await be.createBot({ name: String(name).trim().slice(0, 64), username });
      if (!created.ok || !created.token) {
        return { ok: false, error: created.error || 'Не удалось создать бота через @BotFather' };
      }
      const added = await addBotByToken(created.token);
      if (!added.ok) {
        return { ok: false, error: 'Бот создан, но не сохранился: ' + (added.error || 'неизвестная ошибка') };
      }
      return {
        ok: true,
        created: true,
        account: { id: acct.id, label: acct.label || acct.id, isDefault: cfg.defaultId === acct.id },
        bot: added.bot,
        ...(created.username ? { username: created.username } : {})
      };
    }
    if (action === 'call') {
      if (typeof be.callStart !== 'function') return { ok: false, error: 'Звонки не поддерживаются этим подключением Telegram' };
      const chat = String(input.chat ?? input.to ?? input.user ?? '').trim();
      if (!chat) return { ok: false, error: 'Укажи кому звонить: chat — имя, @username или id пользователя' };
      const r = await be.callStart({
        chat,
        goal: String(input.goal ?? input.task ?? input.purpose ?? input.text ?? '').trim(),
        greeting: String(input.greeting ?? '').trim(),
        ...(input.waitMs !== undefined ? { waitMs: Number(input.waitMs) } : {})
      });
      return { account: tag, ok: r.ok !== false, ...r };
    }
    if (action === 'call_answer') {
      if (typeof be.callAnswer !== 'function') return { ok: false, error: 'Звонки не поддерживаются этим подключением Telegram' };
      const r = await be.callAnswer({
        callId: String(input.callId ?? input.id ?? '').trim(),
        goal: String(input.goal ?? input.task ?? input.purpose ?? input.text ?? '').trim(),
        greeting: String(input.greeting ?? '').trim(),
        ...(input.waitMs !== undefined ? { waitMs: Number(input.waitMs) } : {})
      });
      return { account: tag, ok: r.ok !== false, ...r };
    }
    if (action === 'call_hangup') {
      if (typeof be.callHangup !== 'function') return { ok: false, error: 'Звонки не поддерживаются этим подключением Telegram' };
      const rh = await be.callHangup();
      if (rh && rh.call) return { account: tag, ok: rh.ok !== false, ...rh };
      // Активного звонка у выбранного аккаунта нет — проверяем другие подключённые аккаунты.
      for (const [aid, ent] of pool) {
        if (aid === acct.id) continue;
        const st = ent.be.callStatus?.();
        if (st && st.active) {
          const other = await ent.be.callHangup?.();
          const acc = cfg.accounts[aid];
          return { ...(other || {}), account: acc ? accountTag(acc) : { id: aid }, ok: other?.ok !== false };
        }
      }
      return { account: tag, ok: rh.ok !== false, ...rh };
    }
    if (action === 'call_say') {
      if (typeof be.callSay !== 'function') return { ok: false, error: 'Звонки не поддерживаются этим подключением Telegram' };
      const text = String(input.text ?? input.message ?? '').trim();
      if (!text) return { ok: false, error: 'Укажи что сказать: text' };
      let rs = await be.callSay(text);
      if (!rs || rs.ok === false) {
        for (const [aid, ent] of pool) {
          if (aid === acct.id) continue;
          const st = ent.be.callStatus?.();
          const act = st && st.active && typeof st.active === 'object' ? (st.active as Record<string, unknown>) : null;
          if (act && act.phase === 'connected') {
            const other = await ent.be.callSay?.(text);
            if (other && other.ok !== false) {
              const acc = cfg.accounts[aid];
              return { ...other, account: acc ? accountTag(acc) : { id: aid }, ok: true };
            }
          }
        }
      }
      return { account: tag, ok: rs.ok !== false, ...rs };
    }
    if (action === 'call_status') {
      if (typeof be.callStatus !== 'function') return { ok: false, error: 'Звонки не поддерживаются этим подключением Telegram' };
      const rc = be.callStatus();
      const out = { account: tag, ok: rc.ok !== false, ...rc } as Record<string, unknown>;
      if (!rc.active) {
        // Активный звонок может идти через другой аккаунт — показываем его.
        for (const [aid, ent] of pool) {
          if (aid === acct.id) continue;
          const st = ent.be.callStatus?.();
          if (st && st.active) {
            const acc = cfg.accounts[aid];
            out.active = st.active;
            out.account = acc ? accountTag(acc) : { id: aid };
            out.activeAccount = acc ? accountTag(acc) : { id: aid };
            const inc = Array.isArray((out.incoming as unknown[]) ?? []) ? (out.incoming as unknown[]) : [];
            out.incoming = [...inc, ...((st.incoming as unknown[]) ?? [])];
            break;
          }
        }
      }
      return { ...out, ok: rc.ok !== false };
    }
    if (action === 'test_incoming') {
      if (process.env.PANEL_TELEGRAM_FAKE !== '1') return { ok: false, error: 'Только для тестов' };
      attachWatch(acct.id, be);
      const chat = String(input.chat ?? '1');
      const raw: TgIncomingRaw = {
        chatId: chat,
        chatTitle: String(input.chatTitle ?? input.title ?? 'Анна'),
        chatType: String(input.chatType ?? 'user'),
        messageId: Number(input.messageId ?? input.id ?? (Date.now() % 1000000)),
        from: String(input.from ?? 'Анна'),
        text: String(input.text ?? 'Привет! Это тестовое входящее сообщение'),
        date: Math.floor(Date.now() / 1000),
        ...(input.media ? { media: String(input.media) } : {}),
        ...(input.out === true ? { out: true } : {}),
        ...(input.self === true ? { self: true } : {}),
        ...(input.mentionsMe === true ? { mentionsMe: true } : {}),
        ...(input.replyToMe === true ? { replyToMe: true } : {}),
        ...(input.transcribed === true ? { transcribed: true } : {})
      };
      if (typeof be.simulateIncoming === 'function') be.simulateIncoming(raw);
      else pushIncoming(acct.id, raw);
      return { ok: true, account: tag, chatId: chat, messageId: raw.messageId, queued: inbox.length };
    }
    if (action === 'chats') {
      const filterRaw = String(input.filter ?? 'all').trim().toLowerCase();
      const filter = filterRaw === 'unread' || filterRaw === 'archive' ? filterRaw : 'all';
      const limit = Math.min(100, Math.max(1, Number(input.limit) || 30));
      const r = await be.listChats({ query: String(input.query ?? input.chat ?? '').trim(), filter, limit });
      return { ok: true, account: tag, filter, chats: r.chats, total: r.total ?? r.chats.length };
    }
    if (action === 'chat_info') {
      const chat = String(input.chat ?? '').trim();
      if (!chat) return { ok: false, error: 'Укажи чат: chat — имя, @username, id или ссылка t.me/…' };
      const r = await be.chatInfo(chat);
      return { ok: true, account: tag, ...r };
    }
    if (action === 'members') {
      const chat = String(input.chat ?? '').trim();
      if (!chat) return { ok: false, error: 'Укажи чат: chat' };
      const limit = Math.min(100, Math.max(1, Number(input.limit) || 30));
      const r = await be.chatInfo(chat);
      const list = await be.members(chat, limit);
      return { ok: true, account: tag, chat: r.chat, members: list };
    }
    if (action === 'read') {
      const chat = String(input.chat ?? '').trim();
      if (!chat) return { ok: false, error: 'Укажи чат: chat' };
      const limit = Math.min(100, Math.max(1, Number(input.limit) || 20));
      const offsetId = Number(input.offsetId ?? input.before ?? 0) || undefined;
      const topic = Number(input.topic ?? 0) || undefined;
      const r = await be.readMessages(chat, { limit, offsetId, topic });
      return { ok: true, account: tag, chat: r.chat, messages: r.messages };
    }
    if (action === 'search') {
      const query = String(input.query ?? input.text ?? '').trim();
      if (!query) return { ok: false, error: 'Укажи что искать: query' };
      const limit = Math.min(100, Math.max(1, Number(input.limit) || 20));
      const chat = String(input.chat ?? '').trim() || undefined;
      const r = await be.searchMessages({ chat, query, limit });
      return { ok: true, account: tag, query, ...(r.chat ? { chat: r.chat } : {}), messages: r.messages };
    }
    if (action === 'send') {
      const chat = String(input.chat ?? input.to ?? '').trim();
      if (!chat) return { ok: false, error: 'Укажи чат: chat — имя, @username, id или ссылка t.me/…' };
      const text = String(input.text ?? input.message ?? input.content ?? '').trim();
      if (!text) return { ok: false, error: 'Укажи текст сообщения: text' };
      if (text.length > 4096) return { ok: false, error: 'Слишком длинное сообщение для Telegram (больше 4096 символов) — сократи или разбей на части' };
      const replyTo = Number(input.replyTo ?? input.reply_to ?? 0) || undefined;
      const r = await be.sendMessage({ chat, text, replyTo });
      return { ok: true, account: tag, chat: r.chat, message: r.message };
    }
    if (action === 'send_photo' || action === 'send_file' || action === 'send_media') {
      const chat = String(input.chat ?? input.to ?? '').trim();
      if (!chat) return { ok: false, error: 'Укажи чат: chat — имя, @username, id или ссылка t.me/…' };
      const fileRaw = String(input.path ?? input.file ?? input.photo ?? input.media ?? '').trim();
      if (!fileRaw) return { ok: false, error: 'Укажи путь к файлу на компьютере: path' };
      const filePath = resolve(fileRaw);
      if (!existsSync(filePath)) return { ok: false, error: 'Файл не найден: ' + filePath };
      let size = 0;
      try {
        const st = statSync(filePath);
        if (!st.isFile()) return { ok: false, error: 'Это не файл: ' + filePath };
        size = st.size;
      } catch {
        return { ok: false, error: 'Не удалось прочитать файл: ' + filePath };
      }
      if (!size) return { ok: false, error: 'Файл пустой: ' + filePath };
      if (size > 100 * 1024 * 1024) return { ok: false, error: 'Файл больше 100 МБ — Telegram-аккаунт не отправит его одним вложением' };
      const caption = String(input.caption ?? input.text ?? '').trim().slice(0, 1024);
      const replyTo = Number(input.replyTo ?? input.reply_to ?? 0) || undefined;
      const kind = action === 'send_photo' ? 'photo' : action === 'send_file' ? 'document' : 'auto';
      const r = await be.sendMedia({ chat, path: filePath, kind, ...(caption ? { caption } : {}), ...(replyTo ? { replyTo } : {}) });
      return { ok: true, account: tag, chat: r.chat, message: r.message, kind: r.kind, size };
    }
    if (action === 'send_voice') {
      const chat = String(input.chat ?? input.to ?? '').trim();
      if (!chat) return { ok: false, error: 'Укажи чат: chat — имя, @username, id или ссылка t.me/…' };
      const text = String(input.text ?? input.message ?? input.content ?? '').trim();
      if (!text) return { ok: false, error: 'Укажи текст для озвучки: text' };
      const replyTo = Number(input.replyTo ?? input.reply_to ?? 0) || undefined;
      const voice = String(input.voice ?? '').trim();
      const speed = Number(input.speed ?? 1) || 1;
      const chunks = splitVoiceText(text, 550);
      const sent: { id: number; durationSec: number }[] = [];
      let totalSec = 0;
      let usedVoice = '';
      let lastChat: TgDialog | undefined;
      for (let i = 0; i < chunks.length; i++) {
        const speech = await speakLocal({ text: chunks[i], voice, speed });
        usedVoice = speech.voice;
        const enc = encodeOggOpusFromWav(speech.audio);
        const r = await be.sendVoice({ chat, ogg: enc.ogg, durationSec: enc.durationSec, ...(i === 0 && replyTo ? { replyTo } : {}) });
        lastChat = r.chat;
        sent.push({ id: r.message.id, durationSec: enc.durationSec });
        totalSec += enc.durationSec;
      }
      return {
        ok: true,
        account: tag,
        chat: lastChat,
        messages: sent,
        parts: chunks.length,
        durationSec: Math.round(totalSec * 100) / 100,
        voice: usedVoice
      };
    }
    if (action === 'forward') {
      const from = String(input.from ?? '').trim();
      const to = String(input.to ?? input.chat ?? '').trim();
      if (!from || !to) return { ok: false, error: 'Укажи исходный чат (from) и куда переслать (to)' };
      const rawIds = Array.isArray(input.ids) ? input.ids : input.id !== undefined ? [input.id] : [];
      const ids = rawIds.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0).slice(0, 100);
      if (!ids.length) return { ok: false, error: 'Укажи id сообщений для пересылки: ids [1, 2]' };
      const r = await be.forwardMessages({ from, to, ids });
      return { ok: true, account: tag, chat: r.chat, ids: r.ids, from };
    }
    if (action === 'delete') {
      const chat = String(input.chat ?? '').trim();
      if (!chat) return { ok: false, error: 'Укажи чат: chat' };
      const rawIds = Array.isArray(input.ids) ? input.ids : input.id !== undefined ? [input.id] : [];
      const ids = rawIds.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0).slice(0, 100);
      if (!ids.length) return { ok: false, error: 'Укажи id сообщений для удаления: ids [1, 2]' };
      const r = await be.deleteMessages(chat, ids);
      return { ok: true, account: tag, chat: r.chat, deleted: r.deleted, ids };
    }
    if (action === 'mark_read') {
      const chat = String(input.chat ?? '').trim();
      if (!chat) return { ok: false, error: 'Укажи чат: chat' };
      const maxId = Number(input.maxId ?? input.id ?? 0) || undefined;
      const r = await be.markRead(chat, maxId);
      return { ok: true, account: tag, chat: r.chat };
    }
    if (action === 'download') {
      const chat = String(input.chat ?? '').trim();
      const id = Number(input.id ?? input.messageId ?? 0);
      if (!chat) return { ok: false, error: 'Укажи чат: chat' };
      if (!Number.isInteger(id) || id <= 0) return { ok: false, error: 'Укажи id сообщения с вложением: id' };
      const r = await be.downloadMedia(chat, id);
      return { ok: true, account: tag, chat, messageId: id, ...r };
    }
    return { ok: false, error: 'Неизвестное действие Телеграма: ' + action + ' (можно: status, accounts, inbox, chats, chat_info, members, read, search, send, send_voice, forward, delete, mark_read, download, bots, bot_create, bot_add, bot_info, bot_set, bot_commands, bot_webhook, bot_send, bot_updates, bot_remove)' };
  } catch (e) {
    if (String((e as Error)?.message) === 'TELEGRAM_NEEDS_LOGIN') {
      return { ok: false, error: 'Аккаунт «' + (acct.label || acct.id) + '» не подключён: войди в него в Интеграции → Телеграм' };
    }
    return { ok: false, account: tag, error: tgErrorText(e) };
  }
}

/* ---------------- маршруты ---------------- */

type Guard = (req: any, reply: any) => Promise<void>;

export function registerTelegram(app: any, guard: Guard): void {
  // Фон наблюдает за входящими сообщениями всех авторизованных аккаунтов.
  startTelegramWatch();
  app.get('/api/telegram/status', { preHandler: guard }, async () => telegramStatus());

  app.get('/api/telegram/inbox', { preHandler: guard }, async (req: any) => {
    try {
      return await pollTelegramInbox(req.query?.after, req.query?.wait);
    } catch (e) {
      return { ok: false, error: tgErrorText(e), events: [], cursor: 0, notify: false, autoReply: false, watching: false };
    }
  });

  app.post('/api/telegram/claim', { preHandler: guard }, async (req: any) => {
    const b = req.body ?? {};
    const chatId = String(b.chatId ?? '').trim();
    const messageId = Number(b.messageId ?? 0);
    if (!chatId || !Number.isFinite(messageId) || messageId <= 0) {
      return { ok: false, claimed: false, error: 'Нужны chatId и messageId' };
    }
    return { ok: true, claimed: claimTelegramEvent(String(b.account ?? ''), chatId, messageId) };
  });

  app.post('/api/telegram/settings', { preHandler: guard }, async (req: any) => {
    const b = req.body ?? {};
    return setTelegramWatch({ notify: b.notify, autoReply: b.autoReply });
  });

  app.post('/api/telegram/config', { preHandler: guard }, async (req: any, reply: any) => {
    const b = req.body ?? {};
    const cfg = loadConfig();
    const acct = findAccount(cfg, b.account ?? b.id);
    // Пустой патч без аккаунта не должен плодить запись «вход не завершён».
    const hasPatch = ['apiId', 'apiHash', 'phone', 'label'].some((k) => b[k] !== undefined);
    if (!acct && !hasPatch) return telegramStatus();
    const target: TgAccount = acct ?? { id: newAccountId(cfg) };
    if (b.apiId !== undefined) {
      if (b.apiId === null || String(b.apiId).trim() === '') delete target.apiId;
      else {
        const id = validApiId(b.apiId);
        if (!id) return reply.code(400).send({ ok: false, error: 'api_id — число из my.telegram.org' });
        target.apiId = id;
      }
    }
    if (b.apiHash !== undefined) {
      if (b.apiHash === null || String(b.apiHash).trim() === '') delete target.apiHash;
      else {
        const h = validApiHash(b.apiHash);
        if (!h) return reply.code(400).send({ ok: false, error: 'api_hash — 32 шестнадцатеричных символа из my.telegram.org' });
        target.apiHash = h;
      }
    }
    if (b.phone !== undefined) {
      if (b.phone === null || String(b.phone).trim() === '') delete target.phone;
      else {
        const p = normPhone(b.phone);
        if (!validPhone(p)) return reply.code(400).send({ ok: false, error: 'Номер телефона — с кодом страны, например +375291112233' });
        target.phone = p;
      }
    }
    if (b.label !== undefined) {
      const l = str(b.label).slice(0, 40);
      if (l) target.label = l;
      else delete target.label;
    }
    cfg.accounts[target.id] = target;
    if (!cfg.defaultId || !cfg.accounts[cfg.defaultId]) cfg.defaultId = target.id;
    saveConfig(cfg);
    return telegramStatus();
  });

  app.post('/api/telegram/login/start', { preHandler: guard }, async (req: any) => {
    const b = req.body ?? {};
    return await loginStart(b.apiId, b.apiHash, b.phone, b.label, b.account ?? b.id);
  });

  app.post('/api/telegram/login/code', { preHandler: guard }, async (req: any) => {
    const r = await loginCode(req.body?.code, req.body?.account);
    return r.ok ? { ...r, status: telegramStatus() } : r;
  });

  app.post('/api/telegram/login/password', { preHandler: guard }, async (req: any) => {
    const r = await loginPassword(req.body?.password, req.body?.account);
    return r.ok ? { ...r, status: telegramStatus() } : r;
  });

  app.post('/api/telegram/login/cancel', { preHandler: guard }, async (req: any) => await loginCancel(req.body?.account));

  app.post('/api/telegram/login/qr/start', { preHandler: guard }, async (req: any) =>
    await loginQrStart(req.body?.apiId, req.body?.apiHash, req.body?.label, req.body?.account ?? req.body?.id)
  );

  app.get('/api/telegram/login/qr/status', { preHandler: guard }, async () => loginQrStatus());

  app.post('/api/telegram/login/qr/password', { preHandler: guard }, async (req: any) => loginQrPassword(req.body?.password));

  app.post('/api/telegram/login/qr/cancel', { preHandler: guard }, async () => await loginQrCancel());

  app.post('/api/telegram/test', { preHandler: guard }, async (req: any) => await testTelegram(req.body?.account));

  app.post('/api/telegram/default', { preHandler: guard }, async (req: any) => setDefaultAccount(req.body?.account));

  app.post('/api/telegram/rename', { preHandler: guard }, async (req: any) => renameAccount(req.body?.account, req.body?.label));

  app.post('/api/telegram/reset', { preHandler: guard }, async (req: any) => await resetTelegram(req.body?.account));

  app.post('/api/telegram/run', { preHandler: guard }, async (req: any) => {
    try {
      return await runTelegramAction((req.body ?? {}) as Record<string, unknown>);
    } catch (e) {
      return { ok: false, error: tgErrorText(e) };
    }
  });
}

export { utf8ToB64 as _tgB64 };
