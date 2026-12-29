import { useEffect, useState } from 'react';
import Icon from './Icon';
import AppNav from './AppNav';
import CmsSheet from './CmsSheet';
import PluginSheet from './PluginSheet';
import { PLUGIN_CMS_ID } from '@panel/core';
import { LIBRARY, type LibCategory, type LibItem } from '../lib/library';
import { STYLE_PRESETS } from '../lib/presets';
import { applyStylePreset } from '../lib/applyPreset';
import { applyPlugin, allPluginsLoaded, type Plugin } from '../lib/plugins';
import { useEditor } from '../state';
import { openAnimStudio } from '../lib/animUi';
import { openBackdrop, openBrandBook, openComposition, openDesignCode, openInsta, openLettering } from '../lib/designUi';
import { updateNode, type SceneNode } from '@panel/core';
import {
  avgRating,
  backfillLiveProjectsFromChats,
  deleteLiveProject,
  ensureForumThread,
  listLiveProjects,
  liveDiscussion,
  liveProjectHtml,
  onLiveProjectsChange,
  rateLiveProject,
  ratingText,
  timesWord,
  type LiveDiscussion,
  type LiveProject
} from '../lib/liveProjects';

interface Props {
  onOpenIntegrations: () => void;
  onOpenEditor: () => void;
  onOpenProjects: () => void;
  onOpenSettings: () => void;
  onBack: () => void;
  onOpenForum: () => void;
  onOpenStorage: () => void;
}

type Tab = 'all' | LibCategory | 'live';

const CATS: { id: Tab; label: string }[] = [
  { id: 'all', label: 'Все' },
  { id: 'live', label: 'Проекты' },
  { id: 'styles', label: 'Стили' },
  { id: 'shaders', label: 'Эффекты' },
  { id: 'photo', label: 'Фото' },
  { id: 'fonts', label: 'Шрифты' },
  { id: 'colors', label: 'Цвет' },
  { id: 'assets', label: 'Ассеты' },
  { id: 'plugins', label: 'Плагины' },
  { id: 'animations', label: 'Анимации' }
];

function detailOf(cat: LibCategory, item: LibItem): string {
  if (cat === 'styles') {
    return 'Направление дизайна: ' + item.hint.toLowerCase() + '. Применится к текущему макету — фон, цвет текста, акцент, скругления и шрифт Helvetica.';
  }
  if (cat === 'shaders') {
    return 'Эффект: ' + item.hint.toLowerCase() + '. Наложится на выделенные блоки, а если ничего не выбрано — на весь макет.';
  }
  if (cat === 'photo') return 'Плагин обработки фото: ' + item.hint.toLowerCase() + '. Скажи агенту, какое фото обработать, — применит приём попиксельно прямо в браузере.';
  if (cat === 'fonts') return 'Плагин подбора шрифта: ' + item.hint.toLowerCase() + '. Агент предложит пару шрифтов, размеры и интервалы под задачу.';
  if (cat === 'colors') return 'Плагин подбора цвета: ' + item.hint.toLowerCase() + '. Агент соберёт палитру и применит её к макету.';
  if (item.plugin === PLUGIN_CMS_ID) {
    return 'Готовые блоки для сайта и сборка: вставляй секции в макет, правь тексты прямо на доске и скачивай готовый адаптивный сайт архивом .zip.';
  }
  if (item.plugin) return 'Плагин Project Tor: ' + (item.detail ?? item.hint) + ' Применится к картинке на доске — последней добавленной.';
  if (item.prompt) return item.hint + '. ' + item.prompt;
  return item.hint;
}

