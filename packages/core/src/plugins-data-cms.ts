import type { Plugin } from './plugins';

const T = 1700000000000;

/** Встроенный CMS-плагин: настройки сайта (doc.cms), стартовые наборы и сборка сайта. */
export const CMS_PLUGINS: Plugin[] = [
  {
    id: 'plug_cms',
    name: 'CMS: блоки и сайт',
    description:
      'Готовые блоки для сайта: первый экран, цифры, преимущества, услуги, процесс, кейсы, тарифы, отзывы, FAQ, призыв к действию, контакты, подвал, а также страницы «О нас», «Контакты» и «Статья». Настройки сайта (название, описание, язык, адрес, тема, шрифты, контакты, соцсети) хранятся в документе и попадают в собранный HTML, CSS, SEO и архив .zip.',
    when: 'нужен сайт из готовых блоков, собрать лендинг, cms, блоки для сайта, секции сайта, посадочная страница, настроить тему, SEO или контакты сайта',
    icon: { kind: 'emoji', value: '🧩' },
    ops: [
      { op: 'add', type: 'frame', name: 'CMS · Первый экран', x: 0, y: 0, w: 1440, h: 900, fill: '#0B0B0B', cms: { block: 'hero', page: 'home' } },
      { op: 'add', type: 'text', name: 't:title', text: '{{title}}', x: 96, y: 212, w: 1040, h: 180, fontSize: 78, fontWeight: 800, fontFamily: 'Unbounded', color: '#FFFFFF' },
      { op: 'add', type: 'text', name: 't:sub', text: 'Проектируем, собираем и запускаем сайты для малого бизнеса.', x: 96, y: 500, w: 620, h: 70, fontSize: 21, fontWeight: 500, fontFamily: 'Golos Text', color: '#A5A5AC' }
    ],
    finish: 'Открой карточку CMS в Библиотеке → Плагины: там блоки по страницам, порядок секций, настройки сайта и кнопка «Скачать сайт .zip».',
    tags: ['cms', 'сайт', 'блоки', 'лендинг', 'секции'],
    params: [
      {
        id: 'template',
        label: 'Стартовый набор',
        type: 'select',
        default: 'hero',
        hint: 'hero — только первый экран; наборы добавляют блоки на все нужные страницы',
        options: [
          { value: 'hero', label: 'Только первый экран' },
          { value: 'landing-min', label: 'Лендинг · короткий' },
          { value: 'landing-full', label: 'Лендинг · полный' },
          { value: 'site', label: 'Сайт из 4 страниц' }
        ]
      },
      { id: 'title', label: 'Название сайта', type: 'text', default: '', placeholder: 'Например, Студия' },
      { id: 'description', label: 'Описание сайта', type: 'text', default: '', hint: 'meta description главной и запасное для страниц' },
      {
        id: 'lang',
        label: 'Язык',
        type: 'select',
        default: 'ru',
        options: [
          { value: 'ru', label: 'Русский (ru)' },
          { value: 'en', label: 'English (en)' }
        ]
      },
      { id: 'site_url', label: 'Адрес сайта', type: 'text', default: '', placeholder: 'https://example.by', hint: 'Для canonical, sitemap.xml и robots.txt' },
      {
        id: 'theme',
        label: 'Тема',
        type: 'select',
        default: 'tor-dark',
        options: [
          { value: 'tor-dark', label: 'Тёмная' },
          { value: 'light', label: 'Светлая' }
        ]
      },
      { id: 'accent', label: 'Акцент', type: 'color', default: '', placeholder: '#EDE82B', hint: 'Пусто — цвет из темы' },
      {
        id: 'fonts',
        label: 'Шрифты',
        type: 'select',
        default: 'unbounded-golos',
        options: [
          { value: 'unbounded-golos', label: 'Unbounded + Golos Text' },
          { value: 'manrope-golos', label: 'Manrope + Golos Text' },
          { value: 'system', label: 'Системные (без Google Fonts)' }
        ]
      },
      { id: 'phone', label: 'Телефон', type: 'text', default: '', placeholder: '+375 (29) 123-45-67' },
      { id: 'email', label: 'Почта', type: 'text', default: '', placeholder: 'hello@studio.by' },
      { id: 'address', label: 'Адрес', type: 'text', default: '', placeholder: 'Город, улица, дом' },
      { id: 'hours', label: 'Часы работы', type: 'text', default: '', placeholder: 'Пн–Пт, 10:00–19:00' },
      { id: 'socials', label: 'Соцсети', type: 'text', default: '', hint: 'Название=https://… через «;». Например: Telegram=https://t.me/studio; WhatsApp=https://wa.me/375291234567' }
    ],
    presets: [
      {
        id: 'studio-dark',
        label: 'Студия · тёмная',
        hint: 'Полный лендинг на 12 блоков с тёмной темой и шрифтами Unbounded + Golos Text',
        values: { title: 'Студия', theme: 'tor-dark', fonts: 'unbounded-golos', template: 'landing-full' }
      },
      {
        id: 'paper-light',
        label: 'Студия · светлая',
        hint: 'Полный лендинг на 12 блоков со светлой темой',
        values: { title: 'Студия', theme: 'light', fonts: 'unbounded-golos', template: 'landing-full' }
      },
      {
        id: 'minimal',
        label: 'Короткий лендинг',
        hint: 'Шесть блоков: первый экран, услуги, кейсы, призыв, контакты, подвал',
        values: { theme: 'tor-dark', template: 'landing-min' }
      }
    ],
    sheetHint: 'Настройки сайта (тема, SEO, контакты) хранятся в документе: окно CMS и агент пишут в одно место (doc.cms).',
    author: 'builtin',
    version: 2,
    changelog: [],
    createdAt: T,
    updatedAt: T
  }
];
