// POST /api/threads/publish — публикация поста в Threads.
// Двухшаговый поток Meta: создать контейнер -> опубликовать его.
// Тело (JSON): { user?: "<id|username>", text: "...", image_url?: "...", video_url?: "...", reply_to_id?: "..." }
// Требует право threads_content_publish.
import { json } from '../../_lib/meta.js';
import { THREADS_API } from '../../_lib/threads.js';
import { resolveToken, publicView } from '../../_lib/threads-store.js';

async function post(url, params) {
  const body = new URLSearchParams(params);
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    return await r.json();
  } catch (e) {
    return { error: { message: String(e) } };
  }
}

export async function onRequestPost({ request, env }) {
  if (!env?.META_TOKENS) return json({ error: 'нет KV-привязки META_TOKENS' }, 500);

  let payload = {};
  try {
    payload = await request.json();
  } catch {
    return json({ error: 'ожидается JSON: { text, user?, image_url?, video_url?, reply_to_id? }' }, 400);
  }

  const text = String(payload.text || '').trim();
  const imageUrl = payload.image_url ? String(payload.image_url) : null;
  const videoUrl = payload.video_url ? String(payload.video_url) : null;
  const replyTo = payload.reply_to_id ? String(payload.reply_to_id) : null;

  if (!text && !imageUrl && !videoUrl) {
    return json({ error: 'нужен text (или image_url / video_url)' }, 400);
  }
  if (text.length > 500) {
    return json({ error: `текст длиннее 500 символов (${text.length})` }, 400);
  }

  const rec = await resolveToken(env, payload.user);
  if (!rec?.access_token) {
    return json({ connected: false, error: 'нет подключённого аккаунта Threads' }, 401);
  }

  const token = rec.access_token;
  const uid = String(rec.user_id);

  // Шаг 1: создать контейнер
  const containerParams = { access_token: token, text };
  if (videoUrl) {
    containerParams.media_type = 'VIDEO';
    containerParams.video_url = videoUrl;
  } else if (imageUrl) {
    containerParams.media_type = 'IMAGE';
    containerParams.image_url = imageUrl;
  } else {
    containerParams.media_type = 'TEXT';
  }
  if (replyTo) containerParams.reply_to_id = replyTo;

  const container = await post(`${THREADS_API}/${uid}/threads`, containerParams);
  if (container.error || !container.id) {
    return json({
      ok: false,
      step: 'container',
      account: publicView(rec),
      error: container.error || container,
    }, 502);
  }

  // Шаг 2: опубликовать контейнер
  const published = await post(`${THREADS_API}/${uid}/threads_publish`, {
    access_token: token,
    creation_id: container.id,
  });

  if (published.error || !published.id) {
    return json({
      ok: false,
      step: 'publish',
      container_id: container.id,
      account: publicView(rec),
      error: published.error || published,
    }, 502);
  }

  return json({
    ok: true,
    id: published.id,
    container_id: container.id,
    permalink: `https://www.threads.com/@${rec.username || 'me'}/post/${published.id}`,
    account: publicView(rec),
  });
}

export async function onRequestGet() {
  return json({
    hint: 'POST сюда JSON: { user?, text, image_url?, video_url?, reply_to_id? }',
    flow: 'создать контейнер /{user-id}/threads -> /{user-id}/threads_publish',
  });
}
