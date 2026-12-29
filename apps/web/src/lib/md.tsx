import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../components/Icon';
import { closeOpenLiveFence, fenceClose, fenceOpen, isLiveBlock } from './liveBlocks';
import {
  clearLiveLogs,
  getLiveLogs,
  liveKey,
  receiveLiveDev,
  registerLiveFrame,
  subscribeLive,
  type DevLogEntry
} from './liveDev';
import { LIVE_SANDBOX, liveDoc } from './liveDoc';
import { LiveWeb, closeLiveWin, openLivePage, updateLivePage, useWebDissolve } from './liveWin';

/**
 * Лёгкий безопасный рендер Markdown в React-узлы (без dangerouslySetInnerHTML).
 * Поддерживает: заголовки #..####, списки - / 1., цитаты >, код ``` и `…`,
 * жирный **…**, курсив *…*, зачёркнутый ~~…~~, ссылки [текст](https://…), ---.
 *
 * Блок ```html … ``` (закрытый) открывается в чате как живая страница:
 * интерактивный iframe в песочнице, кнопки «Страница / Код / Перезапуск / Во всё окно».
 */

const LIVE_MIN = 140;
const LIVE_MAX = 620;
const LIVE_DEFAULT = 320;

/** Живая HTML-страница из ответа агента: интерактивная прямо в чате. */
function LiveHtml({ code, partial }: { code: string; partial?: boolean }) {
  const [showCode, setShowCode] = useState(false);
  const [full, setFull] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [height, setHeight] = useState(LIVE_DEFAULT);
  const [devOpen, setDevOpen] = useState(false);
  const key = useMemo(() => liveKey(code), [code]);
  const [logs, setLogs] = useState<DevLogEntry[]>(() => getLiveLogs(key));
  const inlineRef = useRef<HTMLIFrameElement | null>(null);
  const fullRef = useRef<HTMLIFrameElement | null>(null);
  const errCount = logs.filter((l) => l.kind === 'error').length;
  // Стабильный адрес этой страницы: окно помнит, какую страницу показывает.
  const srcRef = useRef('');
  if (!srcRef.current) srcRef.current = 'live:' + Date.now().toString(36) + ':' + Math.random().toString(36).slice(2, 8);
  const { web, out: webOut } = useWebDissolve(!!partial);

  // Окно открыто на этой странице — подтягиваем в него пришедший код.
  useEffect(() => {
    updateLivePage(srcRef.current, code, !!partial);
  }, [code, partial]);

  // Страницу убрали из чата — её окно тоже закрываем.
  useEffect(() => () => closeLiveWin(srcRef.current), []);

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      const d = e.data as {
        __torLive?: number;
        __torDev?: number;
        h?: number;
        esc?: number;
        dev?: { k?: string; t?: string };
      } | null;
      if (!d) return;
      const fromInline = !!inlineRef.current && e.source === inlineRef.current.contentWindow;
      const fromFull = !!fullRef.current && e.source === fullRef.current.contentWindow;
      if (!fromInline && !fromFull) return;
      // Дев-инструменты: вывод консоли и ошибок страницы, ответы на команды агента.
      if (d.__torDev === 1 || d.dev) {
        receiveLiveDev(key, d as Record<string, unknown>);
        return;
      }
      if (d.__torLive !== 1) return;
      // Escape внутри страницы (фокус там) закрывает полноэкранный просмотр.
      if (d.esc) {
        setFull(false);
        return;
      }
      if (!fromInline) return;
      const h = Number(d.h);
      if (Number.isFinite(h) && h > 0) {
        setHeight(Math.max(LIVE_MIN, Math.min(LIVE_MAX, Math.ceil(h))));
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [key]);

  // Консоль страницы: подписываемся на записи дев-инструментов этого html.
  useEffect(() => {
    setLogs(getLiveLogs(key).slice());
    return subscribeLive(key, code, () => setLogs(getLiveLogs(key).slice()));
  }, [key, code]);

  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFull(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [full]);

  const reload = () => {
    clearLiveLogs(key);
    setHeight(LIVE_DEFAULT);
    setNonce((n) => n + 1);
  };

  // Показываем страницу агенту как открытую: к её iframe можно адресовать команды browser.
  useEffect(() => {
    if (showCode) return;
    const offs: (() => void)[] = [];
    if (inlineRef.current) offs.push(registerLiveFrame(key, code, inlineRef.current, reload));
    if (full && fullRef.current) offs.push(registerLiveFrame(key, code, fullRef.current, reload));
    return () => {
      for (const off of offs) off();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, code, nonce, full, showCode]);

  const frame = (grow?: boolean) => (
    <iframe
      key={(grow ? 'full' : 'inline') + nonce}
      ref={grow ? fullRef : inlineRef}
      className={'md-live-frame' + (grow ? ' grow' : '')}
      title="Живая страница"
      sandbox={LIVE_SANDBOX}
      srcDoc={liveDoc(code)}
      style={grow ? undefined : { height }}
    />
  );

  return (
    <div className={'md-live' + (partial ? ' is-pending' : '')}>
      <div className="md-live-head">
        <span className="md-live-dot" title="Страница работает" />
        <span className="md-live-name">Живая страница</span>
        <span className="md-live-actions">
          <button
            className={'md-live-btn ico' + (devOpen ? ' on' : '') + (errCount ? ' err' : '')}
            onClick={() => setDevOpen((v) => !v)}
            title={errCount ? 'Ошибки страницы: ' + errCount + ' · консоль' : 'Консоль страницы (дев-инструменты)'}
          >
            <Icon name="alert" size={13} />
            {errCount ? <span className="md-live-err-count">{errCount}</span> : null}
          </button>
          <button
            className={'md-live-btn' + (!showCode ? ' on' : '')}
            onClick={() => setShowCode(false)}
            title="Показать страницу"
          >
            <Icon name="eye" size={13} />
            Страница
          </button>
          <button
            className={'md-live-btn' + (showCode ? ' on' : '')}
            onClick={() => {
              setShowCode(true);
              setFull(false);
            }}
            title="Показать исходный код"
          >
            <Icon name="code" size={13} />
            Код
          </button>
          {!showCode ? (
            <button className="md-live-btn ico" onClick={reload} title="Перезапустить страницу">
              <Icon name="replace" size={13} />
            </button>
          ) : null}
          {!showCode ? (
            <button
              type="button"
              className="md-live-btn"
              data-live-window="1"
              onClick={() => openLivePage(srcRef.current, code, !!partial)}
              title="Открыть страницу в отдельном окне"
            >
              <Icon name="window" size={13} />
              В окно
            </button>
          ) : null}
          {!showCode ? (
            <button className="md-live-btn ico" onClick={() => setFull(true)} title="Во всё окно">
              <Icon name="expand" size={13} />
            </button>
          ) : null}
        </span>
      </div>
      {partial ? (
        <div className="md-live-note">Страница генерируется — паутина плетётся по мере кода.</div>
      ) : null}
      {devOpen ? (
        <div className="md-live-dev">
          <div className="md-live-dev-head">
            <span>Консоль страницы</span>
            <span className="md-live-dev-count">
              {logs.length ? 'сообщений ' + logs.length : 'пусто'}
            </span>
            <button
              className="md-live-btn ico"
              onClick={() => clearLiveLogs(key)}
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
      ) : null}
      {showCode ? (
        <pre className="md-code md-live-code">
          <code>{code}</code>
        </pre>
      ) : (
        <div className={'md-live-stage' + (partial ? ' is-pending' : '')}>
          {!partial ? frame() : null}
          {web ? <LiveWeb out={webOut} label={partial ? 'плетём страницу' : null} /> : null}
        </div>
      )}
      {full && !showCode
        ? createPortal(
            <div
              className="md-live-full"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) setFull(false);
              }}
            >
              <div className="md-live-full-box">
                <div className="md-live-head">
                  <span className="md-live-dot" />
                  <span className="md-live-name">Живая страница</span>
                  <span className="md-live-actions">
                    <button className="md-live-btn ico" onClick={reload} title="Перезапустить">
                      <Icon name="replace" size={13} />
                    </button>
                    <button
                      className="md-live-btn ico"
                      onClick={() => setFull(false)}
                      title="Закрыть"
                    >
                      <Icon name="close" size={13} />
                    </button>
                  </span>
                </div>
                <div className={'md-live-stage is-full' + (partial ? ' is-pending' : '')}>
                  {!partial ? frame(true) : null}
                  {web ? <LiveWeb out={webOut} label={partial ? 'плетём страницу' : null} /> : null}
                </div>
              </div>
            </div>,
            document.body
          )
        : null}
    </div>
  );
}

