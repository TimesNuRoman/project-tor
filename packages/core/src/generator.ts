/**
 * Генераторы плагинов Project Tor:
 *  - креативные шрифты: выразительные стили для текста (шрифт, регистр, трекинг, цвет, свечение);
 *  - рамки: декоративная обводка/паспарту вокруг выделенного или всего макета.
 *
 * Чистые функции над документом — их можно прогонять тестами, а приложение
 * просто забирает готовый документ.
 */
import type { Document, SceneNode } from './types';
import { applyLayoutStep } from './plugin-layouts';
import { applyAnimStep } from './animation';
import { applyBrandBookStep } from './brandbook';
import { applyCompositionStep } from './composition';
import { applyBackdropStep } from './backdrops';
import { applyLetteringStep } from './lettering';
import { applyDesignCodeStep } from './designCode';
import { addNode, findNode, newId, parentOf, removeNode, updateNode } from './ops';
import { nodeBounds } from './geometry';
import { parseHex } from './photo';

type Rect = { x: number; y: number; w: number; h: number };

/** Шаг плагина-генератора: `{ "op": "generate", "kind": "fonts" | "frames" }`. */
export interface GenerateStep {
  op: 'generate';
  kind: 'fonts' | 'frames' | (string & {});
  preset?: string;
  ids?: string[];
  text?: string;
  padding?: number;
  label?: string;
  textCase?: 'auto' | 'upper' | 'asis';
  tracking?: number;
  scale?: number;
  color?: string;
  glow?: 'auto' | 'on' | 'off';
  stroke?: number;
  backing?: 'auto' | 'white' | 'dark' | 'accent' | 'none';
  radius?: number;
  replace?: boolean;
  [key: string]: unknown;
}

// ---------- общие помощники ----------

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function finiteOr(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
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
  walk(doc.nodes ?? []);
  return out;
}

function unionBounds(nodes: SceneNode[]): Rect | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const n of nodes) {
    const b = nodeBounds(n);
    x0 = Math.min(x0, b.x);
    y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.w);
    y1 = Math.max(y1, b.y + b.h);
  }
  if (x1 < x0) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Яркость цвета 0..1; null — цвет не разобрать (градиент и т.п.). */
function luminanceOf(color: string | null | undefined): number | null {
  if (!color) return null;
  const hex = color.match(/#[0-9a-fA-F]{3,8}/);
  const rgb = color.match(/rgba?\([^)]+\)/);
  const c = hex ? hex[0] : rgb ? rgb[0] : null;
  if (!c) return null;
  if (rgb) {
    const a = rgb[0].split(',')[3];
    if (a !== undefined && parseFloat(a) < 0.15) return null;
  }
  const [r, g, b] = parseHex(c);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

/** Распознанный CSS-цвет (hex 3/4/6/8 или rgb()/rgba()) или null. */
function validColor(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const s = value.trim();
  if (!s) return null;
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(s)) return s;
  if (/^rgba?\(\s*[^)]+\)$/.test(s)) return s;
  return null;
}

/** CSS rgba() из цвета (для свечения и теней). */
function rgbaOf(color: string, alpha: number): string {
  const [r, g, b] = parseHex(color);
  return 'rgba(' + r + ', ' + g + ', ' + b + ', ' + alpha + ')';
}

/** Фон под узлом: идём по родителям вверх до первого закрашенного, потом фон листа. */
function bgLuminance(doc: Document, node: SceneNode): number {
  let pid = parentOf(doc, node.id);
  let guard = 0;
  while (pid && guard++ < 12) {
    const p = findNode(doc, pid);
    if (!p) break;
    const l = luminanceOf((p as { fill?: string | null }).fill);
    if (l !== null) return l;
    pid = parentOf(doc, p.id);
  }
  return luminanceOf(doc.background) ?? 1;
}

function rectNode(p: {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  fill?: string | null;
  stroke?: string | null;
  strokeWidth?: number;
  radius?: number;
  dash?: string;
  shadow?: string;
}): SceneNode {
  return {
    id: newId('fr'),
    type: 'rect',
    name: p.name,
    x: p.x,
    y: p.y,
    w: p.w,
    h: p.h,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    fill: p.fill ?? null,
    stroke: p.stroke ?? null,
    strokeWidth: p.strokeWidth ?? 1,
    radius: p.radius ?? 0,
    ...(p.dash ? { dash: p.dash } : {}),
    ...(p.shadow ? { shadow: p.shadow } : {})
  } as unknown as SceneNode;
}

