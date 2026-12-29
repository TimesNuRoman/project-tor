/**
 * Вырезание фона нейросетью ORMBG (onnxruntime-node, нативный CPU).
 * Клиент присылает RGB 1024×1024, сервер возвращает маску объекта
 * float32 1024×1024 (1 — объект, 0 — фон). Модель лежит в папке моделей
 * и при первом запуске скачивается один раз.
 */
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { download, modelsDir } from './localModel.js';

export const MATTE_SIZE = 1024;
export const MATTE_BYTES = MATTE_SIZE * MATTE_SIZE * 3;
const MODEL_FILE = 'ormbg-q8.onnx';
const MODEL_SOURCES = [
  process.env.PANEL_MATTE_MODEL_URL ?? '',
  'https://panel-editor.space.mcode.io/models/ormbg-q8.onnx',
  'https://huggingface.co/onnx-community/ormbg-ONNX/resolve/main/onnx/model_quantized.onnx'
].filter(Boolean);

interface OrtTensor {
  data: ArrayLike<number>;
  dims: readonly number[];
}
interface OrtSession {
  inputNames: readonly string[];
  outputNames: readonly string[];
  run(feeds: Record<string, unknown>): Promise<Record<string, OrtTensor>>;
}
interface OrtModule {
  Tensor: new (type: 'float32', data: Float32Array, dims: readonly number[]) => unknown;
  InferenceSession: { create(path: string, options?: unknown): Promise<OrtSession> };
}

let ortPromise: Promise<OrtModule | null> | null = null;
let ortLoaded = false;
let session: OrtSession | null = null;
let sessionPromise: Promise<OrtSession> | null = null;
let modelPromise: Promise<string> | null = null;
let downloading: { received: number; total: number } | null = null;
let chain: Promise<unknown> = Promise.resolve();

/** Путь к модели: своя (PANEL_MATTE_MODEL) или ormbg-q8.onnx в папке моделей. */
export function matteModelPath(): string {
  return process.env.PANEL_MATTE_MODEL || join(modelsDir(), MODEL_FILE);
}

export function matteModelInstalled(): boolean {
  try {
    const p = matteModelPath();
    return existsSync(p) && statSync(p).size > 1000000;
  } catch {
    return false;
  }
}

/** onnxruntime-node подключён? На статическом хостинге модуля нет — вернёт null. */
export function loadOrt(): Promise<OrtModule | null> {
  if (!ortPromise) {
    ortPromise = import('onnxruntime-node')
      .then((m) => {
        const mod = ((m as { default?: OrtModule }).default ?? m) as unknown as OrtModule;
        ortLoaded = true;
        return mod;
      })
      .catch(() => null);
  }
  return ortPromise;
}

export interface MatteState {
  ok: true;
  available: boolean;
  model: 'ready' | 'missing' | 'downloading';
  received: number;
  total: number;
}

/** Состояние серверного вырезания: движок и модель. */
export function matteState(): MatteState {
  return {
    ok: true,
    available: ortLoaded,
    model: downloading ? 'downloading' : matteModelInstalled() ? 'ready' : 'missing',
    received: downloading?.received ?? 0,
    total: downloading?.total ?? 0
  };
}

function ensureModel(): Promise<string> {
  if (matteModelInstalled()) return Promise.resolve(matteModelPath());
  if (!modelPromise) {
    modelPromise = (async () => {
      const target = matteModelPath();
      mkdirSync(dirname(target), { recursive: true });
      let last = '';
      for (const url of MODEL_SOURCES) {
        try {
          await download(url, target, (p) => {
            downloading = { received: p.received, total: p.total };
          });
          if (matteModelInstalled()) return target;
        } catch (e) {
          last = String((e as Error)?.message ?? e);
          // недокачанный .part остаётся — следующий источник продолжит с того же места
        }
      }
      throw new Error(last || 'не удалось скачать модель вырезания фона');
    })().finally(() => {
      modelPromise = null;
      downloading = null;
    });
  }
  return modelPromise;
}

/** Маска объекта по плоскому RGB 1024×1024 (R-план, G-план, B-план): Float32Array(1024*1024), 0…1. */
export async function runMatte(rgb: Uint8Array): Promise<Float32Array> {
  const ort = await loadOrt();
  if (!ort) throw new Error('onnxruntime-node недоступен: вырезание фона на сервере выключено');
  const S = MATTE_SIZE;
  const S2 = S * S;
  if (!rgb || rgb.length < MATTE_BYTES) throw new Error('нужен RGB-буфер 1024×1024');
  const modelPath = await ensureModel();
  if (!session) {
    if (!sessionPromise) {
      sessionPromise = ort.InferenceSession.create(modelPath, {
        executionProviders: ['cpu'],
        graphOptimizationLevel: 'all'
      })
        .then((s) => {
          session = s;
          return s;
        })
        .catch((e) => {
          sessionPromise = null;
          throw e;
        });
    }
    await sessionPromise;
  }
  const s = session as OrtSession;
  // Вход модели — плоский RGB: сначала все R, затем G, затем B (как в клиентском ресайзе).
  const input = new Float32Array(3 * S2);
  for (let i = 0; i < 3 * S2; i++) input[i] = rgb[i] / 255;
  const feeds: Record<string, unknown> = {};
  feeds[s.inputNames[0] || 'pixel_values'] = new ort.Tensor('float32', input, [1, 3, S, S]);
  // Один прогон за раз: сессия тяжёлая, параллельные запросы только мешают друг другу.
  const job = chain.then(() => s.run(feeds));
  chain = job.catch(() => undefined);
  const res = await job;
  const out = res[s.outputNames[0] || 'alphas'];
  const raw = out?.data;
  if (!raw || raw.length < S2) throw new Error('модель вернула пустую маску');
  const mask = new Float32Array(S2);
  for (let i = 0; i < S2; i++) {
    const v = Number(raw[i]);
    mask[i] = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
  }
  return mask;
}
