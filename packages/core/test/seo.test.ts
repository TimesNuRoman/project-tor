import { describe, expect, it } from 'vitest';
import {
  addKitComponent,
  codeDocument,
  emptyCode,
  exportHtml,
  seoAudit,
  seoAuditText,
  seoDescription,
  seoFaqItems,
  seoFixCode,
  seoFixHtml,
  seoHeadTags,
  seoJsonLd,
  seoTitle,
  setSheetCode,
  sheetCode,
  type Document
} from '../src';

const count = (s: string, sub: string) => s.split(sub).length - 1;

function docWithCode(html: string, css = '', js = ''): Document {
  return {
    version: 1,
    size: { w: 1200, h: 800 },
    background: '#ffffff',
    nodes: [],
    activeSheetId: 'sheet_1',
    sheets: [
      {
        id: 'sheet_1',
        name: 'Лендинг',
        w: 1200,
        h: 800,
        background: '#ffffff',
        nodes: [],
        code: { html, css, js }
      }
    ]
  };
}

function kitPage(): string {
  let doc: Document = {
    version: 1,
    size: { w: 1200, h: 800 },
    background: '#ffffff',
    nodes: [],
    activeSheetId: 'sheet_1',
    sheets: [{ id: 'sheet_1', name: 'Лендинг', w: 1200, h: 800, background: '#ffffff', nodes: [] }]
  };
  doc = addKitComponent(doc, 'tabs', { items: 'Первый: Текст один; Второй: Текст два' }).doc;
  doc = addKitComponent(doc, 'faq', { items: 'Вопрос раз: Ответ раз; Вопрос два: Ответ два' }).doc;
  doc = addKitComponent(doc, 'media-gallery', { title: 'Наши работы', items: 'photos/1.jpg | Зал; photos/2.jpg | Кухня' }).doc;
  doc = addKitComponent(doc, 'media-cards', { items: 'photos/3.jpg | Шкаф | Встроенный' }).doc;
  return sheetCode(doc, 'sheet_1')!.html;
}

describe('seoFixHtml: автокоррекция разметки', () => {
  it('китовая страница: один h1, вкладки без hidden, FAQ раскрыт, у картинок размеры', () => {
    const src = kitPage();
    // в сыром виде — h2 заголовки панелей/FAQ, скрытые панели, закрытый FAQ
    expect(src).not.toContain('<h1');
    expect(count(src, ' hidden>')).toBeGreaterThan(0);
    const r = seoFixHtml(src);
    expect(r.changed).toBe(true);
    expect(count(r.html, '<h1')).toBe(1);
    expect(count(r.html, '<h1')).toBe(count(r.html, '</h1>'));
    // у панелей вкладок не осталось hidden
    expect(/<div\b[^>]*mk-tabpanel[^>]*\shidden(?=[\s>])/i.test(r.html)).toBe(false);
    // все пункты FAQ раскрыты
    expect(count(r.html, '<details class="mk-faq-item" open>')).toBe(2);
    // у китовых картинок size уже в разметке; сырая картинка получает размеры
    expect(r.html).toContain('width="1200" height="900"');
    expect(r.counts.images).toBe(0);
    const withRaw = seoFixHtml(src + '<img src="photos/raw.jpg" alt="Сырое">');
    expect(withRaw.counts.images).toBe(1);
    expect(withRaw.html).toContain('width="1600" height="900"');
    expect(r.notes.join(' ')).toContain('вкладки');
    expect(r.notes.join(' ')).toContain('FAQ');
  });

  it('лишний h1 понижается, пропуск уровня выравнивается, скрипты не трогаются', () => {
    const src =
      '<h1>Первая</h1><section><h1>Вторая</h1><h4>Глубокая</h4></section>' +
      '<script>var t = "<h2>не заголовок</h2>";</script>';
    const r = seoFixHtml(src);
    expect(count(r.html, '<h1')).toBe(1);
    expect(r.html).toContain('<h1>Первая</h1>');
    expect(r.html).toContain('<h2>Вторая</h2>');
    expect(r.html).toContain('<h3>Глубокая</h3>');
    expect(r.html).toContain('"<h2>не заголовок</h2>"');
  });

  it('если h1 нет, первый заголовок становится h1', () => {
    const r = seoFixHtml('<section><h2>О нас</h2><h3>Команда</h3></section>');
    expect(r.html).toContain('<h1>О нас</h1>');
    expect(r.html).toContain('<h2>Команда</h2>');
    expect(r.notes.join(' ')).toContain('h1');
  });

  it('картинки без классов получают размеры, повторный прогон ничего не меняет', () => {
    const once = seoFixHtml('<p>Текст</p><img src="a.jpg" alt="Фото">');
    expect(once.html).toContain('width="1600" height="900"');
    expect(once.html).toContain('decoding="async"');
    const twice = seoFixHtml(once.html);
    expect(twice.changed).toBe(false);
    expect(twice.html).toBe(once.html);
  });

  it('лист из частей: заголовки считаются по всей странице', () => {
    const code = {
      html: '<section><h2>Первый</h2></section>\n<section><h2>Второй</h2></section>',
      css: '',
      js: '',
      parts: [
        { id: 'part_1', name: 'Первый', html: '<section><h2>Первый</h2></section>', css: '', js: '' },
        { id: 'part_2', name: 'Второй', html: '<section><h2>Второй</h2><h4>Подробно</h4></section>', css: '', js: '' }
      ]
    };
    const r = seoFixCode(code);
    expect(r.changed).toBe(true);
    expect(r.code.parts?.[0].html).toContain('<h1>Первый</h1>');
    expect(r.code.parts?.[1].html).toContain('<h2>Второй</h2>');
    expect(r.code.parts?.[1].html).toContain('<h3>Подробно</h3>');
    expect(count(r.code.html, '<h1')).toBe(1);
  });
});

