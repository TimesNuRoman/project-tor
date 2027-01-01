/**
 * Инструмент агента «telegram» — Telegram пользователя (режим аккаунта): диалоги,
 * чтение и поиск сообщений, отправка и пересылка, вложения. Схема отдельная
 * (как github/hosting), сессию и код входа хранит только личный сервер.
 *
 * Аккаунтов может быть несколько: без поля account работа идёт с основным,
 * с полем account — с указанным (по подписи, id, @username или телефону),
 * action: accounts — список подключённых аккаунтов.
 */
import type { ToolSchema } from '@panel/core';
import { TG_NEED_SETUP, telegramRun, telegramStatus, type TelegramStatus, type TgAccountView } from './telegram';
import { getNotifyPrefs } from './notify';

export const TELEGRAM_TOOL_SCHEMA: ToolSchema = {
  name: 'telegram',
  description:
    'Telegram пользователя (его аккаунт, вход Интеграции → Телеграм): чаты и сообщения от его имени. ' +
    'О новых входящих приложение показывает уведомление; action inbox — недавние входящие, send — ответить (replyTo). ' +
    'Звонки Telegram: call — позвонить пользователю и говорить голосом (chat, goal — зачем звонок и что нужно сказать, greeting — первая фраза, waitMs — сколько ждать ответа); call_status — активный и входящие звонки; ' +
    'call_answer — ответить на входящий звонок (callId, goal, greeting); call_hangup — завершить звонок; call_say — сказать фразу в активном звонке (text). Голос собеседника распознаётся, ответ озвучивается. ' +
    'action: status|accounts|inbox|test|chats|chat_info|members|read|search|send|send_voice|call|call_status|call_answer|call_hangup|call_say|send_photo|send_file|forward|delete|mark_read|download|bots|bot_create|bot_add|bot_info|bot_set|bot_commands|bot_webhook|bot_send|bot_updates|bot_remove. ' +
    'Аккаунтов может быть несколько: без account — основной, с account — указанный (подпись, id, @username, телефон), ' +
    'accounts — список всех подключённых. ' +
    'chat — имя, @username, id, t.me/…; chats — filter all|unread|archive, query; read — offsetId, topic; ' +
    'search — query, chat; send — text, replyTo; send_voice — text (озвучить и отправить голосовым; голос и скорость берутся из настроек мини-чата, можно указать voice, speed, replyTo); ' +
    'send_photo — отправить фото из файла на компьютере (path — путь к jpg/png/webp/gif, caption, replyTo); send_file — отправить любой файл документом (path, caption, replyTo). Для отправки фото и файлов в Telegram всегда используй send_photo/send_file, а не инструмент computer. ' +
    'forward — from, to, ids; delete — ids; download — id. ' +
    'Боты: bots — список подключённых; bot_create — создать нового бота через @BotFather (name — имя, username — @username, заканчивается на bot; account — с какого аккаунта писать @BotFather); ' +
    'bot_add — подключить готового бота по токену (token); bot_remove — отключить (bot); bot_info — профиль, команды и webhook (bot); ' +
    'bot_set — изменить имя/описание (name, description, shortDescription); bot_commands — показать или задать команды (commands — строки «start — Запуск бота», clear:true — удалить); ' +
    'bot_webhook — показать или задать webhook (webhook — https-адрес, "-" или clear:true — удалить); bot_send — отправить сообщение от имени бота (bot, chat — id/@username, text, replyTo); bot_updates — последние сообщения, которые написали боту. ' +
    'Сообщения боту приходят в мини-чат как входящие Telegram с пометкой @username бота — отвечай на них через bot_send от имени бота. ' +
    'Не подключён — сказать пользователю открыть Интеграции → Телеграм и войти по номеру телефона и коду (api_id/api_hash приложения уже встроены).',
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', description: 'status | accounts | inbox | test | chats | chat_info | members | read | search | send | send_voice | call | call_status | call_answer | call_hangup | call_say | send_photo | send_file | forward | delete | mark_read | download | bots | bot_create | bot_add | bot_info | bot_set | bot_commands | bot_webhook | bot_send | bot_updates | bot_remove' },
      account: { type: 'string', description: 'Аккаунт: подпись, id, @username или телефон. Пусто — основной' },
      chat: { type: 'string', description: 'Чат: имя, @username, id или ссылка t.me/…' },
      to: { type: 'string', description: 'Чат-получатель для forward' },
      from: { type: 'string', description: 'Чат-источник для forward' },
      query: { type: 'string', description: 'Поиск: часть названия чата (chats) или текст (search)' },
      filter: { type: 'string', description: 'Фильтр чатов: all, unread, archive' },
      limit: { type: 'number', description: 'Сколько чатов или сообщений вернуть (по умолчанию 30/20)' },
      offsetId: { type: 'number', description: 'Показать сообщения старше этого id' },
      topic: { type: 'number', description: 'Тема форума (id темы)' },
      ids: { type: 'array', description: 'Id сообщений для forward или delete', items: { type: 'number' } },
      id: { type: 'number', description: 'Id сообщения (download, delete)' },
      text: { type: 'string', description: 'Текст сообщения для send или озвучки для send_voice' },
      path: { type: 'string', description: 'Путь к файлу на компьютере для send_photo/send_file (например фото или скриншот)' },
      caption: { type: 'string', description: 'Подпись к фото или файлу для send_photo/send_file (до 1024 символов)' },
      replyTo: { type: 'number', description: 'Id сообщения, на которое отвечаем (send, send_voice, send_photo, send_file, bot_send)' },
      voice: { type: 'string', description: 'Голос для send_voice: имя/id голоса (пусто — выбранный в мини-чате)' },
      speed: { type: 'number', description: 'Скорость речи для send_voice: 0.6–1.6 (пусто — выбранная в мини-чате)' },
      bot: { type: 'string', description: 'Бот для действий управления: id, @username или имя' },
      token: { type: 'string', description: 'Токен бота от @BotFather (bot_add)' },
      username: { type: 'string', description: 'Username нового бота для bot_create (латиница, заканчивается на bot)' },
      name: { type: 'string', description: 'Имя бота (bot_create, bot_set)' },
      description: { type: 'string', description: 'Описание бота для bot_set (что умеет, до 512 символов)' },
      shortDescription: { type: 'string', description: 'Короткое описание бота для bot_set (до 120 символов)' },
      commands: { type: 'string', description: 'Команды бота для bot_commands: по одной в строке, например «start — Запуск бота»' },
      webhook: { type: 'string', description: 'URL webhook для bot_webhook (https://…); "-" — удалить; пусто — показать' },
      clear: { type: 'boolean', description: 'Очистить команды (bot_commands) или удалить webhook (bot_webhook)' },
      goal: { type: 'string', description: 'Цель звонка: зачем звонишь и что нужно сказать/узнать (call, call_answer)' },
      greeting: { type: 'string', description: 'Первая фраза в звонке (call, call_answer)' },
      callId: { type: 'string', description: 'Id входящего звонка для call_answer' },
      waitMs: { type: 'number', description: 'Сколько ждать ответа/соединения, мс (call, call_answer)' }
    },
    required: ['action']
  }
};

