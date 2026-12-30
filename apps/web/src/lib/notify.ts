import { create } from 'zustand';
import {
  clampShape,
  clampSpeed,
  DEFAULT_LOCAL_VOICE,
  DEFAULT_VOICE_SHAPE,
  LOCAL_TTS_VOICES,
  isLocalVoice,
  isTtsEngine,
  isTtsVoice,
  speakNatural,
  stopSpeaking,
  TTS_VOICES,
  withShapeSpeed,
  type TtsEngine,
  type TtsVoiceId,
  type VoiceShape
} from './tts';
import { DEFAULT_STT_MODEL, isSttModel, type SttModelId } from './stt';
import { sendMiniBridge } from './miniBridge';
import { showMiniChat } from './desktopApp';

/**
 * Уведомления в вебе и «звонок» от агента: разрешение браузера, звук
 * (синтез через WebAudio, без внешних файлов), голос, карточка звонка в окне.
 * Настройки запоминаются в localStorage, работают и на сайте, и в приложении.
 */
export type NotifyKind = 'call' | 'done' | 'note';

export interface NotifyPrefs {
  /** Системные уведомления браузера (Notification API). */
  browser: boolean;
  /** Звук: звонок и короткие сигналы. */
  sound: boolean;
  /** Произносить текст звонка голосом. */
  voice: boolean;
  /** Когда агент закончил задачу, а вкладка скрыта — звонить, а не тихо уведомлять. */
  callOnFinish: boolean;
  /** Голос MiniMax. */
  voiceId: TtsVoiceId;
  /** Где синтезировать голос: локальный Piper на компьютере или MiniMax по ключу. */
  ttsEngine: TtsEngine;
  /** Голос Piper: irina | mari | terra | dmitri | denis | ruslan | sushkov. */
  localVoice: string;
  /** Скорость речи: 1 — обычная. */
  speed: number;
  /** «Свой голос»: шесть осей шестиугольника (скорость, тон, яркость, характер, теплота, громкость). */
  voiceShape: VoiceShape;
  /** Модель локального распознавания речи: parakeet-ru | vosk-small | turbo … */
  sttModel: SttModelId;
  /** Распознавать речь на видеокарте (CUDA-движок sherpa-onnx), если он установлен. */
  sttGpu: boolean;
  /** Шумоподавление микрофона в звонке: фильтр и шумовой затвор от фоновых шумов. */
  noiseSuppression: boolean;
  /** Вейк-слово «Проджектор»: открыть мини-чат и начать звонок голосом. */
  wakeWord: boolean;
}

const PREFS_KEY = 'panel.notify.v1';
const DEFAULT_PREFS: NotifyPrefs = {
  browser: true,
  sound: true,
  voice: true,
  callOnFinish: true,
  voiceId: 'female-yujie',
  ttsEngine: 'local',
  localVoice: DEFAULT_LOCAL_VOICE,
  speed: 1,
  voiceShape: [...DEFAULT_VOICE_SHAPE] as VoiceShape,
  sttModel: DEFAULT_STT_MODEL,
  sttGpu: true,
  noiseSuppression: true,
  wakeWord: true
};

