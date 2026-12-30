import { useEffect, useState } from 'react';
import {
  IG_NEED_COMMENTS,
  igCommentReply,
  igComments,
  igCommentsScopeUrl,
  type IgComment
} from '../lib/igMessages';
import type { IgPost } from '../lib/igMeta';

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

/**
 * Instagram → Комментарии: комментарии к публикации и ответ на комментарий
 * от имени аккаунта. Токен остаётся на сайте и на личном сервере.
 */
export default function IgComments({ recent }: { recent?: IgPost[] }) {
  const [media, setMedia] = useState('');
  const [loading, setLoading] = useState(true);
  const [comments, setComments] = useState<IgComment[]>([]);
  const [needPerm, setNeedPerm] = useState(false);
  const [error, setError] = useState('');
  const [post, setPost] = useState<{ id: string; caption?: string | null; permalink?: string | null; comments_count?: number | null } | null>(null);

  const [replyTo, setReplyTo] = useState<{ id: string; username: string | null } | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState<Note>(null);

  async function load(m: string) {
    setLoading(true);
    setError('');
    setNeedPerm(false);
    const r = await igComments(m, 25);
    setLoading(false);
    if (!r.ok) {
      if (r.need_permission) setNeedPerm(true);
      setError(r.error || 'Не удалось прочитать комментарии');
      setComments([]);
      return;
    }
    setComments(r.comments);
    setPost(r.media || null);
  }

  useEffect(() => {
    void load(media);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [media]);

  async function send() {
    const body = text.trim();
    if (!replyTo || !body || sending) return;
    setSending(true);
    setNote(null);
    const r = await igCommentReply(replyTo.id, body);
    setSending(false);
    if (!r.ok) {
      if (r.need_permission) setNeedPerm(true);
      setNote({ ok: false, text: r.need_permission ? IG_NEED_COMMENTS : r.error || 'Instagram не принял ответ' });
      return;
    }
    setText('');
    setReplyTo(null);
    setNote({ ok: true, text: 'Ответ на комментарий отправлен.' });
    await load(media);
  }

  if (needPerm) {
    return (
      <div data-ig="comments">
        <p className="st-note gh-err">
          Instagram не даёт отвечать на комментарии: у токена Meta нет права instagram_manage_comments. Нажми
          «Выдать доступ к комментариям» и войди через Facebook заново — право появится в списке выданных.
        </p>
        <a className="st-btn" href={igCommentsScopeUrl()} target="_blank" rel="noreferrer">
          Выдать доступ к комментариям
        </a>
      </div>
    );
  }

  const posts = Array.isArray(recent) ? recent : [];

  return (
    <div data-ig="comments">
      {posts.length ? (
        <select
          className="st-input"
          data-ig="comment-post"
          value={media}
          onChange={(e) => {
            setMedia(e.target.value);
            setReplyTo(null);
            setNote(null);
          }}
        >
          <option value="">Последняя публикация</option>
          {posts.map((p) => (
            <option key={p.id} value={p.id}>
              {(p.timestamp ? new Date(p.timestamp).toLocaleDateString('ru-RU') + ' · ' : '') +
                (p.text || (p.type ? p.type.toLowerCase().replace(/_/g, ' ') : 'пост')).slice(0, 60) +
                (p.comments ? ' · комментариев: ' + p.comments : '')}
            </option>
          ))}
        </select>
      ) : null}

      {post && post.permalink ? (
        <p className="st-note" data-ig="comment-media">
          {post.caption ? '«' + post.caption.slice(0, 90) + '» · ' : ''}
          <a className="st-link" href={post.permalink} target="_blank" rel="noreferrer">
            открыть публикацию
          </a>
        </p>
      ) : null}

      {loading && !comments.length ? <p className="st-note">Загружаем комментарии…</p> : null}
      {error ? <p className="st-note gh-err">{error}</p> : null}

      {comments.length ? (
        <div className="threads-list">
          {comments.map((c) => {
            const waiting = replyTo && replyTo.id === c.id;
            return (
              <article key={c.id} className="threads-item" data-ig="comment">
                <p className="threads-item-text">
                  <b>{c.username ? '@' + c.username : 'комментарий'}</b>
                  {' — '}
                  {c.text || '(без текста)'}
                </p>
                {c.replies.length ? (
                  <div className="threads-item-meta" data-ig="comment-replies">
                    {c.replies.map((rep) => (
                      <span key={rep.id}>
                        ↳ {rep.username ? '@' + rep.username : 'ответ'}: {rep.text}
                      </span>
                    ))}
                  </div>
                ) : null}
                <div className="threads-item-meta">
                  {c.at ? <span>{when(c.at)}</span> : null}
                  {c.likes ? <span>♥ {c.likes}</span> : null}
                  {!waiting ? (
                    <button
                      type="button"
                      className="st-link"
                      data-ig="comment-reply-open"
                      style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer' }}
                      onClick={() => {
                        setReplyTo({ id: c.id, username: c.username });
                        setText('');
                        setNote(null);
                      }}
                    >
                      Ответить
                    </button>
                  ) : null}
                </div>
                {waiting ? (
                  <div className="st-row" style={{ marginTop: 8 }} data-ig="comment-reply-box">
                    <input
                      className="st-input"
                      data-ig="comment-input"
                      placeholder={replyTo.username ? 'Ответ @' + replyTo.username + '…' : 'Ответ на комментарий…'}
                      value={text}
                      maxLength={2200}
                      autoFocus
                      onChange={(e) => setText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          void send();
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="st-btn"
                      data-ig="comment-send"
                      disabled={sending || !text.trim()}
                      onClick={() => void send()}
                    >
                      {sending ? 'Отправляем…' : 'Отправить'}
                    </button>
                    <button
                      type="button"
                      className="st-btn ghost"
                      data-ig="comment-cancel"
                      disabled={sending}
                      onClick={() => {
                        setReplyTo(null);
                        setText('');
                      }}
                    >
                      Отмена
                    </button>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      ) : !loading ? (
        <p className="st-note" data-ig="comments-empty">
          Комментариев у этой публикации пока нет — или публикаций ещё нет.
        </p>
      ) : null}

      {note ? (
        <p className={'st-note ' + (note.ok ? 'gh-ok' : 'gh-err')} data-ig="comment-note">
          {note.text}
        </p>
      ) : null}
    </div>
  );
}
