/**
 * Режим «личного сервера» Project Tor на компьютере (sidecar десктоп-приложения).
 *
 * — Телефон подключается по одноразовому коду (QR) и получает токен владельца.
 * — Пока доступ выключен, запросы с других устройств (не с localhost) не проходят.
 * — За туннелем Cloudflare настоящий адрес клиента лежит в заголовке от localhost.
 * — Проекты владельца синхронизируются между компьютером и телефоном; удаления
 *   запоминаются надгробиями, чтобы не «воскресать» при следующей синхронизации.
 */
import { randomBytes } from 'node:crypto';
import { hashPassword, signToken, verifyToken } from './auth.js';
import { mapServerPort, unmapServerPort } from './upnp.js';

export const HOST_EMAIL = 'host@panel.local';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PAIR_TTL = 10 * 60 * 1000;
const MAX_FAILS = 12;
const FAIL_WINDOW = 10 * 60 * 1000;
const TOKEN_TTL = 365 * 24 * 60 * 60 * 1000;

let hostId: string | null = null;
let remoteAccess = false;
let pair: { code: string; expiresAt: number } | null = null;
/** Прямой интернет-доступ к серверу на ПК: состояние проброса порта через UPnP. */
let internet: { state: 'off' | 'checking' | 'on' | 'error'; url?: string; externalIp?: string; mapped?: boolean; error?: string } = {
  state: 'off'
};
let internetGen = 0;
const fails = new Map<string, { n: number; since: number }>();

export function isHostMode(): boolean {
  return process.env.PANEL_HOST_MODE === '1';
}

export function isLoopbackIp(ip: string): boolean {
  return (
    ip === '127.0.0.1' ||
    ip === '::1' ||
    ip === '::ffff:127.0.0.1' ||
    ip.startsWith('127.') ||
    ip === 'localhost'
  );
}

/**
 * Настоящий адрес клиента. Если запрос пришёл с localhost, но с заголовком
 * cf-connecting-ip / x-forwarded-for — это туннель на этом же компьютере, и
 * клиент на самом деле внешний. Заголовкам от чужих адресов не верим.
 */
export function clientIp(req: { ip?: string; headers: Record<string, unknown> }): string {
  const sock = String(req.ip ?? '');
  if (!isLoopbackIp(sock)) return sock;
  const cf = String(req.headers['cf-connecting-ip'] ?? '').trim();
  const xff = String(req.headers['x-forwarded-for'] ?? '')
    .split(',')[0]
    ?.trim() ?? '';
  const fwd = cf || xff;
  return fwd || sock;
}

export function isHostUser(id: string | null | undefined): boolean {
  return !!id && !!hostId && id === hostId;
}

export function isRemoteAccessOn(): boolean {
  return remoteAccess;
}

function serverPort(): number {
  return Number(process.env.PORT ?? 8787) || 8787;
}

/** Включить прямой доступ из интернета: проброс порта на роутере через UPnP. */
async function startInternetAccess(): Promise<void> {
  const gen = ++internetGen;
  const port = serverPort();
  internet = { state: 'checking' };
  try {
    const res = await mapServerPort(port);
    if (gen !== internetGen) return;
    if (res.ok && res.externalIp) {
      internet = {
        state: 'on',
        url: 'http://' + res.externalIp + ':' + port,
        externalIp: res.externalIp,
        mapped: res.mapped !== false
      };
    } else {
      internet = { state: 'error', error: res.error || 'Не удалось открыть доступ из интернета', externalIp: res.externalIp };
    }
  } catch (e) {
    if (gen !== internetGen) return;
    internet = { state: 'error', error: String((e as Error)?.message || e) };
  }
}

function stopInternetAccess(): void {
  internetGen++;
  const port = serverPort();
  internet = { state: 'off' };
  void unmapServerPort(port).catch(() => undefined);
}

/** Запрос с другого устройства при выключенном доступе не пускаем дальше. */
export async function hostGate(req: any, reply: any): Promise<void> {
  if (!isHostMode()) return;
  const ip = clientIp(req);
  if (isLoopbackIp(ip)) return;
  if (!remoteAccess) {
    reply.code(403).send({ error: 'remote_off', message: 'Доступ с других устройств выключен на компьютере' });
  }
}

/**
 * Запрос со страницы, открытой на этом же компьютере (приложение или сервер), а не
 * с чужого сайта в браузере: иначе любой сайт мог бы забрать токен владельца с localhost.
 */
