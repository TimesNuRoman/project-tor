/**
 * Сохранение полного вывода консоли в папку проекта (`.panel/logs/`) и готовый
 * ответ агенту: короткий вывод — как есть, длинный — выжимка и путь к полному логу.
 * Папка `.panel/` не попадает в git status: сервер дописывает её в .git/info/exclude.
 */
import { wsServerFs, wsServerTree } from './wsApi';
import { useDevStudio } from './devStudio';
import { buildConsoleDigest } from './consoleDigest';

let dirCache: { pid: string; dir: string; at: number } | null = null;

/** Записать лог в `.panel/logs/` проекта на сервере. Возвращает путь внутри проекта. */
export async function saveConsoleLog(
  kind: string,
  text: string
): Promise<{ path: string; dir?: string; bytes: number } | null> {
  try {
    const pid = useDevStudio.getState().pid;
    if (!pid) return null;
    const d = new Date();
    const p2 = (n: number) => String(n).padStart(2, '0');
    const stamp =
      d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) + '-' + p2(d.getHours()) + p2(d.getMinutes()) + p2(d.getSeconds());
    const rand = Math.random().toString(36).slice(2, 6);
    const safeKind = String(kind || 'log').replace(/[^a-z0-9_-]+/gi, '-').slice(0, 20) || 'log';
    const path = '.panel/logs/' + safeKind + '-' + stamp + '-' + rand + '.log';
    const r = await wsServerFs(pid, { op: 'write', path, content: text });
    if (!r || r.ok === false) return null;
    let dir: string | undefined;
    try {
      const now = Date.now();
      if (dirCache && dirCache.pid === pid && now - dirCache.at < 30000) {
        dir = dirCache.dir;
      } else {
        const tree = await wsServerTree(pid);
        if (tree?.ok && tree.dir) {
          dir = tree.dir;
          dirCache = { pid, dir, at: now };
        }
      }
    } catch {
      /* путь к папке не критичен */
    }
    return { path, ...(dir ? { dir } : {}), bytes: Number(r.bytes) || text.length };
  } catch {
    return null;
  }
}

/**
 * Ответ инструмента с выводом команды: длинный вывод сохраняется в файл, агенту —
 * выжимка (начало, ошибки, конец) и путь, чтобы прочитать нужный кусок или поручить ветке.
 */
export async function digestConsoleSummary(kind: string, full: string): Promise<string> {
  const d = buildConsoleDigest(full);
  if (!d.big) return full;
  const saved = await saveConsoleLog(kind, full);
  const where = saved
    ? '\n\nПолный вывод (' + d.lines + ' стр., ' + d.chars + ' знаков) сохранён в файл: ' + saved.path +
      (saved.dir ? ' (папка: ' + saved.dir + ')' : '') +
      '. Нужные строки читай кусками: dev read path=' + saved.path + ' offset=<с какой строки, с 0> limit=<сколько строк>' +
      '. Или перенаправь вывод в файл (cmd > out.log) и читай его так же; можно поручить разбор веткой: branch mode=research scope=' + saved.path + '.'
    : '\n\n(Полный вывод не сохранён: сервер не подключён. Перенаправь вывод в файл (cmd > out.log) или сузь команду.)';
  return d.head + where;
}
