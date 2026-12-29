/**
 * Поиск информации для агента мини-чата: выдача поисковиков и текст страниц.
 * Работает на личном сервере (без CORS и ключей): Bing (HTML, RSS, новости),
 * DuckDuckGo (HTML), Википедия — что первое ответит. Страницы отдаются
 * читаемым текстом, локальные и служебные адреса запрещены.
 */

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36';

export interface WebHit {
  title: string;
  url: string;
  snippet: string;
}

export interface WebSearchResult {
  query: string;
  engine: string;
  results: WebHit[];
  fresh?: boolean;
  site?: string;
}

export interface WebPageResult {
  url: string;
  title: string;
  text: string;
  chars: number;
  truncated: boolean;
}

const cache = new Map<string, { at: number; value: WebSearchResult }>();
const CACHE_MS = 120000;

function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => {
      const n = parseInt(h, 16);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
    })
    .replace(/&#(\d+);/g, (_m, d) => {
      const n = Number(d);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&');
}

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function clip(s: string, max: number): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t;
}

async function fetchText(url: string, ms = 9000): Promise<string> {
  const res = await fetch(url, {
    headers: { 'user-agent': UA, 'accept-language': 'ru-RU,ru;q=0.9,en;q=0.8' },
    signal: AbortSignal.timeout(ms),
    redirect: 'follow'
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return await res.text();
}

/** Ссылки Bing бывают обёрнуты в bing.com/ck/a?…&u=a1<base64url>. */
function unwrapBing(href: string): string {
  const raw = decodeEntities(href);
  const m = raw.match(/[?&]u=a1([^&]+)/);
  if (!m) return raw;
  let s = m[1];
  s += '='.repeat((4 - (s.length % 4)) % 4);
  try {
    const out = Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    return /^https?:\/\//i.test(out) ? out : raw;
  } catch {
    return raw;
  }
}

function parseBingHtml(html: string, max: number): WebHit[] {
  const out: WebHit[] = [];
  const parts = html.split(/<li class="b_algo"/).slice(1);
  for (const part of parts) {
    if (out.length >= max) break;
    const h2 = part.match(/<h2[^>]*>([\s\S]*?)<\/h2>/);
    if (!h2) continue;
    const a = h2[1].match(/<a[^>]+href="([^"]+)"/);
    const title = stripTags(h2[1]);
    if (!a || !title) continue;
    const url = unwrapBing(a[1]);
    if (!/^https?:\/\//i.test(url)) continue;
    const p = part.match(/<p[^>]*>([\s\S]*?)<\/p>/);
    const snippet = clip(p ? stripTags(p[1]) : stripTags(part.replace(h2[0], ' ')), 260);
    if (out.some((x) => x.url === url)) continue;
    out.push({ title: clip(title, 140), url, snippet });
  }
  return out;
}

/** Новостные ссылки Bing ведут через bing.com/news/apiclick.aspx?…&url=<кодированный адрес>. */
function unwrapNewsLink(href: string): string {
  const raw = decodeEntities(href).trim();
  const m = raw.match(/[?&]url=([^&]+)/i);
  if (!/bing\.com\/news\/apiclick/i.test(raw) || !m) return raw;
  try {
    const out = decodeURIComponent(m[1]);
    return /^https?:\/\//i.test(out) ? out : raw;
  } catch {
    return raw;
  }
}

function parseRss(xml: string, max: number): WebHit[] {
  const out: WebHit[] = [];
  for (const item of xml.split(/<item>/i).slice(1)) {
    if (out.length >= max) break;
    const title = item.match(/<title>([\s\S]*?)<\/title>/i);
    const link = item.match(/<link>([\s\S]*?)<\/link>/i);
    const desc = item.match(/<description>([\s\S]*?)<\/description>/i);
    const date = item.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);
    if (!title || !link) continue;
    const url = unwrapNewsLink(link[1]);
    if (!/^https?:\/\//i.test(url)) continue;
    const text = stripTags(desc?.[1] ?? '');
    const snippet = clip(text, 240) + (date?.[1] ? ' (' + stripTags(date[1]).slice(0, 24) + ')' : '');
    const t = stripTags(title[1]);
    if (!t || out.some((x) => x.url === url)) continue;
    out.push({ title: clip(t, 140), url, snippet });
  }
  return out;
}

async function searchBingHtml(q: string, max: number): Promise<WebHit[]> {
  const url =
    'https://www.bing.com/search?q=' +
    encodeURIComponent(q) +
    '&setlang=ru&mkt=ru-RU&count=' +
    Math.max(10, max + 4) +
    '&form=QBLH';
  return parseBingHtml(await fetchText(url), max);
}

async function searchBingRss(q: string, max: number): Promise<WebHit[]> {
  const url = 'https://www.bing.com/search?format=rss&q=' + encodeURIComponent(q) + '&setlang=ru&mkt=ru-RU&count=' + Math.max(10, max + 4);
  return parseRss(await fetchText(url), max);
}

async function searchBingNews(q: string, max: number): Promise<WebHit[]> {
  const url = 'https://www.bing.com/news/search?q=' + encodeURIComponent(q) + '&format=rss&setlang=ru&mkt=ru-RU';
  return parseRss(await fetchText(url), max);
}

function parseDdgHtml(html: string, max: number): WebHit[] {
  const out: WebHit[] = [];
  const parts = html.split(/<a[^>]+class="result__a"/).slice(1);
  for (const part of parts) {
    if (out.length >= max) break;
    const href = part.match(/^[^>]*href="([^"]+)"/);
    if (!href) continue;
    let url = decodeEntities(href[1]);
    const m = url.match(/[?&]uddg=([^&]+)/);
    if (m) {
      try {
        url = decodeURIComponent(m[1]);
      } catch {
        /* оставляем как есть */
      }
    }
    url = url.replace(/^\/\/duckduckgo\.com\/l\/\?.*$/, '');
    if (!/^https?:\/\//i.test(url)) continue;
    const title = stripTags(part.slice(href[0].length).replace(/^[^>]*>/, '').split('</a>')[0]);
    const rest = part.split('</a>')[1] ?? '';
    const sn = rest.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/);
    const snippet = clip(sn ? stripTags(sn[1]) : stripTags(rest), 240);
    if (!title || out.some((x) => x.url === url)) continue;
    out.push({ title: clip(title, 140), url, snippet });
  }
  return out;
}

async function searchDdg(q: string, max: number): Promise<WebHit[]> {
  const html = await fetchText('https://html.duckduckgo.com/html/?q=' + encodeURIComponent(q));
  if (/anomaly|challenge|captcha/i.test(html) && !/result__a/.test(html)) return [];
  return parseDdgHtml(html, max);
}

interface WikiSearchItem {
  title?: string;
  snippet?: string;
}

export async function wikiHits(q: string, max: number, lang = 'ru'): Promise<WebHit[]> {
  const url =
    'https://' + lang + '.wikipedia.org/w/api.php?action=query&list=search&format=json&utf8=1&srlimit=' +
    Math.min(10, Math.max(3, max)) +
    '&srsearch=' +
    encodeURIComponent(q);
  const res = await fetch(url, { headers: { 'user-agent': 'Panel/0.1 (+https://panel-editor.space.mcode.io)' }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) return [];
  const data = (await res.json()) as { query?: { search?: WikiSearchItem[] } };
  const list = data?.query?.search ?? [];
  return list
    .filter((x) => !!x.title)
    .map((x) => ({
      title: clip(String(x.title), 140),
      url: 'https://' + lang + '.wikipedia.org/wiki/' + encodeURIComponent(String(x.title).replace(/ /g, '_')),
      snippet: clip(stripTags(String(x.snippet ?? '')), 240)
    }));
}

/** Поиск в интернете: движки по очереди, пока не появится выдача. */
export async function searchWeb(
  query: string,
  opts: { count?: number; fresh?: boolean; site?: string } = {}
): Promise<WebSearchResult> {
  const q = query.replace(/\s+/g, ' ').trim().slice(0, 300);
  const max = Math.min(10, Math.max(1, Math.round(opts.count ?? 6)));
  const site = (opts.site ?? '').trim().slice(0, 80);
  const fresh = !!opts.fresh;
  const key = [q, max, fresh ? '1' : '0', site].join('|');
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  const qq = site ? q + ' site:' + site : q;
  const order: Array<[string, () => Promise<WebHit[]>]> = fresh
    ? [
        ['Bing News', () => searchBingNews(qq, max)],
        ['Bing', () => searchBingHtml(qq, max)],
        ['Bing RSS', () => searchBingRss(qq, max)],
        ['Википедия', () => wikiHits(qq, max)]
      ]
    : [
        ['DuckDuckGo', () => searchDdg(qq, max)],
        ['Bing', () => searchBingHtml(qq, max)],
        ['Bing RSS', () => searchBingRss(qq, max)],
        ['Википедия', () => wikiHits(qq, max)]
      ];
  const errors: string[] = [];
  for (const [engine, run] of order) {
    try {
      let results = await run();
      let label = engine;
      if (results.length < Math.min(3, max)) {
        try {
          let extra = await wikiHits(qq, max - results.length, 'ru');
          if (!extra.length) extra = await wikiHits(qq, max - results.length, 'en');
          const known = new Set(results.map((r) => r.url));
          const merged = extra.filter((r) => !known.has(r.url));
          if (!results.length && merged.length) label = 'Википедия';
          results = [...results, ...merged].slice(0, max);
        } catch {
          /* википедия не ответила — не страшно */
        }
      }
      if (results.length) {
        const value: WebSearchResult = {
          query: q,
          engine: label,
          results: results.slice(0, max),
          ...(fresh ? { fresh: true } : {}),
          ...(site ? { site } : {})
        };
        cache.set(key, { at: Date.now(), value });
        if (cache.size > 100) cache.delete(cache.keys().next().value as string);
        return value;
      }
      errors.push(engine + ': пусто');
    } catch (err) {
      errors.push(engine + ': ' + String((err as Error)?.message ?? err).slice(0, 60));
    }
  }
  throw new Error('ни один поисковик не ответил (' + errors.join('; ') + ')');
}

function privateHost(host: string): boolean {
  const h = host.toLowerCase();
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (/^(127|10|0)\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h)) return true;
  const m = h.match(/^172\.(\d+)\./);
  if (m && Number(m[1]) >= 16 && Number(m[1]) <= 31) return true;
  if (h === '[::1]' || h === '::1') return true;
  if (/^[0-9]+$/.test(h)) return true; // 2130706433
  return false;
}

/** Читаемый текст страницы: заголовок и до ~12 тыс. символов без скриптов и меню. */
export async function fetchPageText(rawUrl: string): Promise<WebPageResult> {
  const url = /^https?:\/\//i.test(rawUrl) ? rawUrl : 'https://' + rawUrl;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('некорректная ссылка');
  }
  if (!/^https?:$/.test(parsed.protocol) || privateHost(parsed.hostname)) {
    throw new Error('такой адрес открывать нельзя');
  }
  const res = await fetch(url, {
    headers: { 'user-agent': UA, 'accept-language': 'ru-RU,ru;q=0.9,en;q=0.8' },
    signal: AbortSignal.timeout(12000),
    redirect: 'follow'
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  try {
    if (res.url && privateHost(new URL(res.url).hostname)) throw new Error('редирект на служебный адрес');
  } catch (e) {
    if (e instanceof Error && e.message.includes('служебный')) throw e;
  }
  const type = String(res.headers.get('content-type') ?? '').toLowerCase();
  if (type && !/^(text\/|application\/(xhtml|xml|json|ld\+json)|application\/xhtml)/.test(type) && !type.includes('text')) {
    throw new Error('это не текстовая страница (' + type.split(';')[0] + ')');
  }
  // Кодировку берём из заголовка или <meta charset>: русские сайты бывают в windows-1251.
  const buf = Buffer.from(await res.arrayBuffer());
  let charset = (type.match(/charset=([\w-]+)/) ?? [])[1] ?? '';
  if (!charset) {
    const head = buf.subarray(0, 4096).toString('latin1');
    charset = (head.match(/charset=["']?([\w-]+)/i) ?? [])[1] ?? '';
  }
  let raw = '';
  try {
    raw = new TextDecoder(charset || 'utf-8', { fatal: false }).decode(buf).slice(0, 900000);
  } catch {
    raw = buf.toString('utf8').slice(0, 900000);
  }
  const titleRaw = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '';
  const title = clip(stripTags(titleRaw), 160);
  let body = raw;
  if (/<\/?[a-z][^>]*>/i.test(raw)) {
    body = raw
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
      .replace(/<header[\s\S]*?<\/header>/gi, ' ')
      .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|section|article|li|h[1-6]|tr|blockquote)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ');
    body = decodeEntities(body)
      .replace(/[ \t\r\f\v\u00a0]+/g, ' ')
      .replace(/\n\s*\n+/g, '\n')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .join('\n')
      .trim();
  } else {
    body = body.trim();
  }
  if (title && body.startsWith(title)) body = body.slice(title.length).trim();
  const LIMIT = 12000;
  const truncated = body.length > LIMIT;
  const text = body.slice(0, LIMIT);
  return { url: res.url || url, title: title || parsed.hostname, text, chars: body.length, truncated };
}
