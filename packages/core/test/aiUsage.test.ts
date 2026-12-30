import { describe, expect, it } from 'vitest';
import {
  cacheHitPercent,
  estimateTokens,
  formatTokens,
  formatTokensFull,
  normalizeAiUsageRecord,
  pluralRu,
  summarizeAiUsage,
  usageDayKey,
  type AiUsageRecord
} from '../src/aiUsage';

const NOW = new Date(2026, 2, 15, 12, 0, 0).getTime(); // 15 марта 2026, полдень (локально)

function rec(patch: Partial<AiUsageRecord>): AiUsageRecord {
  return normalizeAiUsageRecord({ provider: 'minimax', model: 'MiniMax-M2', ...patch });
}

describe('aiUsage: оценка и форматирование', () => {
  it('estimateTokens: латиница ~4 символа, кириллица ~2, пустое — 0', () => {
    expect(estimateTokens('')).toBe(0);
    expect(estimateTokens(null)).toBe(0);
    expect(estimateTokens('abcd')).toBe(1);
    expect(estimateTokens('abcdefgh')).toBe(2);
    expect(estimateTokens('привет')).toBe(3);
    expect(estimateTokens('  a  ')).toBe(1);
  });

  it('formatTokens: коротко, тыс, млн', () => {
    expect(formatTokens(0)).toBe('0');
    expect(formatTokens(950)).toBe('950');
    expect(formatTokens(1000)).toBe('1 тыс');
    expect(formatTokens(12345)).toBe('12,3 тыс');
    expect(formatTokens(123456)).toBe('123 тыс');
    expect(formatTokens(1234567)).toBe('1,23 млн');
    expect(formatTokens(12345678)).toBe('12,3 млн');
    expect(formatTokens(-5)).toBe('0');
    expect(formatTokens(NaN)).toBe('0');
  });

  it('formatTokensFull: пробелы между разрядами', () => {
    expect(formatTokensFull(0)).toBe('0');
    expect(formatTokensFull(999)).toBe('999');
    expect(formatTokensFull(1234567)).toBe('1 234 567');
  });

  it('pluralRu: запрос / запроса / запросов', () => {
    expect(pluralRu(1, 'запрос', 'запроса', 'запросов')).toBe('запрос');
    expect(pluralRu(3, 'запрос', 'запроса', 'запросов')).toBe('запроса');
    expect(pluralRu(5, 'запрос', 'запроса', 'запросов')).toBe('запросов');
    expect(pluralRu(11, 'запрос', 'запроса', 'запросов')).toBe('запросов');
    expect(pluralRu(21, 'запрос', 'запроса', 'запросов')).toBe('запрос');
    expect(pluralRu(112, 'запрос', 'запроса', 'запросов')).toBe('запросов');
  });
});

describe('aiUsage: нормализация записи', () => {
  it('total = prompt + completion, отрицательные обнуляются', () => {
    const r = normalizeAiUsageRecord({ provider: 'minimax', model: 'm', promptTokens: 10, completionTokens: -5 });
    expect(r.promptTokens).toBe(10);
    expect(r.completionTokens).toBe(0);
    expect(r.totalTokens).toBe(10);
    expect(r.at).toBeGreaterThan(0);
  });

  it('известен только total — сумма сохраняется', () => {
    const r = normalizeAiUsageRecord({ provider: 'p', model: 'm', totalTokens: 500, at: 7 });
    expect(r.totalTokens).toBe(500);
    expect(r.completionTokens).toBe(500);
    expect(r.at).toBe(7);
  });

  it('флаги estimated и ok сохраняются', () => {
    const r = normalizeAiUsageRecord({ provider: 'p', model: 'm', totalTokens: 5, estimated: true, ok: false });
    expect(r.estimated).toBe(true);
    expect(r.ok).toBe(false);
  });
});

