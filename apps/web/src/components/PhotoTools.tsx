import { useState } from 'react';
import Icon from './Icon';
import { applyPhotoOp, type PhotoOp } from '../lib/photo';

export interface PhotoResultDims {
  w: number;
  h: number;
  fromW: number;
  fromH: number;
}

interface Props {
  /** Ссылка на картинку. */
  src: string;
  /** Что делать с результатом; dims передан, если холст картинки изменился (тень). */
  onResult: (src: string, note: string, dims?: PhotoResultDims) => void;
}

/**
 * Панель работы с фотографией: удаление фона, ретушь и коррекция.
 * Операции считаются в пикселях картинки, а не узла.
 */
export default function PhotoTools({ src, onResult }: Props) {
  const [busy, setBusy] = useState(false);
  const [tolerance, setTolerance] = useState(42);
  const [feather, setFeather] = useState(1);
  const [bgColor, setBgColor] = useState('#ffffff');
  const [mode, setMode] = useState<'auto' | 'color'>('auto');
  const [exposure, setExposure] = useState(0);
  const [contrast, setContrast] = useState(0);
  const [saturation, setSaturation] = useState(0);
  const [temperature, setTemperature] = useState(0);
  const [sharpen, setSharpen] = useState(0);
  const [vignette, setVignette] = useState(0);
  const [radius, setRadius] = useState(18);
  const [healX, setHealX] = useState(0);
  const [healY, setHealY] = useState(0);
  const [note, setNote] = useState('');

  const run = async (op: PhotoOp) => {
    setBusy(true);
    try {
      const res = await applyPhotoOp(src, op);
      const dims =
        res.width !== res.fromWidth || res.height !== res.fromHeight
          ? { w: res.width, h: res.height, fromW: res.fromWidth, fromH: res.fromHeight }
          : undefined;
      onResult(res.src, res.note, dims);
      setNote(res.note + ' Фона: ' + Math.round(res.background * 100) + '%.');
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
    step = 0.05
  ) => (
    <div className="field">
      <label>
        {label} — {Math.round(value * 100) || Math.round(value)}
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
    <div className="photo-tools">
      <div className="field">
        <label>Умные плагины</label>
        <div className="insp-tools">
          <button
            className="insp-btn"
            disabled={busy}
            title="Умное удаление фона: нейросеть ORMBG выделяет предмет по смыслу (модель скачается один раз, ~42 МБ)"
            onClick={() => void run({ kind: 'smart_bg', opts: {} })}
          >
            <Icon name="sparkles" size={15} /> Умный фон
          </button>
          <button
            className="insp-btn"
            disabled={busy}
            title="Умная коррекция цвета: баланс белого, автоуровни, вибрация"
            onClick={() => void run({ kind: 'auto_color', opts: {} })}
          >
            <Icon name="sparkles" size={15} /> Умный цвет
          </button>
        </div>
        <button
          className="insp-btn wide"
          disabled={busy}
          title="Умная тень объекта: вырезает объект (если нужно) и добавляет мягкую падающую тень"
          onClick={() => void run({ kind: 'object_shadow', opts: { opacity: 0.42 } })}
        >
          <Icon name="sparkles" size={15} /> Умная тень объекта
        </button>
      </div>

      <div className="field">
        <label>Удалить фон</label>
        <div className="insp-tools">
          <button
            className={'insp-btn' + (mode === 'auto' ? ' active' : '')}
            disabled={busy}
            onClick={() => setMode('auto')}
          >
            По краям
          </button>
          <button
            className={'insp-btn' + (mode === 'color' ? ' active' : '')}
            disabled={busy}
            onClick={() => setMode('color')}
          >
            По цвету
          </button>
        </div>
        {mode === 'color' ? (
          <input
            type="color"
            value={bgColor}
            onChange={(e) => setBgColor(e.target.value)}
            title="Цвет фона"
          />
        ) : null}
        {slider('Допуск', tolerance, setTolerance, 0, 160, 1)}
        {slider('Мягкий край', feather, setFeather, 0, 8, 1)}
        <button
          className="insp-btn wide"
          disabled={busy}
          onClick={() =>
            void run({
              kind: 'remove_bg',
              opts: { mode, color: bgColor, tolerance, feather }
            })
          }
        >
          <Icon name="sparkles" size={16} /> Снять фон
        </button>
      </div>

      <div className="field">
        <label>Ретушь пятна</label>
        <div className="row">
          <div className="field">
            <label>X</label>
            <input
              type="number"
              value={healX}
              onChange={(e) => setHealX(Number(e.target.value))}
            />
          </div>
          <div className="field">
            <label>Y</label>
            <input
              type="number"
              value={healY}
              onChange={(e) => setHealY(Number(e.target.value))}
            />
          </div>
        </div>
        {slider('Радиус', radius, setRadius, 2, 80, 1)}
        <button
          className="insp-btn wide"
          disabled={busy}
          onClick={() => void run({ kind: 'heal', opts: { x: healX, y: healY, radius } })}
        >
          Вылечить пятно
        </button>
      </div>

      <div className="field">
        <label>Коррекция</label>
        {slider('Экспозиция', exposure, setExposure, -1, 1)}
        {slider('Контраст', contrast, setContrast, -1, 1)}
        {slider('Насыщенность', saturation, setSaturation, -1, 1)}
        {slider('Температура', temperature, setTemperature, -1, 1)}
        {slider('Резкость', sharpen, setSharpen, 0, 2)}
        {slider('Виньетка', vignette, setVignette, 0, 1)}
        <button
          className="insp-btn wide"
          disabled={busy}
          onClick={() =>
            void run({
              kind: 'adjust',
              opts: { exposure, contrast, saturation, temperature, sharpen, vignette }
            })
          }
        >
          Применить коррекцию
        </button>
      </div>

      <div className="field">
        <label>Разрешение</label>
        <button
          className="insp-btn wide"
          disabled={busy}
          onClick={() => void run({ kind: 'upscale', factor: 2 })}
        >
          Увеличить ×2
        </button>
      </div>

      {note ? <div className="hint-line">{note}</div> : null}
    </div>
  );
}
