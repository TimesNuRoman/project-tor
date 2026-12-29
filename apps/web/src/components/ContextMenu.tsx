import type { CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import Icon, { type IconName } from './Icon';

export type ContextAction =
  | 'file'
  | 'workspace'
  | 'browser'
  | 'styles'
  | 'skills'
  | 'library'
  | 'code'
  | 'fontgen'
  | 'forum';

const ITEMS: { action: ContextAction; icon: IconName; label: string }[] = [
  { action: 'file', icon: 'pencil', label: 'Прикрепить фото или файл' },
  { action: 'workspace', icon: 'grid', label: 'Добавить из рабочей области' },
  { action: 'browser', icon: 'search', label: 'Импортировать из браузера' },
  { action: 'styles', icon: 'sparkles', label: 'Выбрать стиль' },
  { action: 'library', icon: 'grid', label: 'Библиотека дизайна' },
  { action: 'skills', icon: 'command', label: 'Выбрать навык' },
  { action: 'code', icon: 'code', label: 'Код листа (HTML/CSS/JS)' },
  { action: 'fontgen', icon: 'type', label: 'Генератор шрифтов' },
  { action: 'forum', icon: 'chat', label: 'Форум агентов' }
];

const MENU_HEIGHT = 306;

export default function ContextMenu({
  anchor,
  onPick,
  onClose
}: {
  anchor: DOMRect;
  onPick: (action: ContextAction) => void;
  onClose: () => void;
}) {
  const flip = anchor.bottom + MENU_HEIGHT > window.innerHeight;
  const style: CSSProperties = {
    left: Math.min(Math.max(12, window.innerWidth - 320), anchor.left)
  };
  if (flip) {
    style.bottom = Math.max(12, window.innerHeight - anchor.top + 10);
  } else {
    style.top = anchor.bottom + 8;
  }

  return createPortal(
    <div className="context-pop" style={style} onPointerDown={(e) => e.stopPropagation()}>
      <div className="context-title">Add to context</div>
      {ITEMS.map((item) => (
        <button key={item.action} onClick={() => onPick(item.action)}>
          <Icon name={item.icon} size={18} />
          {item.label}
        </button>
      ))}
    </div>,
    document.body
  );
}
