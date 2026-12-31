import { useEffect, useMemo, useRef, useState } from 'react';
import { exportHtml, exportSvg, type Document } from '@panel/core';
import { downloadText, localActiveId } from '../lib/persist';
import { designTitle, saveDesign } from '../lib/designFile';
import { openExportDialog } from '../lib/exportUi';
import { useEditor, type Tool } from '../state';
import { openAnimStudio } from '../lib/animUi';
import { openBackdrop, openBrandBook, openComposition, openDesignCode, openFontGen, openLettering } from '../lib/designUi';

export interface Command {
  id: string;
  title: string;
  hint?: string;
  run: () => void;
}

export default function CommandPalette({
  open,
  onClose,
  onOpenTab
}: {
  open: boolean;
  onClose: () => void;
  onOpenTab: (tab: 'props' | 'file') => void;
}) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const store = useEditor.getState;

  const doc: Document = useEditor((s) => s.doc);

  const commands = useMemo<Command[]>(() => {
    const s = store();
    const tool = (t: Tool) => () => s.setTool(t);
    return [
      { id: 'new', title: 'Новый дизайн', hint: 'Ctrl+Alt+N', run: () => s.newDoc() },
      { id: 'undo', title: 'Отменить', hint: 'Ctrl+Z', run: () => s.undo() },
      { id: 'redo', title: 'Повторить', hint: 'Ctrl+Shift+Z', run: () => s.redo() },
      { id: 'save-design', title: 'Сохранить .design', hint: 'Ctrl+S', run: () => saveDesign(store().doc) },
      {
        id: 'export-project',
        title: 'Экспорт проекта…',
        hint: 'PDF, PNG, SVG, HTML, .design',
        run: () => openExportDialog({ title: designTitle() || 'Проект', doc: store().doc, projectId: localActiveId() })
      },
      { id: 'export-html', title: 'Экспорт в HTML+CSS', run: () => downloadText('design.html', exportHtml(store().doc), 'text/html') },
      { id: 'export-svg', title: 'Экспорт в SVG', run: () => downloadText('design.svg', exportSvg(store().doc), 'image/svg+xml') },
      { id: 'anim-studio', title: 'Векторная анимация', run: () => openAnimStudio() },
      { id: 'brandbook', title: 'Бренд-бук', run: () => openBrandBook() },
      { id: 'design-code', title: 'Дизайн-код', run: () => openDesignCode() },
    { id: 'composition', title: 'Дизайнерские композиции', run: () => openComposition() },
      { id: 'backdrop', title: 'Подложки для фото', run: () => openBackdrop() },
      { id: 'lettering', title: 'Кастомизация шрифта', run: () => openLettering() },
      { id: 'fontgen', title: 'Генератор шрифтов', run: () => openFontGen() },
      { id: 'dev', title: 'Среда разработки: файлы, терминал, тесты, git', run: () => { location.hash = '#/app/dev'; } },
      { id: 'file', title: 'Файл и ключ MiniMax', run: () => onOpenTab('file') },
      { id: 'tool-select', title: 'Инструмент: выбор (V)', run: tool('select') },
      { id: 'tool-hand', title: 'Инструмент: панорама (H)', run: tool('hand') },
      { id: 'tool-frame', title: 'Инструмент: фрейм (F)', run: tool('frame') },
      { id: 'tool-rect', title: 'Инструмент: прямоугольник (R)', run: tool('rect') },
      { id: 'tool-ellipse', title: 'Инструмент: эллипс (O)', run: tool('ellipse') },
      { id: 'tool-line', title: 'Инструмент: линия (L)', run: tool('line') },
      { id: 'tool-text', title: 'Инструмент: текст (T)', run: tool('text') }
    ];
  }, [onOpenTab]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter((c) => c.title.toLowerCase().includes(q));
  }, [commands, query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setIndex(0);
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  if (!open) return null;

  const exec = (cmd?: Command) => {
    if (!cmd) return;
    cmd.run();
    onClose();
  };

  return (
    <div className="palette-backdrop" onPointerDown={onClose}>
      <div className="palette" onPointerDown={(e) => e.stopPropagation()}>
        <input
          ref={inputRef}
          value={query}
          placeholder="Команда… (например: экспорт, агент, эллипс)"
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setIndex((i) => Math.min(filtered.length - 1, i + 1));
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              setIndex((i) => Math.max(0, i - 1));
            }
            if (e.key === 'Enter') {
              e.preventDefault();
              exec(filtered[index]);
            }
            if (e.key === 'Escape') onClose();
          }}
        />
        <div className="palette-list">
          {filtered.map((c, i) => (
            <button
              key={c.id}
              className={'palette-item' + (i === index ? ' active' : '')}
              onMouseEnter={() => setIndex(i)}
              onClick={() => exec(c)}
            >
              <span>{c.title}</span>
              {c.hint ? <kbd>{c.hint}</kbd> : null}
            </button>
          ))}
          {filtered.length === 0 ? <div className="empty">Ничего не найдено</div> : null}
        </div>
      </div>
    </div>
  );
}
