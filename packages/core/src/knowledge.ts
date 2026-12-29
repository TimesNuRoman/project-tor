/**
 * Иерархия подходов в дизайне.
 *
 * Агент не должен получать все подходы в промпт — это раздувает контекст
 * и заставляет его гадать. Вместо этого есть дерево: категория → подход,
 * где у каждой категории короткая подсказка «что сюда относится», а у
 * подхода — одна строка «когда применять». Фильтры позволяют сузить
 * выборку до одного подхода, а хранилище — дополнить подход своим
 * вариантом и потом переиспользовать его.
 */

export type KnowledgeCategory =
  | 'composition'
  | 'typography'
  | 'color'
  | 'painting'
  | 'material'
  | 'graphics'
  | 'motion';

export interface ApproachStep {
  /** Что сделать. */
  text: string;
  /** Инструмент панели, который помогает. */
  tool?: string;
}

export interface ApproachVariant {
  id: string;
  title: string;
  note: string;
  addedBy: 'builtin' | 'user' | 'agent';
  addedAt: number;
}

export interface Approach {
  id: string;
  category: KnowledgeCategory;
  /** Подкатегория внутри категории: «сетка», «светотень» и т.п. */
  group: string;
  title: string;
  /** Короткая подсказка: когда применять. */
  hint: string;
  summary: string;
  steps: ApproachStep[];
  /** Инструменты панели, с которыми работает подход. */
  tools: string[];
  tags: string[];
  /** Форматы, где подход уместен: landing, post, slide, ui, icon. */
  formats: string[];
  /** Дополнения подхода — свои варианты, добавленные позже. */
  variants: ApproachVariant[];
  author: 'builtin' | 'user' | 'agent';
  /** Встроенный подход: при синхронизации не перезаписывается. */
  builtin?: boolean;
  updatedAt: number;
}

export interface CategoryInfo {
  id: KnowledgeCategory;
  title: string;
  /** Короткая подсказка: что искать в этой категории. */
  hint: string;
  /** Сколько подходов в категории. */
  count: number;
}

export interface LibraryFilters {
  category?: string;
  group?: string;
  tag?: string;
  tool?: string;
  format?: string;
  author?: string;
  query?: string;
  limit?: number;
}

export const CATEGORIES: { id: KnowledgeCategory; title: string; hint: string }[] = [
  {
    id: 'composition',
    title: 'Композиция',
    hint: 'Сетка, масштаб, фокус, равновесие — как элементы держат взгляд'
  },
  {
    id: 'typography',
    title: 'Типографика',
    hint: 'Шкала, ритм, контраст, иерархия чтения'
  },
  {
    id: 'color',
    title: 'Цвет и свет',
    hint: 'Палитра, контраст, светотень, лессировка, настроение'
  },
  {
    id: 'painting',
    title: 'Живопись',
    hint: 'Кисть, нажим, подложка, мазки, фактура'
  },
  {
    id: 'material',
    title: 'Материалы',
    hint: 'Бумага, ткань, патина, кракелюр, зерно'
  },
  {
    id: 'graphics',
    title: 'Графика и данные',
    hint: 'Иконки, диаграммы, иллюстрация, карта композиции'
  },
  {
    id: 'motion',
    title: 'Движение',
    hint: 'Микровзаимодействия, переходы, ритм анимации'
  }
];

function step(text: string, tool?: string): ApproachStep {
  return tool ? { text, tool } : { text };
}

const T = 1700000000000;

