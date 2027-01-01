// GET /api/account/oauth/:provider/start — начало входа через GitHub или Google.
import { cookieValue, esc, htmlPage, kv, providerConfig, randomHex, redirectUri, sessionToken, getUserByToken } from '../../../../_lib/account.js';

function fail(title, text) {
  return htmlPage(title, '<h1>' + esc(title) + '</h1><p>' + esc(text) + '</p><a class="back" href="/login">← Войти заново</a>', 400);
}

export async function onRequestGet({ request, env, params }) {
  const provider = String(params?.provider || '').toLowerCase();
  const cfg = providerConfig(env, provider);
  if (!cfg) {
    const label = provider === 'github' ? 'GitHub' : provider === 'google' ? 'Google' : provider;
    return htmlPage(
      'Вход не настроен',
      '<h1>Вход через ' + esc(label) + ' пока не настроен</h1><p>На сайте не заданы ключи OAuth-приложения. Сообщите администратору сайта: нужны переменные Cloudflare Pages <code>ACCOUNT_' +
        provider.toUpperCase() + '_CLIENT_ID</code> и <code>ACCOUNT_' + provider.toUpperCase() + '_CLIENT_SECRET</code>.</p><a class="back" href="/login">← Назад</a>',
      500
    );
  }
  const url = new URL(request.url);
  const flowId = (url.searchParams.get('flow') || '').trim();
  const wantLink = url.searchParams.get('link') === '1';
  let flow = null;
  if (flowId) {
    try {
      const raw = await kv(env).get('acct:flow:' + flowId);
      if (raw) flow = JSON.parse(raw);
    } catch { flow = null; }
    if (!flow || flow.status !== 'pending') return fail('Срок входа истёк', 'Начните вход заново из приложения.');
    if (flow.provider !== provider) return fail('Не тот способ входа', 'Начните вход заново.');
  }
  let mode = 'login';
  let uid = '';
  if (flow && flow.mode === 'link' && flow.uid) {
    mode = 'link';
    uid = flow.uid;
  } else if (wantLink) {
    const user = await getUserByToken(env, sessionToken(request));
    if (!user) return fail('Нужно войти', 'Чтобы привязать способ входа, сначала войдите в аккаунт.');
    mode = 'link';
    uid = user.id;
  }
  const state = randomHex(16);
  await kv(env).put(
    'acct:state:' + state,
    JSON.stringify({ provider, flowId, mode, uid, createdAt: Date.now() }),
    { expirationTtl: 600 }
  );
  const redirect = redirectUri(env, provider);
  let auth;
  if (provider === 'github') {
    auth = new URL('https://github.com/login/oauth/authorize');
    auth.searchParams.set('client_id', cfg.clientId);
    auth.searchParams.set('redirect_uri', redirect);
    auth.searchParams.set('scope', 'read:user user:email');
    auth.searchParams.set('state', state);
    auth.searchParams.set('allow_signup', 'true');
  } else {
    auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    auth.searchParams.set('client_id', cfg.clientId);
    auth.searchParams.set('redirect_uri', redirect);
    auth.searchParams.set('response_type', 'code');
    auth.searchParams.set('scope', 'openid email profile');
    auth.searchParams.set('state', state);
    auth.searchParams.set('access_type', 'online');
    auth.searchParams.set('prompt', 'select_account');
  }
  return new Response(null, {
    status: 302,
    headers: {
      location: auth.toString(),
      'set-cookie': 'tor_oauth_state=' + encodeURIComponent(state) + '; Path=/api/account; HttpOnly; Secure; SameSite=Lax; Max-Age=600'
    }
  });
}
