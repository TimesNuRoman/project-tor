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
import { currentChatScope } from '../lib/chat';
import { localActiveId, localProjects } from '../lib/persist';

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

/** Области памяти в порядке чипсов из макета. «notes» — убранная область, показываем нулём. */
const CHIPS: { id: Filter | 'notes'; label: string }[] = [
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

const SCOPE_META: Record<VmScope, { label: string; icon: string; hint: string }> = {
  facts: { label: 'Записи', icon: 'pin', hint: 'что агент запомнил сам' },
  chat: { label: 'Основной чат', icon: 'chat', hint: 'переписка в чате' },
  mini: { label: 'Мини-чат', icon: 'phone', hint: 'короткие диалоги' },
  memory: { label: 'Знания', icon: 'sparkles', hint: 'выученные факты' },
  projects: { label: 'Проекты', icon: 'layers', hint: 'описания проектов' },
  steps: { label: 'Журнал шагов', icon: 'clock', hint: 'что делал агент' },
  tasks: { label: 'Задачи', icon: 'check', hint: 'из календаря и дел' },
  manuals: { label: 'Мануалы', icon: 'library', hint: 'справка по инструментам' }
};

const MISC_ROWS: { id: VmScope | 'notes'; label: string }[] = [
  { id: 'manuals', label: 'мануалы' },
  { id: 'facts', label: 'записи' },
  { id: 'projects', label: 'проекты' },
  { id: 'memory', label: 'знания' },
  { id: 'notes', label: 'заметки' }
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

function fmtNum(n: number): string {
  return String(Math.max(0, Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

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

/** Короткая метка времени для ленты шагов: «сейчас», «2 м», «3 ч», «5 д». */
function agoShort(ts: number): string {
  if (!ts) return '';
  const m = Math.floor((Date.now() - ts) / 60000);
  if (m < 1) return 'сейчас';
  if (m < 60) return m + ' м';
  const h = Math.floor(m / 60);
  if (h < 24) return h + ' ч';
  const days = Math.floor(h / 24);
  if (days < 30) return days + ' д';
  const dt = new Date(ts);
  return String(dt.getDate()).padStart(2, '0') + '.' + String(dt.getMonth() + 1).padStart(2, '0');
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

/** Высота столбиков активности за последние 7 дней (последний — сегодня). */
function stepBars(items: VmItemView[]): number[] {
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const today = startOfDay(new Date());
  const days: number[] = [];
  for (let i = 6; i >= 0; i--) days.push(today - i * 86400000);
  const counts = days.map(() => 0);
  for (const it of items) {
    if (!it.at) continue;
    const idx = days.indexOf(startOfDay(new Date(it.at)));
    if (idx >= 0) counts[idx] += 1;
  }
  const max = Math.max(0, ...counts);
  if (!max) return [14, 14, 14, 14, 14, 14, 14];
  return counts.map((c) => Math.max(14, Math.round((c / max) * 100)));
}

/** Прогресс чеклиста внутри многострочной задачи: «Название\n[ ] шаг\n[x] шаг». */
function taskProgress(t: VmTask): string {
  const lines = String(t.text ?? '').split('\n').slice(1);
  let done = 0;
  let total = 0;
  for (const l of lines) {
    const m = l.match(/^\[( |x|X)\]\s*/);
    if (!m) continue;
    total += 1;
    if (m[1].toLowerCase() === 'x') done += 1;
  }
  if (total > 0) return done + '/' + total;
  return (t.done ? 1 : 0) + '/1';
}

function taskTitle(text: string): string {
  return String(text ?? '').split('\n')[0].trim();
}

/**
 * vMemory — виртуальная память приложения. Бенто-экран по макету: сводка,
 * поиск, действия, плитки областей, задачи и лента шагов; ниже — список
 * записей по дням с раскрытием, правкой построчно и удалением.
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

  // Плитки бенто: лента шагов и активность по дням
  const [stepsFeed, setStepsFeed] = useState<VmItemView[]>([]);
  const [bars, setBars] = useState<number[]>([14, 14, 14, 14, 14, 14, 14]);

  // Задачи
  const [tasks, setTasks] = useState<VmTask[]>([]);
  const [taskAdding, setTaskAdding] = useState(false);
  const [taskText, setTaskText] = useState('');
  const [tasksExpanded, setTasksExpanded] = useState(false);

  // Форма новой записи
  const [composing, setComposing] = useState(false);
  const [cTitle, setCTitle] = useState('');
  const [cText, setCText] = useState('');
  const [cTags, setCTags] = useState('');
  const [cKind, setCKind] = useState('fact');
  const [lineDraft, setLineDraft] = useState('');
  const searchRef = useRef<HTMLInputElement | null>(null);
  const taskInputRef = useRef<HTMLInputElement | null>(null);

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
    void Promise.all([
      vmCounts().catch(() => null),
      vmBrowse({ scope: 'steps', limit: 300 }).catch(() => ({ total: 0, items: [] as VmItemView[] }))
    ]).then(([c, st]) => {
      if (cancelled) return;
      if (c) setCounts(c);
      const sorted = st.items.slice().sort((a, b) => (b.at || 0) - (a.at || 0));
      setStepsFeed(sorted.slice(0, 6));
      setBars(stepBars(sorted));
    });
    return () => {
      cancelled = true;
    };
  }, [tick]);

  useEffect(() => {
    if (taskAdding) taskInputRef.current?.focus();
  }, [taskAdding]);

  const addTask = () => {
    const t = vmAddTask(taskText);
    if (!t) return;
    setTaskText('');
    setTaskAdding(false);
    setTasks(vmTasks());
    setNote({ text: 'Задача добавлена: ' + taskTitle(t.text) });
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

  const allCount = useMemo(() => {
    if (!counts) return 0;
    return Object.values(counts).reduce((a, b) => a + b, 0);
  }, [counts]);

  /** Текущий проект для подписи в шапке бенто. */
  const currentProject = useMemo(() => {
    const scope = currentChatScope();
    if (scope.startsWith('lp:')) {
      const p = localProjects().find((x) => x.id === scope.slice(3));
      return { name: p?.title || 'локальный', tag: 'current' };
    }
    if (scope.startsWith('cl:')) return { name: 'облачный', tag: 'current' };
    const aid = localActiveId();
    const p = aid ? localProjects().find((x) => x.id === aid) : null;
    if (p) return { name: p.title, tag: 'current' };
    return { name: 'черновик', tag: 'draft' };
    // tick — чтобы подпись обновлялась после смены проекта
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick]);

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

  const countOf = (id: Filter | 'notes'): number => {
    if (id === 'all') return counts ? allCount : 0;
    if (id === 'notes') return 0;
    return counts ? (counts[id] ?? 0) : 0;
  };

  const toggleFilter = (id: VmScope) => setFilter((f) => (f === id ? 'all' : id));

  const title = query ? 'Найдено' : filter === 'all' ? 'Последние записи' : SCOPE_META[filter].label;
  const shownTasks = tasksExpanded ? tasks : tasks.slice(0, 3);

  return (
    <div className="pm vm">
      <div className="pm-scroll">
        <div className="pg">
          <section className="vmb" data-vm-bento="1">
            <header className="vmb-bar">
              <h1 className="vmb-brand">
                <span className="vmb-mark" aria-hidden="true" />
                <span>vMemory</span>
              </h1>
              <nav className="vmb-tabs" aria-label="Разделы памяти">
                <span className="vmb-tab is-on">Память</span>
              </nav>
              <span className="vmb-ava" title="Память агента">AI</span>
            </header>

            <nav className="vmb-chips" aria-label="Области памяти">
              {CHIPS.map((c) => {
                const n = countOf(c.id);
                if (c.id === 'notes') {
                  return (
                    <span key={c.id} className="vmb-chip" title="Заметки убраны из приложения">
                      {c.label} <b className="zero">0</b>
                    </span>
                  );
                }
                const on = c.id === 'all' ? filter === 'all' : filter === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    className={'vmb-chip' + (on ? ' is-on' : '')}
                    data-vmb-scope={c.id}
                    aria-pressed={on}
                    onClick={() => {
                      if (c.id === 'all') setFilter('all');
                      else toggleFilter(c.id as VmScope);
                    }}
                  >
                    {c.label} <b className={n ? '' : 'zero'}>{counts ? fmtNum(n) : '…'}</b>
                  </button>
                );
              })}
            </nav>

            <div className="vmb-sub">
              <div className="vmb-seg" role="group" aria-label="Свежесть записей">
                {RANGES.map((r) => (
                  <button
                    key={r.id || 'all'}
                    type="button"
                    className={range === r.id ? 'is-on' : ''}
                    aria-pressed={range === r.id}
                    onClick={() => setRange(r.id)}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
              <span className="vmb-now" data-vmb="project">
                Текущий проект <b>{currentProject.name}</b> · <b>{currentProject.tag}</b>
              </span>
            </div>

            <div className="vmb-grid">
              <article className="vmb-tile vmb-total">
                <span className="vmb-k">Записей всего</span>
                <span className="vmb-v" data-vmb="total">{counts ? fmtNum(allCount) : '…'}</span>
                <span className="vmb-bars" aria-hidden="true">
                  {bars.map((h, i) => (
                    <i key={i} className={i === bars.length - 1 ? 'hot' : ''} style={{ height: h + '%' }} />
                  ))}
                </span>
                <span className="vmb-hint">
                  шаги {fmtNum(counts?.steps ?? 0)} · чат {fmtNum(counts?.chat ?? 0)} · мини {fmtNum(counts?.mini ?? 0)}
                </span>
              </article>

              <article className="vmb-tile vmb-search">
                <span className="vmb-k">Поиск</span>
                <label className="vmb-field">
                  <Icon name="search" size={16} />
                  <input
                    ref={searchRef}
                    type="search"
                    placeholder="Поиск по vMemory"
                    aria-label="Поиск по vMemory"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  {query ? (
                    <button
                      type="button"
                      className="vmb-field-clear"
                      aria-label="Очистить поиск"
                      onClick={() => setQuery('')}
                    >
                      <Icon name="close" size={14} />
                    </button>
                  ) : (
                    <b>⌘K</b>
                  )}
                </label>
              </article>

              <article className="vmb-tile vmb-actions">
                <span className="vmb-k">Действия</span>
                <div className="vmb-acts">
                  <button
                    type="button"
                    className="vmb-btn"
                    data-vmb-act="remember"
                    aria-expanded={composing}
                    onClick={() => setComposing((v) => !v)}
                  >
                    {composing ? 'Свернуть форму' : 'Запомнить запись'}
                  </button>
                  <button
                    type="button"
                    className="vmb-btn ghost"
                    data-vmb-act="task"
                    onClick={() => setTaskAdding((v) => !v)}
                  >
                    Добавить задачу
                  </button>
                  <button
                    type="button"
                    className="vmb-link"
                    data-vmb-act="clear-done"
                    disabled={!tasksDone}
                    onClick={clearDoneTasks}
                  >
                    Убрать выполненные
                  </button>
                </div>
              </article>

              <button
                type="button"
                className={'vmb-tile vmb-count' + (filter === 'chat' ? ' is-on' : '')}
                data-vmb-scope="chat"
                aria-pressed={filter === 'chat'}
                onClick={() => toggleFilter('chat')}
              >
                <span className="vmb-k">Основной чат</span>
                <span className="vmb-v">{counts ? fmtNum(counts.chat ?? 0) : '…'}</span>
              </button>

              <button
                type="button"
                className={'vmb-tile vmb-count' + (filter === 'mini' ? ' is-on' : '')}
                data-vmb-scope="mini"
                aria-pressed={filter === 'mini'}
                onClick={() => toggleFilter('mini')}
              >
                <span className="vmb-k">Мини-чат</span>
                <span className="vmb-v">{counts ? fmtNum(counts.mini ?? 0) : '…'}</span>
              </button>

              <button
                type="button"
                className={'vmb-tile vmb-count' + (filter === 'steps' ? ' is-on' : '')}
                data-vmb-scope="steps"
                aria-pressed={filter === 'steps'}
                onClick={() => toggleFilter('steps')}
              >
                <span className="vmb-k">Журнал шагов</span>
                <span className="vmb-v">{counts ? fmtNum(counts.steps ?? 0) : '…'}</span>
              </button>

              <button
                type="button"
                className={'vmb-tile vmb-count' + (filter === 'manuals' ? ' is-on' : '')}
                data-vmb-scope="manuals"
                aria-pressed={filter === 'manuals'}
                onClick={() => toggleFilter('manuals')}
              >
                <span className="vmb-k">Мануалы</span>
                <span className="vmb-v">{counts ? fmtNum(counts.manuals ?? 0) : '…'}</span>
              </button>

              <article className="vmb-tile vmb-tasks" data-vmb-tile="tasks">
                <span className="vmb-k">Задачи</span>
                <span className="vmb-v">{tasks.length ? fmtNum(tasks.length) : '0'}</span>
                {taskAdding ? (
                  <form
                    className="vmb-task-add"
                    onSubmit={(e) => {
                      e.preventDefault();
                      addTask();
                    }}
                  >
                    <input
                      ref={taskInputRef}
                      className="vmb-task-input"
                      placeholder="Что нужно сделать…"
                      aria-label="Новая задача"
                      value={taskText}
                      onChange={(e) => setTaskText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') setTaskAdding(false);
                      }}
                    />
                    <button type="submit" className="vmb-task-add-btn" disabled={!taskText.trim()} aria-label="Добавить задачу">
                      <Icon name="plus" size={16} />
                    </button>
                  </form>
                ) : null}
                {tasks.length ? (
                  <ul className="vmb-tasks-list">
                    {shownTasks.map((t) => (
                      <li key={t.id} className={'vmb-task' + (t.done ? ' done' : '')}>
                        <button
                          type="button"
                          className="vmb-box"
                          aria-pressed={t.done}
                          aria-label={t.done ? 'Снять отметку: ' + taskTitle(t.text) : 'Отметить выполненной: ' + taskTitle(t.text)}
                          onClick={() => toggleTask(t.id)}
                        >
                          {t.done ? <Icon name="check" size={11} /> : null}
                        </button>
                        <span className="vmb-tt" title={t.text}>{taskTitle(t.text)}</span>
                        <b className="vmb-pr">{taskProgress(t)}</b>
                        <button
                          type="button"
                          className="vmb-task-del"
                          aria-label={'Удалить задачу: ' + taskTitle(t.text)}
                          onClick={() => removeTask(t.id)}
                        >
                          <Icon name="close" size={11} />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <span className="vmb-tile-note">Задач пока нет</span>
                )}
                {tasks.length > 3 ? (
                  <button type="button" className="vmb-more" onClick={() => setTasksExpanded((v) => !v)}>
                    {tasksExpanded ? 'Свернуть' : 'Ещё ' + (tasks.length - 3)}
                  </button>
                ) : null}
              </article>

              <article className="vmb-tile vmb-feed">
                <span className="vmb-k">Лента шагов</span>
                {stepsFeed.length ? (
                  <ol className="vmb-feed-list">
                    {stepsFeed.map((s) => (
                      <li key={s.id}>
                        <button type="button" title={s.text} onClick={() => setFilter('steps')}>
                          <b>{agoShort(s.at)}</b>
                          <span>{s.title || 'шаг'}</span>
                        </button>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <span className="vmb-tile-note">Агент ещё не делал шагов</span>
                )}
              </article>

              <article className="vmb-tile vmb-misc">
                <span className="vmb-k">Прочие области</span>
                <div className="vmb-rows">
                  {MISC_ROWS.map((r) => {
                    const n = countOf(r.id);
                    if (r.id === 'notes') {
                      return (
                        <span key={r.id} className="vmb-row" title="Заметки убраны из приложения">
                          <b>0</b> {r.label}
                        </span>
                      );
                    }
                    return (
                      <button
                        key={r.id}
                        type="button"
                        className={'vmb-row' + (filter === r.id ? ' is-on' : '')}
                        data-vmb-scope={r.id}
                        onClick={() => toggleFilter(r.id as VmScope)}
                      >
                        <b>{counts ? fmtNum(n) : '…'}</b> {r.label}
                      </button>
                    );
                  })}
                </div>
              </article>
            </div>
          </section>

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
            <h2>{title}</h2>
            <span className="vm-count">{loading ? '…' : total}</span>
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
