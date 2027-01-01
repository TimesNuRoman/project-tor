/**
 * P2P-подключение телефона к компьютеру через WebRTC (PeerJS).
 *
 * Сигналинг идёт через бесплатный сервер PeerJS Cloud, а данные — напрямую
 * (DataChannel): без проброса портов, туннелей и Cloudflare.
 * Телефон открывает веб-версию с публичного сайта, соединяется с пиром
 * компьютера и гонит через канал HTTP-запросы и WebSocket-мост к серверу на ПК.
 */
import { getServerUrl, setServerUrl, setToken } from './api';

/** Виртуальный адрес сервера-компьютера: запросы к нему уходят в P2P-канал. */
export const P2P_BASE = 'https://p2p.panel.invalid';
/** Публичный сайт, откуда телефон открывает веб-версию (сайт на Cloudflare Pages, приложение в /app/). */
export const P2P_SITE = 'https://projecttor.sparkfly.org/app';
const P2P_WS = P2P_BASE.replace(/^https/, 'wss');

const KEY_CFG = 'panel.p2p.v1';
const KEY_HOST = 'panel.p2p.hostId';
const HOST_PREFIX = 'torhost-';
const PAIR_PREFIX = 'torpair-';
/** Размер куска тела в base64: сообщение ~12 КБ — заведомо меньше лимита DataChannel. */
const CHUNK = 9000;
const REQ_TIMEOUT = 300000;

export function peerOptions(): any {
  return {
    debug: 0,
    config: {
      iceServers: [
        { urls: 'stun:stun.cloudflare.com:3478' },
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:global.stun.twilio.com:3478' },
        // TURN-ретранслятор PeerJS Cloud: нужен, если оба устройства за NAT,
        // который не пропускает прямое WebRTC-соединение.
        {
          urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'],
          username: 'peerjs',
          credential: 'peerjsp'
        }
      ],
      sdpSemantics: 'unified-plan'
    }
  };
}

