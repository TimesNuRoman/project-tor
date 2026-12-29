import { describe, expect, it } from 'vitest';
import { runTool } from '../src/tools';
import {
  BUILTIN_APPROACHES,
  CATEGORIES,
  filterApproaches,
  libraryFacets,
  libraryIndex
} from '../src/knowledge';
import { filterMemory, upsertMemory } from '../src/memory';
import type { Document } from '../src/types';

function doc(): Document {
  return {
    version: 1,
    size: { w: 1200, h: 800 },
    background: '#FFFFFF',
    nodes: []
  };
}

describe('инструмент knowledge', () => {
  it('действие уходит в приложение, а не в ядро', () => {
    const res = runTool(doc(), { tool: 'knowledge', args: { action: 'list' } });
    expect(res.knowledgeAction).toBe('list');
    expect(res.summary).toContain('Хранилище');
  });

  it('неизвестное действие отклоняется с подсказкой', () => {
    const res = runTool(doc(), { tool: 'knowledge', args: { action: 'ерунда' } });
    expect(res.knowledgeAction).toBe('ерунда');
    expect(res.summary).toContain('list');
  });

  it('все шесть действий поддерживаются', () => {
    for (const action of ['list', 'get', 'extend', 'create', 'remember', 'recall']) {
      const res = runTool(doc(), { tool: 'knowledge', args: { action } });
      expect(res.knowledgeAction).toBe(action);
    }
  });
});

describe('иерархия подходит для навигации агента', () => {
  it('у каждой категории есть подсказка — по ней видно, куда идти', () => {
    for (const c of CATEGORIES) {
      expect(c.hint.length).toBeGreaterThan(15);
      expect(c.title.length).toBeGreaterThan(3);
    }
  });

  it('подсказки категорий не повторяются', () => {
    const hints = CATEGORIES.map((c) => c.hint);
    expect(new Set(hints).size).toBe(hints.length);
  });

  it('подход находится по фильтрам и по слову', () => {
    const byHint = filterApproaches(BUILTIN_APPROACHES, { query: 'нажим' });
    expect(byHint.length).toBeGreaterThan(0);

    const byTool = filterApproaches(BUILTIN_APPROACHES, { tool: 'create_layer' });
    expect(byTool.length).toBeGreaterThan(0);

    const byGroup = filterApproaches(BUILTIN_APPROACHES, { group: 'кисть' });
    expect(byGroup.length).toBeGreaterThan(0);
  });

  it('каждая категория наполнена хотя бы одним подходом', () => {
    const index = libraryIndex(BUILTIN_APPROACHES);
    for (const c of index) {
      expect(c.count).toBeGreaterThan(0);
    }
  });

  it('фасеты покрывают все фильтры панели', () => {
    const f = libraryFacets(BUILTIN_APPROACHES);
    expect(f.categories.map((c) => c.id)).toEqual(CATEGORIES.map((c) => c.id));
    expect(f.groups.length).toBeGreaterThan(4);
    expect(f.tools.length).toBeGreaterThan(8);
    expect(f.formats.length).toBeGreaterThan(3);
  });
});

describe('хранилище переиспользуемо', () => {
  it('знание привязывается к подходу и потом находится по нему', () => {
    const res = upsertMemory([], {
      title: 'Модуль 8 px',
      body: 'Отступы кратны 8',
      kind: 'formula',
      tags: ['сетка'],
      approachIds: ['comp-scale'],
      weight: 0.8
    });
    const found = filterMemory(res.entries, { approachId: 'comp-scale' });
    expect(found.length).toBe(1);
    expect(found[0].body).toContain('8');
  });

  it('типы знаний различимы в поиске', () => {
    const a = upsertMemory([], { title: 'Палитра', body: 'Грунт тёплый', kind: 'palette' });
    const b = upsertMemory(a.entries, { title: 'Урок', body: 'Плоский градиент', kind: 'lesson' });
    expect(filterMemory(b.entries, { kind: 'lesson' }).length).toBe(1);
    expect(filterMemory(b.entries, { kind: 'palette' }).length).toBe(1);
  });
});
