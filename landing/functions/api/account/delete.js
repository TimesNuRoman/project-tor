// POST /api/account/delete — удалить аккаунт со всеми сессиями и привязками.
import { clearSessionCookie, getUserByToken, json, sessionToken, kv } from '../../_lib/account.js';

export async function onRequestPost({ request, env }) {
  const user = await getUserByToken(env, sessionToken(request));
  if (!user) return json({ ok: false, error: 'unauthorized' }, 401);
  const k = kv(env);
  const uid = user.id;
  // Все сессии этого аккаунта
  let cursor;
  do {
    const list = await k.list({ prefix: 'acct:session:', cursor });
    for (const key of list.keys || []) {
      try {
        const raw = await k.get(key.name);
        if (raw && JSON.parse(raw).uid === uid) await k.delete(key.name);
      } catch { /* ignore */ }
    }
    cursor = list.list_complete ? undefined : list.cursor;
  } while (cursor);
  for (const [provider, p] of Object.entries(user.providers || {})) {
    const pid = p.id || p.sub || '';
    if (pid) { try { await k.delete('acct:link:' + provider + ':' + pid); } catch { /* ignore */ } }
  }
  if (user.email) { try { await k.delete('acct:email:' + String(user.email).toLowerCase()); } catch { /* ignore */ } }
  try { await k.delete('acct:devices:' + uid); } catch { /* ignore */ }
  try { await k.delete('acct:avatar:' + uid); } catch { /* ignore */ }
  try { await k.delete('acct:user:' + uid); } catch { /* ignore */ }
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'set-cookie': clearSessionCookie(),
      'access-control-allow-origin': '*'
    }
  });
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' } });
}
