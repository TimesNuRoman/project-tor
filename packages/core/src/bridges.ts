/**
 * Бесплатные модели двух ИИ-инструментов на машине человека:
 *  - Antigravity (Google) — через CLI «agy» (headless-режим, без ключей);
 *  - Zed — облачные модели аккаунта Zed по его токену (cloud.zed.dev).
 *
 * Здесь только чистые функции: id моделей, разбор каталогов, сборка запроса
 * и превращение их потоков в привычный OpenAI SSE. Сеть и процессы — на сервере.
 */

/* ======================= общее: id моделей ======================= */

export const AGY_PREFIX = 'antigravity/';
export const ZED_PREFIX = 'zed/';
export type BridgeProvider = 'antigravity' | 'zed';

/** Провайдер моста по id модели («antigravity/…» или «zed/…»). */
export function bridgeProvider(model?: string | null): BridgeProvider | null {
  const m = String(model ?? '');
  if (m.startsWith(AGY_PREFIX)) return 'antigravity';
  if (m.startsWith(ZED_PREFIX)) return 'zed';
  return null;
}

export function isBridgeModel(model?: string | null): boolean {
  return bridgeProvider(model) !== null;
}

/** Чистое имя модели без префикса провайдера. */
export function bridgeModelId(model?: string | null): string {
  const m = String(model ?? '');
  const p = bridgeProvider(m);
  if (p === 'antigravity') return m.slice(AGY_PREFIX.length);
  if (p === 'zed') return m.slice(ZED_PREFIX.length);
  return m;
}

export function bridgeModelKey(provider: BridgeProvider, id: string): string {
  return (provider === 'antigravity' ? AGY_PREFIX : ZED_PREFIX) + id;
}

/** Короткая подпись провайдера для интерфейса. */
export function bridgeProviderTitle(provider: BridgeProvider): string {
  return provider === 'antigravity' ? 'Antigravity' : 'Zed';
}

/* ======================= Antigravity (agy) ======================= */

export interface AgyModel {
  id: string;
  name: string;
  note?: string;
}

/** Подпись модели Antigravity: «gemini-helium» → «Gemini Helium». */
export function agyModelLabel(id: string): string {
  const raw = String(id ?? '').trim();
  if (!raw) return '';
  const words = raw.split(/[-_]+/).filter(Boolean);
  const out: string[] = [];
  let prevNum = false;
  for (const w of words) {
    const num = /^\d+$/.test(w);
    if (w === 'xhigh') out.push('Extra High');
    else if (w === 'high') out.push('High');
    else out.push(w.charAt(0).toUpperCase() + w.slice(1));
    // «claude-opus-5-5» → «Claude Opus 5.5»: соседние числа — версия через точку.
    if (num && prevNum && out.length >= 2) {
      out[out.length - 2] = out[out.length - 2] + '.' + out[out.length - 1];
      out.pop();
    }
    prevNum = num;
  }
  return out.join(' ');
}

function cleanAgyId(token: string): string {
  return String(token ?? '')
    .trim()
    .replace(/^[s*•\-–—>]+/, '')
    .replace(/[»,.;:)]+$/, '')
    .trim();
}

const AGY_ID_RE = /^[a-zA-Z][a-zA-Z0-9._-]*$/;

/**
 * Разбирает вывод «agy models». Формат у CLI может меняться, поэтому понимаем
 * несколько вариантов: JSON-массив строк/объектов, {models:[…]}, NDJSON и
 * обычные строки вида «gemini-helium  Gemini Helium — описание».
 */
