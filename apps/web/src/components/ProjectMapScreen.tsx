import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Icon from './Icon';
import AppNav from './AppNav';
import { useAccount } from '../lib/account';
import {
  autoDesc,
  mapLoad,
  mapRemove,
  mapRetag,
  mapSearch,
  mapSetDesc,
  mapSync,
  normPath,
  opLabel,
  srcLabel,
  useMapVersion,
  type MapData,
  type MapEntry
} from '../lib/projectMap';

interface Props {
  onHome: () => void;
  onProjects: () => void;
  onStorage: () => void;
  onVmemory: () => void;
  onForum: () => void;
  onIntegrations: () => void;
  onSettings: () => void;
  onLibrary: () => void;
  onOpenEditor: () => void;
}

const WEEKDAYS = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
const DOT_COLORS = ['orange', 'blue', 'green', 'amber'];

function relTime(at?: number): string {
  if (!at) return '—';
  const diff = Date.now() - at;
  if (diff < 0) return 'сейчас';
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'только что';
  if (min < 60) return min + ' мин назад';
  const hours = Math.floor(min / 60);
  if (hours < 24) return hours + ' ч назад';
  const days = Math.floor(hours / 24);
  if (days === 1) return 'вчера';
  return days + ' дн назад';
}

function topGroup(path: string, isDir?: boolean): string {
  const clean = path.replace(/^\/+/, '');
  const i = clean.indexOf('/');
  if (i > 0) return clean.slice(0, i);
  return isDir ? clean : 'файлы';
}

function weekdayBars(entries: MapEntry[]): number[] {
  const counts = new Array(7).fill(0);
  const now = Date.now();
  for (const e of entries) {
    if (!e.at) continue;
    const diff = now - e.at;
    if (diff < 0 || diff > 7 * 86400000) continue;
    const d = new Date(e.at);
    counts[(d.getDay() + 6) % 7] += 1;
  }
  const max = Math.max(1, ...counts);
  return counts.map((c) => Math.round((c / max) * 100));
}

/**
 * Карта проекта: бенто-дашборд по макету — схема связей, сводка, активность,
 * здоровье карты, выбранная группа, структура, память и параметры. Список и
 * таблица — те же записи с правкой описаний и тегов; «Вне проекта» — файлы на
 * компьютере и в песочнице, которые трогал мини-чат.
 */