/** Встроенные подходы: основа иерархии. */
export const BUILTIN_APPROACHES: Approach[] = [
  {
    id: 'comp-grid-12',
    category: 'composition',
    group: 'сетка',
    title: 'Сетка 12 колонок с полями',
    hint: 'Когда страница текстовая или вперемешку с блоками',
    summary:
      'Двенадцать колонок, поля 64–96 px, межколонник 24 px. Блоки ставятся на колонки, а не «примерно».',
    steps: [
      step('Задать поля и межколонник в px', 'add_frame'),
      step('Раскладывать блоки по колонкам, а не по вёрстке на глаз'),
      step('Ширину текста держать 60–72 ch', 'set_formula')
    ],
    tools: ['add_frame', 'update_node', 'set_formula'],
    tags: ['сетка', 'layout', 'columns'],
    formats: ['landing', 'post', 'slide'],
    variants: [],
    author: 'builtin',
    updatedAt: T
  },
  {
    id: 'comp-scale',
    category: 'composition',
    group: 'масштаб',
    title: 'Модульная шкала отступов',
    hint: 'Когда элементы выглядят случайно разнесёнными',
    summary:
      'Все отступы — кратные 8 px: 8, 16, 24, 32, 48, 64, 96. Ритм читается как сетка даже без колонок.',
    steps: [
      step('Выбрать базовый шаг 8 px'),
      step('Пересобрать отступы по шкале', 'update_node'),
      step('Проверить, что соседние блоки отличаются не на 4 px', 'inspect_layout')
    ],
    tools: ['update_node', 'set_formula', 'inspect_layout'],
    tags: ['отступы', 'ритм', 'spacing'],
    formats: ['landing', 'post', 'ui'],
    variants: [],
    author: 'builtin',
    updatedAt: T
  },
  {
    id: 'comp-focus',
    category: 'composition',
    group: 'фокус',
    title: 'Один главный акцент',
    hint: 'Когда страница «всё сразу» и не цепляет',
    summary:
      'Один самый крупный и контрастный элемент; остальное — поддержка. Выравнивание по его оси.',
    steps: [
      step('Выбрать главный элемент и увеличить его', 'update_node'),
      step('Приглушить остальное: плотность, цвет, кегль'),
      step('Собрать композицию вокруг оси главного элемента')
    ],
    tools: ['update_node', 'add_text', 'set_gradient'],
    tags: ['фокус', 'иерархия', 'акцент'],
    formats: ['landing', 'post', 'slide'],
    variants: [],
    author: 'builtin',
    updatedAt: T
  },
  {
    id: 'type-scale',
    category: 'typography',
    group: 'шкала',
    title: 'Модульная шкала кеглей',
    hint: 'Когда размеры текста выбраны на глаз',
    summary:
      'Один модуль (например 16 px) и кратные ему ступени: 16, 24, 40, 64, 104. Шаг растёт геометрически.',
    steps: [
      step('Определить базовый кегль — размер основного текста'),
      step('Вывести остальные ступени от него', 'set_formula'),
      step('Задать интерлиньяж примерно 1.25–1.4 от кегля')
    ],
    tools: ['set_formula', 'add_text', 'update_node'],
    tags: ['кегль', 'scale', 'типографика'],
    formats: ['landing', 'post', 'slide', 'ui'],
    variants: [],
    author: 'builtin',
    updatedAt: T
  },
  {
    id: 'type-hierarchy',
    category: 'typography',
    group: 'иерархия',
    title: 'Три уровня: заголовок, текст, подпись',
    hint: 'Когда хочется больше двух размеров текста',
    summary:
      'Не больше трёх кеглей: крупный заголовок, основной текст, мелкая подпись. Различия создаёт не кегль, а вес и цвет.',
    steps: [
      step('Оставить три кегля', 'update_node'),
      step('Различать уровни весом и цветом, а не размером'),
      step('Проверить контраст подписи к фону', 'inspect_layout')
    ],
    tools: ['update_node', 'inspect_layout'],
    tags: ['иерархия', 'вес', 'контраст'],
    formats: ['landing', 'post', 'ui'],
    variants: [],
    author: 'builtin',
    updatedAt: T
  },
  {
    id: 'type-measure',
    category: 'typography',
    group: 'чтение',
    title: 'Длина строки 60–72 знака',
    hint: 'Когда текст читается тяжело',
    summary: 'Слишком широкая строка — глаз теряет следующую строку. Узкая колонка читается легче.',
    steps: [
      step('Ограничить ширину текстового блока', 'set_formula'),
      step('Разбить длинный текст на абзацы и подзаголовки')
    ],
    tools: ['set_formula', 'add_text'],
    tags: ['строка', 'читаемость', 'колонка'],
    formats: ['landing', 'post', 'ui'],
    variants: [],
    author: 'builtin',
    updatedAt: T
  },
  {
    id: 'color-palette',
    category: 'color',
    group: 'палитра',
    title: 'Палитра с одним акцентом',
    hint: 'Когда цветов слишком много',
    summary:
      'Нейтральная база (2–3 серых), один акцент, одна смысловая пара для состояний. Акцент занимает меньше 10% площади.',
    steps: [
      step('Собрать нейтрали и один акцент'),
      step('Раздать акцент только смысловым элементам'),
      step('Проверить контраст акцента на фоне', 'inspect_layout')
    ],
    tools: ['add_rect', 'set_gradient', 'inspect_layout'],
    tags: ['палитра', 'акцент', 'контраст'],
    formats: ['landing', 'post', 'ui', 'slide'],
    variants: [],
    author: 'builtin',
    updatedAt: T
  },
  {
    id: 'color-light',
    category: 'color',
    group: 'светотень',
    title: 'Градиентная подложка как свет',
    hint: 'Когда объём выглядит плоским',
    summary:
      'Подложка диагональным градиентом: свет из верхнего левого угла, холодная тень в правый нижний. Мазки ложатся на готовый свет.',
    steps: [
      step('Создать подложку во весь лист', 'add_frame'),
      step('Задать диагональный градиент от света к тени', 'set_gradient'),
      step('Рисовать мазки поверх, а не изображать свет поштучно', 'add_strokes')
    ],
    tools: ['add_frame', 'set_gradient', 'add_strokes', 'texture'],
    tags: ['свет', 'градиент', 'объём'],
    formats: ['landing', 'post', 'slide'],
    variants: [],
    author: 'builtin',
    updatedAt: T
  },
  {
    id: 'color-glaze',
    category: 'color',
    group: 'лессировка',
    title: 'Лессировка слоями multiply',
    hint: 'Когда краска ложится кляксами',
    summary:
      'Плотность набирается слоями по 0.08–0.14 в слое с режимом multiply. Один слой в 0.4 — плоская клякса.',
    steps: [
      step('Создать слой с режимом multiply', 'create_layer'),
      step('Рисовать мазки в слой по 0.08–0.14 плотности', 'add_strokes'),
      step('Менять плотность слоя целиком, а не каждого мазка', 'set_layer')
    ],
    tools: ['create_layer', 'add_strokes', 'set_layer', 'assign_layer'],
    tags: ['лессировка', 'multiply', 'слои'],
    formats: ['landing', 'post', 'slide'],
    variants: [],
    author: 'builtin',
    updatedAt: T
  },
  {
    id: 'paint-pressure',
    category: 'painting',
    group: 'кисть',
    title: 'Мазок с нажимом',
    hint: 'Когда штрих выглядит проводом',
    summary:
      'Мазок входит тонко, раздувается и выдыхает. Толщина задаётся профилем нажима, край — растушёвкой.',
    steps: [
      step('Задать профиль нажима [начало, середина, конец]', 'add_strokes'),
      step('Добавить растушёвку края', 'add_strokes'),
      step('Вариант: прозрачность вдоль мазка — один конец темнее')
    ],
    tools: ['add_strokes', 'draw_stroke'],
    tags: ['кисть', 'нажим', 'мазок'],
    formats: ['landing', 'post', 'slide'],
    variants: [],
    author: 'builtin',
    updatedAt: T
  },
  {
    id: 'paint-mask',
    category: 'painting',
    group: 'форма',
    title: 'Мазки только внутри формы',
    hint: 'Когда краска вылезает за силуэт',
    summary:
      'Фигура-маска: слой рисуется только внутри неё. Годится для лица, плеча, одежды.',
    steps: [
      step('Нарисовать фигуру-форму'),
      step('Создать слой и указать маску', 'create_layer'),
      step('Рисовать мазки в этот слой', 'add_strokes')
    ],
    tools: ['create_layer', 'add_strokes', 'add_ellipse', 'assign_layer'],
    tags: ['маска', 'форма', 'силуэт'],
    formats: ['landing', 'post', 'slide'],
    variants: [],
    author: 'builtin',
    updatedAt: T
  },
  {
    id: 'paint-depth',
    category: 'painting',
    group: 'план',
    title: 'Три плана: дальний, средний, передний',
    hint: 'Когда всё в одной резкости и плоско',
    summary:
      'Дальний план размыт сильнее, передний резкий. Воздух появляется из разницы резкости, а не из пустоты.',
    steps: [
      step('Разметить планы по глубине'),
      step('Дальнему плану — размытие 2–4 px', 'set_blur'),
      step('Передний план оставить резким')
    ],
    tools: ['set_blur', 'add_strokes', 'add_frame'],
    tags: ['план', 'размытие', 'воздух'],
    formats: ['landing', 'post', 'slide'],
    variants: [],
    author: 'builtin',
    updatedAt: T
  },
  {
    id: 'mat-canvas',
    category: 'material',
    group: 'фактура',
    title: 'Фактура холста одним узлом',
    hint: 'Когда фон плоский, а хочется материала',
    summary:
      'Текстура canvas — переплетение нитей в один узел вместо сотен штрихов. Ставится под всё и снижает «цифровую» чистоту.',
    steps: [
      step('Создать текстуру на весь лист', 'texture'),
      step('Положить её под основную графику'),
      step('Снизить плотность, чтобы фактура не спорила с содержимым')
    ],
    tools: ['texture', 'update_node', 'set_opacity'],
    tags: ['текстура', 'холст', 'материал'],
    formats: ['landing', 'post', 'slide'],
    variants: [],
    author: 'builtin',
    updatedAt: T
  },
  {
    id: 'mat-craquelure',
    category: 'material',
    group: 'фактура',
    title: 'Кракелюр и патина',
    hint: 'Когда нужен старый, потрескавшийся материал',
    summary:
      'Кракелюр — сетка трещин с ветками, патина — плотные лепки краски. Оба — один узел с настройкой плотности.',
    steps: [
      step('Выбрать тип текстуры', 'texture'),
      step('Задать плотность под масштаб'),
      step('Наложить поверх с режимом multiply')
    ],
    tools: ['texture', 'set_blend', 'create_layer'],
    tags: ['кракелюр', 'патина', 'старое'],
    formats: ['landing', 'post'],
    variants: [],
    author: 'builtin',
    updatedAt: T
  },
  {
    id: 'graph-icon',
    category: 'graphics',
    group: 'иконки',
    title: 'Набор иконок в одном стиле',
    hint: 'Когда иконки выглядят из разных источников',
    summary:
      'Один контур, одна толщина, один радиус скругления, один размер клетки. Разные начертания допустимы — разная толщина нет.',
    steps: [
      step('Задать общую сетку и толщину линий'),
      step('Перерисовать иконки по одному контуру', 'add_path'),
      step('Собрать ряд с одинаковыми отступами', 'align')
    ],
    tools: ['add_path', 'align', 'use_skill'],
    tags: ['иконки', 'сетка', 'контур'],
    formats: ['icon', 'ui'],
    variants: [],
    author: 'builtin',
    updatedAt: T
  },
  {
    id: 'graph-data',
    category: 'graphics',
    group: 'данные',
    title: 'Диаграмма, а не таблица',
    hint: 'Когда данные нужно показать, а не перечислить',
    summary:
      'Один смысловой график, одна подпись, один вывод. Таблица — только когда нужно сравнить точные значения.',
    steps: [
      step('Выбрать график под вопрос', 'add_rect'),
      step('Убрать всё, что не отвечает на вопрос', 'update_node'),
      step('Оставить один акцент на главном значении')
    ],
    tools: ['add_rect', 'add_text', 'update_node'],
    tags: ['данные', 'диаграмма', 'фокус'],
    formats: ['landing', 'post', 'slide'],
    variants: [],
    author: 'builtin',
    updatedAt: T
  },
  {
    id: 'motion-micro',
    category: 'motion',
    group: 'микро',
    title: 'Микровзаимодействия 120–260 мс',
    hint: 'Когда интерфейс кажется «вязким» или «резким»',
    summary:
      'Появление и уход — 180–260 мс, наведение — 120 мс. Плавная кривая cubic-bezier(0.22, 1, 0.36, 1).',
    steps: [
      step('Задать одну кривую easing на всё приложение'),
      step('Развести длительности: hover 120, появление 260'),
      step('Уважать prefers-reduced-motion')
    ],
    tools: ['update_node', 'inspect_layout'],
    tags: ['анимация', 'easing', 'отклик'],
    formats: ['ui'],
    variants: [],
    author: 'builtin',
    updatedAt: T
  },
  {
    id: 'motion-reveal',
    category: 'motion',
    group: 'переходы',
    title: 'Переход между состояниями',
    hint: 'Когда интерфейс меняется рывком',
    summary:
      'Смена режима — плавное перетекание геометрии, а не подмена дерева. Содержимое перекрёстно затухает.',
    steps: [
      step('Оставить одну оболочку для всех состояний'),
      step('Анимировать размер и положение оболочки'),
      step('Содержимое переключать с перекрёстным затуханием')
    ],
    tools: ['update_node', 'add_frame'],
    tags: ['переход', 'состояние', 'плавность'],
    formats: ['ui'],
    variants: [],
    author: 'builtin',
    updatedAt: T
  }
];

