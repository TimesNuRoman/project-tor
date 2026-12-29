# Тон, цвет и детали уровня Lightroom/Photoshop: спецификация

Дата: 2026-12-24. Статус: проектирование, исходники не меняются.

Объект: новые фото-инструменты ядра и три плагина Библиотеки поверх них:
- `plug_photo_tone` — «Тон и свет»;
- `plug_photo_color` — «Цветокоррекция»;
- `plug_photo_detail` — «Детали и шум».

Новые модули ядра: `packages/core/src/photoTone.ts`, `packages/core/src/photoDetail.ts`; `packages/core/src/photoColor.ts` расширяется новыми экспортами (существующие функции не меняются). Общий слой размытия и санитайзеров живёт в `photoTone.ts` (экспорт `boxBlurFloat`, `blurLumaFast`) и реэкспортируется для `photoDetail.ts`.

Связанные файлы: `packages/core/src/photo.ts` (PixelImage, clamp, parseHex, cloneImage), `photoFx.ts` (box-размытие, gradePhoto — для образца стиля), `photoColor.ts` (rgbToHsv, hsvToRgb, recolorHue), `apps/web/src/lib/photoTool.ts` (action-роутер), `apps/web/src/lib/photo.ts` (applyPhotoOp, PhotoOp), `apps/web/src/components/PluginSheet.tsx`, `packages/core/src/plugins-data-photo.ts`, `plugins.ts`, `tools.ts`.

Общие ограничения дизайна:
- только детерминированный JS над `PixelImage` / `Float32Array`, без WASM, ML, воркеров и внешних библиотек;
- вход не мутируется: каждая функция возвращает новый буфер (`cloneImage`/новая копия);
- нет `Math.random`, `Date.now`, зависимости от порядка обхода `Map`/`Object`; сортировки — с тай-брейком по индексу; один вход — побайтно один выход;
- числа опций через санитайзер: `NaN`/не-число → дефолт, `±Infinity` → граница диапазона, дробные допустимы; координаты/точки кривой нечисловые — отбрасываются;
- бюджеты: на 12 Мп (4000×3000) любое действие ≤ 4 с на среднем ноутбуке; пространственные шаги — только O(N) (интегральное размытие, даунсэмпл базы), никаких O(N·r²);
- «identity»-вызов (все параметры нулевые/отсутствуют) возвращает копию, побайтно равную входу, и не запускает пространственные циклы.

## 1. Что делает инструмент идеальным

### 1.1 `plug_photo_tone` — «Тон и свет» (Lightroom Basic + Tone Curve + локальный HDR)

Идеальный инструмент:
- одной операцией закрывает свет: экспозиция в стопах, контраст S-кривой, уровни (вход/выход чёрного-белого, гамма), кривые по RGB и по яркости;
- тени/света двигаются тональными масками с размытием, поэтому подъём теней не даёт светлого ореола на границе «тёмное/светлое», а спад светов не делает серую кайму;
- локальный HDR: база отделяется размытием, база сжимается к середине, детали возвращаются — кадр становится «объёмным» без галло и пересвета;
- clarity усиливает только средние тона (вес 4·L·(1−L)), не трогая чёрное, белое и кожу по краям; dehaze снимает дымку по тёмному каналу и умеет добавлять её обратно (отрицательное значение);
- все тональные шаги (экспозиция, контраст, уровни, кривые) собираются в одну таблицу 256 значений на канал — быстро и без потери точности;
- auto-режим (пресет «Автотон») сам считает чёрную/белую точки по перцентилям, гамму по медиане и подсказки по теням/светам;
- пресеты: «Автотон», «HDR-пейзаж», «Портрет», «Плёнка», «Мягкий» — каждый разложим на те же поля;
- дефолт (все нули, пресет `none`) ничего не меняет; повторное применение не деградирует картинку сильнее, чем задано параметрами.

### 1.2 `plug_photo_color` — «Цветокоррекция» (Lightroom Color + HSL + Split Toning + Gradient Map)

Идеальный инструмент:
- баланс белого temp/tint в понятных единицах и «авто» по нейтральным пикселям (gray-world с отбраковкой насыщенных), без ухода кожи в зелень;
- vibrance поднимает насыщенность недонасыщенных пикселей и щадит уже насыщенные и кожу (диапазон оттенков 15–50°); saturation — линейный общий;
- HSL-миксы по 8 диапазонам оттенков (красный/оранжевый/жёлтый/зелёный/бирюза/синий/пурпур/маджента) с мягкими весами (косинусное окно, соседние диапазоны перекрываются и нормируются), поэтому границы цветов не «рвутся»;
- готовые цели: кожа (оранжево-красный), зелень, небо — по одному выбору диапазона;
- split toning (отдельный оттенок и насыщенность для теней и светов, баланс, сила) и gradient map по двум/нескольким опорным цветам для стилизации;
- цветовой баланс по тональным зонам (тени/полутона/света, три оси cyan-red, magenta-green, yellow-blue);
- пресеты: «Естественный», «Портрет», «Пейзаж», «Кино», «Плёнка»;
- дефолт ничего не меняет; полностью прозрачные пиксели не трогаются; серый (s < 0.05) не получает цветных сдвигов.

### 1.3 `plug_photo_detail` — «Детали и шум» (Lightroom Detail + Noise Reduction)

Идеальный инструмент:
- шумоподавление яркости — edge-preserving guided-фильтр (по себе): гладкие области усредняются, края остаются резкими; хранитель деталей возвращает часть высокочастотной текстуры;
- шумоподавление цвета — отдельно по Cb/Cr, чтобы цветной шум ушёл, а яркостные детали не поплыли;
- умная резкость: unsharp по яркости с порогом (не усиливать шум в ровных местах) и ограничением ореолов (переколебание ограничено запасом до 0/1, нет белых и чёрных каёмок), сила, радиус и порог раздельно;
- микроконтраст/локальный контраст малым радиусом — «объём» фактуры (ткань, листва) без галло;
- комбинированное действие `detail` применяет шаги в фиксированном порядке: шумодав → микроконтраст → резкость;
- пресеты: «Портрет мягкий», «Пейзаж чёткий», «Ночь», «Архитектура», «Киноплёнка»;
- дефолт (нули) ничего не меняет; радиусы масштабируются от размера кадра; на 12 Мп укладывается в бюджет за счёт интегральных размытий.

## 2. Алгоритмы

### 2.0 Общий инфраструктурный слой (photoTone.ts)

**Санитайзеры.** `numOpt(v, def, lo, hi)`: `typeof v !== 'number' || Number.isNaN(v)` → `clamp(def, lo, hi)`; `±Infinity` → ближайшая граница; иначе `clamp(v, lo, hi)`. `unit01(v, def)` = `numOpt(v, def, 0, 1)`. Флаги: `v === true`. Объекты: не объект/массив → дефолт.

**Проверка размеров.** `dims(img)`: `width/height` — конечные целые ≥ 0 (иначе 0). Если `width*height*4 > data.length` — работаем только по `floor(data.length/4)` пикселям (защита от битого буфера); пустая картинка возвращается копией. `hasAlpha = ∃ i: data[i+3] !== 255` — определяется одним проходом до пространственных шагов.

**Линейность и гамма.** `lum(r,g,b) = 0.2126r + 0.7152g + 0.0722b` (каналы 0..1, как в `adjustPhoto`). Для экспозиции — sRGB-декод/энкод: `dec(v)= v ≤ 0.04045 ? v/12.92 : ((v+0.055)/1.055)^2.4`; `enc(v)` обратная.

**Box-размытие `boxBlurFloat(src: Float32Array, w, h, r, passes=2, weights?: Float32Array): Float32Array`** — сепарабельное, O(N):
1. По строкам: интегральный массив `Float64Array(w+1)` (нулевая ячейка 0), сумма окна `[x−r, x+r]` с зажимом границ; деление на фактическую длину окна `(x+r_clamped) − (x−r_clamped) + 1`. Аналог по столбцам. `r = max(1, floor(r))`.
2. Если передан `weights` (альфа 0..1, для полупрозрачных картинок) — то же для `src*weights` и `weights`; результат = сумма1/сумма2 при `сумма2 > 1e-6`, иначе исходное. Это убирает «чёрную» кайму от скрытых прозрачных пикселей.
3. `passes` повторов (2–3) дают близкое к гауссу ядро; каждый проход O(N), суммарно O(N·passes).

**Быстрая база `blurLumaFast(L, w, h, r, alpha?): Float32Array`** — для больших радиусов: если `r ≤ 16` → `boxBlurFloat(L,w,h,r,2)`. Иначе `s = clamp(ceil(r/8), 2, max(2, floor(min(w,h)/8)))`: блок-даунсэмпл `s×s` средним (O(N)), `boxBlurFloat` с радиусом `max(1, round(r/s))` на уменьшенной сетке (O(N/s²)), билинейный апсемпл обратно (O(N)). Итог O(N), память ≤ `w*h + (w/s)*(h/s) + w*h` Float32. Радиус в пикселях исходника сохраняется.

**Масштаб радиуса от кадра.** `scaleOf(img) = clamp(min(w,h)/1000, 0.25, 4)`. Радиусы, заданные пользователем в «пикселях 1000px», умножаются на `scaleOf` и зажимаются в свой cap. Внутренние радиусы (тени/света, clarity, HDR, шумодав) заданы долей короткой стороны и тоже зажаты.

**Альфа-контракт.** Полностью прозрачный пиксель (`a = 0`) не меняется (RGB и A пишутся как были). Полупрозрачный (1..254) обрабатывается как непрозрачный: цвет считается по его RGB, альфа сохраняется. Пространственные операции размывают только RGB/яркость; при наличии альфы используется `weights`, но сама альфа никогда не размывается. Прозрачные пиксели входят в гистограммы/авто-расчёты только как «пропуск» (при доле непрозрачных < 1% авто-шаги пропускаются).

**Крайние значения.** Все промежуточные величины перед записью в байт проходят `clamp(v, 0, 1) * 255` с `Math.round` (через `Uint8ClampedArray` — округление к ближайшему). Деление — только с защитным `max(знаменатель, 1e-6)`. Нулевой радиус → шаг пропускается. `w*h = 0` → копия.

**Детерминизм.** Одинаковый вход и опции — одинаковая последовательность операций float64/float32; накопление в box-размытии — в `Float64` по индексу слева направо; никаких параллельных редукций и случайных выборок. Сортировки — `(значение, индекс)`.

### 2.1 Кривые (монотонная интерполяция → LUT 256)

Вход: `points: Array<{x:number; y:number}>` (0..255, дробные допустимы).
1. Нормализация: отбросить не-объекты и точки с нечисловыми `x/y`; `x=clamp(x,0,255)`, `y=clamp(y,0,255)`; отсортировать по `x` (при равенстве — по исходному индексу); дубли `x` схлопнуть, оставив последнюю по порядку; если точек < 2 или `x[last] === x[0]` → таблица идентичность.
2. Кромки: если `x[0] > 0` добавить `(0, y[0])`; если `x[last] < 255` добавить `(255, y[last])` (за пределами крайних точек — горизонтальное продолжение).
3. Наклоны (Fritsch–Carlson): `h_i = x_{i+1} − x_i`, `d_i = (y_{i+1} − y_i)/h_i`. `m_0 = d_0`, `m_{n−1} = d_{n−2}`; для внутренних: если `d_{i−1}·d_i ≤ 0` → `m_i = 0`, иначе `m_i = 3(h_{i−1}+h_i) / ((2h_i+h_{i−1})/d_{i−1} + (h_i+2h_{i−1})/d_i)`. Затем ограничить: `m_i = sign·min(|m_i|, 3|d_{i−1}|, 3|d_i|)` (`sign = sign(d_i)`); для концов — `|m_0| ≤ 3|d_0|`, `|m_{n−1}| ≤ 3|d_{n−2}|`. Это гарантирует монотонность (нет «выбросов» между точками).
4. `evalCurve(points, x)`: найти сегмент (указатель движется монотонно при обходе x = 0..255), `t = (x − x_i)/h_i`, кубический Эрмит `y = h00·y_i + h10·h_i·m_i + h01·y_{i+1} + h11·h_i·m_{i+1}`, где `h00=2t³−3t²+1, h10=t³−2t²+t, h01=−2t³+3t², h11=t³−t²`. Результат зажать в 0..255.
5. LUT: `lut[k] = round(evalCurve(points, k))`, k = 0..255; таблица неубывающая (следствие монотонности). Если таблица совпала с `lut[k]=k` — шаг считается identity.
6. Применение: `out_rgb = lut[in_rgb]` для каждого канала; LUT строится один раз. Сложность O(256 + N), память o(N) (256 байт/канал).

