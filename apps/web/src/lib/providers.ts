import type { ReasoningLevel } from './reasoning';

/** Провайдеры платных моделей (плюс свой OpenAI-совместимый). */
export type ProviderId =
  | 'minimax'
  | 'openai'
  | 'anthropic'
  | 'google'
  | 'deepseek'
  | 'openrouter'
  | 'groq'
  | 'xai'
  | 'cloudflare'
  | 'custom';

export type ModelProvider = ProviderId | 'local' | 'antigravity' | 'zed' | 'pollinations';
export type ProviderProtocol = 'minimax' | 'anthropic' | 'openai';

export interface ProviderModel {
  id: string;
  name?: string;
  desc?: string;
}

export interface ProviderDef {
  id: ProviderId;
  title: string;
  short: string;
  protocol: ProviderProtocol;
  baseUrl: string;
  keyHint: string;
  keyUrl?: string;
  /** Запасной список моделей, если каталог API недоступен или ключа ещё нет. */
  fallback: ProviderModel[];
  /** Параметр лимита ответа в OpenAI-совместимом запросе. */
  tokenParam?: 'max_tokens' | 'max_completion_tokens';
  note?: string;
}

export interface CustomProvider {
  name: string;
  baseUrl: string;
}

export const PROVIDER_IDS: ProviderId[] = [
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
];

function m(id: string, desc = '', name = ''): ProviderModel {
  return { id, desc, name: name || id };
}

