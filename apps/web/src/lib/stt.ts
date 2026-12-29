import { getServerUrl, getToken } from './api';
import { localRequest } from './localModel';
import { adaptFloor, applyNoiseGate, createNoiseGate, micDenoiseConstraints, vadThreshold } from './denoise';

/**
 * Распознавание речи для звонка: локальный Whisper на компьютере (через локальный
 * сервер приложения) с записью микрофона и определением паузы. Если локальный
 * движок не установлен — мини-чат откатывается на системное распознавание.
 */
export type SttEngineId = 'whisper' | 'sherpa';
export type SttGroupId = 'vosk' | 'parakeet' | 'whisper';
export type SttModelId = 'turbo' | 'medium' | 'small' | 'vosk-small' | 'vosk-ru' | 'parakeet' | 'parakeet-ru';

export interface SttModelInfo {
  id: SttModelId;
  engine: SttEngineId;
  group: SttGroupId;
  title: string;
  note: string;
  sizeBytes: number;
}

/** Группы моделей в настройках: от самых быстрых на CPU к самой большой Whisper. */
export const STT_GROUPS: { id: SttGroupId; title: string }[] = [
  { id: 'vosk', title: 'Vosk · русский, очень быстро' },
  { id: 'parakeet', title: 'NVIDIA Parakeet · точно и быстро' },
  { id: 'whisper', title: 'Whisper · медленнее на CPU' }
];

export const STT_MODELS: SttModelInfo[] = [
  {
    id: 'vosk-small',
    engine: 'sherpa',
    group: 'vosk',
    title: 'Vosk · Компактный русский',
    note: 'Самое быстрое распознавание русского на CPU (Vosk Zipformer2 int8): доли секунды на фразу',
    sizeBytes: 26654874
  },
  {
    id: 'vosk-ru',
    engine: 'sherpa',
    group: 'vosk',
    title: 'Vosk · Полный русский',
    note: 'Полная русская модель Vosk: точнее компактной, но всё равно в разы быстрее Whisper',
    sizeBytes: 72458733
  },
  {
    id: 'parakeet',
    engine: 'sherpa',
    group: 'parakeet',
    title: 'NVIDIA Parakeet v3',
    note: 'NeMo Parakeet TDT 0.6B v3 (int8): русский и ещё 24 языка, пунктуация и заглавные; на CPU в разы быстрее Whisper',
    sizeBytes: 671607391
  },
  {
    id: 'parakeet-ru',
    engine: 'sherpa',
    group: 'parakeet',
    title: 'NVIDIA Parakeet Ultra · русский',
    note: 'NeMo Parakeet TDT 0.6B Ultra (int8): дообучен под русский, пунктуация и заглавные; на GPU ещё быстрее',
    sizeBytes: 671607441
  },
  {
    id: 'small',
    engine: 'whisper',
    group: 'whisper',
    title: 'Whisper · Быстрый (small)',
    note: 'Меньше и быстрее большой модели — для слабого компьютера',
    sizeBytes: 190085487
  },
  {
    id: 'medium',
    engine: 'whisper',
    group: 'whisper',
    title: 'Whisper · Средний (medium q5)',
    note: 'Средняя модель Whisper с квантизацией q5 — компромисс качества и скорости',
    sizeBytes: 539212467
  },
  {
    id: 'turbo',
    engine: 'whisper',
    group: 'whisper',
    title: 'Whisper · Точный (large-v3-turbo)',
    note: 'Большая модель Whisper — лучшее качество распознавания, но на CPU считается медленно',
    sizeBytes: 574041195
  }
];

/** Новым установкам — русский Parakeet Ultra: точный и быстрый (на GPU — особенно). */
export const DEFAULT_STT_MODEL: SttModelId = 'parakeet-ru';

export function isSttModel(id: unknown): id is SttModelId {
  return typeof id === 'string' && STT_MODELS.some((m) => m.id === id);
}

export function sttModelInfo(id: string): SttModelInfo | undefined {
  return STT_MODELS.find((m) => m.id === id);
}

