/**
 * Ключи провайдеров моделей хранятся на личном сервере Project Tor
 * (data/ai-keys.json, права 0600) и синхронизируются между браузером и десктопом.
 */
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { builtEnv } from './builtEnv.js';

export const AI_KEY_PROVIDERS = [
  'minimax',
  'openai',
  'anthropic',
  'google',
  'deepseek',
  'openrouter',
  'groq',
  'xai',
  'cloudflare',
  'custom'
] as const;

export type AiKeyProvider = (typeof AI_KEY_PROVIDERS)[number];

export interface AiCustomProvider {
  name: string;
  baseUrl: string;
}

interface Store {
  keys: Record<string, string>;
  custom?: { name?: string; baseUrl?: string };
  cloudflare?: {
    accountId?: string;
    oauthClientId?: string;
    oauth?: { refreshToken?: string; expiresAt?: number };
  };
  updatedAt?: number;
}

function dataRoot(): string {
  return process.env.PANEL_DATA_DIR ?? resolve(process.cwd(), 'data');
}

function storeFile(): string {
  return join(dataRoot(), 'ai-keys.json');
}

function isProvider(v: string): v is AiKeyProvider {
  return (AI_KEY_PROVIDERS as readonly string[]).includes(v);
}

function loadStore(): Store {
  let store: Store = { keys: {} };
  try {
    const raw = JSON.parse(readFileSync(storeFile(), 'utf8')) as Store;
    if (raw && typeof raw === 'object') {
      store = {
        keys: raw.keys && typeof raw.keys === 'object' ? { ...raw.keys } : {},
        ...(raw.custom && typeof raw.custom === 'object' ? { custom: raw.custom } : {}),
        ...(raw.cloudflare && typeof raw.cloudflare === 'object' ? { cloudflare: raw.cloudflare } : {}),
        ...(raw.updatedAt ? { updatedAt: raw.updatedAt } : {})
      };
    }
  } catch {
    /* файла ещё нет */
  }
  // Старый одиночный ключ из окружения/.env тоже виден как ключ MiniMax.
  if (!('minimax' in store.keys) && process.env.MINIMAX_API_KEY) {
    store.keys.minimax = process.env.MINIMAX_API_KEY;
  }
  return store;
}

function saveStore(store: Store): void {
  mkdirSync(dataRoot(), { recursive: true });
  store.updatedAt = Date.now();
  writeFileSync(storeFile(), JSON.stringify(store, null, 1), { encoding: 'utf8', mode: 0o600 });
  try {
    chmodSync(storeFile(), 0o600);
  } catch {
    /* Windows */
  }
}

export interface AiKeysResponse {
  keys: Record<string, string>;
  custom: AiCustomProvider;
  cloudflare: { accountId: string; oauthClientId: string; oauth: boolean };
}

export function getAiKeys(): AiKeysResponse {
  const s = loadStore();
  const keys: Record<string, string> = {};
  for (const id of AI_KEY_PROVIDERS) {
    const v = String(s.keys[id] ?? '').trim();
    if (v) keys[id] = v;
  }
  return {
    keys,
    custom: {
      name: String(s.custom?.name ?? '').trim(),
      baseUrl: String(s.custom?.baseUrl ?? '').trim()
    },
    cloudflare: {
      accountId: /^[a-f0-9]{32}$/i.test(String(s.cloudflare?.accountId ?? '').trim())
        ? String(s.cloudflare?.accountId).trim()
        : '',
      oauthClientId:
        String(s.cloudflare?.oauthClientId ?? '').trim() ||
        String(process.env.PANEL_CF_OAUTH_CLIENT_ID ?? '').trim() ||
        builtEnv('PANEL_CF_OAUTH_CLIENT_ID'),
      oauth: Boolean(String(s.cloudflare?.oauth?.refreshToken ?? '').trim())
    }
  };
}

export function setAiKey(providerRaw: unknown, keyRaw: unknown): AiKeysResponse {
  const provider = String(providerRaw ?? '').trim();
  if (!isProvider(provider)) throw new Error('неизвестный провайдер: ' + provider);
  const key = String(keyRaw ?? '').trim();
  if (!key && provider !== 'custom') throw new Error('нужен ключ');
  if (key.length > 4096) throw new Error('слишком длинный ключ');
  const store = loadStore();
  if (key) store.keys[provider] = key;
  else delete store.keys[provider];
  // Ручной API-токен заменяет OAuth-подключение Cloudflare.
  if (provider === 'cloudflare' && store.cloudflare?.oauth) {
    const { oauth, ...rest } = store.cloudflare;
    store.cloudflare = rest;
  }
  if (provider === 'minimax') process.env.MINIMAX_API_KEY = key;
  saveStore(store);
  return getAiKeys();
}

