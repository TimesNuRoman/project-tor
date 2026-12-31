import { create } from 'zustand';
import { normalizeReasoning, type ReasoningLevel } from './reasoning';
import { configureSync, pullFromServer, pushToServer } from './knowledge';
import { pullPluginsFromServer, pushPluginsToServer } from './plugins';
import { pullSkillsFromServer, pushSkillsToServer } from './skillTool';
import { pullPipelinesFromServer, pushPipelinesToServer } from './pipelineTool';
import { isBridgeModel, type Document } from '@panel/core';
import { getBridgeStatus } from './modelBridge';
import {
  api,
  getServerUrl,
  getToken,
  setServerUrl,
  setToken,
  type ProjectMeta,
  type User
} from './api';
import {
  PROVIDERS,
  PROVIDER_IDS,
  ensureCloudflareAccount,
  fetchProviderModels,
  fullModelId,
  providerDef,
  readCfAccount,
  readCfOauthClientId,
  readCfOauthEnabled,
  readCustomProvider,
  readProviderKeys,
  readProviderModels,
  writeCfAccount,
  writeCfOauthClientId,
  writeCfOauthEnabled,
  writeCustomProvider,
  writeProviderKeys,
  writeProviderModels,
  type CustomProvider,
  type ProviderId,
  type ProviderModel
} from './providers';

/** Синхронизация знаний с сервером: знания общие для аккаунта. */
async function syncKnowledge(): Promise<void> {
  const enabled = !!getServerUrl();
  const token = getToken();
  configureSync({ enabled, url: getServerUrl(), token });
  if (!enabled || !token) return;
  // Сначала отправляем локальное (оно может быть новее), потом забираем с сервера.
  await pushToServer();
  await pullFromServer();
  await pushPluginsToServer(getServerUrl(), token);
  await pullPluginsFromServer(getServerUrl(), token);
  await pushSkillsToServer(getServerUrl(), token);
  await pullSkillsFromServer(getServerUrl(), token);
  await pushPipelinesToServer(getServerUrl(), token);
  await pullPipelinesFromServer(getServerUrl(), token);
}

export const MINIMAX_MODELS = [
  'MiniMax-M4',
  'MiniMax-M4-Highspeed',
  'MiniMax-M3.1-Flash',
  'MiniMax-M3',
  'MiniMax-M2.7',
  'MiniMax-M2.5',
  'DeepSeek-Flash'
];

export const FREE_MODELS = [
  'pollinations/openai-fast',
  'pollinations/gpt-oss',
  'pollinations/gpt-oss-20b'
];

function buildModelList(
  keys: Record<string, string>,
  cached: Record<string, ProviderModel[]>,
  custom: CustomProvider,
  extra: string[] = []
): string[] {
  const out: string[] = [];
  for (const def of PROVIDERS) {
    const configured = def.id === 'custom' ? Boolean(custom.baseUrl) : Boolean(keys[def.id]);
    // Модели MiniMax видны всегда (без ключа помечены «нужен ключ»), остальные — после ключа.
    if (!configured && def.id !== 'minimax') continue;
    const list = cached[def.id]?.length ? cached[def.id] : def.id === 'custom' ? [] : def.fallback;
    for (const m of list) out.push(fullModelId(def.id, m.id));
  }
  return Array.from(new Set([...out, ...FREE_MODELS, ...extra]));
}