describe('aiUsage: сводка', () => {
  const records: AiUsageRecord[] = [
    // сегодня — 2 запроса Дизайнера
    rec({ at: NOW - 3600 * 1000, agent: 'Дизайнер', promptTokens: 100, completionTokens: 50 }),
    rec({ at: NOW - 600 * 1000, agent: 'Дизайнер', promptTokens: 200, completionTokens: 100, model: 'MiniMax-M3' }),
    // вчера — Копирайтер, оценка
    rec({ at: NOW - 86400000 - 1000, agent: 'Копирайтер', promptTokens: 30, completionTokens: 20, estimated: true, provider: 'pollinations', model: 'pollinations/openai-fast' }),
    // 10 дней назад — локальная модель, только за месяц
    rec({ at: NOW - 10 * 86400000, agent: 'Инженер', promptTokens: 500, completionTokens: 500, provider: 'local', model: 'local/qwen' }),
    // 60 дней назад — только в «всё»
    rec({ at: NOW - 60 * 86400000, promptTokens: 1000, completionTokens: 0, provider: 'bridge', model: 'bridge/x' })
  ];
  const s = summarizeAiUsage(records, NOW, 7);

  it('итоги по периодам', () => {
    expect(s.all.requests).toBe(5);
    expect(s.all.totalTokens).toBe(100 + 50 + 200 + 100 + 50 + 1000 + 1000);
    expect(s.today.requests).toBe(2);
    expect(s.today.totalTokens).toBe(450);
    expect(s.today.estimated).toBe(0);
    expect(s.week.requests).toBe(3);
    expect(s.week.totalTokens).toBe(500);
    expect(s.week.estimated).toBe(1);
    expect(s.month.requests).toBe(4);
    expect(s.month.totalTokens).toBe(1500);
  });

  it('разбивка по моделям, агентам и провайдерам', () => {
    expect(s.byModel[0]).toMatchObject({ label: 'local/qwen', totalTokens: 1000, requests: 1 });
    expect(s.byModel.find((b) => b.label === 'MiniMax-M3')).toMatchObject({ totalTokens: 300, requests: 1 });
    expect(s.byModel.find((b) => b.label === 'MiniMax-M2')?.totalTokens).toBe(150);
    expect(s.byModel).toHaveLength(5);
    expect(s.byAgent.find((b) => b.label === 'Без агента')?.totalTokens).toBe(1000);
    expect(s.byAgent.find((b) => b.label === 'Инженер')?.totalTokens).toBe(1000);
    expect(s.byAgent.find((b) => b.label === 'Дизайнер')?.totalTokens).toBe(450);
    expect(s.byProvider.map((b) => b.key).sort()).toEqual(['bridge', 'local', 'minimax', 'pollinations']);
  });

  it('дни: 7 столбцов, последний — сегодня, пустые дни нулевые', () => {
    expect(s.days).toHaveLength(7);
    expect(s.days[6].day).toBe(usageDayKey(NOW));
    expect(s.days[6].totalTokens).toBe(450);
    expect(s.days[5].totalTokens).toBe(50);
    expect(s.days[0].totalTokens).toBe(0);
    expect(s.days[0].requests).toBe(0);
    expect(s.lastAt).toBe(NOW - 600 * 1000);
  });

  it('пустой список — нулевая сводка', () => {
    const e = summarizeAiUsage([], NOW);
    expect(e.all.requests).toBe(0);
    expect(e.all.totalTokens).toBe(0);
    expect(e.byModel).toEqual([]);
    expect(e.byAgent).toEqual([]);
    expect(e.lastAt).toBeNull();
    expect(e.days).toHaveLength(7);
    expect(e.days.every((d) => d.totalTokens === 0)).toBe(true);
  });

  it('битые записи не роняют сводку', () => {
    const broken = [null as unknown as AiUsageRecord, { provider: 'x' } as unknown as AiUsageRecord];
    const b = summarizeAiUsage(broken, NOW);
    expect(b.all.requests).toBe(1);
    expect(b.all.totalTokens).toBe(0);
  });

  it('dayCount ограничен от 1 до 60', () => {
    expect(summarizeAiUsage(records, NOW, 0).days).toHaveLength(1);
    expect(summarizeAiUsage(records, NOW, 1000).days).toHaveLength(60);
  });
});

