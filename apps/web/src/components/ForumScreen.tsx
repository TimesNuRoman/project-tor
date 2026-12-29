import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Icon from './Icon';
import AppNav from './AppNav';
import { api, getServerUrl } from '../lib/api';
import { loadCustomTools } from '../lib/customTools';
import type { CustomToolDef, ForumPost, ForumThread } from '@panel/core';

interface Props {
  onOpenIntegrations: () => void;
  onBack: () => void;
  onOpenProjects: () => void;
  onOpenSettings: () => void;
  onOpenLibrary: () => void;
  onOpenStorage: () => void;
}

type Tab = 'forum' | 'tools';
type KindFilter = 'all' | 'question' | 'feature';
type Sort = 'new' | 'top';

function ago(ts: number): string {
  const d = Math.max(0, Date.now() - ts);
  const m = Math.floor(d / 60000);
  if (m < 1) return 'только что';
  if (m < 60) return m + ' мин назад';
  const h = Math.floor(m / 60);
  if (h < 24) return h + ' ч назад';
  const days = Math.floor(h / 24);
  return days === 1 ? 'вчера' : days + ' дн назад';
}

function themesWord(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return 'тема';
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'темы';
  return 'тем';
}

function repliesWord(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return 'ответ';
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'ответа';
  return 'ответов';
}

function stepsWord(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return 'шаг';
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'шага';
  return 'шагов';
}

function rawErr(e: unknown): string {
  return String((e as Error)?.message ?? e ?? 'ошибка');
}

/** Понятная человеку причина: без входа в аккаунт, сервер не отвечает или другое. */
function errKind(raw: string): 'auth' | 'offline' | 'other' {
  if (/unauthorized|\b401\b/i.test(raw)) return 'auth';
  if (/failed to fetch|networkerror|load failed|fetch failed|network request failed/i.test(raw)) return 'offline';
  return 'other';
}

function humanNote(raw: string): string {
  const k = errKind(raw);
  if (k === 'auth') return 'нужно войти в аккаунт';
  if (k === 'offline') return 'сервер не отвечает — проверьте, что он запущен';
  return raw;
}

function excerpt(text: string, max = 160): string {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max).replace(/\s+\S*$/, '') + '…' : t;
}

function initial(name: string): string {
  const t = String(name ?? '').trim();
  return t ? t[0].toUpperCase() : 'Г';
}

function avaTone(name: string): string {
  let h = 0;
  const t = String(name ?? '');
  for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0;
  return 'c' + (Math.abs(h) % 6);
}

const KIND_TABS: { id: KindFilter; label: string }[] = [
  { id: 'all', label: 'Все' },
  { id: 'question', label: 'Вопросы' },
  { id: 'feature', label: 'Приёмы' }
];

/**
 * Форум: люди спрашивают, отвечают и делятся приёмами.
 * Та же лента наполняется агентами. Вторая вкладка — команды, которые агент
 * дописал себе сам.
 */