let variantSeq = 0;

/** Добавить свой вариант к подходу (дополнение подхода). */
export function extendApproach(
  approaches: Approach[],
  id: string,
  variant: { title: string; note: string; addedBy?: 'user' | 'agent' }
): { approaches: Approach[]; ok: boolean; message: string } {
  const idx = approaches.findIndex((a) => a.id === id);
  if (idx < 0) return { approaches, ok: false, message: 'Подход ' + id + ' не найден.' };
  variantSeq += 1;
  const list = [...approaches];
  const target = { ...list[idx] };
  target.variants = [
    ...target.variants,
    {
      id: id + '_v' + variantSeq,
      title: variant.title.slice(0, 120),
      note: variant.note.slice(0, 800),
      addedBy: variant.addedBy ?? 'agent',
      addedAt: Date.now()
    }
  ];
  target.updatedAt = Date.now();
  list[idx] = target;
  return {
    approaches: list,
    ok: true,
    message: 'К подходу «' + target.title + '» добавлен вариант: ' + variant.title + '.'
  };
}

/** Создать свой подход в категории. */
export function createApproach(
  approaches: Approach[],
  input: {
    category: KnowledgeCategory;
    group?: string;
    title: string;
    hint?: string;
    summary?: string;
    steps?: ApproachStep[];
    tools?: string[];
    tags?: string[];
    formats?: string[];
    author?: 'user' | 'agent';
  }
): { approaches: Approach[]; ok: boolean; message: string; id: string } {
  const id = 'ap_' + Math.random().toString(36).slice(2, 9);
  const approach: Approach = {
    id,
    category: input.category,
    group: (input.group ?? 'своё').slice(0, 60),
    title: input.title.slice(0, 120),
    hint: (input.hint ?? 'Свой подход — уточни, когда применять').slice(0, 200),
    summary: (input.summary ?? '').slice(0, 800),
    steps: (input.steps ?? []).slice(0, 20).map((s) => ({ text: String(s.text).slice(0, 240), tool: s.tool })),
    tools: (input.tools ?? []).slice(0, 12).map(String),
    tags: (input.tags ?? []).slice(0, 12).map((t) => String(t).toLowerCase()),
    formats: (input.formats ?? []).slice(0, 8).map(String),
    variants: [],
    author: input.author ?? 'agent',
    updatedAt: Date.now()
  };
  return {
    approaches: [...approaches, approach],
    ok: true,
    message: 'Создан подход «' + approach.title + '» (' + id + ').',
    id
  };
}

