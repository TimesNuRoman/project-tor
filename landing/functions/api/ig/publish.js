// POST /api/ig/publish — публикация поста в Instagram.
// Двухшаговый поток Meta: создать контейнер -> опубликовать его.
// Тело (JSON): { caption, image_url, carousel?: [url, url...] }
// Требует право instagram_content_publish (оно уже выдано приложению).
import { json } from '../../_lib/meta.js';
import { IG_GRAPH, IG_MAX_CAPTION, g, resolveIg } from '../../_lib/ig.js';

async function post(url, params) {
  const body = new URLSearchParams(params);
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const j = await r.json().catch(() => ({}));
    if (j?.error) return { error: { message: j.error.message || 'ошибка Graph', code: j.error.code } };
    return j;
  } catch (e) {
    return { error: { message: String(e) } };
  }
}

const isUrl = (u) => /^https?:\/\//i.test(String(u || ''));

export async function onRequestPost({ request, env }) {
  if (!env?.META_TOKENS) return json({ error: 'нет KV-привязки META_TOKENS' }, 500);

  let payload = {};
  try {
    payload = await request.json();
  } catch {
    return json({ error: 'ожидается JSON: { caption, image_url, carousel? }' }, 400);
  }

  const caption = String(payload.caption ?? payload.text ?? '').trim();
  const imageUrl = String(payload.image_url ?? payload.imageUrl ?? '').trim();
  const carousel = Array.isArray(payload.carousel) ? payload.carousel.map((u) => String(u).trim()).filter(Boolean) : [];

  if (!imageUrl && !carousel.length) {
    return json({ error: 'Instagram не публикует пост без картинки: нужна ссылка на изображение (image_url) или карусель' }, 400);
  }
  if (imageUrl && !isUrl(imageUrl)) return json({ error: 'ссылка на картинку должна начинаться с http(s)://' }, 400);
  if (carousel.length && carousel.some((u) => !isUrl(u))) return json({ error: 'все ссылки карусели должны начинаться с http(s)://' }, 400);
  if (caption.length > IG_MAX_CAPTION) {
    return json({ error: `подпись длиннее ${IG_MAX_CAPTION} символов (${caption.length})` }, 400);
  }

  const r = await resolveIg(env);
  if (!r.connected || !r.ig?.id) {
    return json({ connected: false, error: r.error || 'нет подключённого аккаунта Instagram' }, 401);
  }

  const token = r.rec.access_token;
  const igId = String(r.ig.id);

  // Карусель: до 10 картинок — каждая отдельным контейнером, потом общий.
  if (carousel.length) {
    if (carousel.length > 10) return json({ error: 'в карусели Instagram максимум 10 картинок' }, 400);

    const children = [];
    for (const url of carousel) {
      const child = await post(`${IG_GRAPH}/${igId}/media`, {
        access_token: token,
        image_url: url,
        is_carousel_item: 'true',
      });
      if (child.error || !child.id) {
        return json({ ok: false, step: 'carousel_item', error: child.error || child }, 400);
      }
      children.push(child.id);
    }

    const parent = await post(`${IG_GRAPH}/${igId}/media`, {
      access_token: token,
      media_type: 'CAROUSEL',
      children: children.join(','),
      caption,
    });
    if (parent.error || !parent.id) {
      return json({ ok: false, step: 'carousel_container', error: parent.error || parent }, 400);
    }

    // Подождать, пока контейнер обработается (Instagram готовит его асинхронно).
    const wait = await waitReady(igId, parent.id, token);
    if (wait.error) return json({ ok: false, step: 'carousel_ready', error: wait.error }, 400);

    const published = await post(`${IG_GRAPH}/${igId}/media_publish`, {
      access_token: token,
      creation_id: parent.id,
    });
    if (published.error || !published.id) {
      return json({ ok: false, step: 'publish', container_id: parent.id, error: published.error || published }, 400);
    }

    const link = await permalink(igId, published.id, token);
    return json({ ok: true, id: published.id, permalink: link, account: igAccount(r) });
  }

  // Одиночная картинка.
  const container = await post(`${IG_GRAPH}/${igId}/media`, {
    access_token: token,
    image_url: imageUrl,
    caption,
  });
  if (container.error || !container.id) {
    return json({ ok: false, step: 'container', error: container.error || container }, 400);
  }

  const wait = await waitReady(igId, container.id, token);
  if (wait.error) return json({ ok: false, step: 'ready', container_id: container.id, error: wait.error }, 400);

  const published = await post(`${IG_GRAPH}/${igId}/media_publish`, {
    access_token: token,
    creation_id: container.id,
  });
  if (published.error || !published.id) {
    return json({ ok: false, step: 'publish', container_id: container.id, error: published.error || published }, 400);
  }

  const link = await permalink(igId, published.id, token);
  return json({ ok: true, id: published.id, permalink: link, account: igAccount(r) });
}

// Контейнер Instagram обрабатывается не сразу: опрашиваем status_code несколько раз.
async function waitReady(igId, containerId, token) {
  for (let i = 0; i < 10; i++) {
    const st = await g(
      `${IG_GRAPH}/${encodeURIComponent(containerId)}?fields=status_code&access_token=${encodeURIComponent(token)}`
    );
    if (st.error) return { error: st.error };
    const code = st.status_code;
    if (!code || code === 'FINISHED') return { ok: true };
    if (code === 'ERROR' || code === 'EXPIRED') return { error: { message: 'Instagram не смог обработать картинку (' + code + ')' } };
    await new Promise((res) => setTimeout(res, 2000));
  }
  return { ok: true }; // не дождались — пусть решает media_publish
}

async function permalink(igId, mediaId, token) {
  const m = await g(
    `${IG_GRAPH}/${encodeURIComponent(mediaId)}?fields=permalink&access_token=${encodeURIComponent(token)}`
  );
  return m.error ? undefined : m.permalink;
}

function igAccount(r) {
  return { user_id: String(r.ig.id), username: r.ig.username || null, name: r.ig.name || null };
}

export async function onRequestGet() {
  return json({
    hint: 'POST сюда JSON: { caption, image_url, carousel? }',
    flow: 'создать контейнер /{ig-id}/media -> дождаться status_code=FINISHED -> /{ig-id}/media_publish',
    note: 'Instagram публикует только картинки (JPG/PNG по публичной ссылке) и карусели до 10 штук.',
  });
}
