/**
 * Инструмент агента «instagram» — Instagram владельца (Meta):
 * статус подключения, профиль с последними публикациями, публикация поста,
 * продление доступа. Схема отдельная (как telegram/github), вход в Instagram
 * идёт через токен Meta; сам токен хранит сайт и в запросы к ИИ он не попадает.
 */
import type { ToolSchema } from '@panel/core';
import {
  IG_MAX_CAPTION,
  IG_MAX_CAROUSEL,
  IG_NEED_SETUP,
  igAccountLabel,
  igDisconnect,
  igProfile,
  igPublish,
  igRefresh,
  igStatus,
  igTokenLeft
} from './igMeta';
import {
  IG_NEED_COMMENTS,
  IG_NEED_MESSAGES,
  IG_SEND_WINDOW,
  igChats,
  igCommentReply,
  igComments,
  igMessages,
  igMessagesScopeUrl,
  igSend
} from './igMessages';

export const INSTAGRAM_TOOL_SCHEMA: ToolSchema = {
  name: 'instagram',
  description:
    'Instagram владельца (его аккаунт, вход Интеграции → Instagram): профиль, последние публикации, публикация поста. ' +
    'action: status|profile|feed|publish|refresh|disconnect|chats|messages|send|comments|reply_comment. ' +
    'profile — профиль и последние публикации; publish — caption + imageUrl (или carousel — до 10 картинок); ' +
    'В imageUrl и carousel можно передавать ссылку http(s)://, ПУТЬ К ФАЙЛУ НА КОМПЬЮТЕРЕ (например C:\\Photos\\a.jpg) или data:image/...;base64 — ' +
    'сервер сам загрузит локальные картинки на сайт Project Tor и передаст Instagram публичные ссылки. Подпись до 2200 символов. ' +
    'chats — список диалогов (переписка); messages — переписка с одним человеком (chat или username); ' +
    'send — ответ в переписку (to или username + text); ' +
    'comments — комментарии к публикации (media — id публикации из profile/feed; без media — к последней); ' +
    'reply_comment — ответить на комментарий от имени аккаунта (comment — id комментария из comments, text — текст). ' +
    'Не подключён — сказать пользователю открыть Интеграции → Instagram и войти через Facebook.',
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', description: 'status | profile | feed | publish | chats | messages | send | comments | reply_comment | refresh | disconnect' },
      media: { type: 'string', description: 'Id публикации Instagram из profile/feed (comments; без него — последняя публикация)' },
      comment: { type: 'string', description: 'Id комментария из action comments (reply_comment)' },
      chat: { type: 'string', description: 'Id диалога из chats (messages)' },
      username: { type: 'string', description: 'Ник собеседника без @ (messages, send)' },
      limit: { type: 'number', description: 'Сколько диалогов или сообщений вернуть (до 50)' },
      to: { type: 'string', description: 'Id собеседника из chats (send)' },
      text: { type: 'string', description: 'Текст ответа в переписку (send)' },
      caption: { type: 'string', description: 'Подпись к посту (publish), до 2200 символов' },
      imageUrl: { type: 'string', description: 'Картинка поста (publish): ссылка http(s)://, путь к файлу на компьютере или data:image/...;base64' },
      carousel: {
        type: 'array',
        description: 'Карусель (publish, вместо imageUrl): до 10 картинок — ссылки http(s)://, пути к файлам на компьютере или data:image/...;base64',
        items: { type: 'string' }
      },
      images: {
        type: 'array',
        description: 'Синоним carousel: список путей к фото на компьютере или ссылок (publish)',
        items: { type: 'string' }
      }
    },
    required: ['action']
  }
};

export interface InstagramOut {
  summary: string;
}

const MAX_OUT = 6000;
function tr(s: unknown, n: number): string {
  const t = String(s ?? '');
  return t.length > n ? t.slice(0, n) + '…' : t;
}
function cap(s: string): string {
  return s.length > MAX_OUT ? s.slice(0, MAX_OUT) + '\n… (обрезано)' : s;
}

function fmtStatus(st: Awaited<ReturnType<typeof igStatus>>): string {
  if (!st.accounts.length) return st.error ? IG_NEED_SETUP + ' (' + st.error + ')' : IG_NEED_SETUP;
  const a = st.accounts[0];
  const parts = [
    igAccountLabel(a),
    a.name || '',
    a.followers ? 'подписчиков: ' + a.followers : '',
    a.media_count ? 'публикаций: ' + a.media_count : '',
    igTokenLeft(a)
  ].filter(Boolean);
  return 'Instagram подключён: ' + parts.join(' · ');
}

