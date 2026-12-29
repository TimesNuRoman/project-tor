import { createPortal } from 'react-dom';
import Icon from './Icon';
import LocalModels from './LocalModels';

/**
 * Окно «Локальные модели» из выбора модели: та же настройка, что и в
 * «Настройки → Локальные модели», только в модальном окне.
 */
export default function LocalModelsSheet({ onClose }: { onClose: () => void }) {
  return createPortal(
    <div className="lm-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="lm-sheet">
        <header className="lm-head">
          <div className="lm-title">Локальные модели</div>
          <button className="lm-close" onClick={onClose} title="Закрыть">
            <Icon name="close" size={18} />
          </button>
        </header>
        <LocalModels onPicked={() => onClose()} />
      </div>
    </div>,
    document.body
  );
}
