/**
 * Локальная ИИ на стороне сервера (панель живёт рядом с человеком):
 * ставит модели, находит или ставит движок, поднимает локальный сервер модели
 * и проксирует к нему запросы агента.
 */
import { spawn, execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { totalmem } from 'node:os';
import { closeSync, createReadStream, createWriteStream, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  autoContextSize,
  clampManualCtx,
  CONTEXT_MAX,
  detectPlatform,
  estimateKvBytesPerToken,
  explainLocalEngineError,
  textToolContract,
  findModel,
  kvBytesForCtx,
  kvBytesPerToken,
  LOCAL_RUNTIMES,
  modelUrl,
  parseGgufMeta,
  parseLlamaLog,
  pickRuntimeAssets,
  planGpuServe,
  recommendedRuntimeVariant,
  RUNTIME_VARIANTS,
  runtimeVariantTitle,
  type GgufMeta,
  type InstalledModel,
  type LlamaLogInfo,
  type LocalModelSpec,
  type LocalStatus,
  type RuntimeAssetPick,
  type RuntimeVariant,
  type ServingInfo
} from '@panel/core';
import { detectGpu } from './gpu.js';

/** Куда всё складывается. */

/**
 * Запрос к локальному движку с запасным текстовым протоколом.
 *
 * Часть шаблонов (Gemma, Qwen и другие) не умеют нативные вызовы инструментов:
 * движок отвечает «automatic parser generation failed» / «json_schema». Тогда мы
 * повторяем запрос без tools — контракт инструментов уже есть в системном промпте,
 * поэтому модель вызывает их текстом, а агент разбирает вызовы из текста.
 */
export interface LocalChatResult {
  ok: boolean;
  res: Response | null;
  errorText: string;
  textProtocol: boolean;
  problem: ReturnType<typeof explainLocalEngineError>;
}

export async function localChatRequest(url: string, payload: Record<string, unknown>): Promise<LocalChatResult> {
  const headers = { 'content-type': 'application/json' };
  const ask = async (body: Record<string, unknown>): Promise<Response> =>
    fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });

  let res: Response;
  try {
    res = await ask(payload);
  } catch (err) {
    return {
      ok: false,
      res: null,
      errorText: 'движок не отвечает: ' + ((err as Error)?.message ?? err),
      textProtocol: false,
      problem: null
    };
  }
  if (res.ok && res.body) return { ok: true, res, errorText: '', textProtocol: false, problem: null };

  const text = await res.text().catch(() => '');
  const problem = explainLocalEngineError(text);
  const tools = Array.isArray(payload.tools) ? (payload.tools as unknown[]) : [];
  if (problem?.needsText && tools.length) {
    const plain = { ...payload };
    delete plain.tools;
    // Контракт вызовов в текстовом виде кладём в системное сообщение — модель
    // вызывает инструменты блоком и без нативного function calling.
    const contract = textToolContract(payload.tools);
    if (contract) {
      const msgs = Array.isArray(payload.messages)
        ? [...(payload.messages as { role: string; content?: unknown }[])]
        : [];
      const idx = msgs.findIndex((m) => m && m.role === 'system');
      if (idx >= 0) {
        msgs[idx] = { ...msgs[idx], content: String(msgs[idx].content ?? '') + '\n\n' + contract };
      } else {
        msgs.unshift({ role: 'system', content: contract });
      }
      plain.messages = msgs;
    }
    let retry: Response;
    try {
      retry = await ask(plain);
    } catch (err) {
      return {
        ok: false,
        res: null,
        errorText: 'движок не отвечает: ' + ((err as Error)?.message ?? err),
        textProtocol: false,
        problem
      };
    }
    if (retry.ok && retry.body) return { ok: true, res: retry, errorText: '', textProtocol: true, problem };
    const retryText = await retry.text().catch(() => '');
    return { ok: false, res: null, errorText: retryText || text, textProtocol: false, problem };
  }
  return { ok: false, res: null, errorText: text, textProtocol: false, problem };
}

function dataRoot(): string {
  return process.env.PANEL_DATA_DIR ?? resolve(process.cwd(), 'data');
}

/** Папка моделей. */
export function modelsDir(): string {
  return process.env.PANEL_MODELS_DIR ?? resolve(dataRoot(), 'models');
}

/** Папка движка. */
export function runtimeDir(): string {
  return resolve(dataRoot(), 'runtime');
}