export function parseAgyModels(text: string): AgyModel[] {
  const raw = String(text ?? '').trim();
  if (!raw) return [];
  const out: AgyModel[] = [];
  const seen = new Set<string>();
  const add = (idRaw: string, nameRaw?: string, noteRaw?: string) => {
    const id = cleanAgyId(idRaw).toLowerCase();
    if (!id || seen.has(id) || !AGY_ID_RE.test(id)) return;
    seen.add(id);
    const name = String(nameRaw ?? '').trim() || agyModelLabel(id);
    const note = String(noteRaw ?? '').trim();
    out.push({ id, name, ...(note ? { note } : {}) });
  };
  // 1) JSON целиком
  const tryJson = (chunk: string): boolean => {
    let parsed: any;
    try {
      parsed = JSON.parse(chunk);
    } catch {
      return false;
    }
    const list = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.models)
        ? parsed.models
        : Array.isArray(parsed?.data)
          ? parsed.data
          : Array.isArray(parsed?.items)
            ? parsed.items
            : null;
    if (!list) return false;
    for (const item of list) {
      if (typeof item === 'string') add(item);
      else if (item && typeof item === 'object') {
        const o = item as Record<string, unknown>;
        const id = String(o.id ?? o.model ?? o.name ?? o.model_id ?? '');
        const name = String(o.display_name ?? o.displayName ?? o.title ?? o.name ?? '') || undefined;
        const note = String(o.description ?? o.note ?? o.provider ?? '') || undefined;
        if (id) add(id, name && name !== id ? name : undefined, note);
      }
    }
    return out.length > 0;
  };
  if (raw.startsWith('[') || raw.startsWith('{')) {
    if (tryJson(raw)) return out;
  }
  // 2) строки (в т.ч. NDJSON)
  for (const lineRaw of raw.split(/\r?\n/)) {
    const line = lineRaw.trim();
    if (!line) continue;
    if (line.startsWith('{') || line.startsWith('[')) {
      tryJson(line);
      continue;
    }
    const cleaned = line.replace(/^[\s*•\-–—>]+/, '').trim();
    if (!cleaned) continue;
    // заголовки секций вроде «Models:» / «Available models» пропускаем
    if (/^(models?|available|доступн|список|default|current|usage|quota)\b/i.test(cleaned) && !/[:=]/.test(cleaned)) continue;
    // сообщения об ошибках и подсказки CLI — не модели
    if (/^(no|not|error|warning|warn|failed|fail|please|could|cannot|can't|unable|unknown|try|use|run|see|if|to|for|with|login|sign)\b/i.test(cleaned) && !/[:=|]/.test(cleaned)) continue;
    const m = /^([A-Za-z][A-Za-z0-9._-]*)(.*)$/.exec(cleaned);
    if (!m) continue;
    const id = m[1];
    if (/^(models?|available|default|current|usage|quota|version)$/i.test(id)) continue;
    const rest = m[2].replace(/^[\s:–—|,\-]+/, '').trim();
    let name: string | undefined;
    let note: string | undefined;
    if (rest) {
      const parts = rest.split(/\s+[—–-]\s+|\s*\|\s*|\t+|\s{2,}/).map((s) => s.trim()).filter(Boolean);
      name = parts[0];
      if (parts.length > 1) note = parts.slice(1).join(' · ');
    }
    add(id, name, note);
  }
  return out;
}

/** Системная подсказка для агента, если он пойдёт текстовым протоколом. */
export function bridgeNeedsTextProtocol(provider: BridgeProvider): boolean {
  return provider === 'antigravity';
}

/**
 * Схлопывает переписку OpenAI-формата в один текстовый запрос для «agy -p».
 * Ограничение длины — у Windows предел длины командной строки ~32K символов.
 */
export function buildAgyPrompt(
  messages: { role: string; content?: string | null | unknown[] }[],
  limitChars = 24000
): string {
  const textOf = (c: unknown): string => {
    if (typeof c === 'string') return c;
    if (!Array.isArray(c)) return c == null ? '' : String(c);
    return c
      .map((p: any) => (typeof p === 'string' ? p : p?.type === 'text' ? String(p.text ?? '') : p?.type === 'image_url' || p?.type === 'image' ? '[изображение]' : ''))
      .filter(Boolean)
      .join(' ');
  };
  const systems: string[] = [];
  const turns: string[] = [];
  for (const m of messages ?? []) {
    if (!m) continue;
    const text = textOf(m.content).trim();
    if (!text) continue;
    if (m.role === 'system' || m.role === 'developer') systems.push(text);
    else if (m.role === 'user') turns.push('Пользователь:\n' + text);
    else if (m.role === 'assistant') turns.push('Ассистент:\n' + text);
    else if (m.role === 'tool') turns.push('Результат инструмента:\n' + text);
  }
  const head = systems.join('\n\n');
  const tail = 'Ответь на последнее сообщение пользователя. Не используй свои инструменты и не меняй файлы — просто напиши ответ.';
  const assemble = (parts: string[]) => [head, parts.join('\n\n---\n\n'), tail].filter(Boolean).join('\n\n');
  let body = turns.slice();
  let prompt = assemble(body);
  // слишком длинно — выбрасываем самые старые реплики, последнюю оставляем
  while (prompt.length > limitChars && body.length > 1) {
    body.shift();
    prompt = assemble(body);
  }
  if (prompt.length > limitChars) prompt = prompt.slice(prompt.length - limitChars);
  return prompt;
}

/** Событие потока «agy -p --output-format stream-json» (NDJSON). */
export interface AgyEvent {
  text?: string;
  thinking?: string;
  /** Финальный ответ из result — если модель не стримила текст дельтами. */
  response?: string;
  error?: string;
  finished?: boolean;
}

/** Разбирает одну строку NDJSON потока agy. null — не событие / не распознано. */
export function parseAgyStreamLine(line: string): AgyEvent | null {
  const raw = String(line ?? '').trim();
  if (!raw || !raw.startsWith('{')) return null;
  let obj: any;
  try {
    obj = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!obj || typeof obj !== 'object') return null;
  const ev = String(obj.event ?? obj.type ?? '');
  if (ev === 'init') return {};
  if (ev === 'step_update' || ev === 'step' || ev === 'delta') {
    const su = obj.step_update ?? obj.step ?? obj;
    const stepType = String(su?.step_type ?? su?.type ?? '');
    const delta = su?.text_delta ?? su?.text ?? su?.delta ?? '';
    if (typeof delta === 'string' && delta) {
      if (/think|reason/i.test(stepType)) return { thinking: delta };
      if (/user_input/i.test(stepType)) return {};
      return { text: delta };
    }
    return {};
  }
  if (ev === 'result' || ev === 'done' || ev === 'error' || ev === 'end') {
    const r = obj.result ?? obj.data ?? obj;
    const status = String(r?.status ?? obj.status ?? '').toLowerCase();
    const errRaw = r?.error ?? obj.error ?? (ev === 'error' ? obj.message : '');
    const error = typeof errRaw === 'string' && errRaw ? errRaw : errRaw ? String(errRaw?.message ?? 'ошибка Antigravity CLI') : '';
    const response = typeof r?.response === 'string' ? r.response : typeof obj.response === 'string' ? obj.response : '';
    const failed = !!error || /error|fail|cancel/.test(status);
    return { ...(response ? { response } : {}), ...(failed ? { error: error || 'Antigravity CLI не смог ответить' } : {}), finished: true };
  }
  // голые события без конверта: {"text_delta":"…"} или {"type":"…"}
  const delta = obj.text_delta ?? obj.delta;
  if (typeof delta === 'string' && delta) return { text: delta };
  if (typeof obj.response === 'string' && obj.response) return { response: obj.response, finished: true };
  return null;
}

/* ======================= Zed ======================= */

export const ZED_MODELS_URL = 'https://cloud.zed.dev/models';
export const ZED_ENDPOINT = 'https://cloud.zed.dev/completions';
export const ZED_VERSION = '0.228.0+stable.203.8421009ef8a022df1196d54bb42fd94366ec0988';

export interface ZedModelInfo {
  id: string;
  name: string;
  /** Ключ провайдера Zed: anthropic | google | open_ai | x_ai. */
  provider: string;
  context: number;
  output: number;
  supportsReasoning: boolean;
  supportsImages: boolean;
  supportsTools: boolean;
  latest?: boolean;
}

/** Запасной каталог Zed (если сеть или /models не ответили, а токен есть). */
export const ZED_MODELS_FALLBACK: ZedModelInfo[] = [
  { id: 'claude-sonnet-5', name: 'Claude Sonnet 5', provider: 'anthropic', context: 1000000, output: 128000, supportsReasoning: true, supportsImages: true, supportsTools: true, latest: true },
  { id: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6', provider: 'anthropic', context: 1000000, output: 64000, supportsReasoning: true, supportsImages: true, supportsTools: true },
  { id: 'claude-sonnet-4-5', name: 'Claude Sonnet 4.5', provider: 'anthropic', context: 200000, output: 8192, supportsReasoning: true, supportsImages: true, supportsTools: true },
  { id: 'claude-haiku-4-5', name: 'Claude Haiku 4.5', provider: 'anthropic', context: 200000, output: 64000, supportsReasoning: true, supportsImages: true, supportsTools: true },
  { id: 'gpt-6-luna', name: 'GPT-6 Luna', provider: 'open_ai', context: 400000, output: 128000, supportsReasoning: true, supportsImages: true, supportsTools: true, latest: true },
  { id: 'gpt-5.6-sol', name: 'GPT-5.6 Sol', provider: 'open_ai', context: 400000, output: 128000, supportsReasoning: true, supportsImages: true, supportsTools: true, latest: true },
  { id: 'gpt-5.6-terra', name: 'GPT-5.6 Terra', provider: 'open_ai', context: 400000, output: 128000, supportsReasoning: true, supportsImages: true, supportsTools: true },
  { id: 'gpt-5.6-luna', name: 'GPT-5.6 Luna', provider: 'open_ai', context: 400000, output: 128000, supportsReasoning: true, supportsImages: true, supportsTools: true },
  { id: 'gpt-5.5', name: 'GPT-5.5', provider: 'open_ai', context: 400000, output: 128000, supportsReasoning: true, supportsImages: true, supportsTools: true },
  { id: 'gpt-5.4', name: 'GPT-5.4', provider: 'open_ai', context: 400000, output: 128000, supportsReasoning: true, supportsImages: true, supportsTools: true },
  { id: 'gpt-5.3-codex', name: 'GPT-5.3-Codex', provider: 'open_ai', context: 400000, output: 128000, supportsReasoning: true, supportsImages: true, supportsTools: true },
  { id: 'gpt-5.2', name: 'GPT-5.2', provider: 'open_ai', context: 400000, output: 128000, supportsReasoning: false, supportsImages: true, supportsTools: true },
  { id: 'gpt-5-mini', name: 'GPT-5 mini', provider: 'open_ai', context: 400000, output: 128000, supportsReasoning: false, supportsImages: true, supportsTools: true },
  { id: 'gpt-5-nano', name: 'GPT-5 nano', provider: 'open_ai', context: 400000, output: 128000, supportsReasoning: false, supportsImages: true, supportsTools: true },
  { id: 'gemini-3.1-pro', name: 'Gemini 3.1 Pro', provider: 'google', context: 200000, output: 65535, supportsReasoning: true, supportsImages: true, supportsTools: true, latest: true },
  { id: 'gemini-3.5-flash', name: 'Gemini 3.5 Flash', provider: 'google', context: 1048576, output: 65535, supportsReasoning: true, supportsImages: true, supportsTools: true, latest: true },
  { id: 'gemini-3-flash', name: 'Gemini 3 Flash', provider: 'google', context: 1048576, output: 65535, supportsReasoning: true, supportsImages: true, supportsTools: true }
];

/** Чистый id модели Zed: «zed/gpt-5.5» или «zed-ai/gpt-5.5» → «gpt-5.5». */
export function normalizeZedModelId(raw: string): string {
  const s = String(raw ?? '').trim();
  const i = s.indexOf('/');
  return (i === -1 ? s : s.slice(i + 1)).toLowerCase();
}

/** Разбирает ответ GET cloud.zed.dev/models. */
export function normalizeZedCatalog(payload: unknown): { models: ZedModelInfo[]; defaultModel: string; recommended: string[] } {
  const p = (payload ?? {}) as any;
  const list: any[] = Array.isArray(p?.models) ? p.models : [];
  const models: ZedModelInfo[] = [];
  const seen = new Set<string>();
  for (const m of list) {
    if (!m || typeof m !== 'object') continue;
    const id = normalizeZedModelId(String(m.id ?? ''));
    if (!id || m.is_disabled || seen.has(id)) continue;
    seen.add(id);
    models.push({
      id,
      name: String(m.display_name ?? m.displayName ?? m.name ?? id),
      provider: String(m.provider ?? 'open_ai'),
      context: Number(m.max_token_count ?? m.max_token_count_in_max_mode ?? 0) || 0,
      output: Number(m.max_output_tokens ?? 0) || 0,
      supportsReasoning: Boolean(m.supports_thinking ?? m.supports_reasoning),
      supportsImages: Boolean(m.supports_images),
      supportsTools: Boolean(m.supports_tools),
      latest: Boolean(m.is_latest)
    });
  }
  const def = normalizeZedModelId(String(p?.default_model ?? '')) || models[0]?.id || ZED_MODELS_FALLBACK[0].id;
  const recommended = Array.isArray(p?.recommended_models) ? p.recommended_models.map((x: unknown) => String(x)) : [];
  return { models, defaultModel: def, recommended };
}

/** Подпись модели Zed (по запасному каталогу или из id). */
export function zedModelLabel(id: string): string {
  const key = normalizeZedModelId(id);
  const hit = ZED_MODELS_FALLBACK.find((m) => m.id === key);
  if (hit) return hit.name;
  return key
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function randomId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    const v = ch === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function textOfContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((b: any) => (typeof b === 'string' ? b : b?.text ?? b?.content ?? ''))
    .filter(Boolean)
    .join('');
}

function dataUriImage(url: string): { mediaType: string; data: string } | null {
  const m = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/.exec(String(url || ''));
  return m ? { mediaType: m[1], data: m[2] } : null;
}

export interface ZedChatBody {
  model?: string;
  messages?: any[];
  tools?: any[];
  max_tokens?: number;
  temperature?: number;
}

/**
 * Собирает конверт запроса к cloud.zed.dev/completions.
 * Модели open_ai ждут Responses API, anthropic/google — Anthropic Messages.
 */
export function buildZedEnvelope(body: ZedChatBody, modelInfo: { id: string; provider?: string; output?: number }): Record<string, unknown> {
  const provider = modelInfo.provider || 'open_ai';
  const modelId = normalizeZedModelId(body.model || modelInfo.id);
  const maxTokens = body.max_tokens || body.max_tokens || modelInfo.output || 64000;
  const temperature = body.temperature ?? 1.0;
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const tools = Array.isArray(body.tools) ? body.tools : [];
  const systemParts: string[] = [];
  let providerRequest: Record<string, unknown>;
  if (provider === 'open_ai') {
    const input: unknown[] = [];
    for (const m of messages) {
      if (!m) continue;
      if (m.role === 'system' || m.role === 'developer') {
        const t = textOfContent(m.content);
        if (t) systemParts.push(t);
        continue;
      }
      if (m.role === 'user') {
        const blocks = contentToResponses(m.content, 'user');
        if (blocks.length) input.push({ type: 'message', role: 'user', content: blocks });
        continue;
      }
      if (m.role === 'assistant') {
        const t = textOfContent(m.content);
        if (t) input.push({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: t }] });
        for (const tc of m.tool_calls || []) {
          input.push({
            type: 'function_call',
            call_id: tc.id || randomId(),
            name: tc.function?.name || tc.name || 'tool',
            arguments: tc.function?.arguments || tc.arguments || '{}'
          });
        }
        continue;
      }
      if (m.role === 'tool') {
        input.push({ type: 'function_call_output', call_id: m.tool_call_id || m.call_id || randomId(), output: textOfContent(m.content) || '' });
        continue;
      }
      const blocks = contentToResponses(m.content, 'user');
      if (blocks.length) input.push({ type: 'message', role: 'user', content: blocks });
    }
    const respTools = tools.length ? toolsToResponses(tools) : undefined;
    const system = systemParts.join('\n\n');
    providerRequest = {
      model: modelId,
      stream: true,
      input,
      ...(system ? { instructions: system } : {}),
      max_output_tokens: maxTokens,
      ...(respTools ? { tools: respTools } : {})
    };
  } else {
    const clean: unknown[] = [];
    for (const m of messages) {
      if (!m) continue;
      if (m.role === 'system' || m.role === 'developer') {
        const t = textOfContent(m.content);
        if (t) systemParts.push(t);
        continue;
      }
      if (m.role === 'user') {
        clean.push({ role: 'user', content: contentToAnthropic(m.content) });
      } else if (m.role === 'assistant') {
        const blocks = contentToAnthropic(m.content).slice();
        for (const tc of m.tool_calls || []) {
          blocks.push({
            type: 'tool_use',
            id: tc.id || randomId(),
            name: tc.function?.name || tc.name,
            input: safeParseJson(tc.function?.arguments || tc.arguments) || {}
          });
        }
        if (blocks.length) clean.push({ role: 'assistant', content: blocks });
      } else if (m.role === 'tool') {
        clean.push({
          role: 'user',
          content: [
            {
              type: 'tool_result',
              tool_use_id: m.tool_call_id || m.call_id,
              content: [{ type: 'text', text: textOfContent(m.content) || '' }],
              is_error: false
            }
          ]
        });
      }
    }
    const anthTools = tools.length ? tools.map(toolToAnthropic).filter(Boolean) : undefined;
    providerRequest = {
      model: modelId,
      max_tokens: maxTokens,
      messages: clean,
      ...(anthTools && anthTools.length ? { tools: anthTools } : {}),
      system: systemParts.join('\n\n')
    };
  }
  return {
    thread_id: randomId(),
    prompt_id: randomId(),
    intent: 'user_prompt',
    provider,
    model: modelId,
    provider_request: providerRequest,
    system: '',
    temperature
  };
}

