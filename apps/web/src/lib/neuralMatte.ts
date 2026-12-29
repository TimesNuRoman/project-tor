/**
 * Клиент нейросетевого вырезания фона: воркер + статус для плашки прогресса.
 * Модель ORMBG (квантизованная) грузится один раз и живёт в кэше браузера.
 */
import { create } from 'zustand';
import type { PixelImage } from '@panel/core';
import { getServerUrl, getToken } from './api';
import { MATTE_SIZE, resizeBilinearRgb, resizeMask } from './matteMath';

export type MatteStage = 'idle' | 'download' | 'load' | 'run';

export interface MatteStatus {
  active: boolean;
  stage: MatteStage;
  loaded: number;
  total: number;
  message: string;
}

export const useMatteStatus = create<MatteStatus>(() => ({
  active: false,
  stage: 'idle',
  loaded: 0,
  total: 0,
  message: ''
}));

interface Pending {
  resolve: (alpha: Float32Array | null) => void;
}

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, Pending>();
let modelReady = false;
let failed = false;
let busy = false;
const queue: Array<() => void> = [];

function setStatus(patch: Partial<MatteStatus>) {
  useMatteStatus.setState(patch);
}

function pump() {
  if (busy) return;
  const next = queue.shift();
  if (!next) {
    if (pending.size === 0) setStatus({ active: false, stage: 'idle', loaded: 0, total: 0, message: '' });
    return;
  }
  busy = true;
  next();
}

function finish(id: number, alpha: Float32Array | null) {
  const p = pending.get(id);
  pending.delete(id);
  busy = false;
  if (p) p.resolve(alpha);
  pump();
}

function dropWorker() {
  if (worker) {
    try {
      worker.terminate();
    } catch {
      /* пусто */
    }
  }
  worker = null;
}

function getWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL('./bgWorker.ts', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
  worker.onmessage = (e: MessageEvent) => {
    const m = e.data as {
      id?: number;
      type?: string;
      stage?: MatteStage;
      loaded?: number;
      total?: number;
      alpha?: ArrayBuffer;
      message?: string;
    };
    if (!m || typeof m.id !== 'number') return;
    if (m.type === 'progress') {
      if (m.stage === 'download') {
        setStatus({ active: true, stage: 'download', loaded: m.loaded ?? 0, total: m.total ?? 0, message: '' });
      } else if (m.stage === 'load') {
        setStatus({ active: true, stage: 'load', message: '' });
      } else if (m.stage === 'run') {
        setStatus({ active: true, stage: 'run', message: '' });
      }
      return;
    }
    if (m.type === 'result' && m.alpha) {
      modelReady = true;
      finish(m.id, new Float32Array(m.alpha));
      return;
    }
    if (m.type === 'error') {
      const text = m.message || 'ошибка модели';
      failed = !modelReady;
      setStatus({ active: false, stage: 'idle', message: text });
      finish(m.id, null);
    }
  };
  worker.onerror = () => {
    failed = true;
    dropWorker();
    const ids = [...pending.keys()];
    for (const id of ids) finish(id, null);
    setStatus({ active: false, stage: 'idle', loaded: 0, total: 0, message: 'воркер недоступен' });
  };
  return worker;
}

/** Модель уже загружалась в этой вкладке (можно не ждать скачивания). */
export function matteModelReady(): boolean {
  return modelReady;
}


interface MatteServerState {
  ok?: boolean;
  available?: boolean;
  model?: string;
  received?: number;
  total?: number;
}

function authHeaders(): Record<string, string> {
  const token = getToken();
  return token ? { authorization: 'Bearer ' + token } : {};
}

async function matteServerState(base: string): Promise<MatteServerState | null> {
  try {
    const r = await fetch(base + '/api/matte/status', { headers: authHeaders() });
    if (!r.ok) return null;
    // Статический хостинг отвечает на /api/* страницей index.html — это не сервер.
    if (!(r.headers.get('content-type') ?? '').includes('application/json')) return null;
    return (await r.json()) as MatteServerState;
  } catch {
    return null;
  }
}