export function b64enc(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

export function b64dec(str: string): Uint8Array {
  const bin = atob(str);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function randomHex(n: number): string {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  let s = '';
  for (const b of a) s += b.toString(16).padStart(2, '0');
  return s;
}

/** Постоянный P2P-идентификатор компьютера (хранится на ПК). */
export function peerHostId(): string {
  try {
    const v = localStorage.getItem(KEY_HOST);
    if (v && /^torhost-[a-z0-9]{16,32}$/.test(v)) return v;
  } catch {
    /* нет localStorage */
  }
  const id = HOST_PREFIX + randomHex(12);
  try {
    localStorage.setItem(KEY_HOST, id);
  } catch {
    /* не записалось — будет новый на следующем запуске */
  }
  return id;
}

/** Временный идентификатор пира для одноразового кода (ввод кода вручную). */
export function pairPeerId(code: string): string {
  return PAIR_PREFIX + code.toUpperCase().replace(/[^A-Z0-9]/g, '').toLowerCase();
}

export interface P2PCfg {
  hostId: string;
  token: string;
}

export function getP2PCfg(): P2PCfg | null {
  try {
    const raw = localStorage.getItem(KEY_CFG);
    if (!raw) return null;
    const o = JSON.parse(raw) as Partial<P2PCfg>;
    if (!o?.hostId || !/^tor(host|pair)-/.test(o.hostId)) return null;
    return { hostId: o.hostId, token: String(o.token || '') };
  } catch {
    return null;
  }
}

export function saveP2PCfg(cfg: P2PCfg): void {
  try {
    localStorage.setItem(KEY_CFG, JSON.stringify(cfg));
  } catch {
    /* нет localStorage */
  }
}

export function clearP2PCfg(): void {
  try {
    localStorage.removeItem(KEY_CFG);
  } catch {
    /* нет localStorage */
  }
}

/** Приложение сейчас работает как P2P-клиент (телефон, подключённый к ПК). */
export function isP2PServer(): boolean {
  try {
    return getServerUrl().replace(/\/+$/, '') === P2P_BASE;
  } catch {
    return false;
  }
}

/** Страница открыта с публичного сайта (не с сервера компьютера). */
export function isPublicSite(): boolean {
  try {
    return /(^|\.)(mcode\.io|mcode\.cn|sparkfly\.org)$/i.test(location.hostname);
  } catch {
    return false;
  }
}

/** Ссылка для телефона: публичный сайт + P2P-идентификатор компьютера и код. */
export function p2pLink(hostId: string, code: string): string {
  return P2P_SITE + '/#/join?p=' + encodeURIComponent(hostId) + '&c=' + encodeURIComponent(code);
}

type ResPayload = { status: number; statusText: string; headers: Record<string, string>; body: Uint8Array };
interface PendingReq {
  resolve: (v: ResPayload) => void;
  reject: (e: Error) => void;
}
interface Incoming {
  head: { status: number; statusText: string; headers: Record<string, string>; bodySize: number };
  chunks: Uint8Array[];
  got: number;
}

/** Логический WebSocket поверх P2P-канала (для моста /bridge?role=app). */
class P2PWs {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSING = 2;
  readonly CLOSED = 3;
  readonly url: string;
  readyState = 0;
  onopen: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: unknown) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  private closed = false;

  constructor(private client: P2PClient, readonly id: number, path: string) {
    this.url = P2P_WS + path;
  }

  send(data: string): void {
    if (this.readyState !== 1) return;
    this.client.sendWs(this.id, String(data));
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.client.closeWs(this.id);
    this.finish();
  }

  _open(): void {
    if (this.readyState !== 0) return;
    this.readyState = 1;
    try {
      this.onopen?.({});
    } catch {
      /* обработчик упал */
    }
  }

  _message(d: string): void {
    if (this.readyState !== 1) return;
    try {
      this.onmessage?.({ data: d });
    } catch {
      /* обработчик упал */
    }
  }

  _fail(): void {
    if (this.readyState === 3) return;
    this.closed = true;
    try {
      this.onerror?.({});
    } catch {
      /* обработчик упал */
    }
    this.finish();
  }

  _close(): void {
    if (this.readyState === 3) return;
    this.finish();
  }

  private finish(): void {
    this.readyState = 3;
    try {
      this.onclose?.({ code: 1000 });
    } catch {
      /* обработчик упал */
    }
  }
}

/** Клиент P2P-канала: держит DataConnection и превращает сообщения в запросы. */
export class P2PClient {
  private peer: any = null;
  private conn: any = null;
  private connecting: Promise<void> | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingReq>();
  private incoming = new Map<number, Incoming>();
  private sockets = new Map<number, P2PWs>();
  private destroyed = false;

  constructor(private target: string) {}

  async ensure(): Promise<void> {
    if (this.conn?.open) return;
    if (!this.connecting) {
      this.connecting = this.openWithRetry();
      const clear = () => {
        this.connecting = null;
      };
      this.connecting.then(clear, clear);
    }
    await this.connecting;
  }

  /** Соединение с повторами: пир ПК мог ещё не успеть зарегистрироваться на сигнальном сервере. */
  private async openWithRetry(): Promise<void> {
    const started = Date.now();
    let lastErr: Error | null = null;
    for (let attempt = 0; attempt < 30; attempt++) {
      try {
        await this.open();
        return;
      } catch (e) {
        lastErr = e as Error;
        const retry = !!(e as Error & { retry?: boolean }).retry;
        // Держим окно ретраев коротким (~10 с): если P2P не поднялся,
        // подключение быстро уходит на запасной прямой адрес компьютера.
        if (!retry || Date.now() - started > 10000 || this.destroyed) break;
        await new Promise((r) => setTimeout(r, 450 + attempt * 120));
      }
    }
    throw lastErr || new Error('Не удалось соединиться с компьютером');
  }

  private failOpen(message: string, retry: boolean): Error {
    const err = new Error(message) as Error & { retry?: boolean };
    err.retry = retry;
    return err;
  }

  private async ensurePeer(): Promise<void> {
    const prev = this.peer;
    if (prev && !prev.destroyed) {
      if (!prev.disconnected) return;
      try {
        prev.reconnect();
        return;
      } catch {
        /* пересоздадим */
      }
      try {
        prev.destroy();
      } catch {
        /* ... */
      }
    }
    this.peer = null;
    const Peer = (await import('peerjs')).default;
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const peer = new Peer(peerOptions());
      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          peer.destroy();
        } catch {
          /* ... */
        }
        reject(this.failOpen('Сервер сигналов PeerJS не отвечает — проверь интернет', true));
      }, 6000);
      peer.on('open', () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        this.peer = peer;
        resolve();
      });
      peer.on('error', (e: any) => {
        if (settled) return;
        const type = String(e?.type || '');
        if (type === 'browser-incompatible') {
          settled = true;
          window.clearTimeout(timer);
          this.peer = null;
          reject(new Error('Этот браузер не поддерживает WebRTC'));
          return;
        }
        if (type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed' || type === 'disconnected') {
          settled = true;
          window.clearTimeout(timer);
          this.peer = null;
          try {
            peer.destroy();
          } catch {
            /* ... */
          }
          // Сбой сигнального сервера часто кратковременный — пробуем ещё раз.
          reject(this.failOpen('Нет связи с сервером сигналов PeerJS — проверь интернет', true));
        }
      });
      peer.on('disconnected', () => {
        if (this.destroyed) return;
        if (peer && !peer.destroyed) {
          try {
            peer.reconnect();
          } catch {
            /* пересоздадим при следующем запросе */
          }
        }
      });
    });
  }

  private async open(): Promise<void> {
    if (this.destroyed) throw new Error('P2P-клиент остановлен');
    if (!this.target) throw new Error('Не указан компьютер для подключения');
    await this.ensurePeer();
    const peer = this.peer;
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        fail(new Error('Компьютер не отвечает — проверь, что Project Tor запущен на ПК и доступ с телефона включён'));
      }, 20000);
      const onPeerError = (e: any) => {
        if (settled) return;
        if (e?.type === 'peer-unavailable' && String(e?.message || '').includes(this.target)) {
          fail(this.failOpen('Компьютер не на связи. Открой Project Tor на ПК и включи доступ с телефона.', true));
        }
      };
      const cleanup = () => {
        window.clearTimeout(timer);
        try {
          peer.off('error', onPeerError);
        } catch {
          /* ... */
        }
      };
      const fail = (err: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      };
      peer.on('error', onPeerError);
      let conn: any;
      try {
        conn = peer.connect(this.target, { reliable: true });
      } catch (e) {
        fail(new Error(String((e as Error)?.message || 'Не удалось начать соединение')));
        return;
      }
      conn.on('open', () => {
        if (settled) {
          try {
            conn.close();
          } catch {
            /* ... */
          }
          return;
        }
        settled = true;
        cleanup();
        this.conn = conn;
        this.attach(conn);
        resolve();
      });
      conn.on('error', (e: any) => fail(this.failOpen(String(e?.message || 'Ошибка соединения с компьютером'), true)));
    });
  }

  private attach(conn: any): void {
    conn.on('data', (raw: unknown) => {
      let msg: any;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      this.onMsg(msg);
    });
    conn.on('close', () => {
      if (this.conn !== conn) return;
      this.conn = null;
      this.failAll(new Error('Связь с компьютером прервалась'));
    });
  }

  private failAll(err: Error): void {
    for (const p of this.pending.values()) p.reject(err);
    this.pending.clear();
    this.incoming.clear();
    for (const s of this.sockets.values()) s._close();
    this.sockets.clear();
  }

  private finishRes(id: number, rec: Incoming): void {
    this.incoming.delete(id);
    const p = this.pending.get(id);
    if (!p) return;
    this.pending.delete(id);
    let body: Uint8Array;
    if (rec.chunks.length === 1) body = rec.chunks[0];
    else {
      body = new Uint8Array(rec.got);
      let off = 0;
      for (const c of rec.chunks) {
        body.set(c, off);
        off += c.length;
      }
    }
    p.resolve({ status: rec.head.status, statusText: rec.head.statusText, headers: rec.head.headers, body });
  }

  private onMsg(msg: any): void {
    const id = Number(msg.id);
    switch (msg.t) {
      case 'res': {
        const head = {
          status: Number(msg.status) || 200,
          statusText: String(msg.statusText || ''),
          headers: (msg.headers && typeof msg.headers === 'object' ? msg.headers : {}) as Record<string, string>,
          bodySize: Number(msg.bodySize) || 0
        };
        if (head.bodySize <= 0) {
          this.finishRes(id, { head, chunks: [], got: 0 });
          break;
        }
        this.incoming.set(id, { head, chunks: [], got: 0 });
        break;
      }
      case 'resb': {
        const rec = this.incoming.get(id);
        if (!rec) break;
        const part = b64dec(String(msg.d || ''));
        rec.chunks.push(part);
        rec.got += part.length;
        if (rec.got >= rec.head.bodySize) this.finishRes(id, rec);
        break;
      }
      case 'err': {
        const p = this.pending.get(id);
        if (!p) break;
        this.pending.delete(id);
        p.reject(new Error(String(msg.message || 'Ошибка запроса к компьютеру')));
        break;
      }
      case 'wsr': {
        const s = this.sockets.get(id);
        if (!s) break;
        if (msg.ok) s._open();
        else s._fail();
        break;
      }
      case 'wsm': {
        const s = this.sockets.get(id);
        if (s) s._message(String(msg.d ?? ''));
        break;
      }
      case 'wsc': {
        const s = this.sockets.get(id);
        if (s) {
          this.sockets.delete(id);
          s._close();
        }
        break;
      }
      default:
        break;
    }
  }

  async request(
    method: string,
    path: string,
    headers: Record<string, string> = {},
    body: Uint8Array | null = null
  ): Promise<ResPayload> {
    await this.ensure();
    const conn = this.conn;
    if (!conn?.open) throw new Error('Нет P2P-соединения с компьютером');
    const id = this.nextId++;
    const head = JSON.stringify({ t: 'req', id, method, path, headers, bodySize: body ? body.length : 0 });
    return new Promise<ResPayload>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        if (this.pending.delete(id)) reject(new Error('Компьютер не ответил вовремя'));
      }, REQ_TIMEOUT);
      this.pending.set(id, {
        resolve: (v) => {
          window.clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          window.clearTimeout(timer);
          reject(e);
        }
      });
      try {
        conn.send(head);
        if (body && body.length) {
          for (let off = 0; off < body.length; off += CHUNK) {
            conn.send(JSON.stringify({ t: 'reqb', id, d: b64enc(body.subarray(off, off + CHUNK)) }));
          }
        }
      } catch {
        this.pending.delete(id);
        window.clearTimeout(timer);
        reject(new Error('Не удалось отправить запрос компьютеру'));
      }
    });
  }

  openWs(url: string): P2PWs {
    const path = url.startsWith(P2P_WS) ? url.slice(P2P_WS.length) || '/' : url;
    const id = this.nextId++;
    const sock = new P2PWs(this, id, path);
    this.sockets.set(id, sock);
    void this.ensure()
      .then(() => {
        if (!this.sockets.has(id)) return;
        this.conn?.send(JSON.stringify({ t: 'wso', id, path }));
      })
      .catch(() => {
        this.sockets.delete(id);
        sock._fail();
      });
    return sock;
  }

  sendWs(id: number, data: string): void {
    if (!this.conn?.open) return;
    try {
      this.conn.send(JSON.stringify({ t: 'wsm', id, d: data }));
    } catch {
      /* канал закрыт */
    }
  }

  closeWs(id: number): void {
    this.sockets.delete(id);
    if (!this.conn?.open) return;
    try {
      this.conn.send(JSON.stringify({ t: 'wsc', id }));
    } catch {
      /* канал закрыт */
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.failAll(new Error('Подключение закрыто'));
    try {
      this.conn?.close();
    } catch {
      /* ... */
    }
    try {
      this.peer?.destroy();
    } catch {
      /* ... */
    }
    this.conn = null;
    this.peer = null;
  }
}

