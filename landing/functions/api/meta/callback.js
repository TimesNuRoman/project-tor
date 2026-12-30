// GET /api/meta/callback — Meta возвращает сюда ?code=...&state=...
// Здесь code меняется на токен. Токен НЕ показывается на странице:
// полный токен доступен только при META_DEBUG=1 (env-переменная Pages).
import {
  APP_ID, REDIRECT_URI, GRAPH_VERSION,
  html, readCookie, exchangeLongLived, graphMe,
} from '../../_lib/meta.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const error = url.searchParams.get('error');
  const errorDesc = url.searchParams.get('error_description');

  // 1. Пользователь отказал в доступе
  if (error) {
    return html('Доступ не выдан', `
      <h1 class="err">Доступ не выдан</h1>
      <p>Meta вернула ошибку: <b>${esc(error)}</b></p>
      <p>${esc(errorDesc || '')}</p>
      <a class="btn" href="/api/meta/start">Попробовать снова</a>
      <a class="btn" href="/">На главную</a>
    `, 400);
  }

  // 2. Проверка state (защита от CSRF)
  const cookieState = readCookie(request, 'meta_state');
  if (!state || !cookieState || state !== cookieState) {
    return html('Проверка не пройдена', `
      <h1 class="err">Проверка не пройдена</h1>
      <p>Параметр <code>state</code> не совпал с тем, что был выдан при старте входа.
         Это бывает, если страница открыта давно или ссылка скопирована из чужого браузера.</p>
      <a class="btn" href="/api/meta/start">Начать вход заново</a>
    `, 400);
  }

  if (!code) {
    return html('Нет кода', `<h1 class="err">Meta не прислала код подтверждения</h1>
      <a class="btn" href="/api/meta/start">Начать вход заново</a>`, 400);
  }

  const secret = env?.META_APP_SECRET;
  if (!secret) {
    return html('Не настроено', `
      <h1 class="err">На сервере не задан META_APP_SECRET</h1>
      <p>Секрет приложения хранится переменной окружения Cloudflare Pages
         (Settings → Variables and Secrets) и в код не попадает.</p>
    `, 500);
  }

  // 3. code -> короткий токен (2 часа)
  const tokenUrl =
    `https://graph.facebook.com/${GRAPH_VERSION}/oauth/access_token?` +
    `client_id=${APP_ID}&redirect_uri=${encodeURIComponent(REDIRECT_URI)}` +
    `&client_secret=${encodeURIComponent(secret)}&code=${encodeURIComponent(code)}`;

  let shortResp;
  try {
    shortResp = await (await fetch(tokenUrl)).json();
  } catch (e) {
    return html('Сбой сети', `<h1 class="err">Не удалось связаться с graph.facebook.com</h1>
      <pre>${esc(e.message)}</pre><a class="btn" href="/api/meta/start">Попробовать снова</a>`, 502);
  }

  if (shortResp.error || !shortResp.access_token) {
    return html('Ошибка обмена кода', `
      <h1 class="err">Meta отклонила код</h1>
      <pre>${esc(JSON.stringify(shortResp.error || shortResp, null, 2))}</pre>
      <p>Код одноразовый и живёт минуты — просто начните вход заново.</p>
      <a class="btn" href="/api/meta/start">Начать вход заново</a>
    `, 400);
  }

  // 4. Короткий токен -> долгоживущий (обычно ~60 дней)
  let longResp;
  try {
    longResp = await exchangeLongLived(shortResp.access_token, secret);
  } catch {
    longResp = { access_token: shortResp.access_token, expires_in: shortResp.expires_in };
  }
  const token = longResp.access_token || shortResp.access_token;
  const expiresIn = Number(longResp.expires_in || shortResp.expires_in || 0);

  // 5. Кто вошёл
  const me = await graphMe(token).catch(() => ({}));

  // 6. Сохраняем долгоживущий токен в KV (переживает перезагрузки и деплои)
  let saved = false;
  if (env?.META_TOKENS) {
    try {
      await env.META_TOKENS.put('meta:token', JSON.stringify({
        access_token: token,
        user_id: me?.id || null,
        user_name: me?.name || null,
        expires_at: expiresIn ? Date.now() + expiresIn * 1000 : null,
        obtained_at: Date.now(),
      }));
      saved = true;
    } catch {
      saved = false;
    }
  }

  const days = expiresIn ? Math.round(expiresIn / 86400) : null;
  const debug = env?.META_DEBUG === '1';

  const body = `
    <h1 class="ok">Готово — доступ получен</h1>
    <p>Meta вернула код, Project Tor обменял его на токен.</p>
    <pre>${esc(JSON.stringify({
      user: me?.name || '(не прочитано)',
      user_id: me?.id || null,
      token_type: longResp.token_type || shortResp.token_type || 'bearer',
      expires_in_days: days,
      token_preview: `${String(token).slice(0, 12)}…${String(token).slice(-6)}`,
      token_length: String(token).length,
    }, null, 2))}</pre>
    ${debug ? `<p>Режим отладки: полный токен</p><pre>${esc(token)}</pre>` : ''}
    <p>Токен сохранён в хранилище Cloudflare (KV <code>META_TOKENS</code>)${saved ? '' : ' — <b>но сохранить не удалось</b>'}. В коде страниц он не показывается.</p>
    <a class="btn" href="/api/meta/status">Проверить статус</a>
    <a class="btn" href="/">На главную</a>
  `;

  return new Response(html('Доступ получен', body).body, {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      // забираем одноразовый state
      'set-cookie': 'meta_state=; Path=/api/meta; Max-Age=0; Secure; HttpOnly; SameSite=Lax',
    },
  });
}
