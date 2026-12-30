// POST /api/ig/disconnect — отключить Instagram.
// Важно: отдельного токена у Instagram нет — он живёт в общем ключе meta:token
// (тот же, что у входа через Facebook). Поэтому отключение удаляет meta:token:
// вместе с ним перестанут читаться и страницы Meta.
import { json } from '../../_lib/meta.js';
import { resolveIg } from '../../_lib/ig.js';

export async function onRequestPost({ env }) {
  if (!env?.META_TOKENS) return json({ error: 'нет KV-привязки META_TOKENS' }, 500);

  const r = await resolveIg(env);
  const had = Boolean(r.rec?.access_token);

  try {
    await env.META_TOKENS.delete('meta:token');
  } catch {
    return json({ ok: false, error: 'не удалось удалить токен из хранилища' }, 500);
  }

  return json({
    ok: true,
    disconnected: had ? [String(r.ig?.id || r.rec?.user_id || 'meta')] : [],
    note: 'Токен Meta удалён — Instagram и чтение страниц Meta отключены. Чтобы вернуть доступ, войди через Facebook заново.',
  });
}

export async function onRequestGet() {
  return json({ hint: 'POST /api/ig/disconnect — отключает Instagram (удаляет общий токен Meta).' });
}
