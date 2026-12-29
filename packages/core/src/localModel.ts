/**
 * Локальная ИИ: каталог моделей, движки и правила установки «из коробки».
 *
 * Модель — файл GGUF с Hugging Face, движок — llama.cpp (llama-server),
 * который говорит с приложением по OpenAI-совместимому протоколу.
 * Всё, что здесь описано, — чистые данные: без сети и без файлов.
 */

import { cudaDriverMin, type GpuInfo, type KvCacheType, type RuntimeVariant } from './gpu';

/** К чему модель приспособлена лучше всего. */
export type LocalModelKind = 'text' | 'code' | 'reasoning';

/** Категории каталога для интерфейса. */
export const LOCAL_MODEL_KINDS: { id: LocalModelKind; title: string }[] = [
  { id: 'text', title: 'Тексты и чат' },
  { id: 'code', title: 'Код' },
  { id: 'reasoning', title: 'Рассуждения' }
];

/** Название категории по идентификатору. */
export function kindTitle(kind: LocalModelKind): string {
  return LOCAL_MODEL_KINDS.find((k) => k.id === kind)?.title ?? kind;
}

/** Спецификация модели из каталога. */
export interface LocalModelSpec {
  /** Идентификатор в каталоге, без расширения. */
  id: string;
  /** Название для интерфейса. */
  title: string;
  /** Имя файла GGUF. */
  file: string;
  /** Репозиторий на Hugging Face. */
  repo: string;
  /** Размер файла в байтах. */
  sizeBytes: number;
  /** Квантизация, например Q4_K_M. */
  quant: string;
  /** Сколько параметров, например 1.5B. */
  params: string;
  /** Короткое пояснение для человека. */
  note: string;
  /** Сколько оперативной памяти нужно, ГБ. */
  minRamGb: number;
  /** Умеет вызывать инструменты. */
  tools: boolean;
  /** Категории: для чего модель лучше подходит. */
  kinds: LocalModelKind[];
  /** Слова для поиска: «код», «русский язык», «лёгкая» и т.п. */
  tags: string[];
}

