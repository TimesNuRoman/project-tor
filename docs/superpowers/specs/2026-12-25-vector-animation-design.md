# Векторная анимация Project Tor — дизайн модуля «Анимация»

Дата: 2026-12-25. Статус: к реализации.

## 1. Что делаем

Модуль (плагин) для создания векторных анимаций слоёв доски и экспорта их в анимированные SVG и HTML (CSS @keyframes).

- **Ядро**: модель анимации узла (`node.anim`), 13 эффектов, нормализация, применение к узлам, пресеты/параметры встроенного плагина `plug_anim`, расчёт длины контура, длительности таймлайна.
- **Экспорт**: `exportAnimatedSvg(doc, opts)` — SVG с `<style>@keyframes …</style>` и анимацией на узлах; `exportAnimatedHtml(doc, opts)` — автономная HTML-страница со встроенным этим SVG.
- **Плагин** `plug_anim` «Векторная анимация» в Библиотеке → «Плагины»: параметры + 12 пресетов, шаг `{ op:'generate', kind:'anim', … }` (движок `applyGenerateStep` → `applyAnimStep`).
- **Веб**: студия «Векторная анимация» (превью-плеер, таймлайн-скраббер, плитки эффектов, настройки выделенного слоя, список анимированных слоёв, скачивание SVG/HTML), компактная панель в Инспекторе.
- В редактор Canvas анимация не встраивается — превью идёт в студии (inline SVG из `exportAnimatedSvg`).

## 2. Модель данных

`packages/core/src/types.ts` (правит основной агент):

```ts
import type { NodeAnim } from './animation';
// в BaseNode:
anim?: NodeAnim;
```

Модуль `packages/core/src/animation.ts`:

```ts
export type AnimEffect =
  | 'fade' | 'slide' | 'zoom' | 'rotate' | 'pop' | 'pulse' | 'float'
  | 'spin' | 'shake' | 'draw' | 'reveal' | 'typewriter' | 'cascade';
export type AnimEase = 'linear' | 'ease' | 'ease-in' | 'ease-out' | 'ease-in-out' | 'back';
export type AnimDir = 'up' | 'down' | 'left' | 'right';

export interface NodeAnim {
  effect: AnimEffect;
  duration: number;   // мс, 100..20000
  delay: number;      // мс, 0..60000
  ease: AnimEase;
  loop: boolean;
  direction?: AnimDir;  // slide, reveal, cascade
  distance?: number;    // px, slide/cascade, 0..4000
  scale?: number;       // zoom/pop — стартовый масштаб 0..4; pulse — пиковый 1..3
  rotate?: number;      // градусы, rotate — стартовый угол -1080..1080
  amount?: number;      // px, float/shake — амплитуда 0..400
  stagger?: number;     // мс, cascade — пауза между детьми, 0..2000
}
```

### 2.1 Справочники (для UI и плагина)

```ts
export const ANIM_EFFECTS: { id: AnimEffect; label: string; hint: string }[];
export const ANIM_EASES: { id: AnimEase; label: string; css: string }[];
export const ANIM_DIRS: { id: AnimDir; label: string }[];
```

Списки (id | label | hint):
- fade | Появление | Плавно проявляется из прозрачности
- slide | Выезд | Появляется со сдвигом из выбранной стороны
- zoom | Масштаб | Вырастает из меньшего размера
- rotate | Поворот | Влетает с доворотом вокруг центра
- pop | Пружина | Упруго выскакивает из малого масштаба
- pulse | Пульс | Ритмично пульсирует масштабом
- float | Парение | Плавно покачивается вверх-вниз
- spin | Вращение | Бесконечно вращается вокруг центра
- shake | Дрожь | Подрагивает из стороны в сторону
- draw | Контур | Линия обводки рисуется от начала к концу
- reveal | Раскрытие | Раскрывается по маске-масштабу выбранной стороны
- typewriter | Печатная машинка | Текст печатается буква за буквой
- cascade | Каскад | Дети группы появляются по очереди

ANIM_EASES (id | label | css):
- linear | Линейно | linear
- ease | Плавно | ease
- ease-in | Разгон | ease-in
- ease-out | Торможение | ease-out
- ease-in-out | Мягкие края | ease-in-out
- back | С отскоком | cubic-bezier(0.34, 1.56, 0.64, 1)

