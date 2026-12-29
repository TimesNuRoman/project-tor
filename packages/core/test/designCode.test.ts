import { describe, expect, it } from 'vitest';
import type { Document, SceneNode } from '../src/types';
import {
  DESIGN_CODE_FONT_OPTIONS,
  DESIGN_CODE_PRESETS,
  DESIGN_CODE_ROLES,
  DESIGN_CODE_WEIGHTS,
  applyDesignCode,
  applyDesignCodeStep,
  colorDistance,
  designCodeCss,
  designCodeDefaults,
  designCodeJson,
  designCodePreset,
  designCodeSummary,
  extractDesignCode,
  fixDesignCode,
  lintDesignCode,
  nearestColor,
  normalizeColorHex,
  normalizeDesignCode,
  setDesignCode,
  type DesignCode
} from '../src/designCode';
import { DESIGN_CODE_PLUGINS } from '../src/plugins-data-designcode';
import { resolvePluginOps, sanitizeParams, sanitizePresets } from '../src/plugins';

// ---------- фабрики ----------

const BASE = { rotation: 0, opacity: 1, visible: true, locked: false, strokeWidth: 1, stroke: null, radius: 0 };

function rect(id: string, fill: string | null, extra: Record<string, unknown> = {}): SceneNode {
  return { ...BASE, id, type: 'rect', name: id, x: 0, y: 0, w: 100, h: 100, fill, ...extra } as unknown as SceneNode;
}

function frame(id: string, fill: string | null, children: SceneNode[]): SceneNode {
  return { ...BASE, id, type: 'frame', name: id, x: 0, y: 0, w: 400, h: 300, fill, children } as unknown as SceneNode;
}

function text(
  id: string,
  content: string,
  o: { fontSize: number; fontWeight?: number; fontFamily?: string; fill?: string | null }
): SceneNode {
  return {
    ...BASE,
    id,
    type: 'text',
    name: id,
    x: 0,
    y: 0,
    w: 200,
    h: 40,
    fill: o.fill === undefined ? '#0B0B0B' : o.fill,
    text: content,
    fontSize: o.fontSize,
    fontWeight: o.fontWeight ?? 400,
    fontFamily: o.fontFamily ?? 'Golos Text, system-ui, sans-serif',
    align: 'left',
    lineHeight: 1.4
  } as unknown as SceneNode;
}

function mkDoc(nodes: SceneNode[], extra: Partial<Document> = {}): Document {
  return { version: 1, size: { w: 1200, h: 800 }, background: '#FFFFFF', nodes, ...extra };
}

function findNode(d: Document, id: string): SceneNode | null {
  const walk = (list: SceneNode[]): SceneNode | null => {
    for (const n of list) {
      if (n.id === id) return n;
      const kids = (n as { children?: SceneNode[] }).children;
      if (Array.isArray(kids)) {
        const f = walk(kids);
        if (f) return f;
      }
    }
    return null;
  };
  return walk(d.nodes);
}

function rec(d: Document, id: string): Record<string, unknown> {
  const n = findNode(d, id);
  if (!n) throw new Error('нет узла ' + id);
  return n as unknown as Record<string, unknown>;
}

// ---------- normalizeColorHex ----------

describe('normalizeColorHex', () => {
  it('сокращает #rgb и приводит к нижнему регистру', () => {
    expect(normalizeColorHex('#FFF')).toBe('#ffffff');
    expect(normalizeColorHex(' #AbC ')).toBe('#aabbcc');
    expect(normalizeColorHex('#1c40FF')).toBe('#1c40ff');
  });

  it('мусор возвращает null', () => {
    expect(normalizeColorHex('red')).toBeNull();
    expect(normalizeColorHex('#12345')).toBeNull();
    expect(normalizeColorHex('#gggggg')).toBeNull();
    expect(normalizeColorHex('#12345678')).toBeNull();
    expect(normalizeColorHex(null)).toBeNull();
    expect(normalizeColorHex(undefined)).toBeNull();
    expect(normalizeColorHex(42)).toBeNull();
    expect(normalizeColorHex({ hex: '#fff' })).toBeNull();
  });
});

// ---------- normalizeDesignCode ----------

