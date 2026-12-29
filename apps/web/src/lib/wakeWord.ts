/**
 * Вейк-слово «Проджектор»: постоянное прослушивание микрофона и запуск
 * мини-чата со звонком. Если установлено локальное распознавание речи —
 * слушаем им (работает и в фоне), иначе распознаванием браузера.
 */
import { useEffect, useRef } from 'react';
import { getNotifyPrefs } from './notify';
import { localSttApi, startLocalListener, type LocalListenerHandle } from './stt';

export const WAKE_WORD = 'Проджектор';

/** Как слово может расслышать распознавание речи. */
const WAKE_FORMS = ['проджектор', 'прожектор', 'проектор', 'проджект', 'джектор', 'projector'];

export function normalizeWake(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^a-zа-я]/g, '');
}

/** Найти вейк-слово во фразе и вернуть остаток фразы после него. */
export function splitWakeWord(raw: string): { hit: boolean; rest: string } {
  const text = String(raw || '').trim();
  if (!text) return { hit: false, rest: '' };
  const n = normalizeWake(text);
  const hit = WAKE_FORMS.some((w) => n.includes(w));
  if (!hit) return { hit: false, rest: '' };
  const re = /(про\s*джектор\w*|про\s*жектор\w*|про\s*ектор\w*|проджект\w*|прожектор\w*|джектор\w*|proj\s*ector\w*)/i;
  const m = re.exec(text);
  const rest = m ? text.slice(m.index + m[0].length).replace(/^[\s,.;:!?—–-]+/, '').trim() : '';
  return { hit: true, rest };
}

export type WakeMode = 'off' | 'local' | 'browser' | 'unsupported' | 'error';

export interface WakeOptions {
  /** Вейк-слово включено в настройках. */
  enabled: boolean;
  /** Не слушать (например, уже идёт звонок). */
  paused?: boolean;
  /** Услышали слово: rest — что человек сказал после него. */
  onWake: (rest: string) => void;
  onMode?: (mode: WakeMode, note?: string) => void;
}

interface WakeRec {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((ev: unknown) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop?: () => void;
  abort?: () => void;
}

export function useWakeWord(opts: WakeOptions): void {
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const enabled = Boolean(opts.enabled);
  const paused = Boolean(opts.paused);

  useEffect(() => {
    if (!enabled || paused) {
      optsRef.current.onMode?.('off');
      return;
    }
    let stopped = false;
    let handle: LocalListenerHandle | null = null;
    let rec: WakeRec | null = null;
    let timer = 0;
    let lastTrigger = 0;
    let mode: 'local' | 'browser' = 'local';

    const setMode = (m: WakeMode, note?: string) => {
      if (!stopped) optsRef.current.onMode?.(m, note);
    };

    const stopAll = () => {
      stopped = true;
      window.clearTimeout(timer);
      const h = handle;
      handle = null;
      try {
        h?.stop();
      } catch {
        /* уже остановлен */
      }
      const r = rec;
      rec = null;
      if (r) {
        try {
          r.onresult = null;
          r.onerror = null;
          r.onend = null;
          if (r.abort) r.abort();
          else if (r.stop) r.stop();
        } catch {
          /* уже остановлен */
        }
      }
    };

    const trigger = (rest: string) => {
      if (stopped) return;
      const now = Date.now();
      if (now - lastTrigger < 1500) return;
      lastTrigger = now;
      const cb = optsRef.current.onWake;
      stopAll();
      cb(rest);
    };

    const onText = (text: string) => {
      if (stopped) return;
      const r = splitWakeWord(text);
      if (r.hit) {
        trigger(r.rest);
        return;
      }
      scheduleRestart();
    };

    const scheduleRestart = () => {
      if (stopped) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (stopped || !optsRef.current.enabled || optsRef.current.paused) return;
        if (mode === 'local') startLocal();
        else startBrowser();
      }, 220);
    };

    const startLocal = () => {
      if (stopped) return;
      const p = getNotifyPrefs();
      handle = startLocalListener({
        model: p.sttModel,
        gpu: p.sttGpu,
        denoise: p.noiseSuppression,
        onTranscript: (text) => onText(text),
        onError: (msg, fatal) => {
          if (stopped) return;
          if (fatal) {
            setMode('error', msg);
            stopAll();
            return;
          }
          scheduleRestart();
        }
      });
    };

    const startBrowser = () => {
      if (stopped) return;
      const w = window as unknown as {
        SpeechRecognition?: new () => WakeRec;
        webkitSpeechRecognition?: new () => WakeRec;
      };
      const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
      if (!Ctor) {
        setMode('unsupported');
        stopAll();
        return;
      }
      let r: WakeRec;
      try {
        r = new Ctor();
      } catch {
        setMode('unsupported');
        return;
      }
      rec = r;
      r.lang = 'ru-RU';
      r.interimResults = true;
      r.continuous = true;
      r.maxAlternatives = 1;
      r.onresult = (ev: unknown) => {
        if (stopped) return;
        const e = ev as { results?: ArrayLike<ArrayLike<{ transcript?: string }> & { isFinal?: boolean }>; resultIndex?: number };
        const res = e?.results ?? [];
        const start = Number(e?.resultIndex ?? 0);
        let text = '';
        for (let i = start; i < res.length; i++) {
          const row = res[i];
          const alt = String(row?.[0]?.transcript ?? '');
          text += row?.isFinal ? alt + ' ' : alt;
        }
        const rr = splitWakeWord(text);
        if (rr.hit) trigger(rr.rest);
      };
      r.onerror = (ev: unknown) => {
        if (stopped) return;
        const err = String((ev as { error?: string })?.error ?? '');
        if (err === 'not-allowed' || err === 'service-not-allowed') {
          setMode('error', 'Микрофон запрещён для вейк-слова');
          stopAll();
        }
      };
      r.onend = () => {
        if (rec !== r || stopped) return;
        rec = null;
        scheduleRestart();
      };
      try {
        r.start();
        setMode('browser');
      } catch {
        rec = null;
        scheduleRestart();
      }
    };

    void (async () => {
      try {
        const st = await localSttApi.status();
        const engOk = st.engines
          ? st.engines.whisper || st.engines.sherpa || st.engines.sherpaCuda
          : st.engineInstalled;
        const ready = Boolean(engOk && (st.installedModels?.length ?? 0) > 0);
        if (stopped) return;
        if (ready) {
          mode = 'local';
          setMode('local');
          startLocal();
          return;
        }
      } catch {
        /* локальный сервер недоступен — пробуем распознавание браузера */
      }
      if (stopped) return;
      mode = 'browser';
      startBrowser();
    })();

    return () => {
      stopAll();
    };
  }, [enabled, paused]);
}
