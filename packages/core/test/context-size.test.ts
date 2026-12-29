import { describe, expect, it } from 'vitest';
import {
  CONTEXT_STEPS,
  DEFAULT_TRAIN_CTX,
  autoContextSize,
  clampManualCtx,
  contextReserve,
  estimateKvBytesPerToken,
  explainContextError,
  formatCtx,
  kvBytesPerToken,
  parseGgufMeta,
  pickLocalWindow,
  promptBudget
} from '../src/contextSize';

type Kv =
  | { key: string; kind: 'str'; value: string }
  | { key: string; kind: 'u32'; value: number }
  | { key: string; kind: 'arr32'; value: number[] }
  | { key: string; kind: 'arrstr'; value: string[] };

const enc = new TextEncoder();

function buildGguf(kvs: Kv[], version = 3): Uint8Array {
  const parts: Uint8Array[] = [];
  const push = (b: Uint8Array) => parts.push(b);
  const u32 = (n: number) => {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, n >>> 0, true);
    push(b);
  };
  const u64 = (n: number) => {
    const b = new Uint8Array(8);
    new DataView(b.buffer).setBigUint64(0, BigInt(n), true);
    push(b);
  };
  const str = (s: string) => {
    const b = enc.encode(s);
    u64(b.length);
    push(b);
  };
  push(new Uint8Array([0x47, 0x47, 0x55, 0x46]));
  u32(version);
  u64(0);
  u64(kvs.length);
  for (const kv of kvs) {
    str(kv.key);
    if (kv.kind === 'str') {
      u32(8);
      str(kv.value);
    } else if (kv.kind === 'u32') {
      u32(4);
      u32(kv.value);
    } else if (kv.kind === 'arr32') {
      u32(9);
      u32(4);
      u64(kv.value.length);
      for (const v of kv.value) u32(v);
    } else {
      u32(9);
      u32(8);
      u64(kv.value.length);
      for (const v of kv.value) str(v);
    }
  }
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const QWEN3_06B: Kv[] = [
  { key: 'general.architecture', kind: 'str', value: 'qwen3' },
  { key: 'general.name', kind: 'str', value: 'Qwen3-0.6B' },
  { key: 'qwen3.context_length', kind: 'u32', value: 32768 },
  { key: 'qwen3.block_count', kind: 'u32', value: 28 },
  { key: 'qwen3.embedding_length', kind: 'u32', value: 1024 },
  { key: 'qwen3.attention.head_count', kind: 'u32', value: 16 },
  { key: 'qwen3.attention.head_count_kv', kind: 'u32', value: 8 },
  { key: 'qwen3.attention.key_length', kind: 'u32', value: 128 }
];

describe('parseGgufMeta', () => {
  it('читает архитектуру, обученное окно и параметры внимания', () => {
    const meta = parseGgufMeta(buildGguf(QWEN3_06B));
    expect(meta).not.toBeNull();
    expect(meta!.version).toBe(3);
    expect(meta!.arch).toBe('qwen3');
    expect(meta!.name).toBe('Qwen3-0.6B');
    expect(meta!.contextLength).toBe(32768);
    expect(meta!.blockCount).toBe(28);
    expect(meta!.embeddingLength).toBe(1024);
    expect(meta!.headCount).toBe(16);
    expect(meta!.headCountKv).toBe(8);
    expect(meta!.keyLength).toBe(128);
  });

  it('KV-кэш f16 на токен = слои × головы KV × (K + V) × 2 байта', () => {
    const meta = parseGgufMeta(buildGguf(QWEN3_06B))!;
    expect(kvBytesPerToken(meta)).toBe(28 * 8 * (128 + 128) * 2);
    expect(kvBytesPerToken(meta)).toBe(114688);
  });

  it('пропускает массивы (словарь токенов) и читает ключи после них', () => {
    const kvs: Kv[] = [
      { key: 'general.architecture', kind: 'str', value: 'llama' },
      { key: 'llama.context_length', kind: 'u32', value: 8192 },
      { key: 'tokenizer.ggml.tokens', kind: 'arrstr', value: ['<unk>', 'привет', 'мир', 'ок'] },
      { key: 'llama.block_count', kind: 'u32', value: 32 },
      { key: 'llama.attention.head_count_kv', kind: 'arr32', value: [8, 8, 4, 4] }
    ];
    const meta = parseGgufMeta(buildGguf(kvs))!;
    expect(meta.arch).toBe('llama');
    expect(meta.contextLength).toBe(8192);
    expect(meta.blockCount).toBe(32);
    // массив голов KV читаем как одно число не умеем — поле остаётся пустым, но разбор не падает
    expect(meta.headCountKv).toBeUndefined();
  });

  it('обрезанный буфер — отдаёт то, что успел прочитать', () => {
    const full = buildGguf(QWEN3_06B);
    const cut = full.slice(0, 150);
    const meta = parseGgufMeta(cut);
    expect(meta).not.toBeNull();
    expect(meta!.arch).toBe('qwen3');
    expect(meta!.contextLength).toBe(32768);
    expect(meta!.blockCount).toBeUndefined();
  });

  it('не GGUF — null', () => {
    expect(parseGgufMeta(enc.encode('это просто текст, а не модель'))).toBeNull();
    expect(parseGgufMeta(new Uint8Array([]))).toBeNull();
  });

  it('модель без метаданных о слоях — kv не считается', () => {
    const meta = parseGgufMeta(buildGguf([{ key: 'general.architecture', kind: 'str', value: 'qwen3' }]))!;
    expect(meta).not.toBeNull();
    expect(kvBytesPerToken(meta)).toBe(0);
  });
});

