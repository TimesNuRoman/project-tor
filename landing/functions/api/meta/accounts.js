// GET /api/meta/accounts — что доступно приложению по сохранённому токену.
// Токен берётся из KV (META_TOKENS, ключ meta:token) и НЕ отдаётся наружу.
import { GRAPH_VERSION, json } from '../../_lib/meta.js';

async function g(url) {
  const r = await fetch(url);
  const j = await r.json();
  return j;
}

export async function onRequestGet({ env }) {
  if (!env?.META_TOKENS) return json({ error: 'нет KV-привязки META_TOKENS' }, 500);

  let rec = null;
  try {
    const raw = await env.META_TOKENS.get('meta:token');
    if (raw) rec = JSON.parse(raw);
  } catch { rec = null; }

  if (!rec?.access_token) {
    return json({
      connected: false,
      hint: 'Токена нет. Откройте /api/meta/start и войдите.',
    }, 401);
  }

  const token = encodeURIComponent(rec.access_token);
  const base = `https://graph.facebook.com/${GRAPH_VERSION}`;

  const me = await g(`${base}/me?fields=id,name&access_token=${token}`);
  const pages = await g(`${base}/me/accounts?fields=id,name,instagram_business_account{id,username,profile_picture_url}&access_token=${token}`);
  const ads = await g(`${base}/me/adaccounts?fields=id,name,account_status,currency,amount_spent&access_token=${token}`);

  const AD_STATUS = {
    1: 'ACTIVE (активен)',
    2: 'DISABLED (отключён)',
    3: 'UNSETTLED (есть неоплаченный счёт)',
    7: 'PENDING_RISK_REVIEW',
    9: 'IN_GRACE_PERIOD',
    100: 'PENDING_CLOSURE',
    101: 'CLOSED',
  };

  return json({
    connected: true,
    token: {
      user_name: rec.user_name,
      user_id: rec.user_id,
      expires_at: rec.expires_at ? new Date(rec.expires_at).toISOString() : null,
      days_left: rec.expires_at ? Math.max(0, Math.round((rec.expires_at - Date.now()) / 86400000)) : null,
    },
    profile: me.error ? { error: me.error.message } : me,
    pages: (pages.data || []).map((p) => ({
      id: p.id,
      name: p.name,
      instagram: p.instagram_business_account
        ? { id: p.instagram_business_account.id, username: p.instagram_business_account.username }
        : null,
    })),
    pages_error: pages.error?.message || null,
    ad_accounts: (ads.data || []).map((a) => ({
      id: a.id,
      name: a.name,
      status: AD_STATUS[a.account_status] || `код ${a.account_status}`,
      currency: a.currency || null,
      spent: a.amount_spent || null,
    })),
    ads_error: ads.error?.message || null,
  });
}
