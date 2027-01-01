/**
 * Инструмент агента «dev» — среда разработки Project Tor: проект как дерево
 * файлов, история шагов с откатом, терминал, тесты, git и долгие процессы на
 * сервере. Если в папке проекта на диске сервера уже есть файлы (клон
 * репозитория, файлы агента), чтение/запись/поиск идут прямо по диску —
 * это и есть проект. Иначе dev работает с проектом редактора («Макет») и
 * переносит правки на диск. Живёт вне TOOLS/toolContract(): отдельная схема
 * (как kit, browser, live), поэтому контракт ядра не растёт.
 */
import {
  wsDiff,
  wsDiffStat,
  wsFindDefinition,
  wsFindReferences,
  wsGrep,
  wsProjectMap,
  wsTree,
  type ToolSchema
} from '@panel/core';
import { awaitDevPush, useDevStudio } from './devStudio';
import { mapNoteCommand, scheduleMapSync } from './projectMap';
import { wsServerExec, wsServerFs, wsServerGit, wsServerProc, wsServerSecretDel, wsServerSecretSet, wsServerSecrets, wsServerTest, wsServerTree } from './wsApi';
import { digestConsoleSummary } from './consoleLog';

export const DEV_TOOL_SCHEMA: ToolSchema = {
  name: 'dev',
  description:
    'Среда разработки на сервере: проект как дерево файлов (HTML/CSS/JS, модули, package.json, любой репозиторий), история шагов с откатом, терминал и тесты, git. ' +
    'Если в папке проекта на диске сервера есть файлы — все действия идут с ней напрямую: путь к папке виден в where, files, exec и в каждом ответе на write. ' +
    'Действия: where (где лежит проект на диске); files; find/glob (pattern — маска или часть пути: *.tsx, src/**/*.ts, component); read (path, offset?, limit?, numbers? — файл целиком, кусок строк или с номерами); write (path, content, title?); ' +
    'replace (path, old, new, all? — одна замена, или edits: [{old, new, all?}, …] — несколько замен в файле за один вызов, атомарно); mkdir (path); delete (path); move (path, to); ' +
    'search (query, regex?, path?, glob? — фильтр файлов, caseSensitive?, context? — строки до/после); refs (name — где используется); def (name — определение); map (структура, импорты, точки входа); ' +
    'lint (проверка кода: на диске — npm run lint, иначе tsc); typecheck (tsc --noEmit, tsconfig? или path?); ' +
    'history; undo; redo; rollback (cursor — на какой шаг перемотать, 0 — пусто); preview (сборка страницы); ' +
    'exec (cmd, timeoutMs? — команда в терминале папки проекта, код возврата и вывод); test (прогон тестов списком); ' +
    'git (op: status|add|clone|init|diff|log|show|commit|branches|checkout|reset|push|pull|fetch|stash; url? для clone; message?; path?; branch?; limit? для log; stage:false — не делать add -A перед commit; rebase? для pull; sub: save|pop|list|drop для stash); ' +
    'proc (op: start|list|logs|stop|restart, cmd? — долгий процесс вроде dev-сервера); reload (перечитать папку проекта с сервера); ' +
    'secrets (имена переменных окружения проекта); secret_set (name, value); secret_del (name). ' +
    'Каждая правка файла в проекте редактора — отдельный шаг истории с откатом.',
  input_schema: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        description: 'where | files | find | glob | read | write | replace | mkdir | delete | move | search | refs | def | map | lint | typecheck | history | undo | redo | rollback | preview | exec | test | git | proc | reload | secrets | secret_set | secret_del'
      },
      path: { type: 'string', description: 'Путь файла или папки в проекте (например src/main.js)' },
      content: { type: 'string', description: 'Полное содержимое файла для write' },
      old: { type: 'string', description: 'Что заменить (replace)' },
      new: { type: 'string', description: 'На что заменить (replace)' },
      all: { type: 'boolean', description: 'replace: заменить все вхождения' },
      title: { type: 'string', description: 'Название шага истории' },
      to: { type: 'string', description: 'Новый путь для move' },
      query: { type: 'string', description: 'Строка поиска (search) или часть пути (find)' },
      pattern: { type: 'string', description: 'Маска файлов или часть пути (find/glob): *.tsx, src/**/*.ts, component' },
      glob: { type: 'string', description: 'Фильтр файлов через запятую (search): *.ts,*.tsx или src/**/*.ts' },
      context: { type: 'number', description: 'search: сколько строк до и после совпадения показать (0–5)' },
      caseSensitive: { type: 'boolean', description: 'search: учитывать регистр' },
      regex: { type: 'boolean', description: 'search: искать регулярным выражением' },
      edits: {
        type: 'array',
        description: 'replace: несколько замен в одном файле [{old, new, all?}] — применяются по порядку, атомарно',
        items: { type: 'object' }
      },
      numbers: { type: 'boolean', description: 'read: показать номера строк' },
      name: { type: 'string', description: 'Имя функции/переменной (refs, def)' },
      cursor: { type: 'number', description: 'Позиция истории для rollback: 0 — до первого шага' },
      cmd: { type: 'string', description: 'Команда терминала (exec) или долгого процесса (proc start)' },
      timeoutMs: { type: 'number', description: 'Лимит времени команды, мс (exec)' },
      op: { type: 'string', description: 'Действие git (status|add|clone|init|diff|log|show|commit|branches|checkout|reset|push|pull|fetch|stash) или proc (start|list|logs|stop|restart)' },
      sub: { type: 'string', description: 'git stash: save | pop | apply | drop | list' },
      stage: { type: 'boolean', description: 'git commit: false — не делать add -A (закоммитить только добавленное через add)' },
      rebase: { type: 'boolean', description: 'git pull: true — pull --rebase вместо --ff-only' },
      url: { type: 'string', description: 'Адрес репозитория для git op=clone (https://…, git@…, ssh://…)' },
      message: { type: 'string', description: 'Сообщение коммита (git commit)' },
      branch: { type: 'string', description: 'Имя ветки (git checkout)' },
      create: { type: 'boolean', description: 'git checkout: создать ветку' },
      rev: { type: 'string', description: 'Точка отката (git reset)' },
      id: { type: 'string', description: 'id процесса (proc logs/stop)' },
      lines: { type: 'number', description: 'Сколько строк логов показать (proc logs)' },
      offset: { type: 'number', description: 'read: с какой строки начать (0 — с начала)' },
      limit: { type: 'number', description: 'read: сколько строк вернуть (по умолчанию — все)' }
    },
    required: ['action']
  }
};

const clip = (s: string, n: number): string =>
  s.length > n ? s.slice(0, n) + '\n… (ещё ' + (s.length - n) + ' симв.)' : s;

const num = (v: unknown, def: number, min: number, max: number): number => {
  const n = Number(v);
  if (!Number.isFinite(n)) return def;
  return Math.max(min, Math.min(max, Math.trunc(n)));
};

