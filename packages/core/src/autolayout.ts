/**
 * Авто-лейаут: доска сама раскладывает детей контейнера.
 *
 * Без этого агент обязан был вручную считать координаты или писать
 * HTML — отсюда и наезжающий текст. Здесь контейнер-фрейм получает
 * направление, зазор и поля, а движок сам ставит детей на места.
 *
 * Раскладка считается по-настоящему: высота текста берётся из
 * раскладки текста (textLayout), а не «на глаз».
 */
import { layoutText, type MeasureText } from './textLayout';
import type { Document, SceneNode } from './types';

/** Направление авто-лейаута. */
export type LayoutDirection = 'row' | 'column';

/** Как дети выравниваются по поперечной оси. */
export type LayoutAlign = 'start' | 'center' | 'end' | 'stretch';

/** Как дети распределяются по главной оси. */
export type LayoutJustify = 'start' | 'center' | 'end' | 'space-between';

/** Параметры авто-лейаута контейнера. */
export interface AutoLayout {
  direction: LayoutDirection;
  /** Зазор между детьми. */
  gap: number;
  /** Поля контейнера: верх, право, низ, лево. */
  padding: [number, number, number, number];
  /** Выравнивание по поперечной оси. */
  align: LayoutAlign;
  /** Распределение по главной оси. */
  justify: LayoutJustify;
}

export interface AutoLayoutNode {
  layout?: AutoLayout;
  /** Дети, которые раскладывает движок. */
  children?: SceneNode[];
}

/** Есть ли у узла авто-лейаут. */
export function hasAutoLayout(node: SceneNode): boolean {
  return !!(node as unknown as AutoLayoutNode).layout;
}

/** Параметры авто-лейаута узла или null. */
export function autoLayoutOf(node: SceneNode): AutoLayout | null {
  const l = (node as unknown as AutoLayoutNode).layout;
  if (!l || !l.direction) return null;
  return {
    direction: l.direction === 'row' ? 'row' : 'column',
    gap: Number.isFinite(l.gap) ? l.gap : 0,
    padding: Array.isArray(l.padding) && l.padding.length === 4 ? l.padding : [0, 0, 0, 0],
    align: l.align ?? 'start',
    justify: l.justify ?? 'start'
  };
}

/**
 * Высота содержимого узла — с учётом авто-лейаута.
 *
 * Текст меряется по-настоящему (переносы по ширине), поэтому контейнер
 * получает высоту, которая реально вмещает содержимое.
 */
export function measureNodeHeight(
  node: SceneNode,
  availableWidth: number,
  measure?: MeasureText
): number {
  const layout = autoLayoutOf(node);
  const kids = (node as unknown as AutoLayoutNode).children ?? [];
  if (!layout || !kids.length) {
    if (node.type === 'text') {
      const t = node as unknown as {
        text: string;
        fontSize: number;
        fontWeight: number;
        fontFamily: string;
        lineHeight: number;
      };
      return layoutText(t.text ?? '', {
        fontSize: t.fontSize || 16,
        fontWeight: t.fontWeight || 400,
        fontFamily: t.fontFamily || 'Manrope, system-ui, sans-serif',
        lineHeight: t.lineHeight || 1.25,
        width: Math.max(24, node.w),
        measure
      }).height;
    }
    return node.h;
  }

  const [pt, pr, pb, pl] = layout.padding;
  const innerW = Math.max(0, availableWidth - pl - pr);
  if (layout.direction === 'column') {
    let h = 0;
    for (const kid of kids) {
      h += measureNodeHeight(kid, innerW, measure);
      h += layout.gap;
    }
    h = Math.max(0, h - layout.gap);
    return h + pt + pb;
  }
  // Ряд: высота контейнера — самая высокая из детей.
  let maxH = 0;
  for (const kid of kids) {
    maxH = Math.max(maxH, measureNodeHeight(kid, innerW, measure));
  }
  return maxH + pt + pb;
}

/**
 * Раскладывает детей контейнера по авто-лейауту.
 *
 * Возвращает новый узел с пересчитанными координатами детей.
 */
