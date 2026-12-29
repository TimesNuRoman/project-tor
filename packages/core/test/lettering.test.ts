import { describe, expect, it } from 'vitest';
import {
  BACKDROP_PHOTOS,
  BUILTIN_PLUGINS,
  LETTERING_DECORS,
  LETTERING_DECOR_PREFIX,
  LETTERING_NODE_PREFIX,
  LETTERING_PAINTS,
  LETTERING_PALETTE,
  LETTERING_PARTS,
  LETTERING_PHOTOS,
  LETTERING_SAMPLE_TEXT,
  applyGenerateStep,
  applyLettering,
  applyLetteringStep,
  letteringDecor,
  letteringDecorNodes,
  letteringDefaults,
  letteringFill,
  letteringGradient,
  letteringHtml,
  letteringPaint,
  letteringPart,
  letteringPartRange,
  letteringPreview,
  letteringSolidFill,
  letteringTextNodes,
  normalizeLettering as norm,
  resolveLetteringPhoto,
  toolContract
} from '../src/index';
import type { Document, SceneNode, TextNode } from '../src/types';
import { pluginDefaults, resolvePluginOps, sanitizeParams, sanitizePresets } from '../src/plugins';

const HEX = /^#[0-9a-f]{6}$/i;
const DECOR_ALLOWED = new Set(['path', 'ellipse', 'rect']);

function textNode(over: Partial<TextNode> = {}): TextNode {
  return {
    id: 'tx1',
    type: 'text',
    name: 'Заголовок',
    x: 100,
    y: 120,
    w: 720,
    h: 110,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    radius: 0,
    fill: '#FFFFFF',
    stroke: null,
    strokeWidth: 1,
    text: 'С Новым годом!',
    fontSize: 96,
    fontWeight: 800,
    fontFamily: 'Unbounded, system-ui, sans-serif',
    align: 'left',
    lineHeight: 1.1,
    ...over
  };
}

function doc(over: Partial<Document> = {}): Document {
  return {
    version: 1,
    size: { w: 1200, h: 800 },
    background: '#101216',
    nodes: [textNode()],
    ...over
  };
}

function flat(nodes: SceneNode[]): SceneNode[] {
  const out: SceneNode[] = [];
  const walk = (list: SceneNode[]): void => {
    for (const n of list) {
      out.push(n);
      const kids = (n as { children?: SceneNode[] }).children;
      if (Array.isArray(kids)) walk(kids);
    }
  };
  walk(nodes);
  return out;
}

const noIds = (v: unknown): string => JSON.stringify(v, (k, val) => (k === 'id' ? undefined : val));

describe('lettering: каталог', () => {
  it('3 окрашивания, 4 правила части, 7 видов декора, 16 фото', () => {
    expect(LETTERING_PAINTS.map((p) => p.id)).toEqual(['color', 'part', 'photo']);
    expect(LETTERING_PARTS.map((p) => p.id)).toEqual(['last', 'first', 'half', 'custom']);
    expect(LETTERING_DECORS.length).toBe(7);
    expect(LETTERING_DECORS.map((d) => d.id)).toEqual(['none', 'snow', 'stars', 'spark', 'hearts', 'confetti', 'lights']);
    expect(LETTERING_PHOTOS.length).toBe(16);
    expect(LETTERING_PHOTOS).toBe(BACKDROP_PHOTOS);
    expect(LETTERING_PALETTE.length).toBeGreaterThanOrEqual(4);
    expect(new Set(LETTERING_DECORS.map((d) => d.id)).size).toBe(7);
    for (const p of LETTERING_PAINTS) expect(p.label.length).toBeGreaterThan(1);
    for (const p of LETTERING_PARTS) expect(p.hint.length).toBeGreaterThan(3);
    for (const d of LETTERING_DECORS) {
      expect(d.label.length).toBeGreaterThan(1);
      if (d.id === 'none') expect(d.color).toBe('');
      else expect(d.color, d.id).toMatch(HEX);
    }
    for (const ph of LETTERING_PHOTOS) expect(ph.src.startsWith('/photos/')).toBe(true);
    expect(letteringPaint('photo').id).toBe('photo');
    expect(letteringPaint('nope').id).toBe('part');
    expect(letteringPart('first').id).toBe('first');
    expect(letteringPart('nope').id).toBe('last');
    expect(letteringDecor('snow').label).toBe('Снежинки');
    expect(letteringDecor('nope').id).toBe('snow');
    expect(LETTERING_DECOR_PREFIX).toBe('Декор · ');
    expect(LETTERING_NODE_PREFIX).toBe('Надпись · ');
    expect(LETTERING_SAMPLE_TEXT.length).toBeGreaterThan(3);
  });
});

