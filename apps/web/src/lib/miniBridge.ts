/**
 * Мост «основное окно → мини-чат»: входящие Telegram и кнопка «Ответить».
 * Мини-чат живёт в отдельном окне Tauri (или вкладке #/mini), поэтому сообщения
 * идут через BroadcastChannel (один origin) с запасным каналом событий Tauri.
 * Основное окно ждёт подтверждения (ack): если мини-чат принял сообщение, он сам
 * показывает его в ленте и запускает агента; если нет — окно отвечает напрямую.
 */
export type MiniBridgePayload =
  | { kind: 'incoming'; shown: string; prompt: string; source?: 'telegram' | 'instagram'; ctxKey?: string }
  | { kind: 'prefill'; text: string };

const BC_NAME = 'panel-mini-bridge';
const EV_MSG = 'panel-mini-msg';
const EV_ACK = 'panel-mini-ack';

interface TauriEventApi {
  emit?: (event: string, payload?: unknown) => Promise<unknown>;
  listen?: (event: string, handler: (e: { payload?: unknown }) => void) => Promise<() => void>;
}

function tauriEvents(): TauriEventApi | null {
  const t = (window as unknown as { __TAURI__?: { event?: TauriEventApi } }).__TAURI__;
  const ev = t?.event;
  if (!ev) return null;
  return typeof ev.listen === 'function' || typeof ev.emit === 'function' ? ev : null;
}

/** Отправить сообщение в мини-чат. true — мини-чат принял (ответит ack). */
export async function sendMiniBridge(payload: MiniBridgePayload, opts: { timeoutMs?: number } = {}): Promise<boolean> {
  const timeoutMs = Math.max(150, Math.min(5000, opts.timeoutMs ?? 900));
  const id = 'mb_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  let bc: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      bc = new BroadcastChannel(BC_NAME);
    } catch {
      bc = null;
    }
  }
  const ev = tauriEvents();
  let un: (() => void) | null = null;
  return new Promise<boolean>((resolve) => {
    let done = false;
    const finish = (ok: boolean): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        bc?.close();
      } catch {
        /* уже закрыт */
      }
      try {
        un?.();
      } catch {
        /* уже отписались */
      }
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    const onAck = (raw: unknown): void => {
      const a = raw as { __ack?: string } | null;
      if (a && a.__ack === id) finish(true);
    };
    if (bc) bc.onmessage = (e: MessageEvent) => onAck(e.data);
    if (ev?.listen) {
      void ev
        .listen(EV_ACK, (e) => onAck(e?.payload))
        .then((fn) => {
          if (typeof fn !== 'function') return;
          if (done) fn();
          else un = fn;
        })
        .catch(() => undefined);
    }
    const wire = { ...payload, __id: id };
    try {
      bc?.postMessage(wire);
    } catch {
      /* нет канала */
    }
    try {
      void ev?.emit?.(EV_MSG, wire);
    } catch {
      /* нет событий */
    }
  });
}

/** Мини-чат слушает мост: возвращает функцию отписки. */
export function registerMiniBridge(handler: (payload: MiniBridgePayload) => void): () => void {
  let bc: BroadcastChannel | null = null;
  const ev = tauriEvents();
  const cleanups: (() => void)[] = [];
  // Одно и то же сообщение приходит и по BroadcastChannel, и событием Tauri —
  // обрабатываем его только один раз, иначе агент отвечает дважды.
  const seen: string[] = [];
  const seenSet = new Set<string>();
  const onMsg = (raw: unknown): void => {
    const m = raw as (MiniBridgePayload & { __id?: string }) | null;
    if (!m || typeof m !== 'object' || typeof m.__id !== 'string' || !m.kind) return;
    const { __id: id, ...payload } = m;
    const ack = { __ack: id };
    const sendAck = (): void => {
      try {
        bc?.postMessage(ack);
      } catch {
        /* нет канала */
      }
      try {
        void ev?.emit?.(EV_ACK, ack);
      } catch {
        /* нет событий */
      }
    };
    if (seenSet.has(id)) {
      // Дубль второго транспорта: просто подтверждаем ещё раз, обработчик не зовём.
      sendAck();
      return;
    }
    seenSet.add(id);
    seen.push(id);
    if (seen.length > 400) {
      const old = seen.shift();
      if (old) seenSet.delete(old);
    }
    try {
      handler(payload as MiniBridgePayload);
    } finally {
      sendAck();
    }
  };
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      bc = new BroadcastChannel(BC_NAME);
      bc.onmessage = (e: MessageEvent) => onMsg(e.data);
    } catch {
      bc = null;
    }
  }
  if (ev?.listen) {
    let dead = false;
    let un: (() => void) | null = null;
    void ev
      .listen(EV_MSG, (e) => onMsg(e?.payload))
      .then((fn) => {
        if (typeof fn !== 'function') return;
        if (dead) fn();
        else un = fn;
      })
      .catch(() => undefined);
    cleanups.push(() => {
      dead = true;
      try {
        un?.();
      } catch {
        /* уже отписались */
      }
    });
  }
  return () => {
    try {
      bc?.close();
    } catch {
      /* уже закрыт */
    }
    for (const fn of cleanups) fn();
  };
}
