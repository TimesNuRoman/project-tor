// GET /api/threads/start — уводит на экран разрешений Threads.
import { randomState } from '../../_lib/meta.js';
import {
  THREADS_APP_ID, THREADS_REDIRECT_URI, THREADS_SCOPES,
} from '../../_lib/threads.js';

export async function onRequestGet({ request }) {
  const url = new URL(request.url);
  const asked = (url.searchParams.get('scope') || '')
    .split(',').map((s) => s.trim()).filter(Boolean);

  // Если передан scope=... — запрашиваем ровно его (подмножество для проверки),
  // иначе — полный список прав из сценария.
  const scopes = asked.length ? [...new Set(asked)] : THREADS_SCOPES;
  const state = randomState();

  const auth = new URL('https://threads.net/oauth/authorize');
  auth.searchParams.set('client_id', THREADS_APP_ID);
  auth.searchParams.set('redirect_uri', THREADS_REDIRECT_URI);
  auth.searchParams.set('response_type', 'code');
  auth.searchParams.set('scope', scopes.join(','));
  auth.searchParams.set('state', state);

  return new Response(null, {
    status: 302,
    headers: {
      location: auth.toString(),
      'set-cookie': `threads_state=${state}; Path=/api/threads; Max-Age=600; Secure; HttpOnly; SameSite=Lax`,
    },
  });
}
