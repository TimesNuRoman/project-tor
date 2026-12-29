import type { Plugin, PluginParam, PluginPreset, PluginValues } from './plugins';
import { ANIM_DIRS, ANIM_EASES, ANIM_EFFECTS } from './animation';

const T = 1700000000000;

/** Общие значения пресетов — все поля, кроме target. */
const PRESET_BASE: PluginValues = {
  delay: 0,
  direction: 'up',
  distance: 48,
  scale: 0.6,
  rotate: -90,
  amount: 14,
  stagger: 0
};

function animPreset(
  id: string,
  label: string,
  effect: string,
  duration: number,
  ease: string,
  loop: boolean,
  extra: PluginValues = {}
): PluginPreset {
  return {
    id,
    label,
    values: { effect, duration, delay: 0, ease, loop, ...PRESET_BASE, ...extra }
  };
}

const ANIM_PARAMS: PluginParam[] = [
  {
    id: 'effect',
    label: 'Эффект',
    type: 'select',
    default: 'slide',
    options: [
      ...ANIM_EFFECTS.map((e) => ({ value: e.id, label: e.label })),
      { value: 'none', label: 'Без анимации (снять)' }
    ],
    hint: 'Тип анимации; «Без анимации» снимает её с выбранных слоёв'
  },
  {
    id: 'duration',
    label: 'Длительность',
    type: 'range',
    default: 800,
    min: 100,
    max: 6000,
    step: 50,
    unit: 'мс',
    hint: 'Один проход эффекта'
  },
  {
    id: 'delay',
    label: 'Задержка',
    type: 'range',
    default: 0,
    min: 0,
    max: 3000,
    step: 50,
    unit: 'мс',
    hint: 'Пауза перед началом'
  },
  {
    id: 'ease',
    label: 'Плавность',
    type: 'select',
    default: 'ease-out',
    options: ANIM_EASES.map((e) => ({ value: e.id, label: e.label }))
  },
  {
    id: 'loop',
    label: 'Зациклить',
    type: 'toggle',
    default: false,
    hint: 'Повторять бесконечно (иначе один проход с удержанием финала)'
  },
  {
    id: 'direction',
    label: 'Направление',
    type: 'select',
    default: 'up',
    options: ANIM_DIRS.map((d) => ({ value: d.id, label: d.label })),
    dependsOn: { id: 'effect', in: ['slide', 'reveal', 'cascade'] },
    hint: 'Сторона, откуда появляется объект'
  },
  {
    id: 'distance',
    label: 'Сдвиг',
    type: 'range',
    default: 48,
    min: 0,
    max: 400,
    step: 4,
    unit: 'px',
    dependsOn: { id: 'effect', in: ['slide', 'cascade'] }
  },
  {
    id: 'scale',
    label: 'Масштаб',
    type: 'range',
    default: 0.6,
    min: 0.1,
    max: 2,
    step: 0.05,
    unit: '×',
    dependsOn: { id: 'effect', in: ['zoom', 'pop', 'pulse'] },
    hint: 'zoom/pop — стартовый масштаб, pulse — пиковый'
  },
  {
    id: 'rotate',
    label: 'Угол',
    type: 'range',
    default: -90,
    min: -360,
    max: 360,
    step: 5,
    unit: '°',
    dependsOn: { id: 'effect', in: ['rotate'] },
    hint: 'Стартовый угол поворота'
  },
  {
    id: 'amount',
    label: 'Амплитуда',
    type: 'range',
    default: 14,
    min: 1,
    max: 120,
    step: 1,
    unit: 'px',
    dependsOn: { id: 'effect', in: ['float', 'shake'] },
    hint: 'Размах колебания'
  },
  {
    id: 'stagger',
    label: 'Каскад',
    type: 'range',
    default: 0,
    min: 0,
    max: 600,
    step: 20,
    unit: 'мс',
    hint: 'Пауза между объектами (и детьми группы для cascade)'
  },
  {
    id: 'target',
    label: 'К каким объектам',
    type: 'select',
    default: 'auto',
    options: [
      { value: 'auto', label: 'Выбранные, иначе все' },
      { value: 'selected', label: 'Только выбранные' },
      { value: 'all', label: 'Все объекты на доске' }
    ],
    hint: 'Без выделения «auto» анимирует все верхние объекты'
  }
];

/** Встроенный плагин векторной анимации: один шаг-генератор kind: 'anim'. */
export const ANIM_PLUGINS: Plugin[] = [
  {
    id: 'plug_anim',
    name: 'Векторная анимация',
    description:
      'Оживляет слои доски векторными анимациями: появление, выезд, масштаб, поворот, пружина, пульс, парение, вращение, дрожь, рисование контура, раскрытие, печатная машинка, каскад. Анимация хранится в узле (поле anim) и экспортируется в анимированные SVG и HTML.',
    when: 'анимировать слой, анимация, движение, появление, выезд, пульс, вращение, рисование контура, typewriter, GIF-подобная анимация, оживить макет',
    icon: { kind: 'emoji', value: '✨' },
    params: ANIM_PARAMS,
    presets: [
      animPreset('fade', 'Появление', 'fade', 700, 'ease-out', false),
      animPreset('slide', 'Выезд', 'slide', 800, 'ease-out', false),
      animPreset('zoom', 'Масштаб', 'zoom', 800, 'back', false),
      animPreset('rotate', 'Поворот', 'rotate', 900, 'back', false),
      animPreset('pop', 'Пружина', 'pop', 700, 'back', false, { scale: 0.4 }),
      animPreset('pulse', 'Пульс', 'pulse', 1200, 'ease-in-out', true, { scale: 1.08 }),
      animPreset('float', 'Парение', 'float', 2400, 'ease-in-out', true),
      animPreset('spin', 'Вращение', 'spin', 3000, 'linear', true),
      animPreset('draw', 'Контур', 'draw', 1400, 'ease-in-out', false),
      animPreset('reveal', 'Раскрытие', 'reveal', 900, 'ease-out', false, { direction: 'right' }),
      animPreset('typewriter', 'Печатная машинка', 'typewriter', 1200, 'linear', false),
      animPreset('cascade', 'Каскад', 'cascade', 900, 'ease-out', false, { distance: 32, stagger: 120 })
    ],
    ops: [
      {
        op: 'generate',
        kind: 'anim',
        effect: '{{effect}}',
        duration: '{{duration}}',
        delay: '{{delay}}',
        ease: '{{ease}}',
        loop: '{{loop}}',
        direction: '{{direction}}',
        distance: '{{distance}}',
        scale: '{{scale}}',
        rotate: '{{rotate}}',
        amount: '{{amount}}',
        stagger: '{{stagger}}',
        target: '{{target}}'
      }
    ],
    finish: 'Проверь анимацию в студии «Анимация»: воспроизведи и при необходимости поменяй эффект или длительность.',
    tags: ['анимация', 'движение', 'вектор', 'генератор'],
    author: 'builtin',
    version: 1,
    changelog: [],
    createdAt: T,
    updatedAt: T,
    sheetHint:
      'Анимация ставится на выделенные объекты (или на все, если ничего не выбрано). Смотреть и настраивать — в студии «Анимация».'
  }
];
