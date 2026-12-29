import type { Document, SceneNode } from './types';
import { isContainer, polygonPath, starPath } from './geometry';
import { cloneDoc, updateNode } from './ops';

/**
 * Векторная анимация слоёв: модель узла (поле anim), нормализация,
 * применение к узлам доски и расчёт длины контура для эффекта draw.
 *
 * Алгоритмы детерминированные: без Math.random и Date.now, вход не мутируется.
 */

export type AnimEffect =
  | 'fade' | 'slide' | 'zoom' | 'rotate' | 'pop' | 'pulse' | 'float'
  | 'spin' | 'shake' | 'draw' | 'reveal' | 'typewriter' | 'cascade';

export type AnimEase = 'linear' | 'ease' | 'ease-in' | 'ease-out' | 'ease-in-out' | 'back';

export type AnimDir = 'up' | 'down' | 'left' | 'right';

export interface NodeAnim {
  effect: AnimEffect;
  duration: number;
  delay: number;
  ease: AnimEase;
  loop: boolean;
  direction?: AnimDir;
  distance?: number;
  scale?: number;
  rotate?: number;
  amount?: number;
  stagger?: number;
}

export const ANIM_EFFECTS: { id: AnimEffect; label: string; hint: string }[] = [
  { id: 'fade', label: 'Появление', hint: 'Плавно проявляется из прозрачности' },
  { id: 'slide', label: 'Выезд', hint: 'Появляется со сдвигом из выбранной стороны' },
  { id: 'zoom', label: 'Масштаб', hint: 'Вырастает из меньшего размера' },
  { id: 'rotate', label: 'Поворот', hint: 'Влетает с доворотом вокруг центра' },
  { id: 'pop', label: 'Пружина', hint: 'Упруго выскакивает из малого масштаба' },
  { id: 'pulse', label: 'Пульс', hint: 'Ритмично пульсирует масштабом' },
  { id: 'float', label: 'Парение', hint: 'Плавно покачивается вверх-вниз' },
  { id: 'spin', label: 'Вращение', hint: 'Бесконечно вращается вокруг центра' },
  { id: 'shake', label: 'Дрожь', hint: 'Подрагивает из стороны в сторону' },
  { id: 'draw', label: 'Контур', hint: 'Линия обводки рисуется от начала к концу' },
  { id: 'reveal', label: 'Раскрытие', hint: 'Раскрывается по маске-масштабу выбранной стороны' },
  { id: 'typewriter', label: 'Печатная машинка', hint: 'Текст печатается буква за буквой' },
  { id: 'cascade', label: 'Каскад', hint: 'Дети группы появляются по очереди' }
];

export const ANIM_EASES: { id: AnimEase; label: string; css: string }[] = [
  { id: 'linear', label: 'Линейно', css: 'linear' },
  { id: 'ease', label: 'Плавно', css: 'ease' },
  { id: 'ease-in', label: 'Разгон', css: 'ease-in' },
  { id: 'ease-out', label: 'Торможение', css: 'ease-out' },
  { id: 'ease-in-out', label: 'Мягкие края', css: 'ease-in-out' },
  { id: 'back', label: 'С отскоком', css: 'cubic-bezier(0.34, 1.56, 0.64, 1)' }
];

export const ANIM_DIRS: { id: AnimDir; label: string }[] = [
  { id: 'up', label: 'Снизу вверх' },
  { id: 'down', label: 'Сверху вниз' },
  { id: 'left', label: 'Справа налево' },
  { id: 'right', label: 'Слева направо' }
];

const EFFECT_IDS = new Set<string>(ANIM_EFFECTS.map((e) => e.id));
const EASE_IDS = new Set<string>(ANIM_EASES.map((e) => e.id));
const DIR_IDS = new Set<string>(ANIM_DIRS.map((d) => d.id));

function isEffect(v: unknown): v is AnimEffect {
  return typeof v === 'string' && EFFECT_IDS.has(v);
}

