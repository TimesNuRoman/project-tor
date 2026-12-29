import type { Plugin, PluginParam, PluginPreset, PluginValues } from './plugins';
import { COMP_LAYOUTS } from './comp-types';
import { COMP_REFERENCES } from './comp-references';
import { COMP_PHOTOS } from './composition';

const T = 1700000000000;

/** Общие значения пресетов: тексты и фото пустые — подставятся дефолты типа и референса. */
function compPresetValues(layout: string, reference: string): PluginValues {
  return {
    layout,
    reference,
    brand: '',
    title: '',
    subtitle: '',
    cta: '',
    photo: 'auto',
    accent: ''
  };
}

const COMP_PARAMS: PluginParam[] = [
  {
    id: 'layout',
    label: 'Тип композиции',
    type: 'select',
    default: 'hero',
    options: COMP_LAYOUTS.map((l) => ({ value: l.id, label: l.label })),
    hint: 'Каркас макета: первый экран, сплит, каталог, портфолио, тарифы, о компании, приложение или постер'
  },
  {
    id: 'reference',
    label: 'Референс',
    type: 'select',
    default: 'apple',
    options: COMP_REFERENCES.map((r) => ({ value: r.id, label: r.brand + ' — ' + r.label })),
    hint: 'Стиль по мотивам сайта бренда: палитра, шрифты, форма кнопок, плотность'
  },
  {
    id: 'brand',
    label: 'Название бренда',
    type: 'text',
    default: '',
    placeholder: 'НОРД',
    hint: 'Попадёт в шапку и подписи; пусто — «НОРД»'
  },
  {
    id: 'title',
    label: 'Заголовок',
    type: 'text',
    default: '',
    placeholder: 'Пусто — заголовок для выбранного типа',
    hint: 'Можно переносить строки символом \\n; пусто — подставим осмысленный заголовок типа'
  },
  {
    id: 'subtitle',
    label: 'Подзаголовок',
    type: 'text',
    default: '',
    placeholder: 'Короткое пояснение под заголовком'
  },
  {
    id: 'cta',
    label: 'Кнопка',
    type: 'text',
    default: '',
    placeholder: 'Оставить заявку',
    hint: 'Текст основной кнопки'
  },
  {
    id: 'photo',
    label: 'Фото',
    type: 'select',
    default: 'auto',
    options: [{ value: 'auto', label: 'Авто для этого типа' }, ...COMP_PHOTOS.map((p) => ({ value: p.id, label: p.label }))],
    hint: 'Для референсов с типом медиа «фото»'
  },
  {
    id: 'accent',
    label: 'Акцентный цвет',
    type: 'color',
    default: '',
    placeholder: '#EDE82B',
    hint: 'Пусто — акцент из референса'
  }
];

const COMP_PRESETS: PluginPreset[] = [
  { id: 'apple_hero', label: 'Первый экран — Apple', values: compPresetValues('hero', 'apple') },
  { id: 'netflix_hero', label: 'Кинокадр — Netflix', values: compPresetValues('hero', 'netflix') },
  { id: 'github_hero', label: 'Тёмный экран — GitHub', values: compPresetValues('hero', 'github') },
  { id: 'stripe_split', label: 'Сплит — Stripe', values: compPresetValues('split', 'stripe') },
  { id: 'slack_split', label: 'Сплит — Slack', values: compPresetValues('split', 'slack') },
  { id: 'airbnb_catalog', label: 'Каталог — Airbnb', values: compPresetValues('catalog', 'airbnb') },
  { id: 'dribbble_portfolio', label: 'Портфолио — Dribbble', values: compPresetValues('portfolio', 'dribbble') },
  { id: 'vercel_pricing', label: 'Тарифы — Vercel', values: compPresetValues('pricing', 'vercel') },
  { id: 'kinfolk_about', label: 'О компании — Kinfolk', values: compPresetValues('about', 'kinfolk') },
  { id: 'linear_app', label: 'Приложение — Linear', values: compPresetValues('app', 'linear') },
  { id: 'nike_promo', label: 'Постер — Nike', values: compPresetValues('promo', 'nike') },
  { id: 'awwwards_promo', label: 'Постер — Awwwards', values: compPresetValues('promo', 'awwwards') }
];

const DESC =
  'Готовые дизайнерские композиции по мотивам сайтов 24 брендов в 8 типах: первый экран, сплит, каталог, портфолио, тарифы, о компании, приложение и постер. Палитра, шрифты и сетка из референса; заголовки, кнопки и фото — ваши. Применяется рамкой на доску, экспорт в HTML и SVG.';

/** Встроенный плагин «Дизайнерские композиции»: один шаг-генератор kind: 'composition'. */
export const COMPOSITION_PLUGINS: Plugin[] = [
  {
    id: 'plug_composition',
    name: 'Дизайнерские композиции',
    description: DESC,
    when:
      'композиция, макет лендинга, первый экран, hero, каталог, портфолио, тарифы, о компании, промо-постер, референсы брендов, сайт как у Apple, Stripe, Linear, Nike, Netflix, Airbnb',
    icon: { kind: 'emoji', value: '🎨' },
    params: COMP_PARAMS,
    presets: COMP_PRESETS,
    ops: [
      {
        op: 'generate',
        kind: 'composition',
        layout: '{{layout}}',
        reference: '{{reference}}',
        brand: '{{brand}}',
        title: '{{title}}',
        subtitle: '{{subtitle}}',
        cta: '{{cta}}',
        photo: '{{photo}}',
        accent: '{{accent}}'
      }
    ],
    finish:
      'Открой окно «Дизайнерские композиции» в Библиотеке → Плагины: выбери тип и референс, поправь тексты и фото и нажми «Применить на доску».',
    tags: ['композиция', 'референс', 'лендинг', 'макет', 'дизайн', 'генератор', 'бренды'],
    author: 'builtin',
    version: 1,
    changelog: [],
    createdAt: T,
    updatedAt: T,
    sheetHint:
      '192 варианта композиций: 8 типов × 24 референса. Окно с галереей, живым превью и экспортом — в Библиотеке → Плагины → «Дизайнерские композиции».'
  }
];