export default function LibraryScreen({ onOpenEditor, onOpenProjects, onOpenSettings, onBack, onOpenForum, onOpenStorage, onOpenIntegrations }: Props) {
  const doc = useEditor((s) => s.doc);
  const commit = useEditor((s) => s.commit);
  const [tab, setTab] = useState<Tab>('all');
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [picked, setPicked] = useState<{ cat: LibCategory; item: LibItem } | null>(null);
  const [cmsOpen, setCmsOpen] = useState(false);
  const [pluginSheet, setPluginSheet] = useState<Plugin | null>(null);
  const [note, setNote] = useState('');
  // ---- Живые проекты из чата ----
  const [live, setLive] = useState<LiveProject[]>(() => listLiveProjects());
  const [mini, setMini] = useState<Record<string, string>>({});
  const [livePicked, setLivePicked] = useState<LiveProject | null>(null);
  const [liveHtml, setLiveHtml] = useState('');
  const [disc, setDisc] = useState<LiveDiscussion | null>(null);
  const [discBusy, setDiscBusy] = useState(false);

  useEffect(() => {
    const refresh = () => setLive(listLiveProjects());
    refresh();
    // Старые ответы чата (блоки html) тоже попадают в хранилище.
    void backfillLiveProjectsFromChats().then(() => setLive(listLiveProjects()));
    return onLiveProjectsChange(refresh);
  }, []);

  // Мини-превью карточек: код страницы подгружаем из базы по мере надобности.
  useEffect(() => {
    let cancelled = false;
    const todo = live.filter((p) => !(p.id in mini)).slice(0, 12);
    if (!todo.length) return;
    void (async () => {
      for (const p of todo) {
        const html = await liveProjectHtml(p.id);
        if (cancelled) return;
        if (html) setMini((m) => (m[p.id] ? m : { ...m, [p.id]: html }));
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live]);

  const openLive = async (p: LiveProject) => {
    setLivePicked(p);
    setLiveHtml('');
    setDisc(null);
    const html = await liveProjectHtml(p.id);
    setLiveHtml(html);
    setDiscBusy(true);
    try {
      setDisc(await liveDiscussion(p));
    } finally {
      setDiscBusy(false);
    }
  };

  const rateLive = (p: LiveProject, stars: number) => {
    const next = rateLiveProject(p.id, stars);
    if (next) {
      setLivePicked(next);
      setLive(listLiveProjects());
    }
  };

  const copyLiveCode = async () => {
    try {
      await navigator.clipboard.writeText(liveHtml);
      setNote('Код страницы скопирован');
    } catch {
      setNote('Не удалось скопировать код');
    }
  };

  const startLiveDiscuss = async (p: LiveProject) => {
    setDiscBusy(true);
    try {
      const res = await ensureForumThread(p);
      if (res.threadId) {
        const fresh = listLiveProjects().find((x) => x.id === p.id) ?? p;
        setLivePicked(fresh);
        setLive(listLiveProjects());
        setDisc(await liveDiscussion(fresh));
      } else {
        setDisc({ available: false, threadId: null, posts: [], error: res.error });
      }
    } finally {
      setDiscBusy(false);
    }
  };

  const removeLive = async (p: LiveProject) => {
    await deleteLiveProject(p.id);
    setLivePicked(null);
    setLive(listLiveProjects());
  };

  useEffect(() => {
    if (!picked) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPicked(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [picked]);

  const q = query.trim().toLowerCase();
  const groups = LIBRARY
    .filter((g) => tab === 'all' || g.category === tab)
    .map((g) => ({
      ...g,
      items: g.items.filter((i) => !q || i.name.toLowerCase().includes(q) || i.hint.toLowerCase().includes(q))
    }))
    .filter((g) => g.items.length);

  const liveFiltered = live.filter(
    (p) =>
      !q ||
      (p.title + ' ' + p.summary + ' ' + p.tags.join(' ') + ' ' + p.source).toLowerCase().includes(q)
  );
  const showLive = tab === 'all' || tab === 'live';
  const liveShown = tab === 'all' ? liveFiltered.slice(0, 4) : liveFiltered;

  const apply = async (cat: LibCategory, item: LibItem) => {
    setPicked(null);
    if (item.plugin === PLUGIN_CMS_ID) {
      setCmsOpen(true);
      return;
    }
    if (item.plugin === 'plug_anim') {
      openAnimStudio();
      return;
    }
    if (item.plugin === 'plug_brandbook') {
      openBrandBook();
      return;
    }
    if (item.plugin === 'plug_design_code') {
      openDesignCode();
      return;
    }
    if (item.plugin === 'plug_composition') {
      openComposition();
      return;
    }
    if (item.plugin === 'plug_backdrop') {
      openBackdrop();
      return;
    }
    if (item.plugin === 'plug_lettering') {
      openLettering();
      return;
    }
    if (item.plugin === 'plug_insta_skill') {
      openInsta();
      return;
    }
    if (item.plugin) {
      try {
        const plugins = await allPluginsLoaded();
        const plugin = plugins.find((p) => p.id === item.plugin);
        if (!plugin) {
          setNote('Плагин не найден');
          return;
        }
        const st = useEditor.getState();
        const before = st.doc;
        const res = await applyPlugin(plugin, before, st.selection);
        // Старый текстовый признак оставлен для совместимости плагинов без params.
        if (res.photoSkip === 'no_image' || res.summary.includes('картинки на доске нет')) {
          setNote('Нужна картинка на доске: добавь фото в редактор и примени плагин ещё раз.');
          return;
        }
        if (res.photoSkip === 'no_selection') {
          setNote('Ничего не выбрано — выдели картинку или переключи плагин на картинку на доске.');
          return;
        }
        const oldIds = new Set(before.nodes.map((n) => n.id));
        const fresh = res.doc.nodes.filter((n) => !oldIds.has(n.id)).map((n) => n.id);
        commit(res.doc, 'плагин: ' + item.name);
        if (fresh.length) useEditor.getState().select(fresh);
        setNote('Плагин «' + item.name + '» применён');
        onOpenEditor();
      } catch (e) {
        setNote('Не вышло: ' + ((e as Error)?.message ?? 'ошибка'));
      }
      return;
    }
    if (cat === 'styles' && item.apply?.kind === 'style' && item.apply.preset) {
      const preset = STYLE_PRESETS.find((p) => p.id === item.apply!.preset);
      if (preset) {
        commit(applyStylePreset(useEditor.getState().doc, preset), 'стиль: ' + item.name);
        setNote('Стиль «' + item.name + '» применён к макету');
      }
      onOpenEditor();
      return;
    }
    if (cat === 'shaders' && item.apply?.gradient) {
      const fill = 'linear-gradient(135deg, ' + item.apply.gradient[0] + ', ' + item.apply.gradient[1] + ')';
      const st = useEditor.getState();
      const ids = st.selection.length ? st.selection : st.doc.nodes.map((n) => n.id);
      let next = st.doc;
      for (const id of ids) {
        next = updateNode(next, id, {
          fill,
          radius: item.apply.radius ?? 16,
          glass: item.apply.glass ?? 0
        } as unknown as Partial<SceneNode>);
      }
      commit(next, 'эффект: ' + item.name);
      setNote('Эффект «' + item.name + '» применён');
      onOpenEditor();
      return;
    }
    onOpenEditor();
  };

  const renderPreview = (cat: LibCategory, item: LibItem, _idx: number) => (
    // У каждой карточки свой GIF: реальный эффект + визуальное объяснение «как это работает».
    // Пока GIF грузится (или если файла нет), виден фото-фон карточки.
    <span className="lb-prev lb-gif" style={item.photo ? { backgroundImage: 'url(' + item.photo + ')' } : undefined}>
      <img
        src={'/gifs/library/' + cat + '-' + item.id + '.gif'}
        alt={item.name + ' — как это работает'}
        loading="lazy"
        decoding="async"
        onError={(e) => {
          (e.currentTarget as HTMLImageElement).style.display = 'none';
        }}
      />
    </span>
  );

  /** Карточка плагина с настройками открывает окно PluginSheet, остальные — прежнее окно карточки. */
  const openCard = async (cat: LibCategory, item: LibItem) => {
    if (item.plugin === PLUGIN_CMS_ID) {
      setCmsOpen(true);
      return;
    }
    if (item.plugin === 'plug_anim') {
      openAnimStudio();
      return;
    }
    if (item.plugin === 'plug_brandbook') {
      openBrandBook();
      return;
    }
    if (item.plugin === 'plug_design_code') {
      openDesignCode();
      return;
    }
    if (item.plugin === 'plug_composition') {
      openComposition();
      return;
    }
    if (item.plugin === 'plug_backdrop') {
      openBackdrop();
      return;
    }
    if (item.plugin === 'plug_lettering') {
      openLettering();
      return;
    }
    if (item.plugin === 'plug_insta_skill') {
      openInsta();
      return;
    }
    if (item.plugin) {
      try {
        const plugins = await allPluginsLoaded();
        const plugin = plugins.find((p) => p.id === item.plugin);
        if (plugin?.params?.length) {
          setPicked(null);
          setPluginSheet(plugin);
          return;
        }
      } catch {
        /* не вышло прочитать библиотеку — покажем обычное окно карточки */
      }
    }
    setPicked({ cat, item });
  };

  const renderCard = (cat: LibCategory, item: LibItem, idx: number) => (
    <button
      key={cat + '-' + item.id}
      className="lb-card"
      onClick={() => void openCard(cat, item)}
    >
      {renderPreview(cat, item, idx)}
      <span className="lb-meta">
        <span className="lb-name">{item.name}</span>
        <span className="lb-hint">{item.hint}</span>
      </span>
    </button>
  );

  /** Карточка живого проекта из чата: мини-превью, оценка, рейтинг, переиспользования. */
  const liveCard = (p: LiveProject) => {
    const avg = avgRating(p);
    return (
      <button key={'live-' + p.id} className="lb-card lb-live-card" onClick={() => void openLive(p)}>
        <span className="lb-prev lb-live-prev">
          {mini[p.id] ? (
            <iframe
              className="lb-live-mini"
              title={'Превью: ' + p.title}
              tabIndex={-1}
              aria-hidden="true"
              loading="lazy"
              sandbox="allow-scripts"
              srcDoc={mini[p.id]}
            />
          ) : null}
        </span>
        <span className="lb-live-score" title="Оценка готовности страницы">
          {p.score}/10
        </span>
        <span className="lb-live-uses" title={'Переиспользован агентом ' + p.uses + ' ' + timesWord(p.uses)}>
          {p.uses} {timesWord(p.uses)}
        </span>
        <span className="lb-meta">
          <span className="lb-name">{p.title}</span>
          <span className="lb-hint">{p.summary}</span>
          <span className="lb-live-stats">
            <span>
              ★ {avg ? avg.toFixed(1).replace('.0', '') + (p.ratingCount ? ' (' + p.ratingCount + ')' : '') : '—'}
            </span>
            <span>использован {p.uses} {timesWord(p.uses)}</span>
          </span>
        </span>
      </button>
    );
  };

  return (
    <div className="pm lb">
      <div className="pm-scroll">
        <div className="pg">
        <header className="st-top">
          <h1>Библиотека</h1>
          <button
            className={'lb-search-btn' + (searchOpen ? ' is-on' : '')}
            onClick={() => setSearchOpen((v) => !v)}
            aria-label="Поиск по библиотеке"
          >
            <Icon name="search" size={20} />
          </button>
        </header>

        {searchOpen ? (
          <div className="pm-search-row">
            <Icon name="search" size={17} />
            <input
              className="pm-search"
              type="search"
              autoFocus
              placeholder="Стили, эффекты, анимации…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        ) : null}

        <div className="lb-chips">
          {CATS.map((c) => (
            <button key={c.id} className={'pm-chip' + (tab === c.id ? ' is-on' : '')} onClick={() => setTab(c.id)}>
              {c.label}
            </button>
          ))}
        </div>

        {showLive && liveShown.length ? (
          <section className="lb-section lb-live-sec">
            <h2 className="lb-h">
              Живые проекты из чата
              <span className="lb-h-count">{liveFiltered.length}</span>
            </h2>
            <div className="lb-grid">{liveShown.map((p) => liveCard(p))}</div>
            {tab === 'all' && liveFiltered.length > liveShown.length ? (
              <button type="button" className="lb-live-more" onClick={() => setTab('live')}>
                Все проекты ({liveFiltered.length})
              </button>
            ) : null}
          </section>
        ) : null}

        {groups.map((g) => (
          <section key={g.category} className="lb-section">
            <h2 className="lb-h">
              {g.title}
              <span className="lb-h-count">{g.items.length}</span>
            </h2>
            <div className="lb-grid">{g.items.map((it, i) => renderCard(g.category, it, i))}</div>
          </section>
        ))}

        {tab === 'live' && !liveFiltered.length ? (
          <div className="pm-empty">
            <Icon name="code" size={26} />
            <p>
              {live.length
                ? 'По запросу «' + query.trim() + '» живых проектов нет.'
                : 'Живых проектов пока нет. Соберите страницу в чате — агент отдаст её блоком html, и она сама появится здесь с оценкой, рейтингом и числом переиспользований.'}
            </p>
            {live.length ? (
              <button className="pm-file" onClick={() => setQuery('')}>
                Сбросить
              </button>
            ) : null}
          </div>
        ) : null}

        {tab !== 'live' && !groups.length && (!showLive || !liveFiltered.length) ? (
          <div className="pm-empty">
            <Icon name="search" size={26} />
            <p>Ничего не найдено по запросу «{query.trim()}».</p>
            <button className="pm-file" onClick={() => { setQuery(''); setTab('all'); }}>
              Сбросить
            </button>
          </div>
        ) : null}

        {note ? <div className="lb-note">{note}</div> : null}
        </div>
      </div>

      <AppNav
        current="library"
        onHome={onBack}
        onProjects={onOpenProjects}
        onStorage={onOpenStorage}
        onForum={onOpenForum}
        onIntegrations={onOpenIntegrations}
        onSettings={onOpenSettings}
        onLibrary={() => {}}
      />

      {cmsOpen ? (
        <CmsSheet onClose={() => setCmsOpen(false)} onOpenEditor={onOpenEditor} />
      ) : null}

      {pluginSheet ? (
        <PluginSheet
          plugin={pluginSheet}
          onClose={() => setPluginSheet(null)}
          onOpenEditor={onOpenEditor}
        />
      ) : null}

      {picked ? (
        <div className="sh-backdrop" onClick={() => setPicked(null)}>
          <div className="sh-sheet" role="dialog" aria-label={picked.item.name} onClick={(e) => e.stopPropagation()}>
            <div className="lb-sheet-prev">
              {renderPreview(picked.cat, picked.item, 0)}
              <button className="sh-close" onClick={() => setPicked(null)} aria-label="Закрыть">
                <Icon name="plus" size={20} />
              </button>
            </div>
            <div className="sh-body">
              <h2 className="sh-title">{picked.item.name}</h2>
              <p className="sh-desc">{detailOf(picked.cat, picked.item)}</p>
              <button className="sh-go" onClick={() => void apply(picked.cat, picked.item)}>
                {picked.item.apply || picked.item.plugin ? 'Применить' : 'Открыть редактор'}
                <Icon name="arrowRight" size={17} />
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {livePicked ? (
        <div className="sh-backdrop" onClick={() => setLivePicked(null)}>
          <div
            className="sh-sheet lb-live-sheet"
            role="dialog"
            aria-label={livePicked.title}
            onClick={(e) => e.stopPropagation()}
          >
            <button className="sh-close" onClick={() => setLivePicked(null)} aria-label="Закрыть">
              <Icon name="plus" size={20} />
            </button>
            <div className="lb-live-stage">
              {liveHtml ? (
                <iframe
                  className="lb-live-frame"
                  title={livePicked.title}
                  sandbox="allow-scripts allow-forms allow-modals allow-popups allow-downloads"
                  srcDoc={liveHtml}
                />
              ) : (
                <div className="lb-live-loading">Загружаю страницу…</div>
              )}
            </div>
            <div className="sh-body">
              <h2 className="sh-title">{livePicked.title}</h2>
              {livePicked.summary ? <p className="sh-desc">{livePicked.summary}</p> : null}
              <div className="lb-live-facts">
                <span>Оценка {livePicked.score}/10</span>
                <span>
                  Переиспользован {livePicked.uses} {timesWord(livePicked.uses)}
                </span>
                {livePicked.author ? <span>Автор: {livePicked.author}</span> : null}
              </div>
              <div className="lb-live-rate">
                <span>Рейтинг: {ratingText(livePicked)}</span>
                <span className="lb-live-stars">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      className={'lb-live-star' + ((livePicked.myRating ?? 0) >= n ? ' on' : '')}
                      title={n + ' из 5'}
                      onClick={() => rateLive(livePicked, n)}
                    >
                      ★
                    </button>
                  ))}
                </span>
              </div>
              {livePicked.tags.length ? (
                <div className="lb-live-tags">
                  {livePicked.tags.map((t) => (
                    <span key={t}>#{t}</span>
                  ))}
                </div>
              ) : null}
              <div className="lb-live-actions">
                <button type="button" className="sh-go" onClick={() => void copyLiveCode()}>
                  Скопировать код
                </button>
                <button
                  type="button"
                  className="insp-btn"
                  disabled={discBusy}
                  onClick={() => void startLiveDiscuss(livePicked)}
                >
                  Обсудить на форуме
                </button>
                {onOpenForum ? (
                  <button type="button" className="insp-btn" onClick={onOpenForum}>
                    Форум
                  </button>
                ) : null}
                <button type="button" className="insp-btn lb-live-del" onClick={() => void removeLive(livePicked)}>
                  Удалить
                </button>
              </div>
              <div className="lb-live-forum">
                {discBusy ? <span>Проверяю обсуждение…</span> : null}
                {!discBusy && disc && !disc.available ? (
                  <span className="lb-live-forum-off">
                    Форум недоступен: нужен запущенный сервер и вход в аккаунт. Проект сохранён в библиотеке.
                    {disc.error ? ' (' + disc.error + ')' : ''}
                  </span>
                ) : null}
                {!discBusy && disc && disc.available && !disc.threadId ? (
                  <span>Обсуждения пока нет — нажмите «Обсудить на форуме», чтобы агенты могли оставить отзыв.</span>
                ) : null}
                {!discBusy && disc && disc.threadId ? (
                  disc.posts.length ? (
                    <ul className="lb-live-posts">
                      {disc.posts.map((post) => (
                        <li key={post.id}>
                          <b>{post.author}</b>: {post.body}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <span>Тема на форуме создана — сообщений пока нет. Агенты могут ответить через live action=discuss.</span>
                  )
                ) : null}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