Кривая по яркости (`luma`): строится своя LUT 256; на пикселе `L = lum(r,g,b)·255`, `delta = lutLuma[round(L)] − L` (дробная добавка, `round` только для индекса), `c' = clamp((c·255 + delta)/255, 0, 1)` для r,g,b. Сложность O(N).

### 2.2 Уровни и экспозиция

`levels: { inBlack=0, inWhite=255, gamma=1, outBlack=0, outWhite=255 }`. Для входа `v` (0..255, float):
- если `inWhite − inBlack < 1` → шаг пропускается (защита от деления на ноль);
- `t = clamp((v − inBlack)/(inWhite − inBlack), 0, 1)`; `t = pow(t, 1/gamma)` (`gamma` зажат 0.1..10); `v' = outBlack + t·(outWhite − outBlack)`; зажать 0..255.
Складывается в общую LUT (2.3).

Экспозиция: `stops = numOpt(exposure, 0, −2, 2)`; `v' = enc(clamp(dec(v/255)·2^stops, 0, 1))·255`. Складывается в LUT.
Контраст: `c = numOpt(contrast, 0, −1, 1)`; S-кривая через тот же `evalCurve` по 4 точкам `(0,0), (64, 64 − 30c), (191, 191 + 30c), (255,255)` — монотонна при |c| ≤ 1; при `c = 0` точная идентичность. Складывается в LUT.

### 2.3 Сборка общей тональной LUT (`buildToneLuts`)

Порядок сложения (фиксирован): экспозиция → контраст → уровни → `curves.rgb` → `curves.r/g/b`. Для каждого входа `i = 0..255`:
1. `v = i` (float, 0..255);
2. экспозиция (если `stops ≠ 0`): `v = enc(clamp(dec(v/255)·2^stops,0,1))·255`;
3. контраст (если `c ≠ 0`): `v = evalCurve(contrastPts, v)`;
4. уровни (если есть отличия от дефолта): по 2.2;
5. `curves.rgb` (если ≥ 2 точек): `v = evalCurve(rgb, v)`;
6. канальные: для R — `curves.r`, для G — `curves.g`, для B — `curves.b` (если заданы).
Результат: три `Uint8Array(256)` (`lutR/lutG/lutB`), запись `round(clamp(v,0,255))`. Если в opts нет ни одного активного тонального шага — LUT идентичности (не строим, шаг пропускается).
Когда кривая применяется как отдельная функция `applyToneCurve`, порядок тот же без экспозиции/уровней.

### 2.4 Тени и света (тональные маски + размытие)

Параметры `shadows, highlights` ∈ [−1, 1]. Считается по картинке после LUT (чтобы маски соответствовали тому, что видит глаз):
1. `L[i] = lum(r,g,b)` (0..1) во `Float32Array`; для прозрачных пикселей `L` копируется, но они исключаются из размытия (weights).
2. Маски: `wS = 1 − smoothstep(0.0, 0.55, L)` (1 на чёрном, 0 на светлее 0.55); `wH = smoothstep(0.45, 1.0, L)` (1 на белом); `smoothstep(a,b,x)=t²(3−2t), t=clamp((x−a)/(b−a),0,1)`.
3. Размытие масок: `rSH = clamp(round(0.01·min(w,h)), 2, 32)`; `boxBlurFloat(wS, w, h, rSH, 2, alphaWeights)` (аналогично `wH`). Радиус растёт с кадром, но мал: на 12 Мп r ≈ 30.
4. Применение (по каналу `c`, коэффициент: тени 0.55, света 0.45):
   - тени `s > 0`: `c += s·0.55·wS·(1 − c)`; `s < 0`: `c += s·0.55·wS·c`;
   - света `h > 0`: `c += h·0.45·wH·(1 − c)`; `h < 0`: `c += h·0.45·wH·c`.
   Все каналы получают одинаковую добавку — оттенок сохраняется; положительный подъём защищён от пересвета множителем `(1 − c)`, отрицательный — от провала в чёрное множителем `c`.
Сложность O(N) (построение масок + 2 размытия 2 прохода + применение); при `shadows = highlights = 0` шаг полностью пропускается.

### 2.5 Clarity (локальный контраст средних тонов)

`clarity = numOpt(clarity, 0, −1, 1)`; при 0 — пропуск.
1. `L = lum` (Float32, 0..1); `rC = clamp(round(0.02·min(w,h)), 2, 48)`; `base = blurLumaFast(L, w, h, rC, weights)`.
2. Вес средних тонов по базе: `w = clamp(4·base·(1−base), 0, 1)` (0 на чёрном/белом, 1 на 0.5).
3. `delta = clarity·0.7·(L − base)·w`.
4. Ко всем каналам: `c' = clamp(c + delta, 0, 1)`. Альфа не меняется, прозрачные пропускаются.
Галло ограничены: на краях `|L − base|` мало из-за размытия, а `w` гасит зоны у 0 и 1.
Сложность O(N): маска + `blurLumaFast` (O(N) при любом радиусе) + проход.

### 2.6 Локальный HDR (база/деталь, `hdr: { strength=0, detail=0, radius? }`)

`strength ∈ [0,1]`, `detail ∈ [0,1]`; если оба 0 — пропуск.
1. `rH = clamp(round(opts.radius ?? 0.06·min(w,h)), 4, 96)`; `base = blurLumaFast(L, w, h, rH, weights)`; `detailMap[i] = L[i] − base[i]`.
2. Сжатие базы: `k = strength·0.6`; `b' = 0.5 + (b − 0.5)·(1 − k)` — тянет тёмное вверх, светлое вниз к середине (тон-маппинг, а не клэмп).
3. Возврат деталей: `L' = clamp(b' + detailMap·(1 + detail·0.8), 0, 1)`.
4. Восстановление цвета: `gain = clamp(L' / max(L, 1e-3), 0.25, 4)`; если `L < 0.004` — пиксель не меняется (шум в чёрном не разгоняем); `c' = clamp(c·gain, 0, 1)`. Равный gain по каналам сохраняет оттенок; радиус базы большой, поэтому ореолов на контрастных границах нет.
5. При `strength = 0, detail > 0` — только усиление деталей (k=0), при `detail = 0` — только сжатие базы.
Сложность O(N): одна база `blurLumaFast` + два прохода. Память: 2·N Float32.

### 2.7 Dehaze (тёмный канал)

`dehaze = numOpt(dehaze, 0, −1, 1)`.
- `dehaze > 0` (снятие дымки):
  1. `dark[i] = min(r,g,b)` (0..1). Эрозия 3×3 ( min по окну — сепарабельно по строкам и столбцам, O(N) ) — сглаживает шум тёмного канала.
  2. Оценка атмосферного света `A`: гистограмма `dark` (256 корзин, по непрозрачным пикселям); порог `tA` — наибольший t, при котором доля пикселей с `dark ≥ t/255` ≥ 0.001 (верхний 0.1%). Второй проход: средний RGB пикселей с `dark ≥ tA/255`, выборка с шагом `stride = max(1, floor(N/200000))` (детерминированно). Если таких пикселей нет или `min(A) < 0.05` → шаг пропускается (дымки нет).
  3. Передача: `t[i] = clamp(1 − 0.95·dark[i]/min(A), t0, 1)` (`t0 = 0.1`); размыть `t` через `boxBlurFloat(t, w, h, clamp(round(0.01·min(w,h)), 1, 16), 2, weights)` (убирает блочность от мин-фильтра).
  4. Восстановление: `J = (I − A)/max(t, t0) + A`; `out = I + dehaze·(J − I)`; зажать 0..1. `dehaze = 1` — полное снятие, 0.5 — половина.
- `dehaze < 0` (добавить дымку): оценка A не нужна — `out = I + (−dehaze)·0.35·(A₀ − I)`, где `A₀ = [0.82, 0.85, 0.88]` (светлая дымка); плюс мягкое поднятие чёрного `out = 0.12·(−dehaze) + out·(1 − 0.12·(−dehaze))`. Это дешёвый O(N)-проход.
Сложность O(N) (эрозия + 2 размытия + проходы), память 3·N Float32. Нечисловые/огромные `A` не возможны (A — среднее байтовых значений).

### 2.8 Автотон (`autoTone(img)`)

Только анализ, буфер не меняется:
1. Выборка: `stride = max(1, floor(N/100000))`, только пиксели с `alpha > 0`. Гистограмма яркости `L = lum` по 256 корзинам.
2. `black = перцентиль 0.5%`, `white = перцентиль 99.5%` (кумулятивная сумма, индекс первой корзины, где доля ≥ p). Если `white − black < 16` → уровни не нужны (`inBlack=0, inWhite=255`).
3. Медиана `m` по гистограмме; после уровней `tm = (m − inBlack)/(inWhite − inBlack)`; `gamma = clamp(log(0.5)/log(max(tm, 0.02)), 0.7, 1.6)`.
4. `shadowShare = доля L < 0.15`; `highShare = доля L > 0.85`. `shadows = shadowShare > 0.45 ? 0.25 : 0`; `highlights = highShare > 0.45 ? −0.3 : 0`; `contrast = 0.08` при `white−black < 40` (плоский кадр), иначе 0.
5. Возврат `{ inBlack, inWhite, gamma, shadows, highlights, contrast, exposure: 0 }` — все числа конечны, зажаты.
Если непрозрачных пикселей < 1% → все нули/дефолты (применение = identity). Сложность O(N) со страйдом ≤ 100k → фактически O(N/stride) ≈ O(100k).
`applyTonePreset(img, 'auto')` = `tonePhoto(img, { ...autoTone(img), presetAuto: true })`; если результат совпал с входом — действие сообщает «уже сбалансировано» (skip).

### 2.9 Цвет: баланс белого (photoColor.ts)

`whiteBalance(img, { temp=0, tint=0 })` ∈ [−1,1]:
- `temp > 0` — теплее: `r' = r·2^{temp·0.35}`, `b' = b·2^{−temp·0.35}`; `g` без изменений.
- `tint > 0` — пурпур: `g' = g·2^{−tint·0.28}`.
- LUT на канал (256 значений) — O(256 + N); `temp = tint = 0` → копия.
- Авто (`autoWhiteBalance(img)`): выборка `stride = max(1, floor(N/65536))` по пикселям с `alpha > 0` и `s_hsv ≤ 0.35` (не насыщенные). Средние `(mr,mg,mb)`; если пикселей < 50 → нули. Желаемые усиления `gr = mg/mr`, `gb = mg/mb`, `gg = mg/√(mr·mb)`; `temp = clamp(log2(gr/gb)/0.7, −1, 1)`; `tint = clamp(−log2(gg)/0.28, −1, 1)`. Возврат `{ temp, tint }`; применение — через `whiteBalance`.
Сложность O(N) (стоимость LUT-цикла).

