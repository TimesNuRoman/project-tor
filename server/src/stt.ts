/**
 * Локальное распознавание речи для голосового звонка:
 *  - Whisper (whisper.cpp): модели small / medium q5 / large-v3-turbo q5;
 *  - sherpa-onnx: быстрые русские модели Vosk (Zipformer2 int8) и NVIDIA Parakeet v3 (NeMo TDT 0.6B int8).
 * Движки и модели ставятся на компьютер, речь распознаётся офлайн и бесплатно.
 */
import { execFile, spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { cpus } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { detectPlatform, type LocalPlatform } from '@panel/core';
import { download } from './localModel.js';

function dataRoot(): string {
  return process.env.PANEL_DATA_DIR ?? resolve(process.cwd(), 'data');
}

/** Папка локального распознавания речи. */
export function sttDir(): string {
  return resolve(dataRoot(), 'stt');
}

/** Движок whisper.cpp (существующие установки — здесь). */
function engineDir(): string {
  return resolve(sttDir(), 'engine');
}

/** Движок sherpa-onnx (Vosk и Parakeet). */
function sherpaDir(): string {
  return resolve(sttDir(), 'engine-sherpa');
}

/** Движок sherpa-onnx с поддержкой CUDA (Vosk и Parakeet на видеокарте). */
function sherpaCudaDir(): string {
  return resolve(sttDir(), 'engine-sherpa-cuda');
}

function modelsDir(): string {
  return resolve(sttDir(), 'models');
}

function ensureDir(dir: string): string {
  mkdirSync(dir, { recursive: true });
  return dir;
}

/* ---------------- модели распознавания ---------------- */

export type SttEngineId = 'whisper' | 'sherpa';

export interface SttModelFileSpec {
  /** Локальный путь файла (для whisper — имя файла в models/, для sherpa — внутри каталога модели). */
  path: string;
  url: string;
  sizeBytes: number;
}

export interface SttModelSpec {
  id: string;
  engine: SttEngineId;
  title: string;
  note: string;
  /** Суммарный размер файлов модели. */
  sizeBytes: number;
  files: SttModelFileSpec[];
  /** Тип модели sherpa-onnx (transducer — только для zipformer/Vosk; NeMo Parakeet определяет себя сам). */
  modelType?: string;
}

export const STT_MODELS: SttModelSpec[] = [
  {
    id: 'turbo',
    engine: 'whisper',
    title: 'Whisper · Точный (large-v3-turbo)',
    note: 'Большая модель Whisper — лучшее качество распознавания, но на CPU считается медленно',
    sizeBytes: 574041195,
    files: [
      {
        path: 'ggml-large-v3-turbo-q5_0.bin',
        url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin',
        sizeBytes: 574041195
      }
    ]
  },
  {
    id: 'medium',
    engine: 'whisper',
    title: 'Whisper · Средний (medium q5)',
    note: 'Средняя модель Whisper с квантизацией q5 — компромисс качества и скорости',
    sizeBytes: 539212467,
    files: [
      {
        path: 'ggml-medium-q5_0.bin',
        url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-medium-q5_0.bin',
        sizeBytes: 539212467
      }
    ]
  },
  {
    id: 'small',
    engine: 'whisper',
    title: 'Whisper · Быстрый (small)',
    note: 'Меньше и быстрее большой модели — для слабого компьютера',
    sizeBytes: 190085487,
    files: [
      {
        path: 'ggml-small-q5_1.bin',
        url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin',
        sizeBytes: 190085487
      }
    ]
  },
  {
    id: 'vosk-small',
    engine: 'sherpa',
    modelType: 'transducer',
    title: 'Vosk · Компактный русский',
    note: 'Самое быстрое распознавание русского на CPU (Vosk Zipformer2 int8): доли секунды на фразу',
    sizeBytes: 26664874,
    files: [
      {
        path: 'encoder.int8.onnx',
        url: 'https://huggingface.co/alphacep/vosk-model-small-ru/resolve/main/am/encoder.int8.onnx',
        sizeBytes: 25090964
      },
      {
        path: 'decoder.int8.onnx',
        url: 'https://huggingface.co/alphacep/vosk-model-small-ru/resolve/main/am/decoder.int8.onnx',
        sizeBytes: 1307950
      },
      {
        path: 'joiner.int8.onnx',
        url: 'https://huggingface.co/alphacep/vosk-model-small-ru/resolve/main/am/joiner.int8.onnx',
        sizeBytes: 259572
      },
      {
        path: 'tokens.txt',
        url: 'https://huggingface.co/alphacep/vosk-model-small-ru/resolve/main/lang/tokens.txt',
        sizeBytes: 6388
      }
    ]
  },
  {
    id: 'vosk-ru',
    engine: 'sherpa',
    modelType: 'transducer',
    title: 'Vosk · Полный русский',
    note: 'Полная русская модель Vosk: точнее компактной, но всё равно в разы быстрее Whisper',
    sizeBytes: 72468733,
    files: [
      {
        path: 'encoder.int8.onnx',
        url: 'https://huggingface.co/alphacep/vosk-model-ru/resolve/main/am-onnx/encoder.int8.onnx',
        sizeBytes: 70876638
      },
      {
        path: 'decoder.int8.onnx',
        url: 'https://huggingface.co/alphacep/vosk-model-ru/resolve/main/am-onnx/decoder.int8.onnx',
        sizeBytes: 1326290
      },
      {
        path: 'joiner.int8.onnx',
        url: 'https://huggingface.co/alphacep/vosk-model-ru/resolve/main/am-onnx/joiner.int8.onnx',
        sizeBytes: 259417
      },
      {
        path: 'tokens.txt',
        url: 'https://huggingface.co/alphacep/vosk-model-ru/resolve/main/lang/tokens.txt',
        sizeBytes: 6388
      }
    ]
  },
  {
    id: 'parakeet',
    engine: 'sherpa',
    title: 'NVIDIA Parakeet v3',
    note: 'NeMo Parakeet TDT 0.6B v3 (int8): русский и ещё 24 языка, пунктуация и заглавные; на CPU в разы быстрее Whisper',
    sizeBytes: 671607391,
    files: [
      {
        path: 'encoder.int8.onnx',
        url: 'https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/main/encoder.int8.onnx',
        sizeBytes: 653312901
      },
      {
        path: 'decoder.int8.onnx',
        url: 'https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/main/decoder.int8.onnx',
        sizeBytes: 11845274
      },
      {
        path: 'joiner.int8.onnx',
        url: 'https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/main/joiner.int8.onnx',
        sizeBytes: 6355277
      },
      {
        path: 'tokens.txt',
        url: 'https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/main/tokens.txt',
        sizeBytes: 93939
      }
    ]
  },
  {
    id: 'parakeet-ru',
    engine: 'sherpa',
    title: 'NVIDIA Parakeet Ultra · русский',
    note: 'NeMo Parakeet TDT 0.6B Ultra (int8): дообучен под русский язык, пунктуация и заглавные; быстрее Whisper, на GPU ещё быстрее',
    sizeBytes: 671607441,
    files: [
      {
        path: 'encoder.int8.onnx',
        url: 'https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-ultra-int8/resolve/main/encoder.int8.onnx',
        sizeBytes: 653312951
      },
      {
        path: 'decoder.int8.onnx',
        url: 'https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-ultra-int8/resolve/main/decoder.int8.onnx',
        sizeBytes: 11845274
      },
      {
        path: 'joiner.int8.onnx',
        url: 'https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-ultra-int8/resolve/main/joiner.int8.onnx',
        sizeBytes: 6355277
      },
      {
        path: 'tokens.txt',
        url: 'https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-ultra-int8/resolve/main/tokens.txt',
        sizeBytes: 93939
      }
    ]
  }
];

export function findSttModel(id: string): SttModelSpec | undefined {
  return STT_MODELS.find((m) => m.id === id);
}

function whisperModelPath(spec: SttModelSpec): string {
  return join(modelsDir(), spec.files[0].path);
}

function sherpaModelDir(spec: SttModelSpec): string {
  return join(modelsDir(), spec.id);
}

/** Факт установки модели: все её файлы лежат на месте. */
export function isSttModelInstalled(id: string): boolean {
  const spec = findSttModel(id);
  if (!spec) return false;
  if (spec.engine === 'whisper') return existsSync(whisperModelPath(spec));
  const dir = sherpaModelDir(spec);
  return spec.files.every((f) => existsSync(join(dir, f.path)));
}

/* ---------------- движки ---------------- */

export interface WhisperAsset {
  name: string;
  url: string;
  sizeBytes: number;
}

const WHISPER_TAG = 'b5907';
const WHISPER_RELEASE = 'https://github.com/ggml-org/whisper.cpp/releases/download/' + WHISPER_TAG + '/';

/** Готовая сборка whisper.cpp под платформу. */
export function whisperAsset(platform: LocalPlatform = detectPlatform()): WhisperAsset | null {
  switch (platform) {
    case 'win-x64':
      return { name: 'whisper-bin-x64.zip', url: WHISPER_RELEASE + 'whisper-bin-x64.zip', sizeBytes: 9200000 };
    case 'win-arm64':
      return { name: 'whisper-bin-win-cpu-arm64.zip', url: WHISPER_RELEASE + 'whisper-bin-win-cpu-arm64.zip', sizeBytes: 4400000 };
    case 'linux-x64':
      return { name: 'whisper-bin-ubuntu-x64.tar.gz', url: WHISPER_RELEASE + 'whisper-bin-ubuntu-x64.tar.gz', sizeBytes: 10400000 };
    case 'linux-arm64':
      return { name: 'whisper-bin-ubuntu-arm64.tar.gz', url: WHISPER_RELEASE + 'whisper-bin-ubuntu-arm64.tar.gz', sizeBytes: 4600000 };
    default:
      return null;
  }
}

const SHERPA_TAG = 'v2.0.4';
const SHERPA_RELEASE = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/' + SHERPA_TAG + '/';

/** Готовая сборка sherpa-onnx (Vosk и Parakeet) под платформу. */
export function sherpaAsset(platform: LocalPlatform = detectPlatform()): WhisperAsset | null {
  switch (platform) {
    case 'win-x64':
      return {
        name: 'sherpa-onnx-v2.0.4-win-x64-shared-MD-Release-no-tts.tar.bz2',
        url: SHERPA_RELEASE + 'sherpa-onnx-v2.0.4-win-x64-shared-MD-Release-no-tts.tar.bz2',
        sizeBytes: 27600878
      };
    case 'win-arm64':
      return {
        name: 'sherpa-onnx-v2.0.4-win-arm64-shared-MD-Release-no-tts.tar.bz2',
        url: SHERPA_RELEASE + 'sherpa-onnx-v2.0.4-win-arm64-shared-MD-Release-no-tts.tar.bz2',
        sizeBytes: 26469289
      };
    case 'linux-x64':
      return {
        name: 'sherpa-onnx-v2.0.4-linux-x64-shared-no-tts.tar.bz2',
        url: SHERPA_RELEASE + 'sherpa-onnx-v2.0.4-linux-x64-shared-no-tts.tar.bz2',
        sizeBytes: 41877951
      };
    case 'linux-arm64':
      return {
        name: 'sherpa-onnx-v2.0.4-linux-aarch64-shared-cpu.tar.bz2',
        url: SHERPA_RELEASE + 'sherpa-onnx-v2.0.4-linux-aarch64-shared-cpu.tar.bz2',
        sizeBytes: 43867763
      };
    default:
      return null;
  }
}

/** Сборка sherpa-onnx с CUDA (видеокарта NVIDIA). */
export function sherpaCudaAsset(platform: LocalPlatform = detectPlatform()): WhisperAsset | null {
  switch (platform) {
    case 'win-x64':
      return {
        name: 'sherpa-onnx-v2.0.4-cuda-12.x-cudnn-9.x-onnxruntime1.28.2-win-x64-cuda.tar.bz2',
        url: SHERPA_RELEASE + 'sherpa-onnx-v2.0.4-cuda-12.x-cudnn-9.x-onnxruntime1.28.2-win-x64-cuda.tar.bz2',
        sizeBytes: 607010805
      };
    case 'linux-x64':
      return {
        name: 'sherpa-onnx-v2.0.4-cuda-12.x-cudnn-9.x-onnxruntime1.28.2-linux-x64-gpu.tar.bz2',
        url: SHERPA_RELEASE + 'sherpa-onnx-v2.0.4-cuda-12.x-cudnn-9.x-onnxruntime1.28.2-linux-x64-gpu.tar.bz2',
        sizeBytes: 410709961
      };
    default:
      return null;
  }
}

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

/** Имя файла из пути с любым разделителем: на Windows пути с обратными слэшами. */
function fileName(f: string): string {
  const i = Math.max(f.lastIndexOf('/'), f.lastIndexOf('\\'));
  return i >= 0 ? f.slice(i + 1) : f;
}

function findBin(dir: string, platform: NodeJS.Platform, names: string[]): string | null {
  if (!existsSync(dir)) return null;
  const wanted = names.map((n) => n.toLowerCase());
  const found = walkFiles(dir).find((f) => wanted.includes(fileName(f).toLowerCase()));
  return found ?? null;
}

/** Путь к установленному whisper-cli (или null). */
export function whisperBin(
  platform: NodeJS.Platform = process.platform,
  dir: string = engineDir()
): string | null {
  const names = platform === 'win32' ? ['whisper-cli.exe'] : ['whisper-cli'];
  return findBin(dir, platform, names);
}

/** Путь к установленному sherpa-onnx-offline (или null). */
export function sherpaBin(
  platform: NodeJS.Platform = process.platform,
  dir: string = sherpaDir()
): string | null {
  const names = platform === 'win32' ? ['sherpa-onnx-offline.exe'] : ['sherpa-onnx-offline'];
  return findBin(dir, platform, names);
}

/** Путь к установленному sherpa-onnx-offline с CUDA (или null). */
export function sherpaCudaBin(
  platform: NodeJS.Platform = process.platform,
  dir: string = sherpaCudaDir()
): string | null {
  const names = platform === 'win32' ? ['sherpa-onnx-offline.exe'] : ['sherpa-onnx-offline'];
  return findBin(dir, platform, names);
}

function run(cmd: string, args: string[]): Promise<string> {
  return new Promise((res, rej) => {
    execFile(cmd, args, { windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) rej(new Error((stderr || err.message || String(err)).toString().trim()));
      else res(String(stdout ?? ''));
    });
  });
}

