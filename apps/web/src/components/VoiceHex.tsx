import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import { getNotifyPrefs, setNotifyPrefs, unlockAudio, useNotify } from '../lib/notify';
import {
  clampShape,
  DEFAULT_VOICE_SHAPE,
  isDefaultVoiceShape,
  shapeSpeedAt,
  speakNatural,
  stopSpeaking,
  VOICE_AXES,
  type VoiceShape
} from '../lib/tts';

/**
 * «Свой голос»: шестиугольник с шестью перетягиваемыми точками — скорость, тон,
 * яркость, характер, теплота и громкость. Одна настройка на весь Project Tor:
 * обычный чат, мини-чат и их голосовые звонки. Значение 0.5 — обычное звучание.
 */

const VB_W = 300;
const VB_H = 292;
const CX = 150;
const CY = 150;
const R = 82;
const RINGS = [0.25, 0.5, 0.75, 1];
const MIN_POINT = 0.04;

function axisAngle(i: number): number {
  return ((-90 + 60 * i) * Math.PI) / 180;
}

/** Подпись значения оси: скорость в «×», тон в полутонах, тембр в дБ, громкость в процентах. */
export function axisValueText(id: string, v: number): string {
  const x = Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0.5));
  const c = (x - 0.5) * 2;
  if (id === 'speed') return shapeSpeedAt(x).toFixed(2) + '×';
  if (id === 'pitch') {
    const st = Math.round(c * 5);
    return (st > 0 ? '+' : st < 0 ? '−' : '') + Math.abs(st) + ' пт';
  }
  if (id === 'warmth' || id === 'brightness' || id === 'character') {
    const db = Math.round(c * 9);
    return (db > 0 ? '+' : db < 0 ? '−' : '') + Math.abs(db) + ' дБ';
  }
  if (id === 'volume') return Math.round((0.6 + 0.8 * x) * 100) + '%';
  return '';
}

const LABELS: { x: number; y: number; anchor: 'start' | 'middle' | 'end' }[] = [
  { x: CX, y: 36, anchor: 'middle' },
  { x: 233, y: 102, anchor: 'start' },
  { x: 233, y: 200, anchor: 'start' },
  { x: CX, y: 262, anchor: 'middle' },
  { x: 67, y: 200, anchor: 'end' },
  { x: 67, y: 102, anchor: 'end' }
];

function pointAt(i: number, v: number): { x: number; y: number } {
  const a = axisAngle(i);
  const r = R * Math.max(MIN_POINT, Math.min(1, Number.isFinite(v) ? v : 0.5));
  return { x: CX + Math.cos(a) * r, y: CY + Math.sin(a) * r };
}

function ringPoints(f: number): string {
  const pts: string[] = [];
  for (let i = 0; i < VOICE_AXES.length; i++) {
    const a = axisAngle(i);
    pts.push((CX + Math.cos(a) * R * f).toFixed(1) + ',' + (CY + Math.sin(a) * R * f).toFixed(1));
  }
  return pts.join(' ');
}

export interface VoiceHexProps {
  shape: VoiceShape;
  onChange: (next: VoiceShape) => void;
  onPreview?: () => void;
  onReset?: () => void;
  compact?: boolean;
  /** Дымная завеса с прорезью-фигурой параметров (мрамор под ней виден только внутри фигуры). */
  fog?: boolean;
}

