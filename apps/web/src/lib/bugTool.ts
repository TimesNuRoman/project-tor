/**
 * Инструмент агента «bugreport» — сообщить о найденном баге самого Project Tor
 * в GitHub issues проекта. Запросы идут через ghApi (токен владельца из
 * Интеграции → GitHub: личный сервер или браузер).
 *
 * Баги проектов пользователя сюда не попадают — их агент исправляет сам.
 * Перед созданием issue инструмент ищет похожие открытые и не плодит дубли,
 * дополняет отчёт окружением (сборка, ОС, раздел, время) и вырезает секреты.
 */
import { UPDATE_GITHUB_REPO, type ToolSchema } from '@panel/core';
import { ghApi, GH_NEED_SETUP } from './github';
import { isDesktopShell } from './desktopWin';

const REPO = UPDATE_GITHUB_REPO;
const MAX_PER_DAY = 6;
const DAY_MS = 24 * 60 * 60 * 1000;
const LS_CREATED = 'panel.bugreport.created.v1';

export const BUG_TOOL_SCHEMA: ToolSchema = {
  name: 'bugreport',
  description:
    'Сообщить о найденном баге самого Project Tor (интерфейс, редактор, сервер, агент, обновление, интеграции) в GitHub issues ' +
    REPO + '. Баги проекта пользователя не сюда — их исправляй сам. ' +
    'action: report (по умолчанию) — завести issue, перед этим ищет похожие открытые и не создаёт дубль; ' +
    'search — найти похожие issues; comment — дописать детали в существующую (issue). ' +
    'Нужны title и details; steps, expected, actual, area, logs — по возможности. Без секретов и личных данных.',
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', description: 'report | search | comment' },
      title: { type: 'string', description: 'Короткий заголовок бага: что именно не работает' },
      details: { type: 'string', description: 'Что случилось: что делал агент или пользователь и что пошло не так' },
      steps: { type: 'string', description: 'Как повторить: шаги с новой строки или через |' },
      expected: { type: 'string', description: 'Что должно было произойти' },
      actual: { type: 'string', description: 'Что произошло на самом деле' },
      area: { type: 'string', description: 'Область: интерфейс, редактор, сервер, агент, обновление, интеграции, другое' },
      logs: { type: 'string', description: 'Текст ошибки, лог или stack trace (секреты вырежутся)' },
      query: { type: 'string', description: 'Слова для поиска похожих issues (action=search)' },
      issue: { type: 'number', description: 'Номер существующей issue для comment' },
      force: { type: 'boolean', description: 'Завести новую issue, даже если есть похожая открытая' }
    },
    required: ['action']
  }
};

interface GhIssue {
  number: number;
  title: string;
  state?: string;
  html_url?: string;
  pull_request?: unknown;
}

function str(v: unknown): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return String(v);
  return '';
}

function oneLine(s: string): string {
  return String(s ?? '').replace(/\s+/g, ' ').trim();
}

function clip(s: string, n: number): string {
  const t = String(s ?? '').trim();
  return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t;
}

/* ---------------- секреты ---------------- */

const SECRET_RULES: [RegExp, string][] = [
  [/github_pat_[A-Za-z0-9_]+/g, 'github_pat_***'],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, 'ghp_***'],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer ***'],
  [/\bsk-[A-Za-z0-9_-]{16,}\b/g, 'sk-***'],
  [/\b\d{7,12}:[A-Za-z0-9_-]{30,}\b/g, 'bot-token-***'],
  [/(password|passwd|пароль|api[_-]?key|token|secret|секрет)(\s*[:=]\s*)(\S+)/gi, '$1$2***']
];

export function redactSecrets(raw: string): string {
  let s = String(raw ?? '');
  for (const [re, rep] of SECRET_RULES) s = s.replace(re, rep);
  return s;
}

/* ---------------- окружение ---------------- */

