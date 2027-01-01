// POST /api/account/avatar — фото профиля аккаунта: загрузить (base64 data URL) или сбросить.
// Файл хранится в Cloudflare KV (ключ acct:avatar:<uid>) и отдаётся через /api/avatar/<uid>.
// Имя и фото сохраняются в аккаунте и не перезаписываются при следующем входе через провайдера.
import { getUserByToken, json, publicUser, saveUser, sessionToken, kv, siteUrl } from '../../_lib/account.js';

const MAX_BYTES = 512 * 1024;
const DATA_RE = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/;

function decodeBase64(b64) {
  const bin = atob(b64.replace(/\s+/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export async function onRequestPost({ request, env }) {
  const user = await getUserByToken(env, sessionToken(request));
  if (!user) return json({ ok: false, error: 'unauthorized' }, 401);
  let body = {};
  try {
    body = (await request.json()) || {};
  } catch {
    body = {};
  }
  const k = kv(env);
  if (!k) return json({ ok: false, error: 'Хранилище аккаунтов недоступно' }, 500);

  // Сброс: возвращаем фото провайдера (или пусто, если его нет).
  if (body.reset === true) {
    try {
      await k.delete('acct:avatar:' + user.id);
    } catch {
      /* уже удалено */
    }
    user.avatar = user.avatarSource || '';
    user.avatarCustom = false;
    user.updatedAt = Date.now();
    await saveUser(env, user);
    return json({ ok: true, user: publicUser(user) });
  }

  const raw = String(body.data || '').trim();
  const m = raw.match(DATA_RE);
  if (!m) return json({ ok: false, error: 'Нужна картинка JPEG, PNG или WebP' }, 400);
  const type = m[1];
  let bytes;
  try {
    bytes = decodeBase64(m[2]);
  } catch {
    return json({ ok: false, error: 'Не удалось прочитать картинку' }, 400);
  }
  if (!bytes.length) return json({ ok: false, error: 'Пустая картинка' }, 400);
  if (bytes.length > MAX_BYTES) return json({ ok: false, error: 'Фото слишком большое (максимум 512 КБ)' }, 413);

  // Запоминаем исходное фото провайдера, чтобы его можно было вернуть сбросом.
  if (!user.avatarCustom) user.avatarSource = user.avatar || '';
  await k.put('acct:avatar:' + user.id, bytes.buffer, { metadata: { type } });
  user.avatar = siteUrl(env) + '/api/avatar/' + user.id + '?v=' + Date.now();
  user.avatarCustom = true;
  user.updatedAt = Date.now();
  await saveUser(env, user);
  return json({ ok: true, user: publicUser(user) });
}

export async function onRequestOptions() {
  return new Response(null, {
    status: 204,
    headers: {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'authorization, content-type',
      'access-control-allow-methods': 'GET, POST, OPTIONS'
    }
  });
}
