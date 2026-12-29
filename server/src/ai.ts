const BASE_URL = process.env.MINIMAX_BASE_URL ?? 'https://api.minimax.io/v1';
const API_KEY = process.env.MINIMAX_API_KEY ?? '';
export const DEFAULT_CHAT_MODEL = process.env.MINIMAX_CHAT_MODEL ?? 'MiniMax-M3.1-Flash';

/** Pollinations — бесплатные модели без ключа (OpenAI-совместимый эндпоинт). */
const POLLINATIONS_BASE = process.env.POLLINATIONS_BASE ?? 'https://text.pollinations.ai';
const POLLINATIONS_IMAGE_BASE = process.env.POLLINATIONS_IMAGE_BASE ?? 'https://image.pollinations.ai';
export const POLLINATIONS_MODELS = (process.env.POLLINATIONS_MODELS ?? 'gpt-oss,gpt-oss-20b,openai-fast')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

export function defaultChatModel(): string {
  if (API_KEY) return process.env.MINIMAX_CHAT_MODEL ?? DEFAULT_CHAT_MODEL;
  return 'pollinations/' + (POLLINATIONS_MODELS[0] ?? 'openai-fast');
}

export function isPollinations(model: string | undefined): boolean {
  return Boolean(model && model.startsWith('pollinations/'));
}
export function rawModel(model: string | undefined): string {
  return (model ?? '').replace(/^pollinations\//, '');
}

export function aiConfigured(): boolean {
  return Boolean(API_KEY);
}

export interface Persona {
  name: string;
  role: string;
}

export const PERSONAS: Persona[] = [
  {
    name: 'Дизайнер',
    role:
      'композиция и сетка 8pt, визуальная иерархия, типографическая шкала, отступы, радиусы, выравнивание. Ты отвечаешь за каркас: фреймы, блоки, расположение элементов.'
  },
  {
    name: 'Копирайтер',
    role:
      'тексты и микрокопи: заголовки, подзаголовки, кнопки, описания. Короткие формулировки, без канцелярита, в тоне продукта.'
  },
  {
    name: 'Инженер',
    role:
      'реализуемость: размеры блоков, переиспользуемые компоненты, адаптивность, предсказуемые отступы. Не рисуй то, что нельзя собрать.'
  },
  {
    name: 'Критик',
    role:
      'проверка результата: контраст (не ниже 4.5:1 для текста), согласованность отступов, переполнение текста, дубли, слишком мелкий текст. Правь найденное операциями.'
  },
  {
    name: 'Арт-директор',
    role:
      'общая концепция и стиль: палитра, характер, акценты, настроение. Задавай тон остальным и держи его во всех блоках.'
  }
];

/** Список доступных моделей: сперва спрашиваем у MiniMax, иначе берём из .env. */
export async function listModels(): Promise<string[]> {
  const configured = (process.env.MINIMAX_MODELS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const current = process.env.MINIMAX_CHAT_MODEL ?? DEFAULT_CHAT_MODEL;
  const free = POLLINATIONS_MODELS.map((m) => 'pollinations/' + m);
  if (API_KEY) {
    try {
      const res = await fetch(BASE_URL + '/models', {
        headers: { authorization: 'Bearer ' + API_KEY }
      });
      if (res.ok) {
        const json = (await res.json()) as { data?: { id: string }[] };
        const ids = (json.data ?? []).map((m) => m.id).filter(Boolean);
        if (ids.length) {
          return Array.from(new Set([current, ...ids, ...configured, ...free]));
        }
      }
    } catch {
      /* сеть недоступна — отдаём статичный список */
    }
  }
  return Array.from(new Set([current, ...configured, ...free]));
}

/** Ищет ошибку MiniMax внутри SSE-чанка (base_resp.status_code). */
export function extractError(chunk: string): { code: number; msg: string } | null {
  for (const line of chunk.split('\\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) continue;
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === '[DONE]') continue;
    try {
      const json = JSON.parse(payload);
      const br = json?.base_resp;
      if (br && br.status_code && br.status_code !== 0) {
        return { code: br.status_code, msg: br.status_msg || 'Ошибка MiniMax' };
      }
    } catch {
      /* не JSON — пропускаем */
    }
  }
  return null;
}

/** Понятные тексты для частых кодов MiniMax. */
export function describeMiniMaxError(code: number, msg: string): string {
  if (code === 1008) return 'Недостаточно баланса MiniMax — пополните счёт в кабинете MiniMax';
  if (code === 1002) return 'Модель недоступна для этого ключа — выберите другую в списке моделей';
  if (code === 2013) return 'Неверный API-ключ MiniMax';
  if (code === 2069) return 'Модель больше не доступна — выберите другую в списке моделей';
  return msg;
}

/** Достаёт список операций из текста ответа модели. */
export function extractOps(text: string): unknown[] {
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

export function describePollinationsError(status: number, raw: string): string {
  if (raw.includes('Invalid model or alias')) {
    return 'Бесплатный тариф Pollinations сейчас нестабилен (ошибка у них на стороне). Попробуй MiniMax или позже';
  }
  if (status === 402) return 'Бесплатная модель Pollinations: 1 ответ в 45 секунд — подожди немного';
  if (status === 503) return 'Модель Pollinations сейчас перегружена — попробуй позже';
  if (status === 404) return 'Модель Pollinations не найдена — выбери другую';
  return 'Pollinations error ' + status + ': ' + raw.slice(0, 200);
}

/** Запрос к Pollinations: перебираем бесплатные модели, пока одна не ответит. */
export async function pollinationsChat(opts: ChatOptions): Promise<Response> {
  const candidates = Array.from(
    new Set([rawModel(opts.model), ...POLLINATIONS_MODELS].filter(Boolean))
  );
  let firstError: Error | null = null;
  let limitError: Error | null = null;

  for (const name of candidates) {
    try {
      const res = await fetch(POLLINATIONS_BASE + '/openai', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: name,
          messages: opts.messages,
          temperature: opts.temperature ?? 0.3,
          max_tokens: opts.maxTokens ?? 4096,
          stream: true
        })
      });
      if (res.ok && res.body) return res;
      const text = await res.text().catch(() => '');
      const err = new Error(describePollinationsError(res.status, text));
      if (!firstError) firstError = err;
      if (res.status === 402) limitError = err;
    } catch (err) {
      if (!firstError) firstError = err as Error;
    }
  }
  if (limitError) throw limitError;
  if (firstError) throw firstError;

  // Фолбэк: простой GET-эндпоинт (иногда /openai ломается на бесплатном тарифе)
  const raw = candidates[0] ?? 'gpt-oss';
  const prompt = opts.messages.map((m) => m.content).join('\n\n');
  const system = opts.messages.find((m) => m.role === 'system')?.content ?? '';
  const url =
    POLLINATIONS_BASE +
    '/' +
    raw +
    '?model=' +
    encodeURIComponent(raw) +
    '&prompt=' +
    encodeURIComponent(prompt) +
    (system ? '&system=' + encodeURIComponent(system) : '') +
    '&stream=false';
  const res2 = await fetch(url);
  if (!res2.ok) {
    const body = await res2.text().catch(() => '');
    throw new Error(describePollinationsError(res2.status, body));
  }
  const text = await res2.text();
  const sse =
    'data: ' + JSON.stringify({ choices: [{ delta: { content: text } }] }) + '\n\ndata: [DONE]\n\n';
  return new Response(sse, { headers: { 'content-type': 'text/event-stream' } });
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatOptions {
  messages: ChatMessage[];
  model?: string;
  temperature?: number;
  maxTokens?: number;
}

/** Upstream chat request. Returns the raw Response so the caller can stream it. */
export async function chatRequest(opts: ChatOptions): Promise<Response> {
  const model = opts.model ?? defaultChatModel();

  // Pollinations: бесплатные модели, OpenAI-совместимый формат, без ключа
  if (isPollinations(model)) {
    return pollinationsChat(opts);
  }

  if (!API_KEY) throw new Error('MINIMAX_API_KEY is not configured on the server');
  const res = await fetch(BASE_URL + '/text/chatcompletion_v2', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: 'Bearer ' + API_KEY
    },
    body: JSON.stringify({
      model: rawModel(model),
      messages: opts.messages,
      temperature: opts.temperature ?? 0.3,
      max_tokens: opts.maxTokens ?? 4096,
      stream: true
    })
  });
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => '');
    throw new Error('MiniMax chat failed: ' + res.status + ' ' + text.slice(0, 400));
  }
  return res;
}