describe('normalizeDesignCode', () => {
  it('мусор на входе даёт чистый строгий код с 7 ролями', () => {
    for (const junk of [null, undefined, 'строка', 42, [], true]) {
      const c = normalizeDesignCode(junk);
      expect(c.name).toBe('Строгий минимализм');
      expect(c.colors.map((x) => x.id)).toEqual(['bg', 'surface', 'text', 'muted', 'line', 'accent', 'accent2']);
      expect(c.colors[0].hex).toBe('#ffffff');
      expect(c.colors[0].label).toBe('Фон страницы');
      expect(c.typeScale).toEqual([12, 14, 16, 20, 24, 32, 40, 48, 64]);
      expect(c.spacing).toEqual([4, 8, 12, 16, 24, 32, 48, 64]);
      expect(c.radii).toEqual([0, 8, 16, 24, 999]);
      expect(c.fonts.heading).toBe('Manrope, system-ui, sans-serif');
      expect(c.weights).toEqual({ heading: 800, body: 400 });
      expect(c.shadows.length).toBe(3);
    }
  });

  it('шкалы: NaN, отрицательные, дубли, несортированные и лишние → целые уникальные по возрастанию', () => {
    const c = normalizeDesignCode({
      typeScale: [24, 16, 16, -4, 0, 1000, NaN, Infinity, 16.4, '20' as unknown as number],
      spacing: [8, -1, 8, 2, 0, 500],
      radii: [-2, 16, 8, 8, 1500, 999.4]
    });
    expect(c.typeScale).toEqual([16, 24]);
    expect(c.spacing).toEqual([2, 8]);
    expect(c.radii).toEqual([8, 16, 999]);
  });

  it('шкалы ограничены по длине', () => {
    const many = Array.from({ length: 30 }, (_, i) => 10 + i);
    const c = normalizeDesignCode({ typeScale: many, spacing: many, radii: many.map((n) => n * 10) });
    expect(c.typeScale.length).toBe(16);
    expect(c.spacing.length).toBe(16);
    expect(c.radii.length).toBe(12);
  });

  it('цвета: неизвестные роли и битые hex отбрасываются, подписи из ролей', () => {
    const c = normalizeDesignCode({
      colors: [
        { id: 'bg', hex: '#ABC', label: 'хак', usage: 'хак' },
        { id: 'accent', hex: 'не цвет' },
        { id: 'лишняя', hex: '#000000' },
        { id: 'text', hex: '#123456' },
        { id: 'bg', hex: '#000' }
      ]
    });
    expect(c.colors.length).toBe(7);
    expect(c.colors[0].hex).toBe('#aabbcc');
    expect(c.colors[0].label).toBe('Фон страницы');
    expect(c.colors[0].usage).toBe('Основной фон макетов и страниц');
    expect(c.colors.find((x) => x.id === 'accent')!.hex).toBe('#1c40ff');
    expect(c.colors.find((x) => x.id === 'text')!.hex).toBe('#123456');
    expect(c.colors.find((x) => x.id === 'лишняя')).toBeUndefined();
  });

  it('имя: трим, обрезка до 80, пустое → имя строгого пресета', () => {
    expect(normalizeDesignCode({ name: '  Моя система  ' }).name).toBe('Моя система');
    expect(normalizeDesignCode({ name: 'Я'.repeat(120) }).name.length).toBe(80);
    expect(normalizeDesignCode({ name: '   ' }).name).toBe('Строгий минимализм');
  });

  it('веса: зажаты в 100..900, не-число → по умолчанию', () => {
    expect(normalizeDesignCode({ weights: { heading: 50, body: 1200 } }).weights).toEqual({ heading: 100, body: 900 });
    expect(normalizeDesignCode({ weights: { heading: NaN, body: 'жирный' as unknown as number } }).weights).toEqual({
      heading: 800,
      body: 400
    });
  });

  it('тени: максимум 6, пустой css пропущен, пустой label → «Тень N»', () => {
    const c = normalizeDesignCode({
      shadows: [
        { css: '  0 1px 2px #000', label: '' },
        { css: '', label: 'пусто' },
        { css: '0 2px 4px #000', label: 'Тень X' },
        ...Array.from({ length: 8 }, () => ({ css: '1px 1px 0 #000', label: 'к' }))
      ]
    });
    expect(c.shadows.length).toBe(6);
    expect(c.shadows[0].label).toBe('Тень 1');
    expect(c.shadows[1].css).toBe('0 2px 4px #000');
    expect(c.shadows[1].label).toBe('Тень X');
  });

  it('шрифты: пустой → из строгого, длинный обрезан до 120', () => {
    const c = normalizeDesignCode({ fonts: { heading: '   ', body: 'A'.repeat(200) } });
    expect(c.fonts.heading).toBe('Manrope, system-ui, sans-serif');
    expect(c.fonts.body.length).toBe(120);
  });

  it('не мутирует вход и берёт только известные поля', () => {
    const raw = {
      name: 'Своя',
      colors: [{ id: 'bg', hex: '#abc' }],
      typeScale: [24, 16],
      fonts: { heading: 'Oswald, sans-serif', body: 'Golos Text, system-ui, sans-serif' },
      лишнее: 'мусор'
    };
    const before = JSON.stringify(raw);
    const c = normalizeDesignCode(raw) as unknown as Record<string, unknown>;
    expect(JSON.stringify(raw)).toBe(before);
    expect(c['лишнее']).toBeUndefined();
    expect(raw.colors[0].hex).toBe('#abc');
  });
});

// ---------- пресеты ----------

describe('пресеты', () => {
  it('6 пресетов, у всех 7 ролей, шкалы целые отсортированные без дублей', () => {
    expect(DESIGN_CODE_PRESETS.length).toBe(6);
    expect(DESIGN_CODE_PRESETS.map((p) => p.id)).toEqual(['strict', 'warm', 'tech', 'pastel', 'contrast', 'premium']);
    for (const p of DESIGN_CODE_PRESETS) {
      expect(p.label.length).toBeGreaterThan(3);
      expect(p.hint.length).toBeGreaterThan(3);
      expect(p.code.colors.map((c) => c.id)).toEqual(DESIGN_CODE_ROLES.map((r) => r.id));
      for (const scale of [p.code.typeScale, p.code.spacing, p.code.radii]) {
        expect(scale.length).toBeGreaterThan(0);
        expect([...new Set(scale)].length).toBe(scale.length);
        expect([...scale].sort((a, b) => a - b)).toEqual(scale);
        for (const n of scale) expect(Number.isInteger(n)).toBe(true);
      }
    }
  });

  it('normalizeDesignCode(preset.code) идемпотентен для каждого пресета', () => {
    for (const p of DESIGN_CODE_PRESETS) {
      expect(normalizeDesignCode(p.code)).toEqual(p.code);
    }
  });

  it('designCodePreset: неизвестный id → strict, по умолчанию strict', () => {
    expect(designCodePreset().name).toBe('Строгий минимализм');
    expect(designCodePreset('такого-нет').name).toBe('Строгий минимализм');
    expect(designCodePreset('tech').name).toBe('Тёмное техно');
  });

  it('designCodePreset возвращает копию: мутация результата не меняет пресет', () => {
    const a = designCodePreset('tech');
    a.colors[0].hex = '#000000';
    a.name = 'хак';
    a.typeScale.push(999);
    a.fonts.heading = 'хак';
    const b = designCodePreset('tech');
    expect(b.colors[0].hex).toBe('#0b0d10');
    expect(b.name).toBe('Тёмное техно');
    expect(b.typeScale).not.toContain(999);
    expect(b.fonts.heading).toBe('Unbounded, system-ui, sans-serif');
  });

  it('шрифтовые опции и веса заполнены', () => {
    expect(DESIGN_CODE_FONT_OPTIONS.heading.some((o) => o.css === 'Manrope, system-ui, sans-serif')).toBe(true);
    expect(DESIGN_CODE_FONT_OPTIONS.body.some((o) => o.css === 'ui-monospace, monospace')).toBe(true);
    expect(DESIGN_CODE_WEIGHTS.map((w) => w.value)).toEqual([400, 500, 600, 700, 800, 900]);
  });
});

// ---------- цветовые функции ----------