### 2.10 Vibrance / Saturation

`vibrancePhoto(img, { vibrance=0, saturation=0 })` ∈ [−1,1]:
1. `lum = 0.2126r+0.7152g+0.0722b`; `mx = max(r,g,b)`, `mn = min(r,g,b)`, `s = mx > 0 ? (mx−mn)/mx : 0`.
2. Защита кожи: по HSV-оттенку `h` (0..360) вес `wSkin = 0.5·(1 + cos(π·clamp(круговая_дистанция(h, 30°)/20°, 0, 1)))` (полный в 10..50°, спадает к 0±20°), умножается на индикатор `s ∈ [0.15, 0.7]`.
3. `factor = 1 + vibrance·0.9·(1 − s)·(1 − 0.6·wSkin) + saturation`; `factor = clamp(factor, 0, 3)` (при `saturation = −1` → 0, ч/б).
4. `c' = clamp(lum + (c − lum)·factor, 0, 1)` — одинаковый factor для r,g,b, светлота сохраняется; серый (`s < 0.05`) factor не влияет (c ≈ lum).
5. `vibrance = saturation = 0` → копия. Сложность O(N) (одна RGB→HSV только для wSkin; оптимизация: считать HSV только при `vibrance ≠ 0`).

### 2.11 HSL-миксы

8 диапазонов (центр `c_k`°, полуширина 60°, параметры `hue, saturation, luminance` ∈ [−1,1]): красный 0, оранжевый 30, жёлтый 60, зелёный 120, бирюза 180, синий 225, пурпур 270, маджента 315. Цели: «кожа» = оранжевый + часть красного (отдельного параметра не нужно — пресет задаёт `orange`; для агента доступен `skin: true` как синоним `orange` при малом `hue`). Веса:
- круговая дистанция `d = |h − c_k|` по модулю 360; `w_k = 0.5·(1 + cos(π·clamp(d/60, 0, 1)))`; сумма `S = Σ w_k` (≈ 1..1.5); нормировка `w_k' = w_k/S` — никаких перелётов на стыках, плавное наложение.
- Пиксель с `s < 0.05` (серый) не обрабатывается вовсе.
Применение (HSV):
1. `h' = h + 30°·Σ w_k'·hue_k` (приводится в 0..360).
2. `sat = clamp(s·(1 + Σ w_k'·sat_k), 0, 1)` (sat = −1 → 0).
3. `val = v`; `lumAdj = Σ w_k'·lum_k`; `val' = clamp(v + lumAdj·0.5·(lumAdj > 0 ? (1−v) : v), 0, 1)`.
4. Обратно в RGB; альфа не меняется; `s < 0.05` — без изменений.
Сложность O(N), одно RGB→HSV→RGB на пиксель. Все нули → копия.

### 2.12 Split toning

`{ shadowHue=0..360, shadowSat=0..1, highlightHue, highlightSat, balance=−1..1, strength=0..1 }`:
1. `p = 0.5 + balance·0.25` (точка баланса 0.25..0.75); `wS = clamp(1 − L/p, 0, 1)`; `wH = clamp((L − p)/(1 − p), 0, 1)`; `L = lum`.
2. Цвета тонов: `CS = hsvToRgb(shadowHue, 1, 1) / 255` (существующий `hsvToRgb` даёт 0..255 — делим на 255), `CH = hsvToRgb(highlightHue, 1, 1) / 255`.
3. Для каждого канала: `out = c + strength·wS·shadowSat·0.45·(CS_c − 0.5) + strength·wH·highlightSat·0.45·(CH_c − 0.5)`; зажать 0..1.
Центрирование на 0.5 сохраняет среднюю яркость; вклад «цвет−0.5» не красит серый насквозь. Если `strength = 0` или обе sat = 0 → копия. O(N).

### 2.13 Gradient map

`{ stops: Array<{ pos: number; color: string }>, strength=1 }`:
1. Нормализация: `pos` clamp 0..1, цвета через `parseHex` (невалидный → 000000); сортировка по `pos`, дубли схлопнуть (последний); если `stops` пуст → копия; если одна точка — плоский цвет; добавить (0, first.color), (1, last.color), если край не задан.
2. LUT 256 (три канала): `x = k/255`; найти сегмент, `t = (x − p0)/(p1 − p0)`; линейная интерполяция RGB 0..255.
3. Пиксель: `i = round(lum(r,g,b)·255)`; `M = LUT[i]`; `c' = clamp(c + strength·(M_c − c), 0, 1)`; `strength = 1` → полная замена, 0 → копия.
O(N), LUT 768 байт. Альфа не меняется; прозрачные пропускаются.

### 2.14 Цветовой баланс по тональным зонам

`{ shadows?: [cr, mg, yb], midtones?: [...], highlights?: [...], preserveLum?: true }`, элементы ∈ [−1,1]:
1. Маски (по `L`): `wS = 1 − smoothstep(0, 0.5, L)`; `wH = smoothstep(0.5, 1, L)`; `wM = 1 − wS − wH` (не может быть < 0, т.к. в [0.5] обе 0; clamp).
2. `d = wS·shadows + wM·midtones + wH·highlights` (вектор из 3).
3. `r' = r + d0·0.25` (cyan↔red), `g' = g + d1·0.25` (magenta↔green), `b' = b + d2·0.25` (yellow↔blue); зажать 0..1.
4. `preserveLum !== false`: `lumBefore = lum(r,g,b)`, `lumAfter = lum(r',g',b')`; если `lumAfter > 1e-6`: `c'' = clamp(c'·lumBefore/lumAfter, 0, 1)` (сохранить яркость, менять только цвет; при желании `preserveLum=false` — без масштаба).
O(N) (2 smoothstep на пиксель). Все нули → копия.

### 2.15 Шумоподавление (photoDetail.ts)

`denoisePhoto(img, { luminance=0..100, color=0..100, detail=0..100 })`:
1. `Y = 0.2126r+0.7152g+0.0722b`, `Cb = (b − Y)·0.564`, `Cr = (r − Y)·0.713` (0..1 шкала; обратимо: `b = Y + Cb/0.564`, `r = Y + Cr/0.713`, `g = (Y − 0.2126r − 0.0722b)/0.7152`; clamp на выходе). Хранение: 3 Float32 по N.
2. Цветной шум: `rC = clamp(round(1 + 3·min(w,h)/1500), 1, 8)`; `aC = color/100`; `Cb' = Cb + aC·(boxBlurFloat(Cb, rC, 2, weights) − Cb)`, аналогично Cr. Если `aC = 0` — пропуск (Cb,Cr остаются).
3. Яркостный шум (guided filter с самонаправлением, O(N)):
   - `rL = clamp(round(1 + (luminance/100)·(2 + 6·min(w,h)/1500)), 1, 12)`;
   - `meanI = boxBlur(Y, rL, 1)`; `meanII = boxBlur(Y², rL, 1)`;
   - `var = max(meanII − meanI², 0)`; `eps = (0.01 + 0.08·(luminance/100))²` (0.0001..0.0081 — чем сильнее шумодав, тем шире «гладкая» полоса);
   - `a = var/(var + eps)`; `b = meanI·(1 − a)`;
   - `q = boxBlur(a, rL, 1)·Y + boxBlur(b, rL, 1)`;
   - `Y' = Y + (luminance/100)·(q − Y)`.
   Края (`var ≫ eps`) дают `a → 1` → `q ≈ Y` (детали сохранены); ровный шум (`var ≪ eps`) даёт `a → 0` → усреднение. Дополнительный проход блюра `boxBlur(a)`, `boxBlur(b)` сглаживает «ореолы» guided-фильтра.
4. Хранитель деталей: `Y'' = Y' + (detail/100)·0.6·(Y − Y')` — возврат части исходной фактуры (detail=100 почти откатывает шумодав, 0 — максимум гладкости).
5. Сборка RGB из Y'', Cb', Cr'; `alpha` как у входа. Если `luminance = 0`, `color = 0` → копия (даже если detail > 0).
Сложность: 5 box-размытий по N с 1 проходом + 2 при цвете = O(N·~8), время на 12 Мп ~0.6–1.0 с; на 1 Мп ~60–90 мс. Память ~8·N Float32 (при 12 Мп ≈ 384 МБ — **важно**: не хранить все промежуточные одновременно; переиспользовать буферы, максимум 4·N Float32 ≈ 192 МБ, или считать Y/Cb/Cr в три прохода). В спеке фиксируется: пик рабочих Float32-буферов ≤ 4·N + O(w+h) (для `boxBlurFloat`).

### 2.16 Умная резкость (unsharp с порогом и ограничением ореолов)

`sharpenPhoto(img, { amount=0..2, radius=0.5..8, threshold=0..0.2, halo=0..1 })`:
1. `Y = lum` (0..1, Float32).
2. `r = clamp(round(radius·scaleOf(img)), 1, 24)`; `blur = boxBlurFloat(Y, w, h, r, 2)` (2 прохода — мягкое ядро).
3. `diff = Y − blur`; мягкий порог: `thr = threshold`; если `|diff| ≤ thr` → `diff' = 0`, иначе `diff' = diff − sign(diff)·thr` (без ступеньки, шум в ровных местах не поднимается).
4. `delta = amount·diff'`; ограничение ореолов: `limit = halo·0.20`; `delta = clamp(delta, −limit, limit)`.
5. Защита от клиппинга: `delta = clamp(delta, −Y·0.9, (1−Y)·0.9)` — положительное не досвечивает до 1, отрицательное не проваливает до 0.
6. `c' = clamp(c + delta, 0, 1)` для r,g,b (одинаковая добавка, оттенок не плывёт). `amount = 0` → копия.
O(N): одна яркостная карта, 2 box-прохода, один проход сборки.

### 2.17 Микроконтраст (локальный контраст малого радиуса)

`microContrast(img, { amount=0..1, radius=1..48 })`:
1. `Y = lum`; `rM = clamp(round((radius ?? 0.01·min(w,h))·scaleOf), 2, 48)`; `base = blurLumaFast(Y, w, h, rM, weights)`.
2. `k = (Y − base)/0.25`; `delta = amount·0.25·k/(1 + |k|)` — мягкая компрессия вместо жёсткого усиления: `|delta| < 0.25·amount`, галло ограничены; на ровном фоне (`Y ≈ base`) добавка ~0.
3. `c' = clamp(c + delta, 0, 1)`. `amount = 0` → копия. O(N) (одна база + проход).

### 2.18 Композит `detailPhoto(img, opts)`

Порядок строго: `denoisePhoto` (если `denoise > 0 || denoiseColor > 0`) → `microContrast` (если `micro > 0`) → `sharpenPhoto` (если `sharpen > 0`). Каждый шаг получает результат предыдущего (новый буфер). Все нули → `cloneImage`. Промежуточные буферы освобождаются до следующего шага (в 12 Мп пик памяти ≤ 4·N Float32 + 2 копии RGBA).

### 2.19 Caps и политика больших кадров

| Операция | Радиус/cap | Большие кадры (> 16 Мп) |
|---|---|---|
| blurLumaFast (HDR, clarity, micro) | r ≤ 96 (HDR), ≤ 48 (clarity) | даунсэмпл при r > 16 — O(N) |
| тени/света маска | r ≤ 32 | r = clamp(0.01·min, 2, 32) |
| dehaze | t-blur r ≤ 16 | страйд оценки A ≤ 200k сэмплов |
| шумодав | rL ≤ 12, rC ≤ 8 | если `min(w,h) > 3000`: eps/радиусы без изменений; при N > 16 Мп яркостный шумодав считается по Y, Cb/Cr в том же проходе без доп. буферов (реализация: кольцевые буферы строк) |
| резкость | r ≤ 24 | — |
| цвет | без пространственных шагов, O(N) | — |
| автотон/автоWB | страйд ≤ 100k / 65k | — |

