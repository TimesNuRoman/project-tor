import {
  addCodeImage,
  applyCodeImage,
  applyAutoLayout,
  applyOps,
  codeFromPage,
  codeSummary,
  isCodeSheet,
  isLocalModel,
  normalizeLocalMessages,
  isBridgeModel,
  bridgeProvider,
  bridgeNeedsTextProtocol,
  setSheetCode,
  sheetCode,
  buildStrokes,
  exportHtml,
  exportSvg,
  findOnAnySheet,
  parseToolCalls,
  runTool,
  lenientJson,
  showMime,
  shownTextFile,
  storageFileName,
  stripToolBlocks,
  toolContract,
  toolSchemas,
  toolSchemasCompact,
  compactSchema,
  makeStepKeeper,
  trimOldSteps,
  fitContextWindow,
  CONTEXT_WINDOW_TOKENS,
  estimateToolsTokens,
  fitToolName,
  pickTools,
  type FitMessageLike,
  type FitToolLike,
  wsNormPath,
  type ToolSchema,
  type CodeImageRef,
  type Document,
  type PanelOp,
  type SceneNode,
  type ShownFile
} from '@panel/core';
import { api, type AnthropicBlock } from './api';
import { captureAgentError } from './agentErrors';
import { getProviderKey, hasKeyForModel, modelNativeName, providerOfModel, providerTitle } from './providers';
import { fetchPage } from './webFetch';
import { callVoiceHint } from './notify';
import { analyzeReference, paintFromRaster } from './reference';
import { runKnowledgeAction } from './knowledgeTool';
import { runSearchAction } from './searchTool';
import { runSkillAction } from './skillTool';
import { runPipelineAction } from './pipelineTool';
import { runProjectAction } from './projectTool';
import { runPluginAction } from './pluginTool';
import type { ReasoningLevel } from './reasoning';
import { runForumAction } from './forumTool';
import { trackToolUse } from './usageStats';
import { LIVE_TOOL_SCHEMA, runLiveAction, saveLiveProject } from './liveProjects';
import { savePageFile, recordSavedPage, savedPagesText } from './savedPages';
import { KIT_TOOL_SCHEMA, runKitAction } from './kitTool';
import { DEV_TOOL_SCHEMA, ensureDevServer, runDevAction } from './devTool';
import { COMPUTER_TOOL_SCHEMA, runComputerAction } from './computerTool';
import { REPLAY_TOOL_SCHEMA, runReplayAction } from './replayTool';
import { HOSTING_TOOL_SCHEMA, runHostingAction } from './hostingTool';
import { TELEGRAM_TOOL_SCHEMA, runTelegramAction } from './telegramTool';
import { BUG_TOOL_SCHEMA, runBugAction } from './bugTool';
import { VMEMORY_TOOL_SCHEMA, VM_LAYER_MAX_TOKENS, recordVmStep, runVmAction, vmLayerText } from './vmemory';
import { PROJECTMAP_TOOL_SCHEMA, runMapAction, scheduleMapSync } from './projectMap';
import { INSTAGRAM_TOOL_SCHEMA, runInstagramAction } from './igTool';
import { DRIVE_TOOL_SCHEMA, runDriveAction } from './driveTool';
import { GITHUB_TOOL_SCHEMA, runGitHubAction } from './githubTool';
import { GOOGLE_TOOL_SCHEMA, runGoogleAction } from './googleTool';
import { YANDEX_TOOL_SCHEMA, runYandexAction } from './yandexTool';
import { VK_TOOL_SCHEMA, runVkAction } from './vkTool';
import { TIKTOK_TOOL_SCHEMA, runTiktokAction } from './tiktokTool';
import { SANDBOX_TOOL_SCHEMA, runSandboxAction } from './sandboxTool';
import { PLANNER_TOOL_SCHEMA, SCHEDULE_TOOL_SCHEMA, runPlannerAction, runScheduleAction } from './plannerTool';
import { TASKS_TOOL_SCHEMA, runTasksAction } from './tasksTool';
import { readPageSmart, runWeather, runWebSearch, WEATHER_TOOL_SCHEMA, WEB_SEARCH_TOOL_SCHEMA } from './webTools';
import { APP_TOOL_SCHEMA, runAppAction } from './appTool';
import { PROJECT_AGENT_TOOL_SCHEMA, runProjectAgentTool } from './projectAgentTool';
import {
  customContract,
  customSchemas,
  findCustomTool,
  loadCustomTools,
  runCustomTool,
  runToolDefAction
} from './customTools';
import { runPhotoAction } from './photoTool';
import { useDevStudio } from './devStudio';
import { toDataUrl } from './imageLoad';
import { PERSONAS } from './agents';
import {
  buildCheckpoint,
  contextRatio,
  ctxNodesCap,
  isContextOverflowError,
  localContextWindow,
  microCompact,
  packContext
} from './contextFit';

/** Каждые столько шагов агента старая часть работы сжимается в контрольную точку (даже если окно не полно). */
const STEP_CHECKPOINT_EVERY = 8;
import { peekTurnUsage } from './aiUsage';
import {
  FORK_CONTEXT_TOKENS,
  FORK_MAX_DEPTH,
  FORK_RESEARCH_CONTEXT_TOKENS,
  FORK_RESEARCH_MAX_STEPS,
  FORK_RESEARCH_TOOLS,
  branchPersonaName,
  branchResultSummary,
  buildBranchMessages,
  buildBranchSystem,
  reserveBranch,
  chargeBranch,
  diffBranchUsage,
  buildBranchLog,
  buildBranchPatch,
  fmtTokens,
  newBranchState,
  normalizeBranchSpec,
  scopeFilePaths,
  type BranchEvent,
  type BranchPatch,
  type BranchResult,
  type BranchState,
  type BranchingMode
} from './fork';
import { wsServerFs, wsServerTree } from './wsApi';

export { PERSONAS };

/** Регион снимка из аргументов инструмента. */
function shotRegion(input: Record<string, unknown>): { x: number; y: number; w: number; h: number } | undefined {
  const num = (v: unknown): number => (typeof v === 'number' && isFinite(v) ? v : NaN);
  const x = num(input.x);
  const y = num(input.y);
  const w = num(input.w);
  const h = num(input.h);
  if (!isFinite(x) || !isFinite(y) || !isFinite(w) || !isFinite(h)) return undefined;
  if (w <= 0 || h <= 0) return undefined;
  return { x, y, w, h };
}

export interface AgentStep {
  tool: string;
  args: Record<string, unknown>;
  summary: string;
  target?: { x: number; y: number };
}

export interface Persona {
  name: string;
  /** Короткая роль агента — влияет на то, что он делает. */
  brief: string;
}

export interface AgentRunResult {
  agents: { name: string; text: string; steps: AgentStep[] }[];
  doc: Document;
  fallback?: string | null;
  /** Полный слепок переписки с шагами инструментов — основа для кэшированного префикса следующей реплики. */
  trace?: { role: string; content: string | AnthropicBlock[] }[];
}

/** Модели без зрения не примут картинку — запоминаем это один раз. */
const imageChannel = new Map<string, boolean>();

/** Часть сообщения пользователя: текст или прикреплённая картинка (Anthropic-формат). */
export type UserPart =
  | { type: 'text'; text: string }
  | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } };

/** Сообщение на входе агента: просто текст или текст с прикреплёнными картинками. */
export interface AgentMessage {
  role: string;
  content: string | UserPart[];
}

/** Текст сообщения для протоколов без картинок (картинка заменяется пометкой). */
export function plainContent(content: string | UserPart[]): string {
  if (typeof content === 'string') return content;
  return content
    .map((p) => {
      const b = p as { type?: string; text?: string; name?: string; content?: unknown };
      if (b.type === 'text') return b.text ?? '';
      if (b.type === 'image') return '[К сообщению прикреплено изображение]';
      if (b.type === 'tool_use') return '[вызов ' + (b.name ?? '') + ']';
      if (b.type === 'tool_result') {
        return '[результат: ' + (typeof b.content === 'string' ? b.content : '').slice(0, 400) + ']';
      }
      return '';
    })
    .filter(Boolean)
    .join(' ')
    .trim();
}

export interface AgentNotifyPayload {
  kind: 'call' | 'note';
  text: string;
  title?: string;
}

/** Уточняющий вопрос агента пользователю (инструмент ask). */
export interface AgentAsk {
  question: string;
  options?: string[];
  multiple?: boolean;
}

/** Идёт голосовой звонок: ответы озвучиваются, значит стиль и род — под выбранный голос. */
let voiceCallActive = false;
export function setVoiceCallActive(on: boolean): void {
  voiceCallActive = on;
}
function callHint(tools = true): string {
  return voiceCallActive ? callVoiceHint(tools) : '';
}

/** Фоновая задача быстрого поиска. */
export interface QuickJob {
  id: string;
  kind?: 'search' | 'console';
  question: string;
  label?: string;
  status: 'running' | 'done' | 'error';
  result: string;
  error?: string;
  startedAt: number;
  endedAt?: number;
  delivered: boolean;
  promise?: Promise<void>;
}

/** Задачи быстрого поиска в рамках одного запуска агента. */
export interface QuickHub {
  jobs: Map<string, QuickJob>;
  seq: number;
  /** Ход агента завершён: готовые результаты уходят пользователю отдельным сообщением. */
  closed?: boolean;
  /** Доставка результата в чат, если ход уже закончился. */
  onDone?: (job: QuickJob) => void;
}

function createQuickHub(): QuickHub {
  return { jobs: new Map(), seq: 0 };
}

/** Результат фоновой задачи закончился после завершения хода — отдаём его пользователю. */
function maybeDeliverQuick(hub: QuickHub, job: QuickJob): void {
  if (!hub.closed || job.delivered) return;
  job.delivered = true;
  const cb = hub.onDone;
  if (!cb) return;
  if (job.status === 'error' && /остановлен|abort|отмен/i.test(job.error || '')) return;
  // После того как ход агента полностью завершён и лента чата обновлена.
  setTimeout(() => {
    try {
      cb(job);
    } catch {
      /* доставка не должна ломать чат */
    }
  }, 0);
}

/** Закрыть хаб в конце хода: готовые, но не использованные результаты уйдут в чат сообщением. */
export function closeQuickHub(hub?: QuickHub): void {
  if (!hub || hub.closed) return;
  hub.closed = true;
  for (const job of hub.jobs.values()) {
    if (job.status !== 'running') maybeDeliverQuick(hub, job);
  }
}

/** Текст результата фонового мини-агента для чата. */
export function quickJobChatText(job: QuickJob): string {
  const kind = job.kind === 'console' ? 'Консольный мини-агент' : 'Быстрый поиск';
  const head = kind + (job.label ? ' · ' + job.label : '') + ' — «' + clipQuick(job.question, 160) + '»';
  if (job.status === 'error') return head + ': ошибка — ' + (job.error || 'неизвестно');
  return head + '\n\n' + (job.result || 'Пусто.');
}

export interface AgentRunOptions {
  messages: AgentMessage[];
  model: string;
  doc: Document;
  /** Сколько агентов и какие роли. По умолчанию один дизайнер. */
  personas?: Persona[];
  onDelta?: (agent: string, text: string) => void;
  onReasoning?: (agent: string, text: string) => void;
  onTool?: (agent: string, step: AgentStep, doc: Document) => void;
  /** Модель перед вызовом инструментов сказала короткую фразу — что делает между шагами. */
  onTurnText?: (agent: string, text: string) => void;
  /** Сигнал остановки — агент прерывает работу на текущем шаге. */
  /** Пользователь прислал сообщение, пока агент работает: забрать новые реплики перед следующим шагом. */
  takeUserMessages?: () => string[];
  /** Агент закончил свою часть работы. */
  onAgentDone?: (agent: string) => void;
  /** Сообщение о сбое протокола — показываем пользователю. */
  onIssue?: (text: string) => void;
  /** Тихая пометка агента в ленте (например, история сжата под контекст). */
  onNotice?: (agent: string, text: string) => void;
  /** Обновлена контрольная точка (сжатый контекст): можно сохранить как «память диалога». */
  onCheckpoint?: (checkpoint: string) => void;
  /** Актуальная доска — чтобы параллельные агенты не затирали друг друга. */
  getDoc?: () => Document;
  /** Снимок доски для агента (PNG data URL). */
  captureShot?: (region?: { x: number; y: number; w: number; h: number }) => Promise<string | null>;
  /** Агент сделал снимок — покажем его в чате. */
  onImage?: (agent: string, dataUrl: string) => void;
  /** Агент показал фото или файл (инструмент show) — карточка в чате. */
  onShow?: (agent: string, item: ShownFile) => void;
  /** Агент позвал пользователя (инструмент notify): звонок или уведомление в браузере. */
  onNotify?: (agent: string, payload: AgentNotifyPayload) => void;
  /** Агент спрашивает пользователя и ждёт ответ (инструмент ask). Нет функции — спросит текстом. */
  onAsk?: (agent: string, ask: AgentAsk) => Promise<string>;
  shouldStop?: () => boolean;
  /** Отмена текущего запроса к модели (кнопка «Остановить», «Выполнить сейчас»). */
  signal?: AbortSignal;
  /** Ожидание снятия паузы перед следующим шагом. */
  waitResume?: () => Promise<void>;
  /** Форум и свои инструменты: что агенту видно перед задачей. */
  /** Сила мышления модели: минимальная — по умолчанию. */
  reasoning?: ReasoningLevel;
  maxSteps?: number;
  /** Не сворачивать короткие реплики («Привет…») в болтовню без инструментов. */
  noChitChat?: boolean;
  /** Ветка или исполнитель: если модель не написала итог (упёрлась в лимит шагов), попросить его по шагам. */
  finalSummary?: boolean;
  /** Мультитаск: основной агент держит окно 80k и может запускать сабагентов (окно 200k). */
  multitask?: boolean;
  /** Предел окна контекста в токенах (по умолчанию 200k). */
  windowTokens?: number;
  /** Это уже сабагент — вложенных сабагентов не запускает. */
  isSubagent?: boolean;
  /** Готовый системный промпт основного агента: сабагент повторяет тот же префикс ради кэша. */
  systemOverride?: string;
  /** Готовый набор схем инструментов основного агента. */
  schemasOverride?: AgentToolSchema[];
  /** Запуск сабагента (инструмент subagent): задача + роль → отчёт и обновлённый документ. */
  runSubagent?: (task: string, role: string) => Promise<{ summary: string; doc?: Document }>;
  /** Глубина ветки контекста: 0 — основной агент, 1 — ветка, 2 — ветка ветки. */
  forkDepth?: number;
  /** Общий бюджет веток на один ответ пользователя (живёт весь ответ, делят все ветки). */
  forkState?: BranchState;
  /** Запуск ветки контекста (инструмент branch): бриф → итог, без копии переписки. */
  runBranch?: (input: Record<string, unknown>) => Promise<{ summary: string; doc?: Document }>;
  /** Запуск исполнителя шага (инструмент worker): задача и инструменты → краткий итог. */
  runWorker?: (input: Record<string, unknown>) => Promise<{ summary: string; doc?: Document }>;
  /** Ветвление контекста: выкл | линейно | линейно + веер research (по умолчанию веер). */
  branching?: BranchingMode;
  /** События веток для карточки в чате: старт (с остановкой) и финиш (итог, токены, лог). */
  onBranch?: (ev: BranchEvent) => void;
  /** Id сессии для кэша провайдера (Cloudflare Workers AI: x-session-affinity; один чат — один id). */
  sessionId?: string;
  /** Фоновые задачи быстрого поиска (создаётся на запуск, общий для шагов). */
  quickHub?: QuickHub;
  /** Результат фонового мини-агента пришёл уже после конца хода — показать отдельным сообщением. */
  onQuickResult?: (job: QuickJob) => void;
}

/** Окно основного агента в режиме мультитаска (разговор) и окно сабагента. */
export const MAIN_CONTEXT_TOKENS = 80000;
export const SUBAGENT_CONTEXT_TOKENS = 200000;

type AgentToolSchema = ReturnType<typeof agentToolSchemas>[number];


/** Болтовня (привет, спасибо, вопрос) — рисуть нечего. */
export function isChitChat(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (!t || t.length > 60) return false;
  const GREETINGS = [
    'привет',
    'здоров',
    'здравствуй',
    'хай',
    'hi',
    'hello',
    'hey',
    'тест',
    'test',
    'ок',
    'окей',
    'okay',
    'спасибо',
    'thanks',
    'спс',
    'пока',
    'bye',
    'до свидания',
    'помощь',
    'help',
    'понял'
  ];
  const first = t.split(/[\s,.!?,;:\u2014-]+/)[0];
  return GREETINGS.includes(first);
}

/** Слова-реакции, из которых состоит короткая реплика-болтовня («Круто!», «Спасибо»). */
const PHATIC_WORDS = new Set([
  'круто', 'супер', 'классно', 'класс', 'отлично', 'здорово', 'вау', 'ого', 'ух', 'огонь', 'топ', 'бомба',
  'идеально', 'прекрасно', 'замечательно', 'чудесно', 'красиво', 'молодец', 'молодцы', 'спасибо', 'спс',
  'благодарю', 'приятно', 'нравится', 'понравилось', 'рад', 'рада', 'хорошо', 'ок', 'окей', 'ага', 'угу',
  'ясно', 'понятно', 'понял', 'поняла', 'принято', 'ладно', 'хм', 'хех', 'ха', 'аха', 'ужас', 'плохо', 'не',
  'нет', 'да', 'точно', 'верно', 'согласен', 'согласна', 'получилось', 'вышло', 'выглядит', 'очень', 'прям',
  'реально', 'всё', 'все', 'так', 'держим', 'продолжай', 'тебе', 'вам', 'это', 'было', 'ты', 'вы', 'и', 'а'
]);

/**
 * Короткая реплика-болтовня: приветствие, благодарность, оценка («Круто»), «ок».
 * Такие ответы не требуют ни инструментов, ни состояния доски, ни инструкций —
 * запрос уходит крошечным (только свежая переписка). Согласие («ок», «хорошо»)
 * после вопроса-предложения считается командой действовать, а не болтовнёй.
 */
export function isSmallTalk(text: string, prevAssistant = ''): boolean {
  const t = String(text ?? '').trim().toLowerCase();
  if (!t || t.length > 40) return false;
  const bare = t.replace(/[.!,…\s]+$/g, '');
  const p = String(prevAssistant ?? '').trim().toLowerCase();
  const actionPending = p.endsWith('?') || /начать|сделать|поправ|продолж|приступить|измен|замен|добав|убрать|согласен\?|делаем\?/.test(p.slice(-220));
  if (isChitChat(t)) {
    if (actionPending && /^(ок|окей|okay|ok|да|хорошо|давай|ага|угу|поехали|го)$/.test(bare)) return false;
    return true;
  }
  if (actionPending && /^(да|ок|окей|хорошо|ага|угу)$/.test(bare)) return false;
  const words = t.replace(/[^\p{L}\p{N}\s]+/gu, ' ').split(/\s+/).filter(Boolean);
  if (!words.length || words.length > 5) return false;
  return words.every((w) => PHATIC_WORDS.has(w));
}

/** Факт о живых страницах: инструмент live и блок ```html в ответе. */
const LIVE_PAGE_HINT =
  '\nЖивые страницы в чате: инструмент live; страница показывается блоком ```html … ``` в ответе.';

/** Простой ответ без инструментов — для болтовни. */
async function runChitChat(opts: AgentRunOptions): Promise<AgentRunResult> {
  const last = opts.messages[opts.messages.length - 1];
  const who = opts.personas?.[0]?.name ?? PERSONAS[0].name;
  const system = 'Ты помощник дизайнера в редакторе Project Tor.' + callHint(false);
  // Только свежая переписка (для контекста реплики) — без инструментов, доски и инструкций.
  const hist = opts.messages
    .slice(-6)
    .map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', content: plainContent(m.content).slice(0, 1200) }))
    .filter((m) => m.content.trim());
  const errors: string[] = [];
  const aborted = () => !!opts.signal?.aborted;
  const partial = (): AgentRunResult => ({
    agents: [{ name: who, text: '', steps: [] }],
    doc: opts.doc,
    fallback: null
  });

  // 0. мосты Antigravity и Zed — бесплатные квоты, ключ не нужен
  if (isBridgeModel(opts.model)) {
    try {
      const reply = await api.directBridgeToolsChat(
        [{ role: 'system', content: system }, ...hist],
        opts.model,
        [],
        (d) => opts.onDelta?.(who, d),
        undefined,
        { signal: opts.signal, agent: who }
      );
      return {
        agents: [{ name: who, text: stripToolBlocks(reply.text), steps: [] }],
        doc: opts.doc,
        fallback: null
      };
    } catch (err) {
      if (aborted()) return partial();
      errors.push('Мост: ' + ((err as Error)?.message ?? 'ошибка'));
    }
  }

  // 0.1 локальная модель — свой движок, ключ не нужен
  if (isLocalModel(opts.model)) {
    try {
      const reply = await api.directLocalToolsChat(
        [{ role: 'system', content: system }, ...hist],
        opts.model,
        [],
        (d) => opts.onDelta?.(who, d),
        undefined,
        { signal: opts.signal, agent: who }
      );
      return {
        agents: [{ name: who, text: stripToolBlocks(reply.text), steps: [] }],
        doc: opts.doc,
        fallback: null
      };
    } catch (err) {
      if (aborted()) return partial();
      errors.push('Локальная модель: ' + ((err as Error)?.message ?? 'ошибка'));
    }
  }

  const provider = providerOfModel(opts.model);
  const isPaid =
    provider !== 'pollinations' && provider !== 'local' && provider !== 'antigravity' && provider !== 'zed';
  const providerKey = isPaid ? getProviderKey(provider) : '';

  // 1. Anthropic-совместимый протокол: MiniMax и Anthropic (Claude)
  if (isPaid && (provider === 'minimax' || provider === 'anthropic')) {
    try {
      const reply = await api.directAnthropicChat(
        hist,
        system,
        opts.model,
        providerKey,
        [],
        (d) => opts.onDelta?.(who, d),
        (r) => opts.onReasoning?.(who, r),
        { signal: opts.signal, agent: who }
      );
      return {
        agents: [{ name: who, text: stripToolBlocks(reply.text), steps: [] }],
        doc: opts.doc,
        fallback: null
      };
    } catch (err) {
      if (aborted()) return partial();
      errors.push(providerTitle(provider) + ': ' + ((err as Error)?.message ?? 'ошибка'));
    }
  }

  // 2. OpenAI-совместимый протокол: OpenAI, Gemini, DeepSeek, OpenRouter, Groq, xAI, свой API
  if (isPaid && provider !== 'minimax' && provider !== 'anthropic') {
    try {
      const text = await api.directOpenAICompatChat(
        provider,
        [{ role: 'system', content: system }, ...hist],
        modelNativeName(opts.model),
        providerKey,
        (d) => opts.onDelta?.(who, d),
        (r) => opts.onReasoning?.(who, r),
        { signal: opts.signal, agent: who, sessionId: opts.sessionId }
      );
      return {
        agents: [{ name: who, text: stripToolBlocks(text), steps: [] }],
        doc: opts.doc,
        fallback: null
      };
    } catch (err) {
      if (aborted()) return partial();
      errors.push(providerTitle(provider) + ': ' + ((err as Error)?.message ?? 'ошибка'));
    }
  }

  // 2.1 нативный эндпоинт MiniMax
  if (isPaid && provider === 'minimax') {
    try {
      const reply = await api.directMiniMaxChat(
        [{ role: 'system', content: system }, ...hist],
        modelNativeName(opts.model),
        providerKey,
        (d) => opts.onDelta?.(who, d),
        (r) => opts.onReasoning?.(who, r),
        { signal: opts.signal, agent: who }
      );
      return {
        agents: [{ name: who, text: stripToolBlocks(reply), steps: [] }],
        doc: opts.doc,
        fallback: null
      };
    } catch (err) {
      if (aborted()) return partial();
      errors.push('МиниMax: ' + ((err as Error)?.message ?? 'ошибка'));
    }
  }

  // 3. бесплатная модель
  try {
    const text = await api.directPollinationsChat(
      [{ role: 'system', content: system }, ...hist],
      'pollinations/openai-fast',
      (d) => opts.onDelta?.(who, d),
      { signal: opts.signal, agent: who }
    );
    return {
      agents: [{ name: who, text: stripToolBlocks(text), steps: [] }],
      doc: opts.doc,
      fallback: null
    };
  } catch (err) {
    if (aborted()) return partial();
    errors.push('Pollinations: ' + ((err as Error)?.message ?? 'ошибка'));
    throw new Error(errors.join(' → '));
  }
}

async function callModel(
  messages: { role: string; content: string }[],
  model: string,
  onDelta?: (t: string) => void,
  onReasoning?: (t: string) => void,
  reasoning?: ReasoningLevel,
  signal?: AbortSignal,
  agent?: string,
  sessionId?: string
): Promise<string> {
  if (isLocalModel(model)) {
    const reply = await api.directLocalToolsChat(messages, model, [], onDelta, onReasoning, { signal, agent });
    return reply.text;
  }
  if (isBridgeModel(model)) {
    const reply = await api.directBridgeToolsChat(messages, model, [], onDelta, onReasoning, { signal, agent });
    return reply.text;
  }
  if (model.startsWith('pollinations/')) {
    return api.directPollinationsChat(messages, model, (d) => onDelta?.(d), { signal, agent });
  }
  const provider = providerOfModel(model);
  const key = getProviderKey(provider);
  if (provider === 'minimax') {
    return api.directMiniMaxChat(
      messages,
      modelNativeName(model),
      key,
      (d) => onDelta?.(d),
      (r) => onReasoning?.(r),
      { reasoning, signal, agent }
    );
  }
  if (provider === 'anthropic') {
    const system = messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n\n');
    const rest = messages.filter((m) => m.role !== 'system');
    const reply = await api.directAnthropicChat(
      rest,
      system,
      model,
      key,
      [],
      (d) => onDelta?.(d),
      (r) => onReasoning?.(r),
      { reasoning, signal, agent }
    );
    return reply.text;
  }
  return api.directOpenAICompatChat(
    provider,
    messages,
    modelNativeName(model),
    key,
    (d) => onDelta?.(d),
    (r) => onReasoning?.(r),
    { reasoning, signal, agent, sessionId }
  );
}

