import type { BlendMode } from './types';

export type BrushType =
  | 'pen'
  | 'marker'
  | 'spray'
  | 'ink'
  | 'pencil'
  | 'charcoal'
  | 'watercolor'
  | 'highlighter'
  | 'neon'
  | 'brush'
  | 'bristle'
  | 'hatch';

export interface Point2 {
  x: number;
  y: number;
}

/** Нажим: толщина мазка в начале, середине и конце. */
export interface SizeProfile {
  start: number;
  mid: number;
  end: number;
}

/** Прозрачность вдоль мазка: от начала к концу. */
export interface OpacityProfile {
  start: number;
  end: number;
}

export interface StrokeResult {
  /** SVG-путь штриха. */
  d: string;
  /** Габариты штриха. */
  x: number;
  y: number;
  w: number;
  h: number;
  strokeWidth: number;
  opacity: number;
  fill: boolean;
  dash?: string;
  /** CSS-фильтр штриха (зерно, свечение, размытие). */
  filter?: string;
  /** Заливка штриха: цвет или градиент (для мазка с нажимом). */
  paint?: string;
}

export interface BrushOptions {
  color?: string;
  opacity?: number;
  /** Шаг между элементами текстуры (спрей, штриховка). */
  spacing?: number;
  /** Угол штриховки в градусах. */
  angle?: number;
  /** Нажим: толщина в начале / середине / конце (в долях размера). */
  sizeProfile?: SizeProfile;
  /** Прозрачность от начала к концу мазка. */
  opacityProfile?: OpacityProfile;
  /** Случайное отклонение траектории — рука не рисует циркулем. */
  wobble?: number;
  /** Прогиб мазка: 0 — прямо, 1 — сильная дуга. */
  curvature?: number;
  /** Растушёвка края: 0 — жёсткий край, 1 — размытый. */
  edgeSoftness?: number;
  /** Режим смешивания мазка с нижними слоями. */
  blend?: BlendMode;
  /** Слой, которому принадлежит мазок. */
  layerId?: string;
}

export const BRUSHES: { id: BrushType; label: string; hint: string }[] = [
  { id: 'pen', label: 'Перо', hint: 'Тонкая ровная линия' },
  { id: 'marker', label: 'Маркер', hint: 'Толстая полупрозрачная' },
  { id: 'spray', label: 'Спрей', hint: 'Капли вразброс' },
  { id: 'ink', label: 'Тушь', hint: 'С нажимом: тоньше на концах' },
  { id: 'pencil', label: 'Карандаш', hint: 'Тонкая, зернистая' },
  { id: 'charcoal', label: 'Уголь', hint: 'Мягкая тёмная крошка' },
  { id: 'watercolor', label: 'Акварель', hint: 'Полупрозрачные пятна' },
  { id: 'highlighter', label: 'Выделитель', hint: 'Широкий светлый мазок' },
  { id: 'neon', label: 'Неон', hint: 'Линия со свечением' },
  { id: 'brush', label: 'Кисть', hint: 'Плотная мягкая краска' },
  { id: 'bristle', label: 'Краска кистью', hint: 'Сухой мазок с ворсом' },
  { id: 'hatch', label: 'Штриховка', hint: 'Параллельные штрихи' }
];

/** Смешивает строки: шаг 0..1. */
function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Добавляет прозрачность к цвету. */
export function withAlpha(color: string, alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha));
  const c = color.trim();
  if (c.startsWith('#')) {
    const hex = c.slice(1);
    const full =
      hex.length === 3
        ? hex
            .split('')
            .map((ch) => ch + ch)
            .join('')
        : hex;
    if (full.length === 6) {
      const r = parseInt(full.slice(0, 2), 16);
      const g = parseInt(full.slice(2, 4), 16);
      const b = parseInt(full.slice(4, 6), 16);
      return 'rgba(' + r + ',' + g + ',' + b + ',' + a.toFixed(3) + ')';
    }
    return c;
  }
  if (c.startsWith('rgb(')) {
    const inner = c.slice(c.indexOf('(') + 1, c.lastIndexOf(')'));
    const parts = inner.split(',').map((p) => p.trim());
    if (parts.length >= 3) {
      return 'rgba(' + parts[0] + ',' + parts[1] + ',' + parts[2] + ',' + a.toFixed(3) + ')';
    }
  }
  if (c.startsWith('rgba(')) {
    const inner = c.slice(c.indexOf('(') + 1, c.lastIndexOf(')'));
    const parts = inner.split(',').map((p) => p.trim());
    if (parts.length >= 3) return 'rgba(' + parts[0] + ',' + parts[1] + ',' + parts[2] + ',' + a.toFixed(3) + ')';
  }
  return c;
}