describe('colorDistance / nearestColor', () => {
  it('евклидово расстояние по RGB', () => {
    expect(colorDistance('#000000', '#000000')).toBe(0);
    expect(colorDistance('#000000', '#ffffff')).toBeCloseTo(441.67, 1);
    expect(colorDistance('#111111', '#111111')).toBe(0);
    expect(colorDistance('#ff0000', '#00ff00')).toBeCloseTo(Math.sqrt(2 * 255 * 255), 3);
    // не-цвет не ломает расчёт
    expect(Number.isFinite(colorDistance('мусор', '#ffffff'))).toBe(true);
  });

  it('nearestColor находит ближайший цвет палитры, мусор → null', () => {
    const code = designCodePreset('strict');
    const near = nearestColor('#0c0c0c', code);
    expect(near).not.toBeNull();
    expect(near!.id).toBe('text');
    expect(near!.hex).toBe('#0b0b0b');
    expect(near!.distance).toBeCloseTo(Math.sqrt(3), 3);
    expect(nearestColor('#1c40ff', code)!.id).toBe('accent');
    expect(nearestColor('не цвет', code)).toBeNull();
  });
});

// ---------- дефолты из документа ----------

describe('designCodeDefaults', () => {
  it('без кода в документе → строгий пресет', () => {
    expect(designCodeDefaults()).toEqual(designCodePreset('strict'));
    expect(designCodeDefaults(mkDoc([]))).toEqual(designCodePreset('strict'));
  });

  it('с doc.designCode → нормализованный код документа', () => {
    const d = mkDoc([], { designCode: { ...designCodePreset('warm') } as unknown as DesignCode });
    const c = designCodeDefaults(d);
    expect(c.name).toBe('Тёплый редакционный');
    expect(c.colors[0].hex).toBe('#f6f1e9');
  });
});

// ---------- извлечение из доски ----------

function strictBoard(): Document {
  return mkDoc([
    rect('bg1', '#FFFFFF', { w: 1200, h: 800 }),
    rect('bg2', '#FFFFFF'),
    rect('card', '#F5F5F7', { radius: 16 }),
    rect('divider', '#E4E4EA', { stroke: '#E4E4EA', radius: 24 }),
    rect('btn', '#1C40FF', { radius: 8 }),
    rect('badge', '#EDE82B'),
    text('h1', 'Заголовок', { fontSize: 48, fontWeight: 800, fontFamily: 'Manrope, system-ui, sans-serif', fill: '#0B0B0B' }),
    text('p1', 'Текст', { fontSize: 16, fontWeight: 400, fontFamily: 'Golos Text, system-ui, sans-serif', fill: '#0B0B0B' }),
    text('p2', 'Ещё текст', { fontSize: 16, fontWeight: 400, fontFamily: 'Golos Text, system-ui, sans-serif', fill: '#6B6B76' })
  ]);
}

describe('extractDesignCode', () => {
  it('на типичной доске находит цвета ролей, шрифты и веса', () => {
    const c = extractDesignCode(strictBoard());
    const hex = (id: string) => c.colors.find((x) => x.id === id)!.hex;
    expect(hex('bg')).toBe('#ffffff');
    expect(hex('surface')).toBe('#f5f5f7');
    expect(hex('line')).toBe('#e4e4ea');
    expect(hex('text')).toBe('#0b0b0b');
    expect(hex('muted')).toBe('#6b6b76');
    expect(hex('accent')).toBe('#1c40ff');
    expect(hex('accent2')).toBe('#ede82b');
    expect(c.fonts.heading).toBe('Manrope, system-ui, sans-serif');
    expect(c.fonts.body).toBe('Golos Text, system-ui, sans-serif');
    expect(c.weights).toEqual({ heading: 800, body: 400 });
    expect(c.radii).toEqual([0, 8, 16, 24]);
  });

  it('пустая доска → base (равен самому себе после нормализации)', () => {
    expect(extractDesignCode(mkDoc([]))).toEqual(designCodePreset('strict'));
    expect(extractDesignCode(mkDoc([]), designCodePreset('warm'))).toEqual(designCodePreset('warm'));
    expect(extractDesignCode(mkDoc([]), designCodePreset('tech'))).toEqual(designCodePreset('tech'));
  });

  it('доска с одними тёмными цветами → bg из base', () => {
    const d = mkDoc([
      rect('a', '#111111'),
      rect('b', '#222222'),
      text('t', 'Текст', { fontSize: 16, fill: '#333333' })
    ]);
    const c = extractDesignCode(d);
    expect(c.colors.find((x) => x.id === 'bg')!.hex).toBe('#ffffff');
    expect(c.colors.find((x) => x.id === 'text')!.hex).toBe('#111111');
  });

  it('шкала кеглей собирается, если уникальных размеров ≥ 4', () => {
    const d = mkDoc([
      text('a', '1', { fontSize: 12 }),
      text('b', '2', { fontSize: 16 }),
      text('c', '3', { fontSize: 20 }),
      text('d', '4', { fontSize: 24 }),
      text('e', '5', { fontSize: 64 })
    ]);
    expect(extractDesignCode(d).typeScale).toEqual([12, 16, 20, 24, 64]);
  });

  it('радиусы: при ≥ 3 различных добавляется 999 для крупных скруглений', () => {
    const d = mkDoc([
      rect('a', '#FFFFFF', { radius: 8 }),
      rect('b', '#FFFFFF', { radius: 16 }),
      rect('c', '#FFFFFF', { radius: 150 })
    ]);
    expect(extractDesignCode(d).radii).toEqual([8, 16, 999]);
  });

  it('насыщенность тела и заголовка берётся по частоте', () => {
    const d = mkDoc([
      text('h', 'Заг', { fontSize: 40, fontWeight: 700, fontFamily: 'Oswald, sans-serif' }),
      text('p1', 'Текст', { fontSize: 16, fontWeight: 500 }),
      text('p2', 'Текст', { fontSize: 16, fontWeight: 500 }),
      text('p3', 'Текст', { fontSize: 16, fontWeight: 400 })
    ]);
    const c = extractDesignCode(d);
    expect(c.fonts.heading).toBe('Oswald, sans-serif');
    expect(c.fonts.body).toBe('Golos Text, system-ui, sans-serif');
    expect(c.weights).toEqual({ heading: 700, body: 500 });
  });

  it('не мутирует документ', () => {
    const d = strictBoard();
    const before = JSON.stringify(d);
    extractDesignCode(d);
    expect(JSON.stringify(d)).toBe(before);
  });
});