export const PROVIDERS: ProviderDef[] = [
  {
    id: 'minimax',
    title: 'MiniMax',
    short: 'MiniMax',
    protocol: 'minimax',
    baseUrl: 'https://api.minimax.io/v1',
    keyHint: 'sk-cp-… или sk-api-…',
    keyUrl: 'https://platform.minimax.io/',
    fallback: [
      m('MiniMax-M4', 'Самая умная — для сложных задач и больших макетов'),
      m('MiniMax-M4-Highspeed', 'Умная и быстрая'),
      m('MiniMax-M3.1-Flash', 'Быстрая — для большинства задач'),
      m('MiniMax-M3', 'Предыдущее поколение'),
      m('MiniMax-M2.7', 'Предыдущее поколение'),
      m('MiniMax-M2.5', 'Предыдущее поколение'),
      m('DeepSeek-Flash', 'Альтернативная модель')
    ]
  },
  {
    id: 'openai',
    title: 'OpenAI',
    short: 'OpenAI',
    protocol: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    keyHint: 'sk-…',
    keyUrl: 'https://platform.openai.com/api-keys',
    tokenParam: 'max_completion_tokens',
    note: 'GPT-5, GPT-4.1, o3 и другие модели OpenAI',
    fallback: [
      m('gpt-5', 'Флагманская модель OpenAI'),
      m('gpt-5-mini', 'Быстрая и недорогая GPT-5'),
      m('gpt-5-nano', 'Самая лёгкая GPT-5'),
      m('gpt-4.1', 'GPT-4.1 — универсальная'),
      m('gpt-4.1-mini', 'GPT-4.1 mini — быстрая'),
      m('gpt-4o', 'GPT-4o'),
      m('gpt-4o-mini', 'GPT-4o mini'),
      m('o3', 'Рассуждающая модель o3'),
      m('o4-mini', 'Рассуждающая o4-mini')
    ]
  },
  {
    id: 'anthropic',
    title: 'Anthropic (Claude)',
    short: 'Anthropic',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    keyHint: 'sk-ant-…',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    note: 'Claude Sonnet, Opus, Haiku',
    fallback: [
      m('claude-sonnet-4-6', 'Claude Sonnet 4.6 — баланс скорости и качества'),
      m('claude-opus-4-1', 'Claude Opus 4.1 — для сложных задач'),
      m('claude-sonnet-4-5', 'Claude Sonnet 4.5'),
      m('claude-haiku-4-5', 'Claude Haiku 4.5 — быстрая')
    ]
  },
  {
    id: 'google',
    title: 'Google Gemini',
    short: 'Google',
    protocol: 'openai',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    keyHint: 'AIza…',
    keyUrl: 'https://aistudio.google.com/apikey',
    note: 'Gemini Pro и Flash через OpenAI-совместимый API',
    fallback: [
      m('gemini-3.1-pro', 'Gemini 3.1 Pro'),
      m('gemini-3-pro', 'Gemini 3 Pro'),
      m('gemini-3.5-flash', 'Gemini 3.5 Flash — быстрая'),
      m('gemini-3-flash', 'Gemini 3 Flash'),
      m('gemini-2.5-pro', 'Gemini 2.5 Pro'),
      m('gemini-2.5-flash', 'Gemini 2.5 Flash')
    ]
  },
  {
    id: 'deepseek',
    title: 'DeepSeek',
    short: 'DeepSeek',
    protocol: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    keyHint: 'sk-…',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    note: 'DeepSeek Chat и Reasoner',
    fallback: [
      m('deepseek-chat', 'DeepSeek Chat — универсальная'),
      m('deepseek-reasoner', 'DeepSeek Reasoner — рассуждающая')
    ]
  },
  {
    id: 'openrouter',
    title: 'OpenRouter',
    short: 'OpenRouter',
    protocol: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    keyHint: 'sk-or-…',
    keyUrl: 'https://openrouter.ai/keys',
    note: 'Сотни моделей разных провайдеров через один ключ',
    fallback: [
      m('anthropic/claude-sonnet-4.5', 'Claude Sonnet 4.5 через OpenRouter'),
      m('openai/gpt-5', 'GPT-5 через OpenRouter'),
      m('google/gemini-2.5-pro', 'Gemini 2.5 Pro через OpenRouter'),
      m('deepseek/deepseek-chat', 'DeepSeek Chat через OpenRouter'),
      m('meta-llama/llama-3.3-70b-instruct', 'Llama 3.3 70B'),
      m('qwen/qwen3-coder', 'Qwen3 Coder')
    ]
  },
  {
    id: 'groq',
    title: 'Groq',
    short: 'Groq',
    protocol: 'openai',
    baseUrl: 'https://api.groq.com/openai/v1',
    keyHint: 'gsk_…',
    keyUrl: 'https://console.groq.com/keys',
    note: 'Очень быстрый вывод открытых моделей',
    fallback: [
      m('llama-3.3-70b-versatile', 'Llama 3.3 70B'),
      m('llama-3.1-8b-instant', 'Llama 3.1 8B Instant'),
      m('openai/gpt-oss-120b', 'GPT-OSS 120B'),
      m('openai/gpt-oss-20b', 'GPT-OSS 20B'),
      m('qwen/qwen3-32b', 'Qwen3 32B')
    ]
  },
  {
    id: 'xai',
    title: 'xAI (Grok)',
    short: 'xAI',
    protocol: 'openai',
    baseUrl: 'https://api.x.ai/v1',
    keyHint: 'xai-…',
    keyUrl: 'https://console.x.ai/',
    note: 'Grok 4 и Grok 3',
    fallback: [
      m('grok-4', 'Grok 4'),
      m('grok-3', 'Grok 3'),
      m('grok-3-mini', 'Grok 3 mini'),
      m('grok-code-fast-1', 'Grok Code Fast')
    ]
  },
  {
    id: 'cloudflare',
    title: 'Cloudflare Workers AI',
    short: 'Cloudflare',
    protocol: 'openai',
    baseUrl: 'https://api.cloudflare.com/client/v4/accounts',
    keyHint: 'API-токен Cloudflare (право Workers AI: Read)',
    keyUrl: 'https://dash.cloudflare.com/profile/api-tokens',
    note:
      'Любые модели Workers AI (@cf/…) через OpenAI-совместимый API. Нужен API-токен Cloudflare с доступом к Workers AI; Account ID определим по токену или впиши вручную.',
    fallback: [
      m('@cf/meta/llama-3.3-70b-instruct-fp8-fast', 'Llama 3.3 70B Instruct (fast)'),
      m('@cf/meta/llama-4-scout-17b-16e-instruct', 'Llama 4 Scout 17B'),
      m('@cf/qwen/qwen3-30b-a3b-fp8', 'Qwen3 30B A3B'),
      m('@cf/qwen/qwq-32b', 'QwQ 32B'),
      m('@cf/openai/gpt-oss-120b', 'GPT-OSS 120B'),
      m('@cf/openai/gpt-oss-20b', 'GPT-OSS 20B'),
      m('@cf/google/gemma-4-26b-a4b-it', 'Gemma 4 26B'),
      m('@cf/zai-org/glm-4.7-flash', 'GLM 4.7 Flash'),
      m('@cf/deepseek-ai/deepseek-r1-distill-qwen-32b', 'DeepSeek R1 Distill 32B'),
      m('@cf/mistralai/mistral-small-3.1-24b-instruct', 'Mistral Small 3.1 24B')
    ]
  },
  {
    id: 'custom',
    title: 'Свой API',
    short: 'Свой',
    protocol: 'openai',
    baseUrl: '',
    keyHint: 'необязательно, если API без ключа',
    note: 'Любой OpenAI-совместимый сервер: укажи Base URL (например https://api.example.com/v1)',
    fallback: []
  }
];

