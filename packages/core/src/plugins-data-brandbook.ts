import type { Plugin, PluginParam, PluginPreset, PluginValues } from './plugins';
import { BRAND_FONT_OPTIONS, BRAND_FORMATS, BRAND_STYLES } from './brandbook';

const T = 1700000000000;

/** Общие значения пресетов — всё, кроме названия, слогана и логотипа. */
function brandPresetValues(style: string): PluginValues {
  return {
    style,
    format: 'a4',
    color_primary: '',
    color_accent: '',
    color_bg: '',
    color_surface: '',
    color_text: '',
    color_muted: '',
    color_line: '',
    font_heading: 'auto',
    font_body: 'auto',
    parts_logo: true,
    parts_colors: true,
    parts_type: true,
    parts_space: true,
    parts_components: true,
    parts_rules: true
  };
}

const BRAND_PARAMS: PluginParam[] = [
  {
    id: 'brand',
    label: 'Название бренда',
    type: 'text',
    default: '',
    placeholder: 'Название бренда',
    hint: 'Пусто — возьмётся название сайта из CMS или «Бренд»'
  },
  {
    id: 'tagline',
    label: 'Слоган',
    type: 'text',
    default: '',
    placeholder: 'Слоган или короткое позиционирование',
    hint: 'Попадёт на обложку под названием'
  },
  {
    id: 'style',
    label: 'Стиль',
    type: 'select',
    default: 'minimal',
    options: BRAND_STYLES.map((s) => ({ value: s.id, label: s.label })),
    hint: 'Цвета и шрифты стиля; можно переопределить ниже'
  },
  {
    id: 'format',
    label: 'Формат страниц',
    type: 'select',
    default: 'a4',
    options: BRAND_FORMATS.map((f) => ({ value: f.id, label: f.label })),
    hint: 'Размер листов бренд-бука'
  },
  {
    id: 'color_primary',
    label: 'Основной цвет',
    type: 'color',
    default: '',
    placeholder: '#111111',
    hint: 'Пусто — цвет из стиля'
  },
  {
    id: 'color_accent',
    label: 'Дополнительный цвет',
    type: 'color',
    default: '',
    placeholder: '#E4572E',
    hint: 'Пусто — цвет из стиля'
  },
  {
    id: 'color_bg',
    label: 'Фон',
    type: 'color',
    default: '',
    placeholder: '#FFFFFF',
    hint: 'Пусто — цвет из стиля'
  },
  {
    id: 'color_surface',
    label: 'Поверхность',
    type: 'color',
    default: '',
    placeholder: '#F5F5F7',
    hint: 'Пусто — цвет из стиля'
  },
  {
    id: 'color_text',
    label: 'Текст',
    type: 'color',
    default: '',
    placeholder: '#111111',
    hint: 'Пусто — цвет из стиля'
  },
  {
    id: 'color_muted',
    label: 'Вторичный текст',
    type: 'color',
    default: '',
    placeholder: '#6B6B76',
    hint: 'Пусто — цвет из стиля'
  },
  {
    id: 'color_line',
    label: 'Линии',
    type: 'color',
    default: '',
    placeholder: '#E6E6EA',
    hint: 'Пусто — цвет из стиля'
  },
  {
    id: 'font_heading',
    label: 'Заголовочный шрифт',
    type: 'select',
    default: 'auto',
    options: [{ value: 'auto', label: 'Из стиля' }, ...BRAND_FONT_OPTIONS.heading.map((f) => ({ value: f.css, label: f.label }))]
  },
  {
    id: 'font_body',
    label: 'Текстовый шрифт',
    type: 'select',
    default: 'auto',
    options: [{ value: 'auto', label: 'Из стиля' }, ...BRAND_FONT_OPTIONS.body.map((f) => ({ value: f.css, label: f.label }))]
  },
  {
    id: 'logo',
    label: 'Логотип',
    type: 'select',
    default: 'auto',
    options: [
      { value: 'auto', label: 'Выделенный объект, иначе монограмма' },
      { value: 'none', label: 'Без логотипа — только название' }
    ],
    hint: 'Выделенные на доске объекты попадают на обложку и страницу логотипа'
  },
  {
    id: 'parts_logo',
    label: 'Страница «Логотип и знак»',
    type: 'toggle',
    default: true
  },
  {
    id: 'parts_colors',
    label: 'Страница «Палитра»',
    type: 'toggle',
    default: true
  },
  {
    id: 'parts_type',
    label: 'Страница «Типографика»',
    type: 'toggle',
    default: true
  },
  {
    id: 'parts_space',
    label: 'Страница «Сетка и отступы»',
    type: 'toggle',
    default: true
  },
  {
    id: 'parts_components',
    label: 'Страница «Компоненты»',
    type: 'toggle',
    default: true
  },
  {
    id: 'parts_rules',
    label: 'Страница «Правила и тон»',
    type: 'toggle',
    default: true
  }
];