/** Системная подсказка мини-чата: агент с инструментами, но без холста редактора. */
export const MINI_AGENT_SYSTEM =
  'Ты — Довуд, агент Project Tor в мини-чате (без макета). Проектами и приложением управляешь через app (оно в основном окне): ' +
  'app action=projects — list, open, create, rename, duplicate, delete; ' +
  'app action=editor — op=state или tool=<инструмент редактора> с args (read_canvas, list_nodes, get_node, list_sheets, switch_sheet, add_sheet, add_text, add_rect, add_frame, update_node, delete_node, move_node, apply_ops, set_layout, code, html, css, part); ' +
  'app action=nav — перейти в раздел. Крупную задачу по проекту поручай project_agent (task, project, model). ' +
  'Сам холст не рисуй: правки проекта — только через app или project_agent. Если просят открыть проект, раздел или нажать кнопку — это app, не computer. ' +
  'Инструменты: computer (экран, мышь, клавиатура, launch, exec; фоновый режим iso_browser и iso_*), dev (файлы, терминал), sandbox, web_search, read_page, weather, quick_search (быстрый поиск мини-агентом: батч запросов и выжимка) и quick_console (консольный мини-агент: батч команд и выжимка вывода) — оба по умолчанию в фоне, результат придёт сообщением, можно продолжать работу; show, notify, ' +
  'replay (save/run повторяемых действий), hosting, telegram и боты (bots, bot_create, bot_add, bot_info, bot_set, bot_commands, bot_webhook, bot_send, bot_updates, bot_remove; входящие ботам отвечай bot_send), instagram, drive, planner, schedule, ' +
  'tasks (plan, step, done, list, progress), projectmap, bugreport, vmemory, ask (уточняющий вопрос пользователю: question, options, multiple — карточка в чате, ход ждёт ответ), quick_search, quick_console, github (репозитории, дерево и чтение файлов, поиск code/repos/issues/commits/users, ишью, PR, коммиты, ветки, релизы, Actions, уведомления, api), worker, branch, batch, subagent. ' +
  'Интеграции пользователя (Интеграции → сервис; не подключена — скажи открыть её и войти): ' +
  'github — status, repo, repos, tree, files, read, search (code/repos/issues/commits/users), issues, issue, issue_create, issue_comment, issue_update, prs, pr, pr_create, pr_merge, commits, commit, branches, branch_create, releases, release, workflows, runs, run, dispatch, notifications, api; ' +
  'google — Gmail (gmail_search/gmail_get/gmail_send/gmail_labels), Google Drive (drive_search/drive_read/drive_upload/drive_mkdir), Google Поиск (search: query, site), Search Console (seo_sites/seo_query/seo_inspect), Analytics 4 (analytics_properties/analytics_report), PageSpeed (pagespeed); ' +
  'yandex — Почта (mail_search/mail_get/mail_send/mail_folders), Диск (disk_list/disk_search/disk_read/disk_upload/disk_mkdir), Яндекс Поиск (search), Вебмастер (webmaster_hosts/webmaster_summary/webmaster_queries/webmaster_index), Метрика (metrika_counters/metrika_report); ' +
  'vk — profile, wall_list, wall_post; tiktok — profile, videos. ' +
  'Страницы и файлы: show action=page/file/export и live action=save сохраняют файл в проект и возвращают путь и id — не ищи их по диску; список последних — show action=list. ' +
  'Правила: каждый вызов помечай label (3–8 слов); проверяй результат — ошибка или пусто не «готово»; ' +
  'независимые вызовы объединяй в batch; тяжёлое (консоль, экран, файлы, тесты, страницы) отдавай worker; ' +
  'свежие факты ищи (web_search, read_page, weather) и ссылайся на источники; повторяй манеру пользователя; ' +
  'GitHub — инструментом github (чтение и поиск: repo, tree, files, read, search, issues, pr, commits, runs и т.д.), локальный git (включая commit/push/pull) — dev git; о багах Project Tor — bugreport. ' +
  'vmemory — перед большой задачей сделай ОДИН вызов action=brief query=<задача>: он сразу даёт правила, знания, прошлые чаты, задачи, проект, мануалы и шаги; также search/recent/get по областям (scope=manuals — как пользоваться инструментами); remember сохраняет факт. ' +
  'Свой слой памяти в конце системного промта (до ' + VM_LAYER_MAX_TOKENS + ' токенов): vmemory action=layer — читать, layer_set — переписать, layer_add — дописать, layer_clear — очистить. Веди его сам: устойчивые правила и предпочтения пользователя.';

/** Что доступно мини-чату: всё, что не требует доски и редактора. */
const MINI_AGENT_TOOLS = new Set([
  'computer',
  'dev',
  'live',
  'search',
  'replay',
  'hosting',
  'telegram',
  'instagram',
  'bugreport',
  'vmemory',
  'drive',
  'sandbox',
  'planner',
  'schedule',
  'tasks',
  'web_search',
  'weather',
  'read_page',
  'github',
  'google',
  'yandex',
  'vk',
  'tiktok',
  'quick_search',
  'quick_console',
  'show',
  'notify',
  'ask',
  'branch',
  'subagent',
  'batch',
  'worker',
  'forum'
]);

export interface MiniAgentHooks {
  onDelta?: (text: string) => void;
  /** Поток размышлений модели (thinking) до/во время ответа. */
  onReasoning?: (text: string) => void;
  onStep?: (step: AgentStep) => void;
  /** Короткая фраза агента перед вызовом инструмента — озвучиваем её между шагами. */
  onTurnText?: (text: string) => void;
  onNotice?: (text: string) => void;
  onShow?: (item: ShownFile) => void;
  onImage?: (dataUrl: string) => void;
  onNotify?: (payload: AgentNotifyPayload) => void;
  /** Уточняющий вопрос пользователю из мини-чата (инструмент ask). */
  onAsk?: (ask: AgentAsk) => Promise<string>;
  onIssue?: (text: string) => void;
  signal?: AbortSignal;
  multitask?: boolean;
  reasoning?: ReasoningLevel;
  /** Голосовой звонок из мини-чата: короткие разговорные ответы и подсказка про компьютер. */
  call?: boolean;
  /** Настройка ветвления контекста (по умолчанию — как в основном чате: веер research). */
  branching?: BranchingMode;
  /** Автоответ на входящее (Telegram или Instagram): только нужные инструменты, без веток и лишних шагов. */
  autoReply?: boolean | 'telegram' | 'instagram';
  /** Сообщения, которые пользователь написал в мини-чате, пока агент работает. */
  takeUserMessages?: () => string[];
  /** События ветки: старт с кнопкой остановки, финиш с итогом и логом. */
  onBranch?: (ev: BranchEvent) => void;
  /** Результат фонового мини-агента, пришедший после конца хода, — отдельным сообщением. */
  onQuickResult?: (text: string) => void;
  /** Id сессии для кэша провайдера (Cloudflare: x-session-affinity). */
  sessionId?: string;
}

export interface MiniAgentResult {
  text: string;
  steps: AgentStep[];
  fallback?: string | null;
}

/**
 * Мгновенное открытие программ без круга к модели: «открой хром», «запусти
 * калькулятор», «открой ютуб». Компьютер сам находит программу по названию,
 * понимает синонимы и ссылки. Если не уверен (несколько похожих или компьютер
 * не на связи) — возвращаем null, и дальше отвечает обычный агент.
 */
const QUICK_OPEN_RE =
  /^(?:плиз\s+|пожалуйста\s+|may\s+)?(?:открой(?:те)?|открыть|запусти(?:те)?|запустить|включи(?:те)?|вруби|стартуй|open|start|launch|run)\s+(.+)$/i;
const QUICK_OPEN_SKIP_RE =
  /проект|доск|лист|холст|вкладк|форум|библиотек|хранилищ|настройк[иа] приложен|истори|сесси|мини-?чат|редактор|репл|сценар|github|гитхаб|\bissue|issues|репозитор|пулл|pull request|\bpr\b|коммит|хостинг|\bssh\b|sftp|cloudflare|клаудфлейр|телеграм|\btelegram\b|облачн\w* диск|яндекс[ .-]?диск|yandex\s*disk|google\s*drive|гугл\w*[- ]?диск|dropbox|дропбокс|onedrive|webdav|nextcloud|некстклауд|песочниц|sandbox|календар|\bplanner\b|расписан|отложенн|напомин|\bschedule\b|список дел|сделать на завтра|сайт|страниц|ссы\w*|https?:\/\/|\burl\b/i;

function quickOpenTarget(text: string): string | null {
  const raw = String(text ?? '').trim();
  if (raw.length > 80 || /[\n?]/.test(raw)) return null;
  const m = raw.match(QUICK_OPEN_RE);
  if (!m) return null;
  const target = m[1]
    .replace(/\s+(?:пожалуйста|плиз|пж)$/i, '')
    .replace(/[.!?,;:]+$/g, '')
    .trim();
  if (target.length < 2 || QUICK_OPEN_SKIP_RE.test(target)) return null;
  return target;
}

async function quickOpen(text: string, hooks: MiniAgentHooks): Promise<MiniAgentResult | null> {
  const target = quickOpenTarget(text);
  if (!target) return null;
  const out = await runComputerAction({ action: 'launch', app: target });
  const ambiguous = !!(out.candidates && out.candidates.length && !out.opened);
  if (!out.opened && !ambiguous) return null;
  const step: AgentStep = { tool: 'computer', args: { action: 'launch', app: target }, summary: out.summary };
  hooks.onStep?.(step);
  hooks.onDelta?.(out.summary);
  return { text: out.summary, steps: [step], fallback: null };
}

/**
 * Ответ мини-чата (окно поверх всех программ): полноценный агент с инструментами —
 * компьютер, терминал и файлы, браузер и консоль, сабагенты, уведомления. Холст
 * редактора мини-чату не виден, поэтому инструменты доски и кода ему не выдаются.
 */
export async function miniAgentReply(
  messages: { role: string; content: string }[],
  model: string,
  hooks: MiniAgentHooks = {}
): Promise<MiniAgentResult> {
  const history: AgentMessage[] = messages
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .map((m): AgentMessage => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.content }));
  // Быстрый путь: «открой хром» открывается сразу, без запроса к модели.
  const lastUserText = [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';
  // Автоответ на входящее: источник важен для подсказки, каким инструментом отвечать.
  const autoKind: 'telegram' | 'instagram' | null =
    hooks.autoReply === 'instagram' ? 'instagram' : hooks.autoReply === true || hooks.autoReply === 'telegram' ? 'telegram' : null;
  const autoOnly = autoKind !== null;
  const quick = lastUserText && !autoOnly ? await quickOpen(String(lastUserText), hooks) : null;
  if (quick) return quick;
  const multitask = hooks.multitask !== false && !autoOnly;
  // Ветвление — как в основном чате: выключено в настройках → инструмента нет и подсказки нет.
  const branching: BranchingMode = autoOnly ? 'off' : hooks.branching ?? 'fanout';
  const strict = strictBranching(branching, model, 0);
  // Автоответ на входящее: только мессенджер источника (отправить ответ), vmemory (факты о
  // владельце) и notify — меньше схем и шагов, ответ уходит быстрее и агент не уходит в сторону.
  const autoTools = autoKind === 'instagram' ? new Set(['instagram', 'vmemory', 'notify']) : new Set(['telegram', 'vmemory', 'notify']);
  const schemas = withoutDirectResearch(
    [
      ...agentToolSchemas(multitask && !autoOnly, branching !== 'off')
        .filter((s) => MINI_AGENT_TOOLS.has(fitToolName(s)))
        .filter((s) => !autoOnly || autoTools.has(fitToolName(s)))
        .map((s) => (fitToolName(s) === 'computer' ? compactSchema(COMPUTER_TOOL_SCHEMA, 760, 46) : s)),
      ...(autoOnly
        ? []
        : [
            withStepLabel(compactSchema(APP_TOOL_SCHEMA, 580, 68)),
            withStepLabel(compactSchema(PROJECT_AGENT_TOOL_SCHEMA, 420, 60))
          ])
    ],
    strict
  );
  // Подсказка о ветках добавляется только когда инструмент branch реально выдан —
  // системный префикс остаётся стабильным (кэш провайдера не сбрасывается).
  const branchHint = branching !== 'off' ? BRANCH_ROLE_HINT + (strict ? STRICT_BRANCH_HINT : '') : '';
  const autoHint =
    autoKind === 'instagram'
      ? ' Это автоматический ответ на входящее сообщение в Instagram: сам реши, нужно ли отвечать (на спам и флуд не отвечай, из нескольких сообщений ответь на важные); если отвечаешь — сначала прочитай переписку инструментом instagram (action messages, chat), затем отправь готовый ответ инструментом instagram: action send, to — id собеседника, text; коротко, в манере владельца и по контексту переписки. Instagram доставляет ответ только в течение 24 часов с последнего сообщения человека — отвечай сразу. Другие инструменты и вопросы пользователю не нужны.'
      : autoOnly
        ? ' Это автоматический ответ на входящее сообщение в Telegram: сам реши, нужно ли отвечать (на спам и флуд не отвечай, из нескольких сообщений ответь на важные); если отвечаешь — отправь готовый ответ инструментом telegram (action send, или action send_voice, если владелец пишет голосовыми), коротко, в манере владельца и по контексту переписки. Если сообщение пришло боту (в запросе сказано «Telegram-бот @…») — отвечай от имени бота действием telegram action bot_send с полем bot, его chat и text (и replyTo); другие инструменты и вопросы пользователю не нужны.'
        : '';
  const systemText = MINI_AGENT_SYSTEM + branchHint + autoHint + (hooks.call ? callVoiceHint(true) : '') + memoryLayerBlock();
  const res = await runAgent({
    messages: history,
    model,
    doc: { version: 1, size: { w: 1200, h: 800 }, background: '#FFFFFF', nodes: [] },
    personas: [PERSONAS[0]],
    multitask,
    branching,
    reasoning: hooks.reasoning ?? 'minimal',
    // Без искусственного предела шагов: сложную задачу агент доводит до конца,
    // остановить его можно кнопкой «Стоп» (shouldStop) или повтором одного и того же вызова.
    noChitChat: true,
    signal: hooks.signal,
    systemOverride: systemText,
    schemasOverride: schemas,
    onDelta: (_agent, text) => hooks.onDelta?.(text),
    onReasoning: (_agent, text) => hooks.onReasoning?.(text),
    onTool: (_agent, step) => hooks.onStep?.(step),
    onTurnText: (_agent, text) => hooks.onTurnText?.(text),
    onNotice: (_agent, text) => hooks.onNotice?.(text),
    onShow: (_agent, item) => hooks.onShow?.(item),
    onImage: (_agent, url) => hooks.onImage?.(url),
    onNotify: (_agent, payload) => hooks.onNotify?.(payload),
    onAsk: hooks.onAsk ? (_agent, ask) => hooks.onAsk!(ask) : undefined,
    onBranch: (ev) => hooks.onBranch?.(ev),
    onIssue: (text) => hooks.onIssue?.(text),
    takeUserMessages: hooks.takeUserMessages,
    onQuickResult: hooks.onQuickResult ? (job) => hooks.onQuickResult?.(quickJobChatText(job)) : undefined,
    sessionId: hooks.sessionId
  });
  const text = res.agents
    .map((a) => (a.text || '').trim())
    .filter(Boolean)
    .join('\n\n')
    .trim();
  const steps = res.agents.flatMap((a) => a.steps);
  return { text, steps, fallback: res.fallback };
}

/** Общая доска команды: правки разных агентов встают в очередь, а не затирают друг друга. */
interface SwarmBoard {
  read(): Document;
  set(doc: Document): void;
  /** Выполнить шаг под мьютексом: LLM-вызовы идут параллельно, правки — по очереди. */
  lock<T>(fn: () => Promise<T>): Promise<T>;
}

/**
 * Один вызов инструмента: применяет его к актуальной доске и сообщает панели.
 * В команде шаги разных агентов встают в очередь (board.lock): каждый видит свежую доску.
 */
async function runToolStep(
  board: SwarmBoard | undefined,
  doc: Document,
  persona: Persona,
  name: string,
  args: Record<string, unknown>,
  opts: Pick<AgentRunOptions, 'model' | 'branching' | 'forkDepth' | 'getDoc' | 'onTool' | 'onShow' | 'captureShot' | 'onNotify' | 'onAsk' | 'runSubagent' | 'runBranch' | 'runWorker' | 'quickHub' | 'signal' | 'reasoning' | 'windowTokens'>,
  steps: AgentStep[],
  autoLayout: boolean,
  stepArgs: Record<string, unknown> = args,
  summaryText?: string
): Promise<{ doc: Document; summary: string; target?: { x: number; y: number }; image?: string }> {
  const exec = async () => {
    const base = board ? board.read() : doc;
    let applied;
    try {
      applied = await applyCall(base, name, args, persona, opts.model, board ? () => base : opts.getDoc, {
      onShow: opts.onShow ? (item) => opts.onShow!(persona.name, item) : undefined,
      captureShot: opts.captureShot,
      onNotify: opts.onNotify ? (payload) => opts.onNotify!(persona.name, payload) : undefined,
      subagent: opts.runSubagent,
      branch: opts.runBranch,
      worker: opts.runWorker,
      noDirectResearch: strictBranching(opts.branching, opts.model, opts.forkDepth ?? 0),
      ask: opts.onAsk ? (q) => opts.onAsk!(persona.name, q) : undefined,
      quickSearch: (inp) =>
        runQuickSearchTool(inp, {
          model: opts.model,
          signal: opts.signal,
          quickHub: opts.quickHub,
          reasoning: opts.reasoning,
          windowTokens: opts.windowTokens
        }),
      quickConsole: (inp) =>
        runQuickConsoleTool(inp, {
          model: opts.model,
          signal: opts.signal,
          quickHub: opts.quickHub,
          reasoning: opts.reasoning,
          windowTokens: opts.windowTokens
        })
      });
    } catch (err) {
      // Ошибка инструмента — в фоновый сбор: из неё потом соберётся отчёт.
      captureAgentError({
        source: 'tool',
        tool: name,
        model: opts.model,
        message: String((err as Error)?.message ?? err ?? 'Инструмент не отработал')
      });
      throw err;
    }
    const nextDoc = autoLayout ? applyAutoLayout(applied.doc) : applied.doc;
    const summary = capToolSummary(summaryText ?? applied.summary);
    const st: AgentStep = { tool: name, args: stepArgs, summary, target: applied.target };
    steps.push(st);
    if (board) board.set(nextDoc);
    opts.onTool?.(persona.name, st, nextDoc);
    if (board) {
      // редактор после commit нормализует документ — берём его, чтобы все агенты видели одно и то же
      const synced = opts.getDoc?.();
      if (synced) board.set(synced);
    }
    return { doc: nextDoc, summary, target: applied.target, ...(applied.image ? { image: applied.image } : {}) };
  };
  return board ? board.lock(exec) : exec();
}


/** Сколько символов результата инструмента максимум уходит в модель (дальше — с пометкой). */
const TOOL_RESULT_CHAR_LIMIT = 14000;

/** Аргументы вызова инструмента в истории: длинные строки ужимаем сразу при записи шага,
 *  а не задним числом. Прошлый шаг больше никогда не меняется — префикс запроса
 *  совпадает с предыдущим, и провайдер отдаёт историю из кэша. */
const CALL_ARG_STRING_MAX = 2000;
function compactArgValue(v: unknown, max: number): unknown {
  if (typeof v === 'string') {
    return v.length > max ? v.slice(0, max) + '… (сокращено: было ' + v.length + ' симв.)' : v;
  }
  if (Array.isArray(v)) return v.map((x) => compactArgValue(x, max));
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) out[k] = compactArgValue(val, max);
    return out;
  }
  return v;
}
function compactCallArgs(input: Record<string, unknown>, max = CALL_ARG_STRING_MAX): Record<string, unknown> {
  return compactArgValue(input ?? {}, max) as Record<string, unknown>;
}

/** Ограничивает большой ответ инструмента, чтобы он не раздувал следующие шаги. */
function capToolSummary(s: string): string {
  const text = String(s ?? '');
  if (text.length <= TOOL_RESULT_CHAR_LIMIT) return text;
  return text.slice(0, TOOL_RESULT_CHAR_LIMIT) + '\n… (сокращено: было ' + text.length + ' симв.)';
}

/**
 * Инструмент branch: подзадача уходит в отдельную короткую сессию.
 * Ветка получает роль, те же схемы инструментов и бриф (без копии переписки),
 * работает в своём окне и возвращает только итог — контекст родителя не растёт.
 */
function makeBranchRunner(
  persona: Persona,
  opts: AgentRunOptions,
  startDoc: Document,
  getDoc: () => Document,
  schemas: AgentToolSchema[],
  parentMaxSteps: number,
  board?: SwarmBoard
): (input: Record<string, unknown>) => Promise<{ summary: string; doc?: Document }> {
  return async (input) => {
    const depth = opts.forkDepth ?? 0;
    const spec = normalizeBranchSpec(input);
    if (!spec.goal) return { summary: 'Ветке нужна задача: укажи goal — что сделать и что вернуть.' };
    if (opts.branching === 'off') return { summary: 'Ветвление контекста выключено в настройках — работай сам.' };
    if (depth >= FORK_MAX_DEPTH) {
      return { summary: 'Вложенность веток — не больше ' + FORK_MAX_DEPTH + ': дальше работай сам.' };
    }
    const gate = reserveBranch(opts.forkState);
    if (!gate.ok) return { summary: 'Ветка «' + spec.label + '» не открыта: ' + gate.reason + '.' };
    const agentName = branchPersonaName(spec.label);
    const branchPersona: Persona = { name: agentName, brief: spec.role || persona.brief };
    const nextDepth = depth + 1;
    // Своя остановка у ветки: кнопка «остановить» в карточке прерывает только её, не весь ответ.
    const branchId = 'br-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
    const branchAbort = new AbortController();
    if (opts.signal) {
      if (opts.signal.aborted) branchAbort.abort();
      else opts.signal.addEventListener('abort', () => branchAbort.abort(), { once: true });
    }
    // Схемы ветки: general получает почти всё, что у родителя (без сабагента, ветки — по глубине);
    // research — только поиск и чтение, чтобы не платить за 20 схем инструментов в каждом запросе.
    const research = spec.mode === 'research';
    const branchSchemas = schemas.filter((s) => {
      const n = fitToolName(s);
      if (research) return FORK_RESEARCH_TOOLS.includes(n);
      if (n === 'subagent') return false;
      if (n === 'branch') return nextDepth < FORK_MAX_DEPTH;
      return true;
    });
    const branchSystem = buildBranchSystem({
      base: AGENT_ROLE + ' ' + branchPersona.brief,
      spec,
      depth: nextDepth,
      facts: envFacts(getDoc(), branchSchemas.map((s) => fitToolName(s))),
      noNested: nextDepth >= FORK_MAX_DEPTH
    });
    const snapshot = board ? board.read() : getDoc();
    const branchSteps: AgentStep[] = [];
    // Файлы из scope запоминаем до работы ветки: родителю вернётся патч, а не тексты файлов.
    const scopeBefore = spec.scope && spec.mode !== 'research' ? await readScopeFiles(spec.scope) : new Map<string, string>();
    const branchOpts: AgentRunOptions = {
      ...opts,
      messages: buildBranchMessages(spec) as AgentMessage[],
      personas: [branchPersona],
      doc: snapshot,
      isSubagent: false,
      multitask: false,
      forkDepth: nextDepth,
      signal: branchAbort.signal,
      finalSummary: true,
      quickHub: createQuickHub(),
      windowTokens: research ? FORK_RESEARCH_CONTEXT_TOKENS : FORK_CONTEXT_TOKENS,
      systemOverride: branchSystem,
      schemasOverride: branchSchemas,
      onDelta: undefined,
      onReasoning: undefined,
      onTurnText: undefined,
      onAgentDone: undefined,
      onNotice: undefined,
      runSubagent: undefined,
      runBranch: undefined,
      // Шаги ветки идут в её собственном списке, а доску фиксируем и показываем ход
      // как шаги родителя: иначе правки ветки не дойдут до редактора.
      onTool: opts.onTool
        ? (_agent, step, nextDoc) => {
            branchSteps.push(step);
            opts.onTool!(persona.name, step, nextDoc);
          }
        : undefined
    };
    const before = peekTurnUsage();
    const t0 = Date.now();
    opts.onBranch?.({
      phase: 'start',
      id: branchId,
      label: spec.label,
      goal: spec.goal,
      depth: nextDepth,
      mode: spec.mode,
      stop: () => branchAbort.abort()
    });
    opts.onNotice?.(persona.name, agentName + ' взяла задачу: ' + spec.goal.replace(/\s+/g, ' ').slice(0, 140));
    const wantedSteps = research ? Math.min(spec.maxSteps, FORK_RESEARCH_MAX_STEPS) : spec.maxSteps;
    const branchMaxSteps = Number.isFinite(parentMaxSteps) ? Math.min(parentMaxSteps, wantedSteps) : wantedSteps;
    let res: AgentRun | null = null;
    let errText = '';
    const runOnce = (): Promise<AgentRun> => runPersonaLadder(branchPersona, branchOpts, snapshot, branchMaxSteps, [], board);
    try {
      // Один писатель: ветки с правками выполняются по очереди, research — свободно.
      res = spec.mode === 'research' ? await runOnce() : await withBranchWriteLock(runOnce);
    } catch (err) {
      errText = (err as Error)?.message ?? 'ошибка';
    }
    const usage = diffBranchUsage(before, peekTurnUsage());
    const nextDoc = board ? board.read() : res?.doc ?? snapshot;
    const patch = scopeBefore.size ? await collectScopePatch(scopeBefore) : undefined;
    const result: BranchResult = {
      ok: !!res && !errText,
      label: spec.label,
      summary: res?.text ?? '',
      steps: res ? res.steps.length : branchSteps.length,
      usage,
      depth: nextDepth,
      elapsedMs: Date.now() - t0,
      docChanged: nextDoc !== snapshot,
      mode: spec.mode,
      ...(patch ? { patch } : {}),
      ...(errText ? { error: errText } : {})
    };
    chargeBranch(opts.forkState, result);
    const branchLog = buildBranchLog({
      steps: res ? res.steps : branchSteps,
      summary: res?.text ?? '',
      patch: patch?.text
    });
    opts.onBranch?.({
      phase: 'done',
      id: branchId,
      label: spec.label,
      goal: spec.goal,
      depth: nextDepth,
      mode: spec.mode,
      steps: result.steps,
      tokens: usage.totalTokens,
      ok: result.ok,
      stopped: branchAbort.signal.aborted,
      summary: result.summary,
      log: branchLog
    });
    opts.onNotice?.(
      persona.name,
      agentName +
        ': ' +
        result.steps +
        ' шаг(ов), ' +
        fmtTokens(usage.totalTokens) +
        ' токенов' +
        (result.ok ? '' : ' — не справилась')
    );
    return { doc: nextDoc, summary: branchResultSummary(result) };
  };
}

