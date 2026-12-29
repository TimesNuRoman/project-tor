import { describe, expect, it } from 'vitest';
import {
  KIT_CATS,
  KIT_COMPONENTS,
  KIT_CSS,
  KIT_CSS_MARK,
  KIT_CRM_CSS,
  KIT_CRM_CSS_MARK,
  KIT_CRM_JS,
  KIT_CRM_JS_MARK,
  KIT_OWN_LIMIT,
  KIT_OWN_SRC_LIMIT,
  addKitComponent,
  forkKitCustom,
  kitAction,
  kitAll,
  kitCustoms,
  kitDigest,
  kitFind,
  kitFindIn,
  kitPreviewDoc,
  kitSlug,
  removeKitCustom,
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
const CRM_IDS = ['crm-dashboard', 'crm-funnel', 'crm-kanban', 'crm-leads', 'crm-client'];

describe('kit: CRM-категория', () => {
  it('в каталоге есть категория crm и пять компонентов', () => {
    expect(KIT_CATS.some((c) => c.id === 'crm' && c.name === 'CRM')).toBe(true);
    const ids = KIT_COMPONENTS.filter((c) => c.cat === 'crm').map((c) => c.id);
    expect(ids).toEqual(CRM_IDS);
    expect(kitFind('канбан')?.id).toBe('crm-kanban');
    expect(kitFind('воронка')?.id).toBe('crm-funnel');
    expect(kitFind('лиды')?.id).toBe('crm-leads');
    expect(kitFind('карточка клиента')?.id).toBe('crm-client');
    expect(kitFind('срм')?.id).toBe('crm-dashboard');
    expect(kitFind('crm-клиент')?.id).toBe('crm-client');
  });

  it('list с cat=crm и info рассказывают о CRM-компонентах', () => {
    const doc = docWith([sheet('sheet_1', 'Лист 1')]);
    const list = kitAction(doc, 'list', { cat: 'crm' });
    expect(list.summary).toContain('[crm] CRM');
    for (const id of CRM_IDS) expect(list.summary).toContain('- ' + id + ' —');
    expect(list.summary).not.toContain('- tabs —');
    const info = kitAction(doc, 'info', { id: 'crm-leads' });
    expect(info.summary).toContain('Статус');
    expect(info.summary).toContain('kit action=add id=crm-leads');
  });

  it('вставка CRM-компонента подключает стили и скрипт mk-crm один раз', () => {
    let doc = docWith([sheet('sheet_1', 'Лист 1')]);
    doc = addKitComponent(doc, 'crm-dashboard', { title: 'Продажи' }).doc;
    let code = sheetCode(doc, 'sheet_1')!;
    expect(code.html).toContain('mk mk-crm mk-crm-dash');
    expect(code.html).toContain('Продажи');
    expect(code.html).toContain('data-mk-id="1"');
    expect(code.css.startsWith(KIT_CSS_MARK)).toBe(true);
    expect(count(code.css, KIT_CRM_CSS_MARK)).toBe(1);
    expect(code.css).toContain('.mk-crm-kanban');
    expect(code.js).toContain(KIT_CRM_JS_MARK);
    expect(code.js).toContain('__mkCrm');
    // второй CRM-компонент не дублирует стили и скрипт
    doc = addKitComponent(doc, 'crm-funnel', {}).doc;
    code = sheetCode(doc, 'sheet_1')!;
    expect(count(code.css, KIT_CSS_MARK)).toBe(1);
    expect(count(code.css, KIT_CRM_CSS_MARK)).toBe(1);
    expect(count(code.js, KIT_CRM_JS_MARK)).toBe(1);
    expect(code.html).toContain('mk-crm-funnel');
    // обычный компонент на свежем листе CRM-стили не тянет
    const plain = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'tab' + 's', {});
    const pcode = sheetCode(plain.doc, 'sheet_1')!;
    expect(pcode.css.length).toBe(KIT_CSS.length);
    expect(pcode.js).not.toContain(KIT_CRM_JS_MARK);
  });

  it('старый лист с mk-kit v1 получает CRM-стили и скрипт при вставке CRM', () => {
    const oldCss = KIT_CSS_MARK + '\n.user-css{color:red}';
    const doc = docWith([sheet('sheet_1', 'Лист 1', { code: { html: '<div class="old">old</div>', css: oldCss, js: '' } })]);
    const r = addKitComponent(doc, 'crm-client', { name: 'ООО «Вектор»' });
    expect(r.changed).toBe(true);
    const code = sheetCode(r.doc, 'sheet_1')!;
    expect(count(code.css, KIT_CSS_MARK)).toBe(1);
    expect(count(code.css, KIT_CRM_CSS_MARK)).toBe(1);
    expect(code.css).toContain('.user-css{color:red}');
    expect(code.css).not.toContain(KIT_CRM_CSS + '\n' + KIT_CRM_CSS);
    expect(code.html).toContain('mk mk-crm mk-crm-client');
    expect(code.html).toContain('ООО «Вектор»');
    expect(code.html).toContain('data-mk-id="1"');
  });

  it('дашборд: метрики, рост и падение', () => {
    const r = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'crm-dashboard', {
      title: 'Итоги квартала',
      items: '128 | Лидов | +18%; 12% | Конверсия | −3%; 4 500 ₽ | Чек'
    });
    const html = sheetCode(r.doc, 'sheet_1')!.html;
    expect(count(html, 'class="mk-crm-metric"')).toBe(3);
    expect(html).toContain('<b class="mk-crm-mval">128</b>');
    expect(html).toContain('<span class="mk-crm-mdelta">+18%</span>');
    expect(html).toContain('is-down">−3%');
    expect(html).toContain('Чек');
  });

  it('воронка: ширины и конверсия от первого этапа', () => {
    const r = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'crm-funnel', {
      items: 'Заявки | 100; Квалификация | 50; Оплата | 25'
    });
    const html = sheetCode(r.doc, 'sheet_1')!.html;
    expect(html).toContain('data-mk-crm-funnel');
    expect(count(html, 'class="mk-crm-frow"')).toBe(3);
    expect(html).toContain('style="--w:100%"');
    expect(html).toContain('style="--w:50%"');
    expect(html).toContain('style="--w:25%"');
    expect(html).toContain('<span class="mk-crm-fconv">50%</span>');
    expect(html).toContain('<span class="mk-crm-fconv">25%</span>');
    expect(html).toContain('mk-crm-fbar mk-s1');
  });

  it('канбан: колонки, раскладка карточек, счётчики и drag-атрибуты', () => {
    const r = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'crm-kanban', {
      title: 'Мои сделки',
      columns: 'Новые, В работе, Оплата',
      items: 'Новые | Клиент А | 10 ₽ | Анна; Оплата | Клиент Б | 20 ₽; 2 | Клиент В | 30 ₽; Неизвестный этап | Клиент Г'
    });
    const html = sheetCode(r.doc, 'sheet_1')!.html;
    expect(html).toContain('data-mk-crm-kanban');
    expect(html).toContain('Мои сделки');
    expect(count(html, 'class="mk-crm-col ')).toBe(3);
    // «Клиент В» попал в колонку 2 по номеру, «Клиент Г» — в первую по умолчанию
    expect(count(html, 'class="mk-crm-deal"')).toBe(4);
    expect(html).toContain('draggable="true"');
    expect(html).toContain('data-crm-deal="d-k1-1"');
    expect(html).toContain('<em class="mk-crm-col-n">2</em>');
    expect(html).toContain('Клиент А');
    expect(html).toContain('Анна');
  });

  it('лиды: статусы-бейджи, фильтр и числовая колонка', () => {
    const r = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'crm-leads', {
      columns: 'Клиент, Сумма, Статус',
      rows: 'ООО «Ромашка» | 45 000 ₽ | Новый; ИП Смирнов | 18 000 ₽ | В работе; Студия «Тон» | 64 000 ₽ | Оплачено; ООО «Заря» | 32 000 ₽ | Отказ; ООО «Тихоня» | 1 ₽ | Странно'
    });
    const html = sheetCode(r.doc, 'sheet_1')!.html;
    expect(html).toContain('class="mk-crm-lf is-on" data-crm-f="*"');
    expect(html).toContain('data-crm-f="Новый"');
    expect(html).toContain('data-crm-f="Оплачено"');
    expect(html).toContain('mk-crm-st is-new">Новый');
    expect(html).toContain('mk-crm-st is-work">В работе');
    expect(html).toContain('mk-crm-st is-win">Оплачено');
    expect(html).toContain('mk-crm-st is-lost">Отказ');
    expect(html).toContain('mk-crm-st is-other">Странно');
    expect(html).toContain('<td class="mk-crm-num">45 000 ₽</td>');
    expect(html).toContain('data-crm-status="В работе"');
    expect(html).toContain('mk-crm-lempty');
    expect(html).toContain('Заявки и лиды');
  });

  it('карточка клиента: инициалы из имени, этап, метрики, контакты, теги', () => {
    const r = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'crm-client', {
      name: 'ООО «Ромашка»',
      sub: 'Отдел закупок',
      stage: 'Оплачено',
      metrics: '450 000 ₽ | Сумма; 3 | Сделки',
      items: 'Телефон | +7 900 000-00-00; Email | a@b.ru',
      tags: 'VIP, Опт'
    });
    const html = sheetCode(r.doc, 'sheet_1')!.html;
    expect(html).toContain('data-mk-crm-client');
    expect(html).toContain('<span class="mk-crm-avatar" aria-hidden="true">Р</span>');
    expect(html).toContain('mk-crm-cl-name">ООО «Ромашка»');
    expect(html).toContain('mk-crm-cl-stage is-win">Оплачено');
    expect(count(html, 'class="mk-crm-cl-stat"')).toBe(2);
    expect(html).toContain('<span>Телефон</span><b>+7 900 000-00-00</b>');
    expect(count(html, 'class="mk-crm-tag"')).toBe(2);
    const ini = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'crm-client', { name: 'Иван Петров', initials: '', stage: '' });
    expect(sheetCode(ini.doc, 'sheet_1')!.html).toContain('>ИП<');
  });

  it('превью CRM-компонента подключает mk-crm и открывает интерактив', () => {
    const page = kitPreviewDoc('crm-kanban', {}, 320);
    expect(page).toContain('mk-crm v1');
    expect(page).toContain('mk-crm-kanban');
    expect(page).toContain('__mkCrm');
    expect(page).toContain('mk-kit v1');
  });

  it('рантайм и стили mk-crm содержат нужные обработчики', () => {
    for (const needle of ['__mkCrm', 'scanFunnel', 'scanKanban', 'scanLeads', 'dragstart', 'dragover', 'drop', 'data-crm-status', 'is-hide']) {
      expect(KIT_CRM_JS).toContain(needle);
    }
    for (const needle of ['.mk-crm-kanban', '.mk-crm-funnel', '.mk-crm-leads', '.mk-crm-client', '.mk-crm-deal', '.mk-crm-st.is-win', '@media (max-width:560px)', '@media (prefers-reduced-motion:reduce)']) {
      expect(KIT_CRM_CSS).toContain(needle);
    }
    expect(KIT_CRM_CSS.startsWith(KIT_CRM_CSS_MARK)).toBe(true);
    expect(KIT_CRM_JS.startsWith(KIT_CRM_JS_MARK)).toBe(true);
  });
});