let appClient: P2PClient | null = null;

export function getP2PClient(): P2PClient | null {
  return appClient;
}

async function p2pFetch(path: string, req: Request | null, init?: RequestInit): Promise<Response> {
  const method = String(init?.method || req?.method || 'GET').toUpperCase();
  const headers: Record<string, string> = {};
  if (req) req.headers.forEach((v, k) => (headers[k] = v));
  if (init?.headers) new Headers(init.headers as HeadersInit).forEach((v, k) => (headers[k] = v));
  let bytes: Uint8Array | null = null;
  const body = init?.body;
  if (body != null) {
    if (typeof body === 'string') bytes = new TextEncoder().encode(body);
    else if (body instanceof URLSearchParams) bytes = new TextEncoder().encode(body.toString());
    else if (body instanceof ArrayBuffer) bytes = new Uint8Array(body);
    else if (ArrayBuffer.isView(body)) bytes = new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
    else if (typeof Blob !== 'undefined' && body instanceof Blob) bytes = new Uint8Array(await body.arrayBuffer());
    else bytes = new TextEncoder().encode(String(body));
  } else if (req && method !== 'GET' && method !== 'HEAD') {
    try {
      const ab = await req.clone().arrayBuffer();
      if (ab.byteLength) bytes = new Uint8Array(ab);
    } catch {
      /* тело запроса недоступно */
    }
  }
  const client = appClient;
  if (!client) throw new Error('P2P-подключение не настроено');
  const res = await client.request(method, path.startsWith('/') ? path : '/' + path, headers, bytes);
  const outHeaders = new Headers(res.headers);
  const status = res.status >= 200 && res.status <= 599 ? res.status : 502;
  if (status === 204 || status === 304 || res.body.length === 0) {
    return new Response(null, { status, statusText: res.statusText, headers: outHeaders });
  }
  return new Response(res.body as unknown as BodyInit, { status, statusText: res.statusText, headers: outHeaders });
}

