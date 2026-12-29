import { useState } from 'react';
import { FILTER_PRESETS } from '@panel/core';
import Icon from './Icon';
import { applyStyleOp, type StyleOp } from '../lib/photoStyle';

interface Props {
  src: string;
  onResult: (src: string, note: string) => void;
}

/** Частые пары «из → в» для перекраски: то, что просят чаще всего. */
const RECOLOR_PAIRS: { from: string; to: string; label: string }[] = [
  { from: '#3FBF4F', to: '#2A6FD0', label: 'Зелёный → синий' },
  { from: '#E0C63C', to: '#2FD0C0', label: 'Жёлтый → бирюза' },
  { from: '#4FA845', to: '#D07A22', label: 'Зелёный → оранжевый' },
  { from: '#2A6FD0', to: '#B0249B', label: 'Синий → фиолетовый' },
  { from: '#C8A24A', to: '#63C9A8', label: 'Тёплый → мята' }
];

/**
 * Фильтры и работа с цветом: готовые фильтры, поворот оттенка,
 * перекраска выбранного цвета и перестановка каналов.
 */
export default function ColorTools({ src, onResult }: Props) {
  const [busy, setBusy] = useState(false);
  const [degrees, setDegrees] = useState(120);
  const [from, setFrom] = useState('#3FBF4F');
  const [to, setTo] = useState('#2A6FD0');
  const [tolerance, setTolerance] = useState(15);
  const [amount, setAmount] = useState(100);
  const [note, setNote] = useState('');

  const run = async (op: StyleOp) => {
    setBusy(true);
    try {
      const res = await applyStyleOp(src, op);
      onResult(res.src, res.note);
      setNote(res.note);
    } catch (e) {
      setNote('Не вышло: ' + ((e as Error)?.message ?? 'ошибка'));
    } finally {
      setBusy(false);
    }
  };

  const slider = (
    label: string,
    value: number,
    set: (v: number) => void,
    min: number,
    max: number,
    step = 1
  ) => (
    <div className="field">
      <label>
        {label} — {value}
      </label>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => set(Number(e.target.value))}
      />
    </div>
  );

  return (
    <div className="photo-style">
      <div className="field">
        <label>Фильтры</label>
        <div className="style-grid">
          {FILTER_PRESETS.map((p) => (
            <button
              key={p.id}
              className="style-chip"
              title={p.hint}
              disabled={busy}
              onClick={() => void run({ kind: 'filter', preset: p.id })}
            >
              <span className="style-icon">{p.icon}</span>
              <span className="style-name">{p.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <label>Сдвиг оттенка</label>
        {slider('Сдвиг оттенка', degrees, setDegrees, -180, 180)}
        <div className="insp-tools">
          <button
            className="insp-btn"
            disabled={busy}
            title="Сдвинуть оттенок на +120°: зелёный станет синим"
            onClick={() => void run({ kind: 'hue', degrees: 120 })}
          >
            Оттенок +120°
          </button>
          <button
            className="insp-btn"
            disabled={busy}
            title="Сдвинуть оттенок на −120°: синий станет зелёным"
            onClick={() => void run({ kind: 'hue', degrees: -120 })}
          >
            Оттенок −120°
          </button>
        </div>
        <button
          className="insp-btn wide"
          disabled={busy}
          onClick={() => void run({ kind: 'hue', degrees })}
        >
          <Icon name="sparkles" size={16} /> Сдвинуть оттенок
        </button>
      </div>

      <div className="field">
        <label>Перекраска цвета</label>
        <div className="insp-tools">
          {RECOLOR_PAIRS.map((p) => (
            <button
              key={p.label}
              className="insp-btn"
              disabled={busy}
              title={p.from + ' → ' + p.to}
              onClick={() => {
                setFrom(p.from);
                setTo(p.to);
                void run({
                  kind: 'recolor',
                  from: p.from,
                  to: p.to,
                  tolerance: tolerance / 100,
                  amount: amount / 100
                });
              }}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="insp-tools">
          <label className="color-pair">
            <input
              type="color"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              title="Цвет, который меняем"
            />
            <span>из</span>
            <input
              type="color"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              title="Цвет, в который меняем"
            />
            <span>в</span>
          </label>
        </div>
        {slider('Разброс по оттенку', tolerance, setTolerance, 1, 100)}
        {slider('Сила', amount, setAmount, 0, 100)}
        <button
          className="insp-btn wide"
          disabled={busy}
          onClick={() =>
            void run({
              kind: 'recolor',
              from,
              to,
              tolerance: tolerance / 100,
              amount: amount / 100
            })
          }
        >
          <Icon name="sparkles" size={16} /> Перекрасить
        </button>
      </div>

      <div className="field">
        <label>Каналы</label>
        <div className="insp-tools">
          <button
            className="insp-btn"
            disabled={busy}
            onClick={() => void run({ kind: 'channels', r: 'b', g: 'g', b: 'r' })}
          >
            Поменять красный и синий
          </button>
          <button
            className="insp-btn"
            disabled={busy}
            onClick={() => void run({ kind: 'channels', r: 'g', g: 'r', b: 'b' })}
          >
            Поменять красный и зелёный
          </button>
          <button
            className="insp-btn"
            disabled={busy}
            onClick={() => void run({ kind: 'channels', r: 'g', g: 'b', b: 'r' })}
          >
            Сдвинуть каналы
          </button>
        </div>
      </div>

      {note ? <div className="hint-line">{note}</div> : null}
    </div>
  );
}