export function VoiceHex({ shape, onChange, onPreview, onReset, compact, fog }: VoiceHexProps) {
  const [active, setActive] = useState(-1);
  const dragRef = useRef(-1);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const cur = clampShape(shape);
  const fogRef = useRef<HTMLDivElement | null>(null);
  const fogUid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const fogBlurId = 'vh-fog-blur-' + fogUid;
  const fogMaskId = 'vh-fog-mask-' + fogUid;
  const [fogBox, setFogBox] = useState({ w: 0, h: 0 });
  const [holePts, setHolePts] = useState('');
  const curKey = cur.join(',');

  // Прорезь в дыме повторяет фигуру выбранных параметров: отверстие меряем по месту SVG.
  useEffect(() => {
    if (!fog) return;
    const compute = () => {
      const svg = svgRef.current;
      const fogEl = fogRef.current;
      if (!svg || !fogEl) return;
      const sr = svg.getBoundingClientRect();
      const fr = fogEl.getBoundingClientRect();
      if (sr.width < 2 || sr.height < 2 || fr.width < 2) return;
      setFogBox({ w: Math.round(fr.width), h: Math.round(fr.height) });
      setHolePts(
        VOICE_AXES.map((_, i) => {
          const p = pointAt(i, cur[i]);
          const x = sr.left - fr.left + (p.x / VB_W) * sr.width;
          const y = sr.top - fr.top + (p.y / VB_H) * sr.height;
          return x.toFixed(1) + ',' + y.toFixed(1);
        }).join(' ')
      );
    };
    compute();
    const t = window.setTimeout(compute, 260);
    window.addEventListener('resize', compute);
    window.addEventListener('scroll', compute, true);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('resize', compute);
      window.removeEventListener('scroll', compute, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fog, curKey]);

  const setAxis = (i: number, raw: number) => {
    const next = cur.slice() as VoiceShape;
    const val = Math.round(Math.min(1, Math.max(0, Number.isFinite(raw) ? raw : 0.5)) * 100) / 100;
    if (next[i] === val) return;
    next[i] = val;
    onChange(next);
  };

  const fromPointer = (clientX: number, clientY: number, i: number): number => {
    const svg = svgRef.current;
    if (!svg) return cur[i];
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return cur[i];
    const x = ((clientX - rect.left) / rect.width) * VB_W;
    const y = ((clientY - rect.top) / rect.height) * VB_H;
    const a = axisAngle(i);
    const proj = (x - CX) * Math.cos(a) + (y - CY) * Math.sin(a);
    return proj / R;
  };

  const onDown = (e: ReactPointerEvent<SVGGElement>, i: number) => {
    e.preventDefault();
    e.stopPropagation();
    dragRef.current = i;
    setActive(i);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* захват указателя не критичен */
    }
    setAxis(i, fromPointer(e.clientX, e.clientY, i));
  };

  const onMove = (e: ReactPointerEvent<SVGGElement>, i: number) => {
    if (dragRef.current !== i) return;
    setAxis(i, fromPointer(e.clientX, e.clientY, i));
  };

  const onUp = (e: ReactPointerEvent<SVGGElement>, i: number) => {
    if (dragRef.current !== i) return;
    dragRef.current = -1;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* захват уже снят */
    }
  };

  const onKey = (e: ReactKeyboardEvent<SVGGElement>, i: number) => {
    const step = e.shiftKey ? 0.1 : 0.04;
    let v = cur[i];
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') v += step;
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') v -= step;
    else if (e.key === 'Home') v = 0;
    else if (e.key === 'End') v = 1;
    else return;
    e.preventDefault();
    setActive(i);
    setAxis(i, v);
  };

  const shapePoints = VOICE_AXES.map((_, i) => {
    const p = pointAt(i, cur[i]);
    return p.x.toFixed(1) + ',' + p.y.toFixed(1);
  }).join(' ');

  return (
    <div className={'vh' + (compact ? ' is-compact' : '')} data-voice-hex="1" data-voice-hex-active={active >= 0 ? VOICE_AXES[active].id : ''}>
      {fog ? (
        <div className="vh-fog" ref={fogRef} data-voice-fog="1" aria-hidden="true">
          <svg
            width="100%"
            height="100%"
            viewBox={fogBox.w ? '0 0 ' + fogBox.w + ' ' + fogBox.h : undefined}
            preserveAspectRatio="none"
            focusable="false"
          >
            <defs>
              <filter id={fogBlurId} x="-25%" y="-25%" width="150%" height="150%">
                <feGaussianBlur stdDeviation="16" />
              </filter>
              <mask
                id={fogMaskId}
                maskUnits="userSpaceOnUse"
                x="0"
                y="0"
                width={fogBox.w || 1}
                height={fogBox.h || 1}
              >
                <rect x="0" y="0" width={fogBox.w || 1} height={fogBox.h || 1} fill="#ffffff" />
                {holePts ? <polygon points={holePts} fill="#000000" filter={'url(#' + fogBlurId + ')'} /> : null}
              </mask>
            </defs>
            {fogBox.w ? (
              <g mask={'url(#' + fogMaskId + ')'}>
                <rect className="vh-fog-veil" x="0" y="0" width={fogBox.w} height={fogBox.h} />
                <image
                  className="vh-fog-cloud is-a"
                  href="/brand/call-cloud.webp"
                  x="0"
                  y="0"
                  width={fogBox.w}
                  height={fogBox.h}
                  preserveAspectRatio="xMidYMid slice"
                />
                <image
                  className="vh-fog-cloud is-b"
                  href="/brand/call-cloud.webp"
                  x={-fogBox.w * 0.15}
                  y={-fogBox.h * 0.12}
                  width={fogBox.w * 1.3}
                  height={fogBox.h * 1.24}
                  preserveAspectRatio="xMidYMid slice"
                />
              </g>
            ) : null}
          </svg>
        </div>
      ) : null}
      <svg
        ref={svgRef}
        className="vh-svg"
        viewBox={'0 0 ' + VB_W + ' ' + VB_H}
        role="group"
        aria-label="Шестиугольник своего голоса"
      >
        <g className="vh-grid" aria-hidden="true">
          {RINGS.map((f) => (
            <polygon key={f} className={'vh-ring' + (f === 1 ? ' is-outer' : '')} points={ringPoints(f)} />
          ))}
          {VOICE_AXES.map((ax, i) => {
            const a = axisAngle(i);
            return (
              <line
                key={ax.id}
                className="vh-spoke"
                x1={CX}
                y1={CY}
                x2={(CX + Math.cos(a) * R).toFixed(1)}
                y2={(CY + Math.sin(a) * R).toFixed(1)}
              />
            );
          })}
        </g>
        <polygon className="vh-shape" points={shapePoints} aria-hidden="true" />
        <g className="vh-labels" aria-hidden="true">
          {VOICE_AXES.map((ax, i) => {
            const lb = LABELS[i];
            return (
              <g key={ax.id} data-axis-label={ax.id}>
                <text className="vh-axis-label" x={lb.x} y={lb.y} textAnchor={lb.anchor}>
                  {ax.label}
                </text>
                <text className="vh-axis-value" x={lb.x} y={lb.y + 13} textAnchor={lb.anchor}>
                  {axisValueText(ax.id, cur[i])}
                </text>
              </g>
            );
          })}
        </g>
        {VOICE_AXES.map((ax, i) => {
          const p = pointAt(i, cur[i]);
          const dragging = active === i;
          return (
            <g
              key={ax.id}
              className={'vh-handle' + (dragging ? ' is-drag' : '')}
              data-axis={ax.id}
              data-value={cur[i].toFixed(2)}
              role="slider"
              tabIndex={0}
              aria-label={ax.label}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(cur[i] * 100)}
              aria-valuetext={axisValueText(ax.id, cur[i])}
              onPointerDown={(e) => onDown(e, i)}
              onPointerMove={(e) => onMove(e, i)}
              onPointerUp={(e) => onUp(e, i)}
              onPointerCancel={(e) => onUp(e, i)}
              onKeyDown={(e) => onKey(e, i)}
              onFocus={() => setActive(i)}
              onBlur={() => {
                if (dragRef.current < 0) setActive(-1);
              }}
            >
              <circle className="vh-hit" cx={p.x} cy={p.y} r={16} />
              <circle className="vh-dot" cx={p.x} cy={p.y} r={7} />
              <circle className="vh-core" cx={p.x} cy={p.y} r={2.6} />
            </g>
          );
        })}
      </svg>
      <div className="vh-cap" data-voice-hex-caption>
        {active >= 0 ? (
          <>
            <b>{VOICE_AXES[active].label}</b> · {axisValueText(VOICE_AXES[active].id, cur[active])}
            <span className="vh-cap-hint">
              {' '}
              — {cur[active] < 0.5 ? VOICE_AXES[active].low : cur[active] > 0.5 ? VOICE_AXES[active].high : 'обычно'}
            </span>
          </>
        ) : (
          'Потяни точки шестиугольника — голос изменится'
        )}
      </div>
      <div className="vh-actions">
        {onPreview ? (
          <button type="button" className="vh-btn is-main" data-voice="preview" onClick={onPreview}>
            <Icon name="speaker" size={15} />
            Послушать
          </button>
        ) : null}
        {onReset ? (
          <button
            type="button"
            className="vh-btn"
            data-voice="reset"
            disabled={isDefaultVoiceShape(cur)}
            onClick={onReset}
          >
            <Icon name="undo" size={15} />
            Сбросить
          </button>
        ) : null}
      </div>
    </div>
  );
}

