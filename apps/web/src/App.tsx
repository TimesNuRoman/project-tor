import { useEffect, useMemo, useRef, useState } from 'react';
import Canvas from './components/Canvas';
import SheetBar from './components/SheetBar';
import PreviewOverlay from './components/PreviewOverlay';
import KitSheet from './components/KitSheet';
import Rail from './components/Rail';
import Layers from './components/Layers';
import SidePanel, { type SideTab } from './components/SidePanel';
import AgentPanel from './components/AgentPanel';
import CommandPalette from './components/CommandPalette';
import Landing from './components/Landing';
import ProjectsScreen from './components/ProjectsScreen';
import ForumScreen from './components/ForumScreen';
import NotesScreen from './components/NotesScreen';
import BrandScreen from './components/BrandScreen';
import IconsScreen from './components/IconsScreen';
import DevScreen from './components/DevScreen';
import SettingsScreen from './components/SettingsScreen';
import IntegrationsScreen from './components/IntegrationsScreen';
import LibraryScreen from './components/LibraryScreen';
import StorageScreen from './components/StorageScreen';
import VMemoryScreen from './components/VMemoryScreen';
import ProjectMapScreen from './components/ProjectMapScreen';
import UpdateBanner from './components/UpdateBanner';
import HelpOverlay from './components/HelpOverlay';
import AnimSheet from './components/AnimSheet';
import BrandBookSheet from './components/BrandBookSheet';
import DesignCodeSheet from './components/DesignCodeSheet';
import InstaSheet from './components/InstaSheet';
import CompositionSheet from './components/CompositionSheet';
import BackdropSheet from './components/BackdropSheet';
import LetteringSheet from './components/LetteringSheet';
import FontGenSheet from './components/FontGenSheet';
import MatteProgress from './components/MatteProgress';
import { useEditor, type Tool } from './state';
import { openCurrentPreview } from './lib/mockPreview';
import { openKitSheet } from './lib/kitUi';
import { loadLocal, localActiveId, localProjects, saveLocal, saveLocalProjectDoc } from './lib/persist';
import { setFileContextProvider } from './lib/storage';
import { syncChatScope } from './lib/chat';
import { backfillLiveProjectsFromChats } from './lib/liveProjects';
import { trackFeatureUse } from './lib/usageStats';
import { saveDesign } from './lib/designFile';
import { useCloud } from './lib/cloud';
import { connectBridge, disconnectBridge } from './lib/bridge';
import {
  applyAutoLayout,
  duplicateNode,
  groupNodes,
  isCodeSheet,
  normalizePaths,
  removeNode,
  syncActiveSheet,
  ungroupNode
} from '@panel/core';
import { cloneForPaste, copyNodes, readNodes } from './lib/clipboard';
import Icon from './components/Icon';

const TOOL_KEYS: Record<string, Tool> = {
  v: 'select',
  h: 'hand',
  f: 'frame',
  r: 'rect',
  o: 'ellipse',
  l: 'line',
  t: 'text',
  g: 'polygon',
  s: 'star',
  b: 'brush'
};

type Route = 'landing' | 'projects' | 'settings' | 'integrations' | 'library' | 'storage' | 'vmemory' | 'map' | 'editor' | 'forum' | 'notes' | 'brand' | 'icons' | 'preview' | 'dev';

/** Порядок экранов для направления анимации перехода (как вкладки навбара слева направо). */
const ROUTE_SEQ: Route[] = [
  'landing', 'projects', 'map', 'storage', 'vmemory', 'forum', 'integrations', 'settings', 'library', 'editor',
  'brand', 'icons', 'dev', 'notes', 'preview'
];

function routeOf(hash: string): Route {
  if (hash.startsWith('#/app/preview')) return 'preview';
  if (hash.startsWith('#/app/editor')) return 'editor';
  if (hash.startsWith('#/app/integrations')) return 'integrations';
  if (hash.startsWith('#/app/settings')) return 'settings';
  if (hash.startsWith('#/app/library')) return 'library';
  if (hash.startsWith('#/app/storage')) return 'storage';
  if (hash.startsWith('#/app/vmemory')) return 'vmemory';
  if (hash.startsWith('#/app/map')) return 'map';
  if (hash.startsWith('#/app/forum')) return 'forum';
  if (hash.startsWith('#/app/notes')) return 'notes';
  if (hash.startsWith('#/app/brand')) return 'brand';
  if (hash.startsWith('#/app/icons')) return 'icons';
  if (hash.startsWith('#/app/dev')) return 'dev';
  if (hash.startsWith('#/app/projects')) return 'projects';
  if (hash.startsWith('#/app')) return 'projects';
  return 'landing';
}