Память: кроме guided-фильтра (4·N Float32) ни один шаг не держит больше 2·N Float32. Для 12 Мп: 4·N Float32 = 192 МБ — в браузере допустимо, но пик 2 шагов одновременно запрещён (освобождать локальные массивы до следующего шага).

### 2.20 Детерминизм и отсутствие мутации

- Все функции: `out = cloneImage(img)` или новый буфер; `img.data` только читается.
- Никаких `Math.random` (зерно/шум не добавляются), `Date`, `performance`, итераций по `Object.keys` там, где важен порядок (диапазоны HSL — фиксированный массив из 8 элементов).
- Порядок пикселей — row-major, суммы — слева направо; никаких `Set`/`Map` итераций, влияющих на результат.
- Проверка: два вызова подряд дают идентичные байты; изменение порядка вызовов (tone → color vs color → tone) не обещается (это разные пайплайны), но каждый вызов идемпотентен на неизменном входе.

## 3. Публичный API ядра

Импорт в приложении — из `@panel/core` (реэкспорт в `packages/core/src/index.ts`). Новые модули ничего не меняют в существующих сигнатурах.

### 3.1 `packages/core/src/photoTone.ts`

```ts
import { clamp, cloneImage, type PixelImage } from './photo';

export interface CurvePoint { x: number; y: number }   // 0..255, дробные допустимы

export interface ToneCurves {
  rgb?: CurvePoint[];    // общая кривая по всем каналам
  r?: CurvePoint[]; g?: CurvePoint[]; b?: CurvePoint[]; // канальные
  luma?: CurvePoint[];   // кривая по яркости (после rgb/каналов)
}

export interface LevelsOptions {
  inBlack?: number;   // 0..255, дефолт 0
  inWhite?: number;   // 0..255, дефолт 255 (должно быть > inBlack, иначе шаг пропускается)
  gamma?: number;     // 0.1..10, дефолт 1
  outBlack?: number;  // 0..255, дефолт 0
  outWhite?: number;  // 0..255, дефолт 255
}

export interface LocalHdrOptions {
  strength?: number;  // 0..1, дефолт 0 — сжатие базы к середине
  detail?: number;    // 0..1, дефолт 0 — возврат/усиление деталей
  radius?: number;    // px (масштабируется от кадра), дефолт 0.06*min(w,h), cap 4..96
}

export type TonePresetId = 'auto' | 'hdr' | 'portrait' | 'film' | 'soft';

export interface ToneOptions {
  preset?: TonePresetId | 'none';  // дефолт 'none'
  exposure?: number;   // -2..2 стопов, дефолт 0
  contrast?: number;   // -1..1, дефолт 0
  curves?: ToneCurves;
  levels?: LevelsOptions;
  shadows?: number;    // -1..1, дефолт 0
  highlights?: number; // -1..1, дефолт 0
  clarity?: number;    // -1..1, дефолт 0
  dehaze?: number;     // -1..1, дефолт 0 (минус — добавить дымку)
  hdr?: LocalHdrOptions;
}

export interface AutoToneResult {
  inBlack: number; inWhite: number; gamma: number;
  shadows: number; highlights: number; contrast: number; exposure: number;
}

export interface TonePreset {
  id: TonePresetId; label: string; hint: string; values: Omit<ToneOptions, 'preset'>;
}

/** Непрерывная монотонная кривая (Fritsch–Carlson) в точке x ∈ [0,255]. */
export function evalCurve(points: CurvePoint[] | undefined, x: number): number;
/** LUT 256 из точек; при < 2 точках — таблица идентичности. */
export function buildCurveLut(points: CurvePoint[] | undefined): Uint8Array;
/** Полный тональный проход. Identity при пустых опциях. */
export function tonePhoto(img: PixelImage, opts: ToneOptions = {}): PixelImage;
/** Только анализ (не мутирует и не копирует буфер). */
export function autoTone(img: PixelImage): AutoToneResult;
export function applyTonePreset(img: PixelImage, id: TonePresetId): PixelImage;
export const TONE_PRESETS: TonePreset[];

// общий слой — экспортируется для photoDetail.ts и тестов
export function boxBlurFloat(src: Float32Array, w: number, h: number, r: number, passes?: number, weights?: Float32Array | null): Float32Array;
export function blurLumaFast(src: Float32Array, w: number, h: number, r: number, weights?: Float32Array | null): Float32Array;
```

**Семантика `preset`.** Пресет разворачивается в `ToneOptions` (`auto` — через `autoTone` на текущей картинке), после чего явно переданные конечные поля опций перекрывают поля пресета (вложенные `hdr`/`levels` мержатся по ключам). Двойного применения нет.

**Порядок шагов `tonePhoto`:** (0) развернуть пресет; (1) если все шаги нейтральны → `cloneImage(img)`; (2) собрать LUT и применить (экспозиция→контраст→уровни→кривые); (3) если есть `curves.luma` — кривая по яркости; (4) `hdr`; (5) `clarity`; (6) `shadows/highlights`; (7) `dehaze`. Пространственные шаги не запускаются, если их параметр = 0.

**Инварианты:**
- `tonePhoto(img, {})`, `tonePhoto(img, {preset:'none'})`, `tonePhoto(img, {exposure:0, contrast:0, shadows:0, highlights:0, clarity:0, dehaze:0, hdr:{strength:0, detail:0}, curves:{rgb:[{x:0,y:0},{x:255,y:255}]}, levels:{}})` → `data` побайтно равен `img.data`, новый массив;
- `evalCurve([{x:0,y:0},{x:255,y:255}], x) === x`;
- `buildCurveLut(undefined)[i] === i` для всех i;
- `autoTone` детерминирован и не меняет `img.data`; на однотонном кадре возвращает нули/дефолты;
- вход `img.data` после вызова не изменён (тест: снимок до/после).

**Дефолты пресетов (`TONE_PRESETS`):**

| id | label | значения |
|---|---|---|
| auto | Автотон | вычисляется `autoTone` |
| hdr | HDR-пейзаж | exposure 0.1, contrast 0.15, shadows 0.45, highlights −0.3, clarity 0.4, dehaze 0.2, hdr {strength 0.6, detail 0.35} |
| portrait | Портрет | exposure 0.05, contrast 0.06, shadows 0.2, highlights −0.25, clarity −0.15, dehaze 0 |
| film | Плёнка | exposure −0.05, contrast 0.12, shadows 0.12, highlights −0.15, clarity −0.1, curves.rgb [{0,14},{64,58},{128,124},{192,196},{255,242}] |
| soft | Мягкий | contrast −0.1, shadows 0.2, highlights −0.1, clarity −0.2, dehaze −0.1 |

### 3.2 `packages/core/src/photoColor.ts` — новые экспорты (старые не трогаем)

```ts
export interface WhiteBalanceOptions { temp?: number; tint?: number }        // -1..1, дефолт 0
export interface WhiteBalanceResult { temp: number; tint: number }

export interface HslAdjust { hue?: number; saturation?: number; luminance?: number } // -1..1
export interface HslMixOptions {
  red?: HslAdjust; orange?: HslAdjust; yellow?: HslAdjust; green?: HslAdjust;
  aqua?: HslAdjust; blue?: HslAdjust; purple?: HslAdjust; magenta?: HslAdjust;
  skin?: HslAdjust;    // группа: orange (вес 1.0) + red (0.35)
  greens?: HslAdjust;  // группа: green (0.7) + aqua (0.3)
  sky?: HslAdjust;     // группа: blue (0.7) + aqua (0.3)
}

export interface VibranceOptions { vibrance?: number; saturation?: number } // -1..1

export interface SplitToneOptions {
  shadowHue?: number; shadowSat?: number;          // hue 0..360, sat 0..1
  highlightHue?: number; highlightSat?: number;
  balance?: number;   // -1..1, дефолт 0
  strength?: number;  // 0..1, дефолт 0
}

export interface GradientStop { pos?: number; color: string } // pos 0..1
export interface GradientMapOptions { stops?: GradientStop[]; strength?: number } // 0..1

export interface ColorBalanceOptions {
  shadows?: [number, number, number];    // [cyan-red, magenta-green, yellow-blue] ∈ -1..1
  midtones?: [number, number, number];
  highlights?: [number, number, number];
  preserveLum?: boolean;                 // дефолт true
}

export type ColorPresetId = 'natural' | 'portrait' | 'landscape' | 'cinematic' | 'film';

export interface ColorOptions {
  preset?: ColorPresetId | 'none'; // дефолт 'none'
  temp?: number; tint?: number; autoWb?: boolean;  // autoWb: дефолт false
  vibrance?: number; saturation?: number;
  hsl?: HslMixOptions;
  balance?: ColorBalanceOptions;
  split?: SplitToneOptions;
  gradient?: GradientMapOptions;
}

export function whiteBalance(img: PixelImage, opts: WhiteBalanceOptions = {}): PixelImage;
export function autoWhiteBalance(img: PixelImage): WhiteBalanceResult;
export function vibrancePhoto(img: PixelImage, opts: VibranceOptions = {}): PixelImage;
export function hslMix(img: PixelImage, mix: HslMixOptions = {}): PixelImage;
export function splitTone(img: PixelImage, opts: SplitToneOptions = {}): PixelImage;
export function gradientMap(img: PixelImage, opts: GradientMapOptions): PixelImage;
export function colorBalance(img: PixelImage, opts: ColorBalanceOptions = {}): PixelImage;
export function colorGrade(img: PixelImage, opts: ColorOptions = {}): PixelImage;
export const COLOR_PRESETS: Array<{ id: ColorPresetId; label: string; hint: string; values: ColorOptions }>;
```

**Порядок `colorGrade`:** пресет → `whiteBalance` (autoWb: `autoWhiteBalance` даёт temp/tint, явные temp/tint поверх) → `vibrancePhoto` → `hslMix` → `colorBalance` → `splitTone` → `gradientMap`. Все нейтральные → `cloneImage`.

**Инварианты:**
- `colorGrade(img, {})`, `colorGrade(img, {preset:'none'})`, `colorGrade(img, {temp:0, tint:0, vibrance:0, saturation:0, split:{strength:0}, gradient:{strength:0}})` → байт-в-байт вход;
- `whiteBalance(img, {temp:0,tint:0})`, `vibrancePhoto(img,{})`, `hslMix(img,{})`, `splitTone(img,{})`, `colorBalance(img,{})` → байт-в-байт вход;
- `gradientMap(img, {strength:0})` → байт-в-байт вход;
- `hslMix` не меняет серые пиксели (`s < 0.05`): тест на (128,128,128);
- `autoWhiteBalance` на нейтрально-серой картинке даёт `|temp| < 0.02, |tint| < 0.02`.

**Дефолты `COLOR_PRESETS`:**

| id | label | значения |
|---|---|---|
| natural | Естественный | autoWb true, vibrance 0.2 |
| portrait | Портрет | temp 0.12, tint 0.03, vibrance 0.15, hsl: skin {luminance 0.12, saturation −0.05} |
| landscape | Пейзаж | temp −0.05, vibrance 0.3, hsl: greens {hue −0.15, saturation 0.15}, sky {saturation 0.2, luminance −0.1} |
| cinematic | Кино | vibrance 0.1, split {shadowHue 210, shadowSat 0.25, highlightHue 35, highlightSat 0.3, strength 0.8}, balance {shadows [−0.1, 0, 0.1], highlights [0.1, 0, −0.1]} |
| film | Плёнка | temp 0.1, vibrance 0.12, gradient {stops [{0,'#141218'},{0.5,'#8a7a66'},{1,'#f4e8d2'}], strength 0.18}, split {shadowHue 200, shadowSat 0.15, highlightHue 40, highlightSat 0.2, strength 0.5} |

