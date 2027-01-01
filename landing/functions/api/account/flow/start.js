// POST /api/account/flow/start — вход/привязка для приложения: создаёт одноразовый flow
// и возвращает ссылку, которую приложение открывает в браузере.
import { getUserByToken, json, kv, providerConfig, randomHex, sessionToken, sha256hex, siteUrl } from '../../../_lib/account.js';

export async function onRequestPost({ request, env }) {
  if (!kv(env)) return json({ ok: false, error: 'Хранилище аккаунтов на сервере не настроено' }, 500);
  let body = {};
  try { body = await request.json(); } catch { /* пустое тело */ }
  const provider = String(body.provider ?? '').trim().toLowerCase();
  const cfg = providerConfig(env, provider);
  if (!cfg) {
    const label = provider === 'github' ? 'GitHub' : provider === 'google' ? 'Google' : provider;
    return json({ ok: false, error: 'Вход через ' + label + ' не настроен на сайте', provider }, 400);
  }
  const link = body.link === true || body.link === 1 || body.link === '1';
  let uid = '';
  if (link) {
    const user = await getUserByToken(env, sessionToken(request));
    if (!user) return json({ ok: false, error: 'unauthorized' }, 401);
    uid = user.id;
  }
  const flowId = randomHex(12);
  const secret = randomHex(24);
  const record = {
    flowId,
    secretHash: await sha256hex(secret),
    provider,
    mode: link ? 'link' : 'login',
    ...(uid ? { uid } : {}),
    status: 'pending',
    createdAt: Date.now()
  };
  await kv(env).put('acct:flow:' + flowId, JSON.stringify(record), { expirationTtl: 900 });
  const url = siteUrl(env) + '/login?flow=' + encodeURIComponent(flowId) + '&provider=' + encodeURIComponent(provider) + (link ? '&link=1' : '');
  return json({ ok: true, flowId, secret, url, provider });
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' } });
}
