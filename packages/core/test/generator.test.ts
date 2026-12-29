import { describe, expect, it } from 'vitest';
import {
  CREATIVE_FONTS,
  FRAME_PRESETS,
  applyBatch,
  applyFontGenerator,
  applyFrameGenerator,
  applyGenerateStep,
  findNode,
  pickFontPreset,
  pickFramePreset,
  splitPluginOps,
  BUILTIN_PLUGINS
} from '../src/index';
import type { Document, SceneNode } from '../src/types';

function doc(background = '#ffffff'): Document {
  return { version: 1, size: { w: 1200, h: 800 }, background, nodes: [] };
}

function rect(id: string, x = 200, y = 160, w = 400, h = 300): SceneNode {
  return {
    id,
    type: 'rect',
    name: 'Плитка',
    x,
    y,
    w,
    h,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    fill: '#cccccc',
    stroke: null,
    strokeWidth: 1,
    radius: 0
  } as unknown as SceneNode;
}

function text(id: string, size: number, x = 100, y = 100): SceneNode {
  return {
    id,
    type: 'text',
    name: 'Текст',
    x,
    y,
    w: 600,
    h: Math.round(size * 1.3),
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    fill: '#000000',
    stroke: null,
    strokeWidth: 1,
    radius: 0,
    text: 'Привет',
    fontSize: size,
    fontWeight: 400,
    fontFamily: 'Golos Text, system-ui, sans-serif',
    align: 'left',
    lineHeight: 1.2
  } as unknown as SceneNode;
}

type TNode = SceneNode & {
  text: string;
  fontSize: number;
  fontWeight: number;
  fontFamily: string;
  uppercase?: boolean;
  letterSpacing?: number;
  lineHeight: number;
  shadow?: string;
  fill?: string | null;
};

describe('генератор креативных шрифтов', () => {
  it('в наборе 8 уникальных пресетов с разными шрифтами', () => {
    expect(CREATIVE_FONTS.length).toBe(8);
    expect(new Set(CREATIVE_FONTS.map((p) => p.id)).size).toBe(8);
    expect(new Set(CREATIVE_FONTS.map((p) => p.fontFamily)).size).toBe(8);
  });

  it('на пустой доске добавляет пример заголовка и применяет стиль', () => {
    const res = applyFontGenerator(doc(), { preset: 'neon' });
    const added = res.doc.nodes.find((n) => n.type === 'text') as TNode;
    expect(added).toBeTruthy();
    expect(added.text).toBe('Заголовок');
    expect(added.fontFamily).toContain('Unbounded');
    expect(added.fontWeight).toBe(900);
    expect(added.uppercase).toBe(true);
    expect(added.letterSpacing).toBe(3);
    expect(added.shadow).toContain('rgba');
    expect(res.doc.nodes.length).toBe(1);
  });

  it('применяет пресет только к выделенному тексту', () => {
    const d: Document = { ...doc(), nodes: [rect('r'), text('t1', 24), text('t2', 96)] };
    const res = applyFontGenerator(d, { ids: ['t1'], preset: 'pixel' });
    const t1 = findNode(res.doc, 't1') as TNode;
    const t2 = findNode(res.doc, 't2') as TNode;
    expect(t1.fontFamily).toContain("'Press Start 2P'");
    expect(t1.uppercase).toBe(true);
    expect(t2.fontFamily).toContain('Golos Text');
    expect(res.doc.nodes.length).toBe(3);
  });

  it('без выделения берёт самый крупный текст на доске', () => {
    const d: Document = { ...doc(), nodes: [text('small', 22), text('big', 96), text('mid', 48)] };
    const res = applyFontGenerator(d, { preset: 'poster' });
    expect((findNode(res.doc, 'big') as TNode).fontFamily).toContain('Oswald');
    expect((findNode(res.doc, 'small') as TNode).fontFamily).toContain('Golos Text');
    expect((findNode(res.doc, 'mid') as TNode).fontFamily).toContain('Golos Text');
  });

  it('на тёмном фоне ставит светлый цвет, на светлом — тёмный', () => {
    const dark = applyFontGenerator(
      { ...doc('#0B0B0B'), nodes: [text('t', 64)] },
      { ids: ['t'], preset: 'poster' }
    );
    expect((findNode(dark.doc, 't') as TNode).fill).toBe('#FFFFFF');
    const light = applyFontGenerator(
      { ...doc('#FFFFFF'), nodes: [text('t', 64)] },
      { ids: ['t'], preset: 'poster' }
    );
    expect((findNode(light.doc, 't') as TNode).fill).toBe('#111111');
  });

  it('своё имя для примера заголовка и случайный пресет из набора', () => {
    const res = applyFontGenerator(doc(), { text: 'Скидка 50%' });
    const added = res.doc.nodes[0] as TNode;
    expect(added.text).toBe('Скидка 50%');
    expect(CREATIVE_FONTS.map((p) => p.id)).toContain(pickFontPreset().id);
    expect(pickFontPreset('lobster').id).toBe('lobster');
    expect(pickFontPreset('нет-такого').id).toBeTruthy();
  });
});

