// POST /api/account/profile — изменить имя профиля.
import { getUserByToken, json, publicUser, saveUser, sessionToken } from '../../_lib/account.js';

export async function onRequestPost({ request, env }) {
  const user = await getUserByToken(env, sessionToken(request));
  if (!user) return json({ ok: false, error: 'unauthorized' }, 401);
  let body = {};
  try { body = await request.json(); } catch { /* пустое тело */ }
  const name = String(body.name ?? '').trim().slice(0, 80);
  if (!name) return json({ ok: false, error: 'Имя не может быть пустым' }, 400);
  user.name = name;
  user.updatedAt = Date.now();
  await saveUser(env, user);
  return json({ ok: true, user: publicUser(user) });
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' } });
}
