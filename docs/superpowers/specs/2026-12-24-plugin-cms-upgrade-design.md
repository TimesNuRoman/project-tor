# CMS-плагин: идеальный инструмент блоков и сборки сайта

Дата: 2026-12-24. Статус: спецификация, код не менялся. Основа: `docs/superpowers/specs/2026-12-24-cms-plugin-design.md`, `packages/core/src/cms*.ts`, `apps/web/src/components/CmsSheet.tsx`, `packages/core/src/plugins.ts`, `apps/web/src/lib/{plugins,pluginTool}.ts`.

Обозначения: **P0** — без этого «идеальный» инструмент не получается; **P1** — сильно повышает удобство и предсказуемость; **P2** — полировка. UI окна светлый (как сейчас в `styles/projects.css`, `.cms-*`), а собранный сайт — тёмная тема редактора (`#0B0B0B`, акцент `#EDE82B`, Unbounded + Golos Text). В подписях контролов эмодзи нет.

---

## 1. «Идеальный CMS-плагин»

### 1.1. Что уже есть (проверено по коду)

- 18 блоков (12 лендинга + 6 внутренних), реестр `CMS_BLOCKS`, страницы `home / about / contacts / article` с файлами `index.html / about.html / contacts.html / article.html`.
- Вставка фрейма-секции с меткой `cms: { block, page }`, слоты `t:<слот>` и `img:<слот>`, перестановка `moveCmsBlock`, удаление `removeCmsBlock`, сборка `buildCmsSite(doc, { title?, inlineCss?, preview? })`, ZIP `zipStore`, предпросмотр с `postMessage` и переходом по ссылкам.
- Шапка внутренних страниц собирается из слотов блока `hero` главной, подвал — из её `footer`; меню и подвал показывают только реально собранные страницы; на несуществующую страницу ссылка падает на `index.html`.
- Окно `CmsSheet`: вкладки страниц + «Сайт», карточки блоков с мини-превью (iframe `srcDoc` + `sandbox`), счётчики вставок «Ещё N», «Название сайта» (localStorage `panel.cms.title`), списки блоков с ↑ ↓ ✕, предпросмотр и «Скачать сайт .zip».
- В `Plugin` уже есть `params/presets`, `sanitizeParams`/`sanitizePresets`, `pluginValues`, `resolvePluginOps` (подстановка `{{id}}` в ops); `pluginFull` печатает параметры и пресеты.
- Тесты: `packages/core/test/cms.test.ts` (реестр, слоты, порядок, сборка, экранирование, preview, ZIP, имя архива), браузерный `/workspace/tools/test_cms.mjs`.

### 1.2. Ощутимые пробелы

1. **Настройки сайта — только `localStorage`.** Название не едет с проектом, не откатывается Undo, не доступно агенту; `buildCmsSite` узнаёт о нём только из опции `title`.
2. **Нет оформления.** Тёмная палитра зашита в `CMS_CSS` (`#0B0B0B`, `#EDE82B`, `#15151A`, `rgba(11,11,11,.84)`, `#0E0E12`, `#D6D6DB`, `#3A3A44`…), шрифты — константой `FONT_LINKS`. Клиент хочет свой цвет — его нет.
3. **Битые ссылки и якоря.** `c.link(page)` для текущей страницы без хеша отдаёт `#top`, но `id="top"` есть только у `page-head`/`article-head` — на лендинге и в блоке контактов `#top` никуда не ведёт. Меню `nav1…nav4` всегда ссылается на `#services/#cases/#pricing/#contacts`, даже если секцию удалили. Два блока с одинаковым якорем дают дубли `id`.
4. **SEO-заглушка.** `<html lang="ru">` и `description = title` зашиты; нет описания, canonical, OG, favicon, `sitemap.xml`/`robots.txt`, названия пункта меню.
5. **Контакты в трёх местах.** Телефон/почта/адрес есть слотами у `contacts` и `footer`; соцсетей нет вовсе. Заполнять надо в каждом блоке отдельно.
6. **Нет старта «в один клик».** 12 блоков вставляются по одному; повторный набор — руками; «собрать страницу целиком» нет.
7. **Нет проверки перед сборкой.** Нет первого экрана, дубли шапки/подвала, контакты-заглушки `+375 (29) 000-00-00`, пустые обязательные тексты, пустая доска — всё молча уходит в архив. При этом при отсутствии `hero`/`footer` на главной сборка всё равно подставляет их **дефолтные** тексты в шапку/подвал внутренних страниц (`heroG = gettersOf(heroBlock, homeHero?.node ?? null)` не бывает `null`).
8. **Окно не масштабируется на набор.** Нет поиска по блокам, группы «свои/общие» не подписаны, настройки сайта — одно поле.
9. **Агент не может ни задать настройки, ни собрать блоки.** `runPluginAction('use')` не читает `values`, в схеме инструмента `plugin` нет `values/preset`, `savePlugin` не принимает `params/presets`; `plug_cms` при применении кладёт только `hero`.

### 1.3. Восемь улучшений и приоритеты

| № | Улучшение | Приоритет | Что даёт |
|---|-----------|-----------|----------|
| 1 | Настройки сайта в документе (`doc.cms`) + параметры/пресеты плагина и путь агента | **P0** | Один источник правды: в окне, в проекте, у агента |
| 2 | Тема, палитра и шрифты сайта | **P0** | Сайт не обязан быть чёрно-жёлтым; 2 пресета + свои цвета |
| 3 | Ссылки, якоря и навигация | **P0** | Ни одной мёртвой ссылки, валидные `id`, активный пункт меню |
| 4 | SEO: язык, title/description, canonical/OG, favicon, sitemap и robots | **P1** | Сайт готов к индексации и шарингу |
| 5 | Единые контакты и соцсети | **P1** | Ввёл телефон один раз — он в контактах, подвале и шапке |
| 6 | Стартовые наборы и «Собрать страницу» | **P1** | Рабочий сайт за 2 клика, повторная вставка идемпотентна |
| 7 | Проверка перед сборкой (`cmsAudit`) и предсказуемая сборка | **P1** | Пользователь видит проблемы до скачивания |
| 8 | Окно CMS: поиск и группы блоков, аккуратность на мобильных | **P2** | Набор из 18 блоков остаётся управляемым |

---

## 2. Улучшения подробно

### 2.1. (P0) Настройки сайта в документе + параметры плагина

**Зачем.** Название сайта в `localStorage` — единственное, что есть сейчас, — теряется при смене устройства, не откатывается, не сохраняется в проекте, недоступно агенту. Все будущие настройки (тема, SEO, контакты) должны лежать в одном месте, рядом с блоками.

**Данные (формат).** Поле документа `cms?: Partial<CmsSettings>` (в `packages/core/src/types.ts`, рядом с `notes`/`layers`) и полный тип в `cms-kit.ts`:

```ts
export type CmsThemePreset = 'tor-dark' | 'light' | 'custom';

export interface CmsTheme {
  /** Последний выбранный пресет; 'custom' — цвета заданы вручную. */
  preset: CmsThemePreset;
  bg: string;    // '#0B0B0B'
  text: string;  // '#FFFFFF'
  accent: string;// '#EDE82B'
  fontHead: 'unbounded' | 'manrope' | 'system';
  fontBody: 'golos' | 'manrope' | 'system';
}

export interface CmsContacts {
  phone: string;
  email: string;
  address: string;
  hours: string;
}

export interface CmsSocial {
  label: string; // 'Telegram'
  url: string;   // 'https://t.me/...'
}

export interface CmsPageMeta {
  /** Название в меню/подвале; пусто — cmsPage(id).title. */
  title?: string;
  /** meta description страницы; пусто — settings.description. */
  description?: string;
  /** false — страница не выводится в меню и подвале (но собирается, если на ней есть блоки). */
  inMenu?: boolean;
}

export interface CmsSettings {
  title: string;        // бывшее panel.cms.title
  description: string;  // meta description главной и запасное для страниц
  lang: string;         // 'ru' | 'en' | другой BCP-47; по умолчанию 'ru'
  siteUrl: string;      // 'https://example.by' без завершающего '/'; '' — не задан
  favicon: string;      // только data:image/...; '' — нет
  theme: CmsTheme;
  contacts: CmsContacts;
  socials: CmsSocial[];
  pages: Partial<Record<CmsPageId, CmsPageMeta>>;
}
```

