/**
 * Подставной Telegram для тестов (PANEL_TELEGRAM_FAKE=1): тот же интерфейс
 * TgBackend, что и настоящий GramJS-клиент, но с фиксированными чатами и
 * входом: api_id 12345, api_hash 0123456789abcdef0123456789abcdef,
 * телефон +375291112233, код 12345, облачный пароль secret2fa.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { TgBackend, TgDialog, TgIncomingRaw, TgMessage } from './telegram';

const API_ID = 12345;
const API_HASH = '0123456789abcdef0123456789abcdef';
const PHONE = '+375291112233';
// Второй номер — чтобы проверять несколько аккаунтов: своя сессия и своё имя.
const ALT_PHONE = '+375297778899';
const CODE = '12345';
const PASSWORD = 'secret2fa';
const SESSION = 'fake-session-owner';

interface FakeMsg extends TgMessage {}

function seed(): { chats: TgDialog[]; msgs: Record<string, FakeMsg[]> } {
  const now = Math.floor(Date.now() / 1000);
  return {
    chats: [
      { id: '1', title: 'Анна', type: 'user', username: 'anna_k', unread: 1, lastText: 'Вот скриншот, посмотри', lastDate: now - 300 },
      { id: '-100', title: 'Рабочий чат', type: 'group', unread: 2, lastText: 'Скинула смету в файл', lastDate: now - 600 },
      { id: '777', title: 'Новости дизайна', type: 'channel', username: 'design_news', lastText: 'Подборка недели: 10 шрифтов', lastDate: now - 3600 },
      { id: '888', title: 'Помощник', type: 'bot', username: 'helper_bot', lastText: '/start', lastDate: now - 86400 }
    ],
    msgs: {
      '1': [
        { id: 101, chatId: '1', date: now - 3600, from: 'Анна', text: 'Привет! Ты уже посмотрел макет?', out: false },
        { id: 102, chatId: '1', date: now - 3000, from: 'Вы', text: 'Да, сегодня гляну', out: true },
        { id: 103, chatId: '1', date: now - 300, from: 'Анна', text: 'Вот скриншот, посмотри', out: false, media: 'photo' }
      ],
      '-100': [
        { id: 201, chatId: '-100', date: now - 4000, from: 'Олег', text: 'Созвон в 15:00', out: false },
        { id: 202, chatId: '-100', date: now - 3900, from: 'Вы', text: 'Буду', out: true },
        { id: 203, chatId: '-100', date: now - 600, from: 'Мария', text: 'Скинула смету в файл', out: false, media: 'document' }
      ],
      '777': [
        { id: 301, chatId: '777', date: now - 3600, from: 'Новости дизайна', text: 'Подборка недели: 10 шрифтов', out: false }
      ],
      '888': [{ id: 401, chatId: '888', date: now - 86400, from: 'Помощник', text: '/start', out: false }]
    }
  };
}

/** Кто вошёл: у основного и второго номера разные id, @username и имя. */
function meFor(phone: string): { id: string; username: string; firstName: string; lastName: string; phone: string } {
  if (phone === ALT_PHONE) {
    return { id: '77', username: 'alt_user', firstName: 'Пётр', lastName: 'Соколов', phone: ALT_PHONE };
  }
  return { id: '42', username: 'owner', firstName: 'Иван', lastName: 'Петров', phone: PHONE };
}

