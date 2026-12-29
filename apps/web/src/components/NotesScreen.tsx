import { useEffect, useMemo, useRef, useState } from 'react';
import Icon, { type IconName } from './Icon';
import { useEditor } from '../state';
import {
  NOTE_TAGS_LIMIT,
  NOTE_TEXT_LIMIT,
  parseNoteTags,
  sortNotes,
  writeNote,
  type Note
} from '@panel/core';

interface Props {
  onBack: () => void;
  onOpenEditor: () => void;
}

type Filter = 'all' | 'open' | 'pinned' | 'done';

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'Все' },
  { id: 'open', label: 'Открытые' },
  { id: 'pinned', label: 'Закреплённые' },
  { id: 'done', label: 'Закрытые' }
];

interface Draft {
  id: string | null;
  text: string;
  tags: string;
  pinned: boolean;
}

/** Когда: «сегодня, 14:20», «вчера, 09:05» или дата. */
function when(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  const time = p(d.getHours()) + ':' + p(d.getMinutes());
  if (d.toDateString() === now.toDateString()) return 'сегодня, ' + time;
  const y = new Date(now.getTime() - 86400000);
  if (d.toDateString() === y.toDateString()) return 'вчера, ' + time;
  return p(d.getDate()) + '.' + p(d.getMonth() + 1) + '.' + String(d.getFullYear()).slice(2) + ', ' + time;
}

/**
 * Заметки на весь экран — приложение в духе бумажных заметок: тёплый фон,
 * карточки-листки, закреплённые отдельной секцией, поиск, фильтры и теги.
 * Свою заметку можно написать и поправить прямо здесь; заметки агентов
 * закрываются, закрепляются и удаляются.
 */