const errText = (e: unknown): string => String((e as Error)?.message || e || 'ошибка').slice(0, 300);

let lastOfflineAt = 0;

async function ensureServer(): Promise<string | null> {
  let st = useDevStudio.getState();
  if (st.server === 'on') return null;
  if (Date.now() - lastOfflineAt < 15000) {
    return (
      'Сервер не подключён: ' +
      (st.serverMsg || 'терминал, тесты и git работают через локальный сервер Project Tor (на компьютере он поднимается сам, для веба — npm start в папке server).')
    );
  }
  await st.connectServer();
  st = useDevStudio.getState();
  if (st.server === 'on') return null;
  lastOfflineAt = Date.now();
  return (
    'Сервер не подключён: ' +
    (st.serverMsg || 'терминал, тесты и git работают через локальный сервер Project Tor (на компьютере он поднимается сам, для веба — npm start в папке server).')
  );
}

/** Подключиться к серверу, если ещё не подключены (нужно веткам для чтения scope с диска). */
export async function ensureDevServer(): Promise<string | null> {
  return ensureServer();
}

/** Серверный режим: в папке проекта на диске сервера уже есть файлы. */
function remoteMode(): boolean {
  const s = useDevStudio.getState();
  return s.server === 'on' && s.remote;
}

/** Попробовать подключиться (если ещё не подключены): вдруг на диске уже есть проект. */
async function connectQuietly(): Promise<void> {
  const s = useDevStudio.getState();
  if (s.server === 'on') return;
  await ensureServer();
}

function onDisk(path: string): string {
  const dir = useDevStudio.getState().dir.replace(/[\\/]+$/, '');
  return dir ? dir + '/' + path.replace(/^\/+/, '') : path;
}

function filesText(): string {
  const st = useDevStudio.getState();
  const rows = wsTree(st.project);
  const files = Object.values(st.project.entries).filter((e) => e.kind === 'file').length;
  const lines = rows.slice(0, 200).map((r) => '  '.repeat(r.depth) + r.name + (r.dir ? '/' : ' (' + r.size + ' Б)'));
  return (
    'Проект редактора «' + st.project.name + '»: файлов ' + files + ', записей ' + rows.length + (rows.length > 200 ? ' (показаны первые 200)' : '') + '\n' +
    lines.join('\n')
  );
}

function countOccurrences(text: string, sub: string): number {
  if (!sub) return 0;
  let n = 0;
  let i = text.indexOf(sub);
  while (i >= 0) {
    n++;
    i = text.indexOf(sub, i + sub.length);
  }
  return n;
}

/* ---------------- серверный режим: файлы на диске ---------------- */

async function remoteFiles(): Promise<string> {
  const st = useDevStudio.getState();
  try {
    const tree = await wsServerTree(st.pid);
    const entries = Array.isArray(tree?.entries) ? tree.entries : [];
    const dir = String(tree?.dir || st.dir);
    const files = entries.filter((e) => !e.dir);
    const rows = entries.slice(0, 300).map((e) => (e.dir ? e.path + '/' : e.path + ' (' + e.size + ' Б)'));
    return (
      'Проект на диске сервера: ' + dir + ' — файлов ' + files.length + ', всего записей ' + entries.length +
      (entries.length > 300 ? ' (показаны первые 300)' : '') +
      (rows.length ? '\n' + rows.join('\n') : '\n(папка пуста)') +
      '\nread/write/replace/mkdir/delete/move/search и exec работают с этой папкой напрямую.'
    );
  } catch (e) {
    return 'Не удалось прочитать папку проекта с сервера: ' + errText(e);
  }
}

type SearchMatch = { path: string; line: number; text: string; before?: string[]; after?: string[] };

function fmtMatches(matches: SearchMatch[], head: string, ctx: number): string {
  const lines: string[] = [];
  for (const m of matches) {
    if (ctx && (m.before?.length || m.after?.length)) {
      lines.push(m.path + ':' + m.line + ':');
      for (let i = 0; i < (m.before?.length ?? 0); i++) {
        lines.push('  ' + (m.line - (m.before!.length - i)) + ' | ' + String(m.before![i]).slice(0, 200));
      }
      lines.push('> ' + m.line + ' | ' + String(m.text ?? '').slice(0, 200));
      for (let i = 0; i < (m.after?.length ?? 0); i++) {
        lines.push('  ' + (m.line + 1 + i) + ' | ' + String(m.after![i]).slice(0, 200));
      }
    } else {
      lines.push(m.path + ':' + m.line + ': ' + String(m.text ?? '').slice(0, 200));
    }
  }
  return head + (lines.length ? '\n' + lines.join('\n') : '');
}

async function remoteSearch(
  q: string,
  regex: boolean,
  path: string,
  limit: number,
  opts: { glob?: string; caseSensitive?: boolean; context?: number } = {}
): Promise<string> {
  const st = useDevStudio.getState();
  try {
    const r = await wsServerFsSafe(st.pid, {
      op: 'search',
      query: q,
      regex,
      limit,
      ...(path ? { path } : {}),
      ...(opts.glob ? { glob: opts.glob } : {}),
      ...(opts.caseSensitive ? { caseSensitive: true } : {}),
      ...(opts.context ? { context: opts.context } : {})
    });
    const matches = Array.isArray(r.matches) ? (r.matches as SearchMatch[]) : [];
    if (!matches.length) {
      return (
        'По проекту ничего не найдено: ' + q +
        (opts.glob ? ' (маска ' + opts.glob + ')' : '') +
        ' (файлов просмотрено ' + (Number(r.scanned) || 0) + ').'
      );
    }
    return fmtMatches(
      matches.slice(0, 80),
      'Найдено ' + matches.length + (r.truncated ? '+' : '') + ' в папке проекта на диске (' + (Number(r.scanned) || 0) + ' файлов):',
      opts.context || 0
    );
  } catch (e) {
    return 'Поиск на сервере не удался: ' + errText(e);
  }
}

/* ---------------- поиск файлов по маске (find/glob) ---------------- */

