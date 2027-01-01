import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from './Icon';
import AppNav from './AppNav';
import ConnectPhoneModal from './ConnectPhoneModal';
import { useCloud } from '../lib/cloud';
import { useEditor } from '../state';
import { loadLocalProjectDoc, localProjects, preserveCurrentWork, setLocalActiveId, cloudThumbs } from '../lib/persist';
import { syncChatScope } from '../lib/chat';
import { clearAiUsage, getAiUsageSummary, subscribeAiUsage } from '../lib/aiUsage';
import {
  clearUsage,
  featureLabel,
  getUsageSummary,
  subscribeUsage,
  toolLabel,
  type UsageSummary
} from '../lib/usageStats';
import {
  getCatalogStats,
  loadCatalogStats,
  onCatalogChange,
  type CatalogStat
} from '../lib/catalogStats';
import { cacheHitPercent, formatCostUsd, formatTokens, formatTokensFull, pluralRu, type AiUsageSummary, type Document } from '@panel/core';

interface Feature {
  key: string;
  icon: string;
  title: string;
  hint: string;
  tone: string;
  gif: string;
  long: string;
}

const FEATURES: Feature[] = [
  {
    key: 'canvas',
    icon: 'cursor',
    title: 'Холст',
    hint: 'Векторный редактор, работает и на телефоне',
    tone: 'pm-t1',
    gif: '/gifs/holst.gif',
    long: 'Векторный редактор прямо в браузере: прямоугольники, эллипсы, линии, текст, группы и выделение рамкой. Работает мышью и пальцем на телефоне — перетаскивание, масштаб и направляющие как в настольных редакторах, а макет сохраняется сам.'
  },
  {
    key: 'agent',
    icon: 'sparkles',
    title: 'Агент',
    hint: 'Описываешь задачу — макет меняется сам',
    tone: 'pm-t3',
    gif: '/gifs/agent.gif',
    long: 'Опиши задачу словами — агент сам добавит и поправит блоки на макете, подберёт отступы и покажет каждый шаг. Можно приложить выделенные объекты и вести диалог с агентом, пока результат не устроит.'
  },
  {
    key: 'layout',
    icon: 'layers',
    title: 'Раскладка',
    hint: 'Блоки встают на место сами',
    tone: 'pm-t4',
    gif: '/gifs/layout.gif',
    long: 'Контейнеры с авто-раскладкой сами расставляют дочерние блоки: в строку или колонку, с промежутками, отступами и выравниванием. Поменял текст или размер — соседи встанут на место, и ничего не налезает друг на друга.'
  },
  {
    key: 'photo',
    icon: 'flask',
    title: 'Фото',
    hint: 'Ретушь, удаление фона, перекраска',
    tone: 'pm-t6',
    gif: '/gifs/photo.gif',
    long: 'Фильтры и попиксельная работа с фото прямо в браузере: перекраска выбранного оттенка (например, зелёного в синий), сдвиг тона, смешивание каналов, ретушь и стилизация. Картинки можно загружать по ссылке или с устройства.'
  },
  {
    key: 'plugins',
    icon: 'command',
    title: 'Заготовки',
    hint: 'Свои блоки и подходы агента',
    tone: 'pm-t5',
    gif: '/gifs/plugins.gif',
    long: 'Библиотека готовых блоков и подходов агента: удачные секции можно сохранить как заготовку и вставлять в новые макеты одним нажатием. Заготовки живут локально и синхронизируются, если подключён аккаунт.'
  },
  {
    key: 'mcp',
    icon: 'monitor',
    title: 'MCP',
    hint: 'Внешние агенты правят макет',
    tone: 'pm-t2',
    gif: '/gifs/mcp.gif',
    long: 'Внешние агенты и инструменты подключаются к Project Tor по MCP: читают текущий макет и правят узлы, пока редактор открыт в браузере. Так Claude, Cursor или собственный бот могут работать с вашим дизайном.'
  }
];

const STEPS = ['Открыл', 'Описал', 'Агент правит', 'Отдал'];

const WEEKDAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
/** Подпись столбика: день недели по локальной дате YYYY-MM-DD. */
function dayLabel(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  if (!y || !m || !d) return '';
  return WEEKDAYS[new Date(y, m - 1, d).getDay()] ?? '';
}

