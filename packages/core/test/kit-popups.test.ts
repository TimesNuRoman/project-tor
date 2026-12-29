import { describe, expect, it } from 'vitest';
import {
  KIT_CATS,
  KIT_COMPONENTS,
  KIT_CSS_MARK,
  KIT_POPUPS_CSS,
  KIT_POPUPS_CSS_MARK,
  KIT_POPUPS_JS,
  KIT_POPUPS_JS_MARK,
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
const POP_IDS = ['pop-over', 'pop-menu', 'pop-tip', 'pop-toast', 'pop-sheet'];

function build(id: string, input: Record<string, string> = {}): string {
  const comp = kitFind(id)!;
  return comp.build(kitResolve(comp, input), { uid: 'k1', html: '' });
}

describe('kit: категория «Попапы и шторки»', () => {
  it('в каталоге есть категория popups и пять компонентов', () => {
    expect(KIT_CATS.some((c) => c.id === 'popups' && c.name === 'Попапы и шторки')).toBe(true);
    expect(KIT_COMPONENTS.filter((c) => c.cat === 'popups').map((c) => c.id)).toEqual(POP_IDS);
    expect(kitFind('поповер')?.id).toBe('pop-over');
    expect(kitFind('popover')?.id).toBe('pop-over');
    expect(kitFind('меню')?.id).toBe('pop-menu');
    expect(kitFind('меню действий')?.id).toBe('pop-menu');
    expect(kitFind('подсказка')?.id).toBe('pop-tip');
    expect(kitFind('тултип')?.id).toBe('pop-tip');
    expect(kitFind('тост')?.id).toBe('pop-toast');
    expect(kitFind('уведомление')?.id).toBe('pop-toast');
    expect(kitFind('шторка')?.id).toBe('pop-sheet');
    expect(kitFind('ботом щитов')?.id).toBe('pop-sheet');
    expect(kitFind('bottom sheet')?.id).toBe('pop-sheet');
    // старые алиасы не перехвачены
    expect(kitFind('попап')?.id).toBe('modal');
    expect(kitFind('окно')?.id).toBe('modal');
  });

  it('list с cat=popups и info рассказывают о попапах', () => {
    const doc = docWith([sheet('sheet_1', 'Лист 1')]);
    const list = kitAction(doc, 'list', { cat: 'popups' });
    expect(list.summary).toContain('[popups] Попапы и шторки');
    for (const id of POP_IDS) expect(list.summary).toContain('- ' + id + ' —');
    expect(list.summary).not.toContain('- in-form —');
    const info = kitAction(doc, 'info', { id: 'pop-menu' });
    expect(info.summary).toContain('items');
    expect(info.summary).toContain('kit action=add id=pop-menu');
    expect(kitAction(doc, 'info', { id: 'pop-over' }).summary).toContain('place');
    expect(kitAction(doc, 'info', { id: 'pop-tip' }).summary).toContain('label');
    expect(kitAction(doc, 'info', { id: 'pop-toast' }).summary).toContain('time');
    expect(kitAction(doc, 'info', { id: 'pop-sheet' }).summary).toContain('done');
  });

  it('вставка pop-over подключает mk-popups один раз', () => {
    let doc = docWith([sheet('sheet_1', 'Лист 1')]);
    const ins = addKitComponent(doc, 'поповер', {});
    expect(ins.summary).toContain('mk-popups');
    doc = ins.doc;
    let code = sheetCode(doc, 'sheet_1')!;
    expect(code.html).toContain('class="mk mk-popups mk-pop" data-mk-pop');
    expect(code.html).toContain('data-mk-pop-btn');
    expect(code.html).toContain('aria-expanded="false"');
    expect(code.html).toContain('aria-controls="k1-pop"');
    expect(code.html).toContain('id="k1-pop"');
    expect(code.html).toContain('mk-pop-panel mk-pop-panel--bottom');
    expect(code.html).toContain('hidden>');
    expect(code.html).toContain('data-mk-id="1"');
    expect(code.css.startsWith(KIT_CSS_MARK)).toBe(true);
    expect(count(code.css, KIT_POPUPS_CSS_MARK)).toBe(1);
    expect(code.css).toContain('.mk-sheet.is-open');
    expect(code.js).toContain(KIT_POPUPS_JS_MARK);
    expect(code.js).toContain('__mkPopups');
    // второй попап не дублирует библиотеку
    doc = addKitComponent(doc, 'шторка', {}).doc;
    code = sheetCode(doc, 'sheet_1')!;
    expect(count(code.css, KIT_CSS_MARK)).toBe(1);
    expect(count(code.css, KIT_POPUPS_CSS_MARK)).toBe(1);
    expect(count(code.js, KIT_POPUPS_JS_MARK)).toBe(1);
    expect(code.html).toContain('data-mk-sheet');
    // обычный компонент библиотеку не тянет
    const plain = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'tabs', {});
    const pcode = sheetCode(plain.doc, 'sheet_1')!;
    expect(pcode.css).not.toContain(KIT_POPUPS_CSS_MARK);
    expect(pcode.js).not.toContain(KIT_POPUPS_JS_MARK);
  });

  it('pop-over: место открытия и экранирование текстов и атрибутов', () => {
    const top = build('pop-over', { place: 'top', title: 'Почему это выгодно', text: 'Без скрытых платежей.' });
    expect(top).toContain('mk-pop-panel--top');
    expect(top).toContain('>Почему это выгодно</h3>');
    expect(top).toContain('>Без скрытых платежей.</p>');
    const bot = build('pop-over', { place: 'что-то' });
    expect(bot).toContain('mk-pop-panel--bottom');
    const esc = build('pop-over', { title: 'A & "B" <i>', text: '<script>x</script>' });
    expect(esc).toContain('A &amp; "B" &lt;i&gt;');
    expect(esc).not.toContain('<script>x</script>');
    expect(esc).toContain('aria-label="A &amp; &quot;B&quot; &lt;i&gt;"');
    const empty = build('pop-over', { title: ' ', text: ' ', button: ' ' });
    expect(empty).toContain('aria-controls="k1-pop">Условия доставки<svg');
    expect(empty).toContain('Привезём в течение двух дней');
  });

  it('pop-menu: опасный пункт, строки статуса и шаблон {item}', () => {
    const html = build('pop-menu', {});
    expect(html).toContain('class="mk mk-popups mk-pop mk-menu" data-mk-pop data-mk-menu');
    expect(html).toContain('data-mk-status-tpl="Выбрано: {item}"');
    expect(html).toContain('role="menu"');
    expect(count(html, 'class="mk-menu-item')).toBe(4);
    expect(count(html, 'is-danger')).toBe(1);
    expect(html).toContain('data-mk-msg="Выбрано: Удалить"');
    expect(html).toContain('>Поделиться</button>');
    expect(html).toContain('data-mk-pop-status');
    const custom = build('pop-menu', { tpl: 'Пункт: {item} — готово', items: 'Сохранить; ! Удалить; Скрыть' });
    expect(custom).toContain('data-mk-status-tpl="Пункт: {item} — готово"');
    expect(custom).toContain('data-mk-msg="Пункт: Сохранить — готово"');
    expect(custom).toContain('data-mk-msg="Пункт: Удалить — готово"');
    expect(count(custom, 'mk-menu-item')).toBe(3);
    expect(count(custom, 'is-danger')).toBe(1);
    const many = build('pop-menu', { items: '1; 2; 3; 4; 5; 6; 7; 8; 9; 10' });
    expect(count(many, 'class="mk-menu-item')).toBe(8);
    const dash = build('pop-menu', { items: '- Удалить' });
    expect(dash).toContain('is-danger');
    expect(dash).not.toContain('>- Удалить<');
  });

  it('pop-tip: связь кнопки и подсказки, положение, экранирование', () => {
    const html = build('pop-tip', {});
    expect(html).toContain('data-mk-tip');
    expect(html).toContain('class="mk-tip-wrap" data-mk-tip');
    expect(html).toContain('aria-describedby="k1-tip"');
    expect(html).toContain('id="k1-tip"');
    expect(html).toContain('class="mk-tip-bubble mk-tip-bubble--bottom"');
    expect(html).toContain('role="tooltip" hidden');
    expect(html).toContain('mk-tip-ico" aria-hidden="true">i</span>Что входит в поддержку');
    expect(html).toContain('>Два часа правок в месяц');
    const top = build('pop-tip', { place: 'top', label: 'Условия', text: 'Только предоплата.' });
    expect(top).toContain('mk-tip-bubble--top');
    expect(top).toContain('>Условия</button>');
    const esc = build('pop-tip', { text: '<b>Жирный</b> "текст"' });
    expect(esc).toContain('&lt;b&gt;Жирный&lt;/b&gt; "текст"');
    expect(esc).not.toContain('<b>Жирный</b>');
  });

  it('pop-toast: вид, место, время и три кнопки', () => {
    const html = build('pop-toast', {});
    expect(html).toContain('data-mk-toast-demo');
    expect(html).toContain('data-mk-toast-pos="br"');
    expect(html).toContain('data-mk-toast-time="4500"');
    expect(count(html, 'data-mk-toast-show')).toBe(3);
    expect(html).toContain('data-mk-kind="ok" data-mk-text="Заявка отправлена — скоро свяжемся"');
    expect(html).toContain('data-mk-kind="err" data-mk-text="Не удалось отправить: проверьте почту"');
    expect(html).toContain('data-mk-kind="info" data-mk-text="Черновик сохранён автоматически"');
    expect(html).toContain('data-mk-toast-box role="status" aria-live="polite" hidden');
    expect(html).toContain('data-mk-toast-x');
    expect(html).toContain('data-mk-toast-text');
    const bc = build('pop-toast', { place: 'bc', time: '1200', ok: 'Готово', err: 'Сбой', info: 'Шум' });
    expect(bc).toContain('data-mk-toast-pos="bc"');
    expect(bc).toContain('data-mk-toast-time="1200"');
    expect(bc).toContain('data-mk-text="Готово"');
    expect(bc).toContain('data-mk-text="Сбой"');
    expect(bc).toContain('data-mk-text="Шум"');
    expect(bc).toContain('mk-toast--bc mk-toast--ok');
    expect(build('pop-toast', { time: '10' })).toContain('data-mk-toast-time="800"');
    expect(build('pop-toast', { time: '999999' })).toContain('data-mk-toast-time="20000"');
    expect(build('pop-toast', { time: 'abc' })).toContain('data-mk-toast-time="4500"');
    expect(build('pop-toast', { text: 'Пояснение' })).toContain('>Пояснение</p>');
  });

  it('pop-sheet: затемнение, шторка, ручка, список и кнопки', () => {
    const html = build('pop-sheet', {});
    expect(html).toContain('data-mk-sheet-demo');
    expect(html).toContain('data-mk-sheet-scrim hidden');
    expect(html).toContain('data-mk-sheet data-mk-sheet-msg="Заявка отправлена — перезвоним в течение 15 минут"');
    expect(html).toContain('role="dialog" aria-modal="true"');
    expect(html).toContain('data-mk-sheet-grab');
    expect(html).toContain('aria-labelledby="k1-sht"');
    expect(html).toContain('id="k1-sht">Заказать звонок</h3>');
    expect(html).toContain('data-mk-sheet-x');
    expect(count(html, '<li>')).toBe(3);
    expect(html).toContain('data-mk-sheet-ok>Отправить заявку</button>');
    expect(html).toContain('data-mk-sheet-open');
    expect(html).toContain('>Открыть шторку</button>');
    expect(html).toContain('data-mk-sheet-status role="status"');
    const custom = build('pop-sheet', {
      title: 'Фильтры',
      sub: 'Выберите параметры',
      text: 'Подберите удобные условия.',
      items: 'Первое; Второе',
      button: 'Показать',
      ok: 'Применить',
      done: 'Готово'
    });
    expect(custom).toContain('>Фильтры</h3>');
    expect(custom).toContain('>Выберите параметры</p>');
    expect(custom).toContain('>Подберите удобные условия.</p>');
    expect(count(custom, '<li>')).toBe(2);
    expect(custom).toContain('data-mk-sheet-ok>Применить</button>');
    expect(custom).toContain('data-mk-sheet-msg="Готово"');
    expect(custom).toContain('>Показать</button>');
    const many = build('pop-sheet', { items: '1;2;3;4;5;6;7;8' });
    expect(count(many, '<li>')).toBe(6);
    const empty = build('pop-sheet', { items: ' ; ', title: ' ' });
    expect(empty).toContain('>Заказать звонок</h3>');
    expect(count(empty, '<li>')).toBe(3);
    const esc = build('pop-sheet', { title: '<b>Т</b>', text: 'A & B', items: '<li>x</li>' });
    expect(esc).toContain('&lt;b&gt;Т&lt;/b&gt;');
    expect(esc).toContain('>A &amp; B</p>');
    expect(esc).toContain('<li>&lt;li&gt;x&lt;/li&gt;</li>');
  });

  it('превью и подсказка агента включают mk-popups', () => {
    const pv = kitPreviewDoc('поповер');
    expect(pv).toContain('/* mk-popups v1 */');
    expect(pv).toContain('__mkPopups');
    expect(pv).toContain('data-mk-pop');
    const pvIn = kitPreviewDoc('in-merge');
    expect(pvIn).toContain('/* mk-inputs v1 */');
    expect(pvIn).toContain('__mkInputs');
    const dg = kitDigest();
    for (const id of POP_IDS) expect(dg).toContain(id + ' (');
    expect(dg).toContain('Попапы и шторки');
    expect(KIT_POPUPS_CSS).toContain('.mk-sheet-scrim');
    expect(KIT_POPUPS_JS).toContain('setPointerCapture');
  });

  it('старый лист с mk-kit v1 получает mk-popups при вставке', () => {
    const oldCss = KIT_CSS_MARK + '\n.user-css{color:red}';
    const doc = docWith([sheet('sheet_1', 'Лист 1', { code: { html: '<div class="old">old</div>', css: oldCss, js: '' } })]);
    const r = addKitComponent(doc, 'тост', {});
    const code = sheetCode(r.doc, 'sheet_1')!;
    expect(count(code.css, KIT_CSS_MARK)).toBe(1);
    expect(count(code.css, KIT_POPUPS_CSS_MARK)).toBe(1);
    expect(code.css).toContain('.user-css{color:red}');
    expect(code.html).toContain('data-mk-toast-demo');
    expect(code.html).toContain('data-mk-id="1"');
  });
});
