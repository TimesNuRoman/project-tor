/**
 * Плагин «Пост из Instagram → скилл»: разбор картинки поста по пикселям
 * и сборка скилла для похожих постов.
 */
import {
  analyzeInsta,
  buildInstaSkill,
  type Document,
  type InstaAnalysis,
  type InstaGrid,
  type InstaSkillOptions,
  type SceneNode,
  type Skill
} from '@panel/core';
import { analyzeReference } from './reference';
import { loadImageForPixels } from './imageLoad';
import { getServerUrl, getToken } from './api';

/** Палитра по всему изображению: квантуем цвета и усредняем по корзинам. */
function fullPalette(img: HTMLImageElement): InstaGrid['palette'] {
  const S = 120;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];
  ctx.drawImage(img, 0, 0, S, S);
  const data = ctx.getImageData(0, 0, S, S).data;
  const map = new Map<string, { r: number; g: number; b: number; count: number }>();
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const key = (r >> 4) + ',' + (g >> 4) + ',' + (b >> 4);
    const cur = map.get(key) ?? { r: 0, g: 0, b: 0, count: 0 };
    cur.r += r;
    cur.g += g;
    cur.b += b;
    cur.count++;
    map.set(key, cur);
  }
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return [...map.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 16)
    .map((c) => {
      const r = c.r / c.count;
      const g = c.g / c.count;
      const b = c.b / c.count;
      return {
        color: ('#' + toHex(r) + toHex(g) + toHex(b)).toUpperCase(),
        count: c.count,
        value: (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
      };
    });
}

/** Разбор картинки поста: сетка цветов → фон, акцент, текст, блоки, композиция. */
export async function analyzeInstaImage(src: string): Promise<{ analysis: InstaAnalysis; grid: InstaGrid }> {
  const loaded = await loadImageForPixels(src);
  const img = loaded.img;
  const cols = 24;
  const rows = 32;
  const ref = await analyzeReference(src, cols, rows);
  const palette = fullPalette(img);
  const grid: InstaGrid = {
    width: img.naturalWidth || img.width || 1080,
    height: img.naturalHeight || img.height || 1080,
    cols: ref.cols,
    rows: ref.rows,
    grid: ref.grid.map((row) => row.map((c) => ({ color: c.color, value: c.value, edge: c.edge }))),
    palette: palette.length ? palette : ref.palette.map((p) => ({ color: p.color, count: p.count, value: p.value }))
  };
  return { analysis: analyzeInsta(grid), grid };
}

/** Ссылка на пост Instagram: /p/, /reel/, /tv/ или instagr.am. */
export function isInstaPostLink(text: string): boolean {
  return /(?:instagram\.com|instagr\.am)\/(?:[A-Za-z0-9_.]+\/)?(?:p|reels?|tv)\/[A-Za-z0-9_-]{5,}/i.test(text ?? '');
}

export interface InstaPostLinkData {
  shortcode: string;
  image: string;
  author?: string;
  caption?: string;
}

async function fetchWithTimeout(url: string, ms: number, init: RequestInit = {}): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Сервер приложения (десктоп / localhost) тянет пост сам.
 * null — сервера рядом нет (статичный сайт) или он ответил не JSON: тогда
 * пост разбирается прямо в браузере.
 */
async function tryServerPost(link: string): Promise<InstaPostLinkData | null> {
  const base = getServerUrl().replace(/\/$/, '');
  const token = getToken();
  let res: Response;
  try {
    res = await fetchWithTimeout(base + '/api/insta/post?url=' + encodeURIComponent(link.trim()), 4500, {
      headers: token ? { authorization: 'Bearer ' + token } : undefined
    });
  } catch {
    return null;
  }
  const text = await res.text();
  let data: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) data = parsed as Record<string, unknown>;
  } catch {
    /* не JSON — например, index.html статичного сайта */
  }
  if (!data) return null;
  if (!res.ok || typeof data.error === 'string') {
    throw new Error(typeof data.error === 'string' && data.error ? data.error : 'сервер вернул ' + res.status);
  }
  const image = typeof data.image === 'string' ? data.image : '';
  if (!image) return null;
  return {
    shortcode: typeof data.shortcode === 'string' ? data.shortcode : '',
    image,
    author: typeof data.author === 'string' ? data.author : undefined,
    caption: typeof data.caption === 'string' ? data.caption : undefined
  };
}

export interface InstaLinkParts {
  type: 'p' | 'reel' | 'tv';
  shortcode: string;
}

/** Ссылка на пост → тип и короткий код (как в серверном insta.ts). */
export function parseInstaPostLink(text: string): InstaLinkParts | null {
  const m = String(text ?? '').match(
    /(?:instagram\.com|instagr\.am)\/(?:[A-Za-z0-9_.]+\/)?(p|reels?|tv)\/([A-Za-z0-9_-]{5,})/i
  );
  if (!m) return null;
  const kind = m[1].toLowerCase();
  return { type: kind.startsWith('reel') ? 'reel' : (kind as 'p' | 'tv'), shortcode: m[2] };
}

function decodeHtmlText(raw: string): string {
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_m, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(Number(d)))
    .trim();
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return await new Promise<string>((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result));
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(blob);
  });
}

async function imageDataUrl(url: string, ms = 20000): Promise<string | null> {
  try {
    const res = await fetchWithTimeout(url, ms);
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.type.startsWith('image/') || blob.size > 15 * 1024 * 1024) return null;
    return await blobToDataUrl(blob);
  } catch {
    return null;
  }
}

