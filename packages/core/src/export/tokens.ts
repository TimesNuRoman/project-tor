/**
 * Дизайн-токены макета: цвета, шрифты, радиусы и интервалы.
 * Нужны для выгрузки в разработку и для «общих договорённостей» команды.
 */
import type { Document, SceneNode } from '../types';

export interface DesignTokens {
  colors: { value: string; count: number }[];
  fonts: { family: string; sizes: number[] }[];
  textStyles: { size: number; weight: number; family: string; count: number }[];
  radii: number[];
  spacing: number[];
}

function walk(nodes: SceneNode[] | undefined, out: SceneNode[] = []): SceneNode[] {
  for (const n of nodes ?? []) {
    if (!n) continue;
    out.push(n);
    const kids = (n as SceneNode & { children?: SceneNode[] }).children;
    if (Array.isArray(kids)) walk(kids, out);
  }
  return out;
}

function bump(map: Map<string, number>, key: string): void {
  map.set(key, (map.get(key) ?? 0) + 1);
}

/** Собирает токены из всех узлов документа. */
export function designTokens(doc: Document | null | undefined): DesignTokens {
  const nodes = walk(doc?.nodes);
  const colors = new Map<string, number>();
  const fonts = new Map<string, Set<number>>();
  const styles = new Map<string, { size: number; weight: number; family: string; count: number }>();
  const radii = new Set<number>();
  const spacing = new Set<number>();

  for (const n of nodes) {
    if (typeof n.fill === 'string' && n.fill && !n.fill.startsWith('linear-gradient')) bump(colors, n.fill);
    if (typeof n.stroke === 'string' && n.stroke) bump(colors, n.stroke);
    if (n.radius) radii.add(Math.round(n.radius));
    if (typeof n.x === 'number') {
      const x = Math.round(n.x);
      if (x % 4 === 0) spacing.add(x);
    }
    if (n.type === 'text') {
      const t = n as SceneNode & { fontSize?: number; fontWeight?: number; fontFamily?: string };
      const size = Math.round(t.fontSize ?? 16);
      const weight = Math.round(t.fontWeight ?? 400);
      const family = String(t.fontFamily ?? 'Helvetica');
      const sizes = fonts.get(family) ?? new Set<number>();
      sizes.add(size);
      fonts.set(family, sizes);
      const key = size + '/' + weight + '/' + family;
      const cur = styles.get(key);
      if (cur) cur.count += 1;
      else styles.set(key, { size, weight, family, count: 1 });
    }
  }

  return {
    colors: [...colors.entries()]
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value)),
    fonts: [...fonts.entries()]
      .map(([family, sizes]) => ({ family, sizes: [...sizes].sort((a, b) => a - b) }))
      .sort((a, b) => a.family.localeCompare(b.family)),
    textStyles: [...styles.values()].sort((a, b) => b.count - a.count || a.size - b.size),
    radii: [...radii].sort((a, b) => a - b),
    spacing: [...spacing].sort((a, b) => a - b)
  };
}