ANIM_DIRS (id | label):
- up | Снизу вверх
- down | Сверху вниз
- left | Справа налево
- right | Слева направо

Семантика направления (единая): объект приходит/растёт ОТ этой стороны к своей позиции:
- slide: up → старт `translate(0, +distance)`; down → `translate(0, -distance)`; left → `translate(+distance, 0)`; right → `translate(-distance, 0)`; финал `translate(0,0)`.
- reveal (масштаб-раскрытие): up → `transform-origin: cx, (y+h)`, `scaleY(0)`→`scaleY(1)`; down → origin `cx, y`, `scaleY`; left → origin `(x+w), cy`, `scaleX`; right → origin `x, cy`, `scaleX`. (right = раскрывается слева направо).
- cascade: как slide, для детей контейнера.

### 2.2 Дефолты по эффектам (normalizeAnim)

```ts
export function normalizeAnim(raw: unknown, fallbackEffect?: AnimEffect): NodeAnim;
```
- `raw` — любой объект (может быть `{effect:'slide', duration:….}` или `undefined`). Не мутировать. NaN/±Infinity/строки-числа: числа приводить (`Number(v)`, при не-finite — дефолт), зажимать в границы. Неизвестный effect → `fallbackEffect ?? 'slide'`. Неизвестный ease → 'ease-out'. Неизвестный direction → 'up' (для reveal 'right').
- Общие: duration 800 (100..20000), delay 0 (0..60000), ease 'ease-out', loop false.
- fade: dur 700; slide: dur 800, direction 'up', distance 48; zoom: dur 800, ease 'back', scale 0.6; rotate: dur 900, ease 'back', rotate -90; pop: dur 700, ease 'back', scale 0.4; pulse: dur 1200, ease 'ease-in-out', loop **true если loop не задан**, scale 1.08; float: dur 2400, ease 'ease-in-out', loop true если не задан, amount 14; spin: dur 3000, ease 'linear', loop true если не задан; shake: dur 600, ease 'ease-in-out', loop true если не задан, amount 10; draw: dur 1400, ease 'ease-in-out'; reveal: dur 900, direction 'right'; typewriter: dur 1200, ease 'linear'; cascade: dur 900, direction 'up', distance 32, stagger 120.
- Возвращать только релевантные эффекту поля: база `{effect,duration,delay,ease,loop}`; slide: +direction,distance; reveal: +direction; cascade: +direction,distance,stagger; zoom/pop/pulse: +scale; rotate: +rotate; float/shake: +amount. `loop` — всегда boolean (`raw.loop === undefined ? defaultLoop : raw.loop === true || raw.loop === 'true'`).

### 2.3 Функции ядра

```ts
export interface AnimOptions {
  ids?: string[];
  effect?: string;        // эффект, 'none'|'clear' — убрать анимацию
  duration?: unknown; delay?: unknown; ease?: unknown; loop?: unknown;
  direction?: unknown; distance?: unknown; scale?: unknown; rotate?: unknown;
  amount?: unknown; stagger?: unknown;
  target?: string;        // 'auto' (ids/выделение, иначе все верхние) | 'selected' | 'all' (все верхние узлы doc.nodes)
}
export function applyAnimation(doc: Document, opts: AnimOptions): { doc: Document; affected: string[]; log: string[] };
export function applyAnimStep(doc: Document, step: Record<string, unknown>, ids?: string[]): { doc: Document; log: string[] };
export function clearAnimation(doc: Document, ids?: string[]): Document;
export function animatedNodes(doc: Document): SceneNode[];   // плоский обход, узлы с anim
export function hasAnimation(doc: Document): boolean;
export function totalDuration(doc: Document): number;       // мс; 0 если анимаций нет
export function describeAnim(anim: unknown): string;        // «Выезд · 800 мс · ease-out · цикл»
export function strokeLength(node: SceneNode): number;      // длина контура для draw, ≥1; text/image → 0
```