function isEase(v: unknown): v is AnimEase {
  return typeof v === 'string' && EASE_IDS.has(v);
}

function isDir(v: unknown): v is AnimDir {
  return typeof v === 'string' && DIR_IDS.has(v);
}

interface EffectDefaults {
  duration: number;
  ease: AnimEase;
  loop: boolean;
  direction?: AnimDir;
  distance?: number;
  scale?: number;
  rotate?: number;
  amount?: number;
  stagger?: number;
}

/** Дефолты по эффектам: длительность, плавность, повтор и параметры. */
const DEFAULTS: Record<AnimEffect, EffectDefaults> = {
  fade: { duration: 700, ease: 'ease-out', loop: false },
  slide: { duration: 800, ease: 'ease-out', loop: false, direction: 'up', distance: 48 },
  zoom: { duration: 800, ease: 'back', loop: false, scale: 0.6 },
  rotate: { duration: 900, ease: 'back', loop: false, rotate: -90 },
  pop: { duration: 700, ease: 'back', loop: false, scale: 0.4 },
  pulse: { duration: 1200, ease: 'ease-in-out', loop: true, scale: 1.08 },
  float: { duration: 2400, ease: 'ease-in-out', loop: true, amount: 14 },
  spin: { duration: 3000, ease: 'linear', loop: true },
  shake: { duration: 600, ease: 'ease-in-out', loop: true, amount: 10 },
  draw: { duration: 1400, ease: 'ease-in-out', loop: false },
  reveal: { duration: 900, ease: 'ease-out', loop: false, direction: 'right' },
  typewriter: { duration: 1200, ease: 'linear', loop: false },
  cascade: { duration: 900, ease: 'ease-out', loop: false, direction: 'up', distance: 32, stagger: 120 }
};

