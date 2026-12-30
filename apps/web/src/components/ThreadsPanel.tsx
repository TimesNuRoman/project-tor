import { useEffect, useState } from 'react';
import {
  THREADS_MAX_TEXT,
  threadsAccountLabel,
  threadsDisconnect,
  threadsProfile,
  threadsPublish,
  threadsRefresh,
  threadsStatus,
  threadsTokenLeft,
  type ThreadsAccount,
  type ThreadsProfile
} from '../lib/threadsMeta';

type Note = { ok: boolean; text: string } | null;

/**
 * Интеграции → Threads (Meta). Вход идёт на сайте projecttor.sparkfly.org,
 * токен живёт в Cloudflare KV; сюда приходят только профиль и публикации.
 */
export default function ThreadsPanel({ onSummary }: { onSummary?: (text: string) => void }) {
  const [state, setState] = useState<'loading' | 'ready' | 'off'>('loading');
  const [loadError, setLoadError] = useState('');
  const [accounts, setAccounts] = useState<ThreadsAccount[]>([]);
  const [startUrl, setStartUrl] = useState('https://projecttor.sparkfly.org/api/threads/start');

  // Выбранный аккаунт: id пользователя или пусто — первый подключённый.
  const [user, setUser] = useState('');
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState<Note>(null);

  // Профиль и последние публикации.
  const [prof, setProf] = useState<ThreadsProfile | null>(null);

  // Пост: текст, картинка или видео по ссылке, ответ на пост.
  const [text, setText] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [replyTo, setReplyTo] = useState('');
  const [pub, setPub] = useState<{ ok: boolean; text: string; permalink?: string } | null>(null);
  const [pendingOff, setPendingOff] = useState<string | null>(null);
  // Публикация уходит в настоящий аккаунт — просим подтверждение.
  const [pendingPub, setPendingPub] = useState(false);

  function applyAccounts(list: ThreadsAccount[]) {
    setAccounts(list);
    setUser((u) => (u && list.some((a) => a.user_id === u) ? u : ''));
    if (onSummary) {
      const a = list[0];
      onSummary(
        list.length
          ? threadsAccountLabel(a) + (list.length > 1 ? ' и ещё ' + (list.length - 1) : '') + ' · подключён'
          : 'не подключён — войди через Threads'
      );
    }
  }

  async function load() {
    setState('loading');
    setLoadError('');
    try {
      const st = await threadsStatus();
      applyAccounts(st.accounts || []);
      if (st.startUrl) setStartUrl(st.startUrl);
      setState('ready');
      if (st.error) setNote({ ok: false, text: st.error });
    } catch (err) {
      setLoadError((err as Error)?.message ?? 'не удалось проверить Threads');
      setState('off');
      if (onSummary) onSummary('нужен сервер Project Tor');
    }
  }

  async function openProfile(account?: string) {
    setBusy('profile');
    setNote(null);
    try {
      const p = await threadsProfile(account || user || undefined);
      setProf(p);
      if (!p.connected) {
        setNote({ ok: false, text: p.error || 'Нет подключённого аккаунта Threads — войди заново' });
      } else if (p.error) {
        setNote({ ok: false, text: p.error });
      }
    } catch (err) {
      setNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось загрузить профиль Threads' });
    } finally {
      setBusy('');
    }
  }

  async function refreshToken(account?: string) {
    setBusy('refresh');
    setNote(null);
    try {
      const r = await threadsRefresh(account || user || undefined);
      if (r.accounts) applyAccounts(r.accounts);
      setNote(
        r.ok
          ? { ok: true, text: 'Токен продлён — теперь он живёт ещё ~60 дней' }
          : { ok: false, text: r.error || 'Не удалось продлить токен' }
      );
    } catch (err) {
      setNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось продлить токен' });
    } finally {
      setBusy('');
    }
  }

  async function disconnect(account: string) {
    setBusy('off');
    setNote(null);
    try {
      const r = await threadsDisconnect(account);
      if (r.accounts) applyAccounts(r.accounts);
      if (!r.ok) {
        setNote({ ok: false, text: r.error || 'Не удалось отключить аккаунт' });
        return;
      }
      setProf(null);
      setNote({ ok: true, text: 'Аккаунт отключён — токен удалён из хранилища' });
    } catch (err) {
      setNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось отключить аккаунт' });
    } finally {
      setBusy('');
      setPendingOff(null);
    }
  }

  async function publish() {
    if (busy) return;
    setBusy('publish');
    setNote(null);
    setPub(null);
    try {
      const r = await threadsPublish({
        text: text.trim(),
        user: user || undefined,
        imageUrl: imageUrl.trim() || undefined,
        videoUrl: videoUrl.trim() || undefined,
        replyTo: replyTo.trim() || undefined
      });
      if (!r.ok) {
        setNote({ ok: false, text: r.error || 'Threads не принял пост' });
        return;
      }
      setPub({ ok: true, text: 'Пост опубликован', permalink: r.permalink });
      setText('');
      setImageUrl('');
      setVideoUrl('');
      setReplyTo('');
      void openProfile();
    } catch (err) {
      setNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось опубликовать пост' });
    } finally {
      setBusy('');
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Когда аккаунт появился (после входа в браузере) — сразу показываем профиль.
  useEffect(() => {
    if (state === 'ready' && accounts.length && !prof && !busy) void openProfile(accounts[0].user_id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, accounts.length]);

  const active = accounts.find((a) => a.user_id === user) || accounts[0] || null;
  const left = text.trim().length;

  if (state === 'loading' && !accounts.length) {
    return (
      <div data-threads="page">
        <section className="st-card">
          <p className="st-note">Проверяем подключение к Threads…</p>
        </section>
      </div>
    );
  }

  if (state === 'off') {
    return (
      <div data-threads="page">
        <section className="st-card" data-threads="offline">
          <p className="st-note">
            Threads настраивается на личном сервере Project Tor. Сервер сейчас не отвечает
            {loadError ? ': ' + loadError : ''}. Открой приложение на компьютере и проверь снова.
          </p>
          <div className="st-row" style={{ marginTop: 10 }}>
            <button className="st-btn ghost" data-threads="reload" onClick={() => void load()}>
              Проверить снова
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div data-threads="page">
      {accounts.length === 0 ? (
        <section className="st-card" data-threads="setup">
          <p className="st-note">
            Threads не подключён. Войди в аккаунт Threads — после входа агент и мини-чат смогут смотреть профиль и последние
            публикации, публиковать посты (текст, картинка или видео по ссылке) и отвечать на посты. Токен живёт в
            облачном хранилище сайта и в приложение не попадает.
          </p>
          <ol className="st-steps">
            <li>
              Открой{' '}
              <a className="st-link" href={startUrl} target="_blank" rel="noreferrer" data-threads="start-link">
                страницу входа в Threads
              </a>{' '}
              — она попросит разрешения и вернёт тебя на сайт Project Tor.
            </li>
            <li>После входа нажми «Проверить снова» — аккаунт появится в списке.</li>
          </ol>
          <div className="st-row" style={{ marginTop: 10 }}>
            <a className="st-btn" href={startUrl} target="_blank" rel="noreferrer" data-threads="start">
              Войти через Threads
            </a>
            <button className="st-btn ghost" data-threads="reload" disabled={busy === 'profile'} onClick={() => void load()}>
              Проверить снова
            </button>
          </div>
          {note ? (
            <p className={'st-note ' + (note.ok ? 'gh-ok' : 'gh-err')} data-threads="note">
              {note.text}
            </p>
          ) : null}
        </section>
      ) : (
        <>
          <section className="st-card" data-threads="connected">
            {accounts.length > 1 ? (
              <div className="st-row" style={{ marginBottom: 10 }}>
                {accounts.map((a) => (
                  <button
                    key={a.user_id}
                    className={'st-btn ' + (a.user_id === active?.user_id ? '' : 'ghost')}
                    data-threads="account"
                    onClick={() => {
                      setUser(a.user_id);
                      setProf(null);
                      void openProfile(a.user_id);
                    }}
                  >
                    {threadsAccountLabel(a)}
                  </button>
                ))}
              </div>
            ) : null}
            <div className="st-row-between">
              <span className="st-row" style={{ gap: 12, minWidth: 0 }}>
                {(active?.picture || prof?.profile?.picture) ? (
                  <img className="gh-avatar" src={active?.picture || prof?.profile?.picture || ''} alt="" />
                ) : null}
                <span style={{ minWidth: 0 }}>
                  <span className="gh-login" data-threads="username" style={{ display: 'block' }}>
                    {threadsAccountLabel(active)}
                  </span>
                  {active?.name ? (
                    <span className="st-note" data-threads="name" style={{ display: 'block' }}>
                      {active.name}
                    </span>
                  ) : null}
                </span>
              </span>
              <span className={'st-badge' + (active?.expired ? '' : ' is-on')} data-threads="token">
                {active?.expired ? 'токен истёк' : 'подключён'}
              </span>
            </div>
            <p className="st-note" style={{ marginTop: 8 }} data-threads="summary">
              {threadsTokenLeft(active) || 'Срок токена неизвестен'}
              {active?.obtained_at
                ? ' · вход ' + new Date(active.obtained_at).toLocaleDateString('ru-RU')
                : ''}
              {accounts.length > 1 ? ' · аккаунтов: ' + accounts.length : ''}
            </p>
            <p className="st-note" style={{ marginTop: 6 }}>
              Агент и мини-чат умеют: смотреть профиль и последние публикации, публиковать посты текстом, с картинкой или
              видео по ссылке, отвечать на пост и продлевать доступ. Токен хранится на сервере сайта и не попадает в
              запросы к ИИ.
            </p>
            <div className="st-row" style={{ marginTop: 12 }}>
              <button
                className="st-btn ghost"
                data-threads="profile"
                disabled={busy === 'profile'}
                onClick={() => void openProfile()}
              >
                {busy === 'profile' ? 'Загружаем…' : 'Обновить профиль'}
              </button>
              <button
                className="st-btn ghost"
                data-threads="refresh"
                disabled={busy === 'refresh'}
                onClick={() => void refreshToken()}
              >
                {busy === 'refresh' ? 'Продлеваем…' : 'Продлить доступ'}
              </button>
              {pendingOff === (active?.user_id ?? '') ? (
                <>
                  <button
                    className="st-btn st-btn-danger-fill"
                    data-threads="disconnect-yes"
                    disabled={busy === 'off'}
                    onClick={() => void disconnect(active!.user_id)}
                  >
                    Точно отключить
                  </button>
                  <button className="st-btn ghost" onClick={() => setPendingOff(null)}>
                    Отмена
                  </button>
                </>
              ) : (
                <button
                  className="st-btn ghost st-btn-danger"
                  data-threads="disconnect"
                  disabled={busy === 'off'}
                  onClick={() => setPendingOff(active?.user_id ?? '')}
                >
                  Отключить
                </button>
              )}
            </div>
            {note ? (
              <p className={'st-note ' + (note.ok ? 'gh-ok' : 'gh-err')} data-threads="note">
                {note.text}
              </p>
            ) : null}
          </section>

          <section className="st-card" data-threads="compose">
            <div className="st-row-between">
              <span className="st-label">Новый пост</span>
              <span className={'st-badge' + (left > THREADS_MAX_TEXT ? '' : ' is-on')} data-threads="count">
                {left} / {THREADS_MAX_TEXT}
              </span>
            </div>
            <textarea
              className="st-input threads-text"
              data-threads="text"
              rows={4}
              placeholder="О чём написать в Threads…"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <div className="st-row">
              <input
                className="st-input"
                data-threads="image"
                placeholder="Ссылка на картинку (необязательно)"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
              />
            </div>
            <div className="st-row">
              <input
                className="st-input"
                data-threads="video"
                placeholder="Ссылка на видео (необязательно)"
                value={videoUrl}
                onChange={(e) => setVideoUrl(e.target.value)}
              />
            </div>
            <div className="st-row">
              <input
                className="st-input"
                data-threads="reply"
                placeholder="Ответить на пост — id поста (необязательно)"
                value={replyTo}
                onChange={(e) => setReplyTo(e.target.value)}
              />
            </div>
            <div className="st-row" style={{ marginTop: 10 }}>
              {pendingPub ? (
                <>
                  <button
                    className="st-btn"
                    data-threads="publish-yes"
                    disabled={busy === 'publish'}
                    onClick={() => {
                      setPendingPub(false);
                      void publish();
                    }}
                  >
                    {busy === 'publish' ? 'Публикуем…' : 'Да, опубликовать'}
                  </button>
                  <button
                    className="st-btn ghost"
                    data-threads="publish-cancel"
                    disabled={busy === 'publish'}
                    onClick={() => setPendingPub(false)}
                  >
                    Отмена
                  </button>
                  <span className="st-note" style={{ marginLeft: 4 }}>
                    Пост уйдёт в {threadsAccountLabel(active)} — это настоящая публикация.
                  </span>
                </>
              ) : (
                <>
                  <button
                    className="st-btn"
                    data-threads="publish"
                    disabled={
                      busy === 'publish' ||
                      left > THREADS_MAX_TEXT ||
                      (!text.trim() && !imageUrl.trim() && !videoUrl.trim())
                    }
                    onClick={() => setPendingPub(true)}
                  >
                    Опубликовать
                  </button>
                  <button
                    className="st-btn ghost"
                    data-threads="clear"
                    disabled={busy === 'publish'}
                    onClick={() => {
                      setText('');
                      setImageUrl('');
                      setVideoUrl('');
                      setReplyTo('');
                      setPub(null);
                      setPendingPub(false);
                    }}
                  >
                    Очистить
                  </button>
                </>
              )}
            </div>
            {pub ? (
              <p className="st-note gh-ok" data-threads="published">
                {pub.text}
                {pub.permalink ? (
                  <>
                    {' · '}
                    <a className="st-link" href={pub.permalink} target="_blank" rel="noreferrer">
                      открыть пост
                    </a>
                  </>
                ) : null}
              </p>
            ) : null}
          </section>

          <section className="st-card" data-threads="recent">
            <div className="st-row-between">
              <span className="st-label">Последние публикации</span>
              <span className="st-badge" data-threads="recent-count">
                {prof?.recent?.length ?? 0}
              </span>
            </div>
            {!prof ? (
              <p className="st-note">Загружаем профиль…</p>
            ) : prof.recent && prof.recent.length ? (
              <div className="threads-list">
                {prof.recent.map((p) => (
                  <article key={p.id} className="threads-item" data-threads="post">
                    <p className="threads-item-text">{p.text || '(без текста)'}</p>
                    <div className="threads-item-meta">
                      {p.timestamp ? <span>{new Date(p.timestamp).toLocaleDateString('ru-RU')}</span> : null}
                      {p.likes !== null && p.likes !== undefined ? <span>♥ {p.likes}</span> : null}
                      {p.replies !== null && p.replies !== undefined ? <span>↩ {p.replies}</span> : null}
                      {p.permalink ? (
                        <a className="st-link" href={p.permalink} target="_blank" rel="noreferrer">
                          открыть
                        </a>
                      ) : null}
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <p className="st-note" data-threads="recent-empty">
                Публикаций пока нет — или профиль ещё не загружен.
              </p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
