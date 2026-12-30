/**
 * Локальный синтез речи для звонка:
 *  - Piper: быстрые русские голоса на CPU;
 *  - Kokoro 82M (audio.cpp): мультиязычный компактный движок, варианты Q8_0 / BF16;
 *  - XTTS v2 (audio.cpp): русский и ещё 16 языков с клонированием по образцу,
 *    варианты Q8_0 / Q4_K_M / Original.
 * Движки audio.cpp запускаются на видеокарте (CUDA / Vulkan / Metal) или на CPU.
 * Всё ставится на компьютер в папку данных панели и работает офлайн.
 */
import { execFile, spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { cpus } from 'node:os';
import { join, resolve } from 'node:path';
import { detectPlatform, type LocalPlatform } from '@panel/core';
import { download } from './localModel.js';
import { detectGpu } from './gpu.js';
import { makeWav16k } from './voiceOgg.js';

function dataRoot(): string {
  return process.env.PANEL_DATA_DIR ?? resolve(process.cwd(), 'data');
}

/** Папка локального синтеза речи. */
export function ttsDir(): string {
  return resolve(dataRoot(), 'tts');
}

function ensureDir(dir: string): string {
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** Публичный адрес панели: оттуда скачиваются эталонные голоса и eSpeak. */
const TTS_PUBLIC_BASE = 'https://panel-editor.space.mcode.io';

/** Папка распакованного движка Piper (piper/ внутри неё). */
export function piperDir(): string {
  return resolve(ttsDir(), 'piper');
}

function voicesDir(): string {
  return resolve(ttsDir(), 'voices');
}

/** Папки движка audio.cpp (Kokoro и XTTS v2). */
function acppRoot(): string {
  return resolve(ttsDir(), 'acpp');
}

function familyModelsDir(kind: 'kokoro' | 'xtts'): string {
  return resolve(ttsDir(), 'models', kind);
}

function xttsRefsDir(): string {
  return resolve(ttsDir(), 'refs');
}

function espeakDir(): string {
  return resolve(ttsDir(), 'espeak');
}

/* ---------------- голоса ---------------- */

export type LocalTtsEngineId = 'piper' | 'kokoro' | 'xtts';

/** Голос локального синтеза речи. */
export interface LocalVoiceSpec {
  id: string;
  title: string;
  character: string;
  gender: 'f' | 'm';
  engine: LocalTtsEngineId;
  /** Piper: ссылки на модель и конфиг. */
  modelUrl?: string;
  configUrl?: string;
  /** Примерный размер файла модели для прогресса загрузки. */
  modelBytes?: number;
  /** Kokoro: id голоса внутри GGUF и язык. */
  voiceId?: string;
  language?: string;
  /** XTTS v2: id эталонного голоса. */
  refId?: string;
}

/** Голоса Piper для русского языка. */
export const LOCAL_TTS_VOICES: LocalVoiceSpec[] = [
  {
    id: 'irina',
    title: 'Ирина',
    character: 'мягкий женский голос',
    gender: 'f',
    engine: 'piper',
    modelUrl: 'https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/ru/ru_RU/irina/medium/ru_RU-irina-medium.onnx',
    configUrl: 'https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/ru/ru_RU/irina/medium/ru_RU-irina-medium.onnx.json',
    modelBytes: 63201294
  },
  {
    id: 'mari',
    title: 'Мари',
    character: 'тёплый женский голос',
    gender: 'f',
    engine: 'piper',
    modelUrl: 'https://huggingface.co/rraaww/ru_piper/resolve/main/ru_RU-mari-medium_epoch5699.onnx',
    configUrl: 'https://huggingface.co/rraaww/ru_piper/resolve/main/ru_RU-mari-medium_epoch5699.onnx.json',
    modelBytes: 63516201
  },
  {
    id: 'terra',
    title: 'Терра',
    character: 'живой женский голос',
    gender: 'f',
    engine: 'piper',
    modelUrl: 'https://huggingface.co/rraaww/ru_piper/resolve/main/ru_RU-terra5871-medium.onnx',
    configUrl: 'https://huggingface.co/rraaww/ru_piper/resolve/main/ru_RU-terra5871-medium.onnx.json',
    modelBytes: 63516050
  },
  {
    id: 'dmitri',
    title: 'Дмитрий',
    character: 'спокойный мужской голос',
    gender: 'm',
    engine: 'piper',
    modelUrl: 'https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/ru/ru_RU/dmitri/medium/ru_RU-dmitri-medium.onnx',
    configUrl: 'https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/ru/ru_RU/dmitri/medium/ru_RU-dmitri-medium.onnx.json',
    modelBytes: 63201294
  },
  {
    id: 'denis',
    title: 'Денис',
    character: 'уверенный мужской голос',
    gender: 'm',
    engine: 'piper',
    modelUrl: 'https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/ru/ru_RU/denis/medium/ru_RU-denis-medium.onnx',
    configUrl: 'https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/ru/ru_RU/denis/medium/ru_RU-denis-medium.onnx.json',
    modelBytes: 63201294
  },
  {
    id: 'ruslan',
    title: 'Руслан',
    character: 'низкий мужской голос',
    gender: 'm',
    engine: 'piper',
    modelUrl: 'https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/ru/ru_RU/ruslan/medium/ru_RU-ruslan-medium.onnx',
    configUrl: 'https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/ru/ru_RU/ruslan/medium/ru_RU-ruslan-medium.onnx.json',
    modelBytes: 63201294
  },
  {
    id: 'sushkov',
    title: 'Сушков',
    character: 'тёплый мужской голос',
    gender: 'm',
    engine: 'piper',
    modelUrl: 'https://huggingface.co/rraaww/ru_piper/resolve/main/ru_RU-sushkov_v4-medium.onnx',
    configUrl: 'https://huggingface.co/rraaww/ru_piper/resolve/main/ru_RU-sushkov_v4-medium.onnx.json',
    modelBytes: 63516050
  },
  /* --- Kokoro 82M: английские голоса (русского в Kokoro 82M нет) --- */
  {
    id: 'kokoro-af-heart',
    title: 'Heart · женский',
    character: 'Kokoro 82M, английский (США): мягкий тёплый голос',
    gender: 'f',
    engine: 'kokoro',
    voiceId: 'af_heart',
    language: 'en-us'
  },
  {
    id: 'kokoro-af-bella',
    title: 'Bella · женский',
    character: 'Kokoro 82M, английский (США): выразительный женский голос',
    gender: 'f',
    engine: 'kokoro',
    voiceId: 'af_bella',
    language: 'en-us'
  },
  {
    id: 'kokoro-af-nicole',
    title: 'Nicole · женский',
    character: 'Kokoro 82M, английский (США): спокойный женский голос',
    gender: 'f',
    engine: 'kokoro',
    voiceId: 'af_nicole',
    language: 'en-us'
  },
  {
    id: 'kokoro-bf-emma',
    title: 'Emma · женский',
    character: 'Kokoro 82M, английский (Британия): мягкий женский голос',
    gender: 'f',
    engine: 'kokoro',
    voiceId: 'bf_emma',
    language: 'en-gb'
  },
  {
    id: 'kokoro-am-michael',
    title: 'Michael · мужской',
    character: 'Kokoro 82M, английский (США): ровный мужской голос',
    gender: 'm',
    engine: 'kokoro',
    voiceId: 'am_michael',
    language: 'en-us'
  },
  {
    id: 'kokoro-am-adam',
    title: 'Adam · мужской',
    character: 'Kokoro 82M, английский (США): уверенный мужской голос',
    gender: 'm',
    engine: 'kokoro',
    voiceId: 'am_adam',
    language: 'en-us'
  },
  {
    id: 'kokoro-am-onyx',
    title: 'Onyx · мужской',
    character: 'Kokoro 82M, английский (США): низкий мужской голос',
    gender: 'm',
    engine: 'kokoro',
    voiceId: 'am_onyx',
    language: 'en-us'
  },
  {
    id: 'kokoro-bm-george',
    title: 'George · мужской',
    character: 'Kokoro 82M, английский (Британия): спокойный мужской голос',
    gender: 'm',
    engine: 'kokoro',
    voiceId: 'bm_george',
    language: 'en-gb'
  },
  /* --- XTTS v2: русские голоса (клонирование по эталонному образцу) --- */
  {
    id: 'xtts-ru-f',
    title: 'Анна · XTTS',
    character: 'XTTS v2, русский женский голос (клон по образцу)',
    gender: 'f',
    engine: 'xtts',
    refId: 'ru-f',
    language: 'ru'
  },
  {
    id: 'xtts-ru-m',
    title: 'Макс · XTTS',
    character: 'XTTS v2, русский мужской голос (клон по образцу)',
    gender: 'm',
    engine: 'xtts',
    refId: 'ru-m',
    language: 'ru'
  }
];

export function findLocalVoice(id: string): LocalVoiceSpec | undefined {
  return LOCAL_TTS_VOICES.find((v) => v.id === id);
}

function voiceModelPath(id: string): string {
  return join(voicesDir(), id + '.onnx');
}

function voiceConfigPath(id: string): string {
  return join(voicesDir(), id + '.onnx.json');
}

/* ---------------- Piper ---------------- */

const PIPER_TAG = '2023.11.14-2';
const PIPER_RELEASE = 'https://github.com/rhasspy/piper/releases/download/' + PIPER_TAG + '/';

export interface PiperAsset {
  name: string;
  url: string;
  bin: string;
  sizeBytes: number;
}

/** Готовая сборка Piper под платформу. */
export function piperAsset(platform: LocalPlatform = detectPlatform()): PiperAsset | null {
  switch (platform) {
    case 'win-x64':
      return { name: 'piper_windows_amd64.zip', url: PIPER_RELEASE + 'piper_windows_amd64.zip', bin: 'piper.exe', sizeBytes: 22477236 };
    case 'linux-x64':
      return { name: 'piper_linux_x86_64.tar.gz', url: PIPER_RELEASE + 'piper_linux_x86_64.tar.gz', bin: 'piper', sizeBytes: 20979383 };
    case 'mac-x64':
      return { name: 'piper_macos_x64.tar.gz', url: PIPER_RELEASE + 'piper_macos_x64.tar.gz', bin: 'piper', sizeBytes: 19146927 };
    case 'mac-arm64':
      return { name: 'piper_macos_aarch64.tar.gz', url: PIPER_RELEASE + 'piper_macos_aarch64.tar.gz', bin: 'piper', sizeBytes: 19146957 };
    default:
      return null;
  }
}

/** Путь к установленному piper (или null). */
export function piperBin(): string | null {
  const asset = piperAsset();
  if (!asset) return null;
  const bin = join(piperDir(), asset.bin);
  return existsSync(bin) ? bin : null;
}

/* ---------------- audio.cpp: рантайм ---------------- */

const ACPP_TAG = 'v0.9.9';
const ACPP_RELEASE = 'https://github.com/0xShug0/audio.cpp/releases/download/' + ACPP_TAG + '/';

export type AcppAccel = 'cuda' | 'vulkan' | 'metal' | 'cpu';

export interface AcppFileSpec {
  name: string;
  url: string;
  sizeBytes: number;
}

export interface AcppRuntimeSpec {
  id: string;
  accel: AcppAccel;
  title: string;
  note: string;
  files: AcppFileSpec[];
  sizeBytes: number;
}

function acppFile(name: string, sizeBytes: number): AcppFileSpec {
  return { name, url: ACPP_RELEASE + name, sizeBytes };
}

function runtimeSpec(id: string, accel: AcppAccel, title: string, note: string, files: AcppFileSpec[]): AcppRuntimeSpec {
  return { id, accel, title, note, files, sizeBytes: files.reduce((s, f) => s + f.sizeBytes, 0) };
}

/** Сборки audio.cpp для платформы, в порядке предпочтения. */
export function acppRuntimes(platform: LocalPlatform = detectPlatform()): AcppRuntimeSpec[] {
  switch (platform) {
    case 'win-x64':
      return [
        runtimeSpec(
          'cuda12.4',
          'cuda',
          'NVIDIA CUDA 12.4',
          'Видеокарта NVIDIA: максимальная скорость, ~1.1 ГБ (движок + библиотеки CUDA)',
          [
            acppFile('audio-v0.9.9-bin-windows-x64-cuda12.4.zip', 479185945),
            acppFile('audio-v0.9.9-cudart-windows-x64-cuda12.4.zip', 607273675)
          ]
        ),
        runtimeSpec(
          'cuda13.3',
          'cuda',
          'NVIDIA CUDA 13.3',
          'Для самых свежих драйверов NVIDIA, ~865 МБ',
          [
            acppFile('audio-v0.9.9-bin-windows-x64-cuda13.3.zip', 289479192),
            acppFile('audio-v0.9.9-cudart-windows-x64-cuda13.3.zip', 575457454)
          ]
        ),
        runtimeSpec('vulkan', 'vulkan', 'Видеокарта (Vulkan)', 'Любая видеокарта: NVIDIA, AMD, Intel; ~92 МБ', [
          acppFile('audio-v0.9.9-bin-windows-x64-vulkan.zip', 92304926)
        ]),
        runtimeSpec('cpu', 'cpu', 'Процессор (CPU)', 'Без видеокарты: медленнее, но ~40 МБ', [
          acppFile('audio-v0.9.9-bin-windows-x64-cpu.zip', 40423811)
        ])
      ];
    case 'linux-x64':
      return [
        runtimeSpec('vulkan', 'vulkan', 'Видеокарта (Vulkan)', 'Любая видеокарта с драйвером Vulkan; ~117 МБ', [
          acppFile('audio-v0.9.9-bin-ubuntu-x64-vulkan.tar.gz', 116790346)
        ]),
        runtimeSpec('cpu', 'cpu', 'Процессор (CPU)', 'Без видеокарты: медленнее, но ~75 МБ', [
          acppFile('audio-v0.9.9-bin-ubuntu-x64-cpu.tar.gz', 75546513)
        ])
      ];
    case 'mac-arm64':
      return [
        runtimeSpec('metal', 'metal', 'Apple Silicon (Metal)', 'Видеокарта Apple Silicon: ~47 МБ', [
          acppFile('audio-v0.9.9-bin-macos-arm64-metal.tar.gz', 46786861)
        ])
      ];
    case 'mac-x64':
      return [
        runtimeSpec('cpu', 'cpu', 'Процессор (CPU)', 'Без видеокарты: ~50 МБ', [
          acppFile('audio-v0.9.9-bin-macos-x64-cpu.tar.gz', 49718387)
        ])
      ];
    default:
      return [];
  }
}

function findRuntimeSpec(id: string, platform: LocalPlatform = detectPlatform()): AcppRuntimeSpec | undefined {
  return acppRuntimes(platform).find((r) => r.id === id);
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

function fileName(f: string): string {
  const i = Math.max(f.lastIndexOf('/'), f.lastIndexOf('\\'));
  return i >= 0 ? f.slice(i + 1) : f;
}

function findBin(dir: string, names: string[]): string | null {
  if (!existsSync(dir)) return null;
  const wanted = names.map((n) => n.toLowerCase());
  return walkFiles(dir).find((f) => wanted.includes(fileName(f).toLowerCase())) ?? null;
}

function acppBinNames(): string[] {
  return process.platform === 'win32' ? ['audiocpp_cli.exe'] : ['audiocpp_cli'];
}

/** Путь к установленному audiocpp_cli для конкретной сборки (или null). */
export function acppBin(runtimeId: string): string | null {
  return findBin(join(acppRoot(), runtimeId), acppBinNames());
}

/** Лучшая установленная сборка audio.cpp. */
export function installedAcppRuntime(): { spec: AcppRuntimeSpec; bin: string } | null {
  for (const spec of acppRuntimes()) {
    const bin = acppBin(spec.id);
    if (bin) return { spec, bin };
  }
  return null;
}

/* ---------------- audio.cpp: модели (варианты) ---------------- */

export type AcppFamily = 'kokoro' | 'xtts';

export interface AcppModelSpec {
  id: string;
  title: string;
  note: string;
  sizeBytes: number;
  files: { path: string; url: string; sizeBytes: number }[];
}

const KOKORO_BASE = 'https://huggingface.co/audio-cpp/audio.cpp-gguf/resolve/main/Kokoro-82M-GGUF/';
const XTTS_BASE = 'https://huggingface.co/onicubag/xTTSv2-GGUF/resolve/main/';

/** Варианты Kokoro 82M (GGUF). */
export const KOKORO_VARIANTS: AcppModelSpec[] = [
  {
    id: 'q8_0',
    title: 'Kokoro 82M · Q8_0',
    note: 'Рекомендуемый: 190 МБ, быстрый и почти без потерь качества',
    sizeBytes: 189550976,
    files: [
      {
        path: 'kokoro-82m-q8_0.gguf',
        url: KOKORO_BASE + 'kokoro-82m-q8_0.gguf',
        sizeBytes: 189550976
      }
    ]
  },
  {
    id: 'bf16',
    title: 'Kokoro 82M · BF16',
    note: 'Полная точность BF16: 212 МБ, чуть лучше качество, больше памяти',
    sizeBytes: 211956384,
    files: [
      {
        path: 'kokoro-82m-bf16.gguf',
        url: KOKORO_BASE + 'kokoro-82m-bf16.gguf',
        sizeBytes: 211956384
      }
    ]
  }
];

/** Варианты XTTS v2 (GGUF). */
export const XTTS_VARIANTS: AcppModelSpec[] = [
  {
    id: 'q8_0',
    title: 'XTTS v2 · Q8_0',
    note: 'Рекомендуемый баланс: 568 МБ, качество почти как у оригинала',
    sizeBytes: 568061664,
    files: [
      {
        path: 'xtts-v2-gpt.gguf',
        url: XTTS_BASE + 'q8_0/xtts-v2-gpt-q8_0.gguf',
        sizeBytes: 491865632
      },
      {
        path: 'xtts-v2-vocoder-f16.gguf',
        url: XTTS_BASE + 'q8_0/xtts-v2-vocoder-f16.gguf',
        sizeBytes: 76195712
      },
      { path: 'mel_norms.bin', url: XTTS_BASE + 'q8_0/mel_norms.bin', sizeBytes: 320 }
    ]
  },
  {
    id: 'q4_k_m',
    title: 'XTTS v2 · Q4_K_M',
    note: 'Самый лёгкий и быстрый: 367 МБ, чуть меньше мелких деталей голоса',
    sizeBytes: 366640384,
    files: [
      {
        path: 'xtts-v2-gpt.gguf',
        url: XTTS_BASE + 'q4_k_m/xtts-v2-gpt-q4_k_m.gguf',
        sizeBytes: 290444352
      },
      {
        path: 'xtts-v2-vocoder-f16.gguf',
        url: XTTS_BASE + 'q4_k_m/xtts-v2-vocoder-f16.gguf',
        sizeBytes: 76195712
      },
      { path: 'mel_norms.bin', url: XTTS_BASE + 'q4_k_m/mel_norms.bin', sizeBytes: 320 }
    ]
  },
  {
    id: 'orig',
    title: 'XTTS v2 · Original',
    note: 'Оригинальные веса F16: 1.75 ГБ, максимальное качество',
    sizeBytes: 1753297824,
    files: [
      { path: 'xtts-v2-gpt.gguf', url: XTTS_BASE + 'xtts-v2-gpt.gguf', sizeBytes: 1677101792 },
      {
        path: 'xtts-v2-vocoder-f16.gguf',
        url: XTTS_BASE + 'xtts-v2-vocoder-f16.gguf',
        sizeBytes: 76195712
      },
      { path: 'mel_norms.bin', url: XTTS_BASE + 'mel_norms.bin', sizeBytes: 320 }
    ]
  }
];

export function familyVariants(kind: AcppFamily): AcppModelSpec[] {
  return kind === 'kokoro' ? KOKORO_VARIANTS : XTTS_VARIANTS;
}

function findVariant(kind: AcppFamily, id: string): AcppModelSpec | undefined {
  return familyVariants(kind).find((v) => v.id === id);
}

function modelDir(kind: AcppFamily, variantId: string): string {
  return join(familyModelsDir(kind), variantId);
}

function isVariantInstalled(kind: AcppFamily, variant: AcppModelSpec): boolean {
  const dir = modelDir(kind, variant.id);
  return variant.files.every((f) => existsSync(join(dir, f.path)));
}

/** Первый установленный вариант (в порядке предпочтения). */
function installedVariant(kind: AcppFamily): AcppModelSpec | null {
  for (const v of familyVariants(kind)) {
    if (isVariantInstalled(kind, v)) return v;
  }
  return null;
}

/* ---------------- XTTS: эталонные голоса ---------------- */

export interface XttsRefSpec {
  id: string;
  title: string;
  file: string;
  sizeBytes: number;
}

export const XTTS_REFS: XttsRefSpec[] = [
  { id: 'ru-f', title: 'Анна', file: 'ru-f.wav', sizeBytes: 220844 },
  { id: 'ru-m', title: 'Макс', file: 'ru-m.wav', sizeBytes: 220844 }
];

function refPath(id: string): string {
  const spec = XTTS_REFS.find((r) => r.id === id);
  return join(xttsRefsDir(), spec ? spec.file : id + '.wav');
}

function refsInstalled(): boolean {
  return XTTS_REFS.every((r) => existsSync(refPath(r.id)));
}

/* ---------------- eSpeak для Kokoro ---------------- */

const ESPEAK_WIN_DLL = { name: 'libespeak_ng.dll', url: TTS_PUBLIC_BASE + '/tts/libespeak_ng.dll', sizeBytes: 477184 };
const ESPEAK_WIN_DATA = { name: 'espeak-data.zip', url: TTS_PUBLIC_BASE + '/tts/espeak-data.zip', sizeBytes: 12290287 };

/** Пути к библиотеке и данным eSpeak (для Kokoro). */
export function espeakPaths(): { lib: string; data: string } | null {
  if (process.platform === 'win32') {
    const lib = join(espeakDir(), ESPEAK_WIN_DLL.name);
    const data = join(espeakDir(), 'espeak-ng-data');
    return existsSync(lib) && existsSync(data) ? { lib, data } : null;
  }
  const libs = [
    '/usr/lib/x86_64-linux-gnu/libespeak-ng.so.1',
    '/usr/lib/aarch64-linux-gnu/libespeak-ng.so.1',
    '/usr/lib64/libespeak-ng.so.1',
    '/usr/local/lib/libespeak-ng.so.1',
    '/opt/homebrew/lib/libespeak-ng.1.dylib',
    '/usr/local/lib/libespeak-ng.1.dylib'
  ];
  const datas = [
    '/usr/lib/x86_64-linux-gnu/espeak-ng-data',
    '/usr/lib/aarch64-linux-gnu/espeak-ng-data',
    '/usr/share/espeak-ng-data',
    '/usr/local/share/espeak-ng-data',
    '/opt/homebrew/share/espeak-ng-data'
  ];
  const lib = libs.find((p) => existsSync(p));
  const data = datas.find((p) => existsSync(p));
  return lib && data ? { lib, data } : null;
}

function espeakReady(): boolean {
  if (process.platform === 'win32') return Boolean(espeakPaths());
  // На Linux/macOS eSpeak обычно ставится системой; audio.cpp умеет искать его сам.
  return true;
}

/* ---------------- установка готовности ---------------- */

function piperVoiceInstalled(spec: LocalVoiceSpec): boolean {
  return existsSync(voiceModelPath(spec.id)) && existsSync(voiceConfigPath(spec.id));
}

/** Готова ли семья audio.cpp к синтезу (движок + модель + ресурсы). */
function familyReady(kind: AcppFamily): boolean {
  if (!installedAcppRuntime()) return false;
  if (!installedVariant(kind)) return false;
  if (kind === 'kokoro' && !espeakReady()) return false;
  if (kind === 'xtts' && !refsInstalled()) return false;
  return true;
}

export function isVoiceInstalled(id: string): boolean {
  const spec = findLocalVoice(id);
  if (!spec) return false;
  if (spec.engine === 'piper') return piperVoiceInstalled(spec);
  if (spec.engine === 'kokoro') return familyReady('kokoro');
  return familyReady('xtts') && Boolean(spec.refId && existsSync(refPath(spec.refId)));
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
  if (/\.tar\.gz$|\.tgz$/i.test(file)) await run('tar', ['-xzf', file, '-C', extractDir]);
  else await run('tar', ['-xf', file, '-C', extractDir]);
}

type ProgressFn = (p: { received: number; total: number }) => void;

async function downloadTo(url: string, target: string, sizeBytes: number, onProgress: ProgressFn): Promise<void> {
  await download(url, target, (p) => onProgress({ received: p.received, total: p.total || sizeBytes }));
}

async function installPiperEngine(onProgress: ProgressFn): Promise<void> {
  if (piperBin()) return;
  const asset = piperAsset();
  if (!asset) throw new Error('Для этой платформы нет готовой сборки локального голоса');
  ensureDir(ttsDir());
  const tmpDir = ensureDir(join(ttsDir(), 'tmp'));
  const archive = join(tmpDir, asset.name);
  try {
    await downloadTo(asset.url, archive, asset.sizeBytes, onProgress);
    await extractArchive(archive, ttsDir());
    const bin = join(piperDir(), asset.bin);
    if (!existsSync(bin)) throw new Error('Движок распакован, но piper не найден');
    if (process.platform !== 'win32') await run('chmod', ['+x', bin]).catch(() => undefined);
  } finally {
    try {
      rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      /* временная папка уже удалена */
    }
  }
}

async function installPiperVoice(spec: LocalVoiceSpec, onProgress: ProgressFn): Promise<void> {
  ensureDir(voicesDir());
  const model = voiceModelPath(spec.id);
  const config = voiceConfigPath(spec.id);
  const modelSize = spec.modelBytes ?? 65000000;
  if (!existsSync(config)) {
    await downloadTo(spec.configUrl ?? '', config, 6000, (p) =>
      onProgress({ received: Math.min(p.received, 6000), total: modelSize + 6000 })
    );
  }
  if (!existsSync(model)) {
    await download(spec.modelUrl ?? '', model, (p) =>
      onProgress({ received: p.received, total: p.total || modelSize })
    );
  }
}

async function installAcppRuntime(spec: AcppRuntimeSpec, onProgress: ProgressFn): Promise<void> {
  const target = ensureDir(join(acppRoot(), spec.id));
  const tmpDir = ensureDir(join(ttsDir(), 'tmp'));
  try {
    let done = 0;
    for (const f of spec.files) {
      const archive = join(tmpDir, f.name);
      try {
        await downloadTo(f.url, archive, f.sizeBytes, (p) =>
          onProgress({ received: done + Math.min(p.received, f.sizeBytes), total: spec.sizeBytes })
        );
        await extractArchive(archive, target);
      } finally {
        try {
          rmSync(archive, { force: true });
        } catch {
          /* файл уже удалён */
        }
      }
      done += f.sizeBytes;
    }
    const bin = findBin(target, acppBinNames());
    if (!bin) throw new Error('Движок audio.cpp распакован, но audiocpp_cli не найден');
    if (process.platform !== 'win32') await run('chmod', ['+x', bin]).catch(() => undefined);
  } finally {
    try {
      rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      /* временная папка уже удалена */
    }
  }
}

async function installVariant(kind: AcppFamily, variant: AcppModelSpec, onProgress: ProgressFn): Promise<void> {
  const dir = ensureDir(modelDir(kind, variant.id));
  let done = 0;
  for (const f of variant.files) {
    const target = join(dir, f.path);
    if (!existsSync(target)) {
      await downloadTo(f.url, target, f.sizeBytes, (p) =>
        onProgress({ received: done + Math.min(p.received, f.sizeBytes), total: variant.sizeBytes })
      );
    }
    done += f.sizeBytes;
  }
}

async function installRefs(onProgress: ProgressFn): Promise<void> {
  const dir = ensureDir(xttsRefsDir());
  let done = 0;
  const total = XTTS_REFS.reduce((s, r) => s + r.sizeBytes, 0);
  for (const r of XTTS_REFS) {
    const target = join(dir, r.file);
    if (!existsSync(target)) {
      await downloadTo(TTS_PUBLIC_BASE + '/tts-ref/' + r.file, target, r.sizeBytes, (p) =>
        onProgress({ received: done + Math.min(p.received, r.sizeBytes), total })
      );
    }
    done += r.sizeBytes;
  }
}

async function installEspeakWin(onProgress: ProgressFn): Promise<void> {
  if (espeakPaths()) return;
  const dir = ensureDir(espeakDir());
  const total = ESPEAK_WIN_DLL.sizeBytes + ESPEAK_WIN_DATA.sizeBytes;
  const tmpDir = ensureDir(join(ttsDir(), 'tmp'));
  try {
    const dll = join(dir, ESPEAK_WIN_DLL.name);
    if (!existsSync(dll)) {
      await downloadTo(ESPEAK_WIN_DLL.url, dll, ESPEAK_WIN_DLL.sizeBytes, (p) =>
        onProgress({ received: Math.min(p.received, ESPEAK_WIN_DLL.sizeBytes), total })
      );
    }
    if (!existsSync(join(dir, 'espeak-ng-data'))) {
      const zip = join(tmpDir, ESPEAK_WIN_DATA.name);
      await downloadTo(ESPEAK_WIN_DATA.url, zip, ESPEAK_WIN_DATA.sizeBytes, (p) =>
        onProgress({ received: ESPEAK_WIN_DLL.sizeBytes + Math.min(p.received, ESPEAK_WIN_DATA.sizeBytes), total })
      );
      await extractArchive(zip, dir);
      rmSync(zip, { force: true });
      if (!existsSync(join(dir, 'espeak-ng-data'))) throw new Error('Данные eSpeak распакованы, но espeak-ng-data не найден');
    }
  } finally {
    try {
      rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      /* временная папка уже удалена */
    }
  }
}

/* ---------------- статус ---------------- */

export interface TtsVoiceStatus {
  id: string;
  title: string;
  character: string;
  gender: 'f' | 'm';
  engine: LocalTtsEngineId;
  installed: boolean;
}

export interface TtsVariantStatus {
  id: string;
  title: string;
  note: string;
  sizeBytes: number;
  installed: boolean;
}

export interface TtsFamilyStatus {
  title: string;
  note: string;
  defaultVariant: string;
  variants: TtsVariantStatus[];
  installed: boolean;
}

export interface TtsRuntimeStatus {
  id: string;
  accel: AcppAccel;
  title: string;
  note: string;
  sizeBytes: number;
  installed: boolean;
}

export interface TtsStatus {
  dir: string;
  platform: LocalPlatform;
  engineInstalled: boolean;
  engineSizeBytes: number | null;
  voices: TtsVoiceStatus[];
  installedVoices: string[];
  unsupported?: string;
  gpu: { vendor: string; name: string } | null;
  recommendedRuntime: string | null;
  runtimes: TtsRuntimeStatus[];
  families: {
    kokoro: TtsFamilyStatus;
    xtts: TtsFamilyStatus;
  };
}

/** Рекомендуемая сборка audio.cpp под платформу и найденную видеокарту. */
export function recommendedRuntimeId(platform: LocalPlatform, gpuVendor: string | null): string | null {
  const available = acppRuntimes(platform);
  if (!available.length) return null;
  const pick = (accel: AcppAccel) => available.find((r) => r.accel === accel)?.id ?? null;
  if (gpuVendor === 'nvidia') return pick('cuda') ?? pick('vulkan') ?? pick('cpu');
  if (gpuVendor) return pick('vulkan') ?? pick('metal') ?? pick('cpu');
  if (platform === 'mac-arm64') return pick('metal') ?? pick('cpu');
  return pick('cpu');
}

export async function ttsStatus(): Promise<TtsStatus> {
  const platform = detectPlatform();
  const asset = piperAsset(platform);
  const gpu = await detectGpu().catch(() => null);
  const voices = LOCAL_TTS_VOICES.map((v) => ({
    id: v.id,
    title: v.title,
    character: v.character,
    gender: v.gender,
    engine: v.engine,
    installed: isVoiceInstalled(v.id)
  }));
  const runtimes: TtsRuntimeStatus[] = acppRuntimes(platform).map((r) => ({
    id: r.id,
    accel: r.accel,
    title: r.title,
    note: r.note,
    sizeBytes: r.sizeBytes,
    installed: Boolean(acppBin(r.id))
  }));
  const variantStatus = (kind: AcppFamily): TtsFamilyStatus => ({
    title: kind === 'kokoro' ? 'Kokoro 82M' : 'XTTS v2',
    note:
      kind === 'kokoro'
        ? 'Мультиязычный движок: английский и ещё 8 языков, без русского; 190–212 МБ'
        : 'Русский и ещё 16 языков, клонирование голоса по образцу; 367 МБ – 1.75 ГБ',
    defaultVariant: familyVariants(kind)[0].id,
    variants: familyVariants(kind).map((v) => ({
      id: v.id,
      title: v.title,
      note: v.note,
      sizeBytes: v.sizeBytes,
      installed: isVariantInstalled(kind, v)
    })),
    installed: familyReady(kind)
  });
  return {
    dir: ttsDir(),
    platform,
    engineInstalled: Boolean(piperBin()),
    engineSizeBytes: asset ? asset.sizeBytes : null,
    voices,
    installedVoices: LOCAL_TTS_VOICES.filter((v) => isVoiceInstalled(v.id)).map((v) => v.id),
    ...(asset ? {} : { unsupported: 'Для этой платформы нет готовой сборки локального голоса' }),
    gpu: gpu ? { vendor: gpu.vendor, name: gpu.name } : null,
    recommendedRuntime: recommendedRuntimeId(platform, gpu ? gpu.vendor : null),
    runtimes,
    families: {
      kokoro: variantStatus('kokoro'),
      xtts: variantStatus('xtts')
    }
  };
}

/* ---------------- задания установки ---------------- */

export interface TtsJob {
  id: string;
  kind: 'tts';
  label: string;
  received: number;
  total: number;
  state: 'running' | 'done' | 'error';
  error?: string;
}

const jobs = new Map<string, TtsJob>();
let jobSeq = 0;

export function getTtsJob(id: string): TtsJob | undefined {
  return jobs.get(id);
}

export interface TtsInstallOptions {
  /** Сборка audio.cpp: cuda12.4 | cuda13.3 | vulkan | cpu | metal. */
  runtime?: string;
  /** Вариант модели Kokoro/XTTS. */
  variant?: string;
}

interface InstallStage {
  size: number;
  run: (onProgress: ProgressFn) => Promise<void>;
}

/** Ставит движок и выбранный голос в фоне. */
export function installLocalTtsJob(voiceId: string, opts: TtsInstallOptions = {}): TtsJob {
  const spec = findLocalVoice(voiceId) ?? LOCAL_TTS_VOICES[0];
  const platform = detectPlatform();
  const stages: InstallStage[] = [];

  if (spec.engine === 'piper') {
    const asset = piperAsset();
    if (!asset) throw new Error('Для этой платформы нет готовой сборки локального голоса');
    if (!piperBin()) {
      stages.push({ size: asset.sizeBytes, run: (cb) => installPiperEngine((p) => cb({ received: Math.min(p.received, asset.sizeBytes), total: asset.sizeBytes })) });
    }
    if (!piperVoiceInstalled(spec)) {
      const voiceBytes = (spec.modelBytes ?? 65000000) + 6000;
      stages.push({
        size: voiceBytes,
        run: (cb) =>
          installPiperVoice(spec, (p) => cb({ received: Math.min(p.received, voiceBytes), total: voiceBytes }))
      });
    }
  } else {
    const runtimes = acppRuntimes(platform);
    if (!runtimes.length) throw new Error('Для этой платформы нет готовой сборки Kokoro и XTTS v2');
    const picked = (opts.runtime ? findRuntimeSpec(opts.runtime, platform) : undefined) ?? runtimes[0];
    if (!acppBin(picked.id)) {
      stages.push({
        size: picked.sizeBytes,
        run: (cb) =>
          installAcppRuntime(picked, (p) => cb({ received: Math.min(p.received, picked.sizeBytes), total: picked.sizeBytes }))
      });
    }
    if (spec.engine === 'kokoro' && process.platform === 'win32' && !espeakPaths()) {
      const espeakBytes = ESPEAK_WIN_DLL.sizeBytes + ESPEAK_WIN_DATA.sizeBytes;
      stages.push({
        size: espeakBytes,
        run: (cb) =>
          installEspeakWin((p) => cb({ received: Math.min(p.received, espeakBytes), total: espeakBytes }))
      });
    }
    if (spec.engine === 'xtts' && !refsInstalled()) {
      const refBytes = XTTS_REFS.reduce((s, r) => s + r.sizeBytes, 0);
      stages.push({
        size: refBytes,
        run: (cb) => installRefs((p) => cb({ received: Math.min(p.received, refBytes), total: refBytes }))
      });
    }
    if (spec.engine) {
      const variants = familyVariants(spec.engine);
      const variant = (opts.variant ? findVariant(spec.engine, opts.variant) : undefined) ?? variants[0];
      if (!isVariantInstalled(spec.engine, variant)) {
        stages.push({
          size: variant.sizeBytes,
          run: (cb) =>
            installVariant(spec.engine as AcppFamily, variant, (p) =>
              cb({ received: Math.min(p.received, variant.sizeBytes), total: variant.sizeBytes })
            )
        });
      }
    }
  }

  const label = spec.engine === 'piper' ? 'Локальный голос «' + spec.title + '»' : spec.engine === 'kokoro' ? 'Kokoro 82M' : 'XTTS v2';
  if (!stages.length) {
    const done: TtsJob = {
      id: 'tts_' + Date.now().toString(36),
      kind: 'tts',
      label,
      received: 1,
      total: 1,
      state: 'done'
    };
    jobs.set(done.id, done);
    return done;
  }
  const total = stages.reduce((s, st) => s + st.size, 0);
  const job: TtsJob = {
    id: 'tts_' + ++jobSeq + '_' + Date.now().toString(36),
    kind: 'tts',
    label,
    received: 0,
    total,
    state: 'running'
  };
  jobs.set(job.id, job);
  let base = 0;
  void (async () => {
    for (const st of stages) {
      const before = base;
      await st.run((p) => {
        job.received = Math.min(job.total, before + Math.min(p.received, st.size));
      });
      base += st.size;
      job.received = Math.max(job.received, Math.min(job.total, base));
    }
  })()
    .then(() => {
      job.state = 'done';
      job.received = job.total;
    })
    .catch((err: Error) => {
      job.state = 'error';
      job.error = err?.message ?? 'не удалось установить локальный голос';
    });
  return job;
}

/* ---------------- синтез ---------------- */

export interface LocalSpeakInput {
  text: string;
  voice?: string;
  speed?: number;
}

function cleanText(raw: string): string {
  return String(raw || '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[*_`#>|~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function acppEnv(bin: string): NodeJS.ProcessEnv {
  const dir = resolve(bin, '..');
  const lib = resolve(dir, 'lib');
  const env: NodeJS.ProcessEnv = { ...process.env };
  const extra = existsSync(lib) ? [dir, lib] : [dir];
  if (process.platform === 'win32') {
    env.PATH = extra.join(';') + ';' + (env.PATH ?? '');
  } else {
    env.LD_LIBRARY_PATH = extra.join(':') + ':' + (env.LD_LIBRARY_PATH ?? '');
    env.DYLD_LIBRARY_PATH = extra.join(':') + ':' + (env.DYLD_LIBRARY_PATH ?? '');
  }
  return env;
}

function speakPiper(spec: LocalVoiceSpec, text: string, speed: number, started: number): Promise<{ audio: Buffer; mime: string; voice: string; ms: number }> {
  return new Promise((resolvePromise, rejectPromise) => {
    const bin = piperBin();
    if (!bin) {
      rejectPromise(new Error('Локальный голос не установлен — открой «Настройки → Уведомления» и установи его'));
      return;
    }
    if (!piperVoiceInstalled(spec)) {
      rejectPromise(new Error('Голос «' + spec.title + '» ещё не установлен — установи его в настройках уведомлений'));
      return;
    }
    const lengthScale = Math.min(1.8, Math.max(0.62, 1 / speed));
    const out = join(ensureDir(join(ttsDir(), 'out')), 'say-' + Date.now().toString(36) + '-' + randomBytes(4).toString('hex') + '.wav');
    const espeakData = join(piperDir(), 'espeak-ng-data');
    const args = [
      '-m',
      voiceModelPath(spec.id),
      '-c',
      voiceConfigPath(spec.id),
      '-f',
      out,
      '--length_scale',
      String(Math.round(lengthScale * 1000) / 1000),
      '--quiet'
    ];
    if (existsSync(espeakData)) args.push('--espeak_data', espeakData);
    const cleanup = () => {
      try {
        if (existsSync(out)) rmSync(out, { force: true });
      } catch {
        /* файл уже удалён */
      }
    };
    const child = spawn(bin, args, { cwd: piperDir(), windowsHide: true });
    let stderr = '';
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        /* уже завершён */
      }
      cleanup();
      rejectPromise(new Error('Локальный синтез речи не уложился в 30 секунд'));
    }, 30000);
    child.stderr.on('data', (d) => {
      stderr += String(d);
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      cleanup();
      rejectPromise(new Error('Не удалось запустить локальный синтез речи: ' + err.message));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        cleanup();
        rejectPromise(new Error('Локальный синтез речи завершился ошибкой' + (stderr.trim() ? ': ' + stderr.trim().slice(0, 200) : '')));
        return;
      }
      try {
        const audio = readFileSync(out);
        cleanup();
        if (!audio.length) {
          rejectPromise(new Error('Локальный синтез речи вернул пустой звук'));
          return;
        }
        resolvePromise({ audio, mime: 'audio/wav', voice: spec.id, ms: Date.now() - started });
      } catch (err) {
        cleanup();
        rejectPromise(err instanceof Error ? err : new Error('Не удалось прочитать локальный звук'));
      }
    });
    try {
      child.stdin.write(text + '\n');
      child.stdin.end();
    } catch {
      /* поток уже закрыт */
    }
  });
}

