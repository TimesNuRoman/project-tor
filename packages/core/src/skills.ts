import type { BatchOp } from './batch';

export interface Skill {
  id: string;
  title: string;
  /** Когда применять — модель выбирает по смыслу задачи. */
  when: string;
  canvas: { w: number; h: number };
  /** Готовый план: список операций для apply_ops. */
  ops: BatchOp[];
  /** Что доделать модели после скелета. */
  finish: string;
  /** Кто добавил: встроенный (по умолчанию), агент или пользователь. */
  author?: 'builtin' | 'agent' | 'user';
  /** Теги для списка и поиска. */
  tags?: string[];
  /** id скилла-прототипа, с которого снята своя копия. */
  forkOf?: string;
  /** Версия своей правки: растёт при сохранении. */
  version?: number;
  createdAt?: number;
  updatedAt?: number;
}

/** Поля, которые передают при сохранении или форке скилла. */
export interface SkillInput {
  id?: string;
  /** Название скилла. */
  title?: string;
  /** Синоним title — как в plugin save. */
  name?: string;
  when?: string;
  /** Лист: {w,h} или строка «1440x900». */
  canvas?: unknown;
  /** Операции доски: JSON-массив или строка с ним (как в apply_ops). */
  ops?: unknown;
  finish?: string;
  tags?: unknown;
  author?: 'builtin' | 'agent' | 'user';
}

type Op = BatchOp;

function box(
  name: string,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  radius = 0
): Op {
  return { op: 'add', type: 'rect', name, x, y, w, h, fill, radius };
}

function frame(name: string, x: number, y: number, w: number, h: number, fill = '#FFFFFF'): Op {
  return { op: 'add', type: 'frame', name, x, y, w, h, fill, radius: 0 };
}

function text(
  body: string,
  x: number,
  y: number,
  w: number,
  size: number,
  weight = 500,
  color = '#0B0B0B'
): Op {
  return { op: 'text', text: body, x, y, w, size, weight, color };
}