function parsePrefs(raw: string | null): NotifyPrefs {
  try {
    const o = raw ? (JSON.parse(raw) as Partial<NotifyPrefs>) : {};
    const speed = clampSpeed(o.speed ?? 1);
    return {
      browser: o.browser !== false,
      sound: o.sound !== false,
      voice: o.voice !== false,
      callOnFinish: o.callOnFinish !== false,
      voiceId: isTtsVoice(o.voiceId) ? o.voiceId : 'female-yujie',
      ttsEngine: isTtsEngine(o.ttsEngine) ? o.ttsEngine : 'local',
      localVoice: isLocalVoice(o.localVoice) ? String(o.localVoice) : DEFAULT_LOCAL_VOICE,
      speed,
      // Старые настройки без шестиугольника: ось скорости берём из ползунка скорости.
      voiceShape: o.voiceShape ? clampShape(o.voiceShape) : withShapeSpeed(DEFAULT_VOICE_SHAPE, speed),
      sttModel: isSttModel(o.sttModel) ? o.sttModel : DEFAULT_STT_MODEL,
      sttGpu: o.sttGpu !== false,
      noiseSuppression: o.noiseSuppression !== false,
      wakeWord: o.wakeWord !== false
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

// Настройки читаются с диска не один раз: окно мини-чата живёт отдельно от
// основного, поэтому смена голоса в настройках должна подхватываться сразу.
let prefsRaw: string | null = null;
let storageOk = true;

function storageRaw(): string | null {
  try {
    return localStorage.getItem(PREFS_KEY);
  } catch {
    storageOk = false;
    return null;
  }
}

function samePrefs(a: NotifyPrefs, b: NotifyPrefs): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Перечитать настройки, если в localStorage что-то поменялось (в т.ч. в другом окне). */
function syncPrefs(force = false): void {
  if (!storageOk) return;
  const raw = storageRaw();
  if (!force && raw === prefsRaw) return;
  prefsRaw = raw;
  const next = parsePrefs(raw);
  if (samePrefs(useNotify.getState().prefs, next)) return;
  useNotify.setState({ prefs: next });
}

export type NotifyPerm = 'unsupported' | 'default' | 'granted' | 'denied';

export function notifyPermission(): NotifyPerm {
  if (typeof Notification === 'undefined') return 'unsupported';
  const p = Notification.permission;
  return p === 'granted' || p === 'denied' ? p : 'default';
}

export interface CallCardData {
  id: string;
  kind: NotifyKind;
  title: string;
  body: string;
  agent?: string;
  at: number;
  /** Готовый запрос для агента: кнопка «Ответить» подставит его в поле ввода чата. */
  replyPrompt?: string;
}

interface NotifyState {
  prefs: NotifyPrefs;
  perm: NotifyPerm;
  card: CallCardData | null;
  showCard: (card: Omit<CallCardData, 'id' | 'at'>) => void;
  dismissCard: () => void;
}

export const useNotify = create<NotifyState>((set) => {
  prefsRaw = storageRaw();
  return {
    prefs: parsePrefs(prefsRaw),
    perm: notifyPermission(),
    card: null,
    showCard: (c) => set({ card: { ...c, id: 'n' + Date.now().toString(36), at: Date.now() } }),
    dismissCard: () => set({ card: null })
  };
});

export function getNotifyPrefs(): NotifyPrefs {
  syncPrefs();
  return useNotify.getState().prefs;
}

export function setNotifyPrefs(patch: Partial<NotifyPrefs>): NotifyPrefs {
  const next = { ...useNotify.getState().prefs, ...patch };
  const raw = JSON.stringify(next);
  try {
    localStorage.setItem(PREFS_KEY, raw);
    prefsRaw = raw;
  } catch {
    /* приватный режим — настройки просто не запомнятся */
    storageOk = false;
  }
  useNotify.setState({ prefs: next });
  return next;
}

/**
 * Системная подсказка для режима звонка: разговорный стиль и род выбранного голоса.
 * Мужской голос (Piper или голос MiniMax) — мужские формы, женский и системный — женские.
 */
export function callVoiceHint(tools = true): string {
  const p = getNotifyPrefs();
  const local = LOCAL_TTS_VOICES.find((x) => x.id === p.localVoice);
  const mm = TTS_VOICES.find((x) => x.id === p.voiceId);
  const male = p.ttsEngine === 'local' ? local?.gender === 'm' : mm?.gender === 'm';
  const voice = male
    ? 'мужским голосом: говори о себе только в мужском роде — «я готов», «я рад», «я сделал», «я понял»; женские формы не используй'
    : 'женским голосом: говори о себе только в женском роде — «я готова», «я рада», «я сделала», «я поняла»; мужские формы не используй';
  const base =
    ' Сейчас режим голосового звонка: отвечай коротко и разговорно, как в живой беседе — 1–3 простых предложения,' +
    ' без списков, разметки, ссылок и блоков кода.' +
    ' Ты говоришь ' + voice + '.' +
    ' Никогда не говори «готово», «сделал», «открыл», «посмотрел», если инструмент не вернул успешный результат:' +
    ' сначала прочитай ответ инструмента (код выхода, ошибку, есть ли снимок) и только потом отвечай.' +
    ' Если инструмент вернул ошибку — честно скажи, что именно не вышло и почему, и попробуй другой способ (другую команду или действие).';
  if (!tools) return base;
  return (
    base +
    ' У тебя есть доступ к компьютеру пользователя: инструмент computer — посмотреть экран (screenshot), кликать и печатать,' +
    ' запускать программы, смотреть открытые окна и выполнять команды в терминале (exec).' +
    ' Если просят посмотреть на экран, открыть программу, нажать, напечатать или выполнить команду — сразу делай это инструментом,' +
    ' не переспрашивай, а потом коротко скажи, что сделал.' +
    ' Если пользователю нужно что-то показать — отчёт, страницу, картинку или файл — вызывай show (page или window:true):' +
    ' содержимое откроется в отдельном окне рядом с мини-чатом, и его будет видно прямо во время звонка.' +
    ' Между шагами, перед вызовом инструмента, говори одну короткую живую фразу о том, что сейчас сделаешь или что уже выяснила' +
    ' (например «Сейчас посмотрю файл» или «Так, теперь проверю терминал»), чтобы в звонке было слышно, чем ты занята.' +
    ' Не называй инструменты и их технические названия, не читай вслух рассуждения и не перечисляй параметры команд.'
  );
}

// Другое окно (мини-чат) сохранило настройки — обновляем себя; возвращаясь в
// окно, тоже сверяемся, если событие storage почему-то не пришло.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === PREFS_KEY || e.key === null) syncPrefs(true);
  });
  window.addEventListener('focus', () => syncPrefs());
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) syncPrefs();
    });
  }
}