function lineNode(x: number, y: number, w: number, h: number, stroke: string, sw: number): SceneNode {
  return {
    id: newId('fr'),
    type: 'line',
    name: 'Уголок',
    x,
    y,
    w,
    h,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    fill: null,
    stroke,
    strokeWidth: sw,
    radius: 0
  } as unknown as SceneNode;
}

function textNode(p: {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  fontSize: number;
  fill: string;
  align?: string;
  fontWeight?: number;
  fontFamily?: string;
}): SceneNode {
  return {
    id: newId('fr'),
    type: 'text',
    name: p.name,
    x: p.x,
    y: p.y,
    w: p.w,
    h: p.h,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    fill: p.fill,
    stroke: null,
    strokeWidth: 1,
    radius: 0,
    text: p.text,
    fontSize: p.fontSize,
    fontWeight: p.fontWeight ?? 500,
    fontFamily: p.fontFamily ?? 'Golos Text, system-ui, sans-serif',
    align: p.align ?? 'left',
    lineHeight: 1.2
  } as unknown as SceneNode;
}

// ---------- генератор креативных шрифтов ----------

export interface CreativeFontPreset {
  id: string;
  label: string;
  fontFamily: string;
  fontWeight: number;
  uppercase?: boolean;
  /** Трекинг в px. */
  letterSpacing: number;
  lineHeight: number;
  /** Цвет на светлом фоне. */
  fillLight: string;
  /** Цвет на тёмном фоне. */
  fillDark: string;
  /** Свечение (CSS drop-shadow). */
  shadow?: string;
}

export const CREATIVE_FONTS: CreativeFontPreset[] = [
  {
    id: 'neon',
    label: 'Неон',
    fontFamily: 'Unbounded, system-ui, sans-serif',
    fontWeight: 900,
    uppercase: true,
    letterSpacing: 3,
    lineHeight: 1.05,
    fillLight: '#14161A',
    fillDark: '#EDE82B',
    shadow: '0 0 18px rgba(237, 232, 43, 0.85)'
  },
  {
    id: 'poster',
    label: 'Плакат',
    fontFamily: 'Oswald, system-ui, sans-serif',
    fontWeight: 700,
    uppercase: true,
    letterSpacing: -1,
    lineHeight: 0.95,
    fillLight: '#111111',
    fillDark: '#FFFFFF'
  },
  {
    id: 'script',
    label: 'Скрипт',
    fontFamily: 'Pacifico, cursive',
    fontWeight: 400,
    uppercase: false,
    letterSpacing: 0,
    lineHeight: 1.25,
    fillLight: '#E4572E',
    fillDark: '#FFB347'
  },
  {
    id: 'lobster',
    label: 'Ретро-скрипт',
    fontFamily: 'Lobster, cursive',
    fontWeight: 400,
    uppercase: false,
    letterSpacing: 0.5,
    lineHeight: 1.2,
    fillLight: '#2E282A',
    fillDark: '#F6E7C8'
  },
  {
    id: 'pixel',
    label: 'Пиксель',
    fontFamily: "'Press Start 2P', ui-monospace, monospace",
    fontWeight: 400,
    uppercase: true,
    letterSpacing: 2,
    lineHeight: 1.5,
    fillLight: '#3B6EF5',
    fillDark: '#7DE0FF'
  },
  {
    id: 'serif',
    label: 'Гравюра',
    fontFamily: 'Playfair Display, Georgia, serif',
    fontWeight: 800,
    uppercase: false,
    letterSpacing: 0.5,
    lineHeight: 1.12,
    fillLight: '#14161A',
    fillDark: '#F4F6FA'
  },
  {
    id: 'premium',
    label: 'Премиум',
    fontFamily: 'Yeseva One, Georgia, serif',
    fontWeight: 400,
    uppercase: true,
    letterSpacing: 3,
    lineHeight: 1.15,
    fillLight: '#1A1A1A',
    fillDark: '#D6B26F'
  },
  {
    id: 'tech',
    label: 'Техно',
    fontFamily: 'Russo One, sans-serif',
    fontWeight: 400,
    uppercase: true,
    letterSpacing: 2,
    lineHeight: 1.1,
    fillLight: '#1BA1E2',
    fillDark: '#7DE0FF'
  }
];

export function pickFontPreset(id?: string): CreativeFontPreset {
  const found = id ? CREATIVE_FONTS.find((p) => p.id === id) : undefined;
  if (found) return found;
  return CREATIVE_FONTS[Math.floor(Math.random() * CREATIVE_FONTS.length)];
}

