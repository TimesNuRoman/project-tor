import { describe, expect, it } from 'vitest';
import { BUILTIN_PLUGINS } from '../src/plugins-data';
import { pluginDefaults, pluginFull, resolvePluginOps, type Plugin, type PluginValues } from '../src/plugins';
import { applyLayoutStep, placeBlock, LAYOUT_GAP, LAYOUT_KINDS } from '../src/plugin-layouts';
import { textBlockHeight, textLineWidth, wrapLines } from '../src/layout-text';
import type { GenerateStep } from '../src/generator';
import type { Document, SceneNode } from '../src/types';

type FrameNode = SceneNode & { children: SceneNode[] };

function doc(nodes: SceneNode[] = []): Document {
  return { version: 1, size: { w: 1200, h: 800 }, background: '#FFFFFF', nodes };
}

function step(kind: string, fields: Record<string, unknown> = {}): GenerateStep {
  return { op: 'generate', kind, ...fields } as unknown as GenerateStep;
}

function run(kind: string, fields: Record<string, unknown> = {}, base = doc()) {
  return applyLayoutStep(base, step(kind, fields));
}

function frameOf(d: Document): FrameNode {
  return d.nodes[d.nodes.length - 1] as FrameNode;
}

function child(d: Document, name: string): SceneNode | undefined {
  return frameOf(d).children.find((n) => n.name === name);
}

function childNames(d: Document): string[] {
  return frameOf(d).children.map((n) => n.name);
}

function rect(id: string, x: number, y: number, w: number, h: number, visible = true): SceneNode {
  return {
    id,
    type: 'rect',
    name: 'Блок',
    x,
    y,
    w,
    h,
    rotation: 0,
    opacity: 1,
    visible,
    locked: false,
    fill: '#cccccc',
    stroke: null,
    strokeWidth: 1,
    radius: 0
  } as unknown as SceneNode;
}

function stripIds(node: SceneNode): unknown {
  const o: Record<string, unknown> = { ...(node as unknown as Record<string, unknown>) };
  delete o.id;
  if (Array.isArray(o.children)) o.children = (o.children as SceneNode[]).map(stripIds);
  return o;
}

function sig(d: Document): string {
  return JSON.stringify(d.nodes.map(stripIds));
}

const CONTENT_IDS = ['plug_hero_dark', 'plug_cards_row', 'plug_painting_ground', 'plug_post_quote'];
const CONTENT_KIND: Record<string, string> = {
  plug_hero_dark: 'hero',
  plug_cards_row: 'cards',
  plug_painting_ground: 'ground',
  plug_post_quote: 'post'
};

function contentPlugins(): Plugin[] {
  return CONTENT_IDS.map((id) => {
    const p = BUILTIN_PLUGINS.find((x) => x.id === id);
    if (!p) throw new Error('нет встроенного плагина ' + id);
    return p;
  });
}

function plugin(id: string): Plugin {
  return contentPlugins().find((p) => p.id === id) as Plugin;
}

function runPlugin(p: Plugin, values?: PluginValues) {
  const ops = resolvePluginOps(p, values);
  const g = ops.find((o) => o.op === 'generate') as unknown as GenerateStep;
  return applyLayoutStep(doc(), g);
}

// ---------- метрики текста ----------

describe('layout-text', () => {
  it('ширина слова зависит от кегля и веса', () => {
    expect(textLineWidth('Слово', 20, 400)).toBe(50);
    expect(textLineWidth('Слово', 20, 700)).toBeCloseTo(56, 6);
    expect(textLineWidth('a b', 10, 400)).toBeCloseTo(12.8, 6);
    expect(textLineWidth('', 20, 400)).toBe(0);
  });

  it('переносит русский текст по словам', () => {
    expect(wrapLines('Привет мир это тест', 100, 20, 400)).toEqual(['Привет мир', 'это тест']);
  });

  it('ломает слово шире строки по символам', () => {
    expect(wrapLines('abcdefghij', 30, 10, 400)).toEqual(['abcdef', 'ghij']);
  });

  it('пустой текст — пустой список', () => {
    expect(wrapLines('', 300, 20, 400)).toEqual([]);
    expect(wrapLines('   ', 300, 20, 400)).toEqual([]);
  });

  it('абзацы по \\n переносятся отдельно', () => {
    expect(wrapLines('Первая строка\nВторая строка', 1000, 20, 400)).toEqual(['Первая строка', 'Вторая строка']);
  });

  it('width <= 0 — одно слово на строку', () => {
    expect(wrapLines('раз два три', 0, 20, 400)).toEqual(['раз', 'два', 'три']);
    expect(wrapLines('раз два три', -50, 20, 400)).toEqual(['раз', 'два', 'три']);
  });

  it('высота блока считается по строкам', () => {
    expect(textBlockHeight('', 100, 20, 400, 1.25)).toBe(0);
    expect(textBlockHeight('Слово', 100, 20, 400, 1.25)).toBe(25);
    expect(textBlockHeight('Привет мир это тест', 100, 20, 400, 1.25)).toBe(50);
  });
});

// ---------- данные плагинов ----------

