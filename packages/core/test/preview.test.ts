import { describe, expect, it } from 'vitest';
import {
  exportHtml,
  isAdaptiveCode,
  previewPages,
  previewSheetHtml,
  type Document,
  type Sheet
} from '../src/index';

function sheet(id: string, name: string, extra: Partial<Sheet> = {}): Sheet {
  return {
    id,
    name,
    w: 1200,
    h: 800,
    background: '#FFFFFF',
    nodes: [],
    ...extra
  };
}

function docWith(sheets: Sheet[], active = sheets[0].id): Document {
  const a = sheets.find((s) => s.id === active) ?? sheets[0];
  return {
    version: 1,
    size: { w: a.w, h: a.h },
    background: a.background,
    nodes: a.nodes,
    sheets,
    activeSheetId: a.id
  };
}

const codeSheet = sheet('s_code', 'Лендинг', {
  code: {
    html: '<main><h1 id="t">Привет</h1><button id="b" onclick="window.__n=(window.__n||0)+1">Жми</button></main>',
    css: '@media (max-width: 700px){ main{padding:12px} }\nmain{padding:48px}',
    js: 'console.log("ready");'
  }
});

const layerSheet = sheet('s_layers', 'Слои', {
  w: 800,
  h: 600,
  background: '#101010',
  nodes: [
    {
      id: 'n1',
      type: 'text',
      name: 'Заголовок',
      x: 20,
      y: 30,
      w: 300,
      h: 50,
      rotation: 0,
      opacity: 1,
      visible: true,
      locked: false,
      fill: '#FFFFFF',
      stroke: null,
      strokeWidth: 1,
      radius: 0,
      text: 'Слойный макет',
      fontSize: 32,
      fontWeight: 700,
      fontFamily: 'Arial',
      align: 'left',
      lineHeight: 1.2
    }
  ]
});

describe('браузерный просмотр макета: ядро', () => {
  it('адаптивность определяется по @media и @container', () => {
    expect(isAdaptiveCode(null)).toBe(false);
    expect(isAdaptiveCode({ html: '<div></div>', css: '', js: '' })).toBe(false);
    expect(isAdaptiveCode({ html: '', css: '@media (max-width:700px){.a{display:none}}', js: '' })).toBe(true);
    expect(isAdaptiveCode({ html: '<style>@container (min-width:400px){.a{color:red}}</style>', css: '', js: '' })).toBe(true);
  });

  it('previewPages перечисляет листы и помечает кодовые/адаптивные', () => {
    const doc = docWith([codeSheet, layerSheet], 's_code');
    const pages = previewPages(doc);
    expect(pages.map((p) => p.id)).toEqual(['s_code', 's_layers']);
    expect(pages[0]).toMatchObject({ name: 'Лендинг', code: true, adaptive: true, w: 1200, h: 800 });
    expect(pages[1]).toMatchObject({ name: 'Слои', code: false, adaptive: false, w: 800, h: 600 });
  });

  it('previewPages работает и с документом без листов', () => {
    const doc: Document = { version: 1, size: { w: 640, h: 480 }, background: '#fff', nodes: [] };
    const pages = previewPages(doc);
    expect(pages).toHaveLength(1);
    expect(pages[0]).toMatchObject({ id: 'sheet_1', name: 'Лист 1', code: false, adaptive: false, w: 640, h: 480 });
  });

  it('кодовый лист отдаётся страницей со скриптами и стилями листа', () => {
    const doc = docWith([codeSheet, layerSheet], 's_code');
    const html = previewSheetHtml(doc, 's_code', { title: 'Лендинг · браузер' });
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('<title>Лендинг · браузер</title>');
    expect(html).toContain('id="t"');
    expect(html).toContain('@media (max-width: 700px)');
    expect(html).toContain('console.log("ready");');
    expect(html).not.toContain('Слойный макет');
  });

  it('слоевой лист отдаётся статичной страницей своего размера', () => {
    const doc = docWith([codeSheet, layerSheet], 's_code');
    const html = previewSheetHtml(doc, 's_layers');
    expect(html).toContain('Слойный макет');
    expect(html).toContain('width:800px;height:600px');
    expect(html).toContain('#101010');
    expect(html).not.toContain('console.log("ready")');
    expect(html).toContain('<title>Слои</title>');
  });

  it('текст слоевого листа красится заливкой узла (а не остаётся чёрным)', () => {
    const doc = docWith([codeSheet, layerSheet], 's_layers');
    const html = previewSheetHtml(doc, 's_layers');
    expect(html).toContain('color:#FFFFFF');
  });

  it('без sheetId берётся активный лист, а неизвестный id — активный по умолчанию', () => {
    const doc = docWith([codeSheet, layerSheet], 's_code');
    expect(previewSheetHtml(doc)).toContain('id="t"');
    expect(previewSheetHtml(doc, 'нет-такого')).toContain('id="t"');
    expect(previewSheetHtml(doc, 's_layers')).toContain('Слойный макет');
  });

  it('совпадает с обычным экспортом для слоевого листа', () => {
    const doc = docWith([codeSheet, layerSheet], 's_layers');
    const html = previewSheetHtml(doc, 's_layers');
    const exp = exportHtml(doc);
    // Заголовок и значок вкладки зависят от имени листа — остальное совпадает.
    const clean = (s: string) => s.replace(/<title>.*?<\/title>/, '').replace(/<link rel="icon"[^>]*\/>\n?/, '');
    expect(clean(html)).toBe(clean(exp));
  });
});