/** Число из значения (число или строка-число); иначе null. */
function toNum(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim()) {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Число в границах; при отсутствии/мусоре — дефолт. */
function num(v: unknown, fallback: number, lo: number, hi: number): number {
  const n = toNum(v);
  if (n === null) return fallback;
  return Math.min(hi, Math.max(lo, n));
}

/** Нормализация анимации узла: только поля, нужные эффекту, числа зажаты. */
export function normalizeAnim(raw: unknown, fallbackEffect?: AnimEffect): NodeAnim {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const fallback: AnimEffect = isEffect(fallbackEffect) ? fallbackEffect : 'slide';
  const effect: AnimEffect = isEffect(r.effect) ? r.effect : fallback;
  const d = DEFAULTS[effect];
  const anim: NodeAnim = {
    effect,
    duration: num(r.duration, d.duration, 100, 20000),
    delay: num(r.delay, 0, 0, 60000),
    ease: r.ease === undefined ? d.ease : isEase(r.ease) ? r.ease : 'ease-out',
    loop: r.loop === undefined ? d.loop : r.loop === true || r.loop === 'true'
  };
  if (effect === 'slide' || effect === 'reveal' || effect === 'cascade') {
    anim.direction = isDir(r.direction) ? r.direction : d.direction ?? 'up';
  }
  if (effect === 'slide' || effect === 'cascade') {
    anim.distance = num(r.distance, d.distance ?? 0, 0, 4000);
  }
  if (effect === 'cascade') anim.stagger = num(r.stagger, d.stagger ?? 0, 0, 2000);
  if (effect === 'zoom' || effect === 'pop') anim.scale = num(r.scale, d.scale ?? 0, 0, 4);
  if (effect === 'pulse') anim.scale = num(r.scale, d.scale ?? 1, 1, 3);
  if (effect === 'rotate') anim.rotate = num(r.rotate, d.rotate ?? 0, -1080, 1080);
  if (effect === 'float' || effect === 'shake') anim.amount = num(r.amount, d.amount ?? 0, 0, 400);
  return anim;
}

export interface AnimOptions {
  ids?: string[];
  /** Эффект; 'none' | 'clear' — снять анимацию. */
  effect?: string;
  duration?: unknown;
  delay?: unknown;
  ease?: unknown;
  loop?: unknown;
  direction?: unknown;
  distance?: unknown;
  scale?: unknown;
  rotate?: unknown;
  amount?: unknown;
  stagger?: unknown;
  /** 'auto' (ids/выделение, иначе все верхние) | 'selected' | 'all'. */
  target?: string;
}

type AnimNode = SceneNode & { anim?: NodeAnim };

/** Плоский обход дерева узлов (родитель раньше детей). */
function flatNodes(nodes: SceneNode[]): SceneNode[] {
  const out: SceneNode[] = [];
  const walk = (list: SceneNode[]): void => {
    for (const n of list) {
      out.push(n);
      if (isContainer(n)) walk(n.children);
    }
  };
  walk(Array.isArray(nodes) ? nodes : []);
  return out;
}

function animOf(node: SceneNode): NodeAnim | undefined {
  return (node as AnimNode).anim;
}

/** Русский счётчик: 1 объект, 2 объекта, 5 объектов. */
function objectsWord(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return 'объект';
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'объекта';
  return 'объектов';
}

/** Снимает anim с узлов дерева (неизменяемая копия). */
function stripAnim(doc: Document, ids?: string[]): Document {
  const next = cloneDoc(doc);
  const only = ids && ids.length ? new Set(ids) : null;
  const walk = (list: SceneNode[]): void => {
    for (const n of list) {
      if (!only || only.has(n.id)) {
        const a = n as AnimNode;
        if (a.anim !== undefined) delete a.anim;
      }
      if (isContainer(n)) walk(n.children);
    }
  };
  walk(next.nodes);
  return next;
}

/** Применяет анимацию к узлам доски по настройкам (выделение или все верхние). */
export function applyAnimation(
  doc: Document,
  opts: AnimOptions = {}
): { doc: Document; affected: string[]; log: string[] } {
  const o = (opts && typeof opts === 'object' ? opts : {}) as AnimOptions;
  const target = typeof o.target === 'string' ? o.target : 'auto';
  const ids = Array.isArray(o.ids) ? o.ids.filter((x): x is string => typeof x === 'string') : [];
  const all = flatNodes(doc.nodes);
  const byId = new Map(all.map((n) => [n.id, n]));

  let targets: SceneNode[];
  if (target === 'all') {
    targets = doc.nodes.slice();
  } else if (ids.length) {
    const seen = new Set<string>();
    targets = [];
    for (const id of ids) {
      const n = byId.get(id);
      if (n && !seen.has(id)) {
        seen.add(id);
        targets.push(n);
      }
    }
  } else if (target === 'selected') {
    return { doc, affected: [], log: ['Ничего не выделено — выбери объект на доске.'] };
  } else {
    targets = doc.nodes.slice();
  }

  if (!targets.length) {
    return { doc, affected: [], log: ['Нечего анимировать: объекты не найдены.'] };
  }

  const effRaw = typeof o.effect === 'string' ? o.effect.trim().toLowerCase() : '';
  const targetIds = targets.map((n) => n.id);

  if (effRaw === 'none' || effRaw === 'clear') {
    const next = stripAnim(doc, targetIds);
    return { doc: next, affected: targetIds, log: ['Анимация снята: ' + targets.length + '.'] };
  }

  const effect: AnimEffect = isEffect(effRaw) ? effRaw : 'slide';
  const baseDelay = num(o.delay, 0, 0, 60000);
  const stagger = num(o.stagger, effect === 'cascade' ? 120 : 0, 0, 2000);

  let next = doc;
  for (let i = 0; i < targets.length; i++) {
    const anim = normalizeAnim(
      {
        effect,
        duration: o.duration,
        delay: baseDelay + i * stagger,
        ease: o.ease,
        loop: o.loop,
        direction: o.direction,
        distance: o.distance,
        scale: o.scale,
        rotate: o.rotate,
        amount: o.amount,
        stagger
      },
      effect
    );
    // Остальные поля узла (x/y/rotation/opacity) не трогаем — меняется только anim.
    next = updateNode(next, targets[i].id, { anim } as unknown as Partial<SceneNode>);
  }

  const label = ANIM_EFFECTS.find((e) => e.id === effect)?.label ?? effect;
  return {
    doc: next,
    affected: targetIds,
    log: ['Анимация «' + label + '» · ' + targets.length + ' ' + objectsWord(targets.length)]
  };
}

/** Шаг генератора: анимация по полям шага, id берутся из выделения. */
export function applyAnimStep(
  doc: Document,
  step: Record<string, unknown>,
  ids?: string[]
): { doc: Document; log: string[] } {
  const s = (step && typeof step === 'object' ? step : {}) as Record<string, unknown>;
  const res = applyAnimation(doc, {
    ids: Array.isArray(ids) ? ids : undefined,
    effect: typeof s.effect === 'string' ? s.effect : undefined,
    duration: s.duration,
    delay: s.delay,
    ease: s.ease,
    loop: s.loop,
    direction: s.direction,
    distance: s.distance,
    scale: s.scale,
    rotate: s.rotate,
    amount: s.amount,
    stagger: s.stagger,
    target: typeof s.target === 'string' ? s.target : undefined
  });
  return { doc: res.doc, log: res.log };
}

/** Снимает анимацию со всех узлов дерева или только с указанных id. */
export function clearAnimation(doc: Document, ids?: string[]): Document {
  return stripAnim(doc, ids);
}

/** Все узлы с анимацией — плоский обход дерева. */
export function animatedNodes(doc: Document): SceneNode[] {
  return flatNodes(doc?.nodes ?? []).filter((n) => !!animOf(n));
}

export function hasAnimation(doc: Document): boolean {
  return animatedNodes(doc).length > 0;
}

/** Длительность таймлайна, мс: максимум delay + duration с учётом каскада. */
export function totalDuration(doc: Document): number {
  let max = 0;
  for (const node of animatedNodes(doc)) {
    const a = normalizeAnim(animOf(node));
    let dur = a.delay + a.duration;
    if (a.effect === 'cascade' && isContainer(node) && node.children.length > 0) {
      dur += (node.children.length - 1) * (a.stagger ?? 0);
    }
    if (Number.isFinite(dur) && dur > max) max = dur;
  }
  if (!Number.isFinite(max) || max < 0) return 0;
  return Math.round(max);
}

/** Короткое описание анимации: «Выезд · 800 мс · ease-out · цикл». */
export function describeAnim(anim: unknown): string {
  const a = normalizeAnim(anim);
  const label = ANIM_EFFECTS.find((e) => e.id === a.effect)?.label ?? a.effect;
  const parts = [label, Math.round(a.duration) + ' мс', a.ease];
  if (a.loop) parts.push('цикл');
  return parts.join(' · ');
}

/** Число аргументов команды пути. */
const PATH_ARGS: Record<string, number> = {
  M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7
};

/** Длина кривой Безье 3-й степени — 8 отрезков. */
function cubicLength(
  x0: number, y0: number, x1: number, y1: number,
  x2: number, y2: number, x3: number, y3: number
): number {
  let sum = 0;
  let px = x0;
  let py = y0;
  for (let k = 1; k <= 8; k++) {
    const t = k / 8;
    const mt = 1 - t;
    const nx = mt * mt * mt * x0 + 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t * t * t * x3;
    const ny = mt * mt * mt * y0 + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t * t * t * y3;
    sum += Math.hypot(nx - px, ny - py);
    px = nx;
    py = ny;
  }
  return sum;
}

/** Длина квадратичной кривой Безье — 8 отрезков. */
function quadLength(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number): number {
  let sum = 0;
  let px = x0;
  let py = y0;
  for (let k = 1; k <= 8; k++) {
    const t = k / 8;
    const mt = 1 - t;
    const nx = mt * mt * x0 + 2 * mt * t * x1 + t * t * x2;
    const ny = mt * mt * y0 + 2 * mt * t * y1 + t * t * y2;
    sum += Math.hypot(nx - px, ny - py);
    px = nx;
    py = ny;
  }
  return sum;
}

/** Длина эллиптической дуги (A) — перевод в центр, обход по 8 отрезкам. */
function arcLength(
  x1: number, y1: number,
  rxIn: number, ryIn: number,
  phiDeg: number,
  large: boolean, sweep: boolean,
  x2: number, y2: number
): number {
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (!Number.isFinite(rx) || !Number.isFinite(ry) || rx <= 0 || ry <= 0 || (x1 === x2 && y1 === y2)) {
    return Math.hypot(x2 - x1, y2 - y1);
  }
  const phi = (phiDeg * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const x1p = cos * dx + sin * dy;
  const y1p = -sin * dx + cos * dy;
  const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lam > 1) {
    const s = Math.sqrt(lam);
    rx *= s;
    ry *= s;
  }
  const rx2 = rx * rx;
  const ry2 = ry * ry;
  const num = rx2 * ry2 - rx2 * y1p * y1p - ry2 * x1p * x1p;
  const den = rx2 * y1p * y1p + ry2 * x1p * x1p;
  const coef = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / (den || 1)));
  const cxp = (coef * rx * y1p) / ry;
  const cyp = (-coef * ry * x1p) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2;
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const angle = (ux: number, uy: number, vx: number, vy: number): number => {
    const dot = ux * vx + uy * vy;
    const l = Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1;
    let a = Math.acos(Math.max(-1, Math.min(1, dot / l)));
    if (ux * vy - uy * vx < 0) a = -a;
    return a;
  };
  const ux = (x1p - cxp) / rx;
  const uy = (y1p - cyp) / ry;
  const vx = (-x1p - cxp) / rx;
  const vy = (-y1p - cyp) / ry;
  const th1 = angle(1, 0, ux, uy);
  let dth = angle(ux, uy, vx, vy);
  if (!sweep && dth > 0) dth -= 2 * Math.PI;
  else if (sweep && dth < 0) dth += 2 * Math.PI;
  let sum = 0;
  let px = 0;
  let py = 0;
  for (let k = 0; k <= 8; k++) {
    const t = th1 + (dth * k) / 8;
    const ct = Math.cos(t) * rx;
    const st = Math.sin(t) * ry;
    const ex = cx + ct * cos - st * sin;
    const ey = cy + ct * sin + st * cos;
    if (k > 0) sum += Math.hypot(ex - px, ey - py);
    px = ex;
    py = ey;
  }
  return sum;
}