### 3.3 `packages/core/src/photoDetail.ts`

```ts
import type { PixelImage } from './photo';

export interface DenoiseOptions {
  luminance?: number;    // 0..100, дефолт 0 — сила шумодава яркости
  color?: number;        // 0..100, дефолт 0 — сила шумодава цвета
  detail?: number;       // 0..100, дефолт 50 — хранитель деталей
}

export interface SharpenOptions {
  amount?: number;       // 0..2, дефолт 0
  radius?: number;       // 0.5..8 (px при короткой стороне 1000), дефолт 1
  threshold?: number;    // 0..0.2, дефолт 0.01
  halo?: number;         // 0..1, дефолт 0.3 — ограничение ореолов
}

export interface MicroContrastOptions {
  amount?: number;       // 0..1, дефолт 0
  radius?: number;       // 1..48 px (дефолт 0.01*min(w,h)), масштабируется от кадра
}

export type DetailPresetId = 'portrait_soft' | 'landscape' | 'night' | 'architecture' | 'film';

export interface DetailOptions {
  preset?: DetailPresetId | 'none'; // дефолт 'none'
  denoise?: number;        // 0..100
  denoiseColor?: number;   // 0..100
  detail?: number;         // 0..100, дефолт 50
  sharpen?: number;        // 0..2
  radius?: number;         // 0.5..8
  threshold?: number;      // 0..0.2
  halo?: number;           // 0..1
  micro?: number;          // 0..1
  microRadius?: number;    // 1..48
}

export interface DetailPreset {
  id: DetailPresetId; label: string; hint: string; values: Omit<DetailOptions, 'preset'>;
}

export function denoisePhoto(img: PixelImage, opts: DenoiseOptions = {}): PixelImage;
export function sharpenPhoto(img: PixelImage, opts: SharpenOptions = {}): PixelImage;
export function microContrast(img: PixelImage, opts: MicroContrastOptions = {}): PixelImage;
export function detailPhoto(img: PixelImage, opts: DetailOptions = {}): PixelImage;
export function applyDetailPreset(img: PixelImage, id: DetailPresetId): PixelImage;
export const DETAIL_PRESETS: DetailPreset[];
```

**Инварианты:**
- `detailPhoto(img, {})`, `detailPhoto(img, {preset:'none'})`, `denoisePhoto(img,{})`, `denoisePhoto(img,{luminance:0,color:0,detail:100})` (detail без шумодава), `sharpenPhoto(img,{amount:0})`, `microContrast(img,{amount:0})` → байт-в-байт вход;
- `detailPhoto` с `{denoise:0, denoiseColor:0, sharpen:0, micro:0, detail:100}` → вход (detail без шумодава не работает);
- `sharpenPhoto` на константной картинке (все пиксели 120) → байт-в-байт вход при любых параметрах (diff = 0);
- вход не мутируется.

**Дефолты `DETAIL_PRESETS`:**

| id | label | значения |
|---|---|---|
| portrait_soft | Портрет мягкий | denoise 35, denoiseColor 30, detail 60, sharpen 0.35, radius 1, threshold 0.02, halo 0.25 |
| landscape | Пейзаж чёткий | denoise 10, denoiseColor 10, detail 50, sharpen 0.9, radius 1, threshold 0.008, halo 0.35, micro 0.35, microRadius 12 |
| night | Ночь | denoise 70, denoiseColor 60, detail 35, sharpen 0.25, radius 1, threshold 0.03, halo 0.2 |
| architecture | Архитектура | denoise 15, denoiseColor 15, detail 50, sharpen 0.7, radius 1, threshold 0.01, halo 0.4, micro 0.3, microRadius 6 |
| film | Киноплёнка | denoise 25, denoiseColor 20, detail 55, sharpen 0.45, radius 1.2, threshold 0.02, halo 0.3, micro 0.2, microRadius 18 |

## 4. Действия `photoTool`

### 4.1 Новые действия и поля (вход `photo`)

Имя действия совпадает с ядром и не конфликтует с существующими (`adjust`, `auto_color`, `recolor`, `channels`, `style`, `filter`).

**`action: 'tone'`** → `tonePhoto`.

| поле | тип | диапазон/формат | дефолт | примечание |
|---|---|---|---|---|
| `preset` | string | none|auto|hdr|portrait|film|soft | none | неизвестное → none |
| `exposure` | number | −2..2 | 0 | стопы |
| `contrast` | number | −1..1 | 0 | |
| `shadows` | number | −1..1 | 0 | |
| `highlights` | number | −1..1 | 0 | |
| `clarity` | number | −1..1 | 0 | |
| `dehaze` | number | −1..1 | 0 | минус — добавить дымку |
| `curve` | string|object | JSON/null `{rgb,r,g,b,luma}`; точка — `[x,y]` или `{x,y}` | — | невалидный JSON → поле игнорируется + пометка в summary |
| `levels` | string|object | JSON `{inBlack,inWhite,gamma,outBlack,outWhite}` | — | |
| `hdr` | string|object | JSON `{strength,detail,radius}` | — | |

**`action: 'color'`** → `colorGrade`.

| поле | тип | диапазон/формат | дефолт | примечание |
|---|---|---|---|---|
| `preset` | string | none|natural|portrait|landscape|cinematic|film | none | |
| `temp`, `tint` | number | −1..1 | 0 | |
| `auto_wb` | boolean | true/false | false | алиас `autoWb` |
| `vibrance`, `saturation` | number | −1..1 | 0 | |
| `hsl_range` | string | none|skin|greens|sky|red|orange|yellow|green|aqua|blue|purple|magenta | none | |
| `hsl_hue`, `hsl_sat`, `hsl_lum` | number | −1..1 | 0 | применяются к `hsl_range` |
| `hsl` | string|object | JSON `HslMixOptions` (несколько диапазонов) | — | приоритет над `hsl_range` |
| `balance` | string|object | JSON `ColorBalanceOptions` | — | |
| `split` | string|object | JSON `SplitToneOptions` | — | |
| `gradient` | string|object | JSON `{stops:[{pos,color}],strength}` | — | |
| `grad_strength` | number | 0..1 | 0 | альтернатива `gradient` при `grad_strength>0` |
| `grad_shadow`, `grad_light` | color | hex | #141218 / #f4e8d2 | стопы 0 и 1 |

**`action: 'detail'`** → `detailPhoto`.

| поле | тип | диапазон | дефолт | примечание |
|---|---|---|---|---|
| `preset` | string | none|portrait_soft|landscape|night|architecture|film | none | |
| `denoise` | number | 0..100 | 0 | яркостный |
| `denoise_color` | number | 0..100 | 0 | цветной (алиас `color` в opts) |
| `detail` | number | 0..100 | 50 | хранитель деталей |
| `sharpen` | number | 0..2 | 0 | сила |
| `sharpen_radius` | number | 0.5..8 | 1 | алиас `radius` |
| `sharp_threshold` | number | 0..0.2 | 0.01 | алиас `threshold` |
| `halo` | number | 0..1 | 0.3 | |
| `micro` | number | 0..1 | 0 | микроконтраст |
| `micro_radius` | number | 1..48 | 0.01·min | |

Парсинг: числа — через `num(v, def)` (уже есть в photoTool) и зажим в диапазон; объекты — `obj(v)`: если строка → `JSON.parse` (ошибка → `undefined` + флаг ошибки), если объект-не-массив → как есть. Для `curve` точки приводятся к `{x,y}` из пары или объекта.

### 4.2 `PhotoOp` / `applyPhotoOp`

`apps/web/src/lib/photo.ts`:
```ts
export type PhotoOp =
  | ... существующие ...
  | { kind: 'tone'; opts: ToneOptions }
  | { kind: 'color'; opts: ColorOptions }
  | { kind: 'detail'; opts: DetailOptions };
```
В `applyPhotoOp` — три ветки перед финальным `else` (adjust):
- `tone`: `result = tonePhoto(pixels, op.opts)`; note собирается из применённых шагов: `'Тон: пресет HDR-пейзаж, тени +0.45, света −0.3, clarity +0.4, dehaze +0.2.'`; при `auto` без явных полей — `'Тон: автотон (чёрная 12, белая 240, гамма 1.08), тени +0.25.'`; если dehaze>0, но дымка не найдена — `'дымка не найдена — dehaze пропущен'` в note;
- `color`: `result = colorGrade(pixels, op.opts)`; note: `'Цвет: пресет Портрет, temp +0.12, vibrance +0.15, HSL: кожа +0.12.'`; при autoWb — `'ББ авто: temp +0.08, tint 0.'`;
- `detail`: `result = detailPhoto(pixels, op.opts)`; note: `'Детали: шумодав 35/30, хранитель 60, резкость 0.35 (r 1, порог 0.02), микро +0.2.'`.

Защитные skip-условия (возврат `skip(text)`, как у существующих действий; `skipped: true`, узел не меняется):
| действие | условие | сообщение |
|---|---|---|
| tone | `preset:'none'` и все поля нейтральны (включая пустые curve/levels/hdr) | «Тон не задан: параметры нулевые. Укажи пресет или хотя бы один параметр.» |
| tone | после применения `samePixels(pixels, result)` | «Тон не изменился: параметры уже нейтральны для этой картинки.» |
| tone | `preset:'auto'` и `autoTone` вернул дефолты | «Автотон не нашёл, что исправлять: свет и контраст уже сбалансированы.» |
| tone | задан только `dehaze > 0`, дымка не найдена (A отсутствует) | «Дымки на картинке не найдено — dehaze пропущен.» |
| color | `preset:'none'`, `auto_wb` false и все поля нейтральны | «Цвет не задан: параметры нулевые. Укажи пресет или хотя бы один параметр.» |
| color | `auto_wb` true, |temp|<0.02 и |tint|<0.02, других шагов нет | «Баланс белого уже нейтральный — менять нечего.» |
| color | `samePixels` | «Цвет не изменился: параметры уже нейтральны для этой картинки.» |
| detail | `preset:'none'` и все поля нейтральны (`detail` без шумодава не считается) | «Детали не заданы: параметры нулевые. Укажи пресет или хотя бы один параметр.» |
| detail | `samePixels` | «Резкость и шумодав ничего не изменили: картинка уже гладкая или шума нет.» |
| любое | невалидный JSON в `curve/levels/hdr/hsl/balance/split/gradient` | поле игнорируется; если других активных шагов нет → skip «Не разобрал JSON в поле X: проверь фигурные скобки и кавычки.» |
| любое | `width < 2 || height < 2` | не skip для tone/color (LUT работает на 1×1); для detail пространственные шаги при 1×1 безопасны (радиус 1, копия) — skip только при пустом буфере |

`summary` в `runPhotoAction` — существующий шаблон: `res.note + ' Доля фона: N%.'`; для новых действий `background`/гистограмма считаются как раньше (два прохода уже есть).

### 4.3 Минимальные правки `packages/core/src/tools.ts`

Текущая длина описания `photo` — 573 символа. Схема args не валидируется, поэтому обязательны только две правки в секции одного инструмента:

1. `description` — дописать в конец: ` tone|color|detail (пресет или JSON).`
   Было 573 → станет **610** (+37). Остальные параметры уже перечислены существующими именами (exposure, contrast, saturation, temperature, sharpen, blur…) и переиспользуются новыми действиями.
2. `args[0].desc` (action): `... | object_shadow` → `... | object_shadow | tone | color | detail` (+23).