function ensureDir(dir: string): string {
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** Установленные модели. */
export function listInstalledModels(): InstalledModel[] {
  const dir = modelsDir();
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.toLowerCase().endsWith('.gguf'))
    .map((file) => {
      const st = statSync(join(dir, file));
      return { file, sizeBytes: st.size, updatedAt: st.mtimeMs };
    })
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Модель уже стоит? */
export function isInstalled(file: string): boolean {
  return existsSync(join(modelsDir(), file));
}

/** Прогресс загрузки. */
export interface Progress {
  received: number;
  total: number;
}

/** Скачивает файл с докачкой (Range) и проверкой размера. */
export async function download(url: string, target: string, onProgress: (p: Progress) => void): Promise<void> {
  const part = target + '.part';
  let from = 0;
  if (existsSync(part)) from = statSync(part).size;
  const headers: Record<string, string> = { 'user-agent': 'Panel/0.1 (+https://panel-editor.space.mcode.io)' };
  if (from > 0) headers.range = 'bytes=' + from + '-';
  const res = await fetch(url, { headers });
  if (!res.ok && res.status !== 206) {
    throw new Error('HTTP ' + res.status + ' при загрузке');
  }
  const append = res.status === 206 && from > 0;
  if (!append && from > 0) from = 0;
  const out = createWriteStream(part, { flags: append ? 'a' : 'w' });
  let received = from;
  const total = Number(res.headers.get('content-length') ?? 0) + from;
  onProgress({ received, total });
  const reader = res.body!.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    out.write(value);
    onProgress({ received, total });
  }
  await new Promise<void>((res2, rej) => {
    out.end(() => res2());
    out.on('error', rej);
  });
  renameSync(part, target);
}

/** Ставит модель из каталога. */
export async function installModel(
  spec: LocalModelSpec,
  onProgress: (p: Progress) => void
): Promise<InstalledModel> {
  ensureDir(modelsDir());
  const target = join(modelsDir(), spec.file);
  if (existsSync(target)) {
    const st = statSync(target);
    return { file: spec.file, sizeBytes: st.size, updatedAt: st.mtimeMs };
  }
  await download(modelUrl(spec), target, onProgress);
  const st = statSync(target);
  return { file: spec.file, sizeBytes: st.size, updatedAt: st.mtimeMs };
}

/** Удаляет установленную модель. */
export function removeModel(file: string): boolean {
  const path = join(modelsDir(), file);
  if (!existsSync(path)) return false;
  rmSync(path, { force: true });
  return true;
}

/* ---------------- движок ---------------- */

/** Путь к файлу llama-server. */
export function runtimeBin(): string {
  const platform = detectPlatform();
  const name = platform.startsWith('win-') ? 'llama-server.exe' : 'llama-server';
  const path = join(runtimeDir(), name);
  return existsSync(path) ? path : '';
}

/** Движок установлен? */
export function runtimeInstalled(): boolean {
  return !!runtimeBin();
}

function run(cmd: string, args: string[], cwd?: string): Promise<string> {
  return new Promise((res, rej) => {
    execFile(cmd, args, { cwd, maxBuffer: 1024 * 1024 * 32 }, (err, stdout, stderr) => {
      if (err) rej(new Error(stderr || err.message));
      else res(stdout);
    });
  });
}

/** Файл с описанием установленного варианта движка. */
function variantMarker(): string {
  return join(runtimeDir(), 'variant.json');
}

/** Какой вариант движка установлен (без маркера — старая CPU-сборка). */
export function runtimeVariant(): RuntimeVariant {
  if (!runtimeBin()) return 'cpu';
  try {
    const raw = JSON.parse(readFileSync(variantMarker(), 'utf8')) as { variant?: string };
    const v = raw?.variant as RuntimeVariant;
    if (v && v in RUNTIME_VARIANTS) return v;
  } catch {
    /* маркера нет — старая установка */
  }
  return detectPlatform().startsWith('mac') ? 'metal' : 'cpu';
}

/** Что за движок стоит: вариант, подпись, версия. */
export function runtimeInfo(): { installed: boolean; variant: RuntimeVariant; label: string; asset?: string; version?: string } {
  const installed = runtimeInstalled();
  const variant = installed ? runtimeVariant() : detectPlatform().startsWith('mac') ? 'metal' : 'cpu';
  let asset: string | undefined;
  let version: string | undefined;
  if (installed) {
    try {
      const raw = JSON.parse(readFileSync(variantMarker(), 'utf8')) as { asset?: string; version?: string };
      asset = raw?.asset;
      version = raw?.version;
    } catch {
      /* маркера нет */
    }
  }
  return {
    installed,
    variant,
    label: runtimeVariantTitle(variant),
    ...(asset ? { asset } : {}),
    ...(version ? { version } : {})
  };
}

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

