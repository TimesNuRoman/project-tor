import { useEffect, useRef, useState } from 'react';
import Icon from './Icon';
import AppNav from './AppNav';
import QrCode from './QrCode';
import { ghConnect, ghDevicePoll, ghDeviceStart, ghDisconnect, ghOauthStart, ghOauthStatus, ghStatus, type GhStatus } from '../lib/github';
import { openExternal } from '../lib/externalLinks';
import {
  HOSTING_PLATFORMS,
  hostingKeygen,
  hostingPlatform,
  hostingReset,
  hostingSave,
  hostingStatus,
  hostingTest,
  type HostingStatus,
  type HostPlatform
} from '../lib/hosting';
import {
  telegramLoginCancel,
  telegramLoginCode,
  telegramLoginPassword,
  telegramLoginQrCancel,
  telegramLoginQrPassword,
  telegramLoginQrStart,
  telegramLoginQrStatus,
  telegramLoginStart,
  telegramRename,
  telegramReset,
  telegramRun,
  telegramSetDefault,
  telegramSetWatch,
  telegramStatus,
  telegramTest,
  type TelegramLoginDone,
  type TelegramQrState,
  type TelegramStatus,
  type TgAccountView
} from '../lib/telegram';
import ThreadsPanel from './ThreadsPanel';
import IgPanel from './IgPanel';
import { threadsAccountLabel, threadsStatus } from '../lib/threadsMeta';
import { useCloud } from '../lib/cloud';
import { useFilesSync } from '../lib/cloudFiles';
import {
  DRIVE_PROVIDERS,
  driveConnect,
  driveReset,
  driveRun,
  driveStatus,
  driveTest,
  type DriveEntry,
  type DriveProviderId,
  type DriveStatus
} from '../lib/drive';
import {
  googleConfig,
  googleDisconnect,
  googleOauthStart,
  googleOauthStatus,
  googleStatus,
  type GoogleStatus
} from '../lib/google';
import {
  yandexConfig,
  yandexDisconnect,
  yandexOauthStart,
  yandexOauthStatus,
  yandexStatus,
  type YandexStatus
} from '../lib/yandex';

interface Props {
  onBack: () => void;
  onOpenProjects: () => void;
  onOpenEditor: () => void;
  onOpenSettings: () => void;
  onOpenLibrary: () => void;
  onOpenForum: () => void;
  onOpenStorage: () => void;
}

function humanSize(bytes: number): string {
  if (bytes < 1024) return bytes + ' Б';
  if (bytes < 1024 * 1024) return Math.round(bytes / 102.4) / 10 + ' КБ';
  return Math.round(bytes / 104857.6) / 10 + ' МБ';
}

function b64ToBlob(b64: string, mime: string): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes as unknown as BlobPart], { type: mime || 'application/octet-stream' });
}

async function fileToB64(f: File): Promise<string> {
  const buf = new Uint8Array(await f.arrayBuffer());
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < buf.length; i += chunk) bin += String.fromCharCode.apply(null, Array.from(buf.subarray(i, i + chunk)));
  return btoa(bin);
}

type Page = 'list' | 'github' | 'hosting' | 'telegram' | 'threads' | 'instagram' | 'cloud' | 'drive' | 'google' | 'yandex';

/** Ссылка на создание токена GitHub с уже отмеченными правами. */
const GH_TOKEN_URL =
  'https://github.com/settings/tokens/new?scopes=repo,read:user,notifications,read:org,gist&description=Project%20Tor';

/**
 * Интеграции: GitHub, хостинг и Телеграм. Раньше жили разделами в «Настройках»,
 * теперь — отдельная вкладка в навигации со своим списком и страницами.
 */
