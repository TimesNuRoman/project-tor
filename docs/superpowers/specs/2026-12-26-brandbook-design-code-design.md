# Бренд-бук и Дизайн-код — дизайн модулей Project Tor

Дата: 2026-12-26. Статус: к реализации. Среда: /workspace/panel (npm workspaces, TS strict, vitest, React+zustand+Vite).

## 0. Что делаем

Два новых встроенных плагина и ядровых модуля:

1. **«Бренд-бук»** (`plug_brandbook`) — собирает на доске готовый бренд-бук из отдельных листов (обложка + логотип, палитра, типографика, сетка/отступы, компоненты, правила). Настройки хранятся в `doc.brandbook`. Экспорт — автономный HTML для печати/PDF.
2. **«Дизайн-код»** (`plug_design_code`) — система токенов в `doc.designCode` (палитра ролей, шрифты, веса, шкала кеглей, отступы, радиусы, тени). Умеет: собрать токены из доски, привести доску к коду (цвета/шрифты/кегли/веса/радиусы), проверить нарушения (линт, включая контраст WCAG), исправить, экспортировать `tokens.css` и `tokens.json`. Окно со студией токенов и аудитом.

Оба плагина — обычные встроенные плагины с параметрами/пресетами и шагом `{ op:'generate', kind:'brandbook' | 'design_code', … }`, плюс собственные модальные окна в вебе (как у анимации/CMS).

Ограничения проекта: без внешних библиотек в ядре; детерминизм (никаких Math.random/Date.now в алгоритмах — для id узлов использовать `newId('bb'|'dc')` из `./ops`, как это делает generator.ts); вход не мутировать; NaN/±Infinity/битые значения не ломают; светлая тема UI, свои SVG-иконки (`Icon`), без эмодзи в интерфейсе, русские подписи; сабагенты НЕ запускают git/build/деплой и НЕ трогают чужие файлы.

## 1. Ядро: `packages/core/src/brandbook.ts` (исполнитель A)

### 1.1 Типы и данные

```ts
export type BrandStyleId = 'minimal' | 'dark' | 'tech' | 'editorial' | 'warm' | 'bright';
export type BrandFormat = 'a4' | 'slide' | 'square';
export type BrandSection = 'logo' | 'colors' | 'typography' | 'space' | 'components' | 'rules';
export interface BrandColor { role: string; label: string; hex: string; usage: string }
export interface BrandBookSettings {
  brand: string;      // до 60 символов
  tagline: string;    // до 200
  style: BrandStyleId;
  format: BrandFormat;
  colors: BrandColor[];               // 7 ролей в порядке: primary, accent, bg, surface, text, muted, line
  fonts: { heading: string; body: string };   // CSS-стеки (например 'Manrope, system-ui, sans-serif')
  sections: BrandSection[];           // внутренние страницы (кроме обложки), в фиксированном порядке
  version: string;                    // до 16, по умолчанию текущий год не нужен — '1.0'
}
export interface BrandStyle { id: BrandStyleId; label: string; hint: string; colors: BrandColor[]; fonts: { heading: string; body: string } }
export interface BrandFontOption { label: string; css: string }
export interface BrandPage { id: string; title: string; w: number; h: number; background: string; nodes: SceneNode[] }
```

Роли цветов (label | usage):
- primary | Основной цвет | Логотип, кнопки, ключевые акценты
- accent | Дополнительный | Второй акцент, ссылки, метки
- bg | Фон | Основной фон страниц и макетов
- surface | Поверхность | Карточки, поля, панели
- text | Текст | Заголовки и основной текст
- muted | Вторичный текст | Подписи и пояснения
- line | Линии | Границы, разделители, декор

Шрифтовые стеки брать из реально доступных шрифтов проекта (см. `apps/web/src/components/Inspector.tsx` массив FONTS и `apps/web/public/fonts`):
- heading-варианты (`BRAND_FONT_OPTIONS.heading`): Manrope ('Manrope, system-ui, sans-serif'), Unbounded ('Unbounded, system-ui, sans-serif'), Oswald ('Oswald, system-ui, sans-serif'), Playfair Display ('Playfair Display, Georgia, serif'), Yeseva One ('Yeseva One, Georgia, serif'), Russo One ('Russo One, sans-serif'), Golos Text ('Golos Text, system-ui, sans-serif').
- body-варианты (`BRAND_FONT_OPTIONS.body`): Golos Text, Manrope, Inter ('Inter, system-ui, sans-serif'), Oswald, Georgia ('Georgia, serif'), Monospace ('ui-monospace, monospace').
Экспорт: `export const BRAND_FONT_OPTIONS: { heading: BrandFontOption[]; body: BrandFontOption[] }`.

```ts
export const BRAND_STYLES: BrandStyle[];   // 6 стилей
export const BRAND_FORMATS: { id: BrandFormat; label: string; w: number; h: number }[];
// a4: 900×1273 «A4 портрет», slide: 1280×720 «Слайд 16:9», square: 1080×1080 «Квадрат»
export const BRAND_SECTIONS: { id: BrandSection; label: string }[]; // фиксированный порядок: logo, colors, typography, space, components, rules
export const BRAND_SHEET_PREFIX = 'Бренд-бук · ';
export function brandStyle(id?: string): BrandStyle;
```

Стили (label | hint | colors | fonts). Цвета: primary, accent, bg, surface, text, muted, line:
1. minimal «Минимализм» — «Белый фон, чёрный текст, один тёплый акцент» — primary #111111, accent #E4572E, bg #FFFFFF, surface #F5F5F7, text #111111, muted #6B6B76, line #E6E6EA; heading Manrope, body Golos Text.
2. dark «Тёмный премиум» — «Глубокий тёмный фон и золото» — primary #D6B26F, accent #F2F0EB, bg #0F1115, surface #1A1D24, text #F2F0EB, muted #9A9488, line #2A2E38; heading Playfair Display, body Golos Text.
3. tech «Техно» — «Тёмная тема, кислотный акцент и синий» — primary #EDE82B, accent #3B6EF5, bg #0B0D10, surface #14171D, text #F4F6FA, muted #8E94A3, line #232833; heading Unbounded, body Golos Text.
4. editorial «Редакционный» — «Тёплая бумага, терракота, крупная типографика» — primary #C86B33, accent #1C1C1E, bg #F6F1E9, surface #FFFFFF, text #1C1A17, muted #7A6F63, line #E2D8C8; heading Oswald, body Golos Text.
5. warm «Тёплый» — «Мягкий светлый фон и оранжевый акцент» — primary #E4572E, accent #2E7D6B, bg #FBF7F0, surface #FFFFFF, text #2E282A, muted #8A7B70, line #EDE2D2; heading Yeseva One, body Golos Text.
6. bright «Яркий» — «Чистый белый, синий и коралловый» — primary #1C40FF, accent #FF6B4A, bg #FFFFFF, surface #F4F6FB, text #101322, muted #667085, line #E4E7EC; heading Russo One, body Golos Text.

### 1.2 Функции

```ts
export function normalizeColorHex(v: unknown): string | null;  // '#rgb'/'#rrggbb' → '#rrggbb' lower; иначе null
export function brandBookDefaults(doc?: Document): BrandBookSettings;
export function normalizeBrandBook(raw: unknown, doc?: Document): BrandBookSettings;
export function brandBookPages(settings: BrandBookSettings, opts?: { logo?: SceneNode[] }): BrandPage[];
export function applyBrandBook(doc: Document, opts?: Partial<BrandBookSettings> & { logoIds?: string[] }): { doc: Document; pages: string[]; log: string[] };
export function applyBrandBookStep(doc: Document, step: Record<string, unknown>, ids?: string[]): { doc: Document; log: string[] };
export function brandBookHtml(doc: Document, opts?: { settings?: Partial<BrandBookSettings>; logoIds?: string[]; title?: string }): string;
```

