import { describe, expect, it } from 'vitest';
import {
  entriesFromApproaches,
  entriesFromMemory,
  entriesFromPhotoFilters,
  entriesFromPhotoStyles,
  entriesFromPlugins,
  entriesFromSkills,
  formatSearchResult,
  defaultIcon,
  normalizeWord,
  queryWords,
  runTool,
  searchEntries,
  searchKindFilter,
  wordMatch,
  type Approach,
  type Document,
  type MemoryEntry,
  type Plugin,
  type SearchEntry
} from '../src/index';
import { BUILTIN_PLUGINS } from '../src/plugins-data';
import { SKILLS } from '../src/skills';
import { STYLE_PRESETS } from '../src/photoFx';
import { FILTER_PRESETS } from '../src/photoFilters';

function empty(): Document {
  return { version: 1, size: { w: 1440, h: 900 }, background: '#FFFFFF', nodes: [] };
}

function plugin(over: Partial<Plugin> = {}): Plugin {
  return {
    id: 'plug_demo',
    name: 'Демо-плагин',
    description: 'Делает демо-макет',
    when: 'Когда нужен демо-макет',
    icon: defaultIcon('star'),
    ops: [],
    finish: '',
    tags: ['демо'],
    author: 'agent',
    version: 1,
    changelog: [],
    createdAt: 1,
    updatedAt: 1,
    ...over
  };
}

function approach(over: Partial<Approach> = {}): Approach {
  return {
    id: 'grid',
    category: 'layout' as Approach['category'],
    group: 'сетка',
    title: 'Модульная сетка',
    hint: 'Когда нужна строгая структура',
    summary: 'Колонки и отступы',
    steps: [{ text: 'Посчитай колонки', tool: 'apply_ops' }],
    tools: ['add_frame'],
    tags: ['структура'],
    formats: ['landing'],
    variants: [],
    author: 'builtin',
    updatedAt: 1,
    ...over
  };
}

function mem(over: Partial<MemoryEntry> = {}): MemoryEntry {
  return {
    id: 'm1',
    kind: 'fact' as MemoryEntry['kind'],
    title: 'Шрифт проекта',
    body: 'Заголовки Manrope, тексты Golos Text',
    tags: ['шрифт'],
    approachIds: ['grid'],
    author: 'agent',
    source: 'задача',
    createdAt: 1,
    updatedAt: 1,
    weight: 0.5,
    ...over
  };
}

describe('поиск по словам: нормализация и совпадение', () => {
  it('normalizeWord приводит к нижнему регистру и меняет ё на е', () => {
    expect(normalizeWord('ЁЛКА')).toBe('елка');
    expect(normalizeWord('Пёс')).toBe('пес');
  });

  it('queryWords режет по знакам и отбрасывает пустые части', () => {
    expect(queryWords('  Удалить фон!  ')).toEqual(['удалить', 'фон']);
    expect(queryWords('фото-стиль, 12 колонок')).toEqual(['фото', 'стиль', '12', 'колонок']);
    expect(queryWords('')).toEqual([]);
    expect(queryWords('!!!')).toEqual([]);
  });

  it('wordMatch: равные — 2, общая основа — 1, непохожие — 0', () => {
    expect(wordMatch('удалить', 'удалить')).toBe(2);
    expect(wordMatch('Удалить', 'удаление')).toBe(1);
    expect(wordMatch('фон', 'фоны')).toBe(1);
    expect(wordMatch('фон', 'телефон')).toBe(0);
    expect(wordMatch('фо', 'фон')).toBe(0);
    expect(wordMatch('', 'фон')).toBe(0);
    expect(wordMatch('фон', '')).toBe(0);
    expect(wordMatch('неон', 'неоновая')).toBe(1);
  });
});

describe('поиск по словам: searchKindFilter', () => {
  it('пусто, all и все — без фильтра', () => {
    expect(searchKindFilter()).toBeNull();
    expect(searchKindFilter('all')).toBeNull();
    expect(searchKindFilter('все')).toBeNull();
    expect(searchKindFilter('всё')).toBeNull();
  });

  it('алиасы разделов', () => {
    expect(searchKindFilter('plugins')).toEqual(['plugin', 'preset']);
    expect(searchKindFilter('PLUGIN')).toEqual(['plugin', 'preset']);
    expect(searchKindFilter('knowledge')).toEqual(['approach', 'memory']);
    expect(searchKindFilter('styles')).toEqual(['photo']);
    expect(searchKindFilter('lib')).toEqual(['library']);
    expect(searchKindFilter('nope')).toBeNull();
  });
});

