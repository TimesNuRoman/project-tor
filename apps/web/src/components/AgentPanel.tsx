import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  OPS_CONTRACT,
  stripToolBlocks,
  applyOps,
  buildAgentContext,
  updateNode,
  isLocalModel,
  isBridgeModel,
  bridgeProvider,
  formatCostUsd,
  type PanelOp,
  type SceneNode,
  type Document as PanelDocument
} from '@panel/core';
import { useEditor } from '../state';
import { useCloud } from '../lib/cloud';
import { api, getToken } from '../lib/api';
import { hasKeyForModel, modelNativeName, providerOfModel, providerTitle } from '../lib/providers';
import Icon from './Icon';
import LocalModelsSheet from './LocalModelsSheet';
import { BrandMark, brandOf, shortModel } from './ModelBrand';
import { useAgents } from '../lib/agents';
import { captureAgentError } from '../lib/agentErrors';
import { quickJobChatText, runAgent, type AgentMessage, type AgentStep, type UserPart } from '../lib/agent';
import { PERSONAS, personaColor } from '../lib/agents';
import { captureDiff, captureSheet } from '../lib/canvasCapture';
import { REASONING_OPTIONS, type ReasoningLevel } from '../lib/reasoning';
import { activeSheetOf, codeSummary, normalizeCode, pluralCalls, setSheetCode, storageKindOf, storageKindOne, TOOL_LABELS } from '@panel/core';
import { currentChatScope, onChatScopeChange, updateChatsInScope, useChats, type ChatAsk, type ChatEvent } from '../lib/chat';
import AskCard from './AskCard';
import ContextMenu, { type ContextAction } from './ContextMenu';
import { openFontGen } from '../lib/designUi';
import ContextDrawer, { type Attachment, type DrawerKind } from './ContextDrawer';
import { applyStylePreset } from '../lib/applyPreset';
import MarkdownText from '../lib/md';
import { openShownInWindow } from '../lib/liveWin';
import { readFileAsDataURL, shrinkImage } from '../lib/imageSize';
import type { StylePreset } from '../lib/presets';
import { captureLiveFromAnswer } from '../lib/liveProjects';
import { closeOpenLiveFence } from '../lib/liveBlocks';
import { openCurrentPreview } from '../lib/mockPreview';
import { openKitSheet } from '../lib/kitUi';
import { resetTurnUsage, startTurnUsage, takeTurnUsage, type TurnUsage } from '../lib/aiUsage';
import { trackFeatureUse } from '../lib/usageStats';
import { getNotifyPrefs, notifyUser } from '../lib/notify';
import { VoiceCall, useVoiceCall } from './VoiceCall';
import { VoiceSheet } from './VoiceHex';

type ChatMessage = import('../lib/chat').ChatMessage;

type Chat = import('../lib/chat').Chat;

/**
 * Активные ходы агентов на уровне модуля: панель чата размонтируется при уходе
 * на экран проектов, но ход обязан остановиться, когда открыт другой проект.
 */
interface ActiveRun {
  scope: string;
  /** Агент сам открыл проект и унёс диалог — ход продолжается в новой области. */
  onCarry: (next: string) => void;
  /** Пользователь открыл другой проект — ход останавливается, правки не пишутся. */
  onSwitch: () => void;
}
const ACTIVE_RUNS = new Map<string, ActiveRun>();

/**
 * Кэшируемый слепок переписки с шагами инструментов: следующая реплика продолжает
 * тот же префикс запроса (инструменты → система → переписка), поэтому провайдер
 * отдаёт его из кэша, а не пересчитывает заново.
 */
type TraceMessage = { role: string; content: string | unknown[] };
const CHAT_TRACES = new Map<string, { model: string; trace: TraceMessage[]; uiCount: number }>();

onChatScopeChange((next, prev, carry) => {
  for (const run of ACTIVE_RUNS.values()) {
    if (run.scope !== prev) continue;
    if (carry) {
      run.scope = next;
      run.onCarry(next);
      continue;
    }
    run.onSwitch();
  }
});


const DOT_COLORS = ['#3b6ef5', '#e5484d', '#f5a524', '#30a46c', '#8e4ec6', '#12a594'];

const PRESETS = [
  'Собери экран лендинга 1440x900: шапка, крупный заголовок, два блока преимуществ и кнопка',
  'Добавь заголовок «Наш сервис» и подзаголовок на холст',
  'Сделай три карточки с иконками в ряд'
];

/** Куда поехать курсору агента для операции. */
function targetOf(op: PanelOp, doc: PanelDocument): { x: number; y: number } | null {
  const find = (id: string): SceneNode | null => {
    let found: SceneNode | null = null;
    const walk = (list: SceneNode[]) => {
      for (const n of list) {
        if (n.id === id) {
          found = n;
          return;
        }
        const kids = (n as unknown as { children?: SceneNode[] }).children;
        if (kids) walk(kids);
      }
    };
    walk(doc.nodes);
    return found;
  };
  if (op.op === 'add_node') {
    return { x: op.node?.x ?? 0, y: op.node?.y ?? 0 };
  }
  if (op.op === 'add_image') {
    return { x: op.x ?? 0, y: op.y ?? 0 };
  }
  const ids: string[] =
    'id' in op && typeof (op as { id?: string }).id === 'string'
      ? [(op as { id: string }).id]
      : 'ids' in op && Array.isArray((op as { ids?: string[] }).ids)
        ? (op as { ids: string[] }).ids
        : [];
  const node = ids.length ? find(ids[0]) : null;
  if (node) return { x: node.x + node.w / 2, y: node.y + node.h / 2 };
  return null;
}

/** Правильное склонение: 1 шаг, 2 шага, 5 шагов. */
function pluralStep(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return 'шаг';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'шага';
  return 'шагов';
}

