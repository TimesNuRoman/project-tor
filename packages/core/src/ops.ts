import type { Document, SceneNode } from './types';
import { isContainer } from './geometry';

export function cloneNode(node: SceneNode): SceneNode {
  return JSON.parse(JSON.stringify(node)) as SceneNode;
}

/** Понятное имя по умолчанию для узла без имени (чтобы агент различал слои в дереве). */
export function autoNodeName(type: string, text?: unknown): string {
  if (type === 'text') {
    const t = typeof text === 'string' ? text.trim().replace(/\s+/g, ' ') : '';
    return t ? t.slice(0, 28) : 'Текст';
  }
  switch (type) {
    case 'rect':
      return 'Прямоугольник';
    case 'ellipse':
      return 'Эллипс';
    case 'frame':
      return 'Фрейм';
    case 'group':
      return 'Группа';
    case 'image':
      return 'Картинка';
    case 'line':
      return 'Линия';
    case 'path':
      return 'Контур';
    case 'polygon':
      return 'Многоугольник';
    case 'star':
      return 'Звезда';
    default:
      return 'Узел';
  }
}

export function cloneDoc(doc: Document): Document {
  return JSON.parse(JSON.stringify(doc)) as Document;
}

/**
 * Глубокая копия узла с новыми id у всего поддерева.
 * Координаты детей сдвигаются на dx/dy вместе с родителем (они хранятся абсолютными).
 */
export function cloneSubtree(node: SceneNode, dx = 0, dy = 0): SceneNode {
  const copy = cloneNode(node);
  const reid = (n: SceneNode): void => {
    n.id = newId();
    n.x += dx;
    n.y += dy;
    if (isContainer(n)) n.children.forEach(reid);
  };
  reid(copy);
  return copy;
}

export function findNode(doc: Document, id: string): SceneNode | null {
  for (const n of doc.nodes) {
    if (n.id === id) return n;
    if (isContainer(n)) {
      const found = findIn(n.children, id);
      if (found) return found;
    }
  }
  return null;
}

export function findIn(nodes: SceneNode[], id: string): SceneNode | null {
  for (const n of nodes) {
    if (n.id === id) return n;
    if (isContainer(n)) {
      const found = findIn(n.children, id);
      if (found) return found;
    }
  }
  return null;
}

export function findParent(
  doc: Document,
  id: string
): { parent: SceneNode | null; list: SceneNode[]; index: number } {
  const direct = doc.nodes.findIndex((n) => n.id === id);
  if (direct >= 0) return { parent: null, list: doc.nodes, index: direct };
  const walk = (nodes: SceneNode[]): { parent: SceneNode | null; list: SceneNode[]; index: number } | null => {
    for (const n of nodes) {
      if (!isContainer(n)) continue;
      const i = n.children.findIndex((c) => c.id === id);
      if (i >= 0) return { parent: n, list: n.children, index: i };
      const deeper = walk(n.children);
      if (deeper) return deeper;
    }
    return null;
  };
  return walk(doc.nodes) ?? { parent: null, list: doc.nodes, index: -1 };
}

/** Replace a node (by id) with a patched copy. Returns a new document. */
export function updateNode(
  doc: Document,
  id: string,
  patch: Partial<SceneNode> | ((n: SceneNode) => Partial<SceneNode>)
): Document {
  const next = cloneDoc(doc);
  const found = findNode(next, id);
  if (!found) return next;
  const p = typeof patch === 'function' ? patch(found) : patch;
  const oldX = found.x;
  const oldY = found.y;
  Object.assign(found, p);
  // Контейнеру поменяли x/y — дети едут вместе с ним (координаты абсолютные).
  if (isContainer(found)) {
    const dx = found.x - oldX;
    const dy = found.y - oldY;
    if (dx || dy) shiftChildren(found.children, dx, dy);
  }
  return next;
}

function shiftChildren(nodes: SceneNode[], dx: number, dy: number): void {
  for (const c of nodes) {
    c.x += dx;
    c.y += dy;
    if (isContainer(c)) shiftChildren(c.children, dx, dy);
  }
}

export function removeNode(doc: Document, id: string): Document {
  const next = cloneDoc(doc);
  const loc = findParent(next, id);
  if (loc.index < 0) return next;
  loc.list.splice(loc.index, 1);
  return next;
}