Константы: `CMS_SETTINGS_DEFAULT` (title `''`, description `''`, lang `'ru'`, theme = `CMS_THEMES['tor-dark']`), `CMS_THEMES: Record<'tor-dark' | 'light', CmsTheme>`.

**Ядро (`cms-kit.ts` / `cms.ts`):**

- `cmsSettings(doc: Document): CmsSettings` — `normalizeCmsSettings(doc.cms)` поверх дефолтов. Никогда не бросает.
- `normalizeCmsSettings(raw: unknown): CmsSettings` — длины (`title` ≤ 80, `description` ≤ 200, слоты контактов ≤ 120, `label` ≤ 30, `url` ≤ 300), цвета только `#RGB`/`#RRGGBB` (иначе дефолт), `lang` из `/^[a-z]{2}(-[A-Za-z]{2,8})?$/`, `siteUrl` — только `https?://` без хвостового `/`, `favicon` — только `data:image/` и ≤ 200 КБ, `socials` ≤ 8, url только `https?://` / `mailto:` / `tel:`. Пустые соцсети и `inMenu` для `home` отбрасываются.
- `setCmsSettings(doc: Document, patch: Partial<CmsSettings>): Document` — чистая функция: копия `doc`, `cms = normalizeCmsSettings({ ...doc.cms, ...patch })`, `nodes`/`layers`/`sheets` не трогаются. Для вложенных полей — хелперы `setCmsTheme(doc, patch)`, `setCmsContacts(doc, patch)`, `setCmsPageMeta(doc, page, patch)` (или один `setCmsSettings` с частичными `theme/contacts/pages`).
- `buildCmsSite` читает `doc.cms`: разрешение названия — `opts.title?.trim() || settings.title || heroG?.v('brand') || 'Сайт'`. Старый вызов `buildCmsSite(doc, { title })` продолжает работать (`opts.title` главнее `settings.title`).
- `CmsHtmlOptions`: `settings?: Partial<CmsSettings>` (наложение поверх `doc.cms` без мутации документа — для предпросмотра и тестов), `when?: Date` (передаётся в `zipStore`, для детерминированных тестов).
- `CmsSite`: добавить `settings: CmsSettings`, `warnings: CmsIssue[]`, `anchors: Record<CmsPageId, string[]>`.
- Экспорт `CMS_CSS` сохраняется: `export const CMS_CSS = cmsCss(CMS_SETTINGS_DEFAULT)` (см. 2.2). Тест `style.css === CMS_CSS` остаётся зелёным.

**Окно (`CmsSheet.tsx`):**
- `useState` `siteTitle` и запись в `localStorage` удаляются. Вместо них `const settings = useMemo(() => cmsSettings(doc), [doc])`.
- Текстовые поля редактируются через локальные черновики (`draft`), запись — в `onBlur` и по `Enter` (одна запись в историю на поле, а не на символ): `commit(setCmsSettings(doc, { title: value }), 'cms: название сайта')`. Селекты, чипы, color input пишут сразу.
- Поле «Название сайта» остаётся на вкладке «Сайт» с тем же смыслом; `maxLength={80}`.
- Строка «Файлы: …» и предпросмотр берут `site` из `buildCmsSite(doc, { settings })`.

**Совместимость.** Документ без `cms` → дефолты (тёмная тема, как сейчас). Старый ключ `panel.cms.title` читается один раз при первом открытии окна (и при открытии проекта в редакторе, хелпер `migrateCmsSettings(doc)` в web): если `doc.cms?.title` пуст, а ключ есть — `commit(setCmsSettings(doc, { title }), 'cms: название сайта')`, затем `localStorage.removeItem('panel.cms.title')`. Старые собранные ZIP не затрагиваются. `doc.cms` невидим для остальных инструментов (ни `applyBatch`, ни `normalizePaths`, ни экспорт не трогают неизвестные поля).

---

### 2.2. (P0) Тема, палитра и шрифты

**Зачем.** Сейчас любой сайт — копия редактора. Пользователю нужны как минимум светлая тема и свой акцент (и это то, что видно в каждой секции).

**Данные.** `CmsTheme` (см. 2.1). Пресеты:

| Токен | `tor-dark` (по умолчанию) | `light` |
|---|---|---|
| `--bg` | `#0B0B0B` | `#F6F1E9` |
| `--bg2` | `#111114` | `#FFFFFF` |
| `--card` | `#15151A` | `#FFFFFF` |
| `--field` | `#0E0E12` | `#FFFFFF` |
| `--line` | `#23232B` | `#E4DED3` |
| `--line-strong` | `#3A3A44` | `#C9C1B3` |
| `--line-soft` | `rgba(255,255,255,.07)` | `rgba(20,20,22,.10)` |
| `--text` | `#FFFFFF` | `#141416` |
| `--text-2` | `#D6D6DB` | `#2F2F36` |
| `--muted` | `#A5A5AC` | `#5E5E66` |
| `--accent` | `#EDE82B` | `#C86B33` |
| `--accent-ink` | `#0B0B0B` | `#FFFFFF` |
| `--accent-soft` | `rgba(237,232,43,.10)` | `rgba(200,107,51,.12)` |
| `--hd-bg` | `rgba(11,11,11,.84)` | `rgba(246,241,233,.86)` |
| `--font-head` | `'Unbounded','Manrope',system-ui,Arial,sans-serif` | то же |
| `--font-body` | `'Golos Text',system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif` | то же |

**Ядро (`cms-kit.ts`):**