Правила `applyAnimation`:
- Не мутировать вход (новый doc). Узлы искать по id рекурсивно по дереву (`children`). Для обновления использовать `updateNode` из `./ops` (проверить, что он находит вложенные узлы; если нет — сделать своё неизменяемое обновление дерева).
- Цели: `target === 'all'` → `doc.nodes` (верхние); иначе `ids` (рекурсивно найденные); если `ids` пуст и `target !== 'selected'` — `doc.nodes`; если `target === 'selected'` и ids пуст — ничего не делать, `log: ['Ничего не выделено — выбери объект на доске.']`, вернуть исходный doc (та же ссылка допустима).
- `effect` в ['none','clear'] → очистить `anim` у целей (`delete`/undefined), вернуть doc и log «Анимация снята: N.».
- `rawStagger` = число из `opts.stagger` (или 120 для cascade, иначе 0), зажать 0..2000. Цель i получает `anim.delay = baseDelay + i * rawStagger`. Для эффекта cascade сохранить `stagger` в самом NodeAnim (для детей при экспорте).
- `anim = normalizeAnim({effect, duration, delay: delay + i*rawStagger, ease, loop, direction, distance, scale, rotate, amount, stagger}, effect)`; записать `{...node, anim}` (или через updateNode). НЕ трогать x/y/rotation/opacity узла.
- `affected` — id узлов, `log` — одна строка вида `'Анимация «<label>» · N объект(ов)'` (для cascade label берётся из ANIM_EFFECTS).
- `applyAnimStep`: читает из step: effect, duration, delay, ease, loop, direction, distance, scale, rotate, amount, stagger, target; `ids` из аргумента `ids`. Возвращает `{doc, log}`.
- `clearAnimation(doc, ids?)`: без ids — снять anim у всех узлов дерева; с ids — только у указанных (рекурсивно). Возвращает новый doc.
- `totalDuration(doc)`: max по animatedNodes: delay + duration; для cascade-контейнера + `(children.length-1) * stagger` (если children есть); для typewriter — delay+duration (печать уже в duration). Не меньше 0, целое.
- `strokeLength(node)`: line → hypot(w,h); rect → 2*(|w|+|h|); ellipse → Рамануджан π(3(a+b) − √((3a+b)(a+3b))), a=|w|/2, b=|h|/2; path → длина полилинии по командам d (M,L,H,V,C,S,Q,T,A,Z, абсолютные и относительные, числа с экспонентой; кривые Безье и дуги аппроксимировать 8 отрезками); polygon/star → `polygonPath(node)`/`starPath(node)` из `./geometry` и обход как path; text/image → 0. Итог clamp ≥ 0 (для draw в экспорте заменить 0 на 1). Битые d не должны давать NaN/Infinity — вернуть 0.
- Запрещено: Math.random, Date.now, внешние библиотеки, мутация входа.

### 2.4 Встроенный плагин `packages/core/src/plugins-data-anim.ts`

Экспорт: `export const ANIM_PLUGINS: Plugin[]` (один плагин).

```
id: 'plug_anim'
name: 'Векторная анимация'
description: 'Оживляет слои доски векторными анимациями: появление, выезд, масштаб, поворот, пружина, пульс, парение, вращение, дрожь, рисование контура, раскрытие, печатная машинка, каскад. Анимация хранится в узле (поле anim) и экспортируется в анимированные SVG и HTML.'
when: 'анимировать слой, анимация, движение, появление, выезд, пульс, вращение, рисование контура, typewriter, GIF-подобная анимация, оживить макет'
icon: { kind: 'emoji', value: '✨' }
tags: ['анимация','движение','вектор','генератор']
author: 'builtin', version: 1, changelog: [], createdAt/updatedAt: 1700000000000
sheetHint: 'Анимация ставится на выделенные объекты (или на все, если ничего не выбрано). Смотреть и настраивать — в студии «Анимация».'
finish: 'Проверь анимацию в студии «Анимация»: воспроизведи и при необходимости поменяй эффект или длительность.'
```