export interface FontGenOptions {
  /** id текстовых узлов; пусто — самый крупный заголовок или новый пример. */
  ids?: string[];
  preset?: string;
  /** Текст примера (обрезается до 120 символов, переводы строк → пробел). */
  text?: string;
  /** Регистр: auto — как в пресете, upper — принудительно капс, asis — как набрано. Default 'auto'. */
  textCase?: 'auto' | 'upper' | 'asis';
  /** Множитель трекинга пресета, 0..2. Default 1. 0 — letterSpacing = 0. */
  tracking?: number;
  /** Множитель кегля, 0.5..2. Default 1. Применяется к базовому размеру узла. */
  scale?: number;
  /** Свой цвет текста (CSS). Пусто или не распознан — авто по фону. */
  color?: string;
  /** Свечение: auto — пресет, on — включить (пресетное или из цвета текста), off — снять. Default 'auto'. */
  glow?: 'auto' | 'on' | 'off';
  /** Переиспользовать/заменить созданный ранее пример заголовка. Default true. */
  replace?: boolean;
}

/** Узел — пример заголовка, созданный генератором шрифтов. */
function isFontExample(n: SceneNode): boolean {
  return n.gen?.kind === 'fonts' && n.gen.example === true;
}

/** Текст примера: переводы строк → пробел, обрезка до 120 символов. */
function exampleText(value: unknown): string {
  const s = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, 120) : '';
  return s || 'Заголовок';
}

/** Применяет креативный стиль к тексту (или добавляет пример заголовка). */
export function applyFontGenerator(
  doc: Document,
  opts: FontGenOptions = {}
): { doc: Document; log: string[] } {
  const log: string[] = [];
  const wanted = typeof opts.preset === 'string' ? opts.preset.trim() : '';
  const requested = wanted && wanted !== 'auto' ? wanted : '';
  const preset = pickFontPreset(requested || undefined);
  if (requested && !CREATIVE_FONTS.some((p) => p.id === requested)) {
    log.push('Пресет «' + requested + '» не найден — выбран «' + preset.label + '»');
  }

  const scale = clamp(finiteOr(opts.scale, 1), 0.5, 2);
  const tracking = clamp(finiteOr(opts.tracking, 1), 0, 2);
  const textCase = opts.textCase === 'upper' || opts.textCase === 'asis' ? opts.textCase : 'auto';
  const glow = opts.glow === 'on' || opts.glow === 'off' ? opts.glow : 'auto';
  const replace = opts.replace !== false;

  const rawColor = typeof opts.color === 'string' ? opts.color.trim() : '';
  const customColor = validColor(rawColor);
  if (rawColor && !customColor) log.push('Цвет «' + rawColor + '» не распознан — цвет по фону');

  let next = doc;

  const ids = opts.ids ?? [];
  let targets: SceneNode[] = ids
    .map((id) => findNode(next, id))
    .filter((n): n is SceneNode => !!n && n.type === 'text');
  if (!targets.length && ids.length) {
    log.push('Выделение без текста — взят заголовок/создан пример');
  }
  if (!targets.length) {
    const texts = allNodes(next).filter((n) => n.type === 'text' && !isFontExample(n));
    if (texts.length) {
      targets = [
        texts.reduce((a, b) =>
          ((b as { fontSize?: number }).fontSize ?? 0) > ((a as { fontSize?: number }).fontSize ?? 0) ? b : a
        )
      ];
    }
  }

  const size = next.size ?? { w: 1200, h: 800 };

  if (!targets.length) {
    const example = replace ? allNodes(next).find(isFontExample) : undefined;
    if (example) {
      // Пример уже есть — обновляем на месте (не плодим узлы).
      const inSheet =
        example.x >= 0 && example.y >= 0 && example.x + example.w <= size.w && example.y + example.h <= size.h;
      const patch: Record<string, unknown> = {};
      if (!inSheet) {
        patch.x = Math.round(size.w * 0.08);
        patch.y = Math.round(size.h * 0.36);
      }
      const nextText = typeof opts.text === 'string' ? opts.text.trim().replace(/\s+/g, ' ').slice(0, 120) : '';
      if (nextText) patch.text = nextText;
      if (Object.keys(patch).length) next = updateNode(next, example.id, patch as Partial<SceneNode>);
      targets = [findNode(next, example.id) ?? example];
      log.push('Обновлён пример заголовка');
    } else {
      const base = Math.round(Math.min(128, Math.max(44, size.w * 0.075)));
      const fs = clamp(Math.round(base * scale), 8, 400);
      const createdNode = textNode({
        name: 'Заголовок · ' + preset.label,
        x: Math.round(size.w * 0.08),
        y: Math.round(size.h * 0.36),
        w: Math.round(size.w * 0.84),
        h: Math.round(fs * 1.3),
        text: exampleText(opts.text),
        fontSize: fs,
        fill: preset.fillLight,
        fontWeight: preset.fontWeight,
        fontFamily: preset.fontFamily
      });
      createdNode.gen = { kind: 'fonts', baseSize: base, scale, example: true };
      next = addNode(next, createdNode);
      targets = [createdNode];
      log.push('Добавлен пример заголовка');
    }
  }

  for (const t of targets) {
    const node = findNode(next, t.id);
    if (!node) continue;
    const dark = bgLuminance(next, node) < 0.45;
    const fill = customColor ?? (dark ? preset.fillDark : preset.fillLight);
    const curFs = (node as { fontSize?: number }).fontSize ?? 16;
    const g = node.gen;
    const isExample = g?.kind === 'fonts' && g.example === true;
    // Повторное применение не накапливает масштаб: база живёт в метке узла.
    const sameBase =
      !!g &&
      g.kind === 'fonts' &&
      typeof g.baseSize === 'number' &&
      typeof g.scale === 'number' &&
      Math.abs(curFs - g.baseSize * g.scale) <= 0.5;
    const base = sameBase ? (g as { baseSize: number }).baseSize : curFs;
    const fontSize = clamp(Math.round(base * scale), 8, 400);

    let shadow: string | undefined;
    if (glow === 'off') shadow = undefined;
    else if (glow === 'on') shadow = preset.shadow ?? '0 0 18px ' + rgbaOf(fill, 0.75);
    else shadow = preset.shadow;

    const patch: Record<string, unknown> = {
      fontFamily: preset.fontFamily,
      fontWeight: preset.fontWeight,
      uppercase: textCase === 'upper' ? true : textCase === 'asis' ? false : (preset.uppercase ?? false),
      letterSpacing: round1(preset.letterSpacing * tracking),
      lineHeight: preset.lineHeight,
      fill,
      fontSize,
      shadow,
      gen: {
        kind: 'fonts',
        baseSize: base,
        scale,
        ...(isExample ? { example: true } : {})
      }
    };
    next = updateNode(next, node.id, patch as Partial<SceneNode>);
    if (shadow === undefined) {
      // Снимаем тень у узла целиком, а не оставляем ключ со значением undefined.
      const updated = findNode(next, node.id);
      if (updated && 'shadow' in updated) delete (updated as { shadow?: string }).shadow;
    }
  }
  log.push('Шрифт: ' + preset.label);
  return { doc: next, log };
}