describe('генератор рамок', () => {
  it('в наборе 9 пресетов с уникальными id', () => {
    expect(FRAME_PRESETS.length).toBe(9);
    expect(new Set(FRAME_PRESETS.map((p) => p.id)).size).toBe(9);
    expect(pickFramePreset('card').label).toBe('Карточка');
    expect(FRAME_PRESETS.map((p) => p.id)).toContain(pickFramePreset().id);
  });

  it('оборачивает выделение и ставит рамку позади него', () => {
    const d: Document = { ...doc(), nodes: [rect('a')] };
    const res = applyFrameGenerator(d, { ids: ['a'], preset: 'thin' });
    expect(res.doc.nodes.length).toBe(2);
    const idxFrame = res.doc.nodes.findIndex((n) => n.id !== 'a');
    const idxTarget = res.doc.nodes.findIndex((n) => n.id === 'a');
    expect(idxFrame).toBeLessThan(idxTarget);
    const frame = res.doc.nodes[idxFrame];
    expect(frame.x).toBe(200 - 24);
    expect(frame.y).toBe(160 - 24);
    expect(frame.w).toBe(400 + 48);
    expect(frame.h).toBe(300 + 48);
  });

  it('каждый пресет строит узлы и увеличивает габариты за пределы цели', () => {
    for (const p of FRAME_PRESETS) {
      const d: Document = { ...doc(), nodes: [rect('a')] };
      const res = applyFrameGenerator(d, { ids: ['a'], preset: p.id });
      expect(res.doc.nodes.length, p.id).toBeGreaterThan(1);
      const frames = res.doc.nodes.filter((n) => n.id !== 'a');
      for (const f of frames) {
        expect(Number.isFinite(f.x), p.id).toBe(true);
        expect(Number.isFinite(f.y), p.id).toBe(true);
        // у линий одна из сторон нулевая — важна длина
        expect(Math.max(f.w, f.h), p.id).toBeGreaterThan(0);
      }
    }
  });

  it('без выделения и без узлов создаёт демо-область «Ваш кадр» и рамку', () => {
    const res = applyFrameGenerator(doc(), { preset: 'polaroid' });
    const captions = res.doc.nodes.filter((n) => n.type === 'text') as TNode[];
    expect(captions.some((n) => n.text === 'Ваш кадр')).toBe(true);
    expect(res.doc.nodes.length).toBeGreaterThanOrEqual(4);
    // первым идёт узел рамки (она ставится позади содержимого)
    const frame = res.doc.nodes[0];
    expect(frame.name).toBe('Поларойд');
  });

  it('без выделения оборачивает весь макет', () => {
    const d: Document = { ...doc(), nodes: [rect('a', 0, 0, 100, 100), rect('b', 300, 200, 100, 100)] };
    const res = applyFrameGenerator(d, { preset: 'double' });
    expect(res.doc.nodes.length).toBe(4);
    const outer = res.doc.nodes[0];
    expect(outer.x).toBe(-32);
    expect(outer.y).toBe(-32);
    expect(outer.w).toBe(400 + 64);
    expect(outer.h).toBe(300 + 64);
  });

  it('подпись поларойда задаётся параметром', () => {
    const d: Document = { ...doc(), nodes: [rect('a')] };
    const res = applyFrameGenerator(d, { ids: ['a'], preset: 'polaroid', label: 'Барановичи' });
    const cap = res.doc.nodes.find((n) => n.type === 'text') as TNode;
    expect(cap.text).toBe('Барановичи');
  });
});

