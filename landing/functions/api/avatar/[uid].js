// GET /api/avatar/:uid — фото профиля аккаунта из Cloudflare KV (acct:avatar:<uid>).
import { kv } from '../../_lib/account.js';

export async function onRequestGet({ params, env }) {
  const uid = String(params.uid || '').replace(/[^A-Za-z0-9_]/g, '');
  if (!uid) return new Response('not found', { status: 404 });
  const k = kv(env);
  if (!k) return new Response('not found', { status: 404 });
  try {
    const res = await k.getWithMetadata('acct:avatar:' + uid, { type: 'arrayBuffer' });
    if (!res || !res.value) {
      return new Response('not found', { status: 404, headers: { 'cache-control': 'no-store', 'access-control-allow-origin': '*' } });
    }
    const type = (res.metadata && res.metadata.type) || 'image/jpeg';
    return new Response(res.value, {
      status: 200,
      headers: {
        'content-type': type,
        'cache-control': 'public, max-age=3600',
        'access-control-allow-origin': '*'
      }
    });
  } catch {
    return new Response('not found', { status: 404, headers: { 'cache-control': 'no-store' } });
  }
}