- `cmsCss(settings: CmsSettings): string` — собирает CSS: строка `:root{...}` из `themeTokens(theme)` + шаблон `CMS_CSS_BODY` без литеральных цветов и со шрифтовыми переменными.
- `themeTokens(theme: CmsTheme): Record<string, string>`: для `preset === 'tor-dark'` с дефолтными цветами возвращает ровно значения таблицы выше (пиксель-в-пиксель как сейчас); для `'light'` — свои; для `'custom'` (или изменённых цветов пресета) — вычисляет: `isDark = luminance(bg) < 0.5`; `bg2 = isDark ? mix(bg,text,.04) : mix(bg,'#FFFFFF',.7)`; `card = isDark ? mix(bg,text,.07) : '#FFFFFF'`; `field = isDark ? mix(bg,text,.02) : mix(bg,text,.03)`; `line = mix(bg,text,.13)`; `lineStrong = mix(bg,text,.28)`; `lineSoft = rgba(text,.07)`; `text2 = mix(bg,text,.84)`; `muted = mix(bg,text,.62)`; `accentInk = luminance(accent) > 0.55 ? '#0B0B0B' : '#FFFFFF'`; `accentSoft = rgba(accent, isDark ? .10 : .12)`; `hdBg = rgba(bg,.84)`. `mix(a,b,t)` — линейный RGB; `rgba` — строка.
- `cmsFontLinks(theme: CmsTheme): string` — прежний `FONT_LINKS` для `unbounded-golos` (включая `preconnect`), `Manrope:wght@600;700;800` для `manrope-golos`, пустая строка если обе стороны `system` (сайт работает офлайн без внешних запросов).
- **Замена литералов в `CMS_CSS_BODY`** (строки `cms-kit.ts` 210–323):
  - `.btn`: `color:#0B0B0B` → `var(--accent-ink)`; `font:…'Golos Text'…` → `var(--font-body)`.
  - `.btn.ghost`: `#3A3A44` → `var(--line-strong)`; `.btn.dark`: `#0B0B0B` → `var(--accent-ink)`, `#FFFFFF` → `var(--text)`.
  - `.hd`: `rgba(11,11,11,.84)` → `var(--hd-bg)`, `rgba(255,255,255,.07)` → `var(--line-soft)`.
  - `.hero`: `rgba(237,232,43,.10)` → `var(--accent-soft)`.
  - `.plan.is-hot`/`.plan.is-hot li:before`/`.plan.is-hot .btn`/`.cta-box`/`.chip`: `#0B0B0B` → `var(--accent-ink)`; `#FFFFFF` → `var(--text)`.
  - `.plan:not(.is-hot) .btn`: `rgba(255,255,255,.22)` → `var(--line-strong)`.
  - `.form input,.form textarea`: `#0E0E12` → `var(--field)`; шрифт → `var(--font-body)`.
  - `.article p`, `.article ul`: `#D6D6DB` → `var(--text-2)`.
  - Все `'Unbounded'` в `font`/`font-family` → `var(--font-head)` (включая `.hd-brand`, `.hs-n`, `.st-n`, `.step b`, `.ft-brand`, `.plan .pp`, `.faq summary`, `.about-nums b`), все `'Golos Text'` → `var(--font-body)` (включая `.ft h4`, `.faq summary:after`); `body` — `font:400 17px/1.6 var(--font-body)`.
  - Внутри `CMS_CSS_BODY` не должно остаться ни одного hex/rgba-литерала (проверяется тестом по регулярке). Литералы в `nodes()` блоков (доска) не трогаем — это макет редактора.
- `pageHtml` получает `fontLinks = cmsFontLinks(settings.theme)` вместо константы и `css = inline ? '<style>\n' + cmsCss(settings) + '\n</style>' : '<link rel="stylesheet" href="style.css" />'`; `style.css` в ZIP — `cmsCss(settings)`.

**Окно (`CmsSheet.tsx`).** Вкладка «Сайт» → карточка «Оформление»:
- Чипы-кнопки «Тёмная» / «Светлая» / «Своя» (`aria-pressed`), клик по пресету пишет `setCmsSettings(doc, { theme: CMS_THEMES[...] })`.
- Поля «Акцент», а в режиме «Своя» ещё «Фон» и «Текст»: `<input type="color">` + соседнее текстовое поле с hex (синхронизированы; ручной ввод проверяется по `#RGB|#RRGGBB`, некорректный не коммитится). Правка любого цвета ставит `preset: 'custom'`.
- Селект «Шрифты»: «Unbounded + Golos Text» (`unbounded-golos`), «Manrope + Golos Text» (`manrope-golos`), «Системные» (`system`).
- Мини-превью карточек блоков (`previewBlockHtml`) собирается с `cmsCss(settings)` и `cmsFontLinks(settings.theme)` — смена темы сразу видна на превью блока (без перезагрузки картинок).

**Совместимость.** Дефолт даёт ту же строку CSS, что `CMS_CSS` сегодня (тест фиксирует равенство). `style.css` старого сайта не меняется; новые поля — надмножество.

---

### 2.3. (P0) Ссылки, якоря и навигация

**Зачем.** Сейчас на лендинге клик по логотипу/«Главная» уходит в несуществующий `#top`; удалённая секция оставляет мёртвый пункт меню; два одинаковых блока дают дубли `id`.

**Ядро:**

- `id="top"` переносится на `<body id="top">` в `pageHtml`; из `page-head` и `article-head` (`cms-blocks-pages.ts`, строки 28 и 144) атрибут `id="top"` убирается. `c.link('home')` на главной → `#top` (теперь валиден), в предпросмотре — переход к началу текущей страницы.
- `CmsBlockDef.anchor?: string` — стабильный базовый якорь секции: `hero`→`'hero'`, `stats`, `features`, `services`, `process`, `cases`, `pricing`, `reviews`, `faq`, `cta`, `contacts` — свои id. Блоки без `anchor` `id` не выводят. В `render` каждый блок пишет `id="' + c.id('services') + '"` вместо литерала.
- `CmsCtx` расширяется:

```ts
export interface CmsCtx {
  page: CmsPageId;
  pages: CmsPageId[];      // собранные страницы (как сейчас)
  menuPages: CmsPageId[];  // pages, отфильтрованные по inMenu !== false
  title: string;
  /** Уникальный id секции на странице: первый — base, второй — base-2, третий — base-3. */
  id(base: string): string;
  /** Есть ли на странице секция с базой base (для меню). */
  has(page: CmsPageId, base: string): boolean;
  /** Ссылка; хеш отбрасывается, если такой секции на целевой странице нет. */
  link(page: CmsPageId, hash?: string): string;
}
```

  Якоря считаются до рендера по `byPage` (проход по `block.anchor`), результат кладётся в `CmsSite.anchors`.
- `headerHtml`: пункт меню строится только если `c.has('home', n.hash)`; иначе `<a>` не выводится (слот `navK` молча опускается). Кнопка «CTA» и бренд: `aria-current="page"`, если цель — текущая страница. `simpleHeader` и `footerHtml` используют `c.menuPages` вместо `c.pages` и тоже ставят `aria-current="page"`.
- `hero.render`: вторая кнопка `c.link('home','cases')` при отсутствии `cases` ведёт на `index.html` (без мёртвого хеша).
- Внешние ссылки (соцсети, см. 2.5): `target="_blank" rel="noopener noreferrer"`; адреса только `https?://`, `mailto:`, `tel:` (защита от `javascript:`).
- `previewify` не меняется: `tel:`, `mailto:`, `#…` он не трогает, а переписывает только `index|about|contacts|article.html`.

**CSS:** `.hd-nav a`/`.ft ul a` — `[aria-current="page"]{color:var(--text);font-weight:600}` (подвал: `color:var(--text)`).

**Окно.** Ничего нового, кроме предупреждений в «Проверке» (2.7). `previewBlockHtml` получает ctx с `id/has/menuPages` (иначе мини-превью упадёт на отсутствующем методе).

**Совместимость.** Старые страницы без `anchor`-полей рендерятся как раньше (сами блоки — в одном пакете); HTML-вывод меняется только там, где чинится баг (`id="top"` на `body`, исчезают дубли `id`, пропадают мёртвые пункты меню).

---

### 2.4. (P1) SEO: язык, title/description, canonical/OG, favicon, sitemap, robots

**Зачем.** Сейчас `meta description` дублирует `title`, языка и адреса нет, фавикона нет. Для сайта «на отдачу клиенту» это нужно сразу.

**Данные:** `CmsSettings.{ title, description, lang, siteUrl, favicon }` и `CmsSettings.pages[id]: { title?, description?, inMenu? }` (см. 2.1).

**Ядро (`cms.ts`):**