async function extractArchive(file: string, extractDir: string): Promise<void> {
  if (/\.tar\.bz2$/i.test(file)) await run('tar', ['-xjf', file, '-C', extractDir]);
  else if (/\.tar\.gz$|\.tgz$/i.test(file)) await run('tar', ['-xzf', file, '-C', extractDir]);
  else await run('tar', ['-xf', file, '-C', extractDir]);
}

const BIN_NAMES: Record<SttEngineId, { win: string; unix: string }> = {
  whisper: { win: 'whisper-cli.exe', unix: 'whisper-cli' },
  sherpa: { win: 'sherpa-onnx-offline.exe', unix: 'sherpa-onnx-offline' }
};

function binInstalled(engine: SttEngineId, cuda = false): boolean {
  return engine === 'whisper' ? Boolean(whisperBin()) : Boolean(cuda ? sherpaCudaBin() : sherpaBin());
}

function engineAsset(engine: SttEngineId, cuda = false): WhisperAsset | null {
  return engine === 'whisper' ? whisperAsset() : cuda ? sherpaCudaAsset() : sherpaAsset();
}

function engineTargetDir(engine: SttEngineId, cuda = false): string {
  return engine === 'whisper' ? engineDir() : cuda ? sherpaCudaDir() : sherpaDir();
}