function inlineNodes(text: string, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re =
    /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(__[^_\n]+__)|(\*[^*\n]+\*)|((?<![\p{L}\p{N}_])_[^_\n]+_(?![\p{L}\p{N}_]))|(~~[^~\n]+~~)|(\[([^\]]+)\]\((https?:\/\/[^\s)]+)\))/gu;
  let last = 0;
  let k = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const key = keyBase + '_' + k++;
    if (m[1]) out.push(<code key={key}>{m[1].slice(1, -1)}</code>);
    else if (m[2]) out.push(<strong key={key}>{inlineNodes(m[2].slice(2, -2), key)}</strong>);
    else if (m[3]) out.push(<strong key={key}>{inlineNodes(m[3].slice(2, -2), key)}</strong>);
    else if (m[4]) out.push(<em key={key}>{inlineNodes(m[4].slice(1, -1), key)}</em>);
    else if (m[5]) out.push(<em key={key}>{inlineNodes(m[5].slice(1, -1), key)}</em>);
    else if (m[6]) out.push(<del key={key}>{inlineNodes(m[6].slice(2, -2), key)}</del>);
    else if (m[7] && m[8] && m[9])
      out.push(
        <a key={key} href={m[9]} target="_blank" rel="noreferrer noopener">
          {inlineNodes(m[8], key)}
        </a>
      );
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function isBlockStart(line: string): boolean {
  return /^\s*(`{3,}|~{3,}|#{1,4}\s|>\s?|[-*•]\s+|\d+[.)]\s+|\||(-{3,}|\*{3,}|_{3,})\s*$)/.test(line);
}

/** Строка-разделитель таблицы: |---|:--:|---| */
function isTableSep(line: string): boolean {
  if (!line || !line.includes('-')) return false;
  return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(line);
}

/** Ячейки строки таблицы: «| a | b |» → [a, b]. */
function tableCells(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, '|').trim());
}

/** Таблица Markdown (шапка + строка-разделитель + строки) → настоящая таблица. */
function isTableStart(lines: string[], i: number): boolean {
  return i + 1 < lines.length && lines[i].includes('|') && isTableSep(lines[i + 1]);
}

function renderBlocks(source: string, streaming = false): ReactNode[] {
  const lines = (source ?? '').replace(/\r\n?/g, '\n').split('\n');
  const out: ReactNode[] = [];
  let i = 0;
  let key = 0;
  const nextKey = () => 'b' + key++;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    // Блок кода ``` или ~~~ (забор любой длины; незакрытый при потоке — код до конца)
    const op = fenceOpen(line);
    if (op) {
      i++;
      const buf: string[] = [];
      while (i < lines.length && !fenceClose(lines[i], op.ch, op.len)) {
        buf.push(lines[i]);
        i++;
      }
      const closed = i < lines.length;
      if (closed) i++;
      const code = buf.join('\n');
      // HTML-блок — живая интерактивная страница: закрытый, а в готовом ответе —
      // даже если модель не дописала закрывающий забор (оборванный ответ).
      if (isLiveBlock(op.lang, code)) {
        out.push(<LiveHtml key={nextKey()} code={code} partial={!closed && streaming} />);
        continue;
      }
      out.push(
        <pre key={nextKey()} className="md-code">
          <code>{code}</code>
        </pre>
      );
      continue;
    }
    // Заголовок
    const h = /^\s*(#{1,4})\s+(.*?)\s*#*\s*$/.exec(line);
    if (h) {
      const lvl = h[1].length;
      const content = inlineNodes(h[2], nextKey());
      if (lvl === 1) out.push(<h1 key={nextKey()}>{content}</h1>);
      else if (lvl === 2) out.push(<h2 key={nextKey()}>{content}</h2>);
      else if (lvl === 3) out.push(<h3 key={nextKey()}>{content}</h3>);
      else out.push(<h4 key={nextKey()}>{content}</h4>);
      i++;
      continue;
    }
    // Таблица Markdown: шапка, строка «|---|---|», строки с «|»
    if (isTableStart(lines, i)) {
      const head = tableCells(lines[i]);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(tableCells(lines[i]));
        i++;
      }
      out.push(
        <div className="md-table-wrap" key={nextKey()}>
          <table className="md-table">
            <thead>
              <tr>
                {head.map((c, j) => (
                  <th key={j}>{inlineNodes(c, 'th' + j)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri}>
                  {head.map((_, ci) => (
                    <td key={ci}>{inlineNodes(r[ci] ?? '', 'td' + ri + '_' + ci)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }
    // Горизонтальная линия
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      out.push(<hr key={nextKey()} />);
      i++;
      continue;
    }
    // Цитата
    if (/^\s*>\s?/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        buf.push(lines[i].replace(/^\s*>\s?/, ''));
        i++;
      }
      out.push(<blockquote key={nextKey()}>{renderBlocks(buf.join('\n'), streaming)}</blockquote>);
      continue;
    }
    // Неупорядоченный список
    if (/^\s*[-*•]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*•]\s+/, ''));
        i++;
      }
      out.push(
        <ul key={nextKey()}>
          {items.map((it, j) => (
            <li key={j}>{inlineNodes(it, 'li' + j)}</li>
          ))}
        </ul>
      );
      continue;
    }
    // Нумерованный список
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      const start = parseInt(line.trim(), 10);
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+[.)]\s+/, ''));
        i++;
      }
      out.push(
        <ol key={nextKey()} start={Number.isFinite(start) && start !== 1 ? start : undefined}>
          {items.map((it, j) => (
            <li key={j}>{inlineNodes(it, 'oli' + j)}</li>
          ))}
        </ol>
      );
      continue;
    }
    // Абзац: строки до пустой или до начала нового блока
    const buf: string[] = [];
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) {
      buf.push(lines[i]);
      i++;
    }
    if (!buf.length) {
      buf.push(lines[i]);
      i++;
    }
    out.push(<p key={nextKey()}>{inlineNodes(buf.join('\n'), nextKey())}</p>);
  }
  return out;
}

/** Текст ответа агента с форматированием Markdown. */
export default function MarkdownText({ text, streaming }: { text: string; streaming?: boolean }) {
  return <div className="md">{renderBlocks(text, !!streaming)}</div>;
}
