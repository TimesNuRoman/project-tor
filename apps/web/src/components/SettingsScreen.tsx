import { useEffect, useRef, useState } from 'react';
import Icon from './Icon';
import AppNav from './AppNav';
import LocalModels from './LocalModels';
import { BrandMark } from './ModelBrand';
import { localApi } from '../lib/localModel';
import { isDesktopShell } from '../lib/desktopWin';
import { useAccount } from '../lib/account';
import { ghApi } from '../lib/github';
import { agentErrorReportMarkdown, downloadAgentErrorReport, useAgentErrors } from '../lib/agentErrors';
import AccountDevices from './AccountDevices';
import {
  desktopPrefs,
  openMiniChat,
  remoteInfo,
  setAutostart,
  setHotkey,
  tunnelStart,
  tunnelStatus,
  tunnelStop,
  type DesktopPrefs,
  type TunnelInfo
} from '../lib/desktopApp';
import {
  claimPair,
  fetchHostState,
  fetchPairCode,
  pairLink,
  rememberJoin,
  retryHostInternet,
  setHostRemoteAccess,
  type HostInternet,
  type PairCode
} from '../lib/remoteAccess';
import QrCode from './QrCode';
import QrScanner from './QrScanner';
import { p2pJoin, p2pLink, peerHostId } from '../lib/p2p';
import { hostP2PStatus, setHostPairCode } from '../lib/p2pHost';
import {
  APP_VERSION,
  LOCAL_MODEL_CATALOG,
  formatWhen,
  UPDATE_GITHUB_REPO,
  bridgeProvider,
  isBridgeModel,
  isLocalModel,
  isUpdateAvailable,
  type LocalStatus,
  type UpdateManifest,
  type UpdateSource
} from '@panel/core';
import { getBridgeStatus, type BridgeStatus } from '../lib/modelBridge';
import { openExternal } from '../lib/externalLinks';
import { checkUpdate, tauriInvoke, type UpdateEnv } from '../lib/update';
import { useUpdateInstall } from '../lib/useUpdateInstall';
import { useCloud } from '../lib/cloud';
import { api } from '../lib/api';
import {
  PROVIDERS,
  PROVIDER_IDS,
  fullModelId,
  hasKeyForModel,
  modelNativeName,
  providerDef,
  providerOfModel,
  providerTitle,
  fetchCloudflareUsage,
  verifyProviderKey,
  writeCfAccount,
  type CfUsage,
  type ProviderId
} from '../lib/providers';
import {
  getNotifyPrefs,
  notifyUser,
  requestNotifyPermission,
  setNotifyPrefs,
  unlockAudio,
  useNotify,
  type NotifyPrefs
} from '../lib/notify';
import {
  clampSpeed,
  LOCAL_TTS_VOICES,
  localTtsApi,
  SPEED_MAX,
  SPEED_MIN,
  speakNatural,
  TTS_VOICES,
  withShapeSpeed,
  type LocalTtsEngineId,
  type LocalTtsJob,
  type LocalTtsStatus,
  type TtsVoiceId
} from '../lib/tts';
import { VoiceTuner } from './VoiceHex';
import {
  localSttApi,
  STT_GROUPS,
  STT_MODELS,
  sttModelInfo,
  type LocalSttJob,
  type LocalSttStatus,
  type SttEngineId,
  type SttModelId
} from '../lib/stt';
import {
  cloudThumbs,
  deleteLocalProject,
  localProjects,
  setLocalActiveId,
  updateLocalProject
} from '../lib/persist';
import { dropChatScope, resetChatScope, syncChatScope } from '../lib/chat';
import {
  sandboxExec,
  sandboxReset,
  sandboxRun,
  sandboxStatus,
  type SandboxEntry,
  type SandboxStatus
} from '../lib/sandbox';
import {
  clockLabel,
  dayLabel,
  everyLabel,
  plannerRun,
  shiftDay,
  todayLocal,
  whenLabel,
  type PlanEvent,
  type PlanSchedule,
  type PlanTodo
} from '../lib/planner';
import {
  UI_FONTS,
  UI_SIZE_MAX,
  UI_SIZE_MIN,
  fontById,
  getUiPrefs,
  resetUiPrefs,
  setUiFont,
  setUiSize,
  setUiTheme,
  type UiPrefs
} from '../lib/ui';

interface Props {
  onBack: () => void;
  onOpenProjects: () => void;
  onOpenEditor: () => void;
  onOpenLibrary: () => void;
  onOpenForum: () => void;
  onOpenStorage: () => void;
  onOpenIntegrations: () => void;
}

type Page = 'list' | 'account' | 'ai' | 'local' | 'sandbox' | 'planner' | 'view' | 'notify' | 'data' | 'errors' | 'about' | 'desktop';



type UpdState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'latest' }
  | { kind: 'available'; manifest: UpdateManifest; env: UpdateEnv | null }
  | { kind: 'error'; message: string };

const MODEL_DESC: Record<string, string> = {
  'MiniMax-M4': 'Самая умная — для сложных задач и больших макетов',
  'MiniMax-M4-Highspeed': 'Умная и быстрая',
  'MiniMax-M3.1-Flash': 'Быстрая — для большинства задач',
  'MiniMax-M3': 'Предыдущее поколение',
  'MiniMax-M2.7': 'Предыдущее поколение',
  'MiniMax-M2.5': 'Предыдущее поколение',
  'DeepSeek-Flash': 'Альтернативная модель'
};

function modelDesc(m: string): string {
  if (m.startsWith('pollinations/')) return 'Бесплатно, без ключа — для простых задач';
  if (isLocalModel(m)) return 'Локальная модель на твоём компьютере';
  if (isBridgeModel(m)) {
    return bridgeProvider(m) === 'antigravity'
      ? 'Antigravity — бесплатная квота аккаунта Google через CLI agy'
      : 'Zed — облачные модели аккаунта Zed, бесплатно';
  }
  const provider = providerOfModel(m);
  const native = modelNativeName(m);
  const def = providerDef(provider as ProviderId);
  const known = def.fallback.find((x) => x.id === native);
  if (known?.desc) return known.desc;
  if (def.id === 'minimax') return MODEL_DESC[native] ?? 'Модель MiniMax';
  return 'Модель ' + def.title;
}

const NOTIFY_ROWS: { key: 'browser' | 'sound' | 'voice' | 'callOnFinish'; title: string; sub: string }[] = [
  {
    key: 'browser',
    title: 'Уведомления браузера',
    sub: 'Системные всплывающие окна — видно, даже когда вкладка свёрнута'
  },
  {
    key: 'sound',
    title: 'Звук',
    sub: 'Звонок и короткие сигналы, когда агент зовёт или закончил'
  },
  {
    key: 'voice',
    title: 'Голос',
    sub: 'Произносить сообщение звонка голосом'
  },
  {
    key: 'callOnFinish',
    title: 'Звонить, когда закончил',
    sub: 'Вкладка скрыта — агент звонит, а не просто уведомляет'
  }
];

function humanSize(bytes: number): string {
  if (bytes < 1024) return bytes + ' Б';
  if (bytes < 1024 * 1024) return Math.round(bytes / 102.4) / 10 + ' КБ';
  return Math.round(bytes / 104857.6) / 10 + ' МБ';
}

/**
 * Настройки: список разделов с текущими значениями, каждый открывается
 * на отдельную подстраницу. Адрес сервера спрятан в «Дополнительно»
 * внутри аккаунта — он нужен только тем, у кого свой сервер.
 */