async function unpackEngine(
  engine: SttEngineId,
  asset: WhisperAsset,
  onProgress: (p: { received: number; total: number }) => void,
  cuda = false
): Promise<void> {
  if (binInstalled(engine, cuda)) return;
  const targetDir = engineTargetDir(engine, cuda);
  ensureDir(targetDir);
  const tmpDir = ensureDir(join(sttDir(), 'tmp'));
  const archive = join(tmpDir, asset.name);
  try {
    await download(asset.url, archive, (p) => onProgress({ received: p.received, total: p.total || asset.sizeBytes }));
    await extractArchive(archive, targetDir);
    const wanted = process.platform === 'win32' ? BIN_NAMES[engine].win : BIN_NAMES[engine].unix;
    const bin = findBin(targetDir, process.platform, [wanted]);
    if (!bin) {
      throw new Error(
        'Движок распакован, но ' + wanted + ' не найден' + (engine === 'whisper' ? ' (папка stt/engine)' : ' (папка stt/engine-sherpa)')
      );
    }
    if (process.platform !== 'win32') await run('chmod', ['+x', bin]).catch(() => undefined);
  } finally {
    try {
      rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      /* временная папка уже удалена */
    }
  }
}

async function installModel(
  spec: SttModelSpec,
  onProgress: (p: { received: number; total: number }) => void
): Promise<void> {
  if (spec.engine === 'whisper') {
    ensureDir(modelsDir());
    const f = spec.files[0];
    const target = join(modelsDir(), f.path);
    if (existsSync(target)) return;
    await download(f.url, target, (p) => onProgress({ received: p.received, total: p.total || spec.sizeBytes }));
    return;
  }
  const dir = ensureDir(sherpaModelDir(spec));
  let done = 0;
  for (const f of spec.files) {
    const target = join(dir, f.path);
    if (!existsSync(target)) {
      ensureDir(dirname(target));
      await download(f.url, target, (p) =>
        onProgress({ received: done + p.received, total: p.total ? Math.min(spec.sizeBytes, done + p.total) : spec.sizeBytes })
      );
    }
    done += f.sizeBytes;
  }
}

