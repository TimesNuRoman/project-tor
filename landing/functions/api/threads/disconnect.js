// POST /api/threads/disconnect — отключить аккаунт Threads (удалить токен из KV).
// Тело (JSON): { user?: "<id|username>" } — без user отключает все аккаунты.
import { json } from '../../_lib/meta.js';
import { removeToken, removeAll, resolveToken } from '../../_lib/threads-store.js';

export async function onRequestPost({ request, env }) {
  if (!env?.META_TOKENS) return json({ error: 'нет KV-привязки META_TOKENS' }, 500);

  let payload = {};
  try {
    payload = await request.json();
  } catch {
    payload = {};
  }

  if (payload.user) {
    const rec = await resolveToken(env, payload.user);
    if (!rec) return json({ error: `аккаунт не найден: ${payload.user}` }, 404);
    const ok = await removeToken(env, rec.user_id);
    return json({ ok, disconnected: ok ? [String(rec.user_id)] : [] });
  }

  const ids = await removeAll(env);
  return json({ ok: true, disconnected: ids });
}

export async function onRequestGet() {
  return json({ hint: 'POST сюда JSON: { user? } — отключает аккаунт и удаляет его токен.' });
}