/** Категории с подсказками и количеством подходов. */
export function libraryIndex(approaches: Approach[]): CategoryInfo[] {
  return CATEGORIES.map((c) => ({
    id: c.id,
    title: c.title,
    hint: c.hint,
    count: approaches.filter((a) => a.category === c.id).length
  }));
}

/** Фильтр подходов. Пустые фильтры не ограничивают выборку. */
export function filterApproaches(approaches: Approach[], f: LibraryFilters = {}): Approach[] {
  const q = (f.query ?? '').trim().toLowerCase();
  const out = approaches.filter((a) => {
    if (f.category && a.category !== f.category) return false;
    if (f.group && a.group !== f.group) return false;
    if (f.tag && !a.tags.includes(f.tag.toLowerCase())) return false;
    if (f.tool && !a.tools.includes(f.tool)) return false;
    if (f.format && !a.formats.includes(f.format)) return false;
    if (f.author && a.author !== f.author) return false;
    if (q) {
      const hay =
        (a.title + ' ' + a.hint + ' ' + a.summary + ' ' + a.tags.join(' ') + ' ' + a.group).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const limit = Math.max(1, Math.min(50, f.limit ?? 20));
  return out.slice(0, limit);
}

/** Короткая строка по подходу — для быстрого выбора. */
export function approachBrief(a: Approach): string {
  return (
    a.id +
    ' | ' +
    a.title +
    ' | ' +
    a.hint +
    ' | шаги: ' +
    a.steps.length +
    ' | инструменты: ' +
    a.tools.join(', ')
  );
}

/** Полный текст подхода со всеми вариантами. */
export function approachFull(a: Approach): string {
  const lines: string[] = [];
  lines.push('Подход: ' + a.title + ' (' + a.id + ')');
  lines.push('Категория: ' + a.category + ' / ' + a.group);
  lines.push('Когда применять: ' + a.hint);
  if (a.summary) lines.push('Суть: ' + a.summary);
  lines.push('Шаги:');
  a.steps.forEach((s, i) => lines.push('  ' + (i + 1) + '. ' + s.text + (s.tool ? ' [' + s.tool + ']' : '')));
  if (a.tools.length) lines.push('Инструменты: ' + a.tools.join(', '));
  if (a.tags.length) lines.push('Теги: ' + a.tags.join(', '));
  if (a.formats.length) lines.push('Форматы: ' + a.formats.join(', '));
  if (a.variants.length) {
    lines.push('Свои варианты:');
    for (const v of a.variants) {
      lines.push('  · ' + v.title + ' (' + v.addedBy + '): ' + v.note);
    }
  }
  return lines.join('\n');
}

/** Все фильтры, которые вообще можно применить. */
export function libraryFacets(approaches: Approach[]): {
  categories: { id: string; title: string }[];
  groups: string[];
  tags: string[];
  tools: string[];
  formats: string[];
} {
  const groups = new Set<string>();
  const tags = new Set<string>();
  const tools = new Set<string>();
  const formats = new Set<string>();
  for (const a of approaches) {
    groups.add(a.group);
    a.tags.forEach((t) => tags.add(t));
    a.tools.forEach((t) => tools.add(t));
    a.formats.forEach((f) => formats.add(f));
  }
  return {
    categories: CATEGORIES.map((c) => ({ id: c.id, title: c.title })),
    groups: [...groups].sort(),
    tags: [...tags].sort(),
    tools: [...tools].sort(),
    formats: [...formats].sort()
  };
}