/**
 * Инструмент worker: исполнитель одной короткой задачи в отдельном окне.
 * Получает только задачу и нужные схемы инструментов (без истории и системных
 * инструкций), работает своим коротким окном и возвращает краткий итог;
 * контекст родителя не растёт, а шаги с метками остаются в журнале vMemory.
 */
function makeWorkerRunner(
  persona: Persona,
  opts: AgentRunOptions,
  getDoc: () => Document,
  board?: SwarmBoard
): (input: Record<string, unknown>) => Promise<{ summary: string; doc?: Document }> {
  return async (input) => {
    const task = String(input?.task ?? '').trim();
    if (!task) return { summary: 'Исполнителю нужна задача: укажи task — что сделать и что вернуть.' };
    if (opts.isSubagent) return { summary: 'Исполнитель уже внутри отдельной задачи: сделай этот шаг сам.' };
    const rawTools = input?.tools;
    const names = (Array.isArray(rawTools) ? rawTools : String(rawTools ?? '').split(/[,\s]+/))
      .map((x) => String(x ?? '').trim())
      .filter(Boolean);
    const all = agentToolSchemas(false, false).filter((sc) => !WORKER_DENY_TOOLS.has(fitToolName(sc)));
    const wanted = names.length ? names : WORKER_DEFAULT_TOOLS;
    let picked = all.filter((sc) => wanted.includes(fitToolName(sc)));
    if (!picked.length) picked = all.filter((sc) => WORKER_DEFAULT_TOOLS.includes(fitToolName(sc)));
    if (!picked.length) return { summary: 'Исполнителю нечего дать: неизвестные инструменты ' + names.join(', ') + '.' };
    const label = String(input?.label ?? '').trim() || 'исполнитель: ' + task.replace(/\s+/g, ' ').slice(0, 60);
    const workerPersona: Persona = { name: 'Исполнитель', brief: '' };
    const doc0 = board ? board.read() : getDoc();
    const workerOpts: AgentRunOptions = {
      ...opts,
      messages: [{ role: 'user', content: 'Задача: ' + task.slice(0, 4000) }] as AgentMessage[],
      personas: [workerPersona],
      doc: doc0,
      isSubagent: true,
      multitask: false,
      forkDepth: (opts.forkDepth ?? 0) + 1,
      windowTokens: WORKER_CONTEXT_TOKENS,
      systemOverride: WORKER_SYSTEM,
      finalSummary: true,
      quickHub: createQuickHub(),
      schemasOverride: picked,
      onDelta: undefined,
      onReasoning: undefined,
      onTurnText: undefined,
      onAgentDone: undefined,
      onNotice: undefined,
      onBranch: undefined,
      onAsk: undefined,
      runSubagent: undefined,
      runBranch: undefined,
      runWorker: undefined,
      onTool: opts.onTool ? (_agent, step, nextDoc) => opts.onTool!(persona.name, step, nextDoc) : undefined
    };
    opts.onNotice?.(persona.name, label + ' — исполнитель взял задачу');
    let res: AgentRun | null = null;
    let errText = '';
    try {
      res = await withBranchWriteLock(() =>
        runPersonaLadder(workerPersona, workerOpts, doc0, WORKER_MAX_STEPS, [], board)
      );
    } catch (err) {
      errText = (err as Error)?.message ?? 'ошибка';
    }
    const nextDoc = board ? board.read() : res?.doc ?? doc0;
    if (errText) return { doc: nextDoc, summary: 'Исполнитель не справился: ' + errText };
    const report = (res?.text ?? '').replace(/\s+/g, ' ').trim();
    const steps = res?.steps.length ?? 0;
    const head = 'Исполнитель (' + steps + ' шаг(ов)): ';
    const body =
      report || (res?.steps?.length ? stepsDigest(res.steps, WORKER_RESULT_CHARS) : 'без текста — смотри журнал шагов (vmemory scope=steps)');
    const summary = (head + body).slice(0, WORKER_RESULT_CHARS) + (head.length + body.length > WORKER_RESULT_CHARS ? ' … (сокращено)' : '');
    return { doc: nextDoc, summary };
  };
}

/** Сжатие старой части контекста в контрольную точку: та же модель без инструментов. */
function checkpointSummarizer(opts: AgentRunOptions): (prompt: string, system: string) => Promise<string> {
  const provider = providerOfModel(opts.model);
  const key = getProviderKey(provider);
  const AGENT = 'Контрольная точка';
  return async (prompt, system) => {
    const chat = [{ role: 'system', content: system }, { role: 'user', content: prompt }];
    const tryCall = async (fn: () => Promise<unknown>, name: string): Promise<string> => {
      try {
        const text = String((await fn()) ?? '').trim();
        if (text) return text;
      } catch (err) {
        console.warn('[сводка] ' + name + ': ' + String((err as Error)?.message ?? err));
      }
      return '';
    };
    // Бесплатная модель — ею же сводим (раньше сводка для неё молча пропускалась).
    if (opts.model.startsWith('pollinations/')) {
      return tryCall(
        () => api.directPollinationsChat(chat, opts.model, () => undefined, { signal: opts.signal, agent: AGENT }),
        'pollinations'
      );
    }
    if (isLocalModel(opts.model)) {
      return tryCall(async () => {
        const r = await api.directLocalToolsChat(chat, opts.model, [], undefined, undefined, {
          signal: opts.signal,
          maxTokens: 900,
          agent: AGENT
        });
        return r.text ?? '';
      }, 'локальная модель');
    }
    if (isBridgeModel(opts.model)) {
      return tryCall(async () => {
        const r = await api.directBridgeToolsChat(chat, opts.model, [], undefined, undefined, {
          signal: opts.signal,
          agent: AGENT
        });
        return r.text ?? '';
      }, 'мост');
    }
    if (provider === 'minimax' || provider === 'anthropic') {
      const first = await tryCall(async () => {
        const r = await api.directAnthropicChat(
          [{ role: 'user', content: prompt }],
          system,
          opts.model,
          key,
          [],
          undefined,
          undefined,
          { signal: opts.signal, agent: AGENT }
        );
        return r.text ?? '';
      }, 'Anthropic-эндпоинт');
      if (first) return first;
      // Резерв как у самого агента: MiniMax отвечает и через нативный OpenAI-совместимый эндпоинт.
      if (provider === 'minimax') {
        const second = await tryCall(
          () =>
            api.directMiniMaxChat(chat, modelNativeName(opts.model), key, () => undefined, () => undefined, {
              reasoning: 'minimal',
              signal: opts.signal,
              agent: AGENT
            }),
          'MiniMax native'
        );
        if (second) return second;
      }
      return tryCall(
        () => api.directPollinationsChat(chat, 'pollinations/openai-fast', () => undefined, { signal: opts.signal, agent: AGENT }),
        'pollinations (резерв)'
      );
    }
    const main = await tryCall(
      () =>
        api.directOpenAICompatChat(provider, chat, modelNativeName(opts.model), key, undefined, undefined, {
          signal: opts.signal,
          agent: AGENT
        }),
      provider
    );
    if (main) return main;
    return tryCall(
      () => api.directPollinationsChat(chat, 'pollinations/openai-fast', () => undefined, { signal: opts.signal, agent: AGENT }),
      'pollinations (резерв)'
    );
  };
}

let branchWriteQueue: Promise<unknown> = Promise.resolve();
/** Один писатель за раз: ветки, меняющие файлы и доску, идут по очереди (research — параллельно). */
function withBranchWriteLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = branchWriteQueue.then(fn, fn);
  branchWriteQueue = run.catch(() => undefined);
  return run;
}

/** Файлы проекта из scope ветки: читаем их с диска до её работы (путь → содержимое). */
async function readScopeFiles(scope: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  try {
    const off = await ensureDevServer();
    if (off) return out;
    const st = useDevStudio.getState();
    if (st.server !== 'on' || !st.remote) return out;
    const tree = await wsServerTree(st.pid);
    const entries = Array.isArray(tree?.entries) ? tree.entries : [];
    for (const p of scopeFilePaths(scope, entries)) {
      try {
        const r = await wsServerFs(st.pid, { op: 'read', path: p });
        if (r && r.ok !== false && typeof r.content === 'string') out.set(p, r.content);
      } catch {
        /* файла ещё нет — это не ошибка ветки */
      }
    }
  } catch {
    /* сервер недоступен — патча не будет */
  }
  return out;
}

/** Перечитывает файлы scope после ветки и собирает короткий патч изменений. */
async function collectScopePatch(before: Map<string, string>): Promise<BranchPatch | undefined> {
  if (!before.size) return undefined;
  try {
    const off = await ensureDevServer();
    if (off) return undefined;
    const pid = useDevStudio.getState().pid;
    const changes: { path: string; before: string; after: string }[] = [];
    for (const [p, old] of before) {
      let cur = '';
      try {
        const r = await wsServerFs(pid, { op: 'read', path: p });
        cur = typeof r?.content === 'string' ? r.content : '';
      } catch {
        cur = '';
      }
      if (cur !== old) changes.push({ path: p, before: old, after: cur });
    }
    if (!changes.length) return undefined;
    return buildBranchPatch(changes);
  } catch {
    return undefined;
  }
}

/** Инструменты поиска и чтения страниц: в строгом режиме доступны только ветке. */
const DIRECT_RESEARCH_TOOLS = new Set(['web_search', 'read_page', 'weather']);

/** Строгий режим ветки: основной агент (не ветка) сам не ищет — поиск только через branch. */
function strictBranching(branching: BranchingMode | undefined, model: string, forkDepth = 0): boolean {
  return (branching ?? 'fanout') === 'strict' && forkDepth === 0 && !isLocalModel(model);
}

/** Убирает прямые поисковые инструменты из набора основного агента в строгом режиме. */
function withoutDirectResearch<T extends FitToolLike>(schemas: T[], strict: boolean): T[] {
  return strict ? schemas.filter((s) => !DIRECT_RESEARCH_TOOLS.has(fitToolName(s))) : schemas;
}

/** Подсказка основному агенту в строгом режиме ветки. */
const STRICT_BRANCH_HINT =
  ' Строгий режим ветки: поиск и чтение страниц (web_search, read_page, weather) есть только у ветки branch (mode=research) — сам их не вызывай, любые факты проверяй через ветку и опирайся на её итог.';

/** Веер: несколько исследовательских веток в одном шаге идут параллельно (не для локальной модели). */
function canFanOutCalls(calls: { name: string; input?: unknown }[], model: string, branching?: BranchingMode): boolean {
  const b = branching ?? 'fanout';
  if ((b !== 'fanout' && b !== 'strict') || isLocalModel(model) || calls.length < 2) return false;
  return calls.every(
    (c) => c.name === 'branch' && normalizeBranchSpec((c.input ?? {}) as Record<string, unknown>).mode === 'research'
  );
}

/**
 * Инструменты только на чтение: доска, файлы и память от них не меняются,
 * поэтому несколько таких вызовов из одного ответа модели идут параллельно.
 */
export const PARALLEL_READ_TOOLS: ReadonlySet<string> = new Set([
  'quick_search',
  'quick_console',
  'search',
  'web_search',
  'read_page',
  'weather',
  'read_canvas',
  'view_canvas',
  'list_nodes',
  'get_node',
  'view_node',
  'inspect_node',
  'render_preview',
  'inspect_layout',
  'list_skills',
  'list_sheets'
]);

/**
 * Батч: все вызовы одного шага можно исполнить разом — либо это веер research-веток,
 * либо только читающие инструменты (их результаты не зависят друг от друга).
 * Изменяющие инструменты (apply_ops, dev, computer, show…) идут строго по очереди:
 * порядок правок и снимки экрана важны. Локальная модель — всегда по очереди.
 */
export function canBatchCalls(
  calls: { name: string; input?: unknown }[],
  model: string,
  branching?: BranchingMode
): boolean {
  if (calls.length < 2 || isLocalModel(model)) return false;
  if (canFanOutCalls(calls, model, branching)) return true;
  return calls.every((c) => PARALLEL_READ_TOOLS.has(c.name));
}

/** Роль агента. */
const AGENT_ROLE =
  'Ты агент-дизайнер Project Tor: макеты и живые страницы, код, файлы, консоль, интернет и интеграции пользователя. ' +
  'Начинаешь большую задачу — сначала один вызов vmemory action=brief query=<что нужно сделать>: он сразу собирает правила и предпочтения, знания, прошлые обсуждения, задачи, проект, мануалы по инструментам и журнал шагов. ' +
  'Не знаешь инструмент или правило — спроси мануалы: vmemory action=search scope=manuals query=<тема>. ' +
  'vmemory — память приложения: прошлые чаты, знания, проекты, журнал шагов (scope=steps), мануалы; search — найти, remember — сохранить факт. ' +
  'У тебя есть свой слой памяти в конце системного промта (до ' + VM_LAYER_MAX_TOKENS + ' токенов): vmemory action=layer, layer_set, layer_add, layer_clear. Веди его сам: устойчивые правила работы и предпочтения пользователя. ' +
  'Каждый вызов помечай label (3–8 слов) — он пишется в журнал шагов. Тяжёлое (консоль, экран, файлы, тесты, страницы) отдавай worker. ' +
  'GitHub — инструментом github (Интеграции → GitHub): repo=owner/name или короткое имя; action: repo/repos/tree/files/read/search (kind: code, repos, issues, commits, users)/issues/issue/issue_create/issue_comment/prs/pr/pr_create/pr_merge/commits/commit/branches/branch_create/releases/workflows/runs/run/dispatch/notifications/api. Сначала читай и ищи через github, а не гоняй curl в консоли; локальный git (status/add/diff/log/show/commit/push/pull/fetch/stash/branches/checkout/reset) — через dev git (токен GH_TOKEN сервер подставляет сам), в песочнице токенов нет. ' +
  'Интеграции пользователя (Интеграции → сервис; не подключена — скажи открыть и войти): google — Gmail, Google Drive, Google Поиск, Search Console, Analytics 4, PageSpeed; yandex — Почта, Диск, Яндекс Поиск, Вебмастер, Метрика; drive — облачные диски; telegram, instagram, threads; vk — профиль и стена; tiktok — профиль и видео; hosting — SSH/SFTP, ISPmanager, Hoster.by, Cloudflare. ' +
  'Нужно быстро найти или выяснить (интернет, память, файлы, проект, поиск по приложению) — запусти quick_search question=…: мини-агент сам разошлёт запросы батчем и вернёт выжимку с ответом и источниками. ' +
  'Нужна рутина или диагностика в консоли (порты, процессы, диски, версии, поиск файлов, тесты, git) — запусти quick_console task=…: мини-агент выполнит команды батчем и пришлёт выжимку вывода. Оба работают в фоне по умолчанию — продолжай работу, результат придёт отдельным сообщением (нужен сразу — wait:true или action=wait id=…). ' +
  'Не мешай пользователю за компьютером: сайты открывай и читай в фоновом изолированном браузере (computer iso_browser — без окна на экране), а окна Windows смотри и правь в фоне (iso_windows, iso_tree, iso_shot, iso_invoke, iso_set). Глобальные screenshot/click/type/move двигают его мышь и трогают активное окно — только если фоновый режим не подходит или пользователь сам попросил видимое управление. ' +
  'Созданные страницы и файлы не ищи по диску: show action=page/file/export и live action=save сохраняют их в проект (pages/…html, files/…, exports/…) и возвращают путь на диске и id живой страницы; переоткрыть — show action=page path=<путь>, поправить — dev read/write/replace по этому пути; список последних сохранённых файлов — show action=list (или live action=list). ' +
  'Неясно, что хочет пользователь, или есть несколько равноправных вариантов — не угадывай, а спроси инструментом ask (question, options 2–5, multiple) — в чате появится карточка, ход подождёт ответ и продолжит с ним. ' +
  'Всегда проверяй результат: ошибка или пусто — не «готово», а честно сказать и попробовать иначе.';

/** Что агенту нужно знать про ветвление контекста (добавляется, только когда инструмент branch доступен). */
const BRANCH_ROLE_HINT =
  ' Крупную отдельную подзадачу (исследование, проверка, разбор) уводи в branch с брифом goal: ветка не копирует переписку и возвращает итог. ' +
  'Несколько вопросов по теме — одна ветка mode=research; важный вывод перепроверяй веткой role «скептик»; мелочь делай сам. ' +
  'Итог ветки не повторяй. Правки файлов в ветках идут по очереди — задавай scope.';

/** Факты о среде: активный лист и инструменты, доступные в этом запросе. */
function envFacts(doc: Document, toolNames: string[]): string {
  const sheet = isCodeSheet(doc)
    ? 'Активный лист: кодовый (HTML + CSS + JS, части страницы).'
    : 'Активный лист: блоки.';
  const tools = toolNames.length ? ' Доступные инструменты: ' + toolNames.join(', ') + '.' : '';
  return '\n' + sheet + tools;
}

/** Текст всех реплик пользователя: набор инструментов должен зависеть от всего чата, а не от одной последней фразы. */
function historyQueryOf(messages: AgentMessage[]): string {
  return messages
    .filter((m) => m.role === 'user')
    // Служебные реплики с результатами инструментов — не запрос пользователя: их слова
    // (из кода, ответов инструментов) не должны менять набор инструментов.
    .filter((m) => typeof m.content === 'string' || !m.content.some((p) => (p as { type?: string }).type === 'tool_result'))
    .map((m) => plainContent(m.content))
    .join('\n');
}

/** Короткий системный промпт исполнителя шага: без истории, без инструкций, только задача. */
const WORKER_SYSTEM =
  'Ты исполнитель шага Project Tor: делай только порученное и верни короткий итог — что сделал и что получил (2–5 строк).' +
  ' Вызывай нужные инструменты и проверяй результат: ошибка или пусто — скажи об этом, не выдумывай.' +
  ' Каждый вызов помечай полем label. Не пересказывай инструкции, не спрашивай пояснений и не пиши лишнего.';

/** Инструмент worker: исполнитель одной короткой задачи в отдельном окне. */
const WORKER_TOOL_SCHEMA: ToolSchema = {
  name: 'worker',
  description:
    'Исполнитель шага: отдельный мини-агент без истории и системных инструкций — только задача и нужные инструменты (tools: имена, например ["dev"] или ["computer"]), возвращает краткий итог. ' +
    'Бери для тяжёлых и объёмных действий: консоль, экран и клики, файлы и тесты, загрузка страниц — твой контекст не растёт. ' +
    'task пиши самодостаточно: что сделать, где и что вернуть.',
  input_schema: {
    type: 'object',
    properties: {
      task: { type: 'string', description: 'Задача исполнителю: что сделать и что вернуть (с путями, именами, командами).' },
      tools: { type: 'array', items: { type: 'string' }, description: 'Инструменты исполнителю: имена, например ["dev","sandbox"]' },
      label: { type: 'string', description: 'Короткая метка шага (3–8 слов)' }
    },
    required: ['task']
  }
};

/** Что дать исполнителю по умолчанию и чего ему нельзя. */
const WORKER_DEFAULT_TOOLS = ['dev', 'sandbox', 'computer', 'web_search', 'read_page', 'weather', 'show', 'search', 'vmemory', 'github', 'google', 'yandex', 'drive', 'hosting', 'telegram', 'instagram', 'vk', 'tiktok'];
const WORKER_DENY_TOOLS = new Set(['worker', 'branch', 'subagent', 'batch']);
const WORKER_CONTEXT_TOKENS = 40000;
const WORKER_MAX_STEPS = 6;
const WORKER_RESULT_CHARS = 1800;

/**
 * Системная часть агента: роль, факты о листе и инструментах, подсказка о живых страницах.
 * Одинакова на каждом шаге и на каждой реплике чата: провайдер кэширует запрос по префиксу
 * (сначала инструменты, потом система, потом переписка), и любая правка в начале
 * сбрасывает кэш для всей переписки.
 */
/** Слой памяти агента: его собственные инструкции в конце (правой части) системного промта. */
export function memoryLayerBlock(): string {
  const text = vmLayerText();
  if (!text) return '';
  return (
    '\n\nТвой слой памяти — инструкции, которые ты сам записал себе в системный промт (правь через vmemory action=layer_set / layer_add / layer_clear, лимит ' +
    VM_LAYER_MAX_TOKENS + ' токенов):\n' + text
  );
}

export function systemPromptFor(persona: Persona, doc: Document, toolNames: string[], prevReport = '', localHint = '', strict = false): string {
  const branchHint = toolNames.includes('branch') ? BRANCH_ROLE_HINT + (strict ? STRICT_BRANCH_HINT : '') : '';
  return AGENT_ROLE + branchHint + ' ' + persona.brief + envFacts(doc, toolNames) + LIVE_PAGE_HINT + prevReport + localHint + callHint() + memoryLayerBlock();
}

/** Инструмент ask: уточняющий вопрос пользователю с вариантами — ход ждёт ответ. */
const ASK_TOOL_SCHEMA: ToolSchema = {
  name: 'ask',
  description:
    'Спроси пользователя, не угадывая: уточни цель, вкус, формат, важный выбор. Показывает в чате карточку с вариантами и полем своего ответа; ход ждёт ответ и продолжает с ним. ' +
    'Зови, когда без ответа можно сделать не то (несколько равноправных вариантов, факты известны только пользователю). Не спрашивай по мелочам и то, что уже есть в переписке или можно узнать самому (файлы, инструменты, интернет). ' +
    'question — короткий конкретный вопрос; options — 2–5 готовых вариантов (по умолчанию один выбор), multiple:true — можно выбрать несколько; пользователь может вписать и свой ответ.',
  input_schema: {
    type: 'object',
    properties: {
      question: { type: 'string', description: 'Вопрос пользователю: коротко и по делу' },
      options: { type: 'array', items: { type: 'string' }, description: 'Готовые варианты ответа (2–5, необязательно)' },
      multiple: { type: 'boolean', description: 'true — можно выбрать несколько вариантов' }
    },
    required: ['question']
  }
};

/** Инструмент batch: несколько вызовов инструментов за один шаг, ответы — разом. */
const BATCH_TOOL_SCHEMA: ToolSchema = {
  name: 'batch',
  description:
    'Пакет вызовов: выполни несколько инструментов за один шаг и получи все ответы разом. ' +
    'calls — JSON-массив {"tool":"web_search","args":{"query":"…"}}. Читающие идут параллельно, изменяющие — по очереди. ' +
    'computer внутри batch выполняется по очереди (последний снимок экрана вернётся картинкой). ' +
    'Не клади внутрь branch, subagent, replay, take_screenshot и show.',
  input_schema: {
    type: 'object',
    properties: {
      calls: {
        type: 'string',
        description: 'JSON-массив вызовов: [{"tool":"web_search","args":{"query":"…"}},{"tool":"read_page","args":{"url":"…"}}]'
      }
    },
    required: ['calls']
  }
};

/** Инструмент быстрого поиска: мини-агент с батчем запросов и выжимкой; по умолчанию работает в фоне. */
const QUICK_SEARCH_TOOL_SCHEMA: ToolSchema = {
  name: 'quick_search',
  description:
    'Быстрый поиск по системе мини-агентом: дай ему вопрос (question) — он сам распределит 2–6 запросов батчем (интернет, vMemory и прошлые чаты, файлы проекта и компьютера, поиск по приложению, Google/Яндекс) и вернёт выжимку с ответом и источниками. ' +
    'По умолчанию работает в фоне: вызов сразу возвращает id, а готовый результат приходит отдельным сообщением — продолжай работу. ' +
    'wait:true (или action=wait id=…) — дождаться результата сразу; action=status — проверить фоновые поиски. ' +
    'Зови, когда нужно быстро что-то выяснить или найти, не тратя свои шаги: несколько разных вопросов можно запустить сразу.',
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', description: 'start (по умолчанию) | wait | status' },
      question: { type: 'string', description: 'Что нужно найти или выяснить (полный вопрос с деталями)' },
      queries: { type: 'array', items: { type: 'string' }, description: 'Готовые поисковые запросы (необязательно; мини-агент составит сам)' },
      sources: { type: 'string', description: 'Где искать: all | web | memory | project | files | app | integrations' },
      wait: { type: 'boolean', description: 'true — дождаться результата сразу (по умолчанию фон)' },
      id: { type: 'string', description: 'id фонового поиска (action=wait или status)' },
      limit: { type: 'number', description: 'Сколько результатов/источников учитывать (необязательно)' }
    },
    required: []
  }
};

/** Инструмент консольного мини-агента: батч команд и выжимка вывода; по умолчанию в фоне. */
const QUICK_CONSOLE_TOOL_SCHEMA: ToolSchema = {
  name: 'quick_console',
  description:
    'Консольный мини-агент: дай ему задачу (task) — он сам выполнит нужные команды батчем (computer exec/batch, dev exec/search, sandbox) и вернёт выжимку: что выяснил, ключевые строки вывода, ошибки и что делать дальше. ' +
    'По умолчанию работает в фоне: вызов сразу возвращает id, а готовый результат приходит отдельным сообщением — продолжай работу. ' +
    'wait:true (или action=wait id=…) — дождаться сразу; action=status — проверить фоновые задачи. ' +
    'Зови для диагностики и рутины в консоли (посмотреть порты/процессы/диски/версии, найти файлы, прогнать тесты, проверить git), чтобы не тратить свои шаги.',
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', description: 'start (по умолчанию) | wait | status' },
      task: { type: 'string', description: 'Что сделать или проверить в консоли (полная задача с путями/условиями)' },
      commands: { type: 'array', items: { type: 'string' }, description: 'Готовые команды (необязательно; мини-агент составит сам)' },
      wait: { type: 'boolean', description: 'true — дождаться результата сразу (по умолчанию фон)' },
      id: { type: 'string', description: 'id фоновой задачи (action=wait или status)' },
      limit: { type: 'number', description: 'Сколько результатов учитывать (необязательно)' }
    },
    required: []
  }
};

const QUICK_MINI_TOOLS = new Set([
  'web_search', 'read_page', 'weather', 'vmemory', 'search', 'projectmap', 'project', 'dev', 'computer', 'github', 'google', 'yandex', 'drive'
]);
const QUICK_CONSOLE_TOOLS = new Set(['computer', 'dev', 'sandbox', 'projectmap', 'project']);

