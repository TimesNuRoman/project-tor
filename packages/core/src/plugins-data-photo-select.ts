import type { Plugin } from './plugins';
import { targetParam } from './plugins-data-photo-common';

const T = 1700000000000;
const T3 = 1798000000000;

/** Выделение, портрет, фокус и восстановление: plug_photo_select, plug_photo_portrait, plug_photo_focus, plug_photo_repair. */
export const PHOTO_SELECT_PLUGINS: Plugin[] = [
  {
    id: 'plug_photo_select',
    name: 'Умное выделение',
    description:
      'Выделяет точку, прямоугольник, эллипс, полигон или цвет и одним шагом применяет к выделению: затемняет, размывает, обесцвечивает, заливает, усиливает резкость, вырезает фон или сохраняет маску слоем.',
    when: 'выделить объект, magic wand, вырезать по контуру, затемнить область, размыть фон по маске, цветовой диапазон, полигональное лассо, маска',
    icon: { kind: 'emoji', value: '🎯' },
    ops: [
      {
        op: 'photo',
        action: 'select',
        target: '{{target}}',
        mode: '{{select}}',
        coord: 'pct',
        x: '{{x}}',
        y: '{{y}}',
        w: '{{w}}',
        h: '{{h}}',
        points: '{{points}}',
        color: '{{color}}',
        tolerance: '{{tolerance}}',
        contiguous: '{{contiguous}}',
        invert: '{{invert}}',
        feather: '{{feather}}',
        refine: '{{refine}}',
        decontaminate: '{{decontaminate}}',
        effect: '{{effect}}',
        strength: '{{strength}}',
        blur: '{{blur}}',
        sharpen: '{{sharpen}}',
        fill_color: '{{fill_color}}'
      }
    ],
    finish:
      'Проверь результат через view_canvas. Если выделение захватило лишнее — уменьши tolerance или переключи contiguous; для объекта на пёстром фоне увеличь refine.',
    tags: ['фото', 'выделение', 'маска', 'вырезать', 'обработка'],
    author: 'builtin',
    version: 1,
    changelog: ['создан — инструмент уровня Lightroom/Photoshop'],
    createdAt: T,
    updatedAt: T3,
    sheetHint: 'Координаты — в процентах от размера картинки. Полигон — точки вида 10,20 80,20 80,90 (или JSON).',
    params: [
      targetParam(),
      {
        id: 'select',
        label: 'Что выделить',
        type: 'select',
        default: 'point',
        options: [
          { value: 'point', label: 'точка (волшебная палочка)' },
          { value: 'rect', label: 'прямоугольник' },
          { value: 'ellipse', label: 'эллипс' },
          { value: 'polygon', label: 'полигон' },
          { value: 'color', label: 'цветовой диапазон' }
        ],
        hint: '«Точка» заливает связанную область от x,y с допуском; «Цвет» — весь похожий цвет по кадру.'
      },
      {
        id: 'x',
        label: 'X (центр/левый угол)',
        type: 'range',
        default: 50,
        min: 0,
        max: 100,
        step: 1,
        unit: '%',
        dependsOn: { id: 'select', in: ['point', 'rect', 'ellipse', 'color'] },
        hint: 'Для точки и цвета — откуда начинать; для прямоугольника/эллипса — левый верхний угол.'
      },
      {
        id: 'y',
        label: 'Y (центр/верхний угол)',
        type: 'range',
        default: 50,
        min: 0,
        max: 100,
        step: 1,
        unit: '%',
        dependsOn: { id: 'select', in: ['point', 'rect', 'ellipse', 'color'] }
      },
      {
        id: 'w',
        label: 'Ширина / диаметр',
        type: 'range',
        default: 40,
        min: 1,
        max: 100,
        step: 1,
        unit: '%',
        dependsOn: { id: 'select', in: ['rect', 'ellipse'] },
        hint: 'Для точки диаметр не нужен.'
      },
      {
        id: 'h',
        label: 'Высота',
        type: 'range',
        default: 40,
        min: 1,
        max: 100,
        step: 1,
        unit: '%',
        dependsOn: { id: 'select', in: ['rect', 'ellipse'] }
      },
      {
        id: 'points',
        label: 'Точки полигона',
        type: 'text',
        default: '',
        placeholder: '10,20 80,20 80,90',
        maxLength: 2000,
        dependsOn: { id: 'select', in: ['polygon'] },
        hint: 'Координаты в процентах: пары x,y через пробел или JSON [[10,20],…].'
      },
      {
        id: 'color',
        label: 'Цвет диапазона',
        type: 'color',
        default: '#ffffff',
        dependsOn: { id: 'select', in: ['color'] },
        hint: 'Какие оттенки считать выделением.'
      },
      {
        id: 'tolerance',
        label: 'Допуск',
        type: 'range',
        default: 32,
        min: 0,
        max: 120,
        step: 2,
        dependsOn: { id: 'select', in: ['point', 'color'] },
        hint: '0 — точный цвет; 30–50 — обычный фон с шумом.'
      },
      {
        id: 'contiguous',
        label: 'Только связанная область',
        type: 'toggle',
        default: true,
        dependsOn: { id: 'select', in: ['point', 'color'] },
        hint: 'Выкл — выделить похожий цвет по всему кадру.'
      },
      {
        id: 'invert',
        label: 'Инвертировать',
        type: 'toggle',
        default: false,
        hint: 'Выделить всё, кроме выбранного.'
      },
      {
        id: 'feather',
        label: 'Сглаживание края',
        type: 'range',
        default: 2,
        min: 0,
        max: 40,
        step: 1,
        unit: 'px',
        hint: 'Мягкий переход маски, пиксели.'
      },
      {
        id: 'refine',
        label: 'Уточнить край',
        type: 'range',
        default: 0.4,
        min: 0,
        max: 1,
        step: 0.05,
        hint: 'Подтягивает границу маски к реальному краю изображения.'
      },
      {
        id: 'decontaminate',
        label: 'Очистить цветную кайму',
        type: 'toggle',
        default: true,
        hint: 'Убирает цвет фона с полупрозрачного края.'
      },
      {
        id: 'effect',
        label: 'Что сделать',
        type: 'select',
        default: 'darken',
        options: [
          { value: 'darken', label: 'затемнить' },
          { value: 'blur', label: 'размыть' },
          { value: 'desaturate', label: 'обесцветить' },
          { value: 'fill', label: 'залить цветом' },
          { value: 'sharpen', label: 'усилить резкость' },
          { value: 'cutout', label: 'оставить выделенное (фон прозрачный)' },
          { value: 'delete', label: 'удалить выделенное' },
          { value: 'mask_layer', label: 'сохранить маску слоем' }
        ]
      },
      {
        id: 'strength',
        label: 'Сила',
        type: 'range',
        default: 0.35,
        min: 0,
        max: 1,
        step: 0.05,
        dependsOn: { id: 'effect', in: ['darken', 'desaturate', 'fill'] },
        hint: '0 — не менять.'
      },
      {
        id: 'blur',
        label: 'Радиус размытия',
        type: 'range',
        default: 8,
        min: 1,
        max: 40,
        step: 1,
        unit: 'px',
        dependsOn: { id: 'effect', in: ['blur'] }
      },
      {
        id: 'sharpen',
        label: 'Сила резкости',
        type: 'range',
        default: 0.6,
        min: 0,
        max: 1.5,
        step: 0.05,
        dependsOn: { id: 'effect', in: ['sharpen'] }
      },
      {
        id: 'fill_color',
        label: 'Цвет заливки',
        type: 'color',
        default: '#ede82b',
        dependsOn: { id: 'effect', in: ['fill'] }
      }
    ],
    presets: [
      {
        id: 'cutout_point',
        label: 'Вырезать объект по точке',
        hint: 'Волшебная палочка от центра кадра с допуском 40 и уточнением края.',
        values: {
          select: 'point',
          x: 50,
          y: 50,
          tolerance: 40,
          contiguous: true,
          invert: false,
          feather: 2,
          refine: 0.6,
          decontaminate: true,
          effect: 'cutout',
          strength: 0.5,
          blur: 8,
          sharpen: 0.6,
          fill_color: '#ede82b'
        }
      },
      {
        id: 'soft_darken',
        label: 'Мягкое затемнение по эллипсу',
        hint: 'Эллипс 60% кадра с широким сглаживанием края — приглушает края снимка.',
        values: {
          select: 'ellipse',
          x: 20,
          y: 20,
          w: 60,
          h: 60,
          feather: 24,
          refine: 0.2,
          decontaminate: false,
          effect: 'darken',
          strength: 0.35
        }
      },
      {
        id: 'color_bw',
        label: 'Цветовой диапазон → ч/б',
        hint: 'Похожие на белый оттенки обесцвечиваются по всему кадру.',
        values: {
          select: 'color',
          color: '#ffffff',
          tolerance: 40,
          contiguous: false,
          invert: false,
          feather: 1,
          refine: 0,
          decontaminate: false,
          effect: 'desaturate',
          strength: 1
        }
      },
      {
        id: 'polygon_fill',
        label: 'Полигон → заливка',
        hint: 'Четырёхугольник по точкам заливается жёлтым на 70%.',
        values: {
          select: 'polygon',
          points: '10,15 90,10 85,90 15,85',
          feather: 1,
          refine: 0,
          decontaminate: false,
          effect: 'fill',
          fill_color: '#ede82b',
          strength: 0.7
        }
      },
      {
        id: 'keep_ellipse',
        label: 'Оставить эллипс на прозрачном',
        hint: 'Всё вне эллипса вырезается — картинка остаётся на прозрачном.',
        values: {
          select: 'ellipse',
          x: 20,
          y: 10,
          w: 60,
          h: 80,
          feather: 3,
          refine: 0.3,
          decontaminate: true,
          effect: 'cutout',
          invert: false
        }
      }
    ]
  },
  {
    id: 'plug_photo_portrait',
    name: 'Портретная ретушь',
    description:
      'Сглаживает кожу с сохранением текстуры, подтягивает детали глаз и губ, выравнивает тон кожи, убирает красные глаза и делает аккуратную резкость.',
    when: 'портрет, ретушь кожи, убрать красные глаза, улучшить лицо, сглаживание кожи, фото на документы',
    icon: { kind: 'emoji', value: '🧑' },
    ops: [
      {
        op: 'photo',
        action: 'portrait',
        target: '{{target}}',
        smooth: '{{smooth}}',
        texture: '{{texture}}',
        tone: '{{tone}}',
        detail: '{{detail}}',
        sharpen: '{{sharpen}}',
        skin_only: '{{skin_only}}',
        redeye: '{{redeye}}',
        redeye_sensitivity: '{{redeye_sensitivity}}',
        redeye_amount: '{{redeye_amount}}'
      }
    ],
    finish:
      'Проверь лицо через view_canvas: если кожа стала «пластиковой» — подними texture; если красные глаза не ушли — подними redeye_sensitivity.',
    tags: ['фото', 'портрет', 'ретушь', 'кожа', 'обработка'],
    author: 'builtin',
    version: 1,
    changelog: ['создан — инструмент уровня Lightroom/Photoshop'],
    createdAt: T,
    updatedAt: T3,
    sheetHint: 'Сглаживание работает по коже; выключи «Только кожа», чтобы обработать весь кадр.',
    params: [
      targetParam(),
      {
        id: 'smooth',
        label: 'Сглаживание кожи',
        type: 'range',
        default: 0.45,
        min: 0,
        max: 1,
        step: 0.05,
        hint: '0 — кожа не тронута; 0.4–0.6 — естественная ретушь; 1 — сильное сглаживание.'
      },
      {
        id: 'texture',
        label: 'Сохранять текстуру',
        type: 'range',
        default: 0.6,
        min: 0,
        max: 1,
        step: 0.05,
        hint: 'Возвращает поры и микроконтраст поверх сглаживания.'
      },
      {
        id: 'tone',
        label: 'Тон кожи',
        type: 'range',
        default: 0.1,
        min: -1,
        max: 1,
        step: 0.05,
        hint: 'Положительное — теплее, отрицательное — холоднее; 0 — не менять.'
      },
      {
        id: 'detail',
        label: 'Детали глаз и губ',
        type: 'range',
        default: 0.3,
        min: 0,
        max: 1,
        step: 0.05,
        hint: 'Локальный контраст на резких участках вне кожи.'
      },
      {
        id: 'sharpen',
        label: 'Умная резкость',
        type: 'range',
        default: 0.35,
        min: 0,
        max: 1.5,
        step: 0.05,
        hint: 'По яркости, с порогом и без ореолов.'
      },
      {
        id: 'skin_only',
        label: 'Только кожа',
        type: 'toggle',
        default: true,
        hint: 'Выключи для документов — сглаживание пойдёт по всему кадру с меньшим весом.'
      },
      {
        id: 'redeye',
        label: 'Убирать красные глаза',
        type: 'toggle',
        default: true,
        hint: 'Авто-поиск зрачков.'
      },
      {
        id: 'redeye_sensitivity',
        label: 'Чувствительность к красным глазам',
        type: 'range',
        default: 0.5,
        min: 0,
        max: 1,
        step: 0.05,
        dependsOn: { id: 'redeye', in: ['true'] },
        hint: 'Выше — захватывает более тёмные/бордовые зрачки.'
      },
      {
        id: 'redeye_amount',
        label: 'Сила исправления',
        type: 'range',
        default: 1,
        min: 0,
        max: 1,
        step: 0.05,
        dependsOn: { id: 'redeye', in: ['true'] }
      }
    ],
    presets: [
      {
        id: 'portrait',
        label: 'Портрет',
        hint: 'Естественная ретушь: сглаживание 0.45 с сохранением текстуры и лёгкое тепло.',
        values: {
          smooth: 0.45,
          texture: 0.6,
          tone: 0.1,
          detail: 0.3,
          sharpen: 0.35,
          skin_only: true,
          redeye: true,
          redeye_sensitivity: 0.5,
          redeye_amount: 1
        }
      },
      {
        id: 'documents',
        label: 'Документы',
        hint: 'Почти без сглаживания, максимум текстуры и резкость — лицо не «плывёт».',
        values: {
          smooth: 0.05,
          texture: 0.9,
          tone: 0,
          detail: 0.2,
          sharpen: 0.6,
          skin_only: false,
          redeye: false,
          redeye_sensitivity: 0.5,
          redeye_amount: 1
        }
      },
      {
        id: 'snapshot',
        label: 'Автостоп-кадр',
        hint: 'Быстрая ретушь для кадра с телефона: мягкое сглаживание и заметная резкость.',
        values: {
          smooth: 0.2,
          texture: 0.75,
          tone: 0.05,
          detail: 0.25,
          sharpen: 0.5,
          skin_only: true,
          redeye: true,
          redeye_sensitivity: 0.55,
          redeye_amount: 0.9
        }
      },
      {
        id: 'soft_light',
        label: 'Мягкий свет',
        hint: 'Тёплый тон и мягкий свет при рассеянном освещении, детали приглушены.',
        values: {
          smooth: 0.35,
          texture: 0.65,
          tone: 0.3,
          detail: 0.15,
          sharpen: 0.2,
          skin_only: true,
          redeye: true,
          redeye_sensitivity: 0.5,
          redeye_amount: 0.9
        }
      },
      {
        id: 'dramatic',
        label: 'Драматичный',
        hint: 'Холодный тон, контрастные детали и сильная резкость при минимальном сглаживании.',
        values: {
          smooth: 0.15,
          texture: 0.85,
          tone: -0.25,
          detail: 0.65,
          sharpen: 0.75,
          skin_only: false,
          redeye: true,
          redeye_sensitivity: 0.6,
          redeye_amount: 1
        }
      }
    ]
  },
  {
    id: 'plug_photo_focus',
    name: 'Фокус и фон',
    description:
      'Размывает фон за объектом с боке и защитой контура, делает размытие по глубине, смаз движения или зум-размытие — субъект остаётся резким.',
    when: 'размыть фон, боке, портретное размытие, глубина резкости, смаз движения, зум-размытие, фокус',
    icon: { kind: 'emoji', value: '📷' },
    ops: [
      {
        op: 'photo',
        action: 'focus',
        target: '{{target}}',
        mode: '{{mode}}',
        blur: '{{blur}}',
        bokeh: '{{bokeh}}',
        bokeh_bright: '{{bokeh_bright}}',
        subject: '{{subject}}',
        coord: 'pct',
        x: '{{x}}',
        y: '{{y}}',
        w: '{{w}}',
        h: '{{h}}',
        edge: '{{edge}}',
        angle: '{{angle}}',
        from: '{{from}}',
        to: '{{to}}',
        length: '{{length}}',
        strength: '{{strength}}'
      }
    ],
    finish:
      'Проверь контур объекта через view_canvas: если фон протекает на край — уменьши edge и blur; если субъект размыт — выбери subject=ellipse и подстрой x/y/w/h.',
    tags: ['фото', 'фон', 'боке', 'размытие', 'фокус'],
    author: 'builtin',
    version: 1,
    changelog: ['создан — инструмент уровня Lightroom/Photoshop'],
    createdAt: T,
    updatedAt: T3,
    sheetHint: 'Если фон уже прозрачный, субъект берётся по прозрачности. «Эллипс» — свой объект в фокусе.',
    params: [
      targetParam(),
      {
        id: 'mode',
        label: 'Режим',
        type: 'select',
        default: 'portrait',
        options: [
          { value: 'portrait', label: 'портретное размытие фона' },
          { value: 'depth', label: 'размытие по глубине' },
          { value: 'motion', label: 'смаз движения' },
          { value: 'zoom', label: 'зум-размытие' }
        ]
      },
      {
        id: 'blur',
        label: 'Радиус размытия',
        type: 'range',
        default: 14,
        min: 0,
        max: 64,
        step: 1,
        unit: 'px',
        dependsOn: { id: 'mode', in: ['portrait', 'depth'] },
        hint: '6–12 — лёгкое; 20–32 — сильное боке.'
      },
      {
        id: 'bokeh',
        label: 'Боке (диск)',
        type: 'range',
        default: 0.5,
        min: 0,
        max: 1,
        step: 0.05,
        dependsOn: { id: 'mode', in: ['portrait', 'depth'] },
        hint: '0 — гауссово размытие, 1 — дисковое с ровными кругами.'
      },
      {
        id: 'bokeh_bright',
        label: 'Усиливать блики',
        type: 'range',
        default: 0.4,
        min: 0,
        max: 1,
        step: 0.05,
        dependsOn: { id: 'mode', in: ['portrait', 'depth'] },
        hint: 'Яркие точки на фоне становятся крупнее и заметнее.'
      },
      {
        id: 'subject',
        label: 'Объект в фокусе',
        type: 'select',
        default: 'auto',
        options: [
          { value: 'auto', label: 'найти объект' },
          { value: 'ellipse', label: 'задать эллипсом' }
        ],
        dependsOn: { id: 'mode', in: ['portrait'] },
        hint: '«Авто» использует прозрачность или цвета периметра.'
      },
      {
        id: 'x',
        label: 'X (центр/левый угол, %)',
        type: 'range',
        default: 50,
        min: 0,
        max: 100,
        step: 1,
        unit: '%',
        dependsOn: { id: 'mode', in: ['portrait', 'zoom'] },
        hint: 'Для эллипса — левый угол; для зума — центр.'
      },
      {
        id: 'y',
        label: 'Y (центр/верхний угол, %)',
        type: 'range',
        default: 50,
        min: 0,
        max: 100,
        step: 1,
        unit: '%',
        dependsOn: { id: 'mode', in: ['portrait', 'zoom'] }
      },
      {
        id: 'w',
        label: 'Ширина эллипса (%)',
        type: 'range',
        default: 50,
        min: 1,
        max: 100,
        step: 1,
        unit: '%',
        dependsOn: { id: 'mode', in: ['portrait'] },
        hint: 'Только при subject=ellipse.'
      },
      {
        id: 'h',
        label: 'Высота эллипса (%)',
        type: 'range',
        default: 70,
        min: 1,
        max: 100,
        step: 1,
        unit: '%',
        dependsOn: { id: 'mode', in: ['portrait'] }
      },
      {
        id: 'edge',
        label: 'Мягкость края',
        type: 'range',
        default: 0.5,
        min: 0,
        max: 1,
        step: 0.05,
        dependsOn: { id: 'mode', in: ['portrait', 'depth'] },
        hint: '0 — жёсткий контур, 1 — плавный переход до 8 px.'
      },
      {
        id: 'angle',
        label: 'Угол',
        type: 'range',
        default: 0,
        min: -180,
        max: 180,
        step: 1,
        unit: '°',
        dependsOn: { id: 'mode', in: ['depth', 'motion'] },
        hint: 'Для глубины — направление градиента; для смаза — направление движения.'
      },
      {
        id: 'from',
        label: 'Начало градиента',
        type: 'range',
        default: 0.35,
        min: 0,
        max: 1,
        step: 0.05,
        dependsOn: { id: 'mode', in: ['depth'] },
        hint: 'Доля кадра вдоль направления, где начинается размытие.'
      },
      {
        id: 'to',
        label: 'Конец градиента',
        type: 'range',
        default: 0.85,
        min: 0,
        max: 1,
        step: 0.05,
        dependsOn: { id: 'mode', in: ['depth'] }
      },
      {
        id: 'length',
        label: 'Длина смаза',
        type: 'range',
        default: 24,
        min: 1,
        max: 64,
        step: 1,
        unit: 'px',
        dependsOn: { id: 'mode', in: ['motion'] }
      },
      {
        id: 'strength',
        label: 'Сила зума',
        type: 'range',
        default: 0.5,
        min: 0,
        max: 1,
        step: 0.05,
        dependsOn: { id: 'mode', in: ['zoom'] }
      }
    ],
    presets: [
      {
        id: 'portrait_bokeh',
        label: 'Портрет: боке',
        hint: 'Фон размывается с боке 0.7, объект в фокусе ищется автоматически.',
        values: {
          mode: 'portrait',
          blur: 16,
          bokeh: 0.7,
          bokeh_bright: 0.5,
          subject: 'auto',
          x: 50,
          y: 50,
          w: 50,
          h: 70,
          edge: 0.5,
          angle: 0,
          from: 0.35,
          to: 0.85,
          length: 24,
          strength: 0.5
        }
      },
      {
        id: 'depth_front',
        label: 'Глубина: дальний план',
        hint: 'Размытие нарастает к дальнему плану по градиенту 90°.',
        values: {
          mode: 'depth',
          blur: 12,
          bokeh: 0.3,
          bokeh_bright: 0.4,
          edge: 0.4,
          angle: 90,
          from: 0.4,
          to: 0.9
        }
      },
      {
        id: 'zoom',
        label: 'Зум',
        hint: 'Радиальное размытие от центра кадра.',
        values: { mode: 'zoom', blur: 10, x: 50, y: 50, strength: 0.55 }
      },
      {
        id: 'motion',
        label: 'Смаз движения',
        hint: 'Линейный смаз 32 px по горизонтали.',
        values: { mode: 'motion', blur: 18, angle: 0, length: 32 }
      },
      {
        id: 'strong_bokeh',
        label: 'Сильное боке',
        hint: 'Дисковое боке 32 px с усиленными бликами и мягким контуром.',
        values: { mode: 'portrait', blur: 32, bokeh: 1, bokeh_bright: 0.7, subject: 'auto', edge: 0.6 }
      }
    ]
  },
  {
    id: 'plug_photo_repair',
    name: 'Удаление объектов и восстановление',
    description:
      'Удаляет объекты и пятна с фото, заполняя область текстурой окружения (content-aware): прямоугольником, эллипсом, кругом, полигоном или цветовым диапазоном.',
    when: 'убрать объект, удалить человека с фото, убрать надпись, замазать пятно, content-aware, восстановить фон, ретушь',
    icon: { kind: 'emoji', value: '🧽' },
    ops: [
      {
        op: 'photo',
        action: 'remove_object',
        target: '{{target}}',
        shape: '{{shape}}',
        coord: 'pct',
        x: '{{x}}',
        y: '{{y}}',
        w: '{{w}}',
        h: '{{h}}',
        points: '{{points}}',
        color: '{{color}}',
        tolerance: '{{tolerance}}',
        margin: '{{margin}}',
        feather: '{{feather}}',
        patch: '{{patch}}',
        search: '{{search}}',
        method: '{{method}}',
        noise: '{{noise}}'
      }
    ],
    finish:
      'Проверь область через view_canvas: при повторе текстуры уменьши patch или смени method на diffuse; при захвате лишнего уменьши margin.',
    tags: ['фото', 'удалить', 'объект', 'заполнить', 'ретушь'],
    author: 'builtin',
    version: 1,
    changelog: ['создан — инструмент уровня Lightroom/Photoshop'],
    createdAt: T,
    updatedAt: T3,
    sheetHint: 'Большие области (больше ~60 000 px) автоматически заполняются диффузией, маленькие — текстурой по образцам из окружения.',
    params: [
      targetParam(),
      {
        id: 'shape',
        label: 'Форма области',
        type: 'select',
        default: 'ellipse',
        options: [
          { value: 'rect', label: 'прямоугольник' },
          { value: 'ellipse', label: 'эллипс' },
          { value: 'point', label: 'круг по точке' },
          { value: 'polygon', label: 'полигон' },
          { value: 'color', label: 'цвет' }
        ],
        hint: '«Точка» — круг диаметром w% от меньшей стороны.'
      },
      {
        id: 'x',
        label: 'X (%)',
        type: 'range',
        default: 50,
        min: 0,
        max: 100,
        step: 1,
        unit: '%',
        hint: 'Для эллипса/прямоугольника — левый угол, для круга/цвета — центр.'
      },
      {
        id: 'y',
        label: 'Y (%)',
        type: 'range',
        default: 50,
        min: 0,
        max: 100,
        step: 1,
        unit: '%'
      },
      {
        id: 'w',
        label: 'Ширина / диаметр (%)',
        type: 'range',
        default: 30,
        min: 1,
        max: 100,
        step: 1,
        unit: '%',
        hint: 'Для rect/ellipse — ширина, для point — диаметр.'
      },
      {
        id: 'h',
        label: 'Высота (%)',
        type: 'range',
        default: 30,
        min: 1,
        max: 100,
        step: 1,
        unit: '%'
      },
      {
        id: 'points',
        label: 'Точки полигона',
        type: 'text',
        default: '',
        placeholder: '10,10 90,10 90,40 10,40',
        maxLength: 2000,
        hint: 'Строка «x,y x,y» или JSON.'
      },
      {
        id: 'color',
        label: 'Цвет (для color)',
        type: 'color',
        default: '#ffffff'
      },
      {
        id: 'tolerance',
        label: 'Допуск цвета',
        type: 'range',
        default: 40,
        min: 0,
        max: 120,
        step: 2
      },
      {
        id: 'margin',
        label: 'Запас вокруг области',
        type: 'range',
        default: 6,
        min: 0,
        max: 32,
        step: 1,
        unit: 'px',
        hint: 'Расширяет область, чтобы захватить кайму объекта.'
      },
      {
        id: 'feather',
        label: 'Мягкость стыка',
        type: 'range',
        default: 2,
        min: 0,
        max: 16,
        step: 1,
        unit: 'px',
        hint: 'Смешивает заполнение с исходником по краю.'
      },
      {
        id: 'patch',
        label: 'Размер патча',
        type: 'range',
        default: 9,
        min: 5,
        max: 15,
        step: 2,
        hint: 'Нечётный; больше — грубее текстура, но быстрее.'
      },
      {
        id: 'search',
        label: 'Окно поиска образцов',
        type: 'range',
        default: 48,
        min: 16,
        max: 128,
        step: 8,
        unit: 'px',
        hint: 'Где искать похожие куски вокруг области.'
      },
      {
        id: 'method',
        label: 'Метод',
        type: 'select',
        default: 'auto',
        options: [
          { value: 'auto', label: 'по размеру' },
          { value: 'exemplar', label: 'по образцам' },
          { value: 'diffuse', label: 'диффузия' }
        ],
        hint: '«Диффузия» лучше для неба/стен, «образцы» — для текстуры.'
      },
      {
        id: 'noise',
        label: 'Зерно заполнения',
        type: 'range',
        default: 0,
        min: 0,
        max: 1,
        step: 0.05,
        hint: 'Только для диффузии; детерминированное.'
      }
    ],
    presets: [
      {
        id: 'object',
        label: 'Убрать объект',
        hint: 'Эллипс 50×40% с запасом 6 px — типичный объект в кадре.',
        values: {
          shape: 'ellipse',
          x: 25,
          y: 30,
          w: 50,
          h: 40,
          margin: 6,
          feather: 2,
          patch: 11,
          search: 64,
          method: 'auto',
          noise: 0
        }
      },
      {
        id: 'spot',
        label: 'Убрать пятно',
        hint: 'Небольшой круг диаметром 8% по центру — пятно или дефект.',
        values: {
          shape: 'point',
          x: 50,
          y: 50,
          w: 8,
          margin: 4,
          feather: 1,
          patch: 9,
          search: 32,
          method: 'auto',
          noise: 0
        }
      },
      {
        id: 'flat_fill',
        label: 'Залить ровный фон',
        hint: 'Диффузия с зерном 0.15 для ровного фона (стена, небо).',
        values: {
          shape: 'rect',
          x: 10,
          y: 10,
          w: 80,
          h: 40,
          margin: 2,
          feather: 4,
          method: 'diffuse',
          noise: 0.15,
          patch: 9,
          search: 48
        }
      },
      {
        id: 'text_erase',
        label: 'Стереть надпись',
        hint: 'Узкая полоса по образцам — надпись или водяной знак.',
        values: {
          shape: 'rect',
          x: 15,
          y: 15,
          w: 70,
          h: 15,
          margin: 4,
          feather: 2,
          patch: 9,
          search: 64,
          method: 'exemplar',
          noise: 0
        }
      }
    ]
  }
];
