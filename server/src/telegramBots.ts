/**
 * Telegram-боты пользователя: подключение готовых по токену и управление через
 * Bot API (имя, описания, команды, webhook, отправка сообщений, обновления).
 * Токены хранятся только на личном сервере в data/telegram/bots.json (права 0600)
 * и не возвращаются в списках целиком.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export interface BotOut {
  ok: boolean;
  error?: string;
  [k: string]: unknown;
}

interface BotRecord {
  id: string;
  token: string;
  username: string;
  name: string;
  addedAt: number;
  /** Следующий update_id для getUpdates (фоновый опрос бота). */
  offset?: number;
}

interface BotsFile {
  bots: Record<string, BotRecord>;
}

function dataRoot(): string {
  return process.env.PANEL_DATA_DIR ?? resolve(process.cwd(), 'data');
}
function botsFile(): string {
  return join(dataRoot(), 'telegram', 'bots.json');
}

function loadBots(): BotsFile {
  try {
    const raw: any = JSON.parse(readFileSync(botsFile(), 'utf8'));
    if (raw && raw.bots && typeof raw.bots === 'object' && !Array.isArray(raw.bots)) {
      const bots: Record<string, BotRecord> = {};
      for (const id of Object.keys(raw.bots)) {
        const b = raw.bots[id];
        if (!b || typeof b !== 'object' || !b.token) continue;
        bots[id] = {
          id: String(b.id ?? id),
          token: String(b.token),
          username: String(b.username ?? ''),
          name: String(b.name ?? ''),
          addedAt: Number(b.addedAt) || 0,
          ...(Number.isFinite(Number(b.offset)) ? { offset: Number(b.offset) } : {})
        };
      }
      return { bots };
    }
  } catch {
    /* первый запуск */
  }
  return { bots: {} };
}

function saveBots(file: BotsFile): void {
  mkdirSync(join(dataRoot(), 'telegram'), { recursive: true });
  writeFileSync(botsFile(), JSON.stringify(file, null, 1), { encoding: 'utf8', mode: 0o600 });
}

function tokenHint(token: string): string {
  const t = String(token || '');
  if (t.length <= 12) return t ? '…' : '';
  return t.slice(0, 6) + '…' + t.slice(-4);
}

function publicBot(b: BotRecord): Record<string, unknown> {
  return {
    id: b.id,
    username: b.username,
    name: b.name,
    tokenHint: tokenHint(b.token),
    addedAt: b.addedAt || undefined
  };
}

function findBot(refRaw: unknown): BotRecord | null {
  const ref = String(refRaw ?? '').trim().replace(/^@/, '').toLowerCase();
  if (!ref) return null;
  const file = loadBots();
  const list = Object.values(file.bots);
  return (
    list.find((b) => b.id === ref) ||
    list.find((b) => b.username.toLowerCase() === ref) ||
    list.find((b) => b.name.toLowerCase() === ref) ||
    null
  );
}

/* ---------------- тестовый Bot API (PANEL_TELEGRAM_FAKE=1) ---------------- */

interface FakeBotState {
  me: { id: number; is_bot: true; first_name: string; username: string };
  name: string;
  description: string;
  shortDescription: string;
  commands: { command: string; description: string }[];
  webhook: string;
  webhookPending: number;
  sent: { message_id: number; chat: { id: string }; text: string; date: number }[];
  nextMessageId: number;
  incoming: { update_id: number; message: Record<string, unknown> }[];
  nextUpdateId: number;
}
const fakeBots = new Map<string, FakeBotState>();

function isFakeToken(token: string): boolean {
  return process.env.PANEL_TELEGRAM_FAKE === '1' && /^123456789:AAFake/.test(token);
}