const QUICK_SEARCH_SYSTEM =
  'Ты — быстрый поисковый мини-агент Project Tor. Ты получаешь вопрос от основного агента и должен за 1–3 шага найти ответ и вернуть короткую выжимку. ' +
  'Инструменты: web_search (интернет; queries:[…] — до 8 запросов одним вызовом параллельно), read_page (url или urls:[…] — до 5 страниц), weather; ' +
  'vmemory (action=brief query=<тема> или search: прошлые чаты, знания, заметки, мануалы, проекты); search (скиллы, плагины, знания, библиотека, проекты); ' +
  'projectmap (action=search — поиск файлов проекта и вне проекта) и dev (search/read/map — файлы и код проекта); ' +
  'computer (exec — только читающие команды для поиска файлов на компьютере: PowerShell Get-ChildItem/where.exe/findstr; iso_browser — фоновый браузер; ничего не менять и не кликать); ' +
  'github (action=search kind=code/repos/issues/commits + query — поиск по GitHub, action=read/tree/files — чтение файлов репозитория, action=repo/issues/pr/commits — сведения); ' +
  'google (action=search — Google Поиск; другие действия только если вопрос именно про Gmail/Drive/Search Console/Analytics), yandex (action=search — Яндекс Поиск; другие действия если вопрос про Почту/Диск/Вебмастер/Метрику), drive. ' +
  'Работай батчем: сразу составь 2–6 конкретных запросов (русских и английских, разные формулировки) и отправь их одним шагом — web_search с queries:[…], vmemory с queries:[…], projectmap search — можно несколькими вызовами в одном шаге. ' +
  'Затем дочитай 1–3 самых полезных источника (read_page urls:[…]) и сразу отвечай. Ничего не создавай и не меняй, не публикуй, не задавай вопросов пользователю. ' +
  'Финальный ответ — обычным текстом без вызовов инструментов, по-русски, до ~1200 знаков: ' +
  'ОТВЕТ: 2–5 строк по существу; ФАКТЫ: пункты с числами, путями и id; ИСТОЧНИКИ: ссылки/файлы/id; ПРОБЕЛЫ: чего не хватило (если есть).';

const QUICK_CONSOLE_SYSTEM =
  'Ты — быстрый консольный мини-агент Project Tor. Ты получаешь задачу от основного агента и выполняешь её командами, возвращая короткую выжимку. ' +
  'Инструменты: computer (action=exec — команда оболочки Windows; action=batch — несколько шагов подряд: steps:[{action:"exec",cmd:"…"},…]; iso_windows/iso_tree — окна; launch — открыть программу), ' +
  'dev (exec — терминал в папке проекта, search/read/files/map/lint/git status — файлы и код проекта), sandbox (exec — изолированная песочница, если нужна отдельная среда), projectmap (поиск файлов), project. ' +
  'Работай батчем: независимые команды объединяй в один шаг (несколько вызовов в одном ответе или computer action=batch со steps). Сначала осматривайся (whoami, dir, Get-ChildItem, tasklist, systeminfo, ipconfig, node -v, git status), затем уточняй. ' +
  'Если задача не про изменение — выполняй только читающие/диагностические команды; ничего не удаляй и не меняй без явной просьбы. Не задавай вопросов пользователю. ' +
  'Финальный ответ — обычным текстом без вызовов инструментов, по-русски, до ~1200 знаков: ' +
  'ОТВЕТ/ЧТО СДЕЛАНО: 2–5 строк; ВЫВОДЫ: ключевые строки вывода, числа, пути; ОШИБКИ: если есть; ДАЛЬШЕ: что сделать или какая команда следующая.';

function clipQuick(s: string, n: number): string {
  const t = String(s ?? '').trim();
  return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t;
}

function quickJobReport(job: QuickJob): string {
  const kindLabel = job.kind === 'console' ? 'Консольный мини-агент' : 'Быстрый поиск';
  const head = kindLabel + ' ' + job.id + (job.label ? ' (' + job.label + ')' : '') + ' — «' + clipQuick(job.question, 160) + '»';
  if (job.status === 'running') {
    return head + ': ещё работаем. Продолжай работу; если результат нужен сейчас — ' + (job.kind === 'console' ? 'quick_console' : 'quick_search') + ' action=wait id="' + job.id + '".';
  }
  if (job.status === 'error') return head + ': ошибка — ' + (job.error || 'неизвестно');
  const secs = Math.max(0, Math.round(((job.endedAt || Date.now()) - job.startedAt) / 1000));
  return head + ' (готово за ' + secs + ' с):\n' + job.result;
}

function startMiniJob(
  kind: 'search' | 'console',
  question: string,
  prompt: string,
  system: string,
  tools: Set<string>,
  maxSteps: number,
  qc: Pick<AgentRunOptions, 'model' | 'signal' | 'quickHub' | 'reasoning' | 'windowTokens'>
): QuickJob {
  if (!qc.quickHub) qc.quickHub = createQuickHub();
  const hub = qc.quickHub;
  const id = (kind === 'console' ? 'qc-' : 'qs-') + ++hub.seq;
  const job: QuickJob = {
    id,
    kind,
    question,
    status: 'running',
    result: '',
    startedAt: Date.now(),
    delivered: false
  };
  hub.jobs.set(id, job);
  job.promise = (async () => {
    try {
      const miniSchemas = agentToolSchemas(false, false).filter((s) => tools.has(fitToolName(s)));
      const res = await runAgent({
        messages: [{ role: 'user', content: prompt }] as AgentMessage[],
        model: qc.model,
        doc: { version: 1, size: { w: 1200, h: 800 }, background: '#FFFFFF', nodes: [] },
        personas: [{ name: kind === 'console' ? 'Консольный мини-агент' : 'Быстрый поиск', brief: '' }],
        multitask: false,
        branching: 'off',
        reasoning: 'minimal',
        maxSteps,
        windowTokens: 30000,
        finalSummary: true,
        noChitChat: true,
        systemOverride: system,
        schemasOverride: miniSchemas,
        signal: qc.signal,
        quickHub: createQuickHub(),
        onTool: undefined,
        onShow: undefined,
        onNotify: undefined,
        onBranch: undefined,
        onCheckpoint: undefined,
        onNotice: undefined,
        onDelta: undefined,
        onReasoning: undefined
      });
      const text = res.agents
        .map((a) => (a.text || '').trim())
        .filter(Boolean)
        .join('\n\n')
        .trim();
      const steps = res.agents.flatMap((a) => a.steps);
      job.result = clipQuick(text || (steps.length ? 'Итог не написан, шаги:\n' + stepsDigest(steps, 3000) : 'Ничего не получилось.'), 4500);
      job.status = 'done';
    } catch (err) {
      job.error = String((err as Error)?.message || err || 'ошибка');
      job.status = 'error';
    } finally {
      job.endedAt = Date.now();
      maybeDeliverQuick(hub, job);
    }
  })();
  return job;
}

function startQuickJob(
  question: string,
  queries: string[],
  sources: string,
  qc: Pick<AgentRunOptions, 'model' | 'signal' | 'quickHub' | 'reasoning' | 'windowTokens'>
): QuickJob {
  const prompt =
    'Вопрос основного агента: ' + question +
    (queries.length ? '\n\nГотовые запросы для поиска: ' + queries.join('; ') : '') +
    (sources ? '\n\nГде искать (подсказка): ' + sources : '') +
    '\n\nСобери ответ за 1–3 шага: батч запросов → при необходимости дочитай источники → выдай выжимку.';
  return startMiniJob('search', question, prompt, QUICK_SEARCH_SYSTEM, QUICK_MINI_TOOLS, 4, qc);
}

function startConsoleJob(
  task: string,
  commands: string[],
  qc: Pick<AgentRunOptions, 'model' | 'signal' | 'quickHub' | 'reasoning' | 'windowTokens'>
): QuickJob {
  const prompt =
    'Задача основного агента: ' + task +
    (commands.length ? '\n\nГотовые команды: ' + commands.join(' ; ') : '') +
    '\n\nВыполни за 1–3 шага (команды объединяй батчем) и верни выжимку: ОТВЕТ/ЧТО СДЕЛАНО, ВЫВОДЫ, ОШИБКИ, ДАЛЬШЕ.';
  return startMiniJob('console', task, prompt, QUICK_CONSOLE_SYSTEM, QUICK_CONSOLE_TOOLS, 5, qc);
}

async function waitQuickJob(job: QuickJob, timeoutMs = 110000): Promise<QuickJob> {
  if (job.status === 'running' && job.promise) {
    await Promise.race([job.promise, new Promise((res) => setTimeout(res, timeoutMs))]);
  }
  return job;
}

/** Собрать готовые результаты фоновых мини-агентов и пометить их доставленными. */
function takeQuickResults(opts: AgentRunOptions): string[] {
  const hub = opts.quickHub;
  if (!hub) return [];
  const out: string[] = [];
  for (const job of hub.jobs.values()) {
    if (job.status !== 'running' && !job.delivered) {
      job.delivered = true;
      out.push('⚡ ' + quickJobReport(job) + '\nПродолжай работу с учётом результата.');
    }
  }
  return out;
}

/** Перед финальным ответом: если есть фоновые задачи мини-агентов — дождаться и отдать их результат агенту. */
async function quickWaitAtFinish(opts: AgentRunOptions): Promise<string[]> {
  const hub = opts.quickHub;
  if (!hub || !hub.jobs.size) return [];
  const running = [...hub.jobs.values()].filter((j) => j.status === 'running' && !j.delivered);
  // Ждём недолго: если мини-агент не успел, ход отвечает, а готовый результат
  // придёт отдельным сообщением в чат (closeQuickHub → onQuickResult).
  if (running.length) await Promise.all(running.map((j) => waitQuickJob(j, 45000)));
  return takeQuickResults(opts);
}

/** Общий обработчик фоновых мини-агентов (поиск и консоль). */
async function runMiniJobTool(
  kind: 'search' | 'console',
  input: Record<string, unknown>,
  qc: Pick<AgentRunOptions, 'model' | 'signal' | 'quickHub' | 'reasoning' | 'windowTokens'>
): Promise<string> {
  if (!qc.quickHub) qc.quickHub = createQuickHub();
  const hub = qc.quickHub;
  const action = String(input?.action ?? '').trim().toLowerCase();
  const wantWait = input?.wait === true || input?.wait === 1 || input?.background === false;
  const toolName = kind === 'console' ? 'quick_console' : 'quick_search';
  const kindLabel = kind === 'console' ? 'Консольный мини-агент' : 'Быстрый поиск';
  const taskField = kind === 'console' ? 'task' : 'question';
  const task = String(input?.task ?? input?.question ?? input?.query ?? input?.goal ?? '').trim();
  const listRaw = Array.isArray(input?.queries)
    ? (input.queries as unknown[])
    : Array.isArray(input?.commands)
      ? (input.commands as unknown[])
      : Array.isArray(input?.steps)
        ? (input.steps as unknown[])
        : [];
  const list = listRaw.map((x) => String(x ?? '').trim()).filter(Boolean);
  const sources = String(input?.sources ?? '').trim();
  const label = String(input?.label ?? '').trim();

  if (action === 'status' || action === 'list') {
    const listJobs = [...hub.jobs.values()].filter((j) => (j.kind || 'search') === kind);
    if (!listJobs.length) return 'Фоновых задач ' + toolName + ' нет. Запуск: ' + toolName + ' ' + taskField + '="…".';
    const id = String(input?.id ?? '').trim();
    if (id) {
      const job = hub.jobs.get(id);
      return job ? quickJobReport(job) : 'Задача ' + id + ' не найдена.';
    }
    return (
      'Фоновые задачи (' + listJobs.length + '):\n' +
      listJobs.map((j) => '• ' + j.id + ' · ' + (j.status === 'running' ? 'идёт' : j.status === 'done' ? 'готово' : 'ошибка') + ' — «' + clipQuick(j.question, 100) + '»').join('\n')
    );
  }

  if (action === 'wait') {
    const id = String(input?.id ?? '').trim();
    let job = id ? hub.jobs.get(id) : undefined;
    if (!job) {
      if (task) {
        job = kind === 'console' ? startConsoleJob(task, list, qc) : startQuickJob(task, list, sources, qc);
        if (label) job.label = label;
      } else if (!id) {
        const pending = [...hub.jobs.values()].filter((j) => (j.kind || 'search') === kind && !j.delivered);
        const latest = pending.sort((a, b) => b.startedAt - a.startedAt)[0];
        if (latest) job = latest;
      }
    }
    if (!job) return 'Нет такой фоновой задачи. Запуск: ' + toolName + ' ' + taskField + '="…".';
    await waitQuickJob(job);
    if (job.status !== 'running') job.delivered = true;
    return quickJobReport(job);
  }

  if (!task) return 'Напиши ' + taskField + ' — что нужно ' + (kind === 'console' ? 'сделать или проверить в консоли' : 'найти или выяснить') + ' (или action=status / action=wait id="…").';
  const job = kind === 'console' ? startConsoleJob(task, list, qc) : startQuickJob(task, list, sources, qc);
  if (label) job.label = label;
  if (wantWait || action === 'run' || action === 'ask' || action === 'sync') {
    await waitQuickJob(job);
    if (job.status !== 'running') job.delivered = true;
    return quickJobReport(job);
  }
  return (
    '⚡ ' + kindLabel + ' ' + job.id + ' запущен: «' + clipQuick(task, 140) + '». ' +
    'Работай дальше — готовый результат придёт отдельным сообщением. ' +
    'Если это твоя единственная задача или результат нужен сейчас: ' + toolName + ' action=wait id="' + job.id + '".'
  );
}

/** Обработчик инструмента quick_search. */
export async function runQuickSearchTool(
  input: Record<string, unknown>,
  qc: Pick<AgentRunOptions, 'model' | 'signal' | 'quickHub' | 'reasoning' | 'windowTokens'>
): Promise<string> {
  return runMiniJobTool('search', input, qc);
}

/** Обработчик инструмента quick_console. */
export async function runQuickConsoleTool(
  input: Record<string, unknown>,
  qc: Pick<AgentRunOptions, 'model' | 'signal' | 'quickHub' | 'reasoning' | 'windowTokens'>
): Promise<string> {
  return runMiniJobTool('console', input, qc);
}

/** Инструмент ветки контекста: отдельная короткая сессия с брифом вместо копии переписки. */
/** Инструмент ветки контекста: отдельная короткая сессия с брифом вместо копии переписки. */
const BRANCH_TOOL_SCHEMA: ToolSchema = {
  name: 'branch',
  description:
    'Ветка контекста: отдельная короткая сессия с твоим промптом, инструментами и брифом (без копии переписки), возвращает только итог — твой контекст не растёт. ' +
    'goal пиши самодостаточно: что сделать, где смотреть и что вернуть. ' +
    'Несколько мелких вопросов собери одной веткой (mode=research, общий итог) — дешевле, чем по ветке на вопрос. ' +
    'Веер из нескольких branch в одном шаге (параллельно) — только для крупных независимых подзадач; важный факт перепроверяй веткой с role «скептик».',
  input_schema: {
    type: 'object',
    properties: {
      goal: { type: 'string', description: 'Задача ветке: что сделать, с какими фактами и что вернуть.' },
      label: { type: 'string', description: 'Короткое имя ветки (2–4 слова) для пользователя и учёта токенов.' },
      mode: { type: 'string', enum: ['general', 'research'], description: 'research — только чтение и сбор фактов, ничего не менять.' },
      expects: { type: 'string', description: 'Что вернуть в итоге: пункты, поля, формат.' },
      scope: { type: 'string', description: 'Файлы, папки или листы, с которыми можно работать; их изменения вернутся патчем.' },
      role: { type: 'string', description: 'Кем быть в ветке: инженер, критик, исследователь…' }
    },
    required: ['goal']
  }
};

/** Инструмент запуска сабагента: он получает контекст основного агента и своё окно 200k. */
const SUBAGENT_TOOL_SCHEMA: ToolSchema = {
  name: 'subagent',
  description:
    'Запустить сабагента: он получит твой контекст и задачу, поработает в отдельном окне 200k и вернёт отчёт. ' +
    'Бери, когда задача крупная и отдельная (изучить, написать, проверить) — свой контекст не засоряется.',
  input_schema: {
    type: 'object',
    properties: {
      task: { type: 'string', description: 'Задача сабагенту: что сделать и что вернуть в отчёте.' },
      role: { type: 'string', description: 'Кем быть: дизайнер, копирайтер, инженер, критик.' }
    },
    required: ['task']
  }
};

/** Добавляет каждому инструменту поле label — метку шага для журнала vMemory. */
function withStepLabel<T>(schema: T): T {
  const s = schema as { input_schema?: { properties?: Record<string, unknown>; [k: string]: unknown } };
  const props = s?.input_schema?.properties;
  if (!props || props.label) return schema;
  return {
    ...(schema as object),
    input_schema: {
      ...(s.input_schema as object),
      properties: {
        ...props,
        label: { type: 'string', description: 'Метка действия для памяти: 3–8 слов, что делаем этим вызовом' }
      }
    }
  } as T;
}

/** Сжатие схемы интеграции с сохранением полного списка action (иначе модель не знает возможностей). */
function compactIntegrationSchema(schema: ToolSchema, descLimit: number, propLimit: number): ToolSchema {
  const c = compactSchema(schema, descLimit, propLimit);
  const orig = (schema.input_schema as { properties?: Record<string, { description?: string }> } | undefined)?.properties?.action
    ?.description;
  const props = (c.input_schema as { properties?: Record<string, { description?: string }> } | undefined)?.properties;
  if (orig && props?.action) props.action.description = String(orig).slice(0, 900);
  return c;
}

/** Все схемы инструментов агента (до отбора под задачу). */
function agentToolSchemas(includeSubagent = true, includeBranch = true) {
  const all = [
    ...toolSchemasCompact(160, 36),
    ...customSchemas().map((s) => compactSchema(s, 160, 36)),
    compactSchema(LIVE_TOOL_SCHEMA, 160, 36),
    compactSchema(KIT_TOOL_SCHEMA, 200, 26),
    compactIntegrationSchema(DEV_TOOL_SCHEMA, 900, 160),
    compactSchema(COMPUTER_TOOL_SCHEMA, 760, 46),
    compactSchema(REPLAY_TOOL_SCHEMA, 460, 46),
    compactIntegrationSchema(HOSTING_TOOL_SCHEMA, 600, 46),
    compactIntegrationSchema(TELEGRAM_TOOL_SCHEMA, 600, 46),
    compactSchema(BUG_TOOL_SCHEMA, 460, 40),
    compactSchema(VMEMORY_TOOL_SCHEMA, 460, 46),
    compactSchema(PROJECTMAP_TOOL_SCHEMA, 460, 46),
    compactIntegrationSchema(INSTAGRAM_TOOL_SCHEMA, 600, 46),
    compactIntegrationSchema(DRIVE_TOOL_SCHEMA, 600, 46),
    compactIntegrationSchema(GITHUB_TOOL_SCHEMA, 900, 90),
    compactIntegrationSchema(GOOGLE_TOOL_SCHEMA, 760, 46),
    compactIntegrationSchema(YANDEX_TOOL_SCHEMA, 760, 46),
    compactIntegrationSchema(VK_TOOL_SCHEMA, 460, 40),
    compactIntegrationSchema(TIKTOK_TOOL_SCHEMA, 420, 40),
    compactSchema(SANDBOX_TOOL_SCHEMA, 460, 46),
    compactSchema(PLANNER_TOOL_SCHEMA, 460, 46),
    compactSchema(SCHEDULE_TOOL_SCHEMA, 460, 46),
    compactSchema(TASKS_TOOL_SCHEMA, 460, 46),
    compactSchema(WEB_SEARCH_TOOL_SCHEMA, 300, 44),
    compactSchema(WEATHER_TOOL_SCHEMA, 200, 36),
    ...(includeBranch ? [compactSchema(BRANCH_TOOL_SCHEMA, 460, 46)] : []),
    compactSchema(WORKER_TOOL_SCHEMA, 300, 44),
    compactSchema(ASK_TOOL_SCHEMA, 460, 46),
    compactSchema(BATCH_TOOL_SCHEMA, 420, 40),
    compactIntegrationSchema(QUICK_SEARCH_TOOL_SCHEMA, 900, 90),
    compactIntegrationSchema(QUICK_CONSOLE_TOOL_SCHEMA, 900, 90),
    ...(includeSubagent ? [compactSchema(SUBAGENT_TOOL_SCHEMA, 200, 56)] : [])
  ];
  return all.map((s) => withStepLabel(s));
}

/**
 * Инструменты, которые у агента есть всегда. Остальные схемы подбираются под задачу:
 * полный список из 80+ инструментов занимает ~14 тыс. токенов на каждом шаге.
 */
/**
 * Провайдеры, у которых Anthropic-совместимый эндпоинт не отдаёт вызовы инструментов:
 * для них сразу берём нативный эндпоинт с function calling (MiniMax).
 */
const MINIMAX_NATIVE_TOOLS = new Set<string>();

const AGENT_CORE_TOOLS = [
  'code', 'part', 'html', 'css', 'add_image', 'replace_image', 'notify', 'bugreport', 'vmemory', 'projectmap',
  'read_canvas', 'view_canvas', 'render_preview', 'inspect_layout', 'take_screenshot', 'branch', 'subagent', 'worker', 'batch', 'ask', 'quick_search', 'quick_console'
];

/**
 * Инструменты блоков и кита: нужны только на листе блоков. На кодовом листе
 * они всё равно откажут, поэтому в запрос не попадают — агент не тратит шаги.
 */
const AGENT_BLOCK_TOOLS = new Set([
  'add_frame', 'add_text', 'add_rect', 'update_node', 'delete_node', 'apply_ops', 'set_layout', 'kit', 'photo',
  'read_canvas', 'list_nodes', 'get_node', 'view_node', 'inspect_node'
]);

/** Сколько токенов могут занимать схемы инструментов в запросе (ядро + нужные под задачу). */
const AGENT_TOOLS_BUDGET = 3400;

/**
 * Какие ещё инструменты подключать к запросу по словам задачи: остальные
 * (не из ядра) не уходят в запрос, пока о них не попросят делом.
 */
const AGENT_TOOL_HINTS: [RegExp, string[]][] = [
  [/блок|кит|kit|компонент|фрейм|секци|лендинг|подвал|баннер|карточк|галере|отзыв|тариф|меню|навбар|форм|график|таблиц|видео|3d|ar\b|шейдер|прокрутк|hero|navbar|footer|шапк|хедер|кнопк|попап|модал|слайдер|карусел|аккордеон|щит/i, ['kit', 'add_frame', 'add_text', 'add_rect', 'update_node', 'delete_node', 'apply_ops', 'set_layout']],
  [/жив(ая|ую|ый|ое|ые|ой)|страниц|сайт|демо|прототип|мини-?прилож|калькулятор|игр|html/i, ['live']],
  [/\bdev\b|файл|репозитор|сервер|тест|\bgit\b|сборк|запуст|деплой|npm|терминал|разработк|рефактор|типизац|\btsc\b|\blint\b|форматир|зависимост|package\.json/i, ['dev']],
  [/карт[аеыу]?\s*проект|карта файл|роудмап|roadmap|структур[аы]? проект|однострочн|что за файл|опиши файл|projectmap/i, ['projectmap']],
  [/скриншот|снимок экрана|экран|клик|мышк|мышь|блокнот|калькулятор|проводник|рабочий стол|курсор/i, ['computer']],
  [/открой|открыть|запусти|запустить|включи|приложени|программу|ярлык|exe\b|браузер|ютуб|youtube|телеграм/i, ['computer']],
  [/репл|сценар|макрос|однотипн|повторя|каждый (день|раз|утро|вечер)|автоматиз|запомни как/i, ['replay', 'computer']],
  [/github|гитхаб|репозитор|\bissues?\b|\bpr\b|пулл|pull request|коммит|\bstars?\b|форк|мерж|git push|workflow|actions\b|релиз|release|ветк|branch/i, ['github', 'computer', 'dev', 'sandbox']],
  [/хостинг|\bssh\b|sftp|ispmanager|хостера?|днс|\bdns\b|поддомен|выложи|залей|опубликуй|vps|облачн\w* сервер|файл\w* на сервер|сайт на хостинг|cloudflare|клаудфлейр|оранжев\w* облак|очист\w* кэш|кэш cloudflare/i, ['hosting']],
  [/телеграм|\btelegram\b|\bтг\b|в телегу|позвони|позвонить|звонок|набери|непрочитанн|перешл[иё]|сообщени\w* в чат|botfather|ботфатер|(?:^|[^а-яёa-z])бот(?:[а-яёa-z]*)(?![а-яёa-z])|send_photo|send_file|отправ\w*\s+(?:фото|картинк|скриншот|снимок|файл|вложени)|(?:фото|картинк|скриншот|файл)\w*\s+в\s+(?:чат|телеграм|тг)/i, ['telegram']],
  [/инстаграм|\bинст[аеуы]\b|\binsta\b|instagram|\bинсту\b|\bрилс|\breels?\b|карусел|подписчик\w* в инсте/i, ['instagram']],
  [/облачн\w* диск|яндекс[ .-]?диск|yandex\s*disk|google\s*drive|гугл\w*[- ]?диск|dropbox|дропбокс|onedrive|webdav|nextcloud|некстклауд|файл\w* на диск|загрузи\w* на диск|скачай\w* с диск|папк\w* на диск/i, ['drive']],
  [/gmail|гугл|google|search console|вебмастер|webmaster|analytics|google analytics|ga4|pagespeed|page speed|speed insights|почт[ауы]?\b|письмо|письм[ао]|входящ|непрочитанн|отправ\w* письм|загугл|google drive|гугл\w*[- ]?диск/i, ['google']],
  [/яндекс|yandex|вебмастер|webmaster|метрик|metrika|counter|счётчик|sqi|икс\b|yandex search|яндекс\s*диск|yandex\s*disk|входящ|непрочитанн|отправ\w* письм/i, ['yandex']],
  [/песочниц|\bsandbox\b|изолирован|прогнать код|запусти скрипт|проверь код|посчитай|скрипт|node\b|python\b/i, ['sandbox']],
  [/календар|\bplanner\b|список дел|дела на|добавь дело|задач[аи] на|событи|встреч|напомин|\bschedule\b|расписан|отложенн|каждый день|регулярн/i, ['planner', 'schedule']],
  [/таскменеджер|таск-?менеджер|план[ауеы]?\b|задач|шаг[ио]?\b|прогресс|чек-?лист|чеклист|выполнен|сделано|\btasks?\b/i, ['tasks']],
  [/seo|метатег|ключев|поисков|индексац|выдач|позици|search console|gsc|аналитик|pagespeed|скорост[ьи] сайт/i, ['seo', 'google', 'yandex']],
  [/покажи|показать|скриншот|экспорт|отч[её]т|страниц|html|в окн|окне/i, ['show']],
  [/найди|поиск|истори|проект|открой/i, ['search', 'project', 'list_sheets', 'switch_sheet']],
  [/интернет|новост|погод|курс|валют|что такое|кто такой|кто такая|сколько стоит|стать[яи]|википед|справк|событ|факт|поищи|загугл/i, ['web_search', 'read_page', 'weather']],
  [/лист|страниц/i, ['list_sheets', 'switch_sheet']],
  [/заметк|запомни/i, ['vmemory']],
  [/vmemory|виртуальн\w* памят|вспомни|напомни|что (мы|я|ты) (обсуждал|говорил|просил|делал|запускал)|прошл\w* (разговор|чат|переписк|сесси)|раньше (говорил|обсуждал|просил)|из истории|в истории|по памяти|что было в приложении|журнал|шаги|история действий/i, ['vmemory']],
  [/слой|узел|элемент|доск|дерев/i, ['read_canvas', 'list_nodes', 'get_node', 'view_canvas', 'update_node', 'delete_node', 'apply_ops']],
  [/удал|измен|подвин|передвин|раскладк|леяут|[фигур]|прямоугольник|стрелк|связ/i, ['add_frame', 'add_text', 'add_rect', 'update_node', 'delete_node', 'apply_ops', 'set_layout']],
  [/картинк|изображен|нарисуй|нарисовать|сгенерир|иллюстрац|обложк|flux/i, ['add_image', 'replace_image']],
  [/фото|ретуш|фильтр|цветокор|удали фон/i, ['photo']],
  [/плагин|скилл|агент|знани|форум|запомни/i, ['plugin', 'skill', 'knowledge', 'forum', 'use_skill']]
];