export function layoutContainer(
  node: SceneNode,
  measure?: MeasureText
): SceneNode {
  const layout = autoLayoutOf(node);
  const kids = (node as unknown as AutoLayoutNode).children ?? [];
  if (!layout || !kids.length) return node;

  const [pt, pr, pb, pl] = layout.padding;
  const innerX = node.x + pl;
  const innerY = node.y + pt;
  const innerW = Math.max(0, node.w - pl - pr);
  const innerH = Math.max(0, node.h - pt - pb);

  // Высоты детей: текст меряем по ширине, остальное берём как есть.
  const sizes = kids.map((kid) => {
    const w =
      layout.direction === 'column'
        ? innerW
        : kid.w || innerW;
    return {
      kid,
      w: Math.min(kid.w || innerW, layout.direction === 'column' ? innerW : innerW),
      h: measureNodeHeight(kid, w, measure)
    };
  });

  const out: SceneNode[] = [];
  if (layout.direction === 'column') {
    const totalGap = layout.gap * Math.max(0, sizes.length - 1);
    let contentH = sizes.reduce((acc, s) => acc + s.h, 0) + totalGap;
    let y = innerY;
    const free = Math.max(0, innerH - contentH);
    let extra = 0;
    if (layout.justify === 'center') extra = free / 2;
    else if (layout.justify === 'end') extra = free;
    y += extra;
    for (let i = 0; i < sizes.length; i++) {
      const s = sizes[i];
      const cross = crossOffset(layout.align, innerW, s.w);
      out.push(place(s.kid, innerX + cross, y, s.w, s.h));
      y += s.h + layout.gap;
    }
  } else {
    const totalGap = layout.gap * Math.max(0, sizes.length - 1);
    const used = sizes.reduce((acc, s) => acc + s.w, 0) + totalGap;
    const free = Math.max(0, innerW - used);
    let x = innerX;
    if (layout.justify === 'center') x += free / 2;
    else if (layout.justify === 'end') x += free;
    else if (layout.justify === 'space-between' && sizes.length > 1) {
      const extra = free / (sizes.length - 1);
      for (let i = 0; i < sizes.length; i++) {
        const s = sizes[i];
        const cross = crossOffset(layout.align, innerH, s.h);
        out.push(place(s.kid, x, innerY + cross, s.w, s.h));
        x += s.w + layout.gap + extra;
      }
      return withChildren(node, out);
    }
    for (const s of sizes) {
      const cross = crossOffset(layout.align, innerH, s.h);
      out.push(place(s.kid, x, innerY + cross, s.w, s.h));
      x += s.w + layout.gap;
    }
  }
  return withChildren(node, out);
}

/** Смещение по поперечной оси. */
function crossOffset(align: LayoutAlign, space: number, size: number): number {
  if (align === 'center') return Math.max(0, (space - size) / 2);
  if (align === 'end') return Math.max(0, space - size);
  return 0;
}

/** Ставит узел на место. */
function place(node: SceneNode, x: number, y: number, w: number, h: number): SceneNode {
  const next = { ...node, x, y } as SceneNode;
  if (w > 0) (next as unknown as { w: number }).w = w;
  if (h > 0) (next as unknown as { h: number }).h = h;
  // Дети контейнера тоже едут вместе с ним.
  const kids = (node as unknown as AutoLayoutNode).children;
  if (kids?.length) {
    (next as unknown as AutoLayoutNode).children = kids.map((c) => ({
      ...c,
      x: c.x + (x - node.x),
      y: c.y + (y - node.y)
    }));
  }
  return next;
}

/** Заменяет детей узла. */
function withChildren(node: SceneNode, children: SceneNode[]): SceneNode {
  const next = { ...node } as SceneNode;
  (next as unknown as AutoLayoutNode).children = children;
  return next;
}

/**
 * Раскладывает весь документ: ищет контейнеры с авто-лейаутом
 * и пересчитывает их детей. Идёт сверху вниз.
 */
export function applyAutoLayout(doc: Document, measure?: MeasureText): Document {
  const walk = (nodes: SceneNode[]): SceneNode[] =>
    nodes.map((node) => {
      const kids = (node as unknown as AutoLayoutNode).children;
      if (!kids?.length) return node;
      const withKids = { ...node } as SceneNode;
      (withKids as unknown as AutoLayoutNode).children = walk(kids);
      return layoutContainer(withKids, measure);
    });
  return { ...doc, nodes: walk(doc.nodes) };
}
