import Icon, { type IconName } from './Icon';
import type { SceneNode } from '@panel/core';

/** Тип элемента для контекстной подсказки: конкретный вид узла, документ или мультивыбор. */
export type ElementKind =
  | 'doc'
  | 'multi'
  | 'text'
  | 'image'
  | 'frame'
  | 'group'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'path'
  | 'polygon'
  | 'star';

export function kindOf(node: SceneNode | undefined, count: number): ElementKind {
  if (count > 1) return 'multi';
  if (!node) return 'doc';
  const t = node.type;
  if (t === 'text' || t === 'image' || t === 'frame' || t === 'group') return t;
  if (t === 'rect' || t === 'ellipse' || t === 'line' || t === 'path') return t;
  if (t === 'polygon' || t === 'star') return t;
  return 'rect';
}

interface HintDef {
  icon: IconName;
  title: string;
  desc: string;
  /** Кнопки-подсказки: ведут к нужной секции инструментов. */
  chips: { label: string; sec: string }[];
}

const HINTS: Record<ElementKind, HintDef> = {
  doc: {
    icon: 'window',
    title: 'Документ',
    desc: 'Ничего не выбрано. Выберите элемент на холсте — покажу инструменты, подходящие именно ему.',
    chips: [
      { label: 'Холст и фон', sec: 'doc' },
      { label: 'Рамка макета', sec: 'frame-gen' }
    ]
  },
  multi: {
    icon: 'group',
    title: 'Несколько элементов',
    desc: 'Общие действия для выбранных: выровнять между собой, собрать в группу, размножить или удалить.',
    chips: [{ label: 'Выравнивание', sec: 'multi' }]
  },
  text: {
    icon: 'type',
    title: 'Текст',
    desc: 'Содержимое, шрифт, кегль, межбуквенный и выравнивание. Цвет, тень, креативный шрифт и анимация — рядом.',
    chips: [
      { label: 'Текст и шрифт', sec: 'content' },
      { label: 'Цвет', sec: 'fill' },
      { label: 'Креативный шрифт', sec: 'fontgen' },
      { label: 'Тень и градиент', sec: 'fx' },
      { label: 'Анимация', sec: 'anim' }
    ]
  },
  image: {
    icon: 'image',
    title: 'Картинка',
    desc: 'Замена, вписать или заполнить, кадрирование и фильтры. Умный фон, ретушь, стили и маски — глубже.',
    chips: [
      { label: 'Кадр и фильтры', sec: 'image' },
      { label: 'Работа с фото', sec: 'image-photo' },
      { label: 'Стиль и маски', sec: 'image-style' },
      { label: 'Цвет', sec: 'image-color' },
      { label: 'Анимация', sec: 'anim' }
    ]
  },
  frame: {
    icon: 'frame',
    title: 'Фрейм',
    desc: 'Раскладка колонкой или рядом, зазор и поля. Заливка, скругление, тень, градиент и анимация.',
    chips: [
      { label: 'Раскладка', sec: 'layout' },
      { label: 'Заливка и обводка', sec: 'fill' },
      { label: 'Тень и градиент', sec: 'fx' },
      { label: 'Анимация', sec: 'anim' }
    ]
  },
  group: {
    icon: 'group',
    title: 'Группа',
    desc: 'Общая раскладка и эффекты для элементов группы. Размер и позиция считаются по всей группе.',
    chips: [
      { label: 'Раскладка', sec: 'layout' },
      { label: 'Размер и позиция', sec: 'geom' },
      { label: 'Тень и градиент', sec: 'fx' },
      { label: 'Анимация', sec: 'anim' }
    ]
  },
  rect: {
    icon: 'square',
    title: 'Прямоугольник',
    desc: 'Заливка, обводка, скругление углов, градиент, тень, деформация и анимация.',
    chips: [
      { label: 'Цвет и обводка', sec: 'fill' },
      { label: 'Тень и градиент', sec: 'fx' },
      { label: 'Размер и позиция', sec: 'geom' },
      { label: 'Анимация', sec: 'anim' }
    ]
  },
  ellipse: {
    icon: 'circle',
    title: 'Эллипс',
    desc: 'Заливка, обводка, градиент, тень, прозрачность и анимация.',
    chips: [
      { label: 'Цвет и обводка', sec: 'fill' },
      { label: 'Тень и градиент', sec: 'fx' },
      { label: 'Размер и позиция', sec: 'geom' },
      { label: 'Анимация', sec: 'anim' }
    ]
  },
  line: {
    icon: 'line',
    title: 'Линия',
    desc: 'Толщина и цвет обводки, пунктир, поворот, прозрачность и анимация.',
    chips: [
      { label: 'Обводка', sec: 'fill' },
      { label: 'Пунктир', sec: 'fx' },
      { label: 'Размер и позиция', sec: 'geom' },
      { label: 'Анимация', sec: 'anim' }
    ]
  },
  path: {
    icon: 'brush',
    title: 'Штрих',
    desc: 'Нарисовано кистью: цвет и толщина обводки, прозрачность, поворот и анимация.',
    chips: [
      { label: 'Цвет и толщина', sec: 'fill' },
      { label: 'Размер и позиция', sec: 'geom' },
      { label: 'Анимация', sec: 'anim' }
    ]
  },
  polygon: {
    icon: 'polygon',
    title: 'Многоугольник',
    desc: 'Число сторон, заливка, обводка, градиент, тень и анимация.',
    chips: [
      { label: 'Геометрия', sec: 'shape' },
      { label: 'Цвет и обводка', sec: 'fill' },
      { label: 'Тень и градиент', sec: 'fx' },
      { label: 'Анимация', sec: 'anim' }
    ]
  },
  star: {
    icon: 'star',
    title: 'Звезда',
    desc: 'Лучи и глубина, заливка, обводка, градиент, тень и анимация.',
    chips: [
      { label: 'Геометрия', sec: 'shape' },
      { label: 'Цвет и обводка', sec: 'fill' },
      { label: 'Тень и градиент', sec: 'fx' },
      { label: 'Анимация', sec: 'anim' }
    ]
  }
};

/**
 * Контекстная подсказка в сайдбаре: что за элемент выбран, что с ним можно
 * сделать и с чего начать. Кнопки ведут к соответствующим секциям инструментов.
 */
export default function ContextHint({
  kind,
  count,
  name,
  onJump
}: {
  kind: ElementKind;
  count: number;
  name?: string;
  onJump: (sec: string) => void;
}) {
  const def = HINTS[kind];
  const title = kind === 'multi' ? 'Выбрано: ' + count : def.title;
  // Если элемент ещё не переименован, его имя совпадает с типом или служебное — не дублируем.
  const trimmed = (name ?? '').trim();
  const showName =
    !!trimmed &&
    kind !== 'doc' &&
    kind !== 'multi' &&
    trimmed !== def.title &&
    trimmed !== 'Узел' &&
    trimmed !== 'Node';
  return (
    <div className={'ctx-card kind-' + kind} data-kind={kind}>
      <div className="ctx-head">
        <span className="ctx-badge">
          <Icon name={def.icon} size={18} />
        </span>
        <span className="ctx-title">
          {title}
          {showName ? <em className="ctx-name">{name}</em> : null}
        </span>
      </div>
      <p className="ctx-desc">{def.desc}</p>
      {def.chips.length ? (
        <div className="ctx-chips">
          {def.chips.map((c) => (
            <button
              key={c.sec + c.label}
              type="button"
              className="chip"
              data-ctx={c.sec}
              onClick={() => onJump(c.sec)}
            >
              {c.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
