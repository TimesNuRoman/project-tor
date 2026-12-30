// GET /api/threads/callback — Threads возвращает ?code=...&state=...
// Меняем code на долгоживущий токен и кладём его в KV под ключ
// threads:token:<threads_user_id> (см. _lib/threads-store.js).
import { html, readCookie } from '../../_lib/meta.js';
import {
  THREADS_APP_ID, THREADS_SCOPES, exchangeCode, exchangeLongLived, threadsMe,
} from '../../_lib/threads.js';
import { saveToken } from '../../_lib/threads-store.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const error = url.searchParams.get('error');
  const errorDesc = url.searchParams.get('error_description');

  if (error) {
    return html('Доступ не выдан', `
      <h1 class="err">Доступ не выдан</h1>
      <p>Threads вернул ошибку: <b>${esc(error)}</b></p>
      <p>${esc(errorDesc || '')}</p>
      <a class="btn" href="/api/threads/start">Попробовать снова</a>
      <a class="btn" href="/api/threads/status">Статус</a>
    `, 400);
  }

  const cookieState = readCookie(request, 'threads_state');
  if (!state || !cookieState || state !== cookieState) {
    return html('Проверка не пройдена', `
      <h1 class="err">Проверка не пройдена</h1>
      <p>Параметр <code>state</code> не совпал с выданным при старте входа.
         Начните вход заново — так безопаснее.</p>
      <a class="btn" href="/api/threads/start">Начать вход заново</a>
    `, 400);
  }

  if (!code) {
    return html('Нет кода', `<h1 class="err">Threads не прислал код подтверждения</h1>
      <a class="btn" href="/api/threads/start">Начать вход заново</a>`, 400);
  }

  const secret = env?.THREADS_APP_SECRET;
  if (!secret) {
    return html('Не настроено', `
      <h1 class="err">На сервере не задан THREADS_APP_SECRET</h1>
      <p>Секрет приложения Threads (Threads App ID <code>${THREADS_APP_ID}</code>)
         хранится переменной окружения Cloudflare Pages — Settings → Variables and Secrets.</p>
      <p style="font-size:13px">Пока переменной нет, войти не получится.</p>
    `, 500);
  }

  let shortResp;
  try {
    shortResp = await exchangeCode(code, secret);
  } catch (e) {
    return html('Сбой сети', `<h1 class="err">Не удалось связаться с graph.threads.net</h1>
      <pre>${esc(e.message)}</pre><a class="btn" href="/api/threads/start">Попробовать снова</a>`, 502);
  }

  if (shortResp.error || !shortResp.access_token) {
    return html('Ошибка обмена кода', `
      <h1 class="err">Threads отклонил код</h1>
      <pre>${esc(JSON.stringify(shortResp.error || shortResp, null, 2))}</pre>
      <p>Код одноразовый и живёт минуты — просто начните вход заново.</p>
      <a class="btn" href="/api/threads/start">Начать вход заново</a>
    `, 400);
  }

  // Короткий токен (1 час) -> долгоживущий (60 дней)
  let longResp;
  try {
    longResp = await exchangeLongLived(shortResp.access_token, secret);
  } catch {
    longResp = {};
  }
  const token = longResp.access_token || shortResp.access_token;
  const expiresIn = Number(longResp.expires_in || 0);

  const me = await threadsMe(token).catch(() => ({}));
  if (!me?.id) {
    return html('Профиль не прочитан', `
      <h1 class="err">Не удалось определить аккаунт Threads</h1>
      <pre>${esc(JSON.stringify(me, null, 2))}</pre>
      <a class="btn" href="/api/threads/start">Начать вход заново</a>
    `, 502);
  }

  const saved = await saveToken(env, {
    access_token: token,
    user_id: String(me.id),
    username: me.username || null,
    name: me.name || null,
    picture: me.threads_profile_picture_url || null,
    scopes: THREADS_SCOPES,
    expires_at: expiresIn ? Date.now() + expiresIn * 1000 : null,
    obtained_at: Date.now(),
  });

  const days = expiresIn ? Math.round(expiresIn / 86400) : null;
  const debug = env?.THREADS_DEBUG === '1';

  return new Response(html('Доступ к Threads получен', `
    <h1 class="ok">Готово — Threads подключён</h1>
    <p>Токен сохранён под аккаунтом <b>@${esc(me.username || '—')}</b>
       (ключ <code>threads:token:${esc(me.id)}</code>).</p>
    <pre>${esc(JSON.stringify({
      username: me.username || '(не прочитано)',
      user_id: me.id,
      expires_in_days: days,
      token_preview: `${String(token).slice(0, 10)}…${String(token).slice(-4)}`,
      token_length: String(token).length,
    }, null, 2))}</pre>
    ${debug ? `<p>Отладка: полный токен</p><pre>${esc(token)}</pre>` : ''}
    <p>${saved ? '✅ Сохранено.' : '⚠️ Сохранить в KV не удалось.'}</p>
    <a class="btn" href="/api/threads/profile">Проверить профиль</a>
    <a class="btn" href="/api/threads/status">Статус</a>
  `).body, {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'set-cookie': 'threads_state=; Path=/api/threads; Max-Age=0; Secure; HttpOnly; SameSite=Lax',
    },
  });
}
