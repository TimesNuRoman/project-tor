/**
 * Цветовые инструменты фотографии.
 *
 * Тональные стили (photoFx) двигают свет и контраст, но не умеют
 * менять сам цвет: зелёный в синий превратить ими нельзя. Здесь —
 * операции над оттенком: поворот, выборочная перекраска и перестановка
 * каналов.
 *
 * Всё считается попиксельно над буфером RGBA, как и остальная фото-подсистема.
 * Полностью прозрачные пиксели (alpha = 0) цветовые операции не трогают.
 */
import { clamp, parseHex, type PixelImage } from './photo';

/** Цвет в HSV: оттенок в градусах (0..360), насыщенность и светлота 0..1. */
export interface Hsv {
  h: number;
  s: number;
  v: number;
}

/** Порог насыщенности: ниже него у пикселя нет различимого оттенка (серый/чёрный/белый). */
const ACHROMATIC_S = 0.08;

/** Допуск перекраски по умолчанию: полуширина 0.15 от 180°, то есть ±27°. */
const DEFAULT_TOLERANCE = 0.15;

/** Канал из байтового диапазона: нечисловое значение — ноль, выход за 0..255 обрезается. */
function byteValue(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return clamp(v, 0, 255);
}

/** Быстрая конверсия для горячих циклов: каналы уже конечные и лежат в 0..255. */
function rgbToHsvRaw(r: number, g: number, b: number): Hsv {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

/**
 * RGB (0..255) в HSV.
 * Каналы вне 0..255 обрезаются, нечисловые считаются нулём — результат всегда конечный.
 */
export function rgbToHsv(r: number, g: number, b: number): Hsv {
  return rgbToHsvRaw(byteValue(r), byteValue(g), byteValue(b));
}

/** Быстрая конверсия для горячих циклов: h/s/v уже конечные, s и v — в 0..1. */
function hsvToRgbRaw(h: number, s: number, v: number): [number, number, number] {
  const c = v * s;
  const hh = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hh % 2) - 1));
  let r = 0;
  let g = 0;
  let b = 0;
  if (hh < 1) {
    r = c;
    g = x;
  } else if (hh < 2) {
    r = x;
    g = c;
  } else if (hh < 3) {
    g = c;
    b = x;
  } else if (hh < 4) {
    g = x;
    b = c;
  } else if (hh < 5) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }
  const m = v - c;
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

/**
 * HSV в RGB (0..255).
 * Оттенок заворачивается в 0..360 (нечисловой считается нулём),
 * насыщенность и светлота обрезаются в 0..1, каналы результата — в 0..255.
 */
export function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const hue = Number.isFinite(h) ? h : 0;
  const sat = Number.isFinite(s) ? clamp(s, 0, 1) : 0;
  const val = Number.isFinite(v) ? clamp(v, 0, 1) : 0;
  const [r, g, b] = hsvToRgbRaw(hue, sat, val);
  return [clamp(r, 0, 255), clamp(g, 0, 255), clamp(b, 0, 255)];
}

/**
 * Строгий разбор цвета: hex (#rgb, #rrggbb, #rrggbbaa) или rgb()/rgba().
 * Возвращает null для мусора, чтобы вызывающий код мог пропустить шаг,
 * а не подставлять белый цвет из parseHex.
 */
function readColor(color: string): [number, number, number] | null {
  const s = color.trim();
  if (/^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(s)) {
    const rgb = parseHex(s);
    return rgb.every((v) => Number.isFinite(v)) ? rgb : null;
  }
  const m = /^rgba?\(([^)]+)\)$/i.exec(s);
  if (!m) return null;
  const parts = m[1].split(',').map((x) => x.trim());
  if (parts.length < 3 || parts.length > 4 || parts.some((x) => x === '')) return null;
  const rgb: [number, number, number] = [Number(parts[0]), Number(parts[1]), Number(parts[2])];
  return rgb.every((v) => Number.isFinite(v)) ? rgb : null;
}

/**
 * Оттенок цвета в градусах — по hex (#rgb, #rrggbb) или rgb()/rgba().
 * Некорректная строка даёт 0° (как белый цвет в parseHex).
 */
export function hueOf(color: string): number {
  const rgb = readColor(color);
  if (!rgb) return 0;
  return rgbToHsv(rgb[0], rgb[1], rgb[2]).h;
}

/**
 * Разница оттенков по короткой дуге: от -180 до 180 градусов
 * (на половине оборота, 180°, знак не определён и возвращается -180).
 * Нечисловые углы считаются нулём, поэтому результат всегда конечный.
 */
export function hueDelta(from: number, to: number): number {
  if (!Number.isFinite(from) || !Number.isFinite(to)) return 0;
  return (((to - from) % 360) + 540) % 360 - 180;
}

function copyImage(img: PixelImage): PixelImage {
  return { data: new Uint8ClampedArray(img.data), width: img.width, height: img.height };
}

/**
 * Общий сдвиг оттенка: все цвета поворачиваются по цветовому кругу.
 *
 * Зелёный (120°) при сдвиге +120° становится синим (240°).
 * Сдвиг 0, кратный 360° или нечисловой (NaN/±∞) ничего не меняет;
 * бесцветные (s = 0) и полностью прозрачные пиксели остаются как есть.
 */
export function hueRotate(img: PixelImage, degrees: number): PixelImage {
  const out = copyImage(img);
  if (!Number.isFinite(degrees) || degrees % 360 === 0) return out;
  const data = out.data;
  for (let p = 0; p < data.length; p += 4) {
    if (data[p + 3] === 0) continue;
    const c = rgbToHsvRaw(data[p], data[p + 1], data[p + 2]);
    if (c.s === 0) continue;
    const [r, g, b] = hsvToRgbRaw(c.h + degrees, c.s, c.v);
    data[p] = r;
    data[p + 1] = g;
    data[p + 2] = b;
  }
  return out;
}

/** Канал цвета. */
export type Channel = 'r' | 'g' | 'b';