/** Каталог моделей, которые Panel умеет поставить сам. */
export const LOCAL_MODEL_CATALOG: LocalModelSpec[] = [
  {
    id: 'qwen2.5-0.5b',
    title: 'Qwen2.5 0.5B',
    file: 'qwen2.5-0.5b-instruct-q4_k_m.gguf',
    repo: 'Qwen/Qwen2.5-0.5B-Instruct-GGUF',
    sizeBytes: 491400032,
    quant: 'Q4_K_M',
    params: '0.5B',
    note: 'Лёгкий черновик: работает даже на ноутбуке без GPU',
    minRamGb: 2,
    tools: false,
    kinds: ['text'],
    tags: ['лёгкая', 'черновики']
  },
  {
    id: 'qwen3-0.6b',
    title: 'Qwen3 0.6B',
    file: 'Qwen3-0.6B-Q8_0.gguf',
    repo: 'Qwen/Qwen3-0.6B-GGUF',
    sizeBytes: 639446688,
    quant: 'Q8_0',
    params: '0.6B',
    note: 'Самая быстрая: подсказки, черновики, проверка инструментов',
    minRamGb: 2,
    tools: true,
    kinds: ['text'],
    tags: ['быстрая', 'черновики', 'инструменты']
  },
  {
    id: 'tinyllama-1.1b',
    title: 'TinyLlama 1.1B',
    file: 'tinyllama-1.1b-chat-v1.0.Q4_K_M.gguf',
    repo: 'TheBloke/TinyLlama-1.1B-Chat-v1.0-GGUF',
    sizeBytes: 668788096,
    quant: 'Q4_K_M',
    params: '1.1B',
    note: 'Совсем крошечная: проверка движка и простые ответы',
    minRamGb: 3,
    tools: false,
    kinds: ['text'],
    tags: ['лёгкая', 'для слабых ПК']
  },
  {
    id: 'gemma-3-1b',
    title: 'Gemma 3 1B',
    file: 'google_gemma-3-1b-it-Q4_K_M.gguf',
    repo: 'bartowski/google_gemma-3-1b-it-GGUF',
    sizeBytes: 806058496,
    quant: 'Q4_K_M',
    params: '1B',
    note: 'Компактная от Google: лёгкие тексты и пересказы',
    minRamGb: 3,
    tools: false,
    kinds: ['text'],
    tags: ['лёгкая', 'google']
  },
  {
    id: 'llama-3.2-1b',
    title: 'Llama 3.2 1B',
    file: 'Llama-3.2-1B-Instruct-Q4_K_M.gguf',
    repo: 'unsloth/Llama-3.2-1B-Instruct-GGUF',
    sizeBytes: 807694368,
    quant: 'Q4_K_M',
    params: '1B',
    note: 'Быстрая универсальная: короткие ответы и черновики',
    minRamGb: 3,
    tools: true,
    kinds: ['text'],
    tags: ['быстрая', 'meta', 'инструменты']
  },
  {
    id: 'qwen2.5-1.5b',
    title: 'Qwen2.5 1.5B',
    file: 'qwen2.5-1.5b-instruct-q4_k_m.gguf',
    repo: 'Qwen/Qwen2.5-1.5B-Instruct-GGUF',
    sizeBytes: 1117682176,
    quant: 'Q4_K_M',
    params: '1.5B',
    note: 'Рабочая лошадка: правки, тексты, короткие задачи',
    minRamGb: 4,
    tools: true,
    kinds: ['text'],
    tags: ['универсальная', 'русский язык', 'инструменты']
  },
  {
    id: 'qwen2.5-coder-1.5b',
    title: 'Qwen2.5 Coder 1.5B',
    file: 'qwen2.5-coder-1.5b-instruct-q4_k_m.gguf',
    repo: 'Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF',
    sizeBytes: 1117320768,
    quant: 'Q4_K_M',
    params: '1.5B',
    note: 'Автодополнение и мелкие правки кода',
    minRamGb: 4,
    tools: true,
    kinds: ['code'],
    tags: ['код', 'правки', 'инструменты']
  },
  {
    id: 'deepseek-r1-1.5b',
    title: 'DeepSeek R1 1.5B',
    file: 'DeepSeek-R1-Distill-Qwen-1.5B-Q4_K_M.gguf',
    repo: 'bartowski/DeepSeek-R1-Distill-Qwen-1.5B-GGUF',
    sizeBytes: 1117320800,
    quant: 'Q4_K_M',
    params: '1.5B',
    note: 'Показывает ход мысли: простые логические задачи',
    minRamGb: 4,
    tools: false,
    kinds: ['reasoning'],
    tags: ['логика', 'deepseek']
  },
  {
    id: 'gemma-2-2b',
    title: 'Gemma 2 2B',
    file: 'gemma-2-2b-it-Q4_K_M.gguf',
    repo: 'bartowski/gemma-2-2b-it-GGUF',
    sizeBytes: 1708582752,
    quant: 'Q4_K_M',
    params: '2B',
    note: 'Ровные тексты на небольшой памяти',
    minRamGb: 4,
    tools: false,
    kinds: ['text'],
    tags: ['тексты', 'google']
  },
  {
    id: 'qwen3-1.7b',
    title: 'Qwen3 1.7B',
    file: 'Qwen3-1.7B-Q8_0.gguf',
    repo: 'Qwen/Qwen3-1.7B-GGUF',
    sizeBytes: 1834426016,
    quant: 'Q8_0',
    params: '1.7B',
    note: 'С режимом размышлений и вызовом инструментов',
    minRamGb: 4,
    tools: true,
    kinds: ['text', 'reasoning'],
    tags: ['размышления', 'инструменты']
  },
  {
    id: 'llama-3.2-3b',
    title: 'Llama 3.2 3B',
    file: 'Llama-3.2-3B-Instruct-Q4_K_M.gguf',
    repo: 'unsloth/Llama-3.2-3B-Instruct-GGUF',
    sizeBytes: 2019339975,
    quant: 'Q4_K_M',
    params: '3B',
    note: 'Проверенная универсальная 3B: тексты и короткие задачи',
    minRamGb: 6,
    tools: true,
    kinds: ['text'],
    tags: ['универсальная', 'meta', 'инструменты']
  },
  {
    id: 'qwen2.5-3b',
    title: 'Qwen2.5 3B',
    file: 'qwen2.5-3b-instruct-q4_k_m.gguf',
    repo: 'Qwen/Qwen2.5-3B-Instruct-GGUF',
    sizeBytes: 2104932768,
    quant: 'Q4_K_M',
    params: '3B',
    note: 'Заметно умнее 1.5B, если хватает памяти',
    minRamGb: 6,
    tools: true,
    kinds: ['text'],
    tags: ['универсальная', 'инструменты']
  },
  {
    id: 'qwen2.5-coder-3b',
    title: 'Qwen2.5 Coder 3B',
    file: 'qwen2.5-coder-3b-instruct-q4_k_m.gguf',
    repo: 'Qwen/Qwen2.5-Coder-3B-Instruct-GGUF',
    sizeBytes: 2104932800,
    quant: 'Q4_K_M',
    params: '3B',
    note: 'Код, тесты и разбор ошибок на среднем ноутбуке',
    minRamGb: 6,
    tools: true,
    kinds: ['code'],
    tags: ['код', 'тесты', 'инструменты']
  },
  {
    id: 'gemma-3-4b',
    title: 'Gemma 3 4B',
    file: 'google_gemma-3-4b-it-Q4_K_M.gguf',
    repo: 'bartowski/google_gemma-3-4b-it-GGUF',
    sizeBytes: 2489758112,
    quant: 'Q4_K_M',
    params: '4B',
    note: 'Хорошие тексты и краткие пересказы',
    minRamGb: 6,
    tools: false,
    kinds: ['text'],
    tags: ['тексты', 'google']
  },
  {
    id: 'phi-4-mini',
    title: 'Phi-4 mini 3.8B',
    file: 'microsoft_Phi-4-mini-instruct-Q4_K_M.gguf',
    repo: 'bartowski/microsoft_Phi-4-mini-instruct-GGUF',
    sizeBytes: 2491874688,
    quant: 'Q4_K_M',
    params: '3.8B',
    note: 'Маленькая, но любит пошаговые рассуждения',
    minRamGb: 6,
    tools: false,
    kinds: ['text', 'reasoning'],
    tags: ['рассуждения', 'microsoft']
  },
  {
    id: 'qwen3-4b',
    title: 'Qwen3 4B',
    file: 'Qwen3-4B-Q4_K_M.gguf',
    repo: 'Qwen/Qwen3-4B-GGUF',
    sizeBytes: 2497280256,
    quant: 'Q4_K_M',
    params: '4B',
    note: 'Сильная универсальная: тексты, рассуждения, инструменты',
    minRamGb: 6,
    tools: true,
    kinds: ['text', 'reasoning'],
    tags: ['размышления', 'универсальная', 'инструменты']
  },
  {
    id: 'mistral-7b',
    title: 'Mistral 7B v0.3',
    file: 'Mistral-7B-Instruct-v0.3-Q4_K_M.gguf',
    repo: 'bartowski/Mistral-7B-Instruct-v0.3-GGUF',
    sizeBytes: 4372812000,
    quant: 'Q4_K_M',
    params: '7B',
    note: 'Много языков, уверенно держит инструменты',
    minRamGb: 10,
    tools: true,
    kinds: ['text'],
    tags: ['мультиязычная', 'инструменты']
  },
  {
    id: 'qwen2.5-coder-7b',
    title: 'Qwen2.5 Coder 7B',
    file: 'qwen2.5-coder-7b-instruct-q4_k_m.gguf',
    repo: 'Qwen/Qwen2.5-Coder-7B-Instruct-GGUF',
    sizeBytes: 4683073536,
    quant: 'Q4_K_M',
    params: '7B',
    note: 'Лучший код в каталоге: заметно точнее 3B',
    minRamGb: 10,
    tools: true,
    kinds: ['code'],
    tags: ['код', 'крупная', 'инструменты']
  },
  {
    id: 'qwen2.5-coder-14b',
    title: 'Qwen2.5 Coder 14B',
    file: 'Qwen2.5-Coder-14B-Instruct-Q4_K_M.gguf',
    repo: 'bartowski/Qwen2.5-Coder-14B-Instruct-GGUF',
    sizeBytes: 8988111072,
    quant: 'Q4_K_M',
    params: '14B',
    note: 'Самый сильный код: для машин от 16 ГБ RAM',
    minRamGb: 16,
    tools: true,
    kinds: ['code'],
    tags: ['код', 'максимум качества', 'крупная', 'инструменты']
  },
  {
    id: 'deepseek-r1-7b',
    title: 'DeepSeek R1 7B',
    file: 'DeepSeek-R1-Distill-Qwen-7B-Q4_K_M.gguf',
    repo: 'bartowski/DeepSeek-R1-Distill-Qwen-7B-GGUF',
    sizeBytes: 4683073504,
    quant: 'Q4_K_M',
    params: '7B',
    note: 'Цепочки рассуждений: математика, логика, планы',
    minRamGb: 10,
    tools: false,
    kinds: ['reasoning'],
    tags: ['логика', 'крупная', 'deepseek']
  },
  {
    id: 'llama-3.1-8b',
    title: 'Llama 3.1 8B',
    file: 'Meta-Llama-3.1-8B-Instruct-Q4_K_M.gguf',
    repo: 'bartowski/Meta-Llama-3.1-8B-Instruct-GGUF',
    sizeBytes: 4920739232,
    quant: 'Q4_K_M',
    params: '8B',
    note: 'Проверенная универсальная 8B: тексты и задачи',
    minRamGb: 10,
    tools: true,
    kinds: ['text'],
    tags: ['универсальная', 'meta', 'крупная', 'инструменты']
  },
  {
    id: 'qwen3-8b',
    title: 'Qwen3 8B',
    file: 'Qwen3-8B-Q4_K_M.gguf',
    repo: 'Qwen/Qwen3-8B-GGUF',
    sizeBytes: 5027783488,
    quant: 'Q4_K_M',
    params: '8B',
    note: 'Сильный универсал с режимом размышлений',
    minRamGb: 10,
    tools: true,
    kinds: ['text', 'reasoning'],
    tags: ['размышления', 'универсальная', 'крупная', 'инструменты']
  },
  {
    id: 'saiga-nemo-12b',
    title: 'Saiga Nemo 12B',
    file: 'saiga_nemo_12b.Q4_K_M.gguf',
    repo: 'IlyaGusev/saiga_nemo_12b_gguf',
    sizeBytes: 7477203840,
    quant: 'Q4_K_M',
    params: '12B',
    note: 'Русскоязычная 12B: живой русский текст',
    minRamGb: 16,
    tools: false,
    kinds: ['text'],
    tags: ['русский язык', 'крупная']
  },
  {
    id: 'qwen3-14b',
    title: 'Qwen3 14B',
    file: 'Qwen3-14B-Q4_K_M.gguf',
    repo: 'Qwen/Qwen3-14B-GGUF',
    sizeBytes: 9001752960,
    quant: 'Q4_K_M',
    params: '14B',
    note: 'Тяжёлая и умная: для машин от 16 ГБ RAM',
    minRamGb: 16,
    tools: true,
    kinds: ['text', 'reasoning'],
    tags: ['размышления', 'максимум качества', 'крупная', 'инструменты']
  }
];

