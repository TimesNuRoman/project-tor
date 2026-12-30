// GET /api/meta/status — что настроено, без раскрытия секретов.
import { APP_ID, REDIRECT_URI, GRAPH_VERSION, DEFAULT_SCOPE, html } from '../../_lib/meta.js';

export async function onRequestGet({ env }) {
  const secretSet = Boolean(env?.META_APP_SECRET);
  const debug = env?.META_DEBUG === '1';

  let tokenInfo = null;
  if (env?.META_TOKENS) {
    try {
      const raw = await env.META_TOKENS.get('meta:token');
      if (raw) tokenInfo = JSON.parse(raw);
    } catch { tokenInfo = null; }
  }
  const tokenLeftDays = tokenInfo?.expires_at
    ? Math.max(0, Math.round((tokenInfo.expires_at - Date.now()) / 86400000))
    : null;

  const okRow = (ok, text) => `<p>${ok ? '✅' : '❌'} ${text}</p>`;

  return html('Статус Meta-интеграции', `
    <h1>Статус интеграции Meta</h1>
    ${okRow(true, `App ID: <code>${APP_ID}</code>`)}
    ${okRow(secretSet, secretSet
      ? 'App Secret задан на сервере (переменная <code>META_APP_SECRET</code>)'
      : 'App Secret НЕ задан — добавьте переменную <code>META_APP_SECRET</code> в настройках Pages')}
    ${okRow(true, `Redirect URI: <code>${REDIRECT_URI}</code>`)}
    ${okRow(true, `Версия Graph API: <code>${GRAPH_VERSION}</code>`)}
    ${okRow(true, `Базовые права: <code>${DEFAULT_SCOPE.join(', ')}</code>`)}
    ${okRow(!debug, debug ? 'META_DEBUG=1 — полный токен показывается на странице (выключите после отладки)' : 'Отладочный вывод токена выключен')}
    ${tokenInfo
      ? `<p>✅ Токен пользователя сохранён в KV: <b>${tokenInfo.user_name || 'без имени'}</b>
           (id <code>${tokenInfo.user_id || '—'}</code>)${tokenLeftDays !== null
             ? `, действует ещё ~${tokenLeftDays} дн.` : ''}</p>`
      : '<p>❌ Токена пользователя в хранилище нет — выполните вход.</p>'}
    <p>Полный токен в браузер не отдаётся: страница показывает только факт наличия.</p>
    <a class="btn" href="/api/meta/start">Войти через Facebook</a>
    <a class="btn" href="/">На главную</a>
  `);
}
