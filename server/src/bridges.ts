/**
 * Мосты к бесплатным моделям Antigravity (CLI agy) и Zed (облачные модели
 * по токену аккаунта Zed). Всё работает на машине человека, рядом с панелью.
 */
import { spawn, execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ZED_ENDPOINT,
  ZED_MODELS_FALLBACK,
  ZED_MODELS_URL,
  ZED_VERSION,
  buildAgyPrompt,
  buildZedEnvelope,
  createAgyStreamConverter,
  createZedStreamConverter,
  normalizeZedCatalog,
  normalizeZedModelId,
  parseAgyModels,
  zedModelLabel,
  agyModelLabel,
  type AgyModel,
  type ZedModelInfo
} from '@panel/core';

export interface BridgeModelEntry {
  /** Готовый id для выбора модели: «antigravity/gemini-helium» или «zed/gpt-5.5». */
  key: string;
  /** Чистое имя модели у провайдера. */
  id: string;
  name: string;
  note?: string;
  provider?: string;
}

export interface BridgeProviderStatus {
  id: 'antigravity' | 'zed';
  title: string;
  available: boolean;
  note: string;
  models: BridgeModelEntry[];
}

export interface BridgeStatus {
  providers: BridgeProviderStatus[];
  /** Все модели мостов, готовые для списка выбора. */
  models: string[];
}

/* ---------------- общие утилиты ---------------- */

function runCapture(
  cmd: string,
  args: string[],
  opts: { timeout?: number; maxBuffer?: number } = {}
): Promise<{ ok: boolean; code: number | null; stdout: string; stderr: string; error?: NodeJS.ErrnoException }> {
  return new Promise((resolve) => {
    execFile(
      cmd,
      args,
      { timeout: opts.timeout ?? 15000, maxBuffer: opts.maxBuffer ?? 4 * 1024 * 1024, windowsHide: true, env: process.env },
      (err, stdout, stderr) => {
        const e = err as (NodeJS.ErrnoException & { code?: number | string }) | null;
        resolve({
          ok: !err,
          code: err ? (typeof e?.code === 'number' ? e.code : 1) : 0,
          stdout: String(stdout ?? ''),
          stderr: String(stderr ?? ''),
          ...(e && typeof e.code === 'string' ? { error: e } : {})
        });
      }
    );
  });
}

const firstLine = (text: string): string =>
  String(text ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find(Boolean) ?? '';

const shorten = (text: string, n = 180): string => {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
};

/* ======================= Antigravity (agy CLI) ======================= */

interface AgyCache {
  at: number;
  bin: string;
  version: string;
  models: AgyModel[];
  error: string;
  /** Все попытки проверить CLI провалились (нет бинарника). */
  missing: boolean;
}
let agyCache: AgyCache | null = null;
const AGY_TTL = 120000;

/** Где искать CLI agy: переменная, PATH, типовые места установки. */
function agyCandidates(): string[] {
  const out: string[] = [];
  const env = process.env.PANEL_AGY_BIN;
  if (env) out.push(env);
  const home = homedir();
  const exe = process.platform === 'win32' ? 'agy.exe' : 'agy';
  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA;
    if (local) out.push(join(local, 'agy', 'bin', exe));
    out.push(join(home, 'AppData', 'Local', 'agy', 'bin', exe));
    out.push(join(home, '.antigravity', 'bin', exe));
  } else {
    out.push(join(home, '.local', 'bin', exe));
    out.push(join(home, '.antigravity', 'bin', exe));
    out.push(join(home, 'bin', exe));
  }
  return out;
}