/* ---------------- статус ---------------- */

export interface SttModelStatus {
  id: string;
  engine: SttEngineId;
  title: string;
  note: string;
  installed: boolean;
  sizeBytes: number;
}

export interface SttEnginesStatus {
  whisper: boolean;
  sherpa: boolean;
  /** sherpa-onnx с поддержкой CUDA (распознавание на видеокарте NVIDIA). */
  sherpaCuda: boolean;
}

export interface SttStatus {
  dir: string;
  platform: LocalPlatform;
  /** Хотя бы один движок установлен (совместимость со старыми клиентами). */
  engineInstalled: boolean;
  engines: SttEnginesStatus;
  models: SttModelStatus[];
  installedModels: string[];
  unsupported?: string;
  /** Есть ли готовая CUDA-сборка sherpa-onnx под эту платформу. */
  cudaAvailable: boolean;
}

export function sttStatus(): SttStatus {
  const platform = detectPlatform();
  const engines: SttEnginesStatus = {
    whisper: Boolean(whisperBin()),
    sherpa: Boolean(sherpaBin()),
    sherpaCuda: Boolean(sherpaCudaBin())
  };
  const models = STT_MODELS.map((m) => ({
    id: m.id,
    engine: m.engine,
    title: m.title,
    note: m.note,
    installed: isSttModelInstalled(m.id),
    sizeBytes: m.sizeBytes
  }));
  const noAssets = !whisperAsset(platform) && !sherpaAsset(platform) && !sherpaCudaAsset(platform);
  return {
    dir: sttDir(),
    platform,
    engineInstalled: engines.whisper || engines.sherpa || engines.sherpaCuda,
    engines,
    models,
    installedModels: models.filter((m) => m.installed).map((m) => m.id),
    cudaAvailable: Boolean(sherpaCudaAsset(platform)),
    ...(noAssets ? { unsupported: 'Для этой платформы нет готовой сборки распознавания речи' } : {})
  };
}

