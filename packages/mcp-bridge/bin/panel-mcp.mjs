#!/usr/bin/env node
/**
 * panel-mcp — MCP server (stdio) that lets external agents (Claude Code, Codex, ...)
 * edit the open document in Panel.
 *
 * Transport: JSON-RPC 2.0 over stdio (MCP standard).
 * Backend:   websocket to the Panel server (/bridge), which relays calls to the app.
 *
 * Env:
 *   PANEL_SERVER   server url (default http://127.0.0.1:8787)
 *   PANEL_TOKEN    user token from the Panel server
 */
import { WebSocket } from 'ws';

const SERVER = process.env.PANEL_SERVER ?? 'http://127.0.0.1:8787';
const TOKEN = process.env.PANEL_TOKEN ?? '';

const TOOLS = [
  {
    name: 'read_doc',
    description: 'Размер документа, фон и количество узлов.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'list_nodes',
    description: 'Список узлов холста: id, тип, имя, координаты, текст.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'create_node',
    description: 'Создать узел на холсте.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        type: { type: 'string', enum: ['rect', 'ellipse', 'line', 'text', 'frame', 'image'] },
        name: { type: 'string' },
        x: { type: 'number' },
        y: { type: 'number' },
        w: { type: 'number' },
        h: { type: 'number' },
        fill: { type: 'string' },
        stroke: { type: 'string' },
        text: { type: 'string' },
        fontSize: { type: 'number' }
      },
      required: ['type']
    }
  },
  {
    name: 'update_node',
    description: 'Изменить узел: patch с x, y, w, h, fill, text и т.п.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' }, patch: { type: 'object' } },
      required: ['id', 'patch']
    }
  },
  {
    name: 'delete_node',
    description: 'Удалить узел по id.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] }
  },
  {
    name: 'export_html',
    description: 'Выгрузить холст в HTML+CSS.',
    inputSchema: { type: 'object', properties: { title: { type: 'string' } } }
  },
  {
    name: 'export_svg',
    description: 'Выгрузить холст в SVG.',
    inputSchema: { type: 'object', properties: {} }
  }
];

let socket = null;
const pending = new Map();
let seq = 0;

function connect() {
  const url = SERVER.replace(/^http/, 'ws') + '/bridge?role=agent&token=' + encodeURIComponent(TOKEN);
  socket = new WebSocket(url);
  socket.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (msg.type === 'result' && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error));
      else p.resolve(msg.result);
    }
  });
  socket.on('close', () => {
    setTimeout(connect, 3000);
  });
  socket.on('error', () => {});
}

if (!TOKEN) {
  process.stderr.write('PANEL_TOKEN is not set. Log in in Panel and copy the token from the "Проект" tab.\n');
}

connect();

function callTool(tool, args) {
  return new Promise((resolve, reject) => {
    if (!socket || socket.readyState !== 1) {
      reject(new Error('Panel server is not connected'));
      return;
    }
    const id = 'c' + ++seq;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ type: 'call', id, tool, args }));
    setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id);
        reject(new Error('tool timeout'));
      }
    }, 30000);
  });
}

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function textResult(value) {
  return { content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] };
}

let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  let index;
  while ((index = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, index).trim();
    buffer = buffer.slice(index + 1);
    if (!line) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      continue;
    }
    handle(msg).catch((e) => {
      if (msg.id !== undefined) send({ jsonrpc: '2.0', id: msg.id, error: { code: -32603, message: String(e.message ?? e) } });
    });
  }
});

async function handle(msg) {
  if (msg.method === 'initialize') {
    send({
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'panel-mcp', version: '0.1.0' }
      }
    });
    return;
  }
  if (msg.method === 'notifications/initialized') return;
  if (msg.method === 'tools/list') {
    send({ jsonrpc: '2.0', id: msg.id, result: { tools: TOOLS } });
    return;
  }
  if (msg.method === 'tools/call') {
    const name = msg.params?.name;
    const args = msg.params?.arguments ?? {};
    try {
      const result = await callTool(name, args);
      send({ jsonrpc: '2.0', id: msg.id, result: textResult(result) });
    } catch (e) {
      send({ jsonrpc: '2.0', id: msg.id, result: textResult('error: ' + (e.message ?? e)), isError: true });
    }
    return;
  }
  if (msg.id !== undefined) {
    send({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'method not found: ' + msg.method } });
  }
}
