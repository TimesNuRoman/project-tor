import { describe, expect, it } from 'vitest';
import {
  KIT_CATS,
  KIT_COMPONENTS,
  KIT_CSS_MARK,
  KIT_MEDIA_CSS,
  KIT_MEDIA_CSS_MARK,
  KIT_MEDIA_JS,
  KIT_MEDIA_JS_MARK,
  addKitComponent,
  kitAction,
  kitFind,
  kitPreviewDoc,
  kitResolve,
  sheetCode,
  type Document,
  type Sheet
} from '../src/index';

function sheet(id: string, name: string, extra: Partial<Sheet> = {}): Sheet {
  return { id, name, w: 1200, h: 800, background: '#FFFFFF', nodes: [], ...extra };
}

function docWith(sheets: Sheet[], active = sheets[0].id): Document {
  const a = sheets.find((s) => s.id === active) ?? sheets[0];
  return { version: 1, size: { w: a.w, h: a.h }, background: a.background, nodes: a.nodes, sheets, activeSheetId: a.id };
}

const count = (src: string, needle: string) => src.split(needle).length - 1;
const MEDIA_IDS = ['media-hero', 'media-gallery', 'media-shots', 'media-cards', 'media-compare'];

describe('kit: категория «Медиа и фото»', () => {
  it('в каталоге есть категория media и пять компонентов с настоящими фото', () => {
    expect(KIT_CATS.some((c) => c.id === 'media' && c.name === 'Медиа и фото')).toBe(true);
    const ids = KIT_COMPONENTS.filter((c) => c.cat === 'media').map((c) => c.id);
    expect(ids).toEqual(MEDIA_IDS);
    expect(kitFind('hero')?.id).toBe('media-hero');
    expect(kitFind('хиро')?.id).toBe('media-hero');
    expect(kitFind('галерея')?.id).toBe('media-gallery');
    expect(kitFind('фото')?.id).toBe('media-gallery');
    expect(kitFind('скриншоты')?.id).toBe('media-shots');
    expect(kitFind('карточки с фото')?.id).toBe('media-cards');
    expect(kitFind('до и после')?.id).toBe('media-compare');
    for (const id of MEDIA_IDS) {
      const comp = KIT_COMPONENTS.find((c) => c.id === id)!;
      const html = comp.build(kitResolve(comp, {}), { uid: 'k1', html: '' });
      expect(html).toContain('<img');
      expect(html).toContain('/photos/');
    }
  });

  it('list с cat=media и info рассказывают о медиа-компонентах', () => {
    const doc = docWith([sheet('sheet_1', 'Лист 1')]);
    const list = kitAction(doc, 'list', { cat: 'media' });
    expect(list.summary).toContain('[media] Медиа и фото');
    for (const id of MEDIA_IDS) expect(list.summary).toContain('- ' + id + ' —');
    expect(list.summary).not.toContain('- db-table —');
    const info = kitAction(doc, 'info', { id: 'media-hero' });
    expect(info.summary).toContain('image');
    expect(info.summary).toContain('kit action=add id=media-hero');
    expect(kitAction(doc, 'info', { id: 'media-shots' }).summary).toContain('frame');
    expect(kitAction(doc, 'info', { id: 'media-compare' }).summary).toContain('before');
  });

  it('вставка медиа-компонента подключает стили и скрипт mk-media один раз', () => {
    let doc = docWith([sheet('sheet_1', 'Лист 1')]);
    const ins = addKitComponent(doc, 'hero', { title: 'Привет' });
    expect(ins.summary).toContain('mk-media');
    doc = ins.doc;
    let code = sheetCode(doc, 'sheet_1')!;
    expect(code.html).toContain('mk mk-media mk-hero mk-hero--split');
    expect(code.html).toContain('Привет');
    expect(code.html).toContain('data-mk-id="1"');
    expect(code.html).toContain('/photos/code.jpg');
    expect(code.css.startsWith(KIT_CSS_MARK)).toBe(true);
    expect(count(code.css, KIT_MEDIA_CSS_MARK)).toBe(1);
    expect(code.css).toContain('.mk-hero-title');
    expect(code.js).toContain(KIT_MEDIA_JS_MARK);
    expect(code.js).toContain('__mkMedia');
    // второй медиа-компонент не дублирует стили и скрипт
    doc = addKitComponent(doc, 'галерея', {}).doc;
    code = sheetCode(doc, 'sheet_1')!;
    expect(count(code.css, KIT_CSS_MARK)).toBe(1);
    expect(count(code.css, KIT_MEDIA_CSS_MARK)).toBe(1);
    expect(count(code.js, KIT_MEDIA_JS_MARK)).toBe(1);
    expect(code.html).toContain('mk-gallery');
    // обычный компонент на свежем листе стили медиа не тянет
    const plain = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'tabs', {});
    const pcode = sheetCode(plain.doc, 'sheet_1')!;
    expect(pcode.css).not.toContain(KIT_MEDIA_CSS_MARK);
    expect(pcode.js).not.toContain(KIT_MEDIA_JS_MARK);
  });

  it('старый лист с mk-kit v1 получает mk-media при вставке медиа-компонента', () => {
    const oldCss = KIT_CSS_MARK + '\n.user-css{color:red}';
    const doc = docWith([sheet('sheet_1', 'Лист 1', { code: { html: '<div class="old">old</div>', css: oldCss, js: '' } })]);
    const r = addKitComponent(doc, 'media-cards', {});
    expect(r.changed).toBe(true);
    const code = sheetCode(r.doc, 'sheet_1')!;
    expect(count(code.css, KIT_CSS_MARK)).toBe(1);
    expect(count(code.css, KIT_MEDIA_CSS_MARK)).toBe(1);
    expect(code.css).toContain('.user-css{color:red}');
    expect(code.html).toContain('mk mk-media mk-cards');
    expect(code.html).toContain('data-mk-id="1"');
  });

  it('хиро: вид split и bg, фото из стока, ссылкой и data-URL, экранирование', () => {
    const base = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'media-hero', {});
    const html = sheetCode(base.doc, 'sheet_1')!.html;
    expect(html).toContain('mk-hero--split');
    expect(html).toContain('<span class="mk-hero-badge">Студия веб-разработки</span>');
    expect(html).toContain('<h1 class="mk-hero-title">Сайт, который приводит клиентов</h1>');
    expect(html).toContain('<p class="mk-hero-text">');
    expect(html).toContain('<a class="mk-hero-btn" href="#contact">Оставить заявку</a>');
    expect(html).toContain('src="/photos/code.jpg"');
    // фон, имя стока, ссылка, data-URL
    const bg = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'media-hero', {
      style: 'bg',
      image: 'interior2',
      title: '<b>Сайт</b> & "дизайн"',
      href: 'https://example.com/#form'
    });
    const bhtml = sheetCode(bg.doc, 'sheet_1')!.html;
    expect(bhtml).toContain('mk-hero--bg');
    expect(bhtml).toContain('src="/photos/interior2.jpg"');
    expect(bhtml).toContain('href="https://example.com/#form"');
    expect(bhtml).toContain('&lt;b&gt;Сайт&lt;/b&gt; &amp; "дизайн"');
    const url = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'media-hero', { image: 'https://cdn.example.com/a.jpg?w=800&q=80' });
    expect(sheetCode(url.doc, 'sheet_1')!.html).toContain('src="https://cdn.example.com/a.jpg?w=800&amp;q=80"');
    const data = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'media-hero', { image: 'data:image/png;base64,iVBORw0KGgo=' });
    expect(sheetCode(data.doc, 'sheet_1')!.html).toContain('src="data:image/png;base64,iVBORw0KGgo="');
    // пустые badge, text, button — блоков нет
    const comp = kitFind('hero')!;
    const bare = comp.build({ title: 'Только заголовок', image: 'city' }, { uid: 'k1', html: '' });
    expect(bare).not.toContain('mk-hero-badge');
    expect(bare).not.toContain('mk-hero-text');
    expect(bare).not.toContain('mk-hero-act');
    expect(bare).toContain('src="/photos/city.jpg"');
  });

  it('галерея: сетка, подписи, просмотр и колонки', () => {
    const r = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'media-gallery', {});
    const html = sheetCode(r.doc, 'sheet_1')!.html;
    expect(html).toContain('data-mk-gallery');
    expect(html).toContain('data-mk-media="gallery"');
    expect(count(html, 'class="mk-gallery-cell"')).toBe(6);
    expect(count(html, 'class="mk-gallery-tag"')).toBe(6);
    expect(html).toContain('src="/photos/interior.jpg"');
    expect(html).toContain('6 фото');
    expect(html).toContain('--mk-cols:3');
    expect(html).toContain('<div class="mk-light" hidden>');
    expect(html).toContain('class="mk-light-btn mk-light-prev"');
    expect(html).toContain('class="mk-light-btn mk-light-close"');
    // свои фото: ссылка, сток, без подписи; колонок 2
    const own = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'media-gallery', {
      title: 'Наши работы',
      cols: '2',
      items: 'https://cdn.example.com/1.jpg | Первое; city; <b>плохо</b> | <i>акцент</i>'
    });
    const ohtml = sheetCode(own.doc, 'sheet_1')!.html;
    expect(ohtml).toContain('Наши работы');
    expect(ohtml).toContain('--mk-cols:2');
    expect(count(ohtml, 'class="mk-gallery-cell"')).toBe(3);
    expect(ohtml).toContain('src="https://cdn.example.com/1.jpg"');
    expect(ohtml).toContain('src="/photos/city.jpg"');
    expect(ohtml).toContain('3 фото');
    expect(ohtml).toContain('&lt;b&gt;плохо&lt;/b&gt;');
    expect(ohtml).toContain('&lt;i&gt;акцент&lt;/i&gt;');
    expect(ohtml).not.toContain('<i>акцент</i>');
    expect(ohtml).toContain('alt="Первое"');
    // колонки зажимаются в 2–4
    const wide = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'media-gallery', { cols: '9' });
    expect(sheetCode(wide.doc, 'sheet_1')!.html).toContain('--mk-cols:4');
    const narrow = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'media-gallery', { cols: '1' });
    expect(sheetCode(narrow.doc, 'sheet_1')!.html).toContain('--mk-cols:2');
  });

  it('скриншоты: рамка браузера, телефона и без рамки, переключатель', () => {
    const r = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'media-shots', {});
    const html = sheetCode(r.doc, 'sheet_1')!.html;
    expect(html).toContain('data-mk-shots');
    expect(html).toContain('data-mk-media="shots"');
    expect(html).toContain('mk-shots-frame--browser');
    expect(html).toContain('class="mk-shots-bar"');
    expect(html).toContain('class="mk-shots-url">mysite.by<');
    expect(html).toContain('src="/photos/code.jpg"');
    expect(count(html, '<button type="button" class="mk-shots-thumb')).toBe(3);
    expect(html).toContain('data-mk-sthumb="0"');
    expect(html).toContain('data-mk-sthumb="2"');
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain('tabindex="-1"');
    expect(html).toContain('data-mk-sdir="-1"');
    expect(html).toContain('3 скриншота');
    expect(html).toContain('<span class="mk-shots-cap">Интерфейс редактора</span>');
    expect(html).toContain('<span class="mk-shots-count">1 / 3</span>');
    // телефон: без строки браузера
    const phone = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'media-shots', {
      frame: 'Телефон',
      url: 'site.ru',
      items: 'city | Карта объектов; nature'
    });
    const phtml = sheetCode(phone.doc, 'sheet_1')!.html;
    expect(phtml).toContain('mk-shots-frame--phone');
    expect(phtml).not.toContain('class="mk-shots-bar"');
    expect(phtml).not.toContain('mysite.by');
    expect(phtml).toContain('src="/photos/city.jpg"');
    expect(phtml).toContain('src="/photos/nature.jpg"');
    expect(phtml).toContain('2 скриншота');
    expect(phtml).toContain('aria-label="Скриншот 2"');
    // без рамки; один скриншот — навигация скрыта
    const none = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'media-shots', {
      frame: 'none',
      items: 'https://cdn.example.com/ui.png | Экран приложения'
    });
    const nhtml = sheetCode(none.doc, 'sheet_1')!.html;
    expect(nhtml).toContain('mk-shots-frame--none');
    expect(nhtml).not.toContain('class="mk-shots-bar"');
    expect(nhtml).toContain('<div class="mk-shots-nav" hidden>');
    expect(nhtml).toContain('1 скриншот<');
    expect(nhtml).toContain('src="https://cdn.example.com/ui.png"');
  });

  it('карточки с фото: услуги, тексты, колонки и экранирование', () => {
    const r = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'media-cards', {});
    const html = sheetCode(r.doc, 'sheet_1')!.html;
    expect(html).toContain('data-mk-media="cards"');
    expect(count(html, 'class="mk-cards-item"')).toBe(3);
    expect(html).toContain('src="/photos/code.jpg"');
    expect(html).toContain('src="/photos/interior.jpg"');
    expect(html).toContain('src="/photos/product.jpg"');
    expect(html).toContain('<h3 class="mk-cards-name">Лендинг</h3>');
    expect(html).toContain('class="mk-cards-text">Страница под одну цель');
    expect(html).toContain('--mk-cols:3');
    expect(html).toContain('3 карточки');
    const own = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'media-cards', {
      title: 'Кейсы',
      cols: '2',
      items: 'city | Городской портал | Каталог и карта; https://cdn.example.com/c.jpg | <b>Блог</b> | Текст про <i>всё</i>'
    });
    const ohtml = sheetCode(own.doc, 'sheet_1')!.html;
    expect(ohtml).toContain('Кейсы');
    expect(ohtml).toContain('--mk-cols:2');
    expect(ohtml).toContain('2 карточки');
    expect(ohtml).toContain('src="/photos/city.jpg"');
    expect(ohtml).toContain('src="https://cdn.example.com/c.jpg"');
    expect(ohtml).toContain('&lt;b&gt;Блог&lt;/b&gt;');
    expect(ohtml).toContain('&lt;i&gt;всё&lt;/i&gt;');
    const one = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'media-cards', { items: 'coffee | Кофейня' });
    expect(sheetCode(one.doc, 'sheet_1')!.html).toContain('1 карточка');
    expect(sheetCode(one.doc, 'sheet_1')!.html).not.toContain('mk-cards-text');
  });

  it('сравнение «до и после»: слои, подписи, ползунок', () => {
    const r = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'media-compare', {});
    const html = sheetCode(r.doc, 'sheet_1')!.html;
    expect(html).toContain('data-mk-compare');
    expect(html).toContain('data-mk-media="compare"');
    expect(html).toContain('src="/photos/interior.jpg"');
    expect(html).toContain('src="/photos/arch.jpg"');
    expect(html).toContain('class="mk-compare-img mk-compare-after"');
    expect(html).toContain('class="mk-compare-img mk-compare-beforeimg"');
    expect(html).toContain('mk-compare-tag--l">До<');
    expect(html).toContain('mk-compare-tag--r">После<');
    expect(html).toContain('--mk-pos:50%');
    expect(html).toContain('<input type="range" class="mk-compare-range" min="0" max="100" step="1" value="50"');
    expect(html).toContain('mk-compare-grip');
    expect(count(html, '<svg')).toBe(1);
    // свои фото и подписи, крайние положения
    const own = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'media-compare', {
      title: 'Ремонт',
      before: 'https://cdn.example.com/before.jpg',
      after: 'interior2',
      beforeLabel: 'Было',
      afterLabel: 'Стало',
      pos: '120'
    });
    const ohtml = sheetCode(own.doc, 'sheet_1')!.html;
    expect(ohtml).toContain('Ремонт');
    expect(ohtml).toContain('src="https://cdn.example.com/before.jpg"');
    expect(ohtml).toContain('src="/photos/interior2.jpg"');
    expect(ohtml).toContain('mk-compare-tag--l">Было<');
    expect(ohtml).toContain('mk-compare-tag--r">Стало<');
    expect(ohtml).toContain('--mk-pos:100%');
    expect(ohtml).toContain('value="100"');
    const bad = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'media-compare', { pos: 'abc' });
    expect(sheetCode(bad.doc, 'sheet_1')!.html).toContain('--mk-pos:50%');
    const zero = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'media-compare', { pos: '0' });
    expect(sheetCode(zero.doc, 'sheet_1')!.html).toContain('--mk-pos:0%');
  });

  it('превью медиа-компонента подключает mk-media и mk-kit', () => {
    const page = kitPreviewDoc('hero', { title: 'Свой заголовок' }, 320);
    expect(page).toContain('mk-media v1');
    expect(page).toContain('mk-hero');
    expect(page).toContain('Свой заголовок');
    expect(page).toContain('__mkMedia');
    expect(page).toContain('mk-kit v1');
    const gal = kitPreviewDoc('галерея', {}, 320);
    expect(gal).toContain('data-mk-gallery');
    expect(gal).toContain('mk-light');
    const cmp = kitPreviewDoc('media-compare', {}, 320);
    expect(cmp).toContain('mk-compare-stage');
  });

  it('рантайм и стили mk-media содержат нужные обработчики и правила', () => {
    for (const needle of [
      '__mkMedia',
      'initGallery',
      'initShots',
      'initCompare',
      'data-mk-gallery',
      'data-mk-shots',
      'data-mk-compare',
      'data-mk-ldir',
      'data-mk-sdir',
      'Escape',
      'ArrowLeft',
      'ArrowRight',
      'is-open',
      'mk-light-close',
      '--mk-pos'
    ]) {
      expect(KIT_MEDIA_JS).toContain(needle);
    }
    for (const needle of [
      '.mk-hero-title',
      '.mk-hero--bg',
      '.mk-gallery-grid',
      '.mk-light',
      '.mk-shots-bar',
      '.mk-shots-frame--phone',
      '.mk-shots-thumb.is-on',
      '.mk-cards-item',
      '.mk-compare-stage',
      '.mk-compare-beforeimg',
      '@media (max-width:820px)',
      '@media (max-width:760px)',
      '@media (prefers-reduced-motion:reduce)'
    ]) {
      expect(KIT_MEDIA_CSS).toContain(needle);
    }
  });
});
