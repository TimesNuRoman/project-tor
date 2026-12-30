// POST /api/ig/send — ответ в переписку Instagram (личные сообщения).
// Тело (JSON): { to: <id собеседника из /api/ig/chats>, text: <текст>, chat?: <id диалога> }
// Нужно право instagram_manage_messages и токен Страницы.
//
// Получатель обязан быть участником существующего диалога (IGSID из participants):
// произвольный id не принимаем — иначе можно написать незнакомому человеку,
// который аккаунту не писал.
//
// Важно про коды ответа: Cloudflare на домене подменяет тело любого ответа
// со статусом 502/503/504 своей HTML-страницей, и понятная причина до клиента
// не доходит. Поэтому отказ Graph отдаём кодом 400 — текст ошибки сохраняется.
// 502 остаётся только для настоящего обрыва связи с Graph.
import { json } from '../../_lib/meta.js';
import { IG_GRAPH, g, resolveIg } from '../../_lib/ig.js';

const MAX_TEXT = 1000;

// Проверяем, что to — участник переписки аккаунта.
// Возвращает { ok: true } либо { ok: false, error }.
async function checkRecipient(pageId, token, to, chatId) {
  const url = chatId
    ? IG_GRAPH + '/' + encodeURIComponent(chatId) + '?fields=participants&access_token=' + encodeURIComponent(token)
    : IG_GRAPH + '/' + pageId + '/conversations?platform=instagram&limit=50&fields=participants' +
      '&access_token=' + encodeURIComponent(token);

  const res = await g(url);
  if (res.error) return { ok: false, error: res.error.message || 'не удалось проверить диалог' };

  const convs = chatId ? [res] : Array.isArray(res.data) ? res.data : [];
  for (const c of convs) {
    const parts = Array.isArray(c?.participants?.data) ? c.participants.data : [];
    if (parts.some((p) => String(p?.id) === String(to))) return { ok: true };
  }
  return { ok: false, error: 'этот человек не участник переписки аккаунта — сначала вызови /api/ig/chats и возьми user_id оттуда' };
}

export async function onRequestPost({ request, env }) {
  if (!env?.META_TOKENS) return json({ error: 'нет KV-привязки META_TOKENS' }, 500);

  let body = {};
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: 'ожидается JSON: { to, text }' }, 400);
  }

  const to = String(body.to ?? body.recipient ?? '').trim();
  const text = String(body.text ?? body.message ?? '').trim();
  const chatId = String(body.chat ?? body.conversation ?? '').trim();

  if (!to) return json({ ok: false, error: 'нужен to — id собеседника (user_id из /api/ig/chats)' }, 400);
  if (!text) return json({ ok: false, error: 'пустой текст сообщения' }, 400);
  if (text.length > MAX_TEXT) {
    return json({ ok: false, error: 'Instagram принимает текст до ' + MAX_TEXT + ' символов (' + text.length + ')' }, 400);
  }

  const r = await resolveIg(env);
  if (!r.connected || !r.ig?.id) {
    return json({ ok: false, connected: false, error: r.error || 'Instagram не подключён' }, 401);
  }
  const token = r.pageToken || r.rec?.access_token;
  if (!token) return json({ ok: false, error: 'нет токена Страницы' }, 401);

  const who = await checkRecipient(r.page.id, token, to, chatId);
  if (!who.ok) {
    return json({ ok: false, sent: false, bad_recipient: true, error: who.error }, 400);
  }

  const params = new URLSearchParams();
  params.set('recipient', JSON.stringify({ id: to }));
  params.set('message', JSON.stringify({ text }));
  params.set('messaging_type', 'RESPONSE');
  params.set('access_token', token);

  let res;
  try {
    const resp = await fetch(IG_GRAPH + '/' + r.page.id + '/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
    });
    res = await resp.json().catch(() => ({}));
  } catch (e) {
    const m = String(e && e.cause && e.cause.message ? e.cause.message : e);
    return json({ ok: false, sent: false, error: 'сеть до Graph: ' + m }, 400);
  }

  if (res?.error) {
    const code = res.error.code;
    const msg = String(res.error.message || 'Graph не принял сообщение');
    if (/manage_messages/i.test(msg)) {
      return json({ ok: false, sent: false, need_permission: 'instagram_manage_messages', error: msg }, 403);
    }
    if (/outside|24 ?hour|window|expired/i.test(msg) || code === 10 || code === 551) {
      return json({
        ok: false,
        sent: false,
        outside_window: true,
        error: 'Instagram не доставит сообщение: с последнего сообщения человека прошло больше 24 часов. Ответить можно только в окне 24 часа.',
      }, 403);
    }
    if (/cannot send messages to this id/i.test(msg)) {
      return json({
        ok: false,
        sent: false,
        bad_recipient: true,
        error: 'Instagram не может написать этому человеку: он не писал в личные сообщения аккаунту или диалог уже закрыт. Ответить можно только в существующей переписке.',
      }, 400);
    }
    return json({ ok: false, sent: false, error: msg, code: code ?? null }, 400);
  }

  return json({ ok: true, sent: true, message_id: res.message_id || null, recipient_id: res.recipient_id || to });
}

export async function onRequestGet() {
  return json({ hint: 'POST /api/ig/send — ответ в переписку Instagram. Тело: { to, text }' });
}