// ---------- приведение доски к коду ----------

describe('applyDesignCode', () => {
  const code = designCodePreset('strict');

  it('сводит solid fill/stroke, #rgb и hex в градиенте', () => {
    const d = mkDoc([
      rect('a', '#e6e6e6', { stroke: '#ddd' }),
      rect('b', '#0000ffcc'),
      rect('c', 'linear-gradient(90deg, #e6e6e6 0%, #ffffff 100%)'),
      rect('d', '#00ff00'),
      rect('e', 'rgba(255,0,0,0.5)')
    ]);
    const res = applyDesignCode(d, code);
    expect(rec(res.doc, 'a').fill).toBe('#e4e4ea');
    expect(rec(res.doc, 'a').stroke).toBe('#e4e4ea');
    // альфа сохраняется
    expect(rec(res.doc, 'b').fill).toBe('#1c40ffcc');
    // hex внутри градиента
    expect(rec(res.doc, 'c').fill).toBe('linear-gradient(90deg, #e4e4ea 0%, #ffffff 100%)');
    // далёкий цвет не трогаем, rgba без hex не трогаем
    expect(rec(res.doc, 'd').fill).toBe('#00ff00');
    expect(rec(res.doc, 'e').fill).toBe('rgba(255,0,0,0.5)');
    expect(res.changed).toBe(3);
    expect(res.log[0]).toContain('обновлено узлов — 3');
    expect(res.log[0]).toContain('цвета: 3');
  });

  it('maxDistance ограничивает замену цветов', () => {
    const d = mkDoc([rect('g', '#00ff00')]);
    expect(applyDesignCode(d, code).changed).toBe(0);
    expect(applyDesignCode(d, code, { maxDistance: 250 }).changed).toBe(1);
  });

  it('текст: шрифты, кегли и веса — заголовок vs текст', () => {
    const d = mkDoc([
      text('h', 'Заголовок', { fontSize: 40, fontWeight: 800, fontFamily: 'Arial' }),
      text('p', 'Текст', { fontSize: 17, fontWeight: 400, fontFamily: 'Arial' }),
      rect('r', '#F5F5F7', { radius: 13 }),
      rect('ok', '#F5F5F7', { radius: 16 })
    ]);
    const res = applyDesignCode(d, code);
    expect(rec(res.doc, 'h').fontFamily).toBe('Manrope, system-ui, sans-serif');
    expect(rec(res.doc, 'h').fontWeight).toBe(800);
    expect(rec(res.doc, 'h').fontSize).toBe(40);
    expect(rec(res.doc, 'p').fontFamily).toBe('Golos Text, system-ui, sans-serif');
    expect(rec(res.doc, 'p').fontWeight).toBe(400);
    expect(rec(res.doc, 'p').fontSize).toBe(16);
    expect(rec(res.doc, 'r').radius).toBe(16);
    expect(rec(res.doc, 'ok').radius).toBe(16);
    expect(res.changed).toBe(3);
    expect(res.log[0]).toContain('шрифты: 2');
    expect(res.log[0]).toContain('радиусы: 1');
  });

  it('вес заголовка 700 приводится к 800, кегль в шкале не трогается', () => {
    const d = mkDoc([text('h', 'Заголовок', { fontSize: 48, fontWeight: 700, fontFamily: 'Manrope, system-ui, sans-serif' })]);
    const res = applyDesignCode(d, code);
    expect(rec(res.doc, 'h').fontWeight).toBe(800);
    expect(rec(res.doc, 'h').fontSize).toBe(48);
    expect(res.changed).toBe(1);
  });

  it('доска уже соответствует: changed 0 и сообщение', () => {
    const d = mkDoc([
      rect('c', '#F5F5F7', { radius: 16 }),
      text('t', 'Текст', { fontSize: 16, fontWeight: 400, fontFamily: 'Golos Text, system-ui, sans-serif' })
    ]);
    const res = applyDesignCode(d, code);
    expect(res.changed).toBe(0);
    expect(res.doc).toBe(d);
    expect(res.log[0]).toContain('изменений нет');
  });

  it('вход не мутируется', () => {
    const d = mkDoc([rect('a', '#e6e6e6', { radius: 13 }), text('p', 'Текст', { fontSize: 17, fontFamily: 'Arial' })]);
    const before = JSON.stringify(d);
    applyDesignCode(d, code);
    expect(JSON.stringify(d)).toBe(before);
  });

  it('target selected: только перечисленные узлы', () => {
    const d = mkDoc([rect('keep', '#e6e6e6'), rect('pick', '#e6e6e6')]);
    const res = applyDesignCode(d, code, { target: 'selected', ids: ['pick'] });
    expect(rec(res.doc, 'keep').fill).toBe('#e6e6e6');
    expect(rec(res.doc, 'pick').fill).toBe('#e4e4ea');
    expect(res.changed).toBe(1);
  });

  it('target selected без ids → без изменений и понятный лог', () => {
    const d = mkDoc([rect('a', '#e6e6e6')]);
    const res = applyDesignCode(d, code, { target: 'selected', ids: [] });
    expect(res.changed).toBe(0);
    expect(res.doc).toBe(d);
    expect(res.log[0]).toContain('Ничего не выделено');
  });

  it('target auto с ids: контейнер и его потомки, остальные не тронуты', () => {
    const d = mkDoc([frame('grp', '#F5F5F7', [rect('inner', '#e6e6e6')]), rect('other', '#e6e6e6')]);
    const res = applyDesignCode(d, code, { ids: ['grp'], target: 'auto' });
    expect(rec(res.doc, 'inner').fill).toBe('#e4e4ea');
    expect(rec(res.doc, 'other').fill).toBe('#e6e6e6');
    expect(res.changed).toBe(1);
  });

  it('target all игнорирует ids', () => {
    const d = mkDoc([frame('grp', '#F5F5F7', [rect('inner', '#e6e6e6')]), rect('other', '#e6e6e6')]);
    const res = applyDesignCode(d, code, { ids: ['other'], target: 'all' });
    expect(rec(res.doc, 'inner').fill).toBe('#e4e4ea');
    expect(rec(res.doc, 'other').fill).toBe('#e4e4ea');
  });

  it('флаги colors/type/radii выключают отдельные виды правок', () => {
    const d = mkDoc([
      rect('r', '#e6e6e6', { radius: 13 }),
      text('t', 'Текст', { fontSize: 17, fontWeight: 500, fontFamily: 'Arial' })
    ]);
    const noColors = applyDesignCode(d, code, { colors: false });
    expect(rec(noColors.doc, 'r').fill).toBe('#e6e6e6');
    expect(rec(noColors.doc, 'r').radius).toBe(16);
    expect(rec(noColors.doc, 't').fontFamily).toBe('Golos Text, system-ui, sans-serif');
    expect(rec(noColors.doc, 't').fontWeight).toBe(400);

    const noType = applyDesignCode(d, code, { type: false, radii: false });
    expect(rec(noType.doc, 't').fontFamily).toBe('Arial');
    expect(rec(noType.doc, 't').fontSize).toBe(17);
    expect(rec(noType.doc, 'r').radius).toBe(13);
    expect(rec(noType.doc, 'r').fill).toBe('#e4e4ea');
  });
});

