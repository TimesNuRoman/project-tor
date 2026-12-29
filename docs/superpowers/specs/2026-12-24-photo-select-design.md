# Выделение, маски, ретушь и фон уровня Photoshop: спецификация

Дата: 2026-12-24. Статус: проектирование, исходники не меняются.

Объект: новые фото-инструменты ядра и плагины поверх них:
- `plug_photo_select` — «Умное выделение» (маска + операция над выделением);
- `plug_photo_portrait` — «Портретная ретушь»;
- `plug_photo_focus` — «Фокус и фон»;
- `plug_photo_repair` — «Удаление объектов и восстановление» (обёртка над content-aware fill).

Связанные файлы: `packages/core/src/photo.ts` (PixelImage, clamp, parseHex, featherMask, gaussianBlur), `photoSmart.ts` (умное снятие фона, alphaBounds), `photoFx.ts` (buildMask, applyMasked, maskToLayer, box-размытие), `apps/web/src/lib/photoTool.ts`, `photoStyle.ts`, `photo.ts`, `apps/web/src/components/PluginSheet.tsx`, `packages/core/src/plugins-data-photo.ts`, `plugins.ts`, `tools.ts`.

Общие ограничения дизайна:
- только детерминированный JS над `PixelImage` / `Float32Array`, без WASM, ML, воркеров и внешних библиотек;
- вход не мутируется: каждая функция возвращает новый буфер; маски — новые `Float32Array(width*height)`;
- нет `Math.random`, `Date.now`, обхода коллекций без сортировки: один и тот же вход даёт побайтно один результат;
- все числа опций проходят санитайзер: `NaN`/не-число → дефолт, `±Infinity` → граница диапазона; координаты только конечные, иначе операция пропускается с сообщением (как `coord()` в `photo.ts`);
- бюджеты на 12 Мп: любое действие ≤ 3–4 с на среднем ноутбуке; тяжёлые операции (content-aware, боке, зум) имеют жёсткие капы области/радиуса/итераций и предсказуемый fallback;
- система координат выделения: непрерывные координаты кадра, пиксель `(i, j)` занимает `[i, i+1) × [j, j+1)`, его центр — `(i+0.5, j+0.5)`. Сид-точка приводится к пикселю `floor`. (Старые `healSpot`/`cloneStamp` сохраняют свою конвенцию «центр пикселя = целое» — их контракт не меняется.)

## 1. Что делает инструмент идеальным

### 1.1 `plug_photo_select` — «Умное выделение»

Идеальный инструмент:
- выделяет объект одной точкой (magic wand), прямоугольником, эллипсом, полигоном или по цвету во всём кадре — без мыши и без интерактива, только параметрами;
- допуск, смежность/глобальность, остановка на локальном перепаде, сглаживание в пикселях, уточнение края по изображению и очистка от цветной каймы;
- операции над маской: заменить / добавить / вычесть / пересечь (базовая маска передаётся в опциях API);
- результат выделения — не самоцель: одним действием внутри маски затемнить, размыть, обесцветить, залить цветом, усилить резкость, вырезать фон (оставить выделенное или удалить выделенное) или сохранить маску отдельным слоем;
- пустое выделение или выделение «во весь кадр» не портит картинку: операция пропускается с понятным сообщением;
- пресеты закрывают типовые задачи: «вырезать объект по точке», «мягкое затемнение», «цветовой диапазон → ч/б», «полигон → заливка», «оставить эллипс на прозрачном».

### 1.2 `plug_photo_portrait` — «Портретная ретушь»

Идеальный инструмент:
- сглаживает кожу, сохраняя поры и микроконтраст: edge-preserving фильтр + возврат высокочастотной текстуры с регулятором «текстура»;
- работает по маске кожи, поэтому волосы, глаза, одежда и фон не «пластилинятся»; есть переключатель «только кожа»;
- подтягивает детали (глаза, губы, волосы) на высокоградиентных участках вне кожи, без ореолов и без шума;
- выравнивает тон кожи мягко и предсказуемо;
- удаляет красные глаза: автоматически находит красные зрачки или работает по заданной области, восстанавливает цвет по G/B, сохраняет блики;
- умная резкость по яркости с порогом и ограничением переколебаний (никаких белых ореолов);
- пресеты: Портрет, Документы, Автостоп-кадр, Мягкий свет, Драматичный;
- дефолты безопасны: на нейтральном фото эффект заметен, но не разрушает лицо.

### 1.3 `plug_photo_focus` — «Фокус и фон»

Идеальный инструмент:
- портретное размытие фона: сам находит субъект (по уже существующей альфе или по умному фону), размывает только фон и не «съедает» контур субъекта;
- на краю нет тёмного ореола и нет утечки цвета субъекта в фон: фон размывается «только фон» (взвешенное размытие по `1 − S`), край собирается по уточнённой маске;
- боке: переключатель между гауссовым размытием и дисковым ядром с усилением бликов;
- размытие по глубине: градиент (угол, from, to);
- motion blur (смаз по направлению) и зум-размытие как дополнительные режимы с жёсткими капами;
- если картинка уже прозрачная — альфа используется как маска субъекта без повторной сегментации;
- если субъект не найден — действие пропускается, картинка не портится.

### 1.4 Восстановление: content-aware fill, удаление объектов, red-eye, heal

Идеальный инструмент:
- заполняет выделенную область (прямоугольник, эллипс, полигон, точка-круг, цветовой диапазон) текстурой из окружения: продолжает градиенты, линии и повторяющиеся структуры;
- полностью детерминирован: одинаковый вход и опции — одинаковый результат;
- предсказуем по времени: на больших областях либо автоматически переходит на быстрый диффузионный fill с честным сообщением, либо пропускает операцию (в режиме `exemplar`);
- удаляет несколько объектов за один вызов (`areas`) объединённой маской;
- улучшенный heal: маленькие пятна лечатся быстро (кольцо/диффузия), большие — exemplar-inpainting; старый `healSpot` остаётся доступен как есть;
- red-eye: авто-детекция компактных красных областей (зрачков) или ручная область; чувствительность регулируется; не трогает красные губы, одежду и блики;
- никаких артефактов на прозрачности: патчи-образцы берутся только из непрозрачных пикселей, прозрачный фон не заполняется.

## 2. Алгоритмы

Общие обозначения: `W×H`, `N = W·H`, `M` — маска `Float32Array(N)` в шкале `0..1` (1 — выбрано). Цветовое расстояние — как в `photo.ts`/`photoSmart.ts`: `d = sqrt(0.3·ΔR² + 0.59·ΔG² + 0.11·ΔB²)`, диапазон 0..255.

### 2.1 Маски: базовая форма, эллипс, полигон (лассо)

- Прямоугольник и эллипс: используем существующий `buildMask` из `photoFx.ts` (`kind:'shape'`, `shape:'rect'|'ellipse'`, `rect`, `feather`) — не дублируем математику. `feather` — в пикселях, мягкий переход по расстоянию до края.
- Полигон (лассо): scanline even-odd по центрам пикселей `(i+0.5, j+0.5)`. Для каждой строки `j`: собрать пересечения рёбер с горизонталью `y = j+0.5`, отсортировать по `x`, закрасить интервалы `[x_{2k}, x_{2k+1})`. Сложность `O(H·E + N)`: при `E ≤ 200` это доли миллисекунды на 12 Мп. Самопересечения разрешаются правилом чётности (even-odd), точки вне кадра обрезаются; вершины не целые — допускаются; < 3 точек или нулевая площадь → пустая маска.
- Сглаживание края полигона: 4× суперсэмплинг по подпиксельным центрам `(i+0.25|0.75, j+0.25|0.75)` даёт антиалиасинг `0/0.25/0.5/0.75/1` (стоимость ×4 только по bbox полигона).
- Проценты: `coord:'pct'` → `x_px = x/100·W`, `y_px = y/100·H`, `w_px = w/100·W`, `h_px = h/100·H`. Для точки `w` — диаметр в процентах от `min(W,H)`.

### 2.2 Magic wand (по точке)

Параметры: `x, y` (px или pct), `tolerance` 0..255 (дефолт 32), `contiguous` (дефолт true), `stepTolerance` 0..64 (дефолт 12), `invert`.

1. Сид: `sx = clamp(floor(x), 0, W-1)`, `sy = clamp(floor(y), 0, H-1)`. Если `alpha(seed) < 8` — пустая маска (прозрачность цветом не является). Опорный цвет `C0 = RGB(seed)`.
2. Бинарная маска `raw`:
   - `contiguous = true`: BFS/DFS на `Int32Array`-очереди (как `floodFromEdges` в `photo.ts`, без роста JS-массива), 4-связность. Пиксель `p` проходит, если `alpha ≥ 8`, `d(C(p), C0) ≤ tolerance` и (если есть предыдущий `q`) `d(C(p), C(q)) ≤ stepTolerance`. Второе условие не даёт заливке «протечь» через мягкую границу светлого объекта к похожему фону;
   - `contiguous = false` (глобально): один проход по кадру, тот же критерий `d(C(p), C0) ≤ tolerance`, `alpha ≥ 8`. Сложность `O(N)`.
3. Сглаживание края (антиалиас, без отдельного feather): для каждого выбранного пикселя `w = clamp((tolerance − d)/soft, 0, 1)`, где `soft = max(6, tolerance·0.35)`. Внутри однородной области `d ≈ 0` → `w = 1`; у порога — полутон. Пиксели, не прошедшие критерий, получают 0.
4. `invert`: `w ← 1 − w` (прозрачные пиксели при инверсии остаются вне выделения: `alpha < 8 → 0`).
5. Дополнительно: `feather` (px) → `featherSelection` (2.5); `refine` → `refineMask` (2.6).

Сложность: `O(N)` по памяти и времени (очередь `Int32Array(N)` — 48 МБ на 12 Мп, освобождается сразу). На 1000×1000 — единицы миллисекунд.

### 2.3 Цветовой диапазон (color range)

- `color` (hex/rgb, дефолт `#ffffff`), `tolerance` 0..255, `contiguous` (дефолт false = по всему кадру), `x,y` — если `contiguous = true`, сид и связная заливка как в 2.2, но опорой служит заданный цвет.
- Глобальный режим: `w = clamp((tolerance − d(C(p), Ctarget))/soft, 0, 1)`, `soft = max(6, tolerance·0.35)`; `alpha < 8` → 0. Один проход `O(N)`.
- Цвет парсится существующим `parseHex` из `photo.ts`; невалидная строка валидируется в `photoTool` и заменяется дефолтом.

### 2.4 Операции над масками

`combineMask(a, b, op)`:
- `replace`: копия `b`;
- `add`: `clamp(a + b − a·b, 0, 1)` (объединение с корректным полутоном; при бинарных масках = max);
- `subtract`: `clamp(a·(1 − b), 0, 1)`;
- `intersect`: `a·b`.
Длины буферов не обязаны совпадать: работаем по `min(a.length, b.length)`, хвост — из `a` (инвариант `applyMasked`). `O(N)`.

