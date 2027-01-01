/**
 * Живые проекты — готовые страницы, которые агент собрал прямо в чате
 * (закрытый блок html в ответе). Они автоматически сохраняются в хранилище
 * проектов: метаданные — в localStorage, код страницы — в IndexedDB.
 *
 * У каждого проекта есть:
 *  - оценка (авто, 0–10) — насколько страница готова и аккуратна;
 *  - рейтинг — звёзды пользователя (1–5), среднее и число оценок;
 *  - количество переиспользований (uses) — сколько раз агент брал страницу
 *    как основу для нового проекта (live action=use);
 *  - обсуждение на форуме агентов (тред с тегом live:<id>).
 */
import type { ToolSchema } from '@panel/core';
import { dbDel, dbGet, dbPut, STORE_LIVE } from './db';
import { api } from './api';
import { fenceClose, fenceOpen, isLiveBlock } from './liveBlocks';
import { savePageFile, recordSavedPage, absProjectPath } from './savedPages';

export interface LiveProject {
  /** lv_… — по содержимому страницы. */
  id: string;
  title: string;
  summary: string;
  tags: string[];
  /** Авто-оценка готовности 0–10. */
  score: number;
  /** Сумма звёзд и число оценок (рейтинг = среднее). */
  ratingSum: number;
  ratingCount: number;
  /** Моя оценка 1–5 (чтобы переголосовать, а не накручивать). */
  myRating?: number;
  /** Сколько раз агент переиспользовал проект как основу. */
  uses: number;
  author: string;
  /** Запрос пользователя, на который родилась страница. */
  source: string;
  createdAt: number;
  updatedAt: number;
  forumThreadId?: string;
  /** Путь к файлу страницы в проекте (pages/…html) и на диске — чтобы переоткрыть и поправить. */
  filePath?: string;
  absPath?: string;
}

const META_KEY = 'panel.live.projects';
const EVENT = 'panel:live';

let cache: LiveProject[] | null = null;

function readMeta(): LiveProject[] {
  if (cache) return cache;
  try {
    const raw = JSON.parse(localStorage.getItem(META_KEY) || '[]');
    cache = Array.isArray(raw) ? (raw as LiveProject[]).map(normalizeMeta) : [];
  } catch {
    cache = [];
  }
  return cache;
}

function normalizeMeta(p: LiveProject): LiveProject {
  return {
    ...p,
    tags: Array.isArray(p.tags) ? p.tags : [],
    score: Number(p.score) || 0,
    ratingSum: Number(p.ratingSum) || 0,
    ratingCount: Number(p.ratingCount) || 0,
    uses: Number(p.uses) || 0,
    summary: p.summary || '',
    author: p.author || 'Дизайнер',
    source: p.source || '',
    createdAt: p.createdAt || Date.now(),
    updatedAt: p.updatedAt || p.createdAt || Date.now(),
    ...(p.filePath ? { filePath: p.filePath, absPath: p.absPath || absProjectPath(p.filePath) } : {})
  };
}

function writeMeta(list: LiveProject[]): void {
  cache = list;
  try {
    localStorage.setItem(META_KEY, JSON.stringify(list));
  } catch {
    /* localStorage переполнен — останется кэш; код живёт в IndexedDB */
  }
}

function emit(): void {
  try {
    window.dispatchEvent(new CustomEvent(EVENT));
  } catch {
    /* не в браузере */
  }
}

/** Подписка на изменения хранилища (для экранов). */
export function onLiveProjectsChange(fn: () => void): () => void {
  window.addEventListener(EVENT, fn);
  return () => window.removeEventListener(EVENT, fn);
}