const PROVIDER_MAP = new Map<string, ProviderDef>(PROVIDERS.map((p) => [p.id, p]));

export function providerDef(id: ProviderId): ProviderDef {
  return PROVIDER_MAP.get(id) ?? PROVIDERS[0];
}

export function isProviderId(v: string): v is ProviderId {
  return PROVIDER_IDS.includes(v as ProviderId);
}

/** Определяет провайдера по id модели: openai/gpt-5, anthropic/claude…, MiniMax-M4 (старый формат). */
export function providerOfModel(model: string): ModelProvider {
  const s = String(model ?? '');
  if (s.startsWith('local/')) return 'local';
  if (s.startsWith('antigravity/')) return 'antigravity';
  if (s.startsWith('zed/')) return 'zed';
  if (s.startsWith('pollinations/')) return 'pollinations';
  const slash = s.indexOf('/');
  if (slash > 0) {
    const head = s.slice(0, slash).toLowerCase();
    if (isProviderId(head)) return head;
  }
  return 'minimax';
}

/** Имя модели для API провайдера без нашего префикса. */
export function modelNativeName(model: string): string {
  const s = String(model ?? '');
  const slash = s.indexOf('/');
  if (slash > 0) {
    const head = s.slice(0, slash).toLowerCase();
    if (isProviderId(head)) return s.slice(slash + 1);
  }
  if (s.startsWith('pollinations/')) return s.slice('pollinations/'.length);
  if (s.startsWith('local/')) return s.slice('local/'.length);
  return s;
}

/** Полный id модели для выбора: MiniMax оставляем без префикса (совместимость). */
export function fullModelId(provider: ProviderId, nativeId: string): string {
  return provider === 'minimax' ? nativeId : provider + '/' + nativeId;
}

export function providerTitle(id: ModelProvider): string {
  if (id === 'local') return 'Локальная';
  if (id === 'antigravity') return 'Antigravity';
  if (id === 'zed') return 'Zed';
  if (id === 'pollinations') return 'Pollinations';
  return providerDef(id).title;
}

export function providerBaseUrl(id: ProviderId, custom?: CustomProvider): string {
  if (id === 'custom') return normalizeBaseUrl(custom?.baseUrl ?? '');
  if (id === 'cloudflare') {
    const acc = readCfAccount();
    return acc ? 'https://api.cloudflare.com/client/v4/accounts/' + encodeURIComponent(acc) + '/ai/v1' : '';
  }
  return providerDef(id).baseUrl;
}

export function normalizeBaseUrl(url?: string): string {
  return String(url ?? '').trim().replace(/\s+/g, '').replace(/\/+$/, '');
}

// ---- Ключи и настройки в браузере (кэш; основной источник — сервер Project Tor) ----

const LS_KEYS = 'panel.providerKeys.v1';
const LS_CUSTOM = 'panel.customProvider.v1';
const LS_MODELS = 'panel.providerModels.v1';
const LS_CF_ACCOUNT = 'panel.cfAccount.v1';
const LS_CF_OAUTH_CLIENT = 'panel.cfOauthClientId.v1';
const LS_CF_OAUTH_ON = 'panel.cfOauth.v1';

function lsGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function lsSet(key: string, value: string): void {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    /* нет доступа к localStorage */
  }
}

