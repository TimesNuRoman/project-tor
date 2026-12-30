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
  getLocalKey,
  getServerUrl,
  getToken,
  setLocalKey,
  setServerUrl,
  setToken,
  type ProjectMeta,
  type User
} from './api';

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

function buildModels(_key: string): string[] {
  // Модели MiniMax видны всегда: без ключа они просто помечены как требующие ключа
  return Array.from(new Set([...MINIMAX_MODELS, ...FREE_MODELS]));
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

export const useCloud = create<CloudState>((set, get) => ({
  serverEnabled: !!localStorage.getItem('panel.serverUrl'),
  serverUrl: getServerUrl(),
  token: getToken(),
  user: null,
  projects: [],
  projectId: null,
  rev: 0,
  localKey: getLocalKey(),
  chatModel:
    localStorage.getItem('panel.chatModel') ??
    (getLocalKey() ? 'MiniMax-M3.1-Flash' : 'pollinations/openai-fast'),
  models: buildModels(getLocalKey()),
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
    const base = buildModels(get().localKey);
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

  setModel: (m) => {
    localStorage.setItem('panel.chatModel', m);
    set({ chatModel: m });
  },
  setLocalKey: (key) => {
    setLocalKey(key);
    const bridged = get().models.filter((m) => isBridgeModel(m));
    set({
      localKey: key,
      models: Array.from(new Set([...buildModels(key), ...bridged])),
      chatModel: key ? 'MiniMax-M3.1-Flash' : 'pollinations/openai-fast'
    });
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