export const SKILLS: Skill[] = [
  {
    id: 'landing',
    title: 'Лендинг',
    when: 'просят лендинг, сайт, страницу продукта, экран презентации продукта',
    canvas: { w: 1440, h: 900 },
    finish:
      'Замени заглушки на реальные тексты из задачи, задай акцентный цвет один раз и держи сетку 24px.',
    ops: [
      frame('Лендинг', 0, 0, 1440, 900, '#FFFFFF'),
      box('Шапка', 0, 0, 1440, 72, '#FFFFFF'),
      text('Логотип', 64, 24, 200, 20, 700),
      text('Раздел', 520, 26, 160, 16, 500, '#6B7280'),
      text('Кнопка', 1240, 18, 136, 36, 600, '#0B0B0B'),
      box('Первый экран', 0, 72, 1440, 520, '#F7F8FA'),
      text('Заголовок', 96, 200, 720, 48, 800),
      text('Подзаголовок', 96, 280, 560, 20, 400, '#6B7280'),
      box('Кнопка CTA', 96, 340, 220, 52, '#EDE82B', 12),
      box('Картинка', 880, 140, 464, 384, '#E5E7EB', 16),
      box('Секция 1', 0, 592, 1440, 160, '#FFFFFF'),
      text('Заголовок секции', 96, 620, 480, 32, 700),
      text('Описание', 96, 668, 480, 18, 400, '#6B7280'),
      box('Секция 2', 0, 752, 1440, 148, '#F7F8FA'),
      text('Финальный экран', 96, 790, 400, 28, 700),
      text('Подвал', 96, 840, 400, 16, 400, '#6B7280')
    ]
  },
  {
    id: 'carousel',
    title: 'Карусель слайдов',
    when: 'просят карусель, серию слайдов, презентацию из нескольких экранов, сторис',
    canvas: { w: 1080, h: 1080 },
    finish:
      'Каждый слайд — отдельный лист: первый обложка, последний призыв к действию. Тексты уникальны на каждом слайде.',
    ops: [
      frame('Слайд 1 — обложка', 0, 0, 1080, 1080, '#0B0B0B'),
      text('Обложка', 80, 440, 920, 64, 800, '#FFFFFF'),
      text('Подзаголовок', 80, 540, 720, 24, 500, '#A5A5AC'),
      frame('Слайд 2 — суть', 0, 0, 1080, 1080, '#FFFFFF'),
      text('Заголовок', 80, 120, 920, 56, 800),
      text('Тезис', 80, 220, 880, 24, 500, '#6B7280'),
      box('Акцент', 80, 320, 920, 12, '#EDE82B', 6),
      frame('Слайд 3 — призыв', 0, 0, 1080, 1080, '#EDE82B'),
      text('Действие', 80, 480, 920, 56, 800, '#0B0B0B')
    ]
  },
  {
    id: 'social_post',
    title: 'Пост для соцсетей',
    when: 'просят пост, картинку для соцсетей, квадрат 1080, инстаграм',
    canvas: { w: 1080, h: 1080 },
    finish: 'Крупная цифра или короткий заголовок, максимум 6 слов, единый акцентный цвет.',
    ops: [
      box('Фон', 0, 0, 1080, 1080, '#EDE82B'),
      text('Заголовок', 80, 440, 920, 72, 800, '#0B0B0B'),
      text('Подпись', 80, 620, 760, 24, 500, '#3F3F46'),
      box('Плашка', 80, 940, 320, 56, '#0B0B0B', 28)
    ]
  },
  {
    id: 'app_screen',
    title: 'Экран приложения',
    when: 'просят интерфейс приложения, мобильный экран, UI мобилки',
    canvas: { w: 390, h: 844 },
    finish: 'Список карточек, кнопка снизу, отступы 16px, без выносных элементов.',
    ops: [
      frame('Экран', 0, 0, 390, 844, '#F4F5F7'),
      text('Заголовок', 20, 24, 350, 24, 700),
      box('Карточка 1', 20, 80, 350, 120, '#FFFFFF', 16),
      text('Пункт', 36, 104, 300, 18, 600),
      box('Карточка 2', 20, 216, 350, 120, '#FFFFFF', 16),
      text('Пункт', 36, 240, 300, 18, 600),
      box('Кнопка', 20, 760, 350, 56, '#0B0B0B', 14),
      text('Кнопка', 20, 776, 350, 20, 600, '#FFFFFF')
    ]
  },
  {
    id: 'dashboard',
    title: 'Дашборд',
    when: 'просят дашборд, админку, аналитику, панель с таблицей',
    canvas: { w: 1440, h: 900 },
    finish: 'Сетка 24px, карточки с цифрами, график — простая линия, не перегружай деталями.',
    ops: [
      frame('Дашборд', 0, 0, 1440, 900, '#F4F5F7'),
      box('Сайдбар', 0, 0, 240, 900, '#FFFFFF'),
      text('Раздел', 24, 24, 180, 18, 700),
      box('Пункт меню', 16, 72, 208, 40, '#EDE82B', 10),
      text('Пункт', 32, 84, 180, 16, 600),
      text('Заголовок', 272, 24, 400, 24, 700),
      box('Карточка 1', 272, 72, 360, 120, '#FFFFFF', 16),
      text('Метрика', 288, 92, 320, 16, 500, '#6B7280'),
      text('1 240', 288, 112, 320, 34, 800),
      box('Карточка 2', 656, 72, 360, 120, '#FFFFFF', 16),
      text('Метрика', 672, 92, 320, 16, 500, '#6B7280'),
      text('87 %', 672, 112, 320, 34, 800),
      box('График', 272, 216, 744, 280, '#FFFFFF', 16),
      box('Таблица', 272, 520, 744, 320, '#FFFFFF', 16)
    ]
  },
  {
    id: 'presentation',
    title: 'Слайд презентации',
    when: 'просят слайд, презентацию, питч, доклад',
    canvas: { w: 1920, h: 1080 },
    finish: 'Заголовок слева, тезисы списком, справа график или картинка. Не больше 5 тезисов.',
    ops: [
      frame('Слайд', 0, 0, 1920, 1080, '#FFFFFF'),
      text('Заголовок', 120, 200, 800, 64, 800),
      text('Тезис 1', 120, 340, 700, 26, 500, '#6B7280'),
      text('Тезис 2', 120, 400, 700, 26, 500, '#6B7280'),
      text('Тезис 3', 120, 460, 700, 26, 500, '#6B7280'),
      box('График', 1000, 200, 800, 560, '#F4F5F7', 16)
    ]
  },
  {
    id: 'logo',
    title: 'Логотип',
    when: 'просят логотип, знак, айдентику, иконку бренда',
    canvas: { w: 512, h: 512 },
    finish: 'Простая геометрия, один цвет, без текста в логотипе.',
    ops: [
      box('Фон', 0, 0, 512, 512, '#FFFFFF'),
      { op: 'add', type: 'polygon', name: 'Знак', x: 156, y: 156, w: 200, h: 200, sides: 6, fill: '#0B0B0B' }
    ]
  },
  {
    id: 'banner',
    title: 'Баннер или обложка',
    when: 'просят баннер, обложку, шапку с картинкой, wide-баннер',
    canvas: { w: 1200, h: 628 },
    finish: 'Текст слева, картинка справа, высота 120-160px для заголовка.',
    ops: [
      frame('Баннер', 0, 0, 1200, 628, '#F4F5F7'),
      text('Заголовок', 64, 220, 520, 44, 800),
      text('Подпись', 64, 300, 460, 20, 500, '#6B7280'),
      box('Картинка', 660, 0, 540, 628, '#E5E7EB')
    ]
  },
  {
    id: 'icon_set',
    title: 'Набор иконок',
    when: 'просят иконки, набор иконок, пиктограммы',
    canvas: { w: 512, h: 512 },
    finish: 'Одинаковый размер и толщина, один цвет, сетка 24px.',
    ops: [
      { op: 'add', type: 'ellipse', name: 'Иконка 1', x: 32, y: 32, w: 96, h: 96, fill: '#EDE82B' },
      { op: 'add', type: 'ellipse', name: 'Иконка 2', x: 160, y: 32, w: 96, h: 96, fill: '#EDE82B' },
      { op: 'add', type: 'ellipse', name: 'Иконка 3', x: 288, y: 32, w: 96, h: 96, fill: '#EDE82B' }
    ]
  },
  {
    id: 'flow',
    title: 'Схема процесса',
    when: 'просят схему, флоу, воронку, диаграмму шагов',
    canvas: { w: 1440, h: 720 },
    finish: 'Шаги слева направо, стрелки между блоками, одинаковая высота блоков.',
    ops: [
      frame('Схема', 0, 0, 1440, 720, '#FFFFFF'),
      box('Шаг 1', 80, 300, 280, 120, '#F4F5F7', 16),
      text('Шаг 1', 96, 344, 250, 20, 600),
      box('Шаг 2', 580, 300, 280, 120, '#F4F5F7', 16),
      text('Шаг 2', 596, 344, 250, 20, 600),
      box('Шаг 3', 1080, 300, 280, 120, '#F4F5F7', 16),
      text('Шаг 3', 1096, 344, 250, 20, 600)
    ]
  }
];

