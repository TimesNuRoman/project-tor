/**
 * Правдивость инструментов: после мутации отвечаем фактами, а не «ок».
 *
 * Любой инструмент, который меняет доску, читает результат обратно и сообщает
 * реальное состояние: существует ли узел, где он, какого размера и с каким текстом.
 */
import type { Document, SceneNode } from './types';

function round(v: unknown): number {
  return typeof v === 'number' && isFinite(v) ? Math.round(v) : 0;
}

/** Все узлы документа (включая вложенные). */
export function allNodes(doc: Document | null | undefined): SceneNode[] {
  const out: SceneNode[] = [];
  const walk = (nodes: SceneNode[] | undefined): void => {
    for (const n of nodes ?? []) {
      if (!n) continue;
      out.push(n);
      const kids = (n as SceneNode & { children?: SceneNode[] }).children;
      if (Array.isArray(kids)) walk(kids);
    }
  };
  walk(doc?.nodes);
  return out;
}

export function countNodes(doc: Document | null | undefined): number {
  return allNodes(doc).length;
}

/** Находит узел по id в любом месте дерева. */
export function findNodeById(doc: Document | null | undefined, id: string): SceneNode | null {
  if (!doc || !id) return null;
  return allNodes(doc).find((n) => n.id === id) ?? null;
}

/**
 * Фактическое состояние узла после правки — одной строкой.
 * Если узла нет (удалён) — говорит об этом прямо.
 */
export function describeNodeState(doc: Document | null | undefined, id: string): string {
  const n = findNodeById(doc, id);
  if (!n) return 'в доске нет узла ' + id;
  const bits: string[] = [n.id, n.type, '«' + n.name + '»'];
  bits.push(round(n.x) + ',' + round(n.y));
  bits.push(round(n.w) + '×' + round(n.h));
  const t = (n as SceneNode & { text?: unknown }).text;
  if (typeof t === 'string' && t) bits.push('текст «' + t.slice(0, 40) + '»');
  if (typeof n.fill === 'string' && n.fill) bits.push('цвет ' + n.fill);
  if (n.visible === false) bits.push('скрыт');
  return bits.join(', ');
}

/** Сводка по документу: сколько узлов и листов сейчас на доске. */
export function describeDocState(doc: Document | null | undefined): string {
  const nodes = countNodes(doc);
  const sheets = Array.isArray(doc?.sheets) ? doc.sheets.length : 1;
  return 'узлов на листе ' + nodes + ', листов ' + sheets;
}