describe('kit: свои компоненты и форки (doc.kit)', () => {
  it('slug и kitFindIn находят свои компоненты, kitAll добавляет их после встроенных', () => {
    expect(kitSlug('Моя доска')).toBe('moya-doska');
    expect(kitSlug('  CRM-!карточка ')).toBe('crm-kartochka');
    expect(kitSlug('***')).toBe('own');
    const doc0 = docWith([sheet('sheet_1', 'Лист 1')]);
    const r = kitAction(doc0, 'create', {
      id: 'my-plashka',
      name: 'Моя плашка',
      cat: 'blocks',
      desc: 'Своя плашка с заголовком',
      params: 'title | Заголовок | Привет\nnote | Текст | Мир | 1',
      template: '<section class="mk mk-own"><h2>{{title}}</h2><p>{{note}}</p></section>',
      css: '.mk-own{padding:20px}',
      js: 'console.log("own")'
    });
    expect(r.summary).toContain('создан');
    expect(kitCustoms(r.doc).length).toBe(1);
    expect(kitCustoms(r.doc)[0].id).toBe('my-plashka');
    expect(kitCustoms(r.doc)[0].params?.[1]?.def).toBe('Мир | 1');
    expect(kitFindIn(r.doc, 'my-plashka')?.own).toBe(true);
    expect(kitFindIn(r.doc, 'Моя плашка')?.id).toBe('my-plashka');
    expect(kitAll(r.doc).length).toBe(KIT_COMPONENTS.length + 1);
    expect(kitAll(r.doc)[KIT_COMPONENTS.length].id).toBe('my-plashka');
    // исходный документ не мутирован
    expect(kitCustoms(doc0).length).toBe(0);
    expect(doc0.kit).toBeUndefined();
  });

  it('create: без name или template — понятная ошибка, документ не меняется', () => {
    const doc = docWith([sheet('sheet_1', 'Лист 1')]);
    const r1 = kitAction(doc, 'create', { template: '<div class="mk">x</div>' });
    expect(r1.doc).toBe(doc);
    expect(r1.summary).toContain('name');
    const r2 = kitAction(doc, 'create', { name: 'Пустой' });
    expect(r2.doc).toBe(doc);
    expect(r2.summary).toContain('template');
    const r3 = kitAction(doc, 'create', { name: 'Длинный', template: '<div>' + 'x'.repeat(KIT_OWN_SRC_LIMIT + 10) + '</div>' });
    expect(r3.doc).toBe(doc);
    expect(r3.summary).toContain('длиннее');
  });

  it('свой компонент вставляется с подстановкой параметров, экранированием, css и js-блоками', () => {
    let doc = docWith([sheet('sheet_1', 'Лист 1')]);
    doc = kitAction(doc, 'create', {
      name: 'Моя плашка',
      cat: 'blocks',
      desc: 'Плашка',
      params: 'title | Заголовок | Привет\nraw | Разметка | \nnote | Текст | Мир | 1',
      template: '<section class="mk mk-own"><h2>{{title}}</h2><div class="raw">{{{raw}}}</div><p>{{note}}</p></section>',
      css: '.mk-own{padding:20px}',
      js: 'console.log("own")'
    }).doc;
    const id = kitCustoms(doc)[0].id;
    expect(id).toBe('moya-plashka');
    const ins = addKitComponent(doc, id, { title: 'A & B <script>', raw: '<b>жирный</b>', note: 'строка 1\nстрока 2' });
    expect(ins.changed).toBe(true);
    expect(ins.summary).toContain('добавлен');
    expect(ins.summary).toContain('свой');
    expect(ins.summary).toContain('kit action=update id=' + id);
    const code = sheetCode(ins.doc, 'sheet_1')!;
    expect(code.html).toContain('<h2>A &amp; B &lt;script&gt;</h2>');
    expect(code.html).not.toContain('<script>');
    expect(code.html).toContain('<div class="raw"><b>жирный</b></div>');
    expect(code.html).toContain('<p>строка 1\nстрока 2</p>');
    expect(code.html).toContain('data-mk-id="1"');
    expect(code.css.startsWith(KIT_CSS_MARK)).toBe(true);
    expect(code.css).toContain('/* mk-kit:own:' + id + ' css */');
    expect(code.css).toContain('.mk-own{padding:20px}');
    expect(code.js).toContain('/* mk-kit:own:' + id + ' js */');
    expect(code.js).toContain('console.log("own")');
    expect(count(code.css, '/* mk-kit:own:' + id + ' css */')).toBe(1);
    // превью своего компонента содержит свои стили и шаблон
    const pv = kitPreviewDoc(id, { title: 'Из превью' }, 320, doc);
    expect(pv).toContain('mk-own');
    expect(pv).toContain('Из превью');
    expect(pv).toContain('.mk-own{padding:20px}');
    // каталог и info показывают свой компонент
    expect(kitAction(doc, 'list', {}).summary).toContain('moya-plashka');
    expect(kitAction(doc, 'list', {}).summary).toContain('Своих и форков в документе: 1');
    expect(kitAction(doc, 'list', {}).summary).toContain('Свой.');
    expect(kitAction(doc, 'info', { id }).summary).toContain('template:');
  });

  it('два своих компонента с одинаковым именем получают разные id, лимит соблюдается', () => {
    let doc = docWith([sheet('sheet_1', 'Лист 1')]);
    for (let i = 0; i < KIT_OWN_LIMIT; i++) {
      const r = kitAction(doc, 'create', { name: 'Плашка', template: '<div class="mk">x</div>' });
      expect(r.summary).toContain('создан');
      doc = r.doc;
    }
    expect(kitCustoms(doc).length).toBe(KIT_OWN_LIMIT);
    expect(kitCustoms(doc)[0].id).toBe('plashka');
    expect(kitCustoms(doc)[1].id).toBe('plashka-2');
    const over = kitAction(doc, 'create', { name: 'Ещё одна', template: '<div class="mk">x</div>' });
    expect(over.doc).toBe(doc);
    expect(over.summary).toContain('Лимит');
  });

  it('fork встроенного: наследует параметры и категорию, поддерживает replace и template', () => {
    const doc0 = docWith([sheet('sheet_1', 'Лист 1')]);
    const f1 = kitAction(doc0, 'fork', { id: 'crm-kanban' });
    expect(f1.summary).toContain('Форк');
    expect(kitCustoms(f1.doc)[0].id).toBe('crm-kanban-fork');
    expect(kitCustoms(f1.doc)[0].base).toBe('crm-kanban');
    expect(kitCustoms(f1.doc)[0].cat).toBe('crm');
    expect(kitFindIn(f1.doc, 'crm-kanban-fork')?.params.map((p) => p.key)).toContain('columns');
    // replace: меняем заголовок и оборачиваем в свой контейнер
    const f2 = kitAction(f1.doc, 'update', {
      id: 'crm-kanban-fork',
      name: 'Мои сделки',
      desc: 'Форк канбана',
      replace: 'Доска сделок => Мои сделки\nmk-crm-kanban => mk-crm-kanban my-board',
      css: '.my-board{border-color:#111}',
      template: '<div class="board-wrap">{{{html}}}</div>'
    });
    expect(f2.summary).toContain('обновлён');
    const raw = kitCustoms(f2.doc)[0];
    expect(raw.name).toBe('Мои сделки');
    expect(raw.replace?.length).toBe(2);
    const ins = addKitComponent(f2.doc, 'crm-kanban-fork', {});
    expect(ins.changed).toBe(true);
    expect(ins.summary).toContain('форк crm-kanban');
    const code = sheetCode(ins.doc, 'sheet_1')!;
    expect(code.html.startsWith('<div data-mk-id="1" class="board-wrap">')).toBe(true);
    expect(code.html).toContain('Мои сделки</h3>');
    expect(code.html).not.toContain('Доска сделок</h3>');
    expect(code.html).toContain('mk-crm-kanban my-board');
    expect(code.css).toContain('/* mk-kit:own:crm-kanban-fork css */');
    expect(code.css).toContain('.my-board{border-color:#111}');
    // CRM-ассеты подключились, т.к. категория форка — crm
    expect(count(code.css, KIT_CRM_CSS_MARK)).toBe(1);
    expect(count(code.js, KIT_CRM_JS_MARK)).toBe(1);
    // превью форка тоже с CRM-рантаймом и своими стилями
    const pv = kitPreviewDoc('crm-kanban-fork', {}, 320, f2.doc);
    expect(pv).toContain('board-wrap');
    expect(pv).toContain('__mkCrm');
    expect(pv).toContain('.my-board{border-color:#111}');
  });

  it('fork с своими параметрами подставляет их по умолчанию', () => {
    const doc = docWith([sheet('sheet_1', 'Лист 1')]);
    const r = kitAction(doc, 'fork', {
      id: 'crm-funnel',
      new_id: 'my-funnel',
      params: 'title | Заголовок воронки | Моя воронка\nitems | Этапы | A | 10; B | 5 | 1'
    });
    expect(kitCustoms(r.doc)[0].id).toBe('my-funnel');
    const ins = addKitComponent(r.doc, 'my-funnel', {});
    const html = sheetCode(ins.doc, 'sheet_1')!.html;
    expect(html).toContain('Моя воронка');
    expect(html).toContain('<span class="mk-crm-flab">A</span>');
    expect(html).toContain('<span class="mk-crm-fconv">50%</span>');
  });

  it('update: встроенный менять нельзя, свой — можно; reset возвращает форк к базе', () => {
    const doc = docWith([sheet('sheet_1', 'Лист 1')]);
    const no = kitAction(doc, 'update', { id: 'crm-leads', name: 'X' });
    expect(no.doc).toBe(doc);
    expect(no.summary).toContain('встроенный');
    expect(no.summary).toContain('fork');
    const f1 = kitAction(doc, 'fork', { id: 'crm-leads', name: 'Лиды (свои)', replace: 'Заявки и лиды => Мои лиды', css: '.x{color:red}', js: 'void 0' });
    const id = kitCustoms(f1.doc)[0].id;
    expect(id).toBe('crm-leads-fork');
    expect(kitCustoms(f1.doc)[0].css).toBe('.x{color:red}');
    // обновляем только desc — replace/css/js сохраняются
    const f2 = kitAction(f1.doc, 'update', { id, desc: 'Новое описание' });
    const raw2 = kitCustoms(f2.doc)[0];
    expect(raw2.desc).toBe('Новое описание');
    expect(raw2.replace?.length).toBe(1);
    expect(raw2.css).toBe('.x{color:red}');
    expect(raw2.name).toBe('Лиды (свои)');
    // пустые строки очищают поля
    const f3 = kitAction(f2.doc, 'update', { id, replace: '', css: '', js: '' });
    const raw3 = kitCustoms(f3.doc)[0];
    expect(raw3.replace).toBeUndefined();
    expect(raw3.css).toBeUndefined();
    expect(raw3.js).toBeUndefined();
    expect(raw3.template).toBeUndefined();
    // reset возвращает имя/категорию/описание базы и очищает правки
    const f4 = kitAction(f3.doc, 'update', { id, template: '<div class="w">{{{html}}}</div>', css: '.y{}' });
    expect(kitCustoms(f4.doc)[0].css).toBe('.y{}');
    const rs = kitAction(f4.doc, 'reset', { id });
    const raw4 = kitCustoms(rs.doc)[0];
    expect(raw4.name).toBe('Заявки и лиды (форк)');
    expect(raw4.desc).toBe(kitFind('crm-leads')!.desc);
    expect(raw4.cat).toBe('crm');
    expect(raw4.base).toBe('crm-leads');
    expect(raw4.template).toBeUndefined();
    expect(raw4.replace).toBeUndefined();
    expect(raw4.css).toBeUndefined();
    expect(rs.summary).toContain('сброшен');
    // reset самостоятельного компонента — нечего сбрасывать
    const c1 = kitAction(doc, 'create', { name: 'Своё', template: '<div class="mk">x</div>' });
    const rs2 = kitAction(c1.doc, 'reset', { id: kitCustoms(c1.doc)[0].id });
    expect(rs2.summary).toContain('не форк');
  });

  it('fork своего компонента делает копию, remove удаляет только свои', () => {
    const doc = docWith([sheet('sheet_1', 'Лист 1')]);
    const c1 = kitAction(doc, 'create', {
      name: 'Карточка',
      template: '<div class="mk"><b>{{title}}</b></div>',
      params: 'title | Заголовок | Исходная',
      css: '.mk b{color:red}'
    });
    const id = kitCustoms(c1.doc)[0].id;
    const fk = forkKitCustom(c1.doc, { id, new_id: 'kopiya-kartochki' });
    expect(kitCustoms(fk.doc).length).toBe(2);
    expect(kitCustoms(fk.doc)[1].id).toBe('kopiya-kartochki');
    expect(kitCustoms(fk.doc)[1].name).toBe('Карточка (копия)');
    expect(kitCustoms(fk.doc)[1].base).toBeUndefined();
    const ins = addKitComponent(fk.doc, 'kopiya-kartochki', { title: 'Копия' });
    const html = sheetCode(ins.doc, 'sheet_1')!.html;
    expect(html).toContain('<b>Копия</b>');
    expect(sheetCode(ins.doc, 'sheet_1')!.css).toContain('.mk b{color:red}');
    // встроенный удалить нельзя
    const rmBuilt = kitAction(fk.doc, 'remove', { id: 'crm-client' });
    expect(rmBuilt.doc).toBe(fk.doc);
    expect(rmBuilt.summary).toContain('встроенный');
    // свой удаляется, и после этого add не находит его
    const rm = kitAction(fk.doc, 'remove', { id });
    expect(rm.summary).toContain('удалён');
    expect(kitCustoms(rm.doc).length).toBe(1);
    expect(kitFindIn(rm.doc, id)).toBeNull();
    const gone = addKitComponent(rm.doc, id, {});
    expect(gone.changed).toBe(false);
    expect(gone.summary).toContain('не найден');
    const rmLast = kitAction(rm.doc, 'remove', { id: 'kopiya-kartochki' });
    expect(rmLast.doc.kit).toBeUndefined();
    expect(removeKitCustom(rmLast.doc, 'nope').removed).toBe(false);
  });

  it('update своего компонента обновляет управляемый блок стилей, а не плодит копии', () => {
    let doc = docWith([sheet('sheet_1', 'Лист 1')]);
    doc = kitAction(doc, 'create', { name: 'Блок', template: '<div class="mk mk-my">{{title}}</div>', params: 'title | Заголовок | 1', css: '.mk-my{a:1}' }).doc;
    const id = kitCustoms(doc)[0].id;
    doc = addKitComponent(doc, id, {}).doc;
    doc = kitAction(doc, 'update', { id, css: '.mk-my{a:2}' }).doc;
    doc = addKitComponent(doc, id, { title: '2' }).doc;
    const code = sheetCode(doc, 'sheet_1')!;
    expect(count(code.css, '/* mk-kit:own:' + id + ' css */')).toBe(1);
    expect(code.css).toContain('.mk-my{a:2}');
    expect(code.css).not.toContain('.mk-my{a:1}');
    expect(count(code.html, 'class="mk mk-my"')).toBe(2);
  });

  it('подсказка kitDigest рассказывает про CRM и свои компоненты', () => {
    const d = kitDigest();
    expect(d).toContain('kit action=add');
    expect(d).toContain('crm-kanban');
    expect(d).toContain('crm-leads');
    expect(d).toContain('kit action=fork');
    expect(d).toContain('kit action=create');
    expect(d).toContain('kit action=update');
    expect(d).toContain('kit action=reset');
    expect(d).toContain('kit action=remove');
    expect(d).toContain('doc.kit');
    // кит вырос до 60 компонентов в 13 категориях — держим подсказку компактной, но с запасом
    expect(d.length).toBeLessThan(9000);
  });
});