/* ---------------- задания установки ---------------- */

export interface SttJob {
  id: string;
  kind: 'stt';
  label: string;
  received: number;
  total: number;
  state: 'running' | 'done' | 'error';
  error?: string;
}

const jobs = new Map<string, SttJob>();
let jobSeq = 0;

export function getSttJob(id: string): SttJob | undefined {
  return jobs.get(id);
}

/** Ставит движок распознавания (нужный выбранной модели) и саму модель в фоне. */
export function installLocalSttJob(modelId: string, opts: { gpu?: boolean } = {}): SttJob {
  const spec = findSttModel(modelId) ?? STT_MODELS[0];
  const wantGpu = opts.gpu === true && spec.engine === 'sherpa' && Boolean(sherpaCudaAsset());
  const asset = engineAsset(spec.engine, wantGpu);
  if (!asset) throw new Error('Для этой платформы нет готовой сборки распознавания речи');
  const needEngine = !binInstalled(spec.engine, wantGpu);
  const needModel = !isSttModelInstalled(spec.id);
  if (!needEngine && !needModel) {
    const done: SttJob = {
      id: 'stt_' + Date.now().toString(36),
      kind: 'stt',
      label: 'Распознавание речи «' + spec.title + '»',
      received: 1,
      total: 1,
      state: 'done'
    };
    jobs.set(done.id, done);
    return done;
  }
  const total = (needEngine ? asset.sizeBytes : 0) + (needModel ? spec.sizeBytes : 0);
  const job: SttJob = {
    id: 'stt_' + ++jobSeq + '_' + Date.now().toString(36),
    kind: 'stt',
    label: 'Распознавание речи «' + spec.title + '»',
    received: 0,
    total,
    state: 'running'
  };
  jobs.set(job.id, job);
  let base = 0;
  const stage = (size: number) => (p: { received: number; total: number }) => {
    job.received = Math.min(job.total, base + Math.min(p.received, size || p.received));
  };
  void (async () => {
    if (needEngine) {
      await unpackEngine(spec.engine, asset, stage(asset.sizeBytes), wantGpu);
      base += asset.sizeBytes;
      job.received = Math.max(job.received, Math.min(job.total, base));
    }
    if (needModel) {
      await installModel(spec, stage(spec.sizeBytes));
      base += spec.sizeBytes;
      job.received = Math.max(job.received, Math.min(job.total, base));
    }
  })()
    .then(() => {
      job.state = 'done';
      job.received = job.total;
    })
    .catch((err: Error) => {
      job.state = 'error';
      job.error = err?.message ?? 'не удалось установить распознавание речи';
    });
  return job;
}

