import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../components/Icon';
import { LIVE_SANDBOX, liveDoc } from './liveDoc';
import { clearLiveLogs, liveKey } from './liveDev';
import type { ShownFile } from '@panel/core';

/**
 * Отдельное плавающее окно для сгенерированного: живой страницы, картинки или файла.
 * Пока страница генерируется (html-блок ещё не закрыт), окно полупрозрачное и вместо
 * готовой страницы показывает прозрачную паутину из линий и точек; как только код
 * дописан — паутина растворяется, проявляется страница.
 */
export type LiveWinContent =
  | { kind: 'page'; code: string; partial: boolean }
  | { kind: 'image'; url: string; caption?: string; name?: string }
  | { kind: 'file'; url: string; name: string };

interface WinState {
  open: boolean;
  /** Показываем отдельным системным окном (десктоп, контент из мини-чата). */
  native: boolean;
  seq: number;
  srcId: string;
  title: string;
  content: LiveWinContent | null;
}

let winState: WinState = { open: false, native: false, seq: 0, srcId: '', title: '', content: null };
let winSeq = 0;
const subs = new Set<() => void>();
const emitState = () => {
  for (const f of [...subs]) f();
};
function putState(next: WinState) {
  winState = next;
  emitState();
}

type TauriInvoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
function tauriInvoke(): TauriInvoke | null {
  const t = (window as unknown as { __TAURI__?: { core?: { invoke?: TauriInvoke } } }).__TAURI__;
  return t?.core?.invoke ?? null;
}

/**
 * В приложении для компьютера контент из мини-чата открываем отдельным системным
 * окном: мини-чат маленький и поверх всех программ, а окно просмотра стоит рядом
 * и не перекрывается звонком. В браузере и основном окне — плавающее окно страницы.
 */
function wantsNativeWindow(): boolean {
  return !!tauriInvoke() && location.hash.startsWith('#/mini');
}

function emptyState(): WinState {
  return { open: false, native: false, seq: ++winSeq, srcId: '', title: '', content: null };
}

/** Открыть или обновить окно: плавающее внутри страницы или системное (десктоп, мини-чат). */
function setWin(next: { srcId: string; title: string; content: LiveWinContent }) {
  const seq = ++winSeq;
  const native = wantsNativeWindow();
  putState({ open: true, native, seq, ...next });
  if (!native) return;
  const invoke = tauriInvoke();
  void Promise.resolve()
    .then(() => invoke!('live_open', { payload: JSON.stringify({ title: next.title, content: next.content }) }))
    .catch(() => {
      // Системное окно не открылось — показываем плавающее внутри мини-чата.
      if (winState.seq === seq && winState.open) putState({ ...winState, native: false });
    });
}

/** Открыть живую страницу в окне (или переключить окно на неё). */
export function openLivePage(srcId: string, code: string, partial: boolean, title = 'Живая страница') {
  setWin({ srcId, title, content: { kind: 'page', code, partial } });
}

/** Пока окно показывает эту страницу, подтягиваем пришедший код. */
export function updateLivePage(srcId: string, code: string, partial: boolean) {
  if (!winState.open || winState.srcId !== srcId) return;
  const c = winState.content;
  if (!c || c.kind !== 'page') return;
  if (c.code === code && c.partial === partial) return;
  setWin({ srcId: winState.srcId, title: winState.title, content: { kind: 'page', code, partial } });
}

export function openLiveImage(o: { url: string; caption?: string; name?: string }) {
  setWin({
    srcId: 'img:' + o.url,
    title: o.caption || o.name || 'Изображение',
    content: { kind: 'image', ...o }
  });
}

export function openLiveFile(o: { url: string; name: string }) {
  setWin({ srcId: 'file:' + o.url, title: o.name, content: { kind: 'file', ...o } });
}

/**
 * Открыть в окне то, что показал агент (инструмент show): html-страницу или отчёт —
 * страницей, картинку — картинкой, файл — карточкой скачивания.
 */
export function openShownInWindow(item: ShownFile) {
  if (item.page) {
    openLivePage('page:' + item.name + ':' + Date.now(), item.page, false, item.caption || item.name);
    return;
  }
  if (item.kind === 'image') {
    openLiveImage({ url: item.url, caption: item.caption, name: item.name });
    return;
  }
  openLiveFile({ url: item.url, name: item.name });
}

