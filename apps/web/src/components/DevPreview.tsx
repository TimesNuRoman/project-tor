import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from './Icon';
import { useDevStudio, type DevLog } from '../lib/devStudio';

/** Крючок в страницу превью: console.*, ошибки JS и необработанные обещания летят в родителя. */
const HOOK = `(function () {
  var fmt = function (a) {
    if (a === null) return 'null';
    if (a === undefined) return 'undefined';
    if (typeof a === 'object') {
      try { return JSON.stringify(a); } catch (e) { return String(a); }
    }
    return String(a);
  };
  var send = function (kind, args) {
    try {
      var text = Array.prototype.map.call(args, fmt).join(' ');
      parent.postMessage({ source: 'panel-dev', kind: kind, text: text }, '*');
    } catch (e) {}
  };
  ['log', 'info', 'warn', 'error', 'debug'].forEach(function (k) {
    var orig = console[k];
    console[k] = function () {
      send(k, arguments);
      try { orig.apply(console, arguments); } catch (e) {}
    };
  });
  window.addEventListener('error', function (e) {
    send('error', ['Ошибка: ' + (e.message || 'unknown') + (e.lineno ? ' (строка ' + e.lineno + ')' : '')]);
  });
  window.addEventListener('unhandledrejection', function (e) {
    var r = e && e.reason;
    send('error', ['Необработанное обещание: ' + (r && r.message ? r.message : String(r))]);
  });
})();`;

function injectHook(html: string): string {
  if (!html) {
    return '<!doctype html><html lang="ru"><body><p style="font:14px system-ui;padding:16px;color:#6b7280">Превью пока нет: добавь index.html в проект.</p></body></html>';
  }
  const tag = '<script data-dev-hook="1">' + HOOK + '</script>';
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (m) => m + '\n' + tag);
  if (/<html[^>]*>/i.test(html)) return html.replace(/<html[^>]*>/i, (m) => m + '\n' + tag);
  return tag + html;
}

const FILTERS: { id: 'all' | 'log' | 'warn' | 'error'; label: string }[] = [
  { id: 'all', label: 'Все' },
  { id: 'log', label: 'Лог' },
  { id: 'warn', label: 'Предупр.' },
  { id: 'error', label: 'Ошибки' }
];

/** Правая колонка: живое превью собранной страницы и её консоль с фильтрами. */
export default function DevPreview() {
  const preview = useDevStudio((s) => s.preview);
  const mock = useDevStudio((s) => s.mock);
  const logs = useDevStudio((s) => s.logs);
  const clearLogs = useDevStudio((s) => s.clearLogs);
  const [filter, setFilter] = useState<'all' | 'log' | 'warn' | 'error'>('all');
  const [nonce, setNonce] = useState(0);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });

  // Живой макет показываем вписанным в окно превью: масштаб по ширине листа.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const read = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const sheetW = Math.max(1, mock.w || 1200);
  const scale = box.w > 0 ? Math.min(1, box.w / sheetW) : 1;
  const viewW = Math.round(sheetW * scale);
  const viewH = box.h > 0 ? Math.round(box.h / scale) : 700;
  const doc = useMemo(() => injectHook(preview.html), [preview.html]);
  const listRef = useRef<HTMLDivElement | null>(null);
  const errCount = logs.filter((l) => l.kind === 'error').length;

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      const d = e.data as { source?: string; kind?: string; text?: string } | null;
      if (!d || d.source !== 'panel-dev') return;
      const k = String(d.kind ?? 'log');
      const kind: DevLog['kind'] = k === 'warn' || k === 'error' || k === 'info' || k === 'debug' ? k : 'log';
      useDevStudio.getState().pushLog(kind, String(d.text ?? ''));
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [logs, filter]);

  const shown = logs.filter((l) =>
    filter === 'all'
      ? true
      : filter === 'error'
        ? l.kind === 'error'
        : filter === 'warn'
          ? l.kind === 'warn'
          : l.kind === 'log' || l.kind === 'info'
  );

  return (
    <aside className="dev-right">
      <div className="dev-pane-head">
        <span className="dev-pane-title">Макет</span>
        <span className="dev-muted" data-dev="pv-sheet" title="Живое превью активного листа макета — то же, что «Смотреть в браузере»">
          лист «{mock.sheetName}» · {mock.isCode ? 'код' : 'блоки'}
        </span>
        <span className="grow" />
        <button
          className="dev-icon-btn"
          data-dev="reload-preview"
          title="Перезапустить страницу"
          aria-label="Перезапустить превью"
          onClick={() => {
            clearLogs();
            setNonce((n) => n + 1);
          }}
        >
          <Icon name="redo" size={14} />
        </button>
      </div>
      <div className="dev-pv-wrap" ref={wrapRef}>
        <div className="dev-pv-stage" style={{ width: viewW || '100%', height: box.h || '100%' }} data-dev="preview-stage">
          <iframe
            key={nonce}
            className="dev-pv-frame"
            data-dev="preview"
            title={'Живой макет: ' + mock.sheetName}
            sandbox="allow-scripts allow-modals allow-forms allow-popups"
            srcDoc={doc}
            style={{ width: sheetW, height: viewH, transform: 'scale(' + scale + ')', transformOrigin: '0 0' }}
          />
        </div>
      </div>
      {preview.errors.length ? (
        <div className="dev-pv-errors" data-dev="preview-errors">
          {preview.errors.slice(0, 4).map((e, i) => (
            <div key={i} className="dev-pv-err">
              {e.path}
              {e.line ? ':' + e.line : ''} — {e.message}
            </div>
          ))}
        </div>
      ) : null}
      <div className="dev-console">
        <div className="dev-console-head">
          <span className="dev-pane-title">Консоль</span>
          <span className="dev-muted">{logs.length}</span>
          {errCount ? <span className="dev-err-badge">{errCount}</span> : null}
          <span className="grow" />
          <div className="dev-seg small" role="group" aria-label="Фильтр консоли">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                className={'dev-seg-btn' + (filter === f.id ? ' is-on' : '')}
                data-dev-filter={f.id}
                aria-pressed={filter === f.id}
                onClick={() => setFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>
          <button className="dev-icon-btn" data-dev="clear-console" title="Очистить консоль" aria-label="Очистить консоль" onClick={clearLogs}>
            <Icon name="trash" size={13} />
          </button>
        </div>
        <div className="dev-console-list" data-dev="console" ref={listRef}>
          {shown.length ? (
            shown.map((l) => (
              <div key={l.id} className={'dev-log kind-' + l.kind} data-kind={l.kind}>
                <span className="dev-log-time">
                  {new Date(l.at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                </span>
                <span className="dev-log-kind">{l.kind}</span>
                <span className="dev-log-text">{l.text}</span>
              </div>
            ))
          ) : (
            <div className="dev-empty small">Пока пусто — console.log страницы и ошибки JS появятся здесь.</div>
          )}
        </div>
      </div>
    </aside>
  );
}
