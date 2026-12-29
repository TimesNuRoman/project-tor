/**
 * Разбор поста Instagram по ссылке (для плагина «Пост из Instagram → скилл»).
 *
 * Браузер не может сам сходить на instagram.com (CORS и стена входа),
 * поэтому пост открывает локальный сервер:
 *  1) oEmbed Instagram — подпись, автор, миниатюра;
 *  2) /p/<код>/media/?size=l — полноразмерная картинка (редирект на CDN).
 * Картинка скачивается и отдаётся data URL: браузеру остаётся разобрать
 * пиксели (фон, акцент, блоки, композицию).
 */

export type InstaLinkType = 'p' | 'reel' | 'tv';

export interface InstaLink {
  type: InstaLinkType;
  shortcode: string;
}

export type InstaPostResult =
  | {
      ok: true;
      shortcode: string;
      type: InstaLinkType;
      image: string;
      author?: string;
      caption?: string;
      source: 'media' | 'thumbnail';
    }
  | { ok: false; error: string };

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const MAX_BYTES = 15 * 1024 * 1024;
const TIMEOUT_MS = 12000;

/**
 * Ссылка на пост Instagram → тип и короткий код.
 * Понимает /p/, /reel/, /reels/, /tv/, instagr.am и голый короткий код.
 */
export function parseInstaLink(raw: string): InstaLink | null {
  const text = (raw ?? '').trim();
  if (!text) return null;
  const byUrl = text.match(/(?:instagram\.com|instagr\.am)\/(?:[A-Za-z0-9_.]+\/)?(p|reels?|tv)\/([A-Za-z0-9_-]{5,})/i);
  if (byUrl) {
    const kind = byUrl[1].toLowerCase();
    const type: InstaLinkType = kind.startsWith('reel') ? 'reel' : (kind as InstaLinkType);
    return { type, shortcode: byUrl[2] };
  }
  // Голый короткий код (как в адресе /p/<код>/) — например, «DeelvcCF53n».
  if (/^[A-Za-z0-9_-]{8,20}$/.test(text)) return { type: 'p', shortcode: text };
  return null;
}

/** Адреса Instagram для кода поста: oEmbed (подпись/автор) и картинка. */
export function buildInstaUrls(shortcode: string, type: InstaLinkType = 'p'): { oembed: string; media: string[]; page: string } {
  const page = 'https://www.instagram.com/' + type + '/' + shortcode + '/';
  const oembed = 'https://www.instagram.com/api/v1/oembed/?url=' + encodeURIComponent(page) + '&hidecaption=false';
  const media = ['https://www.instagram.com/p/' + shortcode + '/media/?size=l'];
  if (type !== 'p') media.push('https://www.instagram.com/' + type + '/' + shortcode + '/media/?size=l');
  return { oembed, media, page };
}

/** Разбор HTML-сущностей в тексте подписи. */
export function decodeHtmlText(raw: string): string {
  return (raw ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d) => String.fromCodePoint(Number(d)))
    .trim();
}

export interface InstaOEmbed {
  caption: string;
  author: string;
  thumbnail?: string;
}

/** Разбор ответа oEmbed Instagram: подпись, автор, миниатюра. */
export function parseInstaOEmbed(json: unknown): InstaOEmbed {
  const d = (json ?? {}) as Record<string, unknown>;
  const caption = typeof d.title === 'string' ? decodeHtmlText(d.title).slice(0, 2200) : '';
  const author = typeof d.author_name === 'string' ? d.author_name.replace(/^@+/, '').trim() : '';
  const thumb = typeof d.thumbnail_url === 'string' && /^https:\/\//i.test(d.thumbnail_url) ? d.thumbnail_url : undefined;
  return { caption, author, thumbnail: thumb };
}

async function getWithTimeout(url: string, accept: string): Promise<Response | null> {
  try {
    return await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        'user-agent': UA,
        accept,
        'accept-language': 'ru,en-US;q=0.8,en;q=0.6'
      }
    });
  } catch {
    return null;
  }
}

async function imageAsDataUrl(url: string, referer: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'user-agent': UA, referer, accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8' }
    });
    if (!res.ok) return null;
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (!type.startsWith('image/')) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > MAX_BYTES) return null;
    return 'data:' + type + ';base64,' + buf.toString('base64');
  } catch {
    return null;
  }
}

/** Скачать пост по ссылке: подпись, автор и картинка (data URL). */
export async function fetchInstaPost(raw: string): Promise<InstaPostResult> {
  const link = parseInstaLink(raw);
  if (!link) {
    return {
      ok: false,
      error: 'Это не ссылка на пост Instagram. Нужен адрес вида https://www.instagram.com/p/<код>/ или /reel/<код>/.'
    };
  }
  const urls = buildInstaUrls(link.shortcode, link.type);
  let caption = '';
  let author = '';
  let thumbnail: string | undefined;

  const oe = await getWithTimeout(urls.oembed, 'application/json');
  if (oe && oe.ok) {
    try {
      const parsed = parseInstaOEmbed(await oe.json());
      caption = parsed.caption;
      author = parsed.author;
      thumbnail = parsed.thumbnail;
    } catch {
      /* подпись не обязательна */
    }
  } else if (oe && oe.status === 404) {
    return { ok: false, error: 'Пост не найден: проверь ссылку или он удалён/закрыт.' };
  }

  // Полноразмерная картинка поста: /p/<код>/media/?size=l → редирект на CDN.
  for (const mediaUrl of urls.media) {
    const image = await imageAsDataUrl(mediaUrl, urls.page);
    if (image) {
      return {
        ok: true,
        shortcode: link.shortcode,
        type: link.type,
        image,
        author: author || undefined,
        caption: caption || undefined,
        source: 'media'
      };
    }
  }
  // Запасной путь — миниатюра из oEmbed (640 px).
  if (thumbnail) {
    const image = await imageAsDataUrl(thumbnail, 'https://www.instagram.com/');
    if (image) {
      return {
        ok: true,
        shortcode: link.shortcode,
        type: link.type,
        image,
        author: author || undefined,
        caption: caption || undefined,
        source: 'thumbnail'
      };
    }
  }
  return {
    ok: false,
    error:
      'Instagram не отдал картинку поста (возможно, пост закрыт или Instagram ограничил запросы). Попробуй загрузить скриншот поста.'
  };
}
