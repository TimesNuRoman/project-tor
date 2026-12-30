/**
 * Выжимка длинного вывода консоли для контекста агента.
 *
 * Короткий вывод уходит как есть. Длинный (сборка, прогон тестов, лог сервера)
 * остаётся на диске, а агенту возвращается выжимка: начало, строки с ошибками
 * из середины и конец — плюс путь к полному логу. Здесь только чистые функции.
 */

/** Вывод длиннее этого числа знаков уже не отдаём в модель целиком (до порога — как есть). */
export const CONSOLE_DIGEST_THRESHOLD = 24000;
/** Длина одной строки выжимки. */
export const CONSOLE_DIGEST_LINE_MAX = 400;
export const CONSOLE_DIGEST_HEAD_LINES = 10;
export const CONSOLE_DIGEST_TAIL_LINES = 10;
export const CONSOLE_DIGEST_ERROR_LINES = 12;

/** Строка похожа на ошибку (JS/TS, питон, Go, тесты, русские сообщения). */
const ERROR_RE =
  /(^|[\s:])error([\s:!]|$)|err!|exception|traceback|fatal|panic|failed|failure|FAIL\b|not found|cannot|can't|refused|denied|ERR_|TypeError|ReferenceError|SyntaxError|RangeError|AssertionError|✗|✖|ошибк|не найден|не удалось|провал|исключени/i;

export interface ConsoleDigest {
  /** Вывод был длиннее порога и ужат в выжимку. */
  big: boolean;
  /** Текст, который уходит агенту. */
  head: string;
  chars: number;
  lines: number;
  /** Сколько строк с ошибками попало в выжимку. */
  errorLines: number;
}

function clipLine(s: string, max: number): string {
  const t = String(s ?? '');
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}

/** Собирает выжимку длинного вывода: начало, ошибки середины, конец. */
export function buildConsoleDigest(
  raw: string,
  opts?: { threshold?: number; lineMax?: number; headLines?: number; tailLines?: number; errorLines?: number }
): ConsoleDigest {
  const text = String(raw ?? '');
  const threshold = Math.max(200, Number(opts?.threshold) || CONSOLE_DIGEST_THRESHOLD);
  const lineMax = Math.max(60, Number(opts?.lineMax) || CONSOLE_DIGEST_LINE_MAX);
  const headN = Math.max(1, Number(opts?.headLines) || CONSOLE_DIGEST_HEAD_LINES);
  const tailN = Math.max(1, Number(opts?.tailLines) || CONSOLE_DIGEST_TAIL_LINES);
  const errN = Math.max(1, Number(opts?.errorLines) || CONSOLE_DIGEST_ERROR_LINES);
  const all = text.split(/\r?\n/);
  if (text.length <= threshold) {
    return { big: false, head: text, chars: text.length, lines: all.length, errorLines: 0 };
  }
  const total = all.length;
  const headEnd = Math.min(headN, total);
  const tailStart = Math.max(headEnd, total - tailN);
  const out: string[] = [];
  for (let i = 0; i < headEnd; i++) out.push(clipLine(all[i], lineMax));
  let errs: string[] = [];
  if (tailStart > headEnd) {
    const skipped = all.slice(headEnd, tailStart);
    const skippedChars = skipped.reduce((s, l) => s + l.length + 1, 0);
    const seen = new Set<string>();
    const picked: string[] = [];
    for (let i = headEnd; i < tailStart && picked.length < errN; i++) {
      const line = all[i];
      if (!line.trim() || !ERROR_RE.test(line)) continue;
      const c = clipLine(line.trim(), lineMax);
      if (seen.has(c)) continue;
      seen.add(c);
      picked.push(i + 1 + ': ' + c);
    }
    errs = picked;
    out.push(
      '… [строки ' + (headEnd + 1) + '–' + tailStart + ' пропущены: ' + skipped.length + ' стр., ' + skippedChars +
        ' знаков — полный вывод сохранён в файл, нужный кусок читай с offset/limit] …'
    );
    if (picked.length) {
      out.push('Ошибки и важные строки из середины:');
      out.push(...picked);
    } else {
      out.push('(явных ошибок в середине нет)');
    }
    for (let i = tailStart; i < total; i++) out.push(clipLine(all[i], lineMax));
  }
  return { big: true, head: out.join('\n'), chars: text.length, lines: total, errorLines: errs.length };
}
