import { describe, expect, it } from 'vitest';
import {
  buildAgentContext,
  cssGet,
  cssOutline,
  cssRemoveRule,
  cssSetProp,
  htmlGet,
  htmlInsert,
  htmlMove,
  htmlOutline,
  htmlOutlineText,
  htmlRemoveElement,
  htmlSetElement,
  htmlSetText,
  parseCssRules,
  parseHtmlElements,
  parseSelector,
  runTool,
  setSheetCode,
  type Document
} from '../src/index';

function empty(): Document {
  return { version: 1, size: { w: 1440, h: 900 }, background: '#FFFFFF', nodes: [] };
}

const PAGE = [
  '<header class="top"><a class="logo" href="/">Студия</a></header>',
  '<section id="hero" class="hero">',
  '  <h1>Дизайн интерфейсов</h1>',
  '  <p class="lead">Собираем сайты, которые продают</p>',
  '  <a class="btn" href="#order">Заказать</a>',
  '</section>',
  '<section class="works"><h2>Работы</h2><div class="card"><h3>Проект А</h3><p>Описание</p></div><div class="card"><h3>Проект Б</h3><p>Описание</p></div></section>',
  '<footer id="contacts"><p>Минск, ул. Пример, 1</p></footer>'
].join('\n');

const CSS = [
  ':root { --ink: #12161c; }',
  '.hero { display: grid; gap: 24px; color: #fff; }',
  '.hero h1 { font-size: 64px; }',
  '@media (max-width: 760px) { .hero { gap: 12px; } }',
  '.btn { padding: 14px 22px; background: #ff4d2e; }'
].join('\n');

describe('codeEdit: разметка по селекторам', () => {
  it('parseSelector: #id, .class, tag, tag.class, :nth(N)', () => {
    expect(parseSelector('#hero')).toEqual({ id: 'hero', classes: [] });
    expect(parseSelector('section.hero')).toEqual({ tag: 'section', id: undefined, classes: ['hero'], nth: undefined });
    expect(parseSelector('.card:nth(2)')).toEqual({ classes: ['card'], nth: 2 });
    expect(parseSelector('p')).toEqual({ tag: 'p', classes: [] });
    expect(parseSelector('!!')).toBeNull();
    expect(parseSelector('')).toBeNull();
  });

  it('parseHtmlElements: позиции элемента, вложенность, void-теги', () => {
    const els = parseHtmlElements('<div class="a"><img src="x.png"><p>Текст</p></div>');
    const div = els.find((e) => e.tag === 'div')!;
    expect(div.classes).toEqual(['a']);
    expect(div.closed).toBe(true);
    const img = els.find((e) => e.tag === 'img')!;
    expect(img.closed).toBe(true);
    expect(img.end).toBe(img.openEnd);
    const p = els.find((e) => e.tag === 'p')!;
    expect(p.parent!.tag).toBe('div');
    expect(p.depth).toBe(1);
  });

  it('htmlOutline: блоки верхнего уровня с селекторами и заголовками', () => {
    const blocks = htmlOutline(PAGE);
    expect(blocks.map((b) => b.selector)).toEqual(['header.top', '#hero', 'section.works', '#contacts']);
    expect(blocks[1].label).toBe('Дизайн интерфейсов');
    expect(blocks[1].chars).toBeGreaterThan(50);
    const text = htmlOutlineText(PAGE);
    expect(text).toContain('#hero');
    expect(text).toContain('Дизайн интерфейсов');
  });

  it('htmlOutline: одна обёртка — показывает её детей', () => {
    const wrapped = '<div class="page"><section id="a"><h1>Один</h1></section><section id="b"><h1>Два</h1></section></div>';
    expect(htmlOutline(wrapped).map((b) => b.selector)).toEqual(['#a', '#b']);
  });

  it('htmlSetText: меняет только текст внутри элемента', () => {
    const res = htmlSetText(PAGE, '#hero h1', 'Новый заголовок');
    expect(res.error).toBeUndefined();
    expect(res.next).toContain('<h1>Новый заголовок</h1>');
    expect(res.next).toContain('<p class="lead">Собираем сайты');
    expect(htmlSetText(PAGE, 'nope', 'x').error).toContain('не найден');
    expect(htmlSetText('<img src="x.png">', 'img', 'x').error).toContain('содержимого');
  });

  it('htmlSetElement и htmlRemoveElement: замена и удаление элемента целиком', () => {
    const set = htmlSetElement(PAGE, '#contacts', '<footer id="contacts"><p>Гомель</p></footer>');
    expect(set.next).toContain('<footer id="contacts"><p>Гомель</p></footer>');
    expect(set.next).not.toContain('Минск');
    const rm = htmlRemoveElement(PAGE, 'header.top');
    expect(rm.next).not.toContain('<header');
    expect(rm.next).toContain('id="hero"');
  });

  it('htmlInsert: after/before рядом с ref, start/end внутрь ref или в документ', () => {
    const after = htmlInsert(PAGE, '<section id="new">Новый</section>', '#hero', 'after');
    expect(after.next!.indexOf('</section>\n<section id="new">')).toBeGreaterThan(0);
    const before = htmlInsert(PAGE, '<section id="new"></section>', 'footer', 'before');
    expect(before.next!.indexOf('<section id="new"></section>')).toBeLessThan(before.next!.indexOf('<footer'));
    const inside = htmlInsert(PAGE, '<p class="note">Ниже</p>', '#hero', 'end');
    expect(inside.next!.indexOf('<p class="note">Ниже</p>\n</section>')).toBeGreaterThan(0);
    const end = htmlInsert(PAGE, '<section id="tail"></section>', '', 'end');
    expect(end.next!.trimEnd().endsWith('<section id="tail"></section>')).toBe(true);
  });

  it('htmlGet: возвращает элемент целиком с обрезкой', () => {
    const got = htmlGet(PAGE, '.btn');
    expect(got.info).toContain('Заказать');
    expect(htmlGet(PAGE, '#missing').error).toContain('не найден');
  });
});

