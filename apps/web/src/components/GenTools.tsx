import { applyFontGenerator, applyFrameGenerator, CREATIVE_FONTS, FRAME_PRESETS, type SceneNode } from '@panel/core';
import { useEditor } from '../state';
import { openFontGen } from '../lib/designUi';
import Icon from './Icon';

/** Пресеты генератора креативных шрифтов: применяются к выделенному тексту. */
export function FontGen({ ids, plain }: { ids: string[]; plain?: boolean }) {
  const doc = useEditor((s) => s.doc);
  const commit = useEditor((s) => s.commit);
  const node = doc.nodes.find((n) => n.id === ids[0]) as
    | (SceneNode & { fontFamily?: string; uppercase?: boolean; letterSpacing?: number })
    | undefined;
  const activeId =
    node && node.type === 'text'
      ? CREATIVE_FONTS.find((p) => p.fontFamily === node.fontFamily)?.id
      : undefined;

  const apply = (id: string, label: string) => {
    const res = applyFontGenerator(doc, { ids, preset: id });
    commit(res.doc, 'шрифт · ' + label);
  };

  return (
    <div className={plain ? 'gen-plain' : 'field'}>
      {plain ? null : <label>Креативный шрифт</label>}
      <div className="gen-grid">
        {CREATIVE_FONTS.map((p) => (
          <button
            key={p.id}
            type="button"
            title={p.label}
            className={'gen-card' + (activeId === p.id ? ' active' : '')}
            data-preset={p.id}
            onClick={() => apply(p.id, p.label)}
          >
            <span
              className="gen-aa"
              style={{ fontFamily: p.fontFamily, fontWeight: p.fontWeight, letterSpacing: p.uppercase ? 0 : 0.5 }}
            >
              {p.uppercase ? 'Aa' : 'Aa'}
            </span>
            <span className="gen-name">{p.label}</span>
          </button>
        ))}
      </div>
      <button type="button" className="chip gen-gen-open" data-open="fontgen" onClick={() => openFontGen()} title="Свой шрифт: стиль, толщина, наклон — и готовый TTF">
        <Icon name="sparkles" size={14} />
        <span>Генератор шрифтов</span>
      </button>
    </div>
  );
}

/** Пресеты генератора рамок: вокруг выделения или всего макета. */
export function FrameGen({ ids, plain }: { ids: string[]; plain?: boolean }) {
  const doc = useEditor((s) => s.doc);
  const commit = useEditor((s) => s.commit);

  const apply = (id: string, label: string) => {
    const res = applyFrameGenerator(doc, { ids, preset: id });
    commit(res.doc, 'рамка · ' + label);
  };

  return (
    <div className={plain ? 'gen-plain' : 'field'}>
      {plain ? null : <label>Рамка</label>}
      <div className="chip-row">
        {FRAME_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            className="chip"
            data-frame={p.id}
            onClick={() => apply(p.id, p.label)}
          >
            {p.label}
          </button>
        ))}
      </div>
    </div>
  );
}