export function createTelegramBackend(): TgBackend {
  const state = seed();
  let connected = false;
  let currentPhone = PHONE;
  let pending: { phone: string; phoneCodeHash: string; apiId: number; apiHash: string } | null = null;
  let nextId = 1000;
  let incomingCb: ((msg: TgIncomingRaw) => void) | null = null;
  const voiceFiles = new Map<string, Buffer>();
  const mediaFiles = new Map<string, Buffer>();

  function filesRoot(): string {
    return join(process.env.PANEL_DATA_DIR ?? resolve(process.cwd(), 'data'), 'telegram', 'files');
  }
  function findChat(ref: string): TgDialog {
    const s = String(ref ?? '').trim();
    if (!s) throw new Error('PEER_ID_INVALID');
    const link = s.replace(/^https?:\/\/(?:t\.me|telegram\.me)\//i, '').replace(/^@/, '').split(/[/?#]/)[0].toLowerCase();
    const byId = state.chats.find((c) => c.id === s || c.id === s.replace(/^-100/, ''));
    if (byId) return byId;
    const byUser = state.chats.find((c) => (c.username ?? '').toLowerCase() === link);
    if (byUser) return byUser;
    const byTitle = state.chats.find((c) => c.title.toLowerCase() === s.toLowerCase()) ?? state.chats.find((c) => c.title.toLowerCase().includes(s.toLowerCase()));
    if (byTitle) return byTitle;
    throw new Error('PEER_ID_INVALID');
  }
  function needConnected(): void {
    if (!connected) throw new Error('AUTH_KEY_UNREGISTERED');
  }
  function msgsOf(chatId: string): FakeMsg[] {
    if (!state.msgs[chatId]) state.msgs[chatId] = [];
    return state.msgs[chatId];
  }

  return {
    async sendCode(apiId, apiHash, phone) {
      if (apiId !== API_ID) throw new Error('API_ID_INVALID');
      if (String(apiHash).toLowerCase() !== API_HASH) throw new Error('API_HASH_INVALID');
      if (phone !== PHONE && phone !== ALT_PHONE) throw new Error('PHONE_NUMBER_INVALID');
      pending = { phone, phoneCodeHash: 'fake-code-hash', apiId, apiHash };
      return { phoneCodeHash: 'fake-code-hash', maskedPhone: '+375••••••233', viaApp: true };
    },

    async qrLogin(_apiId, _apiHash, h) {
      h.onQr('tg://login?token=FAKE-QR-TOKEN', Date.now() + 30000);
      await new Promise((r) => setTimeout(r, 350));
      if (h.isCancelled()) throw new Error('AUTH_USER_CANCEL');
      const wantPwd = String(process.env.PANEL_TELEGRAM_FAKE_QR_PASSWORD ?? '');
      if (wantPwd) {
        for (let i = 0; i < 3; i++) {
          h.onPasswordHint?.('подсказка 2FA');
          let pwd = '';
          try {
            pwd = await h.onPassword('подсказка 2FA');
          } catch (e) {
            throw new Error('AUTH_USER_CANCEL');
          }
          if (h.isCancelled()) throw new Error('AUTH_USER_CANCEL');
          if (pwd === wantPwd) break;
          h.onPasswordError('Неверный облачный пароль Telegram (2FA)');
          if (i === 2) throw new Error('PASSWORD_HASH_INVALID');
        }
      }
      return {
        session: 'fake-session-qr',
        me: { id: '999000111', username: 'qr_user', firstName: 'QR', lastName: 'Login', phone: PHONE }
      };
    },
    async signInCode(p, code) {
      if (!pending) throw new Error('PHONE_CODE_EXPIRED');
      if (code !== CODE) throw new Error('PHONE_CODE_INVALID');
      return { ok: false, needPassword: true };
    },
    async signInPassword(p, password) {
      if (!pending) throw new Error('PHONE_CODE_EXPIRED');
      if (password !== PASSWORD) throw new Error('PASSWORD_HASH_INVALID');
      pending = null;
      connected = true;
      currentPhone = p.phone;
      return {
        session: SESSION + ':' + p.phone,
        me: meFor(p.phone)
      };
    },
    async cancelPending() {
      pending = null;
    },
    async connect(session, apiId, apiHash) {
      if (!String(session).startsWith(SESSION) || apiId !== API_ID || String(apiHash).toLowerCase() !== API_HASH) {
        throw new Error('AUTH_KEY_UNREGISTERED');
      }
      // Сессия помнит номер: по нему понимаем, чей это аккаунт и кого отдавать в me().
      currentPhone = String(session).includes(ALT_PHONE) ? ALT_PHONE : PHONE;
      connected = true;
    },
    isConnected() {
      return connected;
    },
    async me() {
      needConnected();
      return meFor(currentPhone);
    },
    async listChats(opts) {
      needConnected();
      // Тестовая задержка сети (PANEL_TELEGRAM_FAKE_LAG_MS): проверка, что входящие не ждут сверку.
      const lag = Number(process.env.PANEL_TELEGRAM_FAKE_LAG_MS ?? 0);
      if (lag > 0) await new Promise((res) => setTimeout(res, lag));
      let list = state.chats.slice();
      const filter = opts.filter ?? 'all';
      if (filter === 'unread') list = list.filter((c) => (c.unread ?? 0) > 0);
      if (filter === 'archive') list = [];
      const q = String(opts.query ?? '').trim().toLowerCase().replace(/^@/, '');
      if (q) list = list.filter((c) => c.title.toLowerCase().includes(q) || (c.username ?? '').toLowerCase().includes(q) || c.id === q);
      return { chats: list.slice(0, opts.limit ?? 30), total: list.length };
    },
    async chatInfo(ref) {
      needConnected();
      const c = findChat(ref);
      const about = c.type === 'channel' ? 'Канал о дизайне и шрифтах.' : c.type === 'group' ? 'Рабочие вопросы команды.' : '';
      const membersCount = c.type === 'group' ? 3 : c.type === 'channel' ? 120 : 0;
      return { chat: { ...c }, ...(about ? { about } : {}), ...(membersCount ? { membersCount } : {}) };
    },
    async members(ref, limit) {
      needConnected();
      const c = findChat(ref);
      if (c.type === 'user' || c.type === 'bot') throw new Error('CHAT_FORBIDDEN');
      const all = [
        { id: '501', name: 'Олег', username: 'oleg' },
        { id: '502', name: 'Мария' },
        { id: '42', name: 'Иван Петров', username: 'owner' }
      ];
      return all.slice(0, limit);
    },
    async readMessages(ref, opts) {
      needConnected();
      const c = findChat(ref);
      let list = msgsOf(c.id).slice().sort((a, b) => b.id - a.id);
      if (opts.offsetId) list = list.filter((m) => m.id < Number(opts.offsetId));
      return { chat: { ...c }, messages: list.slice(0, opts.limit) };
    },
    async searchMessages(opts) {
      needConnected();
      const q = String(opts.query).toLowerCase();
      if (opts.chat) {
        const c = findChat(opts.chat);
        const list = msgsOf(c.id).filter((m) => m.text.toLowerCase().includes(q)).sort((a, b) => b.id - a.id);
        return { chat: { ...c }, messages: list.slice(0, opts.limit) };
      }
      const out: (TgMessage & { chatTitle?: string })[] = [];
      for (const c of state.chats) {
        for (const m of msgsOf(c.id)) {
          if (m.text.toLowerCase().includes(q)) out.push({ ...m, chatTitle: c.title });
        }
      }
      out.sort((a, b) => b.date - a.date);
      return { messages: out.slice(0, opts.limit) };
    },
    async sendMessage(opts) {
      needConnected();
      const c = findChat(opts.chat);
      const msg: FakeMsg = { id: nextId++, chatId: c.id, date: Math.floor(Date.now() / 1000), from: 'Вы', text: opts.text, out: true, ...(opts.replyTo ? { replyTo: opts.replyTo } : {}) };
      msgsOf(c.id).push(msg);
      c.lastText = opts.text.slice(0, 120);
      c.lastDate = msg.date;
      return { chat: { ...c }, message: msg };
    },
    async sendVoice(opts) {
      needConnected();
      const c = findChat(opts.chat);
      const id = nextId++;
      const dur = Math.max(1, Math.round(Number(opts.durationSec) || 1));
      const msg: FakeMsg = {
        id,
        chatId: c.id,
        date: Math.floor(Date.now() / 1000),
        from: 'Вы',
        text: '',
        out: true,
        media: 'voice',
        ...(opts.replyTo ? { replyTo: opts.replyTo } : {})
      };
      msgsOf(c.id).push(msg);
      voiceFiles.set(c.id + ':' + id, Buffer.from(opts.ogg));
      c.lastText = '[голосовое ' + dur + ' с]';
      c.lastDate = msg.date;
      return { chat: { ...c }, message: msg };
    },
    async sendMedia(opts) {
      needConnected();
      const c = findChat(opts.chat);
      let buf: Buffer;
      try {
        buf = readFileSync(opts.path);
      } catch {
        throw new Error('Файл не найден: ' + opts.path);
      }
      const ext = String(opts.path).split('.').pop()?.toLowerCase() ?? '';
      const isImg = ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext);
      const kind = opts.kind === 'photo' ? 'photo' : opts.kind === 'document' ? 'document' : isImg ? 'photo' : 'document';
      if (kind === 'photo' && !isImg) throw new Error('Для send_photo нужен файл изображения (jpg, png, webp или gif)');
      const id = nextId++;
      const date = Math.floor(Date.now() / 1000);
      const caption = String(opts.caption ?? '');
      const msg: FakeMsg = {
        id,
        chatId: c.id,
        date,
        from: 'Вы',
        text: caption,
        out: true,
        media: kind,
        ...(opts.replyTo ? { replyTo: opts.replyTo } : {})
      };
      msgsOf(c.id).push(msg);
      mediaFiles.set(c.id + ':' + id, buf);
      c.lastText = (caption || (kind === 'photo' ? '[фото]' : '[файл]')).slice(0, 120);
      c.lastDate = date;
      return { chat: { ...c }, message: msg, kind };
    },
    async forwardMessages(opts) {
      needConnected();
      const from = findChat(opts.from);
      const to = findChat(opts.to);
      const ids: number[] = [];
      for (const id of opts.ids) {
        const src = msgsOf(from.id).find((m) => m.id === id);
        if (!src) throw new Error('MESSAGE_ID_INVALID');
        const copy: FakeMsg = { ...src, id: nextId++, chatId: to.id, out: false, from: src.from };
        msgsOf(to.id).push(copy);
        ids.push(copy.id);
      }
      to.lastText = 'Переслано: ' + ids.length;
      to.lastDate = Math.floor(Date.now() / 1000);
      return { chat: { ...to }, ids };
    },
    async deleteMessages(ref, ids) {
      needConnected();
      const c = findChat(ref);
      const before = msgsOf(c.id).length;
      const list = msgsOf(c.id).filter((m) => !ids.includes(m.id));
      state.msgs[c.id] = list;
      return { chat: { ...c }, deleted: before - list.length };
    },
    async markRead(ref, maxId) {
      needConnected();
      const c = findChat(ref);
      c.unread = 0;
      return { chat: { ...c } };
    },
    async downloadMedia(ref, id) {
      needConnected();
      const c = findChat(ref);
      const m = msgsOf(c.id).find((x) => x.id === id);
      if (!m) throw new Error('MESSAGE_ID_INVALID');
      if (!m.media) throw new Error('У сообщения нет вложения');
      const dir = join(filesRoot(), c.id);
      mkdirSync(dir, { recursive: true });
      const stored = m.media === 'voice' ? voiceFiles.get(c.id + ':' + id) : mediaFiles.get(c.id + ':' + id);
      const name = m.media === 'photo' ? 'photo_' + id + '.jpg' : m.media === 'voice' ? 'voice_' + id + '.ogg' : 'file_' + id + '.bin';
      const path = join(dir, id + '_' + name);
      const buf = stored ?? (m.media === 'photo' ? Buffer.from('fake-jpeg-bytes:' + id) : Buffer.from('fake-document-bytes:' + id));
      writeFileSync(path, buf);
      return {
        path,
        name,
        kind: m.media,
        size: buf.length,
        ...(m.media === 'photo' ? { mime: 'image/jpeg' } : m.media === 'voice' ? { mime: 'audio/ogg' } : m.media === 'document' ? { mime: 'application/octet-stream' } : {})
      };
    },
    async createBot(opts) {
      needConnected();
      const cleanName = String(opts.name ?? '').trim().slice(0, 64);
      const uname = String(opts.username ?? '').trim().replace(/^@/, '');
      if (!cleanName) return { ok: false, error: 'Пустое имя бота' };
      if (!/^[A-Za-z][A-Za-z0-9_]{3,30}bot$/i.test(uname)) {
        return { ok: false, error: 'Username бота: 5–32 символа, латиница/цифры/подчёркивание и обязательно заканчивается на «bot»' };
      }
      if (/taken/i.test(uname)) {
        return { ok: false, error: 'Sorry, this username is already taken' };
      }
      return { ok: true, token: '123456789:AAFakeBot_' + uname + '_' + 'x'.repeat(12), username: uname.toLowerCase(), name: cleanName };
    },

    onIncoming(cb: (msg: TgIncomingRaw) => void) {
      incomingCb = cb;
    },
    simulateIncoming(msg: TgIncomingRaw) {
      if (incomingCb) incomingCb(msg);
    },
    async disconnect() {
      connected = false;
      pending = null;
    }
  } satisfies TgBackend;
}