const ESPEAK_LANG: Record<string, string> = { 'en-us': 'en-us', 'en-gb': 'en-gb' };

async function speakAcpp(spec: LocalVoiceSpec, rawText: string, speed: number, started: number): Promise<{ audio: Buffer; mime: string; voice: string; ms: number }> {
  const kind: AcppFamily = spec.engine === 'kokoro' ? 'kokoro' : 'xtts';
  const runtime = installedAcppRuntime();
  if (!runtime) {
    throw new Error('Движок Kokoro/XTTS ещё не установлен — открой «Настройки → Уведомления» и установи его');
  }
  const variant = installedVariant(kind);
  if (!variant) {
    throw new Error('Модель ' + (kind === 'kokoro' ? 'Kokoro 82M' : 'XTTS v2') + ' ещё не установлена — установи её в настройках уведомлений');
  }
  const text = rawText.slice(0, 600);
  if (!text) throw new Error('Пустой текст для озвучки');
  const outDir = ensureDir(join(ttsDir(), 'out'));
  const stamp = Date.now().toString(36) + '-' + randomBytes(4).toString('hex');
  const out = join(outDir, 'say-' + stamp + '.wav');
  const txt = join(outDir, 'say-' + stamp + '.txt');
  writeFileSync(txt, text, 'utf8');
  const timers: NodeJS.Timeout[] = [];
  const cleanup = () => {
    for (const t of timers) clearTimeout(t);
    for (const f of [out, txt]) {
      try {
        if (existsSync(f)) rmSync(f, { force: true });
      } catch {
        /* файл уже удалён */
      }
    }
  };
  try {
    const args: string[] = [
      '--task',
      'tts',
      '--family',
      kind === 'kokoro' ? 'kokoro_tts' : 'xtts_v2',
      '--model',
      kind === 'kokoro' ? join(modelDir('kokoro', variant.id), variant.files[0].path) : modelDir('xtts', variant.id),
      '--backend',
      runtime.spec.accel,
      '--threads',
      String(Math.max(2, Math.min(8, cpus().length || 4))),
      '--batch-text-file',
      txt,
      '--batch-merge-audio',
      'concat',
      '--out',
      out
    ];
    if (kind === 'kokoro') {
      const lang = spec.language ?? 'en-us';
      args.push('--language', ESPEAK_LANG[lang] ?? lang, '--voice-id', spec.voiceId ?? 'af_heart');
      const sp = Math.min(1.6, Math.max(0.6, speed));
      if (Number.isFinite(sp) && Math.abs(sp - 1) > 0.01) args.push('--speaking-rate', String(Math.round(sp * 100) / 100));
      const espeak = espeakPaths();
      if (espeak) {
        args.push('--session-option', 'espeak_library_path=' + espeak.lib, '--session-option', 'espeak_data_path=' + espeak.data);
      }
    } else {
      args.push('--language', spec.language ?? 'ru', '--voice-ref', refPath(spec.refId ?? 'ru-f'));
    }
    await new Promise<void>((res, rej) => {
      const child = spawn(runtime.bin, args, { cwd: resolve(runtime.bin, '..'), windowsHide: true, env: acppEnv(runtime.bin) });
      let stderr = '';
      let stdout = '';
      const timer = setTimeout(() => {
        try {
          child.kill();
        } catch {
          /* уже завершён */
        }
        rej(new Error('Синтез ' + (kind === 'kokoro' ? 'Kokoro' : 'XTTS v2') + ' не уложился в 180 секунд'));
      }, 180000);
      timers.push(timer);
      child.stderr.on('data', (d) => {
        stderr += String(d);
      });
      child.stdout.on('data', (d) => {
        stdout += String(d);
      });
      child.on('error', (err) => {
        rej(new Error('Не удалось запустить синтез: ' + err.message));
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0) res();
        else {
          const tail = (stderr.trim() || stdout.trim()).slice(-300);
          rej(new Error('Синтез завершился ошибкой' + (tail ? ': ' + tail : '')));
        }
      });
    });
    const audio = readFileSync(out);
    if (!audio.length) throw new Error('Синтез вернул пустой звук');
    return { audio, mime: 'audio/wav', voice: spec.id, ms: Date.now() - started };
  } finally {
    cleanup();
  }
}