- `cmsPageTitle(settings, id)` = `settings.pages[id]?.title?.trim() || cmsPage(id).title` (для меню/подвала/`cmsBuiltPage.title`).
- `<title>`: главная — `siteTitle`; внутренняя — `cmsPageTitle(...) + ' — ' + siteTitle`.
- `<meta name="description">`: `settings.pages[id]?.description || settings.description || siteTitle`; если итог пуст — тег не выводится (не дублируем title).
- `<html lang="{settings.lang}">`; `<meta name="theme-color" content="{theme.bg}">`.
- Если `siteUrl` задан: `<link rel="canonical" href="{siteUrl}/…">`, `og:type=website`, `og:title`, `og:description`, `og:url`, `og:locale` (`ru`→`ru_RU`, `en`→`en_US`, иначе `lang`). URL главной — `{siteUrl}/`, внутренней — `{siteUrl}/{file}`. Без `siteUrl` — ни canonical, ни `og:url`, ни sitemap/robots (файлы и сейчас фиксированы тестом: `['index.html','style.css']`).
- `favicon` (только `data:`): `<link rel="icon" href="{favicon}">`. В ZIP отдельный файл не кладём.
- Файлы при заданном `siteUrl`: `sitemap.xml` (все собранные страницы, без `lastmod` — детерминированно) и `robots.txt` (`User-agent: *`, `Allow: /`, `Sitemap: {siteUrl}/sitemap.xml`). Оба добавляются в `files` после `style.css`.
- `menuPages`: `pageIds.filter(p => settings.pages[p]?.inMenu !== false)`; `sitemap.xml` — по всем `pageIds`.
- Экранирование `esc()` для `title/description/lang/url` — везде (описание и название приходят от пользователя).

**Окно (`CmsSheet.tsx`).** Вкладка «Сайт»:
- Карточка «Сайт»: «Название сайта», «Описание сайта» (textarea, `maxLength={160}`, счётчик «N/160»), «Язык» (select: «Русский (ru)», «English (en)»), «Адрес сайта» (text, placeholder `https://example.by`, подсказка «Для canonical, sitemap.xml и robots.txt»), «Фавикон» (file → FileReader → `data:`; кнопка «Убрать»; подсказка «SVG или PNG до 200 КБ»).
- В каждой секции страницы — `<details>` «Метаданные страницы»: «Название в меню» (placeholder — `cmsPage(id).title`), «Описание страницы» (placeholder — «Как на главной»), чекбокс «Показывать в меню» (по умолчанию включён; у главной не показывается).
- Строка «Файлы:» строится по `site.files` (с `sitemap.xml`, `robots.txt`, когда они есть).

**Совместимость.** Без новых полей — ровно прежний `<head>` (плюс `<body id="top">`); существующие тесты по `files` проходят, т.к. sitemap/robots появляются только с `siteUrl`. Название в меню по умолчанию совпадает с текущим `cmsPage(id).title`.

---

### 2.5. (P1) Единые контакты и соцсети

**Зачем.** Телефон/почта/адрес сейчас в двух блоках (`contacts` и `footer`), соцсетей нет; агент и пользователь вводят одни и те же данные дважды.

**Данные:** `CmsSettings.contacts { phone, email, address, hours }`, `CmsSettings.socials: { label, url }[]` (≤ 8).

**Правило приоритета (детерминированное, покрывается тестом):** для слотов `CONTACT_SLOTS = ['phone','email','addr','hours']` у блоков `footer` и `contacts`:
1. если текст слоя на доске **отличается** от `block.texts[slot]` — берётся текст слоя (ручная правка важнее);
2. иначе, если `settings.contacts[key]` не пуст — берётся значение из настроек;
3. иначе — `block.texts[slot]` (как сейчас).

+ `CONTACT_SLOT_KEY = { phone:'phone', email:'email', addr:'address', hours:'hours' }`.

**Ядро:**
- `gettersOf(block, frame, settings)` (сигнатура в `cms.ts`) реализует правило; `frameSlots` не меняется.
- `insertCmsBlock(doc, blockId, page?, settings?)` — при вставке `contacts`/`footer` подставляет значения настроек в слоты (доска показывает реальный телефон). Старые вызовы с 3 аргументами работают.
- `tel:` — `phone.replace(/[^+0-9]/g,'')`; если цифр нет — телефон выводится текстом без ссылки. `mailto:` — только если email похож на адрес (`/^[^\s@]+@[^\s@]+\.[^\s@]+$/`), иначе текстом.
- **Соцсети** не слотами, а из настроек: `socialsHtml(settings)` в `footerHtml` (после `.ft-desc`) и в `contacts.render` (после `.c-info`): `<div class="soc"><a href="…" target="_blank" rel="noopener noreferrer">Label</a>…</div>`. Пустой список — ничего не выводится. Некорректный url пропускается.
- CSS: `.soc{display:flex;flex-wrap:wrap;gap:10px 18px;margin-top:18px;font-size:14.5px}`, `.soc a{color:var(--muted)}`, `.soc a:hover{color:var(--accent)}`.
- `parseSocialsList(text: string): CmsSocial[]` — для параметра плагина: `'Telegram=https://t.me/x; WhatsApp=https://wa.me/375...'` (разделители `;` или перевод строки, `=` — граница).

**Окно (`CmsSheet.tsx`).** Карточка «Контакты и соцсети»: поля «Телефон» (`inputMode="tel"`), «Почта» (`inputMode="email"`), «Адрес», «Часы работы»; ниже «Соцсети» — строки «Название» + «Ссылка» + ✕, кнопка «Добавить соцсеть» (до 8). Подсказка: «Телефон, почта, адрес и часы подставляются в блоки «Контакты и форма» и «Подвал», пока их не поменяли на доске. Соцсети показываются в подвале и контактах». Пустые поля не перезаписывают тексты по умолчанию.

**Совместимость.** Документы без настроек ведут себя ровно как раньше (слоты с дефолтами). Случай, когда пользователь осознанно стёр слот в пустую строку, — это отличается от `block.texts[slot]`, поэтому пустой слот остаётся пустым (настройка его не «воскрешает»).

---

### 2.6. (P1) Стартовые наборы и «Собрать страницу»

**Зачем.** 12 блоков по одному — долго; при повторной сборке/добавлении получаются дубли. Нужен один клик «полный лендинг» и «сайт из 4 страниц», идемпотентный и не удаляющий уже существующее.

**Ядро:**

```ts
export type CmsTemplateId = 'landing-min' | 'landing-full' | 'site';
export interface CmsTemplate { id: CmsTemplateId; name: string; hint?: string; items: { block: string; page: CmsPageId }[]; }
export const CMS_TEMPLATES: CmsTemplate[];
export function insertCmsTemplate(
  doc: Document,
  id: CmsTemplateId,
  opts?: { page?: CmsPageId; settings?: CmsSettings }
): { doc: Document; added: { block: string; page: CmsPageId }[]; skipped: { block: string; page: CmsPageId }[] };
```

- `landing-min` «Лендинг · короткий»: `hero, services, cases, cta, contacts, footer` (6).
- `landing-full` «Лендинг · полный»: все 12 блоков главной в каноническом порядке.
- `site` «Сайт из 4 страниц»: `landing-full` + «О нас» (`page-head, about-text, team`) + «Контакты» (`page-head, contacts`) + «Статья» (`page-head, article-head, article-body, related`).
- Правила: для каждой пары `(block, page)` — если блок уже есть на этой странице, пара попадает в `skipped`; остальные вставляются в порядке шаблона через `insertCmsBlock(doc, block, page, settings)` (в низ доски, с шагом `CMS_GAP`). `opts.page` ограничивает выборку парами этой страницы (кнопка «Собрать страницу»). Функция чистая, существующие блоки не трогает и не удаляет.

**Окно (`CmsSheet.tsx`).** Карточка «Стартовый набор» на вкладке «Сайт»: три кнопки с подписью количества недостающих блоков: «Лендинг · короткий · +6», «Лендинг · полный · +12», «Сайт из 4 страниц · +21»; если всё на месте — `disabled` и «Уже собрано». Клик: `insertCmsTemplate(doc, id, { settings })`, одной записью в историю (`cms: стартовый набор`), заметка «Добавлено N, пропущено M (уже были)». В шапке каждой страницы — кнопка «Собрать страницу» (тот же шаблон с `page`); для главной её роль играет «Лендинг · полный».

**Совместимость.** Только добавляет блоки; старые документы не меняются, пока не нажата кнопка. Никаких новых типов узлов.

