import { describe, expect, it } from 'vitest';
import { addCodeImage, applyCodeImage, listCodeImages, pickCodeImage } from '../src/codeImage';
import { runTool } from '../src/tools';
import { setSheetCode, emptyCode, sheetCode } from '../src/code';
import type { Document } from '../src/types';

function codeDoc(): Document {
  const base: Document = {
    version: 1,
    size: { w: 1280, h: 2000 },
    background: '#ffffff',
    nodes: [],
    sheets: [{ id: 's1', name: 'Лист 1', w: 1280, h: 2000, background: '#fff', nodes: [] }],
    activeSheetId: 's1'
  } as unknown as Document;
  return setSheetCode(base, {
    html: '',
    css: '',
    js: '',
    parts: [
      {
        id: 'part_hero',
        name: 'Шапка',
        html: '<header class="hero"><img src="https://old.example/hero.jpg" alt="Герой" width="1200" height="600"></header>',
        css: '.hero{background:url("https://old.example/bg.jpg") center/cover}',
        js: ''
      },
      {
        id: 'part_gallery',
        name: 'Галерея',
        html:
          '<section class="gallery"><img class="g" src="https://old.example/g1.jpg" alt="Гостиная">' +
          '<img class="g" src="https://old.example/g2.jpg" alt="Кофейня" width="800" height="600">' +
          '<img class="g" src="https://old.example/g3.jpg" alt="Детали"></section>',
        css: '.g{width:100%}',
        js: ''
      }
    ]
  });
}

