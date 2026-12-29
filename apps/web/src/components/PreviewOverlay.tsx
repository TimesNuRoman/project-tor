import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { previewSheetHtml } from '@panel/core';
import Icon from './Icon';
import {
  parsePreviewHash,
  previewHash,
  previewSourceKey,
  useMockPreview,
  type PreviewSource,
  type PreviewWidth
} from '../lib/mockPreview';
import { withHeadSnippet } from '../lib/liveBlocks';
import {
  LIVE_DEV_PROBE,
  clearLiveLogs,
  getLiveLogs,
  receiveLiveDev,
  registerLiveFrame,
  subscribeLive,
  type DevLogEntry
} from '../lib/liveDev';

/**
 * Песочница страницы макета: скрипты, формы, всплывающие окна и скачивания
 * работают, как в браузере, но без доступа к хранилищу приложения (нет своего origin).
 */
const PREVIEW_SANDBOX =
  'allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads allow-pointer-lock';

/**
 * Перед страницей макета: снимаем принудительную min-width листа (чтобы на телефоне
 * работала адаптивная вёрстка) и ставим зонд консоли/ошибок.
 */
const PREVIEW_HEAD = '<style>html,body{min-width:0!important}</style>' + LIVE_DEV_PROBE;

const WIDTH_CHIPS: { id: Exclude<PreviewWidth, 'auto'>; label: string; hint: string }[] = [
  { id: 'fit', label: 'Вписать', hint: 'Макет целиком по ширине экрана' },
  { id: 'phone', label: 'Телефон', hint: 'Ширина 390 px — мобильная вёрстка' },
  { id: 'tablet', label: 'Планшет', hint: 'Ширина 768 px' },
  { id: 'desktop', label: 'ПК', hint: 'Ширина листа макета' }
];

const PHONE_W = 390;
const TABLET_W = 768;

interface Props {
  /** Окно открыто по адресу #/app/preview — при закрытии уходим на другой экран. */
  fromRoute?: boolean;
  /** Приложение уже подтянуло сохранённую работу (нужно для src=current в новой вкладке). */
  ready?: boolean;
  /** Закрыли окно, открытое по адресу (source не передан, если адрес некорректный). */
  onRouteClose?: (source?: PreviewSource) => void;
}

/**
 * Окно просмотра макета в интерактивном режиме браузера.
 *
 * Открывается поверх редактора (портал на body), поэтому чат и генерация ответа
 * не прерываются. Внутри — страница активного листа макета в iframe-песочнице:
 * кодовый лист работает как живая страница (кнопки, формы, скрипты), слоевой —
 * как статичная страница. Листы макета переключаются как страницы сайта, у
 * истории браузера свои кнопки «Назад»/«Вперёд».
 */