/** Распаковывает архив движка (zip или tar.gz) в папку. */
async function extractRuntimeArchive(file: string, extractDir: string): Promise<void> {
  if (/\.zip$/i.test(file)) await run('tar', ['-xf', file, '-C', extractDir]);
  else await run('tar', ['-xzf', file, '-C', extractDir]);
}

/**
 * Ставит движок llama.cpp под текущую платформу.
 * variant: 'auto' — подобрать самим (CUDA для NVIDIA с новым драйвером, Vulkan для
 * другой видеокарты, CPU без видеокарты); cpu / vulkan / cuda / metal — явно.
 */
export async function installRuntime(
  onProgress: (p: Progress) => void,
  variant: RuntimeVariant | 'auto' = 'auto'
): Promise<{ version: string; file: string; variant: RuntimeVariant }> {
  const platform = detectPlatform();
  const gpu = await detectGpu();
  const wanted: RuntimeVariant = variant === 'auto' ? recommendedRuntimeVariant(platform, gpu) : variant;
  const releases = (await (
    await fetch('https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=5', {
      headers: { 'user-agent': 'Panel/0.1' }
    })
  ).json()) as { tag_name: string; assets: { name: string; browser_download_url: string; size: number }[] }[];
  let picked: { pick: RuntimeAssetPick; tag: string; assets: { name: string; url: string; size: number }[] } | null = null;
  for (const rel of releases) {
    const names = rel.assets.map((a) => a.name);
    const pick = pickRuntimeAssets(names, platform, wanted, gpu?.driverMajor);
    if (!pick) continue;
    const needed = [pick.name, ...pick.extra];
    if (!needed.every((n) => names.includes(n))) continue;
    picked = {
      pick,
      tag: rel.tag_name,
      assets: needed.map((n) => {
        const a = rel.assets.find((x) => x.name === n)!;
        return { name: n, url: a.browser_download_url, size: a.size };
      })
    };
    break;
  }
  if (!picked) {
    if (wanted === 'cuda') throw new Error('Для CUDA не нашлось сборки под эту систему и драйвер — выбери Vulkan или CPU');
    throw new Error('Для этой системы нет готовой сборки движка');
  }
  // Меняем движок: останавливаем модель и убираем старые файлы, чтобы DLL разных сборок не смешивались.
  stopServing();
  rmSync(runtimeDir(), { recursive: true, force: true });
  ensureDir(runtimeDir());
  const extractDir = ensureDir(join(runtimeDir(), 'tmp'));
  const totalSize = picked.assets.reduce((n, a) => n + a.size, 0);
  let done = 0;
  for (const asset of picked.assets) {
    const tmp = join(extractDir, asset.name);
    const offset = done;
    await download(asset.url, tmp, (p) => onProgress({ received: offset + p.received, total: totalSize }));
    done += asset.size;
    await extractRuntimeArchive(tmp, extractDir);
    rmSync(tmp, { force: true });
  }
  // раскладываем всё в корень runtime: бинарники и разделяемые библиотеки лежат рядом
  for (const file of walkFiles(extractDir)) {
    const base = file.split(/[\\/]/).pop()!;
    const dest = join(runtimeDir(), base);
    if (existsSync(dest)) rmSync(dest, { force: true });
    await pipeline(createReadStream(file), createWriteStream(dest));
  }
  rmSync(extractDir, { recursive: true, force: true });
  const bin = runtimeBin();
  if (!bin) throw new Error('Движок распакован, но llama-server не найден');
  await run('chmod', ['+x', bin]).catch(() => undefined);
  const version = await run(bin, ['--version']).catch(() => '');
  const versionLine = (version.split('\n')[0] ?? '').trim() || 'llama.cpp';
  writeFileSync(
    variantMarker(),
    JSON.stringify({ variant: wanted, asset: picked.pick.name, version: picked.tag, installedAt: Date.now() }, null, 2)
  );
  return { version: versionLine, file: bin, variant: wanted };
}

/* ---------------- метаданные GGUF ---------------- */

interface MetaCacheRow {
  key: string;
  meta: GgufMeta | null;
}
const metaCache = new Map<string, MetaCacheRow>();

/**
 * Читает заголовок GGUF: обученное окно, слои, головы внимания. Сначала 512 КБ,
 * если главных полей не хватило — до 16 МБ. Результат кэшируется по файлу.
 */