describe('lettering: настройки', () => {
  it('letteringDefaults — стабильный снимок', () => {
    const d = letteringDefaults();
    expect(d.paint).toBe('part');
    expect(d.part).toBe('last');
    expect(d.decor).toBe('stars');
    expect(d.decorScale).toBe(1);
    expect(d.seed).toBe(1);
    expect(d.partColor).toMatch(HEX);
    expect(letteringDefaults()).toEqual(d);
    expect(letteringDefaults()).not.toBe(d);
  });

  it('normalizeLettering: мусор и NaN → безопасные значения', () => {
    const d = norm(undefined);
    expect(d).toEqual(letteringDefaults());
    const bad = norm({ paint: 'no', part: 'no', decor: 'no', partColor: 'нет', color: 'xxx', decorScale: NaN, seed: NaN, photo: 'nope', text: '   ' });
    expect(bad.paint).toBe('part');
    expect(bad.part).toBe('last');
    expect(bad.decor).toBe('stars');
    expect(bad.partColor).toBe('#FFB020');
    expect(bad.color).toBe('');
    expect(bad.decorScale).toBe(1);
    expect(bad.seed).toBe(1);
    expect(bad.photo).toBe('auto');
    expect(bad.text).toBe('');
    const clamped = norm({ decorScale: 99, seed: -5 });
    expect(clamped.decorScale).toBe(2.5);
    expect(clamped.seed).toBe(1);
    expect(norm({ decorScale: 0.01 }).decorScale).toBe(0.5);
    expect(norm({ seed: 9999 }).seed).toBe(24);
    expect(norm({ text: '  С   праздником!  ' }).text).toBe('С праздником!');
    expect(norm({ text: 'a'.repeat(400) }).text.length).toBeLessThanOrEqual(120);
    expect(norm({ partText: 'b'.repeat(200) }).partText.length).toBeLessThanOrEqual(60);
    expect(norm({ paint: 'color', color: '#abc' }).color).toBe('#abc');
    expect(norm({ partColor: '#ff0000' }).partColor.toLowerCase()).toBe('#ff0000');
    expect(norm({ decorColor: '#abc' }).decorColor).toBe('#abc');
  });

  it('normalizeLettering: фото — каталог, с доски и прямой адрес', () => {
    expect(norm({ photo: 'mountains' }).photo).toBe('mountains');
    expect(norm({ photo: 'MOUNTAINS' }).photo).toBe('mountains');
    expect(norm({ photo: '/photos/tech.jpg' }).photo).toBe('/photos/tech.jpg');
    expect(norm({ photo: 'data:image/png;base64,AAAA' }).photo).toBe('data:image/png;base64,AAAA');
    expect(norm({ photo: 'https://example.com/a.jpg' }).photo).toBe('https://example.com/a.jpg');
    expect(norm({ photo: 'node:im1' }).photo).toBe('auto');
    const withImg = doc({
      nodes: [
        textNode(),
        { ...textNode({ id: 'im1', name: 'Фото', type: 'image', src: '/photos/food.jpg' } as unknown as Partial<TextNode>) } as unknown as SceneNode
      ]
    });
    expect(norm({ photo: 'node:im1' }, withImg).photo).toBe('node:im1');
  });

  it('resolveLetteringPhoto: авто, каталог, с доски, запасное', () => {
    expect(resolveLetteringPhoto('auto').src).toBe('/photos/landscape.jpg');
    expect(resolveLetteringPhoto('nope').src).toBe('/photos/landscape.jpg');
    expect(resolveLetteringPhoto('mountains').src).toBe('/photos/mountains.jpg');
    expect(resolveLetteringPhoto('/photos/city.jpg').src).toBe('/photos/city.jpg');
    expect(resolveLetteringPhoto('https://example.com/x.png').src).toBe('https://example.com/x.png');
    const withImg = doc({
      nodes: [{ id: 'im9', type: 'image', name: 'Фото', x: 0, y: 0, w: 10, h: 10, rotation: 0, opacity: 1, visible: true, locked: false, radius: 0, fill: null, stroke: null, strokeWidth: 1, src: 'data:image/png;base64,QUJD' } as unknown as SceneNode]
    });
    expect(resolveLetteringPhoto('node:im9', withImg)).toEqual({ id: 'node:im9', src: 'data:image/png;base64,QUJD' });
    expect(resolveLetteringPhoto('node:missing', withImg).src).toBe('/photos/landscape.jpg');
  });
});

