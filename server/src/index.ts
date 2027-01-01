import Fastify from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import websocket from '@fastify/websocket';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { builtEnv } from './builtEnv.js';
import { Readable } from 'node:stream';
import { openDb } from './db.js';
import { registerForum } from './forum.js';
import { registerWorkspace, stopAllWorkspaceProcs } from './workspace.js';

function forumTagsOf(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((t) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 8);
  if (typeof raw === 'string') return raw.split(/[,;]/).map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 8);
  return [];
}
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { hashPassword, newId, signToken, verifyPassword, verifyToken } from './auth.js';
import {
  chatRequest,
  DEFAULT_CHAT_MODEL,
  defaultChatModel,
  describeMiniMaxError,
  extractDelta,
  extractError,
  extractOps,
  imageRequest,
  isPollinations,
  POLLINATIONS_MODELS,
  listModels,
  PERSONAS
} from './ai.js';
import { appForUser, callApp, registerClient, routeResult, unregisterClient } from './bridge.js';
import {
  currentServing,
  getJob,
  installModelJob,
  installRuntimeJob,
  searchHfModels,
  hfModelFiles,
  installHfModelJob,
  removeModel,
  resolveChatTarget,
  serveModel,
  status as localStatus,
  stopServing
} from './localModel.js';
import { getTtsJob, installLocalTtsJob, speakLocal, ttsStatus } from './tts.js';
import { getSttJob, installLocalSttJob, sttStatus, transcribeLocal } from './stt.js';
import { loadOrt, matteState, runMatte } from './matte.js';
import { fetchPageText, searchWeb } from './webSearch.js';
import { fetchUpdateManifest, getUpdateJob, startUpdateInstallJob, updateEnv } from './update.js';
import { bridgeChat, bridgeStatus, resetBridgeCache, SSE_HEADERS } from './bridges.js';
import {
  getAiKeys,
  getCfApiToken,
  getCfOAuthState,
  removeAiKey,
  saveCfOAuthTokens,
  setAiCloudflare,
  setAiCustom,
  setAiKey
} from './aiKeys.js';
import {
  BUILTIN_APPROACHES,
  CATEGORIES,
  contextReserve,
  estimateMessagesTokens,
  estimateToolsTokens,
  explainContextError,
  explainLocalEngineError,
  normalizeLocalMessages,
  filterApproaches,
  libraryFacets,
  libraryIndex,
  type RuntimeVariant
} from '@panel/core';
import { fetchInstaPost } from './insta.js';
import {
  clearTombstone,
  clientIp,
  hostGate,
  isHostMode,
  isHostUser,
  isLoopbackIp,
  recordTombstone,
  registerHost
} from './host.js';
import { registerComputer } from './computer.js';
import { registerGitHub } from './github.js';
import { registerHosting } from './hosting.js';
import { registerTelegram } from './telegram.js';
import { registerSandbox } from './sandbox.js';
import { registerPlanner } from './planner.js';
import { registerDrive } from './drive.js';
import { registerThreadsMeta } from './threadsMeta.js';
import { registerGoogle } from './google.js';
import { registerYandex } from './yandex.js';
import { registerVk } from './vk.js';
import { registerTiktok } from './tiktok.js';
import { registerIgMeta } from './igMeta.js';
import { registerIgMessages } from './igMessages.js';
import { registerIgComments } from './igComments.js';
import { registerIgInbox } from './igInbox.js';

const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? '0.0.0.0';
const TOKEN_TTL = 1000 * 60 * 60 * 24 * 30;

const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'info' } });

// Пустое тело с content-type: application/json — это пустой объект, а не ошибка:
// клиенты шлют POST без тела, и Fastify не должен отвечать 400.
app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
  const text = typeof body === 'string' ? body.trim() : '';
  if (!text) {
    done(null, {});
    return;
  }
  try {
    done(null, JSON.parse(text));
  } catch (err) {
    const e = err as Error & { statusCode?: number };
    e.statusCode = 400;
    done(e, undefined);
  }
});

// Двоичные тела (RGB для вырезания фона) принимаем как есть, без кодирования.
app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: 8 * 1024 * 1024 }, (_req, body, done) => {
  done(null, body);
});

const allowedOrigins = (process.env.PANEL_ALLOWED_ORIGINS ?? '*')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

await app.register(cors, {
  origin: allowedOrigins.includes('*') ? true : allowedOrigins,
  credentials: false,
  exposedHeaders: ['x-final-url']
});
await app.register(websocket);
const staticRoot = process.env.PANEL_STATIC_DIR ?? resolve(process.cwd(), '../apps/web/dist');
// Личный сервер на компьютере: пока доступ с телефона выключен, чужие адреса не пускаем.
if (isHostMode()) app.addHook('onRequest', hostGate);
if (existsSync(staticRoot)) await app.register(fastifyStatic, { root: staticRoot, prefix: '/' });

const db = openDb();

function authUser(req: { headers: Record<string, unknown> }): { id: string } | null {
  const header = String(req.headers.authorization ?? '');
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const payload = token ? verifyToken(token) : null;
  return payload ? { id: payload.uid } : null;
}

app.decorateRequest('user', null);

async function requireAuth(req: any, reply: any): Promise<void> {
  const user = authUser(req);
  if (!user) {
    reply.code(401).send({ error: 'unauthorized' });
    return;
  }
  req.user = user;
}

app.get('/api/health', async () => ({
  ok: true,
  ai: Boolean(process.env.MINIMAX_API_KEY),
  chatModel: defaultChatModel(),
  imageModel: process.env.MINIMAX_IMAGE_MODEL ?? 'image-01'
}));

app.post('/api/auth/register', async (req: any, reply: any) => {
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  const password = String(req.body?.password ?? '');
  if (!email.includes('@') || password.length < 6) {
    return reply.code(400).send({ error: 'email and password (min 6 chars) are required' });
  }
  const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (exists) return reply.code(409).send({ error: 'email already registered' });
  const { salt, hash } = hashPassword(password);
  const id = newId('u');
  db.prepare('INSERT INTO users (id, email, salt, hash, created_at) VALUES (?, ?, ?, ?, ?)').run(
    id,
    email,
    salt,
    hash,
    Date.now()
  );
  return { token: signToken({ uid: id, exp: Date.now() + TOKEN_TTL }), user: { id, email } };
});

app.post('/api/auth/guest', async (req: any) => {
  const id = newId('g');
  const email = 'guest-' + id.slice(2, 10) + '@panel.local';
  const { salt, hash } = hashPassword(randomBytes(24).toString('hex'));
  db.prepare('INSERT INTO users (id, email, salt, hash, created_at) VALUES (?, ?, ?, ?, ?)').run(
    id,
    email,
    salt,
    hash,
    Date.now()
  );
  return {
    token: signToken({ uid: id, exp: Date.now() + TOKEN_TTL }),
    user: { id, email: 'Гость' }
  };
});

app.post('/api/auth/login', async (req: any, reply: any) => {
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  const password = String(req.body?.password ?? '');
  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as any;
  if (!row || !verifyPassword(password, row.salt, row.hash)) {
    return reply.code(401).send({ error: 'invalid credentials' });
  }
  return { token: signToken({ uid: row.id, exp: Date.now() + TOKEN_TTL }), user: { id: row.id, email: row.email } };
});

app.get('/api/me', { preHandler: requireAuth }, async (req: any) => {
  const row = db.prepare('SELECT id, email, created_at FROM users WHERE id = ?').get(req.user.id) as any;
  return { user: row ?? null };
});

app.get('/api/projects', { preHandler: requireAuth }, async (req: any) => {
  const rows = db
    .prepare('SELECT id, title, rev, updated_at, created_at, category, tags, score FROM projects WHERE user_id = ? ORDER BY updated_at DESC')
    .all(req.user.id);
  return { projects: rows };
});

app.post('/api/projects', { preHandler: requireAuth }, async (req: any, reply: any) => {
  const title = String(req.body?.title ?? 'Новый дизайн').slice(0, 120);
  const id = newId('p');
  const now = Date.now();
  const empty = { version: 1, size: { w: 1200, h: 800 }, background: '#FFFFFF', nodes: [] };
  db.prepare('INSERT INTO projects (id, user_id, title, doc, rev, created_at, updated_at) VALUES (?,?,?,?,?,?,?)').run(
    id,
    req.user.id,
    title,
    JSON.stringify(empty),
    1,
    now,
    now
  );
  return reply.code(201).send({ project: { id, title, rev: 1, updated_at: now, created_at: now } });
});

