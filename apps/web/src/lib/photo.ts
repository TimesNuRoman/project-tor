/**
 * Работа с фотографией в браузере: canvas + алгоритмы ядра.
 */
import {
  adjustPhoto,
  backgroundShare,
  cloneStamp,
  healSpot,
  objectShadow,
  removeBackground,
  applyBackgroundMatte,
  smartColorCorrect,
  smartRemoveBackground,
  toneHistogram,
  transparentShare,
  upscaleSize,
  autoTone,
  autoWhiteBalance,
  colorGrade,
  detailPhoto,
  tonePhoto,
  buildSelection,
  applySelectionEffect,
  decontaminateImage,
  areaMask,
  contentAwareFill,
  removeObjects,
  healRegion,
  portraitRetouch,
  redEyeRemove,
  skinMask,
  focusEffect,
  parsePoints as parseSelPoints,
  TONE_PRESETS,
  COLOR_PRESETS,
  DETAIL_PRESETS,
  type AdjustOptions,
  type AreaShape,
  type AreaSpec,
  type ApplySelectionOptions,
  type AutoToneResult,
  type ContentFillOptions,
  type FocusOptions,
  type ObjectRemoveOptions,
  type PortraitOptions,
  type RedEyeOptions,
  type SelectEffect,
  type SelectOptions,
  type CloneOptions,
  type ColorOptions,
  type DetailOptions,
  type HealOptions,
  type HslAdjust,
  type HslMixOptions,
  type ObjectShadowOptions,
  type PixelImage,
  type RemoveBgOptions,
  type SmartBgOptions,
  type SmartColorOptions,
  type ToneOptions,
  type WhiteBalanceResult,
  rotatePhoto,
  flipPhoto,
  cropPhoto,
  detectHorizon,
  straightenPhoto,
  perspectiveMatrix,
  perspectivePhoto,
  lensCorrectPhoto,
  liquifyPhoto,
  stylizePhoto,
  type RotateOptions,
  type FlipOptions,
  type CropOptions,
  type StraightenOptions,
  type PerspectiveOptions,
  type LensCorrectOptions,
  type LiquifyOptions,
  type StylizeOptions
} from '@panel/core';
import { loadImageForPixels } from './imageLoad';
import { neuralMatte } from './neuralMatte';

/** Композитная ретушь: снятие фона и выравнивание тона за один проход. */
export interface RetouchOptions {
  /** Как снимать фон: auto — от краёв, color — по цвету, none — не трогать. */
  remove?: 'auto' | 'color' | 'none';
  /** Цвет фона для remove = color (невалидный — #ffffff). */
  color?: string;
  /** Допуск к фону 0..255 (по умолчанию 42). */
  tolerance?: number;
  /** Проходы сглаживания маски 0..8 (по умолчанию 1). */
  feather?: number;
  /** Контраст после снятия фона, -1..1 (0 — не менять). */
  contrast?: number;
  /** Насыщенность после снятия фона, -1..1 (0 — не менять). */
  saturation?: number;
  /** Резкость после снятия фона, 0..2 (0 — не менять). */
  sharpen?: number;
}

export type PhotoOp =
  | { kind: 'remove_bg'; opts?: RemoveBgOptions }
  | { kind: 'retouch'; opts?: RetouchOptions }
  | { kind: 'smart_bg'; opts?: SmartBgOptions & { engine?: 'neural' | 'color' } }
  | { kind: 'auto_color'; opts?: SmartColorOptions }
  | { kind: 'object_shadow'; opts?: ObjectShadowOptions & { cut?: boolean } }
  | { kind: 'heal'; opts: HealOptions }
  | { kind: 'clone'; opts: CloneOptions }
  | { kind: 'adjust'; opts?: AdjustOptions }
  | { kind: 'tone'; opts?: ToneOptions }
  | { kind: 'color'; opts?: ColorOptions }
  | { kind: 'detail'; opts?: DetailOptions }
  | { kind: 'select'; opts?: SelectOptions; effect: ApplySelectionOptions }
  | { kind: 'content_fill'; opts: AreaSpec & ContentFillOptions }
  | { kind: 'remove_object'; opts: ObjectRemoveOptions }
  | { kind: 'portrait'; opts?: PortraitOptions }
  | { kind: 'focus'; opts?: FocusOptions }
  | { kind: 'redeye'; opts?: RedEyeOptions }
  | { kind: 'rotate'; opts?: RotateOptions }
  | { kind: 'flip'; opts?: FlipOptions }
  | { kind: 'crop'; opts?: CropOptions }
  | { kind: 'straighten'; opts?: StraightenOptions }
  | { kind: 'perspective'; opts?: PerspectiveOptions }
  | { kind: 'lens_correct'; opts?: LensCorrectOptions }
  | { kind: 'liquify'; opts?: LiquifyOptions }
  | { kind: 'stylize'; opts: StylizeOptions }
  | { kind: 'upscale'; factor: number };

export interface PhotoResult {
  /** Готовая картинка в data URL (при skipped — исходный src). */
  src: string;
  /** Доля фона после обработки. */
  background: number;
  /** Гистограмма яркости. */
  histogram: number[];
  /** Что сделано — строкой для агента и панели. */
  note: string;
  /** Размер результата в пикселях. */
  width: number;
  height: number;
  /** Размер исходника — чтобы понять, что холст вырос (тень). */
  fromWidth: number;
  fromHeight: number;
  /** Операция пропущена защитной проверкой: узел менять не нужно. */
  skipped?: boolean;
}

/** Цвет в допустимом формате: #rgb, #rgba, #rrggbb, #rrggbbaa, rgb()/rgba(). */
const COLOR_RE = /^(#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})|rgba?\([^)]*\))$/;

/** Цвет из ввода: невалидная строка заменяется дефолтом (не белым «по случайности»). */
export function normalizeColor(v: unknown, fallback: string): string {
  const s = typeof v === 'string' ? v.trim() : '';
  return s && COLOR_RE.test(s) ? s : fallback;
}

/** Конечное число из опции: не-число и NaN заменяются дефолтом. */
function optNum(v: unknown, def: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : def;
}

/** Опция с диапазоном: как в движке — NaN и не-число дают дефолт, крайности упираются в границу. */
function optClamp(v: unknown, lo: number, hi: number, def: number): number {
  const n = typeof v === 'number' && !Number.isNaN(v) ? v : def;
  return n < lo ? lo : n > hi ? hi : n;
}

function samePixels(a: PixelImage, b: PixelImage): boolean {
  if (a.width !== b.width || a.height !== b.height || a.data.length !== b.data.length) return false;
  for (let i = 0; i < a.data.length; i++) if (a.data[i] !== b.data[i]) return false;
  return true;
}

/** Число для сообщения: округление до 2 знаков; у контраста и насыщенности знак всегда. */
function fmtNum(v: number, signed: boolean): string {
  const s = String(Math.round(v * 100) / 100);
  return signed && v > 0 ? '+' + s : s;
}

/** Загрузка картинки для обработки пикселей. */
async function loadImage(src: string): Promise<HTMLImageElement> {
  const loaded = await loadImageForPixels(src);
  return loaded.img;
}

function toCanvas(img: HTMLImageElement): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || img.width;
  canvas.height = img.naturalHeight || img.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('канвас недоступен');
  ctx.drawImage(img, 0, 0);
  return { canvas, ctx };
}

