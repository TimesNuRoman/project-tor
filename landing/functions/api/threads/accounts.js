// GET /api/threads/accounts — список подключённых аккаунтов Threads (без токенов).
import { json } from '../../_lib/meta.js';
import { listTokens, publicView } from '../../_lib/threads-store.js';

export async function onRequestGet({ env }) {
  if (!env?.META_TOKENS) return json({ error: 'нет KV-привязки META_TOKENS' }, 500);
  const accounts = (await listTokens(env)).map(publicView);
  return json({ count: accounts.length, accounts });
}
