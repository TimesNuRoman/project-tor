// GET /api/ig/media/<id>.<ext> — публичная отдача картинки, загруженной для Instagram.
import { json } from '../../../_lib/meta.js';

export async function onRequestGet({ env, params }) {
  const file = String(params?.file || '');
  const m = /^([a-f0-9]{16,64})\.(jpg|jpeg|png|webp)$/i.exec(file);
  if (!m) return json({ error: 'not found' }, 404);
  const raw = env?.META_TOKENS ? await env.META_TOKENS.get('ig:media:' + m[1]) : null;
  if (!raw) return json({ error: 'not found' }, 404);
  let rec = null;
  try {
    rec = JSON.parse(raw);
  } catch {
    rec = null;
  }
  if (!rec?.b64) return json({ error: 'not found' }, 404);
  let bin = '';
  try {
    bin = atob(String(rec.b64));
  } catch {
    return json({ error: 'not found' }, 404);
  }
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Response(bytes, {
    status: 200,
    headers: {
      'content-type': String(rec.mime || 'image/jpeg'),
      'content-length': String(bytes.length),
      'cache-control': 'public, max-age=3600',
      'access-control-allow-origin': '*',
    },
  });
}

export async function onRequestHead(ctx) {
  const r = await onRequestGet(ctx);
  return new Response(null, { status: r.status, headers: r.headers });
}