function readPixels(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D): PixelImage {
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { data: data.data, width: canvas.width, height: canvas.height };
}

function writePixels(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  img: PixelImage
): void {
  const out = ctx.createImageData(img.width, img.height);
  out.data.set(img.data);
  ctx.putImageData(out, 0, 0);
}

/** Параметр задан явно: конечное число, отличное от дефолта. */
function given(v: number | undefined, def: number): boolean {
  return typeof v === 'number' && Number.isFinite(v) && Math.abs(v - def) > 1e-9;
}

const round3 = (v: number): string => String(Math.round(v * 1000) / 1000);

/** Элемент списка пресетов по id (none и пусто → undefined). */
function presetById<T extends { id: string; label: string }>(list: T[], id: string | undefined): T | undefined {
  if (!id || id === 'none') return undefined;
  return list.find((p) => p.id === id);
}

/** Есть ли в кривых хоть одна непустая линия (2+ точки). */
function hasCurves(c: ToneOptions['curves']): boolean {
  if (!c) return false;
  for (const k of ['rgb', 'r', 'g', 'b', 'luma'] as const) {
    const pts = c[k];
    if (Array.isArray(pts) && pts.length >= 2) return true;
  }
  return false;
}

/** Уровни отличаются от нейтральных. */
function hasLevels(l: ToneOptions['levels']): boolean {
  if (!l) return false;
  return (
    given(l.inBlack, 0) || given(l.inWhite, 255) || given(l.gamma, 1) || given(l.outBlack, 0) || given(l.outWhite, 255)
  );
}

/** У HDR есть активный шаг. */
function hasHdr(h: ToneOptions['hdr']): boolean {
  return !!h && (given(h.strength, 0) || given(h.detail, 0));
}

/** Тон задан пустыми параметрами. */
function toneNeutral(o: ToneOptions): boolean {
  if (o.preset && o.preset !== 'none') return false;
  if (
    given(o.exposure, 0) || given(o.contrast, 0) || given(o.shadows, 0) ||
    given(o.highlights, 0) || given(o.clarity, 0) || given(o.dehaze, 0)
  ) return false;
  return !hasCurves(o.curves) && !hasLevels(o.levels) && !hasHdr(o.hdr);
}

/** Явные шаги тона, кроме пресета (для автотона). */
function toneExplicit(o: ToneOptions): boolean {
  if (
    given(o.exposure, 0) || given(o.contrast, 0) || given(o.shadows, 0) ||
    given(o.highlights, 0) || given(o.clarity, 0) || given(o.dehaze, 0)
  ) return true;
  return hasCurves(o.curves) || hasLevels(o.levels) || hasHdr(o.hdr);
}

/** Только dehaze > 0 и больше ничего. */
function toneOnlyDehaze(o: ToneOptions): boolean {
  if (!(typeof o.dehaze === 'number' && o.dehaze > 0)) return false;
  const rest: ToneOptions = { ...o, dehaze: 0 };
  return toneNeutral(rest);
}

/** Автотон вернул значения по умолчанию — исправлять нечего. */
function autoIsNeutral(a: AutoToneResult): boolean {
  return (
    !given(a.inBlack, 0) && !given(a.inWhite, 255) && !given(a.gamma, 1) &&
    !given(a.shadows, 0) && !given(a.highlights, 0) && !given(a.contrast, 0) && !given(a.exposure, 0)
  );
}

/** Эффективные опции тона: пресет + явные поля поверх (для строки-отчёта). */
function effectiveTone(o: ToneOptions, auto?: AutoToneResult): ToneOptions {
  const base: ToneOptions = (presetById(TONE_PRESETS, o.preset)?.values ?? {}) as ToneOptions;
  const out: ToneOptions = { ...base };
  const p = o.preset && o.preset !== 'none' ? o.preset : 'none';
  if (p === 'auto' && auto) {
    if (given(auto.exposure, 0)) out.exposure = auto.exposure;
    if (given(auto.contrast, 0)) out.contrast = auto.contrast;
    if (given(auto.shadows, 0)) out.shadows = auto.shadows;
    if (given(auto.highlights, 0)) out.highlights = auto.highlights;
    out.levels = { ...(out.levels ?? {}), inBlack: auto.inBlack, inWhite: auto.inWhite, gamma: auto.gamma };
  }
  for (const k of ['exposure', 'contrast', 'shadows', 'highlights', 'clarity', 'dehaze'] as const) {
    if (given(o[k], 0)) out[k] = o[k];
  }
  if (o.curves) out.curves = { ...(out.curves ?? {}), ...o.curves };
  if (o.levels) out.levels = { ...(out.levels ?? {}), ...o.levels };
  if (o.hdr) out.hdr = { ...(out.hdr ?? {}), ...o.hdr };
  return out;
}

/** Строка-отчёт о тоне. */
function toneNote(o: ToneOptions, auto?: AutoToneResult): string {
  const p = o.preset && o.preset !== 'none' ? o.preset : '';
  const eff = effectiveTone(o, auto);
  const parts: string[] = [];
  if (p === 'auto') {
    parts.push(
      'автотон (чёрная ' + round3(eff.levels?.inBlack ?? 0) + ', белая ' + round3(eff.levels?.inWhite ?? 255) +
        ', гамма ' + round3(eff.levels?.gamma ?? 1) + ')'
    );
  } else if (p) {
    parts.push('пресет ' + (presetById(TONE_PRESETS, p)?.label ?? p));
  }
  const push = (label: string, v: number | undefined, def = 0): void => {
    if (given(v, def)) parts.push(label + ' ' + fmtNum(v as number, true));
  };
  push('экспозиция', eff.exposure);
  push('контраст', eff.contrast);
  push('тени', eff.shadows);
  push('света', eff.highlights);
  push('clarity', eff.clarity);
  push('dehaze', eff.dehaze);
  if (hasCurves(eff.curves)) parts.push('кривые');
  if (hasLevels(eff.levels)) parts.push('уровни');
  if (hasHdr(eff.hdr)) parts.push('HDR ' + round3(eff.hdr?.strength ?? 0) + '/' + round3(eff.hdr?.detail ?? 0));
  return 'Тон: ' + (parts.length ? parts.join(', ') : 'без изменений') + '.';
}