// ---------- генератор рамок ----------

export const FRAME_PRESETS: { id: string; label: string }[] = [
  { id: 'passepartout', label: 'Паспарту' },
  { id: 'polaroid', label: 'Поларойд' },
  { id: 'corners', label: 'Уголки' },
  { id: 'thin', label: 'Тонкая линия' },
  { id: 'double', label: 'Двойная рамка' },
  { id: 'ticket', label: 'Билет' },
  { id: 'card', label: 'Карточка' },
  { id: 'neon', label: 'Неон' },
  { id: 'offset', label: 'Жирный акцент' }
];

export function pickFramePreset(id?: string): { id: string; label: string } {
  const found = id ? FRAME_PRESETS.find((p) => p.id === id) : undefined;
  if (found) return found;
  return FRAME_PRESETS[Math.floor(Math.random() * FRAME_PRESETS.length)];
}

export type FrameBacking = 'auto' | 'white' | 'dark' | 'accent' | 'none';

export interface FrameLook {
  /** Отступ от цели, px. undefined или <= 0 — отступ пресета. */
  padding?: number;
  /** Толщина основной линии, px. undefined или <= 0 — толщина пресета. */
  stroke?: number;
  /** Цвет линий (и свечения у «Неона»), CSS-цвет. Пусто/невалидно — цвет пресета. */
  color?: string;
  /** Подложка: auto — как в пресете, none — убрать/не добавлять. Default 'auto'. */
  backing?: FrameBacking;
  /** Подпись «Поларойда». Пусто — 'подпись'. */
  label?: string;
  /** Скругление прямоугольных элементов, px. undefined или <= 0 — скругление пресета. */
  radius?: number;
}

export interface FrameGenOptions extends FrameLook {
  /** id выделенных узлов; пусто — весь макет (или демо-область на пустом). */
  ids?: string[];
  preset?: string;
  /** Заменять ранее созданную этим генератором рамку для тех же целей. Default true. */
  replace?: boolean;
}

const FRAME_INK = '#14161A';
const FRAME_ACCENT = '#EDE82B';
const FRAME_NEON_INK = '#1BA1E2';

interface FrameDefaults {
  p: number;
  sw: number;
  r: number;
}

