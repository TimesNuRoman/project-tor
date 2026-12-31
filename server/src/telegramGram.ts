/**
 * Настоящий клиент Telegram (MTProto) на GramJS для режима аккаунта.
 * Грузится динамически только при первом входе/запросе — сервер без Telegram
 * не тянет библиотеку в старт.
 */
import { Api, TelegramClient } from 'telegram';
import { NewMessage, Raw } from 'telegram/events';
import { StringSession } from 'telegram/sessions';
import { computeCheck } from 'telegram/Password';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { transcribeLocal } from './stt.js';
import { TelegramCallManager } from './telegramCalls.js';
import { oggOpusToWav } from './voiceOgg.js';
import type {
  TgAuthResult,
  TgBackend,
  TgCodeResult,
  TgDialog,
  TgIncomingRaw,
  TgLoginPending,
  TgMe,
  TgMember,
  TgMessage,
  TgQrHandlers
} from './telegram';

const APP_VERSION = '0.1.0';

function maskPhone(v: string): string {
  const digits = String(v ?? '').replace(/[^0-9]/g, '');
  if (digits.length <= 6) return v ? '+' + '•'.repeat(Math.max(1, digits.length - 2)) + digits.slice(-2) : '';
  return '+' + digits.slice(0, 3) + '•'.repeat(Math.max(3, digits.length - 6)) + digits.slice(-3);
}

function clientOptions() {
  return {
    connectionRetries: 3,
    timeout: 20,
    autoReconnect: true,
    floodSleepThreshold: 60,
    deviceModel: 'Project Tor',
    systemVersion: 'Windows 10',
    appVersion: APP_VERSION,
    langCode: 'ru',
    useWSS: true
  } as const;
}

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((_, rej) => {
    timer = setTimeout(() => rej(new Error(what)), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer)) as Promise<T>;
}

function entityType(entity: any): TgDialog['type'] {
  const cn = String(entity?.className ?? entity?.constructor?.name ?? '');
  if (cn === 'User') return entity?.bot ? 'bot' : 'user';
  if (cn === 'Chat') return 'group';
  if (cn === 'Channel') return entity?.megagroup || entity?.gigagroup ? 'group' : 'channel';
  return 'user';
}

function entityTitle(entity: any): string {
  if (!entity) return '';
  if (entity.title) return String(entity.title);
  const name = [entity.firstName, entity.lastName].filter(Boolean).join(' ');
  if (name) return name;
  if (entity.username) return '@' + entity.username;
  return String(entity.id ?? '');
}

function entityUsername(entity: any): string {
  return entity?.username ? String(entity.username) : '';
}

function dialogOf(d: any, archived = false): TgDialog {
  const entity = d?.entity ?? d;
  const msg = d?.message;
  return {
    id: String(d?.id ?? entity?.id ?? ''),
    title: String(d?.title ?? entityTitle(entity)),
    type: entityType(entity),
    ...(entityUsername(entity) ? { username: entityUsername(entity) } : {}),
    ...(Number(d?.unreadCount) > 0 ? { unread: Number(d.unreadCount) } : {}),
    ...(d?.pinned ? { pinned: true } : {}),
    ...(archived || d?.archived ? { archived: true } : {}),
    ...(msg?.message ? { lastText: String(msg.message).slice(0, 120) } : {}),
    ...(msg?.date ? { lastDate: Number(msg.date) } : {})
  };
}

function mediaKind(m: any): string | undefined {
  const media = m?.media;
  const cn = String(media?.className ?? '');
  if (!cn) return undefined;
  if (cn === 'MessageMediaPhoto') return 'photo';
  if (cn === 'MessageMediaWebPage') return undefined;
  if (cn === 'MessageMediaGeo' || cn === 'MessageMediaGeoLive') return 'geo';
  if (cn === 'MessageMediaContact') return 'contact';
  if (cn === 'MessageMediaPoll') return 'poll';
  if (cn === 'MessageMediaDice') return 'dice';
  if (cn === 'MessageMediaDocument') {
    const doc = media?.document;
    const attrs: any[] = Array.isArray(doc?.attributes) ? doc.attributes : [];
    const names = attrs.map((a) => String(a?.className ?? '')).join(',');
    if (/DocumentAttributeSticker/.test(names)) return 'sticker';
    if (/DocumentAttributeAnimated/.test(names)) return 'gif';
    if (/DocumentAttributeVideo/.test(names)) {
      const v = attrs.find((a) => /DocumentAttributeVideo/.test(String(a?.className ?? '')));
      return v?.roundMessage ? 'video_note' : 'video';
    }
    if (/DocumentAttributeAudio/.test(names)) {
      const a = attrs.find((x) => /DocumentAttributeAudio/.test(String(x?.className ?? '')));
      return a?.voice ? 'voice' : 'audio';
    }
    return 'document';
  }
  if (/MessageMedia/.test(cn)) return 'media';
  return undefined;
}