function safeParseJson(value: unknown): any {
  if (!value) return null;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(String(value));
  } catch {
    return null;
  }
}

function contentToResponses(content: unknown, role: 'user' | 'assistant'): any[] {
  const out: any[] = [];
  if (typeof content === 'string') {
    if (content) out.push({ type: role === 'assistant' ? 'output_text' : 'input_text', text: content });
    return out;
  }
  if (!Array.isArray(content)) return out;
  for (const block of content as any[]) {
    if (!block) continue;
    if (typeof block === 'string') {
      out.push({ type: role === 'assistant' ? 'output_text' : 'input_text', text: block });
    } else if (block.type === 'text' || block.type === 'input_text' || block.type === 'output_text') {
      if (block.text) out.push({ type: role === 'assistant' ? 'output_text' : 'input_text', text: block.text });
    } else if (block.type === 'image_url' || block.type === 'input_image') {
      const url = block.image_url?.url || block.image_url || '';
      if (url) out.push({ type: 'input_image', image_url: url });
    } else if (block.type === 'image' && block.source?.data) {
      out.push({ type: 'input_image', image_url: 'data:' + (block.source.media_type || 'image/png') + ';base64,' + block.source.data });
    }
  }
  return out;
}

function contentToAnthropic(content: unknown): any[] {
  if (typeof content === 'string') return content ? [{ type: 'text', text: content }] : [];
  if (!Array.isArray(content)) return [];
  const out: any[] = [];
  for (const b of content as any[]) {
    if (!b) continue;
    if (typeof b === 'string') out.push({ type: 'text', text: b });
    else if (b.type === 'text') out.push({ type: 'text', text: b.text || '' });
    else if (b.type === 'image_url') {
      const img = dataUriImage(b.image_url?.url || '');
      if (img) out.push({ type: 'image', source: { type: 'base64', media_type: img.mediaType, data: img.data } });
    }
  }
  return out;
}