app.get('/api/projects/:id', { preHandler: requireAuth }, async (req: any, reply: any) => {
  const row = db.prepare('SELECT * FROM projects WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id) as any;
  if (!row) return reply.code(404).send({ error: 'not found' });
  return {
    project: {
      id: row.id,
      title: row.title,
      rev: row.rev,
      updated_at: row.updated_at,
      category: row.category ?? '',
      tags: JSON.parse(row.tags ?? '[]'),
      score: row.score ?? 0,
      doc: JSON.parse(row.doc)
    }
  };
});

app.put('/api/projects/:id', { preHandler: requireAuth }, async (req: any, reply: any) => {
  const row = db.prepare('SELECT * FROM projects WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id) as any;
  if (!row) return reply.code(404).send({ error: 'not found' });
  const doc = req.body?.doc;
  const baseRev = Number(req.body?.baseRev ?? row.rev);
  if (baseRev !== row.rev) {
    return reply.code(409).send({
      error: 'conflict',
      serverRev: row.rev,
      doc: JSON.parse(row.doc)
    });
  }
  const nextRev = row.rev + 1;
  const now = Date.now();
  clearTombstone(db, req.user.id, row.id);
  db.prepare('UPDATE projects SET doc = ?, rev = ?, updated_at = ? WHERE id = ?').run(
    JSON.stringify(doc),
    nextRev,
    now,
    row.id
  );
  db.prepare('INSERT INTO project_history (project_id, rev, doc, created_at) VALUES (?,?,?,?)').run(
    row.id,
    nextRev,
    JSON.stringify(doc),
    now
  );
  db.prepare('DELETE FROM project_history WHERE project_id = ? AND rev < ?').run(row.id, nextRev - 30);
  return { rev: nextRev, updated_at: now };
});

// Метаданные от агента: категория, теги, оценка.
app.post('/api/projects/:id/meta', { preHandler: requireAuth }, async (req: any, reply: any) => {
  const row = db.prepare('SELECT id FROM projects WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id) as any;
  if (!row) return reply.code(404).send({ error: 'not found' });
  const body = req.body ?? {};
  const category = body.category === undefined ? undefined : String(body.category).slice(0, 60);
  const tags = body.tags === undefined ? undefined : JSON.stringify(forumTagsOf(body.tags));
  const score = body.score === undefined ? undefined : Math.max(0, Math.min(10, Math.round(Number(body.score) || 0)));
  if (category !== undefined) db.prepare('UPDATE projects SET category = ? WHERE id = ?').run(category, row.id);
  if (tags !== undefined) db.prepare('UPDATE projects SET tags = ? WHERE id = ?').run(tags, row.id);
  if (score !== undefined) db.prepare('UPDATE projects SET score = ? WHERE id = ?').run(score, row.id);
  const meta = db.prepare('SELECT category, tags, score FROM projects WHERE id = ?').get(row.id) as any;
  return { meta: { category: meta?.category ?? '', tags: JSON.parse(meta?.tags ?? '[]'), score: meta?.score ?? 0 } };
});

// Вклад проекта в развитие редактора: что через него появилось в базе знаний.
app.get('/api/projects/:id/impact', { preHandler: requireAuth }, async (req: any) => {
  const id = String(req.params.id);
  const rows = db
    .prepare('SELECT id, title, body, tags FROM forum_threads WHERE user_id = ? ORDER BY updated_at DESC')
    .all(req.user.id) as any[];
  const threads = rows.filter((t) => String(t.tags ?? '').includes(id) || String(t.body ?? '').includes(id)).length;
  const memory = (
    db.prepare('SELECT COUNT(*) AS n FROM agent_memory WHERE user_id = ? AND project_id = ?').all(req.user.id, id) as any[]
  )[0]?.n ?? 0;
  const approaches = (
    db.prepare('SELECT COUNT(*) AS n FROM approaches WHERE user_id = ? AND (tags LIKE ? OR summary LIKE ?)').all(
      req.user.id,
      '%' + id + '%',
      '%' + id + '%'
    ) as any[]
  )[0]?.n ?? 0;
  const tools = (
    db.prepare('SELECT COUNT(*) AS n FROM custom_tools WHERE user_id = ? AND tags LIKE ?').all(req.user.id, '%' + id + '%') as any[]
  )[0]?.n ?? 0;
  const total = threads + memory + approaches + tools;
  const level = Math.max(0, Math.min(5, total));
  return { impact: { level, total, threads, memory, approaches, tools } };
});

app.delete('/api/projects/:id', { preHandler: requireAuth }, async (req: any, reply: any) => {
  db.prepare('DELETE FROM projects WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  db.prepare('DELETE FROM project_history WHERE project_id = ?').run(req.params.id);
  // Надгробие: удаление доедет до компьютера при синхронизации.
  recordTombstone(db, req.user.id, String(req.params.id));
  return { ok: true };
});

// ===== Облачные файлы: хранилище пользователя (экспорт, загрузки) =====
const CLOUD_FILES_LIMIT = Number(process.env.PANEL_FILES_LIMIT ?? 250 * 1024 * 1024);
const CLOUD_FILE_MAX = 40 * 1024 * 1024;
const FILE_ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;

function fileMeta(row: any) {
  return {
    id: row.id,
    name: row.name,
    mime: row.mime,
    kind: row.kind ?? '',
    size: row.size,
    source: row.source ?? '',
    projectId: row.project_id ?? undefined,
    projectTitle: row.project_title ?? undefined,
    sha: row.sha ?? '',
    updatedAt: row.updated_at,
    createdAt: row.created_at
  };
}

function filesUsed(userId: string): number {
  const row = db.prepare('SELECT COALESCE(SUM(size), 0) AS n FROM cloud_files WHERE user_id = ?').get(userId) as any;
  return Number(row?.n ?? 0);
}

app.get('/api/files', { preHandler: requireAuth }, async (req: any) => {
  const rows = db
    .prepare(
      'SELECT id, name, mime, kind, size, source, project_id, project_title, sha, updated_at, created_at FROM cloud_files WHERE user_id = ? ORDER BY updated_at DESC'
    )
    .all(req.user.id) as any[];
  return { files: rows.map(fileMeta), used: filesUsed(req.user.id), limit: CLOUD_FILES_LIMIT };
});

app.get('/api/files/:id', { preHandler: requireAuth }, async (req: any, reply: any) => {
  const id = String(req.params.id ?? '');
  if (!FILE_ID_RE.test(id)) return reply.code(400).send({ error: 'bad id' });
  const row = db.prepare('SELECT * FROM cloud_files WHERE user_id = ? AND id = ?').get(req.user.id, id) as any;
  if (!row) return reply.code(404).send({ error: 'not found' });
  return { file: { ...fileMeta(row), data: Buffer.from(row.data).toString('base64') } };
});

app.put('/api/files/:id', { preHandler: requireAuth, bodyLimit: CLOUD_FILE_MAX + 2 * 1024 * 1024 }, async (req: any, reply: any) => {
  const id = String(req.params.id ?? '');
  if (!FILE_ID_RE.test(id)) return reply.code(400).send({ error: 'bad id' });
  const body = req.body ?? {};
  const name = String(body.name ?? '').trim().slice(0, 200);
  if (!name) return reply.code(400).send({ error: 'name required' });
  const b64 = typeof body.data === 'string' ? body.data : '';
  let data: Buffer;
  try {
    data = Buffer.from(b64, 'base64');
  } catch {
    return reply.code(400).send({ error: 'bad data' });
  }
  if (!data.length) return reply.code(400).send({ error: 'empty file' });
  if (data.length > CLOUD_FILE_MAX) {
    return reply.code(413).send({ error: 'Файл больше ' + Math.round(CLOUD_FILE_MAX / 1048576) + ' МБ — облако такое не примет' });
  }
  const prev = db.prepare('SELECT size FROM cloud_files WHERE user_id = ? AND id = ?').get(req.user.id, id) as any;
  const used = filesUsed(req.user.id) - Number(prev?.size ?? 0);
  if (used + data.length > CLOUD_FILES_LIMIT) {
    return reply.code(413).send({
      error: 'Место в облаке закончилось: занято ' + Math.round(used / 1048576) + ' МБ из ' + Math.round(CLOUD_FILES_LIMIT / 1048576) + ' МБ'
    });
  }
  const now = Date.now();
  const mime = String(body.mime ?? 'application/octet-stream').slice(0, 120) || 'application/octet-stream';
  const kind = String(body.kind ?? '').slice(0, 40);
  const source = String(body.source ?? '').slice(0, 20);
  const projectId = body.projectId ? String(body.projectId).slice(0, 120) : null;
  const projectTitle = body.projectTitle ? String(body.projectTitle).slice(0, 200) : null;
  const sha = String(body.sha ?? '').slice(0, 128);
  const clientUpdatedAt = Number(body.clientUpdatedAt) || now;
  db.prepare(
    `INSERT INTO cloud_files (id, user_id, name, mime, kind, size, source, project_id, project_title, sha, client_updated_at, data, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(user_id, id) DO UPDATE SET
       name = excluded.name, mime = excluded.mime, kind = excluded.kind, size = excluded.size,
       source = excluded.source, project_id = excluded.project_id, project_title = excluded.project_title,
       sha = excluded.sha, client_updated_at = excluded.client_updated_at, data = excluded.data, updated_at = excluded.updated_at`
  ).run(id, req.user.id, name, mime, kind, data.length, source, projectId, projectTitle, sha, clientUpdatedAt, data, now, now);
  const row = db
    .prepare('SELECT id, name, mime, kind, size, source, project_id, project_title, sha, updated_at, created_at FROM cloud_files WHERE user_id = ? AND id = ?')
    .get(req.user.id, id) as any;
  return { file: fileMeta(row), used: filesUsed(req.user.id), limit: CLOUD_FILES_LIMIT };
});

app.delete('/api/files/:id', { preHandler: requireAuth }, async (req: any, reply: any) => {
  const id = String(req.params.id ?? '');
  if (!FILE_ID_RE.test(id)) return reply.code(400).send({ error: 'bad id' });
  db.prepare('DELETE FROM cloud_files WHERE user_id = ? AND id = ?').run(req.user.id, id);
  return { ok: true, used: filesUsed(req.user.id), limit: CLOUD_FILES_LIMIT };
});

// ===== Иерархия подходов и хранилище агента =====
function parseJson<T>(raw: unknown, fallback: T): T {
  // Приходит и строкой из базы, и готовым массивом из запроса.
  if (Array.isArray(raw)) return (raw as T) ?? fallback;
  if (raw && typeof raw === 'object') return raw as T;
  if (typeof raw !== 'string') return fallback;
  try {
    const v = JSON.parse(raw) as T;
    return v ?? fallback;
  } catch {
    return fallback;
  }
}

type ApproachRow = {
  id: string;
  user_id: string;
  category: string;
  grp: string;
  title: string;
  hint: string;
  summary: string;
  steps: string;
  tools: string;
  tags: string;
  formats: string;
  variants: string;
  author: string;
  builtin: number;
  created_at: number;
  updated_at: number;
};

type PluginRow = {
  id: string;
  user_id: string;
  name: string;
  description: string;
  when_text: string;
  icon_kind: string;
  icon_value: string;
  ops: string;
  finish: string;
  tags: string;
  author: string;
  version: number;
  changelog: string;
  created_at: number;
  updated_at: number;
};

type SkillRow = {
  id: string;
  user_id: string;
  title: string;
  when_text: string;
  canvas_w: number;
  canvas_h: number;
  ops: string;
  finish: string;
  tags: string;
  author: string;
  version: number;
  fork_of: string;
  created_at: number;
  updated_at: number;
};

type PipelineRow = {
  id: string;
  user_id: string;
  title: string;
  when_text: string;
  description: string;
  steps: string;
  params: string;
  tags: string;
  author: string;
  version: number;
  fork_of: string;
  created_at: number;
  updated_at: number;
};

type MemoryRow = {
  id: string;
  user_id: string;
  kind: string;
  title: string;
  body: string;
  tags: string;
  approach_ids: string;
  project_id: string | null;
  author: string;
  source: string | null;
  weight: number;
  created_at: number;
  updated_at: number;
};

/** Все подходы пользователя: встроенные плюс свои. */
function loadApproaches(userId: string): any[] {
  const rows = db
    .prepare('SELECT * FROM approaches WHERE user_id = ? ORDER BY category, grp, title')
    .all(userId) as ApproachRow[];
  return rows.map((r) => ({
    id: r.id,
    category: r.category,
    group: r.grp,
    title: r.title,
    hint: r.hint,
    summary: r.summary,
    steps: parseJson<any[]>(r.steps, []),
    tools: parseJson<string[]>(r.tools, []),
    tags: parseJson<string[]>(r.tags, []),
    formats: parseJson<string[]>(r.formats, []),
    variants: parseJson<any[]>(r.variants, []),
    author: r.author,
    builtin: r.builtin === 1,
    updatedAt: r.updated_at
  }));
}

/** Записи хранилища пользователя. */
function loadMemory(userId: string): any[] {
  const rows = db
    .prepare('SELECT * FROM agent_memory WHERE user_id = ? ORDER BY updated_at DESC')
    .all(userId) as MemoryRow[];
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    title: r.title,
    body: r.body,
    tags: parseJson<string[]>(r.tags, []),
    approachIds: parseJson<string[]>(r.approach_ids, []),
    projectId: r.project_id ?? undefined,
    author: r.author,
    source: r.source ?? undefined,
    weight: r.weight,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }));
}

/** Кладёт встроенные подходы в базу пользователя (разово, при первом входе). */
function seedBuiltins(userId: string): void {
  const count = db
    .prepare('SELECT COUNT(*) AS n FROM approaches WHERE user_id = ? AND builtin = 1')
    .get(userId) as { n: number };
  if (count.n > 0) return;
  const insert = db.prepare(
    'INSERT OR IGNORE INTO approaches (rowkey, id, user_id, category, grp, title, hint, summary, steps, tools, tags, formats, variants, author, builtin, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
  );
  const now = Date.now();
  for (const a of BUILTIN_APPROACHES) {
    insert.run(
      userId + '::' + a.id,
      a.id,
      userId,
      a.category,
      a.group,
      a.title,
      a.hint,
      a.summary,
      JSON.stringify(a.steps),
      JSON.stringify(a.tools),
      JSON.stringify(a.tags),
      JSON.stringify(a.formats),
      JSON.stringify(a.variants),
      a.author,
      1,
      now,
      now
    );
  }
}
// ---- Иерархия подходов ----

app.get('/api/knowledge/tree', { preHandler: requireAuth }, async (req: any) => {
  seedBuiltins(req.user.id);
  const approaches = loadApproaches(req.user.id);
  const q = String(req.query?.q ?? '').trim();
  const category = String(req.query?.category ?? '').trim();
  const filtered = filterApproaches(approaches, {
    query: q || undefined,
    category: category || undefined,
    group: String(req.query?.group ?? '').trim() || undefined,
    tag: String(req.query?.tag ?? '').trim() || undefined,
    tool: String(req.query?.tool ?? '').trim() || undefined,
    format: String(req.query?.format ?? '').trim() || undefined,
    author: String(req.query?.author ?? '').trim() || undefined,
    limit: Number(req.query?.limit ?? 200)
  });
  return {
    categories: libraryIndex(approaches),
    facets: libraryFacets(approaches),
    // Отдаём подходы целиком: клиенту нужны и свои варианты, а не их число.
    approaches: filtered,
    total: approaches.length
  };
});

app.get('/api/knowledge/approach/:id', { preHandler: requireAuth }, async (req: any, reply: any) => {
  seedBuiltins(req.user.id);
  const approaches = loadApproaches(req.user.id);
  const found = approaches.find((a: any) => a.id === req.params.id);
  if (!found) return reply.code(404).send({ error: 'not found' });
  return { approach: found };
});

app.post('/api/knowledge/approach', { preHandler: requireAuth }, async (req: any, reply: any) => {
  const body = req.body ?? {};
  const id = String(body.id ?? '').trim() || newId('ap');
  const now = Date.now();
  // Если подход уже есть — обновляем, сливая варианты.
  const existing = db
  .prepare('SELECT * FROM approaches WHERE id = ? AND user_id = ?')
  .get(id, req.user.id) as ApproachRow | undefined;
  if (existing) {
    const map = new Map<string, any>();
    for (const v of parseJson<any[]>(existing.variants, [])) map.set(String(v?.id ?? ''), v);
    for (const v of parseJson<any[]>(body.variants, [])) map.set(String(v?.id ?? ''), v);
    const variants = JSON.stringify([...map.values()].filter((v) => v && v.id));
    db.prepare(
      'UPDATE approaches SET title = ?, hint = ?, summary = ?, steps = ?, tools = ?, tags = ?, formats = ?, variants = ?, updated_at = ? WHERE id = ? AND user_id = ?'
    ).run(
      String(body.title ?? existing.title).slice(0, 140),
      String(body.hint ?? existing.hint).slice(0, 200),
      String(body.summary ?? existing.summary).slice(0, 800),
      JSON.stringify(body.steps ?? parseJson<any[]>(existing.steps, [])),
      JSON.stringify(body.tools ?? parseJson<string[]>(existing.tools, [])),
      JSON.stringify(body.tags ?? parseJson<string[]>(existing.tags, [])),
      JSON.stringify(body.formats ?? parseJson<string[]>(existing.formats, [])),
      variants,
      now,
      id,
      req.user.id
    );
    return reply.code(200).send({ approach: { id } });
  }
  db.prepare(
  'INSERT INTO approaches (rowkey, id, user_id, category, grp, title, hint, summary, steps, tools, tags, formats, variants, author, builtin, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
).run(
  req.user.id + '::' + id,
  id,
  req.user.id,
  String(body.category ?? 'composition'),
  String(body.group ?? 'своё'),
  String(body.title ?? 'Без названия').slice(0, 140),
  String(body.hint ?? '').slice(0, 200),
  String(body.summary ?? '').slice(0, 800),
  JSON.stringify(body.steps ?? []),
  JSON.stringify(body.tools ?? []),
  JSON.stringify(body.tags ?? []),
  JSON.stringify(body.formats ?? []),
  JSON.stringify(body.variants ?? []),
  String(body.author ?? 'agent'),
  body.builtin === true ? 1 : 0,
  now,
  now
);
  return reply.code(201).send({ approach: { id } });
});

app.put('/api/knowledge/approach/:id', { preHandler: requireAuth }, async (req: any, reply: any) => {
  const row = db
    .prepare('SELECT * FROM approaches WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user.id) as ApproachRow | undefined;
  if (!row) return reply.code(404).send({ error: 'not found' });
  const body = req.body ?? {};
  // Варианты сливаем, а не затираем: у клиента и на сервере могут быть разные.
  const mergeVariants = (): string => {
    const current = parseJson<any[]>(row.variants, []);
    const incoming = parseJson<any[]>(body.variants, []);
    const map = new Map<string, any>();
    for (const v of current) map.set(String(v?.id ?? ''), v);
    for (const v of incoming) map.set(String(v?.id ?? ''), v);
    return JSON.stringify([...map.values()].filter((v) => v && v.id));
  };
  db.prepare(
  'UPDATE approaches SET title = ?, hint = ?, summary = ?, steps = ?, tools = ?, tags = ?, formats = ?, variants = ?, updated_at = ? WHERE id = ? AND user_id = ?'
).run(
  body.title !== undefined ? String(body.title).slice(0, 140) : row.title,
  body.hint !== undefined ? String(body.hint).slice(0, 200) : row.hint,
  body.summary !== undefined ? String(body.summary).slice(0, 800) : row.summary,
  body.steps !== undefined ? JSON.stringify(body.steps) : row.steps,
  body.tools !== undefined ? JSON.stringify(body.tools) : row.tools,
  body.tags !== undefined ? JSON.stringify(body.tags) : row.tags,
  body.formats !== undefined ? JSON.stringify(body.formats) : row.formats,
  body.variants !== undefined ? mergeVariants() : row.variants,
  Date.now(),
  req.params.id,
  req.user.id
);
  return { ok: true };
});

app.delete('/api/knowledge/approach/:id', { preHandler: requireAuth }, async (req: any, reply: any) => {
  db.prepare('DELETE FROM approaches WHERE id = ? AND user_id = ? AND builtin = 0').run(
  req.params.id,
  req.user.id
);
  return { ok: true };
});

// ---- Рабочее хранилище агента ----

app.get('/api/memory', { preHandler: requireAuth }, async (req: any) => {
  const entries = loadMemory(req.user.id);
  const q = String(req.query?.q ?? '').trim().toLowerCase();
  const kind = String(req.query?.kind ?? '').trim();
  const tag = String(req.query?.tag ?? '').trim().toLowerCase();
  const approachId = String(req.query?.approachId ?? '').trim();
  const projectId = String(req.query?.projectId ?? '').trim();
  const filtered = entries.filter((e: any) => {
    if (kind && e.kind !== kind) return false;
    if (tag && !(e.tags ?? []).includes(tag)) return false;
    if (approachId && !(e.approachIds ?? []).includes(approachId)) return false;
    if (projectId && e.projectId !== projectId) return false;
    if (q) {
      const hay = (e.title + ' ' + e.body + ' ' + (e.tags ?? []).join(' ')).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  filtered.sort((a: any, b: any) => b.weight - a.weight || b.updatedAt - a.updatedAt);
  const limit = Math.max(1, Math.min(100, Number(req.query?.limit ?? 30)));
  return { entries: filtered.slice(0, limit), total: entries.length };
});

app.post('/api/memory', { preHandler: requireAuth }, async (req: any, reply: any) => {
  const body = req.body ?? {};
  const id = String(body.id ?? '').trim() || newId('mem');
  const now = Date.now();
  db.prepare(
  'INSERT OR REPLACE INTO agent_memory (rowkey, id, user_id, kind, title, body, tags, approach_ids, project_id, author, source, weight, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
).run(
  req.user.id + '::' + id,
  id,
  req.user.id,
  String(body.kind ?? 'decision'),
  String(body.title ?? 'Без названия').slice(0, 140),
  String(body.body ?? '').slice(0, 4000),
  JSON.stringify(body.tags ?? []),
  JSON.stringify(body.approachIds ?? []),
  body.projectId ? String(body.projectId) : null,
  String(body.author ?? 'agent'),
  body.source ? String(body.source).slice(0, 200) : null,
  Number(body.weight ?? 0.5),
  now,
  now
);
  return reply.code(201).send({ entry: { id } });
});

app.delete('/api/memory/:id', { preHandler: requireAuth }, async (req: any) => {
  db.prepare('DELETE FROM agent_memory WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  return { ok: true };
});
// ---- Библиотека плагинов ----

app.get('/api/plugins', { preHandler: requireAuth }, async (req: any) => {
  const rows = db
    .prepare('SELECT * FROM agent_plugins WHERE user_id = ? ORDER BY updated_at DESC')
    .all(req.user.id) as PluginRow[];
  const plugins = rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    when: r.when_text,
    icon: { kind: r.icon_kind, value: r.icon_value },
    ops: parseJson<any[]>(r.ops, []),
    finish: r.finish,
    tags: parseJson<string[]>(r.tags, []),
    author: r.author,
    version: r.version,
    changelog: parseJson<string[]>(r.changelog, []),
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }));
  const q = String(req.query?.q ?? '').trim().toLowerCase();
  const tag = String(req.query?.tag ?? '').trim().toLowerCase();
  const author = String(req.query?.author ?? '').trim();
  const filtered = plugins.filter((p: any) => {
    if (tag && !(p.tags ?? []).includes(tag)) return false;
    if (author && p.author !== author) return false;
    if (q) {
      const hay = (p.name + ' ' + p.description + ' ' + p.when + ' ' + (p.tags ?? []).join(' ')).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  return { plugins: filtered, total: plugins.length };
});

app.post('/api/plugins', { preHandler: requireAuth }, async (req: any, reply: any) => {
  const body = req.body ?? {};
  const id = String(body.id ?? '').trim() || newId('plug');
  const now = Date.now();
  const icon = body.icon ?? {};
  const existing = db
    .prepare('SELECT * FROM agent_plugins WHERE id = ? AND user_id = ?')
    .get(id, req.user.id) as PluginRow | undefined;
  const rowkey = req.user.id + '::' + id;
  if (existing) {
    db.prepare(
      'UPDATE agent_plugins SET name = ?, description = ?, when_text = ?, icon_kind = ?, icon_value = ?, ops = ?, finish = ?, tags = ?, version = ?, changelog = ?, updated_at = ? WHERE rowkey = ?'
    ).run(
      String(body.name ?? existing.name).slice(0, 90),
      String(body.description ?? existing.description).slice(0, 300),
      String(body.when ?? existing.when_text).slice(0, 300),
      String(icon.kind ?? existing.icon_kind),
      String(icon.value ?? existing.icon_value).slice(0, 400),
      JSON.stringify(body.ops ?? parseJson<any[]>(existing.ops, [])),
      String(body.finish ?? existing.finish).slice(0, 600),
      JSON.stringify(body.tags ?? parseJson<string[]>(existing.tags, [])),
      Number(body.version ?? existing.version) + (body.ops ? 1 : 0),
      JSON.stringify([...(parseJson<string[]>(existing.changelog, [])), now + ' — обновлён']),
      now,
      rowkey
    );
    return reply.code(200).send({ plugin: { id } });
  }
  db.prepare(
    'INSERT INTO agent_plugins (rowkey, id, user_id, name, description, when_text, icon_kind, icon_value, ops, finish, tags, author, version, changelog, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
  ).run(
    rowkey,
    id,
    req.user.id,
    String(body.name ?? 'Плагин').slice(0, 90),
    String(body.description ?? '').slice(0, 300),
    String(body.when ?? '').slice(0, 300),
    String(icon.kind ?? 'emoji'),
    String(icon.value ?? '').slice(0, 400),
    JSON.stringify(body.ops ?? []),
    String(body.finish ?? '').slice(0, 600),
    JSON.stringify(body.tags ?? []),
    String(body.author ?? 'agent'),
    1,
    JSON.stringify([now + ' — создан']),
    now,
    now
  );
  return reply.code(201).send({ plugin: { id } });
});

app.delete('/api/plugins/:id', { preHandler: requireAuth }, async (req: any) => {
  db.prepare('DELETE FROM agent_plugins WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  return { ok: true };
});

// ---- Свои скиллы ----

app.get('/api/skills', { preHandler: requireAuth }, async (req: any) => {
  const rows = db
    .prepare('SELECT * FROM agent_skills WHERE user_id = ? ORDER BY updated_at DESC')
    .all(req.user.id) as SkillRow[];
  const skills = rows.map((r) => ({
    id: r.id,
    title: r.title,
    when: r.when_text,
    canvas: { w: r.canvas_w, h: r.canvas_h },
    ops: parseJson<any[]>(r.ops, []),
    finish: r.finish,
    tags: parseJson<string[]>(r.tags, []),
    author: r.author || 'agent',
    version: r.version,
    ...(r.fork_of ? { forkOf: r.fork_of } : {}),
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }));
  return { skills };
});

app.post('/api/skills', { preHandler: requireAuth }, async (req: any, reply: any) => {
  const body = req.body ?? {};
  const id = String(body.id ?? '').trim().slice(0, 80);
  if (!id) return reply.code(400).send({ error: 'id required' });
  const now = Date.now();
  const canvas = body.canvas && typeof body.canvas === 'object' ? body.canvas : {};
  const clampSide = (v: unknown, fallback: number): number => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.max(16, Math.min(8192, Math.round(n))) : fallback;
  };
  const rowkey = req.user.id + '::' + id;
  const existing = db
    .prepare('SELECT * FROM agent_skills WHERE rowkey = ?')
    .get(rowkey) as SkillRow | undefined;
  const w = clampSide(canvas.w ?? canvas.width, existing?.canvas_w ?? 1440);
  const h = clampSide(canvas.h ?? canvas.height, existing?.canvas_h ?? 900);
  if (existing) {
    db.prepare(
      'UPDATE agent_skills SET title = ?, when_text = ?, canvas_w = ?, canvas_h = ?, ops = ?, finish = ?, tags = ?, author = ?, version = ?, fork_of = ?, updated_at = ? WHERE rowkey = ?'
    ).run(
      String(body.title ?? body.name ?? existing.title).slice(0, 90),
      String(body.when ?? existing.when_text).slice(0, 300),
      w,
      h,
      JSON.stringify(body.ops ?? parseJson<any[]>(existing.ops, [])),
      String(body.finish ?? existing.finish).slice(0, 600),
      JSON.stringify(body.tags ?? parseJson<string[]>(existing.tags, [])),
      String(body.author ?? existing.author ?? 'agent'),
      Math.max(1, Number(body.version ?? existing.version) || 1),
      String(body.forkOf ?? existing.fork_of ?? '').slice(0, 80),
      now,
      rowkey
    );
    return reply.code(200).send({ skill: { id } });
  }
  db.prepare(
    'INSERT INTO agent_skills (rowkey, id, user_id, title, when_text, canvas_w, canvas_h, ops, finish, tags, author, version, fork_of, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
  ).run(
    rowkey,
    id,
    req.user.id,
    String(body.title ?? body.name ?? 'Скилл').slice(0, 90),
    String(body.when ?? '').slice(0, 300),
    w,
    h,
    JSON.stringify(parseJson<any[]>(body.ops, [])),
    String(body.finish ?? '').slice(0, 600),
    JSON.stringify(parseJson<string[]>(body.tags, [])),
    String(body.author ?? 'agent'),
    Math.max(1, Number(body.version ?? 1) || 1),
    String(body.forkOf ?? '').slice(0, 80),
    now,
    now
  );
  return reply.code(201).send({ skill: { id } });
});

app.delete('/api/skills/:id', { preHandler: requireAuth }, async (req: any) => {
  db.prepare('DELETE FROM agent_skills WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  return { ok: true };
});

// ---- Свои пайплайны ----

app.get('/api/pipelines', { preHandler: requireAuth }, async (req: any) => {
  const rows = db
    .prepare('SELECT * FROM agent_pipelines WHERE user_id = ? ORDER BY updated_at DESC')
    .all(req.user.id) as PipelineRow[];
  const pipelines = rows.map((r) => ({
    id: r.id,
    title: r.title,
    when: r.when_text,
    ...(r.description ? { description: r.description } : {}),
    steps: parseJson<any[]>(r.steps, []),
    params: parseJson<any[]>(r.params, []),
    tags: parseJson<string[]>(r.tags, []),
    author: r.author || 'agent',
    version: r.version,
    ...(r.fork_of ? { forkOf: r.fork_of } : {}),
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }));
  return { pipelines };
});

app.post('/api/pipelines', { preHandler: requireAuth }, async (req: any, reply: any) => {
  const body = req.body ?? {};
  const id = String(body.id ?? '').trim().slice(0, 80);
  if (!id) return reply.code(400).send({ error: 'id required' });
  const now = Date.now();
  const rowkey = req.user.id + '::' + id;
  const existing = db
    .prepare('SELECT * FROM agent_pipelines WHERE rowkey = ?')
    .get(rowkey) as PipelineRow | undefined;
  const steps = JSON.stringify(parseJson<any[]>(body.steps, existing ? parseJson<any[]>(existing.steps, []) : []));
  const params = JSON.stringify(parseJson<any[]>(body.params, existing ? parseJson<any[]>(existing.params, []) : []));
  if (existing) {
    db.prepare(
      'UPDATE agent_pipelines SET title = ?, when_text = ?, description = ?, steps = ?, params = ?, tags = ?, author = ?, version = ?, fork_of = ?, updated_at = ? WHERE rowkey = ?'
    ).run(
      String(body.title ?? body.name ?? existing.title).slice(0, 90),
      String(body.when ?? existing.when_text).slice(0, 300),
      String(body.description ?? existing.description ?? '').slice(0, 400),
      steps,
      params,
      JSON.stringify(parseJson<string[]>(body.tags, parseJson<string[]>(existing.tags, []))),
      String(body.author ?? existing.author ?? 'agent'),
      Math.max(1, Number(body.version ?? existing.version) || 1),
      String(body.forkOf ?? existing.fork_of ?? '').slice(0, 80),
      now,
      rowkey
    );
    return reply.code(200).send({ pipeline: { id } });
  }
  db.prepare(
    'INSERT INTO agent_pipelines (rowkey, id, user_id, title, when_text, description, steps, params, tags, author, version, fork_of, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
  ).run(
    rowkey,
    id,
    req.user.id,
    String(body.title ?? body.name ?? 'Пайплайн').slice(0, 90),
    String(body.when ?? '').slice(0, 300),
    String(body.description ?? '').slice(0, 400),
    steps,
    params,
    JSON.stringify(parseJson<string[]>(body.tags, [])),
    String(body.author ?? 'agent'),
    Math.max(1, Number(body.version ?? 1) || 1),
    String(body.forkOf ?? '').slice(0, 80),
    now,
    now
  );
  return reply.code(201).send({ pipeline: { id } });
});

app.delete('/api/pipelines/:id', { preHandler: requireAuth }, async (req: any) => {
  db.prepare('DELETE FROM agent_pipelines WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  return { ok: true };
});



app.get('/api/ai/models', { preHandler: requireAuth }, async () => ({ models: await listModels() }));

/** Ключи провайдеров моделей: хранятся на личном сервере и синхронизируются с клиентом. */
app.get('/api/settings/ai-keys', { preHandler: requireAuth }, async () => getAiKeys());

app.post('/api/settings/ai-keys', { preHandler: requireAuth }, async (req: any, reply: any) => {
  try {
    return setAiKey(req.body?.provider, req.body?.key);
  } catch (err) {
    return reply.code(400).send({ error: (err as Error)?.message ?? 'не удалось сохранить ключ' });
  }
});

app.delete('/api/settings/ai-keys/:provider', { preHandler: requireAuth }, async (req: any, reply: any) => {
  try {
    return removeAiKey(req.params?.provider);
  } catch (err) {
    return reply.code(400).send({ error: (err as Error)?.message ?? 'не удалось удалить ключ' });
  }
});

app.post('/api/settings/ai-custom', { preHandler: requireAuth }, async (req: any, reply: any) => {
  try {
    return setAiCustom(req.body);
  } catch (err) {
    return reply.code(400).send({ error: (err as Error)?.message ?? 'не удалось сохранить настройки' });
  }
});

app.post('/api/settings/ai-cloudflare', { preHandler: requireAuth }, async (req: any, reply: any) => {
  try {
    return setAiCloudflare(req.body);
  } catch (err) {
    return reply.code(400).send({ error: (err as Error)?.message ?? 'не удалось сохранить Account ID' });
  }
});

/** Cloudflare Workers AI: ключ и Account ID берём из хранилища (или из заголовков запроса). */
/* ===== Cloudflare OAuth (Authorization Code + PKCE, как wrangler login) ===== */

const CF_API_BASE = (process.env.PANEL_CF_API_BASE || 'https://api.cloudflare.com/client/v4').replace(/\/+$/, '');
const CF_OAUTH_AUTH_URL = process.env.PANEL_CF_OAUTH_AUTH_URL || 'https://dash.cloudflare.com/oauth2/auth';
const CF_OAUTH_TOKEN_URL = process.env.PANEL_CF_OAUTH_TOKEN_URL || 'https://dash.cloudflare.com/oauth2/token';
const CF_OAUTH_REDIRECT = process.env.PANEL_CF_OAUTH_REDIRECT || 'http://localhost:8976/oauth/callback';
// Без offline_access: OAuth-клиент Cloudflare (Private/PKCE) не может его запросить,
// а с ним Cloudflare отклоняет весь вход с invalid_scope.
const CF_OAUTH_SCOPES = 'account-settings.read ai.read ai.write account-analytics.read';
const CF_OAUTH_TTL_MS = 10 * 60 * 1000;

interface CfOAuthPending {
  state: string;
  verifier: string;
  clientId: string;
  redirectUri: string;
  createdAt: number;
}

let cfOAuthPending: CfOAuthPending | null = null;
let cfOAuthResult: { status: 'idle' | 'pending' | 'done' | 'error'; error?: string; accountId?: string; at: number } = {
  status: 'idle',
  at: 0
};
let cfOAuthServer: ReturnType<typeof createServer> | null = null;

function escapeHtml(s: string): string {
  const map: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(s ?? '').replace(/[&<>"']/g, (c) => map[c] || c);
}

function cfOAuthPage(title: string, body: string): string {
  return (
    '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>' + escapeHtml(title) + '</title><style>body{margin:0;background:#f4f2ee;color:#12161c;font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif}' +
    '.card{max-width:520px;margin:12vh auto;padding:28px 30px;background:#fff;border:1px solid #e6e9ed;border-radius:20px}' +
    'h2{margin:0 0 10px;font-size:22px}p{margin:0 0 10px;color:#374151}b{color:#12161c}</style></head><body><div class="card">' +
    body +
    '</div></body></html>'
  );
}

async function cfRefreshAccessToken(force = false): Promise<string> {
  const oauth = getCfOAuthState();
  if (!oauth.refreshToken || !oauth.clientId) return '';
  if (!force && oauth.expiresAt > Date.now() + 30000) {
    const cur = getCfApiToken();
    if (cur) return cur;
  }
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: oauth.clientId,
    refresh_token: oauth.refreshToken
  });
  const res = await fetch(CF_OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body
  });
  const json: any = await res.json().catch(() => null);
  if (!res.ok || !json?.access_token) {
    throw new Error(
      'Не удалось обновить OAuth-токен Cloudflare: ' + String(json?.error_description || json?.error || 'код ' + res.status)
    );
  }
  saveCfOAuthTokens({
    accessToken: String(json.access_token),
    ...(json.refresh_token ? { refreshToken: String(json.refresh_token) } : {}),
    expiresIn: Number(json.expires_in) || 0,
    clientId: oauth.clientId
  });
  return String(json.access_token);
}

async function cfCreds(req: any): Promise<{ token: string; accountId: string }> {
  const k = getAiKeys();
  const rawAcc = String(req.headers?.['x-cf-account'] ?? '').trim() || String(k.cloudflare?.accountId ?? '');
  const accountId = /^[a-f0-9]{32}$/i.test(rawAcc) ? rawAcc : '';
  const oauth = getCfOAuthState();
  if (oauth.refreshToken) {
    try {
      const token = await cfRefreshAccessToken(false);
      if (token) return { token, accountId };
    } catch {
      /* попробуем текущий токен ниже */
    }
  }
  const token = String(req.headers?.['x-cf-token'] ?? '').trim() || String(k.keys.cloudflare ?? '');
  return { token, accountId };
}

async function handleCfOAuthCallback(url: URL): Promise<{ status: number; html: string }> {
  const state = url.searchParams.get('state') || '';
  const code = url.searchParams.get('code') || '';
  const err = url.searchParams.get('error');
  const pending = cfOAuthPending;
  if (err) {
    const msg = url.searchParams.get('error_description') || err;
    cfOAuthResult = { status: 'error', error: msg, at: Date.now() };
    if (pending && state === pending.state) cfOAuthPending = null;
    return {
      status: 200,
      html: cfOAuthPage(
        'Вход не выполнен',
        '<h2>Вход не выполнен</h2><p><b>' + escapeHtml(msg) + '</b></p><p>Можно закрыть вкладку и попробовать снова в Project Tor.</p>'
      )
    };
  }
  if (!pending || !state || state !== pending.state || !code) {
    cfOAuthResult = { status: 'error', error: 'Ответ Cloudflare не совпал с начатым входом', at: Date.now() };
    return {
      status: 400,
      html: cfOAuthPage(
        'Ошибка входа',
        '<h2>Ошибка входа</h2><p>Ответ не совпал с начатым входом. Вернись в Project Tor и нажми «Войти через Cloudflare» ещё раз.</p>'
      )
    };
  }
  cfOAuthPending = null;
  try {
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: pending.clientId,
      code,
      redirect_uri: pending.redirectUri,
      code_verifier: pending.verifier
    });
    const tr = await fetch(CF_OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body
    });
    const tj: any = await tr.json().catch(() => null);
    if (!tr.ok || !tj?.access_token) {
      throw new Error(String(tj?.error_description || tj?.error || 'код ' + tr.status));
    }
    let accountId = '';
    try {
      const ar = await fetch(CF_API_BASE + '/accounts', {
        headers: { authorization: 'Bearer ' + String(tj.access_token), accept: 'application/json' }
      });
      const aj: any = await ar.json().catch(() => null);
      const list: any[] = Array.isArray(aj?.result) ? aj.result : [];
      const hit = list.find((a: any) => a && typeof a.id === 'string' && /^[a-f0-9]{32}$/i.test(a.id));
      if (hit) accountId = hit.id;
    } catch {
      /* Account ID можно вписать вручную */
    }
    saveCfOAuthTokens({
      accessToken: String(tj.access_token),
      ...(tj.refresh_token ? { refreshToken: String(tj.refresh_token) } : {}),
      expiresIn: Number(tj.expires_in) || 0,
      accountId,
      clientId: pending.clientId
    });
    cfOAuthResult = { status: 'done', accountId, at: Date.now() };
    return {
      status: 200,
      html: cfOAuthPage(
        'Cloudflare подключён',
        '<h2>Cloudflare подключён ✓</h2><p>Project Tor получил доступ к Workers AI' +
          (accountId ? ' (аккаунт ' + accountId.slice(0, 8) + '…)' : '') +
          '.</p><p>Можно закрыть вкладку и вернуться в Project Tor.</p>'
      )
    };
  } catch (e) {
    const msg = String((e as Error)?.message || e);
    cfOAuthResult = { status: 'error', error: msg, at: Date.now() };
    return {
      status: 200,
      html: cfOAuthPage(
        'Ошибка Cloudflare',
        '<h2>Не удалось обменять код</h2><p><b>' + escapeHtml(msg) + '</b></p><p>Закрой вкладку и попробуй снова.</p>'
      )
    };
  }
}

function startCfOAuthListener(redirectUri: string): Promise<void> {
  return new Promise((resolve, reject) => {
    try {
      cfOAuthServer?.close();
    } catch {
      /* не слушал */
    }
    cfOAuthServer = null;
    let u: URL;
    try {
      u = new URL(redirectUri);
    } catch {
      reject(new Error('Некорректный redirect URI: ' + redirectUri));
      return;
    }
    const port = Number(u.port) || (u.protocol === 'https:' ? 443 : 80);
    const srv = createServer(async (req, res) => {
      try {
        const url = new URL(req.url || '/', redirectUri);
        if (url.pathname !== u.pathname) {
          res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
          res.end('not found');
          return;
        }
        const out = await handleCfOAuthCallback(url);
        res.writeHead(out.status, { 'content-type': 'text/html; charset=utf-8' });
        res.end(out.html);
      } catch (e) {
        res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
        res.end(String(e));
      } finally {
        try {
          srv.close();
        } catch {
          /* уже закрыт */
        }
        if (cfOAuthServer === srv) cfOAuthServer = null;
      }
    });
    srv.on('error', (e: any) => {
      cfOAuthServer = null;
      reject(
        new Error(
          e?.code === 'EADDRINUSE'
            ? 'Порт ' + port + ' занят другой программой — закрой её и попробуй снова'
            : String(e?.message || e)
        )
      );
    });
    srv.listen(port, () => {
      cfOAuthServer = srv;
      resolve();
    });
  });
}

app.post('/api/cf/oauth/start', { preHandler: requireAuth }, async (req: any, reply: any) => {
  try {
    const store = getAiKeys();
    const fromBody = String(req.body?.clientId ?? '').trim();
    const clientId =
      fromBody ||
      String(store.cloudflare?.oauthClientId ?? '').trim() ||
      String(process.env.PANEL_CF_OAUTH_CLIENT_ID ?? '').trim() ||
      builtEnv('PANEL_CF_OAUTH_CLIENT_ID');
    if (!clientId) {
      return reply.code(400).send({ error: 'Нужен OAuth Client ID из Cloudflare: Manage Account → OAuth clients → Create client' });
    }
    if (!/^[A-Za-z0-9._-]{8,96}$/.test(clientId)) {
      return reply.code(400).send({ error: 'OAuth Client ID выглядит некорректно' });
    }
    setAiCloudflare({ oauthClientId: clientId });
    const redirectUri = CF_OAUTH_REDIRECT;
    await startCfOAuthListener(redirectUri);
    const verifier = randomBytes(48).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const state = randomBytes(16).toString('hex');
    cfOAuthPending = { state, verifier, clientId, redirectUri, createdAt: Date.now() };
    cfOAuthResult = { status: 'pending', at: Date.now() };
    const timer = setTimeout(() => {
      if (cfOAuthPending && Date.now() - cfOAuthPending.createdAt >= CF_OAUTH_TTL_MS) {
        cfOAuthPending = null;
        try {
          cfOAuthServer?.close();
        } catch {
          /* уже закрыт */
        }
        cfOAuthServer = null;
        cfOAuthResult = { status: 'error', error: 'Время на вход истекло — попробуй снова', at: Date.now() };
      }
    }, CF_OAUTH_TTL_MS + 500);
    timer.unref?.();
    const auth = new URL(CF_OAUTH_AUTH_URL);
    auth.searchParams.set('response_type', 'code');
    auth.searchParams.set('client_id', clientId);
    auth.searchParams.set('redirect_uri', redirectUri);
    auth.searchParams.set('scope', CF_OAUTH_SCOPES);
    auth.searchParams.set('state', state);
    auth.searchParams.set('code_challenge', challenge);
    auth.searchParams.set('code_challenge_method', 'S256');
    return { url: auth.toString(), redirectUri };
  } catch (err) {
    return reply.code(400).send({ error: (err as Error)?.message || 'Не удалось начать вход через Cloudflare' });
  }
});

app.get('/api/cf/oauth/status', { preHandler: requireAuth }, async () => cfOAuthResult);

/**
 * Прокси Cloudflare Workers AI: у api.cloudflare.com нет CORS-заголовков, поэтому
 * браузер не может обращаться к нему напрямую — запросы идут через личный сервер.
 */
app.get('/api/cf/accounts', { preHandler: requireAuth }, async (req: any, reply: any) => {
  const { token } = await cfCreds(req);
  if (!token) {
    return reply.code(400).send({ success: false, errors: [{ message: 'Сначала сохрани API-токен Cloudflare в настройках' }] });
  }
  try {
    const res = await fetch(CF_API_BASE + '/accounts', {
      headers: { authorization: 'Bearer ' + token, accept: 'application/json' }
    });
    const text = await res.text();
    return reply.code(res.status).header('content-type', 'application/json').send(text);
  } catch (err) {
    return reply.code(502).send({ success: false, errors: [{ message: 'Cloudflare недоступен: ' + String((err as Error)?.message || err) }] });
  }
});

app.get('/api/cf/models', { preHandler: requireAuth }, async (req: any, reply: any) => {
  const { token, accountId } = await cfCreds(req);
  if (!token) {
    return reply.code(400).send({ success: false, errors: [{ message: 'Сначала сохрани API-токен Cloudflare в настройках' }] });
  }
  if (!accountId) {
    return reply.code(400).send({ success: false, errors: [{ message: 'Не указан Account ID Cloudflare' }] });
  }
  const qs = new URLSearchParams();
  for (const key of ['task', 'search', 'page', 'per_page']) {
    const v = req.query?.[key];
    if (v !== undefined && String(v) !== '') qs.set(key, String(v));
  }
  const url =
    CF_API_BASE + '/accounts/' +
    encodeURIComponent(accountId) +
    '/ai/models/search' +
    (qs.toString() ? '?' + qs.toString() : '');
  try {
    const res = await fetch(url, { headers: { authorization: 'Bearer ' + token, accept: 'application/json' } });
    const text = await res.text();
    return reply.code(res.status).header('content-type', 'application/json').send(text);
  } catch (err) {
    return reply.code(502).send({ success: false, errors: [{ message: 'Cloudflare недоступен: ' + String((err as Error)?.message || err) }] });
  }
});

app.post('/api/cf/graphql', { preHandler: requireAuth }, async (req: any, reply: any) => {
  const { token } = await cfCreds(req);
  if (!token) {
    return reply.code(400).send({ errors: [{ message: 'Сначала сохрани API-токен Cloudflare в настройках' }] });
  }
  try {
    const res = await fetch(CF_API_BASE + '/graphql', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(req.body ?? {})
    });
    const text = await res.text();
    return reply.code(res.status).header('content-type', 'application/json').send(text);
  } catch (err) {
    return reply.code(502).send({ errors: [{ message: 'Cloudflare недоступен: ' + String((err as Error)?.message || err) }] });
  }
});

app.post('/api/cf/chat', { preHandler: requireAuth }, async (req: any, reply: any) => {
  const { token, accountId } = await cfCreds(req);
  if (!token) return reply.code(400).send({ error: 'Сначала сохрани API-токен Cloudflare в настройках' });
  if (!accountId) return reply.code(400).send({ error: 'Не указан Account ID Cloudflare' });
  let up: Response;
  // Привязка к инстансу модели для кэша префикса Workers AI (x-session-affinity).
  const aff = String(req.headers?.['x-session-affinity'] ?? '').trim();
  const affinity = /^[A-Za-z0-9_.:-]{1,120}$/.test(aff) ? aff : '';
  try {
    up = await fetch(
      CF_API_BASE + '/accounts/' + encodeURIComponent(accountId) + '/ai/v1/chat/completions',
      {
        method: 'POST',
        headers: {
          authorization: 'Bearer ' + token,
          'content-type': 'application/json',
          accept: 'text/event-stream, application/json',
          ...(affinity ? { 'x-session-affinity': affinity } : {})
        },
        body: JSON.stringify(req.body ?? {})
      }
    );
  } catch (err) {
    return reply.code(502).send({ error: 'Cloudflare недоступен: ' + String((err as Error)?.message || err) });
  }
  reply.code(up.status);
  const ct = up.headers.get('content-type');
  if (ct) reply.header('content-type', ct);
  reply.header('cache-control', 'no-cache');
  if (!up.body) {
    const t = await up.text().catch(() => '');
    return reply.send(t);
  }
  return reply.send(Readable.fromWeb(up.body as unknown as import('node:stream/web').ReadableStream));
});


/** Ключ MiniMax можно задать прямо из интерфейса: применяем сразу и пишем в .env */
app.post('/api/settings/key', { preHandler: requireAuth }, async (req: any, reply: any) => {
  const key = String(req.body?.key ?? '').trim();
  if (!key.startsWith('sk-')) {
    return reply.code(400).send({ error: 'ключ должен начинаться с sk-' });
  }
  process.env.MINIMAX_API_KEY = key;
  try {
    const envPath = resolve(process.cwd(), '.env');
    let content = '';
    try {
      content = readFileSync(envPath, 'utf8');
    } catch {
      content = '';
    }
    const line = 'MINIMAX_API_KEY=' + key;
    const next = /^MINIMAX_API_KEY=.*$/m.test(content)
      ? content.replace(/^MINIMAX_API_KEY=.*$/m, line)
      : (content.trimEnd() + '\n' + line + '\n');
    writeFileSync(envPath, next);
  } catch {
    /* не смогли записать .env — ключ всё равно применим до перезапуска */
  }
  return { ok: true, chatModel: defaultChatModel(), models: await listModels() };
});

app.get('/api/ai/fetch', { preHandler: requireAuth }, async (req: any, reply: any) => {
  const raw = String(req.query?.url ?? '').trim();
  if (!/^https?:\/\//i.test(raw)) {
    return reply.code(400).send({ error: 'нужен http(s)-адрес' });
  }
  let host = '';
  try {
    host = new URL(raw).hostname;
  } catch {
    return reply.code(400).send({ error: 'некорректный адрес' });
  }
  if (/^(localhost|127\.|0\.|10\.|192\.168\.|169\.254\.)/i.test(host)) {
    return reply.code(400).send({ error: 'локальные адреса запрещены' });
  }
  try {
    const res = await fetch(raw, { headers: { 'user-agent': 'Panel/0.1 (+https://panel-editor.space.mcode.io)' } });
    const html = await res.text();
    const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? raw).trim();
    const text = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 8000);
    return { title, text };
  } catch (err) {
    return reply.code(502).send({ error: 'не удалось загрузить страницу: ' + (err as Error).message });
  }
});

app.post('/api/ai/chat', { preHandler: requireAuth }, async (req: any, reply: any) => {
  const messages = req.body?.messages;
  if (!Array.isArray(messages) || !messages.length) {
    return reply.code(400).send({ error: 'messages are required' });
  }
  const model = req.body?.model;
  const count = Math.min(PERSONAS.length, Math.max(1, Number(req.body?.subagents ?? 1)));
  const personas = count === 1 ? [{ name: 'Дизайнер', role: '' }] : PERSONAS.slice(0, count);

  reply.raw.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    connection: 'keep-alive',
    'access-control-allow-origin': '*'
  });

  const send = (payload: unknown) => reply.raw.write('data: ' + JSON.stringify(payload) + '\n\n');

  const attempt = async (persona: { name: string; role: string }, useModel: string) => {
    const withPersona = messages.map((m: any, i: number) =>
      i === 0 && m.role === 'system' && persona.role
        ? { ...m, content: m.content + '\n\nТы — ' + persona.name + '. Сфера: ' + persona.role + '.' }
        : m
    );
    const upstream = await chatRequest({ messages: withPersona, model: useModel });
    const ctype = upstream.headers.get('content-type') || '';
    if (ctype.includes('application/json')) {
      // MiniMax ответил JSON-ошибкой (например 1008 — недостаточно баланса)
      const json = (await upstream.json().catch(() => null)) as
        | { base_resp?: { status_code?: number; status_msg?: string } }
        | null;
      const code = json?.base_resp?.status_code;
      if (code) {
        const err = new Error(json?.base_resp?.status_msg || 'Ошибка MiniMax') as Error & {
          code?: number;
        };
        err.code = code;
        throw err;
      }
    }
    const reader = upstream.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let full = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop() ?? '';
      for (const part of parts) {
        const failure = extractError(part);
        if (failure) {
          const err = new Error(describeMiniMaxError(failure.code, failure.msg)) as Error & { code?: number };
          err.code = failure.code;
          throw err;
        }
        const { text: delta, replace, reasoning } = extractDelta(part);
        if (reasoning) send({ agent: persona.name, reasoning });
        if (delta) {
          if (replace && full) {
            // финальный полный текст — уже накоплен в full, не дублируем
          } else {
            if (replace) full = delta;
            else full += delta;
            send({ agent: persona.name, delta });
          }
        }
      }
    }
    return { agent: persona.name, text: full, ops: extractOps(full), model: useModel };
  };

  /** Пробуем выбранную модель, при отказе — бесплатную Pollinations. */
  const run = async (persona: { name: string; role: string }) => {
    try {
      return await attempt(persona, model);
    } catch (err) {
      if (isPollinations(model)) throw err;
      const fallback = 'pollinations/' + (POLLINATIONS_MODELS[0] ?? 'openai-fast');
      try {
        const res = await attempt(persona, fallback);
        return { ...res, fallback: fallback };
      } catch {
        throw err;
      }
    }
  };

  try {
    const results: { agent: string; text: string; ops: unknown[]; error?: string }[] = await Promise.all(
      personas.map((p) =>
        run(p).catch((err) => ({ agent: p.name, text: '', ops: [] as unknown[], error: (err as Error).message }))
      )
    );
    const ops: unknown[] = [];
    const seen = new Set<string>();
    for (const r of results) {
      for (const op of r.ops as any[]) {
        const id = op?.node?.id ?? op?.id;
        if (id && seen.has(id)) continue;
        if (id) seen.add(id);
        ops.push(op);
      }
    }
    const failures = results.filter((r) => r.error);
    const fallbacks = results.filter((r) => (r as { fallback?: string }).fallback).map((r) => (r as { fallback?: string }).fallback);
    // Пооперационно: клиент показывает курсоры агентов и применяет шаг за шагом
    for (const r of results) {
      for (const op of r.ops) {
        send({ agent: r.agent, op });
      }
    }
    send({
      done: true,
      ops,
      fallback: fallbacks[0] ?? null,
      agents: results.map((r) => ({ agent: r.agent, error: r.error })),
      ...(failures.length === results.length
        ? { error: failures[0].error, code: (failures[0] as { code?: number }).code }
        : {})
    });
  } catch (err) {
    send({ error: (err as Error).message });
  } finally {
    reply.raw.end();
  }
  return reply;
});

