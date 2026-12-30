// GET /api/meta/start — отправляет человека на экран разрешений Meta.
// Приложение использует продукт "Вход через Facebook для компаний":
// без config_id Meta отвечает "нужно указать хотя бы одно supported permission",
// поэтому основной режим — config_id (конфигурация "Project Tor Web").
// Если config_id не задан — падаем на обычный scope (может не сработать).
import { APP_ID, REDIRECT_URI, DEFAULT_SCOPE, LOGIN_CONFIG_ID, randomState } from '../../_lib/meta.js';

export async function onRequestGet({ request }) {
  const url = new URL(request.url);
  const asked = (url.searchParams.get('scope') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const state = randomState();

  const auth = new URL(`https://www.facebook.com/v23.0/dialog/oauth`);
  auth.searchParams.set('client_id', APP_ID);
  auth.searchParams.set('redirect_uri', REDIRECT_URI);
  auth.searchParams.set('response_type', 'code');
  auth.searchParams.set('state', state);

  if (LOGIN_CONFIG_ID) {
    // права берутся из конфигурации входа (Project Tor Web)
    auth.searchParams.set('config_id', LOGIN_CONFIG_ID);
  } else {
    const scope = [...new Set([...DEFAULT_SCOPE, ...asked])];
    auth.searchParams.set('scope', scope.join(','));
  }

  return new Response(null, {
    status: 302,
    headers: {
      location: auth.toString(),
      // state живёт 10 минут и проверяется в /callback — защита от CSRF
      'set-cookie': `meta_state=${state}; Path=/api/meta; Max-Age=600; Secure; HttpOnly; SameSite=Lax`,
    },
  });
}
