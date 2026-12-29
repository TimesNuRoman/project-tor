import type { Document, SceneNode } from '../types';
import { isContainer, polygonPath, starPath } from '../geometry';
import { normalizeAnim, ANIM_EASES, strokeLength, hasAnimation } from '../animation';
import type { AnimDir, NodeAnim } from '../animation';
import { exportSvg } from './svg';

export interface AnimExportOptions {
  /** Форсировать бесконечный повтор для всех анимаций. */
  loop?: boolean;
  /** Заголовок HTML-страницы. */
  title?: string;
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Конечное число; битые данные → fallback. */
function num(v: unknown, fb: number): number {
  const x = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(x) ? x : fb;
}

/** Число для вывода в SVG/CSS: до 2 знаков, без -0 и экспоненты. */
function fmt(v: number): string {
  if (!Number.isFinite(v)) return '0';
  const x = Math.max(-1e9, Math.min(1e9, v));
  let s = (Math.round(x * 100) / 100).toFixed(2).replace(/\.?0+$/, '');
  if (s === '' || s === '-0' || s === '-') s = '0';
  return s;
}

/** Длина для CSS: ноль — без единиц, иначе px (нули в translate/scale допустимы). */
function px(v: number): string {
  const x = Math.round(v * 100) / 100;
  return x === 0 ? '0' : fmt(x) + 'px';
}

/** Собирает @keyframes и уникальные имена анимаций. */
interface Ctx {
  frames: string[];
  used: Record<string, number>;
  loop: boolean;
}

/** Уникальное имя keyframes: pta-<safeId>-<effect>, при коллизии — суффикс индекса. */
function allocName(ctx: Ctx, node: SceneNode, effect: string): string {
  const safe = String(node.id ?? '').replace(/[^A-Za-z0-9_-]/g, '-') || 'n';
  const base = 'pta-' + safe + '-' + effect;
  const n = (ctx.used[base] ?? 0) + 1;
  ctx.used[base] = n;
  return n === 1 ? base : base + '-' + n;
}

function addFrame(ctx: Ctx, name: string, body: string): void {
  ctx.frames.push('@keyframes ' + name + '{' + body + '}');
}

/** Нормализованная анимация узла или null (битые данные → дефолты normalizeAnim). */
function animOf(n: SceneNode): NodeAnim | null {
  const raw = (n as SceneNode & { anim?: unknown }).anim;
  if (!raw) return null;
  try {
    return normalizeAnim(raw);
  } catch {
    return normalizeAnim({});
  }
}

function easeCss(ease: string): string {
  const hit = ANIM_EASES.find((e) => String(e.id) === String(ease));
  return hit && hit.css ? hit.css : 'ease-out';
}

function iterOf(ctx: Ctx, anim: NodeAnim): string {
  return ctx.loop || anim.loop ? 'infinite' : '1';
}

/** Безопасная геометрия узла (координаты, центр, радиус). */
function geo(n: SceneNode) {
  const x = num(n.x, 0);
  const y = num(n.y, 0);
  const w = num(n.w, 0);
  const h = num(n.h, 0);
  return { x, y, w, h, cx: x + w / 2, cy: y + h / 2, r: num(n.radius, 0) };
}

function transformAttr(n: SceneNode): string {
  const r = num(n.rotation, 0);
  if (!r) return '';
  const g = geo(n);
  return ' transform="rotate(' + fmt(r) + ' ' + fmt(g.cx) + ' ' + fmt(g.cy) + ')"';
}

function opacityAttr(n: SceneNode): string {
  const o = num(n.opacity, 1);
  return o !== 1 ? ' opacity="' + fmt(o) + '"' : '';
}

function shapeStroke(n: SceneNode): string {
  if (!n.stroke) return '';
  return ' stroke="' + esc(String(n.stroke)) + '" stroke-width="' + fmt(num(n.strokeWidth, 1)) + '"';
}

/** Копия узла с безопасными числами — для polygonPath/starPath. */
function safeShape(n: SceneNode): SceneNode {
  const g = geo(n);
  const copy = { ...n, x: g.x, y: g.y, w: g.w, h: g.h } as SceneNode & {
    sides?: number;
    points?: number;
    innerRatio?: number;
  };
  if (copy.sides !== undefined) copy.sides = Math.round(num(copy.sides, 6));
  if (copy.points !== undefined) copy.points = Math.round(num(copy.points, 5));
  if (copy.innerRatio !== undefined) copy.innerRatio = num(copy.innerRatio, 0.45);
  return copy;
}

/** Разбивка текста на символы для typewriter. */
interface TypewriterMode {
  name: string;
  charDur: number;
  baseDelay: number;
  iter: string;
}

interface PlainOpts {
  /** Инлайн-стиль элемента (draw). */
  style?: string;
  /** Анимация каскада: дети получают сдвиг с нарастающей задержкой. */
  cascade?: NodeAnim;
  /** Печатная машинка: текст по символам. */
  typewriter?: TypewriterMode;
}

function styleAttr(o: PlainOpts): string {
  return o.style ? ' style="' + esc(o.style) + '"' : '';
}

/** Статическая разметка узла без его собственной анимации (дети — со своими). */
function renderPlain(n: SceneNode, indent: string, ctx: Ctx, o: PlainOpts = {}): string {
  const t = transformAttr(n);
  const op = opacityAttr(n);
  const st = styleAttr(o);

  if (isContainer(n)) {
    const g = geo(n);
    const inner = n.children
      .map((c, i) => {
        // Каскад: у ребёнка без своей анимации — slide-обёртка с задержкой по индексу.
        if (o.cascade && !animOf(c)) {
          const delay = num(o.cascade.delay, 0) + i * Math.max(0, num(o.cascade.stagger, 0));
          return wrapSlide(c, indent + '  ', ctx, o.cascade, delay);
        }
        return renderNode(c, indent + '  ', ctx);
      })
      .join('\n');
    return (
      indent + '<g id="' + esc(String(n.id ?? '')) + '"' + t + op + '>\n' +
      indent + '  <rect x="' + fmt(g.x) + '" y="' + fmt(g.y) + '" width="' + fmt(g.w) + '" height="' + fmt(g.h) +
      '" fill="' + esc(String(n.fill || 'none')) + '"' + shapeStroke(n) +
      ' rx="' + fmt(g.r) + '" />\n' +
      inner + (inner ? '\n' : '') + indent + '</g>'
    );
  }

  if (n.type === 'text') {
    const tx = n as SceneNode & {
      text?: string;
      fontSize?: number;
      fontWeight?: number;
      fontFamily?: string;
      align?: string;
      lineHeight?: number;
    };
    const g = geo(n);
    const fs = num(tx.fontSize, 16);
    const fw = num(tx.fontWeight, 400);
    const lh = fs * num(tx.lineHeight, 1.2);
    const align = tx.align;
    const anchor = align === 'center' ? 'middle' : align === 'right' ? 'end' : 'start';
    const txPos = align === 'center' ? g.cx : align === 'right' ? g.x + g.w : g.x;
    const lines = String(tx.text ?? '').split('\n');
    const head =
      ' x="' + fmt(txPos) + '" y="' + fmt(g.y + fs) + '" font-family="' + esc(String(tx.fontFamily ?? 'sans-serif')) +
      '" font-size="' + fmt(fs) + '" font-weight="' + fmt(fw) + '" text-anchor="' + anchor +
      '" fill="' + esc(String(n.fill || '#000')) + '"' + t + op;

    if (o.typewriter) {
      const tw = o.typewriter;
      // Глобальный индекс символа; перевод строки его не увеличивает.
      let idx = 0;
      const tspans = lines
        .map((ln, li) => {
          const dy = li === 0 ? 0 : lh;
          const chars = Array.from(ln);
          const parts = chars
            .map((ch) => {
              const d = tw.baseDelay + idx * tw.charDur;
              idx++;
              return (
                '<tspan style="animation:' + tw.name + ' ' + fmt(tw.charDur) + 'ms linear ' + tw.iter +
                ' both;animation-delay:' + fmt(d) + 'ms">' + esc(ch) + '</tspan>'
              );
            })
            .join('');
          return '<tspan x="' + fmt(txPos) + '" dy="' + fmt(dy) + '">' + parts + '</tspan>';
        })
        .join('');
      return indent + '<text' + head + ' xml:space="preserve"' + st + '>' + tspans + '</text>';
    }

    const tspans = lines
      .map((ln, i) => '<tspan x="' + fmt(txPos) + '" dy="' + fmt(i === 0 ? 0 : lh) + '">' + esc(ln) + '</tspan>')
      .join('');
    return indent + '<text' + head + st + '>' + tspans + '</text>';
  }

  if (n.type === 'image') {
    const im = n as SceneNode & { src?: string };
    const g = geo(n);
    return (
      indent + '<image href="' + esc(String(im.src ?? '')) + '" x="' + fmt(g.x) + '" y="' + fmt(g.y) +
      '" width="' + fmt(g.w) + '" height="' + fmt(g.h) + '" preserveAspectRatio="xMidYMid slice"' + t + op + st + ' />'
    );
  }

  if (n.type === 'line') {
    const g = geo(n);
    return (
      indent + '<line x1="' + fmt(g.x) + '" y1="' + fmt(g.y) + '" x2="' + fmt(g.x + g.w) + '" y2="' + fmt(g.y + g.h) +
      '" stroke="' + esc(String(n.stroke || '#000')) + '" stroke-width="' + fmt(num(n.strokeWidth, 1) || 1) + '"' +
      t + op + st + ' />'
    );
  }

  if (n.type === 'ellipse') {
    const g = geo(n);
    return (
      indent + '<ellipse cx="' + fmt(g.cx) + '" cy="' + fmt(g.cy) + '" rx="' + fmt(g.w / 2) + '" ry="' + fmt(g.h / 2) +
      '" fill="' + esc(String(n.fill || 'none')) + '"' + shapeStroke(n) + t + op + st + ' />'
    );
  }

  if (n.type === 'path' || n.type === 'polygon' || n.type === 'star') {
    // polygon/star рендерим настоящим контуром (улучшение относительно rect-фолбэка exportSvg).
    let d: string;
    if (n.type === 'path') {
      d = String((n as SceneNode & { d?: string }).d ?? '');
    } else if (n.type === 'polygon') {
      d = polygonPath(safeShape(n));
    } else {
      d = starPath(safeShape(n));
    }
    return (
      indent + '<path d="' + esc(d) + '" fill="' + esc(String(n.fill || 'none')) + '"' + shapeStroke(n) +
      t + op + st + ' />'
    );
  }

  const g = geo(n);
  return (
    indent + '<rect x="' + fmt(g.x) + '" y="' + fmt(g.y) + '" width="' + fmt(g.w) + '" height="' + fmt(g.h) +
    '" fill="' + esc(String(n.fill || 'none')) + '"' + shapeStroke(n) + ' rx="' + fmt(g.r) + '"' + t + op + st + ' />'
  );
}

/** Обёртка <g class="pta"> с CSS-анимацией и transform-origin. */
function wrap(
  n: SceneNode,
  indent: string,
  ctx: Ctx,
  name: string,
  dur: number,
  ease: string,
  delay: number,
  iter: string,
  ox: number,
  oy: number
): string {
  const style =
    'transform-origin:' + fmt(ox) + 'px ' + fmt(oy) + 'px;animation:' + name + ' ' + fmt(Math.max(1, dur)) + 'ms ' +
    ease + ' ' + fmt(Math.max(0, delay)) + 'ms ' + iter + ' both';
  return indent + '<g class="pta" style="' + esc(style) + '">\n' + renderPlain(n, indent + '  ', ctx) + '\n' + indent + '</g>';
}

function slideDelta(dir: AnimDir, d: number): [number, number] {
  if (dir === 'down') return [0, -d];
  if (dir === 'left') return [d, 0];
  if (dir === 'right') return [-d, 0];
  return [0, d];
}

/** Выезд (slide). Для cascade-детей — то же со своей задержкой. */
function wrapSlide(n: SceneNode, indent: string, ctx: Ctx, anim: NodeAnim, delay: number): string {
  const g = geo(n);
  const d = Math.max(0, num(anim.distance, 48));
  const [dx, dy] = slideDelta(anim.direction ?? 'up', d);
  const name = allocName(ctx, n, 'slide');
  addFrame(ctx, name, 'from{transform:translate(' + px(dx) + ',' + px(dy) + ')}to{transform:translate(0,0)}');
  return wrap(
    n, indent, ctx, name, num(anim.duration, 800), easeCss(anim.ease), delay, iterOf(ctx, anim), g.cx, g.cy
  );
}

/** Затухание-фолбэк (fade). */
function wrapFade(n: SceneNode, indent: string, ctx: Ctx, anim: NodeAnim, delay: number): string {
  const g = geo(n);
  const name = allocName(ctx, n, 'fade');
  addFrame(ctx, name, 'from{opacity:0}to{opacity:1}');
  return wrap(
    n, indent, ctx, name, num(anim.duration, 700), easeCss(anim.ease), delay, iterOf(ctx, anim), g.cx, g.cy
  );
}

/** draw применим только к фигурам с обводкой. */
function canDraw(n: SceneNode): boolean {
  if (!n.stroke) return false;
  return (
    n.type === 'rect' || n.type === 'line' || n.type === 'ellipse' ||
    n.type === 'path' || n.type === 'polygon' || n.type === 'star'
  );
}

/** Контур: стиль на самой фигуре (dasharray/dashoffset), без обёртки. */
function renderDraw(n: SceneNode, indent: string, ctx: Ctx, anim: NodeAnim): string {
  let L = 0;
  try {
    L = num(strokeLength(n), 0);
  } catch {
    L = 0;
  }
  L = Math.max(1, Math.min(1e9, L));
  const name = allocName(ctx, n, 'draw');
  addFrame(ctx, name, 'from{stroke-dashoffset:' + fmt(L) + '}to{stroke-dashoffset:0}');
  const style =
    'stroke-dasharray:' + fmt(L) + ' ' + fmt(L) + ';animation:' + name + ' ' +
    fmt(Math.max(1, num(anim.duration, 1400))) + 'ms ' + easeCss(anim.ease) + ' ' +
    fmt(Math.max(0, num(anim.delay, 0))) + 'ms ' + iterOf(ctx, anim) + ' both';
  return renderPlain(n, indent, ctx, { style });
}

/** Печатная машинка: только для text, иначе фолбэк к fade. */
function renderTypewriter(n: SceneNode, indent: string, ctx: Ctx, anim: NodeAnim): string | null {
  if (n.type !== 'text') return null;
  const dur = Math.max(1, num(anim.duration, 1200));
  const text = String((n as SceneNode & { text?: string }).text ?? '');
  const lines = text.split('\n');
  const total = lines.reduce((s, ln) => s + Array.from(ln).length, 0);
  const charDur = dur / Math.max(1, total);
  const name = allocName(ctx, n, 'typewriter');
  addFrame(ctx, name, 'from{opacity:0}to{opacity:1}');
  return renderPlain(n, indent, ctx, {
    typewriter: { name, charDur, baseDelay: Math.max(0, num(anim.delay, 0)), iter: iterOf(ctx, anim) }
  });
}

/** Анимация узла своего типа (обёртка/fade/draw/typewriter/cascade). */
function renderNode(n: SceneNode, indent: string, ctx: Ctx): string {
  const anim = animOf(n);
  if (!anim) return renderPlain(n, indent, ctx);

  const g = geo(n);
  const dur = Math.max(1, num(anim.duration, 800));
  const delay = Math.max(0, num(anim.delay, 0));
  const ease = easeCss(anim.ease);
  const iter = iterOf(ctx, anim);

  if (anim.effect === 'cascade') {
    if (isContainer(n) && n.children.length > 0) {
      // Контейнер не анимируется: по очереди появляются его прямые дети.
      return renderPlain(n, indent, ctx, { cascade: anim });
    }
    return wrapSlide(n, indent, ctx, anim, delay);
  }

  if (anim.effect === 'typewriter') {
    const tw = renderTypewriter(n, indent, ctx, anim);
    if (tw !== null) return tw;
    return wrapFade(n, indent, ctx, anim, delay);
  }

  if (anim.effect === 'draw') {
    if (canDraw(n)) return renderDraw(n, indent, ctx, anim);
    return wrapFade(n, indent, ctx, anim, delay);
  }

  if (anim.effect === 'slide') return wrapSlide(n, indent, ctx, anim, delay);

  if (anim.effect === 'reveal') {
    const dir = anim.direction ?? 'right';
    let ox = g.cx;
    let oy = g.cy;
    let axis = 'X';
    if (dir === 'up') {
      oy = g.y + g.h;
      axis = 'Y';
    } else if (dir === 'down') {
      oy = g.y;
      axis = 'Y';
    } else if (dir === 'left') {
      ox = g.x + g.w;
      axis = 'X';
    } else {
      ox = g.x;
      axis = 'X';
    }
    const name = allocName(ctx, n, 'reveal');
    addFrame(ctx, name, 'from{transform:scale' + axis + '(0)}to{transform:scale' + axis + '(1)}');
    return wrap(n, indent, ctx, name, dur, ease, delay, iter, ox, oy);
  }

  if (anim.effect === 'zoom' || anim.effect === 'pop') {
    const s = num(anim.scale, anim.effect === 'zoom' ? 0.6 : 0.4);
    const name = allocName(ctx, n, anim.effect);
    addFrame(ctx, name, 'from{transform:scale(' + fmt(s) + ');opacity:0}to{transform:scale(1);opacity:1}');
    return wrap(n, indent, ctx, name, dur, ease, delay, iter, g.cx, g.cy);
  }

  if (anim.effect === 'rotate') {
    const r = num(anim.rotate, -90);
    const name = allocName(ctx, n, 'rotate');
    addFrame(ctx, name, 'from{transform:rotate(' + fmt(r) + 'deg);opacity:0}to{transform:rotate(0deg);opacity:1}');
    return wrap(n, indent, ctx, name, dur, ease, delay, iter, g.cx, g.cy);
  }

  if (anim.effect === 'pulse') {
    const s = num(anim.scale, 1.08);
    const name = allocName(ctx, n, 'pulse');
    addFrame(ctx, name, '0%,100%{transform:scale(1)}50%{transform:scale(' + fmt(s) + ')}');
    return wrap(n, indent, ctx, name, dur, ease, delay, iter, g.cx, g.cy);
  }

  if (anim.effect === 'float') {
    const a = Math.max(0, num(anim.amount, 14));
    const name = allocName(ctx, n, 'float');
    addFrame(ctx, name, '0%,100%{transform:translateY(0)}50%{transform:translateY(' + px(-a) + ')}');
    return wrap(n, indent, ctx, name, dur, ease, delay, iter, g.cx, g.cy);
  }

  if (anim.effect === 'spin') {
    const name = allocName(ctx, n, 'spin');
    addFrame(ctx, name, 'from{transform:rotate(0deg)}to{transform:rotate(360deg)}');
    return wrap(n, indent, ctx, name, dur, ease, delay, iter, g.cx, g.cy);
  }

  if (anim.effect === 'shake') {
    const a = Math.max(0, num(anim.amount, 10));
    const name = allocName(ctx, n, 'shake');
    addFrame(
      ctx,
      name,
      '0%,100%{transform:translateX(0)}25%{transform:translateX(' + px(-a) + ')}50%{transform:translateX(0)}75%{transform:translateX(' + px(a) + ')}'
    );
    return wrap(n, indent, ctx, name, dur, ease, delay, iter, g.cx, g.cy);
  }

  if (anim.effect === 'fade') return wrapFade(n, indent, ctx, anim, delay);

  // Неизвестный эффект (на случай, если normalizeAnim вернул неожиданное) — fade.
  return wrapFade(n, indent, ctx, anim, delay);
}

export function exportAnimatedSvg(doc: Document, opts: AnimExportOptions = {}): string {
  if (!hasAnimation(doc)) return exportSvg(doc);
  const ctx: Ctx = { frames: [], used: {}, loop: !!opts.loop };
  const nodes = Array.isArray(doc.nodes) ? doc.nodes : [];
  const body = nodes.map((n) => renderNode(n, '  ', ctx)).join('\n');
  if (ctx.frames.length === 0) return exportSvg(doc);

  const w = num(doc.size?.w, 0);
  const h = num(doc.size?.h, 0);
  const W = fmt(w);
  const H = fmt(h);
  const bg = esc(String(doc.background ?? '#FFFFFF'));
  const style = '  <style>\n' + ctx.frames.map((f) => '    ' + f).join('\n') + '\n  </style>\n';
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ' +
    'width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '">' +
    '\n  <rect width="100%" height="100%" fill="' + bg + '" />\n' + style + body + '\n</svg>\n'
  );
}

export function exportAnimatedHtml(doc: Document, opts: AnimExportOptions = {}): string {
  const svg = exportAnimatedSvg(doc, opts);
  const title = esc(opts.title || 'Project Tor — анимация');
  const bg = esc(String(doc.background ?? '#FFFFFF'));
  const W = fmt(Math.max(1, num(doc.size?.w, 1)));
  const css =
    'html,body{margin:0;height:100%;background:' + bg + '}' +
    'body{display:grid;place-items:center;min-height:100vh}' +
    '.pt-stage{width:min(100vw,' + W + 'px)}' +
    '.pt-stage svg{display:block;width:100%;height:auto}';
  return (
    '<!doctype html>\n<html lang="ru">\n<head>\n<meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    '<title>' + title + '</title>\n<style>\n' + css + '\n</style>\n</head>\n<body>\n' +
    '<div class="pt-stage">\n' + svg + '</div>\n</body>\n</html>\n'
  );
}
