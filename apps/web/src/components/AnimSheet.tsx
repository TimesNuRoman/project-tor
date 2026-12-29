import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from './Icon';
import { useEditor } from '../state';
import { closeAnimStudio, useAnimUi } from '../lib/animUi';
import {
  ANIM_DIRS,
  ANIM_EASES,
  ANIM_EFFECTS,
  animatedNodes,
  applyAnimation,
  clearAnimation,
  describeAnim,
  exportAnimatedHtml,
  exportAnimatedSvg,
  hasAnimation,
  normalizeAnim,
  totalDuration,
  type SceneNode
} from '@panel/core';
import { downloadAs as downloadText } from '../lib/persist';

/** Ищет узел по id рекурсивно по дереву. */
function findNode(nodes: SceneNode[], id: string): SceneNode | undefined {
  for (const n of nodes) {
    if (n.id === id) return n;
    const kids = (n as { children?: SceneNode[] }).children;
    if (Array.isArray(kids)) {
      const found = findNode(kids, id);
      if (found) return found;
    }
  }
  return undefined;
}

/** Собирает CSS-анимации внутри сцены (Web Animations API). */
function collectAnims(host: HTMLElement | null): Animation[] {
  if (!host) return [];
  try {
    const target = host.querySelector('svg') ?? host;
    const get = target.getAnimations;
    if (typeof get !== 'function') return [];
    return target.getAnimations({ subtree: true });
  } catch {
    return [];
  }
}

/** Секунды с одним знаком: «0.8 с». */
function fmtSec(ms: number): string {
  const v = Number.isFinite(ms) && ms > 0 ? ms : 0;
  return (v / 1000).toFixed(1) + ' с';
}

/** Мини-глиф эффекта для плитки. */
function Glyph({ effect }: { effect: string }) {
  let body = <rect x="12" y="12" width="16" height="16" rx="4" />;
  if (effect === 'draw') {
    body = <path d="M8 28C12 8 22 8 26 20S32 32 34 14" />;
  } else if (effect === 'typewriter') {
    body = (
      <g>
        <path d="M10 13h20" />
        <path d="M10 20h14" />
        <path d="M10 27h18" />
      </g>
    );
  } else if (effect === 'cascade') {
    body = (
      <g>
        <rect x="7" y="15" width="8" height="10" rx="2" />
        <rect x="16" y="15" width="8" height="10" rx="2" />
        <rect x="25" y="15" width="8" height="10" rx="2" />
      </g>
    );
  } else if (effect === 'spin') {
    body = (
      <g>
        <circle cx="20" cy="20" r="9" />
        <path d="M20 5v4" />
      </g>
    );
  } else if (effect === 'pulse') {
    body = <circle cx="20" cy="20" r="9" />;
  }
  return (
    <svg
      className="an-glyph"
      width="40"
      height="40"
      viewBox="0 0 40 40"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {body}
    </svg>
  );
}

/** Числовое поле с черновиком: коммитит на blur/Enter и при валидном вводе. */
function NumInput({
  value,
  min,
  max,
  step,
  label,
  onChange
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  label: string;
  onChange: (n: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => {
    setDraft(String(value));
  }, [value]);
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  const push = () => {
    const n = Number.parseFloat(draft.replace(',', '.'));
    if (!Number.isFinite(n)) {
      setDraft(String(value));
      return;
    }
    const c = clamp(n);
    setDraft(String(c));
    if (c !== value) onChange(c);
  };
  return (
    <input
      className="an-num"
      type="number"
      inputMode="decimal"
      aria-label={label}
      value={draft}
      min={min}
      max={max}
      step={step}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        const n = Number.parseFloat(raw.replace(',', '.'));
        if (Number.isFinite(n) && n >= min && n <= max && n !== value) onChange(n);
      }}
      onBlur={push}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          push();
        }
      }}
    />
  );
}

/** Строка «ползунок + число + единица». */
function RangeRow({
  label,
  value,
  min,
  max,
  step,
  unit,
  onChange
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  onChange: (n: number) => void;
}) {
  const safe = Number.isFinite(value) ? value : min;
  const v = Math.min(max, Math.max(min, safe));
  return (
    <div className="an-row">
      <span className="an-row-label">{label}</span>
      <div className="an-range-row">
        <input
          className="an-range"
          type="range"
          min={min}
          max={max}
          step={step}
          value={v}
          aria-label={label}
          onChange={(e) => onChange(Number.parseFloat(e.target.value))}
        />
        <NumInput value={safe} min={min} max={max} step={step} label={label + ', значение'} onChange={onChange} />
        {unit ? <span className="an-unit">{unit}</span> : null}
      </div>
    </div>
  );
}

