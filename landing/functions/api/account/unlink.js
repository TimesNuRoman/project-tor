// POST /api/account/unlink — отвязать GitHub или Google от аккаунта.
import { getUserByToken, json, publicUser, saveUser, sessionToken, kv } from '../../_lib/account.js';

export async function onRequestPost({ request, env }) {
  const user = await getUserByToken(env, sessionToken(request));
  if (!user) return json({ ok: false, error: 'unauthorized' }, 401);
  let body = {};
  try { body = await request.json(); } catch { /* пустое тело */ }
  const provider = String(body.provider ?? '').trim().toLowerCase();
  if (!['github', 'google'].includes(provider)) return json({ ok: false, error: 'Неизвестный провайдер' }, 400);
  if (!user.providers || !user.providers[provider]) return json({ ok: false, error: 'Этот способ входа не привязан' }, 400);
  const others = Object.keys(user.providers).filter((p) => p !== provider);
  if (!others.length) return json({ ok: false, error: 'Нельзя отвязать единственный способ входа — сначала привяжите другой' }, 400);
  const p = user.providers[provider];
  const pid = p.id || p.sub || '';
  if (pid) {
    try { await kv(env).delete('acct:link:' + provider + ':' + pid); } catch { /* ignore */ }
  }
  delete user.providers[provider];
  user.updatedAt = Date.now();
  await saveUser(env, user);
  return json({ ok: true, user: publicUser(user) });
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' } });
}