/**
 * Вырезание фона на личном сервере (onnxruntime-node): картинка ужимается до
 * 1024×1024, сервер отдаёт маску 1024×1024, клиент растягивает её обратно.
 * null — сервер недоступен или без движка, тогда работает воркер в браузере.
 */
async function serverMatte(pixels: PixelImage): Promise<Float32Array | null> {
  const base = getServerUrl();
  if (!base) return null;
  const st = await matteServerState(base);
  if (!st || st.ok !== true || st.available === false) return null;
  const S = MATTE_SIZE;
  const S2 = S * S;
  const scaled = new Float32Array(3 * S2);
  resizeBilinearRgb(pixels.data, pixels.width, pixels.height, scaled);
  const rgb = new Uint8Array(3 * S2);
  for (let i = 0; i < rgb.length; i++) {
    const v = Math.round(scaled[i] * 255);
    rgb[i] = v < 0 ? 0 : v > 255 ? 255 : v;
  }
  let poll: ReturnType<typeof setInterval> | null = null;
  if (st.model === 'ready') {
    setStatus({ active: true, stage: 'run', loaded: 0, total: 0, message: '' });
  } else {
    // Первый запуск: сервер скачивает модель в папку моделей — показываем прогресс.
    setStatus({
      active: true,
      stage: st.model === 'downloading' ? 'download' : 'run',
      loaded: st.received ?? 0,
      total: st.total ?? 0,
      message: ''
    });
    poll = setInterval(() => {
      void (async () => {
        const d = await matteServerState(base);
        if (!d || d.ok !== true) return;
        if (d.model === 'downloading') {
          setStatus({ active: true, stage: 'download', loaded: d.received ?? 0, total: d.total ?? 0, message: '' });
        } else {
          setStatus({ active: true, stage: 'run', loaded: 0, total: 0, message: '' });
        }
      })();
    }, 700);
  }
  try {
    const res = await fetch(base + '/api/matte', {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream', ...authHeaders() },
      body: rgb
    });
    if (!res.ok) return null;
    if (!(res.headers.get('content-type') ?? '').includes('octet-stream')) return null;
    const buf = await res.arrayBuffer();
    if (buf.byteLength < S2 * 4) return null;
    return resizeMask(new Float32Array(buf, 0, S2), pixels.width, pixels.height);
  } catch {
    return null;
  } finally {
    if (poll !== null) clearInterval(poll);
  }
}

/**
 * Маска объекта нейросетью: Float32Array(width*height), 1 — объект, 0 — фон.
 * null — модель недоступна (нет воркера, не скачалась, упала) — вызывающий
 * код переключается на быстрый алгоритм по цветам.
 */
export function neuralMatte(pixels: PixelImage): Promise<Float32Array | null> {
  if (!(pixels.width > 0) || !(pixels.height > 0) || pixels.data.length < pixels.width * pixels.height * 4) {
    return Promise.resolve(null);
  }
  return new Promise<Float32Array | null>((resolve) => {
    queue.push(() => {
      const id = ++seq;
      pending.set(id, { resolve });
      void (async () => {
        // Сначала личный сервер: нативный onnxruntime-node на CPU быстрее WASM в браузере.
        const viaServer = await serverMatte(pixels);
        if (viaServer) {
          modelReady = true;
          finish(id, viaServer);
          return;
        }
        if (failed) {
          finish(id, null);
          return;
        }
        const w = getWorker();
        if (!w) {
          finish(id, null);
          return;
        }
        setStatus({ active: true, stage: modelReady ? 'run' : 'download', loaded: 0, total: 0, message: '' });
        const copy = new Uint8Array(pixels.data.length);
        copy.set(pixels.data);
        try {
          w.postMessage(
            { id, type: 'matte', width: pixels.width, height: pixels.height, pixels: copy.buffer },
            [copy.buffer]
          );
        } catch {
          failed = !modelReady;
          finish(id, null);
        }
      })();
    });
    pump();
  });
}
