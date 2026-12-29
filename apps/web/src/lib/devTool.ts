/**
 * Инструмент агента «dev» — среда разработки Project Tor: файлы проекта, поиск,
 * история шагов с откатом, терминал, тесты, git и долгие процессы на сервере.
 * Живёт вне TOOLS/toolContract(): отдельная схема (как kit, browser, live),
 * поэтому контракт ядра не растёт.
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
import { useDevStudio } from './devStudio';
import { wsServerExec, wsServerGit, wsServerProc, wsServerTest } from './wsApi';

export const DEV_TOOL_SCHEMA: ToolSchema = {
  name: 'dev',
  description:
    'Среда разработки: проект как дерево файлов (HTML/CSS/JS, модули, package.json), история шагов с откатом, терминал и тесты на сервере, git. ' +
    'Действия: files; read (path — файл целиком); write (path, content, title?); replace (path, old, new, all?); mkdir (path); delete (path); move (path, to); ' +
    'search (query, regex?); refs (name — где используется); def (name — определение); map (структура, импорты, точки входа); lint; ' +
    'history; undo; redo; rollback (cursor — на какой шаг перемотать, 0 — пусто); preview (сборка страницы); ' +
    'exec (cmd, timeoutMs? — команда в терминале, код возврата и вывод); test (прогон тестов списком); ' +
    'git (op: status|init|diff|log|commit|branches|checkout|reset, message?, path?); proc (op: start|list|logs|stop, cmd? — долгий процесс вроде dev-сервера). ' +
    'Каждая правка файла — отдельный шаг истории с откатом.',
  input_schema: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        description: 'files | read | write | replace | mkdir | delete | move | search | refs | def | map | lint | history | undo | redo | rollback | preview | exec | test | git | proc'
      },
      path: { type: 'string', description: 'Путь файла или папки в проекте (например src/main.js)' },
      content: { type: 'string', description: 'Полное содержимое файла для write' },
      old: { type: 'string', description: 'Что заменить (replace)' },
      new: { type: 'string', description: 'На что заменить (replace)' },
      all: { type: 'boolean', description: 'replace: заменить все вхождения' },
      title: { type: 'string', description: 'Название шага истории' },
      to: { type: 'string', description: 'Новый путь для move' },
      query: { type: 'string', description: 'Строка поиска (search)' },
      regex: { type: 'boolean', description: 'search: искать регулярным выражением' },
      name: { type: 'string', description: 'Имя функции/переменной (refs, def)' },
      cursor: { type: 'number', description: 'Позиция истории для rollback: 0 — до первого шага' },
      cmd: { type: 'string', description: 'Команда терминала (exec) или долгого процесса (proc start)' },
      timeoutMs: { type: 'number', description: 'Лимит времени команды, мс (exec)' },
      op: { type: 'string', description: 'Действие git (status|init|diff|log|commit|branches|checkout|reset) или proc (start|list|logs|stop)' },
      message: { type: 'string', description: 'Сообщение коммита (git commit)' },
      branch: { type: 'string', description: 'Имя ветки (git checkout)' },
      create: { type: 'boolean', description: 'git checkout: создать ветку' },
      rev: { type: 'string', description: 'Точка отката (git reset)' },
      id: { type: 'string', description: 'id процесса (proc logs/stop)' },
      lines: { type: 'number', description: 'Сколько строк логов показать (proc logs)' }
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

async function ensureServer(): Promise<string | null> {
  let st = useDevStudio.getState();
  if (st.server === 'on') return null;
  await st.connectServer();
  st = useDevStudio.getState();
  if (st.server === 'on') return null;
  return (
    'Сервер не подключён: ' +
    (st.serverMsg || 'терминал, тесты и git работают через локальный сервер Project Tor (на компьютере он поднимается сам, для веба — npm start в папке server).')
  );
}

function filesText(): string {
  const st = useDevStudio.getState();
  const rows = wsTree(st.project);
  const files = Object.values(st.project.entries).filter((e) => e.kind === 'file').length;
  const lines = rows.slice(0, 200).map((r) => '  '.repeat(r.depth) + r.name + (r.dir ? '/' : ' (' + r.size + ' Б)'));
  return (
    'Проект «' + st.project.name + '»: файлов ' + files + ', записей ' + rows.length + (rows.length > 200 ? ' (показаны первые 200)' : '') + '\n' +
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

async function gitAction(op: string, input: Record<string, unknown>): Promise<string> {
  const st = useDevStudio.getState();
  const key = op || 'status';
  const body: Record<string, unknown> = { action: key };
  for (const k of ['path', 'message', 'branch', 'create', 'rev']) {
    if (input[k] !== undefined && input[k] !== '') body[k] = input[k];
  }
  const res = (await wsServerGit(st.pid, body)) as unknown as Record<string, unknown>;
  const str = (k: string): string => String(res[k] ?? '');
  if (key === 'status' || key === 'init' || key === 'checkout' || key === 'reset') {
    if (!res.initialized) return 'git ещё не инициализирован — вызови dev git op=init.';
    const files = Array.isArray(res.files) ? (res.files as { path: string; status: string }[]) : [];
    const head = 'Ветка ' + (str('branch') || '—') + ', изменений ' + files.length + '.';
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
  if (key === 'log') {
    const commits = Array.isArray(res.commits) ? (res.commits as { hash: string; author: string; when: string; subject: string }[]) : [];
    if (!commits.length) return 'Коммитов ещё нет.';
    return commits.slice(0, 15).map((c) => c.hash + ' ' + c.when + ' — ' + c.subject + ' (' + c.author + ')').join('\n');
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
  if (key === 'start') return 'Запущен процесс ' + (res.id || '') + ': ' + String(input.cmd || '') + '. Смотри логи через proc op=logs и останавливай proc op=stop.';
  if (key === 'logs') {
    const lines = res.lines ?? [];
    if (!lines.length) return 'Процесс ' + (res.id || '') + ' [' + (res.status || '') + '] — логов пока нет.';
    return 'Процесс ' + (res.id || '') + ' [' + (res.status || '') + (res.exitCode !== null && res.exitCode !== undefined ? ', код ' + res.exitCode : '') + ']\n' + clip(lines.join('\n'), 4000);
  }
  if (key === 'stop') return 'Процесс ' + (res.id || '') + ' остановлен.';
  return JSON.stringify(res).slice(0, 1000);
}

/** Выполняет действие инструмента dev. Возвращает текст-итог для агента. */
export async function runDevAction(input: Record<string, unknown>): Promise<string> {
  const action = String(input?.action ?? 'files').trim().toLowerCase();
  const st = useDevStudio.getState();
  const path = String(input?.path ?? '').trim();

  switch (action) {
    case 'files':
    case 'list':
    case 'tree':
      return filesText();

    case 'read': {
      const entry = st.project.entries[path];
      if (!entry) return 'Файла нет: ' + (path || '(путь не указан)') + '. Список файлов — dev action=files.';
      if (entry.kind === 'dir') return 'Это папка: ' + path + '. Читать можно только файлы.';
      const lines = entry.content.split('\n').length;
      return 'Файл ' + path + ' (' + lines + ' стр., ' + entry.content.length + ' симв.):\n' + entry.content;
    }

    case 'write': {
      if (!path) return 'Нужен path — путь файла в проекте.';
      const text = String(input?.content ?? '').replace(/\r\n?/g, '\n');
      const before = st.project.entries[path];
      if (before && before.kind === 'dir') return 'Это папка: ' + path;
      const was = before && before.kind === 'file' ? before.content : '';
      if (was === text) return 'Файл ' + path + ' не изменился (то же содержимое).';
      const title = String(input?.title ?? '').trim() || 'Правка: ' + path;
      const err = st.writeFile(path, text, title);
      if (err) return 'Не записалось: ' + err;
      const stat = wsDiffStat(wsDiff(was, text));
      return 'Записан ' + path + ' (' + text.split('\n').length + ' стр., +' + stat.add + ' −' + stat.del + '). Шаг истории: «' + title + '». Откатить можно действием rollback или кнопкой в истории.';
    }

    case 'replace': {
      if (!path) return 'Нужен path — путь файла.';
      const entry = st.project.entries[path];
      if (!entry || entry.kind !== 'file') return 'Файла нет: ' + path;
      const oldText = String(input?.old ?? '');
      const newText = String(input?.new ?? '');
      if (!oldText) return 'Нужен old — что заменить.';
      const count = countOccurrences(entry.content, oldText);
      if (!count) return 'В файле ' + path + ' не нашёл этот текст. Прочитай файл (read) и попробуй точнее.';
      const next = input?.all ? entry.content.split(oldText).join(newText) : entry.content.replace(oldText, () => newText);
      const title = String(input?.title ?? '').trim() || 'Правка: ' + path;
      const err = st.writeFile(path, next, title);
      if (err) return 'Не записалось: ' + err;
      const stat = wsDiffStat(wsDiff(entry.content, next));
      return 'Заменено вхождений: ' + (input?.all ? count : 1) + ' из ' + count + ' в ' + path + ' (+' + stat.add + ' −' + stat.del + '). Шаг истории: «' + title + '».';
    }

    case 'mkdir': {
      if (!path) return 'Нужен path — путь папки.';
      const err = st.createFolder(path);
      return err ? 'Не создалась папка: ' + err : 'Папка создана: ' + path;
    }

    case 'delete': {
      if (!path) return 'Нужен path — что удалить.';
      const err = st.removePath(path);
      return err ? 'Не удалилось: ' + err : 'Удалено: ' + path + '. Шаг истории сохранён — можно откатить.';
    }

    case 'move': {
      if (!path || !input?.to) return 'Нужны path и to — откуда и куда перенести.';
      const err = st.movePath(path, String(input.to));
      return err ? 'Не перенеслось: ' + err : 'Перенесено: ' + path + ' → ' + String(input.to);
    }

    case 'search': {
      const q = String(input?.query ?? '').trim();
      if (!q) return 'Нужен query — что искать.';
      const found = wsGrep(st.project, q, { regex: !!input?.regex });
      if (!found.length) return 'По проекту ничего не найдено: ' + q;
      const lines = found.slice(0, 50).map((m) => m.path + ':' + m.line + ': ' + m.text.trim().slice(0, 160));
      return 'Найдено ' + found.length + (found.length > 50 ? ' (показаны первые 50)' : '') + ':\n' + lines.join('\n');
    }

    case 'refs': {
      const name = String(input?.name ?? '').trim();
      if (!name) return 'Нужен name — имя функции или переменной.';
      const refs = wsFindReferences(st.project, name);
      if (!refs.length) return 'Упоминаний не найдено: ' + name;
      return 'Где используется «' + name + '» (' + refs.length + '):\n' + refs.slice(0, 60).map((m) => m.path + ':' + m.line + ': ' + m.text.trim().slice(0, 160)).join('\n');
    }

    case 'def': {
      const name = String(input?.name ?? '').trim();
      if (!name) return 'Нужен name — имя функции или переменной.';
      const d = wsFindDefinition(st.project, name);
      return d ? 'Определение «' + name + '»: ' + d.path + ':' + d.line + ' — ' + d.text.trim().slice(0, 200) : 'Определение «' + name + '» не найдено.';
    }

    case 'map': {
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

    case 'lint': {
      if (!st.issues.length) return 'Линтер и сборка превью: ошибок и предупреждений нет.';
      return 'Замечания (' + st.issues.length + '):\n' + st.issues.slice(0, 40).map((i) => (i.level === 'warn' ? 'предупреждение' : 'ошибка') + ' ' + (i.path || 'проект') + (i.line ? ':' + i.line : '') + ' — ' + i.message).join('\n');
    }

    case 'history': {
      const h = st.history;
      if (!h.steps.length) return 'История пуста — шагов ещё не было.';
      const lines = h.steps.map((s, i) => (i < h.cursor ? '✓ ' : '· ') + '#' + (i + 1) + ' ' + s.title + ' (' + s.changes.length + ' изм.) — ' + new Date(s.at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }));
      return 'История: курсор ' + h.cursor + ' из ' + h.steps.length + '. rollback(cursor) перемотает: 0 — пусто, N — после шага N.\n' + lines.join('\n');
    }

    case 'undo': {
      if (st.history.cursor <= 0) return 'Отменять нечего: история пуста.';
      const title = st.history.steps[st.history.cursor - 1].title;
      st.undoStep();
      return 'Отменён шаг «' + title + '». Курсор истории: ' + useDevStudio.getState().history.cursor + '.';
    }

    case 'redo': {
      if (st.history.cursor >= st.history.steps.length) return 'Повторять нечего: все шаги уже применены.';
      const title = st.history.steps[st.history.cursor].title;
      st.redoStep();
      return 'Повторён шаг «' + title + '». Курсор истории: ' + useDevStudio.getState().history.cursor + '.';
    }

    case 'rollback': {
      if (input?.cursor === undefined) return 'Нужен cursor — позиция истории (0 — до первого шага, N — после шага N). Смотри history.';
      const cur = num(input.cursor, 0, 0, st.history.steps.length);
      st.jumpTo(cur);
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
      const out: string[] = [];
      out.push('$ ' + cmd + ' → ' + (r.timedOut ? 'таймаут ' + timeoutMs + ' мс' : 'код ' + (r.code === null ? '—' : r.code)) + ' за ' + r.durationMs + ' мс');
      if (r.stdout.trim()) out.push(r.stdout.trimEnd());
      if (r.stderr.trim()) out.push('[stderr] ' + r.stderr.trimEnd());
      if (r.timedOut) out.push('Команда не уложилась в лимит и была остановлена (лимит ' + timeoutMs + ' мс, можно поднять timeoutMs до 120000).');
      if (r.issues && r.issues.length) out.push('Замечания:\n' + r.issues.slice(0, 20).map((i) => i.path + (i.line ? ':' + i.line : '') + ' — ' + i.message).join('\n'));
      return clip(out.join('\n'), 6000);
    }

    case 'test': {
      const off = await ensureServer();
      if (off) return off;
      const r = await wsServerTest(useDevStudio.getState().pid, input?.script ? String(input.script) : undefined);
      const out: string[] = [];
      out.push('Тесты: прошло ' + r.passed + ', упало ' + r.failed + ' (' + r.cmd + '; ' + r.source + ')');
      for (const c of r.cases.slice(0, 60)) out.push((c.ok ? '✓ ' : '✗ ') + c.name);
      if (!r.cases.length) {
        if (r.stdout.trim()) out.push(r.stdout.trimEnd());
        if (r.stderr.trim()) out.push('[stderr] ' + r.stderr.trimEnd());
      }
      if (r.timedOut) out.push('Прогон остановлен по лимиту времени.');
      return clip(out.join('\n'), 5000);
    }

    case 'git': {
      const off = await ensureServer();
      if (off) return off;
      return gitAction(String(input?.op ?? 'status'), input ?? {});
    }

    case 'proc': {
      const off = await ensureServer();
      if (off) return off;
      return procAction(String(input?.op ?? 'list'), input ?? {});
    }

    default:
      return 'Неизвестное действие dev: ' + action + '. Доступны: files, read, write, replace, mkdir, delete, move, search, refs, def, map, lint, history, undo, redo, rollback, preview, exec, test, git, proc.';
  }
}

/** Короткая подсказка агенту о среде разработки (в контекст, не в toolContract). */
export function devDigestForAgent(): string {
  try {
    const st = useDevStudio.getState();
    const entries = Object.values(st.project.entries);
    const files = entries.filter((e) => e.kind === 'file').length;
    return (
      '\n\nСреда разработки (инструмент dev): файлов ' + files + ', шагов истории ' + st.history.steps.length +
      ', сервер: ' + (st.server === 'on' ? 'подключён' : 'не подключён (exec/test/git подключат)') + '. ' +
      'dev: files, read, write, replace, mkdir, delete, move, search, refs, def, map, lint, history, undo, redo, rollback, preview, exec, test, git, proc. ' +
      'Правка файлов меняет макет, а правка макета — файлы; результат проверяй через preview/exec/test.'
    ).slice(0, 600);
  } catch {
    return '';
  }
}
