/**
 * Устройства аккаунта Project Tor: компьютер с включённым доступом с других
 * устройств («личный сервер») публикует в аккаунт свой постоянный P2P-адрес
 * и токен владельца, а другие устройства того же аккаунта видят его в списке
 * и подключаются в один клик — без QR и одноразовых кодов.
 */
import { useAccount, registerAccountDevice, connectAccountDevice, removeAccountDevice } from './account';
import { fetchHostState, fetchHostSession } from './remoteAccess';
import { P2P_BASE, P2PClient, peerHostId, saveP2PCfg } from './p2p';
import { ensureStableHostPeer, hostP2PStatus } from './p2pHost';
import { setServerUrl, setToken } from './api';
import { isDesktopShell, isMobileShell } from './desktopWin';

const KEY_DEVICE = 'panel.deviceId.v1';
const HEARTBEAT_MS = 240000;
const TICK_MS = 5000;

function randomHex(n: number): string {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  let s = '';
  for (const b of a) s += b.toString(16).padStart(2, '0');
  return s;
}

/** Постоянный id этого устройства (в localStorage). */
export function deviceId(): string {
  try {
    let id = localStorage.getItem(KEY_DEVICE) || '';
    if (!/^dev_[a-z0-9]{16,32}$/.test(id)) {
      id = 'dev_' + randomHex(12);
      localStorage.setItem(KEY_DEVICE, id);
    }
    return id;
  } catch {
    return 'dev_local';
  }
}

export function platformLabel(): string {
  try {
    const ua = String(navigator.userAgent || '');
    if (/Android/i.test(ua)) return 'Android';
    if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS';
    if (/Windows/i.test(ua)) return 'Windows';
    if (/Macintosh|Mac OS X/i.test(ua)) return 'macOS';
    if (/Linux/i.test(ua)) return 'Linux';
  } catch {
    /* не в браузере */
  }
  return '';
}

/** Понятное имя устройства, если система не подсказала другое. */
export function defaultDeviceName(): string {
  if (isMobileShell()) return 'Телефон';
  const platform = platformLabel();
  if (isDesktopShell()) return platform ? 'Компьютер · ' + platform : 'Компьютер';
  return platform ? 'Браузер · ' + platform : 'Браузер';
}

export interface ConnectResult {
  hostId: string;
  name: string;
}

/**
 * Подключиться к своему компьютеру из аккаунта: получаем P2P-адрес и токен,
 * проверяем связь по P2P-каналу и переключаем приложение на этот компьютер.
 */
export async function connectAccountComputer(deviceIdTo: string): Promise<ConnectResult> {
  const token = String(useAccount.getState().token || '').trim();
  if (!token) throw new Error('Войдите в аккаунт Project Tor — тогда компьютеры аккаунта станут доступны');
  const res = await connectAccountDevice(deviceIdTo, token);
  const name = res.device?.name || 'Компьютер';
  const client = new P2PClient(res.hostId);
  try {
    await client.ensure();
    const probe = await client.request('GET', '/api/health', {});
    if (probe.status >= 500) throw new Error('компьютер ответил ошибкой ' + probe.status);
  } catch (e) {
    throw new Error(
      'Не удалось связаться с компьютером «' + name + '»: ' + String((e as Error)?.message || e) +
        '. Проверьте, что Project Tor запущен на нём и доступ с других устройств включён.'
    );
  } finally {
    client.destroy();
  }
  saveP2PCfg({ hostId: res.hostId, token: res.token });
  setServerUrl(P2P_BASE);
  setToken(res.token);
  return { hostId: res.hostId, name };
}

let watchStarted = false;

/**
 * Фоновая публикация этого компьютера в аккаунте, пока включён доступ с других устройств.
 * Пульс — раз в 4 минуты (запись в Cloudflare KV живёт 15 минут); при выключении доступа
 * компьютер снимается со списка сразу. Телефоны и браузеры себя не публикуют, чтобы
 * не тратить лимит записей KV.
 */
export function startAccountDeviceWatch(): void {
  if (typeof window === 'undefined' || watchStarted) return;
  watchStarted = true;
  let lastRegAt = 0;
  let lastToken = '';
  let lastHost = false;
  let busy = false;

  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const acc = useAccount.getState();
      const token = String(acc.token || '').trim();
      if (!token) {
        lastRegAt = 0;
        lastToken = '';
        lastHost = false;
        return;
      }
      // Публикуем только настоящий компьютер (десктоп-приложение): телефоны и браузеры
      // себя не публикуют и не тратят лимит записей Cloudflare KV.
      if (!isDesktopShell()) {
        if (lastHost) {
          lastHost = false;
          lastRegAt = 0;
        }
        return;
      }
      let host: Awaited<ReturnType<typeof fetchHostState>> = null;
      try {
        host = await fetchHostState();
      } catch {
        host = null;
      }
      if (!host?.hostMode) {
        if (lastHost) {
          lastHost = false;
          lastRegAt = 0;
        }
        return;
      }
      if (!host.remoteAccess) {
        if (lastHost) {
          try {
            await removeAccountDevice(deviceId(), token);
          } catch {
            /* запись истечёт сама */
          }
          lastHost = false;
          lastRegAt = 0;
        }
        return;
      }
      const same = lastToken === token;
      const now = Date.now();
      if (same && lastHost && now - lastRegAt < HEARTBEAT_MS) return;
      try {
        if (!hostP2PStatus().stable) {
          try {
            await ensureStableHostPeer();
          } catch {
            /* пир поднимется на следующем тике */
          }
        }
        const ses = await fetchHostSession();
        await registerAccountDevice(
          {
            id: deviceId(),
            name: host.hostName || defaultDeviceName(),
            kind: 'desktop',
            platform: platformLabel(),
            peerId: peerHostId(),
            token: ses.token,
            host: true
          },
          token
        );
        lastRegAt = now;
        lastToken = token;
        lastHost = true;
      } catch (e) {
        const status = (e as { status?: number })?.status;
        if (status === 401) void useAccount.getState().refresh();
        /* сеть моргнула — попробуем на следующем тике */
      }
    } finally {
      busy = false;
    }
  };

  void tick();
  window.setInterval(() => {
    void tick();
  }, TICK_MS);
}