/** Студия: превью, плеер, эффекты, настройки слоя, список, экспорт. */
function AnimStudio() {
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const commit = useEditor((s) => s.commit);
  const select = useEditor((s) => s.select);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const animsRef = useRef<Animation[]>([]);
  const playingRef = useRef(false);
  const timeRef = useRef(0);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);

  const svg = useMemo(() => exportAnimatedSvg(doc), [doc]);
  const hasAnim = useMemo(() => hasAnimation(doc), [doc]);
  const total = useMemo(() => Math.max(300, totalDuration(doc)), [doc]);
  const animList = useMemo(() => animatedNodes(doc), [doc]);

  const selId = selection[0];
  const selNode = useMemo(() => (selId ? findNode(doc.nodes, selId) : undefined), [doc, selId]);
  const selAnim = selNode?.anim ? normalizeAnim(selNode.anim) : null;

  // Новая разметка превью — заново собираем анимации и сбрасываем таймлайн.
  useEffect(() => {
    const list = collectAnims(stageRef.current);
    animsRef.current = list;
    for (const a of list) {
      try {
        a.pause();
        a.currentTime = 0;
      } catch {
        /* анимация могла не успеть инициализироваться */
      }
    }
    timeRef.current = 0;
    setTime(0);
    if (playingRef.current) {
      for (const a of list) {
        try {
          a.play();
        } catch {
          /* пропускаем */
        }
      }
    }
  }, [svg]);

  // Escape закрывает студию.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeAnimStudio();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // rAF-цикл: тянет текущее время из первой анимации.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const first = animsRef.current[0];
      const raw = first ? first.currentTime : 0;
      let t = typeof raw === 'number' && Number.isFinite(raw) ? raw : 0;
      if (total > 0) t = t % total;
      if (!Number.isFinite(t) || t < 0) t = 0;
      timeRef.current = t;
      setTime(t);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, total]);

  const togglePlay = () => {
    const next = !playing;
    setPlaying(next);
    playingRef.current = next;
    const list = animsRef.current;
    if (next) {
      if (timeRef.current >= total - 1) {
        timeRef.current = 0;
        setTime(0);
        for (const a of list) {
          try {
            a.currentTime = 0;
          } catch {
            /* пропускаем */
          }
        }
      }
      for (const a of list) {
        try {
          a.play();
        } catch {
          /* пропускаем */
        }
      }
    } else {
      for (const a of list) {
        try {
          a.pause();
        } catch {
          /* пропускаем */
        }
      }
    }
  };

  const restart = () => {
    timeRef.current = 0;
    setTime(0);
    for (const a of animsRef.current) {
      try {
        a.currentTime = 0;
        a.play();
      } catch {
        /* пропускаем */
      }
    }
    playingRef.current = true;
    setPlaying(true);
  };

  const seek = (v: number) => {
    playingRef.current = false;
    setPlaying(false);
    timeRef.current = v;
    setTime(v);
    for (const a of animsRef.current) {
      try {
        a.pause();
        a.currentTime = v;
      } catch {
        /* пропускаем */
      }
    }
  };

  const applyEffect = (effect: string, label: string) => {
    const res = applyAnimation(doc, { effect, ids: selection, target: 'auto' });
    commit(res.doc, 'анимация · ' + label);
    // Без выделения эффект ложится на все верхние слои — выделяем первый,
    // чтобы сразу открылись его настройки.
    if (!selection.length && res.affected.length) select([res.affected[0]]);
  };

  // Меняем одно поле выделенного слоя, остальные эффекту не нужны — их отсечёт normalizeAnim.
  const patchSel = (field: Record<string, unknown>) => {
    if (!selNode || !selNode.anim) return;
    const cur = normalizeAnim(selNode.anim);
    const res = applyAnimation(doc, { ids: [selNode.id], target: 'selected', ...cur, ...field });
    commit(res.doc, 'анимация · ' + (selNode.name || selNode.id));
  };

  const clearSel = () => {
    if (!selNode) return;
    commit(clearAnimation(doc, [selNode.id]), 'анимация · снять');
  };

  const selEffectLabel =
    selAnim !== null
      ? ANIM_EFFECTS.find((x) => x.id === selAnim.effect)?.label ?? String(selAnim.effect)
      : '';

  return (
    <div className="an-backdrop" onClick={() => closeAnimStudio()}>
      <div
        className="an-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="an-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="an-head">
          <div className="an-head-t">
            <span className="an-badge" aria-hidden="true">
              <Icon name="play" size={18} />
            </span>
            <div className="an-head-text">
              <h2 className="an-title" id="an-title">
                Векторная анимация
              </h2>
              <p className="an-sub">Студия движения слоёв и экспорт в SVG / HTML</p>
            </div>
          </div>
          <button
            type="button"
            className="an-close"
            aria-label="Закрыть"
            title="Закрыть"
            onClick={() => closeAnimStudio()}
          >
            <Icon name="close" size={18} />
          </button>
        </header>

        <div className="an-body">
          <div
            className="an-stage"
            ref={stageRef}
            style={{ aspectRatio: doc.size.w + ' / ' + doc.size.h }}
            dangerouslySetInnerHTML={{ __html: svg }}
          />

          {hasAnim ? (
            <div className="an-bar">
              <button
                type="button"
                className="an-play"
                aria-label={playing ? 'Пауза' : 'Воспроизвести'}
                title={playing ? 'Пауза' : 'Воспроизвести'}
                onClick={togglePlay}
              >
                <Icon name={playing ? 'pause' : 'play'} size={17} />
              </button>
              <button
                type="button"
                className="an-restart"
                aria-label="Заново"
                title="Заново"
                onClick={restart}
              >
                <Icon name="rotate" size={16} />
              </button>
              <input
                className="an-seek"
                type="range"
                min={0}
                max={total}
                step={10}
                value={Math.min(total, Math.max(0, Math.round(time)))}
                aria-label="Позиция на таймлайне"
                onChange={(e) => seek(Number.parseFloat(e.target.value))}
              />
              <span className="an-time">
                {fmtSec(time)} / {fmtSec(total)}
              </span>
            </div>
          ) : (
            <p className="an-empty">
              Выбери эффект ниже — он применится к выделенным слоям (или ко всем, если ничего не выделено).
            </p>
          )}

          <div className="an-cols">
            <section className="an-col">
              <h3 className="an-h">Эффекты</h3>
              <div className="an-effects">
                {ANIM_EFFECTS.map((ef) => {
                  const on = selAnim !== null && selAnim.effect === ef.id;
                  return (
                    <button
                      key={ef.id}
                      type="button"
                      className={'an-tile' + (on ? ' is-on' : '')}
                      data-effect={ef.id}
                      title={ef.hint}
                      aria-pressed={on}
                      onClick={() => applyEffect(ef.id, ef.label)}
                    >
                      <Glyph effect={ef.id} />
                      <span className="an-tile-name">{ef.label}</span>
                      <span className="an-tile-hint">{ef.hint}</span>
                    </button>
                  );
                })}
              </div>

              <h3 className="an-h">Слои с анимацией</h3>
              {animList.length ? (
                <div className="an-list">
                  {animList.map((n) => {
                    const on = selection.includes(n.id);
                    return (
                      <div
                        key={n.id}
                        className={'an-item' + (on ? ' is-on' : '')}
                        role="button"
                        tabIndex={0}
                        onClick={() => select([n.id])}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            select([n.id]);
                          }
                        }}
                      >
                        <span className="an-item-main">
                          <span className="an-item-name">{n.name?.trim() || n.id}</span>
                          <span className="an-item-desc">{describeAnim(n.anim)}</span>
                        </span>
                        <button
                          type="button"
                          className="an-item-trash"
                          aria-label="Снять анимацию"
                          title="Снять анимацию"
                          onClick={(e) => {
                            e.stopPropagation();
                            commit(clearAnimation(doc, [n.id]), 'анимация · снять');
                          }}
                        >
                          <Icon name="trash" size={15} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="an-empty">Пока ни у одного слоя нет анимации.</p>
              )}
            </section>

            <section className="an-col">
              {selNode && selAnim ? (
                <div className="an-settings">
                  <div className="an-settings-head">
                    <span className="an-settings-name">{selNode.name?.trim() || selNode.id}</span>
                    <span className="an-settings-desc">{selEffectLabel}</span>
                  </div>
                  <RangeRow
                    label="Длительность"
                    value={selAnim.duration}
                    min={100}
                    max={6000}
                    step={50}
                    unit="мс"
                    onChange={(v) => patchSel({ duration: v })}
                  />
                  <RangeRow
                    label="Задержка"
                    value={selAnim.delay}
                    min={0}
                    max={3000}
                    step={50}
                    unit="мс"
                    onChange={(v) => patchSel({ delay: v })}
                  />
                  <div className="an-row">
                    <span className="an-row-label">Плавность</span>
                    <select
                      className="an-select"
                      aria-label="Плавность"
                      value={selAnim.ease}
                      onChange={(e) => patchSel({ ease: e.target.value })}
                    >
                      {ANIM_EASES.map((ez) => (
                        <option key={ez.id} value={ez.id}>
                          {ez.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="an-row">
                    <label className="an-switch">
                      <input
                        type="checkbox"
                        checked={selAnim.loop}
                        onChange={(e) => patchSel({ loop: e.target.checked })}
                      />
                      <span className="an-switch-ui" aria-hidden="true" />
                      <span className="an-switch-label">Зациклить</span>
                    </label>
                  </div>
                  {selAnim.effect === 'slide' ||
                  selAnim.effect === 'reveal' ||
                  selAnim.effect === 'cascade' ? (
                    <div className="an-row">
                      <span className="an-row-label">Направление</span>
                      <select
                        className="an-select"
                        aria-label="Направление"
                        value={selAnim.direction ?? 'up'}
                        onChange={(e) => patchSel({ direction: e.target.value })}
                      >
                        {ANIM_DIRS.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}
                  {selAnim.effect === 'slide' || selAnim.effect === 'cascade' ? (
                    <RangeRow
                      label="Сдвиг"
                      value={selAnim.distance ?? 48}
                      min={0}
                      max={400}
                      step={4}
                      unit="px"
                      onChange={(v) => patchSel({ distance: v })}
                    />
                  ) : null}
                  {selAnim.effect === 'zoom' || selAnim.effect === 'pop' || selAnim.effect === 'pulse' ? (
                    <RangeRow
                      label="Масштаб"
                      value={selAnim.scale ?? 0.6}
                      min={0.1}
                      max={2}
                      step={0.05}
                      unit="×"
                      onChange={(v) => patchSel({ scale: v })}
                    />
                  ) : null}
                  {selAnim.effect === 'rotate' ? (
                    <RangeRow
                      label="Угол"
                      value={selAnim.rotate ?? -90}
                      min={-360}
                      max={360}
                      step={5}
                      unit="°"
                      onChange={(v) => patchSel({ rotate: v })}
                    />
                  ) : null}
                  {selAnim.effect === 'float' || selAnim.effect === 'shake' ? (
                    <RangeRow
                      label="Амплитуда"
                      value={selAnim.amount ?? 14}
                      min={1}
                      max={120}
                      step={1}
                      unit="px"
                      onChange={(v) => patchSel({ amount: v })}
                    />
                  ) : null}
                  {selAnim.effect === 'cascade' ? (
                    <RangeRow
                      label="Каскад"
                      value={selAnim.stagger ?? 120}
                      min={0}
                      max={600}
                      step={20}
                      unit="мс"
                      onChange={(v) => patchSel({ stagger: v })}
                    />
                  ) : null}
                  <button type="button" className="an-ghost" onClick={clearSel}>
                    <Icon name="trash" size={15} /> Снять анимацию
                  </button>
                </div>
              ) : (
                <p className="an-empty">
                  {selNode
                    ? 'У выделенного слоя нет анимации — выбери эффект в списке слева.'
                    : 'Выдели слой на доске (или в списке слоёв), чтобы настроить его анимацию.'}
                </p>
              )}
            </section>
          </div>
        </div>

        <footer className="an-foot">
          <span className="an-foot-info">
            {animList.length ? 'Анимаций: ' + animList.length : 'Анимаций нет'}
          </span>
          <span className="an-foot-spacer" />
          <button
            type="button"
            className="an-ghost"
            data-export="svg"
            onClick={() => downloadText('animation.svg', 'image/svg+xml', exportAnimatedSvg(doc))}
          >
            <Icon name="download" size={15} /> Скачать SVG
          </button>
          <button
            type="button"
            className="an-primary"
            data-export="html"
            onClick={() => downloadText('animation.html', 'text/html;charset=utf-8', exportAnimatedHtml(doc))}
          >
            <Icon name="download" size={15} /> Скачать HTML
          </button>
          <button type="button" className="an-ghost" onClick={() => closeAnimStudio()}>
            Готово
          </button>
        </footer>
      </div>
    </div>
  );
}

/** Студия «Векторная анимация»; монтируется в App один раз. */
export default function AnimSheet() {
  const open = useAnimUi((s) => s.open);
  if (!open) return null;
  return <AnimStudio />;
}