### 2.5 Feather маски (пиксели)

`featherSelection(mask, W, H, radius)`: 3 прохода разделимого box-блюра (скользящее окно, `O(N)` независимо от радиуса), радиус каждого прохода `r = max(1, round(radius/√3))`; края — зажим к крайнему пикселю. `radius = 0` → точная копия. Радиус обрезается `0..64` px. Три прохода box дают гауссоподобный профиль `σ ≈ radius/1.5`, сумма маски сохраняется на плоских участках. Прозрачные пиксели не влияют на размытие маски — маска геометрическая.

### 2.6 Refine edge: edge-aware guided filter по маске

Цель: подтянуть границу маски к реальному краю изображения (волосы, мех, полупрозрачные края) и убрать «ступеньки» без ML.

1. Ведущее изображение `I` — премультиплицированные RGB (если есть альфа: `I·A`), `p = mask`.
2. Диагональный цветовой guided filter (упрощение цветного guided filter без матрицы 3×3 cov): для каждого канала `k ∈ {R,G,B}`: `a_k = cov(I_k, p) / (var(I_k) + ε)`, `b_k = mean(p) − a_k·mean(I_k)`, после чего `q = mean_i( Σ_k (a_k·I_k + b_k) / 3 )`. Все `mean`/`cov`/`var` — через box-окна радиуса `r` (скользящее окно, `O(N)`): 4 box-прохода на канал. Окно `r = 2 + round(refine·6)` (2..8), `ε = 0.02² + refine·(0.06² − 0.02²)` в шкале 0..1.
3. Порог и сдвиг: `shift ∈ [−1,1]` (`+1` растёт выделение, `−1` сжимается): `t = clamp(0.5 − shift·0.4, 0.05, 0.95)`, `soft = 0.08`, `q' = clamp((q − t)/soft + 0.5, 0, 1)`.
4. В `buildSelection` `refine > 0` использует `shift = 0` (сохраняет площадь), `refine = 0` фильтр не запускает вовсе.
5. Стоимость: ~4 box-прохода на канал ≈ 12–15 проходов `O(N)` → на 12 Мп ~1.5–2.5 с.
6. Инварианты: равномерная маска (все 0 или все 1) и постоянное изображение → маска не меняется; результат в `[0,1]`; при `refine = 0` маска возвращается копией.

### 2.7 Decontaminate (очистка цветной каймы)

Проблема: полупрозрачные пиксели края содержат цвет фона `B`. Решение — оценка переднего плана `F` (как в `smartRemoveBackground`, шаг 4, но для произвольной маски):

- `α = mask[p]`; трогаем только `0.03 < α < 0.97` (уверенные пиксели не меняем).
- Фон `B(p)` оценивается локально: средневзвешенное по окну `r = 3` (box), вес соседа = `(1 − α_j)`; если сумма весов < 0.5, берём средний цвет всех прозрачных пикселей кадра (или `[255,255,255]`, если прозрачных нет).
- Восстановление: `F = clamp((I − (1 − α)·B) / max(α, 0.05), 0, 255)`. `F` заменяет RGB, альфа не меняется.
- Инвариант: α = 1 и α = 0 не меняются; при `B = I` (кайма совпадает с фоном) RGB не меняется.
- `O(N)` + один проход статистики по прозрачным. Применяется в `select` после refine, только если `decontaminate = true`.

### 2.8 Применение к выделению (эффекты)

Все эффекты пишут только RGB, кроме `cutout`/`delete`/`mask_layer`, и смешиваются с исходником по `m = mask[p]` (произведение на силу). `strength` 0..1 (дефолт 0.5), для `blur` — радиус 1..64 px (дефолт 8), для `sharpen` — 0..2 (дефолт 0.6).

| effect | что делает | формула / инвариант |
| --- | --- | --- |
| `darken` | затемняет | `out = I·(1 − m·strength·0.75)`; при `strength=1, m=1` канал ×0.25 |
| `blur` | размывает внутри | гаусс через 3 box-прохода (O(N)), премультиплицированно по альфе; смешение `I·(1−m)+blur(I)·m` |
| `desaturate` | обесцвечивает | `lum = 0.2126R+0.7152G+0.0722B`; `out = I + (lum − I)·m·strength` |
| `fill` | заливает цветом | `out = I·(1−m·strength) + C·m·strength`; C из `parseHex(fillColor)`; альфа не меняется |
| `sharpen` | усиливает резкость | unsharp 3×3 по яркости, порог 0.02, overshoot clamp ±0.12; смешение по `m·min(1, sharpen)` |
| `cutout` | оставить выделенное, фон прозрачный | `A' = A·m`; RGB не меняется |
| `delete` | удалить выделенное | `A' = A·(1−m)`; RGB не меняется |
| `mask_layer` | маска отдельным слоем | белое поле RGB=255, `A = m·255` (как `maskToLayer`) |

Размытие и unsharp работают только по bbox маски + радиус, поэтому для маленьких выделений на 12 Мп стоимость пропорциональна области. Для `cutout`/`delete` при `m`, покрывающем > 99.5% непрозрачных пикселей, — skip.

### 2.9 Content-aware fill (exemplar inpainting, Criminisi/«приоритет границы»)

Вход: маска `M` (дыра = `M > 0.5`), опции: `patch` 5..15 нечётный (дефолт 9), `search` 16..128 px (дефолт 48), `method: 'auto'|'exemplar'|'diffuse'` (дефолт `auto`), `noise` 0..1 (дефолт 0), `maxArea` (дефолт 60000 px, жёсткий кап 200000).

Шаг 0. Валидация: пустая маска → копия; `W < patch` или `H < patch` → skip; площадь `A > maxArea` → `auto`: diffuse, `exemplar`: skip; прозрачных пикселей в дыре > 50% → skip; известных непрозрачных пикселей < `patch²` → skip.

Шаг 1. Состояние: `known[N]` (1 — известен/заполнен), `conf[N]` (1 для известных, 0 для дыры), `out = copy(input)`. Источники — только исходно известные непрозрачные пиксели (`alpha ≥ 250`, не в дыре); заполненные пиксели источниками не становятся (нет «расползания» артефактов).

Шаг 2. Фронт: дыр-пиксели, у которых есть 4-сосед с `known = 1`. Пустой фронт — конец.

Шаг 3. Приоритет каждого `p` фронта (Criminisi):
- `C(p) = Σ conf(q) / patch²` по патчу вокруг `p`;
- `D(p) = |∇I_⊥(p) · n(p)| / 255`: градиент яркости по известным соседям (центральная разность, отсутствующие заменяются нулём), `n` — нормаль фронта (направление на ближайший неизвестный сосед); если известных соседей нет — `D = 0.001`;
- `P(p) = C(p)·D(p)`; выбор максимума — детерминированный binary heap; при равенстве приоритетов (в пределах `1e-12`) выигрывает меньший индекс `y·W+x`. Порядок обхода фронта — по возрастанию индекса.

Шаг 4. Лучший патч-образец `q`:
- Кандидаты: центры, для которых весь `patch×patch` в кадре, все пиксели исходно известны и непрозрачны, центр в окне `|qx−px| ≤ search, |qy−py| ≤ search`. Пустое множество — расширяем окно до всего кадра; и там пусто — diffuse для остатка.
- Если кандидатов больше `Qmax = 4096`, шаг `stride = ceil(sqrt(K/4096))`: перебираем `qy` и `qx` с шагом `stride`, затем добавляем кандидатов из окна `2·patch` вокруг `p` вне шага (близкие патчи участвуют всегда). Сложность кап: `Q ≤ ~5000`.
- Метрика: взвешенная SSD по известным пикселям патча `SSD(q) = Σ_{k ∈ known} [0.3·ΔR² + 0.59·ΔG² + 0.11·ΔB²] / |known|`. Без нормализации среднего (сохраняем истинную яркость — иначе на градиенте появится «заплатка»). Сравнение строго `<`, перебор по `(qy, qx)` по возрастанию → при равенстве выигрывает верхний-левый кандидат.
- Дополнительное предпочтение при почти равных SSD (разница < 2%): кандидат ближе к `p` (меньшее `|qx−px|+|qy−py|`).

Шаг 5. Синтез: для неизвестных пикселей патча `p` копируем RGB из `q + смещение`, `known = 1`, `conf = C(p)`. Пиксели с `alpha < 8` в дыре не копируем (остаётся прозрачность), `known = 1`. Пересчитываем фронт.

Шаг 6. Бюджет: `budget = 2.5e8` «пиксельных сравнений». Оценка `work ≈ steps·patch²·Q`, `steps ≈ A/(patch²/2)`, `Q = min(candidates, 5000)`. Если `work > budget`: `auto` → diffuse; `exemplar` → skip с сообщением. При исчерпании в процессе — остаток добиваем diffuse.

Шаг 7. Композитинг: `out = input·(1 − M) + filled·M` (маска сглаживает край, `feather > 0` даёт мягкую стыковку). Возвращаем `{ image, filledPixels, method, skipped? }`.

**Диффузионный fallback**: инициализация дыры средним цветом известных пикселей; до 64 итераций (или пока максимальное изменение < 0.5/255) обновляем дыру по Гауссу–Зайтелю: `new = Σ w_k·I_k / Σ w_k` по 8 соседям с весами `1, 0.5` (4- и диагональные), используя известные и уже обновлённые пиксели. Сложность `O(Iter·A·8)`, `A ≤ 200000` → ≤ 100 млн операций (~0.5–1 с). При `noise > 0`: детерминированное зерно `mulberry32(0x9e3779b9)`, амплитуда `noise·12`, один раз по индексу. Для больших ровных областей (небо, стена) результат лучше exemplar.

**Оценка сложности exemplar**: `O(S · P² · Q)`, где `S ≈ A / (P²/2)` (патч 9 → `A/40`), `P² ≤ 225`, `Q ≤ 5000`; бюджет ограничен. Дыра 100×100: `S ≈ 250`, `P²=81`, `Q ≤ 5000` → ≤ 100 млн сравнений ≈ 0.5–1.5 с.

Ограничения: метод не понимает семантику, может повторять текстуру/плитку на однородных больших дырах; не поддерживает поворот/масштаб патчей; копирует шум вместе с текстурой.

### 2.10 Удаление объектов и области

`buildAreaMask(img, area)` — `shape`:
- `rect` — x,y,w,h (px или pct), `margin` px расширяет наружу;
- `ellipse` — центр (x+w/2, y+h/2), полуоси w/2, h/2, margin наружу; через `buildMask`;
- `polygon` — points (JSON-массив пар/объектов или строка «x,y x,y»), margin не применяется;
- `point` — круг с центром (x,y) и диаметром `w` (px/pct от min(W,H)), margin;
- `color` — цветовой диапазон по `color`/`tolerance`, `contiguous` = true от точки x,y (если задана) или глобально.
`remove_object` принимает `areas` — JSON-массив описаний (до 16); маски объединяются `add`, затем один `contentAwareFill`. `margin` кап 64 px. `feather` (0..16 px) — только для композитинга результата, не для поиска дыры.