function installP2PWebSocket(): void {
  const Native = window.WebSocket;
  if (!Native || (Native as unknown as { __p2pPatched?: boolean }).__p2pPatched) return;
  function Wrapped(this: unknown, url: string | URL, protocols?: string | string[]) {
    const u = String(url);
    if (appClient && u.startsWith(P2P_WS)) return appClient.openWs(u);
    return protocols === undefined ? new Native(url as string) : new Native(url as string, protocols);
  }
  Wrapped.prototype = Native.prototype;
  Object.assign(Wrapped, {
    CONNECTING: Native.CONNECTING,
    OPEN: Native.OPEN,
    CLOSING: Native.CLOSING,
    CLOSED: Native.CLOSED,
    __p2pPatched: true
  });
  window.WebSocket = Wrapped as unknown as typeof WebSocket;
}

/** Включить P2P-транспорт в приложении на телефоне (подменяет fetch и WebSocket). */
export function installP2PTransport(): void {
  if (typeof window === 'undefined' || (window as unknown as { __p2pTransport?: boolean }).__p2pTransport) return;
  if (!isP2PServer()) return;
  const cfg = getP2PCfg();
  if (!cfg?.hostId) return;
  (window as unknown as { __p2pTransport?: boolean }).__p2pTransport = true;
  appClient = new P2PClient(cfg.hostId);
  void appClient.ensure().catch(() => undefined);
  const nativeFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : String((input as Request | null)?.url ?? '');
    if (!url.startsWith(P2P_BASE)) return nativeFetch(input as RequestInfo, init);
    const path = url.slice(P2P_BASE.length) || '/';
    return p2pFetch(path, input instanceof Request ? input : null, init);
  };
  installP2PWebSocket();
}

