import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import { closeInsta, useInstaUi } from '../lib/designUi';
import { analyzeInstaImage, describeInstaAnalysis, instaSkillFromImage, fetchInstaPostByLink, isInstaPostLink } from '../lib/instaTool';
import { saveSkill } from '../lib/skillTool';
import { useEditor } from '../state';
import { applyOps, buildInstaSkill, type InstaAnalysis, type Skill } from '@panel/core';

/**
 * Плагин «Пост из Instagram → скилл»: загрузи скриншот поста, получи
 * разбор композиции и палитры и сохрани скилл для таких же постов.
 */
export default function InstaSheet() {
  const open = useInstaUi((s) => s.open);
  const doc = useEditor((s) => s.doc);
  const commit = useEditor((s) => s.commit);
  const [src, setSrc] = useState('');
  const [link, setLink] = useState('');
  const [postNote, setPostNote] = useState('');
  const [name, setName] = useState('');
  const [analysis, setAnalysis] = useState<InstaAnalysis | null>(null);
  const [skill, setSkill] = useState<Skill | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const onFile = (file: File | undefined) => {
    if (!file) return;
    setErr('');
    setMsg('');
    setPostNote('');
    setSkill(null);
    setAnalysis(null);
    setBusy(true);
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      setSrc(dataUrl);
      void analyzeInstaImage(dataUrl)
        .then(({ analysis: a }) => setAnalysis(a))
        .catch((e: Error) => setErr('Не удалось разобрать картинку: ' + e.message))
        .finally(() => setBusy(false));
    };
    reader.onerror = () => {
      setErr('Не удалось прочитать файл');
      setBusy(false);
    };
    reader.readAsDataURL(file);
  };

  const fromLink = async () => {
    const raw = link.trim();
    if (!raw) return;
    if (!isInstaPostLink(raw)) {
      setErr('Нужна ссылка на пост Instagram: https://www.instagram.com/p/… или /reel/…');
      return;
    }
    setErr('');
    setMsg('');
    setSkill(null);
    setAnalysis(null);
    setPostNote('');
    setBusy(true);
    try {
      const post = await fetchInstaPostByLink(raw);
      setSrc(post.image);
      const who = post.author ? '@' + post.author : '';
      const cap = post.caption ? post.caption.replace(/\s+/g, ' ').slice(0, 100) : '';
      setPostNote([who, cap].filter(Boolean).join(' · '));
      const { analysis: a } = await analyzeInstaImage(post.image);
      setAnalysis(a);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const makeSkill = async () => {
    if (!src) return;
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const built = analysis ? buildInstaSkill(analysis, { title: name.trim() || undefined }) : (await instaSkillFromImage(src, { title: name.trim() || undefined })).skill;
      const saved = await saveSkill({
        title: built.title,
        when: built.when,
        canvas: built.canvas.w + 'x' + built.canvas.h,
        ops: built.ops,
        finish: built.finish,
        tags: built.tags
      });
      const s = saved.skill ?? built;
      setSkill(s);
      setMsg(saved.ok ? 'Скилл «' + s.title + '» сохранён в Библиотеку' : saved.message);
      setBusy(false);
    } catch (e) {
      setErr('Ошибка: ' + (e as Error).message);
      setBusy(false);
    }
  };

  const applyToBoard = () => {
    if (!skill) return;
    commit(applyOps(doc, skill.ops as unknown as Parameters<typeof applyOps>[1]), 'скилл из поста');
    setMsg('Скилл «' + skill.title + '» применён на доску');
  };

  return createPortal(
    <div className="insta-backdrop" onPointerDown={(e) => e.target === e.currentTarget && closeInsta()}>
      <div className="insta-card">
        <header className="insta-head">
          <div className="insta-title">Пост из Instagram → скилл</div>
          <button className="insta-close" onClick={closeInsta} title="Закрыть">
            <Icon name="close" size={18} />
          </button>
        </header>
        <div className="insta-body">
          {err ? <div className="insta-err">{err}</div> : null}

          <div className="insta-drop">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={(e) => onFile(e.target.files?.[0])}
            />
            <button className="insta-btn is-primary" onClick={() => fileRef.current?.click()} disabled={busy}>
              <Icon name="upload" size={16} /> {src ? 'Другой скриншот' : 'Загрузить скриншот поста'}
            </button>
            <span className="insta-drop-hint">Скриншот поста (PNG, JPG) — или вставь ссылку на пост</span>
          </div>

          <div className="insta-link">
            <input
              className="insta-link-input"
              value={link}
              onChange={(e) => setLink(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void fromLink();
              }}
              placeholder="Ссылка на пост: https://www.instagram.com/p/… или /reel/…"
              aria-label="Ссылка на пост Instagram"
              disabled={busy}
            />
            <button className="insta-btn" onClick={() => void fromLink()} disabled={!link.trim() || busy}>
              Разобрать по ссылке
            </button>
          </div>

          {src ? (
            <img className="insta-preview" src={src} alt="Пост из Instagram" />
          ) : null}

          {postNote ? <div className="insta-post-meta">{postNote}</div> : null}

          {analysis ? (
            <section className="insta-analysis">
              <div className="insta-row">
                <span className="insta-label">Композиция</span>
                <span className="insta-value">{analysis.layout}</span>
              </div>
              <div className="insta-row">
                <span className="insta-label">Лист</span>
                <span className="insta-value">{analysis.canvas.w}×{analysis.canvas.h}</span>
              </div>
              <div className="insta-row">
                <span className="insta-label">Блоков текста</span>
                <span className="insta-value">{analysis.blocks.length} · контраст {analysis.contrast}</span>
              </div>
              <div className="insta-row">
                <span className="insta-label">Палитра</span>
                <span className="insta-swatches">
                  {[
                    { hex: analysis.background, label: 'фон' },
                    { hex: analysis.accent, label: 'акцент' },
                    { hex: analysis.textColor, label: 'текст' }
                  ].map((s) => (
                    <span key={s.label} className="insta-swatch" title={s.label + ' ' + s.hex}>
                      <i style={{ background: s.hex }} />
                      {s.hex}
                    </span>
                  ))}
                </span>
              </div>
              <p className="insta-desc">{describeInstaAnalysis(analysis)}</p>
            </section>
          ) : null}

          <label className="insta-field">
            <span>Название скилла</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={analysis ? 'Пост Instagram — ' + analysis.layout + ' · ' + analysis.accent : 'Например: Пост про запуск'}
            />
          </label>

          <div className="insta-actions">
            <button className="insta-btn is-primary" onClick={() => void makeSkill()} disabled={!src || busy}>
              {busy ? 'Разбираю…' : 'Создать скилл'}
            </button>
            {skill ? (
              <button className="insta-btn" onClick={applyToBoard}>
                Применить на доску
              </button>
            ) : null}
          </div>

          {msg ? <div className="insta-msg">{msg}</div> : null}
        </div>
      </div>
    </div>,
    document.body
  );
}