Параметры (PluginParam; все обязательные поля по схеме `plugins.ts`; id строго такие):
1. `effect` select, default 'slide', options = ANIM_EFFECTS (value=id, label=label) + `{value:'none', label:'Без анимации (снять)'}`, label 'Эффект', hint 'Тип анимации; «Без анимации» снимает её с выбранных слоёв'
2. `duration` range, default 800, min 100, max 6000, step 50, unit 'мс', label 'Длительность', hint 'Один проход эффекта'
3. `delay` range, default 0, min 0, max 3000, step 50, unit 'мс', label 'Задержка', hint 'Пауза перед началом'
4. `ease` select, default 'ease-out', options = ANIM_EASES (value=id, label=label), label 'Плавность'
5. `loop` toggle, default false, label 'Зациклить', hint 'Повторять бесконечно (иначе один проход с удержанием финала)'
6. `direction` select, default 'up', options = ANIM_DIRS, label 'Направление', dependsOn {id:'effect', in:['slide','reveal','cascade']}, hint 'Сторона, откуда появляется объект'
7. `distance` range, default 48, min 0, max 400, step 4, unit 'px', label 'Сдвиг', dependsOn {id:'effect', in:['slide','cascade']}
8. `scale` range, default 0.6, min 0.1, max 2, step 0.05, unit '×', label 'Масштаб', dependsOn {id:'effect', in:['zoom','pop','pulse']}, hint 'zoom/pop — стартовый масштаб, pulse — пиковый'
9. `rotate` range, default -90, min -360, max 360, step 5, unit '°', label 'Угол', dependsOn {id:'effect', in:['rotate']}, hint 'Стартовый угол поворота'
10. `amount` range, default 14, min 1, max 120, step 1, unit 'px', label 'Амплитуда', dependsOn {id:'effect', in:['float','shake']}, hint 'Размах колебания'
11. `stagger` range, default 0, min 0, max 600, step 20, unit 'мс', label 'Каскад', hint 'Пауза между объектами (и детьми группы для cascade)'
12. `target` select, default 'auto', label 'К каким объектам', options:
    - auto | Выбранные, иначе все
    - selected | Только выбранные
    - all | Все объекты на доске
    hint 'Без выделения «auto» анимирует все верхние объекты'
    (target в values пресетов НЕ включать)

Пресеты — ровно 12 (id | label | values; в values перечислить ВСЕ поля кроме target):
1. fade | Появление | {effect:'fade', duration:700, delay:0, ease:'ease-out', loop:false, direction:'up', distance:48, scale:0.6, rotate:-90, amount:14, stagger:0}
2. slide | Выезд | {effect:'slide', duration:800, delay:0, ease:'ease-out', loop:false, direction:'up', distance:48, scale:0.6, rotate:-90, amount:14, stagger:0}
3. zoom | Масштаб | {effect:'zoom', duration:800, delay:0, ease:'back', loop:false, direction:'up', distance:48, scale:0.6, rotate:-90, amount:14, stagger:0}
4. rotate | Поворот | {effect:'rotate', duration:900, delay:0, ease:'back', loop:false, direction:'up', distance:48, scale:0.6, rotate:-90, amount:14, stagger:0}
5. pop | Пружина | {effect:'pop', duration:700, delay:0, ease:'back', loop:false, direction:'up', distance:48, scale:0.4, rotate:-90, amount:14, stagger:0}
6. pulse | Пульс | {effect:'pulse', duration:1200, delay:0, ease:'ease-in-out', loop:true, direction:'up', distance:48, scale:1.08, rotate:-90, amount:14, stagger:0}
7. float | Парение | {effect:'float', duration:2400, delay:0, ease:'ease-in-out', loop:true, direction:'up', distance:48, scale:0.6, rotate:-90, amount:14, stagger:0}
8. spin | Вращение | {effect:'spin', duration:3000, delay:0, ease:'linear', loop:true, direction:'up', distance:48, scale:0.6, rotate:-90, amount:14, stagger:0}
9. draw | Контур | {effect:'draw', duration:1400, delay:0, ease:'ease-in-out', loop:false, direction:'up', distance:48, scale:0.6, rotate:-90, amount:14, stagger:0}
10. reveal | Раскрытие | {effect:'reveal', duration:900, delay:0, ease:'ease-out', loop:false, direction:'right', distance:48, scale:0.6, rotate:-90, amount:14, stagger:0}
11. typewriter | Печатная машинка | {effect:'typewriter', duration:1200, delay:0, ease:'linear', loop:false, direction:'up', distance:48, scale:0.6, rotate:-90, amount:14, stagger:0}
12. cascade | Каскад | {effect:'cascade', duration:900, delay:0, ease:'ease-out', loop:false, direction:'up', distance:32, scale:0.6, rotate:-90, amount:14, stagger:120}

