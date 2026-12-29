import { getLocalKey, getServerUrl, getToken } from './api';
import { localRequest } from './localModel';

/**
 * Голос звонка: локальный синтез на компьютере (Piper, бесплатно и офлайн)
 * или MiniMax по ключу; при недоступности — системный голос браузера.
 * Скорость речи регулируется для всех движков.
 */
export type TtsEngine = 'local' | 'minimax';
export type TtsVoiceGender = 'f' | 'm';
export type TtsVoiceId =
  | 'Russian_AmbitiousWoman'
  | 'Russian_BrightHeroine'
  | 'female-chengshu'
  | 'female-yujie'
  | 'female-tianmei'
  | 'female-shaonv'
  | 'Russian_ReliableMan'
  | 'Russian_AttractiveGuy'
  | 'male-qn-jingying'
  | 'Russian_HandsomeChildhoodFriend';

/** Голоса MiniMax: русские системные (взрослые и молодые) и классические китайские. */
export const TTS_VOICES: { id: TtsVoiceId; label: string; note: string; gender: TtsVoiceGender }[] = [
  { id: 'Russian_AmbitiousWoman', label: 'Деловая', note: 'взрослый женский голос, уверенный и собранный', gender: 'f' },
  { id: 'Russian_BrightHeroine', label: 'Яркая', note: 'взрослый живой женский голос с характером', gender: 'f' },
  { id: 'female-chengshu', label: 'Зрелая', note: 'взрослый женский голос, ровный и спокойный', gender: 'f' },
  { id: 'female-yujie', label: 'Мягкая', note: 'спокойный женский голос', gender: 'f' },
  { id: 'female-tianmei', label: 'Тёплая', note: 'ласковый женский голос', gender: 'f' },
  { id: 'female-shaonv', label: 'Юная', note: 'молодой женский голос', gender: 'f' },
  { id: 'Russian_ReliableMan', label: 'Надёжный', note: 'взрослый мужской голос, спокойный', gender: 'm' },
  { id: 'Russian_AttractiveGuy', label: 'Обаятельный', note: 'мужской голос, приятный тембр', gender: 'm' },
  { id: 'male-qn-jingying', label: 'Собранный', note: 'уверенный мужской голос', gender: 'm' },
  { id: 'Russian_HandsomeChildhoodFriend', label: 'Молодой', note: 'юношеский мужской голос', gender: 'm' }
];

export type LocalVoiceGender = 'f' | 'm';
export type LocalTtsEngineId = 'piper' | 'kokoro' | 'xtts';

export const LOCAL_TTS_VOICES: {
  id: string;
  title: string;
  character: string;
  gender: LocalVoiceGender;
  engine: LocalTtsEngineId;
}[] = [
  { id: 'irina', title: 'Ирина', character: 'мягкий женский голос', gender: 'f', engine: 'piper' },
  { id: 'mari', title: 'Мари', character: 'тёплый женский голос', gender: 'f', engine: 'piper' },
  { id: 'terra', title: 'Терра', character: 'живой женский голос', gender: 'f', engine: 'piper' },
  { id: 'dmitri', title: 'Дмитрий', character: 'спокойный мужской голос', gender: 'm', engine: 'piper' },
  { id: 'denis', title: 'Денис', character: 'уверенный мужской голос', gender: 'm', engine: 'piper' },
  { id: 'ruslan', title: 'Руслан', character: 'низкий мужской голос', gender: 'm', engine: 'piper' },
  { id: 'sushkov', title: 'Сушков', character: 'тёплый мужской голос', gender: 'm', engine: 'piper' },
  { id: 'kokoro-af-heart', title: 'Heart · женский', character: 'Kokoro 82M, английский (США): мягкий тёплый голос', gender: 'f', engine: 'kokoro' },
  { id: 'kokoro-af-bella', title: 'Bella · женский', character: 'Kokoro 82M, английский (США): выразительный женский голос', gender: 'f', engine: 'kokoro' },
  { id: 'kokoro-af-nicole', title: 'Nicole · женский', character: 'Kokoro 82M, английский (США): спокойный женский голос', gender: 'f', engine: 'kokoro' },
  { id: 'kokoro-bf-emma', title: 'Emma · женский', character: 'Kokoro 82M, английский (Британия): мягкий женский голос', gender: 'f', engine: 'kokoro' },
  { id: 'kokoro-am-michael', title: 'Michael · мужской', character: 'Kokoro 82M, английский (США): ровный мужской голос', gender: 'm', engine: 'kokoro' },
  { id: 'kokoro-am-adam', title: 'Adam · мужской', character: 'Kokoro 82M, английский (США): уверенный мужской голос', gender: 'm', engine: 'kokoro' },
  { id: 'kokoro-am-onyx', title: 'Onyx · мужской', character: 'Kokoro 82M, английский (США): низкий мужской голос', gender: 'm', engine: 'kokoro' },
  { id: 'kokoro-bm-george', title: 'George · мужской', character: 'Kokoro 82M, английский (Британия): спокойный мужской голос', gender: 'm', engine: 'kokoro' },
  { id: 'xtts-ru-f', title: 'Анна · XTTS', character: 'XTTS v2, русский женский голос (клон по образцу)', gender: 'f', engine: 'xtts' },
  { id: 'xtts-ru-m', title: 'Макс · XTTS', character: 'XTTS v2, русский мужской голос (клон по образцу)', gender: 'm', engine: 'xtts' }
];