describe('шаги generate в плагинах', () => {
  it('applyGenerateStep учитывает выделение', () => {
    const d: Document = { ...doc(), nodes: [text('t', 48)] };
    const res = applyGenerateStep(d, { op: 'generate', kind: 'fonts', preset: 'script' }, ['t']);
    expect((findNode(res.doc, 't') as TNode).fontFamily).toContain('Pacifico');
  });

  it('splitPluginOps выделяет generate отдельно от доски и фото', () => {
    const split = splitPluginOps([
      { op: 'generate', kind: 'frames', preset: 'card' },
      { op: 'photo', action: 'remove_bg' },
      { op: 'update', id: 'a', x: 10 }
    ]);
    expect(split.generate.length).toBe(1);
    expect(split.photo.length).toBe(1);
    expect(split.board.length).toBe(1);
  });

  it('applyBatch выполняет generate-шаг', () => {
    const d: Document = { ...doc(), nodes: [rect('a')] };
    const res = applyBatch(d, [{ op: 'generate', kind: 'frames', preset: 'neon', ids: ['a'] }]);
    expect(res.doc.nodes.length).toBe(2);
    expect(res.log.join(' ')).toContain('Неон');
  });

  it('встроенные плагины генераторов есть и ссылаются на свои пресеты', () => {
    const fonts = BUILTIN_PLUGINS.find((p) => p.id === 'plug_font_gen');
    const frames = BUILTIN_PLUGINS.find((p) => p.id === 'plug_frame_gen');
    expect(fonts).toBeTruthy();
    expect(frames).toBeTruthy();
    expect(fonts!.ops[0]).toMatchObject({ op: 'generate', kind: 'fonts' });
    expect(frames!.ops[0]).toMatchObject({ op: 'generate', kind: 'frames' });
  });
});

