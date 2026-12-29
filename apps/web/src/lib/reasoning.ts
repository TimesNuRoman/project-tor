/**
 * Сила мышления модели агента: насколько глубоко она рассуждает.
 *
 * По умолчанию — минимальная: ответ по делу, без длинных внутренних монологов.
 * Уровень влияет и на запрос к модели (параметр thinking/reasoning_effort),
 * и на инструкцию в системном промпте.
 */
export type ReasoningLevel = 'minimal' | 'low' | 'medium' | 'high';

export interface ReasoningOption {
  id: ReasoningLevel;
  label: string;
  hint: string;
}

export const REASONING_OPTIONS: ReasoningOption[] = [
  {
    id: 'minimal',
    label: 'Минимальная',
    hint: 'Отвечай по делу, без развёрнутых рассуждений и внутренних монологов.'
  },
  {
    id: 'low',
    label: 'Низкая',
    hint: 'Подумай коротко перед ответом, без длинных рассуждений.'
  },
  {
    id: 'medium',
    label: 'Средняя',
    hint: 'Разберись в задаче и кратко обоснуй решения.'
  },
  {
    id: 'high',
    label: 'Высокая',
    hint: 'Продумай все варианты, проверь результат и объясни решение.'
  }
];

const DEFAULT_LEVEL: ReasoningLevel = 'minimal';

/** Приводит любое значение к уровню; неизвестное — минимальное. */
export function normalizeReasoning(raw: unknown): ReasoningLevel {
  const s = String(raw ?? '').trim().toLowerCase();
  return (['minimal', 'low', 'medium', 'high'] as ReasoningLevel[]).includes(s as ReasoningLevel)
    ? (s as ReasoningLevel)
    : DEFAULT_LEVEL;
}

export function defaultReasoning(): ReasoningLevel {
  return DEFAULT_LEVEL;
}

/** Инструкция для системного промпта под выбранный уровень. */
export function reasoningHint(level: ReasoningLevel): string {
  return REASONING_OPTIONS.find((o) => o.id === level)?.hint ?? REASONING_OPTIONS[0].hint;
}

/**
 * Бюджет рассуждений в токенах для Anthropic-совместимого запроса.
 * null — провайдер решает сам; 0 — рассуждения выключены.
 */
export function thinkingBudget(level: ReasoningLevel): number | null {
  if (level === 'minimal') return 0;
  if (level === 'low') return null;
  if (level === 'medium') return 2048;
  return 8192;
}

/** Параметр reasoning_effort для OpenAI-совместимых моделей (gpt-5 и подобные). */
export function reasoningEffort(level: ReasoningLevel): string | undefined {
  if (level === 'minimal') return 'minimal';
  if (level === 'low') return 'low';
  if (level === 'medium') return 'medium';
  return 'high';
}

/** Поддерживает ли модель параметр reasoning_effort. */
export function supportsEffort(model: string): boolean {
  return /gpt-5|gpt-4\.1|o3|o4|codex/i.test(String(model ?? ''));
}