/** Ядро инструментов + подобранные под задачу (по словам и подсказкам) в пределах бюджета. */
function pickAgentSchemas<T extends FitToolLike>(
  all: T[],
  query: string,
  withBlocks = true
): T[] {
  const core = new Set(AGENT_CORE_TOOLS);
  const usable = withBlocks ? all : all.filter((s) => !AGENT_BLOCK_TOOLS.has(fitToolName(s)));
  const names = new Set(usable.map((s) => fitToolName(s)));
  const must = new Set<string>();
  for (const n of core) if (names.has(n)) must.add(n);
  // Голосовой звонок: терминал и управление компьютером доступны всегда, без особых слов.
  if (voiceCallActive) {
    if (names.has('computer')) must.add('computer');
    if (names.has('dev')) must.add('dev');
  }
  for (const [re, list] of AGENT_TOOL_HINTS) {
    if (!re.test(query)) continue;
    for (const n of list) if (names.has(n)) must.add(n);
  }
  const essential = usable.filter((s) => must.has(fitToolName(s)));
  const rest = usable.filter((s) => !must.has(fitToolName(s)));
  const budget = Math.max(0, AGENT_TOOLS_BUDGET - estimateToolsTokens(essential));
  // Добор до бюджета — по порядку схем, без опоры на слова запроса: иначе новая фраза
  // пользователя меняла бы набор инструментов, а с ним и весь кэшируемый префикс запроса.
  const picked = budget > 0 ? pickTools(rest, { query: '', budgetTokens: budget, essential: [], recent: [], onlyMatched: false }) : [];
  const chosen = new Set<T>([...essential, ...picked]);
  return usable.filter((s) => chosen.has(s));
}

/** Сколько узлов на активном листе (дерево блоков). */
function countDocNodes(doc: Document): number {
  let n = 0;
  const walk = (arr: SceneNode[] | undefined): void => {
    for (const x of arr ?? []) {
      n++;
      const kids = (x as { children?: SceneNode[] }).children;
      if (Array.isArray(kids)) walk(kids);
    }
  };
  walk(doc?.nodes);
  return n;
}

/**
 * Нужны ли блочные инструменты. По умолчанию макет — код листа, поэтому на кодовом
 * и пустом листе блоки скрыты; они возвращаются, если на листе уже есть блоки
 * или пользователь прямо просит блоки/кит.
 */
function wantsBlockTools(doc: Document, query: string): boolean {
  const wantsKit = /кит\b|kit\b|компонент|фрейм|add_frame|apply_ops/i.test(query);
  // На кодовом листе блоки подключаем только по явной просьбе работать блоками:
  // слово «блок» в обычной правке («в блоке галереи…») не повод показывать read_canvas.
  if (isCodeSheet(doc)) return wantsKit || /блоками|на блок|режим блок|code clear|выйти из кода|без кода/i.test(query);
  return wantsKit || /блок/i.test(query) || countDocNodes(doc) > 0;
}

/**
 * Один агент работает с доской через инструменты: читает результат вызова,
 * применяет его к документу и продолжает — пока не закончит.
 */
async function runOne(
  persona: Persona,
  opts: AgentRunOptions,
  startDoc: Document,
  maxSteps: number,
  prev: { name: string; text: string; steps: number }[],
  board?: SwarmBoard
): Promise<{ name: string; text: string; steps: AgentStep[]; doc: Document }> {
  const steps: AgentStep[] = [];
  let doc = startDoc;
  let text = '';
  let lastRaw = '';
  let lastSignature = '';
  let repeatCount = 0;
  // Локальная модель: окно знаем с сервера — под него ужимаем контекст доски и историю.
  const win = isLocalModel(opts.model) ? await localContextWindow(opts.model) : 0;
  const nodesCap = win ? ctxNodesCap(win) : 160;
  // если движок всё же не принял запрос (окно меньше, чем мы думали) — ужимаем и повторяем
  let packCtx = win;
  const taskQuery = historyQueryOf(opts.messages);

  const prevReport = prev.length
    ? '\n\nУже сделали другие агенты:\n' +
      prev
        .map((p) => '- ' + p.name + ': ' + (p.text ? p.text.slice(0, 300) : 'выполнил ' + p.steps + ' правок'))
        .join('\n')
    : '';

  const localHint = isLocalModel(opts.model)
    ? '\nВызов инструмента (JSON): {"tool":"имя","args":{...}} — можно блоком tool.'
    : '';
  const windowTokens = opts.windowTokens ?? CONTEXT_WINDOW_TOKENS;
  const strict = strictBranching(opts.branching, opts.model, opts.forkDepth ?? 0);
  const pickedSchemas =
    opts.schemasOverride ??
    pickAgentSchemas(
      agentToolSchemas(!opts.isSubagent && opts.multitask !== false, opts.branching !== 'off'),
      taskQuery,
      wantsBlockTools(doc, taskQuery)
    );
  const runSchemas = withoutDirectResearch(pickedSchemas, strict);
  const toolNames = runSchemas.map((s) => fitToolName(s));
  // Система одна на весь чат и на все шаги запуска: префикс запроса кэшируется провайдером.
  const systemText = opts.systemOverride ?? systemPromptFor(persona, startDoc, toolNames, prevReport, localHint, strict);
  const convo: { role: string; content: string }[] = [
    { role: 'system', content: systemText },
    ...opts.messages.map((m) => ({ role: m.role, content: plainContent(m.content) }))
  ];
  const runBranch = opts.branching === 'off' ? undefined : makeBranchRunner(persona, opts, startDoc, () => doc, pickedSchemas, maxSteps, board);
  const runWorker = opts.runWorker ?? makeWorkerRunner(persona, opts, () => doc, board);
  if (!opts.quickHub) opts.quickHub = createQuickHub();
  const loopOpts: AgentRunOptions = { ...opts, runBranch, runWorker };

  for (let step = 0; step < maxSteps; step++) {
    if (opts.shouldStop?.()) break;
    await opts.waitResume?.();
    if (opts.shouldStop?.()) break;
    if (board) doc = board.read();
    // Пользователь написал, пока агент работал: его реплики встают в переписку до следующего шага.
    for (const t of opts.takeUserMessages?.() ?? []) convo.push({ role: 'user', content: t });
    // Готовые фоновые быстрые поиски приходят отдельным сообщением — агент продолжает работу.
    for (const q of takeQuickResults(opts)) convo.push({ role: 'user', content: q });
    // Окно контекста: приблизились к пределу — старая половина переписки отбрасывается.
    const fit = fitContextWindow(convo.slice(1), { system: String(convo[0]?.content ?? ''), maxTokens: windowTokens });
    if (fit.trimmed) {
      convo.splice(1, convo.length - 1, ...fit.messages);
      opts.onNotice?.(
        persona.name,
        'Окно контекста ' + Math.round(windowTokens / 1000) + 'k: убрана старая половина переписки (' + fit.dropped + ' сообщ.), окно сдвинуто.'
      );
    }
    if (win) {
      // История длиннее окна — сжимаем её в сводку и подрезаем хвосты.
      const packed = await packContext({
        ctx: packCtx,
        messages: convo,
        tools: [],
        query: taskQuery,
        model: opts.model,
        signal: opts.signal,
        onNotice: opts.onNotice ? (t) => opts.onNotice!(persona.name, t) : undefined
      });
      if (packed.changed) {
        const flat = packed.messages.map((m) => ({
          role: m.role,
          content: typeof m.content === 'string' ? m.content : plainContent(m.content as UserPart[])
        }));
        convo.splice(0, convo.length, ...flat);
      }
    }
    // Шаблоны слабых моделей требуют ровно одно системное сообщение в начале.
    if (isLocalModel(opts.model)) convo.splice(0, convo.length, ...normalizeLocalMessages(convo));
    let raw = '';
    let thinking = '';
    try {
      raw = await callModel(
        convo,
        opts.model,
        (d) => opts.onDelta?.(persona.name, d),
        (r) => {
          thinking += r;
          opts.onReasoning?.(persona.name, r);
        },
        opts.reasoning,
        opts.signal,
        persona.name,
        opts.sessionId
      );
    } catch (err) {
      if (opts.shouldStop?.() || opts.signal?.aborted) break;
      captureAgentError({
        source: isLocalModel(opts.model) ? 'local' : 'model',
        model: opts.model,
        message: String((err as Error)?.message ?? err ?? 'Модель не ответила')
      });
      if (isLocalModel(opts.model) && packCtx > 2048 && isContextOverflowError(err)) {
        packCtx = Math.max(2048, Math.floor(packCtx * 0.7));
        continue;
      }
      if (opts.model.startsWith('pollinations/') && step === 0) {
        try {
          raw = await callModel(
            convo,
            'pollinations/openai-fast',
            (d) => opts.onDelta?.(persona.name, d),
            (r) => opts.onReasoning?.(persona.name, r),
            opts.reasoning,
            opts.signal,
            persona.name,
            opts.sessionId
          );
        } catch {
          throw err;
        }
      } else {
        throw err;
      }
    }
    if (opts.shouldStop?.() || opts.signal?.aborted) break;
    lastRaw = raw;

    let calls = parseToolCalls(raw);
    if (!calls.length && thinking) calls = parseToolCalls(thinking);
    if (!calls.length) {
      const legacy = parseLegacyOps(raw);
      if (legacy.length) {
        for (const op of legacy) {
          const applyLegacy = async (): Promise<Document> => {
            const base = board ? board.read() : doc;
            const nextDoc = applyOps(base, [op]);
            const st: AgentStep = { tool: op.op, args: {}, summary: describeLegacy(op) };
            steps.push(st);
            if (board) board.set(nextDoc);
            opts.onTool?.(persona.name, st, nextDoc);
            return nextDoc;
          };
          doc = board ? await board.lock(applyLegacy) : await applyLegacy();
        }
        convo.push({ role: 'assistant', content: raw });
        convo.push({
          role: 'user',
          content:
            'Операции применены. Состояние доски обновлено (см. системное сообщение).' +
            '\n\nПродолжай: следующий вызов инструмента или короткий итог.'
        });
        continue;
      }
      const qReady = await quickWaitAtFinish(opts);
      if (qReady.length) {
        convo.push({ role: 'assistant', content: raw });
        for (const q of qReady) convo.push({ role: 'user', content: q + '\n\nТеперь дай итоговый ответ с учётом результата поиска.' });
        continue;
      }
      text = stripToolBlocks(raw);
      if (!text && raw.trim()) {
        text = 'Не удалось разобрать ответ модели — попробуй переформулировать задачу или выбрать модель посильнее.';
      }
      break;
    }

    const signature = calls.map((c) => c.tool + ':' + JSON.stringify(c.args)).join('|');
    const repeats = signature === lastSignature ? repeatCount + 1 : 0;
    lastSignature = signature;
    repeatCount = repeats;
    // Третий раз подряд тот же вызов — выходим: слабая модель иначе крутит
    // один шаг до maxSteps («Продолжай…» без конца), а макет не меняется.
    if (repeats >= 2) {
      const visible = stripToolBlocks(raw);
      text =
        visible ||
        'Модель повторяет один и тот же вызов без изменений — остановился, чтобы не зациклиться. Попробуй переформулировать задачу.';
      break;
    }

    const results: string[] = [];
    const canBatch =
      calls.length > 1 && !isLocalModel(opts.model) && calls.every((c) => PARALLEL_READ_TOOLS.has(c.tool));
    if (canBatch) {
      // Читающие инструменты одного шага идут разом, ответы собираем в порядке вызовов.
      const runs = await Promise.all(
        calls.map((call) => runToolStep(board, doc, persona, call.tool, call.args, loopOpts, steps, !!board, call.args))
      );
      for (let i = 0; i < calls.length; i++) {
        doc = runs[i].doc;
        results.push(calls[i].tool + ' → ' + runs[i].summary);
      }
    }
    for (const call of canBatch ? [] : calls) {
      const withAgent = call;
      const shotNote =
        'В этом режиме картинку показать нельзя. Структуру смотри через read_canvas / view_canvas / get_node, а макет оценивай через render_preview (map/outline/text/sizes) и inspect_layout.';
      const applied = await runToolStep(
        board,
        doc,
        persona,
        withAgent.tool,
        withAgent.args,
        loopOpts,
        steps,
        !!board,
        call.args,
        withAgent.tool === 'take_screenshot' ? shotNote : undefined
      );
      doc = applied.doc;
      results.push(call.tool + ' → ' + applied.summary);
    }

    convo.push({ role: 'assistant', content: raw });
    convo.push({
      role: 'user',
      content:
        'Результаты вызовов:\n' +
        results.join('\n') +
        '\n\nСостояние доски обновлено (см. системное сообщение).' +
        '\n\nПродолжай работу: следующий вызов инструмента или короткий итог без JSON.' +
        (repeats >= 1
          ? '\n\nВнимание: ты уже вызывал это с теми же аргументами. Результат выше — не повторяй вызов, измени аргументы или закончи работу коротким итогом.'
          : '')
    });
  }

  // Цикл упёрся в лимит шагов без итоговой реплики — покажем последний ответ модели.
  if (!text && lastRaw) text = stripToolBlocks(lastRaw);
  text = await finalStepSummary(persona, opts, taskQuery, steps, text);
  return { name: persona.name, text, steps, doc };
}

/** Что нужно инструменту show от интерфейса: отдать вложение в чат и снять лист. */
interface ShowHooks {
  onShow?: (item: ShownFile) => void;
  captureShot?: AgentRunOptions['captureShot'];
  onNotify?: (payload: AgentNotifyPayload) => void;
  subagent?: AgentRunOptions['runSubagent'];
  branch?: AgentRunOptions['runBranch'];
  worker?: AgentRunOptions['runWorker'];
  /** Строгий режим ветки: поиск и чтение страниц основному агенту недоступны. */
  noDirectResearch?: boolean;
  /** Быстрый поиск мини-агентом (quick_search): запрос → ответ/идентификатор фоновой задачи. */
  quickSearch?: (input: Record<string, unknown>) => Promise<string>;
  /** Консольный мини-агент (quick_console): задача → выжимка/идентификатор фоновой задачи. */
  quickConsole?: (input: Record<string, unknown>) => Promise<string>;
  /** Уточняющий вопрос пользователю (ask): показывает карточку в чате и ждёт ответ. */
  ask?: (q: AgentAsk) => Promise<string>;
}

/**
 * Инструмент show: агент показывает пользователю фото или файл прямо в чате.
 * screenshot — снимок листа; image — картинка узла; file — файл проекта или
 * новый текст; export — выгрузка листа (html, svg, png).
 */
async function runShowAction(
  doc: Document,
  input: Record<string, unknown>,
  hooks?: ShowHooks
): Promise<{ summary: string }> {
  const action = String(input.action ?? 'screenshot').trim().toLowerCase();
  const caption = String(input.caption ?? '').trim().slice(0, 200);
  const cap = (c: string): { caption?: string } => (c ? { caption: c } : {});
  const rawWin = input.window;
  const win = rawWin === true || rawWin === 1 || /^(1|true|yes|да|окно)$/i.test(String(rawWin ?? '').trim());
  const put = (item: ShownFile): void => {
    hooks?.onShow?.(win ? { ...item, win: true } : item);
  };
  const where = win ? ' в отдельном окне.' : '';
  if (action === 'list' || action === 'files' || action === 'saved') {
    // Файлы, которые агент уже показывал/сохранял в этом и прошлых чатах, — без поиска по диску.
    return { summary: 'Последние сохранённые страницы и файлы:\n' + savedPagesText(20) + '\nЖивые проекты (id, оценки, файлы) — live action=list.' };
  }
  if (action === 'page' || action === 'report' || action === 'html') {
    // Готовая html-страница или отчёт: всегда открывается страницей в отдельном окне.
    let html = typeof input.content === 'string' ? input.content : '';
    if (!html.trim()) {
      const path = wsNormPath(String(input.path ?? ''));
      const entry = path && /\.html?$/i.test(path) ? useDevStudio.getState().project.entries[path] : undefined;
      if (entry && entry.kind === 'file') html = entry.content;
      // На диске сервера (папка проекта) файл может быть не в проекте редактора — читаем через рабочую среду.
      if (!html.trim() && path && /\.html?$/i.test(path)) {
        const st = useDevStudio.getState();
        if (st.server === 'on' && st.remote) {
          try {
            const r = await wsServerFs(st.pid, { op: 'read', path });
            html = String(r?.content ?? '');
          } catch {
            /* файла нет — вернём понятную ошибку ниже */
          }
        }
      }
    }
    if (!html.trim()) {
      return { summary: 'Пустая страница: передай html в content или path html-файла проекта.' };
    }
    if (html.length > 400000) return { summary: 'Страница больше 400 000 знаков — сократи html.' };
    const rawName = input.name ? String(input.name) : input.path ? String(input.path).split(/[\\/]/).pop() || 'report.html' : 'report.html';
    const base = storageFileName(rawName, 'report.html');
    const name = /\.html?$/i.test(base) ? base : base + '.html';
    // Сохраняем страницу в проект (pages/…html или указанный path) — путь и id возвращаем агенту.
    const pathHint = String(input.path ?? '').trim();
    const saved = await savePageFile({
      name,
      ...(pathHint ? { path: pathHint } : { dir: 'pages' }),
      content: html,
      title: 'Страница: ' + name
    });
    let liveId = '';
    try {
      const lr = await saveLiveProject({
        html,
        title: name.replace(/\.html?$/i, ''),
        summary: caption || '',
        source: caption || '',
        file: false,
        ...(saved.ok && saved.relPath ? { filePath: saved.relPath, absPath: saved.absPath } : {})
      });
      liveId = lr.project.id;
    } catch {
      /* живой проект не обязателен */
    }
    if (saved.ok && saved.relPath) {
      recordSavedPage({
        relPath: saved.relPath,
        absPath: saved.absPath,
        kind: 'page',
        title: name,
        ...(liveId ? { liveId } : {})
      });
    }
    const item = shownTextFile(name, html, caption || undefined);
    hooks?.onShow?.({ ...item, page: html, win: true });
    const fileNote =
      saved.ok && saved.relPath
        ? ' Файл: ' + (saved.absPath || saved.relPath) + (saved.absPath && saved.absPath !== saved.relPath ? ' (в проекте: ' + saved.relPath + ')' : '') + '.'
        : ' Файл не сохранён: ' + (saved.error || 'ошибка') + '.';
    const howTo =
      saved.ok && saved.relPath
        ? ' Переоткрыть: show action=page path=' + saved.relPath + '; править: dev read path=' + saved.relPath + ' и dev write/replace' +
          (liveId ? '; код в библиотеке: live action=get id=' + liveId : '') + '.'
        : '';
    return {
      summary:
        'Страница ' + name + ' открыта у пользователя в отдельном окне.' + fileNote +
        (liveId ? ' Живой проект: ' + liveId + '.' : '') + howTo
    };
  }
  if (action === 'screenshot' || action === 'shot' || action === 'screen') {
    if (!hooks?.captureShot) return { summary: 'Снимок показать не вышло: захват листа недоступен.' };
    const shot = await hooks.captureShot(shotRegion(input));
    if (!shot) return { summary: 'Снимок не получился — лист пуст или захват не сработал.' };
    const name = storageFileName(input.name ? String(input.name) : 'Снимок листа.png', 'Снимок листа.png');
    put({ kind: 'image', name, mime: 'image/png', url: shot, ...cap(caption || 'Снимок листа') });
    return { summary: 'Снимок листа показан пользователю' + (where || ' в чате.') };
  }
  if (action === 'image' || action === 'photo') {
    const id = String(input.id ?? input.node ?? '').trim();
    const node = id ? findOnAnySheet(doc, id) : null;
    const src = node ? (node as unknown as { src?: unknown }).src : undefined;
    if (typeof src !== 'string' || !src) {
      return { summary: 'Картинка не найдена: нужен id узла с картинкой (тип image) — посмотри read_canvas или list_nodes.' };
    }
    const inline = src.startsWith('data:') ? src : await toDataUrl(src);
    const url = inline ?? src;
    const mime = url.startsWith('data:')
      ? url.slice(5, url.indexOf(';')) || 'image/png'
      : showMime(String(input.name ?? 'image.png'));
    const name = storageFileName(input.name ? String(input.name) : 'image.png', 'image.png');
    put({ kind: 'image', name, mime, url, ...cap(caption) });
    return {
      summary:
        'Картинка показана пользователю' + (where || ' в чате') + (name !== 'image.png' ? ' (' + name + ')' : '') + '.'
    };
  }
  if (action === 'file') {
    const content = input.content;
    if (typeof content === 'string' && content.length) {
      if (content.length > 200000) return { summary: 'Текст файла слишком большой для чата (больше 200 000 знаков) — сократи его.' };
      const fname = input.name ? String(input.name) : 'file.txt';
      const saved = await savePageFile({ name: fname, dir: 'files', content, title: 'Файл: ' + fname });
      if (saved.ok && saved.relPath) {
        recordSavedPage({ relPath: saved.relPath, absPath: saved.absPath, kind: 'file', title: fname });
      }
      const item = shownTextFile(fname, content, cap(caption).caption);
      put(item);
      const fileNote = saved.ok && saved.relPath
        ? ' Файл: ' + (saved.absPath || saved.relPath) + (saved.absPath && saved.absPath !== saved.relPath ? ' (в проекте: ' + saved.relPath + ')' : '') + ' — dev read/write path=' + saved.relPath + '.'
        : ' Файл не сохранён: ' + (saved.error || 'ошибка') + '.';
      return { summary: 'Файл ' + item.name + ' показан пользователю' + (where || ' в чате') + ' — его можно скачать.' + fileNote };
    }
    const norm = wsNormPath(String(input.path ?? ''));
    let entry = norm ? useDevStudio.getState().project.entries[norm] : undefined;
    if ((!entry || entry.kind !== 'file') && norm) {
      const st0 = useDevStudio.getState();
      if (st0.server === 'on' && st0.remote) {
        try {
          const r = await wsServerFs(st0.pid, { op: 'read', path: norm });
          const content0 = String(r?.content ?? '');
          if (content0 !== '' || Number(r?.totalLines) > 0) {
            entry = { kind: 'file', content: content0, linked: false } as unknown as typeof entry;
          }
        } catch {
          /* ниже вернём «файл не найден» */
        }
      }
    }
    if (!norm || !entry || entry.kind !== 'file') {
      return { summary: 'Файл не найден: укажи path файла проекта (например index.html) или name и content для нового текстового файла.' };
    }
    if (entry.content.length > 200000) {
      return { summary: 'Файл ' + norm + ' слишком большой для чата — покажи фрагмент через name и content.' };
    }
    const item = shownTextFile(input.name ? String(input.name) : norm, entry.content, cap(caption).caption);
    put(item);
    const dir = useDevStudio.getState().dir || '';
    const abs = dir ? dir.replace(/[\\/]+$/, '') + '/' + norm.replace(/^\/+/, '') : '';
    recordSavedPage({ relPath: norm, absPath: abs || undefined, kind: 'file', title: item.name });
    return {
      summary:
        'Файл проекта ' + norm + ' показан пользователю' + (where || ' в чате') + ' — его можно скачать.' +
        (abs ? ' Файл: ' + abs + ' (в проекте: ' + norm + ').' : ' Путь в проекте: ' + norm + '.')
    };
  }
  if (action === 'export') {
    const fmt = String(input.format ?? 'html').trim().toLowerCase().replace(/^\./, '');
    if (fmt === 'png' || fmt === 'screenshot') {
      if (!hooks?.captureShot) return { summary: 'PNG показать не вышло: захват листа недоступен.' };
      const shot = await hooks.captureShot();
      if (!shot) return { summary: 'Снимок не получился — лист пуст.' };
      const name = storageFileName(input.name ? String(input.name) : 'design.png', 'design.png');
      put({ kind: 'image', name, mime: 'image/png', url: shot, ...cap(caption || name) });
      return { summary: 'PNG листа (' + name + ') показан пользователю' + (where || ' в чате.') };
    }
    const svg = fmt === 'svg';
    const content = svg ? exportSvg(doc) : exportHtml(doc, { title: 'Project Tor' });
    if (!content.trim()) return { summary: 'Выгрузка пустая — лист пуст.' };
    const def = svg ? 'design.svg' : 'design.html';
    const name = storageFileName(input.name ? String(input.name) : def, def);
    const saved = await savePageFile({ path: 'exports/' + name, content, title: 'Выгрузка: ' + name });
    if (saved.ok && saved.relPath) recordSavedPage({ relPath: saved.relPath, absPath: saved.absPath, kind: 'file', title: name });
    const item = shownTextFile(name, content, cap(caption).caption);
    put(item);
    const fileNote = saved.ok && saved.relPath
      ? ' Файл: ' + (saved.absPath || saved.relPath) + (saved.absPath && saved.absPath !== saved.relPath ? ' (в проекте: ' + saved.relPath + ')' : '') + '.'
      : '';
    return { summary: 'Файл ' + item.name + ' (выгрузка листа) показан пользователю' + (where || ' в чате') + ' — его можно скачать.' + fileNote };
  }
  return { summary: 'Неизвестное действие show: ' + action + '. Доступно: screenshot, image, file, export, page, list (последние сохранённые страницы и файлы с путями).' };
}