function osLabel(ua: string): string {
  if (/Windows NT 10\.0|Windows/.test(ua)) return 'Windows';
  if (/Mac OS X/.test(ua)) return 'macOS';
  if (/Android/.test(ua)) return 'Android';
  if (/iPhone|iPad/.test(ua)) return 'iOS';
  if (/Linux/.test(ua)) return 'Linux';
  return navigator.platform || 'неизвестно';
}

function browserLabel(ua: string): string {
  const edge = ua.match(/Edg\/([\d.]+)/);
  if (edge) return 'Edge ' + edge[1].split('.')[0];
  const chrome = ua.match(/Chrome\/([\d.]+)/);
  if (chrome) return 'Chrome ' + chrome[1].split('.')[0];
  const firefox = ua.match(/Firefox\/([\d.]+)/);
  if (firefox) return 'Firefox ' + firefox[1].split('.')[0];
  if (/Safari\//.test(ua)) return 'Safari';
  return '';
}

function envBlock(): string {
  const w = window as unknown as { __PANEL_BUILD?: string };
  const ua = navigator.userAgent || '';
  const build = w.__PANEL_BUILD ? '`' + w.__PANEL_BUILD + '`' : 'неизвестна';
  const kind = isDesktopShell() ? 'приложение (десктоп)' : 'браузерная версия';
  const br = browserLabel(ua);
  return [
    '- Project Tor: сборка ' + build + ' · ' + kind + (br ? ' · ' + br : ''),
    '- ОС: ' + osLabel(ua) + ' · окно ' + window.innerWidth + '×' + window.innerHeight + ' · язык ' + (navigator.language || '—'),
    '- Раздел: `' + (location.hash || '#/app/editor') + '`',
    '- Время: ' + new Date().toLocaleString('ru-RU')
  ].join('\n');
}

/* ---------------- текст отчёта ---------------- */

function numberedSteps(raw: string): string {
  const parts = raw.includes('\n') ? raw.split(/\r?\n/) : raw.split('|');
  const clean = parts.map((p) => p.replace(/^\s*(?:\d+[.)]|[-*])\s*/, '').trim()).filter(Boolean);
  if (!clean.length) return '';
  return clean.map((p, i) => i + 1 + '. ' + p).join('\n');
}