interface CloudState {
  /** Серверный режим выключен по умолчанию — приложение работает без сервера. */
  serverEnabled: boolean;
  serverUrl: string;
  token: string;
  user: User | null;
  projects: ProjectMeta[];
  projectId: string | null;
  rev: number;
  chatModel: string;
  models: string[];
  /** Мультитаск: основной агент (окно 80k) запускает сабагентов (окно 200k) с тем же контекстом. */
  multitask: boolean;
  /** Ветвление контекста: выкл | линейно (по одной ветке) | линейно + веер research. */
  branching: 'off' | 'linear' | 'fanout' | 'strict';
  /** Сила мышления модели агента. */
  reasoning: ReasoningLevel;
  localKey: string;
  setLocalKey(key: string): void;
  /** Ключи провайдеров (синхронизируются с личным сервером Project Tor). */
  providerKeys: Record<string, string>;
  providerModels: Record<string, ProviderModel[]>;
  /** Account ID Cloudflare Workers AI (синхронизируется с сервером). */
  cfAccount: string;
  /** OAuth-подключение Cloudflare: Client ID и флаг входа через OAuth. */
  cfOauthClientId: string;
  cfOauth: boolean;
  activeProvider: ProviderId;
  customProvider: CustomProvider;
  setActiveProvider(provider: ProviderId): void;
  loadAiKeys(): Promise<void>;
  setProviderKey(provider: ProviderId, key: string): Promise<void>;
  removeProviderKey(provider: ProviderId): Promise<void>;
  setCustomProvider(custom: CustomProvider): Promise<void>;
  setCfAccount(accountId: string): Promise<void>;
  loadProviderModels(provider: ProviderId, force?: boolean): Promise<ProviderModel[]>;
  status: string;
  error: string | null;
  busy: boolean;

  setServer(url: string): void;
  register(email: string, password: string): Promise<void>;
  login(email: string, password: string): Promise<void>;
  enterGuest(): Promise<void>;
  logout(): void;
  refresh(): Promise<void>;
  loadModel(): Promise<void>;
  restore(): Promise<void>;
  open(id: string): Promise<Document | null>;
  save(doc: Document): Promise<'saved' | 'conflict'>;
  setStatus(s: string): void;
  setModel(m: string): void;
  setMultitask(on: boolean): void;
  setBranching(mode: 'off' | 'linear' | 'fanout' | 'strict'): void;
  setReasoning(level: ReasoningLevel): void;
  loadModels(): Promise<void>;
}

function storedActiveProvider(): ProviderId {
  const raw = localStorage.getItem('panel.activeProvider');
  return raw && (PROVIDER_IDS as string[]).includes(raw) ? (raw as ProviderId) : 'minimax';
}

function applyAiKeysResponse(
  res: {
    keys?: Record<string, string>;
    custom?: { name?: string; baseUrl?: string };
    cloudflare?: { accountId?: string; oauthClientId?: string; oauth?: boolean };
  },
  current: {
    keys: Record<string, string>;
    custom: CustomProvider;
    cfAccount?: string;
    cfOauthClientId?: string;
    cfOauth?: boolean;
  }
): { keys: Record<string, string>; custom: CustomProvider; cfAccount: string; cfOauthClientId: string; cfOauth: boolean } {
  const keys: Record<string, string> = {};
  const rawKeys = res?.keys && typeof res.keys === 'object' ? res.keys : current.keys;
  for (const id of PROVIDER_IDS) {
    const v = String(rawKeys[id] ?? '').trim();
    if (v) keys[id] = v;
  }
  const custom: CustomProvider = {
    name: String(res?.custom?.name ?? current.custom.name ?? '').trim(),
    baseUrl: String(res?.custom?.baseUrl ?? current.custom.baseUrl ?? '').trim().replace(/\/+$/, '')
  };
  const rawAcc = String(res?.cloudflare?.accountId ?? '').trim();
  const cfAccount = /^[a-f0-9]{32}$/i.test(rawAcc)
    ? rawAcc
    : String(current.cfAccount ?? '').trim() || readCfAccount();
  const rawCid = String(res?.cloudflare?.oauthClientId ?? '').trim();
  const cfOauthClientId = rawCid || String(current.cfOauthClientId ?? '').trim() || readCfOauthClientId();
  const cfOauth =
    res?.cloudflare?.oauth !== undefined ? Boolean(res.cloudflare.oauth) : Boolean(current.cfOauth ?? readCfOauthEnabled());
  writeProviderKeys(keys);
  writeCustomProvider(custom);
  writeCfAccount(cfAccount);
  writeCfOauthClientId(cfOauthClientId);
  writeCfOauthEnabled(cfOauth);
  return { keys, custom, cfAccount, cfOauthClientId, cfOauth };
}

function bridgeExtras(models: string[]): string[] {
  return models.filter((m) => isBridgeModel(m));
}

