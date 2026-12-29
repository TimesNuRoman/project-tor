import { describe, expect, it } from 'vitest';
import {
  ANIM_DIRS,
  ANIM_EASES,
  ANIM_EFFECTS,
  applyAnimStep,
  applyAnimation,
  animatedNodes,
  clearAnimation,
  describeAnim,
  hasAnimation,
  normalizeAnim,
  strokeLength,
  totalDuration,
  type NodeAnim
} from '../src/animation';
import { ANIM_PLUGINS } from '../src/plugins-data-anim';
import { pluginValues, resolvePluginOps, sanitizeParams, sanitizePresets } from '../src/plugins';
import type { Document, SceneNode } from '../src/types';

function base(id: string, type: string, extra: Record<string, unknown> = {}): SceneNode {
  return {
    id,
    type,
    name: id,
    x: 10,
    y: 20,
    w: 100,
    h: 50,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    fill: '#222222',
    stroke: null,
    strokeWidth: 1,
    radius: 0,
    ...extra
  } as unknown as SceneNode;
}

function rect(id: string, extra: Record<string, unknown> = {}): SceneNode {
  return base(id, 'rect', extra);
}

/** Документ: два верхних прямоугольника и группа с вложенным прямоугольником. */
function makeDoc(): Document {
  const group = base('g1', 'group', { children: [rect('c1')] });
  return {
    version: 1,
    size: { w: 1200, h: 800 },
    background: '#FFFFFF',
    nodes: [rect('a'), rect('b'), group]
  };
}

function allNodes(doc: Document): SceneNode[] {
  const out: SceneNode[] = [];
  const walk = (list: SceneNode[]): void => {
    for (const n of list) {
      out.push(n);
      const ch = (n as { children?: SceneNode[] }).children;
      if (Array.isArray(ch)) walk(ch);
    }
  };
  walk(doc.nodes);
  return out;
}

function byId(doc: Document, id: string): SceneNode {
  const n = allNodes(doc).find((x) => x.id === id);
  if (!n) throw new Error('нет узла ' + id);
  return n;
}

function animOf(n: SceneNode): NodeAnim | undefined {
  return (n as unknown as { anim?: NodeAnim }).anim;
}

function deepFreeze<T>(v: T): T {
  if (v && typeof v === 'object') {
    Object.freeze(v);
    for (const k of Object.keys(v as Record<string, unknown>)) {
      deepFreeze((v as Record<string, unknown>)[k]);
    }
  }
  return v;
}

const plugin = ANIM_PLUGINS.find((p) => p.id === 'plug_anim')!;

describe('справочники анимации', () => {
  it('13 эффектов, 6 плавностей, 4 направления без дублей', () => {
    expect(ANIM_EFFECTS.length).toBe(13);
    expect(new Set(ANIM_EFFECTS.map((e) => e.id)).size).toBe(13);
    expect(ANIM_EASES.length).toBe(6);
    expect(ANIM_DIRS.length).toBe(4);
    expect(ANIM_DIRS.map((d) => d.id)).toEqual(['up', 'down', 'left', 'right']);
    expect(ANIM_EASES.find((e) => e.id === 'back')!.css).toBe('cubic-bezier(0.34, 1.56, 0.64, 1)');
    for (const e of ANIM_EFFECTS) {
      expect(e.label.length).toBeGreaterThan(0);
      expect(e.hint.length).toBeGreaterThan(0);
    }
  });
});

