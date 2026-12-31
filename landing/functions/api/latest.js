// GET /api/latest — последний релиз Project Tor (JSON, без секретов).
import { androidAsset, latestRelease, primaryAsset } from '../_lib/release.js';

export async function onRequestGet({ env }) {
  try {
    const rel = await latestRelease(env);
    const main = primaryAsset(rel);
    const android = androidAsset(rel);
    return new Response(JSON.stringify({
      tag: rel.tag,
      name: rel.name,
      published_at: rel.published_at,
      page: rel.page,
      download: main ? { name: main.name, size: main.size, url: main.url, downloads: main.downloads } : null,
      android: android ? { name: android.name, size: android.size, url: android.url, downloads: android.downloads } : null,
      assets: rel.assets,
    }, null, 2), {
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
