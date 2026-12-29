import { describe, expect, it } from 'vitest';
import {
  RUNTIME_VARIANTS,
  cudaDriverMin,
  defaultGpuName,
  gpuLabel,
  gpuReserveBytes,
  gpuUsableBytes,
  gpuVendorFromName,
  gpuVendorFromPciId,
  isGpuAccelerated,
  kvBytesForCtx,
  kvCacheTypeTitle,
  parseLlamaLog,
  parseLspciGpu,
  parseNvidiaSmi,
  parseWmiGpu,
  pickGpuLayers,
  planGpuServe,
  recommendedRuntimeVariant,
  runtimeVariantOptions,
  runtimeVariantTitle
} from '../src/gpu';
import { pickRuntimeAssets } from '../src/localModel';

const GiB = 1024 ** 3;
const MiB = 1024 ** 2;

describe('определение видеокарты', () => {
  it('производитель по названию', () => {
    expect(gpuVendorFromName('NVIDIA GeForce RTX 3060')).toBe('nvidia');
    expect(gpuVendorFromName('AMD Radeon RX 6700 XT')).toBe('amd');
    expect(gpuVendorFromName('Intel(R) Arc(TM) A770 Graphics')).toBe('intel');
    expect(gpuVendorFromName('Intel(R) UHD Graphics 620')).toBe('intel');
    expect(gpuVendorFromName('Apple M3 Pro')).toBe('apple');
    expect(gpuVendorFromName('Some Display Adapter')).toBe('unknown');
  });

  it('производитель по PCI-ID из sysfs', () => {
    expect(gpuVendorFromPciId('0x10de')).toBe('nvidia');
    expect(gpuVendorFromPciId('0x1002')).toBe('amd');
    expect(gpuVendorFromPciId('0x8086')).toBe('intel');
    expect(gpuVendorFromPciId('0x1234')).toBe('unknown');
    expect(defaultGpuName('nvidia')).toBe('NVIDIA GPU');
  });

  it('nvidia-smi: имя, память и версия драйвера', () => {
    const gpu = parseNvidiaSmi('NVIDIA GeForce RTX 3060, 12288, 572.16\n');
    expect(gpu).toEqual({ vendor: 'nvidia', name: 'NVIDIA GeForce RTX 3060', vramBytes: 12288 * MiB, driverMajor: 572 });
    const two = parseNvidiaSmi('NVIDIA A, 8192, 550.54\nNVIDIA B, 24576, 580.1');
    expect(two!.name).toBe('NVIDIA A');
    const noMem = parseNvidiaSmi('NVIDIA Tesla T4, [N/A], 535.1');
    expect(noMem!.vramBytes).toBeUndefined();
    expect(noMem!.driverMajor).toBe(535);
    expect(parseNvidiaSmi('command not found')).toBeNull();
    expect(parseNvidiaSmi('')).toBeNull();
  });

  it('WMI: виртуальные адаптеры пропускаются, дискретная карта важнее встроенной', () => {
    const json = JSON.stringify([
      { Name: 'Microsoft Basic Render Driver', AdapterRAM: 0, DriverVersion: '10.0' },
      { Name: 'Intel(R) UHD Graphics 620', AdapterRAM: 1073741824, DriverVersion: '27.20' },
      { Name: 'NVIDIA GeForce RTX 3060', AdapterRAM: 4293918720, DriverVersion: '31.0.15.3699' }
    ]);
    const gpu = parseWmiGpu(json)!;
    expect(gpu.vendor).toBe('nvidia');
    expect(gpu.name).toBe('NVIDIA GeForce RTX 3060');
    expect(gpu.vramBytes).toBe(4293918720);
    expect(parseWmiGpu(JSON.stringify({ Name: 'AMD Radeon RX 580', AdapterRAM: 8589934592 }))!.vendor).toBe('amd');
    expect(parseWmiGpu(JSON.stringify([{ Name: 'Parsec Virtual Display Adapter', AdapterRAM: 0 }]))).toBeNull();
    expect(parseWmiGpu('не json')).toBeNull();
  });

  it('lspci: берём дискретную карту и чистим имя', () => {
    const text = [
      '00:00.0 Host bridge [0600]: Intel Corporation 12th Gen [8086:4660]',
      '00:02.0 VGA compatible controller [0300]: Intel Corporation AlderLake-S GT1 [8086:4692] (rev 0c)',
      '01:00.0 VGA compatible controller [0300]: NVIDIA Corporation GA106 [GeForce RTX 3060 Lite Hash Rate] [10de:2504] (rev a1)'
    ].join('\n');
    const gpu = parseLspciGpu(text)!;
    expect(gpu.vendor).toBe('nvidia');
    expect(gpu.name).toContain('NVIDIA Corporation');
    expect(gpu.name).toContain('GeForce RTX 3060');
    expect(gpu.name).not.toContain('[10de:2504]');
    expect(gpu.name).not.toContain('(rev');
    expect(parseLspciGpu('00:00.0 Host bridge [0600]: Intel Corporation')).toBeNull();
  });

  it('подпись карты', () => {
    expect(gpuLabel({ vendor: 'nvidia', name: 'RTX 3060', vramBytes: 12 * GiB, driverMajor: 572 })).toBe('RTX 3060 · 12 ГБ · драйвер 572');
    expect(gpuLabel({ vendor: 'intel', name: 'Intel UHD 620', vramBytes: 16 * GiB })).toBe('Intel UHD 620 · 16 ГБ');
    expect(gpuLabel(null)).toBe('');
    expect(isGpuAccelerated({ vendor: 'unknown', name: 'x' })).toBe(false);
    expect(isGpuAccelerated({ vendor: 'amd', name: 'x' })).toBe(true);
  });
});

