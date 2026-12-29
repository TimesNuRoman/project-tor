/**
 * Возможности настольного приложения Project Tor (Tauri 2):
 * автозапуск, глобальная горячая клавиша и мини-чат в трее.
 * В браузере ничего не делают — интерфейс просто не показывает эти настройки.
 */
type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

interface TauriGlobal {
  core?: { invoke?: Invoke };
  event?: { listen?: (event: string, handler: () => void) => Promise<() => void> };
}

export interface DesktopPrefs {
  desktop: boolean;
  autostart: boolean;
  hotkey: string;
  defaultHotkey: string;
}

function tauri(): TauriGlobal | null {
  return ((window as unknown as { __TAURI__?: TauriGlobal }).__TAURI__ ?? null) as TauriGlobal | null;
}

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const invoke = tauri()?.core?.invoke;
  if (!invoke) throw new Error('Доступно только в приложении Project Tor для компьютера');
  try {
    return (await invoke(cmd, args)) as T;
  } catch (err) {
    const msg = typeof err === 'string' ? err : (err as { message?: string })?.message || 'Не получилось';
    throw new Error(msg);
  }
}

/** Автозапуск, горячая клавиша и состояние настольного приложения. */
export async function desktopPrefs(): Promise<DesktopPrefs | null> {
  if (!tauri()?.core?.invoke) return null;
  return call<DesktopPrefs>('desktop_prefs');
}

/** Включить или выключить автозапуск при входе в систему. */
export async function setAutostart(enabled: boolean): Promise<boolean> {
  return call<boolean>('set_autostart', { enabled });
}

/** Назначить горячую клавишу мини-чата (например, Ctrl+Shift+Space). */
export async function setHotkey(hotkey: string): Promise<string> {
  return call<string>('set_hotkey', { hotkey });
}

/** Показать или спрятать окно мини-чата. */
export async function openMiniChat(): Promise<void> {
  if (!tauri()?.core?.invoke) return;
  await call<void>('mini_toggle');
}

/** Показать мини-чат (не переключая: если уже открыт — оставить открытым). */
export async function showMiniChat(): Promise<void> {
  if (!tauri()?.core?.invoke) return;
  await call<void>('mini_show');
}

/** Спрятать мини-чат (Esc, крестик). */
export async function hideMiniChat(): Promise<void> {
  if (!tauri()?.core?.invoke) return;
  await call<void>('mini_hide');
}

/** Адрес личного сервера в домашней сети (для телефона). */
export interface RemoteInfo {
  lanUrl: string;
  port: number;
}

/** Состояние туннеля Cloudflare для доступа с телефона через интернет. */
export interface TunnelInfo {
  /** off | starting | on | error */
  state: string;
  url: string;
  error: string;
}

export async function remoteInfo(): Promise<RemoteInfo> {
  return call<RemoteInfo>('remote_info');
}

export async function tunnelStart(): Promise<TunnelInfo> {
  return call<TunnelInfo>('tunnel_start');
}

export async function tunnelStatus(): Promise<TunnelInfo> {
  return call<TunnelInfo>('tunnel_status');
}

export async function tunnelStop(): Promise<TunnelInfo> {
  return call<TunnelInfo>('tunnel_stop');
}

/** Приложение показало мини-чат по горячей клавише — ставим фокус в поле ввода. */
export function onMiniOpen(cb: () => void): () => void {
  const listen = tauri()?.event?.listen;
  if (!listen) return () => undefined;
  let dead = false;
  let un: (() => void) | null = null;
  void listen('mini-open', () => cb())
    .then((fn) => {
      if (typeof fn !== 'function') return;
      if (dead) fn();
      else un = fn;
    })
    .catch(() => undefined);
  return () => {
    dead = true;
    if (un) un();
  };
}