describe('seoAudit и метатеги', () => {
  it('аудит находит проблемы в китовой разметке и не находит после исправления', () => {
    const src = kitPage() + '<img src="photos/raw.jpg" alt="Сырое">';
    const before = seoAudit({ html: src, css: '', js: '' });
    expect(before.errors).toBeGreaterThan(0);
    expect(before.checks.find((c) => c.id === 'h1')?.level).toBe('error');
    expect(before.checks.find((c) => c.id === 'tabs')?.level).toBe('warn');
    expect(before.checks.find((c) => c.id === 'faq')?.level).toBe('warn');
    expect(before.checks.find((c) => c.id === 'img-size')?.level).toBe('warn');

    const fixed = seoFixCode({ html: src, css: '', js: '' });
    const after = seoAudit(fixed.code, { url: 'https://example.by/' });
    expect(after.errors).toBe(0);
    expect(after.warnings).toBe(0);
    expect(after.checks.every((c) => c.level === 'ok')).toBe(true);
    const text = seoAuditText(fixed.code, { url: 'https://example.by/' });
    expect(text).toContain('SEO-аудит листа');
    expect(text).toContain('[ok] Главный заголовок');
  });

  it('title и description берутся из содержимого, были — не дублируются', () => {
    const html = '<h1>Ремонт квартир в Минске</h1><p>Делаем ремонт под ключ за 30 дней. Замер бесплатно.</p>';
    expect(seoTitle(html)).toBe('Ремонт квартир в Минске');
    expect(seoDescription(html)).toContain('Делаем ремонт под ключ');
    expect(seoTitle('<title>Своё имя</title>' + html)).toBe('Своё имя');
    expect(seoDescription('<meta name="description" content="" />' + html, { description: 'Своё описание' })).toBe('Своё описание');
  });

  it('head: description, canonical, OpenGraph, Twitter и JSON-LD WebPage + FAQPage', () => {
    const html =
      '<h1>Клиника</h1><p>Лечение зубов без боли, запись онлайн.</p>' +
      '<img src="img/clinic.jpg" alt="Кабинет">' +
      '<details class="mk-faq-item" open><summary>Сколько стоит приём?<span class="mk-faq-ico"></span></summary>' +
      '<div class="mk-faq-body">От 50 рублей.</div></details>';
    expect(seoFaqItems(html)).toEqual([{ q: 'Сколько стоит приём?', a: 'От 50 рублей.' }]);
    const tags = seoHeadTags(html, { title: 'Клиника', url: 'https://clinic.by/', siteName: 'Клиника' }).join('\n');
    expect(tags).toContain('<meta name="description"');
    expect(tags).toContain('Лечение зубов без боли');
    expect(tags).toContain('<link rel="canonical" href="https://clinic.by/" />');
    expect(tags).toContain('property="og:type" content="website"');
    expect(tags).toContain('property="og:title" content="Клиника"');
    expect(tags).toContain('property="og:image" content="https://clinic.by/img/clinic.jpg"');
    expect(tags).toContain('name="twitter:card" content="summary_large_image"');
    expect(tags).toContain('application/ld+json');
    expect(tags).toContain('"@type":"FAQPage"');
    expect(tags).toContain('"@type":"WebPage"');
    expect(tags).toContain('"@type":"WebSite"');
    const ld = seoJsonLd(html, { url: 'https://clinic.by/' }, 'Клиника', 'Лечение зубов', '')!;
    expect(() => JSON.parse(ld)).not.toThrow();

    // своя микроразметка и метатеги не дублируются
    const own = '<meta name="description" content="Своё" /><meta property="og:title" content="Своё" />' +
      '<script type="application/ld+json">{"@type":"Article"}</script>';
    const ownTags = seoHeadTags(own + html, {}).join('\n');
    expect(ownTags).not.toContain('<meta name="description"');
    expect(ownTags).not.toContain('application/ld+json');
    expect(ownTags).not.toContain('property="og:type"');
  });
});