/** Прямая ссылка на файл модели. */
export function modelUrl(spec: LocalModelSpec): string {
  return `https://huggingface.co/${spec.repo}/resolve/main/${spec.file}`;
}

/** Модель из каталога по идентификатору. */
export function findModel(id: string): LocalModelSpec | undefined {
  return LOCAL_MODEL_CATALOG.find((m) => m.id === id);
}

/** Отбор моделей каталога: поиск, категория, инструменты, память, установленные. */
export interface LocalModelFilter {
  /** Поиск по названию, заметке, тегам и репозиторию (все слова должны найтись). */
  query?: string;
  /** Категория или 'all'. */
  kind?: LocalModelKind | 'all';
  /** Только модели с инструментами. */
  toolsOnly?: boolean;
  /** Только те, что поместятся в столько ГБ RAM. */
  maxRamGb?: number;
  /** Только установленные (список имён файлов). */
  installedFiles?: string[];
  installedOnly?: boolean;
}

/** Фильтрует каталог по запросу и условиям, сохраняя порядок. */
export function filterLocalModels(
  list: LocalModelSpec[],
  f: LocalModelFilter = {}
): LocalModelSpec[] {
  const tokens = (f.query ?? '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  return list.filter((m) => {
    if (f.kind && f.kind !== 'all' && !m.kinds.includes(f.kind)) return false;
    if (f.toolsOnly && !m.tools) return false;
    if (f.maxRamGb && m.minRamGb > f.maxRamGb) return false;
    if (f.installedOnly && !(f.installedFiles ?? []).includes(m.file)) return false;
    if (!tokens.length) return true;
    const hay = [
      m.id,
      m.title,
      m.params,
      m.quant,
      m.note,
      m.repo,
      m.tags.join(' '),
      m.kinds.map(kindTitle).join(' '),
      m.tools ? 'инструменты tools' : ''
    ]
      .join(' ')
      .toLowerCase();
    return tokens.every((t) => hay.includes(t));
  });
}

