/**
 * Контекстное окно локальной модели: читаем метаданные GGUF и подбираем окно
 * под обученный контекст модели, её размер и оперативную память компьютера.
 */

/** Сигнатура GGUF ('GGUF' в little-endian). */
export const GGUF_MAGIC = 0x46554747;

/** Шаги окна, между которыми выбираем (токены). */
export const CONTEXT_STEPS = [2048, 3072, 4096, 6144, 8192, 12288, 16384, 24576, 32768, 49152, 65536, 98304, 131072];
export const CONTEXT_MIN = 2048;
export const CONTEXT_MAX = 131072;
/** Если метаданные не прочитались — считаем, что модель умеет 8192. */
export const DEFAULT_TRAIN_CTX = 8192;
/** Какую долю оперативной памяти можно отдать под KV-кэш. */
export const RAM_SHARE = 0.6;
/** Запас памяти на систему и пиковые буферы, байт. */
export const RAM_RESERVE_BYTES = 256 * 1024 * 1024;
/** Веса модели в памяти занимают чуть больше размера файла. */
export const WEIGHT_FACTOR = 1.05;

/** Что удалось прочитать из заголовка GGUF. */
export interface GgufMeta {
  version?: number;
  /** Архитектура: qwen3, llama, gemma3 … */
  arch?: string;
  name?: string;
  /** Обученное окно модели, токенов (n_ctx_train). */
  contextLength?: number;
  /** Число слоёв. */
  blockCount?: number;
  /** Число голов внимания. */
  headCount?: number;
  /** Число голов KV (GQA); может быть не задано — тогда как headCount. */
  headCountKv?: number;
  embeddingLength?: number;
  keyLength?: number;
  valueLength?: number;
}

