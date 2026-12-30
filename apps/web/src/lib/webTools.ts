/**
 * Поисковые инструменты мини-чата и агента: интернет-поиск, погода и чтение страниц.
 * Живут отдельными схемами (как dev, browser, kit) — контракт ядра не растёт.
 *
 * Поиск и страницы сначала идут через личный сервер (/api/web/search, /api/web/page):
 * там нет CORS, и движки отвечают как в обычном браузере. Если сервера нет
 * (сайт открыт статически), поиск падает на Википедию и DuckDuckGo напрямую,
 * а погоду даёт open-meteo — он умеет CORS сам.
 */
import type { ToolSchema } from '@panel/core';
import { getServerUrl, getToken } from './api';
import { fetchPage } from './webFetch';

export const WEB_SEARCH_TOOL_SCHEMA: ToolSchema = {
  name: 'web_search',
  description:
    'Поиск информации в интернете: факты, новости, ответы, цены, сайты и статьи. Возвращает заголовки, ссылки и выдержки. ' +
    'fresh=true — свежее и новости за последние дни; site — искать только на этом сайте (например habr.com). ' +
    'queries — сразу несколько запросов (до 8) одним вызовом, выполняются параллельно и склеиваются в один ответ: удобно собирать данные батчем (разные формулировки, русская и английская, смежные вопросы). ' +
    'Запрос из 2–5 ключевых слов точнее длинного: длинные движки хуже понимают, свежий поиск сам пробует короткий и латинский варианты. ' +
    'Найденные страницы можно дочитать инструментом read_page (url или urls — до 5 страниц батчем). О свежих событиях, погоде, курсах и незнакомых фактах сначала ищи здесь, а не отвечай по памяти.',
  input_schema: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'Поисковый запрос обычными словами: «курс доллара сегодня», «как работает WebGPU»' },
      queries: { type: 'array', items: { type: 'string' }, description: 'Несколько запросов сразу (до 8) — батчем, параллельно' },
      count: { type: 'number', description: 'Сколько результатов на запрос (1–10, по умолчанию 6)' },
      fresh: { type: 'boolean', description: 'true — новости и свежие материалы' },
      site: { type: 'string', description: 'Искать только на сайте: habr.com, wikipedia.org…' }
    },
    required: ['query']
  }
};

export const WEATHER_TOOL_SCHEMA: ToolSchema = {
  name: 'weather',
  description:
    'Погода в городе: сейчас (температура, ощущается, ветер, влажность) и прогноз по дням (температура, осадки). ' +
    'Работает без ключа и без сервера (open-meteo).',
  input_schema: {
    type: 'object',
    properties: {
      city: { type: 'string', description: 'Город: Минск, Москва, Berlin…' },
      days: { type: 'number', description: 'Сколько дней прогноза (1–7, по умолчанию 3)' }
    },
    required: ['city']
  }
};

function text(v: unknown): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return '';
}

function clip(v: string, max: number): string {
  const t = v.replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t;
}

function authHeaders(): Record<string, string> {
  const token = getToken();
  return token ? { authorization: 'Bearer ' + token } : {};
}

async function getJson(url: string, ms = 9000): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { headers: authHeaders(), signal: ctrl.signal });
    if (!r.ok) return null;
    if (!(r.headers.get('content-type') ?? '').toLowerCase().includes('json')) return null;
    return await r.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

interface Hit {
  title: string;
  url: string;
  snippet: string;
}

interface SearchPayload {
  ok?: boolean;
  engine?: string;
  results?: Hit[];
}

function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCodePoint(parseInt(h, 16) || 32))
    .replace(/&#(\d+);/g, (_m, d) => String.fromCodePoint(Number(d) || 32))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&');
}

/* ---------------- поиск ---------------- */

const searchCache = new Map<string, { at: number; body: string }>();
const SEARCH_CACHE_MS = 120000;

interface WikiHit {
  title?: string;
  snippet?: string;
}

