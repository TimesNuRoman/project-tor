import { describe, expect, it } from 'vitest';
import {
  buildAgentContext,
  codeBrief,
  hasParts,
  joinParts,
  normalizeCode,
  partList,
  runTool,
  setSheetCode,
  sheetCode,
  splitCodeToParts,
  syncParts,
  type Document,
  type SheetCode
} from '../src/index';

function empty(): Document {
  return { version: 1, size: { w: 1440, h: 900 }, background: '#FFFFFF', nodes: [] };
}

const HTML = [
  '<header class="top"><nav><a href="#hero">Студия</a></nav></header>',
  '<section id="hero" class="hero">',
  '  <h1>Дизайн интерфейсов</h1>',
  '  <p class="lead">Собираем сайты, которые продают</p>',
  '  <a class="btn" href="#order">Заказать</a>',
  '</section>',
  '<section id="works" class="works"><h2>Работы</h2><div class="card"><h3>Проект А</h3></div></section>',
  '<footer id="contacts"><p>Минск, ул. Пример, 1</p></footer>'
].join('\n');

const CSS = [
  ':root { --ink: #12161c; }',
  '.hero { display: grid; gap: 24px; color: #fff; }',
  '.hero h1 { font-size: 64px; }',
  '.btn { padding: 14px 22px; background: #ff4d2e; }',
  '.works { padding: 80px 0; }',
  '@media (max-width: 760px) { .hero { gap: 12px; } }'
].join('\n');

const JS = 'document.querySelector(".btn").addEventListener("click", function () { document.body.dataset.go = "1"; });';

function monolith(): SheetCode {
  return normalizeCode({ html: HTML, css: CSS, js: JS });
}

describe('части кодового листа: разбиение и сборка', () => {
  it('splitCodeToParts режет монолит на секции и раскладывает CSS по адресатам', () => {
    const parts = splitCodeToParts(monolith());
    const ids = parts.map((p) => p.id);
    expect(ids).toContain('part_base');
    expect(ids).toContain('part_hero');
    expect(ids).toContain('part_works');
    expect(ids).toContain('part_contacts');
    const base = parts.find((p) => p.id === 'part_base')!;
    expect(base.css).toContain(':root');
    expect(base.js).toBe(JS);
    const hero = parts.find((p) => p.id === 'part_hero')!;
    expect(hero.html).toContain('<h1>Дизайн интерфейсов</h1>');
    expect(hero.css).toContain('.hero h1');
    expect(hero.css).not.toContain('.works');
    const works = parts.find((p) => p.id === 'part_works')!;
    expect(works.css).toContain('.works');
    // склейка частей по порядку даёт исходную страницу по составу
    const joined = joinParts(parts);
    expect(joined.html).toContain('#hero');
    expect(joined.html).toContain('id="contacts"');
    expect(joined.css).toContain(':root');
    expect(joined.js).toBe(JS);
  });

  it('normalizeCode сохраняет части и синхронизирует html/css/js из них', () => {
    const parts = [
      { id: 'part_a', name: 'A', html: '<section id="a">A</section>', css: '#a{color:red}', js: '' },
      { id: 'part_b', name: 'B', html: '<section id="b">B</section>', css: '#b{color:blue}', js: 'let x=1;' }
    ];
    const code = normalizeCode({ parts });
    expect(hasParts(code)).toBe(true);
    expect(code.html).toContain('id="a"');
    expect(code.html).toContain('id="b"');
    expect(code.css).toContain('#a{color:red}');
    expect(code.js).toBe('let x=1;');
    const doc = setSheetCode(empty(), code);
    const back = sheetCode(doc);
    expect(back?.parts?.length).toBe(2);
    expect(back?.html).toContain('id="b"');
  });

  it('syncParts без частей возвращает монолит, а с частями — пересобирает страницу', () => {
    const code = monolith();
    const parts = splitCodeToParts(code);
    const synced = syncParts(code, parts);
    expect(synced.parts!.length).toBe(parts.length);
    expect(synced.html).toContain('id="hero"');
    const mono = syncParts(synced, []);
    expect(mono.parts).toBeUndefined();
  });
});