describe('контентные плагины: данные', () => {
  it('четыре плагина с настройками, пресетами и одним generate-шагом', () => {
    const list = contentPlugins();
    expect(list).toHaveLength(4);
    for (const p of list) {
      expect(p.params?.length).toBeGreaterThanOrEqual(3);
      expect(p.params?.length).toBeLessThanOrEqual(8);
      expect(p.presets?.length).toBeGreaterThanOrEqual(3);
      expect(p.presets?.length).toBeLessThanOrEqual(5);
      expect(typeof p.sheetHint).toBe('string');
      expect(p.version).toBe(2);
      expect(p.ops).toHaveLength(1);
      expect(p.ops[0].op).toBe('generate');
      expect(p.ops[0].kind).toBe(CONTENT_KIND[p.id]);
      for (const pr of p.params ?? []) {
        expect(pr.id).toMatch(/^[a-z0-9_]+$/);
      }
      const frame = frameOf(runPlugin(p).doc);
      expect(frame.children.length).toBeGreaterThan(0);
      expect(frame.children.some((n) => n.type === 'ellipse' || n.type === 'group')).toBe(
        p.id === 'plug_painting_ground'
      );
    }
  });

  it('дефолты select есть в options, а значения пресетов — известные и допустимые', () => {
    for (const p of contentPlugins()) {
      const byId = new Map((p.params ?? []).map((pr) => [pr.id, pr]));
      for (const pr of p.params ?? []) {
        if (pr.type === 'select') {
          expect(pr.options?.length).toBeGreaterThan(0);
          expect(pr.options?.some((o) => o.value === String(pr.default))).toBe(true);
        }
        if (pr.type === 'range') {
          const d = Number(pr.default);
          expect(d).toBeGreaterThanOrEqual(pr.min ?? d);
          expect(d).toBeLessThanOrEqual(pr.max ?? d);
        }
      }
      for (const preset of p.presets ?? []) {
        for (const [k, v] of Object.entries(preset.values)) {
          const param = byId.get(k);
          expect(param, presetsHint(p, preset.id, k)).toBeTruthy();
          if (!param) continue;
          if (param.type === 'select') {
            expect(param.options?.some((o) => o.value === String(v)), preset.id + '.' + k).toBe(true);
          }
          if (param.type === 'range') {
            expect(typeof v).toBe('number');
            expect(v as number).toBeGreaterThanOrEqual(param.min ?? (v as number));
            expect(v as number).toBeLessThanOrEqual(param.max ?? (v as number));
          }
          if (param.type === 'toggle') expect(typeof v).toBe('boolean');
        }
      }
    }
  });

  it('resolvePluginOps подставляет дефолты и сохраняет типы значений', () => {
    for (const p of contentPlugins()) {
      const ops = resolvePluginOps(p);
      expect(ops).toHaveLength(1);
      const g = ops[0] as Record<string, unknown>;
      for (const pr of p.params ?? []) {
        expect(g[pr.id], p.id + '.' + pr.id).toEqual(pr.default);
      }
    }
    const cards = plugin('plug_cards_row');
    const co = resolvePluginOps(cards, { count: '4', elevated: true, theme: 'dark' })[0] as Record<string, unknown>;
    expect(typeof co.count).toBe('number');
    expect(co.count).toBe(4);
    expect(co.elevated).toBe(true);
    expect(co.theme).toBe('dark');
    const hero = plugin('plug_hero_dark');
    const ho = resolvePluginOps(hero, { title: 'Привет', align: 'center' })[0] as Record<string, unknown>;
    expect(ho.title).toBe('Привет');
    expect(ho.align).toBe('center');
    expect(ho.height).toBe('900');
  });

  it('pluginFull показывает настройки и пресеты', () => {
    for (const p of contentPlugins()) {
      const full = pluginFull(p);
      expect(full).toContain('Настройки (plugin use key=значение)');
      expect(full).toContain('Пресеты:');
      for (const pr of p.params ?? []) expect(full).toContain(pr.id);
    }
  });

  it('каждый параметр влияет на результат', () => {
    const alt: Record<string, Record<string, string | number | boolean>> = {
      plug_hero_dark: {
        title: 'Другой заголовок',
        subtitle: 'Другой подзаголовок',
        cta: 'Купить',
        align: 'center',
        accent: '#FF6B4A',
        bg: '#123456',
        height: '1080'
      },
      plug_cards_row: {
        heading: 'Услуги',
        titles: 'Альфа; Бета; Гамма',
        body: 'Другой текст карточки',
        count: 4,
        theme: 'dark',
        accent: '#FF6B4A',
        elevated: true
      },
      plug_painting_ground: {
        light_dir: 'br',
        light_color: '#FFFFFF',
        shadow_color: '#000000',
        contrast: 20,
        blur: 30,
        size: '1080x1080',
        texture: 'canvas'
      },
      plug_post_quote: {
        quote: 'Другая цитата',
        author: 'Пушкин',
        size: 60,
        align: 'center',
        theme: 'dark',
        accent: '#112233',
        mark: true
      }
    };
    for (const p of contentPlugins()) {
      for (const pr of p.params ?? []) {
        const base = pluginDefaults(p);
        const baseValues: PluginValues = pr.id === 'accent' && p.id === 'plug_post_quote' ? { ...base, mark: true } : base;
        const changed: PluginValues = { ...baseValues, [pr.id]: alt[p.id][pr.id] };
        const a = runPlugin(p, baseValues).doc;
        const b = runPlugin(p, changed).doc;
        expect(sig(a), p.id + '.' + pr.id).not.toBe(sig(b));
      }
    }
  });
});

function presetsHint(p: Plugin, presetId: string, key: string): string {
  return 'пресет ' + p.id + '.' + presetId + ' ссылается на неизвестный параметр ' + key;
}

// ---------- общий контракт applyLayoutStep ----------

describe('applyLayoutStep: контракт', () => {
  it('LAYOUT_KINDS содержит четыре вида', () => {
    expect([...LAYOUT_KINDS]).toEqual(['hero', 'cards', 'post', 'ground']);
  });

  it('неизвестный kind: документ без изменений, log непустой', () => {
    const d = doc([rect('r1', 0, 0, 100, 100)]);
    const res = applyLayoutStep(d, step('неведомый'));
    expect(res.doc).toBe(d);
    expect(res.doc.nodes).toHaveLength(1);
    expect(res.log.length).toBeGreaterThan(0);
    expect(res.log[0]).toContain('неизвестный вид');
  });

  it('мусорные поля шага не приводят к исключению', () => {
    const junk: Record<string, unknown> = {
      title: 123,
      subtitle: null,
      cta: {},
      align: 42,
      accent: 'нет',
      bg: [],
      height: 'высоко',
      heading: null,
      titles: 7,
      body: [],
      count: 'много',
      theme: {},
      elevated: 'может',
      quote: null,
      author: 5,
      size: 'большой',
      mark: 'да',
      light_dir: 99,
      light_color: 'фиолетовый',
      shadow_color: null,
      contrast: 'сильно',
      blur: {},
      texture: 'ковёр',
      x: 'слева',
      y: null
    };
    for (const kind of LAYOUT_KINDS) {
      const res = applyLayoutStep(doc(), step(kind, junk));
      expect(res.log.length).toBeGreaterThan(0);
      expect(res.doc.nodes).toHaveLength(1);
      const f = frameOf(res.doc);
      expect(f.type).toBe('frame');
      for (const n of f.children) {
        expect(Number.isFinite(n.x)).toBe(true);
        expect(Number.isFinite(n.y)).toBe(true);
        expect(Number.isFinite(n.w)).toBe(true);
        expect(Number.isFinite(n.h)).toBe(true);
      }
    }
  });
});

// ---------- размещение ----------