export const DEFAULT_LOCAL_VOICE = 'irina';
export const SPEED_MIN = 0.7;
export const SPEED_MAX = 1.4;

/**
 * «Свой голос»: шесть осей шестиугольника, которые можно перетягивать точками.
 * Порядок — по часовой стрелке от верхней вершины: скорость, тон, яркость,
 * характер, теплота, громкость. Значение 0..1, середина 0.5 — обычное звучание.
 */
export type VoiceAxisId = 'speed' | 'pitch' | 'brightness' | 'character' | 'warmth' | 'volume';
export type VoiceShape = [number, number, number, number, number, number];

export const VOICE_AXES: { id: VoiceAxisId; label: string; low: string; high: string }[] = [
  { id: 'speed', label: 'Скорость', low: 'медленно', high: 'быстро' },
  { id: 'pitch', label: 'Тон', low: 'низкий', high: 'высокий' },
  { id: 'brightness', label: 'Яркость', low: 'глухо', high: 'звонко' },
  { id: 'character', label: 'Характер', low: 'мягко', high: 'резко' },
  { id: 'warmth', label: 'Теплота', low: 'сухо', high: 'тепло' },
  { id: 'volume', label: 'Громкость', low: 'тихо', high: 'громко' }
];

export const DEFAULT_VOICE_SHAPE: VoiceShape = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5];

/** Привести настройку шестиугольника к шести числам 0..1 (шаг 0.01). */
export function clampShape(raw: unknown): VoiceShape {
  const arr = Array.isArray(raw) ? (raw as unknown[]) : [];
  const out = [0, 1, 2, 3, 4, 5].map((i) => {
    const n = Number(arr[i]);
    if (!Number.isFinite(n)) return 0.5;
    return Math.round(Math.min(1, Math.max(0, n)) * 100) / 100;
  });
  return out as VoiceShape;
}

export function isDefaultVoiceShape(raw: unknown): boolean {
  return clampShape(raw).every((v) => Math.abs(v - 0.5) < 0.005);
}

/** Скорость речи по точке «Скорость»: 0..1 → 0.7..1.4, середина — 1.00. */
export function shapeSpeedAt(v: number): number {
  const n = Number(v);
  const x = Math.min(1, Math.max(0, Number.isFinite(n) ? n : 0.5));
  const s = x <= 0.5 ? SPEED_MIN + (x / 0.5) * (1 - SPEED_MIN) : 1 + ((x - 0.5) / 0.5) * (SPEED_MAX - 1);
  return clampSpeed(s);
}