function buildSections(input: Record<string, unknown>): string {
  const details = clip(redactSecrets(str(input.details ?? input.description).trim()), 4000);
  const stepsRaw = redactSecrets(str(input.steps).trim());
  const expected = clip(redactSecrets(str(input.expected).trim()), 1200);
  const actual = clip(redactSecrets(str(input.actual).trim()), 1200);
  const area = clip(oneLine(redactSecrets(str(input.area))), 60);
  const logs = clip(redactSecrets(str(input.logs).trim()), 4000).replace(/```/g, '`\u200b``');
  const sections: string[] = [];
  sections.push('### Что случилось\n' + (details || '—') + (area ? '\n\n**Область:** ' + area : ''));
  const steps = stepsRaw ? numberedSteps(stepsRaw) : '';
  if (steps) sections.push('### Как повторить\n' + steps);
  if (expected) sections.push('### Ожидалось\n' + expected);
  if (actual) sections.push('### Фактически\n' + actual);
  if (logs) sections.push('### Лог или текст ошибки\n```text\n' + logs + '\n```');
  return sections.join('\n\n');
}

function buildBody(input: Record<string, unknown>, footer: string): string {
  return buildSections(input) + '\n\n### Среда\n' + envBlock() + '\n\n_' + footer + '_';
}

/* ---------------- история и дубли ---------------- */

interface CreatedBug {
  at: number;
  number?: number;
  url?: string;
  title: string;
}

function loadCreated(): CreatedBug[] {
  try {
    const arr = JSON.parse(localStorage.getItem(LS_CREATED) || '[]') as unknown;
    if (!Array.isArray(arr)) return [];
    return arr.filter(
      (x): x is CreatedBug =>
        !!x && typeof x === 'object' && typeof (x as CreatedBug).at === 'number' && typeof (x as CreatedBug).title === 'string'
    );
  } catch {
    return [];
  }
}

function saveCreated(list: CreatedBug[]): void {
  try {
    localStorage.setItem(LS_CREATED, JSON.stringify(list.slice(-50)));
  } catch {
    /* хранилище недоступно */
  }
}

const STOP = new Set([
  'это', 'как', 'при', 'для', 'или', 'если', 'уже', 'нет', 'все', 'еще', 'ещё', 'что', 'чтобы', 'тоже',
  'только', 'очень', 'после', 'перед', 'когда', 'есть', 'без', 'она', 'они', 'его', 'тут', 'там',
  'так', 'был', 'была', 'было', 'были', 'будет', 'может', 'нужно', 'надо', 'просто', 'app', 'project',
  'tor', 'баг', 'баги', 'ошибка', 'ошибки', 'проблема', 'issue', 'issues'
]);

function normTokens(s: string): string[] {
  const words = s
    .toLowerCase()
    .replace(/ё/g, 'е')
    .split(/[^a-zа-я0-9]+/i)
    .filter((w) => w.length >= 3 && !STOP.has(w));
  return [...new Set(words)];
}

function sameStem(a: string, b: string): boolean {
  if (a === b) return true;
  const n = Math.min(a.length, b.length, 5);
  return n >= 4 && a.slice(0, n) === b.slice(0, n);
}

/** Доля совпавших по корню слов заголовка (0..1). */
export function titleSimilarity(aTitle: string, bTitle: string): number {
  const a = normTokens(aTitle);
  const b = normTokens(bTitle);
  if (!a.length || !b.length) return 0;
  let hit = 0;
  for (const x of a) if (b.some((y) => sameStem(x, y))) hit++;
  return hit / Math.max(a.length, b.length);
}

const SIMILAR_THRESHOLD = 0.5;

/* ---------------- GitHub ---------------- */

let issueCache: { at: number; list: GhIssue[] } | null = null;
let labelsCache: { at: number; names: string[] } | null = null;

async function listOpenIssues(force = false): Promise<{ list: GhIssue[]; error?: string; needSetup?: boolean }> {
  if (!force && issueCache && Date.now() - issueCache.at < 60_000) return { list: issueCache.list };
  const r = await ghApi('/repos/' + REPO + '/issues', {
    query: { state: 'open', per_page: 100, sort: 'created', direction: 'desc' }
  });
  if (r.needSetup) return { list: [], needSetup: true };
  if (!r.ok || !Array.isArray(r.data)) {
    return { list: [], error: r.error ?? 'GitHub ответил кодом ' + r.status };
  }
  const list = (r.data as GhIssue[]).filter((i) => i && !i.pull_request && typeof i.number === 'number');
  issueCache = { at: Date.now(), list };
  return { list };
}

async function bugLabels(): Promise<string[]> {
  if (labelsCache && Date.now() - labelsCache.at < 10 * 60_000) return labelsCache.names;
  const r = await ghApi('/repos/' + REPO + '/labels', { query: { per_page: 100 } });
  if (!r.ok || !Array.isArray(r.data)) return labelsCache?.names ?? [];
  const names = (r.data as { name?: string }[]).map((l) => String(l?.name ?? '')).filter(Boolean);
  const pick = names.filter((n) => n.toLowerCase() === 'bug').slice(0, 1);
  labelsCache = { at: Date.now(), names: pick };
  return pick;
}

function isForce(v: unknown): boolean {
  return v === true || v === 'true' || v === 1 || v === '1';
}

function findSimilar(list: GhIssue[], title: string): { issue: GhIssue; score: number } | null {
  let best: { issue: GhIssue; score: number } | null = null;
  for (const issue of list) {
    const score = titleSimilarity(title, String(issue.title || ''));
    if (!best || score > best.score) best = { issue, score };
  }
  return best;
}

function issueLine(i: GhIssue): string {
  return '#' + i.number + ' [' + (i.state || 'open') + '] ' + i.title + (i.html_url ? ' — ' + i.html_url : '');
}

/* ---------------- действия ---------------- */

async function reportBug(input: Record<string, unknown>): Promise<string> {
  const detailsRaw = str(input.details ?? input.description).trim();
  let title = clip(oneLine(redactSecrets(str(input.title))), 120);
  if (!title && detailsRaw) {
    const firstLine = oneLine(redactSecrets(detailsRaw)).split(/[.!?](\s|$)/)[0] || '';
    title = clip(firstLine, 120);
  }
  if (!title) return 'Укажи title — коротко, что не работает, и details — что случилось.';
  if (!detailsRaw) return 'Опиши в details, что случилось: что делал агент или пользователь и что пошло не так.';

  const created = loadCreated();
  const now = Date.now();
  const recent = created.filter((c) => now - c.at < DAY_MS);
  const sameDay = recent.find((c) => titleSimilarity(c.title, title) >= 0.7);
  if (sameDay) {
    return (
      'Такой баг уже заводился сегодня' +
      (sameDay.number ? ': #' + sameDay.number + (sameDay.url ? ' — ' + sameDay.url : '') : '') +
      '. Новую issue не создаю — если появились новые детали, допиши их: action=comment, issue=' +
      (sameDay.number ?? '') +
      '.'
    );
  }
  if (recent.length >= MAX_PER_DAY) {
    return (
      'За последние сутки уже заведено ' + recent.length + ' issue — больше не завожу, чтобы не спамить. ' +
      'Скажи пользователю, что багов набралось много и стоит разобрать уже заведённые: ' +
      recent.slice(-3).map((c) => c.url || c.title).join(', ') + '.'
    );
  }

  const listed = await listOpenIssues(true);
  if (listed.needSetup) return GH_NEED_SETUP;
  if (listed.error) return 'Не удалось проверить, есть ли уже такая issue: ' + listed.error;
  if (!isForce(input.force)) {
    const best = findSimilar(listed.list, title);
    if (best && best.score >= SIMILAR_THRESHOLD) {
      return (
        'Похожая issue уже открыта: ' + issueLine(best.issue) +
        '. Новую не создавал. Если есть новые детали — action=comment, issue=' + best.issue.number +
        '; если это всё-таки другой баг — повтори report с force=true.'
      );
    }
  }

  const body = buildBody(input, 'Отчёт составлен агентом Project Tor (инструмент bugreport).');
  const labels = await bugLabels();
  const r = await ghApi('/repos/' + REPO + '/issues', {
    method: 'POST',
    body: { title, body, ...(labels.length ? { labels } : {}) }
  });
  if (r.needSetup) return GH_NEED_SETUP;
  if (!r.ok) {
    if (r.status === 404 || r.status === 410) {
      return 'В репозитории ' + REPO + ' нельзя завести issue (issues отключены или репозиторий недоступен): ' + (r.error ?? 'код ' + r.status);
    }
    if (r.status === 403) {
      return (
        'GitHub не дал создать issue — у токена нет прав на issues в ' + REPO +
        '. Скажи пользователю переподключить GitHub в Интеграции → GitHub (нужно право repo или Issues: write).'
      );
    }
    return 'Не удалось создать issue: ' + (r.error ?? 'код ' + r.status);
  }
  const data = (r.data ?? {}) as { number?: number; html_url?: string };
  const num = Number(data.number) || 0;
  const url = String(data.html_url || (num ? 'https://github.com/' + REPO + '/issues/' + num : ''));
  recent.push({ at: now, ...(num ? { number: num } : {}), ...(url ? { url } : {}), title });
  saveCreated(recent);
  if (issueCache && num) {
    issueCache.list = [{ number: num, title, state: 'open', ...(url ? { html_url: url } : {}) }, ...issueCache.list];
  }
  return (
    'Issue #' + num + ' создана: ' + url + ' — «' + title + '». ' +
    'Коротко скажи пользователю, что нашёл баг и завёл issue (со ссылкой), и продолжай задачу.'
  );
}

function searchTerms(raw: string): string {
  const words = normTokens(raw).slice(0, 8);
  const list = words.length ? words : oneLine(raw).split(/\s+/).filter(Boolean).slice(0, 6);
  return list.map((w) => (/^[a-zа-я0-9]+$/i.test(w) ? w : '"' + w.replace(/"/g, '') + '"')).join(' OR ');
}

async function searchBugs(input: Record<string, unknown>): Promise<string> {
  const q = oneLine(str(input.query ?? input.title));
  if (!q) return 'Напиши query — слова для поиска issues.';
  const terms = searchTerms(q);
  const r = await ghApi('/search/issues', {
    query: { q: 'repo:' + REPO + ' is:issue ' + terms, per_page: 10 }
  });
  if (r.needSetup) return GH_NEED_SETUP;
  let items: GhIssue[] = [];
  if (r.ok && r.data && typeof r.data === 'object') {
    const arr = (r.data as { items?: unknown }).items;
    if (Array.isArray(arr)) items = (arr as GhIssue[]).slice(0, 10);
  }
  if (!items.length) {
    const listed = await listOpenIssues();
    if (listed.needSetup) return GH_NEED_SETUP;
    items = listed.list.filter((i) => titleSimilarity(q, String(i.title || '')) >= 0.34).slice(0, 10);
  }
  if (!items.length) {
    return 'По запросу «' + clip(q, 80) + '» issues в ' + REPO + ' не нашлось — можно заводить новую (action=report).';
  }
  return (
    'Найденные issues (' + items.length + '):\n' +
    items.map(issueLine).join('\n') +
    '\nЕсли это тот же баг — допиши детали: action=comment, issue=N.'
  );
}

async function commentBug(input: Record<string, unknown>): Promise<string> {
  const num = Math.round(Number(input.issue));
  if (!Number.isFinite(num) || num <= 0) return 'Укажи issue — номер существующей issue (например, issue=12).';
  const details = str(input.details ?? input.text ?? input.description).trim();
  if (!details && !str(input.logs).trim()) return 'Напиши в details, что добавить к issue #' + num + '.';
  const body = buildBody(input, 'Дополнено агентом Project Tor (инструмент bugreport).');
  const r = await ghApi('/repos/' + REPO + '/issues/' + num + '/comments', { method: 'POST', body: { body } });
  if (r.needSetup) return GH_NEED_SETUP;
  if (!r.ok) {
    if (r.status === 404 || r.status === 410) {
      return 'Issue #' + num + ' не найдена или в репозитории нельзя комментировать (issues отключены).';
    }
    return 'Не удалось добавить комментарий в issue #' + num + ': ' + (r.error ?? 'код ' + r.status);
  }
  const data = (r.data ?? {}) as { html_url?: string };
  const url = String(data.html_url || 'https://github.com/' + REPO + '/issues/' + num);
  return 'Комментарий добавлен в issue #' + num + ': ' + url + '.';
}

/** Выполняет действие инструмента bugreport и возвращает текст для агента. */
export async function runBugAction(action: string, input: Record<string, unknown>): Promise<string> {
  const act = (action || 'report').trim().toLowerCase();
  try {
    if (act === 'search' || act === 'find' || act === 'list') return await searchBugs(input);
    if (act === 'comment' || act === 'add') return await commentBug(input);
    if (act === 'report' || act === 'create' || act === 'issue') return await reportBug(input);
    return 'Неизвестное действие bugreport: ' + act + ' (можно: report | search | comment).';
  } catch (e) {
    const msg = String((e as Error)?.message || e);
    if (/GitHub не подключён/.test(msg)) return GH_NEED_SETUP;
    return 'Баг-репорт не отправился: ' + msg;
  }
}
