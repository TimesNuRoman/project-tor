import type { SceneNode } from '@panel/core';

const KEY = 'panel.clipboard';
const TAG = 'panel/clipboard';

interface Payload {
  type: string;
  nodes: SceneNode[];
}

let memory: SceneNode[] = [];

/** Копирует узлы: в память, в localStorage и в системный буфер (как JSON). */
export function copyNodes(nodes: SceneNode[]): void {
  if (!nodes.length) return;
  memory = nodes;
  try {
    localStorage.setItem(KEY, JSON.stringify({ type: TAG, nodes }));
  } catch {
    /* приватный режим */
  }
  try {
    void navigator.clipboard?.writeText(JSON.stringify({ type: TAG, nodes }));
  } catch {
    /* системный буфер недоступен */
  }
}

/** Читает скопированные узлы: сперва системный буфер, потом локальный. */
export async function readNodes(): Promise<SceneNode[]> {
  try {
    const text = await navigator.clipboard?.readText();
    if (text) {
      const parsed = JSON.parse(text) as Payload;
      if (parsed && parsed.type === TAG && Array.isArray(parsed.nodes) && parsed.nodes.length) {
        return parsed.nodes;
      }
    }
  } catch {
    /* системный буфер недоступен или пуст */
  }
  if (memory.length) return memory;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Payload;
      if (parsed && Array.isArray(parsed.nodes)) return parsed.nodes;
    }
  } catch {
    /* нет доступа */
  }
  return [];
}

let counter = 0;

/** Готовит копию к вставке: новые id и сдвиг. */
export function cloneForPaste(nodes: SceneNode[], dx = 16, dy = 16): SceneNode[] {
  counter += 1;
  const stamp = Date.now().toString(36).slice(-4) + counter.toString(36);
  const reid = (node: SceneNode): SceneNode => {
    const copy = JSON.parse(JSON.stringify(node)) as SceneNode;
    copy.id = node.id + '_c' + stamp;
    copy.x += dx;
    copy.y += dy;
    const kids = (copy as { children?: SceneNode[] }).children;
    if (Array.isArray(kids)) {
      (copy as { children: SceneNode[] }).children = kids.map((k) => reid(k));
    }
    return copy;
  };
  return nodes.map(reid);
}