const initialKeys = readProviderKeys();
const initialModels = readProviderModels();
const initialCustom = readCustomProvider();
const initialProvider =
  PROVIDER_IDS.find((id) => initialKeys[id]) ?? 'minimax';
const initialDefaultModel = initialKeys.minimax
  ? 'MiniMax-M3.1-Flash'
  : initialProvider !== 'minimax'
    ? fullModelId(initialProvider, (initialModels[initialProvider]?.[0]?.id ?? providerDef(initialProvider).fallback[0]?.id ?? ''))
    : 'pollinations/openai-fast';

export const useCloud = create<CloudState>((set, get) => ({
  serverEnabled: !!localStorage.getItem('panel.serverUrl'),
  serverUrl: getServerUrl(),
  token: getToken(),
  user: null,
  projects: [],
  projectId: null,
  rev: 0,
  localKey: initialKeys.minimax ?? '',
  providerKeys: initialKeys,
  providerModels: initialModels,
  cfAccount: readCfAccount(),
  cfOauthClientId: readCfOauthClientId(),
  cfOauth: readCfOauthEnabled(),
  activeProvider: storedActiveProvider(),
  customProvider: initialCustom,
  chatModel:
    localStorage.getItem('panel.chatModel') ??
    (initialDefaultModel || 'pollinations/openai-fast'),
  models: buildModelList(initialKeys, initialModels, initialCustom),
  multitask: localStorage.getItem('panel.multitask') !== '0',
  branching: ((): 'off' | 'linear' | 'fanout' | 'strict' => {
    const v = localStorage.getItem('panel.branching');
    return v === 'off' || v === 'linear' || v === 'strict' ? v : 'fanout';
  })(),
  reasoning: normalizeReasoning(localStorage.getItem('panel.reasoning')),
  status: '',
  error: null,
  busy: false,

  setServer: (url) => {
    setServerUrl(url);
    set({ serverUrl: getServerUrl(), user: null, projects: [], projectId: null, error: null });
  },

  register: async (email, password) => {
    set({ busy: true, error: null });
    try {
      let res: { token: string; user: User };
      try {
        res = await api.register(email, password);
      } catch (err) {
        const conflict = (err as Error & { data?: { error?: string } }).data?.error === 'email already registered';
        if (!conflict) throw err;
        res = await api.login(email, password);
      }
      setToken(res.token);
      set({ token: res.token, user: res.user });
      await get().refresh();
    } catch (e) {
      set({ error: (e as Error).message });
      throw e;
    } finally {
      set({ busy: false });
    }
  },

  login: async (email, password) => {
    set({ busy: true, error: null });
    try {
      const res = await api.login(email, password);
      setToken(res.token);
      set({ token: res.token, user: res.user });
      await get().refresh();
    } catch (e) {
      set({ error: (e as Error).message });
      throw e;
    } finally {
      set({ busy: false });
    }
  },

  enterGuest: async () => {
    set({ busy: true, error: null });
    try {
      const res = await api.guest();
      setToken(res.token);
      set({ token: res.token, user: res.user });
      await get().refresh();
    } catch (e) {
      set({ error: (e as Error).message });
      throw e;
    } finally {
      set({ busy: false });
    }
  },

  logout: () => {
    setToken('');
    set({ token: '', user: null, projects: [], projectId: null, rev: 0 });
  },

  refresh: async () => {
    if (!get().serverEnabled) {
      set({ status: 'локальный режим', projects: [] });
      return;
    }
    try {
      const { projects } = await api.listProjects();
      set({ projects });
    } catch (e) {
      set({ error: (e as Error).message });
    }
  },

  restore: async () => {
    if (!get().serverEnabled) {
      set({ status: 'локальный режим' });
      configureSync({ enabled: false, url: '', token: '' });
      return;
    }
    if (get().token) {
      try {
        const { user } = await api.me();
        set({ user });
        await get().loadAiKeys();
        await get().refresh();
        await syncKnowledge();
        return;
      } catch {
        setToken('');
        set({ token: '', user: null });
      }
    }
    // без регистрации: сразу гостевая сессия
    try {
      const res = await api.guest();
      setToken(res.token);
      set({ token: res.token, user: res.user, status: 'Гостевая сессия активна' });
      await get().loadAiKeys();
      await get().refresh();
      await syncKnowledge();
    } catch {
      set({ status: 'Локальный режим — сервер не подключён', error: null });
    }
  },

  /** Синхронизация знаний с сервером: забираем и отдаём. */
  syncKnowledge: async () => {
    await syncKnowledge();
  },

  loadModel: async () => {
    if (!get().serverEnabled) return;
    try {
      const health = await api.health();
      // Сервер может не знать модель (старый или урезанный ответ) — не затираем выбор.
      if (health?.chatModel) set({ chatModel: health.chatModel });
    } catch {
      /* сервер недоступен — оставляем модель по умолчанию */
    }
  },

  loadModels: async () => {
    const base = buildModelList(get().providerKeys, get().providerModels, get().customProvider);
    let remote: string[] = [];
    if (get().serverEnabled) {
      try {
        remote = (await api.models()).models ?? [];
      } catch {
        /* сервера нет — остаются бесплатные модели Pollinations */
      }
    }
    // Бесплатные модели мостов: Antigravity (CLI agy) и Zed (аккаунт Zed).
    let bridged: string[] = [];
    try {
      bridged = (await getBridgeStatus())?.models ?? [];
    } catch {
      /* мосты недоступны — список работает как раньше */
    }
    set({ models: Array.from(new Set([...base, ...remote, ...bridged])) });
  },

  setActiveProvider: (provider) => {
    localStorage.setItem('panel.activeProvider', provider);
    set({ activeProvider: provider });
  },

  loadAiKeys: async () => {
    if (get().serverEnabled && get().token) {
      try {
        const res = await api.aiKeys();
        const merged = applyAiKeysResponse(res, {
          keys: get().providerKeys,
          custom: get().customProvider,
          cfAccount: get().cfAccount,
          cfOauthClientId: get().cfOauthClientId,
          cfOauth: get().cfOauth
        });
        set({
          providerKeys: merged.keys,
          customProvider: merged.custom,
          cfAccount: merged.cfAccount,
          cfOauthClientId: merged.cfOauthClientId,
          cfOauth: merged.cfOauth,
          localKey: merged.keys.minimax ?? '',
          models: buildModelList(merged.keys, get().providerModels, merged.custom, bridgeExtras(get().models))
        });
      } catch {
        /* сервер недоступен — работаем с локальным кэшем */
      }
    }
    const keys = get().providerKeys;
    const custom = get().customProvider;
    for (const id of PROVIDER_IDS) {
      if (id === 'minimax') continue;
      if (keys[id] || (id === 'custom' && custom.baseUrl)) {
        void get().loadProviderModels(id, false).catch(() => undefined);
      }
    }
  },

  loadProviderModels: async (provider, force = false) => {
    const def = providerDef(provider);
    if (provider === 'minimax') return def.fallback;
    const cached = get().providerModels[provider];
    if (!force && cached?.length) return cached;
    const custom = get().customProvider;
    if (provider === 'custom' && !custom.baseUrl) {
      throw new Error('Сначала укажи Base URL своего API');
    }
    const key = get().providerKeys[provider] ?? '';
    if (provider !== 'custom' && !key) {
      const fallback = def.fallback;
      if (!cached?.length) return fallback;
      return cached;
    }
    const list = await fetchProviderModels(provider, key, custom);
    const next = { ...get().providerModels, [provider]: list };
    writeProviderModels(next);
    set({
      providerModels: next,
      models: buildModelList(get().providerKeys, next, get().customProvider, bridgeExtras(get().models))
    });
    return list;
  },

  setProviderKey: async (provider, key) => {
    const clean = key.trim();
    const nextKeys = { ...get().providerKeys };
    if (clean) nextKeys[provider] = clean;
    else delete nextKeys[provider];
    writeProviderKeys(nextKeys);
    set({
      providerKeys: nextKeys,
      localKey: nextKeys.minimax ?? '',
      models: buildModelList(nextKeys, get().providerModels, get().customProvider, bridgeExtras(get().models))
    });
    if (get().serverEnabled && get().token) {
      try {
        const res = clean ? await api.setAiKey(provider, clean) : await api.deleteAiKey(provider);
        const merged = applyAiKeysResponse(res, { keys: get().providerKeys, custom: get().customProvider, cfAccount: get().cfAccount, cfOauthClientId: get().cfOauthClientId, cfOauth: get().cfOauth });
        set({
          providerKeys: merged.keys,
          customProvider: merged.custom,
          cfAccount: merged.cfAccount,
          cfOauthClientId: merged.cfOauthClientId,
          cfOauth: merged.cfOauth,
          localKey: merged.keys.minimax ?? '',
          models: buildModelList(merged.keys, get().providerModels, merged.custom, bridgeExtras(get().models))
        });
      } catch (err) {
        throw new Error('Ключ сохранён в браузере, но не на сервере: ' + ((err as Error)?.message ?? 'ошибка'));
      }
    }
    if (provider === 'cloudflare' && clean) {
      try {
        const acc = await ensureCloudflareAccount(clean, get().cfAccount);
        if (acc && acc !== get().cfAccount) await get().setCfAccount(acc);
      } catch {
        /* Account ID можно вписать вручную в настройках */
      }
    }
    if (clean || provider === 'custom') {
      try {
        await get().loadProviderModels(provider, true);
      } catch {
        /* при ошибке остаётся запасной список; подробности покажет проверка ключа */
      }
    }
  },

  removeProviderKey: async (provider) => {
    const nextKeys = { ...get().providerKeys };
    delete nextKeys[provider];
    writeProviderKeys(nextKeys);
    const nextModels = { ...get().providerModels };
    delete nextModels[provider];
    writeProviderModels(nextModels);
    set({
      providerKeys: nextKeys,
      providerModels: nextModels,
      localKey: nextKeys.minimax ?? '',
      models: buildModelList(nextKeys, nextModels, get().customProvider, bridgeExtras(get().models))
    });
    if (get().serverEnabled && get().token) {
      try {
        const res = await api.deleteAiKey(provider);
        const merged = applyAiKeysResponse(res, { keys: get().providerKeys, custom: get().customProvider, cfAccount: get().cfAccount, cfOauthClientId: get().cfOauthClientId, cfOauth: get().cfOauth });
        set({
          providerKeys: merged.keys,
          customProvider: merged.custom,
          cfAccount: merged.cfAccount,
          cfOauthClientId: merged.cfOauthClientId,
          cfOauth: merged.cfOauth,
          localKey: merged.keys.minimax ?? '',
          models: buildModelList(merged.keys, nextModels, merged.custom, bridgeExtras(get().models))
        });
      } catch (err) {
        throw new Error('Ключ удалён в браузере, но не на сервере: ' + ((err as Error)?.message ?? 'ошибка'));
      }
    }
  },

  setCustomProvider: async (custom) => {
    const clean: CustomProvider = {
      name: String(custom?.name ?? '').trim().slice(0, 60),
      baseUrl: String(custom?.baseUrl ?? '').trim().replace(/\s+/g, '').replace(/\/+$/, '')
    };
    writeCustomProvider(clean);
    set({
      customProvider: clean,
      models: buildModelList(get().providerKeys, get().providerModels, clean, bridgeExtras(get().models))
    });
    if (get().serverEnabled && get().token) {
      try {
        const res = await api.setAiCustom(clean);
        const merged = applyAiKeysResponse(res, { keys: get().providerKeys, custom: clean, cfAccount: get().cfAccount, cfOauthClientId: get().cfOauthClientId, cfOauth: get().cfOauth });
        set({
          providerKeys: merged.keys,
          customProvider: merged.custom,
          cfAccount: merged.cfAccount,
          cfOauthClientId: merged.cfOauthClientId,
          cfOauth: merged.cfOauth,
          localKey: merged.keys.minimax ?? '',
          models: buildModelList(merged.keys, get().providerModels, merged.custom, bridgeExtras(get().models))
        });
      } catch (err) {
        throw new Error('Адрес сохранён в браузере, но не на сервере: ' + ((err as Error)?.message ?? 'ошибка'));
      }
    }
  },

  setCfAccount: async (accountId) => {
    const clean = /^[a-f0-9]{32}$/i.test(String(accountId ?? '').trim()) ? String(accountId).trim() : '';
    writeCfAccount(clean);
    set({
      cfAccount: clean,
      models: buildModelList(get().providerKeys, get().providerModels, get().customProvider, bridgeExtras(get().models))
    });
    if (get().serverEnabled && get().token) {
      try {
        const res = await api.setAiCloudflare(clean);
        const merged = applyAiKeysResponse(res, { keys: get().providerKeys, custom: get().customProvider, cfAccount: clean, cfOauthClientId: get().cfOauthClientId, cfOauth: get().cfOauth });
        set({
          providerKeys: merged.keys,
          customProvider: merged.custom,
          cfAccount: merged.cfAccount,
          cfOauthClientId: merged.cfOauthClientId,
          cfOauth: merged.cfOauth,
          localKey: merged.keys.minimax ?? '',
          models: buildModelList(merged.keys, get().providerModels, merged.custom, bridgeExtras(get().models))
        });
      } catch (err) {
        throw new Error('Account ID сохранён в браузере, но не на сервере: ' + ((err as Error)?.message ?? 'ошибка'));
      }
    }
  },

  setModel: (m) => {
    localStorage.setItem('panel.chatModel', m);
    set({ chatModel: m });
  },
  setLocalKey: (key) => {
    const clean = key.trim();
    const nextKeys = { ...get().providerKeys };
    if (clean) nextKeys.minimax = clean;
    else delete nextKeys.minimax;
    writeProviderKeys(nextKeys);
    const patch: Partial<CloudState> = {
      localKey: clean,
      providerKeys: nextKeys,
      models: buildModelList(nextKeys, get().providerModels, get().customProvider, bridgeExtras(get().models))
    };
    if (!clean && get().chatModel === 'MiniMax-M3.1-Flash') patch.chatModel = 'pollinations/openai-fast';
    set(patch);
    if (get().serverEnabled && get().token) {
      const req = clean ? api.setAiKey('minimax', clean) : api.deleteAiKey('minimax');
      void req.catch(() => undefined);
    }
  },
  setReasoning: (level) => {
    const v = normalizeReasoning(level);
    localStorage.setItem('panel.reasoning', v);
    set({ reasoning: v });
  },
  setMultitask: (on) => {
    localStorage.setItem('panel.multitask', on ? '1' : '0');
    set({ multitask: !!on });
  },
  setBranching: (mode) => {
    const v = mode === 'off' || mode === 'linear' || mode === 'strict' ? mode : 'fanout';
    localStorage.setItem('panel.branching', v);
    set({ branching: v });
  },

  open: async (id) => {
    try {
      const { project } = await api.loadProject(id);
      set({ projectId: project.id, rev: project.rev, status: 'Открыт проект «' + project.title + '»' });
      return project.doc;
    } catch (e) {
      set({ error: (e as Error).message });
      return null;
    }
  },

  save: async (doc) => {
    const { projectId, rev } = get();
    if (!projectId) {
      const created = await api.createProject(doc.nodes[0]?.name ?? 'Новый дизайн');
      set({ projectId: created.project.id, rev: created.project.rev });
      await api.saveProject(created.project.id, doc, created.project.rev);
      await get().refresh();
      set({ status: 'Проект создан и сохранён' });
      return 'saved';
    }
    try {
      const res = await api.saveProject(projectId, doc, rev);
      set({ rev: res.rev, status: 'Сохранено (rev ' + res.rev + ')' });
      return 'saved';
    } catch (e) {
      const err = e as Error & { data?: { serverRev?: number; doc?: Document } };
      if ((err as any)?.data?.error === 'conflict') {
        set({ status: 'Конфликт: серверная версия новее', error: 'conflict' });
        return 'conflict';
      }
      set({ error: err.message });
      throw e;
    }
  },

  setStatus: (status) => set({ status })
}));
