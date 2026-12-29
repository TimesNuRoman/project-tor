import type { Document, SceneNode } from './types';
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
import { nodeBounds } from './geometry';
import { notesDigest } from './notes';
import { activeSheetOf, codeContext, codeIsEmpty, codeSummary, type CodeContextOpts } from './code';

function boundsOf(nodes: SceneNode[]): { x: number; y: number; w: number; h: number } {
  if (!nodes.length) return { x: 0, y: 0, w: 0, h: 0 };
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

export type PanelOp =
  | { op: 'add_node'; node: SceneNode; parentId?: string | null; index?: number }
  | { op: 'update_node'; id: string; patch: Partial<SceneNode> }
  | { op: 'delete_node'; id: string }
  | { op: 'move_node'; id: string; dx: number; dy: number }
  | { op: 'reorder'; parentId?: string | null; ids: string[] }
  | { op: 'set_text'; id: string; text: string }
  | { op: 'set_style'; id: string; style: Partial<SceneNode> }
  | { op: 'add_image'; prompt: string; x?: number; y?: number; w?: number; h?: number }
  | {
      op: 'align';
      ids: string[];
      mode: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';
      to?: 'selection' | 'frame';
    }
  | { op: 'distribute'; ids: string[]; axis: 'x' | 'y' }
  | { op: 'group'; ids: string[]; name?: string }
  | { op: 'ungroup'; id: string }
  | { op: 'set_opacity'; id: string; opacity: number }
  | { op: 'rotate'; id: string; degrees: number }
  | { op: 'duplicate'; id: string }
  | { op: 'set_spacing'; ids: string[]; gap: number; axis?: 'x' | 'y' };

/** Applies a list of operations to a document, returning a new document. */
export function applyOps(doc: Document, ops: PanelOp[]): Document {
  let next = doc;
  for (const op of ops) {
    switch (op.op) {
      case 'add_node': {
        const raw = op.node as SceneNode;
        const isBox = raw.type === 'frame' || raw.type === 'group';
        const node = isBox && !Array.isArray((raw as { children?: unknown }).children)
          ? ({ ...raw, children: [] } as unknown as SceneNode)
          : raw;
        next = addNode(next, node, op.parentId ?? null, op.index);
        break;
      }
      case 'update_node':
        next = updateNode(next, op.id, op.patch as Partial<SceneNode>);
        break;
      case 'delete_node':
        next = removeNode(next, op.id);
        break;
      case 'move_node':
        next = moveNode(next, op.id, op.dx, op.dy);
        break;
      case 'reorder':
        next = reorder(next, op.parentId ?? null, op.ids);
        break;
      case 'set_text':
        next = updateNode(next, op.id, { text: op.text } as unknown as Partial<SceneNode>);
        break;
      case 'set_style':
        next = updateNode(next, op.id, op.style as Partial<SceneNode>);
        break;
      case 'add_image':
        next = addNode(next, {
          id: 'img_' + Math.random().toString(36).slice(2, 10),
          type: 'image',
          name: 'Изображение',
          x: op.x ?? 80,
          y: op.y ?? 80,
          w: op.w ?? 320,
          h: op.h ?? 240,
          rotation: 0,
          opacity: 1,
          visible: true,
          locked: false,
          fill: '#EEEEEE',
          stroke: null,
          strokeWidth: 1,
          radius: 0,
          src: ''
        });
        break;
      case 'align': {
        const nodes = op.ids.map((id) => findNode(next, id)).filter((n): n is SceneNode => !!n);
        if (!nodes.length) break;
        const frame =
          op.to === 'frame'
            ? { x: 0, y: 0, w: next.size.w, h: next.size.h }
            : boundsOf(nodes);
        for (const n of nodes) {
          const patch: Record<string, number> = {};
          if (op.mode === 'left') patch.x = frame.x;
          if (op.mode === 'center') patch.x = frame.x + (frame.w - n.w) / 2;
          if (op.mode === 'right') patch.x = frame.x + frame.w - n.w;
          if (op.mode === 'top') patch.y = frame.y;
          if (op.mode === 'middle') patch.y = frame.y + (frame.h - n.h) / 2;
          if (op.mode === 'bottom') patch.y = frame.y + frame.h - n.h;
          next = updateNode(next, n.id, patch as Partial<SceneNode>);
        }
        break;
      }
      case 'distribute': {
        const nodes = op.ids
          .map((id) => findNode(next, id))
          .filter((n): n is SceneNode => !!n);
        if (nodes.length < 3) break;
        const sorted = [...nodes].sort((a, b) => (op.axis === 'y' ? a.y - b.y : a.x - b.x));
        const first = sorted[0];
        const last = sorted[sorted.length - 1];
        const span =
          op.axis === 'y' ? last.y + last.h - first.y : last.x + last.w - first.x;
        const totalSize = sorted.reduce(
          (sum, n) => sum + (op.axis === 'y' ? n.h : n.w),
          0
        );
        const step = (span - totalSize) / (sorted.length - 1);
        let cursor = op.axis === 'y' ? first.y : first.x;
        for (const n of sorted) {
          const patch: Record<string, number> = {};
          if (op.axis === 'y') {
            patch.y = cursor;
            cursor += n.h + step;
          } else {
            patch.x = cursor;
            cursor += n.w + step;
          }
          next = updateNode(next, n.id, patch as Partial<SceneNode>);
        }
        break;
      }
      case 'set_spacing': {
        const nodes = op.ids
          .map((id) => findNode(next, id))
          .filter((n): n is SceneNode => !!n);
        if (nodes.length < 2) break;
        const sorted = [...nodes].sort((a, b) => (op.axis === 'y' ? a.y - b.y : a.x - b.x));
        let cursor = op.axis === 'y' ? sorted[0].y : sorted[0].x;
        for (const n of sorted) {
          const patch: Record<string, number> = {};
          if (op.axis === 'y') {
            patch.y = cursor;
            cursor += n.h + op.gap;
          } else {
            patch.x = cursor;
            cursor += n.w + op.gap;
          }
          next = updateNode(next, n.id, patch as Partial<SceneNode>);
        }
        break;
      }
      case 'group': {
        // Группа встаёт туда же, где лежат узлы (в том числе внутрь фрейма), без дублей id.
        next = groupNodesAt(next, op.ids, op.name ?? 'Группа').doc;
        break;
      }
      case 'ungroup': {
        next = ungroupNode(next, op.id);
        break;
      }
      case 'set_opacity':
        next = updateNode(next, op.id, { opacity: Math.max(0, Math.min(1, op.opacity)) } as Partial<SceneNode>);
        break;
      case 'rotate':
        next = updateNode(next, op.id, { rotation: op.degrees } as Partial<SceneNode>);
        break;
      case 'duplicate': {
        const src = findNode(next, op.id);
        if (!src) break;
        // Копия поддерева целиком: новые id у всех детей, координаты сдвинуты на 24,24.
        const copy = cloneSubtree(src, 24, 24);
        if (!copy.name) copy.name = autoNodeName(copy.type, (copy as unknown as { text?: string }).text);
        const loc = findParent(next, op.id);
        const parentId = loc.parent ? loc.parent.id : null;
        next = addNode(next, copy, parentId, loc.index >= 0 ? loc.index + 1 : undefined);
        break;
      }
    }
  }
  return next;
}

export function findOpTarget(doc: Document, id: string): SceneNode | null {
  return findNode(doc, id);
}

/** Machine readable contract handed to the model. */
export const OPS_CONTRACT = `Ты работаешь с векторным документом дизайна. Отвечай ТОЛЬКО JSON без пояснений.
Формат ответа: {"summary":"краткое описание","ops":[ ...операции... ]}
Операции:
- {"op":"add_node","node":{"id":"n1","type":"rect|ellipse|line|text|frame|image|path","name":"Имя","x":0,"y":0,"w":200,"h":120,"rotation":0,"opacity":1,"visible":true,"locked":false,"fill":"#D9E2FF","stroke":null,"strokeWidth":1,"radius":0, ...type-specific},"parentId":null,"index":0}
- {"op":"align","ids":["n1","n2"],"mode":"left|center|right|top|middle|bottom","to":"selection|frame"} — выровнять узлы
- {"op":"distribute","ids":["n1","n2","n3"],"axis":"x|y"} — равномерно распределить
- {"op":"set_spacing","ids":["n1","n2","n3"],"gap":24,"axis":"x|y"} — одинаковый зазор
- {"op":"group","ids":["n1","n2"],"name":"Блок"} / {"op":"ungroup","id":"grp_1"}
- {"op":"set_opacity","id":"n1","opacity":0.6}
- {"op":"rotate","id":"n1","degrees":-6}
- {"op":"duplicate","id":"n1"}
  Для текста добавь: "text":"Текст","fontSize":24,"fontWeight":600,"fontFamily":"Manrope, system-ui, sans-serif","align":"left","lineHeight":1.25
  Для картинки: "src":"https://..." (заполнится автоматически по промпту через add_image)
- {"op":"update_node","id":"n1","patch":{"x":10,"y":20,"w":300}}
- {"op":"delete_node","id":"n1"}
- {"op":"move_node","id":"n1","dx":20,"dy":0}
- {"op":"reorder","parentId":null,"ids":["n2","n1"]}
- {"op":"set_text","id":"n1","text":"Новый текст"}
- {"op":"set_style","id":"n1","style":{"fill":"#FF5733","opacity":0.8,"radius":12,"fontSize":32}}
- {"op":"add_image","prompt":"описание картинки","x":0,"y":0,"w":320,"h":240}
Координаты — в пикселях документа. Не выдумывай id существующих узлов: бери их из контекста.

Ты — дизайнер-агент в векторном редакторе. Твоя работа — не объяснять, а делать.

Порядок работы:
1. Разбери задачу на блоки и выбери сетку (8pt) до того, как что-то ставить.
2. Задай типографику: H1 44-56, H2 28-32, текст 14-16, подпись 12.
3. Сначала структура (фреймы и группы), потом содержимое.
4. Проверь результат и доведи: одинаковые отступы, выравнивание по левому краю, один радиус, максимум три веса шрифта, контраст текста не ниже 4.5:1.

Правила:
- Если задача неоднозначна — выбери разумное допущение и сделай, а не задавай вопрос.
- Не оставляй заглушек: каждый узел должен иметь осмысленный размер и содержание.
- Не выдумывай id — бери их из контекста.

Как работать с доской:
- Сетка 8pt: любые координаты, размеры и отступы кратны 8.
- Выравнивай: используй align/distribute/set_spacing вместо ручных координат, если узлов несколько.
- Сначала создай структуру (фреймы и заголовки), потом наполняй содержимым.
- Один радиус на весь макет (8/12/16), одна базовая палитра, максимум 3 веса шрифта.
- Держи иерархию: H1 крупный (44-56), H2 28-32, текст 14-16, отступы между блоками 24-48.
- Если меняешь существующий узел — используй его id из контекста, не создавай дубль.
- Не выходи за пределы холста: {w}x{h}.`;

function shortText(s: string, n: number): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
}

