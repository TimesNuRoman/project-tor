/**
 * Внешние ссылки в десктопном приложении (Tauri 2) открываются в системном браузере:
 * WebView не умеет нормально проходить OAuth (Threads, Meta, Telegram, GitHub) — страница
 * входа должна открыться в обычном браузере, а приложение остаётся на месте.
 *
 * В браузере (без window.__TAURI__) модуль ничего не перехватывает.
 */
type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

interface TauriGlobal {
  core?: { invoke?: Invoke };
}

function tauriInvoke(): Invoke | null {
  const t = (window as unknown as { __TAURI__?: TauriGlobal }).__TAURI__;
  return t?.core?.invoke ?? null;
}

/** http(s)-ссылка, ведущая за пределы приложения. */
export function isExternalUrl(raw: string, base = location.href): boolean {
  if (!/^https?:\/\//i.test(raw)) return false;
  try {
    return new URL(raw, base).origin !== location.origin;
  } catch {
    return false;
  }
}

/** Открыть ссылку в системном браузере (в обычном браузере — новая вкладка). */
export function openExternal(raw: string): boolean {
  const url = String(raw ?? '').trim();
  if (!/^https?:\/\//i.test(url)) return false;
  const invoke = tauriInvoke();
  if (invoke) {
    void invoke('open_external', { url }).catch(() => {
      try {
        window.open(url, '_blank', 'noopener');
      } catch {
        /* ignore */
      }
    });
    return true;
  }
  try {
    window.open(url, '_blank', 'noopener');
  } catch {
    /* ignore */
  }
  return true;
}

let installed = false;

/** Перехват кликов по внешним ссылкам и window.open('https://…') — один раз на окно. */
export function installExternalLinks(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;

  document.addEventListener(
    'click',
    (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const target = e.target as Element | null;
      const a = (target?.closest?.('a[href]') ?? null) as HTMLAnchorElement | null;
      if (!a) return;
      const href = a.getAttribute('href') || '';
      if (!isExternalUrl(href)) return;
      // В браузере пусть работает как обычно (новая вкладка), в приложении — системный браузер.
      if (!tauriInvoke()) return;
      e.preventDefault();
      openExternal(a.href || href);
    },
    true
  );

  const nativeOpen = window.open.bind(window);
  window.open = function (url?: string | URL, targetName?: string, features?: string): Window | null {
    const raw = typeof url === 'string' ? url : url ? String(url) : '';
    if (tauriInvoke() && raw && isExternalUrl(raw)) {
      openExternal(raw);
      return null;
    }
    return nativeOpen(url as string | URL | undefined, targetName, features);
  } as typeof window.open;
}
