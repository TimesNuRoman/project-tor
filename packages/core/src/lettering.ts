/**
 * Кастомизация шрифта: окрашивание части надписи, заливка букв фото и
 * праздничный декор вокруг надписи (снежинки, звёзды, искры, сердечки,
 * конфетти, гирлянда). Чистые детерминированные функции: вход не мутируется,
 * id через newId, без Math.random/Date.now (раскладка декора — сид от id узла).
 */
import type { ContainerNode, Document, SceneNode, TextNode } from './types';
import { addNode, findNode, newId, parentOf, removeNode, updateNode } from './ops';
import { isContainer, nodeBounds } from './geometry';
import { textLineWidth } from './layout-text';
import { BACKDROP_PHOTOS } from './backdrops';
import { exportSvg } from './export/svg';

/** Текст-пример, когда надписи ещё нет. */
export const LETTERING_SAMPLE_TEXT = 'С праздником!';
/** Имя нового текстового узла и префикс служебных имён декора. */
export const LETTERING_NODE_PREFIX = 'Надпись · ';
export const LETTERING_DECOR_PREFIX = 'Декор · ';

export type LetteringPaint = 'color' | 'part' | 'photo';
export type LetteringPartRule = 'last' | 'first' | 'half' | 'custom';
export type LetteringDecorId = 'none' | 'snow' | 'stars' | 'spark' | 'hearts' | 'confetti' | 'lights';

export interface LetteringOption<T extends string = string> {
  id: T;
  label: string;
  hint: string;
}

export interface LetteringDecorOption extends LetteringOption<LetteringDecorId> {
  /** Цвет декора по умолчанию. */
  color: string;
}

export const LETTERING_PAINTS: LetteringOption<LetteringPaint>[] = [
  { id: 'color', label: 'Цвет', hint: 'Вся надпись одним цветом' },
  { id: 'part', label: 'Часть цветом', hint: 'Выделить слово или половину другим цветом' },
  { id: 'photo', label: 'Фото в буквах', hint: 'Буквы окрашиваются фотографией' }
];

export const LETTERING_PARTS: LetteringOption<LetteringPartRule>[] = [
  { id: 'last', label: 'Последнее слово', hint: 'Последнее слово надписи — другим цветом' },
  { id: 'first', label: 'Первое слово', hint: 'Первое слово надписи — другим цветом' },
  { id: 'half', label: 'Половина', hint: 'Вторая половина надписи — другим цветом' },
  { id: 'custom', label: 'Своё слово', hint: 'Слово или буквы из поля «Что выделить»' }
];

export const LETTERING_DECORS: LetteringDecorOption[] = [
  { id: 'none', label: 'Без декора', hint: 'Только цвет или фото', color: '' },
  { id: 'snow', label: 'Снежинки', hint: 'Зимние снежинки вокруг надписи', color: '#BFE3FF' },
  { id: 'stars', label: 'Звёзды', hint: 'Золотые звёзды вокруг букв', color: '#FFD24A' },
  { id: 'spark', label: 'Искры', hint: 'Лёгкие искорки-блики вокруг надписи', color: '#FFE28A' },
  { id: 'hearts', label: 'Сердечки', hint: 'Сердечки для признаний и праздников', color: '#FF4D6D' },
  { id: 'confetti', label: 'Конфетти', hint: 'Разноцветные кусочки конфетти', color: '#FF6FB5' },
  { id: 'lights', label: 'Гирлянда', hint: 'Лампочки на проводе над надписью', color: '#FFD24A' }
];

/** Фотокаталог — тот же, что у подложек. */
export const LETTERING_PHOTOS = BACKDROP_PHOTOS;

/** Палитра конфетти и лампочек. */
export const LETTERING_PALETTE = ['#FF5A5F', '#FFD24A', '#4CC9F0', '#8AC926', '#B388FF', '#FF8A3D'];

/**
 * Поправка к оценке ширины текста (textLineWidth) по семейству шрифта:
 * Unbounded шире оценки в ~1.45 раза, Press Start 2P — в ~2.08, Oswald уже.
 * Замерено в браузере по загруженным woff2 приложения.
 */
export function letteringFontFactor(family?: unknown, weight = 800): number {
  const f = typeof family === 'string' ? family.toLowerCase() : '';
  if (f.includes('unbounded')) return 1.45;
  if (f.includes('press start')) return 2.08;
  if (f.includes('russo')) return 1.22;
  if (f.includes('oswald')) return 0.9;
  if (f.includes('lobster')) return 0.99;
  if (f.includes('pacifico')) return 1.04;
  if (f.includes('playfair')) return 1.05;
  if (f.includes('yeseva')) return 1.22;
  if (f.includes('golos')) return weight >= 600 ? 1.07 : 1.17;
  if (f.includes('manrope')) return 1.1;
  return weight >= 600 ? 1.24 : 1.18;
}

/** Настройки кастомизации надписи (плагин, студия, шаг генератора). */
export interface LetteringSettings {
  paint: LetteringPaint;
  /** Основной цвет букв; пусто — цвет узла или контраст к фону. */
  color: string;
  /** Цвет выделенной части (для paint = part). */
  partColor: string;
  part: LetteringPartRule;
  partText: string;
  /** Фото для заливки букв: 'auto' | id каталога | 'node:<id>' | прямой src. */
  photo: string;
  decor: LetteringDecorId;
  /** Цвет декора; пусто — цвет из каталога декора. */
  decorColor: string;
  /** Масштаб декора 0.5..2. */
  decorScale: number;
  /** Сид раскладки декора 1..24. */
  seed: number;
  /** Текст, если создаём новую надпись. */
  text: string;
}