describe('normalizeAnim', () => {
  it('slide по умолчанию: только релевантные поля', () => {
    const a = normalizeAnim(undefined);
    expect(a).toEqual({
      effect: 'slide',
      duration: 800,
      delay: 0,
      ease: 'ease-out',
      loop: false,
      direction: 'up',
      distance: 48
    });
    expect(Object.keys(a).sort()).toEqual(['delay', 'direction', 'distance', 'duration', 'ease', 'effect', 'loop']);
  });

  it('дефолты каждого эффекта', () => {
    expect(normalizeAnim({ effect: 'fade' })).toEqual({
      effect: 'fade',
      duration: 700,
      delay: 0,
      ease: 'ease-out',
      loop: false
    });
    expect(normalizeAnim({ effect: 'zoom' })).toMatchObject({ duration: 800, ease: 'back', scale: 0.6, loop: false });
    expect(normalizeAnim({ effect: 'rotate' })).toMatchObject({ duration: 900, ease: 'back', rotate: -90 });
    expect(normalizeAnim({ effect: 'pop' })).toMatchObject({ duration: 700, ease: 'back', scale: 0.4 });
    expect(normalizeAnim({ effect: 'pulse' })).toMatchObject({ duration: 1200, ease: 'ease-in-out', loop: true, scale: 1.08 });
    expect(normalizeAnim({ effect: 'float' })).toMatchObject({ duration: 2400, ease: 'ease-in-out', loop: true, amount: 14 });
    expect(normalizeAnim({ effect: 'spin' })).toMatchObject({ duration: 3000, ease: 'linear', loop: true });
    expect(normalizeAnim({ effect: 'shake' })).toMatchObject({ duration: 600, ease: 'ease-in-out', loop: true, amount: 10 });
    expect(normalizeAnim({ effect: 'draw' })).toMatchObject({ duration: 1400, ease: 'ease-in-out', loop: false });
    expect(normalizeAnim({ effect: 'reveal' })).toMatchObject({ duration: 900, direction: 'right', loop: false });
    expect(normalizeAnim({ effect: 'typewriter' })).toMatchObject({ duration: 1200, ease: 'linear', loop: false });
    expect(normalizeAnim({ effect: 'cascade' })).toMatchObject({
      duration: 900,
      direction: 'up',
      distance: 32,
      stagger: 120,
      loop: false
    });
  });

  it('неизвестный эффект → fallbackEffect, иначе slide', () => {
    expect(normalizeAnim({ effect: 'bogus' })).toMatchObject({ effect: 'slide' });
    expect(normalizeAnim({ effect: 'bogus' }, 'zoom')).toMatchObject({ effect: 'zoom', ease: 'back', scale: 0.6 });
    expect(normalizeAnim({ effect: 42 }, 'fade')).toMatchObject({ effect: 'fade', duration: 700 });
    expect(normalizeAnim({ effect: 'bogus' }, 'bogus' as never)).toMatchObject({ effect: 'slide' });
  });

  it('неизвестный ease → ease-out; отсутствующий — дефолт эффекта', () => {
    expect(normalizeAnim({ effect: 'fade', ease: 'bounce' })).toMatchObject({ ease: 'ease-out' });
    expect(normalizeAnim({ effect: 'zoom' })).toMatchObject({ ease: 'back' });
    expect(normalizeAnim({ effect: 'spin' })).toMatchObject({ ease: 'linear' });
    expect(normalizeAnim({ effect: 'fade', ease: 'linear' })).toMatchObject({ ease: 'linear' });
  });

  it('неизвестное направление: up, для reveal — right', () => {
    expect(normalizeAnim({ effect: 'slide', direction: 'bogus' })).toMatchObject({ direction: 'up' });
    expect(normalizeAnim({ effect: 'slide', direction: 'left' })).toMatchObject({ direction: 'left' });
    expect(normalizeAnim({ effect: 'reveal', direction: 'bogus' })).toMatchObject({ direction: 'right' });
    expect(normalizeAnim({ effect: 'reveal', direction: 'down' })).toMatchObject({ direction: 'down' });
    expect(normalizeAnim({ effect: 'cascade', direction: 'right' })).toMatchObject({ direction: 'right' });
  });

  it('числа зажимаются в границы, строки-числа приводятся', () => {
    expect(normalizeAnim({ effect: 'fade', duration: 5 }).duration).toBe(100);
    expect(normalizeAnim({ effect: 'fade', duration: 999999 }).duration).toBe(20000);
    expect(normalizeAnim({ effect: 'fade', duration: '1200' }).duration).toBe(1200);
    expect(normalizeAnim({ effect: 'fade', delay: -50 }).delay).toBe(0);
    expect(normalizeAnim({ effect: 'fade', delay: 1e9 }).delay).toBe(60000);
    expect(normalizeAnim({ effect: 'slide', distance: -10 }).distance).toBe(0);
    expect(normalizeAnim({ effect: 'slide', distance: 1e6 }).distance).toBe(4000);
    expect(normalizeAnim({ effect: 'cascade', stagger: 9999 }).stagger).toBe(2000);
    expect(normalizeAnim({ effect: 'rotate', rotate: -5000 }).rotate).toBe(-1080);
    expect(normalizeAnim({ effect: 'rotate', rotate: 5000 }).rotate).toBe(1080);
    expect(normalizeAnim({ effect: 'float', amount: 999 }).amount).toBe(400);
    expect(normalizeAnim({ effect: 'shake', amount: -3 }).amount).toBe(0);
  });

  it('NaN, ±Infinity, мусорные строки → дефолты', () => {
    const a = normalizeAnim({
      effect: 'slide',
      duration: NaN,
      delay: Infinity,
      distance: -Infinity,
      ease: 'nope',
      direction: 'nope'
    });
    expect(a).toEqual({
      effect: 'slide',
      duration: 800,
      delay: 0,
      ease: 'ease-out',
      loop: false,
      direction: 'up',
      distance: 48
    });
    expect(normalizeAnim({ effect: 'fade', duration: 'abc' }).duration).toBe(700);
    expect(normalizeAnim({ effect: 'fade', duration: '  ' as unknown as number }).duration).toBe(700);
    expect(normalizeAnim({ effect: 'fade', duration: null }).duration).toBe(700);
    expect(normalizeAnim({ effect: 'fade', duration: true }).duration).toBe(700);
  });

  it('loop: дефолт эффекта, true/"true" включают, иначе выключают', () => {
    expect(normalizeAnim({ effect: 'pulse' }).loop).toBe(true);
    expect(normalizeAnim({ effect: 'pulse', loop: false }).loop).toBe(false);
    expect(normalizeAnim({ effect: 'pulse', loop: 'false' }).loop).toBe(false);
    expect(normalizeAnim({ effect: 'fade', loop: true }).loop).toBe(true);
    expect(normalizeAnim({ effect: 'fade', loop: 'true' }).loop).toBe(true);
    expect(normalizeAnim({ effect: 'fade', loop: 1 }).loop).toBe(false);
    expect(typeof normalizeAnim({ effect: 'fade' }).loop).toBe('boolean');
  });

  it('границы масштаба: zoom/pop 0..4, pulse 1..3', () => {
    expect(normalizeAnim({ effect: 'zoom', scale: -1 }).scale).toBe(0);
    expect(normalizeAnim({ effect: 'zoom', scale: 99 }).scale).toBe(4);
    expect(normalizeAnim({ effect: 'pop', scale: 0.2 }).scale).toBe(0.2);
    expect(normalizeAnim({ effect: 'pulse', scale: 0.5 }).scale).toBe(1);
    expect(normalizeAnim({ effect: 'pulse', scale: 99 }).scale).toBe(3);
  });

  it('лишние поля эффекта отбрасываются', () => {
    const a = normalizeAnim({
      effect: 'fade',
      distance: 100,
      scale: 2,
      direction: 'left',
      rotate: 45,
      amount: 5,
      stagger: 50
    });
    expect(Object.keys(a).sort()).toEqual(['delay', 'duration', 'ease', 'effect', 'loop']);
    const p = normalizeAnim({ effect: 'pulse', direction: 'left', rotate: 20, amount: 5 });
    expect(Object.keys(p).sort()).toEqual(['delay', 'duration', 'ease', 'effect', 'loop', 'scale']);
    const r = normalizeAnim({ effect: 'rotate', scale: 2, distance: 10 });
    expect(Object.keys(r).sort()).toEqual(['delay', 'duration', 'ease', 'effect', 'loop', 'rotate']);
    const f = normalizeAnim({ effect: 'float', scale: 2 });
    expect(Object.keys(f).sort()).toEqual(['amount', 'delay', 'duration', 'ease', 'effect', 'loop']);
  });

  it('не мутирует вход и переживает не-объекты', () => {
    const raw = deepFreeze({ effect: 'slide', duration: 500, distance: 20, junk: true });
    const before = JSON.stringify(raw);
    const a = normalizeAnim(raw);
    expect(JSON.stringify(raw)).toBe(before);
    expect(a).not.toBe(raw);
    expect(normalizeAnim(null)).toMatchObject({ effect: 'slide' });
    expect(normalizeAnim('slide')).toMatchObject({ effect: 'slide' });
    expect(normalizeAnim(42)).toMatchObject({ effect: 'slide' });
    expect(normalizeAnim([])).toMatchObject({ effect: 'slide' });
  });
});

