import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  duplicateNode,
  findParent,
  hitTestNode,
  polygonPath,
  starPath,
  newId,
  nodeBounds,
  removeNode,
  resizeRect,
  resizeHandles,
  resizeNode,
  rotationFromPoint,
  shiftPath,
  snapMove,
  snapTargets,
  unionBounds,
  updateNode,
  activeSheetOf,
  codeDocument,
  codeIsEmpty,
  BLEND_MODES,
  type BlendMode,
  type HandleId,
  type Layer,
  type Point,
  type Rect,
  type SceneNode
} from '@panel/core';
import { ensureDocFonts } from '../lib/fontgen';
import { makeNode, useEditor } from '../state';
import { boardFill, useUiTheme } from '../lib/ui';
import { fitImage } from '../lib/imageSize';
import { registerCanvasDoc, registerCanvasSvg } from '../lib/canvasCapture';
import { buildStrokes, BRUSHES, type BrushType } from '../lib/brush';
import SelectionBar from './SelectionBar';
import AgentCursors from './AgentCursors';
import ZoomControls from './ZoomControls';

interface DragState {
  kind: 'draw' | 'move' | 'marquee' | 'resize' | 'rotate' | 'pan' | 'brush';
  start: Point;
  cur: Point;
  nodeId?: string;
  nodeType?: string;
  handle?: HandleId;
  orig?: Rect;
  origPositions?: Record<string, { x: number; y: number }>;
  toggleOnTap?: boolean;
  shiftRemove?: boolean;
  rot?: number;
  dx?: number;
  dy?: number;
  guidesX?: number[];
  guidesY?: number[];
  panStart?: { x: number; y: number; vx: number; vy: number };
}

interface GuideState {
  x: number[];
  y: number[];
}

/**
 * Мост жестов для кодовой страницы на тач-устройствах. Когда включён
 * «интерактив», iframe забирает все касания: пинч и свайп тогда крутят не
 * холст, а саму страницу. Скрипт ловит касания внутри iframe и шлёт их
 * родителю (postMessage): пинч масштабирует холст, свайп двигает макет,
 * а короткий тап без движения доходит до страницы обычным кликом.
 */
const CODE_GESTURE_BRIDGE = `(function () {
  if (window.__mkCodeGestures) return;
  window.__mkCodeGestures = 1;
  try {
    document.documentElement.style.touchAction = 'none';
    document.body.style.touchAction = 'none';
  } catch (e) {}
  var mode = '';
  var sx = 0;
  var sy = 0;
  var moved = false;
  function send(kind, list) {
    try {
      parent.postMessage({ __panelGesture: 1, kind: kind, touches: list }, '*');
    } catch (e) {}
  }
  // Координаты касаний: локальные внутри страницы (x, y) и экранные (sx, sy).
  // Экранные не зависят от CSS-трансформации iframe, по ним пинч и свайп идут ровно.
  function pts(t) {
    var ox = window.scrollX || 0;
    var oy = window.scrollY || 0;
    var out = [];
    for (var i = 0; i < t.length && i < 2; i++)
      out.push({ x: t[i].clientX + ox, y: t[i].clientY + oy, sx: t[i].screenX, sy: t[i].screenY });
    return out;
  }
  function down(e) {
    if (e.touches.length >= 2) {
      mode = 'pinch';
      send('start', pts(e.touches));
      e.preventDefault();
      return;
    }
    if (e.touches.length === 1 && !mode) {
      mode = 'tap';
      moved = false;
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
    }
  }
  function move(e) {
    if (mode === 'pinch') {
      if (e.touches.length >= 2) send('move', pts(e.touches));
      e.preventDefault();
      return;
    }
    if ((mode === 'tap' || mode === 'pan') && e.touches.length === 1) {
      var dx = e.touches[0].clientX - sx;
      var dy = e.touches[0].clientY - sy;
      if (moved) {
        send('move', pts(e.touches));
        e.preventDefault();
        return;
      }
      if (dx * dx + dy * dy > 64) {
        moved = true;
        mode = 'pan';
        send('start', pts(e.touches));
        send('move', pts(e.touches));
        e.preventDefault();
      }
    }
  }
  function up(e) {
    if (e.touches.length >= 2) return;
    if (mode === 'pinch' && e.touches.length === 1) {
      send('end', []);
      mode = 'done';
      return;
    }
    if (!e.touches.length) {
      if (mode === 'pinch' || mode === 'pan') {
        send('end', []);
        e.preventDefault();
      }
      mode = '';
      moved = false;
    }
  }
  document.addEventListener('touchstart', down, { passive: false, capture: true });
  document.addEventListener('touchmove', move, { passive: false, capture: true });
  document.addEventListener('touchend', up, { passive: false, capture: true });
  document.addEventListener('touchcancel', up, { passive: false, capture: true });
  document.addEventListener('gesturestart', function (e) { e.preventDefault(); }, { passive: false });
})();`;

/** Три адаптива на доске: зазор между видами и ширины планшета и телефона (px листа). */
const CODE_VIEW_GAP = 80;
const CODE_VIEW_WIDTHS = { tablet: 768, phone: 390 } as const;

/** Вставляет мост жестов перед </body> кодовой страницы (после её скриптов). */
function withCodeGestureBridge(html: string): string {
  const tag = '<script>\n' + CODE_GESTURE_BRIDGE + '\n</script>\n';
  const at = html.lastIndexOf('</body>');
  return at >= 0 ? html.slice(0, at) + tag + html.slice(at) : html + tag;
}

function GlassBackdrop({
  node,
  backdrop
}: {
  node: SceneNode;
  backdrop?: SceneNode[];
}) {
  const blur = node.glass ?? 0;
  if (!blur || !backdrop || !backdrop.length) return null;
  const clip = 'clip-' + node.id;
  const filter = 'blur-' + node.id;
  return (
    <>
      <defs>
        <clipPath id={clip}>
          <rect x={node.x} y={node.y} width={node.w} height={node.h} rx={node.radius || 0} />
        </clipPath>
        <filter id={filter} x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation={blur / 2} />
        </filter>
      </defs>
      <g clipPath={'url(#' + clip + ')'}>
        <g filter={'url(#' + filter + ')'}>
          {backdrop.map((b) => (
            <ScreenNode key={b.id} node={b} />
          ))}
        </g>
      </g>
    </>
  );
}

interface GradientDef {
  id: string;
  angle: number;
  stops: { offset: number; color: string }[];
}

/** Разбирает CSS linear-gradient в параметры SVG-градиента. */
function parseGradient(fill: string | null, id: string): GradientDef | null {
  if (!fill || !fill.startsWith('linear-gradient')) return null;
  const inner = fill.slice(fill.indexOf('(') + 1, fill.lastIndexOf(')'));
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of inner) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  let angle = 180;
  const stops: { offset: number; color: string }[] = [];
  for (const part of parts) {
    const deg = part.match(/^(-?[0-9.]+)deg$/);
    if (deg) {
      angle = parseFloat(deg[1]);
      continue;
    }
    const pct = part.match(/^(-?[0-9.]+)%\s+(.+)$/);
    if (pct) {
      stops.push({ offset: parseFloat(pct[1]) / 100, color: pct[2] });
      continue;
    }
    // CSS-порядок «цвет процент»: #FFB020 53.8%
    const rev = part.match(/^(.+?)\s+(-?[0-9.]+)%$/);
    if (rev) {
      stops.push({ offset: parseFloat(rev[2]) / 100, color: rev[1].trim() });
      continue;
    }
    stops.push({ offset: stops.length === 0 ? 0 : 1, color: part });
  }
  if (stops.length < 2) return null;
  return { id: 'grad-' + id, angle, stops };
}

function gradientPaint(def: GradientDef | null, fallback: string) {
  if (!def) return fallback;
  return 'url(#' + def.id + ')';
}

function gradientDefs(def: GradientDef | null) {
  if (!def) return null;
  const rad = (def.angle * Math.PI) / 180;
  const dx = Math.sin(rad);
  const dy = -Math.cos(rad);
  return (
    <defs>
      <linearGradient
        id={def.id}
        gradientUnits="objectBoundingBox"
        x1={0.5 - dx / 2}
        y1={0.5 - dy / 2}
        x2={0.5 + dx / 2}
        y2={0.5 + dy / 2}
      >
        {def.stops.map((s, i) => (
          <stop key={i} offset={s.offset} stopColor={s.color} />
        ))}
      </linearGradient>
    </defs>
  );
}