export function readGgufMeta(path: string): GgufMeta | null {
  let st;
  try {
    st = statSync(path);
  } catch {
    return null;
  }
  const key = st.size + ':' + st.mtimeMs;
  const hit = metaCache.get(path);
  if (hit && hit.key === key) return hit.meta;
  let meta: GgufMeta | null = null;
  try {
    const fd = openSync(path, 'r');
    try {
      for (const size of [512 * 1024, 4 * 1024 * 1024, 16 * 1024 * 1024]) {
        const len = Math.min(st.size, size);
        if (len <= 0) break;
        const buf = Buffer.alloc(len);
        const read = readSync(fd, buf, 0, len, 0);
        meta = parseGgufMeta(buf.subarray(0, read));
        if (
          meta &&
          meta.contextLength &&
          meta.blockCount &&
          (meta.headCountKv || meta.headCount) &&
          (meta.keyLength || meta.embeddingLength)
        ) {
          break;
        }
        if (len === st.size) break;
      }
    } finally {
      closeSync(fd);
    }
  } catch {
    meta = null;
  }
  metaCache.set(path, { key, meta });
  return meta;
}

/** План окна для файла модели: метаданные заголовка + подбор под память машины. */
export function contextPlan(file: string, ramGb: number): { meta: GgufMeta | null; modelBytes: number; auto: ReturnType<typeof autoContextSize> } {
  const path = join(modelsDir(), file);
  const meta = readGgufMeta(path);
  let modelBytes = 0;
  try {
    modelBytes = statSync(path).size;
  } catch {
    /* файла нет */
  }
  const kv = meta ? kvBytesPerToken(meta) : 0;
  const auto = autoContextSize({
    trainCtx: meta?.contextLength,
    kvBytesPerToken: kv || estimateKvBytesPerToken(modelBytes),
    modelBytes,
    ramGb
  });
  return { meta, modelBytes, auto };
}

/* ---------------- запуск модели ---------------- */

interface Serving extends ServingInfo {
  port: number;
  proc: ReturnType<typeof spawn>;
}

let serving: Serving | null = null;

/** Какая модель запущена. */
export function currentServing(): ServingInfo | null {
  if (!serving) return null;
  const { port: _port, proc: _proc, ...info } = serving;
  return info;
}

/** Останавливает запущенную модель. */
export function stopServing(): boolean {
  if (!serving) return false;
  try {
    serving.proc.kill();
  } catch {
    /* уже мёртв */
  }
  serving = null;
  return true;
}

interface SpawnedServer {
  proc: ReturnType<typeof spawn>;
  failed: boolean;
}

/** Ждёт, пока движок ответит на /health; если процесс умер — сразу выходим. */
async function waitForHealth(baseUrl: string, ms: number, srv?: SpawnedServer): Promise<'ok' | 'dead' | 'timeout'> {
  const deadline = Date.now() + ms;
  const dead = () => !!srv && (srv.failed || srv.proc.exitCode !== null);
  while (Date.now() < deadline) {
    if (dead()) return 'dead';
    try {
      const res = await fetch(baseUrl + '/health', { signal: AbortSignal.timeout(1200) });
      if (res.ok) return 'ok';
    } catch {
      /* ещё не поднялся */
    }
    if (dead()) return 'dead';
    await new Promise((r) => setTimeout(r, 700));
  }
  return 'timeout';
}

/** Что умеет установленный llama-server: набор флагов меняется между релизами. */
interface EngineCaps {
  logLevel: boolean;
  faEnum: boolean;
  kvOffload: boolean;
  fitOff: boolean;
}

let capsCache: { bin: string; size: number; mtime: number; caps: EngineCaps } | null = null;