/** Картинка через images.weserv.nl: он идёт по редиректу Instagram и отдаёт CORS. */
function instaImageProxy(url: string): string {
  return 'https://images.weserv.nl/?url=' + encodeURIComponent(url.replace(/^https?:\/\//, ''));
}

interface InstaMeta {
  author?: string;
  caption?: string;
  thumbnail?: string;
}

/** Подпись и автор из oEmbed через публичные CORS-прокси (необязательно — картинка важнее). */
async function fetchInstaMeta(oembedUrl: string): Promise<InstaMeta> {
  const proxies = [
    'https://api.allorigins.win/raw?url=' + encodeURIComponent(oembedUrl),
    'https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(oembedUrl)
  ];
  for (const url of proxies) {
    try {
      const res = await fetchWithTimeout(url, 7000);
      if (!res.ok) continue;
      const json = JSON.parse(await res.text()) as Record<string, unknown>;
      const caption = typeof json.title === 'string' ? decodeHtmlText(json.title).slice(0, 2200) : '';
      const author = typeof json.author_name === 'string' ? json.author_name.replace(/^@+/, '').trim() : '';
      const thumbnail =
        typeof json.thumbnail_url === 'string' && /^https:\/\//i.test(json.thumbnail_url)
          ? json.thumbnail_url
          : undefined;
      if (caption || author || thumbnail) {
        return { author: author || undefined, caption: caption || undefined, thumbnail };
      }
    } catch {
      /* прокси не ответил — пробуем следующий */
    }
  }
  return {};
}

/**
 * Пост по ссылке прямо из браузера — для статичного сайта, где сервера рядом нет:
 * картинку отдаёт images.weserv.nl (обходит CORS и стену входа Instagram),
 * подпись и автора пробуем через публичные CORS-прокси oEmbed.
 */
export async function fetchInstaPostInBrowser(link: string): Promise<InstaPostLinkData> {
  const parts = parseInstaPostLink(link);
  if (!parts) {
    throw new Error(
      'Это не ссылка на пост Instagram. Нужен адрес вида https://www.instagram.com/p/<код>/ или /reel/<код>/.'
    );
  }
  const page = 'https://www.instagram.com/' + parts.type + '/' + parts.shortcode + '/';
  const oembed = 'https://www.instagram.com/api/v1/oembed/?url=' + encodeURIComponent(page) + '&hidecaption=false';
  const media = ['https://www.instagram.com/p/' + parts.shortcode + '/media/?size=l'];
  if (parts.type !== 'p') media.push('https://www.instagram.com/' + parts.type + '/' + parts.shortcode + '/media/?size=l');

  const metaPromise = fetchInstaMeta(oembed);
  let image = '';
  for (const url of media) {
    image = (await imageDataUrl(instaImageProxy(url))) ?? '';
    if (image) break;
  }
  const meta = await metaPromise;
  if (!image && meta.thumbnail) image = (await imageDataUrl(meta.thumbnail, 15000)) ?? '';
  if (!image) {
    throw new Error(
      'Instagram не отдал картинку поста (возможно, пост закрыт или сервис недоступен). Загрузи скриншот поста на доску.'
    );
  }
  return { shortcode: parts.shortcode, image, author: meta.author, caption: meta.caption };
}

/**
 * Пост по ссылке: сначала пробуем сервер приложения (десктоп), а если его
 * рядом нет — разбираем прямо в браузере (для живого сайта на телефоне).
 */
export async function fetchInstaPostByLink(link: string): Promise<InstaPostLinkData> {
  const viaServer = await tryServerPost(link);
  if (viaServer) return viaServer;
  return fetchInstaPostInBrowser(link);
}

/**
 * Картинка поста: узел доски (id), ссылка, data URL или последняя картинка на доске.
 * Пустая строка — картинки не нашли.
 */
export function resolveInstaSrc(input: Record<string, unknown>, doc?: Document): string {
  const raw = String(input.image ?? input.src ?? input.id ?? '').trim();
  if (/^(data:image|https?:|blob:)/i.test(raw)) return raw;
  const nodes = (doc?.nodes ?? []) as (SceneNode & { src?: string })[];
  if (raw) {
    const node = nodes.find((n) => n.id === raw);
    if (node?.src) return node.src;
  }
  const images = nodes.filter((n) => typeof n.src === 'string' && /^(data:image|https?:|blob:)/i.test(n.src));
  return images.length ? images[images.length - 1].src! : '';
}

/** Разбирает картинку и собирает скилл (без сохранения — его делает навык/приложение). */
export async function instaSkillFromImage(
  src: string,
  opts: InstaSkillOptions = {}
): Promise<{ skill: Skill; analysis: InstaAnalysis }> {
  const { analysis } = await analyzeInstaImage(src);
  return { skill: buildInstaSkill(analysis, opts), analysis };
}

/** Текст разбора для человека и агента. */
export function describeInstaAnalysis(a: InstaAnalysis): string {
  return (
    'Разбор поста: ' +
    a.layout +
    ', лист ' +
    a.canvas.w +
    '×' +
    a.canvas.h +
    ', фон ' +
    a.background +
    ', акцент ' +
    a.accent +
    ', текст ' +
    a.textColor +
    ', блоков ' +
    a.blocks.length +
    ', контраст ' +
    a.contrast +
    '.'
  );
}