describe('applyAnimation', () => {
  it('auto без ids анимирует все верхние узлы, вложенные не трогает', () => {
    const doc = makeDoc();
    const res = applyAnimation(doc, { effect: 'fade', target: 'auto' });
    expect(res.affected).toEqual(['a', 'b', 'g1']);
    expect(animOf(byId(res.doc, 'a'))).toMatchObject({ effect: 'fade', duration: 700, delay: 0 });
    expect(animOf(byId(res.doc, 'b'))).toMatchObject({ effect: 'fade' });
    expect(animOf(byId(res.doc, 'g1'))).toMatchObject({ effect: 'fade' });
    expect(animOf(byId(res.doc, 'c1'))).toBeUndefined();
    expect(res.log).toEqual(['Анимация «Появление» · 3 объекта']);
  });

  it('selected без ids ничего не делает и возвращает предупреждение', () => {
    const doc = makeDoc();
    const res = applyAnimation(doc, { effect: 'fade', target: 'selected', ids: [] });
    expect(res.doc).toBe(doc);
    expect(res.affected).toEqual([]);
    expect(res.log).toEqual(['Ничего не выделено — выбери объект на доске.']);
  });

  it('all анимирует все верхние даже при переданных ids', () => {
    const doc = makeDoc();
    const res = applyAnimation(doc, { effect: 'zoom', target: 'all', ids: ['c1'] });
    expect(res.affected).toEqual(['a', 'b', 'g1']);
    expect(animOf(byId(res.doc, 'c1'))).toBeUndefined();
    expect(animOf(byId(res.doc, 'a'))).toMatchObject({ effect: 'zoom', scale: 0.6, ease: 'back' });
  });

  it('ids находит вложенные узлы и не реагирует на несуществующие', () => {
    const doc = makeDoc();
    const res = applyAnimation(doc, { effect: 'spin', target: 'auto', ids: ['c1', 'nope', 'c1'] });
    expect(res.affected).toEqual(['c1']);
    expect(animOf(byId(res.doc, 'c1'))).toMatchObject({ effect: 'spin', duration: 3000, loop: true });
    expect(hasAnimation(res.doc)).toBe(true);
  });

  it('stagger сдвигает задержку по порядку выбора', () => {
    const doc = makeDoc();
    const res = applyAnimation(doc, { effect: 'fade', target: 'auto', ids: ['a', 'b'], delay: 100, stagger: 150 });
    expect(animOf(byId(res.doc, 'a'))!.delay).toBe(100);
    expect(animOf(byId(res.doc, 'b'))!.delay).toBe(250);
    expect(res.log[0]).toContain('2 объекта');
  });

  it('cascade без stagger берёт 120 мс, сохраняет stagger и distance в anim', () => {
    const doc = makeDoc();
    const res = applyAnimation(doc, { effect: 'cascade', target: 'all' });
    const a = animOf(byId(res.doc, 'a'))!;
    const b = animOf(byId(res.doc, 'b'))!;
    const g = animOf(byId(res.doc, 'g1'))!;
    expect(a).toMatchObject({ effect: 'cascade', delay: 0, stagger: 120, distance: 32, direction: 'up' });
    expect(b.delay).toBe(120);
    expect(g.delay).toBe(240);
    expect(res.log).toEqual(['Анимация «Каскад» · 3 объекта']);
  });

  it('effect none снимает анимацию у целей', () => {
    const doc = makeDoc();
    const applied = applyAnimation(doc, { effect: 'slide' }).doc;
    const res = applyAnimation(applied, { effect: 'none', ids: ['a'] });
    expect(animOf(byId(res.doc, 'a'))).toBeUndefined();
    expect(animOf(byId(res.doc, 'b'))).toBeDefined();
    expect(res.log).toEqual(['Анимация снята: 1.']);
    const cleared = applyAnimation(applied, { effect: 'clear', target: 'all' });
    expect(hasAnimation(cleared.doc)).toBe(false);
    expect(cleared.log).toEqual(['Анимация снята: 3.']);
  });

  it('не мутирует вход и не трогает геометрию узла', () => {
    const doc = makeDoc();
    deepFreeze(doc);
    const before = JSON.stringify(doc);
    const res = applyAnimation(doc, { effect: 'slide', duration: 500, distance: 80 });
    expect(JSON.stringify(doc)).toBe(before);
    expect(res.doc).not.toBe(doc);
    const a = byId(res.doc, 'a');
    expect(a.x).toBe(10);
    expect(a.y).toBe(20);
    expect(a.rotation).toBe(0);
    expect(a.opacity).toBe(1);
    expect(animOf(a)).toMatchObject({ effect: 'slide', duration: 500, distance: 80 });
  });

  it('пустой документ — ничего не анимирует', () => {
    const doc: Document = { version: 1, size: { w: 100, h: 100 }, background: '#fff', nodes: [] };
    const res = applyAnimation(doc, { effect: 'fade' });
    expect(res.doc).toBe(doc);
    expect(res.affected).toEqual([]);
    expect(res.log.length).toBe(1);
  });
});