export async function requestNotifyPermission(): Promise<NotifyPerm> {
  if (typeof Notification === 'undefined') return 'unsupported';
  try {
    const res = await Notification.requestPermission();
    const perm: NotifyPerm = res === 'granted' || res === 'denied' ? res : 'default';
    useNotify.setState({ perm });
    return perm;
  } catch {
    const perm = notifyPermission();
    useNotify.setState({ perm });
    return perm;
  }
}

// ── Звук: синтез через WebAudio, без внешних файлов ─────────────────────────

let audioCtx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (audioCtx) return audioCtx;
  try {
    const W = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
    const AC = W.AudioContext ?? W.webkitAudioContext;
    if (!AC) return null;
    audioCtx = new AC();
    return audioCtx;
  } catch {
    return null;
  }
}

/** Разблокировать звук после первого касания/клика (политика автозапуска браузеров). */
export function unlockAudio(): void {
  const c = audio();
  if (c && c.state === 'suspended') void c.resume().catch(() => {});
}

function beep(c: AudioContext, freq: number, at: number, dur: number, peak: number): void {
  try {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    const t = c.currentTime + at;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + 0.03);
    gain.gain.setValueAtTime(Math.max(0.0002, peak), t + Math.max(0.05, dur - 0.05));
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(t);
    osc.stop(t + dur + 0.03);
  } catch {
    /* звук не критичен */
  }
}

/** Звук: call — телефонный звонок (две трели × 4), done — готово, note — тихий тик. */
export function playRing(kind: NotifyKind): void {
  if (!getNotifyPrefs().sound) return;
  const c = audio();
  if (!c) return;
  if (c.state === 'suspended') void c.resume().catch(() => {});
  if (kind === 'call') {
    for (let i = 0; i < 4; i++) {
      const base = i * 1.5;
      beep(c, 880, base, 0.34, 0.16);
      beep(c, 1174, base + 0.02, 0.34, 0.1);
      beep(c, 880, base + 0.42, 0.34, 0.16);
      beep(c, 1174, base + 0.44, 0.34, 0.1);
    }
  } else if (kind === 'done') {
    beep(c, 660, 0, 0.16, 0.12);
    beep(c, 880, 0.14, 0.22, 0.12);
  } else {
    beep(c, 740, 0, 0.12, 0.08);
  }
}

/** Произнести текст звонка выбранным движком (локальный Piper или MiniMax, откат на системный). */
export function speakText(text: string): void {
  const p = getNotifyPrefs();
  if (!p.voice || !text) return;
  speakNatural(text.slice(0, 300), {
    engine: p.ttsEngine,
    voice: p.voiceId,
    localVoice: p.localVoice,
    speed: p.speed,
    shape: p.voiceShape
  });
}

