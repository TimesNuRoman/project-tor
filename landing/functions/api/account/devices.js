// /api/account/devices — устройства одного аккаунта Project Tor.
// Каждое устройство, вошедшее в аккаунт (компьютер, телефон, браузер), публикует
// себя: имя, платформу и время пульса — поэтому список устройств одинаков на всех
// устройствах и синхронизируется. Компьютер с включённым доступом с других устройств
// дополнительно публикует постоянный P2P-адрес (peerId) и токен владельца — к нему
// можно подключиться из списка в один клик, без QR и одноразовых кодов.
// Хранилище — KV META_TOKENS (ключ acct:devices:<uid>), запись живёт 15 минут без
// пульса (устройства шлют пульс раз в 4 минуты, чтобы не тратить лимит записей KV).
import { getUserByToken, json, kv, sessionToken } from '../../_lib/account.js';

const TTL_MS = 15 * 60 * 1000;
const ONLINE_MS = 6 * 60 * 1000;
const MAX_DEVICES = 20;
const PEER_RE = /^torhost-[a-z0-9]{16,32}$/;
const ID_RE = /^[A-Za-z0-9_-]{6,64}$/;

function keyOf(uid) {
  return 'acct:devices:' + uid;
}

function publicDevice(d, now) {
  const out = {
    id: d.id,
    name: d.hostName || d.name || 'Устройство',
    kind: d.kind || 'web',
    ...(d.platform ? { platform: d.platform } : {}),
    updatedAt: d.updatedAt || 0,
    online: now - (d.updatedAt || 0) < ONLINE_MS,
    /** Компьютер с включённым доступом — к нему можно подключиться по P2P. */
    host: !!(d.host && d.peerId && d.token)
  };
  if (out.host) out.peerId = d.peerId;
  if (out.host && d.url) out.url = d.url;
  return out;
}

function sortDevices(devices) {
  return devices.sort(
    (a, b) => Number(b.host) - Number(a.host) || Number(b.online) - Number(a.online) || b.updatedAt - a.updatedAt
  );
}

async function readDevices(env, uid) {
  try {
    const raw = await kv(env).get(keyOf(uid));
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter((d) => d && typeof d === 'object' && d.id) : [];
  } catch {
    return [];
  }
}

async function writeDevices(env, uid, list) {
  const now = Date.now();
  const keep = list
    .filter((d) => d && ID_RE.test(String(d.id || '')) && now - (Number(d.updatedAt) || 0) < TTL_MS)
    .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0))
    .slice(0, MAX_DEVICES);
  await kv(env).put(keyOf(uid), JSON.stringify(keep));
  return keep;
}

function cleanName(v, kind) {
  const fallback = kind === 'desktop' ? 'Компьютер' : kind === 'mobile' ? 'Телефон' : 'Браузер';
  return String(v || fallback)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60) || fallback;
}

export async function onRequestGet({ request, env }) {
  const user = await getUserByToken(env, sessionToken(request));
  if (!user) return json({ ok: false, error: 'unauthorized' }, 401);
  const now = Date.now();
  const list = (await readDevices(env, user.id)).filter((d) => now - (Number(d.updatedAt) || 0) < TTL_MS);
  const devices = sortDevices(list.map((d) => publicDevice(d, now)));
  return json({ ok: true, devices, ttlMs: TTL_MS, onlineMs: ONLINE_MS });
}

export async function onRequestPost({ request, env }) {
  const user = await getUserByToken(env, sessionToken(request));
  if (!user) return json({ ok: false, error: 'unauthorized' }, 401);
  let body = {};
  try {
    body = (await request.json()) || {};
  } catch {
    body = {};
  }
  const action = String(body.action || 'register').trim().toLowerCase();
  const uid = user.id;
  let list = await readDevices(env, uid);
  const now = Date.now();

  if (action === 'register') {
    const id = String(body.id ?? body.deviceId ?? '').trim();
    if (!ID_RE.test(id)) return json({ ok: false, error: 'некорректный id устройства' }, 400);
    const kindRaw = String(body.kind || 'web').trim().toLowerCase();
    const kind = kindRaw === 'desktop' ? 'desktop' : kindRaw === 'mobile' ? 'mobile' : 'web';
    const name = cleanName(body.name, kind);
    const platform = String(body.platform || '').replace(/\s+/g, ' ').trim().slice(0, 40);

    // Компьютер с включённым доступом публикует P2P-адрес и токен — к нему можно подключиться.
    let peerId = '';
    let token = '';
    let url = '';
    let host = false;
    if (kind === 'desktop' && body.host !== false && (body.peerId || body.token)) {
      peerId = String(body.peerId || '').trim();
      token = String(body.token || '').trim();
      if (!PEER_RE.test(peerId)) return json({ ok: false, error: 'некорректный P2P-адрес компьютера' }, 400);
      if (!token || token.length > 800) return json({ ok: false, error: 'нужен токен доступа компьютера' }, 400);
      // Прямой интернет-адрес компьютера (туннель/UPnP) — запасной путь, если P2P не поднялся.
      const rawUrl = String(body.url || '').trim().replace(/\/+$/, '');
      if (rawUrl && /^https?:\/\/[^\s"'<>]{4,280}$/i.test(rawUrl)) url = rawUrl;
      host = true;
    }

    const rec = {
      id,
      name,
      kind,
      ...(platform ? { platform } : {}),
      ...(host ? { host: true, peerId, token, ...(url ? { url } : {}) } : {}),
      updatedAt: now
    };
    list = list.filter((d) => d.id !== id);
    list.push(rec);
    const keep = await writeDevices(env, uid, list);
    return json({
      ok: true,
      device: publicDevice(rec, now),
      devices: sortDevices(keep.map((d) => publicDevice(d, now)))
    });
  }

  if (action === 'connect') {
    const id = String(body.deviceId ?? body.id ?? '').trim();
    if (!ID_RE.test(id)) return json({ ok: false, error: 'некорректный id устройства' }, 400);
    const fresh = list.filter((d) => now - (Number(d.updatedAt) || 0) < TTL_MS);
    const rec = fresh.find((d) => d.id === id);
    if (!rec) return json({ ok: false, error: 'Устройство не в сети или не найдено — включите доступ на компьютере и обновите список' }, 404);
    if (!rec.host || !rec.peerId || !rec.token) {
      return json({ ok: false, error: 'Это устройство не может принимать подключения — подключитесь к компьютеру с включённым доступом' }, 400);
    }
    rec.lastConnectAt = now;
    await writeDevices(env, uid, fresh);
    return json({
      ok: true,
      device: publicDevice(rec, now),
      hostId: rec.peerId,
      token: rec.token,
      ...(rec.url ? { url: rec.url } : {})
    });
  }

  if (action === 'remove' || action === 'delete' || action === 'unregister') {
    const id = String(body.deviceId ?? body.id ?? '').trim();
    if (!ID_RE.test(id)) return json({ ok: false, error: 'некорректный id устройства' }, 400);
    list = list.filter((d) => d.id !== id);
    const keep = await writeDevices(env, uid, list);
    return json({ ok: true, devices: sortDevices(keep.map((d) => publicDevice(d, now))), removed: id });
  }

  return json({ ok: false, error: 'неизвестное действие: ' + action }, 400);
}

export async function onRequestOptions() {
  return new Response(null, {
    status: 204,
    headers: {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'authorization, content-type',
      'access-control-allow-methods': 'GET, POST, OPTIONS'
    }
  });
}