describe('placeBlock', () => {
  it('пустая доска — (0, 0)', () => {
    expect(placeBlock(doc(), step('hero'))).toEqual({ x: 0, y: 0 });
  });

  it('доска с узлом (100, 100, 400, 400) — y = 620', () => {
    expect(placeBlock(doc([rect('r1', 100, 100, 400, 400)]), step('hero'))).toEqual({ x: 100, y: 620 });
  });

  it('явные step.x и step.y берутся как есть', () => {
    expect(placeBlock(doc([rect('r1', 0, 0, 100, 100)]), step('hero', { x: 300, y: -50 }))).toEqual({
      x: 300,
      y: -50
    });
  });

  it('скрытый узел не учитывается', () => {
    expect(placeBlock(doc([rect('r1', 200, 200, 400, 400, false)]), step('hero'))).toEqual({ x: 0, y: 0 });
  });

  it('второй блок встаёт на 120 px ниже первого', () => {
    const first = run('hero', { title: 'Заголовок', height: '900' }).doc;
    const second = applyLayoutStep(first, step('hero', { title: 'Второй' }));
    const frame = frameOf(second.doc);
    expect(frame.y).toBe(900 + LAYOUT_GAP);
    expect(second.doc.nodes).toHaveLength(2);
  });
});

// ---------- общие проверки блоков ----------

const DEFAULT_FIELDS: Record<string, Record<string, unknown>> = {
  hero: { title: 'Заголовок', subtitle: 'Подзаголовок в одну строку', cta: 'Начать', align: 'left', accent: '#EDE82B', bg: '#0B0B0B', height: '900' },
  cards: { heading: 'Преимущества', titles: 'Скорость; Надёжность; Поддержка', body: 'Короткое описание преимущества', count: 3, theme: 'light', accent: '#EDE82B', elevated: false },
  post: { quote: 'Цитата дня', author: 'Автор', size: 52, align: 'left', theme: 'paper', accent: '#C86B33', mark: false },
  ground: { light_dir: 'tl', light_color: '#F2E4D2', shadow_color: '#C9B49A', contrast: 60, blur: 60, size: '1440x900', texture: 'none' }
};

describe('все четыре блока: общие правила', () => {
  for (const kind of ['hero', 'cards', 'post', 'ground'] as const) {
    it(kind + ': дети в children фрейма, фрейм последний, ничего не заблокировано', () => {
      const res = run(kind, DEFAULT_FIELDS[kind]);
      expect(res.doc.nodes).toHaveLength(1);
      const f = frameOf(res.doc);
      expect(f.type).toBe('frame');
      expect(res.doc.nodes[res.doc.nodes.length - 1].id).toBe(f.id);
      expect(f.children.length).toBeGreaterThan(0);
      expect(f.locked).toBe(false);
      for (const n of f.children) {
        expect(n.locked).toBe(false);
        expect(n.visible).toBe(true);
      }
    });

    it(kind + ': абсолютные координаты — сдвиг step.x/step.y двигает и детей', () => {
      const base = run(kind, DEFAULT_FIELDS[kind]).doc;
      const moved = run(kind, { ...DEFAULT_FIELDS[kind], x: 200, y: 100 }).doc;
      const fb = frameOf(base);
      const fm = frameOf(moved);
      expect(fm.x).toBe(200);
      expect(fm.y).toBe(100);
      expect(fm.children.length).toBe(fb.children.length);
      for (let i = 0; i < fb.children.length; i++) {
        expect(fm.children[i].name).toBe(fb.children[i].name);
        expect(fm.children[i].x).toBeCloseTo(fb.children[i].x + 200, 6);
        expect(fm.children[i].y).toBeCloseTo(fb.children[i].y + 100, 6);
      }
    });

    it(kind + ': детерминизм — одинаковые имена и координаты при двух запусках', () => {
      const a = run(kind, DEFAULT_FIELDS[kind]).doc;
      const b = run(kind, DEFAULT_FIELDS[kind]).doc;
      expect(sig(a)).toBe(sig(b));
      expect(a.nodes[0].id).not.toBe(b.nodes[0].id);
    });

    it(kind + ': на непустой доске встаёт на 120 px ниже', () => {
      const base = doc([rect('r1', 50, 80, 300, 200)]);
      const res = run(kind, DEFAULT_FIELDS[kind], base);
      const f = frameOf(res.doc);
      expect(f.x).toBe(50);
      expect(f.y).toBe(80 + 200 + 120);
      expect(res.doc.nodes).toHaveLength(2);
    });

    it(kind + ': шаг не мутирует входной документ', () => {
      const base = doc([rect('r1', 0, 0, 100, 100)]);
      const before = JSON.stringify(base);
      run(kind, DEFAULT_FIELDS[kind], base);
      expect(JSON.stringify(base)).toBe(before);
    });
  }
});

// ---------- герой ----------