export function isLocalOrigin(req: any): boolean {
  const raw = String(req.headers.origin ?? '').trim();
  if (!raw) return true; // curl, само приложение или запрос без браузера
  try {
    const h = new URL(raw).hostname.toLowerCase();
    return h === 'localhost' || h === '127.0.0.1' || h === 'tauri.localhost' || h === '::1' || h === '[::1]';
  } catch {
    return false;
  }
}

/** Просим только с этого компьютера (loopback). */
function loopbackOnly(req: any, reply: any): boolean {
  if (!isHostMode()) {
    reply.code(404).send({ error: 'not found' });
    return false;
  }
  if (!isLoopbackIp(clientIp(req)) || !isLocalOrigin(req)) {
    reply.code(403).send({ error: 'forbidden', message: 'Только с этого компьютера' });
    return false;
  }
  return true;
}

/** Владелец компьютера: токен владельца или запрос с localhost. */
function hostAuth(req: any, reply: any): boolean {
  if (isLoopbackIp(clientIp(req)) && isLocalOrigin(req)) return true;
  const header = String(req.headers.authorization ?? '');
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const payload = token ? verifyToken(token) : null;
  if (payload && hostId && payload.uid === hostId) return true;
  reply.code(401).send({ error: 'unauthorized' });
  return false;
}

function makeHostToken(): string {
  return signToken({ uid: hostId as string, exp: Date.now() + TOKEN_TTL });
}

function newPairCode(): string {
  const bytes = randomBytes(8);
  let s = '';
  for (let i = 0; i < 8; i++) s += ALPHABET[bytes[i] % ALPHABET.length];
  return s.slice(0, 4) + '-' + s.slice(4);
}

