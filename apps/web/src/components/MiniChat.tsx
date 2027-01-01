import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from './Icon';
import AskCard from './AskCard';
import type { ChatAsk } from '../lib/chat';
import MarkdownText from '../lib/md';
import { useCloud } from '../lib/cloud';
import { miniAgentReply } from '../lib/agent';
import { notifyUser, useNotify } from '../lib/notify';
import { hideMiniChat, onMiniOpen, showMiniChat } from '../lib/desktopApp';
import { openShownInWindow } from '../lib/liveWin';
import { WAKE_WORD, useWakeWord, type WakeMode } from '../lib/wakeWord';
import { VoiceCall, useVoiceCall } from './VoiceCall';
import { VoiceSheet } from './VoiceHex';
import { formatCostUsd, formatElapsed, isBridgeModel, isLocalModel, TOOL_LABELS, type ShownFile } from '@panel/core';
import { registerMiniBridge } from '../lib/miniBridge';
import { chatCtxRecordSteps } from '../lib/chatContexts';
import { isDesktopShell } from '../lib/desktopWin';
import type { BranchEvent } from '../lib/fork';
import { peekTurnUsage, resetTurnUsage, startTurnUsage, takeTurnUsage, type TurnUsage } from '../lib/aiUsage';

/**
 * Мини-чат — окно поверх всех приложений по горячей клавише (Ctrl+Shift+Space).
 * Оформлен как чат на доске: сообщения пользователя — оранжевым пузырём, ответы
 * агента — с точкой-маркером, именем и моделью; подсказки — пилюлями.
 * Плюс голосовой звонок агенту: распознавание речи, ответы голосом и таймер.
 */
interface MiniStep {
  tool: string;
  label: string;
  summary: string;
}

/** Пункт пошаговой ленты ответа мини-чата: думал → выполнил → написал → … */
interface MiniTimelineItem {
  kind: 'think' | 'text' | 'step' | 'note';
  /** Для шага — имя инструмента. */
  tool?: string;
  /** Для шага — короткая подпись действия. */
  label?: string;
  text: string;
  at: number;
}

/** Карточка ветки контекста в ответе мини-чата: имя, шаги и токены, кнопка остановки, лог. */
interface MiniBranch {
  id: string;
  label: string;
  detail: string;
  status: 'run' | 'done';
  log?: string;
}

interface MiniMsg {
  role: 'user' | 'assistant';
  text: string;
  error?: boolean;
  at: number;
  /** Сколько секунд модель и инструменты работали над этим ответом. */
  durationMs?: number;
  /** Пошаговая лента: размышления, шаги и текст в порядке появления. */
  timeline?: MiniTimelineItem[];
  steps?: MiniStep[];
  branches?: MiniBranch[];
  show?: ShownFile[];
  /** Расход токенов на этот ответ: вход → выход и доля входа из кэша провайдера. */
  usage?: TurnUsage;
  /** Сообщение отправлено, пока агент работает: ждёт передачи на следующем шаге. */
  queued?: boolean;
  qid?: string;
  /** Уточняющие вопросы агента пользователю (инструмент ask). */
  asks?: ChatAsk[];
}

