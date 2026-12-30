import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import Icon from './Icon';

/**
 * Сканер QR-кода камерой: открывает камеру, ищет QR в кадрах и отдаёт строку
 * один раз. Нужен в «Аккаунт → Связь с компьютером», чтобы веб-версия на телефоне
 * или в браузере подключилась к ПК по QR из окна «Доступ с телефона».
 */
export default function QrScanner({
  onResult,
  onClose
}: {
  onResult: (text: string) => void;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const resultRef = useRef(onResult);
  resultRef.current = onResult;
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    let timer: number | null = null;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    const cleanup = (): void => {
      if (timer) window.clearTimeout(timer);
      timer = null;
      if (stream) {
        try {
          stream.getTracks().forEach((t) => t.stop());
        } catch {
          /* уже остановлены */
        }
        stream = null;
      }
    };

    const tick = (): void => {
      if (stopped) return;
      const v = videoRef.current;
      if (v && v.readyState >= 2 && ctx) {
        const w = v.videoWidth;
        const h = v.videoHeight;
        if (w > 0 && h > 0) {
          const scale = Math.min(1, 640 / Math.max(w, h));
          canvas.width = Math.max(1, Math.round(w * scale));
          canvas.height = Math.max(1, Math.round(h * scale));
          ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
          const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const qr = jsQR(frame.data, frame.width, frame.height, { inversionAttempts: 'dontInvert' });
          if (qr?.data) {
            stopped = true;
            cleanup();
            resultRef.current(qr.data);
            return;
          }
        }
      }
      timer = window.setTimeout(tick, 200);
    };

    const start = async (): Promise<void> => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Камера недоступна: браузер не даёт к ней доступ (нужен https или localhost).');
        return;
      }
      try {
        // Тыльная камера: сначала строго задняя, затем мягко, затем любая.
        // На части Android «ideal» выбирает фронтальную — поэтому exact первым.
        const variants: MediaTrackConstraints[] = [
          { facingMode: { exact: 'environment' } },
          { facingMode: { ideal: 'environment' } },
          {}
        ];
        let lastErr: unknown = null;
        for (const video of variants) {
          try {
            stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
            if (stream) break;
          } catch (err) {
            lastErr = err;
          }
        }
        if (!stream) throw lastErr ?? new Error('камера недоступна');
        if (stopped) {
          cleanup();
          return;
        }
        const v = videoRef.current;
        if (!v) return;
        v.srcObject = stream;
        try {
          await v.play();
        } catch {
          /* некоторые браузеры проигрывают только по жесту — пробуем дальше */
        }
        setReady(true);
        tick();
      } catch {
        setError('Не удалось открыть камеру — разреши доступ в браузере или впиши код вручную.');
      }
    };
    void start();

    return () => {
      stopped = true;
      cleanup();
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="qr-scan" role="dialog" aria-modal="true" aria-label="Сканирование QR-кода" data-scan="overlay">
      <div className="qr-scan-card">
        <div className="qr-scan-head">
          <span className="qr-scan-title">Наведи камеру на QR-код</span>
          <button className="qr-scan-close" type="button" aria-label="Закрыть" onClick={onClose}>
            <Icon name="close" size={16} />
          </button>
        </div>
        <div className="qr-scan-video-wrap">
          <video ref={videoRef} className="qr-scan-video" playsInline muted />
          <div className="qr-scan-frame" aria-hidden="true" />
          {!ready && !error ? <div className="qr-scan-wait">Включаем камеру…</div> : null}
        </div>
        {error ? (
          <div className="st-note st-note-err" data-scan="error">
            {error}
          </div>
        ) : (
          <p className="st-note">
            QR-код открой на компьютере: Настройки → Аккаунт → Связь с компьютером (или Приложение → Доступ
            с телефона) → «Включить доступ». Ссылка из QR подключит веб-версию к проектам и локальным моделям
            на компьютере.
          </p>
        )}
        <button className="st-btn ghost" type="button" onClick={onClose}>
          Ввести код вручную
        </button>
      </div>
    </div>
  );
}
