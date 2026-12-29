import { useCallback, useEffect, useState } from 'react';
import { windowAction, windowIsMaximized } from '../lib/desktopWin';

/**
 * Своя системная шапка окна для ПК (приложение Project Tor):
 * знак и имя слева, справа — свернуть, развернуть/восстановить и закрыть.
 *
 * Фон шапки помечен data-tauri-drag-region="deep": за него окно тащится,
 * двойной клик разворачивает его, а кнопки-<button> сами собой из зоны
 * перетаскивания исключены. В браузере шапка не монтируется — там её
 * заменяют вкладка и заголовок окна.
 */
export default function AppTitleBar() {
  const [max, setMax] = useState(false);

  useEffect(() => {
    let alive = true;
    const sync = () => {
      void windowIsMaximized().then((v) => {
        if (alive) setMax(v);
      });
    };
    sync();
    window.addEventListener('resize', sync);
    return () => {
      alive = false;
      window.removeEventListener('resize', sync);
    };
  }, []);

  const act = useCallback((a: 'minimize' | 'toggleMaximize' | 'close') => {
    void windowAction(a);
    if (a === 'toggleMaximize') {
      window.setTimeout(() => {
        void windowIsMaximized().then(setMax);
      }, 140);
    }
  }, []);

  return (
    <header className="tb" data-tauri-drag-region="deep" role="banner" aria-label="Окно Project Tor">
      <div className="tb-brand">
        <svg className="tb-mark" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" strokeWidth="1.7" />
          <path d="M12 5.9 L18.1 12 L12 18.1 L5.9 12 Z" fill="#FF4D2E" />
          <circle cx="12" cy="12" r="2.1" fill="#12161C" />
          <circle cx="12" cy="12" r="0.95" fill="#FFFFFF" />
        </svg>
        <span className="tb-name">Project Tor</span>
        <span className="tb-sep" aria-hidden="true" />
        <span className="tb-sub">редактор</span>
      </div>
      <div className="tb-drag" />
      <div className="tb-win" role="group" aria-label="Кнопки окна">
        <button
          type="button"
          className="tb-btn"
          data-win="min"
          title="Свернуть"
          aria-label="Свернуть окно"
          onClick={() => act('minimize')}
        >
          <svg viewBox="0 0 12 12" aria-hidden="true">
            <path d="M1.6 6h8.8" />
          </svg>
        </button>
        <button
          type="button"
          className="tb-btn"
          data-win="max"
          title={max ? 'Восстановить' : 'Развернуть'}
          aria-label={max ? 'Восстановить окно' : 'Развернуть окно'}
          onClick={() => act('toggleMaximize')}
        >
          {max ? (
            <svg viewBox="0 0 12 12" aria-hidden="true">
              <path d="M3.6 2.4h6v6" />
              <rect x="2.4" y="3.6" width="6" height="6" rx="0.5" />
            </svg>
          ) : (
            <svg viewBox="0 0 12 12" aria-hidden="true">
              <rect x="2.2" y="2.2" width="7.6" height="7.6" rx="0.7" />
            </svg>
          )}
        </button>
        <button
          type="button"
          className="tb-btn is-close"
          data-win="close"
          title="Закрыть"
          aria-label="Закрыть окно"
          onClick={() => act('close')}
        >
          <svg viewBox="0 0 12 12" aria-hidden="true">
            <path d="M2.4 2.4l7.2 7.2M9.6 2.4l-7.2 7.2" />
          </svg>
        </button>
      </div>
    </header>
  );
}
