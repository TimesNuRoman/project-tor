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

/**
 * «Мои устройства»: компьютеры того же аккаунта Project Tor с включённым доступом.
 * Подключение — один клик: устройство получает P2P-адрес и токен компьютера и
 * переключается на него (как после сканирования QR, но без кода).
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
        return;
      }
      if (!quiet) setLoading(true);
      try {
        const list = await fetchAccountDevices(token);
        if (!aliveRef.current) return;
        setDevices(list);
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
    const timer = window.setInterval(() => void load(true), 15000);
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

  const hosts = devices.filter((d) => d.host);

  return (
    <div className={'acc-dev' + (compact ? ' is-compact' : '')} data-devices="1">
      <div className="acc-dev-head">
        <span className="acc-dev-title">
          <Icon name="agents" size={14} />
          Мои устройства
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
              Войдите в аккаунт Project Tor — компьютеры, где включён доступ с других устройств, появятся здесь и подключатся в один клик.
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
          <p className="acc-dev-note">Войдите в аккаунт Project Tor — компьютеры аккаунта появятся здесь.</p>
        )
      ) : loading && !devices.length ? (
        <p className="acc-dev-note">Ищем компьютеры аккаунта…</p>
      ) : hosts.length ? (
        <div className="acc-dev-list">
          {hosts.map((d) => {
            const self = d.id === localId;
            return (
              <div
                key={d.id}
                className={'acc-dev-row' + (d.online ? ' is-online' : ' is-offline')}
                data-device-id={d.id}
                data-device-host="1"
                data-device-self={self ? '1' : '0'}
              >
                <span className="acc-dev-ico" aria-hidden="true">
                  <Icon name="monitor" size={16} />
                </span>
                <span className="acc-dev-info">
                  <span className="acc-dev-name">
                    {d.name}
                    {self ? ' · этот компьютер' : ''}
                  </span>
                  <span className="acc-dev-sub">
                    {d.platform ? d.platform + ' · ' : ''}
                    {d.online ? 'в сети' : 'офлайн'}
                  </span>
                </span>
                {self ? null : (
                  <button
                    type="button"
                    className="acc-dev-btn"
                    data-devices="connect"
                    disabled={!!busyId || !d.online}
                    title={d.online ? 'Подключиться к компьютеру «' + d.name + '»' : 'Компьютер не в сети — включите на нём Project Tor и доступ с других устройств'}
                    onClick={() => void connect(d)}
                  >
                    {busyId === d.id ? 'Подключаемся…' : d.online ? 'Подключиться' : 'Не в сети'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="acc-dev-note">
          Пока нет компьютеров с включённым доступом. На компьютере войдите в этот аккаунт и включите
          «Доступ с других устройств» — он появится здесь.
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