- `brandBookDefaults(doc?)`: базовый стиль minimal; `brand` = `doc?.cms?.title?.trim()` (до 60) или ''; tagline ''; format 'a4'; version '1.0'; sections = все 6. Если у `doc?.designCode` есть цвета/шрифты — подставить из него: accent→primary, accent2→accent, bg→bg, surface→surface, text→text, muted→muted, line→line; fonts.heading/body из кода.
- `normalizeBrandBook(raw, doc?)`: дефолты → наложить валидные поля raw: brand/tagline обрезать/трим; style из списка; format из списка; colors — массив, для каждой из 7 ролей взять hex оттуда (валидный), иначе из стиля; fonts.heading/body — непустая строка ≤ 120, иначе из стиля; sections — отфильтрованные известные, без дублей, в порядке BRAND_SECTIONS; если пусто → все 6; version ≤16 или '1.0'. Не мутировать raw.
- `brandBookPages(settings, opts?)`: возвращает страницы в порядке: cover («Обложка»), затем по sections в порядке BRAND_SECTIONS: logo «Логотип и знак», colors «Палитра», typography «Типографика», space «Сетка и отступы», components «Компоненты», rules «Правила и тон». `id`: 'cover' | 'logo' | 'colors' | 'typography' | 'space' | 'components' | 'rules'. Размер w/h из формата, background = colors.bg.
- `applyBrandBook`: см. 1.4.
- `applyBrandBookStep(doc, step, ids)`: читает из step: brand, tagline, style, format, color_primary, color_accent, color_bg, color_surface, color_text, color_muted, color_line (пустая строка = из стиля), font_heading, font_body (значение 'auto' = из стиля; иначе CSS-стек), logo ('none' — без логотипа; иначе если ids непусты — logoIds = ids), parts_logo, parts_colors, parts_type, parts_space, parts_components, parts_rules (boolean или 'true'/'false'; undefined → true). Возвращает `{doc, log}`.
- `brandBookHtml(doc, opts?)`: settings = normalizeBrandBook({...doc.brandbook, ...opts?.settings}, doc); logoNodes из opts.logoIds; pages = brandBookPages(settings, {logo}); для каждой страницы — `exportSvg({ version: 1, size: {w,h}, background, nodes } as Document)` (импорт `exportSvg` из './export/svg'); HTML5-документ: `<title>` = opts.title или `${brand} — бренд-бук` (экранировать!), CSS: body margin 0, background #E9E9EE, `.bb-page{width:min(100%, ${w}px); aspect-ratio: ${w} / ${h}; margin:24px auto; box-shadow:0 12px 40px rgba(0,0,0,.14); overflow:hidden; background:${bg}; break-after:page}`, `.bb-page svg{display:block;width:100%;height:100%}`, `@media print{body{background:#fff}.bb-page{margin:0;box-shadow:none;break-after:page}}`; каждая страница — `<section class="bb-page" data-page="${id}">${svg}</section>`. Никаких внешних ссылок.

### 1.3 Вёрстка страниц бренд-бука (важно — должно выглядеть профессионально)

Все страницы строятся параметрически от W×H формата (a4 900×1273, slide 1280×720, square 1080×1080) — контент обязан помещаться и не налезать на края для ВСЕХ трёх форматов. Приём: `u = Math.min(W/900, H/1273)` — масштаб типографики и отступов; `M = Math.round(W*0.07)` — поле; `C = W - 2*M` — ширина контента; вертикальная раскладка потоком (курсор y, каждый блок добавляет свою высоту + gap). Шрифты: заголовки — `fonts.heading`, тексты — `fonts.body`; цвета — из settings.colors (`bg`, `surface`, `text`, `muted`, `line`, `primary`, `accent`). Контрастный цвет поверх плашки: `textOn(hex)` возвращает '#FFFFFF' или '#111111' по яркости фона (формула luminанса sRGB). Узлы: rect, ellipse, line, path, text (без polygon/star/контейнеров/картинок, без dash — exportSvg их не рисует). Обязательные поля BaseNode: id (newId('bb')), type, name, x, y, w, h (числа ≥ 0, конечные), rotation: 0, opacity: 1, visible: true, locked: false, radius, fill, stroke, strokeWidth. TextNode дополнительно: text, fontSize, fontWeight, fontFamily, align ('left'|'center'|'right'), lineHeight; можно letterSpacing. Текстовые блоки не должны вылезать за поле: считается ширина ≈ 0.55 × fontSize × длина символов (для оценок), переносы — через '\n' в самом тексте. Все id уникальны внутри страницы (newId гарантирует глобально).

Общий каркас внутренних страниц: сверху мелкая шапка слева «БРЕНД-БУК · <BRAND заглавными>» (body 12u, muted, letterSpacing 1.2), справа — название раздела (body 12u, muted); под ними линия (rect h=1, fill line, x=M, w=C); заголовок страницы (heading, 48u, вес 800, fill text) на y ≈ M+34u; внизу слева «<BRAND> · версия <version>» и справа номер страницы «02» (body 11u, muted). Рабочая область между заголовком и подвалом.

