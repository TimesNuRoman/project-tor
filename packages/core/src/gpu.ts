/**
 * Видеокарта и ускорение локальной модели: разбор ответов системных утилит
 * (nvidia-smi, WMI, lspci), выбор варианта движка (CPU / Vulkan / CUDA / Metal)
 * и раскладка слоёв модели по видеопамяти (вместе с KV-кэшем).
 */
import { CONTEXT_MAX, CONTEXT_MIN, CONTEXT_STEPS } from './contextSize';

export type GpuVendor = 'nvidia' | 'amd' | 'intel' | 'apple' | 'unknown';

export interface GpuInfo {
  vendor: GpuVendor;
  name: string;
  /** Видеопамять, байт (если удалось узнать точно). */
  vramBytes?: number;
  /** Мажорная версия драйвера NVIDIA (572 у 572.16) — по ней выбираем CUDA. */
  driverMajor?: number;
}

/** Определяем производителя по названию видеокарты. */
export function gpuVendorFromName(name: string): GpuVendor {
  const n = name.toLowerCase();
  if (/nvidia|geforce|quadro|tesla|rtx|gtx/.test(n)) return 'nvidia';
  if (/amd|radeon|firepro/.test(n)) return 'amd';
  if (/intel|arc\b|iris|uhd graphics|hd graphics/.test(n)) return 'intel';
  if (/apple/.test(n)) return 'apple';
  return 'unknown';
}

/** Производитель по PCI-ID из /sys/class/drm (0x10de — NVIDIA и т. д.). */
export function gpuVendorFromPciId(id: string): GpuVendor {
  const v = id.trim().toLowerCase().replace(/^0x/, '');
  if (v === '10de') return 'nvidia';
  if (v === '1002' || v === '1022') return 'amd';
  if (v === '8086') return 'intel';
  return 'unknown';
}

export function gpuVendorTitle(vendor: GpuVendor): string {
  switch (vendor) {
    case 'nvidia':
      return 'NVIDIA';
    case 'amd':
      return 'AMD';
    case 'intel':
      return 'Intel';
    case 'apple':
      return 'Apple';
    default:
      return 'Видеокарта';
  }
}

/** Как назвать видеокарту, если известен только производитель. */
export function defaultGpuName(vendor: GpuVendor): string {
  return vendor === 'unknown' ? 'Видеокарта' : gpuVendorTitle(vendor) + ' GPU';
}

/** Есть ли у видеокарты шанс ускорить локальную модель. */
export function isGpuAccelerated(gpu: GpuInfo | null | undefined): boolean {
  return !!gpu && gpu.vendor !== 'unknown';
}

/**
 * Разбирает вывод nvidia-smi:
 * `NVIDIA GeForce RTX 3060, 12288, 572.16` (имя, память MiB, версия драйвера).
 */
export function parseNvidiaSmi(text: string): GpuInfo | null {
  for (const line of String(text || '').split(/\r?\n/)) {
    const parts = line.split(',').map((s) => s.trim());
    if (parts.length < 2) continue;
    const name = parts[0];
    if (!name) continue;
    const mem = Number(parts[1]);
    const driver = parts[2] ?? '';
    const major = parseInt(driver, 10);
    const info: GpuInfo = { vendor: 'nvidia', name };
    if (Number.isFinite(mem) && mem > 0) info.vramBytes = Math.round(mem) * 1024 * 1024;
    if (Number.isFinite(major) && major > 0) info.driverMajor = major;
    return info;
  }
  return null;
}

/**
 * Разбирает JSON от PowerShell `Get-CimInstance Win32_VideoController | ConvertTo-Json`.
 * Виртуальные адаптеры и Microsoft Basic Render Driver пропускаем; из нескольких
 * карт берём дискретную (NVIDIA/AMD) с наибольшей памятью.
 */