/** Токены числом с разрядкой: 12 345. */
function formatTokens(n: number): string {
  return String(Math.max(0, Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
}

/** Привести сохранённый расход токенов к целому виду (старые записи могут быть без него). */
function cleanUsage(raw: unknown): TurnUsage | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const u = raw as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
  const promptTokens = n(u.promptTokens);
  const completionTokens = n(u.completionTokens);
  if (!promptTokens && !completionTokens) return undefined;
  const cacheReadTokens = n(u.cacheReadTokens);
  const costUsd = typeof u.costUsd === 'number' && Number.isFinite(u.costUsd) && u.costUsd > 0 ? u.costUsd : 0;
  return {
    requests: Math.max(1, n(u.requests)),
    promptTokens,
    completionTokens,
    totalTokens: promptTokens + completionTokens,
    cacheReadTokens,
    cacheWriteTokens: n(u.cacheWriteTokens),
    cacheHitRate: promptTokens > 0 ? Math.min(1, cacheReadTokens / promptTokens) : 0,
    estimated: n(u.estimated),
    costUsd
  };
}

/** Короткая строка расхода: вход → выход и кэш-хит. */
function usageSummary(u: TurnUsage): string {
  const approx = u.estimated > 0 && u.estimated === u.requests ? '≈ ' : '';
  return (
    'вход ' + approx + formatTokens(u.promptTokens) +
    ' → выход ' + formatTokens(u.completionTokens) +
    ' · кэш-хит ' + Math.round(u.cacheHitRate * 100) + '%' +
    (u.costUsd > 0 ? ' · ≈ ' + formatCostUsd(u.costUsd) : '')
  );
}

/** Подробности расхода для подсказки при наведении. */
function usageDetails(u: TurnUsage, durationMs?: number): string {
  const parts = ['запросов ' + u.requests];
  parts.push(u.cacheReadTokens ? 'из кэша ' + formatTokens(u.cacheReadTokens) + ' ток.' : 'кэш не использован');
  if (u.cacheWriteTokens) parts.push('записано в кэш ' + formatTokens(u.cacheWriteTokens) + ' ток.');
  if (u.estimated) parts.push('оценка по тексту: ' + u.estimated + ' из ' + u.requests);
  if (u.costUsd > 0) parts.push('стоимость ≈ ' + formatCostUsd(u.costUsd) + ' по тарифу модели');
  if (durationMs && durationMs > 0) {
    parts.push('ответ ' + formatElapsed(durationMs));
    if (u.requests > 1) parts.push('≈ ' + formatElapsed(Math.round(durationMs / u.requests)) + ' на запрос');
  }
  return parts.join(' · ');
}

function pluralStep(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return 'шаг';
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'шага';
  return 'шагов';
}

function pluralRequests(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return n + ' запрос';
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return n + ' запроса';
  return n + ' запросов';
}

const STORE = 'panel.miniChat.v1';

/** Закрыть мини-чат: в приложении — спрятать окно, в браузере — закрыть вкладку
 *  (или, если вкладку открыли не скриптом, вернуться в приложение в этой же вкладке). */
function dismissMiniChat(): void {
  if (isDesktopShell()) {
    void hideMiniChat();
    return;
  }
  try {
    window.close();
  } catch {
    /* вкладку нельзя закрыть скриптом */
  }
  // Если вкладка осталась открытой (её открыли вручную), возвращаемся в приложение.
  window.setTimeout(() => {
    if (!location.hash.startsWith('#/mini')) return;
    location.hash = '#/app/projects';
    location.reload();
  }, 120);
}
const MAX_KEEP = 40;
const TIPS = ['Открой калькулятор', 'Найди в интернете, что нового в веб-дизайне', 'Какая погода в Минске?', 'Объясни ошибку в коде'];

function loadMsgs(): MiniMsg[] {
  try {
    const raw = localStorage.getItem(STORE);
    const arr = raw ? (JSON.parse(raw) as unknown) : [];
    if (!Array.isArray(arr)) return [];
    return (arr as MiniMsg[])
      .filter((m) => !!m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string')
      .map((m): MiniMsg => {
        const steps = Array.isArray(m.steps)
          ? m.steps
              .filter((s) => !!s && typeof s === 'object')
              .slice(-40)
              .map((s) => ({
                tool: String(s.tool ?? 'tool'),
                label: String(s.label ?? s.tool ?? 'Шаг'),
                summary: String(s.summary ?? '').slice(0, 300)
              }))
          : [];
        const branches = Array.isArray((m as { branches?: unknown }).branches)
          ? ((m as { branches: MiniBranch[] }).branches)
              .filter((b) => !!b && typeof b === 'object')
              .slice(-12)
              .map((b) => ({
                id: String(b.id ?? ''),
                label: String(b.label ?? ''),
                detail: String(b.detail ?? ''),
                status: b.status === 'run' ? ('run' as const) : ('done' as const),
                log: String(b.log ?? '').slice(0, 8000)
              }))
          : [];
        const usage = cleanUsage((m as { usage?: unknown }).usage);
        const timeline = Array.isArray((m as { timeline?: unknown }).timeline)
          ? ((m as { timeline: MiniTimelineItem[] }).timeline)
              .filter((it) => !!it && typeof it === 'object' && typeof it.text === 'string')
              .slice(-80)
              .map((it) => ({
                kind: it.kind === 'think' || it.kind === 'text' || it.kind === 'note' ? it.kind : ('step' as const),
                ...(it.tool ? { tool: String(it.tool) } : {}),
                ...(it.label ? { label: String(it.label) } : {}),
                text: String(it.text).slice(0, 4000),
                at: Number(it.at) || Number(m.at) || Date.now()
              }))
          : [];
        const asks = Array.isArray((m as { asks?: unknown }).asks)
          ? ((m as { asks: ChatAsk[] }).asks)
              .filter((a) => !!a && typeof a === 'object' && typeof a.question === 'string')
              .slice(-6)
              .map((a) => ({
                id: String(a.id ?? ''),
                question: String(a.question).slice(0, 600),
                ...(Array.isArray(a.options) && a.options.length ? { options: a.options.slice(0, 6).map(String) } : {}),
                ...(a.multiple ? { multiple: true } : {}),
                ...(a.answer ? { answer: String(a.answer).slice(0, 800) } : {}),
                ...(a.cancelled ? { cancelled: true } : {}),
                at: Number(a.at) || Date.now()
              }))
          : [];
        return {
          role: m.role,
          text: m.text,
          ...(m.error ? { error: true } : {}),
          at: Number(m.at) || Date.now(),
          ...(Number(m.durationMs) > 0 ? { durationMs: Math.round(Number(m.durationMs)) } : {}),
          ...(timeline.length ? { timeline } : {}),
          ...(steps.length ? { steps } : {}),
          ...(branches.length ? { branches } : {}),
          ...(asks.length ? { asks } : {}),
          ...(usage ? { usage } : {})
        };
      })
      .slice(-MAX_KEEP);
  } catch {
    return [];
  }
}

function saveMsgs(list: MiniMsg[]): void {
  try {
    // Картинки и файлы из ленты не храним — только текст и шаги инструментов.
    const light = list.slice(-MAX_KEEP).map((m) => ({
      role: m.role,
      text: m.text,
      ...(m.error ? { error: true } : {}),
      at: m.at,
      ...(m.durationMs ? { durationMs: m.durationMs } : {}),
      ...(m.timeline && m.timeline.length
        ? { timeline: m.timeline.slice(-80).map((it) => ({ ...it, text: it.text.slice(0, 4000) })) }
        : {}),
      ...(m.steps && m.steps.length ? { steps: m.steps.slice(-40) } : {}),
      ...(m.branches && m.branches.length
        ? { branches: m.branches.slice(-12).map((b) => ({ ...b, log: (b.log ?? '').slice(0, 8000) })) }
        : {}),
      ...(m.asks && m.asks.length ? { asks: m.asks.slice(-6) } : {}),
      ...(m.usage ? { usage: m.usage } : {})
    }));
    localStorage.setItem(STORE, JSON.stringify(light));
  } catch {
    /* хранилище недоступно */
  }
}

function Mark() {
  return (
    <svg className="mc-mark" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" strokeWidth="1.7" />
      <path d="M12 5.9 L18.1 12 L12 18.1 L5.9 12 Z" fill="#FF4D2E" />
      <circle cx="12" cy="12" r="2.1" fill="#12161C" />
      <circle cx="12" cy="12" r="0.95" fill="#FFFFFF" />
    </svg>
  );
}

export default function MiniChat() {
  const model = useCloud((s) => s.chatModel);
  const modelsRaw = useCloud((s) => s.models);
  const setModel = useCloud((s) => s.setModel);
  const loadModels = useCloud((s) => s.loadModels);
  const multitask = useCloud((s) => s.multitask);
  const branching = useCloud((s) => s.branching);
  /** Кнопки «остановить» у активных веток в карточках мини-чата. */
  const branchStops = useRef<Record<string, () => void>>({});

  const [messages, setMessages] = useState<MiniMsg[]>(() => loadMsgs());
  const messagesRef = useRef(messages);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const voiceOpenRef = useRef(false);
  voiceOpenRef.current = voiceOpen;
  const abortRef = useRef<AbortController | null>(null);
  /** Ожидающие ответа вопросы агента: id вопроса → функция ответа. */
  const askHandlersRef = useRef<Map<string, (answer: string) => void>>(new Map());
  const answerAsk = (askId: string, text: string): void => {
    const h = askHandlersRef.current.get(askId);
    if (h) h(text);
  };
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const busyRef = useRef(false);
  busyRef.current = busy;
  /** Сообщения, написанные во время работы агента: уходят в модель на следующем шаге. */
  const pendingRef = useRef<{ qid: string; text: string }[]>([]);
  /** Входящие (Telegram/Instagram), присланные основным окном: показываем и отвечаем сразу. */
  const incomingRef = useRef<{ shown: string; prompt: string; source?: 'telegram' | 'instagram'; ctxKey?: string }[]>([]);
  const pumpIncomingRef = useRef<() => void>(() => {});
  /** Входящие, пришедшие во время работы агента: отвечаем в мессенджер сразу фоном. */
  const bgIncomingRef = useRef<{ shown: string; prompt: string; source?: 'telegram' | 'instagram'; ctxKey?: string }[]>([]);
  const bgRunningRef = useRef(false);
  const pumpBgRef = useRef<() => void>(() => {});
  /** Реплики фонового автоответа, которые покажем в ленте, когда основной ответ дописан. */
  const deferredFeedRef = useRef<MiniMsg[]>([]);
  const flushDeferredRef = useRef<() => void>(() => {});
  // Живой расход токенов текущего ответа: обновляется после каждого запроса к модели.
  const liveUsage = busy ? peekTurnUsage() : null;

  // Кнопка «Ответить» в уведомлении подставляет запрос в поле ввода мини-чата.
  useEffect(() => {
    const onPrefill = (e: Event) => {
      const text = String((e as CustomEvent).detail?.text ?? '').trim();
      if (!text) return;
      setInput((v) => (v.trim() ? v.replace(/\s+$/, '') + ' ' + text : text));
      window.setTimeout(() => {
        const el = inputRef.current;
        if (el) {
          el.focus();
          el.selectionStart = el.selectionEnd = el.value.length;
        }
      }, 40);
    };
    window.addEventListener('panel:agent-prefill', onPrefill);
    return () => window.removeEventListener('panel:agent-prefill', onPrefill);
  }, []);

  // Входящие из Telegram, которые присылает основное окно по мосту, и подстановка
  // текста по кнопке «Ответить» — тоже в мини-чат, а не в обычный чат.
  useEffect(() => {
    return registerMiniBridge((msg) => {
      if (msg.kind === 'prefill') {
        window.dispatchEvent(new CustomEvent('panel:agent-prefill', { detail: { text: msg.text } }));
        return;
      }
      if (msg.kind === 'incoming') {
        if (busyRef.current) {
          // Агент занят — не ждём конца его работы: отвечаем в Telegram сразу фоном,
          // а этап диалога встанет в ленту после текущего ответа.
          bgIncomingRef.current.push({ shown: msg.shown, prompt: msg.prompt, source: msg.source, ctxKey: msg.ctxKey });
          pumpBgRef.current();
        } else {
          incomingRef.current.push({ shown: msg.shown, prompt: msg.prompt, source: msg.source, ctxKey: msg.ctxKey });
          pumpIncomingRef.current();
        }
      }
    });
  }, []);

  // ── Голосовой звонок ────────────────────────────────────────────────
  const callSendRef = useRef<(text: string) => Promise<string>>(async () => '');
  const call = useVoiceCall({
    model,
    send: (text) => callSendRef.current(text),
    canStart: () => !busyRef.current,
    onEnd: () => window.setTimeout(() => inputRef.current?.focus(), 0)
  });
  const inCall = call.inCall;

  // ── Вейк-слово «Проджектор»: открывает мини-чат и начинает звонок ──
  const wakePref = useNotify((s) => s.prefs.wakeWord);
  const [wakeMode, setWakeMode] = useState<WakeMode>('off');
  useWakeWord({
    enabled: wakePref && !voiceOpen,
    paused: inCall,
    onWake: (rest) => {
      void showMiniChat();
      setVoiceOpen(false);
      if (rest) setInput(rest);
      window.setTimeout(() => {
        void call.startCall();
      }, 0);
    },
    onMode: (mode) => setWakeMode(mode)
  });
  // Микрофон слушает вейк-слово — показываем это точкой на кнопке звонка, без текста под полем ввода.
  const wakeListening = wakePref && !inCall && (wakeMode === 'local' || wakeMode === 'browser');

  const models = useMemo(() => {
    const list = modelsRaw.length ? modelsRaw : [model];
    return (isLocalModel(model) || isBridgeModel(model)) && !list.includes(model) ? [...list, model] : list;
  }, [modelsRaw, model]);

  useEffect(() => {
    void loadModels();
  }, [loadModels]);

  // Высота поля ввода по тексту
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 132) + 'px';
  }, [input]);

  // Прокрутка ленты вниз при новом тексте
  useEffect(() => {
    const el = bodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  // Сохраняем историю, когда ответ дописан (и при каждом сообщении пользователя)
  useEffect(() => {
    if (busy) return;
    const clean = messages.filter((m) => m.role === 'user' || m.text.trim() !== '');
    saveMsgs(clean);
  }, [messages, busy]);

  // Горячая клавиша показала окно — фокус в поле ввода; Esc во время звонка завершает его
  useEffect(() => {
    const focus = () => {
      inputRef.current?.focus();
      const el = bodyRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    };
    focus();
    const off = onMiniOpen(focus);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      if (voiceOpenRef.current) {
        setVoiceOpen(false);
        return;
      }
      if (call.activeRef.current.active) {
        call.endCall();
        return;
      }
      if (busyRef.current) abortRef.current?.abort();
      dismissMiniChat();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      off();
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  // Вкладка мини-чата в браузере подписывается именем Довуда, а не «редактором».
  useEffect(() => {
    document.title = 'Довуд — Project Tor';
  }, []);

  const applyMsgs = (next: MiniMsg[]) => {
    messagesRef.current = next;
    setMessages(next);
  };

  const patchLast = (fn: (last: MiniMsg) => MiniMsg) => {
    const list = messagesRef.current.slice();
    // Пока агент отвечает, в конец ленты могут встать сообщения пользователя —
    // обновляем последний ответ агента (он всё ещё «текущий»).
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].role === 'assistant') {
        list[i] = fn(list[i]);
        break;
      }
    }
    applyMsgs(list);
  };

  /** Отправить сообщение модели и дописать потоковый ответ. Возвращает текст ответа. */
  const runReply = async (
    text: string,
    opts?: { queued?: boolean; display?: string; autoReply?: boolean | 'telegram' | 'instagram'; ctxKey?: string }
  ): Promise<string> => {
    if (busyRef.current || (!text && !opts?.queued)) return '';
    const now = Date.now();
    const started = Date.now();
    const base = opts?.queued
      ? [...messagesRef.current]
      : [...messagesRef.current, { role: 'user' as const, text: opts?.display ?? text, at: now }];
    // Для модели у входящего из Telegram — полный запрос с инструкцией ответить в Telegram,
    // а в ленте показывается короткая подпись «Telegram · Анна: текст».
    const tail = base.slice(-16);
    const history = tail.map((m, i) => ({
      role: m.role,
      content: text && !opts?.queued && i === tail.length - 1 ? text : m.text
    }));
    applyMsgs([...base, { role: 'assistant', text: '', at: now + 1 }]);
    busyRef.current = true;
    setBusy(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let finalText = '';
    let usageTaken = false;

    // Хронологическая лента ответа: думал → выполнил → написал → снова подумал…
    const pushTimeline = (item: Omit<MiniTimelineItem, 'at'>, merge = false) => {
      patchLast((last) => {
        const list = (last.timeline ?? []).slice();
        const prev = list[list.length - 1];
        if (merge && prev && prev.kind === item.kind) list[list.length - 1] = { ...prev, text: prev.text + item.text };
        else list.push({ ...item, at: Date.now() });
        return { ...last, timeline: list };
      });
    };

    try {
      const stepLabel = (step: { tool: string; args?: Record<string, unknown> }) => {
        if (step.tool === 'computer') {
          const act = String(step.args?.action ?? '');
          if (act === 'exec') return 'Терминал';
          if (act === 'launch') return 'Открываю программу';
          if (act === 'apps') return 'Ищу программу';
        }
        if (step.tool === 'replay') {
          const act = String(step.args?.action ?? '');
          if (act === 'run') return 'Выполняю реплей';
          if (act === 'save') return 'Сохраняю реплей';
          if (act === 'list') return 'Смотрю реплеи';
          if (act === 'get') return 'Читаю реплей';
          if (act === 'delete') return 'Удаляю реплей';
        }
        return TOOL_LABELS[step.tool] ?? step.tool;
      };
      startTurnUsage();
      const res = await miniAgentReply(history, model, {
        signal: ctrl.signal,
        multitask,
        branching,
        call: call.activeRef.current.active,
        autoReply: opts?.autoReply ?? false,
        sessionId: 'mini-' + String(opts?.ctxKey || 'main').replace(/[^A-Za-z0-9_.:-]/g, '-'),
        // Сообщения, которые пользователь написал во время работы, забираем перед следующим шагом.
        takeUserMessages: () => {
          const q = pendingRef.current;
          if (!q.length) return [];
          pendingRef.current = [];
          const ids = new Set(q.map((x) => x.qid));
          const next = messagesRef.current.map((m) => (m.qid && ids.has(m.qid) ? { ...m, queued: false } : m));
          // Ответ на реплики, написанные во время работы, — новой строкой агента под ними,
          // а не в старый пузырь выше: иначе ответ остаётся над сообщением пользователя,
          // а само сообщение «зависает» внизу ленты без ответа под ним.
          const tail = next[next.length - 1];
          applyMsgs(
            tail && tail.role === 'assistant'
              ? next
              : [...next, { role: 'assistant' as const, text: '', at: Date.now() }]
          );
          return q.map((x) => x.text);
        },
        // Ветка контекста: карточка с шагами, токенами, кнопкой остановки и логом.
        onBranch: (ev: BranchEvent) => {
          if (ev.phase === 'start') {
            if (ev.stop) branchStops.current[ev.id] = ev.stop;
          } else {
            delete branchStops.current[ev.id];
          }
          const tokens = ev.tokens ?? 0;
          const tokText = tokens >= 1000 ? Math.round(tokens / 1000) + ' тыс. ток.' : tokens + ' ток.';
          const detail =
            ev.phase === 'start'
              ? (ev.mode === 'research' ? 'research' : 'ветка ' + ev.depth) + ' · работает…'
              : ev.stopped
                ? 'остановлена'
                : (ev.steps ?? 0) + ' ' + pluralStep(ev.steps ?? 0) + ' · ' + tokText + (ev.ok ? '' : ' · не справилась');
          patchLast((last) => {
            const list = (last.branches ?? []).slice();
            if (ev.phase === 'start') {
              list.push({ id: ev.id, label: ev.label, detail, status: 'run' });
            } else {
              const done: MiniBranch = {
                id: ev.id,
                label: ev.label,
                detail,
                status: 'done',
                log: ev.log || (ev.stopped ? 'Ветка остановлена пользователем.' : '')
              };
              const j = list.findIndex((b) => b.id === ev.id);
              if (j >= 0) list[j] = done;
              else list.push(done);
            }
            return { ...last, branches: list };
          });
        },
        // В звонке озвучиваем не инструменты, а короткие фразы агента между шагами.
        onTurnText: (text) => {
          if (call.activeRef.current.active) call.say(text);
        },
        onDelta: (delta) => {
          patchLast((last) => ({ ...last, text: last.text + delta }));
          pushTimeline({ kind: 'text', text: delta }, true);
        },
        onReasoning: (delta) => pushTimeline({ kind: 'think', text: delta }, true),
        onStep: (step) => {
          if (opts?.ctxKey && (step.tool === 'telegram' || step.tool === 'instagram')) {
            chatCtxRecordSteps(opts.ctxKey, step.tool, [step]);
          }
          const label = stepLabel(step);
          const summary = String(step.summary ?? '').slice(0, 400);
          patchLast((last) => ({
            ...last,
            steps: [...(last.steps ?? []), { tool: step.tool, label, summary }]
          }));
          pushTimeline({ kind: 'step', tool: step.tool, label, text: summary });
        },
        // Уточняющий вопрос пользователю: карточка в ленте, ход ждёт ответ (или отмену).
        onAsk: (ask) =>
          new Promise<string>((resolve) => {
            if (ctrl.signal.aborted) {
              resolve('');
              return;
            }
            const id = 'ask-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
            const item: ChatAsk = {
              id,
              question: String(ask.question || '').slice(0, 600),
              ...(ask.options && ask.options.length ? { options: ask.options.slice(0, 6) } : {}),
              ...(ask.multiple ? { multiple: true } : {}),
              at: Date.now()
            };
            patchLast((last) => ({ ...last, asks: [...(last.asks ?? []), item] }));
            let done = false;
            const finish = (answer: string) => {
              if (done) return;
              done = true;
              askHandlersRef.current.delete(id);
              const clean = String(answer ?? '').trim();
              const shown = clean && clean !== '(пропущено)' ? clean : undefined;
              const next = messagesRef.current.map((m) =>
                m.asks && m.asks.some((a) => a.id === id)
                  ? {
                      ...m,
                      asks: (m.asks ?? []).map((a) =>
                        a.id === id ? { ...a, answer: shown, ...(shown ? { cancelled: false } : { cancelled: true }) } : a
                      )
                    }
                  : m
              );
              applyMsgs(next);
              resolve(clean);
            };
            askHandlersRef.current.set(id, finish);
            ctrl.signal.addEventListener('abort', () => finish(''), { once: true });
          }),
        // Фоновый мини-агент закончил уже после ответа — показываем отдельным сообщением.
        onQuickResult: (text) => {
          const msg = { role: 'assistant' as const, text, at: Date.now() };
          if (busyRef.current) deferredFeedRef.current.push(msg);
          else applyMsgs([...messagesRef.current, msg]);
        },
        onNotice: (text) => {
          const body = text.slice(0, 400);
          patchLast((last) => ({
            ...last,
            steps: [...(last.steps ?? []), { tool: 'note', label: 'Пометка', summary: body }]
          }));
          pushTimeline({ kind: 'note', text: body });
        },
        onShow: (item) => {
          patchLast((last) => ({ ...last, show: [...(last.show ?? []), item] }));
          // Отчёт, страница, картинка или файл, которые агент решил показать пользователю
          // (page или window:true), открываются сами — сразу в окне, в том числе в звонке.
          if (item.page || item.win) openShownInWindow(item);
        },
        onImage: (url) => {
          patchLast((last) => ({
            ...last,
            show: [
              ...(last.show ?? []),
              { kind: 'image' as const, name: 'snapshot.png', mime: 'image/png', url, caption: 'Снимок' }
            ]
          }));
        },
        onNotify: (payload) => {
          notifyUser({
            kind: payload.kind,
            title: payload.title || (payload.kind === 'call' ? 'Агент звонит' : 'Агент · уведомление'),
            body: payload.text,
            agent: 'Агент',
            card: payload.kind === 'call'
          });
        }
      });
      const turnUsage = takeTurnUsage();
      usageTaken = true;
      finalText = String(res.text ?? '').trim();
      const elapsedMs = Date.now() - started;
      patchLast((last) => {
        const tl = (last.timeline ?? []).slice();
        const prev = tl[tl.length - 1];
        let text = finalText || last.text.trim();
        let error = false;
        if (!text) {
          if (last.steps && last.steps.length) text = 'Готово.';
          else {
            text = 'Модель вернула пустой ответ — попробуй ещё раз или выбери другую модель.';
            error = true;
          }
        }
        // Итог — последний пункт ленты: если модель не стримила текст или после него остался шаг, дописываем его.
        if (tl.length) {
          const prevText = prev && prev.kind === 'text' ? prev.text : '';
          if (prev && prev.kind === 'text' && (prevText.trim() === text || text.startsWith(prevText.trim()))) {
            if (prev.text !== text) tl[tl.length - 1] = { ...prev, text };
          } else {
            tl.push({ kind: 'text', text, at: Date.now() });
          }
        }
        return {
          ...last,
          text,
          ...(error ? { error: true } : {}),
          durationMs: elapsedMs,
          ...(turnUsage ? { usage: turnUsage } : {}),
          ...(tl.length ? { timeline: tl } : {})
        };
      });
    } catch (err) {
      const aborted = ctrl.signal.aborted;
      const msg = (err as Error)?.message || 'Не получилось получить ответ';
      patchLast((last) => {
        const tl = (last.timeline ?? []).slice();
        const put = (chunk: string) => {
          const prev = tl[tl.length - 1];
          if (prev && prev.kind === 'text') tl[tl.length - 1] = { ...prev, text: prev.text + chunk };
          else tl.push({ kind: 'text', text: chunk.trim(), at: Date.now() });
        };
        if (aborted) {
          if (last.text.trim()) return last;
          put('Остановлено');
          return { ...last, timeline: tl, text: 'Остановлено' };
        }
        if (last.text.trim()) {
          put('\n\n' + msg);
          return { ...last, timeline: tl, text: last.text + '\n\n' + msg, error: true };
        }
        put(msg);
        return { ...last, timeline: tl, text: msg, error: true };
      });
    } finally {
      // Ответ остановили или он упал с ошибкой — уже потраченные токены всё равно показываем.
      const restUsage = usageTaken ? null : takeTurnUsage();
      resetTurnUsage();
      if (restUsage) patchLast((last) => ({ ...last, usage: restUsage }));
      abortRef.current = null;
      busyRef.current = false;
      setBusy(false);
      // Фоновый автоответ на Telegram уже готов — показываем его в ленте.
      flushDeferredRef.current();
      window.setTimeout(() => inputRef.current?.focus(), 0);
    }
    const lastAssistant = [...messagesRef.current].reverse().find((m) => m.role === 'assistant');
    // Пока агент работал, пользователь прислал ещё сообщения, которые агент не успел
    // забрать, — отвечаем на них следующим ходом сразу, без нажатия «Отправить».
    if (!ctrl.signal.aborted && pendingRef.current.length) {
      const rest = pendingRef.current;
      pendingRef.current = [];
      const ids = new Set(rest.map((x) => x.qid));
      applyMsgs(messagesRef.current.map((m) => (m.qid && ids.has(m.qid) ? { ...m, queued: false } : m)));
      void runReplyRef.current('', { queued: true });
    }
    // Есть входящие из Telegram, которые пришли, пока агент работал, — отвечаем следом.
    pumpIncomingRef.current();
    // Озвучиваем только итог: фразы между шагами уже сказаны по ходу работы.
    return finalText || (lastAssistant ? lastAssistant.text : '');
  };
  const runReplyRef = useRef(runReply);
  runReplyRef.current = runReply;
  callSendRef.current = runReply;
  // Показать в ленте фоновые автоответы, накопившиеся, пока основной ответ ещё писался.
  flushDeferredRef.current = () => {
    if (!deferredFeedRef.current.length) return;
    const add = deferredFeedRef.current.splice(0);
    applyMsgs([...messagesRef.current, ...add]);
  };
  // Входящее из Telegram во время работы агента: отвечаем в Telegram сразу, не дожидаясь
  // конца текущего хода («рассеянность внимания»), результат кладём в отложенную ленту.
  pumpBgRef.current = () => {
    if (bgRunningRef.current) return;
    bgRunningRef.current = true;
    void (async () => {
      try {
        while (bgIncomingRef.current.length) {
          const job = bgIncomingRef.current.shift()!;
          const startedAt = Date.now();
          let text = '';
          let err = false;
          try {
            const res = await miniAgentReply([{ role: 'user', content: job.prompt }], useCloud.getState().chatModel, {
              autoReply: job.source ?? true,
              onStep: (step) => {
                if (job.ctxKey && (step.tool === 'telegram' || step.tool === 'instagram')) {
                  chatCtxRecordSteps(job.ctxKey, step.tool, [step]);
                }
              }
            });
            text = String(res.text ?? '').trim();
          } catch (e) {
            text = 'Не получилось ответить в Telegram: ' + ((e as Error)?.message || 'ошибка');
            err = true;
          }
          if (!text) text = 'Готово.';
          deferredFeedRef.current.push(
            { role: 'user', text: job.shown, at: startedAt },
            { role: 'assistant', text, at: startedAt + 1, durationMs: Date.now() - startedAt, ...(err ? { error: true } : {}) }
          );
          if (!busyRef.current) flushDeferredRef.current();
        }
      } finally {
        bgRunningRef.current = false;
      }
    })();
  };
  // Сообщение из Telegram: показать в ленте мини-чата и сразу ответить без пользователя.
  pumpIncomingRef.current = () => {
    if (busyRef.current) return;
    flushDeferredRef.current();
    const next = incomingRef.current.shift();
    if (!next) return;
    void showMiniChat();
    void runReplyRef.current(next.prompt, { display: next.shown, autoReply: next.source ?? true, ctxKey: next.ctxKey });
  };

  const send = async () => {
    const text = input.trim();
    if (!text) return;
    setInput('');
    // Агент работает — сообщение сразу встаёт в чат и уходит агенту (на ближайший шаг
    // или следующим ходом, если он уже дописывает ответ). Это основной способ письма.
    if (busyRef.current) {
      const qid = 'q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      pendingRef.current.push({ qid, text });
      applyMsgs([...messagesRef.current, { role: 'user', text, at: Date.now(), queued: true, qid }]);
      window.setTimeout(() => inputRef.current?.focus(), 0);
      return;
    }
    await runReply(text);
  };

  const stop = () => {
    if (pendingRef.current.length) {
      const ids = new Set(pendingRef.current.map((x) => x.qid));
      pendingRef.current = [];
      applyMsgs(messagesRef.current.map((m) => (m.qid && ids.has(m.qid) ? { ...m, queued: false } : m)));
    }
    abortRef.current?.abort();
  };

  const clear = () => {
    pendingRef.current = [];
    if (busyRef.current) abortRef.current?.abort();
    applyMsgs([]);
    saveMsgs([]);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  };

  const lastUser = call.lastUser;
  const lastAgent = call.lastAgent;

  // Индекс последнего ответа агента: пока он пишется, в ленте после него могут стоять
  // сообщения пользователя, отправленные во время работы (очередь).
  const lastAssistantIdx = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === 'assistant') return i;
    return -1;
  }, [messages]);

  // Расход токенов за весь разговор: сумма по ответам с учётом кэша и стоимости.
  const convUsage = useMemo(() => {
    let turns = 0;
    let requests = 0;
    let promptTokens = 0;
    let completionTokens = 0;
    let cacheReadTokens = 0;
    let cacheWriteTokens = 0;
    let estimated = 0;
    let costUsd = 0;
    for (const m of messages) {
      const u = m.usage;
      if (!u) continue;
      turns += 1;
      requests += u.requests;
      promptTokens += u.promptTokens;
      completionTokens += u.completionTokens;
      cacheReadTokens += u.cacheReadTokens;
      cacheWriteTokens += u.cacheWriteTokens;
      estimated += u.estimated;
      costUsd += u.costUsd;
    }
    if (!turns) return null;
    const total: TurnUsage = {
      requests,
      promptTokens,
      completionTokens,
      totalTokens: promptTokens + completionTokens,
      cacheReadTokens,
      cacheWriteTokens,
      cacheHitRate: promptTokens > 0 ? Math.min(1, cacheReadTokens / promptTokens) : 0,
      estimated,
      costUsd: Math.round(costUsd * 1e6) / 1e6
    };
    return total;
  }, [messages]);

  return (
    <div className={'mc' + (inCall ? ' is-call' : '')} data-mini-chat="1" data-mini-chat-style="board">
      <header className="mc-head">
        {/* Зона перетаскивания — отдельная полоса слева: селект модели и кнопки
            вне её, чтобы в окне Tauri клики по ним не превращались в перетаскивание. */}
        <div className="mc-drag" data-tauri-drag-region="deep" aria-hidden="true" />
        <select
          className="mc-model"
          value={model}
          title={'Модель: ' + model}
          aria-label="Модель"
          onChange={(e) => setModel(e.target.value)}
        >
          {models.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="mc-icon"
          data-mini="voice"
          title="Свой голос — шестиугольник настроек"
          aria-label="Свой голос"
          onClick={() => setVoiceOpen(true)}
        >
          <Icon name="sliders" size={15} />
        </button>
        <button type="button" className="mc-icon" title="Очистить переписку" aria-label="Очистить переписку" onClick={clear}>
          <Icon name="trash" size={15} />
        </button>
        <button
          type="button"
          className="mc-icon mc-close"
          title="Скрыть (Esc)"
          aria-label="Скрыть мини-чат"
          onClick={() => dismissMiniChat()}
        >
          <Icon name="close" size={16} />
        </button>
      </header>

      {convUsage ? (
        <div className="mc-conv-usage" data-mini-conv-usage="1" title={'За весь разговор: ' + usageDetails(convUsage)}>
          <span>За разговор: </span>
          <span className="mc-usage-tokens">{usageSummary(convUsage)}</span>
          {convUsage.requests > 1 ? <span className="mc-usage-req">{pluralRequests(convUsage.requests)}</span> : null}
        </div>
      ) : null}

      <div className="mc-body" ref={bodyRef}>
        {messages.length === 0 ? (
          <div className="mc-empty">
            <div className="mc-empty-mark">
              <Mark />
            </div>
            <p className="mc-empty-title">Чем помочь?</p>
            <p className="mc-empty-sub">
              {isDesktopShell()
                ? 'Спроси что угодно — окно откроется поверх любых программ по горячей клавише.'
                : 'Спроси что угодно — Довуд откроет проект, поправит макет или ответит на вопрос.'}
            </p>
            <div className="mc-tips">
              {TIPS.map((t) => (
                <button
                  key={t}
                  type="button"
                  className="mc-tip"
                  onClick={() => {
                    setInput(t);
                    inputRef.current?.focus();
                  }}
                >
                  {t}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="mc-empty-call"
              data-mini="call-empty"
              onClick={() => {
                setVoiceOpen(false);
                void call.startCall();
              }}
              disabled={busy}
            >
              <Icon name="phone" size={15} />
              Позвонить агенту голосом
            </button>
          </div>
        ) : (
          messages.map((m, i) => (
            <div key={m.at + '-' + i} className={'mc-row ' + m.role}>
              {m.role === 'user' ? (
                <div className={'mc-bubble user' + (m.queued ? ' is-queued' : '')}>
                  {m.text}
                  {m.queued ? <span className="mc-queued-tag">передам агенту…</span> : null}
                </div>
              ) : (
                <div className={'mc-bubble agent' + (m.error ? ' is-err' : '')}>
                  <div className="mc-agent-head">
                    <span className="mc-agent-dot" />
                    <span className="mc-agent-name">Агент</span>
                    <span className="mc-agent-model" title={'Модель: ' + model}>
                      {model}
                    </span>
                  </div>
                  {m.asks && m.asks.length ? (
                    <div className="mc-asks">
                      {m.asks.map((a) => (
                        <AskCard key={a.id} ask={a} active={askHandlersRef.current.has(a.id)} onAnswer={(t) => answerAsk(a.id, t)} />
                      ))}
                    </div>
                  ) : null}
                  {m.show && m.show.length ? (
                    <div className="mc-show" data-mini-show={m.show.length}>
                      {m.show
                        .filter((s) => s.kind === 'image')
                        .map((s, j) => (
                          <figure key={'img' + j} className="mc-show-img">
                            <button
                              type="button"
                              className="mc-show-img-open"
                              data-show-image={j}
                              title="Открыть картинку в окне"
                              onClick={() => openShownInWindow(s)}
                            >
                              <img src={s.url} alt={s.caption || s.name} />
                              <span className="mc-show-win-ic" aria-hidden="true">
                                <Icon name="window" size={13} />
                              </span>
                            </button>
                            {s.caption ? <figcaption>{s.caption}</figcaption> : null}
                          </figure>
                        ))}
                      {m.show
                        .filter((s) => s.kind === 'file')
                        .map((s, j) => (
                          <span key={'file' + j} className="mc-show-file-row">
                            <a className="mc-show-file" href={s.url} download={s.name} title={s.name}>
                              <Icon name="file" size={14} />
                              <span>{s.name}</span>
                            </a>
                            <button
                              type="button"
                              className="mc-show-file-win"
                              data-show-file={j}
                              title={s.page ? 'Открыть страницу в окне' : 'Открыть файл в окне'}
                              aria-label={
                                (s.page ? 'Открыть страницу ' : 'Открыть файл ') + s.name + ' в окне'
                              }
                              onClick={() => openShownInWindow(s)}
                            >
                              <Icon name="window" size={13} />
                            </button>
                          </span>
                        ))}
                    </div>
                  ) : null}
                  {m.branches && m.branches.length ? (
                    <div className="mc-branches" data-mini-branches={m.branches.length}>
                      {m.branches.map((b) => (
                        <details key={b.id} className={'mc-branch ' + b.status}>
                          <summary>
                            <span className="mc-branch-name">Ветка «{b.label}»</span>
                            <span className="mc-branch-detail">{b.detail}</span>
                            {b.status === 'run' ? (
                              <button
                                type="button"
                                className="mc-branch-stop"
                                title="Остановить только эту ветку"
                                onClick={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  try {
                                    branchStops.current[b.id]?.();
                                  } catch {
                                    /* ветка уже закончилась */
                                  }
                                }}
                              >
                                остановить
                              </button>
                            ) : null}
                          </summary>
                          <pre className="mc-branch-log">{b.log || (b.status === 'run' ? 'Ветка ещё работает…' : 'Ветка завершилась без лога.')}</pre>
                        </details>
                      ))}
                    </div>
                  ) : null}
                  {(() => {
                    // Хронологическая лента ответа: думал → выполнил → написал → снова подумал…
                    // Старые сохранённые сообщения без timeline показываются по шагам и тексту.
                    const tl: MiniTimelineItem[] =
                      m.timeline && m.timeline.length
                        ? m.timeline
                        : (m.steps ?? []).map((s) => ({
                            kind: 'step' as const,
                            tool: s.tool,
                            label: s.label,
                            text: s.summary,
                            at: m.at
                          }));
                    const isLive = busy && m.role === 'assistant' && i === lastAssistantIdx;
                    const lastIdx = tl.length - 1;
                    const stepCount = tl.filter((it) => it.kind === 'step').length;
                    const hasText = tl.some((it) => it.kind === 'text' && it.text.trim() !== '');
                    const lastKind = lastIdx >= 0 ? tl[lastIdx].kind : '';
                    return (
                      <>
                        {tl.length ? (
                          <div className="mc-steps mc-timeline" data-mini-timeline={tl.length} data-mini-steps={stepCount}>
                            {tl.map((it, j) => {
                              if (it.kind === 'think') {
                                const liveThink = isLive && j === lastIdx;
                                return (
                                  <div key={j} className={'mc-tl mc-tl-think' + (liveThink ? ' is-live' : '')} data-tl="think">
                                    <div className="mc-tl-label">{liveThink ? 'Думает…' : 'Подумал'}</div>
                                    <div className="mc-tl-think-text">{it.text}</div>
                                  </div>
                                );
                              }
                              if (it.kind === 'step') {
                                return (
                                  <div
                                    key={j}
                                    className={'mc-tl mc-tl-step mc-step' + (it.tool === 'computer' ? ' is-computer' : '')}
                                    data-tl="step"
                                    data-tool={it.tool || ''}
                                  >
                                    <div className="mc-tl-label mc-tl-step-label">Выполнил</div>
                                    <b>{it.label || it.tool || 'шаг'}</b>
                                    {it.text ? <span className="mc-tl-step-text">{it.text}</span> : null}
                                  </div>
                                );
                              }
                              if (it.kind === 'note') {
                                return (
                                  <div key={j} className="mc-tl mc-tl-note" data-tl="note">
                                    <div className="mc-tl-label">Пометка</div>
                                    <div className="mc-tl-note-text">{it.text}</div>
                                  </div>
                                );
                              }
                              // Последний текстовый блок — итоговый ответ; предыдущие — фразы по ходу работы.
                              if (j === lastIdx) {
                                return (
                                  <div key={j} className="mc-agent-body mc-tl-answer" data-tl="text">
                                    <MarkdownText text={it.text} streaming={isLive} />
                                  </div>
                                );
                              }
                              return (
                                <div key={j} className="mc-tl mc-tl-text" data-tl="text">
                                  <div className="mc-tl-label">Написал</div>
                                  <div className="mc-agent-body mc-tl-text-body">
                                    <MarkdownText text={it.text} streaming={false} />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ) : null}
                        {!hasText && m.text ? (
                          <div className="mc-agent-body mc-tl-answer" data-tl="text">
                            <MarkdownText text={m.text} streaming={isLive} />
                          </div>
                        ) : null}
                        {isLive && (tl.length ? lastKind !== 'text' : !m.text.trim()) ? (
                          <span className="mc-typing" aria-label="Модель печатает">
                            <i />
                            <i />
                            <i />
                          </span>
                        ) : null}
                      </>
                    );
                  })()}
                  {(() => {
                    const isLast = busy && m.role === 'assistant' && i === lastAssistantIdx;
                    const u = m.usage ?? (isLast ? liveUsage : null);
                    if (!u) return null;
                    const done = !!m.usage;
                    return (
                      <div
                        className={'mc-usage' + (done ? '' : ' is-live')}
                        data-mini-usage={done ? 'done' : 'live'}
                        data-mini-cache-hit={Math.round(u.cacheHitRate * 100)}
                        data-mini-cost={u.costUsd > 0 ? u.costUsd.toFixed(6) : '0'}
                        data-mini-duration={done && m.durationMs !== undefined ? String(m.durationMs) : ''}
                        title={usageDetails(u, done ? m.durationMs : undefined)}
                      >
                        {done && m.durationMs !== undefined ? (
                          <span className="mc-usage-time">{formatElapsed(m.durationMs)}</span>
                        ) : null}
                        <span className="mc-usage-tokens">{usageSummary(u)}</span>
                        {u.requests > 1 ? <span className="mc-usage-req">{pluralRequests(u.requests)}</span> : null}
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          ))
        )}
      </div>


      <div className="mc-compose">
        <textarea
          ref={inputRef}
          className="mc-input"
          rows={1}
          placeholder={busy ? 'Агент работает — пиши, сообщение уйдёт сразу…' : 'Спроси у модели…'}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <button
          type="button"
          className={'mc-call-start' + (wakeListening ? ' is-wake' : '')}
          data-mini="call"
          data-wake-mode={wakePref && !inCall ? wakeMode : undefined}
          title={
            wakeListening
              ? 'Голосовой звонок с агентом · «' + WAKE_WORD + '» слушаю ' + (wakeMode === 'local' ? 'локально' : 'через браузер')
              : 'Голосовой звонок с агентом'
          }
          aria-label="Голосовой звонок с агентом"
          disabled={busy}
          onClick={() => {
            setVoiceOpen(false);
            void call.startCall();
          }}
        >
          <Icon name="phone" size={16} />
        </button>
        {busy ? (
          <button type="button" className="mc-stop mc-send is-stop" title="Остановить" aria-label="Остановить ответ" onClick={stop}>
            <Icon name="stop" size={14} />
          </button>
        ) : null}
        <button
          type="button"
          className="mc-send"
          title={busy ? 'Отправить агенту (Enter) — сообщение уйдёт сразу' : 'Отправить (Enter)'}
          aria-label="Отправить"
          disabled={!input.trim()}
          onClick={() => void send()}
        >
          <Icon name="arrowUp" size={18} />
        </button>
      </div>
      <VoiceCall call={call} model={model} onVoice={() => setVoiceOpen(true)} />
      <VoiceSheet open={voiceOpen} onClose={() => setVoiceOpen(false)} />
    </div>
  );
}