describe('части кодового листа: инструменты', () => {
  it('code split → part list/get → правка части html/css → код остаётся собранным', () => {
    let doc = setSheetCode(empty(), monolith());
    const split = runTool(doc, { tool: 'code', args: { action: 'split' } });
    expect(split.summary).toContain('Лист разбит на части');
    expect(split.summary).toContain('part_hero');
    doc = split.doc;

    const list = runTool(doc, { tool: 'part', args: { action: 'list' } });
    expect(list.summary).toContain('part_hero');
    expect(list.summary).toContain('Части страницы');
    const bad = runTool(doc, { tool: 'code', args: { action: 'read' } });
    expect(bad.summary).toContain('Исходник целиком не отдаётся');
    expect(bad.summary).not.toContain('<p class="lead">');

    const readPart = runTool(doc, { tool: 'code', args: { action: 'read', part: 'part_hero' } });
    expect(readPart.summary).toContain('Часть part_hero');
    expect(readPart.summary).toContain('Дизайн интерфейсов');

    const get = runTool(doc, { tool: 'part', args: { action: 'get', id: 'part_hero' } });
    expect(get.summary).toContain('HTML');
    expect(get.summary).toContain('CSS');

    const text = runTool(doc, { tool: 'html', args: { action: 'text', selector: 'h1', text: 'Новое имя' } });
    expect(text.summary).toContain('Текст в h1 заменён');
    expect(text.summary).toContain('часть part_hero');
    doc = text.doc;
    expect(sheetCode(doc)?.html).toContain('<h1>Новое имя</h1>');
    const heroPart = partList(sheetCode(doc)).find((p) => p.id === 'part_hero')!;
    expect(heroPart.html).toContain('<h1>Новое имя</h1>');
    // другие части не тронуты
    expect(partList(sheetCode(doc)).find((p) => p.id === 'part_works')!.html).toContain('Проект А');

    const css = runTool(doc, { tool: 'css', args: { action: 'set', selector: '.hero', prop: 'gap', value: '40px' } });
    expect(css.summary).toContain('задано gap: 40px');
    expect(css.summary).toContain('часть part_hero');
    doc = css.doc;
    expect(sheetCode(doc)?.css).toContain('gap: 40px');
    expect(partList(sheetCode(doc)).find((p) => p.id === 'part_hero')!.css).toContain('gap: 40px');
  });

  it('part add / rename / move / remove и вставка блока в часть', () => {
    let doc = setSheetCode(empty(), monolith());
    doc = runTool(doc, { tool: 'code', args: { action: 'split' } }).doc;
    const added = runTool(doc, {
      tool: 'part',
      args: {
        action: 'add',
        name: 'Цены',
        html: '<section id="price"><h2>Цены</h2><p>От 450 BYN</p></section>',
        css: '#price { padding: 60px 0; }',
        ref: 'part_hero',
        where: 'after'
      }
    });
    expect(added.summary).toContain('добавлена');
    doc = added.doc;
    const partsAfterAdd = partList(sheetCode(doc));
    const heroIdx = partsAfterAdd.findIndex((p) => p.id === 'part_hero');
    expect(partsAfterAdd[heroIdx + 1].name).toBe('Цены');
    expect(partsAfterAdd[heroIdx + 1].css).toBe('#price { padding: 60px 0; }');
    const priceId = partsAfterAdd[heroIdx + 1].id;
    expect(sheetCode(doc)?.html).toContain('От 450 BYN');
    expect(sheetCode(doc)?.css).toContain('#price');

    const renamed = runTool(doc, { tool: 'part', args: { action: 'rename', id: priceId, name: 'Прайс' } });
    expect(renamed.summary).toContain('переименована');
    doc = renamed.doc;

    const moved = runTool(doc, { tool: 'part', args: { action: 'move', id: priceId, ref: 'part_contacts', where: 'before' } });
    expect(moved.summary).toContain('перемещена перед part_contacts');
    doc = moved.doc;
    const order = partList(sheetCode(doc)).map((p) => p.id);
    expect(order.indexOf(priceId)).toBe(order.indexOf('part_contacts') - 1);

    const ins = runTool(doc, {
      tool: 'html',
      args: { action: 'insert', ref: '#price', where: 'after', html: '<div class="note">Акция</div>' }
    });
    expect(ins.summary).toContain('Блок вставлен после #price');
    expect(ins.summary).toContain('часть ' + priceId);
    doc = ins.doc;
    expect(partList(sheetCode(doc)).find((p) => p.id === priceId)!.html).toContain('Акция');

    const rm = runTool(doc, { tool: 'part', args: { action: 'remove', id: priceId } });
    expect(rm.summary).toContain('удалена');
    doc = rm.doc;
    expect(sheetCode(doc)?.html).not.toContain('От 450 BYN');
    expect(sheetCode(doc)?.css).not.toContain('#price');

    const outline = runTool(doc, { tool: 'html', args: { action: 'outline' } });
    expect(outline.summary).toContain('Части страницы');
    const partOutline = runTool(doc, { tool: 'html', args: { action: 'outline', part: 'part_hero' } });
    expect(partOutline.summary).toContain('Часть part_hero');
    expect(partOutline.summary).toContain('#hero');
  });

  it('code patch находит часть по фрагменту; code write part перезаписывает часть; code join собирает монолит', () => {
    let doc = setSheetCode(empty(), monolith());
    doc = runTool(doc, { tool: 'code', args: { action: 'split' } }).doc;
    const patch = runTool(doc, { tool: 'code', args: { action: 'patch', target: 'css', find: 'font-size: 64px', replace: 'font-size: 72px' } });
    expect(patch.summary).toContain('Заменено в части part_hero');
    doc = patch.doc;
    expect(partList(sheetCode(doc)).find((p) => p.id === 'part_hero')!.css).toContain('font-size: 72px');

    const write = runTool(doc, { tool: 'code', args: { action: 'write', part: 'part_contacts', html: '<footer id="contacts"><p>Гомель</p></footer>' } });
    expect(write.summary).toContain('Часть part_contacts');
    doc = write.doc;
    expect(sheetCode(doc)?.html).toContain('Гомель');
    expect(sheetCode(doc)?.html).toContain('Новое имя'.length ? 'Дизайн интерфейсов' : '');

    const noPart = runTool(doc, { tool: 'code', args: { action: 'write', html: '<p>x</p>' } });
    expect(noPart.summary).toContain('укажи part');

    const join = runTool(doc, { tool: 'code', args: { action: 'join' } });
    expect(join.summary).toContain('Части собраны в один исходник');
    expect(sheetCode(join.doc)?.parts).toBeUndefined();
    expect(sheetCode(join.doc)?.html).toContain('Гомель');
  });
});

