import { useEffect, useRef, useState } from 'react';
import Icon from './Icon';
import { useCloud } from '../lib/cloud';
import {
  getLocalCtxPref,
  getRuntimePref,
  localApi,
  setLocalCtxPref,
  setRuntimePref,
  type HfFile,
  type HfModelHit,
  type LocalCtxPref,
  type LocalJob,
  type RuntimePref
} from '../lib/localModel';
import { resetLocalContextCache } from '../lib/contextFit';
import {
  CONTEXT_STEPS,
  LOCAL_MODEL_CATALOG,
  LOCAL_MODEL_KINDS,
  RUNTIME_VARIANTS,
  filterLocalModels,
  formatBytes,
  formatCtx,
  gpuLabel,
  isMiniCompatible,
  isReasoningModel,
  localModelKey,
  recommendedRuntimeVariant,
  runtimeVariantOptions,
  runtimeVariantTitle,
  type LocalModelKind,
  type LocalStatus,
  type RuntimeVariant
} from '@panel/core';

/** Короткие подписи категорий для строки с характеристиками. */
const KIND_SHORT: Record<LocalModelKind, string> = {
  text: 'тексты',
  code: 'код',
  reasoning: 'рассуждения'
};

/**
 * Локальные модели: движок, каталог, установка, запуск и выбор модели агента.
 * Встраивается в «Настройки → Локальные модели» и в окно из выбора модели.
 */
