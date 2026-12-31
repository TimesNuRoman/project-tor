import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Icon from './Icon';

export type NavKey =
  | 'home'
  | 'projects'
  | 'map'
  | 'storage'
  | 'vmemory'
  | 'forum'
  | 'integrations'
  | 'settings'
  | 'library';

interface Props {
  current: NavKey;
  onHome: () => void;
  onProjects: () => void;
  onMap?: () => void;
  onStorage: () => void;
  onVmemory?: () => void;
  onForum: () => void;
  onIntegrations: () => void;
  onSettings: () => void;
  onLibrary: () => void;
}

const ITEMS: { key: NavKey; label: string; icon: string }[] = [
  { key: 'home', label: 'Главная', icon: 'home' },
  { key: 'projects', label: 'Проекты', icon: 'layers' },
  { key: 'map', label: 'Карта', icon: 'map' },
  { key: 'storage', label: 'Хранилище', icon: 'folder' },
  { key: 'vmemory', label: 'vMemory', icon: 'sparkles' },
  { key: 'forum', label: 'Форум', icon: 'chat' },
  { key: 'integrations', label: 'Интеграции', icon: 'link' },
  { key: 'settings', label: 'Настройки', icon: 'settings' },
  { key: 'library', label: 'Библиотека', icon: 'library' }
];

/** Главные разделы для мобильной капсулы: остальные доступны из экранов и с ПК-рельса. */
const MOBILE_KEYS: NavKey[] = ['home', 'projects', 'integrations', 'settings'];
const MOBILE_ITEMS = ITEMS.filter((it) => MOBILE_KEYS.includes(it.key));

/**
 * Последняя показанная вкладка мобильной капсулы. Навбар живёт внутри экрана,
 * поэтому при смене раздела он монтируется заново; эта переменная позволяет
 * новой капсуле выехать из-под прошлой вкладки, а не просто появиться на новой.
 */
let lastMobileKey: NavKey | null = null;

/**
 * Геометрия вкладок последнего смонтированного навбара. Нужна, чтобы на новом
 * экране плашка с первого же кадра стояла ровно на прошлой вкладке (ширина и
 * позиция известны сразу, без перехода из нулевого размера).
 */
let lastGeom: { key: NavKey; left: number; width: number } | null = null;

/**
 * Навигация: на телефоне — плавающая стеклянная капсула с четырьмя разделами
 * (Главная, Проекты, Интеграции, Настройки), активная вкладка подсвечена
 * скользящей стеклянной плашкой; плашку можно вести пальцем и отпустить на нужной.
 * На ПК — стеклянный рельс со всеми разделами (стили в desktop.css).
 */