/** Нейтральны ли HSL-миксы. */
function hasHsl(h: HslMixOptions | undefined): boolean {
  if (!h) return false;
  for (const v of Object.values(h)) {
    if (v && (given(v.hue, 0) || given(v.saturation, 0) || given(v.luminance, 0))) return true;
  }
  return false;
}

/** Нейтрален ли цветовой баланс по зонам. */
function hasBalance(b: ColorOptions['balance']): boolean {
  if (!b) return false;
  for (const z of [b.shadows, b.midtones, b.highlights]) {
    if (z) for (const x of z) if (given(x, 0)) return true;
  }
  return false;
}

/** Цвет задан пустыми параметрами. */
function colorNeutral(o: ColorOptions): boolean {
  if (o.preset && o.preset !== 'none') return false;
  if (o.autoWb === true) return false;
  if (given(o.temp, 0) || given(o.tint, 0) || given(o.vibrance, 0) || given(o.saturation, 0)) return false;
  if (hasHsl(o.hsl) || hasBalance(o.balance)) return false;
  if (o.split && given(o.split.strength, 0)) return false;
  if (o.gradient && given(o.gradient.strength, 0)) return false;
  return true;
}

/** Только авто-баланс белого (без пресета и других шагов). */
function colorOnlyAutoWb(o: ColorOptions): boolean {
  if (!o.autoWb) return false;
  const rest: ColorOptions = { ...o, autoWb: false, temp: o.temp && Math.abs(o.temp) >= 0.02 ? o.temp : 0, tint: o.tint && Math.abs(o.tint) >= 0.02 ? o.tint : 0 };
  return colorNeutral(rest);
}

const HSL_LABELS: Record<string, string> = {
  red: 'красный', orange: 'оранжевый', yellow: 'жёлтый', green: 'зелёный', aqua: 'бирюзовый',
  blue: 'синий', purple: 'фиолетовый', magenta: 'пурпурный', skin: 'кожа', greens: 'зелень', sky: 'небо'
};

/** Эффективные опции цвета: пресет + явные поля + авто-ББ. */
function effectiveColor(o: ColorOptions, wb?: WhiteBalanceResult): ColorOptions {
  const base: ColorOptions = (presetById(COLOR_PRESETS, o.preset)?.values ?? {}) as ColorOptions;
  const out: ColorOptions = { ...base };
  if (o.autoWb && wb) {
    out.temp = given(o.temp, 0) ? o.temp : wb.temp;
    out.tint = given(o.tint, 0) ? o.tint : wb.tint;
  } else {
    if (given(o.temp, 0)) out.temp = o.temp;
    if (given(o.tint, 0)) out.tint = o.tint;
  }
  if (given(o.vibrance, 0)) out.vibrance = o.vibrance;
  if (given(o.saturation, 0)) out.saturation = o.saturation;
  if (o.hsl) {
    const merged: Record<string, HslAdjust> = { ...((out.hsl ?? {}) as Record<string, HslAdjust>) };
    for (const [k, v] of Object.entries(o.hsl)) {
      if (!v) continue;
      merged[k] = { ...(merged[k] ?? {}), ...v };
    }
    out.hsl = merged;
  }
  if (o.split) out.split = { ...(out.split ?? {}), ...o.split };
  if (o.balance) out.balance = o.balance;
  if (o.gradient && given(o.gradient.strength, 0)) out.gradient = o.gradient;
  return out;
}

/** Строка-отчёт о цвете. */
function colorNote(o: ColorOptions, wb?: WhiteBalanceResult): string {
  const p = o.preset && o.preset !== 'none' ? o.preset : '';
  const eff = effectiveColor(o, wb);
  const parts: string[] = [];
  if (p) parts.push('пресет ' + (presetById(COLOR_PRESETS, p)?.label ?? p));
  if (o.autoWb && wb) parts.push('ББ авто: temp ' + fmtNum(wb.temp, true) + ', tint ' + fmtNum(wb.tint, true));
  if (given(eff.temp, 0)) parts.push('temp ' + fmtNum(eff.temp as number, true));
  if (given(eff.tint, 0)) parts.push('tint ' + fmtNum(eff.tint as number, true));
  if (given(eff.vibrance, 0)) parts.push('vibrance ' + fmtNum(eff.vibrance as number, true));
  if (given(eff.saturation, 0)) parts.push('насыщенность ' + fmtNum(eff.saturation as number, true));
  if (eff.hsl) {
    const hs: string[] = [];
    for (const [k, v] of Object.entries(eff.hsl)) {
      if (!v) continue;
      const bits: string[] = [];
      if (given(v.hue, 0)) bits.push('оттенок ' + fmtNum(v.hue as number, true));
      if (given(v.saturation, 0)) bits.push('насыщ ' + fmtNum(v.saturation as number, true));
      if (given(v.luminance, 0)) bits.push('ярк ' + fmtNum(v.luminance as number, true));
      if (bits.length) hs.push((HSL_LABELS[k] ?? k) + ' ' + bits.join(' '));
    }
    if (hs.length) parts.push('HSL: ' + hs.join('; '));
  }
  if (hasBalance(eff.balance)) parts.push('баланс по зонам');
  if (eff.split && given(eff.split.strength, 0)) parts.push('тонирование ' + round3(eff.split.strength as number));
  if (eff.gradient && given(eff.gradient.strength, 0)) parts.push('градиент ' + round3(eff.gradient.strength as number));
  return 'Цвет: ' + (parts.length ? parts.join(', ') : 'без изменений') + '.';
}

/** Детали заданы пустыми параметрами (detail без шумодава не считается). */
function detailNeutral(o: DetailOptions): boolean {
  if (o.preset && o.preset !== 'none') return false;
  return !(
    (typeof o.denoise === 'number' && o.denoise > 0) ||
    (typeof o.denoiseColor === 'number' && o.denoiseColor > 0) ||
    (typeof o.sharpen === 'number' && o.sharpen > 0) ||
    (typeof o.micro === 'number' && o.micro > 0)
  );
}

/** Строка-отчёт о деталях. */
function detailNote(o: DetailOptions): string {
  const base: DetailOptions = (presetById(DETAIL_PRESETS, o.preset)?.values ?? {}) as DetailOptions;
  const eff: DetailOptions = { ...base };
  for (const k of ['denoise', 'denoiseColor', 'sharpen', 'micro'] as const) {
    if (given(o[k], 0)) eff[k] = o[k];
  }
  if (given(o.detail, 50)) eff.detail = o.detail;
  if (given(o.radius, 1)) eff.radius = o.radius;
  if (given(o.threshold, 0.01)) eff.threshold = o.threshold;
  if (given(o.halo, 0.3)) eff.halo = o.halo;
  if (typeof o.microRadius === 'number' && Number.isFinite(o.microRadius)) eff.microRadius = o.microRadius;
  const parts: string[] = [];
  if (o.preset && o.preset !== 'none') parts.push('пресет ' + (presetById(DETAIL_PRESETS, o.preset)?.label ?? o.preset));
  const den = eff.denoise ?? 0;
  const denC = eff.denoiseColor ?? 0;
  if (den > 0 || denC > 0) {
    parts.push('шумодав ' + Math.round(den) + '/' + Math.round(denC));
    parts.push('хранитель ' + Math.round(eff.detail ?? 50));
  }
  if ((eff.sharpen ?? 0) > 0) {
    parts.push('резкость ' + round3(eff.sharpen as number) + ' (r ' + round3(eff.radius ?? 1) + ', порог ' + round3(eff.threshold ?? 0.01) + ')');
  }
  if ((eff.micro ?? 0) > 0) parts.push('микро ' + fmtNum(eff.micro as number, true));
  return 'Детали: ' + (parts.length ? parts.join(', ') : 'без изменений') + '.';
}