export interface NotifyRequest {
  kind?: NotifyKind;
  title?: string;
  body?: string;
  agent?: string;
  tag?: string;
  /** Показать карточку в окне даже при открытой вкладке. */
  card?: boolean;
  /** Запрос агенту, который подставится в чат по кнопке «Ответить» (например, ответить в Telegram). */
  replyPrompt?: string;
}

let browserNote: Notification | null = null;
let noteTimer: number | null = null;

/** Уведомить пользователя: карточка в окне, звук/голос и системное уведомление. */
export function notifyUser(req: NotifyRequest): void {
  const kind: NotifyKind = req.kind ?? 'note';
  const prefs = getNotifyPrefs();
  const agent = req.agent || 'Агент';
  const title = (req.title || (kind === 'call' ? agent + ' звонит' : 'Агент закончил')).slice(0, 90);
  const body = String(req.body ?? '').trim().slice(0, 240);
  const hidden = typeof document !== 'undefined' && document.hidden;
  const showCard = req.card === true || kind === 'call' || hidden;
  if (showCard) {
    useNotify.getState().showCard({ kind, title, body, agent, ...(req.replyPrompt ? { replyPrompt: req.replyPrompt } : {}) });
    if (kind !== 'call') {
      window.setTimeout(() => {
        const cur = useNotify.getState().card;
        if (cur && cur.kind !== 'call' && Date.now() - cur.at >= 6500) useNotify.getState().dismissCard();
      }, 8000);
    }
  }
  if (kind === 'call') {
    playRing('call');
    speakText(body || 'Задача готова, посмотри результат.');
  } else if (kind === 'done') playRing('done');
  else playRing('note');

  if (!prefs.browser) return;
  const perm = notifyPermission();
  useNotify.setState({ perm });
  if (perm !== 'granted') return;
  try {
    if (browserNote) browserNote.close();
    browserNote = new Notification(title, {
      body,
      tag: req.tag ?? 'panel-agent',
      icon: '/favicon.svg',
      badge: '/favicon.svg',
      requireInteraction: kind === 'call',
      silent: true
    });
    browserNote.onclick = () => {
      try {
        window.focus();
        browserNote?.close();
      } catch {
        /* окно уже закрыто */
      }
      answerNotify();
    };
    if (noteTimer) window.clearTimeout(noteTimer);
    if (kind !== 'call') {
      noteTimer = window.setTimeout(() => {
        try {
          browserNote?.close();
        } catch {
          /* уже закрыто */
        }
      }, 9000);
    }
  } catch {
    /* системное уведомление недоступно — остаётся карточка в окне */
  }
}

/** Кнопка «Ответить»: закрыть звонок, открыть чат агента и поставить курсор в поле ввода. */
export function answerNotify(): void {
  const replyPrompt = useNotify.getState().card?.replyPrompt ?? '';
  useNotify.getState().dismissCard();
  stopSpeaking();
  window.dispatchEvent(new CustomEvent('panel:agent-focus'));
  window.setTimeout(() => {
    const mini = location.hash.startsWith('#/mini');
    // В окне мини-чата своё поле ввода и своя шапка — туда не уводим на страницу редактора.
    const input =
      document.querySelector<HTMLTextAreaElement>('.agent-float textarea') ??
      (mini ? document.querySelector<HTMLTextAreaElement>('textarea') : null);
    if (input) {
      input.focus();
    } else if (!mini && !location.hash.startsWith('#/app/editor')) {
      location.hash = '#/app/editor';
    }
    if (replyPrompt) {
      window.setTimeout(() => {
        // Ответ на входящее (Telegram) — всегда в мини-чат, даже если карточка открыта
        // в основном окне: шлём запрос по мосту и показываем мини-чат.
        window.dispatchEvent(new CustomEvent('panel:agent-prefill', { detail: { text: replyPrompt } }));
        void sendMiniBridge({ kind: 'prefill', text: replyPrompt }, { timeoutMs: 300 });
        void showMiniChat();
      }, 90);
    }
  }, 60);
}
