import { describe, expect, it } from 'vitest';
import {
  applyAutoLayout,
  autoLayoutOf,
  hasAutoLayout,
  layoutContainer,
  measureNodeHeight
} from '../src/autolayout';
import { layoutText, approximateTextWidth } from '../src/textLayout';
import type { Document, SceneNode } from '../src/types';

function text(id: string, text: string, size = 16, w = 200): SceneNode {
  return {
    id,
    type: 'text',
    name: text.slice(0, 20),
    x: 0,
    y: 0,
    w,
    h: 20,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    fill: '#0B0B0B',
    stroke: null,
    strokeWidth: 1,
    radius: 0,
    text,
    fontSize: size,
    fontWeight: 400,
    fontFamily: 'Manrope, system-ui, sans-serif',
    align: 'left',
    lineHeight: 1.25
  } as unknown as SceneNode;
}

function frame(id: string, children: SceneNode[], layout: unknown, w = 400, h = 400): SceneNode {
  return {
    id,
    type: 'frame',
    name: id,
    x: 0,
    y: 0,
    w,
    h,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    fill: '#FFFFFF',
    stroke: null,
    strokeWidth: 1,
    radius: 0,
    children,
    layout
  } as unknown as SceneNode;
}

describe('перенос текста', () => {
  it('длинный текст переносится по ширине', () => {
    const long = 'Очень длинный текст, который точно не поместится в узкую колонку и должен перенестись.';
    const res = layoutText(long, { fontSize: 15, width: 200 });
    expect(res.lines.length).toBeGreaterThan(1);
    expect(res.height).toBeGreaterThan(15 * 1.25);
  });

  it('короткий текст остаётся в одну строку', () => {
    const res = layoutText('Коротко', { fontSize: 16, width: 400 });
    expect(res.lines.length).toBe(1);
    expect(res.lines[0]).toBe('Коротко');
  });

  it('перенос не ломает слова посередине', () => {
    const res = layoutText('слово', { fontSize: 20, width: 30 });
    expect(res.lines.length).toBeGreaterThan(1);
    // Каждая часть — кусок исходного слова, без пробелов.
    expect(res.lines.join('')).toBe('слово');
  });

  it('ширина строки растёт с кеглем', () => {
    expect(approximateTextWidth('Привет', 32)).toBeGreaterThan(
      approximateTextWidth('Привет', 16)
    );
  });
});

describe('авто-лейаут', () => {
  it('колонка ставит детей друг под другом', () => {
    const f = frame(
      'f1',
      [text('t1', 'Первый'), text('t2', 'Второй')],
      { direction: 'column', gap: 16, padding: [0, 0, 0, 0], align: 'start', justify: 'start' },
      400,
      400
    );
    const out = layoutContainer(f);
    const kids = (out as unknown as { children: SceneNode[] }).children;
    expect(kids[1].y).toBeGreaterThan(kids[0].y);
    // Второй начинается ниже первого: наезда нет.
    expect(kids[1].y).toBeGreaterThanOrEqual(kids[0].y + kids[0].h);
  });

  it('зазор между детьми соблюдается', () => {
    const f = frame(
      'f1',
      [text('t1', 'Первый'), text('t2', 'Второй')],
      { direction: 'column', gap: 30, padding: [0, 0, 0, 0], align: 'start', justify: 'start' },
      400,
      400
    );
    const kids = (layoutContainer(f) as unknown as { children: SceneNode[] }).children;
    expect(kids[1].y - (kids[0].y + kids[0].h)).toBeCloseTo(30, 0);
  });

  it('поля контейнера сдвигают детей', () => {
    const f = frame(
      'f1',
      [text('t1', 'Первый')],
      { direction: 'column', gap: 0, padding: [24, 32, 24, 32], align: 'start', justify: 'start' },
      400,
      400
    );
    const kids = (layoutContainer(f) as unknown as { children: SceneNode[] }).children;
    expect(kids[0].x).toBe(32);
    expect(kids[0].y).toBe(24);
  });

  it('ряд ставит детей слева направо', () => {
    const f = frame(
      'f1',
      [text('t1', 'Первый', 16, 100), text('t2', 'Второй', 16, 100)],
      { direction: 'row', gap: 20, padding: [0, 0, 0, 0], align: 'start', justify: 'start' },
      400,
      200
    );
    const kids = (layoutContainer(f) as unknown as { children: SceneNode[] }).children;
    expect(kids[1].x).toBeGreaterThan(kids[0].x + kids[0].w - 1);
  });

  it('высота текста считается по переносу, а не «на глаз»', () => {
    const t = text('t1', 'Очень длинный текст для узкой колонки, который перенесётся на несколько строк.', 15, 100);
    const h = measureNodeHeight(t, 100);
    expect(h).toBeGreaterThan(15 * 1.25 * 2);
  });

  it('авто-лейаут виден в узле', () => {
    const f = frame('f1', [], { direction: 'column', gap: 8 });
    expect(hasAutoLayout(f)).toBe(true);
    expect(autoLayoutOf(f)?.direction).toBe('column');
    const plain = frame('f2', [], undefined);
    expect(hasAutoLayout(plain)).toBe(false);
    expect(autoLayoutOf(plain)).toBeNull();
  });

  it('раскладка документа не ломает обычные узлы', () => {
    const doc: Document = {
      version: 1,
      size: { w: 1200, h: 800 },
      background: '#FFFFFF',
      nodes: [text('t1', 'Обычный текст')]
    };
    const out = applyAutoLayout(doc);
    expect(out.nodes.length).toBe(1);
    expect(out.nodes[0].x).toBe(doc.nodes[0].x);
  });
});