---

### 2.7. (P1) Проверка перед сборкой и предсказуемая сборка

**Зачем.** Сейчас любые ошибки молча уезжают в ZIP: нет первого экрана, дубли подвала, контакты-заглушки, пустые тексты, пустая доска. Плюс при удалённом `hero`/`footer` сборка подставляет в шапку/подвал внутренних страниц **дефолтные** тексты блока (баг «фантомной шапки»).

**Ядро (`cms.ts`):**

```ts
export type CmsIssueLevel = 'error' | 'warn';
export interface CmsIssue { level: CmsIssueLevel; code: string; message: string; page?: CmsPageId; frameId?: string; }
export function cmsAudit(doc: Document, settings?: CmsSettings): CmsIssue[];
```

`CmsBlockDef.required?: string[]` — обязательные слоты: `hero: ['title','sub']`, `cta: ['title','btn']`, `contacts: ['phone','email']`, `footer: ['copy']`, `services/features/process/cases/pricing/reviews/faq: ['title']`, `article-body: ['title']`, `about-text: ['title']`.

| Код | Уровень | Когда | Текст |
|---|---|---|---|
| `empty-board` | error | нет ни одного CMS-фрейма | «На доске нет блоков CMS — сайт будет пустым» |
| `no-hero` | warn | главная без «Первого экрана» | «Нет первого экрана — шапка будет упрощённой» |
| `dup-hero` / `dup-footer` | warn | >1 первого экрана / подвала на главной | «На главной два блока «…» — уберите лишний» |
| `dup-anchor` | warn | два блока с одинаковым `anchor` на странице | «Секции «…» дублируются — второй якорь получит суффикс -2» |
| `empty-slot` | warn | обязательный слот пуст после подстановки | «В блоке «…» пуст текст «…»» |
| `no-contacts` | warn | нет блока контактов на страницах и пусты настройки контактов | «Сайт без телефона и почты» |
| `contacts-placeholder` | warn | в телефоне/почте/адресе остался пример (`000-00-00`, `example.`, `Примерная`) | «Контакты — заглушки из примера» |
| `bad-email` / `bad-phone` / `bad-social` | warn | не проходят проверку формата | «Почта «…» не похожа на адрес» |
| `bad-site-url` / `bad-favicon` | warn | `siteUrl`/`favicon` отброшены нормализацией | «Адрес сайта не принят — canonical и sitemap не будут собраны» |
| `title-long` | warn | `<title>` > 70 или описание > 160 символов | «Заголовок длиннее 70 символов — обрежется в поиске» |
| `empty-page` | warn | страница без блоков | «Страница «О нас» пуста и не попадёт в архив» |

- `buildCmsSite` кладёт `warnings: cmsAudit(doc, settings)` в результат; сборка **не блокируется** ошибками (ZIP всегда валиден).
- **Фантомная шапка/подвал:** `homeHero`/`homeFooter` ищутся только среди реальных фреймов главной; `heroG = homeHero ? gettersOf(heroBlock, homeHero.node, settings) : null`, `footG` — аналогично. Нет `hero` — `simpleHeader(siteTitle, ctx)`; нет `footer` — внутренние страницы остаются без подвала.
- `moveCmsBlock`/`removeCmsBlock` не меняются (порядок и координаты — существующее поведение).

**Окно (`CmsSheet.tsx`).** На вкладке «Сайт» блок «Проверка»: список `site.warnings` (до 6, остальные «ещё N»), `error` — акцент рамки `#c0392b`, `warn` — нейтральный; клик по строке с `page` открывает предпросмотр этой страницы. Если `empty-board` — кнопка «Скачать сайт .zip» `disabled` и под ней подсказка «Сначала вставьте хотя бы один блок». В остальных случаях скачивание работает с предупреждениями.

**Совместимость.** `buildCmsSite` для обычного документа с `hero`/`footer` даёт тот же HTML; меняется только поведение при их отсутствии (теперь без фантомных дефолтов). Поле `warnings` — новое, аддитивное.

---

### 2.8. (P2) Окно CMS: поиск и группы блоков, мобильные

**Зачем.** 18 блоков в четырёх вкладках; на внутренних страницах смешаны «свои» и «общие»; на узком экране настройки сайта станут длинной формой.

**UI (`CmsSheet.tsx`):**
- Над сеткой карточек — поле «Найти блок» (`type="search"`, placeholder «Например, тарифы или отзывы»). Фильтр без учёта регистра по `name + ' ' + hint`. При непустом запросе — результаты по всем страницам, группы-заголовки «Лендинг», «О нас», «Контакты», «Статья», у карточки подпись страницы и кнопка «Вставить» (вставка на ту страницу, для которой блок показан; для блока с несколькими страницами — первая из `pages`, совпадающая с вкладкой, иначе `pages[0]`). Пусто — «Блоки не найдены».
- На вкладках внутренних страниц — два заголовка групп: «Свои блоки страницы» (`b.pages[0] === tab`) и «Общие блоки» (`b.pages.includes(tab)` и `pages[0] !== tab`); на «Лендинге» — один список.
- Вкладка «Сайт»: шапка-сводка «Страниц: N · Блоков: M · Файлов: K»; настройки — сеткой (два поля в ряд на ≥720 px, одна колонка ниже); `input/textarea { min-width: 0; }`, `.cms-page header` переносится (`flex-wrap: wrap`).
- Клавиатура: `role="tab"` + `aria-controls`, `tabIndex` (0 у активной, −1 у остальных); `Esc` — как сейчас; после вставки фокус остаётся на кнопке.

**Совместимость.** Чистый UX поверх тех же данных.

---

## 3. Где хранить настройки сайта: документ, параметры плагина или localStorage

### 3.1. Как сейчас устроены `params/presets` (проверено)

- `Plugin.params?: PluginParam[]` (`packages/core/src/plugins.ts:33`): `id` (слаг `[a-z0-9_]`), `label`, `type: 'text'|'range'|'select'|'toggle'|'color'`, `default`, `hint?`, `placeholder?`, `min/max/step/unit?`, `options?: {value,label}[]`; не больше 24 параметров (`sanitizeParams`).
- `Plugin.presets?: PluginPreset[]`: `{ id, label, hint?, values }`, до 12; `sanitizePresets(raw, params)` отбрасывает неизвестные ключи, приводит типы и клампит `range`.
- `pluginDefaults(p)`, `pluginValues(p, overrides)` — дефолты + проверенные переопределения; `resolvePluginOps(p, overrides)` подставляет `{{id}}` в `ops` (целая строка сохраняет тип, внутри строки — подстрока). `pluginFull` печатает параметры и пресеты.
- **Чего нет:** в `apps/web` нет ни одного потребителя `pluginValues`/`resolvePluginOps` с пользовательскими значениями (в `lib/plugins.ts:151` `resolvePluginOps(plugin, values)` вызывается, но `values` никто не передаёт); `runPluginAction('use')` (`apps/web/src/lib/pluginTool.ts:131`) вызывает `applyPlugin(plugin, doc)` без `values`; в схеме инструмента `plugin` (`packages/core/src/tools.ts:494`) нет аргументов `values`/`preset`; `savePlugin` не принимает `params/presets`. Общего `PluginSheet` в коде пока нет, CMS открывает свое окно из `LibraryScreen`.

### 3.2. Предлагаемый единый подход

**Единственный источник правды — документ: `doc.cms`.** Причины: едет вместе с проектом (IndexedDB «текущий»/локальные проекты, облако, экспорт), откатывается Undo/Redo, сохраняется в бэкапе, и его может писать агент тем же путём, что и окно. `localStorage` — глобальный на устройство и не привязан к проекту.

**Три входа — одна функция:**