function fileNameOf(m: any): { name: string; mime?: string } {
  const media = m?.media;
  if (!media) return { name: 'file' };
  if (String(media?.className ?? '') === 'MessageMediaPhoto') {
    const sizes = Array.isArray(media?.photo?.sizes) ? media.photo.sizes : [];
    const big = sizes.length ? sizes[sizes.length - 1] : null;
    const ext = big && /PhotoSizeProgressive|PhotoSize/.test(String(big?.className ?? '')) ? 'jpg' : 'jpg';
    return { name: 'photo_' + String(m?.id ?? 'msg') + '.' + ext, mime: 'image/jpeg' };
  }
  const doc = media?.document ?? media;
  const attrs: any[] = Array.isArray(doc?.attributes) ? doc.attributes : [];
  const fn = attrs.find((a) => /DocumentAttributeFilename/.test(String(a?.className ?? '')));
  const kind = mediaKind(m) ?? 'media';
  const fallbackExt: Record<string, string> = { voice: 'ogg', audio: 'mp3', video: 'mp4', video_note: 'mp4', gif: 'mp4', sticker: 'webp' };
  let name = String(fn?.fileName ?? '').trim();
  if (!name) name = kind + '_' + String(m?.id ?? 'msg') + '.' + (fallbackExt[kind] ?? 'bin');
  return { name, mime: doc?.mimeType ? String(doc.mimeType) : undefined };
}

function safeFileName(name: string): string {
  return String(name || 'file')
    .replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 100) || 'file';
}

function messageOf(m: any, chatId: string, sender: string): TgMessage {
  const topic = m?.replyTo && m.replyTo.className === 'MessageReplyHeader' && m.replyTo.forumTopic ? Number(m.replyTo.replyToTopId ?? 0) || undefined : undefined;
  const replyTo = m?.replyTo?.replyToMsgId ? Number(m.replyTo.replyToMsgId) || undefined : undefined;
  const media = mediaKind(m);
  return {
    id: Number(m?.id ?? 0),
    chatId,
    date: Number(m?.date ?? 0),
    from: sender || (m?.out ? 'Вы' : ''),
    text: String(m?.message ?? m?.text ?? ''),
    out: !!m?.out,
    ...(replyTo ? { replyTo } : {}),
    ...(topic ? { topic } : {}),
    ...(media ? { media } : {})
  };
}