async function probeAgy(): Promise<AgyCache> {
  const now = Date.now();
  if (agyCache && now - agyCache.at < AGY_TTL) return agyCache;
  const fail = (error: string, missing: boolean): AgyCache => {
    agyCache = { at: now, bin: '', version: '', models: [], error, missing };
    return agyCache;
  };
  // 1) явные пути и типовые места установки
  let bin = '';
  let version = '';
  for (const cand of agyCandidates()) {
    if (!existsSync(cand)) continue;
    const v = await runCapture(cand, ['--version'], { timeout: 8000 });
    if (v.ok || /agy|antigravity/i.test(v.stdout + v.stderr)) {
      bin = cand;
      version = firstLine(v.stdout) || firstLine(v.stderr);
      break;
    }
  }
  // 2) PATH
  if (!bin) {
    const v = await runCapture('agy', ['--version'], { timeout: 8000 });
    if (!v.error || v.error.code !== 'ENOENT') {
      bin = 'agy';
      version = firstLine(v.stdout) || firstLine(v.stderr);
    }
  }
  if (!bin) {
    return fail(
      'CLI agy не найдена. Поставь Antigravity CLI: в PowerShell «irm https://antigravity.google/cli/install.ps1 | iex», в Linux/macOS «curl -fsSL https://antigravity.google/cli/install.sh | bash», потом войди в аккаунт Google командой agy.',
      true
    );
  }
  // 3) список моделей
  let res = await runCapture(bin, ['models'], { timeout: 25000 });
  let models = parseAgyModels(res.stdout);
  if (!models.length) {
    const res2 = await runCapture(bin, ['models', '--output-format', 'json'], { timeout: 25000 });
    const models2 = parseAgyModels(res2.stdout);
    if (models2.length) {
      models = models2;
      res = res2;
    }
  }
  if (!models.length) {
    const raw = (res.stderr || res.stdout || '').trim();
    const hint = /login|sign|auth|account|вход|аккаунт/i.test(raw)
      ? 'Antigravity CLI не вошла в аккаунт — запусти agy в терминале и войди в Google.'
      : 'Не удалось получить список моделей Antigravity (agy models): ' + (shorten(raw) || 'пустой ответ');
    agyCache = { at: now, bin, version, models: [], error: hint, missing: false };
    return agyCache;
  }
  agyCache = { at: now, bin, version, models, error: '', missing: false };
  return agyCache;
}

function agyFriendlyError(raw: string, code: number | null): string {
  const text = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (/quota|rate.?limit|resource.?exhausted|limit reached|квот/i.test(text)) {
    return 'Квота Antigravity на бесплатные модели сейчас исчерпана — попробуй позже или выбери другую модель.';
  }
  if (/login|sign.?in|signed out|auth|account|unauthor|forbidden|войд/i.test(text)) {
    return 'Antigravity CLI не вошла в аккаунт — запусти agy в терминале и войди в аккаунт Google.';
  }
  if (/unknown model|not found.*model|model.*not found|invalid model/i.test(text)) {
    return 'Модель Antigravity не найдена: ' + shorten(text) + '. Обнови список моделей в настройках.';
  }
  return 'Antigravity CLI не ответила' + (code ? ' (код ' + code + ')' : '') + (text ? ': ' + shorten(text) : '') + '.';
}

/* ======================= Zed (cloud.zed.dev) ======================= */

let tokenCache: { token: string; exp: number; at: number; source: string } | null = null;
let zedCache: { at: number; token: string; models: ZedModelInfo[]; error: string; source: string; warning: string } | null = null;
const ZED_TTL = 120000;