describe('варианты движка', () => {
  const nv = { vendor: 'nvidia' as const, name: 'NVIDIA RTX 3060', vramBytes: 12 * GiB, driverMajor: 580 };
  const nvOld = { vendor: 'nvidia' as const, name: 'NVIDIA GTX 1050', driverMajor: 530 };
  const amd = { vendor: 'amd' as const, name: 'AMD Radeon RX 6700 XT', vramBytes: 12 * GiB };
  const intel = { vendor: 'intel' as const, name: 'Intel UHD 620' };

  it('рекомендация: mac — Metal, NVIDIA с новым драйвером — CUDA, другая карта — Vulkan, без карты — CPU', () => {
    expect(recommendedRuntimeVariant('mac-arm64', null)).toBe('metal');
    expect(recommendedRuntimeVariant('win-x64', nv)).toBe('cuda');
    expect(recommendedRuntimeVariant('linux-x64', nv)).toBe('cuda');
    expect(recommendedRuntimeVariant('win-x64', nvOld)).toBe('vulkan');
    expect(recommendedRuntimeVariant('win-x64', amd)).toBe('vulkan');
    expect(recommendedRuntimeVariant('win-x64', intel)).toBe('vulkan');
    expect(recommendedRuntimeVariant('win-x64', null)).toBe('cpu');
    expect(recommendedRuntimeVariant('win-arm64', amd)).toBe('cpu');
  });

  it('что предлагать в интерфейсе', () => {
    expect(runtimeVariantOptions('mac-arm64', null)).toEqual(['metal']);
    expect(runtimeVariantOptions('win-x64', nv)).toEqual(['cpu', 'vulkan', 'cuda']);
    expect(runtimeVariantOptions('win-x64', amd)).toEqual(['cpu', 'vulkan']);
    expect(runtimeVariantOptions('win-x64', null)).toEqual(['cpu', 'vulkan', 'cuda']);
    expect(runtimeVariantOptions('linux-arm64', amd)).toEqual(['cpu', 'vulkan']);
    expect(runtimeVariantTitle('cuda')).toBe(RUNTIME_VARIANTS.cuda.title);
  });

  it('минимальные драйверы для CUDA', () => {
    expect(cudaDriverMin('12.4')).toBe(552);
    expect(cudaDriverMin('13.5')).toBe(580);
  });
});