describe('lettering: окрашивание части', () => {
  it('letteringPartRange: слово, первое, половина, своё, пустое', () => {
    const t = 'С Новым годом!';
    expect(letteringPartRange(t, 'last')).toEqual({ from: 8, to: 14, word: 'годом!' });
    expect(letteringPartRange(t, 'first')).toEqual({ from: 0, to: 1, word: 'С' });
    expect(letteringPartRange(t, 'half')).toEqual({ from: 8, to: 14, word: 'годом!' });
    expect(letteringPartRange(t, 'custom', 'новым')).toEqual({ from: 2, to: 7, word: 'Новым' });
    expect(letteringPartRange(t, 'custom', 'муха')).toEqual({ from: 8, to: 14, word: 'годом!' });
    expect(letteringPartRange('', 'last')).toEqual({ from: 0, to: 0, word: '' });
    expect(letteringPartRange('   ', 'first')).toEqual({ from: 0, to: 0, word: '' });
    expect(letteringPartRange(t, 'nope')).toEqual({ from: 8, to: 14, word: 'годом!' });
    expect(letteringPartRange('Один два три четыре', 'half').word).toBe('три четыре');
    expect(letteringPartRange('Один два три четыре', 'first').word).toBe('Один');
  });

  it('letteringGradient: жёсткие стопы, края и пустые доли', () => {
    const g = letteringGradient('#FFFFFF', '#FFB020', 0.538, 1);
    expect(g).toBe('linear-gradient(90deg, #FFFFFF 0%, #FFFFFF 53.8%, #FFB020 53.8%, #FFB020 100%)');
    expect(letteringGradient('#FFFFFF', '#FF0000', 0, 1)).toBe('#FF0000');
    expect(letteringGradient('#FFFFFF', '#FF0000', 0.25, 0.75)).toBe(
      'linear-gradient(90deg, #FFFFFF 0%, #FFFFFF 25%, #FF0000 25%, #FF0000 75%, #FFFFFF 75%, #FFFFFF 100%)'
    );
    expect(letteringGradient('#000000', '#111111', -5, 300)).toBe('#111111');
    const mid = letteringGradient('#000000', '#111111', 0, 0.5);
    expect(mid).toBe('linear-gradient(90deg, #111111 0%, #111111 50%, #000000 50%, #000000 100%)');
  });

  it('letteringFill: цвет, часть, фото', () => {
    const tx = textNode();
    const c = letteringFill(tx, { paint: 'color', color: '#FF5A5F' });
    expect(c).toEqual({ mode: 'color', fill: '#FF5A5F' });
    const def = letteringFill(tx, { paint: 'color' });
    expect(def.fill).toBe('#FFFFFF');
    const p = letteringFill(tx, { paint: 'part', part: 'first', partColor: '#4CC9F0' });
    expect(p.mode).toBe('part');
    expect(p.partWord).toBe('С');
    expect(p.fill.startsWith('linear-gradient(90deg, ')).toBe(true);
    expect(p.fill).toContain('#4CC9F0');
    expect(p.fill.endsWith('#FFFFFF 100%)')).toBe(true);
    expect(p.fillImage).toBeUndefined();
    const ph = letteringFill(tx, { paint: 'photo', photo: 'mountains' });
    expect(ph.mode).toBe('photo');
    expect(ph.fillImage).toBe('/photos/mountains.jpg');
    expect(ph.fill).toBe('#FFFFFF');
    const miss = letteringFill(tx, { paint: 'part', part: 'custom', partText: 'муха' });
    expect(miss.fill.startsWith('linear-gradient(90deg, ')).toBe(true);
    expect(miss.partWord).toBe('годом!');
    expect(letteringSolidFill(tx)).toBe('#FFFFFF');
    expect(letteringTextNodes(doc()).map((t) => t.id)).toEqual(['tx1']);
  });
});

