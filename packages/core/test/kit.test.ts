import { describe, expect, it } from 'vitest';
import {
  KIT_COMPONENTS,
  KIT_CSS,
  KIT_CSS_MARK,
  KIT_JS,
  KIT_JS_MARK,
  addKitComponent,
  kitAction,
  kitDigest,
  kitFind,
  kitPreviewDoc,
  sheetCode,
  syncKitNav,
  type Document,
  type SceneNode,
  type Sheet
} from '../src/index';

function sheet(id: string, name: string, extra: Partial<Sheet> = {}): Sheet {
  return { id, name, w: 1200, h: 800, background: '#FFFFFF', nodes: [], ...extra };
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

const txtNode = {
  id: 't1',
  type: 'text',
  name: 'Текст',
  x: 10,
  y: 10,
  w: 200,
  h: 40,
  rotation: 0,
  opacity: 1,
  visible: true,
  locked: false,
  fill: '#000000',
  stroke: null,
  strokeWidth: 1,
  radius: 0,
  text: 'Привет',
  fontSize: 20,
  fontWeight: 400,
  fontFamily: 'Arial',
  align: 'left',
  lineHeight: 1.2
} as unknown as SceneNode;

const count = (src: string, needle: string) => src.split(needle).length - 1;

describe('kit: каталог', () => {
  it('включает блоки, графики, таблицы и интерактив', () => {
    const cats = new Set(KIT_COMPONENTS.map((c) => c.cat));
    expect(cats.has('blocks')).toBe(true);
    expect(cats.has('charts')).toBe(true);
    expect(cats.has('tables')).toBe(true);
    expect(cats.has('interactive')).toBe(true);
    expect(KIT_COMPONENTS.length).toBeGreaterThanOrEqual(15);
    const ids = KIT_COMPONENTS.map((c) => c.id);
    for (const id of ['block', 'map', 'chart-bar', 'chart-line', 'chart-donut', 'chart-hbar', 'chart-spark', 'table', 'compare', 'tabs', 'faq', 'modal', 'carousel', 'counters', 'form']) {
      expect(ids).toContain(id);
    }
  });

  it('находит по id, алиасу, названию', () => {
    expect(kitFind('chart-bar')?.id).toBe('chart-bar');
    expect(kitFind('карусель')?.id).toBe('carousel');
    expect(kitFind('аккордеон')?.id).toBe('faq');
    expect(kitFind('Карта связей')?.id).toBe('map');
    expect(kitFind('нет-такого')).toBeNull();
  });

  it('kit action=list и info рассказывают о компонентах', () => {
    const doc = docWith([sheet('s1', 'Лист 1')]);
    const list = kitAction(doc, 'list', {});
    expect(list.summary).toContain('chart-donut');
    expect(list.summary).toContain('[interactive]');
    const onlyCharts = kitAction(doc, 'list', { cat: 'charts' });
    expect(onlyCharts.summary).toContain('chart-bar');
    expect(onlyCharts.summary).not.toContain('- tabs —');
    const found = kitAction(doc, 'list', { query: 'таблиц' });
    expect(found.summary).toContain('table');
    const info = kitAction(doc, 'info', { id: 'form' });
    expect(info.summary).toContain('fields');
    expect(info.summary).toContain('kit action=add id=form');
    const miss = kitAction(doc, 'info', { id: 'nope' });
    expect(miss.summary).toContain('не найден');
    expect(kitDigest()).toContain('kit action=add');
  });
});

describe('kit: вставка в лист', () => {
  it('пустой лист становится кодовым: подключает стили и скрипт один раз', () => {
    const doc = docWith([sheet('sheet_1', 'Лист 1')]);
    const r1 = addKitComponent(doc, 'block', { title: 'Первый' });
    expect(r1.changed).toBe(true);
    expect(r1.created).toBe(false);
    const code = sheetCode(r1.doc, 'sheet_1')!;
    expect(code.html).toContain('mk mk-block');
    expect(code.html).toContain('Первый');
    expect(code.css.startsWith(KIT_CSS_MARK)).toBe(true);
    expect(count(code.css, KIT_CSS_MARK)).toBe(1);
    expect(code.js).toContain(KIT_JS_MARK);
    expect(count(code.html, 'class="mk mk-snav"')).toBe(1);
    const r2 = addKitComponent(r1.doc, 'фаq'.replace('q', 'q') === 'фаq' ? 'faq' : 'faq', {});
    const code2 = sheetCode(r2.doc, 'sheet_1')!;
    expect(count(code2.css, KIT_CSS_MARK)).toBe(1);
    expect(count(code2.js, '/* mk-kit v1 */')).toBe(1);
    expect(code2.css.length).toBe(KIT_CSS.length);
  });

  it('смысловые блоки связываются навигацией и ссылкой «Далее»', () => {
    let doc = docWith([sheet('sheet_1', 'Лист 1')]);
    doc = addKitComponent(doc, 'block', { label: 'Проблема', title: 'Есть боль' }).doc;
    doc = addKitComponent(doc, 'block', { label: 'Решение', title: 'Наш подход' }).doc;
    doc = addKitComponent(doc, 'block', { label: 'Результат', title: 'Что получит клиент' }).doc;
    const html = sheetCode(doc, 'sheet_1')!.html;
    expect(count(html, 'class="mk mk-snav"')).toBe(1);
    expect(html.indexOf('mk-snav')).toBeLessThan(html.indexOf('id="blk-1"'));
    expect(count(html, 'class="mk-snav-item"')).toBe(3);
    expect(html).toContain('href="#blk-1"');
    expect(html).toContain('href="#blk-3"');
    expect(count(html, 'data-mk-auto="next"')).toBe(2);
    expect(html).toContain('href="#blk-2">Далее: Решение');
    expect(html).toContain('href="#blk-3">Далее: Результат');
    expect(html).not.toContain('href="#blk-1">Далее');
    // нумерация блоков по порядку
    expect(html).toContain('<span class="mk-block-num">1</span>');
    expect(html).toContain('<span class="mk-block-num">3</span>');
  });

  it('syncKitNav убирает старую навигацию и перенумеровывает блоки', () => {
    const raw =
      '<section class="mk mk-block" id="blk-1"><div class="mk-block-head"><span class="mk-block-num">7</span><span class="mk-block-label">А</span></div><div class="mk-block-links"><a class="mk-block-next" data-mk-auto="next" href="#blk-2">Далее: Б →</a></div></section>' +
      '<section class="mk mk-block" id="blk-2"><div class="mk-block-head"><span class="mk-block-num">9</span><span class="mk-block-label">Б</span></div><div class="mk-block-links"></div></section>';
    const out = syncKitNav(raw);
    expect(count(out, 'class="mk mk-snav"')).toBe(1);
    expect(count(out, 'class="mk-snav-item"')).toBe(2);
    expect(out).toContain('<span class="mk-block-num">1</span>');
    expect(out).toContain('<span class="mk-block-num">2</span>');
    expect(count(out, 'data-mk-auto="next"')).toBe(1);
    expect(out).toContain('Далее: Б');
    // без блоков HTML не меняется
    expect(syncKitNav('<div>без блоков</div>')).toBe('<div>без блоков</div>');
  });

  it('не трогает лист с блоками: создаёт кодовый лист «Компоненты»', () => {
    const blocks = sheet('sheet_1', 'Блоки', { nodes: [txtNode] });
    const doc = docWith([blocks]);
    const r = addKitComponent(doc, 'chart-bar', {});
    expect(r.changed).toBe(true);
    expect(r.created).toBe(true);
    expect(r.doc.sheets?.length).toBe(2);
    expect(r.sheetName).toBe('Компоненты');
    expect(r.doc.activeSheetId).toBe(r.sheetId);
    const old = r.doc.sheets![0];
    expect(old.nodes.length).toBe(1);
    expect(old.code).toBeUndefined();
    const code = sheetCode(r.doc, r.sheetId)!;
    expect(code.html).toContain('mk-bar');
    // второй компонент — на тот же созданный лист
    const r2 = addKitComponent(r.doc, 'tabs', {});
    expect(r2.sheetId).toBe(r.sheetId);
    expect(r2.doc.sheets?.length).toBe(2);
  });

  it('карта связей: узлы и стрелки по именам', () => {
    const doc = docWith([sheet('sheet_1', 'Лист 1')]);
    const r = addKitComponent(doc, 'map', {
      title: 'Путь клиента',
      nodes: 'Знакомство, Выбор, Заказ, Повтор',
      edges: 'Знакомство>Выбор, Выбор>Заказ, Заказ>Повтор, Выбор>Повтор, Неизвестно>Заказ'
    });
    const html = sheetCode(r.doc, 'sheet_1')!.html;
    expect(html).toContain('mk mk-map');
    expect(count(html, 'data-node="n')).toBe(4);
    expect(count(html, 'class="mk-map-edge')).toBe(4);
    expect(count(html, 'class="mk-map-arrow')).toBe(4);
    expect(html).toContain('data-a="n0" data-b="n1"');
    expect(html).toContain('Путь клиента');
  });

  it('графики: столбцы, линия, круговая, полосы, спарклайн', () => {
    const doc = docWith([sheet('sheet_1', 'Лист 1')]);
    const bar = addKitComponent(doc, 'chart-bar', { title: 'Выручка', labels: 'Янв, Фев, Мар', values: '10, 20, 30' });
    const h1 = sheetCode(bar.doc, 'sheet_1')!.html;
    expect(count(h1, 'class="mk-bar')).toBe(3);
    expect(h1).toContain('mk-grid-line');
    expect(h1).toContain('>30<');
    const line = addKitComponent(bar.doc, 'chart-line', { labels: 'Янв, Фев, Мар', values: '5, 9, 7' });
    const h2 = sheetCode(line.doc, 'sheet_1')!.html;
    expect(h2).toContain('class="mk-line');
    expect(h2).toContain('class="mk-area');
    expect(count(h2, 'class="mk-dot')).toBe(3);
    const donut = addKitComponent(line.doc, 'chart-donut', { labels: 'A, B, C', values: '50, 30, 20', unit: '%' });
    const h3 = sheetCode(donut.doc, 'sheet_1')!.html;
    expect(count(h3, 'class="mk-seg')).toBe(3);
    expect(count(h3, 'class="mk-legend')).toBe(1);
    expect(h3).toContain('>100%<');
    expect(h3).toContain('data-val="50"');
    const hbar = addKitComponent(donut.doc, 'chart-hbar', { labels: 'Поиск, Реклама', values: '80, 40' });
    const h4 = sheetCode(hbar.doc, 'sheet_1')!.html;
    expect(count(h4, 'class="mk-hfill')).toBe(2);
    expect(h4).toContain('--w:100.0%');
    expect(h4).toContain('--w:50.0%');
    const spark = addKitComponent(hbar.doc, 'chart-spark', { label: 'MRR', value: '120 000', delta: '-3%', down: '1', values: '5, 6, 4, 3' });
    const h5 = sheetCode(spark.doc, 'sheet_1')!.html;
    expect(h5).toContain('mk-spark-line');
    expect(h5).toContain('mk-spark-area');
    expect(h5).toContain('mk-spark-delta is-down');
  });

  it('таблица: сортируемые заголовки, числовые data-v, галочки', () => {
    const doc = docWith([sheet('sheet_1', 'Лист 1')]);
    const r = addKitComponent(doc, 'table', {
      title: 'Тарифы',
      columns: 'Тариф, Цена, Срок, SEO',
      rows: 'Старт | 490 | 3 дня | +; Про | 1990 | 14 дней | —',
      col: '4'
    });
    const html = sheetCode(r.doc, 'sheet_1')!.html;
    expect(count(html, '<th scope="col"')).toBe(4);
    expect(count(html, 'class="mk-sort"')).toBe(4);
    expect(count(html, '<tr>')).toBe(3);
    expect(html).toContain('data-v="490"');
    expect(html).toContain('data-v="1990"');
    expect(html).toContain('class="mk-yes is-col"');
    expect(html).toContain('class="mk-no is-col"');
    expect(html).toContain('th scope="col" class="is-col"');
    // compare по умолчанию подсвечивает колонку «Про»
    const cmp = addKitComponent(r.doc, 'compare', {});
    expect(sheetCode(cmp.doc, 'sheet_1')!.html).toContain('Сравнение тарифов');
  });

  it('интерактив: вкладки, аккордеон, окно, карусель, счётчики, форма', () => {
    let doc = docWith([sheet('sheet_1', 'Лист 1')]);
    const tabs = addKitComponent(doc, 'tabs', { items: 'Один: Текст один; Два: Текст два; Три: Текст три' });
    doc = tabs.doc;
    const h1 = sheetCode(doc, 'sheet_1')!.html;
    expect(count(h1, 'role="tab"')).toBe(3);
    expect(count(h1, 'role="tabpanel"')).toBe(3);
    expect(h1).toContain('id="tk-k1-0"');
    expect(h1).toContain('id="tp-k1-2"');
    expect(h1).toContain('aria-selected="true"');
    expect(count(h1, ' hidden>')).toBeGreaterThanOrEqual(2);

    const faq = addKitComponent(doc, 'faq', { items: 'Вопрос раз: Ответ раз; Вопрос два: Ответ два' });
    doc = faq.doc;
    const h2 = sheetCode(doc, 'sheet_1')!.html;
    expect(count(h2, '<details class="mk-faq-item"')).toBe(2);
    expect(h2).toContain('<details class="mk-faq-item" open>');

    const modal = addKitComponent(doc, 'modal', { button: 'Заказать', title: 'Готово' });
    doc = modal.doc;
    const h3 = sheetCode(doc, 'sheet_1')!.html;
    expect(h3).toContain('data-mk-open="dlg-k3"');
    expect(h3).toContain('<dialog class="mk-dialog" id="dlg-k3"');
    expect(h3).toContain('data-mk-close="1"');

    const car = addKitComponent(doc, 'carousel', { items: 'Шаг 1: Раз; Шаг 2: Два; Шаг 3: Три' });
    doc = car.doc;
    const h4 = sheetCode(doc, 'sheet_1')!.html;
    expect(count(h4, 'class="mk-slide"')).toBe(3);
    expect(count(h4, 'aria-label="Слайд ')).toBe(3);
    expect(count(h4, 'class="mk-car-dot is-on"')).toBe(1);
    expect(h4).toContain('data-dir="-1"');

    const cnt = addKitComponent(doc, 'counters', { items: '1200+ | Клиентов; 4,8 | Рейтинг; 12 лет | Опыт' });
    doc = cnt.doc;
    const h5 = sheetCode(doc, 'sheet_1')!.html;
    expect(h5).toContain('data-to="1200" data-dec="0" data-prefix="" data-suffix="+"');
    expect(h5).toContain('1 200+');
    expect(h5).toContain('data-dec="1"');
    expect(h5).toContain('4,8');
    expect(h5).toContain('data-suffix=" лет"');

    const form = addKitComponent(doc, 'form', { title: 'Заявка', fields: 'Имя: text; Email: email; Сообщение: textarea' });
    doc = form.doc;
    const h6 = sheetCode(doc, 'sheet_1')!.html;
    expect(count(h6, 'class="mk-field"')).toBe(3);
    expect(h6).toContain('type="email"');
    expect(h6).toContain('<textarea');
    expect(h6).toContain('class="mk-err"');
    expect(h6).toContain('mk-form-done');
    expect(h6).toContain('id="mf-k6-1"');

    // у двух вкладок разные id — uid растёт
    const tabs2 = addKitComponent(doc, 'tabs', { items: 'А: раз; Б: два' });
    const h7 = sheetCode(tabs2.doc, 'sheet_1')!.html;
    expect(h7).toContain('id="tk-k7-0"');
    expect(count(h7, 'id="tk-k1-0"')).toBe(1);
  });

  it('экранирует пользовательский текст', () => {
    const doc = docWith([sheet('sheet_1', 'Лист 1')]);
    const r = addKitComponent(doc, 'block', { label: '<b>Х</b>', title: 'A & B <script>' });
    const html = sheetCode(r.doc, 'sheet_1')!.html;
    expect(html).toContain('&lt;b&gt;Х&lt;/b&gt;');
    expect(html).toContain('A &amp; B &lt;script&gt;');
    expect(html).not.toContain('<script>');
    expect(html).toContain('data-snav="&lt;b&gt;Х&lt;/b&gt;"');
  });

  it('отказывает, если не помещается в лимит, и не портит документ', () => {
    const big = 'x'.repeat(199500);
    const sheetBig = sheet('sheet_1', 'Лист 1', { code: { html: '<p>' + big + '</p>', css: '', js: '' } });
    const doc = docWith([sheetBig]);
    const r = addKitComponent(doc, 'block', {});
    expect(r.changed).toBe(false);
    expect(r.summary).toContain('лимит');
    expect(r.doc).toBe(doc);
  });

  it('пишет несуществующий id в ответ, не меняя лист', () => {
    const doc = docWith([sheet('sheet_1', 'Лист 1')]);
    const r = addKitComponent(doc, 'wat', {});
    expect(r.changed).toBe(false);
    expect(r.summary).toContain('не найден');
    expect(sheetCode(r.doc)).toBeNull();
  });

  it('превью-страница самодостаточна', () => {
    const page = kitPreviewDoc('chart-donut', {}, 320);
    expect(page.startsWith('<!doctype html>')).toBe(true);
    expect(page).toContain('mk-kit v1');
    expect(page).toContain('mk-donut');
    expect(page).toContain('min-width:320px');
    expect(kitPreviewDoc('nope')).toContain('Компонент не найден');
  });

  it('рантайм содержит обработчики для всех интерактивных классов', () => {
    for (const needle of ['mk-map', 'mk-tabs', 'mk-faq', 'mk-dialog', 'mk-carousel', 'mk-count', 'mk-form', 'mk-table table', 'mk-donut', 'mk-snav', '__mkKit']) {
      expect(KIT_JS).toContain(needle);
    }
    expect(KIT_CSS).toContain('.mk-block');
    expect(KIT_CSS).toContain('.mk-map-edge');
    expect(KIT_CSS).toContain('.mk-table');
    expect(KIT_CSS).toContain('.mk-dialog');
    expect(KIT_CSS).toContain('@media (max-width:560px)');
  });
});