describe('подбор архивов движка под видеокарту', () => {
  const names = [
    'cudart-llama-bin-win-cuda-12.4-x64.zip',
    'cudart-llama-bin-win-cuda-13.5-x64.zip',
    'cudart-llama-bin-win-cuda-13.5-arm64.zip',
    'llama-b13724-bin-win-cpu-x64.zip',
    'llama-b13724-bin-win-cpu-arm64.zip',
    'llama-b13724-bin-win-cuda-12.4-x64.zip',
    'llama-b13724-bin-win-cuda-13.5-x64.zip',
    'llama-b13724-bin-win-cuda-13.5-arm64.zip',
    'llama-b13724-bin-win-vulkan-arm64.zip',
    'llama-b13724-bin-win-vulkan-x64.zip',
    'llama-b13724-bin-win-sycl-x64.zip',
    'llama-b13724-bin-ubuntu-x64.tar.gz',
    'llama-b13724-bin-ubuntu-arm64.tar.gz',
    'llama-b13724-bin-ubuntu-vulkan-x64.tar.gz',
    'llama-b13724-bin-ubuntu-vulkan-arm64.tar.gz',
    'llama-b13724-bin-ubuntu-cuda-12.8-x64.tar.gz',
    'llama-b13724-bin-ubuntu-cuda-13.5-x64.tar.gz',
    'cudart-llama-b13724-bin-ubuntu-cuda-12.8-x64.tar.gz',
    'cudart-llama-b13724-bin-ubuntu-cuda-13.5-x64.tar.gz',
    'llama-b13724-bin-macos-arm64.tar.gz'
  ];

  it('CPU — как раньше', () => {
    expect(pickRuntimeAssets(names, 'win-x64', 'cpu')).toEqual({ name: 'llama-b13724-bin-win-cpu-x64.zip', archive: 'zip', extra: [] });
    expect(pickRuntimeAssets(names, 'linux-x64', 'cpu')).toEqual({ name: 'llama-b13724-bin-ubuntu-x64.tar.gz', archive: 'tar.gz', extra: [] });
    expect(pickRuntimeAssets(names, 'mac-arm64', 'metal')).toEqual({ name: 'llama-b13724-bin-macos-arm64.tar.gz', archive: 'tar.gz', extra: [] });
  });

  it('Vulkan — для Windows и Linux', () => {
    expect(pickRuntimeAssets(names, 'win-x64', 'vulkan')).toEqual({ name: 'llama-b13724-bin-win-vulkan-x64.zip', archive: 'zip', extra: [] });
    expect(pickRuntimeAssets(names, 'linux-x64', 'vulkan')).toEqual({ name: 'llama-b13724-bin-ubuntu-vulkan-x64.tar.gz', archive: 'tar.gz', extra: [] });
    expect(pickRuntimeAssets(names, 'linux-arm64', 'vulkan')).toEqual({ name: 'llama-b13724-bin-ubuntu-vulkan-arm64.tar.gz', archive: 'tar.gz', extra: [] });
    expect(pickRuntimeAssets(names, 'win-arm64', 'vulkan')).toEqual({ name: 'llama-b13724-bin-win-vulkan-arm64.zip', archive: 'zip', extra: [] });
  });

  it('CUDA: новые драйверы — CUDA 13, постарше — CUDA 12, старые — не предлагаем', () => {
    expect(pickRuntimeAssets(names, 'win-x64', 'cuda', 580)).toEqual({
      name: 'llama-b13724-bin-win-cuda-13.5-x64.zip',
      archive: 'zip',
      extra: ['cudart-llama-bin-win-cuda-13.5-x64.zip']
    });
    expect(pickRuntimeAssets(names, 'win-x64', 'cuda', 572)).toEqual({
      name: 'llama-b13724-bin-win-cuda-12.4-x64.zip',
      archive: 'zip',
      extra: ['cudart-llama-bin-win-cuda-12.4-x64.zip']
    });
    expect(pickRuntimeAssets(names, 'win-x64', 'cuda', 540)).toBeNull();
    expect(pickRuntimeAssets(names, 'linux-x64', 'cuda', 590)).toEqual({
      name: 'llama-b13724-bin-ubuntu-cuda-13.5-x64.tar.gz',
      archive: 'tar.gz',
      extra: ['cudart-llama-b13724-bin-ubuntu-cuda-13.5-x64.tar.gz']
    });
    expect(pickRuntimeAssets(names, 'linux-x64', 'cuda', 560)).toEqual({
      name: 'llama-b13724-bin-ubuntu-cuda-12.8-x64.tar.gz',
      archive: 'tar.gz',
      extra: ['cudart-llama-b13724-bin-ubuntu-cuda-12.8-x64.tar.gz']
    });
    // драйвер не определили — берём самую свежую CUDA-сборку
    expect(pickRuntimeAssets(names, 'win-x64', 'cuda')!.name).toBe('llama-b13724-bin-win-cuda-13.5-x64.zip');
    expect(pickRuntimeAssets(names, 'win-arm64', 'cuda', 590)).toBeNull();
  });

  it('нет нужных архивов — null', () => {
    expect(pickRuntimeAssets([], 'win-x64', 'vulkan')).toBeNull();
    expect(pickRuntimeAssets(['llama-b13724-bin-win-cpu-x64.zip'], 'win-x64', 'cuda', 590)).toBeNull();
  });
});

