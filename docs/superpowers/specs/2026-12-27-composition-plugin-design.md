# Дизайнерские композиции — дизайн плагина Project Tor

Дата: 2026-12-27. Статус: к реализации. Среда: /workspace/panel (npm workspaces, TS strict, vitest, React+zustand+Vite).

## 0. Что делаем

Встроенный плагин **«Дизайнерские композиции»** (`plug_composition`) и ядровый модуль `composition`:

- **24 референса** — стилевые рецепты по мотивам сайтов реальных брендов (Apple, Stripe, Linear, Vercel, Nike, Airbnb, Spotify, Notion, Figma, Dribbble, Behance, Tesla, Netflix, Booking.com, Shopify, Slack, Discord, Mailchimp, Patagonia, Awwwards, Kinfolk, Aesop, GitHub, Duolingo). Берём только характер: палитру, шрифты, форму кнопок, радиусы, плотность, вариант героя и тип медиа. **Никаких логотипов, чужих текстов и копирования вёрстки 1:1** — это стилизация.
- **8 типов композиций**: `hero` «Первый экран» (1440×900), `split` «Сплит» (1440×900), `catalog` «Каталог» (1440×1040), `portfolio` «Портфолио» (1440×1040), `pricing` «Тарифы» (1440×1000), `about` «О компании» (1440×1000), `app` «Приложение» (1440×900), `promo` «Промо-постер» (1080×1080).
- **24 × 8 = 192 варианта** композиции. Применяется на доску рамкой-фреймом (или на новый лист по желанию), сохраняется в `doc.composition`.
- Окно-студия **CompositionSheet** с галереей референсов, живым превью через `exportSvg`, полями текстов, выбором фото и применением.
- Экспорт: автономный HTML (`compositionHtml`) и SVG.

Ограничения: без внешних библиотек в ядре; детерминизм (никаких Math.random/Date.now — id узлов через `newId('cp')` из `./ops`); вход не мутировать; NaN/±Infinity/битые значения не ломают; светлая тема UI, свои SVG-иконки (`Icon`), без эмодзи в интерфейсе, русские подписи. В `exportSvg` рисуются только rect, ellipse, line, path, text, image и контейнеры (frame/group как `<g>` с прямоугольником fill). **В узлах композиции использовать ТОЛЬКО rect, ellipse, text, image** (не line/path/frame/polygon/star, без градиентов в fill, без filters/shadow/dash — SVG-превью их не покажет). Скругление фото работает через `radius` у image (clipPath). У text `letterSpacing` передаётся в SVG.

Сабагенты НЕ запускают git/build/деплой и НЕ трогают чужие файлы. Общие файлы (`index.ts`, `types.ts`, `generator.ts`, `tools.ts`, `plugins-data.ts`, `App.tsx`, `main.tsx`, `LibraryScreen.tsx`, `lib/library.ts`, `CommandPalette.tsx`, `PluginSheet.tsx`, `lib/designUi.ts`) уже правит/правит основной агент.

### Файлы и ответственные
| Файл | Кто |
|---|---|
| `packages/core/src/comp-types.ts` | основной (готово) |
| `packages/core/src/comp-references.ts` | исполнитель A |
| `packages/core/src/comp-layouts.ts` | исполнитель B |
| `packages/core/src/composition.ts` | исполнитель E |
| `packages/core/src/plugins-data-composition.ts` | основной |
| `apps/web/src/components/CompositionSheet.tsx` и `apps/web/src/styles/composition.css` | исполнитель D |
| интеграция, exportSvg, GIF, тесты | основной |

## 1. `packages/core/src/comp-types.ts` — уже создан, менять нельзя

Экспортирует: `CompLayoutId`, `CompThemeId`, `CompHeroId`, `CompMediaId`, `CompDensityId`, `CompPalette`, `CompReference`, `CompLayoutInfo`, `COMP_LAYOUTS`, `CompContent`, `CompArt`, `CompositionSettings`.
Ключевые поля:
```ts
CompReference { id, brand, site, label, hint, tags: string[], theme: 'light'|'dark', palette: {bg,surface,text,muted,line,accent,accent2,onAccent}, headingFont, bodyFont, headingWeight, headingCase: 'none'|'upper', headingTracking, radius, button: 'solid'|'outline'|'pill', hero: 'split'|'center'|'cover'|'stack', media: 'photo'|'abstract'|'ui', density: 'airy'|'compact'|'bold' }
CompContent { brand, title, subtitle, cta, cta2, nav: string[], photo: string, gallery: string[] }
CompArt { layout, reference, title, w, h, background, nodes: SceneNode[] }
CompositionSettings { layout, reference, brand, title, subtitle, cta, photo, accent }
```
`COMP_LAYOUTS` уже содержит 8 типов с размерами (см. §0).

## 2. Исполнитель A — `packages/core/src/comp-references.ts`

Экспорт:
```ts
import type { CompPalette, CompReference } from './comp-types';
export const COMP_REFERENCES: CompReference[];            // ровно 24, в порядке таблицы ниже
export function compReference(id?: unknown): CompReference; // по id, иначе первый (apple); никогда не бросает
export const COMP_REFERENCE_IDS: string[];               // id в том же порядке
```
Стеки шрифтов (использовать ровно эти строки):
`MANROPE = 'Manrope, system-ui, sans-serif'`, `GOLOS = 'Golos Text, system-ui, sans-serif'`, `OSWALD = 'Oswald, system-ui, sans-serif'`, `UNBOUNDED = 'Unbounded, system-ui, sans-serif'`, `PLAYFAIR = 'Playfair Display, Georgia, serif'`, `YESEVA = 'Yeseva One, Georgia, serif'`, `RUSSO = 'Russo One, sans-serif'`, `MONO = 'ui-monospace, monospace'`.

Таблица (id | brand | site | label | hint | tags | theme | bg/surface/text/muted/line/accent/accent2/onAccent | headingFont:weight:case:tracking | bodyFont | radius | button | hero | media | density):