// ---------- линт ----------

function cleanBoard(): Document {
  return mkDoc([
    rect('bg1', '#FFFFFF', { w: 1200, h: 800 }),
    rect('card', '#F5F5F7', { radius: 16 }),
    rect('bordered', '#F5F5F7', { radius: 0, stroke: '#E4E4EA' }),
    text('h', 'Заголовок', { fontSize: 40, fontWeight: 800, fontFamily: 'Manrope, system-ui, sans-serif', fill: '#0B0B0B' }),
    text('p', 'Текст', { fontSize: 16, fontWeight: 400, fontFamily: 'Golos Text, system-ui, sans-serif', fill: '#0B0B0B' }),
    text('q', 'Подпись', { fontSize: 12, fontWeight: 400, fontFamily: 'Golos Text, system-ui, sans-serif', fill: '#6B6B76' })
  ]);
}

describe('lintDesignCode', () => {
  const code = designCodePreset('strict');

  it('чистая доска, построенная из кода, даёт 0 замечаний', () => {
    expect(lintDesignCode(cleanBoard(), code)).toEqual([]);
  });

  it('цвет вне палитры: предупреждение с ближайшим цветом', () => {
    const d = mkDoc([rect('a', '#333333')]);
    const issues = lintDesignCode(d, code);
    expect(issues.length).toBe(1);
    expect(issues[0]).toMatchObject({
      nodeId: 'a',
      nodeName: 'a',
      kind: 'color',
      severity: 'warn',
      value: '#333333',
      expected: '#0b0b0b'
    });
    expect(issues[0].message).toContain('вне палитры');
    expect(issues[0].message).toContain('#333333');
  });

  it('дубли одного hex в строке и градиент дают одно замечание', () => {
    const d = mkDoc([rect('a', 'linear-gradient(90deg, #333333 0%, #333333 100%)')]);
    const issues = lintDesignCode(d, code).filter((i) => i.kind === 'color');
    expect(issues.length).toBe(1);
  });

  it('цвет в палитре не ругается (hex 3 знака раскрывается)', () => {
    const d = mkDoc([rect('a', '#fff', { stroke: '#e4e4ea' })]);
    expect(lintDesignCode(d, code)).toEqual([]);
  });

  it('шрифт не из дизайн-кода', () => {
    const d = mkDoc([text('t', 'Текст', { fontSize: 16, fontWeight: 400, fontFamily: 'Comic Sans MS, cursive' })]);
    const issues = lintDesignCode(d, code);
    expect(issues.map((i) => i.kind)).toEqual(['font']);
    expect(issues[0].value).toBe('Comic Sans MS');
    expect(issues[0].expected).toBe('Manrope / Golos Text');
    expect(issues[0].message).toContain('Comic Sans MS');
  });

  it('кегль вне шкалы', () => {
    const d = mkDoc([
      text('t', 'Текст', { fontSize: 18, fontWeight: 400, fontFamily: 'Golos Text, system-ui, sans-serif' })
    ]);
    const issues = lintDesignCode(d, code);
    expect(issues.map((i) => i.kind)).toEqual(['size']);
    expect(issues[0].value).toBe('18 px');
    expect(issues[0].expected).toBe('16 px');
    expect(issues[0].message).toContain('вне шкалы');
  });

  it('вес: для заголовка ожидается weights.heading', () => {
    const d = mkDoc([
      text('t', 'Заголовок', { fontSize: 16, fontWeight: 700, fontFamily: 'Golos Text, system-ui, sans-serif' })
    ]);
    const issues = lintDesignCode(d, code).filter((i) => i.kind === 'weight');
    expect(issues.length).toBe(1);
    expect(issues[0].value).toBe('700');
    expect(issues[0].expected).toBe('800');
    expect(issues[0].message).toContain('для заголовков');
  });

  it('вес: для обычного текста ожидается weights.body', () => {
    const d = mkDoc([
      text('t', 'Текст', { fontSize: 16, fontWeight: 300, fontFamily: 'Golos Text, system-ui, sans-serif' })
    ]);
    const issues = lintDesignCode(d, code).filter((i) => i.kind === 'weight');
    expect(issues.length).toBe(1);
    expect(issues[0].expected).toBe('400');
    expect(issues[0].message).toContain('для текста');
  });

  it('радиус вне шкалы', () => {
    const d = mkDoc([rect('r', '#F5F5F7', { radius: 13 })]);
    const issues = lintDesignCode(d, code);
    expect(issues.map((i) => i.kind)).toEqual(['radius']);
    expect(issues[0].value).toBe('13 px');
    expect(issues[0].expected).toBe('16 px');
    expect(issues[0].message).toContain('Радиус');
  });

  it('контраст: светлый текст на белом — ошибка', () => {
    const d = mkDoc([
      text('t', 'Текст', { fontSize: 16, fontWeight: 400, fontFamily: 'Golos Text, system-ui, sans-serif', fill: '#F5F5F7' })
    ]);
    const issues = lintDesignCode(d, code);
    expect(issues.length).toBe(1);
    expect(issues[0]).toMatchObject({ kind: 'contrast', severity: 'error', value: '1.1:1', expected: '≥ 4.5:1' });
    expect(issues[0].message).toContain('Низкий контраст');
  });

  it('контраст: крупный текст (≥24) проходит порог 3:1, обычный — нет', () => {
    const big = mkDoc([
      text('b', 'Крупный', { fontSize: 28, fontWeight: 400, fontFamily: 'Golos Text, system-ui, sans-serif', fill: '#888888' })
    ]);
    expect(lintDesignCode(big, code).filter((i) => i.kind === 'contrast')).toEqual([]);
    const small = mkDoc([
      text('s', 'Мелкий', { fontSize: 16, fontWeight: 400, fontFamily: 'Golos Text, system-ui, sans-serif', fill: '#888888' })
    ]);
    const issues = lintDesignCode(small, code).filter((i) => i.kind === 'contrast');
    expect(issues.length).toBe(1);
    expect(issues[0].expected).toBe('≥ 4.5:1');
  });

  it('контраст: жирный текст 20px считается крупным (порог 3:1)', () => {
    const d = mkDoc([
      text('t', 'Жирный', { fontSize: 20, fontWeight: 700, fontFamily: 'Golos Text, system-ui, sans-serif', fill: '#888888' })
    ]);
    const issues = lintDesignCode(d, code).filter((i) => i.kind === 'contrast');
    expect(issues).toEqual([]);
    const d2 = mkDoc([
      text('t2', 'Обычный', { fontSize: 20, fontWeight: 400, fontFamily: 'Golos Text, system-ui, sans-serif', fill: '#888888' })
    ]);
    expect(lintDesignCode(d2, code).filter((i) => i.kind === 'contrast').length).toBe(1);
  });

  it('контраст: фон берётся у ближайшего фрейма-предка', () => {
    const inside = mkDoc([
      frame('dark', '#0B0B0B', [text('t', 'Текст', { fontSize: 16, fontWeight: 400, fontFamily: 'Golos Text, system-ui, sans-serif', fill: '#FFFFFF' })])
    ]);
    expect(lintDesignCode(inside, code).filter((i) => i.kind === 'contrast')).toEqual([]);
    const outside = mkDoc([
      text('t', 'Текст', { fontSize: 16, fontWeight: 400, fontFamily: 'Golos Text, system-ui, sans-serif', fill: '#FFFFFF' })
    ]);
    expect(lintDesignCode(outside, code).filter((i) => i.kind === 'contrast').length).toBe(1);
  });

  it('контраст: пустой fill считается чёрным', () => {
    const onDark = mkDoc([
      frame('dark', '#0B0B0B', [text('t', 'Текст', { fontSize: 16, fontWeight: 400, fontFamily: 'Golos Text, system-ui, sans-serif', fill: null })])
    ]);
    const issues = lintDesignCode(onDark, code).filter((i) => i.kind === 'contrast');
    expect(issues.length).toBe(1);
    const onLight = mkDoc([
      text('t', 'Текст', { fontSize: 16, fontWeight: 400, fontFamily: 'Golos Text, system-ui, sans-serif', fill: null })
    ]);
    expect(lintDesignCode(onLight, code).filter((i) => i.kind === 'contrast')).toEqual([]);
  });

  it('порядок проверок внутри узла: color → font → size → weight → contrast', () => {
    const d = mkDoc([
      frame('f', '#F5F5F7', [
        text('t', 'Текст', { fontSize: 18, fontWeight: 300, fontFamily: 'Arial', fill: '#F5F5F7' })
      ])
    ]);
    const kinds = lintDesignCode(d, code)
      .filter((i) => i.nodeId === 't')
      .map((i) => i.kind);
    expect(kinds).toEqual(['font', 'size', 'weight', 'contrast']);
  });

  it('возвращает новый массив и не мутирует документ', () => {
    const d = mkDoc([rect('a', '#333333')]);
    const before = JSON.stringify(d);
    const a = lintDesignCode(d, code);
    const b = lintDesignCode(d, code);
    expect(a).not.toBe(b);
    expect(JSON.stringify(d)).toBe(before);
  });
});

