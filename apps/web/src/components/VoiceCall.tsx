import { useEffect, useId, useRef, useState, type MutableRefObject, type RefObject } from 'react';
import Icon from './Icon';
import { getNotifyPrefs } from '../lib/notify';
import { speakNatural, stopSpeaking } from '../lib/tts';
import { localSttReady, startLocalListener, type LocalListenerHandle } from '../lib/stt';
import { setVoiceCallActive } from '../lib/agent';

/**
 * Голосовой звонок агенту — общий для мини-чата и основного чата приложения:
 * распознавание речи (локальный Whisper или системное), ответы голосом
 * (локальный Piper / MiniMax / системный), перебивание во время речи и таймер.
 */
export type CallPhase = 'idle' | 'listening' | 'thinking' | 'speaking' | 'muted' | 'unsupported';

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives?: number;
  onresult: ((ev: any) => void) | null;
  onerror: ((ev: any) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop?: () => void;
  abort?: () => void;
}

function fmtTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}

/** Текст ответа для озвучки: без разметки, кода и ссылок. */
function speechText(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' Код смотри в чате. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/[*_~>#]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1400);
}

const PHASE_LABEL: Record<CallPhase, string> = {
  idle: '',
  listening: 'Слушаю…',
  thinking: 'Думаю…',
  speaking: 'Говорю…',
  muted: 'Микрофон выключен',
  unsupported: 'Звонок недоступен'
};

/** Текст для сравнения реплик: нижний регистр, без знаков препинания. */
function normSpeech(s: string): string {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-zа-яё0-9\s]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Похоже ли распознанное на эхо собственной речи агента из динамиков. */
function looksLikeEcho(heard: string, spoken: string): boolean {
  const s = normSpeech(spoken);
  if (!s) return false;
  const words = normSpeech(heard).split(' ').filter((w) => w.length > 2);
  if (!words.length) return false;
  const hits = words.filter((w) => s.includes(w)).length;
  // Эхо — когда почти все услышанные слова из речи агента. Если человек успел вставить
  // своё слово («стоп», «подожди») в громкий ответ, доля падает — это перебивание.
  return hits / words.length >= 0.85;
}

const MESH_NODES: [number, number][] = [
  [40, 120], [28, 98], [44, 74], [72, 58], [92, 40], [124, 34], [152, 42], [178, 54],
  [204, 70], [216, 94], [202, 118], [170, 124], [132, 126], [96, 124], [70, 98],
  [106, 86], [140, 78], [174, 94], [106, 110], [152, 106], [134, 56]
];
const MESH_EDGES: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 10], [10, 11], [11, 12], [12, 13], [13, 0],
  [2, 14], [3, 14], [0, 14], [14, 15], [3, 15], [3, 20], [4, 20], [5, 20], [6, 20], [6, 16], [7, 16], [8, 16], [9, 16],
  [8, 17], [9, 17], [10, 17], [10, 19], [11, 19], [12, 19], [13, 18], [12, 18], [14, 18], [15, 18], [15, 16],
  [15, 19], [16, 19], [16, 17], [20, 16], [20, 15], [18, 19], [17, 19]
];
const MESH_CLOUD =
  'M 46 132 C 26 132 14 114 20 96 C 10 74 32 52 56 60 C 66 30 106 14 136 34 C 164 18 202 32 206 62 C 230 66 240 98 222 120 C 216 128 206 132 194 132 Z';

