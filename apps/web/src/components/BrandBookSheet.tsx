import { useEffect, useMemo, useState } from 'react';
import Icon from './Icon';
import { useEditor } from '../state';
import { closeBrandBook, useBrandBookUi } from '../lib/designUi';
import {
  BRAND_FONT_OPTIONS,
  BRAND_FORMATS,
  BRAND_SECTIONS,
  BRAND_STYLES,
  applyBrandBook,
  brandBookHtml,
  brandBookPages,
  exportSvg,
  normalizeBrandBook,
  normalizeColorHex,
  type BrandBookSettings,
  type BrandPage,
  type Document,
  type SceneNode
} from '@panel/core';
import { downloadAs as downloadText } from '../lib/persist';

/** Ищет узлы по id рекурсивно по дереву. */
function findNodes(nodes: SceneNode[], ids: string[]): SceneNode[] {
  if (!ids.length) return [];
  const want = new Set(ids);
  const out: SceneNode[] = [];
  const walk = (list: SceneNode[]) => {
    for (const n of list) {
      if (want.has(n.id)) out.push(n);
      const kids = (n as { children?: SceneNode[] }).children;
      if (Array.isArray(kids)) walk(kids);
    }
  };
  walk(nodes);
  return out;
}

/** #RGB → #RRGGBB: <input type="color"> ждёт шесть цифр. */
function hex6(v: string): string {
  return normalizeColorHex(v) ?? '#000000';
}

/** Hex из текстового поля: решётка необязательна. */
function parseHex(v: string): string | null {
  const s = v.trim();
  if (!s) return null;
  return normalizeColorHex(s.startsWith('#') ? s : '#' + s);
}

