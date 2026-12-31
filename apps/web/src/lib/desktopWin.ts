/**
 * Управление окном desktop-приложения Project Tor (Tauri 2, withGlobalTauri).
 *
 * В браузере глобального __TAURI__ нет — функции просто ничего не делают,
 * поэтому шапка окна вызывается только в приложении (isDesktopShell).
 */
type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

interface WinHandle {
  minimize?: () => Promise<unknown>;
  toggleMaximize?: () => Promise<unknown>;
  close?: () => Promise<unknown>;
  isMaximized?: () => Promise<boolean>;
}

interface TauriGlobal {
  core?: { invoke?: Invoke };
  window?: { getCurrentWindow?: () => WinHandle };
}

const LABEL = 'main';

const WIN_CMD: Record<'minimize' | 'toggleMaximize' | 'close', string> = {
  minimize: 'plugin:window|minimize',
  toggleMaximize: 'plugin:window|toggle_maximize',
  close: 'plugin:window|close'
};

function tauri(): TauriGlobal | null {
  return ((window as unknown as { __TAURI__?: TauriGlobal }).__TAURI__ ?? null) as TauriGlobal | null;
}

/** Приложение Project Tor для Android (или iPhone): Tauri-оболочка на телефоне. */
export function isMobileShell(): boolean {
  const t = tauri();
  if (!(t?.core?.invoke || t?.window?.getCurrentWindow)) return false;
  try {
    return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
  } catch {
    return false;
  }
}

/** Открыто ли приложение в окне Project Tor для компьютера (а не в браузере и не на телефоне). */
export function isDesktopShell(): boolean {
  const t = tauri();
  return !!(t?.core?.invoke || t?.window?.getCurrentWindow) && !isMobileShell();
}

/** Свернуть, развернуть/восстановить или закрыть окно приложения. */
export async function windowAction(action: 'minimize' | 'toggleMaximize' | 'close'): Promise<void> {
  const t = tauri();
  if (!t) return;
  const w = t.window?.getCurrentWindow?.();
  try {
    if (action === 'minimize' && w?.minimize) return void (await w.minimize());
    if (action === 'toggleMaximize' && w?.toggleMaximize) return void (await w.toggleMaximize());
    if (action === 'close' && w?.close) return void (await w.close());
  } catch {
    /* пробуем через invoke ниже */
  }
  try {
    await t.core?.invoke?.(WIN_CMD[action], { label: LABEL });
  } catch {
    /* окно управляется системой — интерфейс не ломаем */
  }
}

/** Развёрнуто ли окно сейчас (для иконки «развернуть / восстановить»). */
export async function windowIsMaximized(): Promise<boolean> {
  const t = tauri();
  if (!t) return false;
  const w = t.window?.getCurrentWindow?.();
  try {
    if (w?.isMaximized) return !!(await w.isMaximized());
  } catch {
    /* пробуем через invoke */
  }
  try {
    return !!(await t.core?.invoke?.('plugin:window|is_maximized', { label: LABEL }));
  } catch {
    return false;
  }
}
