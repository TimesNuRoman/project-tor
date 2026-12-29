import { activeSheetOf, codeIsEmpty, codeSvg, type Document } from '@panel/core';
import { captureSvgArea } from './webFetch';

let svgEl: SVGSVGElement | null = null;
let docGetter: (() => Document) | null = null;

/** Канвас регистрирует свой SVG, чтобы агент мог его сфотографировать. */
export function registerCanvasSvg(el: SVGSVGElement | null): void {
  svgEl = el;
}

/** Канвас отдаёт текущий документ: для снимка кодового листа нужен исходник. */
export function registerCanvasDoc(get: (() => Document) | null): void {
  docGetter = get;
}

/** Снимок текущего листа в PNG (data URL). */

/** Пиксельный diff двух снимков: что реально изменилось за ход. */
export async function captureDiff(before: string, after: string): Promise<string | null> {
  const load = (src: string) =>
    new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('снимок не загрузился'));
      img.src = src;
    });
  try {
    const [a, b] = await Promise.all([load(before), load(after)]);
    const w = Math.min(a.width, b.width);
    const h = Math.min(a.height, b.height);
    if (!w || !h) return null;
    const ca = document.createElement('canvas');
    const cb = document.createElement('canvas');
    ca.width = w;
    ca.height = h;
    cb.width = w;
    cb.height = h;
    const ga = ca.getContext('2d');
    const gb = cb.getContext('2d');
    if (!ga || !gb) return null;
    ga.drawImage(a, 0, 0, w, h);
    gb.drawImage(b, 0, 0, w, h);
    const da = ga.getImageData(0, 0, w, h).data;
    const db = gb.getImageData(0, 0, w, h).data;
    const out = ga.createImageData(w, h);
    let changed = 0;
    for (let i = 0; i < da.length; i += 4) {
      const delta = Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]);
      if (delta > 24) {
        changed += 1;
        out.data[i] = 255;
        out.data[i + 1] = 40;
        out.data[i + 2] = 90;
        out.data[i + 3] = 255;
      } else {
        out.data[i] = db[i] * 0.4 + 255 * 0.6;
        out.data[i + 1] = db[i + 1] * 0.4 + 255 * 0.6;
        out.data[i + 2] = db[i + 2] * 0.4 + 255 * 0.6;
        out.data[i + 3] = 255;
      }
    }
    if (!changed) return null;
    ga.putImageData(out, 0, 0);
    return ca.toDataURL('image/png');
  } catch {
    return null;
  }
}
export async function captureSheet(
  size: { w: number; h: number },
  width = 1100,
  region?: { x: number; y: number; w: number; h: number }
): Promise<string | null> {
  const doc = docGetter?.();
  const code = doc ? activeSheetOf(doc)?.code : null;
  if (code && !codeIsEmpty(code)) {
    // Лист в режиме кода: снимок — статичная отрисовка страницы (скрипты в снимке не работают).
    const holder = document.createElement('div');
    holder.innerHTML = codeSvg(code, { w: size.w, h: size.h, background: doc?.background });
    const svg = holder.querySelector('svg');
    if (!svg) return null;
    return captureSvgArea(svg, region ?? { x: 0, y: 0, w: size.w, h: size.h }, width);
  }
  return captureSvgArea(svgEl, region ?? { x: 0, y: 0, w: size.w, h: size.h }, width);
}
