import { useEffect, useState } from 'react';
import { APP_VERSION, isUpdateAvailable, type UpdateManifest } from '@panel/core';
import { checkUpdateCached, tauriInvoke, type UpdateEnv } from '../lib/update';
import { useUpdateInstall } from '../lib/useUpdateInstall';
import Icon from './Icon';

/** Ключ localStorage: какую версию обновления пользователь уже отложил. */
const DISMISS_KEY = 'panel.upd.dismiss';

function offerId(m: UpdateManifest): string {
  return m.version + '|' + (m.build || '');
}

/**
 * Предложение обновиться: при входе в приложение тихо проверяет свежий релиз
 * на GitHub (или файл обновлений на сайте) и, если он новее установленного,
 * показывает внизу плашку с кнопкой «Обновить» (в приложении) или «Скачать».
 */
export default function UpdateBanner({ onOpenSettings }: { onOpenSettings?: () => void }) {
  const build = (window as unknown as { __PANEL_BUILD?: string }).__PANEL_BUILD ?? '—';
  const [offer, setOffer] = useState<{ manifest: UpdateManifest; env: UpdateEnv } | null>(null);
  const [dismissed, setDismissed] = useState('');
  const { job, note, launching, pct, running, start } = useUpdateInstall();
  const canTauri = !!tauriInvoke();

  useEffect(() => {
    try {
      setDismissed(localStorage.getItem(DISMISS_KEY) ?? '');
    } catch {
      /* нет доступа к хранилищу */
    }
    let alive = true;
    void checkUpdateCached()
      .then((res) => {
        if (!alive) return;
        if (isUpdateAvailable({ version: APP_VERSION, build }, res.manifest)) {
          setOffer({ manifest: res.manifest, env: res.env });
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [build]);

  if (!offer) return null;
  const m = offer.manifest;
  const id = offerId(m);
  const busy = running || job?.state === 'running';
  if (dismissed === id && !busy) return null;
  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, id);
    } catch {
      /* нет доступа к хранилищу */
    }
    setDismissed(id);
  };
  const canInstall = canTauri && !!offer.env.canInstall && !!m.installer;
  const title = 'Project Tor ' + m.version + (m.build ? ' · сборка ' + m.build : '');
  const source = m.source === 'github' ? 'GitHub' : 'сайт';
  const displayNote =
    job?.state === 'error' ? 'Не удалось скачать установщик: ' + (job.error ?? 'ошибка') : note;
  return (
    <div className="upd-banner" data-upd="banner" role="status" aria-live="polite">
      <div className="upd-banner-text">
        <span className="upd-banner-title" data-upd="banner-title">
          Доступно обновление
        </span>
        <span className="upd-banner-sub" data-upd="banner-sub">
          {title} · {source}
        </span>
      </div>
      <div className="upd-banner-actions">
        {busy ? (
          <span className="upd-banner-progress" data-upd="banner-progress">
            {launching ? 'Устанавливаем…' : 'Скачиваем… ' + pct + '%'}
          </span>
        ) : canInstall ? (
          <button className="st-btn upd-banner-go" data-upd="banner-install" onClick={() => void start()}>
            <Icon name="download" size={15} />
            Обновить
          </button>
        ) : m.installer ? (
          <a
            className="st-btn upd-banner-go upd-link"
            data-upd="banner-download"
            href={m.installer.url}
            download={m.installer.name || undefined}
            target="_blank"
            rel="noreferrer"
          >
            <Icon name="download" size={15} />
            Скачать
          </a>
        ) : onOpenSettings ? (
          <button className="st-btn upd-banner-go" data-upd="banner-details" onClick={onOpenSettings}>
            Подробнее
          </button>
        ) : null}
        <button className="upd-banner-later" data-upd="banner-later" onClick={dismiss} disabled={busy}>
          Позже
        </button>
      </div>
      {displayNote ? (
        <span className="upd-banner-note" data-upd="banner-note">
          {displayNote}
        </span>
      ) : null}
    </div>
  );
}