function fakeState(token: string): FakeBotState {
  let st = fakeBots.get(token);
  if (!st) {
    const after = token.split(':')[1] || 'faketestbot';
    const m = after.match(/^AAFakeBot_([A-Za-z][A-Za-z0-9_]{3,30}bot)_x+$/i) || after.match(/([A-Za-z][A-Za-z0-9_]{3,30}bot)$/i);
    const uname = (m ? m[1] : 'fake_' + after.slice(-12)).toLowerCase();
    st = {
      me: { id: 900000000 + fakeBots.size + 1, is_bot: true, first_name: 'Fake Bot', username: uname },
      name: 'Fake Bot',
      description: '',
      shortDescription: '',
      commands: [],
      webhook: '',
      webhookPending: 0,
      sent: [],
      nextMessageId: 1,
      incoming: [],
      nextUpdateId: 1
    };
    fakeBots.set(token, st);
  }
  return st;
}

function fakeBotApi(token: string, method: string, params: Record<string, unknown>): unknown {
  const st = fakeState(token);
  switch (method) {
    case 'getMe':
      return st.me;
    case 'getMyName':
      return { name: st.name };
    case 'setMyName':
      st.name = String(params.name ?? '');
      return true;
    case 'getMyDescription':
      return { description: st.description };
    case 'setMyDescription':
      st.description = String(params.description ?? '');
      return true;
    case 'getMyShortDescription':
      return { short_description: st.shortDescription };
    case 'setMyShortDescription':
      st.shortDescription = String(params.short_description ?? '');
      return true;
    case 'getMyCommands':
      return st.commands;
    case 'setMyCommands':
      st.commands = Array.isArray(params.commands) ? (params.commands as FakeBotState['commands']) : [];
      return true;
    case 'deleteMyCommands':
      st.commands = [];
      return true;
    case 'setWebhook':
      st.webhook = String(params.url ?? '');
      st.webhookPending = 0;
      return true;
    case 'deleteWebhook':
      st.webhook = '';
      st.webhookPending = 0;
      return true;
    case 'getWebhookInfo':
      return { url: st.webhook, has_custom_certificate: false, pending_update_count: st.webhookPending };
    case 'sendMessage': {
      const msg = {
        message_id: st.nextMessageId++,
        chat: { id: String(params.chat_id ?? '') },
        text: String(params.text ?? ''),
        date: Math.floor(Date.now() / 1000)
      };
      st.sent.push(msg);
      return { ...msg, from: st.me };
    }
    case 'getUpdates': {
      const offset = Number(params.offset) || 0;
      return st.incoming.filter((u) => u.update_id >= offset);
    }
    default:
      throw new Error('Тестовый Bot API не умеет метод ' + method);
  }
}

/** Тестовый режим: положить боту входящее сообщение, будто от пользователя. */
export function simulateBotIncoming(ref: unknown, msg: Record<string, unknown>): BotOut {
  if (process.env.PANEL_TELEGRAM_FAKE !== '1') return { ok: false, error: 'Только для тестов' };
  const bot = findBot(ref);
  if (!bot) return { ok: false, error: 'Бот не найден' };
  if (!isFakeToken(bot.token)) return { ok: false, error: 'Бот не тестовый (нужен токен 123456789:AAFake…)' };
  const st = fakeState(bot.token);
  const update_id = st.nextUpdateId++;
  st.incoming.push({
    update_id,
    message: {
      message_id: Number(msg.messageId) || update_id,
      date: Number(msg.date) || Math.floor(Date.now() / 1000),
      chat: {
        id: String(msg.chatId ?? '1'),
        type: String(msg.chatType ?? 'private'),
        ...(msg.chatTitle ? { title: String(msg.chatTitle) } : {})
      },
      from: {
        id: Number(msg.fromId) || 42,
        is_bot: false,
        first_name: String(msg.from ?? 'Иван'),
        ...(msg.username ? { username: String(msg.username) } : {})
      },
      text: String(msg.text ?? ''),
      ...(msg.media ? { photo: [{ file_id: 'fake' }] } : {})
    }
  });
  return { ok: true, bot: publicBot(bot), updateId: update_id };
}

/* ---------------- вызовы Bot API ---------------- */

