import { useEffect, useState } from 'react';
import {
  IG_NEED_MESSAGES,
  IG_SEND_WINDOW,
  igChats,
  igMessages,
  igMessagesScopeUrl,
  igSend,
  type IgChat,
  type IgMessage
} from '../lib/igMessages';

type Note = { ok: boolean; text: string } | null;

function when(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = Date.now();
  const diff = now - d.getTime();
  if (diff < 86400000) return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  if (diff < 7 * 86400000) return d.toLocaleDateString('ru-RU', { weekday: 'short' });
  return d.toLocaleDateString('ru-RU');
}

function who(c: IgChat): string {
  return c.username ? '@' + c.username : c.name || c.user_id || c.id;
}

/**
 * Instagram → Сообщения: список диалогов, переписка и ответ.
 * Токен остаётся на сайте и на личном сервере — сюда он не приходит.
 */
export default function IgMessages() {
  const [loading, setLoading] = useState(true);
  const [chats, setChats] = useState<IgChat[]>([]);
  const [listError, setListError] = useState('');
  const [needPerm, setNeedPerm] = useState(false);

  const [active, setActive] = useState<IgChat | null>(null);
  const [messages, setMessages] = useState<IgMessage[]>([]);
  const [loadingChat, setLoadingChat] = useState(false);
  const [chatError, setChatError] = useState('');
  const [hasMore, setHasMore] = useState(false);
  const [nextAfter, setNextAfter] = useState<string | null>(null);

  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState<Note>(null);
  async function loadChats() {
    setLoading(true);
    setListError('');
    setNeedPerm(false);
    const r = await igChats(50);
    setLoading(false);
    if (!r.ok) {
      if (r.need_permission) setNeedPerm(true);
      setListError(r.error || IG_NEED_MESSAGES);
      setChats([]);
      return;
    }
    setChats(r.chats);
  }

  useEffect(() => {
    void loadChats();
  }, []);

  async function openChat(c: IgChat) {
    setActive(c);
    setMessages([]);
    setChatError('');
    setNote(null);
    setHasMore(false);
    setNextAfter(null);
    setLoadingChat(true);
    const r = await igMessages(c.id, 25);
    setLoadingChat(false);
    if (!r.ok) {
      if (r.need_permission) setNeedPerm(true);
      setChatError(r.error || IG_NEED_MESSAGES);
      return;
    }
    setMessages(r.messages);
    setHasMore(Boolean(r.has_more));
    setNextAfter(r.next_after || null);
  }

  async function loadOlder() {
    if (!active || !nextAfter || loadingChat) return;
    setLoadingChat(true);
    const r = await igMessages(active.id, 25, nextAfter);
    setLoadingChat(false);
    if (!r.ok) {
      setChatError(r.error || 'Не удалось загрузить старые сообщения');
      return;
    }
    setMessages((prev) => [...r.messages, ...prev]);
    setHasMore(Boolean(r.has_more));
    setNextAfter(r.next_after || null);
  }
  async function send() {
    const body = text.trim();
    if (!active || !body || sending) return;
    const to = active.user_id;
    if (!to) {
      setNote({ ok: false, text: 'У этого диалога нет id собеседника — ответить не получится.' });
      return;
    }
    setSending(true);
    setNote(null);
    const r = await igSend(to, body);
    setSending(false);
    if (!r.ok) {
      if (r.need_permission) setNeedPerm(true);
      setNote({ ok: false, text: r.outside_window ? IG_SEND_WINDOW : r.error || 'Instagram не принял сообщение' });
      return;
    }
    setText('');
    setNote({ ok: true, text: 'Сообщение отправлено.' });
    const fresh = await igMessages(active.id, 25);
    if (fresh.ok) {
      setMessages(fresh.messages);
      setHasMore(Boolean(fresh.has_more));
      setNextAfter(fresh.next_after || null);
    }
  }

  if (loading && !chats.length) {
    return <p className="st-note">Загружаем переписку Instagram…</p>;
  }

  if (needPerm) {
    return (
      <div data-ig="dm">
        <p className="st-note gh-err">{listError || IG_NEED_MESSAGES}</p>
        <a className="st-btn" href={igMessagesScopeUrl()} target="_blank" rel="noreferrer">
          Выдать доступ к сообщениям
        </a>
      </div>
    );
  }
  return (
    <div data-ig="dm">
      {listError ? <p className="st-note gh-err">{listError}</p> : null}

      {!active ? (
        chats.length ? (
          <div className="threads-list">
            {chats.map((c) => (
              <button
                key={c.id}
                className="threads-item"
                data-ig="chat"
                style={{ textAlign: 'left', cursor: 'pointer', background: 'none', border: 0, width: '100%' }}
                onClick={() => void openChat(c)}
              >
                <p className="threads-item-text">
                  <b>{who(c)}</b>
                  {c.last ? (
                    <>
                      {' — '}
                      {c.last.from_me ? 'Вы: ' : ''}
                      {c.last.text || (c.last.has_attachment ? '(вложение)' : '')}
                    </>
                  ) : (
                    ' — пусто'
                  )}
                </p>
                <div className="threads-item-meta">
                  {c.updated_at ? <span>{when(c.updated_at)}</span> : null}
                </div>
              </button>
            ))}
          </div>
        ) : (
          <p className="st-note" data-ig="dm-empty">
            Диалогов пока нет — или никто ещё не писал аккаунту.
          </p>
        )
      ) : (
        <>
          <div className="st-row-between">
            <button className="st-btn ghost" data-ig="dm-back" onClick={() => setActive(null)}>
              ← Диалоги
            </button>
            <b data-ig="dm-who">{who(active)}</b>
          </div>
          {chatError ? <p className="st-note gh-err">{chatError}</p> : null}

          {loadingChat && !messages.length ? <p className="st-note">Загружаем сообщения…</p> : null}

          {hasMore ? (
            <button className="st-btn ghost" data-ig="dm-older" disabled={loadingChat} onClick={() => void loadOlder()}>
              Показать более старые
            </button>
          ) : null}

          <div className="threads-list" data-ig="dm-thread">
            {messages.map((m) => (
              <article
                key={m.id}
                className="threads-item"
                data-ig="dm-msg"
                data-me={m.from_me ? '1' : '0'}
                style={{ marginLeft: m.from_me ? 'auto' : 0, maxWidth: '85%' }}
              >
                <p className="threads-item-text">{m.text || (m.attachments.length ? '(вложение)' : '(пустое сообщение)')}</p>
                {m.attachments.length ? (
                  <div className="threads-item-meta">
                    {m.attachments.map((a, i) => (
                      <span key={i}>
                        {a.url ? (
                          <a className="st-link" href={a.url} target="_blank" rel="noreferrer">
                            {a.type || 'вложение'}
                          </a>
                        ) : (
                          a.type || 'вложение'
                        )}
                      </span>
                    ))}
                  </div>
                ) : null}
                <div className="threads-item-meta">
                  {m.at ? <span>{when(m.at)}</span> : null}
                </div>
              </article>
            ))}
          </div>
          {note ? <p className={'st-note ' + (note.ok ? 'gh-ok' : 'gh-err')}>{note.text}</p> : null}

          <div className="st-row" style={{ marginTop: 10 }}>
            <input
              className="st-input"
              data-ig="dm-input"
              placeholder="Ответ в переписку…"
              value={text}
              maxLength={1000}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            <button
              className="st-btn"
              data-ig="dm-send"
              disabled={sending || !text.trim() || !active.user_id}
              onClick={() => void send()}
            >
              {sending ? 'Отправляем…' : 'Отправить'}
            </button>
          </div>
          <p className="st-note">
            Instagram принимает ответ в течение 24 часов с последнего сообщения человека.
          </p>
        </>
      )}
    </div>
  );
}