export interface LocalSttModelStatus {
  id: string;
  engine?: SttEngineId;
  title: string;
  note: string;
  installed: boolean;
  sizeBytes: number;
}

export interface LocalSttEngines {
  whisper: boolean;
  sherpa: boolean;
  /** sherpa-onnx с CUDA (распознавание на видеокарте NVIDIA). */
  sherpaCuda?: boolean;
}

export interface LocalSttStatus {
  dir: string;
  platform: string;
  /** Хотя бы один движок установлен (совместимость). */
  engineInstalled: boolean;
  engines?: LocalSttEngines;
  models: LocalSttModelStatus[];
  installedModels: string[];
  unsupported?: string;
  /** Есть ли готовая CUDA-сборка sherpa-onnx под эту платформу. */
  cudaAvailable?: boolean;
}

export interface LocalSttJob {
  id: string;
  kind: 'stt';
  label: string;
  received: number;
  total: number;
  state: 'running' | 'done' | 'error';
  error?: string;
}

function normalizeSttStatus(raw: unknown): LocalSttStatus {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<LocalSttStatus>;
  if (!Array.isArray(s.models)) {
    throw new Error('Локальный сервер не умеет распознавать речь — обнови Project Tor до последней сборки');
  }
  const models: LocalSttModelStatus[] = s.models
    .filter((m): m is LocalSttModelStatus => Boolean(m && typeof m === 'object' && typeof (m as LocalSttModelStatus).id === 'string'))
    .map((m) => {
      const eng = (m as { engine?: unknown }).engine;
      return {
        id: m.id,
        ...(eng === 'sherpa' || eng === 'whisper' ? { engine: eng as SttEngineId } : {}),
        title: String(m.title ?? ''),
        note: String(m.note ?? ''),
        installed: Boolean(m.installed),
        sizeBytes: Number(m.sizeBytes ?? 0)
      };
    });
  const installedModels = models.filter((m) => m.installed).map((m) => m.id);
  const rawEngines = (raw && typeof raw === 'object' ? raw : {}) as {
    engines?: { whisper?: unknown; sherpa?: unknown; sherpaCuda?: unknown };
    cudaAvailable?: unknown;
  };
  const engines: LocalSttEngines = rawEngines.engines && typeof rawEngines.engines === 'object'
    ? {
        whisper: Boolean(rawEngines.engines.whisper),
        sherpa: Boolean(rawEngines.engines.sherpa),
        sherpaCuda: Boolean(rawEngines.engines.sherpaCuda)
      }
    : { whisper: Boolean(s.engineInstalled), sherpa: false, sherpaCuda: false };
  return {
    dir: String(s.dir ?? ''),
    platform: String(s.platform ?? ''),
    engineInstalled: Boolean(s.engineInstalled),
    engines,
    models,
    installedModels,
    ...(s.unsupported ? { unsupported: String(s.unsupported) } : {}),
    ...(rawEngines.cudaAvailable !== undefined ? { cudaAvailable: Boolean(rawEngines.cudaAvailable) } : {})
  };
}

export const localSttApi = {
  status: () => localRequest<unknown>('/api/stt/status').then(normalizeSttStatus),
  install: (model: string, gpu = false) =>
    localRequest<LocalSttJob>('/api/stt/install', { method: 'POST', body: JSON.stringify({ model, gpu: Boolean(gpu) }) }),
  job: (id: string) => localRequest<LocalSttJob>('/api/stt/jobs/' + encodeURIComponent(id)),
  /** Распознать WAV (base64) локальной моделью (Whisper / Vosk / Parakeet; gpu — на видеокарте). */
  transcribe: async (audioBase64: string, model?: string, gpu = true): Promise<string> => {
    const base = getServerUrl();
    const token = getToken();
    let res: Response;
    try {
      res = await fetch(base + '/api/stt/transcribe', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(token ? { authorization: 'Bearer ' + token } : {})
        },
        body: JSON.stringify({ audio: audioBase64, model: model ?? '', language: 'ru', gpu: gpu !== false })
      });
    } catch {
      throw new Error('Локальный сервер распознавания не отвечает');
    }
    const text = await res.text();
    let data: { text?: string; error?: string } = {};
    try {
      data = text ? (JSON.parse(text) as { text?: string; error?: string }) : {};
    } catch {
      throw new Error('Локальный сервер вернул неожиданный ответ');
    }
    if (!res.ok) throw new Error(data?.error || 'Распознавание речи не сработало');
    return String(data?.text ?? '').trim();
  }
};