| Вход | Что делает |
|---|---|
| Окно `CmsSheet` | `commit(setCmsSettings(doc, patch), 'cms: …')` |
| Агент: `plugin action=use id=plug_cms values={…}` (или `preset=…`) | `applyCmsPlugin(doc, values)`: `setCmsSettings` + `insertCmsTemplate` |
| `buildCmsSite(doc, opts)` | читает `doc.cms`, `opts.settings`/`opts.title` — временное переопределение |

`localStorage` остаётся только для миграции `panel.cms.title` (см. 2.1): прочитали один раз → записали в `doc.cms.title` → удалили ключ. Новых ключей `localStorage` для CMS не заводим.

**Параметры и пресеты `plug_cms`** — это форма ввода для агента (и для будущего общего `PluginSheet`), а не второе хранилище. Их значения маппятся в `CmsSettings` функцией `cmsSettingsFromParams(values): Partial<CmsSettings>`, поэтому расхождения между окном и агентом невозможны.

**Состав `params` в `plugins-data-cms.ts`** (id → поле `CmsSettings`):

| `id` | `label` | `type` | `default` | Куда пишется |
|---|---|---|---|---|
| `template` | Стартовый набор | select (`hero`, `landing-min`, `landing-full`, `site`) | `hero` | не хранится; `insertCmsTemplate` (`hero` = вставить только первый экран) |
| `title` | Название сайта | text | `''` | `title` |
| `description` | Описание сайта | text | `''` | `description` |
| `lang` | Язык | select (`ru`, `en`) | `ru` | `lang` |
| `siteUrl` | Адрес сайта | text | `''` | `siteUrl` |
| `theme` | Тема | select (`tor-dark`, `light`) | `tor-dark` | `theme` = `CMS_THEMES[value]` |
| `accent` | Акцент | color | `''` (пусто = из темы) | `theme.accent` (и `preset:'custom'`, если не совпал с темой) |
| `fonts` | Шрифты | select (`unbounded-golos`, `manrope-golos`, `system`) | `unbounded-golos` | `theme.fontHead/fontBody` |
| `phone`, `email`, `address`, `hours` | Контакты | text | `''` | `contacts.*` |
| `socials` | Соцсети | text | `''` | `socials` через `parseSocialsList` (`Label=URL; …`) |

Итого 14 параметров (< 24). Пустые значения параметров **не перезаписывают** документ (значит «не менять»), кроме явно переданных.

**Пресеты `plug_cms`:**

- `studio-dark` «Студия · тёмная»: `{ title:'Студия', theme:'tor-dark', fonts:'unbounded-golos', template:'landing-full' }`
- `paper-light` «Студия · светлая»: `{ title:'Студия', theme:'light', fonts:'unbounded-golos', template:'landing-full' }`
- `minimal` «Короткий лендинг»: `{ theme:'tor-dark', template:'landing-min' }`

**Новые функции ядра (`cms.ts`):**

```ts
export function cmsSettingsFromParams(values: PluginValues): { settings: Partial<CmsSettings>; template: CmsTemplateId | 'hero' };
export function applyCmsPlugin(
  doc: Document,
  values?: PluginValues
): { doc: Document; summary: string; added: { block: string; page: CmsPageId }[] };
export function parseSocialsList(text: string): CmsSocial[];
```

`applyCmsPlugin`: (1) валидирует `values` (поверх `pluginValues(plug, values)`), (2) `setCmsSettings`, (3) `template === 'hero'` → `insertCmsBlock(doc, 'hero', 'home', settings)`, если первого экрана ещё нет (иначе `skipped`), иначе `insertCmsTemplate`. Саммари: «Добавлено: N блоков (…); Пропущено: M; Настройки: тема light, название «…»».

**Правки обвязки:**
- `packages/core/src/tools.ts`: в аргументы `plugin` добавить `values` (строка JSON, `{"title":"Студия","phone":"+375…"}`) и `preset` (id пресета); обновить `description`.
- `apps/web/src/lib/pluginTool.ts`: разобрать `values` (JSON → объект, ошибка разбора → понятная строка, не падение), `preset` (найти в `plugin.presets`, неизвестный — сообщить), передать в `applyPlugin(plugin, doc, undefined, values)`.
- `apps/web/src/lib/plugins.ts`: `savePlugin` принимает `params`/`presets` и передаёт в `upsertPlugin` (иначе `sanitizeParams` их снова потеряет при правке агентского плагина); `applyPlugin` при `plugin.id === PLUGIN_CMS_ID` вызывает `applyCmsPlugin(doc, values)` вместо `applyBatch`.
- `apps/web/src/components/LibraryScreen.tsx`: при `plug_cms` по-прежнему открывается `CmsSheet`; общий `PluginSheet` для CMS не показывается (явный `if`).
- `ops` плагина: оставить как есть (тест `applyBatch(doc, p.ops)` → 1 фрейм `hero` остаётся зелёным) и подставить `{{title}}` в текст слоя `t:title` — применение плагина без `applyCmsPlugin` станет содержательнее.

**Окно — что меняется:** только запись настроек (2.1–2.5); параметры плагина в окне не дублируем.

**Совместимость:** старый `plugin use plug_cms` без `values` → `applyCmsPlugin(doc, {})` → дефолты не пишутся (пустые значения = «не менять»), вставляется `hero` только если его нет, — то же, что было, с идемпотентностью.

---

## 4. Крайние случаи

| Ситуация | Поведение |
|---|---|
| **Пустая доска, нет CMS-блоков** | `buildCmsSite` не бросает: одна `index.html` (минимальная секция с названием), `style.css`, `empty = ['about','contacts','article']`, `warnings` с `empty-board`. В окне «Скачать сайт .zip» `disabled` с подсказкой. |
| **Одна страница** | Только `index.html`; меню — один пункт «Главная», пункты `navK` без секций скрыты, «Контакты» в шапке → `index.html` (существующее правило `link()`), подвал — только «Главная». В предпросмотре — одна чипса. |
| **Блоки только на внутренней странице (главная пуста)** | Главная собирается минимальной; фантомных шапки/подвала с дефолтными текстами **нет** (фикс 2.7); шапка внутренних — `simpleHeader`. Предупреждение — за пустую главную (нет `hero`). |
| **Удалён `hero`** | Главная без шапки/первого экрана (осознанно); внутренние — `simpleHeader(title, ctx)`; `no-hero`. `#top` работает на всех страницах, т.к. на `body`. |
| **Удалён `footer` с главной** | Внутренние страницы без подвала; `footer` на главной, если он там есть, остаётся своим. |
| **Дубли блоков** | Второй `services` получает `id="services-2"`; меню ведёт на первую; `dup-anchor`. Два `hero`: обе шапки в HTML, `dup-hero`; `footer` — оба, `dup-footer`. |
| **Пустой слот на доске** (`t:title` = `''`) | Текст остаётся пустым (не подменяется дефолтом); `empty-slot`, если слот обязательный. Слот, которого нет вовсе, — дефолт из `block.texts` (как сейчас). |
| **Кириллица и спецсимволы** | Все пользовательские строки (title, description, lang, контакты, подписи соцсетей, слоты) — через `esc()`. `<script>` в названии сайта → `&lt;script&gt;` в `<title>`/`og:title`; кавычки в description — `&quot;`. Имена файлов ASCII; имя ZIP — кириллица разрешена (флаг UTF-8 в `zipStore`), `cmsZipName('')` → `site.zip`. |
| **Длинные тексты** | HTML потоковый: `white-space:pre-line` у многострочных, `clamp()` у заголовков. Добавить `overflow-wrap:anywhere` к `h1,h2,h3,.article p,.quote p,.faq p,.c-info a` (длинные слова/ссылки); на `≤600px` `.btn{white-space:normal;text-align:center;max-width:100%}`, `.srv .price{white-space:normal}`, `.hd-brand{overflow:hidden;text-overflow:ellipsis;max-width:62%}`. `long-slot` в аудите (текст в 2+ раза длиннее примера) — по желанию. |
| **Отсутствие слоёв / переименование** | Слот не найден — дефолт блока; `img:` без слоя — картинка блока (`images`), иначе пустой `src` (как сейчас). Дубль слоёв — первый побеждает (как сейчас). |
| **Повторная сборка** | `buildCmsSite` — чистая функция: `doc` не мутируется, два вызова дают одинаковые `pages[].html` и `style.css`; с `opts.when` одинаков и ZIP байт-в-байт. `insertCmsTemplate` при повторе ничего не добавляет. Миграция `panel.cms.title` идемпотентна. |
| **Повторная вставка блока** | Разрешена (как сейчас, счётчик «Ещё N»); последствия — дубли якорей с суффиксом и предупреждение в аудите. |
| **Мобильные** | 390×844 и 360×740: вкладки скроллятся по горизонтали, сетка карточек 1 колонка (`≤640`), настройки — 1 колонка (`≤720`), `min-width:0` у полей; превью и собранный сайт без горизонтального переполнения; `.hd-nav` скрыто `≤880` (как сейчас), навигация по страницам остаётся в подвале. |
| **Много блоков (50+)** | Сборка и аудит линейны; превью пересобирается по `useMemo([doc, settings, previewPage])`; мини-превью карточек — `loading="lazy"` (как сейчас). |
| **`siteUrl` / favicon невалидны** | Нормализация отбрасывает (пустая строка), `bad-site-url`/`bad-favicon` в аудите; сборка не падает, canonical/sitemap не появляются. |
| **`javascript:` в соцсетях** | Отбрасывается нормализацией (`bad-social`), в HTML не попадает. |
| **Старый проект без `doc.cms` + старый ключ localStorage** | При первом открытии окна (и при загрузке проекта) название переносится в `doc.cms.title`, ключ удаляется. До миграции сайт собирается с названием из слота `brand` (как раньше). |
| **Файл проекта с `doc.cms` из будущей версии** | `normalizeCmsSettings` игнорирует неизвестные поля и не бросает; лишние поля теряются при следующем сохранении. |

