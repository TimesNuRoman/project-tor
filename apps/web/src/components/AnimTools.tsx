import Icon from './Icon';
import { useEditor } from '../state';
import { openAnimStudio } from '../lib/animUi';
import {
  ANIM_EFFECTS,
  applyAnimation,
  clearAnimation,
  describeAnim,
  hasAnimation,
  normalizeAnim,
  type SceneNode
} from '@panel/core';

/** Ищет узел по id рекурсивно по дереву. */
function findNode(nodes: SceneNode[], id: string): SceneNode | undefined {
  for (const n of nodes) {
    if (n.id === id) return n;
    const kids = (n as { children?: SceneNode[] }).children;
    if (Array.isArray(kids)) {
      const found = findNode(kids, id);
      if (found) return found;
    }
  }
  return undefined;
}

/** Компактная панель анимации в Инспекторе: эффекты для выделения + вход в студию. */
export function AnimTools({ ids, plain }: { ids: string[]; plain?: boolean }) {
  const doc = useEditor((s) => s.doc);
  const commit = useEditor((s) => s.commit);
  const select = useEditor((s) => s.select);

  if (ids.length === 0 && !hasAnimation(doc)) return null;

  const target = ids[0] ? findNode(doc.nodes, ids[0]) : undefined;
  const cur = target?.anim ? normalizeAnim(target.anim) : null;

  const apply = (effect: string, label: string) => {
    const res = applyAnimation(doc, { ids, effect, target: 'auto' });
    commit(res.doc, 'анимация · ' + label);
    if (ids.length) select(ids);
  };

  const clear = () => {
    const list = ids.length ? ids : target ? [target.id] : [];
    if (!list.length) return;
    commit(clearAnimation(doc, list), 'анимация · снять');
  };

  return (
    <div className={'an-tools' + (plain ? ' is-plain' : ' field')}>
      {plain ? null : <label>Анимация</label>}
      <div className="an-tools-grid">
        {ANIM_EFFECTS.map((ef) => {
          const on = cur !== null && cur.effect === ef.id;
          return (
            <button
              key={ef.id}
              type="button"
              className={'an-tile is-sm' + (on ? ' is-on' : '')}
              data-effect={ef.id}
              title={ef.hint}
              aria-pressed={on}
              onClick={() => apply(ef.id, ef.label)}
            >
              {ef.label}
            </button>
          );
        })}
      </div>
      {cur ? (
        <div className="an-tools-row">
          <span className="an-tools-desc">{describeAnim(target?.anim)}</span>
          <button type="button" className="an-ghost" onClick={clear}>
            Снять
          </button>
        </div>
      ) : null}
      <button type="button" className="an-open" onClick={() => openAnimStudio()}>
        <Icon name="play" size={14} /> Студия анимации…
      </button>
    </div>
  );
}
