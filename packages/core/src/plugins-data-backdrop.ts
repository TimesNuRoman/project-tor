import type { Plugin, PluginParam, PluginPreset, PluginValues } from './plugins';
import { BACKDROP_STYLES, BACKDROP_SCHEMES, BACKDROP_FORMATS, BACKDROP_PHOTOS } from './backdrops';

const T = 1700000000000;

function bdPresetValues(style: string, scheme: string, format: string, photo = 'auto'): PluginValues {
  return { style, scheme, format, photo, accent: '' };
}

const BACKDROP_PARAMS: PluginParam[] = [
  {
    id: 'style',
    label: 'Стиль подложки',
    type: 'select',
    default: 'plate',
    options: BACKDROP_STYLES.map((s) => ({ value: s.id, label: s.label })),
    hint: 'Как фото ложится на основу: плашка, капсула, круг, паспарту, сплит, пятно, точки, угол, стопка, лента, под углом или контур'
  },
  {
    id: 'scheme',
    label: 'Цветовая схема',
    type: 'select',
    default: 'lemon',
    options: BACKDROP_SCHEMES.map((s) => ({ value: s.id, label: s.label })),
    hint: 'Палитра подложки: фон, поверхность, акцент и линии'
  },
  {
    id: 'format',
    label: 'Формат',
    type: 'select',
    default: 'card',
    options: BACKDROP_FORMATS.map((f) => ({ value: f.id, label: f.label + ' — ' + f.w + '×' + f.h })),
    hint: 'Размер подложки под блок сайта: широкий, квадрат, карточка, портрет или сторис'
  },
  {
    id: 'photo',
    label: 'Фото',
    type: 'select',
    default: 'auto',
    options: [{ value: 'auto', label: 'Авто для этого стиля' }, ...BACKDROP_PHOTOS.map((p) => ({ value: p.id, label: p.label }))],
    hint: 'Фото из каталога; можно указать image-узел с доски через id'
  },
  {
    id: 'accent',
    label: 'Акцентный цвет',
    type: 'color',
    default: '',
    placeholder: '#EDE82B',
    hint: 'Пусто — акцент из цветовой схемы'
  }
];

const BACKDROP_PRESETS: PluginPreset[] = [
  { id: 'plate_clay', label: 'Плашка — терракота', values: bdPresetValues('plate', 'clay', 'card', 'product') },
  { id: 'capsule_mint', label: 'Капсула — мята', values: bdPresetValues('capsule', 'mint', 'wide', 'portrait') },
  { id: 'circle_violet', label: 'Круг — фиолет', values: bdPresetValues('circle', 'violet', 'square', 'portrait2') },
  { id: 'frame_sand', label: 'Паспарту — песок', values: bdPresetValues('frame', 'sand', 'card', 'landscape') },
  { id: 'split_sky', label: 'Сплит — небо', values: bdPresetValues('split', 'sky', 'wide', 'interior') },
  { id: 'blob_coral', label: 'Пятно — коралл', values: bdPresetValues('blob', 'coral', 'square', 'coffee') },
  { id: 'dots_olive', label: 'Точки — олива', values: bdPresetValues('dots', 'olive', 'landscape', 'arch') },
  { id: 'corner_steel', label: 'Угол — сталь', values: bdPresetValues('corner', 'steel', 'wide', 'headphones') },
  { id: 'stack_sunset', label: 'Стопка — закат', values: bdPresetValues('stack', 'sunset', 'card', 'interior2') },
  { id: 'ribbon_lagoon', label: 'Лента — лагуна', values: bdPresetValues('ribbon', 'lagoon', 'wide', 'food') },
  { id: 'tilt_berry', label: 'Под углом — ягода', values: bdPresetValues('tilt', 'berry', 'portrait', 'city') },
  { id: 'outline_midnight', label: 'Контур — ночь', values: bdPresetValues('outline', 'midnight', 'card', 'tech') }
];

const DESC =
  'Декоративные подложки под фото для блоков сайта: 12 стилей (плашка, капсула, круг, паспарту, сплит, пятно, точки, угол, стопка, лента, под углом, контур) × 14 цветовых схем × 6 форматов. Фото из каталога или с доски, свой акцент, применение рамкой на доску, экспорт в HTML и SVG.';

/** Встроенный плагин «Подложки для фото»: один шаг-генератор kind: 'backdrop'. */
export const BACKDROP_PLUGINS: Plugin[] = [
  {
    id: 'plug_backdrop',
    name: 'Подложки для фото',
    description: DESC,
    when:
      'подложка под фото, фон под фото, декоративная рамка для фото, плашка под фото на сайте, паспарту, карточка товара, обложка, бэкграунд для фотографии, блок с фото',
    icon: { kind: 'emoji', value: '🖼️' },
    params: BACKDROP_PARAMS,
    presets: BACKDROP_PRESETS,
    ops: [
      {
        op: 'generate',
        kind: 'backdrop',
        style: '{{style}}',
        scheme: '{{scheme}}',
        format: '{{format}}',
        photo: '{{photo}}',
        accent: '{{accent}}'
      }
    ],
    finish:
      'Открой окно «Подложки для фото» в Библиотеке → Плагины: выбери стиль, схему и формат, подбери фото и акцент и нажми «Применить на доску».',
    tags: ['подложка', 'фон', 'фото', 'рамка', 'карточка', 'генератор', 'декор'],
    author: 'builtin',
    version: 1,
    changelog: [],
    createdAt: T,
    updatedAt: T,
    sheetHint:
      '168 вариантов подложек: 12 стилей × 14 схем и 6 форматов. Окно со студией, живым превью и экспортом — в Библиотеке → Плагины → «Подложки для фото».'
  }
];
