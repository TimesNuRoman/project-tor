/** Считает натуральный размер картинки и вписывает её в рамку, сохраняя пропорции. */
export async function fitImage(
  src: string,
  max = 520
): Promise<{ w: number; h: number }> {
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('image load failed'));
      img.src = src;
    });
    const nw = img.naturalWidth || 0;
    const nh = img.naturalHeight || 0;
    if (!nw || !nh) return { w: 320, h: 220 };
    const ratio = nw / nh;
    let w = nw;
    let h = nh;
    if (w > max || h > max) {
      if (w >= h) {
        w = max;
        h = Math.round(max / ratio);
      } else {
        h = max;
        w = Math.round(max * ratio);
      }
    }
    return { w: Math.round(w), h: Math.round(h) };
  } catch {
    return { w: 320, h: 220 };
  }
}

/** Читает выбранный файл как data URL. */
export function readFileAsDataURL(file: File): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result));
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(file);
  });
}

/** Ужимает картинку до maxSide по большей стороне; возвращает data URL (PNG для прозрачных, иначе JPEG). */
export async function shrinkImage(src: string, maxSide: number, quality = 0.86): Promise<string> {
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('image load failed'));
      img.src = src;
    });
    const w0 = img.naturalWidth || 0;
    const h0 = img.naturalHeight || 0;
    if (!w0 || !h0) return src;
    const k = Math.min(1, maxSide / Math.max(w0, h0));
    if (k >= 1 && src.length < 400000) return src;
    const w = Math.max(1, Math.round(w0 * k));
    const h = Math.max(1, Math.round(h0 * k));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return src;
    const png = /^data:image\/(png|webp|gif);/i.test(src);
    ctx.drawImage(img, 0, 0, w, h);
    const out = png ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', quality);
    return out.length < src.length ? out : src;
  } catch {
    return src;
  }
}
