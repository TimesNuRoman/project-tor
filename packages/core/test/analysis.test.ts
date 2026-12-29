import { describe, expect, it } from 'vitest';
import { analyzeCanvas, describeAnalysis } from '../src/analysis';
import { runTool } from '../src/tools';
import type { Document } from '../src/types';

function doc(): Document {
  return {
    version: 1,
    size: { w: 1200, h: 800 },
    background: '#FFFFFF',
    nodes: []
  };
}

describe('анализ доски как картины', () => {
  it('тон по зонам и гистограмма считаются', () => {
    const d = doc();
    d.nodes.push({
      id: 'n1',
      type: 'rect',
      name: 'Свет',
      x: 0,
      y: 0,
      w: 400,
      h: 260,
      rotation: 0,
      opacity: 1,
      visible: true,
      locked: false,
      fill: '#F7F9FB',
      stroke: null,
      strokeWidth: 1,
      radius: 0
    } as unknown as Document['nodes'][number]);
    d.nodes.push({
      id: 'n2',
      type: 'rect',
      name: 'Тень',
      x: 800,
      y: 540,
      w: 300,
      h: 200,
      rotation: 0,
      opacity: 1,
      visible: true,
      locked: false,
      fill: '#241A12',
      stroke: null,
      strokeWidth: 1,
      radius: 0
    } as unknown as Document['nodes'][number]);
    const a = analyzeCanvas(d, 3, 3);
    expect(a.zones.length).toBe(2);
    expect(a.holes.length).toBe(7);
    expect(a.histogram.reduce((s, n) => s + n, 0)).toBe(2);
    expect(a.contrast).toBeGreaterThan(5);
    const text = describeAnalysis(a);
    expect(text).toContain('дыры'.toUpperCase().slice(0, 0) + 'Дыры');
  });

  it('инструмент analyze_canvas отвечает текстом', () => {
    const res = runTool(doc(), { tool: 'analyze_canvas', args: {} });
    expect(res.summary.length).toBeGreaterThan(10);
    expect(res.summary).toContain('тон');
  });
});

describe('слои и маски', () => {
  it('слой получает маску и blend', () => {
    const created = runTool(doc(), {
      tool: 'create_layer',
      args: { name: 'Тени', blend: 'multiply', opacity: 0.5, mask: 'n_mask' }
    });
    const layer = created.doc.layers?.[0];
    expect(layer?.blend).toBe('multiply');
    expect(layer?.opacity).toBe(0.5);
    expect(layer?.maskId).toBe('n_mask');
  });

  it('список слоёв виден агенту', () => {
    const created = runTool(doc(), { tool: 'create_layer', args: { name: 'Слой' } });
    const res = runTool(created.doc, { tool: 'list_layers', args: {} });
    expect(res.summary).toContain('Слой');
  });

  it('референс требует картинку на доске', () => {
    const res = runTool(doc(), { tool: 'read_reference', args: { id: 'нет' } });
    expect(res.summary).toContain('не найдена');
  });
});