describe('autoContextSize', () => {
  const kv = 114688;
  const modelBytes = 639446688;

  it('8 ГБ и Qwen3-0.6B — берём обученное окно 32768 и укладываемся в память', () => {
    const r = autoContextSize({ trainCtx: 32768, kvBytesPerToken: kv, modelBytes, ramGb: 8 });
    expect(r.ctx).toBe(32768);
    expect(r.trainCtx).toBe(32768);
    expect(r.limitedBy).toBe('train');
    expect(r.kvBytes).toBe(32768 * kv);
    expect(r.kvBytes).toBeLessThanOrEqual(r.budgetBytes);
    expect(CONTEXT_STEPS).toContain(r.ctx);
  });

  it('4 ГБ — окно упирается в память (12288)', () => {
    const r = autoContextSize({ trainCtx: 32768, kvBytesPerToken: kv, modelBytes, ramGb: 4 });
    expect(r.ctx).toBe(12288);
    expect(r.limitedBy).toBe('ram');
    expect(r.kvBytes).toBeLessThanOrEqual(r.budgetBytes);
  });

  it('16 ГБ — снова обученное окно', () => {
    const r = autoContextSize({ trainCtx: 32768, kvBytesPerToken: kv, modelBytes, ramGb: 16 });
    expect(r.ctx).toBe(32768);
    expect(r.limitedBy).toBe('train');
  });

  it('огромное обученное окно ограничивается памятью', () => {
    const r = autoContextSize({ trainCtx: 131072, kvBytesPerToken: kv, modelBytes, ramGb: 8 });
    expect(r.ctx).toBe(32768);
    expect(r.limitedBy).toBe('ram');
  });

  it('потолок maxCtx соблюдается', () => {
    const r = autoContextSize({ trainCtx: 32768, kvBytesPerToken: kv, modelBytes, ramGb: 16, maxCtx: 8192 });
    expect(r.ctx).toBe(8192);
    expect(r.limitedBy).toBe('max');
  });

  it('без метаданных — 8192 по умолчанию', () => {
    const r = autoContextSize({ kvBytesPerToken: kv, modelBytes, ramGb: 16 });
    expect(r.trainCtx).toBe(DEFAULT_TRAIN_CTX);
    expect(r.ctx).toBe(8192);
    expect(r.limitedBy).toBe('train');
  });

  it('большая модель на 8 ГБ — не влезает даже минимум', () => {
    const r = autoContextSize({ modelBytes: 4.4 * 1024 ** 3, ramGb: 8 });
    expect(r.kvPerToken).toBe(262144);
    expect(r.limitedBy).toBe('min');
    expect(r.ctx).toBe(2048);
  });

  it('оценка KV по размеру файла — в разумных пределах', () => {
    expect(estimateKvBytesPerToken(639446688)).toBe(106574);
    expect(estimateKvBytesPerToken(4.4 * 1024 ** 3)).toBe(262144);
    expect(estimateKvBytesPerToken(1024)).toBe(32768);
    expect(estimateKvBytesPerToken(0)).toBe(65536);
  });
});

