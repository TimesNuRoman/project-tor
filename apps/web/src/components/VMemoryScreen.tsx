import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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

/** Порядок плиток «карты памяти»: сначала то, что читают чаще всего. */
const SCOPE_ORDER: VmScope[] = ['facts', 'chat', 'mini', 'memory', 'notes', 'projects', 'steps', 'tasks', 'manuals'];

const SCOPE_META: Record<VmScope, { label: string; icon: string; hint: string }> = {
  facts: { label: 'Записи', icon: 'pin', hint: 'что агент запомнил сам' },
  chat: { label: 'Основной чат', icon: 'chat', hint: 'переписка в чате' },
  mini: { label: 'Мини-чат', icon: 'phone', hint: 'короткие диалоги' },
  memory: { label: 'Знания', icon: 'sparkles', hint: 'выученные факты' },
  notes: { label: 'Заметки', icon: 'edit', hint: 'заметки проектов' },
  projects: { label: 'Проекты', icon: 'layers', hint: 'описания проектов' },
  steps: { label: 'Журнал шагов', icon: 'clock', hint: 'что делал агент' },
  tasks: { label: 'Задачи', icon: 'check', hint: 'из календаря и дел' },
  manuals: { label: 'Мануалы', icon: 'library', hint: 'справка по инструментам' }
};