/** Обратное преобразование: скорость 0.7..1.4 → положение точки 0..1. */
export function shapeFromSpeed(speed: number): number {
  const s = clampSpeed(speed);
  const v = s <= 1 ? ((s - SPEED_MIN) / (1 - SPEED_MIN)) * 0.5 : 0.5 + ((s - 1) / (SPEED_MAX - 1)) * 0.5;
  return Math.round(Math.min(1, Math.max(0, v)) * 100) / 100;
}

/** Заменить ось скорости в настройке шестиугольника (для ползунка скорости). */
export function withShapeSpeed(rawShape: unknown, speed: number): VoiceShape {
  const next = clampShape(rawShape).slice() as VoiceShape;
  next[0] = shapeFromSpeed(speed);
  return next;
}

export interface VoiceTone {
  speed: number;
  /** Сдвиг тона в полутонах: -5..+5. */
  pitch: number;
  /** Множитель высоты голоса при воспроизведении (1 — без сдвига). */
  pitchRatio: number;
  /** Множитель громкости: 0.6..1.4, середина — 1. */
  loud: number;
  /** Полка низов (теплота), дБ: -9..+9. */
  warmth: number;
  /** Полка верхов (яркость), дБ: -9..+9. */
  brightness: number;
  /** Горбинка середины (характер), дБ: -9..+9. */
  character: number;
}

const PITCH_RANGE = 5;
const EQ_RANGE = 9;

/** Параметры звучания по шестиугольнику. */
export function voiceTone(rawShape: unknown, speedOverride?: number): VoiceTone {
  const s = clampShape(rawShape);
  const c = (i: number) => (s[i] - 0.5) * 2;
  const pitch = Math.round(c(1) * PITCH_RANGE);
  return {
    speed: clampSpeed(speedOverride ?? shapeSpeedAt(s[0])),
    pitch,
    pitchRatio: Math.pow(2, pitch / 12),
    loud: Math.round((0.6 + 0.8 * s[5]) * 100) / 100,
    warmth: Math.round(c(4) * EQ_RANGE * 10) / 10,
    brightness: Math.round(c(2) * EQ_RANGE * 10) / 10,
    character: Math.round(c(3) * EQ_RANGE * 10) / 10
  };
}

export function isTtsVoice(id: unknown): id is TtsVoiceId {
  return typeof id === 'string' && TTS_VOICES.some((v) => v.id === id);
}

export function isLocalVoice(id: unknown): boolean {
  return typeof id === 'string' && LOCAL_TTS_VOICES.some((v) => v.id === id);
}

export function isTtsEngine(id: unknown): id is TtsEngine {
  return id === 'local' || id === 'minimax';
}

export function clampSpeed(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 1;
  return Math.min(SPEED_MAX, Math.max(SPEED_MIN, Math.round(n * 100) / 100));
}

/* ---------------- локальный сервер: статус, установка, синтез ---------------- */

export interface LocalVoiceStatus {
  id: string;
  title: string;
  character: string;
  gender?: LocalVoiceGender;
  engine?: LocalTtsEngineId;
  installed: boolean;
}

export interface LocalTtsRuntimeStatus {
  id: string;
  accel: string;
  title: string;
  note: string;
  sizeBytes: number;
  installed: boolean;
}

export interface LocalTtsVariantStatus {
  id: string;
  title: string;
  note: string;
  sizeBytes: number;
  installed: boolean;
}

export interface LocalTtsFamilyStatus {
  title: string;
  note: string;
  defaultVariant: string;
  variants: LocalTtsVariantStatus[];
  installed: boolean;
}

export interface LocalTtsStatus {
  dir: string;
  platform: string;
  engineInstalled: boolean;
  engineSizeBytes: number | null;
  voices: LocalVoiceStatus[];
  unsupported?: string;
  gpu?: { vendor: string; name: string } | null;
  recommendedRuntime?: string | null;
  runtimes?: LocalTtsRuntimeStatus[];
  families?: {
    kokoro?: LocalTtsFamilyStatus;
    xtts?: LocalTtsFamilyStatus;
  };
}

