import { useEffect, useMemo, useState } from 'react';
import Icon from './Icon';
import { useEditor } from '../state';
import { closeBackdrop, useBackdropUi } from '../lib/designUi';
import {
  BACKDROP_FORMATS,
  BACKDROP_PHOTOS,
  BACKDROP_SCHEMES,
  BACKDROP_STYLES,
  applyBackdrop,
  backdropArt,
  backdropFormat,
  backdropHtml,
  backdropScheme,
  backdropStyle,
  backdropVariantId,
  exportSvg,
  normalizeBackdrop,
  type BackdropSettings,
  type Document,
  type SceneNode
} from '@panel/core';
import { downloadAs as downloadText } from '../lib/persist';

/** Любой hex → #rrggbb для <input type="color">. */
function hex6(v: string): string {
  const s = String(v ?? '').trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  if (/^#[0-9a-f]{3}$/.test(s)) return '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
  return '#000000';
}

/** Картинки, лежащие на доске: их можно взять в подложку как node:<id>. */
function boardPhotos(doc: Document): { id: string; name: string }[] {
  const out: { id: string; name: string }[] = [];
  const walk = (list: SceneNode[] | undefined, depth: number) => {
    if (!Array.isArray(list) || depth > 6) return;
    for (const n of list) {
      if (!n) continue;
      if (n.type === 'image' && typeof (n as { src?: unknown }).src === 'string') {
        const src = String((n as { src?: string }).src ?? '').trim();
        if (src) out.push({ id: n.id, name: n.name || 'Фото' });
      }
      const kids = (n as { children?: SceneNode[] }).children;
      if (Array.isArray(kids)) walk(kids, depth + 1);
    }
  };
  walk(doc?.nodes, 0);
  return out.slice(0, 40);
}

/** Студия: стили, схемы и формат слева, живое превью и действия справа. */
function BackdropStudio() {
  const doc = useEditor((s) => s.doc);
  const commit = useEditor((s) => s.commit);

  const [settings, setSettings] = useState<BackdropSettings>(() => normalizeBackdrop(doc.backdrop, doc));

  // Escape закрывает окно.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeBackdrop();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const patch = (p: Partial<BackdropSettings>) => setSettings((s) => ({ ...s, ...p }));

  const st = useMemo(() => backdropStyle(settings.style), [settings.style]);
  const sc = useMemo(() => backdropScheme(settings.scheme), [settings.scheme]);
  const fmt = useMemo(() => backdropFormat(settings.format), [settings.format]);
  const photos = useMemo(() => boardPhotos(doc), [doc]);

  const art = useMemo(() => backdropArt(settings, doc), [settings, doc]);
  const svg = useMemo(
    () =>
      exportSvg({
        version: 1,
        size: { w: art.w, h: art.h },
        background: art.background,
        nodes: art.nodes
      } as Document),
    [art]
  );

  const styleIdx = Math.max(0, BACKDROP_STYLES.findIndex((s) => s.id === st.id));
  const schemeIdx = Math.max(0, BACKDROP_SCHEMES.findIndex((s) => s.id === sc.id));
  const variantNo = styleIdx * BACKDROP_SCHEMES.length + schemeIdx + 1;
  const variantTotal = BACKDROP_STYLES.length * BACKDROP_SCHEMES.length;
  const variantId = backdropVariantId(st.id, sc.id);

  const accentValue = settings.accent || sc.accent;

  const apply = () => {
    const res = applyBackdrop(doc, settings);
    commit(res.doc, 'подложка · ' + st.label + ' · ' + sc.label);
    closeBackdrop();
    useEditor.getState().select([res.frameId]);
    if (!window.location.hash.startsWith('#/app/editor')) window.location.hash = '#/app/editor';
  };

  const downloadHtml = () => {
    downloadText(
      'backdrop-' + settings.style + '-' + settings.scheme + '.html',
      'text/html;charset=utf-8',
      backdropHtml(settings, doc)
    );
  };

  const downloadSvg = () => {
    downloadText('backdrop-' + settings.style + '-' + settings.scheme + '.svg', 'image/svg+xml;charset=utf-8', svg);
  };

  return (
    <div className="bs-backdrop" onClick={() => closeBackdrop()}>
      <div
        className="bs-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="bs-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="bs-head">
          <div className="bs-head-t">
            <span className="bs-badge" aria-hidden="true">
              <Icon name="image" size={18} />
            </span>
            <div className="bs-head-text">
              <h2 className="bs-title" id="bs-title">
                Подложки для фото
              </h2>
              <p className="bs-sub">168 вариантов: 12 стилей × 14 схем, 6 форматов</p>
            </div>
          </div>
          <button
            type="button"
            className="bs-x"
            aria-label="Закрыть"
            title="Закрыть"
            onClick={() => closeBackdrop()}
          >
            <Icon name="close" size={18} />
          </button>
        </header>

        <div className="bs-body">
          <div className="bs-panel">
            <div className="bs-field">
              <span className="bs-label">Стиль подложки</span>
              <div className="bs-chips" role="group" aria-label="Стиль подложки">
                {BACKDROP_STYLES.map((s) => {
                  const on = settings.style === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      className={'bs-chip bs-style' + (on ? ' is-on' : '')}
                      data-style={s.id}
                      title={s.hint}
                      aria-pressed={on}
                      onClick={() => patch({ style: s.id })}
                    >
                      {s.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="bs-field">
              <span className="bs-label">Цветовая схема</span>
              <div className="bs-schemes" role="group" aria-label="Цветовая схема">
                {BACKDROP_SCHEMES.map((s) => {
                  const on = settings.scheme === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      className={'bs-scheme' + (on ? ' is-on' : '')}
                      data-scheme={s.id}
                      title={s.hint}
                      aria-pressed={on}
                      onClick={() => patch({ scheme: s.id })}
                    >
                      <i className="bs-swatch" style={{ background: s.bg, borderColor: s.line }} aria-hidden="true">
                        <i style={{ background: s.accent }} />
                        <i style={{ background: s.surface }} />
                      </i>
                      <span className="bs-scheme-name">{s.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="bs-field">
              <span className="bs-label">Формат</span>
              <div className="bs-chips" role="group" aria-label="Формат">
                {BACKDROP_FORMATS.map((f) => {
                  const on = settings.format === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      className={'bs-chip bs-format' + (on ? ' is-on' : '')}
                      data-format={f.id}
                      title={f.hint + ' — ' + f.w + '×' + f.h}
                      aria-pressed={on}
                      onClick={() => patch({ format: f.id })}
                    >
                      {f.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="bs-count" data-variant={variantId}>
              <span className="bs-count-main">
                {st.label} · {sc.label}
              </span>{' '}
              <span className="bs-count-n">
                Вариант {variantNo} из {variantTotal}
              </span>
            </div>

            <label className="bs-field">
              <span className="bs-label">Фото</span>
              <select
                className="bs-select"
                data-field="photo"
                value={settings.photo}
                onChange={(e) => patch({ photo: e.target.value })}
              >
                <option value="auto">Авто для этого стиля</option>
                {BACKDROP_PHOTOS.map((ph) => (
                  <option key={ph.id} value={ph.id}>
                    {ph.label}
                  </option>
                ))}
                {photos.map((im) => (
                  <option key={im.id} value={'node:' + im.id}>
                    С доски: {im.name}
                  </option>
                ))}
              </select>
            </label>

            <div className="bs-field">
              <span className="bs-label">Акцентный цвет</span>
              <div className="bs-accent">
                <input
                  className="bs-color"
                  type="color"
                  data-field="accent"
                  aria-label="Акцентный цвет"
                  value={hex6(accentValue)}
                  onChange={(e) => {
                    const v = e.target.value.toLowerCase();
                    if (/^#[0-9a-f]{6}$/.test(v)) patch({ accent: v });
                  }}
                />
                <span className="bs-accent-hex" title={settings.accent ? 'Свой акцент' : 'Акцент схемы'}>
                  {hex6(accentValue)}
                </span>
                <button
                  type="button"
                  className={'bs-reset' + (settings.accent ? ' is-on' : '')}
                  data-action="accent-reset"
                  disabled={!settings.accent}
                  title="Вернуть акцент схемы"
                  onClick={() => patch({ accent: '' })}
                >
                  Сбросить
                </button>
              </div>
            </div>
          </div>

          <div className="bs-view">
            <div
              className="bs-stage"
              data-variant={variantId}
              style={{
                aspectRatio: art.w + ' / ' + art.h,
                maxWidth: Math.round((58 * art.w * 100) / art.h) / 100 + 'vh'
              }}
              dangerouslySetInnerHTML={{ __html: svg }}
            />

            <p className="bs-caption">
              Стиль: <b>{st.label}</b> — {st.hint.toLowerCase()} · схема: {sc.label} · {fmt.w}×{fmt.h}
            </p>

            <div className="bs-actions">
              <button
                type="button"
                className="bs-primary"
                data-action="apply"
                title="Добавить подложку рамкой на доску"
                onClick={apply}
              >
                <Icon name="check" size={16} /> Применить на доску
              </button>
              <button
                type="button"
                className="bs-export"
                data-export="html"
                title="Автономная HTML-страница с подложкой"
                onClick={downloadHtml}
              >
                <Icon name="download" size={15} /> Скачать HTML
              </button>
              <button
                type="button"
                className="bs-export"
                data-export="svg"
                title="Векторный файл подложки"
                onClick={downloadSvg}
              >
                <Icon name="download" size={15} /> Скачать SVG
              </button>
            </div>

            <p className="bs-note">
              Появится рамкой на доске под текущими объектами: фон, декор и фото — отдельными узлами, их можно
              двигать и менять.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Окно «Подложки для фото»; монтируется в App один раз. */
export default function BackdropSheet() {
  const open = useBackdropUi((s) => s.open);
  if (!open) return null;
  return <BackdropStudio />;
}
