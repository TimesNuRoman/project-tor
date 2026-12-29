import type { Document, Layer, SceneNode } from './types';
import { BLEND_MODES, type BlendMode } from './types';
import { buildStrokes, type BrushOptions, type BrushType, type Point2, type StrokeResult } from './brush';

let seq = 0;

export function paintId(prefix: string): string {
  seq += 1;
  return prefix + '_' + Date.now().toString(36).slice(-4) + seq.toString(36);
}

/** Размер профиля нажима: {start, mid, end} или одно число. */
export function readSizeProfile(raw: unknown): { start: number; mid: number; end: number } | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw === 'number') {
    const v = Math.max(0.05, raw);
    return { start: v, mid: v, end: v };
  }
  if (typeof raw === 'string') {
    const parts = raw
      .split(/[,;\s]+/)
      .map((p) => parseFloat(p))
      .filter((n) => !Number.isNaN(n));
    if (parts.length === 0) return undefined;
    if (parts.length === 1) return { start: parts[0], mid: parts[0], end: parts[0] };
    if (parts.length === 2) return { start: parts[0], mid: parts[1], end: parts[1] };
    return { start: parts[0], mid: parts[1], end: parts[2] };
  }
  if (typeof raw === 'object') {
    const o = raw as Record<string, unknown>;
    const s = Number(o.start ?? o[0]);
    const m = Number(o.mid ?? o[1] ?? o.start ?? o[0]);
    const e = Number(o.end ?? o[2] ?? o.start ?? o[0]);
    if ([s, m, e].some((n) => Number.isNaN(n))) return undefined;
    return { start: s, mid: m, end: e };
  }
  return undefined;
}

/** Профиль прозрачности: {start, end} или одно число. */
export function readOpacityProfile(raw: unknown): { start: number; end: number } | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw === 'number') {
    const v = Math.max(0, Math.min(1, raw));
    return { start: v, end: v };
  }
  if (typeof raw === 'string') {
    const parts = raw
      .split(/[,;\s]+/)
      .map((p) => parseFloat(p))
      .filter((n) => !Number.isNaN(n));
    if (!parts.length) return undefined;
    const s = Math.max(0, Math.min(1, parts[0]));
    const e = parts.length > 1 ? Math.max(0, Math.min(1, parts[1])) : s;
    return { start: s, end: e };
  }
  if (typeof raw === 'object') {
    const o = raw as Record<string, unknown>;
    const s = Number(o.start ?? o[0]);
    const e = Number(o.end ?? o[1] ?? o.start ?? o[0]);
    if (Number.isNaN(s) || Number.isNaN(e)) return undefined;
    return { start: Math.max(0, Math.min(1, s)), end: Math.max(0, Math.min(1, e)) };
  }
  return undefined;
}

export function readBlend(raw: unknown): BlendMode | undefined {
  if (typeof raw !== 'string') return undefined;
  const v = raw.trim().toLowerCase();
  return BLEND_MODES.find((m) => m === v);
}

export interface StrokeNodeOptions {
  color: string;
  brush: BrushType;
  layerId?: string;
  blend?: BlendMode;
  /** Имя узла в списке. */
  name?: string;
}

/** Превращает результат кисти в узел доски. */
export function strokeNode(st: StrokeResult, opts: StrokeNodeOptions): SceneNode {
  const node = {
    id: paintId('p'),
    type: 'path',
    name: opts.name ?? 'Мазок · ' + opts.brush,
    x: st.x,
    y: st.y,
    w: st.w,
    h: st.h,
    rotation: 0,
    opacity: st.opacity,
    visible: true,
    locked: false,
    fill: st.fill ? (st.paint ?? opts.color) : null,
    stroke: st.fill ? null : opts.color,
    strokeWidth: st.strokeWidth,
    radius: 0,
    d: shiftPathLocal(st.d, -st.x, -st.y),
    pathLocal: true,
    dash: st.dash,
    filters: st.filter,
    blend: opts.blend,
    layerId: opts.layerId
  } as unknown as SceneNode;
  return node;
}

