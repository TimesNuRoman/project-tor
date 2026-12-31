/**
 * P2P-хост на компьютере: принимает DataConnection от телефона (PeerJS)
 * и проксирует его HTTP-запросы и WebSocket-мост к локальному серверу Project Tor.
 *
 * Запросы помечаются заголовком x-forwarded-for, чтобы сервер на ПК видел их
 * как внешние: нужен токен владельца, а локальные маршруты (/api/host/*) закрыты.
 */
import { fetchHostState } from './remoteAccess';
import { b64dec, b64enc, pairPeerId, peerHostId, peerOptions } from './p2p';
import { getServerUrl } from './api';

const CHUNK = 9000;
/** Внешний адрес-заглушка (TEST-NET-3): сервер считает такие запросы удалёнными. */
const REMOTE_IP = '203.0.113.7';
/** Маршруты управления компьютером через P2P недоступны. */
const LOCAL_ONLY = /^\/api\/host\/(state|session|pair|access|internet|ssh)(\/|\?|$)/;

interface PeerRec {
  id: string;
  peer: any;
  ready: boolean;
}

interface ReqHead {
  id: number;
  method: string;
  path: string;
  headers: Record<string, string>;
  bodySize: number;
  chunks: Uint8Array[];
  got: number;
}

const peers = new Map<string, PeerRec>();
const backoff = new Map<string, number>();
let pairNow = '';
let peerCtor: any = null;
let lastError = '';

function localBase(): string {
  return getServerUrl().replace(/\/+$/, '');
}

async function ctor(): Promise<any> {
  if (!peerCtor) peerCtor = (await import('peerjs')).default;
  return peerCtor;
}

function concat(chunks: Uint8Array[], size: number): Uint8Array {
  if (chunks.length === 1) return chunks[0];
  const out = new Uint8Array(size);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

/** Обслуживание одного DataConnection от телефона. */
function serveConn(conn: any): void {
  const awaitBody: ReqHead[] = [];
  const sockets = new Map<number, WebSocket>();

  const send = (obj: unknown) => {
    try {
      conn.send(JSON.stringify(obj));
    } catch {
      /* канал закрыт */
    }
  };
  const sendBody = (id: number, buf: Uint8Array) => {
    for (let off = 0; off < buf.length; off += CHUNK) {
      send({ t: 'resb', id, d: b64enc(buf.subarray(off, off + CHUNK)) });
    }
  };
  const sendJson = (id: number, status: number, statusText: string, obj: unknown) => {
    const b = new TextEncoder().encode(JSON.stringify(obj));
    send({ t: 'res', id, status, statusText, headers: { 'content-type': 'application/json' }, bodySize: b.length });
    sendBody(id, b);
  };

  const startReq = async (rec: ReqHead, body: Uint8Array | null): Promise<void> => {
    const path = rec.path.startsWith('/') ? rec.path : '/' + rec.path;
    if (LOCAL_ONLY.test(path)) {
      sendJson(rec.id, 403, 'Forbidden', { error: 'forbidden' });
      return;
    }
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(rec.headers || {})) {
      if (typeof v !== 'string') continue;
      const key = k.toLowerCase();
      if (key === 'host' || key === 'content-length' || key === 'x-forwarded-for' || key === 'cf-connecting-ip') continue;
      headers[key] = v;
    }
    headers['x-forwarded-for'] = REMOTE_IP;
    const init: RequestInit = { method: rec.method, headers };
    if (body && body.length && rec.method !== 'GET' && rec.method !== 'HEAD') {
      init.body = body as unknown as BodyInit;
    }
    try {
      const res = await fetch(localBase() + path, init);
      let buf = new Uint8Array(await res.arrayBuffer());
      const pathname = path.split('?')[0];
      if (pathname === '/api/host/claim' && res.ok) {
        // Дописываем постоянный P2P-адрес компьютера: телефон запомнит его для переподключений.
        try {
          const data = JSON.parse(new TextDecoder().decode(buf) || '{}');
          data.peerId = peerHostId();
          buf = new TextEncoder().encode(JSON.stringify(data));
        } catch {
          /* оставляем тело как есть */
        }
      }
      const out: Record<string, string> = {};
      res.headers.forEach((v, k) => {
        if (k === 'content-encoding' || k === 'content-length' || k === 'transfer-encoding' || k === 'connection') return;
        out[k] = v;
      });
      send({ t: 'res', id: rec.id, status: res.status, statusText: res.statusText, headers: out, bodySize: buf.length });
      if (buf.length) sendBody(rec.id, buf);
    } catch (e) {
      send({ t: 'err', id: rec.id, message: 'Компьютер не смог выполнить запрос: ' + String((e as Error)?.message || e) });
    }
  };

  conn.on('data', (raw: unknown) => {
    let msg: any;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    switch (msg.t) {
      case 'req': {
        const rec: ReqHead = {
          id: Number(msg.id),
          method: String(msg.method || 'GET').toUpperCase(),
          path: String(msg.path || '/'),
          headers: msg.headers && typeof msg.headers === 'object' ? msg.headers : {},
          bodySize: Number(msg.bodySize) || 0,
          chunks: [],
          got: 0
        };
        if (rec.bodySize <= 0) void startReq(rec, null);
        else awaitBody.push(rec);
        break;
      }
      case 'reqb': {
        const rec = awaitBody[0];
        if (!rec) break;
        const part = b64dec(String(msg.d || ''));
        rec.chunks.push(part);
        rec.got += part.length;
        if (rec.got >= rec.bodySize) {
          awaitBody.shift();
          void startReq(rec, concat(rec.chunks, rec.got));
        }
        break;
      }
      case 'wso': {
        const id = Number(msg.id);
        const path = String(msg.path || '/');
        const url = localBase().replace(/^http/, 'ws') + path;
        let opened = false;
        try {
          const ws = new WebSocket(url);
          sockets.set(id, ws);
          ws.onopen = () => {
            opened = true;
            send({ t: 'wsr', id, ok: true });
          };
          ws.onmessage = (ev) => send({ t: 'wsm', id, d: String(ev.data) });
          ws.onclose = () => {
            sockets.delete(id);
            send({ t: 'wsc', id });
          };
          ws.onerror = () => {
            if (!opened) send({ t: 'wsr', id, ok: false });
          };
        } catch {
          send({ t: 'wsr', id, ok: false });
        }
        break;
      }
      case 'wsm': {
        const ws = sockets.get(Number(msg.id));
        try {
          ws?.send(String(msg.d ?? ''));
        } catch {
          /* сокет закрыт */
        }
        break;
      }
      case 'wsc': {
        const id = Number(msg.id);
        const ws = sockets.get(id);
        sockets.delete(id);
        try {
          ws?.close();
        } catch {
          /* ... */
        }
        break;
      }
      default:
        break;
    }
  });

  conn.on('close', () => {
    for (const ws of sockets.values()) {
      try {
        ws.close();
      } catch {
        /* ... */
      }
    }
    sockets.clear();
    awaitBody.length = 0;
  });
}

