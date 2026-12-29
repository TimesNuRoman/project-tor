import type { Document, SceneNode } from './types';
import { sanitizeNodePatch, toIds, toNum, toStr } from './coerce';
import {
  addNode,
  autoNodeName,
  cloneSubtree,
  findNode,
  findParent,
  groupNodesAt,
  moveNode,
  removeNode,
  reorder,
  ungroupNode,
  updateNode
} from './ops';
import { applyOps, type PanelOp } from './ops-protocol';
import { buildStrokes, type BrushType } from './brush';
import { evalExprStrict } from './expr';
import { pathBBox, shiftPath } from './geometry';
import { addSheet, listSheets, moveNodesToSheet, switchSheet, findSheet } from './sheets';
import { applyGenerateStep, type GenerateStep } from './generator';

const NODE_TYPES = ['rect', 'ellipse', 'line', 'text', 'frame', 'group', 'image', 'path', 'polygon', 'star'];
const TYPE_ALIASES: Record<string, string> = {
  box: 'rect', square: 'rect', rectangle: 'rect', circle: 'ellipse', oval: 'ellipse',
  label: 'text', heading: 'text', title: 'text', paragraph: 'text',
  picture: 'image', photo: 'image', img: 'image', container: 'frame', section: 'frame',
  svg: 'path', vector: 'path', triangle: 'polygon'
};

/** Тип узла из аргумента: алиасы и мусор. null — типа нет, элемент пропускаем. */
function nodeTypeOf(raw: unknown): SceneNode['type'] | null {
  const t = toStr(raw, 'rect').trim().toLowerCase();
  const key = TYPE_ALIASES[t] ?? t;
  return NODE_TYPES.includes(key) ? (key as SceneNode['type']) : null;
}

export interface BatchOp {
  op: string;
  [key: string]: unknown;
}

export interface BatchResult {
  doc: Document;
  /** Что сделал каждый шаг — короткой строкой. */
  log: string[];
}

function idsOf(v: unknown): string[] {
  return toIds(v);
}

function num(v: unknown, fallback = 0): number {
  return toNum(v, fallback);
}

function str(v: unknown, fallback = ''): string {
  return toStr(v, fallback);
}

/**
 * Пакетное применение операций: один вызов — десятки изменений.
 * Операции: add, update, delete, move, duplicate, group, ungroup, align,
 * distribute, spacing, stroke, text, formula, rename, order, sheet, note.
 */
