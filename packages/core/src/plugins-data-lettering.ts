import type { Plugin, PluginParam, PluginPreset, PluginValues } from './plugins';
import { LETTERING_PAINTS, LETTERING_PARTS, LETTERING_DECORS, LETTERING_PHOTOS } from './lettering';

const T = 1700000000000;

function ltPresetValues(
  paint: string,
  color: string,
  part: string,
  partColor: string,
  decor: string,
  photo = 'auto',
  decorScale = 1,
  seed = 1
): PluginValues {
  return { paint, color, part, partColor, partText: '', photo, decor, decorColor: '', decorScale, seed, text: '' };
}

const LETTERING_PARAMS: PluginParam[] = [
  {
    id: 'paint',
    label: 'Окрашивание',
    type: 'select',
    default: 'part',
    options: LETTERING_PAINTS.map((p) => ({ value: p.id, label: p.label })),
    hint: 'Вся надпись одним цветом, часть (слово или половина) другим цветом или буквы окрашиваются фотографией'
  },
  {
    id: 'color',
    label: 'Основной цвет',
    type: 'color',
    default: '',
    placeholder: '#FFFFFF',
    hint: 'Пусто — цвет надписи остаётся прежним'
  },
  {
    id: 'part',
    label: 'Что выделить',
    type: 'select',
    default: 'last',
    options: LETTERING_PARTS.map((p) => ({ value: p.id, label: p.label })),
    hint: 'Какое слово или доля надписи получат другой цвет',
    dependsOn: { id: 'paint', in: ['part'] }
  },
  {
    id: 'partColor',
    label: 'Цвет выделения',
    type: 'color',
    default: '#FFB020',
    hint: 'Цвет выделенного слова или половины'
  },
  {
    id: 'partText',
    label: 'Своё слово',
    type: 'text',
    default: '',
    placeholder: 'например: праздником',
    maxLength: 60,
    hint: 'Для правила «Своё слово»: какая часть надписи выделяется цветом',
    dependsOn: { id: 'part', in: ['custom'] }
  },
  {
    id: 'photo',
    label: 'Фото для букв',
    type: 'select',
    default: 'auto',
    options: [{ value: 'auto', label: 'Авто (горы)' }, ...LETTERING_PHOTOS.map((p) => ({ value: p.id, label: p.label }))],
    hint: 'Фотография из каталога или картинка с доски по id',
    dependsOn: { id: 'paint', in: ['photo'] }
  },
  {
    id: 'decor',
    label: 'Праздничный декор',
    type: 'select',
    default: 'stars',
    options: LETTERING_DECORS.map((d) => ({ value: d.id, label: d.label })),
    hint: 'Векторные элементы вокруг надписи: снежинки, звёзды, искры, сердечки, конфетти или гирлянда'
  },
  {
    id: 'decorColor',
    label: 'Цвет декора',
    type: 'color',
    default: '',
    placeholder: '#FFD24A',
    hint: 'Пусто — цвет декора из каталога'
  },
  {
    id: 'decorScale',
    label: 'Размер декора',
    type: 'range',
    default: 1,
    min: 0.5,
    max: 2.5,
    step: 0.05,
    unit: '×',
    hint: 'Масштаб праздничных элементов вокруг надписи'
  },
  {
    id: 'seed',
    label: 'Раскладка декора',
    type: 'range',
    default: 1,
    min: 1,
    max: 24,
    step: 1,
    hint: 'Номер варианта раскладки декора — один и тот же всегда даёт одинаковые элементы'
  },
  {
    id: 'text',
    label: 'Текст новой надписи',
    type: 'text',
    default: '',
    placeholder: 'С праздником!',
    maxLength: 80,
    hint: 'Если на доске нет надписи — плагин создаст её с этим текстом'
  }
];

