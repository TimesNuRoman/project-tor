import { describe, expect, it } from 'vitest';
import { runTool } from '../src/tools';
import { buildStrokes, profileWidths, taperOutline, withAlpha } from '../src/brush';
import { readOpacityProfile, readSizeProfile } from '../src/paint';
import type { Document } from '../src/types';

function doc(): Document {
  return {
    version: 1,
    size: { w: 1200, h: 800 },
    background: '#FFFFFF',
    nodes: []
  };
}

describe('нажим кисти', () => {
  it('толщина по профилю: тонко — раздувается — выдыхается', () => {
    const w = profileWidths(3, 100, { start: 0.2, mid: 1, end: 0.3 });
    expect(w[0]).toBeCloseTo(20);
    expect(w[1]).toBeCloseTo(100);
    expect(w[2]).toBeCloseTo(30);
  });

  it('контур переменной толщины строится', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 50, y: 20 },
      { x: 100, y: 0 }
    ];
    const d = taperOutline(pts, profileWidths(3, 20, { start: 0.1, mid: 1, end: 0.1 }));
    expect(d.startsWith('M')).toBe(true);
    expect(d.endsWith('Z')).toBe(true);
  });

  it('краска кистью даёт нажим, а не ровную линию', () => {
    const strokes = buildStrokes(
      [
        { x: 0, y: 0 },
        { x: 60, y: 10 },
        { x: 120, y: 0 }
      ],
      'brush',
      40,
      { sizeProfile: { start: 0.15, mid: 1, end: 0.2 }, color: '#8A4B2A' }
    );
    expect(strokes.length).toBe(1);
    expect(strokes[0].fill).toBe(true);
    expect(strokes[0].paint).toBeUndefined();
  });

  it('прозрачность вдоль мазка даёт градиент', () => {
    const strokes = buildStrokes(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 }
      ],
      'brush',
      20,
      { color: '#8A4B2A', opacityProfile: { start: 0.1, end: 0.9 } }
    );
    expect(strokes[0].paint).toContain('linear-gradient');
    expect(strokes[0].paint).toContain('rgba');
  });

  it('растушёвка края добавляет размытие', () => {
    const strokes = buildStrokes(
      [
        { x: 0, y: 0 },
        { x: 80, y: 0 }
      ],
      'brush',
      30,
      { edgeSoftness: 1 }
    );
    expect(strokes[0].filter).toContain('blur');
  });

  it('изгиб и блуждание меняют траекторию', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 100, y: 0 }
    ];
    const plain = buildStrokes(pts, 'pen', 4, {});
    const curved = buildStrokes(pts, 'pen', 4, { curvature: 1 });
    expect(curved[0].d).not.toBe(plain[0].d);
    const wobbled = buildStrokes(pts, 'pen', 4, { wobble: 8 });
    expect(wobbled[0].d).not.toBe(plain[0].d);
  });

  it('кисть с ворсом даёт несколько штрихов', () => {
    const strokes = buildStrokes(
      [
        { x: 0, y: 0 },
        { x: 80, y: 10 }
      ],
      'bristle',
      20,
      {}
    );
    expect(strokes.length).toBeGreaterThan(1);
  });

  it('alpha добавляется к цвету', () => {
    expect(withAlpha('#14161A', 0.5)).toBe('rgba(20,22,26,0.500)');
    expect(withAlpha('rgba(1,2,3,0.9)', 0.2)).toBe('rgba(1,2,3,0.200)');
  });
});

describe('чтение параметров', () => {
  it('профиль нажима читается из массива и объекта', () => {
    expect(readSizeProfile([0.2, 1, 0.3])).toEqual({ start: 0.2, mid: 1, end: 0.3 });
    expect(readSizeProfile({ start: 0.5, mid: 0.8, end: 0.1 })).toEqual({
      start: 0.5,
      mid: 0.8,
      end: 0.1
    });
    expect(readSizeProfile(4)).toEqual({ start: 4, mid: 4, end: 4 });
    expect(readSizeProfile(undefined)).toBeUndefined();
  });

  it('профиль прозрачности читается и ограничивается единицей', () => {
    expect(readOpacityProfile([0.1, 0.9])).toEqual({ start: 0.1, end: 0.9 });
    expect(readOpacityProfile(2)).toEqual({ start: 1, end: 1 });
  });
});

