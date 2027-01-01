import { useEffect, useRef, useState } from 'react';
import Icon from './Icon';
import QrCode from './QrCode';
import QrScanner from './QrScanner';
import AccountDevices from './AccountDevices';
import { isDesktopShell } from '../lib/desktopWin';
import {
  claimPair,
  fetchHostState,
  fetchPairCode,
  pairLink,
  getHostSsh,
  rememberJoin,
  retryHostInternet,
  saveHostSsh,
  setHostRemoteAccess,
  type HostInternet,
  type HostSshStatus,
  type PairCode
} from '../lib/remoteAccess';
import { remoteInfo } from '../lib/desktopApp';
import { p2pJoin, p2pLink, peerHostId } from '../lib/p2p';
import { hostP2PStatus, setHostPairCode } from '../lib/p2pHost';

/** Разобрать ссылку вида http://192.168.1.5:8787/#/join?c=КОД или P2P-ссылку с публичного сайта. */
function parsePairLink(raw: string): { base: string; code: string; peer?: string; p2p?: boolean } | null {
  const s = raw.trim();
  if (!/^https?:\/\//i.test(s)) return null;
  try {
    const u = new URL(s);
    const q = u.hash.includes('?') ? u.hash.slice(u.hash.indexOf('?') + 1) : u.search.replace(/^\?/, '');
    const sp = new URLSearchParams(q);
    const c = (sp.get('c') ?? '').trim();
    const p = (sp.get('p') ?? '').trim();
    if (c && (p || sp.get('p2p') === '1')) return { base: u.origin, code: c, peer: p, p2p: true };
    if (c && /(^|\.)(mcode\.io|mcode\.cn|sparkfly\.org)$/i.test(u.hostname)) return { base: u.origin, code: c, p2p: true };
    if (c) return { base: u.origin, code: c };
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
  const [internet, setInternet] = useState<HostInternet | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [tick, setTick] = useState(0);
  // SSH-туннель на свой сервер
  const [sshHost, setSshHost] = useState('');
  const [sshPort, setSshPort] = useState('22');
  const [sshUser, setSshUser] = useState('');
  const [sshPass, setSshPass] = useState('');
  const [sshHasPassword, setSshHasPassword] = useState(false);
  const [sshRemotePort, setSshRemotePort] = useState('');
  const [sshPublicUrl, setSshPublicUrl] = useState('');
  const [sshStatus, setSshStatus] = useState<HostSshStatus | null>(null);
  const [sshBusy, setSshBusy] = useState(false);
  const [sshNote, setSshNote] = useState<{ ok: boolean; text: string } | null>(null);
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
        // Настройки SSH-туннеля (если уже заданы — подставим в поля).
        try {
          const sc = await getHostSsh();
          if (alive) {
            setSshHost(sc.config.host || '');
            setSshPort(String(sc.config.port || 22));
            setSshUser(sc.config.user || '');
            setSshRemotePort(sc.config.remotePort ? String(sc.config.remotePort) : '');
            setSshPublicUrl(sc.config.publicUrl || '');
            setSshHasPassword(!!sc.config.hasPassword);
            setSshStatus(sc.status || null);
          }
        } catch {
          /* SSH-настройки ещё не заданы */
        }
        // Перечитываем состояние: после включения доступа сервер на ПК уже пробрасывает порт.
        try {
          const st2 = await fetchHostState();
          if (alive && st2?.internet) setInternet(st2.internet);
          if (alive && st2?.ssh) setSshStatus(st2.ssh);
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

  // Временный P2P-пир для одноразового кода: по нему телефон с одним кодом найдёт компьютер.
  useEffect(() => {
    if (mode !== 'host' || !remoteOn || !pair?.code) return;
    setHostPairCode(pair.code);
  }, [mode, remoteOn, pair?.code]);

  useEffect(() => () => setHostPairCode(null), []);

  // Обратный отсчёт кода и состояние интернет-доступа ПК (UPnP / SSH-туннель).
  useEffect(() => {
    if (mode !== 'host' || !remoteOn) return;
    const t = window.setInterval(() => {
      setTick((v) => v + 1);
      void fetchHostState()
        .then((st) => {
          if (st?.internet) setInternet(st.internet);
          if (st?.ssh) setSshStatus(st.ssh);
        })
        .catch(() => undefined);
    }, 1500);
    return () => window.clearInterval(t);
  }, [mode, remoteOn]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy && !remoteBusy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, remoteBusy, onClose]);

  const directUrl = internet?.state === 'on' && internet.url ? internet.url : '';
  const pairBase = directUrl || lanUrl;
  const p2pUrl = pair ? p2pLink(peerHostId(), pair.code) : '';
  const directPairUrl = pair && pairBase ? pairLink(pairBase, pair.code) : '';
  const pairUrl = p2pUrl;
  const p2p = hostP2PStatus();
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
        setSshStatus({ state: 'off' });
        setHostPairCode(null);
      }
    } catch (err) {
      setNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось изменить доступ' });
    } finally {
      setRemoteBusy(false);
    }
  };

  const saveSsh = async () => {
    if (sshBusy) return;
    setSshBusy(true);
    setSshNote(null);
    try {
      const res = await saveHostSsh({
        enabled: true,
        host: sshHost.trim(),
        port: Number(sshPort) || 22,
        user: sshUser.trim(),
        ...(sshPass ? { password: sshPass } : {}),
        remotePort: Number(sshRemotePort) || 0,
        publicUrl: sshPublicUrl.trim()
      });
      setSshStatus(res.status || null);
      setSshHasPassword(!!res.config.hasPassword);
      setSshPass('');
      setSshNote({ ok: true, text: 'SSH-туннель подключается…' });
      window.setTimeout(() => {
        void fetchHostState()
          .then((st) => {
            if (st?.internet) setInternet(st.internet);
            if (st?.ssh) setSshStatus(st.ssh);
          })
          .catch(() => undefined);
      }, 600);
    } catch (err) {
      setSshNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось сохранить SSH-настройки' });
    } finally {
      setSshBusy(false);
    }
  };

  const copyText = async (text: string, okText: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setNote({ ok: true, text: okText });
    } catch {
      setNote({ ok: false, text: 'Не удалось скопировать — выдели ссылку и скопируй вручную' });
    }
  };
  const copyLink = () => copyText(pairUrl, 'Ссылка скопирована');
  const goApp = () => {
    location.hash = '#/app/projects';
    location.reload();
  };

  const connect = async (rawInput: string) => {
    const raw = rawInput.trim();
    setLinkNote(null);
    if (!raw) {
      setLinkNote({ ok: false, text: 'Вставь ссылку с компьютера или впиши код' });
      return;
    }
    const parsed = parsePairLink(raw);
    const codeOnly = !parsed && /^[A-Z0-9]{4}-?[A-Z0-9]{4}$/i.test(raw);
    // P2P: ссылка из QR на публичный сайт или один только код (ищем временный пир кода).
    if (parsed?.p2p || codeOnly) {
      setBusy(true);
      try {
        setLinkNote({ ok: true, text: 'Ищем компьютер в сети P2P…' });
        await p2pJoin(parsed?.peer || '', parsed?.code || raw, (s) => setLinkNote({ ok: true, text: s }));
        setLinkNote({ ok: true, text: 'Компьютер подключён — открываем приложение…' });
        setScanOpen(false);
        window.setTimeout(goApp, 700);
        return;
      } catch (err) {
        if (!codeOnly || !base.trim()) {
          setLinkNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось подключиться к компьютеру' });
          return;
        }
        // По P2P не вышло — пробуем прямой адрес компьютера из поля ниже.
      } finally {
        setBusy(false);
      }
    }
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
      window.setTimeout(goApp, 700);
    } catch (err) {
      setLinkNote({ ok: false, text: (err as Error)?.message ?? 'Не удалось подключиться к компьютеру' });
    } finally {
      setBusy(false);
    }
  };

  const onScanResult = (text: string) => {
    const parsed = parsePairLink(text);
    if (parsed) {
      if (!parsed.p2p) setBase(parsed.base);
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
                      : p2p.pair || p2p.stable
                        ? 'включён · P2P'
                        : p2p.error
                          ? 'P2P: ошибка'
                          : 'включаем P2P…'}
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
                        <span className="cp-label">Ссылка для телефона (P2P, из любой сети)</span>
                        <code className="cp-link" data-cp="link">{pairUrl || '—'}</code>
                        <div className="cp-row">
                          <button type="button" className="cp-btn ghost sm" data-cp="copy" disabled={!pairUrl} onClick={() => void copyLink()}>
                            <Icon name="copy" size={14} />
                            Скопировать ссылку
                          </button>
                        </div>
                      </div>
                      <div className="cp-note" data-cp="p2p">
                        {p2p.pair
                          ? 'P2P-канал готов: телефон подключится напрямую по WebRTC (PeerJS), без туннелей и проброса портов.'
                          : p2p.error
                            ? 'P2P-канал не поднялся: ' + p2p.error
                            : 'Поднимаем P2P-канал через PeerJS…'}
                      </div>
                      {directPairUrl ? (
                        <div className="cp-link-row" data-cp="direct">
                          <span className="cp-label">Запасной прямой адрес ПК (Wi-Fi или SSH-туннель)</span>
                          <code className="cp-link">{directPairUrl}</code>
                          <div className="cp-row">
                            <button
                              type="button"
                              className="cp-btn ghost sm"
                              data-cp="copy-direct"
                              onClick={() => void copyText(directPairUrl, 'Прямая ссылка скопирована')}
                            >
                              <Icon name="copy" size={14} />
                              Скопировать
                            </button>
                          </div>
                        </div>
                      ) : null}
                      {internet?.state === 'checking' ? (
                        <div className="cp-note" data-cp="internet">
                          <span className="join-spin" /> Открываем интернет-доступ: SSH-туннель / проброс порта…
                        </div>
                      ) : null}
                      {internet?.state === 'error' ? (
                        <>
                          <div className="cp-msg is-err" data-cp="internet">
                            {internet.error || 'Не удалось открыть доступ из интернета'}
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
                                      if (s?.ssh) setSshStatus(s.ssh);
                                    })
                                    .catch(() => undefined);
                                }, 700);
                              }}
                            >
                              <Icon name="redo" size={14} />
                              Повторить подключение
                            </button>
                          </div>
                        </>
                      ) : null}
                    </div>
                  </div>
                  <p className="cp-note">
                    Основной путь — P2P через WebRTC (бесплатный сигнальный сервер PeerJS): телефон и компьютер соединяются
                    напрямую, без туннелей и проброса портов. Если сеть режет WebRTC, в запасе остаются SSH-туннель на ваш
                    сервер, UPnP-проброс порта и быстрый SSH-туннель localhost.run.
                  </p>
                  <details className="cp-ssh" data-cp="ssh-box">
                    <summary>SSH-туннель на свой сервер</summary>
                    <p className="cp-note">
                      Нужен сервер с SSH (VPS) и проброшенным портом (в sshd — GatewayPorts yes). Укажите хост, логин и
                      пароль или ключ — телефон откроет публичный адрес сервера.
                    </p>
                    <div className="cp-ssh-grid">
                      <label className="cp-field">
                        <span>Сервер (хост)</span>
                        <input data-cp="ssh-host" value={sshHost} placeholder="my.server.ru" spellCheck={false} onChange={(e) => setSshHost(e.target.value)} />
                      </label>
                      <label className="cp-field">
                        <span>SSH-порт</span>
                        <input data-cp="ssh-port" value={sshPort} inputMode="numeric" placeholder="22" onChange={(e) => setSshPort(e.target.value)} />
                      </label>
                      <label className="cp-field">
                        <span>Логин</span>
                        <input data-cp="ssh-user" value={sshUser} placeholder="root" autoCapitalize="none" spellCheck={false} onChange={(e) => setSshUser(e.target.value)} />
                      </label>
                      <label className="cp-field">
                        <span>Пароль{sshHasPassword ? ' (сохранён)' : ''}</span>
                        <input data-cp="ssh-pass" type="password" value={sshPass} placeholder={sshHasPassword ? '••••••••' : 'пароль SSH'} autoComplete="new-password" onChange={(e) => setSshPass(e.target.value)} />
                      </label>
                      <label className="cp-field">
                        <span>Порт на сервере</span>
                        <input data-cp="ssh-remote" value={sshRemotePort} inputMode="numeric" placeholder="как у сервера ПК" onChange={(e) => setSshRemotePort(e.target.value)} />
                      </label>
                      <label className="cp-field">
                        <span>Публичный адрес (необязательно)</span>
                        <input data-cp="ssh-url" value={sshPublicUrl} placeholder="https://my.server.ru" spellCheck={false} onChange={(e) => setSshPublicUrl(e.target.value)} />
                      </label>
                    </div>
                    <div className="cp-row">
                      <button type="button" className="cp-btn primary sm" data-cp="ssh-save" disabled={sshBusy || !sshHost.trim() || !sshUser.trim()} onClick={() => void saveSsh()}>
                        {sshBusy ? 'Подключаем…' : 'Сохранить и подключить'}
                      </button>
                    </div>
                    {sshStatus && sshStatus.state !== 'off' ? (
                      <div className={'cp-msg ' + (sshStatus.state === 'error' ? 'is-err' : 'is-ok')} data-cp="ssh-status">
                        {sshStatus.state === 'error'
                          ? 'SSH: ' + (sshStatus.error || 'не удалось подключиться')
                          : sshStatus.state === 'on'
                            ? 'SSH-туннель работает' + (sshStatus.url ? ': ' + sshStatus.url : '')
                            : 'SSH-туннель подключается…'}
                      </div>
                    ) : null}
                    {sshNote ? <div className={'cp-msg ' + (sshNote.ok ? 'is-ok' : 'is-err')}>{sshNote.text}</div> : null}
                  </details>
                  {note ? <div className={'cp-msg ' + (note.ok ? 'is-ok' : 'is-err')} data-cp="note">{note.text}</div> : null}
                </>
              )}
            </>
          ) : null}

          {mode === 'client' ? (
            <>
              <AccountDevices compact />
              <p className="cp-note">
                Быстрее всего — если на компьютере и этом устройстве выполнен вход в один аккаунт Project Tor: выбери
                компьютер выше и нажми «Подключиться». Либо на компьютере открой Project Tor → «Подключить телефон»
                (или Настройки → Аккаунт → Связь с компьютером), включи доступ и отсканируй QR камерой или вставь
                ссылку/код сюда.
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
                  placeholder="https://projecttor.sparkfly.org/app/#/join?p=…&c=… или код"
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
                <span>Адрес компьютера (запасной вариант по Wi-Fi/туннелю)</span>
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