1. apple | Apple | apple.com | Чистый продукт | Светлый воздух, крупный заголовок по центру и один синий акцент | минимализм, продукт, светлая | light | #F5F5F7 #FFFFFF #1D1D1F #6E6E73 #D2D2D7 #0071E3 #1D1D1F #FFFFFF | MANROPE 700 none -0.03 | GOLOS | 18 | pill | center | photo | airy
2. stripe | Stripe | stripe.com | Градиент и скорость | Белый фон, фиолетовый акцент и мокап интерфейса справа от заголовка | финтех, интерфейс, светлая | light | #FFFFFF #F6F9FC #0A2540 #425466 #E3E8EE #635BFF #00D4FF #FFFFFF | MANROPE 700 none -0.025 | GOLOS | 12 | solid | split | ui | airy
3. linear | Linear | linear.app | Тёмный интерфейс | Почти чёрный фон, заголовок по центру и крупный мокап приложения | тёмная, интерфейс, продукт | dark | #08090A #141516 #F7F8F8 #8A8F98 #23252A #5E6AD2 #8B93F8 #FFFFFF | MANROPE 700 none -0.035 | GOLOS | 12 | solid | stack | ui | compact
4. vercel | Vercel | vercel.com | Чёрное и белое | Монохром, тонкие линии и моноширинный текст в подписях | минимализм, моно, светлая | light | #FFFFFF #FAFAFA #000000 #666666 #EAEAEA #000000 #0070F3 #FFFFFF | MANROPE 800 none -0.045 | MONO | 6 | solid | center | ui | airy
5. nike | Nike | nike.com | Спортивный размах | Кадр во весь экран, гигантский заголовок капсом и белая кнопка | спорт, кадр, тёмная, крупная типографика | dark | #111111 #1A1A1A #FFFFFF #B3B3B3 #2C2C2C #FFFFFF #FF5A00 #111111 | RUSSO 800 upper -0.02 | GOLOS | 0 | pill | cover | photo | bold
6. airbnb | Airbnb | airbnb.com | Тёплый сервис | Светлый экран, скруглённые карточки, коралловый акцент и форма поиска | сервис, карточки, светлая | light | #FFFFFF #F7F7F7 #222222 #6A6A6A #DDDDDD #FF385C #00A699 #FFFFFF | MANROPE 800 none -0.02 | GOLOS | 24 | pill | center | photo | airy
7. spotify | Spotify | spotify.com | Громкий звук | Угольный фон, кислотно-зелёный акцент и крупные обложки | медиа, тёмная, яркая | dark | #121212 #1F1F1F #FFFFFF #B3B3B3 #2E2E2E #1ED760 #1DB954 #000000 | UNBOUNDED 800 none -0.03 | GOLOS | 16 | pill | split | photo | bold
8. notion | Notion | notion.com | Понятная простота | Тёплая бумага, чёрный текст и спокойная колонка с мокапом | минимализм, продукт, светлая | light | #FFFFFF #F7F6F3 #1F1F1E #787774 #E9E7E1 #1F1F1E #EB5757 #FFFFFF | MANROPE 700 none -0.025 | GOLOS | 12 | solid | split | ui | airy
9. figma | Figma | figma.com | Яркий конструктор | Белый фон и цветные геометрические блоки, похожие на слои | яркая, дизайн, геометрия | light | #FFFFFF #F5F5F5 #1E1E1E #6E6E6E #E5E5E5 #F24E1E #A259FF #FFFFFF | MANROPE 800 none -0.035 | GOLOS | 16 | pill | center | abstract | bold
10. dribbble | Dribbble | dribbble.com | Розовая витрина | Светлый фон, розовый акцент и сетка крупных скруглённых работ | портфолио, яркая, светлая | light | #FFFFFF #F8F7F4 #0D0C22 #6B6B7E #E7E7E9 #EA4C89 #0D0C22 #FFFFFF | MANROPE 800 none -0.035 | GOLOS | 28 | pill | center | photo | airy
11. behance | Behance | behance.net | Тёмная витрина | Графитовый фон и синий акцент, плотная сетка проектов | портфолио, тёмная, синяя | dark | #0E1116 #171B22 #FFFFFF #9AA1AD #262B34 #1769FF #00D4FF #FFFFFF | MANROPE 800 none -0.035 | GOLOS | 4 | solid | split | photo | compact
12. tesla | Tesla | tesla.com | Полноэкранный продукт | Тёмный кадр на весь экран, заголовок по центру и две кнопки | авто, кадр, тёмная | dark | #171A20 #23262D #FFFFFF #A2A6AE #2F333B #3E6AE1 #6C8EF0 #FFFFFF | MANROPE 700 none -0.015 | GOLOS | 8 | solid | cover | photo | airy
13. netflix | Netflix | netflix.com | Кинематограф на тёмном | Чёрный фон, красный акцент и атмосферный кадр с крупным заголовком | медиа, тёмная, кино | dark | #141414 #1F1F1F #FFFFFF #A0A0A0 #2B2B2B #E50914 #B20710 #FFFFFF | OSWALD 700 upper -0.01 | GOLOS | 6 | solid | cover | photo | bold
14. booking | Booking.com | booking.com | Сервис бронирования | Белый экран, тёмно-синий акцент и жёлтые детали, плотная подача | сервис, светлая, синяя | light | #FFFFFF #F5F7FA #1A1A1A #6A6A6A #E7E7E7 #003B95 #FFB700 #FFFFFF | MANROPE 800 none -0.025 | GOLOS | 8 | solid | split | photo | compact
15. shopify | Shopify | shopify.com | Белый лист и зелёный | Чистый белый фон, изумрудный акцент и деловой заголовок | ecommerce, светлая, зелёная | light | #FFFFFF #F1F5F1 #1A1A1A #616161 #E5E5E5 #008060 #004C3F #FFFFFF | MANROPE 800 none -0.03 | GOLOS | 12 | solid | split | photo | airy
16. slack | Slack | slack.com | Дружелюбный корпоратив | Глубокий сливовый фон и разноцветные акценты | корпоратив, тёмная, яркая | dark | #4A154B #5A2360 #FFFFFF #D9BEDD #6E3474 #ECB22E #36C5F0 #4A154B | MANROPE 800 none -0.03 | GOLOS | 16 | solid | split | ui | airy
17. discord | Discord | discord.com | Тёмный игровой | Графитовый фон, сине-фиолетовый акцент и интерфейс чата | игры, тёмная, интерфейс | dark | #1E1F22 #2B2D31 #FFFFFF #B5BAC1 #3F4147 #5865F2 #00A8FC #FFFFFF | UNBOUNDED 700 none -0.02 | GOLOS | 16 | solid | split | ui | compact
18. mailchimp | Mailchimp | mailchimp.com | Тёплый характер | Кремовый фон, жёлтый акцент и контрастная журнальная типографика | бренд, тёплая, крупная типографика | light | #F6F0E4 #FFFFFF #241C15 #6B6055 #E2D6C0 #FFE01B #241C15 #241C15 | YESEVA 700 none -0.01 | GOLOS | 20 | pill | center | photo | bold
19. patagonia | Patagonia | patagonia.com | Природа и поход | Песочная бумага, кадр на весь экран и строгий заголовок | природа, кадр, светлая | light | #EDEAE2 #FFFFFF #1B2A3A #5F6B77 #D8D2C4 #254A6E #E85C2A #FFFFFF | OSWALD 700 none 0 | GOLOS | 4 | solid | cover | photo | airy
20. awwwards | Awwwards | awwwards.com | Редакционный постер | Чёрный фон, лаймовый акцент, капс и резкие углы | портфолио, тёмная, постер | dark | #101010 #1A1A1A #FFFFFF #9B9B9B #2A2A2A #D6FF3F #FFFFFF #101010 | OSWALD 700 upper -0.01 | GOLOS | 0 | outline | split | abstract | bold
21. kinfolk | Kinfolk | kinfolk.com | Тихий журнал | Тёплая бумага, антиква и большие поля | журнал, редакционная, светлая | light | #F4F1EA #FFFFFF #2A2A28 #7E7A72 #DED8CC #8C6A4F #2A2A28 #FFFFFF | PLAYFAIR 700 none -0.01 | GOLOS | 0 | outline | split | photo | airy
22. aesop | Aesop | aesop.com | Аптека и бумага | Кремовая бумага, тонкие линии и сдержанная антиква | косметика, минимализм, светлая | light | #F2EFE6 #FFFFFF #1C1C1A #66645E #CFCABF #1C1C1A #7A4B2A #FFFFFF | PLAYFAIR 600 none 0 | GOLOS | 0 | outline | split | photo | compact
23. github | GitHub | github.com | Тёмный код | Тёмный интерфейс разработчика, синий акцент и моноширинные детали | it, тёмная, код | dark | #0D1117 #161B22 #E6EDF3 #8B949E #30363D #2F81F7 #238636 #FFFFFF | MANROPE 800 none -0.03 | GOLOS | 8 | solid | split | ui | compact
24. duolingo | Duolingo | duolingo.com | Игра и зелёный | Белый фон, яркий зелёный и округлые дружелюбные формы | образование, яркая, светлая | light | #FFFFFF #F7F7F7 #3C3C3C #777777 #E5E5E5 #58CC02 #1CB0F6 #FFFFFF | RUSSO 700 none 0 | GOLOS | 16 | solid | split | abstract | bold