export interface LocalTtsJob {
  id: string;
  kind: 'tts';
  label: string;
  received: number;
  total: number;
  state: 'running' | 'done' | 'error';
  error?: string;
}

function normalizeTtsStatus(raw: unknown): LocalTtsStatus {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<LocalTtsStatus>;
  if (!Array.isArray(s.voices)) {
    throw new Error('Локальный сервер не умеет говорить голосом — обнови Project Tor до последней сборки');
  }
  const voices: LocalVoiceStatus[] = s.voices
    .filter((v): v is LocalVoiceStatus => Boolean(v && typeof v === 'object' && typeof (v as LocalVoiceStatus).id === 'string'))
    .map((v) => {
      const spec = LOCAL_TTS_VOICES.find((x) => x.id === v.id);
      const g = v.gender === 'm' || v.gender === 'f' ? v.gender : spec?.gender;
      const eng = (v as { engine?: unknown }).engine;
      return {
        id: v.id,
        title: String(v.title ?? ''),
        character: String(v.character ?? ''),
        ...(g ? { gender: g } : {}),
        ...(eng === 'piper' || eng === 'kokoro' || eng === 'xtts' ? { engine: eng as LocalTtsEngineId } : {}),
        installed: Boolean(v.installed)
      };
    });
  const runtimes: LocalTtsRuntimeStatus[] = Array.isArray(s.runtimes)
    ? s.runtimes
        .filter((r): r is LocalTtsRuntimeStatus => Boolean(r && typeof r === 'object' && typeof (r as LocalTtsRuntimeStatus).id === 'string'))
        .map((r) => ({
          id: r.id,
          accel: String(r.accel ?? 'cpu'),
          title: String(r.title ?? ''),
          note: String(r.note ?? ''),
          sizeBytes: Number(r.sizeBytes ?? 0),
          installed: Boolean(r.installed)
        }))
    : [];
  return {
    dir: String(s.dir ?? ''),
    platform: String(s.platform ?? ''),
    engineInstalled: Boolean(s.engineInstalled),
    engineSizeBytes: typeof s.engineSizeBytes === 'number' ? s.engineSizeBytes : null,
    voices,
    ...(s.unsupported ? { unsupported: String(s.unsupported) } : {}),
    ...(s.gpu !== undefined ? { gpu: s.gpu } : {}),
    ...(s.recommendedRuntime !== undefined ? { recommendedRuntime: s.recommendedRuntime } : {}),
    ...(s.runtimes !== undefined ? { runtimes } : {}),
    ...(s.families !== undefined ? { families: s.families } : {})
  };
}

export const localTtsApi = {
  status: () => localRequest<unknown>('/api/tts/status').then(normalizeTtsStatus),
  install: (voice: string, opts: { runtime?: string; variant?: string } = {}) =>
    localRequest<LocalTtsJob>('/api/tts/install', {
      method: 'POST',
      body: JSON.stringify({ voice, runtime: opts.runtime ?? '', variant: opts.variant ?? '' })
    }),
  job: (id: string) => localRequest<LocalTtsJob>('/api/tts/jobs/' + encodeURIComponent(id)),
  /** Синтез локальным голосом: возвращает WAV или null при ошибке. */
  speak: async (text: string, voice: string, speed: number): Promise<Blob | null> => {
    try {
      const base = getServerUrl();
      const token = getToken();
      const res = await fetch(base + '/api/tts/speak', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(token ? { authorization: 'Bearer ' + token } : {})
        },
        body: JSON.stringify({ text, voice, speed })
      });
      if (!res.ok) return null;
      const type = res.headers.get('content-type') || '';
      if (!type.startsWith('audio/')) return null;
      return await res.blob();
    } catch {
      return null;
    }
  }
};

/* ---------------- MiniMax TTS ---------------- */

const TTS_URL = 'https://api.minimax.io/v1/t2a_v2';
const TTS_MODELS = ['speech-2.5-hd-preview', 'speech-02-hd'];
const MAX_CACHE = 24;
const MAX_TEXT = 600;

