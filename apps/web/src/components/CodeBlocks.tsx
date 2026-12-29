import { htmlMove, htmlOutline, normalizeCode, partList, setSheetCode, sheetCode, syncParts, type CodePartBlock } from '@panel/core';
import { useEditor } from '../state';
import Icon from './Icon';

/**
 * Порядок блоков кодовой страницы: список частей (если лист разбит на части)
 * или блоков верхнего уровня разметки с кнопками «выше» / «ниже».
 * Перестановка идёт в ядро (htmlMove / syncParts), правка попадает в историю.
 */
export default function CodeBlocks() {
  const doc = useEditor((s) => s.doc);
  const commit = useEditor((s) => s.commit);
  const code = sheetCode(doc);
  if (!code || (!code.html && !code.css && !code.js && !partList(code).length)) return null;

  const parts = partList(code);
  const blocks = parts.length ? [] : htmlOutline(code.html, 40);
  const total = parts.length || blocks.length;

  const movePart = (from: number, dir: -1 | 1) => {
    const to = from + dir;
    if (to < 0 || to >= parts.length) return;
    const list = parts.slice();
    const moved = list[from];
    list[from] = list[to];
    list[to] = moved;
    commit(setSheetCode(doc, normalizeCode(syncParts(code, list))), 'part move');
  };

  const moveBlock = (selector: string, dir: -1 | 1) => {
    const res = htmlMove(code.html, selector, '', dir < 0 ? 'up' : 'down');
    if (!res.next) return;
    commit(setSheetCode(doc, normalizeCode({ ...code, html: res.next })), 'code move');
  };

  return (
    <div className="code-blocks" data-code-order>
      <div className="cb-head">
        <span className="cb-title">{parts.length ? 'Порядок частей страницы' : 'Порядок блоков страницы'}</span>
        <span className="cb-count">{total}</span>
      </div>
      {total ? (
        <div className="cb-list">
          {parts.length
            ? parts.map((p: CodePartBlock, i) => (
                <div className="cb-row" key={p.id} data-part={p.id}>
                  <span className="cb-num">{i + 1}</span>
                  <span className="cb-name" title={p.name}>
                    {p.name}
                  </span>
                  <button
                    type="button"
                    className="cb-btn"
                    data-move="up"
                    disabled={i === 0}
                    onClick={() => movePart(i, -1)}
                    title="Переместить выше"
                    aria-label={'Выше: ' + p.name}
                  >
                    <Icon name="chevronUp" size={13} />
                  </button>
                  <button
                    type="button"
                    className="cb-btn"
                    data-move="down"
                    disabled={i === parts.length - 1}
                    onClick={() => movePart(i, 1)}
                    title="Переместить ниже"
                    aria-label={'Ниже: ' + p.name}
                  >
                    <Icon name="chevronDown" size={13} />
                  </button>
                </div>
              ))
            : blocks.map((b, i) => (
                <div className="cb-row" key={b.selector + ':' + i} data-selector={b.selector}>
                  <span className="cb-num">{i + 1}</span>
                  <span className="cb-name" title={b.selector + ' · ' + b.label}>
                    {b.label || b.tag}
                  </span>
                  <button
                    type="button"
                    className="cb-btn"
                    data-move="up"
                    disabled={i === 0}
                    onClick={() => moveBlock(b.selector, -1)}
                    title="Переместить выше"
                    aria-label={'Выше: ' + (b.label || b.selector)}
                  >
                    <Icon name="chevronUp" size={13} />
                  </button>
                  <button
                    type="button"
                    className="cb-btn"
                    data-move="down"
                    disabled={i === blocks.length - 1}
                    onClick={() => moveBlock(b.selector, 1)}
                    title="Переместить ниже"
                    aria-label={'Ниже: ' + (b.label || b.selector)}
                  >
                    <Icon name="chevronDown" size={13} />
                  </button>
                </div>
              ))}
        </div>
      ) : (
        <div className="cb-empty">Блоков верхнего уровня не нашлось — разметка без секций.</div>
      )}
    </div>
  );
}