async function botApi(token: string, method: string, params: Record<string, unknown> = {}): Promise<any> {
  if (isFakeToken(token)) return fakeBotApi(token, method, params);
  let res: Response;
  try {
    res = await fetch('https://api.telegram.org/bot' + token + '/' + method, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(params ?? {}),
      signal: AbortSignal.timeout(15000)
    });
  } catch (e) {
    throw new Error('Bot API недоступен: ' + String((e as Error)?.message ?? e));
  }
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!data || data.ok !== true) {
    const desc = String(data?.description ?? '') || 'HTTP ' + res.status;
    throw new Error(desc);
  }
  return data.result;
}

/** Понятная ошибка Bot API. */
export function botErrorText(e: unknown): string {
  const msg = String((e as Error)?.message ?? e ?? '').trim();
  if (/Unauthorized/i.test(msg)) return 'Telegram отклонил токен бота (Unauthorized) — проверь токен у @BotFather';
  if (/Not Found/i.test(msg)) return 'Бот или метод не найден — проверь токен и username';
  if (/Conflict|terminated by other getUpdates/i.test(msg)) return 'У бота уже запущен другой getUpdates или установлен webhook — сначала сними webhook';
  return msg || 'Ошибка Bot API Telegram';
}

/* ---------------- входящие сообщения боту ---------------- */

export interface BotRef {
  id: string;
  username: string;
  name: string;
}

export interface BotIncomingMessage {
  updateId: number;
  messageId: number;
  chatId: string;
  chatTitle: string;
  chatType: string;
  from: string;
  username: string;
  text: string;
  media?: string;
  date: number;
}

const BOT_INBOX_MAX = 50;
const botInbox = new Map<string, (BotIncomingMessage & { receivedAt: number })[]>();

function mediaOfMessage(m: any): string | undefined {
  if (Array.isArray(m?.photo) && m.photo.length) return 'photo';
  if (m?.voice) return 'voice';
  if (m?.video_note) return 'video_note';
  if (m?.video) return 'video';
  if (m?.audio) return 'audio';
  if (m?.document) return 'document';
  if (m?.sticker) return 'sticker';
  if (m?.animation) return 'gif';
  if (m?.location) return 'geo';
  if (m?.contact) return 'contact';
  if (m?.poll) return 'poll';
  return undefined;
}

/** Забрать новые сообщения бота через getUpdates: сдвигаем offset и пишем в журнал. */
async function pollBotRecord(bot: BotRecord): Promise<BotIncomingMessage[]> {
  const offset = Number(bot.offset) || 0;
  const updates = await botApi(bot.token, 'getUpdates', { limit: 100, offset, timeout: 0, allowed_updates: ['message'] });
  const list = Array.isArray(updates) ? updates : [];
  const out: BotIncomingMessage[] = [];
  const store = botInbox.get(bot.id) ?? [];
  let maxUpdate = offset;
  for (const u of list) {
    const updateId = Number(u?.update_id ?? 0);
    if (updateId >= maxUpdate) maxUpdate = updateId + 1;
    const m = (u as any)?.message;
    if (!m) continue;
    if (m.from?.is_bot) continue;
    if (store.some((x) => x.updateId === updateId)) continue;
    const nameFrom = [m.from?.first_name, m.from?.last_name].filter(Boolean).join(' ').trim();
    const chatType = m.chat?.type === 'group' || m.chat?.type === 'supergroup' ? 'group' : 'user';
    const media = mediaOfMessage(m);
    const msg: BotIncomingMessage = {
      updateId,
      messageId: Number(m.message_id) || 0,
      chatId: String(m.chat?.id ?? ''),
      chatTitle: String(m.chat?.title ?? nameFrom ?? m.chat?.id ?? ''),
      chatType,
      from: nameFrom || String(m.chat?.title ?? 'собеседник'),
      username: String(m.from?.username ?? ''),
      text: String(m.text ?? m.caption ?? '').trim(),
      ...(media ? { media } : {}),
      date: Number(m.date) || 0
    };
    if (!msg.chatId) continue;
    out.push(msg);
    store.push({ ...msg, receivedAt: Date.now() });
  }
  if (store.length > BOT_INBOX_MAX) store.splice(0, store.length - BOT_INBOX_MAX);
  botInbox.set(bot.id, store);
  if (maxUpdate !== offset) {
    const file = loadBots();
    if (file.bots[bot.id]) {
      file.bots[bot.id].offset = maxUpdate;
      saveBots(file);
    }
  }
  return out;
}