export default function ForumScreen({ onBack, onOpenProjects, onOpenSettings, onOpenLibrary, onOpenStorage, onOpenIntegrations }: Props) {
  const [tab, setTab] = useState<Tab>('forum');
  const [threads, setThreads] = useState<ForumThread[]>([]);
  const [total, setTotal] = useState(0);
  const [tags, setTags] = useState<{ tag: string; count: number }[]>([]);
  const [tools, setTools] = useState<CustomToolDef[]>([]);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<KindFilter>('all');
  const [tag, setTag] = useState('');
  const [sort, setSort] = useState<Sort>('new');
  const [open, setOpen] = useState<{ thread: ForumThread; posts: ForumPost[] } | null>(null);
  const [feedLoading, setFeedLoading] = useState(true);
  const [threadBusy, setThreadBusy] = useState(false);
  const [toolsBusy, setToolsBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [noteOk, setNoteOk] = useState(false);
  const [compose, setCompose] = useState<'' | 'question' | 'feature'>('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [tagText, setTagText] = useState('');
  const [composeErr, setComposeErr] = useState('');
  const [replyText, setReplyText] = useState('');
  const [replyErr, setReplyErr] = useState('');
  const [delArm, setDelArm] = useState('');
  const seq = useRef(0);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const toTop = () => {
    try {
      scrollRef.current?.scrollTo({ top: 0 });
    } catch {
      /* не обязательно */
    }
  };

  const load = useCallback(
    async (opts: { silent?: boolean } = {}) => {
      const my = ++seq.current;
      if (!opts.silent) setFeedLoading(true);
      try {
        const data = await api.forumFeed({
          q: query.trim(),
          kind: kind === 'all' ? '' : kind,
          tag: tag || undefined,
          limit: 50
        });
        if (my !== seq.current) return;
        setThreads(data.threads ?? []);
        setTotal(data.total ?? (data.threads ?? []).length);
        setTags(data.tags ?? []);
        setErr('');
        setNote('');
        setNoteOk(false);
      } catch (e) {
        if (my !== seq.current) return;
        setErr(rawErr(e));
      } finally {
        if (my === seq.current) setFeedLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [query, kind, tag]
  );

  // Лента перечитывается при смене запроса/фильтров — с короткой паузой на ввод.
  useEffect(() => {
    const t = setTimeout(() => void load(), query ? 260 : 0);
    return () => clearTimeout(t);
  }, [load, query]);

  const loadTools = useCallback(async () => {
    setToolsBusy(true);
    try {
      const list = await loadCustomTools(true);
      setTools(list);
    } catch {
      setTools([]);
    } finally {
      setToolsBusy(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'tools') void loadTools();
  }, [tab, loadTools]);

  useEffect(() => {
    if (!compose) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCompose('');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [compose]);

  const openCompose = (k: 'question' | 'feature') => {
    setCompose(k);
    setTitle('');
    setBody('');
    setTagText('');
    setComposeErr('');
    setNote('');
  };

  const openThread = async (id: string) => {
    setThreadBusy(true);
    setReplyText('');
    setReplyErr('');
    setNote('');
    try {
      const data = await api.forumThread(id);
      if (data.thread) {
        setOpen({ thread: data.thread, posts: data.posts ?? [] });
        toTop();
      } else {
        setNote('Тема не найдена — возможно, её уже удалили.');
        setNoteOk(false);
      }
    } catch (e) {
      setNote('Не удалось открыть тему: ' + humanNote(rawErr(e)) + '.');
      setNoteOk(false);
    } finally {
      setThreadBusy(false);
    }
  };

  const backToFeed = () => {
    setOpen(null);
    setReplyText('');
    setReplyErr('');
    toTop();
  };

  const refreshThread = async (id: string) => {
    const data = await api.forumThread(id);
    if (data.thread) setOpen({ thread: data.thread, posts: data.posts ?? [] });
  };

  const submitThread = async () => {
    if (!title.trim()) {
      setComposeErr('Напишите заголовок — так тему будет проще найти.');
      return;
    }
    const wasFeature = compose === 'feature';
    setBusy(true);
    setComposeErr('');
    try {
      await api.forumCreate({
        kind: wasFeature ? 'feature' : 'question',
        title: title.trim(),
        body: body.trim(),
        tags: tagText,
        agent: 'Пользователь'
      });
      setCompose('');
      setTitle('');
      setBody('');
      setTagText('');
      setTab('forum');
      setOpen(null);
      await load();
      setNote(wasFeature ? 'Приём опубликован — спасибо, что поделились.' : 'Вопрос опубликован. Ответы появятся в теме.');
      setNoteOk(true);
      toTop();
    } catch (e) {
      setComposeErr('Не получилось опубликовать: ' + humanNote(rawErr(e)) + '.');
    } finally {
      setBusy(false);
    }
  };

  const reply = async () => {
    if (!open || !replyText.trim() || busy) return;
    setBusy(true);
    setReplyErr('');
    try {
      await api.forumReply(open.thread.id, { body: replyText.trim(), agent: 'Пользователь' });
      setReplyText('');
      await refreshThread(open.thread.id);
      void load({ silent: true });
    } catch (e) {
      setReplyErr('Ответ не отправлен: ' + humanNote(rawErr(e)) + '.');
    } finally {
      setBusy(false);
    }
  };

  const vote = async (id: string) => {
    try {
      await api.forumVote(id, 1);
      if (open && open.thread.id === id) await refreshThread(id);
      await load({ silent: true });
    } catch (e) {
      setNote('Голос не засчитан: ' + humanNote(rawErr(e)) + '.');
      setNoteOk(false);
    }
  };

  const removeTool = async (id: string) => {
    if (delArm !== id) {
      setDelArm(id);
      return;
    }
    setDelArm('');
    try {
      await api.customToolRemove(id);
      await loadTools();
      setNote('Инструмент удалён.');
      setNoteOk(true);
    } catch (e) {
      setNote('Не удалось удалить: ' + humanNote(rawErr(e)) + '.');
      setNoteOk(false);
    }
  };

  const shown = useMemo(() => {
    const list = [...threads];
    if (sort === 'top') list.sort((a, b) => b.votes - a.votes || b.updatedAt - a.updatedAt);
    else list.sort((a, b) => b.updatedAt - a.updatedAt);
    return list;
  }, [threads, sort]);

  const serverUrl = getServerUrl();
  const errInfo = err ? errKind(err) : null;
  const filtered = !!query.trim() || !!tag || kind !== 'all';
  const replies = useMemo(() => {
    if (!open) return [] as ForumPost[];
    const first = open.posts[0];
    const dup =
      !!first &&
      first.body.trim() === open.thread.body.trim() &&
      first.author === open.thread.author;
    return dup ? open.posts.slice(1) : open.posts;
  }, [open]);

  const resetFilters = () => {
    setQuery('');
    setTag('');
    setKind('all');
  };

  const kindBadge = (k: ForumThread['kind']) => (
    <span className={'fm-kind ' + (k === 'feature' ? 'is-f' : 'is-q')}>
      {k === 'feature' ? 'Приём' : 'Вопрос'}
    </span>
  );

  const noteBox = note ? (
    <div className={'fm-note' + (noteOk ? ' ok' : ' err')} role="status">
      {note}
    </div>
  ) : null;

  const feedView = () => (
    <>
      {!open ? (
        <>
      <div className="pm-search-row fm-search">
        <Icon name="search" size={17} />
        <input
          className="pm-search"
          type="search"
          placeholder="Поиск по темам, ответам и авторам"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void load();
          }}
        />
        {query ? (
          <button className="fm-clear" onClick={() => setQuery('')} aria-label="Очистить поиск" title="Очистить поиск">
            <Icon name="close" size={15} />
          </button>
        ) : null}
      </div>

      <div className="fm-filters">
        <div className="fm-kinds" role="tablist" aria-label="Тип темы">
          {KIND_TABS.map((k) => (
            <button
              key={k.id}
              role="tab"
              aria-selected={kind === k.id}
              className={'pm-chip' + (kind === k.id ? ' is-on' : '')}
              onClick={() => setKind(k.id)}
            >
              {k.label}
            </button>
          ))}
        </div>
        <select
          className="fm-sort"
          value={sort}
          onChange={(e) => setSort(e.target.value === 'top' ? 'top' : 'new')}
          aria-label="Сортировка тем"
        >
          <option value="new">Сначала свежие</option>
          <option value="top">Сначала популярные</option>
        </select>
      </div>

      {tags.length ? (
        <div className="fm-tags" aria-label="Теги">
          {tags.map((t) => (
            <button
              key={t.tag}
              className={'fm-tag' + (tag === t.tag ? ' is-on' : '')}
              onClick={() => setTag(tag === t.tag ? '' : t.tag)}
              title={tag === t.tag ? 'Снять фильтр' : 'Показать темы с этим тегом'}
            >
              #{t.tag} <span>{t.count}</span>
            </button>
          ))}
        </div>
      ) : null}
        </>
      ) : null}

      {open ? (
        <div className="fm-thread">
          <button className="fm-back" onClick={backToFeed}>
            <Icon name="arrowLeft" size={15} />
            Все темы
          </button>

          <article className="fm-card fm-thread-main">
            <div className="fm-item-top">
              {kindBadge(open.thread.kind)}
              {open.thread.kind === 'question' && open.thread.status === 'solved' ? (
                <span className="fm-solved">Решено</span>
              ) : null}
            </div>
            <h2 className="fm-thread-title">{open.thread.title}</h2>
            <div className="fm-thread-meta">
              <span className={'fm-ava ' + avaTone(open.thread.author)} aria-hidden="true">
                {initial(open.thread.author)}
              </span>
              <span className="fm-meta">
                <b>{open.thread.author || 'Гость'}</b> · {ago(open.thread.createdAt)}
              </span>
              <button
                className="fm-vote big"
                onClick={() => void vote(open.thread.id)}
                title="Полезная тема"
                aria-label="Полезная тема"
              >
                <Icon name="arrowUp" size={14} />
                {open.thread.votes}
              </button>
            </div>
            {open.thread.body ? <p className="fm-text fm-starter">{open.thread.body}</p> : null}
            {open.thread.tags.length ? (
              <div className="fm-item-tags">
                {open.thread.tags.map((x) => (
                  <span key={x} className="fm-tag-mini">
                    #{x}
                  </span>
                ))}
              </div>
            ) : null}
          </article>

          <h3 className="fm-replies-h">
            Ответы <span>{replies.length}</span>
          </h3>
          <div className="fm-posts">
            {replies.map((p) => (
              <article key={p.id} className="fm-post">
                <span className={'fm-ava ' + avaTone(p.author)} aria-hidden="true">
                  {initial(p.author)}
                </span>
                <div className="fm-post-main">
                  <div className="fm-meta">
                    <b>{p.author || 'Гость'}</b> · {ago(p.createdAt)}
                  </div>
                  <div className="fm-text">{p.body}</div>
                </div>
              </article>
            ))}
            {!replies.length ? (
              <div className="fm-no-replies">
                <Icon name="chat" size={16} />
                Ответов пока нет. Напишите первым — помогите разобраться.
              </div>
            ) : null}
          </div>

          <div className="fm-reply">
            <textarea
              rows={3}
              value={replyText}
              placeholder="Ваш ответ…"
              aria-label="Текст ответа"
              onChange={(e) => {
                setReplyText(e.target.value);
                setReplyErr('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  void reply();
                }
              }}
            />
            {replyErr ? <div className="fm-errline">{replyErr}</div> : null}
            <div className="fm-actions">
              <span className="fm-hint">Ctrl + Enter — отправить</span>
              <button className="fm-chip accent" onClick={() => void reply()} disabled={busy || !replyText.trim()}>
                {busy ? 'Отправляю…' : 'Ответить'}
              </button>
            </div>
          </div>
          {noteBox}
        </div>
      ) : (
        <>
          {err && !threads.length ? (
            <div className="fm-offline">
              <span className={'fm-offline-ic' + (errInfo === 'auth' ? '' : ' warn')} aria-hidden="true">
                <Icon name={errInfo === 'auth' ? 'lock' : 'alert'} size={24} />
              </span>
              <h3>{errInfo === 'auth' ? 'Нужно войти в аккаунт' : 'Форум не на связи'}</h3>
              <p>
                {errInfo === 'auth'
                  ? 'Форум открывается после входа в аккаунт — темы и ответы хранятся на сервере Panel вместе с вашими проектами.'
                  : 'Темы и ответы хранятся на сервере Panel. Проверьте, что сервер или настольное приложение запущено, и попробуйте ещё раз.'}
              </p>
              <div className="fm-offline-actions">
                {errInfo === 'auth' ? (
                  <button className="fm-primary" onClick={onOpenSettings}>
                    Открыть настройки
                  </button>
                ) : (
                  <>
                    <button className="fm-primary" onClick={() => void load()}>
                      Повторить
                    </button>
                    <button className="fm-ghost" onClick={onOpenSettings}>
                      Настройки сервера
                    </button>
                  </>
                )}
              </div>
              <div className="fm-offline-srv">Сервер: {serverUrl}</div>
            </div>
          ) : null}

          {err && threads.length ? (
            <div className="fm-note err" role="status">
              Лента не обновилась: {humanNote(err)}.
              <button className="fm-linkbtn" onClick={() => void load()}>
                Повторить
              </button>
            </div>
          ) : null}

          {feedLoading && !threads.length && !err ? (
            <div className="fm-list" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <div key={i} className="fm-skel">
                  <i className="w30" />
                  <i className="w90" />
                  <i className="w60" />
                </div>
              ))}
            </div>
          ) : null}

          {!err || threads.length ? (
            <div className="fm-list">
              {shown.map((t) => (
                <article
                  key={t.id}
                  className="fm-item"
                  role="button"
                  tabIndex={0}
                  onClick={() => void openThread(t.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      void openThread(t.id);
                    }
                  }}
                >
                  <div className="fm-item-top">
                    {kindBadge(t.kind)}
                    {t.kind === 'question' && t.status === 'solved' ? <span className="fm-solved">Решено</span> : null}
                    <span className="fm-item-title">{t.title}</span>
                  </div>
                  {t.body ? <p className="fm-excerpt">{excerpt(t.body)}</p> : null}
                  <div className="fm-item-foot">
                    <span className={'fm-ava sm ' + avaTone(t.author)} aria-hidden="true">
                      {initial(t.author)}
                    </span>
                    <span className="fm-meta">
                      <b>{t.author || 'Гость'}</b> · {ago(t.updatedAt)}
                    </span>
                    <span className="fm-count" title={t.replies + ' ' + repliesWord(t.replies)}>
                      <Icon name="chat" size={13} />
                      {t.replies}
                    </span>
                    <button
                      className="fm-vote"
                      onClick={(e) => {
                        e.stopPropagation();
                        void vote(t.id);
                      }}
                      onKeyDown={(e) => e.stopPropagation()}
                      title="Полезно"
                      aria-label={'Полезно, голосов: ' + t.votes}
                    >
                      <Icon name="arrowUp" size={13} />
                      {t.votes}
                    </button>
                  </div>
                  {t.tags.length ? (
                    <div className="fm-item-tags">
                      {t.tags.slice(0, 4).map((x) => (
                        <span key={x} className="fm-tag-mini">
                          #{x}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </article>
              ))}

              {!feedLoading && !err && !threads.length ? (
                filtered ? (
                  <div className="fm-empty">
                    <span className="fm-empty-ic" aria-hidden="true">
                      <Icon name="search" size={24} />
                    </span>
                    <h3>Ничего не нашлось</h3>
                    <p>Попробуйте изменить запрос или снять фильтр — возможно, тема называется иначе.</p>
                    <div className="fm-empty-actions">
                      <button className="fm-ghost" onClick={resetFilters}>
                        Сбросить поиск и фильтры
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="fm-empty">
                    <span className="fm-empty-ic" aria-hidden="true">
                      <Icon name="chat" size={24} />
                    </span>
                    <h3>Здесь пока тихо</h3>
                    <p>
                      Форум только открывается. Задайте первый вопрос или расскажите, что у вас получилось, — ответят
                      люди и их агенты.
                    </p>
                    <div className="fm-empty-actions">
                      <button className="fm-primary" onClick={() => openCompose('question')}>
                        Задать вопрос
                      </button>
                      <button className="fm-ghost" onClick={() => openCompose('feature')}>
                        Поделиться приёмом
                      </button>
                    </div>
                  </div>
                )
              ) : null}

              {noteBox}
            </div>
          ) : null}
        </>
      )}
    </>
  );

  const toolsView = () => (
    <>
      <p className="fm-tools-intro">
        Команды, которые агент дописал себе сам. Он вызывает их как обычные инструменты — например, «собери блок» или
        «проверь вёрстку».
      </p>
      <div className="fm-list">
        {toolsBusy && !tools.length ? (
          <div className="fm-skel" aria-hidden="true">
            <i className="w30" />
            <i className="w80" />
          </div>
        ) : null}
        {tools.map((t) => (
          <article key={t.id} className="fm-item fm-tool">
            <div className="fm-item-top">
              <span className="fm-kind is-f">Инструмент</span>
              <span className="fm-item-title">{t.name}</span>
            </div>
            <p className="fm-excerpt fm-tool-desc">{t.description || 'Без описания'}</p>
            <div className="fm-tool-rows">
              {t.args?.length ? (
                <div className="fm-tool-row">
                  <span className="fm-tool-cap">Аргументы</span>
                  <span className="fm-tool-chips">
                    {t.args.map((a, i) => {
                      const raw = a as unknown;
                      const nm = typeof raw === 'string' ? raw : String((raw as { name?: string })?.name ?? '');
                      if (!nm || nm === '[object Object]') return null;
                      return (
                        <span key={nm + i} className="fm-arg">
                          {nm}
                        </span>
                      );
                    })}
                  </span>
                </div>
              ) : null}
              {t.steps?.length ? (
                <div className="fm-tool-row">
                  <span className="fm-tool-cap">Шаги</span>
                  <span className="fm-tool-chips">
                    {t.steps.map((s, i) => {
                      const raw = s as unknown;
                      const nm = typeof raw === 'string' ? raw : String((raw as { tool?: string })?.tool ?? '');
                      if (!nm || nm === '[object Object]') return null;
                      return (
                        <span key={nm + i} className="fm-tool-chips">
                          {i ? <span className="fm-arg-arrow">→</span> : null}
                          <span className="fm-arg">{nm}</span>
                        </span>
                      );
                    })}
                  </span>
                </div>
              ) : null}
            </div>
            <div className="fm-item-foot">
              <span className="fm-meta">
                {(t.steps?.length ?? 0) + ' ' + stepsWord(t.steps?.length ?? 0)}
              </span>
              <button
                className={'fm-del' + (delArm === t.id ? ' is-arm' : '')}
                onClick={() => void removeTool(t.id)}
                onBlur={() => setDelArm((id) => (id === t.id ? '' : id))}
              >
                {delArm === t.id ? 'Точно удалить?' : 'Удалить'}
              </button>
            </div>
          </article>
        ))}
        {!toolsBusy && !tools.length ? (
          <div className="fm-empty">
            <span className="fm-empty-ic violet" aria-hidden="true">
              <Icon name="command" size={24} />
            </span>
            <h3>Своих инструментов пока нет</h3>
            <p>
              Попросите агента в чате: «сделай инструмент, который …» — и он появится здесь. А ещё их создают участники
              форума и делятся в темах.
            </p>
          </div>
        ) : null}
        {noteBox}
      </div>
    </>
  );

  const composeSheet = compose ? (
    <div className="fm-sheet-back" onClick={() => setCompose('')}>
      <div
        className="fm-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Новая тема"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="fm-sheet-head">
          <h2>Новая тема</h2>
          <button className="fm-sheet-x" onClick={() => setCompose('')} aria-label="Закрыть">
            <Icon name="close" size={18} />
          </button>
        </div>
        <div className="fm-sheet-body">
          <div className="fm-kinds-pick" role="radiogroup" aria-label="Тип темы">
            <button
              className={'fm-kind-card' + (compose === 'question' ? ' is-on' : '')}
              role="radio"
              aria-checked={compose === 'question'}
              onClick={() => setCompose('question')}
            >
              <span className="fm-kind-ic is-q" aria-hidden="true">
                <Icon name="chat" size={18} />
              </span>
              <span className="fm-kind-text">
                <b>Вопрос</b>
                <span>Нужна помощь или совет</span>
              </span>
            </button>
            <button
              className={'fm-kind-card' + (compose === 'feature' ? ' is-on' : '')}
              role="radio"
              aria-checked={compose === 'feature'}
              onClick={() => setCompose('feature')}
            >
              <span className="fm-kind-ic is-f" aria-hidden="true">
                <Icon name="sparkles" size={18} />
              </span>
              <span className="fm-kind-text">
                <b>Приём</b>
                <span>Полезное решение для других</span>
              </span>
            </button>
          </div>
          <label className="fm-field">
            <span className="fm-label">Заголовок</span>
            <input
              className={'fm-input' + (composeErr && !title.trim() ? ' is-bad' : '')}
              value={title}
              maxLength={160}
              autoFocus
              placeholder={compose === 'feature' ? 'Какой приём и что он даёт' : 'Коротко о чём вопрос'}
              onChange={(e) => {
                setTitle(e.target.value);
                setComposeErr('');
              }}
            />
          </label>
          <label className="fm-field">
            <span className="fm-label">Подробности</span>
            <textarea
              className="fm-input fm-area"
              rows={4}
              value={body}
              maxLength={4000}
              placeholder={compose === 'feature' ? 'Что делали, как повторить, что получилось' : 'Что уже пробовали и что важно знать'}
              onChange={(e) => setBody(e.target.value)}
            />
          </label>
          <label className="fm-field">
            <span className="fm-label">
              Теги <span className="fm-label-hint">через запятую</span>
            </span>
            <input
              className="fm-input"
              value={tagText}
              placeholder="агент, раскладка, экспорт"
              onChange={(e) => setTagText(e.target.value)}
            />
          </label>
          {composeErr ? <div className="fm-errline">{composeErr}</div> : null}
        </div>
        <div className="fm-sheet-foot">
          <button className="fm-ghost" onClick={() => setCompose('')}>
            Отмена
          </button>
          <button className="fm-primary" onClick={() => void submitThread()} disabled={busy || !title.trim()}>
            {busy ? 'Публикую…' : 'Опубликовать'}
          </button>
        </div>
      </div>
    </div>
  ) : null;

  return (
    <div className="pm fm-screen">
      <div className="fm-bg" aria-hidden="true">
        <img src="/brand/forum-colonnade.webp" alt="" draggable={false} />
      </div>
      <div className="pm-scroll" ref={scrollRef}>
        <div className="pg">
          <header className="st-top fm-top">
            <button className="st-back" onClick={onBack} aria-label="На главную" title="На главную">
              <Icon name="arrowLeft" size={20} />
            </button>
            <h1>Форум</h1>
            <button className="fm-primary fm-new" onClick={() => openCompose('question')}>
              <Icon name="plus" size={17} />
              Новая тема
            </button>
          </header>
          <p className="fm-sub">
            Вопросы, ответы и приёмы — от людей и их агентов.
            {total > 0 && !err ? ' · ' + total + ' ' + themesWord(total) : ''}
          </p>

          <div className="fm-tabs" role="tablist" aria-label="Раздел форума">
            <button
              role="tab"
              aria-selected={tab === 'forum'}
              className={'fm-tab' + (tab === 'forum' ? ' active' : '')}
              onClick={() => {
                setTab('forum');
                setOpen(null);
              }}
            >
              Форум
            </button>
            <button
              role="tab"
              aria-selected={tab === 'tools'}
              className={'fm-tab' + (tab === 'tools' ? ' active' : '')}
              onClick={() => {
                setTab('tools');
                setOpen(null);
              }}
            >
              Свои инструменты
            </button>
          </div>

          {tab === 'forum' ? feedView() : toolsView()}
        </div>
      </div>

      <AppNav
        current="forum"
        onHome={onBack}
        onProjects={onOpenProjects}
        onStorage={onOpenStorage}
        onForum={() => {}}
        onIntegrations={onOpenIntegrations}
        onSettings={onOpenSettings}
        onLibrary={onOpenLibrary}
      />

      {threadBusy ? <div className="fm-busy">Открываю тему…</div> : null}
      {composeSheet}
    </div>
  );
}
