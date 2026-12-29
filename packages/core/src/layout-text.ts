/**
 * Метрики текста для контентных плагинов: ширина строки, перенос по словам
 * и высота блока. Чистые функции без DOM — оценка приблизительная, поэтому
 * генераторы добавляют запас и ставят следующий узел от расчётной высоты.
 */

const SPACE_FACTOR = 0.28;
const WIDE_FACTOR = 0.56;
const NORMAL_FACTOR = 0.5;

function norm(text: unknown): string {
  return typeof text === 'string' ? text.replace(/\r\n?/g, '\n') : '';
}

/** Ширина строки текста в пикселях (оценка по числу символов). */
export function textLineWidth(text: string, fontSize: number, weight = 400): number {
  const src = norm(text);
  if (!src) return 0;
  const fs = typeof fontSize === 'number' && Number.isFinite(fontSize) ? fontSize : 0;
  const charW = fs * (weight >= 600 ? WIDE_FACTOR : NORMAL_FACTOR);
  const spaceW = fs * SPACE_FACTOR;
  let sum = 0;
  for (const ch of src) {
    if (ch === '\n') continue;
    if (ch === ' ' || ch === '\t') sum += spaceW;
    else sum += charW;
  }
  return sum;
}

/** Делит слово, которое шире строки, на куски по символам. */
function breakWord(word: string, width: number, fontSize: number, weight: number): string[] {
  const parts: string[] = [];
  let cur = '';
  for (const ch of word) {
    const next = cur + ch;
    if (cur && textLineWidth(next, fontSize, weight) > width) {
      parts.push(cur);
      cur = ch;
    } else {
      cur = next;
    }
  }
  if (cur) parts.push(cur);
  return parts;
}

/**
 * Переносит текст по ширине: абзацы по \n, жадный перенос по словам,
 * слово шире строки ломается по символам. Пустой текст — пустой список.
 */
export function wrapLines(text: string, width: number, fontSize: number, weight = 400): string[] {
  const src = norm(text);
  if (!src.trim()) return [];
  const w = typeof width === 'number' && Number.isFinite(width) ? width : 0;
  const out: string[] = [];
  for (const para of src.split('\n')) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (!words.length) continue;
    if (w <= 0) {
      out.push(...words);
      continue;
    }
    let line = '';
    for (const word of words) {
      const candidate = line ? line + ' ' + word : word;
      if (textLineWidth(candidate, fontSize, weight) <= w) {
        line = candidate;
        continue;
      }
      if (line) {
        out.push(line);
        line = '';
      }
      if (textLineWidth(word, fontSize, weight) <= w) {
        line = word;
      } else {
        const pieces = breakWord(word, w, fontSize, weight);
        for (let i = 0; i < pieces.length - 1; i++) out.push(pieces[i]);
        line = pieces[pieces.length - 1] ?? '';
      }
    }
    if (line) out.push(line);
  }
  return out;
}

/** Высота текстового блока: число строк × кегль × интерлиньяж (пусто — 0). */
export function textBlockHeight(
  text: string,
  width: number,
  fontSize: number,
  weight: number,
  lineHeight: number
): number {
  const lines = wrapLines(text, width, fontSize, weight);
  if (!lines.length) return 0;
  const fs = typeof fontSize === 'number' && Number.isFinite(fontSize) ? fontSize : 0;
  const lh = typeof lineHeight === 'number' && Number.isFinite(lineHeight) && lineHeight > 0 ? lineHeight : 1.25;
  return lines.length * fs * lh;
}