export function applyBatch(doc: Document, ops: BatchOp[]): BatchResult {
  let next = doc;
  const log: string[] = [];

  for (const step of ops) {
    const kind = str(step.op);
    switch (kind) {
      case 'add': {
        const type = nodeTypeOf(step.type);
        if (!type) {
          log.push('добавление пропущено: неизвестный тип «' + str(step.type) + '»');
          break;
        }
        const node = {
          id: str(step.id, 'b_' + Math.random().toString(36).slice(2, 9)),
          type,
          name: str(step.name) || autoNodeName(type, step.text),
          x: num(step.x),
          y: num(step.y),
          w: num(step.w, 100),
          h: num(step.h, 100),
          rotation: num(step.rotation),
          opacity: Math.max(0, Math.min(1, num(step.opacity, 1))),
          visible: true,
          locked: false,
          fill: step.fill === undefined ? null : str(step.fill) || null,
          stroke: step.stroke === undefined ? null : str(step.stroke) || null,
          strokeWidth: num(step.strokeWidth, 1),
          radius: num(step.radius),
          text: str(step.text),
          fontSize: num(step.fontSize, 24),
          fontWeight: num(step.fontWeight, 500),
          fontFamily: str(step.fontFamily, 'Manrope, system-ui, sans-serif'),
          align: str(step.align, 'left'),
          lineHeight: num(step.lineHeight, 1.25),
          src: str(step.src),
          sides: num(step.sides, 6),
          points: num(step.points, 5),
          innerRatio: num(step.innerRatio, 0.45),
          children: []
        } as unknown as SceneNode;
        // Авто-лейаут контейнера: direction, gap, padding, align, justify.
        const layout = step.layout as Record<string, unknown> | undefined;
        if (layout && typeof layout === 'object') {
          (node as unknown as { layout: unknown }).layout = {
            direction: str(layout.direction, 'column') === 'row' ? 'row' : 'column',
            gap: num(layout.gap, 0),
            padding: Array.isArray(layout.padding)
              ? (layout.padding as unknown[]).slice(0, 4).map((x) => num(x, 0))
              : [0, 0, 0, 0],
            align: str(layout.align, 'start'),
            justify: str(layout.justify, 'start')
          };
        }
        const meta = step.cms as Record<string, unknown> | undefined;
        if (meta && typeof meta === 'object' && typeof meta.block === 'string') {
          (node as unknown as { cms: unknown }).cms = { block: meta.block, page: str(meta.page, 'home') };
        }
        next = addNode(next, node, str(step.parentId) || null);
        log.push(
          'добавлен ' + type + ' «' + node.name + '» → ' + node.id +
            ' (' + Math.round(node.x) + ',' + Math.round(node.y) + ' ' + Math.round(node.w) + '×' + Math.round(node.h) + ')'
        );
        break;
      }
      case 'update': {
        const list = idsOf(step.ids ?? step.id);
        const set = sanitizeNodePatch((step.set ?? {}) as Record<string, unknown>);
        const missing: string[] = [];
        for (const id of list) {
          if (!findNode(next, id)) {
            missing.push(id);
            continue;
          }
          next = updateNode(next, id, set as never);
        }
        if (list.length === 1 && typeof step.d === 'string') {
          const d = step.d;
          const b = pathBBox(d);
          next = updateNode(next, list[0], {
            d: shiftPath(d, -b.x, -b.y),
            pathLocal: true,
            x: b.x,
            y: b.y,
            w: Math.max(1, b.w),
            h: Math.max(1, b.h)
          } as never);
        }
        log.push(
          'обновлено узлов: ' + (list.length - missing.length) +
            (list.length && !missing.length ? ' (' + list.slice(0, 8).join(', ') + (list.length > 8 ? '…' : '') + ')' : '') +
            (missing.length ? '; не найдено: ' + missing.join(', ') : '')
        );
        break;
      }
      case 'delete': {
        const list = idsOf(step.ids ?? step.id);
        const missing: string[] = [];
        let removed = 0;
        for (const id of list) {
          if (!findNode(next, id)) {
            missing.push(id);
            continue;
          }
          next = removeNode(next, id);
          removed++;
        }
        log.push('удалено узлов: ' + removed + (missing.length ? '; не найдено: ' + missing.join(', ') : ''));
        break;
      }
      case 'move': {
        const list = idsOf(step.ids ?? step.id);
        const dx = num(step.dx);
        const dy = num(step.dy);
        const missing: string[] = [];
        let moved = 0;
        for (const id of list) {
          if (!findNode(next, id)) {
            missing.push(id);
            continue;
          }
          next = moveNode(next, id, dx, dy);
          moved++;
        }
        log.push(
          'сдвинуто узлов: ' + moved + ' на ' + Math.round(dx) + ',' + Math.round(dy) +
            (missing.length ? '; не найдено: ' + missing.join(', ') : '')
        );
        break;
      }
      case 'duplicate': {
        const list = idsOf(step.ids ?? step.id);
        const dx = num(step.dx, 16);
        const dy = num(step.dy, 16);
        const made: string[] = [];
        const missing: string[] = [];
        for (const id of list) {
          const src = findNode(next, id);
          if (!src) {
            missing.push(id);
            continue;
          }
          const copy = cloneSubtree(src, dx, dy);
          if (!copy.name) copy.name = autoNodeName(copy.type, (copy as unknown as { text?: string }).text);
          const loc = findParent(next, id);
          const parentId = loc.parent ? loc.parent.id : null;
          next = addNode(next, copy, parentId, loc.index >= 0 ? loc.index + 1 : undefined);
          made.push(src.id + ' → ' + copy.id);
        }
        log.push(
          'скопировано узлов: ' + made.length + (made.length ? ' (' + made.join(', ') + ')' : '') +
            (missing.length ? '; не найдено: ' + missing.join(', ') : '')
        );
        break;
      }
      case 'group': {
        const list = idsOf(step.ids ?? step.id);
        const res = groupNodesAt(next, list, str(step.name, 'Группа'));
        next = res.doc;
        log.push(
          res.id
            ? 'группа «' + str(step.name, 'Группа') + '» → ' + res.id + ' (' + list.length + ' узлов: ' + list.slice(0, 8).join(', ') + (list.length > 8 ? '…' : '') + ')'
            : 'группа не создана: нужно минимум 2 существующих узла'
        );
        break;
      }
      case 'ungroup': {
        const list = idsOf(step.ids ?? step.id);
        const freed: string[] = [];
        for (const id of list) {
          const box = findNode(next, id);
          if (box && Array.isArray((box as { children?: SceneNode[] }).children)) {
            for (const ch of (box as { children: SceneNode[] }).children) freed.push(ch.id);
          }
          next = ungroupNode(next, id);
        }
        log.push('разобрано: ' + list.length + (freed.length ? ' → на свободе ' + freed.slice(0, 8).join(', ') + (freed.length > 8 ? '…' : '') : ''));
        break;
      }
      case 'align':
      case 'distribute':
      case 'spacing': {
        const list = idsOf(step.ids ?? step.id).filter((id) => !!findNode(next, id));
        const need = kind === 'distribute' ? 3 : kind === 'spacing' ? 2 : 1;
        if (list.length < need) {
          log.push(
            kind === 'align'
              ? 'выравнивание: узлы не найдены'
              : (kind === 'distribute' ? 'распределение' : 'зазор') + ': нужно минимум ' + need + ' существующих узла'
          );
          break;
        }
        const panelOp = {
          op: kind === 'spacing' ? 'set_spacing' : kind,
          ids: list,
          mode: str(step.mode, 'left'),
          to: str(step.to, 'selection'),
          axis: str(step.axis, 'x'),
          gap: num(step.gap, 24)
        } as unknown as PanelOp;
        next = applyOps(next, [panelOp]);
        log.push(kind + ': ' + list.length);
        break;
      }
      case 'order': {
        const id = str(step.id);
        const to = str(step.to, 'front');
        const loc = findParent(next, id);
        if (loc.index < 0) {
          log.push('порядок: узел ' + id + ' не найден');
          break;
        }
        const order = loc.list.map((n) => n.id);
        const cur = order.indexOf(id);
        order.splice(cur, 1);
        if (to === 'front') order.push(id);
        else if (to === 'back') order.unshift(id);
        else if (to === 'up') order.splice(Math.min(order.length, cur + 1), 0, id);
        else if (to === 'down') order.splice(Math.max(0, cur - 1), 0, id);
        else {
          log.push('порядок: куда двигать — front, back, up или down');
          break;
        }
        next = reorder(next, loc.parent ? loc.parent.id : null, order);
        log.push('порядок: ' + id + ' → ' + to);
        break;
      }
      case 'rename': {
        const rid = str(step.id);
        if (!findNode(next, rid)) {
          log.push('переименование: узел ' + rid + ' не найден');
          break;
        }
        next = updateNode(next, rid, { name: str(step.name) } as never);
        log.push('переименовано: ' + rid + ' → «' + str(step.name) + '»');
        break;
      }
      case 'formula': {
        const id = str(step.id);
        const node = findNode(next, id);
        if (!node) {
          log.push('формула: узел ' + id + ' не найден');
          break;
        }
        const field = str(step.field, 'w');
        const value = evalExprStrict(str(step.expr), {
          w: node.w,
          h: node.h,
          x: node.x,
          y: node.y,
          r: node.radius,
          a: node.rotation,
          o: node.opacity,
          fs: (node as unknown as { fontSize?: number }).fontSize ?? 16
        });
        if (value === null) {
          log.push('формула не посчиталась: ' + str(step.expr));
          break;
        }
        const patch: Record<string, unknown> = {};
        if (field === 'w') patch.w = Math.max(1, value);
        else if (field === 'h') patch.h = Math.max(1, value);
        else if (field === 'x') patch.x = value;
        else if (field === 'y') patch.y = value;
        else if (field === 'radius') patch.radius = Math.max(0, value);
        else if (field === 'rotation') patch.rotation = value;
        else if (field === 'opacity') patch.opacity = Math.max(0, Math.min(1, value));
        else if (field === 'fontSize') patch.fontSize = Math.max(6, value);
        next = updateNode(next, id, patch as never);
        log.push(id + ': ' + field + ' = ' + Math.round(value * 100) / 100);
        break;
      }
      case 'text': {
        const node = {
          id: str(step.id, 't_' + Math.random().toString(36).slice(2, 9)),
          type: 'text',
          name: str(step.name) || autoNodeName('text', step.text),
          x: num(step.x),
          y: num(step.y),
          w: num(step.w, 240),
          h: num(step.h, 0) || Math.max(24, num(step.size ?? step.fontSize, 24) * 1.25),
          rotation: 0,
          opacity: Math.max(0, Math.min(1, num(step.opacity, 1))),
          visible: true,
          locked: false,
          fill: str(step.color ?? step.fill, '#0B0B0B'),
          stroke: null,
          strokeWidth: 1,
          radius: 0,
          text: str(step.text),
          fontSize: num(step.size ?? step.fontSize, 24),
          fontWeight: num(step.weight ?? step.fontWeight, 500),
          fontFamily: str(step.fontFamily, 'Manrope, system-ui, sans-serif'),
          align: str(step.align, 'left'),
          lineHeight: num(step.lineHeight, 1.25)
        } as unknown as SceneNode;
        next = addNode(next, node, str(step.parentId) || null);
        log.push('добавлен текст «' + String(node.name) + '» → ' + node.id + ' (' + Math.round(node.x) + ',' + Math.round(node.y) + ' ' + Math.round(node.w) + '×' + Math.round(node.h) + ')');
        break;
      }
      case 'stroke': {
        const pts = Array.isArray(step.points)
          ? (step.points as unknown[])
              .map((p) =>
                Array.isArray(p)
                  ? p.join(',')
                  : p && typeof p === 'object'
                    ? ((p as { x?: unknown }).x ?? 0) + ',' + ((p as { y?: unknown }).y ?? 0)
                    : ''
              )
              .join(' ')
          : str(step.points);
        const raw = pts
          .split(/[;\s]+/)
          .map((part) => part.match(/(-?\d+(?:\.\d+)?)\s*[,;]\s*(-?\d+(?:\.\d+)?)/))
          .filter((m): m is RegExpMatchArray => !!m)
          .map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));
        const brush = str(step.brush, 'pen') as BrushType;
        const size = num(step.size ?? step.width, 6);
        const color = str(step.color, '#14161A');
        const strokes = buildStrokes(raw, brush, size, { color, opacity: num(step.opacity, 1) });
        for (const st of strokes) {
          const node = {
            id: 'p_' + Math.random().toString(36).slice(2, 9),
            type: 'path',
            name: 'Мазок · ' + brush,
            x: st.x,
            y: st.y,
            w: st.w,
            h: st.h,
            rotation: 0,
            opacity: st.opacity,
            visible: true,
            locked: false,
            fill: st.fill ? color : null,
            stroke: color,
            strokeWidth: st.strokeWidth,
            radius: 0,
            d: shiftPath(st.d, -st.x, -st.y),
            pathLocal: true,
            dash: st.dash,
            filters: st.filter
          } as unknown as SceneNode;
          next = addNode(next, node, str(step.parentId) || null);
        }
        log.push('мазков: ' + strokes.length);
        break;
      }
      case 'sheet': {
        next = addSheet(next, str(step.name) || undefined);
        const made = listSheets(next).find((s) => s.id === next.activeSheetId);
        log.push('лист: «' + (made?.name ?? str(step.name, 'новый')) + '»');
        break;
      }
      case 'switch_sheet': {
        const target = findSheet(next, str(step.sheet));
        if (target) {
          next = switchSheet(next, target.id);
          log.push('лист: ' + target.name);
        } else {
          log.push('лист не найден: «' + str(step.sheet) + '»');
        }
        break;
      }
      case 'move_sheet': {
        const list = idsOf(step.ids ?? step.id);
        const target = findSheet(next, str(step.sheet));
        if (!target) {
          log.push('лист не найден: «' + str(step.sheet) + '»');
          break;
        }
        const found = list.filter((id) => !!findNode(next, id));
        if (!found.length) {
          log.push('перенос на лист: элементы не найдены');
          break;
        }
        next = moveNodesToSheet(next, found, target.id, str(step.mode, 'move') === 'copy' ? 'copy' : 'move');
        log.push('перенесено на лист «' + target.name + '»: ' + found.length);
        break;
      }
      case 'note': {
        const noteText = str(step.text).trim();
        if (!noteText) {
          log.push('заметка пустая — не записана');
          break;
        }
        const note = {
          id: 'note_' + Math.random().toString(36).slice(2, 9),
          agent: str(step.agent, 'Агент'),
          text: noteText,
          at: Date.now()
        };
        next = { ...next, notes: [...(next.notes ?? []), note] };
        log.push('заметка записана');
        break;
      }
      case 'generate': {
        const res = applyGenerateStep(next, step as unknown as GenerateStep);
        next = res.doc;
        log.push(...res.log);
        break;
      }
      default:
        log.push('неизвестная операция: ' + kind);
    }
  }

  return { doc: next, log };
}