export interface BotPollResult {
  bots: number;
  messages: number;
  errors: { bot: string; error: string }[];
}

/** Опросить всех подключённых ботов (фоновое наблюдение на сервере). */
export async function pollAllBots(emit: (bot: BotRef, msg: BotIncomingMessage) => void): Promise<BotPollResult> {
  const records = Object.values(loadBots().bots);
  const res: BotPollResult = { bots: records.length, messages: 0, errors: [] };
  for (const bot of records) {
    try {
      const list = await pollBotRecord(bot);
      for (const m of list) {
        emit({ id: bot.id, username: bot.username, name: bot.name }, m);
        res.messages++;
      }
    } catch (e) {
      res.errors.push({ bot: bot.username || bot.id, error: botErrorText(e) });
    }
  }
  return res;
}

/* ---------------- операции ---------------- */

export function listBots(): Record<string, unknown>[] {
  return Object.values(loadBots().bots)
    .sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0))
    .map(publicBot);
}

/** Подключить бота по токену: проверяем через getMe и сохраняем на сервере. */
export async function addBotByToken(tokenRaw: unknown): Promise<BotOut> {
  const token = String(tokenRaw ?? '').trim().replace(/^Bot\s+/i, '');
  if (!token) return { ok: false, error: 'Укажи токен бота: token (его даёт @BotFather)' };
  if (!/^\d{5,}:[A-Za-z0-9_-]{20,}$/.test(token)) {
    return { ok: false, error: 'Токен не похож на настоящий: нужен вид 123456789:AAH… (возьми у @BotFather → /mybots → API Token)' };
  }
  try {
    const me = await botApi(token, 'getMe');
    const id = String(me?.id ?? '');
    const username = String(me?.username ?? '');
    if (!id) return { ok: false, error: 'Bot API не вернул id бота' };
    const file = loadBots();
    const rec: BotRecord = {
      id,
      token,
      username,
      name: String(me?.first_name ?? '') + (me?.last_name ? ' ' + String(me.last_name) : ''),
      addedAt: Date.now()
    };
    file.bots[id] = rec;
    saveBots(file);
    return { ok: true, bot: publicBot(rec), added: true };
  } catch (e) {
    return { ok: false, error: botErrorText(e) };
  }
}

function parseCommands(raw: unknown): { command: string; description: string }[] {
  const out: { command: string; description: string }[] = [];
  const push = (cmd: unknown, desc: unknown) => {
    let c = String(cmd ?? '').trim().replace(/^\/+/, '').toLowerCase();
    c = c.replace(/[^a-z0-9_]/g, '');
    if (!c) return;
    const d = String(desc ?? '').trim().slice(0, 256);
    if (!d) return;
    out.push({ command: c.slice(0, 32), description: d });
  };
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (item && typeof item === 'object') push((item as any).command ?? (item as any).cmd, (item as any).description ?? (item as any).desc);
      else push(item, item);
    }
  } else if (typeof raw === 'string') {
    for (const line of raw.split(/\r?\n/)) {
      const s = line.trim();
      if (!s) continue;
      const m = s.match(/^\/?([A-Za-z0-9_]{1,32})\s*[-—:–]?\s*(.*)$/);
      if (!m) continue;
      // «start Запуск бота» без разделителя: всё после команды — описание.
      push(m[1], m[2] || m[1]);
    }
  }
  // Уникальные команды, не больше 100.
  const seen = new Set<string>();
  return out.filter((c) => {
    if (seen.has(c.command)) return false;
    seen.add(c.command);
    return true;
  }).slice(0, 100);
}

function readWebhookInfo(info: any): Record<string, unknown> {
  return {
    url: String(info?.url ?? ''),
    pending: Number(info?.pending_update_count) || 0,
    lastError: info?.last_error_message ? String(info.last_error_message) : undefined
  };
}

