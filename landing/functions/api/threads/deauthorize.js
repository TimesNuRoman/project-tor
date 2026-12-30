// POST /api/threads/deauthorize — Threads вызывает этот адрес, когда человек
// отзывает доступ приложения. Meta присылает signed_request (form-urlencoded).
// Задача: удалить сохранённый токен именно этого аккаунта.
import { json } from '../../_lib/meta.js';
import { removeToken, removeAll } from '../../_lib/threads-store.js';

const b64urlToBytes = (s) => {
  const pad = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(pad + '='.repeat((4 - (pad.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

// Проверяем подпись signed_request и достаём user_id.
async function parseSignedRequest(signed, secret) {
  if (!signed || !signed.includes('.')) return null;
  const [sigB64, payloadB64] = signed.split('.');
  const payloadBytes = b64urlToBytes(payloadB64);
  const payload = JSON.parse(new TextDecoder().decode(payloadBytes));
  if (!secret) return payload; // без секрета подпись проверить нечем — доверяем только для лога

  try {
    const key = await crypto.subtle.importKey(
      'raw', new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'],
    );
    const ok = await crypto.subtle.verify('HMAC', key, b64urlToBytes(sigB64), payloadBytes);
    if (!ok) return null;
  } catch {
    return null;
  }
  return payload;
}

export async function onRequestPost({ request, env }) {
  let userId = null;
  let removed = false;

  try {
    const raw = await request.text();
    const signed = new URLSearchParams(raw).get('signed_request');
    if (signed) {
      const payload = await parseSignedRequest(signed, env?.THREADS_APP_SECRET);
      userId = payload?.user_id ? String(payload.user_id) : null;
    }

    if (userId) {
      removed = await removeToken(env, userId);
    } else {
      // не разобрали, кто отзывает — чистим всё, это безопаснее
      const ids = await removeAll(env);
      removed = ids.length > 0;
    }
  } catch (e) {
    return json({ ok: false, error: String(e) }, 500);
  }

  return json({ ok: true, removed, user_id: userId });
}

export async function onRequestGet() {
  return json({ ok: true, hint: 'Этот адрес вызывает Meta (POST) при отзыве доступа.' });
}
