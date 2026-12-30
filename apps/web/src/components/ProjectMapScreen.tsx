import { useCallback, useEffect, useMemo, useState } from 'react';
import Icon from './Icon';
import AppNav from './AppNav';
import {
  autoDesc,
  mapLoad,
  mapRemove,
  mapSearch,
  mapSetDesc,
  mapSync,
  normPath,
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

/**
 * Карта проекта: файлы и папки открытого проекта с однострочным описанием каждого.
 * Описания правятся прямо в строке, поиск идёт по путям и описаниям, «Обновить
 * из файлов» добирает новые файлы с черновыми описаниями. То же делают агент
 * и инструмент projectmap.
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

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const d = await mapLoad();
      setData(d);
    } catch (e) {
      setNote({ text: 'Не удалось прочитать карту проекта: ' + ((e as Error)?.message || 'ошибка'), err: true });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const sync = async () => {
    setBusy(true);
    try {
      const d = await mapSync();
      setData(d);
      setNote({ text: 'Карта обновлена по файлам: записей ' + d.total });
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
    setNote({ text: 'В карту добавлено: ' + saved.path });
    await reload();
  };

  const entries = data?.entries ?? [];
  const list = useMemo(() => mapSearch(entries, query), [entries, query]);
  const pct = data && data.total ? Math.round((data.described / data.total) * 100) : 0;

  return (
    <div className="pm vm map">
      <div className="pm-scroll">
        <div className="pg">
          <header className="st-top vm-top">
            <h1>Карта проекта</h1>
            <button
              className="vr-icon-btn vm-add"
              title={adding ? 'Свернуть форму' : 'Добавить файл в карту'}
              aria-label={adding ? 'Свернуть форму' : 'Добавить файл в карту'}
              aria-expanded={adding}
              onClick={() => {
                setAdding((v) => !v);
                setEditPath(null);
              }}
            >
              <Icon name={adding ? 'close' : 'plus'} size={20} />
            </button>
          </header>

          <div className="vr-stats vm-stats">
            <span className="vr-stat">
              Записей: <b>{data?.total ?? 0}</b>
            </span>
            <span className="vr-stat">
              С описанием: <b>{data?.described ?? 0}</b>
            </span>
            <span className="vr-stat">
              Покрытие: <b>{pct}%</b>
            </span>
            <span className="vr-stat">
              Проект: <b>{data?.label ?? '—'}</b>
            </span>
          </div>

          <div className="vm-sub map-actions">
            <button className="map-act" onClick={() => void sync()} disabled={busy} data-map="sync">
              <Icon name="redo" size={15} />
              {busy ? 'Обновляю…' : 'Обновить из файлов'}
            </button>
            <button className="map-act" onClick={() => { setAdding(true); setEditPath(null); }} data-map="add">
              <Icon name="plus" size={15} />
              Добавить описание
            </button>
            {data?.source === 'browser' ? (
              <span className="map-src">Файлы из проекта в браузере — открой сервер проекта, чтобы читать диск</span>
            ) : null}
          </div>

          <div className="pm-search-row">
            <Icon name="search" size={17} />
            <input
              className="pm-search vm-search"
              type="search"
              placeholder="Поиск по карте: путь или описание («роутинг», «кнопка», «агент»)"
              aria-label="Поиск по карте проекта"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query ? (
              <button className="vm-clear-q" onClick={() => setQuery('')} aria-label="Очистить поиск">
                <Icon name="close" size={15} />
              </button>
            ) : null}
          </div>

          {note ? (
            <p className={'vm-note map-note' + (note.err ? ' is-err' : '')} role="status">
              {note.text}
            </p>
          ) : null}

          {adding ? (
            <form
              className="vm-form map-form"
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
                  placeholder="Путь: apps/web/src/App.tsx"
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
                <button className="map-act map-save" type="submit" disabled={!addPath.trim()}>
                  Сохранить
                </button>
              </div>
            </form>
          ) : null}

          {loading && !data ? (
            <div className="vm-empty map-empty">
              <strong>Читаю карту проекта…</strong>
            </div>
          ) : !list.length ? (
            <div className="vm-empty map-empty">
              <Icon name="layers" size={30} />
              <strong>{query ? 'Ничего не нашлось' : 'Карта пуста'}</strong>
              <p>
                {query
                  ? 'Попробуйте другие слова или очистите поиск.'
                  : 'Нажмите «Обновить из файлов» — карта соберётся по файлам проекта.'}
              </p>
            </div>
          ) : (
            <ul className="map-list" aria-label="Карта проекта">
              {list.map((e) => {
                const editing = editPath === e.path;
                const depth = Math.min(6, e.path.split('/').length - 1);
                return (
                  <li key={e.path} className={'map-row' + (editing ? ' is-editing' : '')} data-path={e.path}>
                    <span className="map-ic" aria-hidden="true">
                      <Icon name={e.dir ? 'folder' : 'file'} size={16} />
                    </span>
                    <div className="map-body">
                      <code className="map-path" title={e.path}>
                        {e.path + (e.dir ? '/' : '')}
                      </code>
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
                            onClick={() => { setEditPath(null); setEditText(''); }}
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
                    </div>
                    <button
                      className="map-mini map-edit-btn"
                      aria-label={'Править описание: ' + e.path}
                      onClick={() => startEdit(e)}
                    >
                      <Icon name="pencil" size={14} />
                    </button>
                    <button
                      className="map-mini map-del"
                      aria-label={'Убрать из карты: ' + e.path}
                      onClick={() => void removeEntry(e)}
                    >
                      <Icon name="close" size={14} />
                    </button>
                    <span className="map-depth" data-depth={depth} aria-hidden="true" />
                  </li>
                );
              })}
            </ul>
          )}

          {query && list.length ? (
            <p className="map-count">
              Показано {list.length} из {data?.total ?? 0}
            </p>
          ) : null}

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
