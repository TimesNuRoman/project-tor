/**
 * Контекст переписок по каждому чату Telegram и Instagram.
 * Агент ведёт несколько диалогов сразу; чтобы он помнил, о чём говорил
 * с конкретным человеком в конкретном чате, входящие и отправленные ответы
 * складываются в localStorage отдельно для каждого чата и подставляются
 * в следующий запрос автоответа.
 */
export type ChatSource = 'telegram' | 'instagram';
export type ChatTurnRole = 'in' | 'out';

export interface ChatCtxTurn {
  role: ChatTurnRole;
  who?: string;
  text: string;
  ts: number;
}

export interface ChatCtx {
  key: string;
  source: ChatSource;
  turns: ChatCtxTurn[];
  updatedAt: number;
}

const STORE_KEY = 'panel.chat.contexts.v1';
const MAX_TURNS = 30;
const MAX_TURN_CHARS = 700;

function loadAll(): Record<string, ChatCtx> {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return {};
    const data = JSON.parse(raw) as unknown;
    return data && typeof data === 'object' ? (data as Record<string, ChatCtx>) : {};
  } catch {
    return {};
  }
}
function saveAll(all: Record<string, ChatCtx>): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(all));
  } catch {
    /* переполнено или недоступно — контекст просто не сохранится */
  }
}

/** Ключ чата: источник + область (аккаунт/бот + id чата). */
export function chatCtxKey(source: ChatSource, scope: string): string {
  return source + ':' + String(scope || 'default');
}

export function chatCtxGet(key: string): ChatCtx | null {
  if (!key) return null;
  const all = loadAll();
  return all[key] ?? null;
}

function cleanText(s: unknown): string {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > MAX_TURN_CHARS ? t.slice(0, MAX_TURN_CHARS) + '…' : t;
}

export function chatCtxAddTurn(key: string, source: ChatSource, turn: ChatCtxTurn): void {
  if (!key) return;
  const text = cleanText(turn.text);
  if (!text) return;
  const all = loadAll();
  const ctx: ChatCtx = all[key] ?? { key, source, turns: [], updatedAt: 0 };
  const last = ctx.turns[ctx.turns.length - 1];
  // То же сообщение подряд (например, повторы при двух окнах) не дублируем.
  if (last && last.role === turn.role && last.text === text && Math.abs((last.ts ?? 0) - (turn.ts ?? 0)) < 15000) return;
  ctx.turns.push({ role: turn.role, who: String(turn.who ?? '').trim().slice(0, 60) || undefined, text, ts: turn.ts || Date.now() });
  if (ctx.turns.length > MAX_TURNS) ctx.turns = ctx.turns.slice(-MAX_TURNS);
  ctx.updatedAt = Date.now();
  all[key] = ctx;
  saveAll(all);
}

export function chatCtxAddIncoming(key: string, source: ChatSource, who: string, text: string): void {
  chatCtxAddTurn(key, source, { role: 'in', who, text, ts: Date.now() });
}

export function chatCtxAddOutgoing(key: string, source: ChatSource, text: string): void {
  chatCtxAddTurn(key, source, { role: 'out', text, ts: Date.now() });
}

/** Текст контекста для промпта: последние реплики именно этого чата. */
export function chatCtxPromptBlock(key: string, maxTurns = 16): string {
  const ctx = chatCtxGet(key);
  if (!ctx || !ctx.turns.length) return '';
  const turns = ctx.turns.slice(-maxTurns);
  const lines = turns.map((t) => {
    const who = t.role === 'in' ? 'Входящее' + (t.who ? ' · ' + t.who : '') : 'Ответ владельца';
    return '  ' + who + ': ' + t.text.replace(/\s+/g, ' ').slice(0, 320);
  });
  return (
    '\nКонтекст именно этого чата из прошлых автоответов (помни, кто что писал и что ты отвечал; продолжай диалог, не повторяйся и учитывай прошлые договорённости):\n' +
    lines.join('\n')
  );
}

function argText(args: Record<string, unknown>): string {
  const t = args.text ?? args.message ?? args.content ?? args.caption ?? '';
  return String(t ?? '').trim();
}

/** Запомнить исходящие ответы агента по шагам инструментов Telegram/Instagram. */
export function chatCtxRecordSteps(key: string, source: ChatSource, steps: { tool?: string; args?: Record<string, unknown> }[] | null | undefined): void {
  if (!key || !Array.isArray(steps)) return;
  for (const st of steps) {
    const tool = String(st?.tool ?? '');
    const args = (st?.args ?? {}) as Record<string, unknown>;
    const act = String(args.action ?? '').toLowerCase();
    if (source === 'telegram' && tool === 'telegram' && ['send', 'send_voice', 'bot_send', 'bot_message'].includes(act)) {
      const text = argText(args);
      if (text) chatCtxAddOutgoing(key, source, text);
    }
    if (source === 'instagram' && tool === 'instagram' && ['send', 'reply', 'send_message', 'message'].includes(act)) {
      const text = argText(args);
      if (text) chatCtxAddOutgoing(key, source, text);
    }
  }
}

/** Очистить контекст чата (например, по команде пользователя). */
export function chatCtxClear(key: string): void {
  const all = loadAll();
  if (!all[key]) return;
  delete all[key];
  saveAll(all);
}