/** Синтез речи локальным голосом: возвращает WAV. */
export async function speakLocal(input: LocalSpeakInput): Promise<{ audio: Buffer; mime: string; voice: string; ms: number }> {
  const started = Date.now();
  // Тестовый режим: без движка синтеза отдаём короткий тон (для проверок отправки голосовых).
  if (process.env.PANEL_TTS_FAKE === '1') {
    const ms = Math.min(6000, Math.max(400, String(input.text ?? '').length * 50));
    const rate = 16000;
    const n = Math.floor((rate * ms) / 1000);
    const samples = new Int16Array(n);
    for (let i = 0; i < n; i++) samples[i] = Math.round(Math.sin((2 * Math.PI * 220 * i) / rate) * 4000);
    return { audio: makeWav16k(samples, rate), mime: 'audio/wav', voice: String(input.voice || 'fake'), ms: Date.now() - started };
  }
  const warnings: string[] = [];
  const spec =
    (input.voice ? findLocalVoice(input.voice) : undefined) ??
    LOCAL_TTS_VOICES.find((v) => isVoiceInstalled(v.id)) ??
    LOCAL_TTS_VOICES[0];
  const text = cleanText(input.text).slice(0, 600);
  if (!text) throw new Error('Пустой текст для озвучки');
  const rawSpeed = Number(input.speed ?? 1);
  const speed = Number.isFinite(rawSpeed) ? Math.min(1.6, Math.max(0.6, rawSpeed)) : 1;
  if (spec.engine === 'piper') {
    if (!isVoiceInstalled(spec.id)) {
      const bin = piperBin();
      if (!bin) throw new Error('Локальный голос не установлен — открой «Настройки → Уведомления» и установи его');
      throw new Error('Голос «' + spec.title + '» ещё не установлен — установи его в настройках уведомлений');
    }
    void warnings;
    return await speakPiper(spec, text, speed, started);
  }
  return await speakAcpp(spec, text, speed, started);
}