/**
 * Подключиться с телефона к компьютеру и обменять одноразовый код на токен.
 * hostId — постоянный P2P-адрес компьютера (из ссылки/QR); если его нет,
 * ищем компьютер по временному пиру одноразового кода.
 */
export async function p2pJoin(
  hostId: string,
  code: string,
  onStage?: (stage: string) => void
): Promise<{ token: string; peerId: string }> {
  const c = code.trim();
  if (!c) throw new Error('Нужен код подключения с компьютера');
  const target = (hostId || pairPeerId(c)).trim();
  onStage?.('Ищем компьютер в сети P2P…');
  const client = new P2PClient(target);
  try {
    try {
      await client.ensure();
    } catch (e) {
      // Без постоянного адреса компьютера код и есть его временный P2P-идентификатор:
      // не нашли такой пир — значит, код неверный или устарел.
      if (!hostId) throw new Error('Код не подошёл или устарел — на компьютере нажми «Новый код» и отсканируй QR заново.');
      throw e;
    }
    onStage?.('Соединение установлено — проверяем код…');
    const body = new TextEncoder().encode(JSON.stringify({ code: c }));
    const res = await client.request('POST', '/api/host/claim', { 'content-type': 'application/json' }, body);
    let data: any = {};
    try {
      data = JSON.parse(new TextDecoder().decode(res.body) || '{}');
    } catch {
      data = {};
    }
    if (res.status >= 400 || !data.token) {
      throw new Error(String(data.message || data.error || 'Код не подошёл или устарел — создай новый код на компьютере'));
    }
    const peerId = String(data.peerId || hostId || '');
    if (!peerId) throw new Error('Компьютер не сообщил свой P2P-адрес — отсканируй QR заново');
    saveP2PCfg({ hostId: peerId, token: String(data.token) });
    setServerUrl(P2P_BASE);
    setToken(String(data.token));
    return { token: String(data.token), peerId };
  } finally {
    client.destroy();
  }
}