export function parseWmiGpu(json: string): GpuInfo | null {
  let data: unknown;
  try {
    data = JSON.parse(String(json || ''));
  } catch {
    return null;
  }
  const list: any[] = Array.isArray(data) ? data : data && typeof data === 'object' ? [data] : [];
  const skip = /microsoft basic|remote display|virtual|parsec|vmware|hyper-v|citrix|teamviewer|meta|oray|virtio/i;
  const found: { name: string; vram?: number; rank: number }[] = [];
  for (const item of list) {
    const name = String(item?.Name ?? '').trim();
    if (!name || skip.test(name)) continue;
    const vendor = gpuVendorFromName(name);
    const raw = Number(item?.AdapterRAM);
    const vram = Number.isFinite(raw) && raw >= 268435456 ? raw : undefined;
    // дискретная карта важнее встроенной
    const rank = vendor === 'nvidia' ? 4 : vendor === 'amd' ? 3 : vendor === 'intel' ? 1 : 2;
    found.push({ name, vram, rank });
  }
  if (!found.length) return null;
  found.sort((a, b) => b.rank - a.rank || (b.vram ?? 0) - (a.vram ?? 0));
  const best = found[0];
  const info: GpuInfo = { vendor: gpuVendorFromName(best.name), name: best.name };
  if (best.vram) info.vramBytes = best.vram;
  return info;
}

/** Разбирает вывод `lspci -nn` и находит видеокарту. */
export function parseLspciGpu(text: string): GpuInfo | null {
  const lines = String(text || '')
    .split(/\r?\n/)
    .filter((l) => /VGA compatible controller|3D controller|Display controller/i.test(l));
  if (!lines.length) return null;
  const parsed: { info: GpuInfo; rank: number }[] = [];
  for (const line of lines) {
    const idMatch = line.match(/\[([0-9a-f]{4}):[0-9a-f]{4}\]/i);
    // отрезаем «01:00.0 VGA compatible controller [0300]: » в начале строки
    let name = line.replace(/^.*?(?:VGA compatible controller|3D controller|Display controller)[^:]*:\s*/i, '');
    name = name
      .replace(/\s*\[[0-9a-f]{4}:[0-9a-f]{4}\].*$/i, '')
      .replace(/\s*\(rev [^)]+\)\s*$/i, '')
      .trim();
    const vendor = idMatch ? gpuVendorFromPciId(idMatch[1]) : gpuVendorFromName(name);
    if (vendor === 'unknown' && !name) continue;
    const rank = vendor === 'nvidia' ? 4 : vendor === 'amd' ? 3 : vendor === 'intel' ? 1 : 2;
    parsed.push({ info: { vendor, name: name || defaultGpuName(vendor) }, rank });
  }
  if (!parsed.length) return null;
  parsed.sort((a, b) => b.rank - a.rank);
  return parsed[0].info;
}

/** Подпись видеокарты: «NVIDIA GeForce RTX 3060 · 12 ГБ · драйвер 572». */
export function gpuLabel(gpu: GpuInfo | null | undefined): string {
  if (!gpu) return '';
  const parts = [gpu.name];
  if (gpu.vramBytes && gpu.vramBytes > 0) {
    const gb = gpu.vramBytes / 1073741824;
    const text = gb >= 1 ? (Number.isInteger(Math.round(gb * 10) / 10) ? String(Math.round(gb)) : (Math.round(gb * 10) / 10).toFixed(1).replace('.', ',')) : String(Math.round(gpu.vramBytes / 1048576));
    parts.push(text + (gb >= 1 ? ' ГБ' : ' МБ'));
  }
  if (gpu.driverMajor) parts.push('драйвер ' + gpu.driverMajor);
  return parts.join(' · ');
}

/* ---------------- варианты движка ---------------- */

export type RuntimeVariant = 'cpu' | 'vulkan' | 'cuda' | 'metal';

export interface RuntimeVariantInfo {
  id: RuntimeVariant;
  /** Как назвать в интерфейсе. */
  title: string;
  /** Коротко — для строки статуса. */
  note: string;
}

export const RUNTIME_VARIANTS: Record<RuntimeVariant, RuntimeVariantInfo> = {
  cpu: { id: 'cpu', title: 'Процессор (CPU)', note: 'Работает везде, но медленнее — считает только процессор' },
  vulkan: { id: 'vulkan', title: 'Видеокарта · Vulkan', note: 'Любая видеокарта (NVIDIA, AMD, Intel): ускорение в разы, скачивание ~30 МБ' },
  cuda: { id: 'cuda', title: 'Видеокарта · CUDA', note: 'Только NVIDIA: самый быстрый вариант, скачивание ~0,7 ГБ' },
  metal: { id: 'metal', title: 'Apple Metal', note: 'Видеокарта Apple Silicon — встроена в сборку для macOS' }
};

