import { describe, expect, it } from 'vitest';
import {
  USAGE_KEEP_DAYS,
  clearUsageStore,
  emptyUsageStore,
  normalizeUsageStore,
  recordUsage,
  sumUsage
} from '../src/usageStats';

const NOW = new Date(2026, 2, 15, 12, 0, 0).getTime(); // 15 марта 2026, полдень (локально)

describe('usageStats: запись и разбор', () => {
  it('пустое хранилище и запись одного события', () => {
    const s0 = emptyUsageStore();
    expect(s0.totals).toEqual({ tools: 0, features: 0 });
    const s1 = recordUsage(s0, 'tool', 'code', NOW);
    expect(s1.totals.tools).toBe(1);
    expect(s1.tools.code).toBe(1);
    expect(s1.totals.features).toBe(0);
    expect(s1.days['2026-03-15'].tools.code).toBe(1);
    expect(s1.firstAt).toBe(NOW);
    expect(s1.lastAt).toBe(NOW);
    // исходное хранилище не меняется
    expect(s0.totals.tools).toBe(0);
  });

  it('инструменты и возможности считаются отдельно', () => {
    let s = emptyUsageStore();
    s = recordUsage(s, 'tool', 'code', NOW);
    s = recordUsage(s, 'tool', 'code', NOW);
    s = recordUsage(s, 'feature', 'screen:editor', NOW);
    expect(s.totals).toEqual({ tools: 2, features: 1 });
    expect(s.tools.code).toBe(2);
    expect(s.features['screen:editor']).toBe(1);
    expect(s.days['2026-03-15'].features['screen:editor']).toBe(1);
  });

  it('пустой и слишком длинный ключ обрабатываются', () => {
    const s0 = emptyUsageStore();
    expect(recordUsage(s0, 'tool', '   ', NOW)).toBe(s0);
    const long = recordUsage(s0, 'tool', 'x'.repeat(200), NOW);
    expect(Object.keys(long.tools)[0].length).toBe(80);
  });

  it('normalizeUsageStore: мусор отбрасывается, числа неотрицательные', () => {
    const s = normalizeUsageStore({
      tools: { code: 3, bad: -2, empty: 0 },
      features: 'нет',
      days: { '2026-03-15': { tools: { code: 3 }, features: {} }, 'плохой': { tools: { code: 9 } } },
      totals: { tools: -5, features: '7' }
    });
    expect(s.tools).toEqual({ code: 3 });
    expect(s.features).toEqual({});
    expect(Object.keys(s.days)).toEqual(['2026-03-15']);
    expect(s.totals.tools).toBe(3);
    expect(s.totals.features).toBe(0);
    expect(normalizeUsageStore(null).totals.tools).toBe(0);
    expect(normalizeUsageStore('abc').days).toEqual({});
  });

  it('старые дни обрезаются до USAGE_KEEP_DAYS, итоги остаются', () => {
    let s = emptyUsageStore();
    const base = new Date(2025, 0, 1, 12, 0, 0).getTime();
    for (let i = 0; i < USAGE_KEEP_DAYS + 5; i++) {
      s = recordUsage(s, 'tool', 'code', base + i * 86400000);
    }
    expect(Object.keys(s.days).length).toBe(USAGE_KEEP_DAYS);
    expect(s.totals.tools).toBe(USAGE_KEEP_DAYS + 5);
    expect(s.tools.code).toBe(USAGE_KEEP_DAYS + 5);
  });

  it('clearUsageStore возвращает пустое', () => {
    const s = clearUsageStore();
    expect(s.totals).toEqual({ tools: 0, features: 0 });
    expect(s.days).toEqual({});
  });
});

describe('usageStats: сводка', () => {
  function seed() {
    let s = emptyUsageStore();
    const day = (d: number) => new Date(2026, 2, d, 10, 0, 0).getTime();
    s = recordUsage(s, 'tool', 'code', day(15));
    s = recordUsage(s, 'tool', 'code', day(15));
    s = recordUsage(s, 'tool', 'kit', day(15));
    s = recordUsage(s, 'feature', 'screen:editor', day(15));
    s = recordUsage(s, 'tool', 'code', day(13));
    s = recordUsage(s, 'feature', 'kit:open', day(13));
    s = recordUsage(s, 'tool', 'html', day(1));
    return s;
  }

  it('всего / сегодня / неделя / активные дни', () => {
    const sum = sumUsage(seed(), NOW);
    expect(sum.all.toolCalls).toBe(5);
    expect(sum.all.featureUses).toBe(2);
    expect(sum.all.firstAt).toBe(new Date(2026, 2, 1, 10, 0, 0).getTime());
    expect(sum.all.lastAt).toBe(new Date(2026, 2, 15, 10, 0, 0).getTime());
    expect(sum.today).toEqual({ toolCalls: 3, featureUses: 1 });
    // неделя: 9, 10, …, 15 марта
    expect(sum.week).toEqual({ toolCalls: 4, featureUses: 2 });
    expect(sum.activeDays).toBe(3);
  });

  it('разбивка отсортирована по частоте', () => {
    const sum = sumUsage(seed(), NOW);
    expect(sum.tools[0]).toEqual({ key: 'code', count: 3 });
    expect(sum.tools.map((t) => t.key)).toEqual(['code', 'html', 'kit']);
    expect(sum.features.map((f) => f.key)).toEqual(['kit:open', 'screen:editor']);
    expect(sum.features[0].count).toBe(1);
  });

  it('дни: 7 столбиков от старого к новому, последний — сегодня', () => {
    const sum = sumUsage(seed(), NOW);
    expect(sum.days.length).toBe(7);
    expect(sum.days[6].day).toBe('2026-03-15');
    expect(sum.days[0].day).toBe('2026-03-09');
    expect(sum.days[6]).toEqual({ day: '2026-03-15', toolCalls: 3, featureUses: 1 });
    expect(sum.days[4]).toEqual({ day: '2026-03-13', toolCalls: 1, featureUses: 1 });
    expect(sum.days[0]).toEqual({ day: '2026-03-09', toolCalls: 0, featureUses: 0 });
  });

  it('пустое хранилище даёт нули', () => {
    const sum = sumUsage(emptyUsageStore(), NOW);
    expect(sum.all).toEqual({ toolCalls: 0, featureUses: 0, firstAt: null, lastAt: null });
    expect(sum.today).toEqual({ toolCalls: 0, featureUses: 0 });
    expect(sum.week).toEqual({ toolCalls: 0, featureUses: 0 });
    expect(sum.tools).toEqual([]);
    expect(sum.features).toEqual([]);
    expect(sum.activeDays).toBe(0);
    expect(sum.days.length).toBe(7);
  });
});
