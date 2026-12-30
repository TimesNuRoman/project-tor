/**
 * Инструмент агента «sandbox»: изолированная рабочая папка на личном сервере
 * (файлы и команды только внутри неё, окружение без секретов). Схема отдельная
 * (как github/hosting/telegram).
 */
import type { ToolSchema } from '@panel/core';
import { sandboxRun, sandboxStatus, type SandboxEntry, type SandboxStatus } from './sandbox';
import { buildConsoleDigest } from './consoleDigest';
import { mapNoteCommand, mapNoteTouches, type MapTouch } from './projectMap';

export const SANDBOX_TOOL_SCHEMA: ToolSchema = {
  name: 'sandbox',
  description:
    'Песочница агента: настоящий контейнер Docker/Podman (отдельная ФС, лимиты памяти/CPU/процессов, без доступа к файлам ПК и без токенов; папка песочницы смонтирована в /work). Если Docker/Podman недоступен — папка на сервере с проверками путей. Это не проект (проект в dev). ' +
    'action: status (режим, контейнер, лимиты), prepare (собрать образ и запустить контейнер), recreate (пересоздать контейнер), list (path), read (path, offset?, limit? — файл или кусок строк), write (path, content, append), mkdir, delete (recursive), move (path, to), ' +
    'search (query, path, regex), exec (cmd, timeoutMs до 120000), reset (очистить папку и удалить контейнер). В контейнере команды идут в /work, файлы видны и действиям list/read/write; вывод команды до ~24 000 знаков отдаётся целиком, больше — выжимка (начало, ошибки, конец) + полный лог файлом в .panel/logs, который читается через read с offset и limit. /dev/null и 2>&1 можно. Пример: exec node script.js.',
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', description: 'status | prepare | recreate | list | read | write | append | mkdir | delete | move | search | exec | reset' },
      path: { type: 'string', description: 'Путь внутри песочницы (относительный, например src/app.js)' },
      to: { type: 'string', description: 'Новый путь для move' },
      content: { type: 'string', description: 'Содержимое файла для write/append' },
      append: { type: 'boolean', description: 'Дописать в конец файла (write)' },
      recursive: { type: 'boolean', description: 'Удалить папку со всем содержимым (delete)' },
      query: { type: 'string', description: 'Текст или регулярное выражение для search' },
      regex: { type: 'boolean', description: 'Считать query регулярным выражением' },
      limit: { type: 'number', description: 'Сколько совпадений вернуть (search) или сколько строк вернуть (read)' },
      cmd: { type: 'string', description: 'Команда оболочки внутри папки песочницы (exec)' },
      timeoutMs: { type: 'number', description: 'Таймаут команды в мс (exec, до 120000)' },
      offset: { type: 'number', description: 'read: с какой строки начать (0 — с начала)' }
    },
    required: ['action']
  }
};

export interface SandboxOut {
  summary: string;
}

const MAX_OUT = 7000;
const ACTIONS = 'status, prepare, recreate, list, read, write, append, mkdir, delete, move, search, exec, reset';