---

## 5. Критерии приёмки и тесты

### 5.1. Критерии приёмки

1. Название, описание, язык, адрес, тема, шрифты, контакты и соцсети задаются на вкладке «Сайт», сохраняются в `doc.cms`, переживают перезагрузку и попадают в собранный HTML/ZIP; `localStorage`-ключ `panel.cms.title` больше не создаётся.
2. Светлая тема и свой акцент меняют собранный сайт целиком (все секции, шапка, подвал, формы), а `style.css`/`<style>` не содержит литеральных цветов вне `:root`; тёмная тема по умолчанию визуально не отличается от текущей.
3. На лендинге и внутренних страницах нет мёртвых якорей: `#top` работает, пункт меню без секции не выводится, дублирующиеся секции получают суффикс, `id` в документе уникальны.
4. В собранном сайте: `<html lang>`, уникальные title/description по страницам, canonical/OG/sitemap/robots — при заданном `siteUrl`, favicon — из data URL; без `siteUrl` набор файлов прежний (`index.html…style.css`).
5. Телефон/почта/адрес из настроек подставляются в `contacts` и `footer`, пока слот не поправлен на доске; соцсети выводятся в подвале и контактах с `rel="noopener noreferrer"`.
6. «Стартовый набор» собирает сайт из 4 страниц за один клик, повторный клик ничего не добавляет и не удаляет; «Собрать страницу» работает для каждой вкладки.
7. Блок «Проверка» показывает актуальные предупреждения; при `empty-board` скачивание недоступно; при удалённом `hero`/`footer` сборка не подставляет дефолтные тексты.
8. Агент: `plugin action=use id=plug_cms values={…}` (и `preset=…`) записывает настройки в `doc.cms` и вставляет выбранный набор блоков; повторный вызов идемпотентен.
9. Существующие тесты `packages/core/test/cms.test.ts` и браузерный `/workspace/tools/test_cms.mjs` проходят без правок (кроме добавленных).

### 5.2. Тесты ядра (`packages/core/test/cms-upgrade.test.ts`)

**Настройки**
- `cmsSettings(пустой doc)` → дефолты; `doc.cms` частичный → мёрж; лишние поля и неверные типы отбрасываются.
- `normalizeCmsSettings`: цвета `#abc`/`#AABBCC` приняты, `red`/`#12345` → дефолт; `siteUrl='example.by/'` отброшен / `'https://example.by/'` → `'https://example.by'`; `favicon='https://…'` отброшен; соцсети: `javascript:alert(1)` выброшена, 9-я обрезана; длинные строки обрезаны; `lang='ru-RU'` ок, `'russian'` → `'ru'`.
- `setCmsSettings`: возвращает новый объект (`doc !== next`), исходный `doc` не изменён; повторный вызов с тем же patch идемпотентен.

**Тема**
- `cmsCss(CMS_SETTINGS_DEFAULT)` `toBe(CMS_CSS)`; в теле CSS нет `#[0-9a-fA-F]{3,8}` и `rgba(` (только в `:root`).
- `cmsCss` с `CMS_THEMES.light`: `--bg:#F6F1E9`, `--accent:#C86B33`, `--accent-ink:#FFFFFF`.
- `custom` с `bg:'#FFFFFF', text:'#000000', accent:'#FFFFFF'` → `--accent-ink:#0B0B0B`; `accent:'#000000'` → `--accent-ink:#FFFFFF`.
- `cmsFontLinks`: `unbounded-golos` → есть `Unbounded` и `Golos+Text` и `preconnect`; `manrope-golos` → `Manrope`; `system` → пусто, в HTML нет `fonts.googleapis.com`.

**SEO**
- `<html lang="ru">` по умолчанию, `lang="en"` после настройки.
- `<title>`: главная — название, внутренняя — «О нас — {название}»; `pageMeta.title` меняет и `<title>`, и меню/подвал, и `cmsBuiltPage.title`.
- `meta description`: своя у страницы, иначе общая; пустая — тега нет (и не равен title).
- `siteUrl` задан → canonical, `og:url`, `og:locale=ru_RU`, в `files` есть `sitemap.xml` (все собранные страницы) и `robots.txt` (`Sitemap: …/sitemap.xml`); без `siteUrl` их нет и `files.map(name)` = `['index.html','style.css']`.
- favicon data URL → `<link rel="icon">`; `theme-color` = `--bg`.
- `inMenu:false` → страница есть в `pages`/sitemap, но не в `headerHtml`/`footerHtml`.
- Экранирование: `title:'<b>&'` и description с кавычками не ломают `<head>`.

**Якоря и ссылки**
- В каждой странице ровно один `id="top"` (на `body`), его нет у `page-head`/`article-head`.
- Два `services` → `id="services"` и `id="services-2"`; множество id == число элементов.
- Нет `cases` → в `headerHtml` нет ссылки на `#cases`; `hero`-кнопка ведёт на `index.html`; `c.link('home','nope')` → `index.html`.
- `aria-current="page"` у ссылки на текущую страницу в меню/подвале.
- На контактах `href="tel:+375…"`; телефон без цифр → без `tel:`; битый email → текст без `mailto:`.

**Контакты и соцсети**
- слот-заглушка + `settings.contacts.phone` → в HTML телефон из настроек (в `contacts` и `footer`); слот, поправленный на доске, важнее настроек; слот `''` остаётся пустым.
- `insertCmsBlock(doc, 'contacts', 'contacts', settings)` кладёт телефон в слой `t:phone`.
- соцсети → `<a … target="_blank" rel="noopener noreferrer">` в подвале и контактах; пустой список — нет разметки.
- `parseSocialsList('VK=https://vk.com/x; TG=https://t.me/y')` → 2 записи; мусор пропущен.

