import { useEffect, useMemo, useState } from 'react';
import Icon from './Icon';
import { useEditor } from '../state';
import { closeComposition, useCompositionUi } from '../lib/designUi';
import {
  COMP_LAYOUTS,
  COMP_PHOTOS,
  COMP_REFERENCES,
  applyComposition,
  compReference,
  compositionArt,
  compositionHtml,
  compositionVariantId,
  exportSvg,
  normalizeComposition,
  type CompLayoutId,
  type CompReference,
  type CompositionSettings,
  type Document
} from '@panel/core';
import { downloadAs as downloadText } from '../lib/persist';

/** Тексты по умолчанию для подсказок в полях (совпадают с дефолтами типа композиции). */
const DEFAULT_TEXT: Record<CompLayoutId, { title: string; subtitle: string; cta: string }> = {
  hero: {
    title: 'Создаём сайты, которые продают',
    subtitle: 'Дизайн, вёрстка и запуск под ключ — от идеи до первых заявок.',
    cta: 'Оставить заявку'
  },
  split: {
    title: 'Студия цифрового дизайна',
    subtitle: 'Исследуем, проектируем и запускаем продукты, к которым хочется возвращаться.',
    cta: 'Обсудить проект'
  },
  catalog: {
    title: 'Популярные решения',
    subtitle: 'Готовые форматы для быстрого старта — с дизайном и поддержкой.',
    cta: 'Выбрать'
  },
  portfolio: {
    title: 'Избранные проекты',
    subtitle: 'Сайты, бренды и интерфейсы, которые мы сделали за последние годы.',
    cta: 'Смотреть кейс'
  },
  pricing: {
    title: 'Простые тарифы',
    subtitle: 'Прозрачные условия без скрытых платежей — выберите свой темп.',
    cta: 'Выбрать план'
  },
  about: {
    title: 'Дизайн, который работает на бизнес',
    subtitle: 'Мы небольшая студия и делаем сайты, которые «Яндекс» и люди любят за скорость и понятность.',
    cta: 'Познакомиться'
  },
  app: {
    title: 'Приложение всегда под рукой',
    subtitle: 'Заказы, статусы и уведомления в одном месте — удобно на телефоне и на компьютере.',
    cta: 'Скачать'
  },
  promo: {
    title: 'Открытая студия',
    subtitle: 'Показываем, как из идеи рождается сайт: от первого наброска до запуска.',
    cta: 'Прийти'
  }
};

const MEDIA_LABEL: Record<CompReference['media'], string> = {
  photo: 'фото',
  abstract: 'абстрактная графика',
  ui: 'мокап интерфейса'
};

