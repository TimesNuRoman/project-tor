import { useEffect, useRef, useState } from 'react';
import AgentPanel from './AgentPanel';
import { useDavyd } from '../lib/davyd';

/** Сколько длится анимация закрытия (свернуть чат обратно к «Проектам»). */
const CLOSE_MS = 300;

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

  const close = () => useDavyd.setState({ open: false });

  // Тап по ручке сверху — свернуть; свайп вниз — чат едет за пальцем и закрывается.
  const onSheetGrab = (e: React.PointerEvent, opts?: { tapToggle?: boolean }) => {
    const startY = e.clientY;
    const startX = e.clientX;
    const t0 = performance.now();
    let moved = false;
    const root = rootRef.current;
    const move = (ev: PointerEvent) => {
      const dy = ev.clientY - startY;
      if (!moved && (Math.abs(dy) > 6 || Math.abs(ev.clientX - startX) > 6)) moved = true;
      if (!moved || !root) return;
      if (dy <= 0) {
        root.style.setProperty('--davyd-p', '0');
        return;
      }
      const p = Math.min(1, dy / Math.max(180, window.innerHeight * 0.45));
      if (!root.classList.contains('is-dragging')) {
        root.classList.add('is-dragging');
        setDragging(true);
      }
      root.style.setProperty('--davyd-p', p.toFixed(3));
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      const dy = ev.clientY - startY;
      const dt = Math.max(1, performance.now() - t0);
      if (root) {
        root.classList.remove('is-dragging');
        root.style.removeProperty('--davyd-p');
      }
      setDragging(false);
      if (!moved) {
        if (opts?.tapToggle && Math.abs(dy) < 10) close();
        return;
      }
      if (dy > 96 || (dy > 28 && dy / dt > 0.5)) close();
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