ops: ровно один шаг:
```json
[{ "op":"generate", "kind":"anim", "effect":"{{effect}}", "duration":"{{duration}}", "delay":"{{delay}}", "ease":"{{ease}}", "loop":"{{loop}}", "direction":"{{direction}}", "distance":"{{distance}}", "scale":"{{scale}}", "rotate":"{{rotate}}", "amount":"{{amount}}", "stagger":"{{stagger}}", "target":"{{target}}" }]
```
(подстановка `{{id}}` движком `resolvePluginOps`; числа/флаги сохраняют тип)

## 3. Экспорт — `packages/core/src/export/animSvg.ts`

```ts
export interface AnimExportOptions {
  /** Форсировать бесконечный повтор для всех анимаций. */
  loop?: boolean;
  /** Заголовок HTML-страницы. */
  title?: string;
}
export function exportAnimatedSvg(doc: Document, opts?: AnimExportOptions): string;
export function exportAnimatedHtml(doc: Document, opts?: AnimExportOptions): string;
```

### 3.1 exportAnimatedSvg
- Тот же корень, что у `exportSvg`: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width height viewBox="0 0 W H">`, затем `<rect width="100%" height="100%" fill="{doc.background}" />`. Размеры и фон — из doc. Никаких внешних ссылок.
- Если анимаций нет (`hasAnimation(doc) === false`) — вывод идентичен `exportSvg(doc)` (без `<style>`).
- В начале SVG (после фонового rect) — `<style>…</style>` со всеми `@keyframes` (имена уникальны: `pta-<safeId>-<effect>`, safeId = id узла, не [A-Za-z0-9_-] → '-'; плюс суффикс индекса при коллизии).
- Рендер узлов повторяет `exportSvg` (rect, ellipse, line, path, text, image, frame/group с вложенным `<g>`), НО:
  - polygon/star — можно рендерить настоящим `<path d={polygonPath(node)|starPath(node)}>` из `../geometry` (улучшение относительно старого rect-фолбэка).
  - узел с `anim` (нормализованным `normalizeAnim`) оборачивается: `<g class="pta" style="transform-origin:{cx}px {cy}px;animation:{name} {dur}ms {easeCss} {delay}ms {iter} both">…</g>`, где cx=x+w/2, cy=y+h/2 (для reveal origin по направлению, см. 2.1), iter = (opts.loop ? 'infinite' : anim.loop ? 'infinite' : '1'). Вложенный узел сохраняет свои атрибуты (opacity, transform=rotate) — они перемножаются с анимацией обёртки.
  - **fade**: `from{opacity:0} to{opacity:1}`.
  - **slide**: `from{transform:translate(dx,dy)} to{transform:translate(0,0)}` по 2.1.
  - **zoom**: from `transform:scale(s);opacity:0` to `transform:scale(1);opacity:1`.
  - **pop**: from `transform:scale(s);opacity:0` to `transform:scale(1);opacity:1` (отскок даёт ease back).
  - **rotate**: from `transform:rotate(Rdeg);opacity:0` to `transform:rotate(0deg);opacity:1`.
  - **pulse**: `0%,100%{transform:scale(1)} 50%{transform:scale(S)}`.
  - **float**: `0%,100%{transform:translateY(0)} 50%{transform:translateY(-A px)}`.
  - **spin**: `from{transform:rotate(0deg)} to{transform:rotate(360deg)}`.
  - **shake**: `0%,100%{transform:translateX(0)} 25%{transform:translateX(-A px)} 75%{transform:translateX(A px)}` (плюс 50%{transform:translateX(0)} допустимо).
  - **reveal**: from `transform:scaleX(0)` (или scaleY) to `scaleX(1)`; origin — по 2.1 на обёртке.
  - **draw**: НЕ обёртка, а стиль на самой фигуре (только если у узла есть `stroke` и тип не text/image): `stroke-dasharray:{L} {L}; animation:{name} {dur}ms {easeCss} {delay}ms {iter} both`; keyframes: `from{stroke-dashoffset:L} to{stroke-dashoffset:0}`, L = `Math.max(1, strokeLength(node))`, формат числа `L` — с 'px' или без (CSS stroke-dashoffset в user units — без единиц корректно; stroke-dasharray — атрибут на элементе, тоже число). Для line/rect/ellipse/path/polygon/star. Если stroke нет или тип text/image — fallback к fade-обёртке.
  - **typewriter** (только text-узел): текст разбивается на символы; у каждой линии `<tspan x dy>` внутри — по `<tspan style="animation:{name} {charDur}ms linear both; animation-delay:{delay + i*charDur}ms">символ</tspan>` (пробелы оборачивать тоже, `xml:space="preserve"`), charDur = duration / chars (chars — общее число не-переводных символов, минимум 1), i — глобальный индекс символа (с `\n` счётчик не увеличивается, но влияет на dy-строку). keyframes: `from{opacity:0} to{opacity:1}`. Если тип не text — fallback к fade.
  - **cascade** (контейнер frame/group с детьми): сам контейнер не анимируется; каждый прямой ребёнок оборачивается как slide (по direction/distance) с задержкой `delay + i * stagger` (i — индекс ребёнка). Если у ребёнка своя анимация — она важнее (свой враппер). Для не-контейнера — ведёт себя как slide.
- Числа в keyframes: округлять до 2 знаков, без `NaN`/`Infinity` (битые данные → дефолты `normalizeAnim`). Экранировать атрибуты как в `svg.ts`.
- SVG-анимация проверяется в Chrome, Firefox, Safari (CSS @keyframes внутри SVG, inline и в `<img>` не обязателен). Никакого SMIL.

### 3.2 exportAnimatedHtml
Автономная страница:
```html
<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>{title||'Project Tor — анимация'}</title><style>…</style></head><body><div class="pt-stage">{exportAnimatedSvg(doc,opts)}</div></body></html>
```
CSS: `html,body{margin:0;height:100%;background:{doc.background}}` `body{display:grid;place-items:center;min-height:100vh}` `.pt-stage{width:min(100vw,{W}px)}` `.pt-stage svg{display:block;width:100%;height:auto}`.

## 4. Веб

### 4.1 `apps/web/src/lib/animUi.ts`
```ts
import { create } from 'zustand';
export const useAnimUi = create<{ open: boolean; setOpen: (v: boolean) => void }>((set) => ({ open: false, setOpen: (open) => set({ open }) }));
export function openAnimStudio(): void;
export function closeAnimStudio(): void;
```

### 4.2 `apps/web/src/components/AnimSheet.tsx` — студия «Векторная анимация»
Модальное окно (по образцу `PluginSheet.tsx` / `CmsSheet.tsx`: `.an-backdrop` + `.an-sheet`, клик по фону/Escape/× закрывают). Экспорт по умолчанию: `export default function AnimSheet()`; открывается по `useAnimUi(s=>s.open)`; если `!open` → `return null` (подключается основным агентом в App один раз).
- `const doc = useEditor(s=>s.doc); const selection = useEditor(s=>s.selection); const commit = useEditor(s=>s.commit); const select = useEditor(s=>s.select);`
- **Шапка**: иконка (Icon name="play"), `<h2>Векторная анимация</h2>`, подзаголовок «Студия движения слоёв и экспорт в SVG / HTML», кнопка закрытия `.an-close` (Icon name="close" — иконка будет добавлена основным агентом).
- **Превью**: `const svg = useMemo(() => exportAnimatedSvg(doc), [doc])` (можно подставлять разные наборы; без `<style>`-конфликтов — имена `pta-*`). `<div className="an-stage" ref={stageRef} dangerouslySetInnerHTML={{ __html: svg }} />`.
  Плеер через Web Animations API:
  - после каждого изменения svg (useEffect [svg]) собрать `const anims = svgEl.getAnimations({ subtree: true })` (обёрнуть в try; если метода нет — просто ничего), всем `a.pause(); a.currentTime = 0`, затем если `playing` → `a.play()`.
  - Кнопка play/pause (`.an-play`, Icon 'play'/'pause'): переключить `playing`; при запуске, если таймлайн у конца — сначала `currentTime = 0`. Кнопка «заново» (`.an-restart`, Icon 'rotate') → `currentTime = 0; a.play()`.
  - Скраббер: `<input type="range" className="an-seek" min=0 max={total} step=10 value={time}>` где `total = Math.max(300, totalDuration(doc))`; на onChange — `playing=false`, всем `a.pause(); a.currentTime = v`, `setTime(v)`. Во время воспроизведения rAF-цикл обновляет `time` (по `anims[0]?.currentTime`, по модулю total+1 или clamp; при отсутствии anims — 0). Показ времени `(time/1000).toFixed(1) + ' с' / (total/1000).toFixed(1) + ' с'`.
  - Если анимаций нет — вместо плеера подсказка «Выбери эффект ниже — он применится к выделенным слоям (или ко всем, если ничего не выделено).»
- **Плитки эффектов**: `ANIM_EFFECTS.map` → кнопки `.an-tile` с `data-effect={id}`: мини-глиф (inline SVG, например квадрат/круг/линия; CSS-анимация глифа `.an-glyph` по hover или постоянно — демонстрация эффекта через `.an-demo-<id>` классы в anim.css) + название + hint. Клик → `applyAnimation(doc, { ...presetFor(effect), target: 'auto' })` где `presetFor` — дефолты эффекта (можно просто `{effect}` — normalizeAnim сам подставит дефолты; но для пресетов плагина длительности чуть другие — в студии достаточно `{effect}`), `commit(next, 'анимация · ' + label)`. Плитка активна (`.is-on`), если у выделенного узла (selection[0]) анимация с этим effect.
- **Настройки выделенного слоя** (если у `selection[0]` есть `anim`): карточка `.an-settings`: заголовок с именем слоя; поля:
  - длительность `range 100..6000 step 50` + число;
  - задержка `range 0..3000 step 50`;
  - плавность `select` (ANIM_EASES);
  - зациклить `toggle` (checkbox);
  - по эффекту (условия как в п. 2.4): направление select (slide/reveal/cascade), сдвиг range 0..400 (slide/cascade), масштаб range 0.1..2 step 0.05 (zoom/pop/pulse), угол range -360..360 step 5 (rotate), амплитуда range 1..120 (float/shake), каскад range 0..600 step 20 (cascade);
  - кнопка «Снять анимацию» → `clearAnimation(doc, [id])`.
  Каждое изменение: `const cur = normalizeAnim(node.anim); const patch = {...cur, [field]: value}; commit(applyAnimation(doc, { ids: [id], target: 'selected', ...patch }).doc, 'анимация · ' + node.name)` (или через `applyAnimation` с полным набором полей; проверить, что normalizeAnim не теряет поля эффекта).
- **Список анимированных слоёв** `.an-list`: `animatedNodes(doc)` — строки `.an-item` (активная при selection). В строке: имя слоя, `describeAnim(node.anim)`, кнопка-корзина (Icon 'trash') с `onClick={(e)=>{e.stopPropagation(); commit(clearAnimation(doc,[id]), 'анимация · снять');}}`. Клик по строке → `select([id])`.
- **Подвал** `.an-foot`: кнопки «Скачать SVG» (`exportAnimatedSvg(doc)` → файл `animation.svg`, type `image/svg+xml`), «Скачать HTML» (`exportAnimatedHtml(doc)` → `animation.html`, `text/html;charset=utf-8`), «Готово» (закрыть). Скачивание: `const blob = new Blob([text], {type}); const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=name; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href), 2000)`. Кнопки с `data-export="svg"` / `data-export="html"`, `.an-primary` для HTML.
- Импорты из `@panel/core`: `ANIM_EFFECTS, ANIM_EASES, ANIM_DIRS, applyAnimation, clearAnimation, animatedNodes, describeAnim, totalDuration, normalizeAnim, hasAnimation, exportAnimatedSvg, exportAnimatedHtml`; из `../state` — `useEditor`; из `../lib/animUi` — `useAnimUi, closeAnimStudio`.

### 4.3 `apps/web/src/components/AnimTools.tsx` — панель в Инспекторе
`export function AnimTools({ ids }: { ids: string[] })`.
- Если `ids.length === 0 && !hasAnimation(doc)` → `return null`.
- `<div className="field an-tools">` с `<label>Анимация</label>`:
  - сетка компактных плиток `.an-tile.is-sm` (data-effect) из ANIM_EFFECTS с названиями (hint — в title); клик → `applyAnimation(doc, { ids, effect, target: 'auto' })`, `commit`, `select(ids)`; активная — если у первого выделенного этот эффект.
  - если у первого выделенного есть анимация — строка `describeAnim` + кнопка «Снять» (clearAnimation) .
  - кнопка `.an-open` «Студия анимации…» с Icon name="play" → `openAnimStudio()`.

### 4.4 Стили — `apps/web/src/styles/anim.css` (импортируется основным агентом в main.tsx)
Светлая тема, шрифт Helvetica/system, без эмодзи, свои SVG-иконки. Переменные и палитру взять из `apps/web/src/styles/projects.css` (там определены `.ps-*`, `.gen-*`, кнопки/поля; использовать те же var(--…) или конкретные светлые цвета #fff/#f5f5f7/#0b0b0b/#e6e6ea/#a1a1aa, акцент #1c1c1e или существующий). Классы: `.an-backdrop, .an-sheet, .an-head, .an-title, .an-sub, .an-close, .an-body, .an-stage, .an-bar, .an-play, .an-restart, .an-seek, .an-time, .an-effects, .an-tile, .an-tile.is-sm, .an-tile.is-on, .an-glyph, .an-settings, .an-row, .an-range-row, .an-num, .an-select, .an-switch, .an-list, .an-item, .an-item.is-on, .an-item-trash, .an-empty, .an-ghost, .an-primary, .an-foot, .an-open, .an-tools` + keyframes демо-глифов `.an-demo-fade`, `.an-demo-slide` и т.п. (можно один набор через `animation` на `.an-tile:hover .an-glyph` с разными keyframes на `.an-tile[data-effect="…"] .an-glyph`).
Студия: `position: fixed; inset: 0; z-index: …` (посмотреть z-index окон в projects.css, взять выше); `.an-sheet` — белая карточка `max-width: 1040px; width: calc(100vw - 48px); max-height: calc(100vh - 48px); overflow: auto; border-radius: 20px; box-shadow…`; адаптив: на ширине < 860px — одна колонка. `.an-stage` — сцена с фоном `#f5f5f7` (или тёмным — как в документе: можно `style={{background: doc.background}}`? нет, пусть всегда светлая #f5f5f7 с рамкой), `aspect-ratio` подгонять по `doc.size` (inline style `aspectRatio: doc.size.w + ' / ' + doc.size.h`), `svg{display:block;width:100%;height:100%}`, `overflow:hidden`.

