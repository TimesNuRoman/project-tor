import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import {
  closeSite,
  openSite,
  reloadSite,
  siteBack,
  siteForward,
  siteFrameKey,
  toggleSiteMode,
  useSiteBrowser
} from '../lib/siteBrowser';
import {
  clearLiveLogs,
  getLiveLogs,
  receiveLiveDev,
  registerLiveFrame,
  subscribeLive,
  type DevLogEntry
} from '../lib/liveDev';

const SITE_SANDBOX =
  'allow-scripts allow-forms allow-modals allow-popups allow-downloads allow-pointer-lock';

const SOURCE_LABEL: Record<string, string> = {
  direct: 'напрямую',
  server: 'свой сервер',
  allorigins: 'через прокси',
  codetabs: 'через прокси',
  corsproxy: 'через прокси',
  reader: 'читалка',
  none: 'оригинал'
};

/**
 * Окно встроенного браузера в чате: чужой сайт по ссылке.
 * Адресная строка, история, консоль страницы и режим «оригинал».
 */
export default function SiteBrowser() {
  const st = useSiteBrowser();
  const [address, setAddress] = useState(st.url);
  const [full, setFull] = useState(false);
  const [devOpen, setDevOpen] = useState(false);
  const [logs, setLogs] = useState<DevLogEntry[]>([]);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const key = st.url ? siteFrameKey(st.url) : '';
  const errCount = logs.filter((l) => l.kind === 'error').length;

  useEffect(() => {
    setAddress(st.url);
  }, [st.url]);

  // Консоль сайта: подписываемся на записи дев-инструментов этой страницы.
  useEffect(() => {
    if (!key) {
      setLogs([]);
      return;
    }
    setLogs(getLiveLogs(key).slice());
    return subscribeLive(key, st.html, () => setLogs(getLiveLogs(key).slice()));
  }, [key, st.html]);

  // Сообщения из iframe: консоль/ошибки, ответы команд и переходы по ссылкам.
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      const frame = frameRef.current;
      if (!frame || e.source !== frame.contentWindow || !key) return;
      const d = e.data as {
        __torLive?: number;
        __torDev?: number;
        dev?: unknown;
        nav?: string;
        ready?: number;
      } | null;
      if (!d) return;
      if (d.__torDev === 1 || d.dev || d.ready) receiveLiveDev(key, d as Record<string, unknown>);
      if (d.__torLive === 1 && typeof d.nav === 'string' && d.nav) void openSite(d.nav);
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [key]);

  // Показываем страницу агенту как открытую в браузере: к iframe идут команды browser.
  useEffect(() => {
    if (!st.open || st.mode !== 'proxy' || st.loading || !st.html || !key) return;
    const frame = frameRef.current;
    if (!frame) return;
    return registerLiveFrame(key, st.html, frame, () => {
      clearLiveLogs(key);
      reloadSite();
    });
  }, [key, st.html, st.mode, st.loading, st.open, st.reloadTick, full]);

  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFull(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [full]);

  if (!st.open) return null;

  const frame = () => {
    if (!st.url) return null;
    if (st.mode === 'direct') {
      return (
        <iframe
          key={'site-direct-' + st.reloadTick}
          ref={frameRef}
          className="site-frame"
          title={st.title || 'Сайт'}
          src={st.url}
          sandbox={SITE_SANDBOX}
        />
      );
    }
    if (st.loading) {
      return (
        <div className="site-loading">
          <span className="site-spinner" />
          Загружаю сайт…
        </div>
      );
    }
    if (!st.html) return null;
    return (
      <iframe
        key={'site-proxy-' + st.reloadTick + (full ? '-f' : '-i')}
        ref={frameRef}
        className="site-frame"
        title={st.title || 'Сайт'}
        srcDoc={st.html}
        sandbox={SITE_SANDBOX}
      />
    );
  };

  const bar = (
    <div className="site-bar">
      <button
        className="site-btn"
        onClick={() => siteBack()}
        disabled={st.hIndex <= 0}
        title="Назад"
      >
        <Icon name="arrowLeft" size={15} />
      </button>
      <button
        className="site-btn"
        onClick={() => siteForward()}
        disabled={st.hIndex >= st.history.length - 1}
        title="Вперёд"
      >
        <Icon name="arrowRight" size={15} />
      </button>
      <input
        className="site-url"
        value={address}
        placeholder="ссылка на сайт, например example.com"
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        onChange={(e) => setAddress(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (address.trim()) void openSite(address);
          }
        }}
        onFocus={(e) => {
          try {
            e.target.select();
          } catch {
            /* не обязательно */
          }
        }}
      />
      <button
        className="site-btn go"
        onClick={() => {
          if (address.trim()) void openSite(address);
        }}
        title="Открыть адрес"
      >
        <Icon name="search" size={15} />
      </button>
      <button className="site-btn" onClick={() => reloadSite()} title="Перезапустить страницу">
        <Icon name="replace" size={14} />
      </button>
    </div>
  );

  const meta = (
    <div className="site-meta">
      <span className="site-dot" title="Сайт открыт в чате" />
      <span className="site-title" title={st.url}>
        {st.title || 'Сайт'}
      </span>
      <span className="site-source">{st.loading ? 'загружаю…' : st.mode === 'direct' ? 'оригинал' : SOURCE_LABEL[st.source] || ''}</span>
      <button
        className="site-btn text"
        onClick={() => void toggleSiteMode()}
        disabled={!st.url || st.loading}
        title={
          st.mode === 'proxy'
            ? 'Показать оригинал напрямую (без консоли и команд агента)'
            : 'Вернуться к загрузке через прокси (консоль и команды агента)'
        }
      >
        {st.mode === 'proxy' ? 'Оригинал' : 'Прокси'}
      </button>
      <button
        className={'site-btn' + (devOpen ? ' on' : '') + (errCount ? ' err' : '')}
        onClick={() => setDevOpen((v) => !v)}
        title={errCount ? 'Ошибки страницы: ' + errCount + ' · консоль' : 'Консоль страницы (дев-инструменты)'}
      >
        <Icon name="alert" size={14} />
        {errCount ? <span className="md-live-err-count">{errCount}</span> : null}
      </button>
      <button
        className="site-btn"
        onClick={() => setFull((v) => !v)}
        title={full ? 'Свернуть окно' : 'Во всё окно'}
      >
        <Icon name={full ? 'collapse' : 'expand'} size={14} />
      </button>
      <button
        className="site-btn"
        onClick={() => {
          setFull(false);
          closeSite();
        }}
        title="Закрыть браузер"
      >
        <Icon name="close" size={14} />
      </button>
    </div>
  );

  const dev = devOpen ? (
    <div className="md-live-dev site-dev">
      <div className="md-live-dev-head">
        <span>Консоль страницы</span>
        <span className="md-live-dev-count">{logs.length ? 'сообщений ' + logs.length : 'пусто'}</span>
        <button
          className="md-live-btn ico"
          onClick={() => {
            if (key) clearLiveLogs(key);
          }}
          title="Очистить консоль"
          disabled={!logs.length}
        >
          <Icon name="trash" size={12} />
        </button>
        <button className="md-live-btn ico" onClick={() => setDevOpen(false)} title="Скрыть консоль">
          <Icon name="close" size={12} />
        </button>
      </div>
      {logs.length ? (
        <div className="md-live-dev-list">
          {logs.slice(-60).map((l) => (
            <div key={l.id} className={'md-live-dev-row ' + l.kind}>
              <span className="md-live-dev-kind">{l.kind}</span>
              <span className="md-live-dev-text">{l.text}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="md-live-dev-empty">Ошибок и вывода в консоли пока нет.</div>
      )}
    </div>
  ) : null;

  const inner = (
    <>
      {bar}
      {meta}
      {st.error ? <div className="site-error">{st.error}</div> : null}
      {dev}
      {!st.url && !st.loading ? (
        <div className="site-empty">
          Вставь ссылку в адресную строку и нажми Enter — сайт откроется здесь, прямо в чате.
        </div>
      ) : null}
      {frame()}
    </>
  );

  if (full) {
    return createPortal(
      <div
        className="site-full"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) setFull(false);
        }}
      >
        <div className="site-full-box">{inner}</div>
      </div>,
      document.body
    );
  }
  return <div className="site-browser">{inner}</div>;
}
