/**
 * Общие правила разбора блоков кода в ответах агента.
 *
 * Живой страницей считается HTML-блок: ```html … ``` (закрытый или оборванный
 * в конце уже готового ответа) и блок без языка, в котором лежит HTML-документ.
 * Разбор терпит заборы из четырёх и более символов и тильды.
 */

export interface FenceOpen {
  ch: string;
  len: number;
  lang: string;
  rest: string;
}

export function fenceOpen(line: string): FenceOpen | null {
  const m = /^\s*(`{3,}|~{3,})\s*([^\s`]*)?\s*(.*)$/.exec(line);
  if (!m) return null;
  return { ch: m[1][0], len: m[1].length, lang: (m[2] ?? '').toLowerCase(), rest: m[3] ?? '' };
}

export function fenceClose(line: string, ch: string, len: number): boolean {
  const m = /^\s*(`{3,}|~{3,})\s*$/.exec(line);
  if (!m) return false;
  return m[1][0] === ch && m[1].length >= len;
}

export function isHtmlLang(lang: string): boolean {
  const l = (lang || '').toLowerCase();
  return l === 'htm' || l === 'html' || l === 'htmx' || l.startsWith('html');
}

/** Похоже ли содержимое на HTML-документ (для блока без языка). */
export function looksLikeHtmlDoc(code: string): boolean {
  const c = (code || '').replace(/^\uFEFF/, '').trimStart().toLowerCase();
  if (c.startsWith('<!doctype html')) return true;
  if (c.startsWith('<html')) return true;
  return c.includes('<body') && c.includes('</html>');
}

/** Блок нужно показывать как живую страницу. */
export function isLiveBlock(lang: string, code: string): boolean {
  if (isHtmlLang(lang)) return true;
  return !lang && looksLikeHtmlDoc(code);
}

/**
 * Если готовый ответ оборвался на открытом html-блоке (модель не дописала
 * закрывающий забор), дописываем его — тогда чат покажет страницу, а текст
 * после блока (например, пометка о сохранении в Библиотеку) не попадёт в код.
 */
export function closeOpenLiveFence(text: string): string {
  const src = text ?? '';
  if (!src.includes('```') && !src.includes('~~~')) return src;
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  let open: FenceOpen | null = null;
  let start = 0;
  for (let i = 0; i < lines.length; i++) {
    if (!open) {
      const op = fenceOpen(lines[i]);
      if (op) {
        open = op;
        start = i;
      }
    } else if (fenceClose(lines[i], open.ch, open.len)) {
      open = null;
    }
  }
  if (!open) return src;
  const code = lines.slice(start + 1).join('\n');
  if (!isLiveBlock(open.lang, code)) return src;
  return src + '\n' + open.ch.repeat(open.len);
}

/**
 * Вставляет фрагмент разметки (обычно <script> или <base>) как можно раньше:
 * сразу после <head …>, иначе после <html …> или <!doctype>, иначе в начало.
 * Так зонд успевает встать до скриптов страницы.
 */
export function withHeadSnippet(code: string, snippet: string): string {
  const lower = code.toLowerCase();
  const firstScript = lower.indexOf('<script');
  const limit = firstScript < 0 ? lower.length : firstScript;
  const head = lower.indexOf('<head', 0);
  if (head >= 0 && head < limit) {
    const end = code.indexOf('>', head);
    if (end >= 0 && end < limit) return code.slice(0, end + 1) + snippet + code.slice(end + 1);
  }
  const html = lower.indexOf('<html', 0);
  if (html >= 0 && html < limit) {
    const end = code.indexOf('>', html);
    if (end >= 0 && end < limit) return code.slice(0, end + 1) + snippet + code.slice(end + 1);
  }
  if (lower.startsWith('<!doctype')) {
    const end = code.indexOf('>');
    if (end >= 0) return code.slice(0, end + 1) + snippet + code.slice(end + 1);
  }
  return snippet + code;
}
