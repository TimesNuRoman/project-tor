import { addNode, exportHtml, exportSvg, newId, removeNode, updateNode, type SceneNode } from '@panel/core';
import { useEditor } from '../state';

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
}

let socket: WebSocket | null = null;
const pending = new Map<string, Pending>();

function wsUrl(serverUrl: string, token: string): string {
  const base = serverUrl.replace(/^http/, 'ws') + '/bridge?role=app&token=' + encodeURIComponent(token);
  return base;
}

export function bridgeStatus(): 'off' | 'on' | 'connecting' {
  if (!socket) return 'off';
  return socket.readyState === WebSocket.OPEN ? 'on' : 'connecting';
}

export function disconnectBridge(): void {
  socket?.close();
  socket = null;
  pending.clear();
}

export function connectBridge(serverUrl: string, token: string): void {
  disconnectBridge();
  if (!token) return;
  const ws = new WebSocket(wsUrl(serverUrl, token));
  socket = ws;
  ws.onopen = () => {
    console.info('[bridge] connected');
  };
  ws.onclose = () => {
    console.info('[bridge] closed');
    socket = null;
  };
  ws.onmessage = async (event) => {
    let msg: any;
    try {
      msg = JSON.parse(String(event.data));
    } catch {
      return;
    }
    if (msg.type !== 'call') return;
    try {
      const result = await runTool(msg.tool, msg.args ?? {});
      ws.send(JSON.stringify({ type: 'result', id: msg.id, result }));
    } catch (e) {
      ws.send(JSON.stringify({ type: 'result', id: msg.id, error: (e as Error).message }));
    }
  };
}

async function runTool(tool: string, args: any): Promise<unknown> {
  const store = useEditor.getState();
  const doc = store.doc;

  switch (tool) {
    case 'read_doc': {
      return { size: doc.size, background: doc.background, nodeCount: doc.nodes.length };
    }
    case 'list_nodes': {
      return doc.nodes.map((n) => ({
        id: n.id,
        type: n.type,
        name: n.name,
        x: n.x,
        y: n.y,
        w: n.w,
        h: n.h,
        text: (n as unknown as { text?: string }).text
      }));
    }
    case 'create_node': {
      const node = {
        id: args.id ?? newId(),
        type: (args.type ?? 'rect') as SceneNode['type'],
        name: args.name ?? 'Узел',
        x: args.x ?? 0,
        y: args.y ?? 0,
        w: args.w ?? 160,
        h: args.h ?? 120,
        rotation: args.rotation ?? 0,
        opacity: args.opacity ?? 1,
        visible: true,
        locked: false,
        fill: args.fill ?? '#D9E2FF',
        stroke: args.stroke ?? null,
        strokeWidth: args.strokeWidth ?? 1,
        radius: args.radius ?? 0,
        ...(args.type === 'text'
          ? {
              text: args.text ?? 'Текст',
              fontSize: args.fontSize ?? 24,
              fontWeight: args.fontWeight ?? 600,
              fontFamily: args.fontFamily ?? 'Helvetica Neue, Helvetica, Arial, sans-serif',
              align: args.align ?? 'left',
              lineHeight: args.lineHeight ?? 1.25
            }
          : {}),
        ...(args.type === 'image' ? { src: args.src ?? '' } : {}),
        ...(args.type === 'frame' || args.type === 'group' ? { children: [] } : {})
      } as unknown as SceneNode;
      store.commit({ ...doc, nodes: [...doc.nodes, node] }, 'mcp create');
      return { id: node.id };
    }
    case 'update_node': {
      store.commit(updateNode(doc, args.id, args.patch ?? {}), 'mcp update');
      return { ok: true };
    }
    case 'delete_node': {
      store.commit(removeNode(doc, args.id), 'mcp delete');
      return { ok: true };
    }
    case 'export_html': {
      return { html: exportHtml(doc, { title: args.title ?? 'Panel design' }) };
    }
    case 'export_svg': {
      return { svg: exportSvg(doc) };
    }
    default:
      throw new Error('unknown tool: ' + tool);
  }
}