export function readProviderKeys(): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    const raw = lsGet(LS_KEYS);
    const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    if (parsed && typeof parsed === 'object') {
      for (const id of PROVIDER_IDS) {
        const v = parsed[id];
        if (typeof v === 'string' && v.trim()) out[id] = v.trim();
      }
    }
  } catch {
    /* повреждённый кэш — начнём с чистого */
  }
  // Старый одиночный ключ MiniMax переносим в общий список.
  if (!('minimax' in out)) {
    const old = lsGet('panel.minimaxKey');
    if (old && old.trim()) out.minimax = old.trim();
  }
  return out;
}

export function writeProviderKeys(keys: Record<string, string>): void {
  const clean: Record<string, string> = {};
  for (const id of PROVIDER_IDS) {
    const v = String(keys[id] ?? '').trim();
    if (v) clean[id] = v;
  }
  lsSet(LS_KEYS, JSON.stringify(clean));
  // Совместимость со старыми версиями и tts/агентными подсистемами.
  if (clean.minimax) lsSet('panel.minimaxKey', clean.minimax);
  else lsSet('panel.minimaxKey', '');
}

export function getProviderKey(id: ModelProvider): string {
  if (!isProviderId(id)) return '';
  return readProviderKeys()[id] ?? '';
}

export function setCachedProviderKey(id: ProviderId, key: string): void {
  const keys = readProviderKeys();
  if (key.trim()) keys[id] = key.trim();
  else delete keys[id];
  writeProviderKeys(keys);
}

export function readCustomProvider(): CustomProvider {
  try {
    const raw = lsGet(LS_CUSTOM);
    const parsed = raw ? (JSON.parse(raw) as { name?: unknown; baseUrl?: unknown }) : null;
    return {
      name: typeof parsed?.name === 'string' ? parsed.name : '',
      baseUrl: typeof parsed?.baseUrl === 'string' ? parsed.baseUrl : ''
    };
  } catch {
    return { name: '', baseUrl: '' };
  }
}

export function writeCustomProvider(custom: CustomProvider): void {
  const clean: CustomProvider = {
    name: String(custom?.name ?? '').trim().slice(0, 60),
    baseUrl: normalizeBaseUrl(String(custom?.baseUrl ?? ''))
  };
  lsSet(LS_CUSTOM, clean.name || clean.baseUrl ? JSON.stringify(clean) : '');
}

export function readProviderModels(): Record<string, ProviderModel[]> {
  try {
    const raw = lsGet(LS_MODELS);
    const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    const out: Record<string, ProviderModel[]> = {};
    if (!parsed || typeof parsed !== 'object') return out;
    for (const id of PROVIDER_IDS) {
      const list = parsed[id];
      if (!Array.isArray(list)) continue;
      const models: ProviderModel[] = [];
      for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        const o = item as { id?: unknown; name?: unknown; desc?: unknown };
        const mid = String(o.id ?? '').trim();
        if (!mid) continue;
        models.push({
          id: mid,
          ...(o.name ? { name: String(o.name) } : {}),
          ...(o.desc ? { desc: String(o.desc) } : {})
        });
      }
      if (models.length) out[id] = models;
    }
    return out;
  } catch {
    return {};
  }
}

export function writeProviderModels(models: Record<string, ProviderModel[]>): void {
  try {
    const clean: Record<string, ProviderModel[]> = {};
    for (const id of PROVIDER_IDS) {
      const list = models[id];
      if (list && list.length) clean[id] = list.slice(0, 300);
    }
    lsSet(LS_MODELS, JSON.stringify(clean));
  } catch {
    /* переполнение localStorage не критично */
  }
}

/** Account ID Cloudflare для Workers AI (синхронизируется через сервер). */
export function readCfAccount(): string {
  const v = String(lsGet(LS_CF_ACCOUNT) ?? '').trim();
  return /^[a-f0-9]{32}$/i.test(v) ? v : '';
}

export function writeCfAccount(accountId: string): void {
  const v = String(accountId ?? '').trim();
  lsSet(LS_CF_ACCOUNT, /^[a-f0-9]{32}$/i.test(v) ? v : '');
}

/** OAuth-подключение Cloudflare: Client ID и флаг «вход выполнен через OAuth». */
export function readCfOauthClientId(): string {
  return String(lsGet(LS_CF_OAUTH_CLIENT) ?? '').trim();
}