function destroyPeer(id: string): void {
  const rec = peers.get(id);
  if (!rec) return;
  peers.delete(id);
  try {
    rec.peer?.destroy();
  } catch {
    /* ... */
  }
}

export async function ensureHostPeer(id: string): Promise<void> {
  if (peers.has(id)) return;
  if ((backoff.get(id) ?? 0) > Date.now()) return;
  const Peer = await ctor();
  if (peers.has(id)) return;
  let peer: any;
  try {
    peer = new Peer(id, peerOptions());
  } catch (e) {
    lastError = String((e as Error)?.message || e);
    return;
  }
  const rec: PeerRec = { id, peer, ready: false };
  peers.set(id, rec);
  peer.on('open', () => {
    rec.ready = true;
    if (id === peerHostId() || id === pairNow) lastError = '';
  });
  peer.on('connection', (conn: any) => serveConn(conn));
  peer.on('disconnected', () => {
    rec.ready = false;
    if (!peer.destroyed) {
      try {
        peer.reconnect();
      } catch {
        /* ... */
      }
    }
  });
  peer.on('close', () => {
    rec.ready = false;
    if (peers.get(id) === rec) peers.delete(id);
  });
  peer.on('error', (e: any) => {
    const type = String(e?.type || '');
    lastError = String(e?.message || type || e);
    if (type === 'unavailable-id') {
      // Идентификатор уже занят (например, приложение открыто в другом окне).
      // Не воюем за него: уступаем и пробуем позже.
      if (peers.get(id) === rec) peers.delete(id);
      backoff.set(id, Date.now() + 20000);
      try {
        peer.destroy();
      } catch {
        /* ... */
      }
    }
  });
}

export async function ensureStableHostPeer(): Promise<void> {
  await ensureHostPeer(peerHostId());
}

/** Включить/сменить временный пир для одноразового кода (или выключить — null). */
export function setHostPairCode(code: string | null): void {
  const next = code ? pairPeerId(code) : '';
  if (next === pairNow) return;
  const prev = pairNow;
  pairNow = next;
  if (prev) destroyPeer(prev);
  if (next) {
    void ensureStableHostPeer();
    void ensureHostPeer(next);
  }
}

/** Состояние P2P-хоста для интерфейса. */
export function hostP2PStatus(): { stable: boolean; pair: boolean; error: string } {
  return {
    stable: !!peers.get(peerHostId())?.ready,
    pair: !!pairNow && !!peers.get(pairNow)?.ready,
    error: lastError
  };
}

/**
 * Держим P2P-пир компьютера, пока включён доступ с телефона.
 * Запускается один раз при старте приложения на ПК.
 */
export function startP2PHostWatch(): void {
  if (typeof window === 'undefined' || (window as unknown as { __p2pHostWatch?: boolean }).__p2pHostWatch) return;
  (window as unknown as { __p2pHostWatch?: boolean }).__p2pHostWatch = true;
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const st = await fetchHostState();
      if (st?.remoteAccess) {
        await ensureStableHostPeer();
      } else {
        if (pairNow) setHostPairCode(null);
        const own = peerHostId();
        if (peers.has(own)) destroyPeer(own);
      }
    } catch {
      /* это не личный сервер на ПК */
    } finally {
      busy = false;
    }
  };
  void tick();
  window.setInterval(() => {
    void tick();
  }, 5000);
}