const BRAND_PRESETS: PluginPreset[] = [
  { id: 'minimal', label: 'Минимализм', values: brandPresetValues('minimal') },
  { id: 'dark', label: 'Тёмный премиум', values: brandPresetValues('dark') },
  { id: 'tech', label: 'Техно', values: brandPresetValues('tech') },
  { id: 'editorial', label: 'Редакционный', values: brandPresetValues('editorial') },
  { id: 'bright', label: 'Яркий', values: brandPresetValues('bright') }
];

/** Встроенный плагин «Бренд-бук»: один шаг-генератор kind: 'brandbook'. */
export const BRANDBOOK_PLUGINS: Plugin[] = [
  {
    id: 'plug_brandbook',
    name: 'Бренд-бук',
    description:
      'Собирает готовый бренд-бук отдельными листами: обложка, логотип и охранное поле, палитра, типографика, сетка и отступы, компоненты, правила и тон. Цвета и шрифты берутся из стиля, дизайн-кода или доски; выделенный логотип попадает на страницы. Экспорт — автономный HTML для печати.',
    when: 'бренд-бук, гайдлайн, фирменный стиль, палитра и шрифты, логотип, правила бренда, брендбук для клиента, презентация стиля',
    icon: { kind: 'emoji', value: '📘' },
    params: BRAND_PARAMS,
    presets: BRAND_PRESETS,
    ops: [
      {
        op: 'generate',
        kind: 'brandbook',
        brand: '{{brand}}',
        tagline: '{{tagline}}',
        style: '{{style}}',
        format: '{{format}}',
        color_primary: '{{color_primary}}',
        color_accent: '{{color_accent}}',
        color_bg: '{{color_bg}}',
        color_surface: '{{color_surface}}',
        color_text: '{{color_text}}',
        color_muted: '{{color_muted}}',
        color_line: '{{color_line}}',
        font_heading: '{{font_heading}}',
        font_body: '{{font_body}}',
        logo: '{{logo}}',
        parts_logo: '{{parts_logo}}',
        parts_colors: '{{parts_colors}}',
        parts_type: '{{parts_type}}',
        parts_space: '{{parts_space}}',
        parts_components: '{{parts_components}}',
        parts_rules: '{{parts_rules}}'
      }
    ],
    finish: 'Открой окно «Бренд-бук»: настрой палитру и шрифты, при необходимости выдели логотип на доске и скачай HTML для печати.',
    tags: ['бренд-бук', 'брендбук', 'стиль', 'гайдлайн', 'генератор'],
    author: 'builtin',
    version: 1,
    changelog: [],
    createdAt: T,
    updatedAt: T,
    sheetHint:
      'Бренд-бук создаётся отдельными листами (обложка + выбранные разделы). Окно с превью, палитрой и экспортом — в Библиотеке → Плагины → «Бренд-бук».'
  }
];