/** Любой hex → #rrggbb для <input type="color">. */
function hex6(v: string): string {
  const s = String(v ?? '').trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  if (/^#[0-9a-f]{3}$/.test(s)) return '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
  return '#000000';
}

/** Первая буква названия бренда для монограммы. */
function initialOf(brand: string): string {
  return (String(brand ?? '').trim().charAt(0) || '?').toUpperCase();
}

/** CSS-мини-превью референса: палитра, герой и медиа без SVG. */
function RefThumb({ item }: { item: CompReference }) {
  const p = item.palette;
  const cover = item.hero === 'cover';
  const fg = cover ? '#FFFFFF' : p.text;
  const muted = cover ? 'rgba(255, 255, 255, 0.72)' : p.muted;
  const mRad = cover ? 0 : Math.min(Math.max(item.radius, 0), 8);
  const outline = item.button === 'outline';
  const media = item.media;
  return (
    <span
      className="cs-thumb"
      data-hero={item.hero}
      data-media={media}
      style={{ background: p.bg }}
      aria-hidden="true"
    >
      <span
        className="cs-th-media"
        style={{
          background: p.surface,
          borderColor: p.line,
          borderRadius: mRad
        }}
      >
        {media === 'ui' ? (
          <>
            <i className="cs-th-ubar" style={{ background: p.line }} />
            <i className="cs-th-udot" style={{ background: p.accent }} />
            <i className="cs-th-udot cs-th-udot2" style={{ background: p.accent2 }} />
            <i className="cs-th-uline" style={{ background: p.muted, opacity: 0.5 }} />
            <i className="cs-th-uline cs-th-uline2" style={{ background: p.muted, opacity: 0.32 }} />
            <i className="cs-th-ucard" style={{ background: p.bg, borderColor: p.line }} />
          </>
        ) : media === 'abstract' ? (
          <>
            <i className="cs-th-ab1" style={{ background: p.accent }} />
            <i className="cs-th-ab2" style={{ background: p.accent2, opacity: 0.85 }} />
            <i className="cs-th-ab3" style={{ background: p.text, opacity: 0.85 }} />
          </>
        ) : (
          <>
            <i className="cs-th-sun" style={{ background: p.accent2 }} />
            <i className="cs-th-hill" style={{ background: p.accent }} />
            <i className="cs-th-hill cs-th-hill2" style={{ background: p.muted, opacity: 0.38 }} />
          </>
        )}
      </span>
      <i
        className="cs-th-mono"
        style={{ color: fg, fontFamily: item.headingFont, fontWeight: item.headingWeight }}
      >
        {initialOf(item.brand)}
      </i>
      <i className="cs-th-eye" style={{ background: cover ? p.accent : media === 'abstract' ? p.accent2 : p.accent }} />
      <i className="cs-th-h1" style={{ background: fg }} />
      <i className="cs-th-h2" style={{ background: fg }} />
      <i className="cs-th-p" style={{ background: muted }} />
      <i
        className="cs-th-btn"
        style={{
          background: outline ? 'transparent' : p.accent,
          borderColor: outline ? p.accent : 'transparent'
        }}
      />
    </span>
  );
}

/** Студия: настройки и галерея референсов слева, живое превью и действия справа. */
function CompositionStudio() {
  const doc = useEditor((s) => s.doc);
  const commit = useEditor((s) => s.commit);

  const [settings, setSettings] = useState<CompositionSettings>(() =>
    normalizeComposition(doc.composition, doc)
  );
  const [query, setQuery] = useState('');

  // Escape закрывает окно.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeComposition();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const patch = (p: Partial<CompositionSettings>) => setSettings((s) => ({ ...s, ...p }));

  const ref = useMemo(() => compReference(settings.reference), [settings.reference]);
  const layoutInfo = COMP_LAYOUTS.find((l) => l.id === settings.layout) ?? COMP_LAYOUTS[0];
  const texts = DEFAULT_TEXT[settings.layout] ?? DEFAULT_TEXT.hero;

  const art = useMemo(() => compositionArt(settings), [settings]);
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

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return COMP_REFERENCES;
    return COMP_REFERENCES.filter((r) =>
      [r.brand, r.label, ...r.tags].some((t) => String(t).toLowerCase().includes(q))
    );
  }, [query]);

  const layoutIdx = Math.max(0, COMP_LAYOUTS.findIndex((l) => l.id === settings.layout));
  const refIdx = Math.max(0, COMP_REFERENCES.findIndex((r) => r.id === ref.id));
  const variantNo = layoutIdx * COMP_REFERENCES.length + refIdx + 1;
  const variantTotal = COMP_LAYOUTS.length * COMP_REFERENCES.length;
  const variantId = compositionVariantId(settings.layout, ref.id);

  const accentValue = settings.accent || ref.palette.accent;

  const apply = () => {
    const res = applyComposition(doc, settings);
    commit(res.doc, 'композиция · ' + compReference(settings.reference).brand);
    closeComposition();
    useEditor.getState().select([res.frameId]);
    if (!window.location.hash.startsWith('#/app/editor')) window.location.hash = '#/app/editor';
  };

  const downloadHtml = () => {
    downloadText(
      'composition-' + settings.layout + '-' + settings.reference + '.html',
      'text/html;charset=utf-8',
      compositionHtml(settings)
    );
  };

  const downloadSvg = () => {
    downloadText(
      'composition-' + settings.layout + '-' + settings.reference + '.svg',
      'image/svg+xml;charset=utf-8',
      svg
    );
  };

  return (
    <div className="cs-backdrop" onClick={() => closeComposition()}>
      <div
        className="cs-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cs-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="cs-head">
          <div className="cs-head-t">
            <span className="cs-badge" aria-hidden="true">
              <Icon name="layers" size={18} />
            </span>
            <div className="cs-head-text">
              <h2 className="cs-title" id="cs-title">
                Дизайнерские композиции
              </h2>
              <p className="cs-sub">192 варианта по мотивам сайтов 24 брендов</p>
            </div>
          </div>
          <button
            type="button"
            className="cs-x"
            aria-label="Закрыть"
            title="Закрыть"
            onClick={() => closeComposition()}
          >
            <Icon name="close" size={18} />
          </button>
        </header>

        <div className="cs-body">
          <div className="cs-panel">
            <div className="cs-field">
              <span className="cs-label">Тип композиции</span>
              <div className="cs-chips" role="group" aria-label="Тип композиции">
                {COMP_LAYOUTS.map((l) => {
                  const on = settings.layout === l.id;
                  return (
                    <button
                      key={l.id}
                      type="button"
                      className={'cs-chip cs-layout' + (on ? ' is-on' : '')}
                      data-layout={l.id}
                      title={l.hint}
                      aria-pressed={on}
                      onClick={() => patch({ layout: l.id })}
                    >
                      {l.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="cs-field">
              <span className="cs-label">Референсы</span>
              <span className="cs-search-wrap">
                <Icon name="search" size={15} />
                <input
                  className="cs-search"
                  type="search"
                  placeholder="Поиск референса: бренд, стиль, тег"
                  aria-label="Поиск референса"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </span>
            </label>

            {shown.length ? (
              <div className="cs-refs">
                {shown.map((r) => {
                  const on = settings.reference === r.id;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      className={'cs-ref' + (on ? ' is-on' : '')}
                      data-ref={r.id}
                      title={r.hint}
                      aria-pressed={on}
                      onClick={() => patch({ reference: r.id })}
                    >
                      <RefThumb item={r} />
                      <span className="cs-ref-name">{r.brand}</span>
                      <span className="cs-ref-label">{r.label}</span>
                      <span className="cs-ref-site">{r.site}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="cs-empty">Ничего не найдено</div>
            )}

            <div className="cs-count" data-variant={variantId}>
              <span className="cs-count-main">
                {layoutInfo ? layoutInfo.label : ''} · {ref.brand} — {ref.label}
              </span>{' '}
              <span className="cs-count-n">
                Вариант {variantNo} из {variantTotal}
              </span>
            </div>

            <label className="cs-field">
              <span className="cs-label">Бренд</span>
              <input
                className="cs-input"
                data-field="brand"
                type="text"
                maxLength={40}
                placeholder="НОРД"
                value={settings.brand}
                onChange={(e) => patch({ brand: e.target.value })}
              />
            </label>

            <label className="cs-field">
              <span className="cs-label">Заголовок</span>
              <input
                className="cs-input"
                data-field="title"
                type="text"
                maxLength={120}
                placeholder={texts.title}
                value={settings.title}
                onChange={(e) => patch({ title: e.target.value })}
              />
            </label>

            <label className="cs-field">
              <span className="cs-label">Подзаголовок</span>
              <input
                className="cs-input"
                data-field="subtitle"
                type="text"
                maxLength={200}
                placeholder={texts.subtitle}
                value={settings.subtitle}
                onChange={(e) => patch({ subtitle: e.target.value })}
              />
            </label>

            <label className="cs-field">
              <span className="cs-label">Текст кнопки</span>
              <input
                className="cs-input"
                data-field="cta"
                type="text"
                maxLength={28}
                placeholder={texts.cta}
                value={settings.cta}
                onChange={(e) => patch({ cta: e.target.value })}
              />
            </label>

            <label className="cs-field">
              <span className="cs-label">Фото</span>
              <select
                className="cs-select"
                data-field="photo"
                value={settings.photo}
                onChange={(e) => patch({ photo: e.target.value })}
              >
                <option value="auto">Авто для этого типа</option>
                {COMP_PHOTOS.map((ph) => (
                  <option key={ph.id} value={ph.id}>
                    {ph.label}
                  </option>
                ))}
              </select>
            </label>

            <div className="cs-field">
              <span className="cs-label">Акцентный цвет</span>
              <div className="cs-accent">
                <input
                  className="cs-color"
                  type="color"
                  data-field="accent"
                  aria-label="Акцентный цвет"
                  value={hex6(accentValue)}
                  onChange={(e) => {
                    const v = e.target.value.toLowerCase();
                    if (/^#[0-9a-f]{6}$/.test(v)) patch({ accent: v });
                  }}
                />
                <span className="cs-accent-hex" title={settings.accent ? 'Свой акцент' : 'Акцент референса'}>
                  {hex6(settings.accent || ref.palette.accent)}
                </span>
                <button
                  type="button"
                  className={'cs-reset' + (settings.accent ? ' is-on' : '')}
                  data-action="accent-reset"
                  disabled={!settings.accent}
                  title="Вернуть акцент референса"
                  onClick={() => patch({ accent: '' })}
                >
                  Сбросить
                </button>
              </div>
            </div>
          </div>

          <div className="cs-view">
            <div
              className="cs-stage"
              data-variant={variantId}
              style={{
                aspectRatio: art.w + ' / ' + art.h,
                maxWidth: Math.round((60 * art.w * 100) / art.h) / 100 + 'vh'
              }}
              dangerouslySetInnerHTML={{ __html: svg }}
            />

            <p className="cs-caption">
              Референс: <b>{ref.brand}</b> — {ref.label} · тема: {ref.theme === 'dark' ? 'тёмная' : 'светлая'} ·
              медиа: {MEDIA_LABEL[ref.media] ?? MEDIA_LABEL.photo} · {art.w}×{art.h}
            </p>

            <div className="cs-actions">
              <button
                type="button"
                className="cs-primary"
                data-action="apply"
                title="Добавить выбранную композицию рамкой на доску"
                onClick={apply}
              >
                <Icon name="check" size={16} /> Применить на доску
              </button>
              <button
                type="button"
                className="cs-export"
                data-export="html"
                title="Автономная HTML-страница с макетом"
                onClick={downloadHtml}
              >
                <Icon name="download" size={15} /> Скачать HTML
              </button>
              <button
                type="button"
                className="cs-export"
                data-export="svg"
                title="Векторный файл макета"
                onClick={downloadSvg}
              >
                <Icon name="download" size={15} /> Скачать SVG
              </button>
            </div>

            <p className="cs-note">
              Появится рамкой на доске под текущими объектами. Тексты и фото можно менять после применения.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Окно «Дизайнерские композиции»; монтируется в App один раз. */
export default function CompositionSheet() {
  const open = useCompositionUi((s) => s.open);
  if (!open) return null;
  return <CompositionStudio />;
}