describe('герой', () => {
  const base = (fields: Record<string, unknown> = {}) => run('hero', { ...DEFAULT_FIELDS.hero, ...fields });

  it('дефолт совпадает с таблицей спеки', () => {
    const res = base();
    const f = frameOf(res.doc);
    expect({ name: f.name, x: f.x, y: f.y, w: f.w, h: f.h, fill: f.fill }).toEqual({
      name: 'Герой',
      x: 0,
      y: 0,
      w: 1440,
      h: 900,
      fill: '#0B0B0B'
    });
    expect(childNames(res.doc)).toEqual(['Заголовок', 'Подзаголовок', 'Кнопка', 'Кнопка · текст']);

    const t = child(res.doc, 'Заголовок') as any;
    expect([t.x, t.y, t.w, t.h, t.fontSize, t.fontWeight, t.fill, t.text, t.align]).toEqual([
      96, 300, 760, 80, 64, 800, '#FFFFFF', 'Заголовок', 'left'
    ]);
    const s = child(res.doc, 'Подзаголовок') as any;
    expect([s.x, s.y, s.w, s.h, s.fontSize, s.fontWeight, s.fill]).toEqual([96, 396, 620, 25, 20, 400, '#A5A5AC']);
    const b = child(res.doc, 'Кнопка') as any;
    expect([b.x, b.y, b.w, b.h, b.fill, b.radius]).toEqual([96, 460, 208, 56, '#EDE82B', 28]);
    const bt = child(res.doc, 'Кнопка · текст') as any;
    expect([bt.x, bt.y, bt.w, bt.h, bt.fontSize, bt.fontWeight, bt.fill, bt.text]).toEqual([
      152, 478, 120, 22.5, 18, 700, '#0B0B0B', 'Начать'
    ]);
    expect(res.log[0]).toContain('Герой: 1440×900');
  });

  it('align: center центрирует заголовок, подзаголовок и кнопку', () => {
    const res = base({ align: 'center' });
    const t = child(res.doc, 'Заголовок') as any;
    expect(t.align).toBe('center');
    expect(t.w).toBe(1248);
    expect((child(res.doc, 'Подзаголовок') as any).align).toBe('center');
    expect((child(res.doc, 'Подзаголовок') as any).w).toBe(1248);
    const b = child(res.doc, 'Кнопка') as any;
    expect(b.x).toBe(Math.round((1440 - b.w) / 2));
    const bt = child(res.doc, 'Кнопка · текст') as any;
    expect(bt.align).toBe('center');
    expect(bt.x).toBe(b.x);
    expect(bt.w).toBe(b.w);
  });

  it('height: 720 и 1080 меняют высоту фрейма и верх контента', () => {
    const h720 = base({ height: '720' });
    expect(frameOf(h720.doc).h).toBe(720);
    expect((child(h720.doc, 'Заголовок') as any).y).toBe(240);
    const h1080 = base({ height: '1080' });
    expect(frameOf(h1080.doc).h).toBe(1080);
    expect((child(h1080.doc, 'Заголовок') as any).y).toBe(360);
  });

  it('height вне диапазона обрезается в 480..1600', () => {
    expect(frameOf(base({ height: 100 }).doc).h).toBe(480);
    expect(frameOf(base({ height: 9999 }).doc).h).toBe(1600);
    expect(frameOf(base({ height: 'abc' }).doc).h).toBe(900);
  });

  it('cta: пусто — кнопки нет, log о кнопке', () => {
    const res = base({ cta: '' });
    expect(child(res.doc, 'Кнопка')).toBeUndefined();
    expect(child(res.doc, 'Кнопка · текст')).toBeUndefined();
    expect(childNames(res.doc)).toEqual(['Заголовок', 'Подзаголовок']);
    expect(res.log.some((l) => l.includes('кнопка'))).toBe(true);
  });

  it('пустой заголовок — подзаголовок на contentTop, без наложений', () => {
    const res = base({ title: '' });
    const s = child(res.doc, 'Подзаголовок') as any;
    expect(s.y).toBe(300);
    expect(child(res.doc, 'Заголовок')).toBeUndefined();
    const b = child(res.doc, 'Кнопка') as any;
    expect(b.y).toBeGreaterThanOrEqual(s.y + s.h);
    expect(res.log.some((l) => l.includes('заголовок пуст'))).toBe(true);
  });

  it('пустой подзаголовок — кнопка на месте подзаголовка', () => {
    const res = base({ subtitle: '' });
    expect((child(res.doc, 'Кнопка') as any).y).toBe(396);
  });

  it('все тексты пусты — только фрейм и log', () => {
    const res = base({ title: '', subtitle: '', cta: '' });
    expect(frameOf(res.doc).children).toHaveLength(0);
    expect(res.log.some((l) => l.includes('все тексты пусты'))).toBe(true);
  });

  it('заголовок из 120 символов: кегль 48, перенос, подзаголовок ниже', () => {
    const title = 'Очень длинный заголовок на две строки и больше '.repeat(3).trim();
    expect(title.length).toBeGreaterThan(100);
    const res = base({ title });
    const t = child(res.doc, 'Заголовок') as any;
    expect(t.fontSize).toBe(48);
    expect(t.h / (48 * 1.25)).toBeGreaterThan(1);
    const s = child(res.doc, 'Подзаголовок') as any;
    expect(s.y).toBeGreaterThanOrEqual(t.y + t.h);
  });

  it('заголовок 190 символов обрезается до 140 + «…»', () => {
    const title = 'Слово '.repeat(38);
    const res = base({ title });
    const t = child(res.doc, 'Заголовок') as any;
    expect([...t.text].length).toBeLessThanOrEqual(141);
    expect(t.text.endsWith('…')).toBe(true);
    expect(res.log.some((l) => l.includes('обрезан'))).toBe(true);
  });

  it('авто-подгонка уменьшает кегль, если контент не влезает', () => {
    const res = base({ title: 'Слово '.repeat(24), subtitle: 'Подзаголовок', cta: 'Начать', height: '720' });
    const t = child(res.doc, 'Заголовок') as any;
    expect(t.fontSize).toBeLessThan(48);
    expect(t.fontSize).toBeGreaterThanOrEqual(32);
    expect(res.log.some((l) => l.includes('уменьшен'))).toBe(true);
    const b = child(res.doc, 'Кнопка') as any;
    expect(b.y).toBeGreaterThanOrEqual(t.y + t.h);
  });

  it('bg, accent и цвет текста кнопки', () => {
    const res = base({ bg: '#123456', accent: '#FF6B4A' });
    expect(frameOf(res.doc).fill).toBe('#123456');
    expect((child(res.doc, 'Кнопка') as any).fill).toBe('#FF6B4A');
    expect((child(res.doc, 'Кнопка · текст') as any).fill).toBe('#0B0B0B');
  });

  it('невалидный accent — фолбэк #EDE82B и запись в log', () => {
    for (const bad of ['red', 'нет', '#12']) {
      const res = base({ accent: bad });
      expect((child(res.doc, 'Кнопка') as any).fill).toBe('#EDE82B');
      expect(res.log.some((l) => l.includes('цвет'))).toBe(true);
    }
  });

  it('неизвестное выравнивание — фолбэк left', () => {
    const res = base({ align: 'справа' });
    expect((child(res.doc, 'Заголовок') as any).align).toBe('left');
  });

  it('явные step.x/step.y сдвигают фрейм и детей', () => {
    const res = base({ x: 200, y: 100 });
    const f = frameOf(res.doc);
    expect([f.x, f.y]).toEqual([200, 100]);
    const t = child(res.doc, 'Заголовок') as any;
    expect([t.x, t.y]).toEqual([296, 400]);
  });

  it('дефолт плагина совпадает с дефолтом генератора', () => {
    const viaPlugin = runPlugin(plugin('plug_hero_dark')).doc;
    expect(sig(viaPlugin)).toBe(sig(base().doc));
  });
});

// ---------- ряд карточек ----------

