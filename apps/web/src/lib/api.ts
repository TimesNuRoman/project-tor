import { lenientJson, visibleStreamText, type CustomToolDef, type Document, type ForumPost, type ForumThread } from '@panel/core';
import { reasoningEffort, supportsEffort, thinkingBudget, type ReasoningLevel } from './reasoning';
import { estimatePromptTokens, estimateTokens, trackAiUsage } from './aiUsage';
import { captureAgentError } from './agentErrors';
import {
  getProviderKey,
  modelNativeName,
  providerBaseUrl,
  providerDef,
  providerOfModel,
  readCfAccount,
  readCustomProvider,
  setCachedProviderKey,
  isProviderId,
  type ModelProvider,
  type ProviderId
} from './providers';

const KEY_URL = 'panel.serverUrl';
const KEY_TOKEN = 'panel.token';

/**
 * Адрес сервера Project Tor. Если страница открыта с личного сервера на компьютере
 * (по локальному адресу или ссылке туннеля), сервер — это тот же origin.
 */
function defaultServerUrl(): string {
  try {
    const { protocol, hostname, port, origin } = location;
    if (protocol === 'http:' || protocol === 'https:') {
      const devPort = port === '5173' || port === '4173' || port === '9154';
      const hosted = /(^|\.)(mcode\.io|mcode\.cn|sparkfly\.org)$/i.test(hostname);
      const shell = hostname === 'tauri.localhost';
      if (!devPort && !hosted && !shell) return origin;
    }
  } catch {
    /* вне браузера */
  }
  return 'http://127.0.0.1:8787';
}

export function getServerUrl(): string {
  return localStorage.getItem(KEY_URL) ?? defaultServerUrl();
}

export function setServerUrl(url: string): void {
  localStorage.setItem(KEY_URL, url.replace(/\/$/, ''));
}

export function getLocalKey(): string {
  return getProviderKey('minimax');
}

export function setLocalKey(key: string): void {
  setCachedProviderKey('minimax', key);
}

export function getToken(): string {
  return localStorage.getItem(KEY_TOKEN) ?? '';
}

/** Cloudflare Workers AI через прокси личного сервера (у Cloudflare API нет CORS-заголовков). */
function cfProxy(key: string): { url: string; headers: Record<string, string> } | null {
  try {
    const base = String(localStorage.getItem(KEY_URL) ?? '').trim().replace(/\/+$/, '');
    const token = String(localStorage.getItem(KEY_TOKEN) ?? '').trim();
    if (!base || !token) return null;
    const headers: Record<string, string> = { 'content-type': 'application/json', authorization: 'Bearer ' + token };
    if (key) headers['x-cf-token'] = key;
    const acc = readCfAccount();
    if (acc) headers['x-cf-account'] = acc;
    return { url: base + '/api/cf/chat', headers };
  } catch {
    return null;
  }
}

export function setToken(token: string): void {
  if (token) localStorage.setItem(KEY_TOKEN, token);
  else localStorage.removeItem(KEY_TOKEN);
}

/**
 * Cloudflare Workers AI кэширует префикс промпта автоматически, но только если запросы
 * одной сессии попадают на один инстанс модели. Для этого Workers AI понимает
 * заголовок x-session-affinity со стабильным id сессии (чат/агент); без него кэш
 * почти не срабатывает, а usage.prompt_tokens_details.cached_tokens приходит нулевым.
 */
const CF_SESSION_KEY = 'panel.cf.session.v1';
function cfSessionAffinity(sessionId?: string): string {
  const explicit = String(sessionId ?? '')
    .trim()
    .replace(/[^A-Za-z0-9_.:-]/g, '');
  if (explicit) return explicit.slice(0, 120);
  try {
    let id = localStorage.getItem(CF_SESSION_KEY) || '';
    if (!id || !/^[A-Za-z0-9_.:-]{8,120}$/.test(id)) {
      id = 'pt-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      localStorage.setItem(CF_SESSION_KEY, id);
    }
    return id;
  } catch {
    return 'pt-session';
  }
}

export interface User {
  id: string;
  email: string;
}

type AiKeysRes = {
  keys: Record<string, string>;
  custom: { name: string; baseUrl: string };
  cloudflare?: { accountId?: string; oauthClientId?: string; oauth?: boolean };
};

export interface ProjectMeta {
  id: string;
  title: string;
  rev: number;
  updated_at: number;
  created_at?: number;
}

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  // Без тела (например, DELETE) content-type не ставим: иначе сервер отвечает
  // 400 «Body cannot be empty when content-type is set to 'application/json'».
  const hasBody = init.body !== undefined && init.body !== null && init.body !== '';
  let res: Response;
  try {
    res = await fetch(getServerUrl() + path, {
      ...init,
      headers: {
        ...(hasBody ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: 'Bearer ' + token } : {}),
        ...(init.headers ?? {})
      }
    });
  } catch (e) {
    throw new Error('сервер Project Tor недоступен (' + ((e as Error)?.message ?? 'нет связи') + ')');
  }
  const text = await res.text();
  let data: { error?: string } & Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      // Статический хостинг отвечает index.html на любой /api/* — это не JSON-ошибка сервера.
      const html = /^\s*</.test(text);
      const err = new Error(
        html
          ? 'сервер Project Tor не подключён: страница открыта как статический сайт, работают только локальные функции'
          : 'сервер Project Tor вернул неожиданный ответ (' + res.status + ')'
      ) as Error & { data?: unknown };
      err.data = { html, status: res.status };
      throw err;
    }
  }
  if (!res.ok) {
    const err = new Error(data?.error ?? ('HTTP ' + res.status)) as Error & { data?: unknown };
    err.data = data;
    throw err;
  }
  return data as T;
}

export /** Достаёт операции из текста ответа модели. */
function extractOpsFromText(text: string): unknown[] {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return [];
  try {
    const json = JSON.parse(text.slice(start, end + 1));
    if (json && Array.isArray(json.ops)) return json.ops;
  } catch {
    /* ответ без валидного JSON */
  }
  return [];
}


export interface AnthropicBlock {
  type: string;
  text?: string;
  id?: string;
  name?: string;
  input?: unknown;
  tool_use_id?: string;
  content?: string;
  thinking?: string;
}

export interface AnthropicToolCall {
  id: string;
  name: string;
  input: Record<string, unknown>;
}

export interface AnthropicReply {
  text: string;
  thinking: string;
  toolCalls: AnthropicToolCall[];
  content: AnthropicBlock[];
}
/** Чтение из потока с отменой: по сигналу сообщает «поток закончен», не бросая ошибку. */
async function readChunk(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  signal?: AbortSignal
): Promise<{ done: boolean; value?: Uint8Array }> {
  try {
    const r = await reader.read();
    return { done: !!r.done, value: r.value };
  } catch (err) {
    if (signal?.aborted) return { done: true, value: undefined };
    throw err;
  }
}

