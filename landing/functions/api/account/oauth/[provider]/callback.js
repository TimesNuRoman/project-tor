// GET /api/account/oauth/:provider/callback — обмен кода, создание/привязка аккаунта.
import {
  cookieValue, esc, htmlPage, json, kv, providerConfig, randomHex, redirectUri, saveSession, saveUser, siteUrl
} from '../../../../_lib/account.js';

function errorPage(text, back = '/login') {
  return htmlPage('Вход не выполнен', '<h1>Вход не выполнен</h1><p>' + esc(text) + '</p><a class="back" href="' + esc(back) + '">← Попробовать снова</a>', 400);
}

async function attachProvider(user, provider, profile) {
  user.providers = user.providers || {};
  user.providers[provider] = {
    id: String(profile.id || ''),
    ...(profile.login ? { login: profile.login } : {}),
    ...(profile.name ? { name: profile.name } : {}),
    ...(profile.email ? { email: profile.email } : {}),
    ...(profile.avatar ? { avatar: profile.avatar } : {}),
    linkedAt: Date.now()
  };
  if (!user.name && (profile.name || profile.login)) user.name = profile.name || profile.login;
  if (!user.email && profile.email) user.email = profile.email;
  // Пользовательское фото (загруженное в аккаунт) не перезаписываем фото провайдера.
  if (!user.avatarCustom && profile.avatar) {
    user.avatar = profile.avatar;
    user.avatarSource = profile.avatar;
  }
}

async function findOrCreateUser(env, provider, profile, linkUid) {
  const k = kv(env);
  const pid = String(profile.id || '').trim();
  if (!pid) throw new Error('Провайдер не сообщил идентификатор пользователя');
  const linkKey = 'acct:link:' + provider + ':' + pid;
  const existingUid = await k.get(linkKey);
  if (linkUid) {
    const raw = await k.get('acct:user:' + linkUid);
    if (!raw) throw new Error('Аккаунт не найден — войдите заново');
    if (existingUid && existingUid !== linkUid) throw new Error('Этот ' + provider + ' уже привязан к другому аккаунту Project Tor');
    const user = JSON.parse(raw);
    await attachProvider(user, provider, profile);
    user.updatedAt = Date.now();
    await saveUser(env, user);
    await k.put(linkKey, linkUid);
    if (user.email) await k.put('acct:email:' + String(user.email).toLowerCase(), linkUid);
    return user;
  }
  let user = null;
  if (existingUid) {
    const raw = await k.get('acct:user:' + existingUid);
    if (raw) user = JSON.parse(raw);
  }
  if (!user && profile.email) {
    const byEmail = await k.get('acct:email:' + String(profile.email).toLowerCase());
    if (byEmail) {
      const raw = await k.get('acct:user:' + byEmail);
      if (raw) user = JSON.parse(raw);
    }
  }
  if (!user) {
    const uid = 'u_' + randomHex(8);
    user = {
      id: uid,
      name: profile.name || profile.login || profile.email || 'Пользователь',
      email: profile.email || '',
      avatar: profile.avatar || '',
      avatarSource: profile.avatar || '',
      avatarCustom: false,
      createdAt: Date.now(),
      providers: {}
    };
  }
  await attachProvider(user, provider, profile);
  user.updatedAt = Date.now();
  await saveUser(env, user);
  await k.put(linkKey, user.id);
  if (user.email) await k.put('acct:email:' + String(user.email).toLowerCase(), user.id);
  return user;
}

async function fetchGithubProfile(cfg, code, redirect) {
  const tr = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'project-tor' },
    body: new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.clientSecret, code, redirect_uri: redirect }).toString()
  });
  const td = await tr.json().catch(() => ({}));
  if (!tr.ok || !td.access_token) throw new Error(String(td.error_description || td.error || 'GitHub не выдал токен'));
  const ur = await fetch('https://api.github.com/user', {
    headers: { authorization: 'Bearer ' + td.access_token, accept: 'application/vnd.github+json', 'user-agent': 'project-tor' }
  });
  const u = await ur.json().catch(() => ({}));
  if (!ur.ok || !u.id) throw new Error('GitHub не вернул профиль');
  let email = u.email || '';
  if (!email) {
    try {
      const er = await fetch('https://api.github.com/user/emails', {
        headers: { authorization: 'Bearer ' + td.access_token, accept: 'application/vnd.github+json', 'user-agent': 'project-tor' }
      });
      const list = await er.json().catch(() => []);
      if (Array.isArray(list)) {
        const best = list.find((e) => e.primary && e.verified) || list.find((e) => e.verified) || null;
        if (best) email = best.email || '';
      }
    } catch { /* e-mail необязателен */ }
  }
  return { id: String(u.id), login: u.login || '', name: u.name || u.login || '', email, avatar: u.avatar_url || '' };
}

