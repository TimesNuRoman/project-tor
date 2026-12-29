import type { Plugin } from './plugins';
import { targetParam } from './plugins-data-photo-common';

const T = 1700000000000;
const T3 = 1798000000000;

/** Тон, цвет и детали: plug_photo_tone, plug_photo_color, plug_photo_detail. */
export const PHOTO_TONE_PLUGINS: Plugin[] = [
  {
    id: 'plug_photo_tone',
    name: 'Тон и свет',
    description:
      'Выравнивает свет фотографии как Lightroom: экспозиция, кривые, уровни, тени и света, clarity, локальный HDR и dehaze. Пресеты от автотона до плёночного.',
    when: 'поднять тени, вытянуть света, добавить контраст, hdr, dehaze, кривые, уровни, свет фото, автотон, тональная коррекция',
    icon: { kind: 'emoji', value: '🌗' },
    ops: [
      {
        op: 'photo',
        action: 'tone',
        target: '{{target}}',
        preset: '{{preset}}',
        exposure: '{{exposure}}',
        contrast: '{{contrast}}',
        shadows: '{{shadows}}',
        highlights: '{{highlights}}',
        clarity: '{{clarity}}',
        dehaze: '{{dehaze}}',
        hdr: { strength: '{{hdr_strength}}', detail: '{{hdr_detail}}' },
        levels: { inBlack: '{{level_black}}', inWhite: '{{level_white}}', gamma: '{{gamma}}' },
        curve: '{{curve}}'
      }
    ],
    params: [
      targetParam(),
      {
        id: 'preset',
        label: 'Пресет тона',
        type: 'select',
        default: 'none',
        options: [
          { value: 'none', label: 'Не менять' },
          { value: 'auto', label: 'Автотон' },
          { value: 'hdr', label: 'HDR-пейзаж' },
          { value: 'portrait', label: 'Портрет' },
          { value: 'film', label: 'Плёнка' },
          { value: 'soft', label: 'Мягкий' }
        ],
        hint: 'Пресет — база; ползунки применяются поверх'
      },
      {
        id: 'exposure',
        label: 'Экспозиция',
        type: 'range',
        default: 0,
        min: -2,
        max: 2,
        step: 0.05,
        unit: 'стоп',
        hint: '+1 — вдвое светлее (в линейном свете)'
      },
      {
        id: 'contrast',
        label: 'Контраст',
        type: 'range',
        default: 0,
        min: -1,
        max: 1,
        step: 0.01,
        hint: 'S-кривая; 0 — как есть'
      },
      {
        id: 'shadows',
        label: 'Тени',
        type: 'range',
        default: 0,
        min: -1,
        max: 1,
        step: 0.01,
        hint: '+ поднимает тёмное, не пересвечивая света'
      },
      {
        id: 'highlights',
        label: 'Света',
        type: 'range',
        default: 0,
        min: -1,
        max: 1,
        step: 0.01,
        hint: '− возвращает детали в светлом, + делает светлее'
      },
      {
        id: 'clarity',
        label: 'Clarity',
        type: 'range',
        default: 0,
        min: -1,
        max: 1,
        step: 0.01,
        hint: 'Локальный контраст средних тонов; минус — мягче'
      },
      {
        id: 'dehaze',
        label: 'Dehaze',
        type: 'range',
        default: 0,
        min: -1,
        max: 1,
        step: 0.01,
        hint: '+ снимает дымку, − добавляет её'
      },
      {
        id: 'hdr_strength',
        label: 'HDR: сжатие базы',
        type: 'range',
        default: 0,
        min: 0,
        max: 1,
        step: 0.01,
        hint: 'Тянет перепады к середине'
      },
      {
        id: 'hdr_detail',
        label: 'HDR: детали',
        type: 'range',
        default: 0,
        min: 0,
        max: 1,
        step: 0.01,
        hint: 'Возвращает и усиливает фактуру'
      },
      {
        id: 'level_black',
        label: 'Уровни: чёрная точка',
        type: 'range',
        default: 0,
        min: 0,
        max: 255,
        step: 1,
        unit: 'ур.',
        hint: 'Всё ниже — чёрное'
      },
      {
        id: 'level_white',
        label: 'Уровни: белая точка',
        type: 'range',
        default: 255,
        min: 0,
        max: 255,
        step: 1,
        unit: 'ур.',
        hint: 'Всё выше — белое'
      },
      {
        id: 'gamma',
        label: 'Уровни: гамма',
        type: 'range',
        default: 1,
        min: 0.5,
        max: 2.5,
        step: 0.01,
        hint: '>1 осветляет середину, <1 затемняет'
      },
      {
        id: 'curve',
        label: 'Кривые (JSON)',
        type: 'text',
        default: '',
        placeholder: '[{"x":0,"y":0},{"x":128,"y":140},{"x":255,"y":255}]',
        hint: 'Необязательно: точки кривой RGB; пусто — без кривой'
      }
    ],
    presets: [
      {
        id: 'auto',
        label: 'Автотон',
        hint: 'Движок сам найдёт чёрную и белую точку и вытянет тени — пресет работает без ползунков.',
        values: { preset: 'auto' }
      },
      {
        id: 'hdr',
        label: 'HDR-пейзаж',
        hint: 'Сжимает перепады и возвращает детали в тенях и светах.',
        values: { preset: 'hdr' }
      },
      {
        id: 'portrait',
        label: 'Портрет',
        hint: 'Мягкие тени и спокойные света под кожу.',
        values: { preset: 'portrait' }
      },
      {
        id: 'film',
        label: 'Плёнка',
        hint: 'Приподнятые тени и сдержанный контраст, как на плёнке.',
        values: { preset: 'film' }
      },
      {
        id: 'soft',
        label: 'Мягкий',
        hint: 'Меньше контраста, светлее середина.',
        values: { preset: 'soft' }
      }
    ],
    finish: 'Проверь результат через photo action=analyze. Если света провалились — уменьши highlights; если появились ореолы — снизь clarity или hdr_strength.',
    tags: ['фото', 'тон', 'свет', 'кривые', 'hdr'],
    sheetHint: 'Пресет задаёт базу, а ползунки правят свет поверх него. Всё по нулям — картинка не меняется.',
    author: 'builtin',
    version: 1,
    changelog: ['создан — инструмент уровня Lightroom/Photoshop'],
    createdAt: T,
    updatedAt: T3
  },
  {
    id: 'plug_photo_color',
    name: 'Цветокоррекция',
    description:
      'Корректирует цвет как Lightroom: баланс белого вручную и авто, vibrance и насыщенность, HSL-миксы по коже, зелени и небу, split toning и gradient map. Пресеты под портрет, пейзаж и кино.',
    when: 'цветокоррекция, баланс белого, убрать желтизну, сделать теплее, холоднее, насыщенность, vibrance, hsl, кожа, зелень, небо, split toning, градиентная карта, тонирование',
    icon: { kind: 'emoji', value: '🎨' },
    ops: [
      {
        op: 'photo',
        action: 'color',
        target: '{{target}}',
        preset: '{{preset}}',
        temp: '{{temp}}',
        tint: '{{tint}}',
        auto_wb: '{{auto_wb}}',
        vibrance: '{{vibrance}}',
        saturation: '{{saturation}}',
        hsl_range: '{{hsl_range}}',
        hsl_hue: '{{hsl_hue}}',
        hsl_sat: '{{hsl_sat}}',
        hsl_lum: '{{hsl_lum}}',
        split: {
          strength: '{{split_strength}}',
          shadowHue: '{{split_shadow_hue}}',
          shadowSat: '{{split_shadow_sat}}',
          highlightHue: '{{split_highlight_hue}}',
          highlightSat: '{{split_highlight_sat}}'
        },
        grad_strength: '{{grad_strength}}',
        grad_shadow: '{{grad_shadow}}',
        grad_light: '{{grad_light}}'
      }
    ],
    params: [
      targetParam(),
      {
        id: 'preset',
        label: 'Пресет цвета',
        type: 'select',
        default: 'none',
        options: [
          { value: 'none', label: 'Не менять' },
          { value: 'natural', label: 'Естественный' },
          { value: 'portrait', label: 'Портрет' },
          { value: 'landscape', label: 'Пейзаж' },
          { value: 'cinematic', label: 'Кино' },
          { value: 'film', label: 'Плёнка' }
        ],
        hint: 'База; ползунки поверх'
      },
      {
        id: 'temp',
        label: 'Температура',
        type: 'range',
        default: 0,
        min: -1,
        max: 1,
        step: 0.01,
        hint: '+ теплее (жёлто-оранжевый), − холоднее (синий)'
      },
      {
        id: 'tint',
        label: 'Оттенок',
        type: 'range',
        default: 0,
        min: -1,
        max: 1,
        step: 0.01,
        hint: '+ пурпур, − зелёный'
      },
      {
        id: 'auto_wb',
        label: 'Баланс белого авто',
        type: 'toggle',
        default: false,
        hint: 'Выравнивает по нейтральным пикселям'
      },
      {
        id: 'vibrance',
        label: 'Vibrance',
        type: 'range',
        default: 0,
        min: -1,
        max: 1,
        step: 0.01,
        hint: 'Насыщенность недонасыщенного, кожа защищена'
      },
      {
        id: 'saturation',
        label: 'Насыщенность',
        type: 'range',
        default: 0,
        min: -1,
        max: 1,
        step: 0.01,
        hint: '−1 — чёрно-белое'
      },
      {
        id: 'hsl_range',
        label: 'HSL: диапазон',
        type: 'select',
        default: 'none',
        options: [
          { value: 'none', label: 'Не менять' },
          { value: 'skin', label: 'Кожа' },
          { value: 'greens', label: 'Зелень' },
          { value: 'sky', label: 'Небо' },
          { value: 'red', label: 'Красный' },
          { value: 'orange', label: 'Оранжевый' },
          { value: 'yellow', label: 'Жёлтый' },
          { value: 'green', label: 'Зелёный' },
          { value: 'aqua', label: 'Бирюзовый' },
          { value: 'blue', label: 'Синий' },
          { value: 'purple', label: 'Фиолетовый' },
          { value: 'magenta', label: 'Пурпурный' }
        ],
        hint: 'Какой цвет править'
      },
      {
        id: 'hsl_hue',
        label: 'HSL: оттенок',
        type: 'range',
        default: 0,
        min: -1,
        max: 1,
        step: 0.01,
        dependsOn: {
          id: 'hsl_range',
          in: ['skin', 'greens', 'sky', 'red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'purple', 'magenta']
        },
        hint: '±1 = ±30°'
      },
      {
        id: 'hsl_sat',
        label: 'HSL: насыщенность',
        type: 'range',
        default: 0,
        min: -1,
        max: 1,
        step: 0.01,
        dependsOn: {
          id: 'hsl_range',
          in: ['skin', 'greens', 'sky', 'red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'purple', 'magenta']
        },
        hint: '−1 — убрать цвет'
      },
      {
        id: 'hsl_lum',
        label: 'HSL: яркость',
        type: 'range',
        default: 0,
        min: -1,
        max: 1,
        step: 0.01,
        dependsOn: {
          id: 'hsl_range',
          in: ['skin', 'greens', 'sky', 'red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'purple', 'magenta']
        },
        hint: '+ светлее, − темнее'
      },
      {
        id: 'split_strength',
        label: 'Тонирование: сила',
        type: 'range',
        default: 0,
        min: 0,
        max: 1,
        step: 0.01,
        hint: '0 — выключено'
      },
      {
        id: 'split_shadow_hue',
        label: 'Тени: оттенок',
        type: 'range',
        default: 210,
        min: 0,
        max: 360,
        step: 1,
        unit: '°',
        hint: 'Классическое кино — 210 (синий)'
      },
      {
        id: 'split_shadow_sat',
        label: 'Тени: насыщенность',
        type: 'range',
        default: 0.25,
        min: 0,
        max: 1,
        step: 0.01,
        hint: 'Насколько сильно тонировать тёмные тона'
      },
      {
        id: 'split_highlight_hue',
        label: 'Света: оттенок',
        type: 'range',
        default: 35,
        min: 0,
        max: 360,
        step: 1,
        unit: '°',
        hint: 'Тёплый — 35'
      },
      {
        id: 'split_highlight_sat',
        label: 'Света: насыщенность',
        type: 'range',
        default: 0.3,
        min: 0,
        max: 1,
        step: 0.01,
        hint: 'Насколько сильно тонировать светлые тона'
      },
      {
        id: 'grad_strength',
        label: 'Градиентная карта: сила',
        type: 'range',
        default: 0,
        min: 0,
        max: 1,
        step: 0.01,
        hint: '0 — выключено'
      },
      {
        id: 'grad_shadow',
        label: 'Градиент: тени',
        type: 'color',
        default: '#141218',
        hint: 'Цвет для тёмных тонов'
      },
      {
        id: 'grad_light',
        label: 'Градиент: света',
        type: 'color',
        default: '#f4e8d2',
        hint: 'Цвет для светлых тонов'
      }
    ],
    presets: [
      {
        id: 'natural',
        label: 'Естественный',
        hint: 'Авто-баланс белого и лёгкий vibrance — честные цвета без перебора.',
        values: { auto_wb: true, vibrance: 0.2 }
      },
      {
        id: 'portrait',
        label: 'Портрет',
        hint: 'Тёплый сдвиг, кожа чуть светлее и мягче по насыщенности.',
        values: { temp: 0.12, tint: 0.03, vibrance: 0.15, hsl_range: 'skin', hsl_lum: 0.12, hsl_sat: -0.05 }
      },
      {
        id: 'landscape',
        label: 'Пейзаж',
        hint: 'Немного холоднее, зелень сдвинута к бирюзе и насыщеннее.',
        values: { temp: -0.05, vibrance: 0.3, hsl_range: 'greens', hsl_hue: -0.15, hsl_sat: 0.15 }
      },
      {
        id: 'cinematic',
        label: 'Кино',
        hint: 'Синие тени и тёплые света — классический split toning.',
        values: {
          vibrance: 0.1,
          split_strength: 0.8,
          split_shadow_hue: 210,
          split_shadow_sat: 0.25,
          split_highlight_hue: 35,
          split_highlight_sat: 0.3
        }
      },
      {
        id: 'film',
        label: 'Плёнка',
        hint: 'Тёплый оттенок, лёгкая градиентная карта и приглушённый split.',
        values: {
          temp: 0.1,
          vibrance: 0.12,
          grad_strength: 0.18,
          split_strength: 0.5,
          split_shadow_hue: 200,
          split_shadow_sat: 0.15,
          split_highlight_hue: 40,
          split_highlight_sat: 0.2
        }
      }
    ],
    finish: 'Проверь кожу и нейтральные объекты: если ушли в зелень — верни tint к 0; если цвет «кипит» — снизь vibrance.',
    tags: ['фото', 'цвет', 'баланс белого', 'hsl', 'тонирование'],
    sheetHint: 'HSL-миксы работают только с выбранным диапазоном. Ползунки split и градиента включаются силой > 0.',
    author: 'builtin',
    version: 1,
    changelog: ['создан — инструмент уровня Lightroom/Photoshop'],
    createdAt: T,
    updatedAt: T3
  },
  {
    id: 'plug_photo_detail',
    name: 'Детали и шум',
    description:
      'Чистит шум и возвращает резкость как Lightroom: edge-preserving шумодав яркости и цвета, умная резкость с порогом и защитой от ореолов, микроконтраст. Пресеты под портрет, пейзаж, ночь и архитектуру.',
    when: 'убрать шум, шумоподавление, резкость, sharpen, чёткость, микроконтраст, детали, ночное фото, зерно, мыло',
    icon: { kind: 'emoji', value: '🔎' },
    ops: [
      {
        op: 'photo',
        action: 'detail',
        target: '{{target}}',
        preset: '{{preset}}',
        denoise: '{{denoise}}',
        denoise_color: '{{denoise_color}}',
        detail: '{{detail}}',
        sharpen: '{{sharpen}}',
        sharpen_radius: '{{sharpen_radius}}',
        sharp_threshold: '{{sharp_threshold}}',
        halo: '{{halo}}',
        micro: '{{micro}}',
        micro_radius: '{{micro_radius}}'
      }
    ],
    params: [
      targetParam(),
      {
        id: 'preset',
        label: 'Пресет деталей',
        type: 'select',
        default: 'none',
        options: [
          { value: 'none', label: 'Не менять' },
          { value: 'portrait_soft', label: 'Портрет мягкий' },
          { value: 'landscape', label: 'Пейзаж чёткий' },
          { value: 'night', label: 'Ночь' },
          { value: 'architecture', label: 'Архитектура' },
          { value: 'film', label: 'Киноплёнка' }
        ],
        hint: 'База; ползунки поверх'
      },
      {
        id: 'denoise',
        label: 'Шумодав яркости',
        type: 'range',
        default: 0,
        min: 0,
        max: 100,
        step: 1,
        hint: 'Убирает зерно, сохраняя края'
      },
      {
        id: 'denoise_color',
        label: 'Шумодав цвета',
        type: 'range',
        default: 0,
        min: 0,
        max: 100,
        step: 1,
        hint: 'Убирает цветные пятна'
      },
      {
        id: 'detail',
        label: 'Хранитель деталей',
        type: 'range',
        default: 50,
        min: 0,
        max: 100,
        step: 1,
        hint: '100 — вернуть фактуру почти полностью'
      },
      {
        id: 'sharpen',
        label: 'Резкость',
        type: 'range',
        default: 0,
        min: 0,
        max: 2,
        step: 0.05,
        hint: '0 — выключено'
      },
      {
        id: 'sharpen_radius',
        label: 'Радиус резкости',
        type: 'range',
        default: 1,
        min: 0.5,
        max: 8,
        step: 0.1,
        unit: 'px',
        hint: 'Больше — толще контур'
      },
      {
        id: 'sharp_threshold',
        label: 'Порог резкости',
        type: 'range',
        default: 0.01,
        min: 0,
        max: 0.2,
        step: 0.005,
        hint: 'Ниже порога — не трогать (шум)'
      },
      {
        id: 'halo',
        label: 'Ограничение ореолов',
        type: 'range',
        default: 0.3,
        min: 0,
        max: 1,
        step: 0.05,
        hint: '0 — без ограничения, 1 — жёстко'
      },
      {
        id: 'micro',
        label: 'Микроконтраст',
        type: 'range',
        default: 0,
        min: 0,
        max: 1,
        step: 0.05,
        hint: 'Фактура без галло'
      },
      {
        id: 'micro_radius',
        label: 'Радиус микроконтраста',
        type: 'range',
        default: 12,
        min: 1,
        max: 48,
        step: 1,
        unit: 'px',
        hint: 'Меньше — мельче фактура'
      }
    ],
    presets: [
      {
        id: 'portrait_soft',
        label: 'Портрет мягкий',
        hint: 'Умеренный шумодав и деликатная резкость — кожа без пластика и ореолов.',
        values: {
          denoise: 35,
          denoise_color: 30,
          detail: 60,
          sharpen: 0.35,
          sharpen_radius: 1,
          sharp_threshold: 0.02,
          halo: 0.25,
          micro: 0,
          micro_radius: 12
        }
      },
      {
        id: 'landscape',
        label: 'Пейзаж чёткий',
        hint: 'Лёгкий шумодав, сильная резкость и микроконтраст для фактуры.',
        values: {
          denoise: 10,
          denoise_color: 10,
          detail: 50,
          sharpen: 0.9,
          sharpen_radius: 1,
          sharp_threshold: 0.008,
          halo: 0.35,
          micro: 0.35,
          micro_radius: 12
        }
      },
      {
        id: 'night',
        label: 'Ночь',
        hint: 'Сильный шумодав яркости и цвета, мягкая резкость.',
        values: {
          denoise: 70,
          denoise_color: 60,
          detail: 35,
          sharpen: 0.25,
          sharpen_radius: 1,
          sharp_threshold: 0.03,
          halo: 0.2,
          micro: 0,
          micro_radius: 12
        }
      },
      {
        id: 'architecture',
        label: 'Архитектура',
        hint: 'Чистые края и мелкий микроконтраст под линии и фасады.',
        values: {
          denoise: 15,
          denoise_color: 15,
          detail: 50,
          sharpen: 0.7,
          sharpen_radius: 1,
          sharp_threshold: 0.01,
          halo: 0.4,
          micro: 0.3,
          micro_radius: 6
        }
      },
      {
        id: 'film',
        label: 'Киноплёнка',
        hint: 'Широкий радиус резкости и крупный микроконтраст с лёгким зерном.',
        values: {
          denoise: 25,
          denoise_color: 20,
          detail: 55,
          sharpen: 0.45,
          sharpen_radius: 1.2,
          sharp_threshold: 0.02,
          halo: 0.3,
          micro: 0.2,
          micro_radius: 18
        }
      }
    ],
    finish: 'Проверь края на ореолы и кожу на пластик: если появились галло — снизь sharpen или halo; если кожа «мыльная» — подними detail.',
    tags: ['фото', 'резкость', 'шум', 'детали', 'микроконтраст'],
    sheetHint: 'Шумодав идёт первым, потом микроконтраст, потом резкость. Резкость не усиливает ровный шум — порог отсекает мелкие перепады.',
    author: 'builtin',
    version: 1,
    changelog: ['создан — инструмент уровня Lightroom/Photoshop'],
    createdAt: T,
    updatedAt: T3
  }
];