/** Токены, которые провайдер прислал в потоке (OpenAI- и Anthropic-форматы). */
interface StreamUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  /** Входные токены, прочитанные из кэша провайдера. */
  cacheReadTokens: number;
  /** Входные токены, записанные в кэш провайдера (Anthropic). */
  cacheWriteTokens: number;
}
const EMPTY_USAGE: StreamUsage = {
  promptTokens: 0,
  completionTokens: 0,
  totalTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0
};
function numOr0(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : 0;
}
/** Кэш из usage: OpenAI-стиль (prompt_tokens_details.cached_tokens), DeepSeek, Anthropic. */
function readCacheUsage(u: Record<string, unknown>): { read: number; write: number } {
  const details = (u.prompt_tokens_details ?? u.input_tokens_details) as Record<string, unknown> | undefined;
  const read = numOr0(
    details?.cached_tokens ?? u.prompt_cache_hit_tokens ?? u.cache_read_input_tokens ?? u.cached_tokens
  );
  const write = numOr0(u.cache_creation_input_tokens);
  return { read, write };
}
function readOpenAiUsage(json: unknown, cur: StreamUsage): StreamUsage {
  const u = (json as { usage?: Record<string, unknown> } | null)?.usage;
  if (!u || typeof u !== 'object') return cur;
  const p = numOr0(u.prompt_tokens ?? u.input_tokens);
  const c = numOr0(u.completion_tokens ?? u.output_tokens);
  const t = numOr0(u.total_tokens);
  const cache = readCacheUsage(u);
  if (!p && !c && !t && !cache.read && !cache.write) return cur;
  // Если вход не пришёл, но есть кэш — считаем вход по кэшу, чтобы доля была осмысленной.
  const prompt = p || cur.promptTokens || cache.read;
  return {
    promptTokens: prompt,
    completionTokens: c || cur.completionTokens,
    totalTokens: t || cur.totalTokens,
    cacheReadTokens: cache.read || cur.cacheReadTokens,
    cacheWriteTokens: cache.write || cur.cacheWriteTokens
  };
}
/** Ошибка MiniMax приходит с HTTP 200: и SSE-чанком, и обычным JSON без data:. */
function minimaxApiError(json: unknown): string | null {
  if (!json || typeof json !== 'object') return null;
  const obj = json as {
    base_resp?: { status_code?: number; status_msg?: string };
    error?: string | { message?: string; type?: string };
  };
  const code = Number(obj.base_resp?.status_code ?? 0);
  if (code) {
    const msg = String(obj.base_resp?.status_msg ?? '');
    if (code === 1008) return 'На ключе MiniMax нет баланса — пополни M Plan или выбери бесплатную модель';
    if (code === 1004 || code === 2049 || /login fail|api.?key|invalid|unauthor/i.test(msg)) {
      return 'Ключ MiniMax не подошёл (' + (msg || 'ошибка ' + code) + ') — проверь ключ в настройках';
    }
    return 'MiniMax: ' + (msg || 'ошибка ' + code);
  }
  if (obj.error) {
    const e = obj.error;
    const msg = typeof e === 'string' ? e : String(e.message ?? JSON.stringify(e));
    const type = typeof e === 'object' && e ? String(e.type ?? '') : '';
    if (/auth|unauthor|invalid.?key/i.test(type) || /login fail|api.?key|invalid/i.test(msg)) {
      return 'Ключ MiniMax не подошёл — проверь ключ в настройках' + (msg ? ' (' + msg + ')' : '');
    }
    return 'MiniMax: ' + msg;
  }
  return null;
}

/** Проверяет «обычное» (не SSE) тело ответа MiniMax: там тоже может лежать ошибка. */
function throwMiniMaxBodyError(raw: string): void {
  const text = raw.trim();
  if (!text.startsWith('{')) return;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return;
  }
  const msg = minimaxApiError(parsed);
  if (msg) throw new Error(msg);
}

/** Записывает израсходованные токены в общую статистику (ошибки учёта не влияют на чат). */
function noteUsage(
  provider: string,
  model: string,
  agent: string | undefined,
  usage: StreamUsage,
  messages: unknown,
  tools: unknown,
  completion: string,
  extraPrompt = '',
  durationMs?: number
): void {
  try {
    let promptFallback = estimatePromptTokens(messages, tools);
    if (extraPrompt) promptFallback += estimateTokens(extraPrompt);
    trackAiUsage({
      provider,
      model,
      agent,
      promptTokens: usage.promptTokens,
      completionTokens: usage.completionTokens,
      totalTokens: usage.totalTokens,
      cacheReadTokens: usage.cacheReadTokens,
      cacheWriteTokens: usage.cacheWriteTokens,
      promptFallback,
      completionFallback: estimateTokens(completion),
      ...(durationMs !== undefined ? { durationMs } : {}),
      ok: true
    });
  } catch {
    /* учёт не должен ломать чат */
  }
}

/** Размер картинки Flux по соотношению сторон (кратно 16 — так генерирует Pollinations). */
function imageSize(aspectRatio: string): { w: number; h: number } {
  switch (aspectRatio) {
    case '16:9':
      return { w: 1280, h: 720 };
    case '9:16':
      return { w: 720, h: 1280 };
    case '4:3':
      return { w: 1024, h: 768 };
    case '3:4':
      return { w: 768, h: 1024 };
    case '3:2':
      return { w: 1200, h: 800 };
    case '2:3':
      return { w: 800, h: 1200 };
    default:
      return { w: 1024, h: 1024 };
  }
}

/** Аргументы вызова инструмента: строгий JSON, а если модель написала «настоящие» переводы строк внутри строки — мягкий разбор (lenientJson). */
function parseToolArgs(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>;
  if (typeof raw !== 'string' || !raw.trim()) return {};
  try {
    const p = JSON.parse(raw) as unknown;
    if (p && typeof p === 'object' && !Array.isArray(p)) return p as Record<string, unknown>;
  } catch {
    /* пробуем мягкий разбор */
  }
  const fixed = lenientJson(raw);
  return fixed && typeof fixed === 'object' && !Array.isArray(fixed) ? (fixed as Record<string, unknown>) : {};
}

