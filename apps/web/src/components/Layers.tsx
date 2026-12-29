import { BLEND_MODES, removeNode, reorder, updateNode, type BlendMode, type Layer } from '@panel/core';
import Icon from './Icon';
import { useEditor } from '../state';

export default function Layers({ open }: { open?: boolean }) {
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const select = useEditor((s) => s.select);
  const commit = useEditor((s) => s.commit);

  const rows = [...doc.nodes].reverse();
  const layers = doc.layers ?? [];

  /** Меняет плотность, blend или маску слоя. */
  const patchLayer = (id: string, patch: Partial<Layer>) => {
    const next = {
      ...doc,
      layers: (doc.layers ?? []).map((l) => (l.id === id ? { ...l, ...patch } : l))
    };
    commit(next, 'layer');
  };

  const move = (id: string, dir: -1 | 1) => {
    const ids = doc.nodes.map((n) => n.id);
    const i = ids.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= ids.length) return;
    ids.splice(j, 0, ids.splice(i, 1)[0]);
    commit(reorder(doc, null, ids), 'reorder');
  };

  return (
    <aside className={'panel layers' + (open ? ' open' : '')}>
      <div className="panel-title">Слои</div>
      <div className="panel-body">
        {layers.length ? (
          <div className="layer-stack">
            {layers.map((l) => {
              const count = doc.nodes.filter((n) => n.layerId === l.id).length;
              return (
                <div key={l.id} className="layer layer-real">
                  <div className="layer-real-head">
                    <span className="layer-name" title={l.name}>
                      {l.name}
                    </span>
                    <span className="layer-count">{count}</span>
                    <button
                      title="Видимость слоя"
                      onClick={(e) => {
                        e.stopPropagation();
                        patchLayer(l.id, { visible: !l.visible });
                      }}
                    >
                      <Icon name={l.visible ? 'eye' : 'eyeOff'} size={16} />
                    </button>
                  </div>
                  <div className="layer-real-controls">
                    <label title="Плотность слоя">
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={l.opacity}
                        onChange={(e) =>
                          patchLayer(l.id, { opacity: Number(e.target.value) })
                        }
                      />
                      <span>{Math.round(l.opacity * 100)}%</span>
                    </label>
                    <select
                      title="Режим смешивания слоя"
                      value={l.blend}
                      onChange={(e) =>
                        patchLayer(l.id, { blend: e.target.value as BlendMode })
                      }
                    >
                      {BLEND_MODES.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}
        {rows.length === 0 && !layers.length ? <div className="empty">Пусто</div> : null}
        {rows.map((n) => (
          <div
            key={n.id}
            className={'layer' + (selection.includes(n.id) ? ' selected' : '')}
            onClick={(e) =>
              e.shiftKey
                ? select(
                    selection.includes(n.id)
                      ? selection.filter((x) => x !== n.id)
                      : [...selection, n.id]
                  )
                : select([n.id])
            }
          >
            <span className="layer-name" title={n.name}>
              {n.name}
            </span>
            <span className="layer-actions">
              <button
                title="Видимость"
                onClick={(e) => {
                  e.stopPropagation();
                  commit(updateNode(doc, n.id, { visible: !n.visible }), 'visibility');
                }}
              >
                <Icon name={n.visible ? 'eye' : 'eyeOff'} size={18} />
              </button>
              <button
                title="Блокировка"
                onClick={(e) => {
                  e.stopPropagation();
                  commit(updateNode(doc, n.id, { locked: !n.locked }), 'lock');
                }}
              >
                <Icon name={n.locked ? 'lock' : 'unlock'} size={18} />
              </button>
              <button
                title="Выше"
                onClick={(e) => {
                  e.stopPropagation();
                  move(n.id, 1);
                }}
              >
                <Icon name="chevronUp" size={18} />
              </button>
              <button
                title="Ниже"
                onClick={(e) => {
                  e.stopPropagation();
                  move(n.id, -1);
                }}
              >
                <Icon name="chevronDown" size={18} />
              </button>
              <button
                title="Удалить"
                onClick={(e) => {
                  e.stopPropagation();
                  commit(removeNode(doc, n.id), 'delete');
                  select(selection.filter((x) => x !== n.id));
                }}
              >
                <Icon name="trash" size={18} />
              </button>
            </span>
          </div>
        ))}
      </div>
    </aside>
  );
}
