import type { Plugin } from './plugins';

const T = 1700000000000;
const HINT =
  'Блок встанет под существующими элементами доски (отступ 120 px); на пустой доске — в левый верхний угол. Повторное применение создаёт новый блок.';

/** Встроенные плагины-блоки: герой, карточки, грунт, пост-цитата. */
export const CONTENT_PLUGINS: Plugin[] = [
  {
    id: 'plug_hero_dark',
    name: 'Тёмный герой',
    description:
      'Первый экран с заголовком, подзаголовком и кнопкой на тёмном фоне. Выравнивание, высота экрана, фон, акцент и тексты настраиваются; длинный заголовок переносится и сдвигает остальное вниз.',
    when: 'просят обложку, первый экран, hero-блок',
    icon: { kind: 'emoji', value: '🌒' },
    ops: [
      {
        op: 'generate',
        kind: 'hero',
        title: '{{title}}',
        subtitle: '{{subtitle}}',
        cta: '{{cta}}',
        align: '{{align}}',
        accent: '{{accent}}',
        bg: '{{bg}}',
        height: '{{height}}'
      }
    ],
    params: [
      {
        id: 'title',
        label: 'Заголовок',
        type: 'text',
        default: 'Заголовок',
        hint: 'Крупная строка первого экрана; длинный заголовок переносится, остальное сдвигается вниз'
      },
      {
        id: 'subtitle',
        label: 'Подзаголовок',
        type: 'text',
        default: 'Подзаголовок в одну строку',
        hint: 'Пояснение под заголовком; пусто — без подзаголовка'
      },
      { id: 'cta', label: 'Текст кнопки', type: 'text', default: 'Начать', hint: 'Пусто — кнопка не создаётся' },
      {
        id: 'align',
        label: 'Выравнивание',
        type: 'select',
        default: 'left',
        options: [
          { value: 'left', label: 'По левому краю' },
          { value: 'center', label: 'По центру' }
        ],
        hint: 'Центр центрирует заголовок, подзаголовок и кнопку'
      },
      {
        id: 'accent',
        label: 'Цвет кнопки',
        type: 'color',
        default: '#EDE82B',
        hint: 'Заливка кнопки; текст кнопки всегда тёмный #0B0B0B'
      },
      { id: 'bg', label: 'Фон', type: 'color', default: '#0B0B0B', hint: 'Заливка фрейма' },
      {
        id: 'height',
        label: 'Высота экрана',
        type: 'select',
        default: '900',
        options: [
          { value: '720', label: 'Компактный (720)' },
          { value: '900', label: 'Стандартный (900)' },
          { value: '1080', label: 'Высокий (1080)' }
        ],
        hint: 'Фрейм 1440×высота, контент начинается на трети высоты'
      }
    ],
    presets: [
      { id: 'base', label: 'Базовый', values: { align: 'left', accent: '#EDE82B', bg: '#0B0B0B', height: '900' } },
      { id: 'center', label: 'По центру', values: { align: 'center' } },
      { id: 'tall', label: 'Высокий экран', values: { height: '1080' } },
      { id: 'graphite', label: 'Графит', values: { bg: '#14161A', align: 'left' } },
      { id: 'warm', label: 'Тёплый акцент', values: { bg: '#101114', accent: '#FF6B4A' } }
    ],
    sheetHint: HINT,
    finish: 'Замени заглушки текстом задачи и добавь фото или иллюстрацию, если нужно; проверь контраст через inspect_layout.',
    tags: ['hero', 'обложка', 'тёмный'],
    author: 'builtin',
    version: 2,
    changelog: ['2026-12-24 — настройки, пресеты, генератор блока'],
    createdAt: T,
    updatedAt: T
  },
  {
    id: 'plug_cards_row',
    name: 'Ряд карточек',
    description:
      'Секция преимуществ: заголовок и 2–5 равных карточек в ряд с акцентной полоской, заголовком и текстом. Карточки одинаковой высоты, нижние края выровнены; тема, акцент и тень настраиваются.',
    when: 'просят блок преимуществ, карточки, три колонки',
    icon: { kind: 'emoji', value: '🗂️' },
    ops: [
      {
        op: 'generate',
        kind: 'cards',
        heading: '{{heading}}',
        titles: '{{titles}}',
        body: '{{body}}',
        count: '{{count}}',
        theme: '{{theme}}',
        accent: '{{accent}}',
        elevated: '{{elevated}}'
      }
    ],
    params: [
      {
        id: 'heading',
        label: 'Заголовок секции',
        type: 'text',
        default: 'Преимущества',
        hint: 'Пусто — секция без заголовка, карточки начинаются сверху'
      },
      {
        id: 'titles',
        label: 'Названия карточек',
        type: 'text',
        default: 'Скорость; Надёжность; Поддержка',
        hint: 'До 5 штук через «;», каждая до 48 символов. Недостающие получат «Заголовок N», лишние отбрасываются'
      },
      {
        id: 'body',
        label: 'Текст карточек',
        type: 'text',
        default: 'Короткое описание преимущества',
        hint: 'До 120 символов на карточку; один текст на все карточки или свой для каждой через «;»'
      },
      {
        id: 'count',
        label: 'Карточек в ряду',
        type: 'range',
        default: 3,
        min: 2,
        max: 5,
        step: 1,
        hint: 'Ширина карточек считается от числа: (1248 − 24·(n−1)) / n'
      },
      {
        id: 'theme',
        label: 'Тема',
        type: 'select',
        default: 'light',
        options: [
          { value: 'light', label: 'Светлая' },
          { value: 'dark', label: 'Тёмная' }
        ],
        hint: 'Светлая: белый фон, тёмный текст; тёмная: #0B0B0B, белый текст'
      },
      { id: 'accent', label: 'Акцент', type: 'color', default: '#EDE82B', hint: 'Полоска 40×4 вверху карточки' },
      {
        id: 'elevated',
        label: 'Тень карточек',
        type: 'toggle',
        default: false,
        hint: 'Мягкая тень под карточками (только в светлой теме)'
      }
    ],
    presets: [
      { id: 'light', label: 'Светлая база', values: { theme: 'light', count: 3, accent: '#EDE82B', elevated: false } },
      { id: 'dark', label: 'Тёмная секция', values: { theme: 'dark', count: 3 } },
      { id: 'four', label: 'Четыре карточки', values: { count: 4, titles: 'Скорость; Надёжность; Поддержка; Цена' } },
      { id: 'two', label: 'Две крупные', values: { count: 2, titles: 'Скорость; Надёжность' } },
      { id: 'soft', label: 'Мягкие карточки', values: { elevated: true } }
    ],
    sheetHint: HINT,
    finish: 'Если нужно — добавь иконки в карточки или замени тексты; проверь выравнивание нижних краёв.',
    tags: ['карточки', 'секция', 'сетка'],
    author: 'builtin',
    version: 2,
    changelog: ['2026-12-24 — настройки, пресеты, генератор блока'],
    createdAt: T,
    updatedAt: T
  },
  {
    id: 'plug_painting_ground',
    name: 'Живописная подложка',
    description:
      'Градиентный грунт под живопись: свет из выбранного угла, размытые пятна трёх планов и опциональная текстура (холст или патина). Формат, палитра, сила тени и размытие настраиваются.',
    when: 'рисуют картину, нужен фон под мазки, грунт света',
    icon: { kind: 'emoji', value: '🎨' },
    ops: [
      {
        op: 'generate',
        kind: 'ground',
        light_dir: '{{light_dir}}',
        light_color: '{{light_color}}',
        shadow_color: '{{shadow_color}}',
        contrast: '{{contrast}}',
        blur: '{{blur}}',
        size: '{{size}}',
        texture: '{{texture}}'
      }
    ],
    params: [
      {
        id: 'light_dir',
        label: 'Свет из угла',
        type: 'select',
        default: 'tl',
        options: [
          { value: 'tl', label: 'Слева сверху' },
          { value: 'tr', label: 'Справа сверху' },
          { value: 'bl', label: 'Слева снизу' },
          { value: 'br', label: 'Справа снизу' }
        ],
        hint: 'Задаёт направление градиента и сторону тени (тень — в противоположном углу)'
      },
      {
        id: 'light_color',
        label: 'Светлый тон',
        type: 'color',
        default: '#F2E4D2',
        hint: 'Начало градиента и пятно света'
      },
      {
        id: 'shadow_color',
        label: 'Тень',
        type: 'color',
        default: '#C9B49A',
        hint: 'Конец градиента и пятно тени'
      },
      {
        id: 'contrast',
        label: 'Сила тени',
        type: 'range',
        default: 60,
        min: 0,
        max: 100,
        step: 5,
        hint: '0 — без пятен среднего плана и тени; 100 — самая плотная тень'
      },
      {
        id: 'blur',
        label: 'Размытие пятен',
        type: 'range',
        default: 60,
        min: 20,
        max: 120,
        step: 10,
        unit: 'px',
        hint: 'Края пятен размываются фильтром blur'
      },
      {
        id: 'size',
        label: 'Формат',
        type: 'select',
        default: '1440x900',
        options: [
          { value: '1440x900', label: 'Альбом 1440×900' },
          { value: '1080x1080', label: 'Квадрат 1080×1080' },
          { value: '900x1200', label: 'Портрет 900×1200' }
        ],
        hint: 'Размер фрейма; пятна пересчитываются пропорционально'
      },
      {
        id: 'texture',
        label: 'Текстура',
        type: 'select',
        default: 'none',
        options: [
          { value: 'none', label: 'Без текстуры' },
          { value: 'canvas', label: 'Холст' },
          { value: 'impasto', label: 'Патина (мазки)' }
        ],
        hint: 'Ложится поверх грунта полупрозрачной группой'
      }
    ],
    presets: [
      {
        id: 'warm',
        label: 'Тёплый грунт',
        values: {
          light_dir: 'tl',
          light_color: '#F2E4D2',
          shadow_color: '#C9B49A',
          contrast: 60,
          blur: 60,
          size: '1440x900',
          texture: 'none'
        }
      },
      {
        id: 'cold',
        label: 'Холодный день',
        values: { light_dir: 'tr', light_color: '#DDE6EE', shadow_color: '#7C8FA6', contrast: 55, texture: 'canvas' }
      },
      {
        id: 'sunset',
        label: 'Закат',
        values: { light_dir: 'bl', light_color: '#F7D9B8', shadow_color: '#B86A4B', contrast: 80 }
      },
      {
        id: 'night',
        label: 'Ночь',
        values: { light_dir: 'tl', light_color: '#3B4256', shadow_color: '#10131C', contrast: 70, texture: 'impasto' }
      }
    ],
    sheetHint: HINT,
    finish: 'Рисуй форму поверх грунта мазками (add_strokes) или на новом слое.',
    tags: ['живопись', 'подложка', 'свет'],
    author: 'builtin',
    version: 2,
    changelog: ['2026-12-24 — настройки, пресеты, генератор блока'],
    createdAt: T,
    updatedAt: T
  },
  {
    id: 'plug_post_quote',
    name: 'Пост-цитата',
    description:
      'Квадрат 1080×1080 для соцсетей: цитата в «ёлочках», подпись «— Автор» и опциональная крупная кавычка. Светлая или тёмная тема, выравнивание и кегль; длинная цитата сама уменьшает размер.',
    when: 'просят пост, цитату, квадратную картинку для соцсетей',
    icon: { kind: 'emoji', value: '❝' },
    ops: [
      {
        op: 'generate',
        kind: 'post',
        quote: '{{quote}}',
        author: '{{author}}',
        size: '{{size}}',
        align: '{{align}}',
        theme: '{{theme}}',
        accent: '{{accent}}',
        mark: '{{mark}}'
      }
    ],
    params: [
      {
        id: 'quote',
        label: 'Цитата',
        type: 'text',
        default: 'Цитата дня',
        hint: 'Генератор сам добавит «ёлочки», если их нет; длинная цитата уменьшает кегль до 24'
      },
      {
        id: 'author',
        label: 'Автор',
        type: 'text',
        default: 'Автор',
        hint: 'Подпись выводится как «— Автор»; пусто — без подписи'
      },
      {
        id: 'size',
        label: 'Кегль цитаты',
        type: 'range',
        default: 52,
        min: 40,
        max: 72,
        step: 2,
        unit: 'px',
        hint: 'Стартовый размер; при нехватке места уменьшается автоматически'
      },
      {
        id: 'align',
        label: 'Выравнивание',
        type: 'select',
        default: 'left',
        options: [
          { value: 'left', label: 'По левому краю' },
          { value: 'center', label: 'По центру' }
        ],
        hint: 'Центр выравнивает цитату, автора и кавычку'
      },
      {
        id: 'theme',
        label: 'Тема',
        type: 'select',
        default: 'paper',
        options: [
          { value: 'paper', label: 'Бумага' },
          { value: 'dark', label: 'Тёмный' }
        ],
        hint: 'Бумага: #F6F1E9 / #14161A; тёмная: #0B0B0B / #FFFFFF'
      },
      {
        id: 'accent',
        label: 'Цвет кавычки',
        type: 'color',
        default: '#C86B33',
        hint: 'Виден только при включённой кавычке'
      },
      { id: 'mark', label: 'Кавычка', type: 'toggle', default: false, hint: 'Крупная «“» над цитатой акцентным цветом' }
    ],
    presets: [
      { id: 'paper', label: 'Бумага', values: { theme: 'paper', align: 'left', size: 52, mark: false } },
      { id: 'dark', label: 'Тёмный пост', values: { theme: 'dark', mark: true } },
      { id: 'center', label: 'По центру', values: { align: 'center', mark: true } },
      { id: 'big', label: 'Крупная цитата', values: { size: 64, mark: true, accent: '#C86B33' } }
    ],
    sheetHint: HINT,
    finish: 'Замени цитату и автора текстом задачи; карточка уже 1080×1080 — можно публиковать в соцсети.',
    tags: ['пост', 'цитата', 'соцсети'],
    author: 'builtin',
    version: 2,
    changelog: ['2026-12-24 — настройки, пресеты, генератор блока'],
    createdAt: T,
    updatedAt: T
  }
];