Требования: `id` — строчные латинские/цифры/дефис; все hex в нижнем регистре `#rrggbb`; `hint` ≤ 120 символов; `tags` 3–4 шт.; массив ровно из 24 элементов; `compReference('nike')` возвращает Nike, `compReference('нет такого')` — первый; не мутировать константы.

## 3. Исполнитель B — `packages/core/src/comp-layouts.ts`

Экспорт:
```ts
import type { SceneNode } from './types';
import type { CompArt, CompContent, CompLayoutId, CompReference } from './comp-types';
export function buildCompLayout(layout: CompLayoutId, ref: CompReference, content: CompContent): { w: number; h: number; background: string; nodes: SceneNode[] };
```
Чистая детерминированная функция: вход не мутирует; неизвестный `layout` → `hero`; `content` может быть неполным/с мусором — подставлять безопасные значения, обрезать слишком длинный текст (заголовок ≤ 90 символов, подзаголовок ≤ 220, cta ≤ 24, brand ≤ 24), пустые заменять на дефолты («НОРД», «Заголовок», …). Все id — `newId('cp')` из `./ops`. Координаты локальные (0..w, 0..h).

### Общие правила вёрстки
- Холст: `w`, `h` и `background = palette.bg` из `COMP_LAYOUTS` для типа. Поля: `M = Math.round(w * 0.05)` (72 на 1440, 54 на 1080).
- Шрифты: заголовки — `ref.headingFont`, вес `ref.headingWeight`, трекинг `ref.headingTracking` (передавать в `letterSpacing` ВСЕГДА, даже 0 не нужно — только ненулевой), текст — `ref.bodyFont`. Если `ref.headingCase === 'upper'` — заголовки, цены, крупные цифры и названия бренда в шапке набирать ЗАГЛАВНЫМИ (uppercase в самой строке).
- Тексты: `text`, `fontSize`, `fontWeight`, `fontFamily`, `align`, `lineHeight` (заголовки 0.95–1.1, тексты 1.35–1.5), `letterSpacing` (если ненулевой). Переносы — только через `'\n'`. Обязательно переносить по словам: helper `wrap(text, maxChars)`, где `maxChars = Math.floor(width / (fontSize * k))`, `k = 0.55` (обычный), `0.62` (капс/широкий шрифт Unbounded/Russo), `0.5` (узкий Oswald). Уважать уже имеющиеся `'\n'` (переносить каждую часть отдельно). Высота текстового узла `h = lines * fontSize * lineHeight`.
- Узел rect/ellipse: `{ id, type, name, x, y, w, h, rotation: 0, opacity: 1, visible: true, locked: false, radius, fill, stroke: null, strokeWidth: 0 }`.
- Узел text: то же база (radius 0, fill — цвет текста, stroke null, strokeWidth 0) плюс поля текста.
- Узел image: база (fill: null, stroke: null, strokeWidth: 0, radius: скругление, opacity: 1) + `src: content.photo` (или фото из `content.gallery[i]`), `fit: 'cover'`. Если `src` пустой — вместо image рисовать подложку surface.
- Никаких узлов, выходящих за 0..w / 0..h (декор можно выпускать за край ТОЛЬКО если `opacity` ≤ 0.25 — как фоновые пятна). Тексты не должны налезать друг на друга и на кнопки.
- Кнопка: helper `button(label, x, y, { tone: 'primary' | 'ghost' | 'light' | 'dark', h })` → rect + центрированный текст (align 'center', w = ширина rect, x = rect.x; y текста = rect.y + (h - fontSize*1.2)/2, fontFamily bodyFont, fontWeight 700, fontSize ~16). Стили по `ref.button`: `solid` — fill accent, текст onAccent, radius ref.radius; `pill` — то же, radius h/2; `outline` — fill 'transparent'→ использовать `palette.bg` (или surface) + `stroke: accent, strokeWidth: 2`, текст accent, radius ref.radius. Кнопка 'ghost'/'light' — на фото/тёмных вставках (fill '#FFFFFF', текст '#111111' или наоборот). Ширина кнопки: `Math.max(160, Math.round(label.length * fontSize * 0.62) + 64)`.
- Медиа-блок `media(x, y, w, h, radius, placeholder?)` по `ref.media`:
  - `photo` — image из `content.photo` (или `content.gallery[placeholder ?? 0]`) с `radius`, fit cover;
  - `ui` — мокап интерфейса: rect surface с `radius`, сверху полоса-шапка (rect surface темнее/line высотой ~40, три кружка ellipse accent/accent2/muted 8px, полоса-«адрес» rect line), внутри: боковая колонка (3–4 строки rect line/muted разной ширины), контент: 2–3 карточки/строки, столбики «графика» (4–6 rect accent/accent2 разной высоты), крупное число/заголовок accent текстом. Всё в palette референса, аккуратно и симметрично.
  - `abstract` — абстрактная графика из фигур: большой круг accent / accent2 (частично за границей блока), квадрат/полоса surface/line, малые круги, пересекающиеся прямоугольники с opacity 0.85; для figma — «слои» (3 разноцветных скруглённых прямоугольника со сдвигом), для awwwards/duolingo — крупные геометрические пятна accent/accent2 на surface.
- Декоративный фон (по желанию, 1–3 узла): мягкое пятно accent2 или accent с opacity 0.10–0.18 (ellipse диаметром 400–600) у края, тонкая линия-разделитель `rect h=1 fill line`.
- Итог: каждая раскладка — 20–45 узлов, аккуратная сетка, много воздуха, читаемая иерархия, один смысловой акцент. Должно выглядеть как профессиональный макет лендинга, а не как набор заглушек. Тексты-заглушки осмысленные (см. ниже).

