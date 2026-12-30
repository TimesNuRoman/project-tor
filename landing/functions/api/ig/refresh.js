// POST /api/ig/refresh — продлить долгоживущий токен Meta (ещё на ~60 дней).
// Токен общий для Meta/Instagram/Threads-чтения, поэтому обновляем meta:token.
// Meta разрешает refresh, если токену больше 24 часов и он ещё не истёк.
import { APP_ID, GRAPH_VERSION, json } from '../../_lib/meta.js';
import { readMetaToken, saveMetaToken, resolveIg, igPublicView } from '../../_lib/ig.js';

export async function onRequestPost({ env }) {
  if (!env?.META_TOKENS) return json({ error: 'нет KV-привязки META_TOKENS' }, 500);

  const rec = await readMetaToken(env);
  if (!rec?.access_token) return json({ ok: false, error: 'нет сохранённого токена Meta' }, 401);

  // Продление долгоживущего токена Meta: без client_secret обмена нет.
  const secret = env?.META_APP_SECRET;
  if (!secret) return json({ ok: false, error: 'на сервере не задан META_APP_SECRET' }, 500);

  const url =
    `https://graph.facebook.com/${GRAPH_VERSION}/oauth/access_token?` +
    `grant_type=fb_exchange_token&client_id=${APP_ID}` +
    `&client_secret=${encodeURIComponent(secret)}` +
    `&fb_exchange_token=${encodeURIComponent(rec.access_token)}`;

  let resp;
  try {
    resp = await (await fetch(url)).json();
  } catch (e) {
    return json({ ok: false, error: String(e) }, 400);
  }
  if (resp.error || !resp.access_token) {
    return json({ ok: false, error: resp.error?.message || resp }, 400);
  }

  const expiresIn = Number(resp.expires_in || 0);
  const next = {
    ...rec,
    access_token: resp.access_token,
    expires_at: expiresIn ? Date.now() + expiresIn * 1000 : rec.expires_at || null,
    refreshed_at: Date.now(),
  };
  const saved = await saveMetaToken(env, next);

  const r = await resolveIg(env);
  const acct = r.ig ? igPublicView(next, r.page, r.ig) : null;
  return json({
    ok: saved,
    expires_in_days: expiresIn ? Math.round(expiresIn / 86400) : null,
    accounts: acct ? [acct] : [],
  });
}

export async function onRequestGet() {
  return json({ hint: 'POST /api/ig/refresh — продлевает токен Meta ещё на ~60 дней.' });
}