### 2.11 Улучшенный heal

`healRegion(img, mask, opts)` = `contentAwareFill` с `patch = 2·clamp(round(radius/3),2,7)+1`, `search = clamp(3·radius, 24, 96)`, `method: 'auto'`. Для `photo action=heal`: `mode` не задан или `auto`: `radius ≤ 14` → прежний `healSpot`; `radius > 14` → `healRegion`; `mode='color'` → `healSpot`; `mode='content'` → `healRegion`. Сигнатура и результат `healSpot` не меняются.

### 2.12 Портрет: маска кожи, сглаживание, детали, тон, резкость, red-eye

**Маска кожи** `skinMask(img): Float32Array`:
- для пикселя с `alpha ≥ 8`: `Y = 0.299R+0.587G+0.114B`, `Cb = 128 − 0.168736R − 0.331264G + 0.5B`, `Cr = 128 + 0.5R − 0.418688G − 0.081312B`;
- кандидат: `Y > 35`, `77 ≤ Cb ≤ 127`, `133 ≤ Cr ≤ 173`, `R > G`, `G > B`, `R − B > 10`, `R > 45` (диапазоны покрывают светлую и тёмную кожу);
- убрать одиночные пиксели: 3×3 порог (≥ 5 из 9 соседей) — один проход `O(N)`;
- размыть маску box-радиусом `r = max(2, round(min(W,H)·0.01))` (2 прохода) для мягкого перехода. `O(N)`.
Ограничение: может захватить дерево, бежевую стену, тёплую одежду; переключатель `skinOnly` и пресеты дают контроль.

**Сглаживание кожи** (`smooth` 0..1, `texture` 0..1):
- guided filter по цвету (диагональный, как 2.6) с `r = 2 + round(8·smooth)` (2..10), `ε = lerp(0.006, 0.035, smooth)`, 1 проход → `q`;
- микроконтраст: `lum = 0.2126R+0.7152G+0.0722B`, `lp = boxBlur(lum, r=2)`, `hp = lum − lp`; `q_textured = q + hp·texture·0.8` (одинаковая добавка в R,G,B — сохраняет цвет, возвращает поры);
- смешение: `out = I·(1 − m·k) + q_textured·m·k`, `k = 0.25 + 0.75·smooth`, `m = skinOnly ? skinMask : 1`;
- инварианты: `smooth = 0` → без изменений; плоский участок остаётся плоским; резкий край сохраняется; при `texture = 1` шум почти не меняется.

**Детали глаз/губ** (`detail` 0..1):
- `lp = boxBlur(lum, 2)`, `delta = (lum − lp)·detail·0.9`;
- вес `w = clamp((|∇lum| − 0.04)/0.08, 0, 1) · (1 − 0.85·skinMask)`: работает на контрастных краях (ресницы, радужка, контур губ) и почти не трогает кожу;
- `out = I + delta·w`, overshoot ограничен ±0.12·255.

**Тон кожи** (`tone` −1..1, дефолт 0.1): на пикселях `m = skinMask`: `R += m·tone·0.08·255`, `B −= m·tone·0.055·255`; при `tone < 0` — наоборот (холоднее); лёгкое выравнивание насыщенности `sat = lerp(sat, sat·0.92, m·|tone|·0.5)`. `O(N)`.

**Умная резкость** `smartSharpen(img, {amount 0..1.5, radius 1..3, threshold 0.015})`: по яркости `blur = boxBlur(lum, radius)`, `d = lum − blur`; `|d| < threshold` → 0; `d' = clamp(d·amount, −0.12, 0.12)`, ограничение локальным диапазоном 3×3: `d' = clamp(d', localMin − lum, localMax − lum)`; добавить `d'` ко всем каналам, clamp. `O(N)`.

**Red-eye** `redEyeRemove(img, {x?, y?, radius?, sensitivity 0..1, amount 0..1})`:
- область: если заданы x,y,radius — круг; иначе авто по всему кадру;
- критерий: `redness = R − max(G,B)`, `ratio = R/(G+B+1)`; `ratioTh = 1.9 − 0.9·sensitivity`, `R ≥ 60`, `redness ≥ 28`, `alpha ≥ 8`, не белый блик (`G+B > 380` исключаем);
- авто: связные компоненты 8-связностью, отбрасываем: площадь < 4, площадь > 0.02·N, bbox > 0.25·min(W,H), заполненность bbox < 0.25; сортировка по площади desc, затем (y,x); до 8 компонент; если кандидатов > 64 — отбрасываем мелкие (< 0.05% кадра);
- восстановление: `t = clamp((redness − 28)/(40 + 80·(1−sensitivity)), 0, 1) · amount` (сглаживается box 3×3 по `t`); `R' = R·(1−t) + clamp(0.55·G + 0.45·B, 0, 255)·t`; если `R' > G·1.15`, `R' = lerp(R', G·1.15, t)`; блики (`min(R,G,B) > 200`) не трогаем;
- возвращает `{ image, fixed }` (пиксели с `t > 0.1`). Инварианты: не-красные пиксели не меняются; при `amount = 0` — копия.

### 2.13 Фокус и фон

**Маска субъекта** `subjectMask(img, opts)` (1 — субъект, 0 — фон):
1. Если `transparentShare(img) ≥ 0.01` — субъект = `alpha/255`, уточнение guided-фильтром r=4, ε=0.01.
2. Иначе — умное снятие фона: переиспользуем логику `smartRemoveBackground` (кластеры цветов периметра + заливка от краёв + локальный шаг). Для этого из `photoSmart.ts` экспортируется `smartBackgroundMask(img, {tolerance?, feather?}): Float32Array` (рефакторинг без изменения поведения `smartRemoveBackground`). `S = 1 − bg`.
3. `subject = 'ellipse'` — маска-эллипс через `buildMask` (x,y,w,h в px/pct).
4. Уточнение края: guided filter (r = 4..8, ε = 0.015) + `edge` 0..1: `S' = smoothstep(0.5−soft, 0.5+soft, S)`, `soft = 0.04 + 0.12·edge`; затем 1–2 box-прохода радиусом `round(edge·4)`. Инвариант: `edge=0` → почти бинарная маска; `edge=1` → мягкий переход ≤ 8 px.

**Размытие фона (portrait)**:
- фон размывается «как только фон»: `w = 1 − S`; `num = blur(I_premult·w)`, `den = blur(w)`, `bgBlur = num / max(den, 0.02)`; при `den < 0.02` — средний цвет фона кадра. Исключает утечку цвета субъекта и тёмный ореол у контура.
- гаусс: 3 прохода box с `r = round(blur/3)` (O(N)); `blur` 0..64 px, не больше `min(W,H)`.
- боке (диск), `bokeh` 0..1, при `bokeh > 0` и `blur > 3`: downsample фона `w·I` и `w` в `d = max(1, ceil(blur/8))` → радиус `ρ = ceil(blur/d) ≤ 8`, отсчётов диска ≤ ~201; ядро `Σ_{dx²+dy² ≤ ρ²} k(x)·I(x)`, `k = 1 + bokehBright·(lum/255)²·4`; нормализация; апскейл bilinear; верхние `blur/2` px у края — гаусс; итог `bg = lerp(gauss, bokehBlur, bokeh)`; сложность `O(N·201/d² + N)`; кап `N·4`.
- переход у субъекта: субъект резкий (`I·S`), фон `bg·(1−S)`; при `edge > 0` — лёгкое расширение размытия внутрь субъекта (`S_soft = blur(S, round(edge·blur·0.25))`), но `preserveSubject` (дефолт true) ограничивает расширение ≤ 2 px; итог `out = I·S_eff + bg·(1−S_eff)` (премультиплицированно по альфе).

**Размытие по глубине (depth)**: маска `D` = `buildMask(gradient, angle, from, to, feather)`; `out = sharp·(1−D) + blur(sharp)·D` (gauss/боке).

**Motion blur** (`motion`): 1D box-ядро вдоль `angle` длиной `length` 1..64 px, треугольные веса `1 − |t|`; downsample-фактор `d = max(1, ceil(length/12))` → ≤ 13 отсчётов на точку; билинейная выборка, края clamp; `O(N/d²·13 + N)`. `length=0` → копия.

**Zoom blur** (`zoom`): центр `(cx,cy)` = `(x/100·W, y/100·H)`; `strength` 0..1 → масштаб `1 + 0.3·strength`; 16 шагов с билинейной выборкой `I(c + (p−c)/s_k)`; если `N > 3e6`, downsample `d = ceil(sqrt(N/3e6))` и апскейл bilinear; `O(min(N,3e6)·16)`, кап шагов 24.

### 2.14 Альфа, NaN, границы, детерминизм, отсутствие мутации

- **Alpha**: цветовые операции (wand, color range) игнорируют `alpha < 8`; `cutout/delete` меняют альфу; `fill`/`darken`/`desaturate` — нет. Размытия — премультиплицированно (`blur(RGB·A)/max(blur(A),ε)`), при `A = 0` RGB остаётся исходным. Content-aware не берёт прозрачные источники; дыра целиком прозрачна — skip.
- **NaN/±Infinity**: общий санитайзер (`optNum`/`optClamp`) — `NaN`/не-число → дефолт, `±Infinity` → граница; `x/y`/`points` с не-конечными координатами → skip. Выход — `Uint8ClampedArray` или маска `Float32Array` с `clamp(0,1)` (NaN→0).
- **Границы**: координаты и bbox обрезаются по кадру; отрицательные w/h разворачиваются; радиусы ограничены `min(W,H)` или капом; `< 2×2` для геометрии, `< patch` для exemplar — копия/skip.
- **Отсутствие мутации**: все функции копируют вход в начале или не пишут в него; тесты проверяют хэш входа до/после.
- **Детерминизм**: порядковые обходы, строгие сравнения `<`, tie-break по индексу; зерно — `mulberry32` с фиксированным seed.

### 2.15 Сводка сложности и капов