export default function AppNav({
  current,
  onHome,
  onProjects,
  onMap,
  onStorage,
  onVmemory,
  onForum,
  onIntegrations,
  onSettings,
  onLibrary
}: Props) {
  const go: Record<NavKey, () => void> = {
    home: onHome,
    projects: onProjects,
    map: onMap ?? (() => { location.hash = '#/app/map'; }),
    storage: onStorage,
    // если экран не передал свой обработчик, переходим по хешу — App слушает hashchange
    vmemory: onVmemory ?? (() => { location.hash = '#/app/vmemory'; }),
    forum: onForum,
    integrations: onIntegrations,
    settings: onSettings,
    library: onLibrary
  };

  const pillRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<Partial<Record<NavKey, HTMLButtonElement | null>>>({});
  const initedRef = useRef(false);
  const dragRef = useRef<{
    id: number;
    x0: number;
    moved: boolean;
    key: NavKey;
    lastX: number;
    lastT: number;
    vx: number;
  } | null>(null);
  const suppressClickRef = useRef(false);
  const curRef = useRef(current);
  curRef.current = current;

  const [ind, setInd] = useState<{ left: number; width: number } | null>(() => {
    if (!lastMobileKey || lastMobileKey === current) return null;
    if (lastGeom && lastGeom.key === lastMobileKey) return { left: lastGeom.left, width: lastGeom.width };
    return null;
  });
  const [ready, setReady] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [moving, setMoving] = useState(false);
  const [dragKey, setDragKey] = useState<NavKey | null>(null);
  // Форма линзы: наклон по направлению движения (градусы) и растяжение по инерции.
  const [lens, setLens] = useState({ skew: 0, sx: 1, sy: 1 });
  const moveTimerRef = useRef<number | null>(null);
  const lensTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const animRef = useRef(false);
  const pillSizeRef = useRef<{ w: number; h: number } | null>(null);
  const LENS_REST = { skew: 0, sx: 1, sy: 1 };

  const resetLensSoon = useCallback((ms: number, next = LENS_REST) => {
    if (lensTimerRef.current) window.clearTimeout(lensTimerRef.current);
    lensTimerRef.current = window.setTimeout(() => {
      lensTimerRef.current = null;
      setLens(next);
    }, ms);
  }, []);

  // Пока плашка едет, она растянута по направлению движения и «пружинит» на месте.
  const pulse = useCallback((ms = 400) => {
    setMoving(true);
    if (moveTimerRef.current) window.clearTimeout(moveTimerRef.current);
    moveTimerRef.current = window.setTimeout(() => {
      moveTimerRef.current = null;
      setMoving(false);
    }, ms);
  }, []);
  useEffect(() => () => {
    if (moveTimerRef.current) window.clearTimeout(moveTimerRef.current);
    if (lensTimerRef.current) window.clearTimeout(lensTimerRef.current);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
  }, []);

  const measure = useCallback((key: NavKey | null): { left: number; width: number } | null => {
    if (!key) return null;
    const b = btnRefs.current[key];
    if (!b) return null;
    return { left: b.offsetLeft, width: b.offsetWidth };
  }, []);

  // Плашка активной вкладки: после смены экрана выезжает из прошлой вкладки.
  useLayoutEffect(() => {
    const cur = measure(current);
    if (!cur) {
      setInd(null);
      lastMobileKey = current;
      return;
    }
    const prevKey = lastMobileKey;
    const fromPrev = !initedRef.current && prevKey && prevKey !== current ? measure(prevKey) : null;
    lastMobileKey = current;
    lastGeom = { key: current, left: cur.left, width: cur.width };
    initedRef.current = true;
    if (fromPrev) {
      setInd(fromPrev);
      setReady(false);
      // Линза наклоняется в сторону новой вкладки, затем выравнивается, пока летит.
      const dx = cur.left + cur.width / 2 - (fromPrev.left + fromPrev.width / 2);
      setLens({ skew: Math.sign(dx) * 4.5, sx: 1, sy: 1 });
      pulse(360);
      resetLensSoon(210);
      // Два кадра: первый гарантированно рисует плашку на старой вкладке,
      // второй включает переход — иначе браузер склеивает состояния и плашка прыгает.
      animRef.current = true;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = requestAnimationFrame(() => {
          rafRef.current = null;
          animRef.current = false;
          setReady(true);
          setInd(measure(curRef.current) || cur);
        });
      });
      return () => {
        if (rafRef.current) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
      };
    }
    setInd(cur);
    if (!ready) {
      const raf = requestAnimationFrame(() => setReady(true));
      return () => cancelAnimationFrame(raf);
    }
  }, [current, measure, ready, pulse, resetLensSoon]);

  // При изменении ширины (поворот экрана, изменение шрифта) плашку ставим заново.
  useEffect(() => {
    const pill = pillRef.current;
    if (!pill || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (dragRef.current || animRef.current) return;
      const w = pill.clientWidth;
      const h = pill.clientHeight;
      const prev = pillSizeRef.current;
      pillSizeRef.current = { w, h };
      // Реагируем только на реальное изменение размера капсулы, а не на первый
      // вызов наблюдателя при монтировании (иначе плашка прыгает в цель сразу).
      if (prev && Math.abs(prev.w - w) < 0.5 && Math.abs(prev.h - h) < 0.5) return;
      const cur = measure(curRef.current);
      if (cur) setInd(cur);
    });
    ro.observe(pill);
    return () => ro.disconnect();
  }, [measure]);

  const tabAt = (clientX: number): NavKey | null => {
    let best: NavKey | null = null;
    let bestD = Infinity;
    for (const it of MOBILE_ITEMS) {
      const b = btnRefs.current[it.key];
      if (!b) continue;
      const r = b.getBoundingClientRect();
      if (clientX >= r.left - 2 && clientX <= r.right + 2) return it.key;
      const d = Math.abs(clientX - (r.left + r.width / 2));
      if (d < bestD) {
        bestD = d;
        best = it.key;
      }
    }
    return best;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    suppressClickRef.current = false;
    dragRef.current = {
      id: e.pointerId,
      x0: e.clientX,
      moved: false,
      key: curRef.current,
      lastX: e.clientX,
      lastT: performance.now(),
      vx: 0
    };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragRef.current;
    if (!st || st.id !== e.pointerId) return;
    const dx = e.clientX - st.x0;
    if (!st.moved) {
      if (Math.abs(dx) < 6) return;
      st.moved = true;
      setDragging(true);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* захват не критичен */
      }
    }
    // Инерция: линза вытягивается по ходу пальца, чуть наклоняется и возвращается в покой, когда он замер.
    const now = performance.now();
    const dt = Math.max(8, now - st.lastT);
    const v = (e.clientX - st.lastX) / dt; // px/мс
    st.vx = st.vx * 0.45 + v * 0.55;
    st.lastX = e.clientX;
    st.lastT = now;
    const pull = Math.min(0.26, Math.abs(st.vx) * 0.5);
    setLens({
      skew: Math.max(-8, Math.min(8, st.vx * 9)),
      sx: 1.1 + pull,
      sy: 0.95 - pull * 0.42
    });
    resetLensSoon(110, { skew: 0, sx: 1.1, sy: 0.96 });
    const pill = pillRef.current;
    if (!pill) return;
    const pr = pill.getBoundingClientRect();
    const base = measure(curRef.current);
    if (!base) return;
    // Центр плашки идёт за пальцем, но не выходит за крайние вкладки.
    const centers: number[] = [];
    for (const it of MOBILE_ITEMS) {
      const b = btnRefs.current[it.key];
      if (b) centers.push(b.offsetLeft + b.offsetWidth / 2);
    }
    const minC = centers.length ? Math.min(...centers) : base.left + base.width / 2;
    const maxC = centers.length ? Math.max(...centers) : base.left + base.width / 2;
    const center = Math.min(maxC, Math.max(minC, e.clientX - pr.left));
    setInd({ left: center - base.width / 2, width: base.width });
    const k = tabAt(e.clientX);
    if (k && k !== st.key) {
      st.key = k;
      setDragKey(k);
    }
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const st = dragRef.current;
    if (!st || st.id !== e.pointerId) return;
    dragRef.current = null;
    if (!st.moved) {
      setDragKey(null);
      return;
    }
    suppressClickRef.current = true;
    setDragging(false);
    setDragKey(null);
    setLens(LENS_REST);
    if (lensTimerRef.current) {
      window.clearTimeout(lensTimerRef.current);
      lensTimerRef.current = null;
    }
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* уже отпущен */
    }
    const target = cancelled ? curRef.current : st.key;
    if (target !== curRef.current && !cancelled) {
      setInd(measure(curRef.current));
      go[target]();
    } else {
      setInd(measure(curRef.current));
    }
  };

  const onClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const renderItem = (it: { key: NavKey; label: string; icon: string }, mobile = false) => {
    const cur = it.key === current;
    const target = mobile && dragKey === it.key;
    return (
      <button
        key={it.key}
        type="button"
        ref={mobile ? (el) => { btnRefs.current[it.key] = el; } : undefined}
        className={'pm-nav-btn' + (cur ? ' is-current' : '') + (target && !cur ? ' is-drag-target' : '')}
        aria-current={cur ? 'page' : undefined}
        aria-label={it.label}
        title={it.label}
        onClick={cur ? undefined : go[it.key]}
      >
        <i className="pm-nav-ic" aria-hidden="true">
          <Icon name={it.icon} size={22} />
        </i>
        <span>{it.label}</span>
      </button>
    );
  };

  return (
    <nav className="pm-nav" aria-label="Разделы">
      {/* Телефон: плавающая капсула из четырёх главных разделов */}
      <div
        ref={pillRef}
        className={'pm-nav-pill' + (dragging ? ' is-dragging' : '') + (moving ? ' is-moving' : '')}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => finishDrag(e, false)}
        onPointerCancel={(e) => finishDrag(e, true)}
        onClickCapture={onClickCapture}
      >
        <span
          className={'pm-nav-ind' + (ready ? ' is-anim' : '')}
          aria-hidden="true"
          style={
            ind
              ? ({
                  left: ind.left + 'px',
                  width: ind.width + 'px',
                  opacity: 1,
                  '--lg-skew': lens.skew.toFixed(2) + 'deg',
                  '--lg-sx': lens.sx.toFixed(3),
                  '--lg-sy': lens.sy.toFixed(3)
                } as React.CSSProperties)
              : { opacity: 0 }
          }
        />
        {MOBILE_ITEMS.map((it) => renderItem(it, true))}
      </div>
      {/* ПК: левый рельс со всеми разделами (стили в desktop.css) */}
      <div className="pm-nav-desktop">
        <div className="pm-nav-group">
          {ITEMS.slice(0, 5).map((it) => renderItem(it))}
        </div>
        <div className="pm-nav-sep" aria-hidden="true" />
        <div className="pm-nav-group">
          {ITEMS.slice(5).map((it) => renderItem(it))}
        </div>
      </div>
    </nav>
  );
}