Рекомендуемая (не обязательная, +~210) правка — три строки args для подсказки модели, если бюджет позволяет:
```ts
{ name: 'tone', type: 'string', desc: 'tone: JSON (curve, levels, hdr) или пресет' },
{ name: 'color', type: 'string', desc: 'color: JSON (hsl, split, balance, gradient) или пресет' },
{ name: 'detail', type: 'string', desc: 'detail: JSON (denoise, sharpen, micro) или пресет' }
```
Итого обязательный прирост описания инструмента — +37 символов (в пределах лимита ~45), с args — ~+270 при общем бюджете 9600. Пример: `{"tool":"photo","args":{"action":"tone","id":"n7","preset":"hdr"}}`.

Строка `PHOTO_ACTIONS`/`action` в роутере и `PhotoStep.action` в `plugins.ts` — без изменений (строки).

### 4.4 Чтение ops из плагинов

Плагин передаёт вложенные объекты, подстановка `{{id}}` сохраняет тип числа (проверено: `substitute` для целого плейсхолдера возвращает значение как есть). Поэтому в ops плагина можно писать `hdr: { strength: '{{hdr_strength}}', detail: '{{hdr_detail}}' }`, `levels: { inBlack: '{{in_black}}', ... }`, `split: { ... }`. Поля, которые могут быть `'none'` (например, `hsl_range`), photoTool проверяет до применения.

## 5. Плагины Библиотеки (`packages/core/src/plugins-data-photo.ts`)

Общие правила: все id — `snake_case` (`[a-z0-9_]`), подписи RU; `presets` — 5 штук; **дефолтные значения не меняют картинку** (пресет `none`, все регулировки 0; `detail=50` без шумодава не активен; `grad_strength=0`, `split_strength=0`). Значения плагинов-пресетов разворачиваются в те же поля, что и `TONE_PRESETS / COLOR_PRESETS / DETAIL_PRESETS` (единый источник — тест сверяет таблицы, см. §7), само поле `preset` в плагинах остаётся `none` (пресет движка — для одиночных вызовов агентом).`createdAt: T, updatedAt: T3` (`const T3 = 1798000000000`).

### 5.1 `plug_photo_tone` — «Тон и свет»

```ts
{
  id: 'plug_photo_tone',
  name: 'Тон и свет',
  description:
    'Выравнивает свет фотографии как Lightroom: экспозиция, кривые, уровни, тени и света, clarity, локальный HDR и dehaze. Пресеты от автотона до плёночного.',
  when: 'поднять тени, вытянуть света, добавить контраст, hdr, dehaze, кривые, уровни, свет фото, автотон, тональная коррекция',
  icon: { kind: 'emoji', value: '🌗' },
  ops: [{
    op: 'photo', action: 'tone', target: '{{target}}', preset: '{{preset}}',
    exposure: '{{exposure}}', contrast: '{{contrast}}',
    shadows: '{{shadows}}', highlights: '{{highlights}}',
    clarity: '{{clarity}}', dehaze: '{{dehaze}}',
    hdr: { strength: '{{hdr_strength}}', detail: '{{hdr_detail}}' },
    levels: { inBlack: '{{level_black}}', inWhite: '{{level_white}}', gamma: '{{gamma}}' },
    curve: '{{curve}}'
  }],
  params: [ targetParam(), /* см. таблицу ниже */ ],
  presets: [ /* auto, hdr, portrait, film, soft */ ],
  finish: 'Проверь результат через photo action=analyze. Если света провалились — уменьши highlights; если появились ореолы — снизь clarity или hdr_strength.',
  tags: ['фото', 'тон', 'свет', 'кривые', 'hdr'],
  sheetHint: 'Пресет задаёт базу, а ползунки правят свет поверх него. Всё по нулям — картинка не меняется.'
}
```

**Параметры (14 с `target`):**

| id | label | type | default | min/max/step или options | hint |
|---|---|---|---|---|---|
| target | К каким картинкам | select | auto | auto/selected/last/first/all | общий `targetParam()` |
| preset | Пресет тона | select | none | none, auto, hdr, portrait, film, soft | «Пресет — база; ползунки применяются поверх» |
| exposure | Экспозиция | range | 0 | −2..2, 0.05, unit «стоп» | «+1 — вдвое светлее (в линейном свете)» |
| contrast | Контраст | range | 0 | −1..1, 0.01 | «S-кривая; 0 — как есть» |
| shadows | Тени | range | 0 | −1..1, 0.01 | «+ поднимает тёмное, не пересвечивая света» |
| highlights | Света | range | 0 | −1..1, 0.01 | «− возвращает детали в светлом, + делает светлее» |
| clarity | Clarity | range | 0 | −1..1, 0.01 | «Локальный контраст средних тонов; минус — мягче» |
| dehaze | Dehaze | range | 0 | −1..1, 0.01 | «+ снимает дымку, − добавляет её» |
| hdr_strength | HDR: сжатие базы | range | 0 | 0..1, 0.01 | «Тянет перепады к середине» |
| hdr_detail | HDR: детали | range | 0 | 0..1, 0.01 | «Возвращает и усиливает фактуру» |
| level_black | Уровни: чёрная точка | range | 0 | 0..255, 1, unit «ур.» | «Всё ниже — чёрное» |
| level_white | Уровни: белая точка | range | 255 | 0..255, 1, unit «ур.» | «Всё выше — белое» |
| gamma | Уровни: гамма | range | 1 | 0.5..2.5, 0.01 | «>1 осветляет середину, <1 затемняет» |
| curve | Кривые (JSON) | text | '' (пусто) | placeholder `[{"x":0,"y":0},{"x":128,"y":140},{"x":255,"y":255}]` | «Необязательно: точки кривой RGB; пусто — без кривой» |

**Пресеты:**

| id | label | values |
|---|---|---|
| auto | Автотон | { preset: 'auto' } |
| hdr | HDR-пейзаж | { preset: 'hdr' } |
| portrait | Портрет | { preset: 'portrait' } |
| film | Плёнка | { preset: 'film' } |
| soft | Мягкий | { preset: 'soft' } |

(Пресеты задают только `preset`, ползунки остаются нулями/дефолтами — пресет применяется в движке; правки пользователя ложатся поверх. При выборе пресета в PluginSheet значения остальных полей должны сбрасываться к дефолтам — см. §6.)

### 5.2 `plug_photo_color` — «Цветокоррекция»

```ts
{
  id: 'plug_photo_color',
  name: 'Цветокоррекция',
  description:
    'Корректирует цвет как Lightroom: баланс белого вручную и авто, vibrance и насыщенность, HSL-миксы по коже, зелени и небу, split toning и gradient map. Пресеты под портрет, пейзаж и кино.',
  when: 'цветокоррекция, баланс белого, убрать желтизну, сделать теплее, холоднее, насыщенность, vibrance, hsl, кожа, зелень, небо, split toning, градиентная карта, тонирование',
  icon: { kind: 'emoji', value: '🎨' },
  ops: [{
    op: 'photo', action: 'color', target: '{{target}}', preset: '{{preset}}',
    temp: '{{temp}}', tint: '{{tint}}', auto_wb: '{{auto_wb}}',
    vibrance: '{{vibrance}}', saturation: '{{saturation}}',
    hsl_range: '{{hsl_range}}', hsl_hue: '{{hsl_hue}}', hsl_sat: '{{hsl_sat}}', hsl_lum: '{{hsl_lum}}',
    split: {
      strength: '{{split_strength}}',
      shadowHue: '{{split_shadow_hue}}', shadowSat: '{{split_shadow_sat}}',
      highlightHue: '{{split_highlight_hue}}', highlightSat: '{{split_highlight_sat}}'
    },
    grad_strength: '{{grad_strength}}', grad_shadow: '{{grad_shadow}}', grad_light: '{{grad_light}}'
  }],
  params: [ targetParam(), /* таблица */ ],
  presets: [ /* natural, portrait, landscape, cinematic, film */ ],
  finish: 'Проверь кожу и нейтральные объекты: если ушли в зелень — верни tint к 0; если цвет «кипит» — снизь vibrance.',
  tags: ['фото', 'цвет', 'баланс белого', 'hsl', 'тонирование'],
  sheetHint: 'HSL-миксы работают только с выбранным диапазоном. Ползунки split и градиента включаются силой > 0.'
}
```

**Параметры (19 с `target`):**

| id | label | type | default | диапазон/options | hint |
|---|---|---|---|---|---|
| target | К каким картинкам | select | auto | … | общий |
| preset | Пресет цвета | select | none | none, natural, portrait, landscape, cinematic, film | «База; ползунки поверх» |
| temp | Температура | range | 0 | −1..1, 0.01 | «+ теплее (жёлто-оранжевый), − холоднее (синий)» |
| tint | Оттенок | range | 0 | −1..1, 0.01 | «+ пурпур, − зелёный» |
| auto_wb | Баланс белого авто | toggle | false | — | «Выравнивает по нейтральным пикселям» |
| vibrance | Vibrance | range | 0 | −1..1, 0.01 | «Насыщенность недонасыщенного, кожа защищена» |
| saturation | Насыщенность | range | 0 | −1..1, 0.01 | «−1 — чёрно-белое» |
| hsl_range | HSL: диапазон | select | none | none, skin, greens, sky, red, orange, yellow, green, aqua, blue, purple, magenta | «Какой цвет править» |
| hsl_hue | HSL: оттенок | range | 0 | −1..1, 0.01 | dependsOn hsl_range ≠ none; «±1 = ±30°» |
| hsl_sat | HSL: насыщенность | range | 0 | −1..1, 0.01 | dependsOn; «−1 — убрать цвет» |
| hsl_lum | HSL: яркость | range | 0 | −1..1, 0.01 | dependsOn; «+ светлее, − темнее» |
| split_strength | Тонирование: сила | range | 0 | 0..1, 0.01 | «0 — выключено» |
| split_shadow_hue | Тени: оттенок | range | 210 | 0..360, 1, unit «°» | «Классическое кино — 210 (синий)» |
| split_shadow_sat | Тени: насыщенность | range | 0.25 | 0..1, 0.01 | |
| split_highlight_hue | Света: оттенок | range | 35 | 0..360, 1, unit «°» | «Тёплый — 35» |
| split_highlight_sat | Света: насыщенность | range | 0.3 | 0..1, 0.01 | |
| grad_strength | Градиентная карта: сила | range | 0 | 0..1, 0.01 | «0 — выключено» |
| grad_shadow | Градиент: тени | color | #141218 | hex | «Цвет для тёмных тонов» |
| grad_light | Градиент: света | color | #f4e8d2 | hex | «Цвет для светлых тонов» |

`dependsOn` для `hsl_hue/hsl_sat/hsl_lum`: `{ id: 'hsl_range', in: ['skin','greens','sky','red','orange','yellow','green','aqua','blue','purple','magenta'] }`. Цвета градиента и split-поля оставляем всегда активными (зависимость по числу `dependsOn` не выражает).

**Пресеты:**

| id | label | values |
|---|---|---|
| natural | Естественный | { auto_wb: true, vibrance: 0.2 } |
| portrait | Портрет | { temp: 0.12, tint: 0.03, vibrance: 0.15, hsl_range: 'skin', hsl_lum: 0.12, hsl_sat: -0.05 } |
| landscape | Пейзаж | { temp: -0.05, vibrance: 0.3, hsl_range: 'greens', hsl_hue: -0.15, hsl_sat: 0.15 } |
| cinematic | Кино | { vibrance: 0.1, split_strength: 0.8, split_shadow_hue: 210, split_shadow_sat: 0.25, split_highlight_hue: 35, split_highlight_sat: 0.3 } |
| film | Плёнка | { temp: 0.1, vibrance: 0.12, grad_strength: 0.18, split_strength: 0.5, split_shadow_hue: 200, split_shadow_sat: 0.15, split_highlight_hue: 40, split_highlight_sat: 0.2 } |

