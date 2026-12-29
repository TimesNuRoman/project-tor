/**
 * CMS-блоки внутренних страниц: «О нас», «Контакты», «Статья».
 */
import type { SceneNode } from './types';
import { PAD, type CmsBlockDef, esc, IMG, R, T, ph } from './cms-kit';

// ---------- Шапка внутренней страницы (общая) ----------
const pageHead: CmsBlockDef = {
  id: 'page-head',
  pages: ['about', 'contacts', 'article'],
  name: 'Шапка страницы',
  hint: 'Крошки, заголовок, подзаголовок',
  h: 340,
  texts: {
    crumb: 'Главная',
    title: 'Заголовок страницы',
    sub: 'Короткое пояснение: о чём эта страница и что здесь найдёт посетитель.'
  },
  nodes: () => {
    const tx = pageHead.texts;
    return [
      T('crumb', tx.crumb, PAD, 70, 200, 14, { family: 'body', color: '#A5A5AC' }),
      T('title', tx.title, PAD, 112, 1000, 64, { weight: 700 }),
      T('sub', tx.sub, PAD, 232, 680, 19, { family: 'body', color: '#A5A5AC' })
    ];
  },
  render: (v, _img, c) => (
    '<section class="phead"><div class="wrap">' +
    '<nav class="crumbs"><a href="' + c.link('home') + '">' + v('crumb') + '</a><span>/</span><span>' + v('title') + '</span></nav>' +
    '<h1 class="phead-h">' + v('title') + '</h1>' +
    '<p class="lead">' + v('sub') + '</p>' +
    '</div></section>'
  )
};

// ---------- О нас: текст и цифры ----------
const aboutText: CmsBlockDef = {
  id: 'about-text',
  pages: ['about'],
  anchor: 'about-text',
  required: ["title"],
  name: 'Текст о компании',
  hint: 'Два абзаца и три цифры',
  h: 600,
  texts: {
    eyebrow: 'О компании', title: 'Кто мы',
    p1: 'Мы небольшая студия веб-разработки. Делаем сайты для малого бизнеса: быстро, аккуратно и без лишних подписок.\nКаждый проект ведём сами — от структуры до запуска на хостинге.',
    p2: 'Нам важно, чтобы сайтом было удобно пользоваться и вам, и клиентам: понятная структура, честные тексты, быстрая загрузка и адаптив под телефон.\nПосле запуска остаёмся на связи и помогаем с правками.',
    n1: '2018', l1: 'год основания',
    n2: '14', l2: 'человек в команде',
    n3: '120+', l3: 'проектов сдано'
  },
  nodes: () => {
    const tx = aboutText.texts;
    const n: SceneNode[] = [
      T('eyebrow', tx.eyebrow, PAD, 72, 700, 13, { weight: 700, color: '#EDE82B', uppercase: true }),
      T('title', tx.title, PAD, 110, 900, 44, { weight: 700 }),
      T('p1', tx.p1, PAD, 220, 660, 17, { family: 'body', color: '#A5A5AC', lh: 1.6 }),
      T('p2', tx.p2, PAD, 390, 660, 17, { family: 'body', color: '#A5A5AC', lh: 1.6 })
    ];
    for (let i = 0; i < 3; i++) {
      const y = 220 + i * 116;
      n.push(R(860, y, 2, 76, '#EDE82B', { name: 'Акцент' }));
      n.push(T('n' + (i + 1), tx['n' + (i + 1)], 884, y, 340, 34, { weight: 700 }));
      n.push(T('l' + (i + 1), tx['l' + (i + 1)], 884, y + 46, 340, 15, { family: 'body', color: '#A5A5AC' }));
    }
    return n;
  },
  render: (v, _img, c) => {
    const nums = [1, 2, 3]
      .map((i) => '<div><b>' + v('n' + i) + '</b><span>' + v('l' + i) + '</span></div>')
      .join('');
    return (
      '<section class="sec" id="' + c.id('about-text') + '"><div class="wrap">' +
      '<div class="head"><p class="eyebrow">' + v('eyebrow') + '</p><h2 class="h2">' + v('title') + '</h2></div>' +
      '<div class="about-grid"><div class="about-txt"><p>' + v('p1') + '</p><p>' + v('p2') + '</p></div>' +
      '<div class="about-nums">' + nums + '</div></div></div></section>'
    );
  }
};