| Операция | Сложность | Кап / бюджет | 12 Мп (оценка) |
| --- | --- | --- | --- |
| wand / color range | O(N) | tolerance 0..255, step 0..64 | 0.2–0.5 с |
| polygon | O(H·E + N) | E ≤ 2000, 4× AA | < 0.1 с |
| feather 3×box | O(N) | radius ≤ 64 | 0.6–1.2 с |
| guided refine | O(N) | r ≤ 8, 1 проход | 1.5–2.5 с |
| decontaminate | O(N) | окно r = 3 | 0.3–0.6 с |
| эффект blur/sharpen в маске | O(bbox + N) | radius ≤ 64 | 0.1–1.0 с |
| skinMask + smooth + detail + sharpen | O(N) | r ≤ 10, 1 проход guided | 2–3.5 с |
| red-eye auto | O(N) + компоненты | компоненты ≤ 64, max 8 глаз | 0.3–0.8 с |
| focus portrait (gauss) | O(N) × box | blur ≤ 64 | 2–3.5 с |
| focus bokeh | O(N·201/d² + N) | ρ ≤ 8, d = ceil(blur/8) | 2.5–4 с |
| focus motion/zoom | O(N/d²·K + N) | K ≤ 24, даунсэмпл до 3 Мп | 1.5–3 с |
| content-aware exemplar | O(S·P²·Q) | patch 5..15, Q ≤ 5000, budget 2.5e8, area ≤ 60k (кап 200k) | ≤ 3 с |
| content-aware diffuse | O(Iter·A·8) | iter ≤ 64, A ≤ 200k | 0.5–1.5 с |
| heal регион | как content-aware | radius ≤ 128 | ≤ 3 с |

На 1000×1000 всё укладывается в 0.1–0.5 с (тесты ниже дают лимиты с запасом).

## 3. Публичный API ядра

Новые модули (экспорт через `packages/core/src/index.ts`):
- `packages/core/src/photoSelect.ts` — маски, выделение, edge refine, decontaminate, эффекты;
- `packages/core/src/photoHeal.ts` — content-aware fill, области, удаление объектов, healRegion;
- `packages/core/src/photoPortrait.ts` — кожа, сглаживание, детали, тон, умная резкость, red-eye;
- `packages/core/src/photoFocus.ts` — маска субъекта, размытие фона/боке/глубина/motion/zoom.
В `photoSmart.ts` добавляется экспорт `smartBackgroundMask` без изменения существующего поведения. `photo.ts` получает только 
опциональное `HealOptions.mode`.

### 3.1 photoSelect.ts

```ts
import type { PixelImage } from './photo';

export type Mask = Float32Array;
export type SelectMode = 'point' | 'rect' | 'ellipse' | 'polygon' | 'color';
export type MaskCombine = 'replace' | 'add' | 'subtract' | 'intersect';
export type SelectEffect =
  | 'darken' | 'blur' | 'desaturate' | 'fill' | 'sharpen'
  | 'cutout' | 'delete' | 'mask_layer';

export interface SelectOptions {
  mode?: SelectMode;            // 'point'
  coord?: 'px' | 'pct';         // 'px'; при 'pct' x/y/w/h — проценты 0..100
  x?: number; y?: number;       // сид (point/color) или левый-верхний угол (rect/ellipse)
  w?: number; h?: number;       // rect/ellipse; для point w — диаметр (в pct от min(W,H))
  points?: string | Array<[number, number] | { x: number; y: number }>;
  color?: string;               // '#ffffff'
  tolerance?: number;           // 0..255, 32
  contiguous?: boolean;         // true (point); для color по умолчанию false
  stepTolerance?: number;       // 0..64, 12
  invert?: boolean;             // false
  feather?: number;             // px 0..64, 0
  refine?: number;              // 0..1, 0
  decontaminate?: boolean;      // false
  combine?: MaskCombine;        // 'replace'
  baseMask?: Mask | null;       // для add/subtract/intersect
}

export interface WandOptions {
  x: number; y: number;
  tolerance?: number;        // 32
  contiguous?: boolean;      // true
  stepTolerance?: number;    // 12
  invert?: boolean;          // false
}

export interface ColorRangeOptions {
  color?: string;            // '#ffffff'
  tolerance?: number;        // 40
  contiguous?: boolean;      // false
  x?: number; y?: number;    // сид, если contiguous
  stepTolerance?: number;    // 12
  invert?: boolean;          // false
}

export interface RefineOptions {
  radius?: number;           // px 1..16, 4
  eps?: number;              // 0.0004..0.01, 0.0016
  shift?: number;            // -1..1, 0 (+ растёт, − сжимается)
  feather?: number;          // px 0..64, 0
}

export interface ApplySelectionOptions {
  effect: SelectEffect;
  strength?: number;         // 0..1, 0.5
  blur?: number;             // px 1..64, 8
  sharpen?: number;          // 0..2, 0.6
  color?: string;            // '#ffffff' (для fill)
}

export function buildSelection(img: PixelImage, opts?: SelectOptions): Mask;
export function magicWandMask(img: PixelImage, opts: WandOptions): Mask;
export function colorRangeMask(img: PixelImage, opts?: ColorRangeOptions): Mask;
export function polygonMask(width: number, height: number, points: Array<[number, number]>, opts?: { aa?: boolean }): Mask;
export function shapeSelectionMask(width: number, height: number, shape: 'rect' | 'ellipse' | 'point', rect: { x: number; y: number; w: number; h: number }, opts?: { feather?: number }): Mask;
export function combineMask(a: Mask, b: Mask, op: MaskCombine): Mask;
export function featherSelection(mask: Mask, width: number, height: number, radiusPx: number): Mask;
export function refineMask(img: PixelImage, mask: Mask, opts?: RefineOptions): Mask;
export function decontaminateImage(img: PixelImage, mask: Mask): PixelImage;
export function applySelectionEffect(img: PixelImage, mask: Mask, opts: ApplySelectionOptions): PixelImage;
export function parsePoints(raw: string | Array<[number, number] | { x: number; y: number }>): Array<[number, number]>;
```

Семантика `buildSelection`:
1. базовая маска по `mode` (point → wand, color → color range, rect/ellipse → `shapeSelectionMask`, polygon → `polygonMask`);
2. `invert` применяется один раз в конце;
3. `feather` → `featherSelection`;
4. `refine` → `refineMask` (radius = `2 + round(refine*6)`, eps = lerp(0.0004, 0.0036, refine), shift = 0);
5. `decontaminate` выполняется над картинкой в `photo.ts`/`photoTool` до эффекта;
6. `combine` с `baseMask`.

Инварианты:
- маска всегда длины `width*height` (0 для невалидных размеров), значения `[0,1]`;
- `mode='polygon'` с < 3 точками или `mode='rect'` с `w=0` → нулевая маска;
- `mode='point'` с не-конечными `x/y` → нулевая маска (skip в photoTool);
- `applySelectionEffect` не меняет альфу, кроме `cutout`/`delete`/`mask_layer`; `mask_layer` возвращает `width×height` белый слой;
- `decontaminateImage` при `mask=0` и `mask=1` — копия.

### 3.2 photoHeal.ts

```ts
import type { PixelImage } from './photo';
import type { Mask } from './photoSelect';

export type FillMethod = 'auto' | 'exemplar' | 'diffuse';

export interface ContentFillOptions {
  patch?: number;       // 5..15 нечётный, 9
  search?: number;      // 16..128 px, 48
  method?: FillMethod;  // 'auto'
  noise?: number;       // 0..1, 0 (только diffuse)
  maxArea?: number;     // 0..200000, 60000
  maxWork?: number;     // сравнений, 2.5e8
}

export interface FillResult {
  image: PixelImage;
  filled: number;
  method: 'exemplar' | 'diffuse' | 'none';
  skipped?: string;
}

export type AreaShape = 'rect' | 'ellipse' | 'polygon' | 'point' | 'color';

export interface AreaSpec {
  shape?: AreaShape;         // 'rect'
  coord?: 'px' | 'pct';      // 'px'
  x?: number; y?: number; w?: number; h?: number;
  points?: string | Array<[number, number] | { x: number; y: number }>;
  color?: string;
  tolerance?: number;        // 40
  margin?: number;           // px 0..64, 4
  feather?: number;          // px 0..16, 0
}

export interface ObjectRemoveOptions extends ContentFillOptions {
  areas?: AreaSpec[];        // до 16; иначе область из полей верхнего уровня
  shape?: AreaShape;
  coord?: 'px' | 'pct';
  x?: number; y?: number; w?: number; h?: number;
  points?: AreaSpec['points'];
  color?: string;
  tolerance?: number;
  margin?: number;
  feather?: number;
}

export function contentAwareFill(img: PixelImage, mask: Mask, opts?: ContentFillOptions): FillResult;
export function areaMask(img: PixelImage, spec: AreaSpec): Mask;
export function removeObjects(img: PixelImage, opts: ObjectRemoveOptions): FillResult;
export function healRegion(img: PixelImage, mask: Mask, opts?: { patch?: number; search?: number; noise?: number }): FillResult;
```

Инварианты: `contentAwareFill` с пустой маской → `{ image: copy, filled: 0, method: 'none' }`; при `skipped` — `image` = копия входа; `removeObjects` объединяет маски `add`, кап 16 областей.

### 3.3 photoPortrait.ts

```ts
import type { PixelImage } from './photo';
import type { Mask } from './photoSelect';

export interface PortraitOptions {
  smooth?: number;         // 0..1, 0.45
  texture?: number;        // 0..1, 0.6
  tone?: number;           // -1..1, 0.1
  detail?: number;         // 0..1, 0.3
  sharpen?: number;        // 0..1.5, 0.35
  skinOnly?: boolean;      // true
  redeye?: boolean;        // true
  redeyeSensitivity?: number; // 0..1, 0.5
  redeyeAmount?: number;   // 0..1, 1
}

export interface RedEyeOptions {
  x?: number; y?: number; radius?: number;   // если нет — авто по всему кадру
  sensitivity?: number;    // 0..1, 0.5
  amount?: number;         // 0..1, 1
}

export interface RedEyeResult { image: PixelImage; fixed: number }
export interface SmartSharpenOptions { amount?: number; radius?: number; threshold?: number }

export function portraitRetouch(img: PixelImage, opts?: PortraitOptions): PixelImage;
export function skinMask(img: PixelImage): Mask;
export function smoothSkin(img: PixelImage, opts: { smooth?: number; texture?: number; skinOnly?: boolean }): PixelImage;
export function redEyeRemove(img: PixelImage, opts?: RedEyeOptions): RedEyeResult;
export function smartSharpen(img: PixelImage, opts?: SmartSharpenOptions): PixelImage;
```

Инварианты: все нули и `redeye=false` → копия; ред-ай не трогает `alpha=0` и блики; размер изображения сохраняется.

### 3.4 photoFocus.ts

```ts
import type { PixelImage } from './photo';
import type { Mask } from './photoSelect';

export type FocusMode = 'portrait' | 'depth' | 'motion' | 'zoom';

export interface FocusOptions {
  mode?: FocusMode;            // 'portrait'
  blur?: number;               // px 0..64, 14
  bokeh?: number;              // 0..1, 0.5 (portrait/depth)
  bokehBright?: number;        // 0..1, 0.4
  subject?: 'auto' | 'ellipse';// 'auto'
  coord?: 'px' | 'pct';        // 'pct' в плагине
  x?: number; y?: number; w?: number; h?: number;
  edge?: number;               // 0..1, 0.5
  preserveSubject?: boolean;   // true
  angle?: number;              // градусы, 0
  from?: number; to?: number;  // 0..1
  length?: number;             // px 1..64, 24 (motion)
  strength?: number;           // 0..1, 0.5 (zoom)
  shape?: 'gradient' | 'ellipse'; // depth, 'gradient'
}

export interface FocusResult {
  image: PixelImage;
  subject: Mask | null;
  skipped?: string;
}

export function subjectMask(img: PixelImage, opts?: { subject?: 'auto' | 'ellipse'; x?: number; y?: number; w?: number; h?: number; coord?: 'px' | 'pct'; edge?: number }): Mask;
export function portraitBlur(img: PixelImage, opts?: FocusOptions): FocusResult;
export function focusEffect(img: PixelImage, opts?: FocusOptions): FocusResult;
```