describe('раскладка слоёв по видеопамяти', () => {
  const qwen = { blockCount: 28, modelBytes: 639446688, kvBytes: 32768 * 114688 };

  it('вся модель с KV-кэшем помещается — отдаём все слои', () => {
    const p = pickGpuLayers({ ...qwen, vramBytes: 12 * GiB });
    expect(p.ngl).toBe(28);
    expect(p.all).toBe(true);
    expect(p.layers).toBe(28);
  });

  it('не влезает целиком — часть слоёв на видеокарту, остальное процессору', () => {
    const p = pickGpuLayers({ ...qwen, vramBytes: 4 * GiB });
    expect(p.all).toBe(false);
    expect(p.ngl).toBe(20);
    expect(p.ngl).toBeGreaterThan(0);
    expect(p.ngl).toBeLessThan(28);
    // память под ngl слоёв укладывается в бюджет (вес с запасом + KV-кэш)
    const usable = gpuUsableBytes(4 * GiB, qwen.modelBytes);
    expect((p.ngl / 28) * (qwen.modelBytes * 1.05 + qwen.kvBytes)).toBeLessThanOrEqual(usable);
    // резерв — не меньше 768 МБ и не больше 2 ГБ
    expect(gpuReserveBytes(4 * GiB)).toBe(768 * MiB);
    expect(gpuReserveBytes(24 * GiB)).toBe(2048 * MiB);
  });

  it('мало памяти — несколько слоёв, совсем мало — ни одного', () => {
    const p2 = pickGpuLayers({ ...qwen, vramBytes: 2 * GiB });
    expect(p2.ngl).toBe(6);
    expect(p2.all).toBe(false);
    const p1 = pickGpuLayers({ ...qwen, vramBytes: 1 * GiB });
    expect(p1.ngl).toBe(0);
    expect(p1.all).toBe(false);
  });

  it('видеопамять неизвестна — просим движок положить на GPU всё, что влезет', () => {
    const p = pickGpuLayers({ ...qwen, vramBytes: 0 });
    expect(p).toEqual({ ngl: 999, all: true, layers: 28, unknown: true });
  });

  it('число слоёв неизвестно — тоже 999', () => {
    const p = pickGpuLayers({ modelBytes: 639446688, kvBytes: 0, vramBytes: 12 * GiB });
    expect(p.ngl).toBe(999);
  });
});