const cache = new Map<string, Blob>();

function cachePut(key: string, blob: Blob): void {
  if (cache.size >= MAX_CACHE) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, blob);
}

function hexToBlob(hex: string): Blob | null {
  try {
    if (!hex || hex.length < 64 || hex.length % 2 !== 0 || /[^0-9a-f]/i.test(hex)) return null;
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    return new Blob([bytes], { type: 'audio/mpeg' });
  } catch {
    return null;
  }
}

/** Сгенерировать речь MiniMax. Возвращает null, если ключа нет или сервис не ответил. */
export async function synthesizeSpeech(
  rawText: string,
  voice: TtsVoiceId = 'female-yujie',
  speed = 1
): Promise<Blob | null> {
  const key = getLocalKey().trim();
  if (!key) return null;
  const text = String(rawText || '').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
  if (!text) return null;
  const sp = Math.round(Math.min(1.6, Math.max(0.6, Number.isFinite(Number(speed)) ? Number(speed) : 1)) * 1000) / 1000;
  const ck = 'mm|' + voice + '|' + sp + '|' + text;
  const hit = cache.get(ck);
  if (hit) return hit;
  for (const model of TTS_MODELS) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30000);
    try {
      const res = await fetch(TTS_URL, {
        method: 'POST',
        signal: ctrl.signal,
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
        body: JSON.stringify({
          model,
          text,
          stream: false,
          language_boost: 'auto',
          voice_setting: { voice_id: voice, speed: sp, vol: 1.0, pitch: 0 },
          audio_setting: { sample_rate: 32000, bitrate: 128000, format: 'mp3', channel: 1 }
        })
      });
      clearTimeout(timer);
      if (!res.ok) continue;
      const data = (await res.json()) as {
        base_resp?: { status_code?: number };
        data?: { audio?: string };
      };
      if (data?.base_resp?.status_code !== 0) continue;
      const blob = hexToBlob(String(data?.data?.audio ?? ''));
      if (!blob) continue;
      cachePut(ck, blob);
      return blob;
    } catch {
      clearTimeout(timer);
      continue;
    }
  }
  return null;
}

/* ---------------- воспроизведение: выбранный движок, затем системный голос ---------------- */

let currentAudio: HTMLAudioElement | null = null;
let currentUrl = '';
let safetyTimer = 0;
let speakSeq = 0;
let playCtxInstance: AudioContext | null = null;
let currentNodes: AudioNode[] = [];

/** Общий AudioContext для тембра «своего голоса» (создаётся только при непустом эквалайзере). */
function playCtx(): AudioContext | null {
  if (playCtxInstance) return playCtxInstance;
  try {
    const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
    const AC = w.AudioContext ?? w.webkitAudioContext;
    if (!AC) return null;
    playCtxInstance = new AC();
    return playCtxInstance;
  } catch {
    return null;
  }
}

function stopCurrentAudio(): void {
  if (safetyTimer) {
    window.clearTimeout(safetyTimer);
    safetyTimer = 0;
  }
  for (const node of currentNodes) {
    try {
      node.disconnect();
    } catch {
      /* уже отключён */
    }
  }
  currentNodes = [];
  const a = currentAudio;
  currentAudio = null;
  if (a) {
    try {
      a.onended = null;
      a.onerror = null;
      a.pause();
      a.removeAttribute('src');
    } catch {
      /* уже остановлено */
    }
  }
  if (currentUrl) {
    try {
      URL.revokeObjectURL(currentUrl);
    } catch {
      /* ссылка уже не нужна */
    }
    currentUrl = '';
  }
}

/** Остановить любую текущую озвучку (локальную, MiniMax и системную). */
export function stopSpeaking(): void {
  speakSeq++;
  stopCurrentAudio();
  try {
    (window as unknown as { speechSynthesis?: SpeechSynthesis }).speechSynthesis?.cancel();
  } catch {
    /* системный синтез недоступен */
  }
}

