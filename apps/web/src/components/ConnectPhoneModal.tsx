import { useEffect, useState } from 'react';
import Icon from './Icon';
import AccountDevices from './AccountDevices';
import { isDesktopShell } from '../lib/desktopWin';
import { fetchHostState, setHostRemoteAccess } from '../lib/remoteAccess';
import { hostP2PStatus } from '../lib/p2pHost';

/**
 * «Устройства аккаунта»: вместо ручного подключения по QR и одноразовому коду —
 * список устройств одного аккаунта Project Tor с синхронизацией. Компьютер, телефон
 * и браузер сами появляются в списке; к компьютеру с включённым доступом можно
 * подключиться в один клик.
 */
export default function ConnectPhoneModal({ onClose }: { onClose: () => void }) {
  const desktop = isDesktopShell();
  const [mode, setMode] = useState<'checking' | 'host' | 'client'>('checking');
  const [remoteOn, setRemoteOn] = useState(false);
  const [remoteBusy, setRemoteBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (!desktop) {
        setMode('client');
        return;
      }
      try {
        const st = await fetchHostState();
        if (!alive) return;
        setMode('host');
        if (!st) return;
        let on = !!st.remoteAccess;
        // Доступ с других устройств включён по умолчанию: компьютер сразу появляется
        // в списке устройств аккаунта с кнопкой «Подключиться».
        if (!on) {
          try {
            on = await setHostRemoteAccess(true);
            if (alive) setNote({ ok: true, text: 'Доступ с других устройств включён' });
          } catch (err) {
            if (alive) setNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось включить доступ' });
          }
        }
        if (alive) setRemoteOn(on);
      } catch {
        if (alive) setMode(desktop ? 'host' : 'client');
      }
    };
    void load();
    return () => {
      alive = false;
    };
  }, [desktop]);

  useEffect(() => {
    if (!desktop || mode !== 'host') return;
    const t = window.setInterval(() => setTick((v) => v + 1), 3000);
    return () => window.clearInterval(t);
  }, [desktop, mode]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !remoteBusy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [remoteBusy, onClose]);

  const toggleRemote = async () => {
    setRemoteBusy(true);
    setNote(null);
    try {
      const on = await setHostRemoteAccess(!remoteOn);
      setRemoteOn(on);
      setNote({
        ok: true,
        text: on ? 'Доступ с других устройств включён' : 'Доступ с других устройств выключен'
      });
    } catch (err) {
      setNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось изменить доступ' });
    } finally {
      setRemoteBusy(false);
    }
  };

  const p2p = hostP2PStatus();

  return (
    <div className="cp-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !remoteBusy && onClose()}>
      <div className="cp-modal" role="dialog" aria-modal="true" aria-label="Устройства аккаунта">
        <header className="cp-head">
          <div>
            <h2>Устройства аккаунта</h2>
            <div className="cp-sub">Компьютеры, телефоны и браузеры одного аккаунта — и синхронизация между ними</div>
          </div>
          <button type="button" className="cp-close" onClick={() => !remoteBusy && onClose()} aria-label="Закрыть">
            <Icon name="close" size={18} />
          </button>
        </header>

        <div className="cp-body">
          {mode === 'checking' ? (
            <div className="cp-note">
              <span className="join-spin" /> Проверяем, где запущен Project Tor…
            </div>
          ) : null}

          {mode === 'host' ? (
            <>
              <div className="cp-row-between">
                <span className="cp-label">Доступ с других устройств</span>
                <span className="cp-row">
                  <span className={'cp-badge' + (remoteOn ? ' is-on' : '')}>
                    {!remoteOn ? 'выключен' : p2p.stable || p2p.pair ? 'включён · P2P' : p2p.error ? 'P2P: ошибка' : 'включён'}
                  </span>
                  {remoteOn ? (
                    <button
                      type="button"
                      className="cp-btn ghost sm"
                      data-cp="toggle"
                      disabled={remoteBusy}
                      onClick={() => void toggleRemote()}
                    >
                      Выключить
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="cp-btn primary sm"
                      data-cp="toggle"
                      disabled={remoteBusy}
                      onClick={() => void toggleRemote()}
                    >
                      <Icon name="check" size={14} />
                      {remoteBusy ? 'Включаем…' : 'Включить доступ'}
                    </button>
                  )}
                </span>
              </div>
              <p className="cp-note">
                Пока доступ включён, этот компьютер виден в списке устройств аккаунта — с телефона или из браузера
                можно подключиться к нему в один клик и открыть его проекты и локальные модели. Пока выключен — другие
                устройства его не увидят.
              </p>
              {note ? <div className={'cp-msg ' + (note.ok ? 'is-ok' : 'is-err')} data-cp="note">{note.text}</div> : null}
            </>
          ) : null}

          {mode !== 'checking' ? (
            <>
              <AccountDevices compact />
              <p className="cp-note">
                Войдите в один аккаунт Project Tor на всех устройствах — они сами появятся в списке и будут
                синхронизироваться: видно, кто в сети, а у компьютера с включённым доступом есть кнопка
                «Подключиться». QR и одноразовые коды больше не нужны.
              </p>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