/** Что нельзя класть внутрь batch (и почему). */
const BATCH_FORBIDDEN: Record<string, string> = {
  batch: 'вложенный batch не нужен — перечисли инструменты прямо в calls',
  branch: 'ветки вызывай обычными вызовами в одном ответе (веер идёт параллельно)',
  subagent: 'сабагента вызывай отдельным вызовом',
  replay: 'реплей в пакете не вернёт снимок — вызывай replay отдельно',
  take_screenshot: 'снимок листа в пакете не вернётся картинкой — вызывай take_screenshot отдельно',
  show: 'показ карточки или файла — отдельным вызовом show'
};

/**
 * Инструмент batch: несколько вызовов за один шаг.
 * Читающие инструменты (поиск, чтение страниц, холст, заметки) идут параллельно,
 * изменяющие — строго по очереди с передачей доски. Ответы возвращаются одним текстом
 * в порядке вызовов: модель читает вывод всех инструментов разом за один шаг.
 */
async function runBatchCalls(
  base: Document,
  input: Record<string, unknown>,
  persona: Persona,
  model: string,
  hooks?: ShowHooks
): Promise<{ doc: Document; summary: string; image?: string }> {
  let raw: unknown = input?.calls ?? input?.steps ?? input?.tools;
  if (typeof raw === 'string') {
    // Модель любит pretty-printed JSON с настоящими переводами строк и в заборах — разбираем мягко.
    const text = raw.trim().replace(/^```(?:json|tool|javascript)?\s*/i, '').replace(/\s*```$/, '');
    const parsed = lenientJson(text) ?? (() => {
      try {
        return JSON.parse(text) as unknown;
      } catch {
        return null;
      }
    })();
    raw = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { calls?: unknown }).calls)
        ? (parsed as { calls: unknown[] }).calls
        : null;
  } else if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const o = raw as { calls?: unknown; steps?: unknown };
    if (Array.isArray(o.calls)) raw = o.calls;
    else if (Array.isArray(o.steps)) raw = o.steps;
  }
  const hint =
    'batch: нужен JSON-массив calls вида [{"tool":"web_search","args":{"query":"…"}},{"tool":"read_page","args":{"url":"…"}}].';
  if (!Array.isArray(raw) || !raw.length) return { doc: base, summary: hint };
  const list = raw.slice(0, 12).map((x) => {
    const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
    const tool = String(o.tool ?? o.name ?? '').trim();
    let args: Record<string, unknown> = {};
    const a = o.args ?? o.input ?? {};
    if (typeof a === 'string') {
      try {
        args = (JSON.parse(a) as Record<string, unknown>) ?? {};
      } catch {
        args = {};
      }
    } else if (a && typeof a === 'object') args = a as Record<string, unknown>;
    return { tool, args };
  });
  const known = new Set(agentToolSchemas(true, true).map((s) => fitToolName(s)));
  const lines: string[] = [];
  let doc = base;
  let lastImage: string | undefined;
  let i = 0;
  while (i < list.length) {
    const call = list[i];
    // Читающие вызовы подряд — параллельно, изменяющие — по очереди.
    if (PARALLEL_READ_TOOLS.has(call.tool)) {
      let j = i;
      while (j < list.length && PARALLEL_READ_TOOLS.has(list[j].tool)) j++;
      const group = list.slice(i, j);
      const runs = await Promise.all(
        group.map((g) => applyCall(doc, g.tool, g.args, persona, model, undefined, hooks).catch(
          (err: unknown) => ({ doc, summary: 'Ошибка: ' + ((err as Error)?.message ?? 'неизвестно') })
        ))
      );
      for (let k = 0; k < group.length; k++) {
        doc = runs[k].doc;
        lines.push(group[k].tool + ' → ' + runs[k].summary);
      }
      i = j;
      continue;
    }
    if (!call.tool || !known.has(call.tool)) {
      lines.push('(пропущено) → неизвестный инструмент «' + call.tool + '». Имя бери из списка доступных инструментов.');
      i++;
      continue;
    }
    if (BATCH_FORBIDDEN[call.tool]) {
      lines.push(call.tool + ' → не выполняется в batch: ' + BATCH_FORBIDDEN[call.tool] + '.');
      i++;
      continue;
    }
    try {
      const r = await applyCall(doc, call.tool, call.args, persona, model, undefined, hooks);
      doc = r.doc;
      if (r.image) lastImage = r.image;
      lines.push(call.tool + ' → ' + r.summary);
    } catch (err) {
      lines.push(call.tool + ' → Ошибка: ' + ((err as Error)?.message ?? 'неизвестно'));
    }
    i++;
  }
  if (raw.length > 12) lines.push('… ещё ' + (raw.length - 12) + ' вызовов не выполнено: в пакете максимум 12.');
  return {
    doc,
    summary: 'Пакет из ' + list.length + ' вызовов выполнен за один шаг:' + (lines.length ? '\n' + lines.map((l, n) => n + 1 + ') ' + l).join('\n') : ''),
    ...(lastImage ? { image: lastImage } : {})
  };
}

/** Применяет вызов инструмента и записывает шаг с меткой в журнал vMemory. */
async function applyCall(
  doc: Document,
  name: string,
  input: Record<string, unknown>,
  persona: Persona,
  model: string,
  getDoc?: () => Document,
  hooks?: ShowHooks
): Promise<{ doc: Document; summary: string; target?: { x: number; y: number }; nodeId?: string; image?: string }> {
  const res = await applyCallRaw(doc, name, input, persona, model, getDoc, hooks);
  recordVmStep(name, input ?? {}, res.summary);
  return res;
}

/**
 * Выполнить инструмент редактора/доски напрямую над переданным документом.
 * Нужен мосту «мини-чат → основное окно»: мини-чат шлёт команду app action=editor,
 * а основной проект и его редактор живут здесь.
 */
export async function runToolOnDoc(
  doc: Document,
  name: string,
  input: Record<string, unknown>,
  model = 'DeepSeek-Flash'
): Promise<{ doc: Document; summary: string; target?: { x: number; y: number }; nodeId?: string; image?: string }> {
  return applyCall(doc, name, input ?? {}, PERSONAS[0], model);
}

/** Применяет вызов инструмента: обычные операции, картинки и код. */
async function applyCallRaw(
  doc: Document,
  name: string,
  input: Record<string, unknown>,
  persona: Persona,
  model: string,
  getDoc?: () => Document,
  hooks?: ShowHooks
): Promise<{ doc: Document; summary: string; target?: { x: number; y: number }; nodeId?: string; image?: string }> {
  // Считаем каждый вызов инструмента агента — для сводки на главной.
  trackToolUse(name);
  const base = getDoc ? getDoc() : doc;
  // Строгий режим ветки: поиск и чтение страниц — только через ветку.
  if (hooks?.noDirectResearch && DIRECT_RESEARCH_TOOLS.has(name)) {
    return {
      doc: base,
      summary:
        'Строгий режим ветки: сам поиск и чтение страниц не делай — поручи вопрос ветке branch (mode=research, вопросы в goal) и опирайся на её итог.'
    };
  }
  // Ветка контекста: отдельная короткая сессия с брифом — переписка родителя не копируется.
  if (name === 'branch') {
    if (!hooks?.branch) return { doc: base, summary: 'Ветки недоступны в этом режиме: продолжай сам.' };
    const out = await hooks.branch(input ?? {});
    return { doc: out.doc ?? base, summary: out.summary };
  }
  // Сабагент: получает задачу от основного агента, работает в своём окне 200k.
  if (name === 'subagent') {
    const task = String(input?.task ?? '').trim();
    if (!task) return { doc: base, summary: 'Сабагенту нужна задача: укажи task.' };
    if (!hooks?.subagent) {
      return { doc: base, summary: 'Сабагенты недоступны: мультитаск выключен или это уже сабагент.' };
    }
    const out = await hooks.subagent(task.slice(0, 6000), String(input?.role ?? '').slice(0, 80));
    return { doc: out.doc ?? base, summary: out.summary };
  }
  // Исполнитель шага: отдельный мини-агент без истории — задача и нужные инструменты.
  if (name === 'worker') {
    const task = String(input?.task ?? '').trim();
    if (!task) return { doc: base, summary: 'Исполнителю нужна задача: укажи task — что сделать и что вернуть.' };
    if (!hooks?.worker) return { doc: base, summary: 'Исполнитель недоступен в этом режиме: сделай шаг сам.' };
    const out = await hooks.worker(input ?? {});
    return { doc: out.doc ?? base, summary: out.summary };
  }
  // Пакет вызовов: несколько инструментов за один шаг, ответы — одним сообщением.
  if (name === 'batch') {
    return runBatchCalls(base, input ?? {}, persona, model, hooks);
  }
  // Уточняющий вопрос пользователю: карточка в чате, ход ждёт ответ.
  if (name === 'ask') {
    const question = String(input?.question ?? input?.q ?? input?.text ?? '').trim().slice(0, 600);
    if (!question) return { doc: base, summary: 'Инструменту ask нужен question — что спросить у пользователя.' };
    const options = (Array.isArray(input?.options) ? (input.options as unknown[]) : [])
      .map((x) => String(x ?? '').trim())
      .filter(Boolean)
      .slice(0, 6);
    if (!hooks?.ask) {
      return { doc: base, summary: 'Спросить пользователя сейчас не получится (интерфейс не на связи) — задай вопрос в ответе текстом.' };
    }
    let answer = '';
    try {
      answer = await hooks.ask({ question, ...(options.length ? { options } : {}), multiple: input?.multiple === true });
    } catch {
      answer = '';
    }
    const a = String(answer ?? '').trim();
    if (!a || a === '(пропущено)') {
      return { doc: base, summary: 'Пользователь пропустил вопрос — реши сам наиболее разумным образом и коротко скажи, что выбрал.' };
    }
    return { doc: base, summary: 'Ответ пользователя: ' + a.slice(0, 1200) };
  }
  // Быстрый поиск мини-агентом: батч запросов и выжимка; по умолчанию в фоне.
  if (name === 'quick_search') {
    if (!hooks?.quickSearch) return { doc: base, summary: 'Быстрый поиск недоступен в этом режиме — ищи сам.' };
    return { doc: base, summary: await hooks.quickSearch(input ?? {}) };
  }
  // Консольный мини-агент: батч команд и выжимка вывода; по умолчанию в фоне.
  if (name === 'quick_console') {
    if (!hooks?.quickConsole) return { doc: base, summary: 'Консольный мини-агент недоступен в этом режиме — работай в консоли сам.' };
    return { doc: base, summary: await hooks.quickConsole(input ?? {}) };
  }
  // Свой инструмент движка: агент дописал его сам — выполняем его шаги.
  const custom = findCustomTool(name);
  if (custom) {
    const out = await runCustomTool(custom, input ?? {}, async (toolName, toolArgs) => {
      const r = await applyCall(base, toolName, toolArgs, persona, model);
      return { doc: r.doc, summary: r.summary };
    });
    return {
      doc: (out.doc as Document) ?? base,
      summary: 'Инструмент ' + custom.name + ': ' + out.summary
    };
  }
  // Поиск информации в интернете и погода.
  if (name === 'web_search') {
    const summary = await runWebSearch(input ?? {});
    return { doc: base, summary };
  }
  if (name === 'weather') {
    const summary = await runWeather(input ?? {});
    return { doc: base, summary };
  }
  // Живые проекты (страницы из чата) — хранилище, оценки, форум.
  if (name === 'live') {
    const summary = await runLiveAction(String(input?.action ?? 'list'), input ?? {}, persona.name);
    return { doc: base, summary };
  }
  // Среда разработки: файлы проекта, история шагов, терминал, тесты, git.
  if (name === 'dev') {
    const summary = await runDevAction(input ?? {});
    return { doc: base, summary };
  }
  // Приложение Project Tor: проекты и интерфейс основного окна через его ядро.
  if (name === 'app') {
    const out = await runAppAction(input ?? {});
    scheduleMapSync(800);
    return { doc: base, summary: out.summary };
  }
  // Агент проекта: одна команда из мини-чата — полная задача выбранной модели в проекте,
  // обратно приходит итоговый ответ агента проекта.
  if (name === 'project_agent') {
    // Модель по умолчанию выбирает само основное окно — та, что выбрана в проекте.
    const out = await runProjectAgentTool(input ?? {});
    scheduleMapSync(800);
    return { doc: base, summary: out.summary };
  }
  // Компьютер пользователя: экран, мышь и клавиатура, программы, окна, терминал.
  if (name === 'computer') {
    const out = await runComputerAction(input ?? {}, { onShow: hooks?.onShow });
    return { doc: base, summary: out.summary, ...(out.image ? { image: out.image } : {}) };
  }
  // Реплеи компьютера: сохранённые сценарии типовых задач и их выполнение.
  if (name === 'replay') {
    const out = await runReplayAction(input ?? {}, { onShow: hooks?.onShow });
    return { doc: base, summary: out.summary, ...(out.image ? { image: out.image } : {}) };
  }
  // Хостинг пользователя: SSH-команды и файлы, выкладка сайта, ISPmanager, DNS Hoster.by.
  if (name === 'hosting') {
    const out = await runHostingAction(input ?? {});
    return { doc: base, summary: out.summary };
  }
  // Telegram пользователя: чаты, сообщения, поиск, отправка и вложения.
  if (name === 'telegram') {
    const out = await runTelegramAction(input ?? {});
    return { doc: base, summary: out.summary };
  }
  // Баг-репорт самого Project Tor в GitHub issues (Интеграции → GitHub).
  if (name === 'bugreport') {
    const summary = await runBugAction(String(input?.action ?? 'report'), input ?? {});
    return { doc: base, summary };
  }
  // Карта проекта: файлы и папки открытого проекта с однострочными описаниями.
  if (name === 'projectmap') {
    const summary = await runMapAction(String(input?.action ?? 'show'), input ?? {});
    return { doc: base, summary };
  }
  // Виртуальная память приложения: поиск по прошлым перепискам, знаниям, заметкам и проектам.
  if (name === 'vmemory') {
    const summary = await runVmAction(String(input?.action ?? 'search'), input ?? {});
    return { doc: base, summary };
  }
  // Instagram владельца: профиль, последние публикации, публикация поста.
  if (name === 'instagram') {
    const out = await runInstagramAction(input ?? {});
    return { doc: base, summary: out.summary };
  }
  // Облачный диск пользователя: Яндекс.Диск, Google Drive, Dropbox, OneDrive, WebDAV.
  if (name === 'drive') {
    const out = await runDriveAction(input ?? {});
    return { doc: base, summary: out.summary };
  }
  // GitHub владельца: репозитории, файлы, поиск, ишью, PR, коммиты, релизы, Actions.
  if (name === 'github') {
    const out = await runGitHubAction(input ?? {});
    return { doc: base, summary: out.summary };
  }
  // Google: Gmail, Drive, Поиск, Search Console, Analytics, PageSpeed.
  if (name === 'google') {
    const out = await runGoogleAction(input ?? {});
    return { doc: base, summary: out.summary };
  }
  // Яндекс: Почта, Диск, Поиск, Вебмастер, Метрика.
  if (name === 'yandex') {
    const out = await runYandexAction(input ?? {});
    return { doc: base, summary: out.summary };
  }
  // VK: профиль и стена.
  if (name === 'vk') {
    const out = await runVkAction(input ?? {});
    return { doc: base, summary: out.summary };
  }
  // TikTok: профиль и список видео.
  if (name === 'tiktok') {
    const out = await runTiktokAction(input ?? {});
    return { doc: base, summary: out.summary };
  }
  // Песочница агента: изолированная папка и команды только внутри неё.
  if (name === 'sandbox') {
    const out = await runSandboxAction(input ?? {});
    return { doc: base, summary: out.summary };
  }
  // Календарь и список дел пользователя.
  if (name === 'planner') {
    const out = await runPlannerAction(input ?? {});
    return { doc: base, summary: out.summary };
  }
  // Отложенные задания агента по расписанию.
  if (name === 'schedule') {
    const out = await runScheduleAction(input ?? {});
    return { doc: base, summary: out.summary };
  }
  // ТаскМенеджер: задачи и планы шагов (общие с «Память → Задачи»).
  if (name === 'tasks') {
    const out = await runTasksAction(input ?? {});
    return { doc: base, summary: out.summary };
  }
  // Компоненты макета: смысловые блоки, графики, таблицы, интерактив.
  if (name === 'kit') {
    const r = runKitAction(base, String(input?.action ?? 'list'), input ?? {});
    return { doc: r.doc, summary: r.summary };
  }
  // Показать пользователю фото или файл прямо в чате.
  if (name === 'show') {
    const shown = await runShowAction(base, input ?? {}, hooks);
    return { doc: base, summary: shown.summary };
  }
  const res = runTool(base, { tool: name, args: input });
  // select_nodes отбрасывает несуществующие id — синхронизируем аргументы шага,
  // чтобы панель выделила именно то, что реально нашлось.
  if (res.selected) input.ids = res.selected;
  let next = res.doc;
  let summary = res.summary;

  if (res.needsImage) {
    try {
      // Картинка — бесплатный Flux; размеры берём по форме узла (широкий/высокий/квадрат).
      const target = next.nodes.find((n) => n.id === (res.nodeId ?? String(input.id ?? '')));
      const ratio = target && target.w > 0 && target.h > 0
        ? target.w / target.h >= 1.2
          ? '16:9'
          : target.w / target.h <= 0.83
            ? '9:16'
            : '1:1'
        : '1:1';
      const { url } = await api.aiImage(String(input.prompt ?? ''), ratio);
      const id = res.nodeId ?? String(input.id ?? '');
      // Ссылка на сгенерированную картинку подписана и живёт недолго:
      // сохраняем её в документ как data URL, иначе через час фото
      // перестанет открываться и обработка пикселей будет невозможна.
      const inline = await toDataUrl(url);
      const src = inline ?? url;
      next = {
        ...next,
        nodes: next.nodes.map((n) =>
          n.id === id ? ({ ...n, src } as unknown as typeof n) : n
        )
      };
      summary =
        summary +
        ' Картинка готова (бесплатный Flux).' +
        (inline ? ' Сохранена в документе.' : ' Ссылка временная — сохрани картинку в документ.');
    } catch {
      summary = summary + ' Картинку сгенерировать не удалось.';
    }
  }

  if (res.codeImage) {
    // Кодовый лист: Flux-ссылка постоянная, поэтому вставляем её прямо в код —
    // в <img src> или url(...) нужной части (или в конец части для add_image).
    const ci = res.codeImage;
    const prompt = String(input.prompt ?? '').trim();
    try {
      const bw = Number(ci.w ?? input.w ?? 0);
      const bh = Number(ci.h ?? input.h ?? 0);
      const ratio =
        bw > 0 && bh > 0
          ? bw / bh >= 1.2
            ? '16:9'
            : bw / bh <= 0.83
              ? '9:16'
              : '1:1'
          : '4:3';
      const { url } = await api.aiImage(prompt, ratio);
      const code = sheetCode(next);
      if (!code) {
        summary = summary + ' Лист уже не в режиме кода — картинка не вставлена.';
      } else if (ci.mode === 'add') {
        const out = addCodeImage(code, ci.partId, url, ci.alt || prompt);
        if (out.error) summary = out.error;
        else {
          next = setSheetCode(next, out.code);
          summary =
            'Картинка готова (бесплатный Flux) и добавлена <img> в конец части ' +
            (out.partId || 'страницы') +
            '. Ссылка постоянная: ' +
            url;
        }
      } else {
        const ref: CodeImageRef = {
          partId: ci.partId,
          partName: ci.partName ?? '',
          file: ci.file ?? 'html',
          kind: ci.kind ?? 'html-src',
          oldText: ci.oldText ?? '',
          oldSrc: ci.oldSrc ?? '',
          alt: ci.alt,
          index: ci.index ?? 0,
          w: ci.w ?? 0,
          h: ci.h ?? 0
        };
        next = setSheetCode(next, applyCodeImage(code, ref, url));
        summary =
          'Картинка готова (бесплатный Flux) и заменена в ' +
          (ci.partId ? 'части ' + ci.partId + (ci.partName ? ' «' + ci.partName + '»' : '') : 'коде страницы') +
          '. Ссылка постоянная: ' +
          url;
      }
    } catch {
      summary = summary + ' Картинку сгенерировать не удалось (Flux не ответил).';
    }
  }

  if (res.needsPage || res.readPage || res.readPages) {
    try {
      if (res.readPages && res.readPages.length) {
        const urls = res.readPages.slice(0, 5);
        const settled = await Promise.allSettled(urls.map((u) => readPageSmart(u, 5000)));
        const parts: string[] = [];
        settled.forEach((s, i) => {
          if (s.status === 'fulfilled') {
            const page = s.value;
            parts.push('### ' + (page.title || page.url) + ' (' + page.url + ')\n' + page.text);
          } else {
            parts.push('### ' + urls[i] + '\nНе прочиталось: ' + String((s.reason as Error)?.message ?? 'ошибка').slice(0, 160));
          }
        });
        const all = 'Страницы батчем (' + urls.length + '):\n\n' + parts.join('\n\n');
        summary = all.length > 16000 ? all.slice(0, 15800).trimEnd() + '\n… (сокращено)' : all;
      } else if (res.readPage) {
        const page = await readPageSmart(String(input.url ?? ''), 6000);
        summary =
          'Страница «' +
          (page.title || page.url) +
          '» (' +
          page.url +
          '). Текст: ' +
          page.text;
      } else {
        const page = await fetchPage(String(input.url ?? ''));
        const code = codeFromPage(page.html);
        next = setSheetCode(next, code);
        summary =
          'Страница «' +
          (page.title || page.url) +
          '» взята кодом листа: ' +
          codeSummary(code) +
          '. Правь — code patch.';
      }
    } catch (err) {
      summary = 'Страницу загрузить не вышло: ' + ((err as Error)?.message ?? 'ошибка');
    }
  }

  if (res.knowledgeAction) {
    summary = await runKnowledgeAction(res.knowledgeAction, input ?? {});
  }

  if (res.forumAction) {
    summary = await runForumAction(res.forumAction, { ...(input ?? {}), agent: persona.name });
  }

  if (res.toolDefAction) {
    summary = await runToolDefAction(res.toolDefAction, { ...(input ?? {}), agent: persona.name });
  }

  if (res.searchQuery) {
    summary = await runSearchAction(
      { query: res.searchQuery, kind: res.searchKind, limit: res.searchLimit },
      next
    );
  }

  // Скиллы, плагины и пайплайны — это блоки; на кодовом листе они не применимы.
  const blocksLocked =
    isCodeSheet(next) &&
    (res.skillAction === 'use' || res.pipelineAction === 'run' || res.pluginAction === 'use' || name === 'use_skill');
  if (blocksLocked) {
    summary =
      'Лист в режиме кода: скиллы, плагины и пайплайны — это блоки. Правь код — code patch; чтобы работать блоками — code clear.';
  }

  if (res.skillAction && !blocksLocked) {
    summary = await runSkillAction(res.skillAction, input ?? {}, next);
  }

  if (res.pipelineAction && !blocksLocked) {
    const out = await runPipelineAction(res.pipelineAction, input ?? {}, next, async (d, tool, a) => {
      const r = await applyCall(d, tool, a, persona, model);
      return { doc: r.doc, summary: r.summary, nodeId: r.nodeId };
    });
    next = out.doc;
    summary = out.summary;
  }

  if (res.projectAction) {
    // Смена проекта: текущий сохраняется, на доску приходит документ найденного.
    const out = await runProjectAction(res.projectAction, input ?? {}, next);
    next = out.doc;
    summary = out.summary;
  }
  // Старые имена тоже видят свои скиллы: list_skills и use_skill идут через хранилище.
  if (name === 'list_skills') {
    summary = await runSkillAction('list', input ?? {}, next);
  } else if (name === 'use_skill' && !blocksLocked) {
    summary = await runSkillAction(
      'use',
      { ...(input ?? {}), id: String(input?.skill ?? input?.id ?? '') },
      next
    );
  }

  if (res.pluginAction && !blocksLocked) {
    const applied = await runPluginAction(res.pluginAction, input ?? {}, base);
    next = applied.doc;
    summary = applied.summary;
  }

  if (res.notifyAction) {
    const kind = res.notifyAction.kind === 'note' ? 'note' : 'call';
    const text = String(res.notifyAction.text ?? '').slice(0, 240);
    hooks?.onNotify?.({ kind, text, title: res.notifyAction.title });
    summary =
      'Пользователь уведомлён (' +
      (kind === 'call' ? 'звонок со звуком и голосом' : 'тихое уведомление') +
      (hooks?.onNotify ? '' : ' — интерфейс не на связи') +
      '): «' +
      text.slice(0, 120) +
      '». Продолжай задачу; ответ пользователя появится в чате.';
  }

  if (res.photoAction) {
    const applied = await runPhotoAction(res.photoAction, input ?? {}, base);
    next = applied.doc;
    summary = applied.summary;
  }

  if (res.needsReference || res.needsRaster) {
    const nodeId = res.referenceId ?? '';
    const img = next.nodes.find((n) => n.id === nodeId) as
      | (SceneNode & { src?: string })
      | undefined;
    if (!img || !img.src) {
      summary = summary + ' У узла нет загруженной картинки — сначала добавь картинку на доску.';
    } else {
      try {
        const analysis = await analyzeReference(img.src, 24, 36);
        if (res.needsRaster) {
          const rect = {
            x: Number(input.x ?? 0),
            y: Number(input.y ?? 0),
            w: Number(input.w ?? next.size.w),
            h: Number(input.h ?? next.size.h)
          };
          const strokes = paintFromRaster(analysis, rect, {
            maxStrokes: Number(input.maxStrokes ?? 900)
          });
          let painted = next;
          let count = 0;
          for (const src of strokes) {
            const group = buildStrokes(src.points, 'brush', src.size, {
              color: src.color,
              opacity: src.opacity,
              sizeProfile: { start: 0.35, mid: 1, end: 0.4 },
              edgeSoftness: 0.25,
              wobble: 2
            });
            for (const st of group) {
              const node = {
                id: 'p' + Date.now().toString(36) + count.toString(36),
                type: 'path',
                name: 'Мазок по референсу',
                x: st.x,
                y: st.y,
                w: st.w,
                h: st.h,
                rotation: 0,
                opacity: st.opacity,
                visible: true,
                locked: false,
                fill: st.fill ? st.paint ?? src.color : null,
                stroke: st.fill ? null : src.color,
                strokeWidth: st.strokeWidth,
                radius: 0,
                d: st.d,
                pathLocal: true,
                filters: st.filter
              } as unknown as SceneNode;
              painted = { ...painted, nodes: [...painted.nodes, node] };
              count++;
            }
          }
          next = painted;
          summary =
            summary +
            ' Мазков по референсу: ' +
            count +
            '. Цвета взяты из палитры: ' +
            analysis.palette
              .slice(0, 5)
              .map((p) => p.color)
              .join(', ') +
            '.';
        } else {
          // Карта ценностей: тон по зонам — чтобы брать цвет, а не угадывать.
          const zones: string[] = [];
          for (let zy = 0; zy < 3; zy++) {
            for (let zx = 0; zx < 3; zx++) {
              const cells: string[] = [];
              let sum = 0;
              for (let y = zy * 12; y < zy * 12 + 12; y++) {
                for (let x = zx * 8; x < zx * 8 + 8; x++) {
                  const c = analysis.grid[y]?.[x];
                  if (!c) continue;
                  cells.push(c.color);
                  sum += c.value;
                }
              }
              if (!cells.length) continue;
              const avg = sum / cells.length;
              const hue =
                avg > 0.66
                  ? 'светлая'
                  : avg > 0.33
                    ? 'средняя'
                    : 'тёмная';
              zones.push(
                'зона ' +
                (zy * 3 + zx + 1) +
                ': ' +
                hue +
                ' (' +
                cells[Math.floor(cells.length / 2)] +
                ')'
              );
            }
          }
          summary =
            summary +
            ' Палитра: ' +
            analysis.palette
              .slice(0, 8)
              .map((p) => p.color + ' (' + p.count + ')')
              .join(', ') +
            '. Тон по зонам: ' +
            zones.join('; ') +
            '.';
        }
      } catch (err) {
        summary = summary + ' Референс разобрать не вышло: ' + ((err as Error)?.message ?? 'ошибка');
      }
    }
  }

  return { doc: next, summary, target: res.target, nodeId: res.nodeId };
}
/** Запрос к модели с инструментами: локальная идёт в локальную панель, облачная — к MiniMax. */
async function toolsChat(
  messages: { role: string; content: string | null | unknown[]; tool_calls?: unknown[]; tool_call_id?: string }[],
  model: string,
  key: string,
  tools: { type?: string; name?: string; description?: string; parameters?: unknown; function?: { name: string; description: string; parameters: unknown } }[],
  onDelta?: (t: string) => void,
  onReasoning?: (t: string) => void,
  reasoning?: ReasoningLevel,
  signal?: AbortSignal,
  agent?: string,
  sessionId?: string,
  onNote?: (text: string) => void
): Promise<{ text: string; thinking: string; toolCalls: { id: string; name: string; input: Record<string, unknown> }[] }> {
  if (isLocalModel(model)) {
    return api.directLocalToolsChat(messages, model, tools, onDelta, onReasoning, { signal, agent, onNote });
  }
  if (isBridgeModel(model)) {
    return api.directBridgeToolsChat(messages, model, tools, onDelta, onReasoning, { signal, agent });
  }
  const provider = providerOfModel(model);
  const providerKey = getProviderKey(provider) || key;
  if (provider === 'minimax') {
    return api.directMiniMaxToolsChat(
      messages,
      modelNativeName(model),
      providerKey,
      tools,
      onDelta,
      onReasoning,
      { reasoning, signal, agent }
    );
  }
  if (provider === 'anthropic') {
    throw new Error('Модели Anthropic работают через Anthropic-протокол — выбери их заново');
  }
  return api.directOpenAICompatToolsChat(
    provider,
    messages,
    modelNativeName(model),
    providerKey,
    tools,
    onDelta,
    onReasoning,
    { reasoning, signal, agent, sessionId }
  );
}