export interface ChannelMixOptions {
  /** Откуда взять красный канал. */
  r?: Channel;
  /** Откуда взять зелёный канал. */
  g?: Channel;
  /** Откуда взять синий канал. */
  b?: Channel;
}

function pickChannel(value: unknown, fallback: Channel): Channel {
  return value === 'r' || value === 'g' || value === 'b' ? value : fallback;
}

/**
 * Перестановка (или копирование) каналов: каждый канал результата берётся
 * из выбранного исходного — например, поменять красный и синий.
 *
 * Меняет тон картинки без потери структуры — грубый, но честный приём.
 * Неизвестное имя канала игнорируется: такой канал остаётся на своём месте.
 */
export function mixChannels(img: PixelImage, opts: ChannelMixOptions): PixelImage {
  const out = copyImage(img);
  const data = out.data;
  const offset = (c: Channel): number => (c === 'r' ? 0 : c === 'g' ? 1 : 2);
  const srcR = offset(pickChannel(opts.r, 'r'));
  const srcG = offset(pickChannel(opts.g, 'g'));
  const srcB = offset(pickChannel(opts.b, 'b'));
  for (let p = 0; p < data.length; p += 4) {
    if (data[p + 3] === 0) continue;
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    data[p] = srcR === 0 ? r : srcR === 1 ? g : b;
    data[p + 1] = srcG === 0 ? r : srcG === 1 ? g : b;
    data[p + 2] = srcB === 0 ? r : srcB === 1 ? g : b;
  }
  return out;
}

export interface RecolorOptions {
  /** Какой цвет перекрашиваем (hex или rgb()). */
  from: string;
  /** В какой цвет перекрашиваем. */
  to: string;
  /** Половина диапазона оттенков в долях от 180°: 0 — только точный оттенок, 0.15 (±27°) по умолчанию, 1 — весь круг. */
  tolerance?: number;
  /** Сила перекраски 0..1 (по умолчанию 1). */
  amount?: number;
}

type RecolorRule =
  | { mode: 'shift'; fromH: number; delta: number; tol: number; edge: number; amount: number }
  | { mode: 'fade'; fromH: number; tol: number; edge: number; toS: number; amount: number }
  | { mode: 'tint'; toH: number; toS: number; amount: number };

function finiteOr(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) ? value : fallback;
}

/** Готовит правило перекраски; null — шаг ничего не меняет (или задан мусор). */
function prepareRecolor(opts: RecolorOptions): RecolorRule | null {
  const fromRgb = readColor(opts.from);
  const toRgb = readColor(opts.to);
  if (!fromRgb || !toRgb) return null;
  const from = rgbToHsv(fromRgb[0], fromRgb[1], fromRgb[2]);
  const to = rgbToHsv(toRgb[0], toRgb[1], toRgb[2]);
  const tol = clamp(finiteOr(opts.tolerance, DEFAULT_TOLERANCE), 0, 1) * 180;
  const amount = clamp(finiteOr(opts.amount, 1), 0, 1);
  if (amount <= 0) return null;
  const fromGray = from.s < ACHROMATIC_S;
  const toGray = to.s < ACHROMATIC_S;
  // У бесцветного цвета оттенок не определён (rgbToHsv отдаёт 0° = красный),
  // поэтому серую цель обрабатываем через насыщенность, а не через оттенок 0°.
  if (fromGray) {
    // Серый → серый: менять нечего.
    if (toGray) return null;
    return { mode: 'tint', toH: to.h, toS: to.s, amount };
  }
  if (toGray) {
    return { mode: 'fade', fromH: from.h, tol, edge: tol * 0.25, toS: to.s, amount };
  }
  const delta = hueDelta(from.h, to.h);
  if (!delta) return null;
  return { mode: 'shift', fromH: from.h, delta, tol, edge: tol * 0.25, amount };
}

/**
 * Применяет правило к пикселю в HSV. null — пиксель не попал в диапазон.
 * Возвращает новый цвет (0..255) при срабатывании.
 */
function applyRecolorRule(hsv: Hsv, rule: RecolorRule): [number, number, number] | null {
  if (rule.mode === 'tint') {
    if (hsv.s >= ACHROMATIC_S) return null;
    // Чем ближе пиксель к чистому серому, тем полнее заливка.
    const w = 1 - hsv.s / ACHROMATIC_S;
    const s = hsv.s + (rule.toS - hsv.s) * rule.amount * w;
    return hsvToRgbRaw(rule.toH, s, hsv.v);
  }
  // Бесцветные пиксели оттенка не имеют — по кругу они не ищутся.
  if (hsv.s < ACHROMATIC_S) return null;
  const d = Math.abs(hueDelta(rule.fromH, hsv.h));
  if (d > rule.tol) return null;
  // Край диапазона переходит плавно, середина перекрашивается целиком.
  const w = d <= rule.tol - rule.edge ? 1 : 1 - (d - (rule.tol - rule.edge)) / rule.edge;
  if (rule.mode === 'fade') {
    const s = hsv.s + (rule.toS - hsv.s) * rule.amount * clamp(w, 0, 1);
    return hsvToRgbRaw(hsv.h, s, hsv.v);
  }
  return hsvToRgbRaw(hsv.h + rule.delta * rule.amount * clamp(w, 0, 1), hsv.s, hsv.v);
}

/**
 * Выборочная перекраска: пиксели близкого оттенка меняют оттенок,
 * остальные не трогаются.
 *
 * Диапазон задаёт tolerance (±tolerance·180°), край диапазона (четверть
 * полуширины) переходит плавно. Бесцветные пиксели (насыщенность ниже 0.08)
 * оттенка не имеют и по кругу не ищутся: если `from` цветной, они остаются
 * как есть. Если серый сам `from` (например, #808080), то наоборот —
 * перекрашиваются бесцветные пиксели, получая оттенок и насыщенность `to`;
 * если серый `to`, попавшие в диапазон пиксели обесцвечиваются к его
 * насыщенности с сохранением светлоты.
 * Некорректная строка цвета пропускает шаг; нечисловые tolerance/amount
 * берут значения по умолчанию (0.15 и 1).
 *
 * Пример: зелёный (from #2FBF3F) → синий (to #1F7FD0).
 */