/** Детерминированное «случайное» число 0..1 для искр и пыли. */
function seeded(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Ломаная линия излома камня и вся каменная плита (правая половина облака). */
const STONE_EDGE =
  'M133 0 L138 12 L145 24 L136 34 L128 46 L135 58 L141 70 L131 82 L126 96 L134 108 L139 122 L133 138 L130 160';
const STONE_SLAB = STONE_EDGE + ' L240 160 L240 0 Z';

/** Лучи, расходящиеся от облака, когда агент говорит. */
const RAY_ANGLES = Array.from({ length: 12 }, (_, i) => (i * Math.PI * 2) / 12 + 0.26);

/**
 * Точки контакта шестерни с камнем: при ожидании точило входит в породу
 * слева (центр шестерни в покое x=196, кромка камня на ~25 px левее центра).
 */
const GRIND_TOP = { x: 171, y: 62 };
const GRIND_BOTTOM = { x: 171, y: 98 };

/** Искры из-под зубьев: летят веером влево-вверх и влево-вниз. */
const SPARKS = Array.from({ length: 14 }, (_, i) => {
  const top = i % 2 === 0;
  const c = top ? GRIND_TOP : GRIND_BOTTOM;
  return {
    x: c.x + (seeded(i + 7) - 0.5) * 5,
    y: c.y + (seeded(i + 9) - 0.5) * 4,
    ang: (top ? 1 : -1) * (12 + ((i * 37) % 58)),
    len: 4.5 + ((i * 13) % 6),
    delay: -(((i * 29) % 100) / 100) * 0.5,
    dur: 0.38 + ((i * 7) % 10) / 50
  };
});

/** Каменные осколки, выбитые зубьями. */
const CHIPS = Array.from({ length: 5 }, (_, i) => {
  const top = i % 2 === 0;
  const c = top ? GRIND_TOP : GRIND_BOTTOM;
  return {
    x: c.x - 2,
    y: c.y + (top ? 1 : -1) * 2,
    ang: (top ? 1 : -1) * (16 + ((i * 31) % 42)),
    r: 1.5 + ((i * 5) % 3) * 0.45,
    delay: -(((i * 23) % 100) / 100) * 0.9,
    dur: 0.78 + ((i * 11) % 8) / 40
  };
});

/** Пыль от шлифовки: медленные серые облачка слева от контакта. */
const DUSTS = Array.from({ length: 4 }, (_, i) => {
  const top = i % 2 === 0;
  const c = top ? GRIND_TOP : GRIND_BOTTOM;
  return {
    x: c.x - 4,
    y: c.y + (top ? -2 : 2),
    ang: (top ? 1 : -1) * (8 + ((i * 19) % 26)),
    r: 2.6 + ((i * 13) % 4) * 0.55,
    delay: -(((i * 41) % 100) / 100) * 1.4,
    dur: 1.15 + ((i * 9) % 8) / 40
  };
});

function CallMesh() {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const clipId = 'mc-cloud-' + uid;
  const slabClipId = 'mc-slab-' + uid;
  const cloudLightId = 'mc-cloud-light-' + uid;
  const cloudShadeId = 'mc-cloud-shade-' + uid;
  const cloudShadowId = 'mc-cloud-shadow-' + uid;
  const stoneShadeId = 'mc-stone-shade-' + uid;
  const stoneLightId = 'mc-stone-light-' + uid;
  const gearShadId = 'mc-gear-shadow-' + uid;
  const contactId = 'mc-contact-' + uid;
  const sphereId = 'mc-sphere-' + uid;
  return (
    <svg className="mc-mesh" viewBox="0 0 240 160" aria-hidden="true" focusable="false">
      <defs>
        <clipPath id={clipId}>
          <path d={MESH_CLOUD} />
        </clipPath>
        <clipPath id={slabClipId}>
          <path d={STONE_SLAB} />
        </clipPath>
        {/* Свет сверху-слева и тень снизу — объём облака */}
        <radialGradient id={cloudLightId} cx="0.32" cy="0.2" r="0.85">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.85" />
          <stop offset="0.5" stopColor="#ffffff" stopOpacity="0.3" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={cloudShadeId} x1="0" y1="0.45" x2="0" y2="1">
          <stop offset="0" stopColor="#12161c" stopOpacity="0" />
          <stop offset="1" stopColor="#12161c" stopOpacity="0.16" />
        </linearGradient>
        <radialGradient id={cloudShadowId} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#12161c" stopOpacity="0.22" />
          <stop offset="0.65" stopColor="#12161c" stopOpacity="0.08" />
          <stop offset="1" stopColor="#12161c" stopOpacity="0" />
        </radialGradient>
        {/* Светотень камня поверх фото-фактуры */}
        <linearGradient id={stoneLightId} x1="0" y1="0" x2="0.6" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.35" />
          <stop offset="0.45" stopColor="#ffffff" stopOpacity="0.06" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={stoneShadeId} x1="0.2" y1="0" x2="0.55" y2="1">
          <stop offset="0.3" stopColor="#12161c" stopOpacity="0" />
          <stop offset="1" stopColor="#12161c" stopOpacity="0.42" />
        </linearGradient>
        <radialGradient id={gearShadId} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#12161c" stopOpacity="0.36" />
          <stop offset="0.62" stopColor="#12161c" stopOpacity="0.14" />
          <stop offset="1" stopColor="#12161c" stopOpacity="0" />
        </radialGradient>
        {/* Металлический шарик каркаса: блик сверху-слева, тёмный низ */}
        <radialGradient id={sphereId} cx="0.34" cy="0.26" r="0.8">
          <stop offset="0" stopColor="#f4f7fa" />
          <stop offset="0.28" stopColor="#b3bcc7" />
          <stop offset="0.62" stopColor="#5d6672" />
          <stop offset="0.9" stopColor="#2b3038" />
          <stop offset="1" stopColor="#1c2027" />
        </radialGradient>
        <radialGradient id={contactId} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#fffbe8" />
          <stop offset="0.32" stopColor="#ffd067" />
          <stop offset="0.68" stopColor="#ff8a2a" stopOpacity="0.78" />
          <stop offset="1" stopColor="#ff5a1f" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g className="mc-orb-rays" aria-hidden="true">
        {RAY_ANGLES.map((a, i) => {
          const x1 = 120 + Math.cos(a) * 82;
          const y1 = 84 + Math.sin(a) * 52;
          const x2 = 120 + Math.cos(a) * 96;
          const y2 = 84 + Math.sin(a) * 62;
          return (
            <line
              key={i}
              className="mc-orb-ray"
              x1={x1.toFixed(1)}
              y1={y1.toFixed(1)}
              x2={x2.toFixed(1)}
              y2={y2.toFixed(1)}
              style={{ animationDelay: -((i * 73) % 100) / 100 * 1.1 + 's' }}
            />
          );
        })}
      </g>
      <g className="mc-mesh-cloud-wrap">
        <ellipse className="mc-mesh-cloud-shadow" cx="120" cy="135" rx="94" ry="9" fill={'url(#' + cloudShadowId + ')'} />
        {/* Дымные клубы сгенерированного облака: мягко выступают за контур */}
        <image className="mc-mesh-cloud-wisp is-a" href="/brand/call-cloud.webp" x="-14" y="-12" width="268" height="172" preserveAspectRatio="xMidYMid meet" />
        <image className="mc-mesh-cloud-wisp is-b" href="/brand/call-cloud.webp" x="6" y="2" width="246" height="156" preserveAspectRatio="xMidYMid meet" />
        <path className="mc-mesh-cloud" d={MESH_CLOUD} />
        {/* Пушистый контур облака — по альфе фотографии, без гладкой обводки */}
        <image
          className="mc-mesh-cloud-photo"
          href="/brand/call-cloud.webp"
          x="4"
          y="2"
          width="240"
          height="138"
          preserveAspectRatio="xMidYMid slice"
        />
        <g className="mc-mesh-edges">
          {MESH_EDGES.map(([a, b], i) => {
            const d = 'M' + MESH_NODES[a][0] + ' ' + MESH_NODES[a][1] + 'L' + MESH_NODES[b][0] + ' ' + MESH_NODES[b][1];
            return (
              <g key={i}>
                <path className="mc-mesh-edge" d={d} />
                <path
                  className={'mc-mesh-flow' + (i % 2 ? ' is-rev' : '')}
                  d={d}
                  pathLength={100}
                  style={{ animationDelay: -(((i * 37) % 100) / 100) * 2.6 + 's' }}
                />
              </g>
            );
          })}
        </g>
        <g className="mc-mesh-nodes">
          {MESH_NODES.map(([x, y], i) => (
            <g key={i}>
              <circle className="mc-mesh-node" cx={x} cy={y} r={3.5} fill={'url(#' + sphereId + ')'} />
              <circle
                className="mc-mesh-dot"
                cx={x}
                cy={y}
                r={1.7}
                style={{ animationDelay: -(((i * 53) % 100) / 100) * 2.2 + 's' }}
              />
            </g>
          ))}
        </g>
      </g>
      {/* Правая половина облака «каменеет», пока агент ждёт реплику; когда он думает,
          шестерня вгрызается в камень и постепенно стачивает его — плита уходит вправо. */}
      <g className="mc-orb-stone-wrap" aria-hidden="true">
        <g className="mc-orb-stone">
          <g className="mc-orb-stone-slab">
            {/* Треснувшая каменная глыба лежит на облаке своей неровной кромкой — по альфе фотографии */}
            <image
              className="mc-orb-stone-photo"
              href="/brand/call-stone.webp"
              x="108"
              y="2"
              width="142"
              height="156"
              preserveAspectRatio="xMidYMid meet"
            />
          </g>
        </g>
      </g>
      {/* Объёмная вращающаяся шестерня справа — агент думает и стачивает камень. */}
      <g className="mc-orb-gear" aria-hidden="true">
        <g className="mc-orb-gear-move">
          <ellipse className="mc-orb-gear-shadow" cx="199" cy="117" rx="38" ry="9.5" fill={'url(#' + gearShadId + ')'} />
          {/* Клубы дыма и пыли вокруг точила — как на сгенерированном облаке */}
          <image className="mc-orb-grind-smoke" href="/brand/call-smoke.webp" x="86" y="6" width="152" height="150" preserveAspectRatio="xMidYMid meet" />
          <g className="mc-orb-gear-rot">
            <image
              className="mc-orb-gear-photo"
              href="/brand/call-gear.webp"
              x="163"
              y="47"
              width="66"
              height="66"
              preserveAspectRatio="xMidYMid meet"
            />
          </g>
          {/* Шлифовка: искры, осколки, пыль и раскалённые точки контакта с камнем */}
          <g className="mc-orb-grit">
            {SPARKS.map((s, i) => (
              <g key={'sp' + i} transform={'translate(' + s.x.toFixed(1) + ' ' + s.y.toFixed(1) + ') rotate(' + s.ang + ')'}>
                <line
                  className="mc-orb-spark"
                  x1="0"
                  y1="0"
                  x2={-s.len.toFixed(1)}
                  y2="0"
                  style={{ animationDelay: s.delay.toFixed(2) + 's', animationDuration: s.dur.toFixed(2) + 's' }}
                />
              </g>
            ))}
            {CHIPS.map((c, i) => (
              <g key={'ch' + i} transform={'translate(' + c.x.toFixed(1) + ' ' + c.y.toFixed(1) + ') rotate(' + c.ang + ')'}>
                <g className="mc-orb-chip" style={{ animationDelay: c.delay.toFixed(2) + 's', animationDuration: c.dur.toFixed(2) + 's' }}>
                  <polygon
                    className="mc-orb-chip-spin"
                    points={
                      '0,' + (-c.r).toFixed(1) + ' ' + (-c.r * 1.4).toFixed(1) + ',' + (c.r * 0.6).toFixed(1) + ' ' +
                      (c.r * 0.9).toFixed(1) + ',' + c.r.toFixed(1)
                    }
                    fill={i % 2 ? '#8b95a1' : '#6f7a86'}
                  />
                </g>
              </g>
            ))}
            {DUSTS.map((d, i) => (
              <g key={'du' + i} transform={'translate(' + d.x.toFixed(1) + ' ' + d.y.toFixed(1) + ') rotate(' + d.ang + ')'}>
                <image
                  className="mc-orb-dust"
                  href="/brand/call-smoke.webp"
                  x={(-d.r * 2.6).toFixed(1)}
                  y={(-d.r * 1.9).toFixed(1)}
                  width={(d.r * 5.2).toFixed(1)}
                  height={(d.r * 3.8).toFixed(1)}
                  preserveAspectRatio="xMidYMid meet"
                  style={{ animationDelay: d.delay.toFixed(2) + 's', animationDuration: d.dur.toFixed(2) + 's' }}
                />
              </g>
            ))}
            {[GRIND_TOP.y, GRIND_BOTTOM.y].map((cy, i) => (
              <g key={'ct' + i} className="mc-orb-contact" style={{ animationDelay: i ? '-0.07s' : '0s' }}>
                <circle cx={GRIND_TOP.x} cy={cy} r="10" fill={'url(#' + contactId + ')'} />
                <circle cx={GRIND_TOP.x} cy={cy} r="2.1" fill="#fffdf2" />
              </g>
            ))}
          </g>
        </g>
      </g>
    </svg>
  );
}

export interface VoiceCallOptions {
  /** Модель — подпись в шапке звонка. */
  model: string;
  /** Отправить реплику человека в чат и вернуть текст ответа агента для озвучки. */
  send: (text: string) => Promise<string>;
  /** Можно ли начать звонок (например, чат ещё занят ответом). */
  canStart?: () => boolean;
  /** Звонок завершён — вернуть фокус в поле ввода и т.п. */
  onEnd?: () => void;
}

export interface VoiceCallHandle {
  callState: CallPhase;
  callNote: string;
  interim: string;
  elapsed: number;
  muted: boolean;
  speakOn: boolean;
  inCall: boolean;
  lastUser: string;
  lastAgent: string;
  /** Только что договорил: облако остывает и снова каменеет. */
  settling: boolean;
  orbRef: RefObject<HTMLDivElement | null>;
  activeRef: MutableRefObject<{ active: boolean; muted: boolean; tts: boolean; state: CallPhase }>;
  startCall: () => Promise<void>;
  /** Озвучить короткую фразу агента между шагами (что делает или что выяснил). */
  say: (text: string) => void;
  endCall: () => void;
  toggleMute: () => void;
  toggleTts: () => void;
}

export function useVoiceCall(opts: VoiceCallOptions): VoiceCallHandle {
  const [callState, setCallState] = useState<CallPhase>('idle');
  const [callNote, setCallNote] = useState('');
  const [interim, setInterim] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const [muted, setMuted] = useState(false);
  const [speakOn, setSpeakOn] = useState(true);
  const [lastUser, setLastUser] = useState('');
  const [lastAgent, setLastAgent] = useState('');
  const [settling, setSettling] = useState(false);
  const prevPhaseRef = useRef<CallPhase>('idle');
  const callRef = useRef({ active: false, muted: false, tts: true, state: 'idle' as CallPhase });
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const localSttRef = useRef<LocalListenerHandle | null>(null);
  const localSttModeRef = useRef(false);
  /** Поколение запущенного слушателя: ответы устаревших запусков игнорируем. */
  const localGenRef = useRef(0);
  /** Что агент произносит прямо сейчас — чтобы отличить реплику человека от эха из динамиков. */
  const agentSpeechRef = useRef('');
  const callStartedAt = useRef(0);
  const orbRef = useRef<HTMLDivElement | null>(null);
  const speakPulseRef = useRef(0);
  /** Очередь реплик агента: шаги озвучиваются по одному, финальный ответ — последним. */
  const speechQueueRef = useRef<{ text: string; onDone?: () => void }[]>([]);
  const speechBusyRef = useRef(false);
  /** Громкость голоса из локального слушателя: отдельный захват микрофона ломает распознавание на телефоне. */
  const localLevelRef = useRef(0);
  const sendRef = useRef(opts.send);
  sendRef.current = opts.send;
  const canStartRef = useRef(opts.canStart);
  canStartRef.current = opts.canStart;
  const onEndRef = useRef(opts.onEnd);
  onEndRef.current = opts.onEnd;

  const inCall = callState !== 'idle';

  // Амплитуда голоса (0..1): из микрофона при прослушивании, из слогов озвучки при ответе.
  useEffect(() => {
    if (!inCall) return;
    let raf = 0;
    let lv = 0;
    const t0 = performance.now();
    const tick = () => {
      const now = performance.now() - t0;
      const st = callRef.current.state;
      let mic = 0;
      if (localSttModeRef.current) {
        mic = localLevelRef.current;
        localLevelRef.current *= 0.86;
      }
      speakPulseRef.current = Math.max(0, speakPulseRef.current - 0.045);
      let target = 0;
      if (st === 'listening') {
        target = Math.max(mic, 0.14 + 0.07 * Math.sin(now / 240));
      } else if (st === 'speaking') {
        target = Math.max(
          speakPulseRef.current,
          0.34 + 0.24 * Math.abs(Math.sin(now / 150)) * (0.62 + 0.38 * Math.sin(now / 520))
        );
      } else if (st === 'thinking') {
        target = 0.2 + 0.1 * Math.sin(now / 360);
      }
      lv += (target - lv) * 0.22;
      orbRef.current?.style.setProperty('--lv', lv.toFixed(3));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [inCall]);

  // Таймер звонка
  useEffect(() => {
    if (!inCall) return;
    const iv = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - callStartedAt.current) / 1000));
    }, 500);
    return () => window.clearInterval(iv);
  }, [inCall]);

  // Уход со страницы во время звонка — гасим звук и микрофон.
  useEffect(() => {
    return () => {
      setVoiceCallActive(false);
      stopSpeaking();
      try {
        localSttRef.current?.stop();
      } catch {
        /* уже остановлено */
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setCallPhase = (phase: CallPhase) => {
    callRef.current.state = phase;
    setCallState(phase);
  };

  // Агент договорил (речь → слушание/пауза): облако на миг «застывает» —
  // каменная половина возвращается на место, перелив гаснет.
  useEffect(() => {
    const prev = prevPhaseRef.current;
    prevPhaseRef.current = callState;
    if (prev === 'speaking' && callState === 'listening') {
      setSettling(true);
      const t = window.setTimeout(() => setSettling(false), 950);
      return () => window.clearTimeout(t);
    }
    if (callState !== 'listening') setSettling(false);
  }, [callState]);

  // Прослушивание «своего голоса» из настроек перебивает речь агента: возвращаемся к слушанию.
  useEffect(() => {
    const onPreview = () => {
      if (callRef.current.active && callRef.current.state === 'speaking') setCallPhase('listening');
    };
    window.addEventListener('panel:voice-preview', onPreview);
    return () => window.removeEventListener('panel:voice-preview', onPreview);
  }, []);

  const stopRecognition = () => {
    localGenRef.current += 1;
    const local = localSttRef.current;
    localSttRef.current = null;
    localLevelRef.current = 0;
    if (local) local.stop();
    const rec = recRef.current;
    recRef.current = null;
    if (!rec) return;
    try {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      if (rec.abort) rec.abort();
      else if (rec.stop) rec.stop();
    } catch {
      /* уже остановлено */
    }
  };

  const speakText = (raw: string, onDone: () => void) => {
    const text = speechText(raw);
    if (!text) {
      window.setTimeout(onDone, 40);
      return;
    }
    speakPulseRef.current = 1;
    agentSpeechRef.current = text;
    // Естественный женский голос с откатом на системный синтез.
    // Всплеск перелива сети на каждый слог озвучки идёт по общему ритму.
    const pulse = window.setInterval(() => {
      speakPulseRef.current = 1;
    }, 130);
    const prefs = getNotifyPrefs();
    speakNatural(text, {
      engine: prefs.ttsEngine,
      voice: prefs.voiceId,
      localVoice: prefs.localVoice,
      speed: prefs.speed,
      shape: prefs.voiceShape,
      onDone: () => {
        window.clearInterval(pulse);
        agentSpeechRef.current = '';
        onDone();
      }
    });
  };

  /** Оборвать текущую и ожидающую озвучку (перебили, завершили звонок, выключили голос). */
  const cancelSpeech = () => {
    speechQueueRef.current = [];
    speechBusyRef.current = false;
    stopSpeaking();
  };

  const pumpSpeech = () => {
    if (speechBusyRef.current) return;
    const next = speechQueueRef.current.shift();
    if (!next) return;
    speechBusyRef.current = true;
    speakText(next.text, () => {
      speechBusyRef.current = false;
      next.onDone?.();
      if (callRef.current.active && speechQueueRef.current.length) pumpSpeech();
    });
  };

  /**
   * Озвучить фразу агента между шагами: «Сейчас посмотрю файл» и т.п.
   * Работает во время thinking/speaking, пока идёт звонок и включена озвучка.
   */
  const say = (raw: string) => {
    if (!callRef.current.active || !callRef.current.tts || callRef.current.muted) return;
    const phase = callRef.current.state;
    if (phase !== 'thinking' && phase !== 'speaking') return;
    const text = speechText(raw);
    if (!text) return;
    setLastAgent(text);
    const q = speechQueueRef.current;
    // Не копим длинную очередь шагов: если агент сыплет ими быстро, оставляем последний.
    if (q.length >= 2) q.splice(0, q.length - 1);
    q.push({ text });
    pumpSpeech();
  };

  const afterSpeak = () => {
    if (!callRef.current.active) return;
    if (callRef.current.muted) {
      setCallPhase('muted');
      return;
    }
    // Если агента перебили, фаза уже сменилась — слушание запустит сама реплика человека.
    if (callRef.current.state !== 'speaking') return;
    startListening();
  };

  /** Человек заговорил во время речи агента: остановить озвучку и дать слово ему. */
  const interruptForUser = () => {
    if (!callRef.current.active || callRef.current.state !== 'speaking') return;
    setCallPhase('listening'); // до stopSpeaking, чтобы afterSpeak не перезапустил слушание
    cancelSpeech();
    setInterim('');
  };

  const voiceSend = async (text: string) => {
    if (!callRef.current.active) return;
    setInterim('');
    setCallPhase('thinking');
    setLastUser(text);
    const reply = await sendRef.current(text);
    if (!callRef.current.active) return;
    const clean = reply.trim() || 'Не удалось получить ответ.';
    setLastAgent(clean);
    if (!callRef.current.tts) {
      // Озвучка выключена — сразу снова слушаем ответ человека.
      if (callRef.current.muted) setCallPhase('muted');
      else startListening();
      return;
    }
    setCallPhase('speaking');
    // Слушаем и во время речи агента — человек может перебить.
    if (localSttModeRef.current) startLocalListening(true);
    else startListening(true);
    // Недосказанные шаги заменяем финальным ответом; если шаг сейчас звучит — ответ начнётся сразу после него.
    speechQueueRef.current = [];
    speechQueueRef.current.push({
      text: clean,
      onDone: () => {
        if (callRef.current.active) afterSpeak();
      }
    });
    pumpSpeech();
  };
  const voiceSendRef = useRef(voiceSend);
  voiceSendRef.current = voiceSend;

  function startLocalListening(barge = false) {
    if (!callRef.current.active) return;
    if (callRef.current.muted) {
      setCallPhase('muted');
      return;
    }
    stopRecognition();
    const gen = localGenRef.current;
    if (!barge) {
      setCallNote('');
      setCallPhase('listening');
    }
    const prefs = getNotifyPrefs();
    const handle = startLocalListener({
      model: prefs.sttModel,
      gpu: prefs.sttGpu,
      denoise: prefs.noiseSuppression,
      barge,
      // В перебивании слушаем непрерывно: микрофон не пересоздаётся после каждой фразы
      // или эха, поэтому человек может перебить агента в любой момент.
      continuous: barge,
      onLevel: (rms) => {
        if (gen !== localGenRef.current) return;
        localLevelRef.current = Math.min(1, rms * 9);
      },
      onState: (st) => {
        if (gen !== localGenRef.current) return;
        if (!callRef.current.active) return;
        if (st === 'transcribing' && callRef.current.state !== 'speaking') {
          setInterim('');
          setCallPhase('thinking');
        }
      },
      onTranscript: (text) => {
        if (gen !== localGenRef.current) return;
        if (!callRef.current.active) return;
        // Эхо голоса агента из динамиков — не перебивание: слушаем дальше.
        if (callRef.current.state === 'speaking' && looksLikeEcho(text, agentSpeechRef.current)) {
          setInterim('');
          return;
        }
        // Реплика человека: гасим слушатель, агент замолкает (interruptForUser) и отвечает.
        localGenRef.current += 1;
        const h = localSttRef.current;
        localSttRef.current = null;
        try {
          h?.stop();
        } catch {
          /* уже остановлен */
        }
        interruptForUser();
        setInterim('');
        setCallNote('');
        void voiceSendRef.current(text);
      },
      onError: (message, fatal) => {
        if (gen !== localGenRef.current) return;
        if (!callRef.current.active) return;
        if (fatal) {
          localGenRef.current += 1;
          localSttRef.current = null;
          setInterim('');
          setCallNote(message);
          setCallPhase('unsupported');
          return;
        }
        // Пока агент говорит, непрерывный слушатель сам продолжает слушать: тишина в
        // микрофоне или сбой распознавания не повод пересоздавать его и терять перебивание.
        if (barge && callRef.current.state === 'speaking') return;
        localGenRef.current += 1;
        localSttRef.current = null;
        setInterim('');
        setCallNote(message);
        setCallPhase('listening');
        window.setTimeout(() => {
          if (callRef.current.active && callRef.current.state === 'listening' && !callRef.current.muted) {
            startListening();
          }
        }, 400);
      }
    });
    localSttRef.current = handle;
  }

  function startListening(barge = false): boolean {
    if (!callRef.current.active) return false;
    if (callRef.current.muted) {
      setCallPhase('muted');
      return false;
    }
    if (localSttModeRef.current) {
      startLocalListening(barge);
      return true;
    }
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) {
      if (barge) return false; // во время речи не рушим звонок: просто не слушаем
      setCallNote('В этом окне нет распознавания речи. Открой Project Tor в Chrome или Edge — или пиши текстом.');
      setCallPhase('unsupported');
      return false;
    }
    stopRecognition();
    let rec: SpeechRecognitionLike;
    try {
      rec = new Ctor();
    } catch {
      if (barge) return false;
      setCallNote('Не удалось включить микрофон.');
      setCallPhase('unsupported');
      return false;
    }
    let started = false;
    rec.lang = 'ru-RU';
    rec.interimResults = true;
    rec.continuous = true;
    rec.maxAlternatives = 1;
    recRef.current = rec;
    rec.onresult = (ev: any) => {
      if (!callRef.current.active) return;
      const phase = callRef.current.state;
      if (phase !== 'listening' && phase !== 'speaking') return;
      let interimText = '';
      let finalText = '';
      const res = ev?.results ?? [];
      const start = Number(ev?.resultIndex ?? 0);
      for (let i = start; i < res.length; i++) {
        const r = res[i];
        const alt = String(r?.[0]?.transcript ?? '');
        if (r?.isFinal) finalText += alt;
        else interimText += alt;
      }
      if (phase === 'speaking') {
        // Агент говорит: слушаем только чтобы услышать, что человек его перебивает.
        const heard = (finalText || interimText).trim();
        if (!heard) return;
        if (looksLikeEcho(heard, agentSpeechRef.current)) return;
        if (interimText.trim()) {
          if (callRef.current.state === 'speaking') interruptForUser();
          setInterim(interimText.trim());
        }
        if (finalText.trim()) {
          const text = finalText.trim();
          stopRecognition();
          interruptForUser();
          setInterim('');
          void voiceSendRef.current(text);
        }
        return;
      }
      if (interimText.trim()) setInterim(interimText.trim());
      if (finalText.trim()) {
        const text = finalText.trim();
        stopRecognition();
        setInterim('');
        void voiceSendRef.current(text);
      }
    };
    rec.onerror = (ev: any) => {
      if (!callRef.current.active) return;
      // Ошибки фонового слушания во время речи не должны ронять звонок.
      if (callRef.current.state === 'speaking') return;
      const err = String(ev?.error ?? '');
      if (err === 'not-allowed' || err === 'service-not-allowed') {
        stopRecognition();
        setCallNote('Микрофон запрещён — разреши доступ в настройках браузера и позвони снова.');
        setCallPhase('unsupported');
      } else if (err === 'audio-capture') {
        stopRecognition();
        setCallNote('Микрофон не найден — проверь, что он подключён.');
        setCallPhase('unsupported');
      }
      // no-speech / aborted / network — onend перезапустит прослушивание
    };
    rec.onend = () => {
      if (recRef.current !== rec) return;
      recRef.current = null;
      if (!callRef.current.active || callRef.current.muted) return;
      const phase = callRef.current.state;
      if (phase === 'listening') {
        window.setTimeout(() => {
          if (callRef.current.active && callRef.current.state === 'listening' && !callRef.current.muted) startListening();
        }, 150);
      } else if (phase === 'speaking') {
        // В звонке распознавание браузера перезапускаем почти сразу — пауза не должна
        // съедать начало реплики человека, которой он перебивает агента.
        window.setTimeout(() => {
          if (callRef.current.active && callRef.current.state === 'speaking' && !callRef.current.muted) startListening(true);
        }, 80);
      }
    };
    if (!barge) setCallPhase('listening');
    try {
      rec.start();
      started = true;
    } catch {
      /* уже запущено — следующий onend перезапустит */
    }
    return started;
  }

  const startCall = async () => {
    if (callRef.current.active) return;
    if (canStartRef.current && !canStartRef.current()) return;
    setCallNote('');
    setInterim('');
    setElapsed(0);
    setMuted(false);
    setSpeakOn(true);
    setLastUser('');
    setLastAgent('');
    callStartedAt.current = Date.now();
    callRef.current = { active: true, muted: false, tts: true, state: 'listening' };
    setVoiceCallActive(true);
    setCallState('listening');
    localLevelRef.current = 0;
    if (typeof window !== 'undefined' && !window.isSecureContext && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
      setCallNote('Микрофон работает только на защищённом адресе — открой Project Tor по ссылке https.');
      setCallPhase('unsupported');
      return;
    }
    // Качественное распознавание — локальный движок на компьютере; если его нет,
    // работаем распознаванием речи браузера. Браузерное запускаем сразу, пока жест
    // пользователя ещё действует: на телефоне start() после ожидания уже запрещён.
    const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
    const hasBrowser = Boolean(w.SpeechRecognition ?? w.webkitSpeechRecognition);
    let browserStarted = false;
    if (hasBrowser) {
      localSttModeRef.current = false;
      browserStarted = startListening();
    }
    const ready = await localSttReady().catch(() => false);
    if (!callRef.current.active) return;
    if (ready) {
      localSttModeRef.current = true;
      stopRecognition();
      startListening();
      return;
    }
    localSttModeRef.current = false;
    if (!hasBrowser) {
      setCallNote('В этом браузере нет распознавания речи. Открой Project Tor в Chrome или Edge — или пиши текстом.');
      setCallPhase('unsupported');
      return;
    }
    if (!browserStarted && callRef.current.state === 'listening') startListening();
  };

  const endCall = () => {
    if (!callRef.current.active && callRef.current.state === 'idle') return;
    callRef.current = { active: false, muted: false, tts: false, state: 'idle' };
    setVoiceCallActive(false);
    localSttModeRef.current = false;
    stopRecognition();
    localLevelRef.current = 0;
    orbRef.current?.style.setProperty('--lv', '0');
    cancelSpeech();
    setInterim('');
    setCallState('idle');
    onEndRef.current?.();
  };

  const toggleMute = () => {
    if (!callRef.current.active) return;
    const next = !callRef.current.muted;
    callRef.current.muted = next;
    setMuted(next);
    if (next) {
      stopRecognition();
      setInterim('');
      setCallPhase('muted');
    } else {
      setCallPhase('listening');
      startListening();
    }
  };

  const toggleTts = () => {
    if (!callRef.current.active) return;
    const next = !callRef.current.tts;
    callRef.current.tts = next;
    setSpeakOn(next);
    if (!next && callRef.current.state === 'speaking') {
      cancelSpeech();
      afterSpeak();
    }
  };

  return {
    callState,
    callNote,
    interim,
    elapsed,
    muted,
    speakOn,
    inCall,
    lastUser,
    lastAgent,
    settling,
    orbRef,
    activeRef: callRef,
    startCall,
    say,
    endCall,
    toggleMute,
    toggleTts
  };
}

/** Экран звонка: перелив сети, фаза, реплики и кнопки. Кладётся поверх области чата. */
export function VoiceCall({
  call,
  model,
  title = 'Звонок агенту',
  onVoice,
  onCollapse
}: {
  call: VoiceCallHandle;
  model: string;
  title?: string;
  /** Открыть редактирование «своего голоса» прямо во время звонка. */
  onVoice?: () => void;
  /** Кнопка сворачивания панели в шапке звонка (звонок при этом завершается). */
  onCollapse?: () => void;
}) {
  if (!call.inCall) return null;
  const { callState, callNote, interim, elapsed, muted, speakOn, lastUser, lastAgent, settling, orbRef } = call;
  return (
    <div className="mc-call" data-mini-call="1" data-call-state={callState}>
      <header className="mc-call-top" data-tauri-drag-region="deep">
        <span className="mc-call-dot" />
        <span className="mc-call-title">{title}</span>
        <span className="mc-call-model">{model}</span>
        {onVoice ? (
          <button
            type="button"
            className="mc-call-voice"
            data-call="voice"
            title="Свой голос — шестиугольник настроек"
            aria-label="Свой голос"
            onClick={onVoice}
          >
            <Icon name="sliders" size={15} />
          </button>
        ) : null}
        <span className="mc-call-time" data-call="time">
          {fmtTime(elapsed)}
        </span>
        {onCollapse ? (
          <button
            type="button"
            className="mc-call-collapse"
            data-call="collapse"
            title="Свернуть чат — звонок завершится"
            aria-label="Свернуть чат"
            onClick={onCollapse}
          >
            <Icon name="chevronDown" size={16} />
          </button>
        ) : null}
      </header>
      <div className="mc-call-stage">
        <div ref={orbRef} className={'mc-orb is-' + callState + (settling ? ' is-settling' : '')} data-call="mesh" aria-hidden="true">
          <CallMesh />
        </div>
        <div className="mc-call-state" data-call="state">
          {PHASE_LABEL[callState] || 'Слушаю…'}
        </div>
        {callNote ? (
          <div className="mc-call-note" data-call="note">
            {callNote}
          </div>
        ) : null}
        {interim ? (
          <div className="mc-call-interim" data-call="interim">
            «{interim}»
          </div>
        ) : null}
        <div className="mc-call-last" data-call="last">
          {lastUser ? (
            <div className="mc-call-line is-user">
              <b>Ты</b>
              <span>{lastUser}</span>
            </div>
          ) : null}
          {lastAgent ? (
            <div className="mc-call-line is-agent">
              <b>Агент</b>
              <span>{lastAgent}</span>
            </div>
          ) : null}
          {!lastUser && !lastAgent && callState !== 'unsupported' ? (
            <div className="mc-call-hint">Скажи что-нибудь — агент ответит голосом. Микрофон — круглая кнопка ниже.</div>
          ) : null}
        </div>
      </div>
      <div className="mc-call-actions">
        <button
          type="button"
          className={'mc-call-btn' + (muted ? ' is-on' : '')}
          data-call="mute"
          title={muted ? 'Включить микрофон' : 'Выключить микрофон'}
          aria-label={muted ? 'Включить микрофон' : 'Выключить микрофон'}
          aria-pressed={muted}
          onClick={call.toggleMute}
        >
          <Icon name="mic" size={20} />
        </button>
        <button
          type="button"
          className="mc-call-btn is-end"
          data-call="end"
          title="Завершить звонок (Esc)"
          aria-label="Завершить звонок"
          onClick={call.endCall}
        >
          <Icon name="phone" size={21} />
        </button>
        <button
          type="button"
          className={'mc-call-btn' + (speakOn ? ' is-on' : '')}
          data-call="tts"
          title={speakOn ? 'Выключить озвучку ответов' : 'Включить озвучку ответов'}
          aria-label={speakOn ? 'Выключить озвучку ответов' : 'Включить озвучку ответов'}
          aria-pressed={speakOn}
          onClick={call.toggleTts}
        >
          <Icon name="speaker" size={20} />
        </button>
      </div>
      <div className="mc-call-foot">Говори — можно перебивать во время ответа · Esc — завершить звонок</div>
    </div>
  );
}
