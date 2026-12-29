import { describe, expect, it } from 'vitest';
import {
  KIT_CATS,
  KIT_COMPONENTS,
  KIT_CSS_MARK,
  KIT_INPUTS_CSS,
  KIT_INPUTS_CSS_MARK,
  KIT_INPUTS_JS,
  KIT_INPUTS_JS_MARK,
  KIT_POPUPS_CSS_MARK,
  addKitComponent,
  kitAction,
  kitDigest,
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
const IN_IDS = ['in-form', 'in-select', 'in-choice', 'in-stepper', 'in-merge'];

function build(id: string, input: Record<string, string> = {}): string {
  const comp = kitFind(id)!;
  return comp.build(kitResolve(comp, input), { uid: 'k1', html: '' });
}

describe('kit: категория «Поля и ввод»', () => {
  it('в каталоге есть категория inputs и пять компонентов', () => {
    expect(KIT_CATS.some((c) => c.id === 'inputs' && c.name === 'Поля и ввод')).toBe(true);
    expect(KIT_CATS.length).toBe(17);
    expect(KIT_COMPONENTS.length).toBe(79);
    expect(KIT_COMPONENTS.filter((c) => c.cat === 'inputs').map((c) => c.id)).toEqual(IN_IDS);
    expect(kitFind('поля')?.id).toBe('in-form');
    expect(kitFind('поля ввода')?.id).toBe('in-form');
    expect(kitFind('селект')?.id).toBe('in-select');
    expect(kitFind('чекбоксы')?.id).toBe('in-choice');
    expect(kitFind('счётчик')?.id).toBe('in-stepper');
    expect(kitFind('подстановка')?.id).toBe('in-merge');
    expect(kitFind('шаблон')?.id).toBe('in-merge');
    // старая форма остаётся за своим компонентом
    expect(kitFind('форма')?.id).toBe('form');
    expect(kitFind('главный экран')?.id).toBe('media-hero');
    expect(kitFind('шторка')?.id).toBe('pop-sheet');
  });

  it('list с cat=inputs и info рассказывают о полях ввода', () => {
    const doc = docWith([sheet('sheet_1', 'Лист 1')]);
    const list = kitAction(doc, 'list', { cat: 'inputs' });
    expect(list.summary).toContain('[inputs] Поля и ввод');
    for (const id of IN_IDS) expect(list.summary).toContain('- ' + id + ' —');
    expect(list.summary).not.toContain('- pop-over —');
    expect(list.summary).not.toContain('- media-hero —');
    const info = kitAction(doc, 'info', { id: 'in-form' });
    expect(info.summary).toContain('fields');
    expect(info.summary).toContain('kit action=add id=in-form');
    expect(kitAction(doc, 'info', { id: 'in-select' }).summary).toContain('options');
    expect(kitAction(doc, 'info', { id: 'in-choice' }).summary).toContain('kind');
    expect(kitAction(doc, 'info', { id: 'in-stepper' }).summary).toContain('price');
    expect(kitAction(doc, 'info', { id: 'in-merge' }).summary).toContain('tpl');
  });

  it('вставка in-form подключает mk-inputs один раз и собирает поля по умолчанию', () => {
    let doc = docWith([sheet('sheet_1', 'Лист 1')]);
    const ins = addKitComponent(doc, 'поля', { title: 'Оставить заявку' });
    expect(ins.summary).toContain('mk-inputs');
    doc = ins.doc;
    let code = sheetCode(doc, 'sheet_1')!;
    expect(code.html).toContain('class="mk mk-inputs mk-in-form" data-mk-fields');
    expect(code.html).toContain('Оставить заявку');
    expect(code.html).toContain('data-mk-id="1"');
    expect(count(code.html, 'class="mk-in-field')).toBe(5);
    expect(code.html).toContain('data-in-type="email"');
    expect(code.html).toContain('type="email" inputmode="email"');
    expect(code.html).toContain('data-in-mask="+375 (##) ###-##-##"');
    expect(code.html).toContain('type="password" autocomplete="new-password"');
    expect(code.html).toContain('data-in-eye');
    expect(code.html).toContain('mk-in-eye-open');
    expect(code.html).toContain('mk-in-eye-off');
    expect(code.html).toContain('data-in-clear');
    expect(code.html).toContain('<textarea class="mk-in-area"');
    expect(code.html).toContain('data-in-count>0 / 160<');
    expect(code.html).toContain('id="k1-f0"');
    expect(code.html).toContain('id="k1-f4"');
    expect(code.html).toContain('mk-in-field--area');
    expect(code.css.startsWith(KIT_CSS_MARK)).toBe(true);
    expect(count(code.css, KIT_INPUTS_CSS_MARK)).toBe(1);
    expect(code.css).toContain('.mk-in-input');
    expect(code.js).toContain(KIT_INPUTS_JS_MARK);
    expect(code.js).toContain('__mkInputs');
    // второй компонент категории не дублирует библиотеку
    doc = addKitComponent(doc, 'счётчик', {}).doc;
    code = sheetCode(doc, 'sheet_1')!;
    expect(count(code.css, KIT_CSS_MARK)).toBe(1);
    expect(count(code.css, KIT_INPUTS_CSS_MARK)).toBe(1);
    expect(count(code.js, KIT_INPUTS_JS_MARK)).toBe(1);
    expect(code.html).toContain('data-mk-stepper');
    // обычный компонент библиотеку ввода не тянет
    const plain = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'tabs', {});
    const pcode = sheetCode(plain.doc, 'sheet_1')!;
    expect(pcode.css).not.toContain(KIT_INPUTS_CSS_MARK);
    expect(pcode.js).not.toContain(KIT_INPUTS_JS_MARK);
  });

  it('in-form: свои поля, неизвестный тип становится text, пустое — по умолчанию', () => {
    const html = build('in-form', { fields: 'Почта: email; Секрет: password; Номер: tel; Заметка: textarea; Странное: foo' });
    expect(html).toContain('data-in-type="email"');
    expect(html).toContain('data-in-type="password"');
    expect(html).toContain('data-in-type="tel"');
    expect(html).toContain('data-in-type="textarea"');
    expect(html).toContain('data-in-type="text"');
    expect(html).toContain('>Странное</label>');
    expect(count(html, 'class="mk-in-field')).toBe(5);
    expect(count(html, 'data-in-eye')).toBe(1);
    expect(count(html, 'data-in-count')).toBe(1);
    const many = build('in-form', { fields: 'A: text; B: text; C: text; D: text; E: text; F: text; G: text; H: text; I: text; J: text' });
    expect(count(many, 'class="mk-in-field')).toBe(8);
    const dflt = build('in-form', { fields: '   ' });
    expect(count(dflt, 'class="mk-in-field')).toBe(5);
    // текст экранируется
    const esc = build('in-form', { title: '<b>Заявка</b> & "кавычки"', fields: 'Имя <b>: text' });
    expect(esc).toContain('&lt;b&gt;Заявка&lt;/b&gt; &amp; "кавычки"');
    expect(esc).toContain('Имя &lt;b&gt;');
  });

  it('in-select: список, шаблон подстановки и экранирование атрибутов', () => {
    const html = build('in-select', {});
    expect(html).toContain('data-mk-select');
    expect(html).toContain('data-in-tpl="Выбрано: {value} · код {key}"');
    expect(count(html, '<option ')).toBe(4);
    expect(html).toContain('<option value="landing" selected>Лендинг</option>');
    expect(html).toContain('data-in-select');
    expect(html).toContain('data-in-result');
    expect(html).toContain('mk-in-caret');
    const custom = build('in-select', {
      label: 'Вариант',
      options: 'a | Первый; b | Второй и последний',
      tpl: 'Ваш выбор: «{value}» [{key}]'
    });
    expect(count(custom, '<option ')).toBe(2);
    expect(custom).toContain('<option value="a" selected>Первый</option>');
    expect(custom).toContain('<option value="b">Второй и последний</option>');
    expect(custom).toContain('data-in-tpl="Ваш выбор: «{value}» [{key}]"');
    expect(custom).toContain('>Вариант</label>');
    const quoted = build('in-select', { tpl: 'Выбор "{value}"', options: 'x | Пункт "X"' });
    expect(quoted).toContain('data-in-tpl="Выбор &quot;{value}&quot;"');
    expect(quoted).toContain('>Пункт "X"</option>');
    const bare = build('in-select', { options: 'Один; Два' });
    expect(bare).toContain('<option value="1" selected>Один</option>');
    expect(bare).toContain('<option value="2">Два</option>');
    const empty = build('in-select', { options: ' ; ' });
    expect(count(empty, '<option ')).toBe(4);
  });

  it('in-choice: тумблеры, чекбоксы и радио', () => {
    const sw = build('in-choice', {});
    expect(sw).toContain('data-mk-choice');
    expect(sw).toContain('data-in-tpl="Отмечено ({count}): {values}"');
    expect(count(sw, 'mk-in-choice--switch')).toBe(4);
    expect(count(sw, 'type="checkbox"')).toBe(4);
    expect(count(sw, ' checked>')).toBe(2);
    expect(sw).toContain('>Хостинг и домен</span>');
    expect(sw).toContain('>SEO-настройка</span>');
    const chk = build('in-choice', { kind: 'check', items: 'Первый | 0; Второй | 1' });
    expect(chk).not.toContain('mk-in-choice--switch');
    expect(count(chk, 'type="checkbox"')).toBe(2);
    expect(count(chk, ' checked>')).toBe(1);
    expect(chk).toContain('value="v2" checked>');
    const radio = build('in-choice', { kind: 'radio', items: 'Один | 1; Два | 1; Три | 0' });
    expect(count(radio, 'type="radio"')).toBe(3);
    expect(count(radio, 'name="k1-ch"')).toBe(3);
    expect(count(radio, ' checked>')).toBe(1);
    expect(radio).toContain('value="v1" checked>');
    expect(radio).not.toContain('mk-in-choice--switch');
    const radioNone = build('in-choice', { kind: 'радио', items: 'Один | 0; Два | 0' });
    expect(radioNone).toContain('value="v1" checked>');
    expect(count(radioNone, ' checked>')).toBe(1);
    const noFlag = build('in-choice', { items: 'Просто пункт' });
    expect(noFlag).toContain('type="checkbox"');
    expect(count(noFlag, ' checked>')).toBe(1);
  });

  it('in-stepper: атрибуты счёта, границы и шаблон итога', () => {
    const html = build('in-stepper', {});
    expect(html).toContain('data-mk-stepper');
    expect(html).toContain('data-in-price="49"');
    expect(html).toContain('data-in-cur="BYN"');
    expect(html).toContain('data-in-tpl="Итого: {total} {cur} — {qty} шт. по {price} {cur}"');
    expect(html).toContain('data-in-qty value="2" min="1" max="10" step="1"');
    expect(html).toContain('data-in-minus');
    expect(html).toContain('data-in-plus');
    expect(html).toContain('data-in-result');
    expect(html).toContain('id="k1-qty"');
    const custom = build('in-stepper', {
      title: 'Заказ',
      label: 'Наборов',
      price: '12,5',
      cur: 'руб.',
      min: '2',
      max: '6',
      step: '2',
      qty: '99',
      tpl: '{qty} × {price} = {total} {cur}'
    });
    expect(custom).toContain('data-in-price="12.5"');
    expect(custom).toContain('data-in-cur="руб."');
    expect(custom).toContain('value="6" min="2" max="6" step="2"');
    expect(custom).toContain('data-in-tpl="{qty} × {price} = {total} {cur}"');
    const odd = build('in-stepper', { price: '-5', min: '3', max: '1', step: '0', qty: '0', cur: ' ' });
    expect(odd).toContain('data-in-price="0"');
    expect(odd).toContain('data-in-cur="BYN"');
    expect(odd).toContain('min="3" max="4" step="1"');
    expect(odd).toContain('value="3"');
    const nan = build('in-stepper', { min: 'abc', max: 'xyz', step: 'q', qty: 'w', price: 'e' });
    expect(nan).toContain('data-in-price="49"');
    expect(nan).toContain('value="2" min="1" max="10" step="1"');
  });

  it('in-merge: поля → шаблон, ключи очищаются, лимит 8 полей', () => {
    const html = build('in-merge', {});
    expect(html).toContain('data-mk-merge');
    expect(html).toContain('data-in-tpl="Здравствуйте, {name}!');
    expect(count(html, 'data-in-merge=')).toBe(5);
    expect(html).toContain('data-in-merge="name" value="Анна"');
    expect(html).toContain('data-in-merge="phone" value="+375 (29) 123-45-67"');
    expect(html).toContain('data-in-merged');
    expect(html).toContain('data-in-copy');
    expect(html).toContain('data-in-copied');
    expect(html).toContain('>Имя клиента</label>');
    const custom = build('in-merge', {
      tpl: 'Привет, {name}!',
      fields: 'name | Имя | Иван; имя поля | Подпись | В; a | Без значения'
    });
    expect(custom).toContain('data-in-tpl="Привет, {name}!"');
    expect(custom).toContain('data-in-merge="name" value="Иван"');
    expect(custom).toContain('data-in-merge="имя_поля" value="В"');
    expect(custom).toContain('data-in-merge="a" value=""');
    expect(count(custom, 'data-in-merge=')).toBe(3);
    const many = build('in-merge', {
      fields: 'a|A|1; b|B|2; c|C|3; d|D|4; e|E|5; f|F|6; g|G|7; h|H|8; i|I|9; j|J|10'
    });
    expect(count(many, 'data-in-merge=')).toBe(8);
    const truthy = build('in-merge', { fields: 'имя клиента | Имя | Пётр' });
    expect(truthy).toContain('data-in-merge="имя_клиента"');
    expect(truthy).toContain('value="Пётр"');
  });

  it('старый лист с mk-kit v1 получает mk-inputs при вставке и не тянет mk-popups', () => {
    const oldCss = KIT_CSS_MARK + '\n.user-css{color:red}';
    const doc = docWith([sheet('sheet_1', 'Лист 1', { code: { html: '<div class="old">old</div>', css: oldCss, js: '' } })]);
    const r = addKitComponent(doc, 'in-select', {});
    expect(r.changed).toBe(true);
    const code = sheetCode(r.doc, 'sheet_1')!;
    expect(count(code.css, KIT_CSS_MARK)).toBe(1);
    expect(count(code.css, KIT_INPUTS_CSS_MARK)).toBe(1);
    expect(code.css).not.toContain(KIT_POPUPS_CSS_MARK);
    expect(code.css).toContain('.user-css{color:red}');
    expect(code.html).toContain('data-mk-id="1"');
    expect(code.html).toContain('data-mk-select');
  });

  it('превью и подсказка агента включают mk-inputs', () => {
    const pv = kitPreviewDoc('in-form');
    expect(pv).toContain('/* mk-inputs v1 */');
    expect(pv).toContain('__mkInputs');
    expect(pv).toContain('data-mk-fields');
    const pvPop = kitPreviewDoc('pop-sheet');
    expect(pvPop).toContain('/* mk-popups v1 */');
    expect(pvPop).toContain('__mkPopups');
    const dg = kitDigest();
    for (const id of IN_IDS) expect(dg).toContain(id + ' (');
    expect(dg).toContain('mk-inputs');
    expect(dg).toContain('mk-popups');
    expect(dg).toContain('inputs|popups');
    expect(KIT_INPUTS_CSS).toContain('.mk-in-copied');
    expect(KIT_INPUTS_JS).toContain('clipboard');
  });
});