export function recolorHue(img: PixelImage, opts: RecolorOptions): PixelImage {
  return recolorMany(img, [opts]);
}

/**
 * Перекраска по диапазону оттенков с сохранением светлоты.
 * Один вызов — несколько целевых оттенков.
 *
 * Все правила проверяются по исходному пикселю за один проход, поэтому
 * результат не зависит от того, что сделали предыдущие правила (перекраска
 * зелёного в синий не зацепится вторым правилом «синий → красный»).
 * Если пиксель попал сразу в несколько диапазонов, побеждает первое правило
 * списка. Пустой список (или список без результативных правил) возвращает
 * копию картинки.
 */
export function recolorMany(
  img: PixelImage,
  list: { from: string; to: string; tolerance?: number; amount?: number }[]
): PixelImage {
  const out = copyImage(img);
  const rules: RecolorRule[] = [];
  for (const item of list) {
    const rule = prepareRecolor(item);
    if (rule) rules.push(rule);
  }
  if (rules.length === 0) return out;
  const data = out.data;
  for (let p = 0; p < data.length; p += 4) {
    if (data[p + 3] === 0) continue;
    const hsv = rgbToHsvRaw(data[p], data[p + 1], data[p + 2]);
    for (let i = 0; i < rules.length; i++) {
      const recolored = applyRecolorRule(hsv, rules[i]);
      if (!recolored) continue;
      data[p] = recolored[0];
      data[p + 1] = recolored[1];
      data[p + 2] = recolored[2];
      break;
    }
  }
  return out;
}

// ---------- цветокоррекция: баланс белого, vibrance, HSL, тонирование ----------

/** Число из опций: NaN/не-число → дефолт, ±Infinity → граница диапазона. */
function optRange(v: unknown, def: number, lo: number, hi: number): number {
  if (typeof v !== 'number' || Number.isNaN(v)) return clamp(def, lo, hi);
  return clamp(v, lo, hi);
}

function isPlainObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** Яркость 0..1 из каналов 0..1 (та же формула, что в adjustPhoto). */
function colorLuma(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Размеры картинки для цветовых авто-расчётов (буфер короче w*h*4 обрезается). */
function colorDims(img: PixelImage): { width: number; height: number; total: number } {
  const w = typeof img.width === 'number' && Number.isFinite(img.width) && img.width > 0 ? Math.floor(img.width) : 0;
  const h = typeof img.height === 'number' && Number.isFinite(img.height) && img.height > 0 ? Math.floor(img.height) : 0;
  const len = img.data ? img.data.length : 0;
  let total = w * h;
  if (total * 4 > len) total = Math.floor(len / 4);
  const hh = w > 0 ? Math.floor(total / w) : 0;
  return { width: w, height: hh, total: w * hh };
}

// --- баланс белого ---

export interface WhiteBalanceOptions {
  /** Температура: -1..1 (холоднее — теплее), по умолчанию 0. */
  temp?: number;
  /** Оттенок: -1..1 (зелёный — пурпур), по умолчанию 0. */
  tint?: number;
}

export interface WhiteBalanceResult {
  temp: number;
  tint: number;
}

interface WbPrepared {
  lutR: Uint8Array;
  lutG: Uint8Array;
  lutB: Uint8Array;
}

function prepareWhiteBalance(opts: unknown): WbPrepared | null {
  const o = isPlainObj(opts) ? opts : {};
  const temp = optRange(o.temp, 0, -1, 1);
  const tint = optRange(o.tint, 0, -1, 1);
  if (temp === 0 && tint === 0) return null;
  const fr = Math.pow(2, temp * 0.35);
  const fb = Math.pow(2, -temp * 0.35);
  const fg = Math.pow(2, -tint * 0.28);
  const lutR = new Uint8Array(256);
  const lutG = new Uint8Array(256);
  const lutB = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    lutR[i] = clamp(Math.round(i * fr), 0, 255);
    lutG[i] = clamp(Math.round(i * fg), 0, 255);
    lutB[i] = clamp(Math.round(i * fb), 0, 255);
  }
  return { lutR, lutG, lutB };
}

function applyChannelLutsTo(data: Uint8ClampedArray, lutR: Uint8Array, lutG: Uint8Array, lutB: Uint8Array): void {
  const len = data.length;
  for (let p = 0; p + 3 < len; p += 4) {
    if (data[p + 3] === 0) continue;
    data[p] = lutR[data[p]];
    data[p + 1] = lutG[data[p + 1]];
    data[p + 2] = lutB[data[p + 2]];
  }
}

/**
 * Баланс белого в понятных единицах: temp > 0 греет (красный вверх, синий вниз),
 * tint > 0 уводит в пурпур (зелёный вниз). Нули — копия входа.
 */
export function whiteBalance(img: PixelImage, opts: WhiteBalanceOptions = {}): PixelImage {
  const out = copyImage(img);
  const prep = prepareWhiteBalance(opts);
  if (prep) applyChannelLutsTo(out.data, prep.lutR, prep.lutG, prep.lutB);
  return out;
}

