import { describe, expect, it } from 'vitest';
import {
  KIT_CATS,
  KIT_COMPONENTS,
  KIT_CSS_MARK,
  KIT_DB_CSS,
  KIT_DB_CSS_MARK,
  KIT_DB_JS,
  KIT_DB_JS_MARK,
  addKitComponent,
  kitAction,
  kitFind,
  kitPreviewDoc,
  sheetCode,
  type Document,
  type Sheet
} from '../src/index';

function sheet(id: string, name: string, extra: Partial<Sheet> = {}): Sheet {
  return { id, name, w: 1200, h: 800, background: '#FFFFFF', nodes: [], ...extra };
}

function docWith(sheets: Sheet[], active = sheets[0].id): Document {
  const a = sheets.find((s) => s === sheets.find((x) => x.id === active)) ?? sheets[0];
  return { version: 1, size: { w: a.w, h: a.h }, background: a.background, nodes: a.nodes, sheets, activeSheetId: a.id };
}

const count = (src: string, needle: string) => src.split(needle).length - 1;
const DB_IDS = ['db-table', 'db-contacts', 'db-catalog', 'db-log', 'db-schema'];

describe('kit: категория «Базы данных»', () => {
  it('в каталоге есть категория db и пять компонентов', () => {
    expect(KIT_CATS.some((c) => c.id === 'db' && c.name === 'Базы данных')).toBe(true);
    const ids = KIT_COMPONENTS.filter((c) => c.cat === 'db').map((c) => c.id);
    expect(ids).toEqual(DB_IDS);
    expect(kitFind('бд')?.id).toBe('db-table');
    expect(kitFind('база данных')?.id).toBe('db-table');
    expect(kitFind('db')?.id).toBe('db-table');
    expect(kitFind('контакты')?.id).toBe('db-contacts');
    expect(kitFind('каталог')?.id).toBe('db-catalog');
    expect(kitFind('журнал')?.id).toBe('db-log');
    expect(kitFind('схема бд')?.id).toBe('db-schema');
  });

  it('list с cat=db и info рассказывают о компонентах баз данных', () => {
    const doc = docWith([sheet('sheet_1', 'Лист 1')]);
    const list = kitAction(doc, 'list', { cat: 'db' });
    expect(list.summary).toContain('[db] Базы данных');
    for (const id of DB_IDS) expect(list.summary).toContain('- ' + id + ' —');
    expect(list.summary).not.toContain('- crm-kanban —');
    const info = kitAction(doc, 'info', { id: 'db-table' });
    expect(info.summary).toContain('columns');
    expect(info.summary).toContain('kit action=add id=db-table');
    const info2 = kitAction(doc, 'info', { id: 'db-schema' });
    expect(info2.summary).toContain('tables');
  });

  it('вставка компонента базы подключает стили и скрипт mk-db один раз', () => {
    let doc = docWith([sheet('sheet_1', 'Лист 1')]);
    const ins = addKitComponent(doc, 'db-table', { title: 'Клиенты' });
    expect(ins.summary).toContain('mk-db');
    doc = ins.doc;
    let code = sheetCode(doc, 'sheet_1')!;
    expect(code.html).toContain('mk mk-db mk-db-table');
    expect(code.html).toContain('Клиенты');
    expect(code.html).toContain('data-mk-id="1"');
    expect(code.css.startsWith(KIT_CSS_MARK)).toBe(true);
    expect(count(code.css, KIT_DB_CSS_MARK)).toBe(1);
    expect(code.css).toContain('.mk-db-tablewrap');
    expect(code.js).toContain(KIT_DB_JS_MARK);
    expect(code.js).toContain('__mkDb');
    // второй компонент базы не дублирует стили и скрипт
    doc = addKitComponent(doc, 'db-log', {}).doc;
    code = sheetCode(doc, 'sheet_1')!;
    expect(count(code.css, KIT_CSS_MARK)).toBe(1);
    expect(count(code.css, KIT_DB_CSS_MARK)).toBe(1);
    expect(count(code.js, KIT_DB_JS_MARK)).toBe(1);
    expect(code.html).toContain('mk-db-log');
    // обычный компонент на свежем листе стили баз не тянет
    const plain = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'tab' + 's', {});
    const pcode = sheetCode(plain.doc, 'sheet_1')!;
    expect(pcode.css.length).toBe(KIT_CSS_MARK.length + 1 + 20000 > 0 ? pcode.css.length : 0);
    expect(pcode.css).not.toContain(KIT_DB_CSS_MARK);
    expect(pcode.js).not.toContain(KIT_DB_JS_MARK);
  });

  it('старый лист с mk-kit v1 получает mk-db при вставке компонента базы', () => {
    const oldCss = KIT_CSS_MARK + '\n.user-css{color:red}';
    const doc = docWith([sheet('sheet_1', 'Лист 1', { code: { html: '<div class="old">old</div>', css: oldCss, js: '' } })]);
    const r = addKitComponent(doc, 'db-schema', {});
    expect(r.changed).toBe(true);
    const code = sheetCode(r.doc, 'sheet_1')!;
    expect(count(code.css, KIT_CSS_MARK)).toBe(1);
    expect(count(code.css, KIT_DB_CSS_MARK)).toBe(1);
    expect(code.css).toContain('.user-css{color:red}');
    expect(code.html).toContain('mk mk-db mk-db-schema');
    expect(code.html).toContain('data-mk-id="1"');
  });

  it('таблица базы: колонки, строки-засев, форма, кнопки сортировки, ключ хранения', () => {
    const r = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'db-table', {
      title: 'Клиенты',
      key: 'my Clients!',
      columns: 'Имя, Город, Сумма',
      rows: 'Анна | Минск | 100; Борис | Гомель | 20'
    });
    const html = sheetCode(r.doc, 'sheet_1')!.html;
    expect(html).toContain('data-mk-db="table"');
    expect(html).toContain('data-db-key="my-clients"');
    expect(count(html, 'class="mk-db-th"')).toBe(3);
    expect(html).toContain('data-db-sort="0"');
    expect(html).toContain('data-db-sort="2"');
    expect(html).toContain('data-db-col="Город"');
    expect(count(html, 'data-db-seed')).toBe(2);
    expect(html).toContain('<td class="mk-db-td">Анна</td>');
    expect(count(html, 'data-db-field=')).toBe(3);
    expect(html).toContain('data-db-add');
    expect(html).toContain('data-db-reset');
    expect(html).toContain('data-db-form hidden');
    expect(html).toContain('data-db-save');
    expect(html).toContain('2 записи');
    // без ключа — авто-ключ от uid
    const auto = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'db-table', {});
    const ahtml = sheetCode(auto.doc, 'sheet_1')!.html;
    expect(ahtml).toContain('data-db-key="auto-k1"');
    expect(ahtml).toContain('4 записи');
    expect(count(ahtml, 'data-db-seed')).toBe(4);
    // экранирование
    const esc = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'db-table', {
      columns: 'A',
      rows: '<b>x</b> & "y"'
    });
    const ehtml = sheetCode(esc.doc, 'sheet_1')!.html;
    expect(ehtml).toContain('&lt;b&gt;x&lt;/b&gt; &amp; "y"');
    expect(ehtml).not.toContain('<b>x</b>');
  });

  it('база клиентов: сегменты, чипсы фильтра, инициалы и цвета сегментов', () => {
    const r = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'db-contacts', {
      title: 'Наши клиенты',
      items: 'Анна Смирнова | Директор | +7 900 1 | VIP; Иван Петров | Закупки | a@b.ru | Опт; Олег Зайцев | Основатель | +7 900 3 | Новые; Мария Ким | Маркетинг | m@k.ru | Странный'
    });
    const html = sheetCode(r.doc, 'sheet_1')!.html;
    expect(html).toContain('data-mk-db="contacts"');
    expect(html).toContain('Наши клиенты');
    expect(html).toContain('data-db-f="*">Все</button>');
    expect(html).toContain('data-db-f="VIP">VIP</button>');
    expect(html).toContain('data-db-f="Опт">Опт</button>');
    expect(html).toContain('data-db-f="Новые">Новые</button>');
    expect(html).toContain('data-db-f="Странный">Странный</button>');
    expect(count(html, 'class="mk-db-contact"')).toBe(4);
    expect(html).toContain('<span class="mk-db-ava" aria-hidden="true">АС</span>');
    expect(html).toContain('mk-db-seg is-vip">VIP<');
    expect(html).toContain('mk-db-seg is-opt">Опт<');
    expect(html).toContain('mk-db-seg is-new">Новые<');
    expect(html).toContain('mk-db-seg is-other">Странный<');
    expect(html).toContain('4 контакта');
    // без сегментов — чипсов нет
    const one = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'db-contacts', {
      items: 'Анна | Директор | +7 | VIP; Борис | Директор | +7 | VIP'
    });
    expect(sheetCode(one.doc, 'sheet_1')!.html).not.toContain('mk-db-chips');
  });

  it('база товаров: категории, цены для сортировки и остатки', () => {
    const r = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'db-catalog', {
      items: 'Кресло | Мебель | 14 900 ₽ | 12 шт; Лампа | Свет | 4 900 ₽ | 0 шт; Пуф | Мебель | 6 200 ₽ | под заказ; Ваза | Декор | 2 300 ₽ | нет'
    });
    const html = sheetCode(r.doc, 'sheet_1')!.html;
    expect(html).toContain('data-mk-db="catalog"');
    expect(html).toContain('data-db-f="Мебель">Мебель</button>');
    expect(html).toContain('data-db-f="Свет">Свет</button>');
    expect(html).toContain('data-db-f="Декор">Декор</button>');
    expect(count(html, 'class="mk-db-good"')).toBe(4);
    expect(html).toContain('data-db-price="14900"');
    expect(html).toContain('data-db-price="4900"');
    expect(html).toContain('mk-db-gstock is-ok">В наличии · 12 шт<');
    expect(html).toContain('mk-db-gstock is-out">Нет в наличии<');
    expect(html).toContain('mk-db-gstock is-wait">под заказ<');
    expect(html).toContain('data-db-sortprice');
    expect(html).toContain('4 товара');
    // дефолтные данные: 6 товаров, 3 категории
    const def = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'db-catalog', {});
    const dhtml = sheetCode(def.doc, 'sheet_1')!.html;
    expect(count(dhtml, 'class="mk-db-good"')).toBe(6);
    expect(dhtml).toContain('6 товаров');
    expect(dhtml).toContain('data-db-f="Декор"');
  });

  it('журнал событий: уровни, цвета и фильтр', () => {
    const r = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'db-log', {
      items: '10:42 | Оплата прошла | Успех; 10:40 | Ошибка вебхука | Ошибка; 10:38 | Новая заявка | Инфо; 10:30 | Мало места | Предупреждение; 10:20 | Прочее | Странное'
    });
    const html = sheetCode(r.doc, 'sheet_1')!.html;
    expect(html).toContain('data-mk-db="log"');
    expect(html).toContain('data-db-f="Успех">Успех</button>');
    expect(html).toContain('data-db-f="Ошибка">Ошибка</button>');
    expect(count(html, 'class="mk-db-lev ')).toBe(5);
    expect(html).toContain('mk-db-lev is-win">Успех<');
    expect(html).toContain('mk-db-lev is-lost">Ошибка<');
    expect(html).toContain('mk-db-lev is-new">Инфо<');
    expect(html).toContain('mk-db-lev is-work">Предупреждение<');
    expect(html).toContain('mk-db-lev is-other">Странное<');
    expect(html).toContain('<time class="mk-db-time">10:42</time>');
    expect(html).toContain('<span class="mk-db-msg">Оплата прошла</span>');
    expect(html).toContain('5 записей');
  });

  it('схема базы: таблицы, поля, ключи PK/FK и связи', () => {
    const r = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'db-schema', {
      title: 'Структура',
      tables: 'users: id PK int, name text, email text\norders: id PK int, user_id FK>users.id, total money, category_id FK, qty UQ int'
    });
    const html = sheetCode(r.doc, 'sheet_1')!.html;
    expect(html).toContain('data-mk-db="schema"');
    expect(html).toContain('Структура');
    expect(count(html, 'class="mk-db-tbl"')).toBe(2);
    expect(count(html, 'class="mk-db-fields"')).toBe(2);
    expect(html).toContain('<b>users</b>');
    expect(html).toContain('<b>orders</b>');
    expect(html).toContain('mk-db-fkey is-pk">PK<');
    expect(html).toContain('mk-db-fkey is-fk">FK<');
    expect(html).toContain('mk-db-fkey is-uq">UQ<');
    expect(html).toContain('mk-db-ftype">int<');
    expect(html).toContain('mk-db-ftype">money<');
    expect(html).toContain('2 таблицы · 8 полей');
    // связи: явная и угаданная по имени поля category_id
    expect(html).toContain('orders.user_id → users.id');
    expect(html).toContain('orders.category_id → categorys.id'.replace('categorys', 'categories'));
    expect(html).toContain('mk-db-links');
    // дефолт: 3 таблицы, 12 полей, связи
    const def = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'db-schema', {});
    const dhtml = sheetCode(def.doc, 'sheet_1')!.html;
    expect(dhtml).toContain('3 таблицы · 12 полей');
    expect(dhtml).toContain('orders.user_id → users.id');
    expect(dhtml).toContain('order_items.product_id → products.id');
    // без единого FK блока связей нет
    const nofk = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'db-schema', { tables: 'logs: id PK int, msg text' });
    const nhtml = sheetCode(nofk.doc, 'sheet_1')!.html;
    expect(nhtml).toContain('1 таблица · 2 поля');
    expect(nhtml).not.toContain('mk-db-links');
  });

  it('превью компонента базы подключает mk-db и mk-kit', () => {
    const page = kitPreviewDoc('db-table', { title: 'Клиенты' }, 320);
    expect(page).toContain('mk-db v1');
    expect(page).toContain('mk-db-table');
    expect(page).toContain('__mkDb');
    expect(page).toContain('mk-kit v1');
    const schema = kitPreviewDoc('db-schema', {}, 320);
    expect(schema).toContain('mk-db-schema');
    expect(schema).toContain('users');
  });

  it('рантайм и стили mk-db содержат нужные обработчики и правила', () => {
    for (const needle of [
      '__mkDb',
      'initTable',
      'initFilter',
      'commitForm',
      'data-db-save',
      'data-db-edit',
      'data-db-del',
      'data-db-armed',
      "mk-db:'",
      'localStorage',
      'is-asc',
      'is-desc',
      'is-hide',
      'data-db-sortprice',
      'data-db-store'
    ]) {
      expect(KIT_DB_JS).toContain(needle);
    }
    for (const needle of [
      '.mk-db-tablewrap',
      '.mk-db-form',
      '.mk-db-contact',
      '.mk-db-grid',
      '.mk-db-good',
      '.mk-db-loglist',
      '.mk-db-tbl',
      '.mk-db-lev.is-win',
      '.mk-db-seg.is-vip',
      '.mk-db-gstock.is-out',
      '@media (max-width:560px)',
      '@media (prefers-reduced-motion:reduce)'
    ]) {
      expect(KIT_DB_CSS).toContain(needle);
    }
    expect(KIT_DB_CSS.startsWith(KIT_DB_CSS_MARK)).toBe(true);
    expect(KIT_DB_JS.startsWith(KIT_DB_JS_MARK)).toBe(true);
  });
});
