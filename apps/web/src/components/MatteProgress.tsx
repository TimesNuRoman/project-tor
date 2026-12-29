import { useMatteStatus } from '../lib/neuralMatte';

function mb(bytes: number): string {
  return (bytes / 1048576).toFixed(1).replace('.', ',');
}

/**
 * Плашка прогресса нейросетевого вырезания фона: загрузка модели (один раз)
 * и выделение объекта. Видна поверх любого экрана, пока идёт работа.
 */
export default function MatteProgress() {
  const active = useMatteStatus((s) => s.active);
  const stage = useMatteStatus((s) => s.stage);
  const loaded = useMatteStatus((s) => s.loaded);
  const total = useMatteStatus((s) => s.total);
  if (!active) return null;
  let text = 'Нейросеть выделяет объект…';
  let pct = -1;
  if (stage === 'download') {
    pct = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : -1;
    text =
      total > 0
        ? 'Загрузка нейросети для фона: ' + mb(loaded) + ' из ' + mb(total) + ' МБ · ' + pct + '%'
        : 'Загрузка нейросети для фона: ' + mb(loaded) + ' МБ';
  } else if (stage === 'load') {
    text = 'Подготовка нейросети для фона…';
  }
  return (
    <div className="matte-pill" role="status" aria-live="polite">
      <span className="ps-spin" aria-hidden="true" />
      <span className="matte-text">{text}</span>
      {pct >= 0 ? (
        <span className="matte-bar" aria-hidden="true">
          <i style={{ width: pct + '%' }} />
        </span>
      ) : null}
    </div>
  );
}