function decodeJwtExp(token: string): number {
  try {
    const parts = token.split('.');
    if (parts.length < 2) return 0;
    const payload = JSON.parse(Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    return typeof payload?.exp === 'number' ? payload.exp * 1000 : 0;
  } catch {
    return 0;
  }
}

const normalizeToken = (raw: string): string =>
  String(raw ?? '')
    .trim()
    .replace(/^Bearer\s+/i, '')
    .replace(/\s+/g, '');

/** Ищем токен Zed: переменная → файл ~/.zed_jwt_token → CLI zed2cli (связка с keyring). */
async function findZedToken(force = false): Promise<{ token: string; source: string; exp: number } | null> {
  const now = Date.now();
  if (!force && tokenCache && tokenCache.token && tokenCache.exp - now > 60000) {
    return { token: tokenCache.token, source: tokenCache.source, exp: tokenCache.exp };
  }
  const candidates: { value: string; source: string }[] = [];
  if (process.env.ZED_TOKEN) candidates.push({ value: normalizeToken(process.env.ZED_TOKEN), source: 'переменная ZED_TOKEN' });
  const file = process.env.ZED_TOKEN_FILE || join(homedir(), '.zed_jwt_token');
  try {
    if (existsSync(file)) candidates.push({ value: normalizeToken(readFileSync(file, 'utf8')), source: 'файл ' + file });
  } catch {
    /* файла нет */
  }
  for (const c of candidates) {
    if (!c.value) continue;
    const exp = decodeJwtExp(c.value);
    if (!exp || exp - now > 30000) {
      tokenCache = { token: c.value, exp: exp || now + 3600000, at: now, source: c.source };
      return { token: c.value, source: c.source, exp: tokenCache.exp };
    }
  }
  // zed2cli умеет достать свежий токен из keyring (где уже выполнен вход в Zed)
  const zed2cli = process.env.PANEL_ZED2CLI_BIN || 'zed2cli';
  const res = await runCapture(zed2cli, ['token', '--raw'], { timeout: 20000 });
  if (!res.error || (res.error as NodeJS.ErrnoException).code !== 'ENOENT') {
    const lines = res.stdout
      .split(/\r?\n/)
      .map((l) => normalizeToken(l))
      .filter(Boolean);
    const tok = lines[lines.length - 1] ?? '';
    if (tok && tok.split('.').length >= 2) {
      const exp = decodeJwtExp(tok);
      tokenCache = { token: tok, exp: exp || now + 3600000, at: now, source: 'zed2cli' };
      return { token: tok, source: 'zed2cli', exp: tokenCache.exp };
    }
  }
  return null;
}

async function fetchZedModels(): Promise<{ models: ZedModelInfo[]; warning: string }> {
  const tok = await findZedToken();
  if (!tok) return { models: [], warning: '' };
  const url = process.env.PANEL_ZED_MODELS_URL || ZED_MODELS_URL;
  try {
    const res = await fetch(url, {
      headers: {
        accept: 'application/json',
        authorization: 'Bearer ' + tok.token,
        'user-agent': 'Zed/' + (process.env.ZED_VERSION || ZED_VERSION)
      },
      signal: AbortSignal.timeout(12000)
    });
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        return { models: [], warning: 'Токен Zed не принят — войди в Zed заново и обнови токен (zed2cli token --save).' };
      }
      return { models: [], warning: 'Зed ответил HTTP ' + res.status + ' — показываю запасной список моделей.' };
    }
    const cat = normalizeZedCatalog(await res.json());
    if (!cat.models.length) return { models: [], warning: 'Zed вернул пустой список моделей — показываю запасной.' };
    return { models: cat.models, warning: '' };
  } catch (err) {
    return { models: [], warning: 'Каталог Zed недоступен (' + shorten((err as Error).message) + ') — показываю запасной список.' };
  }
}

export function resetBridgeCache(): void {
  agyCache = null;
  zedCache = null;
}