export function writeCfOauthClientId(v: string): void {
  lsSet(LS_CF_OAUTH_CLIENT, String(v ?? '').trim());
}

export function readCfOauthEnabled(): boolean {
  return lsGet(LS_CF_OAUTH_ON) === '1';
}

export function writeCfOauthEnabled(on: boolean): void {
  lsSet(LS_CF_OAUTH_ON, on ? '1' : '');
}

/** Есть ли ключ (или настроенный адрес) для модели. */
export function hasKeyForModel(model: string): boolean {
  const provider = providerOfModel(model);
  if (provider === 'local' || provider === 'antigravity' || provider === 'zed' || provider === 'pollinations') return true;
  const keys = readProviderKeys();
  if (provider === 'custom') return Boolean(normalizeBaseUrl(readCustomProvider().baseUrl));
  return Boolean(keys[provider]);
}

// ---- Живой каталог моделей провайдера ----

const NON_CHAT_MODEL = /(embed|embedding|whisper|tts|dall-e|moderation|transcrib|audio|realtime|image|video|sora|babbage|davinci|curie|ada|search-preview|computer-use)/i;

function modelListFromJson(json: unknown, provider: ProviderId, fallback: ProviderModel[]): ProviderModel[] {
  const j = json as Record<string, unknown> | unknown[] | null;
  let raw: unknown[] = [];
  if (Array.isArray(j)) raw = j;
  else if (j && typeof j === 'object') {
    const o = j as Record<string, unknown>;
    if (Array.isArray(o.data)) raw = o.data;
    else if (Array.isArray(o.models)) raw = o.models;
  }
  const fallbackMap = new Map(fallback.map((f) => [f.id, f]));
  const seen = new Set<string>();
  const list: ProviderModel[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    let id = String(o.id ?? o.name ?? o.model ?? '').trim();
    if (!id) continue;
    if (id.startsWith('models/')) id = id.slice('models/'.length);
    if (provider !== 'openrouter' && NON_CHAT_MODEL.test(id)) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    const known = fallbackMap.get(id);
    const name = String(o.display_name ?? o.name ?? '').trim();
    list.push({
      id,
      name: name && name !== id ? name : known?.name ?? id,
      desc: known?.desc ?? ''
    });
  }
  // Сначала знакомые модели из запасного списка в их порядке, затем остальные по алфавиту.
  const order = new Map(fallback.map((f, i) => [f.id, i]));
  list.sort((a, b) => {
    const ai = order.has(a.id) ? order.get(a.id)! : 9999;
    const bi = order.has(b.id) ? order.get(b.id)! : 9999;
    if (ai !== bi) return ai - bi;
    return a.id.localeCompare(b.id);
  });
  return list;
}

/* ---- Cloudflare Workers AI: каталог моделей и Account ID ---- */

function cfServerCfg(): { url: string; token: string } | null {
  const url = String(lsGet('panel.serverUrl') ?? '').trim().replace(/\/+$/, '');
  const token = String(lsGet('panel.token') ?? '').trim();
  return url && token ? { url, token } : null;
}