describe('генератор креативных шрифтов: настройки', () => {
  it('textCase переопределяет регистр пресета', () => {
    const d: Document = { ...doc(), nodes: [text('t', 64)] };
    const asis = applyFontGenerator(d, { ids: ['t'], preset: 'poster', textCase: 'asis' });
    expect((findNode(asis.doc, 't') as TNode).uppercase).toBe(false);
    const upper = applyFontGenerator(d, { ids: ['t'], preset: 'script', textCase: 'upper' });
    expect((findNode(upper.doc, 't') as TNode).uppercase).toBe(true);
    const auto = applyFontGenerator(d, { ids: ['t'], preset: 'poster', textCase: 'auto' });
    expect((findNode(auto.doc, 't') as TNode).uppercase).toBe(true);
  });

  it('tracking масштабирует трекинг пресета', () => {
    const d: Document = { ...doc(), nodes: [text('t', 64)] };
    const ls = (tracking: number, preset: string) =>
      (findNode(applyFontGenerator(d, { ids: ['t'], preset, tracking }).doc, 't') as TNode).letterSpacing;
    expect(ls(0, 'neon')).toBe(0);
    expect(ls(2, 'neon')).toBe(6);
    expect(ls(2, 'poster')).toBe(-2);
  });

  it('scale не накапливается при повторном применении', () => {
    const d: Document = { ...doc(), nodes: [text('t', 64)] };
    const once = applyFontGenerator(d, { ids: ['t'], preset: 'poster', scale: 1.5 });
    expect((findNode(once.doc, 't') as TNode).fontSize).toBe(96);
    const twice = applyFontGenerator(once.doc, { ids: ['t'], preset: 'poster', scale: 1.5 });
    expect((findNode(twice.doc, 't') as TNode).fontSize).toBe(96);
    // Ручная смена кегля переякоривает базу.
    const manual: Document = {
      ...twice.doc,
      nodes: twice.doc.nodes.map((n) => (n.id === 't' ? ({ ...n, fontSize: 40 } as SceneNode) : n))
    };
    const rerun = applyFontGenerator(manual, { ids: ['t'], preset: 'poster', scale: 1.5 });
    expect((findNode(rerun.doc, 't') as TNode).fontSize).toBe(60);
  });

  it('масштабирует пример заголовка на пустой доске и не плодит узлы', () => {
    const r1 = applyFontGenerator(doc(), { preset: 'neon', scale: 1.5 });
    expect(r1.doc.nodes.length).toBe(1);
    expect((r1.doc.nodes[0] as TNode).fontSize).toBe(135);
    const r2 = applyFontGenerator(r1.doc, { preset: 'neon', scale: 1.5 });
    expect(r2.doc.nodes.length).toBe(1);
    expect((r2.doc.nodes[0] as TNode).fontSize).toBe(135);
  });

  it('color: валидный цвет ставится на любом фоне, невалидный — автоцвет и предупреждение', () => {
    const onDark = applyFontGenerator({ ...doc('#0B0B0B'), nodes: [text('t', 64)] }, { ids: ['t'], preset: 'poster', color: '#FF0000' });
    expect((findNode(onDark.doc, 't') as TNode).fill).toBe('#FF0000');
    const onLight = applyFontGenerator({ ...doc('#FFFFFF'), nodes: [text('t', 64)] }, { ids: ['t'], preset: 'poster', color: '#FF0000' });
    expect((findNode(onLight.doc, 't') as TNode).fill).toBe('#FF0000');
    const bad = applyFontGenerator({ ...doc('#FFFFFF'), nodes: [text('t', 64)] }, { ids: ['t'], preset: 'poster', color: 'not-a-color' });
    expect((findNode(bad.doc, 't') as TNode).fill).toBe('#111111');
    expect(bad.log.join(' ')).toContain('не распознан');
  });

  it('glow отключает и включает свечение', () => {
    const d: Document = { ...doc('#0B0B0B'), nodes: [text('t', 64)] };
    const off = applyFontGenerator(d, { ids: ['t'], preset: 'neon', glow: 'off' });
    expect('shadow' in (findNode(off.doc, 't') as SceneNode)).toBe(false);
    const on = applyFontGenerator(d, { ids: ['t'], preset: 'poster', glow: 'on' });
    expect((findNode(on.doc, 't') as TNode).shadow).toContain('rgba');
    const auto = applyFontGenerator(d, { ids: ['t'], preset: 'poster', glow: 'auto' });
    expect((findNode(auto.doc, 't') as TNode).shadow).toBeUndefined();
  });

  it('выделение без текста: берёт заголовок, а не создаёт пример', () => {
    const d: Document = { ...doc(), nodes: [rect('r'), text('small', 24), text('big', 96)] };
    const res = applyFontGenerator(d, { ids: ['r'], preset: 'poster' });
    expect(res.doc.nodes.length).toBe(3);
    expect((findNode(res.doc, 'big') as TNode).fontFamily).toContain('Oswald');
    expect(res.log.join(' ')).toContain('Выделение без текста');
  });

  it('повторный пример заголовка обновляется на месте', () => {
    const first = applyFontGenerator(doc(), { preset: 'neon', text: 'Первый' });
    const id = first.doc.nodes[0].id;
    const second = applyFontGenerator(first.doc, { preset: 'script', text: 'Второй' });
    expect(second.doc.nodes.length).toBe(1);
    expect(second.doc.nodes[0].id).toBe(id);
    expect((second.doc.nodes[0] as TNode).text).toBe('Второй');
    expect((second.doc.nodes[0] as TNode).fontFamily).toContain('Pacifico');
    expect(second.log.join(' ')).toContain('Обновлён пример заголовка');
    const noReplace = applyFontGenerator(first.doc, { preset: 'script', replace: false });
    expect(noReplace.doc.nodes.length).toBe(2);
  });

  it('пример не считается самым крупным текстом, когда есть пользовательский', () => {
    const withExample = applyFontGenerator(doc(), { preset: 'neon' });
    const d: Document = { ...withExample.doc, nodes: [...withExample.doc.nodes, text('user', 24)] };
    const res = applyFontGenerator(d, { preset: 'script' });
    expect((findNode(res.doc, 'user') as TNode).fontFamily).toContain('Pacifico');
    const example = res.doc.nodes.find((n) => n.id !== 'user') as TNode;
    expect(example.fontFamily).toContain('Unbounded');
  });

  it('неизвестный пресет — случайный и предупреждение в log', () => {
    const res = applyFontGenerator(doc(), { preset: 'нет-такого' });
    expect(res.log.join(' ')).toContain('не найден');
  });

  it('текст примера сворачивает переводы строк и обрезается', () => {
    const res = applyFontGenerator(doc(), { preset: 'script', text: '  Первая\nстрока   длинная  ' });
    expect((res.doc.nodes[0] as TNode).text).toBe('Первая строка длинная');
  });
});