/** Русские названия эффектов стилизации. */
const ART_LABELS: Record<string, string> = {
  oil: 'Масляная живопись',
  sketch: 'Карандаш',
  comic: 'Комикс',
  halftone: 'Полутон',
  pixelate: 'Пикселизация',
  posterize: 'Постеризация',
  threshold: 'Порог',
  solarize: 'Соляризация',
  emboss: 'Тиснение',
  edge: 'Контур',
  glitch: 'Глитч',
  motion_blur: 'Размытие движения',
  zoom_blur: 'Радиальное размытие',
  tilt_shift: 'Миниатюра (tilt-shift)',
  vignette: 'Виньетка',
  grain: 'Зерно'
};

/** Угол с точностью до 2 знаков (для сообщений). */
function angleText(a: number): string {
  return String(Math.round(a * 100) / 100);
}

function clampNum(v: number | undefined, lo: number, hi: number, def: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : def;
  return n < lo ? lo : n > hi ? hi : n;
}

/** Параметры заполнения как в photoHeal (для подписей и проверок). */
function fillParams(o: { patch?: number; search?: number; method?: string; maxArea?: number }): {
  patch: number;
  search: number;
  method: 'auto' | 'exemplar' | 'diffuse';
  maxArea: number;
} {
  let patch = Math.round(clampNum(o.patch, 5, 15, 9));
  if (patch % 2 === 0) patch = patch >= 15 ? patch - 1 : patch + 1;
  const search = Math.round(clampNum(o.search, 16, 128, 48));
  const method = o.method === 'exemplar' || o.method === 'diffuse' ? o.method : 'auto';
  const maxArea = Math.round(clampNum(o.maxArea, 0, 200000, 60000));
  return { patch, search, method, maxArea };
}

/** Текст-отчёт о выделении. */
function selectNote(
  mode: string,
  o: SelectOptions,
  covered: number,
  total: number,
  effect: SelectEffect,
  eff: ApplySelectionOptions
): string {
  const share = total > 0 ? Math.round((covered / total) * 100) : 0;
  const tol = Math.round(clampNum(o.tolerance, 0, 255, 32));
  const modeLabel =
    mode === 'point'
      ? 'точка (допуск ' + tol + ')'
      : mode === 'color'
        ? 'по цвету (допуск ' + tol + ')'
        : mode === 'rect'
          ? 'прямоугольник'
          : mode === 'ellipse'
            ? 'эллипс'
            : mode === 'polygon'
              ? 'полигон'
              : mode;
  const strength = clampNum(eff.strength, 0, 1, 0.5);
  const fx =
    effect === 'darken'
      ? 'затемнено на ' + Math.round(strength * 100) + '%'
      : effect === 'desaturate'
        ? 'обесцвечено на ' + Math.round(strength * 100) + '%'
        : effect === 'fill'
          ? 'залито ' + (eff.color ?? '#ffffff')
          : effect === 'blur'
            ? 'размыто (радиус ' + Math.round(clampNum(eff.blur, 0, 64, 8)) + ')'
            : effect === 'sharpen'
              ? 'резкость ' + round3(clampNum(eff.sharpen, 0, 4, 0.6))
              : effect === 'cutout'
                ? 'вырезано'
                : effect === 'delete'
                  ? 'удалено'
                  : 'создан слой маски';
  return 'Выделение: ' + modeLabel + ', пикселей ' + covered + ' (' + share + '% кадра); ' + fx + '.';
}

const SELECT_EFFECTS: SelectEffect[] = ['darken', 'blur', 'desaturate', 'fill', 'sharpen', 'cutout', 'delete', 'mask_layer'];

