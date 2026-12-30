import { useCallback, useEffect, useMemo, useState } from 'react';
import Icon from './Icon';
import AppNav from './AppNav';
import {
  vmAddLine,
  vmAddTask,
  vmBrowse,
  vmClearSteps,
  vmCounts,
  vmForget,
  vmItem,
  vmRemember,
  vmRemoveLine,
  vmRemoveTask,
  vmTasks,
  vmToggleTask,
  type VmItemView,
  type VmScope,
  type VmTask
} from '../lib/vmemory';

interface Props {
  onBack: () => void;
  onOpenEditor: () => void;
  onOpenProjects: () => void;
  onOpenSettings: () => void;
  onOpenLibrary: () => void;
  onOpenForum: () => void;
  onOpenStorage: () => void;
  onOpenIntegrations: () => void;
}

type Filter = 'all' | VmScope;

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'Всё' },
  { id: 'chat', label: 'Основной чат' },
  { id: 'mini', label: 'Мини-чат' },
  { id: 'memory', label: 'Знания' },
  { id: 'notes', label: 'Заметки' },
  { id: 'projects', label: 'Проекты' },
  { id: 'facts', label: 'Записи' },
  { id: 'steps', label: 'Журнал шагов' },
  { id: 'tasks', label: 'Задачи' },
  { id: 'manuals', label: 'Мануалы' }
];

const RANGES: { id: string; label: string }[] = [
  { id: '', label: 'За всё время' },
  { id: '7d', label: '7 дней' },
  { id: '30d', label: '30 дней' }
];

const KINDS: { id: string; label: string }[] = [
  { id: 'fact', label: 'Факт' },
  { id: 'decision', label: 'Решение' },
  { id: 'preference', label: 'Предпочтение' },
  { id: 'task', label: 'Задача' },
  { id: 'episode', label: 'Случай' },
  { id: 'link', label: 'Ссылка' }
];

function ago(ts: number): string {
  if (!ts) return '';
  const d = Date.now() - ts;
  const m = Math.floor(d / 60000);
  if (m < 1) return 'только что';
  if (m < 60) return m + ' мин назад';
  const h = Math.floor(m / 60);
  if (h < 24) return h + ' ч назад';
  const days = Math.floor(h / 24);
  if (days === 1) return 'вчера';
  if (days < 30) return days + ' дн назад';
  const dt = new Date(ts);
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return dd + '.' + mm + '.' + dt.getFullYear();
}

function scopeIcon(scope: VmScope): string {
  switch (scope) {
    case 'chat':
      return 'chat';
    case 'mini':
      return 'phone';
    case 'memory':
      return 'sparkles';
    case 'notes':
      return 'edit';
    case 'projects':
      return 'layers';
    case 'facts':
      return 'pin';
    case 'steps':
      return 'clock';
    case 'tasks':
      return 'check';
    case 'manuals':
      return 'library';
    default:
      return 'file';
  }
}

/**
 * vMemory — виртуальная память приложения. Здесь видно всё, что агент знает
 * и помнит: переписку основного чата и мини-чата, знания, заметки проектов,
 * сами проекты, свои записи (facts), журнал шагов инструментов (steps)
 * и мануалы по работе с приложением (manuals). Поиск идёт по всем областям,
 * свои записи можно добавлять и удалять, журнал шагов — очищать.
 */
