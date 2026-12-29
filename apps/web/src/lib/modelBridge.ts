/**
 * Клиент мостов Antigravity и Zed: список бесплатных моделей и состояние
 * провайдеров берём у локального сервера Project Tor (GET /api/bridge/status).
 * Ключ MiniMax для них не нужен: Antigravity идёт через CLI agy, Zed — по
 * токену аккаунта Zed на машине человека.
 */
import { getServerUrl, getToken } from './api';

export interface BridgeModelEntry {
  key: string;
  id: string;
  name: string;
  note?: string;
  provider?: string;
}

export interface BridgeProviderStatus {
  id: 'antigravity' | 'zed';
  title: string;
  available: boolean;
  note: string;
  models: BridgeModelEntry[];
}

export interface BridgeStatus {
  providers: BridgeProviderStatus[];
  models: string[];
}

/** Как часто переспрашивать сервер о мостах (agy models и каталог Zed). */
const TTL_OK = 45000;
let cache: { at: number; data: BridgeStatus } | null = null;
let inflight: Promise<BridgeStatus | null> | null = null;

/** Сбросить кэш: следующий запрос пойдёт на сервер. */
export function resetBridgeCache(): void {
  cache = null;
  inflight = null;
}

async function requestStatus(refresh: boolean): Promise<BridgeStatus | null> {
  const token = getToken();
  const base = getServerUrl();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const res = await fetch(base + '/api/bridge/status' + (refresh ? '?refresh=1' : ''), {
      headers: token ? { authorization: 'Bearer ' + token } : undefined,
      signal: controller.signal
    });
    if (!res.ok) return null;
    const data = (await res.json()) as BridgeStatus;
    if (!data || !Array.isArray(data.providers) || !Array.isArray(data.models)) return null;
    cache = { at: Date.now(), data };
    return data;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Состояние мостов. Без сервера (или пока он проверяет CLI) возвращает null —
 * список моделей просто останется без Antigravity и Zed.
 */
export async function getBridgeStatus(opts?: { refresh?: boolean }): Promise<BridgeStatus | null> {
  const refresh = !!opts?.refresh;
  if (refresh) resetBridgeCache();
  if (!refresh && cache && Date.now() - cache.at < TTL_OK) return cache.data;
  if (inflight) return inflight;
  inflight = requestStatus(refresh).finally(() => {
    inflight = null;
  });
  return inflight;
}