// ---------- исправление ----------

describe('fixDesignCode', () => {
  const code = designCodePreset('strict');

  it('уменьшает число нарушений', () => {
    const d = mkDoc([
      rect('r', '#333333', { radius: 13 }),
      text('t', 'Заголовок', { fontSize: 17, fontWeight: 700, fontFamily: 'Arial' })
    ]);
    const before = lintDesignCode(d, code).length;
    expect(before).toBeGreaterThan(3);
    const res = fixDesignCode(d, code);
    expect(res.fixed).toBeGreaterThan(0);
    expect(res.remaining).toBeLessThan(before);
    expect(res.remaining).toBe(0);
    expect(res.log[0]).toContain('исправлено');
    expect(rec(res.doc, 'r').fill).toBe('#0b0b0b');
    expect(rec(res.doc, 'r').radius).toBe(16);
    expect(rec(res.doc, 't').fontFamily).toBe('Manrope, system-ui, sans-serif');
    expect(rec(res.doc, 't').fontWeight).toBe(800);
    expect(rec(res.doc, 't').fontSize).toBe(16);
  });

  it('контраст не правится автоматически — остаётся и попадает в лог', () => {
    const d = mkDoc([
      text('t', 'Текст', { fontSize: 16, fontWeight: 400, fontFamily: 'Golos Text, system-ui, sans-serif', fill: '#F5F5F7' })
    ]);
    const res = fixDesignCode(d, code);
    expect(res.fixed).toBe(0);
    expect(res.remaining).toBe(1);
    expect(res.log.length).toBe(2);
    expect(res.log[1]).toContain('Контраст');
  });
});

// ---------- экспорт ----------

