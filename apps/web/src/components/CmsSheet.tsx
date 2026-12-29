import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FocusEvent, type KeyboardEvent } from 'react';
import Icon from './Icon';
import { useEditor } from '../state';
import {
  CMS_PAGES,
  CMS_THEMES,
  CMS_TEMPLATES,
  buildCmsSite,
  cmsBlocksForPage,
  cmsCss,
  cmsFontLinks,
  cmsFramesByPage,
  cmsPage,
  cmsSettings,
  cmsTemplateMissing,
  cmsZipName,
  insertCmsBlock,
  insertCmsTemplate,
  isCmsColor,
  moveCmsBlock,
  removeCmsBlock,
  setCmsSettings,
  siteFavicon,
  type CmsBlockDef,
  type CmsPageId,
  type CmsSettings,
  type CmsSocial,
  type CmsTemplateId,
  type CmsTheme
} from '@panel/core';
import { saveExportBlob } from '../lib/storage';

interface Props {
  title?: string;
  onClose: () => void;
  onOpenEditor: () => void;
}

type Tab = CmsPageId | 'site';

const TABS: { id: Tab; label: string }[] = [
  { id: 'home', label: 'Лендинг' },
  { id: 'about', label: 'О нас' },
  { id: 'contacts', label: 'Контакты' },
  { id: 'article', label: 'Статья' },
  { id: 'site', label: 'Сайт' }
];

/** Старый ключ названия сайта: читается один раз при открытии окна и удаляется. */
const LEGACY_TITLE_KEY = 'panel.cms.title';
const MAX_FAVICON = 200 * 1024;
const MAX_SOCIALS = 8;

