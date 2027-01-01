/**
 * Клиент локальной ИИ: ходит в локальную панель (панель живёт рядом с человеком).
 */
import { getServerUrl, getToken } from './api';
import type { InstalledModel, LocalStatus, RuntimeVariant, ServingInfo } from '@panel/core';

/** Настройка движка: «auto» — подобрать под видеокарту, или вариант явно. */
export type RuntimePref = 'auto' | RuntimeVariant;
export const RUNTIME_PREF_KEY = 'panel.localRuntime';

/** Выбранный вариант движка (по умолчанию — авто). */
export function getRuntimePref(): RuntimePref {
  try {
    const raw = localStorage.getItem(RUNTIME_PREF_KEY) ?? '';
    return raw === 'cpu' || raw === 'vulkan' || raw === 'cuda' || raw === 'metal' ? raw : 'auto';
  } catch {
    return 'auto';
  }
}

/** Запоминает выбранный вариант движка. */
export function setRuntimePref(pref: RuntimePref): void {
  try {
    if (pref === 'auto') localStorage.removeItem(RUNTIME_PREF_KEY);
    else localStorage.setItem(RUNTIME_PREF_KEY, pref);
  } catch {
    /* хранилище недоступно */
  }
}

/** Настройка окна модели: «auto» — подбирать самим, число — вручную. */
export type LocalCtxPref = 'auto' | number;
export const LOCAL_CTX_KEY = 'panel.localCtx';

/** Выбранное пользователем окно модели (по умолчанию — авто). */
export function getLocalCtxPref(): LocalCtxPref {
  try {
    const raw = localStorage.getItem(LOCAL_CTX_KEY) ?? '';
    if (raw === 'auto' || raw === '') return 'auto';
    const n = Number(raw);
    return Number.isFinite(n) && n >= 512 ? Math.round(n) : 'auto';
  } catch {
    return 'auto';
  }
}

/** Запоминает выбранное окно модели. */
export function setLocalCtxPref(pref: LocalCtxPref): void {
  try {
    if (pref === 'auto') localStorage.removeItem(LOCAL_CTX_KEY);
    else localStorage.setItem(LOCAL_CTX_KEY, String(pref));
  } catch {
    /* хранилище недоступно */
  }
}

/** Фоновая задача установки. */
export interface LocalJob {
  id: string;
  kind: 'model' | 'runtime';
  label: string;
  received: number;
  total: number;
  state: 'running' | 'done' | 'error';
  error?: string;
}

/** Понятный текст ошибки вместо технического «not found» / «Failed to fetch». */
function explain(raw: string, status: number): string {
  const text = raw.trim();
  if (!text) return 'Сервер ответил ошибкой ' + status;
  if (/not found/i.test(text)) {
    return 'Сервер не нашёл этот раздел (not found). Похоже, работает старая версия сервера или в настройках указан адрес другого сервера — обнови Project Tor.';
  }
  if (/Body cannot be empty/i.test(text)) {
    return 'Сервер старой версии не принял пустой запрос — обнови Project Tor до последней сборки.';
  }
  if (status === 401 || status === 403) {
    return 'Сервер просит войти в аккаунт: открой «Настройки → Аккаунт», войди и повтори.';
  }
  return text;
}

/** Запрос к локальному серверу Project Tor с понятными ошибками. */
export async function localRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const base = getServerUrl();
  // content-type ставим только когда есть тело: иначе Fastify отвечает
  // 400 «Body cannot be empty when content-type is set to 'application/json'».
  const hasBody = init.body !== undefined && init.body !== null && init.body !== '';
  let res: Response;
  try {
    res = await fetch(base + path, {
      ...init,
      headers: {
        ...(hasBody ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: 'Bearer ' + token } : {}),
        ...(init.headers ?? {})
      }
    });
  } catch {
    throw new Error(
      'Локальный сервер Project Tor не отвечает (' + base + '). Локальные модели работают только в приложении Project Tor на компьютере — открой его и повтори.'
    );
  }
  const text = await res.text();
  let data: any = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      // По адресу отвечает не сервер Project Tor, а веб-страница (например, сам сайт).
      throw new Error(
        'По адресу ' + base + ' отвечает веб-страница, а не сервер Project Tor. Локальные модели ставятся и запускаются только на компьютере, в приложении Project Tor.'
      );
    }
  }
  if (!res.ok) {
    const raw = [data?.error, data?.message].filter(Boolean).join(': ');
    const err = new Error(explain(raw, res.status)) as Error & { data?: unknown; httpStatus?: number };
    err.data = data;
    err.httpStatus = res.status;
    throw err;
  }
  return data as T;
}

/** Модель в результатах поиска Hugging Face. */
export interface HfModelHit {
  id: string;
  downloads: number;
  likes: number;
  pipelineTag?: string;
  gated: boolean;
  params: string;
  updatedAt?: string;
}

/** GGUF-файл репозитория Hugging Face. */
export interface HfFile {
  file: string;
  name: string;
  sizeBytes: number;
  quant: string;
}

/** Клиент локальной ИИ. */
export const localApi = {
  /** Состояние: движки, модели, что запущено. */
  status: () => localRequest<LocalStatus>('/api/local/status'),

  /** Задание по id. */
  job: (id: string) => localRequest<LocalJob>('/api/local/jobs/' + encodeURIComponent(id)),

  /** Ставит модель из каталога. */
  installModel: (id: string) =>
    localRequest<LocalJob>('/api/local/model/' + encodeURIComponent(id) + '/install', { method: 'POST' }),

  /** Ставит движок: 'auto' — подобрать под видеокарту, или вариант (cpu/vulkan/cuda/metal). */
  installRuntime: (variant?: RuntimeVariant | 'auto') =>
    localRequest<LocalJob>('/api/local/runtime/install', {
      method: 'POST',
      body: JSON.stringify({ variant: variant ?? 'auto' })
    }),

  /** Запускает модель. ctx: 'auto' (или не задан) — окно подбирается само, число — вручную. */
  serve: (file: string, ctx?: 'auto' | number) =>
    localRequest<ServingInfo>('/api/local/serve', {
      method: 'POST',
      body: JSON.stringify({ file, ctx: ctx ?? 'auto' })
    }),

  /** Останавливает модель. */
  stop: () => localRequest<{ ok: boolean }>('/api/local/stop', { method: 'POST' }),

  /** Поиск GGUF-моделей на Hugging Face (по популярности). */
  searchHf: (query: string, limit?: number) =>
    localRequest<{ models: HfModelHit[] }>(
      '/api/local/hf/search?q=' + encodeURIComponent(query) + (limit ? '&limit=' + limit : '')
    ),

  /** GGUF-файлы репозитория Hugging Face с размерами. */
  hfFiles: (repo: string) =>
    localRequest<{ repo: string; downloads: number; likes: number; gated: boolean; files: HfFile[] }>(
      '/api/local/hf/files?repo=' + encodeURIComponent(repo)
    ),

  /** Установка GGUF-файла с Hugging Face в фоне. */
  installHf: (repo: string, file: string) =>
    localRequest<LocalJob>('/api/local/hf/install', { method: 'POST', body: JSON.stringify({ repo, file }) }),

  /** Удаляет модель. */
  remove: (file: string) =>
    localRequest<{ ok: boolean }>('/api/local/model?file=' + encodeURIComponent(file), { method: 'DELETE' })
};

export type { InstalledModel, LocalStatus, RuntimeVariant, ServingInfo };