// ---------- О нас: команда ----------
const team: CmsBlockDef = {
  id: 'team',
  pages: ['about'],
  anchor: 'team',
  name: 'Команда',
  hint: 'Три карточки с фото',
  h: 680,
  texts: {
    eyebrow: 'Команда', title: 'Люди', lead: 'Небольшая команда, которая ведёт проект от идеи до запуска.',
    m1n: 'Имя Фамилия', m1r: 'Основатель, дизайн',
    m2n: 'Имя Фамилия', m2r: 'Разработка',
    m3n: 'Имя Фамилия', m3r: 'Тексты и продвижение'
  },
  images: { m1: ph('Фото 1', 640, 800, 0), m2: ph('Фото 2', 640, 800, 1), m3: ph('Фото 3', 640, 800, 2) },
  nodes: () => {
    const tx = team.texts; const im = team.images || {};
    const n: SceneNode[] = [
      T('eyebrow', tx.eyebrow, PAD, 72, 700, 13, { weight: 700, color: '#EDE82B', uppercase: true }),
      T('title', tx.title, PAD, 110, 900, 44, { weight: 700 }),
      T('lead', tx.lead, PAD, 176, 700, 19, { family: 'body', color: '#A5A5AC' })
    ];
    for (let i = 0; i < 3; i++) {
      const x = PAD + i * 424; const s = 'm' + (i + 1);
      n.push(IMG(s, im[s], x, 280, 400, 300, 22));
      n.push(T(s + 'n', tx[s + 'n'], x, 600, 400, 19, { weight: 700 }));
      n.push(T(s + 'r', tx[s + 'r'], x, 634, 400, 15, { family: 'body', color: '#A5A5AC' }));
    }
    return n;
  },
  render: (v, img, c) => {
    const cards = [1, 2, 3]
      .map((i) => '<div class="person"><div class="ph"><img src="' + esc(img('m' + i)) + '" alt="" /></div><h3>' + v('m' + i + 'n') + '</h3><span>' + v('m' + i + 'r') + '</span></div>')
      .join('');
    return (
      '<section class="sec" id="' + c.id('team') + '"><div class="wrap"><div class="head"><p class="eyebrow">' + v('eyebrow') + '</p><h2 class="h2">' + v('title') + '</h2>' +
      '<p class="lead">' + v('lead') + '</p></div><div class="grid3">' + cards + '</div></div></section>'
    );
  }
};

// ---------- Статья: шапка ----------
const articleHead: CmsBlockDef = {
  id: 'article-head',
  pages: ['article'],
  name: 'Шапка статьи',
  hint: 'Рубрика, заголовок, дата, обложка',
  h: 620,
  texts: {
    chip: 'Гайд',
    title: 'Как выбрать домен\nи хостинг для сайта',
    meta: '12 марта 2026 · 6 мин чтения'
  },
  images: { cover: ph('Обложка', 1200, 600, 0) },
  nodes: () => {
    const tx = articleHead.texts; const im = articleHead.images || {};
    return [
      R(PAD, 62, 78, 34, '#EDE82B', { radius: 17, name: 'Рубрика' }),
      T('chip', tx.chip, PAD, 70, 78, 13, { family: 'body', weight: 700, color: '#0B0B0B', align: 'center', lh: 1.2 }),
      T('meta', tx.meta, PAD + 96, 70, 420, 15, { family: 'body', color: '#A5A5AC', lh: 1.2 }),
      T('title', tx.title, PAD, 124, 1020, 56, { weight: 700 }),
      IMG('cover', im.cover, PAD, 300, 1248, 280, 26)
    ];
  },
  render: (v, img) => (
    '<section class="phead" style="border-bottom:0"><div class="wrap">' +
    '<div class="art-top"><span class="chip">' + v('chip') + '</span><span class="art-meta">' + v('meta') + '</span></div>' +
    '<h1 class="art-h">' + v('title') + '</h1>' +
    '<div class="art-cover"><img src="' + esc(img('cover')) + '" alt="" /></div>' +
    '</div></section>'
  )
};