export default function IntegrationsScreen({
  onBack,
  onOpenProjects,
  onOpenEditor,
  onOpenSettings,
  onOpenLibrary,
  onOpenForum,
  onOpenStorage
}: Props) {
  const [page, setPage] = useState<Page>('list');
  // GitHub: статус подключения, поле токена, сообщения и вход по коду.
  const [gh, setGh] = useState<{ state: 'loading' | 'ready' | 'off'; st?: GhStatus; error?: string }>({ state: 'loading' });
  const [ghToken, setGhToken] = useState('');
  const [ghBusy, setGhBusy] = useState(false);
  const [ghNote, setGhNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [ghDevice, setGhDevice] = useState<{ id: string; userCode: string; verificationUri: string; interval: number; expiresAt: number } | null>(null);
  const [ghClientId, setGhClientId] = useState('');
  const [ghClientSecret, setGhClientSecret] = useState('');
  const [ghOauthBusy, setGhOauthBusy] = useState(false);
  const [ghOauthNote, setGhOauthNote] = useState<{ ok: boolean; text: string } | null>(null);
  const ghOauthTimer = useRef<number | null>(null);
  // Хостинг: платформа, доступы (пароли и ключи хранит сервер), SSH-ключ.
  const [hs, setHs] = useState<{ state: 'loading' | 'ready' | 'off'; st?: HostingStatus; error?: string }>({ state: 'loading' });
  const [hsEdit, setHsEdit] = useState(false);
  const [hsBusy, setHsBusy] = useState(false);
  const [hsNote, setHsNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [hsPf, setHsPf] = useState<HostPlatform>('ssh');
  const [hsForm, setHsForm] = useState({
    sshHost: '',
    sshPort: '22',
    sshUser: '',
    sshPass: '',
    sshUseKey: true,
    sshDir: 'www',
    ispUrl: '',
    ispUser: '',
    ispPass: '',
    hAccess: '',
    hSecret: '',
    cfMode: 'token' as 'token' | 'key',
    cfToken: '',
    cfEmail: '',
    cfKey: ''
  });
  // Telegram (режим аккаунта): вход по коду и облачному паролю, статус, несколько аккаунтов.
  const [tg, setTg] = useState<{ state: 'loading' | 'ready' | 'off'; st?: TelegramStatus; error?: string }>({ state: 'loading' });
  const [tgStep, setTgStep] = useState<'creds' | 'code' | 'password' | 'qr'>('creds');
  const [tgQr, setTgQr] = useState<TelegramQrState | null>(null);
  const tgQrTimer = useRef<number | null>(null);
  const [tgBusy, setTgBusy] = useState(false);
  const [tgNote, setTgNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [tgForm, setTgForm] = useState({ apiId: '', apiHash: '', phone: '', code: '', password: '', label: '' });
  const [tgAdd, setTgAdd] = useState(false);
  const [tgPending, setTgPending] = useState('');
  const [tgRenaming, setTgRenaming] = useState('');
  const [tgLabelDraft, setTgLabelDraft] = useState('');
  const [tgBots, setTgBots] = useState<Record<string, unknown>[]>([]);
  const [tgBotToken, setTgBotToken] = useState('');
  const [tgBotNote, setTgBotNote] = useState<{ ok: boolean; text: string } | null>(null);
  // Облако Project Tor: сервер, вход в аккаунт и синхронизация файлов хранилища.
  const cloud = useCloud();
  const filesSync = useFilesSync();
  const [pendingCloudDel, setPendingCloudDel] = useState<string | null>(null);
  const [serverUrl, setServerUrl] = useState(cloud.serverUrl);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [note, setNote] = useState('');
  // Облачный диск: Яндекс.Диск, Google Drive, Dropbox, OneDrive, WebDAV.
  const [drv, setDrv] = useState<{ state: 'loading' | 'ready' | 'off'; st?: DriveStatus; error?: string }>({ state: 'loading' });
  const [drvProv, setDrvProv] = useState<DriveProviderId>('yandex');
  const [drvForm, setDrvForm] = useState<Record<string, string>>({});
  const [drvBusy, setDrvBusy] = useState(false);
  const [drvNote, setDrvNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [drvEdit, setDrvEdit] = useState(false);
  const [drvPath, setDrvPath] = useState('/');
  const [drvEntries, setDrvEntries] = useState<DriveEntry[]>([]);
  const [drvListBusy, setDrvListBusy] = useState(false);
  const [drvPendingDel, setDrvPendingDel] = useState<string | null>(null);
  const [drvMkOpen, setDrvMkOpen] = useState(false);
  const [drvMkName, setDrvMkName] = useState('');
  const drvFileRef = useRef<HTMLInputElement | null>(null);
  // Google: вход одного аккаунта, Gmail, Drive, Поиск, SEO.
  const [gg, setGg] = useState<{ state: 'loading' | 'ready' | 'off'; st?: GoogleStatus; error?: string }>({ state: 'loading' });
  const [ggClientId, setGgClientId] = useState('');
  const [ggClientSecret, setGgClientSecret] = useState('');
  const [ggOauthBusy, setGgOauthBusy] = useState(false);
  const [ggNote, setGgNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [ggApiKey, setGgApiKey] = useState('');
  const [ggCx, setGgCx] = useState('');
  const [ggCfgBusy, setGgCfgBusy] = useState(false);
  const ggOauthTimer = useRef<number | null>(null);
  // Яндекс: вход одного аккаунта, Почта, Диск, Поиск, Вебмастер, Метрика.
  const [yy, setYy] = useState<{ state: 'loading' | 'ready' | 'off'; st?: YandexStatus; error?: string }>({ state: 'loading' });
  const [yyClientId, setYyClientId] = useState('');
  const [yyClientSecret, setYyClientSecret] = useState('');
  const [yyOauthBusy, setYyOauthBusy] = useState(false);
  const [yyNote, setYyNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [yySearchKey, setYySearchKey] = useState('');
  const [yyFolderId, setYyFolderId] = useState('');
  const [yyMailPass, setYyMailPass] = useState('');
  const [yyCfgBusy, setYyCfgBusy] = useState(false);
  const yyOauthTimer = useRef<number | null>(null);
  // Threads (Meta): одна строка-подпись в списке интеграций; сама страница — ThreadsPanel.
  const [thSummary, setThSummary] = useState('проверяем подключение…');
  // Instagram (Meta): та же схема — строка-подпись в списке, страница — IgPanel.
  const [igSummary, setIgSummary] = useState('проверяем подключение…');

  /* ---------- GitHub ---------- */
  async function loadGithub(refresh: boolean) {
    try {
      const st = await ghStatus(refresh);
      setGh({ state: 'ready', st });
    } catch (err) {
      setGh({ state: 'off', error: (err as Error)?.message ?? 'не удалось проверить GitHub' });
    }
  }

  const connectGithub = async () => {
    if (!ghToken.trim() || ghBusy) return;
    setGhBusy(true);
    setGhNote(null);
    try {
      const st = await ghConnect(ghToken);
      setGh({ state: 'ready', st });
      setGhToken('');
      setGhDevice(null);
      setGhNote({ ok: true, text: 'GitHub подключён: @' + (st.login || '') });
    } catch (err) {
      setGhNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось подключить GitHub' });
    } finally {
      setGhBusy(false);
    }
  };

  const refreshGithub = async () => {
    if (ghBusy) return;
    setGhBusy(true);
    setGhNote(null);
    try {
      const st = await ghStatus(true);
      setGh({ state: 'ready', st });
      setGhNote(
        st.configured
          ? { ok: true, text: 'GitHub на связи: @' + (st.login || '') }
          : { ok: false, text: st.error || 'GitHub не подключён' }
      );
    } catch (err) {
      setGh({ state: 'off', error: (err as Error)?.message ?? 'не удалось проверить GitHub' });
    } finally {
      setGhBusy(false);
    }
  };

  const disconnectGithub = async () => {
    if (ghBusy) return;
    setGhBusy(true);
    setGhNote(null);
    try {
      const st = await ghDisconnect();
      setGh({ state: 'ready', st });
      setGhNote(
        st.configured
          ? { ok: true, text: 'Сохранённый токен удалён — используется ' + (st.source === 'gh' ? 'вход GitHub CLI' : 'токен из окружения') }
          : { ok: true, text: 'GitHub отключён' }
      );
    } catch (err) {
      setGhNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось отключить GitHub' });
    } finally {
      setGhBusy(false);
    }
  };

  const startGithubOauth = async () => {
    if (ghOauthBusy) return;
    const cid = ghClientId.trim();
    const secret = ghClientSecret.trim();
    if (!cid) {
      setGhOauthNote({ ok: false, text: 'Вставь Client ID OAuth-приложения GitHub' });
      return;
    }
    if (!secret && !gh.st?.oauthSecretSet) {
      setGhOauthNote({ ok: false, text: 'Вставь Client Secret OAuth-приложения GitHub' });
      return;
    }
    setGhOauthBusy(true);
    setGhOauthNote(null);
    try {
      const r = await ghOauthStart(cid, secret);
      if (!r.ok || !r.url) throw new Error(r.error || 'Сервер не выдал ссылку GitHub');
      openExternal(r.url);
      setGhOauthNote({ ok: true, text: 'Открыли GitHub в браузере — нажми Authorize. Ждём подтверждение…' });
      const started = Date.now();
      const poll = async () => {
        try {
          const st = await ghOauthStatus();
          if (st.status === 'done') {
            const fresh = await ghStatus(true);
            setGh({ state: 'ready', st: fresh });
            setGhOauthBusy(false);
            setGhClientSecret('');
            const doneText = 'GitHub подключён через OAuth' + (st.login ? ': @' + st.login : '');
            setGhOauthNote({ ok: true, text: doneText });
            setGhNote({ ok: true, text: doneText });
            return;
          }
          if (st.status === 'error') {
            setGhOauthBusy(false);
            setGhOauthNote({ ok: false, text: st.error || 'Вход через GitHub не выполнен' });
            return;
          }
        } catch {
          /* сервер ещё думает — продолжим опрос */
        }
        if (Date.now() - started > 5 * 60 * 1000) {
          setGhOauthBusy(false);
          setGhOauthNote({ ok: false, text: 'Время на вход истекло — попробуй снова' });
          return;
        }
        ghOauthTimer.current = window.setTimeout(() => void poll(), 2000);
      };
      ghOauthTimer.current = window.setTimeout(() => void poll(), 1500);
    } catch (err) {
      setGhOauthBusy(false);
      setGhOauthNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось начать вход через GitHub' });
    }
  };

  useEffect(() => {
    if (gh.st?.oauthClientId && !ghClientId) setGhClientId(gh.st.oauthClientId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gh.st?.oauthClientId]);

  useEffect(() => {
    return () => {
      if (ghOauthTimer.current) window.clearTimeout(ghOauthTimer.current);
    };
  }, []);

  const startDevice = async () => {
    if (ghBusy) return;
    setGhBusy(true);
    setGhNote(null);
    try {
      const r = await ghDeviceStart();
      if (!r.ok || !r.id || !r.userCode) {
        setGhNote({ ok: false, text: r.error ?? 'Не удалось начать вход по коду' });
        return;
      }
      setGhDevice({
        id: r.id,
        userCode: r.userCode,
        verificationUri: r.verificationUri || 'https://github.com/login/device',
        interval: r.interval || 5,
        expiresAt: Date.now() + (r.expiresIn || 900) * 1000
      });
    } catch (err) {
      setGhNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось начать вход по коду' });
    } finally {
      setGhBusy(false);
    }
  };
  /* ---------- Хостинг: платформа, доступы, SSH-ключ ---------- */
  function fillHostForm(st: HostingStatus, pf: HostPlatform) {
    void pf;
    setHsForm({
      sshHost: st.ssh.host || '',
      sshPort: String(st.ssh.port || 22),
      sshUser: st.ssh.user || '',
      sshPass: '',
      sshUseKey: st.ssh.useKey !== false,
      sshDir: st.ssh.remoteDir || 'www',
      ispUrl: st.isp.url || '',
      ispUser: st.isp.user || '',
      ispPass: '',
      hAccess: '',
      hSecret: '',
      cfMode: st.cf.mode === 'key' ? 'key' : 'token',
      cfToken: '',
      cfEmail: st.cf.email || '',
      cfKey: ''
    });
  }

  async function loadHostingAll() {
    try {
      const st = await hostingStatus();
      setHs({ state: 'ready', st });
      const pf = (st.platform || hsPf) as HostPlatform;
      if (page === 'hosting') {
        setHsPf(pf);
        fillHostForm(st, pf);
        setHsEdit(!st.ready);
      }
    } catch (err) {
      setHs({ state: 'off', error: (err as Error)?.message ?? 'не удалось проверить хостинг' });
    }
  }

  async function hsPick(p: HostPlatform) {
    if (hsBusy) return;
    setHsNote(null);
    setHsPf(p);
    setHsEdit(true);
    try {
      const st = await hostingPlatform(p);
      setHs({ state: 'ready', st });
      fillHostForm(st, p);
    } catch (err) {
      setHsNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось выбрать платформу' });
    }
  }

  async function hsSaveAndCheck() {
    if (hsBusy) return;
    setHsBusy(true);
    setHsNote(null);
    try {
      const p = hsPf;
      const patch: Record<string, unknown> = { platform: p };
      if (p === 'ssh') {
        patch.ssh = {
          host: hsForm.sshHost.trim(),
          port: Number(hsForm.sshPort) || 22,
          user: hsForm.sshUser.trim(),
          useKey: hsForm.sshUseKey,
          remoteDir: hsForm.sshDir.trim(),
          ...(hsForm.sshPass ? { password: hsForm.sshPass } : {})
        };
      } else if (p === 'isp') {
        patch.isp = {
          url: hsForm.ispUrl.trim(),
          user: hsForm.ispUser.trim(),
          ...(hsForm.ispPass ? { password: hsForm.ispPass } : {})
        };
      } else if (p === 'cf') {
        patch.cf = {
          mode: hsForm.cfMode,
          ...(hsForm.cfEmail.trim() ? { email: hsForm.cfEmail.trim() } : {}),
          ...(hsForm.cfToken.trim() ? { token: hsForm.cfToken.trim() } : {}),
          ...(hsForm.cfKey.trim() ? { apiKey: hsForm.cfKey.trim() } : {})
        };
      } else {
        patch.hoster = {
          ...(hsForm.hAccess.trim() ? { accessKey: hsForm.hAccess.trim() } : {}),
          ...(hsForm.hSecret.trim() ? { secretKey: hsForm.hSecret.trim() } : {})
        };
      }
      const st = await hostingSave(patch);
      setHs({ state: 'ready', st });
      fillHostForm(st, p);
      if (!st.ready) {
        setHsNote({
          ok: false,
          text:
            p === 'ssh'
              ? 'Заполни адрес сервера и логин, затем создай SSH-ключ (и добавь его в панель хостинга) или переключись на вход паролем.'
              : p === 'isp'
                ? 'Заполни адрес панели ISPmanager, логин и пароль.'
                : p === 'cf'
                  ? hsForm.cfMode === 'key'
                    ? 'Заполни email аккаунта Cloudflare и Global API Key.'
                    : 'Вставь API-токен Cloudflare с правами Zone:Read, Zone:DNS:Edit и Cache Purge.'
                  : 'Заполни Access-Key и Secret-Key из личного кабинета Hoster.by.'
        });
        return;
      }
      const r = await hostingTest(p);
      if (r.ok) {
        // Сервер после проверки запоминает аккаунт и число зон Cloudflare — перечитываем статус.
        try {
          const fresh = await hostingStatus();
          setHs({ state: 'ready', st: fresh });
        } catch {
          /* статус не критичен */
        }
        setHsEdit(false);
        setHsNote({ ok: true, text: 'Хостинг подключён: ' + (r.summary || st.platformLabel) });
      } else {
        setHsNote({ ok: false, text: r.error || 'Доступы сохранены, но проверка не прошла' });
      }
    } catch (err) {
      setHsNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось сохранить настройки хостинга' });
    } finally {
      setHsBusy(false);
    }
  }

  async function hsCheck() {
    if (hsBusy) return;
    setHsBusy(true);
    setHsNote(null);
    try {
      const r = await hostingTest();
      setHsNote({ ok: !!r.ok, text: r.ok ? r.summary || 'Подключение работает' : r.error || 'Проверка не прошла' });
    } catch (err) {
      setHsNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось проверить хостинг' });
    } finally {
      setHsBusy(false);
    }
  }

  async function hsMakeKey() {
    if (hsBusy) return;
    setHsBusy(true);
    setHsNote(null);
    try {
      const r = await hostingKeygen(false);
      if (!r.ok) {
        setHsNote({ ok: false, text: r.error || 'Не удалось создать SSH-ключ' });
        return;
      }
      const st = await hostingStatus();
      // Форму не трогаем: в ней уже могут быть введены сервер и логин до сохранения.
      setHs({ state: 'ready', st });
      setHsNote({
        ok: true,
        text: r.created ? 'SSH-ключ создан — добавь его в панели хостинга и сохрани настройки' : 'SSH-ключ уже был создан'
      });
    } catch (err) {
      setHsNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось создать SSH-ключ' });
    } finally {
      setHsBusy(false);
    }
  }

  async function hsForget() {
    if (hsBusy) return;
    setHsBusy(true);
    setHsNote(null);
    try {
      const st = await hostingReset();
      setHs({ state: 'ready', st });
      fillHostForm(st, hsPf);
      setHsEdit(true);
      setHsNote({ ok: true, text: 'Настройки хостинга удалены' });
    } catch (err) {
      setHsNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось сбросить настройки хостинга' });
    } finally {
      setHsBusy(false);
    }
  }

  function hsCopyKey() {
    const key = hs.st?.ssh.publicKey ?? '';
    if (!key) return;
    void (async () => {
      try {
        await navigator.clipboard.writeText(key);
        setHsNote({ ok: true, text: 'Публичный ключ скопирован' });
      } catch {
        setHsNote({ ok: false, text: 'Не удалось скопировать — выдели ключ и скопируй вручную' });
      }
    })();
  }
  /* ---------- Telegram: вход в аккаунт ---------- */
  async function loadTelegram() {
    try {
      const st = await telegramStatus();
      setTg({ state: 'ready', st });
      if (st.configured) setTgStep('creds');
    } catch (err) {
      setTg({ state: 'off', error: (err as Error)?.message ?? 'не удалось проверить Телеграм' });
    }
  }

  /** Аккаунты из статуса (старый сервер может не прислать список — тогда один). */
  function tgAccounts(): TgAccountView[] {
    const list = tg.st?.accounts ?? [];
    if (list.length) return list;
    if (tg.st?.configured && tg.st.me) {
      return [
        {
          id: tg.st.defaultId ?? 'default',
          label: '',
          isDefault: true,
          configured: true,
          hasSession: true,
          connected: tg.st.connected,
          apiId: tg.st.apiId,
          apiHashHint: tg.st.apiHashHint,
          phone: tg.st.phone,
          me: tg.st.me
        }
      ];
    }
    return [];
  }

  function tgTitle(a: TgAccountView): string {
    const name = [a.me?.firstName, a.me?.lastName].filter(Boolean).join(' ');
    return a.label || name || (a.me?.username ? '@' + a.me.username : '') || a.id;
  }

  async function tgRefresh(note?: { ok: boolean; text: string } | null) {
    try {
      const st = await telegramStatus();
      setTg({ state: 'ready', st });
      if (note !== undefined) setTgNote(note);
    } catch {
      /* статус не критичен */
    }
  }

  async function tgStart() {
    if (tgBusy) return;
    setTgBusy(true);
    setTgNote(null);
    try {
      const r = await telegramLoginStart(
        tgForm.apiId.trim(),
        tgForm.apiHash.trim(),
        tgForm.phone.trim(),
        tgForm.label.trim() || undefined,
        tgPending || undefined
      );
      if (!r.ok) {
        setTgNote({ ok: false, text: r.error || 'Не удалось отправить код' });
        return;
      }
      if (r.accountId) setTgPending(r.accountId);
      setTgStep('code');
      setTgForm((f) => ({ ...f, code: '', password: '' }));
      setTgNote({
        ok: true,
        text: 'Код отправлен в Telegram' + (r.phone ? ' на номер ' + r.phone : '') + (r.viaApp ? ' (приложение)' : '') + '. Введи его ниже.'
      });
    } catch (err) {
      setTgNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось отправить код' });
    } finally {
      setTgBusy(false);
    }
  }

  function tgLoginDone(r: TelegramLoginDone, text: string): boolean {
    if (r.ok && r.status) {
      setTg({ state: 'ready', st: r.status });
      setTgStep('creds');
      setTgPending('');
      setTgAdd(false);
      setTgForm({ apiId: '', apiHash: '', phone: '', code: '', password: '', label: '' });
      setTgNote({ ok: true, text });
      return true;
    }
    return false;
  }

  function tgQrStop() {
    if (tgQrTimer.current) {
      window.clearTimeout(tgQrTimer.current);
      tgQrTimer.current = null;
    }
  }

  async function tgQrPoll() {
    tgQrStop();
    let ticks = 0;
    const poll = async () => {
      ticks += 1;
      try {
        const st = await telegramLoginQrStatus();
        if (st.state === 'idle' && ticks > 3) return;
        setTgQr(st);
        if (st.state === 'done') {
          if (st.status) setTg({ state: 'ready', st: st.status });
          else void tgRefresh({ ok: true, text: 'Аккаунт Телеграм подключён через QR' });
          setTgNote({ ok: true, text: 'Аккаунт Телеграм подключён через QR' });
          setTgQr(null);
          setTgStep('creds');
          setTgAdd(false);
          setTgPending('');
          setTgForm({ apiId: '', apiHash: '', phone: '', code: '', password: '', label: '' });
          return;
        }
        if (st.state === 'error') {
          setTgNote({ ok: false, text: st.error || 'QR-вход не удался' });
          return;
        }
        if (st.state === 'password') setTgStep('password');
        else if (st.state === 'waiting' || st.state === 'starting') setTgStep('qr');
      } catch {
        /* сервер ещё запускает вход */
      }
      tgQrTimer.current = window.setTimeout(() => void poll(), 1500);
    };
    await poll();
  }

  async function tgQrStart() {
    if (tgBusy) return;
    setTgBusy(true);
    setTgNote(null);
    tgQrStop();
    try {
      const r = await telegramLoginQrStart(tgForm.apiId.trim(), tgForm.apiHash.trim(), tgForm.label.trim() || undefined);
      if (r.ok === false) {
        setTgNote({ ok: false, text: r.error || 'Не удалось запустить QR-вход' });
        return;
      }
      setTgQr({ state: r.state || 'starting', url: r.url, expiresAt: r.expiresAt, hint: r.hint, error: r.error, accountId: r.accountId });
      setTgStep('qr');
      setTgForm((f) => ({ ...f, code: '', password: '' }));
      setTgNote({ ok: true, text: 'Открой Telegram на телефоне → Настройки → Устройства → Сканировать QR' });
      void tgQrPoll();
    } catch (err) {
      setTgNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось запустить QR-вход' });
    } finally {
      setTgBusy(false);
    }
  }

  async function tgQrCancel() {
    tgQrStop();
    setTgQr(null);
    setTgStep('creds');
    setTgNote(null);
    setTgPending('');
    await telegramLoginQrCancel();
  }

  useEffect(() => {
    return () => {
      if (tgQrTimer.current) window.clearTimeout(tgQrTimer.current);
    };
  }, []);

  async function tgCode() {
    if (tgBusy) return;
    setTgBusy(true);
    setTgNote(null);
    try {
      const r = await telegramLoginCode(tgForm.code.trim(), tgPending || undefined);
      if (tgLoginDone(r, 'Аккаунт Телеграм подключён')) return;
      if (r.needPassword) {
        setTgStep('password');
        setTgNote({ ok: true, text: r.error || 'Включён облачный пароль — введи пароль Telegram' });
        return;
      }
      setTgNote({ ok: false, text: r.error || 'Код не подошёл' });
    } catch (err) {
      setTgNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось войти' });
    } finally {
      setTgBusy(false);
    }
  }

  async function tgPassword() {
    if (tgBusy) return;
    setTgBusy(true);
    setTgNote(null);
    try {
      if (tgQr) {
        const r = await telegramLoginQrPassword(tgForm.password);
        if (r.ok === false) {
          setTgNote({ ok: false, text: r.error || 'Пароль не подошёл' });
          return;
        }
        setTgForm((f) => ({ ...f, password: '' }));
        setTgQr((q) => (q ? { ...q, state: (r.state as TelegramQrState['state']) || 'password', error: r.error || '' } : q));
        setTgNote({ ok: true, text: 'Пароль принят — завершаем вход…' });
        tgQrStop();
        tgQrTimer.current = window.setTimeout(() => void tgQrPoll(), 1200);
        return;
      }
      const r = await telegramLoginPassword(tgForm.password, tgPending || undefined);
      if (tgLoginDone(r, 'Аккаунт Телеграм подключён')) return;
      setTgNote({ ok: false, text: r.error || 'Пароль не подошёл' });
    } catch (err) {
      setTgNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось войти' });
    } finally {
      setTgBusy(false);
    }
  }

  async function tgCancelLogin() {
    if (tgQr) {
      await tgQrCancel();
      return;
    }
    setTgStep('creds');
    setTgNote(null);
    await telegramLoginCancel(tgPending || undefined);
    setTgPending('');
  }

  async function tgTest(account?: string) {
    if (tgBusy) return;
    setTgBusy(true);
    setTgNote(null);
    try {
      const r = await telegramTest(account);
      if (r.ok) {
        setTgNote({ ok: true, text: r.summary || 'Телеграм на связи' });
        await tgRefresh();
      } else {
        setTgNote({ ok: false, text: r.error || 'Проверка не прошла' });
      }
    } catch (err) {
      setTgNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось проверить Телеграм' });
    } finally {
      setTgBusy(false);
    }
  }

  async function tgLogout(account?: string) {
    if (tgBusy) return;
    setTgBusy(true);
    setTgNote(null);
    try {
      const st = await telegramReset(account);
      setTg({ state: 'ready', st });
      setTgStep('creds');
      setTgForm({ apiId: '', apiHash: '', phone: '', code: '', password: '', label: '' });
      setTgPending('');
      setTgRenaming('');
      setTgNote({ ok: true, text: account ? 'Аккаунт Телеграм отключён — сессия удалена' : 'Все аккаунты Телеграм отключены — сессии удалены' });
    } catch (err) {
      setTgNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось выйти из аккаунта' });
    } finally {
      setTgBusy(false);
    }
  }

  async function tgSetDefault(account: string) {
    if (tgBusy) return;
    setTgBusy(true);
    setTgNote(null);
    try {
      const st = await telegramSetDefault(account);
      setTg({ state: 'ready', st });
      setTgNote({ ok: true, text: 'Основной аккаунт выбран — агент работает с ним по умолчанию' });
    } catch (err) {
      setTgNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось выбрать основной аккаунт' });
    } finally {
      setTgBusy(false);
    }
  }

  async function tgRename(account: string) {
    if (tgBusy) return;
    setTgBusy(true);
    setTgNote(null);
    try {
      const st = await telegramRename(account, tgLabelDraft.trim());
      setTg({ state: 'ready', st });
      setTgRenaming('');
      setTgLabelDraft('');
      setTgNote({ ok: true, text: 'Название аккаунта сохранено' });
    } catch (err) {
      setTgNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось переименовать аккаунт' });
    } finally {
      setTgBusy(false);
    }
  }

  async function tgSetWatch(patch: { notify?: boolean; autoReply?: boolean }) {
    if (tgBusy) return;
    setTgBusy(true);
    setTgNote(null);
    try {
      const st = await telegramSetWatch(patch);
      setTg({ state: 'ready', st });
      setTgNote({ ok: true, text: 'Настройки уведомлений Telegram сохранены' });
    } catch (err) {
      setTgNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось сохранить настройки' });
    } finally {
      setTgBusy(false);
    }
  }

  async function loadTgBots() {
    try {
      const r = await telegramRun('bots', {});
      setTgBots(Array.isArray(r.bots) ? (r.bots as Record<string, unknown>[]) : []);
    } catch {
      /* сервер недоступен — блок ботов просто пуст */
    }
  }

  async function tgBotAdd() {
    const token = tgBotToken.trim();
    if (!token || tgBusy) return;
    setTgBusy(true);
    setTgBotNote(null);
    try {
      const r = await telegramRun('bot_add', { token });
      if (!r.ok) {
        setTgBotNote({ ok: false, text: String(r.error ?? 'Не удалось подключить бота') });
        return;
      }
      setTgBotToken('');
      setTgBotNote({ ok: true, text: 'Бот подключён: его сообщения приходят в мини-чат, агент отвечает от его имени' });
      await loadTgBots();
    } catch (err) {
      setTgBotNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось подключить бота' });
    } finally {
      setTgBusy(false);
    }
  }

  async function tgBotRemove(bot: string) {
    if (tgBusy) return;
    setTgBusy(true);
    setTgBotNote(null);
    try {
      const r = await telegramRun('bot_remove', { bot });
      if (!r.ok) {
        setTgBotNote({ ok: false, text: String(r.error ?? 'Не удалось отключить бота') });
        return;
      }
      setTgBotNote({ ok: true, text: 'Бот отключён от мини-чата' });
      await loadTgBots();
    } catch (err) {
      setTgBotNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось отключить бота' });
    } finally {
      setTgBusy(false);
    }
  }

  // Подпись карточки Threads в списке интеграций: статус грузим при открытии экрана.
  async function loadThreadsSummary() {
    try {
      const st = await threadsStatus();
      const list = st.accounts || [];
      const a = list[0];
      setThSummary(
        list.length
          ? threadsAccountLabel(a) + (list.length > 1 ? ' и ещё ' + (list.length - 1) : '') + ' · подключён'
          : 'не подключён — войди через Threads'
      );
    } catch {
      setThSummary('нужен сервер Project Tor');
    }
  }

  /* ---------- Яндекс ---------- */
  async function loadYandex() {
    try {
      const st = await yandexStatus();
      setYy({ state: 'ready', st });
      if (st.clientId) setYyClientId((v) => v || st.clientId || '');
    } catch (err) {
      setYy({ state: 'off', error: (err as Error)?.message ?? 'не удалось проверить Яндекс' });
    }
  }

  const startYandexOauth = async () => {
    if (yyOauthBusy) return;
    const cid = yyClientId.trim();
    const secret = yyClientSecret.trim();
    if (!cid) {
      setYyNote({ ok: false, text: 'Вставь Client ID приложения Яндекса' });
      return;
    }
    if (!secret && !yy.st?.clientSecretSet) {
      setYyNote({ ok: false, text: 'Вставь Client Secret приложения Яндекса' });
      return;
    }
    setYyOauthBusy(true);
    setYyNote(null);
    try {
      const r = await yandexOauthStart(cid, secret);
      if (!r.ok || !r.url) throw new Error(r.error || 'Сервер не выдал ссылку Яндекса');
      openExternal(r.url);
      setYyNote({ ok: true, text: 'Открыли Яндекс в браузере — войди и разреши доступ. Ждём подтверждение…' });
      const started = Date.now();
      const poll = async () => {
        try {
          const st = await yandexOauthStatus();
          if (st.status === 'done') {
            const fresh = await yandexStatus();
            setYy({ state: 'ready', st: fresh });
            setYyOauthBusy(false);
            setYyClientSecret('');
            const doneText = 'Яндекс подключён' + (st.email || fresh.email ? ': ' + (st.email || fresh.email) : '');
            setYyNote({ ok: true, text: doneText });
            return;
          }
          if (st.status === 'error') {
            setYyOauthBusy(false);
            setYyNote({ ok: false, text: st.error || 'Вход через Яндекс не выполнен' });
            return;
          }
        } catch {
          /* сервер ещё думает — продолжим опрос */
        }
        if (Date.now() - started > 5 * 60 * 1000) {
          setYyOauthBusy(false);
          setYyNote({ ok: false, text: 'Время на вход истекло — попробуй снова' });
          return;
        }
        yyOauthTimer.current = window.setTimeout(() => void poll(), 2000);
      };
      yyOauthTimer.current = window.setTimeout(() => void poll(), 1500);
    } catch (err) {
      setYyOauthBusy(false);
      setYyNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось начать вход через Яндекс' });
    }
  };

  const saveYandexConfig = async () => {
    if (yyCfgBusy) return;
    setYyCfgBusy(true);
    setYyNote(null);
    try {
      const body: { searchApiKey?: string; searchFolderId?: string; mailPassword?: string } = {};
      if (yySearchKey.trim()) body.searchApiKey = yySearchKey.trim();
      if (yyFolderId.trim()) body.searchFolderId = yyFolderId.trim();
      if (yyMailPass.trim()) body.mailPassword = yyMailPass.trim();
      const st = await yandexConfig(body);
      setYy({ state: 'ready', st });
      setYySearchKey('');
      setYyFolderId('');
      setYyMailPass('');
      const ready = st.searchReady ? 'Поиск Яндекса настроен' : 'Сохранено';
      setYyNote({ ok: true, text: ready + (st.mailConfigured ? ' · Почта готова' : '') });
    } catch (err) {
      setYyNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось сохранить настройки Яндекса' });
    } finally {
      setYyCfgBusy(false);
    }
  };

  const disconnectYandex = async () => {
    try {
      const st = await yandexDisconnect();
      setYy({ state: 'ready', st });
      setYyNote({ ok: true, text: 'Яндекс отключён — токены удалены' });
    } catch (err) {
      setYyNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось отключить Яндекс' });
    }
  };

  /* ---------- Google ---------- */
  async function loadGoogle() {
    try {
      const st = await googleStatus();
      setGg({ state: 'ready', st });
      if (st.clientId) setGgClientId((v) => v || st.clientId || '');
    } catch (err) {
      setGg({ state: 'off', error: (err as Error)?.message ?? 'не удалось проверить Google' });
    }
  }

  const startGoogleOauth = async () => {
    if (ggOauthBusy) return;
    const cid = ggClientId.trim();
    const secret = ggClientSecret.trim();
    if (!cid) {
      setGgNote({ ok: false, text: 'Вставь Client ID OAuth-клиента Google' });
      return;
    }
    if (!secret && !gg.st?.clientSecretSet) {
      setGgNote({ ok: false, text: 'Вставь Client Secret OAuth-клиента Google' });
      return;
    }
    setGgOauthBusy(true);
    setGgNote(null);
    try {
      const r = await googleOauthStart(cid, secret);
      if (!r.ok || !r.url) throw new Error(r.error || 'Сервер не выдал ссылку Google');
      openExternal(r.url);
      setGgNote({ ok: true, text: 'Открыли Google в браузере — выбери аккаунт и разреши доступ. Ждём подтверждение…' });
      const started = Date.now();
      const poll = async () => {
        try {
          const st = await googleOauthStatus();
          if (st.status === 'done') {
            const fresh = await googleStatus();
            setGg({ state: 'ready', st: fresh });
            setGgOauthBusy(false);
            setGgClientSecret('');
            const doneText = 'Google подключён' + (st.email || fresh.email ? ': ' + (st.email || fresh.email) : '');
            setGgNote({ ok: true, text: doneText });
            return;
          }
          if (st.status === 'error') {
            setGgOauthBusy(false);
            setGgNote({ ok: false, text: st.error || 'Вход через Google не выполнен' });
            return;
          }
        } catch {
          /* сервер ещё думает — продолжим опрос */
        }
        if (Date.now() - started > 5 * 60 * 1000) {
          setGgOauthBusy(false);
          setGgNote({ ok: false, text: 'Время на вход истекло — попробуй снова' });
          return;
        }
        ggOauthTimer.current = window.setTimeout(() => void poll(), 2000);
      };
      ggOauthTimer.current = window.setTimeout(() => void poll(), 1500);
    } catch (err) {
      setGgOauthBusy(false);
      setGgNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось начать вход через Google' });
    }
  };

  const saveGoogleSearch = async () => {
    if (ggCfgBusy) return;
    setGgCfgBusy(true);
    setGgNote(null);
    try {
      const st = await googleConfig({ apiKey: ggApiKey.trim(), searchCx: ggCx.trim() });
      setGg({ state: 'ready', st });
      setGgApiKey('');
      setGgCx('');
      setGgNote({ ok: true, text: st.searchReady ? 'Google Поиск настроен — ключ и CX сохранены' : 'Сохранено; укажи и API-ключ, и CX, чтобы включить Google Поиск' });
    } catch (err) {
      setGgNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось сохранить настройки Google' });
    } finally {
      setGgCfgBusy(false);
    }
  };

  const disconnectGoogle = async () => {
    try {
      const st = await googleDisconnect();
      setGg({ state: 'ready', st });
      setGgNote({ ok: true, text: 'Google отключён — токены удалены' });
    } catch (err) {
      setGgNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось отключить Google' });
    }
  };

  // Статусы подтягиваются при открытии страницы: сервер отвечает только в своём окне.
  useEffect(() => {
    void loadHostingAll();
    void loadGoogle();
    void loadYandex();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  useEffect(() => {
    void loadThreadsSummary();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);


  useEffect(() => {
    void loadTelegram();
    void loadTgBots();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);


  useEffect(() => {
    void loadGithub(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  /* ---------- Облачный диск ---------- */
  async function openDrivePath(p: string) {
    setDrvListBusy(true);
    setDrvNote(null);
    setDrvPendingDel(null);
    try {
      const r = await driveRun('list', { path: p });
      if (!r.ok) throw new Error(String(r.error ?? 'не удалось получить список файлов'));
      setDrvPath(String(r.path ?? p));
      setDrvEntries(Array.isArray(r.entries) ? (r.entries as DriveEntry[]) : []);
    } catch (err) {
      setDrvNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось получить список файлов' });
    } finally {
      setDrvListBusy(false);
    }
  }

  async function drvConnect() {
    if (drvBusy) return;
    setDrvBusy(true);
    setDrvNote(null);
    try {
      const r = await driveConnect(drvProv, drvForm);
      if (!r.ok || !r.status) {
        setDrvNote({ ok: false, text: r.error || 'Не удалось подключить диск' });
        return;
      }
      setDrv({ state: 'ready', st: r.status });
      setDrvEdit(false);
      setDrvForm({});
      setDrvNote({ ok: true, text: 'Диск подключён: ' + (r.status.account || r.status.providerLabel) });
      void openDrivePath('/');
    } catch (err) {
      setDrvNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось подключить диск' });
    } finally {
      setDrvBusy(false);
    }
  }

  async function drvTest() {
    if (drvBusy) return;
    setDrvBusy(true);
    setDrvNote(null);
    try {
      const r = await driveTest();
      if (r.ok) {
        const st = await driveStatus();
        setDrv({ state: 'ready', st });
        setDrvNote({
          ok: true,
          text: 'Диск на связи: ' + (r.account || st.providerLabel) + (r.used !== undefined ? ' · занято ' + humanSize(r.used) : '')
        });
      } else {
        setDrvNote({ ok: false, text: r.error || 'Проверка не прошла' });
      }
    } catch (err) {
      setDrvNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось проверить диск' });
    } finally {
      setDrvBusy(false);
    }
  }

  async function drvReset() {
    if (drvBusy) return;
    setDrvBusy(true);
    setDrvNote(null);
    try {
      const st = await driveReset();
      setDrv({ state: 'ready', st });
      setDrvEdit(false);
      setDrvEntries([]);
      setDrvPath('/');
      setDrvNote({ ok: true, text: 'Диск отключён — доступы удалены с сервера' });
    } catch (err) {
      setDrvNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось отключить диск' });
    } finally {
      setDrvBusy(false);
    }
  }

  async function drvUploadFile(file: File) {
    if (drvListBusy) return;
    if (file.size > 25 * 1024 * 1024) {
      setDrvNote({ ok: false, text: 'Файл больше 25 МБ — загрузи файл поменьше' });
      return;
    }
    setDrvListBusy(true);
    setDrvNote(null);
    try {
      const data = await fileToB64(file);
      const r = await driveRun('upload', { path: drvPath, name: file.name, data, mime: file.type || 'application/octet-stream' }, 120000);
      if (!r.ok) throw new Error(String(r.error ?? 'не удалось загрузить файл'));
      setDrvNote({ ok: true, text: 'Файл загружен: ' + file.name });
      await openDrivePath(drvPath);
    } catch (err) {
      setDrvNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось загрузить файл' });
    } finally {
      setDrvListBusy(false);
    }
  }

  async function drvDownload(e: DriveEntry) {
    setDrvNote(null);
    try {
      const r = await driveRun('download', { path: e.path }, 120000);
      if (!r.ok) throw new Error(String(r.error ?? 'не удалось скачать файл'));
      const blob = b64ToBlob(String(r.data ?? ''), String(r.mime ?? e.mime ?? ''));
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = String(r.name ?? e.name);
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 2000);
      setDrvNote({ ok: true, text: 'Файл скачан: ' + e.name });
    } catch (err) {
      setDrvNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось скачать файл' });
    }
  }

  async function drvDelete(e: DriveEntry) {
    if (drvListBusy) return;
    setDrvListBusy(true);
    setDrvNote(null);
    setDrvPendingDel(null);
    try {
      const r = await driveRun('delete', { path: e.path });
      if (!r.ok) throw new Error(String(r.error ?? 'не удалось удалить'));
      setDrvNote({ ok: true, text: 'Удалено: ' + e.name });
      await openDrivePath(drvPath);
    } catch (err) {
      setDrvNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось удалить' });
    } finally {
      setDrvListBusy(false);
    }
  }

  async function drvMkdir() {
    const name = drvMkName.trim();
    if (!name || drvListBusy) return;
    setDrvListBusy(true);
    setDrvNote(null);
    try {
      const path = (drvPath === '/' ? '' : drvPath) + '/' + name;
      const r = await driveRun('mkdir', { path });
      if (!r.ok) throw new Error(String(r.error ?? 'не удалось создать папку'));
      setDrvMkOpen(false);
      setDrvMkName('');
      setDrvNote({ ok: true, text: 'Папка создана: ' + name });
      await openDrivePath(drvPath);
    } catch (err) {
      setDrvNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось создать папку' });
    } finally {
      setDrvListBusy(false);
    }
  }

  useEffect(() => {
    void (async () => {
      try {
        const st = await driveStatus();
        setDrv({ state: 'ready', st });
        if (st.configured) {
          setDrvProv((st.provider || 'yandex') as DriveProviderId);
          if (page === 'drive' && !drvEdit) await openDrivePath(drvPath);
        }
      } catch (err) {
        setDrv({ state: 'off', error: (err as Error)?.message ?? 'не удалось проверить облачный диск' });
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);


  // Вход по коду GitHub: опрашиваем сервер, пока пользователь подтверждает код.
  useEffect(() => {
    if (!ghDevice) return;
    if (Date.now() > ghDevice.expiresAt) {
      setGhDevice(null);
      setGhNote({ ok: false, text: 'Код входа истёк — начни вход заново' });
      return;
    }
    const t = window.setTimeout(() => {
      void (async () => {
        const r = await ghDevicePoll(ghDevice.id);
        if (r.ok && r.done && r.status) {
          setGh({ state: 'ready', st: { ...r.status, local: false } });
          setGhDevice(null);
          setGhNote({ ok: true, text: 'GitHub подключён: @' + (r.status.login || '') });
        } else if (!r.ok) {
          setGhDevice(null);
          setGhNote({ ok: false, text: r.error ?? 'Вход не завершился' });
        } else {
          setGhDevice((d) =>
            d ? { ...d, interval: r.interval && r.interval > d.interval ? r.interval : d.interval } : d
          );
        }
      })();
    }, Math.max(2, ghDevice.interval) * 1000);
    return () => window.clearTimeout(t);
  }, [ghDevice]);

  // Интеграции → Облако: подтягиваем локальные и облачные файлы
  useEffect(() => {
    if (page !== 'cloud') return;
    setPendingCloudDel(null);
    void filesSync.refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  const cloudOn = cloud.serverEnabled && !!cloud.token;

  const cfRows = (() => {
    const localMap = new Map(filesSync.local.map((f) => [f.id, f]));
    const cloudMap = new Map(filesSync.cloud.map((f) => [f.id, f]));
    const ids = new Set<string>([...localMap.keys(), ...cloudMap.keys()]);
    return [...ids]
      .map((id) => {
        const l = localMap.get(id);
        const c = cloudMap.get(id);
        const status: 'synced' | 'local' | 'cloud' = l && c ? 'synced' : l ? 'local' : 'cloud';
        const src = (l ?? c)!;
        return { id, name: src.name, size: src.size, updatedAt: l?.updatedAt ?? c?.updatedAt ?? 0, status };
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  })();

  const build = (window as unknown as { __PANEL_BUILD?: string }).__PANEL_BUILD ?? '—';

  const pageTitle: Record<Page, string> = {
    list: 'Интеграции',
    github: 'GitHub',
    hosting: 'Хостинг',
    telegram: 'Телеграм',
    threads: 'Threads',
    instagram: 'Instagram',
    cloud: 'Облако',
    drive: 'Облачный диск',
    google: 'Google',
    yandex: 'Яндекс'
  };

  const listRows: { id: Page; icon: string; title: string; sub: string; tone: string }[] = [
    {
      id: 'github',
      icon: 'github',
      title: 'GitHub',
      sub:
        gh.state === 'loading'
          ? 'проверяем подключение…'
          : gh.state === 'off'
            ? 'не удалось проверить'
            : gh.st?.configured
              ? '@' +
                (gh.st.login || '') +
                (gh.st.source === 'server'
                  ? ' · подключён'
                  : gh.st.source === 'gh'
                    ? ' · через GitHub CLI'
                    : gh.st.source === 'env'
                      ? ' · из окружения'
                      : ' · в этом браузере')
              : gh.st?.invalid
                ? 'токен не принят'
                : 'не подключён — настрой',
      tone: 'st-i6'
    },
    {
      id: 'hosting',
      icon: 'hosting',
      title: 'Хостинг',
      sub:
        hs.state === 'loading'
          ? 'проверяем…'
          : hs.state === 'off'
            ? 'нужен сервер Project Tor'
            : hs.st?.ready
              ? (hs.st.platform === 'ssh'
                  ? 'SSH · ' + (hs.st.ssh.host || '')
                  : hs.st.platform === 'isp'
                    ? 'ISPmanager · ' + (hs.st.isp.user || '')
                    : 'Hoster.by API') + ' · настроен'
              : hs.st?.platform
                ? hs.st.platformLabel + ' · настройка не завершена'
                : 'не настроен — выбери платформу',
      tone: 'st-i6'
    },
    {
      id: 'telegram',
      icon: 'telegram',
      title: 'Телеграм',
      sub:
        tg.state === 'loading'
          ? 'проверяем…'
          : tg.state === 'off'
            ? 'нужен сервер Project Tor'
            : tg.st?.configured && tg.st.me
              ? (tg.st.me.username ? '@' + tg.st.me.username : tg.st.me.firstName || 'аккаунт') + ' · подключён'
              : 'не подключён — войди в аккаунт',
      tone: 'st-i6'
    },
    {
      id: 'threads',
      icon: 'threads',
      title: 'Threads',
      sub: thSummary,
      tone: 'st-i6'
    },
    {
      id: 'instagram',
      icon: 'instagram',
      title: 'Instagram',
      sub: igSummary,
      tone: 'st-i6'
    },
    {
      id: 'cloud',
      icon: 'cloud',
      title: 'Облако',
      sub: !cloudOn
        ? 'не подключено'
        : filesSync.summary?.cloudCount
          ? 'файлов в облаке: ' + filesSync.summary.cloudCount + ' · ' + humanSize(filesSync.summary.used)
          : cloud.user?.email ?? 'подключено',
      tone: 'st-i6'
    },
    {
      id: 'drive',
      icon: 'drive',
      title: 'Облачный диск',
      sub:
        drv.state === 'loading'
          ? 'проверяем…'
          : drv.state === 'off'
            ? 'нужен сервер Project Tor'
            : drv.st?.configured
              ? drv.st.providerLabel + (drv.st.account ? ' · ' + drv.st.account : '') + ' · подключён'
              : 'не подключён — выбери сервис',
      tone: 'st-i6'
    },
    {
      id: 'google',
      icon: 'search',
      title: 'Google',
      sub:
        gg.state === 'loading'
          ? 'проверяем…'
          : gg.state === 'off'
            ? 'нужен сервер Project Tor'
            : gg.st?.connected
              ? (gg.st.email || 'аккаунт') + ' · подключён'
              : gg.st?.clientId
                ? 'вход не выполнен — войди через Google'
                : 'не подключён — Gmail, Drive, поиск, SEO',
      tone: 'st-i5'
    },
    {
      id: 'yandex',
      icon: 'search',
      title: 'Яндекс',
      sub:
        yy.state === 'loading'
          ? 'проверяем…'
          : yy.state === 'off'
            ? 'нужен сервер Project Tor'
            : yy.st?.connected
              ? (yy.st.email || yy.st.login || 'аккаунт') + ' · подключён'
              : yy.st?.clientId
                ? 'вход не выполнен — войди через Яндекс'
                : 'не подключён — Почта, Диск, поиск, SEO',
      tone: 'st-i6'
    },
  ];

  const goPage = (p: Page) => {
    setPage(p);
  };

  return (
    <div className="pm st">
      <div className="pm-scroll">
        <div className="pg">
          <header className="st-top">
            {page !== 'list' ? (
              <button
                className="st-back"
                onClick={() => goPage('list')}
                aria-label="Назад к интеграциям"
              >
                <Icon name="arrowLeft" size={20} />
              </button>
            ) : null}
            <h1>{pageTitle[page]}</h1>
          </header>

          {page === 'list' ? (
            <div className="st-list" data-integrations="list">
              {listRows.map((r) => (
                <button key={r.id} className="st-item" data-integration={r.id} onClick={() => goPage(r.id)}>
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

        {page === 'hosting' ? (
          <div data-hosting="page">
            {hs.state === 'loading' ? (
              <section className="st-card">
                <p className="st-note">Проверяем настройки хостинга…</p>
              </section>
            ) : hs.state === 'off' ? (
              <section className="st-card" data-hosting="offline">
                <p className="st-note">
                  Хостинг настраивается на личном сервере Project Tor. Сервер сейчас не отвечает
                  {hs.error ? ': ' + hs.error : ''}. Открой приложение на компьютере и проверь снова.
                </p>
                <div className="st-row" style={{ marginTop: 10 }}>
                  <button className="st-btn ghost" data-hosting="reload" onClick={() => void loadHostingAll()}>
                    Проверить снова
                  </button>
                </div>
              </section>
            ) : hs.st?.ready && !hsEdit ? (
              <section className="st-card" data-hosting="connected">
                <div className="gh-login" data-hosting="platform-name">
                  {hs.st.platformLabel}
                </div>
                <p className="st-note" style={{ marginTop: 8 }} data-hosting="summary">
                  {hs.st.platform === 'ssh'
                    ? hs.st.ssh.user +
                      '@' +
                      hs.st.ssh.host +
                      ':' +
                      hs.st.ssh.port +
                      ' · папка сайта: ' +
                      hs.st.ssh.remoteDir +
                      ' · вход: ' +
                      (hs.st.ssh.useKey && hs.st.ssh.hasKey ? 'ключом' : 'паролем')
                    : hs.st.platform === 'isp'
                      ? 'Панель ' + hs.st.isp.url + ' · логин ' + hs.st.isp.user
                      : hs.st.platform === 'cf'
                        ? hs.st.cf.mode === 'key'
                          ? 'Global API Key · ' + hs.st.cf.email
                          : 'API-токен ' + (hs.st.cf.tokenHint || 'сохранён') +
                            (hs.st.cf.accountName ? ' · аккаунт ' + hs.st.cf.accountName : '') +
                            (hs.st.cf.zoneCount ? ' · зон: ' + hs.st.cf.zoneCount : '')
                        : 'Ключи ' + (hs.st.hoster.accessKeyHint || 'сохранены')}
                </p>
                <p className="st-note" style={{ marginTop: 6 }}>
                  Агент и мини-чат умеют: по SSH — выполнять команды, записывать файлы и выкладывать папку сайта; в ISPmanager —
                  смотреть сайты и базы данных; в Hoster.by API — управлять DNS-записями и смотреть облачные серверы; в Cloudflare —
                  управлять DNS-записями с оранжевым облаком, настройками зоны и SSL, очищать кэш. Доступы хранятся на твоём
                  личном сервере (data/hosting.json, права 0600) и не попадают в запросы к ИИ.
                </p>
                {hsNote ? (
                  <p className={'st-note ' + (hsNote.ok ? 'gh-ok' : 'gh-err')} data-hosting="note">
                    {hsNote.text}
                  </p>
                ) : null}
                <div className="st-row" style={{ marginTop: 12 }}>
                  <button className="st-btn ghost" data-hosting="test" disabled={hsBusy} onClick={() => void hsCheck()}>
                    {hsBusy ? 'Проверяем…' : 'Проверить подключение'}
                  </button>
                  <button
                    className="st-btn ghost"
                    data-hosting="edit"
                    disabled={hsBusy}
                    onClick={() => {
                      setHsEdit(true);
                      setHsNote(null);
                    }}
                  >
                    Изменить
                  </button>
                  <button
                    className="st-btn ghost st-btn-danger"
                    data-hosting="reset"
                    disabled={hsBusy}
                    onClick={() => void hsForget()}
                  >
                    Забыть доступы
                  </button>
                </div>
              </section>
            ) : (
              <>
                <section className="st-card" data-hosting="setup">
                  <p className="st-note">
                    {hs.st?.platform
                      ? 'Платформа ' + hs.st.platformLabel + ' выбрана, но доступы ещё не заполнены. '
                      : 'Хостинг не настроен. '}
                    Выбери платформу и авторизуйся — после этого агент сможет выкладывать сайты, выполнять команды на сервере и
                    управлять DNS.
                  </p>
                  {HOSTING_PLATFORMS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className="st-toggle"
                      role="radio"
                      data-hosting={'platform-' + p.id}
                      aria-checked={hsPf === p.id}
                      onClick={() => void hsPick(p.id)}
                    >
                      <span className="st-toggle-text">
                        <span className="st-toggle-title">{p.title}</span>
                        <span className="st-toggle-sub">{p.sub}</span>
                      </span>
                      <span className="st-toggle-knob" />
                    </button>
                  ))}
                </section>
                <section className="st-card" data-hosting={'form-' + hsPf}>
                  {hsPf === 'ssh' ? (
                    <>
                      <p className="st-note">
                        Сервер, логин SSH и вход по ключу или паролю. Для shared-хостинга Hoster.by сервер — IP из панели, логин
                        и пароль те же, что от хостинга.
                      </p>
                      <div className="st-row" style={{ marginTop: 8 }}>
                        <input
                          className="st-input"
                          data-hosting="ssh-host"
                          placeholder="Сервер: 87.232.64.167 или vps.example.com"
                          value={hsForm.sshHost}
                          onChange={(e) => setHsForm((f) => ({ ...f, sshHost: e.target.value }))}
                        />
                      </div>
                      <div className="st-row" style={{ marginTop: 8 }}>
                        <input
                          className="st-input"
                          data-hosting="ssh-port"
                          placeholder="Порт (22)"
                          value={hsForm.sshPort}
                          onChange={(e) => setHsForm((f) => ({ ...f, sshPort: e.target.value }))}
                        />
                        <input
                          className="st-input"
                          data-hosting="ssh-user"
                          placeholder="Логин SSH"
                          value={hsForm.sshUser}
                          onChange={(e) => setHsForm((f) => ({ ...f, sshUser: e.target.value }))}
                        />
                      </div>
                      <div className="st-row" style={{ marginTop: 8 }}>
                        <input
                          className="st-input"
                          data-hosting="ssh-dir"
                          placeholder="Папка сайта на хостинге: www или www/site"
                          value={hsForm.sshDir}
                          onChange={(e) => setHsForm((f) => ({ ...f, sshDir: e.target.value }))}
                        />
                      </div>
                      <button
                        type="button"
                        className="st-toggle"
                        role="radio"
                        data-hosting="ssh-auth-key"
                        aria-checked={hsForm.sshUseKey}
                        onClick={() => setHsForm((f) => ({ ...f, sshUseKey: true }))}
                      >
                        <span className="st-toggle-text">
                          <span className="st-toggle-title">Ключом (SSH-ключ)</span>
                          <span className="st-toggle-sub">Надёжнее и без пароля: создай ключ и добавь его в панели хостинга</span>
                        </span>
                        <span className="st-toggle-knob" />
                      </button>
                      <button
                        type="button"
                        className="st-toggle"
                        role="radio"
                        data-hosting="ssh-auth-password"
                        aria-checked={!hsForm.sshUseKey}
                        onClick={() => setHsForm((f) => ({ ...f, sshUseKey: false }))}
                      >
                        <span className="st-toggle-text">
                          <span className="st-toggle-title">Паролем</span>
                          <span className="st-toggle-sub">Логин и пароль от хостинга; пароль хранится на сервере</span>
                        </span>
                        <span className="st-toggle-knob" />
                      </button>
                      {hsForm.sshUseKey ? (
                        <>
                          {hs.st?.ssh.publicKey ? (
                            <>
                              <p className="st-note" style={{ marginTop: 10 }}>
                                Публичный ключ — добавь его в панели хостинга (раздел SSH-ключи):
                              </p>
                              <textarea
                                className="st-input host-pubkey"
                                data-hosting="pubkey"
                                readOnly
                                rows={3}
                                value={hs.st.ssh.publicKey}
                              />
                              <div className="st-row" style={{ marginTop: 8 }}>
                                <button type="button" className="st-btn ghost" data-hosting="copy-key" onClick={hsCopyKey}>
                                  Скопировать ключ
                                </button>
                                <button
                                  type="button"
                                  className="st-btn ghost"
                                  data-hosting="keygen"
                                  disabled={hsBusy}
                                  onClick={() => void hsMakeKey()}
                                >
                                  Создать новый ключ
                                </button>
                              </div>
                            </>
                          ) : (
                            <>
                              <p className="st-note" style={{ marginTop: 10 }}>
                                SSH-ключа ещё нет — создай его одной кнопкой, скопируй и добавь в панель хостинга.
                              </p>
                              <div className="st-row" style={{ marginTop: 8 }}>
                                <button
                                  type="button"
                                  className="st-btn ghost"
                                  data-hosting="keygen"
                                  disabled={hsBusy}
                                  onClick={() => void hsMakeKey()}
                                >
                                  Создать SSH-ключ
                                </button>
                              </div>
                            </>
                          )}
                        </>
                      ) : (
                        <div className="st-row" style={{ marginTop: 10 }}>
                          <input
                            className="st-input"
                            data-hosting="ssh-password"
                            type="password"
                            autoComplete="off"
                            placeholder={hs.st?.ssh.hasPassword ? 'Пароль сохранён — введи новый, чтобы сменить' : 'Пароль SSH'}
                            value={hsForm.sshPass}
                            onChange={(e) => setHsForm((f) => ({ ...f, sshPass: e.target.value }))}
                          />
                        </div>
                      )}
                    </>
                  ) : hsPf === 'isp' ? (
                    <>
                      <p className="st-note">
                        Адрес панели ISPmanager (обычно https://сервер:1500), логин и пароль от хостинга. Подходит для Hoster.by,
                        Beget, Timeweb и других панелей ISPmanager.
                      </p>
                      <div className="st-row" style={{ marginTop: 8 }}>
                        <input
                          className="st-input"
                          data-hosting="isp-url"
                          placeholder="https://87.232.64.167:1500"
                          value={hsForm.ispUrl}
                          onChange={(e) => setHsForm((f) => ({ ...f, ispUrl: e.target.value }))}
                        />
                      </div>
                      <div className="st-row" style={{ marginTop: 8 }}>
                        <input
                          className="st-input"
                          data-hosting="isp-user"
                          placeholder="Логин ISPmanager"
                          value={hsForm.ispUser}
                          onChange={(e) => setHsForm((f) => ({ ...f, ispUser: e.target.value }))}
                        />
                      </div>
                      <div className="st-row" style={{ marginTop: 8 }}>
                        <input
                          className="st-input"
                          data-hosting="isp-password"
                          type="password"
                          autoComplete="off"
                          placeholder={hs.st?.isp.hasPassword ? 'Пароль сохранён — введи новый, чтобы сменить' : 'Пароль ISPmanager'}
                          value={hsForm.ispPass}
                          onChange={(e) => setHsForm((f) => ({ ...f, ispPass: e.target.value }))}
                        />
                      </div>
                    </>
                  ) : hsPf === 'cf' ? (
                    <>
                      <p className="st-note">
                        Cloudflare подключается по API-токену или по email и Global API Key. Токен надёжнее: создай его в
                        Cloudflare → Мой профиль → API-токены с правами Zone:Read, Zone:DNS:Edit и Cache Purge.
                      </p>
                      <button
                        type="button"
                        className="st-toggle"
                        role="radio"
                        data-hosting="cf-mode-token"
                        aria-checked={hsForm.cfMode === 'token'}
                        onClick={() => setHsForm((f) => ({ ...f, cfMode: 'token' }))}
                      >
                        <span className="st-toggle-text">
                          <span className="st-toggle-title">API-токен</span>
                          <span className="st-toggle-sub">Ограниченные права и отзыв в один клик — рекомендуемый способ</span>
                        </span>
                        <span className="st-toggle-knob" />
                      </button>
                      <button
                        type="button"
                        className="st-toggle"
                        role="radio"
                        data-hosting="cf-mode-key"
                        aria-checked={hsForm.cfMode === 'key'}
                        onClick={() => setHsForm((f) => ({ ...f, cfMode: 'key' }))}
                      >
                        <span className="st-toggle-text">
                          <span className="st-toggle-title">Global API Key</span>
                          <span className="st-toggle-sub">Email аккаунта и глобальный ключ из раздела API-токены</span>
                        </span>
                        <span className="st-toggle-knob" />
                      </button>
                      {hsForm.cfMode === 'token' ? (
                        <div className="st-row" style={{ marginTop: 10 }}>
                          <input
                            className="st-input"
                            data-hosting="cf-token"
                            type="password"
                            autoComplete="off"
                            placeholder={hs.st?.cf.hasToken ? 'Токен сохранён — введи новый, чтобы сменить' : 'API-токен Cloudflare'}
                            value={hsForm.cfToken}
                            onChange={(e) => setHsForm((f) => ({ ...f, cfToken: e.target.value }))}
                          />
                        </div>
                      ) : (
                        <>
                          <div className="st-row" style={{ marginTop: 10 }}>
                            <input
                              className="st-input"
                              data-hosting="cf-email"
                              placeholder="Email аккаунта Cloudflare"
                              value={hsForm.cfEmail}
                              onChange={(e) => setHsForm((f) => ({ ...f, cfEmail: e.target.value }))}
                            />
                          </div>
                          <div className="st-row" style={{ marginTop: 8 }}>
                            <input
                              className="st-input"
                              data-hosting="cf-key"
                              type="password"
                              autoComplete="off"
                              placeholder={hs.st?.cf.hasKey ? 'Global API Key сохранён — введи новый' : 'Global API Key'}
                              value={hsForm.cfKey}
                              onChange={(e) => setHsForm((f) => ({ ...f, cfKey: e.target.value }))}
                            />
                          </div>
                        </>
                      )}
                      <p className="st-note" style={{ marginTop: 8 }}>
                        Токен создаётся на{' '}
                        <a href="https://dash.cloudflare.com/profile/api-tokens" target="_blank" rel="noreferrer">
                          dash.cloudflare.com/profile/api-tokens
                        </a>{' '}
                        — шаблон «Edit zone DNS» уже включает права на DNS, к нему добавь Zone:Read и Cache Purge.
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="st-note">
                        Access-Key и Secret-Key из личного кабинета Hoster.by (раздел «hoster API»). API управляет DNS-записями и
                        облачными серверами; файлы сайта на shared-хостинге загружай по SSH.
                      </p>
                      <div className="st-row" style={{ marginTop: 8 }}>
                        <input
                          className="st-input"
                          data-hosting="hoster-access"
                          placeholder={
                            hs.st?.hoster.hasAccessKey
                              ? 'Access-Key сохранён (' + hs.st.hoster.accessKeyHint + ') — введи новый'
                              : 'Access-Key'
                          }
                          value={hsForm.hAccess}
                          onChange={(e) => setHsForm((f) => ({ ...f, hAccess: e.target.value }))}
                        />
                      </div>
                      <div className="st-row" style={{ marginTop: 8 }}>
                        <input
                          className="st-input"
                          data-hosting="hoster-secret"
                          type="password"
                          autoComplete="off"
                          placeholder={hs.st?.hoster.hasSecretKey ? 'Secret-Key сохранён — введи новый' : 'Secret-Key'}
                          value={hsForm.hSecret}
                          onChange={(e) => setHsForm((f) => ({ ...f, hSecret: e.target.value }))}
                        />
                      </div>
                    </>
                  )}
                  {hsNote ? (
                    <p className={'st-note ' + (hsNote.ok ? 'gh-ok' : 'gh-err')} data-hosting="note">
                      {hsNote.text}
                    </p>
                  ) : null}
                  <div className="st-row" style={{ marginTop: 12 }}>
                    <button className="st-btn" data-hosting="save" disabled={hsBusy} onClick={() => void hsSaveAndCheck()}>
                      {hsBusy ? 'Проверяем…' : 'Сохранить и проверить'}
                    </button>
                    {hs.st?.ready ? (
                      <button
                        className="st-btn ghost"
                        onClick={() => {
                          setHsEdit(false);
                          setHsNote(null);
                        }}
                      >
                        Назад
                      </button>
                    ) : null}
                  </div>
                </section>
              </>
            )}
          </div>
        ) : null}


        {page === 'telegram' ? (
          <div data-telegram="page">
            {tg.state === 'loading' ? (
              <section className="st-card">
                <p className="st-note">Проверяем вход в Телеграм…</p>
              </section>
            ) : tg.state === 'off' ? (
              <section className="st-card" data-telegram="offline">
                <p className="st-note">
                  Телеграм настраивается на личном сервере Project Tor. Сервер сейчас не отвечает
                  {tg.error ? ': ' + tg.error : ''}. Открой приложение на компьютере и проверь снова.
                </p>
                <div className="st-row" style={{ marginTop: 10 }}>
                  <button className="st-btn ghost" data-telegram="reload" onClick={() => void loadTelegram()}>
                    Проверить снова
                  </button>
                </div>
              </section>
            ) : (
              <>
                {tgAccounts().length ? (
                  <section className="st-card" data-telegram="connected">
                    <div className="gh-login" data-telegram="name">
                      Телеграм: аккаунтов {tgAccounts().length}
                    </div>
                    <p className="st-note" style={{ marginTop: 8 }} data-telegram="summary">
                      Агент работает с основным аккаунтом по умолчанию; другой можно указать полем account (подпись, id,
                      @username или телефон). Сессия хранится на твоём личном сервере (data/telegram.json, права 0600) и не
                      попадает в запросы к ИИ.
                    </p>
                    <div data-telegram="watch" style={{ marginTop: 10 }}>
                      <button
                        type="button"
                        className="st-toggle"
                        role="switch"
                        data-telegram="notify"
                        aria-checked={tg.st?.notify !== false}
                        disabled={tgBusy}
                        onClick={() => void tgSetWatch({ notify: !(tg.st?.notify !== false) })}
                      >
                        <span className="st-toggle-text">
                          <span className="st-toggle-title">Уведомления о новых сообщениях</span>
                          <span className="st-toggle-sub">
                            Когда в Telegram пишут, приходит уведомление в окне и в браузере; кнопка «Ответить» в карточке
                            подставит запрос агенту, и он ответит в чат через инструмент telegram.
                          </span>
                        </span>
                        <span className="st-toggle-knob" />
                      </button>
                      <button
                        type="button"
                        className="st-toggle"
                        role="switch"
                        data-telegram="auto-reply"
                        aria-checked={tg.st?.autoReply !== false}
                        disabled={tgBusy}
                        onClick={() => void tgSetWatch({ autoReply: !(tg.st?.autoReply !== false) })}
                      >
                        <span className="st-toggle-text">
                          <span className="st-toggle-title">Агент отвечает сам</span>
                          <span className="st-toggle-sub">
                            Личные входящие, голосовые (с расшифровкой), сообщения себе в «Избранное» и обращения в
                            группах (упоминание или ответ на твоё сообщение) агент видит сразу и сам отвечает от твоего
                            имени — в твоей манере, по контексту переписки. Несколько сообщений подряд приходят одной
                            пачкой: агент сам решает, на что отвечать, а что пропустить. Включено по умолчанию. Выключи,
                            если не хочешь автоматических ответов.
                          </span>
                        </span>
                        <span className="st-toggle-knob" />
                      </button>
                      <p className="st-note" data-telegram="watch-hint">
                        Входящие приходят мгновенно, пока открыто окно Project Tor (в установленном приложении — и когда оно
                        свёрнуто в трей); если открыто два окна, на сообщение ответит только одно. Агент также может сам
                        проверить входящие действием inbox инструмента telegram.
                      </p>
                    </div>
                    {tgNote ? (
                      <p className={'st-note ' + (tgNote.ok ? 'gh-ok' : 'gh-err')} data-telegram="note">
                        {tgNote.text}
                      </p>
                    ) : null}
                    <div data-telegram="accounts" style={{ marginTop: 10 }}>
                      {tgAccounts().map((a) => (
                        <div
                          key={a.id}
                          data-telegram="account"
                          data-account={a.id}
                          className="tg-acc"
                        >
                          <div className="gh-login" data-telegram="account-name">
                            {tgTitle(a)}
                          </div>
                          <p className="st-note" style={{ marginTop: 4 }}>
                            {a.me?.username ? '@' + a.me.username + ' · ' : ''}
                            {a.phone ? 'телефон ' + a.phone + ' · ' : ''}
                            {a.configured ? (a.connected ? 'на связи' : 'подключён') : 'вход не завершён'}
                            {a.isDefault ? ' · основной' : ''}
                          </p>
                          {tgRenaming === a.id ? (
                            <div className="st-row" style={{ marginTop: 8 }}>
                              <input
                                className="st-input"
                                data-telegram="rename-input"
                                placeholder="Название аккаунта (например Рабочий)"
                                value={tgLabelDraft}
                                onChange={(e) => setTgLabelDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') void tgRename(a.id);
                                }}
                              />
                              <button
                                className="st-btn"
                                data-telegram="rename-save"
                                disabled={tgBusy}
                                onClick={() => void tgRename(a.id)}
                              >
                                Сохранить
                              </button>
                              <button
                                className="st-btn ghost"
                                data-telegram="rename-cancel"
                                disabled={tgBusy}
                                onClick={() => {
                                  setTgRenaming('');
                                  setTgLabelDraft('');
                                }}
                              >
                                Отмена
                              </button>
                            </div>
                          ) : (
                            <div className="st-row" style={{ marginTop: 8 }}>
                              <button
                                className="st-btn ghost"
                                data-telegram="test"
                                disabled={tgBusy}
                                onClick={() => void tgTest(a.id)}
                              >
                                {tgBusy ? 'Проверяем…' : 'Проверить связь'}
                              </button>
                              {!a.isDefault ? (
                                <button
                                  className="st-btn ghost"
                                  data-telegram="make-default"
                                  disabled={tgBusy}
                                  onClick={() => void tgSetDefault(a.id)}
                                >
                                  Сделать основным
                                </button>
                              ) : null}
                              <button
                                className="st-btn ghost"
                                data-telegram="rename"
                                disabled={tgBusy}
                                onClick={() => {
                                  setTgRenaming(a.id);
                                  setTgLabelDraft(a.label || '');
                                }}
                              >
                                Переименовать
                              </button>
                              <button
                                className="st-btn ghost st-btn-danger"
                                data-telegram="logout"
                                disabled={tgBusy}
                                onClick={() => void tgLogout(a.id)}
                              >
                                Выйти
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                    {!tgAdd ? (
                      <div className="st-row" style={{ marginTop: 10 }}>
                        <button
                          className="st-btn"
                          data-telegram="add"
                          disabled={tgBusy}
                          onClick={() => {
                            setTgAdd(true);
                            setTgStep('creds');
                            setTgPending('');
                            setTgNote(null);
                          }}
                        >
                          Добавить ещё аккаунт
                        </button>
                      </div>
                    ) : null}
                  </section>
                ) : null}

                <section className="st-card" data-telegram="bots">
                  <div className="gh-login">Телеграм-боты</div>
                  <p className="st-note" style={{ marginTop: 6 }}>
                    Мини-чат умеет создавать ботов (через @BotFather) и пользоваться ими: сообщения, которые пишут боту,
                    приходят в ленту мини-чата, а агент отвечает от имени бота. Готового бота можно подключить по токену
                    от @BotFather → /mybots → API Token; токен хранится на личном сервере.
                  </p>
                  {tgBots.length ? (
                    <div style={{ marginTop: 10 }}>
                      {tgBots.map((b) => {
                        const uname = String(b.username ?? '');
                        const id = String(b.id ?? uname);
                        return (
                          <div key={id} className="tg-acc" data-telegram="bot" data-bot={id}>
                            <div className="gh-login" data-telegram="bot-name">
                              {uname ? '@' + uname : id}
                              {b.name ? ' — ' + String(b.name) : ''}
                            </div>
                            <p className="st-note" style={{ marginTop: 4 }}>
                              id {id}
                              {b.tokenHint ? ' · токен ' + String(b.tokenHint) : ''} · сообщения боту приходят в мини-чат
                            </p>
                            <div className="st-row" style={{ marginTop: 8 }}>
                              <button
                                className="st-btn ghost st-btn-danger"
                                data-telegram="bot-remove"
                                disabled={tgBusy}
                                onClick={() => void tgBotRemove(id)}
                              >
                                Отключить
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="st-note" style={{ marginTop: 8 }} data-telegram="bots-empty">
                      Ботов пока нет. Попроси мини-чат «создай бота» или подключи готового по токену ниже.
                    </p>
                  )}
                  <div className="st-row" style={{ marginTop: 10 }}>
                    <input
                      className="st-input"
                      data-telegram="bot-token"
                      type="password"
                      autoComplete="off"
                      placeholder="Токен бота: 123456789:AAH…"
                      value={tgBotToken}
                      onChange={(e) => setTgBotToken(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void tgBotAdd();
                      }}
                    />
                    <button
                      className="st-btn"
                      data-telegram="bot-add"
                      disabled={tgBusy || !tgBotToken.trim()}
                      onClick={() => void tgBotAdd()}
                    >
                      {tgBusy ? 'Проверяем…' : 'Подключить бота'}
                    </button>
                  </div>
                  {tgBotNote ? (
                    <p className={'st-note ' + (tgBotNote.ok ? 'gh-ok' : 'gh-err')} data-telegram="bot-note">
                      {tgBotNote.text}
                    </p>
                  ) : null}
                </section>

                {!tgAccounts().length || tgAdd ? (
                  <section className="st-card" data-telegram="setup">
                    {!tgAccounts().length ? (
                      <p className="st-note">
                        Вход в аккаунт Telegram на компьютере: агент получит доступ к твоим чатам — будет читать, искать и
                        отправлять сообщения от твоего имени. Аккаунтов можно подключить несколько.
                      </p>
                    ) : (
                      <p className="st-note">Новый аккаунт Telegram.</p>
                    )}
                    <p className="st-note" style={{ marginTop: 6 }} data-telegram="builtin-hint">
                      Вход через приложение Project Tor: api_id и api_hash уже встроены — нужен только номер телефона и
                      код из Telegram, либо войди по QR-коду из приложения Telegram. Свои api_id/api_hash (из{' '}
                      <a
                        className="st-link"
                        href="https://my.telegram.org/apps"
                        target="_blank"
                        rel="noreferrer"
                        data-telegram="api-link"
                      >
                        my.telegram.org → API development tools
                      </a>
                      ) можно указать ниже — они перекроют встроенные.
                    </p>
                    {tgStep === 'creds' ? (
                      <div data-telegram="form-creds">
                        <div className="st-row" style={{ marginTop: 8 }}>
                          <input
                            className="st-input"
                            data-telegram="label"
                            placeholder="Название аккаунта (например Рабочий) — необязательно"
                            value={tgForm.label}
                            onChange={(e) => setTgForm((f) => ({ ...f, label: e.target.value }))}
                          />
                        </div>
                        <div className="st-row" style={{ marginTop: 8 }}>
                          <input
                            className="st-input"
                            data-telegram="api-id"
                            placeholder="api_id (необязательно — встроен)"
                            value={tgForm.apiId}
                            onChange={(e) => setTgForm((f) => ({ ...f, apiId: e.target.value }))}
                          />
                          <input
                            className="st-input"
                            data-telegram="api-hash"
                            type="password"
                            autoComplete="off"
                            placeholder="api_hash (необязательно — встроен)"
                            value={tgForm.apiHash}
                            onChange={(e) => setTgForm((f) => ({ ...f, apiHash: e.target.value }))}
                          />
                        </div>
                        <div className="st-row" style={{ marginTop: 8 }}>
                          <input
                            className="st-input"
                            data-telegram="phone"
                            placeholder="Номер телефона: +375291112233"
                            value={tgForm.phone}
                            onChange={(e) => setTgForm((f) => ({ ...f, phone: e.target.value }))}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void tgStart();
                            }}
                          />
                        </div>
                        <div className="st-row" style={{ marginTop: 10 }}>
                          <button
                            className="st-btn"
                            data-telegram="send-code"
                            disabled={tgBusy || !tgForm.phone.trim()}
                            onClick={() => void tgStart()}
                          >
                            {tgBusy ? 'Отправляем код…' : 'Получить код в Telegram'}
                          </button>
                          <button
                            className="st-btn ghost"
                            data-telegram="qr-start"
                            disabled={tgBusy}
                            onClick={() => void tgQrStart()}
                          >
                            <Icon name="aim" size={16} />
                            Войти по QR
                          </button>
                          {tgAccounts().length ? (
                            <button
                              className="st-btn ghost"
                              data-telegram="add-cancel"
                              disabled={tgBusy}
                              onClick={() => {
                                setTgAdd(false);
                                setTgPending('');
                                setTgNote(null);
                                setTgForm({ apiId: '', apiHash: '', phone: '', code: '', password: '', label: '' });
                              }}
                            >
                              Отмена
                            </button>
                          ) : null}
                        </div>
                      </div>
                    ) : tgStep === 'qr' ? (
                      <div data-telegram="form-qr">
                        <p className="st-note" style={{ marginTop: 8 }}>
                          Открой Telegram на телефоне → <b>Настройки → Устройства → Сканировать QR</b> и наведи на код. Если у
                          аккаунта облачный пароль (2FA) — попросим его следующим шагом.
                        </p>
                        {tgQr?.url ? (
                          <div
                            data-telegram="qr-box"
                            style={{ marginTop: 10, display: 'inline-block', background: '#fff', padding: 10, borderRadius: 16 }}
                          >
                            <QrCode text={tgQr.url} size={200} />
                          </div>
                        ) : (
                          <p className="st-note" style={{ marginTop: 10 }}>
                            Готовим QR-код…
                          </p>
                        )}
                        {tgQr?.error ? (
                          <p className="st-note gh-err" style={{ marginTop: 8 }} data-telegram="qr-error">
                            {tgQr.error}
                          </p>
                        ) : null}
                        <div className="st-row" style={{ marginTop: 10 }}>
                          <button
                            className="st-btn ghost"
                            data-telegram="qr-cancel"
                            disabled={tgBusy}
                            onClick={() => void tgQrCancel()}
                          >
                            Отмена
                          </button>
                        </div>
                      </div>
                    ) : tgStep === 'code' ? (
                      <div data-telegram="form-code">
                        <p className="st-note" style={{ marginTop: 8 }}>
                          Telegram прислал код — он приходит в чат «Telegram» (или SMS). Код действует несколько минут.
                        </p>
                        <div className="st-row" style={{ marginTop: 8 }}>
                          <input
                            className="st-input"
                            data-telegram="code"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            placeholder="Код из Telegram"
                            value={tgForm.code}
                            onChange={(e) => setTgForm((f) => ({ ...f, code: e.target.value }))}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void tgCode();
                            }}
                          />
                          <button
                            className="st-btn"
                            data-telegram="submit-code"
                            disabled={tgBusy || !tgForm.code.trim()}
                            onClick={() => void tgCode()}
                          >
                            {tgBusy ? 'Проверяем…' : 'Войти'}
                          </button>
                        </div>
                        <div className="st-row" style={{ marginTop: 8 }}>
                          <button
                            className="st-btn ghost"
                            data-telegram="cancel-code"
                            disabled={tgBusy}
                            onClick={() => void tgCancelLogin()}
                          >
                            Назад
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div data-telegram="form-password">
                        <p className="st-note" style={{ marginTop: 8 }}>
                          {tgQr
                            ? 'Аккаунт с облачным паролем (2FA). Введи пароль Telegram — после подтверждения вход по QR завершится.'
                            : 'У аккаунта включён облачный пароль (2FA). Введи пароль Telegram — он проверится здесь же и никуда не сохраняется.'}
                        </p>
                        {tgQr?.hint ? (
                          <p className="st-note" style={{ marginTop: 4 }}>Подсказка: {tgQr.hint}</p>
                        ) : null}
                        {tgQr?.error ? (
                          <p className="st-note gh-err" style={{ marginTop: 4 }}>{tgQr.error}</p>
                        ) : null}
                        <div className="st-row" style={{ marginTop: 8 }}>
                          <input
                            className="st-input"
                            data-telegram="password"
                            type="password"
                            autoComplete="off"
                            placeholder="Облачный пароль Telegram"
                            value={tgForm.password}
                            onChange={(e) => setTgForm((f) => ({ ...f, password: e.target.value }))}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void tgPassword();
                            }}
                          />
                          <button
                            className="st-btn"
                            data-telegram="submit-password"
                            disabled={tgBusy || !tgForm.password}
                            onClick={() => void tgPassword()}
                          >
                            {tgBusy ? 'Проверяем…' : 'Войти'}
                          </button>
                        </div>
                        <div className="st-row" style={{ marginTop: 8 }}>
                          <button
                            className="st-btn ghost"
                            data-telegram="cancel-password"
                            disabled={tgBusy}
                            onClick={() => void tgCancelLogin()}
                          >
                            Назад
                          </button>
                        </div>
                      </div>
                    )}
                    {tgNote ? (
                      <p className={'st-note ' + (tgNote.ok ? 'gh-ok' : 'gh-err')} data-telegram="note">
                        {tgNote.text}
                      </p>
                    ) : null}
                    <p className="st-note" style={{ marginTop: 10 }}>
                      Сессия (не пароль) сохраняется на твоём личном сервере в data/telegram.json с правами 0600 — как вход
                      в приложении Telegram. Выйти можно кнопкой «Выйти» у аккаунта.
                    </p>
                  </section>
                ) : null}

                {tgAccounts().length ? (
                  <section className="st-card" style={{ marginTop: 10 }}>
                    <p className="st-note">
                      У каждого аккаунта своя сессия, свой api_id и свой номер. Один из них — основной: с ним агент и
                      мини-чат работают, если аккаунт не указан явно.
                    </p>
                  </section>
                ) : null}
              </>
            )}
          </div>
        ) : null}

        {page === 'github' ? (
          <div data-github="page">
            {gh.state === 'loading' ? (
              <section className="st-card">
                <p className="st-note">Проверяем подключение к GitHub…</p>
              </section>
            ) : gh.state === 'off' ? (
              <section className="st-card" data-github="offline">
                <p className="st-note">Не удалось проверить GitHub: {gh.error || 'сервер не ответил'}.</p>
                <div className="st-row" style={{ marginTop: 10 }}>
                  <button className="st-btn ghost" data-github="reload" onClick={() => void loadGithub(false)}>
                    Проверить снова
                  </button>
                </div>
              </section>
            ) : gh.st?.configured ? (
              <section className="st-card" data-github="connected">
                <div className="gh-profile">
                  {gh.st.avatarUrl ? <img className="gh-avatar" src={gh.st.avatarUrl} alt="" /> : null}
                  <div>
                    <div className="gh-login" data-github="login">
                      @{gh.st.login}
                    </div>
                    {gh.st.name ? <div className="st-note">{gh.st.name}</div> : null}
                  </div>
                </div>
                <p className="st-note" style={{ marginTop: 10 }} data-github="source">
                  Источник:{' '}
                  {gh.st.source === 'server'
                    ? 'сохранённый токен'
                    : gh.st.source === 'gh'
                      ? 'GitHub CLI (gh auth token)'
                      : gh.st.source === 'env'
                        ? 'переменная окружения GITHUB_TOKEN'
                        : 'токен в этом браузере'}
                  {gh.st.publicRepos ? ' · публичных репозиториев: ' + gh.st.publicRepos : ''}
                  {gh.st.scopes && gh.st.scopes.length ? ' · права: ' + gh.st.scopes.join(', ') : ''}
                </p>
                <p className="st-note" style={{ marginTop: 6 }}>
                  Агент и мини-чат могут смотреть репозитории, issues и pull request, создавать их и комментировать, читать и
                  коммитить файлы, искать по GitHub и проверять уведомления. Найденные баги самого Project Tor агент заводит в
                  github.com/TimesNuRoman/project-tor/issues (инструмент bugreport). Токен хранится{' '}
                  {gh.st.local ? 'в этом браузере' : 'на твоём сервере'} и не попадает в запросы к ИИ.
                </p>
                {ghNote ? (
                  <p className={'st-note ' + (ghNote.ok ? 'gh-ok' : 'gh-err')} data-github="note">
                    {ghNote.text}
                  </p>
                ) : null}
                <div className="st-row" style={{ marginTop: 12 }}>
                  <button className="st-btn ghost" data-github="refresh" disabled={ghBusy} onClick={() => void refreshGithub()}>
                    {ghBusy ? 'Проверяем…' : 'Проверить связь'}
                  </button>
                  {gh.st.savedToken || gh.st.local ? (
                    <button
                      className="st-btn ghost st-btn-danger"
                      data-github="disconnect"
                      disabled={ghBusy}
                      onClick={() => void disconnectGithub()}
                    >
                      Отключить
                    </button>
                  ) : null}
                </div>
              </section>
            ) : (
              <section className="st-card" data-github="setup">
                <p className="st-note">
                  GitHub не подключён. Подключи аккаунт — и агент сможет работать с твоими репозиториями: смотреть issues и
                  pull request, создавать их, читать и коммитить файлы, искать по GitHub и проверять уведомления.
                </p>
                {gh.st?.invalid ? (
                  <p className="st-note gh-err" data-github="invalid">
                    Сохранённый токен не принят: {gh.st.error || 'проверь его и подключи заново'}
                  </p>
                ) : null}
                <ol className="st-steps">
                  <li>
                    Открой{' '}
                    <a className="st-link" href={GH_TOKEN_URL} target="_blank" rel="noreferrer" data-github="token-link">
                      создание токена на GitHub
                    </a>{' '}
                    (права repo, read:user, notifications, read:org, gist уже отмечены) и нажми «Generate token».
                  </li>
                  <li>Скопируй токен (начинается на ghp_ или github_pat_) и вставь сюда:</li>
                </ol>
                <div className="st-row" style={{ marginTop: 8 }}>
                  <input
                    className="st-input"
                    data-github="token"
                    type="password"
                    autoComplete="off"
                    placeholder="ghp_… или github_pat_…"
                    value={ghToken}
                    onChange={(e) => setGhToken(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void connectGithub();
                    }}
                  />
                </div>
                <div className="st-row" style={{ marginTop: 10 }}>
                  <button
                    className="st-btn"
                    data-github="connect"
                    disabled={ghBusy || !ghToken.trim()}
                    onClick={() => void connectGithub()}
                  >
                    {ghBusy ? 'Проверяем токен…' : 'Подключить GitHub'}
                  </button>
                  {gh.st?.deviceFlow ? (
                    <button className="st-btn ghost" data-github="device" disabled={ghBusy} onClick={() => void startDevice()}>
                      Войти по коду GitHub
                    </button>
                  ) : null}
                  <button className="st-btn ghost" data-github="refresh" disabled={ghBusy} onClick={() => void refreshGithub()}>
                    Проверить снова
                  </button>
                </div>
                <div className="st-cf-oauth" data-github="oauth" style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--line)' }}>
                  <div className="st-row-between">
                    <span className="st-label">Или войти через GitHub (OAuth)</span>
                    <span className={'st-badge' + (gh.st?.oauthClientId ? ' is-on' : '')} data-github="oauth-badge">
                      {gh.st?.oauthClientId ? 'OAuth настроен' : 'не настроен'}
                    </span>
                  </div>
                  <p className="st-note">
                    Один раз создай OAuth App: GitHub → Settings → Developer settings → OAuth Apps → New OAuth App.
                    Authorization callback URL — <code>{gh.st?.oauthCallback || 'http://localhost:8977/oauth/github/callback'}</code>.
                    Вставь Client ID и Client Secret — дальше вход одной кнопкой, токен сохранится на сервере.
                  </p>
                  <div className="st-row">
                    <input
                      className="st-input"
                      data-github="oauth-client"
                      placeholder="Client ID OAuth-приложения"
                      value={ghClientId}
                      spellCheck={false}
                      autoCapitalize="none"
                      onChange={(e) => {
                        setGhClientId(e.target.value);
                        setGhOauthNote(null);
                      }}
                    />
                    <input
                      className="st-input"
                      data-github="oauth-secret"
                      type="password"
                      autoComplete="off"
                      placeholder={gh.st?.oauthSecretSet ? 'Client Secret (сохранён)' : 'Client Secret'}
                      value={ghClientSecret}
                      onChange={(e) => {
                        setGhClientSecret(e.target.value);
                        setGhOauthNote(null);
                      }}
                    />
                  </div>
                  <div className="st-row" style={{ marginTop: 8 }}>
                    <button
                      className="st-btn"
                      data-github="oauth-start"
                      disabled={ghOauthBusy || !ghClientId.trim()}
                      onClick={() => void startGithubOauth()}
                    >
                      <Icon name={ghOauthBusy ? 'clock' : 'link'} size={16} />
                      {ghOauthBusy ? 'Ждём подтверждение…' : 'Войти через GitHub'}
                    </button>
                  </div>
                  {ghOauthNote ? (
                    <p className={'st-note ' + (ghOauthNote.ok ? 'gh-ok' : 'gh-err')} data-github="oauth-note">
                      {ghOauthNote.text}
                    </p>
                  ) : null}
                </div>
                {ghDevice ? (
                  <div data-github="device-info" style={{ marginTop: 12 }}>
                    <p className="st-note">
                      Введи этот код на странице{' '}
                      <a className="st-link" href={ghDevice.verificationUri} target="_blank" rel="noreferrer">
                        {ghDevice.verificationUri.replace(/^https?:\/\//, '')}
                      </a>
                      :
                    </p>
                    <div className="gh-code" data-github="code">
                      {ghDevice.userCode}
                    </div>
                    <p className="st-note">
                      Ждём подтверждения… Код действует до{' '}
                      {new Date(ghDevice.expiresAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}.
                    </p>
                  </div>
                ) : null}
                {ghNote ? (
                  <p className={'st-note ' + (ghNote.ok ? 'gh-ok' : 'gh-err')} data-github="note">
                    {ghNote.text}
                  </p>
                ) : null}
                <p className="st-note" style={{ marginTop: 10 }}>
                  Токен хранится{' '}
                  {gh.st?.local ? 'только в этом браузере' : 'на твоём личном сервере (data/github.json, права 0600)'} и не
                  попадает в запросы к ИИ. Если на компьютере уже выполнен вход через GitHub CLI (gh auth login), он
                  подхватится сам.
                </p>
              </section>
            )}
          </div>
        ) : null}
        {page === 'yandex' ? (
          <div data-yandex="page">
            {yy.state === 'loading' ? (
              <section className="st-card">
                <p className="st-note">Проверяем подключение Яндекса…</p>
              </section>
            ) : yy.state === 'off' ? (
              <section className="st-card" data-yandex="offline">
                <p className="st-note">
                  Яндекс настраивается на личном сервере Project Tor. Сервер сейчас не отвечает
                  {yy.error ? ': ' + yy.error : ''}. Открой приложение на компьютере и проверь снова.
                </p>
                <div className="st-row" style={{ marginTop: 10 }}>
                  <button className="st-btn ghost" data-yandex="reload" onClick={() => void loadYandex()}>
                    Проверить снова
                  </button>
                </div>
              </section>
            ) : (
              <>
                {yy.st?.connected ? (
                  <section className="st-card" data-yandex="connected">
                    <div className="st-row-between">
                      <span className="st-row" style={{ gap: 12, minWidth: 0 }}>
                        {yy.st.picture ? <img className="gh-avatar" src={yy.st.picture} alt="" /> : null}
                        <span style={{ minWidth: 0 }}>
                          <span className="gh-login" data-yandex="email" style={{ display: 'block' }}>
                            {yy.st.email || yy.st.login || 'Яндекс'}
                          </span>
                          <span className="st-note" style={{ display: 'block' }}>
                            Почта · Диск · Поиск · Вебмастер · Метрика
                          </span>
                        </span>
                      </span>
                      <span className="st-badge is-on" data-yandex="status">
                        подключён
                      </span>
                    </div>
                    <div className="st-row" style={{ marginTop: 12 }}>
                      <button className="st-btn ghost" data-yandex="reload" onClick={() => void loadYandex()}>
                        Проверить снова
                      </button>
                      <button
                        className="st-btn ghost st-btn-danger"
                        data-yandex="disconnect"
                        onClick={() => void disconnectYandex()}
                      >
                        Отключить Яндекс
                      </button>
                    </div>
                  </section>
                ) : (
                  <section className="st-card" data-yandex="disconnected">
                    <div className="st-row-between">
                      <span className="st-label">Вход через Яндекс</span>
                      <span className={'st-badge' + (yy.st?.clientId ? ' is-on' : '')} data-yandex="oauth-badge">
                        {yy.st?.clientId ? 'OAuth настроен' : 'не настроен'}
                      </span>
                    </div>
                    <p className="st-note">
                      Создай приложение в{' '}
                      <a className="st-link" href="https://oauth.yandex.ru/client/new" target="_blank" rel="noreferrer">
                        oauth.yandex.ru → Мои приложения
                      </a>{' '}
                      (тип «Веб-сервисы») и добавь Redirect URI{' '}
                      <b>{yy.st?.oauthCallback || 'http://localhost:8979/oauth/yandex/callback'}</b>. Отметь доступы: Почта
                      (IMAP и SMTP), Яндекс Диск (чтение и запись), Вебмастер (проверка и статистика), Метрика, логин и email.
                    </p>
                    <div className="st-row" style={{ marginTop: 10 }}>
                      <input
                        className="st-input"
                        data-yandex="client-id"
                        placeholder="Client ID приложения Яндекса"
                        value={yyClientId}
                        onChange={(e) => setYyClientId(e.target.value)}
                      />
                    </div>
                    <div className="st-row" style={{ marginTop: 8 }}>
                      <input
                        className="st-input"
                        type="password"
                        data-yandex="client-secret"
                        placeholder={yy.st?.clientSecretSet ? 'Client Secret сохранён — введи новый, чтобы сменить' : 'Client Secret'}
                        value={yyClientSecret}
                        onChange={(e) => setYyClientSecret(e.target.value)}
                      />
                    </div>
                    <div className="st-row" style={{ marginTop: 10 }}>
                      <button className="st-btn" data-yandex="start" disabled={yyOauthBusy} onClick={() => void startYandexOauth()}>
                        {yyOauthBusy ? 'Ждём подтверждение…' : 'Войти через Яндекс'}
                      </button>
                    </div>
                  </section>
                )}

                <section className="st-card" data-yandex="search">
                  <div className="st-row-between">
                    <span className="st-label">Яндекс Поиск, Почта и ключи</span>
                    <span className={'st-badge' + (yy.st?.searchReady ? ' is-on' : '')} data-yandex="search-badge">
                      {yy.st?.searchReady ? 'поиск готов' : 'поиск не настроен'}
                    </span>
                  </div>
                  <p className="st-note">
                    Для Поиска нужен API-ключ сервисного аккаунта Yandex Cloud (Search API v2) и folderId каталога. Без них
                    поиск агента работает через обычный веб-поиск. Пароль приложения для Почты нужен только если вход по IMAP
                    через OAuth не подходит (Яндекс ID → Безопасность → Пароли приложений, доступ «Почта»).
                  </p>
                  <div className="st-row" style={{ marginTop: 10 }}>
                    <input
                      className="st-input"
                      type="password"
                      data-yandex="search-key"
                      placeholder={yy.st?.searchKeySet ? 'API-ключ сохранён — введи новый, чтобы сменить' : 'API-ключ Yandex Search API'}
                      value={yySearchKey}
                      onChange={(e) => setYySearchKey(e.target.value)}
                    />
                  </div>
                  <div className="st-row" style={{ marginTop: 8 }}>
                    <input
                      className="st-input"
                      data-yandex="search-folder"
                      placeholder={yy.st?.searchFolderSet ? 'folderId сохранён — введи новый, чтобы сменить' : 'folderId каталога Yandex Cloud'}
                      value={yyFolderId}
                      onChange={(e) => setYyFolderId(e.target.value)}
                    />
                  </div>
                  <div className="st-row" style={{ marginTop: 8 }}>
                    <input
                      className="st-input"
                      type="password"
                      data-yandex="mail-pass"
                      placeholder="Пароль приложения для Почты (необязательно)"
                      value={yyMailPass}
                      onChange={(e) => setYyMailPass(e.target.value)}
                    />
                  </div>
                  <div className="st-row" style={{ marginTop: 10 }}>
                    <button className="st-btn" data-yandex="save-config" disabled={yyCfgBusy} onClick={() => void saveYandexConfig()}>
                      {yyCfgBusy ? 'Сохраняем…' : 'Сохранить настройки'}
                    </button>
                  </div>
                </section>

                {yyNote ? (
                  <p className={'st-note ' + (yyNote.ok ? 'gh-ok' : 'gh-err')} data-yandex="note">
                    {yyNote.text}
                  </p>
                ) : null}

                <section className="st-card">
                  <div className="st-label">Что умеет агент</div>
                  <p className="st-note" style={{ marginTop: 8 }}>
                    Почта: искать письма, читать и отправлять их, смотреть папки. Яндекс Диск: список файлов, поиск, чтение
                    текстов, загрузка и создание папок. Яндекс Поиск: выдача со ссылками и сниппетами. SEO: сайты, сводка и
                    популярные запросы Вебмастера, история индексации, счётчики и отчёты Метрики.
                  </p>
                </section>
              </>
            )}
          </div>
        ) : null}

        {page === 'google' ? (
          <div data-google="page">
            {gg.state === 'loading' ? (
              <section className="st-card">
                <p className="st-note">Проверяем подключение Google…</p>
              </section>
            ) : gg.state === 'off' ? (
              <section className="st-card" data-google="offline">
                <p className="st-note">
                  Google настраивается на личном сервере Project Tor. Сервер сейчас не отвечает
                  {gg.error ? ': ' + gg.error : ''}. Открой приложение на компьютере и проверь снова.
                </p>
                <div className="st-row" style={{ marginTop: 10 }}>
                  <button className="st-btn ghost" data-google="reload" onClick={() => void loadGoogle()}>
                    Проверить снова
                  </button>
                </div>
              </section>
            ) : (
              <>
                {gg.st?.connected ? (
                  <section className="st-card" data-google="connected">
                    <div className="st-row-between">
                      <span className="st-row" style={{ gap: 12, minWidth: 0 }}>
                        {gg.st.picture ? <img className="gh-avatar" src={gg.st.picture} alt="" /> : null}
                        <span style={{ minWidth: 0 }}>
                          <span className="gh-login" data-google="email" style={{ display: 'block' }}>
                            {gg.st.email || gg.st.name || 'Google'}
                          </span>
                          <span className="st-note" style={{ display: 'block' }}>
                            Gmail · Google Drive · Поиск · Search Console · Analytics
                          </span>
                        </span>
                      </span>
                      <span className="st-badge is-on" data-google="status">
                        подключён
                      </span>
                    </div>
                    <div className="st-row" style={{ marginTop: 12 }}>
                      <button className="st-btn ghost" data-google="reload" onClick={() => void loadGoogle()}>
                        Проверить снова
                      </button>
                      <button
                        className="st-btn ghost st-btn-danger"
                        data-google="disconnect"
                        onClick={() => void disconnectGoogle()}
                      >
                        Отключить Google
                      </button>
                    </div>
                  </section>
                ) : (
                  <section className="st-card" data-google="disconnected">
                    <div className="st-row-between">
                      <span className="st-label">Вход через Google</span>
                      <span className={'st-badge' + (gg.st?.clientId ? ' is-on' : '')} data-google="oauth-badge">
                        {gg.st?.clientId ? 'OAuth настроен' : 'не настроен'}
                      </span>
                    </div>
                    <p className="st-note">
                      Создай OAuth-клиент типа <b>Web application</b> в Google Cloud Console → Credentials и добавь
                      Authorized redirect URI <b>{gg.st?.oauthCallback || 'http://localhost:8978/oauth/google/callback'}</b>.
                      В том же проекте включи API: Gmail API, Google Drive API, Google Search Console API, Analytics Data API,
                      Analytics Admin API, PageSpeed Insights API и Custom Search API.
                    </p>
                    <div className="st-row" style={{ marginTop: 10 }}>
                      <input
                        className="st-input"
                        data-google="client-id"
                        placeholder="Client ID (…apps.googleusercontent.com)"
                        value={ggClientId}
                        onChange={(e) => setGgClientId(e.target.value)}
                      />
                    </div>
                    <div className="st-row" style={{ marginTop: 8 }}>
                      <input
                        className="st-input"
                        type="password"
                        data-google="client-secret"
                        placeholder={gg.st?.clientSecretSet ? 'Client Secret сохранён — введи новый, чтобы сменить' : 'Client Secret'}
                        value={ggClientSecret}
                        onChange={(e) => setGgClientSecret(e.target.value)}
                      />
                    </div>
                    <div className="st-row" style={{ marginTop: 10 }}>
                      <button className="st-btn" data-google="start" disabled={ggOauthBusy} onClick={() => void startGoogleOauth()}>
                        {ggOauthBusy ? 'Ждём подтверждение…' : 'Войти через Google'}
                      </button>
                    </div>
                  </section>
                )}

                <section className="st-card" data-google="search">
                  <div className="st-row-between">
                    <span className="st-label">Google Поиск и PageSpeed</span>
                    <span className={'st-badge' + (gg.st?.searchReady ? ' is-on' : '')} data-google="search-badge">
                      {gg.st?.searchReady ? 'готов' : 'не настроен'}
                    </span>
                  </div>
                  <p className="st-note">
                    Для Google Поиска (Custom Search JSON API) нужны API-ключ и ID поисковой системы (cx) из{' '}
                    <a className="st-link" href="https://programmablesearchengine.google.com/" target="_blank" rel="noreferrer">
                      Programmable Search Engine
                    </a>
                    . Этот же API-ключ используется для PageSpeed Insights. Если ключа нет, поиск агента работает
                    через обычный веб-поиск.
                  </p>
                  <div className="st-row" style={{ marginTop: 10 }}>
                    <input
                      className="st-input"
                      type="password"
                      data-google="api-key"
                      placeholder={gg.st?.searchKeySet ? 'API-ключ сохранён — введи новый, чтобы сменить' : 'API-ключ Google'}
                      value={ggApiKey}
                      onChange={(e) => setGgApiKey(e.target.value)}
                    />
                  </div>
                  <div className="st-row" style={{ marginTop: 8 }}>
                    <input
                      className="st-input"
                      data-google="search-cx"
                      placeholder={gg.st?.searchCxSet ? 'CX сохранён — введи новый, чтобы сменить' : 'CX поисковой системы (Programmable Search Engine ID)'}
                      value={ggCx}
                      onChange={(e) => setGgCx(e.target.value)}
                    />
                  </div>
                  <div className="st-row" style={{ marginTop: 10 }}>
                    <button className="st-btn" data-google="save-search" disabled={ggCfgBusy} onClick={() => void saveGoogleSearch()}>
                      {ggCfgBusy ? 'Сохраняем…' : 'Сохранить ключи'}
                    </button>
                  </div>
                </section>

                {ggNote ? (
                  <p className={'st-note ' + (ggNote.ok ? 'gh-ok' : 'gh-err')} data-google="note">
                    {ggNote.text}
                  </p>
                ) : null}

                <section className="st-card">
                  <div className="st-label">Что умеет агент</div>
                  <p className="st-note" style={{ marginTop: 8 }}>
                    Gmail: искать письма запросами Gmail, читать письмо целиком, отправлять письма и смотреть ярлыки.
                    Google Drive: искать файлы, читать документы, таблицы и текстовые файлы, загружать файлы и создавать папки.
                    Google Поиск: выдача со ссылками и сниппетами. SEO: сайты и запросы Search Console, проверка индексации URL,
                    свойства и отчёты Analytics 4, аудит скорости и SEO через PageSpeed Insights.
                  </p>
                </section>
              </>
            )}
          </div>
        ) : null}

        {page === 'drive' ? (
          <div data-drive="page">
            {drv.state === 'loading' ? (
              <section className="st-card">
                <p className="st-note">Проверяем облачный диск…</p>
              </section>
            ) : drv.state === 'off' ? (
              <section className="st-card" data-drive="offline">
                <p className="st-note">
                  Облачный диск настраивается на личном сервере Project Tor. Сервер сейчас не отвечает
                  {drv.error ? ': ' + drv.error : ''}. Открой приложение на компьютере и проверь снова.
                </p>
                <div className="st-row" style={{ marginTop: 10 }}>
                  <button
                    className="st-btn ghost"
                    data-drive="reload"
                    onClick={() => {
                      void (async () => {
                        try {
                          const st = await driveStatus();
                          setDrv({ state: 'ready', st });
                          if (st.configured) void openDrivePath('/');
                        } catch (err) {
                          setDrv({ state: 'off', error: (err as Error)?.message ?? 'сервер не ответил' });
                        }
                      })();
                    }}
                  >
                    Проверить снова
                  </button>
                </div>
              </section>
            ) : drv.st?.configured && !drvEdit ? (
              <>
                <section className="st-card" data-drive="connected">
                  <div className="st-row-between">
                    <span className="gh-login" data-drive="account">
                      {drv.st.account || drv.st.providerLabel}
                    </span>
                    <span className="st-badge is-on" data-drive="provider">
                      {drv.st.providerLabel}
                    </span>
                  </div>
                  <p className="st-note" style={{ marginTop: 8 }} data-drive="usage">
                    {drv.st.used !== undefined
                      ? 'Занято ' + humanSize(drv.st.used) + (drv.st.total ? ' из ' + humanSize(drv.st.total) : '')
                      : 'Хранилище без сведений о занятом месте'}
                  </p>
                  <p className="st-note" style={{ marginTop: 6 }}>
                    Агент и мини-чат умеют: смотреть файлы и папки, скачивать и читать, загружать, создавать папки,
                    удалять и перемещать. Доступы хранятся на твоём личном сервере (data/drive.json, права 0600) и не
                    попадают в запросы к ИИ.
                  </p>
                  <div className="st-row" style={{ marginTop: 12 }}>
                    <button className="st-btn ghost" data-drive="test" disabled={drvBusy} onClick={() => void drvTest()}>
                      {drvBusy ? 'Проверяем…' : 'Проверить подключение'}
                    </button>
                    <button
                      className="st-btn ghost"
                      data-drive="edit"
                      disabled={drvBusy}
                      onClick={() => {
                        setDrvProv((drv.st?.provider || 'yandex') as DriveProviderId);
                        setDrvForm({});
                        setDrvEdit(true);
                        setDrvNote(null);
                      }}
                    >
                      Сменить диск
                    </button>
                    <button
                      className="st-btn ghost st-btn-danger"
                      data-drive="reset"
                      disabled={drvBusy}
                      onClick={() => void drvReset()}
                    >
                      Отключить
                    </button>
                  </div>
                  {drvNote ? (
                    <p className={'st-note ' + (drvNote.ok ? 'gh-ok' : 'gh-err')} data-drive="note">
                      {drvNote.text}
                    </p>
                  ) : null}
                </section>

                <section className="st-card" data-drive="browser">
                  <div className="st-row-between">
                    <span className="st-label">Файлы на диске</span>
                    <span className="st-badge" data-drive="count">
                      {drvEntries.length}
                    </span>
                  </div>
                  <div className="st-row" style={{ marginTop: 8 }}>
                    <span className="st-note" data-drive="path" style={{ marginRight: 'auto' }}>
                      {drvPath}
                    </span>
                    <button
                      className="st-btn ghost cl-mini"
                      data-drive="up"
                      title="На уровень выше"
                      disabled={drvListBusy || drvPath === '/'}
                      onClick={() => {
                        const p = drvPath.split('/').filter(Boolean).slice(0, -1).join('/');
                        void openDrivePath('/' + p);
                      }}
                    >
                      <Icon name="arrowLeft" size={14} />
                    </button>
                    <button
                      className="st-btn ghost cl-mini"
                      data-drive="refresh"
                      title="Обновить список"
                      disabled={drvListBusy}
                      onClick={() => void openDrivePath(drvPath)}
                    >
                      <Icon name="check" size={14} />
                    </button>
                    <button
                      className="st-btn ghost cl-mini"
                      data-drive="mkdir-open"
                      title="Новая папка"
                      disabled={drvListBusy}
                      onClick={() => {
                        setDrvMkOpen((v) => !v);
                        setDrvMkName('');
                      }}
                    >
                      <Icon name="plus" size={14} />
                    </button>
                    <button
                      className="st-btn ghost cl-mini"
                      data-drive="upload"
                      title="Загрузить файл"
                      disabled={drvListBusy}
                      onClick={() => drvFileRef.current?.click()}
                    >
                      <Icon name="upload" size={14} />
                    </button>
                    <input
                      ref={drvFileRef}
                      type="file"
                      data-drive="file"
                      style={{ display: 'none' }}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) void drvUploadFile(f);
                      }}
                    />
                  </div>
                  {drvMkOpen ? (
                    <div className="st-row" style={{ marginTop: 8 }} data-drive="mkdir-form">
                      <input
                        className="st-input"
                        data-drive="mkdir-name"
                        type="text"
                        placeholder="Имя новой папки"
                        value={drvMkName}
                        onChange={(e) => setDrvMkName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void drvMkdir();
                        }}
                      />
                      <button
                        className="st-btn"
                        data-drive="mkdir"
                        disabled={drvListBusy || !drvMkName.trim()}
                        onClick={() => void drvMkdir()}
                      >
                        Создать
                      </button>
                    </div>
                  ) : null}
                  {drvNote ? (
                    <p className={'st-note ' + (drvNote.ok ? 'gh-ok' : 'gh-err')} data-drive="note">
                      {drvNote.text}
                    </p>
                  ) : null}
                  {drvListBusy ? (
                    <p className="st-note">Загружаем список…</p>
                  ) : drvEntries.length ? (
                    <div className="cl-list" data-drive="list">
                      {drvEntries.map((e) => (
                        <div key={e.path} className="cl-file" data-drive-row={e.path} data-drive-dir={e.dir ? '1' : '0'}>
                          <span className="cl-file-ic">
                            <Icon name={e.dir ? 'folder' : 'file'} size={16} />
                          </span>
                          <span className="cl-file-text">
                            {e.dir ? (
                              <button className="cl-file-name drv-open" data-drive-open onClick={() => void openDrivePath(e.path)}>
                                {e.name}
                              </button>
                            ) : (
                              <span className="cl-file-name">{e.name}</span>
                            )}
                            <span className="cl-file-meta">
                              {e.dir ? 'папка' : humanSize(e.size)}
                              {e.modified ? ' · ' + new Date(e.modified).toLocaleDateString('ru-RU') : ''}
                            </span>
                          </span>
                          {!e.dir ? (
                            <button
                              className="st-btn ghost cl-mini"
                              data-drive-dl
                              title="Скачать"
                              onClick={() => void drvDownload(e)}
                            >
                              <Icon name="download" size={14} />
                            </button>
                          ) : null}
                          <button
                            className={'st-btn ghost cl-mini' + (drvPendingDel === e.path ? ' is-arm' : '')}
                            data-drive-del
                            disabled={drvListBusy}
                            title={drvPendingDel === e.path ? 'Нажми ещё раз — удалится с диска' : 'Удалить'}
                            onClick={() => {
                              if (drvPendingDel === e.path) void drvDelete(e);
                              else setDrvPendingDel(e.path);
                            }}
                          >
                            <Icon name="trash" size={14} />
                            {drvPendingDel === e.path ? 'Точно?' : ''}
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="st-note" data-drive="empty">
                      Папка пустая. Загрузи файл кнопкой со стрелкой вверх или создай папку.
                    </p>
                  )}
                </section>
              </>
            ) : (
              <section className="st-card" data-drive="setup">
                <p className="st-note">
                  Облачный диск не подключён. Выбери сервис и вставь доступы — после этого можно смотреть, скачивать,
                  загружать и удалять файлы на своём диске, а агент сможет делать то же самое.
                </p>
                {DRIVE_PROVIDERS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="st-toggle"
                    role="radio"
                    data-drive-provider={p.id}
                    aria-checked={drvProv === p.id}
                    onClick={() => {
                      setDrvProv(p.id);
                      setDrvForm({});
                      setDrvNote(null);
                    }}
                  >
                    <span className="st-toggle-text">
                      <span className="st-toggle-title">{p.title}</span>
                      <span className="st-toggle-sub">{p.sub}</span>
                    </span>
                    <span className="st-toggle-knob" />
                  </button>
                ))}
                {(() => {
                  const meta = DRIVE_PROVIDERS.find((p) => p.id === drvProv) ?? DRIVE_PROVIDERS[0];
                  return (
                    <div data-drive="form" key={meta.id} style={{ marginTop: 10 }}>
                      <p className="st-note">
                        {meta.help}
                        {meta.helpUrl ? (
                          <>
                            {' '}
                            <a className="st-link" href={meta.helpUrl} target="_blank" rel="noreferrer" data-drive="help">
                              {meta.helpLabel ?? 'Открыть'}
                            </a>
                          </>
                        ) : null}
                      </p>
                      {meta.fields.map((f) => (
                        <div className="st-row" style={{ marginTop: 8 }} key={f.key}>
                          <input
                            className="st-input"
                            data-drive-field={f.key}
                            type={f.secret ? 'password' : 'text'}
                            autoComplete="off"
                            placeholder={f.placeholder || f.label}
                            value={drvForm[f.key] ?? ''}
                            onChange={(e) => setDrvForm((s) => ({ ...s, [f.key]: e.target.value }))}
                          />
                        </div>
                      ))}
                      {meta.fields
                        .filter((f) => f.hint)
                        .map((f) => (
                          <p className="st-note" key={'h-' + f.key}>
                            {f.hint}
                          </p>
                        ))}
                      <div className="st-row" style={{ marginTop: 10 }}>
                        <button className="st-btn" data-drive="connect" disabled={drvBusy} onClick={() => void drvConnect()}>
                          {drvBusy ? 'Проверяем доступ…' : 'Подключить ' + meta.title}
                        </button>
                        {drv.st?.configured ? (
                          <button
                            className="st-btn ghost"
                            data-drive="cancel-edit"
                            disabled={drvBusy}
                            onClick={() => {
                              setDrvEdit(false);
                              setDrvNote(null);
                            }}
                          >
                            Отмена
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })()}
                {drvNote ? (
                  <p className={'st-note ' + (drvNote.ok ? 'gh-ok' : 'gh-err')} data-drive="note">
                    {drvNote.text}
                  </p>
                ) : null}
                <p className="st-note" style={{ marginTop: 10 }}>
                  Доступы хранятся только на твоём личном сервере (data/drive.json, права 0600) и не попадают в запросы
                  к ИИ.
                </p>
              </section>
            )}
          </div>
        ) : null}

        {page === 'threads' ? <ThreadsPanel onSummary={setThSummary} /> : null}

        {page === 'instagram' ? <IgPanel onSummary={setIgSummary} /> : null}

        {page === 'cloud' ? (
          <div data-cloud="page">
            {!cloud.serverEnabled ? (
              <section className="st-card">
                <p className="st-note">
                  Облако — это твой сервер Project Tor. Подключи его адрес и войди в аккаунт, чтобы файлы хранилища
                  (экспорт, загрузки, вложения) уходили в облако и были доступны на других устройствах.
                </p>
                <div className="st-row">
                  <input
                    className="st-input"
                    data-cloud="server"
                    type="text"
                    placeholder="https://panel.example.com"
                    value={serverUrl}
                    onChange={(e) => setServerUrl(e.target.value)}
                  />
                  <button
                    className="st-btn"
                    data-cloud="connect"
                    disabled={!serverUrl.trim()}
                    onClick={() => {
                      cloud.setServer(serverUrl.trim());
                      setNote('Сервер подключён');
                    }}
                  >
                    <Icon name="check" size={16} />
                    Подключить
                  </button>
                </div>
                <p className="st-note">Адрес личного сервера с компьютера — в «Настройки → Приложение → Доступ с телефона».</p>
              </section>
            ) : null}

            {cloud.serverEnabled && !cloud.user ? (
              <section className="st-card" data-cloud="auth">
                <div className="st-row">
                  <input
                    className="st-input"
                    data-cloud="email"
                    type="email"
                    placeholder="Почта"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                  <input
                    className="st-input"
                    data-cloud="password"
                    type="password"
                    placeholder="Пароль"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>
                <div className="st-row">
                  <button
                    className="st-btn block"
                    data-cloud="login"
                    disabled={cloud.busy || !email || !password}
                    onClick={() => {
                      const em = email;
                      const pw = password;
                      setEmail('');
                      setPassword('');
                      void cloud
                        .login(em, pw)
                        .then(() => {
                          setNote('Вход выполнен — файлы можно синхронизировать');
                          void filesSync.refresh();
                        })
                        .catch(() => undefined);
                    }}
                  >
                    Войти
                  </button>
                  <button
                    className="st-btn ghost block"
                    data-cloud="register"
                    disabled={cloud.busy || !email || !password}
                    onClick={() => {
                      const em = email;
                      const pw = password;
                      setEmail('');
                      setPassword('');
                      void cloud
                        .register(em, pw)
                        .then(() => {
                          setNote('Аккаунт создан — облако готово');
                          void filesSync.refresh();
                        })
                        .catch(() => undefined);
                    }}
                  >
                    Регистрация
                  </button>
                </div>
                <button
                  className="st-btn ghost"
                  data-cloud="guest"
                  disabled={cloud.busy}
                  onClick={() => {
                    void cloud
                      .enterGuest()
                      .then(() => {
                        setNote('Гостевая сессия — файлы сохранятся в облаке');
                        void filesSync.refresh();
                      })
                      .catch(() => undefined);
                  }}
                >
                  <Icon name="monitor" size={16} />
                  Войти как гость
                </button>
                <p className="st-note">
                  Аккаунт хранит файлы в облаке, синхронизирует проекты, подходы и заготовки. Сервер:{' '}
                  <b>{cloud.serverUrl}</b>
                </p>
                <button className="st-btn ghost" onClick={() => cloud.setServer('')}>
                  <Icon name="logout" size={16} />
                  Сменить адрес сервера
                </button>
                {note ? <div className="st-note st-note-ok" data-cloud="note">{note}</div> : null}
                {cloud.error ? <div className="st-note st-note-err">{cloud.error}</div> : null}
              </section>
            ) : null}

            {cloudOn ? (
              <>
                <section className="st-card" data-cloud="account">
                  <div className="st-row-between">
                    <span className="st-label" data-cloud="who">{cloud.user?.email ?? 'Облако'}</span>
                    <span className="st-badge is-on" data-cloud="badge">облако подключено</span>
                  </div>
                  <p className="st-note">Сервер: {cloud.serverUrl}</p>
                  <div className="st-row">
                    <button
                      className="st-btn ghost block"
                      data-cloud="logout"
                      onClick={() => {
                        cloud.logout();
                        setNote('');
                      }}
                    >
                      <Icon name="logout" size={16} />
                      Выйти
                    </button>
                  </div>
                </section>

                <section className="st-card" data-cloud="sync-card">
                  <div className="st-row-between">
                    <span className="st-label">Синхронизация файлов</span>
                    <span
                      className={'st-badge' + (!filesSync.busy && (filesSync.summary?.cloudCount ?? 0) > 0 ? ' is-on' : '')}
                      data-cloud="status"
                    >
                      {filesSync.busy
                        ? 'синхронизация…'
                        : (filesSync.summary?.cloudCount ?? 0) > 0
                          ? 'в облаке ' + filesSync.summary?.cloudCount
                          : 'ещё не синхронизировано'}
                    </span>
                  </div>
                  <div className="st-data-row">
                    <span className="st-label">На этом устройстве</span>
                    <span className="st-badge" data-cloud="local-count">
                      {filesSync.local.length} · {humanSize(filesSync.local.reduce((s, f) => s + f.size, 0))}
                    </span>
                  </div>
                  <div className="st-data-row">
                    <span className="st-label">В облаке</span>
                    <span className="st-badge" data-cloud="cloud-count">
                      {filesSync.cloud.length} · {humanSize(filesSync.cloud.reduce((s, f) => s + f.size, 0))}
                    </span>
                  </div>
                  <div className="st-data-row">
                    <span className="st-label">Занято в облаке</span>
                    <span className="st-badge" data-cloud="usage">
                      {humanSize(filesSync.used)}
                      {filesSync.limit ? ' из ' + humanSize(filesSync.limit) : ''}
                    </span>
                  </div>
                  <p className="st-note" data-cloud="last">
                    {filesSync.summary
                      ? 'Последняя синхронизация: ' + new Date(filesSync.summary.at).toLocaleString('ru-RU')
                      : 'Файлы ещё не синхронизировались — нажми кнопку ниже'}
                  </p>
                  {filesSync.busy ? (
                    <div className="cl-prog" data-cloud="progress">
                      <div className="cl-bar">
                        <i
                          style={{
                            width: filesSync.total
                              ? Math.round((filesSync.done / filesSync.total) * 100) + '%'
                              : '10%'
                          }}
                        />
                      </div>
                      <span className="cl-prog-text">
                        {filesSync.current || 'Готовим файлы…'}
                        {filesSync.total ? ' (' + filesSync.done + '/' + filesSync.total + ')' : ''}
                      </span>
                    </div>
                  ) : null}
                  <div className="st-row">
                    <button
                      className="st-btn block"
                      data-cloud="sync"
                      disabled={filesSync.busy}
                      onClick={() => {
                        setNote('');
                        void filesSync.sync();
                      }}
                    >
                      <Icon name="cloud" size={16} />
                      {filesSync.busy ? 'Синхронизируем…' : 'Синхронизировать файлы'}
                    </button>
                    <button
                      className={'st-btn ghost block' + (filesSync.auto ? ' is-on' : '')}
                      data-cloud="auto"
                      onClick={() => filesSync.setAuto(!filesSync.auto)}
                    >
                      <Icon name={filesSync.auto ? 'check' : 'close'} size={16} />
                      Автосинхронизация: {filesSync.auto ? 'вкл' : 'выкл'}
                    </button>
                  </div>
                  {filesSync.lastError ? (
                    <div className="st-note st-note-err" data-cloud="error">
                      {filesSync.lastError}
                    </div>
                  ) : null}
                  {note ? (
                    <div className="st-note st-note-ok" data-cloud="note">
                      {note}
                    </div>
                  ) : null}
                  <p className="st-note">
                    Файлы уходят с устройства в облако при экспорте и загрузке, а те, что есть только в облаке,
                    скачиваются сюда. Удаление файла из хранилища удаляет его и из облака.
                  </p>
                </section>

                <section className="st-card" data-cloud="files">
                  <div className="st-row-between">
                    <span className="st-label">Файлы</span>
                    <span className="st-badge">{cfRows.length}</span>
                  </div>
                  {cfRows.length ? (
                    <div className="cl-list" data-cloud="list">
                      {cfRows.map((r) => (
                        <div key={r.id} className="cl-file" data-cf-row={r.id} data-cf-status={r.status}>
                          <span className="cl-file-ic">
                            <Icon name="file" size={16} />
                          </span>
                          <span className="cl-file-text">
                            <span className="cl-file-name">{r.name}</span>
                            <span className="cl-file-meta">
                              {humanSize(r.size)}
                              {r.updatedAt ? ' · ' + new Date(r.updatedAt).toLocaleDateString('ru-RU') : ''}
                            </span>
                          </span>
                          <span className={'cl-tag cl-tag-' + r.status} data-cf-tag>
                            {r.status === 'synced'
                              ? 'в облаке'
                              : r.status === 'local'
                                ? 'только тут'
                                : 'только в облаке'}
                          </span>
                          {r.status === 'local' ? (
                            <button
                              className="st-btn ghost cl-mini"
                              data-cf-upload
                              disabled={filesSync.busy}
                              title="Загрузить в облако"
                              onClick={() => void filesSync.uploadOne(r.id)}
                            >
                              <Icon name="upload" size={14} />
                            </button>
                          ) : (
                            <button
                              className={'st-btn ghost cl-mini' + (pendingCloudDel === r.id ? ' is-arm' : '')}
                              data-cf-del
                              disabled={filesSync.busy}
                              title={
                                pendingCloudDel === r.id
                                  ? 'Нажми ещё раз — файл удалится из облака'
                                  : 'Удалить из облака'
                              }
                              onClick={() => {
                                if (pendingCloudDel === r.id) {
                                  setPendingCloudDel(null);
                                  void filesSync.removeCloud(r.id);
                                } else {
                                  setPendingCloudDel(r.id);
                                }
                              }}
                            >
                              <Icon name="trash" size={14} />
                              {pendingCloudDel === r.id ? 'Точно?' : ''}
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="st-note" data-cloud="empty">
                      Пока нет файлов. Экспортируй макет или загрузи файл в «Хранилище» — он появится здесь и уйдёт
                      в облако.
                    </p>
                  )}
                </section>
              </>
            ) : null}
          </div>
        ) : null}


        </div>
      </div>

      <AppNav
        current="integrations"
        onHome={onBack}
        onProjects={onOpenProjects}
        onStorage={onOpenStorage}
        onForum={onOpenForum}
        onSettings={onOpenSettings}
        onLibrary={onOpenLibrary}
        onIntegrations={() => {}}
      />
    </div>
  );
}
