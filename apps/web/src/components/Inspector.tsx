import {
  duplicateNode,
  evalExpr,
  groupNodes,
  moveNodesToSheet,
  removeNode,
  ungroupNode,
  unionBounds,
  updateNode,
  type SceneNode
} from '@panel/core';
import { useRef, useState, type ReactNode } from 'react';
import { useEditor } from '../state';
import { copyNodes, readNodes, cloneForPaste } from '../lib/clipboard';
import Icon, { type IconName } from './Icon';
import PhotoTools from './PhotoTools';
import StyleTools from './StyleTools';
import ColorTools from './ColorTools';
import LayoutSection from './LayoutSection';
import ContextHint, { kindOf, type ElementKind } from './ContextHint';
import { FontGen, FrameGen } from './GenTools';
import { AnimTools } from './AnimTools';
import CodeBlocks from './CodeBlocks';

const FONTS = [
  'Helvetica Neue, Helvetica, Arial, sans-serif',
  'Inter, system-ui, sans-serif',
  'Golos Text, system-ui, sans-serif',
  'Unbounded, system-ui, sans-serif',
  'Russo One, sans-serif',
  'Oswald, system-ui, sans-serif',
  'Pacifico, cursive',
  'Lobster, cursive',
  "'Press Start 2P', ui-monospace, monospace",
  'Playfair Display, Georgia, serif',
  'Yeseva One, Georgia, serif',
  'Georgia, serif',
  'ui-monospace, monospace'
];

const FILTERS: { label: string; value: string | null }[] = [
  { label: 'Оригинал', value: null },
  { label: 'Ч/Б', value: 'grayscale(1)' },
  { label: 'Сепия', value: 'sepia(0.85)' },
  { label: 'Блюр', value: 'blur(4px)' },
  { label: 'Ярче', value: 'brightness(1.25) saturate(1.15)' },
  { label: 'Темнее', value: 'brightness(0.8)' },
  { label: 'Контраст', value: 'contrast(1.35)' },
  { label: 'Насыщенность', value: 'saturate(1.6)' },
  { label: 'Тёплый', value: 'sepia(0.45) saturate(1.3) hue-rotate(-15deg)' }
];

const SWATCHES = ['#D9E2FF', '#14161A', '#FFFFFF', '#EDE82B', '#FF6B4A', '#3B6EF5'];

