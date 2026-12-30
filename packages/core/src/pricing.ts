/**
 * Тарифы моделей и оценка стоимости запроса: чистая математика без браузера и сети.
 * Цены — ориентир в долларах США за 1 млн токенов (обновлять здесь при смене тарифов).
 */

export interface ModelPrice {
  /** $ за 1 млн входных токенов. */
  input: number;
  /** $ за 1 млн выходных токенов. */
  output: number;
  /** $ за 1 млн входных токенов, прочитанных из кэша провайдера. */
  cacheRead?: number;
  /** $ за 1 млн входных токенов, записанных в кэш провайдера. */
  cacheWrite?: number;
  /** Короткая пометка для интерфейса: «бесплатно», «локально», «подписка». */
  note?: string;
}

/** Стоимость в долларах за 1 млн токенов по известным моделям. */
const PRICES: { match: RegExp; price: ModelPrice }[] = [
  // MiniMax (Anthropic-совместимый API)
  { match: /^minimax-m4-highspeed$/i, price: { input: 0.8, output: 3.2, cacheRead: 0.08, cacheWrite: 1 } },
  { match: /^minimax-m4$/i, price: { input: 0.5, output: 2.2, cacheRead: 0.05, cacheWrite: 0.625 } },
  { match: /^minimax-m3\.1-flash$/i, price: { input: 0.15, output: 0.6, cacheRead: 0.015, cacheWrite: 0.1875 } },
  { match: /^minimax-m3$/i, price: { input: 0.3, output: 1.2, cacheRead: 0.03, cacheWrite: 0.375 } },
  { match: /^minimax-m2\.?\d*$/i, price: { input: 0.3, output: 1.2, cacheRead: 0.03, cacheWrite: 0.375 } },
  { match: /^minimax/i, price: { input: 0.3, output: 1.2 } },
  // DeepSeek
  { match: /^deepseek-flash$/i, price: { input: 0.14, output: 0.28, cacheRead: 0.014 } },
  { match: /^deepseek/i, price: { input: 0.27, output: 1.1, cacheRead: 0.027 } },
  // Anthropic Claude
  { match: /^claude-.*opus/i, price: { input: 15, output: 75, cacheRead: 1.5, cacheWrite: 18.75 } },
  { match: /^claude-.*sonnet/i, price: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 } },
  { match: /^claude-.*haiku/i, price: { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 } },
  { match: /^claude/i, price: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 } },
  // OpenAI
  { match: /^gpt-5-nano/i, price: { input: 0.05, output: 0.4, cacheRead: 0.005 } },
  { match: /^gpt-5-mini/i, price: { input: 0.25, output: 2, cacheRead: 0.025 } },
  { match: /^gpt-5/i, price: { input: 1.25, output: 10, cacheRead: 0.125 } },
  { match: /^gpt-4\.1-mini/i, price: { input: 0.4, output: 1.6, cacheRead: 0.1 } },
  { match: /^gpt-4\.1/i, price: { input: 2, output: 8, cacheRead: 0.5 } },
  { match: /^gpt-4o-mini/i, price: { input: 0.15, output: 0.6, cacheRead: 0.075 } },
  { match: /^gpt-4o/i, price: { input: 2.5, output: 10, cacheRead: 1.25 } },
  { match: /^o4-mini/i, price: { input: 1.1, output: 4.4, cacheRead: 0.275 } },
  { match: /^o3-mini/i, price: { input: 1.1, output: 4.4, cacheRead: 0.55 } },
  { match: /^o3/i, price: { input: 10, output: 40, cacheRead: 2.5 } },
  // Бесплатные и локальные модели: расходов на API нет.
  { match: /^pollinations\//i, price: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, note: 'бесплатно' } },
  { match: /^local\//i, price: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, note: 'локально' } }
];

/** Тариф модели по её имени; null — тариф неизвестен (или модель работает по подписке). */
export function modelPrice(model: string | null | undefined, provider?: string): ModelPrice | null {
  const name = String(model ?? '').trim();
  if (provider === 'bridge') return null;
  if (provider === 'local') return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, note: 'локально' };
  if (!name) return null;
  for (const row of PRICES) {
    if (row.match.test(name)) return row.price;
  }
  return null;
}

export interface UsageCostInput {
  promptTokens: number;
  completionTokens: number;
  /** Входные токены, прочитанные из кэша (входят в promptTokens). */
  cacheReadTokens?: number;
  /** Входные токены, записанные в кэш (входят в promptTokens). */
  cacheWriteTokens?: number;
}

/**
 * Стоимость запроса в долларах США. null — тариф модели неизвестен.
 * Вход делится на обычный, кэш-чтение и кэш-запись; если цены кэша не заданы,
 * берутся обычные для Anthropic доли: чтение 0,1×, запись 1,25× входа.
 */
export function usageCostUsd(
  model: string | null | undefined,
  usage: UsageCostInput,
  provider?: string
): number | null {
  const p = modelPrice(model, provider);
  if (!p) return null;
  const prompt = Math.max(0, Number(usage.promptTokens) || 0);
  const out = Math.max(0, Number(usage.completionTokens) || 0);
  const read = Math.min(prompt, Math.max(0, Number(usage.cacheReadTokens) || 0));
  const write = Math.min(Math.max(0, prompt - read), Math.max(0, Number(usage.cacheWriteTokens) || 0));
  const plain = Math.max(0, prompt - read - write);
  const readPrice = p.cacheRead ?? p.input * 0.1;
  const writePrice = p.cacheWrite ?? p.input * 1.25;
  const usd = (plain * p.input + read * readPrice + write * writePrice + out * p.output) / 1_000_000;
  return Math.round(usd * 1e6) / 1e6;
}

/** Короткая запись денег: «$0.0123», «$1.23», «$0.000042» → «$0.00004», «< $0.00001». */
export function formatCostUsd(v: number | null | undefined): string {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return '$0';
  if (n < 0.00001) return '<$0.00001';
  if (n < 0.001) return '$' + Number(n.toPrecision(2)).toString();
  if (n < 1) return '$' + n.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
  return '$' + n.toFixed(2);
}

/** Время ответа по-русски: 850 мс → «0,9 с», 12 400 мс → «12 с», 125 000 мс → «2 мин 5 с». */
export function formatElapsed(ms: number | null | undefined): string {
  const v = Number(ms);
  if (!Number.isFinite(v) || v < 0) return '';
  if (v < 1000) return Math.round(v) + ' мс';
  const s = Math.round(v / 1000);
  if (s < 60) return s + ' с';
  const m = Math.floor(s / 60);
  const rest = s % 60;
  return rest ? m + ' мин ' + rest + ' с' : m + ' мин';
}
