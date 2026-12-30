import { describe, expect, it } from 'vitest';
import {
  formatCostUsd,
  formatElapsed,
  modelPrice,
  normalizeAiUsageRecord,
  summarizeAiUsage,
  usageCostUsd
} from '../src/index';

describe('тарифы моделей', () => {
  it('знает цены известных моделей', () => {
    expect(modelPrice('MiniMax-M3.1-Flash')).toMatchObject({ input: 0.15, output: 0.6 });
    expect(modelPrice('DeepSeek-Flash')).toMatchObject({ input: 0.14, output: 0.28 });
    expect(modelPrice('claude-sonnet-4-5')?.input).toBe(3);
    expect(modelPrice('gpt-4o-mini')?.output).toBe(0.6);
    expect(modelPrice('gpt-5')?.input).toBe(1.25);
  });

  it('локальные и бесплатные модели стоят ноль, подписка — тариф неизвестен', () => {
    expect(modelPrice('local/qwen')).toEqual({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, note: 'локально' });
    expect(modelPrice('pollinations/openai-fast')?.note).toBe('бесплатно');
    expect(modelPrice('local/qwen', 'local')?.note).toBe('локально');
    expect(modelPrice('MiniMax-M4', 'bridge')).toBeNull();
    expect(modelPrice('неизвестная-модель')).toBeNull();
  });

  it('считает стоимость с обычным входом, выходом и кэшем', () => {
    // 1 млн входа + 1 млн выхода у MiniMax-M4 = 0.5 + 2.2
    expect(usageCostUsd('MiniMax-M4', { promptTokens: 1_000_000, completionTokens: 1_000_000 })).toBeCloseTo(2.7, 6);
    // кэш-чтение дешевле входа (по умолчанию 0,1×), запись — 1,25×
    const usd = usageCostUsd('MiniMax-M4', {
      promptTokens: 1_000_000,
      completionTokens: 0,
      cacheReadTokens: 800_000,
      cacheWriteTokens: 100_000
    });
    // 100k обычных * 0.5 + 800k кэша * 0.05 + 100k записи * 0.625 = 0.05 + 0.04 + 0.0625
    expect(usd).toBeCloseTo(0.1525, 6);
  });

  it('неизвестная модель и ноль токенов дают null или ноль', () => {
    expect(usageCostUsd('неизвестная-модель', { promptTokens: 1000, completionTokens: 500 })).toBeNull();
    expect(usageCostUsd('MiniMax-M4', { promptTokens: 0, completionTokens: 0 })).toBe(0);
    expect(usageCostUsd('pollinations/openai-fast', { promptTokens: 5000, completionTokens: 5000 })).toBe(0);
  });

  it('кэш не может превысить вход', () => {
    const usd = usageCostUsd('DeepSeek-Flash', {
      promptTokens: 1000,
      completionTokens: 0,
      cacheReadTokens: 5000,
      cacheWriteTokens: 5000
    });
    // вся тысяча — кэш-чтение по 0.014 за млн
    expect(usd).toBeCloseTo((1000 * 0.014) / 1_000_000, 9);
  });
});

describe('запись денег и времени', () => {
  it('форматирует стоимость', () => {
    expect(formatCostUsd(0)).toBe('$0');
    expect(formatCostUsd(null)).toBe('$0');
    expect(formatCostUsd(0.000001)).toBe('<$0.00001');
    expect(formatCostUsd(0.00042)).toBe('$0.00042');
    expect(formatCostUsd(0.01234)).toBe('$0.0123');
    expect(formatCostUsd(1.234)).toBe('$1.23');
    expect(formatCostUsd(12.5)).toBe('$12.50');
  });

  it('форматирует время ответа', () => {
    expect(formatElapsed(0)).toBe('0 мс');
    expect(formatElapsed(840)).toBe('840 мс');
    expect(formatElapsed(999)).toBe('999 мс');
    expect(formatElapsed(1000)).toBe('1 с');
    expect(formatElapsed(12_400)).toBe('12 с');
    expect(formatElapsed(65_000)).toBe('1 мин 5 с');
    expect(formatElapsed(120_000)).toBe('2 мин');
  });
});

describe('сводка учитывает стоимость и время', () => {
  it('копит costUsd и durationMs по бакетам', () => {
    const now = Date.now();
    const recs = [
      normalizeAiUsageRecord({ provider: 'minimax', model: 'MiniMax-M4', promptTokens: 1000, completionTokens: 500, costUsd: 0.0016, durationMs: 1200, at: now }),
      normalizeAiUsageRecord({ provider: 'local', model: 'local/qwen', promptTokens: 2000, completionTokens: 300, at: now })
    ];
    const s = summarizeAiUsage(recs, now);
    expect(s.all.costUsd).toBeCloseTo(0.0016, 6);
    expect(s.all.durationMs).toBe(1200);
    expect(s.today.costUsd).toBeCloseTo(0.0016, 6);
    const mini = s.byModel.find((m) => m.label === 'MiniMax-M4');
    expect(mini?.costUsd).toBeCloseTo(0.0016, 6);
    expect(mini?.durationMs).toBe(1200);
  });

  it('нормализует отрицательные и мусорные значения', () => {
    const r = normalizeAiUsageRecord({ provider: 'minimax', model: 'MiniMax-M4', promptTokens: 100, completionTokens: 10, costUsd: -5, durationMs: -7 });
    expect(r.costUsd).toBeUndefined();
    expect(r.durationMs).toBeUndefined();
  });
});