export interface TelegramOut {
  summary: string;
}

const MAX_OUT = 6500;
const TYPE_LABEL: Record<string, string> = {
  user: 'личка',
  group: 'группа',
  channel: 'канал',
  bot: 'бот'
};
const MEDIA_LABEL: Record<string, string> = {
  photo: 'фото',
  document: 'файл',
  voice: 'голосовое',
  audio: 'аудио',
  video: 'видео',
  video_note: 'кружок',
  gif: 'GIF',
  sticker: 'стикер',
  geo: 'геолокация',
  contact: 'контакт',
  poll: 'опрос',
  dice: 'кубик',
  media: 'вложение'
};

function cap(s: string): string {
  const t = String(s ?? '');
  return t.length > MAX_OUT ? t.slice(0, MAX_OUT) + '\n… (обрезано)' : t;
}
function tr(s: unknown, n: number): string {
  const t = String(s ?? '');
  return t.length > n ? t.slice(0, n) + '…' : t;
}
function humanBytes(n: number): string {
  const v = Number(n) || 0;
  if (v < 1024) return v + ' Б';
  if (v < 1024 * 1024) return (v / 1024).toFixed(1) + ' КБ';
  return (v / 1024 / 1024).toFixed(1) + ' МБ';
}
function clock(sec: number): string {
  const n = Number(sec) || 0;
  if (!n) return '';
  const d = new Date(n * 1000);
  const p = (x: number) => String(x).padStart(2, '0');
  return p(d.getHours()) + ':' + p(d.getMinutes());
}
function chatLine(c: Record<string, unknown>): string {
  const type = String(c.type ?? '');
  const parts = [TYPE_LABEL[type] ?? type];
  if (c.username) parts.push('@' + String(c.username));
  if (Number(c.unread)) parts.push('непрочитанных: ' + String(c.unread));
  if (c.archived) parts.push('архив');
  const tail = c.lastText ? ' · последнее: «' + tr(c.lastText, 90) + '»' : '';
  return '- ' + String(c.title ?? '?') + ' (' + parts.filter(Boolean).join(' · ') + ')' + tail;
}
function msgLine(m: Record<string, unknown>, withChat?: string): string {
  const media = m.media ? '[' + (MEDIA_LABEL[String(m.media)] ?? String(m.media)) + '] ' : '';
  const from = String(m.from ?? '');
  const date = clock(Number(m.date));
  const head = [date, from].filter(Boolean).join(' ');
  const chat = withChat ? withChat + ' · ' : '';
  return '- ' + chat + (head ? head + ': ' : '') + media + tr(m.text || '(без текста)', 500) + ' · id ' + String(m.id ?? '?');
}