/**
 * Прокси картинок: некоторые серверы не отдают CORS, и браузер
 * не может прочитать их пиксели. Сервер скачивает картинку и отдаёт
 * её байтами — браузеру этого хватает.
 */
app.get('/api/image/proxy', { preHandler: requireAuth }, async (req: any, reply: any) => {
  const raw = String(req.query?.url ?? '').trim();
  if (!raw.startsWith('http://') && !raw.startsWith('https://')) {
    return reply.code(400).send({ error: 'нужен http-адрес картинки' });
  }
  try {
    const res = await fetch(raw);
    if (!res.ok) return reply.code(502).send({ error: 'картинка недоступна: ' + res.status });
    const type = res.headers.get('content-type') ?? '';
    if (!type.startsWith('image/')) {
      return reply.code(415).send({ error: 'это не картинка' });
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 20 * 1024 * 1024) {
      return reply.code(413).send({ error: 'картинка слишком большая' });
    }
    reply.header('content-type', type);
    reply.header('cache-control', 'private, max-age=3600');
    return reply.send(buf);
  } catch (err) {
    return reply.code(502).send({ error: 'не удалось скачать картинку' });
  }
});

app.post('/api/ai/image', { preHandler: requireAuth }, async (req: any, reply: any) => {
  const prompt = String(req.body?.prompt ?? '');
  if (!prompt) return reply.code(400).send({ error: 'prompt is required' });
  try {
    const url = await imageRequest(prompt, req.body?.aspectRatio ?? '1:1', req.body?.model);
    return { url };
  } catch (err) {
    return reply.code(502).send({ error: (err as Error).message });
  }
});

