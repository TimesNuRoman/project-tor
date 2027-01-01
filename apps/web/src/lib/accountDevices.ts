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
 * Фоновая синхронизация списка устройств аккаунта: каждое вошедшее в аккаунт
 * устройство (компьютер, телефон, браузер) публикует себя — имя, платформу и пульс,
 * поэтому список одинаков на всех устройствах. Компьютер с включённым доступом с других
 * устройств дополнительно публикует P2P-адрес и токен — к нему можно подключиться
 * из списка. Пульс — раз в 4 минуты (запись в Cloudflare KV живёт 15 минут);
 * при смене входа или доступа запись обновляется сразу.
 */
export function startAccountDeviceWatch(): void {
  if (typeof window === 'undefined' || watchStarted) return;
  watchStarted = true;
  let lastRegAt = 0;
  let lastSignature = '';
  let busy = false;

  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const acc = useAccount.getState();
      const token = String(acc.token || '').trim();
      if (!token) {
        lastRegAt = 0;
        lastSignature = '';
        return;
      }
      const desktop = isDesktopShell();
      const kind: 'desktop' | 'mobile' | 'web' = desktop ? 'desktop' : isMobileShell() ? 'mobile' : 'web';

      let hostName = '';
      let hostActive = false;
      if (desktop) {
        let host: Awaited<ReturnType<typeof fetchHostState>> = null;
        try {
          host = await fetchHostState();
        } catch {
          host = null;
        }
        hostName = (host?.hostName || '').trim();
        if (host?.hostMode && host.remoteAccess) {
          if (!hostP2PStatus().stable) {
            try {
              await ensureStableHostPeer();
            } catch {
              /* пир поднимется на следующем тике */
            }
          }
          hostActive = hostP2PStatus().stable;
        }
      }

      const signature = [token, kind, hostName, hostActive ? 'host' : 'plain'].join('|');
      const now = Date.now();
      if (signature === lastSignature && now - lastRegAt < HEARTBEAT_MS) return;

      try {
        if (desktop && hostActive) {
          const ses = await fetchHostSession();
          await registerAccountDevice(
            {
              id: deviceId(),
              name: hostName || defaultDeviceName(),
              kind,
              platform: platformLabel(),
              peerId: peerHostId(),
              token: ses.token,
              host: true
            },
            token
          );
        } else {
          await registerAccountDevice(
            {
              id: deviceId(),
              name: hostName || defaultDeviceName(),
              kind,
              platform: platformLabel(),
              host: false
            },
            token
          );
        }
        lastRegAt = now;
        lastSignature = signature;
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
  window.addEventListener('online', () => {
    lastRegAt = 0;
    void tick();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      lastRegAt = 0;
      void tick();
    }
  });
}
