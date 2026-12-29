import { kitAction, kitDigest, type Document, type ToolSchema } from '@panel/core';

/**
 * Инструмент агента «kit» — компоненты макета: смысловые блоки со связями,
 * графики, таблицы, интерактив, CRM, базы данных и медиа с фото. Живёт вне TOOLS/toolContract(): отдельная
 * схема, как live и browser. Агент умеет не только вставлять, но и менять сам
 * кит: делать форки встроенных компонентов, создавать свои и править их.
 */
export const KIT_TOOL_SCHEMA: ToolSchema = {
  name: 'kit',
  description:
    'Компоненты макета для кодового листа (mk-kit, mk-crm, mk-db, mk-media, mk-inputs, mk-popups, mk-nav, mk-text, mk-shaders, mk-sheets): list — каталог (cat: blocks|charts|tables|interactive|crm|db|media|inputs|popups|nav|text|shaders|sheets, query), info — параметры, источник и пример (id), add — добавить в лист (id + свои данные). ' +
    'id: block, map, chart-bar, chart-line, chart-donut, chart-hbar, chart-spark (графики), table, compare, tabs, faq, modal, carousel, counters, form, crm-dashboard (метрики), crm-funnel (воронка), crm-kanban (доска сделок с перетаскиванием), crm-leads (лиды со статусами и фильтром), crm-client (карточка клиента), db-table (таблица-база с поиском, сортировкой и добавлением/правкой/удалением записей), db-contacts (база клиентов с поиском и фильтром по сегментам), db-catalog (база товаров с фильтром категорий и сортировкой по цене), db-log (журнал событий с уровнями), db-schema (схема базы: таблицы, поля, ключи и связи), media-hero (хиро с настоящим фото: image — имя стока или ссылка, style split|bg), media-gallery (галерея фото с просмотром по клику), media-shots (скриншоты в рамке браузера или телефона), media-cards (карточки с фото), media-compare (слайдер «до и после»), in-form (поля ввода с проверкой: маска телефона, email, пароль с глазком, счётчик символов), in-select (выпадающий список с подстановкой выбранного в шаблон), in-choice (чекбоксы, тумблеры и радио с подстановкой отмеченного), in-stepper (счётчик количества с итогом по цене), in-merge (подстановка значений: поля → текст по шаблону {ключ} и копирование), pop-over (поповер у кнопки), pop-menu (меню действий с опасным пунктом и строкой статуса), pop-tip (всплывающая подсказка), pop-toast (тост об успехе, ошибке или информации), pop-sheet (нижняя шторка с затемнением и закрытием жестом вниз), nav-bar (навбар с бургер-меню: brand, items, button, href, style light|dark|glass, sticky), sidebar (сайдбар с иконками и сворачиванием: title, sub, items, foot, style, toggle), menu-bar (меню-бар со скользящей плашкой), menu-context (контекстное меню по правому клику), search (поиск по странице с подсказками и фильтром: placeholder, items, empty, hotkey), search-cmd (командная палитра Ctrl+K: placeholder, button, items, empty), text-block (текстовый блок: label, title, lead, text, list, button, href, align), text-cols (текст в колонки: items, cols), text-quote (цитата: text, author, role, style), text-list (чеклист: items, cols), text-callout (врезка: kind, title, text, button), shader-hero (шейдер-герой: kind aurora|mesh|waves|grid|plasma|spotlight|liquid, colors, speed, grain, interactive, height, badge, title, text, button, theme, align), shader-card (шейдер-карточка + items-метрики), shader-band (шейдер-полоса), sheet-call (вызов щита), sheet-form (щит с формой), sheet-menu (щит-меню), sheet-confirm (щит подтверждения), sheet-info (щит-справка), sheet-gallery (щит с галереей) — у всех щитов кастомизация: theme, accent, radius, size, place, blur, grab. ' +
    'Кит можно менять самому: fork — сделать форк встроенного или своего компонента (id — источник; new_id, name, desc, replace, template, css, js), create — создать свой компонент с нуля (name, cat, desc, params, template, css, js), update — править свой или форк (id + поля; reset=1 — сброс форка), reset — вернуть форк к базе (id), remove — удалить свой (id). ' +
    'Свои компоненты и форки хранятся в документе (doc.kit), видны в окне «Компоненты макета» и доступны в list/info/add как обычные. replace — строки «старое => новое» через перевод строки (заменяют готовый HTML); template — HTML с {{ключ}} (значение параметра, экранируется), {{{ключ}}} (без экранирования) и {{{html}}} (готовый HTML базового компонента форка); css/js — свои стили и скрипт компонента. params — строки «ключ | Подпись | значение» через перевод строки. ' +
    'Стили и скрипты библиотек (mk-kit, mk-crm, mk-db, mk-media, mk-inputs, mk-popups, mk-nav, mk-text, mk-shaders, mk-sheets) подключаются сами; блоки связываются навигацией и ссылкой «Далее». Фото в медиа-компонентах и sheet-gallery: имя стока (code, interior, city, product, coffee, arch, landscape…), /photos/…, https://… или data:image/…. В полях ввода и меню шаблоны подстановки: in-select — {value} и {key}, in-choice — {values} и {count}, in-stepper — {qty}, {price}, {total}, {cur}, in-merge — {ключ} из поля fields, pop-menu / sheet-menu / menu-context / menu-bar / sheet-call — {item}. Вызов боттом-щитов из кода: window.MKSheets.open(id) / close(id) / toggle(id) / set(id, {accent, radius, theme, place, w, max, blur, grab, title, text}), кнопки с data-mk-sh-call=\"id\" (или \"*\").',
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', description: 'list | info | add | fork | create | update | reset | remove' },
      id: { type: 'string', description: 'id компонента или алиас; для fork — id источника; для add/info/update/reset/remove — id компонента' },
      new_id: { type: 'string', description: 'id нового компонента (fork, create); по умолчанию — из name или <id>-fork' },
      name: { type: 'string', description: 'Название своего компонента или форка (create, fork, update)' },
      desc: { type: 'string', description: 'Описание своего компонента (create, fork, update)' },
      cat: { type: 'string', description: 'Категория: blocks | charts | tables | interactive | crm | db | media | inputs | popups | nav | text | shaders | sheets (create, fork, update; для list — фильтр)' },
      aliases: { type: 'string', description: 'Алиасы через запятую (create, fork, update)' },
      replace: { type: 'string', description: 'Замены в готовом HTML, строки «старое => новое» через перевод строки; пустая строка очищает (fork, update, create)' },
      template: { type: 'string', description: 'HTML-шаблон своего компонента/форка: {{ключ}}, {{{ключ}}}, {{{html}}} — HTML базового компонента форка (create, fork, update)' },
      css: { type: 'string', description: 'Свои стили компонента (подключаются в лист в блоке mk-kit:own; create, fork, update)' },
      js: { type: 'string', description: 'Свой скрипт компонента (подключается в лист в блоке mk-kit:own; create, fork, update)' },
      params: { type: 'string', description: 'Параметры компонента: строки «ключ | Подпись | значение по умолчанию» через перевод строки (create, fork, update)' },
      reset: { type: 'string', description: 'update: 1 — сбросить форк к базовому компоненту' },
      query: { type: 'string', description: 'Поиск по каталогу (list)' },
      sheet: { type: 'string', description: 'Лист для add: id или название; по умолчанию активный' },
      title: { type: 'string', description: 'Заголовок блока, графика, таблицы, окна, формы, CRM-блока, блока базы данных или медиа-блока' },
      label: { type: 'string', description: 'Метка смыслового блока (для навигации) или название метрики у chart-spark' },
      text: { type: 'string', description: 'Текст смыслового блока или модального окна' },
      hint: { type: 'string', description: 'Подсказка под картой связей (map) или в шапке канбана' },
      items: { type: 'string', description: 'Пункты через ; : вкладки, аккордеон, карусель — «Заголовок: текст»; счётчики — «Значение | Подпись»; CRM: дашборд «Значение | Подпись | Изменение», воронка «Этап | Число», канбан «Этап | Клиент | Сумма | Менеджер», карточка клиента «Поле | Значение»; БД: db-contacts «Имя | Подпись | Контакт | Сегмент», db-catalog «Название | Категория | Цена | Остаток», db-log «Время | Событие | Уровень»; медиа: media-gallery и media-shots «фото | подпись», media-cards «фото | Заголовок | Текст»; поля и ввод: in-choice «Подпись | 1 или 0», in-select «значение | Подпись» (из options); попапы: pop-menu «Пункт; ! Опасный пункт», pop-sheet «Пункт списка»' },
      nodes: { type: 'string', description: 'Узлы карты связей через запятую (map)' },
      edges: { type: 'string', description: 'Связи карты: «А>Б, Б>В» через запятую (map)' },
      labels: { type: 'string', description: 'Подписи категорий/точек через запятую (chart-bar, chart-line, chart-donut, chart-hbar)' },
      values: { type: 'string', description: 'Значения через запятую (chart-bar, chart-line, chart-donut, chart-hbar, chart-spark)' },
      suffix: { type: 'string', description: 'Единица для подсказки столбцов (chart-bar), напр. «тыс. ₽»' },
      area: { type: 'string', description: 'Заливка под линией: 1 или 0 (chart-line)' },
      unit: { type: 'string', description: 'Единица для подписей: %, ₽ (chart-donut, chart-hbar)' },
      cap: { type: 'string', description: 'Подпись в центре круговой диаграммы (chart-donut)' },
      value: { type: 'string', description: 'Крупное значение метрики (chart-spark)' },
      delta: { type: 'string', description: 'Изменение метрики, напр. «+12% за месяц» (chart-spark)' },
      down: { type: 'string', description: 'Падение метрики: 1 или 0 (chart-spark)' },
      columns: { type: 'string', description: 'Колонки таблицы через запятую (table, compare); колонки-этапы канбана (crm-kanban); колонки лидов (crm-leads); колонки таблицы базы (db-table)' },
      rows: { type: 'string', description: 'Строки таблицы через ; , ячейки через |; «+» и «—» станут галочками (table, compare); строки лидов (crm-leads); строки таблицы базы (db-table)' },
      col: { type: 'string', description: 'Номер подсвечиваемой колонки с 1, 0 — без подсветки (table, compare)' },
      open: { type: 'string', description: 'Первый пункт аккордеона раскрыт: 1 или 0 (faq)' },
      button: { type: 'string', description: 'Текст кнопки (modal, form, pop-over, pop-menu, pop-sheet — кнопка открытия)' },
      ok: { type: 'string', description: 'Текст кнопки закрытия окна (modal); текст успешного тоста (pop-toast); кнопка подтверждения в шторке (pop-sheet)' },
      fields: { type: 'string', description: 'Поля формы через ; : «Имя: text; Email: email; Телефон: tel; Сообщение: textarea» (form); поля ввода (in-form) — те же типы плюс password; поля подстановки (in-merge) — «ключ | Подпись | значение»' },
      done: { type: 'string', description: 'Сообщение после отправки формы (form); сообщение после подтверждения шторки (pop-sheet)' },
      sub: { type: 'string', description: 'Подпись карточки клиента: отдел, город (crm-client); подпись справа от заголовка или над кнопкой (in-*, pop-tip, pop-toast, pop-sheet)' },
      stage: { type: 'string', description: 'Этап сделки в карточке клиента (crm-client)' },
      initials: { type: 'string', description: 'Инициалы в аватаре карточки клиента; пусто — из имени (crm-client)' },
      metrics: { type: 'string', description: 'Метрики карточки клиента через ; : «Значение | Подпись» (crm-client)' },
      tags: { type: 'string', description: 'Теги карточки клиента через запятую (crm-client)' },
      key: { type: 'string', description: 'Ключ базы латиницей для сохранения записей в браузере (db-table); пусто — свой у каждого блока, одинаковый ключ связывает блоки' },
      tables: { type: 'string', description: 'Таблицы схемы базы (db-schema): «users: id PK int, name text, email text; orders: id PK int, user_id FK>users.id, total money» — таблицы через ; или с новой строки, поля через запятую' },
      image: { type: 'string', description: 'Фото хиро (media-hero): имя стока (code, interior, city, product, coffee, arch, landscape, mountains, nature, portrait, portrait2, headphones, food, camera, tech, interior2), путь /photos/… или ссылка https://… / data:image/…' },
      badge: { type: 'string', description: 'Метка над заголовком хиро (media-hero)' },
      style: { type: 'string', description: 'Вид хиро (media-hero): split — фото справа (по умолчанию), bg — фото на весь фон' },
      href: { type: 'string', description: 'Ссылка кнопки хиро (media-hero), по умолчанию #contact' },
      cols: { type: 'string', description: 'Колонок в сетке: 2, 3 или 4 (media-gallery, media-cards)' },
      frame: { type: 'string', description: 'Рамка скриншотов (media-shots): browser — окно браузера (по умолчанию), phone — телефон, none — без рамки' },
      url: { type: 'string', description: 'Адрес в строке браузера (media-shots, frame=browser)' },
      before: { type: 'string', description: 'Фото «До» (media-compare): имя стока или ссылка' },
      after: { type: 'string', description: 'Фото «После» (media-compare): имя стока или ссылка' },
      beforeLabel: { type: 'string', description: 'Подпись «До» (media-compare), по умолчанию «До»' },
      afterLabel: { type: 'string', description: 'Подпись «После» (media-compare), по умолчанию «После»' },
      pos: { type: 'string', description: 'Положение ползунка «до и после» от 0 до 100 (media-compare), по умолчанию 50' },
      options: { type: 'string', description: 'Пункты выпадающего списка (in-select) через ; : «значение | Подпись»' },
      tpl: { type: 'string', description: 'Шаблон подстановки: in-select — {value}, {key}; in-choice — {values}, {count}; in-stepper — {qty}, {price}, {total}, {cur}; in-merge — {ключ} из fields; pop-menu — строка статуса с {item}' },
      kind: { type: 'string', description: 'Вид переключателей (in-choice): switch — тумблеры (по умолчанию), check — чекбоксы, radio — один из списка' },
      price: { type: 'string', description: 'Цена за штуку (in-stepper)' },
      cur: { type: 'string', description: 'Валюта итога (in-stepper), по умолчанию BYN' },
      min: { type: 'string', description: 'Минимальное количество (in-stepper)' },
      max: { type: 'string', description: 'Максимальное количество (in-stepper)' },
      step: { type: 'string', description: 'Шаг счётчика (in-stepper)' },
      qty: { type: 'string', description: 'Начальное количество (in-stepper)' },
      place: { type: 'string', description: 'Где открыть: pop-over и pop-menu — bottom | top; pop-tip — bottom | top; pop-toast — br (справа снизу) | bc (по центру снизу)' },
      time: { type: 'string', description: 'Через сколько миллисекунд скрыть тост (pop-toast), по умолчанию 4500' },
      err: { type: 'string', description: 'Текст уведомления об ошибке (pop-toast)' },
      info: { type: 'string', description: 'Текст информационного уведомления (pop-toast)' },
      brand: { type: 'string', description: 'Название бренда в навбаре (nav-bar)' },
      foot: { type: 'string', description: 'Подпись внизу сайдбара (sidebar)' },
      toggle: { type: 'string', description: 'Кнопка сворачивания сайдбара: 1 или 0 (sidebar)' },
      lead: { type: 'string', description: 'Лид текстового блока (text-block)' },
      list: { type: 'string', description: 'Пункты списка текстового блока через ; (text-block)' },
      align: { type: 'string', description: 'Выравнивание текстового блока или шейдер-героя: left или center (text-block, shader-hero)' },
      author: { type: 'string', description: 'Автор цитаты (text-quote)' },
      role: { type: 'string', description: 'Должность или компания автора цитаты (text-quote)' },
      colors: { type: 'string', description: 'Три цвета шейдера через запятую, hex (shader-hero, shader-card, shader-band)' },
      speed: { type: 'string', description: 'Скорость анимации шейдера 0–3 (shader-*)' },
      grain: { type: 'string', description: 'Зерно шейдера 0–0.5 (shader-*)' },
      interactive: { type: 'string', description: 'Реакция шейдера на курсор: 1 или 0 (shader-*)' },
      height: { type: 'string', description: 'Минимальная высота блока шейдера в px (shader-*)' },
      theme: { type: 'string', description: 'Тема: light или dark — у шейдеров тема текста, у щитов тема панели' },
      accent: { type: 'string', description: 'Акцентный цвет щита, hex (sheet-*, по умолчанию #2f5fe0)' },
      radius: { type: 'string', description: 'Скругление углов щита в px, 0–36 (sheet-*)' },
      size: { type: 'string', description: 'Размер щита: sm | md | lg | full (sheet-*)' },
      blur: { type: 'string', description: 'Размыть фон под щитом: 1 или 0 (sheet-*)' },
      grab: { type: 'string', description: 'Ручка перетаскивания вниз у щита: 1 или 0 (sheet-*)' },
      cancel: { type: 'string', description: 'Текст кнопки отмены (sheet-menu)' },
      target: { type: 'string', description: 'id щита для кнопки вызова; пусто или * — первый щит на листе (sheet-call)' },
      placeholder: { type: 'string', description: 'Подсказка в поле поиска (search, search-cmd)' },
      empty: { type: 'string', description: 'Текст пустого состояния поиска (search, search-cmd)' },
      hotkey: { type: 'string', description: 'Клавиша «/» фокусирует поиск: 1 или 0 (search)' }
    },
    required: ['action']
  }
};

/** Выполняет действие инструмента kit и возвращает текст-сводку для агента. */
export function runKitAction(
  doc: Document,
  action: string,
  input: Record<string, unknown>
): { doc: Document; summary: string } {
  return kitAction(doc, action, input ?? {});
}

/**
 * Короткая подсказка агенту о библиотеке компонентов: полный каталог (8 тыс. симв.)
 * раньше уходил в каждый запрос — теперь агент берёт его по делу через kit action=list.
 */
export function kitDigestForAgent(): string {
  void kitDigest;
  return (
    '\n\nКомпоненты макета — инструмент kit (для кодового листа): смысловые блоки, графики, таблицы, интерактив, CRM, базы данных, медиа с фото, поля ввода, попапы, навигация, текстовые блоки, шейдеры, боттом-щиты, а свои компоненты и форки (fork/create/update). ' +
    'Порядок: kit action=list (cat: blocks|charts|tables|interactive|crm|db|media|inputs|popups|nav|text|shaders|sheets, query) → kit action=info id=… (параметры и пример) → kit action=add id=… (свои данные). ' +
    'Ширина контейнера: kit action=add id=… width=480 (px, 200–1600). Стили и скрипты библиотек подключаются сами. После add правь тексты через code patch.'
  );
}