describe('ряд карточек', () => {
  const base = (fields: Record<string, unknown> = {}) => run('cards', { ...DEFAULT_FIELDS.cards, ...fields });

  it('дефолт совпадает с таблицей спеки', () => {
    const res = base();
    const f = frameOf(res.doc);
    expect({ name: f.name, x: f.x, y: f.y, w: f.w, h: f.h, fill: f.fill }).toEqual({
      name: 'Секция',
      x: 0,
      y: 0,
      w: 1440,
      h: 620,
      fill: '#FFFFFF'
    });
    const h = child(res.doc, 'Заголовок секции') as any;
    expect([h.x, h.y, h.w, h.h, h.fontSize, h.fontWeight, h.fill, h.text]).toEqual([
      96, 72, 1248, 48, 40, 800, '#0B0B0B', 'Преимущества'
    ]);
    const xs = [96, 520, 944];
    for (let i = 1; i <= 3; i++) {
      const c = child(res.doc, 'Карточка ' + i) as any;
      expect([c.x, c.y, c.w, c.h, c.fill, c.radius]).toEqual([xs[i - 1], 160, 400, 388, '#F6F6F7', 16]);
      const a = child(res.doc, 'Акцент ' + i) as any;
      expect([a.x, a.y, a.w, a.h, a.fill, a.radius]).toEqual([c.x + 24, c.y + 28, 40, 4, '#EDE82B', 2]);
      const t = child(res.doc, 'Заголовок ' + i) as any;
      expect([t.x, t.y, t.w, t.h, t.fontSize, t.fontWeight, t.fill]).toEqual([
        c.x + 24, c.y + 48, 352, 25, 20, 700, '#0B0B0B'
      ]);
      const b = child(res.doc, 'Текст ' + i) as any;
      expect([b.x, b.y, b.w, b.h, b.fontSize, b.fontWeight, b.fill]).toEqual([
        c.x + 24, c.y + 85, 352, 19.5, 15, 400, '#6B7280'
      ]);
    }
    expect((child(res.doc, 'Заголовок 1') as any).text).toBe('Скорость');
    expect((child(res.doc, 'Заголовок 2') as any).text).toBe('Надёжность');
    expect((child(res.doc, 'Заголовок 3') as any).text).toBe('Поддержка');
    expect((child(res.doc, 'Текст 1') as any).text).toBe('Короткое описание преимущества');
    // нижние края карточек совпадают
    const bottoms = [1, 2, 3].map((i) => {
      const c = child(res.doc, 'Карточка ' + i) as any;
      return c.y + c.h;
    });
    expect(new Set(bottoms).size).toBe(1);
    // порядок детей: карточка → полоска → заголовок → текст
    expect(childNames(res.doc).slice(1, 5)).toEqual(['Карточка 1', 'Акцент 1', 'Заголовок 1', 'Текст 1']);
    expect(res.log[0]).toContain('Карточки: 3, светлая тема, 1440×620');
  });

  it('count меняет ширину и позиции: 2, 5, вне диапазона', () => {
    const two = base({ count: 2 });
    expect((child(two.doc, 'Карточка 1') as any).w).toBe(612);
    expect((child(two.doc, 'Карточка 1') as any).x).toBe(96);
    expect((child(two.doc, 'Карточка 2') as any).x).toBe(732);

    const five = base({ count: 5, titles: 'А; Б; В; Г; Д' });
    expect((child(five.doc, 'Карточка 1') as any).w).toBe(230);
    expect((child(five.doc, 'Карточка 5') as any).x).toBe(96 + 4 * 254);

    const one = base({ count: 1 });
    expect(frameOf(one.doc).children.filter((n) => n.name.startsWith('Карточка '))).toHaveLength(2);
    expect((child(one.doc, 'Карточка 1') as any).w).toBe(612);

    const nine = base({ count: 9 });
    expect(frameOf(nine.doc).children.filter((n) => n.name.startsWith('Карточка '))).toHaveLength(5);
    expect((child(nine.doc, 'Карточка 1') as any).w).toBe(230);

    const str = base({ count: '4', titles: 'А; Б; В; Г' });
    expect(frameOf(str.doc).children.filter((n) => n.name.startsWith('Карточка '))).toHaveLength(4);
    expect((child(str.doc, 'Карточка 1') as any).w).toBe(294);
  });

  it('titles: лишние отбрасываются, недостающие получают заглушки', () => {
    const extra = base({ titles: 'А; Б; В; Г' });
    expect((child(extra.doc, 'Заголовок 3') as any).text).toBe('В');
    expect(child(extra.doc, 'Заголовок 4')).toBeUndefined();

    const few = base({ titles: 'Один' });
    expect((child(few.doc, 'Заголовок 1') as any).text).toBe('Один');
    expect((child(few.doc, 'Заголовок 2') as any).text).toBe('Заголовок 2');
    expect((child(few.doc, 'Заголовок 3') as any).text).toBe('Заголовок 3');
    expect(few.log.some((l) => l.includes('заглушки'))).toBe(true);

    const empty = base({ titles: '' });
    expect((child(empty.doc, 'Заголовок 1') as any).text).toBe('Заголовок 1');
    expect((child(empty.doc, 'Заголовок 3') as any).text).toBe('Заголовок 3');

    const spaces = base({ titles: '  Скорость  ;   Надёжность  ; Поддержка ' });
    expect((child(spaces.doc, 'Заголовок 1') as any).text).toBe('Скорость');
    expect((child(spaces.doc, 'Заголовок 2') as any).text).toBe('Надёжность');
  });

  it('body: свой текст по карточкам, общий и пустой', () => {
    const own = base({ body: 'Раз; Два; Три' });
    expect((child(own.doc, 'Текст 1') as any).text).toBe('Раз');
    expect((child(own.doc, 'Текст 2') as any).text).toBe('Два');
    expect((child(own.doc, 'Текст 3') as any).text).toBe('Три');

    const one = base({ body: 'Один' });
    expect((child(one.doc, 'Текст 1') as any).text).toBe('Один');
    expect((child(one.doc, 'Текст 3') as any).text).toBe('Один');

    const none = base({ body: '' });
    expect(none.doc.nodes.length).toBe(1);
    expect(frameOf(none.doc).children.some((n) => n.name.startsWith('Текст '))).toBe(false);
  });

  it('theme: dark перекрашивает фрейм, карточки и тексты', () => {
    const res = base({ theme: 'dark' });
    expect(frameOf(res.doc).fill).toBe('#0B0B0B');
    expect((child(res.doc, 'Карточка 1') as any).fill).toBe('#16181D');
    expect((child(res.doc, 'Заголовок 1') as any).fill).toBe('#FFFFFF');
    expect((child(res.doc, 'Текст 1') as any).fill).toBe('#A5A5AC');
    expect(res.log[0]).toContain('тёмная тема');
  });

  it('elevated: тень в светлой теме, в тёмной игнорируется с log', () => {
    const light = base({ elevated: true });
    const s1 = (child(light.doc, 'Карточка 1') as any).shadow;
    expect(s1).toBe('0px 8px 24px rgba(16,24,40,0.08)');
    for (let i = 1; i <= 3; i++) {
      expect((child(light.doc, 'Карточка ' + i) as any).shadow).toBe(s1);
    }
    const plain = base();
    expect((child(plain.doc, 'Карточка 1') as any).shadow).toBeUndefined();

    const dark = base({ elevated: true, theme: 'dark' });
    expect((child(dark.doc, 'Карточка 1') as any).shadow).toBeUndefined();
    expect(dark.log.some((l) => l.includes('тень'))).toBe(true);
  });

  it('пустой заголовок секции — карточки с y = 72, фрейм ниже', () => {
    const res = base({ heading: '' });
    expect(child(res.doc, 'Заголовок секции')).toBeUndefined();
    expect((child(res.doc, 'Карточка 1') as any).y).toBe(72);
    expect(frameOf(res.doc).h).toBe(72 + 388 + 72);
    expect(res.log.some((l) => l.includes('заголовок секции пуст'))).toBe(true);
  });

  it('длинный body обрезается до 120 и не выходит за карточку', () => {
    const res = base({ body: 'Очень длинный текст '.repeat(20) });
    const b = child(res.doc, 'Текст 1') as any;
    expect(b.text.length).toBeLessThanOrEqual(120);
    const c = child(res.doc, 'Карточка 1') as any;
    expect(c.h).toBeGreaterThanOrEqual(388);
    expect(frameOf(res.doc).h).toBe(160 + c.h + 72);
    expect(b.y + b.h).toBeLessThanOrEqual(c.y + c.h);
    expect(res.log.some((l) => l.includes('обрезаны до 120'))).toBe(true);
  });

  it('длинный заголовок карточки режется до 48 и не выходит за карточку', () => {
    const res = base({ titles: 'Очень длинное название карточки которое не помещается в сорок восемь символов точно; Б; В' });
    const t = child(res.doc, 'Заголовок 1') as any;
    expect([...t.text].length).toBeLessThanOrEqual(48);
    const c = child(res.doc, 'Карточка 1') as any;
    const b = child(res.doc, 'Текст 1') as any;
    expect(b.y + b.h).toBeLessThanOrEqual(c.y + c.h);
  });

  it('невалидный accent — фолбэк #EDE82B и log', () => {
    const res = base({ accent: 'жёлтый' });
    expect((child(res.doc, 'Акцент 1') as any).fill).toBe('#EDE82B');
    expect(res.log.some((l) => l.includes('цвет'))).toBe(true);
  });

  it('step.x = 500 сдвигает всех детей', () => {
    const res = base({ x: 500 });
    expect((child(res.doc, 'Заголовок секции') as any).x).toBe(596);
    expect((child(res.doc, 'Карточка 1') as any).x).toBe(596);
    expect((child(res.doc, 'Карточка 3') as any).x).toBe(1444);
  });

  it('дефолт плагина совпадает с дефолтом генератора', () => {
    expect(sig(runPlugin(plugin('plug_cards_row')).doc)).toBe(sig(base().doc));
  });
});