describe('экспорт токенов', () => {
  const code = designCodePreset('strict');

  it('designCodeCss содержит переменные цветов, шрифтов, шкал и теней', () => {
    const css = designCodeCss(code);
    expect(css.startsWith(':root {')).toBe(true);
    expect(css.trimEnd().endsWith('}')).toBe(true);
    expect(css.endsWith('}\n')).toBe(true);
    for (const part of [
      '--dc-bg:',
      '--dc-surface:',
      '--dc-text:',
      '--dc-muted:',
      '--dc-line:',
      '--dc-accent:',
      '--dc-accent2:',
      '--dc-font-heading:',
      '--dc-font-body:',
      '--dc-weight-heading: 800;',
      '--dc-weight-body: 400;',
      '--dc-text-16: 16px;',
      '--dc-space-8: 8px;',
      '--dc-radius-8: 8px;',
      '--dc-shadow-0:',
      '--dc-shadow-2:'
    ]) {
      expect(css).toContain(part);
    }
    expect(css).not.toContain('--dc-shadow-3:');
  });

  it('designCodeCss детерминирован', () => {
    expect(designCodeCss(code)).toBe(designCodeCss(designCodePreset('strict')));
    expect(designCodeCss(code)).not.toBe(designCodeCss(designCodePreset('tech')));
  });

  it('designCodeJson парсится и содержит все ключи', () => {
    const json = designCodeJson(code);
    expect(json.endsWith('\n')).toBe(true);
    const obj = JSON.parse(json) as Record<string, unknown>;
    expect(Object.keys(obj).sort()).toEqual(
      ['colors', 'fonts', 'name', 'radii', 'shadows', 'spacing', 'typeScale', 'weights'].sort()
    );
    const colors = obj.colors as Record<string, string>;
    expect(Object.keys(colors)).toEqual(['bg', 'surface', 'text', 'muted', 'line', 'accent', 'accent2']);
    expect(colors.bg).toBe('#ffffff');
    expect(obj.typeScale).toEqual([12, 14, 16, 20, 24, 32, 40, 48, 64]);
    expect((obj.weights as Record<string, number>).heading).toBe(800);
    expect((obj.shadows as unknown[]).length).toBe(3);
  });

  it('designCodeSummary даёт короткие строки', () => {
    const lines = designCodeSummary(code);
    expect(lines).toEqual([
      'Палитра: 7 цветов · шрифты: Manrope / Golos Text',
      'Кегли: 12, 14, 16, 20, 24, 32, 40, 48, 64 px',
      'Отступы: 4, 8, 12, 16, 24, 32, 48, 64 px',
      'Радиусы: 0, 8, 16, 24, 999 px',
      'Тени: 3'
    ]);
  });
});

// ---------- setDesignCode и шаг плагина ----------

describe('setDesignCode', () => {
  it('возвращает новый документ с нормализованным кодом', () => {
    const d = mkDoc([]);
    const next = setDesignCode(d, {
      name: 'Х',
      colors: [],
      fonts: { heading: '', body: '' },
      weights: { heading: 300, body: 999 },
      typeScale: [],
      spacing: [],
      radii: [],
      shadows: []
    });
    expect(next).not.toBe(d);
    expect(d.designCode).toBeUndefined();
    expect(next.designCode!.name).toBe('Х');
    expect(next.designCode!.colors.length).toBe(7);
    expect(next.designCode!.weights).toEqual({ heading: 300, body: 900 });
    expect(next.designCode!.typeScale).toEqual([12, 14, 16, 20, 24, 32, 40, 48, 64]);
  });
});

describe('applyDesignCodeStep', () => {
  it('apply: сохраняет код и приводит доску к выбранному пресету', () => {
    const d = mkDoc([rect('r', '#e6e6e6')]);
    const res = applyDesignCodeStep(d, { preset: 'tech', action: 'apply' });
    expect(res.doc.designCode!.name).toBe('Тёмное техно');
    expect(res.doc.designCode!.colors[0].hex).toBe('#0b0d10');
    expect(rec(res.doc, 'r').fill).toBe('#f4f6fa');
    expect(res.log.join(' ')).toContain('сохранён');
    expect(res.log.join(' ')).toContain('обновлено узлов');
  });

  it('save: только сохраняет код, узлы не трогает', () => {
    const d = mkDoc([rect('r', '#e6e6e6')]);
    const res = applyDesignCodeStep(d, { preset: 'warm', action: 'save' });
    expect(res.doc.designCode!.name).toBe('Тёплый редакционный');
    expect(rec(res.doc, 'r').fill).toBe('#e6e6e6');
    expect(res.log[0]).toContain('сохранён');
  });

  it('extract: собирает код из доски', () => {
    const d = mkDoc([
      rect('bg', '#FFFFFF'),
      rect('acc', '#00AA55'),
      text('t', 'Текст', { fontSize: 16, fill: '#111111' })
    ]);
    const res = applyDesignCodeStep(d, { preset: 'strict', action: 'extract' });
    const code = res.doc.designCode!;
    expect(code.colors.find((c) => c.id === 'bg')!.hex).toBe('#ffffff');
    expect(code.colors.find((c) => c.id === 'accent')!.hex).toBe('#00aa55');
    expect(res.log[0]).toContain('собран из доски');
  });

  it('fix: исправляет нарушения и сохраняет код', () => {
    const d = mkDoc([rect('r', '#333333', { radius: 13 })]);
    const res = applyDesignCodeStep(d, { preset: 'strict', action: 'fix' });
    expect(res.doc.designCode!.name).toBe('Строгий минимализм');
    expect(rec(res.doc, 'r').fill).toBe('#0b0b0b');
    expect(rec(res.doc, 'r').radius).toBe(16);
    expect(res.log[0]).toContain('исправлено');
  });

  it('name переопределяет имя кода', () => {
    const d = mkDoc([]);
    const res = applyDesignCodeStep(d, { preset: 'strict', action: 'save', name: '  Моя система  ' });
    expect(res.doc.designCode!.name).toBe('Моя система');
  });

  it('snap_* false отключают правки (boolean и строка)', () => {
    const d = mkDoc([
      rect('r', '#e6e6e6', { radius: 13 }),
      text('t', 'Текст', { fontSize: 17, fontWeight: 400, fontFamily: 'Arial' })
    ]);
    const off = applyDesignCodeStep(d, {
      preset: 'strict',
      action: 'apply',
      snap_colors: false,
      snap_type: false,
      snap_radius: false
    });
    expect(rec(off.doc, 'r').fill).toBe('#e6e6e6');
    expect(rec(off.doc, 'r').radius).toBe(13);
    expect(rec(off.doc, 't').fontFamily).toBe('Arial');
    expect(off.doc.designCode!.name).toBe('Строгий минимализм');

    const partial = applyDesignCodeStep(d, { preset: 'strict', action: 'apply', snap_colors: 'false' });
    expect(rec(partial.doc, 'r').fill).toBe('#e6e6e6');
    expect(rec(partial.doc, 'r').radius).toBe(16);
  });

  it('target selected учитывает переданные ids, пустые — ничего не меняет', () => {
    const d = mkDoc([rect('keep', '#e6e6e6'), rect('pick', '#e6e6e6')]);
    const one = applyDesignCodeStep(d, { preset: 'strict', action: 'apply', target: 'selected' }, ['pick']);
    expect(rec(one.doc, 'keep').fill).toBe('#e6e6e6');
    expect(rec(one.doc, 'pick').fill).toBe('#e4e4ea');
    const none = applyDesignCodeStep(d, { preset: 'strict', action: 'apply', target: 'selected' });
    expect(rec(none.doc, 'pick').fill).toBe('#e6e6e6');
    expect(none.log.join(' ')).toContain('Ничего не выделено');
    expect(none.doc.designCode!.name).toBe('Строгий минимализм');
  });

  it('preset auto: берёт код из документа, иначе строгий', () => {
    const d = mkDoc([rect('r', '#e6e6e6')]);
    const noCode = applyDesignCodeStep(d, { preset: 'auto', action: 'save' });
    expect(noCode.doc.designCode!.name).toBe('Строгий минимализм');
    const withWarm = setDesignCode(d, designCodePreset('warm'));
    const fromDoc = applyDesignCodeStep(withWarm, { preset: 'auto', action: 'save' });
    expect(fromDoc.doc.designCode!.name).toBe('Тёплый редакционный');
    expect(fromDoc.doc.designCode!.colors[0].hex).toBe('#f6f1e9');
  });

  it('мусорный шаг не бросает исключение', () => {
    const d = mkDoc([rect('r', '#F5F5F7')]);
    expect(() => applyDesignCodeStep(d, {})).not.toThrow();
    const res = applyDesignCodeStep(d, null as unknown as Record<string, unknown>);
    expect(res.doc.designCode!.name).toBe('Строгий минимализм');
    expect(res.doc).not.toBe(d);
    expect(d.designCode).toBeUndefined();
  });
});