/** Закрыть окно (если передан srcId — только когда окно показывает именно его). */
export function closeLiveWin(srcId?: string) {
  if (!winState.open) return;
  if (srcId && winState.srcId !== srcId) return;
  const wasNative = winState.native;
  putState(emptyState());
  if (wasNative) {
    void Promise.resolve()
      .then(() => tauriInvoke()?.('live_close'))
      .catch(() => undefined);
  }
}

export function useLiveWin(): WinState {
  const [s, setS] = useState(winState);
  useEffect(() => {
    const f = () => setS(winState);
    subs.add(f);
    f();
    return () => {
      subs.delete(f);
    };
  }, []);
  return s;
}

/** Паутина живёт, пока идёт генерация; после неё ещё немного растворяется поверх страницы. */
export function useWebDissolve(partial: boolean): { web: boolean; out: boolean } {
  const [web, setWeb] = useState(partial);
  const [out, setOut] = useState(false);
  const prev = useRef(partial);
  useEffect(() => {
    const was = prev.current;
    prev.current = partial;
    if (partial) {
      setWeb(true);
      setOut(false);
      return;
    }
    if (!was) {
      setWeb(false);
      setOut(false);
      return;
    }
    setOut(true);
    const t = window.setTimeout(() => {
      setWeb(false);
      setOut(false);
    }, 640);
    return () => window.clearTimeout(t);
  }, [partial]);
  return { web, out };
}

interface WebNode {
  x: number;
  y: number;
  r: number;
  d: number;
}
interface WebEdge {
  a: number;
  b: number;
  d: number;
}

/** Постоянная «нейросеть» из точек и нитей: одна и та же для одной и той же страницы. */
function makeNet(seed: number): { nodes: WebNode[]; edges: WebEdge[] } {
  let s = (Math.imul(seed + 1, 2654435761) >>> 0) || 1;
  const rnd = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const nodes: WebNode[] = [];
  for (let i = 0; i < 34; i++) {
    nodes.push({ x: 16 + rnd() * 368, y: 14 + rnd() * 232, r: 0.9 + rnd() * 1.7, d: rnd() });
  }
  const edges: WebEdge[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const near = nodes
      .map((n, j) => ({ j, dist: Math.hypot(nodes[i].x - n.x, nodes[i].y - n.y) }))
      .filter((o) => o.j !== i && o.dist < 142)
      .sort((p, q) => p.dist - q.dist)
      .slice(0, 2);
    for (const o of near) {
      if (!edges.some((e) => (e.a === i && e.b === o.j) || (e.a === o.j && e.b === i))) {
        edges.push({ a: i, b: o.j, d: rnd() });
      }
    }
  }
  return { nodes, edges };
}

/** Прозрачная паутина: нити плетутся и растут, точки мерцают. */
export function LiveWeb({
  out = false,
  label = 'плетём страницу',
  seed = 5
}: {
  out?: boolean;
  label?: string | null;
  seed?: number;
}) {
  const net = useMemo(() => makeNet(seed), [seed]);
  return (
    <div className={'md-web' + (out ? ' is-out' : '')} data-live-web="1">
      <svg className="md-web-net" viewBox="0 0 400 260" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <g className="md-web-drift">
          <g className="md-web-still">
            {net.edges.map((e, i) => {
              const a = net.nodes[e.a];
              const b = net.nodes[e.b];
              return <line key={'s' + i} className="md-web-still-line" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />;
            })}
          </g>
          {net.edges.map((e, i) => {
            const a = net.nodes[e.a];
            const b = net.nodes[e.b];
            return (
              <line
                key={i}
                className={'md-web-line' + (i % 9 === 0 ? ' is-spark' : '')}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                pathLength={100}
                style={{ animationDelay: (-(e.d * 3.2)).toFixed(2) + 's' }}
              />
            );
          })}
          {net.nodes.map((n, i) => (
            <circle
              key={i}
              className={'md-web-dot' + (i % 7 === 0 ? ' is-spark' : '')}
              cx={n.x}
              cy={n.y}
              r={n.r}
              style={{ animationDelay: (-(n.d * 2.6)).toFixed(2) + 's' }}
            />
          ))}
        </g>
      </svg>
      {label ? (
        <span className="md-web-label" role="status">
          {label}
          <i />
          <i />
          <i />
        </span>
      ) : null}
    </div>
  );
}

interface Geom {
  x: number;
  y: number;
  w: number;
  h: number;
}

const MIN_W = 340;
const MIN_H = 260;
let lastGeom: Geom | null = null;