function toolToAnthropic(tool: any): any {
  if (!tool) return null;
  const fn = tool.function || tool;
  if (!fn.name) return null;
  return {
    name: fn.name,
    description: fn.description,
    input_schema: fn.parameters || fn.input_schema || { type: 'object', properties: {} }
  };
}

function toolsToResponses(tools: any[]): any[] | undefined {
  const out: any[] = [];
  for (const tool of tools) {
    if (!tool) continue;
    const fn = tool.function || tool;
    if (!fn.name) continue;
    out.push({
      type: 'function',
      name: fn.name,
      description: fn.description || '',
      parameters: fn.parameters || fn.input_schema || { type: 'object', properties: {} }
    });
  }
  return out.length ? out : undefined;
}

function openAiChunk(payload: unknown): string {
  return 'data: ' + JSON.stringify(payload) + '\n\n';
}

/**
 * Конвертер потока Zed (NDJSON: события Anthropic или OpenAI Responses)
 * в OpenAI chat.completions SSE — с текстом, размышлениями и tool_calls.
 */
export function createZedStreamConverter(model: string): {
  push(chunk: string): string;
  finish(): string;
  error(): Error | null;
} {
  const id = 'chatcmpl-' + randomId();
  const now = () => Math.floor(Date.now() / 1000);
  let roleSent = false;
  let finishReason = 'stop';
  let finished = false;
  let failure: Error | null = null;
  let buffer = '';
  interface ToolAcc {
    index: number;
    id: string;
    name: string;
    args: string;
    done: boolean;
  }
  const toolCalls = new Map<number, ToolAcc>();
  let out = '';
  const send = (obj: unknown) => {
    out += openAiChunk(obj);
  };
  const sendRole = (m?: string) => {
    if (roleSent) return;
    roleSent = true;
    send({
      id,
      object: 'chat.completion.chunk',
      created: now(),
      model: m || model,
      choices: [{ index: 0, delta: { role: 'assistant' }, finish_reason: null }]
    });
  };
  const flushTool = (index: number) => {
    const tc = toolCalls.get(index);
    if (!tc || tc.done) return;
    tc.done = true;
    send({
      id,
      object: 'chat.completion.chunk',
      created: now(),
      model,
      choices: [
        {
          index: 0,
          delta: {
            tool_calls: [
              { index: tc.index, id: tc.id, type: 'function', function: { name: tc.name, arguments: tc.args || '{}' } }
            ]
          }
        }
      ]
    });
  };
  const flushAll = () => {
    for (const k of [...toolCalls.keys()]) flushTool(k);
  };
  const finish = () => {
    if (finished) return;
    flushAll();
    finished = true;
    send({
      id,
      object: 'chat.completion.chunk',
      created: now(),
      model,
      choices: [{ index: 0, delta: {}, finish_reason: finishReason }]
    });
    out += 'data: [DONE]\n\n';
  };
  const handle = (json: any) => {
    if (!json || typeof json !== 'object') return;
    if (json.status === 'stream_ended') {
      finish();
      return;
    }
    const event = json.event;
    if (!event) return;
    if (event.type === 'message_start') {
      sendRole(event.message?.model);
    } else if (event.type === 'content_block_start' && event.content_block?.type === 'tool_use') {
      const index = event.index ?? 0;
      toolCalls.set(index, {
        index,
        id: event.content_block.id || randomId(),
        name: event.content_block.name || 'tool',
        args: '',
        done: false
      });
      const input = event.content_block.input;
      if (input && typeof input === 'object' && Object.keys(input).length > 0) {
        toolCalls.get(index)!.args += JSON.stringify(input);
      }
    } else if (event.type === 'content_block_delta' && event.delta?.partial_json) {
      const tc = toolCalls.get(event.index ?? 0);
      if (tc) tc.args += event.delta.partial_json;
    } else if (event.type === 'content_block_delta' && event.delta?.text) {
      sendRole();
      send({
        id,
        object: 'chat.completion.chunk',
        created: now(),
        model,
        choices: [{ index: 0, delta: { content: event.delta.text }, finish_reason: null }]
      });
    } else if (event.type === 'content_block_delta' && event.delta?.thinking) {
      sendRole();
      send({
        id,
        object: 'chat.completion.chunk',
        created: now(),
        model,
        choices: [{ index: 0, delta: { reasoning_content: event.delta.thinking }, finish_reason: null }]
      });
    } else if (event.type === 'content_block_stop') {
      flushTool(event.index ?? 0);
    } else if (event.type === 'message_delta') {
      if (event.delta?.stop_reason) finishReason = event.delta.stop_reason === 'tool_use' ? 'tool_calls' : 'stop';
    } else if (event.type === 'message_stop') {
      finish();
    } else if (event.type === 'response.created' || event.type === 'response.in_progress') {
      sendRole(event.response?.model);
    } else if (event.type === 'response.output_item.added' && event.item?.type === 'function_call') {
      const index = event.output_index ?? toolCalls.size;
      toolCalls.set(index, {
        index,
        id: event.item.call_id || event.item.id || randomId(),
        name: event.item.name || 'tool',
        args: event.item.arguments || '',
        done: false
      });
    } else if (event.type === 'response.function_call_arguments.delta') {
      const tc = toolCalls.get(event.output_index ?? 0);
      if (tc) tc.args += event.delta || '';
    } else if (event.type === 'response.function_call_arguments.done') {
      const tc = toolCalls.get(event.output_index ?? 0);
      if (tc && event.arguments) tc.args = event.arguments;
    } else if (event.type === 'response.output_text.delta' && event.delta) {
      sendRole();
      send({
        id,
        object: 'chat.completion.chunk',
        created: now(),
        model,
        choices: [{ index: 0, delta: { content: event.delta }, finish_reason: null }]
      });
    } else if (event.type === 'response.reasoning_summary_text.delta' && event.delta) {
      sendRole();
      send({
        id,
        object: 'chat.completion.chunk',
        created: now(),
        model,
        choices: [{ index: 0, delta: { reasoning_content: event.delta }, finish_reason: null }]
      });
    } else if (event.type === 'response.output_item.done' && event.item?.type === 'function_call') {
      const index = event.output_index ?? 0;
      const tc = toolCalls.get(index);
      if (tc) {
        if (event.item.arguments) tc.args = event.item.arguments;
        finishReason = 'tool_calls';
      }
      flushTool(index);
    } else if (event.type === 'response.completed') {
      const response = event.response || {};
      const hasTool = (response.output || []).some((item: any) => item?.type === 'function_call');
      if (hasTool) finishReason = 'tool_calls';
      finish();
    } else if (event.type === 'response.failed' || event.type === 'error') {
      const message = event.response?.error?.message || event.error?.message || event.message || 'Zed вернул ошибку в потоке';
      failure = new Error(String(message));
    }
  };
  return {
    push(chunk: string): string {
      out = '';
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        let json: any;
        try {
          json = JSON.parse(line);
        } catch {
          continue;
        }
        handle(json);
      }
      return out;
    },
    finish(): string {
      out = '';
      if (buffer.trim()) {
        try {
          handle(JSON.parse(buffer.trim()));
        } catch {
          /* обрывок строки */
        }
        buffer = '';
      }
      finish();
      return out;
    },
    error(): Error | null {
      return failure;
    }
  };
}

