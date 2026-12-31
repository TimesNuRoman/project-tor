import { useEffect, useRef, useState } from 'react';
import Icon from './Icon';
import QrCode from './QrCode';
import QrScanner from './QrScanner';
import { isDesktopShell } from '../lib/desktopWin';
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
import { remoteInfo, tunnelStart, tunnelStatus, tunnelStop, type TunnelInfo } from '../lib/desktopApp';

/** Разобрать ссылку вида http://192.168.1.5:8787/#/join?c=КОД */
function parsePairLink(raw: string): { base: string; code: string } | null {
  const s = raw.trim();
  if (!/^https?:\/\//i.test(s)) return null;
  try {
    const u = new URL(s);
    const q = u.hash.includes('?') ? u.hash.slice(u.hash.indexOf('?') + 1) : u.search.replace(/^\?/, '');
    const c = new URLSearchParams(q).get('c');
    if (c && c.trim()) return { base: u.origin, code: c.trim() };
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
}

function readPcBase(): string {
  try {
    return localStorage.getItem('panel.pcBase') ?? '';
  } catch {
    return '';
  }
}

/**
 * «Подключить телефон»: хостим веб-версию Project Tor с компьютера.
 * На ПК — включаем доступ, показываем QR, ссылку на собственный хост и код.
 * На телефоне/в браузере — подключаемся к компьютеру по ссылке, QR или коду.
 */
export default function ConnectPhoneModal({ onClose }: { onClose: () => void }) {
  const [mode, setMode] = useState<'checking' | 'host' | 'client'>('checking');
  // Хост (ПК)
  const [remoteOn, setRemoteOn] = useState(false);
  const [remoteBusy, setRemoteBusy] = useState(false);
  const [lanUrl, setLanUrl] = useState('');
  const [pair, setPair] = useState<PairCode | null>(null);
  const [tunnel, setTunnel] = useState<TunnelInfo | null>(null);
  const [internet, setInternet] = useState<HostInternet | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [tick, setTick] = useState(0);
  const fallbackRef = useRef(false);
  // Клиент (телефон / браузер)
  const [input, setInput] = useState('');
  const [base, setBase] = useState(readPcBase);
  const [busy, setBusy] = useState(false);
  const [linkNote, setLinkNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [scanOpen, setScanOpen] = useState(false);
  const canScanQr =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: coarse)').matches
      : true;

  useEffect(() => {
    let alive = true;
    const desktop = isDesktopShell();
    const loadHost = async () => {
      try {
        const st = await fetchHostState();
        if (!alive) return;
        if (!st) {
          setMode(desktop ? 'host' : 'client');
          return;
        }
        setMode('host');
        let on = !!st.remoteAccess;
        if (st.internet) setInternet(st.internet);
        // Доступ через интернет — по умолчанию: включаем его сразу, без лишних кнопок.
        if (!on) {
          try {
            on = await setHostRemoteAccess(true);
            if (alive) setNote({ ok: true, text: 'Доступ включён — открываем сервер в интернете' });
          } catch (err) {
            if (alive) setNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось включить доступ' });
          }
        }
        setRemoteOn(on);
        try {
          const info = await remoteInfo();
          if (alive) setLanUrl(info.lanUrl || '');
        } catch {
          /* адрес сети не определился */
        }
        try {
          const t = await tunnelStatus();
          if (alive && t) setTunnel(t);
        } catch {
          /* туннель как резерв недоступен */
        }
        // Перечитываем состояние: после включения доступа сервер на ПК уже пробрасывает порт.
        try {
          const st2 = await fetchHostState();
          if (alive && st2?.internet) setInternet(st2.internet);
        } catch {
          /* состояние придёт опросом */
        }
        if (on) {
          try {
            const p = await fetchPairCode();
            if (alive) setPair(p);
          } catch {
            /* код не выдан */
          }
        }
      } catch {
        if (alive) setMode(desktop ? 'host' : 'client');
      }
    };
    void loadHost();
    return () => {
      alive = false;
    };
  }, []);

  // Обратный отсчёт кода, состояние прямого интернет-доступа ПК и туннеля-резерва.
  useEffect(() => {
    if (mode !== 'host' || !remoteOn) return;
    const t = window.setInterval(() => {
      setTick((v) => v + 1);
      void fetchHostState()
        .then((st) => {
          if (st?.internet) setInternet(st.internet);
        })
        .catch(() => undefined);
      void tunnelStatus()
        .then((s) => {
          if (!s) return;
          setTunnel((prev) => (prev && prev.state === s.state && prev.url === s.url && prev.error === s.error ? prev : s));
        })
        .catch(() => undefined);
    }, 1500);
    return () => window.clearInterval(t);
  }, [mode, remoteOn]);

  // Если роутер не дал пробросить порт — автоматически поднимаем резервный туннель.
  useEffect(() => {
    if (mode !== 'host' || !remoteOn) return;
    if (!internet || internet.state !== 'error') return;
    if (fallbackRef.current) return;
    if (tunnel && (tunnel.state === 'on' || tunnel.state === 'starting')) return;
    fallbackRef.current = true;
    void tunnelStart()
      .then((t) => setTunnel(t))
      .catch((err) => setTunnel({ state: 'error', url: '', error: (err as Error)?.message ?? 'Туннель не поднялся' }));
  }, [mode, remoteOn, internet, tunnel]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy && !remoteBusy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, remoteBusy, onClose]);

  const tunnelUrl = tunnel?.state === 'on' && tunnel.url ? tunnel.url : '';
  const directUrl = internet?.state === 'on' && internet.url ? internet.url : '';
  const pairBase = directUrl || tunnelUrl || lanUrl;
  const pairUrl = pair && pairBase ? pairLink(pairBase, pair.code) : '';
  const pairLeft = pair ? Math.max(0, Math.floor((pair.expiresAt - Date.now()) / 1000)) : 0;
  const pairLeftText =
    String(Math.floor(pairLeft / 60)).padStart(2, '0') + ':' + String(pairLeft % 60).padStart(2, '0');
  void tick;

  const refreshPair = async () => {
    try {
      setPair(await fetchPairCode());
      setNote(null);
    } catch (err) {
      setNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось создать код' });
    }
  };

  const toggleRemote = async () => {
    setRemoteBusy(true);
    setNote(null);
    try {
      const on = await setHostRemoteAccess(!remoteOn);
      setRemoteOn(on);
      if (on) {
        fallbackRef.current = false;
        await refreshPair();
        if (!lanUrl) {
          try {
            const info = await remoteInfo();
            setLanUrl(info.lanUrl || '');
          } catch {
            /* адрес не определился */
          }
        }
        // Сервер на ПК сам пробрасывает порт в интернет (UPnP); читаем состояние.
        try {
          const st = await fetchHostState();
          if (st?.internet) setInternet(st.internet);
        } catch {
          /* состояние придёт опросом */
        }
        setNote({ ok: true, text: 'Доступ включён — сервер на ПК открывается в интернете' });
      } else {
        setPair(null);
        setInternet({ state: 'off' });
        try {
          setTunnel(await tunnelStop());
        } catch {
          /* туннель уже выключен */
        }
      }
    } catch (err) {
      setNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось изменить доступ' });
    } finally {
      setRemoteBusy(false);
    }
  };

  const startTunnel = async () => {
    setNote(null);
    try {
      setTunnel(await tunnelStart());
    } catch (err) {
      setTunnel({ state: 'error', url: '', error: (err as Error)?.message ?? 'Туннель не поднялся' });
    }
  };

  const stopTunnel = async () => {
    try {
      setTunnel(await tunnelStop());
    } catch {
      /* уже остановлен */
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(pairUrl);
      setNote({ ok: true, text: 'Ссылка скопирована' });
    } catch {
      setNote({ ok: false, text: 'Не удалось скопировать — выдели ссылку и скопируй вручную' });
    }
  };

  const connect = async (rawInput: string) => {
    const raw = rawInput.trim();
    setLinkNote(null);
    if (!raw) {
      setLinkNote({ ok: false, text: 'Вставь ссылку с компьютера или впиши код' });
      return;
    }
    const parsed = parsePairLink(raw);
    const b = String(parsed?.base || base.trim()).replace(/\/+$/, '');
    const code = parsed?.code ?? raw;
    if (!b) {
      setLinkNote({ ok: false, text: 'Нужен адрес компьютера — вставь ссылку целиком или укажи адрес (http://192.168.1.5:8787)' });
      return;
    }
    if (!/^https?:\/\//i.test(b)) {
      setLinkNote({ ok: false, text: 'Адрес компьютера должен начинаться с http:// или https://' });
      return;
    }
    setBusy(true);
    try {
      const res = await claimPair(b, code);
      rememberJoin(b, res.token);
      try {
        localStorage.setItem('panel.pcBase', b);
      } catch {
        /* нет доступа к localStorage */
      }
      setLinkNote({ ok: true, text: 'Компьютер подключён — открываем приложение…' });
      setScanOpen(false);
      window.setTimeout(() => {
        location.hash = '#/app/projects';
        location.reload();
      }, 700);
    } catch (err) {
      setLinkNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось подключиться к компьютеру' });
    } finally {
      setBusy(false);
    }
  };

  const onScanResult = (text: string) => {
    const parsed = parsePairLink(text);
    if (parsed) {
      setBase(parsed.base);
      void connect(text);
      return;
    }
    if (base.trim()) {
      setInput(text);
      void connect(text);
      return;
    }
    setScanOpen(false);
    setInput(text);
    setLinkNote({ ok: false, text: 'В QR нет адреса компьютера — укажи адрес и нажми «Подключиться»' });
  };

  return (
    <div className="cp-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && !remoteBusy && onClose()}>
      <div className="cp-modal" role="dialog" aria-modal="true" aria-label="Подключить телефон">
        <header className="cp-head">
          <div>
            <h2>Подключить телефон</h2>
            <div className="cp-sub">
              {mode === 'host'
                ? 'Project Tor с этого компьютера на телефоне'
                : 'Открыть проекты и модели с компьютера в этой веб-версии'}
            </div>
          </div>
          <button type="button" className="cp-close" onClick={() => !busy && !remoteBusy && onClose()} aria-label="Закрыть">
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
                <span className="cp-label">Доступ с телефона</span>
                <span className="cp-row">
                  <span className={'cp-badge' + (remoteOn ? ' is-on' : '')}>
                    {!remoteOn
                      ? 'выключен'
                      : directUrl
                        ? 'интернет · прямой адрес ПК'
                        : internet?.state === 'checking'
                          ? 'настраиваем интернет…'
                          : tunnelUrl
                            ? 'интернет · резервный туннель'
                            : 'включён'}
                  </span>
                  {remoteOn ? (
                    <button type="button" className="cp-btn ghost sm" data-cp="toggle" disabled={remoteBusy} onClick={() => void toggleRemote()}>
                      Выключить
                    </button>
                  ) : null}
                </span>
              </div>
              {!remoteOn ? (
                <>
                  <p className="cp-note">
                    Project Tor на этом компьютере сам отдаёт веб-версию в интернет: телефон откроет её по защищённой
                    ссылке из любой сети и получит проекты и локальные модели. Доступ включится автоматически.
                  </p>
                  <div className="cp-row">
                    <button type="button" className="cp-btn primary" data-cp="toggle" disabled={remoteBusy} onClick={() => void toggleRemote()}>
                      <Icon name="check" size={16} />
                      {remoteBusy ? 'Включаем…' : 'Включить доступ'}
                    </button>
                  </div>
                  {note ? <div className={'cp-msg ' + (note.ok ? 'is-ok' : 'is-err')}>{note.text}</div> : null}
                </>
              ) : (
                <>
                  <div className="cp-grid">
                    <div className="cp-qr-wrap">
                      {pairUrl ? <QrCode text={pairUrl} size={176} /> : <div className="cp-qr-empty">Готовим ссылку…</div>}
                    </div>
                    <div className="cp-info">
                      <div className="cp-code-row">
                        <span className="cp-label">Код подключения</span>
                        <span className="cp-code" data-cp="code">{pair ? pair.code : '—'}</span>
                        <button type="button" className="cp-btn ghost sm" data-cp="new-code" onClick={() => void refreshPair()}>
                          Новый код
                        </button>
                      </div>
                      <p className="cp-note" data-cp="left">
                        {pair
                          ? pairLeft > 0
                            ? 'Код одноразовый, действует ещё ' + pairLeftText
                            : 'Код устарел — нажми «Новый код»'
                          : 'Готовим код…'}
                      </p>
                      <div className="cp-link-row">
                        <span className="cp-label">Ссылка на хост Project Tor</span>
                        <code className="cp-link" data-cp="link">{pairUrl || '—'}</code>
                        <div className="cp-row">
                          <button type="button" className="cp-btn ghost sm" data-cp="copy" disabled={!pairUrl} onClick={() => void copyLink()}>
                            <Icon name="copy" size={14} />
                            Скопировать ссылку
                          </button>
                        </div>
                      </div>
                      {internet?.state === 'checking' ? (
                        <div className="cp-note" data-cp="internet">
                          <span className="join-spin" /> Открываем порт на роутере (UPnP) — сервер ПК будет доступен из интернета…
                        </div>
                      ) : null}
                      {internet?.state === 'error' ? (
                        <>
                          <div className="cp-msg is-err" data-cp="internet">
                            {internet.error || 'Не удалось открыть порт на роутере'}
                            {tunnelUrl ? ' Включён резервный туннель.' : ''}
                          </div>
                          <div className="cp-row">
                            <button
                              type="button"
                              className="cp-btn ghost sm"
                              data-cp="retry-internet"
                              onClick={async () => {
                                setNote(null);
                                await retryHostInternet();
                                window.setTimeout(() => {
                                  void fetchHostState()
                                    .then((s) => {
                                      if (s?.internet) setInternet(s.internet);
                                    })
                                    .catch(() => undefined);
                                }, 700);
                              }}
                            >
                              <Icon name="redo" size={14} />
                              Повторить проброс порта
                            </button>
                          </div>
                        </>
                      ) : null}
                      <div className="cp-row">
                        {tunnel?.state === 'on' ? (
                          <>
                            <span className="cp-badge is-on">резервный туннель включён</span>
                            <button type="button" className="cp-btn ghost sm" data-cp="tunnel-stop" onClick={() => void stopTunnel()}>
                              <Icon name="close" size={14} />
                              Выключить туннель
                            </button>
                          </>
                        ) : tunnel?.state === 'starting' ? (
                          <button type="button" className="cp-btn ghost sm" data-cp="tunnel-stop" onClick={() => void stopTunnel()}>
                            <span className="join-spin" />
                            Подключаемся к резервному туннелю… (отменить)
                          </button>
                        ) : !directUrl ? (
                          <button type="button" className="cp-btn ghost sm" data-cp="tunnel-start" onClick={() => void startTunnel()}>
                            <Icon name="monitor" size={14} />
                            Резервный туннель
                          </button>
                        ) : null}
                      </div>
                      {tunnel?.state === 'error' ? (
                        <div className="cp-msg is-err">{tunnel.error || 'Туннель не поднялся — попробуй ещё раз'}</div>
                      ) : null}
                    </div>
                  </div>
                  <p className="cp-note">
                    Сервер на этом компьютере сам открывает порт в интернете (UPnP): телефон подключается напрямую к ПК
                    из любой сети. Если роутер не умеет UPnP, автоматически включается резервный туннель.
                  </p>
                  {note ? <div className={'cp-msg ' + (note.ok ? 'is-ok' : 'is-err')} data-cp="note">{note.text}</div> : null}
                </>
              )}
            </>
          ) : null}

          {mode === 'client' ? (
            <>
              <p className="cp-note">
                На компьютере открой Project Tor → «Подключить телефон» (или Настройки → Аккаунт → Связь с компьютером) и
                включи доступ. Затем отсканируй QR камерой или вставь ссылку/код сюда.
              </p>
              <div className="cp-row">
                {canScanQr ? (
                  <button type="button" className="cp-btn" data-cp="scan" disabled={busy} onClick={() => { setLinkNote(null); setScanOpen(true); }}>
                    <Icon name="aim" size={16} />
                    Сканировать QR
                  </button>
                ) : null}
                <button
                  type="button"
                  className="cp-btn ghost"
                  data-cp="paste"
                  onClick={async () => {
                    try {
                      const text = await navigator.clipboard.readText();
                      if (text && text.trim()) {
                        setInput(text.trim());
                        await connect(text.trim());
                      } else setLinkNote({ ok: false, text: 'Буфер обмена пуст' });
                    } catch {
                      setLinkNote({ ok: false, text: 'Вставь ссылку в поле ниже вручную' });
                    }
                  }}
                >
                  <Icon name="copy" size={16} />
                  Вставить ссылку
                </button>
              </div>
              <label className="cp-field">
                <span>Ссылка или код с компьютера</span>
                <input
                  data-cp="input"
                  value={input}
                  placeholder="http://192.168.1.5:8787/#/join?c=… или код"
                  autoCapitalize="characters"
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => {
                    setInput(e.target.value);
                    setLinkNote(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void connect(parsePairLink(input) ? input : input.trim());
                  }}
                />
              </label>
              <label className="cp-field">
                <span>Адрес компьютера (нужен только для кода)</span>
                <input
                  data-cp="base"
                  value={base}
                  placeholder="http://192.168.1.5:8787"
                  onChange={(e) => {
                    setBase(e.target.value);
                    setLinkNote(null);
                  }}
                />
              </label>
              <div className="cp-row">
                <button type="button" className="cp-btn primary" data-cp="connect" disabled={busy || !input.trim()} onClick={() => void connect(input)}>
                  {busy ? 'Подключаем…' : 'Подключиться'}
                  {!busy ? <Icon name="arrowRight" size={16} /> : null}
                </button>
              </div>
              {linkNote ? (
                <div className={'cp-msg ' + (linkNote.ok ? 'is-ok' : 'is-err')} data-cp="note">{linkNote.text}</div>
              ) : null}
            </>
          ) : null}
        </div>
      </div>
      {scanOpen ? <QrScanner onResult={onScanResult} onClose={() => setScanOpen(false)} /> : null}
    </div>
  );
}
