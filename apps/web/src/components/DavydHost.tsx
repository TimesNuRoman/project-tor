import { useEffect, useRef, useState } from 'react';
import AgentPanel from './AgentPanel';
import { useDavyd } from '../lib/davyd';

/** Сколько длится анимация закрытия (свернуть чат обратно к «Проектам»). */
const CLOSE_MS = 280;

/**
 * Довуд поверх приложения: тот же агентский чат (AgentPanel), но без макета.
 * Открывается с «Проектов» пружинным выездом снизу (на телефоне — лист во весь
 * экран, на ПК — карточка по центру), закрывается тапом по ручке, свайпом вниз
 * или кликом по фону — и плавно возвращает к «Проектам».
 */
export default function DavydHost() {
  const open = useDavyd((s) => s.open);
  const [mounted, setMounted] = useState(false);
  const [shown, setShown] = useState(false);
  const [dragging, setDragging] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  // 1) Открытие: сначала монтируем оверлей в свёрнутом состоянии.
  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    setShown(false);
    if (!mounted) return;
    const t = window.setTimeout(() => setMounted(false), CLOSE_MS);
    return () => window.clearTimeout(t);
    // mounted намеренно не в зависимостях: перезапуск по нему сбрасывал бы анимацию
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // 2) Когда свёрнутый оверлей уже в DOM и отрисован — включаем is-open,
  //    чтобы браузер гарантированно проиграл переход (а не применил его сразу).
  useEffect(() => {
    if (!open || !mounted) return;
    const card = rootRef.current?.querySelector('.davyd-card') as HTMLElement | null;
    void (card?.offsetHeight ?? 0);
    const raf = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mounted]);

  // Экран под чатом слегка уменьшается, пока лист открыт (глубина, как в iOS).
  useEffect(() => {
    const h = document.documentElement;
    if (shown) h.classList.add('davyd-active');
    else h.classList.remove('davyd-active');
    return () => {
      h.classList.remove('davyd-active');
      h.classList.remove('davyd-dragging');
      h.style.removeProperty('--davyd-p');
    };
  }, [shown]);

  const close = () => useDavyd.setState({ open: false });

  // Тап по ручке сверху — свернуть; свайп вниз — чат едет за пальцем и закрывается.
  const onSheetGrab = (e: React.PointerEvent, opts?: { tapToggle?: boolean }) => {
    const startY = e.clientY;
    const startX = e.clientX;
    const t0 = performance.now();
    let moved = false;
    const samples: { y: number; t: number }[] = [{ y: startY, t: t0 }];
    const root = rootRef.current;
    const doc = document.documentElement;
    const move = (ev: PointerEvent) => {
      const dy = ev.clientY - startY;
      if (!moved && (Math.abs(dy) > 6 || Math.abs(ev.clientX - startX) > 6)) moved = true;
      if (!moved || !root) return;
      // Вниз — лист идёт за пальцем; вверх — лёгкое сопротивление (резинка).
      const p = dy >= 0 ? Math.min(1, dy / Math.max(180, window.innerHeight * 0.5)) : Math.max(-0.045, dy / (window.innerHeight * 0.9));
      if (!root.classList.contains('is-dragging')) {
        root.classList.add('is-dragging');
        doc.classList.add('davyd-dragging');
        setDragging(true);
      }
      root.style.setProperty('--davyd-p', p.toFixed(3));
      doc.style.setProperty('--davyd-p', p.toFixed(3));
      samples.push({ y: ev.clientY, t: performance.now() });
      if (samples.length > 12) samples.shift();
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      const dy = ev.clientY - startY;
      const now = performance.now();
      // Скорость маха — по последнему отрезку движения, если палец не замирал
      // перед отпусканием: короткий быстрый мах закрывает лист, даже если он прошёл немного.
      const lastS = samples[samples.length - 1];
      const prevS = samples[samples.length - 2] ?? samples[0];
      const idle = lastS ? now - lastS.t : Infinity;
      const v = lastS && idle <= 140 ? (lastS.y - prevS.y) / Math.max(1, lastS.t - prevS.t) : 0;
      void t0;
      if (root) {
        root.classList.remove('is-dragging');
        root.style.removeProperty('--davyd-p');
      }
      doc.classList.remove('davyd-dragging');
      doc.style.removeProperty('--davyd-p');
      setDragging(false);
      if (!moved) {
        if (opts?.tapToggle && Math.abs(dy) < 10) close();
        return;
      }
      // Инерция: закрываем, если лист утянули достаточно далеко или резко махнули.
      const p = dy / Math.max(180, window.innerHeight * 0.5);
      if (dy > 0 && (p > 0.34 || v > 0.3)) close();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  if (!mounted) return null;

  return (
    <div
      ref={rootRef}
      className={'davyd-overlay' + (shown ? ' is-open' : '') + (dragging ? ' is-dragging' : '')}
      aria-hidden={!shown}
    >
      <div className="davyd-backdrop" onClick={close} />
      <div className="davyd-card">
        <section className="agent-float full open davyd-float">
          <div className="float-body">
            <AgentPanel
              onNeedAuth={() => {
                close();
                location.hash = '#/app/settings';
              }}
              title="Чат с Довудом"
              emptyTitle="Спроси Довуда — он откроет проект, поправит макет или ответит на вопрос"
              mode="full"
              onExpand={() => undefined}
              onToggleMode={close}
              onCollapse={close}
              onSheetGrab={onSheetGrab}
            />
          </div>
        </section>
      </div>
    </div>
  );
}