describe('инструменты: мазки пачкой, слои, blend', () => {
  it('add_strokes рисует пачку мазков одним вызовом', () => {
    const strokes = [
      { points: '100,100 200,150 300,120', brush: 'brush', size: 30, color: '#8A4B2A', opacity: 0.14 },
      { points: '100,200 200,250 300,220', brush: 'watercolor', size: 20, color: '#4A5B6A', opacity: 0.1 }
    ];
    const res = runTool(doc(), { tool: 'add_strokes', args: { strokes: JSON.stringify(strokes) } });
    expect(res.doc.nodes.length).toBeGreaterThanOrEqual(2);
    expect(res.summary).toContain('Мазков');
  });

  it('add_strokes принимает нажим, растушёвку и прозрачность', () => {
    const strokes = [
      {
        points: '10,10 100,40 200,20',
        brush: 'brush',
        size: 24,
        color: '#8A4B2A',
        sizeProfile: [0.2, 1, 0.3],
        opacityProfile: [0.1, 0.8],
        edgeSoftness: 0.6
      }
    ];
    const res = runTool(doc(), { tool: 'add_strokes', args: { strokes: JSON.stringify(strokes) } });
    const node = res.doc.nodes[0] as unknown as { fill: string | null; filters?: string };
    expect(node.fill).toContain('linear-gradient');
    expect(node.filters).toContain('blur');
  });

  it('слой создаётся и получает плотность и blend', () => {
    const created = runTool(doc(), {
      tool: 'create_layer',
      args: { name: 'Тени', blend: 'multiply', opacity: 0.6 }
    });
    const layerId = created.nodeId!;
    expect(created.doc.layers?.length).toBe(1);
    const updated = runTool(created.doc, {
      tool: 'set_layer',
      args: { id: layerId, opacity: 0.25, blend: 'overlay' }
    });
    const layer = updated.doc.layers?.[0];
    expect(layer?.opacity).toBe(0.25);
    expect(layer?.blend).toBe('overlay');
  });

  it('мазки ложатся в слой', () => {
    const created = runTool(doc(), { tool: 'create_layer', args: { name: 'Слой' } });
    const layerId = created.nodeId!;
    const painted = runTool(created.doc, {
      tool: 'add_strokes',
      args: {
        strokes: JSON.stringify([{ points: '10,10 100,40', brush: 'brush', size: 10, layer: layerId }])
      }
    });
    expect(painted.doc.nodes[0].layerId).toBe(layerId);
  });

  it('blend-режим ставится узлу', () => {
    const base = doc();
    const withRect = runTool(base, { tool: 'add_rect', args: { x: 0, y: 0, w: 100, h: 100 } });
    const id = withRect.nodeId!;
    const res = runTool(withRect.doc, { tool: 'set_blend', args: { id, blend: 'multiply' } });
    expect(res.doc.nodes[0].blend).toBe('multiply');
  });

  it('узлы переносятся в слой', () => {
    const base = runTool(doc(), { tool: 'add_rect', args: { x: 0, y: 0, w: 100, h: 100 } });
    const created = runTool(base.doc, { tool: 'create_layer', args: { name: 'Слой' } });
    const res = runTool(created.doc, {
      tool: 'assign_layer',
      args: { ids: base.nodeId!, layer: created.nodeId! }
    });
    expect(res.doc.nodes[0].layerId).toBe(created.nodeId);
  });

  it('текстура создаётся одним узлом', () => {
    const res = runTool(doc(), {
      tool: 'texture',
      args: { type: 'impasto', x: 0, y: 0, w: 400, h: 300, density: 0.3, color: '#6B7280' }
    });
    const node = res.doc.nodes[0] as unknown as { type: string; children: unknown[] };
    expect(node.type).toBe('group');
    expect(node.children.length).toBeGreaterThan(0);
  });

  it('заливка кистью даёт много мазков', () => {
    const res = runTool(doc(), {
      tool: 'fill_with_brush',
      args: { x: 0, y: 0, w: 200, h: 200, brush: 'watercolor', density: 0.3 }
    });
    expect(res.doc.nodes.length).toBeGreaterThan(3);
  });
});