const sample: SearchEntry[] = [
  { kind: 'plugin', id: 'plug_cover', title: 'Обложка для кружки', hint: 'Печать на кружке', tags: ['кружка', 'печать'], use: 'plugin use id=plug_cover' },
  { kind: 'plugin', id: 'plug_mockup', title: 'Мокап ноутбука', hint: 'Экран ноутбука под макет', tags: ['ноутбук', 'мокап'], use: 'plugin use id=plug_mockup' },
  { kind: 'preset', id: 'plug_mockup/dark', title: 'Тёмный корпус', hint: 'Графит', tags: ['мокап', 'ноутбук'], text: 'bg 1 1 1 1', use: 'plugin use id=plug_mockup preset=dark' },
  { kind: 'skill', id: 'poster', title: 'Постер', hint: 'Яркий постер', tags: ['афиша'], use: 'use_skill skill=poster' },
  { kind: 'library', id: 'colors/ink', title: 'Чернила', hint: 'Тёмно-синий', tags: ['цвет'], use: 'Библиотека → Цвета → «Чернила»' },
  { kind: 'photo', id: 'bw', title: 'Чёрно-белое', hint: 'Классика', tags: ['фото', 'ч/б'], use: 'photo action=style styleId=bw' }
];

describe('поиск по словам: searchEntries', () => {
  it('пустой запрос — пустая выдача и состав базы', () => {
    const r = searchEntries('   ', sample);
    expect(r.hits).toEqual([]);
    expect(r.total).toBe(0);
    expect(r.partial).toBe(false);
    expect(r.counts.plugin).toBe(2);
    expect(r.counts.preset).toBe(1);
  });

  it('ищет по нескольким словам и требует все слова', () => {
    const r = searchEntries('мокап ноутбук', sample);
    expect(r.partial).toBe(false);
    expect(r.hits.map((h) => h.id)).toContain('plug_mockup');
    expect(r.hits.map((h) => h.id)).not.toContain('plug_cover');
    expect(r.hits[0].matched).toEqual(['мокап', 'ноутбук']);
  });

  it('сравнение по основе: удаление находит «удалить»', () => {
    const entries: SearchEntry[] = [
      { kind: 'skill', id: 'a', title: 'Удалить фон' },
      { kind: 'skill', id: 'b', title: 'Рамка' }
    ];
    const r = searchEntries('удаление', entries);
    expect(r.hits.map((h) => h.id)).toEqual(['a']);
  });

  it('если все слова не нашлись — частичное совпадение с пометкой', () => {
    const r = searchEntries('мокап бесконечность', sample);
    expect(r.partial).toBe(true);
    expect(r.hits.length).toBeGreaterThan(0);
    expect(r.hits.map((h) => h.id)).not.toContain('plug_cover');
  });

  it('фильтр kind сужает пул (plugins = плагины и пресеты)', () => {
    const r = searchEntries('мокап', sample, { kind: 'plugins' });
    expect(r.hits.map((h) => h.id).sort()).toEqual(['plug_mockup', 'plug_mockup/dark']);
    const onlyPreset = searchEntries('мокап', sample, { kind: 'presets' });
    expect(onlyPreset.hits.map((h) => h.id)).toEqual(['plug_mockup/dark']);
    const photo = searchEntries('мокап', sample, { kind: 'photo' });
    expect(photo.hits).toEqual([]);
    expect(photo.partial).toBe(false);
  });

  it('неизвестный kind не ломает поиск — ищем по всем', () => {
    const r = searchEntries('мокап', sample, { kind: 'nope' });
    expect(r.hits.length).toBeGreaterThan(0);
  });

  it('limit ограничивает выдачу, total — сколько всего совпало', () => {
    const r = searchEntries('мокап', sample, { limit: 1 });
    expect(r.hits.length).toBe(1);
    expect(r.total).toBeGreaterThan(1);
    const many: SearchEntry[] = Array.from({ length: 80 }, (_, i) => ({ kind: 'library', id: 'x' + i, title: 'Слово ' + i }));
    expect(searchEntries('слово', many, { limit: 999 }).hits.length).toBe(60);
    expect(searchEntries('слово', many, { limit: -5 }).hits.length).toBe(20);
    expect(searchEntries('слово', many, { limit: Number.NaN }).hits.length).toBe(20);
  });

  it('точное слово весит больше общей основы, заголовок — больше подсказки', () => {
    const entries: SearchEntry[] = [
      { kind: 'library', id: 'a', title: 'Прочее', hint: 'Про фон', tags: [], text: 'фон фон фон' },
      { kind: 'library', id: 'b', title: 'Фон', hint: 'Прочее', tags: [] }
    ];
    const r = searchEntries('фон', entries);
    expect(r.hits[0].id).toBe('b');
  });

  it('не мутирует входные записи и переживает мусор', () => {
    const before = JSON.stringify(sample);
    searchEntries('мокап', sample);
    expect(JSON.stringify(sample)).toBe(before);
    expect(() => searchEntries(undefined as unknown as string, sample)).not.toThrow();
    expect(() => searchEntries('мокап', [] as SearchEntry[])).not.toThrow();
  });
});