export function runtimeVariantTitle(v: RuntimeVariant): string {
  return RUNTIME_VARIANTS[v]?.title ?? v;
}

/** Минимальная мажорная версия драйвера NVIDIA для CUDA-сборки. */
export function cudaDriverMin(version: string): number {
  return parseInt(version, 10) >= 13 ? 580 : 552;
}

/** Есть ли на платформе хоть какая-то GPU-сборка. */
export function platformHasGpuBuild(platform: string): boolean {
  return platform !== 'mac-arm64' && platform !== 'mac-x64';
}

/**
 * Какой движок поставить, если человек не выбрал вручную:
 * macOS — Metal, NVIDIA с достаточно новым драйвером — CUDA, другая видеокарта — Vulkan,
 * без видеокарты (или arm64) — CPU.
 */
export function recommendedRuntimeVariant(platform: string, gpu: GpuInfo | null | undefined): RuntimeVariant {
  if (platform === 'mac-arm64' || platform === 'mac-x64') return 'metal';
  if (!gpu || gpu.vendor === 'unknown') return 'cpu';
  if (!platformHasGpuBuild(platform)) return 'cpu';
  if (!/x64$/.test(platform)) return 'cpu';
  if (gpu.vendor === 'nvidia' && gpu.driverMajor && gpu.driverMajor >= 552) return 'cuda';
  return 'vulkan';
}

/** Какие варианты движка предлагать на этой платформе. */
export function runtimeVariantOptions(platform: string, gpu: GpuInfo | null | undefined): RuntimeVariant[] {
  if (platform === 'mac-arm64' || platform === 'mac-x64') return ['metal'];
  if (!platformHasGpuBuild(platform)) return ['cpu'];
  if (!/x64$/.test(platform)) return ['cpu', 'vulkan'];
  // CUDA предлагаем только при видеокарте NVIDIA (или когда её не смогли определить)
  const showCuda = !gpu || gpu.vendor === 'nvidia' || gpu.vendor === 'unknown';
  return showCuda ? ['cpu', 'vulkan', 'cuda'] : ['cpu', 'vulkan'];
}

/* ---------------- слои на видеокарту ---------------- */

export interface GpuLayerInput {
  /** Число слоёв модели (из заголовка GGUF). */
  blockCount?: number;
  /** Размер файла модели, байт. */
  modelBytes: number;
  /** Сколько памяти займёт KV-кэш при выбранном окне, байт. */
  kvBytes: number;
  /** Видеопамять, байт (если известна). */
  vramBytes?: number;
}

export interface GpuLayerPlan {
  /** Сколько слоёв отдать видеокарте; 999 — все (движок сам ограничит числом слоёв). */
  ngl: number;
  /** Все ли слои помещаются на видеокарту. */
  all: boolean;
  /** Число слоёв модели (0 — неизвестно). */
  layers: number;
  /** Видеопамять неизвестна — просим движок положить на GPU всё, что получится. */
  unknown?: boolean;
}

/** Сколько видеопамяти оставить системе, драйверу и рабочему столу. */
export function gpuReserveBytes(vramBytes: number): number {
  const MiB = 1024 * 1024;
  return Math.min(2048 * MiB, Math.max(768 * MiB, Math.round(vramBytes * 0.1)));
}

/** Рабочие буферы движка на видеокарте (вычисления, батчи, графы). */
export function gpuComputeBytes(modelBytes: number): number {
  const MiB = 1024 * 1024;
  return Math.min(1024 * MiB, Math.max(256 * MiB, Math.round(Math.max(0, modelBytes) * 0.08)));
}

/** Сколько видеопамяти реально доступно весам и KV-кэшу. */
export function gpuUsableBytes(vramBytes: number, modelBytes = 0): number {
  if (!vramBytes || vramBytes <= 0) return 0;
  return Math.max(0, vramBytes - gpuReserveBytes(vramBytes) - gpuComputeBytes(modelBytes));
}

/** Множитель веса модели в памяти (заголовок, выравнивание тензоров). */
export const GPU_WEIGHT_FACTOR = 1.05;

/** Тип KV-кэша: f16 (по умолчанию) или q8_0 (в 2 раза меньше памяти, нужен Flash Attention). */
export type KvCacheType = 'f16' | 'q8_0';

