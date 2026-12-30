// DELETE /api/threads/unpublish — удалить пост Threads, опубликованный через API.
// Meta: DELETE /{threads-media-id}?access_token=...
// Требует право threads_delete.
// Квери/тело: { user?: "<id|username>", id: "<media id>" }
import { json } from '../../_lib/meta.js';
import { THREADS_API } from '../../_lib/threads.js';
import { resolveToken, publicView } from '../../_lib/threads-store.js';

async function handle(request, env) {
  if (!env?.META_TOKENS) return json({ error: 'нет KV-привязки META_TOKENS' }, 500);

  const url = new URL(request.url);
  let payload = {};
  if (request.headers.get('content-type')?.includes('json')) {
    try { payload = await request.json(); } catch { payload = {}; }
  }

  const id = String(payload.id || url.searchParams.get('id') || '').trim();
  const user = payload.user || url.searchParams.get('user') || undefined;

  if (!id) return json({ hint: 'DELETE /api/threads/unpublish?id=<media id>&user=<id|username>' }, 400);

  const rec = await resolveToken(env, user);
  if (!rec?.access_token) {
    return json({ connected: false, error: 'нет подключённого аккаунта Threads' }, 401);
  }

  const target =
    `${THREADS_API}/${encodeURIComponent(id)}?access_token=${encodeURIComponent(rec.access_token)}`;

  let r;
  try {
    r = await fetch(target, { method: 'DELETE' });
  } catch (e) {
    return json({ ok: false, step: 'fetch', error: String(e), account: publicView(rec) }, 502);
  }

  const raw = await r.text();
  let data = {};
  try { data = JSON.parse(raw); } catch { data = { raw: raw.slice(0, 500) }; }

  if (data?.error || !r.ok) {
    const err = data?.error || data;
    const needScope = err?.code === 10 || /permission/i.test(err?.message || '');
    return json({
      ok: false,
      status: r.status,
      error: err,
      hint: needScope
        ? 'Нужно право threads_delete в сценарии Threads API, затем повторный вход через /api/threads/start'
        : undefined,
      account: publicView(rec),
    }, needScope ? 403 : 502);
  }

  return json({ ok: true, deleted: id, result: data, account: publicView(rec) });
}

function safe(fn) {
  return async (ctx) => {
    try {
      return await fn(ctx.request, ctx.env);
    } catch (e) {
      return json({ ok: false, crashed: String((e && e.stack) || e) }, 500);
    }
  };
}

export const onRequestDelete = safe(handle);
export const onRequestPost = safe(handle);
export const onRequestGet = safe(async (request, env) => {
  const id = new URL(request.url).searchParams.get('id');
  if (!id) return json({ hint: 'DELETE /api/threads/unpublish?id=<media id>&user=<id|username>' });
  return handle(request, env);
});