export default function SettingsScreen({ onBack, onOpenProjects, onOpenEditor, onOpenLibrary, onOpenForum, onOpenStorage, onOpenIntegrations }: Props) {
  const cloud = useCloud();
  const acc = useAccount();
  const [accName, setAccName] = useState(acc.user?.name || '');
  const [accDelAsk, setAccDelAsk] = useState(false);
  const [page, setPage] = useState<Page>('list');
  const [serverOpen, setServerOpen] = useState(false);
  const [serverUrl, setServerUrl] = useState(cloud.serverUrl);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [keyValue, setKeyValue] = useState('');
  const [keyCheck, setKeyCheck] = useState<{ ok: boolean; text: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const [keySearch, setKeySearch] = useState('');
  const [modelsBusy, setModelsBusy] = useState(false);
  const [customName, setCustomName] = useState(cloud.customProvider.name || '');
  const [customBase, setCustomBase] = useState(cloud.customProvider.baseUrl || '');
  const [cfAccount, setCfAccountInput] = useState(cloud.cfAccount || '');
  const [cfUsage, setCfUsage] = useState<{ loading?: boolean; data?: CfUsage; error?: string } | null>(null);
  const [cfClientId, setCfClientId] = useState(cloud.cfOauthClientId || '');
  const [cfOauthBusy, setCfOauthBusy] = useState(false);
  const [cfOauthNote, setCfOauthNote] = useState<{ ok: boolean; text: string } | null>(null);
  const cfOauthTimer = useRef<number | null>(null);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [dataTick, setDataTick] = useState(0);
  const [note, setNote] = useState('');
  const [ui, setUi] = useState<UiPrefs>(() => getUiPrefs());
  // Песочница агента: изолированная рабочая папка на личном сервере.
  const [sb, setSb] = useState<{ state: 'loading' | 'ready' | 'off'; st?: SandboxStatus; error?: string }>({ state: 'loading' });
  const [sbPath, setSbPath] = useState('');
  const [sbEntries, setSbEntries] = useState<SandboxEntry[]>([]);
  const [sbFile, setSbFile] = useState<{ path: string; text: string; size: number; truncated?: boolean } | null>(null);
  const [sbCmd, setSbCmd] = useState('');
  const [sbOut, setSbOut] = useState<{ ok: boolean; text: string } | null>(null);
  const [sbBusy, setSbBusy] = useState(false);
  const [sbNote, setSbNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [sbConfirm, setSbConfirm] = useState(false);
  // Календарь и дела: события, задачи и отложенные задания агента.
  const [pl, setPl] = useState<{ state: 'loading' | 'ready' | 'off'; error?: string }>({ state: 'loading' });
  const [plEvents, setPlEvents] = useState<PlanEvent[]>([]);
  const [plTodos, setPlTodos] = useState<PlanTodo[]>([]);
  const [plSched, setPlSched] = useState<PlanSchedule[]>([]);
  const [plBusy, setPlBusy] = useState(false);
  const [plNote, setPlNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [plEvForm, setPlEvForm] = useState({ date: todayLocal(), title: '', start: '' });
  const [plTodoText, setPlTodoText] = useState('');
  const [plKind, setPlKind] = useState<'daily' | 'once' | 'every'>('daily');
  const [plSchedForm, setPlSchedForm] = useState({ task: '', time: '09:00', at: '', every: '2h' });
  const ntfPrefs = useNotify((s) => s.prefs);
  const ntfPerm = useNotify((s) => s.perm);

  const [ttsSrv, setTtsSrv] = useState<{ state: 'loading' | 'ok' | 'off'; status?: LocalTtsStatus; error?: string }>({ state: 'loading' });
  const [ttsJob, setTtsJob] = useState<LocalTtsJob | null>(null);
  const [ttsFamily, setTtsFamily] = useState<LocalTtsEngineId>('piper');
  const [ttsRuntime, setTtsRuntime] = useState<string>('');
  const [ttsVariant, setTtsVariant] = useState<string>('');
  const [sttSrv, setSttSrv] = useState<{ state: 'loading' | 'ok' | 'off'; status?: LocalSttStatus; error?: string }>({ state: 'loading' });
  const [sttJob, setSttJob] = useState<LocalSttJob | null>(null);
  /** Выбранная сборка audio.cpp (CUDA/Vulkan/CPU) для выбранного семейства. */
  function chosenRuntimeId(engine: LocalTtsEngineId): string {
    const st = ttsSrv.status;
    if (engine === 'piper') return '';
    const list = st?.runtimes ?? [];
    if (ttsRuntime && list.some((r) => r.id === ttsRuntime)) return ttsRuntime;
    const rec = st?.recommendedRuntime ?? '';
    if (rec && list.some((r) => r.id === rec)) return rec;
    return list[0]?.id ?? '';
  }
  /** Выбранный вариант модели Kokoro/XTTS. */
  function chosenVariantId(engine: 'kokoro' | 'xtts'): string {
    const fam = ttsSrv.status?.families?.[engine];
    if (ttsVariant && fam?.variants.some((v) => v.id === ttsVariant)) return ttsVariant;
    return fam?.defaultVariant ?? fam?.variants[0]?.id ?? '';
  }
  /** Готов ли голос с учётом выбранной сборки и варианта модели. */
  function ttsVoiceReadyNow(id: string): boolean {
    const st = ttsSrv.status;
    const spec = LOCAL_TTS_VOICES.find((v) => v.id === id);
    const vs = st?.voices.find((v) => v.id === id);
    if (!st || !spec || !vs?.installed) return false;
    const engine = spec.engine;
    if (engine === 'piper') return Boolean(st.engineInstalled);
    const fam = st.families?.[engine];
    const runtime = st.runtimes?.find((r) => r.id === chosenRuntimeId(engine));
    const variant = fam?.variants.find((v) => v.id === chosenVariantId(engine));
    return Boolean((runtime ? runtime.installed : true) && (variant ? variant.installed : true));
  }
  /** Готов ли движок под выбранную модель STT с учётом GPU-переключателя. */
  function sttEngineReadyFor(modelId: string): boolean {
    const st = sttSrv.status;
    if (!st) return false;
    const engine = sttModelInfo(modelId)?.engine ?? 'whisper';
    if (engine === 'sherpa' && sttGpuActive()) return Boolean(st.engines?.sherpaCuda);
    return Boolean(st.engines ? st.engines[engine] : engine === 'whisper' ? st.engineInstalled : false);
  }
  function sttGpuActive(): boolean {
    return Boolean(ntfPrefs.sttGpu && sttSrv.status?.cudaAvailable);
  }
  const speedPreviewRef = useRef<number | null>(null);
  const previewPhrase = 'Привет! Так я буду говорить с тобой, когда позвоню.';

  const refreshTts = () => {
    localTtsApi
      .status()
      .then((s) => setTtsSrv({ state: 'ok', status: s }))
      .catch((e: Error) => setTtsSrv({ state: 'off', error: e?.message || '' }));
  };
  const refreshStt = () => {
    localSttApi
      .status()
      .then((s) => setSttSrv({ state: 'ok', status: s }))
      .catch((e: Error) => setSttSrv({ state: 'off', error: e?.message || '' }));
  };
  const runTtsInstall = (voiceId: string, opts: { runtime?: string; variant?: string } = {}) => {
    setNote('');
    const spec = LOCAL_TTS_VOICES.find((v) => v.id === voiceId);
    const engine = spec?.engine ?? 'piper';
    const runtime = opts.runtime ?? chosenRuntimeId(engine);
    const variant =
      opts.variant ?? (engine === 'kokoro' || engine === 'xtts' ? chosenVariantId(engine) : '');
    localTtsApi
      .install(voiceId, { runtime, variant })
      .then((job) => setTtsJob(job))
      .catch((e: Error) => setNote(e?.message || 'Не удалось начать установку локального голоса'));
  };
  const runSttInstall = (modelId: string) => {
    setNote('');
    localSttApi
      .install(modelId, sttGpuActive())
      .then((job) => setSttJob(job))
      .catch((e: Error) => setNote(e?.message || 'Не удалось начать установку распознавания речи'));
  };
  const pickTtsEngine = (engine: 'local' | 'minimax') => {
    setNotifyPrefs({ ttsEngine: engine });
    unlockAudio();
    if (engine === 'minimax') {
      speakNatural(previewPhrase, {
        engine: 'minimax',
        voice: ntfPrefs.voiceId,
        speed: ntfPrefs.speed,
        shape: ntfPrefs.voiceShape
      });
      return;
    }
    const installed = ttsVoiceReadyNow(ntfPrefs.localVoice);
    if (ttsSrv.state === 'ok' && !installed) runTtsInstall(ntfPrefs.localVoice);
    else if (installed)
      speakNatural(previewPhrase, {
        engine: 'local',
        localVoice: ntfPrefs.localVoice,
        speed: ntfPrefs.speed,
        shape: ntfPrefs.voiceShape
      });
  };
  const pickLocalVoice = (id: string) => {
    setNotifyPrefs({ localVoice: id });
    unlockAudio();
    const spec = LOCAL_TTS_VOICES.find((v) => v.id === id);
    if (spec) setTtsFamily(spec.engine);
    const installed = ttsVoiceReadyNow(id);
    if (ttsSrv.state === 'ok' && !installed) runTtsInstall(id);
    else if (installed)
      speakNatural(previewPhrase, {
        engine: 'local',
        localVoice: id,
        speed: ntfPrefs.speed,
        shape: ntfPrefs.voiceShape
      });
  };
  const pickMinimaxVoice = (id: TtsVoiceId) => {
    setNotifyPrefs({ voiceId: id });
    unlockAudio();
    speakNatural(previewPhrase, {
      engine: 'minimax',
      voice: id,
      speed: ntfPrefs.speed,
      shape: ntfPrefs.voiceShape
    });
  };
  const pickSpeed = (raw: number) => {
    const sp = clampSpeed(raw);
    // Ползунок скорости — та же ось «Скорость», что и верхняя точка шестиугольника.
    setNotifyPrefs({ speed: sp, voiceShape: withShapeSpeed(getNotifyPrefs().voiceShape, sp) });
    if (speedPreviewRef.current) window.clearTimeout(speedPreviewRef.current);
    speedPreviewRef.current = window.setTimeout(() => {
      unlockAudio();
      const pr = getNotifyPrefs();
      speakNatural(previewPhrase, {
        engine: pr.ttsEngine,
        voice: pr.voiceId,
        localVoice: pr.localVoice,
        speed: pr.speed,
        shape: pr.voiceShape
      });
    }, 500);
  };
  const pickSttModel = (id: SttModelId) => {
    setNotifyPrefs({ sttModel: id });
    const st = sttSrv.status;
    const installed = Boolean(sttEngineReadyFor(id) && st?.models.find((m) => m.id === id)?.installed);
    if (sttSrv.state === 'ok' && !installed) runSttInstall(id);
  };
  const pickSttGpu = (on: boolean) => {
    setNotifyPrefs({ sttGpu: on });
  };

  useEffect(() => {
    if (page !== 'notify') return;
    refreshTts();
    refreshStt();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  useEffect(() => {
    if (!ttsJob || ttsJob.state !== 'running') return;
    let alive = true;
    const id = ttsJob.id;
    const tick = () => {
      window.setTimeout(() => {
        if (!alive) return;
        localTtsApi
          .job(id)
          .then((j) => {
            if (!alive) return;
            setTtsJob(j);
            if (j.state === 'running') tick();
            else refreshTts();
          })
          .catch(() => {
            if (alive) setTtsJob((c) => (c ? { ...c, state: 'error', error: 'связь с локальным сервером потеряна' } : c));
          });
      }, 450);
    };
    tick();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ttsJob?.id, ttsJob?.state]);

  useEffect(() => {
    if (!sttJob || sttJob.state !== 'running') return;
    let alive = true;
    const id = sttJob.id;
    const tick = () => {
      window.setTimeout(() => {
        if (!alive) return;
        localSttApi
          .job(id)
          .then((j) => {
            if (!alive) return;
            setSttJob(j);
            if (j.state === 'running') tick();
            else refreshStt();
          })
          .catch(() => {
            if (alive) setSttJob((c) => (c ? { ...c, state: 'error', error: 'связь с локальным сервером потеряна' } : c));
          });
      }, 450);
    };
    tick();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sttJob?.id, sttJob?.state]);

  const pctOf = (job: { received: number; total: number }) => Math.min(100, Math.round((job.received / Math.max(1, job.total)) * 100));
  const ttsReady = Boolean(ttsSrv.status?.voices.some((v) => ttsVoiceReadyNow(v.id)));
  const localVoiceInstalled = ttsVoiceReadyNow(ntfPrefs.localVoice);
  const sttSelectedInstalled = Boolean(
    sttEngineReadyFor(ntfPrefs.sttModel) &&
      sttSrv.status?.models.find((m) => m.id === ntfPrefs.sttModel)?.installed
  );
  const sttEngines = sttSrv.status?.engines;
  const sttAnyEngine = Boolean(
    sttEngines ? sttEngines.whisper || sttEngines.sherpa || sttEngines.sherpaCuda : sttSrv.status?.engineInstalled
  );
  const sttAnyInstalled = Boolean(sttAnyEngine && (sttSrv.status?.installedModels?.length ?? 0) > 0);
  const ttsFamilyVoices = LOCAL_TTS_VOICES.filter((v) => v.engine === ttsFamily);
  const ttsFamilyTitle =
    ttsFamily === 'piper' ? 'Piper · русские голоса' : ttsFamily === 'kokoro' ? 'Kokoro 82M' : 'XTTS v2';

  const activeProvider: ProviderId = cloud.activeProvider;
  const activeDef = providerDef(activeProvider);
  const activeKey = String(
    cloud.providerKeys[activeProvider] ?? (activeProvider === 'minimax' ? cloud.localKey : '') ?? ''
  );
  const hasKey = activeProvider === 'custom' ? Boolean(customBase.trim()) : Boolean(activeKey);
  const fmtNeurons = (n: number) => String(Math.max(0, Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

  const loadCfUsage = async (keyOverride?: string) => {
    const key = String(keyOverride ?? '').trim() || keyValue.trim() || activeKey;
    if (!key) return;
    setCfUsage((u) => ({ ...(u || {}), loading: true, error: undefined }));
    try {
      const data = await fetchCloudflareUsage(key, cfAccount.trim() || cloud.cfAccount || undefined);
      setCfUsage({ data });
    } catch (err) {
      setCfUsage({ error: (err as Error)?.message ?? 'Не удалось получить расход' });
    }
  };

  useEffect(() => {
    setCfUsage(null);
    if (activeProvider === 'cloudflare' && hasKey) void loadCfUsage();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProvider]);

  useEffect(() => {
    setCfClientId(cloud.cfOauthClientId || '');
  }, [cloud.cfOauthClientId]);

  useEffect(() => {
    return () => {
      if (cfOauthTimer.current) window.clearTimeout(cfOauthTimer.current);
    };
  }, []);

  const startCfOauth = async () => {
    const cid = cfClientId.trim();
    if (!cid) {
      setCfOauthNote({ ok: false, text: 'Вставь OAuth Client ID из Cloudflare (Manage Account → OAuth clients)' });
      return;
    }
    setCfOauthBusy(true);
    setCfOauthNote(null);
    try {
      const res = await api.cfOauthStart(cid);
      if (!res?.url) throw new Error(res?.error || 'Сервер не выдал ссылку Cloudflare');
      openExternal(res.url);
      setCfOauthNote({ ok: true, text: 'Открыли Cloudflare в браузере — войди и разреши доступ. Ждём подтверждение…' });
      const started = Date.now();
      const poll = async () => {
        try {
          const st = await api.cfOauthStatus();
          if (st.status === 'done') {
            await cloud.loadAiKeys();
            void loadCfUsage(useCloud.getState().providerKeys.cloudflare || '');
            try {
              await cloud.loadProviderModels('cloudflare', true);
            } catch {
              /* список моделей обновится позже */
            }
            setCfOauthBusy(false);
            setCfOauthNote({
              ok: true,
              text:
                'Cloudflare подключён через OAuth' +
                (st.accountId ? ' — аккаунт ' + st.accountId.slice(0, 8) + '…' : '') +
                '. Токен обновляется автоматически.'
            });
            return;
          }
          if (st.status === 'error') {
            setCfOauthBusy(false);
            setCfOauthNote({ ok: false, text: st.error || 'Вход через Cloudflare не выполнен' });
            return;
          }
        } catch {
          /* сервер ещё думает — продолжим опрос */
        }
        if (Date.now() - started > 5 * 60 * 1000) {
          setCfOauthBusy(false);
          setCfOauthNote({ ok: false, text: 'Время на вход истекло — попробуй снова' });
          return;
        }
        cfOauthTimer.current = window.setTimeout(() => void poll(), 2500);
      };
      cfOauthTimer.current = window.setTimeout(() => void poll(), 2000);
    } catch (err) {
      setCfOauthBusy(false);
      setCfOauthNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось начать вход через Cloudflare' });
    }
  };

  const keysCount = PROVIDER_IDS.filter((id) => Boolean(cloud.providerKeys[id])).length;
  const cloudOn = cloud.serverEnabled && !!cloud.token;
  const build = (window as unknown as { __PANEL_BUILD?: string }).__PANEL_BUILD ?? '—';
  // Фоновый сбор ошибок агентов: проблемы, отчёт, отправка в GitHub.
  const errEvents = useAgentErrors((s) => s.events);
  const errIssues = useAgentErrors((s) => s.issues);
  const [errOpen, setErrOpen] = useState<string>('');
  const [errNote, setErrNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [errBusy, setErrBusy] = useState(false);

  const copyErrReport = async () => {
    const md = agentErrorReportMarkdown();
    try {
      await navigator.clipboard.writeText(md);
      setErrNote({ ok: true, text: 'Отчёт скопирован в буфер обмена' });
    } catch {
      setErrNote({ ok: false, text: 'Не удалось скопировать — скачай отчёт файлом' });
    }
  };

  const sendErrReport = async () => {
    setErrBusy(true);
    setErrNote(null);
    try {
      const md = agentErrorReportMarkdown();
      const title = 'Ошибки агентов: ' + errIssues.length + ' проблем';
      const res = await ghApi('/repos/' + UPDATE_GITHUB_REPO + '/issues', {
        method: 'POST',
        body: { title, body: md, labels: ['bug'] }
      });
      if (res.needSetup) {
        setErrNote({ ok: false, text: 'GitHub не подключён — открой Интеграции → GitHub или скопируй отчёт вручную' });
      } else if (!res.ok) {
        setErrNote({ ok: false, text: 'GitHub не принял issue: ' + (res.error ?? 'ошибка ' + res.status) });
      } else {
        const url = String((res.data as { html_url?: string })?.html_url ?? '');
        setErrNote({ ok: true, text: url ? 'Issue создан: ' + url : 'Issue создан' });
      }
    } catch (e) {
      setErrNote({ ok: false, text: String((e as Error)?.message || e || 'Не удалось создать issue') });
    } finally {
      setErrBusy(false);
    }
  };

  const clearErr = () => {
    useAgentErrors.getState().clear();
    setErrNote({ ok: true, text: 'Сбор ошибок очищен' });
  };
  const [serverCheck, setServerCheck] = useState<string | null>(null);
  const [localStatus, setLocalStatus] = useState<LocalStatus | null>(null);
  const [localOk, setLocalOk] = useState<boolean | null>(null);
  const [bridge, setBridge] = useState<BridgeStatus | null>(null);
  const [bridgeBusy, setBridgeBusy] = useState(false);
  const canTauri = !!tauriInvoke();
  const [upd, setUpd] = useState<UpdState>({ kind: 'idle' });
  const [updSource, setUpdSource] = useState<UpdateSource | null>(null);
  const {
    job: updJob,
    note: updNote,
    launching: updLaunching,
    pct: updPct,
    start: startUpdateInstall,
    setNote: setUpdNote
  } = useUpdateInstall();
  // Настольное приложение: автозапуск, горячая клавиша мини-чата, трей
  const [dPrefs, setDPrefs] = useState<DesktopPrefs | null>(null);
  const [hkInput, setHkInput] = useState('');
  const [hkNote, setHkNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [autoBusy, setAutoBusy] = useState(false);
  // Доступ с телефона: личный сервер на ПК, QR-код и туннель
  const [remoteAvailable, setRemoteAvailable] = useState(false);
  const [remoteOn, setRemoteOn] = useState(false);
  const [remoteBusy, setRemoteBusy] = useState(false);
  const [lanUrl, setLanUrl] = useState('');
  const [pair, setPair] = useState<PairCode | null>(null);
  const [tunnel, setTunnel] = useState<TunnelInfo | null>(null);
  const [hostInternet, setHostInternet] = useState<HostInternet | null>(null);
  const [raNote, setRaNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [raTick, setRaTick] = useState(0);
  // Веб-версия → компьютер: подключение по QR или коду из «Доступ с телефона»
  const [linkCode, setLinkCode] = useState('');
  const [linkBase, setLinkBase] = useState(() => {
    try {
      return localStorage.getItem('panel.pcBase') ?? '';
    } catch {
      return '';
    }
  });
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkNote, setLinkNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [scanOpen, setScanOpen] = useState(false);
  // Камеру предлагаем только на устройствах с сенсором (телефон/планшет):
  // с экрана компьютера QR не отсканируешь.
  const canScanQr =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: coarse)').matches
      : true;

  const probeLocal = async () => {
    try {
      const st = await localApi.status();
      setLocalStatus(st);
      setLocalOk(true);
    } catch {
      setLocalStatus(null);
      setLocalOk(false);
    }
  };

  const loadBridge = async (refresh = false) => {
    setBridgeBusy(true);
    try {
      const st = await getBridgeStatus({ refresh });
      setBridge(st);
      if (refresh) await cloud.loadModels();
    } finally {
      setBridgeBusy(false);
    }
  };

  useEffect(() => {
    void cloud.loadAiKeys();
    void cloud.loadModels();
    void probeLocal();
    void loadBridge(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setCustomName(cloud.customProvider.name || '');
    setCustomBase(cloud.customProvider.baseUrl || '');
  }, [cloud.customProvider.name, cloud.customProvider.baseUrl]);

  // Настройки окна ПК читаем при открытии раздела «Приложение»
  useEffect(() => {
    if (page !== 'desktop' || !isDesktopShell()) return;
    let alive = true;
    void desktopPrefs()
      .then((p) => {
        if (!alive || !p) return;
        setDPrefs(p);
        setHkInput(p.hotkey);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [page]);

  const toggleAutostart = async () => {
    if (!dPrefs) return;
    setAutoBusy(true);
    setHkNote(null);
    try {
      const on = await setAutostart(!dPrefs.autostart);
      setDPrefs({ ...dPrefs, autostart: on });
      setHkNote({ ok: true, text: on ? 'Автозапуск включён — приложение стартует в трее' : 'Автозапуск выключен' });
    } catch (err) {
      setHkNote({ ok: false, text: (err as Error)?.message ?? 'Не получилось изменить автозапуск' });
    } finally {
      setAutoBusy(false);
    }
  };

  const saveHotkey = async () => {
    setHkNote(null);
    try {
      const pretty = await setHotkey(hkInput);
      setHkInput(pretty);
      if (dPrefs) setDPrefs({ ...dPrefs, hotkey: pretty });
      setHkNote({ ok: true, text: 'Сочетание сохранено: ' + pretty });
    } catch (err) {
      setHkNote({ ok: false, text: (err as Error)?.message ?? 'Не получилось назначить сочетание' });
    }
  };

  // ── Доступ с телефона ────────────────────────────────────────────────
  const loadRemote = async () => {
    try {
      const st = await fetchHostState();
      if (!st) {
        setRemoteAvailable(false);
        return;
      }
      setRemoteAvailable(true);
      setRemoteOn(!!st.remoteAccess);
      try {
        const info = await remoteInfo();
        setLanUrl(info.lanUrl);
      } catch {
        /* адрес сети не определился */
      }
      setHostInternet(st.internet ?? null);
      try {
        setTunnel(await tunnelStatus());
      } catch {
        /* туннель недоступен */
      }
      if (st.remoteAccess) {
        try {
          setPair(await fetchPairCode());
        } catch {
          /* код не выдан */
        }
      }
    } catch {
      setRemoteAvailable(false);
    }
  };

  const refreshPair = async () => {
    try {
      setPair(await fetchPairCode());
      setRaNote(null);
    } catch (err) {
      setRaNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось создать код' });
    }
  };

  const toggleRemoteAccess = async () => {
    setRemoteBusy(true);
    setRaNote(null);
    try {
      const on = await setHostRemoteAccess(!remoteOn);
      setRemoteOn(on);
      if (on) {
        await refreshPair();
        // Сервер на ПК сам открывает порт в интернете (UPnP); читаем состояние.
        try {
          const st = await fetchHostState();
          setHostInternet(st?.internet ?? null);
        } catch {
          /* состояние придёт опросом */
        }
        setRaNote({ ok: true, text: 'Доступ включён — сервер на ПК открывается в интернете' });
      } else {
        setPair(null);
        setHostP2pPairOff();
        setHostInternet({ state: 'off' });
        try {
          setTunnel(await tunnelStop());
        } catch {
          /* туннель уже выключен */
        }
        setRaNote(null);
      }
    } catch (err) {
      setRaNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось изменить доступ' });
    } finally {
      setRemoteBusy(false);
    }
  };

  const startInternet = async () => {
    setRaNote(null);
    try {
      setTunnel(await tunnelStart());
    } catch (err) {
      setTunnel({ state: 'error', url: '', error: (err as Error)?.message ?? 'Туннель не поднялся' });
    }
  };

  const stopInternet = async () => {
    try {
      setTunnel(await tunnelStop());
    } catch {
      /* уже остановлен */
    }
  };

  const copyPairLink = async (link: string) => {
    try {
      await navigator.clipboard.writeText(link);
      setRaNote({ ok: true, text: 'Ссылка скопирована' });
    } catch {
      setRaNote({ ok: false, text: 'Не удалось скопировать — выдели ссылку и скопируй вручную' });
    }
  };
  const setHostP2pPairOff = () => setHostPairCode(null);

  useEffect(() => {
    if (page === 'account') void acc.load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  useEffect(() => {
    setAccName(acc.user?.name || '');
    setAccDelAsk(false);
  }, [acc.user?.id]);

  useEffect(() => {
    // Доступ с телефона нужен и в «Аккаунте» (на ПК там QR для телефона), и в «Приложении».
    if ((page !== 'desktop' && page !== 'account') || !isDesktopShell()) return;
    void loadRemote();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  // Временный P2P-пир для одноразового кода, пока карточка доступа открыта.
  useEffect(() => {
    if (!remoteOn || !pair?.code) return;
    setHostPairCode(pair.code);
  }, [remoteOn, pair?.code]);

  useEffect(() => () => setHostPairCode(null), []);

  // Пока карточка открыта — следим за туннелем и обновляем обратный отсчёт кода
  useEffect(() => {
    if ((page !== 'desktop' && page !== 'account') || !remoteOn) return;
    const t = window.setInterval(() => {
      setRaTick((v) => v + 1);
      void fetchHostState()
        .then((st) => {
          if (st?.internet) setHostInternet(st.internet);
        })
        .catch(() => undefined);
      void tunnelStatus()
        .then((s) => {
          if (!s) return;
          setTunnel((prev) =>
            prev && prev.state === s.state && prev.url === s.url && prev.error === s.error ? prev : s
          );
        })
        .catch(() => undefined);
    }, 1500);
    return () => window.clearInterval(t);
  }, [page, remoteOn]);

  /* ---------- Календарь и дела ---------- */
  async function loadPlanner() {
    try {
      const today = todayLocal();
      const [ev, td, sc] = await Promise.all([
        plannerRun('events', { from: today, to: shiftDay(today, 30) }),
        plannerRun('list_todos', { filter: 'all' }),
        plannerRun('list_schedules', {})
      ]);
      if (!ev.ok) {
        setPl({ state: 'off', error: String(ev.error ?? 'сервер не ответил') });
        return;
      }
      setPlEvents(Array.isArray(ev.events) ? (ev.events as PlanEvent[]) : []);
      setPlTodos(Array.isArray(td.todos) ? (td.todos as PlanTodo[]) : []);
      setPlSched(Array.isArray(sc.schedules) ? (sc.schedules as PlanSchedule[]) : []);
      setPl({ state: 'ready' });
    } catch (err) {
      setPl({ state: 'off', error: (err as Error)?.message ?? 'сервер не ответил' });
    }
  }

  async function plDo(action: string, params: Record<string, unknown>, okText: string) {
    if (plBusy) return;
    setPlBusy(true);
    setPlNote(null);
    try {
      const r = await plannerRun(action, params);
      if (r.ok) {
        setPlNote({ ok: true, text: okText });
        await loadPlanner();
      } else {
        setPlNote({ ok: false, text: String(r.error ?? 'действие не выполнено') });
      }
    } catch (err) {
      setPlNote({ ok: false, text: (err as Error)?.message ?? 'сервер не ответил' });
    } finally {
      setPlBusy(false);
    }
  }

  async function plAddEvent() {
    if (!plEvForm.title.trim()) return;
    const params: Record<string, unknown> = { title: plEvForm.title.trim(), date: plEvForm.date || todayLocal() };
    if (plEvForm.start.trim()) params.start = plEvForm.start.trim();
    await plDo('add_event', params, 'Событие добавлено в календарь');
    setPlEvForm((f) => ({ ...f, title: '', start: '' }));
  }

  async function plAddTodo() {
    if (!plTodoText.trim()) return;
    await plDo('add_todo', { text: plTodoText.trim() }, 'Дело добавлено');
    setPlTodoText('');
  }

  async function plAddSched() {
    const task = plSchedForm.task.trim();
    if (!task) return;
    const params: Record<string, unknown> = { task };
    if (plKind === 'daily') params.time = plSchedForm.time || '09:00';
    else if (plKind === 'once') {
      if (!plSchedForm.at) {
        setPlNote({ ok: false, text: 'Укажи дату и время запуска' });
        return;
      }
      params.at = plSchedForm.at.replace('T', ' ');
    } else params.every = plSchedForm.every.trim() || '2h';
    await plDo('add_schedule', params, 'Отложенное задание создано');
    setPlSchedForm((f) => ({ ...f, task: '' }));
  }

  /* ---------- Песочница агента ---------- */
  function sbHuman(n: number): string {
    const v = Number(n) || 0;
    if (v < 1024) return v + ' Б';
    if (v < 1024 * 1024) return (v / 1024).toFixed(1) + ' КБ';
    return (v / 1024 / 1024).toFixed(1) + ' МБ';
  }

  async function loadSandboxDir(path: string) {
    try {
      const r = await sandboxRun('list', { path });
      if (r.ok) {
        setSbEntries(Array.isArray(r.entries) ? (r.entries as SandboxEntry[]) : []);
        setSbPath(path);
      } else {
        setSbEntries([]);
      }
    } catch {
      setSbEntries([]);
    }
  }

  async function loadSandbox() {
    try {
      const st = await sandboxStatus();
      setSb({ state: 'ready', st });
      await loadSandboxDir(sbPath);
    } catch (err) {
      setSb({ state: 'off', error: (err as Error)?.message ?? 'сервер не ответил' });
    }
  }

  async function sbOpenEntry(e: SandboxEntry) {
    const full = sbPath ? sbPath + '/' + e.name : e.name;
    setSbNote(null);
    if (e.kind === 'dir') {
      setSbFile(null);
      await loadSandboxDir(full);
      return;
    }
    try {
      const r = await sandboxRun('read', { path: full });
      if (r.ok) setSbFile({ path: full, text: String(r.text ?? ''), size: Number(r.size) || 0, truncated: !!r.truncated });
      else setSbNote({ ok: false, text: String(r.error ?? 'не удалось прочитать файл') });
    } catch (err) {
      setSbNote({ ok: false, text: (err as Error)?.message ?? 'не удалось прочитать файл' });
    }
  }

  async function sbUp() {
    if (!sbPath) return;
    const parts = sbPath.split('/');
    parts.pop();
    setSbFile(null);
    await loadSandboxDir(parts.join('/'));
  }

  async function sbRunCmd() {
    if (sbBusy || !sbCmd.trim()) return;
    setSbBusy(true);
    setSbOut(null);
    setSbNote(null);
    try {
      const r = await sandboxExec(sbCmd.trim(), 30000);
      if (r.ok) {
        const code = r.code === null || r.code === undefined ? 0 : Number(r.code);
        const out = String(r.stdout ?? '').trimEnd();
        const err = String(r.stderr ?? '').trimEnd();
        const head = r.timedOut ? 'Прервано по таймауту' : 'Код выхода: ' + code;
        setSbOut({ ok: !r.timedOut && code === 0, text: [head, out ? 'Вывод:\n' + out : '', err ? 'Ошибки:\n' + err : ''].filter(Boolean).join('\n') });
      } else {
        setSbOut({ ok: false, text: String(r.error ?? 'команда не выполнена') });
      }
      try {
        const st = await sandboxStatus();
        setSb({ state: 'ready', st });
        await loadSandboxDir(sbPath);
      } catch {
        /* обновление не критично */
      }
    } catch (err) {
      setSbOut({ ok: false, text: (err as Error)?.message ?? 'не удалось выполнить команду' });
    } finally {
      setSbBusy(false);
    }
  }

  async function sbPrepare(recreate = false) {
    if (sbBusy) return;
    setSbBusy(true);
    setSbNote(null);
    try {
      // Сборка образа и запуск контейнера могут занять несколько минут в первый раз.
      const r = await sandboxRun(recreate ? 'recreate' : 'prepare', {}, 620000);
      if (r.ok) {
        setSbNote({ ok: true, text: String(r.message || 'Контейнер песочницы готов') });
        await loadSandbox();
      } else {
        setSbNote({ ok: false, text: String(r.error ?? 'не удалось подготовить контейнер') });
      }
    } catch (err) {
      setSbNote({ ok: false, text: (err as Error)?.message ?? 'не удалось подготовить контейнер' });
    } finally {
      setSbBusy(false);
    }
  }

  async function sbDoReset() {
    if (sbBusy) return;
    setSbBusy(true);
    setSbNote(null);
    setSbOut(null);
    try {
      const r = await sandboxReset();
      if (r.ok) {
        setSbNote({ ok: true, text: 'Песочница очищена: удалено файлов ' + (Number(r.removedFiles) || 0) + ', освобождено ' + sbHuman(Number(r.removedBytes) || 0) });
        setSbFile(null);
        setSbConfirm(false);
        await loadSandbox();
      } else {
        setSbNote({ ok: false, text: String(r.error ?? 'не удалось очистить') });
      }
    } catch (err) {
      setSbNote({ ok: false, text: (err as Error)?.message ?? 'не удалось очистить' });
    } finally {
      setSbBusy(false);
    }
  }


  useEffect(() => {
    void loadSandbox();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  useEffect(() => {
    void loadPlanner();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  const locals = localProjects();
  const localsSize = JSON.stringify(locals).length + JSON.stringify(cloudThumbs()).length;

  const goPage = (p: Page) => {
    setPage(p);
    if (p === 'list') void probeLocal();
    setNote('');
    setKeyCheck(null);
    setConfirmWipe(false);
    setServerCheck(null);
    setHkNote(null);
  };

  const verifyKey = async () => {
    const key = keyValue.trim() || activeKey;
    if (activeProvider === 'cloudflare' && /^[a-f0-9]{32}$/i.test(cfAccount.trim())) {
      writeCfAccount(cfAccount.trim());
    }
    if (activeProvider === 'custom') {
      if (!customBase.trim()) {
        setKeyCheck({ ok: false, text: 'Сначала укажи Base URL своего API' });
        return;
      }
    } else if (!key) {
      setKeyCheck({ ok: false, text: 'Сначала введи ключ' });
      return;
    }
    setChecking(true);
    setKeyCheck(null);
    try {
      const res = await verifyProviderKey(activeProvider, key, { name: customName.trim(), baseUrl: customBase.trim() });
      setKeyCheck(res);
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    setCfAccountInput(cloud.cfAccount || '');
  }, [cloud.cfAccount]);

  const selectProvider = (id: ProviderId) => {
    cloud.setActiveProvider(id);
    setKeyValue('');
    setKeyCheck(null);
    setKeySearch('');
    setNote('');
    if (id !== 'minimax' && (cloud.providerKeys[id] || (id === 'custom' && cloud.customProvider.baseUrl))) {
      void cloud.loadProviderModels(id, false).catch(() => undefined);
    }
  };

  const saveProviderKey = async () => {
    const key = keyValue.trim();
    setKeyCheck(null);
    try {
      if (activeProvider === 'cloudflare') {
        const acc = cfAccount.trim();
        if (acc && acc !== cloud.cfAccount) await cloud.setCfAccount(acc);
        if (!key && !hasKey) return;
        if (key) await cloud.setProviderKey('cloudflare', key);
      } else if (activeProvider === 'custom') {
        const base = customBase.trim();
        if (!base) {
          setKeyCheck({ ok: false, text: 'Укажи Base URL своего API' });
          return;
        }
        await cloud.setCustomProvider({ name: customName.trim(), baseUrl: base });
        if (key) await cloud.setProviderKey('custom', key);
        try {
          await cloud.loadProviderModels('custom', true);
        } catch {
          /* покажем ошибку ниже */
        }
      } else {
        if (!key) return;
        await cloud.setProviderKey(activeProvider, key);
      }
      setKeyValue('');
      setNote(cloudOn ? 'Ключ сохранён и синхронизирован с сервером' : 'Ключ сохранён');
      try {
        const list = await cloud.loadProviderModels(activeProvider, true);
        if (activeProvider !== 'minimax') setKeyCheck({ ok: true, text: 'Модели обновлены: ' + list.length });
        if (activeProvider === 'cloudflare') void loadCfUsage();
      } catch (err) {
        setKeyCheck({ ok: false, text: 'Ключ сохранён, но список моделей не загрузился: ' + ((err as Error)?.message ?? 'ошибка') });
      }
    } catch (err) {
      setKeyCheck({ ok: false, text: (err as Error)?.message ?? 'Не удалось сохранить ключ' });
    }
  };

  const deleteProviderKey = async () => {
    try {
      await cloud.removeProviderKey(activeProvider);
      setNote('Ключ удалён');
      setKeyCheck(null);
    } catch (err) {
      setKeyCheck({ ok: false, text: (err as Error)?.message ?? 'Не удалось удалить ключ' });
    }
  };

  const refreshProviderModels = async () => {
    setModelsBusy(true);
    setKeyCheck(null);
    try {
      const list = await cloud.loadProviderModels(activeProvider, true);
      setKeyCheck({ ok: true, text: 'Список моделей обновлён: ' + list.length });
    } catch (err) {
      setKeyCheck({ ok: false, text: (err as Error)?.message ?? 'Не удалось получить список моделей' });
    } finally {
      setModelsBusy(false);
    }
  };

  /** Разобрать ссылку из QR (#/join?c=КОД) — вернуть адрес компьютера и код. */
  const parsePairLink = (raw: string): { base: string; code: string; peer?: string; p2p?: boolean } | null => {
    const s = raw.trim();
    if (!/^https?:\/\//i.test(s)) return null;
    try {
      const u = new URL(s);
      const q = u.hash.includes('?') ? u.hash.slice(u.hash.indexOf('?') + 1) : u.search.replace(/^\?/, '');
      const sp = new URLSearchParams(q);
      const c = (sp.get('c') ?? '').trim();
      const p = (sp.get('p') ?? '').trim();
      if (c && (p || sp.get('p2p') === '1')) return { base: u.origin, code: c, peer: p, p2p: true };
      if (c && /(^|\.)(mcode\.io|mcode\.cn|sparkfly\.org)$/i.test(u.hostname)) return { base: u.origin, code: c, p2p: true };
      if (c) return { base: u.origin, code: c };
    } catch {
      /* попробуем строкой ниже */
    }
    const m = s.match(/^(https?:\/\/[^#\s]+).*[?&]c=([^&\s]+)/i);
    if (m) {
      try {
        return { base: m[1].replace(/\/+$/, ''), code: decodeURIComponent(m[2]).trim() };
      } catch {
        return { base: m[1].replace(/\/+$/, ''), code: m[2].trim() };
      }
    }
    return null;
  };

  /** Подключить веб-версию к компьютеру по коду (или по ссылке из QR). */
  const linkToPc = async (rawInput: string) => {
    const raw = rawInput.trim();
    setLinkNote(null);
    if (!raw) {
      setLinkNote({ ok: false, text: 'Впиши код с компьютера или отсканируй QR-код' });
      return;
    }
    const parsed = parsePairLink(raw);
    const codeOnly = !parsed && /^[A-Z0-9]{4}-?[A-Z0-9]{4}$/i.test(raw);
    const goApp = () => {
      location.hash = '#/app/projects';
      location.reload();
    };
    // P2P: ссылка из QR на публичный сайт или один только код.
    if (parsed?.p2p || codeOnly) {
      setLinkBusy(true);
      try {
        setLinkNote({ ok: true, text: 'Ищем компьютер в сети P2P…' });
        await p2pJoin(parsed?.peer || '', parsed?.code || raw, (s) => setLinkNote({ ok: true, text: s }));
        setLinkCode('');
        setScanOpen(false);
        setLinkNote({ ok: true, text: 'Компьютер подключён — открываем проекты…' });
        window.setTimeout(goApp, 800);
        return;
      } catch (err) {
        if (!codeOnly || !linkBase.trim()) {
          setLinkNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось подключиться к компьютеру' });
          return;
        }
        // По P2P не вышло — пробуем прямой адрес компьютера.
      } finally {
        setLinkBusy(false);
      }
    }
    const base = String(parsed?.base || linkBase.trim()).replace(/\/+$/, '');
    const code = parsed?.code ?? raw;
    if (!base) {
      setLinkNote({ ok: false, text: 'Укажи адрес компьютера (например http://192.168.1.5:8787) или отсканируй QR' });
      return;
    }
    if (!/^https?:\/\//i.test(base)) {
      setLinkNote({ ok: false, text: 'Адрес компьютера должен начинаться с http:// или https://' });
      return;
    }
    setLinkBusy(true);
    try {
      const res = await claimPair(base, code);
      rememberJoin(base, res.token);
      try {
        localStorage.setItem('panel.pcBase', base);
      } catch {
        /* нет доступа к localStorage */
      }
      setLinkCode('');
      setScanOpen(false);
      setLinkNote({ ok: true, text: 'Компьютер подключён — открываем проекты…' });
      window.setTimeout(goApp, 800);
    } catch (err) {
      setLinkNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось подключиться к компьютеру' });
    } finally {
      setLinkBusy(false);
    }
  };

  /** Результат сканирования QR: ссылка с кодом или просто код при заполненном адресе. */
  const onScanResult = (text: string) => {
    const parsed = parsePairLink(text);
    if (parsed) {
      if (!parsed.p2p) setLinkBase(parsed.base);
      void linkToPc(text);
      return;
    }
    if (linkBase.trim()) {
      setLinkCode(text);
      void linkToPc(text);
      return;
    }
    setScanOpen(false);
    setLinkCode(text);
    setLinkNote({ ok: false, text: 'В QR нет адреса компьютера — укажи адрес и нажми «Подключиться»' });
  };

  const checkServer = async () => {
    setServerCheck('Проверяем…');
    try {
      await api.health();
      setServerCheck('Сервер отвечает');
    } catch {
      setServerCheck('Сервер недоступен');
    }
  };

  /** Проверка обновлений: узнать о новой сборке на сайте. */
  const runUpdateCheck = async () => {
    setUpd({ kind: 'checking' });
    setUpdNote('');
    try {
      const res = await checkUpdate();
      setUpdSource(res.manifest.source === 'github' ? 'github' : 'site');
      if (isUpdateAvailable({ version: APP_VERSION, build }, res.manifest)) {
        setUpd({ kind: 'available', manifest: res.manifest, env: res.env });
      } else {
        setUpd({ kind: 'latest' });
      }
    } catch (err) {
      setUpd({ kind: 'error', message: (err as Error)?.message ?? 'Не удалось проверить обновления' });
    }
  };

  const clearThumbs = () => {
    try {
      localStorage.removeItem('panel.cloud.thumbs');
    } catch {
      /* нет доступа */
    }
    for (const p of localProjects()) {
      if (p.thumb) updateLocalProject(p.id, { thumb: undefined });
    }
    setDataTick((t) => t + 1);
  };

  const wipeLocal = async () => {
    for (const p of localProjects()) {
      await deleteLocalProject(p.id);
      dropChatScope('lp:' + p.id);
    }
    dropChatScope('draft');
    setLocalActiveId(null);
    clearThumbs();
    syncChatScope();
    resetChatScope();
    setConfirmWipe(false);
    setDataTick((t) => t + 1);
  };

  const providerModelsAll = cloud.providerModels[activeProvider]?.length
    ? cloud.providerModels[activeProvider]
    : activeProvider === 'custom'
      ? []
      : activeDef.fallback;
  const models = providerModelsAll.filter((m) => {
    const q = keySearch.trim().toLowerCase();
    if (!q) return true;
    return (m.id + ' ' + (m.name ?? '') + ' ' + (m.desc ?? '')).toLowerCase().includes(q);
  });

  const bridgeReady = !!bridge && bridge.providers.some((p) => p.available && p.models.length > 0);

  const tunnelUrl = tunnel?.state === 'on' && tunnel.url ? tunnel.url : '';
  const directUrl = hostInternet?.state === 'on' && hostInternet.url ? hostInternet.url : '';
  const pairBase = directUrl || tunnelUrl || lanUrl;
  const p2pUrl = pair ? p2pLink(peerHostId(), pair.code) : '';
  const directPairUrl = pair && pairBase ? pairLink(pairBase, pair.code) : '';
  const pairUrl = p2pUrl;
  const p2p = hostP2PStatus();
  const pairLeft = pair ? Math.max(0, Math.floor((pair.expiresAt - Date.now()) / 1000)) : 0;
  const pairLeftText =
    String(Math.floor(pairLeft / 60)).padStart(2, '0') + ':' + String(pairLeft % 60).padStart(2, '0');

  /** Общий блок для ПК: устройства аккаунта и синхронизация (вместо ручного QR и кода). */
  const phonePairBlock = () => (
    <>
      {acc.user ? (
        <AccountDevices compact />
      ) : (
        <p className="st-note">
          Войдите в аккаунт Project Tor на этом компьютере — он появится в списке устройств аккаунта, и с телефона
          или из браузера можно будет подключиться к нему в один клик, без QR и одноразовых кодов.
        </p>
      )}
      {raNote ? (
        <div className={'st-note ' + (raNote.ok ? 'st-note-ok' : 'st-note-err')} data-remote="note">
          {raNote.text}
        </div>
      ) : null}
      <p className="st-note">
        Список устройств аккаунта синхронизируется между ними: компьютер, телефон и браузер видны на всех устройствах,
        кто в сети — видно сразу. Проекты синхронизируются через облако аккаунта.
      </p>
    </>
  );

  const localSub =
    localOk === null
      ? 'проверяем локальный сервер…'
      : !localOk
        ? 'нужен Project Tor на компьютере'
        : (localStatus?.models.length ?? 0) +
          ' из ' +
          LOCAL_MODEL_CATALOG.length +
          ' установлено · ' +
          (localStatus?.runtimeInstalled ? 'движок на месте' : 'движок не поставлен');

  const pageTitle: Record<Page, string> = {
    list: 'Настройки',
    account: 'Аккаунт',
    ai: 'ИИ-агент',
    local: 'Локальные модели',
    sandbox: 'Песочница',
    planner: 'Календарь и дела',
    view: 'Шрифт и размер',
    notify: 'Уведомления',
    data: 'Данные',
    errors: 'Ошибки и отчёты',
    about: 'О приложении',
    desktop: 'Приложение'
  };

  const listRows: { id: Page; icon: string; title: string; sub: string; tone: string }[] = [
    {
      id: 'account',
      icon: 'group',
      title: 'Аккаунт',
      sub: cloudOn ? cloud.user?.email ?? 'Облако подключено' : 'Локальный режим',
      tone: 'st-i1'
    },
    {
      id: 'ai',
      icon: 'sparkles',
      title: 'ИИ-агент',
      sub:
        cloud.chatModel +
        (isBridgeModel(cloud.chatModel) || isLocalModel(cloud.chatModel) || cloud.chatModel.startsWith('pollinations/')
          ? ' · бесплатно'
          : hasKeyForModel(cloud.chatModel)
            ? ' · ключ задан'
            : ' · без ключа'),
      tone: 'st-i2'
    },
    {
      id: 'local',
      icon: 'aim',
      title: 'Локальные модели',
      sub: localSub,
      tone: 'st-i6'
    },
    {
      id: 'sandbox',
      icon: 'sandbox',
      title: 'Песочница',
      sub:
        sb.state === 'loading'
          ? 'проверяем…'
          : sb.state === 'off'
            ? 'нужен сервер Project Tor'
            : (sb.st?.mode === 'container' ? 'контейнер ' + String(sb.st?.runtime?.kind || '') : 'папка без контейнера') +
              ' · ' +
              (Number(sb.st?.files) || 0) +
              ' файлов · ' +
              sbHuman(Number(sb.st?.bytes) || 0),
      tone: 'st-i6'
    },
    {
      id: 'planner',
      icon: 'calendar',
      title: 'Календарь и дела',
      sub:
        pl.state === 'loading'
          ? 'проверяем…'
          : pl.state === 'off'
            ? 'нужен сервер Project Tor'
            : 'событий: ' + plEvents.length + ' · дел открыто: ' + plTodos.filter((t) => !t.done).length + ' · заданий: ' + plSched.length,
      tone: 'st-i6'
    },
    {
      id: 'view',
      icon: 'type',
      title: 'Шрифт и размер',
      sub: fontById(ui.font).label + ' · ' + ui.size + ' px',
      tone: 'st-i5'
    },
    {
      id: 'notify',
      icon: 'bell',
      title: 'Уведомления',
      sub:
        [
          ntfPrefs.sound ? 'звук' : 'без звука',
          ntfPrefs.voice ? 'голос' : 'без голоса',
          ntfPrefs.browser ? 'уведомления браузера' : 'только в окне'
        ].join(' · '),
      tone: 'st-i2'
    },
    {
      id: 'data',
      icon: 'folder',
      title: 'Данные',
      sub: locals.length + ' локальных · ' + humanSize(localsSize),
      tone: 'st-i3'
    },
    ...(isDesktopShell()
      ? [
          {
            id: 'desktop' as Page,
            icon: 'monitor',
            title: 'Приложение',
            sub: 'трей · автозапуск · мини-чат',
            tone: 'st-i2'
          }
        ]
      : []),
    {
      id: 'errors',
      icon: 'alert',
      title: 'Ошибки и отчёты',
      sub: errIssues.length ? 'проблем: ' + errIssues.length + ' · собрано ' + errEvents.length : 'ошибок не было',
      tone: 'st-i4'
    },
    {
      id: 'about',
      icon: 'help',
      title: 'О приложении',
      sub: 'версия ' + APP_VERSION + ' · сборка ' + build,
      tone: 'st-i4'
    }
  ];


  return (
    <div className="pm st">
      <div className="pm-scroll">
        <div className="pg">
        <header className="st-top">
          {page !== 'list' ? (
            <button
              className="st-back"
              onClick={() => goPage('list')}
              aria-label="Назад к настройкам"
            >
              <Icon name="arrowLeft" size={20} />
            </button>
          ) : null}
          <h1>{pageTitle[page]}</h1>
        </header>

        {page === 'list' ? (
          <div className="st-list" key={dataTick}>
            {listRows.map((r) => (
              <button key={r.id} className="st-item" onClick={() => goPage(r.id)}>
                <span className={'st-item-ic ' + r.tone}>
                  <Icon name={r.icon} size={20} />
                </span>
                <span className="st-item-text">
                  <span className="st-item-title">{r.title}</span>
                  <span className="st-item-sub">{r.sub}</span>
                </span>
                <Icon name="chevronDown" size={18} className="st-item-chev" />
              </button>
            ))}
            <div className="st-foot">Project Tor · сборка {build}</div>
          </div>
        ) : null}

        {page === 'account' ? (
          <div className="acc" data-account="cloud">
            {acc.user ? (
              <>
                <section className="st-card acc-hero">
                  <div className="acc-hero-main">
                    <div className="acc-ava-wrap">
                      <span className="acc-ava acc-ava-ini" aria-hidden="true">
                        {(acc.user.name || acc.user.email || 'P').trim().charAt(0).toUpperCase()}
                      </span>
                      {acc.user.avatar ? (
                        <img
                          className="acc-ava acc-ava-img"
                          data-account="avatar"
                          src={acc.user.avatar}
                          alt=""
                          onError={(e) => {
                            e.currentTarget.style.display = 'none';
                          }}
                        />
                      ) : null}
                      <label className="acc-cam" data-account="avatar-pick" title="Сменить фото">
                        <Icon name="image" size={14} />
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/*"
                          data-account="avatar-input"
                          disabled={acc.busy}
                          onChange={(e) => {
                            const f = e.target.files && e.target.files[0];
                            e.currentTarget.value = '';
                            if (f) void acc.saveAvatar(f);
                          }}
                        />
                      </label>
                    </div>
                    <div className="acc-hero-text">
                      <div className="acc-name" data-account="name">{acc.user.name || 'Пользователь'}</div>
                      <div className="acc-mail">{acc.user.email || acc.user.id}</div>
                      <div className="acc-chips">
                        <span className="acc-chip is-on"><Icon name="check" size={12} />Аккаунт Project Tor</span>
                        <span className="acc-chip">Устройства синхронизируются</span>
                      </div>
                    </div>
                  </div>
                  <div className="acc-hero-actions">
                    <label className="acc-action acc-photo-btn" data-account="avatar-pick2">
                      <Icon name="image" size={15} />
                      Сменить фото
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/*"
                        data-account="avatar-input2"
                        disabled={acc.busy}
                        onChange={(e) => {
                          const f = e.target.files && e.target.files[0];
                          e.currentTarget.value = '';
                          if (f) void acc.saveAvatar(f);
                        }}
                      />
                    </label>
                    {acc.user.avatarCustom ? (
                      <button
                        type="button"
                        className="acc-action"
                        data-account="avatar-remove"
                        disabled={acc.busy}
                        onClick={() => void acc.removeAvatar()}
                      >
                        Удалить фото
                      </button>
                    ) : null}
                  </div>
                </section>

                <section className="st-card acc-card">
                  <div className="acc-sec-head">
                    <span className="acc-sec-title">Профиль</span>
                  </div>
                  <div className="acc-field">
                    <span className="acc-field-label">Имя</span>
                    <div className="acc-field-row">
                      <input
                        className="st-input acc-input"
                        data-account="name-input"
                        placeholder="Как вас называть"
                        value={accName}
                        maxLength={80}
                        onChange={(e) => setAccName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && accName.trim() && !acc.busy) void acc.saveName(accName);
                        }}
                      />
                      <button
                        className="st-btn acc-save"
                        data-account="save-name"
                        disabled={acc.busy || !accName.trim() || accName.trim() === (acc.user.name || '')}
                        onClick={() => void acc.saveName(accName)}
                      >
                        Сохранить
                      </button>
                    </div>
                    <p className="st-note">Имя и фото видны в приложении и на сайте — вход через GitHub или Google их не перезаписывает.</p>
                  </div>
                </section>

                <section className="st-card acc-card">
                  <div className="acc-sec-head">
                    <span className="acc-sec-title">Способы входа</span>
                  </div>
                  <div className="acc-prov">
                    {(['github', 'google'] as const).map((p) => {
                      const linked = !!acc.user?.providers?.[p];
                      const prov = linked ? acc.user!.providers[p] : null;
                      return (
                        <div key={p} className="acc-prov-row">
                          <span className={'acc-prov-ico' + (linked ? ' is-on' : '')} aria-hidden="true">
                            {p === 'github' ? <Icon name="github" size={16} /> : <span className="acc-g">G</span>}
                          </span>
                          <span className="acc-prov-text">
                            <span className="acc-prov-name">{p === 'github' ? 'GitHub' : 'Google'}</span>
                            <span className="acc-prov-sub">{linked ? prov?.label || 'привязан' : 'не привязан'}</span>
                          </span>
                          {linked ? (
                            <button
                              className="st-btn ghost acc-small"
                              data-account={'unlink-' + p}
                              disabled={acc.busy}
                              onClick={() => void acc.unlink(p)}
                            >
                              Отвязать
                            </button>
                          ) : (
                            <button
                              className="st-btn acc-small"
                              data-account={'link-' + p}
                              disabled={acc.busy}
                              onClick={() => void acc.link(p)}
                            >
                              Привязать
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <p className="st-note">Один из способов входа должен оставаться привязанным — иначе в аккаунт нельзя будет войти.</p>
                </section>

                <section className="st-card acc-card">
                  <div className="acc-sec-head">
                    <span className="acc-sec-title">Устройства аккаунта</span>
                  </div>
                  <AccountDevices compact />
                </section>

                <details className="st-card acc-more">
                  <summary className="acc-more-sum">
                    <span className="acc-sec-title">Синхронизация и локальный сервер</span>
                    <span className={'st-badge' + (cloudOn ? ' is-on' : '')}>{cloudOn ? 'облако подключено' : 'локально'}</span>
                  </summary>
                  <div className="acc-more-body">
                    {!cloud.serverEnabled && !serverOpen ? (
                      <div className="acc-more-row">
                        <p className="st-note">
                          Аккаунт синхронизирует проекты между устройствами. Пока сервер не подключён, всё работает
                          локально и ничего настраивать не нужно.
                        </p>
                        <div className="st-row">
                          <button className="st-btn ghost acc-small" onClick={() => setServerOpen(true)}>
                            <Icon name="monitor" size={15} />
                            Подключить сервер
                          </button>
                        </div>
                      </div>
                    ) : null}

                    {cloud.serverEnabled && cloud.user ? (
                      <div className="acc-more-row">
                        <p className="st-note">Облако подключено — проекты, подходы агента и заготовки синхронизируются между устройствами.</p>
                        <div className="st-row">
                          <button className="st-btn ghost acc-small" onClick={() => void cloud.refresh()}>
                            <Icon name="undo" size={15} />
                            Обновить проекты
                          </button>
                          <button className="st-btn ghost acc-small" onClick={() => cloud.logout()}>
                            <Icon name="logout" size={15} />
                            Выйти из облака
                          </button>
                        </div>
                      </div>
                    ) : null}

                    {cloud.serverEnabled && !cloud.user ? (
                      <div className="acc-more-row">
                        <div className="st-row">
                          <input
                            className="st-input"
                            type="email"
                            placeholder="Почта"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                          />
                          <input
                            className="st-input"
                            type="password"
                            placeholder="Пароль"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                          />
                        </div>
                        <div className="st-row">
                          <button
                            className="st-btn acc-small"
                            disabled={cloud.busy || !email || !password}
                            onClick={() => {
                              void cloud.login(email, password);
                              setEmail('');
                              setPassword('');
                              setNote('Вход выполнен');
                            }}
                          >
                            Войти
                          </button>
                          <button
                            className="st-btn ghost acc-small"
                            disabled={cloud.busy || !email || !password}
                            onClick={() => {
                              void cloud.register(email, password);
                              setEmail('');
                              setPassword('');
                              setNote('Аккаунт создан');
                            }}
                          >
                            Регистрация
                          </button>
                          <button className="st-btn ghost acc-small" disabled={cloud.busy} onClick={() => void cloud.enterGuest()}>
                            <Icon name="monitor" size={15} />
                            Войти как гость
                          </button>
                        </div>
                      </div>
                    ) : null}

                    {!cloud.serverEnabled ? (
                      <div className="acc-more-row">
                        <div className="st-row">
                          <button className="st-btn ghost acc-small" onClick={() => setServerOpen((v) => !v)}>
                            <Icon name="chevronDown" size={15} />
                            {serverOpen ? 'Скрыть адрес сервера' : 'Свой сервер'}
                          </button>
                        </div>
                        {serverOpen ? (
                          <div className="st-row">
                            <input
                              className="st-input"
                              type="text"
                              placeholder="https://panel.example.com"
                              value={serverUrl}
                              onChange={(e) => setServerUrl(e.target.value)}
                            />
                            <button
                              className="st-btn acc-small"
                              disabled={!serverUrl.trim()}
                              onClick={() => {
                                cloud.setServer(serverUrl.trim());
                                setNote('Сервер подключён');
                              }}
                            >
                              <Icon name="check" size={15} />
                              Сохранить
                            </button>
                          </div>
                        ) : null}
                        <p className="st-note">Нужно только если вы подняли собственный сервер Project Tor.</p>
                      </div>
                    ) : null}

                    {cloud.serverEnabled ? (
                      <div className="acc-more-row">
                        <div className="st-row">
                          <button className="st-btn ghost acc-small" onClick={() => cloud.setServer('')}>
                            <Icon name="logout" size={15} />
                            Отключить сервер и работать локально
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                </details>

                <section className="st-card acc-danger-card">
                  <div className="acc-danger-row">
                    <button className="st-btn ghost acc-small" data-account="logout" disabled={acc.busy} onClick={() => void acc.logout()}>
                      Выйти из аккаунта
                    </button>
                    {accDelAsk ? (
                      <span className="acc-del-confirm">
                        <button
                          className="st-btn ghost st-btn-danger acc-small"
                          data-account="delete-confirm"
                          disabled={acc.busy}
                          onClick={() => {
                            setAccDelAsk(false);
                            void acc.remove();
                          }}
                        >
                          Удалить навсегда
                        </button>
                        <button className="st-btn ghost acc-small" onClick={() => setAccDelAsk(false)}>
                          Отмена
                        </button>
                      </span>
                    ) : (
                      <button
                        className="st-btn ghost st-btn-danger acc-small"
                        data-account="delete"
                        disabled={acc.busy}
                        onClick={() => setAccDelAsk(true)}
                      >
                        Удалить аккаунт
                      </button>
                    )}
                  </div>
                  <p className="st-note">Удаление необратимо: профиль, фото, привязки и устройства будут удалены.</p>
                </section>
              </>
            ) : (
              <section className="st-card acc-signin">
                <div className="acc-signin-mark" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">
                    <circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" strokeWidth="1.7" />
                    <path d="M12 5.9 L18.1 12 L12 18.1 L5.9 12 Z" fill="#FF4D2E" />
                    <circle cx="12" cy="12" r="2.1" fill="#12161C" />
                    <circle cx="12" cy="12" r="0.95" fill="#FFFFFF" />
                  </svg>
                </div>
                <div className="acc-signin-title">Войдите в аккаунт Project Tor</div>
                <p className="st-note">
                  Один аккаунт для приложения и сайта: проекты, устройства и профиль синхронизируются между вашими
                  устройствами. Вход через браузер — пароль остаётся у провайдера.
                </p>
                <div className="acc-signin-btns">
                  <button
                    className="st-btn acc-signin-btn"
                    data-account="login-google"
                    disabled={acc.busy}
                    onClick={() => void acc.login('google')}
                  >
                    <span className="acc-g">G</span>
                    Продолжить с Google
                  </button>
                  <button
                    className="st-btn ghost acc-signin-btn"
                    data-account="login-github"
                    disabled={acc.busy}
                    onClick={() => void acc.login('github')}
                  >
                    <Icon name="github" size={16} />
                    Продолжить с GitHub
                  </button>
                </div>
              </section>
            )}
            {acc.note ? (
              <p className={'acc-note ' + (acc.note.ok ? 'is-ok' : 'is-err')} data-account="note">
                {acc.note.text}
              </p>
            ) : null}
            {note ? <div className="acc-note is-ok">{note}</div> : null}
            {cloud.error ? <div className="acc-note is-err">{cloud.error}</div> : null}
          </div>
        ) : null}

        {page === 'ai' ? (
          <>
            <section className="st-card">
              <div className="st-row-between">
                <span className="st-label">Провайдер моделей</span>
                <span className="st-badge">{keysCount ? 'ключей: ' + keysCount : 'ключей нет'}</span>
              </div>
              <div className="st-providers" role="listbox" aria-label="Провайдер моделей">
                {PROVIDERS.map((p) => {
                  const on = p.id === activeProvider;
                  const saved =
                    Boolean(cloud.providerKeys[p.id]) ||
                    (p.id === 'custom' && Boolean(cloud.customProvider.baseUrl));
                  return (
                    <button
                      key={p.id}
                      type="button"
                      role="option"
                      aria-selected={on}
                      className={'st-provider' + (on ? ' is-on' : '')}
                      data-provider={p.id}
                      onClick={() => selectProvider(p.id)}
                    >
                      <BrandMark brand={p.id} size={18} />
                      <span className="st-provider-name">{p.short}</span>
                      {saved ? <span className="st-provider-dot" aria-hidden="true" /> : null}
                    </button>
                  );
                })}
              </div>
              <p className="st-note">
                Выбери провайдера и сохрани его ключ — модели появятся здесь и в выборе модели у агента.
                Ключи хранятся на сервере Project Tor и синхронизируются между браузером и приложением.
              </p>
            </section>

            <section className="st-card">
              <div className="st-row-between">
                <span className="st-label">Ключ {activeDef.title}</span>
                <span className={'st-badge' + (hasKey ? ' is-on' : '')}>{hasKey ? 'ключ задан' : 'ключа нет'}</span>
              </div>
              {activeDef.note ? <p className="st-note">{activeDef.note}</p> : null}
              {activeProvider === 'cloudflare' ? (
                <div className="st-row">
                  <input
                    className="st-input"
                    placeholder="Account ID Cloudflare (32 символа; если пусто — определим по токену)"
                    value={cfAccount}
                    spellCheck={false}
                    autoCapitalize="none"
                    onChange={(e) => {
                      setCfAccountInput(e.target.value);
                      setKeyCheck(null);
                    }}
                  />
                </div>
              ) : null}
              {activeProvider === 'custom' ? (
                <>
                  <div className="st-row">
                    <input
                      className="st-input"
                      placeholder="Название (например, Мой сервер)"
                      value={customName}
                      onChange={(e) => setCustomName(e.target.value)}
                    />
                  </div>
                  <div className="st-row">
                    <input
                      className="st-input"
                      placeholder="https://api.example.com/v1"
                      value={customBase}
                      onChange={(e) => {
                        setCustomBase(e.target.value);
                        setKeyCheck(null);
                      }}
                    />
                  </div>
                </>
              ) : null}
              <div className="st-row">
                <input
                  className="st-input"
                  type="password"
                  placeholder={activeDef.keyHint}
                  value={keyValue}
                  onChange={(e) => {
                    setKeyValue(e.target.value);
                    setKeyCheck(null);
                  }}
                />
                <button
                  className="st-btn"
                  disabled={
                    activeProvider === 'custom'
                      ? !customBase.trim()
                      : !keyValue.trim() && !(activeProvider === 'cloudflare' && hasKey && cfAccount.trim() !== cloud.cfAccount)
                  }
                  onClick={() => void saveProviderKey()}
                >
                  <Icon name="check" size={16} />
                  Сохранить
                </button>
              </div>
              <div className="st-row">
                <button
                  className="st-btn ghost"
                  disabled={
                    checking ||
                    (activeProvider === 'custom' ? !customBase.trim() : !keyValue.trim() && !hasKey)
                  }
                  onClick={() => void verifyKey()}
                >
                  <Icon name="flask" size={16} />
                  {checking ? 'Проверяем…' : 'Проверить ключ'}
                </button>
                {activeProvider !== 'custom' && activeDef.keyUrl ? (
                  <a className="st-btn ghost" href={activeDef.keyUrl} target="_blank" rel="noreferrer">
                    <Icon name="link" size={16} />
                    Где взять ключ
                  </a>
                ) : null}
                {hasKey ? (
                  <button className="st-btn ghost" onClick={() => void deleteProviderKey()}>
                    <Icon name="trash" size={16} />
                    Удалить ключ
                  </button>
                ) : null}
              </div>
              {activeProvider === 'cloudflare' ? (
                <div className="st-cf-oauth" data-cf-oauth="1" style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--line)' }}>
                  <div className="st-row-between">
                    <span className="st-label">Или войти через Cloudflare (OAuth)</span>
                    <span className={'st-badge' + (cloud.cfOauth ? ' is-on' : '')} data-cf-oauth="badge">
                      {cloud.cfOauth ? 'OAuth подключён' : 'не подключён'}
                    </span>
                  </div>
                  <p className="st-note">
                    Один раз создай OAuth-клиент в Cloudflare: <b>Manage Account → OAuth clients → Create client</b>. Redirect URL —{' '}
                    <code>http://localhost:8976/oauth/callback</code>, Token authentication method — <b>None (PKCE)</b>, scopes: Account
                    Settings Read, Workers AI Read, Workers AI Write, Account Analytics Read. Вставь Client ID сюда — дальше вход одной
                    кнопкой, токен обновляется сам.
                  </p>
                  <div className="st-row">
                    <input
                      className="st-input"
                      data-cf-oauth="client"
                      placeholder="OAuth Client ID (из Cloudflare)"
                      value={cfClientId}
                      spellCheck={false}
                      autoCapitalize="none"
                      onChange={(e) => {
                        setCfClientId(e.target.value);
                        setCfOauthNote(null);
                      }}
                    />
                    <button
                      className="st-btn"
                      type="button"
                      data-cf-oauth="start"
                      disabled={cfOauthBusy || !cfClientId.trim()}
                      onClick={() => void startCfOauth()}
                    >
                      <Icon name={cfOauthBusy ? 'clock' : 'link'} size={16} />
                      {cfOauthBusy ? 'Ждём подтверждение…' : 'Войти через Cloudflare'}
                    </button>
                  </div>
                  {cfOauthNote ? (
                    <div className={'st-note ' + (cfOauthNote.ok ? 'st-note-ok' : 'st-note-err')} data-cf-oauth="note">
                      {cfOauthNote.text}
                    </div>
                  ) : null}
                </div>
              ) : null}
              {keyCheck ? (
                <div className={'st-note ' + (keyCheck.ok ? 'st-note-ok' : 'st-note-err')}>{keyCheck.text}</div>
              ) : null}
              <p className="st-note">
                {cloudOn
                  ? 'Ключ сохраняется на твоём сервере Project Tor и синхронизируется между устройствами.'
                  : 'Сервер не подключён — ключ хранится только в этом браузере.'}
              </p>
            </section>

            {activeProvider === 'cloudflare' && hasKey ? (
              <section className="st-card" data-cf-usage="1">
                <div className="st-row-between">
                  <span className="st-label">Бесплатный лимит Cloudflare сегодня</span>
                  <button
                    className="st-btn ghost"
                    type="button"
                    data-cf-usage="refresh"
                    disabled={!!cfUsage?.loading}
                    onClick={() => void loadCfUsage()}
                  >
                    <Icon name="replace" size={16} />
                    {cfUsage?.loading ? 'Обновляем…' : 'Обновить'}
                  </button>
                </div>
                {cfUsage?.data ? (
                  (() => {
                    const u = cfUsage.data;
                    const pct = Math.min(100, Math.round((u.used / Math.max(1, u.limit)) * 100));
                    const leftMs = Math.max(0, u.resetAt - Date.now());
                    const hours = Math.floor(leftMs / 3600000);
                    const mins = Math.floor((leftMs % 3600000) / 60000);
                    const color = u.used >= u.limit ? 'var(--danger)' : pct >= 80 ? '#f0a020' : 'var(--accent)';
                    return (
                      <>
                        <div
                          aria-hidden="true"
                          style={{ height: 10, borderRadius: 999, background: 'var(--line)', overflow: 'hidden', margin: '4px 0 10px' }}
                        >
                          <div style={{ width: pct + '%', height: '100%', borderRadius: 999, background: color }} />
                        </div>
                        <div className="st-row-between" style={{ padding: '0 0 6px' }}>
                          <span className="st-note" data-cf-used="1" style={{ margin: 0 }}>
                            Съедено <b>{fmtNeurons(u.used)}</b> из {fmtNeurons(u.limit)} neurons ({pct}%) · запросов: {fmtNeurons(u.requests)}
                          </span>
                          <span className={'st-badge' + (u.used >= u.limit ? '' : ' is-on')} data-cf-left="1">
                            {u.used >= u.limit ? 'лимит исчерпан' : 'осталось ' + fmtNeurons(u.remaining)}
                          </span>
                        </div>
                        <p className="st-note">
                          {u.used >= u.limit
                            ? 'Бесплатный лимит на сегодня закончился — Cloudflare будет отвечать ошибкой до сброса. '
                            : 'Бесплатный лимит Workers AI — 10 000 neurons в сутки. '}
                          Сброс через {hours} ч {mins} м (00:00 UTC). Токены: вход {fmtNeurons(u.inputTokens)} · выход {fmtNeurons(u.outputTokens)}.
                        </p>
                        {u.models.length ? (
                          <p className="st-note" data-cf-models="1">
                            Больше всего съели:{' '}
                            {u.models
                              .map((mm) => mm.modelId.replace(/^@(cf|hf)\//, '') + ' — ' + fmtNeurons(mm.neurons) + ' neurons')
                              .join(' · ')}
                          </p>
                        ) : null}
                      </>
                    );
                  })()
                ) : cfUsage?.error ? (
                  <div className="st-note st-note-err" data-cf-used="err">
                    {cfUsage.error}
                    <br />
                    Добавь токену право «Account Analytics: Read» в панели Cloudflare — и расход появится здесь.
                  </div>
                ) : (
                  <p className="st-note">{cfUsage?.loading ? 'Считаем расход…' : 'Нажми «Обновить», чтобы увидеть, сколько бесплатных neurons съедено сегодня.'}</p>
                )}
              </section>
            ) : null}

            <div className="st-row-between" style={{ padding: '0 16px' }}>
              <h2 className="st-h" style={{ margin: 0 }}>Модели {activeDef.title}</h2>
              {activeProvider !== 'minimax' && hasKey ? (
                <button className="st-btn ghost" disabled={modelsBusy} onClick={() => void refreshProviderModels()}>
                  <Icon name="replace" size={16} />
                  {modelsBusy ? 'Обновляем…' : 'Обновить список'}
                </button>
              ) : null}
            </div>
            <div className="st-row" style={{ padding: '0 16px', maxWidth: 1088 }}>
              <input
                className="st-input"
                placeholder="Поиск по моделям"
                value={keySearch}
                onChange={(e) => setKeySearch(e.target.value)}
              />
            </div>
            {models.length ? (
              <div className="st-models">
                {models.map((m) => {
                  const full = fullModelId(activeProvider, m.id);
                  return (
                    <button
                      key={full}
                      className={'st-model' + (full === cloud.chatModel ? ' is-on' : '')}
                      onClick={() => {
                        cloud.setModel(full);
                        setNote('Модель: ' + full);
                      }}
                    >
                      <span className="st-model-radio" />
                      <BrandMark brand={activeProvider} size={18} />
                      <span className="st-model-text">
                        <span className="st-model-name">{m.name || m.id}</span>
                        <span className="st-model-desc">{m.desc || modelDesc(full)}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="st-note" style={{ padding: '0 16px' }}>
                {activeProvider === 'custom'
                  ? 'Укажи Base URL и сохрани — загрузим список моделей твоего API.'
                  : 'Сохрани ключ — загрузим список моделей провайдера.'}
              </p>
            )}

            <p className="st-note">Картинки по описанию (add_image, replace_image): бесплатный Flux через Pollinations — без ключа и оплаты.</p>
            <section className="st-card" style={{ marginTop: 10 }} data-setting="multitask">
              <button
                type="button"
                role="switch"
                aria-checked={cloud.multitask}
                className="st-toggle"
                data-toggle="multitask"
                onClick={() => cloud.setMultitask(!cloud.multitask)}
              >
                <span className="st-toggle-text">
                  <span className="st-toggle-title">Мультитаск</span>
                  <span className="st-toggle-sub">
                    {cloud.multitask
                      ? 'Включён: агент держит 80k и запускает сабагентов'
                      : 'Выключен: один агент с окном 200k'}
                  </span>
                </span>
                <span className="st-toggle-knob" />
              </button>
              <p className="st-note">
                В разговоре основной агент держит до 80k контекста и сам запускает сабагентов инструментом subagent:
                они получают тот же системный промпт, схемы и переписку — префикс запроса не меняется и кэш попадает.
                Окно сабагента — 200k. Включено по умолчанию для режима разговора.
              </p>
            </section>

            <section className="st-card" style={{ marginTop: 10 }} data-setting="branching">
              <div className="st-row-between">
                <span className="st-label">Ветвление контекста</span>
                <span className={'st-badge' + (cloud.branching !== 'off' ? ' is-on' : '')}>
                  {cloud.branching === 'off' ? 'выкл' : cloud.branching === 'linear' ? 'линейно' : cloud.branching === 'strict' ? 'строго (только ветка)' : 'веер'}
                </span>
              </div>
              <div className="st-row" data-branching-modes>
                {(
                  [
                    ['off', 'Выкл'],
                    ['linear', 'Линейно'],
                    ['fanout', 'Линейно + веер'],
                    ['strict', 'Строго (поиск только веткой)']
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={'st-btn' + (cloud.branching === id ? '' : ' ghost')}
                    data-branching={id}
                    aria-pressed={cloud.branching === id}
                    onClick={() => cloud.setBranching(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="st-note">
                Ветка — отдельная короткая сессия с тем же системным промптом и инструментами, но без копии переписки:
                родителю возвращается только итог (и патч файлов, если задан scope), а шаги и токены видны в карточке
                «Ветка …». «Линейно» — ветки идут по очереди; «Линейно + веер» — ещё и несколько research-веток
                одним шагом параллельно. Выключено — инструмента branch нет, агент работает одним контекстом.
              </p>
            </section>

            <section className="st-card" style={{ marginTop: 10 }}>
              <div className="st-row-between">
                <span className="st-label">Локальные модели</span>
                <span className={'st-badge' + (localOk && localStatus?.models.length ? ' is-on' : '')}>
                  {localOk === null
                    ? 'проверяем…'
                    : localOk
                      ? (localStatus?.models.length ?? 0) + ' установлено'
                      : 'недоступны'}
                </span>
              </div>
              <p className="st-note">
                Модели, которые работают на твоём компьютере: движок llama.cpp, установка из каталога, запуск и выбор.
              </p>
              <button className="st-btn ghost" onClick={() => goPage('local')}>
                <Icon name="aim" size={16} />
                Открыть локальные модели
              </button>
            </section>

            <section className="st-card" style={{ marginTop: 10 }} data-bridge="settings">
              <div className="st-row-between">
                <span className="st-label">Antigravity и Zed</span>
                <span className={'st-badge' + (bridgeReady ? ' is-on' : '')}>
                  {bridgeBusy && !bridge ? 'проверяем…' : bridgeReady ? 'модели в списке' : 'не подключены'}
                </span>
              </div>
              {(bridge?.providers ?? []).map((p) => (
                <div key={p.id} className="st-bridge-row" data-bridge={p.id}>
                  <div className="st-row-between">
                    <span className="st-label">{p.title}</span>
                    <span className={'st-badge' + (p.available ? ' is-on' : '')}>
                      {p.available ? p.models.length + ' моделей' : 'недоступно'}
                    </span>
                  </div>
                  <p className="st-note" data-bridge-note={p.id}>
                    {p.note}
                  </p>
                </div>
              ))}
              {!bridge ? (
                <p className="st-note">
                  {bridgeBusy
                    ? 'Ищем CLI agy и токен Zed…'
                    : 'Локальный сервер не ответил — Antigravity и Zed работают в приложении Project Tor на компьютере.'}
                </p>
              ) : null}
              <div className="st-row">
                <button className="st-btn ghost" disabled={bridgeBusy} onClick={() => void loadBridge(true)}>
                  <Icon name="replace" size={16} />
                  {bridgeBusy ? 'Обновляем…' : 'Обновить список'}
                </button>
              </div>
              <p className="st-note">
                Бесплатные квоты, ключ MiniMax не нужен. Antigravity: установи CLI agy (PowerShell — irm
                https://antigravity.google/cli/install.ps1 | iex) и войди в аккаунт Google. Zed: положи токен
                аккаунта в ~/.zed_jwt_token, переменную ZED_TOKEN или установи zed2cli.
              </p>
            </section>

            {note ? <div className="st-note st-note-ok">{note}</div> : null}
          </>
        ) : null}

        {page === 'local' ? (
          <div className="lm-page" data-lm="settings">
            <LocalModels
              onPicked={(file) => {
                setNote('Модель агента: ' + file);
                void probeLocal();
              }}
            />
            {note ? <div className="st-note st-note-ok lm-picked">{note}</div> : null}
          </div>
        ) : null}

        {page === 'view' ? (
          <>
            <h2 className="st-h">Тема</h2>
            <section className="st-card" data-ui-theme-card>
              <button
                type="button"
                className="st-toggle"
                role="radio"
                data-ui-theme="light"
                aria-checked={ui.theme === 'light'}
                onClick={() => setUi(setUiTheme('light'))}
              >
                <span className="st-toggle-text">
                  <span className="st-toggle-title">Светлая</span>
                  <span className="st-toggle-sub">Бумага и графит, как на листах проекта</span>
                </span>
                <span className="st-toggle-knob" />
              </button>
              <button
                type="button"
                className="st-toggle"
                role="radio"
                data-ui-theme="dark"
                aria-checked={ui.theme === 'dark'}
                onClick={() => setUi(setUiTheme('dark'))}
              >
                <span className="st-toggle-text">
                  <span className="st-toggle-title">Тёмная</span>
                  <span className="st-toggle-sub">Тёмный графит для работы при слабом свете</span>
                </span>
                <span className="st-toggle-knob" />
              </button>
              <p className="st-note">
                Тема применяется сразу ко всему приложению — и в основном окне, и в мини-чате, и в звонке —
                и запоминается в этом браузере. Холст проекта не меняется: цвета макета остаются твоими.
              </p>
            </section>

            <h2 className="st-h">Шрифт интерфейса</h2>
            <div className="st-models">
              {UI_FONTS.map((f) => (
                <button
                  key={f.id}
                  className={'st-model' + (f.id === ui.font ? ' is-on' : '')}
                  onClick={() => setUi(setUiFont(f.id))}
                >
                  <span className="st-model-radio" />
                  <span className="st-model-text">
                    <span className="st-model-name" style={{ fontFamily: f.stack }}>
                      {f.label}
                    </span>
                    <span className="st-model-desc">{f.hint}</span>
                  </span>
                  <span className="st-font-preview" style={{ fontFamily: f.stack }}>
                    Съешь ещё булок
                  </span>
                </button>
              ))}
            </div>

            <h2 className="st-h">Размер текста</h2>
            <section className="st-card">
              <div className="st-row-between">
                <span className="st-label">Масштаб текста в интерфейсе</span>
                <span className="st-size-val">{ui.size} px</span>
              </div>
              <input
                className="st-range"
                type="range"
                min={UI_SIZE_MIN}
                max={UI_SIZE_MAX}
                step={1}
                value={ui.size}
                aria-label="Размер текста"
                onChange={(e) => setUi(setUiSize(Number(e.target.value)))}
              />
              <div className="st-range-scale">
                <span>{UI_SIZE_MIN} px — мельче</span>
                <span>{UI_SIZE_MAX} px — крупнее</span>
              </div>
              <div className="st-font-sample">
                Так будет выглядеть текст: ответы агента, настройки, кнопки и подписи. 0123456789
              </div>
              <p className="st-note">
                Размер применяется ко всему интерфейсу сразу и запоминается в этом браузере.
              </p>
            </section>

            <div className="st-row" style={{ marginTop: 10 }}>
              <button
                className="st-btn ghost"
                onClick={() => {
                  setUi(resetUiPrefs());
                  setNote('Оформление сброшено');
                }}
              >
                <Icon name="undo" size={16} />
                Сбросить оформление
              </button>
            </div>
            {note ? <div className="st-note st-note-ok">{note}</div> : null}
          </>
        ) : null}

        {page === 'notify' ? (
          <>
            <h2 className="st-h">Как зовёт агент</h2>
            <section className="st-card" data-notify-settings>
              {NOTIFY_ROWS.map((row) => (
                <button
                  key={row.key}
                  type="button"
                  role="switch"
                  aria-checked={ntfPrefs[row.key]}
                  className="st-toggle"
                  data-notify-toggle={row.key}
                  onClick={() =>
                    setNotifyPrefs({ [row.key]: !ntfPrefs[row.key] } as Partial<NotifyPrefs>)
                  }
                >
                  <span className="st-toggle-text">
                    <span className="st-toggle-title">{row.title}</span>
                    <span className="st-toggle-sub">{row.sub}</span>
                  </span>
                  <span className="st-toggle-knob" />
                </button>
              ))}
            </section>

            <h2 className="st-h">Голос звонка</h2>
            <section className="st-card" data-tts-engine-card>
              <p className="st-note">
                Где синтезировать речь для звонка. Локальный голос работает на этом компьютере — бесплатно
                и без интернета. MiniMax красивее, но тратит баланс ключа. Нажми на вариант, чтобы услышать.
              </p>
              <button
                type="button"
                className="st-toggle"
                role="radio"
                data-tts-engine="local"
                aria-checked={ntfPrefs.ttsEngine === 'local'}
                onClick={() => pickTtsEngine('local')}
              >
                <span className="st-toggle-text">
                  <span className="st-toggle-title">На компьютере</span>
                  <span className="st-toggle-sub">Локальный движок Piper — бесплатно и офлайн</span>
                </span>
                <span className="st-toggle-knob" />
              </button>
              <button
                type="button"
                className="st-toggle"
                role="radio"
                data-tts-engine="minimax"
                aria-checked={ntfPrefs.ttsEngine === 'minimax'}
                onClick={() => pickTtsEngine('minimax')}
              >
                <span className="st-toggle-text">
                  <span className="st-toggle-title">MiniMax</span>
                  <span className="st-toggle-sub">Облачный голос по ключу MiniMax (платный)</span>
                </span>
                <span className="st-toggle-knob" />
              </button>
            </section>

            {ntfPrefs.ttsEngine === 'local' ? (
              <section className="st-card" data-tts-local-card>
                <div className="st-row-between">
                  <span className="st-label">Локальный голос</span>
                  <span
                    className="st-badge"
                    data-tts-local-status={
                      ttsSrv.state === 'loading' ? 'loading' : ttsSrv.state === 'off' ? 'off' : ttsReady ? 'ready' : 'missing'
                    }
                  >
                    {ttsSrv.state === 'loading'
                      ? 'проверяю…'
                      : ttsSrv.state === 'off'
                        ? 'сервер не найден'
                        : ttsReady
                          ? 'готов'
                          : ttsSrv.status?.engineInstalled
                            ? 'голос не установлен'
                            : 'не установлен'}
                  </span>
                </div>
                <p className="st-note">
                  Голоса ставятся один раз на этот компьютер. Piper (~25 МБ движок + ~63 МБ голос) — быстрые русские
                  голоса на CPU. Kokoro 82M (190–212 МБ) — мультиязычный (английский и ещё 8 языков, без русского).
                  XTTS v2 (367 МБ – 1.75 ГБ) — русский и ещё 16 языков с клонированием по образцу. Kokoro и XTTS
                  работают через движок audio.cpp и могут считаться на видеокарте.
                </p>
                {ttsSrv.state === 'off' ? (
                  <p className="st-note st-note-bad" data-tts-off>
                    Локальный сервер не отвечает. Локальный голос работает в приложении Project Tor на компьютере;
                    на сайте доступны MiniMax и системный голос.
                  </p>
                ) : null}
                {ttsSrv.status?.unsupported ? <p className="st-note st-note-bad">{ttsSrv.status.unsupported}</p> : null}
                <div className="st-row" data-tts-families>
                  {(['piper', 'kokoro', 'xtts'] as const).map((fam) => (
                    <button
                      key={fam}
                      type="button"
                      className={'st-btn' + (ttsFamily === fam ? '' : ' ghost')}
                      data-tts-family-tab={fam}
                      aria-pressed={ttsFamily === fam}
                      onClick={() => setTtsFamily(fam)}
                    >
                      {fam === 'piper' ? 'Piper · русские' : fam === 'kokoro' ? 'Kokoro 82M' : 'XTTS v2'}
                    </button>
                  ))}
                </div>
                {ttsFamily !== 'piper' ? (
                  <div data-tts-acpp>
                    <p className="st-note">
                      {ttsSrv.status?.families?.[ttsFamily]?.note ??
                        (ttsFamily === 'kokoro'
                          ? 'Kokoro 82M — мультиязычный движок: английский и ещё 8 языков, без русского'
                          : 'XTTS v2 — русский и ещё 16 языков, клонирование голоса по образцу')}
                    </p>
                    <div className="st-voice-head">Где считать</div>
                    {(ttsSrv.status?.runtimes ?? []).map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        className="st-toggle"
                        data-tts-runtime={r.id}
                        role="radio"
                        aria-checked={chosenRuntimeId(ttsFamily) === r.id}
                        onClick={() => setTtsRuntime(r.id)}
                      >
                        <span className="st-toggle-text">
                          <span className="st-toggle-title">
                            {r.title} · {Math.round(r.sizeBytes / 1048576)} МБ
                            {ttsSrv.state === 'ok' ? (r.installed ? ' · установлен' : '') : ''}
                          </span>
                          <span className="st-toggle-sub">{r.note}</span>
                        </span>
                        <span className="st-toggle-knob" />
                      </button>
                    ))}
                    {ttsSrv.status?.gpu ? (
                      <p className="st-note" data-tts-gpu-name>
                        Видеокарта: {ttsSrv.status.gpu.name}
                      </p>
                    ) : null}
                    <div className="st-voice-head">Вариант модели</div>
                    {(ttsSrv.status?.families?.[ttsFamily]?.variants ?? []).map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        className="st-toggle"
                        data-tts-variant={v.id}
                        role="radio"
                        aria-checked={chosenVariantId(ttsFamily) === v.id}
                        onClick={() => setTtsVariant(v.id)}
                      >
                        <span className="st-toggle-text">
                          <span className="st-toggle-title">
                            {v.title} · {Math.round(v.sizeBytes / 1048576)} МБ
                            {ttsSrv.state === 'ok' ? (v.installed ? ' · установлен' : '') : ''}
                          </span>
                          <span className="st-toggle-sub">{v.note}</span>
                        </span>
                        <span className="st-toggle-knob" />
                      </button>
                    ))}
                  </div>
                ) : null}
                {(
                  [
                    { gender: 'f', title: 'Женские голоса' },
                    { gender: 'm', title: 'Мужские голоса' }
                  ] as const
                ).map((group) => (
                  <div className="st-voice-group" key={group.gender} data-tts-voice-group={group.gender}>
                    <div className="st-voice-head">{group.title}</div>
                    {ttsFamilyVoices.filter((v) => v.gender === group.gender).map((v) => {
                      const vs = ttsSrv.status?.voices.find((x) => x.id === v.id);
                      const installed = Boolean(vs?.installed);
                      return (
                        <button
                          key={v.id}
                          type="button"
                          className="st-toggle"
                          data-tts-voice={v.id}
                          aria-checked={ntfPrefs.localVoice === v.id}
                          role="radio"
                          onClick={() => pickLocalVoice(v.id)}
                        >
                          <span className="st-toggle-text">
                            <span className="st-toggle-title">
                              {v.title}
                              {ttsSrv.state === 'ok' ? (installed ? ' · установлен' : '') : ''}
                            </span>
                            <span className="st-toggle-sub">{v.character}</span>
                          </span>
                          <span className="st-toggle-knob" />
                        </button>
                      );
                    })}
                  </div>
                ))}
                <div className="st-row">
                  <button
                    className="st-btn"
                    data-tts-install
                    disabled={ttsSrv.state !== 'ok' || ttsJob?.state === 'running' || localVoiceInstalled}
                    onClick={() => runTtsInstall(ntfPrefs.localVoice)}
                  >
                    <Icon name="download" size={16} />
                    {ttsJob?.state === 'running'
                      ? 'Устанавливаем…'
                      : localVoiceInstalled
                        ? 'Голос установлен'
                        : ttsFamily === 'piper'
                          ? 'Установить локальный голос'
                          : 'Установить ' + ttsFamilyTitle}
                  </button>
                </div>
                {ttsJob?.state === 'running' ? (
                  <div className="st-progress" data-tts-progress>
                    <div className="st-progress-bar" style={{ width: Math.max(2, pctOf(ttsJob)) + '%' }} />
                    <span className="st-progress-text">
                      {ttsJob.label}… {pctOf(ttsJob)}%
                    </span>
                  </div>
                ) : null}
                {ttsJob?.state === 'error' ? (
                  <p className="st-note st-note-bad" data-tts-error>
                    {ttsJob.error || 'Не удалось установить локальный голос'}
                  </p>
                ) : null}
              </section>
            ) : (
              <section className="st-card" data-tts-minimax-card>
                <p className="st-note">
                  Голоса MiniMax (модель speech-2.5-hd-preview): женские и мужские, есть русские взрослые
                  голоса. Нужен ключ MiniMax в настройках — если его нет, звонок прозвучит системным голосом
                  браузера. Нажми на голос, чтобы услышать.
                </p>
                {(
                  [
                    { gender: 'f', title: 'Женские голоса' },
                    { gender: 'm', title: 'Мужские голоса' }
                  ] as const
                ).map((group) => (
                  <div className="st-voice-group" key={group.gender} data-tts-mm-voice-group={group.gender}>
                    <div className="st-voice-head">{group.title}</div>
                    {TTS_VOICES.filter((v) => v.gender === group.gender).map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        className="st-toggle"
                        data-tts-mm-voice={v.id}
                        aria-checked={ntfPrefs.voiceId === v.id}
                        role="radio"
                        onClick={() => pickMinimaxVoice(v.id)}
                      >
                        <span className="st-toggle-text">
                          <span className="st-toggle-title">{v.label}</span>
                          <span className="st-toggle-sub">{v.note}</span>
                        </span>
                        <span className="st-toggle-knob" />
                      </button>
                    ))}
                  </div>
                ))}
              </section>
            )}

            <section className="st-card" data-tts-speed-card>
              <div className="st-row-between">
                <span className="st-label">Скорость речи</span>
                <span className="st-badge" data-tts-speed-value>
                  {ntfPrefs.speed.toFixed(2)}×
                </span>
              </div>
              <input
                type="range"
                className="st-range"
                data-tts-speed
                min={SPEED_MIN}
                max={SPEED_MAX}
                step={0.05}
                value={ntfPrefs.speed}
                aria-label="Скорость речи"
                onChange={(e) => pickSpeed(Number(e.target.value))}
              />
              <p className="st-note">
                {SPEED_MIN.toFixed(2)}× — медленно и спокойно, {SPEED_MAX.toFixed(2)}× — быстро. Работает и для
                локального голоса, и для MiniMax.
              </p>
            </section>

            <section className="st-card vh-marble-card" data-voice-tuner-card>
              <div className="st-row-between">
                <span className="st-label">Свой голос</span>
                <span className="st-badge">шестиугольник</span>
              </div>
              <p className="st-note">
                Потяни точки шестиугольника — и голос звонка изменится: скорость, тон, яркость, характер, теплота
                и громкость. Настройка одна для обычного чата и мини-чата, работает для локального голоса и MiniMax.
              </p>
              <VoiceTuner />
            </section>

            <h2 className="st-h">Распознавание речи</h2>
            <section className="st-card" data-stt-card>
              <div className="st-row-between">
                <span className="st-label">Распознавание речи на компьютере</span>
                <span
                  className="st-badge"
                  data-stt-status={
                    sttSrv.state === 'loading' ? 'loading' : sttSrv.state === 'off' ? 'off' : sttAnyInstalled ? 'ready' : 'missing'
                  }
                >
                  {sttSrv.state === 'loading'
                    ? 'проверяю…'
                    : sttSrv.state === 'off'
                      ? 'сервер не найден'
                      : sttAnyInstalled
                        ? 'готов'
                        : sttAnyEngine
                          ? 'модель не установлена'
                          : 'не установлен'}
                </span>
              </div>
              <p className="st-note">
                Голос в звонке распознают локальные движки на компьютере — без интернета. Русская NVIDIA Parakeet Ultra
                (0.6B) и Vosk работают через sherpa-onnx: Parakeet ставит пунктуацию и заглавные и на видеокарте NVIDIA
                (CUDA) считается особенно быстро. Пока ничего не установлено, работает распознавание браузера.
              </p>
              {sttSrv.state === 'off' ? (
                <p className="st-note st-note-bad" data-stt-off>
                  Локальный сервер не отвечает — локальное распознавание речи доступно в приложении Project Tor на компьютере.
                </p>
              ) : null}
              {sttSrv.status?.cudaAvailable ? (
                <button
                  type="button"
                  className="st-toggle"
                  data-stt-gpu
                  role="switch"
                  aria-checked={Boolean(ntfPrefs.sttGpu)}
                  onClick={() => pickSttGpu(!ntfPrefs.sttGpu)}
                >
                  <span className="st-toggle-text">
                    <span className="st-toggle-title">Видеокарта NVIDIA (CUDA)</span>
                    <span className="st-toggle-sub">
                      Parakeet и Vosk считаются на GPU: движок sherpa-onnx CUDA (~580 МБ) ставится вместе с моделью
                    </span>
                  </span>
                  <span className="st-toggle-knob" />
                </button>
              ) : null}
              <button
                type="button"
                className="st-toggle"
                data-noise-suppress
                role="switch"
                aria-checked={ntfPrefs.noiseSuppression !== false}
                onClick={() => setNotifyPrefs({ noiseSuppression: ntfPrefs.noiseSuppression === false })}
              >
                <span className="st-toggle-text">
                  <span className="st-toggle-title">Шумоподавление микрофона</span>
                  <span className="st-toggle-sub">
                    Фильтр и шумовой затвор очищают звук с микрофона, а порог речи подстраивается под фон — вентилятор,
                    клавиатура и другие посторонние шумы не запускают распознавание
                  </span>
                </span>
                <span className="st-toggle-knob" />
              </button>
              {STT_GROUPS.map((g) => (
                <div key={g.id} className="st-voice-group" data-stt-group={g.id}>
                  <div className="st-voice-head">{g.title}</div>
                  {STT_MODELS.filter((m) => m.group === g.id).map((m) => {
                    const ms = sttSrv.status?.models.find((x) => x.id === m.id);
                    const installed = Boolean(ms?.installed);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        className="st-toggle"
                        data-stt-model={m.id}
                        aria-checked={ntfPrefs.sttModel === m.id}
                        role="radio"
                        onClick={() => pickSttModel(m.id)}
                      >
                        <span className="st-toggle-text">
                          <span className="st-toggle-title">
                            {m.title} · {Math.round(m.sizeBytes / 1048576)} МБ
                            {sttSrv.state === 'ok' ? (installed ? ' · установлена' : '') : ''}
                          </span>
                          <span className="st-toggle-sub">{m.note}</span>
                        </span>
                        <span className="st-toggle-knob" />
                      </button>
                    );
                  })}
                </div>
              ))}
              <div className="st-row">
                <button
                  className="st-btn"
                  data-stt-install
                  disabled={sttSrv.state !== 'ok' || sttJob?.state === 'running' || sttSelectedInstalled}
                  onClick={() => runSttInstall(ntfPrefs.sttModel)}
                >
                  <Icon name="download" size={16} />
                  {sttJob?.state === 'running'
                    ? 'Устанавливаем…'
                    : sttSelectedInstalled
                      ? 'Распознавание установлено'
                      : 'Установить распознавание речи'}
                </button>
              </div>
              {sttJob?.state === 'running' ? (
                <div className="st-progress" data-stt-progress>
                  <div className="st-progress-bar" style={{ width: Math.max(2, pctOf(sttJob)) + '%' }} />
                  <span className="st-progress-text">
                    {sttJob.label}… {pctOf(sttJob)}%
                  </span>
                </div>
              ) : null}
              {sttJob?.state === 'error' ? (
                <p className="st-note st-note-bad" data-stt-error>
                  {sttJob.error || 'Не удалось установить распознавание речи'}
                </p>
              ) : null}
            </section>

            <section className="st-card" data-wake-card>
              <button
                type="button"
                className="st-toggle"
                data-wake-word
                role="switch"
                aria-checked={ntfPrefs.wakeWord}
                onClick={() => setNotifyPrefs({ wakeWord: !ntfPrefs.wakeWord })}
              >
                <span className="st-toggle-text">
                  <span className="st-toggle-title">Вейк-слово «Проджектор»</span>
                  <span className="st-toggle-sub">
                    Скажи «Проджектор» — откроется мини-чат и начнётся звонок голосом. Слушает микрофон, пока приложение
                    открыто; с локальным распознаванием речи понимает и шёпот, иначе работает распознавание браузера.
                  </span>
                </span>
                <span className="st-toggle-knob" />
              </button>
            </section>

            <h2 className="st-h">Разрешение браузера</h2>
            <section className="st-card">
              <div className="st-row-between">
                <span className="st-label">Системные уведомления</span>
                <span className="st-badge" data-notify-perm={ntfPerm}>
                  {ntfPerm === 'granted'
                    ? 'разрешены'
                    : ntfPerm === 'denied'
                      ? 'запрещены'
                      : ntfPerm === 'unsupported'
                        ? 'не поддерживаются'
                        : 'не запрошены'}
                </span>
              </div>
              <p className="st-note">
                Браузер спрашивает разрешение один раз. Если запретил — включи уведомления для этого сайта
                в настройках браузера: значок замка слева от адреса → Уведомления → Разрешить.
              </p>
              <div className="st-row">
                <button
                  className="st-btn ghost"
                  data-notify-allow
                  onClick={() => {
                    unlockAudio();
                    void requestNotifyPermission().then((p) => {
                      setNote(
                        p === 'granted'
                          ? 'Уведомления разрешены'
                          : p === 'denied'
                            ? 'Браузер запретил уведомления — разреши их в настройках сайта'
                            : 'Разрешение пока не выдано'
                      );
                    });
                  }}
                >
                  <Icon name="bell" size={16} />
                  Разрешить уведомления
                </button>
              </div>
            </section>

            <h2 className="st-h">Проверка</h2>
            <section className="st-card">
              <p className="st-note">
                Агент умеет звонить тебе инструментом notify: например, когда закончил долгую задачу или ждёт
                ответа. Проверь, как это выглядит и звучит.
              </p>
              <div className="st-row">
                <button
                  className="st-btn"
                  data-notify-test
                  onClick={() => {
                    unlockAudio();
                    notifyUser({
                      kind: 'call',
                      title: 'Проверка звонка',
                      body: 'Так агент позовёт тебя, когда закончит задачу.',
                      agent: 'Project Tor'
                    });
                  }}
                >
                  <Icon name="phone" size={16} />
                  Проверить звонок
                </button>
              </div>
            </section>
            {note ? <div className="st-note st-note-ok">{note}</div> : null}
          </>
        ) : null}

        {page === 'data' ? (
          <>
            <section className="st-card">
              <div className="st-data-row">
                <span className="st-label">Локальные проекты</span>
                <span className="st-badge">{locals.length}</span>
              </div>
              <div className="st-data-row">
                <span className="st-label">Занято с миниатюрами</span>
                <span className="st-badge">{humanSize(localsSize)}</span>
              </div>
              <p className="st-note">
                Локальные проекты, ключи и настройки лежат только в этом браузере и никуда не отправляются,
                пока не подключён сервер.
              </p>
            </section>

            <section className="st-card">
              <button className="st-btn ghost" onClick={clearThumbs}>
                <Icon name="trash" size={16} />
                Очистить кэш миниатюр
              </button>
              <p className="st-note">Превью в списке проектов пересоберутся при следующем открытии макета.</p>
            </section>

            <section className="st-card">
              {!confirmWipe ? (
                <button className="st-btn ghost st-btn-danger" onClick={() => setConfirmWipe(true)}>
                  <Icon name="trash" size={16} />
                  Удалить все локальные проекты
                </button>
              ) : (
                <>
                  <p className="st-note">
                    Будут удалены {locals.length} локальных проектов и их миниатюры. Облачные проекты и ключ
                    останутся. Это действие нельзя отменить.
                  </p>
                  <div className="st-row">
                    <button className="st-btn block st-btn-danger-fill" onClick={() => void wipeLocal()}>
                      Удалить
                    </button>
                    <button className="st-btn ghost block" onClick={() => setConfirmWipe(false)}>
                      Отмена
                    </button>
                  </div>
                </>
              )}
            </section>

            {note ? <div className="st-note st-note-ok">{note}</div> : null}
          </>
        ) : null}

        {page === 'desktop' ? (
          <>
            <section className="st-card" data-remote="card">
              <div className="st-row-between">
                <span className="st-label">Доступ с других устройств</span>
                <span className={'st-badge' + (remoteOn ? ' is-on' : '')} data-remote="badge">
                  {remoteAvailable ? (remoteOn ? 'включён' : 'выключен') : 'недоступно'}
                </span>
              </div>
              <p className="st-note">
                Компьютер появится в списке устройств аккаунта — с телефона или из браузера к нему можно подключиться
                в один клик и открыть его проекты и локальные модели. Пока доступ выключен, другие устройства не
                пускаются.
              </p>
              {remoteAvailable ? (
                <div className="st-row">
                  <button
                    className="st-btn"
                    data-remote="toggle"
                    disabled={remoteBusy}
                    onClick={() => void toggleRemoteAccess()}
                  >
                    <Icon name={remoteOn ? 'close' : 'check'} size={16} />
                    {remoteOn ? 'Выключить доступ' : 'Включить доступ'}
                  </button>
                </div>
              ) : (
                <p className="st-note">Личный сервер доступен в приложении Project Tor на компьютере.</p>
              )}

              {remoteOn ? phonePairBlock() : null}
            </section>

            <section className="st-card">
              <div className="st-row-between">
                <span className="st-label">Автозапуск при входе в систему</span>
                <span className={'st-badge' + (dPrefs?.autostart ? ' is-on' : '')}>
                  {dPrefs?.autostart ? 'включён' : 'выключен'}
                </span>
              </div>
              <p className="st-note">
                Project Tor стартует свёрнутым в трей — значок у часов, окно не мешает. Крестик закрытия прячет
                окно в трей, приложение и мини-чат продолжают работать; выход — из меню значка.
              </p>
              <div className="st-row">
                <button
                  className="st-btn"
                  data-desktop="autostart"
                  disabled={!dPrefs || autoBusy}
                  onClick={() => void toggleAutostart()}
                >
                  <Icon name={dPrefs?.autostart ? 'close' : 'check'} size={16} />
                  {dPrefs?.autostart ? 'Выключить автозапуск' : 'Включить автозапуск'}
                </button>
              </div>
            </section>

            <section className="st-card">
              <div className="st-row-between">
                <span className="st-label">Горячая клавиша мини-чата</span>
                <span className="st-badge" data-desktop="hotkey-current">
                  {dPrefs?.hotkey ?? '…'}
                </span>
              </div>
              <p className="st-note">
                Нажми в любом окне — поверх всех программ откроется мини-чат. Повторное нажатие или Esc прячет его.
                Годятся сочетания с Ctrl, Alt или Shift и клавишей: например Ctrl+Shift+Space или Alt+Q.
              </p>
              <div className="st-row">
                <input
                  className="st-input"
                  type="text"
                  data-desktop="hotkey"
                  value={hkInput}
                  placeholder={dPrefs?.defaultHotkey ?? 'Ctrl+Shift+Space'}
                  onChange={(e) => {
                    setHkInput(e.target.value);
                    setHkNote(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void saveHotkey();
                  }}
                />
                <button
                  className="st-btn"
                  data-desktop="hotkey-save"
                  disabled={!hkInput.trim() || !dPrefs || hkInput.trim() === dPrefs.hotkey}
                  onClick={() => void saveHotkey()}
                >
                  <Icon name="check" size={16} />
                  Сохранить
                </button>
              </div>
              {hkNote ? (
                <div className={'st-note ' + (hkNote.ok ? 'st-note-ok' : 'st-note-err')} data-desktop="note">
                  {hkNote.text}
                </div>
              ) : null}
              <div className="st-row">
                <button
                  className="st-btn ghost"
                  data-desktop="open-mini"
                  onClick={() => void openMiniChat()}
                >
                  <Icon name="chat" size={16} />
                  Открыть мини-чат сейчас
                </button>
              </div>
              <p className="st-note">
                В трее у значка те же действия: открыть редактор, мини-чат, автозапуск и выход.
              </p>
            </section>
          </>
        ) : null}

        {page === 'sandbox' ? (
          <div data-sandbox="page">
            {sb.state === 'loading' ? (
              <section className="st-card">
                <p className="st-note">Проверяем песочницу агента…</p>
              </section>
            ) : sb.state === 'off' ? (
              <section className="st-card" data-sandbox="offline">
                <p className="st-note">
                  Песочница работает на личном сервере Project Tor. Сервер сейчас не отвечает
                  {sb.error ? ': ' + sb.error : ''}. Открой приложение на компьютере и проверь снова.
                </p>
                <div className="st-row" style={{ marginTop: 10 }}>
                  <button className="st-btn ghost" data-sandbox="reload" onClick={() => void loadSandbox()}>
                    Проверить снова
                  </button>
                </div>
              </section>
            ) : (
              <>
                <section className="st-card" data-sandbox="status">
                  <div className="gh-login">Песочница агента</div>
                  <p className="st-note" style={{ marginTop: 8 }}>
                    {sb.st?.mode === 'container'
                      ? 'Настоящий контейнер: отдельная файловая система, лимиты памяти, CPU и процессов, нет доступа к файлам компьютера и токенам. Папка песочницы смонтирована в /work — файлы видны и в списке ниже, и командам.'
                      : 'Контейнер сейчас недоступен, поэтому песочница работает как обычная папка на сервере с проверками путей и команд. Установи и запусти Docker Desktop (или Podman), чтобы включить настоящий контейнер.'}
                  </p>
                  <p className="st-note" style={{ marginTop: 8 }} data-sandbox="mode">
                    {sb.st?.mode === 'container' && sb.st.container
                      ? 'Режим: контейнер ' + String(sb.st.runtime?.kind || 'docker') + (sb.st.runtime?.version ? ' ' + sb.st.runtime.version : '') +
                        ' · образ ' + sb.st.container.image +
                        ' · сеть ' + sb.st.container.network +
                        ' · ' + sb.st.container.memory + ' / ' + sb.st.container.cpus + ' CPU / ' + sb.st.container.pids + ' процессов' +
                        (sb.st.container.ready ? ' · запущен' : sb.st.container.running ? ' · запущен' : ' · ещё не запущен') +
                        (sb.st.container.imageReady ? '' : ' · образ не собран')
                      : 'Режим: папка (без контейнера)' + (sb.st?.runtime?.reason ? ' · ' + sb.st.runtime.reason : '')}
                  </p>
                  <p className="st-note" style={{ marginTop: 8 }} data-sandbox="stats">
                    Файлов: {Number(sb.st?.files) || 0} · папок: {Number(sb.st?.dirs) || 0} · занято: {sbHuman(Number(sb.st?.bytes) || 0)}
                    {sb.st?.limits ? ' из ' + sbHuman(Number(sb.st.limits.bytes) || 0) : ''}
                    {sb.st?.runtimes?.node ? ' · node ' + sb.st.runtimes.node : ''}
                    {sb.st?.runtimes?.python ? ' · python ' + sb.st.runtimes.python : ''}
                  </p>
                  <p className="st-note" style={{ marginTop: 6 }} data-sandbox="path">
                    Папка: {sb.st?.path || 'sandbox'}{sb.st?.mode === 'container' && sb.st.container ? ' (в контейнере: ' + sb.st.container.workdir + ')' : ''}
                  </p>
                  <div className="st-row" style={{ marginTop: 10, flexWrap: 'wrap' }}>
                    <button className="st-btn ghost" data-sandbox="refresh" onClick={() => void loadSandbox()}>
                      Обновить
                    </button>
                    {sb.st?.mode === 'container' && sb.st.container ? (
                      sb.st.container.ready ? (
                        <button className="st-btn ghost" data-sandbox="recreate" disabled={sbBusy} onClick={() => void sbPrepare(true)}>
                          {sbBusy ? 'Готовим…' : 'Пересоздать контейнер'}
                        </button>
                      ) : (
                        <button className="st-btn" data-sandbox="prepare" disabled={sbBusy} onClick={() => void sbPrepare(false)}>
                          {sbBusy ? 'Готовим…' : 'Запустить контейнер'}
                        </button>
                      )
                    ) : null}
                    {sbConfirm ? (
                      <>
                        <button className="st-btn" data-sandbox="reset-confirm" disabled={sbBusy} onClick={() => void sbDoReset()}>
                          {sbBusy ? 'Очищаем…' : 'Точно очистить'}
                        </button>
                        <button className="st-btn ghost" data-sandbox="reset-cancel" disabled={sbBusy} onClick={() => setSbConfirm(false)}>
                          Отмена
                        </button>
                      </>
                    ) : (
                      <button className="st-btn ghost" data-sandbox="reset" disabled={sbBusy} onClick={() => setSbConfirm(true)}>
                        Очистить песочницу
                      </button>
                    )}
                  </div>
                  {sbNote ? (
                    <p className={'st-note ' + (sbNote.ok ? 'gh-ok' : 'gh-err')} data-sandbox="note">
                      {sbNote.text}
                    </p>
                  ) : null}
                </section>

                <section className="st-card" data-sandbox="files">
                  <div className="gh-login">Файлы: {sbPath || '/'}</div>
                  <div className="st-row" style={{ marginTop: 10 }}>
                    {sbPath ? (
                      <button className="st-btn ghost" data-sandbox="up" onClick={() => void sbUp()}>
                        Наверх
                      </button>
                    ) : null}
                  </div>
                  {sbEntries.length ? (
                    <div style={{ marginTop: 8 }}>
                      {sbEntries.map((e) => (
                        <button
                          key={e.name}
                          className="st-row"
                          data-sandbox="entry"
                          data-kind={e.kind}
                          data-name={e.name}
                          style={{ width: '100%', textAlign: 'left', cursor: 'pointer', background: 'none', border: 'none', padding: '8px 0' }}
                          onClick={() => void sbOpenEntry(e)}
                        >
                          <span data-sandbox="entry-name">
                            {e.kind === 'dir' ? e.name + '/' : e.name}
                          </span>
                          <span className="st-note">{e.kind === 'dir' ? 'папка' : sbHuman(e.size)}</span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="st-note" style={{ marginTop: 8 }} data-sandbox="empty">
                      Папка пуста — агент заполнит её, когда понадобится.
                    </p>
                  )}
                  {sbFile ? (
                    <div data-sandbox="file" style={{ marginTop: 12 }}>
                      <div className="st-note">Файл: {sbFile.path} · {sbHuman(sbFile.size)}{sbFile.truncated ? ' · показано начало' : ''}</div>
                      <pre
                        data-sandbox="file-text"
                        style={{ marginTop: 6, maxHeight: 320, overflow: 'auto', whiteSpace: 'pre-wrap', fontSize: 12 }}
                      >
                        {sbFile.text}
                      </pre>
                    </div>
                  ) : null}
                </section>

                <section className="st-card" data-sandbox="run">
                  <div className="gh-login">Команда в песочнице</div>
                  <p className="st-note" style={{ marginTop: 8 }}>
                    Например: <code>node -e "console.log(2+2)"</code> или <code>ls -la</code>. Команда выполняется{' '}
                    {sb.st?.mode === 'container' ? 'в контейнере в папке /work' : 'в папке песочницы'}, с таймаутом 30 секунд.
                    {sb.st?.mode === 'container' ? ' Первая команда может подождать сборку образа и запуск контейнера.' : ''}
                  </p>
                  <div className="st-row" style={{ marginTop: 8 }}>
                    <input
                      className="st-input"
                      data-sandbox="cmd"
                      placeholder="Команда (ls, node script.js, python app.py…)"
                      value={sbCmd}
                      onChange={(e) => setSbCmd(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void sbRunCmd();
                      }}
                    />
                    <button className="st-btn" data-sandbox="run-go" disabled={sbBusy || !sbCmd.trim()} onClick={() => void sbRunCmd()}>
                      {sbBusy ? 'Выполняем…' : 'Выполнить'}
                    </button>
                  </div>
                  {sbOut ? (
                    <pre
                      data-sandbox="output"
                      className={sbOut.ok ? 'gh-ok' : 'gh-err'}
                      style={{ marginTop: 8, maxHeight: 320, overflow: 'auto', whiteSpace: 'pre-wrap', fontSize: 12 }}
                    >
                      {sbOut.text}
                    </pre>
                  ) : null}
                </section>
              </>
            )}
          </div>
        ) : null}

        {page === 'planner' ? (
          <div data-planner="page">
            {pl.state === 'loading' ? (
              <section className="st-card">
                <p className="st-note">Загружаем календарь и дела…</p>
              </section>
            ) : pl.state === 'off' ? (
              <section className="st-card" data-planner="offline">
                <p className="st-note">
                  Календарь и дела хранятся на личном сервере Project Tor. Сервер сейчас не отвечает
                  {pl.error ? ': ' + pl.error : ''}. Открой приложение на компьютере и проверь снова.
                </p>
                <div className="st-row" style={{ marginTop: 10 }}>
                  <button className="st-btn ghost" data-planner="reload" onClick={() => void loadPlanner()}>
                    Проверить снова
                  </button>
                </div>
              </section>
            ) : (
              <>
                {plNote ? (
                  <section className="st-card" data-planner="note-card">
                    <p className={'st-note ' + (plNote.ok ? 'gh-ok' : 'gh-err')} data-planner="note">
                      {plNote.text}
                    </p>
                  </section>
                ) : null}

                <section className="st-card" data-planner="events">
                  <div className="gh-login">Календарь</div>
                  <p className="st-note" style={{ marginTop: 8 }}>
                    События по датам. Агент сам записывает их инструментом planner: встречи, дедлайны, планы на день.
                  </p>
                  <div className="st-row" style={{ marginTop: 8 }}>
                    <input
                      className="st-input"
                      type="date"
                      data-planner="ev-date"
                      value={plEvForm.date}
                      onChange={(e) => setPlEvForm((f) => ({ ...f, date: e.target.value }))}
                      style={{ maxWidth: 150 }}
                    />
                    <input
                      className="st-input"
                      data-planner="ev-title"
                      placeholder="Название события"
                      value={plEvForm.title}
                      onChange={(e) => setPlEvForm((f) => ({ ...f, title: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void plAddEvent();
                      }}
                    />
                    <input
                      className="st-input"
                      data-planner="ev-start"
                      placeholder="09:00"
                      value={plEvForm.start}
                      onChange={(e) => setPlEvForm((f) => ({ ...f, start: e.target.value }))}
                      style={{ maxWidth: 76 }}
                    />
                    <button className="st-btn" data-planner="ev-add" disabled={plBusy || !plEvForm.title.trim()} onClick={() => void plAddEvent()}>
                      Добавить
                    </button>
                  </div>
                  {plEvents.length ? (
                    <div style={{ marginTop: 8 }}>
                      {plEvents.map((e) => (
                        <div className="st-row" data-planner="event" data-id={e.id} key={e.id} style={{ alignItems: 'center' }}>
                          <span data-planner="event-text" style={{ flex: 1 }}>
                            <b>{dayLabel(e.date)}</b> {e.start ? e.start + (e.end ? '–' + e.end : '') + ' · ' : ''}
                            {e.title}
                            {e.note ? ' · ' + e.note : ''}
                          </span>
                          <button
                            className="st-btn ghost"
                            data-planner="event-del"
                            disabled={plBusy}
                            onClick={() => void plDo('delete_event', { id: e.id }, 'Событие удалено')}
                          >
                            Удалить
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="st-note" style={{ marginTop: 8 }} data-planner="events-empty">
                      Событий на ближайшие 30 дней нет.
                    </p>
                  )}
                </section>

                <section className="st-card" data-planner="todos">
                  <div className="gh-login">Список дел</div>
                  <p className="st-note" style={{ marginTop: 8 }}>
                    Задачи с отметкой «сделано». Агент ведёт список сам и отмечает выполненное.
                  </p>
                  <div className="st-row" style={{ marginTop: 8 }}>
                    <input
                      className="st-input"
                      data-planner="todo-input"
                      placeholder="Новое дело"
                      value={plTodoText}
                      onChange={(e) => setPlTodoText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void plAddTodo();
                      }}
                    />
                    <button className="st-btn" data-planner="todo-add" disabled={plBusy || !plTodoText.trim()} onClick={() => void plAddTodo()}>
                      Добавить
                    </button>
                  </div>
                  {plTodos.length ? (
                    <div style={{ marginTop: 8 }}>
                      {plTodos.map((t) => (
                        <div
                          className="st-row"
                          data-planner="todo"
                          data-id={t.id}
                          data-done={t.done ? '1' : '0'}
                          key={t.id}
                          style={{ alignItems: 'center' }}
                        >
                          <span
                            data-planner="todo-text"
                            style={{ flex: 1, textDecoration: t.done ? 'line-through' : 'none', opacity: t.done ? 0.65 : 1 }}
                          >
                            {t.text}
                            {t.due ? ' · срок ' + dayLabel(t.due) : ''}
                            {t.priority === 'high' ? ' · важно' : ''}
                          </span>
                          <button
                            className="st-btn ghost"
                            data-planner="todo-toggle"
                            disabled={plBusy}
                            onClick={() =>
                              void plDo('done_todo', { id: t.id, done: !t.done }, t.done ? 'Дело возвращено в работу' : 'Дело выполнено')
                            }
                          >
                            {t.done ? 'Вернуть' : 'Готово'}
                          </button>
                          <button
                            className="st-btn ghost"
                            data-planner="todo-del"
                            disabled={plBusy}
                            onClick={() => void plDo('delete_todo', { id: t.id }, 'Дело удалено')}
                          >
                            Удалить
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="st-note" style={{ marginTop: 8 }} data-planner="todos-empty">
                      Дел нет — напиши агенту, что нужно сделать.
                    </p>
                  )}
                </section>

                <section className="st-card" data-planner="schedules">
                  <div className="gh-login">Отложенные задания</div>
                  <p className="st-note" style={{ marginTop: 8 }}>
                    По расписанию Project Tor сам запускает агента с заданием и присылает итог. Задания выполняются, пока
                    приложение открыто; пропущенное — при следующем запуске.
                  </p>
                  {plSched.length ? (
                    <div style={{ marginTop: 8 }}>
                      {plSched.map((s) => (
                        <div
                          className="st-row"
                          data-planner="sched"
                          data-id={s.id}
                          data-enabled={s.enabled ? '1' : '0'}
                          key={s.id}
                          style={{ alignItems: 'center', flexWrap: 'wrap' }}
                        >
                          <span data-planner="sched-text" style={{ flex: 1, minWidth: 180 }}>
                            <b>{s.name}</b>
                            {' · ' + whenLabel(s)}
                            {s.enabled && s.nextRunAt ? ' · следующий запуск ' + clockLabel(Number(s.nextRunAt)) : ''}
                            {!s.enabled ? ' · выключено' : ''}
                            <span className="st-note" style={{ display: 'block' }}>
                              {s.task}
                            </span>
                            {s.lastRunAt ? (
                              <span className="st-note" style={{ display: 'block' }} data-planner="sched-last">
                                последний запуск {clockLabel(Number(s.lastRunAt))} ({s.lastStatus === 'error' ? 'ошибка' : 'ок'})
                                {s.lastResult ? ': ' + s.lastResult.slice(0, 160) : ''}
                              </span>
                            ) : null}
                          </span>
                          <button
                            className="st-btn ghost"
                            data-planner="sched-run"
                            disabled={plBusy}
                            onClick={() => void plDo('run_schedule', { id: s.id }, 'Задание поставлено на выполнение')}
                          >
                            Выполнить сейчас
                          </button>
                          <button
                            className="st-btn ghost"
                            data-planner="sched-toggle"
                            disabled={plBusy}
                            onClick={() =>
                              void plDo('toggle_schedule', { id: s.id, enabled: !s.enabled }, s.enabled ? 'Задание выключено' : 'Задание включено')
                            }
                          >
                            {s.enabled ? 'Выключить' : 'Включить'}
                          </button>
                          <button
                            className="st-btn ghost"
                            data-planner="sched-del"
                            disabled={plBusy}
                            onClick={() => void plDo('delete_schedule', { id: s.id }, 'Задание удалено')}
                          >
                            Удалить
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="st-note" style={{ marginTop: 8 }} data-planner="sched-empty">
                      Отложенных заданий нет.
                    </p>
                  )}
                  <div className="st-row" style={{ marginTop: 10 }}>
                    <select
                      className="st-input"
                      data-planner="sched-kind"
                      value={plKind}
                      onChange={(e) => setPlKind(e.target.value as 'daily' | 'once' | 'every')}
                      style={{ maxWidth: 150 }}
                    >
                      <option value="daily">Каждый день</option>
                      <option value="once">Один раз</option>
                      <option value="every">С интервалом</option>
                    </select>
                    {plKind === 'daily' ? (
                      <input
                        className="st-input"
                        data-planner="sched-time"
                        placeholder="09:00"
                        value={plSchedForm.time}
                        onChange={(e) => setPlSchedForm((f) => ({ ...f, time: e.target.value }))}
                        style={{ maxWidth: 84 }}
                      />
                    ) : plKind === 'once' ? (
                      <input
                        className="st-input"
                        type="datetime-local"
                        data-planner="sched-at"
                        value={plSchedForm.at}
                        onChange={(e) => setPlSchedForm((f) => ({ ...f, at: e.target.value }))}
                      />
                    ) : (
                      <input
                        className="st-input"
                        data-planner="sched-every"
                        placeholder="2h"
                        value={plSchedForm.every}
                        onChange={(e) => setPlSchedForm((f) => ({ ...f, every: e.target.value }))}
                        style={{ maxWidth: 84 }}
                      />
                    )}
                  </div>
                  <div className="st-row" style={{ marginTop: 8 }}>
                    <input
                      className="st-input"
                      data-planner="sched-task"
                      placeholder="Задание для агента: что сделать"
                      value={plSchedForm.task}
                      onChange={(e) => setPlSchedForm((f) => ({ ...f, task: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void plAddSched();
                      }}
                    />
                    <button className="st-btn" data-planner="sched-add" disabled={plBusy || !plSchedForm.task.trim()} onClick={() => void plAddSched()}>
                      Добавить
                    </button>
                  </div>
                </section>
              </>
            )}
          </div>
        ) : null}

        {page === 'errors' ? (
          <>
            <section className="st-card err-card">
              <div className="st-row-between">
                <span className="st-label">Фоновый сбор ошибок</span>
                <span className={'st-badge' + (errIssues.length ? ' is-on' : '')}>
                  {errIssues.length ? 'проблем: ' + errIssues.length : 'чисто'}
                </span>
              </div>
              <p className="st-note">
                Ошибки инструментов, моделей и локального движка собираются в фоне: одинаковые сбои сливаются в
                одну проблему, рядом лежат примеры и частота. Из этого собирается отчёт — его можно скопировать,
                скачать файлом или отправить в GitHub issue.
              </p>
              <div className="st-row">
                <button className="st-btn" data-err="copy" disabled={!errIssues.length} onClick={() => void copyErrReport()}>
                  <Icon name="copy" size={15} />
                  Скопировать отчёт
                </button>
                <button
                  className="st-btn ghost"
                  data-err="download"
                  disabled={!errIssues.length}
                  onClick={() => downloadAgentErrorReport()}
                >
                  <Icon name="download" size={15} />
                  Скачать .md
                </button>
                <button
                  className="st-btn ghost"
                  data-err="issue"
                  disabled={!errIssues.length || errBusy}
                  onClick={() => void sendErrReport()}
                >
                  <Icon name="github" size={15} />
                  {errBusy ? 'Создаём…' : 'Создать issue'}
                </button>
                <button className="st-btn ghost" data-err="clear" disabled={!errEvents.length} onClick={clearErr}>
                  <Icon name="trash" size={15} />
                  Очистить
                </button>
              </div>
              {errNote ? (
                <p className={'st-note ' + (errNote.ok ? 'st-note-ok' : 'st-note-err')} data-err="note">
                  {errNote.text}
                </p>
              ) : null}
            </section>

            <section className="st-card err-card">
              <div className="st-row-between">
                <span className="st-label">Проблемы</span>
                <span className="st-badge">событий: {errEvents.length}</span>
              </div>
              {errIssues.length ? (
                <ul className="err-list" data-err="list">
                  {errIssues.map((issue) => {
                    const open = errOpen === issue.id;
                    return (
                      <li key={issue.id} className={'err-item' + (open ? ' is-open' : '')} data-err-item={issue.id}>
                        <button className="err-item-head" onClick={() => setErrOpen(open ? '' : issue.id)}>
                          <span className={'err-badge err-' + issue.source}>{issue.source}</span>
                          <span className="err-title">{issue.title}</span>
                          <span className="err-count">{issue.count}×</span>
                          <Icon name="chevronDown" size={16} className="err-chev" />
                        </button>
                        {open ? (
                          <div className="err-detail">
                            <div className="err-detail-meta">
                              {issue.tool ? 'инструмент: ' + issue.tool : ''}
                              {issue.model ? (issue.tool ? ' · ' : '') + 'модель: ' + issue.model : ''}
                              {' · первое: ' + formatWhen(issue.firstAt) + ' · последнее: ' + formatWhen(issue.lastAt)}
                            </div>
                            <ul className="err-samples">
                              {issue.samples.map((s, i) => (
                                <li key={i}>
                                  {formatWhen(s.at)} — {s.message}
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="st-note">
                  Ошибок не собрано: агент работает без сбоев. Отчёт появится здесь сам, если что-то пойдёт не так.
                </p>
              )}
            </section>
          </>
        ) : null}

        {page === 'about' ? (
          <>
            <section className="st-card st-profile">
              <span className="st-ava">T</span>
              <div className="st-profile-text">
                <span className="st-profile-name">Project Tor</span>
                <span className="st-profile-sub">Агентный векторный редактор</span>
              </div>
              <span className="st-badge">версия {APP_VERSION}</span>
            </section>

            <section className="st-card" data-upd="card">
              <div className="st-data-row">
                <span className="st-label">Версия</span>
                <span className="st-badge" data-upd="version">{APP_VERSION}</span>
              </div>
              <div className="st-data-row">
                <span className="st-label">Сборка</span>
                <span className="st-badge" data-upd="build">{build}</span>
              </div>
              <div className="st-data-row">
                <span className="st-label">Где открыто</span>
                <span className="st-badge" data-upd="where">{canTauri ? 'приложение на компьютере' : 'браузер'}</span>
              </div>
              <div className="st-data-row">
                <span className="st-label">Откуда обновления</span>
                <span className="st-badge" data-upd="source">
                  {updSource === 'site'
                    ? 'сайт Project Tor'
                    : 'GitHub · ' +
                      (upd.kind === 'available' ? upd.manifest.repo || UPDATE_GITHUB_REPO : UPDATE_GITHUB_REPO)}
                </span>
              </div>
              <div className="st-data-row">
                <span className="st-label">Обновления</span>
                <span className="st-badge" data-upd="state">
                  {upd.kind === 'idle'
                    ? 'не проверялись'
                    : upd.kind === 'checking'
                      ? 'проверяем…'
                      : upd.kind === 'latest'
                        ? 'последняя сборка'
                        : upd.kind === 'available'
                          ? 'есть новая сборка'
                          : 'ошибка проверки'}
                </span>
              </div>
              <button
                className="st-btn ghost"
                data-upd="check"
                disabled={upd.kind === 'checking' || updJob?.state === 'running' || updLaunching}
                onClick={() => void runUpdateCheck()}
              >
                <Icon name="undo" size={16} />
                {upd.kind === 'checking' ? 'Проверяем…' : 'Проверить обновления'}
              </button>
              {upd.kind === 'latest' ? (
                <div className="st-note upd-note" data-upd="ok">
                  Установлена последняя версия · сборка {build}
                </div>
              ) : null}
              {upd.kind === 'error' ? (
                <div className="st-note upd-note is-err" data-upd="error">
                  {upd.message}
                </div>
              ) : null}
              {upd.kind === 'available' ? (
                <div className="upd-card" data-upd="available">
                  <div className="upd-title">
                    Доступна новая сборка <b>{upd.manifest.build || upd.manifest.version}</b>
                  </div>
                  <div className="upd-sub">
                    Версия {upd.manifest.version}
                    {upd.manifest.releasedAt ? ' · ' + upd.manifest.releasedAt : ''}
                    {upd.manifest.installer?.size ? ' · ' + humanSize(upd.manifest.installer.size) : ''}
                  </div>
                  {upd.manifest.notes.length ? (
                    <ul className="upd-notes" data-upd="notes">
                      {upd.manifest.notes.map((n, i) => (
                        <li key={i}>{n}</li>
                      ))}
                    </ul>
                  ) : null}
                  {upd.manifest.releaseUrl ? (
                    <a
                      className="upd-release"
                      data-upd="release"
                      href={upd.manifest.releaseUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Открыть релиз на GitHub
                    </a>
                  ) : null}
                  {upd.manifest.installer ? (
                    canTauri && upd.env?.canInstall ? (
                      <button
                        className="st-btn"
                        data-upd="install"
                        disabled={updJob?.state === 'running' || updLaunching}
                        onClick={() => void startUpdateInstall()}
                      >
                        <Icon name="download" size={16} />
                        {updJob?.state === 'running'
                          ? 'Скачиваем…'
                          : updLaunching
                            ? 'Устанавливаем…'
                            : 'Скачать и установить'}
                      </button>
                    ) : (
                      <a
                        className="st-btn upd-link"
                        data-upd="link"
                        href={upd.manifest.installer.url}
                        download={upd.manifest.installer.name || undefined}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <Icon name="download" size={16} />
                        Скачать установщик
                      </a>
                    )
                  ) : (
                    <div className="st-note upd-note" data-upd="noinstaller">
                      Установщик для этой версии ещё не выложен — загляни на сайт позже.
                    </div>
                  )}
                  {updJob?.state === 'running' ? (
                    <div className="lm-progress upd-progress" data-upd="progress">
                      <div className="lm-progress-bar" style={{ width: updPct + '%' }} />
                      <span className="lm-progress-text">
                        {humanSize(updJob.received)}
                        {updJob.total ? ' из ' + humanSize(updJob.total) : ''} · {updPct}%
                      </span>
                    </div>
                  ) : null}
                  {updJob?.state === 'error' ? (
                    <div className="st-note upd-note is-err" data-upd="install-error">
                      Установка не удалась: {updJob.error ?? 'неизвестная ошибка'}
                    </div>
                  ) : null}
                  {updNote ? (
                    <div className="st-note upd-note" data-upd="note">
                      {updNote}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </section>

            <section className="st-card">
              <div className="st-data-row">
                <span className="st-label">Режим</span>
                <span className="st-badge">{cloudOn ? 'облако' : 'локально'}</span>
              </div>
              <div className="st-data-row">
                <span className="st-label">Ключи провайдеров</span>
                <span className="st-badge">{keysCount ? 'задано: ' + keysCount : 'нет'}</span>
              </div>
              <div className="st-data-row">
                <span className="st-label">Проекты</span>
                <span className="st-badge">
                  {locals.length} локально · {cloud.projects.length} в облаке
                </span>
              </div>
              {cloud.serverEnabled ? (
                <button className="st-btn ghost" onClick={() => void checkServer()}>
                  <Icon name="monitor" size={16} />
                  Проверить сервер
                </button>
              ) : null}
              {serverCheck ? <div className="st-note">{serverCheck}</div> : null}
            </section>

            <section className="st-card">
              <p className="st-note">
                Горячие клавиши в редакторе: Ctrl+K — команды, Ctrl+Z / Ctrl+Shift+Z — отмена и повтор,
                Ctrl+D — дублировать, Ctrl+G — группировать, Ctrl+S — сохранить .design, ? — справка.
              </p>
            </section>
          </>
        ) : null}
        </div>
      </div>

      <img
        className="st-mascot"
        src="/brand/ai-settings-mascot.png"
        alt=""
        aria-hidden="true"
        draggable={false}
      />

      <AppNav
        current="settings"
        onHome={onBack}
        onProjects={onOpenProjects}
        onStorage={onOpenStorage}
        onForum={onOpenForum}
        onIntegrations={onOpenIntegrations}
        onSettings={() => {}}
        onLibrary={onOpenLibrary}
      />
    </div>
  );
}
