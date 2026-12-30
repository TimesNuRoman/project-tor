// GET /api/ig/status — что настроено в Instagram-интеграции (без токенов).
// Вход отдельный не нужен: используется уже сохранённый токен Meta (meta:token).
import { json } from '../../_lib/meta.js';
import { IG_START_URL, resolveIg, igPublicView } from '../../_lib/ig.js';

export async function onRequestGet({ env }) {
  if (!env?.META_TOKENS) return json({ error: 'нет KV-привязки META_TOKENS' }, 500);

  const r = await resolveIg(env);
  if (!r.connected) {
    return json({
      ok: true,
      configured: false,
      accounts: [],
      startUrl: IG_START_URL,
      error: r.error || null,
    });
  }
  if (!r.ig) {
    return json({
      ok: true,
      configured: false,
      accounts: [],
      startUrl: IG_START_URL,
      error: r.error || 'К Странице не привязан Instagram-аккаунт.',
    });
  }

  return json({
    ok: true,
    configured: true,
    accounts: [igPublicView(r.rec, r.page, r.ig)],
    startUrl: IG_START_URL,
  });
}