/** Браузерный поиск без сервера: Википедия (CORS открыт) и краткий ответ DuckDuckGo. */
async function browserSearch(q: string, count: number): Promise<{ engine: string; results: Hit[] }> {
  const out: Hit[] = [];
  const ddg = (await getJson(
    'https://api.duckduckgo.com/?q=' + encodeURIComponent(q) + '&format=json&no_html=1&skip_disambig=1&t=projecttor',
    8000
  )) as {
    AbstractText?: string;
    AbstractURL?: string;
    Heading?: string;
    Answer?: string;
    RelatedTopics?: Array<{ FirstURL?: string; Text?: string; Topics?: Array<{ FirstURL?: string; Text?: string }> }>;
  } | null;
  if (ddg) {
    if (ddg.AbstractText && ddg.AbstractURL) {
      out.push({ title: clip(ddg.Heading || ddg.AbstractURL, 120), url: ddg.AbstractURL, snippet: clip(ddg.AbstractText, 260) });
    } else if (ddg.Answer) {
      out.push({ title: 'Ответ: ' + clip(ddg.Answer, 80), url: 'https://duckduckgo.com/?q=' + encodeURIComponent(q), snippet: clip(ddg.Answer, 240) });
    }
    const topics = (ddg.RelatedTopics ?? []).flatMap((t) => (t.Topics?.length ? t.Topics : [t]));
    for (const t of topics) {
      if (out.length >= count || !t.FirstURL || !t.Text) continue;
      out.push({ title: clip(t.Text.split(' - ')[0] || t.Text, 120), url: t.FirstURL, snippet: clip(t.Text, 220) });
    }
  }
  for (const lang of ['ru', 'en']) {
    if (out.length >= count) break;
    const data = (await getJson(
      'https://' + lang + '.wikipedia.org/w/api.php?action=query&list=search&format=json&utf8=1&origin=*&srlimit=' +
        Math.min(10, count) +
        '&srsearch=' +
        encodeURIComponent(q),
      8000
    )) as { query?: { search?: WikiHit[] } } | null;
    for (const item of data?.query?.search ?? []) {
      if (out.length >= count || !item.title) continue;
      const url = 'https://' + lang + '.wikipedia.org/wiki/' + encodeURIComponent(item.title.replace(/ /g, '_'));
      if (out.some((h) => h.url === url)) continue;
      out.push({ title: clip(item.title, 120), url, snippet: clip(decodeEntities(String(item.snippet ?? '').replace(/<[^>]+>/g, ' ')), 220) });
    }
  }
  return { engine: 'Википедия и DuckDuckGo', results: out.slice(0, count) };
}

interface OneSearch {
  engine: string;
  results: Hit[];
  viaServer: boolean;
  fallback?: boolean;
}

/** Один запрос: сервер (движки и варианты запроса) или браузерный запасной. */
async function searchOne(q: string, count: number, fresh: boolean, site: string): Promise<OneSearch> {
  const base = getServerUrl();
  let engine = '';
  let results: Hit[] = [];
  let viaServer = false;
  let fallback = false;
  if (base) {
    const params =
      '?q=' +
      encodeURIComponent(q) +
      '&count=' +
      count +
      (fresh ? '&fresh=1' : '') +
      (site ? '&site=' + encodeURIComponent(site) : '');
    const data = (await getJson(base + '/api/web/search' + params, 16000)) as (SearchPayload & { fallback?: boolean }) | null;
    if (data && Array.isArray(data.results) && data.results.length) {
      engine = String(data.engine ?? 'поиск');
      results = data.results
        .filter((r) => r && typeof r.url === 'string')
        .map((r) => ({ title: clip(String(r.title ?? r.url), 140), url: String(r.url), snippet: clip(String(r.snippet ?? ''), 240) }))
        .slice(0, count);
      viaServer = results.length > 0;
      fallback = !!data.fallback;
    }
  }
  if (!results.length) {
    try {
      const f = await browserSearch(q, count);
      engine = f.engine;
      results = f.results;
    } catch {
      /* сеть недоступна */
    }
  }
  return { engine, results, viaServer, fallback };
}

function showHits(lines: string[], results: Hit[], seen: Set<string>): void {
  results.forEach((r, i) => {
    const dup = seen.has(r.url);
    if (!dup) seen.add(r.url);
    lines.push(i + 1 + '. ' + r.title + ' — ' + r.url + (dup ? ' · уже выше' : ''));
    if (!dup && r.snippet) lines.push('   ' + r.snippet);
  });
}