/** Длина полилинии по командам d (M,L,H,V,C,S,Q,T,A,Z). */
function pathLength(d: unknown): number {
  if (typeof d !== 'string' || !d.trim()) return 0;
  const tk: (string | number)[] = [];
  const re = /[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(d)) !== null) tk.push(/^[a-zA-Z]$/.test(m[0]) ? m[0] : Number(m[0]));
  let i = 0;
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  let len = 0;
  let cmd = '';
  let lcx = 0;
  let lcy = 0;
  let prev = '';
  const take = (): number => {
    const v = tk[i++];
    return typeof v === 'number' ? v : NaN;
  };
  while (i < tk.length) {
    const t = tk[i];
    if (typeof t === 'string') {
      cmd = t;
      i++;
    } else if (!cmd) {
      return 0;
    }
    if (!cmd) return 0;
    const up = cmd.toUpperCase();
    const rel = cmd !== up;
    if (up === 'Z') {
      len += Math.hypot(sx - x, sy - y);
      x = sx;
      y = sy;
      prev = 'Z';
      cmd = '';
      continue;
    }
    const count = PATH_ARGS[up];
    if (!count) return 0;
    const a: number[] = [];
    for (let k = 0; k < count; k++) a.push(take());
    if (a.some((v) => !Number.isFinite(v))) return 0;
    if (up === 'M') {
      const nx = rel ? x + a[0] : a[0];
      const ny = rel ? y + a[1] : a[1];
      x = nx;
      y = ny;
      sx = nx;
      sy = ny;
      prev = 'M';
      // Повторные пары после M идут как L.
      cmd = rel ? 'l' : 'L';
      continue;
    }
    if (up === 'L') {
      const nx = rel ? x + a[0] : a[0];
      const ny = rel ? y + a[1] : a[1];
      len += Math.hypot(nx - x, ny - y);
      x = nx;
      y = ny;
      prev = 'L';
      continue;
    }
    if (up === 'H') {
      const nx = rel ? x + a[0] : a[0];
      len += Math.abs(nx - x);
      x = nx;
      prev = 'H';
      continue;
    }
    if (up === 'V') {
      const ny = rel ? y + a[0] : a[0];
      len += Math.abs(ny - y);
      y = ny;
      prev = 'V';
      continue;
    }
    if (up === 'C' || up === 'S') {
      let c1x: number;
      let c1y: number;
      if (up === 'C') {
        c1x = rel ? x + a[0] : a[0];
        c1y = rel ? y + a[1] : a[1];
      } else if (prev === 'C' || prev === 'S') {
        c1x = 2 * x - lcx;
        c1y = 2 * y - lcy;
      } else {
        c1x = x;
        c1y = y;
      }
      const off = up === 'C' ? 2 : 0;
      const c2x = rel ? x + a[off] : a[off];
      const c2y = rel ? y + a[off + 1] : a[off + 1];
      const nx = rel ? x + a[off + 2] : a[off + 2];
      const ny = rel ? y + a[off + 3] : a[off + 3];
      len += cubicLength(x, y, c1x, c1y, c2x, c2y, nx, ny);
      lcx = c2x;
      lcy = c2y;
      x = nx;
      y = ny;
      prev = up;
      continue;
    }
    if (up === 'Q' || up === 'T') {
      let cx: number;
      let cy: number;
      if (up === 'Q') {
        cx = rel ? x + a[0] : a[0];
        cy = rel ? y + a[1] : a[1];
      } else if (prev === 'Q' || prev === 'T') {
        cx = 2 * x - lcx;
        cy = 2 * y - lcy;
      } else {
        cx = x;
        cy = y;
      }
      const off = up === 'Q' ? 2 : 0;
      const nx = rel ? x + a[off] : a[off];
      const ny = rel ? y + a[off + 1] : a[off + 1];
      len += quadLength(x, y, cx, cy, nx, ny);
      lcx = cx;
      lcy = cy;
      x = nx;
      y = ny;
      prev = up;
      continue;
    }
    if (up === 'A') {
      const nx = rel ? x + a[5] : a[5];
      const ny = rel ? y + a[6] : a[6];
      len += arcLength(x, y, a[0], a[1], a[2], a[3] !== 0, a[4] !== 0, nx, ny);
      x = nx;
      y = ny;
      prev = 'A';
      continue;
    }
    return 0;
  }
  if (!Number.isFinite(len) || len < 0) return 0;
  return len;
}

/** Длина контура фигуры для эффекта draw; text/image → 0. */
export function strokeLength(node: SceneNode): number {
  if (!node || typeof node !== 'object') return 0;
  let len = 0;
  switch (node.type) {
    case 'line':
      len = Math.hypot(node.w, node.h);
      break;
    case 'rect':
      len = 2 * (Math.abs(node.w) + Math.abs(node.h));
      break;
    case 'ellipse': {
      const a = Math.abs(node.w) / 2;
      const b = Math.abs(node.h) / 2;
      // Приближение Рамануджана для периметра эллипса.
      len = Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
      break;
    }
    case 'path':
      len = pathLength((node as SceneNode & { d?: unknown }).d);
      break;
    case 'polygon':
      len = pathLength(polygonPath(node));
      break;
    case 'star':
      len = pathLength(starPath(node));
      break;
    default:
      return 0;
  }
  if (!Number.isFinite(len) || len < 0) return 0;
  return len;
}
