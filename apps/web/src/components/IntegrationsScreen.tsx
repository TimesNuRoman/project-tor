import { useEffect, useState } from 'react';
import Icon from './Icon';
import AppNav from './AppNav';
import { ghConnect, ghDevicePoll, ghDeviceStart, ghDisconnect, ghStatus, type GhStatus } from '../lib/github';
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
  telegramLoginStart,
  telegramRename,
  telegramReset,
  telegramSetDefault,
  telegramStatus,
  telegramTest,
  type TelegramLoginDone,
  type TelegramStatus,
  type TgAccountView
} from '../lib/telegram';

interface Props {
  onBack: () => void;
  onOpenProjects: () => void;
  onOpenEditor: () => void;
  onOpenSettings: () => void;
  onOpenLibrary: () => void;
  onOpenForum: () => void;
  onOpenStorage: () => void;
}

type Page = 'list' | 'github' | 'hosting' | 'telegram';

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
  const [tgStep, setTgStep] = useState<'creds' | 'code' | 'password'>('creds');
  const [tgBusy, setTgBusy] = useState(false);
  const [tgNote, setTgNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [tgForm, setTgForm] = useState({ apiId: '', apiHash: '', phone: '', code: '', password: '', label: '' });
  const [tgAdd, setTgAdd] = useState(false);
  const [tgPending, setTgPending] = useState('');
  const [tgRenaming, setTgRenaming] = useState('');
  const [tgLabelDraft, setTgLabelDraft] = useState('');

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
      setTgNote({ ok: true, text: account ? 'Аккаунт Телеграм отключён — сессия удалена' : 'Все аккаунты Телеграм отключены — сессии удалены' });
      if (account) setTgAdd(true);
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

  // Статусы подтягиваются при открытии страницы: сервер отвечает только в своём окне.
  useEffect(() => {
    void loadHostingAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);


  useEffect(() => {
    void loadTelegram();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);


  useEffect(() => {
    void loadGithub(false);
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

  const build = (window as unknown as { __PANEL_BUILD?: string }).__PANEL_BUILD ?? '—';

  const pageTitle: Record<Page, string> = {
    list: 'Интеграции',
    github: 'GitHub',
    hosting: 'Хостинг',
    telegram: 'Телеграм'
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
  ];

  const goPage = (p: Page) => {
    setPage(p);
  };

  return (
    <div className="pm st">
      <div className="pm-scroll">
        <div className="pg">
          <header className="st-top">
            <button
              className="st-back"
              onClick={() => (page === 'list' ? onBack() : goPage('list'))}
              aria-label={page === 'list' ? 'На главную' : 'Назад к интеграциям'}
            >
              <Icon name="arrowLeft" size={20} />
            </button>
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
                          style={{
                            border: '1px solid rgba(255,255,255,0.08)',
                            borderRadius: 10,
                            padding: 10,
                            marginBottom: 8
                          }}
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
                    <p className="st-note" style={{ marginTop: 6 }}>
                      Понадобятся api_id и api_hash из{' '}
                      <a
                        className="st-link"
                        href="https://my.telegram.org/apps"
                        target="_blank"
                        rel="noreferrer"
                        data-telegram="api-link"
                      >
                        my.telegram.org → API development tools
                      </a>
                      .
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
                            placeholder="api_id (например 12345678)"
                            value={tgForm.apiId}
                            onChange={(e) => setTgForm((f) => ({ ...f, apiId: e.target.value }))}
                          />
                          <input
                            className="st-input"
                            data-telegram="api-hash"
                            type="password"
                            autoComplete="off"
                            placeholder="api_hash (32 символа)"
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
                            disabled={tgBusy || !tgForm.apiId.trim() || !tgForm.apiHash.trim() || !tgForm.phone.trim()}
                            onClick={() => void tgStart()}
                          >
                            {tgBusy ? 'Отправляем код…' : 'Получить код в Telegram'}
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
                          У аккаунта включён облачный пароль (2FA). Введи пароль Telegram — он проверится здесь же и никуда
                          не сохраняется.
                        </p>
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
                  коммитить файлы, искать по GitHub и проверять уведомления. Токен хранится{' '}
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