async function runOneNative(
  persona: Persona,
  opts: AgentRunOptions,
  startDoc: Document,
  maxSteps: number,
  prev: { name: string; text: string; steps: number }[],
  board?: SwarmBoard
): Promise<AgentRun> {
  const steps: AgentStep[] = [];
  let doc = startDoc;
  let text = '';
  let lastSignature = '';
  let repeatCount = 0;
  const provider = providerOfModel(opts.model);
  const key = getProviderKey(provider);
  const allSchemas = agentToolSchemas(!opts.isSubagent && opts.multitask !== false, opts.branching !== 'off');
  // Запрос для отбора инструментов — весь чат: набор схем не должен меняться от реплики к реплике.
  const taskQuery = historyQueryOf(opts.messages);

  const prevReport = prev.length
    ? '\n\nУже сделали другие агенты: ' + prev.map((p) => p.name + ' (' + p.steps + ' правок)').join(', ')
    : '';

  // Схемы фиксируем на весь запрос и на весь чат: стабильный префикс инструментов кэшируется провайдером.
  const strict = strictBranching(opts.branching, opts.model, opts.forkDepth ?? 0);
  const pickedSchemas = opts.schemasOverride ?? pickAgentSchemas(allSchemas, taskQuery, wantsBlockTools(startDoc, taskQuery));
  const runSchemas = withoutDirectResearch(pickedSchemas, strict);
  const toolNames = runSchemas.map((s) => fitToolName(s));
  // Система одна на весь чат и на все шаги запуска; лист берём стартовый, чтобы смена режима
  // листа посреди задачи не переписывала начало запроса.
  const systemText = opts.systemOverride ?? systemPromptFor(persona, startDoc, toolNames, prevReport, '', strict);
  const windowTokens = opts.windowTokens ?? CONTEXT_WINDOW_TOKENS;

  const messages: { role: string; content: string | AnthropicBlock[] }[] = [
    ...opts.messages.map((m): { role: string; content: string | AnthropicBlock[] } => ({
      role: m.role,
      content:
        typeof m.content === 'string' ? m.content : (m.content as unknown as AnthropicBlock[])
    }))
  ];
  // Сабагент: получает тот же системный промпт, схемы и переписку основного агента,
  // поэтому префикс запроса совпадает и провайдер отдаёт его из кэша.
  const runSubagent = opts.isSubagent
    ? undefined
    : async (task: string, role: string): Promise<{ summary: string; doc?: Document }> => {
        opts.onNotice?.(persona.name, 'Сабагент получил задачу: ' + task.slice(0, 140));
        const prefix = messages.slice(0, Math.max(0, messages.length - 1)).map((m) => ({ ...m }));
        const taskMessage = {
          role: 'user',
          content:
            'Задача от основного агента:\n' +
            task +
            (role ? '\nРоль: ' + role + '.' : '') +
            '\nВыполни задачу инструментами и верни короткий отчёт: что сделано и что важно знать дальше.'
        };
        const subOpts: AgentRunOptions = {
          ...opts,
          // Префикс — слепок Anthropic-переписки основного агента (как есть, ради кэша).
          messages: [...prefix, taskMessage] as unknown as AgentMessage[],
          personas: [persona],
          doc: startDoc,
          isSubagent: true,
          multitask: false,
          windowTokens: SUBAGENT_CONTEXT_TOKENS,
          systemOverride: systemText,
          schemasOverride: runSchemas,
          onDelta: undefined,
          onReasoning: undefined,
          onAsk: undefined,
          runSubagent: undefined
        };
        const res = await runPersonaLadder(
          persona,
          subOpts,
          board ? board.read() : doc,
          maxSteps,
          [],
          board
        );
        const nextDoc = board ? board.read() : res.doc;
        const report = (res.text || '').trim();
        return {
          doc: nextDoc,
          summary:
            'Сабагент выполнил задачу за ' +
            res.steps.length +
            ' шагов. Отчёт: ' +
            (report ? report.slice(0, 4000) : '(без текста — смотри правки на доске)')
        };
      };
  const runBranch = opts.branching === 'off' ? undefined : makeBranchRunner(persona, opts, startDoc, () => (board ? board.read() : doc), pickedSchemas, maxSteps, board);
  const runWorker = opts.runWorker ?? makeWorkerRunner(persona, opts, () => (board ? board.read() : doc), board);
  if (!opts.quickHub) opts.quickHub = createQuickHub();
  const loopOpts: AgentRunOptions = { ...opts, runSubagent, runBranch, runWorker };
  const checkpointSummarize = checkpointSummarizer(opts);
  let cpStep = 0;

  let finished = false;
  for (let step = 0; step < maxSteps; step++) {
    if (opts.shouldStop?.()) break;
    await opts.waitResume?.();
    if (opts.shouldStop?.()) break;
    if (board) doc = board.read();
    // Пользователь написал, пока агент работал: в Anthropic-переписке реплика
    // дописывается текстовым блоком в конец (к последнему user-сообщению, чтобы роли чередовались).
    for (const t of opts.takeUserMessages?.() ?? []) {
      const block: AnthropicBlock = { type: 'text', text: t };
      const lastMsg = messages[messages.length - 1];
      if (lastMsg && lastMsg.role === 'user') {
        if (typeof lastMsg.content === 'string') {
          lastMsg.content = lastMsg.content ? [{ type: 'text', text: lastMsg.content }, block] : [block];
        } else {
          lastMsg.content = [...lastMsg.content, block];
        }
      } else {
        messages.push({ role: 'user', content: [block] });
      }
    }
    for (const q of takeQuickResults(opts)) {
      const qBlock: AnthropicBlock = { type: 'text', text: q };
      const lastQ = messages[messages.length - 1];
      if (lastQ && lastQ.role === 'user') {
        if (typeof lastQ.content === 'string') {
          lastQ.content = lastQ.content ? [{ type: 'text', text: lastQ.content }, qBlock] : [qBlock];
        } else {
          lastQ.content = [...lastQ.content, qBlock];
        }
      } else {
        messages.push({ role: 'user', content: [qBlock] });
      }
    }
    // Умный контекст: старую часть не просто отбрасываем, а сжимаем в контрольную точку.
    // Срабатывает по объёму окна или постепенно по шагам (каждые STEP_CHECKPOINT_EVERY
    // шагов) — задача остаётся «в голове» агента, а контекст не раздувается.
    if (!opts.isSubagent) {
      const ratioNow = contextRatio(messages, { system: systemText, tools: runSchemas, windowTokens });
      const cp = await buildCheckpoint(messages, {
        windowTokens,
        system: systemText,
        tools: runSchemas,
        summarize: checkpointSummarize,
        signal: opts.signal,
        force: step - cpStep >= STEP_CHECKPOINT_EVERY,
        keepRecent: 8,
        minCompressTokens: 2500
      });
      if (cp.changed) {
        messages.splice(0, messages.length, ...(cp.messages as unknown as typeof messages));
        cpStep = step;
        opts.onCheckpoint?.(cp.checkpoint);
        opts.onNotice?.(
          persona.name,
          (cp.plan.stepBased
            ? 'Постепенный саммарайз (шаг ' + step + '): '
            : 'Окно контекста ' + Math.round(windowTokens / 1000) + 'k: ') +
            cp.plan.compressCount +
            ' сообщ. вырезано из контекста и сжато в контрольную точку' +
            (cp.plan.stepBased ? ', задача сохранена' : ' (занято было ' + Math.round(cp.plan.ratio * 100) + '%)') +
            '.'
        );
      } else if (cp.plan.needed || ratioNow >= 0.85) {
        // Суммаризатор не ответил — аварийно поджимаем старые результаты, чтобы не упасть по окну.
        const mc = microCompact(messages, { keepRecent: 8, maxToolChars: 700, maxTextChars: 2600 });
        if (mc.changed) {
          messages.splice(0, messages.length, ...(mc.messages as unknown as typeof messages));
          opts.onNotice?.(
            persona.name,
            'Сводка не получилась — старые результаты поджаты без выжимки (' +
              mc.trimmed +
              ' сообщ., ~' +
              Math.round(mc.savedChars / 3.2) +
              ' ток. сэкономлено).'
          );
        }
      }
    }
    // История только дописывается в конец — прошлые шаги не переписываем, иначе
    // провайдер перестаёт находить кэшированный префикс (за окном 200k сторожит fitContextWindow).
    const fit = fitContextWindow(messages, { system: systemText, tools: runSchemas, maxTokens: windowTokens });
    if (fit.trimmed) {
      messages.splice(0, messages.length, ...fit.messages);
      opts.onNotice?.(
        persona.name,
        'Окно контекста ' + Math.round(windowTokens / 1000) + 'k: убрана старая половина переписки (' + fit.dropped + ' сообщ.), окно сдвинуто.'
      );
    }
    const stepSchemas = runSchemas;

    let reply: Awaited<ReturnType<typeof api.directAnthropicChat>>;
    // Нативный MiniMax с function calling: используется, когда Anthropic-эндпоинт
    // не отдаёт вызовы инструментов (модель отвечает текстом).
    const nativeMiniMaxReply = async (): Promise<Awaited<ReturnType<typeof api.directAnthropicChat>>> => {
      const openAITools = stepSchemas.map((s) => ({
        type: 'function' as const,
        function: { name: s.name, description: s.description, parameters: s.input_schema }
      }));
      const openAIMessages = messages.map((m) => ({
        role: m.role,
        content:
          typeof m.content === 'string'
            ? m.content
            : (
                m.content as unknown as { type?: string; text?: string; name?: string }[]
              )
                .map((b) => (b.type === 'text' ? String(b.text ?? '') : b.type === 'tool_use' ? '[вызов ' + (b.name ?? '') + ']' : ''))
                .filter(Boolean)
                .join('\n')
      }));
      const native = await api.directMiniMaxToolsChat(
        openAIMessages as unknown as { role: string; content: string | null | unknown[] }[],
        modelNativeName(opts.model),
        key,
        openAITools as unknown as {
          type?: string;
          name?: string;
          description?: string;
          parameters?: unknown;
          function?: { name: string; description: string; parameters: unknown };
        }[],
        (d) => opts.onDelta?.(persona.name, d),
        (r) => opts.onReasoning?.(persona.name, r),
        { reasoning: opts.reasoning, signal: opts.signal, agent: persona.name }
      );
      return { text: native.text, thinking: native.thinking, toolCalls: native.toolCalls, content: [] };
    };
    const useNativeTools = provider === 'minimax' && !!key && MINIMAX_NATIVE_TOOLS.has(provider);
    if (useNativeTools) {
      reply = await nativeMiniMaxReply();
    } else {
    try {
      reply = await api.directAnthropicChat(
        messages,
        systemText,
        opts.model,
        key,
        stepSchemas,
        (d) => opts.onDelta?.(persona.name, d),
        (r) => opts.onReasoning?.(persona.name, r),
        { reasoning: opts.reasoning, signal: opts.signal, agent: persona.name }
      );
    } catch (err) {
      if (opts.shouldStop?.() || opts.signal?.aborted) break;
      const msg = ((err as Error)?.message ?? '').toLowerCase();
      if (imageChannel.get(opts.model) !== false && /image|изображен/.test(msg)) {
        // модель не принимает картинки — дальше шлём без них
        imageChannel.set(opts.model, false);
        const cleaned = messages.map((m): { role: string; content: string | AnthropicBlock[] } => {
          if (!Array.isArray(m.content)) return m;
          const rest = m.content.filter((b) => b.type !== 'image');
          return { ...m, content: rest.length ? rest : '[изображение не передано: модель не принимает картинки]' };
        });
        // Без картинок идём дальше по этой же истории, чтобы каждый следующий шаг не упирался в ту же ошибку.
        messages.splice(0, messages.length, ...cleaned);
        reply = await api.directAnthropicChat(
          messages,
          systemText,
          opts.model,
          key,
          stepSchemas,
          (d) => opts.onDelta?.(persona.name, d),
          (r) => opts.onReasoning?.(persona.name, r),
          { reasoning: opts.reasoning, signal: opts.signal, agent: persona.name }
        );
      } else {
        throw err;
      }
    }
    }
    if (opts.shouldStop?.() || opts.signal?.aborted) break;

    let calls = reply.toolCalls;
    // Спасение: Anthropic-совместимый эндпоинт MiniMax иногда отвечает текстом и не вызывает
    // инструменты. Пробуем нативный MiniMax-эндпоинт с function calling — там вызовы приходят.
    // Проверяем это на первом шаге хода, чтобы не тратить лишний запрос зря.
    if (
      !calls.length &&
      provider === 'minimax' &&
      !!key &&
      !opts.signal?.aborted &&
      (steps.length === 0 || MINIMAX_NATIVE_TOOLS.has(provider))
    ) {
      try {
        const native = await nativeMiniMaxReply();
        if (native.toolCalls.length) {
          // Провайдер не отдаёт вызовы в Anthropic-протоколе — дальше идём нативным путём.
          MINIMAX_NATIVE_TOOLS.add(provider);
          reply = {
            ...reply,
            text: reply.text || native.text,
            thinking: reply.thinking || native.thinking,
            toolCalls: native.toolCalls
          };
          calls = reply.toolCalls;
        }
      } catch (err) {
        captureAgentError({
          source: 'model',
          model: opts.model,
          message: 'Запасной вызов MiniMax не удался: ' + String((err as Error)?.message || err)
        });
      }
    }
    if (!calls.length) {
      // модель написала вызовы текстом (или в размышлениях) — разбираем и исполняем
      const parsed = parseToolCalls(reply.text).length
        ? parseToolCalls(reply.text)
        : parseToolCalls(reply.thinking ?? '');
      if (parsed.length) {
        calls = parsed.map((c, i) => ({ id: 'text_' + i, name: c.tool, input: c.args }));
      }
    }
    if (!calls.length) {
      const qReady = await quickWaitAtFinish(opts);
      if (qReady.length) {
        const qBlocks = qReady.map((q) => ({ type: 'text', text: q + '\n\nТеперь дай итоговый ответ с учётом результата поиска.' }) as AnthropicBlock);
        const lastQ = messages[messages.length - 1];
        if (lastQ && lastQ.role === 'user') {
          lastQ.content = typeof lastQ.content === 'string' ? [{ type: 'text', text: lastQ.content }, ...qBlocks] : [...lastQ.content, ...qBlocks];
        } else {
          messages.push({ role: 'user', content: qBlocks });
        }
        continue;
      }
      text = reply.text;
      finished = true;
      break;
    }
    // Повтор одного и того же вызова без изменений — выходим, чтобы не крутиться бесконечно.
    const signature = calls.map((c) => c.name + ':' + JSON.stringify(c.input ?? {})).join('|');
    const repeats = signature === lastSignature ? repeatCount + 1 : 0;
    lastSignature = signature;
    repeatCount = repeats;
    if (repeats >= 2) {
      const visible = (reply.text ?? '').trim();
      text =
        visible ||
        'Модель повторяет один и тот же вызов без изменений — остановился, чтобы не зациклиться. Попробуй переформулировать задачу.';
      break;
    }
    if ((reply.text ?? '').trim()) opts.onTurnText?.(persona.name, reply.text ?? '');

    const assistant: AnthropicBlock[] = [];
    if (reply.text) assistant.push({ type: 'text', text: reply.text });
    const storedCall = (b: { type: 'tool_use'; id?: string; name?: string; input?: unknown }): AnthropicBlock => ({
      type: 'tool_use',
      id: b.id,
      name: b.name,
      input: compactCallArgs((b.input ?? {}) as Record<string, unknown>)
    });
    assistant.push(
      ...reply.content.filter((b) => b.type === 'tool_use').map((b) => storedCall(b as { type: 'tool_use'; id?: string; name?: string; input?: unknown })),
      ...calls.filter((c) => !reply.content.some((b) => b.type === 'tool_use' && b.id === c.id)).map((c) => storedCall({ type: 'tool_use', id: c.id, name: c.name, input: c.input }))
    );
    messages.push({ role: 'assistant', content: assistant });

    const results: AnthropicBlock[] = [];
    let shot: string | null = null;
    if (canBatchCalls(calls, opts.model, opts.branching)) {
      // Батч: веер research-веток или читающие инструменты — все идут разом, результаты в порядке вызовов.
      const runs = await Promise.all(
        calls.map((call) => runToolStep(board, doc, persona, call.name, call.input ?? {}, loopOpts, steps, true))
      );
      for (let i = 0; i < calls.length; i++) {
        doc = runs[i].doc;
        results.push({ type: 'tool_result', tool_use_id: calls[i].id, content: runs[i].summary });
      }
      messages.push({ role: 'user', content: results });
      continue;
    }
    for (const call of calls) {
      const applied = await runToolStep(board, doc, persona, call.name, call.input ?? {}, loopOpts, steps, true);
      doc = applied.doc;
      const summary = applied.summary;
      results.push({
        type: 'tool_result',
        tool_use_id: call.id,
        content: summary
      });
      if ((call.name === 'computer' || call.name === 'replay' || call.name === 'batch') && applied.image) {
        const canSee = imageChannel.get(opts.model) !== false;
        if (canSee) {
          const mime = /^data:([^;]+);/.exec(applied.image)?.[1] ?? 'image/jpeg';
          const base64 = applied.image.slice(applied.image.indexOf(',') + 1);
          results.push({
            type: 'image',
            source: { type: 'base64', media_type: mime, data: base64 }
          } as unknown as AnthropicBlock);
        } else {
          results.push({
            type: 'tool_result',
            tool_use_id: call.id + '_note',
            content: 'Модель не принимает картинки — смотри окна через windows, а положение дел — через exec или описания пользователя.'
          } as unknown as AnthropicBlock);
        }
      }
      if (call.name === 'take_screenshot' && !shot && opts.captureShot) {
        shot = await opts.captureShot(shotRegion(call.input ?? {}));
        if (shot) {
          const canSee = imageChannel.get(opts.model) !== false;
          if (canSee) {
            const base64 = shot.split(',')[1] ?? '';
            results.push({
              type: 'image',
              source: { type: 'base64', media_type: 'image/png', data: base64 }
            } as unknown as AnthropicBlock);
          } else {
            results.push({
              type: 'tool_result',
              tool_use_id: call.id + '_note',
              content:
                'Изображение подготовлено, но эта модель не принимает картинки. ' +
                'Оценивай макет через render_preview (map/outline/text/sizes) и inspect_layout.'
            } as unknown as AnthropicBlock);
          }
          opts.onImage?.(persona.name, shot);
        }
      }
    }
    messages.push({ role: 'user', content: results });
  }

  text = await finalStepSummary(persona, opts, taskQuery, steps, text);
  // Слепок переписки для следующей реплики: инструменты и результаты шагов остаются
  // в истории как были отправлены — тогда префикс запроса совпадает и кэш попадает.
  const trace =
    finished && !opts.signal?.aborted && !opts.shouldStop?.()
      ? [...messages, { role: 'assistant', content: text }]
      : undefined;
  return { name: persona.name, text, steps, doc, trace };
}
async function runOneNativeOpenAI(
  persona: Persona,
  opts: AgentRunOptions,
  startDoc: Document,
  maxSteps: number,
  prev: { name: string; text: string; steps: number }[],
  board?: SwarmBoard
): Promise<{ name: string; text: string; steps: AgentStep[]; doc: Document }> {
  const steps: AgentStep[] = [];
  let doc = startDoc;
  let text = '';
  let lastSignature = '';
  let repeatCount = 0;
  let lastAnswer = '';
  const provider = providerOfModel(opts.model);
  const key = getProviderKey(provider);
  const allSchemas = agentToolSchemas(!opts.isSubagent && opts.multitask !== false, opts.branching !== 'off');
  const toOpenAITool = (s: AgentToolSchema) => ({
    type: 'function' as const,
    function: { name: s.name, description: s.description, parameters: s.input_schema }
  });
  const tools = allSchemas.map(toOpenAITool);
  // Локальная модель: узнаём её окно, чтобы упаковать в него запрос.
  const win = isLocalModel(opts.model) ? await localContextWindow(opts.model) : 0;
  const nodesCap = win ? ctxNodesCap(win) : 160;
  let packCtx = win;
  const taskQuery = historyQueryOf(opts.messages);

  // Набор схем фиксируем на весь чат — стабильный префикс кэшируется провайдером.
  const strict = strictBranching(opts.branching, opts.model, opts.forkDepth ?? 0);
  const pickedSchemasA = opts.schemasOverride ?? pickAgentSchemas(allSchemas, taskQuery, wantsBlockTools(startDoc, taskQuery));
  const runSchemasA = withoutDirectResearch(pickedSchemasA, strict);
  const runTools = runSchemasA.map(toOpenAITool);
  const toolNames = runTools.map((s) => fitToolName(s));
  const systemText = opts.systemOverride ?? systemPromptFor(persona, startDoc, toolNames, '', '', strict);
  const windowTokens = opts.windowTokens ?? CONTEXT_WINDOW_TOKENS;

  // Anthropic-блоки картинок переводим в OpenAI-формат (image_url).
  const toOpenAI = (
    m: AgentMessage
  ): { role: string; content: string | unknown[] } => {
    if (typeof m.content === 'string') return { role: m.role, content: m.content };
    // Слепок Anthropic-переписки (tool_use/tool_result) в запасном протоколе сворачиваем в текст.
    return {
      role: m.role,
      content: m.content.map((p) => {
        const b = p as { type?: string; text?: string; name?: string; content?: unknown; source?: { media_type?: string; data?: string } };
        if (b.type === 'text') return { type: 'text', text: b.text ?? '' };
        if (b.type === 'image' && b.source) {
          return {
            type: 'image_url',
            image_url: { url: 'data:' + b.source.media_type + ';base64,' + b.source.data }
          };
        }
        if (b.type === 'tool_use') return { type: 'text', text: '[вызов ' + (b.name ?? '') + ']' };
        if (b.type === 'tool_result') {
          return { type: 'text', text: '[результат: ' + (typeof b.content === 'string' ? b.content : '').slice(0, 400) + ']' };
        }
        return { type: 'text', text: '' };
      })
    };
  };
  const messages: { role: string; content: string | null | unknown[]; tool_calls?: unknown[]; tool_call_id?: string }[] = [
    { role: 'system', content: systemText },
    ...opts.messages.map(toOpenAI)
  ];
  let baseLen = messages.length;
  let keeper = makeStepKeeper(messages, baseLen);

  // Сабагент в OpenAI-протоколе: тот же префикс (система + схемы + переписка), своё окно 200k.
  const runSubagent = opts.isSubagent
    ? undefined
    : async (task: string, role: string): Promise<{ summary: string; doc?: Document }> => {
        opts.onNotice?.(persona.name, 'Сабагент получил задачу: ' + task.slice(0, 140));
        const taskMessage: AgentMessage = {
          role: 'user',
          content:
            'Задача от основного агента:\n' +
            task +
            (role ? '\nРоль: ' + role + '.' : '') +
            '\nВыполни задачу инструментами и верни короткий отчёт: что сделано и что важно знать дальше.'
        };
        const subOpts: AgentRunOptions = {
          ...opts,
          messages: [...opts.messages, taskMessage],
          personas: [persona],
          doc: startDoc,
          isSubagent: true,
          multitask: false,
          windowTokens: SUBAGENT_CONTEXT_TOKENS,
          systemOverride: systemText,
          schemasOverride: runSchemasA,
          onDelta: undefined,
          onReasoning: undefined,
          onAsk: undefined,
          runSubagent: undefined
        };
        const res = await runPersonaLadder(
          persona,
          subOpts,
          board ? board.read() : doc,
          maxSteps,
          [],
          board
        );
        const nextDoc = board ? board.read() : res.doc;
        const report = (res.text || '').trim();
        return {
          doc: nextDoc,
          summary:
            'Сабагент выполнил задачу за ' +
            res.steps.length +
            ' шагов. Отчёт: ' +
            (report ? report.slice(0, 4000) : '(без текста — смотри правки на доске)')
        };
      };
  const runBranch = opts.branching === 'off' ? undefined : makeBranchRunner(persona, opts, startDoc, () => (board ? board.read() : doc), pickedSchemasA, maxSteps, board);
  const runWorker = opts.runWorker ?? makeWorkerRunner(persona, opts, () => (board ? board.read() : doc), board);
  if (!opts.quickHub) opts.quickHub = createQuickHub();
  const loopOpts: AgentRunOptions = { ...opts, runSubagent, runBranch, runWorker };
  const checkpointSummarize = checkpointSummarizer(opts);
  let cpStep = 0;

  for (let step = 0; step < maxSteps; step++) {
    if (opts.shouldStop?.()) break;
    await opts.waitResume?.();
    if (opts.shouldStop?.()) break;
    if (board) doc = board.read();
    // Пользователь написал, пока агент работал: реплика встаёт в переписку до следующего шага.
    for (const t of opts.takeUserMessages?.() ?? []) messages.push({ role: 'user', content: t });
    for (const q of takeQuickResults(opts)) {
      messages.push({ role: 'user', content: q });
    }
    // Умный контекст (не локальная модель): старую часть не отбрасываем, а сжимаем
    // в контрольную точку — по объёму окна или постепенно по шагам.
    if (!win && !opts.isSubagent) {
      const histFit = messages.slice(1) as unknown as FitMessageLike[];
      const ratioNow = contextRatio(histFit, {
        system: systemText,
        tools: runTools as unknown as FitToolLike[],
        windowTokens
      });
      const cp = await buildCheckpoint(messages.slice(1) as unknown as FitMessageLike[], {
        windowTokens,
        system: systemText,
        tools: runTools as unknown as FitToolLike[],
        summarize: checkpointSummarize,
        signal: opts.signal,
        force: step - cpStep >= STEP_CHECKPOINT_EVERY,
        keepRecent: 8,
        minCompressTokens: 2500
      });
      if (cp.changed) {
        const head = messages[0];
        messages.splice(0, messages.length, head, ...(cp.messages as unknown as typeof messages));
        baseLen = messages.length;
        keeper = makeStepKeeper(messages, baseLen);
        cpStep = step;
        opts.onCheckpoint?.(cp.checkpoint);
        opts.onNotice?.(
          persona.name,
          (cp.plan.stepBased
            ? 'Постепенный саммарайз (шаг ' + step + '): '
            : 'Окно контекста ' + Math.round(windowTokens / 1000) + 'k: ') +
            cp.plan.compressCount +
            ' сообщ. вырезано из контекста и сжато в контрольную точку' +
            (cp.plan.stepBased ? ', задача сохранена' : ' (занято было ' + Math.round(cp.plan.ratio * 100) + '%)') +
            '.'
        );
      } else if (cp.plan.needed || ratioNow >= 0.85) {
        // Суммаризатор не ответил — аварийно поджимаем старые результаты, чтобы не упасть по окну.
        const mc = microCompact(histFit, { keepRecent: 8, maxToolChars: 700, maxTextChars: 2600 });
        if (mc.changed) {
          messages.splice(1, messages.length - 1, ...(mc.messages as unknown as typeof messages));
          baseLen = messages.length;
          keeper = makeStepKeeper(messages, baseLen);
          opts.onNotice?.(
            persona.name,
            'Сводка не получилась — старые результаты поджаты без выжимки (' +
              mc.trimmed +
              ' сообщ., ~' +
              Math.round(mc.savedChars / 3.2) +
              ' ток. сэкономлено).'
          );
        }
      }
    }
    // Ужимаем старые шаги только локальной модели (у неё маленькое окно). Облачной
    // истории только дописываются в конец — так префикс совпадает с прошлым шагом и кэш попадает.
    if (win) {
      keeper.mark();
      keeper.prune();
      trimOldSteps(messages, keeper.oldBefore(), 1200, 2000, 1200, baseLen);
    }
    // Окно 200k: приблизились к пределу — старая половина переписки отбрасывается.
    const fit = fitContextWindow(messages.slice(1) as typeof messages, {
      system: systemText,
      tools: runTools,
      maxTokens: windowTokens
    });
    if (fit.trimmed) {
      messages.splice(0, messages.length, messages[0], ...fit.messages);
      baseLen = messages.length;
      keeper = makeStepKeeper(messages, baseLen);
      opts.onNotice?.(
        persona.name,
        'Окно контекста ' + Math.round(windowTokens / 1000) + 'k: убрана старая половина переписки (' + fit.dropped + ' сообщ.), окно сдвинуто.'
      );
    }
    // Локальная модель: запрос должен поместиться в её окно — отбираем инструменты,
    // обрезаем результаты и сжимаем старую историю в сводку.
    let stepTools = win ? tools : runTools;
    if (win) {
      const packed = await packContext({
        ctx: packCtx,
        messages,
        tools,
        query: taskQuery,
        recentTools: steps.slice(-4).map((st) => st.tool),
        model: opts.model,
        signal: opts.signal,
        onNotice: opts.onNotice ? (t) => opts.onNotice!(persona.name, t) : undefined
      });
      stepTools = packed.tools as typeof tools;
      if (packed.changed) messages.splice(0, messages.length, ...(packed.messages as unknown as typeof messages));
    }
    // Шаблоны слабых моделей требуют ровно одно системное сообщение в начале.
    if (isLocalModel(opts.model)) messages.splice(0, messages.length, ...normalizeLocalMessages(messages));
    let reply: Awaited<ReturnType<typeof api.directMiniMaxToolsChat>>;
    try {
      reply = await toolsChat(messages, opts.model, key, stepTools,
        (d) => opts.onDelta?.(persona.name, d),
        (r) => opts.onReasoning?.(persona.name, r),
        opts.reasoning,
        opts.signal,
        persona.name,
        opts.sessionId,
        (t) => opts.onNotice?.(persona.name, t)
      );
    } catch (err) {
      if (opts.shouldStop?.() || opts.signal?.aborted) break;
      const msg = ((err as Error)?.message ?? '').toLowerCase();
      if (isLocalModel(opts.model) && packCtx > 2048 && isContextOverflowError(err)) {
        // Движок не принял запрос по окну — ужимаем ещё сильнее и повторяем шаг.
        packCtx = Math.max(2048, Math.floor(packCtx * 0.7));
        continue;
      }
      if (imageChannel.get(opts.model) !== false && /image|изображен/.test(msg)) {
        // Модель не принимает картинки — убираем их из истории и продолжаем без них.
        imageChannel.set(opts.model, false);
        for (let i = messages.length - 1; i >= 0; i--) {
          if (Array.isArray(messages[i].content)) {
            const textParts = (messages[i].content as unknown[])
              .map((p) =>
                p && typeof p === 'object' && (p as { type?: string }).type === 'text'
                  ? String((p as { text?: string }).text ?? '')
                  : ''
              )
              .join(' ')
              .trim();
            messages[i] = {
              ...messages[i],
              content: textParts || 'Снимок доски (изображение недоступно).'
            };
          }
        }
        reply = await toolsChat(messages, opts.model, key, stepTools,
          (d) => opts.onDelta?.(persona.name, d),
          (r) => opts.onReasoning?.(persona.name, r),
          opts.reasoning,
          opts.signal,
          persona.name,
          opts.sessionId,
          (t) => opts.onNotice?.(persona.name, t)
        );
      } else {
        throw err;
      }
    }
    if (opts.shouldStop?.() || opts.signal?.aborted) break;
    lastAnswer = reply.text ?? '';
    let calls = reply.toolCalls;
    if (!calls.length) {
      // Слабая модель может прислать вызов инструмента текстом (в т.ч. в формате
      // OpenAI {"type":"function",…}) — разбираем его тем же толерантным парсером.
      const parsedFromText = parseToolCalls(reply.text);
      const parsed = parsedFromText.length ? parsedFromText : parseToolCalls(reply.thinking ?? '');
      if (parsed.length) {
        calls = parsed.map((c, i) => ({ id: 'text_' + i, name: c.tool, input: c.args }));
      }
    }
    // Третий раз подряд тот же вызов — стоп, чтобы не крутить один шаг до лимита.
    if (calls.length) {
      const sig = calls.map((c) => c.name + ':' + JSON.stringify(c.input ?? {})).join('|');
      const repeats = sig === lastSignature ? repeatCount + 1 : 0;
      lastSignature = sig;
      repeatCount = repeats;
      if (repeats >= 2) {
        text =
          stripToolBlocks(reply.text ?? '') ||
          'Модель повторяет один и тот же вызов без изменений — остановился, чтобы не зациклиться. Попробуй переформулировать задачу.';
        break;
      }
    }
    if (!calls.length) {
      const qReady = await quickWaitAtFinish(opts);
      if (qReady.length) {
        messages.push({ role: 'user', content: qReady.join('\n\n') + '\n\nТеперь дай итоговый ответ с учётом результата поиска.' });
        continue;
      }
      text = stripToolBlocks(reply.text ?? '');
      if (!text && (reply.text ?? '').trim()) {
        text = 'Не удалось разобрать ответ модели — попробуй переформулировать задачу или выбрать модель посильнее.';
      }
      break;
    }
    if ((reply.text ?? '').trim()) opts.onTurnText?.(persona.name, reply.text ?? '');
    const callBlocks = calls.map((c) => ({
      id: c.id,
      type: 'function',
      function: { name: c.name, arguments: JSON.stringify(compactCallArgs(c.input ?? {})) }
    }));
    messages.push({ role: 'assistant', content: reply.text || null, tool_calls: callBlocks });
    let shot: string | null = null;
    if (canBatchCalls(calls, opts.model, opts.branching)) {
      // Батч: веер research-веток или читающие инструменты — все идут разом, результаты в порядке вызовов.
      const runs = await Promise.all(
        calls.map((call) => runToolStep(board, doc, persona, call.name, call.input ?? {}, loopOpts, steps, true))
      );
      for (let i = 0; i < calls.length; i++) {
        doc = runs[i].doc;
        messages.push({ role: 'tool', tool_call_id: calls[i].id, content: runs[i].summary });
      }
      continue;
    }
    for (const call of calls) {
      const applied = await runToolStep(board, doc, persona, call.name, call.input ?? {}, loopOpts, steps, true);
      doc = applied.doc;
      if (call.name === 'take_screenshot' && !shot && opts.captureShot) {
        shot = await opts.captureShot(shotRegion(call.input ?? {}));
        if (shot) {
          const canSee = imageChannel.get(opts.model) !== false;
          if (canSee) {
            messages.push({
              role: 'tool',
              tool_call_id: call.id,
              content: applied.summary + ' Снимок доски — в следующем сообщении.'
            });
            messages.push({
              role: 'user',
              content: [
                { type: 'text', text: 'Снимок доски (реальный вид макета):' },
                { type: 'image_url', image_url: { url: shot } }
              ]
            });
          } else {
            messages.push({
              role: 'tool',
              tool_call_id: call.id,
              content:
                'Эта модель не принимает изображения — оценивай макет через render_preview (map/outline/text/sizes), view_canvas и inspect_layout.'
            });
          }
          opts.onImage?.(persona.name, shot);
          continue;
        }
      }
      if ((call.name === 'computer' || call.name === 'replay' || call.name === 'batch') && applied.image) {
        const canSee = imageChannel.get(opts.model) !== false;
        if (canSee) {
          messages.push({
            role: 'tool',
            tool_call_id: call.id,
            content: applied.summary + ' Снимок экрана — в следующем сообщении.'
          });
          messages.push({
            role: 'user',
            content: [
              { type: 'text', text: 'Снимок экрана (вид рабочего стола):' },
              { type: 'image_url', image_url: { url: applied.image } }
            ]
          });
        } else {
          messages.push({ role: 'tool', tool_call_id: call.id, content: applied.summary + ' (модель не видит картинки)' });
        }
        continue;
      }
      messages.push({ role: 'tool', tool_call_id: call.id, content: applied.summary });
    }
  }
  // Цикл упёрся в лимит шагов без итоговой реплики — покажем последний ответ модели.
  if (!text && lastAnswer) text = stripToolBlocks(lastAnswer);
  text = await finalStepSummary(persona, opts, taskQuery, steps, text);
  return { name: persona.name, text, steps, doc };
}
type AgentRun = {
  name: string;
  text: string;
  steps: AgentStep[];
  doc: Document;
  fallback?: string | null;
  trace?: { role: string; content: string | AnthropicBlock[] }[];
};