export async function runWebSearch(input: Record<string, unknown>): Promise<string> {
  const rawList = Array.isArray(input.queries)
    ? (input.queries as unknown[]).map((x) => clip(text(x), 300)).filter(Boolean)
    : [];
  const q0 = clip(text(input.query ?? input.q ?? input.text), 300);
  const list = rawList.length ? [...new Set(rawList)].slice(0, 8) : q0 ? [q0] : [];
  if (!list.length) {
    return 'Укажи запрос: web_search (query) или несколько сразу (queries). Можно fresh=true для новостей, site=домен для поиска по сайту.';
  }
  const count = Math.min(10, Math.max(1, Math.round(Number(input.count ?? (list.length > 1 ? 5 : 6)) || 6)));
  const fresh = input.fresh === true || input.fresh === 'true' || input.fresh === '1';
  const site = clip(text(input.site), 80);

  if (list.length === 1) {
    const q = list[0];
    const key = [q, count, fresh ? 1 : 0, site].join('|');
    const cached = searchCache.get(key);
    if (cached && Date.now() - cached.at < SEARCH_CACHE_MS) return cached.body;
    const one = await searchOne(q, count, fresh, site);
    if (!one.results.length) {
      return (
        'Поиск в интернете не дал результатов по запросу «' +
        q +
        '». Движки уже пробовали короткий вариант и латиницу. Сделай запрос короче — 2–4 ключевых слова (без «новости», «свежие», «сегодня»), либо без fresh, либо на английском.'
      );
    }
    const lines: string[] = [];
    lines.push(
      'Результаты поиска: «' + q + '»' + (fresh ? ' (свежее/новости)' : '') + (site ? ' · сайт ' + site : '') + ' · ' + one.engine +
        (one.fallback ? ' (новостей нет — обычный поиск)' : '') + (one.viaServer ? '' : ' · без сервера')
    );
    showHits(lines, one.results, new Set<string>());
    lines.push('Чтобы прочитать страницу целиком — read_page (url) или батчем read_page (urls: […], до 5). В ответе пользователю указывай ссылки на источники.');
    const body = lines.join('\n');
    searchCache.set(key, { at: Date.now(), body });
    if (searchCache.size > 60) searchCache.delete(searchCache.keys().next().value as string);
    return body;
  }

  // Батч: все запросы параллельно, результаты — одним ответом, повторы URL не дублируем.
  const ones = await Promise.all(list.map((q) => searchOne(q, count, fresh, site)));
  const lines: string[] = [];
  lines.push('Поиск батчем: запросов ' + list.length + ' · fresh=' + (fresh ? 'да' : 'нет') + (site ? ' · сайт ' + site : '') + '.');
  const seen = new Set<string>();
  list.forEach((q, idx) => {
    const one = ones[idx];
    lines.push('');
    lines.push('=== ' + (idx + 1) + '. «' + q + '»' + (one.results.length ? ' · ' + one.engine + (one.fallback ? ' (обычный поиск)' : '') : ' · пусто') + ' ===');
    if (!one.results.length) {
      lines.push('   Ничего не нашлось — попробуй короче или другими словами.');
      return;
    }
    showHits(lines, one.results, seen);
  });
  lines.push('');
  lines.push('Чтобы прочитать страницы целиком — read_page (url) или батчем read_page (urls: […], до 5). В ответе пользователю указывай ссылки на источники.');
  let body = lines.join('\n');
  if (body.length > 16000) body = body.slice(0, 15800).trimEnd() + '\n… (вывод батча сокращён — уменьши count или число запросов)';
  return body;
}

/* ---------------- погода ---------------- */

const WMO: Array<[RegExp, string]> = [
  [/^(0)$/, 'ясно'],
  [/^(1)$/, 'почти ясно'],
  [/^(2)$/, 'переменная облачность'],
  [/^(3)$/, 'пасмурно'],
  [/^(45|48)$/, 'туман'],
  [/^(51|53|55|56|57)$/, 'морось'],
  [/^(61|63|65|66|67)$/, 'дождь'],
  [/^(71|73|75|77)$/, 'снег'],
  [/^(80|81|82)$/, 'ливни'],
  [/^(85|86)$/, 'снегопады'],
  [/^(95|96|99)$/, 'гроза']
];

function weatherWord(code: number): string {
  const s = String(Math.round(code));
  for (const [re, word] of WMO) if (re.test(s)) return word;
  return '';
}

interface GeoReply {
  results?: Array<{ name?: string; latitude?: number; longitude?: number; country?: string; admin1?: string }>;
}

interface ForecastReply {
  current?: {
    temperature_2m?: number;
    apparent_temperature?: number;
    relative_humidity_2m?: number;
    weather_code?: number;
    wind_speed_10m?: number;
  };
  current_units?: { temperature_2m?: string; wind_speed_10m?: string };
  daily?: {
    time?: string[];
    weather_code?: number[];
    temperature_2m_max?: number[];
    temperature_2m_min?: number[];
    precipitation_probability_max?: number[];
  };
  daily_units?: { temperature_2m_max?: string };
}

