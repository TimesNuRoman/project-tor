import { useMemo, useState } from 'react';
import { wsBase, wsParents, wsTree } from '@panel/core';
import Icon from './Icon';
import { useDevStudio } from '../lib/devStudio';

type Mode = 'none' | 'file' | 'folder' | 'rename' | 'move';

/**
 * Дерево файлов проекта: папки и файлы с вложенностью, создание/удаление/
 * переименование/перенос. Каждое действие — шаг истории с откатом.
 */
export default function DevTree() {
  const project = useDevStudio((s) => s.project);
  const active = useDevStudio((s) => s.active);
  const select = useDevStudio((s) => s.select);
  const createFile = useDevStudio((s) => s.createFile);
  const createFolder = useDevStudio((s) => s.createFolder);
  const renamePath = useDevStudio((s) => s.renamePath);
  const movePath = useDevStudio((s) => s.movePath);
  const removePath = useDevStudio((s) => s.removePath);
  const setFlash = useDevStudio((s) => s.setFlash);
  const linked = useDevStudio((s) => s.linked);

  const rows = useMemo(() => wsTree(project), [project]);
  const files = useMemo(() => Object.values(project.entries).filter((e) => e.kind === 'file').length, [project]);
  const bytes = useMemo(() => Object.values(project.entries).reduce((n, e) => n + (e.kind === 'file' ? e.content.length : 0), 0), [project]);

  const [mode, setMode] = useState<Mode>('none');
  const [value, setValue] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const visible = useMemo(() => {
    if (!collapsed.size) return rows;
    return rows.filter((r) => wsParents(r.path).every((p) => !collapsed.has(p)));
  }, [rows, collapsed]);

  const start = (m: Mode) => {
    if ((m === 'rename' || m === 'move') && !active) return;
    setMode(m === mode ? 'none' : m);
    setValue(m === 'rename' && active ? wsBase(active) : m === 'move' && active ? active : '');
  };

  const cancel = () => {
    setMode('none');
    setValue('');
  };

  const submit = () => {
    const v = value.trim();
    if (!v) return;
    let err: string | null = null;
    if (mode === 'file') err = createFile(v);
    else if (mode === 'folder') err = createFolder(v);
    else if (mode === 'rename' && active) err = renamePath(active, v);
    else if (mode === 'move' && active) err = movePath(active, v);
    if (err) {
      setFlash(err);
      return;
    }
    cancel();
  };

  const remove = () => {
    if (!active) return;
    const err = removePath(active);
    if (err) setFlash(err);
  };

  const toggleDir = (path: string) => {
    setCollapsed((cur) => {
      const next = new Set(cur);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const placeholder =
    mode === 'file'
      ? 'Например: src/utils.js'
      : mode === 'folder'
        ? 'Например: src/components'
        : mode === 'rename'
          ? 'Новое имя'
          : 'Новый путь: src/новый-файл.js';

  return (
    <div className="dev-tree">
      <div className="dev-pane-head">
        <span className="dev-pane-title">Файлы</span>
        <span className="dev-muted">{files}</span>
      </div>
      <div className="dev-tree-bar">
        <button className="dev-icon-btn" data-dev="new-file" title="Новый файл" aria-label="Новый файл" onClick={() => start('file')}>
          <Icon name="plus" size={15} />
        </button>
        <button className="dev-icon-btn" data-dev="new-folder" title="Новая папка" aria-label="Новая папка" onClick={() => start('folder')}>
          <Icon name="folder" size={15} />
        </button>
        <button className="dev-icon-btn" data-dev="rename" title="Переименовать" aria-label="Переименовать" disabled={!active} onClick={() => start('rename')}>
          <Icon name="pencil" size={15} />
        </button>
        <button className="dev-icon-btn" data-dev="move" title="Перенести" aria-label="Перенести" disabled={!active} onClick={() => start('move')}>
          <Icon name="arrowRight" size={15} />
        </button>
        <button className="dev-icon-btn danger" data-dev="delete" title="Удалить" aria-label="Удалить" disabled={!active} onClick={remove}>
          <Icon name="trash" size={15} />
        </button>
      </div>
      {mode !== 'none' ? (
        <form
          className="dev-tree-form"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <span className="dev-tree-form-label">
            {mode === 'file' ? 'Файл' : mode === 'folder' ? 'Папка' : mode === 'rename' ? 'Имя' : 'Куда'}
          </span>
          <input
            className="dev-input"
            data-dev="path-input"
            autoFocus
            value={value}
            placeholder={placeholder}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') cancel();
            }}
          />
          <div className="dev-tree-form-row">
            <button className="dev-btn primary small" type="submit" data-dev="path-ok">
              <Icon name="check" size={14} />
              Готово
            </button>
            <button className="dev-btn small" type="button" data-dev="path-cancel" onClick={cancel}>
              Отмена
            </button>
          </div>
        </form>
      ) : null}
      <div className="dev-tree-list" data-dev="tree">
        {visible.map((r) => {
          const isActive = !r.dir && active === r.path;
          const closed = r.dir && collapsed.has(r.path);
          return (
            <button
              key={r.path}
              type="button"
              className={'dev-row' + (r.dir ? ' is-dir' : '') + (isActive ? ' is-active' : '')}
              style={{ paddingLeft: 8 + r.depth * 14 }}
              data-path={r.path}
              data-kind={r.dir ? 'dir' : 'file'}
              title={r.path}
              onClick={() => (r.dir ? toggleDir(r.path) : select(r.path))}
            >
              <span className="dev-row-ico">
                <Icon name={r.dir ? 'folder' : 'file'} size={14} />
              </span>
              <span className="dev-row-name">{r.name}</span>
              {!r.dir && linked[r.path] ? (
                <span
                  className={'dev-link-dot' + (linked[r.path] === 'ro' ? ' is-ro' : '')}
                  title={linked[r.path] === 'ro' ? 'снимок блочного листа макета' : 'файл активного листа макета'}
                />
              ) : null}
              {r.dir ? <span className="dev-row-meta">{closed ? '›' : ''}</span> : null}
            </button>
          );
        })}
      </div>
      <div className="dev-tree-foot">
        <span>{files} файлов</span>
        <span>{bytes} симв.</span>
      </div>
    </div>
  );
}