/* ======================= поток agy → OpenAI SSE ======================= */

/**
 * Конвертер NDJSON-потока «agy -p --output-format stream-json» в OpenAI SSE.
 * Текст из step_update/text_delta идёт дельтами; финальный result.response
 * добавляется, только если дельт не было вовсе (чтобы не дублировать ответ).
 */
export function createAgyStreamConverter(model: string): {
  push(chunk: string): string;
  finish(): string;
  error(): Error | null;
} {
  const id = 'chatcmpl-' + randomId();
  const now = () => Math.floor(Date.now() / 1000);
  let roleSent = false;
  let finished = false;
  let failure: Error | null = null;
  let streamed = '';
  let finalResponse = '';
  let buffer = '';
  let out = '';
  const send = (obj: unknown) => {
    out += openAiChunk(obj);
  };
  const sendRole = () => {
    if (roleSent) return;
    roleSent = true;
    send({
      id,
      object: 'chat.completion.chunk',
      created: now(),
      model,
      choices: [{ index: 0, delta: { role: 'assistant' }, finish_reason: null }]
    });
  };
  const sendText = (text: string, reasoning = false) => {
    sendRole();
    send({
      id,
      object: 'chat.completion.chunk',
      created: now(),
      model,
      choices: [{ index: 0, delta: reasoning ? { reasoning_content: text } : { content: text }, finish_reason: null }]
    });
    if (!reasoning) streamed += text;
  };
  const finish = () => {
    if (finished) return;
    if (finalResponse && !streamed) sendText(finalResponse);
    finished = true;
    sendRole();
    send({
      id,
      object: 'chat.completion.chunk',
      created: now(),
      model,
      choices: [{ index: 0, delta: {}, finish_reason: 'stop' }]
    });
    out += 'data: [DONE]\n\n';
  };
  const handle = (line: string) => {
    const ev = parseAgyStreamLine(line);
    if (!ev) return;
    if (ev.error) failure = new Error(ev.error);
    if (ev.text) sendText(ev.text);
    if (ev.thinking) sendText(ev.thinking, true);
    if (ev.response) finalResponse = ev.response;
  };
  return {
    push(chunk: string): string {
      out = '';
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) handle(line);
      return out;
    },
    finish(): string {
      out = '';
      if (buffer.trim()) {
        handle(buffer);
        buffer = '';
      }
      if (!failure) finish();
      return out;
    },
    error(): Error | null {
      return failure;
    }
  };
}

/** Подсказка под моделью в списке: откуда она и что бесплатно. */
export function bridgeModelNote(model?: string | null): string {
  const p = bridgeProvider(model);
  if (p === 'antigravity') return 'Antigravity (CLI agy) — бесплатная квота Google-аккаунта';
  if (p === 'zed') return 'Zed — модели аккаунта Zed по его квоте';
  return '';
}