describe('поиск по словам: formatSearchResult', () => {
  it('пустой запрос — подсказка и состав базы', () => {
    const text = formatSearchResult(searchEntries('', sample));
    expect(text).toContain('Напиши слова для поиска');
    expect(text).toContain('плагин 2');
  });

  it('выводит id, название, подсказку и как применить', () => {
    const res = searchEntries('мокап ноутбук', sample, { limit: 1 });
    const text = formatSearchResult(res);
    expect(text).toContain('Найдено по «мокап ноутбук»: 1 из');
    expect(text).toContain('• [плагин] plug_mockup «Мокап ноутбука»');
    expect(text).toContain('→ plugin use id=plug_mockup');
    expect(text).toContain('ещё');
    expect(text).toContain('Как применить');
  });

  it('частичное совпадение помечается', () => {
    const text = formatSearchResult(searchEntries('мокап бесконечность', sample));
    expect(text).toContain('частичное совпадение');
  });

  it('ничего не нашлось — честное сообщение и фильтр раздела', () => {
    const res = searchEntries('мокап', sample, { kind: 'photo' });
    const text = formatSearchResult(res, { kind: 'photo' });
    expect(text).toContain('ничего не нашлось в разделе photo');
    expect(text).not.toContain('не распознан');
  });

  it('неизвестный kind — поиск по всем и примечание', () => {
    const text = formatSearchResult(searchEntries('мокап', sample, { kind: 'nope' }), { kind: 'nope' });
    expect(text).toContain('Фильтр kind=nope не распознан');
    expect(text).toContain('plug_mockup');
  });

  it('длинная подсказка сжимается до 170 знаков', () => {
    const entries: SearchEntry[] = [
      { kind: 'library', id: 'x', title: 'Длинный', hint: 'очень '.repeat(80) }
    ];
    const text = formatSearchResult(searchEntries('длинный', entries));
    const line = text.split('\n').find((l) => l.startsWith('•'))!;
    expect(line.length).toBeLessThan(260);
  });
});