/** Дефолты пресетов: отступ, толщина линии, скругление. */
const FRAME_DEFAULTS: Record<string, FrameDefaults> = {
  passepartout: { p: 44, sw: 1.5, r: 0 },
  polaroid: { p: 18, sw: 1.5, r: 0 },
  corners: { p: 24, sw: 3, r: 0 },
  thin: { p: 24, sw: 1.5, r: 0 },
  double: { p: 32, sw: 3, r: 0 },
  ticket: { p: 22, sw: 2, r: 0 },
  card: { p: 28, sw: 1.5, r: 24 },
  neon: { p: 20, sw: 3, r: 18 },
  offset: { p: 18, sw: 2, r: 0 }
};

const BACKINGS: FrameBacking[] = ['auto', 'white', 'dark', 'accent', 'none'];

function backingValue(v: unknown): FrameBacking {
  return BACKINGS.includes(v as FrameBacking) ? (v as FrameBacking) : 'auto';
}

/** Цвет подложки по выбору или null, если подложки нет. */
function backingFill(backing: FrameBacking, fallback: string): string | null {
  if (backing === 'none') return null;
  if (backing === 'white') return '#FFFFFF';
  if (backing === 'dark') return '#14161A';
  if (backing === 'accent') return '#EDE82B';
  return fallback;
}

/** Подложка по явному выбору цвета (auto и none — без лишней подложки). */
function explicitBackingFill(backing: FrameBacking): string | null {
  if (backing === 'white') return '#FFFFFF';
  if (backing === 'dark') return '#14161A';
  if (backing === 'accent') return '#EDE82B';
  return null;
}

