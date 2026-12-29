/**
 * Действия с фотографией для агента.
 *
 * Пиксельные операции делаются в браузере через canvas, поэтому
 * картинка превращается в data URL и возвращается на доску.
 */
import type { Document, SceneNode } from '@panel/core';
import { applyPhotoOp, normalizeColor, type PhotoOp } from './photo';
import { applyStyleOp } from './photoStyle';
import type { MaskKind } from '@panel/core';
import type {
  AreaShape,
  AreaSpec,
  ArtEffect,
  ApplySelectionOptions,
  ContentFillOptions,
  FocusOptions,
  PerspectiveOptions,
  PortraitOptions,
  RedEyeOptions,
  SelectEffect,
  SelectOptions,
  StylizeOptions,
  ColorBalanceOptions,
  ColorOptions,
  ColorPresetId,
  DetailOptions,
  DetailPresetId,
  GradientMapOptions,
  GradientStop,
  HslAdjust,
  HslMixOptions,
  LevelsOptions,
  LocalHdrOptions,
  SplitToneOptions,
  ToneCurves,
  ToneOptions,
  TonePresetId
} from '@panel/core';

function str(v: unknown, fallback = ''): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return String(v);
  return fallback;
}

function num(v: unknown, fallback: number): number {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : fallback;
}

/** Число из опции: только если поле задано и конечное (иначе undefined — сработает дефолт движка). */
function optNumber(v: unknown): number | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  const n = typeof v === 'number' ? v : Number.parseFloat(String(v));
  return Number.isFinite(n) ? n : undefined;
}

/** Допустимые поля подстройки после стиля и их диапазоны (как в adjustPhoto). */
const GRADE_RANGES: Record<string, [number, number]> = {
  exposure: [-1, 1],
  contrast: [-1, 1],
  saturation: [-1, 1],
  temperature: [-1, 1],
  sharpen: [0, 2],
  blur: [0, 10],
  vignette: [0, 1],
  grain: [0, 1]
};

/** Подстройка после стиля: объект или JSON-строка; только известные ключи и конечные числа. */
function readGrade(raw: unknown): Record<string, number> | undefined {
  let value = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value) as unknown;
    } catch {
      return undefined;
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const out: Record<string, number> = {};
  for (const [k, [lo, hi]] of Object.entries(GRADE_RANGES)) {
    const v = (value as Record<string, unknown>)[k];
    const n = typeof v === 'number' ? v : Number.parseFloat(String(v ?? ''));
    if (Number.isFinite(n)) out[k] = Math.min(hi, Math.max(lo, n));
  }
  return Object.keys(out).length ? out : undefined;
}

const round2 = (v: number): string => String(Math.round(v * 100) / 100);
const signed2 = (v: number): string => (v > 0 ? '+' + round2(v) : round2(v));

/** Строка о ненулевой подстройке после стиля: контраст со знаком, зерно без знака. */
function gradeSummary(grade: Record<string, number> | undefined): string {
  if (!grade) return '';
  const parts: string[] = [];
  if (grade.contrast) parts.push('контраст ' + signed2(grade.contrast));
  if (grade.grain) parts.push('зерно ' + round2(grade.grain));
  return parts.length ? 'Подстройка: ' + parts.join(', ') + '.' : '';
}

/** Логическое значение из аргумента (true/1/'true'). */
function bool(v: unknown, def = false): boolean {
  if (v === true || v === 'true' || v === 1 || v === '1') return true;
  if (v === false || v === 'false' || v === 0 || v === '0') return false;
  return def;
}

