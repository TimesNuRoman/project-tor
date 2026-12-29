import { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  duplicateNode,
  groupNodes,
  nodeBounds,
  removeNode,
  resizeNode,
  unionBounds,
  ungroupNode,
  updateNode,
  type Document,
  type SceneNode
} from '@panel/core';
import Icon, { type IconName } from './Icon';

const SWATCHES = ['#D9E2FF', '#14161A', '#FFFFFF', '#EDE82B', '#FF6B4A', '#3B6EF5'];

export default function SelectionBar({
  doc,
  selection,
  commit,
  onSelect
}: {
  doc: Document;
  selection: string[];
  commit: (doc: Document, label?: string) => void;
  onSelect: (ids: string[]) => void;
}) {
  const [menu, setMenu] = useState<null | { rect: DOMRect }>(null);
  if (!selection.length) return null;

  const nodes = doc.nodes.filter((n) => selection.includes(n.id));
  const bounds = unionBounds(nodes);
  if (!bounds) return null;

  const kinds = new Set(nodes.map((n) => n.type));
  const hasText = kinds.has('text');
  const hasBox = kinds.has('rect') || kinds.has('frame') || kinds.has('image');
  const hasShape = kinds.has('ellipse') || kinds.has('line');
  const multi = nodes.length > 1;

  const applyStyle = (patch: Record<string, unknown>) => {
    let next = doc;
    for (const id of selection) next = updateNode(next, id, patch as Partial<SceneNode>);
    commit(next, 'style');
  };

  const align = (mode: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom') => {
    const frame = multi ? bounds : { x: 0, y: 0, w: doc.size.w, h: doc.size.h };
    let next = doc;
    for (const n of nodes) {
      let dx = 0;
      let dy = 0;
      if (mode === 'left') dx = frame.x - n.x;
      if (mode === 'center') dx = frame.x + (frame.w - n.w) / 2 - n.x;
      if (mode === 'right') dx = frame.x + frame.w - n.w - n.x;
      if (mode === 'top') dy = frame.y - n.y;
      if (mode === 'middle') dy = frame.y + (frame.h - n.h) / 2 - n.y;
      if (mode === 'bottom') dy = frame.y + frame.h - n.h - n.y;
      next = updateNode(next, n.id, { x: n.x + dx, y: n.y + dy });
    }
    commit(next, 'align');
  };

  const setTextStyle = (patch: Record<string, unknown>) => {
    let next = doc;
    for (const id of selection) next = updateNode(next, id, patch as Partial<SceneNode>);
    commit(next, 'text style');
  };

  const front = () => {
    const set = new Set(selection);
    commit({ ...doc, nodes: [...doc.nodes.filter((n) => !set.has(n.id)), ...doc.nodes.filter((n) => set.has(n.id))] }, 'order');
  };
  const back = () => {
    const set = new Set(selection);
    commit({ ...doc, nodes: [...doc.nodes.filter((n) => set.has(n.id)), ...doc.nodes.filter((n) => !set.has(n.id))] }, 'order');
  };
  const groupSelected = () => {
    if (selection.length < 2) return;
    const next = groupNodes(doc, selection, 'Группа');
    commit(next, 'group');
    const grp = next.nodes[next.nodes.length - 1];
    onSelect(grp ? [grp.id] : []);
  };

  const ungroupSelected = () => {
    if (!selection.length) return;
    let next = doc;
    for (const id of selection) next = ungroupNode(next, id);
    commit(next, 'ungroup');
    onSelect([]);
  };

  const duplicate = () => {
    let next = doc;
    const created: string[] = [];
    for (const id of selection) {
      const res = duplicateNode(next, id, 16);
      if (!res) continue;
      next = res.doc;
      created.push(res.id);
    }
    commit(next, 'duplicate');
    onSelect(created);
  };

  const Btn = ({ icon, title, onClick, active }: { icon: IconName; title: string; onClick: () => void; active?: boolean }) => (
    <button className={'sb-btn' + (active ? ' active' : '')} title={title} onClick={onClick}>
      <Icon name={icon} size={20} />
    </button>
  );

  const radius = nodes[0]?.radius ?? 0;
  const single = nodes.length === 1 ? nodes[0] : null;
  const singleBounds = single ? nodeBounds(single) : null;

  /** Точный размер: растягивает содержимое контейнеров пропорционально. */
  const applySize = (w: number | null, h: number | null) => {
    let next = doc;
    for (const id of selection) {
      const node = next.nodes.find((n) => n.id === id);
      if (!node) continue;
      const b = nodeBounds(node);
      const rect = {
        x: b.x,
        y: b.y,
        w: w !== null ? Math.max(1, w) : b.w,
        h: h !== null ? Math.max(1, h) : b.h
      };
      next = { ...next, nodes: next.nodes.map((n) => (n.id === id ? resizeNode(n, rect, b) : n)) };
    }
    commit(next, 'resize');
  };

  /** Поворот выделения. */
  const applyRotation = (deg: number | null, add?: number) => {
    const next = {
      ...doc,
      nodes: doc.nodes.map((n) => {
        if (!selection.includes(n.id)) return n;
        const current = n.rotation || 0;
        const value = deg !== null ? deg : ((current + (add ?? 0)) % 360 + 360) % 360;
        return { ...n, rotation: Math.round(value) } as SceneNode;
      })
    };
    commit(next, 'rotate');
  };

  const overflow = menu ? createPortal(
    <div
      className="pick-menu"
      style={{
        position: 'fixed',
        left: Math.min(Math.max(12, window.innerWidth - 210), menu.rect.left),
        right: 'auto',
        top: Math.min(window.innerHeight - 160, menu.rect.bottom + 8)
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <button onClick={() => { front(); setMenu(null); }}>На передний план</button>
      <button onClick={() => { back(); setMenu(null); }}>На задний план</button>
      <button onClick={() => { applyStyle({ visible: false }); setMenu(null); }}>Скрыть</button>
      <button onClick={() => { applyStyle({ locked: true }); setMenu(null); }}>Заблокировать</button>
    </div>,
    document.body
  ) : null;

  return (
    <div className="selection-bar" onPointerDown={(e) => e.stopPropagation()}>
      <div className="sb-group swatches">
        {SWATCHES.map((c) => (
          <button key={c} className="swatch" style={{ background: c }} title={'Заливка ' + c} onClick={() => applyStyle({ fill: c })} />
        ))}
        <button className="swatch none" title="Без заливки" onClick={() => applyStyle({ fill: null })}>
          <Icon name="minus" size={14} />
        </button>
      </div>

      {hasShape ? (
        <div className="sb-group">
          <label className="sb-label" title="Толщина обводки">
            <Icon name="stroke" size={18} />
            <input
              type="number"
              min={0}
              max={40}
              value={nodes[0]?.strokeWidth ?? 1}
              onChange={(e) => applyStyle({ strokeWidth: Number(e.target.value) || 0 })}
            />
          </label>
          <input
            className="sb-color"
            type="color"
            title="Цвет обводки"
            value={normalizeColor(nodes[0]?.stroke)}
            onChange={(e) => applyStyle({ stroke: e.target.value })}
          />
        </div>
      ) : null}

      {hasBox ? (
        <div className="sb-group">
          <label className="sb-label" title="Скругление углов">
            <Icon name="corner" size={18} />
            <input
              type="number"
              min={0}
              max={999}
              value={radius}
              onChange={(e) => applyStyle({ radius: Math.max(0, Number(e.target.value) || 0) })}
            />
          </label>
        </div>
      ) : null}

      {hasText ? (
        <div className="sb-group">
          <label className="sb-label" title="Размер шрифта">
            <Icon name="type" size={18} />
            <input
              type="number"
              min={8}
              max={400}
              value={(nodes[0] as unknown as { fontSize?: number })?.fontSize ?? 24}
              onChange={(e) => setTextStyle({ fontSize: Math.max(8, Number(e.target.value) || 8) })}
            />
          </label>
          <Btn icon="textLeft" title="По левому краю" onClick={() => setTextStyle({ align: 'left' })} />
          <Btn icon="textCenter" title="По центру" onClick={() => setTextStyle({ align: 'center' })} />
          <Btn icon="textRight" title="По правому краю" onClick={() => setTextStyle({ align: 'right' })} />
        </div>
      ) : null}

      {multi ? (
        <div className="sb-group">
          <Btn icon="alignLeft" title="Выровнять по левому краю" onClick={() => align('left')} />
          <Btn icon="alignCenter" title="Выровнять по центру" onClick={() => align('center')} />
          <Btn icon="alignRight" title="Выровнять по правому краю" onClick={() => align('right')} />
          <Btn icon="alignTop" title="Выровнять по верху" onClick={() => align('top')} />
          <Btn icon="alignMiddle" title="Выровнять по середине" onClick={() => align('middle')} />
          <Btn icon="alignBottom" title="Выровнять по низу" onClick={() => align('bottom')} />
        </div>
      ) : null}

      {single && singleBounds ? (
        <div className="sb-group">
          <label className="sb-label" title="Ширина">
            <Icon name="resizeHorizontal" size={18} />
            <input
              type="number"
              min={1}
              max={99999}
              value={Math.round(singleBounds.w)}
              onChange={(e) => applySize(Number(e.target.value) || null, null)}
            />
          </label>
          <label className="sb-label" title="Высота">
            <Icon name="resizeVertical" size={18} />
            <input
              type="number"
              min={1}
              max={99999}
              value={Math.round(singleBounds.h)}
              onChange={(e) => applySize(null, Number(e.target.value) || null)}
            />
          </label>
        </div>
      ) : null}

      <div className="sb-group">
        <Btn icon="rotateLeft" title="Повернуть на −90°" onClick={() => applyRotation(null, -90)} />
        <Btn icon="rotateRight" title="Повернуть на +90°" onClick={() => applyRotation(null, 90)} />
        <label className="sb-label" title="Угол поворота">
          <Icon name="rotate" size={18} />
          <input
            type="number"
            min={-180}
            max={180}
            value={Math.round(((single?.rotation ?? 0) % 360 + 360) % 360 > 180 ? ((single?.rotation ?? 0) % 360 + 360) % 360 - 360 : ((single?.rotation ?? 0) % 360 + 360) % 360)}
            onChange={(e) => applyRotation(Number(e.target.value) || 0)}
          />
        </label>
      </div>

      <div className="sb-group">
        <Btn
          icon="group"
          title="Сгруппировать (Ctrl+G)"
          onClick={groupSelected}
          active={multi}
        />
        <Btn icon="ungroup" title="Разобрать (Ctrl+Shift+G)" onClick={ungroupSelected} />
        <Btn icon="copy" title="Дублировать (Ctrl+D)" onClick={duplicate} />
        <Btn
          icon="trash"
          title="Удалить (Del)"
          onClick={() => {
            commit(removeNode(doc, selection[0]), 'delete');
            onSelect([]);
          }}
        />
        <button
          className="sb-btn"
          title="Ещё"
          onClick={(e) => setMenu(menu ? null : { rect: e.currentTarget.getBoundingClientRect() })}
        >
          <Icon name="sliders" size={20} />
        </button>
      </div>
      {overflow}
    </div>
  );
}

function normalizeColor(v: string | null | undefined): string {
  if (!v) return '#000000';
  if (/^#[0-9a-f]{6}$/i.test(v)) return v;
  if (/^#[0-9a-f]{3}$/i.test(v)) return '#' + v.slice(1).split('').map((c) => c + c).join('');
  return '#000000';
}