const FEMALE_NAME =
  /(svetlana|svетлана|milena|yelena|elena|alena|alyona|katya|olga|tanya|dariya|daria|arina|vera|irina|female|женск)/i;
const MALE_NAME =
  /(dmitry|dmitri|pavel|maxim|yuri|ivan|artem|andrey|aleksey|alexey|kirill|oleg|anton|мужск)/i;

/** Лучший русский женский голос из доступных браузеру (откат, если движки недоступны). */
function pickRuFemaleVoice(): SpeechSynthesisVoice | null {
  try {
    if (typeof speechSynthesis === 'undefined') return null;
    const voices = typeof speechSynthesis.getVoices === 'function' ? speechSynthesis.getVoices() : [];
    if (!voices.length) return null;
    let best: SpeechSynthesisVoice | null = null;
    let bestScore = -Infinity;
    for (const v of voices) {
      const name = String(v.name || '');
      const lang = String(v.lang || '');
      const ru = /^ru/i.test(lang);
      const en = /^en/i.test(lang);
      if (!ru && !en) continue;
      let score = 0;
      if (ru) score += 40;
      if (v.localService === false) score += 8;
      if (/natural/i.test(name)) score += 28;
      if (/google/i.test(name)) score += 16;
      if (FEMALE_NAME.test(name)) score += 20;
      if (MALE_NAME.test(name)) score -= 50;
      if (!ru) score -= 10;
      if (score > bestScore) {
        bestScore = score;
        best = v;
      }
    }
    return best;
  } catch {
    return null;
  }
}

export interface SpeakOptions {
  engine?: TtsEngine;
  /** Голос MiniMax. */
  voice?: TtsVoiceId;
  /** Голос Piper (irina | mari | terra | dmitri | denis | ruslan | sushkov). */
  localVoice?: string;
  /** Скорость речи: 1 — обычная, 0.7 — медленно, 1.4 — быстро. */
  speed?: number;
  /** Шестиугольник «свой голос»: скорость, тон, яркость, характер, теплота, громкость. */
  shape?: number[];
  volume?: number;
  /** Вызывается, когда речь закончилась или её остановили извне. */
  onDone?: () => void;
}

/**
 * Произнести текст: выбранный движок (локальный Piper или MiniMax), при неудаче —
 * системный женский голос браузера. Между движками не переключаемся, чтобы не тратить
 * баланс MiniMax без согласия человека.
 */