// ---------- пост-цитата ----------

describe('пост-цитата', () => {
  const base = (fields: Record<string, unknown> = {}) => run('post', { ...DEFAULT_FIELDS.post, ...fields });

  it('дефолт совпадает с таблицей спеки', () => {
    const res = base();
    const f = frameOf(res.doc);
    expect({ name: f.name, x: f.x, y: f.y, w: f.w, h: f.h, fill: f.fill }).toEqual({
      name: 'Пост',
      x: 0,
      y: 0,
      w: 1080,
      h: 1080,
      fill: '#F6F1E9'
    });
    expect(childNames(res.doc)).toEqual(['Цитата', 'Автор']);
    const q = child(res.doc, 'Цитата') as any;
    expect([q.x, q.y, q.w, q.h, q.fontSize, q.fontWeight, q.fill, q.text]).toEqual([
      96, 380, 888, 65, 52, 700, '#14161A', '«Цитата дня»'
    ]);
    const a = child(res.doc, 'Автор') as any;
    expect([a.x, a.y, a.w, a.h, a.fontSize, a.fontWeight, a.fill, a.text]).toEqual([
      96, 900, 400, 22.5, 18, 400, '#6B7280', '— Автор'
    ]);
    expect(res.log[0]).toContain('Пост: 1080×1080, 1 строка');
  });

  it('«ёлочки» не дублируются', () => {
    const plain = base({ quote: 'Уже в кавычках' });
    expect((child(plain.doc, 'Цитата') as any).text).toBe('«Уже в кавычках»');
    const already = base({ quote: '«Уже в кавычках»' });
    expect((child(already.doc, 'Цитата') as any).text).toBe('«Уже в кавычках»');
    const curly = base({ quote: '“Уже в кавычках”' });
    expect((child(curly.doc, 'Цитата') as any).text).toBe('“Уже в кавычках”');
  });

  it('пустые тексты не создают узлов', () => {
    const noQuote = base({ quote: '' });
    expect(child(noQuote.doc, 'Цитата')).toBeUndefined();
    expect(childNames(noQuote.doc)).toEqual(['Автор']);
    expect(noQuote.log.some((l) => l.includes('цитата пуста'))).toBe(true);

    const noAuthor = base({ author: '' });
    expect(child(noAuthor.doc, 'Автор')).toBeUndefined();
    expect(childNames(noAuthor.doc)).toEqual(['Цитата']);
    expect(noAuthor.log.some((l) => l.includes('подпись пуста'))).toBe(true);

    const none = base({ quote: '', author: '' });
    expect(frameOf(none.doc).children).toHaveLength(0);
  });

  it('size: 72 у короткой цитаты', () => {
    const res = base({ size: 72 });
    expect((child(res.doc, 'Цитата') as any).fontSize).toBe(72);
  });

  it('size вне диапазона и строкой', () => {
    expect((child(base({ size: 10 }).doc, 'Цитата') as any).fontSize).toBe(24);
    expect((child(base({ size: 300 }).doc, 'Цитата') as any).fontSize).toBe(72);
    expect((child(base({ size: '60' }).doc, 'Цитата') as any).fontSize).toBe(60);
  });

  it('длинная цитата из 400 символов уменьшает кегль и не заходит на подпись', () => {
    const quote = 'Очень длинная цитата про жизнь и искусство '.repeat(10);
    const res = base({ quote });
    const q = child(res.doc, 'Цитата') as any;
    expect(q.fontSize).toBeLessThan(52);
    expect(q.fontSize).toBeGreaterThanOrEqual(24);
    expect(q.fontSize % 2).toBe(0);
    expect(q.y).toBe(380);
    expect(q.y + q.h).toBeLessThanOrEqual(844);
    expect(res.log.some((l) => l.includes('кегль уменьшен'))).toBe(true);
  });

  it('переполнение даже на 24 — цитата обрезается с «…» и log', () => {
    const quote = Array.from({ length: 20 }, () => 'Строка цитаты').join('\n');
    const res = base({ quote });
    const q = child(res.doc, 'Цитата') as any;
    expect(q.fontSize).toBe(24);
    expect(q.text.endsWith('…')).toBe(true);
    expect(q.y + q.h).toBeLessThanOrEqual(844);
    expect(res.log.some((l) => l.includes('цитата обрезана'))).toBe(true);
  });

  it('align: center выравнивает цитату, автора и кавычку', () => {
    const res = base({ align: 'center', mark: true });
    for (const name of ['Цитата', 'Автор', 'Кавычка']) {
      const n = child(res.doc, name) as any;
      expect(n.align).toBe('center');
      expect(n.w).toBe(888);
    }
  });

  it('theme: dark меняет палитру', () => {
    const res = base({ theme: 'dark' });
    expect(frameOf(res.doc).fill).toBe('#0B0B0B');
    expect((child(res.doc, 'Цитата') as any).fill).toBe('#FFFFFF');
    expect((child(res.doc, 'Автор') as any).fill).toBe('#A5A5AC');
  });

  it('mark включает узел «Кавычка» перед цитатой', () => {
    expect(child(base().doc, 'Кавычка')).toBeUndefined();
    const res = base({ mark: true, accent: '#112233' });
    expect(childNames(res.doc)).toEqual(['Кавычка', 'Цитата', 'Автор']);
    const m = child(res.doc, 'Кавычка') as any;
    expect([m.x, m.y, m.w, m.h, m.fontSize, m.fontWeight, m.fill, m.text, m.lineHeight]).toEqual([
      96, 284, 160, 120, 120, 800, '#112233', '“', 1
    ]);
  });

  it('кавычка ставится и при пустой цитате', () => {
    const res = base({ quote: '', mark: true });
    expect(childNames(res.doc)).toEqual(['Кавычка', 'Автор']);
    expect(res.log.some((l) => l.includes('цитата пуста'))).toBe(true);
  });

  it('невалидный accent — фолбэк #C86B33 и log при mark', () => {
    const res = base({ mark: true, accent: 'оранжевый' });
    expect((child(res.doc, 'Кавычка') as any).fill).toBe('#C86B33');
    expect(res.log.some((l) => l.includes('цвет'))).toBe(true);
  });

  it('длинный автор переносится в пределах 888', () => {
    const res = base({ author: 'Длинное имя автора '.repeat(10) });
    const a = child(res.doc, 'Автор') as any;
    expect(a.w).toBe(888);
    expect(a.h).toBeGreaterThan(22.5);
    expect(a.y).toBe(900);
    expect(a.y + a.h).toBeLessThanOrEqual(1080);
  });

  it('step.x = 300, step.y = -50 сдвигают фрейм и детей', () => {
    const res = base({ x: 300, y: -50 });
    const f = frameOf(res.doc);
    expect([f.x, f.y]).toEqual([300, -50]);
    expect((child(res.doc, 'Цитата') as any).y).toBe(330);
    expect((child(res.doc, 'Автор') as any).y).toBe(850);
  });

  it('дефолт плагина совпадает с дефолтом генератора', () => {
    expect(sig(runPlugin(plugin('plug_post_quote')).doc)).toBe(sig(base().doc));
  });
});