export default function PreviewOverlay({ fromRoute, ready, onRouteClose }: Props) {
  const open = useMockPreview((s) => s.open);
  const source = useMockPreview((s) => s.source);
  const doc = useMockPreview((s) => s.doc);
  const title = useMockPreview((s) => s.title);
  const pages = useMockPreview((s) => s.pages);
  const sheetId = useMockPreview((s) => s.sheetId);
  const history = useMockPreview((s) => s.history);
  const hIndex = useMockPreview((s) => s.hIndex);
  const loading = useMockPreview((s) => s.loading);
  const error = useMockPreview((s) => s.error);
  const widthMode = useMockPreview((s) => s.widthMode);
  const reloadTick = useMockPreview((s) => s.reloadTick);

  const [stage, setStage] = useState({ w: 0, h: 0 });
  const [devOpen, setDevOpen] = useState(false);
  const [logs, setLogs] = useState<DevLogEntry[]>([]);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLIFrameElement | null>(null);

  const srcKey = previewSourceKey(source);
  const page = pages.find((p) => p.id === sheetId) ?? null;
  const hasCode = !!page?.code;
  const devKey = open && sheetId ? 'pv:' + srcKey + ':' + sheetId : '';

  // --- Закрытие окна: сначала гасим состояние, потом (для — по адресу) уходим на экран ---
  const requestClose = useCallback(() => {
    const src = useMockPreview.getState().source;
    useMockPreview.getState().closePreview();
    if (fromRoute) onRouteClose?.(src);
  }, [fromRoute, onRouteClose]);

  // --- Открытие по адресу #/app/preview?src=... ---
  useEffect(() => {
    if (!fromRoute || ready === false) return;
    const sync = () => {
      const parsed = parsePreviewHash(location.hash);
      if (!parsed) {
        onRouteClose?.(undefined);
        return;
      }
      const cur = useMockPreview.getState();
      if (!cur.open || previewSourceKey(cur.source) !== previewSourceKey(parsed.source)) {
        void cur.openPreview(parsed.source, parsed.sheetId);
      } else if (parsed.sheetId && cur.sheetId !== parsed.sheetId) {
        cur.goSheet(parsed.sheetId);
      }
    };
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, [fromRoute, ready, onRouteClose]);

  // Ушли с адреса просмотра (например, кнопкой «Назад» в браузере) — окно закрываем.
  useEffect(() => {
    if (!fromRoute) return;
    return () => {
      useMockPreview.getState().closePreview();
    };
  }, [fromRoute]);

  // --- Esc закрывает просмотр ---
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      requestClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, requestClose]);

  // --- Размер сцены (экрана под панелями браузера) ---
  useEffect(() => {
    if (!open) return;
    const el = stageRef.current;
    if (!el) return;
    const read = () => {
      const r = el.getBoundingClientRect();
      const w = Math.round(r.width);
      const h = Math.round(r.height);
      if (w > 0 && h > 0) setStage((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    window.addEventListener('resize', read);
    window.addEventListener('orientationchange', read);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', read);
      window.removeEventListener('orientationchange', read);
    };
  }, [open, loading, doc]);

  // --- HTML страницы выбранного листа + зонд ---
  const rawHtml = useMemo(
    () =>
      doc
        ? previewSheetHtml(doc, sheetId, {
            title: page && pages.length > 1 ? title + ' — ' + page.name : title || 'Макет'
          })
        : '',
    [doc, sheetId, title, page?.name, pages.length]
  );
  const html = useMemo(() => (rawHtml ? withHeadSnippet(rawHtml, PREVIEW_HEAD) : ''), [rawHtml]);

  // --- Консоль страницы: новая страница — чистая консоль ---
  useEffect(() => {
    if (!open || !devKey) {
      setLogs([]);
      return;
    }
    clearLiveLogs(devKey);
    setLogs(getLiveLogs(devKey).slice());
    return subscribeLive(devKey, html, () => setLogs(getLiveLogs(devKey).slice()));
  }, [open, devKey, reloadTick, html]);

  // --- Сообщения из iframe: console.log/warn/error, ошибки JS, ready ---
  useEffect(() => {
    if (!open) return;
    const onMsg = (e: MessageEvent) => {
      const frame = frameRef.current;
      if (!frame || e.source !== frame.contentWindow || !devKey) return;
      const d = e.data as { __torLive?: number; __torDev?: number; dev?: unknown; ready?: number } | null;
      if (!d) return;
      if (d.__torDev === 1 || d.dev || d.ready) receiveLiveDev(devKey, d as Record<string, unknown>);
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [open, devKey]);

  // --- Страница доступна агенту (browser: snapshot/click/eval/text/logs) ---
  useEffect(() => {
    if (!open || loading || !html || !devKey) return;
    const frame = frameRef.current;
    if (!frame) return;
    return registerLiveFrame(devKey, html, frame, () => {
      clearLiveLogs(devKey);
      void useMockPreview.getState().reloadPreview();
    });
  }, [open, loading, html, devKey, reloadTick, stage.h]);

  if (!open) return null;

  // --- Ширина и масштаб страницы ---
  const sheetW = page?.w || doc?.size.w || 1200;
  const resolved: Exclude<PreviewWidth, 'auto'> =
    widthMode !== 'auto' ? widthMode : hasCode && page?.adaptive && stage.w > 0 && stage.w < 720 ? 'phone' : 'fit';
  let effW = sheetW;
  if (hasCode && stage.w > 0) {
    if (resolved === 'phone') effW = Math.min(PHONE_W, stage.w);
    else if (resolved === 'tablet') effW = TABLET_W;
    else effW = sheetW;
  }
  const scale = stage.w > 0 ? Math.min(1, stage.w / effW) : 1;
  const frameH = stage.h > 0 ? Math.round(stage.h / scale) : 0;
  const viewW = Math.round(effW * scale);
  const framed = stage.w > 0 && viewW < stage.w - 2;

  const errCount = logs.filter((l) => l.kind === 'error').length;
  const addr = (title || 'Макет') + (page && pages.length > 1 ? ' / ' + page.name : '');
  const frameKey = srcKey + ':' + sheetId + ':' + reloadTick;

  const doReload = () => {
    if (devKey) clearLiveLogs(devKey);
    void useMockPreview.getState().reloadPreview();
  };

  const inNewTab = () => {
    try {
      window.open(previewHash(source, sheetId || undefined), '_blank', 'noopener');
    } catch {
      /* всплывающие окна запрещены — окно уже открыто здесь */
    }
  };

  // Печать / PDF: открываем страницу листа в отдельном окне и зовём печать —
  // в диалоге браузера «Сохранить как PDF» даёт готовый PDF файлом.
  const printPage = () => {
    if (!rawHtml) return;
    let popup: Window | null = null;
    try {
      popup = window.open('', '_blank');
    } catch {
      popup = null;
    }
    if (!popup) return;
    try {
      popup.document.open();
      popup.document.write(rawHtml);
      popup.document.close();
    } catch {
      /* окно закрыли до записи — печатать нечего */
      return;
    }
    window.setTimeout(() => {
      try {
        popup?.focus();
        popup?.print();
      } catch {
        /* окно уже закрыто */
      }
    }, 600);
  };

  const body = (
    <div className="pv" role="dialog" aria-label="Просмотр макета в браузере">
      <div className="pv-bar">
        <button
          className="site-btn"
          onClick={() => useMockPreview.getState().back()}
          disabled={hIndex <= 0}
          title="Назад"
          aria-label="Назад"
        >
          <Icon name="arrowLeft" size={15} />
        </button>
        <button
          className="site-btn"
          onClick={() => useMockPreview.getState().forward()}
          disabled={hIndex < 0 || hIndex >= history.length - 1}
          title="Вперёд"
          aria-label="Вперёд"
        >
          <Icon name="arrowRight" size={15} />
        </button>
        <button className="site-btn" onClick={doReload} title="Перечитать макет и перезапустить страницу" aria-label="Перезагрузить">
          <Icon name="replace" size={14} />
        </button>
        <div className="pv-url" title={addr}>
          <span className="pv-scheme">tor://</span>
          <span className="pv-addr">{addr}</span>
        </div>
        <button
          className={'site-btn' + (devOpen ? ' on' : '') + (errCount ? ' err' : '')}
          onClick={() => setDevOpen((v) => !v)}
          title={errCount ? 'Ошибки страницы: ' + errCount + ' · консоль' : 'Консоль страницы'}
          aria-label="Консоль страницы"
        >
          <Icon name="alert" size={14} />
          {errCount ? <span className="md-live-err-count">{errCount}</span> : null}
        </button>
        <button className="site-btn" onClick={inNewTab} title="Открыть в новой вкладке браузера" aria-label="Открыть в новой вкладке">
          <Icon name="export" size={15} />
        </button>
        <button className="site-btn pv-print" onClick={printPage} title="Печать или сохранить как PDF" aria-label="Печать или сохранить как PDF">
          <Icon name="printer" size={15} />
        </button>
        <button className="site-btn pv-close" onClick={requestClose} title="Закрыть просмотр" aria-label="Закрыть просмотр">
          <Icon name="close" size={15} />
        </button>
      </div>

      {pages.length > 1 || hasCode ? (
        <div className="pv-tools">
          {pages.length > 1 ? (
            <div className="pv-group pv-sheets" role="tablist" aria-label="Листы макета">
              {pages.map((p) => (
                <button
                  key={p.id}
                  role="tab"
                  aria-selected={p.id === sheetId}
                  className={'pv-chip' + (p.id === sheetId ? ' on' : '')}
                  onClick={() => useMockPreview.getState().goSheet(p.id)}
                  title={p.name + (p.code ? ' · страница-код' : ' · слои')}
                >
                  {p.code ? <Icon name="code" size={12} /> : null}
                  {p.name}
                </button>
              ))}
            </div>
          ) : null}
          {hasCode ? (
            <div className="pv-group pv-widths" role="group" aria-label="Ширина страницы">
              {WIDTH_CHIPS.map((c) => (
                <button
                  key={c.id}
                  data-width={c.id}
                  className={'pv-chip' + (resolved === c.id ? ' on' : '')}
                  onClick={() => useMockPreview.getState().setWidthMode(c.id)}
                  title={c.hint}
                >
                  {c.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {error && doc ? <div className="site-error pv-error">{error}</div> : null}

      {devOpen ? (
        <div className="md-live-dev pv-dev">
          <div className="md-live-dev-head">
            <span>Консоль страницы</span>
            <span className="md-live-dev-count">{logs.length ? 'сообщений ' + logs.length : 'пусто'}</span>
            <button
              className="md-live-btn ico"
              onClick={() => {
                if (devKey) clearLiveLogs(devKey);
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
              {logs.slice(-80).map((l) => (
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
      ) : null}

      <div className="pv-stage" ref={stageRef}>
        {loading ? (
          <div className="pv-loading">
            <span className="site-spinner" /> Открываю макет…
          </div>
        ) : !doc ? (
          <div className="pv-fail">
            <Icon name="alert" size={26} />
            <p className="pv-fail-title">{error || 'Не удалось открыть макет'}</p>
            <div className="pv-fail-actions">
              <button className="pm-chip" onClick={() => void useMockPreview.getState().openPreview(source)}>
                Повторить
              </button>
              <button className="pm-chip" onClick={requestClose}>
                Закрыть
              </button>
            </div>
          </div>
        ) : (
          <div className={'pv-viewport' + (framed ? ' framed' : '')} style={{ width: viewW || undefined }}>
            <iframe
              key={frameKey}
              ref={frameRef}
              className="pv-frame"
              title={page ? (title || 'Макет') + ' — ' + page.name : title || 'Макет'}
              srcDoc={html}
              sandbox={PREVIEW_SANDBOX}
              style={
                frameH > 0
                  ? { width: effW, height: frameH, transform: 'scale(' + scale + ')' }
                  : { width: effW, height: '100%' }
              }
            />
          </div>
        )}
      </div>
    </div>
  );

  return createPortal(body, document.body);
}