// ---------- плагин ----------

describe('плагин plug_design_code', () => {
  const plugin = DESIGN_CODE_PLUGINS[0];

  it('данные плагина', () => {
    expect(DESIGN_CODE_PLUGINS.length).toBe(1);
    expect(plugin.id).toBe('plug_design_code');
    expect(plugin.name).toBe('Дизайн-код');
    expect(plugin.author).toBe('builtin');
    expect(plugin.version).toBe(1);
    expect(plugin.icon.kind).toBe('emoji');
    expect(plugin.description.length).toBeGreaterThan(60);
    expect(plugin.sheetHint).toContain('Дизайн-код');
    expect(plugin.finish).toContain('tokens.css');
    expect(plugin.tags.length).toBe(6);
  });

  it('7 параметров с ожидаемыми id и значениями по умолчанию', () => {
    const ids = plugin.params!.map((p) => p.id);
    expect(ids).toEqual(['preset', 'action', 'name', 'snap_colors', 'snap_type', 'snap_radius', 'target']);
    const byId = new Map(plugin.params!.map((p) => [p.id, p]));
    expect(byId.get('preset')!.default).toBe('strict');
    expect(byId.get('preset')!.options!.map((o) => o.value)).toEqual([
      'auto',
      'strict',
      'warm',
      'tech',
      'pastel',
      'contrast',
      'premium'
    ]);
    expect(byId.get('action')!.default).toBe('apply');
    expect(byId.get('action')!.options!.map((o) => o.value)).toEqual(['apply', 'save', 'extract', 'fix']);
    expect(byId.get('target')!.default).toBe('auto');
    expect(byId.get('target')!.options!.map((o) => o.value)).toEqual(['auto', 'selected', 'all']);
    expect(byId.get('snap_colors')!.default).toBe(true);
    expect(byId.get('snap_type')!.default).toBe(true);
    expect(byId.get('snap_radius')!.default).toBe(true);
    expect(byId.get('snap_colors')!.type).toBe('toggle');
  });

  it('sanitizeParams сохраняет 7 параметров, sanitizePresets — 6 пресетов', () => {
    const params = sanitizeParams(plugin.params);
    expect(params.length).toBe(7);
    expect(params.map((p) => p.id)).toEqual(plugin.params!.map((p) => p.id));
    const presets = sanitizePresets(plugin.presets, params);
    expect(presets.length).toBe(6);
    expect(presets.map((p) => p.id)).toEqual(['strict', 'warm', 'tech', 'pastel', 'contrast', 'premium']);
    for (const p of presets) {
      expect(p.values.preset).toBe(p.id);
      expect(p.values.action).toBe('apply');
      expect(p.values.snap_colors).toBe(true);
      expect('target' in p.values).toBe(false);
    }
  });

  it('resolvePluginOps с preset tech даёт шаг generate kind design_code', () => {
    const ops = resolvePluginOps(plugin, { preset: 'tech' });
    expect(ops.length).toBe(1);
    const op = ops[0] as Record<string, unknown>;
    expect(op.op).toBe('generate');
    expect(op.kind).toBe('design_code');
    expect(op.preset).toBe('tech');
    expect(op.action).toBe('apply');
    expect(op.snap_colors).toBe(true);
    expect(op.snap_type).toBe(true);
    expect(op.snap_radius).toBe(true);
    expect(op.target).toBe('auto');
    expect(op.name).toBe('');
  });

  it('resolvePluginOps без настроек берёт строгий пресет, overrides применяются', () => {
    const def = resolvePluginOps(plugin)[0] as Record<string, unknown>;
    expect(def.preset).toBe('strict');
    expect(def.action).toBe('apply');
    const ops = resolvePluginOps(plugin, { preset: 'pastel', action: 'fix', snap_colors: false, target: 'all' });
    const op = ops[0] as Record<string, unknown>;
    expect(op.preset).toBe('pastel');
    expect(op.action).toBe('fix');
    expect(op.snap_colors).toBe(false);
    expect(op.target).toBe('all');
  });
});
