/**
 * Локальные движки (llama.cpp / Ollama / LM Studio): шаблоны слабых моделей
 * капризны. Собираем чат под них: ровно одно системное сообщение в начале,
 * понятные коды ошибок шаблона — чтобы клиент перешёл на текстовый протокол.
 */

/** Сообщение в OpenAI-формате (то, что уходит локальному движку). */
export interface LocalChatMessage {
  role: string;
  content?: string | null | unknown[];
  tool_calls?: unknown[];
  tool_call_id?: string;
  name?: string;
}

function contentToString(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((p) => {
        if (typeof p === 'string') return p;
        if (p && typeof p === 'object' && (p as { type?: string }).type === 'text') {
          return String((p as { text?: string }).text ?? '');
        }
        return '';
      })
      .join(' ')
      .trim();
  }
  return '';
}

/**
 * Ровно одно системное сообщение на позиции 0.
 *
 * Шаблоны Gemma/Qwen и др. бросают «System message must be at the beginning»,
 * если системных сообщений два или системное стоит не первым. Собираем их
 * тексты в одно сообщение и ставим в начало, порядок остальных сохраняем.
 */
export function normalizeLocalMessages<T extends { role: string; content?: unknown }>(messages: T[]): T[] {
  if (!Array.isArray(messages)) return [];
  const system: string[] = [];
  const rest: T[] = [];
  let hasSystem = false;
  for (const m of messages) {
    if (!m || typeof m !== 'object') continue;
    const role = String(m.role ?? '');
    if (role === 'system' || role === 'developer') {
      hasSystem = true;
      const text = contentToString(m.content).trim();
      if (text) system.push(text);
      continue;
    }
    rest.push(m);
  }
  if (!hasSystem) return rest;
  return [{ role: 'system', content: system.join('\n\n') } as unknown as T, ...rest];
}


/**
 * Контракт вызова инструментов в текстовом виде — для моделей, которые не умеют
 * нативные вызовы (json_schema / шаблон чата). Модель пишет блок:
 *
 * ```tool
 * {"tool":"имя","args":{...}}
 * ```
 *
 * Агент разбирает такие вызовы из текста ответа.
 */
export function textToolContract(tools: unknown): string {
  const list = Array.isArray(tools) ? tools : [];
  const lines: string[] = [];
  for (const raw of list) {
    const tool = raw as {
      name?: string;
      description?: string;
      parameters?: { properties?: Record<string, unknown> };
      input_schema?: { properties?: Record<string, unknown> };
      function?: { name?: string; description?: string; parameters?: { properties?: Record<string, unknown> } };
    };
    const fn = tool.function ?? tool;
    const name = String(fn.name ?? tool.name ?? '').trim();
    if (!name) continue;
    const params = (fn.parameters ?? tool.input_schema) as { properties?: Record<string, unknown> } | undefined;
    const args = Object.keys(params?.properties ?? {})
      .slice(0, 6)
      .join(',');
    const desc = String(fn.description ?? tool.description ?? '').replace(/\s+/g, ' ').slice(0, 180);
    lines.push('- ' + name + (args ? ' ' + args : '') + (desc ? ' — ' + desc : ''));
  }
  if (!lines.length) return '';
  return [
    'ТЫ РАБОТАЕШЬ С ДОСКОЙ ЧЕРЕЗ ИНСТРУМЕНТЫ.',
    'Формат вызова (один вызов = один блок):',
    '```tool',
    '{"tool":"имя","args":{...}}',
    '```',
    'Правила: один вызов — один блок; аргументы клади в args; дождись результата и решай дальше; не вызывай инструмент без нужды; если вызов не нужен — отвечай текстом.',
    'Инструменты (аргументы после имени):',
    ...lines
  ].join('\n');
}

/** Ошибка движка из-за шаблона/нативных инструментов — повод идти текстовым протоколом. */
export interface LocalEngineProblem {
  /** Человеческая причина. */
  message: string;
  /** Нужно переключиться на текстовый протокол (без tools). */
  needsText: boolean;
}

/**
 * Разбирает ответ движка с ошибкой. Возвращает причину, если это ограничение
 * шаблона слабой модели: нативные tools/json_schema или системное сообщение.
 */
export function explainLocalEngineError(raw: string): LocalEngineProblem | null {
  const t = String(raw ?? '');
  if (!t) return null;
  if (/system message must be at the beginning|system role.{0,40}(must|only).{0,20}first|only.{0,30}system.{0,30}first/i.test(t)) {
    return {
      message: 'Шаблон модели не принял системное сообщение (System message must be at the beginning).',
      needsText: true
    };
  }
  if (
    /automatic parser generation failed|unable to generate parser|json_schema|json schema|chat template|jinja|tools?\b.{0,30}(param|requires|not supported|unsupported)|tool_calls?.{0,30}(not supported|unsupported)|does not support tools/i.test(
      t
    )
  ) {
    return {
      message: 'Модель не поддерживает нативный вызов инструментов (json_schema / шаблон чата).',
      needsText: true
    };
  }
  return null;
}