function num(value: string, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/** Какие секции раскрыты по умолчанию для каждого типа элемента. */
function defaultsFor(kind: ElementKind): Record<string, boolean> {
  switch (kind) {
    case 'doc':
      return { doc: true };
    case 'multi':
      return { multi: true };
    case 'text':
      return { content: true, fill: true };
    case 'image':
      return { image: true };
    case 'frame':
    case 'group':
      return { layout: true, fill: true };
    case 'polygon':
    case 'star':
      return { shape: true, fill: true };
    case 'line':
    case 'path':
      return { fill: true };
    default:
      return { fill: true, geom: true };
  }
}

export default function Inspector() {
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const commit = useEditor((s) => s.commit);
  const select = useEditor((s) => s.select);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [formula, setFormula] = useState('');
  const [formulaField, setFormulaField] = useState('w');
  const [sheetsOpen, setSheetsOpen] = useState(false);
  const [gradFrom, setGradFrom] = useState('#EDE82B');
  const [gradTo, setGradTo] = useState('#FF6B4A');
  const [gradAngle, setGradAngle] = useState(135);
  // Раскрытые секции помнятся в пределах одного типа элемента; при смене типа
  // показываем набор по умолчанию — то, что важно именно этому элементу.
  const [openState, setOpenState] = useState<{ kind: string; map: Record<string, boolean> }>({
    kind: '',
    map: {}
  });

  const node = doc.nodes.find((n) => n.id === selection[0]) as
    | (SceneNode & Record<string, unknown>)
    | undefined;
  const multi = selection.length > 1;
  const kind: ElementKind = kindOf(node, selection.length);
  const openMap = openState.kind === kind ? openState.map : defaultsFor(kind);

  // Настоящие другие листы (канвас без листов сюда не попадает).
  const activeSheetId = doc.activeSheetId ?? doc.sheets?.[0]?.id ?? '';
  const otherSheets = (doc.sheets ?? []).filter((s) => s.id !== activeSheetId);

  const setOpen = (id: string, v: boolean) => {
    setOpenState({ kind, map: { ...openMap, [id]: v } });
  };

  /** Открывает секцию с нужным инструментом и подводит к ней панель. */
  const jump = (id: string) => {
    setOpen(id, true);
    window.setTimeout(() => {
      const el = bodyRef.current?.querySelector('[data-sec="' + id + '"]');
      if (el && typeof (el as HTMLElement).scrollIntoView === 'function') {
        (el as HTMLElement).scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 30);
  };

  /** Секция инспектора со сворачиваемым заголовком. */
  const sec = (id: string, title: string, children: ReactNode) => (
    <section className={'insp-sec' + (openMap[id] ? ' open' : '')} data-sec={id}>
      <button
        type="button"
        className="insp-sec-head"
        aria-expanded={!!openMap[id]}
        onClick={() => setOpen(id, !openMap[id])}
      >
        <span className="insp-sec-title">{title}</span>
        <Icon name={openMap[id] ? 'chevronUp' : 'chevronDown'} size={15} />
      </button>
      {openMap[id] ? <div className="insp-sec-body">{children}</div> : null}
    </section>
  );

  const toolBtn = (icon: IconName, title: string, onClick: () => void, active?: boolean) => (
    <button
      key={title}
      type="button"
      className={'insp-btn' + (active ? ' active' : '')}
      title={title}
      aria-label={title}
      onClick={onClick}
    >
      <Icon name={icon} size={18} />
    </button>
  );

  // --- Мультивыбор: общие действия вместо полей первого элемента ---
  if (multi) {
    const nodes = doc.nodes.filter((n) => selection.includes(n.id));
    const bounds = unionBounds(nodes);

    const applyAll = (patch: Record<string, unknown>) => {
      let next = doc;
      for (const id of selection) next = updateNode(next, id, patch as Partial<SceneNode>);
      commit(next, 'style');
    };

    const alignSel = (mode: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom') => {
      if (!bounds) return;
      let next = doc;
      for (const n of nodes) {
        let dx = 0;
        let dy = 0;
        if (mode === 'left') dx = bounds.x - n.x;
        if (mode === 'center') dx = bounds.x + (bounds.w - n.w) / 2 - n.x;
        if (mode === 'right') dx = bounds.x + bounds.w - n.w - n.x;
        if (mode === 'top') dy = bounds.y - n.y;
        if (mode === 'middle') dy = bounds.y + (bounds.h - n.h) / 2 - n.y;
        if (mode === 'bottom') dy = bounds.y + bounds.h - n.h - n.y;
        next = updateNode(next, n.id, { x: n.x + dx, y: n.y + dy });
      }
      commit(next, 'align');
    };

    const groupSel = () => {
      const next = groupNodes(doc, selection, 'Группа');
      commit(next, 'group');
      const grp = next.nodes[next.nodes.length - 1];
      select(grp ? [grp.id] : []);
    };

    const ungroupSel = () => {
      let next = doc;
      for (const id of selection) next = ungroupNode(next, id);
      commit(next, 'ungroup');
      select([]);
    };

    const dupSel = () => {
      let next = doc;
      const created: string[] = [];
      for (const id of selection) {
        const res = duplicateNode(next, id, 16);
        if (!res) continue;
        next = res.doc;
        created.push(res.id);
      }
      commit(next, 'duplicate');
      select(created);
    };

    const delSel = () => {
      let next = doc;
      for (const id of selection) next = removeNode(next, id);
      commit(next, 'delete');
      select([]);
    };

    return (
      <div className="panel-body" ref={bodyRef}>
          <ContextHint kind="multi" count={selection.length} onJump={jump} />
          {sec(
            'multi',
            'Выравнивание и группа',
            <>
              {bounds ? (
                <div className="field">
                  <label>Выровнять между собой</label>
                  <div className="insp-tools">
                    {toolBtn('alignLeft', 'По левому краю', () => alignSel('left'))}
                    {toolBtn('alignCenter', 'По центру', () => alignSel('center'))}
                    {toolBtn('alignRight', 'По правому краю', () => alignSel('right'))}
                    {toolBtn('alignTop', 'По верху', () => alignSel('top'))}
                    {toolBtn('alignMiddle', 'По середине', () => alignSel('middle'))}
                    {toolBtn('alignBottom', 'По низу', () => alignSel('bottom'))}
                  </div>
                </div>
              ) : null}
              <div className="field">
                <label>Группа</label>
                <div className="insp-tools">
                  <button type="button" className="insp-btn wide" onClick={groupSel}>
                    <Icon name="group" size={16} />
                    Сгруппировать
                  </button>
                  <button type="button" className="insp-btn wide" onClick={ungroupSel}>
                    <Icon name="ungroup" size={16} />
                    Разобрать
                  </button>
                </div>
              </div>
              <div className="field">
                <label>Общее для всех</label>
                <div className="insp-tools">
                  <button type="button" className="insp-btn wide" onClick={dupSel}>
                    <Icon name="copy" size={16} />
                    Дублировать
                  </button>
                  <button type="button" className="insp-btn wide" onClick={delSel}>
                    <Icon name="trash" size={16} />
                    Удалить
                  </button>
                </div>
              </div>
              <div className="field">
                <label>Заливка всем</label>
                <div className="insp-tools">
                  {SWATCHES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      className="insp-swatch"
                      style={{ background: c }}
                      title={'Заливка ' + c}
                      aria-label={'Заливка ' + c}
                      onClick={() => applyAll({ fill: c })}
                    />
                  ))}
                  <button type="button" className="insp-btn" onClick={() => applyAll({ fill: null })}>
                    <Icon name="minus" size={14} />
                  </button>
                </div>
              </div>
            </>
          )}
      </div>
    );
  }

  // --- Ничего не выбрано: документ ---
  if (!node) {
    return (
        <div className="panel-body" ref={bodyRef}>
          <ContextHint kind="doc" count={0} onJump={jump} />
          <CodeBlocks />
          {sec(
            'doc',
            'Холст и фон',
            <>
              <div className="row">
                <div className="field">
                  <label>Ширина холста</label>
                  <input
                    type="number"
                    value={doc.size.w}
                    onChange={(e) =>
                      commit(
                        { ...doc, size: { ...doc.size, w: Math.max(1, num(e.target.value, doc.size.w)) } },
                        'size'
                      )
                    }
                  />
                </div>
                <div className="field">
                  <label>Высота холста</label>
                  <input
                    type="number"
                    value={doc.size.h}
                    onChange={(e) =>
                      commit(
                        { ...doc, size: { ...doc.size, h: Math.max(1, num(e.target.value, doc.size.h)) } },
                        'size'
                      )
                    }
                  />
                </div>
              </div>
              <div className="field">
                <label>Фон документа</label>
                <input
                  type="color"
                  value={doc.background}
                  onChange={(e) => commit({ ...doc, background: e.target.value }, 'background')}
                />
              </div>
            </>
          )}
          {sec('frame-gen', 'Рамка макета', <FrameGen ids={[]} plain />)}
        </div>
    );
  }

  const set = (patch: Record<string, unknown>, label = 'edit') =>
    commit(updateNode(doc, node.id, patch as Partial<SceneNode>), label);

  const text = node as unknown as {
    text: string;
    fontSize: number;
    fontWeight: number;
    fontFamily: string;
    align: string;
    lineHeight: number;
  };

  const image = node as unknown as { src: string; fit?: 'cover' | 'contain' };

  const move = (dir: 'front' | 'back' | 'up' | 'down') => {
    const idx = doc.nodes.findIndex((n) => n.id === node.id);
    if (idx < 0) return;
    const list = doc.nodes.slice();
    const [item] = list.splice(idx, 1);
    if (dir === 'front') list.push(item);
    else if (dir === 'back') list.unshift(item);
    else if (dir === 'up') list.splice(Math.min(list.length, idx + 1), 0, item);
    else list.splice(Math.max(0, idx - 1), 0, item);
    commit({ ...doc, nodes: list }, 'order');
  };

  const duplicate = () => {
    const res = duplicateNode(doc, node.id, 16);
    if (!res) return;
    commit(res.doc, 'duplicate');
    select([res.id]);
  };

  const doCopy = () => copyNodes(doc.nodes.filter((n) => selection.includes(n.id)));

  const doPaste = async () => {
    const nodes = await readNodes();
    if (!nodes.length) return;
    const copies = cloneForPaste(nodes);
    commit({ ...doc, nodes: [...doc.nodes, ...copies] }, 'paste');
    select(copies.map((n) => n.id));
  };

  const setGradient = (from: string, to: string, angle: number) => {
    setGradFrom(from);
    setGradTo(to);
    setGradAngle(angle);
    set({ fill: 'linear-gradient(' + angle + 'deg, ' + from + ', ' + to + ')' }, 'gradient');
  };

  const applyFormula = () => {
    const expr = formula.trim();
    if (!expr) return;
    const vars = {
      w: node.w,
      h: node.h,
      x: node.x,
      y: node.y,
      r: node.radius,
      a: node.rotation,
      o: node.opacity,
      fs: (node as unknown as { fontSize?: number }).fontSize ?? 16
    };
    const value = evalExpr(expr, vars);
    const patch: Record<string, unknown> = {};
    if (formulaField === 'w') patch.w = Math.max(1, value);
    else if (formulaField === 'h') patch.h = Math.max(1, value);
    else if (formulaField === 'x') patch.x = value;
    else if (formulaField === 'y') patch.y = value;
    else if (formulaField === 'radius') patch.radius = Math.max(0, value);
    else if (formulaField === 'rotation') patch.rotation = value;
    else if (formulaField === 'opacity') patch.opacity = Math.max(0, Math.min(1, value));
    else if (formulaField === 'fontSize') patch.fontSize = Math.max(6, value);
    set(patch, 'formula');
  };

  const replaceImage = async (file: File) => {
    const src = await new Promise<string>((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result));
      fr.onerror = () => reject(fr.error);
      fr.readAsDataURL(file);
    });
    set({ src, name: file.name }, 'replace image');
  };

  /** Быстрое выравнивание одного элемента по холсту. */
  const alignCanvas = (mode: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom') => {
    const patch: Record<string, number> = {};
    if (mode === 'left') patch.x = 0;
    if (mode === 'center') patch.x = Math.round((doc.size.w - node.w) / 2);
    if (mode === 'right') patch.x = doc.size.w - node.w;
    if (mode === 'top') patch.y = 0;
    if (mode === 'middle') patch.y = Math.round((doc.size.h - node.h) / 2);
    if (mode === 'bottom') patch.y = doc.size.h - node.h;
    set(patch, 'align');
  };

  const isText = kind === 'text';
  const isImage = kind === 'image';
  const isContainer = kind === 'frame' || kind === 'group';
  const isShape = kind === 'polygon' || kind === 'star';

  return (
      <div className="panel-body" ref={bodyRef}>
        <ContextHint kind={kind} count={1} name={node.name} onJump={jump} />

        <div className="insp-actions">
          {toolBtn('copy', 'Дублировать (Ctrl+D)', duplicate)}
          {toolBtn('file', 'Копировать (Ctrl+C)', doCopy)}
          {toolBtn('replace', 'Вставить (Ctrl+V)', () => void doPaste())}
          {toolBtn('flipH', 'Зеркало по горизонтали', () => set({ flipX: !node.flipX }, 'flip'), !!node.flipX)}
          {toolBtn('flipV', 'Зеркало по вертикали', () => set({ flipY: !node.flipY }, 'flip'), !!node.flipY)}
          {toolBtn('toFront', 'На передний план', () => move('front'))}
          {toolBtn('toBack', 'На задний план', () => move('back'))}
          {toolBtn('eyeOff', 'Скрыть', () => set({ visible: !node.visible }, 'visibility'))}
          {toolBtn(
            node.locked ? 'lock' : 'unlock',
            node.locked ? 'Разблокировать' : 'Заблокировать',
            () => set({ locked: !node.locked }, 'lock'),
            !!node.locked
          )}
          {otherSheets.length > 0
            ? toolBtn('layers', 'Перенести на другой лист', () => setSheetsOpen((v) => !v), sheetsOpen)
            : null}
          {toolBtn('trash', 'Удалить (Del)', () => {
            commit(removeNode(doc, node.id), 'delete');
            select([]);
          })}
        </div>

        {sheetsOpen ? (
          <div className="field">
            <label>Перенести на лист</label>
            <div className="chip-row">
              {otherSheets.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className="chip"
                  onClick={() => {
                    commit(moveNodesToSheet(doc, selection, s.id, 'move'), 'move sheet');
                    setSheetsOpen(false);
                  }}
                >
                  {s.name} ({s.nodes.length})
                </button>
              ))}
              {otherSheets.length === 0 ? (
                <span className="hint-line">Других листов пока нет</span>
              ) : null}
            </div>
          </div>
        ) : null}

        {isText
          ? sec(
              'content',
              'Текст и шрифт',
              <>
                <div className="field">
                  <label>Текст</label>
                  <textarea
                    rows={4}
                    value={text.text}
                    onChange={(e) => set({ text: e.target.value }, 'text')}
                  />
                </div>
                <div className="row">
                  <div className="field">
                    <label>Размер</label>
                    <input
                      type="number"
                      value={text.fontSize}
                      onChange={(e) => set({ fontSize: num(e.target.value, text.fontSize) })}
                    />
                  </div>
                  <div className="field">
                    <label>Вес</label>
                    <input
                      type="number"
                      step="100"
                      value={text.fontWeight}
                      onChange={(e) => set({ fontWeight: num(e.target.value, text.fontWeight) })}
                    />
                  </div>
                </div>
                <div className="field">
                  <label>Шрифт</label>
                  <select
                    value={text.fontFamily}
                    onChange={(e) => set({ fontFamily: e.target.value }, 'font')}
                  >
                    {!FONTS.includes(text.fontFamily) && (
                      <option value={text.fontFamily}>
                        {text.fontFamily.split(',')[0].replace(/['"]/g, '')}
                      </option>
                    )}
                    {FONTS.map((f) => (
                      <option key={f} value={f}>
                        {f.split(',')[0].replace(/['"]/g, '')}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="row">
                  <div className="field">
                    <label>Межбуквенный</label>
                    <input
                      type="number"
                      step="0.1"
                      value={(node as unknown as { letterSpacing?: number }).letterSpacing ?? 0}
                      onChange={(e) => set({ letterSpacing: num(e.target.value, 0) }, 'typography')}
                    />
                  </div>
                  <div className="field">
                    <label>Капс</label>
                    <input
                      type="checkbox"
                      checked={!!(node as unknown as { uppercase?: boolean }).uppercase}
                      onChange={(e) => set({ uppercase: e.target.checked }, 'typography')}
                    />
                  </div>
                </div>
                <div className="row">
                  <div className="field">
                    <label>Интерлиньяж</label>
                    <input
                      type="number"
                      step="0.05"
                      min="0.6"
                      max="3"
                      value={text.lineHeight}
                      onChange={(e) => set({ lineHeight: num(e.target.value, text.lineHeight) })}
                    />
                  </div>
                  <div className="field">
                    <label>Выравнивание</label>
                    <select value={text.align} onChange={(e) => set({ align: e.target.value }, 'text')}>
                      <option value="left">По левому краю</option>
                      <option value="center">По центру</option>
                      <option value="right">По правому краю</option>
                    </select>
                  </div>
                </div>
              </>
            )
          : null}

        {isImage
          ? sec(
              'image',
              'Картинка и кадр',
              <>
                <div className="field">
                  <label>Файл</label>
                  <div className="insp-tools">
                    <button
                      className="insp-btn wide"
                      type="button"
                      onClick={() => fileRef.current?.click()}
                    >
                      <Icon name="replace" size={18} />
                      Заменить
                    </button>
                    <input
                      ref={fileRef}
                      type="file"
                      accept="image/*"
                      hidden
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void replaceImage(file);
                        e.target.value = '';
                      }}
                    />
                  </div>
                </div>
                <div className="field">
                  <label>Вписать</label>
                  <div className="insp-tools">
                    <button
                      type="button"
                      className={'insp-btn wide' + ((image.fit ?? 'cover') === 'cover' ? ' active' : '')}
                      onClick={() => set({ fit: 'cover' }, 'fit')}
                    >
                      Заполнить
                    </button>
                    <button
                      type="button"
                      className={'insp-btn wide' + (image.fit === 'contain' ? ' active' : '')}
                      onClick={() => set({ fit: 'contain' }, 'fit')}
                    >
                      Вписать
                    </button>
                  </div>
                </div>
                <div className="field">
                  <label>Фильтры</label>
                  <div className="chip-row">
                    {FILTERS.map((f) => (
                      <button
                        key={f.label}
                        type="button"
                        className={'chip' + ((node.filters ?? null) === f.value ? ' active' : '')}
                        onClick={() => set({ filters: f.value }, 'filter')}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="field">
                  <label>Кадрирование</label>
                  <div className="row">
                    <div className="field">
                      <label>Масштаб</label>
                      <input
                        type="number"
                        step="0.05"
                        min="0.1"
                        max="8"
                        value={node.zoom ?? 1}
                        onChange={(e) => set({ zoom: num(e.target.value, 1) }, 'crop')}
                      />
                    </div>
                    <div className="field">
                      <label>Сдвиг X</label>
                      <input
                        type="number"
                        value={Math.round(node.offsetX ?? 0)}
                        onChange={(e) => set({ offsetX: num(e.target.value, 0) }, 'crop')}
                      />
                    </div>
                  </div>
                  <div className="row">
                    <div className="field">
                      <label>Сдвиг Y</label>
                      <input
                        type="number"
                        value={Math.round(node.offsetY ?? 0)}
                        onChange={(e) => set({ offsetY: num(e.target.value, 0) }, 'crop')}
                      />
                    </div>
                    <div className="field">
                      <label>&nbsp;</label>
                      <button
                        type="button"
                        className="insp-btn wide"
                        onClick={() => set({ zoom: 1, offsetX: 0, offsetY: 0 }, 'crop')}
                      >
                        Сбросить
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )
          : null}

        {isImage
          ? sec(
              'image-photo',
              'Работа с фото',
              <PhotoTools
                key={'photo-' + node.id}
                src={image.src}
                onResult={(nextSrc, note, dims) => {
                  if (
                    dims &&
                    dims.fromW > 0 &&
                    dims.fromH > 0 &&
                    (dims.w !== dims.fromW || dims.h !== dims.fromH)
                  ) {
                    const nw = Math.round((node.w * dims.w) / dims.fromW);
                    const nh = Math.round((node.h * dims.h) / dims.fromH);
                    set(
                      {
                        src: nextSrc,
                        w: nw,
                        h: nh,
                        x: Math.round((node.x - (nw - node.w) / 2) * 100) / 100,
                        y: Math.round((node.y - (nh - node.h) / 2) * 100) / 100
                      },
                      note || 'фото'
                    );
                    return;
                  }
                  set({ src: nextSrc }, note || 'фото');
                }}
              />
            )
          : null}

        {isImage
          ? sec(
              'image-style',
              'Стиль и маски',
              <StyleTools
                key={'style-' + node.id}
                src={image.src}
                onResult={(nextSrc, note) => {
                  set({ src: nextSrc }, note || 'стиль');
                }}
              />
            )
          : null}

        {isImage
          ? sec(
              'image-color',
              'Фильтры и цвет',
              <ColorTools
                key={'color-' + node.id}
                src={image.src}
                onResult={(nextSrc, note) => {
                  set({ src: nextSrc }, note || 'фильтр');
                }}
              />
            )
          : null}

        {isContainer
          ? sec(
              'layout',
              'Раскладка',
              <LayoutSection key={node.id} node={node} onChange={set} plain />
            )
          : null}

        {isShape
          ? sec(
              'shape',
              'Геометрия',
              <div className="row">
                {kind === 'polygon' ? (
                  <div className="field">
                    <label>Сторон</label>
                    <input
                      type="number"
                      min={3}
                      max={20}
                      value={node.sides ?? 6}
                      onChange={(e) =>
                        set(
                          { sides: Math.max(3, Math.min(20, Math.round(num(e.target.value, 6)))) },
                          'shape'
                        )
                      }
                    />
                  </div>
                ) : null}
                {kind === 'star' ? (
                  <>
                    <div className="field">
                      <label>Лучей</label>
                      <input
                        type="number"
                        min={3}
                        max={20}
                        value={node.points ?? 5}
                        onChange={(e) =>
                          set(
                            { points: Math.max(3, Math.min(20, Math.round(num(e.target.value, 5)))) },
                            'shape'
                          )
                        }
                      />
                    </div>
                    <div className="field">
                      <label>Глубина</label>
                      <input
                        type="number"
                        step="0.05"
                        min={0.05}
                        max={0.95}
                        value={node.innerRatio ?? 0.45}
                        onChange={(e) =>
                          set(
                            { innerRatio: Math.max(0.05, Math.min(0.95, num(e.target.value, 0.45))) },
                            'shape'
                          )
                        }
                      />
                    </div>
                  </>
                ) : null}
              </div>
            )
          : null}

        {sec(
          'fill',
          'Заливка и обводка',
          <>
            <div className="field">
              <label>Заливка</label>
              <div className="row">
                <input
                  type="color"
                  value={normalizeColor(node.fill)}
                  onChange={(e) => set({ fill: e.target.value })}
                />
                <input
                  value={node.fill ?? ''}
                  placeholder="none"
                  onChange={(e) => set({ fill: e.target.value || null })}
                />
              </div>
            </div>
            <div className="field">
              <label>Обводка</label>
              <div className="row">
                <input
                  type="color"
                  value={normalizeColor(node.stroke)}
                  onChange={(e) => set({ stroke: e.target.value })}
                />
                <input
                  value={node.stroke ?? ''}
                  placeholder="none"
                  onChange={(e) => set({ stroke: e.target.value || null })}
                />
              </div>
            </div>
            <div className="row">
              <div className="field">
                <label>Толщина</label>
                <input
                  type="number"
                  value={node.strokeWidth}
                  onChange={(e) => set({ strokeWidth: num(e.target.value, node.strokeWidth) })}
                />
              </div>
              <div className="field">
                <label>Радиус</label>
                <input
                  type="number"
                  value={node.radius}
                  onChange={(e) => set({ radius: num(e.target.value, node.radius) })}
                />
              </div>
            </div>
          </>
        )}

        {sec(
          'fx',
          'Тень и эффекты',
          <>
            <div className="field">
              <label>Градиент</label>
              <div className="row">
                <input
                  type="color"
                  value={gradFrom}
                  onChange={(e) => setGradient(e.target.value, gradTo, gradAngle)}
                />
                <input
                  type="color"
                  value={gradTo}
                  onChange={(e) => setGradient(gradFrom, e.target.value, gradAngle)}
                />
                <div className="field">
                  <label>Угол</label>
                  <input
                    type="number"
                    value={gradAngle}
                    onChange={(e) => setGradient(gradFrom, gradTo, num(e.target.value, 135))}
                  />
                </div>
              </div>
            </div>
            <div className="row">
              <div className="field">
                <label>Тень</label>
                <input
                  type="checkbox"
                  checked={!!node.shadow}
                  onChange={(e) =>
                    set(
                      { shadow: e.target.checked ? '0px 8px 24px rgba(16,24,40,0.16)' : undefined },
                      'shadow'
                    )
                  }
                />
              </div>
              <div className="field">
                <label>Пунктир</label>
                <input
                  value={node.dash ?? ''}
                  placeholder="6 4"
                  onChange={(e) => set({ dash: e.target.value || undefined }, 'dash')}
                />
              </div>
            </div>
            <div className="row">
              <div className="field">
                <label>Стекло (размытие)</label>
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={node.glass ?? 0}
                  onChange={(e) => set({ glass: Math.max(0, num(e.target.value, node.glass ?? 0)) })}
                />
              </div>
            </div>
          </>
        )}

        {sec(
          'geom',
          'Размер и позиция',
          <>
            <div className="field">
              <label>Имя</label>
              <input value={node.name} onChange={(e) => set({ name: e.target.value }, 'rename')} />
            </div>
            <div className="row">
              <div className="field">
                <label>X</label>
                <input
                  type="number"
                  value={Math.round(node.x)}
                  onChange={(e) => set({ x: num(e.target.value, node.x) })}
                />
              </div>
              <div className="field">
                <label>Y</label>
                <input
                  type="number"
                  value={Math.round(node.y)}
                  onChange={(e) => set({ y: num(e.target.value, node.y) })}
                />
              </div>
            </div>
            <div className="row">
              <div className="field">
                <label>Ш</label>
                <input
                  type="number"
                  value={Math.round(node.w)}
                  onChange={(e) => set({ w: Math.max(1, num(e.target.value, node.w)) })}
                />
              </div>
              <div className="field">
                <label>В</label>
                <input
                  type="number"
                  value={Math.round(node.h)}
                  onChange={(e) => set({ h: Math.max(1, num(e.target.value, node.h)) })}
                />
              </div>
            </div>
            <div className="row">
              <div className="field">
                <label>Поворот</label>
                <input
                  type="number"
                  value={Math.round(node.rotation)}
                  onChange={(e) => set({ rotation: num(e.target.value, node.rotation) })}
                />
              </div>
              <div className="field">
                <label>Прозрачность</label>
                <input
                  type="number"
                  step="0.05"
                  min="0"
                  max="1"
                  value={node.opacity}
                  onChange={(e) => set({ opacity: num(e.target.value, node.opacity) })}
                />
              </div>
            </div>
            <div className="field">
              <label>Выровнять по холсту</label>
              <div className="insp-tools">
                {toolBtn('alignLeft', 'К левому краю холста', () => alignCanvas('left'))}
                {toolBtn('alignCenter', 'По центру холста', () => alignCanvas('center'))}
                {toolBtn('alignRight', 'К правому краю холста', () => alignCanvas('right'))}
                {toolBtn('alignTop', 'К верху холста', () => alignCanvas('top'))}
                {toolBtn('alignMiddle', 'По середине холста', () => alignCanvas('middle'))}
                {toolBtn('alignBottom', 'К низу холста', () => alignCanvas('bottom'))}
              </div>
            </div>
          </>
        )}

        {isText
          ? sec('fontgen', 'Креативный шрифт', <FontGen key={'fg-' + node.id} ids={selection} plain />)
          : null}

        {sec('anim', 'Анимация', <AnimTools key={'anim-' + node.id} ids={selection} plain />)}

        {sec('frame-gen', 'Рамка макета', <FrameGen key={'frame-' + node.id} ids={selection} plain />)}

        {sec(
          'adv',
          'Точные настройки',
          <>
            <div className="field">
              <label>Деформация</label>
              <div className="row">
                <div className="field">
                  <label>Сдвиг X</label>
                  <input
                    type="number"
                    min={-80}
                    max={80}
                    value={node.skewX ?? 0}
                    onChange={(e) => set({ skewX: num(e.target.value, 0) }, 'skew')}
                  />
                </div>
                <div className="field">
                  <label>Сдвиг Y</label>
                  <input
                    type="number"
                    min={-80}
                    max={80}
                    value={node.skewY ?? 0}
                    onChange={(e) => set({ skewY: num(e.target.value, 0) }, 'skew')}
                  />
                </div>
              </div>
            </div>
            <div className="field">
              <label>Формула</label>
              <div className="row">
                <div className="field">
                  <select value={formulaField} onChange={(e) => setFormulaField(e.target.value)}>
                    <option value="w">Ширина</option>
                    <option value="h">Высота</option>
                    <option value="x">X</option>
                    <option value="y">Y</option>
                    <option value="radius">Радиус</option>
                    <option value="rotation">Поворот</option>
                    <option value="opacity">Прозрачность</option>
                    <option value="fontSize">Кегль</option>
                  </select>
                </div>
                <div className="field">
                  <input
                    placeholder="w * 1.5"
                    value={formula}
                    onChange={(e) => setFormula(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') applyFormula();
                    }}
                  />
                </div>
                <button className="insp-btn" type="button" onClick={applyFormula}>
                  <Icon name="check" size={16} />
                </button>
              </div>
              <div className="hint-line">
                Переменные: w, h, x, y, r, a, o, fs. Функции: min, max, abs, round, sqrt, sin, cos.
              </div>
            </div>
          </>
        )}
      </div>
  );
}

function normalizeColor(v: string | null): string {
  if (!v) return '#000000';
  if (/^#[0-9a-f]{6}$/i.test(v)) return v;
  if (/^#[0-9a-f]{3}$/i.test(v)) {
    return '#' + v.slice(1).split('').map((c) => c + c).join('');
  }
  return '#000000';
}