function ago(ts: number): string {
  const d = Date.now() - ts;
  const m = Math.floor(d / 60000);
  if (m < 1) return 'только что';
  if (m < 60) return m + ' мин назад';
  const h = Math.floor(m / 60);
  if (h < 24) return h + ' ч назад';
  const days = Math.floor(h / 24);
  return days === 1 ? 'вчера' : days + ' дн назад';
}

export default function Landing({
  onOpen,
  onOpenSettings,
  onOpenEditor,
  onOpenLibrary,
  onOpenForum,
  onOpenStorage,
  onOpenIntegrations,
  onFeature
}: {
  onOpen: () => void;
  onOpenSettings: () => void;
  onOpenEditor: () => void;
  onOpenLibrary: () => void;
  onOpenForum: () => void;
  onOpenStorage: () => void;
  onOpenIntegrations: () => void;
  onFeature: (key: string) => void;
}) {
  const cloud = useCloud();
  const commit = useEditor((s) => s.commit);
  const loadDoc = useEditor((s) => s.loadDoc);
  const [sheet, setSheet] = useState<Feature | null>(null);
  const [phoneOpen, setPhoneOpen] = useState(false);
  // Подсказка-прямоугольник над/под карточкой возможности: своя траектория у каждой.
  const [tip, setTip] = useState<{ i: number; x: number; y: number; above: boolean; n: number } | null>(null);
  const tipSeq = useRef(0);
  const tipTimer = useRef<number | null>(null);
  const [usage, setUsage] = useState<AiUsageSummary>(() => getAiUsageSummary());
  const [confirmClear, setConfirmClear] = useState(false);
  const [catalog, setCatalog] = useState<CatalogStat[]>(() => getCatalogStats());
  const [useStats, setUseStats] = useState<UsageSummary>(() => getUsageSummary());
  const [confirmUseClear, setConfirmUseClear] = useState(false);

  useEffect(() => {
    void cloud.refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const sync = () => setUsage(getAiUsageSummary());
    sync();
    const off = subscribeAiUsage(sync);
    // Мини-чат живёт в отдельном окне и пишет расход туда же: обновляем итоги,
    // когда окно снова получает фокус (событие storage в Tauri может не прийти).
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      off();
      window.removeEventListener('focus', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, []);

  useEffect(() => {
    let alive = true;
    const sync = () => {
      if (alive) setCatalog(getCatalogStats());
    };
    sync();
    void loadCatalogStats().then(sync);
    const off = onCatalogChange(sync);
    return () => {
      alive = false;
      off();
    };
  }, []);

  useEffect(() => {
    const sync = () => setUseStats(getUsageSummary());
    sync();
    return subscribeUsage(sync);
  }, []);

  useEffect(() => {
    if (!sheet) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSheet(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sheet]);

  const hideTip = () => {
    if (tipTimer.current !== null) {
      window.clearTimeout(tipTimer.current);
      tipTimer.current = null;
    }
    setTip(null);
  };

  const showTip = (i: number, el: HTMLElement) => {
    if (tipTimer.current !== null) {
      window.clearTimeout(tipTimer.current);
      tipTimer.current = null;
    }
    const r = el.getBoundingClientRect();
    // Кнопки верхнего ряда показывают подсказку под собой, остальные — над собой;
    // если у края экрана места не хватает, сторона меняется на противоположную.
    let cols = 0;
    const row = el.parentElement;
    if (row) {
      for (const c of Array.from(row.children)) {
        const cr = (c as HTMLElement).getBoundingClientRect();
        if (Math.abs(cr.top - r.top) < 6) cols += 1;
      }
    }
    const firstRow = cols > 0 && i < cols;
    let above = !firstRow;
    if (above && r.top < 70) above = false;
    else if (!above && window.innerHeight - r.bottom < 70) above = true;
    const half = Math.min(180, window.innerWidth / 2 - 6);
    const x = Math.min(Math.max(r.left + r.width / 2, half), window.innerWidth - half);
    tipSeq.current += 1;
    setTip({ i, x, y: above ? r.top - 10 : r.bottom + 10, above, n: tipSeq.current });
  };

  // Подсказка привязана к кнопке на экране: при прокрутке, ресайзе или уходе
  // с экрана убираем её, чтобы не висела в стороне.
  useEffect(() => {
    if (!tip) return;
    const off = () => setTip(null);
    window.addEventListener('scroll', off, true);
    window.addEventListener('resize', off);
    return () => {
      window.removeEventListener('scroll', off, true);
      window.removeEventListener('resize', off);
    };
  }, [tip !== null]);

  useEffect(
    () => () => {
      if (tipTimer.current !== null) window.clearTimeout(tipTimer.current);
    },
    []
  );

  const locals = useMemo(() => localProjects(), []);
  const lastLocal = useMemo(
    () => [...locals].sort((a, b) => b.updated_at - a.updated_at)[0],
    [locals]
  );
  const lastCloud = cloud.projects[0];
  const cloudTh = cloudThumbs();

  const total = locals.length + cloud.projects.length;

  const cont =
    lastLocal && lastLocal.updated_at >= (lastCloud?.updated_at ?? 0)
      ? { kind: 'local' as const, id: lastLocal.id, title: lastLocal.title, ts: lastLocal.updated_at, thumb: lastLocal.thumb }
      : lastCloud
        ? { kind: 'cloud' as const, id: lastCloud.id, title: lastCloud.title, ts: lastCloud.updated_at, thumb: cloudTh[lastCloud.id] }
        : null;

  const openContinue = async () => {
    if (!cont) {
      onOpenEditor();
      return;
    }
    // Не теряем текущую работу: правки активного проекта дописываем,
    // черновик сохраняем отдельным проектом.
    await preserveCurrentWork(useEditor.getState().doc);
    if (cont.kind === 'local') {
      const d = await loadLocalProjectDoc(cont.id);
      if (d) {
        setLocalActiveId(cont.id);
        useCloud.setState({ projectId: null, rev: 0 });
        loadDoc(d as Document, 'открыт проект');
        syncChatScope();
        onOpenEditor();
        return;
      }
    } else {
      const d = await cloud.open(cont.id);
      if (d) {
        setLocalActiveId(null);
        loadDoc(d, 'открыт проект');
        syncChatScope();
        onOpenEditor();
        return;
      }
    }
    onOpenEditor();
  };

  return (
    <div className="hm">
      <div className="hm-scroll">
        <div className="pg">
        <section className="hm-hero">
          <h1>Агентный векторный редактор</h1>
          <span>макет правит себя сам</span>
          {total > 0 ? (
            <div className="hm-count">
              {total} {total === 1 ? 'проект' : total < 5 ? 'проекта' : 'проектов'}
              {cloud.projects.length ? ' · ' + cloud.projects.length + ' в облаке' : ' · локально'}
            </div>
          ) : null}
        </section>

        <button type="button" className="hm-connect" onClick={() => setPhoneOpen(true)}>
          <span className="hm-connect-ic">
            <Icon name="phone" size={20} />
          </span>
          <span className="hm-connect-text">
            <b>Устройства аккаунта</b>
            <em>Компьютер, телефон и браузер в одном списке — синхронизация и подключение в один клик</em>
          </span>
          <Icon name="arrowRight" size={18} />
        </button>

        {cont ? (
          <button className="pm-row hm-continue" onClick={() => void openContinue()}>
            <span className="pm-thumb pm-t4">
              {cont.thumb ? <img src={cont.thumb} alt="" /> : <Icon name="play" size={26} />}
            </span>
            <span className="hm-continue-text">
              <span className="hm-continue-label">Продолжить</span>
              <span className="hm-continue-name">{cont.title}</span>
              <span className="hm-continue-meta">{ago(cont.ts)}</span>
            </span>
            <span className="hm-continue-go">
              <Icon name="arrowRight" size={20} />
            </span>
          </button>
        ) : null}

        <div className="pm-rows">
          {FEATURES.map((f, i) => (
            <button
              key={f.title}
              className="pm-row"
              onClick={() => {
                hideTip();
                setSheet(f);
              }}
              onMouseEnter={(e) => showTip(i, e.currentTarget)}
              onMouseLeave={hideTip}
              onFocus={(e) => showTip(i, e.currentTarget)}
              onBlur={hideTip}
              onPointerDown={(e) => {
                if (e.pointerType !== 'mouse') {
                  showTip(i, e.currentTarget);
                  if (tipTimer.current !== null) window.clearTimeout(tipTimer.current);
                  tipTimer.current = window.setTimeout(() => setTip(null), 950);
                }
              }}
            >
              <span className={'pm-thumb ' + f.tone}>
                <Icon name={f.icon} size={24} />
              </span>
              <span className="hm-feat-text">
                <span className="pm-row-name">{f.title}</span>
                <span className="hm-feat-hint">{f.hint}</span>
              </span>
            </button>
          ))}
        </div>

        <section className="hm-section hm-ai">
          <div className="hm-ai-head">
            <h2 className="pm-h">Использование ИИ</h2>
            {usage.all.requests > 0 ? (
              confirmClear ? (
                <span className="hm-ai-confirm">
                  <button
                    className="hm-ai-link is-danger"
                    onClick={() => {
                      clearAiUsage();
                      setConfirmClear(false);
                    }}
                  >
                    Сбросить
                  </button>
                  <button className="hm-ai-link" onClick={() => setConfirmClear(false)}>
                    Отмена
                  </button>
                </span>
              ) : (
                <button className="hm-ai-link" onClick={() => setConfirmClear(true)}>
                  Сбросить
                </button>
              )
            ) : null}
          </div>

          <div className="hm-ai-stage">
            <img className="hm-ai-mascot" src="/brand/ai-mascot.png" alt="" aria-hidden="true" draggable={false} />
          {usage.all.requests === 0 ? (
            <div className="hm-ai-empty">
              <span className="hm-ai-empty-ico">
                <Icon name="sparkles" size={22} />
              </span>
              <div>
                <p className="hm-ai-empty-title">Пока пусто</p>
                <p className="hm-ai-empty-text">
                  Задай задачу агенту в редакторе — здесь появятся потраченные токены, число запросов и любимые модели.
                </p>
              </div>
            </div>
          ) : (
            <div className="hm-ai-card">
              <div className="hm-ai-top">
                <div className="hm-ai-total">
                  <span className="hm-ai-total-label">Токенов всего</span>
                  <span className="hm-ai-total-num" title={formatTokensFull(usage.all.totalTokens) + ' токенов'}>
                    {formatTokens(usage.all.totalTokens)}
                  </span>
                  <span className="hm-ai-total-sub">
                    {formatTokens(usage.all.promptTokens)} на вход · {formatTokens(usage.all.completionTokens)} на выход
                  </span>
                </div>
                <div className="hm-ai-stats">
                  <div className="hm-ai-stat">
                    <span className="hm-ai-stat-num">{formatTokens(usage.today.totalTokens)}</span>
                    <span className="hm-ai-stat-label">сегодня</span>
                  </div>
                  <div className="hm-ai-stat">
                    <span className="hm-ai-stat-num">{formatTokens(usage.week.totalTokens)}</span>
                    <span className="hm-ai-stat-label">за 7 дней</span>
                  </div>
                  <div className="hm-ai-stat">
                    <span className="hm-ai-stat-num">{usage.all.requests}</span>
                    <span className="hm-ai-stat-label">
                      {pluralRu(usage.all.requests, 'запрос', 'запроса', 'запросов')}
                    </span>
                  </div>
                  <div
                    className="hm-ai-stat"
                    title={
                      'Оценка расходов по тарифам моделей: сегодня ' +
                      formatCostUsd(usage.today.costUsd) +
                      ' · за 7 дней ' +
                      formatCostUsd(usage.week.costUsd) +
                      ' · за всё время ' +
                      formatCostUsd(usage.all.costUsd) +
                      ' · локальные и бесплатные модели — $0'
                    }
                  >
                    <span className="hm-ai-stat-num" data-ai="cost">
                      {formatCostUsd(usage.all.costUsd)}
                    </span>
                    <span className="hm-ai-stat-label">расходы</span>
                  </div>
                  <div
                    className="hm-ai-stat"
                    title={
                      usage.all.cacheReadTokens
                        ? formatTokensFull(usage.all.cacheReadTokens) +
                          ' из ' +
                          formatTokensFull(usage.all.promptTokens) +
                          ' входных токенов прочитано из кэша' +
                          (usage.all.cacheWriteTokens
                            ? ' · записано в кэш: ' + formatTokensFull(usage.all.cacheWriteTokens)
                            : '')
                        : 'Провайдер пока не сообщал токены из кэша'
                    }
                  >
                    <span className="hm-ai-stat-num" data-ai="cache-hit">
                      {cacheHitPercent(usage.all)}%
                    </span>
                    <span className="hm-ai-stat-label">кэш-хит</span>
                  </div>
                </div>
              </div>

              <div className="hm-ai-body">
                <div className="hm-ai-bars" aria-label="Токены по дням за неделю">
                  {usage.days.map((d, i) => {
                    const max = Math.max(1, ...usage.days.map((x) => x.totalTokens));
                    const h = d.totalTokens ? Math.max(8, Math.round((d.totalTokens / max) * 100)) : 0;
                    const today = i === usage.days.length - 1;
                    const tip = d.totalTokens
                      ? formatTokensFull(d.totalTokens) +
                        ' токенов · ' +
                        d.requests +
                        ' ' +
                        pluralRu(d.requests, 'запрос', 'запроса', 'запросов') +
                        (d.cacheReadTokens ? ' · кэш ' + cacheHitPercent(d) + '%' : '') +
                        (d.costUsd ? ' · ' + formatCostUsd(d.costUsd) : '')
                      : 'нет запросов';
                    return (
                      <div key={d.day} className={'hm-ai-bar' + (today ? ' is-today' : '')} title={tip}>
                        <span className="hm-ai-bar-track">
                          <span className="hm-ai-bar-fill" style={{ height: h + '%' }} />
                        </span>
                        <span className="hm-ai-bar-label">{today ? 'сег' : dayLabel(d.day)}</span>
                      </div>
                    );
                  })}
                </div>

                <div className="hm-ai-cols">
                  <div className="hm-ai-col">
                    <div className="hm-ai-col-title">По моделям</div>
                    {usage.byModel.slice(0, 4).map((m) => {
                      const share = usage.all.totalTokens
                        ? Math.max(3, Math.round((m.totalTokens / usage.all.totalTokens) * 100))
                        : 0;
                      return (
                        <div
                          key={m.key}
                          className="hm-ai-item"
                          title={
                            m.label +
                            ' · ' +
                            formatTokensFull(m.totalTokens) +
                            ' токенов' +
                            (m.cacheReadTokens ? ' · кэш ' + cacheHitPercent(m) + '%' : '') +
                            (m.costUsd ? ' · ≈ ' + formatCostUsd(m.costUsd) : '')
                          }
                        >
                          <div className="hm-ai-item-row">
                            <span className="hm-ai-item-name">{m.label}</span>
                            <span className="hm-ai-item-val">{formatTokens(m.totalTokens)}</span>
                          </div>
                          <span className="hm-ai-item-track">
                            <span className="hm-ai-item-fill" style={{ width: share + '%' }} />
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  <div className="hm-ai-col">
                    <div className="hm-ai-col-title">По агентам</div>
                    {usage.byAgent.slice(0, 4).map((a) => {
                      const share = usage.all.totalTokens
                        ? Math.max(3, Math.round((a.totalTokens / usage.all.totalTokens) * 100))
                        : 0;
                      return (
                        <div key={a.key} className="hm-ai-item" title={a.label + ' · ' + formatTokensFull(a.totalTokens) + ' токенов'}>
                          <div className="hm-ai-item-row">
                            <span className="hm-ai-item-name">{a.label}</span>
                            <span className="hm-ai-item-val">{formatTokens(a.totalTokens)}</span>
                          </div>
                          <span className="hm-ai-item-track">
                            <span className="hm-ai-item-fill" style={{ width: share + '%' }} />
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {usage.all.estimated > 0 ? (
                <p className="hm-ai-note">
                  {usage.all.estimated} {pluralRu(usage.all.estimated, 'запрос оценён', 'запроса оценены', 'запросов оценены')} по длине
                  текста: провайдер не прислал точные токены.
                </p>
              ) : null}
            </div>
          )}
          </div>
        </section>

        <section className="hm-section hm-us">
          <h2 className="pm-h">Что разработано</h2>
          <div className="hm-us-cats">
            {catalog.map((c) => (
              <div key={c.key} className="hm-us-cat" data-us="cat" data-cat={c.key} title={c.hint}>
                <span className="hm-us-cat-top">
                  <span className="hm-us-cat-ico">
                    <Icon name={c.icon} size={17} />
                  </span>
                  <span className="hm-us-cat-num">{c.total}</span>
                </span>
                <span className="hm-us-cat-label">{c.label}</span>
                <span className="hm-us-cat-sub">
                  {c.custom > 0
                    ? (c.builtin > 0 ? 'встроено ' + c.builtin + ' · своих ' + c.custom : 'своих ' + c.custom)
                    : c.builtin > 0
                      ? c.builtin + ' в комплекте'
                      : 'пока нет'}
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="hm-section hm-us-use">
          <div className="hm-ai-head">
            <h2 className="pm-h">Как это используется</h2>
            {useStats.all.toolCalls + useStats.all.featureUses > 0 ? (
              confirmUseClear ? (
                <span className="hm-ai-confirm">
                  <button
                    className="hm-ai-link is-danger"
                    onClick={() => {
                      clearUsage();
                      setConfirmUseClear(false);
                    }}
                  >
                    Сбросить
                  </button>
                  <button className="hm-ai-link" onClick={() => setConfirmUseClear(false)}>
                    Отмена
                  </button>
                </span>
              ) : (
                <button className="hm-ai-link" onClick={() => setConfirmUseClear(true)}>
                  Сбросить
                </button>
              )
            ) : null}
          </div>

          {useStats.all.toolCalls + useStats.all.featureUses === 0 ? (
            <div className="hm-ai-empty" data-us="empty">
              <span className="hm-ai-empty-ico">
                <Icon name="command" size={22} />
              </span>
              <div>
                <p className="hm-ai-empty-title">Пока пусто</p>
                <p className="hm-ai-empty-text">
                  Открой редактор, задай задачу агенту или загляни в разделы приложения — здесь появятся
                  вызовы инструментов, открытые разделы и любимые возможности.
                </p>
              </div>
            </div>
          ) : (
            <div className="hm-ai-card hm-us-card">
              <div className="hm-ai-top">
                <div className="hm-ai-total">
                  <span className="hm-ai-total-label">Действий всего</span>
                  <span className="hm-ai-total-num" data-us="total">
                    {useStats.all.toolCalls + useStats.all.featureUses}
                  </span>
                  <span className="hm-ai-total-sub">
                    {useStats.all.toolCalls}{' '}
                    {pluralRu(useStats.all.toolCalls, 'вызов', 'вызова', 'вызовов')} инструментов ·{' '}
                    {useStats.all.featureUses}{' '}
                    {pluralRu(useStats.all.featureUses, 'использование', 'использования', 'использований')}{' '}
                    возможностей
                  </span>
                </div>
                <div className="hm-ai-stats">
                  <div className="hm-ai-stat">
                    <span className="hm-ai-stat-num" data-us="today">
                      {useStats.today.toolCalls + useStats.today.featureUses}
                    </span>
                    <span className="hm-ai-stat-label">сегодня</span>
                  </div>
                  <div className="hm-ai-stat">
                    <span className="hm-ai-stat-num" data-us="week">
                      {useStats.week.toolCalls + useStats.week.featureUses}
                    </span>
                    <span className="hm-ai-stat-label">за 7 дней</span>
                  </div>
                  <div className="hm-ai-stat">
                    <span className="hm-ai-stat-num" data-us="days">
                      {useStats.activeDays}
                    </span>
                    <span className="hm-ai-stat-label">
                      {pluralRu(useStats.activeDays, 'день с работой', 'дня с работой', 'дней с работой')}
                    </span>
                  </div>
                </div>
              </div>

              <div className="hm-ai-body">
                <div className="hm-ai-bars" aria-label="Действия по дням за неделю">
                  {useStats.days.map((d, i) => {
                    const totalDay = d.toolCalls + d.featureUses;
                    const max = Math.max(1, ...useStats.days.map((x) => x.toolCalls + x.featureUses));
                    const h = totalDay ? Math.max(8, Math.round((totalDay / max) * 100)) : 0;
                    const today = i === useStats.days.length - 1;
                    const tip = totalDay
                      ? totalDay +
                        ' ' +
                        pluralRu(totalDay, 'действие', 'действия', 'действий') +
                        ' · ' +
                        d.toolCalls +
                        ' ' +
                        pluralRu(d.toolCalls, 'вызов', 'вызова', 'вызовов') +
                        ' · ' +
                        d.featureUses +
                        ' ' +
                        pluralRu(d.featureUses, 'использование', 'использования', 'использований')
                      : 'нет действий';
                    return (
                      <div
                        key={d.day}
                        className={'hm-ai-bar' + (today ? ' is-today' : '')}
                        data-us-day={d.day}
                        title={tip}
                      >
                        <span className="hm-ai-bar-track">
                          <span className="hm-ai-bar-fill" style={{ height: h + '%' }} />
                        </span>
                        <span className="hm-ai-bar-label">{today ? 'сег' : dayLabel(d.day)}</span>
                      </div>
                    );
                  })}
                </div>

                <div className="hm-ai-cols">
                  <div className="hm-ai-col" data-us="tools">
                    <div className="hm-ai-col-title">Инструменты агента</div>
                    {useStats.tools.length === 0 ? (
                      <p className="hm-us-none">Агент ещё не вызывал инструменты.</p>
                    ) : (
                      useStats.tools.slice(0, 6).map((t) => {
                        const maxTool = Math.max(1, useStats.tools[0]?.count ?? 1);
                        const share = Math.max(4, Math.round((t.count / maxTool) * 100));
                        return (
                          <div
                            key={t.key}
                            className="hm-ai-item"
                            data-us-tool={t.key}
                            title={toolLabel(t.key) + ' (' + t.key + ') · ' + t.count}
                          >
                            <div className="hm-ai-item-row">
                              <span className="hm-ai-item-name">{toolLabel(t.key)}</span>
                              <span className="hm-ai-item-val">{t.count}</span>
                            </div>
                            <span className="hm-ai-item-track">
                              <span className="hm-ai-item-fill" style={{ width: share + '%' }} />
                            </span>
                          </div>
                        );
                      })
                    )}
                  </div>
                  <div className="hm-ai-col" data-us="features">
                    <div className="hm-ai-col-title">Возможности приложения</div>
                    {useStats.features.length === 0 ? (
                      <p className="hm-us-none">Разделы и окна ещё не открывались.</p>
                    ) : (
                      useStats.features.slice(0, 6).map((f) => {
                        const maxFeat = Math.max(1, useStats.features[0]?.count ?? 1);
                        const share = Math.max(4, Math.round((f.count / maxFeat) * 100));
                        return (
                          <div
                            key={f.key}
                            className="hm-ai-item"
                            data-us-feature={f.key}
                            title={featureLabel(f.key) + ' (' + f.key + ') · ' + f.count}
                          >
                            <div className="hm-ai-item-row">
                              <span className="hm-ai-item-name">{featureLabel(f.key)}</span>
                              <span className="hm-ai-item-val">{f.count}</span>
                            </div>
                            <span className="hm-ai-item-track">
                              <span className="hm-ai-item-fill" style={{ width: share + '%' }} />
                            </span>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>

        <section className="hm-section">
          <h2 className="pm-h">Как это работает</h2>
          <div className="pm-carousel">
            {STEPS.map((s, i) => (
              <div key={s} className="hm-step">
                <span className="hm-step-num">{i + 1}</span>
                <span className="hm-step-title">{s}</span>
              </div>
            ))}
          </div>
        </section>

        <div className="hm-cta">
          <button className="hm-go" onClick={onOpenEditor}>
            <Icon name="arrowRight" size={18} />
            Открыть редактор
          </button>
        </div>
        </div>
      </div>

      <AppNav
        current="home"
        onHome={() => {}}
        onProjects={onOpen}
        onStorage={onOpenStorage}
        onForum={onOpenForum}
        onIntegrations={onOpenIntegrations}
        onSettings={onOpenSettings}
        onLibrary={onOpenLibrary}
      />

      {phoneOpen ? <ConnectPhoneModal onClose={() => setPhoneOpen(false)} /> : null}

      {tip ? (
        <div
          key={tip.n}
          className={'hm-tip is-route-' + tip.i + (tip.above ? ' is-above' : ' is-below')}
          style={{ left: tip.x + 'px', top: tip.y + 'px' }}
          role="tooltip"
        >
          <span className="hm-tip-in">{FEATURES[tip.i].hint}</span>
        </div>
      ) : null}

      {sheet ? (
        <div className="sh-backdrop" onClick={() => setSheet(null)}>
          <div
            className="sh-sheet"
            role="dialog"
            aria-label={sheet.title}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sh-media">
              <img src={sheet.gif} alt={sheet.title} />
              <button className="sh-close" onClick={() => setSheet(null)} aria-label="Закрыть">
                <Icon name="plus" size={20} />
              </button>
            </div>
            <div className="sh-body">
              <h2 className="sh-title">{sheet.title}</h2>
              <p className="sh-desc">{sheet.long}</p>
              <button
                className="sh-go"
                onClick={() => {
                  const k = sheet.key;
                  setSheet(null);
                  onFeature(k);
                }}
              >
                Открыть
                <Icon name="arrowRight" size={17} />
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
