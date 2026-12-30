// GET /api/ig/status — что настроено в Instagram-интеграции (без токенов).
// Вход отдельный не нужен: используется уже сохранённый токен Meta (meta:token).
// Отдаёт и выданные права: панели нужно знать, доступна ли переписка (DM).
import { json } from '../../_lib/meta.js';
import { IG_START_URL, IG_GRAPH, g, resolveIg, igPublicView } from '../../_lib/ig.js';

// Права переписки в Meta называются по-разному в разных версиях приложения.
const MSG_SCOPES = ['instagram_manage_messages', 'instagram_business_manage_messages'];
// Право отвечать на комментарии (чтение комментариев идёт с instagram_basic).
const COMMENT_SCOPES = ['instagram_manage_comments', 'instagram_business_manage_comments'];

// Спрашиваем у Graph, что реально выдано пользователю. Ошибка сети — не повод
// врать: тогда доступ к переписке остаётся null («неизвестно»).
async function readScopes(token) {
  if (!token) return null;
  const res = await g(IG_GRAPH + '/me/permissions?access_token=' + encodeURIComponent(token));
  if (res.error || !Array.isArray(res.data)) return null;
  return res.data.filter((p) => p?.status === 'granted').map((p) => String(p?.permission || '')).filter(Boolean);
}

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
      scopes: [],
      canReadMessages: false,
      canSendMessages: false,
    });
  }
  if (!r.ig) {
    return json({
      ok: true,
      configured: false,
      accounts: [],
      startUrl: IG_START_URL,
      error: r.error || 'К Странице не привязан Instagram-аккаунт.',
      scopes: [],
      canReadMessages: false,
      canSendMessages: false,
    });
  }

  const token = r.pageToken || r.rec?.access_token || null;
  const scopes = await readScopes(r.rec?.access_token || null);
  const list = Array.isArray(scopes) ? scopes : [];
  const hasMessages = list.length > 0 && list.some((s) => MSG_SCOPES.includes(s));
  const hasComments = list.length > 0 && list.some((s) => COMMENT_SCOPES.includes(s));

  return json({
    ok: true,
    configured: true,
    accounts: [igPublicView(r.rec, r.page, r.ig)],
    startUrl: IG_START_URL,
    scopes: list,
    // null — проверить не удалось (Graph не ответил); панель тогда просто пробует.
    canReadMessages: list.length ? hasMessages : null,
    canSendMessages: list.length ? hasMessages && Boolean(token) : null,
    canManageComments: list.length ? hasComments : null,
  });
}
