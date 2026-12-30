// POST /api/threads/refresh — продлить долгоживущий токен Threads (ещё на 60 дней).
// Тело (JSON): { user?: "<id|username>" } — без user продлевает все подключённые аккаунты.
// Meta разрешает refresh, если токену больше 24 часов и он ещё не истёк.
import { json } from '../../_lib/meta.js';
import { refreshLongLived, threadsMe } from '../../_lib/threads.js';
import { listTokens, resolveToken, saveToken, publicView } from '../../_lib/threads-store.js';

async function refreshOne(env, rec) {
  const resp = await refreshLongLived(rec.access_token).catch((e) => ({ error: { message: String(e) } }));
  if (resp.error || !resp.access_token) {
    return { ok: false, account: publicView(rec), error: resp.error || resp };
  }

  const expiresIn = Number(resp.expires_in || 0);
  const me = await threadsMe(resp.access_token).catch(() => ({}));

  const saved = await saveToken(env, {
    ...rec,
    access_token: resp.access_token,
    user_id: String(rec.user_id),
    username: me?.username || rec.username || null,
    name: me?.name || rec.name || null,
    expires_at: expiresIn ? Date.now() + expiresIn * 1000 : rec.expires_at || null,
    refreshed_at: Date.now(),
  });

  return {
    ok: saved,
    account: publicView({ ...rec, access_token: resp.access_token, expires_at: expiresIn ? Date.now() + expiresIn * 1000 : rec.expires_at }),
    expires_in_days: expiresIn ? Math.round(expiresIn / 86400) : null,
  };
}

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
    if (!rec?.access_token) return json({ error: `аккаунт не найден: ${payload.user}` }, 404);
    return json(await refreshOne(env, rec));
  }

  const all = await listTokens(env);
  if (!all.length) return json({ ok: false, error: 'нет подключённых аккаунтов Threads' }, 401);

  const results = [];
  for (const rec of all) results.push(await refreshOne(env, rec));

  return json({
    ok: results.every((r) => r.ok),
    count: results.length,
    results,
  });
}

export async function onRequestGet() {
  return json({ hint: 'POST сюда JSON: { user? } — продлевает токен ещё на 60 дней.' });
}
