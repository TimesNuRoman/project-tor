/**
 * Раскладка текста: перенос по ширине и честная высота блока.
 *
 * Раньше высота текста считалась «на глаз» — по числу символов. Из-за
 * этого длинные строки вылезали за рамку и наезжали на соседние блоки:
 * в макете один заголовок ложился поверх другого.
 *
 * Здесь текст переносится по словам и по ширине, а высота считается
 * из числа реальных строк. Ширина символа зависит от шрифта и веса,
 * поэтому для точного измерения можно передать счётчик (measureText).
 */

/** Измеряет ширину строки в пикселях. */
export type MeasureText = (text: string, fontSize: number, fontWeight: number, fontFamily: string) => number;

/** Средняя ширина символа для шрифта — приближение для расчётов без DOM. */
const NARROW = new Set('ijkltfIJ.,:;!|’()[]{}/\\');
const WIDE = new Set('МШЩЖЮФАБВГДЁЖЗИЙКЛНОПРСТУХЦЧЭЯ@%mMW');
const UPPER = new Set('ABCDEFGHIJKLMNOPQRSTUVWXYZ');

function charFactor(ch: string): number {
  if (ch === ' ') return 0.28;
  if (NARROW.has(ch)) return 0.3;
  if (WIDE.has(ch)) return 0.72;
  if (UPPER.has(ch)) return 0.63;
  if (ch >= '0' && ch <= '9') return 0.56;
  if (ch >= 'а' && ch <= 'я') return 0.56;
  return 0.52;
}

/** Ширина текста без DOM: приближение по алфавиту. */
export function approximateTextWidth(
  text: string,
  fontSize: number,
  fontWeight = 400,
  fontFamily = 'Manrope, system-ui, sans-serif'
): number {
  let sum = 0;
  for (const ch of text) sum += charFactor(ch);
  const weightFactor = fontWeight >= 700 ? 1.06 : fontWeight >= 600 ? 1.02 : 1;
  // У моноширинных шрифтов ширина фиксированная.
  const mono = /mono/i.test(fontFamily);
  const base = mono ? 0.6 : 0.55;
  return sum * fontSize * base * weightFactor;
}

export interface TextLayoutOptions {
  fontSize: number;
  fontWeight?: number;
  fontFamily?: string;
  lineHeight?: number;
  /** Ширина блока, в которую вписывается текст. */
  width: number;
  /** Точный измеритель ширины (из canvas, если он есть). */
  measure?: MeasureText;
}

export interface TextLayout {
  /** Разбивка по строкам — уже с переносами. */
  lines: string[];
  /** Высота блока в пикселях. */
  height: number;
  /** Ширина самой длинной строки. */
  widest: number;
}

/** Переносит текст по ширине: по словам, а длинное слово — по буквам. */
export function layoutText(text: string, opts: TextLayoutOptions): TextLayout {
  const {
    fontSize,
    fontWeight = 400,
    fontFamily = 'Manrope, system-ui, sans-serif',
    lineHeight = 1.25,
    width,
    measure
  } = opts;
  const maxWidth = Math.max(1, width);
  const widthOf = (s: string): number =>
    measure
      ? measure(s, fontSize, fontWeight, fontFamily)
      : approximateTextWidth(s, fontSize, fontWeight, fontFamily);

  const out: string[] = [];
  for (const paragraph of text.split('\n')) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (!words.length) {
      out.push('');
      continue;
    }
    let line = '';
    for (const word of words) {
      const candidate = line ? line + ' ' + word : word;
      if (widthOf(candidate) <= maxWidth || !line) {
        // Слово может оказаться длиннее рамки — рвём его по буквам.
        if (!line && widthOf(candidate) > maxWidth) {
          let chunk = '';
          for (const ch of candidate) {
            if (widthOf(chunk + ch) > maxWidth && chunk) {
              out.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          line = chunk;
        } else {
          line = candidate;
        }
        continue;
      }
      out.push(line);
      line = word;
    }
    if (line) out.push(line);
  }

  const lines = out.length ? out : [''];
  const widest = lines.reduce((acc, l) => Math.max(acc, widthOf(l)), 0);
  const height = Math.max(1, lines.length * Math.round(fontSize * lineHeight));
  return { lines, height, widest };
}

/** Высота текстового блока по ширине — для раскладки. */
export function textBlockHeight(text: string, opts: TextLayoutOptions): number {
  return layoutText(text, opts).height;
}