function signed(n: number): string {
  return (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(Math.round(n));
}

export async function runWeather(input: Record<string, unknown>): Promise<string> {
  const city = clip(text(input.city ?? input.place ?? input.query), 80);
  if (!city) return 'Назови город: weather (city), например «Минск».';
  const days = Math.min(7, Math.max(1, Math.round(Number(input.days ?? 3) || 3)));
  const geo = (await getJson(
    'https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(city) + '&count=1&language=ru&format=json',
    9000
  )) as GeoReply | null;
  const place = geo?.results?.[0];
  if (!place || typeof place.latitude !== 'number' || typeof place.longitude !== 'number') {
    return 'Город «' + city + '» не нашёлся. Проверь название или напиши по-другому (например, на английском).';
  }
  const url =
    'https://api.open-meteo.com/v1/forecast?latitude=' +
    place.latitude +
    '&longitude=' +
    place.longitude +
    '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max' +
    '&timezone=auto&wind_speed_unit=ms&forecast_days=' +
    days;
  const fc = (await getJson(url, 10000)) as ForecastReply | null;
  if (!fc || !fc.current) return 'Погода для «' + place.name + '» не пришла: сервис прогноза не ответил. Попробуй ещё раз чуть позже.';
  const tUnit = fc.current_units?.temperature_2m ?? '°C';
  const wUnit = fc.current_units?.wind_speed_10m ?? 'м/с';
  const cur = fc.current;
  const where = [place.name, place.admin1 && place.admin1 !== place.name ? place.admin1 : '', place.country ?? ''].filter(Boolean).join(', ');
  const lines: string[] = ['Погода: ' + where + '.'];
  const curParts: string[] = [];
  if (typeof cur.temperature_2m === 'number') curParts.push(signed(cur.temperature_2m) + ' ' + tUnit);
  if (typeof cur.apparent_temperature === 'number') curParts.push('ощущается ' + signed(cur.apparent_temperature) + ' ' + tUnit);
  const curWord = typeof cur.weather_code === 'number' ? weatherWord(cur.weather_code) : '';
  if (curWord) curParts.push(curWord);
  if (typeof cur.wind_speed_10m === 'number') curParts.push('ветер ' + Math.round(cur.wind_speed_10m) + ' ' + wUnit);
  if (typeof cur.relative_humidity_2m === 'number') curParts.push('влажность ' + Math.round(cur.relative_humidity_2m) + '%');
  if (curParts.length) lines.push('Сейчас: ' + curParts.join(', ') + '.');
  const daily = fc.daily;
  const times = daily?.time ?? [];
  for (let i = 0; i < times.length; i++) {
    const d = times[i];
    const tmax = daily?.temperature_2m_max?.[i];
    const tmin = daily?.temperature_2m_min?.[i];
    const code = daily?.weather_code?.[i];
    const rain = daily?.precipitation_probability_max?.[i];
    const parts: string[] = [];
    if (typeof tmin === 'number' && typeof tmax === 'number') parts.push(signed(tmin) + '…' + signed(tmax) + ' ' + tUnit);
    const w = typeof code === 'number' ? weatherWord(code) : '';
    if (w) parts.push(w);
    if (typeof rain === 'number') parts.push('осадки ' + Math.round(rain) + '%');
    const dayName = i === 0 ? 'сегодня' : i === 1 ? 'завтра' : '';
    lines.push((dayName ? dayName + ' ' : '') + '(' + d + '): ' + parts.join(', ') + '.');
  }
  lines.push('Источник: open-meteo.com.');
  return lines.join('\n');
}

/* ---------------- чтение страницы ---------------- */

export interface ReadResult {
  url: string;
  title: string;
  text: string;
  source: string;
}

/**
 * Страница читаемым текстом: сначала личный сервер (нет CORS, есть очистка),
 * затем обычный fetchPage (напрямую или через прокси-ридер).
 */
export async function readPageSmart(urlRaw: string, maxChars = 6000): Promise<ReadResult> {
  const url = clip(urlRaw, 2000);
  if (!url) throw new Error('нет ссылки');
  const base = getServerUrl();
  if (base) {
    const data = (await getJson(base + '/api/web/page?url=' + encodeURIComponent(url), 16000)) as {
      ok?: boolean;
      url?: string;
      title?: string;
      text?: string;
    } | null;
    if (data && typeof data.text === 'string' && data.text.trim()) {
      return {
        url: String(data.url ?? url),
        title: String(data.title ?? ''),
        text: data.text.slice(0, maxChars),
        source: 'сервер'
      };
    }
  }
  const page = await fetchPage(url);
  return { url: page.url, title: page.title, text: page.text.slice(0, maxChars), source: page.source };
}