function defaultGeom(): Geom {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const w = Math.min(940, Math.max(MIN_W, vw - 32));
  const h = Math.min(660, Math.max(MIN_H, vh - 48));
  return { x: Math.round((vw - w) / 2), y: Math.max(12, Math.round((vh - h) / 2) - 8), w, h };
}

function clampWin(g: Geom): Geom {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const w = Math.max(MIN_W, Math.min(g.w, Math.max(MIN_W, vw - 16)));
  const h = Math.max(MIN_H, Math.min(g.h, Math.max(MIN_H, vh - 16)));
  return {
    x: Math.max(8, Math.min(g.x, Math.max(8, vw - w - 8))),
    y: Math.max(8, Math.min(g.y, Math.max(8, vh - h - 8))),
    w,
    h
  };
}

function LiveWindow({ title, content }: { title: string; content: LiveWinContent }) {
  const isPage = content.kind === 'page';
  const partial = isPage ? content.partial : false;
  const code = isPage ? content.code : '';
  const [geom, setGeom] = useState<Geom>(() => clampWin(lastGeom ?? defaultGeom()));
  const [drag, setDrag] = useState<'move' | 'size' | null>(null);
  const [nonce, setNonce] = useState(0);
  const dragRef = useRef<{ mode: 'move' | 'size'; sx: number; sy: number; g: Geom } | null>(null);
  const { web, out } = useWebDissolve(partial);

  // Позиция и размер окна живут до конца сессии: закрыл и открыл — там же, где было.
  useEffect(() => {
    lastGeom = geom;
  }, [geom]);

  useEffect(() => {
    const onResize = () => setGeom((g) => clampWin(g));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Esc закрывает окно и не даёт мини-чату спрятаться заодно.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      closeLiveWin();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const down = (mode: 'move' | 'size') => (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    if (mode === 'move' && (e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { mode, sx: e.clientX, sy: e.clientY, g: geom };
    setDrag(mode);
  };

  const move = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (d.mode === 'move') {
      setGeom(clampWin({ ...d.g, x: d.g.x + dx, y: d.g.y + dy }));
      return;
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    setGeom({
      ...d.g,
      w: Math.max(MIN_W, Math.min(d.g.w + dx, vw - d.g.x - 8)),
      h: Math.max(MIN_H, Math.min(d.g.h + dy, vh - d.g.y - 8))
    });
  };

  const up = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragRef.current) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* захват уже снят */
    }
    dragRef.current = null;
    setDrag(null);
  };

  const reload = () => {
    clearLiveLogs(liveKey(code));
    setNonce((n) => n + 1);
  };

  return (
    <div
      className={'md-win' + (partial ? ' is-pending' : '') + (drag ? ' is-drag' : '')}
      style={{ left: geom.x, top: geom.y, width: geom.w, height: geom.h }}
      data-live-win={content.kind}
      data-live-win-pending={partial ? '1' : '0'}
      role="dialog"
      aria-label={title}
    >
      <div
        className="md-win-head"
        data-live-drag="1"
        onPointerDown={down('move')}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        <span className="md-win-dot" />
        <span className="md-win-name">{title}</span>
        <span className="md-win-actions">
          {isPage && !partial ? (
            <button
              type="button"
              className="md-win-btn"
              data-live-reload="1"
              title="Перезапустить страницу"
              aria-label="Перезапустить страницу"
              onClick={reload}
            >
              <Icon name="replace" size={14} />
            </button>
          ) : null}
          <button
            type="button"
            className="md-win-btn"
            data-live-close="1"
            title="Закрыть (Esc)"
            aria-label="Закрыть окно"
            onClick={() => closeLiveWin()}
          >
            <Icon name="close" size={15} />
          </button>
        </span>
      </div>
      <div className="md-win-body">
        {content.kind === 'page' ? (
          <>
            {!content.partial ? (
              <iframe
                key={nonce}
                className="md-win-frame"
                title={title}
                sandbox={LIVE_SANDBOX}
                srcDoc={liveDoc(content.code)}
              />
            ) : null}
            {web ? <LiveWeb out={out} label={partial ? 'плетём страницу' : null} /> : null}
          </>
        ) : content.kind === 'image' ? (
          <div className="md-win-img">
            <img src={content.url} alt={content.caption || content.name || 'Изображение'} />
          </div>
        ) : (
          <div className="md-win-file">
            <span className="md-win-file-ic">
              <Icon name="file" size={26} />
            </span>
            <span className="md-win-file-name">{content.name}</span>
            <a className="md-win-dl" href={content.url} download={content.name}>
              <Icon name="download" size={15} />
              Скачать
            </a>
          </div>
        )}
      </div>
      <span
        className="md-win-resize"
        data-live-resize="1"
        title="Потянуть за угол"
        onPointerDown={down('size')}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      />
    </div>
  );
}

/** Хост окна: монтируется один раз в корне приложения (и окна мини-чата). */
export function LiveWindowHost() {
  const s = useLiveWin();
  // Системное окно просмотра закрыли крестиком — сбрасываем открытое состояние.
  useEffect(() => {
    const t = (window as unknown as {
      __TAURI__?: { event?: { listen?: (name: string, cb: () => void) => Promise<() => void> } };
    }).__TAURI__;
    const listen = t?.event?.listen;
    if (!listen) return;
    let dead = false;
    let un: (() => void) | null = null;
    void listen('live-closed', () => {
      if (winState.open && winState.native) putState(emptyState());
    })
      .then((fn) => {
        if (typeof fn !== 'function') return;
        if (dead) fn();
        else un = fn;
      })
      .catch(() => undefined);
    return () => {
      dead = true;
      if (un) un();
    };
  }, []);
  if (!s.open || !s.content || s.native) return null;
  return createPortal(
    <LiveWindow key={s.srcId} title={s.title} content={s.content} />,
    document.body
  );
}

/** Страница окна просмотра (#/live): то, что агент показал отдельным окном на компьютере. */
export function LivePage() {
  const [view, setView] = useState<{ title: string; content: LiveWinContent } | null>(null);

  useEffect(() => {
    const t = (window as unknown as {
      __TAURI__?: {
        core?: { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
        event?: { listen?: (name: string, cb: (ev: { payload?: unknown }) => void) => Promise<() => void> };
      };
    }).__TAURI__;
    let dead = false;
    let un: (() => void) | null = null;
    const apply = (raw: unknown) => {
      if (typeof raw !== 'string' || !raw) return;
      try {
        const data = JSON.parse(raw) as { title?: unknown; content?: LiveWinContent };
        const c = data?.content;
        if (!c || typeof c !== 'object') return;
        if (c.kind !== 'page' && c.kind !== 'image' && c.kind !== 'file') return;
        setView({ title: typeof data.title === 'string' ? data.title : 'Project Tor', content: c });
      } catch {
        /* битый payload — остаёмся на заглушке */
      }
    };
    void Promise.resolve()
      .then(() => t?.core?.invoke?.('live_get'))
      .then((raw) => {
        if (!dead) apply(raw);
      })
      .catch(() => undefined);
    const listen = t?.event?.listen;
    if (listen) {
      void listen('live-content', (ev) => {
        if (!dead) apply(ev?.payload);
      })
        .then((fn) => {
          if (typeof fn !== 'function') return;
          if (dead) fn();
          else un = fn;
        })
        .catch(() => undefined);
    }
    return () => {
      dead = true;
      if (un) un();
    };
  }, []);

  if (!view) {
    return (
      <div className="md-page is-empty" data-live-page="empty">
        <span className="md-page-empty-mark">Project Tor</span>
        <span className="md-page-empty-text">
          Окно просмотра — сюда агент показывает отчёты, страницы, картинки и файлы.
        </span>
      </div>
    );
  }
  const c = view.content;
  const partial = c.kind === 'page' ? c.partial : false;
  return (
    <div
      className={'md-page' + (partial ? ' is-pending' : '')}
      data-live-page="1"
      data-live-win={c.kind}
      aria-label={view.title}
    >
      {c.kind === 'page' ? (
        <>
          {!c.partial ? (
            <iframe
              className="md-page-frame"
              title={view.title}
              sandbox={LIVE_SANDBOX}
              srcDoc={liveDoc(c.code)}
            />
          ) : null}
          {partial ? <LiveWeb label="плетём страницу" /> : null}
        </>
      ) : c.kind === 'image' ? (
        <div className="md-page-img">
          <img src={c.url} alt={c.caption || c.name || view.title} />
        </div>
      ) : (
        <div className="md-page-file">
          <span className="md-win-file-ic">
            <Icon name="file" size={26} />
          </span>
          <span className="md-win-file-name">{c.name}</span>
          <a className="md-win-dl" href={c.url} download={c.name}>
            <Icon name="download" size={15} />
            Скачать
          </a>
        </div>
      )}
    </div>
  );
}
