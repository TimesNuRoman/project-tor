import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import Icon from './Icon';
import AppNav from './AppNav';
import { useCloud } from '../lib/cloud';
import { emptyDoc, useEditor } from '../state';
import {
  cloudThumbs,
  createLocalProject,
  deleteLocalProject,
  duplicateLocalProject,
  loadLocalProjectDoc,
  loadLocalProjects,
  localActiveId,
  storageStatus,
  localProjects,
  preserveCurrentWork,
  setCloudThumb,
  setLocalActiveId,
  updateLocalProject,
  type LocalProject
} from '../lib/persist';
import { makeThumb } from '../lib/thumbs';
import { api } from '../lib/api';
import { openDesign } from '../lib/designFile';
import { openCurrentPreview, openPreviewSource } from '../lib/mockPreview';
import { openExportDialog } from '../lib/exportUi';
import { dropChatScope, pruneOrphanChats, syncChatScope } from '../lib/chat';
import type { Document } from '@panel/core';

interface Props {
  onOpenIntegrations: () => void;
  onOpenEditor: () => void;
  onOpenSettings: () => void;
  onOpenLibrary: () => void;
  onOpenForum: () => void;
  onOpenStorage: () => void;
  onBack: () => void;
  /** «Начать работу»: на ПК открывает мини-чат, на телефоне — его полноэкранный аналог. */
  onStartWork?: () => void;
}

type Filter = 'all' | 'local' | 'cloud';
type MenuItem = { label: string; icon: string; danger?: boolean; action: () => void };

const COVER_TONES = ['pm-t1', 'pm-t2', 'pm-t3', 'pm-t4', 'pm-t5', 'pm-t6'];

function ago(ts: number): string {
  const d = Date.now() - ts;
  const m = Math.floor(d / 60000);
  if (m < 1) return 'только что';
  if (m < 60) return m + ' мин назад';
  const h = Math.floor(m / 60);
  if (h < 24) return h + ' ч назад';
  const days = Math.floor(h / 24);
  return days === 1 ? 'вчера' : days + ' дн назад';
}

/**
 * Окно выбора проекта в духе тёмного... светлого мобильного приложения:
 * сверху — аватар и вкладки-пилюли, ниже — плитки проектов в две колонки,
 * затем горизонтальная лента «Недавние», снизу — навигация.
 */