function normalizeCode(raw: unknown): string {
  const s = String(raw ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  return s.length === 8 ? s.slice(0, 4) + '-' + s.slice(4) : s;
}

/** Запомнить удаление проекта (надгробие), чтобы оно дошло до других устройств. */
export function recordTombstone(db: any, userId: string, id: string, at = Date.now()): void {
  try {
    db.prepare(
      'INSERT INTO project_deletes (id, user_id, deleted_at) VALUES (?,?,?) ON CONFLICT(id, user_id) DO UPDATE SET deleted_at = excluded.deleted_at'
    ).run(id, userId, at);
  } catch {
    /* таблицы ещё нет — не критично */
  }
}

export function clearTombstone(db: any, userId: string, id: string): void {
  try {
    db.prepare('DELETE FROM project_deletes WHERE id = ? AND user_id = ?').run(id, userId);
  } catch {
    /* таблицы ещё нет */
  }
}

export function registerHost(app: any, db: any): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS project_deletes (
      id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      deleted_at INTEGER NOT NULL,
      PRIMARY KEY (id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_project_deletes_user ON project_deletes(user_id, deleted_at);
  `);
  if (!isHostMode()) return;

  // Аккаунт владельца компьютера: в него попадают проекты с ПК и телефон после подключения.
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(HOST_EMAIL) as { id?: string } | undefined;
  if (existing?.id) {
    hostId = existing.id;
  } else {
    const id = 'u_host';
    const { salt, hash } = hashPassword(randomBytes(24).toString('hex') + Date.now());
    db.prepare('INSERT INTO users (id, email, salt, hash, created_at) VALUES (?,?,?,?,?)').run(
      id,
      HOST_EMAIL,
      salt,
      hash,
      Date.now()
    );
    hostId = id;
  }

  // ── Только с этого компьютера ─────────────────────────────────────────
  app.get('/api/host/state', async (req: any, reply: any) => {
    if (!loopbackOnly(req, reply)) return;
    return { hostMode: true, remoteAccess, internet, port: serverPort() };
  });

  app.post('/api/host/access', async (req: any, reply: any) => {
    if (!loopbackOnly(req, reply)) return;
    const on = !!req.body?.enabled;
    remoteAccess = on;
    if (!remoteAccess) {
      pair = null;
      stopInternetAccess();
    } else {
      // По умолчанию доступ из интернета: сразу пробрасываем порт сервера на роутере.
      void startInternetAccess();
    }
    return { enabled: remoteAccess };
  });

  // Повторить проброс порта (если роутер включился позже или UPnP затормозил).
  app.post('/api/host/internet', async (req: any, reply: any) => {
    if (!loopbackOnly(req, reply)) return;
    if (!remoteAccess) remoteAccess = true;
    void startInternetAccess();
    return { state: internet.state };
  });

  app.post('/api/host/session', async (req: any, reply: any) => {
    if (!loopbackOnly(req, reply)) return;
    return { token: makeHostToken(), user: { id: hostId, email: HOST_EMAIL } };
  });

  app.post('/api/host/pair', async (req: any, reply: any) => {
    if (!loopbackOnly(req, reply)) return;
    pair = { code: newPairCode(), expiresAt: Date.now() + PAIR_TTL };
    return { code: pair.code, expiresAt: pair.expiresAt };
  });

  // ── Подключение телефона по коду (одноразовый, с защитой от перебора) ──
  app.post('/api/host/claim', async (req: any, reply: any) => {
    if (!isHostMode()) return reply.code(404).send({ error: 'not found' });
    const ip = clientIp(req);
    const now = Date.now();
    const rec = fails.get(ip);
    if (rec && now - rec.since < FAIL_WINDOW && rec.n >= MAX_FAILS) {
      return reply
        .code(429)
        .send({ error: 'Слишком много попыток — подожди пару минут или создай новый код на компьютере' });
    }
    const code = normalizeCode(req.body?.code);
    if (!pair || now > pair.expiresAt || !code || code !== pair.code) {
      const cur = rec && now - rec.since < FAIL_WINDOW ? rec : { n: 0, since: now };
      cur.n += 1;
      fails.set(ip, cur);
      return reply
        .code(400)
        .send({ error: 'Код не подошёл или уже устарел. На компьютере нажми «Новый код» и отсканируй QR заново.' });
    }
    pair = null;
    fails.delete(ip);
    return { token: makeHostToken(), user: { id: hostId, email: HOST_EMAIL } };
  });

  // ── Синхронизация проектов компьютера ↔ телефона ──────────────────────
  app.post('/api/host/projects/:id', async (req: any, reply: any) => {
    if (!hostAuth(req, reply)) return;
    const id = String(req.params.id ?? '').slice(0, 80);
    const body = req.body ?? {};
    const doc = body.doc;
    if (!id || !doc || typeof doc !== 'object') return reply.code(400).send({ error: 'doc is required' });
    const title = String(body.title ?? '').trim().slice(0, 120) || 'Новый дизайн';
    const now = Date.now();
    const docText = JSON.stringify(doc);
    const row = db.prepare('SELECT id, rev FROM projects WHERE id = ? AND user_id = ?').get(id, hostId) as
      | { id: string; rev: number }
      | undefined;
    db.prepare('DELETE FROM project_deletes WHERE id = ? AND user_id = ?').run(id, hostId);
    if (row) {
      const rev = row.rev + 1;
      db.prepare('UPDATE projects SET title = ?, doc = ?, rev = ?, updated_at = ? WHERE id = ?').run(
        title,
        docText,
        rev,
        now,
        id
      );
      db.prepare('INSERT INTO project_history (project_id, rev, doc, created_at) VALUES (?,?,?,?)').run(
        id,
        rev,
        docText,
        now
      );
      db.prepare('DELETE FROM project_history WHERE project_id = ? AND rev < ?').run(id, rev - 30);
      return { project: { id, title, rev, updated_at: now } };
    }
    db.prepare(
      'INSERT INTO projects (id, user_id, title, doc, rev, created_at, updated_at) VALUES (?,?,?,?,?,?,?)'
    ).run(id, hostId, title, docText, 1, now, now);
    db.prepare('INSERT INTO project_history (project_id, rev, doc, created_at) VALUES (?,?,?,?)').run(
      id,
      1,
      docText,
      now
    );
    return reply.code(201).send({ project: { id, title, rev: 1, updated_at: now } });
  });

  app.delete('/api/host/projects/:id', async (req: any, reply: any) => {
    if (!hostAuth(req, reply)) return;
    const id = String(req.params.id ?? '');
    const now = Date.now();
    db.prepare('DELETE FROM projects WHERE id = ? AND user_id = ?').run(id, hostId);
    db.prepare('DELETE FROM project_history WHERE project_id = ?').run(id);
    recordTombstone(db, hostId as string, id, now);
    return { ok: true, deleted_at: now };
  });

  app.get('/api/host/deletes', async (req: any, reply: any) => {
    if (!hostAuth(req, reply)) return;
    const rows = db
      .prepare('SELECT id, deleted_at FROM project_deletes WHERE user_id = ? ORDER BY deleted_at DESC LIMIT 500')
      .all(hostId);
    return { deletes: rows };
  });
}