/** Сглаживает точки и строит путь по средним точкам. */
function smoothPath(points: Point2[]): string {
  if (points.length < 2) return '';
  let d = 'M' + points[0].x.toFixed(2) + ' ' + points[0].y.toFixed(2);
  for (let i = 1; i < points.length - 1; i++) {
    const mx = (points[i].x + points[i + 1].x) / 2;
    const my = (points[i].y + points[i + 1].y) / 2;
    d += ' Q' + points[i].x.toFixed(2) + ' ' + points[i].y.toFixed(2) + ' ' + mx.toFixed(2) + ' ' + my.toFixed(2);
  }
  const last = points[points.length - 1];
  d += ' L' + last.x.toFixed(2) + ' ' + last.y.toFixed(2);
  return d;
}

/** Толщина в каждой точке по профилю нажима. */
export function profileWidths(count: number, size: number, prof?: SizeProfile): number[] {
  if (count <= 0) return [];
  if (!prof) return new Array(count).fill(size);
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0 : i / (count - 1);
    const w = t < 0.5 ? lerp(prof.start, prof.mid, t * 2) : lerp(prof.mid, prof.end, (t - 0.5) * 2);
    out.push(Math.max(0.15, w * size));
  }
  return out;
}

/** Контур мазка переменной толщины — то, что даёт нажим и «кисть», а не «провод». */
export function taperOutline(points: Point2[], widths: number[]): string {
  if (points.length < 2) return '';
  const left: string[] = [];
  const right: string[] = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(n - 1, i + 1)];
    let dx = next.x - prev.x;
    let dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    const half = widths[i] / 2;
    const nx = -dy * half;
    const ny = dx * half;
    left.push((points[i].x + nx).toFixed(2) + ',' + (points[i].y + ny).toFixed(2));
    right.push((points[i].x - nx).toFixed(2) + ',' + (points[i].y - ny).toFixed(2));
  }
  return 'M' + left.join(' L') + ' L' + right.reverse().join(' L') + ' Z';
}

/** Лёгкий разброс точек — фактура карандаша и угля. */
function jitter(points: Point2[], amount: number, seed = 1): Point2[] {
  return points.map((p, i) => {
    const k = Math.sin((i + seed) * 12.9898) * 43758.5453;
    const t = k - Math.floor(k);
    const k2 = Math.sin((i + seed) * 78.233) * 43758.5453;
    const t2 = k2 - Math.floor(k2);
    return { x: p.x + (t - 0.5) * amount, y: p.y + (t2 - 0.5) * amount };
  });
}

/** Случайное блуждание по нормали — мазок «гуляет», как живая рука. */
function wobblePath(points: Point2[], amount: number, seed = 5): Point2[] {
  if (amount <= 0 || points.length < 3) return points;
  const out: Point2[] = [];
  for (let i = 0; i < points.length; i++) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    let dx = next.x - prev.x;
    let dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    const nx = -dy;
    const ny = dx;
    const k = Math.sin((i + seed) * 24.7) * 43758.5453;
    const t = k - Math.floor(k);
    const k2 = Math.sin((i + seed) * 51.3) * 43758.5453;
    const t2 = k2 - Math.floor(k2);
    const off = (t - 0.5) * amount + (t2 - 0.5) * amount * 0.4;
    out.push({ x: points[i].x + nx * off, y: points[i].y + ny * off });
  }
  return out;
}