function failOf(r: Record<string, unknown>, fallback = 'Телеграм не выполнил действие'): TelegramOut {
  const err = String(r.error ?? '');
  if (/не подключён|войди в аккаунт/i.test(err)) return { summary: err && /Аккаунт «/.test(err) ? 'Телеграм: ' + err : TG_NEED_SETUP };
  return { summary: 'Телеграм: ' + (err || fallback) };
}

function acctName(a: Record<string, unknown>): string {
  const t = (a.account ?? {}) as Record<string, unknown>;
  const label = String(t.label ?? '').trim();
  const un = String(t.username ?? '').trim();
  if (label) return label;
  if (un) return '@' + un;
  return String(t.id ?? '');
}

function fmtAccounts(list: TgAccountView[]): string {
  if (!list.length) return TG_NEED_SETUP;
  const lines = list.map((a) => {
    const me = a.me;
    const name = me ? [me.firstName, me.lastName].filter(Boolean).join(' ') : '';
    const who = [name, me?.username ? '@' + me.username : ''].filter(Boolean).join(' ');
    const tags = [
      a.id,
      a.isDefault ? 'основной' : '',
      a.configured ? (a.connected ? 'на связи' : 'подключён') : 'не завершён вход',
      who,
      a.phone ? 'тел. ' + a.phone : ''
    ].filter(Boolean);
    return '- ' + (a.label || a.id) + ' · ' + tags.join(' · ');
  });
  const def = list.find((a) => a.isDefault);
  return (
    'Аккаунты Телеграм (' + list.length + '):\n' + lines.join('\n') + '\n' +
    'По умолчанию агент работает с основным' + (def ? ' («' + (def.label || def.id) + '»)' : '') + '. ' +
    'Чтобы взять другой — укажи account: подпись, id, @username или телефон.'
  );
}

function fmtStatus(st: TelegramStatus): string {
  if (!st?.configured || !st.me) return TG_NEED_SETUP;
  const me = st.me;
  const name = [me.firstName, me.lastName].filter(Boolean).join(' ') || 'аккаунт';
  const who = me.username ? name + ' (@' + me.username + ')' : name;
  const total = st.accounts?.length ?? 1;
  const others = (st.accounts ?? []).filter((a) => a.configured && !a.isDefault);
  const multi =
    total > 1
      ? '\nАккаунтов подключено: ' + total + (others.length ? ' (ещё: ' + others.map((a) => '«' + (a.label || a.id) + '»').join(', ') + ')' : '') +
        '. Другой аккаунт — полем account (подпись, id, @username или телефон), список — action: accounts.'
      : '\nМожно подключить ещё один аккаунт в Интеграции → Телеграм; тогда аккаунт выбирается полем account.';
  return (
    'Телеграм подключён: ' + who + '.' + multi + '\n' +
    'Доступно: inbox — недавние входящие (на новые приходит уведомление); chats, chat_info, members — чаты и участники; read, search — сообщения и поиск; send, forward, delete, mark_read — отправка и порядок; download — вложения.'
  );
}