export function addNode(
  doc: Document,
  node: SceneNode,
  parentId?: string | null,
  index?: number
): Document {
  const next = cloneDoc(doc);
  if (!parentId) {
    if (typeof index === 'number') next.nodes.splice(index, 0, node);
    else next.nodes.push(node);
    return next;
  }
  const parent = findNode(next, parentId);
  if (!parent || !isContainer(parent)) {
    next.nodes.push(node);
    return next;
  }
  const kids = (parent as { children?: SceneNode[] }).children;
  if (!Array.isArray(kids)) {
    next.nodes.push(node);
    return next;
  }
  if (typeof index === 'number') kids.splice(Math.max(0, Math.min(index, kids.length)), 0, node);
  else kids.push(node);
  return next;
}

/** Сдвигает узел; всё поддерево (дети, внуки) едет вместе с ним. */
export function moveNode(doc: Document, id: string, dx: number, dy: number): Document {
  return updateNode(doc, id, (n) => ({ x: n.x + dx, y: n.y + dy }));
}

export function reorder(doc: Document, parentId: string | null, ids: string[]): Document {
  const next = cloneDoc(doc);
  const list = parentId ? (() => {
    const p = findNode(next, parentId);
    return p && isContainer(p) ? p.children : null;
  })() : next.nodes;
  if (!list) return next;
  const map = new Map(list.map((n) => [n.id, n]));
  const ordered = ids.map((i) => map.get(i)).filter((n): n is SceneNode => !!n);
  for (const n of list) if (!ids.includes(n.id)) ordered.push(n);
  list.length = 0;
  list.push(...ordered);
  return next;
}

/** Копирует узел (вместе со всей вложенной структурой) и ставит копию рядом с оригиналом. */
export function duplicateNode(doc: Document, id: string, offset = 12): { doc: Document; id: string } | null {
  const node = findNode(doc, id);
  if (!node) return null;
  const copy = cloneSubtree(node, offset, offset);
  const loc = findParent(doc, id);
  const parentId = loc.parent ? loc.parent.id : null;
  const next = addNode(doc, copy, parentId, loc.index >= 0 ? loc.index + 1 : undefined);
  return { doc: next, id: copy.id };
}

export function parentOf(doc: Document, id: string): string | null {
  const loc = findParent(doc, id);
  return loc.parent ? loc.parent.id : null;
}

let counter = 0;
export function newId(prefix = 'n'): string {
  counter += 1;
  return prefix + '_' + Date.now().toString(36) + '_' + counter.toString(36);
}

export function docStats(doc: Document): { nodes: number; text: number; images: number } {
  let nodes = 0;
  let text = 0;
  let images = 0;
  const walk = (list: SceneNode[]): void => {
    for (const n of list) {
      nodes++;
      if (n.type === 'text') text++;
      if (n.type === 'image') images++;
      if (isContainer(n)) walk(n.children);
    }
  };
  walk(doc.nodes);
  return { nodes, text, images };
}

function removeFromTree(nodes: SceneNode[], id: string): SceneNode | null {
  const i = nodes.findIndex((n) => n.id === id);
  if (i >= 0) return nodes.splice(i, 1)[0];
  for (const n of nodes) {
    if (!isContainer(n)) continue;
    const got = removeFromTree(n.children, id);
    if (got) return got;
  }
  return null;
}

function makeGroup(chosen: SceneNode[], name?: string): SceneNode {
  const minX = Math.min(...chosen.map((n) => n.x));
  const minY = Math.min(...chosen.map((n) => n.y));
  const maxX = Math.max(...chosen.map((n) => n.x + n.w));
  const maxY = Math.max(...chosen.map((n) => n.y + n.h));
  return {
    id: newId('grp'),
    type: 'group',
    name: name ?? 'Группа',
    x: minX,
    y: minY,
    w: maxX - minX,
    h: maxY - minY,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    fill: null,
    stroke: null,
    strokeWidth: 1,
    radius: 0,
    children: chosen
  } as unknown as SceneNode;
}

/**
 * Собирает узлы в группу. Если все узлы лежат внутри одного родителя —
 * группа встаёт туда же (не выдёргивая содержимое на верхний уровень).
 * Иначе узлы переносятся в новую группу верхнего уровня без потери координат.
 */