/** Финальный итог ветки/исполнителя: просим модель свести шаги, иначе — структурная выжимка шагов. */
async function finalStepSummary(
  persona: Persona,
  opts: AgentRunOptions,
  taskQuery: string,
  steps: AgentStep[],
  current: string
): Promise<string> {
  if (current) return current;
  if (!opts.finalSummary || !steps.length) return current || '';
  const digest = stepsDigest(steps, 5000);
  try {
    const sumConvo = [
      {
        role: 'system',
        content:
          'Ты — исполнитель задачи. Ниже ход работы и результаты шагов. Напиши краткий связный итог для вызывающего агента: ' +
          'что сделано, ключевые факты, пути файлов и ссылки, что осталось или не вышло. Только текст, без вызова инструментов.'
      },
      {
        role: 'user',
        content: 'Задача: ' + String(taskQuery ?? '').slice(0, 1500) + '\n\nХод работы:\n' + digest
      }
    ];
    const sumRaw = await callModel(sumConvo, opts.model, () => {}, () => {}, opts.reasoning, opts.signal, persona.name, opts.sessionId);
    const sumText = stripToolBlocks(sumRaw).trim();
    if (sumText) return sumText;
  } catch {
    /* ниже — структурная выжимка шагов */
  }
  return 'Итог не получен, выжимка шагов:\n' + digest;
}

/** Короткая выжимка шагов агента: что делал и что получил — запасной итог ветки и исполнителя. */
function stepsDigest(steps: AgentStep[], limit = 4000): string {
  const lines = steps.map((s, i) => {
    const a = (s.args ?? {}) as Record<string, unknown>;
    const label = String(a.label ?? '').replace(/\s+/g, ' ').trim();
    const hint = String(a.query ?? a.url ?? a.path ?? a.task ?? a.cmd ?? a.command ?? '').replace(/\s+/g, ' ').trim();
    const head = label || s.tool + (hint ? ': ' + hint.slice(0, 90) : '');
    const body = String(s.summary ?? '').replace(/\s+/g, ' ').trim().slice(0, 320);
    return i + 1 + '. ' + head + (body ? ' → ' + body : '');
  });
  const out = lines.join('\n');
  return out.length > limit ? out.slice(0, limit - 1).trimEnd() + '…' : out;
}

/** Лестница протоколов одного агента: Anthropic → MiniMax tools → текст → Pollinations. */
async function runPersonaLadder(
  persona: Persona,
  opts: AgentRunOptions,
  doc: Document,
  maxSteps: number,
  prev: { name: string; text: string; steps: number }[],
  board?: SwarmBoard
): Promise<AgentRun> {
  const local = isLocalModel(opts.model);
  const bridge = bridgeProvider(opts.model);
  // Antigravity CLI отвечает текстом без нативных вызовов инструментов — идём текстовым протоколом.
  const bridgeText = !!bridge && bridgeNeedsTextProtocol(bridge);
  const provider = providerOfModel(opts.model);
  const native =
    local ||
    (!!bridge && !bridgeText) ||
    (provider !== 'pollinations' && hasKeyForModel(opts.model));
  if (!native || bridgeText) return runOne(persona, opts, doc, maxSteps, prev, board);
  const errors: string[] = [];
  let res: AgentRun | null = null;
  let usedFree = false;
  // Остановка или отмена: не перебираем следующие протоколы, а выходим сразу.
  const stopped = () => !!opts.shouldStop?.() || !!opts.signal?.aborted;
  const done = (): AgentRun => ({ name: persona.name, text: '', steps: [], doc });
  if (stopped()) return done();
  if (bridge) {
    // Zed: облачные модели аккаунта по OpenAI-протоколу с инструментами.
    try {
      res = await runOneNativeOpenAI(persona, opts, doc, maxSteps, prev, board);
    } catch (err) {
      errors.push('Zed: ' + ((err as Error)?.message ?? 'ошибка'));
    }
    if (stopped()) return done();
    if (!res) {
      try {
        res = await runOne(persona, opts, doc, maxSteps, prev, board);
      } catch (err2) {
        errors.push('Текстовый протокол: ' + ((err2 as Error)?.message ?? 'ошибка'));
      }
    }
    if (stopped()) return done();
    if (!res) throw new Error(errors.join(' → '));
    return res;
  }
  if (local) {
    // локальный движок говорит по OpenAI-протоколу — сразу в него
    try {
      res = await runOneNativeOpenAI(persona, opts, doc, maxSteps, prev, board);
    } catch (err) {
      errors.push('Локальная модель: ' + ((err as Error)?.message ?? 'ошибка'));
    }
    if (stopped()) return done();
    if (!res) {
      try {
        res = await runOne(persona, opts, doc, maxSteps, prev, board);
      } catch (err2) {
        errors.push('Текстовый протокол: ' + ((err2 as Error)?.message ?? 'ошибка'));
      }
    }
    if (stopped()) return done();
    if (!res) throw new Error(errors.join(' → '));
    // Резервный протокол справился — это не ошибка для пользователя, плашку не показываем.
    return res;
  }
  if (provider === 'anthropic') {
    try {
      res = await runOneNative(persona, opts, doc, maxSteps, prev, board);
    } catch (err) {
      errors.push('Anthropic: ' + ((err as Error)?.message ?? 'ошибка'));
    }
    if (stopped()) return done();
    if (!res) {
      try {
        res = await runOne(persona, opts, doc, maxSteps, prev, board);
      } catch (err2) {
        errors.push('Текстовый протокол: ' + ((err2 as Error)?.message ?? 'ошибка'));
      }
    }
    if (!res) {
      try {
        res = await runOne(persona, { ...opts, model: 'pollinations/openai-fast' }, doc, maxSteps, prev, board);
        usedFree = true;
      } catch (err4) {
        if (stopped()) return done();
        errors.push('Pollinations: ' + ((err4 as Error)?.message ?? 'ошибка'));
        throw new Error(errors.join(' → '));
      }
    }
    if (stopped()) return done();
    return usedFree ? { ...res, fallback: 'pollinations' } : res;
  }
  if (provider !== 'minimax') {
    // OpenAI-совместимые провайдеры: OpenAI, Gemini, DeepSeek, OpenRouter, Groq, xAI, свой API.
    try {
      res = await runOneNativeOpenAI(persona, opts, doc, maxSteps, prev, board);
    } catch (err) {
      errors.push(providerTitle(provider) + ': ' + ((err as Error)?.message ?? 'ошибка'));
    }
    if (stopped()) return done();
    if (!res) {
      try {
        res = await runOne(persona, opts, doc, maxSteps, prev, board);
      } catch (err2) {
        errors.push('Текстовый протокол: ' + ((err2 as Error)?.message ?? 'ошибка'));
      }
    }
    if (!res) {
      try {
        res = await runOne(persona, { ...opts, model: 'pollinations/openai-fast' }, doc, maxSteps, prev, board);
        usedFree = true;
      } catch (err4) {
        if (stopped()) return done();
        errors.push('Pollinations: ' + ((err4 as Error)?.message ?? 'ошибка'));
        throw new Error(errors.join(' → '));
      }
    }
    if (stopped()) return done();
    return usedFree ? { ...res, fallback: 'pollinations' } : res;
  }
  try {
    res = await runOneNative(persona, opts, doc, maxSteps, prev, board);
  } catch (err) {
    errors.push('Anthropic-эндпоинт: ' + ((err as Error)?.message ?? 'ошибка'));
  }
  if (stopped()) return done();
  if (!res) {
    try {
      res = await runOneNativeOpenAI(persona, opts, doc, maxSteps, prev, board);
    } catch (err2) {
      errors.push('Нативный эндпоинт: ' + ((err2 as Error)?.message ?? 'ошибка'));
    }
  }
  if (stopped()) return done();
  if (!res) {
    try {
      res = await runOne(persona, opts, doc, maxSteps, prev, board);
    } catch (err3) {
      errors.push('Текстовый протокол: ' + ((err3 as Error)?.message ?? 'ошибка'));
    }
  }
  if (stopped()) return done();
  if (!res) {
    // сеть не дотягивается до MiniMax — отвечаем бесплатной моделью
    try {
      res = await runOne(persona, { ...opts, model: 'pollinations/openai-fast' }, doc, maxSteps, prev, board);
      usedFree = true;
    } catch (err4) {
      if (stopped()) return done();
      errors.push('Pollinations: ' + ((err4 as Error)?.message ?? 'ошибка'));
      throw new Error(errors.join(' → '));
    }
  }
  if (stopped()) return done();
  // Ответ получен (возможно, резервным протоколом или бесплатной моделью) — задача
  // завершена, ошибку в чат не выводим. О бесплатной модели скажет тихая пометка.
  return usedFree ? { ...res, fallback: 'pollinations' } : res;
}

/**
 * Запускает агента. В режиме мультитаска (по умолчанию для разговора) основной агент
 * держит окно 80k и сам запускает сабагентов через инструмент subagent: сабагент получает
 * тот же системный промпт, схемы и переписку (префикс запроса кэшируется) и работает в окне 200k.
 */
export async function runAgent(opts0: AgentRunOptions): Promise<AgentRunResult> {
  // По умолчанию шаги не ограничены: агент работает, пока не решит задачу,
  // его не остановят или модель не начнёт повторять один и тот же вызов.
  const maxSteps = opts0.maxSteps ?? Number.POSITIVE_INFINITY;
  // Свои инструменты — до старта агентов: они видны в схемах.
  await loadCustomTools();
  // Контекстом агента не кормим: полная инструкция уходит только в начале чата,
  // остальное (доска, проекты, кит, dev) он читает сам инструментами, если нужно.
  const multitask = opts0.multitask !== false;
  const opts: AgentRunOptions = {
    ...opts0,
    multitask,
    windowTokens: opts0.windowTokens ?? (multitask ? MAIN_CONTEXT_TOKENS : CONTEXT_WINDOW_TOKENS),
    forkDepth: opts0.forkDepth ?? 0,
    forkState: opts0.forkState ?? newBranchState(),
    personas: opts0.personas?.length ? opts0.personas : [PERSONAS[0]]
  };
  // Фоновые мини-агенты: общий хаб на весь ход; результат, не успевший попасть в ход,
  // доставляется отдельным сообщением через onQuickResult.
  if (!opts.quickHub) opts.quickHub = createQuickHub();
  if (opts0.onQuickResult) opts.quickHub.onDone = opts0.onQuickResult;
  const personas = opts.personas?.length ? opts.personas : [PERSONAS[0]];
  const agents: { name: string; text: string; steps: AgentStep[] }[] = [];
  let doc = opts.doc;
  let fallback: string | null = null;
  let trace: { role: string; content: string | AnthropicBlock[] }[] | undefined;

  // болтовня и короткие реакции («Круто», «Спасибо») — отвечаем текстом,
  // без инструментов, без состояния доски и без инструкций — запрос крошечный.
  const lastUser = [...opts.messages].reverse().find((m) => m.role === 'user');
  let prevAssistant = '';
  for (let i = opts.messages.length - 1; i >= 0; i--) {
    if (opts.messages[i].role === 'assistant') { prevAssistant = plainContent(opts.messages[i].content); break; }
  }
  if (!opts.noChitChat && lastUser && isSmallTalk(plainContent(lastUser.content), prevAssistant)) {
    return runChitChat(opts);
  }

  try {
    for (const persona of personas) {
      if (opts.shouldStop?.() || opts.signal?.aborted) break;
      const prev = agents.map((a) => ({ name: a.name, text: a.text, steps: a.steps.length }));
      const res = await runPersonaLadder(persona, opts, doc, maxSteps, prev);
      doc = res.doc;
      if (res.fallback) fallback = res.fallback;
      trace = res.trace;
      agents.push({ name: res.name, text: res.text, steps: res.steps });
      opts.onAgentDone?.(res.name);
    }
  } finally {
    // Ход закончен: неиспользованные результаты фоновых мини-агентов уйдут в чат отдельно.
    closeQuickHub(opts.quickHub);
  }

  return { agents, doc, fallback, trace };
}

/** Поддержка старого формата: модель вернула {"ops":[...]}. */
function parseLegacyOps(text: string): PanelOp[] {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return [];
  try {
    const parsed = JSON.parse(text.slice(start, end + 1)) as { ops?: unknown };
    if (parsed && Array.isArray(parsed.ops)) return parsed.ops as PanelOp[];
  } catch {
    /* не JSON */
  }
  return [];
}

function describeLegacy(op: PanelOp): string {
  const o = op as unknown as Record<string, unknown>;
  if (op.op === 'add_node') {
    const node = o.node as { name?: string; type?: string } | undefined;
    return 'Создан узел «' + (node?.name ?? node?.type ?? '') + '».';
  }
  return String(op.op);
}