function fmtProfile(p: Awaited<ReturnType<typeof igProfile>>): string {
  if (!p.connected) return IG_NEED_SETUP;
  const pr = p.profile ?? {};
  const lines: string[] = [];
  lines.push('Профиль Instagram: ' + (pr.username ? '@' + pr.username : p.account?.username ? '@' + p.account.username : '—'));
  if (pr.name) lines.push('Имя: ' + pr.name);
  if (pr.biography) lines.push('Биография: ' + pr.biography);
  if (pr.website) lines.push('Сайт: ' + pr.website);
  if (pr.followers !== null && pr.followers !== undefined) lines.push('Подписчиков: ' + pr.followers);
  if (pr.follows !== null && pr.follows !== undefined) lines.push('Подписок: ' + pr.follows);
  if (pr.media_count !== null && pr.media_count !== undefined) lines.push('Публикаций: ' + pr.media_count);
  if (p.recent.length) {
    lines.push('Последние публикации:');
    for (const m of p.recent.slice(0, 12)) {
      const head = m.timestamp ? new Date(m.timestamp).toLocaleDateString('ru-RU') + ' · ' : '';
      const type = m.type ? m.type.toLowerCase().replace(/_/g, ' ') + ' · ' : '';
      const likes = m.likes !== null && m.likes !== undefined ? '♥ ' + m.likes + ' ' : '';
      const comments = m.comments !== null && m.comments !== undefined ? '💬 ' + m.comments : '';
      lines.push('- ' + head + type + (m.text ? tr(m.text, 120) : '(без подписи)') + ' · ' + likes + comments + (m.permalink ? ' · ' + m.permalink : ''));
    }
  } else {
    lines.push('Публикаций пока нет.');
  }
  if (p.error) lines.push('Замечание: ' + p.error);
  return lines.join('\n');
}

function fmtChats(r: Awaited<ReturnType<typeof igChats>>): string {
  if (!r.connected) return IG_NEED_SETUP;
  if (r.need_permission) return IG_NEED_MESSAGES;
  if (!r.ok) return 'Instagram: ' + (r.error || 'не удалось прочитать диалоги');
  const lines: string[] = [];
  const nick = r.account?.username ? '@' + r.account.username : 'аккаунт Instagram';
  lines.push('Диалоги Instagram (' + nick + '): ' + r.chats.length);
  for (const c of r.chats) {
    const who = c.username ? '@' + c.username : c.name || c.user_id || '(' + c.id + ')';
    const when = c.updated_at ? new Date(c.updated_at).toLocaleString('ru-RU') : '';
    const last = c.last ? (c.last.from_me ? 'мы: ' : 'он: ') + (c.last.text ? tr(c.last.text, 90) : c.last.has_attachment ? '(вложение)' : '(без текста)') : '(нет сообщений)';
    lines.push('- ' + who + ' - id ' + c.id + ' - с кем id ' + (c.user_id || '-') + ' - ' + when + ' - ' + last);
  }
  if (!r.chats.length) lines.push('Диалогов пока нет.');
  return lines.join(String.fromCharCode(10));
}

function fmtMessages(r: Awaited<ReturnType<typeof igMessages>>): string {
  if (!r.connected) return IG_NEED_SETUP;
  if (r.need_permission) return IG_NEED_MESSAGES;
  if (!r.ok) return 'Instagram: ' + (r.error || 'не удалось прочитать переписку');
  const who = r.user && r.user.username ? '@' + r.user.username : (r.user && r.user.name) || 'собеседник';
  const lines: string[] = [];
  lines.push('Переписка Instagram с ' + who + (r.user && r.user.id ? ' (id ' + r.user.id + ')' : '') + ': ' + r.messages.length + ' сообщений');
  for (const m of r.messages) {
    const when = m.at ? new Date(m.at).toLocaleString('ru-RU') : '';
    const body = m.text ? m.text : m.attachments.length ? '(вложение)' : '(без текста)';
    lines.push('- ' + when + ' - ' + (m.from_me ? 'мы' : 'он') + ': ' + tr(body, 300));
  }
  if (!r.messages.length) lines.push('Сообщений нет.');
  if (r.has_more) lines.push('Есть ещё более старые сообщения: попроси показать с after=' + (r.next_after || '...'));
  return lines.join(String.fromCharCode(10));
}