Инварианты: `blur = 0` (portrait/depth) → копия, `skipped: 'blur=0'`; полностью прозрачная картинка → копия + skipped; `motion` `length=0` → копия; маска субъекта длины `W·H`.

### 3.5 photoSmart.ts — добавление экспорта

```ts
export function smartBackgroundMask(img: PixelImage, opts?: { tolerance?: number; feather?: number }): Float32Array;
```
Возвращает маску фона (1 — фон) длиной `W·H`; `smartRemoveBackground` переписывается на неё без изменения пиксельного результата (регресс `photoSmart.test.ts` обязан пройти без правок).

## 4. Действия для photoTool

Новые действия в `runPhotoAction` (`apps/web/src/lib/photoTool.ts`), `PhotoOp` (`apps/web/src/lib/photo.ts`), `known` в `tools.ts` и описание `photo`.

### 4.1 `select`

Аргументы: `mode` (point|rect|ellipse|polygon|color), `coord` (px|pct), `x, y, w, h`, `points` (JSON-строка или «x,y x,y»), `color`, `tolerance`, `contiguous`, `stepTolerance`, `invert`, `feather`, `refine`, `refineRadius`, `decontaminate`, `effect`, `strength`, `blur`, `sharpen`, `fill_color`. (`combine`/`baseMask` — только в API, между вызовами маска не переносится.)

Маппинг в `PhotoOp`: `{ kind:'select', opts: SelectOptions, effect: ApplySelectionOptions }`. Исполнение: `buildSelection` → `decontaminateImage` (если включено) → `applySelectionEffect`.

Skip-условия и тексты:
- неизвестный `effect` → `Неизвестное действие выделения «…». Доступны: darken, blur, desaturate, fill, sharpen, cutout, delete, mask_layer.`
- `W < 2 || H < 2` (кроме color range) → `Картинка слишком маленькая (W×H) — выделение пропущено.`
- не-конечные x/y/points, < 3 точек полигона, `w ≤ 0`/`h ≤ 0` у rect/ellipse → `Область выделения не задана или пуста — проверь x, y, w, h или points.`
- пустая маска (максимум < 0.02) → `Выделение пустое: в этой области нечего менять. Измени точку, допуск или форму.`
- `cutout`/`delete` и маска покрывает > 99.5% непрозрачных пикселей → `Выделение захватило почти весь кадр — операция удалила бы картинку целиком.`
- `mask_layer` с пустой маской → тот же skip «Выделение пустое».
- `strength = 0` для darken/desaturate/fill или `blur = 0`/`sharpen = 0` → `Сила эффекта 0 — картинка не изменилась.`

Summary: `Выделение: <режим>, пикселей N (X% кадра); <эффект>.` Например: `Выделение: точка (допуск 32), 18% кадра; затемнено на 35%.`

### 4.2 `content_fill`

Аргументы области: `shape` (rect|ellipse|polygon|point|color; дефолт rect), `coord`, `x, y, w, h`, `points`, `color`, `tolerance`, `margin`, `feather`; алгоритм: `patch`, `search`, `method`, `noise`, `max_area`.

Маппинг: `{ kind:'content_fill', opts: AreaSpec & ContentFillOptions }`. Исполнение: `areaMask` → `contentAwareFill`.

Skip:
- `W < 8 || H < 8` → `Картинка слишком маленькая — заполнение пропущено.`
- область невалидна / маска пуста → `Область заполнения пуста — задай x/y/w/h или points.`
- площадь > `maxArea` в режиме `exemplar` → `Область больше допустимой (N px при лимите M) — уменьши область или выбери режим «Диффузия».`
- прозрачных пикселей в области > 50% → `В области нет картинки для восстановления (прозрачность).`
- недостаточно образцов → `Слишком мало соседних пикселей для заполнения — увеличь область картинки или уменьши патч.`

Summary: `Заполнено по образцам: N px (патч 9, поиск 48).` / `Область слишком велика для образцов — заполнено диффузией: N px.` / `Заполнено диффузией: N px.`

### 4.3 `remove_object`

Аргументы: `areas` (JSON-строка массива объектов `{shape,x,y,w,h,points,color,tolerance,margin,coord}`, до 16) или одиночные поля области (`shape` дефолт `ellipse`, `margin` дефолт 6), плюс `patch, search, method, noise, feather`.

Маппинг: `{ kind:'remove_object', opts: ObjectRemoveOptions }` → `removeObjects`. Summary: `Удалено объектов: K, заполнено N px по образцам.`

Skip: те же, что у `content_fill`; дополнительно: `areas` не массив или пуст → `Не заданы области для удаления — укажи areas или x/y/w/h.`; маска покрывает > 60% непрозрачной площади → `Область удаления слишком большая (>60% кадра) — уменьши её.`

### 4.4 `portrait`

Аргументы: `smooth`, `texture`, `tone`, `detail`, `sharpen`, `skin_only`, `redeye`, `redeye_sensitivity`, `redeye_amount`.

Маппинг: `{ kind:'portrait', opts: PortraitOptions }`. Summary: `Портрет: кожа N%, детали X, резкость Y, убрано красных глаз: K.`

Skip:
- `W < 4 || H < 4` → `Картинка слишком маленькая — портретная ретушь пропущена.`
- все эффекты нулевые/выключены → `Нечего менять: сглаживание, тон, детали, резкость и удаление красных глаз выключены.`
- `redeye` включён, остальное 0, и `fixed = 0` → `Красных глаз не найдено. Проверь чувствительность или укажи область x, y, radius.`
- `smooth > 0`, `skinOnly=true`, маска кожи пуста → не skip: сглаживание не применяется, в summary `кожа не найдена — сглаживание пропущено`.

### 4.5 `focus`

Аргументы: `mode`, `blur`, `bokeh`, `bokeh_bright`, `subject`, `coord`, `x, y, w, h`, `edge`, `preserve_subject`, `angle`, `from`, `to`, `length`, `strength`.

Маппинг: `{ kind:'focus', opts: FocusOptions }`. Summary: `Фон размыт: радиус 14 px, боке 0.5, субъект найден (N%).` / `Глубина размыта по градиенту (радиус 12).` / `Смаз движения: 24 px, угол 0°.` / `Зум-размытие: сила 0.5.`

Skip:
- `W < 8 || H < 8` → `Картинка слишком маленькая — размытие пропущено.`
- portrait/depth и `blur ≤ 0` → `Радиус размытия 0 — картинка не изменилась.`
- portrait: маска субъекта пуста → `Не найден объект в фокусе: картинка прозрачна или сливается с фоном.`
- motion и `length ≤ 0`; zoom и `strength ≤ 0` → `Сила размытия 0 — картинка не изменилась.`
- результат совпадает с исходником → `Размытие не изменило картинку.`

### 4.6 `redeye`

Аргументы: `x, y, radius`, `sensitivity`, `amount`. Маппинг: `{ kind:'redeye', opts: RedEyeOptions }`. Summary: `Красные глаза: исправлено K px.` Skip: `Красных глаз не найдено — проверь чувствительность или область.`

### 4.7 `heal` — расширение

В `HealOptions` добавить `mode?: 'auto' | 'color' | 'content'`; в `photoTool` пробросить `mode`. При `radius ≤ 14` и `mode ≠ 'content'` — `healSpot`; иначе `healRegion` (круглая маска, мягкое смешивание по `softness`). Summary: `Пятно вылечено по образцам.` / `Пятно вылечено.` Skip для нового пути при пустой области: `Область лечения пуста.`

### 4.8 Строка для `tools.ts`

Заменить `description` инструмента `photo` (сейчас ~700 символов; новая версия ~1050 — в пределах лимита контракта 9600, проверить тест `packages/core/test/plugin-photo.test.ts:463`):

```text
'Работа с фото: remove_bg (mode, color, tolerance, feather), retouch (фон + тон: remove, bg_color, contrast, saturation, sharpen), heal (x, y, radius, mode), clone (sourceX/Y, destX/Y), adjust (exposure, contrast, saturation, temperature, sharpen, blur, vignette, grain), upscale (factor), analyze, style (editorial|noir|sepia|bleach|faded|warm|cold|cinematic|dreamy|retro), mask (mask: {kind, …}), filter (preset), hue (degrees), recolor (from, to), channels (r, g, b), smart_bg, auto_color, object_shadow (тень: dx, dy, blur, …Pct, opacity, color, cut), select (mode point|rect|ellipse|polygon|color; x, y, w, h или points; tolerance, contiguous, invert, feather, refine, decontaminate; effect darken|blur|desaturate|fill|sharpen|cutout|delete|mask_layer), portrait (smooth, texture, tone, detail, sharpen, redeye), focus (mode portrait|depth|motion|zoom; blur, bokeh, angle, length), content_fill (shape, x, y, w, h, points, patch, search, method), remove_object (areas или область), redeye (x, y, radius). coord=pct — координаты в процентах 0..100.'
```

В `args` добавить: `points` («Точки полигона: "x,y x,y" или JSON [[x,y],…]»), `effect` («select: darken | blur | desaturate | fill | sharpen | cutout | delete | mask_layer»), `areas` («remove_object: JSON-массив областей»), `coord` («px | pct»); в `mode` дополнить значения `point|rect|ellipse|polygon|color` для select и `portrait|depth|motion|zoom` для focus; в `action` дописать ` | select | portrait | focus | content_fill | remove_object | redeye`. В `known` (case 'photo') добавить шесть строк; обновить комментарий `photoAction` в `ToolArgs`.

## 5. Плагины

Общее: `target` — тот же `targetParam()`; пресеты не включают `target`; id параметров snake_case; все поля реально используются; координаты в плагинах — проценты (`coord: 'pct'`), поэтому пресеты работают на любом размере картинки.

### 5.1 `plug_photo_select` — «Умное выделение»