function globMaskRe(glob: string): RegExp | null {
  const g = String(glob ?? '').trim();
  if (!g) return null;
  let re = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*') {
      if (g[i + 1] === '*') {
        re += '.*';
        i++;
        if (g[i + 1] === '/') i++;
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else re += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp('^' + re + '$', 'i');
}

function matchGlobMask(mask: string, path: string): boolean {
  const masks = mask.split(',').map((x) => x.trim()).filter(Boolean);
  if (!masks.length) return true;
  const base = path.split('/').pop() ?? path;
  return masks.some((m) => {
    const re = globMaskRe(m);
    if (!re) return true;
    return re.test(path) || (!m.includes('/') && re.test(base));
  });
}

function findInProject(project: { entries: Record<string, { kind: string; content?: string }> }, maskOrPart: string, limit: number): string {
  const m = maskOrPart.trim();
  if (!m) return 'Нужен pattern — маска или часть пути (например *.tsx или src/**/*.ts).';
  const isGlob = /[*?]/.test(m);
  const re = isGlob ? globMaskRe(m) : null;
  const low = m.toLowerCase();
  const out: string[] = [];
  let total = 0;
  for (const [p, e] of Object.entries(project.entries)) {
    if (e.kind === 'dir') continue;
    const base = p.split('/').pop() ?? p;
    const hit = re ? re.test(p) || (!m.includes('/') && re.test(base)) : p.toLowerCase().includes(low);
    if (!hit) continue;
    total++;
    if (out.length < limit) out.push(p + ' (' + (e.content?.length ? new TextEncoder().encode(e.content).length : 0) + ' Б)');
  }
  if (!total) return 'Файлов не найдено: ' + m + '.';
  return 'Найдено файлов: ' + total + (total > out.length ? ' (показаны первые ' + out.length + ')' : '') + '\n' + out.join('\n');
}

async function wsServerFsSafe(pid: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  return wsServerFs(pid, body);
}

/* ---------------- git, процессы ---------------- */

async function gitAction(op: string, input: Record<string, unknown>): Promise<string> {
  const st = useDevStudio.getState();
  const key = op || 'status';
  const body: Record<string, unknown> = { action: key };
  for (const k of ['path', 'message', 'branch', 'create', 'rev', 'url', 'sub', 'stage', 'rebase', 'limit']) {
    if (input[k] !== undefined && input[k] !== '') body[k] = input[k];
  }
  if (key === 'clone' && !body.url) return 'Для git clone нужен url — адрес репозитория (https://github.com/…, git@…, ssh://…).';
  let res: Record<string, unknown>;
  try {
    res = (await wsServerGit(st.pid, body)) as unknown as Record<string, unknown>;
  } catch (e) {
    return 'git ' + key + ' не выполнен: ' + errText(e);
  }
  const str = (k: string): string => String(res[k] ?? '');
  if (key === 'clone') {
    const synced = await useDevStudio.getState().syncFromServer();
    scheduleMapSync(400);
    const cur = useDevStudio.getState();
    return (
      'Репозиторий склонирован в папку проекта на сервере: ' + (cur.dir || '') + '. Ветка ' + (str('branch') || '—') + ', файлов ' + ((Array.isArray(res.files) ? res.files.length : 0) || 0) + '.' +
      (synced ? ' ' + synced : ' Дальше dev read/write/search/exec/git работают с этой папкой напрямую.')
    );
  }
  if (key === 'status' || key === 'init' || key === 'checkout' || key === 'reset' || key === 'add') {
    if (!res.initialized) return 'git ещё не инициализирован — вызови dev git op=init (или dev git op=clone url=…, чтобы взять репозиторий с GitHub).';
    const files = Array.isArray(res.files) ? (res.files as { path: string; status: string }[]) : [];
    const head = 'Ветка ' + (str('branch') || '—') + ', изменений ' + files.length + '.' + (st.dir ? ' Папка: ' + st.dir + '.' : '');
    if (!files.length) return head + ' Дерево чистое.';
    return head + '\n' + files.slice(0, 40).map((f) => (f.status || 'M') + ' ' + f.path).join('\n');
  }
  if (key === 'diff') {
    const text = str('text').trim();
    if (!text) return 'Изменений в git diff нет.';
    return clip(text, 5000);
  }
  if (key === 'commit') {
    return 'Коммит ' + (str('hash') || 'создан') + '. Ветка ' + (str('branch') || '—') + '.';
  }
  if (key === 'push') {
    const txt = str('text').trim();
    return 'Отправлено в origin: ветка ' + (str('branch') || '—') + '.' + (txt ? '\n' + clip(txt, 1500) : '');
  }
  if (key === 'pull' || key === 'fetch') {
    const txt = str('text').trim();
    const verb = key === 'pull' ? 'git pull' : 'git fetch';
    return verb + ': ' + (txt ? '\n' + clip(txt, 2000) : 'уже актуально, изменений нет.') + (key === 'pull' && str('branch') ? '\nВетка: ' + str('branch') + '.' : '');
  }
  if (key === 'show') {
    const text = str('text').trim();
    return text ? clip(text, 6500) : 'git show не вернул вывод.';
  }
  if (key === 'stash') {
    const sub = str('sub') || 'list';
    const text = str('text').trim();
    if (sub === 'list' && !text) return 'Список stash пуст.';
    return 'git stash ' + sub + ':' + (text ? '\n' + clip(text, 2500) : ' готово.');
  }
  if (key === 'log') {
    const commits = Array.isArray(res.commits) ? (res.commits as { hash: string; author: string; when: string; subject: string }[]) : [];
    if (!commits.length) return 'Коммитов ещё нет.';
    return commits.slice(0, num(input?.limit, 30, 1, 60)).map((c) => c.hash + ' ' + c.when + ' — ' + c.subject + ' (' + c.author + ')').join('\n');
  }
  if (key === 'branches') {
    const list = Array.isArray(res.list) ? (res.list as string[]) : [];
    return 'Ветки: ' + list.map((b) => (b === str('current') ? '* ' + b : b)).join(', ') + ' (текущая: ' + (str('current') || '—') + ')';
  }
  return JSON.stringify(res).slice(0, 2000);
}

async function procAction(op: string, input: Record<string, unknown>): Promise<string> {
  const st = useDevStudio.getState();
  const key = op || 'list';
  if (key === 'restart') {
    const listRes = await wsServerProc(st.pid, { action: 'list' });
    const list = listRes.procs ?? [];
    const target = input.id
      ? list.find((p) => p.id === String(input.id))
      : list.find((p) => p.status === 'running') ?? list[list.length - 1];
    if (!target) return 'Нет процессов для перезапуска — запусти dev proc op=start cmd="npm run dev".';
    const cmd = String(input.cmd || target.cmd || '').trim();
    if (!cmd) return 'Не знаю команду процесса — укажи cmd.';
    await wsServerProc(st.pid, { action: 'stop', id: target.id });
    await new Promise((r) => setTimeout(r, 400));
    const started = await wsServerProc(st.pid, { action: 'start', cmd });
    return 'Процесс ' + target.id + ' перезапущен как ' + (started.id || '') + ': ' + cmd + ' (папка: ' + (st.dir || 'проект') + '). Логи — dev proc op=logs.';
  }
  const body: Record<string, unknown> = { action: key };
  if (key === 'start') {
    if (!input.cmd) return 'Для proc start нужна команда cmd (например «npm run dev»).';
    body.cmd = String(input.cmd);
  }
  if (input.id) body.id = String(input.id);
  if (key === 'logs') body.lines = num(input.lines, 80, 1, 500);
  const res = await wsServerProc(st.pid, body);
  if (key === 'list') {
    const procs = res.procs ?? [];
    if (!procs.length) return 'Долгих процессов нет.';
    return procs.map((p) => p.id + ' [' + p.status + (p.exitCode !== null && p.exitCode !== undefined ? ' код ' + p.exitCode : '') + '] ' + p.cmd + ' (строк логов: ' + p.lines + ')').join('\n');
  }
  if (key === 'start') return 'Запущен процесс ' + (res.id || '') + ': ' + String(input.cmd || '') + ' (папка проекта: ' + (st.dir || 'папка проекта') + '). Смотри логи через proc op=logs и останавливай proc op=stop.';
  if (key === 'logs') {
    const lines = res.lines ?? [];
    if (!lines.length) return 'Процесс ' + (res.id || '') + ' [' + (res.status || '') + '] — логов пока нет.';
    return await digestConsoleSummary(
      'dev-logs',
      'Процесс ' + (res.id || '') + ' [' + (res.status || '') + (res.exitCode !== null && res.exitCode !== undefined ? ', код ' + res.exitCode : '') + ']\n' + lines.join('\n')
    );
  }
  if (key === 'stop') return 'Процесс ' + (res.id || '') + ' остановлен.';
  return JSON.stringify(res).slice(0, 1000);
}

async function whereText(): Promise<string> {
  await connectQuietly();
  const st = useDevStudio.getState();
  if (st.server !== 'on') {
    return (
      'Сервер Project Tor не на связи — dev работает с проектом редактора «Макет» (в браузере). ' +
      'Терминал, тесты и git появятся, когда сервер будет запущен (на компьютере — само приложение, для веба — npm start в папке server). ' +
      'Песочница (sandbox) — отдельная пустая папка, компьютер (computer exec) — домашняя папка пользователя.'
    );
  }
  if (st.remote) {
    return (
      'Проект — папка на диске сервера: ' + st.dir + '. ' +
      'dev read/write/replace/find/search/mkdir/delete/move/exec/test/lint/typecheck/git/proc/secrets работают с ней напрямую (это тот же диск, что видит терминал, cwd команд — эта папка). ' +
      'Песочница (sandbox) — другая, отдельная папка; не путай их.'
    );
  }
  return (
    'Папка проекта на сервере: ' + (st.dir || '(путь неизвестен)') + ' — там пока только файлы «Макета» или пусто. ' +
    'dev write переносит туда файлы проекта «Макет», а dev git op=clone url=… склонирует туда репозиторий — тогда главной станет папка на диске.'
  );
}

interface TextEdit {
  old: string;
  new: string;
  all?: boolean;
}

/** Собирает список правок: edits: [{old,new,all?}] или одна пара old/new. */
function collectEdits(input: Record<string, unknown>): TextEdit[] | string {
  const raw = input?.edits;
  if (Array.isArray(raw) && raw.length) {
    const out: TextEdit[] = [];
    for (let i = 0; i < raw.length; i++) {
      const e = (raw[i] && typeof raw[i] === 'object' ? raw[i] : {}) as Record<string, unknown>;
      const oldText = String(e.old ?? e.find ?? '');
      const newText = String(e.new ?? e.replace ?? '');
      if (!oldText) return 'В edits[' + i + '] нет old — что заменить.';
      out.push({ old: oldText, new: newText, all: e.all === true });
    }
    return out.slice(0, 50);
  }
  const oldText = String(input?.old ?? '');
  const newText = String(input?.new ?? '');
  if (!oldText) return 'Нужен old — что заменить (или edits: [{old, new, all?}, …]).';
  return [{ old: oldText, new: newText, all: input?.all === true }];
}

/** Применяет правки по порядку, атомарно: если хоть одна не нашлась — возвращает ошибку без изменений. */
function applyTextEdits(text: string, edits: TextEdit[]): { ok: true; next: string; applied: number; total: number } | { ok: false; error: string } {
  let cur = text;
  let applied = 0;
  let total = 0;
  for (let i = 0; i < edits.length; i++) {
    const e = edits[i];
    const count = countOccurrences(cur, e.old);
    if (!count) {
      const label = edits.length > 1 ? ' (правка ' + (i + 1) + ' из ' + edits.length + ')' : '';
      const hint = String(e.old).slice(0, 90).replace(/\n/g, '\\n');
      return { ok: false, error: 'не нашёл текст' + label + ': «' + hint + '»' + (hint.length >= 90 ? '…' : '') + '. Файл не изменён — прочитай его (read) и уточни.' };
    }
    cur = e.all ? cur.split(e.old).join(e.new) : cur.replace(e.old, () => e.new);
    applied += e.all ? count : 1;
    total += count;
  }
  return { ok: true, next: cur, applied, total };
}

/** Выполняет действие инструмента dev. Возвращает текст-итог для агента. */
export async function runDevAction(input: Record<string, unknown>): Promise<string> {
  const action = String(input?.action ?? 'files').trim().toLowerCase();
  const path = String(input?.path ?? '').trim().replace(/^\.\/+/, '').replace(/\\/g, '/');

  switch (action) {
    case 'where':
    case 'path':
    case 'info':
      return await whereText();

    case 'reload':
    case 'sync': {
      const off = await ensureServer();
      if (off) return off;
      const synced = await useDevStudio.getState().syncFromServer();
      if (!synced) return 'Проект перечитан с диска сервера: ' + useDevStudio.getState().dir + '. Файлы на сервере — главные.';
      return synced;
    }

    case 'files':
    case 'list':
    case 'tree': {
      if (remoteMode()) return await remoteFiles();
      return await filesText();
    }

    case 'find':
    case 'glob': {
      const mask = String(input?.pattern ?? input?.glob ?? input?.query ?? '').trim();
      if (!mask) return 'Нужен pattern — маска или часть пути: *.tsx, src/**/*.ts, component.';
      const limit = num(input?.limit, 120, 1, 500);
      await connectQuietly();
      if (remoteMode()) {
        const st = useDevStudio.getState();
        try {
          const r = await wsServerFsSafe(st.pid, {
            op: 'find',
            pattern: mask,
            limit,
            ...(path ? { path } : {}),
            ...(input?.regex ? { regex: true } : {})
          });
          const files = Array.isArray(r.files) ? (r.files as { path: string; size: number; dir?: boolean }[]) : [];
          if (!files.length) return 'Файлов не найдено: ' + mask + (path ? ' в ' + path : '') + '.';
          return (
            'Найдено файлов: ' + files.length + (r.truncated ? '+' : '') + (path ? ' в ' + path : '') + ':\n' +
            files.slice(0, limit).map((f) => f.path + (f.dir ? '/' : ' (' + f.size + ' Б)')).join('\n') +
            '\nЧитать — dev read path=…'
          );
        } catch (e) {
          return 'Поиск файлов на сервере не удался: ' + errText(e);
        }
      }
      return findInProject(useDevStudio.getState().project, mask, limit);
    }

    case 'read': {
      if (!path) return 'Нужен path — путь файла в проекте.';
      const off = Math.max(0, Math.trunc(Number(input?.offset ?? input?.from ?? 0)) || 0);
      const lim = Math.max(0, Math.trunc(Number(input?.limit ?? input?.lines ?? 0)) || 0);
      const sliced = (text: string): { content: string; total: number; from: number; to: number; hasMore: boolean } => {
        const all = text.split(/\r?\n/);
        const total = all.length;
        const start = Math.min(off, total);
        const end = lim > 0 ? Math.min(total, start + lim) : total;
        const content = start === 0 && end === total ? text : all.slice(start, end).join('\n');
        return { content, total, from: total ? start + 1 : 0, to: end, hasMore: end < total };
      };
      const numbers = input?.numbers === true || input?.numbered === true;
      const rangeNote = (s: { content: string; total: number; from: number; to: number; hasMore: boolean }, atPath: string): string => {
        const head =
          off || lim
            ? 'Файл ' + atPath + ' (строки ' + s.from + '–' + s.to + ' из ' + s.total + ', ' + s.content.length + ' симв.):'
            : 'Файл ' + atPath + ' (' + s.total + ' стр., ' + s.content.length + ' симв.):';
        const next = s.hasMore
          ? '\n… ещё ' + (s.total - s.to) + ' строк: dev read path=' + path + ' offset=' + s.to + (lim ? ' limit=' + lim : '')
          : '';
        const body = numbers
          ? s.content
              .split('\n')
              .map((l, i) => String(s.from + i).padStart(4, ' ') + ' | ' + l)
              .join('\n')
          : s.content;
        return head + '\n' + body + next;
      };
      if (remoteMode()) {
        const st = useDevStudio.getState();
        try {
          const r = await wsServerFsSafe(st.pid, { op: 'read', path, ...(off ? { offset: off } : {}), ...(lim ? { limit: lim } : {}) });
          const content = String(r.content ?? '');
          const s = sliced(content);
          if (r.totalLines !== undefined && r.totalLines !== null) {
            const total = Number(r.totalLines) || s.total;
            const from = Number(r.lineFrom) || (total ? Math.min(off, total - 1) + 1 : 0);
            const to = Number(r.lineTo) || total;
            const hasMore = !!r.hasMore;
            const shown = { content, total, from, to, hasMore };
            return rangeNote(shown, onDisk(path));
          }
          return rangeNote(s, onDisk(path));
        } catch (e) {
          return 'Файла нет или не читается: ' + path + ' — ' + errText(e) + '. Список файлов — dev action=files.';
        }
      }
      const entry = useDevStudio.getState().project.entries[path];
      if (!entry) return 'Файла нет: ' + path + '. Список файлов — dev action=files.';
      if (entry.kind === 'dir') return 'Это папка: ' + path + '. Читать можно только файлы.';
      return rangeNote(sliced(entry.content), path);
    }

    case 'write': {
      if (!path) return 'Нужен path — путь файла в проекте.';
      const text = String(input?.content ?? '').replace(/\r\n?/g, '\n');
      await connectQuietly();
      if (remoteMode()) {
        const st = useDevStudio.getState();
        try {
          const r = await wsServerFsSafe(st.pid, { op: 'write', path, content: text });
          scheduleMapSync(700);
          return 'Записан файл на диске сервера: ' + onDisk(path) + ' (' + text.split('\n').length + ' стр., ' + (Number(r.bytes) || new TextEncoder().encode(text).length) + ' Б). Это папка проекта — файл сразу виден терминалу, тестам и git (dev exec/test/git).';
        } catch (e) {
          return 'Не записалось на диск сервера: ' + errText(e);
        }
      }
      const st = useDevStudio.getState();
      const before = st.project.entries[path];
      if (before && before.kind === 'dir') return 'Это папка: ' + path;
      const was = before && before.kind === 'file' ? before.content : '';
      if (was === text) return 'Файл ' + path + ' не изменился (то же содержимое).';
      const title = String(input?.title ?? '').trim() || 'Правка: ' + path;
      const err = st.writeFile(path, text, title);
      if (err) return 'Не записалось: ' + err;
      scheduleMapSync(700);
      const stat = wsDiffStat(wsDiff(was, text));
      const cur = useDevStudio.getState();
      let tail = ' Шаг истории: «' + title + '». Откатить можно действием rollback или кнопкой в истории.';
      if (cur.server === 'on') {
        await awaitDevPush();
        tail = ' На диск сервера: ' + onDisk(path) + '.' + tail;
      } else {
        tail = ' (Сервер не подключён — файл пока только в проекте редактора «Макет».)' + tail;
      }
      return 'Записан ' + path + ' (' + text.split('\n').length + ' стр., +' + stat.add + ' −' + stat.del + ').' + tail;
    }

    case 'replace':
    case 'edit': {
      if (!path) return 'Нужен path — путь файла.';
      const edits = collectEdits(input ?? {});
      if (typeof edits === 'string') return edits;
      await connectQuietly();
      const what = edits.length > 1 ? 'правок ' + edits.length : 'вхождений';
      if (remoteMode()) {
        const st = useDevStudio.getState();
        try {
          const r = await wsServerFsSafe(st.pid, { op: 'read', path });
          const cur = String(r.content ?? '');
          const app = applyTextEdits(cur, edits);
          if (!app.ok) return 'В файле ' + path + ': ' + app.error;
          if (app.next === cur) return 'Файл ' + path + ' не изменился (то же содержимое).';
          await wsServerFsSafe(st.pid, { op: 'write', path, content: app.next });
          scheduleMapSync(700);
          const stat = wsDiffStat(wsDiff(cur, app.next));
          return (
            'Заменено ' + what + ': ' + app.applied + (edits.length > 1 ? '' : ' из ' + app.total) + ' в ' + onDisk(path) +
            ' (+' + stat.add + ' −' + stat.del + ').'
          );
        } catch (e) {
          return 'Не заменилось на диске сервера: ' + errText(e);
        }
      }
      const st = useDevStudio.getState();
      const entry = st.project.entries[path];
      if (!entry || entry.kind !== 'file') return 'Файла нет: ' + path;
      const app = applyTextEdits(entry.content, edits);
      if (!app.ok) return 'В файле ' + path + ': ' + app.error;
      if (app.next === entry.content) return 'Файл ' + path + ' не изменился (то же содержимое).';
      const title = String(input?.title ?? '').trim() || 'Правка: ' + path;
      const err = st.writeFile(path, app.next, title);
      if (err) return 'Не записалось: ' + err;
      scheduleMapSync(700);
      const stat = wsDiffStat(wsDiff(entry.content, app.next));
      let tail = '';
      if (useDevStudio.getState().server === 'on') {
        await awaitDevPush();
        tail = ' На диске сервера: ' + onDisk(path) + '.';
      }
      return (
        'Заменено ' + what + ': ' + app.applied + (edits.length > 1 ? '' : ' из ' + app.total) + ' в ' + path +
        ' (+' + stat.add + ' −' + stat.del + ').' + tail + ' Шаг истории: «' + title + '».'
      );
    }

    case 'mkdir': {
      if (!path) return 'Нужен path — путь папки.';
      await connectQuietly();
      if (remoteMode()) {
        try {
          await wsServerFsSafe(useDevStudio.getState().pid, { op: 'mkdir', path });
          scheduleMapSync(700);
          return 'Папка создана на диске сервера: ' + onDisk(path) + '.';
        } catch (e) {
          return 'Не создалась папка на сервере: ' + errText(e);
        }
      }
      const err = useDevStudio.getState().createFolder(path);
      if (err) return 'Не создалась папка: ' + err;
      scheduleMapSync(700);
      if (useDevStudio.getState().server === 'on') await awaitDevPush();
      return 'Папка создана: ' + path + (useDevStudio.getState().server === 'on' ? ' (на диске сервера: ' + onDisk(path) + ')' : '') + '.';
    }

    case 'delete': {
      if (!path) return 'Нужен path — что удалить.';
      await connectQuietly();
      if (remoteMode()) {
        try {
          await wsServerFsSafe(useDevStudio.getState().pid, { op: 'delete', path });
          scheduleMapSync(700);
          return 'Удалено с диска сервера: ' + onDisk(path) + '.';
        } catch (e) {
          return 'Не удалилось на сервере: ' + errText(e);
        }
      }
      const err = useDevStudio.getState().removePath(path);
      if (err) return 'Не удалилось: ' + err;
      scheduleMapSync(700);
      if (useDevStudio.getState().server === 'on') await awaitDevPush();
      return 'Удалено: ' + path + '. Шаг истории сохранён — можно откатить.';
    }

    case 'move': {
      if (!path || !input?.to) return 'Нужны path и to — откуда и куда перенести.';
      const to = String(input.to).trim().replace(/^\.\/+/, '').replace(/\\/g, '/');
      await connectQuietly();
      if (remoteMode()) {
        try {
          await wsServerFsSafe(useDevStudio.getState().pid, { op: 'move', path, to });
          scheduleMapSync(700);
          return 'Перенесено на диске сервера: ' + onDisk(path) + ' → ' + onDisk(to) + '.';
        } catch (e) {
          return 'Не перенеслось на сервере: ' + errText(e);
        }
      }
      const err = useDevStudio.getState().movePath(path, to);
      if (err) return 'Не перенеслось: ' + err;
      scheduleMapSync(700);
      if (useDevStudio.getState().server === 'on') await awaitDevPush();
      return 'Перенесено: ' + path + ' → ' + to + '.';
    }

    case 'search': {
      const q = String(input?.query ?? '').trim();
      if (!q) return 'Нужен query — что искать (можно с glob? — фильтр файлов, context? — строки до/после, caseSensitive?).';
      const glob = String(input?.glob ?? '').trim();
      const cs = input?.caseSensitive === true;
      const ctx = num(input?.context, 0, 0, 5);
      const limit = num(input?.limit, 80, 1, 300);
      if (remoteMode()) return await remoteSearch(q, !!input?.regex, path, limit, { glob, caseSensitive: cs, context: ctx });
      const st = useDevStudio.getState();
      let re: RegExp | null = null;
      if (input?.regex) {
        try {
          re = new RegExp(q, cs ? '' : 'i');
        } catch {
          return 'Неверное регулярное выражение: ' + q;
        }
      }
      const needle = cs ? q : q.toLowerCase();
      const matches: SearchMatch[] = [];
      for (const [fp, ent] of Object.entries(st.project.entries)) {
        if (ent.kind !== 'file') continue;
        if (path && fp !== path && !fp.startsWith(path.replace(/\/+$/, '') + '/')) continue;
        if (glob && !matchGlobMask(glob, fp)) continue;
        const lines = ent.content.split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          const hit = re ? re.test(line) : (cs ? line : line.toLowerCase()).includes(needle);
          if (!hit) continue;
          matches.push({
            path: fp,
            line: i + 1,
            text: line.trim().slice(0, 240),
            ...(ctx ? { before: lines.slice(Math.max(0, i - ctx), i).map((l) => l.slice(0, 240)), after: lines.slice(i + 1, i + 1 + ctx).map((l) => l.slice(0, 240)) } : {})
          });
          if (matches.length >= limit) break;
        }
        if (matches.length >= limit) break;
      }
      if (!matches.length) return 'По проекту ничего не найдено: ' + q + (glob ? ' (маска ' + glob + ')' : '');
      return fmtMatches(
        matches.slice(0, 80),
        'Найдено ' + matches.length + (matches.length >= limit ? '+' : '') + ':',
        ctx
      );
    }

    case 'refs': {
      const name = String(input?.name ?? '').trim();
      if (!name) return 'Нужен name — имя функции или переменной.';
      if (remoteMode()) return await remoteSearch(name, false, '', 60);
      const st = useDevStudio.getState();
      const refs = wsFindReferences(st.project, name);
      if (!refs.length) return 'Упоминаний не найдено: ' + name;
      return 'Где используется «' + name + '» (' + refs.length + '):\n' + refs.slice(0, 60).map((m) => m.path + ':' + m.line + ': ' + m.text.trim().slice(0, 160)).join('\n');
    }

    case 'def': {
      const name = String(input?.name ?? '').trim();
      if (!name) return 'Нужен name — имя функции или переменной.';
      if (remoteMode()) {
        const st = useDevStudio.getState();
        try {
          const r = await wsServerFsSafe(st.pid, { op: 'search', query: '(function|const|let|var|class|def)\\s+' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), regex: true, limit: 5 });
          const matches = Array.isArray(r.matches) ? (r.matches as { path: string; line: number; text: string }[]) : [];
          if (!matches.length) return 'Определение «' + name + '» не найдено на диске сервера.';
          return 'Определение «' + name + '»: ' + matches[0].path + ':' + matches[0].line + ' — ' + String(matches[0].text).slice(0, 200);
        } catch (e) {
          return 'Поиск определения не удался: ' + errText(e);
        }
      }
      const st = useDevStudio.getState();
      const d = wsFindDefinition(st.project, name);
      return d ? 'Определение «' + name + '»: ' + d.path + ':' + d.line + ' — ' + d.text.trim().slice(0, 200) : 'Определение «' + name + '» не найдено.';
    }

    case 'map': {
      if (remoteMode()) {
        const st = useDevStudio.getState();
        try {
          const tree = await wsServerTree(st.pid);
          const entries = Array.isArray(tree?.entries) ? tree.entries : [];
          const names = entries.slice(0, 200).map((e) => (e.dir ? e.path + '/' : e.path));
          return clip('Карта папки проекта на сервере: ' + (tree?.dir || st.dir) + ' — файлов ' + entries.filter((e) => !e.dir).length + ', папок ' + entries.filter((e) => e.dir).length + '.\n' + names.join('\n'), 4000);
        } catch (e) {
          return 'Не удалось прочитать папку проекта: ' + errText(e);
        }
      }
      const st = useDevStudio.getState();
      const m = wsProjectMap(st.project);
      const lines: string[] = [];
      lines.push('Карта проекта: файлов ' + m.files + ', точки входа: ' + (m.entries.join(', ') || '—'));
      if (Object.keys(m.scripts).length) lines.push('Скрипты package.json: ' + Object.keys(m.scripts).map((k) => k + ' → ' + m.scripts[k]).join('; '));
      lines.push('Импорты: ' + m.imports.length + ', экспорты: ' + m.exports.length + ', битых импортов: ' + m.missing.length);
      for (const im of m.imports.slice(0, 40)) lines.push('  ' + im.from + ' → ' + im.spec + (im.to ? ' (' + im.to + ')' : ' (внешний/не найден)'));
      if (m.exports.length) lines.push('Экспорты: ' + m.exports.slice(0, 40).map((e) => e.name + ' @ ' + e.path).join(', '));
      if (m.missing.length) lines.push('Битые импорты: ' + m.missing.map((x) => x.from + ' → ' + x.spec).join('; '));
      return clip(lines.join('\n'), 4000);
    }

    case 'typecheck': {
      const off = await ensureServer();
      if (off) return off;
      if (!remoteMode()) {
        const st = useDevStudio.getState();
        return st.issues.length
          ? 'Замечания сборки проекта «Макет» (' + st.issues.length + '):\n' + st.issues.slice(0, 40).map((i) => (i.level === 'warn' ? 'предупреждение' : 'ошибка') + ' ' + (i.path || 'проект') + (i.line ? ':' + i.line : '') + ' — ' + i.message).join('\n')
          : 'В проекте редактора «Макет» проверять типы нечем (нет tsconfig) — ошибок сборки превью нет. Для tsc подключи папку проекта на диске сервера (dev where / git clone).';
      }
      const tcPath = String(input?.tsconfig ?? input?.config ?? '').trim();
      if (tcPath && !/^[A-Za-z0-9_./-]+$/.test(tcPath)) return 'Некорректный путь tsconfig: ' + tcPath;
      const cmd = 'npx tsc --noEmit --pretty false' + (tcPath ? ' -p ' + tcPath : '');
      const r = await wsServerExec(useDevStudio.getState().pid, cmd, 120000);
      const out: string[] = [];
      out.push('$ ' + cmd + ' → ' + (r.timedOut ? 'таймаут' : 'код ' + (r.code === null ? '—' : r.code)) + ' за ' + r.durationMs + ' мс');
      if (r.issues && r.issues.length) {
        out.push('Ошибок и предупреждений: ' + r.issues.length);
        for (const i of r.issues.slice(0, 60)) out.push((i.level === 'warning' ? 'предупреждение' : 'ошибка') + ' ' + i.path + (i.line ? ':' + i.line : '') + (i.col ? ':' + i.col : '') + ' — ' + i.message);
      } else {
        if (r.ok) out.push('Проверка типов прошла без ошибок.');
        if (r.stdout.trim()) out.push(r.stdout.trimEnd());
        if (r.stderr.trim()) out.push('[stderr] ' + r.stderr.trimEnd());
      }
      return await digestConsoleSummary('dev-typecheck', out.join('\n'));
    }

    case 'lint': {
      if (remoteMode()) {
        const off = await ensureServer();
        if (off) return off;
        const r = await wsServerExec(useDevStudio.getState().pid, 'npm run lint --silent', 90000);
        const text = (r.stdout + '\n' + r.stderr).trim();
        if (!r.ok && (!text || /Missing script|EJSONPARSE|ENOENT.*package\.json/i.test(text))) {
          return 'Скрипта lint в package.json нет — проверяю типы (typecheck).\n' + (await runDevAction({ action: 'typecheck', ...(input?.tsconfig ? { tsconfig: input.tsconfig } : {}) }));
        }
        const out: string[] = [];
        out.push('npm run lint → ' + (r.timedOut ? 'таймаут' : 'код ' + (r.code === null ? '—' : r.code)) + ' за ' + r.durationMs + ' мс');
        if (r.ok && !r.issues?.length) out.push('Линтер чист: ошибок и предупреждений нет.' + (text ? '\n' + text.slice(0, 1200) : ''));
        else {
          if (r.issues && r.issues.length) {
            out.push('Замечаний: ' + r.issues.length);
            for (const i of r.issues.slice(0, 60)) out.push((i.level === 'warning' ? 'предупреждение' : 'ошибка') + ' ' + i.path + (i.line ? ':' + i.line : '') + ' — ' + i.message);
          }
          if (text && !(r.issues && r.issues.length >= 10)) out.push(text.slice(0, 2500));
        }
        return await digestConsoleSummary('dev-lint', out.join('\n'));
      }
      const st = useDevStudio.getState();
      if (!st.issues.length) return 'Линтер и сборка превью: ошибок и предупреждений нет.';
      return 'Замечания (' + st.issues.length + '):\n' + st.issues.slice(0, 40).map((i) => (i.level === 'warn' ? 'предупреждение' : 'ошибка') + ' ' + (i.path || 'проект') + (i.line ? ':' + i.line : '') + ' — ' + i.message).join('\n');
    }

    case 'secrets': {
      const off = await ensureServer();
      if (off) return off;
      const res = await wsServerSecrets(useDevStudio.getState().pid);
      const names = Array.isArray(res.names) ? res.names : [];
      if (!names.length) return 'Переменных окружения проекта нет. Задать: dev secret_set name=API_URL value=… (доступны командам exec/test/proc проекта, в файлы не попадают).';
      return 'Переменные окружения проекта (' + names.length + '): ' + names.join(', ') + '.';
    }

    case 'secret_set': {
      const off = await ensureServer();
      if (off) return off;
      const name = String(input?.name ?? input?.key ?? '').trim();
      const value = String(input?.value ?? input?.content ?? '');
      if (!name) return 'Нужен name — имя переменной (ЗАГЛАВНЫМИ_ЛАТИНСКИМИ, например API_URL).';
      if (!value) return 'Нужен value — значение переменной.';
      const res = await wsServerSecretSet(useDevStudio.getState().pid, name, value);
      return 'Переменная ' + name.toUpperCase() + ' сохранена (в файлы проекта не пишется; доступна командам exec/test/proc). Всего переменных: ' + ((res.names ?? []).length || 0) + '.';
    }

    case 'secret_del':
    case 'secret_remove': {
      const off = await ensureServer();
      if (off) return off;
      const name = String(input?.name ?? input?.key ?? '').trim().toUpperCase();
      if (!name) return 'Нужен name — какую переменную удалить.';
      const res = await wsServerSecretDel(useDevStudio.getState().pid, name);
      return 'Переменная ' + name + ' удалена. Осталось: ' + ((res.names ?? []).join(', ') || 'нет') + '.';
    }

    case 'history': {
      const h = useDevStudio.getState().history;
      if (!h.steps.length) return 'История пуста — шагов ещё не было.';
      const lines = h.steps.map((s, i) => (i < h.cursor ? '✓ ' : '· ') + '#' + (i + 1) + ' ' + s.title + ' (' + s.changes.length + ' изм.) — ' + new Date(s.at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }));
      return 'История: курсор ' + h.cursor + ' из ' + h.steps.length + '. rollback(cursor) перемотает: 0 — пусто, N — после шага N.\n' + lines.join('\n');
    }

    case 'undo': {
      const st = useDevStudio.getState();
      if (st.history.cursor <= 0) return 'Отменять нечего: история пуста.';
      const title = st.history.steps[st.history.cursor - 1].title;
      st.undoStep();
      scheduleMapSync(700);
      return 'Отменён шаг «' + title + '». Курсор истории: ' + useDevStudio.getState().history.cursor + '.';
    }

    case 'redo': {
      const st = useDevStudio.getState();
      if (st.history.cursor >= st.history.steps.length) return 'Повторять нечего: все шаги уже применены.';
      const title = st.history.steps[st.history.cursor].title;
      st.redoStep();
      scheduleMapSync(700);
      return 'Повторён шаг «' + title + '». Курсор истории: ' + useDevStudio.getState().history.cursor + '.';
    }

    case 'rollback': {
      const st = useDevStudio.getState();
      if (input?.cursor === undefined) return 'Нужен cursor — позиция истории (0 — до первого шага, N — после шага N). Смотри history.';
      const cur = num(input.cursor, 0, 0, st.history.steps.length);
      st.jumpTo(cur);
      scheduleMapSync(700);
      return 'История перемотана на позицию ' + cur + ' из ' + useDevStudio.getState().history.steps.length + '. Файлов в проекте: ' + Object.values(useDevStudio.getState().project.entries).filter((e) => e.kind === 'file').length + '.';
    }

    case 'preview': {
      const pv = useDevStudio.getState().preview;
      if (pv.ok) return 'Сборка превью ок: модулей ' + pv.modules.length + ' (' + pv.modules.join(', ') + '), стилей ' + pv.styles.length + ', HTML ' + pv.html.length + ' симв.' + (pv.errors.length ? ' Замечания: ' + pv.errors.map((e) => (e.path || '') + ': ' + e.message).join('; ') : '');
      return 'Сборка превью с ошибками:\n' + pv.errors.map((e) => (e.path || 'проект') + (e.line ? ':' + e.line : '') + ' — ' + e.message).join('\n');
    }

    case 'exec': {
      const cmd = String(input?.cmd ?? '').trim();
      if (!cmd) return 'Нужна команда cmd (например «npm install» или «node -v»).';
      const off = await ensureServer();
      if (off) return off;
      const timeoutMs = num(input?.timeoutMs, 30000, 1000, 120000);
      const r = await wsServerExec(useDevStudio.getState().pid, cmd, timeoutMs);
      try {
        mapNoteCommand(cmd, r.cwd || useDevStudio.getState().dir, 'dev');
      } catch {
        /* журнал касаний не должен ломать команду */
      }
      scheduleMapSync(600);
      const out: string[] = [];
      out.push(
        '$ ' + cmd + ' → ' + (r.timedOut ? 'таймаут ' + timeoutMs + ' мс' : 'код ' + (r.code === null ? '—' : r.code)) + ' за ' + r.durationMs + ' мс' +
        (r.cwd ? ' · папка: ' + r.cwd : '')
      );
      if (r.stdout.trim()) out.push(r.stdout.trimEnd());
      if (r.stderr.trim()) out.push('[stderr] ' + r.stderr.trimEnd());
      if (r.timedOut) out.push('Команда не уложилась в лимит и была остановлена (лимит ' + timeoutMs + ' мс, можно поднять timeoutMs до 120000).');
      if (r.issues && r.issues.length) out.push('Замечания:\n' + r.issues.slice(0, 20).map((i) => i.path + (i.line ? ':' + i.line : '') + ' — ' + i.message).join('\n'));
      return await digestConsoleSummary('dev-exec', out.join('\n'));
    }

    case 'test': {
      const off = await ensureServer();
      if (off) return off;
      const r = await wsServerTest(useDevStudio.getState().pid, input?.script ? String(input.script) : undefined);
      const out: string[] = [];
      out.push('Тесты: прошло ' + r.passed + ', упало ' + r.failed + ' (' + r.cmd + '; ' + r.source + ')' + (r.cwd ? ' · папка: ' + r.cwd : ''));
      for (const c of r.cases.slice(0, 60)) out.push((c.ok ? '✓ ' : '✗ ') + c.name);
      if (!r.cases.length) {
        if (r.stdout.trim()) out.push(r.stdout.trimEnd());
        if (r.stderr.trim()) out.push('[stderr] ' + r.stderr.trimEnd());
      }
      if (r.timedOut) out.push('Прогон остановлен по лимиту времени.');
      return await digestConsoleSummary('dev-test', out.join('\n'));
    }

    case 'git': {
      const off = await ensureServer();
      if (off) return off;
      return await gitAction(String(input?.op ?? 'status'), input ?? {});
    }

    case 'proc': {
      const off = await ensureServer();
      if (off) return off;
      return await procAction(String(input?.op ?? 'list'), input ?? {});
    }

    default:
      return 'Неизвестное действие dev: ' + action + '. Доступны: where, files, find, glob, read, write, replace, edits, mkdir, delete, move, search, refs, def, map, lint, typecheck, history, undo, redo, rollback, preview, exec, test, git, proc, reload, secrets, secret_set, secret_del.';
  }
}

