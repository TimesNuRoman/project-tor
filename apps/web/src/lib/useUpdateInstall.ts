/**
 * Установка обновления приложения: запуск загрузки установщика, слежение
 * за задачей на локальном сервере и запуск готового установщика.
 */
import { useEffect, useRef, useState } from 'react';
import { updateApi, type UpdateJob } from './update';

export interface UpdateInstallState {
  /** Текущая задача загрузки установщика. */
  job: UpdateJob | null;
  /** Пояснение для пользователя: что происходит сейчас. */
  note: string;
  /** Установщик скачан и запускается. */
  launching: boolean;
  /** Процент загрузки. */
  pct: number;
  /** Идёт загрузка или запуск установщика. */
  running: boolean;
  /** Начать установку обновления. */
  start: (initialNote?: string) => Promise<void>;
  /** Задать пояснение вручную. */
  setNote: (text: string) => void;
}

export function useUpdateInstall(): UpdateInstallState {
  const [job, setJob] = useState<UpdateJob | null>(null);
  const [note, setNote] = useState('');
  const [launching, setLaunching] = useState(false);
  const timer = useRef<number | null>(null);
  const launched = useRef(false);

  const start = async (initialNote = 'Начинаем загрузку установщика…') => {
    setNote(initialNote);
    launched.current = false;
    setLaunching(false);
    try {
      const j = await updateApi.install();
      setJob(j);
    } catch (err) {
      setNote('Не удалось начать установку: ' + ((err as Error)?.message ?? 'ошибка'));
    }
  };

  // следим за загрузкой установщика обновления
  useEffect(() => {
    if (!job || job.state !== 'running') return;
    timer.current = window.setInterval(() => {
      void updateApi
        .job(job.id)
        .then((j) => {
          setJob(j);
          if (j.state === 'done' && j.installerPath && !launched.current) {
            launched.current = true;
            setLaunching(true);
            setNote('Установщик скачан и проверен — запускаем и перезапускаем Project Tor…');
            void updateApi
              .runInstaller(j.installerPath)
              .then((ran) => {
                if (!ran) {
                  launched.current = false;
                  setLaunching(false);
                  setNote('Установщик сохранён: ' + j.installerPath + '. Запусти его вручную, чтобы обновить Project Tor.');
                }
              })
              .catch((err: Error) => {
                launched.current = false;
                setLaunching(false);
                setNote('Не удалось запустить установщик: ' + (err?.message ?? 'ошибка'));
              });
          }
          if (j.state === 'error') {
            launched.current = false;
            setLaunching(false);
          }
        })
        .catch(() => undefined);
    }, 700);
    return () => {
      if (timer.current) window.clearInterval(timer.current);
    };
  }, [job]);

  const pct =
    job?.state === 'running' && job.total ? Math.min(100, Math.round((job.received / job.total) * 100)) : 0;
  return { job, note, launching, pct, running: job?.state === 'running' || launching, start, setNote };
}