function cap(s: string): string {
  return s.length > MAX_OUT ? s.slice(0, MAX_OUT) + '\n… (обрезано)' : s;
}
function tr(s: unknown, n: number): string {
  const t = String(s ?? '');
  return t.length > n ? t.slice(0, n) + '…' : t;
}
function humanBytes(n: number): string {
  const v = Number(n) || 0;
  if (v < 1024) return v + ' Б';
  if (v < 1024 * 1024) return (v / 1024).toFixed(1) + ' КБ';
  return (v / 1024 / 1024).toFixed(1) + ' МБ';
}
function stamp(sec: number): string {
  const n = Number(sec) || 0;
  if (!n) return '';
  const d = new Date(n * 1000);
  const p = (x: number) => String(x).padStart(2, '0');
  return p(d.getDate()) + '.' + p(d.getMonth() + 1) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

function fmtStatus(st: SandboxStatus): string {
  if (!st || st.error) return 'Песочница: ' + tr(st?.error || 'нет ответа', 200);
  const rt = st.runtimes ?? {};
  const tools: string[] = [];
  if (rt.node) tools.push('node ' + rt.node);
  if (rt.python) tools.push('python ' + rt.python);
  const c = st.container;
  const modeLine =
    st.mode === 'container' && c
      ? 'Режим: контейнер ' +
        String(st.runtime?.kind || 'docker') +
        (st.runtime?.version ? ' ' + st.runtime.version : '') +
        ' (образ ' + c.image + ', ' + c.name + '). Папка песочницы смонтирована в ' + c.workdir + ', лимиты ' + c.memory + ' / ' + c.cpus + ' CPU / ' + c.pids + ' процессов, сеть ' + c.network + ', без токенов и файлов ПК. ' +
        (c.ready ? 'Контейнер запущен. ' : 'Контейнер ещё не запущен — запустится при первой команде или действием prepare. ') +
        (c.imageReady ? '' : 'Образ ещё не собран — prepare соберёт его. ')
      : 'Режим: папка на сервере (контейнер недоступен: ' + String(st.runtime?.reason || 'нет Docker/Podman') + '). ';
  return (
    modeLine +
    'Песочница' + (st.path ? ' (' + String(st.path) + ')' : '') + '. ' +
    'Это не проект и не домашняя папка компьютера. ' +
    'Файлов: ' + (Number(st.files) || 0) + ', папок: ' + (Number(st.dirs) || 0) + ', занято: ' + humanBytes(Number(st.bytes) || 0) +
    (st.limits ? ' из ' + humanBytes(Number(st.limits.bytes) || 0) : '') + '.' +
    (tools.length ? ' Доступно: ' + tools.join(', ') + '.' : '') +
    ' Действия: ' + ACTIONS + '; окружение без секретов.'
  );
}

function fmtList(r: Record<string, unknown>): string {
  const entries = Array.isArray(r.entries) ? (r.entries as SandboxEntry[]) : [];
  const path = String(r.path ?? '.');
  if (!entries.length) return 'В песочнице папка «' + path + '» пуста.';
  const total = Number(r.total) || entries.length;
  const lines = entries.map((e) =>
    e.kind === 'dir'
      ? '- ' + e.name + '/'
      : '- ' + e.name + ' · ' + humanBytes(e.size) + (e.mtime ? ' · ' + stamp(e.mtime) : '')
  );
  return cap('Песочница, папка «' + path + '» (' + total + '):\n' + lines.join('\n') + (total > entries.length ? '\n… показаны первые ' + entries.length : ''));
}

function fmtSearch(r: Record<string, unknown>): string {
  const matches = Array.isArray(r.matches) ? (r.matches as { path: string; line: number; text: string }[]) : [];
  const q = String(r.query ?? '');
  if (!matches.length) return 'В песочнице ничего не найдено по «' + q + '» (просмотрено файлов: ' + (Number(r.scanned) || 0) + ').';
  return cap(
    'Поиск по «' + q + '»: найдено ' + matches.length + (r.truncated ? '+' : '') + ' (файлов просмотрено ' + (Number(r.scanned) || 0) + ')\n' +
      matches.map((m) => m.path + ':' + m.line + ': ' + tr(m.text, 200)).join('\n')
  );
}

/** Вывод команды в песочнице: короткий — как есть, длинный — выжимка и файл в .panel/logs песочницы. */
async function fmtExecDigest(r: Record<string, unknown>): Promise<string> {
  const code = r.code === null || r.code === undefined ? 0 : Number(r.code);
  const head =
    'Команда' + (r.mode === 'container' ? ' (контейнер)' : '') + ': ' + tr(r.cmd ?? '', 200) + '\n' +
    (r.timedOut ? 'Прервана по таймауту' : 'Код выхода: ' + code) +
    (r.durationMs !== undefined ? ' · ' + (Number(r.durationMs) / 1000).toFixed(1) + ' с' : '');
  const parts = [head];
  const out = String(r.stdout ?? '').trimEnd();
  const err = String(r.stderr ?? '').trimEnd();
  if (out) parts.push('Вывод:\n' + out);
  if (err) parts.push('Ошибки:\n' + err);
  if (!out && !err) parts.push('(вывода нет)');
  if (r.truncated) parts.push('… вывод обрезан сервером');
  const full = parts.join('\n');
  const d = buildConsoleDigest(full);
  if (!d.big) return full;
  let saved = '';
  try {
    const t = new Date();
    const p2 = (n: number) => String(n).padStart(2, '0');
    const path =
      '.panel/logs/sandbox-exec-' +
      t.getFullYear() + p2(t.getMonth() + 1) + p2(t.getDate()) + '-' + p2(t.getHours()) + p2(t.getMinutes()) + p2(t.getSeconds()) +
      '-' + Math.random().toString(36).slice(2, 6) + '.log';
    const w = await sandboxRun('write', { path, content: full }, 30000);
    if (w && w.ok !== false) saved = path;
  } catch {
    /* файл не сохранился — отдаём выжимку без пути */
  }
  const where = saved
    ? '\n\nПолный вывод (' + d.lines + ' стр., ' + d.chars + ' знаков) сохранён в песочнице: ' + saved + '. Нужные строки читай кусками: sandbox read path=' + saved + ' offset=<с какой строки, с 0> limit=<сколько строк>.'
    : '\n\n(Полный вывод не сохранён. Сузь команду или перенаправь вывод в файл: cmd > out.log.)';
  return d.head + where;
}

function fmtResult(action: string, r: Record<string, unknown>): SandboxOut {
  if (!r.ok) {
    const err = String(r.error ?? '');
    return { summary: 'Песочница: ' + tr(err || 'действие не выполнено', 400) };
  }
  if (action === 'status') return { summary: fmtStatus(r as unknown as SandboxStatus) };
  if ((action === 'prepare' || action === 'recreate') && r.mode === 'container') {
    return { summary: tr(r.message || 'Контейнер песочницы готов: ' + String(r.container ?? ''), 400) };
  }
  if (action === 'list') return { summary: fmtList(r) };
  if (action === 'read') {
    const text = String(r.text ?? '');
    const path = String(r.path ?? '');
    const total = Number(r.totalLines) || 0;
    const sliced = r.offset !== undefined || r.hasMore;
    const range = sliced && total ? ' · строки ' + (Number(r.lineFrom) || 1) + '–' + (Number(r.lineTo) || total) + ' из ' + total : '';
    const more = r.hasMore && r.lineTo
      ? '\n… ещё ' + Math.max(0, total - Number(r.lineTo)) + ' строк: sandbox read path=' + path + ' offset=' + Number(r.lineTo) + ' limit=200'
      : '';
    return { summary: 'Файл «' + path + '» (' + humanBytes(Number(r.size) || 0) + range + '):\n' + text + more };
  }
  if (action === 'write' || action === 'append') {
    return { summary: 'Файл сохранён в песочнице: ' + String(r.path ?? '') + ' (' + humanBytes(Number(r.size) || 0) + (r.appended ? ', дописан' : '') + ').' };
  }
  if (action === 'mkdir') return { summary: 'Папка создана в песочнице: ' + String(r.path ?? '') + '.' };
  if (action === 'delete') {
    return { summary: 'Удалено из песочницы: ' + String(r.path ?? '') + (Number(r.removed) > 1 ? ' (файлов внутри: ' + Number(r.removed) + ')' : '') + '.' };
  }
  if (action === 'move') return { summary: 'Перемещено в песочнице: ' + String(r.path ?? '') + ' → ' + String(r.to ?? '') + '.' };
  if (action === 'search') return { summary: fmtSearch(r) };
  if (action === 'reset') {
    return { summary: 'Песочница очищена: удалено файлов ' + (Number(r.removedFiles) || 0) + ', освобождено ' + humanBytes(Number(r.removedBytes) || 0) + '.' };
  }
  return { summary: 'Песочница: действие выполнено.' };
}

/** Сервер отвечает по нормализованному действию — подставляем его для форматирования. */
function normalizeForFmt(action: string, r: Record<string, unknown>): string {
  if (Array.isArray(r.entries)) return 'list';
  if (r.text !== undefined && r.truncated !== undefined && r.matches === undefined) return 'read';
  if (r.matches !== undefined) return 'search';
  if (r.removedFiles !== undefined) return 'reset';
  if (r.to !== undefined && r.path !== undefined) return 'move';
  if (r.appended !== undefined) return 'write';
  if (r.removed !== undefined) return 'delete';
  if (r.size !== undefined && r.path !== undefined) return 'write';
  if (r.path !== undefined) return 'mkdir';
  return action;
}

let sbxRoot = '';
let sbxRootAt = 0;

/** Абсолютный путь корня песочницы на сервере (для карты проекта). */
async function sandboxRootDir(): Promise<string> {
  if (sbxRoot && Date.now() - sbxRootAt < 60000) return sbxRoot;
  try {
    const st = await sandboxStatus();
    const p = String(st.path ?? '').trim().replace(/\\/g, '/').replace(/\/+$/, '');
    if (p) {
      sbxRoot = p;
      sbxRootAt = Date.now();
    }
  } catch {
    /* путь песочницы узнаем в следующий раз */
  }
  return sbxRoot;
}

/** Записать в карту проекта, какие файлы вне проекта тронуло действие песочницы. */
async function noteSandbox(action: string, params: Record<string, unknown>, r: Record<string, unknown>): Promise<void> {
  try {
    if (!r || r.ok === false) return;
    const root = await sandboxRootDir();
    const abs = (rel: unknown): string => {
      const p = String(rel ?? '').trim().replace(/\\/g, '/').replace(/^\.\/+/, '').replace(/\/+$/, '');
      if (!p) return root ? root : 'sandbox';
      return root ? root + '/' + p : 'sandbox/' + p;
    };
    const act = normalizeForFmt(action, r);
    const note = params.cmd ? String(params.cmd).replace(/\s+/g, ' ').slice(0, 140) : '';
    const list: MapTouch[] = [];
    if (act === 'write') {
      list.push({ path: abs(r.path ?? params.path), op: 'edit', src: 'sandbox', note });
    } else if (act === 'mkdir') {
      list.push({ path: abs(r.path ?? params.path), op: 'create', src: 'sandbox', dir: true });
    } else if (act === 'delete') {
      list.push({ path: abs(r.path ?? params.path), op: 'delete', src: 'sandbox' });
    } else if (act === 'move') {
      list.push({ path: abs(r.path ?? params.path), op: 'move', src: 'sandbox', note: r.to ? '→ ' + String(r.to) : '' });
      list.push({ path: abs(r.to ?? params.to), op: 'create', src: 'sandbox' });
    } else if (action === 'exec' && params.cmd) {
      mapNoteCommand(String(params.cmd ?? ''), root || 'sandbox', 'sandbox');
      return;
    } else if (action === 'reset') {
      if (root) list.push({ path: root, op: 'delete', src: 'sandbox', dir: true, note: 'очищена' });
    }
    if (list.length) mapNoteTouches(list);
  } catch {
    /* журнал карты не должен ломать песочницу */
  }
}

/** Выполнить действие инструмента «sandbox». */
export async function runSandboxAction(input: Record<string, unknown>): Promise<SandboxOut> {
  const raw = String(input.action ?? '').trim().toLowerCase();
  try {
    if (!raw || raw === 'status' || raw === 'info' || raw === 'state') {
      return { summary: fmtStatus(await sandboxStatus()) };
    }
    const params: Record<string, unknown> = {};
    const str = (v: unknown) => String(v ?? '').trim();
    if (input.path !== undefined && input.path !== null) params.path = str(input.path);
    if (input.to !== undefined && input.to !== null) params.to = str(input.to);
    if (input.query !== undefined && input.query !== null) params.query = str(input.query);
    if (input.cmd !== undefined || input.command !== undefined) params.cmd = String(input.cmd ?? input.command ?? '');
    if (input.content !== undefined) params.content = String(input.content ?? '');
    if (input.text !== undefined && params.content === undefined) params.content = String(input.text ?? '');
    if (input.append !== undefined) params.append = !!input.append;
    if (input.recursive !== undefined) params.recursive = !!input.recursive;
    if (input.regex !== undefined) params.regex = !!input.regex;
    if (input.limit !== undefined) params.limit = Number(input.limit);
    if (input.offset !== undefined) params.offset = Number(input.offset);
    if (input.timeoutMs !== undefined) params.timeoutMs = Number(input.timeoutMs);
    const action = raw === 'sh' || raw === 'shell' || raw === 'run' || raw === 'bash' || raw === 'cmd' ? 'exec' : raw;
    const step =
      action === 'exec'
        ? Math.min(120000, Math.max(1000, Number(params.timeoutMs) || 30000)) + 600000
        : action === 'prepare' || action === 'recreate'
          ? 620000
          : 45000;
    const r = await sandboxRun(action, params, step);
    await noteSandbox(action, params, r);
    if (r.ok && action === 'exec') return { summary: await fmtExecDigest(r) };
    return fmtResult(r.ok ? normalizeForFmt(action, r) : action, r);
  } catch (e) {
    const msg = String((e as Error)?.message || e || '');
    if (/не отвечает|только на нём/i.test(msg)) {
      return { summary: 'Песочница: личный сервер Project Tor не отвечает — ' + tr(msg, 200) };
    }
    return { summary: 'Песочница: ' + tr(msg || 'ошибка', 300) };
  }
}