function fmtComments(r: Awaited<ReturnType<typeof igComments>>): string {
  if (!r.connected) return IG_NEED_SETUP;
  if (r.need_permission) return IG_NEED_COMMENTS;
  if (!r.ok) return 'Instagram: ' + (r.error || 'не удалось прочитать комментарии');
  const lines: string[] = [];
  const m = r.media;
  lines.push(
    'Комментарии к публикации Instagram' +
      (m && m.id ? ' (id ' + m.id + ')' : '') +
      (m && m.caption ? ': «' + tr(m.caption, 120) + '»' : '') +
      ' — ' + r.comments.length
  );
  for (const c of r.comments) {
    const when = c.at ? new Date(c.at).toLocaleString('ru-RU') + ' · ' : '';
    lines.push(
      '- id ' + c.id + ' · ' + when + '@' + (c.username || '—') +
        (c.likes ? ' · ♥ ' + c.likes : '') + ': ' + tr(c.text || '(без текста)', 300)
    );
    for (const rep of c.replies) {
      lines.push(
        '    ↳ ответ' + (rep.username ? ' @' + rep.username : '') +
          (rep.at ? ' · ' + new Date(rep.at).toLocaleString('ru-RU') : '') + ': ' + tr(rep.text, 200)
      );
    }
  }
  if (!r.comments.length) lines.push('Комментариев нет.');
  return lines.join(String.fromCharCode(10));
}

function findRecipient(list: Awaited<ReturnType<typeof igChats>>, input: Record<string, unknown>): { id: string; nick: string } | null {
  const wanted = String(input.username ?? input.user ?? input.to ?? '').replace(/^@/, '').trim().toLowerCase();
  const byId = String(input.to ?? input.user_id ?? '').trim();
  for (const c of list.chats) {
    if (byId && (c.user_id === byId || c.id === byId || (c.username || '').toLowerCase() === byId.toLowerCase())) {
      return { id: c.user_id || c.id, nick: c.username || c.name || c.id };
    }
    if (wanted && (c.username || '').toLowerCase() === wanted) return { id: c.user_id || c.id, nick: c.username || c.name || c.id };
  }
  return null;
}