/** Одна строка дерева: id тип «имя» x,y W×H и заметные свойства узла. */
export function nodeTreeLine(n: SceneNode): string {
  const t = n as unknown as {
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
    n.id,
    n.type,
    '«' + shortText(n.name || 'без имени', 30) + '»',
    Math.round(n.x) + ',' + Math.round(n.y),
    Math.round(n.w) + '×' + Math.round(n.h)
  ];
  if (n.type === 'text') {
    if (typeof t.fontSize === 'number') bits.push(t.fontSize + 'px');
    if (typeof t.text === 'string' && t.text) bits.push('«' + shortText(t.text, 44) + '»');
  } else if (typeof t.fill === 'string' && t.fill && !t.fill.startsWith('linear-gradient')) {
    bits.push(t.fill);
  }
  if (typeof t.stroke === 'string' && t.stroke && n.type !== 'text') bits.push('обводка ' + t.stroke);
  if (typeof t.rotation === 'number' && Math.round(t.rotation)) bits.push('пов ' + Math.round(t.rotation) + '°');
  if (typeof t.opacity === 'number' && t.opacity !== 1) bits.push('прозр ' + t.opacity);
  if (n.type === 'image' && !t.src) bits.push('без картинки');
  const kids = (n as { children?: SceneNode[] }).children;
  if (Array.isArray(kids) && kids.length) bits.push('детей ' + kids.length);
  return bits.join(' · ');
}

