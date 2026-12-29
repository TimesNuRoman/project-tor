import type { Plugin } from './plugins';

const T = 1700000000000;

/** Встроенные плагины-генераторы: шрифтовые стили и декоративные рамки. */
export const GEN_PLUGINS: Plugin[] = [
  {
    id: 'plug_font_gen',
    name: 'Генератор креативных шрифтов',
    description:
      'Подбирает выразительный шрифтовой стиль для текста: Unbounded, Oswald, Pacifico, Lobster, Press Start 2P, Playfair Display, Yeseva One, Russo One. Меняет шрифт, регистр, трекинг, интерлиньяж, цвет под фон и свечение. Если текста на доске нет — добавляет пример заголовка.',
    when: 'креативный шрифт, красиво оформить заголовок, типографика, сменить шрифт, постерный текст, неон, ретро, пиксель, премиум',
    icon: { kind: 'emoji', value: '🔤' },
    params: [
      {
        id: 'preset',
        label: 'Шрифтовой характер',
        type: 'select',
        default: 'auto',
        options: [
          { value: 'auto', label: 'Авто (случайный)' },
          { value: 'neon', label: 'Неон' },
          { value: 'poster', label: 'Плакат' },
          { value: 'script', label: 'Скрипт' },
          { value: 'lobster', label: 'Ретро-скрипт' },
          { value: 'pixel', label: 'Пиксель' },
          { value: 'serif', label: 'Гравюра' },
          { value: 'premium', label: 'Премиум' },
          { value: 'tech', label: 'Техно' }
        ],
        hint: 'Гарнитура, насыщенность, регистр и интерлиньяж берутся из характера'
      },
      {
        id: 'text',
        label: 'Текст примера',
        type: 'text',
        default: '',
        placeholder: 'Заголовок',
        hint: 'Только если на доске нет текста — для создаваемого заголовка'
      },
      {
        id: 'text_case',
        label: 'Регистр',
        type: 'select',
        default: 'keep',
        options: [
          { value: 'keep', label: 'как в пресете' },
          { value: 'upper', label: 'ВЕРХНИЙ РЕГИСТР' },
          { value: 'asis', label: 'как набрано' }
        ],
        hint: 'Верхний регистр — прописные в поле uppercase, как в Unbounded и Oswald'
      },
      {
        id: 'tracking',
        label: 'Трекинг',
        type: 'range',
        default: 1,
        min: 0,
        max: 2,
        step: 0.1,
        unit: '×',
        hint: 'Множитель к трекингу пресета: 0 — убрать, 1 — как в пресете, 2 — вдвое шире'
      },
      {
        id: 'scale',
        label: 'Масштаб кегля',
        type: 'range',
        default: 1,
        min: 0.5,
        max: 2,
        step: 0.05,
        unit: '×',
        hint: 'Умножает кегль текста; считается от базового размера, поэтому не накапливается'
      },
      {
        id: 'color',
        label: 'Цвет текста',
        type: 'color',
        default: '',
        placeholder: '#EDE82B',
        hint: 'Пусто — цвет подбирается по фону (тёмный на светлом, светлый на тёмном)'
      },
      {
        id: 'glow',
        label: 'Свечение',
        type: 'select',
        default: 'auto',
        options: [
          { value: 'auto', label: 'как в пресете' },
          { value: 'on', label: 'включить' },
          { value: 'off', label: 'выключить' }
        ],
        hint: 'Свечение задаётся тенью drop-shadow; у характера «Неон» включено по умолчанию'
      }
    ],
    presets: [
      {
        id: 'neon',
        label: 'Неон',
        values: { preset: 'neon', text_case: 'keep', tracking: 1, scale: 1, color: '', glow: 'auto' }
      },
      { id: 'poster', label: 'Плакат', values: { preset: 'poster', scale: 1.15, tracking: 1, glow: 'auto' } },
      { id: 'script', label: 'Скрипт', values: { preset: 'script', scale: 1.1, text_case: 'keep' } },
      { id: 'premium', label: 'Премиум', values: { preset: 'premium', tracking: 1.2, text_case: 'upper' } },
      { id: 'pixel', label: 'Пиксель', values: { preset: 'pixel', scale: 0.75, tracking: 1 } }
    ],
    ops: [
      {
        op: 'generate',
        kind: 'fonts',
        preset: '{{preset}}',
        text: '{{text}}',
        textCase: '{{text_case}}',
        tracking: '{{tracking}}',
        scale: '{{scale}}',
        color: '{{color}}',
        glow: '{{glow}}'
      }
    ],
    finish: 'Скажи, какой пресет выбран, и предложи другой: neon, poster, script, lobster, pixel, serif, premium, tech.',
    tags: ['текст', 'шрифт', 'типографика', 'генератор'],
    author: 'builtin',
    version: 1,
    changelog: [],
    createdAt: T,
    updatedAt: T
  },
  {
    id: 'plug_frame_gen',
    name: 'Генератор рамок',
    description:
      'Оборачивает выделение или весь макет декоративной рамкой: паспарту, поларойд, угловые линии, тонкая или двойная рамка, билет, карточка, неон, жирный акцент. Рамка встаёт позади содержимого, на пустой доске создаёт демо-область «Ваш кадр».',
    when: 'рамка вокруг фото, обводка, паспарту, поларойд, оформить карточку, декоративная рамка, заборчик, border',
    icon: { kind: 'emoji', value: '🖼️' },
    params: [
      {
        id: 'preset',
        label: 'Пресет рамки',
        type: 'select',
        default: 'auto',
        options: [
          { value: 'auto', label: 'Авто (случайный)' },
          { value: 'passepartout', label: 'Паспарту' },
          { value: 'polaroid', label: 'Поларойд' },
          { value: 'corners', label: 'Уголки' },
          { value: 'thin', label: 'Тонкая линия' },
          { value: 'double', label: 'Двойная рамка' },
          { value: 'ticket', label: 'Билет' },
          { value: 'card', label: 'Карточка' },
          { value: 'neon', label: 'Неон' },
          { value: 'offset', label: 'Жирный акцент' }
        ],
        hint: 'Характер рамки: линии, подложка, тень'
      },
      {
        id: 'padding',
        label: 'Отступ от объекта',
        type: 'range',
        default: 0,
        min: 0,
        max: 120,
        step: 4,
        unit: 'px',
        hint: '0 — отступ, заданный пресетом; больше 0 — одинаковый для любого пресета'
      },
      {
        id: 'stroke',
        label: 'Толщина линий',
        type: 'range',
        default: 0,
        min: 0,
        max: 10,
        step: 0.5,
        unit: 'px',
        hint: '0 — толщина пресета; тонкие внутренние линии пересчитываются от основной'
      },
      {
        id: 'color',
        label: 'Цвет линий',
        type: 'color',
        default: '',
        placeholder: '#14161A',
        hint: 'Пусто — чернила пресета (#14161A, у «Неона» — #1BA1E2); у «Неона» задаёт и цвет свечения'
      },
      {
        id: 'backing',
        label: 'Подложка',
        type: 'select',
        default: 'auto',
        options: [
          { value: 'auto', label: 'как в пресете' },
          { value: 'white', label: 'белая' },
          { value: 'dark', label: 'тёмная #14161A' },
          { value: 'accent', label: 'жёлтая #EDE82B' },
          { value: 'none', label: 'без подложки' }
        ],
        hint: 'Фон позади объекта и линий. Для контурных пресетов добавляет подложку, для «Поларойда» и «Карточки» меняет цвет'
      },
      {
        id: 'radius',
        label: 'Скругление углов',
        type: 'range',
        default: 0,
        min: 0,
        max: 48,
        step: 2,
        unit: 'px',
        hint: '0 — скругление пресета; действует на прямоугольные элементы рамки'
      },
      {
        id: 'label',
        label: 'Подпись под фото',
        type: 'text',
        default: '',
        placeholder: 'подпись',
        hint: 'Только для пресета «Поларойд»; пусто — текст «подпись»'
      }
    ],
    presets: [
      {
        id: 'polaroid',
        label: 'Поларойд',
        values: { preset: 'polaroid', padding: 18, backing: 'auto', label: '' }
      },
      {
        id: 'card',
        label: 'Карточка',
        values: { preset: 'card', padding: 32, backing: 'white', radius: 24 }
      },
      {
        id: 'passepartout',
        label: 'Паспарту',
        values: { preset: 'passepartout', padding: 48, backing: 'white' }
      },
      {
        id: 'corners',
        label: 'Уголки',
        values: { preset: 'corners', padding: 28, stroke: 3 }
      },
      {
        id: 'offset',
        label: 'Жирный акцент',
        values: { preset: 'offset', padding: 20, backing: 'accent', stroke: 2 }
      }
    ],
    ops: [
      {
        op: 'generate',
        kind: 'frames',
        preset: '{{preset}}',
        padding: '{{padding}}',
        stroke: '{{stroke}}',
        color: '{{color}}',
        backing: '{{backing}}',
        radius: '{{radius}}',
        label: '{{label}}'
      }
    ],
    finish: 'Если рамка не подошла — подбери другой пресет: passepartout, polaroid, corners, thin, double, ticket, card, neon, offset.',
    tags: ['рамка', 'обводка', 'оформление', 'генератор'],
    author: 'builtin',
    version: 1,
    changelog: [],
    createdAt: T,
    updatedAt: T
  }
];