async function cfFetch(path: string, token: string, init?: { method?: string; body?: unknown }): Promise<any> {
  const method = init?.method ?? 'GET';
  const isGraphql = path === '/graphql';
  const headers: Record<string, string> = { accept: 'application/json' };
  let url = 'https://api.cloudflare.com/client/v4' + path;
  let bodyText: string | undefined;
  if (init?.body !== undefined) {
    headers['content-type'] = 'application/json';
    bodyText = JSON.stringify(init.body);
  }
  const srv = cfServerCfg();
  if (srv) {
    // Через сервер Project Tor: у Cloudflare API нет CORS-заголовков, а токен и Account ID хранятся на сервере.
    const acc = readCfAccount();
    let viaServer = true;
    if (path === '/accounts') url = srv.url + '/api/cf/accounts';
    else if (isGraphql) url = srv.url + '/api/cf/graphql';
    else {
      const m = path.match(/^\/accounts\/[^/]+\/ai\/models\/search(\?.*)?$/);
      if (m) url = srv.url + '/api/cf/models' + (m[1] ?? '');
      else viaServer = false;
    }
    if (viaServer) {
      headers.authorization = 'Bearer ' + srv.token;
      if (token) headers['x-cf-token'] = token;
      if (acc) headers['x-cf-account'] = acc;
    } else {
      headers.authorization = 'Bearer ' + token;
    }
  } else {
    headers.authorization = 'Bearer ' + token;
  }
  let res: Response;
  try {
    res = await fetch(url, { method, headers, ...(bodyText !== undefined ? { body: bodyText } : {}) });
  } catch (err) {
    throw new Error('Не удалось связаться с Cloudflare (' + ((err as Error)?.message ?? 'сеть') + ')');
  }
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  if (!res.ok || (!isGraphql && json?.success === false)) {
    const detail = Array.isArray(json?.errors)
      ? json.errors
          .map((e: { message?: string }) => String(e?.message ?? ''))
          .filter(Boolean)
          .join('; ')
      : '';
    if (res.status === 401 || res.status === 403) {
      throw new Error(
        'Cloudflare отклонил токен (' + res.status + ') — проверь, что у него есть право Workers AI: Read' + (detail ? ' (' + detail + ')' : '')
      );
    }
    throw new Error('Cloudflare ответил кодом ' + res.status + (detail ? ': ' + detail : ''));
  }
  return json;
}

export interface CfUsage {
  used: number;
  limit: number;
  remaining: number;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  resetAt: number;
  models: { modelId: string; neurons: number; requests: number }[];
}

/** Бесплатный лимит Workers AI: 10 000 neurons в сутки (сброс в 00:00 UTC). */
export const CF_FREE_NEURONS_PER_DAY = 10000;

/** Сколько neurons Cloudflare съедено сегодня — из GraphQL-аналитики аккаунта. */
export async function fetchCloudflareUsage(token: string, accountOverride?: string): Promise<CfUsage> {
  if (!token) throw new Error('Сначала введи API-токен Cloudflare');
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const account = /^[a-f0-9]{32}$/i.test(String(accountOverride ?? '').trim())
    ? String(accountOverride).trim()
    : await ensureCloudflareAccount(token);
  const query =
    'query CfUsage($account: String!, $since: Date!) { viewer { accounts(filter: {accountTag: $account}) { ' +
    'aiInferenceAdaptiveGroups(limit: 100, filter: {date_geq: $since}, orderBy: [sum_totalNeurons_DESC]) { count ' +
    'sum { totalNeurons totalInputTokens totalOutputTokens } dimensions { modelId date requestSource } } } } }';
  let json: any = null;
  try {
    json = await cfFetch('/graphql', token, { method: 'POST', body: { query, variables: { account, since: today } } });
  } catch (err) {
    const msg = String((err as Error)?.message ?? err);
    if (/permission|authorized|forbidden|analytics/i.test(msg)) {
      throw new Error('Для учёта лимита токену Cloudflare нужно право «Account Analytics: Read» (' + msg.slice(0, 140) + ')');
    }
    throw err instanceof Error ? err : new Error(msg);
  }
  const gqlErr = Array.isArray(json?.errors)
    ? json.errors
        .map((e: { message?: string }) => String(e?.message ?? ''))
        .filter(Boolean)
        .join('; ')
    : '';
  if (gqlErr) {
    if (/permission|authorized|forbidden|analytics/i.test(gqlErr)) {
      throw new Error('Для учёта лимита токену Cloudflare нужно право «Account Analytics: Read» (' + gqlErr.slice(0, 140) + ')');
    }
    throw new Error('Cloudflare: ' + gqlErr.slice(0, 160));
  }
  const accs: any[] = json?.data?.viewer?.accounts ?? [];
  const rows: any[] = Array.isArray(accs?.[0]?.aiInferenceAdaptiveGroups) ? accs[0].aiInferenceAdaptiveGroups : [];
  let used = 0;
  let requests = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  const byModel = new Map<string, { modelId: string; neurons: number; requests: number }>();
  for (const row of rows) {
    const d = String(row?.dimensions?.date ?? '');
    if (d && d !== today) continue;
    const n = Number(row?.sum?.totalNeurons) || 0;
    const c = Number(row?.count) || 0;
    used += n;
    requests += c;
    inputTokens += Number(row?.sum?.totalInputTokens) || 0;
    outputTokens += Number(row?.sum?.totalOutputTokens) || 0;
    const mid = String(row?.dimensions?.modelId ?? 'unknown');
    const cur = byModel.get(mid) ?? { modelId: mid, neurons: 0, requests: 0 };
    cur.neurons += n;
    cur.requests += c;
    byModel.set(mid, cur);
  }
  const resetAt = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0);
  return {
    used,
    limit: CF_FREE_NEURONS_PER_DAY,
    remaining: Math.max(0, CF_FREE_NEURONS_PER_DAY - used),
    requests,
    inputTokens,
    outputTokens,
    resetAt,
    models: Array.from(byModel.values()).sort((a, b) => b.neurons - a.neurons).slice(0, 5)
  };
}

