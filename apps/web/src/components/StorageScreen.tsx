import { useEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import Icon, { type IconName } from './Icon';
import AppNav from './AppNav';
import {
  STORAGE_KINDS,
  formatFileSize,
  parseDesign,
  syncActiveSheet,
  storageKindOne,
  type StorageKind
} from '@panel/core';
import { useCloud } from '../lib/cloud';
import { useEditor } from '../state';
import {
  cloudThumbs,
  loadLocalProjectDoc,
  loadLocalProjects,
  localActiveId,
  preserveCurrentWork,
  setLocalActiveId,
  type LocalProject
} from '../lib/persist';
import { syncChatScope } from '../lib/chat';
import {
  deleteFile,
  downloadFile,
  listFiles,
  onFilesChange,
  uploadFiles,
  type StoredFile
} from '../lib/storage';

interface Props {
  onOpenIntegrations: () => void;
  onOpenEditor: () => void;
  onOpenProjects: () => void;
  onOpenSettings: () => void;
  onOpenLibrary: () => void;
  onOpenForum: () => void;
  onBack: () => void;
}

type Filter = 'all' | 'projects' | StorageKind;

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'Все' },
  { id: 'projects', label: 'Проекты' },
  ...STORAGE_KINDS.map((k) => ({ id: k.id as Filter, label: k.label }))
];

interface ProjectEntry {
  kind: 'local' | 'cloud';
  id: string;
  title: string;
  thumb?: string;
  updated: number;
  rev?: number;
}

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

function sheetsWord(n: number): string {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return 'листов';
  if (b === 1) return 'лист';
  if (b >= 2 && b <= 4) return 'листа';
  return 'листов';
}

function iconOfKind(kind: StorageKind): IconName {
  switch (kind) {
    case 'image':
      return 'image';
    case 'svg':
      return 'pencil';
    case 'pdf':
      return 'file';
    case 'html':
      return 'code';
    case 'archive':
      return 'folder';
    case 'design':
      return 'layers';
    case 'code':
      return 'code';
    default:
      return 'file';
  }
}

/**
 * Хранилище: все проекты и макеты (локальные и облачные) и экспортные данные
 * (картинки, PDF, SVG, HTML, архивы сайта, .design, код) в одном месте.
 * Экспорты из редактора и шторок попадают сюда автоматически; свои файлы
 * можно загрузить, открыть, скачать и удалить.
 */
