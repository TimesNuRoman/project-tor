import { useCallback, useEffect, useRef, useState } from 'react';
import Icon from './Icon';
import { useAccount, fetchAccountDevices, type AccountDevice } from '../lib/account';
import { connectAccountComputer, deviceId } from '../lib/accountDevices';

interface Props {
  /** Показать кнопки входа GitHub/Google, если аккаунт ещё не подключён (экран #/join). */
  showLogin?: boolean;
  compact?: boolean;
  onConnected?: (name: string) => void;
}

function iconOf(kind: string): string {
  if (kind === 'desktop') return 'monitor';
  if (kind === 'mobile') return 'phone';
  return 'window';
}

function kindLabel(kind: string): string {
  if (kind === 'desktop') return 'Компьютер';
  if (kind === 'mobile') return 'Телефон';
  return 'Браузер';
}

function timeLabel(ts: number): string {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

/**
 * «Устройства аккаунта»: все устройства, вошедшие в один аккаунт Project Tor
 * (компьютеры, телефоны, браузеры). Список синхронизируется между устройствами:
 * каждое публикует себя и пульс, поэтому видно, кто в сети. К компьютеру с
 * включённым доступом с других устройств можно подключиться в один клик.
 */
export default function AccountDevices({ showLogin = false, compact = false, onConnected }: Props) {
  const token = useAccount((s) => s.token);
  const accBusy = useAccount((s) => s.busy);
  const accNote = useAccount((s) => s.note);
  const refreshAcc = useAccount((s) => s.refresh);
  const login = useAccount((s) => s.login);
  const [devices, setDevices] = useState<AccountDevice[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [syncedAt, setSyncedAt] = useState(0);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const aliveRef = useRef(true);
  const localId = deviceId();

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const load = useCallback(
    async (quiet = false) => {
      if (!token) {
        setDevices([]);
        setSyncedAt(0);
        return;
      }
      if (!quiet) setLoading(true);
      try {
        const list = await fetchAccountDevices(token);
        if (!aliveRef.current) return;
        setDevices(list);
        setSyncedAt(Date.now());
        if (!quiet) setNote(null);
      } catch (e) {
        if (!aliveRef.current) return;
        const status = (e as { status?: number })?.status;
        if (status === 401) void refreshAcc();
        else if (!quiet) setNote({ ok: false, text: String((e as Error)?.message || 'Не удалось получить список устройств') });
      } finally {
        if (aliveRef.current && !quiet) setLoading(false);
      }
    },
    [token, refreshAcc]
  );

  useEffect(() => {
    void load();
    if (!token) return;
    const timer = window.setInterval(() => void load(true), 10000);
    return () => window.clearInterval(timer);
  }, [token, load]);

  const connect = async (d: AccountDevice) => {
    if (busyId) return;
    setBusyId(d.id);
    setNote({ ok: true, text: 'Подключаемся к «' + d.name + '»…' });
    try {
      const res = await connectAccountComputer(d.id);
      setNote({ ok: true, text: 'Подключено к «' + res.name + '» — открываем проекты…' });
      onConnected?.(res.name);
      window.setTimeout(() => {
        location.hash = '#/app/projects';
        location.reload();
      }, 650);
    } catch (e) {
      setNote({ ok: false, text: String((e as Error)?.message || 'Не удалось подключиться') });
      setBusyId('');
    }
  };

  return (
    <div className={'acc-dev' + (compact ? ' is-compact' : '')} data-devices="1">
      <div className="acc-dev-head">
        <span className="acc-dev-title">
          <Icon name="agents" size={14} />
          Устройства аккаунта
        </span>
        {token ? (
          <button
            type="button"
            className="acc-dev-refresh"
            data-devices="refresh"
            title="Обновить список устройств"
            aria-label="Обновить список устройств"
            disabled={loading}
            onClick={() => void load()}
          >
            <Icon name="redo" size={14} />
          </button>
        ) : null}
      </div>
      {!token ? (
        showLogin ? (
          <div className="acc-dev-login">
            <p className="acc-dev-note">
              Войдите в аккаунт Project Tor на всех своих устройствах — они появятся в одном списке и будут
              синхронизироваться: видно, кто в сети, а к компьютеру можно подключиться в один клик.
            </p>
            <button
              type="button"
              className="join-btn acc-dev-login-btn"
              data-devices="login-google"
              disabled={accBusy}
              onClick={() => void login('google')}
            >
              Войти через Google
            </button>
            <button
              type="button"
              className="join-btn acc-dev-login-btn"
              data-devices="login-github"
              disabled={accBusy}
              onClick={() => void login('github')}
            >
              Войти через GitHub
            </button>
            {accNote ? (
              <p className={'acc-dev-note ' + (accNote.ok ? 'is-ok' : 'is-err')}>{accNote.text}</p>
            ) : null}
          </div>
        ) : (
          <p className="acc-dev-note">Войдите в аккаунт Project Tor — устройства аккаунта появятся здесь.</p>
        )
      ) : loading && !devices.length ? (
        <p className="acc-dev-note">Ищем устройства аккаунта…</p>
      ) : devices.length ? (
        <>
          <div className="acc-dev-list">
            {devices.map((d) => {
              const self = d.id === localId;
              const canConnect = !self && d.host;
              return (
                <div
                  key={d.id}
                  className={'acc-dev-row' + (d.online ? ' is-online' : ' is-offline')}
                  data-device-id={d.id}
                  data-device-kind={d.kind}
                  data-device-host={d.host ? '1' : '0'}
                  data-device-self={self ? '1' : '0'}
                >
                  <span className="acc-dev-ico" aria-hidden="true">
                    <Icon name={iconOf(d.kind)} size={16} />
                  </span>
                  <span className="acc-dev-info">
                    <span className="acc-dev-name">
                      {d.name}
                      {self ? ' · это устройство' : ''}
                    </span>
                    <span className="acc-dev-sub">
                      {[kindLabel(d.kind), d.platform, d.online ? 'в сети' : 'офлайн'].filter(Boolean).join(' · ')}
                      {d.host && !self ? ' · доступ с других устройств' : ''}
                    </span>
                  </span>
                  {canConnect ? (
                    <button
                      type="button"
                      className="acc-dev-btn"
                      data-devices="connect"
                      disabled={!!busyId || !d.online}
                      title={
                        d.online
                          ? 'Подключиться к компьютеру «' + d.name + '»'
                          : 'Компьютер не в сети — включите на нём Project Tor и доступ с других устройств'
                      }
                      onClick={() => void connect(d)}
                    >
                      {busyId === d.id ? 'Подключаемся…' : d.online ? 'Подключиться' : 'Не в сети'}
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
          <p className="acc-dev-note acc-dev-sync" data-devices="sync">
            Список синхронизируется на всех устройствах аккаунта{syncedAt ? ' · обновлён в ' + timeLabel(syncedAt) : ''}
          </p>
        </>
      ) : (
        <p className="acc-dev-note">
          Пока нет устройств. Войдите в этот же аккаунт на компьютере и телефоне — они появятся здесь и будут
          синхронизироваться.
        </p>
      )}
      {token && note ? (
        <p className={'acc-dev-note ' + (note.ok ? 'is-ok' : 'is-err')} data-devices="note">
          {note.text}
        </p>
      ) : null}
    </div>
  );
}