describe('картинки на кодовом листе', () => {
  it('находит <img> и url(...) по частям с номерами и размерами', () => {
    const code = sheetCode(codeDoc())!;
    const refs = listCodeImages(code);
    expect(refs.length).toBe(5);
    expect(refs.filter((r) => r.kind === 'html-src').length).toBe(4);
    expect(refs[0]).toMatchObject({ partId: 'part_hero', alt: 'Герой', w: 1200, h: 600, index: 1 });
    const bg = refs.find((r) => r.kind === 'css-url')!;
    expect(bg).toMatchObject({ partId: 'part_hero', file: 'css', oldSrc: 'https://old.example/bg.jpg' });
    const coffee = refs.find((r) => r.alt === 'Кофейня')!;
    expect(coffee).toMatchObject({ partId: 'part_gallery', w: 800, h: 600 });
  });

  it('выбирает картинку по alt, части, номеру и понятно ругается', () => {
    const code = sheetCode(codeDoc())!;
    expect(pickCodeImage(code, { alt: 'кофейня' }).ref?.alt).toBe('Кофейня');
    expect(pickCodeImage(code, { part: 'part_gallery', index: 2 }).ref?.alt).toBe('Кофейня');
    expect(pickCodeImage(code, { part: 'часть галереи' }).error).toMatch(/не найдена|Части/);
    expect(pickCodeImage(code, { part: 'part_gallery' }).error).toMatch(/Укажи.*alt|index|part/);
    expect(pickCodeImage(code, { alt: 'нет такой' }).error).toMatch(/не нашлась/);
    const empty = sheetCode(setSheetCode(codeDoc(), { html: '<p>пусто</p>', css: '', js: '' }))!;
    expect(pickCodeImage(empty, { alt: 'x' }).error).toMatch(/нет картинок/);
  });

  it('заменяет src в HTML части, сохраняя классы и добавляя alt', () => {
    const doc = codeDoc();
    const code = sheetCode(doc)!;
    const ref = pickCodeImage(code, { alt: 'Кофейня' }).ref!;
    const next = applyCodeImage(code, ref, 'https://image.pollinations.ai/prompt/coffee');
    const html = next.parts!.find((p) => p.id === 'part_gallery')!.html;
    expect(html).toContain('<img class="g" src="https://image.pollinations.ai/prompt/coffee" alt="Кофейня" width="800" height="600">');
    expect(html).not.toContain('g2.jpg');
    expect(html).toContain('g1.jpg');
    expect(html).toContain('g3.jpg');
  });

  it('заменяет url(...) в CSS части и чинит собранный css', () => {
    const code = sheetCode(codeDoc())!;
    const ref = pickCodeImage(code, { part: 'part_hero', find: 'bg.jpg' }).ref!;
    const next = applyCodeImage(code, ref, 'https://image.pollinations.ai/prompt/room');
    const hero = next.parts!.find((p) => p.id === 'part_hero')!;
    expect(hero.css).toBe('.hero{background:url("https://image.pollinations.ai/prompt/room") center/cover}');
    expect(next.css).toContain('https://image.pollinations.ai/prompt/room');
  });

  it('добавляет <img> в конец части и просит часть, если не указана', () => {
    const code = sheetCode(codeDoc())!;
    const bad = addCodeImage(code, '', 'https://x/y.jpg', 'Кофе');
    expect(bad.error).toMatch(/Укажи часть/);
    expect(bad.error).toContain('part_gallery');
    const ok = addCodeImage(code, 'Галерея', 'https://x/y.jpg', 'Кофе');
    expect(ok.partId).toBe('part_gallery');
    const html = ok.code.parts!.find((p) => p.id === 'part_gallery')!.html;
    expect(html.trimEnd().endsWith('<img src="https://x/y.jpg" alt="Кофе" loading="lazy">')).toBe(true);
    const mono = sheetCode(setSheetCode(codeDoc(), { html: '<main>Текст</main>', css: '', js: '' }))!;
    const out = addCodeImage(mono, '', 'https://x/y.jpg', 'Кофе');
    expect(out.code.html).toContain('<main>Текст</main>');
    expect(out.code.html).toContain('<img src="https://x/y.jpg" alt="Кофе"');
  });

  it('инструменты add_image/replace_image на кодовом листе возвращают задачу картинки', () => {
    const doc = codeDoc();
    const add = runTool(doc, { tool: 'add_image', args: { prompt: 'уютная кофейня', part: 'part_gallery', alt: 'Кофейня' } });
    expect(add.codeImage).toMatchObject({ mode: 'add', partId: 'part_gallery', alt: 'Кофейня' });
    expect(add.summary).toContain('part_gallery');
    const badAdd = runTool(doc, { tool: 'add_image', args: { prompt: 'кот' } });
    expect(badAdd.codeImage).toBeUndefined();
    expect(badAdd.summary).toMatch(/Укажи часть.*part_gallery/);

    const rep = runTool(doc, { tool: 'replace_image', args: { id: 'part_gallery', alt: 'Кофейня', prompt: 'капучино на столе' } });
    expect(rep.codeImage).toMatchObject({ mode: 'replace', partId: 'part_gallery', kind: 'html-src', oldSrc: 'https://old.example/g2.jpg', w: 800, h: 600 });
    expect(rep.summary).toContain('Кофейня');
    const repIdx = runTool(doc, { tool: 'replace_image', args: { index: 2, prompt: 'зал' } });
    expect(repIdx.codeImage).toMatchObject({ mode: 'replace', oldSrc: 'https://old.example/bg.jpg', kind: 'css-url' });
    const repMiss = runTool(doc, { tool: 'replace_image', args: { alt: 'нет', prompt: 'x' } });
    expect(repMiss.codeImage).toBeUndefined();
    expect(repMiss.summary).toMatch(/не нашлась/);

    // Прочие блочные инструменты на кодовом листе по-прежнему отказывают.
    const blocked = runTool(doc, { tool: 'read_canvas', args: {} });
    expect(blocked.summary).toMatch(/Лист в режиме кода/);
    expect(blocked.summary).toContain('replace_image');
  });

  it('на листе блоков add_image создаёт узел и просит картинку, replace_image ищет узел', () => {
    const blockDoc: Document = {
      version: 1,
      size: { w: 1280, h: 2000 },
      background: '#fff',
      nodes: [],
      sheets: [{ id: 's1', name: 'Лист 1', w: 1280, h: 2000, background: '#fff', nodes: [] }],
      activeSheetId: 's1'
    } as unknown as Document;
    const add = runTool(blockDoc, { tool: 'add_image', args: { prompt: 'пейзаж', x: 10, y: 20, w: 560, h: 320 } });
    expect(add.needsImage).toBe(true);
    const id = add.nodeId!;
    const rep = runTool(add.doc, { tool: 'replace_image', args: { id, prompt: 'кот' } });
    expect(rep.needsImage).toBe(true);
    expect(rep.summary).toContain('заменяется');
    const miss = runTool(add.doc, { tool: 'replace_image', args: { id: 'nope', prompt: 'кот' } });
    expect(miss.needsImage).toBeUndefined();
    expect(miss.summary).toMatch(/не найден/);
  });
});