/** Во сколько раз KV-кэш занимает меньше памяти, чем f16. */
export const KV_QUANT_RATIO: Record<KvCacheType, number> = { f16: 1, q8_0: 34 / 64 };

export function kvCacheTypeTitle(t: KvCacheType): string {
  return t === 'q8_0' ? 'Q8_0' : 'F16';
}

/** Сколько памяти займёт KV-кэш при окне ctx. */
export function kvBytesForCtx(ctx: number, kvBytesPerToken: number, kv: KvCacheType = 'f16'): number {
  return Math.round(Math.max(0, ctx) * Math.max(0, kvBytesPerToken) * KV_QUANT_RATIO[kv]);
}

/**
 * Сколько слоёв модели можно положить на видеокарту: вес модели и KV-кэш должны
 * поместиться в видеопамять за вычетом резерва и рабочих буферов. Остальные слои считает процессор.
 */
export function pickGpuLayers(input: GpuLayerInput): GpuLayerPlan {
  const layers = input.blockCount && input.blockCount > 0 ? Math.round(input.blockCount) : 0;
  if (!input.vramBytes || input.vramBytes <= 0) return { ngl: 999, all: true, layers, unknown: true };
  const usable = gpuUsableBytes(input.vramBytes, input.modelBytes);
  const total = Math.round(Math.max(0, input.modelBytes) * GPU_WEIGHT_FACTOR) + Math.max(0, input.kvBytes);
  if (layers > 0 && total <= usable) return { ngl: layers, all: true, layers };
  if (layers > 0) {
    const perLayer = total / layers;
    const fit = Math.floor(usable / Math.max(1, perLayer));
    const ngl = Math.max(0, Math.min(layers, fit));
    return { ngl, all: false, layers };
  }
  // число слоёв неизвестно — пусть движок положит всё, что влезет
  return { ngl: 999, all: true, layers: 0 };
}

/* ---------------- план запуска: всё на видеокарту ---------------- */

/** Что пробуем при запуске модели: слой на GPU (ngl), окно, тип KV-кэша, Flash Attention. */
export interface GpuServeAttempt {
  /** Сколько слоёв отдать видеокарте: 999 — все, 0 — только процессор. */
  ngl: number;
  ctx: number;
  kv: KvCacheType;
  /** 'on' — включить Flash Attention явно (нужен для q8_0 KV), 'auto' — на усмотрение движка. */
  flashAttn: 'on' | 'auto';
  /** Есть ли смысл в видеокарте для этой попытки. */
  gpu: boolean;
}

export interface GpuServeInput {
  variant: RuntimeVariant;
  /** Число слоёв модели (blockCount), 0 — неизвестно. */
  layers?: number;
  modelBytes: number;
  /** Байт KV-кэша на один токен в f16. */
  kvBytesPerToken: number;
  /** Обученное окно модели, токенов. */
  trainCtx?: number;
  /** Окно, подобранное под оперативную память (вариант для процессора). */
  autoCtx: number;
  /** Окно, выбранное человеком вручную (если задано). */
  manualCtx?: number | null;
  vramBytes?: number;
}

export interface GpuServePlan {
  /** Попытки запуска по порядку: сначала всё на видеокарту, в конце — процессор. */
  attempts: GpuServeAttempt[];
  layers: number;
  vramBytes?: number;
  /** Вес всех слоёв помещается в видеопамять. */
  weightsFit: boolean;
  /** Сколько окна влезает со всеми слоями и KV f16 (0 — даже минимум не влезает). */
  fitCtxF16: number;
  /** Сколько окна влезает со всеми слоями и KV q8_0. */
  fitCtxQ8: number;
  /** Чем ограничен выбор. */
  limitedBy: 'cpu' | 'metal' | 'unknown-vram' | 'vram' | 'manual';
}

function fitCtxStep(bytes: number, kvBytesPerToken: number, kv: KvCacheType, maxCtx: number): number {
  if (!(bytes > 0) || !(kvBytesPerToken > 0)) return 0;
  const maxFit = Math.floor(bytes / (kvBytesPerToken * KV_QUANT_RATIO[kv]));
  if (maxFit < CONTEXT_MIN) return 0;
  const cap = Math.min(maxFit, maxCtx);
  let best = 0;
  for (const step of CONTEXT_STEPS) if (step <= cap) best = step;
  return best >= CONTEXT_MIN ? best : 0;
}