describe('генератор рамок: настройки', () => {
  const base = (): Document => ({ ...doc(), nodes: [rect('a')] });
  const framesOf = (d: Document) => d.nodes.filter((n) => n.id !== 'a');

  it('дефолты всех 9 пресетов совпадают с прежними значениями', () => {
    const d = base();
    const thin = framesOf(applyFrameGenerator(d, { ids: ['a'], preset: 'thin' }).doc);
    expect(thin.length).toBe(1);
    expect(thin[0]).toMatchObject({ x: 176, y: 136, w: 448, h: 348, stroke: '#14161A', strokeWidth: 1.5, fill: null });

    const dbl = framesOf(applyFrameGenerator(d, { ids: ['a'], preset: 'double' }).doc);
    expect(dbl.length).toBe(2);
    expect(dbl[0]).toMatchObject({ x: 168, y: 128, w: 464, h: 364, strokeWidth: 3 });
    expect(dbl[1]).toMatchObject({ x: 180, y: 140, w: 440, h: 340, strokeWidth: 1 });

    const corners = framesOf(applyFrameGenerator(d, { ids: ['a'], preset: 'corners' }).doc);
    expect(corners.length).toBe(8);
    expect(corners[0]).toMatchObject({ type: 'line', x: 176, y: 136, stroke: '#14161A', strokeWidth: 3 });

    const ticket = framesOf(applyFrameGenerator(d, { ids: ['a'], preset: 'ticket' }).doc);
    expect(ticket.length).toBe(2);
    expect(ticket[0]).toMatchObject({ x: 178, y: 138, w: 444, h: 344, strokeWidth: 2, radius: 10, dash: '10 8' });
    expect(ticket[1]).toMatchObject({ strokeWidth: 1, radius: 6 });

    const polaroid = framesOf(applyFrameGenerator(d, { ids: ['a'], preset: 'polaroid' }).doc);
    expect(polaroid.length).toBe(2);
    expect(polaroid[0]).toMatchObject({ x: 182, y: 142, w: 436, fill: '#FFFFFF', radius: 4 });
    expect((polaroid[1] as TNode).text).toBe('подпись');

    const card = framesOf(applyFrameGenerator(d, { ids: ['a'], preset: 'card' }).doc);
    expect(card.length).toBe(1);
    expect(card[0]).toMatchObject({ x: 172, y: 132, w: 456, h: 356, fill: '#FFFFFF', radius: 24 });

    const neon = framesOf(applyFrameGenerator(d, { ids: ['a'], preset: 'neon' }).doc);
    expect(neon.length).toBe(1);
    expect(neon[0]).toMatchObject({ x: 180, y: 140, w: 440, h: 340, stroke: '#1BA1E2', strokeWidth: 3, radius: 18 });
    expect(neon[0].shadow).toContain('rgba(27, 161, 226, 0.6)');

    const offset = framesOf(applyFrameGenerator(d, { ids: ['a'], preset: 'offset' }).doc);
    expect(offset.length).toBe(2);
    expect(offset[0]).toMatchObject({ x: 192, y: 152, fill: '#EDE82B' });
    expect(offset[1]).toMatchObject({ x: 182, y: 142, strokeWidth: 2 });

    const pass = framesOf(applyFrameGenerator(d, { ids: ['a'], preset: 'passepartout' }).doc);
    expect(pass.length).toBe(2);
    expect(pass[0]).toMatchObject({ x: 156, y: 116, w: 488, h: 388, fill: '#FFFFFF', radius: 2 });
    expect(pass[1]).toMatchObject({ x: 170, y: 130, strokeWidth: 1 });
  });

  it('padding задаёт отступ, 0 — дефолт пресета', () => {
    const wide = framesOf(applyFrameGenerator(base(), { ids: ['a'], preset: 'thin', padding: 60 }).doc);
    expect(wide[0]).toMatchObject({ x: 140, y: 100, w: 520, h: 420 });
    const zero = framesOf(applyFrameGenerator(base(), { ids: ['a'], preset: 'thin', padding: 0 }).doc);
    expect(zero[0]).toMatchObject({ x: 176, y: 136 });
  });

  it('stroke меняет толщину основной и внутренней линий', () => {
    const thick = framesOf(applyFrameGenerator(base(), { ids: ['a'], preset: 'double', stroke: 6 }).doc);
    expect(thick[0].strokeWidth).toBe(6);
    expect(thick[1].strokeWidth).toBe(2.1);
    const def = framesOf(applyFrameGenerator(base(), { ids: ['a'], preset: 'double', stroke: 0 }).doc);
    expect(def[0].strokeWidth).toBe(3);
    expect(def[1].strokeWidth).toBe(1);
  });

  it('color красит линии и свечение неона', () => {
    const thin = framesOf(applyFrameGenerator(base(), { ids: ['a'], preset: 'thin', color: '#FF0000' }).doc);
    expect(thin[0].stroke).toBe('#FF0000');
    const neon = framesOf(applyFrameGenerator(base(), { ids: ['a'], preset: 'neon', color: '#FF0000' }).doc);
    expect(neon[0].stroke).toBe('#FF0000');
    expect(neon[0].shadow).toContain('rgba(255, 0, 0');
    const bad = applyFrameGenerator(base(), { ids: ['a'], preset: 'thin', color: 'not-a-color' });
    expect(framesOf(bad.doc)[0].stroke).toBe('#14161A');
    expect(bad.log.join(' ')).toContain('не распознан');
  });

  it('backing: none, accent, dark и отключённая подложка карточки', () => {
    const offset = framesOf(applyFrameGenerator(base(), { ids: ['a'], preset: 'offset', backing: 'none' }).doc);
    expect(offset.length).toBe(1);
    expect(offset[0].name).toBe('Жирная рамка');

    const accent = framesOf(applyFrameGenerator(base(), { ids: ['a'], preset: 'thin', backing: 'accent' }).doc);
    expect(accent.length).toBe(2);
    expect(accent[0]).toMatchObject({ fill: '#EDE82B' });
    expect(accent[1].fill).toBeNull();

    const dark = framesOf(applyFrameGenerator(base(), { ids: ['a'], preset: 'card', backing: 'dark' }).doc);
    expect(dark[0].fill).toBe('#14161A');

    const noneCard = applyFrameGenerator(base(), { ids: ['a'], preset: 'card', backing: 'none' });
    expect(framesOf(noneCard.doc).length).toBe(0);
    expect(noneCard.log.join(' ')).toContain('Подложка отключена');
  });

  it('radius задаёт скругление прямоугольников и не действует на линии', () => {
    const card = framesOf(applyFrameGenerator(base(), { ids: ['a'], preset: 'card', radius: 30 }).doc);
    expect(card[0].radius).toBe(30);
    const cardDef = framesOf(applyFrameGenerator(base(), { ids: ['a'], preset: 'card', radius: 0 }).doc);
    expect(cardDef[0].radius).toBe(24);
    const corners = framesOf(applyFrameGenerator(base(), { ids: ['a'], preset: 'corners', radius: 30 }).doc);
    for (const l of corners) expect(l.radius).toBe(0);
  });

  it('label: подпись поларойда, пустая — «подпись», на карточке текста нет', () => {
    const named = framesOf(applyFrameGenerator(base(), { ids: ['a'], preset: 'polaroid', label: 'Барановичи' }).doc);
    expect((named[1] as TNode).text).toBe('Барановичи');
    const empty = framesOf(applyFrameGenerator(base(), { ids: ['a'], preset: 'polaroid', label: '' }).doc);
    expect((empty[1] as TNode).text).toBe('подпись');
    const card = framesOf(applyFrameGenerator(base(), { ids: ['a'], preset: 'card', label: 'Лишнее' }).doc);
    expect(card.some((n) => n.type === 'text')).toBe(false);
  });

  it('повторное применение заменяет прошлую рамку, replace: false — наслаивает', () => {
    const once = applyFrameGenerator(base(), { ids: ['a'], preset: 'double' });
    expect(once.doc.nodes.length).toBe(3);
    const twice = applyFrameGenerator(once.doc, { ids: ['a'], preset: 'double' });
    expect(twice.doc.nodes.length).toBe(3);
    expect(twice.log.join(' ')).toContain('Заменена прежняя рамка');
    const changed = applyFrameGenerator(twice.doc, { ids: ['a'], preset: 'card' });
    expect(changed.doc.nodes.length).toBe(2);
    expect(changed.doc.nodes[0].name).toBe('Карточка');
    const layered = applyFrameGenerator(once.doc, { ids: ['a'], preset: 'thin', replace: false });
    expect(layered.doc.nodes.length).toBe(4);
  });

  it('демо на пустой доске не дублируется, смена пресета заменяет весь кадр', () => {
    const once = applyFrameGenerator(doc(), { preset: 'polaroid' });
    expect(once.doc.nodes.length).toBe(4);
    expect(once.log.join(' ')).toContain('Создана демо-область для рамки');
    const twice = applyFrameGenerator(once.doc, { preset: 'polaroid' });
    expect(twice.doc.nodes.length).toBe(4);
    const thir = applyFrameGenerator(twice.doc, { preset: 'thin' });
    expect(thir.doc.nodes.length).toBe(3);
  });

  it('без выделения оборачивает весь макет и не учитывает прошлую рамку', () => {
    const d: Document = { ...doc(), nodes: [rect('a', 0, 0, 100, 100), rect('b', 300, 200, 100, 100)] };
    const once = applyFrameGenerator(d, { preset: 'thin' });
    expect(once.doc.nodes.length).toBe(3);
    const frame = once.doc.nodes[0];
    expect(frame).toMatchObject({ x: -24, y: -24, w: 448, h: 348 });
    const twice = applyFrameGenerator(once.doc, { preset: 'thin' });
    expect(twice.doc.nodes.length).toBe(3);
    const frame2 = twice.doc.nodes[0];
    expect(frame2).toMatchObject({ x: -24, y: -24, w: 448, h: 348 });
  });

  it('выделенная сгенерированная рамка переоформляется вокруг исходной цели', () => {
    const once = applyFrameGenerator(base(), { ids: ['a'], preset: 'thin' });
    const frameId = once.doc.nodes[0].id;
    const re = applyFrameGenerator(once.doc, { ids: [frameId], preset: 'card' });
    expect(re.doc.nodes.length).toBe(2);
    const card = re.doc.nodes.find((n) => n.id !== 'a')!;
    expect(card.name).toBe('Карточка');
    expect(card).toMatchObject({ x: 172, y: 132, w: 456, h: 356 });
  });

  it('неизвестный пресет рамки — случайный и предупреждение в log', () => {
    const res = applyFrameGenerator(base(), { ids: ['a'], preset: 'нет-такой' });
    expect(res.log.join(' ')).toContain('не найден');
  });
});