// Экспортные файлы попадают в хранилище с пометкой, из какого проекта их выгрузили.
setFileContextProvider(() => {
  const aid = localActiveId();
  if (aid) {
    const p = localProjects().find((x) => x.id === aid);
    return { projectId: 'local:' + aid, projectTitle: p?.title };
  }
  const c = useCloud.getState();
  if (c.projectId) {
    const p = c.projects.find((x) => x.id === c.projectId);
    return { projectId: 'cloud:' + c.projectId, projectTitle: p?.title };
  }
  return {};
});

export default function App() {
  const doc = useEditor((s) => s.doc);
  const [hydrated, setHydrated] = useState(false);

  // Старые ответы чата с живыми страницами (блоки html) попадают в хранилище проектов.
  useEffect(() => {
    void backfillLiveProjectsFromChats();
  }, []);

  // Автосохранение доски: работа агента и правки не теряются после перезагрузки
  useEffect(() => {
    if (!hydrated) return;
    const t = setTimeout(() => {
      void saveLocal(doc);
      // Активный локальный проект сохраняем в его собственную запись,
      // чтобы несколько макетов жили отдельно друг от друга.
      const aid = localActiveId();
      if (aid) void saveLocalProjectDoc(aid, doc);
      else {
        const c = useCloud.getState();
        // Открыт облачный проект (например, с телефона) — сохраняем и на сервер.
        if (c.projectId && c.serverEnabled && c.token) void c.save(doc).catch(() => undefined);
      }
    }, 500);
    return () => clearTimeout(t);
  }, [doc, hydrated]);
  const selection = useEditor((s) => s.selection);
  const tool = useEditor((s) => s.tool);
  const setTool = useEditor((s) => s.setTool);
  const select = useEditor((s) => s.select);
  const commit = useEditor((s) => s.commit);
  const undo = useEditor((s) => s.undo);
  const redo = useEditor((s) => s.redo);
  const codeViews = useEditor((s) => s.codeViews);
  const setCodeViews = useEditor((s) => s.setCodeViews);

  const [tab, setTab] = useState<SideTab>('props');
  const [route, setRoute] = useState<Route>(routeOf(location.hash));
  // Анимация смены экрана: направление зависит от того, куда по списку разделов ушли.
  const routeRef = useRef<Route>(route);
  routeRef.current = route;
  const [routeAnim, setRouteAnim] = useState<{ dir: 'fwd' | 'back'; n: number }>({ dir: 'fwd', n: 0 });
  const noteRoute = (next: Route) => {
    const from = routeRef.current;
    if (from === next) return;
    const a = ROUTE_SEQ.indexOf(from);
    const b = ROUTE_SEQ.indexOf(next);
    setRouteAnim((s) => ({ dir: a >= 0 && b >= 0 && b < a ? 'back' : 'fwd', n: s.n + 1 }));
    routeRef.current = next;
  };
  const appCls = 'app route-' + routeAnim.dir;
  const appKey = route + ':' + routeAnim.n;
  const [sheet, setSheet] = useState<'none' | 'layers' | 'side'>('none');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [agentOpen, setAgentOpen] = useState(true);
  
  const [agentMode, setAgentMode] = useState<'compact' | 'full'>('compact');
  const [agentHeight, setAgentHeight] = useState(300);
  const resizeRef = useRef<{ y: number; h: number } | null>(null);
  // Тяга за шапку чата: высота едет за пальцем, затем плавно доводится до нужного вида.
  const [sheetDrag, setSheetDrag] = useState<{ h: number } | null>(null);
  const sheetDragRef = useRef<{
    y0: number;
    t0: number;
    startH: number;
    startMode: 'compact' | 'full';
    moved: boolean;
    tapToggle: boolean;
    lastY: number;
    lastT: number;
    vy: number;
  } | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const panelWrapRef = useRef<HTMLDivElement | null>(null);
  // Размер доступной области: по умолчанию — экран, а не абстрактные 1200×800.
  const [box, setBox] = useState(() => ({
    w: typeof window === 'undefined' ? 1200 : window.innerWidth,
    h: typeof window === 'undefined' ? 800 : window.innerHeight
  }));
  const [compactH, setCompactH] = useState(140);

  useEffect(() => {
    loadLocal().then((saved) => {
      if (saved && Array.isArray(saved.nodes)) {
        // Раскладка применяется и при загрузке: контейнеры с авто-лейаутом
        // должны встать на места, а не остаться с прошлых координат.
        useEditor.setState({ doc: applyAutoLayout(syncActiveSheet(normalizePaths(saved))) });
      }
      setHydrated(true);
    });
  }, []);

  // Выделенные объекты автоматически прикрепляются к чату
  const attachedNodes = useEditor((s) => s.attachedNodes);
  const setAttachedNodes = useEditor((s) => s.setAttachedNodes);
  useEffect(() => {
    const nodes = doc.nodes
      .filter((n) => selection.includes(n.id))
      .map((n) => ({
        id: n.id,
        type: n.type,
        name: n.name,
        x: Math.round(n.x),
        y: Math.round(n.y),
        w: Math.round(n.w),
        h: Math.round(n.h),
        text: (n as unknown as { text?: string }).text,
        fill: n.fill
      }));
    setAttachedNodes(nodes);
  }, [doc.nodes, selection, setAttachedNodes]);

  const serverUrl = useCloud((s) => s.serverUrl);
  const token = useCloud((s) => s.token);
  const projects = useCloud((s) => s.projects);
  const projectId = useCloud((s) => s.projectId);
  const loadModel = useCloud((s) => s.loadModel);
  const restore = useCloud((s) => s.restore);
  const chatTitle =
    (projectId ? projects.find((p) => p.id === projectId)?.title : undefined) ?? 'Чат с дизайнером';

  useEffect(() => {
    void loadModel();
    void restore();
  }, [loadModel, restore]);

  // У каждого проекта свой список чатов: переключаем область при смене проекта или экрана.
  useEffect(() => {
    if (hydrated) syncChatScope();
  }, [hydrated, route, projectId]);
  const serverEnabled = useCloud((s) => s.serverEnabled);
  useEffect(() => {
    if (!token || !serverEnabled) {
      disconnectBridge();
      return;
    }
    connectBridge(serverUrl, token);
    return () => disconnectBridge();
  }, [serverUrl, token, serverEnabled]);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!resizeRef.current) return;
      const delta = resizeRef.current.y - e.clientY;
      setAgentHeight(Math.min(560, Math.max(180, resizeRef.current.h + delta)));
    };
    const onUp = () => {
      resizeRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, []);

  // Геометрия панели: считаем в пикселях, чтобы переход compact <-> full был плавным.
  // Ширину всегда берём от экрана: иначе на телефоне панель растягивает вьюпорт.
  useEffect(() => {
    if (route !== 'editor') return;
    const el = panelRef.current?.parentElement;
    if (!el) return;
    // Экран на телефоне может быть уже, чем вёрстка: берём минимум из всех источников.
    const viewportW = () =>
      Math.min(
        window.innerWidth,
        document.documentElement.clientWidth,
        window.visualViewport?.width ?? window.innerWidth
      );
    const viewportH = () =>
      Math.min(
        window.innerHeight,
        document.documentElement.clientHeight,
        window.visualViewport?.height ?? window.innerHeight
      );
    const read = () => {
      // Когда экран редактора уходит из DOM (например, открыли «Проекты»),
      // размеры обнуляются — такие замеры игнорируем, иначе чат уедет.
      if (!el.isConnected || el.clientWidth === 0 || el.clientHeight === 0) return;
      setBox({
        w: Math.min(el.clientWidth, viewportW()),
        h: Math.min(el.clientHeight, viewportH())
      });
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    window.addEventListener('resize', read);
    window.addEventListener('orientationchange', read);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', read);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', read);
      window.removeEventListener('orientationchange', read);
      if (window.visualViewport) window.visualViewport.removeEventListener('resize', read);
    };
  }, [agentOpen, route]);

  // Высота компактного вида меряется по содержимому панели.
  // Эффект переподключается, когда панель появляется на экране (смена маршрута
  // или открытие чата), и следит за содержимым, а не только за обёрткой:
  // иначе высота остаётся от прошлого монтирования и снизу копится пустота.
  useEffect(() => {
    if (!agentOpen) return;
    const el = panelWrapRef.current;
    if (!el) return;
    const read = () => {
      if (agentMode !== 'compact') return;
      const inner = el.firstElementChild as HTMLElement | null;
      const h = Math.max(el.scrollHeight, inner?.scrollHeight ?? 0);
      if (h > 0) setCompactH((prev) => (Math.abs(prev - h) > 1 ? h : prev));
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    const mo = new MutationObserver(read);
    mo.observe(el, { childList: true, subtree: true });
    window.addEventListener('resize', read);
    return () => {
      ro.disconnect();
      mo.disconnect();
      window.removeEventListener('resize', read);
    };
  }, [agentMode, route, agentOpen]);

  // Два крайних положения чата: свёрнутый (по содержимому) и развёрнутый (весь экран).
  const sheetBounds = useMemo(() => {
    const narrow = box.w <= 760;
    const pad = narrow ? 0 : 12;
    const gap = narrow ? 0 : 16;
    // На телефоне развёрнутый чат идёт от края до края: живая страница в ответе
    // получает всю ширину экрана, без полей панели.
    const full = {
      left: pad,
      top: pad,
      width: Math.max(0, box.w - pad * 2),
      height: Math.max(0, box.h - pad * 2)
    };
    // Ширина никогда не больше экрана: иначе страница растянется и панель уедет.
    const width = Math.max(0, Math.min(narrow ? box.w - 16 : Math.min(880, box.w - 120), box.w - 16));
    // Компактный чат — по высоте содержимого, но не выше экрана,
    // чтобы список агентов и строка ввода всегда помещались целиком.
    const maxH = Math.max(110, box.h - gap);
    const wantH = Math.max(110, compactH || agentHeight || 140);
    const height = Math.min(wantH, maxH);
    const compact = {
      left: Math.max(0, Math.round((box.w - width) / 2)),
      top: Math.max(0, Math.round(box.h - height - gap)),
      width,
      height
    };
    return { full, compact };
  }, [box.w, box.h, compactH, agentHeight]);

  const geo = useMemo(() => {
    const { full, compact } = sheetBounds;
    const base = agentMode === 'full' ? full : compact;
    if (!sheetDrag) return base;
    // Пока палец тянет шапку, чат морфит между свёрнутым и развёрнутым:
    // высота идёт за пальцем, ширина/отступы и низ — пропорционально.
    const h = Math.max(84, Math.min(full.height, sheetDrag.h));
    const span = Math.max(1, full.height - compact.height);
    const t = Math.min(1, Math.max(0, (h - compact.height) / span));
    const lerp = (a: number, b: number) => a + (b - a) * t;
    const bottom = lerp(compact.top + compact.height, full.top + full.height);
    return {
      left: Math.round(lerp(compact.left, full.left)),
      top: Math.round(bottom - h),
      width: Math.round(lerp(compact.width, full.width)),
      height: Math.round(h)
    };
  }, [agentMode, sheetBounds, sheetDrag]);

  // Жест за шапку чата: палец ведёт высоту, отпускание доводит до нужного вида.
  const onSheetGrab = (e: React.PointerEvent, opts?: { tapToggle?: boolean }) => {
    const startH =
      panelRef.current?.getBoundingClientRect().height ??
      (agentMode === 'full' ? sheetBounds.full.height : sheetBounds.compact.height);
    sheetDragRef.current = {
      y0: e.clientY,
      t0: performance.now(),
      startH,
      startMode: agentMode,
      moved: false,
      tapToggle: !!opts?.tapToggle,
      lastY: e.clientY,
      lastT: performance.now(),
      vy: 0
    };
    const bounds = sheetBounds;
    const onMove = (ev: PointerEvent) => {
      const cur = sheetDragRef.current;
      if (!cur) return;
      const dy = ev.clientY - cur.y0;
      const now = performance.now();
      if (now > cur.lastT) {
        const v = ((ev.clientY - cur.lastY) / Math.max(1, now - cur.lastT)) * 1000;
        cur.vy = cur.vy * 0.4 + v * 0.6;
        cur.lastY = ev.clientY;
        cur.lastT = now;
      }
      if (!cur.moved && Math.abs(dy) > 6) cur.moved = true;
      if (!cur.moved) return;
      const rawH = cur.startH - dy;
      setSheetDrag({ h: Math.max(84, Math.min(bounds.full.height, rawH)) });
    };
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      const cur = sheetDragRef.current;
      sheetDragRef.current = null;
      if (!cur) return;
      const endY = ev.type !== 'pointercancel' && typeof ev.clientY === 'number' ? ev.clientY : cur.lastY;
      const dy = endY - cur.y0;
      const span = Math.max(1, bounds.full.height - bounds.compact.height);
      if (!cur.moved) {
        setSheetDrag(null);
        if (cur.tapToggle) {
          if (cur.startMode === 'compact') setAgentMode('full');
          else setAgentMode('compact');
        }
        return;
      }
      setSheetDrag(null);
      if (cur.startMode === 'compact') {
        if (dy < -span * 0.26 || cur.vy < -650) {
          setAgentMode('full');
          return;
        }
        if (dy > 92 || cur.vy > 900) {
          setAgentOpen(false);
          return;
        }
      } else if (dy > span * 0.22 || cur.vy > 650) {
        setAgentMode('compact');
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // Кнопка «Ответить» в уведомлении или звонке агента: открыть редактор и чат.
  useEffect(() => {
    const onAgentFocus = () => {
      setAgentOpen(true);
      if (!location.hash.startsWith('#/app/editor')) location.hash = '#/app/editor';
    };
    window.addEventListener('panel:agent-focus', onAgentFocus);
    return () => window.removeEventListener('panel:agent-focus', onAgentFocus);
  }, []);

  useEffect(() => {
    const onHash = () => {
      const next = routeOf(location.hash);
      noteRoute(next);
      setRoute(next);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Как часто открываются разделы приложения — для сводки на главной.
  useEffect(() => {
    if (route !== 'landing') trackFeatureUse('screen:' + route);
  }, [route]);

  // Проверка свежести сборки: CDN кэширует index.html, поэтому сверяемся с ним напрямую
  useEffect(() => {
    const check = async () => {
      try {
        const res = await fetch('/index.html?t=' + Date.now(), { cache: 'no-store' });
        const html = await res.text();
        const remote = html.match(/__PANEL_BUILD = "([^"]+)"/)?.[1];
        const local = (window as unknown as { __PANEL_BUILD?: string }).__PANEL_BUILD;
        if (remote && local && remote !== local) {
          location.reload();
        }
      } catch {
        /* сеть недоступна — работаем на текущей версии */
      }
    };
    const onFocus = () => void check();
    window.addEventListener('focus', onFocus);
    const timer = setInterval(check, 60000);
    return () => {
      window.removeEventListener('focus', onFocus);
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      const meta = e.ctrlKey || e.metaKey;

      if (meta && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }
      if (meta && e.shiftKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setAgentOpen((v) => !v);
        return;
      }
      if (meta && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (meta && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveDesign(doc);
        return;
      }
      if (meta && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        const last = selection[selection.length - 1];
        if (last) {
          const res = duplicateNode(doc, last, 16);
          if (res) {
            commit(res.doc, 'duplicate');
            select([res.id]);
          }
        }
        return;
      }
      if (meta && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        if (e.shiftKey) {
          let next = doc;
          for (const id of selection) next = ungroupNode(next, id);
          commit(next, 'ungroup');
          select([]);
        } else if (selection.length > 1) {
          const next = groupNodes(doc, selection, 'Группа');
          commit(next, 'group');
          const grp = next.nodes[next.nodes.length - 1];
          select(grp ? [grp.id] : []);
        }
        return;
      }
      if (meta && e.key.toLowerCase() === 'c' && selection.length) {
        e.preventDefault();
        copyNodes(
          doc.nodes.filter((n) => selection.includes(n.id))
        );
        return;
      }
      if (meta && e.key.toLowerCase() === 'x' && selection.length) {
        e.preventDefault();
        copyNodes(doc.nodes.filter((n) => selection.includes(n.id)));
        let next = doc;
        for (const id of selection) next = removeNode(next, id);
        commit(next, 'cut');
        select([]);
        return;
      }
      if (meta && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        void (async () => {
          const nodes = await readNodes();
          if (!nodes.length) return;
          const copies = cloneForPaste(nodes);
          commit({ ...doc, nodes: [...doc.nodes, ...copies] }, 'paste');
          select(copies.map((n) => n.id));
        })();
        return;
      }
      if (meta && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        select(doc.nodes.map((n) => n.id));
        return;
      }
      if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
        e.preventDefault();
        setHelpOpen((v) => !v);
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (!selection.length) return;
        e.preventDefault();
        let next = doc;
        for (const id of selection) next = removeNode(next, id);
        commit(next, 'delete');
        select([]);
        return;
      }
      if (e.key === 'Escape') {
        select([]);
        setTool('select');
        setPaletteOpen(false);
        setHelpOpen(false);
        return;
      }
      if (e.key.startsWith('Arrow') && selection.length) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        let next = doc;
        for (const id of selection) {
          const n = next.nodes.find((x) => x.id === id);
          if (n) {
            next = {
              ...next,
              nodes: next.nodes.map((x) => (x.id === id ? { ...x, x: x.x + dx, y: x.y + dy } : x))
            };
          }
        }
        commit(next, 'nudge');
        return;
      }
      if (!meta && TOOL_KEYS[e.key.toLowerCase()]) setTool(TOOL_KEYS[e.key.toLowerCase()]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doc, selection, setTool, select, commit, undo, redo]);

  const updateBanner = <UpdateBanner onOpenSettings={() => go('settings')} />;

  const go = (r: Route) => {
    noteRoute(r);
    const hashes: Partial<Record<Route, string>> = {
      landing: '#/',
      projects: '#/app/projects',
      forum: '#/app/forum',
      notes: '#/app/notes',
      brand: '#/app/brand',
      icons: '#/app/icons',
      dev: '#/app/dev',
      integrations: '#/app/integrations',
      settings: '#/app/settings',
      library: '#/app/library',
      storage: '#/app/storage',
      vmemory: '#/app/vmemory',
      map: '#/app/map'
    };
    location.hash = hashes[r] ?? '#/app/editor';
    setRoute(r);
  };

  if (route === 'landing') {
    return (
      <div key={appKey} className={appCls}>
        <Landing
          onOpen={() => go('projects')}
          onOpenSettings={() => go('settings')}
          onOpenEditor={() => go('editor')}
          onOpenLibrary={() => go('library')}
          onOpenForum={() => go('forum')}
          onOpenStorage={() => go('storage')}
          onOpenIntegrations={() => go('integrations')}
          onFeature={(key) => {
            if (key === 'agent') setAgentOpen(true);
            if (key === 'plugins') {
              setTab('file');
              setSheet('side');
            }
            go('editor');
          }}
        />
      </div>
    );
  }

  if (route === 'projects') {
    return (
      <div key={appKey} className={appCls}>
        <ProjectsScreen
          onOpenEditor={() => go('editor')}
          onOpenSettings={() => go('settings')}
          onOpenLibrary={() => go('library')}
          onOpenForum={() => go('forum')}
          onOpenStorage={() => go('storage')}
          onOpenIntegrations={() => go('integrations')}
          onBack={() => go('landing')}
        />
        <PreviewOverlay />
        {updateBanner}
      </div>
    );
  }

  if (route === 'brand') {
    return (
      <div key={appKey} className={appCls}>
        <BrandScreen onBack={() => go('landing')} onOpenEditor={() => go('editor')} />
      </div>
    );
  }

  if (route === 'icons') {
    return (
      <div key={appKey} className={appCls}>
        <IconsScreen onBack={() => go('landing')} onOpenEditor={() => go('editor')} />
      </div>
    );
  }

  if (route === 'dev') {
    return (
      <div key={appKey} className={appCls}>
        <DevScreen onBack={() => go('landing')} onOpenEditor={() => go('editor')} />
      </div>
    );
  }

  if (route === 'notes') {
    return (
      <div key={appKey} className={appCls}>
        <NotesScreen onBack={() => go('editor')} onOpenEditor={() => go('editor')} />
      </div>
    );
  }

  if (route === 'forum') {
    return (
      <div key={appKey} className={appCls}>
        <ForumScreen
          onBack={() => go('landing')}
          onOpenProjects={() => go('projects')}
          onOpenSettings={() => go('settings')}
          onOpenLibrary={() => go('library')}
          onOpenStorage={() => go('storage')}
          onOpenIntegrations={() => go('integrations')}
        />
        {updateBanner}
      </div>
    );
  }

  if (route === 'integrations') {
    return (
      <div key={appKey} className={appCls}>
        <IntegrationsScreen
          onBack={() => go('landing')}
          onOpenProjects={() => go('projects')}
          onOpenEditor={() => go('editor')}
          onOpenSettings={() => go('settings')}
          onOpenLibrary={() => go('library')}
          onOpenForum={() => go('forum')}
          onOpenStorage={() => go('storage')}
        />
        {updateBanner}
      </div>
    );
  }

  if (route === 'settings') {
    return (
      <div key={appKey} className={appCls}>
        <SettingsScreen
          onBack={() => go('landing')}
          onOpenProjects={() => go('projects')}
          onOpenEditor={() => go('editor')}
          onOpenLibrary={() => go('library')}
          onOpenForum={() => go('forum')}
          onOpenStorage={() => go('storage')}
          onOpenIntegrations={() => go('integrations')}
        />
        {updateBanner}
      </div>
    );
  }

  if (route === 'library') {
    return (
      <div key={appKey} className={appCls}>
        <LibraryScreen
          onBack={() => go('landing')}
          onOpenProjects={() => go('projects')}
          onOpenSettings={() => go('settings')}
          onOpenEditor={() => go('editor')}
          onOpenForum={() => go('forum')}
          onOpenStorage={() => go('storage')}
          onOpenIntegrations={() => go('integrations')}
        />
        <AnimSheet />
        <BrandBookSheet />
        <DesignCodeSheet />
        <InstaSheet />
        <CompositionSheet />
        <BackdropSheet />
        <LetteringSheet />
        <FontGenSheet />
        <MatteProgress />
        <KitSheet />
        {updateBanner}
      </div>
    );
  }

  if (route === 'storage') {
    return (
      <div key={appKey} className={appCls}>
        <StorageScreen
          onOpenEditor={() => go('editor')}
          onOpenProjects={() => go('projects')}
          onOpenSettings={() => go('settings')}
          onOpenLibrary={() => go('library')}
          onOpenForum={() => go('forum')}
          onOpenIntegrations={() => go('integrations')}
          onBack={() => go('landing')}
        />
        {updateBanner}
      </div>
    );
  }

  if (route === 'map') {
    return (
      <div key={appKey} className={appCls}>
        <ProjectMapScreen
          onHome={() => go('landing')}
          onProjects={() => go('projects')}
          onStorage={() => go('storage')}
          onVmemory={() => go('vmemory')}
          onForum={() => go('forum')}
          onIntegrations={() => go('integrations')}
          onSettings={() => go('settings')}
          onLibrary={() => go('library')}
          onOpenEditor={() => go('editor')}
        />
        {updateBanner}
      </div>
    );
  }

  if (route === 'vmemory') {
    return (
      <div key={appKey} className={appCls}>
        <VMemoryScreen
          onBack={() => go('landing')}
          onOpenEditor={() => go('editor')}
          onOpenProjects={() => go('projects')}
          onOpenSettings={() => go('settings')}
          onOpenLibrary={() => go('library')}
          onOpenForum={() => go('forum')}
          onOpenStorage={() => go('storage')}
          onOpenIntegrations={() => go('integrations')}
        />
        {updateBanner}
      </div>
    );
  }

  if (route === 'preview') {
    return (
      <div key={appKey} className={appCls}>
        <PreviewOverlay
          fromRoute
          ready={hydrated}
          onRouteClose={(src) => go(!src || src.kind !== 'current' ? 'projects' : 'editor')}
        />
      </div>
    );
  }

  return (
    <div
      key={appKey}
      className={
        appCls +
        (agentMode === 'full' ? ' chat-expanded' : '') +
        (sheet !== 'none' ? ' panel-open' : '')
      }
    >
      <div
        className="workspace"
        onPointerDown={(e) => {
          // тап по рельсу или по самой панели не должен закрывать панель
          const el = e.target as HTMLElement | null;
          if (el && el.closest('.rail, .panel, .rail-toggle')) return;
          // На ПК «Свойства» следуют за выделением: клик по холсту выбирает
          // элемент, и панель должна сразу показать его инструменты.
          if (sheet === 'side' && window.innerWidth > 760) return;
          setSheet('none');
        }}
      >
        <Rail
          onCommand={() => setPaletteOpen(true)}
          onHelp={() => setHelpOpen(true)}
          agentOpen={agentOpen}
          onToggleAgent={() => setAgentOpen((v) => !v)}
          onHome={() => go('landing')}
          panel={sheet}
          onTogglePanel={(p) => setSheet((cur) => (cur === p ? 'none' : p))}
        />
        <Layers open={sheet === 'layers'} />
        <Canvas />
        <div className="top-bar">
          {(doc.sheets?.length ?? 0) > 1 ? <SheetBar /> : null}
          <div className="canvas-actions">
            {isCodeSheet(doc) ? (
              <button
                className="icon-btn code-views-toggle"
                aria-pressed={codeViews === 'all'}
                title={codeViews === 'all' ? 'Один вид — лист целиком' : 'Три адаптива: ПК, планшет, телефон'}
                aria-label={codeViews === 'all' ? 'Включить один вид' : 'Показать три адаптива'}
                onClick={() => setCodeViews(codeViews === 'all' ? 'single' : 'all')}
              >
                <Icon name="resizeHorizontal" size={19} />
              </button>
            ) : null}
            <button
              className="icon-btn pv-launch"
              title="Смотреть макет в браузере"
              aria-label="Смотреть макет в браузере"
              onClick={() => openCurrentPreview()}
            >
              <Icon name="monitor" size={19} />
            </button>
            <button
              className="icon-btn kit-launch"
              title="Компоненты макета: блоки, графики, таблицы, интерактив"
              aria-label="Компоненты макета"
              onClick={() => openKitSheet()}
            >
              <Icon name="grid" size={19} />
            </button>
            <button className="icon-btn" title="Отменить (Ctrl+Z)" onClick={undo}>
              <Icon name="undo" size={20} />
            </button>
            <button className="icon-btn" title="Повторить (Ctrl+Shift+Z)" onClick={redo}>
              <Icon name="redo" size={20} />
            </button>
          </div>
        </div>
        <SidePanel tab={tab} onTab={setTab} open={sheet === 'side'} />

        <section
          ref={panelRef}
          className={
            'agent-float ' + agentMode + (agentOpen ? ' open' : ' closed') + (sheetDrag ? ' is-sheet-drag' : '')
          }
          style={{
            left: geo.left,
            top: geo.top,
            width: geo.width,
            height: geo.height
          }}
        >
          <div className="float-body" ref={panelWrapRef}>
            <AgentPanel
              onNeedAuth={() => {
                setTab('file');
                setSheet('side');
              }}
              title={chatTitle}
              mode={agentMode}
              onExpand={() => setAgentMode('full')}
              onToggleMode={() => setAgentMode((m) => (m === 'compact' ? 'full' : 'compact'))}
              onCollapse={() => setAgentOpen(false)}
              onSheetGrab={onSheetGrab}
              onResizeStart={(e) => {
                resizeRef.current = { y: e.clientY, h: agentHeight };
              }}
            />
          </div>
        </section>
        {!agentOpen ? (
          <button className="agent-fab" onClick={() => setAgentOpen(true)} title="Открыть ИИ-агента">
            <Icon name="sparkles" size={22} />
            AI
          </button>
        ) : null}
      </div>

      <footer className="statusbar">
        <span>Инструмент: {tool}</span>
        <span>Узлов: {doc.nodes.length}</span>
        <span>Выбрано: {selection.length}</span>
        <span className="hint-key">
          Ctrl+K — команды · ? — горячие клавиши · сборка{' '}
          {(window as unknown as { __PANEL_BUILD?: string }).__PANEL_BUILD ?? '—'}
        </span>
      </footer>
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onOpenTab={(t) => setTab(t)}
      />
      <HelpOverlay open={helpOpen} onClose={() => setHelpOpen(false)} />
      <PreviewOverlay />
      <AnimSheet />
      <BrandBookSheet />
      <DesignCodeSheet />
      <InstaSheet />
      <CompositionSheet />
      <BackdropSheet />
      <LetteringSheet />
        <FontGenSheet />
      <MatteProgress />
      <KitSheet />
      {updateBanner}
    </div>
  );
}