/**
 * План запуска модели с учётом видеокарты: приоритет — чтобы на видеокарте
 * помещалось всё (все слои, KV-кэш и окно). Если окно модели целиком в видеопамять
 * не влезает, окно уменьшается (вплоть до q8_0 KV-кэша), но слои остаются на GPU:
 * частичная раскладка по слоям сильно медленнее. Ручное окно не уменьшаем — под него
 * подбираем число слоёв. Последняя попытка всегда процессорная.
 */
export function planGpuServe(input: GpuServeInput): GpuServePlan {
  const layers = input.layers && input.layers > 0 ? Math.round(input.layers) : 0;
  const kvPerToken = Math.max(0, input.kvBytesPerToken);
  const trainCtx = input.trainCtx && input.trainCtx >= 512 ? Math.round(input.trainCtx) : CONTEXT_MAX;
  const maxCtx = Math.min(CONTEXT_MAX, Math.max(CONTEXT_MIN, trainCtx));
  const manual =
    typeof input.manualCtx === 'number' && Number.isFinite(input.manualCtx) && input.manualCtx >= 512
      ? Math.round(input.manualCtx)
      : null;
  const autoCtx = Math.min(CONTEXT_MAX, Math.max(512, Math.round(input.autoCtx || CONTEXT_MIN)));
  const cpuAttempt: GpuServeAttempt = { ngl: 0, ctx: manual ?? autoCtx, kv: 'f16', flashAttn: 'auto', gpu: false };
  const base = { layers, vramBytes: input.vramBytes, weightsFit: false, fitCtxF16: 0, fitCtxQ8: 0 };

  if (input.variant === 'cpu') {
    return { ...base, attempts: [cpuAttempt], limitedBy: 'cpu' };
  }
  if (input.variant === 'metal') {
    // Apple Silicon: память общая с процессором, все слои идут на Metal; окно — как подобрано под RAM
    return {
      ...base,
      attempts: [{ ngl: 999, ctx: manual ?? Math.min(maxCtx, autoCtx), kv: 'f16', flashAttn: 'auto', gpu: true }, cpuAttempt],
      limitedBy: 'metal'
    };
  }
  const vram = input.vramBytes && input.vramBytes > 0 ? input.vramBytes : 0;
  if (!vram) {
    // Видеопамять неизвестна — просим движок положить всё, он сам ограничит
    return {
      ...base,
      attempts: [
        { ngl: 999, ctx: manual ?? Math.min(maxCtx, autoCtx), kv: 'f16', flashAttn: 'auto', gpu: true },
        cpuAttempt
      ],
      limitedBy: 'unknown-vram'
    };
  }

  const usable = gpuUsableBytes(vram, input.modelBytes);
  const weights = Math.round(Math.max(0, input.modelBytes) * GPU_WEIGHT_FACTOR);
  const weightsFit = weights <= usable;
  const remaining = Math.max(0, usable - weights);
  const fitCtxF16 = weightsFit ? fitCtxStep(remaining, kvPerToken, 'f16', maxCtx) : 0;
  const fitCtxQ8 = weightsFit ? fitCtxStep(remaining, kvPerToken, 'q8_0', maxCtx) : 0;
  const targetCtx = manual ?? maxCtx;
  const attempts: GpuServeAttempt[] = [];
  let limitedBy: GpuServePlan['limitedBy'] = 'vram';

  if (weightsFit && manual) {
    // окно выбрано вручную: его не уменьшаем, подбираем тип KV и число слоёв
    if (kvBytesForCtx(manual, kvPerToken, 'f16') <= remaining) {
      attempts.push({ ngl: 999, ctx: manual, kv: 'f16', flashAttn: 'auto', gpu: true });
    } else if (kvBytesForCtx(manual, kvPerToken, 'q8_0') <= remaining) {
      attempts.push({ ngl: 999, ctx: manual, kv: 'q8_0', flashAttn: 'on', gpu: true });
    }
    limitedBy = 'manual';
  } else if (weightsFit) {
    // авто: все слои на видеокарту, окно — сколько влезает (сначала f16, потом q8_0)
    if (fitCtxF16 >= targetCtx) {
      attempts.push({ ngl: 999, ctx: targetCtx, kv: 'f16', flashAttn: 'auto', gpu: true });
    } else if (fitCtxQ8 > fitCtxF16 && fitCtxQ8 > 0) {
      attempts.push({ ngl: 999, ctx: fitCtxQ8, kv: 'q8_0', flashAttn: 'on', gpu: true });
      if (fitCtxF16 > 0) attempts.push({ ngl: 999, ctx: fitCtxF16, kv: 'f16', flashAttn: 'auto', gpu: true });
    } else if (fitCtxF16 > 0) {
      attempts.push({ ngl: 999, ctx: fitCtxF16, kv: 'f16', flashAttn: 'auto', gpu: true });
    }
  }

  // часть слоёв на видеокарту: основной вариант, если все слои не влезли,
  // или запасной — если все слои на GPU не взлетели
  const partialCtx = manual ?? Math.min(maxCtx, autoCtx);
  if (layers > 0) {
    const partial = pickGpuLayers({
      blockCount: layers,
      modelBytes: input.modelBytes,
      kvBytes: kvBytesForCtx(partialCtx, kvPerToken, 'f16'),
      vramBytes: vram
    });
    if (partial.ngl > 0) {
      const pa: GpuServeAttempt = { ngl: partial.all ? 999 : partial.ngl, ctx: partialCtx, kv: 'f16', flashAttn: 'auto', gpu: true };
      if (!attempts.some((a) => a.ngl === pa.ngl && a.ctx === pa.ctx && a.kv === pa.kv)) attempts.push(pa);
    }
  }
  attempts.push(cpuAttempt);
  return { ...base, weightsFit, fitCtxF16, fitCtxQ8, attempts, limitedBy };
}

