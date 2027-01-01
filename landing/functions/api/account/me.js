// GET /api/account/me — текущий пользователь (по cookie сессии или Bearer-токену приложения).
import { getUserByToken, json, publicUser, sessionToken } from '../../_lib/account.js';

export async function onRequestGet({ request, env }) {
  const user = await getUserByToken(env, sessionToken(request));
  if (!user) return json({ ok: false, error: 'unauthorized' }, 401);
  return json({ ok: true, user: publicUser(user) });
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' } });
}