export const api = {
  /** МиниMax через нативный эндпоинт с function calling (OpenAI-стиль). */
  async directMiniMaxToolsChat(
    messages: { role: string; content: string | null | unknown[]; tool_calls?: unknown[]; tool_call_id?: string }[],
    model: string,
    key: string,
    tools: { type?: string; name?: string; description?: string; parameters?: unknown; function?: { name: string; description: string; parameters: unknown } }[],
    onDelta?: (text: string) => void,
    onReasoning?: (text: string) => void,
    opts?: { reasoning?: ReasoningLevel; signal?: AbortSignal; agent?: string }
  ): Promise<{ text: string; thinking: string; toolCalls: AnthropicToolCall[] }> {
  const t0 = Date.now();
  const signal = opts?.signal;
  const bodyObj: Record<string, unknown> = { model, messages, tools, max_tokens: 32000, stream: true };
  // Сила мышления: у моделей с reasoning_effort — параметр, у остальных — инструкция в промпте.
  if (supportsEffort(model)) {
    const effort = reasoningEffort(opts?.reasoning ?? 'minimal');
    if (effort) bodyObj.reasoning_effort = effort;
  }
  const url = 'https://api.minimax.io/v1/text/chatcompletion_v2';
  const headers = { 'content-type': 'application/json', authorization: 'Bearer ' + key };
  let res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(bodyObj), signal });
  if (!res.ok && bodyObj.reasoning_effort) {
    // провайдер не знает параметр — повторяем без него
    const err = await res.clone().text().catch(() => '');
    if (/reasoning|effort|unknown/i.test(err)) {
      delete bodyObj.reasoning_effort;
      res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(bodyObj), signal });
    }
  }
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => '');
    throw new Error('MiniMax error ' + res.status + ' ' + text.slice(0, 200));
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  let thinking = '';
  let shownText = '';
  let shownThink = '';
  let usage: StreamUsage = EMPTY_USAGE;
  const byIndex = new Map<number, { id: string; name: string; json: string }>();
  let rawBody = '';
  for (;;) {
    const { done, value } = await readChunk(reader, signal);
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split('\n\n');
    buffer = parts.pop() ?? '';
    for (const part of parts) {
      if (!part.split('\n').some((l) => l.startsWith('data:'))) {
        // MiniMax присылает ошибку HTTP 200 обычным JSON без SSE — не теряем её.
        rawBody += part + '\n';
        continue;
      }
      for (const line of part.split('\n')) {
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        let json: any;
        try {
          json = JSON.parse(payload);
        } catch {
          continue; // служебный чанк
        }
        const apiErr = minimaxApiError(json);
        if (apiErr) throw new Error(apiErr);
        usage = readOpenAiUsage(json, usage);
        const delta = json?.choices?.[0]?.delta;
        if (typeof delta?.content === 'string' && delta.content) {
          text += delta.content;
          // Сырые вызовы DSML в чат не показываем — только видимый текст.
          const vis = visibleStreamText(text);
          if (vis.length > shownText.length && vis.startsWith(shownText)) {
            onDelta?.(vis.slice(shownText.length));
            shownText = vis;
          }
        }
        if (typeof delta?.reasoning_content === 'string' && delta.reasoning_content) {
          thinking += delta.reasoning_content;
          const vis = visibleStreamText(thinking);
          if (vis.length > shownThink.length && vis.startsWith(shownThink)) {
            onReasoning?.(vis.slice(shownThink.length));
            shownThink = vis;
          }
        }
        const calls = delta?.tool_calls;
        if (Array.isArray(calls)) {
          for (const c of calls) {
            const idx = c.index ?? 0;
            const cur = byIndex.get(idx) ?? { id: '', name: '', json: '' };
            if (c.id) cur.id = c.id;
            if (c.function?.name) cur.name = c.function.name;
            if (typeof c.function?.arguments === 'string') cur.json += c.function.arguments;
            byIndex.set(idx, cur);
          }
        }
      }
    }
  }
  throwMiniMaxBodyError(rawBody || buffer);
  const toolCalls = Array.from(byIndex.values()).map((c) => {
    let input: Record<string, unknown> = {};
    try {
      input = parseToolArgs(c.json);
    } catch {
      input = {};
    }
    return { id: c.id, name: c.name, input };
  });
  noteUsage('minimax', model, opts?.agent, usage, messages, tools, text + thinking + JSON.stringify(toolCalls), '', Date.now() - t0);
  return { text, thinking, toolCalls };
  },

  /**
   * Любой OpenAI-совместимый провайдер (OpenAI, Gemini, DeepSeek, OpenRouter, Groq, xAI, свой API)
   * с function calling и потоковым ответом.
   */
  async directOpenAICompatToolsChat(
    provider: ModelProvider,
    messages: { role: string; content: string | null | unknown[]; tool_calls?: unknown[]; tool_call_id?: string }[],
    model: string,
    key: string,
    tools: { type?: string; name?: string; description?: string; parameters?: unknown; function?: { name: string; description: string; parameters: unknown } }[],
    onDelta?: (text: string) => void,
    onReasoning?: (text: string) => void,
    opts?: { reasoning?: ReasoningLevel; signal?: AbortSignal; agent?: string; sessionId?: string }
  ): Promise<{ text: string; thinking: string; toolCalls: AnthropicToolCall[] }> {
    if (!isProviderId(provider)) throw new Error('Эта модель не работает через OpenAI-совместимый API');
    const paid: ProviderId = provider;
    const t0 = Date.now();
    const def = providerDef(paid);
    const proxy = paid === 'cloudflare' ? cfProxy(key) : null;
    const base = proxy ? '' : providerBaseUrl(paid, readCustomProvider());
    if (!proxy && !base) {
      throw new Error(
        paid === 'cloudflare' ? 'Укажи Account ID Cloudflare в настройках' : 'Укажи Base URL своего API в настройках'
      );
    }
    const url = proxy ? proxy.url : base + '/chat/completions';
    const headers: Record<string, string> = proxy ? { ...proxy.headers } : { 'content-type': 'application/json' };
    if (!proxy && key) headers.authorization = 'Bearer ' + key;
    if (provider === 'openrouter') {
      headers['HTTP-Referer'] = typeof location !== 'undefined' ? location.origin : 'https://panel-editor.space.mcode.io';
      headers['X-Title'] = 'Project Tor';
    }
    if (paid === 'cloudflare') headers['x-session-affinity'] = cfSessionAffinity(opts?.sessionId);
    const tokenParam = def.tokenParam ?? 'max_tokens';
    const bodyObj: Record<string, unknown> = { model, messages, tools, stream: true };
    bodyObj[tokenParam] = paid === 'cloudflare' ? 4096 : 32000;
    let res: Response;
    try {
      res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(bodyObj), signal: opts?.signal });
    } catch (err) {
      if (opts?.signal?.aborted) throw err;
      throw new Error(
        def.title +
          ' недоступен (' +
          ((err as Error)?.message ?? 'сетевая ошибка') +
          ').' +
          (paid === 'cloudflare'
            ? ' Для Cloudflare нужен запущенный сервер Project Tor (приложение на ПК) — запросы идут через него.'
            : ' Проверь ключ в настройках или выбери другую модель.')
      );
    }
    if (!res.ok) {
      let text = await res.text().catch(() => '');
      // Некоторые OpenAI-совместимые серверы знают только один вариант лимита токенов.
      if (/max_tokens|max_completion_tokens|unsupported|unknown/i.test(text)) {
        delete bodyObj[tokenParam];
        bodyObj[tokenParam === 'max_tokens' ? 'max_completion_tokens' : 'max_tokens'] = 32000;
        try {
          res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(bodyObj), signal: opts?.signal });
          if (!res.ok) text = await res.text().catch(() => '');
        } catch {
          /* оставим исходную ошибку */
        }
      }
      if (!res.ok || !res.body) {
        let msg = def.title + ': ошибка ' + res.status;
        try {
          const parsed = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
          msg = (typeof parsed.error === 'string' ? parsed.error : parsed.error?.message) || parsed.message || msg;
        } catch {
          /* не JSON */
        }
        if (res.status === 401 || res.status === 403) msg = 'Ключ ' + def.title + ' отклонён — проверь настройки.';
        throw new Error(msg);
      }
    }
    // Некоторые OpenAI-совместимые провайдеры (например, Cloudflare Workers AI)
    // отвечают обычным JSON вместо SSE — разбираем и такой ответ.
    const ctype = String(res.headers.get('content-type') || '').toLowerCase();
    if (ctype.includes('application/json')) {
      let json: any = null;
      try {
        json = JSON.parse(await res.text());
      } catch {
        json = null;
      }
      if (json?.error) {
        throw new Error(typeof json.error === 'string' ? json.error : String(json.error?.message ?? 'ошибка модели'));
      }
      if (!json) throw new Error('Пустой ответ от сервера');
      const msg = json?.choices?.[0]?.message ?? {};
      const content =
        typeof msg.content === 'string'
          ? msg.content
          : Array.isArray(msg.content)
            ? msg.content.map((c: { text?: string }) => String(c?.text ?? '')).join('')
            : '';
      const reasoning =
        typeof (msg.reasoning_content ?? msg.reasoning) === 'string' ? String(msg.reasoning_content ?? msg.reasoning) : '';
      if (content) onDelta?.(content);
      if (reasoning) onReasoning?.(reasoning);
      const rawCalls: any[] = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
      const toolCalls = rawCalls
        .map((c) => {
          let input: Record<string, unknown> = {};
          const args = c?.function?.arguments;
          input = typeof args === 'string' ? parseToolArgs(args) : args && typeof args === 'object' && !Array.isArray(args) ? (args as Record<string, unknown>) : {};
          return { id: String(c?.id ?? ''), name: String(c?.function?.name ?? ''), input };
        })
        .filter((c) => c.name);
      const usageJ = readOpenAiUsage(json, EMPTY_USAGE);
      noteUsage(
        provider,
        model,
        opts?.agent,
        usageJ,
        messages,
        tools,
        content + reasoning + JSON.stringify(toolCalls),
        '',
        Date.now() - t0
      );
      return { text: content, thinking: reasoning, toolCalls };
    }
    const body = res.body;
    if (!body) throw new Error('Пустой ответ от сервера');
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let text = '';
    let thinking = '';
    let shownText = '';
    let shownThink = '';
    let usage: StreamUsage = EMPTY_USAGE;
    const byIndex = new Map<number, { id: string; name: string; json: string }>();
    for (;;) {
      const { done, value } = await readChunk(reader, opts?.signal);
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop() ?? '';
      for (const part of parts) {
        for (const line of part.split('\n')) {
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          try {
            const json = JSON.parse(payload);
            if (json?.error) {
              throw new Error(typeof json.error === 'string' ? json.error : String(json.error?.message ?? 'ошибка модели'));
            }
            usage = readOpenAiUsage(json, usage);
            const delta = json?.choices?.[0]?.delta;
            if (typeof delta?.content === 'string' && delta.content) {
              text += delta.content;
              const vis = visibleStreamText(text);
              if (vis.length > shownText.length && vis.startsWith(shownText)) {
                onDelta?.(vis.slice(shownText.length));
                shownText = vis;
              }
            }
            const rc = delta?.reasoning_content ?? delta?.reasoning;
            if (typeof rc === 'string' && rc) {
              thinking += rc;
              const vis = visibleStreamText(thinking);
              if (vis.length > shownThink.length && vis.startsWith(shownThink)) {
                onReasoning?.(vis.slice(shownThink.length));
                shownThink = vis;
              }
            }
            const calls = delta?.tool_calls;
            if (Array.isArray(calls)) {
              for (const c of calls) {
                const idx = c.index ?? 0;
                const cur = byIndex.get(idx) ?? { id: '', name: '', json: '' };
                if (c.id) cur.id = c.id;
                if (c.function?.name) cur.name = c.function.name;
                if (typeof c.function?.arguments === 'string') cur.json += c.function.arguments;
                byIndex.set(idx, cur);
              }
            }
          } catch (err) {
            if (err instanceof Error && !/JSON|Unexpected/.test(err.message)) throw err;
          }
        }
      }
    }
    const toolCalls = Array.from(byIndex.values()).map((c) => {
      let input: Record<string, unknown> = {};
      try {
        input = parseToolArgs(c.json);
      } catch {
        input = {};
      }
      return { id: c.id, name: c.name, input };
    });
    noteUsage(provider, model, opts?.agent, usage, messages, tools, text + thinking + JSON.stringify(toolCalls), '', Date.now() - t0);
    return { text, thinking, toolCalls };
  },

  /** Ответ без инструментов у OpenAI-совместимого провайдера (болтовня, сжатие контекста). */
  async directOpenAICompatChat(
    provider: ModelProvider,
    messages: { role: string; content: string }[],
    model: string,
    key: string,
    onDelta?: (text: string) => void,
    onReasoning?: (text: string) => void,
    opts?: { reasoning?: ReasoningLevel; signal?: AbortSignal; agent?: string; sessionId?: string }
  ): Promise<string> {
    if (!isProviderId(provider)) throw new Error('Эта модель не работает через OpenAI-совместимый API');
    const paid: ProviderId = provider;
    const t0 = Date.now();
    const def = providerDef(paid);
    const proxy = paid === 'cloudflare' ? cfProxy(key) : null;
    const base = proxy ? '' : providerBaseUrl(paid, readCustomProvider());
    if (!proxy && !base) {
      throw new Error(
        paid === 'cloudflare' ? 'Укажи Account ID Cloudflare в настройках' : 'Укажи Base URL своего API в настройках'
      );
    }
    const headers: Record<string, string> = proxy ? { ...proxy.headers } : { 'content-type': 'application/json' };
    if (!proxy && key) headers.authorization = 'Bearer ' + key;
    if (provider === 'openrouter') {
      headers['HTTP-Referer'] = typeof location !== 'undefined' ? location.origin : 'https://panel-editor.space.mcode.io';
      headers['X-Title'] = 'Project Tor';
    }
    if (paid === 'cloudflare') headers['x-session-affinity'] = cfSessionAffinity(opts?.sessionId);
    let res: Response;
    try {
      res = await fetch(proxy ? proxy.url : base + '/chat/completions', {
        method: 'POST',
        headers,
        body: JSON.stringify({ model, messages, stream: true }),
        signal: opts?.signal
      });
    } catch (err) {
      if (opts?.signal?.aborted) throw err;
      throw new Error(
        def.title +
          ' недоступен (' +
          ((err as Error)?.message ?? 'сетевая ошибка') +
          ').' +
          (paid === 'cloudflare'
            ? ' Для Cloudflare нужен запущенный сервер Project Tor (приложение на ПК) — запросы идут через него.'
            : ' Проверь ключ в настройках.')
      );
    }
    if (!res.ok || !res.body) {
      const text = await res.text().catch(() => '');
      let msg = def.title + ': ошибка ' + res.status;
      try {
        const parsed = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
        msg = (typeof parsed.error === 'string' ? parsed.error : parsed.error?.message) || parsed.message || msg;
      } catch {
        /* не JSON */
      }
      if (res.status === 401 || res.status === 403) msg = 'Ключ ' + def.title + ' отклонён — проверь настройки.';
      throw new Error(msg);
    }
    // Обычный JSON-ответ (без SSE-потока) — например, Cloudflare Workers AI.
    const ctype = String(res.headers.get('content-type') || '').toLowerCase();
    if (ctype.includes('application/json')) {
      let json: any = null;
      try {
        json = JSON.parse(await res.text());
      } catch {
        json = null;
      }
      if (json?.error) {
        throw new Error(typeof json.error === 'string' ? json.error : String(json.error?.message ?? 'ошибка модели'));
      }
      if (!json) throw new Error('Пустой ответ от сервера');
      const msg = json?.choices?.[0]?.message ?? {};
      const content =
        typeof msg.content === 'string'
          ? msg.content
          : Array.isArray(msg.content)
            ? msg.content.map((c: { text?: string }) => String(c?.text ?? '')).join('')
            : '';
      const reasoning =
        typeof (msg.reasoning_content ?? msg.reasoning) === 'string' ? String(msg.reasoning_content ?? msg.reasoning) : '';
      if (content) onDelta?.(content);
      if (reasoning) onReasoning?.(reasoning);
      const usageJ = readOpenAiUsage(json, EMPTY_USAGE);
      noteUsage(provider, model, opts?.agent, usageJ, messages, undefined, content + reasoning, '', Date.now() - t0);
      return content;
    }
    const body = res.body;
    if (!body) throw new Error('Пустой ответ от сервера');
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let full = '';
    let thinking = '';
    let shown = '';
    let usage: StreamUsage = EMPTY_USAGE;
    for (;;) {
      const { done, value } = await readChunk(reader, opts?.signal);
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop() ?? '';
      for (const part of parts) {
        for (const line of part.split('\n')) {
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          try {
            const json = JSON.parse(payload);
            usage = readOpenAiUsage(json, usage);
            const delta = json?.choices?.[0]?.delta;
            const chunk = delta?.content;
            if (typeof chunk === 'string' && chunk) {
              full += chunk;
              const vis = visibleStreamText(full);
              if (vis.length > shown.length && vis.startsWith(shown)) {
                onDelta?.(vis.slice(shown.length));
                shown = vis;
              }
            }
            const rc = delta?.reasoning_content ?? delta?.reasoning;
            if (typeof rc === 'string' && rc) {
              thinking += rc;
              onReasoning?.(rc);
            }
          } catch {
            /* служебный чанк */
          }
        }
      }
    }
    noteUsage(provider, model, opts?.agent, usage, messages, undefined, full + thinking, '', Date.now() - t0);
    return full;
  },


  /** Локальная модель: идём в локальную панель, ответ приходит в OpenAI-формате. */
  async directLocalToolsChat(
    messages: { role: string; content: string | null | unknown[]; tool_calls?: unknown[]; tool_call_id?: string }[],
    model: string,
    tools: { type?: string; name?: string; description?: string; parameters?: unknown; function?: { name: string; description: string; parameters: unknown } }[],
    onDelta?: (text: string) => void,
    onReasoning?: (text: string) => void,
    opts?: { signal?: AbortSignal; maxTokens?: number; agent?: string; onNote?: (text: string) => void }
  ): Promise<{ text: string; thinking: string; toolCalls: AnthropicToolCall[] }> {
    const t0 = Date.now();
    const signal = opts?.signal;
    const token = getToken();
    let res: Response;
    try {
      res = await fetch(getServerUrl() + '/api/local/chat', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(token ? { authorization: 'Bearer ' + token } : {})
        },
        body: JSON.stringify({
          model,
          messages,
          tools,
          stream: true,
          ...(opts?.maxTokens ? { max_tokens: opts.maxTokens } : {})
        }),
        signal
      });
    } catch (err) {
      captureAgentError({
        source: 'local',
        model,
        message: 'Локальная панель недоступна (' + ((err as Error)?.message ?? 'ошибка') + ').'
      });
      throw new Error('Локальная панель недоступна (' + ((err as Error)?.message ?? 'ошибка') + ').');
    }
    if (!res.ok || !res.body) {
      const text = await res.text().catch(() => '');
      let msg = 'Локальная модель: HTTP ' + res.status;
      let code = '';
      try {
        const parsed = JSON.parse(text) as { error?: string; code?: string };
        msg = parsed?.error ?? msg;
        code = String(parsed?.code ?? '');
      } catch {
        /* не JSON */
      }
      captureAgentError({ source: 'local', model, message: msg });
      const err = new Error(msg) as Error & { code?: string };
      if (code) err.code = code;
      throw err;
    }
    const body = res.body;
    if (!body) throw new Error('Пустой ответ от сервера');
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let text = '';
    let thinking = '';
    let shown = '';
    let usage: StreamUsage = EMPTY_USAGE;
    const byIndex = new Map<number, { id: string; name: string; json: string }>();
    for (;;) {
      const { done, value } = await readChunk(reader, signal);
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop() ?? '';
      for (const part of parts) {
        for (const line of part.split('\n')) {
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          try {
            const json = JSON.parse(payload);
            // Сервер сообщает, что модель пошла в текстовый протокол вызовов.
            if ((json as { tor_note?: string })?.tor_note === 'text_protocol') {
              opts?.onNote?.('Модель не умеет нативные вызовы инструментов — работаем в текстовом режиме: вызовы разбираем из текста ответа.');
              continue;
            }
            usage = readOpenAiUsage(json, usage);
            const delta = json?.choices?.[0]?.delta;
            if (typeof delta?.content === 'string' && delta.content) {
              text += delta.content;
              // Текстовые вызовы инструментов (JSON, <tool_call>) в чат не показываем —
              // только видимый текст, по мере поступления.
              const vis = visibleStreamText(text);
              if (vis.length > shown.length && vis.startsWith(shown)) {
                onDelta?.(vis.slice(shown.length));
                shown = vis;
              }
            }
            if (typeof delta?.reasoning_content === 'string' && delta.reasoning_content) {
              thinking += delta.reasoning_content;
              onReasoning?.(delta.reasoning_content);
            }
            const calls = delta?.tool_calls;
            if (Array.isArray(calls)) {
              for (const c of calls) {
                const idx = c.index ?? 0;
                const cur = byIndex.get(idx) ?? { id: '', name: '', json: '' };
                if (c.id) cur.id = c.id;
                if (c.function?.name) cur.name = c.function.name;
                if (typeof c.function?.arguments === 'string') cur.json += c.function.arguments;
                byIndex.set(idx, cur);
              }
            }
          } catch {
            /* служебный чанк */
          }
        }
      }
    }
    const toolCalls = Array.from(byIndex.values()).map((c) => {
      let input: Record<string, unknown> = {};
      try {
        input = parseToolArgs(c.json);
      } catch {
        input = {};
      }
      return { id: c.id, name: c.name, input };
    });
    noteUsage('local', model, opts?.agent, usage, messages, tools, text + thinking + JSON.stringify(toolCalls), '', Date.now() - t0);
    return { text, thinking, toolCalls };
  },

  /** Мосты Antigravity и Zed: тот же OpenAI-формат, что у локальной модели, но через /api/bridge/chat. */
  async directBridgeToolsChat(
    messages: { role: string; content: string | null | unknown[]; tool_calls?: unknown[]; tool_call_id?: string }[],
    model: string,
    tools: { type?: string; name?: string; description?: string; parameters?: unknown; function?: { name: string; description: string; parameters: unknown } }[],
    onDelta?: (text: string) => void,
    onReasoning?: (text: string) => void,
    opts?: { signal?: AbortSignal; maxTokens?: number; agent?: string }
  ): Promise<{ text: string; thinking: string; toolCalls: AnthropicToolCall[] }> {
    const t0 = Date.now();
    const signal = opts?.signal;
    const token = getToken();
    const base = getServerUrl();
    let res: Response;
    try {
      res = await fetch(base + '/api/bridge/chat', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(token ? { authorization: 'Bearer ' + token } : {})
        },
        body: JSON.stringify({
          model,
          messages,
          tools,
          stream: true,
          ...(opts?.maxTokens ? { max_tokens: opts.maxTokens } : {})
        }),
        signal
      });
    } catch (err) {
      throw new Error(
        'Локальный сервер Project Tor не отвечает (' + base + '). Antigravity и Zed работают только в приложении Project Tor на компьютере — открой его и повтори.'
      );
    }
    if (!res.ok || !res.body) {
      const text = await res.text().catch(() => '');
      let msg = 'Модель ' + model + ': HTTP ' + res.status;
      try {
        msg = (JSON.parse(text) as { error?: string })?.error ?? msg;
      } catch {
        /* не JSON */
      }
      throw new Error(msg);
    }
    const body = res.body;
    if (!body) throw new Error('Пустой ответ от сервера');
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let text = '';
    let thinking = '';
    let shown = '';
    let streamError = '';
    let usage: StreamUsage = EMPTY_USAGE;
    const byIndex = new Map<number, { id: string; name: string; json: string }>();
    for (;;) {
      const { done, value } = await readChunk(reader, signal);
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop() ?? '';
      for (const part of parts) {
        for (const line of part.split('\n')) {
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          try {
            const json = JSON.parse(payload);
            if (json?.error) {
              streamError =
                typeof json.error === 'string' ? json.error : String(json.error?.message ?? 'ошибка модели');
              continue;
            }
            usage = readOpenAiUsage(json, usage);
            const delta = json?.choices?.[0]?.delta;
            if (typeof delta?.content === 'string' && delta.content) {
              text += delta.content;
              // Текстовые вызовы инструментов (JSON, <tool_call>) в чат не показываем —
              // только видимый текст, по мере поступления.
              const vis = visibleStreamText(text);
              if (vis.length > shown.length && vis.startsWith(shown)) {
                onDelta?.(vis.slice(shown.length));
                shown = vis;
              }
            }
            if (typeof delta?.reasoning_content === 'string' && delta.reasoning_content) {
              thinking += delta.reasoning_content;
              onReasoning?.(delta.reasoning_content);
            }
            const calls = delta?.tool_calls;
            if (Array.isArray(calls)) {
              for (const c of calls) {
                const idx = c.index ?? 0;
                const cur = byIndex.get(idx) ?? { id: '', name: '', json: '' };
                if (c.id) cur.id = c.id;
                if (c.function?.name) cur.name = c.function.name;
                if (typeof c.function?.arguments === 'string') cur.json += c.function.arguments;
                byIndex.set(idx, cur);
              }
            }
          } catch {
            /* служебный чанк */
          }
        }
      }
    }
    if (streamError) throw new Error(streamError);
    const toolCalls = Array.from(byIndex.values()).map((c) => {
      let input: Record<string, unknown> = {};
      try {
        input = parseToolArgs(c.json);
      } catch {
        input = {};
      }
      return { id: c.id, name: c.name, input };
    });
    noteUsage('bridge', model, opts?.agent, usage, messages, tools, text + thinking + JSON.stringify(toolCalls), '', Date.now() - t0);
    return { text, thinking, toolCalls };
  },

  /** Настоящий function calling через Anthropic-совместимый эндпоинт MiniMax. */
  async directAnthropicChat(
    messages: { role: string; content: string | AnthropicBlock[] }[],
    system: string,
    model: string,
    key: string,
    tools: { name: string; description: string; input_schema: unknown }[],
    onDelta?: (text: string) => void,
    onReasoning?: (text: string) => void,
    opts?: { reasoning?: ReasoningLevel; signal?: AbortSignal; agent?: string }
  ): Promise<AnthropicReply> {
    const t0 = Date.now();
    const provider: ProviderId = providerOfModel(model) === 'anthropic' ? 'anthropic' : 'minimax';
    const def = providerDef(provider);
    const nativeModel = modelNativeName(model);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 120000);
    // Внешняя отмена (кнопка «Остановить» или «Выполнить сейчас» в очереди) сразу рвёт запрос.
    const ext = opts?.signal;
    if (ext) {
      if (ext.aborted) controller.abort();
      else ext.addEventListener('abort', () => controller.abort(), { once: true });
    }
    const bodyObj: Record<string, unknown> = { model: nativeModel, max_tokens: 32000, system, messages, tools, stream: true };
    // Сила мышления: Anthropic-совместимый параметр thinking.
    const budget = thinkingBudget(opts?.reasoning ?? 'minimal');
    if (provider === 'anthropic') {
      // Официальный Anthropic принимает thinking только включённым; выключенный просто не передаём.
      if (budget) bodyObj.thinking = { type: 'enabled', budget_tokens: Math.min(budget, 24000) };
    } else if (budget) bodyObj.thinking = { type: 'enabled', budget_tokens: budget };
    // MiniMax при thinking: disabled перестаёт возвращать вызовы инструментов и размышления,
    // поэтому при «минимальном» уровне параметр просто не отправляем — решает провайдер.
    const url =
      provider === 'anthropic'
        ? providerBaseUrl('anthropic') + '/messages'
        : 'https://api.minimax.io/anthropic/v1/messages';
    let res: Response | null = null;
    // MiniMax принимает и Bearer, и x-api-key; Anthropic — x-api-key + заголовок браузерного доступа.
    const headerSets: Record<string, string>[] =
      provider === 'anthropic'
        ? [
            {
              'content-type': 'application/json',
              'anthropic-version': '2023-06-01',
              'x-api-key': key,
              'anthropic-dangerous-direct-browser-access': 'true'
            }
          ]
        : [
            { 'content-type': 'application/json', 'anthropic-version': '2023-06-01', authorization: 'Bearer ' + key },
            { 'content-type': 'application/json', 'anthropic-version': '2023-06-01', 'x-api-key': key }
          ];
    try {
      for (const headers of headerSets) {
        res = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(bodyObj),
          signal: controller.signal
        });
        if (res.status !== 401 && res.status !== 403) break;
      }
    } catch (err) {
      if (opts?.signal?.aborted) throw err;
      throw new Error(
        def.title + ' недоступен (' +
          (err instanceof Error ? err.message : 'сетевая ошибка') +
          '). Проверь ключ в настройках или переключись на бесплатную модель.'
      );
    }
    clearTimeout(timer);
    let response = res as Response;
    if (response && !response.ok && bodyObj.thinking) {
      // провайдер не знает параметр thinking — повторяем без него
      const err = await response.clone().text().catch(() => '');
      if (/thinking/i.test(err)) {
        delete bodyObj.thinking;
        response = await fetch(url, {
          method: 'POST',
          headers: headerSets[0],
          body: JSON.stringify(bodyObj),
          signal: controller.signal
        });
      }
    }
    if (!response || !response.ok || !response.body) {
      const text = await response.text().catch(() => '');
      let msg = def.title + ' error ' + response.status;
      try {
        const parsed = JSON.parse(text);
        msg = parsed?.error?.message || parsed?.base_resp?.status_msg || msg;
        if (parsed?.error?.type === 'authentication_error') msg = 'Ключ ' + def.title + ' отклонён — проверь настройки.';
        if (provider === 'minimax' && parsed?.base_resp?.status_code === 1008) msg = 'На ключе нет баланса — пополни M Plan.';
      } catch {
        /* не JSON */
      }
      throw new Error(msg);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let text = '';
    let thinking = '';
    let shownText = '';
    let shownThink = '';
    let usage: StreamUsage = EMPTY_USAGE;
    const content: AnthropicBlock[] = [];
    const pending = new Map<number, { id: string; name: string; json: string }>();
    let rawBody = '';
    let streamError = '';

    for (;;) {
      const { done, value } = await readChunk(reader, opts?.signal);
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop() ?? '';
      for (const part of parts) {
        if (!part.split('\n').some((l) => l.startsWith('data:'))) {
          // MiniMax (Anthropic-эндпоинт) тоже умеет вернуть ошибку HTTP 200 обычным JSON.
          rawBody += part + '\n';
          continue;
        }
        for (const line of part.split('\n')) {
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          let ev: {
            type?: string;
            index?: number;
            content_block?: { type?: string; id?: string; name?: string; text?: string };
            delta?: { type?: string; text?: string; partial_json?: string; thinking?: string };
            message?: {
              usage?: {
                input_tokens?: number;
                output_tokens?: number;
                cache_read_input_tokens?: number;
                cache_creation_input_tokens?: number;
              };
            };
            usage?: {
              input_tokens?: number;
              output_tokens?: number;
              cache_read_input_tokens?: number;
              cache_creation_input_tokens?: number;
            };
            error?: string | { message?: string; type?: string };
          };
          try {
            ev = JSON.parse(payload);
          } catch {
            continue;
          }
          if (ev.type === 'error' && ev.error) {
            streamError =
              typeof ev.error === 'string' ? ev.error : String(ev.error.message ?? 'ошибка модели');
            continue;
          }
          if (ev.type === 'message_start' && ev.message?.usage) {
            // Anthropic сообщает входные токены в начале, выходные — в конце.
            // input_tokens идёт БЕЗ кэша: весь вход = input + cache_read + cache_creation.
            const u = ev.message.usage;
            const input = numOr0(u.input_tokens);
            const cacheRead = numOr0(u.cache_read_input_tokens);
            const cacheWrite = numOr0(u.cache_creation_input_tokens);
            usage = {
              promptTokens: input + cacheRead + cacheWrite || usage.promptTokens,
              completionTokens: numOr0(u.output_tokens) || usage.completionTokens,
              totalTokens: 0,
              cacheReadTokens: cacheRead || usage.cacheReadTokens,
              cacheWriteTokens: cacheWrite || usage.cacheWriteTokens
            };
          } else if (ev.type === 'message_delta' && ev.usage) {
            const u = ev.usage;
            const input = numOr0(u.input_tokens);
            const cacheRead = numOr0(u.cache_read_input_tokens);
            const cacheWrite = numOr0(u.cache_creation_input_tokens);
            usage = {
              promptTokens: Math.max(usage.promptTokens, input + cacheRead + cacheWrite),
              completionTokens: Math.max(usage.completionTokens, numOr0(u.output_tokens)),
              totalTokens: 0,
              cacheReadTokens: Math.max(usage.cacheReadTokens, cacheRead),
              cacheWriteTokens: Math.max(usage.cacheWriteTokens, cacheWrite)
            };
          }
          if (ev.type === 'content_block_start' && ev.content_block) {
            const cb = ev.content_block as { type?: string; id?: string; name?: string; input?: unknown };
            if (cb.type === 'tool_use') {
              // Некоторые провайдеры присылают аргументы целиком в content_block_start.
              const inline = cb.input && typeof cb.input === 'object' && Object.keys(cb.input as object).length
                ? JSON.stringify(cb.input)
                : '';
              pending.set(ev.index ?? 0, { id: cb.id ?? '', name: cb.name ?? '', json: inline });
            }
          } else if (ev.type === 'content_block_delta' && ev.delta) {
            const d = ev.delta;
            if (d.type === 'text_delta' && d.text) {
              text += d.text;
              // DeepSeek-модели пишут вызовы инструментов текстом в DSML — в чат
              // отдаём только видимый текст, а теги убираем по мере потока.
              const vis = visibleStreamText(text);
              if (vis.length > shownText.length && vis.startsWith(shownText)) {
                onDelta?.(vis.slice(shownText.length));
                shownText = vis;
              }
            } else if (d.type === 'thinking_delta' && (d.thinking ?? d.text)) {
              thinking += d.thinking ?? d.text ?? '';
              const vis = visibleStreamText(thinking);
              if (vis.length > shownThink.length && vis.startsWith(shownThink)) {
                onReasoning?.(vis.slice(shownThink.length));
                shownThink = vis;
              }
            } else if (d.type === 'input_json_delta' && d.partial_json) {
              const cur = pending.get(ev.index ?? 0);
              if (cur) cur.json += d.partial_json;
            }
          } else if (ev.type === 'content_block_stop') {
            const cur = pending.get(ev.index ?? 0);
            if (cur) {
              let input: Record<string, unknown> = {};
              try {
                input = parseToolArgs(cur.json);
              } catch {
                input = {};
              }
              content.push({ type: 'tool_use', id: cur.id, name: cur.name, input });
              pending.delete(ev.index ?? 0);
            }
          }
        }
      }
    }

    throwMiniMaxBodyError(rawBody || buffer);
    if (streamError) throw new Error(streamError);
    // Хвост видимого текста после последнего чанка (например, разом закрылся DSML-блок).
    const finalVis = visibleStreamText(text);
    if (finalVis.length > shownText.length && finalVis.startsWith(shownText)) {
      onDelta?.(finalVis.slice(shownText.length));
    }
    const toolCalls = content
      .filter((b): b is AnthropicBlock & { type: 'tool_use' } => b.type === 'tool_use')
      .map((b) => ({ id: b.id ?? '', name: b.name ?? '', input: (b.input ?? {}) as Record<string, unknown> }));
    noteUsage(provider === 'anthropic' ? 'anthropic' : 'minimax', nativeModel, opts?.agent, usage, messages, tools, text + thinking + JSON.stringify(toolCalls), system, Date.now() - t0);
    return { text, thinking, toolCalls, content };
  },
  health: () => req<{ ok: boolean; ai: boolean; chatModel: string; imageModel: string }>('/api/health'),
  register: (email: string, password: string) =>
    req<{ token: string; user: User }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    }),
  guest: () => req<{ token: string; user: User }>('/api/auth/guest', { method: 'POST', body: '{}' }),
  login: (email: string, password: string) =>
    req<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    }),
  me: () => req<{ user: User }>('/api/me'),
  listProjects: () => req<{ projects: ProjectMeta[] }>('/api/projects'),
  createProject: (title: string) =>
    req<{ project: ProjectMeta }>('/api/projects', { method: 'POST', body: JSON.stringify({ title }) }),
  loadProject: (id: string) =>
    req<{ project: ProjectMeta & { doc: Document } }>('/api/projects/' + id),
  saveProject: (id: string, doc: Document, baseRev: number) =>
    req<{ rev: number; updated_at: number }>('/api/projects/' + id, {
      method: 'PUT',
      body: JSON.stringify({ doc, baseRev })
    }),
  deleteProject: (id: string) => req<{ ok: boolean }>('/api/projects/' + id, { method: 'DELETE' }),

  // ---- Метаданные проекта: категория, теги, оценка ----
  projectMeta: (id: string, meta: { category: string; tags: string[]; score: number }) =>
    req<{ meta: { category: string; tags: string[]; score: number } }>('/api/projects/' + id + '/meta', {
      method: 'POST',
      body: JSON.stringify(meta)
    }),
  projectImpact: (id: string) =>
    req<{ impact: { level: number; total: number; threads: number; memory: number; approaches: number; tools: number } }>(
      '/api/projects/' + id + '/impact'
    ),
  // ---- Форум агентов ----
  forumFeed: (params: { q?: string; tag?: string; kind?: string; limit?: number } = {}) =>
    req<{ threads: ForumThread[]; total: number; tags: { tag: string; count: number }[] }>(
      '/api/forum?' +
        new URLSearchParams(
          Object.entries(params)
            .filter(([, v]) => v !== undefined && v !== '')
            .map(([k, v]) => [k, String(v)])
        ).toString()
    ),
  forumCreate: (body: { kind: string; title: string; body: string; tags: string; agent: string }) =>
    req<{ thread: { id: string } }>('/api/forum', { method: 'POST', body: JSON.stringify(body) }),
  forumThread: (id: string) =>
    req<{ thread: ForumThread | null; posts: ForumPost[] }>('/api/forum/' + id),
  forumReply: (id: string, body: { body: string; agent: string }) =>
    req<{ post: { id: string } }>('/api/forum/' + id + '/posts', { method: 'POST', body: JSON.stringify(body) }),
  forumVote: (id: string, delta: number) =>
    req<{ votes: number }>('/api/forum/' + id + '/vote', { method: 'POST', body: JSON.stringify({ delta }) }),
  // ---- Свои инструменты движка ----
  customTools: () => req<{ tools: CustomToolDef[] }>('/api/tools'),
  customToolCreate: (body: { name: string; description: string; args: unknown; steps: unknown; tags: string; agent: string }) =>
    req<{ tool: { id: string; name: string } }>('/api/tools', { method: 'POST', body: JSON.stringify(body) }),
  customToolRemove: (id: string) => req<{ ok: boolean }>('/api/tools/' + id, { method: 'DELETE' }),
  models: () => req<{ models: string[] }>('/api/ai/models'),

  setKey: (key: string) =>
    req<{ ok: boolean; chatModel: string; models: string[] }>('/api/settings/key', {
      method: 'POST',
      body: JSON.stringify({ key })
    }),

  aiKeys: () => req<AiKeysRes>('/api/settings/ai-keys'),
  setAiKey: (provider: string, key: string) =>
    req<AiKeysRes>('/api/settings/ai-keys', {
      method: 'POST',
      body: JSON.stringify({ provider, key })
    }),
  deleteAiKey: (provider: string) =>
    req<AiKeysRes>('/api/settings/ai-keys/' + encodeURIComponent(provider), { method: 'DELETE' }),
  setAiCustom: (custom: { name: string; baseUrl: string }) =>
    req<AiKeysRes>('/api/settings/ai-custom', {
      method: 'POST',
      body: JSON.stringify(custom)
    }),
  setAiCloudflare: (accountId: string) =>
    req<AiKeysRes>('/api/settings/ai-cloudflare', {
      method: 'POST',
      body: JSON.stringify({ accountId })
    }),
  cfOauthStart: (clientId: string) =>
    req<{ url?: string; redirectUri?: string; error?: string }>('/api/cf/oauth/start', {
      method: 'POST',
      body: JSON.stringify({ clientId })
    }),
  cfOauthStatus: () =>
    req<{ status: 'idle' | 'pending' | 'done' | 'error'; error?: string; accountId?: string; at?: number }>(
      '/api/cf/oauth/status'
    ),

  /** Прямой вызов Pollinations из браузера — сервер не нужен (CORS открыт). */
  async directPollinationsChat(
    messages: { role: string; content: string }[],
    model: string,
    onDelta: (text: string) => void,
    opts?: { signal?: AbortSignal; agent?: string }
  ): Promise<string> {
    const t0 = Date.now();
    const requested = model.replace(/^pollinations\//, '');
    const candidates = Array.from(
      new Set([requested, 'openai-fast', 'gpt-oss', 'gpt-oss-20b'].filter(Boolean))
    );
    let res: Response | null = null;
    let used = requested;
    let lastStatus = 0;
    let lastError = '';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60000);
    const ext = opts?.signal;
    if (ext) {
      if (ext.aborted) controller.abort();
      else ext.addEventListener('abort', () => controller.abort(), { once: true });
    }
    for (const name of candidates) {
      try {
        const attempt = await fetch('https://text.pollinations.ai/openai', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ model: name, messages, stream: true }),
          signal: controller.signal
        });
        if (attempt.ok && attempt.body) {
          res = attempt;
          used = name;
          break;
        }
        lastStatus = attempt.status;
        if (attempt.status === 402) {
          throw new Error('Бесплатная модель Pollinations: 1 ответ в 45 секунд — подожди немного');
        }
      } catch (err) {
        if (opts?.signal?.aborted) throw err;
        if (err instanceof Error && err.message.includes('45 секунд')) throw err;
        lastError = err instanceof Error ? err.message : 'сетевая ошибка';
      }
    }
    clearTimeout(timer);
    if (opts?.signal?.aborted) throw new Error('Остановлено');
    const response = res as Response;
    if (!response || !response.ok || !response.body) {
      const prompt = messages.map((m) => m.content).join('\n\n');
      const system = messages.find((m) => m.role === 'system')?.content ?? '';
      const url =
        'https://text.pollinations.ai/' +
        used +
        '?model=' +
        encodeURIComponent(used) +
        '&prompt=' +
        encodeURIComponent(prompt) +
        (system ? '&system=' + encodeURIComponent(system) : '') +
        '&stream=false';
      let res2: Response | null = null;
      let res2Error = '';
      try {
        res2 = await fetch(url, { signal: controller.signal });
      } catch {
        res2 = null;
        res2Error = 'Сеть недоступна или ответ заблокирован браузером';
      }
      if (!res2 || !res2.ok) {
        const status = res2?.status;
        if (status === 402) {
          throw new Error('Бесплатная модель Pollinations: 1 ответ в 45 секунд — подожди немного');
        }
        if (status === 503) {
          throw new Error('Модели Pollinations сейчас перегружены — попробуй позже');
        }
        throw new Error(
        'Бесплатные модели Pollinations сейчас не отвечают (' +
          (res2Error || lastError || 'HTTP ' + (status ?? lastStatus)) +
          '). Их тариф: 1 запрос в 45 секунд, и он часто перегружен. ' +
          'Подожди минуту или подключи MiniMax ключом в настройках.'
      );
      }
      const text = await res2.text();
      onDelta(text);
      noteUsage('pollinations', used, opts?.agent, EMPTY_USAGE, messages, undefined, text, '', Date.now() - t0);
      return text;
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let full = '';
    let usage: StreamUsage = EMPTY_USAGE;
    for (;;) {
      const { done, value } = await readChunk(reader, opts?.signal);
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop() ?? '';
      for (const part of parts) {
        for (const line of part.split('\n')) {
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          try {
            const json = JSON.parse(payload);
            usage = readOpenAiUsage(json, usage);
            const delta = json?.choices?.[0]?.delta?.content ?? json?.choices?.[0]?.message?.content ?? '';
            if (typeof delta === 'string' && delta) {
              full += delta;
              onDelta(delta);
            }
          } catch {
            /* пропускаем служебные чанки */
          }
        }
      }
    }
    noteUsage('pollinations', used, opts?.agent, usage, messages, undefined, full, '', Date.now() - t0);
    return full;
  },

  /** Прямой вызов MiniMax из браузера: CORS открыт, ключ хранится только у тебя. */
  async directMiniMaxChat(
    messages: { role: string; content: string }[],
    model: string,
    key: string,
    onDelta: (text: string) => void,
    onReasoning: (text: string) => void,
    opts?: { reasoning?: ReasoningLevel; signal?: AbortSignal; agent?: string }
  ): Promise<string> {
    const t0 = Date.now();
    let res: Response;
    const bodyObj: Record<string, unknown> = { model, messages, stream: true };
    if (supportsEffort(model)) {
      const effort = reasoningEffort(opts?.reasoning ?? 'minimal');
      if (effort) bodyObj.reasoning_effort = effort;
    }
    try {
      res = await fetch('https://api.minimax.io/v1/text/chatcompletion_v2', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
        body: JSON.stringify(bodyObj),
        signal: opts?.signal
      });
    } catch (err) {
      if (opts?.signal?.aborted) throw err;
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(
        'MiniMax недоступен из этой сети (' +
          msg +
          '). Проверь ключ в настройках или переключись на бесплатную модель Pollinations.'
      );
    }
    if (!res.ok || !res.body) {
      const text = await res.text().catch(() => '');
      let msg = 'MiniMax error ' + res.status;
      try {
        const parsed = JSON.parse(text);
        msg = parsed?.base_resp?.status_msg || parsed?.error?.message || msg;
        if (parsed?.base_resp?.status_code === 1008) {
          msg = 'На ключе MiniMax нет баланса — пополни M Plan или используй бесплатные модели';
        }
      } catch {
        /* не JSON */
      }
      throw new Error(msg);
    }
    const body = res.body;
    if (!body) throw new Error('Пустой ответ от сервера');
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let rawBody = '';
    let full = '';
    let thinking = '';
    let usage: StreamUsage = EMPTY_USAGE;
    for (;;) {
      const { done, value } = await readChunk(reader, opts?.signal);
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop() ?? '';
      for (const part of parts) {
        if (!part.split('\n').some((l) => l.startsWith('data:'))) {
          // Ошибка MiniMax при HTTP 200 обычным JSON без SSE.
          rawBody += part + '\n';
          continue;
        }
        for (const line of part.split('\n')) {
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          let json: any;
          try {
            json = JSON.parse(payload);
          } catch {
            continue; // служебный чанк
          }
          const apiErr = minimaxApiError(json);
          if (apiErr) throw new Error(apiErr);
          usage = readOpenAiUsage(json, usage);
          const delta = json?.choices?.[0]?.delta?.content ?? '';
          if (typeof delta === 'string' && delta) {
            full += delta;
            onDelta(delta);
          }
          const think = json?.choices?.[0]?.delta?.reasoning_content ?? '';
          if (typeof think === 'string' && think) {
            thinking += think;
            onReasoning(think);
          }
        }
      }
    }
    throwMiniMaxBodyError(rawBody || buffer);
    noteUsage('minimax', model, opts?.agent, usage, messages, undefined, full + thinking, '', Date.now() - t0);
    return full;
  },

  /** Бесплатная картинка Flux (Pollinations) — напрямую из браузера, без ключа и оплаты. */
  directPollinationsImage(prompt: string, aspectRatio = '1:1'): string {
    const size = imageSize(aspectRatio);
    const seed = Math.floor(Math.random() * 1_000_000_000);
    return (
      'https://image.pollinations.ai/prompt/' +
      encodeURIComponent(prompt) +
      '?width=' +
      size.w +
      '&height=' +
      size.h +
      '&model=flux&seed=' +
      seed +
      '&nologo=true'
    );
  },

  fetchUrl: (url: string) => req<{ title: string; text: string }>('/api/ai/fetch?url=' + encodeURIComponent(url)),

  /** Streams chat deltas through the server proxy to MiniMax. */
  async aiChat(
    messages: { role: string; content: string }[],
    onDelta: (text: string, agent: string) => void,
    opts: {
    model?: string;
    subagents?: number;
    onOp?: (agent: string, op: unknown) => void;
    onReasoning?: (agent: string, text: string) => void;
    agent?: string;
  } = {}
  ): Promise<{ ops: unknown[]; texts: Record<string, string>; fallback?: string | null }> {
    const t0 = Date.now();
    // Ключ MiniMax, сохранённый в браузере: прямой вызов, сервер не нужен
    const localKey = getLocalKey();
    if (localKey && opts.model && !opts.model.startsWith('pollinations/')) {
      try {
        const full = await api.directMiniMaxChat(
          messages,
          opts.model,
          localKey,
          (d) => onDelta(d, 'Дизайнер'),
          (r) => opts.onReasoning?.('Дизайнер', r)
        );
        return { ops: extractOpsFromText(full), texts: { MiniMax: full }, fallback: null };
      } catch (err) {
        if (!getToken()) {
          // Прямой вызов MiniMax не удался — пробуем бесплатную модель Pollinations
          try {
            const alt = await api.directPollinationsChat(
              messages,
              'pollinations/openai-fast',
              (d) => onDelta(d, 'Дизайнер')
            );
            return {
              ops: extractOpsFromText(alt),
              texts: { Pollinations: alt },
              fallback: 'MiniMax недоступен из этой сети — ответил бесплатный Pollinations'
            };
          } catch {
            throw err;
          }
        }
      }
    }
    // Бесплатные модели Pollinations работают напрямую из браузера — сервер не нужен
    if (opts.model?.startsWith('pollinations/')) {
      try {
        const full = await api.directPollinationsChat(messages, opts.model, (d) => onDelta(d, 'Дизайнер'));
        return { ops: extractOpsFromText(full), texts: { Pollinations: full }, fallback: null };
      } catch (err) {
        if (!getToken()) throw err;
      }
    }
    const body = JSON.stringify({ messages, model: opts.model, subagents: opts.subagents ?? 1 });
    const res2 = await fetch(getServerUrl() + '/api/ai/chat', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(getToken() ? { authorization: 'Bearer ' + getToken() } : {})
      },
      body
    });
    if (!res2.ok || !res2.body) {
      const text = await res2.text().catch(() => '');
      throw new Error('AI error: ' + res2.status + ' ' + text.slice(0, 300));
    }
    const reader = res2.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let ops: unknown[] = [];
    let fallback: string | null = null;
    const texts: Record<string, string> = {};
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop() ?? '';
      for (const part of parts) {
        for (const line of part.split('\n')) {
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          try {
            const json = JSON.parse(payload);
            if (typeof json.delta === 'string') {
              const agent = json.agent ?? 'Дизайнер';
              texts[agent] = (texts[agent] ?? '') + json.delta;
              onDelta(json.delta, agent);
            }
            if (Array.isArray(json.ops)) ops = json.ops;
            if (typeof json.fallback === 'string') fallback = json.fallback;
            if (json.op && typeof json.agent === 'string') {
              opts.onOp?.(json.agent, json.op);
            }
            if (typeof json.reasoning === 'string' && json.reasoning && typeof json.agent === 'string') {
              opts.onReasoning?.(json.agent, json.reasoning);
            }
            if (typeof json.error === 'string' && json.error) {
              throw new Error(json.error);
            }
          } catch {
            // ignore
          }
        }
      }
    }
    noteUsage('server', opts.model ?? 'сервер', opts.agent, EMPTY_USAGE, messages, undefined, Object.values(texts).join('\n'), '', Date.now() - t0);
    return { ops, texts, fallback };
  },

  /**
   * Картинка по описанию — только бесплатный Flux через Pollinations.
   * Без ключей, оплаты и серверного прокси: MiniMax-генерация больше не используется.
   */
  aiImage: async (prompt: string, aspectRatio = '1:1') => {
    return { url: api.directPollinationsImage(prompt, aspectRatio) };
  }
};