Страницы:
1. **cover**: фон bg. Вверху слева логотип-монограмма: rounded rect 76u×76u fill primary, поверх — инициалы (1–2 буквы из первых букв слов brand, заглавными; heading, 30u, вес 800, textOn(primary), align center); рядом слово «БРЕНД-БУК» (body 13u, muted, letterSpacing 1.5). Если передан logo (opts.logo непустой) — вместо монограммы блок логотипа: клонированные узлы, вписанные в область шириной ~C и высотой ~34% H по центру по горизонтали (см. cloneLogo). В нижней половине: brand (heading, ~96u, вес 800/900, fill text, максимум 2 строки через '\n' если длинный — разбить по словам при необходимости; ширина C), ниже tagline (body, 22u, fill muted, ширина C, lh 1.35). Декоративный акцент: большой круг (ellipse fill accent, диаметр ~38% W) прижатый к правому верхнему углу, частично за краем холста (x = W - d*0.62, y = -d*0.28) — на тёмных и светлых фонах выглядит хорошо; под текстом слева внизу — линия (fill line) и подпись «Версия <version>» (body 13u muted).
2. **logo** «Логотип и знак»: блок 1 — «Основной логотип»: карточка surface (rounded rect, radius 24u) на всю ширину C, внутри по центру логотип (если есть — клонированные узлы, вписанные в 70% ширины и 55% высоты карточки) либо монограмма+название (rounded rect 96u fill primary + буквы, справа brand текстом heading 44u, вес 800, fill text). Блок 2 — «Охранное поле»: та же карточка поменьше (высота ~150u) с логотипом/монограммой внутри пунктирной рамки, вокруг подписи «×» (body 12u muted) по сторонам; подпись «Минимальное охранное поле — половина высоты знака» (body 13u muted). Блок 3 — «Минимальный размер»: ряд из 3 монограмм/уменьшенных копий (64u, 40u, 24u) с подписями «64 px», «40 px», «24 px» и текстом «Не меньше 24 px по высоте». Блок 4 — «Так нельзя»: 4 плитки surface в ряд (ширина (C - 3*g)/4, высота ~120u, radius 16u) с демо-искажением (растянутая монограмма, наклон rotation: 16, залитая accent без контраста, разноцветные полосы) и крестом из двух line (stroke accent или #E5484D, strokeWidth 4u) поверх; подписи: «Не растягивать», «Не наклонять», «Не менять цвет», «Не на пёстром фоне».
3. **colors** «Палитра»: 7 карточек-свотчей в сетке 2 колонки (ширина (C-g)/2): каждая — rounded rect (высота 128u) fill = цвет, radius 20u; внутри слева внизу label роли (body 15u, вес 700, textOn(цвет)) и hex заглавными (body 13u, textOn(цвет) с прозрачностью нельзя — просто textOn); под карточкой (вне неё) usage-подпись (body 12.5u, muted). Порядок: primary, accent, bg, surface, text, muted, line. Дополнительно: блок «Контраст»: три строки-примера текста text/muted на bg? Достаточно свотчей и строки-примечания «Цвета используются только из этой палитры».
4. **typography** «Типографика»: карточка surface с крупным образцом «Аа Бб Вв» (heading, 84u, вес 800, fill text) и подписью «Заголовочный шрифт: <первое имя стека> · <вес 800>»; карточка surface с образцом абзаца (body, 17u, fill text, lh 1.55, 2–3 строки текста «Съешь ещё этих мягких французских булок, да выпей чаю. Бренд говорит с аудиторией спокойно и по делу.») и подписью «Текстовый шрифт: <имя> · <вес 400>»; ниже шкала из 6 строк: образец + справа спецификация (body 12u muted, align right): H1 — «Заголовок первого уровня» (heading 40u, 800), H2 — «Заголовок второго уровня» (heading 28u, 700), H3 — «Заголовок третьего уровня» (heading 22u, 700), Lead — «Лид-абзац: коротко о главном» (body 19u, 500), Body — «Основной текст и описания» (body 16u, 400), Caption — «Подписи и сноски» (body 13u, 500, muted); спецификации: «40 / 1.1», «28 / 1.15», «22 / 1.2», «19 / 1.45», «16 / 1.5», «13 / 1.4» (после «/» — интерлиньяж).
5. **space** «Сетка и отступы»: блок «Шаг 8 px» — ряд квадратов 8,16,24,32,48,64,96 (fill primary, radius = min(8, size/2)), под каждым подпись размера (body 12u muted); блок «Радиусы скругления» — 5 прямоугольников (C-ширина/5 − gap, высота 64u, fill surface, stroke line, strokeWidth 1.5, radius 0, 8, 16, 24, 999 (последний — «pill»)) с подписями r=0, r=8, r=16, r=24, r=999/2; блок «Сетка 12 колонок» — 12 вертикальных rect (высота 96u, fill primary с opacity 0.14? opacity применяется ко всему узлу — использовать 8-значный hex '#rrggbb24'), ширина колонки = (C − 11*gut)/(12), gutter 8u, radius 4u; подпись «12 колонок · желоб 24 px · поле 64 px» (адаптировать под W: поле = M); блок «Тени» — 3 карточки surface (radius 16u, высота 72u) с `shadow` ('0 8px 24px rgba(16,18,24,0.08)', '0 16px 40px rgba(16,18,24,0.16)', '4px 4px 0 rgba(11,11,11,0.9)') и подписями «Карточка», «Всплывающая», «Жёсткая».
6. **components** «Компоненты»: карточка surface (rounded rect, radius 24u, shadow '0 8px 24px rgba(16,18,24,0.08)') во всю ширину C, внутри потоком:
   - ряд кнопок: «Основная кнопка» — rounded rect (radius 999, fill primary, h 48u, w по тексту ~190u), текст textOn(primary) 15u вес 600 по центру; «Вторичная» — rounded rect fill 'transparent' stroke text, текст text fill text; «Ссылка →» — просто текст accent 15u вес 600;
   - поле ввода: подпись «Поле ввода» (body 12u muted) + rounded rect (w 320u, h 46u, fill bg, stroke line, radius 12u) с текстом-плейсхолдером «Введите имя» (body 14u muted, отступ 14u слева, по вертикали по центру);
   - чип: rounded rect (radius 999, fill bg, stroke line, h 32u, w 112u) с текстом «Чип» (body 13u, вес 600);
   - переключатель: pill (w 48u, h 28u, radius 999, fill primary) + круг (ellipse 20u, fill bg? textOn(primary)) у правого края + подпись «Включено» (body 13u);
   - чекбокс: rounded rect 20u×20u radius 6u fill primary + галочка из двух line (textOn(primary), strokeWidth 2.5, strokeLinecap не важен) + подпись «Согласен с условиями» (body 13u).
7. **rules** «Правила и тон»: две колонки (по (C-g)/2): «Говорим» — 4 пункта (body 15u, fill text, lh 1.4), слева от каждого акцентная точка (ellipse 8u fill primary); «Не говорим» — 4 пункта (fill muted, точки fill line): тексты-пары например «Ясно и по делу» / «Воды и общих слов»; «Помогаем выбрать» / «Давим и торопим»; «Уважаем время» / «Растягиваем текст»; «Говорим о пользе» / «Хвалим себя». Ниже — три карточки «Три правила» (в ряд по ширине C/3 − gap, fill surface, radius 20u, высота ~150u): номер «01/02/03» (heading 26u, fill primary), заголовок (heading 17u, вес 700, fill text), пояснение (body 12.5u, muted, lh 1.4): «Цвета — только из палитры» / «Два шрифта и чистая шкала» / «Воздух и шаг 8 px» с короткими пояснениями. Внизу — строка «Этот бренд-бук собран в Project Tor · версия <version>» (body 12u muted).

Важно: любая страница должна умещаться в свои w×h и на однотонном фоне: суммарная высота блоков ≤ H − M − подвал (проверить в тестах: все узлы страницы имеют x ≥ 0, y ≥ 0, x+w ≤ page.w + 1, y+h ≤ page.h + 1 — кроме декоративного круга обложки, который выходит за край намеренно: для него допускается выход). Не допускать пересечения текстов между блоками (ориентироваться на cursorY).

Хелперы внутри модуля: `rect(...)`, `ellipse(...)`, `line(...)`, `text(...)`, `luminance(hex)`, `textOn(hex)`, `splitLines(text, maxChars)` для переносов, `cloneLogo(nodes, dx, dy, scale?)` (глубокая копия с новыми id, без `anim`/`cms`/`layerId`, с масштабированием x/y/w/h, fontSize, strokeWidth, radius, letterSpacing), `boundsOf(nodes)` (своя или nodeBounds из './geometry').

### 1.4 applyBrandBook

```ts
applyBrandBook(doc, opts?) -> { doc, pages: string[], log: string[] }
```
1. settings = normalizeBrandBook({ ...doc.brandbook, ...opts }, doc) (поля из opts накладываются на doc.brandbook).
2. logoNodes: если opts.logoIds?.length — найти узлы по id рекурсивно (findNode), взять их копию (без мутации) для `brandBookPages(settings, { logo }). Если ничего не нашли — без логотипа.
3. pages = brandBookPages(settings, { logo }).
4. Листы: `const synced = syncActiveSheet(ensureSheets(doc))` (импорт из './sheets'); дальше работаем с копиями:
   - если активный лист имеет имя с префиксом BRAND_SHEET_PREFIX — переключить активность на первый лист БЕЗ префикса (если он есть), иначе активным станет новая обложка;
   - убрать из `sheets` все листы с именем, начинающимся с BRAND_SHEET_PREFIX (повторная сборка заменяет бренд-бук, а не плодит дубли);
   - для каждой страницы создать Sheet: id — следующий свободный `sheet_N` (N = sheets.length+1, увеличивать пока id занят — как в addSheet), name = BRAND_SHEET_PREFIX + page.title, w/h/background/nodes страницы;
   - активным сделать лист обложки: `activeSheetId = coverSheet.id`, `nodes = coverSheet.nodes`, `size = {w: cover.w, h: cover.h}`, `background = cover.background`;
   - `brandbook: settings`.
5. log: [`Бренд-бук «${settings.brand || 'Бренд'}»: ${pages.length} стр. — ${pages.map(p => p.title).join(', ')}`]. `pages` — id страниц.
Не мутировать вход; вернуть новый doc.

### 1.5 Плагин `packages/core/src/plugins-data-brandbook.ts` (исполнитель A)

`export const BRANDBOOK_PLUGINS: Plugin[]` — один плагин:
- id 'plug_brandbook', name 'Бренд-бук', icon { kind:'emoji', value:'📘' }, author 'builtin', version 1, changelog [], createdAt/updatedAt 1700000000000.
- description: 'Собирает готовый бренд-бук отдельными листами: обложка, логотип и охранное поле, палитра, типографика, сетка и отступы, компоненты, правила и тон. Цвета и шрифты берутся из стиля, дизайн-кода или доски; выделенный логотип попадает на страницы. Экспорт — автономный HTML для печати.'
- when: 'бренд-бук, гайдлайн, фирменный стиль, палитра и шрифты, логотип, правила бренда, брендбук для клиента, презентация стиля'
- tags: ['бренд-бук', 'брендбук', 'стиль', 'гайдлайн', 'генератор']
- sheetHint: 'Бренд-бук создаётся отдельными листами (обложка + выбранные разделы). Окно с превью, палитрой и экспортом — в Библиотеке → Плагины → «Бренд-бук».'
- finish: 'Открой окно «Бренд-бук»: настрой палитру и шрифты, при необходимости выдели логотип на доске и скачай HTML для печати.'
- params (20, все обязательны по схеме; id строго такие):
  1. brand text default '' placeholder 'Название бренда' hint 'Пусто — возьмётся название сайта из CMS или «Бренд»'
  2. tagline text default '' placeholder 'Слоган или короткое позиционирование'
  3. style select default 'minimal' options 6 стилей (value=id, label=label), label 'Стиль', hint 'Цвета и шрифты стиля; можно переопределить ниже'
  4. format select default 'a4' options [{a4,'A4 портрет'},{slide,'Слайд 16:9'},{square,'Квадрат'}], label 'Формат страниц'
  5. color_primary color default '' placeholder '#111111', label 'Основной цвет'
  6. color_accent color default '' placeholder '#E4572E', label 'Дополнительный цвет'
  7. color_bg color default '' placeholder '#FFFFFF', label 'Фон'
  8. color_surface color default '' placeholder '#F5F5F7', label 'Поверхность'
  9. color_text color default '' placeholder '#111111', label 'Текст'
  10. color_muted color default '' placeholder '#6B6B76', label 'Вторичный текст'
  11. color_line color default '' placeholder '#E6E6EA', label 'Линии'
  12. font_heading select default 'auto' options [{auto,'Из стиля'}, ...BRAND_FONT_OPTIONS.heading (value=css, label=label)], label 'Заголовочный шрифт'
  13. font_body select default 'auto' options [{auto,'Из стиля'}, ...BRAND_FONT_OPTIONS.body], label 'Текстовый шрифт'
  14. logo select default 'auto' options [{auto,'Выделенный объект, иначе монограмма'},{none,'Без логотипа — только название'}], label 'Логотип'
  15. parts_logo toggle default true label 'Страница «Логотип и знак»'
  16. parts_colors toggle default true label 'Страница «Палитра»'
  17. parts_type toggle default true label 'Страница «Типографика»'
  18. parts_space toggle default true label 'Страница «Сетка и отступы»'
  19. parts_components toggle default true label 'Страница «Компоненты»'
  20. parts_rules toggle default true label 'Страница «Правила и тон»'
- presets — 5 (id | label | values): minimal «Минимализм», dark «Тёмный премиум», tech «Техно», editorial «Редакционный», bright «Яркий». values: все 20 полей кроме brand/tagline/logo (их не включать: brand:'', tagline:'', logo:'auto' тоже можно не включать; остальные: style, format:'a4', colors '', fonts 'auto', все parts true). Т.е. values = { style: id, format: 'a4', color_primary:'', color_accent:'', color_bg:'', color_surface:'', color_text:'', color_muted:'', color_line:'', font_heading:'auto', font_body:'auto', parts_logo:true, parts_colors:true, parts_type:true, parts_space:true, parts_components:true, parts_rules:true }.
- ops: [{ op:'generate', kind:'brandbook', brand:'{{brand}}', tagline:'{{tagline}}', style:'{{style}}', format:'{{format}}', color_primary:'{{color_primary}}', color_accent:'{{color_accent}}', color_bg:'{{color_bg}}', color_surface:'{{color_surface}}', color_text:'{{color_text}}', color_muted:'{{color_muted}}', color_line:'{{color_line}}', font_heading:'{{font_heading}}', font_body:'{{font_body}}', logo:'{{logo}}', parts_logo:'{{parts_logo}}', parts_colors:'{{parts_colors}}', parts_type:'{{parts_type}}', parts_space:'{{parts_space}}', parts_components:'{{parts_components}}', parts_rules:'{{parts_rules}}' }]

### 1.6 Тесты `packages/core/test/brandbook.test.ts` (исполнитель A)
30+ проверок: normalizeColorHex; brandBookDefaults (пустой doc → minimal; doc.cms.title → brand; doc.designCode → цвета/шрифты); normalizeBrandBook (мусор/NaN/неизвестный стиль/формат/лишние секции/дубли/пустые секции → все; hex 3-значный; шрифты-заглушки); brandBookPages для каждого формата и набора секций (количество страниц, размеры, фон = bg, id/порядок); валидность всех узлов (конечные числа, w/h ≥ 0, x ≥ 0, y ≥ 0, внутри страницы кроме декоративного круга обложки, уникальные id, у текстовых есть text/fontSize/fontFamily, fill — валидный hex/'transparent'); наличие ключевых текстов ('БРЕНД-БУК', brand, tagline, «Палитра», «Типографика», hex цветов); логотип: brandBookPages с logo-узлами использует их (координаты внутри страницы), клоны не ссылаются на исходные id; applyBrandBook: создаёт листы с префиксом, активный лист = обложка и doc.nodes совпадает с её узлами, старые листы пользователя сохранены, повторный apply заменяет листы бренд-бука (количество листов не растёт), doc.brandbook обновлён; applyBrandBook: активный лист был листом бренд-бука → корректно переключается; applyBrandBookStep: части (parts_* false) убирают страницы, цвета из step переопределяют, font_heading='auto' → из стиля, logo='none' игнорирует ids, ids учитываются при logo='auto'; brandBookHtml: doctype, экранирование <script> в brand, число `<section class="bb-page"` = числу страниц, встроенные svg; плагин: sanitizeParams сохраняет 20 параметров, sanitizePresets — 5 пресетов, resolvePluginOps с preset 'tech' → op generate kind 'brandbook', style 'tech', булевы parts — boolean, числа/строки корректны.

## 2. Ядро: `packages/core/src/designCode.ts` (исполнитель B)

### 2.1 Типы и данные

```ts
export interface CodeColor { id: string; label: string; hex: string; usage: string }
export interface CodeShadow { label: string; css: string }
export interface DesignCode {
  name: string;
  colors: CodeColor[];                 // 7 ролей в порядке: bg, surface, text, muted, line, accent, accent2
  fonts: { heading: string; body: string };
  weights: { heading: number; body: number };
  typeScale: number[];                 // [12,14,16,20,24,32,40,48,64]
  spacing: number[];                   // [4,8,12,16,24,32,48,64]
  radii: number[];                     // [0,8,16,24,999]
  shadows: CodeShadow[];
}
export const DESIGN_CODE_ROLES: CodeColor[];  // 7 ролей-шаблонов (label/usage, hex-заглушки)
```
Роли (id | label | usage):
- bg | Фон страницы | Основной фон макетов и страниц
- surface | Карточки и панели | Поверхности, поля, подложки
- text | Основной текст | Заголовки и текст
- muted | Вторичный текст | Подписи, пояснения, плейсхолдеры
- line | Границы | Разделители, рамки, линии
- accent | Акцент | Кнопки, ссылки, главные акценты
- accent2 | Второй акцент | Метки, бейджи, выделение

`DESIGN_CODE_PRESETS: { id: string; label: string; hint: string; code: DesignCode }[]` — 6 пресетов:
1. strict «Строгий минимализм» — bg #FFFFFF, surface #F5F5F7, text #0B0B0B, muted #6B6B76, line #E4E4EA, accent #1C40FF, accent2 #EDE82B; heading 'Manrope, system-ui, sans-serif' (800), body 'Golos Text, system-ui, sans-serif' (400); typeScale [12,14,16,20,24,32,40,48,64]; spacing [4,8,12,16,24,32,48,64]; radii [0,8,16,24,999]; shadows [{Карточка,'0 8px 24px rgba(16,18,24,0.08)'},{Всплывающая,'0 16px 40px rgba(16,18,24,0.16)'},{Жёсткая,'4px 4px 0 rgba(11,11,11,0.9)'}].
2. warm «Тёплый редакционный» — bg #F6F1E9, surface #FFFFFF, text #1C1A17, muted #7A6F63, line #E2D8C8, accent #C86B33, accent2 #1C1C1E; heading 'Playfair Display, Georgia, serif' 800, body 'Golos Text, system-ui, sans-serif' 400; typeScale [13,15,17,20,26,34,44,56]; spacing [4,8,12,16,24,32,48,64]; radii [0,4,12,20,999]; shadows [{Карточка,'0 6px 20px rgba(60,40,20,0.10)'},{Всплывающая,'0 18px 44px rgba(60,40,20,0.18)'},{Жёсткая,'3px 3px 0 rgba(28,26,23,0.85)'}].
3. tech «Тёмное техно» — bg #0B0D10, surface #14171D, text #F4F6FA, muted #8E94A3, line #232833, accent #EDE82B, accent2 #3B6EF5; heading 'Unbounded, system-ui, sans-serif' 800, body 'Golos Text, system-ui, sans-serif' 400; typeScale [12,14,16,20,24,32,44,56,72]; spacing [4,8,12,16,24,32,48,64]; radii [0,10,18,28,999]; shadows [{Карточка,'0 8px 28px rgba(0,0,0,0.45)'},{Всплывающая,'0 20px 60px rgba(0,0,0,0.55)'},{Неон,'0 0 32px rgba(237,232,43,0.35)'}].
4. pastel «Мягкий пастельный» — bg #FDF6F8, surface #FFFFFF, text #2E282A, muted #8A7B80, line #F1DDE3, accent #FF6B8A, accent2 #6B7CFF; heading 'Manrope, system-ui, sans-serif' 800, body 'Golos Text, system-ui, sans-serif' 400; typeScale [12,14,16,20,24,32,40,52]; spacing [4,8,12,16,24,32,48,64]; radii [0,12,20,28,999]; shadows [{Карточка,'0 10px 28px rgba(180,90,120,0.14)'},{Всплывающая,'0 18px 44px rgba(180,90,120,0.22)'},{Жёсткая,'4px 4px 0 rgba(46,40,42,0.85)'}].
5. contrast «Чёрно-белый контраст» — bg #FFFFFF, surface #F2F2F2, text #000000, muted #555555, line #D4D4D4, accent #FF4D2E, accent2 #111111; heading 'Oswald, system-ui, sans-serif' 700, body 'Golos Text, system-ui, sans-serif' 500; typeScale [12,14,16,20,26,34,44,60]; spacing [4,8,12,16,24,32,48,64]; radii [0,4,12,24,999]; shadows [{Карточка,'0 4px 0 rgba(0,0,0,0.14)'},{Всплывающая,'8px 8px 0 rgba(0,0,0,0.9)'},{Жёсткая,'4px 4px 0 #000000'}].
6. premium «Премиум» — bg #0F1115, surface #1A1D24, text #F2F0EB, muted #9A9488, line #2A2E38, accent #D6B26F, accent2 #F2F0EB; heading 'Yeseva One, Georgia, serif' 400? — для заголовков с засечками вес 400 (Yeseva One имеет только 400); body 'Golos Text, system-ui, sans-serif' 400; typeScale [12,14,16,20,24,32,42,54]; spacing [4,8,12,16,24,32,48,64]; radii [0,6,14,24,999]; shadows [{Карточка,'0 10px 30px rgba(0,0,0,0.5)'},{Всплывающая,'0 22px 60px rgba(0,0,0,0.6)'},{Золотая,'0 0 28px rgba(214,178,111,0.35)'}].

```ts
export const DESIGN_CODE_FONT_OPTIONS: { heading: { label: string; css: string }[]; body: { label: string; css: string }[] };
// тот же список, что BRAND_FONT_OPTIONS (Manrope, Unbounded, Oswald, Playfair Display, Yeseva One, Russo One, Golos Text — заголовки; Golos Text, Manrope, Inter, Oswald, Georgia, Monospace — тексты)
export const DESIGN_CODE_WEIGHTS: { value: number; label: string }[]; // [{400,'Regular 400'},{500,'Medium 500'},{600,'Semibold 600'},{700,'Bold 700'},{800,'ExtraBold 800'},{900,'Black 900'}]
```

### 2.2 Функции

```ts
export function normalizeColorHex(v: unknown): string | null;
export function colorDistance(a: string, b: string): number;      // евклидово по RGB (0..441.7)
export function nearestColor(hex: string, code: DesignCode): { id: string; hex: string; distance: number } | null;
export function normalizeDesignCode(raw: unknown): DesignCode;
export function designCodePreset(id?: string): DesignCode;        // по умолчанию 'strict'; копия (не ссылка на константу)
export function designCodeDefaults(doc?: Document): DesignCode;   // strict, а brand из doc.cms?.title игнорируется; если doc.designCode есть — normalize его
export function extractDesignCode(doc: Document, base?: DesignCode): DesignCode;
export function applyDesignCode(doc: Document, code: DesignCode, opts?: { ids?: string[]; target?: 'auto'|'selected'|'all'; colors?: boolean; type?: boolean; radii?: boolean; maxDistance?: number }): { doc: Document; changed: number; log: string[] };
export function lintDesignCode(doc: Document, code: DesignCode): CodeIssue[];
export function fixDesignCode(doc: Document, code: DesignCode, opts?: { ids?: string[]; target?: 'auto'|'selected'|'all' }): { doc: Document; fixed: number; remaining: number; log: string[] };
export function designCodeCss(code: DesignCode): string;
export function designCodeJson(code: DesignCode): string;
export function designCodeSummary(code: DesignCode): string[];
export function applyDesignCodeStep(doc: Document, step: Record<string, unknown>, ids?: string[]): { doc: Document; log: string[] };
export function setDesignCode(doc: Document, code: DesignCode): Document;  // { ...doc, designCode: normalizeDesignCode(code) }
export interface CodeIssue { nodeId: string; nodeName: string; kind: 'color'|'font'|'size'|'weight'|'radius'|'contrast'; severity: 'error'|'warn'; value: string; expected: string; message: string }
```

- `normalizeDesignCode(raw)`: любые поля могут отсутствовать/битые. name: строка ≤ 80 (пусто → имя пресета strict или 'Дизайн-код'); colors: для каждой из 7 ролей — hex из raw (валидный, иначе из strict), label/usage — из DESIGN_CODE_ROLES (не из raw); fonts: стеки ≤ 120 (непустые, иначе strict); weights: целые 100..900 (heading по умолчанию 800, body 400); typeScale: массив конечных чисел 8..400 → округлить до целого, уникальные, сортировка по возрастанию, максимум 16; пусто/битые → из strict; spacing: 1..400 целые уникальные сортировка, макс 16, пусто → strict; radii: целые 0..999 уникальные сортировка, макс 12, пусто → strict; shadows: до 6, css-строка ≤ 160 (непустая), label ≤ 40 (пусто → 'Тень N'). Не мутировать. Брать только известные поля.
- `extractDesignCode(doc, base?)`: base = normalizeDesignCode(base ?? preset strict). Обойти все узлы дерева (children). Собрать цвета: из node.fill и node.stroke — все вхождения hex (#rgb → #rrggbb) в строках (учитывать вес: solid fill вес 3, stroke вес 1, цвет внутри градиента вес 1). Подсчитать частоту. По эвристикам выбрать: **bg** — самый частый светлый (яркость > 0.62); **surface** — самый частый светлый, кроме bg и самого частого «line-кандидата» (яркость > 0.82, низкая насыщенность); **line** — самый частый очень светлый с насыщенностью < 0.15, не bg/surface, либо светло-серый; **text** — самый частый тёмный (яркость < 0.3); **muted** — самый частый средне-серый (яркость 0.25..0.62, насыщенность < 0.35), иначе base; **accent** — самый частый цветной (насыщенность > 0.35, яркость 0.2..0.85), **accent2** — следующий по частоте цветной, не совпадающий с accent, иначе base. Если кандидата нет — роль из base. (Реализовать через HSV или HSL-подобный расчёт насыщенности/яркости.)
  Шрифты: по текстовым узлам. Первичное семейство = `family.split(',')[0].trim().replace(/^['"]|['"]$/g,'')`. heading = семейство у самого крупного текста (max fontSize; при равенстве — который позже) → взять полный исходный стек этого узла; body = самый частый стек среди остальных текстов (full stack), иначе base. Если стек не из известных списков — всё равно допускается (строка ≤120).
  typeScale: уникальные округлённые fontSize текстовых узлов (8..400, целые, sorted); если их ≥ 4 — взять (до 16 самых частых/или первые 16 по возрастанию; лучше: если >16 — оставить 16 наиболее часто встречающихся, отсортировать), иначе base.typeScale.
  radii: уникальные округлённые radius узлов rect/frame/image/group?, 0..999 (radius>0); если ≥ 3 — [0?, ...наблюдаемые] (добавить 0, если есть узлы с radius=0 и в списке нет 0; добавить 999 если встречается ≥ 999 или > 100), отсортировать, до 12; иначе base.radii.
  weights: heading = самый частый fontWeight ≥ 600 (иначе base.weights.heading); body = самый частый fontWeight < 600 (иначе base.weights.body); зажать 100..900.
  spacing = base.spacing; shadows = base.shadows; name = base.name.
  Вернуть normalizeDesignCode({...}).
- `applyDesignCode(doc, code, opts)`: code = normalizeDesignCode(code). Цели: если target === 'all' или (ids пусты и target !== 'selected') → ВСЕ узлы рекурсивно; если target === 'selected' → только ids (пусто → ничего, вернуть исходный doc и log «Ничего не выделено…»); иначе (auto/ids) → узлы с указанными ids + их потомки. По умолчанию colors=true, type=true, radii=true, maxDistance=90.
  - **colors**: для каждого узла и его полей fill/stroke (строка не null/'none'/'transparent'): заменить каждое hex-вхождение (#rgb/#rrggbb/#rrggbbaa — альфа сохраняется!) на ближайший цвет палитры кода, если `colorDistance <= maxDistance` и цвет не совпадает точно (сравнение по RGB). Учесть: '#rrggbbaa' — 8 hex; '#rgba'/'#rgb' — 3; 'rgba(...)' — не трогать. Изменённые значения записать в patch узла. Замена внутри градиентных строк — поэлементно.
  - **type** (только text): роль = 'heading', если `fontWeight >= 600 || fontSize >= 0.75 * max(typeScale)`, иначе 'body'. patch: fontFamily = code.fonts[role]; fontWeight = code.weights[role]; fontSize = ближайшее из typeScale если `Math.abs(fontSize - nearest) > 0.5` (ставим nearest). 
  - **radii**: узлы типов rect, frame, image (и любые с числовым radius > 0): если radius не в code.radii (±0.5) → ближайшее из radii.
  - Применить патчи через `updateNode` из './ops' (он рекурсивный — проверить!), вход не мутировать. `changed` — число узлов, у которых что-то изменилось. log: [`Дизайн-код «${code.name}»: обновлено узлов — ${changed} (цвета: N, шрифты: M, радиусы: K)`]; если changed === 0 — «Дизайн-код „…“: доска уже соответствует (изменений нет)».
- `lintDesignCode(doc, code)`: обход всех узлов в порядке документа (рекурсивно, родитель → дети). Для каждого — проверки в порядке: color, font, size, weight, radius, contrast. Контекст предков передавать (для contrast). Детали:
  - **color** (fill и stroke): все hex-вхождения в строке; если цвет (по RGB) не совпадает ни с одним из 7 цветов кода → issue: kind 'color', severity 'warn', value '#rrggbb', expected = ближайший цвет кода '#…', message `Цвет ${hex} вне палитры — ближайший ${near.hex}`. (Одно сообщение на узел+поле+hex, дубли в одной строке схлопнуть.) Не проверять 'none'/'transparent'/пустые; rgba()/linear-gradient без hex — пропустить.
  - **font** (text): первичное семейство → если не совпадает (регистронезависимо) ни с первичным семейством code.fonts.heading, ни body → issue kind 'font', severity 'warn', value = семейство, expected = 'heading / body' (имена), message `Шрифт «${family}» не из дизайн-кода`.
  - **size** (text): если fontSize не в typeScale (±0.5) → issue kind 'size' warn, value = `${fontSize} px`, expected = nearest, message `Кегль ${fontSize} px вне шкалы — ближайший ${near} px`.
  - **weight** (text): ожидаемый вес — weights.heading для «заголовочного» текста (fontWeight ≥ 600 или fontSize ≥ 0.75*max), иначе weights.body; если фактический fontWeight не равен ожидаемому → issue kind 'weight' warn, value String(weight), expected String(ожидаемый), message `Насыщенность ${w} — в коде ${expected} для ${роль}`.
  - **radius**: узлы rect/frame/image: если radius > 0 и radius не в radii (±0.5) → issue kind 'radius' warn, value `${radius} px`, expected near, message `Радиус ${radius} px вне шкалы — ближайший ${near} px`.
  - **contrast** (text): цвет текста — первое hex-вхождение в fill (если fill null → '#000000'; если fill без hex (градиент) → пропустить); фон — ближайший предок-контейнер (frame/group из стека предков, сверху вниз) с solid hex fill, иначе doc.background; если bg без hex (градиент) — пропустить. ratio = контраст (WCAG 2.x: L1+0.05)/(L2+0.05). Порог: 3.0 для крупного текста (`fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700)`), иначе 4.5. Если ratio < порог − 0.05 → issue kind 'contrast', severity 'error', value `${ratio.toFixed(1)}:1`, expected `≥ ${threshold}:1`, message `Низкий контраст текста ${ratio.toFixed(1)}:1 — нужно не меньше ${threshold}:1`.
  - Сортировка: как обход (документный порядок), внутри узла — порядок проверок сверху. Возвращать новый массив.
- `fixDesignCode(doc, code, opts)`: `before = lintDesignCode(doc, code).length`; `const applied = applyDesignCode(doc, code, { ...opts })`; `const after = lintDesignCode(applied.doc, code)`; `fixed = max(0, before - after.length)`; log: [`Дизайн-код «${code.name}»: исправлено ${fixed}, осталось нарушений ${after.length}`] (+ если among after есть contrast — «контраст текста правится вручную»). return { doc: applied.doc, fixed, remaining: after.length, log }.
- `designCodeCss(code)`: блок `:root {` … `}`; переменные: `--dc-<id>: hex;` для 7 цветов (id: bg, surface, text, muted, line, accent, accent2); `--dc-font-heading`, `--dc-font-body`; `--dc-weight-heading`, `--dc-weight-body`; `--dc-text-<px>: <px>px;` для typeScale; `--dc-space-<px>: <px>px;` для spacing; `--dc-radius-<px>: <px>px;` для radii; `--dc-shadow-<i>: <css>;` для shadows (i с 0). Отступы по 2 пробела, в конце '\n'. Детерминированно.
- `designCodeJson(code)`: JSON.stringify({ name, colors: {bg:'#…', …} (объект id→hex в порядке ролей), fonts, weights, typeScale, spacing, radii, shadows }, null, 2) + '\n'. (Использовать нормализованный код.)
- `designCodeSummary(code)`: массив коротких строк: `Палитра: 7 цветов · шрифты: <heading первое имя> / <body первое имя>`, `Кегли: 12, 14, 16, … px`, `Отступы: 4, 8, … px`, `Радиусы: 0, 8, … px`, `Тени: 3`.
- `applyDesignCodeStep(doc, step, ids?)`: поля step: preset ('auto'|'strict'|…; 'auto' → взять doc.designCode или strict), action ('apply'|'save'|'extract'|'fix'; default 'apply'), name (переопределить имя, если непустое), snap_colors, snap_type, snap_radius (boolean или 'true'/'false', undefined → true), target ('auto'|'selected'|'all').
  - base = preset !== 'auto' ? designCodePreset(preset) : (doc.designCode ? normalizeDesignCode(doc.designCode) : designCodePreset('strict')); если name непустое → base.name = name (≤80).
  - action 'extract': code = extractDesignCode(doc, base) (имя из base); next = setDesignCode(doc, code); log [`Дизайн-код собран из доски: …`].
  - 'save': next = setDesignCode(doc, base); log.
  - 'apply': applied = applyDesignCode(setDesignCode(doc, base), base, { ids, target, colors: !!snap_colors, type: !!snap_type, radii: !!snap_radius }); log из applyDesignCode (и строка про сохранение кода).
  - 'fix': code = base; res = fixDesignCode(doc, code, { ids, target }); next = setDesignCode(res.doc, code); log = res.log.
  — Возвращать { doc: next, log }.
- `setDesignCode(doc, code)` → `{ ...doc, designCode: normalizeDesignCode(code) }`.

### 2.3 Плагин `packages/core/src/plugins-data-designcode.ts` (исполнитель B)

`export const DESIGN_CODE_PLUGINS: Plugin[]` — один плагин:
- id 'plug_design_code', name 'Дизайн-код', icon { kind:'emoji', value:'📐' }, author 'builtin', version 1, changelog [], createdAt/updatedAt 1700000000000.
- description: 'Единый дизайн-код проекта: палитра ролей, шрифты и веса, шкала кеглей, отступы, радиусы и тени. Сохраняет токены в документе, приводит цвета, шрифты, кегли и радиусы слоёв к коду, проверяет нарушения (включая контраст WCAG) и экспортирует tokens.css и tokens.json.'
- when: 'дизайн-код, дизайн-система, токены, единый стиль, палитра, шкала кеглей, привести к стилю, аудит стиля, консистентность, дизайн-гайд'
- tags: ['дизайн-код', 'токены', 'система', 'стиль', 'аудит', 'генератор']
- sheetHint: 'Дизайн-код хранится в документе. Окно «Дизайн-код» — в Библиотеке → Плагины: пресеты, проверка доски, исправление и экспорт токенов.'
- finish: 'Открой окно «Дизайн-код»: проверь нарушения на доске, исправь их и скачай tokens.css или tokens.json.'
- params (7):
  1. preset select default 'strict', label 'Стиль кода', options: strict «Строгий минимализм», warm «Тёплый редакционный», tech «Тёмное техно», pastel «Мягкий пастельный», contrast «Чёрно-белый контраст», premium «Премиум» (+ auto «Из документа»: {value:'auto', label:'Из документа (или строгий)'} первым).
  2. action select default 'apply', label 'Что сделать', options: apply «Сохранить код и привести доску», save «Только сохранить код», extract «Собрать код из доски», fix «Исправить нарушения».
  3. name text default '', placeholder 'Название системы', hint 'Пусто — название из пресета'.
  4. snap_colors toggle default true label 'Сводить цвета к палитре'
  5. snap_type toggle default true label 'Сводить шрифты, кегли и веса'
  6. snap_radius toggle default true label 'Сводить радиусы к шкале'
  7. target select default 'auto', label 'К каким слоям', options: auto «Выбранные, иначе все», selected «Только выбранные», all «Все слои доски».
- presets — 6 (id = id пресета кода | label | values): strict, warm, tech, pastel, contrast, premium; values: { preset: id, action: 'apply', name: '', snap_colors: true, snap_type: true, snap_radius: true } (target не включать).
- ops: [{ op:'generate', kind:'design_code', preset:'{{preset}}', action:'{{action}}', name:'{{name}}', snap_colors:'{{snap_colors}}', snap_type:'{{snap_type}}', snap_radius:'{{snap_radius}}', target:'{{target}}' }]

### 2.4 Тесты `packages/core/test/designCode.test.ts` (исполнитель B)
35+ проверок: normalizeColorHex; normalizeDesignCode (мусор/NaN/отрицательные/несортированные шкалы/дубли/лишние роли → чистый код с 7 ролями; имя; веса; тени; не мутирует); пресеты: 6 штук, у всех 7 ролей, шкалы отсортированы, normalizeDesignCode(preset.code) равен самому себе (идемпотентность); designCodePreset (неизвестный → strict; возвращает копию — мутация результата не меняет пресет); colorDistance/nearestColor; extractDesignCode: на доске с цветами 3-4 оттенков и текстом из двух шрифтов находит разумные bg/text/accent/fonts; на пустой доске → base; на доске с одними тёмными цветами → bg из base; applyDesignCode: сводит solid fill/stroke, '#rgb', '#rrggbbaa' (альфа сохраняется), hex внутри linear-gradient, шрифты/кегли/веса текста (заголовок vs текст), радиусы; узлы не из целей не трогаются; вход не мутируется; changed/log; target 'selected' с пустыми ids → без изменений; неизвестные далёкие цвета (distance > maxDistance) не меняются; lintDesignCode: чистая доска (построенная из кода) → 0 ошибок; нарушения color/font/size/weight/radius/contrast детектируются (контраст: светлый текст на белом → error; крупный текст порог 3:1); fixDesignCode уменьшает число нарушений (fixed > 0, remaining < before); designCodeCss содержит '--dc-bg:', '--dc-font-heading:', '--dc-text-16: 16px;', '--dc-radius-8: 8px;', '--dc-space-8: 8px;', '--dc-shadow-0:', ':root' и закрывающую '}'; designCodeJson парсится и содержит все ключи; designCodeSummary; applyDesignCodeStep для action apply/save/extract/fix + snap_* false + target + name + preset auto; плагин: sanitizeParams сохраняет 7 параметров, sanitizePresets — 6 пресетов, resolvePluginOps с preset 'tech' → op generate kind 'design_code', preset 'tech', snap_colors === true (boolean), action 'apply'.

## 3. Веб: исполнитель C (бренд-бук) и исполнитель D (дизайн-код)

### 3.1 Общий стор `apps/web/src/lib/designUi.ts` (создаёт исполнитель C; D только импортирует)
```ts
import { create } from 'zustand';
export const useBrandBookUi = create<{ open: boolean; setOpen: (v: boolean) => void }>((set) => ({ open: false, setOpen: (open) => set({ open }) }));
export const useDesignCodeUi = create<{ open: boolean; setOpen: (v: boolean) => void }>((set) => ({ open: false, setOpen: (open) => set({ open }) }));
export function openBrandBook(): void; export function closeBrandBook(): void;
export function openDesignCode(): void; export function closeDesignCode(): void;
```

### 3.2 `apps/web/src/components/BrandBookSheet.tsx` + `apps/web/src/styles/brandbook.css` (исполнитель C)
Default export `BrandBookSheet()`: `const open = useBrandBookUi((s) => s.open); if (!open) return null; return <BrandBookStudio />;` (отдельный внутренний компонент, чтобы состояние сбрасывалось при каждом открытии; образец — `AnimSheet.tsx` / `CmsSheet.tsx`).
Внутри:
- `doc`, `selection`, `commit` из `useEditor` (../state).
- `const [settings, setSettings] = useState<BrandBookSettings>(() => normalizeBrandBook(doc.brandbook, doc));`
- logo: искать выделенные узлы рекурсивно в `doc.nodes` по `selection`: `logoNodes = findNodes(doc.nodes, selection)`. `const pages = useMemo(() => brandBookPages(settings, { logo: logoNodes }), [settings, doc.nodes, selection]);` `pageIdx` state (сбрасывать/зажимать в 0..pages.length−1 при изменении pages; при смене настроек держать clamp).
- Превью: `const svg = useMemo(() => exportSvg({ version: 1, size: { w: page.w, h: page.h }, background: page.background, nodes: page.nodes } as Document), [page]);` → `<div className="bb-stage" dangerouslySetInnerHTML={{ __html: svg }} />`; над/под ним — навигация: кнопки ‹ ›, название страницы, «1 / 7», и список чипов страниц (`.bb-pages button`, data-page=id) для перехода. Сцена масштабируется CSS (`aspect-ratio: w / h`, `svg{display:block;width:100%;height:100%}`), ставить `style={{ aspectRatio: page.w + ' / ' + page.h }}`.
- Форма (левая колонка, `.bb-main`), поля с классами и data-атрибутами для тестов:
  - `input.bb-input` data-field="brand" (макс 60, placeholder «Название бренда»), `input.bb-input` data-field="tagline" (макс 200). При изменении — setSettings.
  - Стиль: `.bb-chips` → кнопки `.bb-chip` data-style={id} для BRAND_STYLES (активная .is-on): клик → `setSettings({ ...settings, style: st.id, colors: st.colors.map(c => ({...c})), fonts: { ...st.fonts } })`.
  - Формат: `.bb-select` data-field="format" из BRAND_FORMATS.
  - Палитра: `.bb-colors` — 7 строк `.bb-color` data-role={role}: label роли (из settings.colors), `<input type="color">` (значение hex6), текстовый `input.bb-hex` (шесть символов hex необязательно с #, maxLength 7) — при валидном hex обновить цвета. (Использовать normalizeColorHex из @panel/core.)
  - Шрифты: `select.bb-select` data-field="font_heading" и data-field="font_body" — опции из BRAND_FONT_OPTIONS (value=css, label=label); если текущий стек не из списка — добавить опцию «Текущий». 
  - Разделы: `.bb-sections` — чекбоксы data-section={id} по BRAND_SECTIONS (checked = в settings.sections), label = BRAND_SECTIONS label. Обновлять sections в порядке BRAND_SECTIONS.
  - Строка про логотип `.bb-logo-line`: selection.length ? «Логотип: выделено объектов — N (попадёт в бренд-бук)» : «Логотип: не выделен — на обложке будет название».
- Кнопки (шапка/подвал): «Создать бренд-бук» `.bb-primary` data-action="create" → `const res = applyBrandBook(doc, { ...settings, logoIds: selection }); commit(res.doc, 'бренд-бук'); closeBrandBook(); if (!location.hash.startsWith('#/app/editor')) location.hash = '#/app/editor';`; «Скачать HTML» `.bb-download` data-export="html" → `brandBookHtml(doc, { settings, logoIds: selection })` → скачать файл `brand-book.html` (Blob + a.download, как в AnimSheet); «Закрыть» `.bb-close` / крестик `.bb-x` (Icon name="close") / Escape / клик по `.bb-backdrop` (не по `.bb-sheet`).
- CSS `brandbook.css`: светлая тема, префикс `.bb-*`: `.bb-backdrop` (fixed inset 0, тёмная полупрозрачная подложка, z-index как у `.an-backdrop` — посмотреть в anim.css/projects.css и взять выше/рядом), `.bb-sheet` (белая карточка, max-width 1120px, ширина calc(100vw − 48px), max-height calc(100vh − 48px), overflow auto, radius 20px, тень), `.bb-head`, `.bb-title`, `.bb-sub`, `.bb-x`, `.bb-body` (grid 2 колонки: форма ~380px и превью 1fr; на < 900px одна колонка), `.bb-stage` (светлая сцена #F0F0F3, рамка, max-height 60vh, чуть скруглена), `.bb-bar` (навигация по страницам), `.bb-pages`, `.bb-field`, `.bb-label`, `.bb-input`, `.bb-select`, `.bb-chips`, `.bb-chip` (+.is-on), `.bb-colors`, `.bb-color`, `.bb-hex`, `.bb-sections`, `.bb-check`, `.bb-logo-line`, `.bb-foot`, `.bb-primary`, `.bb-download`, `.bb-ghost`, `.bb-close`. Адаптив < 900px и < 600px (форма во всю ширину, превью сверху/снизу — приемлемо, чтобы всё читалось). Никаких эмодзи.

### 3.3 `apps/web/src/components/DesignCodeSheet.tsx` + `apps/web/src/styles/designcode.css` (исполнитель D)
Default export `DesignCodeSheet()`: `const open = useDesignCodeUi((s) => s.open); if (!open) return null; return <DesignCodeStudio />;` (состояние сбрасывается при открытии).
Внутри:
- `doc`, `selection`, `commit`, `select` из `useEditor` (../state).
- `const [code, setCode] = useState<DesignCode>(() => doc.designCode ? normalizeDesignCode(doc.designCode) : designCodePreset('strict'));`
- `const [issues, setIssues] = useState<CodeIssue[] | null>(null);` `const [msg, setMsg] = useState('');`
- `const patch = (p: Partial<DesignCode>) => { setCode((c) => normalizeDesignCode({ ...c, ...p })); setMsg(''); }` — нормализация на каждом шаге.
- Шапка: Icon 'sliders' в круге, `<h2>Дизайн-код</h2>`, подзаголовок «Токены системы: палитра, типографика, шкалы, аудит доски», кнопка закрытия `.dc-x` (Icon 'close').
- Пресеты: `.dc-quick` — кнопки `.dc-chip` data-preset={id} (DESIGN_CODE_PRESETS): клик → `setCode(normalizeDesignCode(pre.code)); setIssues(null); setMsg('Пресет: ' + pre.label)`; активная — если name и цвета совпадают с пресетом (необязательно; можно просто без .is-on или сравнивать по name).
- Левая колонка `.dc-form`:
  - имя: input data-field="name";
  - палитра `.dc-colors`: 7 строк `.dc-color` data-role={id}: label роли (DESIGN_CODE_ROLES label), `input type="color"` + `input.dc-hex` (текст hex); обновление — `patch({ colors: code.colors.map(c => c.id === id ? { ...c, hex } : c) })`;
  - шрифты: два select data-field="font_heading"/"font_body" (DESIGN_CODE_FONT_OPTIONS; value=css; если текущего нет — доп. опция); веса: два select data-field="weight_heading"/"weight_body" (DESIGN_CODE_WEIGHTS);
  - шкалы: три текстовых поля (строка через запятую): data-scale="type" (typeScale), data-scale="space" (spacing), data-scale="radius" (radii) — при blur/Enter распарсить числа (запятая/пробел), при ошибке/пустоте — вернуть прежнее значение и показать `.dc-err`; иначе patch. (Поле хранит черновик в локальном состоянии компонента-строки.)
- Правая колонка `.dc-side`:
  - `.dc-preview` — живое HTML-превью (inline style из code): блок с background code.bg, внутри: карточка code.surface с заголовком (fontFamily heading, fontWeight weights.heading, fontSize ~26, color text), абзацем (body, text/muted), кнопкой (background accent, color — textOn(accent) по яркости, fontFamily body, weight 600) и чипом (accent2 фоном или обводкой); ниже строка свотчей всех 7 цветов с hex-подписью; строка образцов кеглей (несколько размеров из typeScale); ряд радиусов (квадраты с radius из code.radii, кроме 999 → pill). Считать контрастный цвет текста своей функцией `textOn(hex)` в компоненте.
  - Блок действий `.dc-actions`: кнопка «Применить к доске» `.dc-primary` data-action="apply" → `const applied = applyDesignCode(doc, code, { ids: selection, target: 'auto', colors: true, type: true, radii: true }); commit(setDesignCode(applied.doc, code), 'дизайн-код · применить'); setMsg(applied.log[0] || ''); setIssues(lintDesignCode(applied.doc, code));`; «Проверить доску» `.dc-ghost` data-action="lint" → `setIssues(lintDesignCode(doc, code)); setMsg('');`; «Исправить всё» `.dc-ghost` data-action="fix" → `const res = fixDesignCode(doc, code, { ids: selection, target: 'auto' }); const next = setDesignCode(res.doc, code); commit(next, 'дизайн-код · исправить'); setIssues(lintDesignCode(next, code)); setMsg(res.log[0] || '');`; «Собрать из доски» `.dc-ghost` data-action="extract" → `const ex = extractDesignCode(doc, code); setCode(ex); commit(setDesignCode(doc, ex), 'дизайн-код · из доски'); setIssues(null); setMsg('Токены собраны из доски');`; «Сохранить код» `.dc-ghost` data-action="save" → `commit(setDesignCode(doc, code), 'дизайн-код · сохранить'); setMsg('Дизайн-код сохранён в документе');`.
  - Экспорт: «Скачать tokens.css» `.dc-ghost` data-export="css" → `designCodeCss(code)` файл `tokens.css` (text/css); «Скачать tokens.json» data-export="json" → `designCodeJson(code)` файл `tokens.json` (application/json). Скачивание — Blob + a.download (как в AnimSheet).
  - Строка сообщения `.dc-msg` (если msg), блок `.dc-audit`:
    - если issues === null → подсказка «Нажми „Проверить доску“ — покажем расхождения с кодом и контраст текста.»
    - если issues.length === 0 → `.dc-ok` «Доска соответствует дизайн-коду — нарушений нет.»
    - иначе заголовок «Нарушений: N» и список `.dc-issues` сгруппированный/плоский (максимум показать 60 строк, остальное «…и ещё K»): каждая строка `.dc-issue` class severity (is-error для error, is-warn для warn), data-kind={kind}, data-node={nodeId}: слева имя узла (`.dc-issue-node`, обрезать до 28 символов), справа message; клик по строке → `select([nodeId])` (кнопка type=button). 
- Закрытие: крестик, Escape, клик по фону.
- CSS `designcode.css` (префикс `.dc-*`, светлая тема, без эмодзи): `.dc-backdrop`, `.dc-sheet` (max-width 1120px, радиус 20px, max-height calc(100vh − 48px), overflow auto, z-index рядом с `.an-backdrop`), `.dc-head`, `.dc-title`, `.dc-sub`, `.dc-x`, `.dc-quick`, `.dc-chip`, `.dc-body` (grid 2 колонки 400px / 1fr, < 900px одна колонка), `.dc-form`, `.dc-field`, `.dc-label`, `.dc-input`, `.dc-select`, `.dc-colors`, `.dc-color`, `.dc-hex`, `.dc-err`, `.dc-side`, `.dc-preview`, `.dc-actions`, `.dc-primary`, `.dc-ghost`, `.dc-msg`, `.dc-audit`, `.dc-ok`, `.dc-issues`, `.dc-issue` (+.is-error/.is-warn), `.dc-issue-node`. Адаптив < 900px / < 600px. Длинные списки — `max-height` и прокрутка внутри `.dc-issues`.

## 4. Что правит основной агент (исполнителям НЕ трогать)
`types.ts`, `index.ts`, `plugins-data.ts`, `generator.ts`, `tools.ts`, `App.tsx`, `LibraryScreen.tsx`, `lib/library.ts`, `main.tsx`, `Icon.tsx`, `CommandPalette.tsx`, `PluginSheet.tsx`. Тесты гоняет, собирает, коммитит и деплоит только основной агент. Исполнителям запрещены git, npm run build, деплой; разрешён только локальный `npx vitest run test/<свой>.test.ts` в `packages/core`.

## 5. Критерии приёмки
1. `packages/core/test/brandbook.test.ts` и `designCode.test.ts` зелёные; полный прогон `npm run test -w @panel/core` зелёный; `npm run typecheck` без ошибок; `npm run build -w @panel/web` без ошибок.
2. Браузер: Библиотека → Плагины → «Бренд-бук» открывает окно с живым превью страниц; смена стиля/формата/цветов меняет превью; «Создать бренд-бук» создаёт листы и показывает обложку в редакторе; «Скачать HTML» отдаёт страницы. Карточка «Дизайн-код» открывает окно с пресетами, токенами, превью и аудитом; применение сохраняет код в документе и меняет узлы; экспорт tokens.css/json скачивается. Ошибок страницы нет; на 390px окна не ломают макет.