app.register(async (instance) => {
  instance.get('/bridge', { websocket: true }, (socket: any, req: any) => {
    const token = (req.query?.token as string) ?? '';
    const role = (req.query?.role as string) === 'agent' ? 'agent' : 'app';
    const payload = verifyToken(token);
    if (!payload) {
      socket.close(4401, 'unauthorized');
      return;
    }
    const client = { socket, userId: payload.uid, role: role as 'app' | 'agent' };
    registerClient(client);
    socket.send(JSON.stringify({ type: 'hello', role, userId: payload.uid }));
    socket.on('message', async (raw: unknown) => {
      let msg: any;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (msg.type === 'call' && client.role === 'agent') {
        try {
          const result = await callApp(client, client.userId, msg.tool, msg.args);
          socket.send(JSON.stringify({ type: 'result', id: msg.id, result }));
        } catch (err) {
          socket.send(JSON.stringify({ type: 'result', id: msg.id, error: (err as Error).message }));
        }
      }
      if (msg.type === 'result' && client.role === 'app') {
        routeResult(msg.id, msg.result, msg.error);
      }
    });
    socket.on('close', () => unregisterClient(client));
  });
});


/* ===== Локальная ИИ ===== */


/** Локальные маршруты: с этой машины — без токена, извне — только с токеном. */
async function requireLocal(req: any, reply: any): Promise<void> {
  // Смотрим настоящий адрес клиента: за туннелем он приходит в заголовке.
  if (isLoopbackIp(clientIp(req))) return;
  const user = authUser(req);
  if (!user) {
    reply.code(401).send({ error: 'unauthorized' });
    return;
  }
  // На личном сервере локальными моделями пользуется только владелец компьютера.
  if (isHostMode() && !isHostUser(user.id)) {
    reply.code(403).send({ error: 'Локальные модели доступны только владельцу этого компьютера' });
    return;
  }
  req.user = user;
}

