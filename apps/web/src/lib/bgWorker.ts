/// <reference lib="webworker" />
/**
 * Веб-воркер вырезания фона нейросетью ORMBG (квантизованная, Apache-2.0).
 * Принимает RGBA-пиксели картинки, возвращает маску объекта (1 — объект, 0 — фон).
 * Модель грузится один раз за жизнь воркера: сначала локальная копия сайта,
 * затем запасной адрес на Hugging Face.
 */
import * as ort from 'onnxruntime-web/wasm';
import { MATTE_SIZE as SIZE, resizeBilinearRgb, resizeMask } from './matteMath';

const MODEL_SOURCES = [
  '/models/ormbg-q8.onnx',
  'https://huggingface.co/onnx-community/ormbg-ONNX/resolve/main/onnx/model_quantized.onnx'
];

ort.env.wasm.wasmPaths = '/ort/';
ort.env.wasm.numThreads = 1;
ort.env.logLevel = 'error';

type WorkMsg = { id: number; type: 'matte'; width: number; height: number; pixels: ArrayBuffer };

const ctx = self as unknown as {
  postMessage: (msg: unknown, transfer?: Transferable[]) => void;
  onmessage: ((e: MessageEvent<WorkMsg>) => void) | null;
};

let session: ort.InferenceSession | null = null;
let sessionPromise: Promise<ort.InferenceSession> | null = null;

function post(msg: unknown, transfer?: Transferable[]) {
  ctx.postMessage(msg, transfer ?? []);
}

async function fetchModel(id: number): Promise<ArrayBuffer> {
  let lastErr = '';
  for (const url of MODEL_SOURCES) {
    try {
      const res = await fetch(url);
      if (!res.ok) {
        lastErr = 'HTTP ' + res.status;
        continue;
      }
      const total = Number(res.headers.get('content-length')) || 0;
      if (!res.body) return await res.arrayBuffer();
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let loaded = 0;
      let last = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          loaded += value.length;
          if (loaded - last >= 262144 || (total > 0 && loaded >= total)) {
            last = loaded;
            post({ id, type: 'progress', stage: 'download', loaded, total, source: url });
          }
        }
      }
      const out = new Uint8Array(loaded);
      let off = 0;
      for (const c of chunks) {
        out.set(c, off);
        off += c.length;
      }
      return out.buffer;
    } catch (e) {
      lastErr = String((e as { message?: unknown })?.message ?? e);
    }
  }
  throw new Error(lastErr || 'модель не загружена');
}

async function ensureSession(id: number): Promise<ort.InferenceSession> {
  if (session) return session;
  if (!sessionPromise) {
    sessionPromise = (async () => {
      const buf = await fetchModel(id);
      post({ id, type: 'progress', stage: 'load' });
      const s = await ort.InferenceSession.create(new Uint8Array(buf), {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all'
      });
      session = s;
      return s;
    })();
    sessionPromise.catch(() => {
      sessionPromise = null;
    });
  }
  return sessionPromise;
}

ctx.onmessage = async (e: MessageEvent<WorkMsg>) => {
  const msg = e.data;
  if (!msg || msg.type !== 'matte') return;
  const { id, width, height } = msg;
  try {
    const s = await ensureSession(id);
    const pixels = new Uint8Array(msg.pixels);
    post({ id, type: 'progress', stage: 'run' });
    const input = new Float32Array(3 * SIZE * SIZE);
    resizeBilinearRgb(pixels, width, height, input);
    const tensor = new ort.Tensor('float32', input, [1, 3, SIZE, SIZE]);
    const feeds: Record<string, ort.Tensor> = {};
    feeds[s.inputNames[0] || 'pixel_values'] = tensor;
    const res = await s.run(feeds);
    const out = res[s.outputNames[0] || 'alphas'];
    const raw = out.data as Float32Array;
    const alpha = resizeMask(raw, width, height);
    post({ id, type: 'result', width, height, alpha: alpha.buffer }, [alpha.buffer]);
  } catch (err) {
    post({ id, type: 'error', message: String((err as { message?: unknown })?.message ?? err).slice(0, 300) });
  }
};