describe('части кодового листа: @media сохраняет обёртки', () => {
  it('splitCodeToParts раскладывает правила @media по частям вместе с обёрткой', () => {
    const html =
      '<section id="hero" class="hero"><h1>Заголовок</h1></section>' +
      '<section id="works" class="works"><h2>Работы</h2></section>';
    const css = [
      '.hero { padding: 40px; }',
      '.works { padding: 20px; }',
      '@media (max-width: 900px) {',
      '  .hero { padding: 20px; }',
      '  .works { padding: 10px; }',
      '  .hero, .works { margin: 0; }',
      '}',
      '@media (max-width: 600px) { .hero h1 { font-size: 28px; } }',
      '@keyframes spin { from { transform: rotate(0); } to { transform: rotate(360deg); } }'
    ].join('\n');
    const parts = splitCodeToParts(normalizeCode({ html, css, js: '' }));
    const hero = parts.find((p) => p.id === 'part_hero')!;
    const works = parts.find((p) => p.id === 'part_works')!;
    const base = parts.find((p) => p.id === 'part_base')!;
    expect(hero.css).toContain('@media (max-width: 900px) {');
    expect(hero.css).toContain('.hero { padding: 20px; }');
    expect(hero.css).toContain('@media (max-width: 600px) {');
    expect(hero.css).not.toContain('.works { padding: 10px; }');
    expect(works.css).toContain('@media (max-width: 900px) {');
    expect(works.css).toContain('.works { padding: 10px; }');
    // неоднозначное правило — в общей части, но тоже под обёрткой @media
    expect(base.css).toContain('@media (max-width: 900px) {');
    expect(base.css).toContain('.hero, .works { margin: 0; }');
    // прочие @-блоки не разваливаются
    expect(base.css).toContain('@keyframes spin');
    const joined = joinParts(parts);
    expect(joined.css).toContain('@media (max-width: 900px) {');
    expect(joined.css).toContain('.works { padding: 10px; }');
    expect((joined.css.match(/\{/g) ?? []).length).toBe((joined.css.match(/\}/g) ?? []).length);
  });
});