describe('clearAnimation', () => {
  it('без ids снимает со всех узлов дерева, с ids — только с указанных', () => {
    const doc = makeDoc();
    const all = applyAnimation(doc, { effect: 'fade', target: 'all' }).doc;
    const nested = applyAnimation(all, { effect: 'pulse', ids: ['c1'] }).doc;
    expect(hasAnimation(nested)).toBe(true);

    const one = clearAnimation(nested, ['c1']);
    expect(animOf(byId(one, 'c1'))).toBeUndefined();
    expect(animOf(byId(one, 'a'))).toBeDefined();
    expect(one).not.toBe(nested);

    const none = clearAnimation(nested);
    expect(animatedNodes(none)).toEqual([]);
    expect(hasAnimation(none)).toBe(false);
    // вход не изменился
    expect(animOf(byId(nested, 'a'))).toBeDefined();
    expect(animOf(byId(nested, 'c1'))).toBeDefined();
  });
});

describe('applyAnimStep', () => {
  const docWith = (): Document => ({
    version: 1,
    size: { w: 600, h: 400 },
    background: '#fff',
    nodes: [rect('n1'), rect('n2'), rect('n3')]
  });

  it('читает все поля шага', () => {
    const res = applyAnimStep(
      docWith(),
      {
        effect: 'slide',
        duration: '500',
        delay: '200',
        ease: 'back',
        loop: 'true',
        direction: 'left',
        distance: '120',
        scale: 0.7,
        rotate: 45,
        amount: 20,
        stagger: 50,
        target: 'auto'
      },
      ['n1', 'n3']
    );
    expect(animOf(byId(res.doc, 'n1'))).toEqual({
      effect: 'slide',
      duration: 500,
      delay: 200,
      ease: 'back',
      loop: true,
      direction: 'left',
      distance: 120
    });
    expect(animOf(byId(res.doc, 'n3'))!.delay).toBe(250);
    expect(animOf(byId(res.doc, 'n2'))).toBeUndefined();
  });

  it('target all игнорирует ids, effect none снимает', () => {
    const base = applyAnimStep(docWith(), { effect: 'fade', target: 'all' }, []).doc;
    expect(animatedNodes(base).length).toBe(3);
    const off = applyAnimStep(base, { effect: 'none', target: 'auto' }, ['n2']);
    expect(animOf(byId(off.doc, 'n2'))).toBeUndefined();
    expect(animatedNodes(off.doc).length).toBe(2);
    expect(off.log).toEqual(['Анимация снята: 1.']);
  });

  it('не ломается на мусоре в шаге', () => {
    const res = applyAnimStep(docWith(), { effect: 123, duration: NaN, target: 7 } as Record<string, unknown>, ['n1']);
    expect(animOf(byId(res.doc, 'n1'))).toMatchObject({ effect: 'slide', duration: 800 });
  });
});

