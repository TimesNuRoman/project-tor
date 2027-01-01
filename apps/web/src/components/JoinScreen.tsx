import AccountDevices from './AccountDevices';

function Mark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" strokeWidth="1.7" />
      <path d="M12 5.9 L18.1 12 L12 18.1 L5.9 12 Z" fill="#FF4D2E" />
      <circle cx="12" cy="12" r="2.1" fill="#12161C" />
      <circle cx="12" cy="12" r="0.95" fill="#FFFFFF" />
    </svg>
  );
}

/**
 * Вход с другого устройства (#/join): вместо ручного кода — войти в тот же аккаунт
 * Project Tor и увидеть список устройств аккаунта с синхронизацией. К компьютеру с
 * включённым доступом можно подключиться из списка в один клик.
 */
export default function JoinScreen() {
  return (
    <div className="join" data-join="1">
      <div className="join-card">
        <div className="join-brand">
          <span className="join-mark">
            <Mark />
          </span>
          <div>
            <div className="join-name">Project Tor</div>
            <div className="join-sub">устройства аккаунта</div>
          </div>
        </div>
        <h1 className="join-title">Устройства аккаунта</h1>
        <p className="join-text">
          Войдите в тот же аккаунт Project Tor, что и на компьютере, — устройства появятся в одном списке и будут
          синхронизироваться. К компьютеру с включённым доступом с других устройств можно подключиться в один клик.
        </p>
        <div className="join-account" data-join="account">
          <AccountDevices showLogin compact />
        </div>
        <p className="join-hint">
          Войдите в аккаунт на всех своих устройствах — они сами появятся в списке: видно, кто в сети, а у компьютера
          с включённым доступом есть кнопка «Подключиться». QR и одноразовые коды больше не нужны.
        </p>
      </div>
    </div>
  );
}
