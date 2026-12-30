// Хранилище токенов Threads в KV (привязка META_TOKENS).
//
// Раньше был один общий ключ threads:token — одна привязка на весь сервис.
// Теперь токен живёт под ключом threads:token:<threads_user_id>, а список
// подключённых аккаунтов — в threads:index (массив id).
// Старый общий ключ читается и автоматически переезжает при первом обращении.

const LEGACY_KEY = 'threads:token';
const INDEX_KEY = 'threads:index';

export const tokenKey = (id) => `threads:token:${id}`;

export async function readIndex(env) {
  if (!env?.META_TOKENS) return [];
  try {
    const raw = await env.META_TOKENS.get(INDEX_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

async function writeIndex(env, ids) {
  await env.META_TOKENS.put(INDEX_KEY, JSON.stringify([...new Set(ids)]));
}

// Сохранить запись токена. rec: {access_token, user_id, username, name, ...}
export async function saveToken(env, rec) {
  if (!env?.META_TOKENS || !rec?.access_token || !rec?.user_id) return false;
  const id = String(rec.user_id);
  const record = { ...rec, user_id: id, updated_at: Date.now() };
  try {
    await env.META_TOKENS.put(tokenKey(id), JSON.stringify(record));
    const idx = await readIndex(env);
    if (!idx.includes(id)) {
      idx.push(id);
      await writeIndex(env, idx);
    }
    return true;
  } catch {
    return false;
  }
}

export async function getToken(env, userId) {
  if (!env?.META_TOKENS || !userId) return null;
  try {
    const raw = await env.META_TOKENS.get(tokenKey(String(userId)));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

// Все подключённые аккаунты. Заодно переносит старый общий ключ.
export async function listTokens(env) {
  if (!env?.META_TOKENS) return [];

  // Миграция legacy-ключа threads:token -> threads:token:<id>
  try {
    const legacyRaw = await env.META_TOKENS.get(LEGACY_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw);
      if (legacy?.access_token) {
        const id = String(legacy.user_id || 'unknown');
        const idx = await readIndex(env);
        if (!idx.includes(id)) {
          await env.META_TOKENS.put(tokenKey(id), JSON.stringify({ ...legacy, user_id: id, migrated: true }));
          idx.push(id);
          await writeIndex(env, idx);
        }
      }
      await env.META_TOKENS.delete(LEGACY_KEY);
    }
  } catch {
    // миграция не критична — просто идём дальше
  }

  const idx = await readIndex(env);
  const out = [];
  for (const id of idx) {
    const rec = await getToken(env, id);
    if (rec?.access_token) out.push(rec);
  }
  return out;
}

// Найти запись по id, username (без @) или вернуть первую, если подсказки нет.
export async function resolveToken(env, hint) {
  const all = await listTokens(env);
  if (!all.length) return null;
  if (!hint) return all[0];

  const h = String(hint).replace(/^@/, '').toLowerCase();
  return (
    all.find((r) => String(r.user_id) === String(hint)) ||
    all.find((r) => String(r.username || '').toLowerCase() === h) ||
    null
  );
}

export async function removeToken(env, userId) {
  if (!env?.META_TOKENS || !userId) return false;
  const id = String(userId);
  try {
    await env.META_TOKENS.delete(tokenKey(id));
    const idx = await readIndex(env);
    const rest = idx.filter((x) => x !== id);
    if (rest.length) await writeIndex(env, rest);
    else await env.META_TOKENS.delete(INDEX_KEY);
    return true;
  } catch {
    return false;
  }
}

export async function removeAll(env) {
  if (!env?.META_TOKENS) return [];
  const all = await listTokens(env);
  const ids = all.map((r) => String(r.user_id));
  for (const id of ids) {
    try { await env.META_TOKENS.delete(tokenKey(id)); } catch {}
  }
  try {
    await env.META_TOKENS.delete(INDEX_KEY);
    await env.META_TOKENS.delete(LEGACY_KEY);
  } catch {}
  return ids;
}

// Сколько дней осталось до конца токена (или null).
export function daysLeft(rec) {
  if (!rec?.expires_at) return null;
  return Math.max(0, Math.round((rec.expires_at - Date.now()) / 86400000));
}

// Публичное представление записи — без токена.
export function publicView(rec) {
  return {
    user_id: rec.user_id,
    username: rec.username || null,
    name: rec.name || null,
    picture: rec.picture || null,
    scopes: rec.scopes || null,
    obtained_at: rec.obtained_at || null,
    expires_at: rec.expires_at || null,
    days_left: daysLeft(rec),
    expired: rec.expires_at ? rec.expires_at < Date.now() : false,
  };
}