export function groupNodesAt(baseDoc: Document, ids: string[], name?: string): { doc: Document; id: string } {
  const doc = cloneDoc(baseDoc);
  const unique = [...new Set(ids)];
  const locs = unique
    .map((id) => findParent(doc, id))
    .filter((l) => l.index >= 0 && l.list[l.index]);
  if (locs.length < 2) return { doc: baseDoc, id: '' };
  const keyOf = (l: { parent: SceneNode | null }): string => (l.parent ? l.parent.id : 'root');
  const sameParent = locs.every((l) => keyOf(l) === keyOf(locs[0]));
  if (sameParent) {
    const list: SceneNode[] = locs[0].list;
    const chosenIds = new Set(locs.map((l) => l.list[l.index].id));
    const at = Math.min(...locs.map((l) => l.index));
    const chosen: SceneNode[] = [];
    for (let i = list.length - 1; i >= 0; i--) {
      if (chosenIds.has(list[i].id)) chosen.unshift(list.splice(i, 1)[0]);
    }
    const group = makeGroup(chosen, name);
    list.splice(Math.min(at, list.length), 0, group);
    return { doc, id: group.id };
  }
  const chosen: SceneNode[] = [];
  for (const id of unique) {
    const n = removeFromTree(doc.nodes, id);
    if (n) chosen.push(n);
  }
  if (chosen.length < 2) return { doc: baseDoc, id: '' };
  const group = makeGroup(chosen, name);
  doc.nodes.push(group);
  return { doc, id: group.id };
}

/** Собирает узлы в группу (совместимость: возвращает документ). */
export function groupNodes(doc: Document, ids: string[], name?: string): Document {
  return groupNodesAt(doc, ids, name).doc;
}

/** Поднимает содержимое контейнера на уровень выше. */
export function ungroupNode(doc: Document, id: string): Document {
  const node = findNode(doc, id);
  if (!node || !isContainer(node)) return doc;
  const kids = node.children;
  const index = doc.nodes.findIndex((n) => n.id === id);
  if (index < 0) {
    // вложенный контейнер: раскрываем внутри родителя
    const parent = findParent(doc, id).parent;
    if (!parent || !isContainer(parent)) return doc;
    const next = cloneDoc(doc);
    const p = findNode(next, parent.id);
    if (!p || !isContainer(p)) return doc;
    const i = p.children.findIndex((c) => c.id === id);
    if (i < 0) return doc;
    p.children.splice(i, 1, ...kids);
    return next;
  }
  const next = cloneDoc(doc);
  next.nodes.splice(index, 1, ...kids);
  return next;
}

/** Полностью разбирает контейнер: все вложенные элементы поднимаются наружу. */
export function explodeNode(doc: Document, id: string): Document {
  const node = findNode(doc, id);
  if (!node || !isContainer(node)) return doc;
  const flat: SceneNode[] = [];
  const walk = (nodes: SceneNode[]) => {
    for (const n of nodes) {
      if (isContainer(n)) walk(n.children);
      else flat.push(n);
    }
  };
  walk(node.children);
  const index = doc.nodes.findIndex((n) => n.id === id);
  if (index < 0) {
    const parent = findParent(doc, id).parent;
    if (!parent || !isContainer(parent)) return doc;
    const next = cloneDoc(doc);
    const p = findNode(next, parent.id);
    if (!p || !isContainer(p)) return doc;
    const i = p.children.findIndex((c) => c.id === id);
    if (i < 0) return next;
    p.children.splice(i, 1, ...flat);
    return next;
  }
  const next = cloneDoc(doc);
  next.nodes.splice(index, 1, ...flat);
  return next;
}

/** Снимает все группы в документе — плоская структура. */
export function flattenGroups(doc: Document): Document {
  const flat: SceneNode[] = [];
  const walk = (nodes: SceneNode[], depth: number) => {
    for (const n of nodes) {
      if (isContainer(n) && depth > 0) walk(n.children, depth - 1);
      else if (isContainer(n)) walk(n.children, depth);
      else flat.push(n);
    }
  };
  walk(doc.nodes, 99);
  return { ...doc, nodes: flat };
}