describe('план запуска: всё на видеокарту', () => {
  const base = {
    layers: 32,
    modelBytes: 4 * GiB,
    kvBytesPerToken: 131072,
    trainCtx: 32768,
    autoCtx: 16384
  };

  it('всё помещается в видеопамять — все слои, f16 KV, полное окно модели', () => {
    const p = planGpuServe({ ...base, variant: 'cuda', vramBytes: 16 * GiB });
    expect(p.weightsFit).toBe(true);
    expect(p.fitCtxF16).toBe(32768);
    expect(p.limitedBy).toBe('vram');
    expect(p.attempts[0]).toEqual({ ngl: 999, ctx: 32768, kv: 'f16', flashAttn: 'auto', gpu: true });
    // запасной вариант — те же все слои, но с окном под оперативную память
    expect(p.attempts[1]).toEqual({ ngl: 999, ctx: base.autoCtx, kv: 'f16', flashAttn: 'auto', gpu: true });
    expect(p.attempts[p.attempts.length - 1]).toEqual({ ngl: 0, ctx: base.autoCtx, kv: 'f16', flashAttn: 'auto', gpu: false });
  });

  it('в 8 ГБ окно 32K не влезает в f16 — те же слои, но KV q8_0 и Flash Attention', () => {
    const p = planGpuServe({ ...base, variant: 'vulkan', vramBytes: 8 * GiB });
    expect(p.fitCtxF16).toBe(16384);
    expect(p.fitCtxQ8).toBe(32768);
    expect(p.attempts[0]).toEqual({ ngl: 999, ctx: 32768, kv: 'q8_0', flashAttn: 'on', gpu: true });
    // запасной вариант — f16 с меньшим окном, но тоже все слои на GPU
    expect(p.attempts[1]).toEqual({ ngl: 999, ctx: 16384, kv: 'f16', flashAttn: 'auto', gpu: true });
    expect(p.attempts[p.attempts.length - 1].ngl).toBe(0);
  });

  it('вес не помещается — часть слоёв на видеокарту, окно как на процессоре', () => {
    const p = planGpuServe({ ...base, variant: 'vulkan', vramBytes: 5 * GiB });
    expect(p.weightsFit).toBe(false);
    expect(p.fitCtxF16).toBe(0);
    expect(p.attempts[0].ngl).toBe(20);
    expect(p.attempts[0].ngl).toBeLessThan(32);
    expect(p.attempts[0].ctx).toBe(base.autoCtx);
    expect(p.attempts[0].gpu).toBe(true);
    expect(p.limitedBy).toBe('vram');
  });

  it('ручное окно не уменьшаем: под него — q8_0 KV или часть слоёв', () => {
    const q8 = planGpuServe({ ...base, variant: 'cuda', vramBytes: 8 * GiB, manualCtx: 32768 });
    expect(q8.attempts[0]).toEqual({ ngl: 999, ctx: 32768, kv: 'q8_0', flashAttn: 'on', gpu: true });
    expect(q8.limitedBy).toBe('manual');
    const part = planGpuServe({ ...base, variant: 'cuda', vramBytes: 8 * GiB, manualCtx: 65536 });
    expect(part.attempts[0].ctx).toBe(65536);
    expect(part.attempts[0].ngl).toBe(18);
    expect(part.attempts[0].kv).toBe('f16');
    expect(part.limitedBy).toBe('manual');
  });

  it('процессорный движок — одна попытка без видеокарты', () => {
    const p = planGpuServe({ ...base, variant: 'cpu', vramBytes: 16 * GiB });
    expect(p.attempts).toEqual([{ ngl: 0, ctx: base.autoCtx, kv: 'f16', flashAttn: 'auto', gpu: false }]);
    expect(p.limitedBy).toBe('cpu');
    const m = planGpuServe({ ...base, variant: 'cpu', manualCtx: 8192, vramBytes: 16 * GiB });
    expect(m.attempts[0].ctx).toBe(8192);
  });

  it('Metal: все слои на Apple Silicon, окно под общую память', () => {
    const p = planGpuServe({ ...base, variant: 'metal' });
    expect(p.limitedBy).toBe('metal');
    expect(p.attempts[0]).toEqual({ ngl: 999, ctx: base.autoCtx, kv: 'f16', flashAttn: 'auto', gpu: true });
    expect(p.attempts[1].gpu).toBe(false);
  });

  it('видеопамять неизвестна — все слои, решает движок', () => {
    const p = planGpuServe({ ...base, variant: 'vulkan' });
    expect(p.limitedBy).toBe('unknown-vram');
    expect(p.attempts[0].ngl).toBe(999);
    expect(p.attempts[0].ctx).toBe(base.autoCtx);
  });

  it('очень мало видеопамяти — сразу процессор', () => {
    const p = planGpuServe({ ...base, variant: 'vulkan', vramBytes: 1 * GiB });
    expect(p.weightsFit).toBe(false);
    expect(p.attempts).toHaveLength(1);
    expect(p.attempts[0]).toEqual({ ngl: 0, ctx: base.autoCtx, kv: 'f16', flashAttn: 'auto', gpu: false });
  });

  it('q8_0 KV-кэш вдвое меньше f16', () => {
    expect(kvBytesForCtx(8192, 131072, 'f16')).toBe(8192 * 131072);
    expect(kvBytesForCtx(8192, 131072, 'q8_0')).toBe(Math.round((8192 * 131072 * 34) / 64));
    expect(kvCacheTypeTitle('q8_0')).toBe('Q8_0');
  });
});