/** Платформы, для которых есть готовые сборки движка. */
export type LocalPlatform =
  | 'linux-x64'
  | 'linux-arm64'
  | 'win-x64'
  | 'win-arm64'
  | 'mac-arm64'
  | 'mac-x64';

/** Платформа машины в терминах сборок llama.cpp. */
declare const process: { platform?: string; arch?: string } | undefined;

export function detectPlatform(
  platform: string =
    typeof process !== 'undefined' && process ? process.platform ?? 'linux' : 'linux',
  arch: string = typeof process !== 'undefined' && process ? process.arch ?? 'x64' : 'x64'
): LocalPlatform {
  const a = arch === 'arm64' ? 'arm64' : 'x64';
  if (platform === 'win32') return a === 'arm64' ? 'win-arm64' : 'win-x64';
  if (platform === 'darwin') return a === 'arm64' ? 'mac-arm64' : 'mac-x64';
  return a === 'arm64' ? 'linux-arm64' : 'linux-x64';
}

/** Какой архив движка качать под платформу. */
export function runtimeAssetPattern(platform: LocalPlatform): {
  archive: 'zip' | 'tar.gz';
  test: RegExp;
} {
  if (platform === 'win-x64') return { archive: 'zip', test: /-bin-win-cpu-x64\.zip$/ };
  if (platform === 'win-arm64') return { archive: 'zip', test: /-bin-win-cpu-arm64\.zip$/ };
  if (platform === 'mac-x64') return { archive: 'tar.gz', test: /-bin-macos-x64\.tar\.gz$/ };
  if (platform === 'mac-arm64') return { archive: 'tar.gz', test: /-bin-macos-arm64\.tar\.gz$/ };
  if (platform === 'linux-arm64') return { archive: 'tar.gz', test: /-bin-ubuntu-arm64\.tar\.gz$/ };
  return { archive: 'tar.gz', test: /-bin-ubuntu-x64\.tar\.gz$/ };
}

