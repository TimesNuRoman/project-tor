import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { claimPair, rememberJoin } from '../lib/remoteAccess';

/**
 * Экран подключения телефона к личному серверу на компьютере (#/join?c=КОД).
 * Телефон открывает страницу прямо с компьютера (Wi-Fi или туннель), меняет
 * одноразовый код на токен владельца и переходит к проектам.
 */
type Phase = 'idle' | 'working' | 'ok' | 'error';

function codeFromHash(): string {
  try {
    const q = location.hash.split('?')[1] ?? '';
    return (new URLSearchParams(q).get('c') ?? '').trim();
  } catch {
    return '';
  }
}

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

export default function JoinScreen() {
  const initial = useMemo(codeFromHash, []);
  const [phase, setPhase] = useState<Phase>(initial ? 'working' : 'idle');
  const [error, setError] = useState('');
  const [code, setCode] = useState(initial);
  const goTimer = useRef<number | null>(null);

  const openApp = useCallback(() => {
    location.hash = '#/app/projects';
    location.reload();
  }, []);

  const claim = useCallback(
    async (raw: string) => {
      const c = raw.trim();
      if (!c) {
        setPhase('idle');
        return;
      }
      setPhase('working');
      setError('');
      try {
        const res = await claimPair(location.origin, c);
        rememberJoin(location.origin, res.token);
        setPhase('ok');
        goTimer.current = window.setTimeout(openApp, 1200);
      } catch (e) {
        setError((e as Error)?.message || 'Не удалось подключиться');
        setPhase('error');
      }
    },
    [openApp]
  );

  useEffect(() => {
    if (initial) void claim(initial);
    return () => {
      if (goTimer.current) window.clearTimeout(goTimer.current);
    };
  }, [initial, claim]);

  return (
    <div className="join" data-join="1">
      <div className="join-card">
        <div className="join-brand">
          <span className="join-mark">
            <Mark />
          </span>
          <div>
            <div className="join-name">Project Tor</div>
            <div className="join-sub">подключение к компьютеру</div>
          </div>
        </div>
        <h1 className="join-title">{phase === 'ok' ? 'Компьютер подключён' : 'Вход с телефона'}</h1>
        <p className="join-text">
          {phase === 'ok'
            ? 'Сейчас откроются проекты с компьютера. Локальные модели, запущенные на нём, тоже доступны.'
            : 'Отсканируй QR в настройках Project Tor на компьютере («Настройки → Приложение → Доступ с телефона») — или впиши код оттуда.'}
        </p>
        {phase === 'working' ? (
          <div className="join-status working" data-join="working">
            <span className="join-spin" />
            Подключаемся к компьютеру…
          </div>
        ) : null}
        {phase === 'ok' ? (
          <>
            <div className="join-status ok" data-join="ok">
              Готово! Открываем проекты…
            </div>
            <button className="join-btn" data-join="open" onClick={openApp}>
              Открыть проекты
            </button>
          </>
        ) : null}
        {phase === 'error' ? (
          <div className="join-status err" data-join="error">
            {error}
          </div>
        ) : null}
        {phase !== 'ok' ? (
          <form
            className="join-form"
            onSubmit={(e) => {
              e.preventDefault();
              void claim(code);
            }}
          >
            <input
              className="join-input"
              data-join="code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="XXXX-XXXX"
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
            />
            <button className="join-btn" data-join="submit" type="submit" disabled={!code.trim() || phase === 'working'}>
              Подключиться
            </button>
          </form>
        ) : null}
        <p className="join-hint">
          Код одноразовый и живёт 10 минут. Если он устарел — нажми «Новый код» на компьютере и отсканируй QR заново.
        </p>
      </div>
    </div>
  );
}