export default function NotesScreen({ onBack, onOpenEditor }: Props) {
  const doc = useEditor((s) => s.doc);
  const commit = useEditor((s) => s.commit);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [tag, setTag] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [armDel, setArmDel] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; err?: boolean } | null>(null);
  const delTimer = useRef<number | null>(null);
  const taRef = useRef<HTMLTextAreaElement | null>(null);

  const notes = useMemo(() => sortNotes(doc.notes ?? []), [doc.notes]);
  const tags = useMemo(() => {
    const set = new Set<string>();
    for (const n of notes) for (const t of n.tags ?? []) set.add(t);
    return [...set].sort();
  }, [notes]);

  const q = query.trim().toLowerCase();
  const shown = useMemo(
    () =>
      notes.filter((n) => {
        if (filter === 'open' && n.done) return false;
        if (filter === 'done' && !n.done) return false;
        if (filter === 'pinned' && !n.pinned) return false;
        if (tag && !(n.tags ?? []).includes(tag)) return false;
        if (q) {
          const hay = (n.text + ' ' + (n.agent ?? '') + ' ' + (n.tags ?? []).join(' ')).toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      }),
    [notes, filter, tag, q]
  );

  const groups = useMemo(() => {
    const out: { id: string; title: string; icon: IconName | null; notes: Note[] }[] = [];
    const pinnedNotes = shown.filter((n) => n.pinned);
    const rest = shown.filter((n) => !n.pinned);
    if (pinnedNotes.length) out.push({ id: 'pinned', title: 'Закреплённые', icon: 'pin', notes: pinnedNotes });
    if (rest.length) {
      const title =
        pinnedNotes.length > 0 ? 'Остальные' : filter === 'open' ? 'Открытые' : filter === 'done' ? 'Закрытые' : 'Все заметки';
      out.push({ id: 'rest', title, icon: null, notes: rest });
    }
    return out;
  }, [shown, filter]);

  const openCount = notes.filter((n) => !n.done).length;
  const pinnedCount = notes.filter((n) => n.pinned).length;

  // Тост живёт пару секунд
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Esc закрывает редактор и снимает «удалить?»
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (draft) setDraft(null);
      else if (armDel) setArmDel(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [draft, armDel]);

  useEffect(() => {
    if (!draft) return;
    const t = window.setTimeout(() => taRef.current?.focus(), 60);
    return () => window.clearTimeout(t);
  }, [draft?.id]);

  useEffect(
    () => () => {
      if (delTimer.current) window.clearTimeout(delTimer.current);
    },
    []
  );

  const patch = (id: string, changes: { done?: boolean; pinned?: boolean; remove?: boolean }) => {
    const cur = useEditor.getState().doc;
    const res = writeNote(cur.notes ?? [], { id, ...changes }, Date.now());
    if (res.missing) {
      setToast({ text: 'Заметка уже удалена', err: true });
      return false;
    }
    commit({ ...cur, notes: res.notes }, 'заметка');
    return true;
  };

  const armDelete = (id: string) => {
    setArmDel(id);
    if (delTimer.current) window.clearTimeout(delTimer.current);
    delTimer.current = window.setTimeout(() => setArmDel(null), 5000);
  };

  const removeNote = (id: string) => {
    if (delTimer.current) window.clearTimeout(delTimer.current);
    setArmDel(null);
    if (patch(id, { remove: true })) setToast({ text: 'Заметка удалена' });
  };

  const startNew = () => {
    setArmDel(null);
    setDraft({ id: null, text: '', tags: '', pinned: false });
  };

  const startEdit = (n: Note) => {
    setArmDel(null);
    setDraft({ id: n.id, text: n.text, tags: (n.tags ?? []).join(', '), pinned: !!n.pinned });
  };

  const saveDraft = () => {
    if (!draft) return;
    const text = draft.text.trim();
    if (!text) return;
    const cur = useEditor.getState().doc;
    const now = Date.now();
    const res = draft.id
      ? writeNote(cur.notes ?? [], { id: draft.id, text, tags: draft.tags, pinned: draft.pinned }, now)
      : writeNote(cur.notes ?? [], { text, tags: draft.tags, pinned: draft.pinned, agent: 'Вы' }, now);
    if (res.missing) {
      setDraft(null);
      setToast({ text: 'Заметка не найдена — возможно, её уже удалили', err: true });
      return;
    }
    if (!res.note) {
      setToast({ text: 'Не удалось сохранить заметку', err: true });
      return;
    }
    commit({ ...cur, notes: res.notes }, 'заметка');
    setDraft(null);
    if (res.duplicate) setToast({ text: 'Такая заметка уже есть — открыли её' });
    else setToast({ text: draft.id ? 'Заметка сохранена' : 'Заметка создана' });
  };

  const draftTags = draft ? parseNoteTags(draft.tags) : [];

  return (
    <div className="ns-screen">
      <header className="ns-top">
        <div className="ns-top-in">
          <button className="ns-back" onClick={onBack} title="Назад в редактор" aria-label="Назад в редактор">
            <Icon name="arrowLeft" size={20} />
          </button>
          <div className="ns-titles">
            <h1 className="ns-title">Заметки</h1>
            <div className="ns-counts">
              открытых {openCount} · всего {notes.length}
              {pinnedCount ? <span className="ns-counts-pin">{' · закреплено ' + pinnedCount}</span> : null}
            </div>
          </div>
          <button className="ns-new" onClick={startNew} title="Новая заметка">
            <Icon name="plus" size={18} />
            <span>Заметка</span>
          </button>
        </div>
      </header>

      <div className="ns-scroll">
        <div className="ns-in">
          <div className="ns-tools">
            <div className="ns-search">
              <Icon name="search" size={18} />
              <input
                type="search"
                value={query}
                placeholder="Поиск по заметкам"
                aria-label="Поиск по заметкам"
                onChange={(e) => setQuery(e.target.value)}
              />
              {query ? (
                <button
                  className="ns-search-clear"
                  onClick={() => setQuery('')}
                  title="Очистить поиск"
                  aria-label="Очистить поиск"
                >
                  <Icon name="close" size={14} />
                </button>
              ) : null}
            </div>
            <div className="ns-filters" role="tablist" aria-label="Фильтр заметок">
              {FILTERS.map((f) => (
                <button
                  key={f.id}
                  role="tab"
                  aria-selected={filter === f.id}
                  data-filter={f.id}
                  className={'ns-chip' + (filter === f.id ? ' is-on' : '')}
                  onClick={() => setFilter(filter === f.id && f.id !== 'all' ? 'all' : f.id)}
                >
                  {f.label}
                </button>
              ))}
              {tags.map((t) => (
                <button
                  key={'tag:' + t}
                  data-tag={t}
                  className={'ns-chip ns-chip-tag' + (tag === t ? ' is-on' : '')}
                  onClick={() => setTag(tag === t ? '' : t)}
                >
                  #{t}
                </button>
              ))}
            </div>
          </div>

          <div className="ns-body">
            {groups.map((g) => (
              <section key={g.id} className={'ns-sec ns-sec-' + g.id}>
                <h2 className="ns-sec-h">
                  {g.icon ? <Icon name={g.icon} size={14} /> : null}
                  {g.title}
                  <span className="ns-sec-c">{g.notes.length}</span>
                </h2>
                <div className="ns-cards">
                  {g.notes.map((n) => (
                    <article
                      key={n.id}
                      data-note-id={n.id}
                      className={
                        'ns-card' + (n.done ? ' is-done' : '') + (n.pinned ? ' is-pinned' : '')
                      }
                    >
                      <div className="ns-card-head">
                        <button
                          className={'ns-check' + (n.done ? ' is-on' : '')}
                          title={n.done ? 'Открыть снова' : 'Закрыть заметку'}
                          aria-label={n.done ? 'Открыть снова' : 'Закрыть заметку'}
                          aria-pressed={!!n.done}
                          onClick={() => patch(n.id, { done: !n.done })}
                        >
                          <Icon name="check" size={13} />
                        </button>
                        <span className="ns-author">{n.agent || 'Агент'}</span>
                        <span className="ns-dot" aria-hidden="true">·</span>
                        <span className="ns-date">{when(n.updatedAt || n.at)}</span>
                        {n.done ? <span className="ns-done">закрыта</span> : null}
                        <div className="ns-card-acts">
                          <button
                            className={'ns-act ns-act-pin' + (n.pinned ? ' is-on' : '')}
                            title={n.pinned ? 'Снять закрепление' : 'Закрепить — агент увидит заметку в контексте'}
                            aria-label={n.pinned ? 'Снять закрепление' : 'Закрепить заметку'}
                            aria-pressed={!!n.pinned}
                            onClick={() => patch(n.id, { pinned: !n.pinned })}
                          >
                            <Icon name="pin" size={15} />
                          </button>
                          <button
                            className="ns-act ns-act-edit"
                            title="Изменить заметку"
                            aria-label="Изменить заметку"
                            onClick={() => startEdit(n)}
                          >
                            <Icon name="pencil" size={15} />
                          </button>
                          <button
                            className={'ns-act ns-act-del' + (armDel === n.id ? ' is-arm' : '')}
                            title={armDel === n.id ? 'Нажмите ещё раз, чтобы удалить' : 'Удалить заметку'}
                            aria-label="Удалить заметку"
                            onClick={() => (armDel === n.id ? removeNote(n.id) : armDelete(n.id))}
                          >
                            <Icon name="trash" size={15} />
                          </button>
                        </div>
                      </div>

                      {armDel === n.id ? (
                        <div className="ns-confirm" role="alertdialog" aria-label="Удаление заметки">
                          <span>Удалить заметку?</span>
                          <button className="ns-cbtn danger ns-del-yes" onClick={() => removeNote(n.id)}>
                            Удалить
                          </button>
                          <button className="ns-cbtn ns-del-no" onClick={() => setArmDel(null)}>
                            Отмена
                          </button>
                        </div>
                      ) : null}

                      <p className="ns-text">{n.text}</p>
                      {n.tags?.length ? (
                        <footer className="ns-tags">
                          {n.tags.map((t) => (
                            <button
                              key={t}
                              className={'ns-tag' + (tag === t ? ' is-on' : '')}
                              onClick={() => setTag(tag === t ? '' : t)}
                            >
                              #{t}
                            </button>
                          ))}
                        </footer>
                      ) : null}
                    </article>
                  ))}
                </div>
              </section>
            ))}

            {!shown.length ? (
              <div className="ns-empty">
                <span className="ns-empty-ic">
                  <Icon name={notes.length ? 'search' : 'file'} size={28} />
                </span>
                <h2>{notes.length ? 'Ничего не найдено' : 'Пока пусто'}</h2>
                <p>
                  {notes.length
                    ? 'Попробуйте изменить запрос или сбросить фильтр.'
                    : 'Агенты пишут заметки сами во время работы, а вы можете добавить свою — она останется в проекте.'}
                </p>
                <div className="ns-empty-acts">
                  {notes.length ? (
                    <button
                      className="ns-btn ghost ns-reset"
                      onClick={() => {
                        setQuery('');
                        setTag('');
                        setFilter('all');
                      }}
                    >
                      Сбросить фильтр
                    </button>
                  ) : null}
                  <button className="ns-btn primary ns-empty-new" onClick={startNew}>
                    <Icon name="plus" size={16} />
                    Новая заметка
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {toast ? (
        <div className={'ns-toast' + (toast.err ? ' is-err' : '')} role="status">
          {toast.text}
        </div>
      ) : null}

      {draft ? (
        <div className="ns-edit-backdrop" onClick={() => setDraft(null)}>
          <div
            className="ns-edit"
            role="dialog"
            aria-modal="true"
            aria-label={draft.id ? 'Редактирование заметки' : 'Новая заметка'}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ns-edit-head">
              <h2>{draft.id ? 'Заметка' : 'Новая заметка'}</h2>
              <button className="ns-edit-x" onClick={() => setDraft(null)} aria-label="Закрыть" title="Закрыть">
                <Icon name="close" size={18} />
              </button>
            </div>
            <div className="ns-edit-body">
              <textarea
                ref={taRef}
                className="ns-ta"
                value={draft.text}
                maxLength={NOTE_TEXT_LIMIT}
                placeholder="Напишите заметку…"
                aria-label="Текст заметки"
                onChange={(e) => setDraft((d) => (d ? { ...d, text: e.target.value } : d))}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                    e.preventDefault();
                    saveDraft();
                  }
                }}
              />
              <div className="ns-edit-meta">
                <label className="ns-field">
                  <span>Теги · до {NOTE_TAGS_LIMIT}</span>
                  <input
                    className="ns-tags-input"
                    value={draft.tags}
                    placeholder="дизайн, hero, правки"
                    aria-label="Теги через запятую"
                    onChange={(e) => setDraft((d) => (d ? { ...d, tags: e.target.value } : d))}
                  />
                </label>
                <div className="ns-edit-count">
                  {draft.text.length} / {NOTE_TEXT_LIMIT}
                </div>
              </div>
              {draftTags.length ? (
                <div className="ns-edit-tags">
                  {draftTags.map((t) => (
                    <span key={t} className="ns-tag is-static">
                      #{t}
                    </span>
                  ))}
                </div>
              ) : null}
              <button
                type="button"
                className={'ns-pinrow' + (draft.pinned ? ' is-on' : '')}
                aria-pressed={draft.pinned}
                onClick={() => setDraft((d) => (d ? { ...d, pinned: !d.pinned } : d))}
              >
                <Icon name="pin" size={16} />
                <span className="ns-pinrow-text">
                  <b>Закрепить</b>
                  <em>Агент всегда видит закреплённые заметки в контексте</em>
                </span>
                <span className="ns-switch" aria-hidden="true" />
              </button>
            </div>
            <div className="ns-edit-foot">
              <button className="ns-btn ghost ns-cancel" onClick={() => setDraft(null)}>
                Отмена
              </button>
              <button className="ns-btn primary ns-save" disabled={!draft.text.trim()} onClick={saveDraft}>
                Сохранить
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