/** Подбирает имя файла движка среди релизов llama.cpp. */
export function pickRuntimeAsset(names: string[], platform: LocalPlatform): string | null {
  const { test } = runtimeAssetPattern(platform);
  const exact = names.find((n) => test.test(n));
  if (exact) return exact;
  // macOS: если нет сборки под свою архитектуру — берём arm64 ( Rosetta ), если он есть
  const arm = names.find((n) => /-bin-macos-arm64\.tar\.gz$/.test(n));
  return arm ?? null;
}

/** Что качаем для движка: основной архив и доп. архивы (для CUDA — библиотеки). */
export interface RuntimeAssetPick {
  /** Имя файла основного архива. */
  name: string;
  archive: 'zip' | 'tar.gz';
  /** Дополнительные архивы (библиотеки CUDA). */
  extra: string[];
}

/** Все CUDA-сборки движка для платформы: версия, основной архив и библиотеки. */
export function cudaAssetCandidates(names: string[], platform: LocalPlatform): { version: string; llama: string; cudart: string }[] {
  const re =
    platform === 'win-x64'
      ? /-bin-win-cuda-(\d+(?:\.\d+)?)-x64\.zip$/
      : platform === 'linux-x64'
        ? /-bin-ubuntu-cuda-(\d+(?:\.\d+)?)-x64\.tar\.gz$/
        : null;
  if (!re) return [];
  const out: { version: string; llama: string; cudart: string }[] = [];
  for (const n of names) {
    // cudart-архивы заканчиваются так же — это библиотеки, а не сам движок
    if (n.startsWith('cudart-')) continue;
    const m = n.match(re);
    if (!m) continue;
    const ver = m[1];
    const esc = ver.replace(/\./g, '\\.');
    const cudartRe =
      platform === 'win-x64'
        ? new RegExp('^cudart-llama-(?:b\\d+-)?bin-win-cuda-' + esc + '-x64\\.zip$')
        : new RegExp('^cudart-llama-(?:b\\d+-)?bin-ubuntu-cuda-' + esc + '-x64\\.tar\\.gz$');
    const cudart = names.find((x) => cudartRe.test(x));
    if (cudart) out.push({ version: ver, llama: n, cudart });
  }
  return out.sort((a, b) => parseFloat(b.version) - parseFloat(a.version));
}

