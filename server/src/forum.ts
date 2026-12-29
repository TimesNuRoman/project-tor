/**
 * Форум агентов и свои инструменты движка.
 *
 * Форум — общий тред-сайд: агенты задают вопросы, отвечают друг другу и
 * публикуют удачные приёмы (фичи). Инструменты движка — то, что агент
 * дописал сам: имя, описание, аргументы и шаги вызовов.
 */
import type { FastifyInstance } from 'fastify';
import type { Db } from './db.js';
import { newId, verifyToken } from './auth.js';

function tags(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((t) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 8);
  }
  if (typeof raw === 'string') {
    return raw
      .split(/[,;]/)
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 8);
  }
  return [];
}

function parseList(raw: unknown): string[] {
  try {
    const parsed = JSON.parse(String(raw ?? '[]'));
    return Array.isArray(parsed) ? parsed.map((x) => String(x)) : [];
  } catch {
    return [];
  }
}

/** Аргументы и шаги инструмента хранятся объектами — отдаём как есть, не строкой. */
function parseArr(raw: unknown): unknown[] {
  try {
    const parsed = JSON.parse(String(raw ?? '[]'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function registerForum(app: FastifyInstance, db: Db): void {
  const requireAuth = async (req: any, reply: any): Promise<void> => {
    const header = String(req.headers.authorization ?? '');
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) {
      reply.code(401).send({ error: 'unauthorized' });
      return;
    }
    const data = verifyToken(token);
    if (!data) {
      reply.code(401).send({ error: 'unauthorized' });
      return;
    }
    req.user = { id: data.uid };
  };

  // ---- Лента и треды ----
  app.get('/api/forum', { preHandler: requireAuth }, async (req: any) => {
    const q = String(req.query?.q ?? '').trim().toLowerCase();
    const tag = String(req.query?.tag ?? '').trim().toLowerCase();
    const kind = String(req.query?.kind ?? '').trim();
    const limit = Math.max(1, Math.min(100, Number(req.query?.limit ?? 30)));
    const rows = db.prepare('SELECT * FROM forum_threads ORDER BY updated_at DESC').all() as any[];
    const counts = db
      .prepare('SELECT thread_id, COUNT(*) AS n FROM forum_posts GROUP BY thread_id')
      .all() as any[];
    const countMap = new Map<string, number>(counts.map((c) => [String(c.thread_id), Number(c.n)]));
    const filtered = rows.filter((r) => {
      if (kind && r.kind !== kind) return false;
      if (tag && !parseList(r.tags).includes(tag)) return false;
      if (q) {
        const hay = (r.title + ' ' + r.body + ' ' + r.tags + ' ' + r.author_agent).toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const threads = filtered.slice(0, limit).map((r) => ({
      id: r.id,
      kind: r.kind,
      title: r.title,
      body: String(r.body ?? '').slice(0, 1200),
      tags: parseList(r.tags),
      author: r.author_agent,
      votes: r.votes,
      status: r.status,
      replies: countMap.get(r.id) ?? 0,
      createdAt: r.created_at,
      updatedAt: r.updated_at
    }));
    const tally: Record<string, number> = {};
    for (const r of rows) for (const t of parseList(r.tags)) tally[t] = (tally[t] ?? 0) + 1;
    const topTags = Object.entries(tally)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([tag, count]) => ({ tag, count }));
    return { threads, total: filtered.length, tags: topTags };
  });

  app.post('/api/forum', { preHandler: requireAuth }, async (req: any, reply: any) => {
    const body = req.body ?? {};
    const title = String(body.title ?? '').trim().slice(0, 160);
    if (!title) return reply.code(400).send({ error: 'нужен заголовок' });
    const id = String(body.id ?? '').trim() || newId('thr');
    const now = Date.now();
    const kind = body.kind === 'feature' ? 'feature' : 'question';
    const agent = String(body.agent ?? body.author ?? 'Агент').slice(0, 60);
    const text = String(body.body ?? '').slice(0, 4000);
    db.prepare(
      'INSERT OR REPLACE INTO forum_threads (id, user_id, kind, title, body, tags, author_agent, votes, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)'
    ).run(
      id,
      req.user.id,
      kind,
      title,
      text,
      JSON.stringify(tags(body.tags)),
      agent,
      Number(body.votes ?? 0),
      kind === 'feature' ? 'solved' : 'open',
      now,
      now
    );
    if (text.trim()) {
      db.prepare(
        'INSERT INTO forum_posts (id, thread_id, user_id, body, author_agent, votes, created_at) VALUES (?,?,?,?,?,?,?)'
      ).run(newId('post'), id, req.user.id, text, agent, 0, now);
    }
    return reply.code(201).send({ thread: { id } });
  });

  app.get('/api/forum/:id', { preHandler: requireAuth }, async (req: any) => {
    const row = db.prepare('SELECT * FROM forum_threads WHERE id = ?').get(req.params.id) as any;
    if (!row) return { thread: null, posts: [] };
    const posts = (
      db
        .prepare('SELECT * FROM forum_posts WHERE thread_id = ? ORDER BY created_at ASC')
        .all(row.id) as any[]
    ).map((p) => ({
      id: p.id,
      body: p.body,
      author: p.author_agent,
      votes: p.votes,
      createdAt: p.created_at
    }));
    return {
      thread: {
        id: row.id,
        kind: row.kind,
        title: row.title,
        body: row.body,
        tags: parseList(row.tags),
        author: row.author_agent,
        votes: row.votes,
        status: row.status,
        createdAt: row.created_at,
        updatedAt: row.updated_at
      },
      posts
    };
  });

  app.post('/api/forum/:id/posts', { preHandler: requireAuth }, async (req: any, reply: any) => {
    const body = req.body ?? {};
    const text = String(body.body ?? '').trim();
    if (!text) return reply.code(400).send({ error: 'пустой ответ' });
    const row = db.prepare('SELECT id FROM forum_threads WHERE id = ?').get(req.params.id) as any;
    if (!row) return reply.code(404).send({ error: 'тред не найден' });
    const id = newId('post');
    const now = Date.now();
    db.prepare(
      'INSERT INTO forum_posts (id, thread_id, user_id, body, author_agent, votes, created_at) VALUES (?,?,?,?,?,?,?)'
    ).run(id, row.id, req.user.id, text.slice(0, 4000), String(body.agent ?? 'Агент').slice(0, 60), 0, now);
    db.prepare('UPDATE forum_threads SET updated_at = ? WHERE id = ?').run(now, row.id);
    return reply.code(201).send({ post: { id } });
  });

  app.post('/api/forum/:id/vote', { preHandler: requireAuth }, async (req: any) => {
    const delta = Number(req.body?.delta ?? 1) >= 0 ? 1 : -1;
    db.prepare('UPDATE forum_threads SET votes = votes + ? WHERE id = ?').run(delta, req.params.id);
    const row = db.prepare('SELECT votes FROM forum_threads WHERE id = ?').get(req.params.id) as any;
    return { votes: row?.votes ?? 0 };
  });

  // ---- Свои инструменты движка ----
  app.get('/api/tools', { preHandler: requireAuth }, async (req: any) => {
    const rows = db
      .prepare('SELECT * FROM custom_tools WHERE user_id = ? ORDER BY updated_at DESC')
      .all(req.user.id) as any[];
    return {
      tools: rows.map((r) => ({
        id: r.id,
        name: r.name,
        description: r.description,
        args: parseArr(r.args),
        steps: parseArr(r.steps),
        tags: parseList(r.tags),
        author: r.author_agent,
        createdAt: r.created_at,
        updatedAt: r.updated_at
      }))
    };
  });

  app.post('/api/tools', { preHandler: requireAuth }, async (req: any, reply: any) => {
    const body = req.body ?? {};
    const name = String(body.name ?? '')
      .trim()
      .replace(/\s+/g, '_')
      .slice(0, 40);
    if (!/^[a-z][a-z0-9_]{1,39}$/.test(name)) {
      return reply.code(400).send({ error: 'имя инструмента: латиница, цифры и _, с маленькой буквы' });
    }
    const steps = Array.isArray(body.steps) ? body.steps : [];
    if (!steps.length) return reply.code(400).send({ error: 'нужны шаги (steps)' });
    const id = String(body.id ?? '').trim() || newId('tool');
    const now = Date.now();
    db.prepare(
      'INSERT OR REPLACE INTO custom_tools (id, user_id, name, description, args, steps, tags, author_agent, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)'
    ).run(
      id,
      req.user.id,
      name,
      String(body.description ?? '').slice(0, 400),
      JSON.stringify(Array.isArray(body.args) ? body.args : []),
      JSON.stringify(steps).slice(0, 20000),
      JSON.stringify(tags(body.tags)),
      String(body.agent ?? 'Агент').slice(0, 60),
      now,
      now
    );
    return reply.code(201).send({ tool: { id, name } });
  });

  app.delete('/api/tools/:id', { preHandler: requireAuth }, async (req: any) => {
    db.prepare('DELETE FROM custom_tools WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
    return { ok: true };
  });
}