// ---------- Статья: текст ----------
const articleBody: CmsBlockDef = {
  id: 'article-body',
  pages: ['article'],
  anchor: 'article-body',
  required: ["lead"],
  name: 'Текст статьи',
  hint: 'Лид, абзацы, подзаголовок, цитата, список',
  h: 860,
  texts: {
    lead: 'Коротко: домен — это адрес сайта, хостинг — место, где он живёт. Разберём, на что смотреть при выборе и сколько это стоит.',
    p1: 'Начните с названия. Домен должен легко читаться и запоминаться, а зона — вызывать доверие. Для локального бизнеса логичны национальные зоны, для международного — общие.',
    h3: 'Хостинг: на что смотреть',
    p2: 'Главное — стабильность и поддержка. Дешёвый тариф без резервных копий может обойтись дороже: восстановление сайта занимает время и нервы.',
    quote: 'Хороший сайт — это не только дизайн, но и хостинг, который не падает в самый неподходящий момент.',
    p3: 'Проверьте, входит ли SSL-сертификат, есть ли ежедневные резервные копии и как быстро отвечает поддержка. Эти три пункта важнее лишних гигабайт диска.',
    li1: 'Берите хостинг с ежедневными резервными копиями',
    li2: 'Убедитесь, что SSL-сертификат продлевается автоматически',
    li3: 'Проверьте скорость поддержки до оплаты'
  },
  nodes: () => {
    const tx = articleBody.texts;
    const X = 330; const WID = 780;
    const n: SceneNode[] = [
      T('lead', tx.lead, X, 56, WID, 22, { family: 'body', weight: 600 }),
      T('p1', tx.p1, X, 150, WID, 17, { family: 'body', color: '#D6D6DB', lh: 1.65 }),
      T('h3', tx.h3, X, 280, WID, 26, { weight: 700 }),
      T('p2', tx.p2, X, 330, WID, 17, { family: 'body', color: '#D6D6DB', lh: 1.65 }),
      R(X, 430, WID, 118, '#15151A', { radius: 18, name: 'Цитата' }),
      R(X, 430, 3, 118, '#EDE82B', { name: 'Акцент' }),
      T('quote', tx.quote, X + 30, 452, WID - 60, 19, { family: 'body', weight: 600 })
    ];
    n.push(T('p3', tx.p3, X, 580, WID, 17, { family: 'body', color: '#D6D6DB', lh: 1.65 }));
    for (let i = 0; i < 3; i++) {
      n.push(R(X + 6, 722 + i * 34 + 9, 7, 7, '#EDE82B', { radius: 4, name: 'Пункт' }));
      n.push(T('li' + (i + 1), tx['li' + (i + 1)], X + 30, 718 + i * 34, WID - 40, 17, { family: 'body', color: '#D6D6DB', lh: 1.4 }));
    }
    return n;
  },
  render: (v, _img, c) => {
    const li = [1, 2, 3].map((i) => '<li>' + v('li' + i) + '</li>').join('');
    return (
      '<section class="sec" id="' + c.id('article-body') + '" style="padding-top:48px"><div class="wrap"><article class="article">' +
      '<p class="a-lead">' + v('lead') + '</p>' +
      '<p>' + v('p1') + '</p>' +
      '<h3>' + v('h3') + '</h3>' +
      '<p>' + v('p2') + '</p>' +
      '<blockquote>' + v('quote') + '</blockquote>' +
      '<p>' + v('p3') + '</p>' +
      '<ul>' + li + '</ul>' +
      '</article></div></section>'
    );
  }
};

// ---------- Статья: ещё почитать ----------
const related: CmsBlockDef = {
  id: 'related',
  pages: ['article'],
  anchor: 'related',
  name: 'Ещё почитать',
  hint: 'Три карточки-ссылки',
  h: 420,
  texts: {
    title: 'Ещё почитать',
    t1: 'Сколько стоит сайт в 2026 году', d1: '12 марта',
    t2: 'Чек-лист перед запуском сайта', d2: '3 марта',
    t3: 'Как ускорить загрузку сайта', d3: '20 февраля'
  },
  nodes: () => {
    const tx = related.texts;
    const n: SceneNode[] = [T('title', tx.title, PAD, 72, 900, 40, { weight: 700 })];
    for (let i = 0; i < 3; i++) {
      const x = PAD + i * 424; const y = 170; const s = 't';
      n.push(R(x, y, 400, 200, '#15151A', { radius: 22, stroke: '#23232B', name: 'Карточка' }));
      n.push(T(s + (i + 1), tx[s + (i + 1)], x + 28, y + 28, 344, 20, { weight: 700 }));
      n.push(T('d' + (i + 1), tx['d' + (i + 1)], x + 28, y + 148, 344, 14, { family: 'body', color: '#A5A5AC' }));
    }
    return n;
  },
  render: (v, _img, c) => {
    const cards = [1, 2, 3]
      .map((i) => '<div class="rel"><h3>' + v('t' + i) + '</h3><span>' + v('d' + i) + '</span></div>')
      .join('');
    return '<section class="sec" id="' + c.id('related') + '"><div class="wrap"><div class="head"><h2 class="h2">' + v('title') + '</h2></div><div class="grid3">' + cards + '</div></div></section>';
  }
};

export const PAGE_BLOCKS: CmsBlockDef[] = [pageHead, aboutText, team, articleHead, articleBody, related];