const LETTERING_PRESETS: PluginPreset[] = [
  { id: 'part_gold', label: 'Последнее слово — золото', values: ltPresetValues('part', '', 'last', '#FFB020', 'stars') },
  { id: 'part_sky', label: 'Первое слово — небо', values: ltPresetValues('part', '', 'first', '#4CC9F0', 'none') },
  { id: 'part_half', label: 'Половина — коралл', values: ltPresetValues('part', '', 'half', '#FF5A5F', 'none') },
  { id: 'solid_red', label: 'Однотонный — красный', values: ltPresetValues('color', '#FF5A5F', 'last', '#FFB020', 'none') },
  { id: 'photo_mountains', label: 'Буквы в горах', values: ltPresetValues('photo', '', 'last', '#FFB020', 'none', 'mountains') },
  { id: 'photo_city', label: 'Буквы в городе', values: ltPresetValues('photo', '', 'last', '#FFB020', 'none', 'city') },
  { id: 'snow', label: 'Новый год — снежинки', values: ltPresetValues('part', '', 'last', '#4CC9F0', 'snow', 'auto', 1, 3) },
  { id: 'stars', label: 'Праздник — звёзды', values: ltPresetValues('part', '', 'last', '#FFD24A', 'stars', 'auto', 1.1, 2) },
  { id: 'spark', label: 'Премьера — искры', values: ltPresetValues('color', '#FFE28A', 'last', '#FFB020', 'spark', 'auto', 1, 4) },
  { id: 'hearts', label: '14 февраля — сердечки', values: ltPresetValues('part', '', 'last', '#FF4D6D', 'hearts', 'auto', 1.1, 5) },
  { id: 'confetti', label: 'День рождения — конфетти', values: ltPresetValues('color', '#FFFFFF', 'last', '#FFB020', 'confetti', 'auto', 1.1, 6) },
  { id: 'lights', label: 'Гирлянда', values: ltPresetValues('part', '', 'last', '#FFD24A', 'lights', 'auto', 1, 7) }
];

const DESC =
  'Кастомизация шрифта и надписей: окрашивание части надписи (слово, половина или своё слово) другим цветом, окрашивание букв фотографией и праздничные элементы вокруг надписи — снежинки, звёзды, искры, сердечки, конфетти, гирлянда. Живое превью, применение к тексту на доске, экспорт в HTML и SVG.';

/** Встроенный плагин «Кастомизация шрифта»: один шаг-генератор kind: 'lettering'. */
export const LETTERING_PLUGINS: Plugin[] = [
  {
    id: 'plug_lettering',
    name: 'Кастомизация шрифта',
    description: DESC,
    when:
      'покрасить часть слова, выделить слово цветом, окрасить буквы фото, залить текст картинкой, снежинки к надписи, звёзды вокруг заголовка, сердечки, конфетти, гирлянда, праздничное оформление текста, новый год, день рождения, 14 февраля',
    icon: { kind: 'emoji', value: '✨' },
    params: LETTERING_PARAMS,
    presets: LETTERING_PRESETS,
    ops: [
      {
        op: 'generate',
        kind: 'lettering',
        paint: '{{paint}}',
        color: '{{color}}',
        part: '{{part}}',
        partColor: '{{partColor}}',
        partText: '{{partText}}',
        photo: '{{photo}}',
        decor: '{{decor}}',
        decorColor: '{{decorColor}}',
        decorScale: '{{decorScale}}',
        seed: '{{seed}}',
        text: '{{text}}'
      }
    ],
    finish:
      'Открой окно «Кастомизация шрифта» в Библиотеке → Плагины: выбери надпись на доске, окрашивание и декор и нажми «Применить на доску».',
    tags: ['шрифт', 'текст', 'надпись', 'цвет', 'фото', 'декор', 'праздник', 'генератор'],
    author: 'builtin',
    version: 1,
    changelog: [],
    createdAt: T,
    updatedAt: T,
    sheetHint:
      'Окрашивание части надписи, фото в буквах и 6 видов праздничного декора. Окно со студией, живым превью и экспортом — в Библиотеке → Плагины → «Кастомизация шрифта».'
  }
];