describe('служебные функции окна', () => {
  it('резерв под ответ и бюджет запроса', () => {
    expect(contextReserve(8192)).toBe(1638);
    expect(promptBudget(8192)).toBe(6554);
    expect(contextReserve(2048)).toBe(512);
    expect(promptBudget(2048)).toBe(1536);
    expect(contextReserve(32768)).toBe(4096);
    expect(promptBudget(32768)).toBe(28672);
  });

  it('подпись окна', () => {
    expect(formatCtx(8192)).toBe('8K');
    expect(formatCtx(3072)).toBe('3K');
    expect(formatCtx(16384)).toBe('16K');
    expect(formatCtx(0)).toBe('—');
  });

  it('ошибка движка про контекст переводится на понятный язык', () => {
    const raw =
      'движок ответил 400 {"error":{"code":400,"message":"request (29088 tokens) exceeds the available context size (8192 tokens), try increasing it","type":"exceed_context_size_error","n_prompt_tokens":29088,"n_ctx":8192}}';
    const msg = explainContextError(raw);
    expect(msg).not.toBeNull();
    expect(msg).toContain('29088');
    expect(msg).toContain('8192');
    expect(msg).toContain('Локальные модели');
    expect(explainContextError('движок ответил 500 internal server error')).toBeNull();
    const typed = explainContextError('{"type":"exceed_context_size_error","n_prompt_tokens":12000,"n_ctx":8192}');
    expect(typed).toContain('12000');
    expect(typed).toContain('8192');
  });
});

describe('pickLocalWindow: окно для агента', () => {
  const models = [{ file: 'google_gemma-3-1b-it-Q4_K_M.gguf', ctxTrain: 32768, ctxAuto: 32768 }];

  it('движок поднят — берём его фактическое окно, даже если оно меньше выбранного', () => {
    expect(pickLocalWindow({ servingCtx: 32768, prefCtx: 65536, model: 'local/google_gemma-3-1b-it-Q4_K_M.gguf', models })).toBe(32768);
  });

  it('движок ещё грузится: не подставляем 8K, а берём выбор человека (не выше обученного окна)', () => {
    expect(pickLocalWindow({ servingCtx: 0, prefCtx: 65536, model: 'local/google_gemma-3-1b-it-Q4_K_M.gguf', models })).toBe(32768);
    expect(pickLocalWindow({ prefCtx: 16384, model: 'local/google_gemma-3-1b-it-Q4_K_M.gguf', models })).toBe(16384);
    expect(pickLocalWindow({ prefCtx: 8192, model: 'local/google_gemma-3-1b-it-Q4_K_M.gguf' })).toBe(8192);
  });

  it('выбор «авто» — берём окно, которое подобралось бы модели', () => {
    expect(pickLocalWindow({ prefCtx: 'auto', model: 'local/google_gemma-3-1b-it-Q4_K_M.gguf', models })).toBe(32768);
    expect(pickLocalWindow({ model: 'google_gemma-3-1b-it-Q4_K_M.gguf', models })).toBe(32768);
  });

  it('ничего не известно — 0: агент не сжимает историю наугад под 8K', () => {
    expect(pickLocalWindow({})).toBe(0);
    expect(pickLocalWindow({ model: 'local/незнакомая.gguf', models })).toBe(0);
    expect(pickLocalWindow({ servingCtx: 100, prefCtx: 'auto' })).toBe(0);
  });
});

describe('clampManualCtx: ручное окно не выше обученного', () => {
  it('режет 64K до 32K у Gemma 3 1B и не трогает допустимое окно', () => {
    expect(clampManualCtx(65536, 32768)).toBe(32768);
    expect(clampManualCtx(16384, 32768)).toBe(16384);
    expect(clampManualCtx(4096, 32768)).toBe(4096);
  });

  it('без метаданных модели и выше потолка', () => {
    expect(clampManualCtx(65536, undefined)).toBe(65536);
    expect(clampManualCtx(262144, 131072)).toBe(131072);
    expect(clampManualCtx(262144, undefined)).toBe(131072);
    expect(clampManualCtx(100, 32768)).toBe(512);
  });
});