export async function runInstagramAction(input: Record<string, unknown>): Promise<InstagramOut> {
  const action = String(input.action ?? '').trim().toLowerCase();
  try {
    if (action === 'status' || action === 'info' || action === '') {
      return { summary: fmtStatus(await igStatus()) };
    }
    if (action === 'profile' || action === 'feed' || action === 'posts' || action === 'media') {
      return { summary: cap(fmtProfile(await igProfile())) };
    }
    if (action === 'publish' || action === 'post') {
      const caption = String(input.caption ?? input.text ?? '').trim();
      const imageUrl = String(input.imageUrl ?? input.image_url ?? '').trim();
      const rawList = Array.isArray(input.carousel) ? input.carousel : Array.isArray(input.images) ? input.images : [];
      const carousel = rawList.map((u) => String(u).trim()).filter(Boolean);
      if (!imageUrl && !carousel.length) {
        return { summary: 'Instagram: нужна картинка (imageUrl, carousel или images) — ссылка, путь к файлу на компьютере или data:image/...' };
      }
      if (caption.length > IG_MAX_CAPTION) {
        return { summary: 'Instagram: подпись длиннее ' + IG_MAX_CAPTION + ' символов (' + caption.length + ').' };
      }
      if (carousel.length > IG_MAX_CAROUSEL) {
        return { summary: 'Instagram: в карусели максимум ' + IG_MAX_CAROUSEL + ' картинок.' };
      }
      const r = await igPublish({ caption, imageUrl: carousel.length ? undefined : imageUrl, carousel: carousel.length ? carousel : undefined });
      if (!r.ok) return { summary: 'Instagram: ' + (r.error || 'пост не опубликован') };
      return { summary: 'Instagram: пост опубликован' + (r.permalink ? ' · ' + r.permalink : '') };
    }
    if (action === 'chats' || action === 'inbox' || action === 'direct') {
      const limit = Number(input.limit ?? 20) || 20;
      return { summary: cap(fmtChats(await igChats(limit))) };
    }
    if (action === 'messages' || action === 'dialog' || action === 'read') {
      const limit = Number(input.limit ?? 20) || 20;
      let chat = String(input.chat ?? input.chatId ?? '').trim();
      if (!chat) {
        const nick = String(input.username ?? input.user ?? '').replace(/^@/, '').trim();
        if (!nick) return { summary: 'Instagram: укажи chat (id диалога из chats) или username собеседника.' };
        const list = await igChats(50);
        if (!list.ok || list.need_permission || !list.connected) return { summary: cap(fmtChats(list)) };
        const found = findRecipient(list, { username: nick });
        if (!found) return { summary: 'Instagram: диалог с @' + nick + ' не найден среди последних. Сначала вызови chats и возьми id оттуда.' };
        chat = found.id;
      }
      return { summary: cap(fmtMessages(await igMessages(chat, limit, String(input.after ?? '')))) };
    }
    if (action === 'send' || action === 'reply' || action === 'answer') {
      const text = String(input.text ?? input.message ?? input.caption ?? '').trim();
      if (!text) return { summary: 'Instagram: нужен text — что отправить в переписку.' };
      let to = String(input.to ?? input.user_id ?? '').trim();
      let nick = '';
      if (!to || !/^[0-9]+$/.test(to)) {
        const list = await igChats(50);
        if (!list.ok || list.need_permission || !list.connected) return { summary: cap(fmtChats(list)) };
        const found = findRecipient(list, input);
        if (!found) return { summary: 'Instagram: не нашёл, кому отвечать. Укажи to (id собеседника из chats) или username.' };
        to = found.id;
        nick = found.nick;
      }
      const r = await igSend(to, text);
      if (!r.ok) {
        if (r.need_permission) return { summary: IG_NEED_MESSAGES };
        if (r.outside_window) return { summary: IG_SEND_WINDOW };
        return { summary: 'Instagram: ' + (r.error || 'сообщение не отправлено') };
      }
      return { summary: 'Instagram: сообщение отправлено' + (nick ? ' — ' + nick : '') + (r.message_id ? ' (id ' + r.message_id + ')' : '') };
    }
    if (action === 'comments' || action === 'post_comments' || action === 'read_comments') {
      const media = String(input.media ?? input.post ?? input.mediaId ?? '').trim();
      const limit = Number(input.limit ?? 25) || 25;
      return { summary: cap(fmtComments(await igComments(media, limit))) };
    }
    if (action === 'reply_comment' || action === 'comment_reply' || action === 'answer_comment' || action === 'comment') {
      const comment = String(input.comment ?? input.commentId ?? input.id ?? '').trim();
      const text = String(input.text ?? input.message ?? '').trim();
      if (!comment) return { summary: 'Instagram: укажи comment — id комментария из action comments.' };
      if (!text) return { summary: 'Instagram: нужен text — что ответить на комментарий.' };
      const r = await igCommentReply(comment, text);
      if (!r.ok) {
        if (r.need_permission) return { summary: IG_NEED_COMMENTS };
        return { summary: 'Instagram: ' + (r.error || 'ответ на комментарий не отправлен') };
      }
      return { summary: 'Instagram: ответ на комментарий отправлен' + (r.id ? ' (id ' + r.id + ')' : '') };
    }
    if (action === 'refresh') {
      const r = await igRefresh();
      if (!r.ok) return { summary: 'Instagram: ' + (r.error || 'не удалось продлить доступ') };
      return { summary: 'Instagram: доступ продлён' + (r.days ? ' ещё на ~' + r.days + ' дн.' : '') };
    }
    if (action === 'disconnect') {
      const r = await igDisconnect();
      if (!r.ok) return { summary: 'Instagram: ' + (r.error || 'не удалось отключить') };
      return { summary: r.note || 'Instagram отключён — токен Meta удалён.' };
    }
    return { summary: 'Instagram: неизвестное действие «' + action + '». Доступны: status, profile, feed, publish, chats, messages, send, comments, reply_comment, refresh, disconnect.' };
  } catch (e) {
    const msg = String((e as Error)?.message || e || '');
    if (/не отвечает|настраивается только на нём/i.test(msg)) {
      return { summary: 'Instagram: личный сервер Project Tor не отвечает — ' + tr(msg, 200) };
    }
    return { summary: 'Instagram: ' + tr(msg || 'ошибка', 300) };
  }
}
