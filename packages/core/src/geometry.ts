import type { Document, SceneNode, BaseNode } from './types';

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function rotatePoint(p: Point, origin: Point, deg: number): Point {
  if (!deg) return { x: p.x, y: p.y };
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = p.x - origin.x;
  const dy = p.y - origin.y;
  return {
    x: origin.x + dx * cos - dy * sin,
    y: origin.y + dx * sin + dy * cos,
  };
}

export function nodeLocalRect(node: SceneNode): Rect {
  return { x: node.x, y: node.y, w: node.w, h: node.h };
}

export function isContainer(node: SceneNode): node is SceneNode & { children: SceneNode[] } {
  return (
    (node.type === 'frame' || node.type === 'group') &&
    Array.isArray((node as { children?: unknown }).children)
  );
}

/**
 * Bounding box of a node in document space.
 * Children of containers live in absolute document coordinates, so a container's
 * bounds are the union of its children (or its own rect when it has none).
 */
export function nodeBounds(node: SceneNode): Rect {
  if (node.type === 'line') {
    const x = node.w < 0 ? node.x + node.w : node.x;
    const y = node.h < 0 ? node.y + node.h : node.y;
    return { x, y, w: Math.abs(node.w), h: Math.abs(node.h) };
  }
  if (node.type === 'text') {
    return { x: node.x, y: node.y, w: node.w, h: textMetrics(node).height };
  }
  if (node.type === 'frame' && node.w > 0 && node.h > 0) return nodeLocalRect(node);
  if (!isContainer(node) || node.children.length === 0) return nodeLocalRect(node);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const child of node.children) {
    const b = nodeBounds(child);
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.w);
    maxY = Math.max(maxY, b.y + b.h);
  }
  if (!isFinite(minX)) return nodeLocalRect(node);
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/** Union of node bounds in world (document) space. */
export function unionBounds(nodes: SceneNode[]): Rect | null {
  if (!nodes.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of nodes) {
    const b = nodeBounds(n);
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.w);
    maxY = Math.max(maxY, b.y + b.h);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/** Convert a point from world space into a node's local space (inverse of node transform). */
export function toLocal(node: BaseNode, p: Point): Point {
  const origin = { x: node.x, y: node.y };
  const r = rotatePoint(p, origin, -node.rotation);
  return { x: r.x - node.x, y: r.y - node.y };
}

export function hitTestNode(node: SceneNode, worldPoint: Point): boolean {
  if (!node.visible) return false;
  if (isContainer(node)) {
    for (let i = node.children.length - 1; i >= 0; i--) {
      if (hitTestNode(node.children[i], worldPoint)) return true;
    }
    return false;
  }
  const local = toLocal(node, worldPoint);
  if (node.type === 'ellipse') {
    const rx = node.w / 2;
    const ry = node.h / 2;
    if (rx <= 0 || ry <= 0) return false;
    const nx = (local.x - rx) / rx;
    const ny = (local.y - ry) / ry;
    return nx * nx + ny * ny <= 1;
  }
  if (node.type === 'line') {
    const dx = local.x;
    const dy = local.y;
    const len = Math.hypot(node.w, node.h) || 1;
    const t = Math.max(0, Math.min(1, (dx * node.w + dy * node.h) / (len * len)));
    return Math.hypot(dx - t * node.w, dy - t * node.h) <= Math.max(6, node.strokeWidth);
  }
  return (
    local.x >= 0 && local.y >= 0 && local.x <= node.w && local.y <= node.h
  );
}

export function hitTest(doc: Document, worldPoint: Point): SceneNode | null {
  for (let i = doc.nodes.length - 1; i >= 0; i--) {
    const n = doc.nodes[i];
    if (n.locked || !n.visible) continue;
    if (hitTestNode(n, worldPoint)) return n;
  }
  return null;
}

export type HandleId =
  | 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'rotate';

export const RESIZE_HANDLES: Exclude<HandleId, 'rotate'>[] = [
  'nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'
];

export interface HandlePoint {
  id: HandleId;
  x: number;
  y: number;
}

/** Handle positions for a node in its parent space. */
export function resizeHandles(node: SceneNode): HandlePoint[] {
  const { x, y, w, h } = nodeBounds(node);
  const c = { x: x + w / 2, y: y + h / 2 };
  const corners: Record<Exclude<HandleId, 'rotate'>, { x: number; y: number }> = {
    nw: { x, y },
    n: { x: c.x, y },
    ne: { x: x + w, y },
    e: { x: x + w, y: c.y },
    se: { x: x + w, y: y + h },
    s: { x: c.x, y: y + h },
    sw: { x, y: y + h },
    w: { x, y: c.y },
  };
  const out: HandlePoint[] = RESIZE_HANDLES.map((id) => ({ id, ...corners[id] }));
  out.push({ id: 'rotate', x: c.x, y: y - 24 });
  return out;
}

/**
 * Resize a node by dragging a handle. Handles are applied in the node's parent
 * space; rotation is preserved by rotating the drag delta back into local space.
 */
export function resizeRect(
  rect: Rect,
  handle: HandleId,
  dx: number,
  dy: number,
  opts: { keepAspect?: boolean; rotation?: number } = {}
): Rect {
  let { x, y, w, h } = rect;
  const rot = opts.rotation ?? 0;
  if (rot) {
    const p = rotatePoint({ x: dx, y: dy }, { x: 0, y: 0 }, -rot);
    dx = p.x;
    dy = p.y;
  }
  const aspect = opts.keepAspect && rect.w > 0 && rect.h > 0 ? rect.w / rect.h : 0;
  const right = x + w;
  const bottom = y + h;

  if (handle.includes('e')) w = Math.max(1, rect.w + dx);
  if (handle.includes('s')) h = Math.max(1, rect.h + dy);
  if (handle.includes('w')) {
    w = Math.max(1, rect.w - dx);
    x = right - w;
  }
  if (handle.includes('n')) {
    h = Math.max(1, rect.h - dy);
    y = bottom - h;
  }
  if (aspect && opts.keepAspect) {
    if (handle === 'n' || handle === 's') {
      const nh = Math.max(1, Math.abs(dy));
      const nw = nh * aspect;
      if (handle === 'n') y = bottom - nh;
      w = nw;
      x = rect.x + (rect.w - nw) / 2;
    } else if (handle === 'e' || handle === 'w') {
      const nw = Math.max(1, Math.abs(dx));
      const nh = nw / aspect;
      h = nh;
      y = rect.y + (rect.h - nh) / 2;
    } else {
      const nw = Math.max(1, Math.abs(dx));
      const nh = nw / aspect;
      if (handle.includes('w')) x = right - nw;
      if (handle.includes('n')) y = bottom - nh;
      w = nw;
      h = nh;
    }
  }
  return { x, y, w, h };
}

export function rotationFromPoint(node: BaseNode, worldPoint: Point, bounds?: Rect): number {
  const cx = bounds ? bounds.x + bounds.w / 2 : node.x + node.w / 2;
  const cy = bounds ? bounds.y + bounds.h / 2 : node.y + node.h / 2;
  const a = Math.atan2(worldPoint.y - cy, worldPoint.x - cx);
  return (a * 180) / Math.PI + 90;
}

/** Метрики текстового узла: строки и реальная высота блока. */
export function textMetrics(node: SceneNode): { lines: string[]; height: number } {
  const t = node as SceneNode & { text?: string; fontSize?: number; lineHeight?: number };
  const lines = (t.text || '').split('\n');
  const fs = t.fontSize ?? 16;
  const lh = t.lineHeight ?? 1.25;
  return { lines, height: Math.max(fs * lh, lines.length * fs * lh) };
}

/**
 * Применяет новый прямоугольник к узлу с учётом типа:
 * — контейнеры (фреймы, группы) масштабируют содержимое пропорционально;
 * — текст меняет кегль, а высоту считает по факту;
 * — линия сохраняет направление.
 */
export function resizeNode(node: SceneNode, rect: Rect, orig: Rect): SceneNode {
  if (node.type === 'text') {
    const t = node as SceneNode & { fontSize: number; lineHeight: number; text: string };
    const oldH = Math.max(1, orig.h);
    const scale = Math.max(0.2, Math.min(6, rect.h / oldH));
    const fontSize = Math.max(6, Math.round(t.fontSize * scale));
    const lines = (t.text || '').split('\n').length;
    return {
      ...node,
      x: rect.x,
      y: rect.y,
      w: Math.max(24, rect.w),
      fontSize,
      h: Math.max(fontSize * t.lineHeight, lines * fontSize * t.lineHeight)
    } as SceneNode;
  }
  if (node.type === 'frame' || node.type === 'group') {
    const kids = (node as SceneNode & { children?: SceneNode[] }).children ?? [];
    if (!kids.length) return { ...node, ...rect };
    const sx = orig.w > 0 ? rect.w / orig.w : 1;
    const sy = orig.h > 0 ? rect.h / orig.h : 1;
    return {
      ...node,
      x: rect.x,
      y: rect.y,
      w: rect.w,
      h: rect.h,
      children: kids.map((c) => ({
        ...c,
        x: rect.x + (c.x - orig.x) * sx,
        y: rect.y + (c.y - orig.y) * sy,
        w: Math.max(1, c.w * sx),
        h: Math.max(1, c.h * sy)
      }))
    } as SceneNode;
  }
  if (node.type === 'line') {
    const signW = node.w < 0 ? -1 : 1;
    const signH = node.h < 0 ? -1 : 1;
    return { ...node, x: rect.x, y: rect.y, w: rect.w * signW, h: rect.h * signH };
  }
  return { ...node, ...rect };
}

/** Путь правильного многоугольника по числу сторон. */
export function polygonPath(node: SceneNode): string {
  const sides = Math.max(3, Math.round(node.sides ?? 6));
  const cx = node.x + node.w / 2;
  const cy = node.y + node.h / 2;
  const rx = node.w / 2;
  const ry = node.h / 2;
  const pts: string[] = [];
  for (let i = 0; i < sides; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / sides;
    pts.push((cx + rx * Math.cos(a)).toFixed(2) + ',' + (cy + ry * Math.sin(a)).toFixed(2));
  }
  return 'M' + pts.join(' L') + ' Z';
}

/** Путь звезды по числу лучей. */
export function starPath(node: SceneNode): string {
  const points = Math.max(3, Math.round(node.points ?? 5));
  const inner = Math.max(0.05, Math.min(0.95, node.innerRatio ?? 0.45));
  const cx = node.x + node.w / 2;
  const cy = node.y + node.h / 2;
  const rx = node.w / 2;
  const ry = node.h / 2;
  const pts: string[] = [];
  for (let i = 0; i < points * 2; i++) {
    const k = i % 2 === 0 ? 1 : inner;
    const a = -Math.PI / 2 + (i * Math.PI) / points;
    pts.push((cx + rx * k * Math.cos(a)).toFixed(2) + ',' + (cy + ry * k * Math.sin(a)).toFixed(2));
  }
  return 'M' + pts.join(' L') + ' Z';
}

const PATH_ARITY: Record<string, number> = {
  m: 2, l: 2, t: 2, h: 1, v: 1, c: 6, s: 4, q: 4, a: 7, z: 0
};

/** Сдвигает координаты SVG-пути на dx/dy. */
export function shiftPath(d: string, dx: number, dy: number): string {
  const tokens = d.match(/[a-zA-Z]|[-+]?\d*\.?\d+(?:e[-+]?\d+)?/g) ?? [];
  const out: string[] = [];
  let i = 0;
  let cmd = '';
  while (i < tokens.length) {
    const tk = tokens[i];
    if (/[a-zA-Z]/.test(tk)) {
      cmd = tk;
      out.push(tk);
      i++;
      if (cmd.toLowerCase() === 'z') continue;
    }
    const arity = PATH_ARITY[cmd.toLowerCase()] ?? 0;
    if (!arity) continue;
    const nums = tokens.slice(i, i + arity).map((t) => Number(t));
    i += arity;
    const lower = cmd.toLowerCase();
    if (lower === 'h') {
      out.push(String(nums[0] + dx));
    } else if (lower === 'v') {
      out.push(String(nums[0] + dy));
    } else {
      for (let k = 0; k < nums.length; k += 2) {
        out.push(String(nums[k] + dx), String(nums[k + 1] + dy));
      }
    }
  }
  return out.join(' ');
}

/** Габариты SVG-пути по всем координатам. */
export function pathBBox(d: string): Rect {
  const nums = (d.match(/[-+]?\d*\.?\d+(?:e[-+]?\d+)?/g) ?? []).map(Number);
  if (nums.length < 2) return { x: 0, y: 0, w: 0, h: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i + 1 < nums.length; i += 2) {
    minX = Math.min(minX, nums[i]);
    maxX = Math.max(maxX, nums[i]);
    minY = Math.min(minY, nums[i + 1]);
    maxY = Math.max(maxY, nums[i + 1]);
  }
  if (!isFinite(minX)) return { x: 0, y: 0, w: 0, h: 0 };
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/** Переводит старые абсолютные пути в локальные (для перемещения узла). */
export function normalizePaths(doc: Document): Document {
  let changed = false;
  const nodes = doc.nodes.map((n) => {
    const p = n as unknown as { d?: string; pathLocal?: boolean };
    if (n.type !== 'path' || !p.d || p.pathLocal) return n;
    changed = true;
    const b = pathBBox(p.d);
    return {
      ...n,
      x: b.x,
      y: b.y,
      w: b.w,
      h: b.h,
      d: shiftPath(p.d, -b.x, -b.y),
      pathLocal: true
    } as unknown as SceneNode;
  });
  return changed ? { ...doc, nodes } : doc;
}

/** Буквы для текстовой карты доски. */
const MAP_LETTERS: Record<string, string> = {
  frame: 'F',
  group: 'G',
  rect: 'R',
  ellipse: 'E',
  line: 'L',
  path: 'P',
  text: 'T',
  image: 'I'
};

/** Текстовая карта доски: модель видит композицию без картинки. */
export function canvasMap(
  doc: Document,
  cols = 56,
  rows = 26,
  kinds?: string[]
): string {
  const w = Math.max(1, doc.size.w);
  const h = Math.max(1, doc.size.h);
  const grid: string[][] = Array.from({ length: rows }, () => Array(cols).fill('.'));
  const walk = (nodes: SceneNode[]) => {
    for (const n of nodes) {
      const kids = (n as { children?: SceneNode[] }).children;
      if (Array.isArray(kids) && kids.length) {
        walk(kids);
        continue;
      }
      const letter = MAP_LETTERS[n.type] ?? '?';
      if (kinds && kinds.length && !kinds.includes(n.type)) continue;
      const cx = Math.round(((n.x + n.w / 2) / w) * (cols - 1));
      const cy = Math.round(((n.y + n.h / 2) / h) * (rows - 1));
      if (cx < 0 || cy < 0 || cx >= cols || cy >= rows) continue;
      grid[cy][cx] = letter;
    }
  };
  walk(doc.nodes);
  const lines = grid.map((row) => row.join(''));
  const legend =
    'F-фрейм G-группа R-прямоугольник E-эллипс L-линия P-путь T-текст I-картинка';
  return lines.join('\n') + '\n\n' + legend;
}

/** Подробное описание узла — то, что модель видит вместо картинки. */
export function describeNode(node: SceneNode): string {
  const t = node as unknown as {
    text?: string;
    fontSize?: number;
    fontWeight?: number;
    fill?: string | null;
    stroke?: string | null;
    src?: string;
    rotation?: number;
    opacity?: number;
  };
  const bits: string[] = [
    node.type,
    '«' + (node.name || 'без имени') + '»',
    'x=' + Math.round(node.x),
    'y=' + Math.round(node.y),
    'w=' + Math.round(node.w),
    'h=' + Math.round(node.h)
  ];
  if (t.rotation) bits.push('поворот=' + Math.round(t.rotation) + '°');
  if (t.opacity !== undefined && t.opacity !== 1) bits.push('прозрачность=' + t.opacity);
  if (t.fill) bits.push('заливка=' + t.fill);
  if (t.stroke) bits.push('обводка=' + t.stroke);
  if (t.text) bits.push('текст=«' + t.text.slice(0, 60) + '»');
  if (t.fontSize) bits.push('кегль=' + t.fontSize);
  if (node.type === 'image') bits.push('картинка=' + (t.src ? 'есть' : 'нет'));
  const kids = (node as { children?: SceneNode[] }).children;
  if (Array.isArray(kids) && kids.length) bits.push('детей=' + kids.length);
  return bits.join(' · ');
}

/** Контраст по WCAG между двумя цветами. */
export function contrastRatio(a: string | null, b: string | null): number {
  const la = luminance(a ?? '#FFFFFF');
  const lb = luminance(b ?? '#FFFFFF');
  const light = Math.max(la, lb);
  const dark = Math.min(la, lb);
  return (light + 0.05) / (dark + 0.05);
}

function luminance(color: string): number {
  const hex = normalizeHex(color);
  if (!hex) return 1;
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const bl = parseInt(hex.slice(5, 7), 16) / 255;
  const f = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(bl);
}

function normalizeHex(v: string): string | null {
  if (!v) return null;
  const s = v.trim();
  if (s.startsWith('#')) {
    if (s.length === 4) return '#' + s.slice(1).split('').map((c) => c + c).join('');
    return s.slice(0, 7);
  }
  const m = s.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const parts = m[1].split(',').map((x) => parseFloat(x));
    const to = (n: number) =>
      Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
    return '#' + to(parts[0] ?? 0) + to(parts[1] ?? 0) + to(parts[2] ?? 0);
  }
  return null;
}

export interface LayoutIssue {
  kind: string;
  id: string;
  message: string;
}

/**
 * Автоматическая проверка макета: выходы за лист, наложения,
 * мелкий текст, слабый контраст, выход за поля.
 */
export function inspectLayout(doc: Document, opts: { checks?: string[]; threshold?: number } = {}): LayoutIssue[] {
  const issues: LayoutIssue[] = [];
  const checks = opts.checks && opts.checks.length ? new Set(opts.checks) : null;
  const want = (name: string) => !checks || checks.has(name);
  const items: SceneNode[] = [];
  const walk = (nodes: SceneNode[], parent: SceneNode | null) => {
    for (const n of nodes) {
      items.push(n);
      const kids = (n as { children?: SceneNode[] }).children;
      if (Array.isArray(kids) && kids.length) walk(kids, n);
    }
  };
  walk(doc.nodes, null);

  // 1. выход за лист
  if (want('outside')) {
    for (const n of items) {
      if (n.x < -1 || n.y < -1 || n.x + n.w > doc.size.w + 1 || n.y + n.h > doc.size.h + 1) {
        issues.push({
          kind: 'outside',
          id: n.id,
          message:
            'выходит за лист: x=' +
            Math.round(n.x) +
            ' y=' +
            Math.round(n.y) +
            ' ' +
            Math.round(n.w) +
            '×' +
            Math.round(n.h) +
            ' при листе ' +
            doc.size.w +
            '×' +
            doc.size.h
        });
      }
    }
  }

  // 2. наложения: только листовые видимые узлы. Текст поверх плашки/фото и
  // вложенный декор (кнопка в карточке, бейдж на фото) — нормальная вёрстка.
  // Настоящая ошибка: частичное наложение блоков друг на друга и текст на текст.
  if (want('overlap')) {
    const leaves = items.filter((n) => {
      if (n.type === 'frame' || n.type === 'group') return false;
      if (n.visible === false) return false;
      if (typeof n.opacity === 'number' && n.opacity < 0.06) return false;
      if (n.type !== 'text' && !n.fill && !n.stroke) return false;
      return n.w > 0 && n.h > 0;
    });
    const areaOf = (n: SceneNode): number => n.w * n.h;
    const intersect = (a: SceneNode, b: SceneNode): number => {
      const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
      const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
      return x > 0 && y > 0 ? x * y : 0;
    };
    for (let i = 0; i < leaves.length; i++) {
      for (let j = i + 1; j < leaves.length; j++) {
        const a = leaves[i];
        const b = leaves[j];
        // текст поверх любого не-текста — вёрстка (заголовок на плашке, подпись на фото)
        if ((a.type === 'text') !== (b.type === 'text')) continue;
        const inter = intersect(a, b);
        if (inter <= 0) continue;
        const aa = areaOf(a);
        const ab = areaOf(b);
        const minArea = Math.min(aa, ab) || 1;
        const o = inter / minArea;
        if (o <= 0.12) continue;
        const small = aa <= ab ? a : b;
        const big = aa <= ab ? b : a;
        const inside = inter / (areaOf(small) || 1);
        // разные типы и малый целиком внутри большого (фото в карточке, бейдж на фото) — норма
        if (a.type !== b.type && inside >= 0.98) continue;
        // вложенный декор того же типа (плашка в карточке, иконка внутри блока)
        if (a.type === b.type && inside >= 0.92 && areaOf(small) < areaOf(big) * 0.8) continue;
        issues.push({
          kind: 'overlap',
          id: a.id,
          message:
            'перекрывается с «' + (b.name || b.id) + '» (' + b.id + ') на ' + Math.round(o * 100) + '%'
        });
      }
    }
  }

  // 3. мелкий текст
  if (want('small_text')) {
    for (const n of items) {
      if (n.type !== 'text') continue;
      const fs = (n as unknown as { fontSize?: number }).fontSize ?? 16;
      if (fs < 12) {
        issues.push({
          kind: 'small_text',
          id: n.id,
          message: 'мелкий текст ' + fs + 'px — лучше от 14px'
        });
      }
    }
  }

  // 4. контраст текста к фону
  if (want('contrast')) {
    const bgUnder = (node: SceneNode): string | null => {
      let found: string | null = null;
      for (const n of items) {
        if (n.id === node.id || n.type !== 'rect') continue;
        if (!n.fill) continue;
        const cx = node.x + node.w / 2;
        const cy = node.y + node.h / 2;
        if (cx >= n.x && cx <= n.x + n.w && cy >= n.y && cy <= n.y + n.h) {
          found = n.fill;
          break;
        }
      }
      return found;
    };
    for (const n of items) {
      if (n.type !== 'text') continue;
      const bg = bgUnder(n);
      const ratio = contrastRatio(n.fill, bg ?? doc.background);
      if (ratio < 3) {
        issues.push({
          kind: 'contrast',
          id: n.id,
          message: 'низкий контраст текста ' + ratio.toFixed(1) + ':1 — нужно от 3:1'
        });
      }
    }
  }

  // 5. пустые фреймы
  if (want('empty')) {
    for (const n of items) {
      if (n.type !== 'frame') continue;
      const kids = (n as { children?: SceneNode[] }).children ?? [];
      if (!kids.length) {
        issues.push({ kind: 'empty', id: n.id, message: 'пустой фрейм' });
      }
    }
  }

  // 6. поля: элементы ближе 16px к краю
  if (want('margins')) {
    for (const n of items) {
      if (n.type === 'frame' || n.type === 'group') continue;
      if (n.visible === false) continue;
      if (n.x < 16 || n.y < 16) {
        issues.push({
          kind: 'margins',
          id: n.id,
          message: 'слишком близко к краю листа (x=' + Math.round(n.x) + ' y=' + Math.round(n.y) + ')'
        });
      }
    }
  }

  return issues;
}

export interface ShadowPreset {
  id: string;
  label: string;
  x: number;
  y: number;
  blur: number;
  color: string;
}

export const SHADOW_PRESETS: ShadowPreset[] = [
  { id: 'soft', label: 'Мягкая', x: 0, y: 8, blur: 24, color: 'rgba(16,24,40,0.14)' },
  { id: 'card', label: 'Карточка', x: 0, y: 2, blur: 6, color: 'rgba(16,24,40,0.08)' },
  { id: 'hard', label: 'Жёсткая', x: 0, y: 0, blur: 0, color: 'rgba(16,24,40,0.35)' },
  { id: 'long', label: 'Длинная', x: 0, y: 24, blur: 48, color: 'rgba(16,24,40,0.18)' },
  { id: 'up', label: 'Сверху', x: 0, y: -10, blur: 24, color: 'rgba(16,24,40,0.16)' },
  { id: 'glow', label: 'Свечение', x: 0, y: 0, blur: 18, color: 'rgba(59,110,245,0.55)' },
  { id: 'warm', label: 'Тёплая', x: 0, y: 6, blur: 18, color: 'rgba(255,107,74,0.30)' }
];

/**
 * Собирает CSS-тень из пресета и своих параметров.
 * Любой параметр переопределяет пресет.
 */
export function buildShadow(
  preset?: string,
  x?: number,
  y?: number,
  blur?: number,
  color?: string,
  scale = 1
): string {
  const p =
    SHADOW_PRESETS.find((s) => s.id === preset) ??
    (preset && preset.includes('rgba') ? { x: 0, y: 8, blur: 24, color: preset } : undefined) ??
    SHADOW_PRESETS[0];
  const px = x !== undefined ? x : p.x;
  const py = y !== undefined ? y : p.y;
  const pb = blur !== undefined ? blur : p.blur;
  const pc = color !== undefined ? color : p.color;
  const k = Math.max(0, Math.min(4, scale || 1));
  return (
    px.toFixed(0) +
    'px ' +
    py.toFixed(0) +
    'px ' +
    Math.round(pb * k).toFixed(0) +
    'px ' +
    pc
  );
}
