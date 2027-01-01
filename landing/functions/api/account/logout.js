// POST /api/account/logout — завершить текущую сессию.
import { clearSessionCookie, deleteSession, json, sessionToken } from '../../_lib/account.js';

export async function onRequestPost({ request, env }) {
  await deleteSession(env, sessionToken(request));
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
