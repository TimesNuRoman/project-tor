// GET/POST /api/threads/delete — «удаление данных» (data deletion callback / страница).
// Удаляет сохранённые токены Threads из KV. Параметр ?user=<id> удаляет один аккаунт,
// без него — все подключённые.
import { html, json } from '../../_lib/meta.js';
import { removeAll, removeToken } from '../../_lib/threads-store.js';

async function wipe(env, hint) {
  if (hint) {
    const ok = await removeToken(env, hint);
    return { removed: ok, ids: ok ? [String(hint)] : [] };
  }
  const ids = await removeAll(env);
  return { removed: ids.length > 0, ids };
}

export async function onRequestGet({ request, env }) {
  const hint = new URL(request.url).searchParams.get('user');
  const { removed, ids } = await wipe(env, hint);
  const who = ids.length ? ` (${ids.map((i) => `<code>${i}</code>`).join(', ')})` : '';

  return html('Удаление данных Threads', `
    <h1>Удаление данных</h1>
    <p>${removed
      ? `Сохранённые токены Threads${who} удалены из хранилища Project Tor.`
      : 'Сохранённых данных Threads не найдено — удалять нечего.'}</p>
    <p>Мы не храним переписку и публикации: только OAuth-токен для доступа к API.
       После удаления токена доступ к аккаунту Threads потерян.</p>
    <a class="btn" href="/api/threads/status">Статус</a>
    <a class="btn" href="/">На главную</a>
  `);
}

export async function onRequestPost({ request, env }) {
  const hint = new URL(request.url).searchParams.get('user');
  const { removed, ids } = await wipe(env, hint);
  return json({ ok: true, removed, user_ids: ids });
}
