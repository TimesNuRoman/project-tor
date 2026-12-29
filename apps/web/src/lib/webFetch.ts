/** Достаёт HTML страницы: сначала напрямую, потом через прокси-ридер. */
export interface PageData {
  url: string;
  title: string;
  html: string;
  /** Текст страницы — для модели. */
  text: string;
  source: 'direct' | 'proxy' | 'text';
}

function absoluteUrl(url: string): string {
  if (!/^https?:\/\//i.test(url)) return 'https://' + url;
  return url;
}

/** Чистый текст из HTML — грубая очистка без DOM. */
export function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function titleOf(html: string): string {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? m[1].trim().slice(0, 120) : '';
}

/** Пробует несколько способов достать страницу. */
export async function fetchPage(url: string): Promise<PageData> {
  const target = absoluteUrl(url.trim());

  // 1. напрямую — сработает для сайтов с разрешённым CORS
  try {
    const res = await fetch(target, { mode: 'cors' });
    if (res.ok) {
      const html = await res.text();
      return { url: target, title: titleOf(html), html, text: htmlToText(html), source: 'direct' };
    }
  } catch {
    /* CORS или сеть — пробуем прокси */
  }

  // 2. ридер-прокси: отдаёт готовый HTML
  try {
    const res = await fetch('https://r.jina.ai/' + target, {
      headers: { 'x-respond-with': 'html' }
    });
    if (res.ok) {
      const html = await res.text();
      if (html.trim().startsWith('<')) {
        return { url: target, title: titleOf(html), html, text: htmlToText(html), source: 'proxy' };
      }
    }
  } catch {
    /* нет сети */
  }

  // 3. тот же прокси, но текстом
  try {
    const res = await fetch('https://r.jina.ai/' + target);
    if (res.ok) {
      const text = (await res.text()).slice(0, 60000);
      const title = text.match(/Title:\s*(.+)/)?.[1]?.trim() ?? '';
      const html = '<html><body><pre>' + text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] as string)) + '</pre></body></html>';
      return { url: target, title, html, text, source: 'text' };
    }
  } catch {
    /* ничего не сработало */
  }

  throw new Error('Не удалось загрузить страницу: ' + target);
}

/**
 * Снимок области SVG-холста в PNG (data URL).
 * Работает в браузере: SVG сериализуется, растеризуется через canvas.
 */
export async function captureSvgArea(
  svg: SVGSVGElement | null,
  area: { x: number; y: number; w: number; h: number },
  outWidth = 1100
): Promise<string | null> {
  if (!svg) return null;
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const scale = outWidth / Math.max(1, area.w);
  const outHeight = Math.max(1, Math.round(area.h * scale));
  clone.setAttribute('width', String(outWidth));
  clone.setAttribute('height', String(outHeight));
  clone.setAttribute('viewBox', area.x + ' ' + area.y + ' ' + area.w + ' ' + area.h);
  // убираем бесконечную сетку-фон, она съедает размер
  const html = new XMLSerializer().serializeToString(clone);
  const url =
    'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(html);
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('не удалось отрисовать SVG'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = outWidth;
    canvas.height = outHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outWidth, outHeight);
    ctx.drawImage(img, 0, 0, outWidth, outHeight);
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}
