/**
 * Обновление приложения: проверка через локальный сервер (в приложении Project Tor)
 * или напрямую с сайта (в браузере), загрузка установщика и его запуск.
 */
import { localRequest } from './localModel';
import { parseUpdateManifest, type UpdateManifest } from '@panel/core';

/** Среда, в которой открыто приложение (отвечает локальный сервер). */
export interface UpdateEnv {
  version: string;
  platform: string;
  arch: string;
  canInstall: boolean;
  desktop: boolean;
}

/** Результат проверки обновлений. */
export interface UpdateCheckResult {
  manifest: UpdateManifest;
  env: UpdateEnv;
}

/** Фоновая задача установки обновления. */
export interface UpdateJob {
  id: string;
  kind: 'update';
  label: string;
  received: number;
  total: number;
  state: 'running' | 'done' | 'error';
  error?: string;
  installerPath?: string;
  version?: string;
  build?: string;
}

type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

/** Функция вызова команд Tauri, если окно открыто в приложении (а не в браузере). */
export function tauriInvoke(): Invoke | null {
  const t = (window as unknown as { __TAURI__?: { core?: { invoke?: Invoke } } }).__TAURI__;
  return t?.core?.invoke ? t.core.invoke.bind(t.core) : null;
}

/**
 * Проверка обновлений: в приложении спрашиваем локальный сервер (он сам сходит
 * за update.json, без проблем с CORS), в браузере читаем update.json с сайта.
 */
export async function checkUpdate(): Promise<UpdateCheckResult> {
  try {
    const r = await localRequest<{ manifest: unknown; env: UpdateEnv }>('/api/update/check');
    return { manifest: parseUpdateManifest(r.manifest), env: r.env };
  } catch (err) {
    const e = err as Error & { httpStatus?: number };
    // Локальный сервер ответил и объяснил причину (не сеть и не «старый сервер»).
    if (e.httpStatus && e.httpStatus !== 404 && e.httpStatus !== 405) throw new Error(e.message);
    // Иначе — работаем как сайт: файл обновлений лежит рядом с index.html.
  }
  let res: Response;
  try {
    res = await fetch('/update.json?t=' + Date.now(), { cache: 'no-store' });
  } catch {
    throw new Error('Не удалось проверить обновления — проверь интернет и повтори');
  }
  if (!res.ok) throw new Error('Файл обновлений не найден на сайте (HTTP ' + res.status + ')');
  const text = await res.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('Сайт вернул страницу вместо файла обновлений — попробуй позже');
  }
  return {
    manifest: parseUpdateManifest(json),
    env: { version: '', platform: '', arch: '', canInstall: false, desktop: false }
  };
}

/** Установка обновления в приложении: загрузка установщика и его запуск. */
export const updateApi = {
  /** Начинает скачивание установщика. */
  install: () => localRequest<UpdateJob>('/api/update/install', { method: 'POST' }),
  /** Состояние задачи. */
  job: (id: string) => localRequest<UpdateJob>('/api/update/jobs/' + encodeURIComponent(id)),
  /** Запускает готовый установщик и закрывает приложение; false — если это не приложение. */
  runInstaller: (path: string): Promise<boolean> => {
    const invoke = tauriInvoke();
    if (!invoke) return Promise.resolve(false);
    return invoke('run_update_installer', { path }).then(() => true);
  }
};
