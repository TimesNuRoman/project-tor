import { describe, expect, it } from 'vitest';
import {
  KIT_CATS,
  KIT_COMPONENTS,
  KIT_CSS_MARK,
  KIT_NAV_CSS_MARK,
  KIT_NAV_JS_MARK,
  KIT_SHEETS_CSS_MARK,
  KIT_SHEETS_JS_MARK,
  KIT_SHADERS_CSS_MARK,
  KIT_SHADERS_JS_MARK,
  KIT_TEXT_CSS_MARK,
  KIT_TEXT_JS_MARK,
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
const NAV_IDS = ['nav-bar', 'sidebar', 'menu-bar', 'menu-context', 'search', 'search-cmd'];
const TEXT_IDS = ['text-block', 'text-cols', 'text-quote', 'text-list', 'text-callout'];
const SHADER_IDS = ['shader-hero', 'shader-card', 'shader-band'];
const SHEET_IDS = ['sheet-call', 'sheet-form', 'sheet-menu', 'sheet-confirm', 'sheet-info', 'sheet-gallery'];

function build(id: string, input: Record<string, string> = {}): string {
  const comp = kitFind(id)!;
  return comp.build(kitResolve(comp, input), { uid: 'k1', html: '' });
}

describe('kit: новые категории — навигация, тексты, шейдеры, боттом-щиты', () => {
  it('в каталоге 13 категорий и 60 компонентов, все новые на месте', () => {
    expect(KIT_CATS.map((c) => c.id)).toEqual(['blocks', 'charts', 'tables', 'interactive', 'crm', 'db', 'media', 'video', 'xr', 'scroll', 'footer', 'inputs', 'popups', 'nav', 'text', 'shaders', 'sheets']);
    expect(KIT_CATS.find((c) => c.id === 'nav')?.name).toBe('Навигация');
    expect(KIT_CATS.find((c) => c.id === 'text')?.name).toBe('Текстовые блоки');
    expect(KIT_CATS.find((c) => c.id === 'shaders')?.name).toBe('Шейдеры');
    expect(KIT_CATS.find((c) => c.id === 'sheets')?.name).toBe('Боттом-щиты');
    expect(KIT_COMPONENTS.length).toBe(79);
    expect(KIT_COMPONENTS.filter((c) => c.cat === 'nav').map((c) => c.id)).toEqual(NAV_IDS);
    expect(KIT_COMPONENTS.filter((c) => c.cat === 'text').map((c) => c.id)).toEqual(TEXT_IDS);
    expect(KIT_COMPONENTS.filter((c) => c.cat === 'shaders').map((c) => c.id)).toEqual(SHADER_IDS);
    expect(KIT_COMPONENTS.filter((c) => c.cat === 'sheets').map((c) => c.id)).toEqual(SHEET_IDS);
    // старые алиасы не перехвачены новыми компонентами
    expect(kitFind('меню')?.id).toBe('pop-menu');
    expect(kitFind('шторка')?.id).toBe('pop-sheet');
    expect(kitFind('ботом щитов')?.id).toBe('pop-sheet');
    // новые алиасы
    expect(kitFind('навбар')?.id).toBe('nav-bar');
    expect(kitFind('sidebar')?.id).toBe('sidebar');
    expect(kitFind('поиск')?.id).toBe('search');
    expect(kitFind('палитра команд')?.id).toBe('search-cmd');
    expect(kitFind('контекстное меню')?.id).toBe('menu-context');
    expect(kitFind('текстовый блок')?.id).toBe('text-block');
    expect(kitFind('цитата')?.id).toBe('text-quote');
    expect(kitFind('чеклист')?.id).toBe('text-list');
    expect(kitFind('шейдер')?.id).toBe('shader-hero');
    expect(kitFind('вызов щита')?.id).toBe('sheet-call');
    expect(kitFind('щит с формой')?.id).toBe('sheet-form');
    expect(kitFind('боттом щит подтверждение')?.id).toBe('sheet-confirm');
  });

  it('list и info рассказывают о новых категориях', () => {
    const doc = docWith([sheet('s1', 'Лист 1')]);
    const nav = kitAction(doc, 'list', { cat: 'nav' });
    expect(nav.summary).toContain('[nav] Навигация');
    for (const id of NAV_IDS) expect(nav.summary).toContain('- ' + id + ' —');
    expect(nav.summary).not.toContain('- text-block —');
    const sheets = kitAction(doc, 'list', { cat: 'sheets' });
    expect(sheets.summary).toContain('[sheets] Боттом-щиты');
    for (const id of SHEET_IDS) expect(sheets.summary).toContain('- ' + id + ' —');
    const info = kitAction(doc, 'info', { id: 'sheet-form' });
    expect(info.summary).toContain('kit action=add id=sheet-form');
    expect(kitAction(doc, 'info', { id: 'shader-hero' }).summary).toContain('colors');
    expect(kitAction(doc, 'info', { id: 'search' }).summary).toContain('hotkey');
    const digest = kitDigest();
    for (const id of [...NAV_IDS, ...TEXT_IDS, ...SHADER_IDS, ...SHEET_IDS]) expect(digest).toContain(id);
    expect(digest).toContain('MKSheets.open');
  });

  it('вставка подключает библиотеки новых категорий один раз и не тянет чужие', () => {
    let doc = docWith([sheet('sheet_1', 'Лист 1')]);
    for (const id of ['nav-bar', 'sidebar', 'search', 'text-block', 'text-quote', 'shader-hero', 'sheet-form', 'sheet-menu']) {
      doc = addKitComponent(doc, id, {}).doc;
    }
    const code = sheetCode(doc, 'sheet_1')!;
    expect(count(code.css, KIT_CSS_MARK)).toBe(1);
    expect(count(code.css, KIT_NAV_CSS_MARK)).toBe(1);
    expect(count(code.css, KIT_TEXT_CSS_MARK)).toBe(1);
    expect(count(code.css, KIT_SHADERS_CSS_MARK)).toBe(1);
    expect(count(code.css, KIT_SHEETS_CSS_MARK)).toBe(1);
    expect(count(code.js, KIT_NAV_JS_MARK)).toBe(1);
    expect(count(code.js, KIT_TEXT_JS_MARK)).toBe(1);
    expect(count(code.js, KIT_SHADERS_JS_MARK)).toBe(1);
    expect(count(code.js, KIT_SHEETS_JS_MARK)).toBe(1);
    expect(code.html).toContain('data-mk-navbar');
    expect(code.html).toContain('data-mk-sidebar');
    expect(code.html).toContain('data-mk-search');
    expect(code.html).toContain('data-mk-quote');
    expect(code.html).toContain('data-mk-shader');
    expect(code.html).toContain('data-mk-sh-sheet');
    // обычный компонент не тянет новые библиотеки
    const plain = addKitComponent(docWith([sheet('sheet_1', 'Лист 1')]), 'tabs', {});
    const pcode = sheetCode(plain.doc, 'sheet_1')!;
    expect(pcode.css).not.toContain(KIT_NAV_CSS_MARK);
    expect(pcode.css).not.toContain(KIT_SHADERS_CSS_MARK);
    expect(pcode.css).not.toContain(KIT_SHEETS_CSS_MARK);
  });

  it('nav-bar: пункты, активный пункт, бургер и экранирование', () => {
    const html = build('nav-bar', { brand: 'Пар & Ко', items: 'Услуги | #u; Кейсы | #k', button: 'Связаться', href: '#c', style: 'dark' });
    expect(html).toContain('class="mk mk-nav mk-navbar mk-navbar--dark is-sticky"');
    expect(html).toContain('data-mk-navbar');
    expect(html).toContain('Пар &amp; Ко');
    expect(html).toContain('mk-navbar-link is-active" href="#u"');
    expect(html).toContain('>Кейсы</a>');
    expect(html).toContain('data-mk-navbar-burger');
    expect(html).toContain('data-mk-navbar-mob hidden');
    expect(html).toContain('aria-controls="k1-navmob"');
    expect(html).toContain('mk-navbar-cta" href="#c">Связаться</a>');
    const plain = build('nav-bar', { sticky: '0', style: 'glass' });
    expect(plain).toContain('mk-navbar--glass');
    expect(plain).not.toContain('is-sticky');
  });

  it('sidebar: иконки, счётчики, сворачивание и тема', () => {
    const html = build('sidebar', { title: 'Кабинет', items: 'Обзор | #o; Заказы | #z | 3', foot: 'Помощь', style: 'dark' });
    expect(html).toContain('mk-sidebar mk-sidebar--dark');
    expect(html).toContain('data-mk-sidebar');
    expect(html).toContain('mk-sidebar-item is-active" href="#o"');
    expect(html).toContain('mk-sidebar-badge">3<');
    expect(html).toContain('data-mk-sidebar-toggle');
    expect(html).toContain('mk-sidebar-foot">Помощь<');
    expect((html.match(/<svg /g) || []).length).toBe(2);
    const noTog = build('sidebar', { toggle: '0' });
    expect(noTog).not.toContain('data-mk-sidebar-toggle');
  });

  it('menu-bar и menu-context: плашка, пункты и опасный пункт', () => {
    const mb = build('menu-bar', { items: 'Главная | #h; Услуги | #u', tpl: 'Открыт: {item}' });
    expect(mb).toContain('data-mk-menubar');
    expect(mb).toContain('mk-menubar-ind');
    expect(mb).toContain('mk-menubar-item is-active" href="#h"');
    expect(mb).toContain('data-mk-menubar-tpl="Открыт: {item}"');
    const ctx = build('menu-context', { title: 'Файл', items: 'Открыть; —; ! Удалить', tpl: 'Пункт: {item}' });
    expect(ctx).toContain('data-mk-ctx');
    expect(ctx).toContain('data-mk-ctx-zone');
    expect(ctx).toContain('mk-ctx-item is-danger" data-mk-ctx-item="Удалить"');
    expect(ctx).toContain('mk-ctx-sep');
    expect(ctx).toContain('data-mk-ctx-menu role="menu"');
    expect(ctx).toContain('hidden>');
  });

  it('search и search-cmd: поля, подсказки и экранирование', () => {
    const s = build('search', { title: 'Поиск <b>', items: 'Сайт | Сделаем сайт | Услуги; Магазин | Корзина | Услуги', placeholder: 'Найти' });
    expect(s).toContain('data-mk-search');
    expect(s).toContain('Поиск &lt;b&gt;');
    expect(s).toContain('data-mk-search-input');
    expect(s).toContain('data-mk-search-sug');
    expect(s).toContain('data-mk-hay="Сайт Сделаем сайт Услуги"');
    expect(s).toContain('mk-search-cat">Услуги<');
    expect(s).toContain('mk-search-empty');
    expect(s).toContain('mk-search-kbd');
    const noHot = build('search', { hotkey: '0' });
    expect(noHot).toContain('data-mk-search-hotkey="0"');
    expect(noHot).not.toContain('mk-search-kbd');
    const c = build('search-cmd', { title: 'Команды', items: 'Экспорт | PNG | export; ! Удалить | Навсегда | del' });
    expect(c).toContain('data-mk-cmd');
    expect(c).toContain('data-mk-cmd-open');
    expect(c).toContain('data-mk-cmd-overlay hidden');
    expect(c).toContain('data-mk-cmd-act="export"');
    expect(c).toContain('data-mk-cmd-act="del"');
    expect(c).toContain('data-mk-cmd-input');
    expect(c).toContain('Ctrl K');
  });

  it('text-block, text-cols, text-quote, text-list, text-callout', () => {
    const tb = build('text-block', { label: 'О нас', title: 'Заголовок', lead: 'Лид', text: 'Абзац один.\n\nАбзац <два>.', list: 'Пункт 1; Пункт 2', button: 'Кнопка', align: 'center' });
    expect(tb).toContain('mk-text mk-text-block mk-text-block--center');
    expect(tb).toContain('mk-text-p">Абзац один.</p>');
    expect(tb).toContain('mk-text-p">Абзац &lt;два&gt;.</p>');
    expect(tb).toContain('mk-text-list');
    expect(tb).toContain('mk-text-btn" href="#contact">Кнопка</a>');
    expect((tb.match(/mk-text-p/g) || []).length).toBe(2);
    const tc = build('text-cols', { title: 'Колонки', items: 'Первая | Текст 1; Вторая | Текст 2', cols: '2' });
    expect(tc).toContain('style="--cols:2"');
    expect(tc).toContain('mk-text-col-n">01<');
    expect(tc).toContain('mk-text-col-t">Вторая<');
    const tq = build('text-quote', { text: 'Отличный сайт', author: 'Анна Ковалёва', role: 'Владелица', style: 'accent' });
    expect(tq).toContain('mk-text-quote mk-text-quote--accent');
    expect(tq).toContain('mk-text-q">Отличный сайт<');
    expect(tq).toContain('mk-text-ava" aria-hidden="true">АК<');
    expect(tq).toContain('data-mk-quote-copy');
    const tl = build('text-list', { title: 'Что входит', items: 'Пункт | подпись; ! Минус', cols: '2' });
    expect(tl).toContain('style="--cols:2"');
    expect(tl).toContain('class="is-no"');
    expect(tl).toContain('mk-text-check-sub">подпись<');
    const ca = build('text-callout', { kind: 'warn', title: 'Важно', text: 'Условие' });
    expect(ca).toContain('mk-text-callout--warn');
    expect(ca).toContain('mk-text-callout-t">Важно<');
  });

  it('шейдеры: пресеты, цвета, скорость, тема и запасной градиент', () => {
    const h = build('shader-hero', { kind: 'waves', colors: '#111111, #222222, #333333', speed: '1,2', grain: '0.2', theme: 'light', align: 'center', height: '520' });
    expect(h).toContain('data-mk-shader');
    expect(h).toContain('data-mk-sh-kind="waves"');
    expect(h).toContain('data-mk-sh-colors="#111111,#222222,#333333"');
    expect(h).toContain('data-mk-sh-speed="1.2"');
    expect(h).toContain('data-mk-sh-grain="0.2"');
    expect(h).toContain('mk-sh-hero mk-sh-hero--light mk-sh-hero--center');
    expect(h).toContain('--sh-h:520px');
    expect(h).toContain('<canvas class="mk-sh-canvas" aria-hidden="true"></canvas>');
    expect(h).toContain('mk-sh-title');
    const bad = build('shader-hero', { kind: 'нетакого', colors: 'javascript:evil; #zzz', interactive: '0' });
    expect(bad).toContain('data-mk-sh-kind="aurora"');
    expect(bad).toContain('data-mk-sh-colors="#ff4d2e,#7c3aed,#0ea5e9"');
    expect(bad).toContain('data-mk-sh-interactive="0"');
    expect(bad).not.toContain('javascript');
    const card = build('shader-card', { kind: 'жидкость', title: 'Кейс', items: '+30% | заявок; 5 дней | срок' });
    expect(card).toContain('mk-sh-card');
    expect(card).toContain('data-mk-sh-kind="liquid"');
    expect(card).toContain('<strong>+30%</strong> заявок');
    const band = build('shader-band', { kind: 'grid', title: 'Призыв' });
    expect(band).toContain('mk-sh-band');
    expect(band).toContain('data-mk-sh-kind="grid"');
    expect(band).toContain('mk-sh-band-t">Призыв<');
  });

  it('sheet-call: кнопка вызова, цель и стиль', () => {
    const c = build('sheet-call', { title: 'Запись', button: 'Открыть', target: '', style: 'ghost' });
    expect(c).toContain('data-mk-sh-call-root');
    expect(c).toContain('class="mk-sh-btn mk-sh-btn--ghost" data-mk-sh-call="*"');
    expect(c).toContain('aria-haspopup="dialog"');
    expect(c).toContain('data-mk-sh-status');
    const t = build('sheet-call', { target: 'k9-sh-form', style: 'dark' });
    expect(t).toContain('data-mk-sh-call="k9-sh-form"');
    expect(t).toContain('mk-sh-btn--dark');
  });

  it('sheet-form: поля, проверка, тема, акцент, размер и положение', () => {
    const f = build('sheet-form', {
      title: 'Заявка',
      fields: 'Имя: text; Почта: email; Телефон: tel; Комментарий: textarea',
      theme: 'dark',
      accent: '#ff4d2e',
      radius: '18',
      size: 'lg',
      place: 'center',
      blur: '1',
      grab: '0'
    });
    expect(f).toContain('data-mk-sh-sheet data-mk-sh-id="k1-sh-form"');
    expect(f).toContain('data-mk-sh-kind="form"');
    expect(f).toContain('data-mk-sh-theme="dark"');
    expect(f).toContain('data-mk-sh-place="center"');
    expect(f).toContain('data-mk-sh-grab="0"');
    expect(f).toContain('--sh-accent:#ff4d2e;--sh-radius:18px;--sh-w:720px;--sh-max:90vh;--sh-blur:6px');
    expect(f).toContain('data-mk-sh-scrim style="--sh-blur:6px" hidden');
    expect(f).toContain('type="email"');
    expect(f).toContain('type="tel"');
    expect(f).toContain('autocomplete="tel"');
    expect(f).toContain('<textarea class="mk-sh-input"');
    expect(f).toContain('data-mk-sh-form novalidate');
    expect(f).toContain('data-mk-sh-form-foot');
    expect(f).toContain('data-mk-sh-done hidden');
    expect(f).toContain('form="k1-sh-form-f"');
    expect(f).toContain('data-mk-sh-call="k1-sh-form"');
    const def = build('sheet-form', { accent: 'red;background:url(x)', radius: '999', size: 'нет', blur: '0' });
    expect(def).toContain('--sh-accent:#2f5fe0;--sh-radius:36px;--sh-w:540px;--sh-max:82vh;--sh-blur:0px');
    expect(def).not.toContain('url(');
    expect(def).toContain('data-mk-sh-theme="light"');
    expect(def).toContain('data-mk-sh-place="bottom"');
  });

  it('sheet-menu, sheet-confirm, sheet-info: пункты, опасный пункт и подтверждение', () => {
    const m = build('sheet-menu', { items: 'Открыть | Перейти; ! Удалить | Навсегда', tpl: 'Нажато: {item}', theme: 'light' });
    expect(m).toContain('data-mk-sh-kind="menu"');
    expect(m).toContain('data-mk-sh-tpl="Нажато: {item}"');
    expect(m).toContain('data-mk-sh-row data-mk-sh-label="Открыть"');
    expect(m).toContain('data-mk-sh-row data-mk-sh-label="Удалить"');
    expect(m).toContain('mk-sh-bot-t">Удалить<span>Навсегда</span>');
    expect(m).toContain('data-mk-sh-close>Отмена</button>');
    const c = build('sheet-confirm', { title: 'Удалить?', ok: 'Да', no: 'Нет', danger: '0', done: 'Удалено' });
    expect(c).toContain('data-mk-sh-kind="confirm"');
    expect(c).toContain('data-mk-sh-done="Удалено"');
    expect(c).not.toContain('mk-sh-conf--danger');
    expect(c).not.toContain('mk-danger');
    expect(c).toContain('data-mk-sh-yes>Да</button>');
    expect(c).toContain('data-mk-sh-no>Нет</button>');
    const cd = build('sheet-confirm', {});
    expect(cd).toContain('mk-sh-conf mk-sh-conf--danger');
    expect(cd).toContain('class="mk-sh-ok mk-sh-danger" data-mk-sh-yes');
    const inf = build('sheet-info', { title: 'Детали', text: 'Текст', items: 'Пункт А; Пункт Б', ok: 'Закрыть' });
    expect(inf).toContain('data-mk-sh-kind="info"');
    expect(inf).toContain('mk-sh-points"><li>Пункт А</li><li>Пункт Б</li>');
    expect(inf).toContain('data-mk-sh-close>Закрыть</button>');
  });

  it('sheet-gallery: фото, подписи и точки', () => {
    const g = build('sheet-gallery', { items: 'coffee | Кофейня; https://example.com/a.jpg | Второе', ok: 'Готово' });
    expect(g).toContain('data-mk-sh-kind="gallery"');
    expect(g).toContain('data-mk-sh-gal');
    expect(g).toContain('src="/photos/coffee.jpg"');
    expect(g).toContain('src="https://example.com/a.jpg"');
    expect(g).toContain('mk-sh-gal-cap">Второе<');
    expect((g.match(/data-mk-sh-dot/g) || []).length).toBe(2);
    expect(g).toContain('mk-sh-dot is-on" data-mk-sh-dot');
    expect(g).toContain('>Готово</button>');
  });

  it('превью подключает нужные библиотеки новой категории', () => {
    const nav = kitPreviewDoc('nav-bar', {}, 320, docWith([sheet('s1', 'Лист')]));
    expect(nav).toContain('mk-navbar');
    expect(nav).toContain('mk-nav v1');
    expect(nav).toContain('__mkNav');
    const sh = kitPreviewDoc('shader-hero', {}, 320, docWith([sheet('s1', 'Лист')]));
    expect(sh).toContain('mk-shaders v1');
    expect(sh).toContain('__mkShaders');
    const st = kitPreviewDoc('sheet-form', {}, 320, docWith([sheet('s1', 'Лист')]));
    expect(st).toContain('mk-sheets v1');
    expect(st).toContain('W.MKSheets');
    const tx = kitPreviewDoc('text-block', {}, 320, docWith([sheet('s1', 'Лист')]));
    expect(tx).toContain('mk-text v1');
  });

  it('CSS и JS библиотек содержат ключевые классы и API', () => {
    const navCss = kitPreviewDoc('nav-bar', {}, 320, docWith([sheet('s1', 'Лист')]));
    expect(navCss).toContain('.mk-navbar.is-stuck');
    expect(navCss).toContain('.mk-sidebar.is-collapsed');
    expect(navCss).toContain('.mk-menubar-ind');
    expect(navCss).toContain('.mk-ctx-menu');
    expect(navCss).toContain('.mk-cmd-overlay');
    const shCss = kitPreviewDoc('shader-hero', {}, 320, docWith([sheet('s1', 'Лист')]));
    expect(shCss).toContain('.mk-shader.is-fallback .mk-sh-canvas');
    expect(shCss).toContain('prefers-reduced-motion');
    const sheetCss = kitPreviewDoc('sheet-form', {}, 320, docWith([sheet('s1', 'Лист')]));
    expect(sheetCss).toContain('.mk-sh-sheet.is-open');
    expect(sheetCss).toContain('[data-mk-sh-theme="dark"]');
    expect(sheetCss).toContain('MKSheets');
    expect(sheetCss).toContain('setPointerCapture');
    expect(sheetCss).toContain('mk-sheet:submit');
  });
});