**Шаблоны и аудит**
- `insertCmsTemplate(doc,'landing-full')` → 12 блоков; повтор → `added: []`, `skipped` 12; `site` → 4 страницы, `empty: []`; `{ page:'about' }` → только 3 блока «О нас».
- `cmsAudit`: `empty-board` на пустом документе; `no-hero` без hero; `dup-hero`/`dup-footer`; `empty-slot` при `t:title=''`; `contacts-placeholder` на дефолтных контактах; `title-long` при 80-символьном названии; `empty-page` для «О нас» без блоков.
- убрали `hero` с главной → в HTML внутренней страницы нет дефолтного бренда `Студия` из блока-шапки; шапка = `simpleHeader`.

**Плагин и агент**
- `cmsSettingsFromParams({ title:'Студия', phone:'+375…', theme:'light', accent:'#123456', fonts:'system', socials:'TG=https://t.me/x', template:'landing-min' })` → ожидаемые поля; `template` отдельно.
- `applyCmsPlugin(doc, values)`: настройки в `doc.cms`, блоки по шаблону; без `values` — только `hero` и без записи дефолтов; повтор → нет дублей.
- `resolvePluginOps(plug_cms, { title:'X' })` подставляет `X` в `{{title}}`; параметры/пресеты `plug_cms` проходят `sanitizeParams`/`sanitizePresets` (id параметров пресетов совпадают с объявленными).
- `upsertPlugin`/`savePlugin` сохраняют `params/presets`.

**Прочее**
- `buildCmsSite(doc, { when: new Date(2026,11,24) })` дважды → одинаковые `pages`, `files`, байты `zip`; `doc` не изменён (`JSON.stringify` до/после).
- Длинные тексты (300+ символов в `title`, 100-символьное слово) собираются без ошибок; HTML без обрывков тегов.

### 5.3. Браузерный сценарий (`/workspace/tools/test_cms_upgrade.mjs`, Playwright, как `test_cms.mjs`)

1. Библиотека → Плагины → карточка `plug_cms` → открывается `CmsSheet` (общий `PluginSheet` не открылся).
2. Вкладка «Сайт»: ввести название, описание, телефон, почту, `siteUrl`, добавить соцсеть; выбрать «Светлая» и акцент; перезагрузить страницу — значения на месте, `localStorage.getItem('panel.cms.title') === null`.
3. «Стартовый набор» → «Сайт из 4 страниц»: 21 блок, вкладки показывают счётчики, предпросмотр имеет 4 чипсы; повторный клик — кнопка `disabled` / заметка «0 добавлено».
4. Предпросмотр: computed `--bg` у `body` = `rgb(246, 241, 233)`, `--accent` = `rgb(200, 107, 51)`, `<title>` = введённое название; клик по бренду на главной не даёт ошибки и остаётся на месте (`#top` есть).
5. Удалить блок «Услуги» на главной → в предпросмотре в `.hd-nav` нет ссылки `#services`; вернуть блок → пункт вернулся.
6. Вставить второй «Услуги» → в DOM нет дублей `id` (`new Set([...document.querySelectorAll('[id]')].map(e=>e.id)).size === count`).
7. Удалить «Первый экран» → «Проверка» содержит «Нет первого экрана»; предпросмотр внутренней страницы — простая шапка без дефолтного бренда.
8. Поиск «тариф» находит `Тарифы`; вставка из поиска кладёт блок на главную.
9. Скачать ZIP → в архиве `index.html, about.html, contacts.html, article.html, style.css, sitemap.xml, robots.txt`; в `index.html` есть `<html lang="ru"`, `description`, `canonical`, `og:url`, `theme-color`, `<body id="top">`, соцсеть с `rel="noopener noreferrer"`; в `style.css` — `--bg:#F6F1E9`.
10. Мобильный 390×844: вкладка «Сайт» без горизонтального переполнения (`scrollWidth <= clientWidth`), предпросмотр сайта без переполнения, лендинг с 300-символьным заголовком без переполнения.
11. Легаси: предварительно положить `localStorage['panel.cms.title'] = 'Старое'` → открыть окно → `doc.cms.title === 'Старое'` (видно в поле), ключ удалён.
12. Агентский путь проверить юнит-тестом (`runPluginAction('use', { id:'plug_cms', values:'{"title":"Студия","template":"landing-min"}' }, doc)`) — в браузере не требуется.

---

## 6. Риски и что осознанно не делаем

### Риски

- **Визуальный регресс тёмной темы.** Замена литералов токенами может сдвинуть оттенки на 1–2/255, если не закрепить значения. Смягчение: `themeTokens` возвращает для `tor-dark` таблицу литералов, тест `cmsCss(default) === CMS_CSS` и визуальная проверка одного экрана.
- **Google Fonts недоступны** (офлайн, блокировка). Смягчение: системный стек в `--font-head/--font-body`, опция «Системные» без внешних запросов; сайт остаётся читаемым.
- **`doc.cms` в проекте.** Документ растёт на ~1 КБ (favicon data URL — до 200 КБ): favicon ограничен по размеру; при переполнении IndexedDB/облака — отдельный инцидент, не CMS.
- **Смена поведения при отсутствии `hero`/`footer`.** Пользователи, у которых сайт собирался с «фантомной» шапкой, увидят простую шапку — это исправление, но его надо указать в описании версии.
- **Два входа в один `setCmsSettings`.** Параметры агента и окно могут расходиться только в UI-дефолтах; общий маппинг `cmsSettingsFromParams` и тест «пресеты ↔ параметры» закрывают риск.
- **Правки в `savePlugin`/`pluginTool`** затрагивают все плагины: `values` должен оставаться необязательным, ошибка JSON — сообщением, а не исключением; `resolvePluginOps` для плагинов без `params` не меняется (существующий тест).
- **Ссылки на несуществующие секции.** Скрытие пункта меню убирает слот `navK` из вывода — пользователь может не понять, куда делся пункт, пока не увидит подсказку в «Проверке». Сообщение в аудите обязательно.
- **`id` на `body`.** `#top` через `body id` работает во всех браузерах; тест проверяет наличие id ровно один раз.

### Что осознанно не делаем (в этой итерации)

- Drag-and-drop перестановка блоков и мультивыбор в списке на вкладке «Сайт» (↑ ↓ ✕ остаются).
- Произвольные страницы, смена `file`/URL (`about.html`), переименование slug, вложенные разделы и мега-меню.
- Бургер-меню для мобильных (`.hd-nav` скрыто `≤880`; ссылки на страницы есть в подвале) и `prefers-color-scheme` (тема выбирается вручную).
- Настоящий бэкенд формы заявок (остаётся `mailto:` + примечание), политика cookie, аналитика, hreflang и мультиязычный контент.
- Загрузка картинок в ZIP файлами (слоты `img:` остаются как есть — data URL на доске; оптимизация, сжатие, `alt`-тексты и ленивая загрузка изображений — отдельная задача).
- Админка/редактирование сайта «на лету», живой предпросмотр без кнопки, сохранение пользовательских шаблонов в библиотеке, экспорт в отдельный фреймворк (React/Vue/Astro) или CSS-фреймворк (Tailwind).
- Авторазметка контента (AI-тексты для блоков), генерация логотипов и фото — вне CMS-плагина.
- Пересчёт координат блоков разных страниц на доске и автоудаление «дырок» после `removeCmsBlock` (оставляем текущую модель: блоки лежат столбцом, порядок = y).
- Изменение `CMS_CSS` «на лету» в уже сохранённом ZIP: старые архивы не пересобираются.