- id: `plug_photo_select`; name: `Умное выделение`; icon: `🎯`
- description: `Выделяет точку, прямоугольник, эллипс, полигон или цвет и одним шагом применяет к выделению: затемняет, размывает, обесцвечивает, заливает, усиливает резкость, вырезает фон или сохраняет маску слоем.`
- when: `выделить объект, magic wand, вырезать по контуру, затемнить область, размыть фон по маске, цветовой диапазон, полигональное лассо, маска`
- tags: `['фото', 'выделение', 'маска', 'вырезать', 'обработка']`
- sheetHint: `Координаты — в процентах от размера картинки. Полигон — точки вида 10,20 80,20 80,90 (или JSON).`
- ops:
```json
{ "op": "photo", "action": "select", "target": "{{target}}",
  "mode": "{{select}}", "coord": "pct",
  "x": "{{x}}", "y": "{{y}}", "w": "{{w}}", "h": "{{h}}",
  "points": "{{points}}", "color": "{{color}}", "tolerance": "{{tolerance}}",
  "contiguous": "{{contiguous}}", "invert": "{{invert}}", "feather": "{{feather}}",
  "refine": "{{refine}}", "decontaminate": "{{decontaminate}}",
  "effect": "{{effect}}", "strength": "{{strength}}", "blur": "{{blur}}",
  "sharpen": "{{sharpen}}", "fill_color": "{{fill_color}}" }
```

Параметры (19, порядок показа):

| id | label | type | default | диапазон/варианты | dependsOn | hint |
| --- | --- | --- | --- | --- | --- | --- |
| target | К каким картинкам | select | auto | auto/selected/last/first/all | — | общий |
| select | Что выделить | select | point | point — точка (волшебная палочка), rect — прямоугольник, ellipse — эллипс, polygon — полигон, color — цветовой диапазон | — | «Точка» заливает связанную область от x,y с допуском; «Цвет» — весь похожий цвет по кадру. |
| x | X (центр/левый угол) | range | 50 | 0..100, step 1, unit % | select in [point,rect,ellipse,color] | Для точки и цвета — откуда начинать; для прямоугольника/эллипса — левый верхний угол. |
| y | Y (центр/верхний угол) | range | 50 | 0..100, step 1, unit % | select in [point,rect,ellipse,color] | — |
| w | Ширина / диаметр | range | 40 | 1..100, unit % | select in [rect,ellipse] | Для точки диаметр не нужен. |
| h | Высота | range | 40 | 1..100, unit % | select in [rect,ellipse] | — |
| points | Точки полигона | text | '' | placeholder `10,20 80,20 80,90`, maxLength 2000 | select in [polygon] | Координаты в процентах: пары x,y через пробел или JSON [[10,20],…]. |
| color | Цвет диапазона | color | #ffffff | hex | select in [color] | Какие оттенки считать выделением. |
| tolerance | Допуск | range | 32 | 0..120, step 2 | select in [point,color] | 0 — точный цвет; 30–50 — обычный фон с шумом. |
| contiguous | Только связанная область | toggle | true | — | select in [point,color] | Выкл — выделить похожий цвет по всему кадру. |
| invert | Инвертировать | toggle | false | — | — | Выделить всё, кроме выбранного. |
| feather | Сглаживание края | range | 2 | 0..40, step 1, unit px | — | Мягкий переход маски, пиксели. |
| refine | Уточнить край | range | 0.4 | 0..1, step 0.05 | — | Подтягивает границу маски к реальному краю изображения. |
| decontaminate | Очистить цветную кайму | toggle | true | — | — | Убирает цвет фона с полупрозрачного края. |
| effect | Что сделать | select | darken | darken — затемнить, blur — размыть, desaturate — обесцветить, fill — залить цветом, sharpen — усилить резкость, cutout — оставить выделенное (фон прозрачный), delete — удалить выделенное, mask_layer — сохранить маску слоем | — | — |
| strength | Сила | range | 0.35 | 0..1, step 0.05 | effect in [darken,desaturate,fill] | 0 — не менять. |
| blur | Радиус размытия | range | 8 | 1..40, step 1, unit px | effect in [blur] | — |
| sharpen | Сила резкости | range | 0.6 | 0..1.5, step 0.05 | effect in [sharpen] | — |
| fill_color | Цвет заливки | color | #EDE82B | hex | effect in [fill] | — |

Пресеты (5):
1. `cutout_point` «Вырезать объект по точке» — select point, x 50, y 50, tolerance 40, contiguous true, invert false, feather 2, refine 0.6, decontaminate true, effect cutout, strength 0.5, blur 8, sharpen 0.6, fill_color #EDE82B.
2. `soft_darken` «Мягкое затемнение по эллипсу» — select ellipse, x 20, y 20, w 60, h 60, feather 24, refine 0.2, decontaminate false, effect darken, strength 0.35.
3. `color_bw` «Цветовой диапазон → ч/б» — select color, color #ffffff, tolerance 40, contiguous false, invert false, feather 1, refine 0, decontaminate false, effect desaturate, strength 1.
4. `polygon_fill` «Полигон → заливка» — select polygon, points `10,15 90,10 85,90 15,85`, feather 1, refine 0, decontaminate false, effect fill, fill_color #EDE82B, strength 0.7.
5. `keep_ellipse` «Оставить эллипс на прозрачном» — select ellipse, x 20, y 10, w 60, h 80, feather 3, refine 0.3, decontaminate true, effect cutout, invert false.

- finish: `Проверь результат через view_canvas. Если выделение захватило лишнее — уменьши tolerance или переключи contiguous; для объекта на пёстром фоне увеличь refine.`

### 5.2 `plug_photo_portrait` — «Портретная ретушь»

- description: `Сглаживает кожу с сохранением текстуры, подтягивает детали глаз и губ, выравнивает тон кожи, убирает красные глаза и делает аккуратную резкость.`
- when: `портрет, ретушь кожи, убрать красные глаза, улучшить лицо, сглаживание кожи, фото на документы`
- icon: `🧑`; tags: `['фото', 'портрет', 'ретушь', 'кожа', 'обработка']`
- sheetHint: `Сглаживание работает по коже; выключи «Только кожа», чтобы обработать весь кадр.`
- ops:
```json
{ "op": "photo", "action": "portrait", "target": "{{target}}",
  "smooth": "{{smooth}}", "texture": "{{texture}}", "tone": "{{tone}}",
  "detail": "{{detail}}", "sharpen": "{{sharpen}}", "skin_only": "{{skin_only}}",
  "redeye": "{{redeye}}", "redeye_sensitivity": "{{redeye_sensitivity}}",
  "redeye_amount": "{{redeye_amount}}" }
```

Параметры (10):

| id | label | type | default | диапазон | dependsOn | hint |
| --- | --- | --- | --- | --- | --- | --- |
| target | К каким картинкам | select | auto | — | — | — |
| smooth | Сглаживание кожи | range | 0.45 | 0..1 step 0.05 | — | 0 — кожа не тронута; 0.4–0.6 — естественная ретушь; 1 — сильное сглаживание. |
| texture | Сохранять текстуру | range | 0.6 | 0..1 step 0.05 | — | Возвращает поры и микроконтраст поверх сглаживания. |
| tone | Тон кожи | range | 0.1 | -1..1 step 0.05 | — | Положительное — теплее, отрицательное — холоднее; 0 — не менять. |
| detail | Детали глаз и губ | range | 0.3 | 0..1 step 0.05 | — | Локальный контраст на резких участках вне кожи. |
| sharpen | Умная резкость | range | 0.35 | 0..1.5 step 0.05 | — | По яркости, с порогом и без ореолов. |
| skin_only | Только кожа | toggle | true | — | — | Выключи для документов — сглаживание пойдёт по всему кадру с меньшим весом. |
| redeye | Убирать красные глаза | toggle | true | — | — | Авто-поиск зрачков. |
| redeye_sensitivity | Чувствительность к красным глазам | range | 0.5 | 0..1 step 0.05 | redeye in ["true"] | Выше — захватывает более тёмные/бордовые зрачки. |
| redeye_amount | Сила исправления | range | 1 | 0..1 step 0.05 | redeye in ["true"] | — |

Пресеты (5):
1. `portrait` «Портрет» — smooth 0.45, texture 0.6, tone 0.1, detail 0.3, sharpen 0.35, skin_only true, redeye true, redeye_sensitivity 0.5, redeye_amount 1.
2. `documents` «Документы» — smooth 0.05, texture 0.9, tone 0, detail 0.2, sharpen 0.6, skin_only false, redeye false, redeye_sensitivity 0.5, redeye_amount 1.
3. `snapshot` «Автостоп-кадр» — smooth 0.2, texture 0.75, tone 0.05, detail 0.25, sharpen 0.5, skin_only true, redeye true, redeye_sensitivity 0.55, redeye_amount 0.9.
4. `soft_light` «Мягкий свет» — smooth 0.35, texture 0.65, tone 0.3, detail 0.15, sharpen 0.2, skin_only true, redeye true, redeye_sensitivity 0.5, redeye_amount 0.9.
5. `dramatic` «Драматичный» — smooth 0.15, texture 0.85, tone -0.25, detail 0.65, sharpen 0.75, skin_only false, redeye true, redeye_sensitivity 0.6, redeye_amount 1.

- finish: `Проверь лицо через view_canvas: если кожа стала «пластиковой» — подними texture; если красные глаза не ушли — подними redeye_sensitivity.`

### 5.3 `plug_photo_focus` — «Фокус и фон»

- description: `Размывает фон за объектом с боке и защитой контура, делает размытие по глубине, смаз движения или зум-размытие — субъект остаётся резким.`
- when: `размыть фон, боке, портретное размытие, глубина резкости, смаз движения, зум-размытие, фокус`
- icon: `📷`; tags: `['фото', 'фон', 'боке', 'размытие', 'фокус']`
- sheetHint: `Если фон уже прозрачный, субъект берётся по прозрачности. «Эллипс» — свой объект в фокусе.`
- ops:
```json
{ "op": "photo", "action": "focus", "target": "{{target}}",
  "mode": "{{mode}}", "blur": "{{blur}}", "bokeh": "{{bokeh}}",
  "bokeh_bright": "{{bokeh_bright}}", "subject": "{{subject}}", "coord": "pct",
  "x": "{{x}}", "y": "{{y}}", "w": "{{w}}", "h": "{{h}}", "edge": "{{edge}}",
  "angle": "{{angle}}", "from": "{{from}}", "to": "{{to}}", "length": "{{length}}",
  "strength": "{{strength}}" }
```

Параметры (15):