/** Поворот + зеркало узла одной трансформацией. */
function nodeTransform(node: SceneNode): string {
  const cx = node.x + node.w / 2;
  const cy = node.y + node.h / 2;
  const parts: string[] = [];
  if (node.rotation) parts.push('rotate(' + node.rotation + ' ' + cx + ' ' + cy + ')');
  if (node.skewX || node.skewY) {
    parts.push(
      'translate(' + cx + ' ' + cy + ') skewX(' + (node.skewX ?? 0) + ') skewY(' + (node.skewY ?? 0) + ') translate(' + -cx + ' ' + -cy + ')'
    );
  }
  if (node.flipX || node.flipY) {
    const sx = node.flipX ? -1 : 1;
    const sy = node.flipY ? -1 : 1;
    parts.push('translate(' + cx + ' ' + cy + ') scale(' + sx + ' ' + sy + ') translate(' + -cx + ' ' + -cy + ')');
  }
  return parts.join(' ');
}

/** Клип по фигуре-маске: слой рисуется только внутри неё. */
function MaskClip({ id, node }: { id: string; node: SceneNode }) {
  const clip = 'mask-' + id;
  if (node.type === 'ellipse') {
    return (
      <defs>
        <clipPath id={clip}>
          <ellipse cx={node.x + node.w / 2} cy={node.y + node.h / 2} rx={node.w / 2} ry={node.h / 2} />
        </clipPath>
      </defs>
    );
  }
  if (node.type === 'path') {
    const p = node as SceneNode & { d: string; pathLocal?: boolean };
    const tf =
      p.pathLocal === false
        ? nodeTransform(node)
        : 'translate(' + node.x + ' ' + node.y + ')';
    return (
      <defs>
        <clipPath id={clip}>
          <path d={p.d} transform={tf} />
        </clipPath>
      </defs>
    );
  }
  return (
    <defs>
      <clipPath id={clip}>
        <rect x={node.x} y={node.y} width={node.w} height={node.h} rx={node.radius || 0} />
      </clipPath>
    </defs>
  );
}

/** Слой: своя плотность, режим смешивания и маска. */
function LayerGroup({
  layer,
  nodes,
  maskNode
}: {
  layer: Layer;
  nodes: SceneNode[];
  maskNode?: SceneNode | null;
}) {
  if (!layer.visible || !nodes.length) return null;
  const clipId = 'mask-' + layer.id;
  const style: React.CSSProperties = {
    opacity: layer.opacity,
    mixBlendMode: layer.blend,
    isolation: 'isolate'
  };
  const inner = nodes.map((n) => <ScreenNode key={n.id} node={n} />);
  return (
    <g style={style} clipPath={maskNode ? 'url(#' + clipId + ')' : undefined}>
      {maskNode ? <MaskClip id={layer.id} node={maskNode} /> : null}
      {inner}
    </g>
  );
}

function ScreenNode({ node, backdrop }: { node: SceneNode; backdrop?: SceneNode[] }) {
  const grad = parseGradient(node.fill ?? null, node.id);
  const fill = gradientPaint(grad, node.fill ?? 'none');
  const stroke = node.stroke ?? 'none';
  const sw = node.strokeWidth || 1;
  const tf = nodeTransform(node);
  const op = node.opacity !== 1 ? { opacity: node.opacity } : {};
  const cssFilter = [node.shadow ? 'drop-shadow(' + node.shadow + ')' : '', node.filters ?? '']
    .filter(Boolean)
    .join(' ');
  // Режим смешивания с нижними слоями — multiply/overlay и другие.
  const blendStyle =
    node.blend && node.blend !== 'normal'
      ? ({ mixBlendMode: node.blend } as React.CSSProperties)
      : undefined;
  const style: React.CSSProperties | undefined = cssFilter || blendStyle
    ? { ...(cssFilter ? { filter: cssFilter } : {}), ...(blendStyle ?? {}) }
    : undefined;
  const dash = node.dash ? node.dash : undefined;

  if (node.type === 'group' || node.type === 'frame') {
    const isGlass = (node.glass ?? 0) > 0;
    return (
      <g {...op}>
        {gradientDefs(grad)}
        {isGlass ? <GlassBackdrop node={node} backdrop={backdrop} /> : null}
        {node.type === 'frame' ? (
          <rect
            x={node.x}
            y={node.y}
            width={node.w}
            height={node.h}
            rx={node.radius || 0}
            fill={isGlass ? fill || 'rgba(255,255,255,0.6)' : fill}
            stroke={stroke}
            strokeWidth={sw}
            transform={tf}
          />
        ) : null}
        <g transform={tf}>{node.children.map((c) => (
          <ScreenNode key={c.id} node={c} />
        ))}</g>
      </g>
    );
  }
  if (node.type === 'path') {
    const p = node as SceneNode & { d: string; pathLocal?: boolean };
    const local = p.pathLocal !== false;
    const pathTf = local
      ? 'translate(' + node.x + ' ' + node.y + ')' +
        (node.rotation
          ? ' rotate(' + node.rotation + ' ' + node.w / 2 + ' ' + node.h / 2 + ')'
          : '')
      : tf;
    return (
      <path
        d={p.d}
        fill={fill === 'none' ? 'none' : fill}
        stroke={stroke === 'none' ? 'none' : stroke}
        strokeWidth={sw}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={dash}
        transform={pathTf}
        style={style}
        {...op}
      />
    );
  }
  if (node.type === 'polygon' || node.type === 'star') {
    const d = node.type === 'polygon' ? polygonPath(node) : starPath(node);
    return (
      <path
        d={d}
        fill={fill}
        stroke={stroke}
        strokeWidth={sw}
        strokeLinejoin="round"
        strokeDasharray={dash}
        transform={tf}
        style={style}
        {...op}
      />
    );
  }
  if (node.type === 'ellipse') {
    return (
      <ellipse
        cx={node.x + node.w / 2}
        cy={node.y + node.h / 2}
        rx={node.w / 2}
        ry={node.h / 2}
        fill={fill}
        stroke={stroke}
        strokeWidth={sw}
        strokeDasharray={dash}
        transform={tf}
        style={style}
        {...op}
      />
    );
  }
  if (node.type === 'line') {
    return (
      <g>
        {/* невидимая зона захвата — линию трудно ухватить мышью */}
        <line
          x1={node.x}
          y1={node.y}
          x2={node.x + node.w}
          y2={node.y + node.h}
          stroke="transparent"
          strokeWidth={Math.max(14, sw + 10)}
          transform={tf}
          pointerEvents="stroke"
        />
        <line
          x1={node.x}
          y1={node.y}
          x2={node.x + node.w}
          y2={node.y + node.h}
          stroke={stroke === 'none' ? '#000' : stroke}
          strokeWidth={Math.max(1, sw)}
          strokeDasharray={dash}
          transform={tf}
          style={style}
          {...op}
        />
      </g>
    );
  }
  if (node.type === 'text') {
    const t = node as SceneNode & {
      text: string;
      fontSize: number;
      fontWeight: number;
      fontFamily: string;
      align: string;
      lineHeight: number;
    };
    const anchor = t.align === 'center' ? 'middle' : t.align === 'right' ? 'end' : 'start';
    const tx = t.align === 'center' ? node.x + node.w / 2 : t.align === 'right' ? node.x + node.w : node.x;
    const raw = (node as unknown as { uppercase?: boolean }).uppercase
      ? (t.text || '').toUpperCase()
      : t.text || '';
    const lines = raw.split('\n');
    const lh = t.fontSize * t.lineHeight;
    // Заливка букв фото (pattern) или градиентом части слова (linearGradient в defs).
    const rawImg = (node as SceneNode & { fillImage?: string }).fillImage;
    const imgFill = typeof rawImg === 'string' && rawImg.trim() ? rawImg.trim() : '';
    const photoId = 'txtimg-' + node.id;
    return (
      <g {...op}>
        {gradientDefs(grad)}
        {imgFill ? (
          <defs>
            <pattern
              id={photoId}
              patternUnits="objectBoundingBox"
              patternContentUnits="objectBoundingBox"
              x={0}
              y={0}
              width={1}
              height={1}
            >
              <image href={imgFill} x={0} y={0} width={1} height={1} preserveAspectRatio="xMidYMid slice" />
            </pattern>
          </defs>
        ) : null}
        <text
          x={tx}
          y={node.y + t.fontSize}
          fontFamily={t.fontFamily}
          fontSize={t.fontSize}
          fontWeight={t.fontWeight}
          letterSpacing={(node as unknown as { letterSpacing?: number }).letterSpacing ?? 0}
          textAnchor={anchor}
          fill={imgFill ? 'url(#' + photoId + ')' : fill === 'none' ? '#000' : fill}
          transform={tf}
          style={style}
        >
          {lines.map((ln, i) => (
            <tspan key={i} x={tx} dy={i === 0 ? 0 : lh}>
              {ln}
            </tspan>
          ))}
        </text>
      </g>
    );
  }
  if (node.type === 'image') {
    const im = node as SceneNode & { src: string; fit?: 'cover' | 'contain' };
    if (!im.src) {
      return (
        <rect
          x={node.x}
          y={node.y}
          width={node.w}
          height={node.h}
          rx={node.radius || 0}
          fill="#EEE"
          stroke="#BBB"
          strokeDasharray="4 3"
          transform={tf}
          {...op}
        />
      );
    }
    const z = Math.max(0.1, node.zoom ?? 1);
    const dw = node.w * z;
    const dh = node.h * z;
    const dx = node.x - (dw - node.w) / 2 + (node.offsetX ?? 0);
    const dy = node.y - (dh - node.h) / 2 + (node.offsetY ?? 0);
    const clipId = 'imgclip-' + node.id;
    return (
      <g {...op} transform={tf}>
        {node.radius ? (
          <defs>
            <clipPath id={clipId}>
              <rect x={node.x} y={node.y} width={node.w} height={node.h} rx={node.radius} />
            </clipPath>
          </defs>
        ) : null}
        <image
          href={im.src}
          x={dx}
          y={dy}
          width={dw}
          height={dh}
          preserveAspectRatio={im.fit === 'contain' ? 'xMidYMid meet' : 'xMidYMid slice'}
          clipPath={node.radius ? 'url(#' + clipId + ')' : undefined}
          style={style}
        />
      </g>
    );
  }
  const isGlass = (node.glass ?? 0) > 0;
  return (
    <g {...op}>
      {gradientDefs(grad)}
      {isGlass ? <GlassBackdrop node={node} backdrop={backdrop} /> : null}
      <rect
        x={node.x}
        y={node.y}
        width={node.w}
        height={node.h}
        rx={node.radius || 0}
        fill={isGlass ? fill || 'rgba(255,255,255,0.6)' : fill}
        stroke={stroke}
        strokeWidth={sw}
        transform={tf}
      />
    </g>
  );
}