### Содержимое по умолчанию (если пусто)
- `brand`: 'НОРД'; `nav`: ['Продукт','Решения','Цены','Контакты']; `cta2`: 'Смотреть работы'; `photo`: '/photos/landscape.jpg'; `gallery`: массив из 6 фото (если пуст — [/photos/landscape.jpg, /photos/interior2.jpg, /photos/product.jpg, /photos/coffee.jpg, /photos/headphones.jpg, /photos/arch.jpg]).
- Заголовок/подзаголовок/cta приходят в `content` непустыми из `composition.ts`, но проверять и подставлять дефолты по типу.

### Раскладки

**hero (1440×900)**
Шапка: сверху `brand` (headingFont, 24, вес 700, цвет text) слева на x=M, y=38; пункты `content.nav` (bodyFont, 15, muted) справа от центра/ближе к правому краю, последний элемент — маленькая кнопка cta (h=44) у x = W - M - ширина. Если `ref.hero === 'cover'` или медиа-фон тёмный — цвета поверх фото: текст `#FFFFFF`, muted 'rgba(255,255,255,0.78)'.
Тело по `ref.hero`:
- `center`: eyebrow-подпись (bodyFont 13, accent, 600, letterSpacing 1.4, ЗАГЛАВНЫМИ, напр. 'ЦИФРОВАЯ СТУДИЯ') по центру на y≈170; заголовок по центру (maxWidth 1050, size по density: airy 80 / compact 66 / bold 92, lh 1.02, align center, x=M, w=W-2M) на y≈200; подзаголовок muted 21 по центру (maxWidth 760, x=(W-760)/2, w=760) ниже; ряд из двух кнопок по центру (primary cta + ghost cta2) ниже; медиа-карточка по центру внизу: x=M, w=W-2M, y = max(520, низ кнопок + 36), h = H - y - 0 (до нижнего края, скругление сверху не выразить — просто radius ref.radius, нижний край обрезается — допустимо, если y+h <= H). Для photo — image; для ui/abstract — `media(...)` внутри карточки surface.
- `split`: слева x=M, w≈620: eyebrow на y≈190, заголовок (size 74, lh 1.02, до 3 строк) y≈225, подзаголовок muted 20 (w 540, lh 1.45) ниже, ряд кнопок (primary + outline/ghost) ниже с отступом 36. Справа медиа: x=W-M-600, y=110, w=600, h=H-110-0 (или 110..H-60 с rounded), radius ref.radius; за медиа — пятно accent2 opacity 0.14 (ellipse 420) со сдвигом вправо-вверх. Если media 'ui' — внутри области рамка-«окно» мокап (surface с тонкой обводкой line).
- `cover`: фон: если media 'photo' — image x=0,y=0,w=W,h=H, radius 0; иначе большие фигуры/пятна. Поверх — затемняющий rect 0,0,W,H fill '#000000' opacity 0.42 (на светлых photo-референсах тоже, чтобы белый текст читался). Шапка поверх (белая). Внизу слева x=M: eyebrow (accent или белый 0.8), заголовок белый (size 104 airy/bold, 88 compact, lh 0.98, максимум 2 строки, ширина W-2M) с y так, чтобы низ заголовка был ~H-200, подзаголовок белый/0.8 22 под ним, ряд кнопок на y≈H-110 (primary: для Nike accent=#FFFFFF текст #111; Tesla accent синий; Netflix accent красный — использовать `button` стиль) + ghost 'Смотреть'.
- `stack`: шапка обычная; eyebrow по центру y≈130; заголовок по центру size 78 (maxWidth 1000, до 2 строк) y≈165; подзаголовок по центру muted 21 (w 660) ниже; кнопки по центру ниже; большой мокап/медиа по центру: x=M, w=W-2M, y = низ кнопок + 40, h = H - y + 0 (обрезается низом холста — как у Linear), radius ref.radius, для 'ui' — `media`.

**split (1440×900)**
Фон bg. Слева x=M, w≈600: eyebrow (accent, 13, капс, 600) y≈150; заголовок (size 72 airy, 62 compact, 82 bold; lh 1.02; до 3–4 строк; ширина 600) y≈185; подзаголовок muted 19–20 (w 520, lh 1.5) после заголовка +28; список из 3 пунктов (после подзаголовка +36): каждый — ellipse 10×10 accent в точке (M, y+7) + текст body 17 text на x=M+26, w=520; шаг 40; затем ряд кнопок (primary cta + outline cta2) +24; внизу слева на y≈800 — три мини-статистики в строку (число headingFont 30 700 accent/text, подпись body 13 muted, ширина колонки 180). Справа: медиа x=740, y=90, w=W-740-M=628, h=H-180, radius ref.radius (photo/ui/abstract по `media`, для photo — `content.photo`); поверх нижнего левого угла медиа — карточка surface (x=700, w=300, h=120, radius ref.radius, тонкая обводка line) с маленькой подписью (body 12 muted ЗАГЛАВНЫМИ) и строкой (headingFont 20, text): например «12 лет на рынке» / «240+ проектов». Карточка частично перекрывает медиа слева — допустимо.

**catalog (1440×1040)**
Шапка блока: y=M (72): eyebrow accent 13 капс 'КАТАЛОГ' слева; заголовок (headingFont, size 50–56, lh 1.05, x=M, w≈900) на y≈100; справа от заголовка на той же высоте — ghost-ссылка cta2 (body 16 accent 700, align right, x=W-M-260, w=260). Ряд фильтров на y = низ заголовка + 26: 3 chip-кнопки (h=40, radius pill/ref.radius): первая активная (fill accent, текст onAccent, напр. 'Все'), две других outline/line ('Хиты', 'Новинки'); ширина по тексту + 40, шаг 12.
Сетка 3×2 карточек: gap=24; ширина карточки `cw = (W - 2M - 2*gap)/3` (≈416), высота `ch` = (H - gridTop - M - gap)/2 (≈330–340), gridTop = низ фильтров + 24. Карточка: rect surface radius ref.radius*1.1 (для radius 0 → 4) с обводкой? Без обводки (или stroke line, strokeWidth 1 при светлой теме). Внутри: image фото `content.gallery[i % gallery.length]` x=cx+12, y=cy+12, w=cw-24, h=ch*0.55 (≈180), radius ref.radius; ниже на 16px: название (headingFont/body 700, 19, text, w=cw-32) из списка ['Стартовый сайт','Лендинг под запуск','Интернет-магазин','Фирменный стиль','Дизайн-система','Реклама и трафик']; строка описания muted 14 (одна строка, напр. 'Под ключ за 2 недели') на следующей строке; внизу слева цена (headingFont 22 700, accent или text; напр. 'от 450 BYN', 'от 900 BYN', 'от 1 200 BYN'...) и справа круглая/скруглённая кнопка-плашка (fill accent или outline, текст onAccent/accent, 'Выбрать' или '+') высотой 36. Тексты внутри карточки не должны вылезать за cw-32.
Если media === 'abstract' или 'ui' — вместо фото в карточке рисовать абстрактный блок/мини-мокап (те же функции `media`) — но для сетки карточек важно разнообразие: у abstract чередовать accent/accent2/surface по i%3, у ui — мини-окно.

**portfolio (1440×1040)**
Шапка: eyebrow accent 'ПОРТФОЛИО' y=M; заголовок x=M y≈M+28 size 54; справа небольшой текст-счётчик muted 16 ('120 работ · 2019—2026', align right, x=W-M-320, w=320, y≈M+46).
Сетка (bento): область внутри M..W-M, y от ≈230 до H-M. Карточки — 5 штук, фото из `content.gallery` (gallery[0..4]); каждая карточка = image на всю карточку с radius ref.radius + под ним/поверх — плашка с названием. Рекомендуемая геометрия (C = W-2M, gap=24):
- верх: feature-карточка x=M, w=620, h=400; справа две карточки шириной C-620-24=628, h=188 каждая (вторая y + 188+24), x = M+644.
- низ: три карточки w=(C-2*24)/3=416, h=~280, y = 230+400+24 = 654 (до 654+280=934 ≤ H-M=968).
На каждой карточке: image (fit cover, radius) на всю площадь; поверх нижнего левого угла — подпись: название (headingFont 22/18 700, цвет '#FFFFFF') и мета (body 13, 'rgba(255,255,255,0.75)') на полупрозрачной подложке rect '#000000' opacity 0.45 (ширина по тексту/или на всю ширину карточки высотой 64 внизу, скругление не критично если radius 0; при radius>0 — подложка внутри с отступом 10 и radius ref.radius/2). Названия: ['Северный дом — сайт', 'Кофейня «Пар» — бренд', 'Онлайн-курс — лендинг', 'Архитектура — портфолио', 'Пекарня — упаковка']. Для media != 'photo' — карточки из фигур (`media`) с тем же размером и подписью под ними на фоне bg (тогда image меньше по высоте на 56px, подпись text/muted под карточкой).

**pricing (1440×1000)**
Центр: eyebrow accent капс 13 по центру y≈90; заголовок по центру (size 54, w=W-2M) y≈118; подзаголовок muted 19 по центру (w=720, x=(W-720)/2) ниже.
Карточки: 3 шт., gap=24, w=(W-2M-48)/3=400, y≈330, h=560 (низ 890 ≤ 1000-56). Боковые: rect surface radius ref.radius*1.3 (минимум 8), тонкая обводка line. Средняя: rect fill accent (или text для тёмных тем с контрастным accent? всегда accent, текст onAccent), radius, чуть выше/ниже не менять. Над средней — маленькая плашка 'Хит' (pill accent2 или onAccent-наоборот, текст 12 700) сверху по центру (y-14) — допускается.
Содержимое карточки (padding 32): название плана body 15 700 (muted для боковых, onAccent opacity .85 для средней), цена: число headingFont 56 800 + мелко 'BYN / мес' body 15 (0 / 49 / 99), под цена описание body 15 muted/onAccent (2 строки), линия-разделитель rect h=1 line/onAccent opacity .25, 4 пункта: галочка ellipse 18×18 accent (на средней — onAccent) + текст body 16 text/onAccent, шаг 42; кнопка внизу (высота 52, на всю ширину карточки минус 64): боковые — outline accent (или solid при ref.button solid? — боковые outline, средняя — solid: на средней fill '#FFFFFF' текст accent при светлом accent, либо onAccent-логика: кнопка на средней fill bg, текст text), текст 'Выбрать план' / 'Начать'. Планы: 'Старт' (0), 'Студия' (49), 'Премиум' (99). Пункты: 'Одностраничный сайт', 'Базовое SEO', 'Поддержка 1 месяц' / + 'Дизайн под клиента', 'Мультиязычность', 'Поддержка 3 месяца' / + 'Магазин или портал', 'Индивидуальный дизайн', 'Приоритетная поддержка'. Под карточками (y≈920): строка muted 14 по центру 'Цены без НДС · Скидка 10% при оплате за год'.

**about (1440×1000)**
Верх: eyebrow accent 'О СТУДИИ' y=M; заголовок (size 60, lh 1.02, x=M, w=W-2M ≈ 1296, но текст короткий: до 2 строк) y≈M+28; под ним линия rect h=1 line на y≈250.
Середина (y от 290): слева медиа block x=M, w=640, h=420, radius ref.radius (photo = content.photo; ui/abstract — media). Справа x=M+640+56=768, w=W-M-768=600: подзаголовок-абзац (body 20, text, lh 1.55, до 4 строк muted? — text) y=300; ниже на y=500 — три статистики в ряд (колонка 190): число headingFont 52 800 accent/text ('12', '240+', '98%'), под ним подпись body 14 muted ('лет на рынке', 'проектов сдано', 'клиентов возвращаются').
Низ (y≈760): горизонтальный ряд из 4 «принципов»: номер '01'..'04' headingFont 14 700 accent + текст body 16 text, колонки по ширине (W-2M-3*24)/4 ≈ 306, шаг 24, разделены линией сверху rect h=1 line. Тексты: 'Сначала бриф и цели, потом дизайн', 'Чистый код без конструкторов', 'Сроки и смета фиксируются в договоре', 'Поддержка после запуска'. Ничего не выходит за нижнее поле M.

**app (1440×900)**
Слева x=M, w=580: eyebrow accent 'ПРИЛОЖЕНИЕ' y≈150; заголовок (size 68, lh 1.02, до 3 строк, w 580) y≈185; подзаголовок muted 19 (w 520, lh 1.5) ниже +26; 3 фичи (ниже +34, шаг 64): квадрат 44×44 radius ref.radius (минимум 8, fill accent для 1-й, accent2 для 2-й, surface/line для 3-й; внутри маленький белый/onAccent знак — можно цифру/букву или простой rect/ellipse) + заголовок фичи body 17 700 text и описание body 14 muted (2 строки max); названия: 'Уведомления вовремя', 'Работает офлайн', 'Синхронизация между устройствами'. Кнопки: primary cta + outline/ghost cta2 (или два «бейджа магазинов»: rect h=52 radius ref.radius fill text с белой надписью 'App Store' / fill surface с текстом 'Google Play') на y≈720. Под ними мелкая подпись muted 13 'Бесплатно · iOS и Android'.
Справа: фон-пятно accent2 opacity 0.14 (ellipse 520 на x≈W-560, y≈100); главное окно-мокап: x=780, y=110, w=560, h=520, radius ref.radius*1.2 (мин 12), fill surface, обводка line 1 (как `media(...,'ui')` — использовать тот же `mediaUi`): шапка 46px (три кружка 8px, строка-адрес), тело: боковая колонка 130px с 4 строками, контент справа: крупная цифра/заголовок accent 28, 4 столбика графика разной высоты (accent/accent2, opacity 0.9), 2 строки-карточки line/surface. Поверх нижнего левого угла окна — плавающая карточка: x=700, y=540, w=250, h=130, radius ref.radius*1.2, fill bg (или surface) с обводкой line, лёгкой «тенью» не пользоваться; внутри: подпись body 13 muted 'Сегодня' + число headingFont 34 700 text '128' + маленький бар accent2.

**promo (1080×1080)**
Постер, поля P=56. Фон bg. Декор (первыми слоями):
- большая фигура accent (ellipse или скруглённый rect, диаметр/сторона 420–520) частично за краем (например, x=-140, y=H-360) opacity 0.95 ИЛИ accent2 opacity 0.18 как пятно; + тонкие линии/полосы line.
- если media === 'photo': фото-карточка x=1080-P-340=684, y=110, w=340, h=420, radius ref.radius (для radius 0 — 0), image content.photo, fit cover; перед ней маленький кружок accent2 28px или плашка.
Верх: слева x=P, y=P: brand (headingFont 22 700 text) и под ним/рядом мелкая подпись капсом body 12 muted ('СТУДИЯ ДИЗАЙНА · 2026'); справа на y=P, x=W-P-220, w=220 align right: мелкий текст body 12 muted капсом в 2 строки ('ОТКРЫТ НАБОР' / 'НА ПРОЕКТЫ') или дата.
Заголовок: якорь в средней/нижней части: x=P, w=W-2P (968), align left; размер подбирать dynamically: до 12 символов — 150, до 24 — 120, до 40 — 88, до 70 — 64, иначе 48; lh 0.96; до 4 строк; цвет text (или accent для акцента — не обязательно). Позиция: если заголовок 1–2 строки — y≈360; 3 строки — y≈300; 4+ — y≈280. Ниже заголовка: подзаголовок muted 21 (w 620, lh 1.45). Внизу слева x=P, y=H-P-56: кнопка primary cta (h=56), рядом текст-ссылка cta2 (body 16 accent 700, с подчёркиванием rect h=2 accent под текстом). Справа внизу: декоративный «штрих-код»/полосы — 6–10 вертикальных rect разной ширины (2–6px) и высоты 54, fill text opacity 0.55, шаг 8, у x=W-P-120; под ними номер/подпись.
Заголовок не должен пересекаться с фото-карточкой (фото справа сверху; если заголовок широкий — он ниже y≈440).

### Проверка (для исполнителя — мысленно, без запуска команд)
- Ни один узел не имеет NaN/Infinity/отрицательных w/h; текст не выходит за w холста; тексты не накладываются.
- Узлы идут в порядке отрисовки: фон-декор → медиа/карточки → текст поверх.
- Все id уникальны (newId('cp') каждый раз).
- При `ref.headingCase === 'upper'` заголовки/цены капсом.

## 4. Исполнитель E — `packages/core/src/composition.ts`

Экспорт (точные имена — на них завязаны веб и тесты):
```ts
import type { Document } from './types';
import { COMP_LAYOUTS, type CompArt, type CompContent, type CompLayoutId, type CompReference, type CompositionSettings } from './comp-types';
import { COMP_REFERENCES, compReference } from './comp-references';
import { buildCompLayout } from './comp-layouts';

export const COMP_SHEET_PREFIX = 'Композиция · ';
export const COMP_PHOTOS: { id: string; label: string; src: string }[];
// 12 фото из /photos/: landscape 'Пейзаж', interior2 'Интерьер', interior 'Комната', product 'Товар', coffee 'Кофе', headphones 'Наушники', arch 'Архитектура', city 'Город', nature 'Природа', mountains 'Горы', portrait 'Портрет', tech 'Технологии' — src '/photos/<id>.jpg'
export function compositionDefaults(doc?: Document): CompositionSettings;
// layout: 'hero', reference: 'apple', brand: doc?.cms?.title?.trim().slice(0, 40) || '', title: '', subtitle: '', cta: '', photo: 'auto', accent: ''
export function normalizeComposition(raw: unknown, doc?: Document): CompositionSettings;
// дефолты → наложить валидные поля raw: layout из COMP_LAYOUTS; reference — id из COMP_REFERENCES; brand/title/subtitle/cta — строки, трим, обрезка 40/120/200/28; photo — 'auto' или id из COMP_PHOTOS; accent — нормализованный hex (#rgb/#rrggbb → #rrggbb lower) или ''
export function compContent(settings: CompositionSettings): CompContent;
// brand = settings.brand || 'НОРД'; title/subtitle/cta по типу layout, если пусто (дефолтные тексты ниже); cta2 = 'Смотреть работы' (для catalog — 'Все работы'); nav = ['Продукт','Решения','Цены','Контакты']; photo = settings.photo !== 'auto' ? src выбранного фото : дефолт по layout; gallery = [photo, ...остальные 5 фото из COMP_PHOTOS] (6 штук, без дублей, начиная с основной)
export function compositionArt(settings: CompositionSettings): CompArt;
// normalize → ref = compReference(settings.reference); если settings.accent задан — копия ref с palette.accent = accent и palette.onAccent = контрастный ('#FFFFFF' или '#111111' по яркости); content = compContent; res = buildCompLayout(layout, ref2, content); return { layout, reference: ref.id, title: label композиции = '<label layout> · <brand>', w, h, background, nodes }
export function compositionVariantId(layout: CompLayoutId, refId: string): string;   // layout + ':' + refId
export function compositionCount(): number;  // COMP_LAYOUTS.length * COMP_REFERENCES.length = 192
export function applyComposition(doc: Document, settings?: Partial<CompositionSettings>, opts?: { x?: number; y?: number }): { doc: Document; frameId: string; log: string[] };
export function applyCompositionStep(doc: Document, step: Record<string, unknown>, ids?: string[]): { doc: Document; log: string[] };
export function compositionHtml(settings: CompositionSettings, opts?: { title?: string }): string;
```

Дефолтные тексты `compContent` (title / subtitle / cta) по типу:
- hero: 'Создаём сайты, которые продают' / 'Дизайн, вёрстка и запуск под ключ — от идеи до первых заявок.' / 'Оставить заявку'
- split: 'Студия цифрового дизайна' / 'Исследуем, проектируем и запускаем продукты, к которым хочется возвращаться.' / 'Обсудить проект'
- catalog: 'Популярные решения' / 'Готовые форматы для быстрого старта — с дизайном и поддержкой.' / 'Выбрать'
- portfolio: 'Избранные проекты' / 'Сайты, бренды и интерфейсы, которые мы сделали за последние годы.' / 'Смотреть кейс'
- pricing: 'Простые тарифы' / 'Прозрачные условия без скрытых платежей — выберите свой темп.' / 'Выбрать план'
- about: 'Дизайн, который работает на бизнес' / 'Мы небольшая студия и делаем сайты, которые «Яндекс» и люди любят за скорость и понятность.' / 'Познакомиться'
- app: 'Приложение всегда под рукой' / 'Заказы, статусы и уведомления в одном месте — удобно на телефоне и на компьютере.' / 'Скачать'
- promo: 'Открытая студия' / 'Показываем, как из идеи рождается сайт: от первого наброска до запуска.' / 'Прийти'

`applyComposition`: нормализует settings (с дефолтами **поверх** `doc.composition`: `normalizeComposition({ ...(doc?.composition ?? {}), ...(settings ?? {}) }, doc)`), строит art; позиция: `opts?.x/opts?.y` если конечные числа, иначе — под существующим содержимым: `y = (max bottom видимых верхних узлов через nodeBounds из './geometry' + 120), x = min x` (пустая доска → 0,0). Создаёт фрейм `{ id: newId('fr'), type: 'frame', name: COMP_SHEET_PREFIX + ref.brand + ' · ' + labelLayout, x, y, w: art.w, h: art.h, rotation: 0, opacity: 1, visible: true, locked: false, fill: art.background, stroke: null, strokeWidth: 1, radius: 0, children: [] }`, добавляет его через `addNode(next, frame)`, затем детей — копии узлов art.nodes со сдвигом `x += frameX, y += frameY` (имена сохранить, описание `gen: { kind: 'composition', reference: ref.id, layout }` у детей необязательно), через `addNode(next, child, frame.id)`. Документ: `{ ...next, composition: settings }` (без мутации входа — art.nodes всё равно новые объекты; копировать через spread). log: `['Композиция: ' + ref.brand + ' · ' + labelLayout]`. Возвращает `{ doc, frameId: frame.id, log }`.
Внимание: у фрейма `fill: art.background` — фон рисуется и в редакторе, и в SVG-экспорте (контейнер рендерится как `<g><rect .../></g>` + дети с абсолютными координатами).

`applyCompositionStep(doc, step, ids)`: читает `step.layout`, `step.reference`, `step.brand`, `step.title`, `step.subtitle`, `step.cta`, `step.photo`, `step.accent` (строки; не строки игнорировать; пустые строки: title/subtitle/cta — вернуть к дефолту '' → в настройках '' (дефолт применит compContent); accent '' — без переопределения; reference неизвестный → 'apple'; layout неизвестный → 'hero'). Вызывает applyComposition с `step.x/step.y` (если конечные числа). Возвращает `{ doc, log }`.

`compositionHtml(settings, opts?)`: settings = normalizeComposition(settings); art = compositionArt(settings); svg = `exportSvg({ version: 1, size: { w: art.w, h: art.h }, background: art.background, nodes: art.nodes } as Document)` (импорт `exportSvg` из './export/svg'); автономный HTML5 (`<!DOCTYPE html>`), `<html lang="ru">`, `<meta charset="utf-8">`, `<title>` = opts?.title или `Композиция · <brand> · <label layout>` (экранировать `& < > "`), CSS: body margin 0, background #E9E9EE, display grid, place-items center, min-height 100vh; `.comp{width:min(100%, ${w}px); box-shadow:0 12px 40px rgba(0,0,0,.14); background:${bg}}` и `.comp svg{display:block;width:100%;height:auto}`; разметка `<main class="comp">${svg}</main>`. Никаких внешних ссылок (шрифты системные/локальные — ок, т.к. экспорт для просмотра; можно добавить font-family-фолбэки уже в стеке).

## 5. Основной агент — интеграция

- `packages/core/src/plugins-data-composition.ts`: плагин `plug_composition`, имя «Дизайнерские композиции», иконка emoji '🎨' (в данных плагинов допустимо, как у остальных), параметры: `layout` (select из COMP_LAYOUTS), `reference` (select из COMP_REFERENCES: value id, label brand), `brand`, `title`, `subtitle`, `cta`, `photo` (select: auto + COMP_PHOTOS), `accent` (color, default ''). Пресеты (12) — комбинации layout+reference. ops: `[{ op:'generate', kind:'composition', layout:'{{layout}}', reference:'{{reference}}', brand:'{{brand}}', title:'{{title}}', subtitle:'{{subtitle}}', cta:'{{cta}}', photo:'{{photo}}', accent:'{{accent}}' }]`. version 1.
- `plugins-data.ts`: + `...COMPOSITION_PLUGINS`.
- `index.ts`: реэкспорты (см. выше).
- `generator.ts`: `if (step.kind === 'composition') return applyCompositionStep(doc, step, ids);` до ветки frames.
- `tools.ts`: в строке про kind добавить `|composition` (бюджет `toolContract()` ≤ 9600!).
- `apps/web/src/lib/library.ts`: `plug_composition: 'interior'? → 'arch'/'landscape'` фото и подпись `'192 композиции по мотивам 24 брендов'`.
- `LibraryScreen.tsx`: в `apply` и `openCard` — `if (item.plugin === 'plug_composition') { openComposition(); return; }`.
- `CommandPalette.tsx`: пункт «Дизайнерские композиции» → openComposition().
- `PluginSheet.tsx`: describeGenerate для kind 'composition' → 'Соберёт композицию: …'.
- `App.tsx`: `import CompositionSheet from './components/CompositionSheet'; [CompositionSheet /]` рядом с `<BrandBookSheet />` (в обоих местах, где BrandBookSheet); `main.tsx`: `import './styles/composition.css';`.

## 6. Исполнитель D — `apps/web/src/components/CompositionSheet.tsx` + `apps/web/src/styles/composition.css`

Окно-студия (модалка на весь экран) по образцу `BrandBookSheet.tsx`/`DesignCodeSheet.tsx` (светлая тема, классы с префиксом `cs-`).
Обязательные импорты из `@panel/core`: `COMP_LAYOUTS`, `COMP_PHOTOS`, `COMP_REFERENCES`, `compReference`, `compositionArt`, `compositionDefaults`, `compositionHtml`, `compositionVariantId`, `normalizeComposition`, `normalizeColorHex` (если нужен), `applyComposition`, `exportSvg`, типы `CompositionSettings`, `CompLayoutId`, `CompReference`, `Document`. Из `../lib/designUi`: `closeComposition`, `useCompositionUi`. Из `../state`: `useEditor`. Из `./Icon`: `Icon` (имена иконок: cursor, hand, frame, square, circle, line, type, image, file, plus, pencil, flask, layers, monitor, settings, chat, search, sun, moon, undo, redo, trash, copy, lock, unlock, eye, expand, collapse, command, corner, stroke, distribute, sparkles, grid, download, logout, help, code, folder, minus, check, mic, model, alert, rotate, group, ungroup, pause, play, stop, brush, polygon, star, replace, crop, more, pin, library, sliders, close, name). Для шапки окна — `<Icon name="layers" size={18} />` или `<Icon name="grid" size={18} />`; кнопка закрытия — `close`; скачать — `download`; применить — `check`.

Поведение:
- `default export function CompositionSheet()`: `const open = useCompositionUi((s) => s.open); if (!open) return null; return <CompositionStudio />;`.
- В студии: `doc`, `commit` из `useEditor`; `const [settings, setSettings] = useState<CompositionSettings>(() => normalizeComposition(doc.composition, doc));` Escape закрывает окно; клик по подложке `.cs-backdrop` закрывает; клик внутри `.cs-sheet` — `stopPropagation`.
- `const art = useMemo(() => compositionArt(settings), [settings]);` и `const svg = useMemo(() => exportSvg({ version: 1, size: { w: art.w, h: art.h }, background: art.background, nodes: art.nodes } as Document), [art]);`
- Разметка:
  - `.cs-backdrop` → `.cs-sheet[role=dialog][aria-modal=true]`.
  - `.cs-head`: бейдж + заголовок «Дизайнерские композиции» + подзаголовок «192 варианта по мотивам сайтов 24 брендов» + кнопка `.cs-x[aria-label="Закрыть"]`.
  - `.cs-body` — две колонки: `.cs-panel` (настройки и галерея) и `.cs-view` (превью и действия).
  - `.cs-panel`:
    1) Тип композиции: чипы `.cs-layout[data-layout="<id>"]` (8 шт., label из COMP_LAYOUTS, aria-pressed, класс is-on у выбранного; title=hint). Клик — `patch({ layout: id })`.
    2) Поиск: `input.cs-search[type=search][placeholder="Поиск референса: бренд, стиль, тег"]` — фильтрует сетку референсов по brand/label/tags (регистр не важен).
    3) Галерея референсов: `.cs-refs` — сетка карточек `.cs-ref[data-ref="<id>"]` (для отфильтрованного списка; если пусто — `.cs-empty` «Ничего не найдено»). Карточка: мини-превью `.cs-thumb` (CSS, не SVG): фон `palette.bg`, внутри — декоративные плашки цветов `palette.accent`, `palette.accent2`, `palette.surface` (3–4 небольших блока, форма зависит от `hero`/`media`, например, скруглённая плашка + кружок + полоски текста цветом palette.text/muted), поверх/сбоку буква-монограмма бренда или первая буква `brand` шрифтом `headingFont` (inline style `fontFamily`), цвет `palette.text`; под превью — `brand`, `label`, домен `site` мелким. Выбранный — класс `.is-on` и aria-pressed. Клик — `patch({ reference: id })`. В карточке также показывать `hint` через title.
    4) Счётчик `.cs-count`: «Вариант N из 192» или «Тип: <label> · Референс: <brand>» — пусть будет строка вида `{layoutLabel} · {ref.brand} — {ref.label}`.
    5) Поля: `.cs-field` с `.cs-label` и `.cs-input[data-field=brand|title|subtitle|cta]` (brand maxLength 40, title 120, subtitle 200, cta 28; placeholder = дефолтное значение этого типа/«НОРД»); select.cs-select[data-field=photo] (option auto «Авто для этого типа» + COMP_PHOTOS label); accent: `input[type=color][data-field=accent]` (значение = выбранный accent или палитра текущего референса) + кнопка `.cs-reset[data-action="accent-reset"]` «Сбросить» (появляется/активна когда accent задан).
  - `.cs-view`: `.cs-stage` (div с `dangerouslySetInnerHTML={{ __html: svg }}`, style: aspectRatio `art.w / art.h`, maxWidth под 60vh как в BrandBookSheet) + под ним подпись `.cs-caption` (референс: brand — label; тег темы «тёмная»/«светлая»; тип медиа). Действия: `.cs-primary[data-action="apply"]` «Применить на доску» (кнопка с иконкой check), `.cs-export[data-export="html"]` «Скачать HTML», `.cs-export[data-export="svg"]` «Скачать SVG». И подсказка `.cs-note`: «Появится рамкой на доске под текущими объектами. Тексты и фото можно менять после применения.»