/** Прогиб мазка — дуга через всю длину. */
function curvePath(points: Point2[], curvature: number): Point2[] {
  if (!curvature || points.length < 3) return points;
  const a = points[0];
  const b = points[points.length - 1];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const bow = curvature * len * 0.28;
  return points.map((p, i) => {
    const t = points.length === 1 ? 0.5 : i / (points.length - 1);
    const off = Math.sin(Math.PI * t) * bow;
    return { x: p.x + nx * off, y: p.y + ny * off };
  });
}

function bbox(points: Point2[], pad: number) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  return { x: minX - pad, y: minY - pad, w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 };
}

/** Градиент прозрачности вдоль мазка — один конец темнее, другой светлее. */
function opacityGradient(points: Point2[], color: string, prof: OpacityProfile): string {
  const a = points[0];
  const b = points[points.length - 1];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (deg < 0) deg += 360;
  return (
    'linear-gradient(' +
    deg.toFixed(1) +
    'deg, ' +
    withAlpha(color, prof.start) +
    ' 0%, ' +
    withAlpha(color, prof.end) +
    ' 100%)'
  );
}

/**
 * Строит штрихи по точкам для выбранной кисти.
 * Один мазок может дать несколько штрихов (акварель, неон, штриховка).
 */
export function buildStrokes(
  points: Point2[],
  type: BrushType,
  size: number,
  opts: BrushOptions = {}
): StrokeResult[] {
  let pts = points.filter(
    (p, i) => i === 0 || Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y) > 0.8
  );
  if (pts.length < 2) return [];

  const color = opts.color ?? '#14161A';
  const opacity = opts.opacity ?? 1;
  const spacing = Math.max(2, opts.spacing ?? Math.max(4, size * 1.6));
  const angle = ((opts.angle ?? 45) * Math.PI) / 180;
  const wobble = opts.wobble ?? 0;
  const curvature = opts.curvature ?? 0;
  const edgeSoftness = Math.max(0, Math.min(1, opts.edgeSoftness ?? 0));

  pts = curvePath(pts, curvature);
  pts = wobblePath(pts, wobble, 5);

  // У туши и кисти нажим есть по умолчанию: тонко — раздувается — выдыхается.
  const defaultProfile: SizeProfile | undefined =
    type === 'ink' || type === 'brush'
      ? { start: type === 'ink' ? 0.15 : 0.55, mid: 1, end: type === 'ink' ? 0.12 : 0.5 }
      : undefined;
  const widths = profileWidths(pts.length, size, opts.sizeProfile ?? defaultProfile);
  const maxW = widths.reduce((m, w) => Math.max(m, w), size);
  const box = bbox(pts, maxW);
  const d = smoothPath(pts);
  const opacityProf = opts.opacityProfile;
  const paint = opacityProf ? opacityGradient(pts, color, opacityProf) : undefined;

  const one = (over: Partial<StrokeResult>): StrokeResult => ({
    d,
    x: box.x,
    y: box.y,
    w: box.w,
    h: box.h,
    strokeWidth: size,
    opacity,
    fill: false,
    ...over
  });

  // Кисть с нажимом: контур переменной толщины, залитый цветом или градиентом.
  const pressed = (): StrokeResult[] => {
    const outline = taperOutline(pts, widths);
    const b = bbox(pts, maxW);
    return [
      {
        d: outline,
        x: b.x,
        y: b.y,
        w: b.w,
        h: b.h,
        strokeWidth: 0,
        opacity,
        fill: true,
        paint,
        filter: edgeSoftness
          ? 'blur(' + (Math.max(0.6, maxW * edgeSoftness * 0.35)).toFixed(2) + 'px)'
          : undefined
      }
    ];
  };

  switch (type) {
    case 'marker':
      return [one({ strokeWidth: size * 2.6, opacity: opacity * 0.42 })];
    case 'spray':
      return [
        one({
          strokeWidth: Math.max(1.5, size * 0.45),
          opacity: opacity * 0.75,
          dash: '0.1 ' + spacing
        })
      ];
    case 'ink':
      return pressed();
    case 'pencil':
      return [
        one({ strokeWidth: Math.max(0.6, size * 0.35), opacity: opacity * 0.8 }),
        {
          ...one({ strokeWidth: Math.max(0.5, size * 0.22), opacity: opacity * 0.35 }),
          d: smoothPath(jitter(pts, size * 0.5, 3))
        }
      ];
    case 'charcoal':
      return [
        {
          ...one({ strokeWidth: size * 1.4, opacity: opacity * 0.6 }),
          d: smoothPath(jitter(pts, size * 0.6, 7)),
          filter: 'blur(' + Math.max(1, size * 0.15).toFixed(1) + 'px)'
        }
      ];
    case 'watercolor': {
      const layers = [1.25, 0.9, 0.6].map((k, i) => ({
        ...one({
          strokeWidth: size * k,
          opacity: opacity * (0.1 + i * 0.03)
        }),
        d: smoothPath(jitter(pts, size * 0.4, i + 1)),
        filter: 'blur(' + Math.max(2, size * 0.25).toFixed(1) + 'px)'
      }));
      return layers;
    }
    case 'highlighter':
      return [one({ strokeWidth: size * 4, opacity: opacity * 0.32 })];
    case 'neon':
      return [
        one({ strokeWidth: size }),
        {
          ...one({ strokeWidth: size * 1.5, opacity: opacity * 0.55 }),
          filter: 'drop-shadow(0 0 ' + Math.max(3, size).toFixed(0) + 'px ' + color + ')'
        }
      ];
    case 'brush':
      return pressed();
    case 'bristle': {
      // Сухая кисть: несколько ворсинок, расходящихся к концу.
      const core = pressed();
      const bristle: StrokeResult[] = [core[0]];
      const count = 3;
      for (let i = 0; i < count; i++) {
        const t = (i + 1) / (count + 1);
        const shifted = pts.map((p, idx) => {
          const prev = pts[Math.max(0, idx - 1)];
          const next = pts[Math.min(pts.length - 1, idx + 1)];
          let dx = next.x - prev.x;
          let dy = next.y - prev.y;
          const len = Math.hypot(dx, dy) || 1;
          dx /= len;
          dy /= len;
          const grow = t * (idx / Math.max(1, pts.length - 1)) * size * 0.5;
          return { x: p.x - dy * grow, y: p.y + dx * grow };
        });
        bristle.push({
          d: taperOutline(shifted, widths.map((w) => w * 0.42)),
          x: bbox(shifted, maxW).x,
          y: bbox(shifted, maxW).y,
          w: bbox(shifted, maxW).w,
          h: bbox(shifted, maxW).h,
          strokeWidth: 0,
          opacity: opacity * 0.5,
          fill: true,
          paint,
          filter: edgeSoftness
            ? 'blur(' + (Math.max(0.5, size * edgeSoftness * 0.25)).toFixed(2) + 'px)'
            : undefined
        });
      }
      return bristle;
    }
    case 'hatch': {
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      const px = -dy;
      const py = dx;
      const diag = Math.hypot(box.w, box.h);
      const count = Math.max(2, Math.min(400, Math.round(diag / spacing)));
      const out: StrokeResult[] = [];
      for (let i = 0; i < count; i++) {
        const t = (i + 0.5) / count - 0.5;
        const cx = box.x + box.w / 2 + px * t * diag;
        const cy = box.y + box.h / 2 + py * t * diag;
        const half = diag / 2;
        const a = { x: cx - dx * half, y: cy - dy * half };
        const b = { x: cx + dx * half, y: cy + dy * half };
        const seg = smoothPath([a, b]);
        const sb = bbox([a, b], size * 0.5);
        out.push({
          d: seg,
          x: sb.x,
          y: sb.y,
          w: sb.w,
          h: sb.h,
          strokeWidth: Math.max(0.8, size * 0.3),
          opacity: opacity * 0.75,
          fill: false
        });
      }
      return out;
    }
    default:
      return [one({})];
  }
}

/** Совместимая обёртка: первый штрих кисти. */
export function buildStroke(
  points: Point2[],
  type: BrushType,
  size: number,
  opts: BrushOptions = {}
): StrokeResult | null {
  const strokes = buildStrokes(points, type, size, opts);
  return strokes.length ? strokes[0] : null;
}