/** Состояние обоих мостов и список их моделей для выбора. */
export async function bridgeStatus(): Promise<BridgeStatus> {
  const agy = await probeAgy();
  const agySt: BridgeProviderStatus = {
    id: 'antigravity',
    title: 'Antigravity',
    available: agy.models.length > 0,
    note: agy.models.length
      ? (agy.version ? agy.version + ' · ' : '') + 'моделей: ' + agy.models.length
      : agy.error,
    models: agy.models.map((m) => ({
      key: 'antigravity/' + m.id,
      id: m.id,
      name: m.name || agyModelLabel(m.id),
      ...(m.note ? { note: m.note } : {})
    }))
  };
  const tok = await findZedToken();
  let zedSt: BridgeProviderStatus;
  if (!tok) {
    zedSt = {
      id: 'zed',
      title: 'Zed',
      available: false,
      note:
        'Нужен вход в Zed. Токен аккаунта Zed берётся из файла ~/.zed_jwt_token, переменной ZED_TOKEN или из zed2cli (команда zed2cli token --save сохранит токен).',
      models: []
    };
  } else {
    const now = Date.now();
    if (!zedCache || zedCache.token !== tok.token || now - zedCache.at > ZED_TTL) {
      const live = await fetchZedModels();
      const models = live.models.length ? live.models : ZED_MODELS_FALLBACK;
      const warning = live.warning || (live.models.length ? '' : 'Каталог Zed не ответил — показываю запасной список моделей.');
      zedCache = { at: now, token: tok.token, models, error: '', source: tok.source, warning };
    }
    const warn = zedCache.warning;
    zedSt = {
      id: 'zed',
      title: 'Zed',
      available: zedCache.models.length > 0 && !/не принят/.test(warn),
      note: (warn ? warn + ' ' : '') + 'Токен активен (' + tok.source + ') · моделей: ' + zedCache.models.length,
      models: zedCache.models.map((m) => ({
        key: 'zed/' + m.id,
        id: m.id,
        name: m.name || zedModelLabel(m.id),
        provider: m.provider,
        note: m.context ? 'окно ' + Math.round(m.context / 1000) + 'K токенов' : ''
      }))
    };
  }
  const models = [...agySt.models.map((m) => m.key), ...zedSt.models.map((m) => m.key)];
  return { providers: [agySt, zedSt], models };
}

/* ======================= чат через мосты ======================= */

export interface BridgeChatInput {
  provider: 'antigravity' | 'zed';
  model: string;
  messages: any[];
  tools?: any[];
  maxTokens?: number;
  signal?: AbortSignal;
}

export type BridgeChatResult =
  | { ok: true; initial: string; stream: AsyncGenerator<string>; abort: () => void }
  | { ok: false; status: number; error: string };

const SSE_HEADERS = {
  'content-type': 'text/event-stream; charset=utf-8',
  'cache-control': 'no-cache',
  connection: 'keep-alive',
  'access-control-allow-origin': '*'
};

export { SSE_HEADERS };

function sseError(message: string): string {
  return 'data: ' + JSON.stringify({ error: { message } }) + '\n\n';
}