function clampf(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Число из аргумента с диапазоном; дефолт и «не задано» → undefined (не перекрывает пресет). */
function optClamped(v: unknown, lo: number, hi: number, def: number): number | undefined {
  const n = optNumber(v);
  if (n === undefined) return undefined;
  const x = clampf(n, lo, hi);
  return Math.abs(x - def) > 1e-9 ? x : undefined;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** JSON-поле: строка парсится, объект/массив отдаётся как есть; пусто — undefined. */
function readJson(raw: unknown): { ok: boolean; value: unknown } {
  if (raw === undefined || raw === null || raw === '') return { ok: true, value: undefined };
  if (typeof raw === 'string') {
    const s = raw.trim();
    if (!s) return { ok: true, value: undefined };
    try {
      return { ok: true, value: JSON.parse(s) as unknown };
    } catch {
      return { ok: false, value: undefined };
    }
  }
  return { ok: true, value: raw };
}

function curvePoints(raw: unknown): { x: number; y: number }[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const pts: { x: number; y: number }[] = [];
  for (const it of raw) {
    let x = Number.NaN;
    let y = Number.NaN;
    if (Array.isArray(it)) {
      x = optNumber(it[0]) ?? Number.NaN;
      y = optNumber(it[1]) ?? Number.NaN;
    } else if (isPlainObject(it)) {
      x = optNumber(it.x) ?? Number.NaN;
      y = optNumber(it.y) ?? Number.NaN;
    }
    if (Number.isFinite(x) && Number.isFinite(y)) pts.push({ x: clampf(x, 0, 255), y: clampf(y, 0, 255) });
  }
  return pts.length ? pts : undefined;
}

/** Кривые: JSON-объект {rgb,r,g,b,luma} или просто массив точек (→ rgb). */
function readCurves(raw: unknown): { ok: boolean; value?: ToneCurves } {
  const j = readJson(raw);
  if (!j.ok) return { ok: false };
  const v = j.value;
  if (v === undefined) return { ok: true };
  if (Array.isArray(v)) {
    const pts = curvePoints(v);
    return pts ? { ok: true, value: { rgb: pts } } : { ok: true };
  }
  if (!isPlainObject(v)) return { ok: true };
  const c: ToneCurves = {};
  for (const k of ['rgb', 'r', 'g', 'b', 'luma'] as const) {
    const pts = curvePoints(v[k]);
    if (pts) c[k] = pts;
  }
  return Object.keys(c).length ? { ok: true, value: c } : { ok: true };
}

function readLevels(raw: unknown): { ok: boolean; value?: LevelsOptions } {
  const j = readJson(raw);
  if (!j.ok) return { ok: false };
  if (!isPlainObject(j.value)) return { ok: true };
  const v = j.value;
  const out: LevelsOptions = {};
  const ib = optNumber(v.inBlack);
  if (ib !== undefined && ib !== 0) out.inBlack = clampf(ib, 0, 255);
  const iw = optNumber(v.inWhite);
  if (iw !== undefined && iw !== 255) out.inWhite = clampf(iw, 0, 255);
  const g = optNumber(v.gamma);
  if (g !== undefined && g !== 1) out.gamma = clampf(g, 0.1, 10);
  const ob = optNumber(v.outBlack);
  if (ob !== undefined && ob !== 0) out.outBlack = clampf(ob, 0, 255);
  const ow = optNumber(v.outWhite);
  if (ow !== undefined && ow !== 255) out.outWhite = clampf(ow, 0, 255);
  return Object.keys(out).length ? { ok: true, value: out } : { ok: true };
}

function readHdr(raw: unknown): { ok: boolean; value?: LocalHdrOptions } {
  const j = readJson(raw);
  if (!j.ok) return { ok: false };
  if (!isPlainObject(j.value)) return { ok: true };
  const v = j.value;
  const out: LocalHdrOptions = {};
  const s = optNumber(v.strength);
  if (s !== undefined && s !== 0) out.strength = clampf(s, 0, 1);
  const d = optNumber(v.detail);
  if (d !== undefined && d !== 0) out.detail = clampf(d, 0, 1);
  const r = optNumber(v.radius);
  if (r !== undefined) out.radius = clampf(r, 4, 96);
  return Object.keys(out).length ? { ok: true, value: out } : { ok: true };
}

function parseToneInput(input: Record<string, unknown>): { opts: ToneOptions; bad: string[]; active: boolean } {
  const bad: string[] = [];
  const opts: ToneOptions = {};
  const presetRaw = str(input.preset, 'none');
  const presets = ['auto', 'hdr', 'portrait', 'film', 'soft'];
  const preset = presets.includes(presetRaw) ? (presetRaw as TonePresetId) : undefined;
  opts.preset = preset ?? 'none';
  const add = (k: 'exposure' | 'contrast' | 'shadows' | 'highlights' | 'clarity' | 'dehaze', v: unknown, lo: number, hi: number): void => {
    const x = optClamped(v, lo, hi, 0);
    if (x !== undefined) opts[k] = x;
  };
  add('exposure', input.exposure, -2, 2);
  add('contrast', input.contrast, -1, 1);
  add('shadows', input.shadows, -1, 1);
  add('highlights', input.highlights, -1, 1);
  add('clarity', input.clarity, -1, 1);
  add('dehaze', input.dehaze, -1, 1);
  const cv = readCurves(input.curve ?? input.curves);
  if (!cv.ok) bad.push('curve');
  else if (cv.value) opts.curves = cv.value;
  const lv = readLevels(input.levels);
  if (!lv.ok) bad.push('levels');
  else if (lv.value) opts.levels = lv.value;
  const hd = readHdr(input.hdr);
  if (!hd.ok) bad.push('hdr');
  else if (hd.value) opts.hdr = hd.value;
  const active =
    !!preset ||
    opts.exposure !== undefined || opts.contrast !== undefined || opts.shadows !== undefined ||
    opts.highlights !== undefined || opts.clarity !== undefined || opts.dehaze !== undefined ||
    !!opts.curves || !!opts.levels || !!opts.hdr;
  return { opts, bad, active };
}

const HSL_RANGES = ['red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'purple', 'magenta', 'skin', 'greens', 'sky'];

function parseColorInput(input: Record<string, unknown>): { opts: ColorOptions; bad: string[]; active: boolean } {
  const bad: string[] = [];
  const opts: ColorOptions = {};
  const presetRaw = str(input.preset, 'none');
  const presets = ['natural', 'portrait', 'landscape', 'cinematic', 'film'];
  opts.preset = presets.includes(presetRaw) ? (presetRaw as ColorPresetId) : 'none';
  const temp = optClamped(input.temp, -1, 1, 0);
  if (temp !== undefined) opts.temp = temp;
  const tint = optClamped(input.tint, -1, 1, 0);
  if (tint !== undefined) opts.tint = tint;
  if (bool(input.auto_wb ?? input.autoWb)) opts.autoWb = true;
  const vib = optClamped(input.vibrance, -1, 1, 0);
  if (vib !== undefined) opts.vibrance = vib;
  const sat = optClamped(input.saturation, -1, 1, 0);
  if (sat !== undefined) opts.saturation = sat;
  const hsl: Record<string, HslAdjust> = {};
  const range = str(input.hsl_range, 'none');
  const hue = optClamped(input.hsl_hue, -1, 1, 0);
  const hsat = optClamped(input.hsl_sat, -1, 1, 0);
  const hlum = optClamped(input.hsl_lum, -1, 1, 0);
  if (HSL_RANGES.includes(range) && (hue !== undefined || hsat !== undefined || hlum !== undefined)) {
    const a: HslAdjust = {};
    if (hue !== undefined) a.hue = hue;
    if (hsat !== undefined) a.saturation = hsat;
    if (hlum !== undefined) a.luminance = hlum;
    hsl[range] = a;
  }
  const hj = readJson(input.hsl);
  if (!hj.ok) bad.push('hsl');
  else if (isPlainObject(hj.value)) {
    for (const [k, v] of Object.entries(hj.value)) {
      if (!HSL_RANGES.includes(k) || !isPlainObject(v)) continue;
      const a: HslAdjust = {};
      const h = optClamped(v.hue, -1, 1, 0);
      if (h !== undefined) a.hue = h;
      const s = optClamped(v.saturation, -1, 1, 0);
      if (s !== undefined) a.saturation = s;
      const l = optClamped(v.luminance, -1, 1, 0);
      if (l !== undefined) a.luminance = l;
      if (Object.keys(a).length) hsl[k] = a;
    }
  }
  if (Object.keys(hsl).length) opts.hsl = hsl as HslMixOptions;
  const bj = readJson(input.balance);
  if (!bj.ok) bad.push('balance');
  else if (isPlainObject(bj.value)) {
    const b: ColorBalanceOptions = {};
    for (const z of ['shadows', 'midtones', 'highlights'] as const) {
      const arr = bj.value[z];
      if (Array.isArray(arr) && arr.length >= 3) {
        const t: [number, number, number] = [0, 0, 0];
        for (let i = 0; i < 3; i++) {
          const n = optNumber(arr[i]);
          t[i] = n === undefined ? 0 : clampf(n, -1, 1);
        }
        b[z] = t;
      }
    }
    if (bj.value.preserveLum === false) b.preserveLum = false;
    if (Object.keys(b).length) opts.balance = b;
  }
  const sj = readJson(input.split);
  if (!sj.ok) bad.push('split');
  else if (isPlainObject(sj.value)) {
    const v = sj.value;
    const sp: SplitToneOptions = {};
    const sh = optNumber(v.shadowHue);
    if (sh !== undefined) sp.shadowHue = clampf(sh, 0, 360);
    const ss = optNumber(v.shadowSat);
    if (ss !== undefined) sp.shadowSat = clampf(ss, 0, 1);
    const hh = optNumber(v.highlightHue);
    if (hh !== undefined) sp.highlightHue = clampf(hh, 0, 360);
    const hs = optNumber(v.highlightSat);
    if (hs !== undefined) sp.highlightSat = clampf(hs, 0, 1);
    const bal = optNumber(v.balance);
    if (bal !== undefined) sp.balance = clampf(bal, -1, 1);
    const st = optNumber(v.strength);
    if (st !== undefined) sp.strength = clampf(st, 0, 1);
    if (Object.keys(sp).length) opts.split = sp;
  }
  const gj = readJson(input.gradient);
  if (!gj.ok) bad.push('gradient');
  else if (isPlainObject(gj.value)) {
    const v = gj.value;
    const stops: GradientStop[] = [];
    if (Array.isArray(v.stops)) {
      for (const s of v.stops) {
        if (!isPlainObject(s) || typeof s.color !== 'string') continue;
        const pos = optNumber(s.pos);
        const stop: GradientStop = { color: normalizeColor(s.color, '#000000') };
        if (pos !== undefined) stop.pos = clampf(pos, 0, 1);
        stops.push(stop);
      }
    }
    const st = optNumber(v.strength);
    if (stops.length >= 2 || (st !== undefined && clampf(st, 0, 1) > 0)) {
      const g: GradientMapOptions = { strength: st === undefined ? 1 : clampf(st, 0, 1) };
      if (stops.length) g.stops = stops;
      opts.gradient = g;
    }
  } else if (gj.ok) {
    const gs = optClamped(input.grad_strength, 0, 1, 0);
    if (gs !== undefined) {
      opts.gradient = {
        stops: [
          { pos: 0, color: normalizeColor(input.grad_shadow, '#141218') },
          { pos: 1, color: normalizeColor(input.grad_light, '#f4e8d2') }
        ],
        strength: gs
      };
    }
  }
  const active =
    opts.preset !== 'none' ||
    opts.temp !== undefined || opts.tint !== undefined || opts.autoWb === true ||
    opts.vibrance !== undefined || opts.saturation !== undefined ||
    !!opts.hsl || !!opts.balance || (!!opts.split && (opts.split.strength ?? 0) > 0) ||
    (!!opts.gradient && (opts.gradient.strength ?? 0) > 0);
  return { opts, bad, active };
}

function parseDetailInput(input: Record<string, unknown>): { opts: DetailOptions; bad: string[]; active: boolean } {
  const opts: DetailOptions = {};
  const presetRaw = str(input.preset, 'none');
  const presets = ['portrait_soft', 'landscape', 'night', 'architecture', 'film'];
  opts.preset = presets.includes(presetRaw) ? (presetRaw as DetailPresetId) : 'none';
  const den = optNumber(input.denoise);
  if (den !== undefined) {
    const x = clampf(den, 0, 100);
    if (x > 0) opts.denoise = x;
  }
  const dc = optNumber(input.denoise_color ?? input.denoiseColor);
  if (dc !== undefined) {
    const x = clampf(dc, 0, 100);
    if (x > 0) opts.denoiseColor = x;
  }
  const det = optNumber(input.detail);
  if (det !== undefined) {
    const x = clampf(det, 0, 100);
    if (Math.abs(x - 50) > 1e-9) opts.detail = x;
  }
  const sh = optNumber(input.sharpen);
  if (sh !== undefined) {
    const x = clampf(sh, 0, 2);
    if (x > 0) opts.sharpen = x;
  }
  const rad = optNumber(input.sharpen_radius ?? input.radius);
  if (rad !== undefined) {
    const x = clampf(rad, 0.5, 8);
    if (Math.abs(x - 1) > 1e-9) opts.radius = x;
  }
  const thr = optNumber(input.sharp_threshold ?? input.threshold);
  if (thr !== undefined) {
    const x = clampf(thr, 0, 0.2);
    if (Math.abs(x - 0.01) > 1e-9) opts.threshold = x;
  }
  const halo = optNumber(input.halo);
  if (halo !== undefined) {
    const x = clampf(halo, 0, 1);
    if (Math.abs(x - 0.3) > 1e-9) opts.halo = x;
  }
  const mc = optNumber(input.micro);
  if (mc !== undefined) {
    const x = clampf(mc, 0, 1);
    if (x > 0) opts.micro = x;
  }
  const mr = optNumber(input.micro_radius ?? input.microRadius);
  if (mr !== undefined) opts.microRadius = clampf(mr, 1, 48);
  const active =
    opts.preset !== 'none' ||
    opts.denoise !== undefined || opts.denoiseColor !== undefined ||
    opts.sharpen !== undefined || opts.micro !== undefined;
  return { opts, bad: [], active };
}

const ART_EFFECT_LIST = [
  'oil', 'sketch', 'comic', 'halftone', 'pixelate', 'posterize', 'threshold', 'solarize',
  'emboss', 'edge', 'glitch', 'motion_blur', 'zoom_blur', 'tilt_shift', 'vignette', 'grain'
];

function artEffectOf(v: unknown): ArtEffect | undefined {
  const s = str(v, '').trim().toLowerCase();
  return (ART_EFFECT_LIST as readonly string[]).includes(s) ? (s as ArtEffect) : undefined;
}

/** Аспект: число > 0; 'a:b' (':', 'x', 'х', '/') → a/b; 'keep'/'original'/'' → undefined; иначе NaN. */
function parseAspect(v: unknown): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : Number.NaN;
  if (typeof v !== 'string') return undefined;
  const s = v.trim().toLowerCase();
  if (!s || s === 'keep' || s === 'original') return undefined;
  const plain = Number(s.replace(',', '.'));
  if (Number.isFinite(plain) && plain > 0) return plain;
  const m = /^(\d+(?:[.,]\d+)?)\s*[:xх/]\s*(\d+(?:[.,]\d+)?)$/i.exec(s);
  if (m) {
    const a = Number.parseFloat(m[1].replace(',', '.'));
    const b = Number.parseFloat(m[2].replace(',', '.'));
    if (a > 0 && b > 0) return a / b;
  }
  return Number.NaN;
}

function samplingOf(v: unknown): 'bilinear' | 'bicubic' {
  return str(v, 'bilinear') === 'bicubic' ? 'bicubic' : 'bilinear';
}

/** Цвет заливки/фона: пусто или мусор → undefined (прозрачные края). */
function backgroundOf(v: unknown): string | undefined {
  if (typeof v !== 'string' || !v.trim()) return undefined;
  const c = normalizeColor(v, '');
  return c || undefined;
}

const AREA_SHAPES: AreaShape[] = ['rect', 'ellipse', 'polygon', 'point', 'color'];

/** Область из аргументов действия (x, y, w, h, points, color, tolerance, margin, feather). */
function areaSpecFrom(input: Record<string, unknown>, defShape: AreaShape): AreaSpec {
  const shapeRaw = str(input.shape, defShape).trim().toLowerCase();
  const shape = (AREA_SHAPES as string[]).includes(shapeRaw) ? (shapeRaw as AreaShape) : defShape;
  const spec: AreaSpec = { shape };
  const coordRaw = str(input.coord, '');
  if (coordRaw === 'pct' || coordRaw === 'px') spec.coord = coordRaw;
  const x = optNumber(input.x);
  if (x !== undefined) spec.x = x;
  const y = optNumber(input.y);
  if (y !== undefined) spec.y = y;
  const w = optNumber(input.w);
  if (w !== undefined) spec.w = w;
  const h = optNumber(input.h);
  if (h !== undefined) spec.h = h;
  const pts = input.points;
  if (typeof pts === 'string' && pts.trim()) spec.points = pts;
  else if (Array.isArray(pts)) spec.points = pts as AreaSpec['points'];
  if (input.color !== undefined) spec.color = normalizeColor(input.color, '#ffffff');
  const tol = optNumber(input.tolerance);
  if (tol !== undefined) spec.tolerance = clampf(tol, 0, 255);
  const margin = optNumber(input.margin);
  if (margin !== undefined) spec.margin = clampf(margin, 0, 64);
  const feather = optNumber(input.feather);
  if (feather !== undefined) spec.feather = clampf(feather, 0, 16);
  return spec;
}

function fillOptsFrom(input: Record<string, unknown>): ContentFillOptions {
  const out: ContentFillOptions = {};
  const patch = optNumber(input.patch);
  if (patch !== undefined) out.patch = clampf(patch, 5, 15);
  const search = optNumber(input.search);
  if (search !== undefined) out.search = clampf(search, 16, 128);
  const method = str(input.method, 'auto').trim().toLowerCase();
  if (method === 'exemplar' || method === 'diffuse' || method === 'auto') out.method = method;
  const noise = optNumber(input.noise);
  if (noise !== undefined) out.noise = clampf(noise, 0, 1);
  const maxArea = optNumber(input.max_area ?? input.maxArea);
  if (maxArea !== undefined) out.maxArea = clampf(maxArea, 0, 200000);
  return out;
}

/** areas: JSON-строка или массив объектов области (до 16). */
function parseAreas(raw: unknown): AreaSpec[] | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const j = readJson(raw);
  if (!j.ok || !Array.isArray(j.value)) return undefined;
  const out: AreaSpec[] = [];
  for (const item of j.value) {
    if (!isPlainObject(item)) continue;
    out.push(areaSpecFrom(item as Record<string, unknown>, 'ellipse'));
    if (out.length >= 16) break;
  }
  return out.length ? out : undefined;
}

/** Ищет узел-картинку по id. */
function findImage(doc: Document, id: string): SceneNode | undefined {
  return doc.nodes.find((n) => n.id === id) as (SceneNode & { src?: string }) | undefined;
}

export interface PhotoRun {
  doc: Document;
  summary: string;
}

/** Результат фото-операции → узел: новая картинка и пересчёт размера (центр на месте). */
function withPhotoResult(
  n: SceneNode,
  res: { src: string; width: number; height: number; fromWidth: number; fromHeight: number }
): SceneNode {
  const updated = { ...n, src: res.src } as SceneNode;
  if (
    res.width > 0 && res.height > 0 && res.fromWidth > 0 && res.fromHeight > 0 &&
    (res.width !== res.fromWidth || res.height !== res.fromHeight)
  ) {
    const kx = res.width / res.fromWidth;
    const ky = res.height / res.fromHeight;
    const w = Math.max(1, Math.round(n.w * kx));
    const h = Math.max(1, Math.round(n.h * ky));
    Object.assign(updated, {
      w,
      h,
      x: Math.round((n.x - (w - n.w) / 2) * 100) / 100,
      y: Math.round((n.y - (h - n.h) / 2) * 100) / 100
    });
  }
  return updated;
}

/** Собирает список операций из аргумента: одиночная или пакет ops. */
function readOps(input: Record<string, unknown>): { action: string; input: Record<string, unknown> }[] {
  const batch = input.ops;
  if (typeof batch === 'string' && batch.trim()) {
    try {
      const parsed = JSON.parse(batch) as unknown;
      if (Array.isArray(parsed)) {
        return parsed
          .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
          .map((x) => ({ action: str(x.action, 'analyze'), input: x }));
      }
    } catch {
      /* не JSON — трактуем как одну операцию */
    }
  }
  if (Array.isArray(batch)) {
    return batch
      .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
      .map((x) => ({ action: str(x.action, 'analyze'), input: x }));
  }
  return [{ action: str(input.action, 'analyze'), input }];
}

export async function runPhotoAction(
  action: string,
  input: Record<string, unknown>,
  doc: Document
): Promise<PhotoRun> {
  const id = str(input.id);
  const node = findImage(doc, id);
  if (!node) {
    return { doc, summary: 'Картинка ' + (id || '(без id)') + ' не найдена. Список — view_canvas.' };
  }
  const src = (node as SceneNode & { src?: string }).src;
  if (!src) {
    return {
      doc,
      summary:
        'У узла ' +
        id +
        ' нет загруженной картинки. Сгенерируй её через add_image (с промптом) или попроси пользователя загрузить файл.'
    };
  }

  try {
    // Пакет операций: применяем по очереди к одной картинке.
    const ops = readOps(input);
    if (ops.length > 1) {
      let currentNode: SceneNode = node;
      const notes: string[] = [];
      for (const op of ops) {
        const one = await runPhotoAction(op.action, { ...op.input, id }, {
          ...doc,
          nodes: doc.nodes.map((n: SceneNode) => (n.id === id ? currentNode : n))
        });
        const updated = one.doc.nodes.find((n: SceneNode) => n.id === id) as SceneNode | undefined;
        if (updated) currentNode = updated;
        notes.push(one.summary);
      }
      const next: Document = {
        ...doc,
        nodes: doc.nodes.map((n) => (n.id === id ? currentNode : n))
      };
      return { doc: next, summary: notes.join(' ') };
    }
    if (action === 'analyze') {
      const res = await applyPhotoOp(src, { kind: 'adjust' });
      const hist = res.histogram.map((n) => Math.round((n / 64) * 100) + '%');
      return {
        doc,
        summary:
          'Свет картинки: доля фона ' +
          Math.round(res.background * 100) +
          '%, гистограмма яркости (16 корзин): ' +
          hist.join(', ') +
          '.'
      };
    }

    if (action === 'style') {
      const presetRaw = str(input.style, str(input.preset, ''));
      const preset = presetRaw || 'editorial';
      const grade = readGrade(input.grade);
      const res = await applyStyleOp(src, { kind: 'style', preset, grade });
      const next: Document = {
        ...doc,
        nodes: doc.nodes.map((n) => (n.id === id ? ({ ...n, src: res.src } as SceneNode) : n))
      };
      const extra = gradeSummary(grade);
      const bg =
        typeof res.background === 'number' ? ' Доля фона: ' + Math.round(res.background * 100) + '%.' : '';
      return { doc: next, summary: res.note + (extra ? ' ' + extra : '') + bg };
    }

    if (action === 'filter') {
      const preset = str(input.preset, str(input.style, ''));
      const res = await applyStyleOp(src, { kind: 'filter', preset });
      const next: Document = {
        ...doc,
        nodes: doc.nodes.map((n: SceneNode) => (n.id === id ? ({ ...n, src: res.src } as SceneNode) : n))
      };
      return { doc: next, summary: res.note };
    }

    if (action === 'hue') {
      const degrees = num(input.degrees, 0);
      const res = await applyStyleOp(src, { kind: 'hue', degrees });
      const next: Document = {
        ...doc,
        nodes: doc.nodes.map((n: SceneNode) => (n.id === id ? ({ ...n, src: res.src } as SceneNode) : n))
      };
      return { doc: next, summary: res.note };
    }

    if (action === 'recolor') {
      const from = str(input.from, '#00FF00');
      const to = str(input.to, '#0000FF');
      const res = await applyStyleOp(src, {
        kind: 'recolor',
        from,
        to,
        tolerance: num(input.tolerance, 0.15),
        amount: num(input.amount, 1)
      });
      const next: Document = {
        ...doc,
        nodes: doc.nodes.map((n: SceneNode) => (n.id === id ? ({ ...n, src: res.src } as SceneNode) : n))
      };
      return { doc: next, summary: res.note };
    }

    if (action === 'channels') {
      const res = await applyStyleOp(src, {
        kind: 'channels',
        r: str(input.r, 'r') as 'r' | 'g' | 'b',
        g: str(input.g, 'g') as 'r' | 'g' | 'b',
        b: str(input.b, 'b') as 'r' | 'g' | 'b'
      });
      const next: Document = {
        ...doc,
        nodes: doc.nodes.map((n: SceneNode) => (n.id === id ? ({ ...n, src: res.src } as SceneNode) : n))
      };
      return { doc: next, summary: res.note };
    }

    if (action === 'mask') {
      const raw = (input.mask ?? input.maskOptions ?? {}) as Record<string, unknown>;
      const opts = {
        kind: (str(raw.kind, 'shape') as MaskKind) ?? 'shape',
        shape: (str(raw.shape, 'ellipse') as 'ellipse' | 'rect' | 'roundrect') ?? 'ellipse',
        angle: num(raw.angle, 0),
        from: num(raw.from, 0),
        to: num(raw.to, 1),
        feather: num(raw.feather, 12),
        threshold: num(raw.threshold, 0.6),
        color: str(raw.color, '#ffffff'),
        tolerance: num(raw.tolerance, 40),
        keep: raw.keep !== false,
        rect: (raw.rect as { x: number; y: number; w: number; h: number }) ?? { x: 0, y: 0, w: 1000, h: 1000 }
      };
      const res = await applyStyleOp(src, {
        kind: 'mask',
        opts,
        edit: (str(raw.edit, 'grade') as 'grade' | 'style' | 'brighten') ?? 'grade'
      });
      const next: Document = {
        ...doc,
        nodes: doc.nodes.map((n) => (n.id === id ? ({ ...n, src: res.src } as SceneNode) : n))
      };
      return { doc: next, summary: res.note };
    }

    let op: PhotoOp;
    let noteExtra = '';
    if (action === 'tone' || action === 'color' || action === 'detail') {
      const parsed =
        action === 'tone'
          ? parseToneInput(input)
          : action === 'color'
            ? parseColorInput(input)
            : parseDetailInput(input);
      if (parsed.bad.length && !parsed.active) {
        return {
          doc,
          summary: 'Не разобрал JSON в поле ' + parsed.bad[0] + ': проверь фигурные скобки и кавычки.'
        };
      }
      if (parsed.bad.length) noteExtra = 'Не разобрал JSON в поле ' + parsed.bad.join(', ') + ' — поле пропущено.';
      op = { kind: action, opts: parsed.opts } as PhotoOp;
    } else if (action === 'select') {
      const modeRaw = str(input.mode, 'point').trim().toLowerCase();
      const mode = (['point', 'rect', 'ellipse', 'polygon', 'color'].includes(modeRaw) ? modeRaw : 'point') as SelectOptions['mode'];
      const effectRaw = str(input.effect, 'darken').trim().toLowerCase();
      const EFFECTS: SelectEffect[] = ['darken', 'blur', 'desaturate', 'fill', 'sharpen', 'cutout', 'delete', 'mask_layer'];
      if (!(EFFECTS as string[]).includes(effectRaw)) {
        return {
          doc,
          summary: 'Неизвестное действие выделения «' + str(input.effect, '') + '». Доступны: ' + EFFECTS.join(', ') + '.'
        };
      }
      const effect = effectRaw as SelectEffect;
      const opts: SelectOptions = {
        mode,
        coord: str(input.coord, 'px').trim().toLowerCase() === 'pct' ? 'pct' : 'px',
        tolerance: clampf(num(input.tolerance, 32), 0, 255),
        contiguous: bool(input.contiguous, true),
        invert: bool(input.invert, false),
        feather: clampf(num(input.feather, 0), 0, 64),
        refine: clampf(num(input.refine, 0), 0, 1),
        decontaminate: bool(input.decontaminate, false)
      };
      const x = optNumber(input.x);
      if (x !== undefined) opts.x = x;
      const y = optNumber(input.y);
      if (y !== undefined) opts.y = y;
      const w = optNumber(input.w);
      if (w !== undefined) opts.w = w;
      const h = optNumber(input.h);
      if (h !== undefined) opts.h = h;
      const pts = input.points;
      if (typeof pts === 'string' && pts.trim()) opts.points = pts;
      else if (Array.isArray(pts)) opts.points = pts as SelectOptions['points'];
      if (input.color !== undefined) opts.color = normalizeColor(input.color, '#ffffff');
      const stepTol = optNumber(input.step_tolerance ?? input.stepTolerance);
      if (stepTol !== undefined) opts.stepTolerance = clampf(stepTol, 0, 255);
      const effectOpts: ApplySelectionOptions = {
        effect,
        strength: clampf(num(input.strength, 0.5), 0, 1),
        blur: clampf(num(input.blur, 8), 0, 64),
        sharpen: clampf(num(input.sharpen, 0.6), 0, 4),
        color: normalizeColor(input.fill_color ?? input.color, '#ffffff')
      };
      op = { kind: 'select', opts, effect: effectOpts };
    } else if (action === 'content_fill') {
      const spec = areaSpecFrom(input, 'rect');
      const fill = fillOptsFrom(input);
      op = { kind: 'content_fill', opts: { ...spec, ...fill } };
    } else if (action === 'remove_object') {
      const fill = fillOptsFrom(input);
      const areas = parseAreas(input.areas);
      if (areas) {
        op = { kind: 'remove_object', opts: { ...fill, areas } };
      } else {
        const single = areaSpecFrom(input, 'ellipse');
        if (single.margin === undefined) single.margin = clampf(num(input.margin, 6), 0, 64);
        op = { kind: 'remove_object', opts: { ...fill, ...single } };
      }
    } else if (action === 'portrait') {
      const po: PortraitOptions = {
        smooth: clampf(num(input.smooth, 0), 0, 1),
        texture: clampf(num(input.texture, 0.6), 0, 1),
        tone: clampf(num(input.tone, 0), -1, 1),
        detail: clampf(num(input.detail, 0), 0, 1),
        sharpen: clampf(num(input.sharpen, 0), 0, 1.5),
        skinOnly: bool(input.skin_only ?? input.skinOnly, true),
        redeye: bool(input.redeye, false),
        redeyeSensitivity: clampf(num(input.redeye_sensitivity ?? input.redeyeSensitivity, 0.5), 0, 1),
        redeyeAmount: clampf(num(input.redeye_amount ?? input.redeyeAmount, 1), 0, 1)
      };
      op = { kind: 'portrait', opts: po };
    } else if (action === 'focus') {
      const modeRaw = str(input.mode, 'portrait').trim().toLowerCase();
      const mode = modeRaw === 'depth' || modeRaw === 'motion' || modeRaw === 'zoom' ? modeRaw : 'portrait';
      const subjRaw = str(input.subject, 'auto').trim().toLowerCase();
      const fo: FocusOptions = {
        mode,
        blur: clampf(num(input.blur, 14), 0, 64),
        bokeh: clampf(num(input.bokeh, 0.5), 0, 1),
        bokehBright: clampf(num(input.bokeh_bright ?? input.bokehBright, 0.4), 0, 1),
        subject: subjRaw === 'ellipse' || subjRaw === 'rect' ? 'ellipse' : 'auto',
        edge: clampf(num(input.edge, 0.5), 0, 1),
        preserveSubject: bool(input.preserve_subject ?? input.preserveSubject, true),
        angle: clampf(num(input.angle, 0), -180, 180),
        from: clampf(num(input.from, 0.35), 0, 1),
        to: clampf(num(input.to, 0.85), 0, 1),
        length: clampf(num(input.length, 24), 0, 64),
        strength: clampf(num(input.strength, 0.5), 0, 1)
      };
      const coordRaw = str(input.coord, '').trim().toLowerCase();
      if (coordRaw === 'pct' || coordRaw === 'px') fo.coord = coordRaw;
      const fx = optNumber(input.x);
      if (fx !== undefined) fo.x = fx;
      const fy = optNumber(input.y);
      if (fy !== undefined) fo.y = fy;
      const fw = optNumber(input.w);
      if (fw !== undefined) fo.w = fw;
      const fh = optNumber(input.h);
      if (fh !== undefined) fo.h = fh;
      op = { kind: 'focus', opts: fo };
    } else if (action === 'redeye') {
      const ro: RedEyeOptions = {
        sensitivity: clampf(num(input.sensitivity ?? input.redeye_sensitivity, 0.5), 0, 1),
        amount: clampf(num(input.amount ?? input.redeye_amount, 1), 0, 1)
      };
      const rx = optNumber(input.x);
      if (rx !== undefined) ro.x = rx;
      const ry = optNumber(input.y);
      if (ry !== undefined) ro.y = ry;
      const rr = optNumber(input.radius);
      if (rr !== undefined) ro.radius = rr;
      op = { kind: 'redeye', opts: ro };
    } else if (action === 'rotate') {
      op = {
        kind: 'rotate',
        opts: {
          angle: num(input.angle, 0),
          mode: str(input.fit, 'trim') === 'expand' ? 'expand' : 'trim',
          background: backgroundOf(input.background),
          sampling: samplingOf(input.sampling)
        }
      };
    } else if (action === 'flip') {
      const raw = str(input.dir, 'h').trim().toLowerCase();
      let dir: 'h' | 'v' | 'both' | undefined;
      if (raw === 'both' || raw === 'b' || raw === 'оба' || raw === 'об' || raw === 'все') dir = 'both';
      else if (raw === 'h' || raw === 'horizontal' || raw === 'горизонтально' || raw === 'гор') dir = 'h';
      else if (raw === 'v' || raw === 'vertical' || raw === 'вертикально' || raw === 'вер') dir = 'v';
      if (!dir) return { doc, summary: 'Направление отражения не распознано: dir = h, v или both.' };
      op = { kind: 'flip', opts: { dir } };
    } else if (action === 'crop') {
      const aspect = parseAspect(input.aspect);
      if (typeof aspect === 'number' && Number.isNaN(aspect)) {
        return {
          doc,
          summary: 'Аспект «' + str(input.aspect, '') + '» не распознан: используй 1:1, 4:5, 3:2, 16:9, 2:1 или число.'
        };
      }
      const scale = clampf(num(input.scale, 1), 0.05, 1);
      let x = optNumber(input.x);
      let y = optNumber(input.y);
      let w = optNumber(input.w);
      let h = optNumber(input.h);
      if (scale < 1) {
        x = (1 - scale) / 2;
        y = (1 - scale) / 2;
        w = scale;
        h = scale;
      }
      op = {
        kind: 'crop',
        opts: {
          ...(x !== undefined ? { x } : {}),
          ...(y !== undefined ? { y } : {}),
          ...(w !== undefined ? { w } : {}),
          ...(h !== undefined ? { h } : {}),
          unit: str(input.unit, 'fraction') === 'px' ? 'px' : 'fraction',
          ...(aspect !== undefined ? { aspect } : {})
        }
      };
    } else if (action === 'straighten') {
      const angle = num(input.angle, 0);
      op = {
        kind: 'straighten',
        opts: {
          ...(Math.abs(angle) > 0.05 ? { angle } : {}),
          auto: true,
          maxAngle: clampf(num(input.max_angle, 15), 1, 45),
          minConfidence: clampf(num(input.min_confidence, 0.25), 0, 1),
          mode: str(input.fit, 'trim') === 'expand' ? 'expand' : 'trim',
          background: backgroundOf(input.background),
          sampling: samplingOf(input.sampling)
        }
      };
    } else if (action === 'perspective') {
      let corners: PerspectiveOptions['corners'];
      const rawC = input.corners;
      if (rawC !== undefined && rawC !== null && rawC !== '') {
        const j = readJson(rawC);
        if (j.ok && Array.isArray(j.value) && (j.value.length === 4 || j.value.length === 8)) {
          corners = j.value as PerspectiveOptions['corners'];
        }
      }
      op = {
        kind: 'perspective',
        opts: {
          keystoneV: clampf(num(input.keystone_v ?? input.keystoneV, 0), -1, 1),
          keystoneH: clampf(num(input.keystone_h ?? input.keystoneH, 0), -1, 1),
          ...(corners ? { corners } : {}),
          autoCrop: bool(input.auto_crop ?? input.autoCrop, false),
          sampling: samplingOf(input.sampling),
          background: backgroundOf(input.background)
        }
      };
    } else if (action === 'lens_correct') {
      op = {
        kind: 'lens_correct',
        opts: {
          k1: num(input.k1, 0),
          k2: num(input.k2, 0),
          keepFraming: bool(input.zoom_compensate ?? input.zoomCompensate, true),
          vignetteFix: num(input.vignette_fix ?? input.vignetteFix, 0),
          sampling: samplingOf(input.sampling),
          background: backgroundOf(input.background)
        }
      };
    } else if (action === 'liquify') {
      const modeRaw = str(input.liquify_mode ?? input.mode, 'twirl').trim().toLowerCase();
      const mode = modeRaw === 'bulge' || modeRaw === 'pucker' ? modeRaw : 'twirl';
      const pick = (a: unknown, b: unknown): unknown => (a !== undefined && a !== '' ? a : b);
      op = {
        kind: 'liquify',
        opts: {
          mode,
          amount: clampf(num(pick(input.liquify_amount, input.amount), 0.5), 0, 1),
          radius: clampf(num(pick(input.liquify_radius, input.radius), 0.35), 0.05, 1),
          x: clampf(num(pick(input.liquify_x, input.x), 0.5), 0, 1),
          y: clampf(num(pick(input.liquify_y, input.y), 0.5), 0, 1),
          sampling: samplingOf(input.sampling)
        }
      };
    } else if (action === 'stylize') {
      const rawEffect = str(input.effect, '');
      const eff = artEffectOf(rawEffect);
      if (!eff) {
        return {
          doc,
          summary: 'Неизвестный эффект «' + rawEffect + '». Доступны: ' + ART_EFFECT_LIST.join(', ') + '.'
        };
      }
      const shapeRaw = str(input.shape, 'circle').trim().toLowerCase();
      const shape = ['circle', 'square', 'line', 'diamond', 'roundrect'].includes(shapeRaw) ? shapeRaw : 'circle';
      op = {
        kind: 'stylize',
        opts: {
          effect: eff,
          strength: clampf(num(input.strength, 0.9), 0, 1),
          detail: clampf(num(input.detail, 3), 1, 8),
          colors: clampf(num(input.colors, 5), 2, 8),
          cell: clampf(num(input.cell, 8), 2, 32),
          angle: clampf(num(input.angle, 45), 0, 180),
          level: clampf(num(input.level, 0.5), 0, 1),
          shape: shape as StylizeOptions['shape'],
          shift: clampf(num(input.shift, 6), 0, 32),
          rows: clampf(num(input.rows, 6), 0, 40),
          length: clampf(num(input.length, 12), 1, 32),
          focus: clampf(num(input.focus, 0.2), 0.05, 0.5),
          softness: clampf(num(input.softness, 0.5), 0, 1),
          grainSize: clampf(num(input.grain_size ?? input.grainSize, 1), 1, 4),
          grainColor: bool(input.grain_color ?? input.grainColor, false)
        }
      };
    } else if (action === 'retouch') {
      const removeRaw = str(input.remove, 'auto');
      const remove: 'auto' | 'color' | 'none' =
        removeRaw === 'color' || removeRaw === 'none' ? removeRaw : 'auto';
      op = {
        kind: 'retouch',
        opts: {
          remove,
          color: normalizeColor(input.color, '#ffffff'),
          tolerance: num(input.tolerance, 42),
          feather: num(input.feather, 1),
          contrast: num(input.contrast, 0),
          saturation: num(input.saturation, 0),
          sharpen: num(input.sharpen, 0)
        }
      };
    } else if (action === 'smart_bg') {
      op = {
        kind: 'smart_bg',
        opts: {
          engine: str(input.engine, 'neural') === 'color' ? 'color' : 'neural',
          tolerance: num(input.tolerance, 6),
          feather: num(input.feather, 2),
          defringe: input.defringe !== false
        }
      };
    } else if (action === 'auto_color') {
      op = {
        kind: 'auto_color',
        opts: {
          strength: num(input.strength, 0.85),
          vibrance: input.vibrance !== false
        }
      };
    } else if (action === 'object_shadow') {
      op = {
        kind: 'object_shadow',
        opts: {
          cut: input.cut !== false,
          dx: input.dx === undefined ? undefined : num(input.dx, 0),
          dy: input.dy === undefined ? undefined : num(input.dy, 0),
          blur: input.blur === undefined ? undefined : num(input.blur, 12),
          dxPct: optNumber(input.dxPct),
          dyPct: optNumber(input.dyPct),
          blurPct: optNumber(input.blurPct),
          opacity: num(input.opacity, 0.42),
          color: normalizeColor(input.color, '#000000')
        }
      };
    } else if (action === 'remove_bg') {
      op = {
        kind: 'remove_bg',
        opts: {
          mode: (str(input.mode, 'auto') as 'auto' | 'color') ?? 'auto',
          color: str(input.color, '#ffffff') || undefined,
          tolerance: num(input.tolerance, 42),
          feather: num(input.feather, 1)
        }
      };
    } else if (action === 'heal') {
      op = {
        kind: 'heal',
        opts: {
          x: num(input.x, 0),
          y: num(input.y, 0),
          radius: num(input.radius, 18),
          softness: num(input.softness, 0.6),
          mode: str(input.mode, 'auto') === 'content' ? 'content' : str(input.mode, 'auto') === 'color' ? 'color' : 'auto'
        }
      };
    } else if (action === 'clone') {
      op = {
        kind: 'clone',
        opts: {
          sourceX: num(input.sourceX, 0),
          sourceY: num(input.sourceY, 0),
          destX: num(input.destX, 0),
          destY: num(input.destY, 0),
          radius: num(input.radius, 20),
          softness: num(input.softness, 0.5)
        }
      };
    } else if (action === 'upscale') {
      op = { kind: 'upscale', factor: num(input.factor, 2) };
    } else {
      const raw = (input.adjust ?? {}) as Record<string, unknown>;
      op = {
        kind: 'adjust',
        opts: {
          exposure: num(raw.exposure, 0),
          contrast: num(raw.contrast, 0),
          saturation: num(raw.saturation, 0),
          temperature: num(raw.temperature, 0),
          sharpen: num(raw.sharpen, 0),
          blur: num(raw.blur, 0),
          vignette: num(raw.vignette, 0),
          grain: num(raw.grain, 0)
        }
      };
    }

    const res = await applyPhotoOp(src, op);
    // Защитная проверка пропустила операцию — узел не трогаем и не врём «готово».
    if (res.skipped) return { doc, summary: res.note };
    const next: Document = {
      ...doc,
      nodes: doc.nodes.map((n) => (n.id === id ? withPhotoResult(n, res) : n))
    };
    return {
      doc: next,
      summary:
        res.note +
        (noteExtra ? ' ' + noteExtra : '') +
        ' Доля фона: ' +
        Math.round(res.background * 100) +
        '%.'
    };
  } catch (err) {
    const msg = ((err as Error)?.message ?? 'ошибка');
    return {
      doc,
      summary:
        'С фото не вышло: ' +
        msg +
        '. Если картинка сгенерирована — попробуй add_image ещё раз; если она была загружена файлом — попроси пользователя загрузить её заново.'
    };
  }
}