/* ---------------- транскрибация ---------------- */

export interface SttInput {
  /** WAV (base64, можно с префиксом data:audio/wav;base64,). */
  audio: string;
  /** Модель: turbo | medium | small | vosk-small | vosk-ru | parakeet | parakeet-ru; по умолчанию — установленная. */
  model?: string;
  language?: string;
  /** Использовать CUDA-движок sherpa-onnx, если он установлен. */
  gpu?: boolean;
}

export interface SttResult {
  text: string;
  model: string;
  engine: SttEngineId;
  ms: number;
}

/** Текст из вывода whisper-cli: строки без служебных [..] / (..). */
export function parseWhisperText(out: string): string {
  return String(out ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^\[.*\]$/.test(l) && !/^\(.*\)$/.test(l))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Текст из вывода sherpa-onnx-offline: последняя JSON-строка с полем text. */
export function parseSherpaText(out: string): string {
  const lines = String(out ?? '').split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (!line.startsWith('{')) continue;
    try {
      const parsed = JSON.parse(line) as { text?: unknown };
      if (typeof parsed.text === 'string') return parsed.text.replace(/\s+/g, ' ').trim();
    } catch {
      /* не JSON — ищем дальше */
    }
  }
  return '';
}

function spawnCapture(
  bin: string,
  args: string[],
  cwd: string,
  env?: NodeJS.ProcessEnv
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((res, rej) => {
    const child = spawn(bin, args, { cwd, windowsHide: true, env: env ?? process.env });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        /* уже завершён */
      }
      rej(new Error('Распознавание речи не уложилось в 120 секунд'));
    }, 120000);
    child.stdout.on('data', (d) => {
      stdout += String(d);
    });
    child.stderr.on('data', (d) => {
      stderr += String(d);
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      rej(new Error('Не удалось запустить распознавание речи: ' + err.message));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) res({ stdout, stderr });
      else {
        const tail = (stderr.trim() || stdout.trim()).slice(-300);
        rej(new Error('Распознавание речи завершилось ошибкой' + (tail ? ': ' + tail : '')));
      }
    });
  });
}