class Reader {
  private view: DataView;
  private dec = new TextDecoder();
  pos = 0;
  constructor(private buf: Uint8Array) {
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  private need(n: number): void {
    if (n < 0 || this.pos + n > this.buf.byteLength) throw new RangeError('gguf: конец буфера');
  }
  u32(): number {
    this.need(4);
    const v = this.view.getUint32(this.pos, true);
    this.pos += 4;
    return v;
  }
  u64(): number {
    this.need(8);
    const v = this.view.getBigUint64(this.pos, true);
    this.pos += 8;
    if (v > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('gguf: число слишком большое');
    return Number(v);
  }
  skip(n: number): void {
    this.need(n);
    this.pos += n;
  }
  str(): string {
    const len = this.u64();
    this.need(len);
    const s = this.dec.decode(this.buf.subarray(this.pos, this.pos + len));
    this.pos += len;
    return s;
  }
  /** Размер значения фиксированного типа (0 — строка/массив, их пропускаем отдельно). */
  private fixedSize(type: number): number {
    switch (type) {
      case 0:
      case 1:
      case 7:
        return 1;
      case 2:
      case 3:
        return 2;
      case 4:
      case 5:
      case 6:
        return 4;
      case 10:
      case 11:
      case 12:
        return 8;
      default:
        return 0;
    }
  }
  /** Читает скаляр, строку или пропускает массив; возвращает число/строку для интересующих ключей. */
  value(type: number): number | string | undefined {
    const size = this.fixedSize(type);
    if (size) {
      this.need(size);
      let out: number | undefined;
      if (type === 0) out = this.buf[this.pos];
      else if (type === 1) out = this.view.getInt8(this.pos);
      else if (type === 2) out = this.view.getUint16(this.pos, true);
      else if (type === 3) out = this.view.getInt16(this.pos, true);
      else if (type === 4) out = this.view.getUint32(this.pos, true);
      else if (type === 5) out = this.view.getInt32(this.pos, true);
      else if (type === 6) out = this.view.getFloat32(this.pos, true);
      else if (type === 7) out = this.buf[this.pos] ? 1 : 0;
      else if (type === 10) out = this.u64At();
      else if (type === 11) out = Number(this.view.getBigInt64(this.pos, true));
      else if (type === 12) out = this.view.getFloat64(this.pos, true);
      this.pos += size;
      return out;
    }
    if (type === 8) return this.str();
    if (type === 9) {
      this.skipArray();
      return undefined;
    }
    throw new RangeError('gguf: неизвестный тип значения ' + type);
  }
  private u64At(): number {
    const v = this.view.getBigUint64(this.pos, true);
    return v > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(v);
  }
  /** Пропускает массив целиком (строки и вложенные массивы — поэлементно). */
  skipArray(): void {
    const type = this.u32();
    const count = this.u64();
    const size = this.fixedSize(type);
    if (size) {
      this.need(size * count);
      this.pos += size * count;
      return;
    }
    if (type === 8) {
      for (let i = 0; i < count; i++) {
        const len = this.u64();
        this.need(len);
        this.pos += len;
      }
      return;
    }
    for (let i = 0; i < count; i++) this.value(type);
  }
}

/** Читает число из ключа метаданных. */
function applyNumber(meta: GgufMeta, key: string, value: number | string | undefined): boolean {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return false;
  if (key.endsWith('.context_length')) {
    meta.contextLength = Math.round(value);
    return true;
  }
  if (key.endsWith('.block_count')) {
    meta.blockCount = Math.round(value);
    return true;
  }
  if (key.endsWith('.embedding_length')) {
    meta.embeddingLength = Math.round(value);
    return true;
  }
  if (key.endsWith('.attention.head_count')) {
    meta.headCount = Math.round(value);
    return true;
  }
  if (key.endsWith('.attention.head_count_kv')) {
    meta.headCountKv = Math.round(value);
    return true;
  }
  if (key.endsWith('.attention.key_length')) {
    meta.keyLength = Math.round(value);
    return true;
  }
  if (key.endsWith('.attention.value_length')) {
    meta.valueLength = Math.round(value);
    return true;
  }
  return false;
}

/**
 * Разбирает заголовок GGUF. Буфер может быть обрезан — тогда вернёт то, что успел
 * прочитать до конца буфера (null — если это не GGUF или полей не нашлось).
 */
export function parseGgufMeta(buf: Uint8Array): GgufMeta | null {
  const meta: GgufMeta = {};
  let useful = false;
  let r: Reader;
  let kvCount = 0;
  try {
    r = new Reader(buf);
    if (r.u32() !== GGUF_MAGIC) return null;
    meta.version = r.u32();
    r.u64();
    kvCount = r.u64();
  } catch {
    return null;
  }
  for (let i = 0; i < kvCount; i++) {
    try {
      const key = r.str();
      const type = r.u32();
      const value = r.value(type);
      if (key === 'general.architecture' && typeof value === 'string') {
        meta.arch = value;
        useful = true;
      } else if (key === 'general.name' && typeof value === 'string') {
        meta.name = value;
      } else if (applyNumber(meta, key, value)) {
        useful = true;
      }
      // когда всё главное уже известно — дальше словарь токенов не читаем
      if (
        meta.arch &&
        meta.contextLength &&
        meta.blockCount &&
        meta.headCount &&
        meta.headCountKv &&
        meta.embeddingLength &&
        (meta.keyLength || meta.valueLength)
      ) {
        break;
      }
    } catch {
      break;
    }
  }
  return useful ? meta : null;
}

/** Сколько байт KV-кэша (f16) занимает один токен контекста. 0 — если метаданных не хватает. */
export function kvBytesPerToken(meta: GgufMeta): number {
  const layers = meta.blockCount ?? 0;
  const kvHeads = meta.headCountKv ?? meta.headCount ?? 0;
  const headDim = meta.keyLength || (meta.embeddingLength && meta.headCount ? Math.round(meta.embeddingLength / meta.headCount) : 0);
  const vDim = meta.valueLength || headDim;
  if (!layers || !kvHeads || !headDim) return 0;
  return layers * kvHeads * (headDim + vDim) * 2;
}

/** Грубая оценка KV-кэша на токен, если заголовок GGUF не прочитался: по размеру файла. */
export function estimateKvBytesPerToken(modelBytes: number): number {
  if (!modelBytes || modelBytes <= 0) return 65536;
  return Math.min(262144, Math.max(32768, Math.round(modelBytes / 6000)));
}

export interface AutoContextInput {
  /** Обученное окно модели (n_ctx_train), токенов. */
  trainCtx?: number;
  /** Память на токен KV-кэша (байт); 0/undefined — оценим по size модели. */
  kvBytesPerToken?: number;
  /** Размер файла модели, байт. */
  modelBytes?: number;
  /** Оперативная память компьютера, ГБ. */
  ramGb?: number;
  minCtx?: number;
  maxCtx?: number;
}

export interface AutoContextResult {
  /** Итоговое окно, токенов — его и отдаём движку (-c). */
  ctx: number;
  trainCtx: number;
  /** Память на один токен KV-кэша. */
  kvPerToken: number;
  /** Сколько памяти займёт KV-кэш при этом окне. */
  kvBytes: number;
  /** Сколько памяти отдали под KV-кэш. */
  budgetBytes: number;
  /** Что ограничило окно: обучение модели, память, потолок или минимум. */
  limitedBy: 'train' | 'ram' | 'max' | 'min';
}

/**
 * Подбирает размер контекстного окна: берём обученное окно модели, но не больше,
 * чем позволяет память (вес модели + KV-кэш) и потолок. Ответ округляем вниз до шага.
 */
export function autoContextSize(input: AutoContextInput = {}): AutoContextResult {
  const minCtx = Math.max(256, input.minCtx ?? CONTEXT_MIN);
  const maxCtx = Math.max(minCtx, input.maxCtx ?? CONTEXT_MAX);
  const trainCtx = Math.max(512, Math.round(input.trainCtx && input.trainCtx >= 512 ? input.trainCtx : DEFAULT_TRAIN_CTX));
  const kvPerToken = Math.round(
    input.kvBytesPerToken && input.kvBytesPerToken > 0 ? input.kvBytesPerToken : estimateKvBytesPerToken(input.modelBytes ?? 0)
  );
  const ramGb = input.ramGb && input.ramGb > 0 ? input.ramGb : 8;
  const ramBytes = ramGb * 1024 ** 3;
  const budgetBytes = Math.max(0, Math.floor(ramBytes * RAM_SHARE - (input.modelBytes ?? 0) * WEIGHT_FACTOR - RAM_RESERVE_BYTES));
  const maxByRam = Math.floor(budgetBytes / kvPerToken);
  const cap = Math.min(trainCtx, maxCtx, Math.max(minCtx, maxByRam));
  let ctx = minCtx;
  for (const step of CONTEXT_STEPS) {
    if (step <= cap && step > ctx) ctx = step;
  }
  if (cap < minCtx) ctx = minCtx;
  let limitedBy: AutoContextResult['limitedBy'] = 'train';
  if (maxByRam < minCtx) limitedBy = 'min';
  else if (maxByRam <= Math.min(trainCtx, maxCtx)) limitedBy = 'ram';
  else if (trainCtx <= maxCtx) limitedBy = 'train';
  else limitedBy = 'max';
  return { ctx, trainCtx, kvPerToken, kvBytes: ctx * kvPerToken, budgetBytes, limitedBy };
}

/** Сколько токенов оставляем под ответ модели. */
export function contextReserve(ctx: number): number {
  return Math.min(4096, Math.max(512, Math.round(ctx * 0.2)));
}

/** Сколько токенов можно отдать под запрос (система + инструменты + история). */
export function promptBudget(ctx: number): number {
  return Math.max(256, ctx - contextReserve(ctx));
}

/** Короткая подпись окна: 8192 → «8K». */
export function formatCtx(n: number): string {
  if (!n || n <= 0) return '—';
  if (n < 1024) return String(Math.round(n));
  const k = n / 1024;
  return (Number.isInteger(k) ? String(k) : String(Math.round(k * 10) / 10)) + 'K';
}

/**
 * Понятный текст для ошибки движка «запрос не помещается в контекст».
 * null — если ошибка не про контекст.
 */
export function explainContextError(raw: string): string | null {
  if (!/exceed_context_size_error|exceeds the available context size|exceed_context|context size/i.test(raw)) return null;
  let prompt = 0;
  let ctx = 0;
  const pair = raw.match(/request \((\d+)\s*tokens?\) exceeds the available context size \((\d+)\s*tokens?\)/i);
  if (pair) {
    prompt = Number(pair[1]);
    ctx = Number(pair[2]);
  }
  if (!prompt) {
    const p = raw.match(/n_prompt_tokens["']?\s*[:=]\s*(\d+)/);
    if (p) prompt = Number(p[1]);
  }
  if (!ctx) {
    const c = raw.match(/n_ctx["']?\s*[:=]\s*(\d+)/);
    if (c) ctx = Number(c[1]);
  }
  const tail = ' Project Tor сжимает историю сам; если повторяется — выбери окно побольше в «Локальные модели».';
  return prompt && ctx
    ? 'Запрос (' + prompt + ' токенов) не помещается в контекст модели (' + ctx + ' токенов).' + tail
    : 'Запрос не помещается в контекстное окно модели.' + tail;
}

/** Модель, установленная на диске: файл и окна для подсказки агенту. */
export interface LocalWindowModel {
  file: string;
  ctxTrain?: number;
  ctxAuto?: number;
}

/** Что известно про окно локальной модели в данный момент. */
export interface LocalWindowInput {
  /** Окно, с которым реально поднят движок (из /api/local/status → serving.ctx). */
  servingCtx?: number;
  /** Выбор человека: число токенов или 'auto'. */
  prefCtx?: number | 'auto';
  /** Модель, которую выбрал агент ('local/файл.gguf' или просто файл). */
  model?: string;
  /** Установленные модели с их обученным и автоматическим окном. */
  models?: LocalWindowModel[];
}

/**
 * Окно для упаковки контекста агентом.
 * 1) движок уже поднят — берём его фактическое окно;
 * 2) движок ещё грузится / не запущен — не выдумываем 8K: берём выбор человека
 *    (не больше обученного окна модели), а без него — окно, которое подобралось бы модели;
 * 3) ничего не известно — 0 (не сжимаем наугад, пусть запрос идёт как есть).
 */
export function pickLocalWindow(input: LocalWindowInput = {}): number {
  const sc = input.servingCtx;
  if (typeof sc === 'number' && Number.isFinite(sc) && sc >= 512) return Math.round(sc);
  const file = String(input.model ?? '').replace(/^local\//, '');
  const row = input.models?.find((m) => m.file === file);
  const train = row?.ctxTrain && row.ctxTrain >= 512 ? Math.round(row.ctxTrain) : 0;
  const pref =
    typeof input.prefCtx === 'number' && Number.isFinite(input.prefCtx) && input.prefCtx >= 512
      ? Math.min(CONTEXT_MAX, Math.round(input.prefCtx))
      : 0;
  if (pref) return train ? Math.min(pref, train) : pref;
  if (row?.ctxAuto && row.ctxAuto >= 512) return Math.min(CONTEXT_MAX, Math.round(row.ctxAuto));
  return 0;
}

/**
 * Ручное окно: движок всё равно урежет его до обученного окна модели,
 * поэтому режем сразу — и план раскладки по видеопамяти считаем под реальное окно.
 */
export function clampManualCtx(manual: number, trainCtx?: number): number {
  const want = Math.min(CONTEXT_MAX, Math.max(512, Math.round(manual)));
  if (typeof trainCtx === 'number' && Number.isFinite(trainCtx) && trainCtx >= 512) {
    return Math.min(want, Math.round(trainCtx));
  }
  return want;
}