/** Авто-баланс белого по нейтральным пикселям (gray-world без насыщенных). */
export function autoWhiteBalance(img: PixelImage): WhiteBalanceResult {
  const zero: WhiteBalanceResult = { temp: 0, tint: 0 };
  const { total } = colorDims(img);
  if (total === 0) return zero;
  const data = img.data;
  const stride = Math.max(1, Math.floor(total / 65536));
  let sr = 0;
  let sg = 0;
  let sb = 0;
  let count = 0;
  for (let i = 0; i < total; i += stride) {
    const p = i * 4;
    if (data[p + 3] === 0) continue;
    const r = data[p] / 255;
    const g = data[p + 1] / 255;
    const b = data[p + 2] / 255;
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    const s = mx > 0 ? (mx - mn) / mx : 0;
    if (s > 0.35) continue;
    sr += r;
    sg += g;
    sb += b;
    count++;
  }
  if (count < 50) return zero;
  const mr = sr / count;
  const mg = sg / count;
  const mb = sb / count;
  if (!(mr > 1e-4 && mg > 1e-4 && mb > 1e-4)) return zero;
  const gr = mg / mr;
  const gb = mg / mb;
  const gg = mg / Math.sqrt(mr * mb);
  return {
    temp: clamp(Math.log2(gr / gb) / 0.7, -1, 1),
    tint: clamp(-Math.log2(gg) / 0.28, -1, 1)
  };
}

// --- vibrance / saturation ---

export interface VibranceOptions {
  /** Живость: -1..1, поднимает недонасыщенное и щадит кожу и насыщенное. */
  vibrance?: number;
  /** Общая насыщенность: -1..1 (-1 — чёрно-белое). */
  saturation?: number;
}

function applyVibranceTo(data: Uint8ClampedArray, vib: number, sat: number): void {
  const len = data.length;
  for (let p = 0; p + 3 < len; p += 4) {
    if (data[p + 3] === 0) continue;
    const r = data[p] / 255;
    const g = data[p + 1] / 255;
    const b = data[p + 2] / 255;
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    if (mx === mn) continue;
    const s = (mx - mn) / mx;
    const lum = colorLuma(r, g, b);
    let wSkin = 0;
    if (vib !== 0 && s >= 0.15 && s <= 0.7) {
      // оттенок без промежуточного объекта: только для защиты кожи
      const dl = mx - mn;
      let h = 0;
      if (mx === r) h = ((g - b) / dl) % 6;
      else if (mx === g) h = (b - r) / dl + 2;
      else h = (r - g) / dl + 4;
      h *= 60;
      if (h < 0) h += 360;
      let d = Math.abs(h - 30);
      if (d > 180) d = 360 - d;
      wSkin = 0.5 * (1 + Math.cos(Math.PI * clamp(d / 20, 0, 1)));
    }
    const factor = clamp(1 + vib * 0.9 * (1 - s) * (1 - 0.6 * wSkin) + sat, 0, 3);
    if (factor === 1) continue;
    // Uint8Clamped сам зажимает и округляет; серый (mx === mn) сюда не попадает.
    data[p] = (lum + (r - lum) * factor) * 255;
    data[p + 1] = (lum + (g - lum) * factor) * 255;
    data[p + 2] = (lum + (b - lum) * factor) * 255;
  }
}

export function vibrancePhoto(img: PixelImage, opts: VibranceOptions = {}): PixelImage {
  const o = isPlainObj(opts) ? opts : {};
  const vib = optRange(o.vibrance, 0, -1, 1);
  const sat = optRange(o.saturation, 0, -1, 1);
  const out = copyImage(img);
  if (vib !== 0 || sat !== 0) applyVibranceTo(out.data, vib, sat);
  return out;
}

// --- HSL-миксы ---

export interface HslAdjust {
  /** Сдвиг оттенка: ±1 = ±30°. */
  hue?: number;
  /** Насыщенность: -1 снимает цвет полностью. */
  saturation?: number;
  /** Яркость: + светлее, - темнее. */
  luminance?: number;
}

export interface HslMixOptions {
  red?: HslAdjust;
  orange?: HslAdjust;
  yellow?: HslAdjust;
  green?: HslAdjust;
  aqua?: HslAdjust;
  blue?: HslAdjust;
  purple?: HslAdjust;
  magenta?: HslAdjust;
  /** Группа «кожа»: orange (1.0) + red (0.35). */
  skin?: HslAdjust;
  /** Группа «зелень»: green (0.7) + aqua (0.3). */
  greens?: HslAdjust;
  /** Группа «небо»: blue (0.7) + aqua (0.3). */
  sky?: HslAdjust;
}

