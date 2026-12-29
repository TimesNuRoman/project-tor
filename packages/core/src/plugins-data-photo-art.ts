import type { Plugin } from './plugins';
import { targetParam } from './plugins-data-photo-common';

const T = 1700000000000;
const T3 = 1798000000000;

/** Геометрия и художественные эффекты: plug_photo_geometry, plug_photo_art. */
export const PHOTO_ART_PLUGINS: Plugin[] = [
  {
    id: 'plug_photo_geometry',
    name: 'Геометрия и перспектива',
    description:
      'Поворачивает и выравнивает кадр, отражает, обрезает под формат, исправляет перспективу и дисторсию объектива, делает ликвацию — скрутку, раздутие или сжатие круглой области.',
    when: 'повернуть фото, выровнять горизонт, завален горизонт, исправить перспективу, keystone, обрезать фото, кроп под формат, панорама, дисторсия объектива, бочка, широкий угол, ликвация, закрутить фото',
    icon: { kind: 'emoji', value: '📐' },
    ops: [
      {
        op: 'photo',
        action: '{{operation}}',
        target: '{{target}}',
        angle: '{{angle}}',
        fit: '{{fit}}',
        dir: '{{flip_dir}}',
        aspect: '{{crop_aspect}}',
        scale: '{{crop_scale}}',
        keystone_v: '{{keystone_v}}',
        keystone_h: '{{keystone_h}}',
        auto_crop: '{{auto_crop}}',
        k1: '{{k1}}',
        k2: '{{k2}}',
        liquify_mode: '{{liquify_mode}}',
        liquify_amount: '{{liquify_amount}}',
        liquify_radius: '{{liquify_radius}}',
        liquify_x: '{{liquify_x}}',
        liquify_y: '{{liquify_y}}'
      }
    ],
    params: [
      targetParam(),
      {
        id: 'operation',
        label: 'Операция',
        type: 'select',
        default: 'straighten',
        options: [
          { value: 'straighten', label: 'Выровнять горизонт' },
          { value: 'rotate', label: 'Повернуть на угол' },
          { value: 'flip', label: 'Отразить' },
          { value: 'crop', label: 'Обрезать по формату' },
          { value: 'perspective', label: 'Исправить перспективу' },
          { value: 'lens_correct', label: 'Объектив: дисторсия' },
          { value: 'liquify', label: 'Ликвация: скрутить/раздуть' }
        ],
        hint: 'Что делаем с кадром. Остальные поля активны только для своей операции.'
      },
      {
        id: 'angle',
        label: 'Угол поворота',
        type: 'range',
        default: 0,
        min: -180,
        max: 180,
        step: 0.5,
        unit: '°',
        dependsOn: { id: 'operation', in: ['rotate', 'straighten'] },
        hint: 'Поворот по часовой. Для «Выровнять горизонт» 0 — авто по линиям кадра (±15°); иначе — угол наклона, который надо убрать.'
      },
      {
        id: 'fit',
        label: 'Как заполнить холст',
        type: 'select',
        default: 'trim',
        options: [
          { value: 'trim', label: 'Авто-обрезка (без пустых углов)' },
          { value: 'expand', label: 'Расширить холст (прозрачные углы)' }
        ],
        dependsOn: { id: 'operation', in: ['rotate', 'straighten'] },
        hint: 'Обрезка уменьшает картинку без прозрачных углов; расширение растит холст и оставляет углы прозрачными.'
      },
      {
        id: 'flip_dir',
        label: 'Направление отражения',
        type: 'select',
        default: 'h',
        options: [
          { value: 'h', label: 'Горизонтально (зеркало)' },
          { value: 'v', label: 'Вертикально' },
          { value: 'both', label: 'В обе стороны' }
        ],
        dependsOn: { id: 'operation', in: ['flip'] },
        hint: 'Горизонтально — левое и правое меняются местами; вертикально — верх и низ.'
      },
      {
        id: 'crop_aspect',
        label: 'Формат кадра',
        type: 'select',
        default: 'keep',
        options: [
          { value: 'keep', label: 'Как есть' },
          { value: '1:1', label: 'Квадрат 1:1' },
          { value: '4:5', label: 'Портрет 4:5' },
          { value: '3:2', label: 'Фото 3:2' },
          { value: '16:9', label: 'Широкий 16:9' },
          { value: '2:1', label: 'Панорама 2:1' }
        ],
        dependsOn: { id: 'operation', in: ['crop'] },
        hint: 'Формат итогового кадра: вписывается по центру выбранной области. «Как есть» — только масштаб.'
      },
      {
        id: 'crop_scale',
        label: 'Доля кадра',
        type: 'range',
        default: 0.85,
        min: 0.3,
        max: 1,
        step: 0.01,
        dependsOn: { id: 'operation', in: ['crop'] },
        hint: 'Сколько кадра остаётся: 0.85 — обрезать 15% с краёв, 0.5 — половина по центру, 1 — не уменьшать.'
      },
      {
        id: 'keystone_v',
        label: 'Перспектива по вертикали',
        type: 'range',
        default: 0,
        min: -1,
        max: 1,
        step: 0.02,
        dependsOn: { id: 'operation', in: ['perspective'] },
        hint: 'Положительное — расширяет верх (съёмка снизу), отрицательное — низ. Начни с ±0.2, смотри по вертикальным линиям.'
      },
      {
        id: 'keystone_h',
        label: 'Перспектива по горизонтали',
        type: 'range',
        default: 0,
        min: -1,
        max: 1,
        step: 0.02,
        dependsOn: { id: 'operation', in: ['perspective'] },
        hint: 'Положительное — расширяет левую часть кадра, отрицательное — правую. Для съёмки под углом к стене.'
      },
      {
        id: 'auto_crop',
        label: 'Обрезать пустые края',
        type: 'toggle',
        default: true,
        dependsOn: { id: 'operation', in: ['perspective'] },
        hint: 'После исправления перспективы обрезает прозрачные треугольники у краёв — кадр остаётся без пустых углов.'
      },
      {
        id: 'k1',
        label: 'Дисторсия k1',
        type: 'range',
        default: 0,
        min: -0.5,
        max: 0.5,
        step: 0.01,
        dependsOn: { id: 'operation', in: ['lens_correct'] },
        hint: 'Основной коэффициент. Отрицательный исправляет «бочку» широкоугольного объектива, положительный — «подушку».'
      },
      {
        id: 'k2',
        label: 'Дисторсия k2 (углы)',
        type: 'range',
        default: 0,
        min: -0.2,
        max: 0.2,
        step: 0.01,
        dependsOn: { id: 'operation', in: ['lens_correct'] },
        hint: 'Добавка на самых краях кадра (r⁴): ±0.02–0.06, если после k1 прямые у углов ещё гнутся.'
      },
      {
        id: 'liquify_mode',
        label: 'Тип ликвации',
        type: 'select',
        default: 'twirl',
        options: [
          { value: 'twirl', label: 'Скрутка (twirl)' },
          { value: 'bulge', label: 'Раздуть (bulge)' },
          { value: 'pucker', label: 'Сжать (pucker)' }
        ],
        dependsOn: { id: 'operation', in: ['liquify'] },
        hint: 'Скрутка — вихрь вокруг центра; раздутие — увеличивает центр круга; сжатие — уменьшает.'
      },
      {
        id: 'liquify_amount',
        label: 'Сила ликвации',
        type: 'range',
        default: 0.5,
        min: 0,
        max: 1,
        step: 0.01,
        dependsOn: { id: 'operation', in: ['liquify'] },
        hint: '0.5 — заметно, 1 — максимум: 180° скрутки или 0.8 раздутия/сжатия. 0 — ничего не менять.'
      },
      {
        id: 'liquify_radius',
        label: 'Радиус круга',
        type: 'range',
        default: 0.35,
        min: 0.05,
        max: 1,
        step: 0.01,
        unit: '×min',
        dependsOn: { id: 'operation', in: ['liquify'] },
        hint: 'Радиус в долях меньшей стороны кадра: 0.35 — треть кадра, 1 — вся меньшая сторона.'
      },
      {
        id: 'liquify_x',
        label: 'Центр по горизонтали',
        type: 'range',
        default: 0.5,
        min: 0,
        max: 1,
        step: 0.01,
        dependsOn: { id: 'operation', in: ['liquify'] },
        hint: '0 — левый край, 0.5 — центр, 1 — правый край.'
      },
      {
        id: 'liquify_y',
        label: 'Центр по вертикали',
        type: 'range',
        default: 0.5,
        min: 0,
        max: 1,
        step: 0.01,
        dependsOn: { id: 'operation', in: ['liquify'] },
        hint: '0 — верх, 0.5 — центр, 1 — низ.'
      }
    ],
    presets: [
      {
        id: 'architecture',
        label: 'Прямые / Архитектура',
        hint: 'Авто-выравнивание горизонта по линиям кадра и обрезка пустых углов.',
        values: {
          operation: 'straighten',
          angle: 0,
          fit: 'trim',
          flip_dir: 'h',
          crop_aspect: 'keep',
          crop_scale: 0.85,
          keystone_v: 0,
          keystone_h: 0,
          auto_crop: true,
          k1: 0,
          k2: 0,
          liquify_mode: 'twirl',
          liquify_amount: 0.5,
          liquify_radius: 0.35,
          liquify_x: 0.5,
          liquify_y: 0.5
        }
      },
      {
        id: 'wide',
        label: 'Широкий угол',
        hint: 'Убирает «бочку» широкоугольного объектива; кадр остаётся заполненным.',
        values: { operation: 'lens_correct', k1: -0.2, k2: -0.04 }
      },
      {
        id: 'portrait',
        label: 'Портрет-теле',
        hint: 'Кадрирует в 4:5 ближе к центру — плотнее портрет без широкоуглых искажений.',
        values: { operation: 'crop', crop_aspect: '4:5', crop_scale: 0.8 }
      },
      {
        id: 'creative',
        label: 'Творческая ликвация',
        hint: 'Скрутка центра кадра: заметный вихрь.',
        values: {
          operation: 'liquify',
          liquify_mode: 'twirl',
          liquify_amount: 0.45,
          liquify_radius: 0.35,
          liquify_x: 0.5,
          liquify_y: 0.5
        }
      },
      {
        id: 'panorama',
        label: 'Панорама',
        hint: 'Обрезка в широкую панораму 2:1 по центру.',
        values: { operation: 'crop', crop_aspect: '2:1', crop_scale: 1 }
      }
    ],
    finish: 'Проверь результат через view_canvas: пустые углы лечатся fit=trim или auto_crop, перекошенный кадр — подбором keystone_v/keystone_h.',
    tags: ['фото', 'геометрия', 'перспектива', 'кроп', 'поворот', 'обработка'],
    author: 'builtin',
    version: 1,
    changelog: ['создан — инструмент уровня Lightroom/Photoshop'],
    sheetHint:
      'Поворот с обрезкой уменьшает картинку — узел на доске подстроится сам. Для перспективы и ликвации выбери операцию; поля других операций неактивны.',
    createdAt: T,
    updatedAt: T3
  },
  {
    id: 'plug_photo_art',
    name: 'Художественные эффекты',
    description:
      'Превращает фото в живопись, рисунок или графику: масляная живопись, карандаш, комикс, полутон, пикселизация, постеризация, порог, соляризация, тиснение, контур, глитч, размытие движения и зума, tilt-shift, виньетка и зерно.',
    when: 'художественный эффект, масляная живопись, картина по фото, карандаш, скетч, рисунок, комикс, мультяшный, полутон, halftone, пикселизация, мозаика, постеризация, соляризация, тиснение, контур, глитч, размытие движения, motion blur, зум-блюр, tilt-shift, миниатюра, виньетка, зерно',
    icon: { kind: 'emoji', value: '🎨' },
    ops: [
      {
        op: 'photo',
        action: 'stylize',
        target: '{{target}}',
        effect: '{{effect}}',
        strength: '{{strength}}',
        detail: '{{detail}}',
        colors: '{{colors}}',
        cell: '{{cell}}',
        angle: '{{angle}}',
        level: '{{level}}',
        shape: '{{shape}}',
        shift: '{{shift}}',
        rows: '{{rows}}',
        length: '{{length}}',
        focus: '{{focus}}',
        softness: '{{softness}}',
        grain_size: '{{grain_size}}',
        grain_color: '{{grain_color}}'
      }
    ],
    params: [
      targetParam(),
      {
        id: 'effect',
        label: 'Эффект',
        type: 'select',
        default: 'oil',
        options: [
          { value: 'oil', label: 'Масляная живопись' },
          { value: 'sketch', label: 'Карандаш / скетч' },
          { value: 'comic', label: 'Комикс' },
          { value: 'halftone', label: 'Полутон' },
          { value: 'pixelate', label: 'Пикселизация' },
          { value: 'posterize', label: 'Постеризация' },
          { value: 'threshold', label: 'Порог (ч/б)' },
          { value: 'solarize', label: 'Соляризация' },
          { value: 'emboss', label: 'Тиснение' },
          { value: 'edge', label: 'Контур (края)' },
          { value: 'glitch', label: 'Глитч' },
          { value: 'motion_blur', label: 'Размытие движения' },
          { value: 'zoom_blur', label: 'Радиальное размытие' },
          { value: 'tilt_shift', label: 'Миниатюра (tilt-shift)' },
          { value: 'vignette', label: 'Виньетка' },
          { value: 'grain', label: 'Зерно' }
        ],
        hint: 'Что делаем с фото: живопись, рисунок, графику, размытие или плёночные детали.'
      },
      {
        id: 'strength',
        label: 'Сила',
        type: 'range',
        default: 0.9,
        min: 0,
        max: 1,
        step: 0.05,
        hint: 'Доля эффекта в смеси с оригиналом: 0 — без изменений, 1 — полностью. Для виньетки и зерна — их плотность.'
      },
      {
        id: 'detail',
        label: 'Детализация',
        type: 'range',
        default: 3,
        min: 1,
        max: 8,
        step: 1,
        dependsOn: { id: 'effect', in: ['oil', 'sketch'] },
        hint: 'Для масла и карандаша — радиус кисти: 1–2 мелко, 4–6 крупные мазки/толстые линии.'
      },
      {
        id: 'colors',
        label: 'Цветов',
        type: 'range',
        default: 5,
        min: 2,
        max: 8,
        step: 1,
        dependsOn: { id: 'effect', in: ['comic', 'posterize'] },
        hint: 'Число уровней на канал: 2–3 — плакатно, 5–6 — мягкий комикс.'
      },
      {
        id: 'cell',
        label: 'Ячейка',
        type: 'range',
        default: 8,
        min: 2,
        max: 32,
        step: 1,
        unit: 'px',
        dependsOn: { id: 'effect', in: ['halftone', 'pixelate'] },
        hint: 'Для полутона — размер точки-ячейки, для пикселизации — сторона квадрата мозаики.'
      },
      {
        id: 'angle',
        label: 'Угол',
        type: 'range',
        default: 45,
        min: 0,
        max: 180,
        step: 1,
        unit: '°',
        dependsOn: { id: 'effect', in: ['halftone', 'motion_blur', 'emboss'] },
        hint: 'Угол сетки полутона (период 90°), направление размытия движения или свет для тиснения.'
      },
      {
        id: 'level',
        label: 'Порог / уровень',
        type: 'range',
        default: 0.5,
        min: 0,
        max: 1,
        step: 0.01,
        dependsOn: { id: 'effect', in: ['threshold', 'solarize', 'comic', 'edge'] },
        hint: 'Порог яркости: больше — ярче/меньше контуров. Для порога 0.5 — середина, для соляризации 0.3–0.6.'
      },
      {
        id: 'shape',
        label: 'Форма',
        type: 'select',
        default: 'circle',
        options: [
          { value: 'circle', label: 'Круг' },
          { value: 'square', label: 'Квадрат' },
          { value: 'roundrect', label: 'Скруглённый прямоугольник' },
          { value: 'line', label: 'Линии' },
          { value: 'diamond', label: 'Ромб' }
        ],
        dependsOn: { id: 'effect', in: ['halftone', 'vignette'] },
        hint: 'Полутон: круг, квадрат, линии, ромб. Виньетка: круг (эллипс), квадрат, скруглённый прямоугольник.'
      },
      {
        id: 'shift',
        label: 'Сдвиг глитча',
        type: 'range',
        default: 6,
        min: 0,
        max: 32,
        step: 1,
        unit: 'px',
        dependsOn: { id: 'effect', in: ['glitch'] },
        hint: 'Раскол красного и синего каналов, а также размах сдвига полос (минимум 2 px).'
      },
      {
        id: 'rows',
        label: 'Полос',
        type: 'range',
        default: 6,
        min: 0,
        max: 40,
        step: 1,
        dependsOn: { id: 'effect', in: ['glitch'] },
        hint: 'Число горизонтальных полос со случайным сдвигом; 0 — только раскол каналов.'
      },
      {
        id: 'length',
        label: 'Длина / радиус',
        type: 'range',
        default: 12,
        min: 1,
        max: 32,
        step: 1,
        unit: 'px',
        dependsOn: { id: 'effect', in: ['motion_blur', 'zoom_blur', 'tilt_shift'] },
        hint: 'motion_blur — длина размытия, px; zoom_blur — сила (×0.01); tilt_shift — радиус размытия у краёв, px.'
      },
      {
        id: 'focus',
        label: 'Зона резкости',
        type: 'range',
        default: 0.2,
        min: 0.05,
        max: 0.5,
        step: 0.01,
        dependsOn: { id: 'effect', in: ['tilt_shift'] },
        hint: 'Половина высоты резкой полосы в долях кадра: 0.15–0.25 — эффект миниатюры; 0.5 — всё резко.'
      },
      {
        id: 'softness',
        label: 'Мягкость виньетки',
        type: 'range',
        default: 0.5,
        min: 0,
        max: 1,
        step: 0.05,
        dependsOn: { id: 'effect', in: ['vignette'] },
        hint: 'Ширина плавного перехода от центра к краям: 0 — резкая граница, 1 — очень мягкая.'
      },
      {
        id: 'grain_size',
        label: 'Размер зерна',
        type: 'range',
        default: 1,
        min: 1,
        max: 4,
        step: 1,
        unit: 'px',
        dependsOn: { id: 'effect', in: ['grain'] },
        hint: 'Сторона блока зерна в пикселях: 1 — мелкое, 3–4 — крупное плёночное.'
      },
      {
        id: 'grain_color',
        label: 'Цветное зерно',
        type: 'toggle',
        default: false,
        dependsOn: { id: 'effect', in: ['grain'] },
        hint: 'Каналы шумят независимо (цветные точки), иначе зерно монохромное.'
      }
    ],
    presets: [
      {
        id: 'oil',
        label: 'Масло',
        hint: 'Классическая масляная живопись: крупные мазки, чистые края.',
        values: { effect: 'oil', strength: 0.9, detail: 3 }
      },
      {
        id: 'sketch',
        label: 'Карандаш',
        hint: 'Рисунок карандашом по белой бумаге.',
        values: { effect: 'sketch', strength: 0.9, detail: 4 }
      },
      {
        id: 'comic',
        label: 'Комикс',
        hint: 'Квантованные цвета и чёрные контуры.',
        values: { effect: 'comic', strength: 1, colors: 4, level: 0.35 }
      },
      {
        id: 'halftone',
        label: 'Полутон',
        hint: 'Газетный полутон: точки под 45°.',
        values: { effect: 'halftone', strength: 1, cell: 6, angle: 45, shape: 'circle' }
      },
      {
        id: 'glitch',
        label: 'Глитч',
        hint: 'Цифровой сбой: раскол каналов и сдвинутые полосы.',
        values: { effect: 'glitch', strength: 0.9, shift: 10, rows: 10 }
      }
    ],
    finish: 'Если эффект слишком сильный — уменьши strength; для комикса и контура подстрой level, для полутона — cell и angle.',
    tags: ['фото', 'эффекты', 'стилизация', 'живопись', 'обработка'],
    author: 'builtin',
    version: 1,
    changelog: ['создан — инструмент уровня Lightroom/Photoshop'],
    sheetHint:
      'Эффект сохраняет размер картинки. Параметры с пометкой «для…» влияют только на свой эффект; «Сила» смешивает эффект с оригиналом (для виньетки и зерна — их плотность).',
    createdAt: T,
    updatedAt: T3
  }
];