export default function VMemoryScreen({
  onBack,
  onOpenEditor,
  onOpenProjects,
  onOpenSettings,
  onOpenLibrary,
  onOpenForum,
  onOpenStorage,
  onOpenIntegrations
}: Props) {
  const [filter, setFilter] = useState<Filter>('all');
  const [range, setRange] = useState('');
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<VmItemView[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<VmScope, number> | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [openFull, setOpenFull] = useState<VmItemView | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [note, setNote] = useState<{ text: string; err?: boolean } | null>(null);

  // Менеджер задач: добавление, отметки выполнения, прогресс
  const [tasks, setTasks] = useState<VmTask[]>([]);
  const [taskText, setTaskText] = useState('');

  // Форма новой записи
  const [composing, setComposing] = useState(false);
  const [cTitle, setCTitle] = useState('');
  const [cText, setCText] = useState('');
  const [cTags, setCTags] = useState('');
  const [cKind, setCKind] = useState('fact');
  const [lineDraft, setLineDraft] = useState('');

  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    let cancelled = false;
    setTasks(vmTasks());
    void vmCounts().then((c) => {
      if (!cancelled) setCounts(c);
    });
    return () => {
      cancelled = true;
    };
  }, [tick]);

  const addTask = () => {
    const t = vmAddTask(taskText);
    if (!t) return;
    setTaskText('');
    setTasks(vmTasks());
    setNote({ text: 'Задача добавлена: ' + t.text });
    refresh();
  };

  const toggleTask = (id: string) => {
    setTasks(vmToggleTask(id));
    refresh();
  };

  const removeTask = (id: string) => {
    setTasks(vmRemoveTask(id));
    refresh();
  };

  const clearDoneTasks = () => {
    setTasks(vmRemoveTask());
    refresh();
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const timer = window.setTimeout(() => {
      void vmBrowse({ query, scope: filter, since: range, limit: 120 })
        .then((res) => {
          if (cancelled) return;
          setItems(res.items);
          setTotal(res.total);
          setLoading(false);
        })
        .catch((e) => {
          if (cancelled) return;
          setItems([]);
          setTotal(0);
          setLoading(false);
          setNote({ text: 'Поиск по памяти не удался: ' + ((e as Error)?.message || 'ошибка'), err: true });
        });
    }, query ? 200 : 40);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, filter, range, tick]);

  const openCard = async (id: string) => {
    if (openId === id) {
      setOpenId(null);
      setOpenFull(null);
      return;
    }
    setOpenId(id);
    setConfirmId(null);
    const found = items.find((it) => it.id === id) ?? null;
    setOpenFull(found);
    if (found && found.text.length > found.snippet.length) {
      const full = await vmItem(id);
      if (full) setOpenFull(full);
    }
  };

  const saveRecord = () => {
    const res = vmRemember({
      text: cText.trim(),
      title: cTitle.trim(),
      kind: cKind,
      tags: cTags
        .split(/[,;]/)
        .map((s) => s.trim())
        .filter(Boolean)
    });
    if (!res.ok) {
      setNote({ text: res.message || 'Не удалось сохранить запись', err: true });
      return;
    }
    setComposing(false);
    setCTitle('');
    setCText('');
    setCTags('');
    setCKind('fact');
    setNote({ text: 'Записано в vMemory — агент найдёт это при поиске' });
    setFilter('facts');
    refresh();
  };

  const reloadOpen = (id: string) => {
    if (openId !== id) return;
    void vmItem(id).then((f) => {
      if (f) setOpenFull(f);
    });
  };

  const forget = async (id: string) => {
    if (confirmId !== id) {
      setConfirmId(id);
      return;
    }
    const res = await vmForget(id);
    setConfirmId(null);
    setOpenId(null);
    setOpenFull(null);
    setNote({ text: res.ok ? 'Запись удалена из vMemory' : res.message, err: !res.ok });
    refresh();
  };

  const addLine = async (id: string) => {
    const line = lineDraft.trim();
    if (!line) return;
    const res = await vmAddLine(id, line);
    setNote({ text: res.message, err: !res.ok });
    if (res.ok) setLineDraft('');
    if (res.ok) reloadOpen(id);
    refresh();
  };

  const removeLine = async (id: string, target: string | number) => {
    const res = await vmRemoveLine(id, target);
    setNote({ text: res.message, err: !res.ok });
    if (res.ok) reloadOpen(id);
    refresh();
  };

  const clearSteps = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    const n = vmClearSteps();
    setConfirmClear(false);
    setNote({ text: n ? 'Журнал шагов очищен: удалено ' + n : 'Журнал шагов уже пуст' });
    refresh();
  };

  const tasksDone = tasks.filter((t) => t.done).length;
  const tasksPct = tasks.length ? Math.round((tasksDone / tasks.length) * 100) : 0;

  const allCount = useMemo(() => {
    if (!counts) return 0;
    return Object.values(counts).reduce((a, b) => a + b, 0);
  }, [counts]);

  const chipLabel = (id: Filter, label: string) => {
    if (id === 'all' || !counts) return label;
    return label + ' · ' + (counts[id] ?? 0);
  };

  return (
    <div className="pm vm">
      <div className="pm-scroll">
        <div className="pg">
          <header className="st-top vm-top">
            <h1>vMemory</h1>
            <button
              className="vr-icon-btn vm-add"
              title={composing ? 'Свернуть форму записи' : 'Запомнить запись'}
              aria-label={composing ? 'Свернуть форму записи' : 'Запомнить запись'}
              aria-expanded={composing}
              onClick={() => setComposing((v) => !v)}
            >
              <Icon name={composing ? 'close' : 'plus'} size={20} />
            </button>
          </header>

          <div className="vr-stats vm-stats">
            <span className="vr-stat">
              Всего записей: <b>{allCount}</b>
            </span>
            <span className="vr-stat">
              Записи: <b>{counts?.facts ?? 0}</b>
            </span>
            <span className="vr-stat">
              Задачи: <b>{counts?.tasks ?? 0}</b>
            </span>
            <span className="vr-stat">
              Шаги: <b>{counts?.steps ?? 0}</b>
            </span>
            <span className="vr-stat">
              Мануалы: <b>{counts?.manuals ?? 0}</b>
            </span>
          </div>

          <section className="vm-tasks" aria-label="Задачи">
            <div className="vm-tasks-head">
              <h2>Задачи</h2>
              {tasks.length ? (
                <>
                  <span className="vm-tasks-prog">
                    {tasksDone}/{tasks.length}
                  </span>
                  <span className="vm-tasks-bar" aria-hidden="true">
                    <i style={{ width: tasksPct + '%' }} />
                  </span>
                  {tasksDone ? (
                    <button className="vm-tasks-clear" onClick={clearDoneTasks} title="Убрать выполненные задачи">
                      Убрать выполненные
                    </button>
                  ) : null}
                </>
              ) : null}
            </div>
            <form
              className="vm-task-add"
              onSubmit={(e) => {
                e.preventDefault();
                addTask();
              }}
            >
              <input
                className="vm-input"
                placeholder="Что нужно сделать…"
                aria-label="Новая задача"
                value={taskText}
                onChange={(e) => setTaskText(e.target.value)}
              />
              <button className="vm-task-btn" type="submit" disabled={!taskText.trim()} aria-label="Добавить задачу">
                <Icon name="plus" size={17} />
              </button>
            </form>
            {tasks.length ? (
              <ul className="vm-task-list">
                {tasks.map((t) => (
                  <li key={t.id} className={'vm-task' + (t.done ? ' is-done' : '')}>
                    <button
                      className="vm-task-check"
                      aria-pressed={t.done}
                      aria-label={t.done ? 'Снять отметку: ' + t.text : 'Отметить выполненной: ' + t.text}
                      onClick={() => toggleTask(t.id)}
                    >
                      {t.done ? <Icon name="check" size={12} /> : null}
                    </button>
                    <span className="vm-task-text">{t.text}</span>
                    <button
                      className="vm-task-del"
                      aria-label={'Удалить задачу: ' + t.text}
                      onClick={() => removeTask(t.id)}
                    >
                      <Icon name="close" size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>

          <div className="pm-search-row">
            <Icon name="search" size={17} />
            <input
              className="pm-search vm-search"
              type="search"
              placeholder="Поиск по памяти: что обсуждали, правила, шаги, мануалы"
              aria-label="Поиск по vMemory"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query ? (
              <button className="vm-clear-q" onClick={() => setQuery('')} aria-label="Очистить поиск">
                <Icon name="close" size={15} />
              </button>
            ) : null}
          </div>

          <div className="vr-chips vm-chips" role="tablist" aria-label="Область памяти">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                role="tab"
                aria-selected={filter === f.id}
                className={'pm-chip vm-chip' + (filter === f.id ? ' is-on' : '')}
                data-scope={f.id}
                onClick={() => setFilter(f.id)}
              >
                {chipLabel(f.id, f.label)}
              </button>
            ))}
          </div>

          <div className="vm-sub">
            <div className="vm-range" role="group" aria-label="Свежесть записей">
              {RANGES.map((r) => (
                <button
                  key={r.id || 'all'}
                  className={'vm-range-btn' + (range === r.id ? ' is-on' : '')}
                  aria-pressed={range === r.id}
                  onClick={() => setRange(r.id)}
                >
                  {r.label}
                </button>
              ))}
            </div>
            {filter === 'steps' ? (
              <button
                className={'vm-danger' + (confirmClear ? ' is-confirm' : '')}
                onClick={clearSteps}
                disabled={!counts?.steps}
              >
                <Icon name="trash" size={15} />
                {confirmClear ? 'Точно очистить?' : 'Очистить журнал'}
              </button>
            ) : null}
          </div>

          {composing ? (
            <section className="vm-form" aria-label="Новая запись vMemory">
              <div className="vm-form-row">
                <input
                  className="vm-input"
                  placeholder="Заголовок (необязательно)"
                  value={cTitle}
                  onChange={(e) => setCTitle(e.target.value)}
                />
                <select className="vm-input vm-kind" value={cKind} onChange={(e) => setCKind(e.target.value)}>
                  {KINDS.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.label}
                    </option>
                  ))}
                </select>
              </div>
              <textarea
                className="vm-input vm-textarea"
                placeholder="Что запомнить: договорённость, правило, предпочтение, факт о проекте…"
                rows={4}
                value={cText}
                onChange={(e) => setCText(e.target.value)}
              />
              <div className="vm-form-row">
                <input
                  className="vm-input"
                  placeholder="Теги через запятую"
                  value={cTags}
                  onChange={(e) => setCTags(e.target.value)}
                />
                <button className="vm-save" onClick={saveRecord} disabled={!cText.trim()}>
                  Запомнить
                </button>
              </div>
            </section>
          ) : null}

          {note ? (
            <div className={'vr-note vm-note' + (note.err ? ' is-err' : '')} role="status">
              {note.text}
            </div>
          ) : null}

          <div className="vm-head">
            <h2>{query ? 'Найдено' : filter === 'all' ? 'Последние записи' : 'Записи'}</h2>
            <span className="vm-count">{loading ? '…' : total}</span>
          </div>

          {items.length ? (
            <div className="vm-list" data-vm-list="1">
              {items.map((it) => {
                const open = openId === it.id;
                const full = open && openFull && openFull.id === it.id ? openFull : null;
                return (
                  <article
                    key={it.id}
                    className={'vm-card' + (open ? ' is-open' : '')}
                    data-scope={it.scope}
                    data-vm-id={it.id}
                  >
                    <button className="vm-card-btn" onClick={() => void openCard(it.id)} aria-expanded={open}>
                      <span className={'vm-ic vm-ic-' + it.scope} aria-hidden="true">
                        <Icon name={scopeIcon(it.scope)} size={17} />
                      </span>
                      <span className="vm-card-main">
                        <span className="vm-card-title">{it.title || 'Без заголовка'}</span>
                        <span className="vm-card-meta">
                          {it.scopeLabel}
                          {it.where ? ' · ' + it.where : ''}
                          {it.at ? ' · ' + ago(it.at) : ''}
                        </span>
                        {!open ? <span className="vm-card-snip">{it.snippet || it.text}</span> : null}
                      </span>
                      <span className="vm-caret" aria-hidden="true">
                        <Icon name={open ? 'chevronUp' : 'chevronDown'} size={16} />
                      </span>
                    </button>
                    {open ? (
                      <div className="vm-card-body">
                        {it.editKind ? (
                          <div className="vm-lines">
                            {(full?.head ?? it.head) ? (
                              <pre className="vm-card-head">{full?.head ?? it.head}</pre>
                            ) : null}
                            {(full?.editText ?? it.editText ?? '')
                              .split(/\r?\n/)
                              .map((l) => l.trim())
                              .filter(Boolean)
                              .map((l, i) => (
                                <div className="vm-line" key={i}>
                                  <span className="vm-line-text">{l}</span>
                                  <button
                                    className="vm-line-del"
                                    onClick={() => void removeLine(it.id, i + 1)}
                                    title="Удалить строку"
                                    aria-label={'Удалить строку: ' + l}
                                  >
                                    <Icon name="close" size={13} />
                                  </button>
                                </div>
                              ))}
                            <div className="vm-line-add">
                              <input
                                className="vm-input"
                                value={lineDraft}
                                placeholder="Добавить строку…"
                                onChange={(e) => setLineDraft(e.target.value)}
                                onKeyDown={(e) => { if (e.key === 'Enter') void addLine(it.id); }}
                              />
                              <button className="vm-line-btn" onClick={() => void addLine(it.id)}>
                                Добавить
                              </button>
                            </div>
                          </div>
                        ) : (
                          <pre className="vm-card-text">{full?.text || it.text}</pre>
                        )}
                        {it.tags && it.tags.length ? (
                          <div className="vm-tags">
                            {it.tags.map((t) => (
                              <span key={t} className="vm-tag">
                                {t}
                              </span>
                            ))}
                          </div>
                        ) : null}
                        {it.editKind ? (
                          <button
                            className={'vm-danger' + (confirmId === it.id ? ' is-confirm' : '')}
                            onClick={() => void forget(it.id)}
                          >
                            <Icon name="trash" size={15} />
                            {confirmId === it.id
                              ? it.editKind === 'fact'
                                ? 'Точно забыть?'
                                : 'Точно удалить?'
                              : it.editKind === 'fact'
                                ? 'Забыть запись'
                                : 'Удалить запись'}
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          ) : loading ? (
            <div className="vm-empty">Загружаю память…</div>
          ) : (
            <div className="vm-empty">
              <Icon name="sparkles" size={30} />
              <strong>{query ? 'Ничего не нашлось' : 'Здесь пока пусто'}</strong>
              <p>
                {query
                  ? 'Попробуйте другие слова или выберите другую область памяти.'
                  : 'Поговорите с агентом, поработайте над проектом — записи, шаги и мануалы появятся здесь сами.'}
              </p>
            </div>
          )}

          <div className="vm-foot">
            <button className="vm-link" onClick={onOpenEditor}>
              Вернуться в редактор
            </button>
          </div>
        </div>
      </div>

      <AppNav
        current="vmemory"
        onHome={onBack}
        onProjects={onOpenProjects}
        onStorage={onOpenStorage}
        onVmemory={() => {}}
        onForum={onOpenForum}
        onIntegrations={onOpenIntegrations}
        onSettings={onOpenSettings}
        onLibrary={onOpenLibrary}
      />
    </div>
  );
}