const HSL_IDS = ['red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'purple', 'magenta'] as const;
const HSL_CENTERS = [0, 30, 60, 120, 180, 225, 270, 315];
const HSL_GROUPS: { name: string; parts: [number, number][] }[] = [
  { name: 'skin', parts: [[1, 1.0], [0, 0.35]] },
  { name: 'greens', parts: [[3, 0.7], [4, 0.3]] },
  { name: 'sky', parts: [[5, 0.7], [4, 0.3]] }
];

interface HslPrepared {
  hue: Float64Array;
  sat: Float64Array;
  lum: Float64Array;
  /** Таблица косинусного окна по градусу дистанции (0..60) для линейной интерполяции. */
  wt: Float64Array;
  /** Сумма весов всех 8 диапазонов по оттенку (шаг 0.5°): нормировка без обхода всех окон. */
  sumT: Float64Array;
  /** Только диапазоны с ненулевой правкой — остальные окна в сумму входят, но не считаются. */
  active: number[];
}

/** Таблица весов окна 0.5·(1 + cos(π·d/60)) с шагом 1° (d = 0..60). */
const HSL_WINDOW: Float64Array = (() => {
  const t = new Float64Array(62);
  for (let k = 0; k <= 61; k++) {
    const d = Math.min(k, 60);
    t[k] = k >= 60 ? 0 : 0.5 * (1 + Math.cos((Math.PI * d) / 60));
  }
  return t;
})();

function readHslAdj(v: unknown): [number, number, number] | null {
  if (!isPlainObj(v)) return null;
  const hue = optRange(v.hue, 0, -1, 1);
  const sat = optRange(v.saturation, 0, -1, 1);
  const lum = optRange(v.luminance, 0, -1, 1);
  if (hue === 0 && sat === 0 && lum === 0) return null;
  return [hue, sat, lum];
}

function prepareHsl(mix: unknown): HslPrepared | null {
  if (!isPlainObj(mix)) return null;
  const hue = new Float64Array(8);
  const sat = new Float64Array(8);
  const lum = new Float64Array(8);
  let any = false;
  const add = (idx: number, adj: [number, number, number], w: number): void => {
    hue[idx] += adj[0] * w;
    sat[idx] += adj[1] * w;
    lum[idx] += adj[2] * w;
    any = true;
  };
  for (let k = 0; k < 8; k++) {
    const adj = readHslAdj(mix[HSL_IDS[k]]);
    if (adj) add(k, adj, 1);
  }
  for (const g of HSL_GROUPS) {
    const adj = readHslAdj(mix[g.name]);
    if (!adj) continue;
    for (const [idx, w] of g.parts) add(idx, adj, w);
  }
  if (!any) return null;
  const active: number[] = [];
  for (let k = 0; k < 8; k++) {
    hue[k] = clamp(hue[k], -1, 1);
    sat[k] = clamp(sat[k], -1, 1);
    lum[k] = clamp(lum[k], -1, 1);
    if (hue[k] !== 0 || sat[k] !== 0 || lum[k] !== 0) active.push(k);
  }
  if (active.length === 0) return null;
  const sumT = new Float64Array(721);
  for (let i = 0; i <= 720; i++) {
    const h = i * 0.5;
    let s = 0;
    for (let k = 0; k < 8; k++) {
      let d = Math.abs(h - HSL_CENTERS[k]);
      if (d > 180) d = 360 - d;
      if (d < 60) s += 0.5 * (1 + Math.cos((Math.PI * d) / 60));
    }
    sumT[i] = s;
  }
  return { hue, sat, lum, wt: HSL_WINDOW, sumT, active };
}

function applyHslTo(data: Uint8ClampedArray, prep: HslPrepared): void {
  const len = data.length;
  const wt = prep.wt;
  const sumT = prep.sumT;
  const active = prep.active;
  const hueA = prep.hue;
  const satA = prep.sat;
  const lumA = prep.lum;
  for (let p = 0; p + 3 < len; p += 4) {
    if (data[p + 3] === 0) continue;
    const rn = data[p] / 255;
    const gn = data[p + 1] / 255;
    const bn = data[p + 2] / 255;
    const mx = Math.max(rn, gn, bn);
    const mn = Math.min(rn, gn, bn);
    if (mx <= 0) continue;
    const dl = mx - mn;
    const s = dl / mx;
    if (s < 0.05) continue;
    let h = 0;
    if (dl !== 0) {
      if (mx === rn) h = ((gn - bn) / dl) % 6;
      else if (mx === gn) h = (bn - rn) / dl + 2;
      else h = (rn - gn) / dl + 4;
      h *= 60;
      if (h < 0) h += 360;
    }
    // Мягкие косинусные окна; сумма всех 8 окон берётся из таблицы по оттенку.
    const hx = h * 2;
    const si = Math.floor(hx);
    const sum = si >= 720 ? sumT[720] : sumT[si] + (sumT[si + 1] - sumT[si]) * (hx - si);
    if (sum <= 1e-9) continue;
    let hAdj = 0;
    let sAdj = 0;
    let lAdj = 0;
    let wSum = 0;
    for (let a = 0; a < active.length; a++) {
      const k = active[a];
      let d = h - HSL_CENTERS[k];
      if (d < 0) d = -d;
      if (d > 180) d = 360 - d;
      if (d >= 60) continue;
      const i0 = Math.floor(d);
      const wk = wt[i0] + (wt[i0 + 1] - wt[i0]) * (d - i0);
      wSum += wk;
      hAdj += wk * hueA[k];
      sAdj += wk * satA[k];
      lAdj += wk * lumA[k];
    }
    if (wSum <= 1e-9) continue;
    const invSum = 1 / sum;
    hAdj *= invSum;
    sAdj *= invSum;
    lAdj *= invSum;
    let h2 = h + 30 * hAdj;
    h2 = ((h2 % 360) + 360) % 360;
    const s2 = clamp(s * (1 + sAdj), 0, 1);
    let v2 = mx;
    if (lAdj !== 0) v2 = clamp(mx + lAdj * 0.5 * (lAdj > 0 ? 1 - mx : mx), 0, 1);
    if (h2 === h && s2 === s && v2 === mx) continue;
    // HSV → RGB без промежуточного массива
    const c = v2 * s2;
    const hh = h2 / 60;
    const x = c * (1 - Math.abs((hh % 2) - 1));
    let r2 = 0;
    let g2 = 0;
    let b2 = 0;
    if (hh < 1) {
      r2 = c;
      g2 = x;
    } else if (hh < 2) {
      r2 = x;
      g2 = c;
    } else if (hh < 3) {
      g2 = c;
      b2 = x;
    } else if (hh < 4) {
      g2 = x;
      b2 = c;
    } else if (hh < 5) {
      r2 = x;
      b2 = c;
    } else {
      r2 = c;
      b2 = x;
    }
    const m = v2 - c;
    data[p] = (r2 + m) * 255;
    data[p + 1] = (g2 + m) * 255;
    data[p + 2] = (b2 + m) * 255;
  }
}

/**
 * HSL-миксы по 8 диапазонам оттенков. Окна перекрываются и нормируются,
 * поэтому границы цветов не рвутся; серые пиксели (s < 0.05) не трогаются.
 */
export function hslMix(img: PixelImage, mix: HslMixOptions = {}): PixelImage {
  const out = copyImage(img);
  const prep = prepareHsl(mix);
  if (prep) applyHslTo(out.data, prep);
  return out;
}

// --- split toning ---

export interface SplitToneOptions {
  shadowHue?: number;
  shadowSat?: number;
  highlightHue?: number;
  highlightSat?: number;
  balance?: number;
  strength?: number;
}

interface SplitPrepared {
  p0: number;
  kS: number;
  kH: number;
  cs: [number, number, number];
  ch: [number, number, number];
}

function prepareSplit(opts: unknown): SplitPrepared | null {
  const o = isPlainObj(opts) ? opts : {};
  const shHue = optRange(o.shadowHue, 0, 0, 360);
  const shSat = optRange(o.shadowSat, 0, 0, 1);
  const hiHue = optRange(o.highlightHue, 0, 0, 360);
  const hiSat = optRange(o.highlightSat, 0, 0, 1);
  const balance = optRange(o.balance, 0, -1, 1);
  const strength = optRange(o.strength, 0, 0, 1);
  if (strength === 0 || (shSat === 0 && hiSat === 0)) return null;
  const cs = hsvToRgb(shHue, 1, 1);
  const ch = hsvToRgb(hiHue, 1, 1);
  return {
    p0: 0.5 + balance * 0.25,
    kS: strength * shSat * 0.45,
    kH: strength * hiSat * 0.45,
    cs: [cs[0] / 255, cs[1] / 255, cs[2] / 255],
    ch: [ch[0] / 255, ch[1] / 255, ch[2] / 255]
  };
}

function applySplitTo(data: Uint8ClampedArray, prep: SplitPrepared): void {
  const { p0, kS, kH, cs, ch } = prep;
  const len = data.length;
  const invP0 = 1 / p0;
  const invH = 1 / (1 - p0);
  const s0 = kS * (cs[0] - 0.5);
  const s1 = kS * (cs[1] - 0.5);
  const s2 = kS * (cs[2] - 0.5);
  const h0 = kH * (ch[0] - 0.5);
  const h1 = kH * (ch[1] - 0.5);
  const h2 = kH * (ch[2] - 0.5);
  for (let p = 0; p + 3 < len; p += 4) {
    if (data[p + 3] === 0) continue;
    const r = data[p] / 255;
    const g = data[p + 1] / 255;
    const b = data[p + 2] / 255;
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    let wS = 1 - l * invP0;
    if (wS < 0) wS = 0;
    else if (wS > 1) wS = 1;
    let wH = (l - p0) * invH;
    if (wH < 0) wH = 0;
    else if (wH > 1) wH = 1;
    if (wS === 0 && wH === 0) continue;
    data[p] = (r + s0 * wS + h0 * wH) * 255;
    data[p + 1] = (g + s1 * wS + h1 * wH) * 255;
    data[p + 2] = (b + s2 * wS + h2 * wH) * 255;
  }
}

/** Split toning: отдельные оттенок и насыщенность для теней и светов. */
export function splitTone(img: PixelImage, opts: SplitToneOptions = {}): PixelImage {
  const out = copyImage(img);
  const prep = prepareSplit(opts);
  if (prep) applySplitTo(out.data, prep);
  return out;
}

// --- gradient map ---

export interface GradientStop {
  /** Позиция 0..1. */
  pos?: number;
  color: string;
}

export interface GradientMapOptions {
  stops?: GradientStop[];
  strength?: number;
}

interface GradientPrepared {
  lutR: Uint8Array;
  lutG: Uint8Array;
  lutB: Uint8Array;
  strength: number;
}

function gradientColor(color: unknown): [number, number, number] {
  if (typeof color !== 'string') return [0, 0, 0];
  const s = color.trim();
  const valid =
    /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(s) || /^rgba?\([^)]+\)$/i.test(s);
  if (!valid) return [0, 0, 0];
  const rgb = parseHex(s);
  if (!rgb.every((v) => Number.isFinite(v))) return [0, 0, 0];
  return [clamp(rgb[0], 0, 255), clamp(rgb[1], 0, 255), clamp(rgb[2], 0, 255)];
}