describe('экспорт с авто-SEO', () => {
  it('codeDocument без seo — как раньше, с seo — правит разметку и добавляет метатеги', () => {
    const src = kitPage();
    const plain = codeDocument({ html: src, css: '', js: '' }, { title: 'Лендинг' });
    expect(plain).not.toContain('application/ld+json');
    expect(plain).not.toContain('name="description"');
    expect(plain).toContain('<title>Лендинг</title>');

    const seo = codeDocument(
      { html: src, css: '', js: '' },
      { title: 'Лендинг', seo: { url: 'https://site.by/', siteName: 'Сайт' } }
    );
    expect(seo).toContain('<title>Наши работы</title>');
    expect(seo).toContain('<meta name="description"');
    expect(seo).toContain('<link rel="canonical" href="https://site.by/" />');
    expect(seo).toContain('property="og:title" content="Наши работы"');
    expect(seo).toContain('application/ld+json');
    expect(seo).toContain('"@type":"FAQPage"');
    expect(count(seo, '<h1')).toBe(1);
    expect(/mk-tabpanel[^>]*\shidden(?=[\s>])/i.test(seo)).toBe(false);
    expect(seo).toContain('<details class="mk-faq-item" open>');
  });

  it('exportHtml кодового листа включает авто-SEO, у слоёв картинки с размерами', () => {
    const doc = setSheetCode(docWithCode('<section><h2>Услуги</h2><img src="a.jpg" alt="А"></section>', 'h2{font-size:20px}', ''), {
      html: '<section><h2>Услуги</h2><img src="a.jpg" alt="А"></section>',
      css: 'h2{font-size:20px}',
      js: ''
    });
    const html = exportHtml(doc, { title: 'Сайт', seoUrl: 'https://site.by/' });
    expect(html).toContain('<title>Услуги</title>');
    expect(html).toContain('<meta name="description"');
    expect(html).toContain('application/ld+json');
    expect(html).toContain('<h1>Услуги</h1>');
    expect(html).toContain('width="1600" height="900"');

    const blocks: Document = {
      version: 1,
      size: { w: 400, h: 300 },
      background: '#fff',
      nodes: [
        {
          id: 'im1',
          type: 'image',
          name: 'Фото',
          x: 0,
          y: 0,
          w: 320,
          h: 180,
          rotation: 0,
          opacity: 1,
          visible: true,
          locked: false,
          fill: null,
          stroke: null,
          strokeWidth: 1,
          radius: 0,
          src: 'photo.jpg'
        } as never
      ]
    };
    const bhtml = exportHtml(blocks, { title: 'Визитка' });
    expect(bhtml).toContain('width="320" height="180"');
  });

  it('пустой лист без seo не ломается', () => {
    const html = codeDocument(emptyCode(), { title: 'Пусто' });
    expect(html).toContain('<title>Пусто</title>');
  });
});
