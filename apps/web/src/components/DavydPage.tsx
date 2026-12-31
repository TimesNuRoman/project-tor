import { useEffect, useRef } from 'react';
import AgentPanel from './AgentPanel';

/** Закрыть вкладку мини-чата; если вкладку открыли вручную и закрыть нельзя — вернуться в приложение. */
function dismissDavyd(): void {
  try {
    window.close();
  } catch {
    /* вкладку нельзя закрыть скриптом */
  }
  window.setTimeout(() => {
    if (!location.hash.startsWith('#/mini')) return;
    location.hash = '#/app/projects';
    location.reload();
  }, 120);
}

/**
 * Вкладка мини-чата в браузере (#/mini): тот же интерфейс, что у агентского
 * чата в редакторе, но без макета и панелей — только чат Довуда на весь экран.
 * Основное окно остаётся открытым, и Довуд управляет им и проектами через appBridge.
 */
export default function DavydPage() {
  const grabRef = useRef<{ x: number; y: number; tap: boolean } | null>(null);

  useEffect(() => {
    document.title = 'Довуд — Project Tor';
  }, []);

  // Тап по верхней ручке чата (как «свернуть» в редакторе) закрывает вкладку.
  const onSheetGrab = (e: React.PointerEvent, opts?: { tapToggle?: boolean }) => {
    grabRef.current = { x: e.clientX, y: e.clientY, tap: !!opts?.tapToggle };
    const up = (ev: PointerEvent) => {
      const g = grabRef.current;
      grabRef.current = null;
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (!g || !g.tap) return;
      if (Math.abs(ev.clientX - g.x) < 10 && Math.abs(ev.clientY - g.y) < 10) dismissDavyd();
    };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  return (
    <div className="davyd-page">
      <div className="davyd-shell">
        <section className="agent-float full open davyd-float">
          <div className="float-body">
            <AgentPanel
              onNeedAuth={() => {
                location.hash = '#/app/settings';
                location.reload();
              }}
              title="Чат с Довудом"
              emptyTitle="Спроси Довуда — он откроет проект, поправит макет или ответит на вопрос"
              mode="full"
              onExpand={() => undefined}
              onToggleMode={dismissDavyd}
              onCollapse={dismissDavyd}
              onSheetGrab={onSheetGrab}
            />
          </div>
        </section>
      </div>
    </div>
  );
}