function prepareGradient(opts: unknown): GradientPrepared | null {
  const o = isPlainObj(opts) ? opts : {};
  const strength = optRange(o.strength, 1, 0, 1);
  if (strength === 0) return null;
  const raw: unknown[] = Array.isArray(o.stops) ? o.stops : [];
  const stops: { pos: number; rgb: [number, number, number]; i: number }[] = [];
  for (let i = 0; i < raw.length; i++) {
    const st = raw[i];
    if (!isPlainObj(st)) continue;
    stops.push({ pos: optRange(st.pos, 0, 0, 1), rgb: gradientColor(st.color), i });
  }
  if (stops.length === 0) return null;
  stops.sort((a, b) => a.pos - b.pos || a.i - b.i);
  const uniq: typeof stops = [];
  for (const s of stops) {
    if (uniq.length > 0 && uniq[uniq.length - 1].pos === s.pos) uniq[uniq.length - 1] = s;
    else uniq.push(s);
  }
  const lutR = new Uint8Array(256);
  const lutG = new Uint8Array(256);
  const lutB = new Uint8Array(256);
  if (uniq.length === 1) {
    const c = uniq[0].rgb;
    for (let k = 0; k < 256; k++) {
      lutR[k] = Math.round(c[0]);
      lutG[k] = Math.round(c[1]);
      lutB[k] = Math.round(c[2]);
    }
  } else {
    if (uniq[0].pos > 0) uniq.unshift({ pos: 0, rgb: uniq[0].rgb, i: -1 });
    if (uniq[uniq.length - 1].pos < 1) uniq.push({ pos: 1, rgb: uniq[uniq.length - 1].rgb, i: -2 });
    let seg = 0;
    for (let k = 0; k < 256; k++) {
      const x = k / 255;
      while (seg < uniq.length - 2 && x > uniq[seg + 1].pos) seg++;
      const a = uniq[seg];
      const b = uniq[Math.min(seg + 1, uniq.length - 1)];
      const span = b.pos - a.pos;
      const t = span > 1e-9 ? clamp((x - a.pos) / span, 0, 1) : 0;
      lutR[k] = Math.round(a.rgb[0] + (b.rgb[0] - a.rgb[0]) * t);
      lutG[k] = Math.round(a.rgb[1] + (b.rgb[1] - a.rgb[1]) * t);
      lutB[k] = Math.round(a.rgb[2] + (b.rgb[2] - a.rgb[2]) * t);
    }
  }
  return { lutR, lutG, lutB, strength };
}

