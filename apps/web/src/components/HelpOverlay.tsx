const SHORTCUTS: [string, string][] = [
  ['V / H / F / R / O / L / T', 'выбор, панорама, фрейм, прямоугольник, эллипс, линия, текст'],
  ['Drag по холсту', 'перемещение холста (по умолчанию)'],
  ['Ctrl / Shift + drag', 'выделение рамкой'],
  ['Drag по объекту', 'перемещение объекта'],
  ['Пробел + drag / средняя кнопка', 'панорама холста'],
  ['Ctrl + колесо', 'зум к курсору'],
  ['Shift + колесо', 'горизонтальная прокрутка'],
  ['Shift + drag', 'движение по одной оси'],
  ['Alt + drag', 'дублирование узла'],
  ['Alt + клик', 'выбрать узел внутри контейнера'],
  ['Двойной клик по тексту', 'править текст на холсте'],
  ['Двойной клик по пустому месту', 'вписать холст'],
  ['Ctrl + Z / Ctrl + Shift + Z', 'отменить / повторить'],
  ['Ctrl + D', 'дублировать выделение'],
  ['Ctrl + A', 'выделить всё'],
  ['Ctrl + K', 'палитра команд'],
  ['Ctrl + Shift + A', 'свернуть / развернуть агента'],
  ['Стрелки / Shift + стрелки', 'сдвиг на 1 / 10 px'],
  ['Правый клик', 'контекстное меню узла'],
  ['Два пальца (тач)', 'зум и панорама, двойной тап — отмена']
];

export default function HelpOverlay({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return (
    <div className="palette-backdrop" onPointerDown={onClose}>
      <div className="help-card" onPointerDown={(e) => e.stopPropagation()}>
        <div className="help-head">
          <strong>Горячие клавиши и жесты</strong>
          <button className="tool" onClick={onClose}>
            Закрыть
          </button>
        </div>
        <div className="help-list">
          {SHORTCUTS.map(([k, d]) => (
            <div className="help-row" key={k}>
              <kbd>{k}</kbd>
              <span>{d}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