/** Account ID Cloudflare: берём сохранённый или определяем по токену (GET /accounts). */
export async function ensureCloudflareAccount(token: string, current?: string): Promise<string> {
  const cur = /^[a-f0-9]{32}$/i.test(String(current ?? '').trim()) ? String(current).trim() : readCfAccount();
  if (cur) return cur;
  if (!token) throw new Error('Сначала введи API-токен Cloudflare');
  let json: any;
  try {
    json = await cfFetch('/accounts', token);
  } catch (err) {
    throw new Error(
      'Не удалось определить Account ID (' + ((err as Error)?.message ?? 'ошибка') + '). Впиши его вручную — он есть в панели Cloudflare.'
    );
  }
  const list: any[] = Array.isArray(json?.result) ? json.result : [];
  const hit = list.find((a) => a && typeof a.id === 'string' && /^[a-f0-9]{32}$/i.test(a.id));
  if (!hit) {
    throw new Error('В токене не нашлось доступных аккаунтов — впиши Account ID Cloudflare вручную (панель Cloudflare → правый верхний угол).');
  }
  writeCfAccount(hit.id);
  return hit.id as string;
}

function cfModelLabel(id: string): string {
  return id.replace(/^@(cf|hf)\//, '');
}

/** Все чат-модели Workers AI из каталога Cloudflare (@cf/…), с пагинацией. */
async function fetchCloudflareModels(token: string): Promise<ProviderModel[]> {
  const acc = await ensureCloudflareAccount(token);
  const def = providerDef('cloudflare');
  const rows: any[] = [];
  for (let page = 1; page <= 5; page++) {
    const json = await cfFetch(
      '/accounts/' + encodeURIComponent(acc) + '/ai/models/search?task=' + encodeURIComponent('Text Generation') + '&per_page=100&page=' + page,
      token
    );
    const chunk: any[] = Array.isArray(json?.result) ? json.result : [];
    if (!chunk.length) break;
    rows.push(...chunk);
    if (chunk.length < 100) break;
  }
  const seen = new Set<string>();
  const out: ProviderModel[] = [];
  const chatTask = /text generation|chat|conversational/i;
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    const id = String(r.name ?? r.id ?? r.model ?? '').trim();
    if (!id || seen.has(id) || NON_CHAT_MODEL.test(id)) continue;
    const task = typeof r.task === 'string' ? r.task : String(r.task?.name ?? '');
    if (task && !chatTask.test(task)) continue;
    seen.add(id);
    const desc = String(r.description ?? '').replace(/\s+/g, ' ').trim();
    out.push({ id, name: cfModelLabel(id), desc: desc.length > 120 ? desc.slice(0, 119) + '…' : desc });
  }
  if (!out.length) throw new Error('Cloudflare не вернул модели Workers AI — проверь право токена Workers AI: Read');
  const order = new Map(def.fallback.map((f, i) => [f.id, i]));
  out.sort((a, b) => {
    const ai = order.has(a.id) ? order.get(a.id)! : 9999;
    const bi = order.has(b.id) ? order.get(b.id)! : 9999;
    if (ai !== bi) return ai - bi;
    return a.id.localeCompare(b.id);
  });
  return out;
}

