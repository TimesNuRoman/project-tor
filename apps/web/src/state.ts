import { create } from 'zustand';
import {
  History,
  applyAutoLayout,
  cloneDoc,
  docStats,
  newId,
  syncActiveSheet,
  normalizePaths,
  type Document,
  type SceneNode,
  type NodeType
} from '@panel/core';

export type Tool = 'select' | 'hand' | 'brush' | NodeType;

export interface Viewport {
  x: number;
  y: number;
  zoom: number;
}

export interface AttachedNode {
  id: string;
  type: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  text?: string;
  fill?: string | null;
}

export interface EditorState {
  doc: Document;
  selection: string[];
  attachedNodes: AttachedNode[];
  tool: Tool;
  viewport: Viewport;
  history: History;
  dirty: boolean;
  /** Интерактивный предпросмотр кода: клики и наведение уходят в iframe страницы. */
  codeLive: boolean;
  /** Вид кодового листа на доске: три адаптива рядом (ПК, планшет, телефон) или один лист. */
  codeViews: 'all' | 'single';

  setTool(t: Tool): void;
  setViewport(v: Partial<Viewport>): void;
  select(ids: string[]): void;
  setAttachedNodes(nodes: AttachedNode[]): void;
  toggleSelect(id: string, additive: boolean): void;
  commit(next: Document, label?: string): void;
  /** Открыть другой документ (проект/файл): прошлая история и транзакция агента не переносятся. */
  loadDoc(next: Document, label?: string): void;
  /** Транзакция: все правки агента откатятся одним шагом. */
  beginTx(label?: string): void;
  endTx(label?: string): void;
  replaceDoc(next: Document, label?: string): void;
  undo(): void;
  redo(): void;
  newDoc(): void;
  setCodeLive(v: boolean): void;
  setCodeViews(v: 'all' | 'single'): void;
}

export function emptyDoc(): Document {
  // Проект — один бесконечный канвас: никаких обязательных листов и рамок.
  return {
    version: 1,
    size: { w: 1200, h: 800 },
    background: '#FFFFFF',
    nodes: []
  };
}

const history = new History(120);

export const useEditor = create<EditorState>((set, get) => ({
  doc: emptyDoc(),
  selection: [],
  attachedNodes: [],
  tool: 'select',
  viewport: { x: 40, y: 40, zoom: 1 },
  history,
  dirty: false,
  codeLive: false,
  codeViews: 'single',

  setTool: (tool) => set({ tool }),
  setCodeLive: (codeLive) => set({ codeLive }),
  setCodeViews: (codeViews) => set({ codeViews }),
  setViewport: (patch) => set((s) => ({ viewport: { ...s.viewport, ...patch } })),
  select: (ids) => set({ selection: ids }),
  setAttachedNodes: (nodes) => set({ attachedNodes: nodes }),
  toggleSelect: (id, additive) =>
    set((s) => {
      if (!additive) return { selection: [id] };
      const has = s.selection.includes(id);
      return {
        selection: has ? s.selection.filter((x) => x !== id) : [...s.selection, id]
      };
    }),

  commit: (next, label = 'edit') => {
    const cur = get().doc;
    if (JSON.stringify(cur) === JSON.stringify(next)) return;
    // Внутри транзакции промежуточные правки в историю не попадают.
    if (!get().history.inTransaction) get().history.push(cur, label);
    set({ doc: applyAutoLayout(syncActiveSheet(normalizePaths(next))), dirty: true });
  },

  loadDoc: (next, label = 'открыт проект') => {
    // Чужая история от прошлого проекта не должна откатывать новый документ.
    get().history.cancelTransaction();
    get().history.clear();
    set({
      doc: applyAutoLayout(syncActiveSheet(normalizePaths(next))),
      selection: [],
      dirty: false
    });
    void label;
  },

  replaceDoc: (next, label = 'edit') => {
    const cur = get().doc;
    if (JSON.stringify(cur) === JSON.stringify(next)) return;
    get().history.push(cur, label);
    set({ doc: syncActiveSheet(normalizePaths(next)), dirty: true });
  },

  beginTx: (label = 'агент') => {
    get().history.beginTransaction(get().doc, label);
  },
  endTx: (label?: string) => {
    get().history.endTransaction(get().doc, label);
  },
  undo: () => {
    const prev = get().history.undo(get().doc);
    if (prev) set({ doc: syncActiveSheet(normalizePaths(prev)), dirty: true });
  },
  redo: () => {
    const next = get().history.redo(get().doc);
    if (next) set({ doc: syncActiveSheet(normalizePaths(next)), dirty: true });
  },
  newDoc: () => {
    get().history.push(get().doc, 'new');
    set({ doc: emptyDoc(), selection: [], dirty: true });
  }
}));

export function makeNode(type: NodeType, props: Partial<SceneNode> = {}): SceneNode {
  const base = {
    id: newId(),
    type,
    name:
      type === 'text'
        ? 'Текст'
        : type === 'image'
          ? 'Изображение'
          : type === 'ellipse'
            ? 'Эллипс'
            : type === 'frame'
              ? 'Фрейм'
              : type === 'rect'
                ? 'Прямоугольник'
                : type === 'line'
                  ? 'Линия'
                  : type === 'group'
                    ? 'Группа'
                    : 'Узел',
    x: 0,
    y: 0,
    w: type === 'text' ? 240 : 160,
    h: type === 'text' ? 40 : 120,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    fill: type === 'text' ? '#111111' : type === 'image' ? '#EEEEEE' : '#D9E2FF',
    stroke: type === 'line' ? '#111111' : null,
    strokeWidth: type === 'line' ? 2 : 1,
    radius: 0,
    glass: 0,
    ...props
  } as SceneNode;

  if (type === 'text') {
    Object.assign(base, {
      text: 'Текст',
      fontSize: 24,
      fontWeight: 600,
      fontFamily: 'Helvetica Neue, Helvetica, Arial, sans-serif',
      align: 'left',
      lineHeight: 1.25
    });
  }
  if (type === 'image') {
    Object.assign(base, { src: '' });
  }
  if (type === 'frame' || type === 'group') {
    Object.assign(base, { children: [] });
  }
  return base;
}

export function statsOf(doc: Document) {
  return docStats(doc);
}

export { cloneDoc };