/** Окружение для запуска sherpa-onnx: рядом лежит lib/ с onnxruntime. */
function sherpaEnv(bin: string): NodeJS.ProcessEnv {
  const lib = resolve(dirname(bin), '..', 'lib');
  const env: NodeJS.ProcessEnv = { ...process.env };
  if (!existsSync(lib)) return env;
  if (process.platform === 'win32') {
    env.PATH = lib + ';' + dirname(bin) + ';' + (env.PATH ?? '');
  } else {
    env.LD_LIBRARY_PATH = lib + ':' + (env.LD_LIBRARY_PATH ?? '');
  }
  return env;
}

/** Распознать речь из WAV локальной моделью (Whisper или sherpa-onnx: Vosk / Parakeet). */
export async function transcribeLocal(input: SttInput): Promise<SttResult> {
  const started = Date.now();
  const wanted = input.model ? findSttModel(input.model) : undefined;
  const spec =
    (wanted && isSttModelInstalled(wanted.id) ? wanted : undefined) ??
    STT_MODELS.find((m) => isSttModelInstalled(m.id));
  if (!spec) {
    throw new Error('Модель распознавания речи ещё не установлена — установи её в настройках уведомлений');
  }
  const cudaReady = spec.engine === 'sherpa' && input.gpu !== false && Boolean(sherpaCudaBin());
  if (!binInstalled(spec.engine) && !cudaReady) {
    const name = spec.engine === 'whisper' ? 'Whisper' : 'sherpa-onnx (Vosk и Parakeet)';
    throw new Error('Движок распознавания речи ' + name + ' не установлен — открой «Настройки → Уведомления» и установи его');
  }
  const raw = String(input.audio || '');
  const b64 = raw.includes(',') ? raw.slice(raw.indexOf(',') + 1) : raw;
  const audio = Buffer.from(b64, 'base64');
  if (audio.length < 44) throw new Error('Пустая запись голоса');
  if (audio.length > 12 * 1024 * 1024) throw new Error('Слишком длинная запись — говори короче');
  if (audio.subarray(0, 4).toString('latin1') !== 'RIFF') {
    throw new Error('Ожидался звук в формате WAV');
  }
  const tmpDir = ensureDir(join(sttDir(), 'tmp'));
  const wav = join(tmpDir, 'in-' + Date.now().toString(36) + '-' + randomBytes(4).toString('hex') + '.wav');
  writeFileSync(wav, audio);
  const threads = Math.max(2, Math.min(8, cpus().length || 4));
  const lang = String(input.language || 'ru').slice(0, 8) || 'ru';
  try {
    let text = '';
    if (spec.engine === 'whisper') {
      const bin = whisperBin() as string;
      const args = [
        '-m',
        whisperModelPath(spec),
        '-f',
        wav,
        '-l',
        lang,
        '-nt',
        '-np',
        '-t',
        String(threads)
      ];
      const { stdout, stderr } = await spawnCapture(bin, args, dirname(bin));
      text = parseWhisperText(stdout || stderr);
    } else {
      const cudaBin = input.gpu !== false ? sherpaCudaBin() : null;
      const bin = cudaBin ?? (sherpaBin() as string);
      const dir = sherpaModelDir(spec);
      const args = [
        '--tokens=' + join(dir, 'tokens.txt'),
        '--encoder=' + join(dir, 'encoder.int8.onnx'),
        '--decoder=' + join(dir, 'decoder.int8.onnx'),
        '--joiner=' + join(dir, 'joiner.int8.onnx'),
        '--num-threads=' + String(threads),
        '--decoding-method=greedy_search',
        ...(cudaBin ? ['--provider=cuda'] : []),
        ...(spec.modelType ? ['--model-type=' + spec.modelType] : []),
        wav
      ];
      const { stdout, stderr } = await spawnCapture(bin, args, dirname(bin), sherpaEnv(bin));
      text = parseSherpaText(stdout) || parseSherpaText(stderr);
    }
    return { text, model: spec.id, engine: spec.engine, ms: Date.now() - started };
  } finally {
    try {
      if (existsSync(wav)) rmSync(wav, { force: true });
    } catch {
      /* файл уже удалён */
    }
  }
}
