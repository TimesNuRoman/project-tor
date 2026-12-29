import { exportSvg, isCodeSheet, type Document } from '@panel/core';

/**
 * Миниатюра макета: SVG из ядра → canvas → маленький JPEG data URL.
 * Нужна для превью проектов в списке; если SVG не отрисовался — null.
 */
export async function makeThumb(doc: Document): Promise<string | null> {
  try {
    if (!doc.nodes?.length && !isCodeSheet(doc)) return null;
    const svg = exportSvg(doc);
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('svg не отрисовался'));
      img.src = url;
    });
    URL.revokeObjectURL(url);
    const W = 200;
    const H = 150;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#f1f1f4';
    ctx.fillRect(0, 0, W, H);
    const sw = doc.size?.w || 1200;
    const sh = doc.size?.h || 800;
    const k = Math.min(W / sw, H / sh);
    ctx.drawImage(img, (W - sw * k) / 2, (H - sh * k) / 2, sw * k, sh * k);
    return canvas.toDataURL('image/jpeg', 0.72);
  } catch {
    return null;
  }
}