| id | label | type | default | диапазон/варианты | dependsOn | hint |
| --- | --- | --- | --- | --- | --- | --- |
| target | К каким картинкам | select | auto | — | — | — |
| mode | Режим | select | portrait | portrait — портретное размытие фона, depth — размытие по глубине, motion — смаз движения, zoom — зум-размытие | — | — |
| blur | Радиус размытия | range | 14 | 0..64 step 1, px | mode in [portrait,depth] | 6–12 — лёгкое; 20–32 — сильное боке. |
| bokeh | Боке (диск) | range | 0.5 | 0..1 step 0.05 | mode in [portrait,depth] | 0 — гауссово размытие, 1 — дисковое с ровными кругами. |
| bokeh_bright | Усиливать блики | range | 0.4 | 0..1 step 0.05 | mode in [portrait,depth] | Яркие точки на фоне становятся крупнее и заметнее. |
| subject | Объект в фокусе | select | auto | auto — найти объект, ellipse — задать эллипсом | mode in [portrait] | «Авто» использует прозрачность или цвета периметра. |
| x | X (центр/левый угол, %) | range | 50 | 0..100 | mode in [portrait,zoom] | Для эллипса — левый угол; для зума — центр. |
| y | Y (центр/верхний угол, %) | range | 50 | 0..100 | mode in [portrait,zoom] | — |
| w | Ширина эллипса (%) | range | 50 | 1..100 | mode in [portrait] | Только при subject=ellipse. |
| h | Высота эллипса (%) | range | 70 | 1..100 | mode in [portrait] | — |
| edge | Мягкость края | range | 0.5 | 0..1 step 0.05 | mode in [portrait,depth] | 0 — жёсткий контур, 1 — плавный переход до 8 px. |
| angle | Угол | range | 0 | -180..180 step 1, ° | mode in [depth,motion] | Для глубины — направление градиента; для смаза — направление движения. |
| from | Начало градиента | range | 0.35 | 0..1 step 0.05 | mode in [depth] | Доля кадра вдоль направления, где начинается размытие. |
| to | Конец градиента | range | 0.85 | 0..1 step 0.05 | mode in [depth] | — |
| length | Длина смаза | range | 24 | 1..64 step 1, px | mode in [motion] | — |
| strength | Сила зума | range | 0.5 | 0..1 step 0.05 | mode in [zoom] | — |

Пресеты (5):
1. `portrait_bokeh` «Портрет: боке» — mode portrait, blur 16, bokeh 0.7, bokeh_bright 0.5, subject auto, x 50, y 50, w 50, h 70, edge 0.5, angle 0, from 0.35, to 0.85, length 24, strength 0.5.
2. `depth_front` «Глубина: дальний план» — mode depth, blur 12, bokeh 0.3, bokeh_bright 0.4, edge 0.4, angle 90, from 0.4, to 0.9.
3. `zoom` «Зум» — mode zoom, blur 10, x 50, y 50, strength 0.55.
4. `motion` «Смаз движения» — mode motion, blur 18, angle 0, length 32.
5. `strong_bokeh` «Сильное боке» — mode portrait, blur 32, bokeh 1, bokeh_bright 0.7, subject auto, edge 0.6.

- finish: `Проверь контур объекта через view_canvas: если фон протекает на край — уменьши edge и blur; если субъект размыт — выбери subject=ellipse и подстрой x/y/w/h.`

### 5.4 `plug_photo_repair` — «Удаление объектов и восстановление»

- description: `Удаляет объекты и пятна с фото, заполняя область текстурой окружения (content-aware): прямоугольником, эллипсом, кругом, полигоном или цветовым диапазоном.`
- when: `убрать объект, удалить человека с фото, убрать надпись, замазать пятно, content-aware, восстановить фон, ретушь`
- icon: `🧽`; tags: `['фото', 'удалить', 'объект', 'заполнить', 'ретушь']`
- sheetHint: `Большие области (больше ~60 000 px) автоматически заполняются диффузией, маленькие — текстурой по образцам из окружения.`
- ops:
```json
{ "op": "photo", "action": "remove_object", "target": "{{target}}",
  "shape": "{{shape}}", "coord": "pct", "x": "{{x}}", "y": "{{y}}",
  "w": "{{w}}", "h": "{{h}}", "points": "{{points}}", "color": "{{color}}",
  "tolerance": "{{tolerance}}", "margin": "{{margin}}", "feather": "{{feather}}",
  "patch": "{{patch}}", "search": "{{search}}", "method": "{{method}}", "noise": "{{noise}}" }
```

Параметры (16):

| id | label | type | default | диапазон/варианты | hint |
| --- | --- | --- | --- | --- | --- |
| target | К каким картинкам | select | auto | — | — |
| shape | Форма области | select | ellipse | rect, ellipse, point — круг по точке, polygon, color | «Точка» — круг диаметром w% от меньшей стороны. |
| x | X (%) | range | 50 | 0..100 | Для эллипса/прямоугольника — левый угол, для круга/цвета — центр. |
| y | Y (%) | range | 50 | 0..100 | — |
| w | Ширина / диаметр (%) | range | 30 | 1..100 | Для rect/ellipse — ширина, для point — диаметр. |
| h | Высота (%) | range | 30 | 1..100 | — |
| points | Точки полигона | text | '' | placeholder «10,10 90,10 90,40 10,40», maxLength 2000 | Строка «x,y x,y» или JSON. |
| color | Цвет (для color) | color | #ffffff | — | — |
| tolerance | Допуск цвета | range | 40 | 0..120 step 2 | — |
| margin | Запас вокруг области | range | 6 | 0..32 step 1, px | Расширяет область, чтобы захватить кайму объекта. |
| feather | Мягкость стыка | range | 2 | 0..16 step 1, px | Смешивает заполнение с исходником по краю. |
| patch | Размер патча | range | 9 | 5..15 step 2 | Нечётный; больше — грубее текстура, но быстрее. |
| search | Окно поиска образцов | range | 48 | 16..128 step 8, px | Где искать похожие куски вокруг области. |
| method | Метод | select | auto | auto — по размеру, exemplar — по образцам, diffuse — диффузия | «Диффузия» лучше для неба/стен, «образцы» — для текстуры. |
| noise | Зерно заполнения | range | 0 | 0..1 step 0.05 | Только для диффузии; детерминированное. |

Пресеты (4):
1. `object` «Убрать объект» — shape ellipse, x 25, y 30, w 50, h 40, margin 6, feather 2, patch 11, search 64, method auto, noise 0.
2. `spot` «Убрать пятно» — shape point, x 50, y 50, w 8, margin 4, feather 1, patch 9, search 32, method auto, noise 0.
3. `flat_fill` «Залить ровный фон» — shape rect, x 10, y 10, w 80, h 40, margin 2, feather 4, method diffuse, noise 0.15, patch 9, search 48.
4. `text_erase` «Стереть надпись» — shape rect, x 15, y 15, w 70, h 15, margin 4, feather 2, patch 9, search 64, method exemplar, noise 0.

- finish: `Проверь область через view_canvas: при повторе текстуры уменьши patch или смени method на diffuse; при захвате лишнего уменьши margin.`

## 6. UI/UX

### 6.1 Как выглядит в PluginSheet

- Открывается то же окно `ps-sheet`: иконка, название, описание, пресеты-чипы, строка «Что будет обработано», поля, кнопки «Сбросить / Отмена / Применить».
- Поля рендерятся существующими контролами: range — слайдер + число + единица (`%`, `px`, `°`), select — выпадающий список, toggle — переключатель, color — свотч + hex, text — строка/многострочное поле.
- Неактивные поля (`dependsOn`) приглушены: у «Выделения» одновременно видно 6–9 полей из 19, у «Фокуса» — 4–7 из 15, у «Восстановления» — 6–8 из 16.
- Порядок: сначала «Что выделить/режим», затем геометрия, затем качество края, затем «что сделать» и его параметры.
- Пресеты-first: пользователь чаще жмёт чип, правит 2–3 поля и применяет.
- Для точек полигона — текстовое поле с примером в placeholder; при `maxLength > 400` — многострочное.
- Большая картинка: существующее предупреждение `BIG_IMAGE_PX = 12_000_000` остаётся; для content-aware в подсказке указан лимит области.
- Ошибки skip показываются как `message` в окне, окно не закрывается, узел не меняется.

### 6.2 Минимальные доработки PluginSheet и plugins.ts

1. **Лимит длины text-поля (обязательно).** Сейчас: `PluginSheet.tsx` — `maxLength={400}`; `plugins.ts` — `pluginValues` режет значение до 400, `sanitizeParams` режет дефолт до 400, `shortVal` — до 400. Полигон из 30–50 точек в JSON не влезет.
   - В `PluginParam` добавить `maxLength?: number` (200..4000).
   - `sanitizeParams`: сохранять `maxLength` (clamp 200..4000), дефолт text резать по `maxLength` (по умолчанию 400).
   - `pluginValues`: для text/color резать по `param.maxLength ?? 400`.
   - `PluginSheet`: `maxLength={param.maxLength ?? 400}`; если `(param.maxLength ?? 0) > 400` — рендерить `<textarea rows={3}>` вместо `<input>`. Класс `ps-input` не меняется.
2. **Зависимости**: `dependsOn` поддерживает один `id` и `in` — достаточно (все зависимости в плагинах по одному полю). Менять не нужно.
3. **Активный пресет**: `activePresetOf` сравнивает ключи пресета; пресеты задают все поля, кроме `target`, — работает как есть.
4. **Лимит параметров**: `sanitizeParams` режет до 24, все плагины ≤ 19.

### 6.3 PhotoTools.tsx (инспектор)

Обязательных изменений нет: плагины идут через PluginSheet → `applyPlugin` → `runPhotoSteps` → `runPhotoAction`, агент — через инструмент `photo`. Опционально (не в этой задаче): секция «Выделение/Портрет/Фокус» с пресетами и вызовом `applyPhotoOp(src, { kind:'select', … })`; типы `PhotoOp` уже расширены.

## 7. Тесты

Юнит-тесты: Vitest в `packages/core/test/`, по образцу `photoMask.test.ts`/`photoSmart.test.ts`; хелперы: градиент, шахматка, кожа (`rgb(224,172,138)`), красный зрачок, прозрачная картинка, хэш буфера.