function runHelp(bin: string): Promise<string> {
  return new Promise((resolve) => {
    execFile(bin, ['--help'], { timeout: 5000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (_err, stdout) => {
      resolve(String(stdout ?? ''));
    });
  });
}

async function engineCaps(bin: string): Promise<EngineCaps> {
  const empty: EngineCaps = { logLevel: false, faEnum: false, kvOffload: false, fitOff: false };
  let st;
  try {
    st = statSync(bin);
  } catch {
    return empty;
  }
  if (capsCache && capsCache.bin === bin && capsCache.size === st.size && capsCache.mtime === st.mtimeMs) {
    return capsCache.caps;
  }
  const help = await runHelp(bin);
  const caps: EngineCaps = {
    logLevel: /-lv,\s+--log-verbosity|--log-verbosity/.test(help),
    faEnum: /--flash-attn\s+\[on\|off\|auto\]/.test(help),
    kvOffload: /--kv-offload/.test(help) && /--no-kv-offload/.test(help),
    fitOff: /--fit\s+\[on\|off\]/.test(help)
  };
  capsCache = { bin, size: st.size, mtime: st.mtimeMs, caps };
  return caps;
}

/** Фактическое окно, с которым поднялся движок (он мог сам подстроить его под память). */
async function fetchPropsCtx(baseUrl: string): Promise<number | null> {
  try {
    const res = await fetch(baseUrl + '/props', { signal: AbortSignal.timeout(1500) });
    if (!res.ok) return null;
    const json = (await res.json()) as any;
    const n = Number(json?.default_generation_settings?.n_ctx ?? json?.n_ctx);
    return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
  } catch {
    return null;
  }
}

/**
 * Поднимает локальный сервер модели на файле.
 * ctx: undefined / 'auto' — окно подбирается автоматически; число — окно, выбранное человеком.
 *
 * С видеокартой (Vulkan / CUDA / Metal) стараемся положить на неё ВСЁ: все слои,
 * KV-кэш и окно. Если окно модели целиком не влезает в видеопамять — уменьшаем окно
 * (при нехватке места — KV-кэш q8_0 + Flash Attention), но слои оставляем на GPU.
 * После запуска проверяем лог движка: если GPU-сборка тихо ушла на процессор
 * (0 слоёв на GPU или KV-кэш в RAM) — пробуем следующий вариант, в конце процессор.
 */
export async function serveModel(file: string, ctx?: number | 'auto' | null): Promise<ServingInfo> {
  const bin = runtimeBin();
  if (!bin) throw new Error('Сначала поставь движок');
  const path = join(modelsDir(), file);
  if (!existsSync(path)) throw new Error('Модель не установлена');
  stopServing();
  const ramGb = Math.round((totalmem() / 1073741824) * 10) / 10;
  const plan = contextPlan(file, ramGb);
  const manual = typeof ctx === 'number' && Number.isFinite(ctx) && ctx >= 512;
  // Ручное окно больше обученного бессмысленно: движок всё равно урежет его до n_ctx_train,
  // поэтому режем сразу и запоминаем, сколько человек просил (чтобы объяснить в интерфейсе).
  const requested = manual ? Math.min(CONTEXT_MAX, Math.round(ctx as number)) : undefined;
  const trainLimit =
    typeof plan.meta?.contextLength === 'number' && plan.meta.contextLength >= 512
      ? Math.min(CONTEXT_MAX, Math.round(plan.meta.contextLength))
      : undefined;
  const manualCtx = manual ? clampManualCtx(ctx as number, trainLimit) : null;
  const variant = runtimeVariant();
  const gpu = variant === 'cpu' ? null : await detectGpu();
  const layers = plan.meta?.blockCount ?? 0;
  const kvPerToken = plan.auto.kvPerToken;
  const gpuPlan = planGpuServe({
    variant,
    layers,
    modelBytes: plan.modelBytes,
    kvBytesPerToken: kvPerToken,
    trainCtx: plan.auto.trainCtx,
    autoCtx: plan.auto.ctx,
    manualCtx,
    vramBytes: gpu?.vramBytes
  });
  const caps = await engineCaps(bin);
  const port = 8790;
  const baseUrl = 'http://127.0.0.1:' + port;
  const logPath = join(ensureDir(dataRoot()), 'llama-server.log');
  let lastReason: 'dead' | 'timeout' = 'timeout';
  for (const att of gpuPlan.attempts) {
    const args = ['-m', path, '--host', '127.0.0.1', '--port', String(port), '-c', String(att.ctx), '-np', '1', '--jinja'];
    if (caps.logLevel) args.push('-lv', '4');
    if (att.gpu) {
      args.push('-ngl', String(att.ngl));
      if (caps.kvOffload) args.push('--kv-offload');
      if (att.kv === 'q8_0') args.push('-ctk', 'q8_0', '-ctv', 'q8_0');
      if (att.flashAttn === 'on') {
        if (caps.faEnum) args.push('-fa', 'on');
        else args.push('-fa');
      }
    } else if (variant !== 'cpu') {
      args.push('-ngl', '0'); // GPU-движок, но считаем на процессоре
    }
    if (caps.fitOff) args.push('-fit', 'off');
    const proc = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, LD_LIBRARY_PATH: runtimeDir() } });
    const srv: SpawnedServer = { proc, failed: false };
    proc.on('error', () => {
      srv.failed = true;
    });
    let logText = '';
    let logStream: ReturnType<typeof createWriteStream> | null = null;
    try {
      logStream = createWriteStream(logPath, { flags: 'w' });
      logStream.on('error', () => {
        logStream = null;
      });
    } catch {
      logStream = null;
    }
    const onLog = (chunk: Buffer) => {
      try {
        logStream?.write(chunk);
      } catch {
        /* лог не критичен */
      }
      if (logText.length < 512 * 1024) logText += chunk.toString('utf8');
    };
    proc.stdout?.on('data', onLog);
    proc.stderr?.on('data', onLog);
    proc.on('close', () => {
      try {
        logStream?.end();
      } catch {
        /* ignore */
      }
    });
    const res = await waitForHealth(baseUrl, 90000, srv);
    if (res === 'ok') {
      const info: LlamaLogInfo = parseLlamaLog(logText);
      const allLayersAsked = att.ngl === 999 || (layers > 0 && att.ngl >= layers);
      const nothingOnGpu = !!info.offloaded && info.offloaded.gpu === 0;
      const kvLeftInRam = allLayersAsked && info.kvOnGpu === false;
      // GPU-сборка поднялась, но считает на процессоре — не принимаем за успех
      if (att.gpu && (nothingOnGpu || kvLeftInRam)) {
        try {
          proc.kill();
        } catch {
          /* ignore */
        }
        await new Promise((r) => setTimeout(r, 300));
        continue;
      }
      const propsCtx = await fetchPropsCtx(baseUrl);
      const finalCtx = propsCtx ?? info.ctx ?? att.ctx;
      serving = {
        file,
        baseUrl,
        model: file.replace(/\.gguf$/i, ''),
        port,
        proc,
        ctx: finalCtx,
        ...(requested ? { ctxRequested: requested } : {}),
        ctxAuto: !manual,
        trainCtx: plan.auto.trainCtx,
        kvBytes: kvBytesForCtx(finalCtx, kvPerToken, att.kv),
        variant,
        ngl: att.ngl,
        layers,
        kvType: att.kv,
        ...(info.kvOnGpu !== undefined ? { kvOnGpu: info.kvOnGpu } : {}),
        flashAttn: info.flashAttn ? info.flashAttn === 'enabled' : att.flashAttn === 'on',
        ...(att.gpu && info.offloaded ? { offloadedGpu: info.offloaded.gpu, offloadedTotal: info.offloaded.total } : {})
      };
      return currentServing()!;
    }
    lastReason = res;
    try {
      proc.kill();
    } catch {
      /* ignore */
    }
  }
  if (variant !== 'cpu' && gpuPlan.attempts.some((a) => a.gpu)) {
    throw new Error(
      'Движок с видеокартой не запустился (' +
        (variant === 'cuda' ? 'CUDA' : variant === 'metal' ? 'Metal' : 'Vulkan') +
        '). Проверь драйвер видеокарты или выбери в «Локальные модели» движок «Процессор (CPU)».'
    );
  }
  throw new Error(
    lastReason === 'dead'
      ? 'Движок не запустился — файл модели повреждён или не хватает памяти'
      : 'Движок не поднялся за 90 секунд'
  );
}