function fmtResult(action: string, r: Record<string, unknown>): TelegramOut {
  if (!r.ok) return failOf(r);
  if (action === 'accounts') {
    return { summary: fmtAccounts(Array.isArray(r.accounts) ? (r.accounts as TgAccountView[]) : []) };
  }
  if (action === 'inbox') {
    const list = Array.isArray(r.events) ? (r.events as Record<string, unknown>[]) : [];
    const auto = r.autoReply !== false ? ' Автоответ агента включён (отвечает на личные входящие сразу).' : '';
    if (!list.length) return { summary: 'Новых входящих сообщений в Telegram нет.' + auto };
    const lines = list.map((e) => {
      const media = e.media ? '[' + (MEDIA_LABEL[String(e.media)] ?? String(e.media)) + '] ' : '';
      const type = String(e.chatType ?? '');
      const typeLabel = TYPE_LABEL[type] ?? type;
      return (
        '- ' + String(e.chatTitle ?? '?') + (typeLabel ? ' · ' + typeLabel : '') +
        ' · от ' + String(e.from ?? '?') + ': ' + media + tr(e.text || '(без текста)', 400) +
        ' · chat id ' + String(e.chatId ?? '?') + ' · id ' + String(e.messageId ?? '?')
      );
    });
    return { summary: cap('Входящие сообщения Телеграм (' + list.length + '):\n' + lines.join('\n') + (auto ? '\n' + auto.trim() : '')) };
  }
  if (action === 'call' || action === 'call_answer' || action === 'call_hangup' || action === 'call_say' || action === 'call_status') {
    const c = r.call && typeof r.call === 'object' ? (r.call as Record<string, unknown>) : r.active && typeof r.active === 'object' ? (r.active as Record<string, unknown>) : null;
    if (action === 'call_hangup') return { summary: 'Звонок завершён.' };
    if (action === 'call_say') return { summary: 'Фраза сказана в звонке.' };
    if (action === 'call_status') {
      const inc = Array.isArray(r.incoming) ? (r.incoming as Record<string, unknown>[]) : [];
      let out = c ? 'Активный звонок: ' + String(c.title ?? c.userId ?? '') + ' · ' + String(c.phase ?? '') + (c.error ? ' · ' + String(c.error) : '') + '.' : 'Активного звонка нет.';
      if (inc.length) out += ' Входящие: ' + inc.map((i) => String(i.id ?? '') + ' от ' + String(i.userId ?? '')).join(', ') + '.';
      return { summary: out };
    }
    if (!c) return { summary: 'Звонок не начат.' };
    const phase = String(c.phase ?? '');
    return {
      summary:
        (action === 'call_answer' ? 'Отвечаем на звонок ' : 'Звоним ') + String(c.title || c.userId || '') + ': ' + phase +
        (c.error ? ' · ' + String(c.error) : '') +
        (phase === 'connected' ? ' — соединение установлено, агент говорит голосом.' : phase === 'calling' ? ' — ждём, пока собеседник ответит.' : '')
    };
  }
  if (action === 'test') return { summary: 'Телеграм на связи: ' + String(r.summary ?? 'вход работает') + '.' };
  if (action === 'chats') {
    const list = Array.isArray(r.chats) ? (r.chats as Record<string, unknown>[]) : [];
    if (!list.length) return { summary: 'В Телеграме нет чатов по этому фильтру.' };
    const filter = String(r.filter ?? 'all');
    const label = filter === 'unread' ? 'непрочитанные' : filter === 'archive' ? 'архив' : 'все';
    return { summary: cap('Диалоги Телеграм (' + label + ', ' + (Number(r.total) || list.length) + '):\n' + list.map(chatLine).join('\n')) };
  }
  if (action === 'chat_info') {
    const c = (r.chat ?? {}) as Record<string, unknown>;
    const lines = [chatLine({ ...c, lastText: undefined }).replace(/^\- /, 'Чат «').replace(/ \(/, '» (')];
    lines.push('id: ' + String(c.id ?? '?') + (c.username ? ' · @' + String(c.username) : ''));
    if (r.membersCount) lines.push('участников: ' + String(r.membersCount));
    if (r.about) lines.push('о чате: ' + tr(r.about, 600));
    return { summary: cap(lines.join('\n')) };
  }
  if (action === 'members') {
    const list = Array.isArray(r.members) ? (r.members as Record<string, unknown>[]) : [];
    const title = String((r.chat as Record<string, unknown> | undefined)?.title ?? '');
    if (!list.length) return { summary: 'В чате «' + title + '» не видно участников.' };
    return {
      summary: cap(
        'Участники чата «' + title + '» (' + list.length + '):\n' +
          list.map((m) => '- ' + String(m.name ?? '?') + (m.username ? ' (@' + String(m.username) + ')' : '') + (m.bot ? ' · бот' : '') + ' · id ' + String(m.id ?? '')).join('\n')
      )
    };
  }
  if (action === 'read') {
    const list = Array.isArray(r.messages) ? (r.messages as Record<string, unknown>[]) : [];
    const title = String((r.chat as Record<string, unknown> | undefined)?.title ?? '');
    if (!list.length) return { summary: 'В чате «' + title + '» нет сообщений' + (r.offsetId ? ' старше указанного' : '') + '.' };
    const chrono = list.slice().reverse();
    return { summary: cap('Чат «' + title + '» (последние ' + list.length + ' сообщений):\n' + chrono.map((m) => msgLine(m)).join('\n')) };
  }
  if (action === 'search') {
    const list = Array.isArray(r.messages) ? (r.messages as Record<string, unknown>[]) : [];
    const q = String(r.query ?? '');
    if (!list.length) return { summary: 'В Телеграме не нашлось сообщений по «' + q + '».' };
    return {
      summary: cap(
        'Найдено сообщений по «' + q + '»: ' + list.length + '\n' +
          list.map((m) => msgLine(m, String(m.chatTitle ?? ''))).join('\n')
      )
    };
  }
  if (action === 'send') {
    const title = String((r.chat as Record<string, unknown> | undefined)?.title ?? '');
    const m = (r.message ?? {}) as Record<string, unknown>;
    return { summary: 'Сообщение отправлено в чат «' + title + '» (id ' + String(m.id ?? '?') + '): «' + tr(m.text ?? '', 160) + '».' };
  }
  if (
    action === 'send_photo' || action === 'photo' || action === 'send_picture' || action === 'sendpicture' || action === 'photo_message' || action === 'фото' ||
    action === 'send_file' || action === 'send_document' || action === 'document' || action === 'send_doc' || action === 'file_message' ||
    action === 'send_media' || action === 'media_message' || action === 'attach'
  ) {
    const title = String((r.chat as Record<string, unknown> | undefined)?.title ?? '');
    const m = (r.message ?? {}) as Record<string, unknown>;
    const media = String(r.kind ?? m.media ?? '');
    const label = media === 'photo' ? 'Фото' : 'Файл';
    const cap = m.text ? ' с подписью «' + tr(m.text, 160) + '»' : '';
    return { summary: label + ' отправлено в чат «' + title + '» (id ' + String(m.id ?? '?') + ')' + cap + '.' };
  }
  if (action === 'send_voice') {
    const title = String((r.chat as Record<string, unknown> | undefined)?.title ?? '');
    const msgs = Array.isArray(r.messages) ? (r.messages as { id?: number; durationSec?: number }[]) : [];
    const ids = msgs.map((m) => String(m?.id ?? '?')).join(', ');
    const sec = Number(r.durationSec) || 0;
    return {
      summary:
        'Голосовое отправлено в чат «' + title + '»' + (ids ? ' (id ' + ids + ')' : '') +
        (sec ? ', длина ' + (Math.round(sec * 10) / 10).toFixed(1) + ' с' : '') +
        (Number(r.parts) > 1 ? ', частей: ' + Number(r.parts) : '') + '.'
    };
  }
  if (action === 'forward') {
    const title = String((r.chat as Record<string, unknown> | undefined)?.title ?? '');
    const ids = Array.isArray(r.ids) ? (r.ids as unknown[]) : [];
    return { summary: 'Переслано сообщений: ' + ids.length + ' в чат «' + title + '»' + (ids.length ? ' (новые id ' + ids.map(String).join(', ') + ')' : '') + '.' };
  }
  if (action === 'delete') {
    const title = String((r.chat as Record<string, unknown> | undefined)?.title ?? '');
    return { summary: 'Удалено сообщений: ' + (Number(r.deleted) || 0) + ' из чата «' + title + '».' };
  }
  if (action === 'mark_read') {
    const title = String((r.chat as Record<string, unknown> | undefined)?.title ?? '');
    return { summary: 'Чат «' + title + '» отмечен прочитанным.' };
  }
  if (action === 'download') {
    const kind = MEDIA_LABEL[String(r.kind ?? '')] ?? String(r.kind ?? 'вложение');
    return {
      summary:
        'Вложение сохранено на компьютер: ' + String(r.path ?? '') + ' (' + kind + ', ' + humanBytes(Number(r.size) || 0) + ', имя ' + String(r.name ?? '') + '). ' +
        'Файл можно открыть или обработать инструментами компьютера.'
    };
  }
  const botObj = (r.bot ?? {}) as Record<string, unknown>;
  const botTag = (b: Record<string, unknown>) =>
    (b.username ? '@' + String(b.username) : String(b.id ?? '?')) +
    (b.name ? ' — ' + String(b.name) : '') +
    (b.id ? ' (id ' + String(b.id) + ')' : '');
  if (action === 'bots' || action === 'bot_list' || action === 'list_bots') {
    const list = Array.isArray(r.bots) ? (r.bots as Record<string, unknown>[]) : [];
    if (!list.length) {
      return { summary: 'Telegram-боты: пока ни одного. Создай нового через @BotFather (bot_create: name, username) или подключи готового по токену (bot_add: token).' };
    }
    return {
      summary: cap(
        'Telegram-боты (' + list.length + '):\n' +
          list.map((b, i) => i + 1 + '. ' + botTag(b) + (b.tokenHint ? ' · токен ' + String(b.tokenHint) : '')).join('\n') +
          '\nУправление — полем bot (id или @username): bot_info, bot_set, bot_commands, bot_webhook, bot_send, bot_updates, bot_remove.'
      )
    };
  }
  if (action === 'bot_add' || action === 'add_bot') {
    return { summary: 'Бот подключён: ' + botTag(botObj) + '. Токен сохранён на личном сервере; управлять — действиями bot_info, bot_set, bot_commands, bot_webhook, bot_send.' };
  }
  if (action === 'bot_create' || action === 'create_bot' || action === 'new_bot') {
    return { summary: 'Бот создан через @BotFather и подключён: ' + botTag(botObj) + '. Можно задать описание (bot_set) и команды (bot_commands).' };
  }
  if (action === 'bot_remove' || action === 'remove_bot' || action === 'bot_delete' || action === 'delete_bot') {
    const rem = (r.removed ?? botObj) as Record<string, unknown>;
    return { summary: 'Бот отключён от мини-чата: ' + botTag(rem) + '. Сам бот в Telegram остаётся у @BotFather.' };
  }
  if (action === 'bot_info' || action === 'bot_get' || action === 'get_bot' || action === 'bot_status') {
    const p = (r.profile ?? {}) as Record<string, unknown>;
    const cmds = Array.isArray(r.commands) ? (r.commands as Record<string, unknown>[]) : [];
    const hook = (r.webhook ?? {}) as Record<string, unknown>;
    const lines = ['Бот ' + botTag(botObj) + (botObj.tokenHint ? ' · токен ' + String(botObj.tokenHint) : '')];
    if (p.name) lines.push('Имя: ' + String(p.name));
    if (p.description) lines.push('Описание: ' + tr(p.description, 400));
    if (p.shortDescription) lines.push('Короткое описание: ' + tr(p.shortDescription, 200));
    lines.push(
      cmds.length
        ? 'Команды (' + cmds.length + '): ' + cmds.map((c) => '/' + String(c.command ?? '') + ' — ' + tr(c.description ?? '', 120)).join('; ')
        : 'Команды: не заданы'
    );
    if (hook.url) {
      lines.push('Webhook: ' + String(hook.url) + (Number(hook.pending) ? ' · в очереди: ' + String(hook.pending) : ''));
    } else {
      lines.push('Webhook: не установлен — сообщения боту приходят в мини-чат сами (журнал можно смотреть через bot_updates)');
    }
    if (hook.lastError) lines.push('Последняя ошибка webhook: ' + tr(hook.lastError, 200));
    return { summary: cap(lines.join('\n')) };
  }
  if (action === 'bot_set' || action === 'bot_update' || action === 'update_bot') {
    const upd = Array.isArray(r.updated) ? (r.updated as unknown[]) : [];
    const label: Record<string, string> = { name: 'имя', description: 'описание', shortDescription: 'короткое описание' };
    return { summary: 'Профиль бота ' + botTag(botObj) + ' обновлён: ' + upd.map((u) => label[String(u)] ?? String(u)).join(', ') + '.' };
  }
  if (action === 'bot_commands' || action === 'bot_set_commands' || action === 'set_commands' || action === 'bot_get_commands') {
    const cmds = Array.isArray(r.commands) ? (r.commands as Record<string, unknown>[]) : [];
    if (!cmds.length) return { summary: r.updated ? 'Команды бота ' + botTag(botObj) + ' очищены.' : 'У бота ' + botTag(botObj) + ' команд нет.' };
    return {
      summary: cap(
        (r.updated ? 'Команды бота ' + botTag(botObj) + ' обновлены (' + cmds.length + '):\n' : 'Команды бота ' + botTag(botObj) + ' (' + cmds.length + '):\n') +
          cmds.map((c) => '/' + String(c.command ?? '') + ' — ' + tr(c.description ?? '', 160)).join('\n')
      )
    };
  }
  if (action === 'bot_webhook' || action === 'bot_set_webhook' || action === 'set_webhook' || action === 'bot_get_webhook') {
    const hook = (r.webhook ?? {}) as Record<string, unknown>;
    if (hook.url) {
      return {
        summary:
          'Webhook бота ' + botTag(botObj) + ': ' + String(hook.url) +
          (Number(hook.pending) ? ' · в очереди: ' + String(hook.pending) : '') +
          (hook.lastError ? ' · ошибка: ' + tr(hook.lastError, 160) : '') + '.'
      };
    }
    return { summary: 'Webhook у бота ' + botTag(botObj) + ' не установлен' + (r.updated ? ' (удалён)' : '') + '.' };
  }
  if (action === 'bot_send' || action === 'send_bot_message' || action === 'bot_message') {
    const m = (r.message ?? {}) as Record<string, unknown>;
    return { summary: 'Бот ' + botTag(botObj) + ' отправил сообщение в чат ' + String(r.chat ?? '?') + ' (id ' + String(m.id ?? '?') + ')' + (m.replyTo ? ' в ответ на ' + String(m.replyTo) : '') + ': «' + tr(m.text ?? '', 160) + '».' };
  }
  if (action === 'bot_updates' || action === 'bot_get_updates' || action === 'get_bot_updates') {
    const list = Array.isArray(r.updates) ? (r.updates as Record<string, unknown>[]) : [];
    if (!list.length) return { summary: 'Новых обновлений у бота ' + botTag(botObj) + ' нет.' };
    const lines = list.map((u) => {
      const m = (u.message ?? {}) as Record<string, unknown>;
      if (!m.text && !m.id) return '- обновление ' + String(u.updateId ?? '?') + ' (без сообщения)';
      const who = [m.from, m.username ? '@' + String(m.username) : ''].filter(Boolean).join(' ');
      return '- ' + String(who || '?') + ' · чат ' + String(m.chatId ?? '?') + ' (' + String(m.chatType ?? '?') + '): ' + tr(m.text || '(без текста)', 400) + ' · update_id ' + String(u.updateId ?? '?');
    });
    return { summary: cap('Обновления бота ' + botTag(botObj) + ' (' + list.length + '):\n' + lines.join('\n')) };
  }
  return { summary: 'Телеграм: действие выполнено.' };
}

/** Выполнить действие инструмента «telegram». */
export async function runTelegramAction(input: Record<string, unknown>): Promise<TelegramOut> {
  const action = String(input.action ?? '').trim().toLowerCase();
  try {
    if (action === 'status' || action === 'info' || action === '') {
      const st = await telegramStatus();
      return { summary: fmtStatus(st) };
    }
    if (action === 'accounts' || action === 'list_accounts' || action === 'аккаунты') {
      const st = await telegramStatus();
      return { summary: fmtAccounts(st.accounts ?? []) };
    }
    const params: Record<string, unknown> = {};
    const str = (v: unknown) => String(v ?? '').trim();
    const num = (v: unknown) => (v === undefined || v === null || v === '' ? undefined : Number(v));
    const acct = str(input.account ?? input.accountId ?? input.tgAccount);
    if (acct) params.account = acct;
    if (action === 'chats' || action === 'list_chats' || action === 'dialogs') {
      if (input.query !== undefined) params.query = str(input.query);
      if (input.chat !== undefined && input.query === undefined) params.query = str(input.chat);
      if (input.filter !== undefined) params.filter = str(input.filter).toLowerCase();
      if (input.limit !== undefined) params.limit = num(input.limit);
    } else if (action === 'send' || action === 'send_message') {
      params.chat = str(input.chat ?? input.to);
      params.text = String(input.text ?? input.message ?? input.content ?? '');
      if (input.replyTo !== undefined) params.replyTo = num(input.replyTo);
    } else if (
      action === 'send_photo' || action === 'photo' || action === 'send_picture' || action === 'sendpicture' || action === 'photo_message' || action === 'фото' ||
      action === 'send_file' || action === 'send_document' || action === 'document' || action === 'send_doc' || action === 'file_message' ||
      action === 'send_media' || action === 'media_message' || action === 'attach'
    ) {
      params.chat = str(input.chat ?? input.to);
      params.path = str(input.path ?? input.file ?? input.photo ?? input.media);
      if (input.caption !== undefined) params.caption = String(input.caption);
      else if (input.text !== undefined) params.caption = String(input.text);
      if (input.replyTo !== undefined) params.replyTo = num(input.replyTo);
    } else if (action === 'send_voice' || action === 'voice' || action === 'voice_message' || action === 'голосовое') {
      params.chat = str(input.chat ?? input.to);
      params.text = String(input.text ?? input.message ?? input.content ?? '');
      if (input.replyTo !== undefined) params.replyTo = num(input.replyTo);
      // Голос и скорость по умолчанию — те, что выбраны в мини-чате (Настройки → Голос).
      let prefs: { localVoice?: string; speed?: number } = {};
      try {
        prefs = getNotifyPrefs() as { localVoice?: string; speed?: number };
      } catch {
        prefs = {};
      }
      if (input.voice !== undefined && str(input.voice)) params.voice = str(input.voice);
      else if (prefs.localVoice) params.voice = prefs.localVoice;
      if (input.speed !== undefined && num(input.speed) !== undefined) params.speed = num(input.speed);
      else if (Number.isFinite(Number(prefs.speed)) && Number(prefs.speed) > 0) params.speed = Number(prefs.speed);
    } else if (action === 'call' || action === 'call_start' || action === 'phone_call' || action === 'позвони' || action === 'звонок') {
      params.chat = str(input.chat ?? input.to ?? input.user ?? input.peer);
      if (input.goal !== undefined) params.goal = String(input.goal ?? input.task ?? input.purpose ?? '');
      else if (input.purpose !== undefined) params.goal = String(input.purpose);
      else if (input.task !== undefined) params.goal = String(input.task);
      if (input.greeting !== undefined) params.greeting = String(input.greeting);
      if (input.waitMs !== undefined && num(input.waitMs) !== undefined) params.waitMs = num(input.waitMs);
    } else if (action === 'call_answer' || action === 'answer_call' || action === 'ответь_на_звонок') {
      const cid = str(input.callId ?? input.id);
      if (cid) params.callId = cid;
      if (input.goal !== undefined) params.goal = String(input.goal ?? input.task ?? input.purpose ?? '');
      if (input.greeting !== undefined) params.greeting = String(input.greeting);
      if (input.waitMs !== undefined && num(input.waitMs) !== undefined) params.waitMs = num(input.waitMs);
    } else if (action === 'call_say' || action === 'say_call') {
      params.text = String(input.text ?? input.message ?? input.content ?? '');
    } else if (action === 'call_status' || action === 'call_hangup' || action === 'hangup' || action === 'drop_call') {
      // без параметров
    } else if (action === 'bots' || action === 'bot_list' || action === 'list_bots') {
      // без параметров
    } else if (action === 'bot_add' || action === 'add_bot' || action === 'bot_connect' || action === 'connect_bot') {
      params.token = String(input.token ?? input.bot_token ?? input.botToken ?? '').trim();
    } else if (action === 'bot_create' || action === 'create_bot' || action === 'new_bot' || action === 'bot_new') {
      params.name = str(input.name ?? input.botName ?? input.title);
      params.username = str(input.username ?? input.botUsername);
    } else if (action === 'bot_remove' || action === 'remove_bot' || action === 'bot_delete' || action === 'delete_bot' || action === 'delete_bot') {
      params.bot = str(input.bot ?? input.botId ?? input.botUsername ?? input.username);
    } else if (action === 'bot_info' || action === 'bot_get' || action === 'get_bot' || action === 'bot_status') {
      params.bot = str(input.bot ?? input.botId ?? input.botUsername ?? input.username);
    } else if (action === 'bot_set' || action === 'bot_update' || action === 'update_bot') {
      params.bot = str(input.bot ?? input.botId ?? input.botUsername ?? input.username);
      if (input.name !== undefined) params.name = str(input.name);
      if (input.description !== undefined) params.description = String(input.description);
      if (input.shortDescription !== undefined) params.shortDescription = String(input.shortDescription);
      if (input.short_description !== undefined) params.shortDescription = String(input.short_description);
    } else if (action === 'bot_commands' || action === 'bot_set_commands' || action === 'set_commands' || action === 'bot_get_commands') {
      params.bot = str(input.bot ?? input.botId ?? input.botUsername ?? input.username);
      if (input.commands !== undefined) params.commands = input.commands;
      if (input.clear !== undefined) params.clear = input.clear === true || input.clear === 'true';
    } else if (action === 'bot_webhook' || action === 'bot_set_webhook' || action === 'set_webhook' || action === 'bot_get_webhook') {
      params.bot = str(input.bot ?? input.botId ?? input.botUsername ?? input.username);
      if (input.webhook !== undefined) params.webhook = str(input.webhook);
      if (input.url !== undefined) params.url = str(input.url);
      if (input.clear !== undefined) params.clear = input.clear === true || input.clear === 'true';
      if (input.dropPending !== undefined) params.dropPending = input.dropPending === true;
    } else if (action === 'bot_send' || action === 'send_bot_message' || action === 'bot_message') {
      params.bot = str(input.bot ?? input.botId ?? input.botUsername ?? input.username);
      params.chat = str(input.chat ?? input.chatId ?? input.to);
      params.text = String(input.text ?? input.message ?? input.content ?? '');
      if (input.replyTo !== undefined) params.replyTo = num(input.replyTo);
    } else if (action === 'bot_updates' || action === 'bot_get_updates' || action === 'get_bot_updates') {
      params.bot = str(input.bot ?? input.botId ?? input.botUsername ?? input.username);
      if (input.limit !== undefined) params.limit = num(input.limit);
      if (input.offset !== undefined) params.offset = num(input.offset);
    } else if (action === 'forward') {
      params.from = str(input.from);
      params.to = str(input.to ?? input.chat);
      params.ids = Array.isArray(input.ids) ? input.ids : input.id !== undefined ? [input.id] : [];
    } else if (action === 'delete') {
      params.chat = str(input.chat);
      params.ids = Array.isArray(input.ids) ? input.ids : input.id !== undefined ? [input.id] : [];
    } else {
      // chat_info, members, read, search, mark_read, download и синонимы — передаём как есть
      if (input.chat !== undefined) params.chat = str(input.chat);
      if (input.query !== undefined) params.query = str(input.query);
      if (input.limit !== undefined) params.limit = num(input.limit);
      if (input.offsetId !== undefined) params.offsetId = num(input.offsetId);
      if (input.since !== undefined) params.since = num(input.since);
      if (input.topic !== undefined) params.topic = num(input.topic);
      if (input.id !== undefined) params.id = num(input.id);
      if (input.messageId !== undefined) params.id = num(input.messageId);
      if (input.maxId !== undefined) params.maxId = num(input.maxId);
    }
    const isCallAction = ['call', 'call_start', 'phone_call', 'позвони', 'звонок', 'call_answer', 'answer_call'].includes(action);
    const waitMsRaw = Number(params.waitMs) || 0;
    const timeoutMs = isCallAction ? Math.max(60000, waitMsRaw + 30000) : 60000;
    const r = await telegramRun(action, params, timeoutMs);
    const out = fmtResult(action, r);
    const name = acctName(r);
    const isDef = !!((r.account ?? {}) as Record<string, unknown>).isDefault;
    // Действие шло не по основному аккаунту — подписываем ответ, чтобы агент не путал аккаунты.
    if (name && r.ok && !isDef) return { summary: '[' + name + '] ' + out.summary };
    return out;
  } catch (e) {
    const msg = String((e as Error)?.message || e || '');
    if (/не отвечает|настраивается только на нём/i.test(msg)) {
      return { summary: 'Телеграм: личный сервер Project Tor не отвечает — ' + tr(msg, 200) };
    }
    return { summary: 'Телеграм: ' + tr(msg || 'ошибка', 300) };
  }
}
