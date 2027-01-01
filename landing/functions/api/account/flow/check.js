// POST /api/account/flow/check — приложение проверяет, завершился ли вход по flow.
import { json, kv, publicUser, sha256hex } from '../../../_lib/account.js';

export async function onRequestPost({ request, env }) {
  const k = kv(env);
  if (!k) return json({ ok: false, error: 'Хранилище аккаунтов не настроено' }, 500);
  let body = {};
  try { body = await request.json(); } catch { /* пустое тело */ }
  const flowId = String(body.flowId ?? '').trim();
  const secret = String(body.secret ?? '').trim();
  if (!flowId || !secret) return json({ ok: false, error: 'Нужны flowId и secret' }, 400);
  const raw = await k.get('acct:flow:' + flowId);
  if (!raw) return json({ ok: false, error: 'Срок входа истёк — начните заново' }, 404);
  let rec;
  try { rec = JSON.parse(raw); } catch { return json({ ok: false, error: 'Повреждённая запись входа' }, 500); }
  if ((await sha256hex(secret)) !== rec.secretHash) return json({ ok: false, error: 'Неверный secret' }, 403);
  if (rec.status !== 'done') return json({ ok: true, status: 'pending' });
  let user = null;
  if (rec.uid) {
    const uraw = await k.get('acct:user:' + rec.uid);
    if (uraw) { try { user = JSON.parse(uraw); } catch { user = null; } }
  }
  const token = rec.mode === 'login' ? rec.token || '' : '';
  await k.delete('acct:flow:' + flowId);
  return json({ ok: true, status: 'done', token, user: publicUser(user) });
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' } });
}