const DEFAULTS: LetteringSettings = {
  paint: 'part',
  color: '',
  partColor: '#FFB020',
  part: 'last',
  partText: '',
  photo: 'auto',
  decor: 'stars',
  decorColor: '',
  decorScale: 1,
  seed: 1,
  text: ''
};

// ---------- помощники ----------

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function toRecord(v: unknown): Record<string, unknown> {
  return isRecord(v) ? v : {};
}

function r2(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.round(v * 100) / 100;
}

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.min(hi, Math.max(lo, v));
}

function numOf(v: unknown, fallback: number): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim()) {
    const n = Number.parseFloat(v);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

/** Распознанный CSS-цвет (hex 3/4/6/8 или rgb()/rgba()) или ''. */
function colorOf(v: unknown): string {
  if (typeof v !== 'string') return '';
  const s = v.trim();
  if (!s) return '';
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(s)) return s;
  if (/^rgba?\(\s*[^)]+\)$/.test(s)) return s;
  return '';
}

function parseHex(color: string): [number, number, number] {
  let h = color.trim().replace(/^#/, '');
  if (h.length === 3 || h.length === 4) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const r = parseInt(h.slice(0, 2), 16) || 0;
  const g = parseInt(h.slice(2, 4), 16) || 0;
  const b = parseInt(h.slice(4, 6), 16) || 0;
  return [r, g, b];
}

function luminanceOf(color: string | null | undefined): number | null {
  if (!color) return null;
  const s = color.trim();
  const rgb = s.match(/^rgba?\(([^)]+)\)$/);
  if (rgb) {
    const parts = rgb[1].split(',').map((x) => Number.parseFloat(x));
    if (parts.length >= 4 && Number.isFinite(parts[3]) && parts[3] < 0.15) return null;
    const [r, g, b] = parts;
    if (![r, g, b].every((x) => Number.isFinite(x))) return null;
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  }
  const hex = s.match(/^#[0-9a-fA-F]{3,8}$/);
  if (!hex) return null;
  const [r, g, b] = parseHex(s);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

function contrastOn(bg: string): string {
  const l = luminanceOf(bg);
  return l !== null && l < 0.45 ? '#FFFFFF' : '#14161A';
}

function shortcut(s: string): string {
  const t = s.trim().replace(/\s+/g, ' ');
  return t.length > 14 ? t.slice(0, 14) + '…' : t;
}

function normText(text: unknown): string {
  return typeof text === 'string' ? text.replace(/\r\n?/g, '\n') : '';
}

function allNodes(doc: Document): SceneNode[] {
  const out: SceneNode[] = [];
  const walk = (nodes: SceneNode[]) => {
    for (const n of nodes) {
      out.push(n);
      const kids = (n as { children?: SceneNode[] }).children;
      if (Array.isArray(kids)) walk(kids);
    }
  };
  walk(Array.isArray(doc.nodes) ? doc.nodes : []);
  return out;
}

function textsIn(nodes: SceneNode[]): TextNode[] {
  const out: TextNode[] = [];
  for (const n of nodes) {
    if (n.type === 'text') out.push(n as TextNode);
    else if (isContainer(n)) out.push(...textsIn((n as ContainerNode).children));
  }
  return out;
}

/** Все текстовые узлы доски по порядку. */
export function letteringTextNodes(doc: Document): TextNode[] {
  return textsIn(Array.isArray(doc.nodes) ? doc.nodes : []);
}

/** Цвет фона под узлом: ближайший закрашенный родитель или фон холста. */
function surfaceColor(doc: Document | undefined, node?: SceneNode): string {
  let cur: SceneNode | undefined = node;
  let guard = 0;
  while (doc && cur && guard++ < 12) {
    const pid = parentOf(doc, cur.id);
    if (!pid) break;
    const p = findNode(doc, pid);
    if (!p) break;
    const l = luminanceOf((p as { fill?: string | null }).fill);
    if (l !== null) return String((p as { fill?: string }).fill);
    cur = p;
  }
  const bg = doc && typeof doc.background === 'string' ? doc.background.trim() : '';
  return luminanceOf(bg) !== null ? bg : '#FFFFFF';
}

/** Сплошной цвет заливки узла; градиент/фото → null. */
export function letteringSolidFill(node: SceneNode): string | null {
  const f = typeof (node as { fill?: unknown }).fill === 'string' ? String((node as { fill?: string }).fill).trim() : '';
  if (!f) return null;
  if (/^(linear-gradient|radial-gradient|url)\s*\(/i.test(f)) return null;
  return colorOf(f) || null;
}

// ---------- каталоги ----------

export function letteringPaint(id: unknown): LetteringOption<LetteringPaint> {
  const s = typeof id === 'string' ? id.trim() : '';
  return LETTERING_PAINTS.find((x) => x.id === s) ?? LETTERING_PAINTS[1];
}

export function letteringPart(id: unknown): LetteringOption<LetteringPartRule> {
  const s = typeof id === 'string' ? id.trim() : '';
  return LETTERING_PARTS.find((x) => x.id === s) ?? LETTERING_PARTS[0];
}

export function letteringDecor(id: unknown): LetteringDecorOption {
  const s = typeof id === 'string' ? id.trim() : '';
  return LETTERING_DECORS.find((x) => x.id === s) ?? LETTERING_DECORS[1];
}

/** Фото из настроек: 'auto' | id каталога | 'node:<id>' | прямой адрес. */
function photoValue(v: unknown, doc?: Document): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (!s) return null;
  if (s === 'auto') return 'auto';
  if (/^(\/photos\/|\/|data:image\/|https?:\/\/)/i.test(s)) return s.length <= 12000 ? s : null;
  if (s.startsWith('node:')) {
    const id = s.slice(5);
    const n = doc ? findNode(doc, id) : null;
    const im = n as { type?: string; src?: unknown } | null;
    if (im && im.type === 'image' && typeof im.src === 'string' && im.src.trim()) return 'node:' + id;
    return null;
  }
  const low = s.toLowerCase();
  const found = BACKDROP_PHOTOS.find((p) => p.id === low || p.src.toLowerCase() === low);
  return found ? found.id : null;
}

/** Фото для заливки букв: каталог, картинка с доски (node:<id>) или прямой адрес. */
export function resolveLetteringPhoto(photo: unknown, doc?: Document): { id: string; src: string } {
  const raw = typeof photo === 'string' ? photo.trim() : '';
  if (/^(\/photos\/|\/|data:image\/|https?:\/\/)/i.test(raw)) return { id: raw, src: raw };
  if (raw.startsWith('node:')) {
    const id = raw.slice(5);
    const n = doc ? findNode(doc, id) : null;
    const im = n as { type?: string; src?: unknown } | null;
    if (im && im.type === 'image' && typeof im.src === 'string' && im.src.trim()) {
      return { id: raw, src: im.src.trim() };
    }
  }
  const low = raw.toLowerCase();
  const found = BACKDROP_PHOTOS.find((p) => p.id === low);
  const pick = found ?? BACKDROP_PHOTOS.find((p) => p.id === 'landscape') ?? BACKDROP_PHOTOS[0];
  return { id: pick.id, src: pick.src };
}

export function letteringDefaults(_doc?: Document): LetteringSettings {
  return { ...DEFAULTS };
}

/** Приводит настройки из любого источника к безопасному виду. */
export function normalizeLettering(raw: unknown, doc?: Document): LetteringSettings {
  const d = letteringDefaults(doc);
  const r = toRecord(raw);
  const paintRaw = typeof r.paint === 'string' ? r.paint.trim() : '';
  const partRaw = typeof r.part === 'string' ? r.part.trim() : '';
  const decorRaw = typeof r.decor === 'string' ? r.decor.trim() : '';
  return {
    paint: LETTERING_PAINTS.some((x) => x.id === paintRaw) ? (paintRaw as LetteringPaint) : d.paint,
    color: colorOf(r.color),
    partColor: colorOf(r.partColor) || d.partColor,
    part: LETTERING_PARTS.some((x) => x.id === partRaw) ? (partRaw as LetteringPartRule) : d.part,
    partText: typeof r.partText === 'string' ? r.partText.trim().slice(0, 60) : '',
    photo: photoValue(r.photo, doc) ?? d.photo,
    decor: LETTERING_DECORS.some((x) => x.id === decorRaw) ? (decorRaw as LetteringDecorId) : d.decor,
    decorColor: colorOf(r.decorColor),
    decorScale: Math.round(clamp(numOf(r.decorScale, d.decorScale), 0.5, 2.5) * 100) / 100,
    seed: Math.round(clamp(numOf(r.seed, d.seed), 1, 24)),
    text: typeof r.text === 'string' ? r.text.trim().replace(/\s+/g, ' ').slice(0, 120) : ''
  };
}

// ---------- окрашивание части ----------

export interface LetteringRange {
  from: number;
  to: number;
  word: string;
}

/** Диапазон символов для окрашивания: слово или часть надписи. */
export function letteringPartRange(text: unknown, part: unknown, partText?: unknown): LetteringRange {
  const src = normText(text);
  if (!src.trim()) return { from: 0, to: 0, word: '' };
  const rule = part === 'first' || part === 'half' || part === 'custom' || part === 'last' ? part : 'last';
  const custom = typeof partText === 'string' ? partText.trim() : '';
  if (rule === 'custom' && custom) {
    const at = src.toLowerCase().indexOf(custom.toLowerCase());
    if (at >= 0) return { from: at, to: at + custom.length, word: src.slice(at, at + custom.length) };
  }
  const words: { from: number; to: number }[] = [];
  const re = /[^\s]+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) words.push({ from: m.index, to: m.index + m[0].length });
  if (!words.length) return { from: 0, to: 0, word: '' };
  const pick = (w: { from: number; to: number }): LetteringRange => ({ from: w.from, to: w.to, word: src.slice(w.from, w.to) });
  if (rule === 'first') return pick(words[0]);
  if (rule === 'last') return pick(words[words.length - 1]);
  // half: вторая половина надписи, от ближайшего слова
  const start = words[0].from;
  const end = words[words.length - 1].to;
  const mid = Math.floor((start + end) / 2);
  const hit = words.find((w) => w.from >= mid) ?? words[words.length - 1];
  if (hit.from >= end) return pick(words[words.length - 1]);
  return { from: hit.from, to: end, word: src.slice(hit.from, end) };
}

/** Доли 0..1 от ширины надписи для начала и конца выделенной части. */
function partFractions(src: string, range: LetteringRange, fontSize: number, weight: number, family?: string): { a: number; b: number } {
  const lines = src.split('\n');
  let lineStart = 0;
  let idx = 0;
  const fac = letteringFontFactor(family, weight);
  const maxW = Math.max(1, ...lines.map((ln) => textLineWidth(ln, fontSize, weight) * fac));
  const line = lines.find((ln) => {
    const s = idx;
    const e = idx + ln.length;
    idx = e + 1;
    if (range.from >= s && range.from <= e) {
      lineStart = s;
      return true;
    }
    return false;
  });
  if (line === undefined) return { a: 0, b: 1 };
  const colA = clamp(range.from - lineStart, 0, line.length);
  const colB = clamp(Math.min(range.to, lineStart + line.length) - lineStart, 0, line.length);
  const before = textLineWidth(line.slice(0, colA), fontSize, weight) * fac;
  const inside = textLineWidth(line.slice(colA, Math.max(colA, colB)), fontSize, weight) * fac;
  return { a: clamp(before / maxW, 0, 1), b: clamp((before + inside) / maxW, 0, 1) };
}

/** CSS-градиент с жёсткими стопами: часть текста — другим цветом. */
export function letteringGradient(main: string, part: string, a: number, b: number): string {
  const pa = Math.round(clamp(a, 0, 1) * 1000) / 10;
  const pb = Math.round(clamp(b, 0, 1) * 1000) / 10;
  if (pa <= 0 && pb >= 100) return part;
  const stops: string[] = [];
  const add = (c: string, p: number) => stops.push(c + ' ' + p + '%');
  if (pa > 0) {
    add(main, 0);
    add(main, pa);
  }
  add(part, pa);
  add(part, pb);
  if (pb < 100) {
    add(main, pb);
    add(main, 100);
  }
  return 'linear-gradient(90deg, ' + stops.join(', ') + ')';
}

export interface LetteringFill {
  mode: LetteringPaint;
  /** Значение fill для узла (цвет или CSS-градиент). */
  fill: string;
  /** Адрес фото для заливки букв (только paint = photo). */
  fillImage?: string;
  /** Какое слово/часть выделены (для лога). */
  partWord?: string;
}

/** Что записать в fill / fillImage текстового узла по настройкам. */
export function letteringFill(node: SceneNode, settings?: Partial<LetteringSettings>, doc?: Document): LetteringFill {
  const st = normalizeLettering(settings, doc);
  const tx = node as TextNode;
  const main = st.color || letteringSolidFill(node) || contrastOn(surfaceColor(doc, node));
  if (st.paint === 'photo') {
    const ph = resolveLetteringPhoto(st.photo, doc);
    return { mode: 'photo', fill: main, fillImage: ph.src };
  }
  if (st.paint === 'part') {
    const src = normText(tx.text);
    const range = letteringPartRange(src, st.part, st.partText);
    if (range.to > range.from) {
      const frac = partFractions(src, range, numOf(tx.fontSize, 16), numOf(tx.fontWeight, 400), tx.fontFamily);
      const g = letteringGradient(main, st.partColor, frac.a, frac.b);
      return { mode: 'part', fill: g, partWord: range.word };
    }
    return { mode: 'part', fill: main };
  }
  return { mode: 'color', fill: main };
}

// ---------- геометрия текста и формы декора ----------

/** Приблизительная коробка глифов надписи: x, y, ширина строки и высота блока. */
function glyphBoxOf(node: SceneNode): { x: number; y: number; w: number; h: number } {
  const tx = node as TextNode;
  const fs = clamp(numOf(tx.fontSize, 16), 1, 4000);
  const weight = numOf(tx.fontWeight, 500);
  const lh = clamp(numOf((tx as { lineHeight?: number }).lineHeight, 1.2) || 1.2, 0.6, 4);
  const upper = (tx as unknown as { uppercase?: boolean }).uppercase === true;
  const raw = upper ? normText(tx.text).toUpperCase() : normText(tx.text);
  const ls = numOf((tx as { letterSpacing?: number }).letterSpacing, 0) || 0;
  const lines = raw.split('\n');
  const fac = letteringFontFactor(tx.fontFamily, weight);
  const lineW = (s: string) => (textLineWidth(s, fs, weight) + Math.max(0, s.length - 1) * Math.max(0, ls)) * fac;
  const est = Math.max(1, ...lines.map(lineW));
  const given = numOf(node.w, 0);
  const boxW = given > 0 ? Math.max(given, est) : est;
  const tw = Math.min(est, boxW);
  const align = tx.align === 'center' ? 'center' : tx.align === 'right' ? 'right' : 'left';
  const x = align === 'center' ? node.x + boxW / 2 - tw / 2 : align === 'right' ? node.x + boxW - tw : node.x;
  return { x, y: node.y, w: Math.max(1, tw), h: Math.max(1, lines.length * fs * lh) };
}

function hashStr(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** Детерминированный ГПСЧ (mulberry32) — раскладка декора без Math.random. */
function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Точка на периметре прямоугольника, раздутого на m, по параметру t∈[0,1). */
function perimeterPoint(t: number, x: number, y: number, w: number, h: number, m: number): { x: number; y: number } {
  const x0 = x - m;
  const y0 = y - m;
  const W = w + 2 * m;
  const H = h + 2 * m;
  const per = 2 * (W + H);
  let d = (((t % 1) + 1) % 1) * per;
  if (d < W) return { x: x0 + d, y: y0 };
  d -= W;
  if (d < H) return { x: x0 + W, y: y0 + d };
  d -= H;
  if (d < W) return { x: x0 + W - d, y: y0 + H };
  d -= W;
  return { x: x0, y: y0 + H - d };
}

function baseNode(
  type: string,
  name: string,
  x: number,
  y: number,
  w: number,
  h: number,
  extra: Record<string, unknown>
): SceneNode {
  return {
    id: newId('lt'),
    type,
    name,
    x,
    y,
    w,
    h,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    fill: null,
    stroke: null,
    strokeWidth: 1,
    radius: 0,
    ...extra
  } as unknown as SceneNode;
}

function starD(cx: number, cy: number, r: number, points: number, inner: number): string {
  const pts: string[] = [];
  const n = points * 2;
  for (let i = 0; i < n; i++) {
    const ang = -Math.PI / 2 + (i * Math.PI) / points;
    const rr = i % 2 === 0 ? r : r * inner;
    pts.push(r2(cx + Math.cos(ang) * rr) + ' ' + r2(cy + Math.sin(ang) * rr));
  }
  return 'M ' + pts.join(' L ') + ' Z';
}

function snowD(cx: number, cy: number, r: number): string {
  const seg: string[] = [];
  for (let k = 0; k < 3; k++) {
    const ang = (k * Math.PI) / 3;
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    seg.push('M ' + r2(cx - dx * r) + ' ' + r2(cy - dy * r) + ' L ' + r2(cx + dx * r) + ' ' + r2(cy + dy * r));
    for (const t of [0.55, 0.84]) {
      for (const s of [-1, 1]) {
        const bx = cx + dx * r * t;
        const by = cy + dy * r * t;
        const ba = ang + (s * Math.PI) / 3;
        const bl = r * 0.3;
        seg.push('M ' + r2(bx) + ' ' + r2(by) + ' L ' + r2(bx + Math.cos(ba) * bl) + ' ' + r2(by + Math.sin(ba) * bl));
      }
    }
  }
  return seg.join(' ');
}

function heartD(cx: number, cy: number, r: number): string {
  return (
    'M ' + r2(cx) + ' ' + r2(cy + r * 0.95) +
    ' C ' + r2(cx - r * 1.6) + ' ' + r2(cy - r * 0.05) + ' ' + r2(cx - r * 1.05) + ' ' + r2(cy - r * 1.1) + ' ' + r2(cx) + ' ' + r2(cy - r * 0.42) +
    ' C ' + r2(cx + r * 1.05) + ' ' + r2(cy - r * 1.1) + ' ' + r2(cx + r * 1.6) + ' ' + r2(cy - r * 0.05) + ' ' + r2(cx) + ' ' + r2(cy + r * 0.95) + ' Z'
  );
}

/** Строит праздничный декор вокруг надписи: узлы с абсолютными координатами. */
export function letteringDecorNodes(node: SceneNode, settings?: Partial<LetteringSettings>): SceneNode[] {
  const st = normalizeLettering(settings);
  const def = letteringDecor(st.decor);
  if (def.id === 'none') return [];
  const tx = node as TextNode;
  const fs = clamp(numOf(tx.fontSize, 16), 4, 2000);
  const color = st.decorColor || def.color || '#FFD24A';
  const box = glyphBoxOf(node);
  const out: SceneNode[] = [];
  const genOf = { kind: 'lettering', of: [node.id], decor: def.id };
  const name = LETTERING_DECOR_PREFIX + def.label;

  if (def.id === 'lights') {
    // Гирлянда: провод дугой над надписью и лампочки на нём.
    const sc = st.decorScale;
    const x0 = box.x + box.w * 0.04;
    const x1 = box.x + box.w * 0.96;
    const y0 = box.y + fs * 0.05;
    const sag = Math.max(6, fs * 0.42 * sc);
    const nx = (x0 + x1) / 2;
    const ny = y0 + 2 * sag;
    const wire = 'M ' + r2(x0) + ' ' + r2(y0) + ' Q ' + r2(nx) + ' ' + r2(ny) + ' ' + r2(x1) + ' ' + r2(y0);
    const wX = Math.min(x0, x1);
    const wY = y0;
    const wW = Math.abs(x1 - x0);
    const wH = sag + 2;
    out.push(
      baseNode('path', name, wX, wY, Math.max(1, wW), Math.max(1, wH), {
        d: wire,
        pathLocal: false,
        fill: null,
        stroke: color,
        strokeWidth: Math.max(1.5, fs * 0.03 * sc),
        gen: genOf
      })
    );
    const n = Math.round(clamp(Math.abs(x1 - x0) / (fs * 0.95), 3, 12));
    const bulbR = Math.max(3, fs * 0.115 * sc);
    const colors = [color, '#FF5A5F', '#4CC9F0', '#8AC926'];
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const px = x0 + (x1 - x0) * t;
      const py = y0 + 4 * sag * t * (1 - t);
      const cy = py + bulbR * 0.95;
      out.push(
        baseNode('ellipse', name, px - bulbR, cy - bulbR * 1.25, bulbR * 2, bulbR * 2.5, {
          fill: colors[k % colors.length],
          stroke: null,
          strokeWidth: 1,
          gen: genOf
        })
      );
    }
    return out;
  }

  const rnd = mulberry(hashStr(node.id + '|' + st.seed + '|' + def.id));
  const unit = clamp(fs * 0.3 * st.decorScale, 6, 260);

  if (def.id === 'confetti') {
    const count = 16;
    for (let i = 0; i < count; i++) {
      const t = (i + 0.1 + rnd() * 0.8) / count;
      const m = unit * (0.75 + rnd() * 0.9);
      const p = perimeterPoint(t, box.x, box.y, box.w, box.h, m);
      const size = unit * (0.22 + rnd() * 0.24);
      const px = p.x + (rnd() - 0.5) * unit * 0.7;
      const py = p.y + (rnd() - 0.5) * unit * 0.7;
      const col = st.decorColor ? (i % 3 === 0 ? color : LETTERING_PALETTE[i % LETTERING_PALETTE.length]) : LETTERING_PALETTE[i % LETTERING_PALETTE.length];
      const rot = Math.round((rnd() * 140 - 70) * 10) / 10;
      if (rnd() < 0.35) {
        out.push(
          baseNode('ellipse', name, px - size / 2, py - size / 2, size, size, {
            fill: col,
            rotation: rot,
            gen: genOf
          })
        );
      } else {
        out.push(
          baseNode('rect', name, px - size * 0.7, py - size * 0.32, size * 1.4, size * 0.64, {
            fill: col,
            radius: Math.round(size * 0.2),
            rotation: rot,
            gen: genOf
          })
        );
      }
    }
    return out;
  }

  const count = def.id === 'spark' ? 9 : 6;
  for (let i = 0; i < count; i++) {
    const t = (i + 0.15 + rnd() * 0.7) / count;
    const m = unit * (0.8 + rnd() * 0.85);
    const p = perimeterPoint(t, box.x, box.y, box.w, box.h, m);
    const px = p.x + (rnd() - 0.5) * unit * 0.6;
    const py = p.y + (rnd() - 0.5) * unit * 0.6;
    if (def.id === 'snow') {
      const r = unit * (0.46 + rnd() * 0.5);
      out.push(
        baseNode('path', name, px - r, py - r, r * 2, r * 2, {
          d: snowD(px, py, r),
          pathLocal: false,
          fill: null,
          stroke: color,
          strokeWidth: Math.max(1.2, r * 0.16),
          rotation: Math.round(rnd() * 60 - 30),
          gen: genOf
        })
      );
    } else if (def.id === 'stars') {
      const r = unit * (0.44 + rnd() * 0.56);
      out.push(
        baseNode('path', name, px - r, py - r, r * 2, r * 2, {
          d: starD(px, py, r, 5, 0.45),
          pathLocal: false,
          fill: color,
          rotation: Math.round(rnd() * 50 - 25),
          gen: genOf
        })
      );
    } else if (def.id === 'spark') {
      const r = unit * (0.3 + rnd() * 0.55);
      out.push(
        baseNode('path', name, px - r, py - r, r * 2, r * 2, {
          d: starD(px, py, r, 4, 0.22),
          pathLocal: false,
          fill: color,
          gen: genOf
        })
      );
    } else if (def.id === 'hearts') {
      const r = unit * (0.42 + rnd() * 0.44);
      out.push(
        baseNode('path', name, px - r * 1.5, py - r * 1.15, r * 3, r * 2.15, {
          d: heartD(px, py, r),
          pathLocal: false,
          fill: color,
          rotation: Math.round(rnd() * 40 - 20),
          gen: genOf
        })
      );
    }
  }
  return out;
}

// ---------- применение ----------

function removeDecorOf(doc: Document, textId: string): Document {
  let next = doc;
  const ids = allNodes(next)
    .filter((n) => {
      const g = n.gen as { kind?: string; of?: unknown } | undefined;
      return !!g && g.kind === 'lettering' && Array.isArray(g.of) && (g.of as unknown[]).includes(textId);
    })
    .map((n) => n.id);
  for (const id of ids) next = removeNode(next, id);
  return next;
}

export interface LetteringOpts {
  ids?: string[];
  targetId?: string;
  text?: string;
  create?: boolean;
}

function placeNewText(doc: Document, w: number, h: number): { x: number; y: number } {
  const size = doc.size && Number.isFinite(doc.size.w) && Number.isFinite(doc.size.h) ? doc.size : { w: 1200, h: 800 };
  const list: SceneNode[] = Array.isArray(doc.nodes) ? doc.nodes : [];
  let minX = Infinity;
  let maxBottom = -Infinity;
  for (const n of list) {
    if (!n || n.visible === false) continue;
    const b = nodeBounds(n);
    if (![b.x, b.y, b.w, b.h].every(Number.isFinite)) continue;
    minX = Math.min(minX, b.x);
    maxBottom = Math.max(maxBottom, b.y + b.h);
  }
  if (Number.isFinite(minX) && Number.isFinite(maxBottom)) {
    return { x: Math.round(minX), y: Math.round(maxBottom + 120) };
  }
  return { x: Math.round((size.w - w) / 2), y: Math.round((size.h - h) / 2) };
}

function createTextNode(doc: Document, st: LetteringSettings, opts: LetteringOpts): SceneNode {
  const text = (typeof opts.text === 'string' && opts.text.trim() ? opts.text.trim() : st.text || LETTERING_SAMPLE_TEXT)
    .replace(/\s+/g, ' ')
    .slice(0, 80);
  const size = doc.size && Number.isFinite(doc.size.w) ? doc.size : { w: 1200, h: 800 };
  const fs = Math.round(clamp(size.w * 0.075, 44, 128));
  const weight = 800;
  const family = 'Unbounded, system-ui, sans-serif';
  const lh = 1.15;
  const w = Math.max(fs * 2, Math.round(textLineWidth(text, fs, weight) * letteringFontFactor(family, weight)));
  const h = Math.round(fs * lh);
  const pos = placeNewText(doc, w, h);
  const bg = surfaceColor(doc, undefined);
  const paint = letteringPaint(st.paint);
  const dec = letteringDecor(st.decor);
  const name = LETTERING_NODE_PREFIX + paint.label + (dec.id !== 'none' ? ' · ' + dec.label : '');
  return {
    id: newId('tx'),
    type: 'text',
    name,
    x: pos.x,
    y: pos.y,
    w,
    h,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    fill: contrastOn(bg),
    stroke: null,
    strokeWidth: 1,
    radius: 0,
    text,
    fontSize: fs,
    fontWeight: weight,
    fontFamily: family,
    align: 'left',
    lineHeight: lh
  } as unknown as SceneNode;
}

/** Применяет кастомизацию к надписям доски (или создаёт новую надпись). */
export function applyLettering(
  doc: Document,
  settings?: Partial<LetteringSettings>,
  opts: LetteringOpts = {}
): { doc: Document; log: string[]; ids: string[] } {
  const base = doc;
  const prev = toRecord((base as { lettering?: unknown }).lettering);
  const over = toRecord(settings);
  const merged: Record<string, unknown> = { ...prev };
  for (const k of Object.keys(over)) if (over[k] !== undefined) merged[k] = over[k];
  const st = normalizeLettering(merged, base);
  const log: string[] = [];
  let next = base;
  const ids = Array.isArray(opts.ids) ? opts.ids.filter((x) => typeof x === 'string' && x) : [];
  let targets: TextNode[] = [];

  if (!opts.create) {
    const wanted: string[] = [];
    if (opts.targetId) wanted.push(opts.targetId);
    else wanted.push(...ids);
    const seen = new Set<string>();
    for (const id of wanted) {
      const n = findNode(next, id);
      if (!n) continue;
      const found = n.type === 'text' ? [n as TextNode] : isContainer(n) ? textsIn((n as ContainerNode).children) : [];
      for (const t of found) {
        if (!seen.has(t.id)) {
          seen.add(t.id);
          targets.push(t);
        }
      }
    }
    if (!targets.length) {
      const all = letteringTextNodes(next).filter((t) => normText(t.text).trim().length > 0);
      if (all.length) {
        targets = [all.reduce((a, b) => (numOf(b.fontSize, 0) > numOf(a.fontSize, 0) ? b : a))];
        if (ids.length) log.push('Среди выделенного текста нет — взята самая крупная надпись');
      }
    }
  }

  if (!targets.length) {
    const created = createTextNode(next, st, opts);
    next = addNode(next, created);
    targets = [created as TextNode];
    log.push('Добавлена надпись «' + shortcut((created as TextNode).text) + '»');
  }

  const outIds: string[] = [];
  for (const t of targets) {
    const cur = findNode(next, t.id) as TextNode | null;
    if (!cur || cur.type !== 'text') continue;
    const fill = letteringFill(cur, st, next);
    const patch: Record<string, unknown> = { fill: fill.fill };
    if (fill.fillImage) patch.fillImage = fill.fillImage;
    next = updateNode(next, cur.id, patch as Partial<SceneNode>);
    if (!fill.fillImage) {
      const fresh = findNode(next, cur.id) as (SceneNode & { fillImage?: string }) | null;
      if (fresh && 'fillImage' in fresh) delete fresh.fillImage;
    }
    if (fill.mode === 'photo') {
      log.push('Фото в буквах: ' + (fill.fillImage ?? ''));
    } else if (fill.mode === 'part' && fill.partWord) {
      log.push('Часть «' + shortcut(fill.partWord) + '» — ' + st.partColor);
    } else if (fill.mode === 'part') {
      log.push('Цвет надписи: ' + fill.fill);
    } else {
      log.push('Цвет надписи: ' + fill.fill);
    }

    next = removeDecorOf(next, cur.id);
    const after = findNode(next, cur.id);
    if (after && st.decor !== 'none') {
      const decor = letteringDecorNodes(after, st);
      for (const n of decor) next = addNode(next, n);
      if (decor.length) log.push('Декор: ' + letteringDecor(st.decor).label + ' × ' + decor.length);
    }
    outIds.push(cur.id);
  }

  const out: Document = { ...next, lettering: st };
  return { doc: out, log, ids: outIds };
}

/** Шаг генератора: берёт поля из step и применяет кастомизацию. */
export function applyLetteringStep(
  doc: Document,
  step: Record<string, unknown>,
  ids?: string[]
): { doc: Document; log: string[] } {
  const s = toRecord(step);
  const patch: Partial<LetteringSettings> = {};
  if (typeof s.paint === 'string') patch.paint = s.paint as LetteringPaint;
  if (typeof s.color === 'string') patch.color = s.color;
  if (typeof s.partColor === 'string') patch.partColor = s.partColor;
  if (typeof s.part === 'string') patch.part = s.part as LetteringPartRule;
  if (typeof s.partText === 'string') patch.partText = s.partText;
  if (typeof s.photo === 'string') patch.photo = s.photo;
  if (typeof s.decor === 'string') patch.decor = s.decor as LetteringDecorId;
  if (typeof s.decorColor === 'string') patch.decorColor = s.decorColor;
  if (typeof s.decorScale === 'number' || typeof s.decorScale === 'string') patch.decorScale = numOf(s.decorScale, 1);
  if (typeof s.seed === 'number' || typeof s.seed === 'string') patch.seed = numOf(s.seed, 1);
  if (typeof s.text === 'string') patch.text = s.text;
  const opts: LetteringOpts = {};
  if (Array.isArray(ids) && ids.length) opts.ids = ids as string[];
  if (typeof s.target === 'string' && s.target.trim()) opts.targetId = s.target.trim();
  if (s.create === true) opts.create = true;
  const res = applyLettering(doc, patch, opts);
  return { doc: res.doc, log: res.log };
}

// ---------- превью и экспорт ----------

function definedRecord(v: unknown): Record<string, unknown> {
  const r = toRecord(v);
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(r)) if (r[k] !== undefined) out[k] = r[k];
  return out;
}