### 7.1 photoSelect.test.ts
- wand: 5×5, центр 2×2 белый на чёрном, tolerance 20 → маска ровно 4 px (вес 1); tolerance 0 на точном цвете; `contiguous=false` на картинке с двумя разнесёнными одинаковыми областями → обе; 4-связность: диагональные пиксели не соединяются; `stepTolerance` останавливает заливку на градиенте; сид на прозрачном → пустая маска; `invert` — дополнение (сумма весов ~N); вход не изменён (хэш).
- polygon: треугольник `[[0,0],[8,0],[0,8]]` на 10×10 → площадь 32±2 px, центр (1.5,1.5) выбран, точка (8.5,8.5) нет; самопересекающаяся «бабочка» → even-odd (дырка в центре); <3 точек → нули; точки вне кадра обрезаются; `coord:'pct'` эквивалентен пересчёту.
- rect/ellipse: совпадение с `buildMask` (`kind:'shape'`) до 1e-6 при одинаковых rect/feather.
- color range: глобальный (без сида) находит оба пятна целевого цвета; tolerance 0 — точное совпадение; прозрачные игнорируются.
- combineMask: add/subtract/intersect на 0.5-масках → 0.75/0.25/0.25; длины разные — хвост из a.
- featherSelection: radius 0 → identity; импульс 1 в центре 9×9, radius 4 → сумма ±2% от 1, центр < 1 и > соседей, профиль симметричен; NaN radius → 0.
- refineMask: вертикальная граница белое/чёрное, маска сдвинута на 1 px → после refine граница совпадает с цветовой (±1 колонка); постоянное изображение → маска не меняется; `shift=+1` расширяет, `shift=-1` сжимает; `refine=0` → копия.
- decontaminateImage: пиксель (255,0,0) с α=0.5 на белом фоне → G/B снижены, α=0.5 сохранена; α=1 и α=0 не изменены.
- applySelectionEffect: darken(1.0) пиксель 200 → 50 внутри и 200 снаружи; blur не меняет пиксель вне маски; desaturate → R=G=B внутри; fill точный цвет внутри, микс 50% при strength 0.5; sharpen: контраст на границе растёт, вне маски нет; cutout: alpha=0 вне маски; delete: alpha=0 внутри; mask_layer: RGB=255, alpha=mask; альфа при darken/fill/blur не меняется.
- NaN/±Infinity: `{x:NaN,y:NaN,tolerance:Infinity,feather:-5,refine:Infinity}` → без исключений, маска в [0,1]; картинка 0×0 → пустая маска; 1×1 → корректно.
- перфоманс 1000×1000: wand (шум) ≤ 600 мс; rect+feather 20 ≤ 800 мс; polygon 20 вершин ≤ 200 мс; refine ≤ 2000 мс (в CI порог ×3).

### 7.2 photoHeal.test.ts
- contentAwareFill: 20×20 горизонтальный градиент, дыра 4×4 по центру → заполненные пиксели монотонны и близки к продолжению градиента (ошибка ≤ 12/255); `filled = 16`; метод exemplar; вход не изменён.
- шахматка 16×16 (клетка 2), дыра 4×4 → шаг значений совпадает с периодом (exemplar переносит текстуру, отличие от diffuse).
- пустая маска → `filled 0, method 'none'`, image = копия; маска > 90% → skip/diffuse по правилам; прозрачная дыра → skip; картинка 4×4 с патчем 9 → skip.
- детерминизм: два запуска — побайтно равны; `noise=0.5` диффузии — два запуска равны.
- бюджет: дыра 400×400 в 800×800 с `method:'auto'` → `method='diffuse'` и время ≤ 3 с; `method:'exemplar'` → skip с сообщением; exemplar на 200×200 → либо exemplar, либо diffuse с честным полем, время в лимите.
- areaMask: rect с margin расширяет; ellipse вписан; point круг диаметра w; polygon; цветовой диапазон; `coord:'pct'`; `areas` из 2 областей → union (add), `removeObjects` заполняет обе.
- healRegion: круг radius 10 на текстуре → центр заменён, за пределами радиуса пиксели не изменены; старый `healSpot` не изменился (регресс).
- перфоманс 1000×1000: дыра 80×80, patch 9, search 48 ≤ 3000 мс; diffuse 200×200 ≤ 1500 мс.

### 7.3 photoPortrait.test.ts
- skinMask: «кожа/синий фон/белый» → кожа 1, фон 0; тёмная кожа (120,80,60) и светлая (240,200,175) обе распознаны; зелёный/синий не попадают.
- smoothSkin: кожа + шум σ=20 → дисперсия внутри кожи падает при smooth 1, texture 0; при texture 1 дисперсия сохраняется ≥ 80%; контраст через границу кожа/фон при smooth 1 снижается не более чем на 15%; `smooth=0` → копия.
- tone: положительный tone повышает R и снижает B на коже, на фоне не меняет (skinOnly); отрицательный — наоборот.
- detail: резкий квадрат на коже → градиент на краю растёт, плоские участки кожи не меняются.
- smartSharpen: шум ±3 при threshold 0.03 не усиливается; контрастный край усиливается; overshoot ≤ 0.12·255.
- redEyeRemove: синтетический глаз (зрачок (220,30,30), радужка (40,80,140), белок (240,240,240), блик (255,255,255) 1 px) → R зрачка падает до ~(0.55G+0.45B) ± 5, G/B не растут, белок и блик не изменены; губы (200,60,60) не тронуты; авто-детекция на двух глазах → `fixed > 0`, затронуты две компактные области; sensitivity 1 захватывает (180,40,40), sensitivity 0 — нет; прозрачные не тронуты.
- portraitRetouch: все нули и redeye=false → копия; пресет «Документы» не сглаживает фон; размер сохраняется; детерминизм.
- NaN/Infinity всех опций; 1×1; полностью прозрачная.
- перфоманс 1000×1000: полный `portraitRetouch` ≤ 3000 мс; `redEyeRemove` auto ≤ 600 мс.

### 7.4 photoFocus.test.ts
- subjectMask: «синий фон + красный квадрат в центре» → у квадрата 1, у фона 0; прозрачная картинка с квадратом → субъект = alpha; эллипс-субъект с feather; постоянная картинка → маска пуста/равномерна (skip).
- portraitBlur: blur 20 → фон изменён (дисперсия падает), центр субъекта побайтно равен исходнику; рядом с белым субъектом яркость фона не ниже средней яркости фона (нет тёмного ореола); `blur=0` → копия + skipped; прозрачная → skipped.
- bokeh: фон с двумя яркими точками (255,255,255) и серым полем, blur 16, bokeh 1 → пиксель на расстоянии 3 px от центра точки ярче, чем при bokeh 0; bokehBright 1 > 0; детерминизм; переход от bokeh 0 к 1 монотонен.
- depth: angle 90, from 0.4, to 0.9 → верх (фокус) не изменён, низ размыт; `from=to` → без деления на ноль.
- motion: горизонтальная полосатая текстура, angle 0, length 20 → контраст по горизонтали падает, по вертикали нет; length 0 → копия; угол 90 — наоборот.
- zoom: радиальная структура, strength 0.5 → центр близок к исходному, периферия размыта; strength 0 → копия.
- маска/альфа/NaN/Infinity; 4×4 → skip.
- перфоманс 1000×1000: portrait blur 20 bokeh 0.7 ≤ 4000 мс; depth ≤ 2000 мс; motion ≤ 2000 мс; zoom ≤ 2500 мс.

### 7.5 photo-tool.test.ts и plugin-photo.test.ts (расширение)
- `runTool` принимает `select, portrait, focus, content_fill, remove_object, redeye` и возвращает `photoAction`; неизвестное действие отклоняется со списком, где есть новые.
- контракт инструментов `length < 9600` (существующий тест `plugin-photo.test.ts:463`) проходит после правки описания.
- контракт плагинов: у каждого нового плагина есть `target`, пресеты не содержат `target`, id параметров snake_case, все плейсхолдеры `{{…}}` в ops существуют среди params (как в `plugin-photo-extra.test.ts`).
- `resolvePluginOps` сохраняет типы (range → number, toggle → boolean, text → string).
- `pluginValues` не обрезает polygon-text длиннее 400 при `maxLength: 2000`.
- skip-тексты photoTool: пустая маска, `strength=0`, нет субъекта, `blur=0`, нет красных глаз → `skipped: true` и исходный `src`.
- маппинг `heal mode`: `auto` radius 30 → exemplar-путь, radius 8 → `healSpot` (сравнение с прямым вызовом).

### 7.6 Браузерные проверки (ручные/Playwright)
- «Умное выделение»: портрет на однотонном фоне, пресет «Вырезать объект по точке» → фон прозрачный, картинка на доске, Ctrl+Z отменяет, размеры узла не изменились.
- Полигон: строка из 12 точек (400+ символов) не обрезается в поле → заливка области видна.
- «Портретная ретушь»: пресет «Документы» — нет «пластика», красные глаза устранены; повторное применение не разрушает лицо.
- «Фокус и фон»: портрет на однотонном фоне → фон размыт, контур чистый; прозрачная картинка не сегментируется повторно.
- «Восстановление»: убрать надпись на текстуре → заполнение без швов; большое выделение → сообщение о диффузии, приложение не зависает; > 12 Мп → предупреждение, обработка < 5 с.
- Агент: `photo action=select` с `coord:'pct'`, `points` строкой; `photo action=remove_object` с `areas`; `plugin use id=plug_photo_select preset=cutout_point` — те же результаты, что из окна.

## 8. Риски и что осознанно не делаем

Риски:
1. **Сегментация без ML.** Маска кожи и субъект «по цветам периметра» ошибаются на сложном фоне, волосах и меху. Митигация: refine/guided filter, ручной subject=ellipse, пресеты, честные skip-сообщения.
2. **Content-aware повторяет текстуру** на больших однородных дырах и не восстанавливает семантику. Митигация: exemplar для малых областей, diffuse для больших, patch/search под контролем; метод указан в сообщении. Не обещаем «Photoshop Content-Aware» — классический exemplar inpainting с капом.
3. **Производительность на 12 Мп.** Guided filter и боке — 1.5–4 с; на слабом устройстве 6–8 с. Митигация: капы, даунсэмпл для боке/motion/zoom, бюджет exemplar, предупреждение для больших картинок, отсутствие бесконечных циклов. Без воркеров UI блокируется на время расчёта — как и остальные photo-действия сейчас.
4. **Расширение text-поля — обязательная часть.** Без правки `plugins.ts` (срез 400) полигоны обрежутся молча; без неё плагин «Умное выделение» с polygon работать не будет.
5. **Лимит контракта 9600.** Описание `photo` удлиняется на ~350 символов; прогнать `plugin-photo.test.ts:463`. Если не влезает — сокращать старые пункты описания, а не убирать новые действия.
6. **Координаты pct vs px.** В API дефолт `px` (совместимость с `heal`/`clone`), в плагинах явно `coord:'pct'`; тесты на оба режима.
7. **Старые контракты.** `healSpot`, `smartRemoveBackground`, `buildMask`, `applyMasked` не меняют поведение; рефакторинг `smartBackgroundMask` обязан пройти `photoSmart.test.ts`/`photoMask.test.ts`. Новые действия не бросают исключения на невалидных данных.

Что осознанно не делаем:
- ML-сегментация (U2-Net, MediaPipe, ONNX) и «умное» выделение волос/неба по смыслу — только детерминированные пиксельные эвристики;
- интерактивная кисть-маска, лассо мышью, кисть истории (кисть задаётся параметрами точки/круга);
- настоящий депт-фри, полное частотное разложение, ликвидация фона нейросетью;
- физически корректное переменное боке (карта глубины и переменный диск) — только смешение резкого/размытого по маске/градиенту;
- PatchMatch с произвольным поворотом/масштабом патчей — классический exemplar с фиксированной ориентацией и жёстким бюджетом;
- Web Workers, WASM, SIMD, GPU/WebGL — не вводим ради детерминизма и простоты тестирования; при необходимости — отдельная задача с отложенным расчётом;
- Lab/OpenColorIO, HDR/16-бит, CMYK — работаем в 8-битном sRGB RGBA;
- анимация/GIF и многокадровые форматы.