describe('lettering: праздничный декор', () => {
  const node = textNode();

  it('каждый вид декора даёт векторные узлы с меткой и конечными координатами', () => {
    expect(letteringDecorNodes(node, { decor: 'none' })).toEqual([]);
    for (const d of LETTERING_DECORS) {
      if (d.id === 'none') continue;
      const list = letteringDecorNodes(node, { decor: d.id, seed: 3 });
      expect(list.length, d.id).toBeGreaterThan(2);
      for (const n of list) {
        expect(DECOR_ALLOWED.has(n.type), d.id + ':' + n.type).toBe(true);
        for (const k of ['x', 'y', 'w', 'h', 'rotation', 'opacity'] as const) {
          expect(Number.isFinite(n[k]), d.id + ':' + k).toBe(true);
        }
        expect(n.gen?.kind).toBe('lettering');
        expect(n.gen?.of).toEqual(['tx1']);
        expect(n.gen?.decor).toBe(d.id);
        expect(n.name).toBe(LETTERING_DECOR_PREFIX + d.label);
        if (n.type === 'path') {
          expect((n as { d: string }).d.length).toBeGreaterThan(8);
          expect((n as { pathLocal?: boolean }).pathLocal).toBe(false);
          expect((n as { d: string }).d).not.toMatch(/NaN|Infinity/);
        }
      }
      const ids = list.map((n) => n.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
    const lights = letteringDecorNodes(node, { decor: 'lights' });
    expect(lights[0].type).toBe('path');
    expect(lights.some((n) => n.type === 'ellipse')).toBe(true);
  });

  it('раскладка детерминирована по сиду и id, сиды различаются', () => {
    const a = letteringDecorNodes(node, { decor: 'snow', seed: 5 });
    const b = letteringDecorNodes(node, { decor: 'snow', seed: 5 });
    expect(noIds(a)).toBe(noIds(b));
    const c = letteringDecorNodes(node, { decor: 'snow', seed: 6 });
    expect(noIds(a)).not.toBe(noIds(c));
    const other = letteringDecorNodes(textNode({ id: 'tx2' }), { decor: 'snow', seed: 5 });
    expect(noIds(a)).not.toBe(noIds(other));
    const big = letteringDecorNodes(node, { decor: 'stars', decorScale: 2 });
    const small = letteringDecorNodes(node, { decor: 'stars', decorScale: 0.5 });
    const span = (list: SceneNode[]) => {
      const xs = list.map((n) => n.x);
      const ys = list.map((n) => n.y);
      return Math.max(...xs) + Math.max(...list.map((n) => n.w)) - Math.min(...xs) + (Math.max(...ys) - Math.min(...ys));
    };
    expect(span(big)).toBeGreaterThan(span(small));
  });

  it('цвет декора: из каталога, свой и палитра конфетти', () => {
    const stars = letteringDecorNodes(node, { decor: 'stars' });
    expect(stars.every((n) => n.fill === '#FFD24A' || n.stroke === '#FFD24A')).toBe(true);
    const own = letteringDecorNodes(node, { decor: 'stars', decorColor: '#123456' });
    expect(own.every((n) => n.fill === '#123456' || n.stroke === '#123456')).toBe(true);
    const conf = letteringDecorNodes(node, { decor: 'confetti' });
    const colors = new Set(conf.map((n) => String(n.fill)));
    expect(colors.size).toBeGreaterThan(1);
  });
});

describe('lettering: применение на доску', () => {
  it('часть слова: градиент, декор и doc.lettering; вход не меняется', () => {
    const src = doc();
    const frozen = JSON.stringify(src);
    const res = applyLettering(src, { paint: 'part', part: 'last', partColor: '#FFB020', decor: 'stars', seed: 2 }, { targetId: 'tx1' });
    expect(JSON.stringify(src)).toBe(frozen);
    expect(res.ids).toEqual(['tx1']);
    const tx = res.doc.nodes.find((n) => n.id === 'tx1') as TextNode;
    expect(tx.fill!.startsWith('linear-gradient(90deg, ')).toBe(true);
    expect(tx.fill).toContain('#FFB020');
    expect((tx as { fillImage?: string }).fillImage).toBeUndefined();
    const decor = res.doc.nodes.filter((n) => n !== tx && n.type !== 'frame');
    expect(decor.length).toBe(letteringDecorNodes(tx, { decor: 'stars', seed: 2 }).length);
    expect(decor.every((n) => n.gen?.kind === 'lettering' && n.gen?.of?.[0] === 'tx1')).toBe(true);
    expect(res.doc.lettering?.paint).toBe('part');
    expect(res.doc.lettering?.decor).toBe('stars');
    expect(res.doc.lettering?.partColor).toBe('#FFB020');
    expect(res.doc.lettering?.seed).toBe(2);
    expect(res.log.join(' ')).toContain('Декор');
  });

  it('фото в буквах: fillImage, без декора — старые элементы снимаются', () => {
    const withStars = applyLettering(doc(), { paint: 'part', decor: 'stars' }, { targetId: 'tx1' }).doc;
    const starsCount = withStars.nodes.length;
    expect(starsCount).toBeGreaterThan(1);
    const res = applyLettering(withStars, { paint: 'photo', photo: 'city', decor: 'none' }, { targetId: 'tx1' });
    const tx = res.doc.nodes.find((n) => n.id === 'tx1') as TextNode & { fillImage?: string };
    expect(tx.fillImage).toBe('/photos/city.jpg');
    expect(tx.fill).toMatch(HEX);
    expect(res.doc.nodes.length).toBe(1);
    // возврат к обычному цвету убирает fillImage
    const back = applyLettering(res.doc, { paint: 'color', color: '#00FF00' }, { targetId: 'tx1' });
    const tx2 = back.doc.nodes.find((n) => n.id === 'tx1') as TextNode & { fillImage?: string };
    expect(tx2.fill).toBe('#00FF00');
    expect('fillImage' in tx2).toBe(false);
  });

  it('повторное применение заменяет декор того же текста', () => {
    const a = applyLettering(doc(), { decor: 'stars', seed: 1 }, { targetId: 'tx1' }).doc;
    const b = applyLettering(a, { decor: 'hearts', seed: 1 }, { targetId: 'tx1' }).doc;
    expect(b.nodes.filter((n) => n.gen?.kind === 'lettering').every((n) => n.gen?.decor === 'hearts')).toBe(true);
    expect(b.nodes.length).toBe(a.nodes.length - letteringDecorNodes(a.nodes[0], { decor: 'stars', seed: 1 }).length + letteringDecorNodes(b.nodes[0], { decor: 'hearts', seed: 1 }).length);
  });

  it('без текста создаётся надпись «Надпись · …», текст из настроек или опций', () => {
    const empty = doc({ nodes: [] });
    const d = applyLettering(empty, { decor: 'snow' });
    expect(d.ids.length).toBe(1);
    const created = d.doc.nodes.find((n) => n.id === d.ids[0]) as TextNode;
    expect(created.type).toBe('text');
    expect(created.name.startsWith(LETTERING_NODE_PREFIX)).toBe(true);
    expect(created.name).toContain('Снежинки');
    expect(created.text).toBe(LETTERING_SAMPLE_TEXT);
    expect(created.fill!.startsWith('linear-gradient(90deg, ')).toBe(true);
    expect(d.doc.nodes.some((n) => n.gen?.kind === 'lettering' && n.gen?.of?.[0] === created.id)).toBe(true);
    expect(d.doc.nodes.length).toBeGreaterThan(1);
    const own = applyLettering(empty, { text: 'С днём рождения!' }, {});
    const c2 = own.doc.nodes.find((n) => n.id === own.ids[0]) as TextNode;
    expect(c2.text).toBe('С днём рождения!');
    const opt = applyLettering(empty, {}, { text: 'Поздравляем!' });
    const c3 = opt.doc.nodes.find((n) => n.id === opt.ids[0]) as TextNode;
    expect(c3.text).toBe('Поздравляем!');
    // созданная надпись не считается примером-меткой
    expect(c3.gen?.example).toBeFalsy();
  });

  it('цель — выделение, фрейм или самая крупная надпись', () => {
    const two = doc({
      nodes: [
        textNode({ id: 'small', text: 'Подпись', fontSize: 28, w: 200 }),
        textNode({ id: 'big', text: 'Большой заголовок', fontSize: 120, w: 900 })
      ]
    });
    const bySel = applyLettering(two, { paint: 'color', color: '#FFFF00' }, { ids: ['small'] });
    expect(bySel.ids).toEqual(['small']);
    expect((bySel.doc.nodes.find((n) => n.id === 'small') as TextNode).fill).toBe('#FFFF00');
    expect((bySel.doc.nodes.find((n) => n.id === 'big') as TextNode).fill).toBe('#FFFFFF');
    const auto = applyLettering(two, { paint: 'color', color: '#FFFF00' }, {});
    expect(auto.ids).toEqual(['big']);
    const frame = doc({
      nodes: [
        {
          id: 'fr1',
          type: 'frame',
          name: 'Карточка',
          x: 0,
          y: 0,
          w: 400,
          h: 300,
          rotation: 0,
          opacity: 1,
          visible: true,
          locked: false,
          radius: 0,
          fill: null,
          stroke: null,
          strokeWidth: 1,
          children: [textNode({ id: 'intx', text: 'Внутри рамки' })]
        } as unknown as SceneNode
      ]
    });
    const inFrame = applyLettering(frame, { paint: 'color', color: '#00FFFF' }, { targetId: 'fr1' });
    expect(inFrame.ids).toEqual(['intx']);
  });

  it('applyLetteringStep и шаг генератора kind lettering', () => {
    const step = { op: 'generate', kind: 'lettering', paint: 'part', part: 'first', partColor: '#4CC9F0', decor: 'hearts', seed: 4, create: false, target: 'tx1' };
    const res = applyLetteringStep(doc(), step, []);
    expect(res.doc.nodes.find((n) => n.id === 'tx1')?.fill).toContain('#4CC9F0');
    expect(res.log.length).toBeGreaterThan(0);
    const g = applyGenerateStep(doc(), step as unknown as { op: 'generate'; kind: string }, ['tx1']);
    expect(g.doc.lettering?.decor).toBe('hearts');
    expect(g.doc.nodes.some((n) => n.gen?.decor === 'hearts')).toBe(true);
    // строковые числа из шаблонов плагина
    const str = applyLetteringStep(doc(), { paint: 'part', decorScale: '1.5', seed: '7' }, ['tx1']);
    expect(str.doc.lettering?.decorScale).toBe(1.5);
    expect(str.doc.lettering?.seed).toBe(7);
  });

  it('letteringPreview: мини-документ с одной надписью, эффектом и декором', () => {
    const pv = letteringPreview({ paint: 'photo', photo: 'tech', decor: 'confetti', seed: 2 }, doc(), { targetId: 'tx1' });
    const texts = pv.doc.nodes.filter((n) => n.type === 'text');
    expect(texts.length).toBe(1);
    expect(pv.doc.size.w).toBeGreaterThanOrEqual(420);
    expect(pv.doc.size.h).toBeGreaterThanOrEqual(260);
    expect(Number.isFinite(pv.doc.size.w) && Number.isFinite(pv.doc.size.h)).toBe(true);
    expect(pv.doc.background).toBe('#101216');
    expect(pv.title).toContain('Фото в буквах');
    expect(pv.title).toContain('Конфетти');
    const tx = texts[0] as TextNode & { fillImage?: string };
    expect(tx.fillImage).toBe('/photos/tech.jpg');
    expect(pv.doc.nodes.some((n) => n.gen?.kind === 'lettering')).toBe(true);
    // без узла на доске и с fresh — пример из настроек
    const fresh = letteringPreview({ paint: 'part', decor: 'snow', text: 'Ура, праздник!' }, doc(), { fresh: true });
    const ft = fresh.doc.nodes.find((n) => n.type === 'text') as TextNode;
    expect(ft.text).toBe('Ура, праздник!');
    expect(ft.fill!.startsWith('linear-gradient(90deg, ')).toBe(true);
    const noDoc = letteringPreview({ decor: 'stars', text: 'С праздником!' });
    expect(noDoc.doc.nodes.some((n) => n.type === 'text')).toBe(true);
    expect(noDoc.doc.background).toMatch(HEX);
    // фото с доски разрешается в адрес картинки
    const withImg = doc({
      nodes: [
        textNode(),
        { id: 'im5', type: 'image', name: 'Фото', x: 0, y: 0, w: 10, h: 10, rotation: 0, opacity: 1, visible: true, locked: false, radius: 0, fill: null, stroke: null, strokeWidth: 1, src: '/photos/food.jpg' } as unknown as SceneNode
      ]
    });
    const fromNode = letteringPreview({ paint: 'photo', photo: 'node:im5' }, withImg, { targetId: 'tx1' });
    const ftx = fromNode.doc.nodes.find((n) => n.type === 'text') as TextNode & { fillImage?: string };
    expect(ftx.fillImage).toBe('/photos/food.jpg');
  });

  it('letteringHtml: автономный HTML5 со встроенным SVG', () => {
    const html = letteringHtml({ paint: 'photo', photo: 'mountains', decor: 'stars' }, doc(), { targetId: 'tx1' });
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('lang="ru"');
    expect(html).toContain('<svg');
    expect(html).toContain('<pattern');
    expect(html).toContain('/photos/mountains.jpg');
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/href="https?:/);
    expect(html).not.toMatch(/src="https?:/);
    const grad = letteringHtml({ paint: 'part', part: 'last', partColor: '#FFB020', decor: 'none' }, doc(), { targetId: 'tx1' });
    expect(grad).toContain('<linearGradient');
    expect(grad).toContain('stop-color="#FFB020"');
    expect(grad).not.toContain('<pattern');
    const own = letteringHtml({ decor: 'hearts' }, doc(), { title: '<Тест> & "кавычки"' });
    expect(own).toContain('&lt;Тест&gt; &amp; &quot;кавычки&quot;');
  });

  it('HTML-экспорт: градиент и фото в буквах через background-clip:text', () => {
    const photoDoc = applyLettering(doc(), { paint: 'photo', photo: 'city', decor: 'none' }, { targetId: 'tx1' }).doc;
    const html = letteringHtml({ paint: 'photo', photo: 'city', decor: 'none' }, doc(), { targetId: 'tx1' });
    expect(html).toContain('preserveAspectRatio="xMidYMid slice"');
    expect(photoDoc.nodes.length).toBe(1);
    const tx = photoDoc.nodes[0] as TextNode & { fillImage?: string };
    expect(tx.fillImage).toBe('/photos/city.jpg');
    expect(tx.fill).toMatch(HEX);
  });
});

describe('lettering: плагин', () => {
  const plugin = BUILTIN_PLUGINS.find((p) => p.id === 'plug_lettering')!;
  const KEYS = ['paint', 'color', 'part', 'partColor', 'partText', 'photo', 'decor', 'decorColor', 'decorScale', 'seed', 'text'];

  it('плагин зарегистрирован со всеми полями', () => {
    expect(plugin).toBeTruthy();
    expect(plugin.name).toBe('Кастомизация шрифта');
    expect(plugin.description.length).toBeLessThanOrEqual(300);
    expect(plugin.when.length).toBeLessThanOrEqual(240);
    expect(plugin.sheetHint?.length ?? 0).toBeLessThanOrEqual(300);
    expect(plugin.params?.length).toBe(11);
    expect(plugin.params?.map((p) => p.id)).toEqual(KEYS);
    const paintParam = plugin.params!.find((p) => p.id === 'paint')!;
    expect(paintParam.options?.map((o) => o.value)).toEqual(LETTERING_PAINTS.map((p) => p.id));
    const partParam = plugin.params!.find((p) => p.id === 'part')!;
    expect(partParam.options?.map((o) => o.value)).toEqual(LETTERING_PARTS.map((p) => p.id));
    const decorParam = plugin.params!.find((p) => p.id === 'decor')!;
    expect(decorParam.options?.map((o) => o.value)).toEqual(LETTERING_DECORS.map((d) => d.id));
    const photoParam = plugin.params!.find((p) => p.id === 'photo')!;
    expect(photoParam.options?.length).toBe(17);
    expect(photoParam.options?.[0].value).toBe('auto');
    expect(plugin.presets?.length).toBe(12);
    for (const pr of plugin.presets ?? []) {
      expect(Object.keys(pr.values).sort()).toEqual([...KEYS].sort());
      expect(LETTERING_PAINTS.some((p) => p.id === pr.values.paint), pr.id).toBe(true);
      expect(LETTERING_DECORS.some((d) => d.id === pr.values.decor), pr.id).toBe(true);
      expect(LETTERING_PARTS.some((p) => p.id === pr.values.part), pr.id).toBe(true);
      expect(typeof pr.values.decorScale).toBe('number');
      expect(Number.isFinite(pr.values.decorScale), pr.id).toBe(true);
    }
    expect(sanitizeParams(plugin.params).length).toBe(11);
    expect(sanitizePresets(plugin.presets, plugin.params!).length).toBe(12);
    expect(plugin.ops?.length).toBe(1);
    expect((plugin.ops![0] as unknown as { kind: string }).kind).toBe('lettering');
    expect(plugin.tags?.length).toBeLessThanOrEqual(10);
    expect(plugin.version).toBe(1);
    expect(plugin.author).toBe('builtin');
  });

  it('значения по умолчанию и пресеты подставляются в шаг без шаблонов', () => {
    const def = pluginDefaults(plugin);
    expect(def.paint).toBe('part');
    expect(def.part).toBe('last');
    expect(def.decor).toBe('stars');
    expect(def.decorScale).toBe(1);
    expect(def.seed).toBe(1);
    expect(def.photo).toBe('auto');
    const ops1 = resolvePluginOps(plugin, def);
    expect(ops1.length).toBe(1);
    const step1 = ops1[0] as unknown as Record<string, unknown>;
    expect(JSON.stringify(step1)).not.toContain('{{');
    expect(step1.kind).toBe('lettering');
    expect(step1.paint).toBe('part');
    for (const pr of plugin.presets ?? []) {
      const ops = resolvePluginOps(plugin, pr.values);
      const step = ops[0] as unknown as Record<string, unknown>;
      expect(JSON.stringify(step), pr.id).not.toContain('{{');
      const res = applyGenerateStep(doc(), { ...(step as unknown as { op: 'generate'; kind: string }) }, ['tx1']);
      expect(res.doc.lettering?.paint, pr.id).toBe(pr.values.paint);
      expect(res.doc.lettering?.decor, pr.id).toBe(pr.values.decor);
      expect(res.doc.lettering?.part, pr.id).toBe(pr.values.part);
      expect(res.doc.lettering?.decorScale, pr.id).toBe(pr.values.decorScale);
      const tx = res.doc.nodes.find((n) => n.id === 'tx1') as TextNode & { fillImage?: string };
      if (pr.values.paint === 'photo') expect(tx.fillImage, pr.id).toBeTruthy();
      if (pr.values.paint === 'part') expect(tx.fill!.startsWith('linear-gradient(90deg, '), pr.id).toBe(true);
      const decorCount = res.doc.nodes.filter((n) => n.gen?.kind === 'lettering').length;
      if (pr.values.decor === 'none') expect(decorCount, pr.id).toBe(0);
      else expect(decorCount, pr.id).toBeGreaterThan(2);
    }
  });

  it('контракт инструментов укладывается в лимит и знает про lettering', () => {
    const c = toolContract();
    expect(c.length).toBeLessThan(9600);
    expect(c).toContain('lettering');
    expect(c).toContain('fork');
  });
});