/** Готов ли локальный распознаватель (движок + хотя бы одна модель). */
export async function localSttReady(): Promise<boolean> {
  try {
    const res = await Promise.race([
      localSttApi.status(),
      new Promise<LocalSttStatus>((_, rej) => window.setTimeout(() => rej(new Error('timeout')), 1500))
    ]);
    const engineOk = res?.engines ? res.engines.whisper || res.engines.sherpa || res.engines.sherpaCuda : Boolean(res?.engineInstalled);
    return Boolean(engineOk && Array.isArray(res.installedModels) && res.installedModels.length > 0);
  } catch {
    return false;
  }
}

/* ---------------- запись голоса с определением паузы ---------------- */

function f32ToBytes(chunks: Float32Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const bytes = new Uint8Array(total * 2);
  let off = 0;
  for (const c of chunks) {
    for (let i = 0; i < c.length; i++) {
      let s = c[i];
      s = Math.max(-1, Math.min(1, s));
      const v = s < 0 ? s * 0x8000 : s * 0x7fff;
      bytes[off++] = v & 0xff;
      bytes[off++] = (v >> 8) & 0xff;
    }
  }
  return bytes;
}

/** WAV PCM16 16 кГц моно из записанных кусков. */
export function encodeWav16k(chunks: Float32Array[], sampleRate = 16000): Uint8Array {
  const pcm = f32ToBytes(chunks);
  const out = new Uint8Array(44 + pcm.length);
  const dv = new DataView(out.buffer);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) out[off + i] = s.charCodeAt(i);
  };
  writeStr(0, 'RIFF');
  dv.setUint32(4, 36 + pcm.length, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true);
  dv.setUint32(24, sampleRate, true);
  dv.setUint32(28, sampleRate * 2, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  writeStr(36, 'data');
  dv.setUint32(40, pcm.length, true);
  out.set(pcm, 44);
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + step)) as unknown as number[]);
  }
  return btoa(binary);
}

export interface LocalListenerOptions {
  /** Модель распознавания (parakeet-ru | vosk-small | turbo …). */
  model?: string;
  /** Использовать ли CUDA-движок (если установлен). */
  gpu?: boolean;
  /** Шумоподавление: фильтр и шумовой затвор перед распознаванием (по умолчанию включено). */
  denoise?: boolean;
  /** Режим перебивания: слушаем во время речи агента — порог выше, чтобы не ловить своё эхо. */
  barge?: boolean;
  /** Слушать непрерывно: после каждой фразы не закрывать микрофон, а сразу слушать дальше (перебивание). */
  continuous?: boolean;
  onTranscript: (text: string) => void;
  onError: (message: string, fatal: boolean) => void;
  onState?: (state: 'speech' | 'transcribing') => void;
  /** Текущая громкость микрофона (rms кадра) — для перелива звонка. */
  onLevel?: (rms: number) => void;
}

export interface LocalListenerHandle {
  stop: () => void;
}

/**
 * Слушает микрофон, находит конец фразы по паузе и отправляет запись
 * в локальный Whisper. После одной распознанной фразы останавливается —
 * звонок сам запустит новое прослушивание после ответа агента.
 */