export default function LocalModels({ onPicked }: { onPicked?: (file: string) => void }) {
  const setModel = useCloud((s) => s.setModel);
  const chatModel = useCloud((s) => s.chatModel);
  const [status, setStatus] = useState<LocalStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [jobs, setJobs] = useState<Record<string, LocalJob>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  // окно модели: авто (подбор) или выбранное вручную число токенов
  const [ctxPref, setCtxPref] = useState<LocalCtxPref>(() => getLocalCtxPref());
  // движок: авто (по видеокарте) или выбранный вариант (cpu / vulkan / cuda / metal)
  const [runtimePref, setRuntimePrefState] = useState<RuntimePref>(() => getRuntimePref());
  const timer = useRef<number | null>(null);
  // каталог: поиск и фильтры
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<LocalModelKind | 'all'>('all');
  const [toolsOnly, setToolsOnly] = useState(false);
  const [showNoTools, setShowNoTools] = useState(false);
  const [reasoningOnly, setReasoningOnly] = useState(false);
  const [miniOnly, setMiniOnly] = useState(false);
  const [fitOnly, setFitOnly] = useState(false);
  // Hugging Face: поиск и GGUF-файлы
  const [hfQuery, setHfQuery] = useState('');
  const [hfResults, setHfResults] = useState<HfModelHit[]>([]);
  const [hfLoading, setHfLoading] = useState(false);
  const [hfError, setHfError] = useState('');
  const [hfLoaded, setHfLoaded] = useState(false);
  const [hfOpenRepo, setHfOpenRepo] = useState('');
  const [hfFiles, setHfFiles] = useState<
    Record<string, { loading: boolean; error: string; files: HfFile[]; gated: boolean }>
  >({});
  const hfInit = useRef(false);

  const refresh = async () => {
    try {
      const st = await localApi.status();
      setStatus(st);
      setError('');
    } catch (err) {
      setError((err as Error)?.message ?? 'Не удалось связаться с локальным сервером');
    } finally {
      setLoading(false);
    }
  };

  const retry = () => {
    setLoading(true);
    setError('');
    void refresh();
  };

  useEffect(() => {
    void refresh();
    return () => {
      if (timer.current) window.clearInterval(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // следим за задачами установки
  useEffect(() => {
    const active = Object.values(jobs).filter((j) => j.state === 'running');
    if (!active.length) return;
    timer.current = window.setInterval(() => {
      for (const job of active) {
        void localApi
          .job(job.id)
          .then((j) => {
            setJobs((prev) => ({ ...prev, [j.id]: j }));
            if (j.state !== 'running') {
              setBusy('');
              if (j.state === 'error') setError('Установка не удалась: ' + (j.error ?? 'неизвестная ошибка'));
              void refresh();
            }
          })
          .catch(() => undefined);
      }
    }, 700);
    return () => {
      if (timer.current) window.clearInterval(timer.current);
    };
  }, [jobs]);

  const searchHf = async (q: string) => {
    setHfLoading(true);
    setHfError('');
    try {
      const d = await localApi.searchHf(q, 40);
      setHfResults(d.models || []);
      setHfLoaded(true);
    } catch (err) {
      setHfError((err as Error)?.message ?? 'Hugging Face не ответил');
    } finally {
      setHfLoading(false);
    }
  };

  useEffect(() => {
    if (status && !hfInit.current) {
      hfInit.current = true;
      void searchHf('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  const toggleHfRepo = async (repo: string) => {
    if (hfOpenRepo === repo) {
      setHfOpenRepo('');
      return;
    }
    setHfOpenRepo(repo);
    if (hfFiles[repo] && !hfFiles[repo].error) return;
    setHfFiles((prev) => ({ ...prev, [repo]: { loading: true, error: '', files: [], gated: false } }));
    try {
      const d = await localApi.hfFiles(repo);
      setHfFiles((prev) => ({
        ...prev,
        [repo]: { loading: false, error: '', files: d.files || [], gated: !!d.gated }
      }));
    } catch (err) {
      setHfFiles((prev) => ({
        ...prev,
        [repo]: { loading: false, error: (err as Error)?.message ?? 'Не удалось получить файлы', files: [], gated: false }
      }));
    }
  };

  const installHf = async (repo: string, file: string) => {
    const name = file.split('/').pop() || file;
    setBusy('hf:' + name);
    setError('');
    try {
      const job = await localApi.installHf(repo, file);
      setJobs((prev) => ({ ...prev, [job.id]: job }));
    } catch (err) {
      setError((err as Error).message);
      setBusy('');
    }
  };

  const installed = (file: string) => status?.models.some((m) => m.file === file) ?? false;
  const installedModel = (file: string) => status?.models.find((m) => m.file === file);

  const install = async (id: string) => {
    setBusy(id);
    setError('');
    try {
      const job = await localApi.installModel(id);
      setJobs((prev) => ({ ...prev, [job.id]: job }));
    } catch (err) {
      setError((err as Error).message);
      setBusy('');
    }
  };

  const installRuntime = async (variant: RuntimeVariant | 'auto') => {
    setBusy('runtime');
    setError('');
    try {
      const job = await localApi.installRuntime(variant);
      setJobs((prev) => ({ ...prev, [job.id]: job }));
    } catch (err) {
      setError((err as Error).message);
      setBusy('');
    }
  };

  const changeRuntime = (value: string) => {
    const next: RuntimePref = value === 'auto' ? 'auto' : (value as RuntimeVariant);
    setRuntimePrefState(next);
    setRuntimePref(next);
  };

  const serve = async (file: string, ctx: LocalCtxPref = ctxPref) => {
    setBusy(file);
    setError('');
    try {
      await localApi.serve(file, ctx);
      resetLocalContextCache();
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy('');
    }
  };

  // смена окна: запоминаем и, если модель запущена, перезапускаем её с новым окном
  const changeCtx = (value: string) => {
    const next: LocalCtxPref = value === 'auto' ? 'auto' : Number(value);
    setCtxPref(next);
    setLocalCtxPref(next);
    resetLocalContextCache();
    if (status?.serving) void serve(status.serving.file, next);
  };

  const stop = async () => {
    try {
      await localApi.stop();
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const remove = async (file: string) => {
    try {
      await localApi.remove(file);
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const useModel = (file: string) => {
    setModel(localModelKey(file));
    onPicked?.(file);
  };

  const jobOf = (label: string) => Object.values(jobs).find((j) => j.label === label && j.state === 'running');

  const progress = (job: LocalJob | undefined) => {
    if (!job) return null;
    const pct = job.total ? Math.min(100, Math.round((job.received / job.total) * 100)) : 0;
    return (
      <div className="lm-progress">
        <div className="lm-progress-bar" style={{ width: pct + '%' }} />
        <span className="lm-progress-text">
          {formatBytes(job.received)}
          {job.total ? ' из ' + formatBytes(job.total) : ''} · {pct}%
        </span>
      </div>
    );
  };

  // каталог: что показываем при текущем поиске и фильтрах
  const ramGb = status?.ramGb;
  const baseFilter = {
    query,
    toolsOnly,
    reasoningOnly,
    miniOnly,
    maxRamGb: fitOnly ? ramGb : undefined
  };
  // Модели без вызовов инструментов в список не попадают: в мини-чате они всё равно
  // только болтают. Такие прячем за отдельной кнопкой.
  const withTools = (list: typeof LOCAL_MODEL_CATALOG) => (showNoTools ? list : list.filter((m) => m.tools));
  const visible = withTools(filterLocalModels(LOCAL_MODEL_CATALOG, { ...baseFilter, kind }));
  const kindCount = (k: LocalModelKind | 'all') =>
    withTools(filterLocalModels(LOCAL_MODEL_CATALOG, { ...baseFilter, kind: k })).length;
  const noToolsCount = filterLocalModels(LOCAL_MODEL_CATALOG, { ...baseFilter, kind }).filter((m) => !m.tools).length;
  const hasFilters = !!query.trim() || kind !== 'all' || toolsOnly || reasoningOnly || miniOnly || fitOnly || showNoTools;
  const resetFilters = () => {
    setQuery('');
    setKind('all');
    setToolsOnly(false);
    setReasoningOnly(false);
    setMiniOnly(false);
    setFitOnly(false);
    setShowNoTools(false);
  };

  // движок и видеокарта
  const platform = status?.platform ?? 'win-x64';
  const gpu = status?.gpu ?? null;
  const recommended = recommendedRuntimeVariant(platform, gpu);
  const variantOptions = runtimeVariantOptions(platform, gpu);
  const effectiveVariant: RuntimeVariant =
    runtimePref !== 'auto' && variantOptions.includes(runtimePref) ? (runtimePref as RuntimeVariant) : recommended;
  const installedVariant: RuntimeVariant | null = status?.runtimeInstalled ? (status.runtime?.variant ?? 'cpu') : null;
  const runtimeNeedsInstall = !!status && (!status.runtimeInstalled || installedVariant !== effectiveVariant);

  // ручное окно больше обученного окна запущенной модели — движок его урежет
  const servedFile = status?.serving?.file ?? '';
  const servedTrainCtx = status?.serving?.trainCtx || (servedFile ? installedModel(servedFile)?.ctxTrain : undefined) || 0;
  const ctxOverModel = typeof ctxPref === 'number' && servedTrainCtx > 0 && ctxPref > servedTrainCtx;
  const ctxCutDown =
    !!status?.serving?.ctxRequested &&
    !!status?.serving?.ctx &&
    status.serving.ctx < status.serving.ctxRequested;

  // что движок сообщил о видеокарте и KV-кэше (для строки «Запущено»)
  const servingGpu = (() => {
    const s = status?.serving;
    if (!s || !s.variant || s.variant === 'cpu') return '';
    if (!(s.ngl && s.ngl > 0)) return ' · видеокарта не приняла модель — считает процессор';
    const total = s.layers ?? 0;
    const all = !total || s.ngl >= total;
    const layersText = all
      ? total
        ? total + ' из ' + total + ' слоёв'
        : 'все слои'
      : Math.min(s.ngl, total) + ' из ' + total + ' слоёв';
    let out = ' · GPU (' + runtimeVariantTitle(s.variant) + '): ' + layersText + ' на видеокарте';
    if (s.kvOnGpu === true) {
      out += ' · KV-кэш на видеокарте' + (s.kvType === 'q8_0' ? ' (Q8_0)' : '');
    } else if (s.kvOnGpu === false) {
      out += all ? ' · KV-кэш в оперативной памяти' : ' · KV-кэш частично в оперативной памяти';
    } else if (s.kvType === 'q8_0') {
      out += ' · KV-кэш Q8_0';
    }
    if (s.flashAttn) out += ' · Flash Attention';
    return out;
  })();

  return (
    <div className="lm-body">
      {loading && !status && !error ? <div className="lm-loading">Проверяем локальный сервер…</div> : null}

      {!status && error ? (
        <section className="lm-notice" data-lm="offline">
          <div className="lm-notice-title">
            <Icon name="monitor" size={18} />
            Локальные модели работают в приложении Project Tor
          </div>
          <p className="lm-notice-text">{error}</p>
          <ul className="lm-notice-list">
            <li>Модели скачиваются и запускаются на компьютере — внутри приложения Project Tor.</li>
            <li>На сайте в браузере и на телефоне локальных моделей нет: там агент работает на облачной модели.</li>
          </ul>
          <button className="lm-btn" onClick={retry}>
            <Icon name="undo" size={14} />
            Проверить снова
          </button>
        </section>
      ) : null}

      {status ? (
        <>
          {error ? (
            <div className="lm-error" data-lm="error">
              {error}
            </div>
          ) : null}

          <section className="lm-block">
            <h3>Движок</h3>
            <div className="lm-engine">
              <div className="lm-engine-main">
                <Icon name="aim" size={18} />
                <div>
                  <div className="lm-engine-name">llama.cpp</div>
                  <div className="lm-engine-note" data-lm="engine-note">
                    {status.runtimeInstalled
                      ? 'Установлен: ' + runtimeVariantTitle(installedVariant ?? 'cpu') + ' — можно запускать модели'
                      : 'Поставь движок, и модели будут работать без интернета'}
                  </div>
                </div>
              </div>
              <div className="lm-engine-actions">
                {variantOptions.length > 1 ? (
                  <select
                    className="lm-ctx-select"
                    data-lm="engine-variant"
                    value={runtimePref}
                    onChange={(ev) => changeRuntime(ev.target.value)}
                  >
                    <option value="auto">Авто — {runtimeVariantTitle(recommended)}</option>
                    {variantOptions.map((v) => (
                      <option key={v} value={v}>
                        {runtimeVariantTitle(v)}
                      </option>
                    ))}
                  </select>
                ) : null}
                {runtimeNeedsInstall ? (
                  <button
                    className="lm-btn"
                    data-lm="runtime-install"
                    disabled={busy === 'runtime'}
                    onClick={() => void installRuntime(effectiveVariant)}
                  >
                    {busy === 'runtime' ? 'Ставим…' : status.runtimeInstalled ? 'Переключить' : 'Поставить'}
                  </button>
                ) : (
                  <span className="lm-chip is-ok" data-lm="runtime-ok">
                    на месте
                  </span>
                )}
              </div>
            </div>
            <div className="lm-ctx-hint" data-lm="engine-hint">
              {RUNTIME_VARIANTS[effectiveVariant].note}
            </div>
            {progress(jobOf('Движок llama.cpp'))}
            <div className="lm-runtimes">
              {status.runtimes.map((r) => (
                <div key={r.id} className={'lm-runtime' + (r.ready ? ' is-ready' : '')}>
                  <span className="lm-runtime-dot" />
                  <span className="lm-runtime-name">{r.title}</span>
                  <span className="lm-runtime-note">
                    {r.ready ? (r.models.length ? r.models.length + ' мод.' : 'готов') : 'не отвечает'}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="lm-block" data-lm="gpu-block">
            <h3>Видеокарта</h3>
            {gpu && gpu.vendor !== 'unknown' ? (
              <div className="lm-engine">
                <div className="lm-engine-main">
                  <Icon name="grid" size={18} />
                  <div>
                    <div className="lm-engine-name" data-lm="gpu-name">
                      {gpu.name}
                    </div>
                    <div className="lm-engine-note" data-lm="gpu-note">
                      {gpuLabel(gpu).replace(gpu.name, '').replace(/^\s*·\s*/, '')}
                      {gpu.vendor === 'nvidia' && recommended === 'cuda'
                        ? ' · для неё лучше всего движок CUDA'
                        : gpu.vendor === 'nvidia'
                          ? ' · драйвер старый для CUDA — подойдёт Vulkan'
                          : ' · ускорит ответы через Vulkan'}
                    </div>
                  </div>
                </div>
                <span className="lm-chip is-ok">найдена</span>
              </div>
            ) : (
              <div className="lm-engine-note" data-lm="gpu-none">
                Видеокарта не определилась — модель считает процессор. Если видеокарта есть, поставь драйверы: движок
                подхватит её через Vulkan (любая карта) или CUDA (NVIDIA).
              </div>
            )}
          </section>

          {status.serving ? (
            <section className="lm-block">
              <h3>Запущено</h3>
              <div className="lm-engine">
                <div className="lm-engine-main">
                  <Icon name="play" size={18} />
                  <div>
                    <div className="lm-engine-name">{status.serving.model}</div>
                    <div className="lm-engine-note" data-lm="serving-ctx">
                      {status.serving.baseUrl}
                      {status.serving.ctx
                        ? ' · окно ' +
                          formatCtx(status.serving.ctx) +
                          ' (' +
                          status.serving.ctx +
                          ' токенов)' +
                          (status.serving.ctxAuto ? ' · подобрано автоматически' : ' · выбрано вручную') +
                          (status.serving.trainCtx ? ' · модель умеет до ' + formatCtx(status.serving.trainCtx) : '') +
                          (ctxCutDown
                            ? ' · уменьшено с ' +
                              formatCtx(status.serving.ctxRequested!) +
                              ' до ' +
                              formatCtx(status.serving.ctx!) +
                              ' — предел модели'
                            : '') +
                          (status.serving.kvBytes ? ' · KV-кэш ' + formatBytes(status.serving.kvBytes) : '')
                        : ''}
                      {servingGpu}
                    </div>
                  </div>
                </div>
                <button className="lm-btn" onClick={() => void stop()}>
                  Остановить
                </button>
              </div>
            </section>
          ) : null}

          <section className="lm-block" data-lm="ctx-block">
            <h3>Контекстное окно</h3>
            <div className="lm-engine">
              <div className="lm-engine-main">
                <Icon name="layers" size={18} />
                <div>
                  <div className="lm-engine-name">Размер контекста модели</div>
                  <div className="lm-engine-note" data-lm="ctx-note">
                    {ctxPref === 'auto'
                      ? gpu
                        ? 'Подбирается сам под видеопамять — чтобы все слои и KV-кэш поместились на видеокарте'
                        : 'Подбирается сам: обученное окно модели, её размер и оперативная память'
                      : 'Выбран вручную: ' +
                        formatCtx(ctxPref) +
                        ' — ' +
                        ctxPref +
                        ' токенов' +
                        (ctxOverModel
                          ? ' · модель обучена до ' + formatCtx(servedTrainCtx) + ', движок урежет окно до ' + formatCtx(servedTrainCtx)
                          : '')}
                  </div>
                </div>
              </div>
              <select
                className="lm-ctx-select"
                data-lm="ctx"
                value={String(ctxPref)}
                onChange={(e) => changeCtx(e.target.value)}
              >
                <option value="auto">Авто — подобрать</option>
                {CONTEXT_STEPS.filter((n) => n >= 4096 && n <= 65536).map((n) => (
                  <option key={n} value={n}>
                    {formatCtx(n)} — {n} токенов
                    {servedTrainCtx > 0 && n > servedTrainCtx ? ' — больше, чем умеет модель' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="lm-ctx-hint">
              Окно — сколько текста модель держит в памяти за раз. Автоподбор берёт обученное окно модели
              (из заголовка GGUF), но не больше, чем позволяет память: вес модели и KV-кэш. С видеокартой автоподбор
              ужимает окно так, чтобы все слои и KV-кэш поместились в видеопамять (при нехватке места — KV-кэш Q8_0),
              ведь считать часть слоёв на процессоре намного медленнее. Слишком маленькое окно — агент чаще сжимает
              историю в краткое содержание.
            </div>
          </section>

          <section className="lm-block">
            <div className="lm-block-head">
              <div className="lm-head-left">
                <h3>Каталог моделей</h3>
                <span className="lm-catalog-count" data-lm="count">
                  {visible.length} из {LOCAL_MODEL_CATALOG.length}
                </span>
              </div>
              <button className="lm-btn is-quiet" onClick={() => void refresh()} title="Обновить состояние">
                <Icon name="undo" size={13} />
                Обновить
              </button>
            </div>

            <div className="lm-catalog-tools">
              <div className="lm-search">
                <Icon name="search" size={15} />
                <input
                  className="lm-search-input"
                  data-lm="search"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Поиск: qwen, код, русский, лёгкая…"
                  aria-label="Поиск по каталогу моделей"
                />
                {query ? (
                  <button
                    className="lm-search-clear"
                    data-lm="search-clear"
                    onClick={() => setQuery('')}
                    aria-label="Очистить поиск"
                  >
                    <Icon name="close" size={13} />
                  </button>
                ) : null}
              </div>
              <div className="lm-filters">
                <button
                  className={'lm-filter' + (kind === 'all' ? ' is-on' : '')}
                  data-lm="kind-all"
                  onClick={() => setKind('all')}
                >
                  Все <span className="lm-filter-count">{kindCount('all')}</span>
                </button>
                {LOCAL_MODEL_KINDS.map((k) => (
                  <button
                    key={k.id}
                    className={'lm-filter' + (kind === k.id ? ' is-on' : '')}
                    data-lm={'kind-' + k.id}
                    onClick={() => setKind(k.id)}
                  >
                    {k.title} <span className="lm-filter-count">{kindCount(k.id)}</span>
                  </button>
                ))}
                <button
                  className={'lm-filter is-opt' + (toolsOnly ? ' is-on' : '')}
                  data-lm="tools"
                  aria-pressed={toolsOnly}
                  onClick={() => setToolsOnly((v) => !v)}
                >
                  {toolsOnly ? <Icon name="check" size={12} /> : null}
                  Инструменты
                </button>
                {noToolsCount ? (
                  <button
                    className={'lm-filter is-opt' + (showNoTools ? ' is-on' : '')}
                    data-lm="no-tools"
                    aria-pressed={showNoTools}
                    title="Модели без вызовов инструментов: в мини-чате они только разговаривают"
                    onClick={() => setShowNoTools((v) => !v)}
                  >
                    {showNoTools ? <Icon name="check" size={12} /> : null}
                    Без инструментов · {noToolsCount}
                  </button>
                ) : null}
                <button
                  className={'lm-filter is-opt' + (reasoningOnly ? ' is-on' : '')}
                  data-lm="reasoning"
                  aria-pressed={reasoningOnly}
                  onClick={() => setReasoningOnly((v) => !v)}
                  title="Модели, которые умеют показывать ход мысли (thinking)"
                >
                  {reasoningOnly ? <Icon name="check" size={12} /> : null}
                  Размышления
                </button>
                <button
                  className={'lm-filter is-opt' + (miniOnly ? ' is-on' : '')}
                  data-lm="mini"
                  aria-pressed={miniOnly}
                  onClick={() => setMiniOnly((v) => !v)}
                  title="Полностью совместимы с мини-чатом: текст + размышления + вызовы инструментов"
                >
                  {miniOnly ? <Icon name="check" size={12} /> : null}
                  Для мини-чата
                </button>
                {ramGb ? (
                  <button
                    className={'lm-filter is-opt' + (fitOnly ? ' is-on' : '')}
                    data-lm="fit"
                    aria-pressed={fitOnly}
                    onClick={() => setFitOnly((v) => !v)}
                    title={'На компьютере ' + ramGb + ' ГБ оперативной памяти'}
                  >
                    {fitOnly ? <Icon name="check" size={12} /> : null}
                    Поместится в память · {ramGb} ГБ
                  </button>
                ) : null}
              </div>
            </div>

            {visible.length ? (
              <div className="lm-list">
                {visible.map((spec) => {
                  const has = installed(spec.file);
                  const running = jobOf(spec.title);
                  const active = chatModel === localModelKey(spec.file);
                  const tooHeavy = !!ramGb && spec.minRamGb > ramGb;
                  return (
                    <div key={spec.id} className={'lm-item' + (active ? ' is-active' : '')} data-model={spec.id}>
                      <div className="lm-item-main">
                        <div className="lm-item-name">
                          {spec.title}
                          {spec.kinds.map((k) => (
                            <span key={k} className="lm-tag is-kind">
                              {KIND_SHORT[k]}
                            </span>
                          ))}
                          {isReasoningModel(spec) ? <span className="lm-tag">размышления</span> : null}
                          {isMiniCompatible(spec) ? <span className="lm-tag is-mini">мини-чат</span> : null}
                          {spec.tools ? <span className="lm-tag">инструменты</span> : null}
                          {has ? <span className="lm-chip is-ok">установлена</span> : null}
                          {active ? <span className="lm-chip is-ok">выбрана</span> : null}
                        </div>
                        <div className="lm-item-note">{spec.note}</div>
                        <div className="lm-item-meta">
                          {spec.quant} · {spec.params} · {formatBytes(spec.sizeBytes)} · от {spec.minRamGb} ГБ RAM
                          {spec.tags.length ? ' · ' + spec.tags.join(', ') : ''}
                          {installedModel(spec.file)?.ctxTrain
                            ? ' · окно до ' + formatCtx(installedModel(spec.file)!.ctxTrain!) + ', авто ' + formatCtx(installedModel(spec.file)?.ctxAuto ?? 0)
                            : ''}
                        </div>
                        {tooHeavy ? (
                          <div className="lm-item-warn" data-lm="warn">
                            Может не поместиться: на компьютере {ramGb} ГБ RAM, модели нужно от {spec.minRamGb} ГБ
                          </div>
                        ) : null}
                        {progress(running)}
                      </div>
                      <div className="lm-item-actions">
                        {has ? (
                          <>
                            <button className="lm-btn" disabled={busy === spec.file} onClick={() => void serve(spec.file)}>
                              Запустить
                            </button>
                            <button className="lm-btn is-primary" disabled={active} onClick={() => useModel(spec.file)}>
                              {active ? 'Выбрана' : 'Использовать'}
                            </button>
                          </>
                        ) : (
                          <button
                            className="lm-btn is-primary"
                            disabled={!!busy}
                            onClick={() => void install(spec.id)}
                          >
                            {running ? 'Качаем…' : 'Установить'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="lm-empty" data-lm="empty">
                <div className="lm-empty-title">Ничего не нашлось</div>
                <div className="lm-empty-text">
                  Попробуй другой запрос или сними фильтры — в каталоге {LOCAL_MODEL_CATALOG.length} моделей.
                </div>
                {hasFilters ? (
                  <button className="lm-btn" data-lm="reset" onClick={resetFilters}>
                    <Icon name="undo" size={13} />
                    Сбросить фильтры
                  </button>
                ) : null}
              </div>
            )}
          </section>

          <section className="lm-block" data-lm="hf">
            <div className="lm-block-head">
              <div className="lm-head-left">
                <h3>Hugging Face</h3>
                <span className="lm-catalog-count" data-lm="hf-count">
                  {hfLoading ? 'ищем…' : hfResults.length ? 'моделей: ' + hfResults.length : 'огромный выбор GGUF'}
                </span>
              </div>
            </div>
            <div className="lm-catalog-tools">
              <div className="lm-search">
                <Icon name="search" size={15} />
                <input
                  className="lm-search-input"
                  data-lm="hf-search"
                  type="search"
                  value={hfQuery}
                  onChange={(ev) => setHfQuery(ev.target.value)}
                  onKeyDown={(ev) => {
                    if (ev.key === 'Enter') void searchHf(hfQuery);
                  }}
                  placeholder="Поиск по Hugging Face: llama, gemma, qwen, mistral, код, русский…"
                  aria-label="Поиск моделей на Hugging Face"
                />
                {hfQuery ? (
                  <button
                    className="lm-search-clear"
                    data-lm="hf-clear"
                    onClick={() => setHfQuery('')}
                    aria-label="Очистить поиск"
                  >
                    <Icon name="close" size={13} />
                  </button>
                ) : null}
              </div>
              <div className="lm-filters">
                <button
                  className="lm-btn is-primary"
                  data-lm="hf-find"
                  disabled={hfLoading}
                  onClick={() => void searchHf(hfQuery)}
                >
                  {hfLoading ? 'Ищем…' : 'Найти на Hugging Face'}
                </button>
                <button
                  className="lm-btn is-quiet"
                  data-lm="hf-top"
                  disabled={hfLoading}
                  onClick={() => {
                    setHfQuery('');
                    void searchHf('');
                  }}
                >
                  Популярные
                </button>
              </div>
            </div>
            {hfError ? (
              <div className="lm-error" data-lm="hf-error">
                {hfError}
              </div>
            ) : null}
            {hfLoading && !hfResults.length ? <div className="lm-loading">Ищем модели на Hugging Face…</div> : null}
            {hfResults.length ? (
              <div className="lm-list" data-lm="hf-list">
                {hfResults.map((m) => {
                  const opened = hfOpenRepo === m.id;
                  const filesState = hfFiles[m.id];
                  return (
                    <div
                      key={m.id}
                      className={'lm-item lm-hf-item' + (opened ? ' is-open' : '')}
                      data-hf-repo={m.id}
                    >
                      <div className="lm-item-main">
                        <div className="lm-item-name">
                          {m.id}
                          {m.params ? <span className="lm-tag">{m.params}</span> : null}
                          {m.gated ? <span className="lm-tag is-warn">нужен вход HF</span> : null}
                        </div>
                        <div className="lm-item-meta">
                          скачиваний: {m.downloads.toLocaleString('ru-RU')} · лайков: {m.likes}
                          {m.pipelineTag ? ' · ' + m.pipelineTag : ''}
                        </div>
                      </div>
                      <div className="lm-item-actions">
                        <button
                          className="lm-btn"
                          data-lm="hf-open"
                          onClick={() => void toggleHfRepo(m.id)}
                        >
                          {opened ? 'Скрыть файлы' : 'Файлы GGUF'}
                        </button>
                      </div>
                      {opened ? (
                        <div className="lm-hf-files" data-lm="hf-files">
                          {filesState?.loading ? (
                            <div className="lm-loading">Смотрим файлы репозитория…</div>
                          ) : null}
                          {filesState?.error ? <div className="lm-error">{filesState.error}</div> : null}
                          {filesState && !filesState.loading && !filesState.error && !filesState.files.length ? (
                            <div className="lm-item-note">В репозитории нет GGUF-файлов.</div>
                          ) : null}
                          {filesState?.files.map((f) => {
                            const has = installed(f.name);
                            const running = jobOf('HF: ' + f.name);
                            const active = chatModel === localModelKey(f.name);
                            return (
                              <div key={f.file} className="lm-hf-file" data-hf-file={f.file}>
                                <div className="lm-hf-file-main">
                                  <div className="lm-hf-file-name">
                                    {f.name}
                                    {f.quant ? <span className="lm-tag">{f.quant}</span> : null}
                                  </div>
                                  <div className="lm-item-meta">
                                    {f.sizeBytes ? formatBytes(f.sizeBytes) : 'размер неизвестен'}
                                  </div>
                                  {progress(running)}
                                </div>
                                <div className="lm-item-actions">
                                  {has ? (
                                    <>
                                      <span className="lm-chip is-ok">установлена</span>
                                      <button
                                        className="lm-btn"
                                        data-lm="hf-serve"
                                        disabled={busy === f.name}
                                        onClick={() => void serve(f.name)}
                                      >
                                        Запустить
                                      </button>
                                      <button
                                        className="lm-btn is-primary"
                                        data-lm="hf-use"
                                        disabled={active}
                                        onClick={() => useModel(f.name)}
                                      >
                                        {active ? 'Выбрана' : 'Использовать'}
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      className="lm-btn is-primary"
                                      data-lm="hf-install"
                                      disabled={!!busy || m.gated}
                                      title={
                                        m.gated
                                          ? 'Модель закрыта на Hugging Face — нужен вход и согласие автора'
                                          : 'Скачать и установить'
                                      }
                                      onClick={() => void installHf(m.id, f.file)}
                                    >
                                      {running ? 'Качаем…' : 'Установить'}
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : null}
            {!hfLoading && !hfResults.length && !hfError ? (
              <div className="lm-item-note">
                Нажми «Популярные» или введи запрос — покажем GGUF-модели с Hugging Face.
              </div>
            ) : null}
            <p className="lm-hf-note">
              Для полной совместимости с мини-чатом бери модели с function calling: Qwen3, Gemma 3, Llama 3.1+,
              Phi-4, Mistral, Devstral, SmolLM3, GPT-OSS. Файл скачивается напрямую с Hugging Face и кладётся в папку
              моделей — дальше его можно запустить и выбрать как любую локальную модель.
            </p>
          </section>

          {status.models.length ? (
            <section className="lm-block">
              <h3>Установлено</h3>
              <div className="lm-list">
                {status.models.map((m) => {
                  const active = chatModel === localModelKey(m.file);
                  return (
                    <div key={m.file} className="lm-item is-plain" data-installed={m.file}>
                      <div className="lm-item-main">
                        <div className="lm-item-name">
                          {m.file}
                          {active ? <span className="lm-chip is-ok">выбрана</span> : null}
                        </div>
                        <div className="lm-item-meta">{formatBytes(m.sizeBytes)}</div>
                      </div>
                      <div className="lm-item-actions">
                        <button className="lm-btn" disabled={active} onClick={() => useModel(m.file)}>
                          {active ? 'Выбрана' : 'Использовать'}
                        </button>
                        <button className="lm-btn is-quiet" onClick={() => void remove(m.file)}>
                          Удалить
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}

          <footer className="lm-foot">
            Модели лежат на твоей машине: {status.dir} · запросы агента идут напрямую в движок
          </footer>
        </>
      ) : null}
    </div>
  );
}