export function buildFrame(kind: string, b: Rect, look: FrameLook = {}): SceneNode[] {
  const k = FRAME_DEFAULTS[kind] ? kind : 'offset';
  const def = FRAME_DEFAULTS[k];
  const X = b.x;
  const Y = b.y;
  const W = b.w;
  const H = b.h;

  const backing = backingValue(look.backing);
  const ink = validColor(look.color) ?? (k === 'neon' ? FRAME_NEON_INK : FRAME_INK);
  const padRaw = finiteOr(look.padding, 0);
  const p = padRaw > 0 ? clamp(padRaw, 0, 400) : def.p;
  const strokeRaw = finiteOr(look.stroke, 0);
  const sw = strokeRaw > 0 ? clamp(strokeRaw, 0.5, 20) : def.sw;
  const radiusRaw = finiteOr(look.radius, 0);
  const r = radiusRaw > 0 ? clamp(radiusRaw, 0, 200) : def.r;

  const outerX = X - p;
  const outerY = Y - p;
  const outerW = W + 2 * p;
  const outerH = H + 2 * p;
  const extra = explicitBackingFill(backing);

  switch (k) {
    case 'passepartout': {
      const out: SceneNode[] = [];
      const fill = backingFill(backing, '#FFFFFF');
      if (fill) {
        out.push(
          rectNode({
            name: 'Паспарту',
            x: outerX,
            y: outerY,
            w: outerW,
            h: outerH,
            fill,
            stroke: null,
            radius: r || 2,
            shadow: '0 8px 28px rgba(16, 24, 40, 0.16)'
          })
        );
      }
      out.push(
        rectNode({
          name: 'Линия паспарту',
          x: outerX + 14,
          y: outerY + 14,
          w: outerW - 28,
          h: outerH - 28,
          fill: null,
          stroke: ink,
          strokeWidth: Math.max(1, round1(sw * 0.4)),
          radius: r ? r / 2 : 0
        })
      );
      return out;
    }
    case 'thin': {
      const out: SceneNode[] = [];
      if (extra) {
        out.push(rectNode({ name: 'Подложка', x: outerX, y: outerY, w: outerW, h: outerH, fill: extra, stroke: null, radius: r }));
      }
      out.push(
        rectNode({
          name: 'Тонкая линия',
          x: outerX,
          y: outerY,
          w: outerW,
          h: outerH,
          fill: null,
          stroke: ink,
          strokeWidth: sw,
          radius: r
        })
      );
      return out;
    }
    case 'double': {
      const out: SceneNode[] = [];
      if (extra) {
        out.push(rectNode({ name: 'Подложка', x: outerX, y: outerY, w: outerW, h: outerH, fill: extra, stroke: null, radius: r }));
      }
      out.push(
        rectNode({
          name: 'Двойная рамка',
          x: outerX,
          y: outerY,
          w: outerW,
          h: outerH,
          fill: null,
          stroke: ink,
          strokeWidth: sw,
          radius: r
        })
      );
      out.push(
        rectNode({
          name: 'Внутренняя линия',
          x: outerX + 12,
          y: outerY + 12,
          w: outerW - 24,
          h: outerH - 24,
          fill: null,
          stroke: ink,
          strokeWidth: Math.max(1, round1(sw * 0.35)),
          radius: r
        })
      );
      return out;
    }
    case 'corners': {
      const out: SceneNode[] = [];
      if (extra) {
        out.push(rectNode({ name: 'Подложка', x: outerX, y: outerY, w: outerW, h: outerH, fill: extra, stroke: null, radius: r }));
      }
      const x0 = outerX;
      const y0 = outerY;
      const x1 = X + W + p;
      const y1 = Y + H + p;
      const L = Math.max(18, Math.min(64, Math.min(W, H) * 0.18));
      out.push(
        lineNode(x0, y0, L, 0, ink, sw),
        lineNode(x0, y0, 0, L, ink, sw),
        lineNode(x1 - L, y0, L, 0, ink, sw),
        lineNode(x1, y0, 0, L, ink, sw),
        lineNode(x0, y1, L, 0, ink, sw),
        lineNode(x0, y1 - L, 0, L, ink, sw),
        lineNode(x1 - L, y1, L, 0, ink, sw),
        lineNode(x1, y1 - L, 0, L, ink, sw)
      );
      return out;
    }
    case 'ticket': {
      const out: SceneNode[] = [];
      if (extra) {
        out.push(rectNode({ name: 'Подложка', x: outerX, y: outerY, w: outerW, h: outerH, fill: extra, stroke: null, radius: r }));
      }
      out.push(
        rectNode({
          name: 'Билет',
          x: outerX,
          y: outerY,
          w: outerW,
          h: outerH,
          fill: null,
          stroke: ink,
          strokeWidth: sw,
          dash: '10 8',
          radius: r || 10
        })
      );
      out.push(
        rectNode({
          name: 'Билет · линия',
          x: outerX + 10,
          y: outerY + 10,
          w: outerW - 20,
          h: outerH - 20,
          fill: null,
          stroke: ink,
          strokeWidth: Math.max(1, round1(sw * 0.35)),
          radius: r ? r / 2 : 6
        })
      );
      return out;
    }
    case 'polaroid': {
      const out: SceneNode[] = [];
      const bottom = Math.round(Math.max(56, Math.min(110, W * 0.16)));
      const fx = outerX;
      const fy = outerY;
      const fw = outerW;
      const fh = H + p + bottom;
      const fs = Math.round(Math.max(16, Math.min(26, W * 0.04)));
      const fill = backingFill(backing, '#FFFFFF');
      if (fill) {
        out.push(
          rectNode({
            name: 'Поларойд',
            x: fx,
            y: fy,
            w: fw,
            h: fh,
            fill,
            stroke: null,
            radius: r || 4,
            shadow: '0 10px 28px rgba(16, 24, 40, 0.18)'
          })
        );
      }
      const caption = (typeof look.label === 'string' ? look.label.trim().slice(0, 80) : '') || 'подпись';
      out.push(
        textNode({
          name: 'Подпись под фото',
          x: fx + 10,
          y: Math.round(Y + H + p + (bottom - fs * 1.2) / 2),
          w: fw - 20,
          h: Math.round(fs * 1.3),
          text: caption,
          fontSize: fs,
          fill: '#8A8A93',
          align: 'center'
        })
      );
      return out;
    }
    case 'card': {
      const fill = backingFill(backing, '#FFFFFF');
      if (!fill) return [];
      return [
        rectNode({
          name: 'Карточка',
          x: outerX,
          y: outerY,
          w: outerW,
          h: outerH,
          fill,
          stroke: null,
          radius: r || 24,
          shadow: '0 12px 32px rgba(16, 24, 40, 0.16)'
        })
      ];
    }
    case 'neon': {
      const out: SceneNode[] = [];
      if (extra) {
        out.push(rectNode({ name: 'Подложка', x: outerX, y: outerY, w: outerW, h: outerH, fill: extra, stroke: null, radius: r }));
      }
      out.push(
        rectNode({
          name: 'Неоновая рамка',
          x: outerX,
          y: outerY,
          w: outerW,
          h: outerH,
          fill: null,
          stroke: ink,
          strokeWidth: sw,
          radius: r || 18,
          shadow: '0 0 16px ' + rgbaOf(ink, 0.6)
        })
      );
      return out;
    }
    case 'offset':
    default: {
      const out: SceneNode[] = [];
      const off = 10;
      const fill = backingFill(backing, FRAME_ACCENT);
      if (fill) {
        out.push(
          rectNode({
            name: 'Акцентная подложка',
            x: outerX + off,
            y: outerY + off,
            w: outerW,
            h: outerH,
            fill,
            stroke: null,
            radius: r
          })
        );
      }
      out.push(
        rectNode({
          name: 'Жирная рамка',
          x: outerX,
          y: outerY,
          w: outerW,
          h: outerH,
          fill: null,
          stroke: ink,
          strokeWidth: sw,
          radius: r
        })
      );
      return out;
    }
  }
}

