/**
 * Мост «мини-чат → основное окно приложения». Мини-чат живёт отдельно: в приложении
 * это своё окно Tauri, на сайте — вкладка #/mini. Поэтому команды ядру приложения
 * (проекты, нажатия по интерфейсу, переходы по разделам) идут сообщениями:
 * BroadcastChannel (один origin в браузере и окнах Tauri) и события Tauri — как
 * запасной транспорт, если BroadcastChannel в webview недоступен. Основное окно
 * отвечает результатом; мини-чат ждёт ответ с таймаутом.
 */
export interface AppCommandResult {
  ok: boolean;
  summary: string;
  data?: unknown;
}

export type AppCommandHandler = (
  cmd: Record<string, unknown>
) => Promise<AppCommandResult> | AppCommandResult;

const BC_NAME = 'panel-app-bridge';
const EV_CMD = 'panel-app-cmd';
const EV_RES = 'panel-app-res';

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

let localHandler: AppCommandHandler | null = null;

interface WireReply {
  id: string;
  ok: boolean;
  summary: string;
  data?: unknown;
}

function normalizeResult(r: Partial<AppCommandResult> | null | undefined): AppCommandResult {
  return {
    ok: r?.ok !== false,
    summary: String(r?.summary ?? ''),
    ...(r?.data !== undefined ? { data: r.data } : {})
  };
}

/**
 * Основное окно регистрирует обработчик команд ядра. Возвращает функцию отписки.
 * Тот же обработчик используется и «на месте»: если команду шлёт агент из самого
 * основного окна, мост отвечает напрямую, без сообщений.
 */
export function registerAppBridge(handler: AppCommandHandler): () => void {
  localHandler = handler;
  const cleanups: (() => void)[] = [];
  let bc: BroadcastChannel | null = null;
  const ev = tauriEvents();

  const reply = (res: WireReply): void => {
    try {
      bc?.postMessage(res);
    } catch {
      /* канал закрыт */
    }
    try {
      void ev?.emit?.(EV_RES, res);
    } catch {
      /* события недоступны */
    }
  };

  // Один запрос приходит и по BroadcastChannel, и событием Tauri — не выполняем
  // команду дважды; на дубль просто повторяем готовый ответ.
  const recent = new Map<string, WireReply>();
  const remember = (res: WireReply): void => {
    recent.set(res.id, res);
    if (recent.size > 200) {
      const first = recent.keys().next().value;
      if (first !== undefined) recent.delete(first);
    }
  };
  const onCmd = (raw: unknown): void => {
    const rawCmd = raw as ({ __req?: unknown } & Record<string, unknown>) | null;
    if (!rawCmd || typeof rawCmd !== 'object' || typeof rawCmd.__req !== 'string') return;
    const id = rawCmd.__req;
    const done = recent.get(id);
    if (done) {
      reply(done);
      return;
    }
    // Служебный ключ запроса не отдаём обработчику: у команд бывает своё поле id (проект).
    const cmd: Record<string, unknown> = { ...rawCmd };
    delete cmd.__req;
    Promise.resolve()
      .then(() => handler(cmd))
      .then((r) => {
        const res = { id, ...normalizeResult(r) };
        remember(res);
        reply(res);
      })
      .catch((err) => {
        const res: WireReply = { id, ok: false, summary: String((err as Error)?.message ?? err ?? 'ошибка в приложении') };
        remember(res);
        reply(res);
      });
  };

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      bc = new BroadcastChannel(BC_NAME);
      bc.onmessage = (e: MessageEvent) => onCmd(e.data);
    } catch {
      bc = null;
    }
  }
  if (ev?.listen) {
    let dead = false;
    let un: (() => void) | null = null;
    void ev
      .listen(EV_CMD, (e) => onCmd(e?.payload))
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
    if (localHandler === handler) localHandler = null;
    try {
      bc?.close();
    } catch {
      /* уже закрыт */
    }
    for (const fn of cleanups) fn();
  };
}

/** Отправить команду ядру приложения (своему окну — сразу, чужому — по мосту). */
export async function sendAppCommand(
  cmd: Record<string, unknown>,
  opts: { timeoutMs?: number } = {}
): Promise<AppCommandResult> {
  if (localHandler) {
    try {
      return normalizeResult(await localHandler({ ...cmd }));
    } catch (err) {
      return { ok: false, summary: String((err as Error)?.message ?? err ?? 'ошибка в приложении') };
    }
  }
  // Агент проекта может работать долго (инструменты, код, файлы) — до 30 минут.
  const timeoutMs = Math.max(800, Math.min(30 * 60 * 1000, opts.timeoutMs ?? 9000));
  const id = 'app_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  return new Promise<AppCommandResult>((resolve) => {
    let done = false;
    let bc: BroadcastChannel | null = null;
    let un: (() => void) | null = null;
    const finish = (res: AppCommandResult): void => {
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
      resolve(res);
    };
    const timer = setTimeout(
      () =>
        finish({
          ok: false,
          summary: 'Основное окно Project Tor не отвечает: открой приложение Project Tor (или его вкладку) и повтори.'
        }),
      timeoutMs
    );
    const onRes = (raw: unknown): void => {
      const res = raw as Partial<WireReply> | null;
      if (!res || res.id !== id) return;
      finish(normalizeResult(res));
    };
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel(BC_NAME);
        bc.onmessage = (e: MessageEvent) => onRes(e.data);
      } catch {
        bc = null;
      }
    }
    const ev = tauriEvents();
    if (ev?.listen) {
      void ev
        .listen(EV_RES, (e) => onRes(e?.payload))
        .then((fn) => {
          if (typeof fn !== 'function') return;
          if (done) fn();
          else un = fn;
        })
        .catch(() => undefined);
    }
    const payload = { ...cmd, __req: id };
    try {
      bc?.postMessage(payload);
    } catch {
      /* нет канала */
    }
    try {
      void ev?.emit?.(EV_CMD, payload);
    } catch {
      /* нет событий */
    }
  });
}
