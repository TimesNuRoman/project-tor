import { useEffect, useMemo, useState } from 'react';
import Icon from './Icon';
import { useEditor } from '../state';
import { closeLettering, useLetteringUi } from '../lib/designUi';
import {
  LETTERING_DECORS,
  LETTERING_PAINTS,
  LETTERING_PARTS,
  LETTERING_PHOTOS,
  applyLettering,
  exportSvg,
  letteringDecor,
  letteringHtml,
  letteringPaint,
  letteringPart,
  letteringPreview,
  letteringTextNodes,
  normalizeLettering,
  type Document,
  type LetteringOpts,
  type LetteringSettings,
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

/** Картинки, лежащие на доске: их можно взять для заливки букв как node:<id>. */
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

function short(s: string, n = 26): string {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
}

/** Студия: окрашивание и декор слева, живое превью и действия справа. */
function LetteringStudio() {
  const doc = useEditor((s) => s.doc);
  const commit = useEditor((s) => s.commit);

  const [settings, setSettings] = useState<LetteringSettings>(() => normalizeLettering(doc.lettering, doc));
  const [target, setTarget] = useState<string>('');

  // Escape закрывает окно.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeLettering();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const patch = (p: Partial<LetteringSettings>) => setSettings((s) => ({ ...s, ...p }));

  const texts = useMemo(() => letteringTextNodes(doc), [doc]);
  const photos = useMemo(() => boardPhotos(doc), [doc]);
  const pt = useMemo(() => letteringPaint(settings.paint), [settings.paint]);
  const pr = useMemo(() => letteringPart(settings.part), [settings.part]);
  const dc = useMemo(() => letteringDecor(settings.decor), [settings.decor]);

  const previewTarget = target && target !== 'new' ? target : undefined;
  const pv = useMemo(
    () => letteringPreview(settings, doc, { targetId: previewTarget, fresh: target === 'new' }),
    [settings, doc, previewTarget, target]
  );
  const svg = useMemo(() => exportSvg(pv.doc), [pv]);

  const apply = () => {
    const opts: LetteringOpts = {};
    if (target === 'new') opts.create = true;
    else if (target) opts.targetId = target;
    const res = applyLettering(doc, settings, opts);
    commit(res.doc, 'шрифт · ' + pt.label + (dc.id !== 'none' ? ' · ' + dc.label : ''));
    closeLettering();
    if (res.ids.length) useEditor.getState().select(res.ids);
    if (!window.location.hash.startsWith('#/app/editor')) window.location.hash = '#/app/editor';
  };

  const downloadHtml = () => {
    downloadText(
      'lettering-' + settings.paint + '-' + settings.decor + '.html',
      'text/html;charset=utf-8',
      letteringHtml(settings, doc, { targetId: previewTarget, fresh: target === 'new' })
    );
  };

  const downloadSvg = () => {
    downloadText('lettering-' + settings.paint + '-' + settings.decor + '.svg', 'image/svg+xml;charset=utf-8', svg);
  };

  const pvW = pv.doc.size.w;
  const pvH = pv.doc.size.h;

  return (
    <div className="lt-backdrop" onClick={() => closeLettering()}>
      <div
        className="lt-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="lt-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="lt-head">
          <div className="lt-head-t">
            <span className="lt-badge" aria-hidden="true">
              <Icon name="type" size={18} />
            </span>
            <div className="lt-head-text">
              <h2 className="lt-title" id="lt-title">
                Кастомизация шрифта
              </h2>
              <p className="lt-sub">Окрашивание части надписи, фото в буквах и праздничный декор вокруг</p>
            </div>
          </div>
          <button
            type="button"
            className="lt-x"
            aria-label="Закрыть"
            title="Закрыть"
            onClick={() => closeLettering()}
          >
            <Icon name="close" size={18} />
          </button>
        </header>

        <div className="lt-body">
          <div className="lt-panel">
            <label className="lt-field">
              <span className="lt-label">Надпись на доске</span>
              <select
                className="lt-select"
                data-field="target"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
              >
                <option value="">Авто: самая крупная надпись</option>
                {texts.map((t) => (
                  <option key={t.id} value={t.id}>
                    {short(t.text)} · {Math.round(t.fontSize)}px
                  </option>
                ))}
                <option value="new">Новая надпись «{short(settings.text || 'С праздником!', 20)}»</option>
              </select>
            </label>

            <div className="lt-field">
              <span className="lt-label">Окрашивание</span>
              <div className="lt-chips" role="group" aria-label="Окрашивание">
                {LETTERING_PAINTS.map((p) => {
                  const on = settings.paint === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className={'lt-chip lt-paint' + (on ? ' is-on' : '')}
                      data-paint={p.id}
                      title={p.hint}
                      aria-pressed={on}
                      onClick={() => patch({ paint: p.id })}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
              <p className="lt-hint">{pt.hint}</p>
            </div>

            <div className="lt-field">
              <span className="lt-label">Основной цвет</span>
              <div className="lt-accent">
                <input
                  className="lt-color"
                  type="color"
                  data-field="color"
                  aria-label="Основной цвет"
                  value={hex6(settings.color || '#FFFFFF')}
                  onChange={(e) => {
                    const v = e.target.value.toLowerCase();
                    if (/^#[0-9a-f]{6}$/.test(v)) patch({ color: v });
                  }}
                />
                <span className="lt-accent-hex" title={settings.color ? 'Свой цвет надписи' : 'Цвет надписи остаётся прежним'}>
                  {settings.color || 'прежний'}
                </span>
                <button
                  type="button"
                  className={'lt-reset' + (settings.color ? ' is-on' : '')}
                  data-action="color-reset"
                  disabled={!settings.color}
                  title="Вернуть цвет надписи"
                  onClick={() => patch({ color: '' })}
                >
                  Сбросить
                </button>
              </div>
            </div>

            {settings.paint === 'part' && (
              <div className="lt-subfield">
                <label className="lt-field">
                  <span className="lt-label">Что выделить цветом</span>
                  <select
                    className="lt-select"
                    data-field="part"
                    value={settings.part}
                    onChange={(e) => patch({ part: e.target.value as LetteringSettings['part'] })}
                  >
                    {LETTERING_PARTS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                  <p className="lt-hint">{pr.hint}</p>
                </label>

                {settings.part === 'custom' && (
                  <label className="lt-field">
                    <span className="lt-label">Своё слово</span>
                    <input
                      className="lt-input"
                      type="text"
                      data-field="partText"
                      value={settings.partText}
                      maxLength={60}
                      placeholder="например: праздником"
                      onChange={(e) => patch({ partText: e.target.value })}
                    />
                  </label>
                )}

                <label className="lt-field">
                  <span className="lt-label">Цвет выделения</span>
                  <div className="lt-accent">
                    <input
                      className="lt-color"
                      type="color"
                      data-field="partColor"
                      aria-label="Цвет выделения"
                      value={hex6(settings.partColor)}
                      onChange={(e) => {
                        const v = e.target.value.toLowerCase();
                        if (/^#[0-9a-f]{6}$/.test(v)) patch({ partColor: v });
                      }}
                    />
                    <span className="lt-accent-hex">{settings.partColor}</span>
                  </div>
                </label>
              </div>
            )}

            {settings.paint === 'photo' && (
              <div className="lt-subfield">
                <label className="lt-field">
                  <span className="lt-label">Фото для букв</span>
                  <select
                    className="lt-select"
                    data-field="photo"
                    value={settings.photo}
                    onChange={(e) => patch({ photo: e.target.value })}
                  >
                    <option value="auto">Авто (горы)</option>
                    {LETTERING_PHOTOS.map((ph) => (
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
                  <p className="lt-hint">Фото ложится внутрь букв — края надписи остаются чёткими.</p>
                </label>
              </div>
            )}

            <div className="lt-field">
              <span className="lt-label">Праздничный декор</span>
              <div className="lt-chips" role="group" aria-label="Праздничный декор">
                {LETTERING_DECORS.map((d) => {
                  const on = settings.decor === d.id;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      className={'lt-chip lt-decor' + (on ? ' is-on' : '')}
                      data-decor={d.id}
                      title={d.hint}
                      aria-pressed={on}
                      onClick={() => patch({ decor: d.id })}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>
              <p className="lt-hint">{dc.id === 'none' ? 'Только окрашивание, без элементов вокруг' : dc.hint}</p>
            </div>

            {settings.decor !== 'none' && (
              <div className="lt-subfield">
                <label className="lt-field">
                  <span className="lt-label">Цвет декора</span>
                  <div className="lt-accent">
                    <input
                      className="lt-color"
                      type="color"
                      data-field="decorColor"
                      aria-label="Цвет декора"
                      value={hex6(settings.decorColor || dc.color || '#FFD24A')}
                      onChange={(e) => {
                        const v = e.target.value.toLowerCase();
                        if (/^#[0-9a-f]{6}$/.test(v)) patch({ decorColor: v });
                      }}
                    />
                    <span className="lt-accent-hex">{settings.decorColor || dc.color || '#FFD24A'}</span>
                    <button
                      type="button"
                      className={'lt-reset' + (settings.decorColor ? ' is-on' : '')}
                      data-action="decorColor-reset"
                      disabled={!settings.decorColor}
                      title="Вернуть цвет декора из каталога"
                      onClick={() => patch({ decorColor: '' })}
                    >
                      Сбросить
                    </button>
                  </div>
                </label>

                <label className="lt-field">
                  <span className="lt-label">Размер декора</span>
                  <div className="lt-range-row">
                    <input
                      className="lt-range"
                      type="range"
                      data-field="decorScale"
                      aria-label="Размер декора"
                      min={0.5}
                      max={2.5}
                      step={0.05}
                      value={settings.decorScale}
                      onChange={(e) => patch({ decorScale: Number(e.target.value) || 1 })}
                    />
                    <span className="lt-range-val">{Number(settings.decorScale).toFixed(2)}×</span>
                  </div>
                </label>

                <label className="lt-field">
                  <span className="lt-label">Раскладка декора</span>
                  <div className="lt-range-row">
                    <input
                      className="lt-range"
                      type="range"
                      data-field="seed"
                      aria-label="Раскладка декора"
                      min={1}
                      max={24}
                      step={1}
                      value={settings.seed}
                      onChange={(e) => patch({ seed: Math.round(Number(e.target.value)) || 1 })}
                    />
                    <span className="lt-range-val">№ {Math.round(settings.seed)}</span>
                  </div>
                </label>
              </div>
            )}

            <label className="lt-field">
              <span className="lt-label">Текст новой надписи</span>
              <input
                className="lt-input"
                type="text"
                data-field="text"
                value={settings.text}
                maxLength={80}
                placeholder="С праздником!"
                onChange={(e) => patch({ text: e.target.value })}
              />
            </label>
          </div>

          <div className="lt-view">
            <div
              className="lt-stage"
              data-paint={settings.paint}
              data-decor={settings.decor}
              style={{
                aspectRatio: pvW + ' / ' + pvH,
                maxWidth: Math.round((56 * pvW * 100) / pvH) / 100 + 'vh'
              }}
              dangerouslySetInnerHTML={{ __html: svg }}
            />

            <p className="lt-caption">
              Окрашивание: <b>{pt.label}</b> — {pt.hint.toLowerCase()} · декор: <b>{dc.label}</b>
            </p>

            <div className="lt-actions">
              <button
                type="button"
                className="lt-primary"
                data-action="apply"
                title="Применить окрашивание и декор к надписи на доске"
                onClick={apply}
              >
                <Icon name="check" size={16} /> Применить на доску
              </button>
              <button
                type="button"
                className="lt-export"
                data-export="html"
                title="Автономная HTML-страница с надписью"
                onClick={downloadHtml}
              >
                <Icon name="download" size={15} /> Скачать HTML
              </button>
              <button
                type="button"
                className="lt-export"
                data-export="svg"
                title="Векторный файл надписи с декором"
                onClick={downloadSvg}
              >
                <Icon name="download" size={15} /> Скачать SVG
              </button>
            </div>

            <p className="lt-note">
              Меняется сама надпись на доске: цвет или градиент части слова, фото внутри букв, а декор ложится
              отдельными векторными узлами вокруг — их можно двигать и удалять.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Окно «Кастомизация шрифта»; монтируется в App один раз. */
export default function LetteringSheet() {
  const open = useLetteringUi((s) => s.open);
  if (!open) return null;
  return <LetteringStudio />;
}
