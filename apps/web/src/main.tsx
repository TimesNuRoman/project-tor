import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import AppTitleBar from './components/AppTitleBar';
import MiniChat from './components/MiniChat';
import DavydPage from './components/DavydPage';
import DavydHost from './components/DavydHost';
import ExportDialog from './components/ExportDialog';
import { LivePage, LiveWindowHost } from './lib/liveWin';
import JoinScreen from './components/JoinScreen';
import NotifyLayer from './components/NotifyLayer';
import { startHostSync } from './lib/hostSync';
import { startAppControl } from './lib/appControl';
import { startCloudFilesAutoSync } from './lib/cloudFiles';
import { startScheduleRunner } from './lib/scheduleRunner';
import { startTelegramNotifier } from './lib/tgNotifier';
import { startIgNotifier } from './lib/igNotifier';
import { setServerUrl } from './lib/api';
import { getP2PCfg, installP2PTransport, isP2PServer } from './lib/p2p';
import { startP2PHostWatch } from './lib/p2pHost';
import { startAccountDeviceWatch } from './lib/accountDevices';
import { installAgentErrorHooks } from './lib/agentErrors';
import { isDesktopShell, isMobileShell } from './lib/desktopWin';
import { installViewportSync } from './lib/viewportSync';
import { installExternalLinks } from './lib/externalLinks';
import { installUiPrefs } from './lib/ui';
import './styles.css';
import './styles/fonts.css';
import './styles/fonts-ui.css';
import './styles/landing.css';
import './styles/projects.css';
import './styles/desktop.css';
import './styles/anim.css';
import './styles/brandbook.css';
import './styles/designcode.css';
import './styles/matte.css';
import './styles/composition.css';
import './styles/backdrops.css';
import './styles/lettering.css';
import './styles/fontgen.css';
import './styles/preview.css';
import './styles/kit.css';
import './styles/storage.css';
import './styles/vm.css';
import './styles/map.css';
import './styles/dev.css';
import './styles/titlebar.css';
import './styles/ask.css';
import './styles/mini.css';
import './styles/remote.css';
import './styles/cloud.css';
import './styles/notify.css';
import './styles/export.css';

type TauriWindow = Window & {
  __TAURI__?: { core?: { invoke: (cmd: string) => Promise<unknown> } };
};

/**
 * В десктопе локальный сервер запускает само приложение (sidecar на свободном порту):
 * спрашиваем адрес и ждём, пока он ответит. В вебе адрес берётся из настроек.
 */
async function desktopBootstrap(): Promise<void> {
  const tauri = (window as TauriWindow).__TAURI__;
  if (!tauri?.core?.invoke) return;
  try {
    const info = (await tauri.core.invoke('server_info')) as { url?: string };
    if (!info?.url) return;
    setServerUrl(info.url);
    for (let i = 0; i < 80; i++) {
      try {
        const res = await fetch(info.url + '/api/health');
        if (res.ok) break;
      } catch {
        /* сервер ещё поднимается */
      }
      await new Promise((r) => setTimeout(r, 250));
    }
  } catch {
    /* остаётся адрес по умолчанию */
  }
}

// Телефон, подключённый к компьютеру по P2P: все запросы к серверу идут через WebRTC-канал.
installP2PTransport();
// Фоновый сбор ошибок агентов: необработанные исключения и отказы промисов.
installAgentErrorHooks();
installViewportSync();
installUiPrefs();
// Внешние ссылки (OAuth Threads/Meta/Telegram, GitHub, релизы) — в системный браузер.
installExternalLinks();

// Окно мини-чата (горячая клавиша): своя шапка, своя вёрстка — без редактора и его шапки.
const isMini = location.hash.startsWith('#/mini');
// Подключение телефона к компьютеру по одноразовому коду (#/join?c=…).
const isJoin = location.hash.startsWith('#/join');
// Отдельное окно просмотра (#/live): отчёты, страницы, картинки и файлы от агента.
const isLive = location.hash.startsWith('#/live');

if (isLive) {
  document.documentElement.classList.add('tor-live');
  void desktopBootstrap().then(() => {
    createRoot(document.getElementById('root')!).render(
      <React.StrictMode>
        <LivePage />
      </React.StrictMode>
    );
  });
} else if (isJoin) {
  createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <JoinScreen />
    </React.StrictMode>
  );
} else if (isMini) {
  document.documentElement.classList.add('tor-mini');
  void desktopBootstrap().then(() => {
    startScheduleRunner();
    // В настольном приложении — своё окно мини-чата, в браузере — тот же
    // интерфейс агентского чата (AgentPanel) без макета.
    const desktopMini = isDesktopShell();
    createRoot(document.getElementById('root')!).render(
      <React.StrictMode>
        {desktopMini ? <MiniChat /> : <DavydPage />}
        <LiveWindowHost />
        <NotifyLayer />
      </React.StrictMode>
    );
  });
} else if (isMobileShell() && !(getP2PCfg() && isP2PServer())) {
  // Приложение на Android без подключённого компьютера: вход по коду с ПК (P2P).
  // После привязки сервером становится P2P-канал, и открывается обычное приложение.
  createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <JoinScreen />
    </React.StrictMode>
  );
} else {
  // В окне Project Tor (Tauri) — своя системная шапка вместо системной рамки:
  // знак и имя слева, кнопки окна справа; веб-версия её не показывает.
  if (isDesktopShell()) {
    document.documentElement.classList.add('tor-desktop');
    const host = document.createElement('div');
    host.id = 'tor-titlebar';
    document.body.prepend(host);
    createRoot(host).render(
      <React.StrictMode>
        <AppTitleBar />
      </React.StrictMode>
    );
  }

  // Ядро приложения слушает мини-чат: проекты, разделы и нажатия по интерфейсу.
  startAppControl();
  void desktopBootstrap().then(() => {
    // На компьютере держим P2P-пир для подключения телефона (если доступ включён).
    if (!isP2PServer()) startP2PHostWatch();
    // Компьютер с включённым доступом публикуется в аккаунте — другие устройства подключаются по аккаунту.
    startAccountDeviceWatch();
    // На компьютере держим проекты синхронными с личным сервером (их видит телефон).
    if (isDesktopShell()) startHostSync();
    // Файлы хранилища сами уходят в облако при входе в аккаунт (если автосинхронизация включена).
    startCloudFilesAutoSync();
    startScheduleRunner();
    startTelegramNotifier();
    startIgNotifier();
    createRoot(document.getElementById('root')!).render(
      <React.StrictMode>
        <App />
        <DavydHost />
        <ExportDialog />
        <LiveWindowHost />
        <NotifyLayer />
      </React.StrictMode>
    );
  });
}