## 5. Что правит основной агент (исполнителям НЕ трогать)
`types.ts`, `index.ts`, `plugins-data.ts`, `generator.ts`, `tools.ts`, `LibraryScreen.tsx`, `App.tsx`, `Inspector.tsx`, `main.tsx`, `Icon.tsx`, `lib/library.ts`, `PluginSheet.tsx`, `CommandPalette.tsx`. Тесты гоняет и коммитит/деплоит только основной агент.

## 6. Критерии приёмки
1. `npm run test -w @panel/core` зелёные (новые тесты: `test/animation.test.ts` — нормализация, applyAnimation/clearAnimation/applyAnimStep/totalDuration/strokeLength/описание, плагин plug_anim: 12 пресетов, sanitizeParams/sanitizePresets/resolvePluginOps → шаг kind:'anim', `test/anim-export.test.ts` — анимированный SVG/HTML, keyframes всех 13 эффектов, draw, typewriter, cascade, статический фолбэк, экранирование, битые данные).
2. `npm run build -w @panel/web` без ошибок TS.
3. Браузер: из Библиотеки карточка «Векторная анимация» открывает студию; плитка ставит анимацию на выделенный слой; превью проигрывается; скачиваются SVG и HTML, которые анимируются в браузере; ошибок в консоли нет.