describe('totalDuration', () => {
  it('0 без анимаций', () => {
    expect(totalDuration(makeDoc())).toBe(0);
  });

  it('максимум delay + duration, целое число', () => {
    let doc = makeDoc();
    doc = applyAnimation(doc, { effect: 'fade', duration: 700, delay: 100, ids: ['a'] }).doc;
    expect(totalDuration(doc)).toBe(800);
    doc = applyAnimation(doc, { effect: 'slide', duration: 1200, delay: 50, ids: ['b'] }).doc;
    expect(totalDuration(doc)).toBe(1250);
  });

  it('каскад контейнера добавляет паузы между детьми', () => {
    const group = base('g', 'group', {
      children: [rect('x1'), rect('x2'), rect('x3')]
    });
    const doc: Document = { version: 1, size: { w: 600, h: 400 }, background: '#fff', nodes: [group] };
    const next = applyAnimation(doc, { effect: 'cascade', duration: 900, delay: 200, target: 'all' }).doc;
    // 200 + 900 + (3 - 1) * 120
    expect(totalDuration(next)).toBe(1340);
  });
});

describe('describeAnim', () => {
  it('короткое описание с меткой, длительностью, плавностью и циклом', () => {
    expect(describeAnim({ effect: 'slide' })).toBe('Выезд · 800 мс · ease-out');
    expect(describeAnim({ effect: 'pulse' })).toBe('Пульс · 1200 мс · ease-in-out · цикл');
    expect(describeAnim({ effect: 'fade', duration: 500, loop: true })).toBe('Появление · 500 мс · ease-out · цикл');
    expect(describeAnim({ effect: 'bogus' })).toBe('Выезд · 800 мс · ease-out');
    expect(describeAnim(undefined)).toBe('Выезд · 800 мс · ease-out');
  });
});