export default function ProjectsScreen({ onOpenEditor, onOpenSettings, onOpenLibrary, onOpenForum, onOpenStorage, onBack, onOpenIntegrations, onStartWork }: Props) {
  const cloud = useCloud();
  const doc = useEditor((s) => s.doc);
  const commit = useEditor((s) => s.commit);
  const loadDoc = useEditor((s) => s.loadDoc);

  const [locals, setLocals] = useState<LocalProject[]>(() => localProjects());
  const [cloudTh, setCloudTh] = useState<Record<string, string>>(() => cloudThumbs());
  const [draftThumb, setDraftThumb] = useState<string | undefined>(undefined);
  const [active, setActive] = useState<string | null>(() => localActiveId());
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [note, setNote] = useState('');
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState<{ kind: 'local' | 'cloud'; id: string; title: string } | null>(null);
  const [storageWarn, setStorageWarn] = useState(false);
  const [sortBy, setSortBy] = useState<'new' | 'old' | 'score' | 'name'>('new');
  const [minScore, setMinScore] = useState(0);
  const [cat, setCat] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [createName, setCreateName] = useState('');
  const [renameFor, setRenameFor] = useState<LocalProject | null>(null);
  const [renameValue, setRenameValue] = useState('');

  // Анимация открытия проекта: карточка раскрывается из миниатюры на весь экран.
  const [fly, setFly] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
    r: number;
    thumb?: string;
    icon: string;
    tone: string;
    title: string;
  } | null>(null);
  const [flyOpen, setFlyOpen] = useState(false);
  const flyRef = useRef(false);

  const startFly = (
    src: Element | null | undefined,
    info: { thumb?: string; icon: string; tone: string; title: string }
  ): Promise<void> => {
    if (typeof window === 'undefined') return Promise.resolve();
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return Promise.resolve();
    if (flyRef.current) return Promise.resolve();
    const el = (src ? (src as HTMLElement) : null) || null;
    if (!el) return Promise.resolve();
    const b = el.getBoundingClientRect();
    if (!b.width || !b.height) return Promise.resolve();
    const radius = parseFloat(getComputedStyle(el).borderRadius || '') || 6;
    flyRef.current = true;
    setFlyOpen(false);
    setFly({
      x: Math.round(b.left),
      y: Math.round(b.top),
      w: Math.round(b.width),
      h: Math.round(b.height),
      r: Math.round(radius),
      thumb: info.thumb,
      icon: info.icon,
      tone: info.tone,
      title: info.title
    });
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        flyRef.current = false;
        resolve();
      };
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setFlyOpen(true);
          window.setTimeout(finish, 420);
        });
      });
      // Страховка: даже если кадры не сработали, не блокируем открытие.
      window.setTimeout(finish, 1000);
    });
  };

  const cancelFly = () => {
    flyRef.current = false;
    setFlyOpen(false);
    setFly(null);
  };

  const reloadLocals = () => setLocals(localProjects());

  // Пришли правки с телефона (фоновая синхронизация) — обновляем список.
  useEffect(() => {
    const onUpdated = () => setLocals(localProjects());
    window.addEventListener('panel:projects-updated', onUpdated);
    return () => window.removeEventListener('panel:projects-updated', onUpdated);
  }, []);

  useEffect(() => {
    void cloud.refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Проекты могли пропасть из списка (переполнение localStorage) — восстанавливаем
  // их по документам в базе и чистим чаты осиротевших проектов.
  useEffect(() => {
    void loadLocalProjects().then((list) => {
      setLocals(list);
      const removed = pruneOrphanChats(list.map((p) => p.id));
      if (removed) setNote('Освобождено ' + removed + ' чатов удалённых проектов');
      setStorageWarn(storageStatus().full);
    });
  }, []);

  const freeSpace = () => {
    const removed = pruneOrphanChats(locals.map((p) => p.id));
    try {
      localStorage.removeItem('panel.cloud.thumbs');
    } catch {
      /* нечего чистить */
    }
    setNote('Освобождено ' + removed + ' чатов');
    setStorageWarn(false);
    void loadLocalProjects().then(setLocals);
  };

  // Миниатюра текущего макета: для активного локального проекта или облачного
  useEffect(() => {
    const t = setTimeout(() => {
      void makeThumb(doc).then((th) => {
        if (!th) return;
        const aid = localActiveId();
        if (aid) {
          updateLocalProject(aid, { thumb: th });
          reloadLocals();
        } else if (useCloud.getState().projectId) {
          const pid = useCloud.getState().projectId;
          if (pid) {
            setCloudThumb(pid, th);
            setCloudTh(cloudThumbs());
          }
        } else {
          setDraftThumb(th);
        }
      });
    }, 500);
    return () => clearTimeout(t);
  }, [doc]);

  const when = (ts: number): string => {
    const d = new Date(ts);
    const p = (n: number) => String(n).padStart(2, '0');
    return p(d.getDate()) + '.' + p(d.getMonth() + 1) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  };

  const sortedLocals = useMemo(
    () =>
      [...locals].sort((a, b) => {
        if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
        return b.updated_at - a.updated_at;
      }),
    [locals]
  );

  const q = query.trim().toLowerCase();
  const match = (t: string) => !q || t.toLowerCase().includes(q);

  type Row = {
    kind: 'local' | 'cloud';
    id: string;
    title: string;
    meta: string;
    thumb?: string;
    icon: string;
    tone: string;
    pinned?: boolean;
    ts: number;
    score?: number;
    category?: string;
    impact?: number;
  };

  const projectRows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    for (const [i, p] of sortedLocals.entries()) {
      const bits = [ago(p.updated_at)];
      if (p.score) bits.push('оценка ' + p.score + '/10');
      if (p.category) bits.push(p.category);
      if (typeof p.impact === 'number') bits.push('вклад ' + p.impact + '/5');
      out.push({
        kind: 'local',
        id: p.id,
        title: p.title,
        meta: bits.join(' · '),
        thumb: p.thumb,
        icon: 'layers',
        tone: COVER_TONES[(i + 1) % COVER_TONES.length],
        pinned: p.pinned,
        ts: p.updated_at,
        score: p.score,
        category: p.category,
        impact: p.impact
      });
    }
    for (const [i, p] of cloud.projects.entries()) {
      const meta = p as unknown as { score?: number; category?: string };
      const bits = ['rev ' + p.rev + ' · ' + ago(p.updated_at)];
      if (meta.score) bits.push('оценка ' + meta.score + '/10');
      if (meta.category) bits.push(meta.category);
      out.push({
        kind: 'cloud',
        id: p.id,
        title: p.title,
        meta: bits.join(' · '),
        thumb: cloudTh[p.id],
        icon: 'frame',
        tone: COVER_TONES[(i + 2) % COVER_TONES.length],
        ts: p.updated_at,
        score: meta.score,
        category: meta.category
      });
    }
    return out;
  }, [sortedLocals, cloud.projects, cloudTh]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const r of projectRows) if (r.category) set.add(r.category);
    return [...set].sort();
  }, [projectRows]);

  const filteredRows = useMemo(() => {
    const rows = projectRows.filter(
      (r) =>
        (filter === 'cloud' ? r.kind === 'cloud' : filter === 'local' ? r.kind === 'local' : true) &&
        (!q || r.title.toLowerCase().includes(q)) &&
        (!cat || r.category === cat) &&
        (!minScore || (r.score ?? 0) >= minScore)
    );
    return [...rows].sort((a, b) => {
      if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
      if (sortBy === 'score') return (b.score ?? -1) - (a.score ?? -1);
      if (sortBy === 'name') return a.title.localeCompare(b.title);
      if (sortBy === 'old') return a.ts - b.ts;
      return b.ts - a.ts;
    });
  }, [projectRows, filter, q, cat, minScore, sortBy]);

  // Черновик не проходит фильтры оценки и категории — у него их нет.
  const showDraft = filter !== 'cloud' && !active && !cat && !minScore && match('Текущий макет');

  const recent = useMemo(() => {
    const items: { id: string; title: string; sub: string; ts: number; thumb?: string; tone: string }[] = [];
    for (const p of sortedLocals) {
      items.push({ id: 'lp:' + p.id, title: p.title, sub: ago(p.updated_at), ts: p.updated_at, thumb: p.thumb, tone: COVER_TONES[items.length % COVER_TONES.length] });
    }
    for (const p of cloud.projects) {
      items.push({ id: 'cl:' + p.id, title: p.title, sub: 'rev ' + p.rev + ' · ' + when(p.updated_at), ts: p.updated_at, thumb: cloudTh[p.id], tone: COVER_TONES[items.length % COVER_TONES.length] });
    }
    if (!active && doc.nodes.length) {
      items.push({ id: 'draft', title: 'Текущий макет', sub: doc.nodes.length + ' объектов', ts: Date.now(), thumb: draftThumb, tone: COVER_TONES[items.length % COVER_TONES.length] });
    }
    return items.sort((a, b) => b.ts - a.ts).slice(0, 8);
  }, [sortedLocals, cloud.projects, cloudTh, active, doc.nodes.length, draftThumb]);

  type FlyInfo = { thumb?: string; icon: string; tone: string; title: string };

  const openLocal = async (id: string, src?: Element | null, info?: FlyInfo) => {
    const flyDone = startFly(src, info ?? { icon: 'frame', tone: 'pm-t4', title: '' });
    // Текущую работу не теряем: активный проект дописываем, черновик
    // сохраняем отдельным проектом, чтобы он остался в списке.
    if (localActiveId() !== id) await preserveCurrentWork(doc);
    const d = await loadLocalProjectDoc(id);
    if (!d) {
      cancelFly();
      setNote('Не удалось открыть локальный проект');
      return;
    }
    setLocalActiveId(id);
    setActive(id);
    useCloud.setState({ projectId: null, rev: 0 });
    reloadLocals();
    loadDoc(d, 'открыт проект');
    syncChatScope();
    await flyDone;
    onOpenEditor();
  };

  const openCloud = async (id: string, src?: Element | null, info?: FlyInfo) => {
    const flyDone = startFly(src, info ?? { icon: 'cloud', tone: 'pm-t5', title: '' });
    if (useCloud.getState().projectId !== id) await preserveCurrentWork(doc);
    const loaded = await cloud.open(id);
    if (loaded) {
      setLocalActiveId(null);
      setActive(null);
      reloadLocals();
      loadDoc(loaded as Document, 'открыт проект');
      syncChatScope();
      await flyDone;
      onOpenEditor();
    } else {
      cancelFly();
      setNote('Не удалось открыть проект');
    }
  };

  const openById = async (id: string, src?: Element | null, info?: FlyInfo) => {
    if (id === 'local' || id === 'draft') {
      await startFly(src, info ?? { icon: 'frame', tone: 'pm-t4', title: '' });
      onOpenEditor();
      return;
    }
    if (id.startsWith('lp:')) return openLocal(id.slice(3), src, info);
    if (id.startsWith('cl:')) return openCloud(id.slice(3), src, info);
    return openCloud(id, src, info);
  };

  /** Экспорт проекта из «Недавних»: догружаем документ (локальный/облачный) и открываем диалог. */
  const exportRecent = async (r: { id: string; title: string }) => {
    try {
      let d: Document | null = null;
      let pid: string | null = null;
      if (r.id === 'draft' || r.id === 'local') {
        d = useEditor.getState().doc;
      } else if (r.id.startsWith('lp:')) {
        pid = r.id.slice(3);
        d = await loadLocalProjectDoc(pid);
      } else if (r.id.startsWith('cl:')) {
        pid = r.id.slice(3);
        const res = await api.loadProject(pid);
        d = (res.project.doc as Document) ?? null;
      }
      if (!d) {
        setNote('Не удалось загрузить проект для экспорта');
        return;
      }
      openExportDialog({ title: r.title, doc: d, projectId: pid });
    } catch (e) {
      setNote('Не удалось загрузить проект для экспорта: ' + ((e as Error)?.message || 'ошибка'));
    }
  };

  const openFile = async () => {
    try {
      const parsed = await openDesign();
      if (!parsed) return;
      await preserveCurrentWork(doc);
      setLocalActiveId(null);
      setActive(null);
      useCloud.setState({ projectId: null, rev: 0 });
      reloadLocals();
      loadDoc(parsed, 'открыт файл');
      syncChatScope();
      onOpenEditor();
    } catch (e) {
      setNote('Не удалось прочитать файл: ' + ((e as Error)?.message ?? 'ошибка'));
    }
  };

  const openCreate = () => {
    setCreateName('');
    setCreateOpen(true);
    setMenuFor(null);
  };

  const doCreate = async (copyCurrent: boolean, src?: Element | null) => {
    const title = createName.trim() || 'Новый проект';
    const base = copyCurrent ? (JSON.parse(JSON.stringify(doc)) as Document) : emptyDoc();
    const flyDone = startFly(src, { icon: copyCurrent ? 'copy' : 'file', tone: 'pm-t4', title });
    setCreateOpen(false);
    // Прежде чем открыть новый пустой проект, сохраняем то, что уже есть:
    // правки активного проекта и черновик «Текущий макет».
    await preserveCurrentWork(doc);
    const cloudOn = cloud.serverEnabled && !!cloud.token;
    if (cloudOn) {
      try {
        const created = await api.createProject(title);
        await api.saveProject(created.project.id, base, created.project.rev);
        await cloud.refresh();
        const loaded = await cloud.open(created.project.id);
        setLocalActiveId(null);
        setActive(null);
        reloadLocals();
        loadDoc((loaded ?? base) as Document, 'создан проект');
        syncChatScope();
        await flyDone;
        onOpenEditor();
        return;
      } catch (e) {
        cancelFly();
        setNote('Не удалось создать проект в облаке: ' + ((e as Error).message || 'ошибка'));
        return;
      }
    }
    try {
      const p = await createLocalProject(title, base);
      setLocalActiveId(p.id);
      setActive(p.id);
      useCloud.setState({ projectId: null, rev: 0 });
      reloadLocals();
      loadDoc(base, 'создан проект');
      syncChatScope();
      await flyDone;
      onOpenEditor();
    } catch (e) {
      cancelFly();
      setNote('Не удалось создать проект: ' + ((e as Error).message || 'ошибка'));
    }
  };

  const doRename = () => {
    if (!renameFor) return;
    const t = renameValue.trim();
    if (t) {
      updateLocalProject(renameFor.id, { title: t });
      reloadLocals();
    }
    setRenameFor(null);
  };

  const doDuplicate = async (id: string) => {
    const copy = await duplicateLocalProject(id);
    reloadLocals();
    setMenuFor(null);
    if (copy) setNote('Создана копия «' + copy.title + '»');
  };

  const doPin = (p: LocalProject) => {
    updateLocalProject(p.id, { pinned: !p.pinned });
    reloadLocals();
    setMenuFor(null);
  };

  const doDelete = async (kind: 'local' | 'cloud', id: string) => {
    if (kind === 'local') {
      await deleteLocalProject(id);
      dropChatScope('lp:' + id);
      if (active === id) setActive(localActiveId());
      reloadLocals();
    } else {
      try {
        await api.deleteProject(id);
        dropChatScope('cl:' + id);
        if (useCloud.getState().projectId === id) useCloud.setState({ projectId: null, rev: 0 });
        await cloud.refresh();
      } catch (e) {
        setNote('Не удалось удалить: ' + ((e as Error).message || 'ошибка'));
      }
    }
    syncChatScope();
    setConfirmDel(null);
    setMenuFor(null);
  };

  const menuItems = (kind: 'local' | 'cloud', p: { id: string; title: string; pinned?: boolean }): MenuItem[] => {
    const key = kind + ':' + p.id;
    const items: MenuItem[] = [];
    items.push({
      label: 'Экспорт…',
      icon: 'download',
      action: () => {
        setMenuFor(null);
        void exportRecent({ id: kind + ':' + p.id, title: p.title });
      }
    });
    items.push({
      label: 'Смотреть в браузере',
      icon: 'monitor',
      action: () => {
        setMenuFor(null);
        openPreviewSource(kind === 'local' ? { kind: 'local', id: p.id } : { kind: 'cloud', id: p.id });
      }
    });
    if (kind === 'local') {
      items.push({
        label: 'Переименовать',
        icon: 'pencil',
        action: () => {
          const lp = locals.find((x) => x.id === p.id);
          if (lp) {
            setRenameFor(lp);
            setRenameValue(lp.title);
          }
          setMenuFor(null);
        }
      });
      items.push({ label: 'Дублировать', icon: 'copy', action: () => void doDuplicate(p.id) });
      items.push({ label: p.pinned ? 'Открепить' : 'Закрепить', icon: 'pin', action: () => doPin(locals.find((x) => x.id === p.id)!) });
    }
    items.push({
      label: 'Удалить',
      icon: 'trash',
      danger: true,
      action: () => {
        setMenuFor(null);
        setConfirmDel({ kind, id: p.id, title: p.title });
      }
    });
    return items;
  };

  const chips: { id: Filter; label: string }[] = [
    { id: 'all', label: 'Все' },
    { id: 'local', label: 'Локально' },
    { id: 'cloud', label: 'Облако' }
  ];

  const cloudOn = cloud.serverEnabled && !!cloud.token;
  const nothing = !filteredRows.length && !showDraft;

  const renderRow = (
    kind: 'draft' | 'local' | 'cloud',
    id: string,
    title: string,
    meta: string,
    thumb: string | undefined,
    icon: string,
    tone: string,
    pinned?: boolean,
    rowKey?: string
  ) => {
    const key = kind === 'draft' ? 'draft' : kind + ':' + id;
    const menu = kind === 'draft' ? [] : menuItems(kind, { id, title, pinned });
    return (
      <div className={'pm-row' + (pinned ? ' is-pinned' : '') + (kind === 'local' && active === id ? ' is-open' : '')} key={key}>
        <button
          className="pm-row-main"
          onClick={(e) =>
            void openById(
              kind === 'draft' ? 'draft' : kind === 'local' ? 'lp:' + id : 'cl:' + id,
              e.currentTarget.querySelector('.pm-thumb'),
              { thumb, icon, tone, title }
            )
          }
        >
          <span className={'pm-thumb ' + tone}>
            {thumb ? <img src={thumb} alt="" /> : <Icon name={icon} size={24} />}
          </span>
          <span className="pm-row-text">
            <span className="pm-row-name">{title}</span>
            <span className="pm-row-meta">{kind === 'local' && active === id ? 'открыт · ' + meta : meta}</span>
          </span>
        </button>
        <button
          className="pm-eye"
          aria-label="Смотреть в браузере"
          title="Смотреть в браузере"
          onClick={(e) => {
            e.stopPropagation();
            setMenuFor(null);
            if (kind === 'draft') openCurrentPreview();
            else if (kind === 'local') openPreviewSource({ kind: 'local', id });
            else openPreviewSource({ kind: 'cloud', id });
          }}
        >
          <Icon name="monitor" size={17} />
        </button>
        {menu.length ? (
          <button
            className="pm-dots"
            aria-label="Действия с проектом"
            onClick={() => setMenuFor(menuFor === key ? null : key)}
          >
            <Icon name="more" size={18} />
          </button>
        ) : null}
        {menuFor === key && rowKey !== 'x' ? (
          <>
            <div className="pm-menu-backdrop" onClick={() => setMenuFor(null)} />
            <div className="pm-menu" role="menu">
              {menu.map((m) => (
                <button
                  key={m.label}
                  className={'pm-menu-item' + (m.danger ? ' is-danger' : '')}
                  role="menuitem"
                  onClick={() => {
                    setMenuFor(null);
                    m.action();
                  }}
                >
                  <Icon name={m.icon} size={16} />
                  {m.label}
                </button>
              ))}
            </div>
          </>
        ) : null}
      </div>
    );
  };

  return (
    <div className="pm">
      <div className="pm-scroll">
        <div className="pg">
        <h1 className="pg-title">Проекты</h1>
        <header className="pm-top">
          <span className="pm-avatar" aria-hidden="true">T</span>
          <div className="pm-chips" role="tablist" aria-label="Фильтр проектов">
            {chips.map((c) => (
              <button
                key={c.id}
                role="tab"
                aria-selected={filter === c.id}
                className={'pm-chip' + (filter === c.id ? ' is-on' : '') + (c.id === 'cloud' ? ' is-glow' : '')}
                onClick={() => setFilter(c.id)}
              >
                {c.label}
              </button>
            ))}
          </div>
          <button className="pm-add" onClick={openCreate} aria-label="Создать проект" title="Создать проект">
            <Icon name="plus" size={20} />
          </button>
        </header>

        <div className="pm-hero">
          <div className="pm-hero-card">
            <picture>
              <source srcSet="/brand/marble-agent.webp" type="image/webp" />
              <img
                className="pm-hero-mascot"
                src="/brand/marble-agent.jpg"
                alt="Мраморный агент"
                draggable={false}
              />
            </picture>
            <p className="pm-hero-text">
              <b>Довуд</b> — ваш личный мраморный агент, который поможет справиться с любой задачей.
            </p>
            <button type="button" className="pm-hero-go" onClick={() => (onStartWork ? onStartWork() : onOpenEditor())}>
              Начать работу
              <Icon name="arrowRight" size={20} />
            </button>
          </div>
        </div>

        {storageWarn ? (
          <div className="pm-warn">
            <Icon name="alert" size={15} />
            <span>Хранилище браузера переполнено — часть проектов могла не сохраниться.</span>
            <button className="pm-chip" onClick={freeSpace}>
              Освободить место
            </button>
          </div>
        ) : null}

        {nothing ? (
          <div className="pm-empty-wrap">
            <img
              className="pm-empty-mascot"
              src="/brand/ai-projects-mascot.png"
              alt=""
              aria-hidden="true"
              draggable={false}
            />
            <div className="pm-empty">
              <Icon name={q ? 'search' : 'file'} size={26} />
              <p>
                {q
                  ? 'Ничего не найдено по запросу «' + query.trim() + '».'
                  : filter === 'cloud'
                    ? cloudOn
                      ? 'В облаке пока нет проектов.'
                      : 'Облачные проекты появятся, когда включишь серверный режим в настройках.'
                    : 'Пока пусто. Создай первый проект или открой файл .design.'}
              </p>
              {q ? (
                <button className="pm-file" onClick={() => setQuery('')}>
                  Сбросить поиск
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        {recent.length ? (
          <section className="pm-section">
            <h2 className="pm-h">Недавние проекты</h2>
            <div className="pm-carousel">
              {recent.map((r) => (
                <div key={r.id} className="pm-cover-wrap">
                  <button
                    className="pm-cover"
                    onClick={(e) =>
                      void openById(r.id, e.currentTarget.querySelector('.pm-art'), {
                        thumb: r.thumb,
                        icon: 'frame',
                        tone: r.tone,
                        title: r.title
                      })
                    }
                  >
                    <span className={'pm-art ' + r.tone}>
                      {r.thumb ? <img className="pm-art-img" src={r.thumb} alt="" /> : <Icon name="frame" size={34} />}
                      <span className="pm-art-label">{r.title}</span>
                    </span>
                    <span className="pm-art-sub">{r.sub}</span>
                  </button>
                  <button
                    type="button"
                    className="pm-cover-exp"
                    aria-label="Экспорт проекта"
                    title="Экспорт проекта"
                    onClick={(e) => {
                      e.stopPropagation();
                      void exportRecent(r);
                    }}
                  >
                    <Icon name="download" size={16} />
                  </button>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        <button className="pm-file" onClick={() => void openFile()}>
          <Icon name="folder" size={17} />
          Открыть файл .design
        </button>

        {note ? <div className="pm-note">{note}</div> : null}
        </div>
      </div>

      <AppNav
        current="projects"
        onHome={onBack}
        onProjects={() => {}}
        onStorage={onOpenStorage}
        onForum={onOpenForum}
        onIntegrations={onOpenIntegrations}
        onSettings={onOpenSettings}
        onLibrary={onOpenLibrary}
      />

      {fly ? (
        <div
          className={'pm-fly ' + fly.tone + (flyOpen ? ' is-open' : '')}
          style={
            {
              '--fly-x': fly.x + 'px',
              '--fly-y': fly.y + 'px',
              '--fly-w': fly.w + 'px',
              '--fly-h': fly.h + 'px',
              '--fly-r': fly.r + 'px'
            } as CSSProperties
          }
          aria-hidden="true"
        >
          <span className="pm-fly-art">
            {fly.thumb ? <img src={fly.thumb} alt="" /> : <Icon name={fly.icon} size={44} />}
          </span>
          <span className="pm-fly-title">{fly.title}</span>
        </div>
      ) : null}

      {createOpen ? (
        <div className="pm-modal-backdrop" onClick={() => setCreateOpen(false)}>
          <div className="pm-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Новый проект">
            <h2>Новый проект</h2>
            <input
              className="pm-modal-input"
              autoFocus
              placeholder="Название"
              value={createName}
              onChange={(e) => setCreateName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void doCreate(false);
                if (e.key === 'Escape') setCreateOpen(false);
              }}
            />
            <div className="pm-modal-actions">
              <button className="pm-modal-btn" onClick={(e) => void doCreate(false, e.currentTarget)}>
                <Icon name="file" size={16} />
                Пустой
              </button>
              <button className="pm-modal-btn" onClick={(e) => void doCreate(true, e.currentTarget)}>
                <Icon name="copy" size={16} />
                Копия текущего
              </button>
            </div>
            <p className="pm-modal-hint">
              {cloudOn ? 'Проект сохранится в облако и будет виден на других устройствах.' : 'Проект сохранится в этом браузере.'}
            </p>
            <button className="pm-modal-cancel" onClick={() => setCreateOpen(false)}>
              Отмена
            </button>
          </div>
        </div>
      ) : null}

      {confirmDel ? (
        <div className="pm-modal-backdrop" onClick={() => setConfirmDel(null)}>
          <div className="pm-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Удалить проект">
            <h2>Удалить проект?</h2>
            <p className="pm-modal-hint">
              {confirmDel.kind === 'cloud'
                ? 'Проект «' + confirmDel.title + '» будет удалён с сервера.'
                : 'Проект «' + confirmDel.title + '» будет удалён из этого браузера. Это действие нельзя отменить.'}
            </p>
            <div className="pm-modal-actions">
              <button className="pm-modal-btn" onClick={() => setConfirmDel(null)}>
                Отмена
              </button>
              <button
                className="pm-modal-btn pm-modal-danger"
                onClick={() => void doDelete(confirmDel.kind, confirmDel.id)}
              >
                <Icon name="trash" size={16} />
                Удалить
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {renameFor ? (
        <div className="pm-modal-backdrop" onClick={() => setRenameFor(null)}>
          <div className="pm-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Переименовать">
            <h2>Переименовать</h2>
            <input
              className="pm-modal-input"
              autoFocus
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') doRename();
                if (e.key === 'Escape') setRenameFor(null);
              }}
            />
            <div className="pm-modal-actions">
              <button className="pm-modal-btn" onClick={doRename}>
                <Icon name="check" size={16} />
                Сохранить
              </button>
            </div>
            <button className="pm-modal-cancel" onClick={() => setRenameFor(null)}>
              Отмена
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
