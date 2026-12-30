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
          addedAt: Number(b.addedAt) || 0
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
      nextMessageId: 1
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
    case 'getUpdates':
      return [];
    default:
      throw new Error('Тестовый Bot API не умеет метод ' + method);
  }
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
      const msg = await botApi(bot.token, 'sendMessage', { chat_id: chat, text });
      return {
        ok: true,
        bot: publicBot(bot),
        chat: String(chat),
        message: { id: Number(msg?.message_id ?? 0), text: String(msg?.text ?? text) }
      };
    }
    if (action === 'bot_updates') {
      const limit = Math.min(100, Math.max(1, Number(input.limit) || 10));
      const offset = Number(input.offset) || 0;
      const updates = await botApi(bot.token, 'getUpdates', { limit, offset, timeout: 0 });
      const list = Array.isArray(updates) ? updates : [];
      return {
        ok: true,
        bot: publicBot(bot),
        updates: list.map((u: any) => ({
          updateId: Number(u?.update_id ?? 0),
          ...(u?.message
            ? {
                message: {
                  id: Number(u.message.message_id ?? 0),
                  from: [u.message.from?.first_name, u.message.from?.last_name].filter(Boolean).join(' '),
                  username: u.message.from?.username ?? '',
                  chatId: String(u.message.chat?.id ?? ''),
                  chatType: u.message.chat?.type ?? '',
                  text: String(u.message.text ?? ''),
                  date: Number(u.message.date) || 0
                }
              }
            : {})
        }))
      };
    }
  } catch (e) {
    return { ok: false, error: botErrorText(e) };
  }
  return null;
}