export interface LetteringPreview {
  doc: Document;
  settings: LetteringSettings;
  title: string;
}

/**
 * Мини-документ для превью и экспорта: одна надпись с эффектом и декором,
 * вписанная в холст с полями. Берёт текст, шрифт и цвет с выбранного узла
 * (или создаёт пример «С праздником!»).
 */
export function letteringPreview(
  settings?: Partial<LetteringSettings>,
  doc?: Document,
  opts: { targetId?: string; fresh?: boolean } = {}
): LetteringPreview {
  const real = doc;
  const stReal = normalizeLettering(
    { ...definedRecord(real ? (real as { lettering?: unknown }).lettering : undefined), ...definedRecord(settings) },
    real
  );
  let src: TextNode | null = null;
  if (real && !opts.fresh) {
    const all = letteringTextNodes(real).filter((t) => normText(t.text).trim().length > 0);
    if (opts.targetId) {
      const hit = findNode(real, opts.targetId);
      if (hit && hit.type === 'text') src = hit as TextNode;
      else if (hit && isContainer(hit)) src = textsIn((hit as ContainerNode).children)[0] ?? null;
    }
    if (!src && !opts.targetId && all.length) {
      src = all.reduce((a, b) => (numOf(b.fontSize, 0) > numOf(a.fontSize, 0) ? b : a));
    }
  }

  const bgRaw = real && typeof real.background === 'string' ? real.background.trim() : '';
  const bg = luminanceOf(bgRaw) !== null ? bgRaw : '#14161A';
  const text = (src ? normText(src.text) : '') || stReal.text || LETTERING_SAMPLE_TEXT;
  const upper = !!(src && (src as unknown as { uppercase?: boolean }).uppercase === true);
  const raw = upper ? text.toUpperCase() : text;
  const family = (src && src.fontFamily) || 'Unbounded, system-ui, sans-serif';
  const weight = numOf(src?.fontWeight, 800) || 800;
  const ls = numOf((src as { letterSpacing?: number } | null)?.letterSpacing, 0) || 0;
  const lh = clamp(numOf(src?.lineHeight, 1.15) || 1.15, 0.8, 3);
  const lines = raw.split('\n');
  const fac = letteringFontFactor(family, weight);
  const lineW = (s: string, fs: number) => (textLineWidth(s, fs, weight) + Math.max(0, s.length - 1) * Math.max(0, ls)) * fac;
  const w100 = Math.max(1, ...lines.map((ln) => lineW(ln, 100)));
  const fs = Math.round(clamp(Math.floor((1000 * 100) / w100), 48, 128));
  const w = Math.max(1, Math.round(Math.max(...lines.map((ln) => lineW(ln, fs)))));
  const h = Math.max(1, Math.round(lines.length * fs * lh));
  const unit = clamp(fs * 0.3 * stReal.decorScale, 6, 260);
  const pad =
    Math.round(stReal.decor === 'none' ? fs * 0.3 + 16 : unit * 2.4 + fs * 0.25 * stReal.decorScale + 24);
  const W = Math.max(420, Math.ceil(w + pad * 2));
  const H = Math.max(260, Math.ceil(h + pad * 2));
  const left = Math.round((W - w) / 2);
  const top = Math.round((H - h) / 2);
  const baseFill = (src ? letteringSolidFill(src) : null) || stReal.color || contrastOn(bg);

  const node: TextNode = {
    id: newId('tx'),
    type: 'text',
    name: LETTERING_NODE_PREFIX + letteringPaint(stReal.paint).label,
    x: left,
    y: top,
    w,
    h,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    fill: baseFill,
    stroke: null,
    strokeWidth: 1,
    radius: 0,
    text: raw,
    fontSize: fs,
    fontWeight: weight,
    fontFamily: family,
    align: 'left',
    lineHeight: lh,
    ...(ls ? { letterSpacing: ls } : {})
  } as unknown as TextNode;

  // Фото с доски (node:<id>) разрешаем по настоящему документу и передаём адресом.
  const ph = resolveLetteringPhoto(stReal.photo, real);
  const pst: LetteringSettings = { ...stReal, photo: ph.src };
  const mini: Document = { version: 1, size: { w: W, h: H }, background: bg, nodes: [node] };
  const applied = applyLettering(mini, pst, { ids: [node.id] });
  const paint = letteringPaint(stReal.paint);
  const dec = letteringDecor(stReal.decor);
  const title = 'Надпись · ' + paint.label + (dec.id !== 'none' ? ' · ' + dec.label : '');
  return { doc: applied.doc, settings: pst, title };
}

function escHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Автономный HTML5 с встроенным SVG: надпись с эффектом и декором. */
export function letteringHtml(
  settings?: Partial<LetteringSettings>,
  doc?: Document,
  opts: { targetId?: string; fresh?: boolean; title?: string } = {}
): string {
  const preview = letteringPreview(settings, doc, { targetId: opts.targetId, fresh: opts.fresh });
  const art = preview.doc;
  const svg = exportSvg(art);
  const own = typeof opts.title === 'string' ? opts.title.trim() : '';
  const title = own || preview.title;
  const w = Math.round(art.size.w);
  const css = [
    'body{margin:0;background:#E9E9EE;display:grid;place-items:center;min-height:100vh;font-family:system-ui,sans-serif}',
    '.lettering{width:min(100%, ' + w + 'px);background:' + art.background + ';border-radius:18px;overflow:hidden;box-shadow:0 12px 40px rgba(0,0,0,.14)}',
    '.lettering svg{display:block;width:100%;height:auto}'
  ].join('\n');
  return (
    '<!DOCTYPE html>\n' +
    '<html lang="ru">\n' +
    '<head>\n' +
    '<meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    '<title>' + escHtml(title) + '</title>\n' +
    '<style>\n' + css + '\n</style>\n' +
    '</head>\n' +
    '<body>\n' +
    '<div class="lettering">\n' + svg + '\n</div>\n' +
    '</body>\n' +
    '</html>\n'
  );
}
