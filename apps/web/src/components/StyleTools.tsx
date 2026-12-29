import { useState } from 'react';
import { STYLE_PRESETS } from '@panel/core';
import Icon from './Icon';
import { applyStyleOp, type StyleOp } from '../lib/photoStyle';

interface Props {
  src: string;
  onResult: (src: string, note: string) => void;
}

type MaskKind = 'shape' | 'gradient' | 'luminance' | 'color';

/**
 * Стили и маски: готовые пресеты фильтра и четыре вида масок —
 * по форме, по градиенту, по свету и по цвету.
 */
export default function StyleTools({ src, onResult }: Props) {
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState<MaskKind>('shape');
  const [shape, setShape] = useState<'ellipse' | 'rect' | 'roundrect'>('ellipse');
  const [angle, setAngle] = useState(0);
  const [from, setFrom] = useState(0);
  const [to, setTo] = useState(1);
  const [feather, setFeather] = useState(12);
  const [threshold, setThreshold] = useState(0.6);
  const [maskColor, setMaskColor] = useState('#ffffff');
  const [tolerance, setTolerance] = useState(40);
  const [keep, setKeep] = useState(true);
  const [note, setNote] = useState('');

  const run = async (op: StyleOp, label: string) => {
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

  const maskOptions = () => ({
    kind,
    shape,
    angle,
    from,
    to,
    feather,
    threshold,
    color: maskColor,
    tolerance,
    keep,
    rect: { x: 0, y: 0, w: 1000, h: 1000 }
  });

  return (
    <div className="photo-style">
      <div className="field">
        <label>Стиль фото</label>
        <div className="style-grid">
          {STYLE_PRESETS.map((p) => (
            <button
              key={p.id}
              className="style-chip"
              title={p.hint}
              disabled={busy}
              onClick={() => void run({ kind: 'style', preset: p.id }, p.label)}
            >
              <span className="style-icon">{p.icon}</span>
              <span className="style-name">{p.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <label>Маска</label>
        <div className="insp-tools">
          {(
            [
              ['shape', 'По форме'],
              ['gradient', 'По градиенту'],
              ['luminance', 'По свету'],
              ['color', 'По цвету']
            ] as [MaskKind, string][]
          ).map(([k, label]) => (
            <button
              key={k}
              className={'insp-btn' + (kind === k ? ' active' : '')}
              disabled={busy}
              onClick={() => setKind(k)}
            >
              {label}
            </button>
          ))}
        </div>

        {kind === 'shape' ? (
          <div className="insp-tools">
            {(
              [
                ['ellipse', 'Овал'],
                ['rect', 'Прямоугольник'],
                ['roundrect', 'Скруглённый']
              ] as ['ellipse' | 'rect' | 'roundrect', string][]
            ).map(([s, label]) => (
              <button
                key={s}
                className={'insp-btn' + (shape === s ? ' active' : '')}
                disabled={busy}
                onClick={() => setShape(s)}
              >
                {label}
              </button>
            ))}
          </div>
        ) : null}

        {kind === 'gradient' ? (
          <>
            {slider('Угол градиента', angle, setAngle, 0, 360)}
            {slider('Начало', from, setFrom, 0, 100)}
            {slider('Конец', to, setTo, 0, 100)}
          </>
        ) : null}

        {kind === 'luminance' ? (
          slider('Порог света', threshold, setThreshold, 0, 100, 1)
        ) : null}

        {kind === 'color' ? (
          <>
            <input
              type="color"
              value={maskColor}
              onChange={(e) => setMaskColor(e.target.value)}
              title="Цвет маски"
            />
            {slider('Допуск', tolerance, setTolerance, 0, 160)}
          </>
        ) : null}

        {slider('Мягкость края', feather, setFeather, 0, 60)}

        <div className="insp-tools">
          <button
            className={'insp-btn' + (keep ? ' active' : '')}
            disabled={busy}
            onClick={() => setKeep(true)}
          >
            Оставить выбранное
          </button>
          <button
            className={'insp-btn' + (!keep ? ' active' : '')}
            disabled={busy}
            onClick={() => setKeep(false)}
          >
            Убрать выбранное
          </button>
        </div>

        <button
          className="insp-btn wide"
          disabled={busy}
          onClick={() => void run({ kind: 'mask', opts: maskOptions(), edit: 'grade' }, 'маска')}
        >
          <Icon name="sparkles" size={16} /> Применить маску
        </button>
        <button
          className="insp-btn wide"
          disabled={busy}
          onClick={() => void run({ kind: 'mask_layer', opts: maskOptions() }, 'слой маски')}
        >
          Сохранить маску слоем
        </button>
      </div>

      {note ? <div className="hint-line">{note}</div> : null}
    </div>
  );
}