export function startLocalListener(opts: LocalListenerOptions): LocalListenerHandle {
  let stopped = false;
  let stream: MediaStream | null = null;
  let ctx: AudioContext | null = null;
  let processor: ScriptProcessorNode | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let highpass: BiquadFilterNode | null = null;
  let lowpass: BiquadFilterNode | null = null;

  let closed = false;
  const cleanup = () => {
    if (closed) return;
    closed = true;
    try {
      if (processor) processor.disconnect();
    } catch {
      /* уже отключён */
    }
    try {
      if (highpass) highpass.disconnect();
    } catch {
      /* уже отключён */
    }
    try {
      if (lowpass) lowpass.disconnect();
    } catch {
      /* уже отключён */
    }
    try {
      if (source) source.disconnect();
    } catch {
      /* уже отключён */
    }
    try {
      stream?.getTracks().forEach((t) => t.stop());
    } catch {
      /* поток уже закрыт */
    }
    try {
      if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => undefined);
    } catch {
      /* контекст уже закрыт */
    }
    processor = null;
    highpass = null;
    lowpass = null;
    source = null;
    stream = null;
    ctx = null;
  };

  const handle: LocalListenerHandle = {
    stop: () => {
      if (stopped) return;
      stopped = true;
      cleanup();
    }
  };

  const fail = (message: string, fatal: boolean) => {
    if (stopped) return;
    stopped = true;
    cleanup();
    opts.onError(message, fatal);
  };

  void (async () => {
    try {
      const md = navigator.mediaDevices;
      if (!md?.getUserMedia) {
        fail('В этом окне нет доступа к микрофону', true);
        return;
      }
      let media: MediaStream;
      try {
        media = await md.getUserMedia({
          audio: micDenoiseConstraints(opts.denoise !== false)
        });
      } catch (err) {
        const name = String((err as { name?: string })?.name ?? '');
        fail(
          name === 'NotAllowedError' || name === 'SecurityError'
            ? 'Микрофон запрещён — разреши доступ в настройках и позвони снова'
            : 'Микрофон не найден — проверь, что он подключён',
          true
        );
        return;
      }
      if (stopped) {
        media.getTracks().forEach((t) => t.stop());
        return;
      }
      stream = media;
      const W = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
      const AC = W.AudioContext ?? W.webkitAudioContext;
      if (!AC) {
        fail('В этом окне не удалось открыть аудио для распознавания речи', true);
        return;
      }
      const audioCtx = new AC({ sampleRate: 16000 });
      ctx = audioCtx;
      source = audioCtx.createMediaStreamSource(media);
      // Шумоподавление: срезаем низкий гул и высокий шип, дальше кадры проходит шумовой затвор.
      const denoise = opts.denoise !== false;
      let inputNode: AudioNode = source;
      if (denoise) {
        highpass = audioCtx.createBiquadFilter();
        highpass.type = 'highpass';
        highpass.frequency.value = 85;
        highpass.Q.value = 0.7;
        lowpass = audioCtx.createBiquadFilter();
        lowpass.type = 'lowpass';
        lowpass.frequency.value = 7400;
        lowpass.Q.value = 0.7;
        source.connect(highpass);
        highpass.connect(lowpass);
        inputNode = lowpass;
      }
      processor = audioCtx.createScriptProcessor(4096, 1, 1);
      inputNode.connect(processor);
      processor.connect(audioCtx.destination);

      const continuous = !!opts.continuous;
      const CHUNK_MS = 256; // 4096 сэмплов при 16 кГц
      // В режиме перебивания ждём конец фразы быстрее: человек сказал «стоп» — агент должен замолчать.
      const SILENCE_END_MS = continuous ? 420 : 750;
      const MIN_SPEECH_MS = continuous ? 320 : 550;
      const MAX_SPEECH_MS = 12000;
      const preRoll: Float32Array[] = [];
      let segChunks: Float32Array[] = [];
      let inSpeech = false;
      let speechMs = 0;
      let silenceMs = 0;
      let lastLoudIdx = 0;
      let listening = true;
      let calibFrames = 0;
      const calibVals: number[] = [];
      const gate = createNoiseGate();
      let threshold = vadThreshold(gate.floor, !!opts.barge);
      let loudRun = 0;

      // Очередь распознавания: в непрерывном режиме фразы уходят в модель по одной,
      // а микрофон при этом продолжает слушать — пауз в перебивании нет.
      const queue: Float32Array[][] = [];
      let transcribing = false;
      const pumpTranscribe = () => {
        if (transcribing || stopped) return;
        const chunks = queue.shift();
        if (!chunks) return;
        transcribing = true;
        opts.onState?.('transcribing');
        const wav = encodeWav16k(chunks, 16000);
        const b64 = bytesToBase64(wav);
        void localSttApi
          .transcribe(b64, opts.model, opts.gpu)
          .then((text) => {
            if (stopped) return;
            if (text) opts.onTranscript(text);
            else opts.onError('Не расслышал — повтори, пожалуйста', false);
          })
          .catch((err: Error) => {
            if (stopped) return;
            opts.onError(err?.message || 'Не удалось распознать речь', false);
          })
          .finally(() => {
            transcribing = false;
            if (!stopped && queue.length) pumpTranscribe();
          });
      };

      const finalize = () => {
        const chunks = segChunks.slice(0, Math.min(segChunks.length, lastLoudIdx + 3));
        const ms = chunks.length * CHUNK_MS;
        segChunks = [];
        inSpeech = false;
        speechMs = 0;
        silenceMs = 0;
        loudRun = 0;
        if (ms < MIN_SPEECH_MS) return;
        if (!continuous) {
          // Обычное слушание: одна фраза — один запуск слушателя.
          listening = false;
          cleanup();
        }
        queue.push(chunks);
        pumpTranscribe();
      };

      processor.onaudioprocess = (ev: AudioProcessingEvent) => {
        if (stopped || !listening) return;
        const input = ev.inputBuffer.getChannelData(0);
        const frame = new Float32Array(input.length);
        frame.set(input);
        let sum = 0;
        for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i];
        const rms = Math.sqrt(sum / frame.length);
        opts.onLevel?.(rms);
        // Первые ~350 мс обычного слушания — замер тишины, чтобы порог подстроился под микрофон.
        // В перебивании калибровку не делаем: в этих кадрах уже может звучать голос агента или
        // человека — порог бы взлетел и перебивание перестало бы срабатывать.
        if (!continuous && calibFrames < 2) {
          calibFrames += 1;
          calibVals.push(rms);
          if (calibFrames === 2) {
            // Берём тишайший из двух кадров и не даём калибровке задрать порог:
            // если человек заговорил сразу, его же голос не должен «ослепить» слушатель.
            const floor = Math.min(calibVals[0], calibVals[1]);
            gate.floor = Math.max(0.002, Math.min(0.012, floor));
            threshold = vadThreshold(gate.floor, opts.barge);
          }
          return;
        }
        if (!inSpeech) {
          // Фон помещения меняется (вентилятор, улица) — порог речи подстраивается за ним.
          adaptFloor(gate, rms, threshold);
          threshold = vadThreshold(gate.floor, opts.barge);
          // Одиночный щелчок (клавиатура, скрип, хлопок) — не речь: ждём два громких кадра подряд.
          if (rms > threshold) loudRun += 1;
          else loudRun = 0;
          if (denoise) applyNoiseGate(frame, rms, threshold, gate);
          preRoll.push(frame);
          if (preRoll.length > 3) preRoll.shift();
          if (rms > threshold && loudRun >= 2) {
            inSpeech = true;
            speechMs = CHUNK_MS * 2;
            silenceMs = 0;
            segChunks = [...preRoll];
            lastLoudIdx = segChunks.length - 1;
            loudRun = 0;
            opts.onState?.('speech');
          }
          return;
        }
        if (denoise) applyNoiseGate(frame, rms, threshold, gate);
        segChunks.push(frame);
        speechMs += CHUNK_MS;
        if (rms > threshold) {
          silenceMs = 0;
          lastLoudIdx = segChunks.length - 1;
        } else {
          silenceMs += CHUNK_MS;
        }
        if (speechMs >= MAX_SPEECH_MS || (silenceMs >= SILENCE_END_MS && speechMs >= MIN_SPEECH_MS)) {
          finalize();
        }
      };
    } catch (err) {
      fail('Не удалось включить распознавание речи: ' + ((err as Error)?.message ?? 'ошибка'), true);
    }
  })();

  return handle;
}