export function removeAiKey(providerRaw: unknown): AiKeysResponse {
  const provider = String(providerRaw ?? '').trim();
  if (!isProvider(provider)) throw new Error('неизвестный провайдер: ' + provider);
  const store = loadStore();
  delete store.keys[provider];
  if (provider === 'cloudflare' && store.cloudflare?.oauth) {
    const { oauth, ...rest } = store.cloudflare;
    store.cloudflare = rest;
  }
  if (provider === 'minimax') process.env.MINIMAX_API_KEY = '';
  saveStore(store);
  return getAiKeys();
}

export function setAiCloudflare(inputRaw: unknown): AiKeysResponse {
  const raw = (inputRaw && typeof inputRaw === 'object' ? inputRaw : {}) as { accountId?: unknown; oauthClientId?: unknown };
  const store = loadStore();
  const prev = store.cloudflare ?? {};
  let accountId = prev.accountId ?? '';
  if ('accountId' in raw) {
    const v = String(raw.accountId ?? '').trim();
    if (v && !/^[a-f0-9]{32}$/i.test(v)) throw new Error('Account ID Cloudflare — 32 шестнадцатеричных символа');
    accountId = v;
  }
  let oauthClientId = prev.oauthClientId ?? '';
  if ('oauthClientId' in raw) {
    const v = String(raw.oauthClientId ?? '').trim();
    if (v && !/^[A-Za-z0-9._-]{8,96}$/.test(v)) throw new Error('Client ID OAuth выглядит некорректно');
    oauthClientId = v;
  }
  store.cloudflare = { ...prev, accountId, oauthClientId };
  saveStore(store);
  return getAiKeys();
}

/** Состояние OAuth Cloudflare (если вход был через OAuth, а не ручным токеном). */
export function getCfOAuthState(): { clientId: string; refreshToken: string; expiresAt: number } {
  const s = loadStore();
  return {
    clientId: String(s.cloudflare?.oauthClientId ?? '').trim(),
    refreshToken: String(s.cloudflare?.oauth?.refreshToken ?? '').trim(),
    expiresAt: Number(s.cloudflare?.oauth?.expiresAt) || 0
  };
}

export function getCfApiToken(): string {
  return String(loadStore().keys.cloudflare ?? '').trim();
}

/** Сохранить токены OAuth Cloudflare (access — в keys.cloudflare, refresh — в cloudflare.oauth). */
export function saveCfOAuthTokens(input: {
  accessToken: string;
  refreshToken?: string;
  expiresIn?: number;
  accountId?: string;
  clientId?: string;
}): AiKeysResponse {
  const store = loadStore();
  const prev = store.cloudflare ?? {};
  const oauth = { ...(prev.oauth ?? {}) };
  if (input.refreshToken) oauth.refreshToken = input.refreshToken;
  oauth.expiresAt = Date.now() + Math.max(0, Number(input.expiresIn) || 0) * 1000;
  const accountId =
    input.accountId && /^[a-f0-9]{32}$/i.test(input.accountId) ? input.accountId : (prev.accountId ?? '');
  const oauthClientId = input.clientId ? String(input.clientId).trim() : (prev.oauthClientId ?? '');
  store.cloudflare = { ...prev, accountId, oauthClientId, oauth };
  store.keys.cloudflare = input.accessToken;
  saveStore(store);
  return getAiKeys();
}

export function setAiCustom(customRaw: unknown): AiKeysResponse {
  const raw = (customRaw && typeof customRaw === 'object' ? customRaw : {}) as { name?: unknown; baseUrl?: unknown };
  const name = String(raw.name ?? '').trim().slice(0, 60);
  const baseUrl = String(raw.baseUrl ?? '').trim().replace(/\s+/g, '').replace(/\/+$/, '');
  if (baseUrl && !/^https?:\/\/[^\s]+$/i.test(baseUrl)) {
    throw new Error('Base URL должен начинаться с http:// или https://');
  }
  if (baseUrl.length > 500) throw new Error('слишком длинный Base URL');
  const store = loadStore();
  store.custom = { name, baseUrl };
  saveStore(store);
  return getAiKeys();
}
