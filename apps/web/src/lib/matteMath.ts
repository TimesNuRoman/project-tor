/**
 * Геометрия маски нейросети: RGBA-пиксели → вход 1024×1024 (RGB, 0…1)
 * и маска 1024×1024 → размер исходной картинки. Общая для браузерного
 * воркера (onnxruntime-web) и серверного пути (onnxruntime-node),
 * чтобы оба движка давали одинаковый результат.
 */
export const MATTE_SIZE = 1024;

export function resizeBilinearRgb(
  pixels: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  out: Float32Array
): void {
  const S = MATTE_SIZE;
  const S2 = S * S;
  for (let y = 0; y < S; y++) {
    const sy = ((y + 0.5) * h) / S - 0.5;
    const y0 = Math.max(0, Math.min(h - 1, Math.floor(sy)));
    const y1 = Math.max(0, Math.min(h - 1, y0 + 1));
    const fy = Math.max(0, Math.min(1, sy - y0));
    for (let x = 0; x < S; x++) {
      const sx = ((x + 0.5) * w) / S - 0.5;
      const x0 = Math.max(0, Math.min(w - 1, Math.floor(sx)));
      const x1 = Math.max(0, Math.min(w - 1, x0 + 1));
      const fx = Math.max(0, Math.min(1, sx - x0));
      const i00 = (y0 * w + x0) * 4;
      const i10 = (y0 * w + x1) * 4;
      const i01 = (y1 * w + x0) * 4;
      const i11 = (y1 * w + x1) * 4;
      const o = y * S + x;
      for (let c = 0; c < 3; c++) {
        const a = pixels[i00 + c] * (1 - fx) + pixels[i10 + c] * fx;
        const b = pixels[i01 + c] * (1 - fx) + pixels[i11 + c] * fx;
        out[c * S2 + o] = (a * (1 - fy) + b * fy) / 255;
      }
    }
  }
}

export function resizeMask(src: Float32Array, w: number, h: number): Float32Array {
  const S = MATTE_SIZE;
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const sy = ((y + 0.5) * S) / h - 0.5;
    const y0 = Math.max(0, Math.min(S - 1, Math.floor(sy)));
    const y1 = Math.max(0, Math.min(S - 1, y0 + 1));
    const fy = Math.max(0, Math.min(1, sy - y0));
    for (let x = 0; x < w; x++) {
      const sx = ((x + 0.5) * S) / w - 0.5;
      const x0 = Math.max(0, Math.min(S - 1, Math.floor(sx)));
      const x1 = Math.max(0, Math.min(S - 1, x0 + 1));
      const fx = Math.max(0, Math.min(1, sx - x0));
      const a = src[y0 * S + x0] * (1 - fx) + src[y0 * S + x1] * fx;
      const b = src[y1 * S + x0] * (1 - fx) + src[y1 * S + x1] * fx;
      const v = a * (1 - fy) + b * fy;
      out[y * w + x] = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
    }
  }
  return out;
}