async function startAgyChat(input: BridgeChatInput): Promise<BridgeChatResult> {
  const agy = await probeAgy();
  if (!agy.bin) return { ok: false, status: 503, error: agy.error || 'Antigravity CLI не найдена' };
  const modelId = normalizeZedModelId(input.model) || input.model;
  const prompt = buildAgyPrompt(input.messages, 24000);
  const tmp = mkdtempSync(join(tmpdir(), 'panel-agy-'));
  let proc: ReturnType<typeof spawn>;
  try {
    proc = spawn(agy.bin, ['-p', prompt, '--model', modelId, '--output-format', 'stream-json'], {
      cwd: tmp,
      windowsHide: true,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe']
    });
  } catch (err) {
    rmSync(tmp, { recursive: true, force: true });
    return { ok: false, status: 503, error: 'Antigravity CLI не запустилась: ' + (err as Error).message };
  }
  let stderr = '';
  proc.stderr?.on('data', (d: Buffer) => {
    if (stderr.length < 8000) stderr += d.toString('utf8');
  });
  const conv = createAgyStreamConverter('antigravity/' + modelId);
  let firstChunk = '';
  const queue: string[] = [];
  let ended = false;
  let wake: (() => void) | null = null;
  let result: BridgeChatResult | null = null;
  let resolveFirst: ((r: BridgeChatResult) => void) | null = null;
  const cleanup = () => {
    try {
      rmSync(tmp, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  };
  const settle = (r: BridgeChatResult) => {
    if (result) return;
    result = r;
    resolveFirst?.(r);
  };
  const notify = () => {
    if (wake) {
      const w = wake;
      wake = null;
      w();
    }
  };
  const pushOut = (s: string) => {
    if (!s) return;
    if (result) {
      queue.push(s);
      notify();
    } else firstChunk += s;
  };
  const kill = () => {
    try {
      proc.kill();
    } catch {
      /* ignore */
    }
  };
  const startStreaming = () => {
    const initial = firstChunk;
    firstChunk = '';
    settle({
      ok: true,
      initial,
      abort: kill,
      stream: (async function* () {
        try {
          for (;;) {
            if (queue.length) {
              yield queue.shift()!;
              continue;
            }
            if (ended) break;
            await new Promise<void>((r) => {
              wake = r;
            });
          }
        } finally {
          cleanup();
        }
      })()
    });
  };
  const timer = setTimeout(() => {
    kill();
    if (!result) {
      cleanup();
      settle({ ok: false, status: 504, error: 'Antigravity CLI не ответила за 2 минуты — попробуй ещё раз или выбери другую модель.' });
    } else {
      ended = true;
      notify();
    }
  }, 120000);
  proc.stdout?.on('data', (d: Buffer) => {
    const s = conv.push(d.toString('utf8'));
    if (!s) return;
    if (result) {
      queue.push(s);
      notify();
      return;
    }
    firstChunk += s;
    // пришёл первый текст — начинаем отдавать поток, не дожидаясь конца
    if (/"content"|"reasoning_content"/.test(s)) startStreaming();
  });
  const onEnd = (code: number | null) => {
    clearTimeout(timer);
    const tail = conv.finish();
    const failure = conv.error();
    if (!result) {
      // finish() всегда добавляет служебные чанки (role/stop/DONE) — смотрим, был ли
      // настоящий ответ: текст, размышления или вызов инструмента.
      const produced = /"content"|"reasoning_content"|"tool_calls"/.test(firstChunk + tail);
      if (failure || !produced) {
        cleanup();
        settle({ ok: false, status: failure ? 502 : 503, error: agyFriendlyError(failure?.message || stderr, code) });
        return;
      }
      firstChunk += tail;
      ended = true;
      startStreaming();
      return;
    }
    if (tail) pushOut(tail);
    if (failure) pushOut(sseError(failure.message));
    ended = true;
    notify();
  };
  proc.on('close', (code) => onEnd(code));
  proc.on('error', (err) => {
    clearTimeout(timer);
    if (!result) {
      cleanup();
      settle({ ok: false, status: 503, error: 'Antigravity CLI не запустилась: ' + err.message });
    } else {
      queue.push(sseError('Antigravity CLI: ' + err.message));
      ended = true;
      notify();
    }
  });
  if (input.signal) {
    if (input.signal.aborted) kill();
    else input.signal.addEventListener('abort', kill, { once: true });
  }
  return await new Promise<BridgeChatResult>((resolve) => {
    resolveFirst = resolve;
    if (result) resolve(result);
  });
}

async function startZedChat(input: BridgeChatInput): Promise<BridgeChatResult> {
  const modelId = normalizeZedModelId(input.model) || input.model;
  const tok = await findZedToken();
  if (!tok) {
    return {
      ok: false,
      status: 503,
      error:
        'Нужен вход в Zed: положи токен аккаунта Zed в ~/.zed_jwt_token (или в переменную ZED_TOKEN), либо выполни zed2cli token --save.'
    };
  }
  const info =
    (zedCache?.models.find((m) => m.id === modelId) as ZedModelInfo | undefined) ||
    ZED_MODELS_FALLBACK.find((m) => m.id === modelId) ||
    ({ id: modelId, provider: /^(claude|gpt|gemini|grok)/.test(modelId) ? (/^claude/.test(modelId) ? 'anthropic' : /^gemini/.test(modelId) ? 'google' : 'open_ai') : 'open_ai', output: 64000 } as Pick<ZedModelInfo, 'id' | 'provider' | 'output'>);
  const envelope = buildZedEnvelope(
    { model: modelId, messages: input.messages, tools: input.tools, max_tokens: input.maxTokens },
    info as { id: string; provider?: string; output?: number }
  );
  const endpoint = process.env.PANEL_ZED_ENDPOINT || ZED_ENDPOINT;
  const version = process.env.ZED_VERSION || ZED_VERSION;
  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        accept: '*/*',
        authorization: 'Bearer ' + tok.token,
        'content-type': 'application/json',
        'user-agent': 'Zed/' + version + ' (linux; x86_64)',
        'x-zed-client-supports-status-messages': 'true',
        'x-zed-client-supports-stream-ended-request-completion-status': 'true',
        'x-zed-version': version
      },
      body: JSON.stringify(envelope),
      signal: input.signal
    });
  } catch (err) {
    return { ok: false, status: 502, error: 'Zed не ответил: ' + shorten((err as Error).message || 'сетевая ошибка') };
  }
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => '');
    let detail = text;
    try {
      const parsed = JSON.parse(text) as { message?: string; error?: { message?: string } };
      detail = parsed.message || parsed.error?.message || text;
    } catch {
      /* оставим как есть */
    }
    if (res.status === 401 || res.status === 403) {
      return { ok: false, status: 503, error: 'Токен Zed истёк или вход не выполнен — войди в Zed заново и обнови токен (zed2cli token --save).' };
    }
    if (res.status === 429) {
      return { ok: false, status: 429, error: 'Квота моделей Zed сейчас исчерпана — попробуй позже или выбери другую модель.' };
    }
    if (res.status === 451) {
      return { ok: false, status: 502, error: 'Zed заблокировал запрос из вашей сети (гео-ограничение).' };
    }
    return { ok: false, status: 502, error: 'Zed ответил HTTP ' + res.status + (detail ? ': ' + shorten(detail) : '') };
  }
  const conv = createZedStreamConverter('zed/' + modelId);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  // читаем первый фрагмент, чтобы ошибка до начала текста стала HTTP-ошибкой
  let initial = '';
  let firstRead = false;
  try {
    while (!initial.trim()) {
      const { done, value } = await reader.read();
      if (done) {
        const tail = conv.finish();
        const err = conv.error();
        if (err && !(initial + tail).trim()) return { ok: false, status: 502, error: 'Zed: ' + err.message };
        initial += tail;
        firstRead = true;
        break;
      }
      initial += conv.push(decoder.decode(value, { stream: true }));
    }
  } catch (err) {
    const e = conv.error();
    return { ok: false, status: 502, error: 'Zed: ' + (e?.message || (err as Error).message) };
  }
  const abort = () => {
    try {
      void reader.cancel();
    } catch {
      /* ignore */
    }
  };
  const stream = (async function* () {
    try {
      if (firstRead) return;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const out = conv.push(decoder.decode(value, { stream: true }));
        if (out) yield out;
      }
      const tail = conv.finish();
      if (tail) yield tail;
      const err = conv.error();
      if (err) yield sseError('Zed: ' + err.message);
    } catch (err) {
      const e = conv.error();
      yield sseError('Zed: ' + (e?.message || (err as Error).message));
    } finally {
      try {
        await reader.cancel();
      } catch {
        /* ignore */
      }
    }
  })();
  return { ok: true, initial, stream, abort };
}

/** Запускает чат через выбранный мост. */
export async function bridgeChat(input: BridgeChatInput): Promise<BridgeChatResult> {
  if (input.provider === 'antigravity') return startAgyChat(input);
  if (input.provider === 'zed') return startZedChat(input);
  return { ok: false, status: 400, error: 'неизвестный провайдер моста' };
}
