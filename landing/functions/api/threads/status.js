// GET /api/threads/status — что настроено в Threads-интеграции, без секретов.
// Показывает все подключённые аккаунты (мультипользовательский режим).
import { html } from '../../_lib/meta.js';
import {
  THREADS_APP_ID, THREADS_REDIRECT_URI, THREADS_SCOPES,
} from '../../_lib/threads.js';
import { listTokens, publicView } from '../../_lib/threads-store.js';

export async function onRequestGet({ env }) {
  const secretSet = Boolean(env?.THREADS_APP_SECRET);
  const accounts = (await listTokens(env)).map(publicView);

  const row = (ok, text) => `<p>${ok ? '✅' : '❌'} ${text}</p>`;

  const list = accounts.length
    ? accounts.map((a) => `
      <p>✅ <b>@${a.username || '—'}</b> (id <code>${a.user_id}</code>)${a.days_left !== null ? ` — ещё ~${a.days_left} дн.` : ''}
         ${a.expired ? ' <span class="err">токен истёк</span>' : ''}</p>`).join('')
    : '<p>❌ Подключённых аккаунтов Threads нет — выполните вход.</p>';

  return html('Статус Threads-интеграции', `
    <h1>Статус интеграции Threads</h1>
    ${row(true, `Threads App ID: <code>${THREADS_APP_ID}</code>`)}
    ${row(secretSet, secretSet
      ? 'Секрет приложения задан (<code>THREADS_APP_SECRET</code>)'
      : 'Секрет не задан — добавьте <code>THREADS_APP_SECRET</code> в Variables and Secrets проекта Pages')}
    ${row(true, `Redirect URI: <code>${THREADS_REDIRECT_URI}</code>`)}
    ${row(true, `Права: <code>${THREADS_SCOPES.join(', ')}</code>`)}
    <h2 style="font-size:20px;margin-top:28px">Подключённые аккаунты (${accounts.length})</h2>
    ${list}
    <a class="btn" href="/api/threads/start">Подключить Threads</a>
    <a class="btn" href="/api/threads/accounts">Список (JSON)</a>
    <a class="btn" href="/api/threads/profile">Профиль</a>
    <a class="btn" href="/api/meta/status">Статус Meta</a>
  `);
}
