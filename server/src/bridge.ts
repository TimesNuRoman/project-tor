import type { WebSocket } from 'ws';

export interface Client {
  socket: WebSocket;
  userId: string;
  role: 'app' | 'agent';
}

interface Pending {
  agent: Client;
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const clients = new Set<Client>();
const pending = new Map<string, Pending>();

export function registerClient(client: Client): void {
  clients.add(client);
}

export function unregisterClient(client: Client): void {
  clients.delete(client);
  for (const [id, p] of pending) {
    if (p.agent === client) {
      clearTimeout(p.timer);
      pending.delete(id);
    }
  }
}

export function appForUser(userId: string): Client | undefined {
  for (const c of clients) if (c.role === 'app' && c.userId === userId) return c;
  return undefined;
}

export function countClients(): number {
  return clients.size;
}

/** Agent -> app call relay. Rejects when no app is connected for the account. */
export function callApp(
  agent: Client,
  userId: string,
  tool: string,
  args: unknown
): Promise<unknown> {
  const app = appForUser(userId);
  if (!app) return Promise.reject(new Error('no application connected for this account'));
  const id = 'call_' + Math.random().toString(36).slice(2, 10);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('tool timeout'));
    }, 30000);
    pending.set(id, { agent, resolve, reject, timer });
    app.socket.send(JSON.stringify({ type: 'call', id, tool, args }));
  });
}

/** App -> agent result routing: sends the answer back to the calling agent. */
export function routeResult(id: string, result: unknown, error?: string): boolean {
  const entry = pending.get(id);
  if (!entry) return false;
  pending.delete(id);
  clearTimeout(entry.timer);
  if (error) {
    entry.agent.socket.send(JSON.stringify({ type: 'result', id, error }));
    entry.reject(new Error(error));
  } else {
    entry.agent.socket.send(JSON.stringify({ type: 'result', id, result }));
    entry.resolve(result);
  }
  return true;
}