/**
 * Пост Instagram по ссылке: сервер открывает oEmbed и картинку поста,
 * возвращает её data URL — браузеру остаётся разобрать пиксели.
 */
/* ===== Поиск информации (мини-чат и агент) ===== */

app.get('/api/web/search', { preHandler: requireLocal }, async (req: any, reply: any) => {
  const q = String(req.query?.q ?? req.query?.query ?? '').trim();
  if (!q) return reply.code(400).send({ error: 'нужен запрос q' });
  const count = Math.min(10, Math.max(1, Number(req.query?.count ?? 6) || 6));
  const fresh = req.query?.fresh === '1' || req.query?.fresh === 'true';
  const site = String(req.query?.site ?? '').trim().slice(0, 80);
  try {
    return await searchWeb(q, { count, fresh, site });
  } catch (err) {
    return reply.code(502).send({ error: (err as Error).message });
  }
});

app.get('/api/web/page', { preHandler: requireLocal }, async (req: any, reply: any) => {
  const url = String(req.query?.url ?? '').trim();
  if (!url) return reply.code(400).send({ error: 'нужен адрес url' });
  try {
    return await fetchPageText(url);
  } catch (err) {
    return reply.code(502).send({ error: (err as Error).message });
  }
});

app.get('/api/insta/post', { preHandler: requireLocal }, async (req: any, reply: any) => {
  const raw = String(req.query?.url ?? req.query?.link ?? '').trim();
  if (!raw) return reply.code(400).send({ error: 'нужна ссылка на пост Instagram' });
  const res = await fetchInstaPost(raw);
  if (!res.ok) return reply.code(422).send(res);
  reply.header('cache-control', 'private, max-age=300');
  return res;
});