export default function ProjectMapScreen({
  onHome,
  onProjects,
  onStorage,
  onVmemory,
  onForum,
  onIntegrations,
  onSettings,
  onLibrary,
  onOpenEditor
}: Props) {
  const [data, setData] = useState<MapData | null>(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; err?: boolean } | null>(null);
  const [editPath, setEditPath] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [adding, setAdding] = useState(false);
  const [addPath, setAddPath] = useState('');
  const [addDesc, setAddDesc] = useState('');
  const [view, setView] = useState<'graph' | 'list' | 'table'>('graph');
  const [pickedGroup, setPickedGroup] = useState('');
  const mapV = useMapVersion((s) => s.v);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const accUser = useAccount((s) => s.user);
  const avatarText = (accUser?.name || accUser?.email || 'PT').trim().slice(0, 2).toUpperCase();

  const reload = useCallback(async () => {
    try {
      const d = await mapLoad({ fresh: false });
      setData(d);
    } catch (e) {
      setNote({ text: 'Не удалось прочитать карту проекта: ' + ((e as Error)?.message || 'ошибка'), err: true });
    }
  }, []);

  // Открыли вкладку — карта сразу пересобирается по текущим файлам (и журналу касаний).
  useEffect(() => {
    let alive = true;
    setLoading(true);
    mapSync()
      .then((d) => {
        if (alive) setData(d);
      })
      .catch((e) => {
        if (alive) {
          setNote({ text: 'Не удалось прочитать карту проекта: ' + ((e as Error)?.message || 'ошибка'), err: true });
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  // Фоновая пересборка карты (после правок мини-чата) сама обновляет экран.
  useEffect(() => {
    if (!mapV) return;
    let alive = true;
    void mapLoad({ fresh: false })
      .then((d) => {
        if (alive) setData(d);
      })
      .catch(() => {
        /* оставим то, что уже показано */
      });
    return () => {
      alive = false;
    };
  }, [mapV]);

  // ⌘K / Ctrl+K — фокус в поиск.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const sync = async () => {
    setBusy(true);
    try {
      const d = await mapSync();
      setData(d);
      setNote({
        text:
          'Карта обновлена по файлам: записей ' +
          d.total +
          (d.outsideTotal ? ', вне проекта ' + d.outsideTotal : '')
      });
    } catch (e) {
      setNote({ text: 'Обновить карту не удалось: ' + ((e as Error)?.message || 'ошибка'), err: true });
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (e: MapEntry) => {
    setAdding(false);
    setEditPath(e.path);
    setEditText(e.desc);
    setNote(null);
  };

  const saveEdit = async () => {
    if (!editPath) return;
    const saved = mapSetDesc(editPath, editText);
    setEditPath(null);
    setEditText('');
    if (!saved) {
      setNote({ text: 'Не удалось сохранить описание', err: true });
      return;
    }
    setNote({ text: 'Описание сохранено: ' + saved.path });
    await reload();
  };

  const removeEntry = async (e: MapEntry) => {
    mapRemove(e.path);
    if (editPath === e.path) setEditPath(null);
    setNote({ text: 'Убрано из карты: ' + e.path });
    await reload();
  };

  const addEntry = async () => {
    const p = normPath(addPath);
    if (!p) return;
    const desc = addDesc.trim() || autoDesc(p);
    const saved = mapSetDesc(p, desc);
    if (!saved) {
      setNote({ text: 'Не удалось добавить запись', err: true });
      return;
    }
    setAddPath('');
    setAddDesc('');
    setAdding(false);
    setNote({ text: 'В карту добавлено: ' + saved.path + (saved.outside ? ' (вне проекта)' : '') });
    await reload();
  };

  const retagAll = async () => {
    setBusy(true);
    try {
      const d = await mapRetag();
      setData(d);
      const withTags = d.entries.filter((e) => (e.tags?.length ?? 0) > 0).length;
      setNote({
        text: 'Разметка обновлена: файлов с тегами ' + withTags + ' из ' + d.total
      });
    } catch (e) {
      setNote({ text: 'Переразметить не удалось: ' + ((e as Error)?.message || 'ошибка'), err: true });
    } finally {
      setBusy(false);
    }
  };

  const entries = data?.entries ?? [];
  const outside = data?.outside ?? [];
  const list = useMemo(() => mapSearch(entries, query), [entries, query]);
  const outList = useMemo(() => mapSearch(outside, query), [outside, query]);
  const pct = data && data.total ? Math.round((data.described / data.total) * 100) : 0;
  const shown = list.length + outList.length;

  // Группы верхнего уровня для схемы и «Выбрано».
  const groups = useMemo(() => {
    const map = new Map<string, { name: string; count: number; children: Set<string> }>();
    for (const e of entries) {
      const g = topGroup(e.path, e.dir);
      let rec = map.get(g);
      if (!rec) {
        rec = { name: g, count: 0, children: new Set() };
        map.set(g, rec);
      }
      rec.count += 1;
      const rest = e.path.split('/');
      if (rest.length > 1) rec.children.add(rest[1]);
    }
    return [...map.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, 6)
      .map((g, i) => ({ ...g, color: DOT_COLORS[i % DOT_COLORS.length], children: [...g.children].slice(0, 6) }));
  }, [entries]);

  const activeGroup = pickedGroup || groups[0]?.name || '';
  const activeGroupRec = groups.find((g) => g.name === activeGroup) || groups[0] || null;

  const recent = useMemo(
    () =>
      [...entries, ...outside]
        .filter((e) => !!e.at)
        .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
        .slice(0, 6),
    [entries, outside]
  );

  const bars = useMemo(() => weekdayBars(entries), [entries]);
  const weekCount = useMemo(
    () => entries.filter((e) => e.at && Date.now() - e.at <= 7 * 86400000).length,
    [entries]
  );
  const taggedCount = useMemo(() => entries.filter((e) => (e.tags?.length ?? 0) > 0).length, [entries]);
  const taggedPct = entries.length ? Math.round((taggedCount / entries.length) * 100) : 0;
  const syncPct = data ? 100 : 0;
  const memory = useMemo(
    () =>
      entries
        .filter((e) => e.desc && !e.auto)
        .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
        .slice(0, 4),
    [entries]
  );
  const lastTouched = recent[0]?.at ?? 0;
  const healthGood = pct >= 60;

  const colorOfGroup = (path: string): string => {
    const g = topGroup(path);
    const hit = groups.find((x) => x.name === g);
    return hit?.color ?? 'orange';
  };

  const graphPositions = [
    { left: '16%', top: '16%' },
    { left: '82%', top: '15%' },
    { left: '83%', top: '68%' },
    { left: '16%', top: '71%' },
    { left: '50%', top: '89%' },
    { left: '50%', top: '12%' }
  ];
  const graphNodes = groups.slice(0, 5);

  const renderRow = (e: MapEntry, isOut = false) => {
    const editing = editPath === e.path;
    const depth = Math.min(6, e.path.split('/').length - 1);
    const meta = isOut ? [srcLabel(e.src), opLabel(e.op), relTime(e.at)].filter(Boolean) : [];
    return (
      <li
        key={(isOut ? 'out:' : '') + e.path}
        className={
          'map-row' +
          (editing ? ' is-editing' : '') +
          (isOut ? ' is-outside' : '') +
          (isOut && e.op === 'delete' ? ' is-del' : '')
        }
        data-path={e.path}
        data-outside={isOut ? '1' : undefined}
      >
        <span className="map-ic" aria-hidden="true">
          <Icon name={e.dir ? 'folder' : 'file'} size={16} />
        </span>
        <div className="map-body">
          <code className="map-path" title={e.path}>
            {e.path + (e.dir ? '/' : '')}
          </code>
          {isOut && (meta.length || e.note) ? (
            <div className="map-meta">
              {meta.map((m) => (
                <span key={m} className="map-tag">
                  {m}
                </span>
              ))}
              {e.note ? (
                <span className="map-cmd" title={e.note}>
                  {e.note}
                </span>
              ) : null}
            </div>
          ) : null}
          {editing ? (
            <form
              className="map-edit"
              onSubmit={(ev) => {
                ev.preventDefault();
                void saveEdit();
              }}
            >
              <input
                className="vm-input map-edit-in"
                aria-label={'Описание ' + e.path}
                value={editText}
                autoFocus
                onChange={(ev) => setEditText(ev.target.value)}
              />
              <button className="map-mini is-save" type="submit" aria-label="Сохранить описание">
                <Icon name="check" size={14} />
              </button>
              <button
                className="map-mini"
                type="button"
                aria-label="Отменить правку"
                onClick={() => {
                  setEditPath(null);
                  setEditText('');
                }}
              >
                <Icon name="close" size={14} />
              </button>
            </form>
          ) : (
            <button
              className={'map-desc' + (e.auto ? ' is-auto' : '') + (e.desc ? '' : ' is-none')}
              title="Нажмите, чтобы поправить описание"
              onClick={() => startEdit(e)}
            >
              {e.desc || 'без описания — нажмите, чтобы описать'}
            </button>
          )}
          {!isOut && !editing && (e.tags?.length ?? 0) > 0 ? (
            <div className="map-meta map-tags" aria-label={'Теги ' + e.path}>
              {e.tags!.slice(0, 8).map((t) => (
                <button
                  key={t}
                  className="map-tag map-tagbtn"
                  type="button"
                  title={'Искать по тегу «' + t + '»'}
                  onClick={() => setQuery(t)}
                >
                  {t}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <button className="map-mini map-edit-btn" aria-label={'Править описание: ' + e.path} onClick={() => startEdit(e)}>
          <Icon name="pencil" size={14} />
        </button>
        <button className="map-mini map-del" aria-label={'Убрать из карты: ' + e.path} onClick={() => void removeEntry(e)}>
          <Icon name="close" size={14} />
        </button>
        <span className="map-depth" data-depth={depth} aria-hidden="true" />
      </li>
    );
  };

  return (
    <div className="pm vm map">
      <div className="pm-scroll">
        <div className="pg pmp-wrap">
          <header className="pmp-top">
            <div className="pmp-brand">
              <span className="pmp-mark" aria-hidden="true" />
              <span className="pmp-name">Project Tor</span>
              <span className="pmp-slash">/</span>
              <span className="pmp-crumb">Карта проектов</span>
            </div>
            <div className="pmp-search">
              <Icon name="search" size={15} />
              <input
                ref={searchRef}
                className="pmp-search-in"
                data-map="search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Поиск по проектам и файлам"
                aria-label="Поиск по карте проекта"
              />
              {query ? (
                <button className="pmp-search-clear" onClick={() => setQuery('')} aria-label="Очистить поиск">
                  <Icon name="close" size={13} />
                </button>
              ) : (
                <span className="pmp-kbd">⌘K</span>
              )}
            </div>
            <div className="pmp-actions">
              <button className="pmp-btn ghost" data-map="sync" disabled={busy} onClick={() => void sync()}>
                <Icon name="redo" size={14} />
                {busy ? 'Синхронизация…' : 'Синхронизировать'}
              </button>
              <button
                className="pmp-btn ghost"
                data-map="retag"
                disabled={busy}
                title="Заново разметить все файлы: свежие авто-описания и теги (ручные описания сохраняются)"
                onClick={() => void retagAll()}
              >
                <Icon name="layers" size={14} />
                Разметить
              </button>
              <button
                className="pmp-btn primary"
                data-map="add"
                onClick={() => {
                  setAdding((v) => !v);
                  setEditPath(null);
                }}
              >
                <Icon name={adding ? 'close' : 'plus'} size={14} />
                {adding ? 'Свернуть' : 'Новый файл'}
              </button>
              <button className="pmp-btn ghost" onClick={onOpenEditor} title="Открыть редактор">
                Редактор
              </button>
              <span className="pmp-ava" aria-hidden="true">
                {avatarText}
              </span>
            </div>
          </header>

          {note ? (
            <p className={'vm-note map-note pmp-note' + (note.err ? ' is-err' : '')} role="status">
              {note.text}
            </p>
          ) : null}

          {adding ? (
            <form
              className="vm-form map-form pmp-addform"
              aria-label="Новая запись карты"
              onSubmit={(ev) => {
                ev.preventDefault();
                void addEntry();
              }}
            >
              <div className="vm-form-row">
                <input
                  className="vm-input"
                  data-map="add-path"
                  placeholder="Путь: apps/web/src/App.tsx или C:/Users/…/file.txt"
                  aria-label="Путь файла"
                  value={addPath}
                  onChange={(e) => setAddPath(e.target.value)}
                />
              </div>
              <div className="vm-form-row">
                <input
                  className="vm-input"
                  data-map="add-desc"
                  placeholder="Однострочное описание: что делает файл"
                  aria-label="Описание файла"
                  value={addDesc}
                  onChange={(e) => setAddDesc(e.target.value)}
                />
                <button className="pmp-btn primary" type="submit" disabled={!addPath.trim()}>
                  Сохранить
                </button>
              </div>
            </form>
          ) : null}

          {loading && !data ? (
            <div className="vm-empty map-empty">
              <strong>Читаю карту проекта…</strong>
            </div>
          ) : (
            <>
              <div className="pmp-grid">
                {/* ── КАРТА ── */}
                <section className="pmp-card s7 is-map" data-map="card-map">
                  <div className="pmp-card-h">
                    <div>
                      <div className="pmp-kick">Обзор</div>
                      <div className="pmp-title">Карта проектов</div>
                    </div>
                    <div className="pmp-tabs" role="tablist" aria-label="Вид карты">
                      {(
                        [
                          ['graph', 'Схема'],
                          ['list', 'Список'],
                          ['table', 'Таблица']
                        ] as const
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          role="tab"
                          aria-selected={view === id}
                          className={view === id ? 'on' : ''}
                          data-map={'view-' + id}
                          onClick={() => setView(id)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {view === 'graph' ? (
                    <>
                      <div className="pmp-graph">
                        {graphNodes.length ? (
                          <>
                            <svg className="pmp-edges" viewBox="0 0 680 220" preserveAspectRatio="none" aria-hidden="true">
                              {graphNodes.map((g, i) => {
                                const pos = graphPositions[i] || graphPositions[0];
                                const x = parseFloat(pos.left) * 6.8;
                                const y = parseFloat(pos.top) * 2.2;
                                return (
                                  <line
                                    key={g.name}
                                    className={'e' + (i === 0 ? ' e-acc' : '')}
                                    x1="340"
                                    y1="110"
                                    x2={x}
                                    y2={y}
                                  />
                                );
                              })}
                              {graphNodes.length > 2 ? (
                                <line
                                  className="e e-dash"
                                  x1={parseFloat(graphPositions[0].left) * 6.8}
                                  y1={parseFloat(graphPositions[0].top) * 2.2}
                                  x2={parseFloat(graphPositions[1].left) * 6.8}
                                  y2={parseFloat(graphPositions[1].top) * 2.2}
                                />
                              ) : null}
                            </svg>
                            {graphNodes.map((g, i) => {
                              const pos = graphPositions[i] || graphPositions[0];
                              return (
                                <button
                                  key={g.name}
                                  type="button"
                                  className={'pmp-node' + (activeGroup === g.name ? ' is-active' : '')}
                                  style={{ left: pos.left, top: pos.top }}
                                  data-group={g.name}
                                  onClick={() => setPickedGroup(g.name)}
                                  title={g.name + ' · ' + g.count + ' записей'}
                                >
                                  <i className={'d d-' + g.color} />
                                  {g.name}
                                </button>
                              );
                            })}
                            <div className="pmp-node pmp-node-main" style={{ left: '50%', top: '50%' }}>
                              <div className="pmp-node-main-t">
                                <i className="d d-orange" />
                                {data?.label || 'project'}
                              </div>
                              <div className="pmp-node-main-s">{data?.total ?? 0} файлов</div>
                            </div>
                          </>
                        ) : (
                          <div className="pmp-graph-empty">
                            <Icon name="layers" size={26} />
                            <strong>Карта пуста</strong>
                            <span>Нажмите «Синхронизировать» — карта соберётся по файлам проекта.</span>
                          </div>
                        )}
                      </div>
                      <div className="pmp-legend">
                        <span>
                          <i className="d d-orange" />
                          активный
                        </span>
                        <span>
                          <i className="d d-blue" />
                          код
                        </span>
                        <span>
                          <i className="d d-green" />
                          сервис
                        </span>
                        <span>
                          <i className="d d-amber" />
                          память
                        </span>
                        <span className="pmp-legend-r">
                          {groups.length} групп · {entries.length} записей
                        </span>
                      </div>
                    </>
                  ) : null}

                  {view === 'list' ? (
                    <div className="pmp-view-scroll">
                      {list.length ? (
                        <ul className="map-list pmp-inner-list" aria-label="Карта проекта">
                          {list.map((e) => renderRow(e))}
                        </ul>
                      ) : (
                        <div className="pmp-empty">
                          {query ? 'Ничего не нашлось — попробуйте другие слова.' : 'Нажмите «Синхронизировать».'}
                        </div>
                      )}
                    </div>
                  ) : null}

                  {view === 'table' ? (
                    <div className="pmp-view-scroll">
                      {list.length ? (
                        <table className="pmp-table">
                          <thead>
                            <tr>
                              <th>Файл</th>
                              <th>Описание</th>
                              <th>Изменён</th>
                            </tr>
                          </thead>
                          <tbody>
                            {list.slice(0, 80).map((e) => (
                              <tr key={e.path} data-path={e.path}>
                                <td className="pmp-mono">{e.path + (e.dir ? '/' : '')}</td>
                                <td>
                                  <button
                                    className={'map-desc pmp-table-desc' + (e.auto ? ' is-auto' : '')}
                                    onClick={() => startEdit(e)}
                                    title="Нажмите, чтобы поправить описание"
                                  >
                                    {e.desc || 'без описания'}
                                  </button>
                                </td>
                                <td className="pmp-mono pmp-muted">{relTime(e.at)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      ) : (
                        <div className="pmp-empty">
                          {query ? 'Ничего не нашлось — попробуйте другие слова.' : 'Записей пока нет.'}
                        </div>
                      )}
                    </div>
                  ) : null}
                </section>

                {/* ── СВОДКА ── */}
                <section className="pmp-card s5" data-map="card-summary">
                  <div className="pmp-card-h">
                    <div>
                      <div className="pmp-kick">Сводка</div>
                      <div className="pmp-title">Все проекты</div>
                    </div>
                    <span className="pmp-pill">за неделю</span>
                  </div>
                  <div className="pmp-stats">
                    <div className="pmp-stat">
                      <div className="pmp-stat-n">{data?.total ?? 0}</div>
                      <div className="pmp-stat-l">файлов</div>
                      <div className="pmp-stat-d up">+{data?.outsideTotal ?? 0} вне проекта</div>
                    </div>
                    <div className="pmp-stat">
                      <div className="pmp-stat-n">{data?.described ?? 0}</div>
                      <div className="pmp-stat-l">с описанием</div>
                      <div className="pmp-stat-d up">{pct}%</div>
                    </div>
                    <div className="pmp-stat">
                      <div className="pmp-stat-n">{weekCount}</div>
                      <div className="pmp-stat-l">правок</div>
                      <div className="pmp-stat-d up">за 7 дней</div>
                    </div>
                  </div>
                  <div className="pmp-chart-h">
                    <span>Правки по дням</span>
                    <span className="pmp-mono">пн — вс</span>
                  </div>
                  <div className="pmp-chart" aria-hidden="true">
                    {bars.map((h, i) => (
                      <div
                        key={i}
                        className={'pmp-bar' + (h > 0 && h >= Math.max(...bars) ? ' on' : '')}
                        style={{ height: Math.max(6, h) + '%' }}
                      />
                    ))}
                  </div>
                  <div className="pmp-chart-x">
                    {WEEKDAYS.map((d) => (
                      <span key={d}>{d}</span>
                    ))}
                  </div>
                </section>

                {/* ── АКТИВНОСТЬ ── */}
                <section className="pmp-card s5" data-map="card-activity">
                  <div className="pmp-card-h">
                    <div>
                      <div className="pmp-kick">Активность</div>
                      <div className="pmp-title">Последние изменения</div>
                    </div>
                    <span className="pmp-pill">за неделю</span>
                  </div>
                  <div className="pmp-list">
                    {recent.length ? (
                      recent.map((e) => (
                        <button
                          key={(e.outside ? 'out:' : '') + e.path}
                          className="pmp-row"
                          data-activity={e.path}
                          title={e.desc || e.path}
                          onClick={() => {
                            if (e.outside) {
                              setView('list');
                            } else {
                              setPickedGroup(topGroup(e.path, e.dir));
                              setQuery(e.path);
                              setView('list');
                            }
                          }}
                        >
                          <i className={'d d-' + colorOfGroup(e.path)} />
                          <span className="pmp-mono pmp-path">{e.path}</span>
                          <span className="pmp-time">{relTime(e.at)}</span>
                        </button>
                      ))
                    ) : (
                      <div className="pmp-empty">Изменений пока нет.</div>
                    )}
                  </div>
                </section>

                {/* ── ЗДОРОВЬЕ ── */}
                <section className="pmp-card s4" data-map="card-health">
                  <div className="pmp-card-h">
                    <div>
                      <div className="pmp-kick">Состояние</div>
                      <div className="pmp-title">Здоровье карты</div>
                    </div>
                    <span className={'pmp-pill' + (healthGood ? ' ok' : '')}>
                      {pct >= 60 ? 'хорошо' : pct >= 30 ? 'средне' : 'мало данных'}
                    </span>
                  </div>
                  <div className="pmp-prog">
                    <div className="pmp-prog-h">
                      <span>Покрытие описаниями</span>
                      <span className="pmp-mono">{pct}%</span>
                    </div>
                    <div className="pmp-track">
                      <div className="pmp-fill" style={{ width: pct + '%' }} />
                    </div>
                  </div>
                  <div className="pmp-prog">
                    <div className="pmp-prog-h">
                      <span>С тегами</span>
                      <span className="pmp-mono">{taggedPct}%</span>
                    </div>
                    <div className="pmp-track">
                      <div className="pmp-fill blue" style={{ width: taggedPct + '%' }} />
                    </div>
                  </div>
                  <div className="pmp-prog">
                    <div className="pmp-prog-h">
                      <span>Синхронизация</span>
                      <span className="pmp-mono">{syncPct}%</span>
                    </div>
                    <div className="pmp-track">
                      <div className="pmp-fill green" style={{ width: syncPct + '%' }} />
                    </div>
                  </div>
                </section>

                {/* ── ВЫБРАНО ── */}
                <section className="pmp-card s3" data-map="card-picked">
                  <div className="pmp-card-h">
                    <div>
                      <div className="pmp-kick">Выбрано</div>
                      <div className="pmp-title">{activeGroupRec?.name || data?.label || 'project'}</div>
                    </div>
                  </div>
                  <div className="pmp-tree">
                    {activeGroupRec ? (
                      <>
                        <div className="pmp-tree-r">
                          <i className={'d d-' + activeGroupRec.color} />
                          {activeGroupRec.name}
                          <span className="pmp-tree-n">{activeGroupRec.count}</span>
                        </div>
                        {activeGroupRec.children.slice(0, 5).map((c) => (
                          <button
                            key={c}
                            className="pmp-tree-r ind pmp-sub"
                            onClick={() => setQuery(c)}
                            title={'Искать «' + c + '»'}
                          >
                            {c}
                          </button>
                        ))}
                      </>
                    ) : (
                      <div className="pmp-empty">Нет групп — синхронизируйте карту.</div>
                    )}
                  </div>
                </section>

                {/* ── ФАЙЛЫ ── */}
                <section className="pmp-card s5" data-map="card-files">
                  <div className="pmp-card-h">
                    <div>
                      <div className="pmp-kick">Файлы</div>
                      <div className="pmp-title">Структура проекта</div>
                    </div>
                    <span className="pmp-pill">{data?.total ?? 0}</span>
                  </div>
                  <div className="pmp-list">
                    {entries
                      .slice()
                      .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
                      .slice(0, 5)
                      .map((e) => (
                        <button
                          key={e.path}
                          className="pmp-row"
                          data-file={e.path}
                          title={e.desc || e.path}
                          onClick={() => {
                            setQuery(e.path);
                            setView('list');
                          }}
                        >
                          <span className="pmp-mono pmp-path">{e.path}</span>
                          <span className="pmp-size">{relTime(e.at)}</span>
                        </button>
                      ))}
                  </div>
                </section>

                {/* ── ПАМЯТЬ ── */}
                <section className="pmp-card s4" data-map="card-memory">
                  <div className="pmp-card-h">
                    <div>
                      <div className="pmp-kick">Память</div>
                      <div className="pmp-title">Записи о проекте</div>
                    </div>
                    <span className="pmp-pill">{memory.length}</span>
                  </div>
                  <div className="pmp-list">
                    {memory.length ? (
                      memory.map((e) => (
                        <button
                          key={e.path}
                          className="pmp-row"
                          title={e.path}
                          onClick={() => {
                            setQuery(e.path);
                            setView('list');
                          }}
                        >
                          <i className={'d d-' + colorOfGroup(e.path)} />
                          <span className="pmp-txt">{e.desc}</span>
                          <span className="pmp-time">{relTime(e.at)}</span>
                        </button>
                      ))
                    ) : (
                      <div className="pmp-empty">
                        Ручных описаний пока нет — нажмите на описание файла в списке и поправьте его.
                      </div>
                    )}
                  </div>
                </section>

                {/* ── ПАРАМЕТРЫ ── */}
                <section className="pmp-card s3" data-map="card-params">
                  <div className="pmp-card-h">
                    <div>
                      <div className="pmp-kick">Параметры</div>
                      <div className="pmp-title">Состояние</div>
                    </div>
                  </div>
                  <div className="pmp-kv">
                    <span>Источник</span>
                    <span className="pmp-mono">{data?.source === 'server' ? 'сервер' : 'браузер'}</span>
                  </div>
                  <div className="pmp-kv">
                    <span>Ключ</span>
                    <span className="pmp-mono" title={data?.key || ''}>
                      {data?.key || '—'}
                    </span>
                  </div>
                  <div className="pmp-kv">
                    <span>Записей</span>
                    <span className="pmp-mono">{data?.total ?? 0}</span>
                  </div>
                  <div className="pmp-kv">
                    <span>Тегов</span>
                    <span className="pmp-mono">{taggedCount}</span>
                  </div>
                  <div className="pmp-kv">
                    <span>Вне проекта</span>
                    <span className="pmp-mono">{data?.outsideTotal ?? 0}</span>
                  </div>
                  <div className="pmp-kv">
                    <span>Обновлено</span>
                    <span className="pmp-mono">{lastTouched ? relTime(lastTouched) : '—'}</span>
                  </div>
                </section>
              </div>

              {outList.length ? (
                <section className="pmp-card pmp-outside" aria-label="Файлы вне проекта">
                  <div className="pmp-card-h">
                    <div>
                      <div className="pmp-kick">
                        <Icon name="monitor" size={12} /> Вне проекта
                      </div>
                      <div className="pmp-title">Файлы на компьютере и в песочнице</div>
                    </div>
                    <span className="pmp-pill">{outList.length}</span>
                  </div>
                  <p className="pmp-outside-note">
                    Файлы на компьютере и в песочнице, которые трогал мини-чат: команды терминала, песочница, dev
                    exec. Обновляются сами при каждом касании.
                  </p>
                  <ul className="map-list pmp-inner-list" aria-label="Файлы вне проекта">
                    {outList.map((e) => renderRow(e, true))}
                  </ul>
                </section>
              ) : null}

              {query && shown ? (
                <p className="map-count">
                  Показано {shown} из {entries.length + outside.length}
                </p>
              ) : null}
            </>
          )}

          <div className="vm-foot">
            <button className="vm-link" onClick={onOpenEditor}>
              Вернуться в редактор
            </button>
          </div>
        </div>
      </div>

      <AppNav
        current="map"
        onHome={onHome}
        onProjects={onProjects}
        onStorage={onStorage}
        onVmemory={onVmemory}
        onMap={() => {}}
        onForum={onForum}
        onIntegrations={onIntegrations}
        onSettings={onSettings}
        onLibrary={onLibrary}
      />
    </div>
  );
}