describe('strokeLength', () => {
  it('line, rect, ellipse', () => {
    expect(strokeLength(base('l', 'line', { w: 30, h: 40 }))).toBeCloseTo(50, 5);
    expect(strokeLength(base('l', 'line', { w: -30, h: -40 }))).toBeCloseTo(50, 5);
    expect(strokeLength(rect('r', { w: 100, h: 50 }))).toBe(300);
    expect(strokeLength(rect('r', { w: -100, h: 50 }))).toBe(300);
    expect(strokeLength(base('e', 'ellipse', { w: 100, h: 100 }))).toBeCloseTo(Math.PI * 100, 5);
    const a = 100;
    const b = 50;
    const ramanujan = Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
    expect(strokeLength(base('e', 'ellipse', { w: 200, h: 100 }))).toBeCloseTo(ramanujan, 5);
  });

  it('polygon и star считаются по пути фигуры', () => {
    expect(strokeLength(base('pg', 'polygon', { w: 100, h: 100, sides: 6 }))).toBeCloseTo(300, 1);
    const outer = 50;
    const inner = 50 * 0.45;
    const edge = Math.sqrt(outer * outer + inner * inner - 2 * outer * inner * Math.cos(Math.PI / 5));
    expect(strokeLength(base('st', 'star', { w: 100, h: 100, points: 5, innerRatio: 0.45 }))).toBeCloseTo(edge * 10, 1);
  });

  it('path: M/L/H/V/Z, относительные команды и экспонента', () => {
    expect(strokeLength(base('p', 'path', { d: 'M0,0 L100,0 L100,50' }))).toBeCloseTo(150, 5);
    expect(strokeLength(base('p', 'path', { d: 'm10,10 l100,0 l0,50 z' }))).toBeCloseTo(150 + Math.hypot(100, 50), 4);
    expect(strokeLength(base('p', 'path', { d: 'M0,0 H100 V50' }))).toBeCloseTo(150, 5);
    expect(strokeLength(base('p', 'path', { d: 'M0,0 L1e2,0' }))).toBeCloseTo(100, 5);
    expect(strokeLength(base('p', 'path', { d: 'M0,0 h100 v50' }))).toBeCloseTo(150, 5);
  });

  it('path: кривые Безье и дуги', () => {
    // Куб Bezier с контрольными точками на прямой — ровно 100.
    expect(strokeLength(base('p', 'path', { d: 'M0,0 C0,0 100,0 100,0' }))).toBeCloseTo(100, 4);
    // Гладкая S-кривая повторяет симметрию: длина второй половины равна первой.
    const q = strokeLength(base('p', 'path', { d: 'M0,0 Q50,100 100,0' }));
    expect(q).toBeGreaterThan(100);
    expect(q).toBeLessThan(200);
    const qt = strokeLength(base('p', 'path', { d: 'M0,0 Q50,100 100,0 T200,0' }));
    expect(qt).toBeCloseTo(q * 2, 4);
    // Полуокружность радиуса 50 аппроксимируется 8 отрезками.
    const half = strokeLength(base('p', 'path', { d: 'M0,0 A50,50 0 0 1 100,0' }));
    expect(half).toBeCloseTo(8 * 2 * 50 * Math.sin(Math.PI / 16), 1);
  });

  it('text, image, frame, group → 0', () => {
    expect(strokeLength(base('t', 'text', { text: 'Привет', fontSize: 20, lineHeight: 1.2 }))).toBe(0);
    expect(strokeLength(base('i', 'image', { src: 'x' }))).toBe(0);
    expect(strokeLength(base('f', 'frame', { children: [] }))).toBe(0);
    expect(strokeLength(base('g', 'group', { children: [] }))).toBe(0);
  });

  it('битый d не даёт NaN/Infinity', () => {
    for (const d of ['', '   ', 'garbage', 'M0,0 L', 'M0,0 A50,50 0 0 1', 'M0,0 L1,', 'M0,0 X10,10', 'M0,0 L10,10 L']) {
      const len = strokeLength(base('p', 'path', { d }));
      expect(Number.isFinite(len)).toBe(true);
      expect(len).toBeGreaterThanOrEqual(0);
    }
    expect(strokeLength(base('p', 'path', { d: '' }))).toBe(0);
    expect(strokeLength(base('p', 'path', { d: 'garbage' }))).toBe(0);
    expect(strokeLength(base('p', 'path', { d: 'M0,0 L' }))).toBe(0);
    expect(strokeLength(base('p', 'path', { d: undefined as unknown as string }))).toBe(0);
  });
});