/** Первая непустая строка текста — короткое превью для свёрнутого блока. */
function firstLine(text: string | undefined, max = 110): string {
  const line = (text ?? '')
    .split('\n')
    .map((s) => s.replace(/[*`#>_~]+/g, '').trim())
    .find((s) => s.length > 0) ?? '';
  return line.length > max ? line.slice(0, max).trimEnd() + '…' : line;
}

/** Последние ~две строки текста агента — живое превью в свёрнутом чате. */
function tailPreview(text: string | undefined, max = 110): string {
  const clean = (text ?? '').replace(/[*`#>_~]+/g, '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (clean.length <= max) return clean;
  let tail = clean.slice(clean.length - max);
  const cut = tail.search(/\s/);
  if (cut > 0 && cut < max * 0.4) tail = tail.slice(cut + 1);
  return '…' + tail.trimStart();
}

/** Разбирает data URL картинки на mime и base64. */
function dataUrlParts(src: string): { mime: string; data: string } | null {
  const m = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(src);
  return m ? { mime: m[1], data: m[2] } : null;
}

/** Закрывает текущую (стримящуюся) реплику модели в ленте событий. */
function closeLiveSay(events: ChatEvent[]): ChatEvent[] {
  const last = events[events.length - 1];
  if (last && last.kind === 'say' && last.status === 'run') {
    events[events.length - 1] = { ...last, status: 'done' };
  }
  return events;
}

/** Лента шагов агента: размышления и вызовы по порядку (старые сообщения — из reasoning и calls). */
function buildTimeline(m: ChatMessage): ChatEvent[] {
  if (m.events?.length) return m.events;
  const out: ChatEvent[] = [];
  if (m.reasoning) {
    const t = stripToolBlocks(m.reasoning);
    if (t) out.push({ kind: 'thinking', text: t });
  }
  for (const call of m.calls ?? []) {
    out.push({ kind: 'tool', label: call.label, detail: call.detail, more: call.more, status: call.status });
  }
  return out;
}

function markCallDone(chatId: string, agent: string, detail: string): void {
  useChats.getState().patchActive((c) => {
    if (c.id !== chatId) return c;
    const idx = c.messages.findIndex(
      (m) => m.role === 'agent' && m.agent === agent && m.error === undefined && !m.ops
    );
    if (idx < 0) return c;
    const copy = c.messages.slice();
    const msg = copy[idx];
    const calls = (msg.calls ?? []).map((call) =>
      call.status === 'run' && (!detail || call.detail === detail) ? { ...call, status: 'done' as const } : call
    );
    copy[idx] = { ...msg, calls };
    return { ...c, messages: copy };
  });
}

function describeOp(op: PanelOp): string {
  if (op.op === 'add_node') return op.node?.name ?? op.node?.type ?? '';
  if (op.op === 'add_image') return op.prompt ?? '';
  if ('id' in op && typeof op.id === 'string') return op.id;
  if ('ids' in op && Array.isArray(op.ids)) return op.ids.join(', ');
  return '';
}

/** Убирает из ответа модели технический JSON с операциями. */
function cleanAgentText(text: string): string {
  // В готовом ответе тоже не показываем сырые вызовы (DSML / JSON-инструменты).
  text = stripToolBlocks(text ?? '');
  const i = text.search(/\{\s*"summary"/);
  if (i >= 0) {
    try {
      const end = text.lastIndexOf('}');
      const json = JSON.parse(text.slice(i, end + 1));
      if (json?.summary) return String(json.summary);
    } catch {
      /* не разобрали — отдаём текст без JSON */
    }
    return text.slice(0, i).trim();
  }
  return text.replace(/```json?/g, '').trim();
}

function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (m && s) return m + ' мин ' + String(s).padStart(2, '0') + ' с';
  if (m) return m + ' мин';
  return s + ' с';
}

/** Токены числом с разрядкой: 12 345. */
function formatTokens(n: number): string {
  return String(Math.max(0, Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
}

/** Короткая строка токенов ответа: вход → выход и доля кэша. */
function usageLine(u: TurnUsage): string {
  const approx = u.estimated > 0 && u.estimated === u.requests ? '≈ ' : '';
  return (
    'вход ' +
    approx +
    formatTokens(u.promptTokens) +
    ' → выход ' +
    formatTokens(u.completionTokens) +
    ' · кэш-хит ' +
    Math.round(u.cacheHitRate * 100) +
    '%' +
    (u.costUsd > 0 ? ' · ≈ ' + formatCostUsd(u.costUsd) : '')
  );
}

function timeLabel(at: number): string {
  return new Date(at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

interface AttachedNode {
  id: string;
  type: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  text?: string;
  fill?: string | null;
}

function describeAttached(nodes: AttachedNode[]): string {
  if (!nodes.length) return '';
  const lines = nodes.map((n) => {
    const parts = ['id=' + n.id, 'тип=' + n.type, 'имя=' + n.name, n.x + ',' + n.y + ' ' + n.w + 'x' + n.h];
    if (n.text) parts.push('текст="' + n.text + '"');
    if (n.fill) parts.push('заливка=' + n.fill);
    return '- ' + parts.join(', ');
  });
  return (
    '\\n\\nВыделенные на холсте объекты (их можно менять по этим id — update_node, move_node, delete_node, set_style):\\n' +
    lines.join('\\n')
  );
}

/** Расширения, которые читаем как текст, даже если тип пустой. */
const TEXT_FILE_EXT = new Set([
  'txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx',
  'html', 'htm', 'css', 'scss', 'sass', 'less', 'svg', 'xml', 'yml', 'yaml', 'sql',
  'py', 'php', 'rb', 'go', 'rs', 'java', 'kt', 'swift', 'sh', 'bat', 'ps1', 'env',
  'ini', 'toml', 'log', 'design', 'pen'
]);

function fileSizeText(n: number): string {
  if (n < 1024) return n + ' Б';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1).replace('.', ',') + ' КБ';
  return (n / 1024 / 1024).toFixed(1).replace('.', ',') + ' МБ';
}

export default function AgentPanel({
  onNeedAuth,
  title,
  emptyTitle = 'Спроси агента — он правит холст',
  mode,
  onExpand,
  onToggleMode,
  onCollapse,
  onResizeStart,
  onSheetGrab
}: {
  onNeedAuth: () => void;
  title: string;
  /** Заголовок пустого чата (в отдельном мини-чате он свой, без «холста»). */
  emptyTitle?: string;
  mode: 'compact' | 'full';
  onExpand: () => void;
  onToggleMode: () => void;
  onCollapse: () => void;
  onResizeStart?: (e: React.PointerEvent) => void;
  /** Потянуть шапку чата: высота едет за пальцем, отпускание — развернуть/свернуть. */
  onSheetGrab?: (e: React.PointerEvent, opts?: { tapToggle?: boolean }) => void;
}) {
  const doc = useEditor((s) => s.doc);
  const commit = useEditor((s) => s.commit);
  const beginTx = useEditor((s) => s.beginTx);
  const endTx = useEditor((s) => s.endTx);

  const select = useEditor((s) => s.select);
  const user = useCloud((s) => s.user);
  const chatModel = useCloud((s) => s.chatModel);
  const cloudModels = useCloud((s) => s.models);
  const models =
    (isLocalModel(chatModel) || isBridgeModel(chatModel)) && !cloudModels.includes(chatModel)
      ? [...cloudModels, chatModel]
      : cloudModels;
  const multitask = useCloud((s) => s.multitask);
  const branching = useCloud((s) => s.branching);
  const setModel = useCloud((s) => s.setModel);
  const reasoning = useCloud((s) => s.reasoning);
  const setReasoning = useCloud((s) => s.setReasoning);
  const loadModels = useCloud((s) => s.loadModels);

  const chats = useChats((s) => s.chats);
  const activeId = useChats((s) => s.activeId);
  const patchChat = useChats((s) => s.patchActive);
  const setChatsList = useChats((s) => s.setChatsList);
  const setChats = (updater: (list: Chat[]) => Chat[]) => {
    const list = typeof updater === 'function' ? updater(useChats.getState().chats) : updater;
    setChatsList(list);
  };
  const [input, setInput] = useState('');
  const [running, setRunning] = useState<Record<string, boolean>>({});
  const busy = !!running[activeId];
  // Пауза, остановка и очередь задач
  const [pausedMap, setPausedMap] = useState<Record<string, boolean>>({});
  const paused = !!pausedMap[activeId];
  const [queue, setQueue] = useState<string[]>([]);
  const [queues, setQueues] = useState<Record<string, string[]>>({});
  const [liveMap, setLiveMap] = useState<Record<string, { agent: string; action: string } | null>>({});
  const live = liveMap[activeId] ?? null;
  const [, setLiveState] = useState<{ agent: string; action: string } | null>(null);
  const pausedRef = useRef<Record<string, boolean>>({});
  const stopRef = useRef<Record<string, boolean>>({});
  /** Кнопки «остановить» у активных веток в карточках чата. */
  const branchStops = useRef<Record<string, () => void>>({});
  const stopBranch = (id: string): void => {
    try {
      branchStops.current[id]?.();
    } catch {
      /* ветка уже закончилась */
    }
  };
  const queueRef = useRef<string[]>([]);
  const queuesRef = useRef<Record<string, string[]>>({});
  const runningRef = useRef<Record<string, boolean>>({});
  const abortRef = useRef<Record<string, AbortController | undefined>>({});
  /** Оборвать текущий запрос к модели: задача останавливается сразу, не дожидаясь ответа. */
  const abortRun = (chatId: string) => {
    try {
      abortRef.current[chatId]?.abort();
    } catch {
      /* уже отменён */
    }
  };
  /** Область проекта, в которой начался ход агента: ответ пишется только в её чат. */
  const runScopeRef = useRef<Record<string, string>>({});
  /** Документ, над которым идёт ход: после открытия другого проекта агент не видит чужую доску. */
  const runDocRef = useRef<Record<string, import('@panel/core').Document>>({});
  /** Ход остановлен из-за открытия другого проекта — в новый проект ничего не пишем. */
  const abortedBySwitchRef = useRef<Record<string, boolean>>({});
  const [elapsed, setElapsed] = useState(0);
  const [rosterMap, setRosterMap] = useState<Record<string, Record<string, 'wait' | 'work' | 'done'>>>({});
  const roster = rosterMap[activeId] ?? {};
  const [codeOpen, setCodeOpen] = useState(false);
  // Жест за полоску посередине шапки: вверх — развернуть, вниз — свернуть.
  const [error, setError] = useState('');
  const lastPromptRef = useRef('');
  /** id сообщения агента для текущего хода — ключ: chatId + agent */
  const turnMsgIds = useRef<Record<string, string>>({});
  /** Ожидающие ответа вопросы агента: id вопроса → функция ответа. */
  const askHandlers = useRef<Map<string, (answer: string) => void>>(new Map());
  const answerAsk = (askId: string, text: string): void => {
    const h = askHandlers.current.get(askId);
    if (h) h(text);
  };
  const [codeTab, setCodeTab] = useState<'html' | 'css' | 'js'>('html');
  const [codeDraft, setCodeDraft] = useState<{ html: string; css: string; js: string }>({
    html: '',
    css: '',
    js: ''
  });
  const codeLive = useEditor((s) => s.codeLive);
  const setCodeLive = useEditor((s) => s.setCodeLive);
  const sheet = activeSheetOf(doc);
  const sheetCode = sheet?.code ?? null;
  // Пока панель открыта, черновик синхронизируется с кодом листа (правки агента, undo).
  useEffect(() => {
    if (!codeOpen) return;
    setCodeDraft({ html: sheetCode?.html ?? '', css: sheetCode?.css ?? '', js: sheetCode?.js ?? '' });
  }, [codeOpen, sheetCode?.html, sheetCode?.css, sheetCode?.js]);
  const applyCode = () => {
    const next = normalizeCode(codeDraft);
    const empty = !next.html && !next.css && !next.js;
    commit(setSheetCode(doc, empty ? null : next), 'code');
    setNote(empty ? 'Код пустой — лист остался в режиме блоков.' : 'Код применён: ' + codeSummary(next) + '.');
  };
  const [narrow, setNarrow] = useState(() => window.matchMedia('(max-width: 760px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 760px)');
    const on = () => setNarrow(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  // Одно меню настроек агента: агенты, сила мышления и модель — в одной кнопке.
  const [menu, setMenu] = useState<null | { rect: DOMRect }>(null);
  const [localOpen, setLocalOpen] = useState(false);
  const attached = useEditor((s) => s.attachedNodes);
  const startCursors = useAgents((s) => s.start);
  const setLocalKeyCloud = useCloud((s) => s.setLocalKey);
  const moveCursor = useAgents((s) => s.move);
  const stopCursors = useAgents((s) => s.stop);
  const clearCursors = useAgents((s) => s.clear);
  const setAttached = useEditor((s) => s.setAttachedNodes);
  const [listening, setListening] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [voiceHint, setVoiceHint] = useState('');
  const [note, setNote] = useState('');
  const summaryRef = useRef<HTMLDivElement | null>(null);
  const recogRef = useRef<any>(null);

  const startVoice = () => {
    const SR =
      (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
    if (!SR) {
      setVoiceHint('Голосовой ввод не поддерживается этим браузером');
      return;
    }
    try {
      const rec = new SR();
      rec.lang = 'ru-RU';
      rec.interimResults = true;
      rec.continuous = false;
      rec.onresult = (e: any) => {
        let text = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          text += e.results[i][0].transcript;
        }
        setInput(text);
      };
      rec.onend = () => setListening(false);
      rec.onerror = () => setListening(false);
      rec.start();
      recogRef.current = rec;
      setListening(true);
    } catch {
      setListening(false);
    }
  };

  const stopVoice = () => {
    try {
      recogRef.current?.stop();
    } catch {
      /* уже остановлено */
    }
    setListening(false);
  };
  const [ctxAnchor, setCtxAnchor] = useState<DOMRect | null>(null);
  const [drawer, setDrawer] = useState<DrawerKind | null>(null);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [zoomImg, setZoomImg] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const dragDepth = useRef(0);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const projects = useCloud((s) => s.projects);
  const listRef = useRef<HTMLDivElement | null>(null);

  const active = chats.find((c) => c.id === activeId) ?? chats[0];
  const messages = active?.messages ?? [];
  const modelLabel = chatModel || 'MiniMax';

  useEffect(() => {
    void loadModels();
  }, [loadModels]);

  const lastTextLength = messages[messages.length - 1]?.text?.length ?? 0;
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages.length, activeId, lastTextLength]);

  const patchActive = (fn: (c: Chat) => Chat) => patchChat(fn);

  // Один основной агент: в режиме мультитаска он сам запускает сабагентов.
  const activePersonas = useMemo(() => [PERSONAS[0]], []);

  // очередь показывается для активного чата
  useEffect(() => {
    setQueue(queuesRef.current[activeId] ?? []);
  }, [activeId]);

  // Секундомер работы агента — виден даже в свёрнутом чате
  const startedAt = useRef(0);
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => {
      setElapsed(Math.floor((Date.now() - startedAt.current) / 1000));
    }, 500);
    return () => clearInterval(t);
  }, [busy]);

  /** Добавить задачу в очередь — выполнится после текущей. */
  /** Очередь задач — внутри одного чата. Новый чат работает сам по себе. */
  const enqueue = (text: string, chatId: string = activeId) => {
    const t = text.trim();
    if (!t) return;
    const list = queuesRef.current[chatId] ?? [];
    const next = [...list, t];
    queuesRef.current[chatId] = next;
    setQueues((q) => ({ ...q, [chatId]: next }));
    if (chatId === activeId) {
      queueRef.current = next;
      setQueue(next);
      setInput('');
      setNote('В очереди чата: ' + next.length + '. Кнопка ▶ у задачи — выполнить её сейчас.');
    }
  };

  /** Отправить немедленно: текущая задача прерывается, промпт идёт первым. */
  const sendNow = (text: string, chatId: string = activeId) => {
    const t = text.trim();
    if (!t) return;
    stopRef.current[chatId] = true;
    pausedRef.current[chatId] = false;
    setPausedMap((m) => ({ ...m, [chatId]: false }));
    abortRun(chatId);
    const list = queuesRef.current[chatId] ?? [];
    const next = [t, ...list];
    queuesRef.current[chatId] = next;
    setQueues((q) => ({ ...q, [chatId]: next }));
    if (chatId === activeId) {
      queueRef.current = next;
      setQueue(next);
      setInput('');
    }
    setNote('Отправляю сразу — текущая задача прервётся.');
  };

  /** Выбранную задачу из очереди выполнить прямо сейчас: текущая прерывается, эта — первой. */
  const forceQueued = (index: number, chatId: string = activeId) => {
    const list = queuesRef.current[chatId] ?? [];
    const task = list[index];
    if (task === undefined) return;
    const rest = list.filter((_, k) => k !== index);
    if (runningRef.current[chatId]) {
      // Останавливаем текущую задачу и ставим выбранную первой: её подхватит
      // цикл, который запускает следующую задачу очереди после остановки.
      stopRef.current[chatId] = true;
      pausedRef.current[chatId] = false;
      setPausedMap((m) => ({ ...m, [chatId]: false }));
      abortRun(chatId);
      const next = [task, ...rest];
      queuesRef.current[chatId] = next;
      setQueues((q) => ({ ...q, [chatId]: next }));
      if (chatId === activeId) {
        queueRef.current = next;
        setQueue(next);
      }
      setNote('Прерываю текущую задачу — запускаю выбранную…');
    } else {
      queuesRef.current[chatId] = rest;
      setQueues((q) => ({ ...q, [chatId]: rest }));
      if (chatId === activeId) {
        queueRef.current = rest;
        setQueue(rest);
      }
      setNote('Запускаю задачу из очереди…');
      void send(task, chatId);
    }
  };

  const send = async (text: string, targetChatId?: string) => {
    const chatId = targetChatId ?? activeId;
    const prompt = text.trim();
    // Вложения, прикреплённые к строке ввода: фото уходят модели картинками,
    // файлы/ссылки — текстом в контекст. На холст они не добавляются.
    const atts = attachments;
    const imageAtts = atts.filter((a) => a.kind === 'image' && a.src);
    if (!prompt && !atts.length) return;
    if (runningRef.current[chatId]) {
      // этот чат уже работает — задача встаёт в очередь ЭТОГО чата
      if (prompt) enqueue(prompt, chatId);
      return;
    }
    const localModel = isLocalModel(chatModel);
    if (!chatModel.startsWith('pollinations/') && !localModel && !isBridgeModel(chatModel) && !hasKeyForModel(chatModel)) {
      setNote('Для модели ' + chatModel + ' нужен ключ — он в настройках → ИИ-агент.');
      onNeedAuth();
      return;
    }
    const started = Date.now();
    const runScope = currentChatScope();
    runScopeRef.current[chatId] = runScope;
    abortedBySwitchRef.current[chatId] = false;
    runDocRef.current[chatId] = useEditor.getState().doc;
    const inRun = (updater: (list: Chat[]) => Chat[]): void =>
      updateChatsInScope(runScopeRef.current[chatId] ?? runScope, updater);
    const prevMessages = useChats.getState().chats.find((c) => c.id === chatId)?.messages ?? [];
    const imagePreviews = imageAtts.map((a) => a.preview || a.src || '');
    const fileAtts = atts.filter((a) => a.kind !== 'image');
    const fileNames = fileAtts.map((a) => a.name);
    lastPromptRef.current = prompt;
    setInput('');
    setMenu(null);
    inRun((list) =>
      list.map((c) =>
        c.id === chatId
          ? {
              ...c,
              title: c.messages.length === 0 ? (prompt || (imageAtts.length ? 'Фото' : 'Файлы')).slice(0, 28) : c.title,
              messages: [
                ...c.messages,
                {
                  role: 'user',
                  text: prompt,
                  at: started,
                  ...(imagePreviews.length ? { images: imagePreviews } : {}),
                  ...(fileNames.length ? { files: fileNames } : {})
                },
                ...activePersonas.map((p) => ({
                  id: 'msg_' + started.toString(36) + '_' + p.name,
                  role: 'agent' as const,
                  agent: p.name,
                  text: '',
                  at: started,
                  status: 'thinking' as const,
                  calls: []
                }))
              ]
            }
          : c
      )
    );
    setRunning((r) => ({ ...r, [chatId]: true }));
    runningRef.current[chatId] = true;
    for (const p of activePersonas) {
      turnMsgIds.current[chatId + ':' + p.name] = 'msg_' + started.toString(36) + '_' + p.name;
    }
    setError('');
    startedAt.current = Date.now();
    setPausedMap((m) => ({ ...m, [chatId]: false }));
    pausedRef.current[chatId] = false;
    stopRef.current[chatId] = false;
    setLiveMap((m) => ({
      ...m,
      [chatId]: { agent: activePersonas[0].name, action: 'думает…' }
    }));
    setRosterMap((m) => ({
      ...m,
      [chatId]: Object.fromEntries(activePersonas.map((p) => [p.name, 'wait' as const]))
    }));
    setElapsed(0);
    setNote('Ждём ответ модели…');
    const waitNote = isLocalModel(chatModel)
      ? 'Локальная модель отвечает — первый ответ бывает долгим'
      : isBridgeModel(chatModel)
        ? bridgeProvider(chatModel) === 'antigravity'
          ? 'Antigravity думает — первый ответ через CLI бывает долгим'
          : 'Zed отвечает — ждём облачную модель аккаунта'
        : chatModel.startsWith('pollinations/')
          ? 'Бесплатный тариф Pollinations часто перегружен — подожди минуту'
          : 'Модель отвечает долго — проверь ключ и сеть';
    let waitTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => setNote(waitNote), 15000);
    // Любой признак жизни модели (видимый текст, размышления, шаг инструмента)
    // сбрасывает таймер и снимает подсказку «отвечает долго».
    const bumpWait = (): void => {
      if (waitTimer) clearTimeout(waitTimer);
      setNote((n) => (n === waitNote || n === 'Ждём ответ модели…' ? '' : n));
      waitTimer = setTimeout(() => setNote(waitNote), 15000);
    };

    // В запрос идёт вся переписка чата; окно 200k токенов и сдвиг старой половины —
    // в агенте (fitContextWindow): чат помнит контекст, но лимит никогда не превышается.
    const recentMessages = prevMessages;
    // Фото из последних двух сообщений пользователя с картинками держим в контексте
    // (в том числе на следующей реплике), остальные старые фото заменяем пометкой.
    const photoIdx = recentMessages
      .map((m, i) => (m.role === 'user' && m.images?.length ? i : -1))
      .filter((i) => i >= 0);
    const keepPhotos = new Set(photoIdx.slice(-2));
    const history: AgentMessage[] = recentMessages.map((m, i): AgentMessage => {
      if (m.role === 'user' && m.images?.length) {
        const keep = keepPhotos.has(i);
        const parts: UserPart[] = [
          {
            type: 'text',
            // Пометка одна и та же, пока фото не передаётся: текст старого сообщения
            // не должен меняться от реплики к реплике — иначе рвётся кэш префикса.
            text:
              (m.text || 'Прикреплённое изображение.') +
              (keep
                ? ''
                : ' [изображение приложено раньше и уже не передаётся — если нужно посмотреть, прикрепи фото снова]')
          }
        ];
        if (keep) {
          for (const pic of m.images) {
            const dp = dataUrlParts(pic);
            if (dp) parts.push({ type: 'image', source: { type: 'base64', media_type: dp.mime, data: dp.data } });
          }
        }
        return { role: 'user', content: parts };
      }
      return { role: m.role === 'user' ? 'user' : 'assistant', content: m.text || '' };
    });
    const contextNote = fileAtts.length
      ? ' [контекст: ' + fileAtts.map((a) => a.text ?? a.name).join(' | ') + ']'
      : '';
    const userText = (prompt || (imageAtts.length ? 'Используй прикреплённое изображение.' : '')) + contextNote;
    const userParts: UserPart[] = [{ type: 'text', text: userText }];
    for (const a of imageAtts) {
      const dp = dataUrlParts(a.src || '');
      if (dp) userParts.push({ type: 'image', source: { type: 'base64', media_type: dp.mime, data: dp.data } });
    }
    const userContent: AgentMessage['content'] = userParts.length > 1 ? userParts : userText;
    // Слепок прошлой реплики (с шагами инструментов) важнее истории из ленты: он
    // байт-в-байт совпадает с прошлым запросом, и провайдер попадает в свой кэш.
    // Годится, только пока чат и модель те же: число сообщений ленты не изменилось.
    const savedTrace = CHAT_TRACES.get(chatId);
    const traceOk =
      !!savedTrace &&
      savedTrace.model === chatModel &&
      savedTrace.uiCount === recentMessages.length &&
      savedTrace.trace.length > 0 &&
      !isLocalModel(chatModel) &&
      !isBridgeModel(chatModel) &&
      !chatModel.startsWith('pollinations/');
    const apiMessages: AgentMessage[] = [
      ...(traceOk ? (savedTrace!.trace as unknown as AgentMessage[]) : history),
      { role: 'user', content: userContent }
    ];
    setAttachments([]);

    const agentSteps: AgentStep[] = [];
    const issues: string[] = [];
    const controller = new AbortController();
    abortRef.current[chatId] = controller;
    ACTIVE_RUNS.set(chatId, {
      scope: runScope,
      onCarry: (next) => {
        runScopeRef.current[chatId] = next;
      },
      onSwitch: () => {
        abortedBySwitchRef.current[chatId] = true;
        stopRef.current[chatId] = true;
        try {
          controller.abort();
        } catch {
          /* уже отменён */
        }
      }
    });
    startCursors(activePersonas.length);
    beginTx('агент');
    const beforeShot = doc.nodes && doc.nodes.length ? await captureSheet(doc.size, 700) : null;
    try {
      trackFeatureUse('agent:send');
      startTurnUsage();
      const result = await runAgent({
        messages: apiMessages,
        model: chatModel,
        personas: activePersonas,
        multitask,
        branching,
        reasoning,
        signal: controller.signal,
        shouldStop: () => !!stopRef.current[chatId],
        sessionId: 'chat-' + chatId,
        // Фоновый мини-агент (quick_search / quick_console) закончил уже после хода —
        // показываем его ответ отдельным сообщением в чате.
        onQuickResult: (job) => {
          if (abortedBySwitchRef.current[chatId]) return;
          const report = quickJobChatText(job);
          const qAt = Date.now();
          inRun((list) =>
            list.map((c) =>
              c.id === chatId
                ? {
                    ...c,
                    messages: [
                      ...c.messages,
                      {
                        id: 'msg_' + qAt.toString(36) + '_' + job.id,
                        role: 'agent' as const,
                        agent: activePersonas[0]?.name,
                        text: report,
                        at: qAt,
                        status: 'done' as const,
                        events: [{ kind: 'note' as const, text: 'Фоновый мини-агент закончил', status: 'done' as const }]
                      }
                    ]
                  }
                : c
            )
          );
          setNote('Фоновый мини-агент закончил — результат в чате');
        },
        // Уточняющий вопрос пользователю: карточка в чате, ход ждёт ответ (или отмену).
        onAsk: (agentName, ask) =>
          new Promise<string>((resolve) => {
            if (abortedBySwitchRef.current[chatId] || controller.signal.aborted || stopRef.current[chatId]) {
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
            const targetId = turnMsgIds.current[chatId + ':' + agentName];
            inRun((list) =>
              list.map((c) => {
                if (c.id !== chatId) return c;
                const msgs = c.messages.slice();
                let idx = targetId ? msgs.findIndex((m) => m.id === targetId) : -1;
                if (idx < 0) {
                  for (let i = msgs.length - 1; i >= 0; i--) {
                    if (msgs[i].role === 'agent' && msgs[i].error === undefined && msgs[i].at >= started && !msgs[i].ops) {
                      idx = i;
                      break;
                    }
                  }
                }
                if (idx >= 0) {
                  msgs[idx] = { ...msgs[idx], asks: [...(msgs[idx].asks ?? []), item] };
                } else {
                  msgs.push({
                    id: 'msg_' + id,
                    role: 'agent' as const,
                    agent: agentName,
                    text: '',
                    at: Date.now(),
                    status: 'working' as const,
                    asks: [item]
                  });
                }
                return { ...c, messages: msgs };
              })
            );
            setNote('Агент задаёт вопрос — ответьте в чате');
            let done = false;
            const finish = (answer: string) => {
              if (done) return;
              done = true;
              askHandlers.current.delete(id);
              const clean = String(answer ?? '').trim();
              const shown = clean && clean !== '(пропущено)' ? clean : undefined;
              inRun((list) =>
                list.map((c) =>
                  c.id !== chatId
                    ? c
                    : {
                        ...c,
                        messages: c.messages.map((m) =>
                          m.asks && m.asks.some((a) => a.id === id)
                            ? {
                                ...m,
                                asks: (m.asks ?? []).map((a) =>
                                  a.id === id ? { ...a, answer: shown, ...(shown ? { cancelled: false } : { cancelled: true }) } : a
                                )
                              }
                            : m
                        )
                      }
                )
              );
              resolve(clean);
            };
            askHandlers.current.set(id, finish);
            controller.signal.addEventListener('abort', () => finish(''), { once: true });
          }),
        onAgentDone: (name) => {
          if (abortedBySwitchRef.current[chatId]) return;
          setRosterMap((m) => ({
            ...m,
            [chatId]: { ...(m[chatId] ?? {}), [name]: 'done' }
          }));
        },
        onIssue: (text) => {
          issues.push(text);
          setError(text);
        },
        onNotice: (agentName, text) => {
          if (abortedBySwitchRef.current[chatId]) return;
          inRun((list) =>
            list.map((c) => {
              if (c.id !== chatId) return c;
              const targetId = turnMsgIds.current[chatId + ':' + agentName];
              const idx = c.messages.findIndex(
                (m) =>
                  m.role === 'agent' &&
                  m.error === undefined &&
                  !m.ops &&
                  (targetId ? m.id === targetId : m.agent === agentName)
              );
              if (idx < 0) return c;
              const copy = c.messages.slice();
              copy[idx] = {
                ...copy[idx],
                events: [...(copy[idx].events ?? []), { kind: 'note' as const, text, status: 'done' as const }]
              };
              return { ...c, messages: copy };
            })
          );
        },
        onCheckpoint: (checkpoint) => {
          if (abortedBySwitchRef.current[chatId]) return;
          const text = 'Контрольная точка контекста:\n' + checkpoint;
          inRun((list) =>
            list.map((c) => {
              if (c.id !== chatId) return c;
              const targetId = turnMsgIds.current[chatId + ':' + (activePersonas[activePersonas.length - 1]?.name ?? 'Дизайнер')];
              const idx = c.messages.findIndex(
                (m) => m.role === 'agent' && m.error === undefined && !m.ops && (targetId ? m.id === targetId : true)
              );
              if (idx < 0) return c;
              const copy = c.messages.slice();
              copy[idx] = {
                ...copy[idx],
                events: [...(copy[idx].events ?? []), { kind: 'note' as const, text, status: 'done' as const }]
              };
              return { ...c, messages: copy };
            })
          );
        },
        onBranch: (ev) => {
          if (abortedBySwitchRef.current[chatId]) return;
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
                : ev.steps + ' ' + pluralStep(ev.steps ?? 0) + ' · ' + tokText + (ev.ok ? '' : ' · не справилась');
          inRun((list) =>
            list.map((c) => {
              if (c.id !== chatId) return c;
              const targetId = turnMsgIds.current[chatId + ':Дизайнер'];
              const idx = c.messages.findIndex(
                (m) => m.role === 'agent' && m.error === undefined && !m.ops && (targetId ? m.id === targetId : true)
              );
              if (idx < 0) return c;
              const copy = c.messages.slice();
              const events = [...(copy[idx].events ?? [])];
              if (ev.phase === 'start') {
                events.push({
                  kind: 'branch' as const,
                  branchId: ev.id,
                  text: ev.label,
                  detail,
                  status: 'run' as const
                });
              } else {
                const j = events.findIndex((e) => e.branchId === ev.id);
                const done = {
                  kind: 'branch' as const,
                  branchId: ev.id,
                  text: ev.label,
                  detail,
                  more: ev.log || (ev.stopped ? 'Ветка остановлена пользователем.' : ''),
                  status: 'done' as const
                };
                if (j >= 0) events[j] = { ...events[j], ...done };
                else events.push(done);
              }
              copy[idx] = { ...copy[idx], events, status: 'working' as const };
              return { ...c, messages: copy };
            })
          );
          bumpWait();
        },
        captureShot: (region) => {
          if (abortedBySwitchRef.current[chatId]) return Promise.resolve(null);
          const d = runDocRef.current[chatId] ?? useEditor.getState().doc;
          return captureSheet(d.size, 1100, region);
        },
        onShow: (agentName, item) => {
          if (abortedBySwitchRef.current[chatId]) return;
          if (item.page || item.win) openShownInWindow(item);
          inRun((list) =>
            list.map((c) =>
              c.id === chatId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.role === 'agent' &&
                      (turnMsgIds.current[chatId + ':' + agentName]
                        ? m.id === turnMsgIds.current[chatId + ':' + agentName]
                        : m.agent === agentName)
                        ? { ...m, show: [...(m.show ?? []), item] }
                        : m
                    )
                  }
                : c
            )
          );
          bumpWait();
        },
        onImage: (agentName, dataUrl) => {
          if (abortedBySwitchRef.current[chatId]) return;
          inRun((list) =>
            list.map((c) =>
              c.id === chatId
                ? {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.role === 'agent' &&
                      !m.image &&
                      (turnMsgIds.current[chatId + ':' + agentName]
                        ? m.id === turnMsgIds.current[chatId + ':' + agentName]
                        : m.agent === agentName)
                        ? { ...m, image: dataUrl }
                        : m
                    )
                  }
                : c
            )
          );
        },
        onNotify: (agentName, payload) => {
          if (abortedBySwitchRef.current[chatId]) return;
          notifyUser({
            kind: payload.kind,
            title:
              payload.title ||
              (payload.kind === 'call' ? agentName + ' звонит' : agentName + ' · уведомление'),
            body: payload.text,
            agent: agentName,
            card: payload.kind === 'call'
          });
        },
        waitResume: async () => {
          while (pausedRef.current[chatId] && !stopRef.current[chatId]) {
            await new Promise((r) => setTimeout(r, 150));
          }
        },
        doc: runDocRef.current[chatId] ?? doc,
        getDoc: () => {
          // Пока ход активен в своём проекте — живой документ; после открытия чужого
          // проекта продолжаем на своём снимке, чтобы не задеть новую доску.
          if (abortedBySwitchRef.current[chatId]) return runDocRef.current[chatId] ?? doc;
          return useEditor.getState().doc;
        },
        onDelta: (agentName, delta) => {
          if (abortedBySwitchRef.current[chatId]) return;
          setRosterMap((m) => {
            const cur = m[chatId] ?? {};
            return {
              ...m,
              [chatId]: cur[agentName] === 'done' ? cur : { ...cur, [agentName]: 'work' }
            };
          });
          setLiveMap((m) => {
            const cur = m[chatId];
            return {
              ...m,
              [chatId]:
                cur && cur.agent === agentName ? cur : { agent: agentName, action: 'печатает…' }
            };
          });
          inRun((list) =>
            list.map((c) => {
              if (c.id !== chatId) return c;
              const targetId = turnMsgIds.current[chatId + ':' + agentName];
              const idx = c.messages.findIndex(
                (m) =>
                  m.role === 'agent' &&
                  m.error === undefined &&
                  !m.ops &&
                  (targetId ? m.id === targetId : m.agent === agentName)
              );
              const events = [...(c.messages[idx]?.events ?? [])];
              const lastEv = events[events.length - 1];
              if (lastEv && lastEv.kind === 'say' && lastEv.status === 'run') {
                events[events.length - 1] = { ...lastEv, text: (lastEv.text ?? '') + delta };
              } else {
                events.push({ kind: 'say', text: delta, status: 'run' });
              }
              bumpWait();
              if (idx >= 0) {
                const copy = c.messages.slice();
                copy[idx] = { ...copy[idx], text: copy[idx].text + delta, events, status: 'working' };
                return { ...c, messages: copy };
              }
              return {
                ...c,
                messages: [
                  ...c.messages,
                  { role: 'agent', agent: agentName, text: delta, at: started, status: 'working', events }
                ]
              };
            })
          );
        },
        onReasoning: (agentName, text) => {
          if (abortedBySwitchRef.current[chatId]) return;
          inRun((list) =>
            list.map((c) => {
              if (c.id !== chatId) return c;
              const targetId = turnMsgIds.current[chatId + ':' + agentName];
              const idx = c.messages.findIndex(
                (m) =>
                  m.role === 'agent' &&
                  m.error === undefined &&
                  !m.ops &&
                  (targetId ? m.id === targetId : m.agent === agentName)
              );
              if (idx < 0) return c;
              const copy = c.messages.slice();
              const events = [...(copy[idx].events ?? [])];
              // Поток размышлений приходит кусками: склеиваем подряд идущие
              // куски в один блок, а не показываем каждый дельтой отдельно.
              bumpWait();
              const lastEv = events[events.length - 1];
              if (lastEv && lastEv.kind === 'thinking') {
                events[events.length - 1] = { ...lastEv, text: (lastEv.text ?? '') + text, status: 'run' };
              } else {
                closeLiveSay(events);
                events.push({ kind: 'thinking', text, status: 'run' });
              }
              copy[idx] = {
                ...copy[idx],
                reasoning: (copy[idx].reasoning ?? '') + text,
                events,
                status: 'thinking'
              };
              return { ...c, messages: copy };
            })
          );
        },
        onTool: (agentName, step, nextDoc) => {
          if (abortedBySwitchRef.current[chatId]) return;
          agentSteps.push(step);
          setRosterMap((m) => {
            const cur = m[chatId] ?? {};
            return {
              ...m,
              [chatId]: cur[agentName] === 'done' ? cur : { ...cur, [agentName]: 'work' }
            };
          });
          const execCmd =
            step.tool === 'dev' && String(step.args.action ?? '') === 'exec'
              ? String(step.args.cmd ?? '').trim()
              : step.tool === 'computer' && String(step.args.action ?? '') === 'exec'
                ? String(step.args.cmd ?? '').trim()
                : '';
          const stepLabel = execCmd ? 'Терминал' : TOOL_LABELS[step.tool] ?? step.tool;
          // У команды терминала в строке шага — сама команда и код возврата,
          // а полный вывод раскрывается под ней.
          const stepDetail = execCmd
            ? firstLine(step.summary, 100)
            : step.summary.length > 220
              ? step.summary.slice(0, 220) + '…'
              : step.summary;
          const stepMore = execCmd && step.summary.length > 100 ? step.summary.slice(0, 4000) : '';
          setLiveMap((m) => ({
            ...m,
            [chatId]: { agent: agentName, action: stepLabel }
          }));
          if (step.target) moveCursor(agentName, step.target.x, step.target.y);
          if (step.tool === 'select_nodes') {
            const list = Array.isArray(step.args.ids) ? (step.args.ids as string[]) : [];
            if (list.length) select(list);
          }
          runDocRef.current[chatId] = nextDoc;
          commit(nextDoc, 'agent');
          inRun((list) =>
            list.map((c) => {
              if (c.id !== chatId) return c;
              const targetId = turnMsgIds.current[chatId + ':' + agentName];
              const idx = c.messages.findIndex(
                (m) =>
                  m.role === 'agent' &&
                  m.error === undefined &&
                  !m.ops &&
                  (targetId ? m.id === targetId : m.agent === agentName)
              );
              if (idx < 0) return c;
              const copy = c.messages.slice();
              const msg = copy[idx];
              const calls = [...(msg.calls ?? [])];
              calls.push({
                label: stepLabel,
                detail: stepDetail,
                status: 'run',
                ...(stepMore ? { more: stepMore } : {})
              });
              bumpWait();
              const events = closeLiveSay([...(msg.events ?? [])]).map((ev) =>
                ev.kind === 'thinking' ? { ...ev, status: 'done' as const } : ev
              );
              events.push({
                kind: 'tool',
                label: stepLabel,
                detail: stepDetail,
                ...(stepMore ? { more: stepMore } : {}),
                status: 'run'
              });
              copy[idx] = { ...msg, calls, events, status: 'working' };
              return { ...c, messages: copy };
            })
          );
        }
      });

      const fallbackNote = result.fallback
        ? '\n\n_Ответила бесплатная модель Pollinations._'
        : '';
      const swarmNote =
        result.agents.length > 1
          ? '\n\n_Рой: ' +
            result.agents.map((a) => a.name + ' — ' + a.steps.length).join(', ') +
            ' правок._'
          : '';

      stopCursors();
      clearTimeout(waitTimer);
      setNote('');
      endTx('агент');
      const turnUsage = takeTurnUsage();
      const lastAgentName = result.agents[result.agents.length - 1]?.name;
      const abortedBySwitch = !!abortedBySwitchRef.current[chatId];
      const stopNote =
        '\n\n_Ход остановлен: открыт другой проект. Правки в новый проект не вносились — задача осталась в чате этого проекта._';
      // Снимок «после» и diff: что изменилось за ход. После смены проекта — не снимаем чужую доску.
      const liveDoc = abortedBySwitch ? runDocRef.current[chatId] ?? doc : useEditor.getState().doc;
      const afterShot =
        !abortedBySwitch && liveDoc.nodes && liveDoc.nodes.length ? await captureSheet(liveDoc.size, 700) : null;
      const diffShot = !abortedBySwitch && beforeShot && afterShot ? await captureDiff(beforeShot, afterShot) : null;
      // Живые страницы из ответа сохраняем в Библиотеку → Проекты (оценка, рейтинг, переиспользование).
      const liveNotes = new Map<string, string>();
      if (!abortedBySwitch) for (const ag of result.agents) {
        try {
          const caps = await captureLiveFromAnswer(ag.text || '', { source: prompt, author: ag.name });
          if (caps.length) {
            const listed = caps.map(
              (c) =>
                '«' +
                c.project.title +
                '» · оценка ' +
                c.project.score +
                '/10' +
                (c.created ? '' : ' · уже в библиотеке')
            );
            liveNotes.set(ag.name, '\n\n_Сохранено в Библиотеку → Проекты: ' + listed.join('; ') + '._');
          }
        } catch {
          /* сохранение не должно ломать ответ */
        }
      }
      inRun((list) =>
        list.map((c) =>
          c.id === chatId
            ? {
                ...c,
                messages: c.messages.map((m) => {
                  if (m.role !== 'agent' || m.ops) return m;
                  // Только сообщения этого хода: иначе следующий ответ затирает прошлые
                  // (у текстовых ответов ops = 0, и они подходили под условие выше).
                  if (m.at < started) return m;
                  const finalText = cleanAgentText(
                    result.agents.find((a) => a.name === m.agent)?.text || m.text
                  );
                  const evs = [...(m.events ?? [])];
                  // Хвост ленты — последняя реплика модели: это и есть ответ,
                  // она уходит в «Ответ» с форматированием, а не дублируется этапом.
                  let tailText = '';
                  while (evs.length && evs[evs.length - 1].kind === 'say') {
                    const ev = evs.pop();
                    if (!tailText) tailText = ev?.text ?? '';
                  }
                  const notes =
                    fallbackNote +
                    (m.agent === result.agents[result.agents.length - 1]?.name ? swarmNote : '') +
                    (liveNotes.get(m.agent ?? '') ?? '');
                  // Ответ оборвался на html-блоке без закрывающего забора — закрываем его,
                  // чтобы чат показал страницу, а пометки после неё не попали в код.
                  const answerText = closeOpenLiveFence(finalText || cleanAgentText(tailText));
                  return {
                    ...m,
                    text: (answerText || (abortedBySwitch ? 'Ход остановлен.' : '')) + notes + (abortedBySwitch ? stopNote : ''),
                    ops: result.agents.find((a) => a.name === m.agent)?.steps.length ?? 0,
                    status: 'done' as const,
                    calls: (m.calls ?? []).map((call) => ({ ...call, status: 'done' as const })),
                    events: evs.map((ev) => ({ ...ev, status: 'done' as const })),
                    durationMs: Date.now() - started,
                    usage: m.agent === lastAgentName && turnUsage ? turnUsage : m.usage,
                    diff: m.agent === lastAgentName && !abortedBySwitch ? diffShot ?? undefined : undefined
                  };
                })
              }
            : c
        )
      );
      // Вкладка скрыта, а ход закончился: звоним (или тихо уведомляем), чтобы не пропустить ответ.
      if (!abortedBySwitch && typeof document !== 'undefined' && document.hidden) {
        const prefs = getNotifyPrefs();
        const lastText = cleanAgentText(result.agents[result.agents.length - 1]?.text || '')
          .replace(/[#*_`>|]+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 160);
        notifyUser({
          kind: prefs.callOnFinish ? 'call' : 'done',
          title: (lastAgentName || 'Агент') + (prefs.callOnFinish ? ' звонит' : ' закончил'),
          body: lastText || 'Задача выполнена, посмотри результат.',
          agent: lastAgentName
        });
      }
      // Слепок переписки сохраняем для следующей реплики (или сбрасываем, если ход шёл не по нативному протоколу).
      if (result.trace && result.trace.length && !abortedBySwitchRef.current[chatId]) {
        // Держим не больше двух десятков чатов: слепок со снимками бывает тяжёлым.
        if (CHAT_TRACES.size > 24 && !CHAT_TRACES.has(chatId)) {
          const oldest = CHAT_TRACES.keys().next().value;
          if (oldest) CHAT_TRACES.delete(oldest);
        }
        CHAT_TRACES.set(chatId, {
          model: chatModel,
          trace: result.trace as unknown as TraceMessage[],
          uiCount: prevMessages.length + 1 + activePersonas.length
        });
      } else {
        CHAT_TRACES.delete(chatId);
      }
    } catch (e) {
      clearTimeout(waitTimer);
      setNote('');
      endTx('агент');
      resetTurnUsage();
      const message = (e as Error).message;
      const aborted = !!abortedBySwitchRef.current[chatId];
      if (!aborted) {
        // Фоновый сбор: из этой ошибки соберётся отчёт о баге.
        captureAgentError({ source: 'agent', model: chatModel, sessionId: chatId, message });
      }
      const stopNote =
        '\n\n_Ход остановлен: открыт другой проект. Правки в новый проект не вносились._';
      // гасим незавершённые реплики агентов — иначе они навсегда остаются "думает…"
      inRun((list) =>
        list.map((c) =>
          c.id === chatId
            ? {
                ...c,
                messages: c.messages.map((m) =>
                  m.role === 'agent' &&
                  m.error === undefined &&
                  !m.ops &&
                  (m.status === 'thinking' || m.status === 'working')
                    ? {
                        ...m,
                        status: 'done' as const,
                        text: aborted
                          ? m.text
                            ? m.text + stopNote
                            : 'Ход остановлен: открыт другой проект — правки в него не вносились.'
                          : m.text || 'Не получилось.',
                        durationMs: Date.now() - started
                      }
                    : m
                )
              }
            : c
        )
      );
      if (aborted) setNote('Ход остановлен: открыт другой проект.');
      else setError(message);
    } finally {
      setRunning((r) => {
        const c = { ...r };
        delete c[chatId];
        return c;
      });
      runningRef.current[chatId] = false;
      abortRef.current[chatId] = undefined;
      ACTIVE_RUNS.delete(chatId);
      setLiveMap((m) => {
        const c = { ...m };
        delete c[chatId];
        return c;
      });
      // следующая задача этого же чата — только если он всё ещё в открытой области проекта
      const ownScope = runScopeRef.current[chatId] ?? '';
      const pending = queuesRef.current[chatId] ?? [];
      if (pending.length && !abortedBySwitchRef.current[chatId] && currentChatScope() === ownScope) {
        const nextTask = pending[0];
        const rest = pending.slice(1);
        queuesRef.current[chatId] = rest;
        setQueues((q) => ({ ...q, [chatId]: rest }));
        if (chatId === activeId) {
          queueRef.current = rest;
          setQueue(rest);
        }
        setTimeout(() => {
          void send(nextTask, chatId);
        }, 350);
      }
    }
  };

  // ── Голосовой звонок из чата: реплика уходит агенту, ответ озвучивается ──
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null);
  const callSendRef = useRef<(text: string) => Promise<string>>(async () => '');
  const sendForCall = async (text: string): Promise<string> => {
    const t = text.trim();
    if (!t) return '';
    const chatId = activeId;
    const beforeAt = Date.now();
    if (runningRef.current[chatId]) sendNow(t, chatId);
    else void send(t, chatId);
    const deadline = Date.now() + 240000;
    while (Date.now() < deadline) {
      await new Promise((res) => setTimeout(res, 200));
      const msgs = useChats.getState().chats.find((x) => x.id === chatId)?.messages ?? [];
      let userIdx = -1;
      for (let i = msgs.length - 1; i >= 0; i--) {
        const m = msgs[i];
        if (m.role === 'user' && m.text === t && m.at >= beforeAt) {
          userIdx = i;
          break;
        }
      }
      if (userIdx < 0) continue;
      const replies = msgs.slice(userIdx + 1).filter((m) => m.role === 'agent');
      if (!replies.length || runningRef.current[chatId]) continue;
      const busyReply = replies.some((m) => m.status === 'thinking' || m.status === 'working');
      if (busyReply) continue;
      const parts = replies.map((m) => cleanAgentText(m.text || '')).filter(Boolean);
      if (parts.length) return parts[parts.length - 1];
      const errText = replies.find((m) => m.error)?.text;
      return errText || '';
    }
    return '';
  };
  callSendRef.current = sendForCall;

  // Кнопка «Ответить» в уведомлении (например, Telegram) подставляет запрос в мини-чат,
  // а не в обычный чат — здесь этот запрос не обрабатывается.
  const call = useVoiceCall({
    model: chatModel,
    send: (text) => callSendRef.current(text),
    onEnd: () => window.setTimeout(() => composerInputRef.current?.focus(), 0)
  });
  const inCall = call.inCall;
  /** Звонок живёт только в развёрнутом чате: в свёрнутом он не помещается. */
  const beginCall = () => {
    setVoiceOpen(false);
    if (mode === 'compact') onExpand();
    void call.startCall();
  };
  useEffect(() => {
    if (inCall && mode === 'compact') onExpand();
  }, [inCall, mode, onExpand]);

  const onContextAction = (action: ContextAction) => {
    setCtxAnchor(null);
    if (action === 'file') {
      openPicker('file');
      return;
    }
    if (action === 'code') {
      setCodeOpen(true);
      return;
    }
    if (action === 'fontgen') {
      openFontGen();
      return;
    }
    if (action === 'forum') {
      location.hash = '#/app/forum';
      return;
    }
    setDrawer(action === 'styles' || action === 'library' ? 'library' : action);
  };

  const applyShader = (gradient: [string, string], radius: number, glass: number) => {
    const fill = 'linear-gradient(135deg, ' + gradient[0] + ', ' + gradient[1] + ')';
    const ids = useEditor.getState().selection.length ? useEditor.getState().selection : doc.nodes.map((n) => n.id);
    let next = doc;
    for (const id of ids) {
      next = updateNode(next, id, { fill, radius, glass } as unknown as Partial<SceneNode>);
    }
    commit(next, 'shader');
    setDrawer(null);
  };

  /** Открыть выбор файлов: 'photo' — только картинки, 'file' — любой файл. */
  const openPicker = (kind: 'photo' | 'file') => {
    const el = fileRef.current;
    if (!el) return;
    el.accept = kind === 'photo' ? 'image/*' : '';
    el.value = '';
    el.click();
  };

  const onFiles = async (files: FileList | File[] | null) => {
    if (!files || !files.length) return;
    const list = Array.from(files);
    const room = Math.max(0, 8 - attachments.length);
    if (!room) {
      setNote('К сообщению можно прикрепить не больше 8 вложений — убери лишние.');
      return;
    }
    const attached: Attachment[] = [];
    let offset = 0;
    const stamp = Date.now();
    for (const file of list.slice(0, room)) {
      const id = 'a' + stamp + '_' + offset;
      offset += 1;
      if (file.type.startsWith('image/')) {
        // Фото — вложение чата: миниатюра в строке ввода и картинка для модели.
        const raw = await readFileAsDataURL(file);
        const src = await shrinkImage(raw, 1600, 0.88);
        const preview = await shrinkImage(src, 640, 0.8);
        attached.push({
          id,
          kind: 'image',
          name: file.name,
          src,
          preview,
          text: 'Изображение ' + file.name
        });
        continue;
      }
      const ext = (file.name.split('.').pop() || '').toLowerCase();
      const textLike =
        /^text\//i.test(file.type) ||
        /^application\/(json|xml|javascript|typescript|x-sh|x-yaml|yaml|xhtml\+xml)/i.test(file.type) ||
        TEXT_FILE_EXT.has(ext);
      if (textLike && file.size <= 2 * 1024 * 1024) {
        // Текст и код: читаем содержимое и отдаём агенту первые 6000 символов.
        const raw = await file.slice(0, 300000).text().catch(() => '');
        const clean = raw.replace(/\u0000/g, '');
        const cap = 6000;
        const cut = clean.length > cap || file.size > 300000;
        attached.push({
          id,
          kind: 'file',
          name: file.name,
          text:
            'Файл ' + file.name + ':\n' + clean.slice(0, cap) +
            (cut ? '\n…(файл длиннее — переданы первые ' + cap + ' символов)' : '')
        });
      } else {
        // PDF, документы, архивы и прочее бинарное: в браузере не разбираем — передаём справку.
        attached.push({
          id,
          kind: 'file',
          name: file.name,
          text:
            'Файл ' + file.name + ' (' + (file.type || ext || 'файл') + ', ' + fileSizeText(file.size) +
            ') — содержимое не прочитано в браузере, передан только сам факт файла.'
        });
      }
    }
    if (attached.length) {
      setAttachments((a) => [...a, ...attached]);
      const single = attachments.length + attached.length === 1;
      setNote(
        single
          ? 'Вложение прикреплено к сообщению — уйдёт агенту вместе с запросом.'
          : 'Вложения прикреплены к сообщению — уйдут агенту вместе с запросом.'
      );
    }
  };

  const composer = (compact = false) => (
    <div className={'composer' + (compact ? ' compact' : '')}>
      {activePersonas.length > 1 ? (
        <div className="swarm-row">
          {activePersonas.map((p) => (
            <span key={p.name} className={'swarm-chip ' + (roster[p.name] ?? 'wait')}>
              <span className="swarm-dot" style={{ background: personaColor(p.name) }} />
              {p.name}
              <span className="swarm-state">
                {roster[p.name] === 'done' ? 'готово' : roster[p.name] === 'work' ? 'работает' : 'ждёт'}
              </span>
            </span>
          ))}
        </div>
      ) : null}
      {codeOpen ? (
        <div className="code-panel">
          <div className="code-head">
            <span>Код листа «{sheet?.name ?? ''}»</span>
            <span className="code-mode">{sheetCode ? 'режим кода' : 'режим блоков'}</span>
          </div>
          <div className="code-tabs">
            {(['html', 'css', 'js'] as const).map((t) => (
              <button
                key={t}
                type="button"
                className={'code-tab' + (codeTab === t ? ' active' : '')}
                onClick={() => setCodeTab(t)}
              >
                {t.toUpperCase()}
              </button>
            ))}
            <label className="code-live" title="Клики и наведение уходят в страницу — скрипты работают">
              <input type="checkbox" checked={codeLive} onChange={(e) => setCodeLive(e.target.checked)} />
              интерактив
            </label>
          </div>
          <textarea
            rows={10}
            spellCheck={false}
            value={codeDraft[codeTab]}
            placeholder={
              codeTab === 'html'
                ? '<section class="hero">…</section>'
                : codeTab === 'css'
                  ? '.hero{display:flex;gap:24px}'
                  : 'document.querySelector(".hero")…'
            }
            onChange={(e) => setCodeDraft((d) => ({ ...d, [codeTab]: e.target.value }))}
          />
          <div className="code-actions">
            <button type="button" className="insp-btn" onClick={() => setCodeOpen(false)}>
              Закрыть
            </button>
            <button
              type="button"
              className="insp-btn pv-code-open"
              title="Применить код и открыть лист в браузере — живая страница на весь экран"
              onClick={() => {
                applyCode();
                openCurrentPreview();
              }}
            >
              В браузере
            </button>
            <button
              type="button"
              className="insp-btn kit-open"
              title="Компоненты макета: смысловые блоки, графики, таблицы, интерактив"
              onClick={() => {
                applyCode();
                openKitSheet();
              }}
            >
              Компоненты
            </button>
            {sheetCode ? (
              <button
                type="button"
                className="insp-btn"
                onClick={() => {
                  commit(setSheetCode(doc, null), 'code clear');
                  setNote('Код убран — лист снова в режиме блоков.');
                }}
              >
                Вернуть блоки
              </button>
            ) : null}
            <button type="button" className="insp-btn wide" onClick={applyCode}>
              Применить
            </button>
          </div>
        </div>
      ) : null}
      {error ? (
        <div className="chat-error">
          <Icon name="alert" size={16} />
          <div className="chat-error-text">
            <span className="chat-error-head">{error.split(' → ')[0]}</span>
            {error.includes(' → ') ? (
              <details className="chat-error-more">
                <summary>подробнее</summary>
                {error.split(' → ').slice(1).join(' · ')}
              </details>
            ) : null}
          </div>
          <button
            type="button"
            className="insp-btn"
            onClick={() => {
              const text = lastPromptRef.current;
              setError('');
              if (text) void send(text);
            }}
          >
            Повторить
          </button>
          <button type="button" className="insp-btn" onClick={() => setError('')}>
            <Icon name="minus" size={14} />
          </button>
        </div>
      ) : null}
      {attachments.length ? (
        <div className="attach-files">
          {attachments.map((a) => (
            <span key={a.id} className={'attach-file ' + a.kind} title={a.name}>
              {a.kind === 'image' && (a.preview || a.src) ? (
                <button
                  type="button"
                  className="attach-file-thumb"
                  title="Открыть фото"
                  onClick={() => setZoomImg(a.src || a.preview || null)}
                >
                  <img src={a.preview || a.src} alt={a.name} />
                </button>
              ) : (
                <span className="attach-file-ico">
                  <Icon name={a.kind === 'image' ? 'image' : a.kind === 'url' ? 'chat' : 'file'} size={16} />
                </span>
              )}
              <span className="attach-file-name">{a.name}</span>
              <button
                type="button"
                className="attach-file-del"
                title="Убрать вложение"
                onClick={() => {
                  setAttachments((list) => {
                    const rest = list.filter((x) => x.id !== a.id);
                    if (!rest.length) {
                      setNote((n) => (/прикрепл(ено|ены) к сообщению/.test(n) ? '' : n));
                    }
                    return rest;
                  });
                }}
              >
                <Icon name="minus" size={12} />
              </button>
            </span>
          ))}
        </div>
      ) : null}
      {attached.length ? (
        <div className="attach-row">
          {attached.map((a) => (
            <span key={a.id} className="attach-chip">
              <Icon name="cursor" size={14} />
              {a.name}
              <button
                title="Открепить"
                onClick={() => setAttached(attached.filter((x) => x.id !== a.id))}
              >
                <Icon name="minus" size={12} />
              </button>
            </span>
          ))}
        </div>
      ) : null}
      {note ? (
        <div className="chat-hint">
          {note}{' '}
          {!hasKeyForModel(chatModel) && !isLocalModel(chatModel) && !isBridgeModel(chatModel) && !chatModel.startsWith('pollinations/') ? (
            <button className="link" onClick={onNeedAuth}>
              открыть настройки
            </button>
          ) : null}
        </div>
      ) : null}
      {voiceHint ? <div className="chat-hint">{voiceHint}</div> : null}
      {queue.length ? (
        <div className="queue-row">
          {queue.map((q, i) => (
            <span key={i} className="queue-chip">
              <span className="queue-num">{i + 1}</span>
              <span className="queue-text">{q.length > 46 ? q.slice(0, 46) + '…' : q}</span>
              <button
                className="queue-go"
                title="Выполнить сейчас — прервать текущую задачу"
                onClick={() => forceQueued(i)}
              >
                <Icon name="play" size={12} />
              </button>
              <button
                title="Убрать из очереди"
                onClick={() => {
                  const list = queuesRef.current[activeId] ?? [];
                  const next = list.filter((_, k) => k !== i);
                  queuesRef.current[activeId] = next;
                  queueRef.current = next;
                  setQueue(next);
                  setQueues((q) => ({ ...q, [activeId]: next }));
                }}
              >
                <Icon name="minus" size={12} />
              </button>
            </span>
          ))}
        </div>
      ) : null}
      {!hasKeyForModel(chatModel) && !chatModel.startsWith('pollinations/') && !isLocalModel(chatModel) && !isBridgeModel(chatModel) ? (
        <div className="chat-hint">
          Ключ для этой модели — в настройках → ИИ-агент.{' '}
          <button className="link" onClick={onNeedAuth}>
            открыть
          </button>
        </div>
      ) : null}
      {chatModel.startsWith('pollinations/') ? (
        <div className="chat-hint">Бесплатная модель — работает прямо из браузера.</div>
      ) : null}
      {isLocalModel(chatModel) ? (
        <div className="chat-hint">Локальная модель — работает на твоём компьютере, ключ не нужен.</div>
      ) : null}
      {isBridgeModel(chatModel) ? (
        <div className="chat-hint">
          {bridgeProvider(chatModel) === 'antigravity'
            ? 'Antigravity — бесплатная квота Google-аккаунта через CLI agy, ключ не нужен.'
            : 'Zed — облачная модель аккаунта Zed, бесплатно, ключ не нужен.'}
        </div>
      ) : null}
      <div className="composer-pill">
        <textarea
          ref={composerInputRef}
          rows={1}
          placeholder={narrow ? 'Написать сообщение…' : 'Create, plan, or research... @ to attach, / for'}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onPaste={(e) => {
            // Фото и файлы из буфера в строке ввода — вложения чата, а не объекты на холсте.
            const clip: File[] = [];
            for (const it of Array.from(e.clipboardData?.items ?? [])) {
              if (it.kind !== 'file') continue;
              const f = it.getAsFile();
              if (f) clip.push(f);
            }
            if (!clip.length) return;
            e.preventDefault();
            void onFiles(clip);
          }}
          onKeyDown={(e) => {
            const isEnter = e.key === 'Enter' || e.keyCode === 13;
            if (isEnter && e.shiftKey && busy) {
              e.preventDefault();
              sendNow(input);
              return;
            }
            if (isEnter && !e.shiftKey) {
              e.preventDefault();
              // Очередь не копим: сообщение при работе агента уходит сразу в чат.
              if (busy) sendNow(input);
              else void send(input);
            }
          }}
        />
        <div className="pill-actions">
          <div className="pill-left">
            <button
              className="ico-btn pill-plus"
              data-pick="context"
              title="Добавить в контекст: доска, фото или файл"
              aria-label="Добавить в контекст"
              onClick={(e) => setCtxAnchor(ctxAnchor ? null : e.currentTarget.getBoundingClientRect())}
            >
              <Icon name="plus" size={24} />
            </button>
            <button
              className="ico-btn"
              data-attach="photo"
              title="Прикрепить фото"
              aria-label="Прикрепить фото"
              onClick={() => openPicker('photo')}
            >
              <Icon name="image" size={19} />
            </button>
            <button
              className="ico-btn"
              data-attach="file"
              title="Прикрепить файл"
              aria-label="Прикрепить файл"
              onClick={() => openPicker('file')}
            >
              <Icon name="file" size={19} />
            </button>
          </div>
          <button
            className="pick pick-config"
            data-pick="model"
            title={
              'Мультитаск: ' +
              (multitask ? 'вкл — агент 80k и сабагенты 200k' : 'выкл — один агент 200k') +
              ' · мышление: ' +
              (REASONING_OPTIONS.find((o) => o.id === reasoning)?.label ?? reasoning) +
              ' · модель: ' +
              chatModel
            }
            onClick={(e) => setMenu(menu ? null : { rect: e.currentTarget.getBoundingClientRect() })}
          >
            <BrandMark brand={brandOf(chatModel)} size={16} />
            <span className="pick-label">{shortModel(chatModel)}</span>
            <span className="pick-meta">
              <span
                className={'pick-agents' + (multitask ? ' is-on' : '')}
                title={multitask ? 'Мультитаск: сабагенты включены' : 'Мультитаск выключен'}
              >
                <Icon name="sparkles" size={13} />
                {multitask ? 'мульти' : '1'}
              </span>
              <span className="pick-reasoning" title={'Сила мышления: ' + (REASONING_OPTIONS.find((o) => o.id === reasoning)?.label ?? reasoning)}>
                <span className="pick-label">
                  {reasoning === 'minimal' ? 'мин' : reasoning === 'low' ? 'низк' : reasoning === 'medium' ? 'сред' : 'выс'}
                </span>
              </span>
            </span>
            <Icon name="chevronDown" size={14} />
          </button>
          <button
            className="ico-btn mic"
            data-pill="call"
            title="Голосовой звонок с агентом"
            aria-label="Голосовой звонок с агентом"
            disabled={!active}
            onClick={beginCall}
          >
            <Icon name="phone" size={24} />
          </button>
          <button
            className="ico-btn mic"
            data-pill="voice"
            title="Свой голос — шестиугольник настроек"
            aria-label="Свой голос"
            onClick={() => setVoiceOpen(true)}
          >
            <Icon name="sliders" size={19} />
          </button>
          <button
            className={'ico-btn mic' + (listening ? ' listening' : '')}
            data-pill="mic"
            title={listening ? 'Остановить запись' : 'Голосовой ввод'}
            onClick={() => (listening ? stopVoice() : startVoice())}
          >
            <Icon name="mic" size={20} />
          </button>
          {busy && !input.trim() ? (
            <button
              className="send-btn stop"
              data-pill="stop"
              title="Остановить агента"
              aria-label="Остановить агента"
              onClick={() => {
                stopRef.current[activeId] = true;
                pausedRef.current[activeId] = false;
                setPausedMap((m) => ({ ...m, [activeId]: false }));
                abortRun(activeId);
                setNote('Останавливаю…');
              }}
            >
              <Icon name="stop" size={24} />
            </button>
          ) : (
            <button
              className="send-btn"
              data-pill="send"
              disabled={!input.trim()}
              title={busy ? 'Отправить сразу — текущая задача прервётся' : 'Отправить'}
              aria-label="Отправить"
              onClick={() => (busy ? sendNow(input) : void send(input))}
            >
              <Icon name="arrowUp" size={24} />
            </button>
          )}
        </div>
      </div>
    </div>
  );

  useEffect(() => {
    const close = (e: PointerEvent) => {
      const el = e.target as HTMLElement | null;
      if (
        el &&
        (el.closest('[data-pick]') ||
          el.closest('.context-pop') ||
          el.closest('.pick-menu'))
      ) {
        return;
      }
      setMenu(null);
      setCtxAnchor(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (call.activeRef.current.active) {
        call.endCall();
        return;
      }
      setMenu(null);
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  // Меню открывается вниз от кнопки в шапке сверху и вверх — от шапки внизу экрана.
  const menuBelow = !!menu && menu.rect.top < 320;
  const menuStyle: CSSProperties = menu
    ? {
        position: 'fixed',
        width: 292,
        maxWidth: 'calc(100vw - 24px)',
        left: Math.min(Math.max(12, window.innerWidth - 304), Math.max(0, menu.rect.right - 292)),
        right: 'auto',
        ...(menuBelow
          ? {
              top: menu.rect.bottom + 8,
              maxHeight: Math.min(560, Math.max(180, window.innerHeight - menu.rect.bottom - 20))
            }
          : {
              bottom: Math.max(12, window.innerHeight - menu.rect.top + 10),
              maxHeight: Math.min(560, Math.max(180, menu.rect.top - 22))
            })
      }
    : {};

  const pickMenu = menu
    ? createPortal(
        <div
          className="pick-menu pick-menu-combo"
          style={menuStyle}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="pick-sec">
            <div className="pick-sec-title">Сила мышления</div>
            {(() => {
              const idx = Math.max(
                0,
                REASONING_OPTIONS.findIndex((o) => o.id === reasoning)
              );
              const cur = REASONING_OPTIONS[idx] ?? REASONING_OPTIONS[0];
              return (
                <div className="reason-slider">
                  <input
                    type="range"
                    min={0}
                    max={REASONING_OPTIONS.length - 1}
                    step={1}
                    value={idx}
                    aria-label="Сила мышления"
                    title={cur.hint}
                    onChange={(e) => {
                      const o = REASONING_OPTIONS[Number(e.target.value)];
                      if (o) setReasoning(o.id);
                    }}
                    style={{ ['--reason-p' as string]: idx / (REASONING_OPTIONS.length - 1) }}
                  />
                  <div className="reason-ticks">
                    {REASONING_OPTIONS.map((o, k) => (
                      <span
                        key={o.id}
                        className={k === idx ? 'active' : ''}
                        title={o.hint}
                        onClick={() => setReasoning(o.id)}
                      >
                        {o.label}
                      </span>
                    ))}
                  </div>
                </div>
              );
            })()}
          </div>
          <div className="pick-sec">
            <div className="pick-sec-title">Модель</div>
            {models.length === 0 ? (
              <div className="empty">Список моделей обновится после подключения</div>
            ) : null}
            {models.map((m) => {
              const prov = providerOfModel(m);
              const free = m.startsWith('pollinations/') || isLocalModel(m) || isBridgeModel(m);
              const needsKey = !free && !hasKeyForModel(m);
              const full =
                isBridgeModel(m)
                  ? bridgeProvider(m) + ' · бесплатно'
                  : prov === 'pollinations'
                    ? modelNativeName(m)
                    : isLocalModel(m)
                      ? 'своя машина'
                      : providerTitle(prov) + ' · ' + modelNativeName(m);
              return (
                <button
                  key={m}
                  className={m === chatModel ? 'active' : ''}
                  title={m}
                  onClick={() => {
                    setModel(m);
                    setMenu(null);
                  }}
                >
                  <BrandMark brand={brandOf(m)} size={16} />
                  <span className="pick-model-name">{shortModel(m)}</span>
                  <span className="pick-model-full">{full}</span>
                  {needsKey ? <span className="pick-note">нужен ключ</span> : null}
                </button>
              );
            })}
            <button
              className="pick-local"
              title="Локальная модель на твоей машине"
              onClick={() => {
                setMenu(null);
                setLocalOpen(true);
              }}
            >
              <BrandMark brand="local" size={16} />
              <span className="pick-model-name">Локальная модель</span>
              <span className="pick-model-full">своя машина</span>
            </button>
          </div>
        </div>,
        document.body
      )
    : null;

  const overlays = (
    <>
      {zoomImg ? (
        <div className="img-zoom" onClick={() => setZoomImg(null)} title="Закрыть">
          <img src={zoomImg} alt="Прикреплённое фото" />
        </div>
      ) : null}
      {pickMenu}
      {localOpen ? <LocalModelsSheet onClose={() => setLocalOpen(false)} /> : null}
      {ctxAnchor ? (
        <ContextMenu anchor={ctxAnchor} onPick={onContextAction} onClose={() => setCtxAnchor(null)} />
      ) : null}
      {drawer ? (
        <ContextDrawer
          kind={drawer}
          projects={projects}
          onClose={() => setDrawer(null)}
          onPickStyle={(preset: StylePreset) => {
            commit(applyStylePreset(doc, preset), 'style preset');
            setDrawer(null);
          }}
          onPickSkill={(prompt) => {
            setInput((v) => (v ? v + ' ' + prompt : prompt));
            setDrawer(null);
          }}
          onAttach={(attachment) => {
            setAttachments((a) => [...a, { ...attachment, id: 'a' + Date.now() }]);
          }}
          onApplyShader={applyShader}
        />
      ) : null}
      <input
        ref={fileRef}
        type="file"
        multiple
        data-role="chat-attach-input"
        style={{ display: 'none' }}
        onChange={(e) => {
          void onFiles(e.target.files);
          e.target.value = '';
        }}
      />
    </>
  );

  const tabStrip = (
    <div
      className="chat-tabs"
      onPointerDown={(e) => {
        if (onSheetGrab) {
          const el = e.target as HTMLElement | null;
          // кнопки шапки (модель и т. п.) не перехватываем — им нужен обычный клик
          if (el && el.closest('button')) return;
          e.stopPropagation();
          onSheetGrab(e, { tapToggle: !!(el && el.closest('.chat-rail')) });
          return;
        }
        onResizeStart?.(e);
      }}
    >
      <span className="chat-tabs-lead" aria-hidden="true" />
      <div
        className="chat-rail"
        data-rail="chat"
        role="button"
        tabIndex={0}
        aria-label={mode === 'compact' ? 'Развернуть чат' : 'Свернуть чат'}
        title="Потяни вверх — развернуть, вниз — свернуть"
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          if (mode === 'compact') onExpand();
          else onToggleMode();
        }}
      >
        <span className="chat-rail-bar" />
      </div>
      <div className="chat-tabs-right">
        <button
          className="icon-btn agent-pick-btn"
          data-pick="model"
          title={'Модель: ' + chatModel + ' · мышление: ' + (REASONING_OPTIONS.find((o) => o.id === reasoning)?.label ?? reasoning)}
          aria-label="Выбор модели и силы мышления"
          onClick={(e) => {
            e.stopPropagation();
            const r = e.currentTarget.getBoundingClientRect();
            setMenu(menu ? null : { rect: r });
          }}
        >
          <BrandMark brand={brandOf(chatModel)} size={22} />
          <span className="agent-pick-name">{shortModel(chatModel)}</span>
          <Icon name="chevronDown" size={20} />
        </button>
      </div>
    </div>
  );

  const last = messages[messages.length - 1];
  // В свёрнутом чате вместо ленты шагов — живой текст: последние две строки того,
  // что агент пишет прямо сейчас (лента шагов остаётся в развёрнутом чате).
  const liveTextRaw = (() => {
    if (!busy) return '';
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.role === 'user') break;
      if (m.role === 'agent' && m.text && m.text.trim()) return m.text.trim();
    }
    return '';
  })();
  const livePreview = tailPreview(liveTextRaw);

  const hasFilesDrag = (e: DragEvent<HTMLElement>) =>
    Array.from(e.dataTransfer?.types ?? []).includes('Files');
  const onChatDragEnter = (e: DragEvent<HTMLDivElement>) => {
    if (!hasFilesDrag(e)) return;
    e.preventDefault();
    dragDepth.current += 1;
    setDragOver(true);
  };
  const onChatDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!hasFilesDrag(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };
  const onChatDragLeave = () => {
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (!dragDepth.current) setDragOver(false);
  };
  const onChatDrop = (e: DragEvent<HTMLDivElement>) => {
    if (!hasFilesDrag(e)) return;
    e.preventDefault();
    dragDepth.current = 0;
    setDragOver(false);
    void onFiles(e.dataTransfer.files);
  };

  return (
    <div
      className={'chat ' + (mode === 'compact' ? 'compact' : 'full') + (dragOver ? ' is-dragover' : '')}
      onDragEnter={onChatDragEnter}
      onDragOver={onChatDragOver}
      onDragLeave={onChatDragLeave}
      onDrop={onChatDrop}
    >
      {tabStrip}
      <div className="chat-stage">
        <div className="chat-summary" ref={summaryRef}>
          {busy && live ? (
            <div className={'compact-row live' + (paused ? ' paused' : '')} onClick={onExpand}>
              <span className="live-dot" />
              <span className="cr-role">{live.agent}</span>
              <span className="cr-text">
                {paused ? 'на паузе' : live.action} · {elapsed} с
                {queue.length ? ' · в очереди ' + queue.length : ''}
              </span>
            </div>
          ) : last ? (
            <button className={'compact-row ' + last.role} onClick={onExpand}>
              <span className="cr-role">{last.role === 'user' ? 'Ты' : last.agent ?? 'Дизайнер'}</span>
              <span className="cr-text">
                {last.text || (busy ? 'печатает…' : '')}
                {last.ops ? <span className="cr-ops">· {last.ops} вызовов</span> : null}
              </span>
            </button>
          ) : null}
          {!busy && last && last.role === 'agent' && (last.durationMs !== undefined || last.usage) ? (
            <div className="compact-meta">
              {last.durationMs !== undefined ? 'Работал ' + formatDuration(last.durationMs) : ''}
              {last.usage ? (last.durationMs !== undefined ? ' · ' : '') + usageLine(last.usage) : ''}
            </div>
          ) : null}
          {busy && livePreview ? (
            <div className="compact-live-text" onClick={onExpand} title={livePreview} data-compact-live="1">
              {livePreview}
            </div>
          ) : null}
        </div>
        <div className="chat-list-wrap">
          <div className="chat-list" ref={listRef}>
        {messages.length === 0 ? (
          <div className="chat-empty">
            <div className="chat-empty-title">{emptyTitle}</div>
            <div className="chat-presets">
              {PRESETS.map((p) => (
                <button key={p} className="preset" onClick={() => void send(p)}>
                  {p}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {messages.map((m, i) =>
          m.role === 'user' ? (
            <div key={i} className="bubble-row user">
              <div className="bubble user">
                {m.images?.length ? (
                  <span className="bubble-images">
                    {m.images.map((src, k) => (
                      <button
                        key={k}
                        type="button"
                        className="bubble-img"
                        title="Открыть фото"
                        onClick={() => setZoomImg(src)}
                      >
                        <img src={src} alt="Прикреплённое фото" />
                      </button>
                    ))}
                  </span>
                ) : null}
                {m.files?.length ? (
                  <span className="bubble-files">
                    {m.files.map((name, k) => (
                      <span key={k} className="bubble-file" title={name}>
                        <Icon name="file" size={12} />
                        <span>{name}</span>
                      </span>
                    ))}
                  </span>
                ) : null}
                {m.text}
              </div>
            </div>
          ) : (
            <div key={i} className={'agent-msg' + (m.status === 'thinking' ? ' working' : '')}>
              <div className="agent-head">
                <span className="agent-dot" />
                <span className="agent-name">{m.agent ?? 'Дизайнер'}</span>
                <span className="agent-model" title={modelLabel}>
                  <BrandMark brand={brandOf(chatModel)} size={14} />
                  {shortModel(chatModel)}
                </span>
                {m.calls && m.calls.length ? (
                  <span className="agent-steps-count">{m.calls.length} {pluralStep(m.calls.length)}</span>
                ) : null}
                {m.status && m.status !== 'done' ? (
                  <span className="agent-status">{m.status === 'thinking' ? 'думает…' : 'работает'}</span>
                ) : null}
              </div>

              {m.image ? (
                <div className="agent-shot">
                  <img src={m.image} alt="Снимок доски, который агент сделал для себя" />
                  <span>Снимок доски — агент посмотрел на макет</span>
                </div>
              ) : null}

              {m.diff ? (
                <div className="agent-shot agent-diff">
                  <img src={m.diff} alt="Что изменилось за ход агента" />
                  <span>Diff «до/после» — красным отмечено, что изменилось за ход</span>
                </div>
              ) : null}

              {(() => {
                const timeline = buildTimeline(m);
                if (!timeline.length) return null;
                const running = m.status === 'thinking' || m.status === 'working';
                let stepNo = 0;
                return (
                  <details className="agent-timeline" open={running || undefined}>
                    <summary className="agent-timeline-head">
                      <span className="agent-timeline-chev">
                        <Icon name="chevronDown" size={13} />
                      </span>
                      <span className="agent-timeline-label">
                        {running ? 'Ход работы' : 'Размышления и шаги'}
                      </span>
                      <span className="agent-timeline-count">
                        {timeline.length} {pluralStep(timeline.length)}
                      </span>
                    </summary>
                    <div className="agent-timeline-list">
                    {timeline.map((ev, j) =>
                      ev.kind === 'thinking' ? (
                        <details key={'th' + j} className="agent-think">
                          <summary className="agent-think-head">
                            <span className="agent-think-icon">
                              <Icon name="sparkles" size={12} />
                            </span>
                            <span className="agent-think-label">
                              {ev.status === 'run' ? 'Размышляет…' : 'Размышления'}
                            </span>
                            {firstLine(ev.text) ? (
                              <span className="agent-think-preview">{firstLine(ev.text)}</span>
                            ) : null}
                            <span className="agent-think-chev">
                              <Icon name="chevronDown" size={13} />
                            </span>
                          </summary>
                          <div className="agent-think-text">{ev.text}</div>
                        </details>
                      ) : ev.kind === 'branch' ? (
                        <details key={'br' + j} className={'agent-step agent-step-term agent-branch ' + (ev.status ?? 'done')}>
                          <summary className="agent-step-head">
                            <span className="agent-step-dot">
                              <Icon name={ev.status === 'run' ? 'sparkles' : 'layers'} size={12} />
                            </span>
                            <span className="agent-step-label">Ветка «{ev.text}»</span>
                            {ev.detail ? <span className="agent-step-detail">{ev.detail}</span> : null}
                            {ev.status === 'run' && ev.branchId ? (
                              <button
                                type="button"
                                className="agent-branch-stop"
                                title="Остановить только эту ветку"
                                onClick={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  if (ev.branchId) stopBranch(ev.branchId);
                                }}
                              >
                                остановить
                              </button>
                            ) : null}
                            <span className="agent-step-chev">
                              <Icon name="chevronDown" size={12} />
                            </span>
                          </summary>
                          <pre className="agent-term-out">{ev.more || (ev.status === 'run' ? 'Ветка ещё работает…' : 'Ветка завершилась без лога.')}</pre>
                        </details>
                      ) : ev.kind === 'note' ? (
                        <div key={'note' + j} className="agent-note">
                          <span className="agent-note-icon">
                            <Icon name="layers" size={12} />
                          </span>
                          <span className="agent-note-text">{ev.text}</span>
                        </div>
                      ) : ev.kind === 'say' ? (
                        <div
                          key={'say' + j}
                          className={'agent-say' + (ev.status === 'run' ? ' live' : '')}
                        >
                          <span className="agent-say-icon">
                            <Icon name="chat" size={12} />
                          </span>
                          <div className="agent-say-text">
                            <MarkdownText text={ev.text ?? ''} streaming={ev.status === 'run'} />
                          </div>
                        </div>
                      ) : ev.kind === 'tool' && ev.more ? (
                        <details
                          key={'st' + j}
                          className={'agent-step agent-step-term ' + (ev.status ?? 'done')}
                        >
                          <summary className="agent-step-head">
                            <span className="agent-step-num">{++stepNo}</span>
                            <span className="agent-step-dot">
                              <Icon name={ev.status === 'run' ? 'sparkles' : 'check'} size={12} />
                            </span>
                            <span className="agent-step-label">{ev.label}</span>
                            {ev.detail ? <span className="agent-step-detail">{ev.detail}</span> : null}
                            <span className="agent-step-chev">
                              <Icon name="chevronDown" size={12} />
                            </span>
                          </summary>
                          <pre className="agent-term-out">{ev.more}</pre>
                        </details>
                      ) : (
                        <div key={'st' + j} className={'agent-step ' + (ev.status ?? 'done')}>
                          <span className="agent-step-num">{++stepNo}</span>
                          <span className="agent-step-dot">
                            <Icon name={ev.status === 'run' ? 'sparkles' : 'check'} size={12} />
                          </span>
                          <span className="agent-step-label">{ev.label}</span>
                          {ev.detail ? <span className="agent-step-detail">{ev.detail}</span> : null}
                        </div>
                      )
                    )}
                    </div>
                  </details>
                );
              })()}

              {m.asks && m.asks.length ? (
                <div className="agent-asks">
                  {m.asks.map((a) => (
                    <AskCard key={a.id} ask={a} active={askHandlers.current.has(a.id)} onAnswer={(t) => answerAsk(a.id, t)} />
                  ))}
                </div>
              ) : null}

              {(!m.status || m.status === 'done' || m.error) && (
                <>
                  {m.text && !m.error ? (
                    <div className="agent-answer-title">
                      <Icon name="chat" size={13} />
                      Ответ
                    </div>
                  ) : null}

                  <div className={'agent-body' + (m.error ? ' error' : '')}>
                    {m.text ? (
                      <div className="md-wrap">
                        <MarkdownText text={m.text} />
                      </div>
                    ) : busy ? (
                      <span className="typing">печатает…</span>
                    ) : null}
                  </div>
                </>
              )}

              {m.show && m.show.length ? (
                <div className="agent-show">
                  {m.show.some((s) => s.kind === 'image') ? (
                    <div className="agent-show-photos">
                      {m.show
                        .filter((s) => s.kind === 'image')
                        .map((s, k) => (
                          <figure key={'ph' + k} className="show-photo">
                            <button
                              type="button"
                              className="show-photo-btn"
                              title="Открыть фото"
                              onClick={() => setZoomImg(s.url)}
                            >
                              <img src={s.url} alt={s.caption || s.name} />
                            </button>
                            <button
                              type="button"
                              className="show-photo-win"
                              data-chat-show-win="image"
                              title="Открыть в окне"
                              aria-label="Открыть фото в окне"
                              onClick={() => openShownInWindow(s)}
                            >
                              <Icon name="window" size={13} />
                            </button>
                            {s.caption || s.name ? <figcaption>{s.caption || s.name}</figcaption> : null}
                          </figure>
                        ))}
                    </div>
                  ) : null}
                  {m.show.some((s) => s.kind === 'file') ? (
                    <div className="agent-show-files">
                      {m.show
                        .filter((s) => s.kind === 'file')
                        .map((s, k) => (
                          <div key={'sf' + k} className="show-file" data-show-file={s.name}>
                            <span className="show-file-ico">
                              <Icon name="file" size={18} />
                            </span>
                            <span className="show-file-info">
                              <span className="show-file-name">{s.name}</span>
                              <span className="show-file-meta">
                                {storageKindOne(storageKindOf(s.name, s.mime))}
                                {s.size ? ' · ' + fileSizeText(s.size) : ''}
                              </span>
                            </span>
                            <button
                              type="button"
                              className="show-file-win"
                              data-chat-show-win="file"
                              title={s.page ? 'Открыть страницу в окне' : 'Открыть в окне'}
                              aria-label={
                                (s.page ? 'Открыть страницу ' : 'Открыть файл ') + s.name + ' в окне'
                              }
                              onClick={() => openShownInWindow(s)}
                            >
                              <Icon name="window" size={15} />
                            </button>
                            <a
                              className="show-file-dl"
                              href={s.url}
                              download={s.name}
                              title={'Скачать ' + s.name}
                            >
                              <Icon name="download" size={15} />
                              <span>Скачать</span>
                            </a>
                          </div>
                        ))}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {m.durationMs !== undefined || m.usage ? (
                <details className="worked">
                  <summary>
                    {m.durationMs !== undefined ? 'Работал ' + formatDuration(m.durationMs) : 'Работа'}
                    {m.usage ? ' · ' + usageLine(m.usage) : ''}
                  </summary>
                  <div>начато в {timeLabel(m.at)}</div>
                  {m.usage ? (
                    <div className="worked-usage">
                      запросов {m.usage.requests}
                      {m.usage.cacheReadTokens
                        ? ' · из кэша ' + formatTokens(m.usage.cacheReadTokens) + ' ток.'
                        : ' · кэш не использован'}
                      {m.usage.cacheWriteTokens
                        ? ' · записано в кэш ' + formatTokens(m.usage.cacheWriteTokens) + ' ток.'
                        : ''}
                      {m.usage.estimated
                        ? ' · оценка по тексту: ' + m.usage.estimated + ' из ' + m.usage.requests
                        : ''}
                    </div>
                  ) : null}
                  {m.usage && m.usage.costUsd > 0 ? (
                    <div className="worked-cost">стоимость ≈ {formatCostUsd(m.usage.costUsd)} по тарифу модели</div>
                  ) : null}
                  {m.usage && m.usage.requests > 1 && m.durationMs !== undefined ? (
                    <div className="worked-cost">
                      ≈ {formatDuration(Math.round(m.durationMs / m.usage.requests))} на запрос к модели
                    </div>
                  ) : null}
                </details>
              ) : null}
            </div>
          )
        )}
          </div>
        </div>
      </div>
      {!inCall ? composer(mode === 'compact') : null}
      <VoiceCall
        call={call}
        model={chatModel}
        onVoice={() => setVoiceOpen(true)}
        onCollapse={() => {
          call.endCall();
          onCollapse();
        }}
      />
      <VoiceSheet open={voiceOpen} onClose={() => setVoiceOpen(false)} />
      {dragOver ? (
        <div className="chat-drop" aria-hidden="true">
          <Icon name="file" size={22} />
          <span>Отпустите — прикреплю фото и файлы к сообщению</span>
        </div>
      ) : null}
      {overlays}
    </div>
  );
}