export async function fetchProviderModels(
  provider: ProviderId,
  key: string,
  custom?: CustomProvider
): Promise<ProviderModel[]> {
  const def = providerDef(provider);
  // У MiniMax нет надёжного публичного каталога — используем проверенный список.
  if (provider === 'minimax') return def.fallback;
  if (provider === 'cloudflare') {
    if (!key) throw new Error('Сначала введи API-токен Cloudflare');
    return fetchCloudflareModels(key);
  }
  const base = providerBaseUrl(provider, custom);
  if (!base) throw new Error('Укажи Base URL своего API');
  const headers: Record<string, string> = { accept: 'application/json' };
  if (provider === 'anthropic') {
    headers['anthropic-version'] = '2023-06-01';
    headers['anthropic-dangerous-direct-browser-access'] = 'true';
    if (key) headers['x-api-key'] = key;
  } else {
    if (key) headers.authorization = 'Bearer ' + key;
    if (provider === 'openrouter') {
      headers['HTTP-Referer'] = typeof location !== 'undefined' ? location.origin : 'https://panel-editor.space.mcode.io';
      headers['X-Title'] = 'Project Tor';
    }
  }
  let res: Response;
  try {
    res = await fetch(base + '/models', { headers });
  } catch (err) {
    throw new Error('Не удалось связаться с ' + def.title + ' (' + ((err as Error)?.message ?? 'сеть') + ')');
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    let detail = '';
    try {
      const j = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
      detail = typeof j.error === 'string' ? j.error : j.error?.message || j.message || '';
    } catch {
      detail = text.slice(0, 120);
    }
    if (res.status === 401 || res.status === 403) {
      throw new Error('Ключ ' + def.title + ' отклонён (' + res.status + ') — проверь, что он скопирован целиком');
    }
    throw new Error(def.title + ' ответил кодом ' + res.status + (detail ? ': ' + detail : ''));
  }
  const json = await res.json().catch(() => null);
  const list = modelListFromJson(json, provider, def.fallback);
  if (!list.length) throw new Error(def.title + ' вернул пустой список моделей');
  return provider === 'openrouter' ? list.slice(0, 200) : list;
}

export async function verifyProviderKey(
  provider: ProviderId,
  key: string,
  custom?: CustomProvider
): Promise<{ ok: boolean; text: string }> {
  const def = providerDef(provider);
  if (provider === 'cloudflare') {
    if (!key) return { ok: false, text: 'Ключ не задан' };
    try {
      const list = await fetchCloudflareModels(key);
      const acc = readCfAccount();
      return { ok: true, text: 'Токен рабочий — Cloudflare отдал моделей: ' + list.length + (acc ? ' (аккаунт ' + acc.slice(0, 8) + '…)' : '') };
    } catch (err) {
      return { ok: false, text: (err as Error)?.message ?? 'Проверка не удалась' };
    }
  }
  if (provider === 'minimax') {
    try {
      const res = await fetch('https://api.minimax.io/v1/text/chatcompletion_v2', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
        body: JSON.stringify({ model: 'MiniMax-M3.1-Flash', messages: [{ role: 'user', content: 'ping' }], max_tokens: 1, stream: false })
      });
      if (res.ok) return { ok: true, text: 'Ключ рабочий — MiniMax отвечает' };
      if (res.status === 401 || res.status === 403) {
        return { ok: false, text: 'Ключ отклонён (' + res.status + ') — проверь, что он скопирован целиком' };
      }
      return { ok: false, text: 'MiniMax ответил кодом ' + res.status };
    } catch {
      return { ok: false, text: 'Не удалось связаться с MiniMax из этой сети' };
    }
  }
  if (provider === 'custom' && !normalizeBaseUrl(custom?.baseUrl)) {
    return { ok: false, text: 'Сначала укажи Base URL своего API' };
  }
  if (!key && provider !== 'custom') return { ok: false, text: 'Ключ не задан' };
  try {
    const list = await fetchProviderModels(provider, key, custom);
    return { ok: true, text: 'Ключ рабочий — ' + def.title + ' отдал моделей: ' + list.length };
  } catch (err) {
    return { ok: false, text: (err as Error)?.message ?? 'Проверка не удалась' };
  }
}

/** Прокси-совместимый импорт типа для агентных опций (чтобы не тащить лишние зависимости). */
export type { ReasoningLevel };
