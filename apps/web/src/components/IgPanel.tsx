import { useEffect, useState } from 'react';
import {
  IG_MAX_CAPTION,
  IG_MAX_CAROUSEL,
  igAccountLabel,
  igDisconnect,
  igProfile,
  igPublish,
  igRefresh,
  igStatus,
  igTokenLeft,
  type IgAccount,
  type IgProfile
} from '../lib/igMeta';
import IgMessages from './IgMessages';
import IgComments from './IgComments';
import { igSetWatch, igWatchStatus, type IgWatchState } from '../lib/igMessages';

type Note = { ok: boolean; text: string } | null;

/**
 * Интеграции → Instagram. Отдельного входа нет: используется токен Meta,
 * выданный при входе через Facebook (он лежит в Cloudflare KV). Сюда приходят
 * только профиль и публикации; наружу токен не отдаётся.
 */
export default function IgPanel({ onSummary }: { onSummary?: (text: string) => void }) {
  const [state, setState] = useState<'loading' | 'ready' | 'off'>('loading');
  const [loadError, setLoadError] = useState('');
  const [accounts, setAccounts] = useState<IgAccount[]>([]);
  const [startUrl, setStartUrl] = useState('https://projecttor.sparkfly.org/api/meta/start');

  const [busy, setBusy] = useState('');
  const [note, setNote] = useState<Note>(null);
  const [prof, setProf] = useState<IgProfile | null>(null);

  // Пост: подпись, ссылка на картинку, карусель (по ссылке на строку).
  const [caption, setCaption] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [carouselText, setCarouselText] = useState('');
  const [pub, setPub] = useState<{ ok: boolean; text: string; permalink?: string } | null>(null);
  const [pendingPub, setPendingPub] = useState(false);
  const [pendingOff, setPendingOff] = useState(false);
  const [watch, setWatch] = useState<IgWatchState | null>(null);
  const [watchBusy, setWatchBusy] = useState(false);

  function applyAccounts(list: IgAccount[]) {
    setAccounts(list);
    if (onSummary) {
      const a = list[0];
      onSummary(
        list.length
          ? igAccountLabel(a) + (a.followers ? ' · ' + a.followers + ' подписчиков' : '') + ' · подключён'
          : 'не подключён — войди через Facebook'
      );
    }
  }

  async function load() {
    setState('loading');
    setLoadError('');
    try {
      const st = await igStatus();
      applyAccounts(st.accounts || []);
      if (st.startUrl) setStartUrl(st.startUrl);
      setState('ready');
      if (st.error) setNote({ ok: false, text: st.error });
    } catch (err) {
      setLoadError((err as Error)?.message ?? 'не удалось проверить Instagram');
      setState('off');
      if (onSummary) onSummary('нужен сервер Project Tor');
    }
  }

  async function toggleWatch(patch: { notify?: boolean; autoReply?: boolean }) {
    if (watchBusy) return;
    setWatchBusy(true);
    try {
      const w = await igSetWatch(patch);
      setWatch(w);
    } catch (err) {
      setNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось сохранить настройку' });
    } finally {
      setWatchBusy(false);
    }
  }

  async function openProfile() {
    setBusy('profile');
    setNote(null);
    try {
      const p = await igProfile();
      setProf(p);
      if (!p.connected) setNote({ ok: false, text: p.error || 'Instagram не подключён — войди через Facebook' });
      else if (p.error) setNote({ ok: false, text: p.error });
    } catch (err) {
      setNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось загрузить профиль Instagram' });
    } finally {
      setBusy('');
    }
  }

  async function refreshToken() {
    setBusy('refresh');
    setNote(null);
    try {
      const r = await igRefresh();
      if (r.accounts) applyAccounts(r.accounts);
      setNote(
        r.ok
          ? { ok: true, text: 'Токен продлён' + (r.days ? ' — теперь он живёт ещё ~' + r.days + ' дн.' : '') }
          : { ok: false, text: r.error || 'Не удалось продлить токен' }
      );
    } catch (err) {
      setNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось продлить токен' });
    } finally {
      setBusy('');
    }
  }

  async function disconnect() {
    setBusy('off');
    setNote(null);
    try {
      const r = await igDisconnect();
      if (r.accounts) applyAccounts(r.accounts);
      if (!r.ok) {
        setNote({ ok: false, text: r.error || 'Не удалось отключить Instagram' });
        return;
      }
      setProf(null);
      setNote({ ok: true, text: r.note || 'Instagram отключён — токен Meta удалён из хранилища' });
    } catch (err) {
      setNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось отключить Instagram' });
    } finally {
      setBusy('');
      setPendingOff(false);
    }
  }

  const carousel = carouselText
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);

  async function publish() {
    if (busy) return;
    setBusy('publish');
    setNote(null);
    setPub(null);
    try {
      const r = await igPublish({
        caption: caption.trim(),
        imageUrl: carousel.length ? undefined : imageUrl.trim() || undefined,
        carousel: carousel.length ? carousel : undefined
      });
      if (!r.ok) {
        setNote({ ok: false, text: r.error || 'Instagram не принял пост' });
        return;
      }
      setPub({ ok: true, text: 'Пост опубликован', permalink: r.permalink });
      setCaption('');
      setImageUrl('');
      setCarouselText('');
      void openProfile();
    } catch (err) {
      setNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось опубликовать пост' });
    } finally {
      setBusy('');
    }
  }

  useEffect(() => {
    void load();
    void igWatchStatus()
      .then((w) => setWatch(w))
      .catch(() => setWatch({ ok: true, notify: true, autoReply: true, watching: false }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (state === 'ready' && accounts.length && !prof && !busy) void openProfile();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, accounts.length]);

  const active = accounts[0] || null;
  const left = caption.trim().length;
  const tooMany = carousel.length > IG_MAX_CAROUSEL;
  const canPublish = !busy && left <= IG_MAX_CAPTION && !tooMany && (!!imageUrl.trim() || carousel.length > 0);

  if (state === 'loading' && !accounts.length) {
    return (
      <div data-ig="page">
        <section className="st-card">
          <p className="st-note">Проверяем подключение к Instagram…</p>
        </section>
      </div>
    );
  }

  if (state === 'off') {
    return (
      <div data-ig="page">
        <section className="st-card" data-ig="offline">
          <p className="st-note">
            Instagram настраивается на личном сервере Project Tor. Сервер сейчас не отвечает
            {loadError ? ': ' + loadError : ''}. Открой приложение на компьютере и проверь снова.
          </p>
          <div className="st-row" style={{ marginTop: 10 }}>
            <button className="st-btn ghost" data-ig="reload" onClick={() => void load()}>
              Проверить снова
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div data-ig="page">
      {accounts.length === 0 ? (
        <section className="st-card" data-ig="setup">
          <p className="st-note">
            Instagram не подключён. Отдельного входа у Instagram нет — используется доступ Meta, который выдаётся при
            входе через Facebook (те же права: просмотр профиля и публикация). После входа агент и мини-чат смогут
            смотреть профиль и последние публикации, публиковать посты с картинкой или каруселью. Токен живёт в
            облачном хранилище сайта и в приложение не попадает.
          </p>
          <ol className="st-steps">
            <li>
              Открой{' '}
              <a className="st-link" href={startUrl} target="_blank" rel="noreferrer" data-ig="start-link">
                страницу входа через Facebook
              </a>{' '}
              — она попросит разрешения и вернёт тебя на сайт Project Tor.
            </li>
            <li>После входа нажми «Проверить снова» — аккаунт Instagram появится в списке.</li>
          </ol>
          <div className="st-row" style={{ marginTop: 10 }}>
            <a className="st-btn" href={startUrl} target="_blank" rel="noreferrer" data-ig="start">
              Войти через Facebook
            </a>
            <button className="st-btn ghost" data-ig="reload" disabled={busy === 'profile'} onClick={() => void load()}>
              Проверить снова
            </button>
          </div>
          {note ? (
            <p className={'st-note ' + (note.ok ? 'gh-ok' : 'gh-err')} data-ig="note">
              {note.text}
            </p>
          ) : null}
        </section>
      ) : (
        <>
          <section className="st-card" data-ig="connected">
            <div className="st-row-between">
              <span className="st-row" style={{ gap: 12, minWidth: 0 }}>
                {active?.picture || prof?.profile?.picture ? (
                  <img className="gh-avatar" src={active?.picture || prof?.profile?.picture || ''} alt="" />
                ) : null}
                <span style={{ minWidth: 0 }}>
                  <span className="gh-login" data-ig="username" style={{ display: 'block' }}>
                    {igAccountLabel(active)}
                  </span>
                  {active?.name ? (
                    <span className="st-note" data-ig="name" style={{ display: 'block' }}>
                      {active.name}
                    </span>
                  ) : null}
                </span>
              </span>
              <span className={'st-badge' + (active?.expired ? '' : ' is-on')} data-ig="token">
                {active?.expired ? 'токен истёк' : 'подключён'}
              </span>
            </div>
            <p className="st-note" style={{ marginTop: 8 }} data-ig="summary">
              {igTokenLeft(active) || 'Срок токена неизвестен'}
              {active?.followers ? ' · подписчиков: ' + active.followers : ''}
              {active?.media_count ? ' · публикаций: ' + active.media_count : ''}
              {active?.page?.name ? ' · страница: ' + active.page.name : ''}
            </p>
            <p className="st-note" style={{ marginTop: 6 }}>
              Агент и мини-чат умеют: смотреть профиль и последние публикации, публиковать посты с картинкой или
              каруселью по ссылке, читать переписку и отвечать в личные сообщения, читать комментарии к постам и отвечать
              на них, продлевать доступ. Токен хранится на сервере сайта и не попадает в запросы к ИИ.
            </p>
            <div data-ig="watch" style={{ marginTop: 10 }}>
              <button
                type="button"
                className="st-toggle"
                role="switch"
                data-ig="watch-notify"
                aria-checked={watch?.notify !== false}
                disabled={watchBusy || !watch}
                onClick={() => void toggleWatch({ notify: !(watch?.notify !== false) })}
              >
                <span className="st-toggle-text">
                  <span className="st-toggle-title">Уведомления о новых сообщениях</span>
                  <span className="st-toggle-sub">
                    Когда в Instagram пишут в личные, приходит уведомление в окне и в браузере; кнопка «Ответить» в
                    карточке подставит запрос агенту, и он ответит в переписке через инструмент instagram.
                  </span>
                </span>
                <span className="st-toggle-knob" />
              </button>
              <button
                type="button"
                className="st-toggle"
                role="switch"
                data-ig="watch-auto-reply"
                aria-checked={watch?.autoReply !== false}
                disabled={watchBusy || !watch}
                onClick={() => void toggleWatch({ autoReply: !(watch?.autoReply !== false) })}
              >
                <span className="st-toggle-text">
                  <span className="st-toggle-title">Агент отвечает сам</span>
                  <span className="st-toggle-sub">
                    Входящие в личные сообщения агент видит сразу и сам отвечает от твоего имени — в твоей манере, по
                    контексту переписки. Несколько сообщений подряд приходят одной пачкой: агент сам решает, на что
                    отвечать. Включено по умолчанию. Instagram доставляет ответ только в течение 24 часов с сообщения
                    человека.
                  </span>
                </span>
                <span className="st-toggle-knob" />
              </button>
              <p className="st-note" data-ig="watch-hint">
                Сервер следит за диалогами Instagram и отдаёт входящие, пока открыто окно Project Tor (в приложении — и
                когда оно свёрнуто в трей); если открыто два окна, на сообщение ответит только одно. Агент также может
                сам проверить диалоги действием chats инструмента instagram.
              </p>
            </div>
            <div className="st-row" style={{ marginTop: 12 }}>
              <button
                className="st-btn ghost"
                data-ig="profile"
                disabled={busy === 'profile'}
                onClick={() => void openProfile()}
              >
                {busy === 'profile' ? 'Загружаем…' : 'Обновить профиль'}
              </button>
              <button
                className="st-btn ghost"
                data-ig="refresh"
                disabled={busy === 'refresh'}
                onClick={() => void refreshToken()}
              >
                {busy === 'refresh' ? 'Продлеваем…' : 'Продлить доступ'}
              </button>
              {pendingOff ? (
                <>
                  <button
                    className="st-btn st-btn-danger-fill"
                    data-ig="disconnect-yes"
                    disabled={busy === 'off'}
                    onClick={() => void disconnect()}
                  >
                    Точно отключить
                  </button>
                  <button className="st-btn ghost" onClick={() => setPendingOff(false)}>
                    Отмена
                  </button>
                </>
              ) : (
                <button
                  className="st-btn ghost st-btn-danger"
                  data-ig="disconnect"
                  disabled={busy === 'off'}
                  onClick={() => setPendingOff(true)}
                >
                  Отключить
                </button>
              )}
            </div>
            {pendingOff ? (
              <p className="st-note" style={{ marginTop: 8 }}>
                Токен Meta общий: отключение снимет доступ и к Instagram, и к страницам Meta.
              </p>
            ) : null}
            {note ? (
              <p className={'st-note ' + (note.ok ? 'gh-ok' : 'gh-err')} data-ig="note">
                {note.text}
              </p>
            ) : null}
          </section>

          <section className="st-card" data-ig="compose">
            <div className="st-row-between">
              <span className="st-label">Новый пост</span>
              <span className={'st-badge' + (left > IG_MAX_CAPTION ? '' : ' is-on')} data-ig="count">
                {left} / {IG_MAX_CAPTION}
              </span>
            </div>
            <textarea
              className="st-input threads-text"
              data-ig="caption"
              rows={4}
              placeholder="Подпись к посту в Instagram…"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
            />
            <div className="st-row">
              <input
                className="st-input"
                data-ig="image"
                placeholder="Ссылка на картинку (обязательно, если без карусели)"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
              />
            </div>
            <textarea
              className="st-input threads-text"
              data-ig="carousel"
              rows={2}
              placeholder={'Или карусель: по одной ссылке на строку (до ' + IG_MAX_CAROUSEL + ' картинок)'}
              value={carouselText}
              onChange={(e) => setCarouselText(e.target.value)}
            />
            <p className="st-note" style={{ marginTop: 6 }}>
              Instagram принимает только картинки по публичной ссылке (JPG/PNG). Карусель — до {IG_MAX_CAROUSEL} штук.
            </p>
            <div className="st-row" style={{ marginTop: 10 }}>
              {pendingPub ? (
                <>
                  <button
                    className="st-btn"
                    data-ig="publish-yes"
                    disabled={busy === 'publish' || !canPublish}
                    onClick={() => {
                      setPendingPub(false);
                      void publish();
                    }}
                  >
                    {busy === 'publish' ? 'Публикуем…' : 'Да, опубликовать'}
                  </button>
                  <button
                    className="st-btn ghost"
                    data-ig="publish-cancel"
                    disabled={busy === 'publish'}
                    onClick={() => setPendingPub(false)}
                  >
                    Отмена
                  </button>
                  <span className="st-note" style={{ marginLeft: 4 }}>
                    Пост уйдёт в {igAccountLabel(active)} — это настоящая публикация.
                  </span>
                </>
              ) : (
                <>
                  <button
                    className="st-btn"
                    data-ig="publish"
                    disabled={!canPublish}
                    onClick={() => setPendingPub(true)}
                  >
                    Опубликовать
                  </button>
                  <button
                    className="st-btn ghost"
                    data-ig="clear"
                    disabled={busy === 'publish'}
                    onClick={() => {
                      setCaption('');
                      setImageUrl('');
                      setCarouselText('');
                      setPub(null);
                      setPendingPub(false);
                    }}
                  >
                    Очистить
                  </button>
                </>
              )}
            </div>
            {tooMany ? (
              <p className="st-note gh-err">
                В карусели {carousel.length} картинок — Instagram принимает максимум {IG_MAX_CAROUSEL}.
              </p>
            ) : null}
            {pub ? (
              <p className="st-note gh-ok" data-ig="published">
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

          <section className="st-card" data-ig="comments-card">
            <div className="st-row-between">
              <span className="st-label">Комментарии</span>
            </div>
            <IgComments recent={prof?.recent ?? []} />
          </section>

          <section className="st-card" data-ig="messages">
            <div className="st-row-between">
              <span className="st-label">Сообщения</span>
            </div>
            <IgMessages />
          </section>

          <section className="st-card" data-ig="recent">
            <div className="st-row-between">
              <span className="st-label">Последние публикации</span>
              <span className="st-badge" data-ig="recent-count">
                {prof?.recent?.length ?? 0}
              </span>
            </div>
            {prof?.profile?.biography ? (
              <p className="st-note" data-ig="bio">
                {prof.profile.biography}
              </p>
            ) : null}
            {!prof ? (
              <p className="st-note">Загружаем профиль…</p>
            ) : prof.recent && prof.recent.length ? (
              <div className="threads-list">
                {prof.recent.map((p) => (
                  <article key={p.id} className="threads-item" data-ig="post">
                    <p className="threads-item-text">
                      {p.text || (p.type ? p.type.toLowerCase().replace(/_/g, ' ') : '(без подписи)')}
                    </p>
                    <div className="threads-item-meta">
                      {p.timestamp ? <span>{new Date(p.timestamp).toLocaleDateString('ru-RU')}</span> : null}
                      {p.likes !== null && p.likes !== undefined ? <span>♥ {p.likes}</span> : null}
                      {p.comments !== null && p.comments !== undefined ? <span>💬 {p.comments}</span> : null}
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
              <p className="st-note" data-ig="recent-empty">
                Публикаций пока нет — или профиль ещё не загружен.
              </p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