/** Применяет операцию к картинке и возвращает готовый результат. */
export async function applyPhotoOp(src: string, op: PhotoOp): Promise<PhotoResult> {
  const img = await loadImage(src);
  let { canvas, ctx } = toCanvas(img);
  const fromWidth = canvas.width;
  const fromHeight = canvas.height;
  let note = '';

  if (op.kind === 'upscale') {
    const size = upscaleSize(canvas.width, canvas.height, op.factor);
    const next = document.createElement('canvas');
    next.width = size.w;
    next.height = size.h;
    const nctx = next.getContext('2d');
    if (!nctx) throw new Error('канвас недоступен');
    nctx.imageSmoothingEnabled = true;
    nctx.imageSmoothingQuality = 'high';
    nctx.drawImage(canvas, 0, 0, size.w, size.h);
    canvas = next;
    ctx = nctx;
    note = 'Увеличено до ' + size.w + '×' + size.h + '.';
  } else {
    const pixels = readPixels(canvas, ctx);
    const skip = (text: string): PhotoResult => ({
      src,
      background: backgroundShare(pixels),
      histogram: toneHistogram(pixels, 16),
      note: text,
      width: fromWidth,
      height: fromHeight,
      fromWidth,
      fromHeight,
      skipped: true
    });
    const geometric =
      op.kind === 'retouch' || op.kind === 'smart_bg' || op.kind === 'auto_color' || op.kind === 'object_shadow' ||
      op.kind === 'rotate' || op.kind === 'flip' || op.kind === 'crop' || op.kind === 'straighten' ||
      op.kind === 'perspective' || op.kind === 'lens_correct' || op.kind === 'liquify';
    if (geometric && (fromWidth < 2 || fromHeight < 2)) {
      return skip('Картинка слишком маленькая (' + fromWidth + '×' + fromHeight + ') — действие пропущено.');
    }
    let result: PixelImage;
    if (op.kind === 'remove_bg') {
      result = removeBackground(pixels, op.opts ?? {});
      note = 'Фон снят.';
    } else if (op.kind === 'retouch') {
      const o = op.opts ?? {};
      const remove = o.remove === 'color' || o.remove === 'none' ? o.remove : 'auto';
      const color = normalizeColor(o.color, '#ffffff');
      // Те же диапазоны, что у adjustPhoto: сообщение и результат не расходятся.
      const contrast = optClamp(o.contrast, -1, 1, 0);
      const saturation = optClamp(o.saturation, -1, 1, 0);
      const sharpen = optClamp(o.sharpen, 0, 2, 0);
      if (remove === 'none' && contrast === 0 && saturation === 0 && sharpen === 0) {
        return skip('Нечего менять: фон не трогаем, контраст, насыщенность и резкость нулевые.');
      }
      const before = backgroundShare(pixels);
      const parts: string[] = [];
      let base = pixels;
      if (remove === 'none') {
        parts.push('фон не тронут');
      } else if (before >= 0.5) {
        parts.push('фон уже снят — снятие пропущено');
      } else {
        base = removeBackground(pixels, {
          mode: remove,
          color: remove === 'color' ? color : undefined,
          tolerance: optNum(o.tolerance, 42),
          feather: optNum(o.feather, 1)
        });
        if (backgroundShare(base) >= 0.98) {
          return skip(
            'Фон и объект сливаются: снятие удалило бы всю картинку. Уменьши допуск или выбери «По цвету».'
          );
        }
        parts.push(remove === 'color' ? 'фон снят по цвету ' + color : 'фон снят (авто)');
      }
      result = adjustPhoto(base, { contrast, saturation, sharpen });
      if (contrast !== 0) parts.push('контраст ' + fmtNum(contrast, true));
      if (saturation !== 0) parts.push('насыщенность ' + fmtNum(saturation, true));
      if (sharpen !== 0) parts.push('резкость ' + fmtNum(sharpen, false));
      note = 'Ретушь: ' + parts.join(', ') + '.';
    } else if (op.kind === 'smart_bg') {
      const before = backgroundShare(pixels);
      if (before >= 0.5) {
        return skip('Фон уже снят (прозрачно ' + Math.round(before * 100) + '%) — повторное снятие пропущено.');
      }
      const o = op.opts ?? {};
      let done: PixelImage | null = null;
      let outNote = '';
      if (o.engine !== 'color') {
        // Основной путь — нейросеть ORMBG: объект выделяется по смыслу, а не по цвету периметра.
        const matte = await neuralMatte(pixels);
        if (matte) {
          const cut = applyBackgroundMatte(pixels, matte, { defringe: o.defringe !== false });
          const share = backgroundShare(cut);
          // Сеть не нашла объект или стёрла весь кадр — оставляем быстрый алгоритм.
          if (share >= 0.01 && share < 0.98) {
            done = cut;
            outNote = 'Фон снят нейросетью: объект выделен по смыслу, край мягкий.';
          }
        }
      }
      if (!done) {
        done = smartRemoveBackground(pixels, o);
        outNote =
          'Фон снят умно: цвета периметра учтены, край смягчён.' +
          (o.engine !== 'color' ? ' Нейросеть недоступна — сработал быстрый алгоритм по цветам.' : '');
      }
      result = done;
      if (backgroundShare(result) >= 0.98) {
        return skip('Фон и объект сливаются: снятие удалило бы всю картинку. Уменьши допуск.');
      }
      note = outNote;
    } else if (op.kind === 'auto_color') {
      const opts = op.opts ?? {};
      if (optClamp(opts.strength, 0, 1, 0.85) <= 0) {
        return skip('Сила коррекции 0 — картинка не изменилась.');
      }
      result = smartColorCorrect(pixels, opts);
      if (samePixels(pixels, result)) {
        return skip('Коррекция не изменила картинку: цвета уже сбалансированы или непрозрачных пикселей мало.');
      }
      note = 'Умная коррекция: баланс белого, автоуровни и насыщенность.';
    } else if (op.kind === 'object_shadow') {
      const shareBefore = transparentShare(pixels);
      const cut = op.opts?.cut !== false;
      let base = pixels;
      let cutNote = '';
      if (shareBefore < 0.005) {
        if (!cut) {
          return skip(
            'У картинки нет прозрачного фона — тень не добавлена. Включи «Снять фон» или сначала примени «Умное удаление фона».'
          );
        }
        // Фон ещё не снят — сначала умно вырезаем объект.
        base = smartRemoveBackground(pixels, {});
        if (transparentShare(base) < 0.005) {
          return skip(
            'Не удалось снять фон (объект сливается с фоном) — тень не добавлена. Сначала примени «Умное удаление фона».'
          );
        }
        cutNote = 'Фон снят умно, ';
      }
      if (transparentShare(base) >= 0.995) {
        return skip('На картинке нет непрозрачного объекта — тень не добавлена.');
      }
      result = objectShadow(base, op.opts ?? {});
      note = cutNote + 'Тень объекта добавлена.';
    } else if (op.kind === 'heal') {
      const o = op.opts;
      const hMode = o.mode === 'content' || o.mode === 'color' ? o.mode : 'auto';
      const hRadius = typeof o.radius === 'number' && Number.isFinite(o.radius) ? o.radius : 18;
      if (hMode === 'content' || (hMode === 'auto' && hRadius > 14)) {
        const soft = clampNum(o.softness, 0, 1, 0.6);
        const mask = areaMask(pixels, {
          shape: 'point',
          x: o.x,
          y: o.y,
          w: Math.max(2, hRadius) * 2,
          margin: 0,
          feather: Math.max(1, Math.round(hRadius * soft * 0.5))
        });
        let hole = 0;
        for (let i = 0; i < mask.length; i++) if (mask[i] > 0.5) hole++;
        if (hole === 0) return skip('Область лечения пуста.');
        const filled = healRegion(pixels, mask, {});
        if (!(filled.filled > 0)) return skip('Область лечения пуста.');
        result = filled.image;
        note = 'Пятно вылечено по образцам.';
      } else {
        result = healSpot(pixels, o);
        note = 'Пятно вылечено.';
      }
    } else if (op.kind === 'clone') {
      result = cloneStamp(pixels, op.opts);
      note = 'Штамп поставлен.';
    } else if (op.kind === 'tone') {
      const o = op.opts ?? {};
      if (toneNeutral(o)) return skip('Тон не задан: параметры нулевые. Укажи пресет или хотя бы один параметр.');
      const auto = o.preset === 'auto' ? autoTone(pixels) : undefined;
      if (o.preset === 'auto' && auto && autoIsNeutral(auto) && !toneExplicit(o)) {
        return skip('Автотон не нашёл, что исправлять: свет и контраст уже сбалансированы.');
      }
      result = tonePhoto(pixels, o);
      if (samePixels(pixels, result)) {
        if (toneOnlyDehaze(o)) return skip('Дымки на картинке не найдено — dehaze пропущен.');
        return skip('Тон не изменился: параметры уже нейтральны для этой картинки.');
      }
      note = toneNote(o, auto);
    } else if (op.kind === 'color') {
      const o = op.opts ?? {};
      if (colorNeutral(o)) return skip('Цвет не задан: параметры нулевые. Укажи пресет или хотя бы один параметр.');
      const wb = o.autoWb ? autoWhiteBalance(pixels) : undefined;
      if (o.autoWb && wb && colorOnlyAutoWb(o) && Math.abs(wb.temp) < 0.02 && Math.abs(wb.tint) < 0.02) {
        return skip('Баланс белого уже нейтральный — менять нечего.');
      }
      result = colorGrade(pixels, o);
      if (samePixels(pixels, result)) return skip('Цвет не изменился: параметры уже нейтральны для этой картинки.');
      note = colorNote(o, wb);
    } else if (op.kind === 'detail') {
      const o = op.opts ?? {};
      if (detailNeutral(o)) return skip('Детали не заданы: параметры нулевые. Укажи пресет или хотя бы один параметр.');
      result = detailPhoto(pixels, o);
      if (samePixels(pixels, result)) return skip('Резкость и шумодав ничего не изменили: картинка уже гладкая или шума нет.');
      note = detailNote(o);
    } else if (op.kind === 'select') {
      const o = op.opts ?? {};
      const eff = op.effect ?? { effect: 'darken' as SelectEffect };
      const effect = eff.effect;
      if (!SELECT_EFFECTS.includes(effect)) {
        return skip('Неизвестное действие выделения «' + String(effect) + '». Доступны: ' + SELECT_EFFECTS.join(', ') + '.');
      }
      const mode = o.mode ?? 'point';
      const pw = pixels.width;
      const ph = pixels.height;
      if (mode !== 'color' && (pw < 2 || ph < 2)) {
        return skip('Картинка слишком маленькая (' + pw + '×' + ph + ') — выделение пропущено.');
      }
      const areaMsg = 'Область выделения не задана или пуста — проверь x, y, w, h или points.';
      const pct = o.coord === 'pct';
      if (mode === 'point') {
        if (!(typeof o.x === 'number' && Number.isFinite(o.x) && typeof o.y === 'number' && Number.isFinite(o.y))) {
          return skip(areaMsg);
        }
      } else if (mode === 'rect' || mode === 'ellipse') {
        const ww = typeof o.w === 'number' && Number.isFinite(o.w) ? (pct ? (o.w / 100) * pw : o.w) : Number.NaN;
        const hh = typeof o.h === 'number' && Number.isFinite(o.h) ? (pct ? (o.h / 100) * ph : o.h) : Number.NaN;
        if (!(ww > 0) || !(hh > 0)) return skip(areaMsg);
        if (!(typeof o.x === 'number' && Number.isFinite(o.x) && typeof o.y === 'number' && Number.isFinite(o.y))) {
          return skip(areaMsg);
        }
      } else if (mode === 'polygon') {
        const pts = parseSelPoints(o.points ?? []);
        if (pts.length < 3) return skip(areaMsg);
      }
      const total = pw * ph;
      const mask = buildSelection(pixels, o);
      let maxM = 0;
      let covered = 0;
      let maskedOpaque = 0;
      for (let i = 0; i < mask.length; i++) {
        const v = mask[i];
        if (v > maxM) maxM = v;
        if (v > 0.5) {
          covered++;
          if (pixels.data[i * 4 + 3] >= 8) maskedOpaque++;
        }
      }
      if (maxM < 0.02) return skip('Выделение пустое: в этой области нечего менять. Измени точку, допуск или форму.');
      let opaque = 0;
      for (let i = 0; i < pixels.data.length; i += 4) if (pixels.data[i + 3] >= 8) opaque++;
      if ((effect === 'cutout' || effect === 'delete') && opaque > 0 && maskedOpaque / opaque > 0.995) {
        return skip('Выделение захватило почти весь кадр — операция удалила бы картинку целиком.');
      }
      const sStrength = clampNum(eff.strength, 0, 1, 0.5);
      if ((effect === 'darken' || effect === 'desaturate' || effect === 'fill') && !(sStrength > 0)) {
        return skip('Сила эффекта 0 — картинка не изменилась.');
      }
      if (effect === 'blur' && !(clampNum(eff.blur, 0, 64, 8) > 0)) return skip('Сила эффекта 0 — картинка не изменилась.');
      if (effect === 'sharpen' && !(clampNum(eff.sharpen, 0, 4, 0.6) > 0)) return skip('Сила эффекта 0 — картинка не изменилась.');
      const base = o.decontaminate === true ? decontaminateImage(pixels, mask) : pixels;
      result = applySelectionEffect(base, mask, eff);
      note = selectNote(mode, o, covered, total, effect, eff);
    } else if (op.kind === 'content_fill') {
      const o = op.opts;
      const pw = pixels.width;
      const ph = pixels.height;
      if (pw < 8 || ph < 8) return skip('Картинка слишком маленькая — заполнение пропущено.');
      const mask = areaMask(pixels, o);
      let area = 0;
      let transp = 0;
      for (let i = 0; i < mask.length; i++) {
        if (mask[i] > 0.5) {
          area++;
          if (pixels.data[i * 4 + 3] < 8) transp++;
        }
      }
      if (area === 0) return skip('Область заполнения пуста — задай x/y/w/h или points.');
      if (transp / area > 0.5) return skip('В области нет картинки для восстановления (прозрачность).');
      const fp = fillParams(o);
      if (fp.method === 'exemplar' && area > fp.maxArea) {
        return skip('Область больше допустимой (' + area + ' px при лимите ' + fp.maxArea + ') — уменьши область или выбери режим «Диффузия».');
      }
      const filled = contentAwareFill(pixels, mask, o);
      if (!(filled.filled > 0) || filled.method === 'none') {
        return skip('Слишком мало соседних пикселей для заполнения — увеличь область картинки или уменьши патч.');
      }
      result = filled.image;
      note =
        fp.method === 'diffuse'
          ? 'Заполнено диффузией: ' + filled.filled + ' px.'
          : filled.method === 'exemplar'
            ? 'Заполнено по образцам: ' + filled.filled + ' px (патч ' + fp.patch + ', поиск ' + fp.search + ').'
            : 'Область слишком велика для образцов — заполнено диффузией: ' + filled.filled + ' px.';
    } else if (op.kind === 'remove_object') {
      const o = op.opts;
      const pw = pixels.width;
      const ph = pixels.height;
      if (pw < 8 || ph < 8) return skip('Картинка слишком маленькая — заполнение пропущено.');
      const total = pw * ph;
      const mask = new Float32Array(total);
      const specs: AreaSpec[] = [];
      if (Array.isArray(o.areas)) {
        for (const a of o.areas) {
          if (a && typeof a === 'object' && specs.length < 16) specs.push(a);
        }
      }
      if (!specs.length) {
        specs.push({
          shape: o.shape ?? 'ellipse',
          coord: o.coord,
          x: o.x,
          y: o.y,
          w: o.w,
          h: o.h,
          points: o.points,
          color: o.color,
          tolerance: o.tolerance,
          margin: o.margin === undefined ? 6 : o.margin,
          feather: o.feather
        });
      }
      for (const sp of specs) {
        const m = areaMask(pixels, sp);
        for (let i = 0; i < total; i++) if (m[i] > mask[i]) mask[i] = m[i];
      }
      let area = 0;
      let transp = 0;
      let maskedOpaque = 0;
      for (let i = 0; i < total; i++) {
        if (mask[i] > 0.5) {
          area++;
          if (pixels.data[i * 4 + 3] < 8) transp++;
          else maskedOpaque++;
        }
      }
      if (area === 0) return skip('Не заданы области для удаления — укажи areas или x/y/w/h.');
      if (transp / area > 0.5) return skip('В области нет картинки для восстановления (прозрачность).');
      let opaque = 0;
      for (let i = 0; i < pixels.data.length; i += 4) if (pixels.data[i + 3] >= 8) opaque++;
      if (opaque > 0 && maskedOpaque / opaque > 0.6) return skip('Область удаления слишком большая (>60% кадра) — уменьши её.');
      const fp = fillParams(o);
      if (fp.method === 'exemplar' && area > fp.maxArea) {
        return skip('Область больше допустимой (' + area + ' px при лимите ' + fp.maxArea + ') — уменьши область или выбери режим «Диффузия».');
      }
      const res = removeObjects(pixels, { ...o, areas: specs });
      if (!(res.filled > 0) || res.method === 'none') {
        return skip('Слишком мало соседних пикселей для заполнения — увеличь область картинки или уменьши патч.');
      }
      result = res.image;
      note = 'Удалено объектов: ' + specs.length + ', заполнено ' + res.filled + ' px ' + (res.method === 'exemplar' ? 'по образцам' : 'диффузией') + '.';
    } else if (op.kind === 'portrait') {
      const o = op.opts ?? {};
      const pw = pixels.width;
      const ph = pixels.height;
      if (pw < 4 || ph < 4) return skip('Картинка слишком маленькая — портретная ретушь пропущена.');
      const smooth = clampNum(o.smooth, 0, 1, 0);
      const texture = clampNum(o.texture, 0, 1, 0.6);
      const tone = clampNum(o.tone, -1, 1, 0);
      const detail = clampNum(o.detail, 0, 1, 0);
      const sharpen = clampNum(o.sharpen, 0, 1.5, 0);
      const skinOnly = o.skinOnly !== false;
      const redeye = o.redeye === true;
      const redeyeSens = clampNum(o.redeyeSensitivity, 0, 1, 0.5);
      const redeyeAmt = clampNum(o.redeyeAmount, 0, 1, 1);
      const hasFx = smooth > 0 || tone !== 0 || detail > 0 || sharpen > 0;
      if (!hasFx && !redeye) return skip('Нечего менять: сглаживание, тон, детали, резкость и удаление красных глаз выключены.');
      const sm = skinMask(pixels);
      let skinPx = 0;
      for (let i = 0; i < sm.length; i++) if (sm[i] > 0.5) skinPx++;
      const skinShare = sm.length ? skinPx / sm.length : 0;
      let fixed = 0;
      if (redeye) fixed = redEyeRemove(pixels, { sensitivity: redeyeSens, amount: redeyeAmt }).fixed;
      if (!hasFx && redeye && fixed === 0) {
        return skip('Красных глаз не найдено. Проверь чувствительность или укажи область x, y, radius.');
      }
      const pr: PortraitOptions = { smooth, texture, tone, detail, sharpen, skinOnly, redeye, redeyeSensitivity: redeyeSens, redeyeAmount: redeyeAmt };
      result = portraitRetouch(pixels, pr);
      if (samePixels(pixels, result)) {
        return skip(
          redeye && !hasFx
            ? 'Красных глаз не найдено. Проверь чувствительность или укажи область x, y, radius.'
            : 'Портретная ретушь не изменила картинку: кожа не найдена или эффекты уже нейтральны.'
        );
      }
      const parts = ['кожа ' + Math.round(skinShare * 100) + '%'];
      if (smooth > 0 && skinOnly && skinPx === 0) parts.push('кожа не найдена — сглаживание пропущено');
      parts.push('детали ' + round3(detail));
      parts.push('резкость ' + round3(sharpen));
      parts.push('убрано красных глаз: ' + fixed);
      note = 'Портрет: ' + parts.join(', ') + '.';
    } else if (op.kind === 'focus') {
      const o = op.opts ?? {};
      const pw = pixels.width;
      const ph = pixels.height;
      if (pw < 8 || ph < 8) return skip('Картинка слишком маленькая — размытие пропущено.');
      const mode = o.mode === 'depth' || o.mode === 'motion' || o.mode === 'zoom' ? o.mode : 'portrait';
      const blur = clampNum(o.blur, 0, 64, 14);
      if ((mode === 'portrait' || mode === 'depth') && !(blur > 0)) return skip('Радиус размытия 0 — картинка не изменилась.');
      const length = clampNum(o.length, 0, 64, 24);
      if (mode === 'motion' && !(length > 0)) return skip('Сила размытия 0 — картинка не изменилась.');
      const strength = clampNum(o.strength, 0, 1, 0.5);
      if (mode === 'zoom' && !(strength > 0)) return skip('Сила размытия 0 — картинка не изменилась.');
      const res = focusEffect(pixels, { ...o, mode });
      let subjShare = 0;
      if (mode === 'portrait') {
        if (!res.subject) return skip('Не найден объект в фокусе: картинка прозрачна или сливается с фоном.');
        let subj = 0;
        for (let i = 0; i < res.subject.length; i++) if (res.subject[i] > 0.5) subj++;
        if (subj === 0) return skip('Не найден объект в фокусе: картинка прозрачна или сливается с фоном.');
        subjShare = subj / res.subject.length;
      }
      if (samePixels(pixels, res.image)) return skip('Размытие не изменило картинку.');
      result = res.image;
      if (mode === 'depth') {
        note = 'Глубина размыта по градиенту (радиус ' + Math.round(blur) + ').';
      } else if (mode === 'motion') {
        note = 'Смаз движения: ' + Math.round(length) + ' px, угол ' + Math.round(clampNum(o.angle, -180, 180, 0)) + '°.';
      } else if (mode === 'zoom') {
        note = 'Зум-размытие: сила ' + round3(strength) + '.';
      } else {
        note =
          'Фон размыт: радиус ' + Math.round(blur) + ' px, боке ' + round3(clampNum(o.bokeh, 0, 1, 0.5)) +
          ', субъект найден (' + Math.round(subjShare * 100) + '%).';
      }
    } else if (op.kind === 'redeye') {
      const o = op.opts ?? {};
      const res = redEyeRemove(pixels, o);
      if (!(res.fixed > 0)) return skip('Красных глаз не найдено — проверь чувствительность или область.');
      result = res.image;
      note = 'Красные глаза: исправлено ' + res.fixed + ' px.';
    } else if (op.kind === 'rotate') {
      const o = op.opts ?? {};
      const angle = typeof o.angle === 'number' && Number.isFinite(o.angle) ? o.angle : 0;
      const norm = ((angle % 360) + 360) % 360;
      if (norm < 0.05 || 360 - norm < 0.05) return skip('Угол поворота 0° — картинка не изменилась.');
      result = rotatePhoto(pixels, o);
      const mode = o.mode === 'trim' ? 'trim' : 'expand';
      note =
        'Повёрнуто на ' + angleText(angle) + '° (' +
        (mode === 'trim' ? 'авто-обрезка' : 'холст ' + result.width + '×' + result.height) + ').';
    } else if (op.kind === 'flip') {
      const dir = op.opts?.dir === 'v' ? 'v' : op.opts?.dir === 'both' ? 'both' : 'h';
      result = flipPhoto(pixels, { dir });
      note = dir === 'h' ? 'Отражено по горизонтали.' : dir === 'v' ? 'Отражено по вертикали.' : 'Отражено по горизонтали и вертикали.';
    } else if (op.kind === 'crop') {
      const o = op.opts ?? {};
      const cut = cropPhoto(pixels, o);
      if (cut.width === pixels.width && cut.height === pixels.height) {
        return skip('Обрезка ничего не изменила: выбери область, масштаб меньше 1 или аспект.');
      }
      result = cut;
      note = 'Обрезано до ' + result.width + '×' + result.height + ' (было ' + pixels.width + '×' + pixels.height + ').';
    } else if (op.kind === 'straighten') {
      const o = op.opts ?? {};
      const manual = typeof o.angle === 'number' && Number.isFinite(o.angle) && Math.abs(o.angle) > 0.05;
      let ang = manual ? (o.angle as number) : 0;
      if (!manual) {
        const det = detectHorizon(pixels, { maxAngle: o.maxAngle ?? 15 });
        if (det.angle === 0 || det.confidence < clampNum(o.minConfidence, 0, 1, 0.25)) {
          return skip('Горизонт не найден или кадр уже ровный — задай угол вручную (rotate, angle).');
        }
        ang = det.angle;
      }
      result = straightenPhoto(pixels, o);
      const mode = o.mode === 'expand' ? 'expand' : 'trim';
      note =
        (manual ? 'Выровнено: поворот на ' : 'Горизонт выровнен: поворот на ') + angleText(ang) + '° (' +
        (mode === 'trim' ? 'авто-обрезка' : 'холст ' + result.width + '×' + result.height) + ').';
    } else if (op.kind === 'perspective') {
      const o = op.opts ?? {};
      if (perspectiveMatrix(o) === null) return skip('Перспектива пропущена: углы не образуют выпуклый четырёхугольник.');
      result = perspectivePhoto(pixels, o);
      if (samePixels(pixels, result)) return skip('Перспектива не изменилась: параметры нулевые.');
      const byCorners = Array.isArray(o.corners) && o.corners.length > 0;
      note = byCorners
        ? 'Перспектива исправлена по углам.'
        : 'Перспектива исправлена (keystone_v ' + round3(clampNum(o.keystoneV, -1, 1, 0)) + ', keystone_h ' + round3(clampNum(o.keystoneH, -1, 1, 0)) + ').';
      if (o.autoCrop && (result.width !== pixels.width || result.height !== pixels.height)) {
        note += ' Края обрезаны: ' + result.width + '×' + result.height + '.';
      }
    } else if (op.kind === 'lens_correct') {
      const o = op.opts ?? {};
      const k1 = clampNum(o.k1, -0.5, 0.5, 0);
      const k2 = clampNum(o.k2, -0.2, 0.2, 0);
      const vf = clampNum(o.vignetteFix, -0.8, 0.8, 0);
      if (k1 === 0 && k2 === 0 && vf === 0) return skip('Коррекция объектива нулевая — картинка не изменилась.');
      result = lensCorrectPhoto(pixels, { ...o, k1, k2, vignetteFix: vf });
      note =
        'Объектив: k1 ' + round3(k1) + ', k2 ' + round3(k2) +
        (vf !== 0 ? ', виньетка ' + round3(vf) : '') +
        (o.keepFraming === false ? '' : ', рамка сохранена') + '.';
    } else if (op.kind === 'liquify') {
      const o = op.opts ?? {};
      const amount = clampNum(o.amount, 0, 1, 0.5);
      const radius = clampNum(o.radius, 0.05, 1, 0.35);
      if (amount < 0.01) return skip('Сила ликвации 0 — картинка не изменилась.');
      if (radius * Math.min(pixels.width, pixels.height) < 1) return skip('Радиус ликвации меньше пикселя — пропущено.');
      result = liquifyPhoto(pixels, { ...o, amount, radius });
      const names: Record<string, string> = { twirl: 'Скрутка', bulge: 'Раздутие', pucker: 'Сжатие' };
      const mode = o.mode === 'bulge' || o.mode === 'pucker' ? o.mode : 'twirl';
      note =
        'Ликвация: ' + names[mode] + ' ' + round3(amount) + ' в круге r=' + round3(radius) +
        ' у (' + round3(clampNum(o.x, 0, 1, 0.5)) + ', ' + round3(clampNum(o.y, 0, 1, 0.5)) + ').';
    } else if (op.kind === 'stylize') {
      const o = op.opts;
      const strength = clampNum(o.strength, 0, 1, 0.9);
      if (strength <= 0) return skip('Сила эффекта 0 — картинка не изменилась.');
      result = stylizePhoto(pixels, { ...o, strength });
      const label = ART_LABELS[o.effect] ?? o.effect;
      if (samePixels(pixels, result)) return skip('Эффект «' + label + '» не изменил картинку.');
      note = 'Эффект «' + label + '» применён (сила ' + round3(strength) + ').';
    } else {
      result = adjustPhoto(pixels, op.opts ?? {});
      note = 'Коррекция применена.';
    }
    if (result.width !== canvas.width || result.height !== canvas.height) {
      const next = document.createElement('canvas');
      next.width = result.width;
      next.height = result.height;
      const nctx = next.getContext('2d');
      if (!nctx) throw new Error('канвас недоступен');
      canvas = next;
      ctx = nctx;
    }
    writePixels(canvas, ctx, result);
  }

  const pixels = readPixels(canvas, ctx);
  return {
    src: canvas.toDataURL('image/png'),
    background: backgroundShare(pixels),
    histogram: toneHistogram(pixels, 16),
    note,
    width: canvas.width,
    height: canvas.height,
    fromWidth,
    fromHeight
  };
}

export { adjustPhoto, backgroundShare, cloneStamp, healSpot, removeBackground, toneHistogram };