### 5.3 `plug_photo_detail` — «Детали и шум»

```ts
{
  id: 'plug_photo_detail',
  name: 'Детали и шум',
  description:
    'Чистит шум и возвращает резкость как Lightroom: edge-preserving шумодав яркости и цвета, умная резкость с порогом и защитой от ореолов, микроконтраст. Пресеты под портрет, пейзаж, ночь и архитектуру.',
  when: 'убрать шум, шумоподавление, резкость, sharpen, чёткость, микроконтраст, детали, ночное фото, зерно, мыло',
  icon: { kind: 'emoji', value: '🔎' },
  ops: [{
    op: 'photo', action: 'detail', target: '{{target}}', preset: '{{preset}}',
    denoise: '{{denoise}}', denoise_color: '{{denoise_color}}', detail: '{{detail}}',
    sharpen: '{{sharpen}}', sharpen_radius: '{{sharpen_radius}}',
    sharp_threshold: '{{sharp_threshold}}', halo: '{{halo}}',
    micro: '{{micro}}', micro_radius: '{{micro_radius}}'
  }],
  params: [ targetParam(), /* таблица */ ],
  presets: [ /* portrait_soft, landscape, night, architecture, film */ ],
  finish: 'Проверь края на ореолы и кожу на пластик: если появились галло — снизь sharpen или halo; если кожа «мыльная» — подними detail.',
  tags: ['фото', 'резкость', 'шум', 'детали', 'микроконтраст'],
  sheetHint: 'Шумодав идёт первым, потом микроконтраст, потом резкость. Резкость не усиливает ровный шум — порог отсекает мелкие перепады.'
}
```

**Параметры (11 с `target`):**

| id | label | type | default | диапазон | hint |
|---|---|---|---|---|---|
| target | К каким картинкам | select | auto | … | общий |
| preset | Пресет деталей | select | none | none, portrait_soft, landscape, night, architecture, film | «База; ползунки поверх» |
| denoise | Шумодав яркости | range | 0 | 0..100, 1 | «Убирает зерно, сохраняя края» |
| denoise_color | Шумодав цвета | range | 0 | 0..100, 1 | «Убирает цветные пятна» |
| detail | Хранитель деталей | range | 50 | 0..100, 1 | «100 — вернуть фактуру почти полностью» |
| sharpen | Резкость | range | 0 | 0..2, 0.05 | «0 — выключено» |
| sharpen_radius | Радиус резкости | range | 1 | 0.5..8, 0.1, unit «px» | «Больше — толще контур» |
| sharp_threshold | Порог резкости | range | 0.01 | 0..0.2, 0.005 | «Ниже порога — не трогать (шум)» |
| halo | Ограничение ореолов | range | 0.3 | 0..1, 0.05 | «0 — без ограничения, 1 — жёстко» |
| micro | Микроконтраст | range | 0 | 0..1, 0.05 | «Фактура без галло» |
| micro_radius | Радиус микроконтраста | range | 12 | 1..48, 1, unit «px» | «Меньше — мельче фактура» |

**Пресеты:**

| id | label | values |
|---|---|---|
| portrait_soft | Портрет мягкий | { denoise: 35, denoise_color: 30, detail: 60, sharpen: 0.35, sharpen_radius: 1, sharp_threshold: 0.02, halo: 0.25, micro: 0, micro_radius: 12 } |
| landscape | Пейзаж чёткий | { denoise: 10, denoise_color: 10, detail: 50, sharpen: 0.9, sharpen_radius: 1, sharp_threshold: 0.008, halo: 0.35, micro: 0.35, micro_radius: 12 } |
| night | Ночь | { denoise: 70, denoise_color: 60, detail: 35, sharpen: 0.25, sharpen_radius: 1, sharp_threshold: 0.03, halo: 0.2, micro: 0, micro_radius: 12 } |
| architecture | Архитектура | { denoise: 15, denoise_color: 15, detail: 50, sharpen: 0.7, sharpen_radius: 1, sharp_threshold: 0.01, halo: 0.4, micro: 0.3, micro_radius: 6 } |
| film | Киноплёнка | { denoise: 25, denoise_color: 20, detail: 55, sharpen: 0.45, sharpen_radius: 1.2, sharp_threshold: 0.02, halo: 0.3, micro: 0.2, micro_radius: 18 } |

### 5.4 Связь таблиц пресетов

`TONE_PRESETS` (§3.1), `COLOR_PRESETS` (§3.2), `DETAIL_PRESETS` (§3.3) и `presets` плагинов должны совпадать по значениям (один источник смысла, две формы записи: движок — camelCase-опции, плагин — id полей). Добавить unit-тест сверки (§7), иначе таблицы разъедутся. Пресет `auto` в плагине — единственный, который не выражается полями (движок считает автотон).

## 6. UI/UX в PluginSheet

Существующие контролы (`range` + `NumField`, `select`, `toggle`, `color` + `ColorHex`, `text`) покрывают все параметры новых плагинов — новых типов полей **не требуется**. Нужны доработки, минимальный список:

1. **Сброс при выборе пресета (обязательно).** Сейчас `usePreset` мержит пресет поверх текущих значений (`pluginValues(plugin, { ...prev, ...preset.values })`), поэтому «липкие» поля предыдущего пресета остаются: после «Портрет» (`hsl_range='skin'`, `hsl_lum=0.12`) выбор «Кино» оставит выбранную кожу. Заменить на `pluginValues(plugin, preset.values)` (или `setValues(pluginValues(plugin, preset.values))`) — 1 строка, у всех плагинов поведение предсказуемее. То же для `activePresetOf`: с полным сбросом она остаётся корректной.
2. **Группировка полей (желательно, но не блокер).** У «Цветокоррекции» 19 параметров, у «Тона» — 14: лист длинный. Минимально — добавить в `PluginParam` необязательное `section?: string` (sanitize: строка ≤ 40 символов) и рисовать подзаголовок `<div className="ps-section">` при смене `section`; разбить по смыслу: «Свет», «Кривые и уровни», «HDR»; «Баланс белого», «Насыщенность», «HSL», «Тонирование». Если делать нельзя — оставить плоский список, порядок полей уже сгруппирован по смыслу (см. таблицы §5).
3. **Двойное число у range** уже даёт точный ввод; для `step: 0.005` (`sharp_threshold`) `NumField` показывает 3 знака — проверить формат; если мешают артефакты `0.0080000001`, в таблице плагина допустимо `step: 0.005` с отображением через `toFixed` не требуется.
4. **`dependsOn` для HSL.** `isParamActive` сравнивает `dep.in.includes(String(values[dep.id]))` — для `hsl_range` передать список всех диапазонов кроме `none` (§5.2). После сброса пресета поле корректно гаснет.
5. **Текст `curve`.** Поле text с placeholder-примером; ошибка JSON показывается в summary результата (photoTool), не блокирует остальные шаги. В UI над полем — hint «Пусто — без кривой».
6. **Пресет + ползунки.** Подсказка под пресетами должна объяснять: «Пресет — база, ползунки поверх». В `finish` уже заложено, что агент проверяет результат через `photo action=analyze`.
7. **Кнопка «Применить» и busy** уже блокируют поля — ничего не менять. Превью результата доски после применения уже есть (commit + select).
8. **Не нужно:** слайдер-двойного диапазона, пипетка, интерактивная кривая-график, drag-зоны. Это вне рамок; JSON-кривая достаточна для агента и продвинутых.

Проверка вёрстки: 19 полей на мобильной ширине — скролл окна плагина уже есть; убедиться, что фиксированная высота секции пресетов не обрезает подсказку.

## 7. Тесты

### 7.1 Unit (vitest, `packages/core/test/photo-tone.test.ts`, `photo-detail.test.ts`, `photo-color-extra.test.ts`)

Общие хелперы: `img(w,h,fn)` — генерация пикселя; `snap(img)` — копия `data`; `same(a,b)` — побайтовое сравнение.

**Кривые / LUT**
- identity: `evalCurve([{x:0,y:0},{x:255,y:255}], k) === k` для k = 0..255; `buildCurveLut(undefined)` и `buildCurveLut([])` — идентичность; `buildCurveLut([{x:10,y:10}])` — идентичность.
- монотонность: точки `(0,0),(64,80),(128,120),(192,210),(255,255)` → LUT неубывающая (проверить все 255 соседних пар), `lut[0]=0`, `lut[255]=255`, `|lut[64]−80| ≤ 2` (точка проходит через узлы с точностью округления), промежуточные значения не выходят за `[80,120]` на `[64,128]` (отсутствие выбросов Эрмита).
- неупорядоченные точки: `(255,255),(0,0),(128,200)` дают тот же LUT, что отсортированные; дубли x — побеждает последняя.
- мусор: точки с `NaN`, `±Infinity`, не-объекты отбрасываются; `{x:Infinity,y:5}` → x=255, `{x:-Infinity}` → 0; всё выброшено → идентичность.
- оценка через LUT: `tonePhoto` с кривой `(0,0),(128,50),(255,255)` на сером 128 → примерно 50 (±1).

**Экспозиция / уровни / контраст**
- exposure +1 на 110 → ожидаемо 151 ±2 (расчёт по sRGB-декоду, §2.2); exposure −1 на 200 → ~148 ±2; exposure ±2 зажимается.
- levels: 128, `{inBlack:32, inWhite:224}` → 128; с `gamma:2` → 180 ±1; `outBlack:10, outWhite:245` без гаммы → 128 ±1; `inWhite <= inBlack` → шаг пропущен (вход).
- contrast: `contrast:0` — вход; `+0.5`: 64 → меньше (проверить `out[64] < 64`), 191 → больше, 0 и 255 неизменны; `−0.5` наоборот; монотонность LUT сохраняется.

**Тени/света**
- блочная картинка 64×64: левая половина RGB(20), правая (240), `shadows:0.5` → в глубине левой половины значение ≈ 81 ±3 (по §2.4), правая половина не изменилась (байт-в-байт, расстояние от границы > 2·rSH); `highlights:-0.5` → 240 → ≈ 186 ±3; тени не меняют светлое, света не меняют тёмное.
- граница: на стыке нет перепада ярче, чем разница краёв (маска размыта) — проверить, что в пределах 2 px от стыка нет выброса > 1.25·разницы блока (анти-гало).
- alpha: пиксель с `a=0` остаётся точной копией.

**Clarity / HDR / Dehaze**
- clarity на константной картинке (100) → байт-в-байт вход; на шахматке 40/200 `clarity:0.6` — дисперсия яркости растёт на ≥ 20%.
- hdr: константа 51 (L=0.2), `hdr:{strength:1, detail:0}` → 0.5 + (0.2−0.5)·0.4 = 0.38 → 97 ±2; `hdr:{strength:0, detail:0}` — вход; detail на шумной картинке повышает локальную дисперсию, на константе — вход.
- dehaze: синтетика `I = 0.6·J + 0.4·A` (J — блоки 0.2/0.8, A=[200,210,220]) с `dehaze:1` → контраст между блоками растёт (≥ 1.3×), средний `min(r,g,b)` падает; однородная картинка (ровный серый) при `dehaze:1` → байт-в-байт вход (t не меняет цвет); `dehaze:-1` на контрастной картинке сближает блоки.
- защита: dehaze>0 на картинке без дымки (A_dark < 0.05, т.е. тёмная картинка 20/30/40) → шаг пропускается (флаг `hazeFound=false` внутри, результат = вход при прочих нулях).

**autoTone**
- градиент 90..160: `inBlack` ∈ [88, 94], `inWhite` ∈ [156, 162], `|gamma−1| < 0.2`; тёмный кадр (все 20..50): `shadows > 0`; пересвеченный (200..255): `highlights < 0`; однородный 128 → нули/дефолты; вход не изменён.