/** Короткая подсказка агенту о среде разработки (в контекст, не в toolContract). */
export function devDigestForAgent(): string {
  try {
    const st = useDevStudio.getState();
    const entries = Object.values(st.project.entries);
    const files = entries.filter((e) => e.kind === 'file').length;
    const mode =
      st.server === 'on'
        ? st.remote
          ? 'проект на диске сервера: ' + st.dir
          : 'сервер подключён, папка проекта: ' + (st.dir || '—')
        : 'сервер не подключён (exec/test/git подключат)';
    return (
      '\n\nСреда разработки (инструмент dev): где — ' + mode + '; файлов в редакторе ' + files + ', шагов истории ' + st.history.steps.length + '. ' +
      'dev: where, files, find/glob (маска файлов), read (numbers), write, replace (edits — пачка замен), mkdir, delete, move, search (glob/context/caseSensitive), refs, def, map, lint, typecheck, history, undo, redo, rollback, preview, exec, test, git (status/add/diff/log/show/commit/branches/checkout/reset/push/pull/fetch/stash/clone/init), proc (start/list/logs/stop/restart), reload, secrets/secret_set/secret_del. ' +
      'Если в папке проекта на сервере есть файлы, dev read/write/search/exec работают прямо с диском (папка — cwd команд). ' +
      'Длинный вывод exec/test/логов (свыше 1200 знаков) в контекст целиком не идёт: начало, ошибки и конец, полный лог — в .panel/logs/ (дочитай dev read или поручи ветке). ' +
      'Песочница (sandbox) — отдельная пустая папка, компьютер (computer exec) — домашняя папка пользователя; не путай их с проектом.'
    ).slice(0, 700);
  } catch {
    return '';
  }
}