/* ---------------- разбор лога llama-server ---------------- */

export interface LlamaKvBuffer {
  device: string;
  bytes: number;
}

export interface LlamaLogInfo {
  /** Сколько слоёв движок сообщил как выгруженные на GPU. */
  offloaded?: { gpu: number; total: number };
  ctx?: number;
  /** Значение flash_attn из лога: enabled / disabled / auto. */
  flashAttn?: string;
  /** Буферы KV-кэша по устройствам (CPU, CUDA0, Vulkan0, Metal…). */
  kvBuffers: LlamaKvBuffer[];
  /** KV-кэш целиком на видеокарте (true), целиком в RAM (false), неизвестно (undefined). */
  kvOnGpu?: boolean;
}

/**
 * Разбирает лог llama-server (запуск с -lv 4): сколько слоёв ушло на видео­карту,
 * где лежит KV-кэш (буферы по устройствам), какое окно и Flash Attention.
 * По этим строкам видно, правда ли считает видеокарта, а не тихий откат на процессор.
 */
export function parseLlamaLog(text: string): LlamaLogInfo {
  const out: LlamaLogInfo = { kvBuffers: [] };
  const src = String(text || '');
  const off = /load_tensors:\s*offloaded\s+(\d+)\/(\d+)\s+layers to GPU/.exec(src);
  if (off) out.offloaded = { gpu: Number(off[1]), total: Number(off[2]) };
  const ctx = /llama_context:\s+n_ctx\s*=\s*(\d+)/.exec(src);
  if (ctx) out.ctx = Number(ctx[1]);
  const fa = /llama_context:\s+flash_attn\s*=\s*(\w+)/.exec(src);
  if (fa) out.flashAttn = fa[1];
  const kvRe = /llama_kv_cache:\s+(.+?)\s+KV buffer size\s*=\s*([\d.,]+)\s*MiB/g;
  let m: RegExpExecArray | null;
  while ((m = kvRe.exec(src))) {
    const device = m[1].trim();
    const mib = Number(m[2].replace(',', '.'));
    if (!device || !Number.isFinite(mib)) continue;
    out.kvBuffers.push({ device, bytes: Math.round(mib * 1024 * 1024) });
  }
  if (out.kvBuffers.length) {
    let gpu = 0;
    let cpu = 0;
    for (const b of out.kvBuffers) {
      if (/cpu/i.test(b.device)) cpu += b.bytes;
      else gpu += b.bytes;
    }
    out.kvOnGpu = gpu > 0 && cpu === 0;
  }
  return out;
}