function applyGradientTo(data: Uint8ClampedArray, prep: GradientPrepared): void {
  const { lutR, lutG, lutB, strength } = prep;
  const len = data.length;
  for (let p = 0; p + 3 < len; p += 4) {
    if (data[p + 3] === 0) continue;
    const l = 0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2];
    let idx = Math.round(l);
    if (idx < 0) idx = 0;
    else if (idx > 255) idx = 255;
    const mr = lutR[idx];
    const mg = lutG[idx];
    const mb = lutB[idx];
    data[p] = data[p] + strength * (mr - data[p]);
    data[p + 1] = data[p + 1] + strength * (mg - data[p + 1]);
    data[p + 2] = data[p + 2] + strength * (mb - data[p + 2]);
  }
}

/** Gradient map по опорным цветам: LUT 256 по яркости, смешение силой strength. */
export function gradientMap(img: PixelImage, opts: GradientMapOptions = {}): PixelImage {
  const out = copyImage(img);
  const prep = prepareGradient(opts);
  if (prep) applyGradientTo(out.data, prep);
  return out;
}

// --- цветовой баланс по тональным зонам ---

export interface ColorBalanceOptions {
  /** [cyan-red, magenta-green, yellow-blue] ∈ -1..1. */
  shadows?: [number, number, number];
  midtones?: [number, number, number];
  highlights?: [number, number, number];
  /** Сохранять яркость после сдвига (по умолчанию да). */
  preserveLum?: boolean;
}

interface BalancePrepared {
  sh: [number, number, number];
  mid: [number, number, number];
  hi: [number, number, number];
  preserve: boolean;
}

function readVec3(v: unknown): [number, number, number] {
  if (!Array.isArray(v)) return [0, 0, 0];
  return [optRange(v[0], 0, -1, 1), optRange(v[1], 0, -1, 1), optRange(v[2], 0, -1, 1)];
}

function prepareBalance(opts: unknown): BalancePrepared | null {
  const o = isPlainObj(opts) ? opts : {};
  const sh = readVec3(o.shadows);
  const mid = readVec3(o.midtones);
  const hi = readVec3(o.highlights);
  if (
    sh[0] === 0 &&
    sh[1] === 0 &&
    sh[2] === 0 &&
    mid[0] === 0 &&
    mid[1] === 0 &&
    mid[2] === 0 &&
    hi[0] === 0 &&
    hi[1] === 0 &&
    hi[2] === 0
  ) {
    return null;
  }
  return { sh, mid, hi, preserve: o.preserveLum !== false };
}

function applyBalanceTo(data: Uint8ClampedArray, prep: BalancePrepared): void {
  const { sh, mid, hi, preserve } = prep;
  const len = data.length;
  const s0 = sh[0];
  const s1 = sh[1];
  const s2 = sh[2];
  const m0 = mid[0];
  const m1 = mid[1];
  const m2 = mid[2];
  const h0 = hi[0];
  const h1 = hi[1];
  const h2 = hi[2];
  for (let p = 0; p + 3 < len; p += 4) {
    if (data[p + 3] === 0) continue;
    const r = data[p] / 255;
    const g = data[p + 1] / 255;
    const b = data[p + 2] / 255;
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    // маски зон: wS = 1 − smoothstep(0, 0.5, L), wH = smoothstep(0.5, 1, L)
    let wS = 0;
    let wH = 0;
    if (l < 0.5) {
      const t = l * 2;
      wS = 1 - t * t * (3 - 2 * t);
    } else if (l < 1) {
      const t = (l - 0.5) * 2;
      wH = t * t * (3 - 2 * t);
    } else {
      wH = 1;
    }
    const wM = 1 - wS - wH;
    const d0 = wS * s0 + wM * m0 + wH * h0;
    const d1 = wS * s1 + wM * m1 + wH * h1;
    const d2 = wS * s2 + wM * m2 + wH * h2;
    if (d0 === 0 && d1 === 0 && d2 === 0) continue;
    let r2 = r + d0 * 0.25;
    let g2 = g + d1 * 0.25;
    let b2 = b + d2 * 0.25;
    if (r2 < 0) r2 = 0;
    else if (r2 > 1) r2 = 1;
    if (g2 < 0) g2 = 0;
    else if (g2 > 1) g2 = 1;
    if (b2 < 0) b2 = 0;
    else if (b2 > 1) b2 = 1;
    if (preserve) {
      const after = 0.2126 * r2 + 0.7152 * g2 + 0.0722 * b2;
      if (after > 1e-6) {
        const f = l / after;
        r2 *= f;
        g2 *= f;
        b2 *= f;
        if (r2 > 1) r2 = 1;
        if (g2 > 1) g2 = 1;
        if (b2 > 1) b2 = 1;
      }
    }
    data[p] = r2 * 255;
    data[p + 1] = g2 * 255;
    data[p + 2] = b2 * 255;
  }
}

/** Цветовой баланс по зонам (тени/полутона/света) с сохранением яркости. */
export function colorBalance(img: PixelImage, opts: ColorBalanceOptions = {}): PixelImage {
  const out = copyImage(img);
  const prep = prepareBalance(opts);
  if (prep) applyBalanceTo(out.data, prep);
  return out;
}

// --- общий проход и пресеты ---

export type ColorPresetId = 'natural' | 'portrait' | 'landscape' | 'cinematic' | 'film';

export interface ColorOptions {
  preset?: ColorPresetId | 'none';
  temp?: number;
  tint?: number;
  autoWb?: boolean;
  vibrance?: number;
  saturation?: number;
  hsl?: HslMixOptions;
  balance?: ColorBalanceOptions;
  split?: SplitToneOptions;
  gradient?: GradientMapOptions;
}