**Цвет**
- `whiteBalance({temp:1})` на 128: r = round(128·2^0.35) = 163 ±1, b = round(128·2^−0.35) = 100 ±1, g = 128; `tint:1`: g = round(128·2^−0.28) = 105 ±1; нули → вход.
- `autoWhiteBalance`: серый (128,128,128) → |temp| < 0.02, |tint| < 0.02; кадр с синим оттенком (100,110,140) → temp > 0.1 (теплее, чтобы нейтрализовать синий).
- `vibrancePhoto`: насыщенный пиксель (255,0,0) при `vibrance:0.5` меняется слабее, чем бледный (150,120,120) — сравнить прирост `max−min`; `saturation:-1` → r=g=b (серый, разница ≤ 1); серый вход → вход.
- `hslMix`: пиксель (0,255,0) с `green:{hue:0.5}` → оттенок вырос (в сторону aqua, h > 120); `green:{saturation:-1}` → серый; `green:{luminance:0.5}` → светлее; серый (128,128,128) — байт-в-байт; на стыке 59°/61° при `yellow:{hue:0.5}` — разница выходов ≤ 3 (плавный вес, нет ступеньки); `skin` и `orange` дают сходный сдвиг на (230,150,110).
- `splitTone`: тёмный серый (30) при `{shadowHue:210, shadowSat:1, strength:1}` → b растёт, r падает; белый (255) не меняется; `strength:0` → вход; `balance` сдвигает точку раздела.
- `gradientMap`: `[{0,'#000000'},{1,'#ffffff'}]` на сером 128 → r=g=b=128 (L=128) ±1; чёрный → 0, белый → 255; `[{0,'#ff0000'},{1,'#00ff00'}]` на чёрном → красный, на белом → зелёный; `strength:0` → вход; один стоп → плоский цвет.
- `colorBalance`: нули → вход; тёмный пиксель (30,30,30) при `shadows:[1,0,0]` → `r−g` растёт на ~0.25·wS·255, при `preserveLum` яркость меняется ≤ 1; белый при `shadows:[1,0,0]` не меняется.
- `colorGrade({preset:'portrait'})` на нейтральном портретном макете: тёплый сдвиг (r>b растёт), сильное насыщение не растёт (vibrance).

**Детали**
- `denoisePhoto`: константная картинка → байт-в-байт при `luminance:100, color:100` (guided на var=0 даёт q=Y); шумная картинка (гауссов шум ±20, детерминированный `mulberry32`) с `luminance:60` → СКО яркости падает ≥ 35%; ступенька 40/200: градиент на стыке сохраняется ≥ 70% исходного (edge-preserving); `luminance:0, color:0` → вход даже при `detail:100`; цветной шум (шахматка Cb/Cr) с `color:80` → разброс Cb/Cr падает ≥ 50%, яркость не меняется.
- `sharpenPhoto`: константа → вход; ступенька 80/180 при `{amount:1}` → пиксель у светлой стороны не превышает `180 + halo·0.2·255` и не ниже 0/255; при `{amount:1, halo:0}` → пиксель ровно 255 (ограничение снято, но клиппинг не даёт >255); шум ±3 на ровном фоне при `threshold:0.02` не усиливается (байты не изменились); `amount:0` → вход.
- `microContrast`: константа → вход; шахматка 40/200 `{amount:0.5}` — дисперсия растёт, но `|out−in| ≤ 0.25·0.5·255 + 1`.
- `detailPhoto`: композит равен последовательности `sharpenPhoto(microContrast(denoisePhoto(img, d), m), s)` байт-в-байт; все нули → вход.
- alpha: прозрачные пиксели не меняются, альфа на выходе = вход.

**Границы и инварианты**
- `0×0`, `1×1`, буфер короче `w*h*4` — не падает, возвращает копию/пустую картинку; `data.length` не меняется.
- Все опции `NaN` → дефолт (результат равен вызову без опций); `±Infinity` → граница (например, `exposure: Infinity` = 2, `sharpen: Infinity` = 2); нечисловые строки → дефолт.
- Immutability: `snap` до/после для каждой публичной функции.
- Детерминизм: два вызова с одними опциями → `same` true.
- Все публичные функции — чистота по буферу (нет `Math.random` — grep-тест по исходникам модулей).

**Плагины**
- `BUILTIN_PLUGINS` содержит `plug_photo_tone`, `plug_photo_color`, `plug_photo_detail`; у каждого 5 пресетов, ≤ 24 параметров, все id из `[a-z0-9_]`.
- `resolvePluginOps(plugin)` (дефолты) → 1 шаг `op:'photo'` с ожидаемым `action`; значения не меняют картинку: прогнать через маппинг полей в опции ядра — байт-в-байт вход.
- `resolvePluginOps(plugin, preset.values)` — тип значений сохраняется (числа числами, флаги булевыми), а результат применения пресета равен применению эталонного пресета движка (`TONE_PRESETS` и т.д.) при маппинге полей — сверка таблиц §5 ↔ §3.
- `sanitizePresets(plugin.presets, plugin.params)`: все ключи пресетов известны, значения в диапазонах; `activePresetOf` на дефолтах = null.
- `pluginDefaults` → значения по умолчанию ровно ожидаемые (0 / none / false / 50 / 1 / 0.01 / 0.3 / цвета).

**Производительность (1000×1000, один запуск, лимит с запасом ×3 на CI)**
- `tonePhoto` с full-набором (кривые + тени/света + clarity + hdr + dehaze) < 1500 мс.
- `colorGrade` с полным набором (WB + vibrance + hsl + balance + split + gradient) < 700 мс.
- `denoisePhoto({luminance:60, color:50})` < 900 мс; `sharpenPhoto({amount:1})` < 500 мс; `microContrast({amount:0.5})` < 400 мс; `detailPhoto` полный < 2000 мс.
- 12 Мп (4000×3000) — отдельный «медленный» тест (можно `it.skip` по умолчанию) с лимитом 4000 мс: sanity-проверка отсутствия O(N·r²).

### 7.2 Браузерные проверки (ручные/Playwright)

1. Открыть Библиотеку → «Тон и свет»: пресет «HDR-пейзаж» → картинка меняется, пресет подсвечен, подсказка под пресетами; кликнуть «Портрет» — прежние ползунки сброшены (проверка §6.1).
2. Выбрать пресет и подвигать `clarity` — результат отличается от чистого пресета (база + правка поверх); «Применить» без изменений даёт сообщение «Тон не задан…» (не портит картинку).
3. «Цветокоррекция»: `hsl_range` → поля HSL активируются/гаснут; `grad_strength` > 0 меняет тени/света; «Портрет» не оставляет зелёной кожи.
4. «Детали и шум»: «Ночь» на шумном фото — шум заметно спадает, края целы; «Пейзаж чёткий» — резкость без белых каёмок на небе (zoom 200%).
5. Прозрачная PNG: после всех трёх плагинов фон остался прозрачным, край без чёрной каймы.
6. 12 Мп JPEG: применить «Тон и свет» и «Детали и шум» — без зависания интерфейса дольше ~1.5 с на шаг; повторить «Детали и шум» дважды — нет накопления ореолов.
7. Агент: `photo action=tone preset=hdr`; `photo action=color hsl={"skin":{"luminance":0.15}}`; `photo action=detail preset=night` — summary читаемый, `analyze` отражает изменения, undo работает.
8. PluginSheet: длинный лист (19 полей) прокручивается, кнопка «Применить» не уезжает; на узкой ширине подписи не обрезают числовые поля.

## 8. Риски и что осознанно не делаем

**Риски**
- **Главный поток.** Расчёт идёт синхронно в `applyPhotoOp`; на 12 Мп полный `detail` может занять ~1–1.5 с и подморозить UI. Митигация: бюджеты §7.1, капы радиусов, отказ от лишних буферов; в перспективе — Worker (вне рамок). Если `width*height > 16e6` — можно показать в summary «обработка большого кадра, подожди».
- **Память.** Guided-фильтр держит 4·N Float32 (192 МБ на 12 Мп) + копии RGBA. Реализация обязана переиспользовать буферы (Y/Cb/Cr, meanI/meanII, a/b — считать последовательно, освобождая). При `N > 24 Мп` — fallback: цветной шумодав box-размытием без guided (или снизить обработку по маске), чтобы не поймать OOM вкладки.
- **Ореолы.** clarity/hdr/микроконтраст/резкость могут давать галло при экстремальных значениях. Ограничители: `w = 4L(1−L)`, сжатие к 0.5, `halo`, клиппинг-защита. Полностью исключить нельзя — это свойство локальных операций; пресеты подобраны умеренно.
- **Dehaze** предполагает модель дымки (A + t·J): на закатах и небе может перетемнить; `dehaze > 0.5` на кадре без дымки даст грязь. Защита — `min(A) < 0.05` → пропуск; в hint — «+ снимает дымку».
- **Auto WB** (gray-world) ошибается на сценах с большим цветным объектом; отбраковка `s ≤ 0.35` смягчает, но не лечит. Это «подсказка», не замена ручному temp/tint.
- **HSV для HSL-миксов** даёт сдвиг воспринимаемой яркости при повороте оттенка (зелёный→жёлтый светлее). Для ±30° это приемлемо; Lab дал бы точнее, но дороже.
- **Детерминизм float.** Все алгоритмы — арифметика float64/float32 без трансцендентных нестабильностей; `pow` в LUT считается 256 раз, не на пиксель. Единственная зависимость — IEEE-округление, одинаковое в V8.
- **Дублирование таблиц пресетов** (ядро и плагин) — риск расхождения; закрывается тестом §7.1 («Плагины»).
- **Скрытый конфликт имён:** действия `tone/color/detail` не пересекаются с существующими; `color` в args плагинов — поле плагина, а в `photo` — имя действия; не путать с параметром `color` в `remove_bg` (там строка цвета). В новых действиях `color` как параметр не используется (цвета — `grad_shadow`/`grad_light`).

**Осознанно не делаем**
- нет импорта/экспорта 3D LUT (.cube), камерных профилей, обработки RAW;
- нет кривых параметрических (по ползункам) и интерактивного графика кривой — только точки в JSON/поле text;
- нет локальных кистей/радиальных масок внутри этих плагинов (это отдельный `plug_photo_select`/маски `photoFx`);
- нет шумодава вейвлетами/BM3D и нелокальных средств — только guided + box (детерминизм и предсказуемое время);
- нет резкости по каналам/цветности отдельно (кроме цветного шумодава) и «умной резкости по контурам» (edge-mask sharpen);
- нет Lab/OKLab-цветового пространства, перцептивной гаммы, HDR-дисплея (PQ/HLG);
- нет пакетной обработки пачки разными настройками (это `target: all` + один пресет);
- нет авто-подбора параметров по содержимому (кроме `autoTone`/«Автотон» и `autoWb`), без ML;
- не трогаем существующие `adjustPhoto`, `gradePhoto`, `FILTER_PRESETS`, `STYLE_PRESETS` — старые пути работают как раньше; их сведение с новыми — отдельная задача.

**Порядок внедрения (для реализации):**
1) `boxBlurFloat/blurLumaFast` + тесты границ и альфы; 2) `photoTone.ts` (кривые/уровни/LUT → тени-света → clarity → HDR → dehaze → autoTone) + тесты; 3) `photoColor.ts` (WB → vibrance → HSL → balance → split → gradient) + тесты; 4) `photoDetail.ts` (denoise → micro → sharpen → composite) + тесты; 5) `PhotoOp`/photoTool/applyPhotoOp + skip-сообщения; 6) плагины и тесты сверки пресетов; 7) правки `tools.ts` (+37 символов) и PluginSheet (сброс пресета); 8) браузерные проверки из §7.2.