export function speakNatural(rawText: string, opts: SpeakOptions = {}): void {
  const text = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (!text) {
    opts.onDone?.();
    return;
  }
  const seq = ++speakSeq;
  stopCurrentAudio();
  try {
    (window as unknown as { speechSynthesis?: SpeechSynthesis }).speechSynthesis?.cancel();
  } catch {
    /* нет системного синтеза */
  }
  let finished = false;
  const finish = () => {
    if (finished || seq !== speakSeq) return;
    finished = true;
    stopCurrentAudio();
    opts.onDone?.();
  };

  const tone = voiceTone(opts.shape, opts.speed);
  const speed = tone.speed;
  // Тон меняем воспроизведением, поэтому движок просим говорить быстрее/медленнее,
  // чтобы темп остался прежним.
  const synthSpeed = Math.round(Math.min(1.6, Math.max(0.6, speed / (tone.pitchRatio || 1))) * 1000) / 1000;
  const volume = Math.min(1, (opts.volume ?? 0.95) * tone.loud);

  const startSystem = () => {
    if (seq !== speakSeq) return;
    try {
      const synth = (window as unknown as { speechSynthesis?: SpeechSynthesis }).speechSynthesis;
      const Utter = (window as unknown as { SpeechSynthesisUtterance?: typeof SpeechSynthesisUtterance })
        .SpeechSynthesisUtterance;
      if (!synth || !Utter) {
        finish();
        return;
      }
      const u = new Utter(text.slice(0, 400));
      u.lang = 'ru-RU';
      u.rate = Math.min(2, Math.max(0.5, 1.03 * speed));
      u.pitch = Math.min(2, Math.max(0.5, tone.pitchRatio));
      u.volume = volume;
      const voice = pickRuFemaleVoice();
      if (voice) u.voice = voice;
      u.onend = () => finish();
      u.onerror = () => finish();
      synth.speak(u);
      // Некоторые движки не шлют onend — не даём звонку зависнуть.
      window.setTimeout(() => {
        if (seq === speakSeq && !finished) finish();
      }, 7000 + text.length * 80);
    } catch {
      finish();
    }
  };

  const playBlob = (blob: Blob) => {
    if (seq !== speakSeq) return;
    try {
      const url = URL.createObjectURL(blob);
      const audio = new Audio();
      audio.src = url;
      // Высота голоса: отключаем сохранение тона и играем со сдвигом.
      audio.preservesPitch = false;
      (audio as unknown as { webkitPreservesPitch?: boolean }).webkitPreservesPitch = false;
      audio.playbackRate = Math.min(2, Math.max(0.5, tone.pitchRatio));
      // Тембр (низы, середина, верха) и громкость — цепочкой WebAudio, если есть что менять.
      const eq = Math.abs(tone.warmth) > 0.05 || Math.abs(tone.brightness) > 0.05 || Math.abs(tone.character) > 0.05;
      let chained = false;
      const ctx = eq ? playCtx() : null;
      if (ctx) {
        try {
          if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
          const src = ctx.createMediaElementSource(audio);
          const low = ctx.createBiquadFilter();
          low.type = 'lowshelf';
          low.frequency.value = 240;
          low.gain.value = tone.warmth;
          const mid = ctx.createBiquadFilter();
          mid.type = 'peaking';
          mid.frequency.value = 1300;
          mid.Q.value = 1.1;
          mid.gain.value = tone.character;
          const high = ctx.createBiquadFilter();
          high.type = 'highshelf';
          high.frequency.value = 3200;
          high.gain.value = tone.brightness;
          const gain = ctx.createGain();
          gain.gain.value = volume;
          src.connect(low);
          low.connect(mid);
          mid.connect(high);
          high.connect(gain);
          gain.connect(ctx.destination);
          currentNodes = [src, low, mid, high, gain];
          chained = true;
        } catch {
          chained = false;
        }
      }
      if (!chained) audio.volume = volume;
      currentAudio = audio;
      currentUrl = url;
      const onError = () => {
        if (seq !== speakSeq) return;
        stopCurrentAudio();
        startSystem();
      };
      audio.onended = () => finish();
      audio.onerror = onError;
      const p = audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          if (seq !== speakSeq) return;
          stopCurrentAudio();
          startSystem();
        });
      }
      safetyTimer = window.setTimeout(() => {
        if (seq === speakSeq && !finished) finish();
      }, 14000 + text.length * 95);
    } catch {
      stopCurrentAudio();
      startSystem();
    }
  };

  const engine: TtsEngine = isTtsEngine(opts.engine) ? opts.engine : 'local';
  if (engine === 'minimax') {
    const voice: TtsVoiceId = isTtsVoice(opts.voice) ? opts.voice : 'female-yujie';
    void synthesizeSpeech(text, voice, synthSpeed).then((blob) => {
      if (seq !== speakSeq) return;
      if (blob) playBlob(blob);
      else startSystem();
    });
    return;
  }

  const localVoice: string = isLocalVoice(opts.localVoice) && opts.localVoice ? opts.localVoice : DEFAULT_LOCAL_VOICE;
  const ck = 'local|' + localVoice + '|' + synthSpeed + '|' + text.slice(0, MAX_TEXT);
  const hit = cache.get(ck);
  if (hit) {
    window.setTimeout(() => playBlob(hit), 0);
    return;
  }
  void localTtsApi.speak(text.slice(0, MAX_TEXT), localVoice, synthSpeed).then((blob) => {
    if (seq !== speakSeq) return;
    if (blob) {
      cachePut(ck, blob);
      playBlob(blob);
    } else {
      startSystem();
    }
  });
}
