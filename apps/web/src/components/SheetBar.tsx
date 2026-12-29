import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { addSheet, listSheets, removeSheet, renameSheet, switchSheet } from '@panel/core';
import { useEditor } from '../state';
import Icon from './Icon';

/** Панель листов: выпадающий список — переключение, переименование, удаление. */
export default function SheetBar() {
  const doc = useEditor((s) => s.doc);
  const commit = useEditor((s) => s.commit);
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && el.closest('.sheet-menu')) return;
      setOpen(false);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  const sheets = listSheets(doc);
  const active = doc.activeSheetId ?? sheets[0]?.id;
  const current = sheets.find((s) => s.id === active) ?? sheets[0];

  const pick = (id: string) => {
    commit(switchSheet(doc, id), 'sheet');
    setOpen(false);
  };

  const create = () => {
    commit(addSheet(doc), 'new sheet');
    setOpen(false);
  };

  const startRename = (id: string, name: string) => {
    setRenaming(id);
    setDraft(name);
  };

  const saveRename = () => {
    if (renaming && draft.trim()) commit(renameSheet(doc, renaming, draft.trim()), 'rename sheet');
    setRenaming(null);
  };

  return (
    <>
      <div className="sheets-bar" onPointerDown={(e) => e.stopPropagation()}>
        <button
          ref={triggerRef}
          className="sheet-trigger"
          onClick={() => {
            setAnchor(triggerRef.current?.getBoundingClientRect() ?? null);
            setOpen((v) => !v);
          }}
          title="Листы документа"
        >
          <Icon name="layers" size={15} />
          <span className="sheet-current">{current?.name ?? 'Лист'}</span>
          <span className="sheet-count">{current?.nodes.length ?? 0}</span>
          <Icon name="chevronDown" size={14} />
        </button>
      </div>

      {open
        ? createPortal(
            <div
              className="sheet-menu"
              style={{
                position: 'fixed',
                top: Math.min((anchor?.bottom ?? 12) + 6, window.innerHeight - 340),
                left: Math.max(8, Math.min(anchor?.left ?? 12, window.innerWidth - 250))
              }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <div className="sheet-menu-title">Листы</div>
              {sheets.map((s) => (
                <div
                  key={s.id}
                  className={'sheet-menu-item' + (s.id === active ? ' active' : '')}
                  onClick={() => pick(s.id)}
                >
                  {renaming === s.id ? (
                    <input
                      className="sheet-input"
                      value={draft}
                      autoFocus
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setDraft(e.target.value)}
                      onBlur={saveRename}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') saveRename();
                        if (e.key === 'Escape') setRenaming(null);
                      }}
                    />
                  ) : (
                    <>
                      <span className="sheet-menu-name">{s.name}</span>
                      <span className="sheet-menu-count">{s.nodes.length}</span>
                      <button
                        className="sheet-menu-btn"
                        title="Переименовать"
                        onClick={(e) => {
                          e.stopPropagation();
                          startRename(s.id, s.name);
                        }}
                      >
                        <Icon name="pencil" size={14} />
                      </button>
                      {sheets.length > 1 && s.id !== active ? (
                        <button
                          className="sheet-menu-btn"
                          title="Удалить лист"
                          onClick={(e) => {
                            e.stopPropagation();
                            commit(removeSheet(doc, s.id), 'delete sheet');
                            setOpen(false);
                          }}
                        >
                          <Icon name="trash" size={14} />
                        </button>
                      ) : null}
                    </>
                  )}
                </div>
              ))}
              <button className="sheet-menu-add" onClick={create}>
                <Icon name="plus" size={15} />
                Новый лист
              </button>
            </div>,
            document.body
          )
        : null}
    </>
  );
}