/** Узел создан генератором рамок (рамка или демо-область). */
function isFrameNode(n: SceneNode): boolean {
  return n.gen?.kind === 'frames';
}

function sameIdSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((id) => set.has(id));
}

/** Оборачивает выбранное (или весь макет) декоративной рамкой позади содержимого. */
export function applyFrameGenerator(
  doc: Document,
  opts: FrameGenOptions = {}
): { doc: Document; log: string[] } {
  const log: string[] = [];
  let next = doc;

  const wanted = typeof opts.preset === 'string' ? opts.preset.trim() : '';
  const requested = wanted && wanted !== 'auto' ? wanted : '';
  const preset = pickFramePreset(requested || undefined);
  if (requested && !FRAME_PRESETS.some((p) => p.id === requested)) {
    log.push('Пресет «' + requested + '» не найден — выбран «' + preset.label + '»');
  }
  const replace = opts.replace !== false;
  const rawColor = typeof opts.color === 'string' ? opts.color.trim() : '';
  if (rawColor && !validColor(rawColor)) {
    log.push('Цвет «' + rawColor + '» не распознан — цвет пресета');
  }

  const look: FrameLook = {
    padding: finiteOr(opts.padding, 0),
    stroke: finiteOr(opts.stroke, 0),
    color: rawColor || undefined,
    backing: backingValue(opts.backing),
    label: typeof opts.label === 'string' ? opts.label : undefined,
    radius: finiteOr(opts.radius, 0)
  };

  const ids = opts.ids ?? [];
  let targets: SceneNode[] = [];
  if (ids.length) {
    const found = ids.map((id) => findNode(next, id)).filter((n): n is SceneNode => !!n);
    const real = found.filter((n) => !isFrameNode(n));
    if (real.length) {
      targets = real;
    } else {
      // Выделена сгенерированная рамка — переоформляем вокруг её исходных целей.
      const ofIds = [...new Set(found.flatMap((n) => (isFrameNode(n) ? n.gen?.of ?? [] : [])))];
      const ofNodes = ofIds
        .map((id) => findNode(next, id))
        .filter((n): n is SceneNode => !!n && !isFrameNode(n));
      if (ofNodes.length) targets = ofNodes;
    }
  }
  if (!targets.length) {
    // Без выделения — весь макет, кроме ранее созданных генератором рамок и демо.
    const candidates = next.nodes.filter((n) => !isFrameNode(n));
    if (candidates.length) targets = candidates.slice();
  }

  let demo = false;
  if (!targets.length) {
    // Пустая доска (или на ней только сгенерированные рамки/демо) — демо-область.
    demo = true;
    if (replace) {
      const old = allNodes(next).filter(isFrameNode).map((n) => n.id);
      for (const id of old) next = removeNode(next, id);
      if (old.length) log.push('Заменена прежняя рамка');
    }
    const size = next.size ?? { w: 1200, h: 800 };
    const w = Math.round(Math.min(520, Math.max(280, size.w * 0.45)));
    const h = Math.round(w * 0.66);
    const x = Math.round((size.w - w) / 2);
    const y = Math.round((size.h - h) / 2);
    const demoNode = rectNode({ name: 'Демо-область', x, y, w, h, fill: '#F2F3F5', stroke: null, radius: 4 });
    demoNode.gen = { kind: 'frames', of: [], example: true };
    next = addNode(next, demoNode);
    const cap = textNode({
      name: 'Подпись',
      x,
      y: y + Math.round(h / 2) - Math.round(w * 0.06),
      w,
      h: Math.round(w * 0.12),
      text: 'Ваш кадр',
      fontSize: Math.round(Math.max(20, Math.min(48, w * 0.085))),
      fill: '#8A8A93',
      align: 'center',
      fontWeight: 700
    });
    cap.gen = { kind: 'frames', of: [], example: true };
    next = addNode(next, cap);
    targets = [demoNode, cap];
    log.push('Создана демо-область для рамки');
  }

  const targetIds = demo ? [] : targets.map((t) => t.id);
  const current = targets.map((t) => findNode(next, t.id)).filter((n): n is SceneNode => !!n);
  const b = unionBounds(current);
  if (!b) return { doc: next, log };

  if (!demo && replace) {
    // Заменяем прежнюю рамку того же генератора для тех же целей.
    const old = allNodes(next)
      .filter((n) => isFrameNode(n) && sameIdSet(n.gen?.of ?? [], targetIds))
      .map((n) => n.id);
    for (const id of old) next = removeNode(next, id);
    if (old.length) log.push('Заменена прежняя рамка');
  }

  const frames = buildFrame(preset.id, b, { ...look, color: validColor(rawColor) ?? undefined });
  if (!frames.length) {
    log.push('Подложка отключена — рамка не создана');
    log.push('Рамка: ' + preset.label);
    return { doc: next, log };
  }
  for (const f of frames) {
    f.gen = demo ? { kind: 'frames', of: [], example: true } : { kind: 'frames', of: targetIds };
  }

  // Куда вставить рамку: в тот же контейнер, что и цель, перед ней (позади).
  const nowTargets = targetIds
    .map((id) => findNode(next, id))
    .filter((n): n is SceneNode => !!n);
  const anchor = nowTargets[0] ?? findNode(next, targets[0].id) ?? targets[0];
  const p0 = parentOf(next, anchor.id);
  const sameParent = nowTargets.length > 0 && nowTargets.every((t) => parentOf(next, t.id) === p0);
  let parentId: string | null = null;
  let index = 0;
  if (sameParent && p0) {
    parentId = p0;
    const parent = findNode(next, p0) as (SceneNode & { children?: SceneNode[] }) | null;
    const kids = parent?.children ?? [];
    const idxs = nowTargets.map((t) => kids.findIndex((k) => k.id === t.id)).filter((i) => i >= 0);
    index = idxs.length ? Math.min(...idxs) : 0;
  } else if (sameParent) {
    parentId = null;
    const idxs = nowTargets.map((t) => next.nodes.findIndex((k) => k.id === t.id)).filter((i) => i >= 0);
    index = idxs.length ? Math.min(...idxs) : 0;
  } else {
    parentId = null;
    index = 0;
  }
  let at = index;
  for (const f of frames) {
    next = addNode(next, f, parentId, at);
    at += 1;
  }
  log.push('Рамка: ' + preset.label);
  return { doc: next, log };
}