function escHtml(s: string): string {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** #RGB → #RRGGBB: <input type="color"> ждёт шесть цифр. */
function hex6(c: string): string {
  const s = String(c ?? '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s;
  if (/^#[0-9a-fA-F]{3}$/.test(s)) return ('#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]).toLowerCase();
  return '#000000';
}

function isSocialUrl(url: string): boolean {
  return /^(https?:\/\/|mailto:|tel:)/i.test(url.trim());
}

/** HTML блока с текстами по умолчанию и текущей темой — для мини-превью в карточке. */
function previewBlockHtml(b: CmsBlockDef, page: CmsPageId, settings: CmsSettings): string {
  const v = (slot: string) => escHtml(b.texts[slot] ?? '');
  const img = (slot: string) => b.images?.[slot] ?? '';
  const pages: CmsPageId[] = CMS_PAGES.map((p) => p.id);
  const anchors: Record<CmsPageId, string[]> = { home: [], about: [], contacts: [], article: [] };
  if (b.anchor) anchors[page] = [b.anchor];
  const used = new Map<string, number>();
  const ctx = {
    page,
    pages,
    menuPages: pages,
    title: settings.title || '',
    settings,
    id(base: string) {
      const n = (used.get(base) ?? 0) + 1;
      used.set(base, n);
      return n === 1 ? base : base + '-' + n;
    },
    has(p: CmsPageId, base: string) {
      return (anchors[p] ?? []).includes(base);
    },
    pageTitle(p: CmsPageId) {
      return settings.pages[p]?.title?.trim() || cmsPage(p).title;
    },
    link(p: CmsPageId, hash?: string) {
      const h = hash && (anchors[p] ?? []).includes(hash) ? hash : undefined;
      if (p === page) return h ? '#' + h : '#top';
      return cmsPage(p).file + (h ? '#' + h : '');
    }
  };
  return (
    '<!doctype html><html lang="' + escHtml(settings.lang) + '"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><base target="_blank" /><style>' +
    cmsCss(settings) +
    '</style>' +
    cmsFontLinks(settings.theme) +
    '</head><body id="top">' +
    b.render(v, img, ctx) +
    '</body></html>'
  );
}

interface FieldProps {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onCommit: (v: string) => void;
  placeholder?: string;
  maxLength?: number;
  hint?: string;
  inputMode?: 'text' | 'tel' | 'email' | 'url';
  textarea?: boolean;
  rows?: number;
  counter?: number;
  wide?: boolean;
}

/** Поле с локальным черновиком: запись в документ — по blur и Enter, одна на поле. */
function Field(p: FieldProps) {
  const common = {
    value: p.value,
    placeholder: p.placeholder,
    maxLength: p.maxLength,
    inputMode: p.inputMode,
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => p.onChange(e.target.value),
    onBlur: (e: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => p.onCommit(e.target.value),
    onKeyDown: (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (e.key === 'Enter' && !p.textarea) {
        e.preventDefault();
        (e.target as HTMLElement).blur();
      }
    }
  };
  return (
    <label className={'cms-field' + (p.wide ? ' cms-field-wide' : '')}>
      <span>
        {p.label}
        {p.counter ? <i className="cms-field-n">{p.value.length}/{p.counter}</i> : null}
      </span>
      {p.textarea ? <textarea rows={p.rows ?? 2} {...common} /> : <input {...common} />}
      {p.hint ? <small className="cms-hint">{p.hint}</small> : null}
    </label>
  );
}

export default function CmsSheet({ onClose, onOpenEditor }: Props) {
  const doc = useEditor((s) => s.doc);
  const commit = useEditor((s) => s.commit);
  const [tab, setTab] = useState<Tab>('home');
  const [note, setNote] = useState('');
  const [previewPage, setPreviewPage] = useState<CmsPageId | null>(null);
  const [query, setQuery] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [socialRows, setSocialRows] = useState<CmsSocial[] | null>(null);
  const pendingHash = useRef('');
  const frameRef = useRef<HTMLIFrameElement>(null);

  const settings = useMemo(() => cmsSettings(doc), [doc]);

  // Перенос старого localStorage-названия в документ — один раз, ключ удаляется.
  useEffect(() => {
    let legacy = '';
    try {
      legacy = localStorage.getItem(LEGACY_TITLE_KEY) || '';
    } catch {
      legacy = '';
    }
    if (!legacy) return;
    try {
      localStorage.removeItem(LEGACY_TITLE_KEY);
    } catch {
      /* нет хранилища */
    }
    const st = useEditor.getState();
    const cur = cmsSettings(st.doc);
    if (!cur.title && legacy.trim()) {
      commit(setCmsSettings(st.doc, { title: legacy }), 'cms: название сайта');
    }
  }, [commit]);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (previewPage) setPreviewPage(null);
      else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previewPage, onClose]);

  const byPage = useMemo(() => cmsFramesByPage(doc), [doc]);
  const site = useMemo(() => buildCmsSite(doc, { settings }), [doc, settings]);
  const pagesWithBlocks: CmsPageId[] = CMS_PAGES.filter((p) => p.id === 'home' || byPage[p.id].length > 0).map((p) => p.id);
  const boardEmpty = site.warnings.some((w) => w.code === 'empty-board');
  const totalBlocks = CMS_PAGES.reduce((n, p) => n + byPage[p.id].length, 0);

  const previewHtml = useMemo(() => {
    if (!previewPage) return '';
    const built = buildCmsSite(doc, { settings, preview: true });
    return built.pages.find((p) => p.page === previewPage)?.html ?? '';
  }, [doc, settings, previewPage]);

  // сообщения из iframe предпросмотра: клик по ссылке на другую страницу
  useEffect(() => {
    if (!previewPage) return;
    const onMsg = (e: MessageEvent) => {
      const d = e.data as { type?: string; page?: CmsPageId; hash?: string } | null;
      if (!d || d.type !== 'cms:goto' || !d.page) return;
      const hash = d.hash || '';
      if (d.page === previewPage) {
        scrollTo(hash);
        return;
      }
      pendingHash.current = hash;
      setPreviewPage(d.page);
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [previewPage]);

  const scrollTo = (hash: string) => {
    const id = hash.replace(/^#/, '');
    if (!id) return;
    try {
      const el = frameRef.current?.contentDocument?.getElementById(id);
      if (el) el.scrollIntoView({ block: 'start' });
    } catch {
      /* чужой документ */
    }
  };

  const onFrameLoad = () => {
    const h = pendingHash.current;
    pendingHash.current = '';
    if (h) scrollTo(h);
  };

  // ---------- черновики и запись настроек ----------

  const draft = (k: string, current: string) => (k in drafts ? drafts[k] : current);
  const setDraft = (k: string, v: string) => setDrafts((d) => ({ ...d, [k]: v }));
  const clearDraft = (k: string) =>
    setDrafts((d) => {
      if (!(k in d)) return d;
      const n = { ...d };
      delete n[k];
      return n;
    });

  const patchSettings = (patch: Partial<CmsSettings>, label: string) => {
    const st = useEditor.getState();
    commit(setCmsSettings(st.doc, patch), label);
  };

  /** Запись текстового поля: только если значение изменилось. */
  const commitField = (k: string, value: string, apply: (v: string) => void, current: string) => {
    clearDraft(k);
    if (value.trim() === current.trim()) return;
    apply(value);
  };

  // ---------- действия с блоками ----------

  const insert = (b: CmsBlockDef, page?: CmsPageId) => {
    const pg = page ?? (tab === 'site' ? b.pages[0] : tab);
    const st = useEditor.getState();
    const res = insertCmsBlock(st.doc, b.id, pg, cmsSettings(st.doc));
    if (!res.frame) return;
    commit(res.doc, 'cms: блок «' + b.name + '»');
    setNote('Блок «' + b.name + '» вставлен в макет — страница «' + cmsPage(pg).title + '»');
  };

  const move = (id: string, dir: -1 | 1) => {
    commit(moveCmsBlock(useEditor.getState().doc, id, dir), 'cms: порядок блоков');
  };

  const remove = (id: string) => {
    commit(removeCmsBlock(useEditor.getState().doc, id), 'cms: удалить блок');
  };

  const applyTemplate = (id: CmsTemplateId, page?: CmsPageId) => {
    const st = useEditor.getState();
    const res = insertCmsTemplate(st.doc, id, { page, settings: cmsSettings(st.doc) });
    if (!res.added.length) {
      setNote('Уже собрано — добавлено 0, пропущено ' + res.skipped.length);
      return;
    }
    commit(res.doc, 'cms: стартовый набор');
    setNote('Добавлено ' + res.added.length + ', пропущено ' + res.skipped.length + ' (уже были)');
  };

  const downloadSite = () => {
    const st = useEditor.getState();
    const built = buildCmsSite(st.doc, { settings: cmsSettings(st.doc) });
    const name = cmsZipName(built.title);
    const blob = new Blob([built.zip.buffer as ArrayBuffer], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    // Копия архива остаётся в хранилище: скачать можно и позже из «Хранилища».
    void saveExportBlob(name, 'application/zip', blob);
    setNote('Сайт собран: ' + built.files.map((f) => f.name).join(', '));
  };

  // ---------- оформление ----------

  const theme = settings.theme;
  const setThemeColor = (key: 'accent' | 'bg' | 'text', hex: string) => {
    const cur = cmsSettings(useEditor.getState().doc).theme;
    const next: CmsTheme = { ...cur, [key]: hex, preset: 'custom' };
    patchSettings({ theme: next }, 'cms: цвет сайта');
  };
  const setThemePreset = (preset: 'tor-dark' | 'light' | 'custom') => {
    if (preset === 'custom') {
      patchSettings({ theme: { ...theme, preset: 'custom' } }, 'cms: тема сайта');
      return;
    }
    patchSettings({ theme: CMS_THEMES[preset] }, 'cms: тема сайта');
  };
  const fontsValue =
    theme.fontHead === 'system' && theme.fontBody === 'system'
      ? 'system'
      : theme.fontHead === 'manrope'
        ? 'manrope-golos'
        : 'unbounded-golos';
  const setFonts = (v: string) => {
    const cur = cmsSettings(useEditor.getState().doc).theme;
    const next: CmsTheme =
      v === 'system'
        ? { ...cur, fontHead: 'system', fontBody: 'system' }
        : v === 'manrope-golos'
          ? { ...cur, fontHead: 'manrope', fontBody: 'golos' }
          : { ...cur, fontHead: 'unbounded', fontBody: 'golos' };
    patchSettings({ theme: next }, 'cms: шрифты сайта');
  };

  // ---------- фавикон и соцсети ----------

  const onFavicon = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\//i.test(file.type)) {
      setNote('Фавикон: нужен файл изображения (SVG или PNG)');
      return;
    }
    if (file.size > MAX_FAVICON) {
      setNote('Фавикон больше 200 КБ — не принят');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result ?? '');
      if (!/^data:image\//i.test(res)) {
        setNote('Фавикон не принят — нужен SVG или PNG');
        return;
      }
      patchSettings({ favicon: res }, 'cms: фавикон');
      setNote('Фавикон установлен');
    };
    reader.readAsDataURL(file);
  };

  const rows: CmsSocial[] = socialRows ?? settings.socials;
  const setRows = (next: CmsSocial[], commitNow: boolean) => {
    setSocialRows(next);
    const valid = next.filter((s) => isSocialUrl(s.url)).map((s) => ({ label: s.label.trim().slice(0, 30), url: s.url.trim().slice(0, 300) }));
    const cur = cmsSettings(useEditor.getState().doc).socials;
    if (!commitNow || JSON.stringify(valid) === JSON.stringify(cur)) return;
    patchSettings({ socials: valid }, 'cms: соцсети');
  };

  // ---------- карточки блоков ----------

  const blocks = tab === 'site' ? [] : cmsBlocksForPage(tab);
  const countOn = (b: CmsBlockDef, page: CmsPageId) => byPage[page].filter((f) => f.block.id === b.id).length;
  const q = query.trim().toLowerCase();
  const foundGroups = useMemo(() => {
    if (!q) return null;
    const out: { page: CmsPageId; items: CmsBlockDef[] }[] = [];
    for (const p of CMS_PAGES) {
      const items = cmsBlocksForPage(p.id).filter((b) => (b.name + ' ' + b.hint).toLowerCase().includes(q));
      if (items.length) out.push({ page: p.id, items });
    }
    return out;
  }, [q]);

  const blockCard = (b: CmsBlockDef, page: CmsPageId, showPage: boolean) => (
    <article key={b.id + ':' + page} className="cms-card">
      <div className="cms-shot" aria-hidden="true">
        <iframe title={b.name} srcDoc={previewBlockHtml(b, page, settings)} sandbox="" tabIndex={-1} loading="lazy" />
      </div>
      <div className="cms-card-b">
        <div className="cms-card-t">
          <b>{b.name}</b>
          <span>{showPage ? cmsPage(page).title + ' · ' : ''}{b.hint}</span>
        </div>
        <button className="cms-add" onClick={() => insert(b, page)}>
          {countOn(b, page) > 0 ? 'Ещё ' : 'Вставить'}
          <Icon name="plus" size={15} />
          {countOn(b, page) > 0 ? <i>{countOn(b, page)}</i> : null}
        </button>
      </div>
    </article>
  );

  const ownBlocks = blocks.filter((b) => b.pages[0] === tab);
  const commonBlocks = tab === 'home' ? [] : blocks.filter((b) => b.pages[0] !== tab);

  const warnings = site.warnings;
  const shownWarnings = warnings.slice(0, 6);
  const draftTitle = draft('title', settings.title);
  const draftDescription = draft('description', settings.description);
  const draftSiteUrl = draft('siteUrl', settings.siteUrl);

  return (
    <div className="sh-backdrop cms-backdrop" onClick={onClose}>
      <div className="cms-sheet" role="dialog" aria-label="CMS: блоки и сборка сайта" onClick={(e) => e.stopPropagation()}>
        <header className="cms-head">
          <div className="cms-head-t">
            <span className="cms-badge"><Icon name="layers" size={16} /></span>
            <h2>CMS · блоки и сайт</h2>
          </div>
          <button className="cms-x" onClick={onClose} aria-label="Закрыть"><Icon name="plus" size={18} /></button>
        </header>

        <div className="cms-tabs" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              id={'cms-tab-' + t.id}
              aria-controls="cms-panel"
              aria-selected={tab === t.id}
              tabIndex={tab === t.id ? 0 : -1}
              className={'pm-chip cms-chip' + (tab === t.id ? ' is-on' : '')}
              onClick={() => { setTab(t.id); setNote(''); }}
            >
              {t.label}
              {t.id !== 'site' ? <i className="cms-chip-n">{byPage[t.id].length}</i> : null}
            </button>
          ))}
        </div>

        <div className="cms-body" id="cms-panel" role="tabpanel">
          {tab !== 'site' ? (
            <>
              <label className="cms-search">
                <Icon name="search" size={15} />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Например, тарифы или отзывы"
                  aria-label="Найти блок"
                />
              </label>

              {foundGroups ? (
                foundGroups.length ? (
                  foundGroups.map((g) => (
                    <section key={g.page} className="cms-group">
                      <h4 className="cms-group-h">{cmsPage(g.page).title}</h4>
                      <div className="cms-grid">{g.items.map((b) => blockCard(b, g.page, true))}</div>
                    </section>
                  ))
                ) : (
                  <p className="cms-empty">Блоки не найдены</p>
                )
              ) : tab === 'home' ? (
                <div className="cms-grid">{blocks.map((b) => blockCard(b, 'home', false))}</div>
              ) : (
                <>
                  <section className="cms-group">
                    <h4 className="cms-group-h">Свои блоки страницы</h4>
                    {ownBlocks.length ? (
                      <div className="cms-grid">{ownBlocks.map((b) => blockCard(b, tab, false))}</div>
                    ) : (
                      <p className="cms-empty">У этой страницы пока нет своих блоков.</p>
                    )}
                  </section>
                  {commonBlocks.length ? (
                    <section className="cms-group">
                      <h4 className="cms-group-h">Общие блоки</h4>
                      <div className="cms-grid">{commonBlocks.map((b) => blockCard(b, tab, false))}</div>
                    </section>
                  ) : null}
                </>
              )}
            </>
          ) : (
            <div className="cms-site">
              <p className="cms-sum">Страниц: {pagesWithBlocks.length} · Блоков: {totalBlocks} · Файлов: {site.files.length}</p>

              <section className="cms-box">
                <h3 className="cms-box-h">Сайт</h3>
                <div className="cms-form">
                  <Field
                    label="Название сайта"
                    value={draftTitle}
                    onChange={(v) => setDraft('title', v)}
                    onCommit={(v) => commitField('title', v, (x) => patchSettings({ title: x }, 'cms: название сайта'), settings.title)}
                    placeholder="Например, Студия"
                    maxLength={80}
                  />
                  <Field
                    label="Описание сайта"
                    value={draftDescription}
                    onChange={(v) => setDraft('description', v)}
                    onCommit={(v) => commitField('description', v, (x) => patchSettings({ description: x }, 'cms: описание сайта'), settings.description)}
                    placeholder="Коротко о том, чем занимается компания"
                    maxLength={160}
                    counter={160}
                    textarea
                    rows={2}
                    wide
                  />
                  <label className="cms-field">
                    <span>Язык</span>
                    <select value={settings.lang === 'en' ? 'en' : 'ru'} onChange={(e) => patchSettings({ lang: e.target.value }, 'cms: язык сайта')}>
                      <option value="ru">Русский (ru)</option>
                      <option value="en">English (en)</option>
                    </select>
                  </label>
                  <Field
                    label="Адрес сайта"
                    value={draftSiteUrl}
                    onChange={(v) => setDraft('siteUrl', v)}
                    onCommit={(v) => commitField('siteUrl', v, (x) => patchSettings({ siteUrl: x }, 'cms: адрес сайта'), settings.siteUrl)}
                    placeholder="https://example.by"
                    inputMode="url"
                    hint="Для canonical, sitemap.xml и robots.txt"
                  />
                  <div className="cms-field cms-field-wide">
                    <span>Фавикон</span>
                    <div className="cms-favicon">
                      <img
                        src={settings.favicon || siteFavicon(settings.title || 'Сайт', { accent: settings.theme.accent })}
                        alt=""
                        width={24}
                        height={24}
                      />
                      <label className="cms-ghost cms-upload">
                        <Icon name="image" size={15} /> {settings.favicon ? 'Заменить' : 'Загрузить'}
                        <input type="file" accept="image/svg+xml,image/png,image/jpeg,image/webp,image/x-icon" onChange={onFavicon} hidden />
                      </label>
                      {settings.favicon ? (
                        <button className="cms-ghost" onClick={() => patchSettings({ favicon: '' }, 'cms: убрать фавикон')}>Убрать</button>
                      ) : null}
                      <small className="cms-hint">
                        {settings.favicon ? 'SVG или PNG до 200 КБ' : 'Пока буква названия на акценте темы · можно загрузить свой SVG или PNG до 200 КБ'}
                      </small>
                    </div>
                  </div>
                </div>
              </section>

              <section className="cms-box">
                <h3 className="cms-box-h">Оформление</h3>
                <div className="cms-chips" role="group" aria-label="Тема сайта">
                  <button
                    className={'pm-chip cms-chip' + (theme.preset === 'tor-dark' ? ' is-on' : '')}
                    aria-pressed={theme.preset === 'tor-dark'}
                    onClick={() => setThemePreset('tor-dark')}
                  >Тёмная</button>
                  <button
                    className={'pm-chip cms-chip' + (theme.preset === 'light' ? ' is-on' : '')}
                    aria-pressed={theme.preset === 'light'}
                    onClick={() => setThemePreset('light')}
                  >Светлая</button>
                  <button
                    className={'pm-chip cms-chip' + (theme.preset === 'custom' ? ' is-on' : '')}
                    aria-pressed={theme.preset === 'custom'}
                    onClick={() => setThemePreset('custom')}
                  >Своя</button>
                </div>
                <div className="cms-colors">
                  <div className="cms-color">
                    <span>Акцент</span>
                    <input type="color" value={hex6(theme.accent)} aria-label="Акцент: цвет" onChange={(e) => setThemeColor('accent', e.target.value)} />
                    <input
                      className="cms-hex"
                      value={draft('theme:accent', theme.accent)}
                      maxLength={7}
                      spellCheck={false}
                      onChange={(e) => setDraft('theme:accent', e.target.value)}
                      onBlur={(e) => {
                        const v = e.target.value.trim();
                        clearDraft('theme:accent');
                        if (isCmsColor(v) && v.toUpperCase() !== theme.accent.toUpperCase()) setThemeColor('accent', v);
                      }}
                      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLElement).blur(); }}
                    />
                  </div>
                  {theme.preset === 'custom' ? (
                    <>
                      <div className="cms-color">
                        <span>Фон</span>
                        <input type="color" value={hex6(theme.bg)} aria-label="Фон: цвет" onChange={(e) => setThemeColor('bg', e.target.value)} />
                        <input
                          className="cms-hex"
                          value={draft('theme:bg', theme.bg)}
                          maxLength={7}
                          spellCheck={false}
                          onChange={(e) => setDraft('theme:bg', e.target.value)}
                          onBlur={(e) => {
                            const v = e.target.value.trim();
                            clearDraft('theme:bg');
                            if (isCmsColor(v) && v.toUpperCase() !== theme.bg.toUpperCase()) setThemeColor('bg', v);
                          }}
                          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLElement).blur(); }}
                        />
                      </div>
                      <div className="cms-color">
                        <span>Текст</span>
                        <input type="color" value={hex6(theme.text)} aria-label="Текст: цвет" onChange={(e) => setThemeColor('text', e.target.value)} />
                        <input
                          className="cms-hex"
                          value={draft('theme:text', theme.text)}
                          maxLength={7}
                          spellCheck={false}
                          onChange={(e) => setDraft('theme:text', e.target.value)}
                          onBlur={(e) => {
                            const v = e.target.value.trim();
                            clearDraft('theme:text');
                            if (isCmsColor(v) && v.toUpperCase() !== theme.text.toUpperCase()) setThemeColor('text', v);
                          }}
                          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLElement).blur(); }}
                        />
                      </div>
                    </>
                  ) : null}
                </div>
                <label className="cms-field">
                  <span>Шрифты</span>
                  <select value={fontsValue} onChange={(e) => setFonts(e.target.value)}>
                    <option value="unbounded-golos">Unbounded + Golos Text</option>
                    <option value="manrope-golos">Manrope + Golos Text</option>
                    <option value="system">Системные (без Google Fonts)</option>
                  </select>
                </label>
              </section>

              <section className="cms-box">
                <h3 className="cms-box-h">Контакты и соцсети</h3>
                <div className="cms-form">
                  {([
                    ['phone', 'Телефон', 'tel', '+375 (29) 123-45-67'],
                    ['email', 'Почта', 'email', 'hello@studio.by'],
                    ['address', 'Адрес', 'text', 'Город, улица, дом'],
                    ['hours', 'Часы работы', 'text', 'Пн–Пт, 10:00–19:00']
                  ] as const).map(([key, label, mode, ph]) => (
                    <Field
                      key={key}
                      label={label}
                      value={draft('contact:' + key, settings.contacts[key])}
                      onChange={(v) => setDraft('contact:' + key, v)}
                      onCommit={(v) =>
                        commitField(
                          'contact:' + key,
                          v,
                          (x) => patchSettings({ contacts: { ...settings.contacts, [key]: x } }, 'cms: контакты'),
                          settings.contacts[key]
                        )
                      }
                      placeholder={ph}
                      inputMode={mode}
                      maxLength={120}
                    />
                  ))}
                </div>
                <div className="cms-soc">
                  <div className="cms-soc-head">
                    <span>Соцсети</span>
                    <button
                      className="cms-ghost cms-ghost-s"
                      disabled={rows.length >= MAX_SOCIALS}
                      onClick={() => setRows([...rows, { label: '', url: '' }], false)}
                    >
                      <Icon name="plus" size={14} /> Добавить соцсеть
                    </button>
                  </div>
                  {rows.length ? (
                    rows.map((s, i) => (
                      <div className="cms-soc-row" key={i}>
                        <input
                          value={draft('soc:' + i + ':label', s.label)}
                          placeholder="Название"
                          maxLength={30}
                          aria-label={'Соцсеть ' + (i + 1) + ': название'}
                          onChange={(e) => {
                            const next = rows.map((x, j) => (j === i ? { ...x, label: e.target.value } : x));
                            setRows(next, false);
                            setDraft('soc:' + i + ':label', e.target.value);
                          }}
                          onBlur={(e) => {
                            clearDraft('soc:' + i + ':label');
                            const next = rows.map((x, j) => (j === i ? { ...x, label: e.target.value } : x));
                            setRows(next, true);
                          }}
                        />
                        <input
                          value={draft('soc:' + i + ':url', s.url)}
                          placeholder="https://t.me/…"
                          maxLength={300}
                          inputMode="url"
                          aria-label={'Соцсеть ' + (i + 1) + ': ссылка'}
                          onChange={(e) => {
                            const next = rows.map((x, j) => (j === i ? { ...x, url: e.target.value } : x));
                            setRows(next, false);
                            setDraft('soc:' + i + ':url', e.target.value);
                          }}
                          onBlur={(e) => {
                            clearDraft('soc:' + i + ':url');
                            const next = rows.map((x, j) => (j === i ? { ...x, url: e.target.value } : x));
                            setRows(next, true);
                          }}
                        />
                        <button
                          className="cms-row-x"
                          aria-label={'Удалить соцсеть ' + (i + 1)}
                          onClick={() => setRows(rows.filter((_, j) => j !== i), true)}
                        >
                          <Icon name="trash" size={15} />
                        </button>
                      </div>
                    ))
                  ) : (
                    <p className="cms-empty">Соцсети не заданы — в подвале и контактах ничего не выводится.</p>
                  )}
                  {rows.some((s) => s.url.trim() && !isSocialUrl(s.url)) ? (
                    <small className="cms-hint cms-hint-warn">Ссылка не принята — нужен адрес https://…, mailto: или tel:.</small>
                  ) : null}
                  <small className="cms-hint">Телефон, почта, адрес и часы подставляются в блоки «Контакты и форма» и «Подвал», пока их не поменяли на доске. Соцсети показываются в подвале и контактах.</small>
                </div>
              </section>

              <section className="cms-box">
                <h3 className="cms-box-h">Стартовый набор</h3>
                <div className="cms-tpl">
                  {CMS_TEMPLATES.map((t) => {
                    const miss = cmsTemplateMissing(doc, t.id).length;
                    return (
                      <button
                        key={t.id}
                        className="cms-ghost cms-tpl-btn"
                        disabled={miss === 0}
                        title={t.hint}
                        onClick={() => applyTemplate(t.id)}
                      >
                        {t.name}
                        <i>{miss > 0 ? '+' + miss : 'Уже собрано'}</i>
                      </button>
                    );
                  })}
                </div>
                <small className="cms-hint">Добавляет только недостающие блоки: уже стоящие на доске не трогает и не дублирует.</small>
              </section>

              <section className="cms-box">
                <h3 className="cms-box-h">Проверка</h3>
                {warnings.length ? (
                  <ul className="cms-warns">
                    {shownWarnings.map((w, i) => {
                      const canOpen = !!w.page && (w.page === 'home' || byPage[w.page].length > 0);
                      return (
                      <li key={w.code + ':' + i}>
                        <button
                          className={'cms-warn' + (w.level === 'error' ? ' is-err' : '') + (canOpen ? ' is-link' : '')}
                          disabled={!canOpen}
                          onClick={() => {
                            if (!w.page || !canOpen) return;
                            pendingHash.current = '';
                            setPreviewPage(w.page);
                          }}
                        >
                          <Icon name={w.level === 'error' ? 'alert' : 'check'} size={14} />
                          <span>{w.message}</span>
                        </button>
                      </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="cms-empty">Замечаний нет — сайт готов к сборке.</p>
                )}
                {warnings.length > shownWarnings.length ? (
                  <small className="cms-hint">ещё {warnings.length - shownWarnings.length}</small>
                ) : null}
              </section>

              <div className="cms-actions">
                <button className="cms-primary" onClick={downloadSite} disabled={boardEmpty} title={boardEmpty ? 'Сначала вставьте хотя бы один блок' : undefined}>
                  <Icon name="download" size={17} /> Скачать сайт .zip
                </button>
                <button className="cms-ghost" onClick={onOpenEditor}>
                  <Icon name="grid" size={15} /> Открыть макет
                </button>
                <span className="cms-files">Файлы: {site.files.map((f) => f.name).join(', ')}</span>
              </div>
              {boardEmpty ? <small className="cms-hint cms-hint-warn">Сначала вставьте хотя бы один блок</small> : null}

              {CMS_PAGES.map((p) => {
                const frames = byPage[p.id];
                const meta = settings.pages[p.id] ?? {};
                const pageMissing = cmsTemplateMissing(doc, 'site', p.id).length;
                const menuTitle = meta.title ?? '';
                const metaDesc = meta.description ?? '';
                return (
                  <section key={p.id} className="cms-page">
                    <header>
                      <h3>{p.title} <small>{p.file}</small></h3>
                      <span className="cms-count">{frames.length}</span>
                      {p.id !== 'home' ? (
                        <button className="cms-ghost cms-ghost-s" disabled={pageMissing === 0} onClick={() => applyTemplate('site', p.id)}>
                          <Icon name="sparkles" size={14} /> {pageMissing === 0 ? 'Собрана' : 'Собрать страницу · +' + pageMissing}
                        </button>
                      ) : null}
                      <button
                        className="cms-ghost"
                        disabled={!frames.length && p.id !== 'home'}
                        onClick={() => { pendingHash.current = ''; setPreviewPage(p.id); }}
                      >
                        <Icon name="eye" size={15} /> Предпросмотр
                      </button>
                    </header>
                    {frames.length ? (
                      frames.map((f, i) => (
                        <div className="cms-row" key={f.node.id}>
                          <span className="cms-row-n">{i + 1}</span>
                          <span className="cms-row-name">{f.block.name}</span>
                          <div className="cms-row-btns">
                            <button aria-label="Выше" disabled={i === 0} onClick={() => move(f.node.id, -1)}><Icon name="chevronUp" size={16} /></button>
                            <button aria-label="Ниже" disabled={i === frames.length - 1} onClick={() => move(f.node.id, 1)}><Icon name="chevronDown" size={16} /></button>
                            <button aria-label="Удалить" className="cms-del" onClick={() => remove(f.node.id)}><Icon name="trash" size={16} /></button>
                          </div>
                        </div>
                      ))
                    ) : (
                      <p className="cms-empty">Пока пусто — вставь блоки из вкладки «{p.title}».</p>
                    )}
                    <details className="cms-details">
                      <summary>Метаданные страницы</summary>
                      <div className="cms-form">
                        <Field
                          label="Название в меню"
                          value={draft('meta:' + p.id + ':title', menuTitle)}
                          onChange={(v) => setDraft('meta:' + p.id + ':title', v)}
                          onCommit={(v) =>
                            commitField(
                              'meta:' + p.id + ':title',
                              v,
                              (x) => patchSettings({ pages: { [p.id]: { ...meta, title: x } } }, 'cms: название страницы'),
                              menuTitle
                            )
                          }
                          placeholder={cmsPage(p.id).title}
                          maxLength={80}
                        />
                        <Field
                          label="Описание страницы"
                          value={draft('meta:' + p.id + ':desc', metaDesc)}
                          onChange={(v) => setDraft('meta:' + p.id + ':desc', v)}
                          onCommit={(v) =>
                            commitField(
                              'meta:' + p.id + ':desc',
                              v,
                              (x) => patchSettings({ pages: { [p.id]: { ...meta, description: x } } }, 'cms: описание страницы'),
                              metaDesc
                            )
                          }
                          placeholder="Как на главной"
                          maxLength={200}
                          textarea
                          rows={2}
                          wide
                        />
                      </div>
                      {p.id !== 'home' ? (
                        <label className="cms-check">
                          <input
                            type="checkbox"
                            checked={meta.inMenu !== false}
                            onChange={(e) => patchSettings({ pages: { [p.id]: { ...meta, inMenu: e.target.checked } } }, 'cms: показ страницы в меню')}
                          />
                          <span>Показывать в меню</span>
                        </label>
                      ) : null}
                    </details>
                  </section>
                );
              })}
            </div>
          )}
          {note ? <div className="cms-note">{note}</div> : null}
        </div>

        {previewPage ? (
          <div className="cms-preview">
            <header>
              <b>Предпросмотр</b>
              <div className="cms-prev-chips">
                {pagesWithBlocks.map((id) => (
                  <button
                    key={id}
                    className={'pm-chip cms-chip' + (previewPage === id ? ' is-on' : '')}
                    onClick={() => { pendingHash.current = ''; setPreviewPage(id); }}
                  >
                    {cmsPage(id).title}
                  </button>
                ))}
              </div>
              <button className="cms-x" onClick={() => setPreviewPage(null)} aria-label="Закрыть предпросмотр"><Icon name="plus" size={18} /></button>
            </header>
            <iframe
              ref={frameRef}
              className="cms-frame"
              title={'Предпросмотр: ' + cmsPage(previewPage).title}
              srcDoc={previewHtml}
              onLoad={onFrameLoad}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}