app.get('/api/local/status', { preHandler: requireLocal }, async () => localStatus());

app.get('/api/local/jobs/:id', { preHandler: requireLocal }, async (req: any, reply: any) => {
  const job = getJob(String(req.params?.id ?? ''));
  if (!job) return reply.code(404).send({ error: 'нет такой задачи' });
  return job;
});

app.post('/api/local/model/:id/install', { preHandler: requireLocal }, async (req: any, reply: any) => {
  try {
    return installModelJob(String(req.params?.id ?? ''));
  } catch (err) {
    return reply.code(400).send({ error: (err as Error).message });
  }
});


app.get('/api/local/hf/search', { preHandler: requireLocal }, async (req: any, reply: any) => {
  try {
    const q = String(req.query?.q ?? '');
    const limit = Math.max(1, Math.min(50, Number(req.query?.limit) || 24));
    return { models: await searchHfModels(q, limit) };
  } catch (err) {
    return reply.code(502).send({ error: 'Hugging Face не ответил: ' + (err as Error).message });
  }
});

app.get('/api/local/hf/files', { preHandler: requireLocal }, async (req: any, reply: any) => {
  try {
    return await hfModelFiles(String(req.query?.repo ?? ''));
  } catch (err) {
    return reply.code(400).send({ error: (err as Error).message });
  }
});