- `apply`: `const res = applyComposition(doc, settings); commit(res.doc, 'композиция · ' + compReference(settings.reference).brand); closeComposition(); useEditor.getState().select([res.frameId]); if (!window.location.hash.startsWith('#/app/editor')) window.location.hash = '#/app/editor';`
- `downloadHtml`: `downloadText('composition-' + settings.layout + '-' + settings.reference + '.html', 'text/html;charset=utf-8', compositionHtml(settings))`; `downloadSvg`: `downloadText(...'.svg', 'image/svg+xml;charset=utf-8', svg)`. `downloadText` — локальная функция как в BrandBookSheet (Blob + a.download + revoke).
- `patch(p)`: `setSettings((s) => ({ ...s, ...p }))`.

CSS (`composition.css`): светлая тема в стиле `brandbook.css`/`designcode.css` (посмотреть их для токенов: фон панелей #fff, подложка rgba(16,18,22,.42), радиусы 14–20, тонкие тени, шрифт Manrope/system). Подложка `.cs-backdrop{position:fixed;inset:0;z-index:...;display:flex;align-items:center;justify-content:center;background:rgba(...);padding:16px}`, окно `.cs-sheet{width:min(1240px,96vw);height:min(92vh,900px);background:#F5F5F7;border-radius:22px;overflow:hidden;display:flex;flex-direction:column;box-shadow:0 24px 80px rgba(0,0,0,.28)}`, `.cs-head` 64px с разделителем, `.cs-body{flex:1;min-height:0;display:grid;grid-template-columns:minmax(340px,430px) 1fr}`; `.cs-panel{overflow:auto;padding:18px 20px;display:flex;flex-direction:column;gap:14px;border-right:1px solid #E6E6EA;background:#fff}`; `.cs-view{overflow:auto;padding:20px 24px;display:flex;flex-direction:column;gap:12px;align-items:center;background:#EDEDF2}`; `.cs-refs{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:10px}`; `.cs-ref` — кнопка-карточка (border 1px solid #E6E6EA, radius 12, padding 6, background #fff, hover затемнение, `.is-on{border-color:#111;box-shadow:0 0 0 2px #111}`); `.cs-thumb` аспект 4/3, radius 8, overflow hidden, position relative; чипы `.cs-chip`/`.cs-layout` — pill-кнопки (border 1px solid #DADAE0, radius 999, padding 7px 13px, background #fff, font 13px; `.is-on{background:#111;color:#fff;border-color:#111}`); кнопки `.cs-primary` (background #111, цвет #fff, radius 12, padding 12px 20px, font 14px 700), `.cs-export` (border 1px solid #DADAE0, background #fff, radius 12). `.cs-stage` — белая подложка с `box-shadow:0 12px 40px rgba(0,0,0,.14); border-radius:...; overflow:hidden`, `svg{display:block;width:100%;height:100%}`. Адаптив: `@media (max-width:860px)` — `.cs-body{grid-template-columns:1fr;grid-template-rows:auto 1fr}`, окно height 96vh, `.cs-panel` без правой границы, `.cs-refs{grid-template-columns:repeat(auto-fill,minmax(92px,1fr))}`.
Данные-атрибуты (`.cs-ref[data-ref]`, `.cs-layout[data-layout]`, `.cs-primary[data-action="apply"]`, `.cs-export[data-export]`, `.cs-x`) обязательны — на них браузерный тест.

## 7. Тесты (основной агент)

`packages/core/test/composition.test.ts` и браузерный прогон `/workspace/tools/test_composition_live.mjs`.