describe('разбор лога llama-server', () => {
  const gpuLog = [
    'load_tensors: offloading output layer to GPU',
    'load_tensors: offloading 29 repeating layers to GPU',
    'load_tensors: offloaded 31/31 layers to GPU',
    'llama_context: n_ctx                 = 8192',
    'llama_context: flash_attn            = enabled',
    'llama_kv_cache:      CUDA0 KV buffer size =  1024.00 MiB',
    'llama_kv_cache:        CPU KV buffer size =     0.00 MiB'
  ].join('\n');

  it('видеокарта: все слои на GPU, KV-кэш на GPU, Flash Attention', () => {
    const info = parseLlamaLog(gpuLog);
    expect(info.offloaded).toEqual({ gpu: 31, total: 31 });
    expect(info.ctx).toBe(8192);
    expect(info.flashAttn).toBe('enabled');
    expect(info.kvBuffers.map((b) => b.device)).toEqual(['CUDA0', 'CPU']);
    expect(info.kvOnGpu).toBe(true);
  });

  it('тихий откат на процессор: 0 слоёв на GPU и KV-кэш в RAM', () => {
    const info = parseLlamaLog(gpuLog.replace('offloaded 31/31', 'offloaded 0/31').replace('CUDA0', 'CPU'));
    expect(info.offloaded).toEqual({ gpu: 0, total: 31 });
    expect(info.kvOnGpu).toBe(false);
  });

  it('Vulkan и частичная раскладка: KV-кэш и на GPU, и в RAM', () => {
    const vk = parseLlamaLog(gpuLog.replace('CUDA0', 'Vulkan0'));
    expect(vk.kvOnGpu).toBe(true);
    const mixed = parseLlamaLog(
      gpuLog
        .replace('offloaded 31/31', 'offloaded 20/31')
        .replace('CUDA0 KV buffer size =  1024.00 MiB', 'CUDA0 KV buffer size =   512.00 MiB')
        .replace('CPU KV buffer size =     0.00 MiB', 'CPU KV buffer size =   512.00 MiB')
    );
    expect(mixed.offloaded).toEqual({ gpu: 20, total: 31 });
    expect(mixed.kvOnGpu).toBe(false);
  });

  it('лог без нужных строк — пустые поля, а не ошибка', () => {
    expect(parseLlamaLog('')).toEqual({ kvBuffers: [] });
    expect(parseLlamaLog('llama_model_load: loading model\n').kvOnGpu).toBeUndefined();
  });
});