describe('codeEdit: стили по селектору', () => {
  it('parseCssRules и cssOutline: правила, включая @media', () => {
    const rules = parseCssRules(CSS);
    expect(rules.map((r) => r.selector)).toContain(':root');
    expect(rules.map((r) => r.selector)).toContain('.hero h1');
    expect(rules.filter((r) => r.media.includes('@media')).length).toBe(1);
    const out = cssOutline(CSS);
    expect(out).toContain('.hero');
    expect(out).toContain('@media');
  });

  it('cssSetProp: меняет свойство, добавляет новое, убирает пустым значением', () => {
    const changed = cssSetProp(CSS, '.hero', 'gap', '40px');
    expect(changed.next).toContain('gap: 40px');
    expect(changed.next).not.toContain('gap: 24px');
    const added = cssSetProp(CSS, '.hero', 'padding', '32px');
    expect(added.next).toContain('padding: 32px');
    expect(added.next).toContain('display: grid');
    const removed = cssSetProp(CSS, '.btn', 'background', '');
    expect(removed.next).not.toContain('background: #ff4d2e');
    expect(removed.next).toContain('padding: 14px 22px');
  });

  it('cssSetProp: новое правило, если селектора нет; ошибки на пустом селекторе', () => {
    const added = cssSetProp(CSS, '.price', 'font-size', '24px');
    expect(added.next).toContain('.price { font-size: 24px; }');
    expect(cssSetProp(CSS, '', 'color', 'red').error).toContain('selector');
    expect(cssSetProp(CSS, '.hero', 'не свойство', '1').error).toContain('Свойство');
    expect(cssSetProp(CSS, '.nope', 'color', '').error).toContain('не найдено');
  });

  it('cssGet и cssRemoveRule: правило целиком и удаление', () => {
    expect(cssGet(CSS, '.hero').info).toContain('display: grid');
    expect(cssGet(CSS, '.hero').info).toContain('@media'.length ? '{' : '');
    expect(cssGet(CSS, '.missing').error).toContain('не найдено');
    const rm = cssRemoveRule(CSS, '.btn');
    expect(rm.next).not.toContain('.btn');
    expect(rm.next).toContain('.hero h1');
  });
});

