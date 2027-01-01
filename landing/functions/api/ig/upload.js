// POST /api/ig/upload — временный публичный хостинг картинок для Instagram.
// Тело (JSON): { data: base64, mime: image/jpeg|png|webp }. Картинка до 8 МБ
// кладётся в KV (META_TOKENS, ключ ig:media:<id>, TTL 6 часов) и отдаётся
// публично через /api/ig/media/<id>.<ext> — по такой ссылке публикует Instagram API.
import { json } from '../../_lib/meta.js';

const MAX_BYTES = 8 * 1024 * 1024;
const EXT = { 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

export async function onRequestPost({ request, env }) {
  if (!env?.META_TOKENS) return json({ error: 'нет KV-привязки META_TOKENS' }, 500);
  let payload = {};
  try {
    payload = await request.json();
  } catch {
    return json({ error: 'ожидается JSON: { data: base64, mime }' }, 400);
  }
  const mime = String(payload.mime || 'image/jpeg').trim().toLowerCase();
  const ext = EXT[mime];
  if (!ext) return json({ error: 'Поддерживаются JPEG, PNG и WebP' }, 400);
  const b64 = String(payload.data || '').replace(/^data:[^,]*,/, '').replace(/\s+/g, '');
  if (!b64) return json({ error: 'Нет данных картинки' }, 400);
  if (b64.length > Math.ceil((MAX_BYTES * 4) / 3) + 16) return json({ error: 'Картинка больше 8 МБ — Instagram такую не примет' }, 413);
  let size = 0;
  try {
    size = atob(b64).length;
  } catch {
    return json({ error: 'Некорректный base64 картинки' }, 400);
  }
  if (size > MAX_BYTES) return json({ error: 'Картинка больше 8 МБ — Instagram такую не примет' }, 413);
  const id = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
  await env.META_TOKENS.put('ig:media:' + id, JSON.stringify({ mime, b64, size }), { expirationTtl: 6 * 3600 });
  const origin = new URL(request.url).origin;
  return json({ ok: true, id, size, mime, url: origin + '/api/ig/media/' + id + '.' + ext });
}

export async function onRequestGet() {
  return json({
    hint: 'POST сюда JSON: { data: base64, mime }',
    limits: 'JPEG/PNG/WebP до 8 МБ, ссылка живёт 6 часов',
  });
}