/**
 * Подбирает архивы движка llama.cpp под платформу и вариант (cpu / vulkan / cuda / metal).
 * Для CUDA возвращает и библиотеки (cudart): в релизах llama.cpp они лежат отдельным архивом.
 */
export function pickRuntimeAssets(
  names: string[],
  platform: LocalPlatform,
  variant: RuntimeVariant = 'cpu',
  driverMajor?: number
): RuntimeAssetPick | null {
  const mac = platform === 'mac-arm64' || platform === 'mac-x64';
  if (mac || variant === 'metal') {
    const n =
      names.find((x) => runtimeAssetPattern(platform).test.test(x)) ??
      (platform === 'mac-x64' ? names.find((x) => /-bin-macos-arm64\.tar\.gz$/.test(x)) : undefined);
    return n ? { name: n, archive: 'tar.gz', extra: [] } : null;
  }
  if (variant === 'vulkan') {
    const re =
      platform === 'win-x64'
        ? /-bin-win-vulkan-x64\.zip$/
        : platform === 'win-arm64'
          ? /-bin-win-vulkan-arm64\.zip$/
          : platform === 'linux-arm64'
            ? /-bin-ubuntu-vulkan-arm64\.tar\.gz$/
            : /-bin-ubuntu-vulkan-x64\.tar\.gz$/;
    const n = names.find((x) => re.test(x));
    return n ? { name: n, archive: platform.startsWith('win') ? 'zip' : 'tar.gz', extra: [] } : null;
  }
  if (variant === 'cuda') {
    const cands = cudaAssetCandidates(names, platform).filter((c) => !driverMajor || driverMajor >= cudaDriverMin(c.version));
    const c = cands[0];
    if (!c) return null;
    return { name: c.llama, archive: platform === 'win-x64' ? 'zip' : 'tar.gz', extra: [c.cudart] };
  }
  const n = pickRuntimeAsset(names, platform);
  return n ? { name: n, archive: runtimeAssetPattern(platform).archive, extra: [] } : null;
}

/** Человеческий размер файла. */
export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0 Б';
  const mb = n / 1048576;
  if (mb >= 1024) return (mb / 1024).toFixed(1).replace('.', ',') + ' ГБ';
  if (mb >= 1) return Math.round(mb) + ' МБ';
  return Math.round(n / 1024) + ' КБ';
}

/** Префикс модели в общем списке. */
export const LOCAL_PREFIX = 'local/';

/** Ключ модели в списке: local/<файл>. */
export function localModelKey(file: string): string {
  return LOCAL_PREFIX + file;
}

/** Имя файла из ключа модели, либо null. */
export function parseLocalModel(model: string): string | null {
  return model.startsWith(LOCAL_PREFIX) ? model.slice(LOCAL_PREFIX.length) : null;
}

/** Модель локальная? */
export function isLocalModel(model: string): boolean {
  return String(model ?? '').startsWith(LOCAL_PREFIX);
}

