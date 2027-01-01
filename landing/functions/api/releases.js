// GET /api/releases — последние релизы Project Tor для ленты «Обновления».
import { recentReleases } from '../_lib/release.js';

export async function onRequestGet({ env }) {
  try {
    const releases = await recentReleases(env, 6);
    return new Response(JSON.stringify({ releases }, null, 2), {
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'public, max-age=300',
        'access-control-allow-origin': '*',
      },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e.message || e) }), {
      status: 502,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    });
  }
}
