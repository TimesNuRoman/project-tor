/**
 * CMS-блоки лендинга: 12 секций. Доска — визуальный макет 1440 px,
 * render — семантический HTML для собранного сайта.
 */
import type { SceneNode } from './types';
import { CMS_PAGES, PAD, type CmsBlockDef, type CmsCtx, type CmsSettings, type CmsV, esc, IMG, R, T, btn, mailHref, ph, socialsHtml, telHref } from './cms-kit';

const NAV: { slot: string; page: 'home'; hash: string }[] = [
  { slot: 'nav1', page: 'home', hash: 'services' },
  { slot: 'nav2', page: 'home', hash: 'cases' },
  { slot: 'nav3', page: 'home', hash: 'pricing' },
  { slot: 'nav4', page: 'home', hash: 'contacts' }
];

/** Обратно раскодирует текст слота: ссылки tel:/mailto: собираются из исходной строки. */
function unesc(s: string): string {
  return String(s ?? '')
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** Шапка сайта: марка, меню по якорям лендинга, кнопка. Общая для всех страниц. */
export function headerHtml(v: CmsV, c: CmsCtx): string {
  // Пункт меню без секции на главной молча опускается.
  const nav = NAV.filter((n) => c.has(n.page, n.hash))
    .map((n) => '<a href="' + c.link(n.page, n.hash) + '">' + v(n.slot) + '</a>')
    .join('');
  const onContacts = c.page === 'contacts' && c.pages.includes('contacts');
  return (
    '<header class="hd"><div class="wrap hd-in">' +
    '<a class="hd-brand" href="' + c.link('home') + '"' + (c.page === 'home' ? ' aria-current="page"' : '') + '>' + v('brand') + '</a>' +
    '<nav class="hd-nav">' + nav + '</nav>' +
    '<a class="btn s" href="' + c.link('contacts') + '"' + (onContacts ? ' aria-current="page"' : '') + '>' + v('cta') + '</a>' +
    '</div></header>'
  );
}

/** Подвал сайта: описание, ссылки на страницы меню, контакты, соцсети, копирайт. */
export function footerHtml(v: CmsV, c: CmsCtx, settings?: CmsSettings): string {
  const s = settings ?? c.settings;
  const links = c.menuPages
    .map((p) => '<li><a href="' + c.link(p) + '"' + (p === c.page ? ' aria-current="page"' : '') + '>' + esc(c.pageTitle(p)) + '</a></li>')
    .join('');
  const tel = telHref(unesc(v('phone')));
  const mail = mailHref(unesc(v('email')));
  const phoneHtml = tel ? '<a href="' + esc(tel) + '">' + v('phone') + '</a>' : v('phone');
  const emailHtml = mail ? '<a href="' + esc(mail) + '">' + v('email') + '</a>' : v('email');
  return (
    '<footer class="ft"><div class="wrap">' +
    '<div class="ft-grid">' +
    '<div><div class="ft-brand">' + v('brand') + '</div><p class="ft-desc">' + v('desc') + '</p>' + socialsHtml(s) + '</div>' +
    '<div><h4>Страницы</h4><ul>' + links + '</ul></div>' +
    '<div><h4>Контакты</h4><ul>' +
    '<li>' + phoneHtml + '</li>' +
    '<li>' + emailHtml + '</li>' +
    '<li>' + v('addr') + '</li></ul></div>' +
    '</div>' +
    '<div class="ft-bot"><span>' + v('copy') + '</span></div>' +
    '</div></footer>'
  );
}

function heading(eb: [string, string], t: [string, string], lead?: [string, string], y = 72): SceneNode[] {
  const out: SceneNode[] = [
    T(eb[0], eb[1], PAD, y, 700, 13, { weight: 700, color: '#EDE82B', uppercase: true }),
    T(t[0], t[1], PAD, y + 38, 1000, 44, { weight: 700 })
  ];
  if (lead) out.push(T(lead[0], lead[1], PAD, y + 140, 700, 19, { family: 'body', color: '#A5A5AC' }));
  return out;
}

function headHtml(v: CmsV, eb: string, t: string, lead?: string): string {
  return (
    '<div class="head"><p class="eyebrow">' + v(eb) + '</p><h2 class="h2">' + v(t) + '</h2>' +
    (lead ? '<p class="lead">' + v(lead) + '</p>' : '') + '</div>'
  );
}

function cardRect(x: number, y: number, w: number, h: number, hot = false): SceneNode {
  return R(x, y, w, h, hot ? '#EDE82B' : '#15151A', { radius: 22, stroke: hot ? '#EDE82B' : '#23232B', name: 'Карточка' });
}

// ---------- 1. Первый экран ----------
const hero: CmsBlockDef = {
  id: 'hero',
  pages: ['home'],
  anchor: 'hero',
  required: ["title","sub"],
  name: 'Первый экран',
  hint: 'Шапка, заголовок, кнопки, цифры',
  h: 900,
  texts: {
    brand: 'Студия',
    nav1: 'Услуги',
    nav2: 'Кейсы',
    nav3: 'Тарифы',
    nav4: 'Контакты',
    cta: 'Обсудить проект',
    kicker: 'Сайты под ключ',
    title: 'Сайт, который\nприводит клиентов',
    sub: 'Проектируем, собираем и запускаем сайты для малого бизнеса. Без конструкторов и лишних подписок.',
    b1: 'Оставить заявку',
    b2: 'Смотреть работы',
    stat1: '120+',
    lab1: 'проектов сдано',
    stat2: '8 лет',
    lab2: 'на рынке',
    stat3: '4.9',
    lab3: 'средняя оценка'
  },
  nodes: () => {
    const tx = hero.texts;
    const n: SceneNode[] = [];
    n.push(T('brand', tx.brand, PAD, 28, 280, 20, { weight: 800 }));
    [660, 790, 915, 1040].forEach((x, i) => n.push(T('nav' + (i + 1), tx['nav' + (i + 1)], x, 34, 130, 15, { family: 'body', color: '#A5A5AC' })));
    n.push(R(1146, 22, 204, 46, '#EDE82B', { radius: 23, name: 'Кнопка' }));
    n.push(T('cta', tx.cta, 1160, 37, 176, 13, { family: 'body', weight: 700, color: '#0B0B0B', align: 'center' }));
    n.push(R(PAD, 88, 1248, 1, '#23232B', { name: 'Линия' }));
    n.push(T('kicker', tx.kicker, PAD, 176, 600, 13, { weight: 700, color: '#EDE82B', uppercase: true }));
    n.push(T('title', tx.title, PAD, 212, 1040, 78, { weight: 800 }));
    n.push(T('sub', tx.sub, PAD, 500, 620, 21, { family: 'body', color: '#A5A5AC' }));
    n.push(...btn('b1', tx.b1, PAD, 606, 250, { hot: true }));
    n.push(...btn('b2', tx.b2, PAD + 270, 606, 260, { ghost: true }));
    [0, 1, 2].forEach((i) => {
      const x = PAD + i * 250;
      n.push(T('stat' + (i + 1), tx['stat' + (i + 1)], x, 742, 220, 44, { weight: 700 }));
      n.push(T('lab' + (i + 1), tx['lab' + (i + 1)], x, 800, 220, 15, { family: 'body', color: '#A5A5AC' }));
    });
    return n;
  },
  render: (v, _img, c) => {
    const st = [1, 2, 3]
      .map((i) => '<div><div class="hs-n">' + v('stat' + i) + '</div><div class="hs-l">' + v('lab' + i) + '</div></div>')
      .join('');
    return (
      headerHtml(v, c) +
      '<section class="hero" id="' + c.id('hero') + '"><div class="wrap">' +
      '<p class="eyebrow">' + v('kicker') + '</p>' +
      '<h1 class="hero-h">' + v('title') + '</h1>' +
      '<p class="hero-sub">' + v('sub') + '</p>' +
      '<div class="row"><a class="btn" href="' + c.link('contacts') + '">' + v('b1') + '</a>' +
      '<a class="btn ghost" href="' + c.link('home', 'cases') + '">' + v('b2') + '</a></div>' +
      '<div class="hero-stats">' + st + '</div>' +
      '</div></section>'
    );
  }
};

// ---------- 2. Цифры ----------
const stats: CmsBlockDef = {
  id: 'stats',
  pages: ['home'],
  anchor: 'stats',
  name: 'Цифры',
  hint: 'Четыре показателя в ряд',
  h: 200,
  texts: {
    stat1: '120+', lab1: 'проектов сдано',
    stat2: '8 лет', lab2: 'на рынке',
    stat3: '24/7', lab3: 'поддержка клиентов',
    stat4: '98%', lab4: 'довольных клиентов'
  },
  nodes: () => {
    const tx = stats.texts;
    const n: SceneNode[] = [];
    for (let i = 0; i < 4; i++) {
      const x = PAD + i * 318;
      n.push(T('stat' + (i + 1), tx['stat' + (i + 1)], x, 62, 280, 44, { weight: 700, color: '#EDE82B' }));
      n.push(T('lab' + (i + 1), tx['lab' + (i + 1)], x, 122, 280, 15, { family: 'body', color: '#A5A5AC' }));
    }
    return n;
  },
  render: (v, _img, c) => {
    const cells = [1, 2, 3, 4]
      .map((i) => '<div><div class="st-n">' + v('stat' + i) + '</div><div class="st-l">' + v('lab' + i) + '</div></div>')
      .join('');
    return '<section class="sec" id="' + c.id('stats') + '" style="padding:64px 0"><div class="wrap stats-grid">' + cells + '</div></section>';
  }
};

// ---------- 3. Преимущества ----------
const features: CmsBlockDef = {
  id: 'features',
  pages: ['home'],
  anchor: 'features',
  required: ["title"],
  name: 'Преимущества',
  hint: 'Четыре карточки с номерами',
  h: 700,
  texts: {
    eyebrow: 'Почему мы', title: 'Что вы получаете', lead: 'Коротко о том, чем отличаемся от конструкторов и студий.',
    c1t: 'Быстро', c1x: 'Лендинг за 7 дней: структура, дизайн, вёрстка и запуск на хостинге.',
    c2t: 'Чистый код', c2x: 'Быстрая загрузка, адаптив под телефон и планшет, базовое SEO в комплекте.',
    c3t: 'Без подписок', c3x: 'Платите за работу один раз. Сайт остаётся вашим, хостинг оформляете на себя.',
    c4t: 'Поддержка', c4x: 'После запуска остаёмся на связи: правки, консультации, развитие сайта.'
  },
  nodes: () => {
    const tx = features.texts;
    const n: SceneNode[] = heading(['eyebrow', tx.eyebrow], ['title', tx.title], ['lead', tx.lead]);
    for (let i = 0; i < 4; i++) {
      const x = PAD + i * 318; const y = 276;
      n.push(cardRect(x, y, 294, 330));
      n.push(T('c' + (i + 1) + 't', tx['c' + (i + 1) + 't'], x + 28, y + 30, 240, 21, { weight: 700 }));
      n.push(T('c' + (i + 1) + 'x', tx['c' + (i + 1) + 'x'], x + 28, y + 86, 240, 15, { family: 'body', color: '#A5A5AC' }));
    }
    return n;
  },
  render: (v, _img, c) => {
    const cards = [1, 2, 3, 4]
      .map((i) => '<div class="card"><div class="num">0' + i + '</div><h3>' + v('c' + i + 't') + '</h3><p>' + v('c' + i + 'x') + '</p></div>')
      .join('');
    return '<section class="sec" id="' + c.id('features') + '"><div class="wrap">' + headHtml(v, 'eyebrow', 'title', 'lead') + '<div class="grid4">' + cards + '</div></div></section>';
  }
};

// ---------- 4. Услуги ----------
const services: CmsBlockDef = {
  id: 'services',
  pages: ['home'],
  anchor: 'services',
  required: ["title"],
  name: 'Услуги',
  hint: 'Четыре услуги с ценой',
  h: 700,
  texts: {
    eyebrow: 'Услуги', title: 'Что делаем', lead: 'От одностраничника до магазина — берём задачу целиком.',
    s1n: 'Лендинг', s1p: 'от 450 BYN', s1x: 'Одностраничный сайт: прототип, дизайн под ваш бизнес, вёрстка и запуск.',
    s2n: 'Сайт-визитка', s2p: 'от 650 BYN', s2x: 'Несколько страниц: услуги, портфолио, о компании, контакты. Ручной дизайн.',
    s3n: 'Интернет-магазин', s3p: 'от 1500 BYN', s3x: 'Каталог, корзина, приём оплат и заказов, обучение по управлению.',
    s4n: 'Поддержка', s4p: 'от 150 BYN/мес', s4x: 'Правки контента, обновления, резервные копии и доработки после запуска.'
  },
  nodes: () => {
    const tx = services.texts;
    const n: SceneNode[] = heading(['eyebrow', tx.eyebrow], ['title', tx.title], ['lead', tx.lead]);
    for (let i = 0; i < 4; i++) {
      const x = PAD + (i % 2) * 640; const y = 280 + Math.floor(i / 2) * 176;
      n.push(cardRect(x, y, 628, 158));
      n.push(T('s' + (i + 1) + 'n', tx['s' + (i + 1) + 'n'], x + 28, y + 26, 360, 24, { weight: 700 }));
      n.push(T('s' + (i + 1) + 'p', tx['s' + (i + 1) + 'p'], x + 420, y + 32, 180, 17, { weight: 700, color: '#EDE82B', align: 'right' }));
      n.push(T('s' + (i + 1) + 'x', tx['s' + (i + 1) + 'x'], x + 28, y + 78, 560, 15, { family: 'body', color: '#A5A5AC' }));
    }
    return n;
  },
  render: (v, _img, c) => {
    const cards = [1, 2, 3, 4]
      .map((i) => '<div class="srv"><div class="srv-top"><h3>' + v('s' + i + 'n') + '</h3><span class="price">' + v('s' + i + 'p') + '</span></div><p>' + v('s' + i + 'x') + '</p></div>')
      .join('');
    return '<section class="sec" id="' + c.id('services') + '"><div class="wrap">' + headHtml(v, 'eyebrow', 'title', 'lead') + '<div class="grid2">' + cards + '</div></div></section>';
  }
};

// ---------- 5. Как работаем ----------
const process: CmsBlockDef = {
  id: 'process',
  pages: ['home'],
  anchor: 'process',
  required: ["title"],
  name: 'Как работаем',
  hint: 'Четыре шага с номерами',
  h: 480,
  texts: {
    eyebrow: 'Процесс', title: 'Как проходит работа',
    p1t: 'Бриф', p1x: 'Обсуждаем задачу, аудиторию и примеры, которые нравятся.',
    p2t: 'Прототип', p2x: 'Собираем структуру и содержание страниц, показываем схему.',
    p3t: 'Дизайн и код', p3x: 'Отрисовываем макет, верстаем адаптивно и подключаем домен.',
    p4t: 'Запуск', p4x: 'Проверяем на устройствах, передаём доступы и короткую инструкцию.'
  },
  nodes: () => {
    const tx = process.texts;
    const n: SceneNode[] = heading(['eyebrow', tx.eyebrow], ['title', tx.title]);
    for (let i = 0; i < 4; i++) {
      const x = PAD + i * 318;
      n.push(R(x, 262, 294, 1, '#23232B', { name: 'Линия' }));
      n.push(T('p' + (i + 1) + 't', tx['p' + (i + 1) + 't'], x, 288, 270, 21, { weight: 700 }));
      n.push(T('p' + (i + 1) + 'x', tx['p' + (i + 1) + 'x'], x, 336, 270, 15, { family: 'body', color: '#A5A5AC' }));
    }
    return n;
  },
  render: (v, _img, c) => {
    const steps = [1, 2, 3, 4]
      .map((i) => '<div class="step"><b>0' + i + '</b><h3>' + v('p' + i + 't') + '</h3><p>' + v('p' + i + 'x') + '</p></div>')
      .join('');
    return '<section class="sec" id="' + c.id('process') + '"><div class="wrap"><div class="head"><p class="eyebrow">' + v('eyebrow') + '</p><h2 class="h2">' + v('title') + '</h2></div><div class="grid4">' + steps + '</div></div></section>';
  }
};

// ---------- 6. Кейсы ----------
const cases: CmsBlockDef = {
  id: 'cases',
  pages: ['home'],
  anchor: 'cases',
  required: ["title"],
  name: 'Кейсы',
  hint: 'Три работы с фото',
  h: 780,
  texts: {
    eyebrow: 'Кейсы', title: 'Последние работы', lead: 'Несколько проектов, которые недавно запустили.',
    k1g: 'Кафе', k1t: 'Сайт кофейни «Тёплый хлеб»',
    k2g: 'Услуги', k2t: 'Лендинг для клининга',
    k3g: 'Магазин', k3t: 'Витрина мебельной мастерской'
  },
  images: { k1: ph('Кейс 1', 800, 600, 0), k2: ph('Кейс 2', 800, 600, 1), k3: ph('Кейс 3', 800, 600, 2) },
  nodes: () => {
    const tx = cases.texts; const im = cases.images || {};
    const n: SceneNode[] = heading(['eyebrow', tx.eyebrow], ['title', tx.title], ['lead', tx.lead]);
    for (let i = 0; i < 3; i++) {
      const x = PAD + i * 424; const s = 'k' + (i + 1);
      n.push(IMG(s, im[s], x, 280, 400, 300, 22));
      n.push(T(s + 'g', tx[s + 'g'], x, 600, 400, 12, { weight: 700, color: '#EDE82B', uppercase: true }));
      n.push(T(s + 't', tx[s + 't'], x, 626, 400, 21, { weight: 700 }));
    }
    return n;
  },
  render: (v, img, c) => {
    const cards = [1, 2, 3]
      .map((i) => '<article class="case"><div class="ph"><img src="' + esc(img('k' + i)) + '" alt="" /></div><div class="tag">' + v('k' + i + 'g') + '</div><h3>' + v('k' + i + 't') + '</h3></article>')
      .join('');
    return '<section class="sec" id="' + c.id('cases') + '"><div class="wrap">' + headHtml(v, 'eyebrow', 'title', 'lead') + '<div class="grid3">' + cards + '</div></div></section>';
  }
};

// ---------- 7. Тарифы ----------
const PRICES: { slug: string; name: string; price: string; note: string; f: [string, string, string]; b: string }[] = [
  { slug: 'p1', name: 'Лендинг', price: 'от 450 BYN', note: 'Срок 7 дней', f: ['Одностраничный сайт', 'Адаптив под телефон', 'Базовое SEO'], b: 'Выбрать' },
  { slug: 'p2', name: 'Сайт-визитка', price: 'от 650 BYN', note: 'Срок 10 дней', f: ['До 5 страниц', 'Ручной дизайн', 'Настройка форм'], b: 'Выбрать' },
  { slug: 'p3', name: 'Магазин', price: 'от 1500 BYN', note: 'Срок 20 дней', f: ['Каталог и корзина', 'Онлайн-оплата', 'Обучение по управлению'], b: 'Заказать' }
];

const pricing: CmsBlockDef = {
  id: 'pricing',
  pages: ['home'],
  anchor: 'pricing',
  required: ["title"],
  name: 'Тарифы',
  hint: 'Три плана, средний выделен',
  h: 780,
  texts: (() => {
    const t: Record<string, string> = { eyebrow: 'Тарифы', title: 'Стоимость', lead: 'Цены за работу. Домен и хостинг оплачиваете напрямую и оформляете на себя.' };
    PRICES.forEach((p) => {
      t[p.slug + 'n'] = p.name; t[p.slug + 'p'] = p.price; t[p.slug + 'd'] = p.note; t[p.slug + 'b'] = p.b;
      p.f.forEach((f, i) => (t[p.slug + 'f' + (i + 1)] = f));
    });
    return t;
  })(),
  nodes: () => {
    const tx = pricing.texts;
    const n: SceneNode[] = heading(['eyebrow', tx.eyebrow], ['title', tx.title], ['lead', tx.lead]);
    PRICES.forEach((p, i) => {
      const hot = i === 1;
      const x = PAD + i * 424; const y = 290; const w = 400;
      n.push(cardRect(x, y, w, 440, hot));
      const cMain = hot ? '#0B0B0B' : '#FFFFFF';
      const cSub = hot ? '#3A3A2A' : '#A5A5AC';
      n.push(T(p.slug + 'n', tx[p.slug + 'n'], x + 30, y + 32, 340, 16, { family: 'body', weight: 700, color: cMain }));
      n.push(T(p.slug + 'p', tx[p.slug + 'p'], x + 30, y + 70, 340, 36, { weight: 700, color: cMain }));
      n.push(T(p.slug + 'd', tx[p.slug + 'd'], x + 30, y + 124, 340, 14, { family: 'body', color: cSub }));
      [1, 2, 3].forEach((k) => n.push(T(p.slug + 'f' + k, tx[p.slug + 'f' + k], x + 30, y + 172 + (k - 1) * 34, 340, 15, { family: 'body', color: cMain })));
      n.push(R(x + 30, y + 358, w - 60, 52, hot ? '#0B0B0B' : null, { radius: 26, stroke: hot ? undefined : '#3A3A44', sw: 1.5, name: 'Кнопка' }));
      n.push(T(p.slug + 'b', tx[p.slug + 'b'], x + 30, y + 375, w - 60, 15, { family: 'body', weight: 700, color: hot ? '#FFFFFF' : '#FFFFFF', align: 'center' }));
    });
    return n;
  },
  render: (v, _img, c) => {
    const plans = PRICES.map((p, i) => {
      const hot = i === 1;
      const li = [1, 2, 3].map((k) => '<li>' + v(p.slug + 'f' + k) + '</li>').join('');
      return (
        '<div class="plan' + (hot ? ' is-hot' : '') + '">' +
        '<div class="pn">' + v(p.slug + 'n') + '</div>' +
        '<div class="pp">' + v(p.slug + 'p') + '</div>' +
        '<div class="pnote">' + v(p.slug + 'd') + '</div>' +
        '<ul>' + li + '</ul>' +
        '<a class="btn" href="' + c.link('contacts') + '">' + v(p.slug + 'b') + '</a>' +
        '</div>'
      );
    }).join('');
    return '<section class="sec" id="' + c.id('pricing') + '"><div class="wrap">' + headHtml(v, 'eyebrow', 'title', 'lead') + '<div class="grid3">' + plans + '</div></div></section>';
  }
};

// ---------- 8. Отзывы ----------
const reviews: CmsBlockDef = {
  id: 'reviews',
  pages: ['home'],
  anchor: 'reviews',
  required: ["title"],
  name: 'Отзывы',
  hint: 'Три цитаты клиентов',
  h: 600,
  texts: {
    eyebrow: 'Отзывы', title: 'Что говорят клиенты',
    r1q: '«Сайт сделали за неделю, заявки пошли в первый же день. Всё чётко и без лишних слов.»',
    r1n: 'Анна К.', r1r: 'Кофейня «Тёплый хлеб»',
    r2q: '«Понравилось, что сначала показали структуру, а потом уже дизайн. Получилось ровно то, что нужно.»',
    r2n: 'Сергей П.', r2r: 'Клининговая компания',
    r3q: '«Помогли перенести старый сайт и настроить формы. Отвечают быстро даже после запуска.»',
    r3n: 'Мария Л.', r3r: 'Мебельная мастерская'
  },
  nodes: () => {
    const tx = reviews.texts;
    const n: SceneNode[] = heading(['eyebrow', tx.eyebrow], ['title', tx.title]);
    for (let i = 0; i < 3; i++) {
      const x = PAD + i * 424; const y = 250; const s = 'r' + (i + 1);
      n.push(cardRect(x, y, 400, 286));
      n.push(T(s + 'q', tx[s + 'q'], x + 28, y + 28, 344, 17, { family: 'body', weight: 500, lh: 1.45 }));
      n.push(T(s + 'n', tx[s + 'n'], x + 28, y + 200, 344, 15, { family: 'body', weight: 700 }));
      n.push(T(s + 'r', tx[s + 'r'], x + 28, y + 228, 344, 14, { family: 'body', color: '#A5A5AC' }));
    }
    return n;
  },
  render: (v, _img, c) => {
    const cards = [1, 2, 3]
      .map((i) => '<div class="quote"><p>' + v('r' + i + 'q') + '</p><div class="who"><b>' + v('r' + i + 'n') + '</b><span>' + v('r' + i + 'r') + '</span></div></div>')
      .join('');
    return '<section class="sec" id="' + c.id('reviews') + '"><div class="wrap"><div class="head"><p class="eyebrow">' + v('eyebrow') + '</p><h2 class="h2">' + v('title') + '</h2></div><div class="grid3">' + cards + '</div></div></section>';
  }
};

// ---------- 9. FAQ ----------
const faq: CmsBlockDef = {
  id: 'faq',
  pages: ['home'],
  anchor: 'faq',
  required: ["title"],
  name: 'Частые вопросы',
  hint: 'Четыре вопроса с ответами',
  h: 650,
  texts: {
    eyebrow: 'FAQ', title: 'Частые вопросы',
    q1: 'Сколько стоит сайт?', a1: 'Лендинг — от 450 BYN, сайт-визитка — от 650 BYN. Точная смета зависит от объёма страниц и дизайна.',
    q2: 'Сколько занимает работа?', a2: 'Лендинг обычно 7–10 дней, визитка — до двух недель. Сроки фиксируем до старта.',
    q3: 'Что нужно от меня?', a3: 'Текст, фото, отзывы и примеры сайтов, которые нравятся. Если чего-то нет — поможем собрать.',
    q4: 'Домен и хостинг входят в цену?', a4: 'Нет, вы оплачиваете их напрямую и оформляете на себя. Поможем выбрать и настроить.'
  },
  nodes: () => {
    const tx = faq.texts;
    const n: SceneNode[] = heading(['eyebrow', tx.eyebrow], ['title', tx.title]);
    for (let i = 0; i < 4; i++) {
      const y = 236 + i * 100;
      n.push(R(PAD, y, 1248, 1, '#23232B', { name: 'Линия' }));
      n.push(T('q' + (i + 1), tx['q' + (i + 1)], PAD, y + 20, 1100, 21, { weight: 600 }));
      n.push(T('a' + (i + 1), tx['a' + (i + 1)], PAD, y + 54, 1100, 14, { family: 'body', color: '#A5A5AC' }));
    }
    return n;
  },
  render: (v, _img, c) => {
    const rows = [1, 2, 3, 4]
      .map((i) => '<details class="faq"' + (i === 1 ? ' open' : '') + '><summary>' + v('q' + i) + '</summary><p>' + v('a' + i) + '</p></details>')
      .join('');
    return '<section class="sec" id="' + c.id('faq') + '"><div class="wrap"><div class="head"><p class="eyebrow">' + v('eyebrow') + '</p><h2 class="h2">' + v('title') + '</h2></div>' + rows + '</div></section>';
  }
};

// ---------- 10. Призыв к действию ----------
const cta: CmsBlockDef = {
  id: 'cta',
  pages: ['home'],
  anchor: 'cta',
  required: ["title","btn"],
  name: 'Призыв к действию',
  hint: 'Жёлтая плашка с кнопкой',
  h: 380,
  texts: {
    title: 'Готовы обсудить проект?',
    sub: 'Расскажите о задаче — пришлём план работ и смету в течение дня.',
    btn: 'Получить смету'
  },
  nodes: () => {
    const tx = cta.texts;
    const n: SceneNode[] = [];
    n.push(R(PAD, 70, 1248, 240, '#EDE82B', { radius: 32, name: 'Плашка' }));
    n.push(T('title', tx.title, PAD + 56, 108, 680, 40, { weight: 700, color: '#0B0B0B' }));
    n.push(T('sub', tx.sub, PAD + 56, 186, 600, 17, { family: 'body', color: '#0B0B0B' }));
    n.push(R(PAD + 1248 - 326, 164, 270, 58, '#0B0B0B', { radius: 29, name: 'Кнопка' }));
    n.push(T('btn', tx.btn, PAD + 1248 - 326, 183, 270, 16, { family: 'body', weight: 700, color: '#FFFFFF', align: 'center' }));
    return n;
  },
  render: (v, _img, c) => (
    '<section class="sec" id="' + c.id('cta') + '"><div class="wrap"><div class="cta-box"><div><h2>' + v('title') + '</h2><p>' + v('sub') + '</p></div>' +
    '<a class="btn dark" href="' + c.link('contacts') + '">' + v('btn') + '</a></div></div></section>'
  )
};

// ---------- 11. Контакты ----------
const contacts: CmsBlockDef = {
  id: 'contacts',
  pages: ['home', 'contacts'],
  anchor: 'contacts',
  required: ["phone","email"],
  name: 'Контакты и форма',
  hint: 'Телефон, почта, адрес и форма заявки',
  h: 660,
  texts: {
    eyebrow: 'Контакты', title: 'Связаться с нами', lead: 'Отвечаем в течение рабочего дня.',
    phone: '+375 (29) 000-00-00', email: 'hello@example.by', addr: 'Минск, ул. Примерная, 1', hours: 'Пн–Пт, 10:00–19:00',
    fl1: 'Как вас зовут', fl2: 'Телефон или почта', fl3: 'Задача или вопрос', fb: 'Отправить'
  },
  nodes: () => {
    const tx = contacts.texts;
    const n: SceneNode[] = heading(['eyebrow', tx.eyebrow], ['title', tx.title], ['lead', tx.lead]);
    ['phone', 'email', 'addr', 'hours'].forEach((s, i) => {
      n.push(T(s, tx[s], PAD, 340 + i * 72, 560, 19, { family: 'body', weight: 600 }));
    });
    n.push(R(740, 300, 604, 310, '#15151A', { radius: 24, stroke: '#23232B', name: 'Форма' }));
    n.push(R(764, 324, 272, 46, '#0E0E12', { radius: 14, stroke: '#23232B', name: 'Поле' }));
    n.push(T('fl1', tx.fl1, 780, 338, 240, 14, { family: 'body', color: '#A5A5AC', lh: 1.2 }));
    n.push(R(1052, 324, 272, 46, '#0E0E12', { radius: 14, stroke: '#23232B', name: 'Поле' }));
    n.push(T('fl2', tx.fl2, 1068, 338, 240, 14, { family: 'body', color: '#A5A5AC', lh: 1.2 }));
    n.push(R(764, 382, 560, 92, '#0E0E12', { radius: 14, stroke: '#23232B', name: 'Поле' }));
    n.push(T('fl3', tx.fl3, 780, 398, 520, 14, { family: 'body', color: '#A5A5AC', lh: 1.2 }));
    n.push(...btn('fb', tx.fb, 764, 486, 560, { hot: true }));
    return n;
  },
  render: (v, _img, c) => {
    const tel = telHref(unesc(v('phone')));
    const mail = mailHref(unesc(v('email')));
    const phoneHtml = tel ? '<a href="' + esc(tel) + '">' + v('phone') + '</a>' : '<b>' + v('phone') + '</b>';
    const emailHtml = mail ? '<a href="' + esc(mail) + '">' + v('email') + '</a>' : '<b>' + v('email') + '</b>';
    return (
      '<section class="sec" id="' + c.id('contacts') + '"><div class="wrap">' + headHtml(v, 'eyebrow', 'title', 'lead') +
      '<div class="contact-grid"><div><div class="c-info">' +
      '<div><span>Телефон</span>' + phoneHtml + '</div>' +
      '<div><span>Почта</span>' + emailHtml + '</div>' +
      '<div><span>Адрес</span><b>' + v('addr') + '</b></div>' +
      '<div><span>Часы работы</span><b>' + v('hours') + '</b></div>' +
      '</div>' + socialsHtml(c.settings) + '</div>' +
      '<form class="form" action="' + esc(mail ?? '#') + '" method="post" enctype="text/plain">' +
      '<input name="name" placeholder="' + v('fl1') + '" required />' +
      '<input name="contact" placeholder="' + v('fl2') + '" required />' +
      '<textarea name="task" rows="4" placeholder="' + v('fl3') + '"></textarea>' +
      '<button class="btn" type="submit">' + v('fb') + '</button>' +
      '<p class="form-note">Форма открывает почтовый клиент. При необходимости замените действие формы на свой обработчик.</p>' +
      '</form></div></div></section>'
    );
  }
};

// ---------- 12. Подвал ----------
const footer: CmsBlockDef = {
  id: 'footer',
  pages: ['home'],
  required: ["copy"],
  name: 'Подвал',
  hint: 'Описание, страницы, контакты',
  h: 300,
  texts: {
    brand: 'Студия', desc: 'Делаем сайты для малого бизнеса: лендинги, визитки и магазины.',
    phone: '+375 (29) 000-00-00', email: 'hello@example.by', addr: 'Минск, ул. Примерная, 1',
    copy: '© 2026 Студия. Все права защищены.'
  },
  nodes: () => {
    const tx = footer.texts;
    const n: SceneNode[] = [];
    n.push(R(0, 0, 1440, 1, '#23232B', { name: 'Линия' }));
    n.push(T('brand', tx.brand, PAD, 58, 420, 20, { weight: 800 }));
    n.push(T('desc', tx.desc, PAD, 104, 380, 15, { family: 'body', color: '#A5A5AC' }));
    n.push(T('ft1', 'Страницы', 640, 58, 200, 13, { family: 'body', weight: 700, color: '#A5A5AC', uppercase: true }));
    CMS_PAGES.forEach((p, i) => n.push(T('pl' + (i + 1), p.title, 640, 92 + i * 30, 200, 15, { family: 'body' })));
    n.push(T('ft2', 'Контакты', 1010, 58, 200, 13, { family: 'body', weight: 700, color: '#A5A5AC', uppercase: true }));
    n.push(T('phone', tx.phone, 1010, 92, 300, 15, { family: 'body' }));
    n.push(T('email', tx.email, 1010, 122, 300, 15, { family: 'body' }));
    n.push(T('addr', tx.addr, 1010, 152, 300, 15, { family: 'body', color: '#A5A5AC' }));
    n.push(R(PAD, 226, 1248, 1, '#23232B', { name: 'Линия' }));
    n.push(T('copy', tx.copy, PAD, 248, 600, 14, { family: 'body', color: '#A5A5AC' }));
    return n;
  },
  render: (v, _img, c) => footerHtml(v, c, c.settings)
};

export const HOME_BLOCKS: CmsBlockDef[] = [hero, stats, features, services, process, cases, pricing, reviews, faq, cta, contacts, footer];