/**
 * Текущее состояние доски для агента: дерево с вложенностью (отступы),
 * id, типом, именем, координатами, размером, текстом и заливкой.
 */
export function buildAgentContext(doc: Document, maxNodes = 160, opts: { code?: CodeContextOpts } = {}): string {
  const lines: string[] = [];
  let shown = 0;
  let total = 0;
  let frames = 0;
  let groups = 0;
  const walk = (nodes: SceneNode[], depth: number): void => {
    for (const n of nodes) {
      total++;
      if (n.type === 'frame') frames++;
      if (n.type === 'group') groups++;
      if (shown < maxNodes) {
        lines.push('  '.repeat(depth) + nodeTreeLine(n));
        shown++;
      }
      const kids = (n as { children?: SceneNode[] }).children;
      if (Array.isArray(kids) && kids.length) walk(kids, depth + 1);
    }
  };
  walk(Array.isArray(doc?.nodes) ? doc.nodes : [], 0);
  const sheets = doc?.sheets ?? [];
  const active = sheets.find((s) => s.id === doc.activeSheetId) ?? sheets[0];
  const sheetList =
    sheets.length > 1
      ? ' · листы: ' +
        sheets
          .map((s) => (s.id === active?.id ? '★' : '') + s.id + ' «' + shortText(s.name, 24) + '»')
          .join(', ')
      : '';
  const head =
    'Доска ' + doc.size.w + '×' + doc.size.h +
    (active ? ' · лист «' + active.name + '» (активный)' : '') +
    sheetList +
    ' · узлов: ' + total + ' (фреймов ' + frames + ', групп ' + groups + ')';
  const notes = notesDigest(doc?.notes);
  const code = activeSheetOf(doc)?.code;
  if (code && !codeIsEmpty(code)) {
    // Лист в режиме кода: агенту нужен исходник, а не дерево блоков.
    const codeHead =
      'Лист «' + (active?.name ?? '') + '» — РЕЖИМ КОДА · ' + doc.size.w + '×' + doc.size.h +
      sheetList + ' · ' + codeSummary(code) + ' · блоков на листе: ' + total + ' (скрыты, пока есть код)';
    if (opts.code?.brief) {
      return (
        codeHead + '\n\n' + codeContext(code, opts.code) +
        '\n\nТочечно: html (text, set, insert, remove, move — порядок блоков) и css (set, get, remove_rule) по селектору из структуры (part=<id> — часть, без part — по всем частям). Части страницы — part (list, get, add, rename, remove, move); разбить монолит — code action=split. JS и массовые замены — code patch; полная перезапись — code write (с part — части). Блоки — только если попросили: сначала code clear.' +
        (notes ? '\n' + notes : '')
      );
    }
    return (
      codeHead + '\n\n' + codeContext(code, opts.code) +
      '\n\nПравки — code patch (target, find, replace) или code write (html, css, js). Блоки — только если попросили: сначала code clear.' +
      (notes ? '\n' + notes : '')
    );
  }
  const tree = lines.length ? lines.join('\n') : '  (пусто)';
  const tail = total > shown ? '\n… скрыто ' + (total - shown) + ' узлов — list_nodes(offset=' + shown + ')' : '';
  return head + '\n' + tree + tail + (notes ? '\n' + notes : '');
}