export function createTelegramBackend(): TgBackend {
  let client: TelegramClient | null = null;
  let pending: { client: TelegramClient; phone: string; phoneCodeHash: string; cancelled?: boolean } | null = null;
  let incomingCb: ((msg: TgIncomingRaw) => void) | null = null;
  let handlerClient: TelegramClient | null = null;
  let rawClient: TelegramClient | null = null;
  let identity: { id: string; username: string } | null = null;
  /** Id сообщений, отправленных агентом через этот бэкенд: их не считаем входящими (защита от петли). */
  const sentIds = new Set<string>();
  /** Эхо наших отправок: событие может прийти раньше, чем вернётся id сообщения. */
  const ownEchoes: { chatId: string; text: string; voice: boolean; at: number }[] = [];
  const transcribeWaiters = new Map<string, (text: string) => void>();
  const callManager = new TelegramCallManager({
    invoke: async (req: any) => requireClient().invoke(req),
    resolveUser: async (ref: string) => {
      const entity = await resolveEntity(ref);
      const cn = String(entity?.className || entity?.constructor?.name || '');
      if (cn !== 'User') throw new Error('Звонки возможны только с пользователем Telegram, а не с группой или каналом');
      const userId = BigInt(String(entity.id ?? 0));
      if (userId <= 0n) throw new Error('Не удалось определить пользователя для звонка');
      return { userId, accessHash: BigInt(String(entity.accessHash ?? 0)), title: entityTitle(entity) };
    }
  });

  function rememberSent(chatId: string, id: number): void {
    if (!chatId || !id) return;
    sentIds.add(chatId + ':' + String(id));
    while (sentIds.size > 500) {
      const first = sentIds.values().next().value;
      if (first === undefined) break;
      sentIds.delete(first);
    }
  }

  async function identityOf(c: TelegramClient): Promise<{ id: string; username: string }> {
    if (identity && identity.id) return identity;
    try {
      const u: any = await c.getMe();
      const got = { id: String(u?.id ?? u?.userId ?? ''), username: String(u?.username ?? '') };
      // Ошибку не запоминаем: иначе после сбоя getMe «Избранное» и упоминания
      // по @username перестают распознаваться до переподключения.
      if (got.id) identity = got;
      return got;
    } catch {
      return { id: '', username: '' };
    }
  }

  /** Обновления о расшифровке голосовых: Telegram присылает текст отдельным UpdateTranscribedAudio. */
  function attachRaw(c: TelegramClient): void {
    if (rawClient === c) return;
    rawClient = c;
    c.addEventHandler((upd: any) => {
      try {
        const cn = String(upd?.className ?? '');
        if (cn === 'UpdateTranscribedAudio') {
          if (upd?.pending === true) return;
          const key = String(upd?.transcriptionId ?? '');
          if (!key) return;
          const fn = transcribeWaiters.get(key);
          if (!fn) return;
          transcribeWaiters.delete(key);
          fn(String(upd?.text ?? '').trim());
          return;
        }
        if (cn === 'UpdatePhoneCall' || cn === 'UpdatePhoneCallSignalingData') {
          callManager.handleUpdate(upd);
        }
      } catch {
        /* не ломаем обработчик апдейтов */
      }
    }, new Raw({}));
  }

  /** Быстрая расшифровка голосового на серверах Telegram (не требует локальной модели). */
  async function transcribeByTelegram(c: TelegramClient, entity: any, msgId: number): Promise<string> {
    if (!entity || !msgId) return '';
    const peer = await c.getInputEntity(entity);
    const res: any = await withTimeout(c.invoke(new Api.messages.TranscribeAudio({ peer, msgId } as any)), 9000, 'TIMEOUT');
    const text = String(res?.text ?? '').trim();
    if (!res?.pending) return text;
    const key = String(res?.transcriptionId ?? '');
    if (!key) return text;
    return await new Promise<string>((resolve) => {
      const timer = setTimeout(() => {
        transcribeWaiters.delete(key);
        resolve(text);
      }, 6000);
      transcribeWaiters.set(key, (t: string) => {
        clearTimeout(timer);
        resolve(t || text);
      });
    });
  }

  /** Запасная расшифровка: скачать OGG Opus и распознать локальной моделью (Whisper / Vosk / Parakeet). */
  async function transcribeByLocal(c: TelegramClient, msg: any): Promise<string> {
    const buf: any = await withTimeout(c.downloadMedia(msg.media, {} as any) as Promise<any>, 12000, 'TIMEOUT');
    if (!buf || typeof buf === 'string') return '';
    const wav = oggOpusToWav(buf as Buffer);
    const res: any = await withTimeout(transcribeLocal({ audio: wav.toString('base64'), language: 'ru' }), 20000, 'TIMEOUT');
    return String(res?.text ?? '').trim();
  }

  function mentionsMe(msg: any, my: { id: string; username: string }): boolean {
    const text = String(msg?.message ?? msg?.text ?? '');
    if (my.username) {
      const u = my.username.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&');
      if (new RegExp('@' + u + '(?![A-Za-z0-9_])', 'i').test(text)) return true;
    }
    const ents: any[] = Array.isArray(msg?.entities) ? msg.entities : [];
    for (const e of ents) {
      const cn = String(e?.className ?? '');
      if (cn === 'MessageEntityMention' && my.username) {
        const off = Number(e.offset) || 0;
        const len = Number(e.length) || 0;
        if (text.slice(off, off + len).toLowerCase() === ('@' + my.username).toLowerCase()) return true;
      }
      if (/MentionName/.test(cn) && my.id && String(e?.userId ?? '') === String(my.id)) return true;
    }
    return false;
  }

  async function isReplyToMyMessage(c: TelegramClient, entity: any, msg: any): Promise<boolean> {
    const rid = Number(msg?.replyTo?.replyToMsgId ?? 0);
    if (!rid || !entity) return false;
    try {
      const arr: any = await c.getMessages(entity, { ids: [rid] } as any);
      const m = Array.isArray(arr) ? arr[0] : arr;
      return !!m?.out;
    } catch {
      return false;
    }
  }

  /** Повесить на клиента обработчики входящих и расшифровки голосовых (один раз на клиента). */
  function attachIncoming(c: TelegramClient): void {
    if (!incomingCb || handlerClient === c) return;
    handlerClient = c;
    attachRaw(c);
    c.addEventHandler(async (event: any) => {
      if (!incomingCb) return;
      try {
        const msg = event?.message;
        if (!msg || !msg.id) return;
        if (event.isChannel && !event.isGroup) return;
        let chatEntity: any = null;
        try {
          chatEntity = await msg.getChat();
        } catch {
          chatEntity = null;
        }
        const chatType = chatEntity ? entityType(chatEntity) : event.isPrivate ? 'user' : event.isGroup ? 'group' : 'channel';
        if (chatType === 'channel') return;
        const chatId = String(chatEntity?.id ?? event.chatId ?? msg.chatId ?? msg.peerId?.userId ?? msg.peerId?.channelId ?? '');
        if (!chatId) return;
        const textRaw = String(msg.message ?? msg.text ?? '').trim();
        const media = mediaKind(msg);
        if (!textRaw && !media) return;
        const my = await identityOf(c);
        const selfChat =
          chatType === 'user' && !!my.id && (String(chatEntity?.id ?? '') === my.id || String(msg.peerId?.userId ?? '') === my.id);
        if (msg.out) {
          // Исходящие интересны только в «Избранном» (владелец пишет себе) и только не наши собственные.
          if (!selfChat) return;
          const key = chatId + ':' + String(msg.id);
          if (sentIds.has(key)) {
            sentIds.delete(key);
            return;
          }
          const now = Date.now();
          for (let i = ownEchoes.length - 1; i >= 0; i--) {
            const e = ownEchoes[i];
            if (now - e.at > 30000) {
              ownEchoes.splice(i, 1);
              continue;
            }
            if (e.chatId !== chatId) continue;
            if (e.voice && media === 'voice') {
              ownEchoes.splice(i, 1);
              return;
            }
            if (!e.voice && textRaw && e.text === textRaw) {
              ownEchoes.splice(i, 1);
              return;
            }
          }
        }
        let text = textRaw;
        let transcribed = false;
        if (!text && media === 'voice') {
          // Голосовое: сначала быстрая расшифровка на серверах Telegram, затем локальная модель.
          try {
            text = await transcribeByTelegram(c, chatEntity, Number(msg.id));
          } catch {
            /* серверная расшифровка недоступна (нет Premium или ошибка) */
          }
          if (!text) {
            try {
              text = await transcribeByLocal(c, msg);
            } catch {
              /* локальный движок не установлен или не справился */
            }
          }
          if (text) transcribed = true;
        }
        let mentions = false;
        let replyTo = false;
        if (chatType === 'group' && !msg.out) {
          mentions = mentionsMe(msg, my);
          if (!mentions) replyTo = await isReplyToMyMessage(c, chatEntity, msg);
        }
        let sender = '';
        if (!msg.out) {
          try {
            sender = entityTitle(await msg.getSender());
          } catch {
            sender = await cachedSender(msg, c).catch(() => '');
          }
          if (!sender && event.isPrivate) sender = entityTitle(chatEntity);
        }
        incomingCb({
          chatId,
          chatTitle: entityTitle(chatEntity) || sender || chatId,
          chatType,
          ...(entityUsername(chatEntity) ? { chatUsername: entityUsername(chatEntity) } : {}),
          messageId: Number(msg.id),
          from: msg.out ? 'Вы' : sender || 'собеседник',
          text,
          ...(media ? { media } : {}),
          date: Number(msg.date ?? 0),
          ...(msg.out ? { out: true } : {}),
          ...(selfChat ? { self: true } : {}),
          ...(mentions ? { mentionsMe: true } : {}),
          ...(replyTo ? { replyToMe: true } : {}),
          ...(transcribed ? { transcribed: true } : {})
        });
      } catch {
        /* одно сообщение не должно ронять обработчик */
      }
    }, new NewMessage({}));
  }

  /** Создать нового бота через диалог с @BotFather: имя → @username → токен. */
  async function createBotViaBotFather(
    c: TelegramClient,
    nameRaw: string,
    usernameRaw: string
  ): Promise<{ ok: boolean; token?: string; username?: string; name?: string; error?: string }> {
    const cleanName = String(nameRaw ?? '').trim().slice(0, 64);
    const cleanUsername = String(usernameRaw ?? '').trim().replace(/^@/, '');
    if (!cleanName) return { ok: false, error: 'Пустое имя бота' };
    if (!/^[A-Za-z][A-Za-z0-9_]{3,30}bot$/i.test(cleanUsername)) {
      return { ok: false, error: 'Username бота: 5–32 символа, латиница/цифры/подчёркивание и обязательно заканчивается на «bot»' };
    }
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    let entity: any;
    try {
      entity = await c.getEntity('BotFather');
    } catch {
      return { ok: false, error: 'Не удалось открыть чат с @BotFather — проверь связь с Telegram' };
    }
    const latest = async (): Promise<any[]> => {
      try {
        const arr: any = await c.getMessages(entity, { limit: 8 });
        return (Array.isArray(arr) ? arr : []).filter((m) => m && m.id);
      } catch {
        return [];
      }
    };
    let msgs = await latest();
    let lastOutId = msgs.filter((m) => m.out).reduce((mx, m) => Math.max(mx, Number(m.id)), 0);
    const waitReply = async (timeoutMs = 12000): Promise<string> => {
      const t0 = Date.now();
      while (Date.now() - t0 < timeoutMs) {
        await sleep(500);
        const arr = await latest();
        const fresh = arr
          .filter((m) => !m.out && Number(m.id) > lastOutId)
          .sort((a, b) => Number(a.id) - Number(b.id));
        if (fresh.length) {
          lastOutId = Math.max(lastOutId, ...fresh.map((m) => Number(m.id)));
          return fresh
            .map((m) => String(m.message ?? m.text ?? ''))
            .filter(Boolean)
            .join('\n')
            .trim();
        }
      }
      return '';
    };
    const send = async (text: string): Promise<void> => {
      const sent: any = await c.sendMessage(entity, { message: text });
      lastOutId = Math.max(lastOutId, Number(sent?.id ?? 0));
    };
    let failed = false;
    try {
      await send('/newbot');
      let reply = await waitReply(12000);
      if (!reply) return { ok: false, error: '@BotFather не ответил на /newbot — попробуй ещё раз' };
      if (/choose a name|how are we going to call it|название/i.test(reply)) {
        await send(cleanName);
        reply = await waitReply(12000);
        if (!reply) return { ok: false, error: '@BotFather не ответил после имени бота' };
      }
      if (/choose a username|must end in|username for your bot/i.test(reply) && !/already taken|invalid|sorry/i.test(reply)) {
        await send(cleanUsername);
        reply = await waitReply(15000);
        if (!reply) return { ok: false, error: '@BotFather не ответил после username' };
      }
      const m = reply.match(/\b(\d{5,}:[A-Za-z0-9_-]{20,})\b/);
      if (m) {
        const un = (reply.match(/(?:t\.me\/|@)([A-Za-z][A-Za-z0-9_]{3,30}bot)\b/i) || [])[1] || cleanUsername;
        return { ok: true, token: m[1], username: un, name: cleanName };
      }
      failed = true;
      return { ok: false, error: reply.replace(/\s+/g, ' ').slice(0, 300) };
    } catch (e) {
      failed = true;
      throw e;
    } finally {
      if (failed) {
        try {
          await c.sendMessage(entity, { message: '/cancel' });
        } catch {
          /* необязательно */
        }
      }
    }
  }

  function filesRoot(): string {
    return join(process.env.PANEL_DATA_DIR ?? resolve(process.cwd(), 'data'), 'telegram', 'files');
  }

  function requireClient(): TelegramClient {
    if (!client) throw new Error('AUTH_KEY_UNREGISTERED');
    return client;
  }

  async function meOf(c: TelegramClient): Promise<TgMe> {
    const u: any = await c.getMe();
    return {
      id: String(u?.id ?? u?.userId ?? ''),
      username: String(u?.username ?? ''),
      firstName: String(u?.firstName ?? ''),
      lastName: String(u?.lastName ?? ''),
      phone: u?.phone ? '+' + String(u.phone) : ''
    };
  }

  async function cachedSender(m: any, c: TelegramClient): Promise<string> {
    const direct = m?.sender ?? null;
    if (direct) {
      const t = entityTitle(direct);
      if (t) return t;
    }
    if (m?.fromId) {
      try {
        const e = await c.getEntity(m.fromId);
        return entityTitle(e);
      } catch {
        return '';
      }
    }
    if (m?.peerId && String(m.peerId.className) === 'PeerChat') return '';
    return '';
  }

  async function dialogsList(c: TelegramClient, folder = 0, limit?: number): Promise<any[]> {
    const res: any = await c.getDialogs({
      limit: limit && limit > 0 ? Math.min(200, limit) : folder ? 100 : 200,
      ...(folder ? { folder } : {})
    } as any);
    return Array.isArray(res) ? res : [];
  }

  async function resolveEntity(ref: string): Promise<any> {
    const c = requireClient();
    const s = String(ref ?? '').trim();
    if (!s) throw new Error('PEER_ID_INVALID');
    const link = s.replace(/^https?:\/\/(?:t\.me|telegram\.me)\//i, '').replace(/^@/, '').split(/[/?#]/)[0];
    if (/^\+?\d[\d\s\-()]{5,}$/.test(s) && s.includes('+')) {
      try {
        return await c.getEntity(s);
      } catch {
        /* дальше поиск по диалогам */
      }
    }
    if (s.startsWith('@') || /t\.me\//i.test(s)) {
      return await c.getEntity(link);
    }
    if (/^-?\d+$/.test(s)) {
      try {
        return await c.getEntity(Number(s));
      } catch {
        const dlg = (await dialogsList(c, 0)).find((d) => String(d?.id ?? '') === s || String(d?.entity?.id ?? '') === s);
        if (dlg) return dlg.entity;
        if (s.startsWith('-100')) {
          try {
            return await c.getEntity(Number(s.slice(4)));
          } catch {
            /* ниже ошибка */
          }
        }
        throw new Error('PEER_ID_INVALID');
      }
    }
    const q = s.toLowerCase();
    const all = await dialogsList(c, 0);
    const hit =
      all.find((d) => String(d?.title ?? '').toLowerCase() === q) ??
      all.find((d) => String(d?.title ?? '').toLowerCase().includes(q)) ??
      all.find((d) => String(d?.entity?.username ?? '').toLowerCase() === link.toLowerCase());
    if (hit) return hit.entity;
    throw new Error('PEER_ID_INVALID');
  }

  return {
    async sendCode(apiId, apiHash, phone) {
      await this.cancelPending();
      const c = new TelegramClient(new StringSession(''), apiId, apiHash, clientOptions() as any);
      await withTimeout(c.connect(), 25000, 'TIMEOUT');
      const sent: any = await c.invoke(
        new Api.auth.SendCode({
          phoneNumber: phone,
          apiId,
          apiHash,
          settings: new Api.CodeSettings({ allowFlashcall: false, currentNumber: false, allowAppHash: true, allowMissedCall: false })
        } as any)
      );
      pending = { client: c, phone, phoneCodeHash: String(sent.phoneCodeHash ?? '') };
      const cls = String(sent?.type?.className ?? '');
      return { phoneCodeHash: String(sent.phoneCodeHash ?? ''), maskedPhone: maskPhone(phone), viaApp: /App|Firebase|Fragment/.test(cls) };
    },

    async qrLogin(apiId, apiHash, h: TgQrHandlers): Promise<TgAuthResult> {
      if (pending) {
        pending.cancelled = true;
        const old = pending.client;
        pending = null;
        try {
          await old.disconnect();
        } catch {
          /* ignore */
        }
      }
      const c = new TelegramClient(new StringSession(''), apiId, apiHash, clientOptions() as any);
      await withTimeout(c.connect(), 25000, 'TIMEOUT');
      const state = { client: c, phone: '', phoneCodeHash: '', cancelled: false };
      pending = state;
      try {
        await c.signInUserWithQrCode(
          { apiId, apiHash },
          {
            qrCode: async ({ token, expires }: { token: Buffer; expires: number }) => {
              if (state.cancelled || h.isCancelled()) throw new Error('AUTH_USER_CANCEL');
              const url = 'tg://login?token=' + Buffer.from(token).toString('base64url');
              h.onQr(url, Number(expires) ? Number(expires) * 1000 : Date.now() + 30000);
            },
            password: async (hint?: string) => {
              if (state.cancelled || h.isCancelled()) throw new Error('AUTH_USER_CANCEL');
              h.onPasswordHint?.(String(hint ?? ''));
              return await h.onPassword(String(hint ?? ''));
            },
            onError: async (err: any) => {
              if (state.cancelled || h.isCancelled()) return true;
              const msg = String(err?.errorMessage || err?.message || err || '');
              if (/AUTH_USER_CANCEL/.test(msg)) return true;
              if (/PASSWORD_HASH_INVALID|PASSWORD|SRP|Password is empty|SESSION_PASSWORD_NEEDED/i.test(msg)) {
                h.onPasswordError(
                  /PASSWORD_HASH_INVALID/i.test(msg) ? 'Неверный облачный пароль Telegram (2FA)' : msg || 'Ошибка пароля Telegram'
                );
                return false;
              }
              return true;
            }
          } as any
        );
        const session = String((c.session as any).save());
        const me = await meOf(c);
        if (pending === state) pending = null;
        client = c;
        identity = null;
        rawClient = null;
        handlerClient = null;
        if (incomingCb) attachIncoming(c);
        return { session, me };
      } catch (e) {
        if (pending === state) pending = null;
        try {
          await c.disconnect();
        } catch {
          /* ignore */
        }
        throw e;
      }
    },

    async signInCode(p: TgLoginPending, code: string): Promise<TgCodeResult> {
      if (!pending) throw new Error('PHONE_CODE_EXPIRED');
      try {
        await pending.client.invoke(new Api.auth.SignIn({ phoneNumber: p.phone || pending.phone, phoneCodeHash: pending.phoneCodeHash, phoneCode: code }));
      } catch (e) {
        if (/SESSION_PASSWORD_NEEDED/.test(String((e as Error)?.message || e))) return { ok: false, needPassword: true };
        throw e;
      }
      const c = pending.client;
      const session = String((c.session as any).save());
      const me = await meOf(c);
      pending = null;
      client = c;
      const auth: TgAuthResult = { session, me };
      return { ok: true, auth };
    },

    async signInPassword(_p: TgLoginPending, password: string): Promise<TgAuthResult> {
      if (!pending) throw new Error('PHONE_CODE_EXPIRED');
      const pwd: any = await pending.client.invoke(new Api.account.GetPassword());
      const check: any = await computeCheck(pwd, password);
      await pending.client.invoke(new Api.auth.CheckPassword({ password: check } as any));
      const c = pending.client;
      const session = String((c.session as any).save());
      const me = await meOf(c);
      pending = null;
      client = c;
      return { session, me };
    },

    async cancelPending() {
      if (pending) {
        pending.cancelled = true;
        const c = pending.client;
        pending = null;
        try {
          await c.disconnect();
        } catch {
          /* ignore */
        }
      }
    },

    async connect(session, apiId, apiHash) {
      if (client) {
        try {
          await client.disconnect();
        } catch {
          /* ignore */
        }
        client = null;
      }
      const c = new TelegramClient(new StringSession(session), apiId, apiHash, clientOptions() as any);
      await withTimeout(c.connect(), 25000, 'TIMEOUT');
      client = c;
      identity = null;
      rawClient = null;
      handlerClient = null;
      try {
        const ok = await withTimeout(c.isUserAuthorized(), 15000, 'TIMEOUT');
        if (!ok) throw new Error('AUTH_KEY_UNREGISTERED');
      } catch (e) {
        client = null;
        try {
          await c.disconnect();
        } catch {
          /* ignore */
        }
        throw e;
      }
      if (incomingCb) attachIncoming(c);
    },

    isConnected() {
      const c: any = client;
      if (!c) return false;
      try {
        if (typeof c.isConnected === 'function') return !!c.isConnected();
      } catch {
        /* ignore */
      }
      return !!c.connected;
    },

    async me() {
      return await meOf(requireClient());
    },

    async listChats(opts) {
      const c = requireClient();
      const filter = opts.filter ?? 'all';
      const limit = Math.min(100, Math.max(1, opts.limit ?? 30));
      const raw =
        filter === 'archive'
          ? await dialogsList(c, 1)
          : filter === 'unread'
            ? await dialogsList(c, 0, Math.min(120, Math.max(60, limit * 2)))
            : await dialogsList(c, 0);
      let list = raw.filter((d) => d && d.entity);
      if (filter === 'unread') list = list.filter((d) => Number(d.unreadCount) > 0);
      const q = String(opts.query ?? '').trim().toLowerCase().replace(/^@/, '');
      if (q) {
        list = list.filter(
          (d) =>
            String(d.title ?? '').toLowerCase().includes(q) ||
            String(d.entity?.username ?? '').toLowerCase().includes(q) ||
            String(d.entity?.id ?? '') === q
        );
      }
      const archived = filter === 'archive';
      return { chats: list.slice(0, limit).map((d) => dialogOf(d, archived)), total: list.length };
    },

    async chatInfo(ref) {
      const c = requireClient();
      const entity = await resolveEntity(ref);
      const chat: TgDialog = {
        id: String(entity?.id ?? ''),
        title: entityTitle(entity),
        type: entityType(entity),
        ...(entityUsername(entity) ? { username: entityUsername(entity) } : {})
      };
      let about = '';
      let membersCount = 0;
      try {
        const full: any = await c.invoke(
          new Api.users.GetFullUser({ id: entity } as any)
        );
        about = String(full?.fullUser?.about ?? '');
      } catch {
        /* не пользователь — пробуем канал/чат */
      }
      try {
        if (!about) {
          const full: any = await c.invoke(new Api.channels.GetFullChannel({ channel: entity } as any));
          about = String(full?.fullChat?.about ?? '');
          membersCount = Number(full?.fullChat?.participantsCount ?? 0) || 0;
        }
      } catch {
        try {
          const full: any = await c.invoke(new Api.messages.GetFullChat({ chatId: entity?.id } as any));
          about = String(full?.fullChat?.about ?? '');
          membersCount = Number(full?.fullChat?.participants?.participants?.length ?? 0) || 0;
        } catch {
          /* необязательно */
        }
      }
      return { chat, ...(about ? { about } : {}), ...(membersCount ? { membersCount } : {}) };
    },

    async members(ref, limit) {
      const c = requireClient();
      const entity = await resolveEntity(ref);
      const raw: any[] = (await c.getParticipants(entity, { limit: Math.min(100, Math.max(1, limit)) })) as any[];
      const list = Array.isArray(raw) ? raw : [];
      return list.map((p: any) => ({
        id: String(p?.id ?? ''),
        name: [p?.firstName, p?.lastName].filter(Boolean).join(' ') || p?.title || String(p?.username ?? p?.id ?? ''),
        ...(p?.username ? { username: String(p.username) } : {}),
        ...(p?.bot ? { bot: true } : {})
      })) as TgMember[];
    },

    async readMessages(ref, opts) {
      const c = requireClient();
      const entity = await resolveEntity(ref);
      const chat: TgDialog = { id: String(entity?.id ?? ''), title: entityTitle(entity), type: entityType(entity), ...(entityUsername(entity) ? { username: entityUsername(entity) } : {}) };
      const raw: any[] = (await c.getMessages(entity, {
        limit: Math.min(100, Math.max(1, opts.limit)),
        ...(opts.offsetId ? { offsetId: opts.offsetId } : {}),
        ...(opts.topic ? { replyTo: opts.topic } : {})
      } as any)) as any[];
      const arr = (Array.isArray(raw) ? raw : []).filter((m) => m && m.id);
      const out: TgMessage[] = [];
      for (const m of arr) {
        const sender = m?.out ? 'Вы' : await cachedSender(m, c);
        out.push(messageOf(m, chat.id, sender));
      }
      return { chat, messages: out };
    },

    async searchMessages(opts) {
      const c = requireClient();
      if (opts.chat) {
        const entity = await resolveEntity(opts.chat);
        const chat: TgDialog = { id: String(entity?.id ?? ''), title: entityTitle(entity), type: entityType(entity), ...(entityUsername(entity) ? { username: entityUsername(entity) } : {}) };
        const raw: any[] = (await c.getMessages(entity, { search: opts.query, limit: Math.min(100, Math.max(1, opts.limit)) } as any)) as any[];
        const arr = (Array.isArray(raw) ? raw : []).filter((m) => m && m.id);
        const out: TgMessage[] = [];
        for (const m of arr) out.push(messageOf(m, chat.id, m?.out ? 'Вы' : await cachedSender(m, c)));
        return { chat, messages: out };
      }
      const res: any = await c.invoke(
        new Api.messages.SearchGlobal({
          q: opts.query,
          filter: new Api.InputMessagesFilterEmpty(),
          minDate: 0,
          maxDate: 0,
          offsetPeer: new Api.InputPeerEmpty(),
          offsetId: 0,
          offsetRate: 0,
          limit: Math.min(100, Math.max(1, opts.limit))
        } as any)
      );
      const chats = new Map<string, any>();
      for (const ch of (Array.isArray(res?.chats) ? res.chats : [])) if (ch && ch.id !== undefined) chats.set(String(ch.id), ch);
      const rawMsgs: any[] = Array.isArray(res?.messages) ? res.messages : [];
      const out: TgMessage[] = [];
      for (const m of rawMsgs) {
        if (!m || !m.id || String(m.className ?? '').startsWith('MessageService')) continue;
        const peer = m.peerId;
        const pid = String(peer?.userId ?? peer?.channelId ?? peer?.chatId ?? '');
        const ch = chats.get(pid);
        const chatId = String(ch?.id ?? pid);
        const sender = m?.out ? 'Вы' : entityTitle(ch) || '';
        out.push({ ...messageOf(m, chatId, sender), ...(ch ? { chatTitle: entityTitle(ch) } : {}) } as any);
      }
      return { messages: out };
    },

    async sendMessage(opts) {
      const c = requireClient();
      const entity = await resolveEntity(opts.chat);
      const chatId = String(entity?.id ?? '');
      ownEchoes.push({ chatId, text: opts.text, voice: false, at: Date.now() });
      const msg: any = await c.sendMessage(entity, {
        message: opts.text,
        ...(opts.replyTo ? { replyTo: opts.replyTo } : {})
      } as any);
      rememberSent(chatId, Number(msg?.id ?? 0));
      const chat: TgDialog = { id: chatId, title: entityTitle(entity), type: entityType(entity), ...(entityUsername(entity) ? { username: entityUsername(entity) } : {}) };
      return { chat, message: { id: Number(msg?.id ?? 0), chatId: chat.id, date: Number(msg?.date ?? Math.floor(Date.now() / 1000)), from: 'Вы', text: opts.text, out: true } };
    },

    async sendVoice(opts) {
      const c = requireClient();
      const entity = await resolveEntity(opts.chat);
      const chatId = String(entity?.id ?? '');
      const duration = Math.max(1, Math.round(Number(opts.durationSec) || 1));
      ownEchoes.push({ chatId, text: '', voice: true, at: Date.now() });
      const file = Buffer.from(opts.ogg) as Buffer & { name?: string };
      file.name = 'voice.ogg';
      const msg: any = await c.sendFile(entity, {
        file,
        voiceNote: true,
        ...(opts.replyTo ? { replyTo: opts.replyTo } : {}),
        attributes: [new Api.DocumentAttributeAudio({ voice: true, duration })]
      } as any);
      rememberSent(chatId, Number(msg?.id ?? 0));
      const chat: TgDialog = { id: chatId, title: entityTitle(entity), type: entityType(entity), ...(entityUsername(entity) ? { username: entityUsername(entity) } : {}) };
      return {
        chat,
        message: {
          id: Number(msg?.id ?? 0),
          chatId: chat.id,
          date: Number(msg?.date ?? Math.floor(Date.now() / 1000)),
          from: 'Вы',
          text: '',
          out: true,
          media: 'voice'
        }
      };
    },

    async sendMedia(opts) {
      const c = requireClient();
      const entity = await resolveEntity(opts.chat);
      const chatId = String(entity?.id ?? '');
      const msg: any = await c.sendFile(entity, {
        file: opts.path,
        ...(opts.caption ? { caption: opts.caption } : {}),
        ...(opts.replyTo ? { replyTo: opts.replyTo } : {}),
        ...(opts.kind === 'document' ? { forceDocument: true } : {})
      } as any);
      rememberSent(chatId, Number(msg?.id ?? 0));
      const chat: TgDialog = { id: chatId, title: entityTitle(entity), type: entityType(entity), ...(entityUsername(entity) ? { username: entityUsername(entity) } : {}) };
      const media = mediaKind(msg) || (opts.kind === 'photo' ? 'photo' : 'document');
      return {
        chat,
        kind: media,
        message: {
          id: Number(msg?.id ?? 0),
          chatId: chat.id,
          date: Number(msg?.date ?? Math.floor(Date.now() / 1000)),
          from: 'Вы',
          text: String(opts.caption ?? msg?.message ?? ''),
          out: true,
          media
        }
      };
    },

    async forwardMessages(opts) {
      const c = requireClient();
      const fromEntity = await resolveEntity(opts.from);
      const toEntity = await resolveEntity(opts.to);
      const res: any = await c.forwardMessages(toEntity, { messages: opts.ids, fromPeer: fromEntity } as any);
      const chat: TgDialog = { id: String(toEntity?.id ?? ''), title: entityTitle(toEntity), type: entityType(toEntity), ...(entityUsername(toEntity) ? { username: entityUsername(toEntity) } : {}) };
      const ids = (Array.isArray(res) ? res : []).map((m: any) => Number(m?.id ?? 0)).filter((n: number) => n > 0);
      return { chat, ids: ids.length ? ids : [] };
    },

    async deleteMessages(ref, ids) {
      const c = requireClient();
      const entity = await resolveEntity(ref);
      try {
        await c.deleteMessages(entity, ids, { revoke: true } as any);
      } catch {
        await c.deleteMessages(entity, ids, {} as any);
      }
      const chat: TgDialog = { id: String(entity?.id ?? ''), title: entityTitle(entity), type: entityType(entity), ...(entityUsername(entity) ? { username: entityUsername(entity) } : {}) };
      return { chat, deleted: ids.length };
    },

    async markRead(ref, maxId) {
      const c = requireClient();
      const entity = await resolveEntity(ref);
      const peer = await c.getInputEntity(entity);
      const top = Number(maxId) || 0;
      try {
        await c.invoke(new Api.messages.ReadHistory({ peer, maxId: top } as any));
      } catch {
        if (String(entity?.className) === 'Channel') {
          await c.invoke(new Api.channels.ReadHistory({ channel: entity, maxId: top } as any));
        } else {
          throw new Error('CHAT_WRITE_FORBIDDEN');
        }
      }
      const chat: TgDialog = { id: String(entity?.id ?? ''), title: entityTitle(entity), type: entityType(entity), ...(entityUsername(entity) ? { username: entityUsername(entity) } : {}) };
      return { chat };
    },

    async downloadMedia(ref, id) {
      const c = requireClient();
      const entity = await resolveEntity(ref);
      const raw: any[] = (await c.getMessages(entity, { ids: [id] } as any)) as any[];
      const m = Array.isArray(raw) ? raw[0] : null;
      if (!m || !m.id) throw new Error('MESSAGE_ID_INVALID');
      const kind = mediaKind(m);
      if (!kind || !m.media) throw new Error('У сообщения нет вложения');
      const { name, mime } = fileNameOf(m);
      const buf = await c.downloadMedia(m.media as any, {} as any);
      if (!buf || typeof buf === 'string') throw new Error('DOWNLOAD_FAILED');
      const dir = join(filesRoot(), safeFileName(String(entity?.id ?? 'chat')));
      mkdirSync(dir, { recursive: true });
      const safe = safeFileName(name);
      const path = join(dir, String(id) + '_' + safe);
      writeFileSync(path, buf);
      return { path, name: safe, kind, size: buf.length, ...(mime ? { mime } : {}) };
    },

    wasSentByAgent(chatId: string, id: number): boolean {
      return sentIds.has(String(chatId) + ':' + String(id));
    },

    async transcribeVoice(ref, id) {
      const c = requireClient();
      const entity = await resolveEntity(ref);
      const raw: any = await c.getMessages(entity, { ids: [id] } as any);
      const m = Array.isArray(raw) ? raw[0] : raw;
      if (!m || !m.id) return '';
      try {
        const t = await transcribeByTelegram(c, entity, Number(m.id));
        if (t) return t;
      } catch {
        /* серверная расшифровка недоступна */
      }
      try {
        return await transcribeByLocal(c, m);
      } catch {
        return '';
      }
    },

    async createBot(opts: { name: string; username: string }) {
      const c = requireClient();
      try {
        return await withTimeout(createBotViaBotFather(c, opts.name, opts.username), 55000, 'TIMEOUT');
      } catch (e) {
        const msg = String((e as Error)?.message ?? e ?? '');
        return { ok: false, error: /TIMEOUT/i.test(msg) ? '@BotFather отвечает слишком долго — попробуй ещё раз' : msg || 'Не удалось создать бота' };
      }
    },

    async callStart(opts) {
      return await callManager.callStart(opts);
    },

    async callAnswer(opts) {
      return await callManager.callAnswer(opts);
    },

    async callHangup() {
      return await callManager.callHangup();
    },

    async callSay(text) {
      return await callManager.callSay(text);
    },

    callStatus() {
      return callManager.callStatus();
    },

    onIncoming(cb: (msg: TgIncomingRaw) => void) {
      incomingCb = cb;
      if (client) attachIncoming(client);
    },

    async disconnect() {
      await this.cancelPending();
      try {
        await callManager.stop();
      } catch {
        /* ignore */
      }
      if (client) {
        const c = client;
        client = null;
        try {
          await c.disconnect();
        } catch {
          /* ignore */
        }
      }
    }
  } satisfies TgBackend;
}