export default function Canvas() {
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);

  // Сгенерированные шрифты, сохранённые в текстовых узлах, собираем и
  // регистрируем заново (после загрузки проекта или открытия файла).
  useEffect(() => {
    ensureDocFonts(doc);
    for (const sh of doc.sheets ?? []) ensureDocFonts({ nodes: sh.nodes });
  }, [doc]);
  const tool = useEditor((s) => s.tool);
  const viewport = useEditor((s) => s.viewport);
  const setViewport = useEditor((s) => s.setViewport);
  const select = useEditor((s) => s.select);
  const toggleSelect = useEditor((s) => s.toggleSelect);
  const commit = useEditor((s) => s.commit);
  const setTool = useEditor((s) => s.setTool);
  const codeLive = useEditor((s) => s.codeLive);
  const codeViews = useEditor((s) => s.codeViews);

  // Доска и сетка в тёмной теме: светлый фон документа показываем графитом,
  // точки сетки приглушаем. Данные документа при этом не трогаем.
  const uiTheme = useUiTheme();
  const darkBoard = uiTheme === 'dark';
  const boardBg = boardFill(doc.background, uiTheme);
  const gridDot = darkBoard ? '#2c3542' : '#b6bcc7';
  const gridDotMajor = darkBoard ? '#3a4656' : '#98a1af';

  // Лист в режиме кода: страница рисуется как есть, блоки скрыты.
  const sheet = activeSheetOf(doc);
  const sheetCode = sheet?.code && !codeIsEmpty(sheet.code) ? sheet.code : null;
  const codeSrc = useMemo(
    () =>
      sheetCode
        ? withCodeGestureBridge(
            codeDocument(sheetCode, {
              title: sheet?.name ?? 'Макет',
              w: doc.size.w,
              h: doc.size.h,
              background: doc.background
            })
          )
        : '',
    [sheetCode, sheet?.name, doc.size.w, doc.size.h, doc.background]
  );

  // Три адаптива на доске: ПК (ширина листа), планшет 768 и телефон 390 рядом.
  const sheetW = doc.size.w;
  const codeFrames = useMemo(() => {
    if (!sheetCode) return [] as { id: string; label: string; x: number; w: number }[];
    if (codeViews !== 'all') return [{ id: 'desktop', label: '', x: 0, w: sheetW }];
    const tabletX = sheetW + CODE_VIEW_GAP;
    const phoneX = tabletX + CODE_VIEW_WIDTHS.tablet + CODE_VIEW_GAP;
    return [
      { id: 'desktop', label: 'ПК', x: 0, w: sheetW },
      { id: 'tablet', label: 'Планшет', x: tabletX, w: CODE_VIEW_WIDTHS.tablet },
      { id: 'phone', label: 'Телефон', x: phoneX, w: CODE_VIEW_WIDTHS.phone }
    ];
  }, [sheetCode, codeViews, sheetW]);
  const codeStripW = codeFrames.length ? Math.max(...codeFrames.map((f) => f.x + f.w)) : sheetW;

  const svgRef = useRef<SVGSVGElement | null>(null);

  // регистрируем SVG, чтобы агент мог сфотографировать доску
  useEffect(() => {
    registerCanvasSvg(svgRef.current);
    registerCanvasDoc(() => useEditor.getState().doc);
    return () => {
      registerCanvasSvg(null);
      registerCanvasDoc(null);
    };
  }, []);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [guides, setGuides] = useState<GuideState>({ x: [], y: [] });
  const [menu, setMenu] = useState<{ x: number; y: number; nodeId?: string } | null>(null);
  const [freshId, setFreshId] = useState<string | null>(null);
  const [editing, setEditing] = useState<{
    id: string;
    value: string;
    left: number;
    top: number;
    width: number;
    fontSize: number;
    color: string;
    fontFamily: string;
    fontWeight: number;
    align: string;
  } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ dist: number; mid: Point; zoom: number; vx: number; vy: number } | null>(null);
  const spaceDown = useRef(false);
  const altHeld = useRef(false);
  const twoFingerTap = useRef<{ count: number; moved: number; at: number }>({ count: 0, moved: 0, at: 0 });
  const codeFrameRef = useRef<HTMLIFrameElement | null>(null);
  const codePan = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
  const codeOffset = useRef<{ off: Point; useScreen: boolean }>({
    off: { x: 0, y: 0 },
    useScreen: false
  });

  const toWorld = useCallback(
    (clientX: number, clientY: number): Point => {
      const rect = svgRef.current!.getBoundingClientRect();
      return {
        x: (clientX - rect.left - viewport.x) / viewport.zoom,
        y: (clientY - rect.top - viewport.y) / viewport.zoom
      };
    },
    [viewport]
  );

  // Пинч: масштаб вокруг мировой точки под начальной серединой пальцев; сдвиг
  // середины двигает холст вместе с зумом. Общий для касаний по SVG и для
  // жестов внутри кодовой страницы (мост шлёт их через postMessage).
  const beginPinch = useCallback((a: Point, b: Point) => {
    const vp = useEditor.getState().viewport;
    gesture.current = {
      dist: Math.hypot(a.x - b.x, a.y - b.y),
      mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      zoom: vp.zoom,
      vx: vp.x,
      vy: vp.y
    };
  }, []);

  const applyPinch = useCallback(
    (a: Point, b: Point) => {
      const g = gesture.current;
      const svg = svgRef.current;
      if (!g || !svg) return;
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const rect = svg.getBoundingClientRect();
      const factor = g.dist > 0 ? dist / g.dist : 1;
      const nextZoom = Math.min(4, Math.max(0.05, g.zoom * factor));
      const wx = (g.mid.x - rect.left - g.vx) / g.zoom;
      const wy = (g.mid.y - rect.top - g.vy) / g.zoom;
      setViewport({
        zoom: nextZoom,
        x: mid.x - rect.left - wx * nextZoom,
        y: mid.y - rect.top - wy * nextZoom
      });
    },
    [setViewport]
  );

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !e.repeat) spaceDown.current = true;
      if (e.key === 'Escape') {
        setMenu(null);
        setEditing(null);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceDown.current = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  // Жесты внутри кодовой страницы («интерактив» включён): iframe получает все
  // касания, мост шлёт их сюда — пинч масштабирует холст, свайп двигает макет,
  // а короткий тап остаётся кликом по странице (его мост не перехватывает).
  useEffect(() => {
    type BridgeTouch = { x: number; y: number; sx?: number; sy?: number };
    const hasScreen = (t: BridgeTouch) =>
      typeof t.sx === 'number' && typeof t.sy === 'number' && isFinite(t.sx) && isFinite(t.sy);
    const onMsg = (ev: MessageEvent) => {
      const frame = codeFrameRef.current;
      if (!frame || !frame.contentWindow || ev.source !== frame.contentWindow) return;
      const d = ev.data as { __panelGesture?: number; kind?: string; touches?: BridgeTouch[] } | null;
      if (!d || d.__panelGesture !== 1 || !Array.isArray(d.touches)) return;
      const r = frame.getBoundingClientRect();
      // Локальные координаты iframe (в них не применён зум) → клиентские.
      const k = frame.offsetWidth > 0 ? r.width / frame.offsetWidth : 1;
      const local = (t: BridgeTouch): Point => ({ x: r.left + t.x * k, y: r.top + t.y * k });
      // Экранные координаты касаний не зависят от CSS-трансформации iframe, поэтому
      // жест считается по ним (иначе пинч ловит свой же зум и «разгоняется»).
      // Сдвиг окна и панелей браузера гасим смещением, замеренным в начале жеста.
      const at = (t: BridgeTouch, off: Point, useScreen: boolean): Point =>
        useScreen && hasScreen(t) ? { x: t.sx! + off.x, y: t.sy! + off.y } : local(t);
      if (d.kind === 'start') {
        const ts = d.touches;
        const useScreen = ts.length > 0 && ts.every(hasScreen);
        const off = { x: 0, y: 0 };
        if (useScreen) {
          let mx = 0;
          let my = 0;
          let lx = 0;
          let ly = 0;
          for (const t of ts) {
            mx += t.sx!;
            my += t.sy!;
            const p = local(t);
            lx += p.x;
            ly += p.y;
          }
          off.x = lx / ts.length - mx / ts.length;
          off.y = ly / ts.length - my / ts.length;
        }
        codeOffset.current = { off, useScreen };
        if (ts.length >= 2) {
          codePan.current = null;
          setDrag(null);
          beginPinch(at(ts[0], off, useScreen), at(ts[1], off, useScreen));
        } else if (ts.length === 1) {
          const p = at(ts[0], off, useScreen);
          const vp = useEditor.getState().viewport;
          gesture.current = null;
          codePan.current = { x: p.x, y: p.y, vx: vp.x, vy: vp.y };
        }
        return;
      }
      const { off, useScreen } = codeOffset.current;
      if (d.kind === 'move') {
        if (d.touches.length >= 2 && gesture.current) {
          applyPinch(at(d.touches[0], off, useScreen), at(d.touches[1], off, useScreen));
        } else if (d.touches.length === 1 && codePan.current) {
          const p = at(d.touches[0], off, useScreen);
          setViewport({
            x: codePan.current.vx + (p.x - codePan.current.x),
            y: codePan.current.vy + (p.y - codePan.current.y)
          });
        }
        return;
      }
      if (d.kind === 'end') {
        gesture.current = null;
        codePan.current = null;
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [applyPinch, beginPinch, setViewport]);

  const selectedNodes = useMemo(
    () => doc.nodes.filter((n) => selection.includes(n.id)),
    [doc.nodes, selection]
  );
  const bounds = useMemo(() => unionBounds(selectedNodes), [selectedNodes]);

  // Единый выделенный узел: границы в его собственной (неповёрнутой) системе
  const solo = selection.length === 1 ? selectedNodes[0] ?? null : null;
  const soloBounds = useMemo(() => (solo ? nodeBounds(solo) : null), [solo]);
  const soloRot = solo?.rotation ?? 0;
  const handlePoints = useMemo(() => {
    if (!solo || !soloBounds) return [];
    const cx = soloBounds.x + soloBounds.w / 2;
    const cy = soloBounds.y + soloBounds.h / 2;
    const rad = (soloRot * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    return resizeHandles(solo).map((h) => {
      const dx = h.x - cx;
      const dy = h.y - cy;
      return { ...h, x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
    });
  }, [solo, soloBounds, soloRot]);

  const previewDoc = useMemo(() => {
    if (!drag) return doc;
    if (drag.kind === 'draw') {
      const type = (drag.nodeType || 'rect') as SceneNode['type'];
      if (type === 'line') {
        // линия рисуется от точки старта в сторону курсора, без нормализации
        const node = makeNode(type, {
          x: drag.start.x,
          y: drag.start.y,
          w: drag.cur.x - drag.start.x,
          h: drag.cur.y - drag.start.y
        } as Partial<SceneNode>);
        return { ...doc, nodes: [...doc.nodes, node] };
      }
      const x = Math.min(drag.start.x, drag.cur.x);
      const y = Math.min(drag.start.y, drag.cur.y);
      const w = Math.abs(drag.cur.x - drag.start.x);
      const h = Math.abs(drag.cur.y - drag.start.y);
      const node = makeNode(type, { x, y, w: Math.max(1, w), h: Math.max(1, h) } as Partial<SceneNode>);
      return { ...doc, nodes: [...doc.nodes, node] };
    }
    if (drag.kind === 'move' && drag.origPositions) {
      const dx = drag.dx ?? 0;
      const dy = drag.dy ?? 0;
      return {
        ...doc,
        nodes: doc.nodes.map((n) => {
          const o = drag.origPositions![n.id];
          if (!o) return n;
          const moved: SceneNode = { ...n, x: o.x + dx, y: o.y + dy };
          if (n.type === 'frame' || n.type === 'group') {
            (moved as SceneNode & { children: SceneNode[] }).children = n.children.map((c) => ({
              ...c,
              x: c.x + dx,
              y: c.y + dy
            }));
          }
          return moved;
        })
      };
    }
    if (drag.kind === 'resize' && drag.nodeId && drag.orig) {
      const rect = resizeRect(drag.orig, drag.handle!, drag.cur.x - drag.start.x, drag.cur.y - drag.start.y, {
        keepAspect: false,
        rotation: drag.rot || 0
      });
      return {
        ...doc,
        nodes: doc.nodes.map((n) => (n.id === drag.nodeId ? resizeNode(n, rect, drag.orig!) : n))
      };
    }
    if (drag.kind === 'rotate' && drag.nodeId) {
      const node = doc.nodes.find((n) => n.id === drag.nodeId);
      if (!node) return doc;
      const rot = rotationFromPoint(node, drag.cur);
      return { ...doc, nodes: doc.nodes.map((n) => (n.id === drag.nodeId ? { ...n, rotation: Math.round(rot) } : n)) };
    }
    return doc;
  }, [doc, drag]);

  // В режиме кода блоки не рисуем — их место занимает страница из кода.
  const shownDoc = sheetCode ? { ...previewDoc, nodes: [] as SceneNode[] } : previewDoc;

  const startMove = (e: React.PointerEvent, node: SceneNode) => {
    // Shift+клик добавляет элемент к выделению, Shift+клик по выбранному — убирает
    const wasSelected = selection.includes(node.id);
    const ids = e.shiftKey
      ? wasSelected
        ? selection
        : Array.from(new Set([...selection, node.id]))
      : wasSelected
        ? selection
        : [node.id];
    const positions: Record<string, { x: number; y: number }> = {};
    for (const n of doc.nodes) if (ids.includes(n.id)) positions[n.id] = { x: n.x, y: n.y };
    if (e.shiftKey && !wasSelected) select(ids);
    setDrag({
      kind: 'move',
      start: toWorld(e.clientX, e.clientY),
      cur: toWorld(e.clientX, e.clientY),
      origPositions: positions,
      toggleOnTap: !e.shiftKey && ids.length === 1 && wasSelected,
      shiftRemove: e.shiftKey && wasSelected,
      dx: 0,
      dy: 0
    });
  };

  const onNodePointerDown = (e: React.PointerEvent, node: SceneNode) => {
    if (tool !== 'select' || spaceDown.current || e.button === 1) return;
    e.stopPropagation();
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      setDrag(null);
      const [a, b] = [...pointers.current.values()];
      beginPinch(a, b);
      return;
    }
    const additive = e.shiftKey || e.metaKey || e.ctrlKey;
    if (!selection.includes(node.id)) {
      toggleSelect(node.id, additive);
    } else if (additive) {
      toggleSelect(node.id, true);
      return;
    }
    startMove(e, node);
  };

  const onBackgroundPointerDown = (e: React.PointerEvent) => {
    setMenu(null);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      setDrag(null);
      const [a, b] = [...pointers.current.values()];
      beginPinch(a, b);
      return;
    }
    const p = toWorld(e.clientX, e.clientY);
    if (spaceDown.current || tool === 'hand' || e.button === 1) {
      setDrag({
        kind: 'pan',
        start: p,
        cur: p,
        panStart: { x: e.clientX, y: e.clientY, vx: viewport.x, vy: viewport.y }
      });
      return;
    }
    if (tool === 'brush') {
      brushPoints.current = [p];
      setDrag({ kind: 'brush', start: p, cur: p });
      return;
    }
    if (tool !== 'select') {
      setDrag({ kind: 'draw', start: p, cur: p, nodeType: tool });
      return;
    }
    // По умолчанию перетаскивание = перемещение холста.
    // Выделение рамкой — по Ctrl/Cmd (или Shift).
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      select([]);
      setDrag({ kind: 'marquee', start: p, cur: p });
      return;
    }
    setDrag({
      kind: 'pan',
      start: p,
      cur: p,
      panStart: { x: e.clientX, y: e.clientY, vx: viewport.x, vy: viewport.y }
    });
  };

  const onPointerMove = (e: React.PointerEvent) => {
    altHeld.current = e.altKey;
    if (pointers.current.has(e.pointerId)) {
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      twoFingerTap.current.moved += 1;
    }
    if (pointers.current.size === 2 && gesture.current) {
      const [a, b] = [...pointers.current.values()];
      applyPinch(a, b);
      return;
    }
    if (!drag) return;

    if (drag.kind === 'pan' && drag.panStart) {
      setViewport({
        x: drag.panStart.vx + (e.clientX - drag.panStart.x),
        y: drag.panStart.vy + (e.clientY - drag.panStart.y)
      });
      return;
    }

    const p = toWorld(e.clientX, e.clientY);
    if (drag.kind === 'brush') {
      brushPoints.current.push(p);
      setDrag({ ...drag, cur: p });
      return;
    }
    if (drag.kind === 'move') {
      let dx = p.x - drag.start.x;
      let dy = p.y - drag.start.y;
      if (e.shiftKey) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      const ids = Object.keys(drag.origPositions ?? {});
      const moving = unionBounds(
        doc.nodes.filter((n) => ids.includes(n.id)).map((n) => {
          const o = drag.origPositions![n.id];
          return { ...n, x: o.x + dx, y: o.y + dy } as SceneNode;
        })
      );
      if (moving) {
        const targets = snapTargets(doc.nodes, ids);
        const snap = snapMove(moving, targets, 6 / viewport.zoom);
        dx += snap.dx;
        dy += snap.dy;
        setGuides({ x: snap.guidesX, y: snap.guidesY });
      }
      setDrag({ ...drag, cur: p, dx, dy });
      return;
    }
    setDrag({ ...drag, cur: p });
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const wasTwo = pointers.current.size >= 2;
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) gesture.current = null;

    if (wasTwo && twoFingerTap.current.count >= 2 && twoFingerTap.current.moved < 8) {
      twoFingerTap.current = { count: 0, moved: 0, at: Date.now() };
      useEditor.getState().undo();
      setDrag(null);
      return;
    }
    if (!drag) return;
    const p = toWorld(e.clientX, e.clientY);

    if (drag.kind === 'pan') {
      const moved =
        drag.panStart &&
        (Math.abs(e.clientX - drag.panStart.x) > 3 || Math.abs(e.clientY - drag.panStart.y) > 3);
      if (!moved) select([]);
      setDrag(null);
      return;
    }
    if (drag.kind === 'brush') {
      const strokes = buildStrokes(brushPoints.current, brushType, brushSize, {
        color: brushColor,
        opacity: brushOpacity,
        sizeProfile: { start: brushPress[0], mid: brushPress[1], end: brushPress[2] },
        opacityProfile: brushOpacityRamp,
        edgeSoftness: brushSoftness,
        curvature: brushCurve,
        wobble: brushWobble,
        blend: brushBlend === 'normal' ? undefined : brushBlend,
        layerId: brushLayer || undefined
      });
      let next = doc;
      const created: string[] = [];
      for (const st of strokes) {
        const node = makeNode('path', {
          x: st.x,
          y: st.y,
          w: st.w,
          h: st.h,
          name: 'Мазок · ' + brushType
        } as Partial<SceneNode>);
        Object.assign(node, {
          type: 'path',
          d: shiftPath(st.d, -st.x, -st.y),
          pathLocal: true,
          stroke: st.fill ? null : brushColor,
          strokeWidth: st.strokeWidth,
          fill: st.fill ? (st.paint ?? brushColor) : null,
          opacity: st.opacity,
          dash: st.dash,
          filters: st.filter,
          blend: brushBlend === 'normal' ? undefined : brushBlend,
          layerId: brushLayer || undefined
        });
        next = { ...next, nodes: [...next.nodes, node] };
        created.push(node.id);
      }
      if (created.length) {
        commit(next, 'brush');
        select(created);
      }
      brushPoints.current = [];
      setDrag(null);
      setGuides({ x: [], y: [] });
      return;
    }
    if (drag.kind === 'draw') {
      const type = (drag.nodeType || 'rect') as SceneNode['type'];
      if (type === 'line') {
        const w = p.x - drag.start.x;
        const h = p.y - drag.start.y;
        if (Math.abs(w) > 3 || Math.abs(h) > 3) {
          const node = makeNode(type, {
            x: drag.start.x,
            y: drag.start.y,
            w,
            h
          } as Partial<SceneNode>);
          commit({ ...doc, nodes: [...doc.nodes, node] }, 'add ' + type);
          select([node.id]);
          setFreshId(node.id);
          window.setTimeout(() => setFreshId((id) => (id === node.id ? null : id)), 420);
        }
        setTool('select');
        setDrag(null);
        setGuides({ x: [], y: [] });
        return;
      }
      const x = Math.min(drag.start.x, p.x);
      const y = Math.min(drag.start.y, p.y);
      const w = Math.abs(p.x - drag.start.x);
      const h = Math.abs(p.y - drag.start.y);
      if (w > 3 || h > 3) {
        const node = makeNode(type, { x, y, w, h } as Partial<SceneNode>);
        if (type === 'text') Object.assign(node, { text: 'Текст', w: Math.max(120, w), h: 40 });
        commit({ ...doc, nodes: [...doc.nodes, node] }, 'add ' + type);
        select([node.id]);
        setFreshId(node.id);
        window.setTimeout(() => setFreshId((id) => (id === node.id ? null : id)), 420);
      }
      setTool('select');
    } else if (drag.kind === 'move' && drag.origPositions) {
      const dx = drag.dx ?? 0;
      const dy = drag.dy ?? 0;
      const moved = Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5;
      if (!moved && e.shiftKey) {
        // Shift+клик без движения: убрать элемент, если он уже был выбран
        if (drag.shiftRemove) {
          const target = drag.origPositions ? Object.keys(drag.origPositions)[0] : null;
          if (target) select(selection.filter((id) => id !== target));
        }
        setDrag(null);
        return;
      }
      if (!moved && drag.toggleOnTap) {
        // повторный тап по уже выбранному узлу — открепить
        select([]);
        setDrag(null);
        return;
      }
      const alt = e.altKey || altHeld.current;
      if (!moved && alt) {
        // alt+click без движения: выбрать узел внутри контейнера
        const ids = Object.keys(drag.origPositions);
        const target = ids[ids.length - 1];
        const parent = findParent(doc, target);
        const container = parent.parent as (SceneNode & { children?: SceneNode[] }) | null;
        const child = container?.children?.find((c) => c.type !== 'group');
        if (child) select([child.id]);
      } else if (moved) {
        if (alt) {
          // alt+drag: дублируем вместо перемещения
          let next = doc;
          const created: string[] = [];
          for (const id of Object.keys(drag.origPositions)) {
            const res = duplicateNode(next, id, 0);
            if (!res) continue;
            next = res.doc;
            const node = next.nodes.find((n) => n.id === res.id);
            if (node) {
              node.x += dx;
              node.y += dy;
              if (node.type === 'frame' || node.type === 'group') {
                (node as SceneNode & { children: SceneNode[] }).children = node.children.map((c) => ({
                  ...c,
                  x: c.x + dx,
                  y: c.y + dy
                }));
              }
            }
            created.push(res.id);
          }
          commit(next, 'duplicate');
          select(created);
        } else {
          const nodes = doc.nodes.map((n) => {
            const o = drag.origPositions![n.id];
            if (!o) return n;
            const moved: SceneNode = { ...n, x: o.x + dx, y: o.y + dy };
            if (n.type === 'frame' || n.type === 'group') {
              (moved as SceneNode & { children: SceneNode[] }).children = n.children.map((c) => ({
                ...c,
                x: c.x + dx,
                y: c.y + dy
              }));
            }
            return moved;
          });
          commit({ ...doc, nodes }, 'move');
        }
      }
    } else if (drag.kind === 'marquee') {
      const r: Rect = {
        x: Math.min(drag.start.x, p.x),
        y: Math.min(drag.start.y, p.y),
        w: Math.abs(p.x - drag.start.x),
        h: Math.abs(p.y - drag.start.y)
      };
      if (r.w > 3 && r.h > 3) {
        const ids = doc.nodes
          .filter((n) => {
            const b = unionBounds([n]);
            if (!b) return false;
            return b.x < r.x + r.w && b.x + b.w > r.x && b.y < r.y + r.h && b.y + b.h > r.y;
          })
          .map((n) => n.id);
        select(ids);
      }
    } else if (drag.kind === 'resize' && drag.nodeId && drag.orig) {
      const rect = resizeRect(drag.orig, drag.handle!, p.x - drag.start.x, p.y - drag.start.y, {
        keepAspect: e.shiftKey,
        rotation: drag.rot || 0
      });
      commit(
        {
          ...doc,
          nodes: doc.nodes.map((n) => (n.id === drag.nodeId ? resizeNode(n, rect, drag.orig!) : n))
        },
        'resize'
      );
    } else if (drag.kind === 'rotate' && drag.nodeId) {
      const node = doc.nodes.find((n) => n.id === drag.nodeId);
      if (node) {
        const rot = rotationFromPoint(node, p, nodeBounds(node));
        commit(
          { ...doc, nodes: doc.nodes.map((n) => (n.id === drag.nodeId ? { ...n, rotation: Math.round(rot) } : n)) },
          'rotate'
        );
      }
    }
    setDrag(null);
    setGuides({ x: [], y: [] });
  };

  const onWheel = (e: React.WheelEvent) => {
    const rect = svgRef.current!.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) {
      const factor = Math.exp(-e.deltaY * 0.0015);
      const nextZoom = Math.min(4, Math.max(0.05, viewport.zoom * factor));
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      const wx = (cx - viewport.x) / viewport.zoom;
      const wy = (cy - viewport.y) / viewport.zoom;
      setViewport({ zoom: nextZoom, x: cx - wx * nextZoom, y: cy - wy * nextZoom });
    } else if (e.shiftKey) {
      setViewport({ x: viewport.x - e.deltaY, y: viewport.y });
    } else {
      setViewport({ x: viewport.x - e.deltaX, y: viewport.y - e.deltaY });
    }
  };

  const onHandlePointerDown = (
    e: React.PointerEvent,
    handle: HandleId,
    node: SceneNode,
    hp?: { x: number; y: number }
  ) => {
    e.stopPropagation();
    const p = toWorld(e.clientX, e.clientY);
    if (handle === 'rotate') {
      setDrag({ kind: 'rotate', start: p, cur: p, nodeId: node.id });
    } else {
      const anchor = hp ? { x: hp.x, y: hp.y } : p;
      setDrag({
        kind: 'resize',
        start: anchor,
        cur: anchor,
        nodeId: node.id,
        handle,
        orig: nodeBounds(node),
        rot: node.rotation || 0
      });
    }
  };

  const onContextMenu = (e: React.MouseEvent, node?: SceneNode) => {
    e.preventDefault();
    e.stopPropagation();
    const rect = wrapRef.current!.getBoundingClientRect();
    setMenu({ x: e.clientX - rect.left, y: e.clientY - rect.top, nodeId: node?.id });
  };

  // Вставка картинки из системного буфера обмена
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      // Вставка в поле ввода (например, в чат агента) — не наша забота:
      // там картинка становится вложением сообщения, а не объектом на холсте.
      if (e.defaultPrevented) return;
      const el = e.target as HTMLElement | null;
      if (el && typeof el.closest === 'function' && el.closest('textarea, input, [contenteditable="true"]')) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (!item.type.startsWith('image/')) continue;
        const file = item.getAsFile();
        if (!file) continue;
        e.preventDefault();
        void (async () => {
          const src = await new Promise<string>((resolve, reject) => {
            const fr = new FileReader();
            fr.onload = () => resolve(String(fr.result));
            fr.onerror = () => reject(fr.error);
            fr.readAsDataURL(file);
          });
          const size = await fitImage(src);
          const cur = useEditor.getState().doc;
          const cx = (window.innerWidth / 2 - viewport.x) / viewport.zoom;
          const cy = (window.innerHeight / 2 - viewport.y) / viewport.zoom;
          const node = makeNode('image', {
            x: cx - size.w / 2,
            y: cy - size.h / 2,
            w: size.w,
            h: size.h,
            name: file.name || 'Изображение'
          } as Partial<SceneNode>);
          (node as unknown as { src: string }).src = src;
          commit({ ...cur, nodes: [...cur.nodes, node] }, 'paste image');
          select([node.id]);
        })();
        return;
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [viewport.x, viewport.y, viewport.zoom, commit, select]);

  // Кисть: точки штриха и стиль
  const [brushType, setBrushType] = useState<BrushType>('pen');
  const [brushSize, setBrushSize] = useState(6);
  const [brushColor, setBrushColor] = useState('#14161A');
  const [brushOpacity, setBrushOpacity] = useState(1);
  // Нажим кисти: толщина в начале, середине и конце мазка.
  const [brushPress, setBrushPress] = useState<[number, number, number]>([1, 1, 1]);
  // Растушёвка края, прогиб и блуждание траектории.
  const [brushSoftness, setBrushSoftness] = useState(0);
  const [brushCurve, setBrushCurve] = useState(0);
  const [brushWobble, setBrushWobble] = useState(0);
  // Прозрачность вдоль мазка: false — ровная, true — градиент.
  const [brushRamp, setBrushRamp] = useState(false);
  const [brushBlend, setBrushBlend] = useState<BlendMode>('normal');
  const [brushLayer, setBrushLayer] = useState('');
  const brushOpacityRamp = brushRamp
    ? { start: Math.max(0.05, brushOpacity * 0.35), end: brushOpacity }
    : undefined;
  const brushPoints = useRef<Point[]>([]);

  const zoomToFit = useCallback(() => {
    const rect = svgRef.current!.getBoundingClientRect();
    const b = unionBounds(doc.nodes);
    const target = sheetCode
      ? { x: 0, y: 0, w: codeStripW, h: doc.size.h }
      : b ?? { x: 0, y: 0, w: doc.size.w, h: doc.size.h };
    const zoom = Math.min(
      (rect.width - 80) / Math.max(1, target.w),
      (rect.height - 80) / Math.max(1, target.h),
      2
    );
    setViewport({
      zoom: Math.max(0.05, zoom),
      x: (rect.width - target.w * zoom) / 2 - target.x * zoom,
      y: (rect.height - target.h * zoom) / 2 - target.y * zoom
    });
  }, [doc.nodes, doc.size, setViewport, sheetCode, codeStripW]);

  // Кодовый лист открыли (или переключили вид) — сразу вписываем в экран все три адаптива.
  const codeFitKey = useRef('');
  useEffect(() => {
    if (!sheetCode) return;
    const key = (sheet?.id ?? 'sheet') + ':' + codeViews;
    if (codeFitKey.current === key) return;
    const svg = svgRef.current;
    if (!svg) return;
    codeFitKey.current = key;
    const rect = svg.getBoundingClientRect();
    // На узком экране (телефон) оставляем 100%: три вида рядом туда не влезут.
    if (rect.width < 900 || rect.height < 200) return;
    const targetW = codeViews === 'all' ? codeStripW : doc.size.w;
    const targetH = doc.size.h;
    const zoom = Math.max(
      0.05,
      Math.min(
        (rect.width - 80) / Math.max(1, targetW),
        (rect.height - 96) / Math.max(1, targetH),
        1.5
      )
    );
    setViewport({
      zoom,
      x: (rect.width - targetW * zoom) / 2,
      y: Math.max(52, (rect.height - targetH * zoom) / 2)
    });
  }, [sheetCode, sheet?.id, codeViews, codeStripW, doc.size.w, doc.size.h, setViewport]);

  const startTextEdit = (node: SceneNode) => {
    const t = node as SceneNode & { text: string; fontSize: number; fontFamily: string; fontWeight: number; align: string };
    setEditing({
      id: node.id,
      value: t.text ?? '',
      left: node.x * viewport.zoom + viewport.x,
      top: node.y * viewport.zoom + viewport.y,
      width: Math.max(60, node.w * viewport.zoom),
      fontSize: Math.max(10, t.fontSize * viewport.zoom),
      color: node.fill ?? '#111111',
      fontFamily: t.fontFamily,
      fontWeight: t.fontWeight,
      align: t.align
    });
    select([node.id]);
  };

  const commitText = () => {
    if (!editing) return;
    commit(updateNode(doc, editing.id, { text: editing.value } as unknown as Partial<SceneNode>), 'text');
    setEditing(null);
  };

  const zoom = viewport.zoom;
  const marquee =
    drag?.kind === 'marquee'
      ? {
          x: Math.min(drag.start.x, drag.cur.x),
          y: Math.min(drag.start.y, drag.cur.y),
          w: Math.abs(drag.cur.x - drag.start.x),
          h: Math.abs(drag.cur.y - drag.start.y)
        }
      : null;

  const menuNode = menu?.nodeId ? doc.nodes.find((n) => n.id === menu.nodeId) : undefined;

  const runMenuAction = (action: string) => {
    if (!menuNode) return;
    const id = menuNode.id;
    if (action === 'duplicate') {
      const res = duplicateNode(doc, id, 16);
      if (res) {
        commit(res.doc, 'duplicate');
        select([res.id]);
      }
    }
    if (action === 'delete') {
      commit(removeNode(doc, id), 'delete');
      select([]);
    }
    if (action === 'front') {
      const node = doc.nodes.find((n) => n.id === id);
      if (node) commit({ ...doc, nodes: [...doc.nodes.filter((n) => n.id !== id), node] }, 'order');
    }
    if (action === 'back') {
      const node = doc.nodes.find((n) => n.id === id);
      if (node) commit({ ...doc, nodes: [node, ...doc.nodes.filter((n) => n.id !== id)] }, 'order');
    }
    if (action === 'lock') {
      commit(updateNode(doc, id, { locked: !menuNode.locked }), 'lock');
    }
    if (action === 'hide') {
      commit(updateNode(doc, id, { visible: !menuNode.visible }), 'visibility');
    }
    if (action === 'edit') {
      startTextEdit(menuNode);
    }
    setMenu(null);
  };

  return (
    <div className="canvas-wrap" ref={wrapRef}>
      <svg
        ref={svgRef}
        className={'canvas' + (tool === 'hand' || spaceDown.current ? ' panning' : '')}
        onPointerDown={onBackgroundPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
        onDoubleClick={(e) => {
          if ((e.target as Element).closest('[data-node]')) return;
          zoomToFit();
        }}
        onContextMenu={(e) => onContextMenu(e)}
      >
        <defs>
          {/* Сетка живёт в координатах холста: не едет при зуме и панораме */}
          <pattern id="grid" width="24" height="24" patternUnits="userSpaceOnUse">
            <circle cx="1.2" cy="1.2" r="1.2" fill={gridDot} />
          </pattern>
          <pattern id="gridMajor" width="120" height="120" patternUnits="userSpaceOnUse">
            <circle cx="1.8" cy="1.8" r="1.8" fill={gridDotMajor} />
          </pattern>
        </defs>
        <rect data-board-bg={boardBg} width="100%" height="100%" fill={boardBg} />
        <g transform={'translate(' + viewport.x + ',' + viewport.y + ') scale(' + zoom + ')'}>
          <rect x={-20000} y={-20000} width={40000} height={40000} fill="url(#grid)" />
          <rect x={-20000} y={-20000} width={40000} height={40000} fill="url(#gridMajor)" />
          {(() => {
            // Узлы без слоя рисуем как раньше, узлы слоёв — отдельными группами.
            const layers = shownDoc.layers ?? [];
            const inLayer = new Set<string>();
            const plain: SceneNode[] = [];
            const byLayer = new Map<string, SceneNode[]>();
            // Узел-маска — не картинка, а только граница слоя: сам он не рисуется.
            const maskIds = new Set(layers.map((l) => l.maskId).filter(Boolean) as string[]);
            for (const n of shownDoc.nodes) {
              if (maskIds.has(n.id)) continue;
              if (n.layerId && layers.some((l) => l.id === n.layerId)) {
                inLayer.add(n.id);
                const arr = byLayer.get(n.layerId) ?? [];
                arr.push(n);
                byLayer.set(n.layerId, arr);
              } else {
                plain.push(n);
              }
            }
            const renderNode = (n: SceneNode) => (
              <g
                key={n.id}
                className={n.id === freshId ? 'node-pop' : undefined}
                data-node={n.id}
                onPointerDown={(e) => onNodePointerDown(e, n)}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (n.type === 'text') {
                    startTextEdit(n);
                    return;
                  }
                  if (n.type === 'frame' || n.type === 'group') {
                    const kids = (n as SceneNode & { children?: SceneNode[] }).children ?? [];
                    const p = toWorld(e.clientX, e.clientY);
                    for (let i = kids.length - 1; i >= 0; i--) {
                      if (hitTestNode(kids[i], p)) {
                        select([kids[i].id]);
                        return;
                      }
                    }
                  }
                }}
                onContextMenu={(e) => onContextMenu(e, n)}
                style={{ cursor: tool === 'select' ? 'move' : 'crosshair' }}
              >
                <ScreenNode node={n} backdrop={shownDoc.nodes.filter((b) => b.id !== n.id)} />
              </g>
            );
            return (
              <>
                {plain.map(renderNode)}
                {layers.map((layer) => {
                  const nodes = byLayer.get(layer.id) ?? [];
                  const maskNode = layer.maskId
                    ? shownDoc.nodes.find((m) => m.id === layer.maskId)
                    : undefined;
                  return (
                    <LayerGroup key={layer.id} layer={layer} nodes={nodes} maskNode={maskNode} />
                  );
                })}
              </>
            );
          })()}
          {guides.x.map((gx, i) => (
            <line key={'gx' + i} x1={gx} y1={-2000} x2={gx} y2={8000} stroke="#E5484D" strokeWidth={1 / zoom} />
          ))}
          {guides.y.map((gy, i) => (
            <line key={'gy' + i} x1={-2000} y1={gy} x2={8000} y2={gy} stroke="#E5484D" strokeWidth={1 / zoom} />
          ))}
        </g>
        {bounds && selection.length > 0 ? (
          <g transform={'translate(' + viewport.x + ',' + viewport.y + ') scale(' + zoom + ')'}>
            <rect
              x={(soloBounds ?? bounds).x}
              y={(soloBounds ?? bounds).y}
              width={(soloBounds ?? bounds).w}
              height={(soloBounds ?? bounds).h}
              fill="none"
              stroke="#ff4d2e"
              strokeWidth={1 / zoom}
              transform={
                solo && soloRot
                  ? 'rotate(' +
                    soloRot +
                    ' ' +
                    (soloBounds!.x + soloBounds!.w / 2) +
                    ' ' +
                    (soloBounds!.y + soloBounds!.h / 2) +
                    ')'
                  : undefined
              }
            />
          </g>
        ) : null}
        {solo ? (
          <g transform={'translate(' + viewport.x + ',' + viewport.y + ') scale(' + zoom + ')'}>
            {handlePoints.map((h) => (
              <g key={h.id} onPointerDown={(e) => onHandlePointerDown(e, h.id, solo, h)}>
                <circle
                  cx={h.x}
                  cy={h.y}
                  r={(h.id === 'rotate' ? 5 : 4) / zoom}
                  fill={h.id === 'rotate' ? '#ffffff' : '#ff4d2e'}
                  stroke="#ff4d2e"
                  strokeWidth={1.5 / zoom}
                />
              </g>
            ))}
          </g>
        ) : null}
        {marquee ? (
          <rect
            x={marquee.x * zoom + viewport.x}
            y={marquee.y * zoom + viewport.y}
            width={marquee.w * zoom}
            height={marquee.h * zoom}
            fill="rgba(255,77,46,0.10)"
            stroke="#ff4d2e"
            strokeDasharray="4 3"
          />
        ) : null}
      </svg>

      {sheetCode
        ? codeFrames.map((v) => (
            <iframe
              key={v.id}
              ref={v.id === 'desktop' ? codeFrameRef : undefined}
              className="code-frame"
              data-view={v.id}
              title={v.label ? 'Код листа — ' + v.label : 'Код листа'}
              sandbox="allow-scripts"
              srcDoc={codeSrc}
              style={{
                left: viewport.x + v.x * zoom,
                top: viewport.y,
                width: v.w,
                height: doc.size.h,
                transform: 'scale(' + zoom + ')',
                transformOrigin: '0 0',
                pointerEvents: codeLive ? 'auto' : 'none'
              }}
            />
          ))
        : null}

      {sheetCode && codeViews === 'all'
        ? codeFrames.map((v) => (
            <div
              key={'label-' + v.id}
              className="code-view-label"
              data-view={v.id}
              style={{ left: viewport.x + v.x * zoom, top: viewport.y - 24 }}
            >
              {v.label} · {v.w} px
            </div>
          ))
        : null}

      {tool === 'brush' ? (
        <div className="brush-bar" onPointerDown={(e) => e.stopPropagation()}>
          {BRUSHES.map((b) => (
            <button
              key={b.id}
              className={'brush-chip' + (brushType === b.id ? ' active' : '')}
              title={b.hint}
              onClick={() => setBrushType(b.id)}
            >
              {b.label}
            </button>
          ))}
          <label className="brush-size" title="Толщина кисти">
            <input
              type="range"
              min={2}
              max={40}
              value={brushSize}
              onChange={(e) => setBrushSize(Number(e.target.value))}
            />
            <span>{brushSize}</span>
          </label>
          <input
            className="brush-color"
            type="color"
            value={brushColor}
            title="Цвет мазка"
            onChange={(e) => setBrushColor(e.target.value)}
          />
          <label className="brush-size" title="Прозрачность">
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={brushOpacity}
              onChange={(e) => setBrushOpacity(Number(e.target.value))}
            />
            <span>{Math.round(brushOpacity * 100)}%</span>
          </label>
          <label className="brush-size" title="Нажим: тонко — раздувается — выдыхается">
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={brushPress[1]}
              onChange={(e) => {
                const mid = Number(e.target.value);
                setBrushPress([Math.min(brushPress[0], mid), mid, Math.min(brushPress[2], mid)]);
              }}
            />
            <span>нажим {Math.round(brushPress[1] * 100)}%</span>
          </label>
          <label className="brush-size" title="Растушёвка края мазка">
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={brushSoftness}
              onChange={(e) => setBrushSoftness(Number(e.target.value))}
            />
            <span>растушёвка {Math.round(brushSoftness * 100)}%</span>
          </label>
          <label className="brush-size" title="Прогиб мазка">
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={brushCurve}
              onChange={(e) => setBrushCurve(Number(e.target.value))}
            />
            <span>изгиб</span>
          </label>
          <label className="brush-size" title="Блуждание траектории мазка">
            <input
              type="range"
              min={0}
              max={12}
              step={1}
              value={brushWobble}
              onChange={(e) => setBrushWobble(Number(e.target.value))}
            />
            <span>неровность</span>
          </label>
          <button
            className={'brush-chip' + (brushRamp ? ' active' : '')}
            title="Прозрачность вдоль мазка: один конец темнее, другой светлее"
            onClick={() => setBrushRamp((v) => !v)}
          >
            растушёвка тона
          </button>
          <select
            className="brush-pick"
            value={brushBlend}
            title="Режим смешивания мазка"
            onChange={(e) => setBrushBlend(e.target.value as BlendMode)}
          >
            {BLEND_MODES.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
          <select
            className="brush-pick"
            value={brushLayer}
            title="Слой, в который ляжет мазок"
            onChange={(e) => setBrushLayer(e.target.value)}
          >
            <option value="">без слоя</option>
            {(doc.layers ?? []).map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      {editing ? (
        <textarea
          className="inline-text"
          autoFocus
          value={editing.value}
          style={{
            left: editing.left,
            top: editing.top,
            width: editing.width,
            minHeight: editing.fontSize * 1.4,
            fontSize: editing.fontSize,
            color: editing.color,
            fontFamily: editing.fontFamily,
            fontWeight: editing.fontWeight,
            textAlign: editing.align as 'left' | 'center' | 'right'
          }}
          onChange={(e) => setEditing({ ...editing, value: e.target.value })}
          onBlur={commitText}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setEditing(null);
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) commitText();
          }}
        />
      ) : null}

      {menu ? (
        <div className="context-menu" style={{ left: menu.x, top: menu.y }} onPointerDown={(e) => e.stopPropagation()}>
          {menuNode ? (
            <>
              <button onClick={() => runMenuAction('edit')}>Редактировать текст</button>
              <button onClick={() => runMenuAction('duplicate')}>Дублировать (Alt+drag)</button>
              <button onClick={() => runMenuAction('front')}>На передний план</button>
              <button onClick={() => runMenuAction('back')}>На задний план</button>
              <button onClick={() => runMenuAction('hide')}>{menuNode.visible ? 'Скрыть' : 'Показать'}</button>
              <button onClick={() => runMenuAction('lock')}>{menuNode.locked ? 'Разблокировать' : 'Заблокировать'}</button>
              <button className="danger" onClick={() => runMenuAction('delete')}>Удалить</button>
            </>
          ) : (
            <>
              <button onClick={() => { zoomToFit(); setMenu(null); }}>Вписать холст</button>
              <button onClick={() => { select(doc.nodes.map((n) => n.id)); setMenu(null); }}>Выделить всё</button>
            </>
          )}
        </div>
      ) : null}

      <SelectionBar doc={doc} selection={selection} commit={commit} onSelect={select} />
      <AgentCursors />
      <ZoomControls onFit={zoomToFit} />
    </div>
  );
}