app.post('/api/local/hf/install', { preHandler: requireLocal }, async (req: any, reply: any) => {
  try {
    return installHfModelJob(String(req.body?.repo ?? ''), String(req.body?.file ?? ''));
  } catch (err) {
    return reply.code(400).send({ error: (err as Error).message });
  }
});

app.post('/api/local/runtime/install', { preHandler: requireLocal }, async (req: any, reply: any) => {
  const raw = String(req.body?.variant ?? 'auto');
  if (!['auto', 'cpu', 'vulkan', 'cuda', 'metal'].includes(raw)) {
    return reply.code(400).send({ error: 'неизвестный вариант движка: ' + raw });
  }
  return installRuntimeJob(raw as RuntimeVariant | 'auto');
});

app.post('/api/local/serve', { preHandler: requireLocal }, async (req: any, reply: any) => {
  try {
    const rawCtx = req.body?.ctx;
    // без ctx или 'auto' — окно подбирается само; число — выбор человека
    const ctx = rawCtx === undefined || rawCtx === null || rawCtx === '' || rawCtx === 'auto' ? 'auto' : Number(rawCtx);
    if (ctx !== 'auto' && !Number.isFinite(ctx)) return reply.code(400).send({ error: 'непонятный размер контекстного окна' });
    return await serveModel(String(req.body?.file ?? ''), ctx);
  } catch (err) {
    return reply.code(400).send({ error: (err as Error).message });
  }
});

app.post('/api/local/stop', { preHandler: requireLocal }, async () => ({ ok: stopServing() }));

app.delete('/api/local/model', { preHandler: requireLocal }, async (req: any, reply: any) => {
  const file = String(req.query?.file ?? '');
  if (!file) return reply.code(400).send({ error: 'нужен файл модели' });
  return { ok: removeModel(file) };
});