/* ---------------- поиск готовых движков ---------------- */

async function probe(runtimeId: string): Promise<LocalStatus['runtimes'][number]> {
  const spec = LOCAL_RUNTIMES.find((r) => r.id === runtimeId)!;
  if (spec.kind === 'panel') {
    const bin = runtimeBin();
    const live = serving?.baseUrl ?? '';
    const ready = !!live || !!bin;
    return {
      id: spec.id,
      title: spec.title,
      kind: spec.kind,
      baseUrl: live || spec.baseUrl,
      ready,
      models: ready ? listInstalledModels().map((m) => m.file) : [],
      note: spec.note
    };
  }
  try {
    const res = await fetch(spec.baseUrl + spec.modelsPath, { signal: AbortSignal.timeout(1500) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const json = (await res.json()) as any;
    const models: string[] = Array.isArray(json?.models)
      ? json.models.map((m: any) => String(m?.name ?? m?.model ?? m?.id ?? '')).filter(Boolean)
      : Array.isArray(json?.data)
        ? json.data.map((m: any) => String(m?.id ?? '')).filter(Boolean)
        : [];
    return { id: spec.id, title: spec.title, kind: spec.kind, baseUrl: spec.baseUrl, ready: true, models, note: spec.note };
  } catch {
    return { id: spec.id, title: spec.title, kind: spec.kind, baseUrl: spec.baseUrl, ready: false, models: [], note: spec.note };
  }
}

/** Какие движки отвечают. */
export async function detectRuntimes(): Promise<LocalStatus['runtimes']> {
  const out = [] as LocalStatus['runtimes'];
  for (const r of LOCAL_RUNTIMES) out.push(await probe(r.id));
  return out;
}

/** Полное состояние локальной ИИ. */
export async function status(): Promise<LocalStatus> {
  const platform = detectPlatform();
  const gpu = await detectGpu();
  const ramGb = Math.round((totalmem() / 1073741824) * 10) / 10;
  const models = listInstalledModels().map((m) => {
    try {
      const plan = contextPlan(m.file, ramGb);
      return {
        ...m,
        ...(plan.meta?.contextLength ? { ctxTrain: plan.meta.contextLength } : {}),
        ctxAuto: plan.auto.ctx
      };
    } catch {
      return m;
    }
  });
  return {
    dir: modelsDir(),
    ramGb,
    runtimeInstalled: runtimeInstalled(),
    runtimes: await detectRuntimes(),
    models,
    serving: currentServing(),
    gpu,
    platform,
    runtime: runtimeInfo()
  };
}

/* ---------------- задания ---------------- */

/** Фоновая задача: установка модели или движка. */
export interface Job {
  id: string;
  kind: 'model' | 'runtime';
  label: string;
  received: number;
  total: number;
  state: 'running' | 'done' | 'error';
  error?: string;
}

const jobs = new Map<string, Job>();
let jobSeq = 0;

/** Запускает задачу и следит за прогрессом. */
export function startJob(
  kind: Job['kind'],
  label: string,
  run: (onProgress: (p: Progress) => void) => Promise<unknown>
): Job {
  const job: Job = { id: 'job_' + ++jobSeq + '_' + Date.now().toString(36), kind, label, received: 0, total: 0, state: 'running' };
  jobs.set(job.id, job);
  void run((p) => {
    job.received = p.received;
    job.total = p.total;
  })
    .then(() => {
      job.state = 'done';
      job.received = job.total || job.received;
    })
    .catch((err: Error) => {
      job.state = 'error';
      job.error = err?.message ?? 'ошибка';
    });
  return job;
}

/** Задание по id. */
export function getJob(id: string): Job | undefined {
  return jobs.get(id);
}


/** Куда идти за ответом локальной модели. */
export async function resolveChatTarget(file: string): Promise<{ url: string; model: string }> {
  if (serving) return { url: serving.baseUrl + '/v1/chat/completions', model: serving.model };
  const name = file.replace(/\.gguf$/i, '');
  const ollama = await probe('ollama');
  const hit = ollama.models.find((m) => m === name || m === file || m.endsWith(':latest') && m.startsWith(name));
  if (ollama.ready && hit) {
    return { url: 'http://127.0.0.1:11434/v1/chat/completions', model: hit };
  }
  const lm = await probe('lmstudio');
  const lmHit = lm.models.find((m) => m === name);
  if (lm.ready && lmHit) {
    return { url: 'http://127.0.0.1:1234/v1/chat/completions', model: lmHit };
  }
  throw new Error('Локальная модель не запущена — запусти её в разделе «Локальные модели»');
}

/* ---------------- Hugging Face: поиск и установка GGUF ---------------- */

const HF_API = 'https://huggingface.co/api';
const HF_UA = { 'user-agent': 'Project-Tor/0.1 (+https://projecttor.sparkfly.org)' };

export interface HfModelHit {
  id: string;
  downloads: number;
  likes: number;
  pipelineTag?: string;
  gated: boolean;
  params: string;
  updatedAt?: string;
}

function hfParamsFromId(id: string): string {
  const m = id.match(/(?:^|[/_-])(\d+(?:\.\d+)?[bm])(?:$|[/_.-])/i);
  return m ? m[1].toUpperCase() : '';
}

/** Поиск GGUF-моделей на Hugging Face (сортировка по скачиваниям). */
export async function searchHfModels(query: string, limit = 24): Promise<HfModelHit[]> {
  const q = String(query || '').trim().slice(0, 80);
  const url =
    HF_API +
    '/models?search=' +
    encodeURIComponent(q) +
    '&filter=gguf&sort=downloads&direction=-1&limit=' +
    Math.max(1, Math.min(50, limit));
  const res = await fetch(url, { headers: HF_UA, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error('Hugging Face API ' + res.status);
  const list = (await res.json()) as any[];
  return (Array.isArray(list) ? list : [])
    .filter((m) => m && typeof m.id === 'string')
    .map((m) => ({
      id: String(m.id),
      downloads: Number(m.downloads) || 0,
      likes: Number(m.likes) || 0,
      ...(m.pipeline_tag ? { pipelineTag: String(m.pipeline_tag) } : {}),
      gated: m.gated === true || m.gated === 'auto' || m.gated === 'manual' || !!m.private,
      params: hfParamsFromId(String(m.id)),
      ...(m.lastModified ? { updatedAt: String(m.lastModified) } : {})
    }));
}

export interface HfFile {
  file: string;
  name: string;
  sizeBytes: number;
  quant: string;
}

function quantFromName(name: string): string {
  const m = name.match(/(IQ\d[_A-Z0-9]*|Q\d(?:_K(?:_[SML])?|_\d)?|BF16|F16|F32|FP16|FP8)/i);
  return m ? m[1].toUpperCase() : '';
}

/** Список GGUF-файлов репозитория Hugging Face с размерами и квантизацией. */
export async function hfModelFiles(
  repo: string
): Promise<{ repo: string; downloads: number; likes: number; gated: boolean; files: HfFile[] }> {
  const clean = String(repo || '').trim();
  if (!/^[\w.-]+\/[\w.-]+$/.test(clean)) throw new Error('некорректный репозиторий Hugging Face');
  const res = await fetch(HF_API + '/models/' + clean + '?blobs=true', {
    headers: HF_UA,
    signal: AbortSignal.timeout(15000)
  });
  if (!res.ok) throw new Error('Hugging Face API ' + res.status);
  const m = (await res.json()) as any;
  const files = ((m?.siblings || []) as any[])
    .filter((s) => typeof s?.rfilename === 'string' && /\.gguf$/i.test(s.rfilename))
    .map((s) => {
      const file = String(s.rfilename);
      const sizeBytes = Number(s.size ?? s.lfs?.size ?? 0) || 0;
      return { file, name: file.split('/').pop() || file, sizeBytes, quant: quantFromName(file) };
    })
    .sort((a, b) => (a.sizeBytes || Number.MAX_SAFE_INTEGER) - (b.sizeBytes || Number.MAX_SAFE_INTEGER));
  const gated = m?.gated === true || m?.gated === 'auto' || m?.gated === 'manual' || !!m?.private;
  return { repo: clean, downloads: Number(m?.downloads) || 0, likes: Number(m?.likes) || 0, gated, files };
}

/** Установка конкретного GGUF-файла с Hugging Face в фоне. */
export function installHfModelJob(repo: string, file: string): Job {
  const cleanRepo = String(repo || '').trim();
  if (!/^[\w.-]+\/[\w.-]+$/.test(cleanRepo)) throw new Error('некорректный репозиторий Hugging Face');
  const cleanFile = String(file || '').trim().replace(/^\/+/, '');
  if (!cleanFile || !/\.gguf$/i.test(cleanFile) || cleanFile.includes('..')) {
    throw new Error('нужен файл .gguf из репозитория');
  }
  const baseName = cleanFile.split('/').pop() || cleanFile;
  const label = 'HF: ' + baseName;
  return startJob('model', label, async (onProgress) => {
    ensureDir(modelsDir());
    const target = join(modelsDir(), baseName);
    if (existsSync(target)) return { file: baseName };
    const url =
      'https://huggingface.co/' +
      cleanRepo +
      '/resolve/main/' +
      cleanFile.split('/').map(encodeURIComponent).join('/') +
      '?download=true';
    // Размер файла у провайдера — сверяем после загрузки, чтобы поймать недокачанный файл.
    let expected = 0;
    try {
      const head = await fetch(url, { method: 'HEAD', redirect: 'follow' });
      expected = Number(head.headers.get('content-length') ?? 0) || 0;
    } catch {
      /* размер узнать не вышло — проверим по факту скачанного */
    }
    try {
      await download(url, target, onProgress);
      if (expected > 0) {
        const got = statSync(target).size;
        if (got !== expected) {
          throw new Error('Файл скачался не полностью (' + got + ' из ' + expected + ' байт) — попробуй ещё раз');
        }
      }
    } catch (e) {
      const msg = String((e as Error)?.message || e);
      if (/HTTP (401|403)/.test(msg)) {
        throw new Error('Модель закрыта на Hugging Face (нужен вход или согласие автора) — выберите открытую модель');
      }
      if (/HTTP 404/.test(msg)) throw new Error('Файл не найден в репозитории — обновите список файлов');
      throw e;
    }
    return { file: baseName };
  });
}

/** Ставит модель из каталога в фоне. */
export function installModelJob(modelId: string): Job {
  const spec = findModel(modelId);
  if (!spec) throw new Error('нет такой модели в каталоге');
  return startJob('model', spec.title, (onProgress) => installModel(spec, onProgress));
}

/** Ставит движок в фоне (variant: 'auto' — подобрать под видеокарту). */
export function installRuntimeJob(variant: RuntimeVariant | 'auto' = 'auto'): Job {
  return startJob('runtime', 'Движок llama.cpp', (onProgress) => installRuntime(onProgress, variant));
}