/** Находит скилл по смыслу задачи. */
export function findSkill(key: string): Skill | null {
  const k = key.trim().toLowerCase();
  if (!k) return null;
  return (
    SKILLS.find((s) => s.id === k) ??
    SKILLS.find((s) => s.title.toLowerCase().includes(k)) ??
    SKILLS.find((s) => s.when.includes(k)) ??
    null
  );
}

/** План скилла текстом — что показать агенту. */
export function skillPlan(skill: Skill): string {
  return [
    'СКИЛЛ: ' + skill.title + ' (' + skill.id + ')',
    'Когда: ' + skill.when,
    'Размер листа: ' + skill.canvas.w + '×' + skill.canvas.h,
    'Шаги: ' + skill.ops.length + ' операций готовы — выполни их одним apply_ops.',
    'Дальше: ' + skill.finish
  ].join('\n');
}

// ---- Свои скиллы: агент и пользователь могут создавать, форкать и дополнять ----

const SKILL_OPS_LIMIT = 400;
const SKILL_MIN_SIDE = 16;
const SKILL_MAX_SIDE = 8192;

/** Скилл встроенный (его нельзя удалить и переписать напрямую). */
export function isBuiltinSkill(skill: Skill): boolean {
  return (skill.author ?? 'builtin') === 'builtin';
}

