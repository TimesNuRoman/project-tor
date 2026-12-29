import { useEditor } from '../state';
import Icon from './Icon';

export default function ZoomControls({ onFit }: { onFit: () => void }) {
  const viewport = useEditor((s) => s.viewport);
  const setViewport = useEditor((s) => s.setViewport);
  const zoom = viewport.zoom;
  const set = (next: number) => setViewport({ zoom: Math.min(4, Math.max(0.05, next)) });

  return (
    <div className="zoom-controls">
      <button className="icon-btn" onClick={() => set(zoom / 1.25)} title="Уменьшить">
        <Icon name="minus" size={20} />
      </button>
      <button className="zoom-value" onClick={() => set(1)} title="100%">
        {Math.round(zoom * 100)}%
      </button>
      <button className="icon-btn" onClick={() => set(zoom * 1.25)} title="Увеличить">
        <Icon name="plus" size={20} />
      </button>
      <button className="icon-btn" onClick={onFit} title="Вписать холст">
        <Icon name="frame" size={20} />
      </button>
    </div>
  );
}