const PREVIEW_PHRASE = 'Привет! Так звучит мой голос.';

/** Редактор «своего голоса»: шестиугольник + прослушивание + сброс. Пишет в общие настройки. */
export function VoiceTuner({ compact, fog }: { compact?: boolean; fog?: boolean }) {
  const shape = clampShape(useNotify((s) => s.prefs.voiceShape));

  const apply = (next: number[]) => {
    const s = clampShape(next);
    setNotifyPrefs({ voiceShape: s, speed: shapeSpeedAt(s[0]) });
  };

  const preview = () => {
    unlockAudio();
    const p = getNotifyPrefs();
    window.dispatchEvent(new CustomEvent('panel:voice-preview'));
    stopSpeaking();
    speakNatural(PREVIEW_PHRASE, {
      engine: p.ttsEngine,
      voice: p.voiceId,
      localVoice: p.localVoice,
      speed: p.speed,
      shape: p.voiceShape
    });
  };

  const reset = () => {
    setNotifyPrefs({ voiceShape: [...DEFAULT_VOICE_SHAPE] as VoiceShape, speed: 1 });
  };

  return <VoiceHex shape={shape} onChange={apply} onPreview={preview} onReset={reset} compact={compact} fog={fog} />;
}

/** Шторка «Свой голос» поверх окна мини-чата, звонка или панели агента. */
export function VoiceSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open || typeof document === 'undefined') return null;
  // Портал в body: шторка раскрывается на всё окно и в мини-чате, и поверх панели агента.
  return createPortal(
    <div className="mc-voice" data-voice-sheet="1" role="dialog" aria-label="Свой голос">
      <header className="mc-voice-top" data-tauri-drag-region="deep">
        <span className="mc-call-dot" />
        <span className="mc-call-title">Свой голос</span>
        <button
          type="button"
          className="mc-icon mc-voice-close"
          data-voice="close"
          title="Закрыть"
          aria-label="Закрыть настройку голоса"
          onClick={onClose}
        >
          <Icon name="close" size={15} />
        </button>
      </header>
      <div className="mc-voice-body">
        <div className="mc-voice-card" data-voice-card="1">
          <VoiceTuner compact fog />
        </div>
      </div>
    </div>,
    document.body
  );
}