/** Выполнить действие Telegram, связанное с ботами. null — действие не про ботов. */
export async function runBotAction(action: string, input: Record<string, unknown>): Promise<BotOut | null> {
  if (!['bots', 'bot_add', 'bot_remove', 'bot_info', 'bot_set', 'bot_commands', 'bot_webhook', 'bot_send', 'bot_updates'].includes(action)) {
    return null;
  }
  const s = (v: unknown) => String(v ?? '').trim();
  try {
    if (action === 'bots') {
      return { ok: true, bots: listBots() };
    }
    if (action === 'bot_add') {
      return await addBotByToken(input.token ?? input.bot_token ?? input.botToken);
    }
    const ref = input.bot ?? input.botId ?? input.botUsername ?? input.username;
    const bot = findBot(ref);
    if (!bot) {
      const have = listBots();
      return {
        ok: false,
        error: have.length
          ? 'Бот не найден: ' + s(ref) + '. Подключённые: ' + have.map((b) => '@' + String(b.username || b.id)).join(', ')
          : 'Ботов ещё нет: создай нового (bot_create) или подключи готового по токену (bot_add)'
      };
    }
    if (action === 'bot_remove') {
      const file = loadBots();
      const removed = file.bots[bot.id];
      delete file.bots[bot.id];
      saveBots(file);
      botInbox.delete(bot.id);
      return { ok: true, removed: removed ? publicBot(removed) : publicBot(bot) };
    }
    if (action === 'bot_info') {
      const [meR, nameR, descR, shortR, cmdsR, hookR] = await Promise.all([
        botApi(bot.token, 'getMe').catch(() => null),
        botApi(bot.token, 'getMyName').catch(() => null),
        botApi(bot.token, 'getMyDescription').catch(() => null),
        botApi(bot.token, 'getMyShortDescription').catch(() => null),
        botApi(bot.token, 'getMyCommands').catch(() => null),
        botApi(bot.token, 'getWebhookInfo').catch(() => null)
      ]);
      if (!meR && !nameR && !descR && !shortR && !cmdsR && !hookR) {
        // Ни один метод не ответил — скорее всего токен отозван.
        return { ok: false, error: 'Бот не отвечает: возможно, токен отозван. Проверь его у @BotFather и добавь заново (bot_add)' };
      }
      return {
        ok: true,
        bot: publicBot(bot),
        profile: {
          name: String(nameR?.name ?? bot.name ?? ''),
          description: String(descR?.description ?? ''),
          shortDescription: String(shortR?.short_description ?? '')
        },
        commands: Array.isArray(cmdsR) ? cmdsR : [],
        webhook: readWebhookInfo(hookR)
      };
    }
    if (action === 'bot_set') {
      const updated: string[] = [];
      const name = input.name ?? input.botName;
      const description = input.description ?? input.about;
      const shortDescription = input.shortDescription ?? input.short_description ?? input.aboutShort;
      if (name === undefined && description === undefined && shortDescription === undefined) {
        return { ok: false, error: 'Укажи что изменить: name (имя), description (описание) или shortDescription (короткое описание)' };
      }
      if (name !== undefined) {
        const n = String(name).trim();
        if (n.length > 64) return { ok: false, error: 'Имя бота — до 64 символов' };
        await botApi(bot.token, 'setMyName', { name: n });
        updated.push('name');
      }
      if (description !== undefined) {
        const d = String(description).trim();
        if (d.length > 512) return { ok: false, error: 'Описание бота — до 512 символов' };
        await botApi(bot.token, 'setMyDescription', { description: d });
        updated.push('description');
      }
      if (shortDescription !== undefined) {
        const d = String(shortDescription).trim();
        if (d.length > 120) return { ok: false, error: 'Короткое описание бота — до 120 символов' };
        await botApi(bot.token, 'setMyShortDescription', { short_description: d });
        updated.push('shortDescription');
      }
      const file = loadBots();
      if (name !== undefined && file.bots[bot.id]) {
        file.bots[bot.id].name = String(name).trim();
        saveBots(file);
        bot.name = file.bots[bot.id].name;
      }
      return { ok: true, bot: publicBot(bot), updated };
    }
    if (action === 'bot_commands') {
      const clear = input.clear === true || input.clear === 'true';
      if (clear) {
        await botApi(bot.token, 'deleteMyCommands', {});
        return { ok: true, bot: publicBot(bot), commands: [], updated: true };
      }
      if (input.commands !== undefined && input.commands !== null) {
        const cmds = parseCommands(input.commands);
        if (String(input.commands).trim() && !cmds.length) {
          return { ok: false, error: 'Не разобрал команды. Формат: по одной в строке «start — Запуск бота» или [{command, description}]' };
        }
        await botApi(bot.token, 'setMyCommands', { commands: cmds });
        return { ok: true, bot: publicBot(bot), commands: cmds, updated: true };
      }
      const cmds = await botApi(bot.token, 'getMyCommands', {});
      return { ok: true, bot: publicBot(bot), commands: Array.isArray(cmds) ? cmds : [], updated: false };
    }
    if (action === 'bot_webhook') {
      const clear = input.clear === true || input.clear === 'true';
      const urlRaw = input.url ?? input.webhook ?? input.webhookUrl;
      const url = urlRaw === undefined || urlRaw === null ? '' : String(urlRaw).trim();
      let changed = false;
      if (clear || url === '-' || url === '') {
        if (input.set === true || clear || url === '-') {
          await botApi(bot.token, 'deleteWebhook', { drop_pending_updates: input.dropPending === true });
          changed = true;
        }
      } else {
        if (!/^https:\/\/\S+$/i.test(url)) return { ok: false, error: 'Webhook должен быть https-адресом' };
        await botApi(bot.token, 'setWebhook', { url });
        changed = true;
      }
      const info = await botApi(bot.token, 'getWebhookInfo', {});
      return { ok: true, bot: publicBot(bot), webhook: readWebhookInfo(info), updated: changed };
    }
    if (action === 'bot_send') {
      const chat = s(input.chat ?? input.chatId ?? input.to);
      if (!chat) return { ok: false, error: 'Укажи чат: chat (id чата или @username)' };
      const text = String(input.text ?? input.message ?? '').trim();
      if (!text) return { ok: false, error: 'Укажи текст сообщения: text' };
      if (text.length > 4096) return { ok: false, error: 'Сообщение бота — до 4096 символов' };
      const replyTo = Number(input.replyTo ?? input.reply_to ?? 0);
      const params: Record<string, unknown> = { chat_id: chat, text };
      if (Number.isFinite(replyTo) && replyTo > 0) params.reply_parameters = { message_id: replyTo, allow_sending_without_reply: true };
      const msg = await botApi(bot.token, 'sendMessage', params);
      return {
        ok: true,
        bot: publicBot(bot),
        chat: String(chat),
        message: { id: Number(msg?.message_id ?? 0), text: String(msg?.text ?? text), ...(replyTo > 0 ? { replyTo } : {}) }
      };
    }
    if (action === 'bot_updates') {
      const limit = Math.min(100, Math.max(1, Number(input.limit) || 20));
      try {
        await pollBotRecord(bot);
      } catch {
        /* журнал мог уже наполниться фоновым опросом — покажем, что есть */
      }
      const log = botInbox.get(bot.id) ?? [];
      const since = Number(input.offset ?? input.since) || 0;
      const list = (since > 0 ? log.filter((m) => m.updateId >= since) : log).slice(-limit);
      return {
        ok: true,
        bot: publicBot(bot),
        updates: list.map((m) => ({
          updateId: m.updateId,
          receivedAt: m.receivedAt,
          message: {
            id: m.messageId,
            from: m.from,
            username: m.username,
            chatId: m.chatId,
            chatTitle: m.chatTitle,
            chatType: m.chatType,
            text: m.text,
            ...(m.media ? { media: m.media } : {}),
            date: m.date
          }
        }))
      };
    }
  } catch (e) {
    return { ok: false, error: botErrorText(e) };
  }
  return null;
}
