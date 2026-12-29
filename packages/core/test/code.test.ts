import { describe, expect, it } from 'vitest';
import {
  buildAgentContext,
  codeContext,
  codeDocument,
  codeFromPage,
  codeIsEmpty,
  codeLineCount,
  codeOutline,
  codeSummary,
  codeSvg,
  codeText,
  emptyCode,
  exportHtml,
  exportSvg,
  isCodeSheet,
  normalizeCode,
  patchCode,
  projectBrief,
  projectDigest,
  projectStats,
  runTool,
  setSheetCode,
  sheetCode,
  xhtmlLite,
  type Document,
  type SheetCode
} from '../src/index';

function empty(): Document {
  return { version: 1, size: { w: 1440, h: 900 }, background: '#FFFFFF', nodes: [] };
}

const page: SheetCode = {
  html: '<section class="hero"><h1>Студия</h1><img src="a.png" alt="open the door"><br></section>',
  css: '.hero{display:flex;gap:24px}\n.hero h1{font-size:72px}',
  js: 'document.querySelector(".hero").dataset.ready = "1";'
};

describe('код листа: ядро', () => {
  it('normalizeCode: строки, переводы строк, обрезка, мусор не ломает', () => {
    expect(normalizeCode({ html: '  <p>привет</p>\r\n', css: 42, js: null })).toEqual({
      html: '<p>привет</p>',
      css: '',
      js: ''
    });
    expect(normalizeCode(undefined)).toEqual(emptyCode());
    expect(normalizeCode('строка')).toEqual(emptyCode());
    expect(codeIsEmpty(normalizeCode({ html: '   ' }))).toBe(true);
    const big = normalizeCode({ html: 'x'.repeat(500000) });
    expect(big.html.length).toBe(200000);
  });

  it('setSheetCode: лист без листов, чужой лист, сброс к блокам', () => {
    const d0 = empty();
    expect(isCodeSheet(d0)).toBe(false);
    const d1 = setSheetCode(d0, page);
    expect(d1.sheets?.length).toBe(1);
    expect(isCodeSheet(d1)).toBe(true);
    expect(sheetCode(d1)).toEqual(page);
    // исходный документ не меняется
    expect(isCodeSheet(d0)).toBe(false);

    const d2 = setSheetCode(d1, null);
    expect(isCodeSheet(d2)).toBe(false);
    expect(d2.sheets?.[0].code).toBeUndefined();

    // два листа: код только на втором
    const two: Document = {
      ...d1,
      sheets: [
        { id: 'sheet_1', name: 'Первый', w: 1440, h: 900, background: '#FFFFFF', nodes: [] },
        { id: 'sheet_2', name: 'Второй', w: 1440, h: 900, background: '#FFFFFF', nodes: [] }
      ],
      activeSheetId: 'sheet_1'
    };
    const withCode = setSheetCode(two, page, 'sheet_2');
    expect(isCodeSheet(withCode)).toBe(false);
    expect(sheetCode(withCode, 'sheet_2')).toEqual(page);
  });

  it('patchCode: замена первого вхождения, ошибки без изменений', () => {
    const c: SheetCode = { html: '<h1>Старое</h1><p>Старое</p>', css: '', js: '' };
    const r = patchCode(c, 'html', 'Старое', 'Новое');
    expect(r.error).toBeUndefined();
    expect(r.found).toBe(2);
    expect(r.code.html).toBe('<h1>Новое</h1><p>Старое</p>');

    const once = patchCode(c, 'html', '<h1>Старое</h1>', '<h1>Новое</h1>');
    expect(once.found).toBe(1);
    expect(c.html).toBe('<h1>Старое</h1><p>Старое</p>');

    const miss = patchCode(c, 'css', '.hero', '.x');
    expect(miss.error).toContain('не найден');
    expect(miss.code).toBe(c);

    const emptyFind = patchCode(c, 'html', '', 'x');
    expect(emptyFind.error).toContain('find');

    const del = patchCode(c, 'js', 'a()', '');
    expect(del.error).toContain('не найден');
  });

  it('codeDocument: страница для iframe с css и js, закрывающие теги не ломают', () => {
    const out = codeDocument({ html: '<p>x</p>', css: 'p{color:red}', js: 'a = "</script>"' }, {
      title: 'Макет & Co',
      w: 1440,
      h: 900,
      background: '#0B0B0B'
    });
    expect(out).toContain('<!doctype html>');
    expect(out).toContain('<title>Макет &amp; Co</title>');
    expect(out).toContain('min-width:1440px;min-height:900px;background:#0B0B0B');
    expect(out).toContain('p{color:red}');
    expect(out).toContain('<p>x</p>');
    expect(out).toContain('<\\/script>');
    expect(out.split('</script>').length - 1).toBe(1);
    expect(codeDocument({ html: '', css: '', js: '' })).not.toContain('<script>');
  });

  it('codeContext: куски с лимитом и подсказкой продолжить', () => {
    const long: SheetCode = { html: 'a'.repeat(500), css: 'b'.repeat(50), js: '' };
    const ctx = codeContext(long, { htmlMax: 200, cssMax: 200 });
    expect(ctx).toContain('HTML (500 симв.)');
    expect(ctx).toContain('code read offset=200');
    expect(ctx).toContain('JS: (пусто)');
    expect(codeContext(long, { htmlMax: 200, offset: 400 })).toContain('a'.repeat(100));
    expect(codeLineCount({ html: '1\n2\n3', css: '', js: 'x' })).toEqual({ html: 3, css: 0, js: 1 });
    expect(codeSummary({ html: '1\n2', css: '', js: '' })).toBe('HTML 2 строк, CSS 0 строк, JS 0 строк');
  });

  it('codeText, codeOutline, codeFromPage', () => {
    expect(codeText(page)).toBe('Студия');
    expect(codeOutline(page)).toBe('section.hero · h1');
    expect(codeText(null)).toBe('');
    const src = codeFromPage(
      '<!doctype html><html><head><title>T</title><style>.a{color:red}</style></head>' +
        '<body><div class="a">текст</div><script>var x = 1;</script><script src="x.js"></script></body></html>'
    );
    expect(src.html).toBe('<div class="a">текст</div>');
    expect(src.css).toBe('.a{color:red}');
    expect(src.js).toBe('var x = 1;');
    expect(codeFromPage('')).toEqual(emptyCode());
  });

  it('xhtmlLite и codeSvg: пустые теги закрыты, голый & экранирован, атрибуты без значения', () => {
    const out = xhtmlLite('<img src="a.png" alt="open the door"><br><input disabled><p>Цена &gt; 100 & руб</p>');
    expect(out).toContain('<img src="a.png" alt="open the door" />');
    expect(out).toContain('<br />');
    expect(out).toContain('disabled="true"');
    expect(out).toContain('&amp; руб');
    expect(out).toContain('&gt;');
    const svg = codeSvg({ html: '<p>x</p><br>', css: 'p{color:red}', js: '' }, { w: 1440, h: 900, background: '#fff' });
    expect(svg).toContain('<foreignObject');
    expect(svg).toContain('xmlns="http://www.w3.org/1999/xhtml"');
    expect(svg).toContain('<br />');
  });

  it('buildAgentContext: на кодовом листе агент видит исходник, а не дерево блоков', () => {
    const doc = setSheetCode(empty(), page);
    const ctx = buildAgentContext(doc);
    expect(ctx).toContain('РЕЖИМ КОДА');
    expect(ctx).toContain('<section class="hero">');
    expect(ctx).toContain('.hero{display:flex;gap:24px}');
    expect(ctx).toContain('code patch');
    expect(ctx).not.toContain('(пусто)');
  });

  it('runTool: на кодовом листе блоки заблокированы, code работает', () => {
    const doc = setSheetCode(empty(), page);
    const blocked = runTool(doc, { tool: 'add_frame', args: { name: 'X', x: 0, y: 0, w: 100, h: 100 } });
    expect(blocked.doc).toBe(doc);
    expect(blocked.summary).toContain('режиме кода');

    const allowed = runTool(doc, { tool: 'write_note', args: { text: 'ок', agent: 'Критик' } });
    expect(allowed.doc.notes?.length).toBe(1);

    const read = runTool(doc, { tool: 'code', args: { action: 'read' } });
    expect(read.summary).toContain('<section class="hero">');

    const patched = runTool(doc, { tool: 'code', args: { action: 'patch', target: 'html', find: '<h1>Студия</h1>', replace: '<h1>Бюро</h1>' } });
    expect(patched.summary).toContain('Заменено в html');
    expect(sheetCode(patched.doc)?.html).toContain('<h1>Бюро</h1>');

    const miss = runTool(doc, { tool: 'code', args: { action: 'patch', target: 'css', find: 'нет', replace: 'x' } });
    expect(miss.summary).toContain('не найден');
    expect(miss.doc).toBe(doc);

    const bad = runTool(doc, { tool: 'code', args: { action: 'patch', target: 'php', find: 'a', replace: 'b' } });
    expect(bad.summary).toContain('html, css или js');

    const unknown = runTool(doc, { tool: 'code', args: { action: 'dance' } });
    expect(unknown.summary).toContain('write, patch, read, clear');
  });

  it('runTool: code write и clear на пустом листе', () => {
    const w = runTool(empty(), { tool: 'code', args: { action: 'write', html: '<h1>Привет</h1>', css: 'h1{color:red}' } });
    expect(w.summary).toContain('Код листа записан');
    expect(isCodeSheet(w.doc)).toBe(true);
    expect(sheetCode(w.doc)?.js).toBe('');

    // запись только js не стирает html и css
    const w2 = runTool(w.doc, { tool: 'code', args: { action: 'write', js: 'console.log(1)' } });
    expect(sheetCode(w2.doc)).toEqual({ html: '<h1>Привет</h1>', css: 'h1{color:red}', js: 'console.log(1)' });

    const cleared = runTool(w2.doc, { tool: 'code', args: { action: 'clear' } });
    expect(isCodeSheet(cleared.doc)).toBe(false);
    expect(cleared.summary).toContain('режиме блоков');

    const none = runTool(empty(), { tool: 'code', args: { action: 'clear' } });
    expect(none.summary).toContain('уже в режиме блоков');
  });

  it('экспорт и сводки проекта учитывают код', () => {
    const doc = setSheetCode(empty(), page);
    const html = exportHtml(doc, { title: 'Код' });
    expect(html).toContain('<section class="hero">');
    expect(html).toContain('.hero{display:flex');
    expect(exportSvg(doc)).toContain('<foreignObject');

    const st = projectStats(doc);
    expect(st.codeSheets).toBe(1);
    expect(st.codeLines).toBeGreaterThan(0);
    expect(projectDigest(doc)).toContain('Студия');
    const brief = projectBrief({ id: 'lp_1', title: 'Сайт', kind: 'local', doc });
    expect(brief).toContain('код:');
    expect(brief).not.toContain('объектов 0');
  });
});
