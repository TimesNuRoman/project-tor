/**
 * Обновление приложения: проверка через локальный сервер (в приложении Project Tor),
 * напрямую из релизов GitHub (на сайте и в браузере) или из update.json на сайте,
 * загрузка установщика и его запуск.
 */
import { localRequest } from './localModel';
import {
  UPDATE_GITHUB_REPO,
  parseGithubRelease,
  parseUpdateManifest,
  type UpdateManifest
} from '@panel/core';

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

const EMPTY_ENV: UpdateEnv = { version: '', platform: '', arch: '', canInstall: false, desktop: false };

/** Адрес последнего релиза GitHub (публичный репозиторий — токен не нужен). */
export function githubReleaseApiUrl(repo = UPDATE_GITHUB_REPO): string {
  return 'https://api.github.com/repos/' + repo + '/releases/latest';
}

/**
 * Проверка обновлений:
 * 1) в приложении — локальный сервер (он сам сходит за релизом GitHub или update.json, без CORS);
 * 2) в браузере — сначала релиз GitHub напрямую, затем update.json рядом с сайтом.
 */
export async function checkUpdate(): Promise<UpdateCheckResult> {
  try {
    const r = await localRequest<{ manifest: unknown; env: UpdateEnv }>('/api/update/check');
    return { manifest: parseUpdateManifest(r.manifest), env: r.env };
  } catch (err) {
    const e = err as Error & { httpStatus?: number };
    // Локальный сервер ответил и объяснил причину (не сеть и не «старый сервер»).
    if (e.httpStatus && e.httpStatus !== 404 && e.httpStatus !== 405) throw new Error(e.message);
    // Иначе — работаем как сайт: спрашиваем GitHub и файл обновлений на сайте.
  }
  let ghErr = '';
  try {
    const res = await fetch(githubReleaseApiUrl(), {
      headers: { accept: 'application/vnd.github+json' },
      cache: 'no-store'
    });
    if (res.status === 404) ghErr = 'На GitHub пока нет релизов';
    else if (!res.ok) ghErr = 'GitHub ответил ошибкой ' + res.status;
    else {
      const json: unknown = await res.json();
      return { manifest: parseGithubRelease(json, UPDATE_GITHUB_REPO), env: EMPTY_ENV };
    }
  } catch (err) {
    ghErr = (err as Error)?.message ?? 'GitHub не отвечает';
  }
  let res: Response;
  try {
    res = await fetch('/update.json?t=' + Date.now(), { cache: 'no-store' });
  } catch {
    throw new Error('Не удалось проверить обновления — проверь интернет и повтори');
  }
  if (!res.ok) {
    throw new Error(
      ghErr
        ? 'Не удалось проверить обновления: ' + ghErr + ', а файл на сайте — HTTP ' + res.status
        : 'Файл обновлений не найден на сайте (HTTP ' + res.status + ')'
    );
  }
  const text = await res.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('Сайт вернул страницу вместо файла обновлений — попробуй позже');
  }
  return {
    manifest: parseUpdateManifest(json),
    env: EMPTY_ENV
  };
}

let cachedCheck: { at: number; promise: Promise<UpdateCheckResult> } | null = null;

/** Проверка обновлений с кэшем на несколько минут — для автоматического предложения обновиться. */
export function checkUpdateCached(maxAgeMs = 5 * 60 * 1000): Promise<UpdateCheckResult> {
  if (cachedCheck && Date.now() - cachedCheck.at < maxAgeMs) return cachedCheck.promise;
  const promise = checkUpdate();
  cachedCheck = { at: Date.now(), promise };
  promise.catch(() => {
    if (cachedCheck?.promise === promise) cachedCheck = null;
  });
  return promise;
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