/**
 * Normalizes different upstream SSE shapes into plain text deltas.
 * MiniMax chatcompletion_v2 emits {choices:[{delta:{content}}]};
 * Anthropic-compatible endpoints emit {delta:{text}}.
 */
/**
 * Разбирает SSE-чанк MiniMax.
 * replace = true — это финальный полный текст (choices[].message),
 * а не очередной кусок (choices[].delta).
 */
export function extractDelta(chunk: string): { text: string; replace: boolean; reasoning: string } {
  let text = '';
  let replace = false;
  let reasoning = '';
  for (const line of chunk.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) continue;
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === '[DONE]') continue;
    try {
      const json = JSON.parse(payload);
      const choice = json?.choices?.[0];
      if (typeof choice?.delta?.content === 'string' && choice.delta.content) {
        text += choice.delta.content;
      } else if (typeof choice?.message?.content === 'string' && choice.message.content) {
        text = choice.message.content;
        replace = true;
      } else if (typeof json?.delta?.text === 'string') {
        text += json.delta.text;
      }
      const think =
        json?.choices?.[0]?.delta?.reasoning_content ??
        json?.choices?.[0]?.message?.reasoning_content;
      if (typeof think === 'string' && think) reasoning += think;
    } catch {
      // ignore non-JSON keep-alive lines
    }
  }
  return { text, replace, reasoning };
}

export async function imageRequest(
  prompt: string,
  aspectRatio = '1:1',
  _model?: string
): Promise<string> {
  // Только бесплатный Flux через Pollinations: без ключей и оплаты.
  const size =
    aspectRatio === '16:9'
      ? { w: 1280, h: 720 }
      : aspectRatio === '9:16'
        ? { w: 720, h: 1280 }
        : aspectRatio === '4:3'
          ? { w: 1024, h: 768 }
          : aspectRatio === '3:4'
            ? { w: 768, h: 1024 }
            : { w: 1024, h: 1024 };
  const seed = Math.floor(Math.random() * 1_000_000_000);
  return (
    POLLINATIONS_IMAGE_BASE +
    '/prompt/' +
    encodeURIComponent(prompt) +
    '?width=' + size.w +
    '&height=' + size.h +
    '&model=flux&seed=' + seed +
    '&nologo=true'
  );
}

/** Скачивает картинку и превращает в data URL. null — если не вышло. */
export async function downloadAsDataUrl(
  url: string,
  maxBytes = 12 * 1024 * 1024
): Promise<string | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const type = res.headers.get('content-type') ?? '';
    if (!type.startsWith('image/')) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) return null;
    return 'data:' + type + ';base64,' + buf.toString('base64');
  } catch {
    return null;
  }
}