describe('кодовый лист: проверка, предпросмотр структуры и размер', () => {
  it('inspect_layout проверяет разметку и CSS, render_preview даёт структуру, code resize меняет лист', () => {
    const doc = setSheetCode(
      empty(),
      normalizeCode({
        html:
          '<section id="x"></section><section id="x"><h1>A</h1><h1>B</h1>' +
          '<img src="a.png"><a href="#"></a></section>',
        css: '.x { font-size: 9px; width: 1600px; }',
        js: ''
      })
    );
    const insp = runTool(doc, { tool: 'inspect_layout', args: {} });
    expect(insp.summary).toContain('Проблем в коде листа');
    expect(insp.summary).toContain('heading');
    expect(insp.summary).toContain('duplicate');
    expect(insp.summary).toContain('alt');
    expect(insp.summary).toContain('@media');
    expect(insp.summary).toContain('1600px');
    expect(insp.summary).toContain('small_text');

    const prev = runTool(doc, { tool: 'render_preview', args: { mode: 'outline' } });
    expect(prev.summary).toContain('Лист в режиме кода');
    expect(prev.summary).toContain('#x');
    const texts = runTool(doc, { tool: 'render_preview', args: { mode: 'text' } });
    expect(texts.summary).toContain('Тексты HTML');

    const resize = runTool(doc, { tool: 'code', args: { action: 'resize', w: 1440, h: 3200 } });
    expect(resize.summary).toContain('→ 1440×3200');
    expect(resize.doc.size).toEqual({ w: 1440, h: 3200 });
    const bad = runTool(doc, { tool: 'code', args: { action: 'resize', w: 10, h: 10 } });
    expect(bad.summary).toContain('Размер листа: w');

    const good = setSheetCode(
      empty(),
      normalizeCode({
        html: '<section id="a"><h1>Один</h1></section>',
        css: '@media (max-width: 900px) { #a { padding: 4px; } }',
        js: ''
      })
    );
    const ok = runTool(good, { tool: 'inspect_layout', args: {} });
    expect(ok.summary).toContain('Проблем не найдено');
  });
});

describe('части кодового листа: краткий контекст агента', () => {
  it('codeBrief и buildAgentContext показывают структуру частей без исходника', () => {
    const bigHtml = Array.from({ length: 12 }, () => HTML).join('\n');
    const code = normalizeCode({ parts: splitCodeToParts(normalizeCode({ html: bigHtml, css: CSS, js: JS })) });
    const brief = codeBrief(code);
    expect(brief).toContain('Части страницы');
    expect(brief).toContain('part_hero');
    expect(brief).toContain('part_works');
    expect(brief).not.toContain('Собираем сайты, которые продают');
    const doc = setSheetCode(empty(), code);
    const ctx = buildAgentContext(doc, 160, { code: { brief: true } });
    expect(ctx).toContain('Части страницы');
    expect(ctx).toContain('part_hero');
    expect(ctx).toContain('part (list, get, add, rename, remove, move)');
    expect(ctx).not.toContain('Собираем сайты, которые продают');
    expect(ctx.length).toBeLessThan(code.html.length + code.css.length);
  });
});