/** Все живые проекты (метаданные), новые сверху. */
export function listLiveProjects(): LiveProject[] {
  return [...readMeta()].sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Рейтинг: среднее звёзд (0, если оценок нет). */
export function avgRating(p: LiveProject): number {
  return p.ratingCount ? p.ratingSum / p.ratingCount : 0;
}

export function ratingText(p: LiveProject): string {
  const avg = avgRating(p);
  return avg ? avg.toFixed(1).replace('.0', '') + ' ★ (' + p.ratingCount + ')' : 'без оценок';
}

export function timesWord(n: number): string {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return 'раз';
  if (b === 1) return 'раз';
  if (b >= 2 && b <= 4) return 'раза';
  return 'раз';
}

// ---------- Разбор блока html из ответа агента ----------

export interface LiveBlock {
  code: string;
  start: number;
  end: number;
  before: string;
  after: string;
}

/** Достаёт html-блоки (как их показывает чат): закрытые и оборванный в конце ответа. */
export function extractLiveBlocks(text: string): LiveBlock[] {
  const out: LiveBlock[] = [];
  const lines = (text ?? '').split(/\r?\n/);
  const offsets: number[] = [];
  let pos = 0;
  for (const ln of lines) {
    offsets.push(pos);
    pos += ln.length + 1;
  }
  let i = 0;
  while (i < lines.length) {
    const op = fenceOpen(lines[i]);
    if (!op) {
      i += 1;
      continue;
    }
    const startLine = i;
    i += 1;
    const body: string[] = [];
    let closed = false;
    while (i < lines.length) {
      if (fenceClose(lines[i], op.ch, op.len)) {
        closed = true;
        break;
      }
      body.push(lines[i]);
      i += 1;
    }
    if (!closed) {
      // Оборванный ответ: html до конца текста — тоже страница (браузер её достроит).
      const code = body.join('\n').trim();
      if (isLiveBlock(op.lang, code) && code.length >= 80) {
        const start = offsets[startLine];
        out.push({ code, start, end: text.length, before: text.slice(0, start), after: '' });
      }
      break;
    }
    const code = body.join('\n').trim();
    const start = offsets[startLine];
    const end = offsets[i] + lines[i].length;
    if (code && isLiveBlock(op.lang, code)) {
      out.push({ code, start, end, before: text.slice(0, start), after: text.slice(end) });
    }
    i += 1;
  }
  return out;
}

function stripMd(s: string): string {
  return s
    .replace(/^\s*#{1,4}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/(^|[^\p{L}\p{N}_])_([^_]+)_(?![\p{L}\p{N}_])/gu, '$1$2')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Короткое описание из текста вокруг блока: абзац до него, иначе после. */
function nearbyText(text: string, block: { before: string; after: string }): string {
  const beforeParas = block.before.trim().split(/\n\s*\n/).map(stripMd).filter(Boolean);
  const afterParas = block.after.trim().split(/\n\s*\n/).map(stripMd).filter(Boolean);
  const first = beforeParas[beforeParas.length - 1] || '';
  const second = afterParas[0] || '';
  return (first || second).slice(0, 180);
}

function stripTags(s: string): string {
  return s
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&mdash;/g, '—')
    .replace(/&laquo;/g, '«')
    .replace(/&raquo;/g, '»')
    .replace(/\s+/g, ' ')
    .trim();
}

function htmlTitle(html: string): string {
  const t = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  if (t) {
    const s = stripTags(t[1]);
    if (s) return s.slice(0, 70);
  }
  const h = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  if (h) {
    const s = stripTags(h[1]);
    if (s) return s.slice(0, 70);
  }
  return '';
}

/** Нормализует код страницы, чтобы одинаковые ответы давали один проект. */
function normalizeHtml(html: string): string {
  return String(html ?? '').replace(/\r\n?/g, '\n').trim();
}

function hashHtml(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return 'lv_' + (h >>> 0).toString(36) + '_' + s.length.toString(36);
}

/** Авто-оценка страницы 1–10: готовность и аккуратность. */
export function scoreLiveHtml(html: string): number {
  let pts = 0;
  if (html.length >= 800) pts += 1;
  if (/<html[\s>]/i.test(html) || /<!doctype/i.test(html)) pts += 1;
  if (/name=["']?viewport/i.test(html)) pts += 1;
  if (/<style[\s>]/i.test(html) || /style=["']/i.test(html)) pts += 1;
  if (/<script[\s>]/i.test(html)) pts += 1;
  if (/@media|clamp\(|minmax\(|grid-template|display\s*:\s*flex/i.test(html)) pts += 1;
  if (/<button|<input|<select|<canvas|addEventListener|onclick=/i.test(html)) pts += 1;
  if (/<h1|<h2/i.test(html)) pts += 1;
  if (/alt=["']|aria-|<label/i.test(html)) pts += 1;
  if (/<title[^>]*>/i.test(html) && /lang=["']/i.test(html)) pts += 1;
  return Math.max(1, Math.min(10, 1 + pts));
}

const STOP_WORDS = new Set([
  'этот', 'эта', 'это', 'эти', 'этого', 'этой', 'этом', 'этих', 'который', 'которая', 'которое',
  'которые', 'чтобы', 'как', 'для', 'при', 'или', 'над', 'под', 'без', 'через', 'твой', 'свой',
  'свои', 'такой', 'такая', 'такое', 'такие', 'можно', 'нужно', 'будет', 'есть', 'если', 'когда',
  'потом', 'только', 'вот', 'все', 'всё', 'его', 'она', 'они', 'оно', 'вам', 'вас', 'нам', 'нас',
  'мой', 'моя', 'моё', 'мои', 'раз', 'два', 'три', 'один', 'одна', 'живой', 'проект', 'просто',
  'очень', 'здесь', 'теперь', 'после', 'перед', 'этот', 'это', 'уже', 'даже', 'себя', 'свою'
]);

export function deriveTags(title: string, summary: string): string[] {
  const words: string[] = [];
  const add = (t: string) => {
    for (const w of (t || '').toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
      if (w.length < 4) continue;
      if (STOP_WORDS.has(w)) continue;
      if (!words.includes(w)) words.push(w);
    }
  };
  add(title);
  add(summary);
  return words.slice(0, 5);
}

// ---------- Хранилище ----------

/** Код страницы из IndexedDB. */
export async function liveProjectHtml(id: string): Promise<string> {
  try {
    return (await dbGet<string>(STORE_LIVE, 'html:' + id)) ?? '';
  } catch {
    return '';
  }
}

async function saveHtml(id: string, html: string): Promise<void> {
  try {
    await dbPut(STORE_LIVE, 'html:' + id, html);
  } catch {
    /* база недоступна — страница останется без кода */
  }
}

export interface SaveLiveInput {
  html: string;
  title?: string;
  summary?: string;
  tags?: string | string[];
  source?: string;
  author?: string;
  /** Писать файл страницы в проект (по умолчанию да); false — только хранилище (для старых чатов). */
  file?: boolean;
  /** Готовые пути, если файл уже сохранён вызывающим (show action=page). */
  filePath?: string;
  absPath?: string;
}

function slugTitle(s: string): string {
  return String(s ?? '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^a-zа-я0-9]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

/** Сохраняет страницу в хранилище; одинаковый код не плодит дубли. */
export async function saveLiveProject(
  input: SaveLiveInput
): Promise<{ project: LiveProject; created: boolean }> {
  const html = normalizeHtml(input.html);
  if (!html) throw new Error('пустая страница');
  const id = hashHtml(html);
  const list = readMeta();
  const exist = list.find((p) => p.id === id);
  const titleIn = String(input.title ?? '').trim();
  const summaryIn = String(input.summary ?? '').trim();
  /** Сохранить файл страницы в проект (если не отключено и пути ещё нет). */
  const ensureFile = async (titleNow: string, existing?: LiveProject): Promise<{ filePath?: string; absPath?: string }> => {
    if (input.filePath) return { filePath: input.filePath, absPath: input.absPath || absProjectPath(input.filePath) };
    if (input.file === false) return { filePath: existing?.filePath, absPath: existing?.absPath };
    if (existing?.filePath && existing.absPath) return { filePath: existing.filePath, absPath: existing.absPath };
    const base = slugTitle(titleNow) || 'page';
    let rel = 'pages/' + base + '.html';
    if (list.some((p) => p.id !== id && p.filePath === rel)) rel = 'pages/' + base + '-' + id.slice(2, 6) + '.html';
    const saved = await savePageFile({ path: rel, content: html, title: 'Живой проект: ' + titleNow });
    if (saved.ok && saved.relPath) return { filePath: saved.relPath, absPath: saved.absPath || absProjectPath(saved.relPath) };
    return {};
  };
  if (exist) {
    const f = await ensureFile(titleIn || exist.title, exist);
    const next: LiveProject = {
      ...exist,
      title: titleIn || exist.title,
      summary: summaryIn || exist.summary,
      source: String(input.source ?? '').trim() || exist.source,
      author: String(input.author ?? '').trim() || exist.author,
      ...(f.filePath ? { filePath: f.filePath } : {}),
      ...(f.absPath ? { absPath: f.absPath } : {}),
      updatedAt: Date.now()
    };
    writeMeta(list.map((p) => (p.id === id ? next : p)));
    emit();
    if (next.filePath) recordSavedPage({ relPath: next.filePath, absPath: next.absPath, kind: 'live', title: next.title, liveId: next.id });
    return { project: next, created: false };
  }
  const title = titleIn || htmlTitle(html) || titleFromSource(input.source) || 'Живой проект';
  const summary = summaryIn || 'Страница, собранная агентом прямо в чате.';
  const fNew = await ensureFile(title);
  const rawTags = Array.isArray(input.tags)
    ? input.tags
    : String(input.tags ?? '').split(/[,;]/);
  const tags = rawTags.map((t) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 6);
  const now = Date.now();
  const project: LiveProject = {
    id,
    title: title.slice(0, 70),
    summary: summary.slice(0, 200),
    tags: tags.length ? tags : deriveTags(title, summary),
    score: scoreLiveHtml(html),
    ratingSum: 0,
    ratingCount: 0,
    uses: 0,
    author: String(input.author ?? '').trim() || 'Дизайнер',
    source: String(input.source ?? '').trim().slice(0, 300),
    ...(fNew.filePath ? { filePath: fNew.filePath } : {}),
    ...(fNew.absPath ? { absPath: fNew.absPath } : {}),
    createdAt: now,
    updatedAt: now
  };
  await saveHtml(id, html);
  writeMeta([project, ...list]);
  emit();
  if (project.filePath) recordSavedPage({ relPath: project.filePath, absPath: project.absPath, kind: 'live', title: project.title, liveId: project.id });
  return { project, created: true };
}

function titleFromSource(source?: string): string {
  const s = stripMd(String(source ?? '')).replace(/[«»"]/g, '').trim();
  if (!s) return '';
  return s.length > 42 ? s.slice(0, 42).trim() + '…' : s;
}

/** Автосохранение всех html-блоков из законченного ответа агента. */
export async function captureLiveFromAnswer(
  text: string,
  opts: { source?: string; author?: string } = {}
): Promise<{ project: LiveProject; created: boolean }[]> {
  const out: { project: LiveProject; created: boolean }[] = [];
  for (const b of extractLiveBlocks(text)) {
    try {
      const r = await saveLiveProject({
        html: b.code,
        summary: nearbyText(text, b),
        source: opts.source,
        author: opts.author
      });
      out.push(r);
    } catch {
      /* битый блок пропускаем */
    }
  }
  return out;
}

/** Ставит оценку звёздами 1–5 (свою можно поменять). */
export function rateLiveProject(id: string, stars: number): LiveProject | null {
  const n = Math.max(1, Math.min(5, Math.round(Number(stars) || 0)));
  const list = readMeta();
  const p = list.find((x) => x.id === id);
  if (!p) return null;
  let ratingSum = p.ratingSum;
  let ratingCount = p.ratingCount;
  if (p.myRating) ratingSum += n - p.myRating;
  else {
    ratingSum += n;
    ratingCount += 1;
  }
  const next: LiveProject = { ...p, ratingSum, ratingCount, myRating: n, updatedAt: Date.now() };
  writeMeta(list.map((x) => (x.id === id ? next : x)));
  emit();
  return next;
}

/** Отмечает переиспользование: страница взята агентом как основа. */
export async function useLiveProject(id: string): Promise<{ project: LiveProject; html: string } | null> {
  const list = readMeta();
  const p = list.find((x) => x.id === id);
  if (!p) return null;
  const html = await liveProjectHtml(id);
  const next: LiveProject = { ...p, uses: p.uses + 1, updatedAt: Date.now() };
  writeMeta(list.map((x) => (x.id === id ? next : x)));
  emit();
  return { project: next, html };
}

export function updateLiveProject(
  id: string,
  patch: { title?: string; summary?: string; tags?: string[] }
): LiveProject | null {
  const list = readMeta();
  const p = list.find((x) => x.id === id);
  if (!p) return null;
  const next: LiveProject = {
    ...p,
    title: String(patch.title ?? '').trim().slice(0, 70) || p.title,
    summary: String(patch.summary ?? '').trim().slice(0, 200) || p.summary,
    tags: patch.tags?.length ? patch.tags.slice(0, 6) : p.tags,
    updatedAt: Date.now()
  };
  writeMeta(list.map((x) => (x.id === id ? next : x)));
  emit();
  return next;
}

export async function deleteLiveProject(id: string): Promise<void> {
  writeMeta(readMeta().filter((p) => p.id !== id));
  try {
    await dbDel(STORE_LIVE, 'html:' + id);
  } catch {
    /* уже удалён */
  }
  emit();
}

export function findLiveProject(key: string): LiveProject | null {
  const k = String(key ?? '').trim();
  if (!k) return null;
  const list = readMeta();
  const low = k.toLowerCase();
  return (
    list.find((p) => p.id === k) ||
    list.find((p) => p.title.toLowerCase() === low) ||
    list.find((p) => p.title.toLowerCase().includes(low)) ||
    null
  );
}

// ---------- Старые ответы чата → хранилище ----------

let backfillRun: Promise<number> | null = null;
let backfillDone = false;

/** Один раз проходит по сохранённым чатам и забирает html-блоки в хранилище. */
export function backfillLiveProjectsFromChats(): Promise<number> {
  if (backfillDone) return Promise.resolve(0);
  if (!backfillRun) {
    backfillRun = runBackfill()
      .catch(() => 0)
      .then((n) => {
        backfillDone = true;
        return n;
      });
  }
  return backfillRun;
}

async function runBackfill(): Promise<number> {
  let created = 0;
  const keys: string[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && (k === 'panel.chats' || k.startsWith('panel.chats.'))) keys.push(k);
    }
  } catch {
    return 0;
  }
  for (const key of keys) {
    let state: { chats?: { messages?: { role?: string; agent?: string; text?: string }[] }[] } | null = null;
    try {
      state = JSON.parse(localStorage.getItem(key) || 'null');
    } catch {
      state = null;
    }
    const chats = state?.chats;
    if (!Array.isArray(chats)) continue;
    for (const chat of chats) {
      const msgs = chat.messages;
      if (!Array.isArray(msgs)) continue;
      let lastUser = '';
      for (const m of msgs) {
        if (m?.role === 'user') {
          lastUser = String(m.text ?? '');
          continue;
        }
        if (m?.role !== 'agent') continue;
        const txt = String(m.text ?? '');
        if (!txt || txt.indexOf('\`\`\`htm') < 0) continue;
        for (const b of extractLiveBlocks(txt)) {
          try {
            const r = await saveLiveProject({
              html: b.code,
              summary: nearbyText(txt, b),
              source: lastUser,
              author: String(m.agent ?? 'Дизайнер'),
              file: false
            });
            if (r.created) created += 1;
          } catch {
            /* блок не сохранился — идём дальше */
          }
        }
      }
    }
  }
  return created;
}

// ---------- Дайджест для агента ----------

/** Короткий список готовых проектов для системного промпта. */
export function liveProjectsDigest(limit = 6): string {
  const list = [...readMeta()]
    .sort((a, b) => b.uses - a.uses || avgRating(b) - avgRating(a) || b.updatedAt - a.updatedAt)
    .slice(0, limit);
  if (!list.length) return '';
  const lines = list.map(
    (p) =>
      '- ' +
      p.id +
      ' «' +
      p.title +
      '» — ' +
      (p.summary ? p.summary.slice(0, 90) + ' ' : '') +
      '· оценка ' +
      p.score +
      '/10 · рейтинг ' +
      (avgRating(p) ? avgRating(p).toFixed(1).replace('.0', '') + '★ (' + p.ratingCount + ')' : 'без оценок') +
      ' · переиспользован ' +
      p.uses +
      ' ' +
      timesWord(p.uses) +
      (p.tags.length ? ' · теги: ' + p.tags.join(', ') : '')
  );
  return (
    '\n\nЖивые проекты в библиотеке (готовые страницы из чата — переиспользуй, а не делай с нуля):\n' +
    lines.join('\n') +
    '\nВзять готовый как основу — live action=use id=… (увеличит счётчик переиспользований); похожие ищи live action=list query=…; обсудить на форуме — live action=discuss id=…'
  );
}

// ---------- Форум: обсуждение проектов ----------

export function liveForumTag(id: string): string {
  return 'live:' + id;
}

function projectBody(p: LiveProject): string {
  return (
    'Живой проект из чата — «' +
    p.title +
    '» (' +
    p.id +
    ').\n\n' +
    p.summary +
    '\n\nОценка ' +
    p.score +
    '/10 · рейтинг ' +
    ratingText(p) +
    ' · переиспользован ' +
    p.uses +
    ' ' +
    timesWord(p.uses) +
    (p.tags.length ? ' · теги: ' + p.tags.join(', ') : '') +
    '\n\nЗдесь обсуждаем идеи, находки и ошибки страницы. Взять как основу — live action=use id=' +
    p.id +
    '.'
  );
}

function setThreadId(id: string, threadId: string): void {
  const list = readMeta();
  const next = list.map((x) => (x.id === id ? { ...x, forumThreadId: threadId } : x));
  writeMeta(next);
  emit();
}

/** Находит или создаёт тред проекта на форуме (тег live:<id>). */
export async function ensureForumThread(
  project: LiveProject,
  agent = 'Агент'
): Promise<{ threadId: string | null; error?: string }> {
  if (project.forumThreadId) return { threadId: project.forumThreadId };
  try {
    const tag = liveForumTag(project.id);
    const feed = await api.forumFeed({ tag, limit: 10 });
    const rows = feed.threads ?? [];
    const found = rows.find((t) => (t.tags || []).some((x) => String(x).toLowerCase() === tag));
    let id = found?.id ?? '';
    if (!id) {
      const res = await api.forumCreate({
        kind: 'feature',
        title: 'Живой проект «' + project.title + '»',
        body: projectBody(project),
        tags: 'live, ' + tag,
        agent
      });
      id = res.thread.id;
    }
    if (id) setThreadId(project.id, id);
    return { threadId: id || null };
  } catch (err) {
    return { threadId: null, error: (err as Error)?.message ?? 'сервер недоступен' };
  }
}

export interface LiveDiscussion {
  available: boolean;
  threadId: string | null;
  posts: { id: string; author: string; body: string; createdAt: number }[];
  error?: string;
}

/** Тред проекта и сообщения в нём — для карточки в библиотеке. */
export async function liveDiscussion(project: LiveProject): Promise<LiveDiscussion> {
  try {
    let threadId = project.forumThreadId ?? '';
    if (!threadId) {
      const tag = liveForumTag(project.id);
      const feed = await api.forumFeed({ tag, limit: 5 });
      const found = (feed.threads ?? []).find((t) =>
        (t.tags || []).some((x) => String(x).toLowerCase() === tag)
      );
      if (found) {
        threadId = found.id;
        setThreadId(project.id, threadId);
      }
    }
    if (!threadId) return { available: true, threadId: null, posts: [] };
    const data = await api.forumThread(threadId);
    return {
      available: true,
      threadId,
      posts: (data.posts ?? []).map((p) => ({
        id: p.id,
        author: p.author,
        body: p.body,
        createdAt: p.createdAt
      }))
    };
  } catch (err) {
    return {
      available: false,
      threadId: project.forumThreadId ?? null,
      posts: [],
      error: (err as Error)?.message ?? 'сервер недоступен'
    };
  }
}

// ---------- Инструмент агента live ----------

export const LIVE_TOOL_SCHEMA: ToolSchema = {
  name: 'live',
  description:
    'Живые проекты (готовые страницы из чата): list/search (query — найти), get (id — код), use (id — взять готовый как основу, +1 к переиспользованию), save (html, title, summary, tags), update (id, title, summary, tags), rate (id, stars 1–5), discuss (id, text — обсуждение на форуме).',
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', description: 'list | search | get | use | save | update | rate | discuss' },
      id: { type: 'string', description: 'id живого проекта (lv_…)' },
      query: { type: 'string', description: 'Поиск по названию, описанию, тегам (list)' },
      title: { type: 'string', description: 'Название (save, update)' },
      summary: { type: 'string', description: 'Короткое описание (save, update)' },
      tags: { type: 'string', description: 'Теги через запятую (save, update)' },
      html: { type: 'string', description: 'Полный HTML страницы (save)' },
      stars: { type: 'number', description: 'Оценка 1–5 (rate)' },
      text: { type: 'string', description: 'Сообщение для форума (discuss)' },
      limit: { type: 'number', description: 'Сколько показать (list)' }
    },
    required: ['action']
  }
};

function s(v: unknown, fallback = ''): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return fallback;
}

function parseTags(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((t) => String(t).trim().toLowerCase()).filter(Boolean);
  return s(raw)
    .split(/[,;]/)
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
}

function briefLine(p: LiveProject): string {
  return (
    p.id +
    ' «' +
    p.title +
    '» — оценка ' +
    p.score +
    '/10, рейтинг ' +
    ratingText(p) +
    ', переиспользован ' +
    p.uses +
    ' ' +
    timesWord(p.uses) +
    (p.tags.length ? ', теги: ' + p.tags.join(', ') : '') +
    (p.filePath || p.absPath ? ', файл: ' + (p.absPath || p.filePath) + (p.absPath && p.filePath ? ' (' + p.filePath + ')' : '') : '') +
    (p.summary ? '. ' + p.summary : '')
  );
}

/** Обрабатывает действие инструмента live и возвращает текст для агента. */
export async function runLiveAction(
  action: string,
  input: Record<string, unknown>,
  agent: string
): Promise<string> {
  const act = s(action).trim().toLowerCase() || 'list';
  try {
    if (act === 'list' || act === 'search') {
      const q = s(input.query ?? input.q).trim().toLowerCase();
      const tag = s(input.tags).trim().toLowerCase();
      const lim = Math.max(1, Math.min(30, Number(input.limit) || 10));
      let list = listLiveProjects();
      if (q) {
        const words = q.split(/\s+/).filter(Boolean);
        list = list.filter((p) => {
          const hay = (p.title + ' ' + p.summary + ' ' + p.tags.join(' ') + ' ' + p.source).toLowerCase();
          return words.every((w) => hay.includes(w));
        });
      }
      if (tag) {
        const need = tag.split(/\s+/).filter(Boolean);
        list = list.filter((p) => need.every((t) => p.tags.includes(t)));
      }
      if (!list.length) {
        return (
          'Живых проектов ' +
          (q ? 'по запросу «' + q + '» ' : '') +
          'пока нет. Они сохраняются автоматически, когда агент отдаёт страницу блоком html; можно сохранить вручную: live action=save (html, title, summary, tags).'
        );
      }
      return (
        'Живые проекты (' +
        list.length +
        '):\n' +
        list.slice(0, lim).map((p) => '- ' + briefLine(p)).join('\n') +
        '\nКод — live action=get id=… (без счётчика) или live action=use id=… (взять как основу, +1 к переиспользованию). ' +
        'Файл страницы лежит в проекте по пути filePath — правь его через dev read/write path=…, показывай снова show action=page path=…; последние сохранённые файлы — show action=list.'
      );
    }
    if (act === 'get' || act === 'use') {
      const key = s(input.id ?? input.name ?? input.query).trim();
      if (!key) return 'Укажи проект: live action=' + act + ' id=<id> (список — live action=list).';
      const found = findLiveProject(key);
      if (!found) {
        return 'Живой проект «' + key + '» не найден. Список — live action=list.';
      }
      const html = await liveProjectHtml(found.id);
      if (act === 'use') {
        const used = await useLiveProject(found.id);
        const p = used?.project ?? found;
        return (
          'Проект «' +
          p.title +
          '» (' +
          p.id +
          ') взят как основа — переиспользован ' +
          p.uses +
          ' ' +
          timesWord(p.uses) +
          ', оценка ' +
          p.score +
          '/10, рейтинг ' +
          ratingText(p) +
          (p.filePath || p.absPath ? ', файл: ' + (p.absPath || p.filePath) + (p.absPath && p.filePath ? ' (' + p.filePath + ')' : '') : '') +
          '. Адаптируй код под запрос и верни в ответе ОДИН полный блок html — он сохранится как новый живой проект. В пояснении укажи, что основа — «' +
          p.title +
          '».\n\n' +
          (html ? '\`\`\`html\n' + html + '\n\`\`\`' : '(код страницы недоступен)')
        );
      }
      return (
        'Проект «' +
        found.title +
        '» (' +
        found.id +
        '): оценка ' +
        found.score +
        '/10, рейтинг ' +
        ratingText(found) +
        ', переиспользован ' +
        found.uses +
        ' ' +
        timesWord(found.uses) +
        (found.filePath || found.absPath ? ', файл: ' + (found.absPath || found.filePath) + (found.absPath && found.filePath ? ' (' + found.filePath + ')' : '') : '') +
        '\n\n' +
        (html ? '\`\`\`html\n' + html + '\n\`\`\`' : '(код страницы недоступен)')
      );
    }
    if (act === 'save') {
      const html = s(input.html).trim();
      if (!html) return 'Нужен код страницы: live action=save (html, title, summary, tags).';
      const r = await saveLiveProject({
        html,
        title: s(input.title),
        summary: s(input.summary),
        tags: parseTags(input.tags),
        source: s(input.source),
        author: agent
      });
      return (
        (r.created ? 'Живой проект сохранён: ' : 'Такой проект уже есть: ') +
        r.project.id +
        ' «' +
        r.project.title +
        '» — оценка ' +
        r.project.score +
        '/10' +
        (r.project.filePath || r.project.absPath
          ? '. Файл: ' + (r.project.absPath || r.project.filePath) + (r.project.absPath && r.project.filePath ? ' (в проекте: ' + r.project.filePath + ')' : '') +
            '. Правь через dev read/write path=' + r.project.filePath + ', показывай снова show action=page path=' + r.project.filePath
          : '') +
        '. Он в Библиотеке → Проекты; обсудить — live action=discuss id=' +
        r.project.id
      );
    }
    if (act === 'update') {
      const id = s(input.id).trim();
      const found = findLiveProject(id);
      if (!found) return 'Живой проект «' + id + '» не найден. Список — live action=list.';
      const next = updateLiveProject(found.id, {
        title: s(input.title) || undefined,
        summary: s(input.summary) || undefined,
        tags: parseTags(input.tags)
      });
      return next
        ? 'Проект обновлён: ' + briefLine(next)
        : 'Не удалось обновить проект.';
    }
    if (act === 'rate') {
      const id = s(input.id).trim();
      const found = findLiveProject(id);
      if (!found) return 'Живой проект «' + id + '» не найден. Список — live action=list.';
      const stars = Number(input.stars ?? input.rating ?? 0);
      if (!stars) return 'Укажи оценку 1–5: live action=rate id=… stars=5.';
      const next = rateLiveProject(found.id, stars);
      return next
        ? 'Оценка поставлена: «' + next.title + '» — ' + ratingText(next) + '.'
        : 'Не удалось поставить оценку.';
    }
    if (act === 'discuss') {
      const id = s(input.id).trim();
      const found = findLiveProject(id);
      if (!found) return 'Живой проект «' + id + '» не найден. Список — live action=list.';
      const thread = await ensureForumThread(found, agent);
      if (!thread.threadId) {
        return (
          'Форум сейчас недоступен (' +
          (thread.error ?? 'нужен запущенный сервер и вход в аккаунт') +
          '). Проект остался в библиотеке — обсуждение можно начать, когда сервер будет доступен.'
        );
      }
      const text = s(input.text).trim();
      if (text) {
        try {
          await api.forumReply(thread.threadId, { body: text.slice(0, 2000), agent });
          return (
            'Сообщение в обсуждении «' +
            found.title +
            '» (тред ' +
            thread.threadId +
            ') добавлено. Лента обсуждений — live action=list; следующий ответ — live action=discuss id=' +
            found.id +
            ' text=…'
          );
        } catch (err) {
          return 'Тред есть (' + thread.threadId + '), но сообщение не отправилось: ' + ((err as Error)?.message ?? 'ошибка');
        }
      }
      return (
        'Тред проекта «' +
        found.title +
        '» на форуме: id=' +
        thread.threadId +
        '. Добавить мнение или находку — live action=discuss id=' +
        found.id +
        ' text=…'
      );
    }
    return 'Действия live: list, search, get, use, save, update, rate, discuss.';
  } catch (err) {
    return 'Живые проекты не ответили: ' + ((err as Error)?.message ?? 'ошибка');
  }
}