/** Все шаги-генераторы внутри скелета плагина. */
export function genSteps(ops: { op: string }[]): GenerateStep[] {
  return ops.filter((o): o is GenerateStep => !!o && o.op === 'generate');
}

function numOpt(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function strOpt(v: unknown): string | undefined {
  return typeof v === 'string' && v.length ? v : undefined;
}

function boolOpt(v: unknown): boolean | undefined {
  return typeof v === 'boolean' ? v : undefined;
}

/** Выполняет шаг-генератор (выделение подставляется, если в шаге не заданы id). */
export function applyGenerateStep(
  doc: Document,
  step: GenerateStep,
  selection?: string[]
): { doc: Document; log: string[] } {
  const ids = Array.isArray(step.ids) && step.ids.length ? step.ids : selection;
  const preset = strOpt(step.preset);
  if (step.kind === 'anim') {
    return applyAnimStep(doc, step, ids);
  }
  if (step.kind === 'brandbook') {
    return applyBrandBookStep(doc, step, ids);
  }
  if (step.kind === 'design_code') {
    return applyDesignCodeStep(doc, step, ids);
  }
  if (step.kind === 'composition') {
    return applyCompositionStep(doc, step, ids);
  }
  if (step.kind === 'backdrop') {
    return applyBackdropStep(doc, step, ids);
  }
  if (step.kind === 'lettering') {
    return applyLetteringStep(doc, step, ids);
  }
  if (step.kind === 'frames') {
    return applyFrameGenerator(doc, {
      ids,
      preset,
      padding: numOpt(step.padding),
      stroke: numOpt(step.stroke),
      radius: numOpt(step.radius),
      color: strOpt(step.color),
      backing: strOpt(step.backing) as FrameBacking | undefined,
      label: strOpt(step.label),
      replace: boolOpt(step.replace)
    });
  }
  if (step.kind === 'fonts') {
    return applyFontGenerator(doc, {
      ids,
      preset,
      text: strOpt(step.text),
      textCase: strOpt(step.textCase) as FontGenOptions['textCase'],
      tracking: numOpt(step.tracking),
      scale: numOpt(step.scale),
      color: strOpt(step.color),
      glow: strOpt(step.glow) as FontGenOptions['glow'],
      replace: boolOpt(step.replace)
    });
  }
  // Остальные виды (hero, cards, post, ground, …) обслуживает модуль контентных плагинов.
  return applyLayoutStep(doc, step, ids);
}