// ---------- живописная подложка ----------

describe('живописная подложка', () => {
  const base = (fields: Record<string, unknown> = {}) => run('ground', { ...DEFAULT_FIELDS.ground, ...fields });

  it('дефолт: градиент, три размытых пятна, порядок детей', () => {
    const res = base();
    const f = frameOf(res.doc);
    expect({ name: f.name, x: f.x, y: f.y, w: f.w, h: f.h }).toEqual({
      name: 'Грунт',
      x: 0,
      y: 0,
      w: 1440,
      h: 900
    });
    expect(f.fill).toBe('linear-gradient(135deg, #F2E4D2, #C9B49A)');
    expect(childNames(res.doc)).toEqual(['Свет', 'Средний план', 'Тень угла']);

    const light = child(res.doc, 'Свет') as any;
    expect(light.type).toBe('ellipse');
    expect([light.x, light.y, light.w, light.h, light.opacity, light.fill]).toEqual([0, 0, 792, 540, 0.5, '#F2E4D2']);
    expect(light.filters).toBe('blur(60px)');

    const mid = child(res.doc, 'Средний план') as any;
    expect([mid.x, mid.y, mid.w, mid.h, mid.opacity, mid.fill]).toEqual([396, 247.5, 648, 405, 0.24, '#C9B49A']);

    const corner = child(res.doc, 'Тень угла') as any;
    expect(corner.x).toBe(900);
    expect(corner.y).toBeCloseTo(520, 0);
    expect(corner.w).toBe(540);
    expect(corner.h).toBeCloseTo(380, 0);
    expect([corner.opacity, corner.fill]).toEqual([0.54, '#C9B49A']);
    expect(corner.filters).toBe('blur(60px)');
    expect(res.log[0]).toBe('Грунт: 1440×900, свет слева сверху, пятен: 3, y=0');
  });

  it('light_dir поворачивает градиент и зеркалит пятна', () => {
    const br = base({ light_dir: 'br' });
    expect(frameOf(br.doc).fill).toBe('linear-gradient(315deg, #F2E4D2, #C9B49A)');
    const c = child(br.doc, 'Тень угла') as any;
    expect([c.x, c.y]).toEqual([0, 0]);
    const l = child(br.doc, 'Свет') as any;
    expect(l.x).toBeCloseTo(0.45 * 1440, 6);
    expect(l.y).toBeCloseTo(0.4 * 900, 6);

    expect(frameOf(base({ light_dir: 'tr' }).doc).fill).toContain('225deg');
    expect(frameOf(base({ light_dir: 'bl' }).doc).fill).toContain('45deg');
    expect(frameOf(base({ light_dir: 'tl' }).doc).fill).toContain('135deg');
  });

  it('contrast: 0 — только свет, 100 — плотная тень, 55 — 0.495', () => {
    const zero = base({ contrast: 0 });
    expect(childNames(zero.doc)).toEqual(['Свет']);
    expect(zero.log.some((l) => l.includes('сила тени 0'))).toBe(true);

    const full = base({ contrast: 100 });
    expect((child(full.doc, 'Тень угла') as any).opacity).toBe(0.9);
    expect((child(full.doc, 'Средний план') as any).opacity).toBe(0.4);

    const c55 = base({ contrast: 55 });
    expect((child(c55.doc, 'Тень угла') as any).opacity).toBe(0.495);

    const low = base({ contrast: 1 });
    expect((child(low.doc, 'Тень угла') as any).opacity).toBe(0.02);
  });

  it('contrast и blur обрезаются в диапазон', () => {
    expect((child(base({ contrast: 300 }).doc, 'Тень угла') as any).opacity).toBe(0.9);
    expect(childNames(base({ contrast: -10 }).doc)).toEqual(['Свет']);
    expect((child(base({ blur: 30 }).doc, 'Свет') as any).filters).toBe('blur(30px)');
    expect((child(base({ blur: 5 }).doc, 'Свет') as any).filters).toBe('blur(20px)');
    expect((child(base({ blur: 500 }).doc, 'Свет') as any).filters).toBe('blur(120px)');
    expect((child(base({ blur: '80' }).doc, 'Свет') as any).filters).toBe('blur(80px)');
  });

  it('size: квадрат и портрет пересчитывают фрейм и пятна', () => {
    const sq = base({ size: '1080x1080' });
    expect([frameOf(sq.doc).w, frameOf(sq.doc).h]).toEqual([1080, 1080]);
    const c = child(sq.doc, 'Тень угла') as any;
    expect(c.x).toBe(675);
    expect(c.y).toBeCloseTo(624, 0);
    expect(c.w).toBe(405);
    expect(c.h).toBeCloseTo(456, 0);

    const port = base({ size: '900x1200' });
    expect([frameOf(port.doc).w, frameOf(port.doc).h]).toEqual([900, 1200]);

    const junk = base({ size: '100x100' });
    expect([frameOf(junk.doc).w, frameOf(junk.doc).h]).toEqual([1440, 900]);
    expect(junk.log.some((l) => l.includes('формат не распознан'))).toBe(true);
  });

  it('текстура: холст, патина и отсутствие', () => {
    expect(childNames(base({ texture: 'none' }).doc)).toEqual(['Свет', 'Средний план', 'Тень угла']);

    const canvas = base({ texture: 'canvas' });
    const names = childNames(canvas.doc);
    expect(names[names.length - 1]).toBe('Текстура · холст');
    const group = child(canvas.doc, 'Текстура · холст') as any;
    expect(group.type).toBe('group');
    expect(group.opacity).toBe(0.35);
    expect(group.locked).toBe(false);
    expect(group.children.length).toBeGreaterThan(0);
    expect(group.children.every((n: any) => n.type === 'line')).toBe(true);
    expect(canvas.log.some((l) => l.includes('текстура: холст'))).toBe(true);

    const impasto = base({ texture: 'impasto' });
    const g2 = frameOf(impasto.doc).children[frameOf(impasto.doc).children.length - 1] as any;
    expect(g2.name).toBe('Текстура · патина');
    expect(g2.children.every((n: any) => n.type === 'ellipse')).toBe(true);
  });

  it('невалидные цвета и направления — фолбэк и log', () => {
    const res = base({ light_color: 'белый', shadow_color: 'нет', light_dir: 'сверху' });
    expect(frameOf(res.doc).fill).toBe('linear-gradient(135deg, #F2E4D2, #C9B49A)');
    expect(res.log.filter((l) => l.includes('цвет')).length).toBeGreaterThanOrEqual(2);
    expect(res.log.some((l) => l.includes('значение'))).toBe(true);
  });

  it('step.x/step.y сдвигают фрейм, пятна и текстуру', () => {
    const res = base({ x: 200, y: 100, texture: 'canvas' });
    const f = frameOf(res.doc);
    expect([f.x, f.y]).toEqual([200, 100]);
    const l = child(res.doc, 'Свет') as any;
    expect([l.x, l.y]).toEqual([200, 100]);
    const tex = child(res.doc, 'Текстура · холст') as any;
    expect([tex.x, tex.y]).toEqual([200, 100]);
  });

  it('пятна не выходят за фрейм для всех углов и форматов', () => {
    for (const dir of ['tl', 'tr', 'bl', 'br']) {
      for (const size of ['1440x900', '1080x1080', '900x1200']) {
        const res = base({ light_dir: dir, size });
        const f = frameOf(res.doc);
        for (const n of f.children) {
          if (n.type !== 'ellipse') continue;
          expect(n.x, dir + ' ' + size + ' ' + n.name).toBeGreaterThanOrEqual(0);
          expect(n.y, dir + ' ' + size + ' ' + n.name).toBeGreaterThanOrEqual(0);
          expect(n.x + n.w, dir + ' ' + size + ' ' + n.name).toBeLessThanOrEqual(f.w + 1e-6);
          expect(n.y + n.h, dir + ' ' + size + ' ' + n.name).toBeLessThanOrEqual(f.h + 1e-6);
        }
      }
    }
  });

  it('дефолт плагина и пресет warm совпадают с дефолтом генератора', () => {
    const def = sig(base().doc);
    const p = plugin('plug_painting_ground');
    expect(sig(runPlugin(p).doc)).toBe(def);
    const warm = { ...pluginDefaults(p), ...(p.presets?.find((x) => x.id === 'warm')?.values ?? {}) };
    expect(sig(runPlugin(p, warm).doc)).toBe(def);
  });

  it('пресеты ground меняют результат', () => {
    const p = plugin('plug_painting_ground');
    const warm = sig(runPlugin(p).doc);
    for (const id of ['cold', 'sunset', 'night']) {
      const vals = { ...pluginDefaults(p), ...(p.presets?.find((x) => x.id === id)?.values ?? {}) };
      const res = runPlugin(p, vals);
      expect(sig(res.doc), id).not.toBe(warm);
      expect(res.doc.nodes).toHaveLength(1);
    }
  });
});