/** Переносит SVG-путь в локальные координаты узла. */
export function shiftPathLocal(d: string, dx: number, dy: number): string {
  if (!d) return d;
  return d.replace(/(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g, (_m, x: string, y: string) => {
    return (parseFloat(x) + dx).toFixed(2) + ' ' + (parseFloat(y) + dy).toFixed(2);
  });
}

/** Добавляет узел в документ (в слой или в корень). */
export function appendNode(doc: Document, node: SceneNode, layerId?: string): Document {
  if (layerId) {
    const layers = doc.layers ?? [];
    const layer = layers.find((l) => l.id === layerId);
    if (layer) {
      const withLayer = { ...node, layerId } as SceneNode;
      return {
        ...doc,
        nodes: [...doc.nodes, withLayer],
        layers: doc.layers
      };
    }
  }
  return { ...doc, nodes: [...doc.nodes, node] };
}

export interface LayerOptions {
  name: string;
  blend?: BlendMode;
  opacity?: number;
  maskId?: string;
}

/** Создаёт слой. */
export function createLayer(doc: Document, opts: LayerOptions): { doc: Document; id: string } {
  const id = paintId('layer');
  const layer: Layer = {
    id,
    name: opts.name || 'Слой',
    blend: opts.blend ?? 'normal',
    opacity: Math.max(0, Math.min(1, opts.opacity ?? 1)),
    visible: true,
    locked: false,
    maskId: opts.maskId
  };
  return { doc: { ...doc, layers: [...(doc.layers ?? []), layer] }, id };
}

/** Меняет свойства слоя. */
export function updateLayer(
  doc: Document,
  layerId: string,
  patch: Partial<Layer>
): Document {
  const layers = doc.layers ?? [];
  return {
    ...doc,
    layers: layers.map((l) => (l.id === layerId ? { ...l, ...patch } : l))
  };
}

/** Переносит узлы в слой (в том числе вложенные). */
export function assignLayer(doc: Document, ids: string[], layerId?: string): Document {
  const set = new Set(ids);
  const walk = (nodes: SceneNode[]): SceneNode[] => {
    let changed = false;
    const out = nodes.map((n) => {
      let cur = n;
      if (set.has(n.id)) {
        cur = { ...n, layerId } as SceneNode;
        changed = true;
      }
      const kids = (n as { children?: SceneNode[] }).children;
      if (Array.isArray(kids) && kids.length) {
        const k2 = walk(kids);
        if (k2 !== kids) {
          cur = { ...cur, children: k2 } as SceneNode;
          changed = true;
        }
      }
      return cur;
    });
    return changed ? out : nodes;
  };
  const nodes = walk(doc.nodes);
  return nodes === doc.nodes ? doc : { ...doc, nodes };
}

/** Текстура: холст, кракелюр или патина — одним узлом. */
export function textureNode(
  type: 'canvas' | 'craquelure' | 'impasto',
  rect: { x: number; y: number; w: number; h: number },
  density: number,
  color: string,
  seed = 1
): SceneNode {
  const rand = (n: number) => {
    const k = Math.sin((n + seed) * 127.1) * 43758.5453;
    return k - Math.floor(k);
  };
  const children: SceneNode[] = [];
  const { x, y, w, h } = rect;
  let index = 0;
  if (type === 'canvas') {
    // Ровное переплетение нитей — «холст» под живопись.
    const step = Math.max(6, 14 / Math.max(0.2, density));
    for (let gx = 0; gx <= w; gx += step) {
      index++;
      children.push({
        id: paintId('t'),
        type: 'line',
        name: 'Нить',
        x: x + gx,
        y: y,
        w: 0,
        h,
        rotation: 0,
        opacity: 0.1 + rand(index) * 0.1,
        visible: true,
        locked: false,
        fill: null,
        stroke: color,
        strokeWidth: 0.8 + rand(index + 3) * 0.7,
        radius: 0
      } as unknown as SceneNode);
    }
    for (let gy = 0; gy <= h; gy += step) {
      index++;
      children.push({
        id: paintId('t'),
        type: 'line',
        name: 'Нить',
        x: x,
        y: y + gy,
        w,
        h: 0,
        rotation: 0,
        opacity: 0.08 + rand(index + 7) * 0.08,
        visible: true,
        locked: false,
        fill: null,
        stroke: color,
        strokeWidth: 0.7 + rand(index + 5) * 0.6,
        radius: 0
      } as unknown as SceneNode);
    }
  } else if (type === 'craquelure') {
    // Сетка трещин: ломаные линии с ветками.
    const cells = Math.max(2, Math.round((density * 40) / Math.max(20, Math.min(w, h) / 40)));
    const cw = w / cells;
    const ch = h / cells;
    for (let cy = 0; cy < cells; cy++) {
      for (let cx = 0; cx < cells; cx++) {
        index++;
        const px = x + cx * cw;
        const py = y + cy * ch;
        const pts: Point2[] = [
          { x: px, y: py },
          { x: px + cw * (0.3 + rand(index) * 0.4), y: py + ch * (0.2 + rand(index + 1) * 0.5) },
          { x: px + cw * (0.6 + rand(index + 2) * 0.4), y: py + ch * (0.5 + rand(index + 3) * 0.5) }
        ];
        const strokes = buildStrokes(pts, 'pen', 0.9, { color, opacity: 0.35 + rand(index + 4) * 0.3 });
        for (const st of strokes) {
          children.push(strokeNode(st, { color, brush: 'pen', name: 'Трещина' }));
        }
      }
    }
  } else {
    // Патина: плотные лепки краски по всей плоскости.
    const count = Math.max(4, Math.round(density * 220));
    for (let i = 0; i < count; i++) {
      index++;
      const px = x + rand(index) * w;
      const py = y + rand(index + 11) * h;
      const r = Math.max(3, (5 + rand(index + 2) * 9) * Math.max(0.3, density));
      children.push({
        id: paintId('t'),
        type: 'ellipse',
        name: 'Лепка',
        x: px - r / 2,
        y: py - r / 2,
        w: r,
        h: r,
        rotation: rand(index + 5) * 360,
        opacity: 0.16 + rand(index + 7) * 0.2,
        visible: true,
        locked: false,
        fill: color,
        stroke: null,
        strokeWidth: 1,
        radius: 0
      } as unknown as SceneNode);
    }
  }
  const group = {
    id: paintId('tex'),
    type: 'group',
    name: type === 'canvas' ? 'Текстура · холст' : type === 'craquelure' ? 'Текстура · кракелюр' : 'Текстура · патина',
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
    children
  } as unknown as SceneNode;
  return group;
}

/** Заливает фигуру мазками — текстура вместо плоской заливки. */
export function fillWithBrush(
  shape: { x: number; y: number; w: number; h: number },
  brush: BrushType,
  density: number,
  color: string,
  opts: BrushOptions = {}
): SceneNode[] {
  const { x, y, w, h } = shape;
  const count = Math.max(1, Math.round(density * 60));
  const rand = (n: number) => {
    const k = Math.sin((n + 3.3) * 91.7) * 43758.5453;
    return k - Math.floor(k);
  };
  const out: SceneNode[] = [];
  for (let i = 0; i < count; i++) {
    const cx = x + w * (0.15 + rand(i) * 0.7);
    const cy = y + h * (0.15 + rand(i + 5) * 0.7);
    const rx = Math.max(6, w * (0.12 + rand(i + 9) * 0.22));
    const ry = Math.max(6, h * (0.12 + rand(i + 13) * 0.22));
    const pts: Point2[] = [
      { x: cx - rx, y: cy - ry * 0.3 },
      { x: cx, y: cy },
      { x: cx + rx, y: cy + ry * 0.3 }
    ];
    const strokes = buildStrokes(pts, brush, Math.max(4, Math.min(w, h) * 0.12), {
      ...opts,
      color,
      opacity: opts.opacity ?? 0.35 + rand(i + 17) * 0.3
    });
    for (const st of strokes) {
      out.push(strokeNode(st, { color, brush, name: 'Мазок заливки' }));
    }
  }
  return out;
}