/** Скилл свой — его можно править, форкать дальше и удалять. */
export function isEditableSkill(skill: Skill): boolean {
  return !isBuiltinSkill(skill);
}

function cloneSkillOps(raw: unknown): BatchOp[] {
  const src = Array.isArray(raw) ? raw : [];
  const out: BatchOp[] = [];
  for (const item of src) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const o = item as Record<string, unknown>;
    if (typeof o.op !== 'string' || !o.op.trim()) continue;
    try {
      out.push(JSON.parse(JSON.stringify(o)) as BatchOp);
    } catch {
      /* несериализуемая операция — пропускаем */
    }
    if (out.length >= SKILL_OPS_LIMIT) break;
  }
  return out;
}

/** Чистит операции скилла: только объекты с полем op, вход не мутируется. */
export function sanitizeSkillOps(raw: unknown): BatchOp[] {
  return cloneSkillOps(raw);
}

/**
 * Разбирает операции из JSON-строки или массива.
 * null — не массив или битый JSON (ошибку показываем агенту).
 */
export function parseSkillOps(raw: unknown): BatchOp[] | null {
  if (raw === undefined || raw === null) return [];
  let src: unknown = raw;
  if (typeof raw === 'string') {
    const text = raw.trim();
    if (!text) return [];
    try {
      src = JSON.parse(text) as unknown;
    } catch {
      return null;
    }
  }
  if (!Array.isArray(src)) return null;
  return cloneSkillOps(src);
}

/** Размер листа скилла: {w,h}, «1440x900», «1440×900» или [w,h]; иначе null. */
export function parseSkillCanvas(raw: unknown): { w: number; h: number } | null {
  let w = 0;
  let h = 0;
  if (typeof raw === 'string') {
    const m = raw.trim().toLowerCase().match(/^(\d+(?:\.\d+)?)\s*[x×х*]\s*(\d+(?:\.\d+)?)$/);
    if (m) {
      w = Number(m[1]);
      h = Number(m[2]);
    }
  } else if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const o = raw as Record<string, unknown>;
    w = Number(o.w ?? o.width);
    h = Number(o.h ?? o.height);
  } else if (Array.isArray(raw) && raw.length >= 2) {
    w = Number(raw[0]);
    h = Number(raw[1]);
  }
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  const clamp = (v: number) => Math.max(SKILL_MIN_SIDE, Math.min(SKILL_MAX_SIDE, Math.round(v)));
  return { w: clamp(w), h: clamp(h) };
}

function skillTags(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[,;]/g) : [];
  return [...new Set(list.map((t) => String(t).trim().toLowerCase()).filter(Boolean))].slice(0, 10);
}

const TRANSLIT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y',
  к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f',
  х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya'
};

/** id из названия (транслит): латиница, цифры и «_»; при совпадении — _2, _3… */
export function skillSlug(title: string, taken: string[] = [], fallback = 'skill'): string {
  const base =
    Array.from((title ?? '').trim().toLowerCase())
      .map((ch) => TRANSLIT[ch] ?? ch)
      .join('')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 36) || fallback;
  const used = new Set(taken);
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(base + '_' + n)) n += 1;
  return base + '_' + n;
}