describe('codeEdit: инструменты html и css в runTool и краткий контекст', () => {
  it('runTool html: outline, text, insert, remove', () => {
    const doc = setSheetCode(empty(), { html: PAGE, css: CSS, js: '' });
    const outline = runTool(doc, { tool: 'html', args: { action: 'outline' } });
    expect(outline.summary).toContain('#hero');

    const text = runTool(doc, { tool: 'html', args: { action: 'text', selector: '#hero h1', text: 'Новое' } });
    expect(text.summary).toContain('Текст');
    const afterText = (text.doc.sheets?.[0]?.code ?? text.doc as any).html ?? '';
    expect(JSON.stringify(text.doc)).toContain('Новое');

    const ins = runTool(doc, { tool: 'html', args: { action: 'insert', ref: '#hero', where: 'after', html: '<section id="price"></section>' } });
    expect(JSON.stringify(ins.doc)).toContain('id=\\"price\\"');
    const rm = runTool(doc, { tool: 'html', args: { action: 'remove', selector: 'header.top' } });
    expect(JSON.stringify(rm.doc)).not.toContain('header');
  });

  it('runTool css: outline, set, get, remove_rule', () => {
    const doc = setSheetCode(empty(), { html: PAGE, css: CSS, js: '' });
    expect(runTool(doc, { tool: 'css', args: { action: 'outline' } }).summary).toContain('.hero');
    const set = runTool(doc, { tool: 'css', args: { action: 'set', selector: '.hero', prop: 'gap', value: '40px' } });
    expect(JSON.stringify(set.doc)).toContain('gap: 40px');
    expect(runTool(doc, { tool: 'css', args: { action: 'get', selector: '.hero' } }).summary).toContain('display: grid');
    const rm = runTool(doc, { tool: 'css', args: { action: 'remove_rule', selector: '.btn' } });
    expect(JSON.stringify(rm.doc)).not.toContain('.btn');
  });

  it('buildAgentContext brief: структура вместо полного HTML и CSS', () => {
    const bigHtml = Array.from({ length: 20 }, () => PAGE).join('\n');
    const doc = setSheetCode(empty(), { html: bigHtml, css: CSS, js: 'let a = 1;' });
    const brief = buildAgentContext(doc, 160, { code: { brief: true } });
    expect(brief).toContain('РЕЖИМ КОДА');
    expect(brief).toContain('#hero');
    expect(brief).toContain('.hero h1');
    expect(brief.length).toBeLessThan((bigHtml.length + CSS.length) / 4);
    expect(brief).not.toContain('<p class="lead">Собираем сайты');
    expect(brief).toContain('html (text, set, insert, remove, move');
  });

  it('htmlMove: up/down среди соседей, before/after с ref и start/end', () => {
    const html = [
      '<header id="h">Шапка</header>',
      '<section id="a">А</section>',
      '<section id="b">Б</section>',
      '<footer id="f">Подвал</footer>'
    ].join('\n');
    const ids = (s: string) => Array.from(s.matchAll(/id="([a-z]+)"/g)).map((m) => m[1]).join('');

    const down = htmlMove(html, '#a', '', 'down').next as string;
    expect(ids(down)).toBe('hbaf');
    const up = htmlMove(html, '#b', '', 'up').next as string;
    expect(ids(up)).toBe('hbaf');
    expect(htmlMove(html, '#h', '', 'up').error).toBeTruthy();
    expect(htmlMove(html, '#f', '', 'down').error).toBeTruthy();

    const after = htmlMove(html, '#f', '#h', 'after').next as string;
    expect(ids(after)).toBe('hfab');
    const before = htmlMove(html, '#h', '#f', 'before').next as string;
    expect(ids(before)).toBe('abhf');
    expect(htmlMove(html, '#a', '#a', 'after').error).toBeTruthy();

    const start = htmlMove(html, '#f', '', 'start').next as string;
    expect(ids(start)).toBe('fhab');
    const end = htmlMove(html, '#h', '', 'end').next as string;
    expect(ids(end)).toBe('abfh');

    // внутри обёртки: перестановка детей и перенос в начало/конец родителя
    const wrapped = '<div class="page">\n<header id="h">Ш</header>\n<section id="a">А</section>\n<footer id="f">П</footer>\n</div>';
    expect(ids(htmlMove(wrapped, 'section#a', '', 'up').next as string)).toBe('ahf');
    expect(ids(htmlMove(wrapped, 'section#a', '', 'start').next as string)).toBe('ahf');
    expect(ids(htmlMove(wrapped, 'header#h', '', 'end').next as string)).toBe('afh');
    const movedWrapped = htmlMove(wrapped, 'footer#f', 'header#h', 'after').next as string;
    expect(ids(movedWrapped)).toBe('hfa');
    expect(movedWrapped).toContain('</div>');
  });

  it('runTool html move: переставляет блок на листе и в части', () => {
    const doc = setSheetCode(empty(), { html: PAGE, css: CSS, js: '' });
    const res = runTool(doc, { tool: 'html', args: { action: 'move', selector: '#hero', where: 'down' } });
    const html = ((res.doc.sheets?.[0]?.code ?? res.doc as any).html ?? '') as string;
    expect(html.indexOf('id="hero"')).toBeGreaterThan(html.indexOf('class="works"'));
    expect(html.indexOf('id="hero"')).toBeLessThan(html.indexOf('id="contacts"'));

    // лист из частей: move работает внутри части (part=id)
    const doc2 = setSheetCode(empty(), {
      html: '',
      css: '',
      js: '',
      parts: [
        { id: 'p1', name: 'Первая', html: '<section id="a">А</section><section id="b">Б</section>', css: '', js: '' }
      ]
    });
    const res2 = runTool(doc2, { tool: 'html', args: { action: 'move', selector: '#b', where: 'up', part: 'p1' } });
    const partHtml = ((res2.doc.sheets?.[0]?.code?.parts ?? [])[0]?.html ?? '') as string;
    expect(partHtml.indexOf('id="b"')).toBeLessThan(partHtml.indexOf('id="a"'));
    expect(res2.summary).toContain('p1');
  });
});