describe('поиск по словам: записи из источников', () => {
  it('скиллы: все на месте и с готовым use_skill', () => {
    const e = entriesFromSkills();
    expect(e.length).toBe(SKILLS.length);
    expect(e.every((x) => x.kind === 'skill' && x.use === 'use_skill skill=' + x.id)).toBe(true);
    expect(e.some((x) => /сетк|постер|обложк|презентац/i.test(x.title))).toBe(true);
  });

  it('плагины: сам плагин и его пресеты с готовым вызовом', () => {
    const p = plugin({
      params: [{ id: 'bg', label: 'Фон', kind: 'color', default: '#FFFFFF' } as never],
      presets: [{ id: 'night', label: 'Ночной', hint: 'Тёмная тема', values: { bg: '#0B0B0B' } }]
    });
    const e = entriesFromPlugins([p]);
    expect(e.length).toBe(2);
    const self = e.find((x) => x.kind === 'plugin')!;
    expect(self.id).toBe('plug_demo');
    expect(self.use).toBe('plugin use id=plug_demo preset=<id>');
    expect(self.text).toContain('Фон');
    const pr = e.find((x) => x.kind === 'preset')!;
    expect(pr.id).toBe('plug_demo/night');
    expect(pr.title).toBe('Ночной');
    expect(pr.hint).toContain('Тёмная тема');
    expect(pr.use).toBe('plugin use id=plug_demo preset=night');
    expect(entriesFromPlugins([plugin()])[0].use).toBe('plugin use id=plug_demo');
  });

  it('встроенные плагины: поиск находит умное удаление фона', () => {
    const e = entriesFromPlugins(BUILTIN_PLUGINS);
    const r = searchEntries('удалить фон', e, { limit: 10 });
    expect(r.hits.some((h) => h.id === 'plug_smart_bg' || h.id.startsWith('plug_smart_bg/'))).toBe(true);
  });

  it('подходы: название, шаги, теги и knowledge get', () => {
    const e = entriesFromApproaches([approach()]);
    expect(e[0].kind).toBe('approach');
    expect(e[0].use).toBe('knowledge get id=grid');
    expect(e[0].tags).toContain('сетка');
    expect(e[0].text).toContain('Посчитай колонки');
    expect(searchEntries('посчитай колонки', e).hits.length).toBe(1);
  });

  it('память: тело и теги ищутся, use — recall по названию', () => {
    const e = entriesFromMemory([mem()]);
    expect(e[0].kind).toBe('memory');
    expect(e[0].use).toBe('knowledge action=recall query="Шрифт проекта"');
    expect(searchEntries('golos', e).hits.length).toBe(1);
  });

  it('фото-стили и фильтры: id и готовый вызов photo', () => {
    const styles = entriesFromPhotoStyles();
    const filters = entriesFromPhotoFilters();
    expect(styles.length).toBe(STYLE_PRESETS.length);
    expect(filters.length).toBe(FILTER_PRESETS.length);
    expect(styles.every((x) => x.kind === 'photo' && x.use === 'photo action=style styleId=' + x.id)).toBe(true);
    expect(filters.every((x) => x.kind === 'photo' && x.use === 'photo action=filter preset=' + x.id)).toBe(true);
    const bw = STYLE_PRESETS.find((s) => s.params.bw);
    if (bw) {
      const entry = styles.find((x) => x.id === bw.id)!;
      expect(entry.tags).toContain('ч/б');
      expect(searchEntries('черно-белое', styles).hits.map((h) => h.id)).toContain(bw.id);
    }
  });
});

describe('поиск по словам: инструмент агента search', () => {
  it('возвращает searchQuery, searchKind и searchLimit, документ не меняется', () => {
    const d = empty();
    const r = runTool(d, { tool: 'search', args: { query: ' удалить фон ', kind: 'PLUGINS', limit: '7' } });
    expect(r.searchQuery).toBe('удалить фон');
    expect(r.searchKind).toBe('plugins');
    expect(r.searchLimit).toBe(7);
    expect(r.summary).toContain('удалить фон');
    expect(r.summary).toContain('plugins');
    expect(r.doc).toBe(d);
  });

  it('kind=all скрывается, limit зажимается в 1..60', () => {
    const d = empty();
    const a = runTool(d, { tool: 'search', args: { query: 'фон', kind: 'all', limit: 999 } });
    expect(a.searchKind).toBeUndefined();
    expect(a.searchLimit).toBe(60);
    const b = runTool(d, { tool: 'search', args: { query: 'фон', limit: 'abc' } });
    expect(b.searchLimit).toBe(20);
    const c = runTool(d, { tool: 'search', args: { query: 'фон', limit: -3 } });
    expect(c.searchLimit).toBe(1);
  });

  it('без запроса — подсказка и никакого searchQuery', () => {
    const r = runTool(empty(), { tool: 'search', args: {} });
    expect(r.searchQuery).toBeUndefined();
    expect(r.summary).toContain('query');
  });

  it('инструмент описан в схеме и контракте', () => {
    expect(runTool(empty(), { tool: 'search', args: { query: 'm' } }).summary).toContain('Ищу');
    const r = runTool(empty(), { tool: 'list_skills', args: {} });
    expect(r.summary.length).toBeGreaterThan(0);
  });
});