async function fetchGoogleProfile(cfg, code, redirect) {
  const tr = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({
      code, client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uri: redirect, grant_type: 'authorization_code'
    }).toString()
  });
  const td = await tr.json().catch(() => ({}));
  if (!tr.ok || !td.access_token) throw new Error(String(td.error_description || td.error || 'Google не выдал токен'));
  const ur = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { authorization: 'Bearer ' + td.access_token, accept: 'application/json' }
  });
  const u = await ur.json().catch(() => ({}));
  if (!ur.ok || !u.sub) throw new Error('Google не вернул профиль');
  return { id: String(u.sub), name: u.name || '', email: u.email || '', avatar: u.picture || '', emailVerified: u.email_verified !== false };
}

export async function onRequestGet({ request, env, params }) {
  const provider = String(params?.provider || '').toLowerCase();
  const cfg = providerConfig(env, provider);
  if (!cfg) return errorPage('Вход через этого провайдера не настроен на сайте');
  const url = new URL(request.url);
  const code = url.searchParams.get('code') || '';
  const state = url.searchParams.get('state') || '';
  const err = url.searchParams.get('error');
  let st = null;
  try {
    const raw = state ? await kv(env).get('acct:state:' + state) : null;
    if (raw) st = JSON.parse(raw);
  } catch { st = null; }
  if (state) { try { await kv(env).delete('acct:state:' + state); } catch { /* ignore */ } }
  if (err) {
    return errorPage(url.searchParams.get('error_description') || ('Провайдер вернул ошибку: ' + err));
  }
  if (!st || st.provider !== provider || !code) {
    return errorPage('Ответ входа не совпал с начатым — попробуйте ещё раз');
  }
  const redirect = redirectUri(env, provider);
  let profile;
  try {
    profile = provider === 'github' ? await fetchGithubProfile(cfg, code, redirect) : await fetchGoogleProfile(cfg, code, redirect);
  } catch (e) {
    return errorPage(String(e?.message || e));
  }
  let user;
  try {
    user = await findOrCreateUser(env, provider, profile, st.mode === 'link' && st.uid ? st.uid : '');
  } catch (e) {
    return errorPage(String(e?.message || e), st.mode === 'link' ? '/account' : '/login');
  }
  const k = kv(env);
  const isLink = st.mode === 'link';
  if (st.flowId) {
    try {
      const raw = await k.get('acct:flow:' + st.flowId);
      if (raw) {
        const rec = JSON.parse(raw);
        rec.status = 'done';
        rec.uid = user.id;
        if (!isLink) {
          const token = await saveSession(env, user.id);
          rec.token = token;
        }
        await k.put('acct:flow:' + st.flowId, JSON.stringify(rec), { expirationTtl: 900 });
      }
    } catch { /* ignore */ }
  }
  if (isLink) {
    if (st.flowId) {
      return htmlPage('Готово', '<h1>Способ входа привязан ✓</h1><p>Можно закрыть вкладку и вернуться в приложение Project Tor.</p>');
    }
    return new Response(null, { status: 302, headers: { location: siteUrl(env) + '/account?linked=' + provider } });
  }
  const token = await saveSession(env, user.id);
  if (st.flowId) {
    try {
      const raw = await k.get('acct:flow:' + st.flowId);
      if (raw) {
        const rec = JSON.parse(raw);
        rec.token = token;
        await k.put('acct:flow:' + st.flowId, JSON.stringify(rec), { expirationTtl: 900 });
      }
    } catch { /* ignore */ }
    return htmlPage('Готово', '<h1>Вход выполнен ✓</h1><p>Аккаунт <b>' + esc(user.name || user.email || 'Project Tor') + '</b> подключён. Вернитесь в приложение Project Tor — оно уже ждёт.</p>');
  }
  return new Response(null, {
    status: 302,
    headers: {
      location: siteUrl(env) + '/account',
      'set-cookie': 'tor_session=' + encodeURIComponent(token) + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + 90 * 86400
    }
  });
}
