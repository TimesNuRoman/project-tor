/**
 * Стили и маски для фото в браузере.
 */
import {
  FILTER_PRESETS,
  STYLE_PRESETS,
  applyFilter,
  applyMasked,
  applyStyle,
  buildMask,
  findFilter,
  hueRotate,
  maskToLayer,
  mixChannels,
  recolorHue,
  type MaskOptions,
  type StylePreset
} from '@panel/core';
import { adjustPhoto, backgroundShare, type PixelImage } from '@panel/core';
import { loadImageForPixels } from './imageLoad';

export type StyleOp =
  | { kind: 'style'; preset: string; grade?: Record<string, number> }
  | { kind: 'mask'; opts: MaskOptions; edit?: 'grade' | 'style' | 'brighten' }
  | { kind: 'mask_layer'; opts: MaskOptions }
  | { kind: 'filter'; preset: string }
  | { kind: 'hue'; degrees: number }
  | { kind: 'recolor'; from: string; to: string; tolerance?: number; amount?: number }
  | { kind: 'channels'; r?: 'r' | 'g' | 'b'; g?: 'r' | 'g' | 'b'; b?: 'r' | 'g' | 'b' };

export interface StyleResult {
  src: string;
  note: string;
  /** Доля фона после обработки (для стиля — чтобы честно показать прозрачность). */
  background?: number;
}

/** Готовит пиксели картинки к обработке. */
async function loadPixels(src: string): Promise<{
  pixels: PixelImage;
  put: (p: PixelImage) => string;
}> {
  const loaded = await loadImageForPixels(src);
  const img = loaded.img;
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || img.width;
  canvas.height = img.naturalHeight || img.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('канвас недоступен');
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const put = (p: PixelImage) => {
    const out = ctx.createImageData(p.width, p.height);
    out.data.set(p.data);
    ctx.putImageData(out, 0, 0);
    return canvas.toDataURL('image/png');
  };
  return { pixels: { data: data.data, width: canvas.width, height: canvas.height }, put };
}

/** Применяет стиль или маску к картинке. */
export async function applyStyleOp(src: string, op: StyleOp): Promise<StyleResult> {
  const { pixels, put } = await loadPixels(src);

  if (op.kind === 'style') {
    const preset = STYLE_PRESETS.find((p) => p.id === op.preset);
    if (!preset) {
      const known = STYLE_PRESETS.map((p) => p.id).join(', ');
      throw new Error('нет такого стиля. Доступны: ' + known);
    }
    let result = applyStyle(pixels, preset);
    if (op.grade) {
      const g = op.grade;
      result = adjustPhoto(result, {
        exposure: g.exposure,
        contrast: g.contrast,
        saturation: g.saturation,
        temperature: g.temperature,
        sharpen: g.sharpen,
        blur: g.blur,
        vignette: g.vignette,
        grain: g.grain
      });
    }
    return {
      src: put(result),
      note: 'Стиль «' + preset.label + '» применён.',
      background: backgroundShare(result)
    };
  }

  if (op.kind === 'mask_layer') {
    const mask = buildMask(pixels, op.opts);
    const layer = maskToLayer(pixels, mask);
    return { src: put(layer), note: 'Маска собрана отдельным слоем.' };
  }

  if (op.kind === 'filter') {
    const preset = findFilter(op.preset);
    if (!preset) {
      const known = FILTER_PRESETS.map((f) => f.id).join(', ');
      throw new Error('нет такого фильтра. Доступны: ' + known);
    }
    const result = applyFilter(pixels, preset);
    return { src: put(result), note: 'Фильтр «' + preset.label + '» применён.' };
  }

  if (op.kind === 'hue') {
    const result = hueRotate(pixels, op.degrees);
    return {
      src: put(result),
      note:
        'Оттенок сдвинут на ' +
        op.degrees +
        '°' +
        (Math.abs(op.degrees) === 120 ? ' (зелёный → синий)' : '') +
        '.'
    };
  }

  if (op.kind === 'recolor') {
    const result = recolorHue(pixels, {
      from: op.from,
      to: op.to,
      tolerance: op.tolerance,
      amount: op.amount
    });
    return { src: put(result), note: 'Цвет ' + op.from + ' перекрашен в ' + op.to + '.' };
  }

  if (op.kind === 'channels') {
    const result = mixChannels(pixels, { r: op.r, g: op.g, b: op.b });
    return { src: put(result), note: 'Каналы переставлены.' };
  }

  // Правка только внутри маски.
  const mask = buildMask(pixels, op.opts);
  const edit = op.edit ?? 'grade';
  const result = applyMasked(pixels, mask, (srcPixels) => {
    if (edit === 'style') {
      const preset = STYLE_PRESETS[0];
      return applyStyle(srcPixels, preset);
    }
    if (edit === 'brighten') {
      return adjustPhoto(srcPixels, { exposure: 0.35 });
    }
    return adjustPhoto(srcPixels, { exposure: 0.2, contrast: 0.15, saturation: 0.1 });
  });
  return { src: put(result), note: 'Правка применена по маске.' };
}

export { STYLE_PRESETS, type StylePreset };