/** Движок, который Panel ставит и запускает сам. */
export interface LocalRuntimeSpec {
  id: string;
  title: string;
  kind: 'panel' | 'ollama' | 'lmstudio';
  baseUrl: string;
  /** Путь, по которому видно список моделей. */
  modelsPath: string;
  note: string;
}

/** Известные локальные движки: свой llama.cpp и те, что уже стоят у человека. */
export const LOCAL_RUNTIMES: LocalRuntimeSpec[] = [
  {
    id: 'panel',
    title: 'Движок Panel',
    kind: 'panel',
    baseUrl: 'http://127.0.0.1:8790',
    modelsPath: '/v1/models',
    note: 'llama.cpp, который Panel ставит сам'
  },
  {
    id: 'ollama',
    title: 'Ollama',
    kind: 'ollama',
    baseUrl: 'http://127.0.0.1:11434',
    modelsPath: '/api/tags',
    note: 'Если Ollama уже установлена — подхватим её модели'
  },
  {
    id: 'lmstudio',
    title: 'LM Studio',
    kind: 'lmstudio',
    baseUrl: 'http://127.0.0.1:1234',
    modelsPath: '/v1/models',
    note: 'Локальный сервер LM Studio'
  }
];

/** Модель, готовая к работе: имя файла, размер и когда поставили. */
export interface InstalledModel {
  file: string;
  sizeBytes: number;
  updatedAt: number;
  /** Обученное контекстное окно модели (из заголовка GGUF), токенов. */
  ctxTrain?: number;
  /** Какое окно подберётся автоматически на этом компьютере, токенов. */
  ctxAuto?: number;
}

/** Что сейчас запущено: модель, адрес и выбранное контекстное окно. */
export interface ServingInfo {
  file: string;
  baseUrl: string;
  model: string;
  /** Окно, с которым запущен движок (-c), токенов. */
  ctx?: number;
  /** Окно, которое просили вручную (может быть больше обученного — движок его урежет). */
  ctxRequested?: number;
  /** Окно подобрано автоматически? */
  ctxAuto?: boolean;
  /** Обученное окно модели, токенов. */
  trainCtx?: number;
  /** Сколько памяти занимает KV-кэш при этом окне, байт. */
  kvBytes?: number;
  /** Вариант движка: cpu / vulkan / cuda / metal. */
  variant?: RuntimeVariant;
  /** Сколько слоёв модели отдано видеокарте (0 — считает только процессор). */
  ngl?: number;
  /** Всего слоёв в модели. */
  layers?: number;
  /** Тип KV-кэша: f16 или q8_0. */
  kvType?: KvCacheType;
  /** KV-кэш целиком на видеокарте? (по логу движка; undefined — движок не сообщил). */
  kvOnGpu?: boolean;
  /** Flash Attention включён. */
  flashAttn?: boolean;
  /** Сколько слоёв движок сообщил как выгруженные на GPU (из лога). */
  offloadedGpu?: number;
  /** Всего слоёв у движка (из лога). */
  offloadedTotal?: number;
}

/** Состояние локальной ИИ для интерфейса. */
export interface LocalStatus {
  /** Куда складываются модели. */
  dir: string;
  /** Сколько всего оперативной памяти на машине, ГБ (если сервер смог определить). */
  ramGb?: number;
  /** Есть ли движок Panel. */
  runtimeInstalled: boolean;
  /** Какие движки отвечают прямо сейчас. */
  runtimes: { id: string; title: string; kind: string; baseUrl: string; ready: boolean; models: string[]; note: string }[];
  /** Установленные модели Panel. */
  models: InstalledModel[];
  /** Модель, которую запустили. */
  serving: ServingInfo | null;
  /** Видеокарта машины (если нашли). */
  gpu?: GpuInfo | null;
  /** Платформа, под которую ставится движок. */
  platform?: LocalPlatform;
  /** Установленный движок: вариант и подпись. */
  runtime?: { installed: boolean; variant: RuntimeVariant; label: string; asset?: string; version?: string };
}

/** Имя модели для запуска: имя файла без расширения. */
export function servingModelName(file: string): string {
  return file.replace(/\.gguf$/i, '');
}