describe('плагин plug_anim', () => {
  it('одна запись с нужным id, параметрами, пресетами и шагом', () => {
    expect(plugin).toBeDefined();
    expect(plugin.name).toBe('Векторная анимация');
    expect(plugin.author).toBe('builtin');
    expect(plugin.icon).toEqual({ kind: 'emoji', value: '✨' });
    expect(plugin.params?.length).toBe(12);
    expect(plugin.params?.map((p) => p.id)).toEqual([
      'effect',
      'duration',
      'delay',
      'ease',
      'loop',
      'direction',
      'distance',
      'scale',
      'rotate',
      'amount',
      'stagger',
      'target'
    ]);
    expect(plugin.presets?.length).toBe(12);
    expect(plugin.ops.length).toBe(1);
    expect(plugin.ops[0]).toMatchObject({ op: 'generate', kind: 'anim' });
  });

  it('sanitizeParams сохраняет все 12 параметров и их настройки', () => {
    const params = sanitizeParams(plugin.params);
    expect(params.length).toBe(12);
    expect(params.map((p) => p.id)).toEqual(plugin.params!.map((p) => p.id));
    const effect = params.find((p) => p.id === 'effect')!;
    expect(effect.default).toBe('slide');
    expect(effect.options?.length).toBe(14);
    expect(effect.options?.some((o) => o.value === 'none')).toBe(true);
    const duration = params.find((p) => p.id === 'duration')!;
    expect(duration).toMatchObject({ type: 'range', default: 800, min: 100, max: 6000, step: 50, unit: 'мс' });
    const direction = params.find((p) => p.id === 'direction')!;
    expect(direction.dependsOn).toEqual({ id: 'effect', in: ['slide', 'reveal', 'cascade'] });
    const loop = params.find((p) => p.id === 'loop')!;
    expect(loop).toMatchObject({ type: 'toggle', default: false });
    const target = params.find((p) => p.id === 'target')!;
    expect(target.options?.map((o) => o.value)).toEqual(['auto', 'selected', 'all']);
  });

  it('sanitizePresets сохраняет все 12 пресетов с полным набором полей', () => {
    const params = sanitizeParams(plugin.params);
    const presets = sanitizePresets(plugin.presets, params);
    expect(presets.length).toBe(12);
    expect(presets.map((p) => p.id)).toEqual([
      'fade',
      'slide',
      'zoom',
      'rotate',
      'pop',
      'pulse',
      'float',
      'spin',
      'draw',
      'reveal',
      'typewriter',
      'cascade'
    ]);
    for (const pr of presets) {
      expect(pr.values.effect).toBe(pr.id);
      expect(Object.keys(pr.values).length).toBe(11);
      expect('target' in pr.values).toBe(false);
    }
    const cascade = presets.find((p) => p.id === 'cascade')!;
    expect(cascade.values).toMatchObject({ duration: 900, distance: 32, stagger: 120, ease: 'ease-out', loop: false });
    const reveal = presets.find((p) => p.id === 'reveal')!;
    expect(reveal.values.direction).toBe('right');
    const pulse = presets.find((p) => p.id === 'pulse')!;
    expect(pulse.values).toMatchObject({ scale: 1.08, loop: true, ease: 'ease-in-out' });
  });

  it('pluginValues даёт 12 дефолтов и зажимает значения', () => {
    const vals = pluginValues(plugin);
    expect(vals).toEqual({
      effect: 'slide',
      duration: 800,
      delay: 0,
      ease: 'ease-out',
      loop: false,
      direction: 'up',
      distance: 48,
      scale: 0.6,
      rotate: -90,
      amount: 14,
      stagger: 0,
      target: 'auto'
    });
    const clamped = pluginValues(plugin, { duration: 99999, effect: 'none', target: 'all', loop: 'true' });
    expect(clamped.duration).toBe(6000);
    expect(clamped.effect).toBe('none');
    expect(clamped.target).toBe('all');
    expect(clamped.loop).toBe(true);
  });

  it('resolvePluginOps с пресетом cascade даёт один шаг generate/anim с числами', () => {
    const params = sanitizeParams(plugin.params);
    const cascade = sanitizePresets(plugin.presets, params).find((p) => p.id === 'cascade')!;
    const ops = resolvePluginOps(plugin, cascade.values);
    expect(ops.length).toBe(1);
    const step = ops[0] as unknown as Record<string, unknown>;
    expect(step.op).toBe('generate');
    expect(step.kind).toBe('anim');
    expect(step.effect).toBe('cascade');
    expect(typeof step.duration).toBe('number');
    expect(step.duration).toBe(900);
    expect(typeof step.delay).toBe('number');
    expect(typeof step.distance).toBe('number');
    expect(step.distance).toBe(32);
    expect(step.stagger).toBe(120);
    expect(typeof step.loop).toBe('boolean');
    expect(step.direction).toBe('up');
    expect(step.target).toBe('auto');
    for (const key of ['scale', 'rotate', 'amount']) {
      expect(typeof step[key]).toBe('number');
    }
  });

  it('pluginValues + applyAnimStep применяют анимацию к узлу', () => {
    const params = sanitizeParams(plugin.params);
    const slidePreset = sanitizePresets(plugin.presets, params).find((p) => p.id === 'slide')!;
    const ops = resolvePluginOps(plugin, slidePreset.values);
    const doc: Document = {
      version: 1,
      size: { w: 600, h: 400 },
      background: '#fff',
      nodes: [rect('n1'), rect('n2')]
    };
    const res = applyAnimStep(doc, ops[0] as unknown as Record<string, unknown>, ['n2']);
    expect(res.log).toEqual(['Анимация «Выезд» · 1 объект']);
    const anim = animOf(byId(res.doc, 'n2'))!;
    expect(anim).toEqual({
      effect: 'slide',
      duration: 800,
      delay: 0,
      ease: 'ease-out',
      loop: false,
      direction: 'up',
      distance: 48
    });
    expect(animOf(byId(res.doc, 'n1'))).toBeUndefined();
    expect(hasAnimation(res.doc)).toBe(true);
    expect(totalDuration(res.doc)).toBe(800);
  });

  it('значение effect none из настроек снимает анимацию', () => {
    const doc: Document = {
      version: 1,
      size: { w: 600, h: 400 },
      background: '#fff',
      nodes: [rect('n1')]
    };
    const on = applyAnimStep(doc, { op: 'generate', kind: 'anim', effect: 'fade', target: 'auto' }, ['n1']).doc;
    expect(animOf(byId(on, 'n1'))).toBeDefined();
    const ops = resolvePluginOps(plugin, pluginValues(plugin, { effect: 'none' }));
    const off = applyAnimStep(on, ops[0] as unknown as Record<string, unknown>, ['n1']);
    expect(animOf(byId(off.doc, 'n1'))).toBeUndefined();
    expect(off.log).toEqual(['Анимация снята: 1.']);
  });
});