/** Находит скилл в произвольном списке: по id, названию или «когда». */
export function findSkillIn(skills: Skill[], key: string): Skill | null {
  const k = (key ?? '').trim().toLowerCase();
  if (!k) return null;
  return (
    skills.find((s) => s.id.toLowerCase() === k) ??
    skills.find((s) => s.title.toLowerCase().includes(k)) ??
    skills.find((s) => (s.when ?? '').toLowerCase().includes(k)) ??
    null
  );
}

/** Создаёт или дорабатывает свой скилл (встроенные сюда не передают). */
export function upsertSkill(
  skills: Skill[],
  input: SkillInput,
  now: number = Date.now()
): { skills: Skill[]; skill: Skill; created: boolean } {
  const id = typeof input.id === 'string' ? input.id.trim() : '';
  const existing = id ? skills.find((s) => s.id === id) : undefined;
  const title = String(input.title ?? input.name ?? existing?.title ?? 'Свой скилл').trim().slice(0, 90) || 'Свой скилл';
  const when = String(input.when ?? existing?.when ?? '').trim().slice(0, 300);
  const canvas =
    input.canvas !== undefined
      ? (parseSkillCanvas(input.canvas) ?? existing?.canvas ?? { w: 1440, h: 900 })
      : existing?.canvas ?? { w: 1440, h: 900 };
  const ops = input.ops !== undefined ? cloneSkillOps(input.ops) : cloneSkillOps(existing?.ops ?? []);
  const finish = String(input.finish ?? existing?.finish ?? '').trim().slice(0, 600);
  const tags = input.tags !== undefined ? skillTags(input.tags) : [...(existing?.tags ?? [])];
  const skill: Skill = {
    id: existing?.id ?? (id || skillSlug(title, skills.map((s) => s.id))),
    title,
    when,
    canvas: { w: canvas.w, h: canvas.h },
    ops,
    finish,
    tags,
    author: input.author ?? existing?.author ?? 'agent',
    version: existing ? (existing.version ?? 1) + 1 : 1,
    ...(existing?.forkOf ? { forkOf: existing.forkOf } : {}),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now
  };
  const list = existing ? skills.map((s) => (s.id === skill.id ? skill : s)) : [...skills, skill];
  return { skills: list, skill, created: !existing };
}

/**
 * Форк скилла: своя копия для доработки (новый id, автор agent).
 * Прототип не меняется; patch переопределяет любые поля копии.
 */
export function forkSkill(
  base: Skill,
  patch: Partial<SkillInput> = {},
  existing: Skill[] = [],
  now: number = Date.now()
): Skill {
  const rawTitle = String(patch.title ?? patch.name ?? '').trim();
  const title = (rawTitle || base.title + ' — своя').slice(0, 90);
  const taken = new Set([...existing.map((s) => s.id), base.id]);
  let id = (patch.id ?? '').trim();
  if (!id) {
    let n = 2;
    while (taken.has(base.id + '_v' + n)) n += 1;
    id = base.id + '_v' + n;
  }
  const canvas = patch.canvas !== undefined ? parseSkillCanvas(patch.canvas) : null;
  return {
    id,
    title,
    when: String(patch.when ?? base.when ?? '').trim().slice(0, 300),
    canvas: canvas ? { ...canvas } : { ...base.canvas },
    ops: patch.ops !== undefined ? cloneSkillOps(patch.ops) : cloneSkillOps(base.ops),
    finish: String(patch.finish ?? base.finish ?? '').trim().slice(0, 600),
    tags: patch.tags !== undefined ? skillTags(patch.tags) : [...(base.tags ?? [])],
    author: patch.author ?? 'agent',
    version: 1,
    forkOf: base.id,
    createdAt: now,
    updatedAt: now
  };
}

/** Короткая строка скилла для списка и поиска. */
export function skillBrief(skill: Skill): string {
  const tags = skill.tags?.length ? ' [' + skill.tags.join(', ') + ']' : '';
  return (
    skill.id +
    (isEditableSkill(skill) ? ' [свой]' : '') +
    ' — ' +
    skill.title +
    ' (' +
    (skill.when || 'без описания') +
    '), лист ' +
    skill.canvas.w +
    '×' +
    skill.canvas.h +
    tags
  );
}