export default function StorageScreen({
  onOpenEditor,
  onOpenProjects,
  onOpenSettings,
  onOpenLibrary,
  onOpenForum,
  onOpenIntegrations,
  onBack
}: Props) {
  const cloud = useCloud();
  const doc = useEditor((s) => s.doc);
  const commit = useEditor((s) => s.commit);
  const loadDoc = useEditor((s) => s.loadDoc);

  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [locals, setLocals] = useState<LocalProject[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [cloudTh, setCloudTh] = useState<Record<string, string>>(() => cloudThumbs());
  const [files, setFiles] = useState<StoredFile[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const [note, setNote] = useState<{ text: string; err?: boolean } | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // --- Проекты: локальные из базы + облачные (если включён сервер) ---
  useEffect(() => {
    void cloud.refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const list = await loadLocalProjects();
      if (cancelled) return;
      setLocals(list);
      const map: Record<string, number> = {};
      for (const p of list) {
        const d = await loadLocalProjectDoc(p.id);
        if (d) map[p.id] = syncActiveSheet(d).sheets?.length ?? 0;
      }
      if (!cancelled) setCounts(map);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setCloudTh(cloudThumbs());
  }, [cloud.projects]);

  // --- Файлы хранилища ---
  const reload = () => {
    void listFiles().then(setFiles);
  };

  useEffect(() => {
    reload();
    return onFilesChange(reload);
  }, []);

  // Ссылки на содержимое для превью: создаём на список и освобождаем при смене.
  useEffect(() => {
    const map: Record<string, string> = {};
    for (const f of files) {
      if (f.kind === 'image' || f.kind === 'svg' || f.kind === 'pdf' || f.kind === 'html') {
        try {
          map[f.id] = URL.createObjectURL(f.blob);
        } catch {
          /* blob недоступен — превью не будет */
        }
      }
    }
    setUrls(map);
    return () => {
      for (const u of Object.values(map)) URL.revokeObjectURL(u);
    };
  }, [files]);

  const picked = pickedId ? files.find((f) => f.id === pickedId) ?? null : null;

  useEffect(() => {
    if (!pickedId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPickedId(null);
        setConfirmDel(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pickedId]);

  const projects = useMemo<ProjectEntry[]>(() => {
    const out: ProjectEntry[] = [];
    for (const p of locals) {
      out.push({
        kind: 'local',
        id: p.id,
        title: p.title,
        thumb: p.thumb,
        updated: p.updated_at
      });
    }
    for (const p of cloud.projects) {
      out.push({
        kind: 'cloud',
        id: p.id,
        title: p.title,
        thumb: cloudTh[p.id],
        updated: p.updated_at,
        rev: p.rev
      });
    }
    return out.sort((a, b) => b.updated - a.updated);
  }, [locals, cloud.projects, cloudTh]);

  const q = query.trim().toLowerCase();
  const showProjects = filter === 'all' || filter === 'projects';
  const showFiles = filter !== 'projects';

  const projectsShown = projects.filter(
    (p) => showProjects && (!q || (p.title + ' ' + (p.kind === 'cloud' ? 'облако' : 'локальный')).toLowerCase().includes(q))
  );

  const filesShown = files.filter(
    (f) =>
      showFiles &&
      (filter === 'all' || f.kind === filter) &&
      (!q ||
        (f.name + ' ' + (f.projectTitle ?? '') + ' ' + storageKindOne(f.kind) + ' ' + f.kind)
          .toLowerCase()
          .includes(q))
  );

  const totalBytes = useMemo(() => files.reduce((s, f) => s + (f.size || 0), 0), [files]);
  const totalSheets = useMemo(
    () => Object.values(counts).reduce((s, n) => s + n, 0),
    [counts]
  );

  const pick = (id: string) => {
    setConfirmDel(false);
    setPickedId(id);
  };

  // --- Действия ---
  const openProject = async (p: ProjectEntry) => {
    if (p.kind === 'local') {
      if (localActiveId() !== p.id) await preserveCurrentWork(doc);
      const d = await loadLocalProjectDoc(p.id);
      if (!d) {
        setNote({ text: 'Не удалось открыть локальный проект', err: true });
        return;
      }
      setLocalActiveId(p.id);
      useCloud.setState({ projectId: null, rev: 0 });
      loadDoc(d, 'открыт проект');
      syncChatScope();
      onOpenEditor();
      return;
    }
    if (useCloud.getState().projectId !== p.id) await preserveCurrentWork(doc);
    const loaded = await cloud.open(p.id);
    if (loaded) {
      setLocalActiveId(null);
      loadDoc(loaded, 'открыт проект');
      syncChatScope();
      onOpenEditor();
    } else {
      setNote({ text: 'Не удалось открыть проект из облака', err: true });
    }
  };

  const openProjectRef = async (f: StoredFile) => {
    const ref = f.projectId ?? '';
    const entry = projects.find((p) => (p.kind === 'local' ? 'local:' + p.id : 'cloud:' + p.id) === ref);
    if (entry) {
      await openProject(entry);
    } else {
      setNote({ text: 'Проект «' + (f.projectTitle || ref) + '» не найден — возможно, он удалён', err: true });
    }
  };

  const openStoredDesign = async (f: StoredFile) => {
    try {
      const parsed = parseDesign(await f.blob.text()).doc;
      await preserveCurrentWork(doc);
      setLocalActiveId(null);
      useCloud.setState({ projectId: null, rev: 0 });
      loadDoc(parsed, 'открыт файл');
      syncChatScope();
      onOpenEditor();
    } catch (e) {
      setNote({ text: 'Не удалось открыть макет: ' + ((e as Error)?.message ?? 'ошибка'), err: true });
    }
  };

  const removePicked = async () => {
    if (!picked) return;
    if (!confirmDel) {
      setConfirmDel(true);
      return;
    }
    const name = picked.name;
    await deleteFile(picked.id);
    setConfirmDel(false);
    setPickedId(null);
    setNote({ text: 'Файл «' + name + '» удалён из хранилища' });
    reload();
  };

  const onPickFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const list = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (!list.length) return;
    const saved = await uploadFiles(list);
    if (saved.length) {
      setNote({ text: 'Загружено в хранилище файлов: ' + saved.length });
    } else {
      setNote({ text: 'Не удалось сохранить файлы — хранилище браузера переполнено или недоступно', err: true });
    }
    reload();
  };

  const resetFilters = () => {
    setQuery('');
    setFilter('all');
  };

  const onCardKey = (e: ReactKeyboardEvent, action: () => void) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      action();
    }
  };

  const nothing = !projectsShown.length && !filesShown.length;
  const activeId = localActiveId();
  const isFrame = picked?.kind === 'pdf' || picked?.kind === 'html';
  const frameUrl = picked ? urls[picked.id] : '';

  return (
    <div className="pm vr">
      <div className="vr-bg" aria-hidden="true">
        <img src="/brand/storage-wolf.webp" alt="" draggable={false} />
      </div>
      <div className="pm-scroll">
        <div className="pg">
          <header className="st-top">
            <h1>Хранилище</h1>
            <button
              className="vr-icon-btn vr-upload"
              onClick={() => inputRef.current?.click()}
              title="Загрузить файл в хранилище"
              aria-label="Загрузить файл"
            >
              <Icon name="upload" size={20} />
            </button>
            <input
              ref={inputRef}
              className="vr-file"
              type="file"
              multiple
              style={{ display: 'none' }}
              data-storage-upload="1"
              onChange={(e) => void onPickFiles(e)}
            />
          </header>

          <div className="vr-stats">
            <span className="vr-stat">
              Проектов: <b>{projects.length}</b>
            </span>
            {totalSheets > 0 ? (
              <span className="vr-stat">
                Листов: <b>{totalSheets}</b>
              </span>
            ) : null}
            <span className="vr-stat">
              Файлов: <b>{files.length}</b>
            </span>
            <span className="vr-stat">
              Объём: <b>{formatFileSize(totalBytes)}</b>
            </span>
          </div>

          <div className="pm-search-row">
            <Icon name="search" size={17} />
            <input
              className="pm-search vr-search"
              type="search"
              placeholder="Поиск по проектам и файлам"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          <div className="vr-chips" role="tablist" aria-label="Фильтр хранилища">
            {FILTERS.map((c) => (
              <button
                key={c.id}
                role="tab"
                aria-selected={filter === c.id}
                className={'pm-chip vr-chip' + (filter === c.id ? ' is-on' : '')}
                data-filter={c.id}
                onClick={() => setFilter(c.id)}
              >
                {c.label}
              </button>
            ))}
          </div>

          {note ? (
            <div className={'vr-note' + (note.err ? ' is-err' : '')} role="status">
              {note.text}
            </div>
          ) : null}

          {projectsShown.length ? (
            <section className="vr-section vr-sec-projects">
              <h2 className="vr-h">
                Проекты и макеты
                <span className="vr-count">{projectsShown.length}</span>
              </h2>
              <div className="vr-grid">
                {projectsShown.map((p) => {
                  const ref = (p.kind === 'local' ? 'local:' : 'cloud:') + p.id;
                  const n = counts[p.id];
                  const isCur = p.kind === 'local' && p.id === activeId;
                  return (
                    <div
                      key={ref}
                      className={'vr-pcard' + (isCur ? ' is-current' : '')}
                      role="button"
                      tabIndex={0}
                      data-project-ref={ref}
                      data-project-kind={p.kind}
                      aria-label={'Открыть проект ' + p.title}
                      onClick={() => void openProject(p)}
                      onKeyDown={(e) => onCardKey(e, () => void openProject(p))}
                    >
                      <span className="vr-pthumb">
                        {p.thumb ? <img src={p.thumb} alt="" /> : <Icon name="layers" size={28} />}
                      </span>
                      <span className="vr-info">
                        <span className="vr-name">{p.title}</span>
                        <span className="vr-meta">
                          {n ? n + ' ' + sheetsWord(n) + ' · ' : ''}
                          {ago(p.updated)}
                        </span>
                        {p.kind === 'cloud' ? (
                          <span className="vr-proj">Облако · rev {p.rev}</span>
                        ) : (
                          <span className="vr-src">Локальный проект</span>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}

          {filesShown.length ? (
            <section className="vr-section vr-sec-files">
              <h2 className="vr-h">
                Экспортные данные
                <span className="vr-count">{filesShown.length}</span>
              </h2>
              <div className="vr-grid vr-grid-files">
                {filesShown.map((f) => {
                  const showImg = (f.kind === 'image' || f.kind === 'svg') && urls[f.id];
                  return (
                    <div
                      key={f.id}
                      className="vr-card"
                      role="button"
                      tabIndex={0}
                      data-file-id={f.id}
                      data-kind={f.kind}
                      data-file-name={f.name}
                      aria-label={'Открыть файл ' + f.name}
                      onClick={() => pick(f.id)}
                      onKeyDown={(e) => onCardKey(e, () => pick(f.id))}
                    >
                      <span className="vr-thumb">
                        {showImg ? (
                          <img src={urls[f.id]} alt="" loading="lazy" />
                        ) : (
                          <span className={'vr-badge vr-badge-' + f.kind}>
                            <Icon name={iconOfKind(f.kind)} size={26} />
                            <em>{storageKindOne(f.kind)}</em>
                          </span>
                        )}
                      </span>
                      <button
                        className="vr-dl"
                        title={'Скачать ' + f.name}
                        aria-label={'Скачать ' + f.name}
                        onClick={(e) => {
                          e.stopPropagation();
                          downloadFile(f);
                        }}
                      >
                        <Icon name="download" size={16} />
                      </button>
                      <span className="vr-info">
                        <span className="vr-name">{f.name}</span>
                        <span className="vr-meta">
                          {formatFileSize(f.size)} · {ago(f.updatedAt || f.createdAt)}
                        </span>
                        {f.projectTitle ? (
                          <span className="vr-proj">{f.projectTitle}</span>
                        ) : (
                          <span className="vr-src">{f.source === 'upload' ? 'Загружен' : storageKindOne(f.kind)}</span>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}

          {nothing ? (
            <div className="vr-empty">
              <Icon name={q ? 'search' : 'folder'} size={28} />
              <p>
                {q
                  ? 'По запросу «' + query.trim() + '» в хранилище ничего нет.'
                  : filter !== 'all' && filter !== 'projects'
                    ? 'Файлов этого вида пока нет. Экспортируйте из редактора или загрузите свой файл.'
                    : 'Хранилище пока пусто. Всё, что вы экспортируете из редактора (HTML, SVG, PNG, PDF, архивы сайта, .design, токены), и загруженные файлы появятся здесь.'}
              </p>
              <div className="vr-empty-actions">
                {q || filter !== 'all' ? (
                  <button className="pm-file" onClick={resetFilters}>
                    Показать всё
                  </button>
                ) : null}
                <button className="pm-file" onClick={() => inputRef.current?.click()}>
                  <Icon name="upload" size={16} />
                  Загрузить файл
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <AppNav
        current="storage"
        onHome={onBack}
        onProjects={onOpenProjects}
        onStorage={() => {}}
        onForum={onOpenForum}
        onIntegrations={onOpenIntegrations}
        onSettings={onOpenSettings}
        onLibrary={onOpenLibrary}
      />

      {picked ? (
        <div
          className="vr-backdrop"
          onClick={() => {
            setPickedId(null);
            setConfirmDel(false);
          }}
        >
          <div
            className="vr-sheet"
            role="dialog"
            aria-label={'Файл: ' + picked.name}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="vr-shead">
              <span className="vr-sicon">
                <Icon name={iconOfKind(picked.kind)} size={20} />
              </span>
              <span className="vr-shead-text">
                <span className="vr-stitle">{picked.name}</span>
                <span className="vr-smeta">
                  {storageKindOne(picked.kind)} · {formatFileSize(picked.size)} · {ago(picked.updatedAt || picked.createdAt)}
                  {picked.projectTitle ? ' · ' + picked.projectTitle : ''}
                  {picked.source === 'upload' ? ' · загружен' : ' · экспорт'}
                </span>
              </span>
              <button
                className="vr-x"
                onClick={() => {
                  setPickedId(null);
                  setConfirmDel(false);
                }}
                aria-label="Закрыть"
              >
                <Icon name="close" size={18} />
              </button>
            </div>

            <div className={'vr-body' + (isFrame ? ' is-frame' : '')}>
              {picked.kind === 'image' || picked.kind === 'svg' ? (
                frameUrl ? (
                  <img className="vr-pic" src={frameUrl} alt={picked.name} />
                ) : (
                  <div className="vr-noprev">
                    <Icon name={iconOfKind(picked.kind)} size={36} />
                    <strong>{picked.name}</strong>
                    <p>Не удалось показать превью — файл можно скачать.</p>
                  </div>
                )
              ) : isFrame && frameUrl ? (
                <iframe
                  key={picked.id}
                  className="vr-frame"
                  title={picked.name}
                  src={frameUrl}
                  sandbox={picked.kind === 'html' ? 'allow-scripts allow-forms allow-modals allow-popups' : undefined}
                />
              ) : (
                <div className="vr-noprev">
                  <Icon name={iconOfKind(picked.kind)} size={36} />
                  <strong>
                    {storageKindOne(picked.kind)} · {formatFileSize(picked.size)}
                  </strong>
                  <p>
                    {picked.kind === 'design'
                      ? 'Макет Project Tor. Откройте его в редакторе кнопкой ниже или скачайте файл.'
                      : 'Предпросмотр для этого типа файла не предусмотрен — его можно скачать.'}
                  </p>
                </div>
              )}
            </div>

            <div className="vr-sfoot">
              <button className="vr-btn vr-download" onClick={() => downloadFile(picked)}>
                <Icon name="download" size={16} />
                Скачать
              </button>
              {picked.kind === 'design' ? (
                <button className="vr-btn ghost vr-open-design" onClick={() => void openStoredDesign(picked)}>
                  <Icon name="layers" size={16} />
                  Открыть в редакторе
                </button>
              ) : null}
              {picked.projectId ? (
                <button className="vr-btn ghost vr-goto-project" onClick={() => void openProjectRef(picked)}>
                  <Icon name="frame" size={16} />
                  Открыть проект
                </button>
              ) : null}
              <button
                className={'vr-btn danger vr-del' + (confirmDel ? ' is-arm' : '')}
                onClick={() => void removePicked()}
              >
                <Icon name="trash" size={16} />
                {confirmDel ? 'Точно удалить?' : 'Удалить'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
