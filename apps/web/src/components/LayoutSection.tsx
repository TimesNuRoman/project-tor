import { useState } from 'react';
import {
  autoLayoutOf,
  hasAutoLayout,
  type AutoLayout,
  type LayoutAlign,
  type LayoutJustify,
  type SceneNode
} from '@panel/core';

interface Props {
  node: SceneNode;
  onChange: (patch: Record<string, unknown>, label?: string) => void;
  /** Заголовок уже выведен секцией инспектора — не дублировать. */
  plain?: boolean;
}

/**
 * Авто-лейаут фрейма: направление, зазор, поля и выравнивание.
 *
 * С этой панелью раскладку можно задать руками — без неё приходилось
 * считать координаты каждого блока, и текст налезал сам на себя.
 */
export default function LayoutSection({ node, onChange, plain }: Props) {
  const current = autoLayoutOf(node);
  const [gap, setGap] = useState(current?.gap ?? 16);
  const [padding, setPadding] = useState(current?.padding[0] ?? 24);

  const apply = (patch: Partial<AutoLayout>) => {
    const base: AutoLayout = current ?? {
      direction: 'column',
      gap: 16,
      padding: [24, 24, 24, 24],
      align: 'start',
      justify: 'start'
    };
    const next: AutoLayout = { ...base, ...patch };
    onChange({ layout: next }, 'layout');
  };

  const direction = current?.direction ?? 'column';

  return (
    <div className={plain ? '' : 'field'}>
      {plain ? null : <label>Раскладка</label>}
      <div className="insp-tools">
        <button
          className={'insp-btn' + (hasAutoLayout(node) && direction === 'column' ? ' active' : '')}
          onClick={() => apply({ direction: 'column' })}
        >
          Колонка
        </button>
        <button
          className={'insp-btn' + (hasAutoLayout(node) && direction === 'row' ? ' active' : '')}
          onClick={() => apply({ direction: 'row' })}
        >
          Ряд
        </button>
        {!hasAutoLayout(node) ? (
          <button className="insp-btn" onClick={() => apply({})}>
            Включить
          </button>
        ) : null}
      </div>

      {hasAutoLayout(node) ? (
        <>
          <div className="field">
            <label>
              Зазор — {gap}
            </label>
            <input
              type="range"
              min={0}
              max={80}
              value={gap}
              onChange={(e) => {
                const v = Number(e.target.value);
                setGap(v);
                apply({ gap: v });
              }}
            />
          </div>
          <div className="field">
            <label>
              Поля — {padding}
            </label>
            <input
              type="range"
              min={0}
              max={120}
              value={padding}
              onChange={(e) => {
                const v = Number(e.target.value);
                setPadding(v);
                apply({ padding: [v, v, v, v] });
              }}
            />
          </div>
          <div className="field">
            <label>Выравнивание</label>
            <div className="insp-tools">
              {(
                [
                  ['start', 'Начало'],
                  ['center', 'Центр'],
                  ['end', 'Конец']
                ] as [LayoutAlign, string][]
              ).map(([a, label]) => (
                <button
                  key={a}
                  className={'insp-btn' + (current?.align === a ? ' active' : '')}
                  onClick={() => apply({ align: a })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <label>Распределение</label>
            <div className="insp-tools">
              {(
                [
                  ['start', 'В начало'],
                  ['center', 'По центру'],
                  ['end', 'В конец'],
                  ['space-between', 'Между']
                ] as [LayoutJustify, string][]
              ).map(([j, label]) => (
                <button
                  key={j}
                  className={'insp-btn' + (current?.justify === j ? ' active' : '')}
                  onClick={() => apply({ justify: j })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