export const COLOR_PRESETS: Array<{ id: ColorPresetId; label: string; hint: string; values: ColorOptions }> = [
  {
    id: 'natural',
    label: 'Естественный',
    hint: 'баланс белого по нейтралям и лёгкая живость цвета',
    values: { autoWb: true, vibrance: 0.2 }
  },
  {
    id: 'portrait',
    label: 'Портрет',
    hint: 'тёплый оттенок и мягкая кожа без зеленцы',
    values: {
      temp: 0.12,
      tint: 0.03,
      vibrance: 0.15,
      hsl: { skin: { luminance: 0.12, saturation: -0.05 } }
    }
  },
  {
    id: 'landscape',
    label: 'Пейзаж',
    hint: 'чуть холоднее, зелень глубже, небо насыщеннее и темнее',
    values: {
      temp: -0.05,
      vibrance: 0.3,
      hsl: {
        greens: { hue: -0.15, saturation: 0.15 },
        sky: { saturation: 0.2, luminance: -0.1 }
      }
    }
  },
  {
    id: 'cinematic',
    label: 'Кино',
    hint: 'холодные тени, тёплые света и баланс по тональным зонам',
    values: {
      vibrance: 0.1,
      split: { shadowHue: 210, shadowSat: 0.25, highlightHue: 35, highlightSat: 0.3, strength: 0.8 },
      balance: { shadows: [-0.1, 0, 0.1], highlights: [0.1, 0, -0.1] }
    }
  },
  {
    id: 'film',
    label: 'Плёнка',
    hint: 'тёплый сдвиг, градиентная карта и мягкое тонирование',
    values: {
      temp: 0.1,
      vibrance: 0.12,
      gradient: {
        stops: [
          { pos: 0, color: '#141218' },
          { pos: 0.5, color: '#8a7a66' },
          { pos: 1, color: '#f4e8d2' }
        ],
        strength: 0.18
      },
      split: { shadowHue: 200, shadowSat: 0.15, highlightHue: 40, highlightSat: 0.2, strength: 0.5 }
    }
  }
];

const HSL_KEYS = [
  'red',
  'orange',
  'yellow',
  'green',
  'aqua',
  'blue',
  'purple',
  'magenta',
  'skin',
  'greens',
  'sky'
];

/** Слияние вложенных опций по ключам: объекты (HSL) мержатся, массивы заменяются. */
function mergeByKey<T>(base: unknown, over: unknown, keys: string[]): T | undefined {
  const out: Record<string, unknown> = {};
  let any = false;
  if (isPlainObj(base)) {
    for (const k of keys) {
      if (base[k] !== undefined) {
        out[k] = base[k];
        any = true;
      }
    }
  }
  if (isPlainObj(over)) {
    for (const k of keys) {
      const v = over[k];
      if (v === undefined) continue;
      const b = out[k];
      if (isPlainObj(v) && isPlainObj(b)) out[k] = { ...b, ...v };
      else out[k] = v;
      any = true;
    }
  }
  return any ? (out as T) : undefined;
}

function isNumOpt(v: unknown): v is number {
  return typeof v === 'number' && !Number.isNaN(v);
}

/**
 * Полный цветовой проход: пресет → баланс белого → vibrance → HSL →
 * цветовой баланс → split toning → gradient map. Все нули — копия входа.
 */
export function colorGrade(img: PixelImage, opts: ColorOptions = {}): PixelImage {
  const o: ColorOptions = isPlainObj(opts) ? (opts as ColorOptions) : {};
  const presetRaw = typeof o.preset === 'string' ? o.preset : 'none';
  const found = COLOR_PRESETS.find((p) => p.id === presetRaw);
  const base: ColorOptions = found ? { ...found.values } : {};
  const pick = (k: 'temp' | 'tint' | 'vibrance' | 'saturation'): number => {
    const v = o[k];
    if (isNumOpt(v)) return v;
    const b = base[k];
    return typeof b === 'number' ? b : 0;
  };
  let temp = optRange(pick('temp'), 0, -1, 1);
  let tint = optRange(pick('tint'), 0, -1, 1);
  const autoWb = typeof o.autoWb === 'boolean' ? o.autoWb : base.autoWb === true;
  if (autoWb) {
    const aw = autoWhiteBalance(img);
    if (!isNumOpt(o.temp)) temp = optRange(aw.temp, 0, -1, 1);
    if (!isNumOpt(o.tint)) tint = optRange(aw.tint, 0, -1, 1);
  }
  const vibrance = optRange(pick('vibrance'), 0, -1, 1);
  const saturation = optRange(pick('saturation'), 0, -1, 1);
  const hsl = mergeByKey<HslMixOptions>(base.hsl, o.hsl, HSL_KEYS);
  const balance = mergeByKey<ColorBalanceOptions>(base.balance, o.balance, [
    'shadows',
    'midtones',
    'highlights',
    'preserveLum'
  ]);
  const split = mergeByKey<SplitToneOptions>(base.split, o.split, [
    'shadowHue',
    'shadowSat',
    'highlightHue',
    'highlightSat',
    'balance',
    'strength'
  ]);
  const gradient = mergeByKey<GradientMapOptions>(base.gradient, o.gradient, ['stops', 'strength']);
  const out = copyImage(img);
  const data = out.data;
  const wbPrep = prepareWhiteBalance({ temp, tint });
  if (wbPrep) applyChannelLutsTo(data, wbPrep.lutR, wbPrep.lutG, wbPrep.lutB);
  if (vibrance !== 0 || saturation !== 0) applyVibranceTo(data, vibrance, saturation);
  const hslPrep = prepareHsl(hsl);
  if (hslPrep) applyHslTo(data, hslPrep);
  const balPrep = prepareBalance(balance);
  if (balPrep) applyBalanceTo(data, balPrep);
  const splitPrep = prepareSplit(split);
  if (splitPrep) applySplitTo(data, splitPrep);
  const gradPrep = prepareGradient(gradient);
  if (gradPrep) applyGradientTo(data, gradPrep);
  return out;
}