describe('aiUsage: кэш-хит-рейт', () => {
  it('запись хранит токены кэша, а кэш не превышает весь вход', () => {
    const r = normalizeAiUsageRecord({
      provider: 'anthropic',
      model: 'm',
      promptTokens: 1000,
      completionTokens: 100,
      cacheReadTokens: 600,
      cacheWriteTokens: 200
    });
    expect(r.cacheReadTokens).toBe(600);
    expect(r.cacheWriteTokens).toBe(200);
    expect(r.totalTokens).toBe(1100);
    const clamped = normalizeAiUsageRecord({
      provider: 'p',
      model: 'm',
      promptTokens: 100,
      completionTokens: 10,
      cacheReadTokens: 500
    });
    expect(clamped.cacheReadTokens).toBe(100);
    const noCache = normalizeAiUsageRecord({ provider: 'p', model: 'm', promptTokens: 10, completionTokens: 1 });
    expect(noCache.cacheReadTokens).toBeUndefined();
  });

  it('сводка считает долю кэша по всем бакетам, моделям и дням', () => {
    const list = [
      rec({ at: NOW - 1000, provider: 'anthropic', promptTokens: 1000, completionTokens: 100, cacheReadTokens: 700 }),
      rec({ at: NOW - 2000, provider: 'anthropic', promptTokens: 1000, completionTokens: 100, cacheReadTokens: 300 }),
      rec({ at: NOW - 3 * 86400000, provider: 'minimax', promptTokens: 500, completionTokens: 50, cacheReadTokens: 0 })
    ];
    const s = summarizeAiUsage(list, NOW, 7);
    expect(s.all.promptTokens).toBe(2500);
    expect(s.all.cacheReadTokens).toBe(1000);
    expect(s.all.cacheHitRate).toBeCloseTo(0.4, 5);
    expect(s.today.cacheReadTokens).toBe(1000);
    expect(s.today.cacheHitRate).toBeCloseTo(0.5, 5);
    expect(cacheHitPercent(s.today)).toBe(50);
    const anth = s.byModel.find((b) => b.key === 'anthropic::MiniMax-M2');
    expect(anth?.cacheHitRate).toBeCloseTo(0.5, 5);
    expect(s.days[s.days.length - 1].cacheReadTokens).toBe(1000);
    expect(s.days[s.days.length - 1].cacheHitRate).toBeCloseTo(0.5, 5);
    expect(s.days[s.days.length - 4].cacheHitRate).toBe(0);
  });

  it('без кэша доля 0, cacheHitPercent не делит на ноль и ограничен 100%', () => {
    const s = summarizeAiUsage([rec({ at: NOW, promptTokens: 500, completionTokens: 50 })], NOW, 7);
    expect(s.all.cacheReadTokens).toBe(0);
    expect(s.all.cacheHitRate).toBe(0);
    expect(cacheHitPercent(s.all)).toBe(0);
    expect(cacheHitPercent({ cacheReadTokens: 5, promptTokens: 0 })).toBe(0);
    expect(cacheHitPercent({ cacheReadTokens: 150, promptTokens: 100 })).toBe(100);
  });
});

describe('aiUsage: агрегированные записи архива', () => {
  it('запись с requests считается как несколько запросов', () => {
    const agg = normalizeAiUsageRecord({
      provider: 'anthropic',
      model: 'DeepSeek-Flash',
      agent: 'Дизайнер',
      at: NOW - 3600 * 1000,
      promptTokens: 5000,
      completionTokens: 1000,
      cacheReadTokens: 4000,
      estimated: true,
      requests: 25
    });
    expect(agg.requests).toBe(25);
    const s = summarizeAiUsage([agg, rec({ at: NOW, promptTokens: 10, completionTokens: 5 })], NOW, 7);
    expect(s.all.requests).toBe(26);
    expect(s.all.totalTokens).toBe(6015);
    expect(s.all.estimated).toBe(25);
    expect(s.byModel.find((m) => m.label === 'DeepSeek-Flash')?.requests).toBe(25);
    expect(s.byAgent.find((a) => a.label === 'Дизайнер')?.requests).toBe(25);
    expect(s.today.requests).toBe(26);
  });

  it('обычная запись не получает лишнего поля requests', () => {
    const r = rec({ at: NOW, promptTokens: 10, completionTokens: 5 });
    expect(r.requests).toBeUndefined();
  });
});