/** Живое превью одной страницы бренд-бука. */
function Stage({ page }: { page: BrandPage }) {
  const svg = useMemo(() => {
    const preview: Document = {
      version: 1,
      size: { w: page.w, h: page.h },
      background: page.background,
      nodes: page.nodes
    };
    return exportSvg(preview);
  }, [page]);
  return (
    <div
      className="bb-stage"
      data-page={page.id}
      style={{ aspectRatio: page.w + ' / ' + page.h, maxWidth: Math.round((60 * page.w * 100) / page.h) / 100 + 'vh' }}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

/** Студия: форма настроек, живое превью, навигация и экспорт. */
function BrandBookStudio() {
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const commit = useEditor((s) => s.commit);

  const [settings, setSettings] = useState<BrandBookSettings>(() => normalizeBrandBook(doc.brandbook, doc));
  const [pageIdx, setPageIdx] = useState(0);
  const [hexDraft, setHexDraft] = useState<Record<string, string>>({});

  const logoNodes = useMemo(() => findNodes(doc.nodes, selection), [doc.nodes, selection]);
  const pages = useMemo(() => brandBookPages(settings, { logo: logoNodes }), [settings, logoNodes]);
  const idx = Math.max(0, Math.min(pageIdx, pages.length - 1));

  // Номер страницы не выходит за пределы списка при смене разделов.
  useEffect(() => {
    if (pageIdx !== idx) setPageIdx(idx);
  }, [pageIdx, idx]);

  // Escape закрывает окно.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeBrandBook();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const page = pages[idx];

  const patch = (p: Partial<BrandBookSettings>) => setSettings((s) => ({ ...s, ...p }));

  const pickStyle = (st: (typeof BRAND_STYLES)[number]) => {
    setSettings((s) => ({
      ...s,
      style: st.id,
      colors: st.colors.map((c) => ({ ...c })),
      fonts: { ...st.fonts }
    }));
    setHexDraft({});
  };

  const setColor = (role: string, hex: string) => {
    setSettings((s) => ({ ...s, colors: s.colors.map((c) => (c.role === role ? { ...c, hex } : c)) }));
  };

  const toggleSection = (id: BrandBookSettings['sections'][number], on: boolean) => {
    setSettings((s) => {
      const has = new Set(s.sections);
      if (on) has.add(id);
      else has.delete(id);
      const ordered = BRAND_SECTIONS.filter((sec) => has.has(sec.id)).map((sec) => sec.id);
      return { ...s, sections: ordered };
    });
  };

  const create = () => {
    const res = applyBrandBook(doc, { ...settings, logoIds: selection });
    commit(res.doc, 'бренд-бук');
    closeBrandBook();
    if (!window.location.hash.startsWith('#/app/editor')) window.location.hash = '#/app/editor';
  };

  const downloadHtml = () => {
    downloadText('brand-book.html', 'text/html;charset=utf-8', brandBookHtml(doc, { settings, logoIds: selection }));
  };

  if (!page) return null;

  const styleHint = BRAND_STYLES.find((st) => st.id === settings.style)?.hint ?? '';
  const fmt = BRAND_FORMATS.find((f) => f.id === settings.format);
  const brandName = settings.brand.trim() || 'Бренд';
  const headingOpts = BRAND_FONT_OPTIONS.heading;
  const bodyOpts = BRAND_FONT_OPTIONS.body;
  const headingKnown = headingOpts.some((o) => o.css === settings.fonts.heading);
  const bodyKnown = bodyOpts.some((o) => o.css === settings.fonts.body);

  return (
    <div className="bb-backdrop" onClick={() => closeBrandBook()}>
      <div
        className="bb-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="bb-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="bb-head">
          <div className="bb-head-t">
            <span className="bb-badge" aria-hidden="true">
              <Icon name="layers" size={18} />
            </span>
            <div className="bb-head-text">
              <h2 className="bb-title" id="bb-title">
                Бренд-бук
              </h2>
              <p className="bb-sub">Листы бренда на доске и автономный HTML для печати</p>
            </div>
          </div>
          <button
            type="button"
            className="bb-x"
            aria-label="Закрыть"
            title="Закрыть"
            onClick={() => closeBrandBook()}
          >
            <Icon name="close" size={18} />
          </button>
        </header>

        <div className="bb-body">
          <div className="bb-main">
            <label className="bb-field">
              <span className="bb-label">Название бренда</span>
              <input
                className="bb-input"
                data-field="brand"
                type="text"
                maxLength={60}
                placeholder="Название бренда"
                value={settings.brand}
                onChange={(e) => patch({ brand: e.target.value })}
              />
            </label>

            <label className="bb-field">
              <span className="bb-label">Слоган</span>
              <input
                className="bb-input"
                data-field="tagline"
                type="text"
                maxLength={200}
                placeholder="Коротко о бренде"
                value={settings.tagline}
                onChange={(e) => patch({ tagline: e.target.value })}
              />
            </label>

            <div className="bb-field">
              <span className="bb-label">Стиль</span>
              <div className="bb-chips">
                {BRAND_STYLES.map((st) => {
                  const on = settings.style === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      className={'bb-chip' + (on ? ' is-on' : '')}
                      data-style={st.id}
                      title={st.hint}
                      aria-pressed={on}
                      onClick={() => pickStyle(st)}
                    >
                      {st.label}
                    </button>
                  );
                })}
              </div>
              {styleHint ? <small className="bb-hint">{styleHint}</small> : null}
            </div>

            <label className="bb-field">
              <span className="bb-label">Формат страниц</span>
              <select
                className="bb-select"
                data-field="format"
                value={settings.format}
                onChange={(e) => {
                  const next = BRAND_FORMATS.find((f) => f.id === e.target.value);
                  if (next) patch({ format: next.id });
                }}
              >
                {BRAND_FORMATS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </label>

            <div className="bb-field">
              <span className="bb-label">Палитра</span>
              <div className="bb-colors">
                {settings.colors.map((c) => (
                  <div key={c.role} className="bb-color" data-role={c.role} title={c.usage}>
                    <span className="bb-color-name">{c.label || c.role}</span>
                    <input
                      type="color"
                      aria-label={'Цвет: ' + (c.label || c.role)}
                      value={hex6(c.hex)}
                      onChange={(e) => {
                        const norm = normalizeColorHex(e.target.value);
                        if (norm) setColor(c.role, norm);
                      }}
                    />
                    <input
                      className="bb-hex"
                      type="text"
                      maxLength={7}
                      spellCheck={false}
                      autoComplete="off"
                      aria-label={'HEX: ' + (c.label || c.role)}
                      value={hexDraft[c.role] ?? c.hex}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setHexDraft((d) => ({ ...d, [c.role]: raw }));
                        const norm = parseHex(raw);
                        if (norm) setColor(c.role, norm);
                      }}
                      onBlur={() =>
                        setHexDraft((d) => {
                          const next = { ...d };
                          delete next[c.role];
                          return next;
                        })
                      }
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="bb-row">
              <label className="bb-field">
                <span className="bb-label">Шрифт заголовков</span>
                <select
                  className="bb-select"
                  data-field="font_heading"
                  value={settings.fonts.heading}
                  onChange={(e) => patch({ fonts: { ...settings.fonts, heading: e.target.value } })}
                >
                  {headingKnown ? null : <option value={settings.fonts.heading}>Текущий</option>}
                  {headingOpts.map((o) => (
                    <option key={o.css} value={o.css}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="bb-field">
                <span className="bb-label">Шрифт текста</span>
                <select
                  className="bb-select"
                  data-field="font_body"
                  value={settings.fonts.body}
                  onChange={(e) => patch({ fonts: { ...settings.fonts, body: e.target.value } })}
                >
                  {bodyKnown ? null : <option value={settings.fonts.body}>Текущий</option>}
                  {bodyOpts.map((o) => (
                    <option key={o.css} value={o.css}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="bb-field">
              <span className="bb-label">Разделы</span>
              <div className="bb-sections">
                {BRAND_SECTIONS.map((sec) => {
                  const on = settings.sections.includes(sec.id);
                  return (
                    <label key={sec.id} className={'bb-check' + (on ? ' is-on' : '')}>
                      <input
                        type="checkbox"
                        data-section={sec.id}
                        checked={on}
                        onChange={(e) => toggleSection(sec.id, e.target.checked)}
                      />
                      <span>{sec.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <p className="bb-logo-line">
              {selection.length
                ? 'Логотип: выделено объектов — ' + selection.length + ' (попадёт в бренд-бук)'
                : 'Логотип: не выделен — на обложке будет название'}
            </p>
          </div>

          <div className="bb-side">
            <div className="bb-bar">
              <button
                type="button"
                className="bb-nav"
                aria-label="Предыдущая страница"
                title="Предыдущая страница"
                disabled={idx <= 0}
                onClick={() => setPageIdx(Math.max(0, idx - 1))}
              >
                <Icon name="arrowLeft" size={16} />
              </button>
              <span className="bb-page-title">{page.title}</span>
              <span className="bb-page-count">
                {idx + 1} / {pages.length}
              </span>
              <button
                type="button"
                className="bb-nav"
                aria-label="Следующая страница"
                title="Следующая страница"
                disabled={idx >= pages.length - 1}
                onClick={() => setPageIdx(Math.min(pages.length - 1, idx + 1))}
              >
                <Icon name="arrowRight" size={16} />
              </button>
            </div>

            <Stage page={page} />

            <div className="bb-pages">
              {pages.map((p, i) => (
                <button
                  key={p.id}
                  type="button"
                  data-page={p.id}
                  className={'bb-page-btn' + (i === idx ? ' is-on' : '')}
                  aria-pressed={i === idx}
                  onClick={() => setPageIdx(i)}
                >
                  {i + 1}. {p.title}
                </button>
              ))}
            </div>
          </div>
        </div>

        <footer className="bb-foot">
          <span className="bb-foot-info">
            {pages.length} стр. · {brandName}
            {fmt ? ' · ' + fmt.label : ''}
          </span>
          <span className="bb-foot-spacer" />
          <button type="button" className="bb-download" data-export="html" onClick={downloadHtml}>
            <Icon name="download" size={15} /> Скачать HTML
          </button>
          <button type="button" className="bb-ghost bb-close" onClick={() => closeBrandBook()}>
            Закрыть
          </button>
          <button type="button" className="bb-primary" data-action="create" onClick={create}>
            Создать бренд-бук
          </button>
        </footer>
      </div>
    </div>
  );
}

/** Окно «Бренд-бук»; монтируется в App один раз. */
export default function BrandBookSheet() {
  const open = useBrandBookUi((s) => s.open);
  if (!open) return null;
  return <BrandBookStudio />;
}