app.post('/api/local/chat', { preHandler: requireLocal }, async (req: any, reply: any) => {
  const body = req.body ?? {};
  const file = String(body.model ?? '').replace(/^local\//, '');
  let target: { url: string; model: string };
  try {
    target = await resolveChatTarget(file);
  } catch (err) {
    return reply.code(503).send({ error: (err as Error).message });
  }
  // Шаблоны слабых локальных моделей (Gemma, Qwen и др.) требуют ровно одно
  // системное сообщение в начале — собираем его сами, чтобы движок не отвечал
  // «System message must be at the beginning».
  const messages = normalizeLocalMessages(
    Array.isArray(body.messages) ? (body.messages as { role: string; content: string | null | unknown[] }[]) : []
  );
  const toolsList = Array.isArray(body.tools) ? body.tools : [];
  const requested = Number(body.max_tokens ?? 4096);
  let maxTokens = Number.isFinite(requested) && requested > 0 ? requested : 4096;
  // Своё окно знаем только для модели, поднятой панелью: оставляем в окне место
  // под запрос, чтобы движок не отвечал exceed_context_size_error.
  const live = currentServing();
  if (live && live.ctx) {
    const promptTokens = estimateMessagesTokens(messages) + estimateToolsTokens(toolsList);
    const room = live.ctx - promptTokens - 64;
    if (room < 256) {
      return reply.code(400).send({
        error:
          'Запрос не помещается в контекст модели: ' +
          promptTokens +
          ' токенов при окне ' +
          live.ctx +
          '. Project Tor сжимает историю сам; если повторяется — выбери окно побольше в «Локальные модели».',
        code: 'context_overflow',
        promptTokens,
        ctx: live.ctx,
        reserve: contextReserve(live.ctx)
      });
    }
    maxTokens = Math.max(256, Math.min(maxTokens, room));
  }
  const payload: Record<string, unknown> = {
    model: target.model,
    messages,
    stream: true,
    max_tokens: maxTokens
  };
  // Пустой список инструментов не шлём: часть шаблонов на него спотыкается.
  if (toolsList.length) payload.tools = toolsList;
  let upstream: Response;
  try {
    upstream = await fetch(target.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload)
    });
  } catch (err) {
    return reply.code(502).send({ error: 'движок не отвечает: ' + (err as Error).message });
  }
  if (!upstream.ok || !upstream.body) {
    const text = await upstream.text().catch(() => '');
    const friendly = explainContextError(text);
    if (friendly) return reply.code(400).send({ error: friendly, code: 'context_overflow' });
    // Неподдерживаемый шаблон (tools / json_schema / системное сообщение):
    // клиент по коду local_need_text перейдёт на текстовый протокол с контрактом
    // инструментов — так слабая локальная модель всё равно сможет вызывать их.
    const problem = explainLocalEngineError(text);
    if (problem) {
      return reply.code(400).send({
        error: problem.message + ' Переключаюсь на текстовый протокол вызова инструментов.',
        code: problem.needsText ? 'local_need_text' : 'local_error',
        engine: text.slice(0, 400)
      });
    }
    return reply.code(502).send({ error: 'движок ответил ' + upstream.status + ' ' + text.slice(0, 200) });
  }
  reply.raw.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    connection: 'keep-alive',
    'access-control-allow-origin': '*'
  });
  const reader = upstream.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    reply.raw.write(Buffer.from(value));
  }
  reply.raw.end();
  return reply;
});


/* ===== Локальный голос звонка: синтез (Piper) и распознавание (Whisper) ===== */

app.get('/api/tts/status', { preHandler: requireLocal }, async () => await ttsStatus());

app.get('/api/tts/jobs/:id', { preHandler: requireLocal }, async (req: any, reply: any) => {
  const job = getTtsJob(String(req.params?.id ?? ''));
  if (!job) return reply.code(404).send({ error: 'нет такой задачи' });
  return job;
});

app.post('/api/tts/install', { preHandler: requireLocal }, async (req: any, reply: any) => {
  try {
    return installLocalTtsJob(String(req.body?.voice ?? ''), {
      runtime: req.body?.runtime ? String(req.body.runtime) : undefined,
      variant: req.body?.variant ? String(req.body.variant) : undefined
    });
  } catch (err) {
    return reply.code(400).send({ error: (err as Error).message });
  }
});

app.post('/api/tts/speak', { preHandler: requireLocal }, async (req: any, reply: any) => {
  try {
    const res = await speakLocal({
      text: String(req.body?.text ?? ''),
      voice: String(req.body?.voice ?? ''),
      speed: Number(req.body?.speed ?? 1)
    });
    reply.header('content-type', res.mime);
    reply.header('cache-control', 'no-store');
    return reply.send(res.audio);
  } catch (err) {
    return reply.code(400).send({ error: (err as Error).message });
  }
});

app.get('/api/stt/status', { preHandler: requireLocal }, async () => sttStatus());

app.get('/api/stt/jobs/:id', { preHandler: requireLocal }, async (req: any, reply: any) => {
  const job = getSttJob(String(req.params?.id ?? ''));
  if (!job) return reply.code(404).send({ error: 'нет такой задачи' });
  return job;
});

app.post('/api/stt/install', { preHandler: requireLocal }, async (req: any, reply: any) => {
  try {
    return installLocalSttJob(String(req.body?.model ?? ''), { gpu: req.body?.gpu === true });
  } catch (err) {
    return reply.code(400).send({ error: (err as Error).message });
  }
});

app.post('/api/stt/transcribe', { preHandler: requireLocal }, async (req: any, reply: any) => {
  try {
    return await transcribeLocal({
      audio: String(req.body?.audio ?? ''),
      model: String(req.body?.model ?? ''),
      language: String(req.body?.language ?? 'ru'),
      gpu: req.body?.gpu !== false
    });
  } catch (err) {
    return reply.code(400).send({ error: (err as Error).message });
  }
});

/* ===== Antigravity и Zed: бесплатные модели через их CLI и аккаунт ===== */

/* ===== Вырезание фона нейросетью ===== */

app.get('/api/matte/status', { preHandler: requireLocal }, async () => {
  await loadOrt();
  return matteState();
});

app.post('/api/matte', { preHandler: requireLocal, bodyLimit: 4 * 1024 * 1024 }, async (req: any, reply: any) => {
  try {
    const body = req.body as unknown;
    if (!Buffer.isBuffer(body)) return reply.code(400).send({ error: 'нужен двоичный буфер RGB' });
    const mask = await runMatte(body);
    return reply.header('content-type', 'application/octet-stream').send(Buffer.from(mask.buffer, mask.byteOffset, mask.byteLength));
  } catch (err) {
    return reply.code(503).send({ error: (err as Error).message });
  }
});

app.get('/api/bridge/status', { preHandler: requireLocal }, async (req: any) => {
  if (String(req.query?.refresh ?? '') === '1') resetBridgeCache();
  return bridgeStatus();
});

app.post('/api/bridge/chat', { preHandler: requireLocal }, async (req: any, reply: any) => {
  const body = req.body ?? {};
  const model = String(body.model ?? '');
  const provider = String(body.provider ?? '');
  const kind = provider === 'antigravity' || provider === 'zed'
    ? provider
    : model.startsWith('antigravity/')
      ? 'antigravity'
      : model.startsWith('zed/')
        ? 'zed'
        : '';
  if (!kind) return reply.code(400).send({ error: 'неизвестный провайдер моста' });
  const messages = Array.isArray(body.messages) ? body.messages : [];
  if (!messages.length) return reply.code(400).send({ error: 'messages are required' });
  const toolsList = Array.isArray(body.tools) ? body.tools : [];
  const requested = Number(body.max_tokens ?? 0);
  const controller = new AbortController();
  const onClose = () => controller.abort();
  req.raw.on('close', onClose);
  const res = await bridgeChat({
    provider: kind,
    model,
    messages,
    tools: toolsList,
    ...(Number.isFinite(requested) && requested > 0 ? { maxTokens: requested } : {}),
    signal: controller.signal
  });
  if (!res.ok) {
    req.raw.off('close', onClose);
    return reply.code(res.status).send({ error: res.error });
  }
  reply.raw.writeHead(200, SSE_HEADERS);
  if (res.initial) reply.raw.write(res.initial);
  try {
    for await (const chunk of res.stream) {
      if (!chunk) continue;
      reply.raw.write(chunk);
    }
  } catch (err) {
    reply.raw.write('data: ' + JSON.stringify({ error: { message: (err as Error).message } }) + '\n\n');
  }
  reply.raw.end();
  req.raw.off('close', onClose);
  return reply;
});

/* ===== Обновление приложения ===== */

app.get('/api/update/check', { preHandler: requireLocal }, async (_req: any, reply: any) => {
  try {
    const manifest = await fetchUpdateManifest();
    return { manifest, env: updateEnv() };
  } catch (err) {
    return reply.code(502).send({ error: (err as Error).message });
  }
});

app.post('/api/update/install', { preHandler: requireLocal }, async () => startUpdateInstallJob());

app.get('/api/update/jobs/:id', { preHandler: requireLocal }, async (req: any, reply: any) => {
  const job = getUpdateJob(String(req.params?.id ?? ''));
  if (!job) return reply.code(404).send({ error: 'нет такой задачи обновления' });
  return job;
});

app.setNotFoundHandler((req, reply) => {
  if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'not found' });
  const indexPath = resolve(staticRoot, 'index.html');
  if (existsSync(indexPath)) return reply.type('text/html').send(readFileSync(indexPath, 'utf8'));
  return reply.code(404).send({ error: 'not found' });
});

registerHost(app, db);
registerComputer(app);
registerGitHub(app, requireLocal);
registerHosting(app, requireLocal);
registerTelegram(app, requireLocal);
registerSandbox(app, requireLocal);
registerPlanner(app, requireLocal);
registerDrive(app, requireLocal);
registerThreadsMeta(app, requireLocal);
registerGoogle(app, requireLocal);
registerYandex(app, requireLocal);
registerVk(app, requireLocal);
registerTiktok(app, requireLocal);
registerIgMeta(app, requireLocal);
registerIgMessages(app, requireLocal);
registerIgComments(app, requireLocal);
registerIgInbox(app, requireLocal);
registerForum(app, db);
registerWorkspace(app);
app.addHook('onClose', async () => stopAllWorkspaceProcs());
process.on('exit', () => stopAllWorkspaceProcs());

await app.listen({ port: PORT, host: HOST });
app.log.info('panel server on ' + HOST + ':' + PORT);