const RANGES: { id: string; label: string }[] = [
  { id: '', label: 'Всё время' },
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

function dayKey(ts: number): string {
  if (!ts) return 'none';
  const d = new Date(ts);
  return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
}

function dayLabel(ts: number): string {
  if (!ts) return 'Без даты';
  const d = new Date(ts);
  const now = new Date();
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((startOf(now) - startOf(d)) / 86400000);
  if (diff === 0) return 'Сегодня';
  if (diff === 1) return 'Вчера';
  const months = [
    'января',
    'февраля',
    'марта',
    'апреля',
    'мая',
    'июня',
    'июля',
    'августа',
    'сентября',
    'октября',
    'ноября',
    'декабря'
  ];
  const sameYear = d.getFullYear() === now.getFullYear();
  return d.getDate() + ' ' + months[d.getMonth()] + (sameYear ? '' : ' ' + d.getFullYear());
}

/** Дуговая диаграмма распределения памяти по областям. */
function MemoryRing({ counts }: { counts: Record<VmScope, number> | null }) {
  const total = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : 0;
  const R = 46;
  const C = 2 * Math.PI * R;
  let acc = 0;
  const segs = counts
    ? SCOPE_ORDER.map((s) => {
        const v = counts[s] ?? 0;
        const frac = total ? v / total : 0;
        const seg = { s, v, frac, off: acc };
        acc += frac;
        return seg;
      }).filter((x) => x.frac > 0)
    : [];
  return (
    <div className="vm-ring" aria-hidden="true">
      <svg viewBox="0 0 120 120" className="vm-ring-svg">
        <circle className="vm-ring-track" cx="60" cy="60" r={R} />
        {segs.map((seg) => (
          <circle
            key={seg.s}
            className="vm-ring-seg"
            data-scope={seg.s}
            cx="60"
            cy="60"
            r={R}
            strokeDasharray={seg.frac * C + ' ' + C}
            strokeDashoffset={-seg.off * C}
          />
        ))}
      </svg>
      <span className="vm-ring-num">{total}</span>
      <span className="vm-ring-cap">записей</span>
    </div>
  );
}

/**
 * vMemory — виртуальная память приложения. «Карта памяти»: кольцо распределения,
 * плитки областей со счётчиками, задачи, поиск и лента записей по дням.
 * Свои записи можно добавлять, править построчно и удалять; журнал шагов — чистить.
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

  // Задачи
  const [tasks, setTasks] = useState<VmTask[]>([]);
  const [taskText, setTaskText] = useState('');
  const [tasksOpen, setTasksOpen] = useState(true);

  // Форма новой записи
  const [composing, setComposing] = useState(false);
  const [cTitle, setCTitle] = useState('');
  const [cText, setCText] = useState('');
  const [cTags, setCTags] = useState('');
  const [cKind, setCKind] = useState('fact');
  const [lineDraft, setLineDraft] = useState('');
  const searchRef = useRef<HTMLInputElement | null>(null);

  const refresh = useCallback(() => setTick((t) => t + 1), []);

  // ⌘K / Ctrl+K — сразу к поиску по памяти
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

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

  /** Лента, разбитая по дням: свежие сверху. */
  const groups = useMemo(() => {
    const out: { key: string; label: string; ts: number; items: VmItemView[] }[] = [];
    for (const it of items) {
      const k = dayKey(it.at);
      let g = out.find((x) => x.key === k);
      if (!g) {
        g = { key: k, label: dayLabel(it.at), ts: it.at || 0, items: [] };
        out.push(g);
      }
      g.items.push(it);
    }
    return out;
  }, [items]);

  const latestAt = useMemo(() => {
    let m = 0;
    for (const it of items) if (it.at > m) m = it.at;
    return m;
  }, [items]);

  const title = query ? 'Найдено' : filter === 'all' ? 'Последние записи' : SCOPE_META[filter].label;

  return (
    <div className="pm vm">
      <div className="pm-scroll">
        <div className="pg">
          <header className="st-top vm-top">
            <div className="vm-title">
              <h1>vMemory</h1>
              <span className="vm-sub">память приложения</span>
            </div>
            <button
              className={'vm-memo' + (composing ? ' is-open' : '')}
              title={composing ? 'Свернуть форму записи' : 'Запомнить запись'}
              aria-label={composing ? 'Свернуть форму записи' : 'Запомнить запись'}
              aria-expanded={composing}
              onClick={() => setComposing((v) => !v)}
            >
              <Icon name={composing ? 'close' : 'plus'} size={18} />
              <span>{composing ? 'Свернуть' : 'Запомнить'}</span>
            </button>
          </header>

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

          <section className="vm-hero" aria-label="Карта памяти">
            <div className="vm-hero-side">
              <MemoryRing counts={counts} />
              <div className="vm-hero-text">
                <strong>{allCount}</strong>
                <span>записей в памяти</span>
                {latestAt ? <em>свежее — {ago(latestAt)}</em> : null}
              </div>
            </div>
            <div className="vm-map" role="tablist" aria-label="Область памяти">
              {SCOPE_ORDER.map((s) => {
                const meta = SCOPE_META[s];
                const on = filter === s;
                return (
                  <button
                    key={s}
                    role="tab"
                    aria-selected={on}
                    className={'vm-tile' + (on ? ' is-on' : '')}
                    data-scope={s}
                    title={meta.hint}
                    onClick={() => setFilter(on ? 'all' : s)}
                  >
                    <span className="vm-tile-ic">
                      <Icon name={meta.icon} size={16} />
                    </span>
                    <span className="vm-tile-num">{counts ? (counts[s] ?? 0) : '…'}</span>
                    <span className="vm-tile-label">{meta.label}</span>
                  </button>
                );
              })}
              <button
                role="tab"
                aria-selected={filter === 'all'}
                className={'vm-tile vm-tile-all' + (filter === 'all' ? ' is-on' : '')}
                data-scope="all"
                onClick={() => setFilter('all')}
              >
                <span className="vm-tile-ic">
                  <Icon name="grid" size={16} />
                </span>
                <span className="vm-tile-num">{counts ? allCount : '…'}</span>
                <span className="vm-tile-label">Всё</span>
              </button>
            </div>
          </section>

          <section className={'vm-tasks' + (tasksOpen ? ' is-open' : '')} aria-label="Задачи">
            <button className="vm-tasks-bar-btn" aria-expanded={tasksOpen} onClick={() => setTasksOpen((v) => !v)}>
              <h2>Задачи</h2>
              {tasks.length ? (
                <>
                  <span className="vm-tasks-prog">
                    {tasksDone}/{tasks.length}
                  </span>
                  <span className="vm-tasks-bar" aria-hidden="true">
                    <i style={{ width: tasksPct + '%' }} />
                  </span>
                </>
              ) : (
                <span className="vm-tasks-prog">пока пусто</span>
              )}
              <span className="vm-caret" aria-hidden="true">
                <Icon name={tasksOpen ? 'chevronUp' : 'chevronDown'} size={15} />
              </span>
            </button>
            {tasksOpen ? (
              <div className="vm-tasks-body">
                {tasksDone ? (
                  <button className="vm-tasks-clear" onClick={clearDoneTasks} title="Убрать выполненные задачи">
                    Убрать выполненные
                  </button>
                ) : null}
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
              </div>
            ) : null}
          </section>

          <div className="vm-bar">
            <div className="pm-search-row vm-searchrow">
              <Icon name="search" size={17} />
              <input
                className="pm-search vm-search"
                ref={searchRef}
                type="search"
                placeholder="Поиск по памяти: договорённости, шаги, мануалы…"
                aria-label="Поиск по vMemory"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {query ? (
                <button className="vm-clear-q" onClick={() => setQuery('')} aria-label="Очистить поиск">
                  <Icon name="close" size={15} />
                </button>
              ) : (
                <span className="vm-kbd" aria-hidden="true">
                  ⌘K
                </span>
              )}
            </div>
            <div className="vm-sub-row">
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
              {filter !== 'all' ? (
                <button className="vm-back-all" onClick={() => setFilter('all')}>
                  <Icon name="close" size={13} /> {SCOPE_META[filter].label}
                </button>
              ) : null}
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
          </div>

          {note ? (
            <div className={'vr-note vm-note' + (note.err ? ' is-err' : '')} role="status">
              {note.text}
            </div>
          ) : null}

          <div className="vm-head">
            <h2>{title}</h2>
            <span className="vm-count">{loading ? '…' : total}</span>
          </div>

          {items.length ? (
            <div className="vm-timeline" data-vm-list="1">
              {groups.map((g) => (
                <section key={g.key} className="vm-day" aria-label={g.label}>
                  <div className="vm-day-head">
                    <span className="vm-day-dot" aria-hidden="true" />
                    <span className="vm-day-label">{g.label}</span>
                    <span className="vm-day-line" aria-hidden="true" />
                    <span className="vm-day-n">{g.items.length}</span>
                  </div>
                  <div className="vm-list">
                    {g.items.map((it) => {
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
                            <span className="vm-ic" aria-hidden="true">
                              <Icon name={SCOPE_META[it.scope]?.icon || 'file'} size={17} />
                            </span>
                            <span className="vm-card-main">
                              <span className="vm-card-title">{it.title || 'Без заголовка'}</span>
                              <span className="vm-card-meta">
                                <span className="vm-card-scope">{it.scopeLabel}</span>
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
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') void addLine(it.id);
                                      }}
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
                </section>
              ))}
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
