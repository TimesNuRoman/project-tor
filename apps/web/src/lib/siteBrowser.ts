/**
 * Встроенный браузер в чате: открывает чужие сайты по ссылке.
 *
 * Как это работает:
 *  - страница скачивается в браузере (свой сервер → прямые CORS-прокси → читалка),
 *    затем готовится к показу в песочнице: <base href> на адрес сайта, снятие CSP,
 *    ранний зонд дев-инструментов (консоль, ошибки JS, клики/eval агента) и
 *    перехват ссылок/GET-форм — переходы открываются заново через прокси;
 *  - если прокси не смогли отдать HTML, сайт открывается «оригиналом» напрямую
 *    в iframe (тогда консоль и команды агента недоступны);
 *  - окно живёт в панели чата (компонент SiteBrowser), состояние — здесь.
 */
import { create } from 'zustand';
import { getServerUrl, getToken } from './api';
import { useCloud } from './cloud';
import { withHeadSnippet } from './liveBlocks';
import { LIVE_DEV_PROBE, liveTitle, markLiveDirect, whenLiveReady } from './liveDev';

export type SiteSource = 'direct' | 'server' | 'allorigins' | 'codetabs' | 'corsproxy' | 'reader';
export type SiteMode = 'proxy' | 'direct';

export interface SiteFetch {
  html: string;
  finalUrl: string;
  source: SiteSource;
}

/** Приводит ссылку к http(s)-адресу; пустая строка — если это не ссылка. */
export function normalizeSiteUrl(raw: string): string {
  let t = String(raw ?? '').trim();
  if (!t) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(t)) t = 'https://' + t;
  try {
    const u = new URL(t);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return u.href;
  } catch {
    return '';
  }
}

/** Ключ страницы в реестре дев-инструментов. */
export function siteFrameKey(url: string): string {
  return 'site:' + normalizeSiteUrl(url);
}

function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return url.slice(0, 40);
  }
}

function looksLikeHtml(text: string): boolean {
  const t = text.replace(/^\uFEFF/, '').trimStart();
  return t.length > 30 && t.startsWith('<') && /<[a-z!]/i.test(t.slice(0, 400));
}

interface Fetched {
  ok: boolean;
  text: string;
  finalUrl: string;
}

async function fetchText(
  url: string,
  headers?: Record<string, string>,
  timeout = 12000
): Promise<Fetched> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, {
      mode: 'cors',
      headers,
      signal: ctrl.signal,
      credentials: 'omit',
      redirect: 'follow'
    });
    const text = await res.text();
    const finalUrl = res.headers.get('x-final-url') || res.url || url;
    return { ok: res.ok, text, finalUrl };
  } finally {
    clearTimeout(timer);
  }
}

interface Candidate {
  source: SiteSource;
  run: () => Promise<SiteFetch | null>;
}

function candidates(target: string): Candidate[] {
  const list: Candidate[] = [];
  // 1. Свой сервер (десктоп / локальный сервер) — надёжный прокси без CORS и X-Frame-Options.
  if (useCloud.getState().serverEnabled) {
    list.push({
      source: 'server',
      run: async () => {
        const base = getServerUrl().replace(/\/$/, '');
        const token = getToken();
        const r = await fetchText(
          base + '/api/page/proxy?url=' + encodeURIComponent(target),
          token ? { authorization: 'Bearer ' + token } : {},
          16000
        );
        if (!r.ok || !looksLikeHtml(r.text)) return null;
        return { html: r.text, finalUrl: /^https?:/i.test(r.finalUrl) ? r.finalUrl : target, source: 'server' };
      }
    });
  }
  // 2. Напрямую — для сайтов, отдающих CORS.
  list.push({
    source: 'direct',
    run: async () => {
      const r = await fetchText(target);
      if (!r.ok || !looksLikeHtml(r.text)) return null;
      return { html: r.text, finalUrl: r.finalUrl || target, source: 'direct' };
    }
  });
  // 3. Публичные CORS-прокси: отдают исходный HTML сайта.
  list.push({
    source: 'allorigins',
    run: async () => {
      const r = await fetchText('https://api.allorigins.win/raw?url=' + encodeURIComponent(target));
      if (!r.ok || !looksLikeHtml(r.text)) return null;
      return { html: r.text, finalUrl: target, source: 'allorigins' };
    }
  });
  list.push({
    source: 'codetabs',
    run: async () => {
      const r = await fetchText('https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(target));
      if (!r.ok || !looksLikeHtml(r.text)) return null;
      return { html: r.text, finalUrl: target, source: 'codetabs' };
    }
  });
  list.push({
    source: 'corsproxy',
    run: async () => {
      const r = await fetchText('https://corsproxy.io/?url=' + encodeURIComponent(target));
      if (!r.ok || !looksLikeHtml(r.text)) return null;
      return { html: r.text, finalUrl: target, source: 'corsproxy' };
    }
  });
  // 4. Читалка r.jina.ai — последний шанс: HTML попроще, а если пришёл текст — оборачиваем.
  list.push({
    source: 'reader',
    run: async () => {
      const r = await fetchText('https://r.jina.ai/' + target, { 'x-respond-with': 'html' }, 15000);
      if (!r.ok) return null;
      const t = r.text.trim();
      if (looksLikeHtml(t)) return { html: t, finalUrl: target, source: 'reader' };
      if (t.length > 40) {
        const esc = t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] as string));
        return {
          html:
            '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;padding:16px;font-family:system-ui"><pre style="white-space:pre-wrap">' +
            esc +
            '</pre></body></html>',
          finalUrl: target,
          source: 'reader'
        };
      }
      return null;
    }
  });
  return list;
}

/** Параллельно пробует все способы и берёт первый, который отдал HTML. */
export async function fetchSiteHtml(rawUrl: string): Promise<SiteFetch> {
  const target = normalizeSiteUrl(rawUrl);
  if (!target) throw new Error('некорректная ссылка');
  const list = candidates(target);
  return new Promise<SiteFetch>((resolve, reject) => {
    let left = list.length;
    let done = false;
    for (const c of list) {
      c.run()
        .then((r) => {
          if (r && !done) {
            done = true;
            resolve(r);
          }
        })
        .catch(() => {
          /* способ не сработал */
        })
        .finally(() => {
          left -= 1;
          if (left === 0 && !done) reject(new Error('страница недоступна'));
        });
    }
  });
}

function escAttr(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** Готовит чужой HTML к показу в песочнице: база ссылок, снятие CSP и освежения, зонд. */
export function prepareSiteHtml(raw: string, baseUrl: string): string {
  let html = String(raw ?? '');
  html = html.replace(/<meta\b[^>]*http-equiv\s*=\s*["']?content-security-policy["']?[^>]*>/gi, '');
  html = html.replace(/<meta\b[^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*>/gi, '');
  html = html.replace(/<base\b[^>]*>/gi, '');
  const snippet =
    '<base href="' +
    escAttr(baseUrl) +
    '"><meta name="referrer" content="no-referrer"><script>window.__torSiteMode=1;</script>' +
    LIVE_DEV_PROBE;
  return withHeadSnippet(html, snippet);
}

interface SiteState {
  open: boolean;
  /** Адрес, который сейчас открыт (и он же в адресной строке). */
  url: string;
  title: string;
  source: SiteSource | 'none';
  mode: SiteMode;
  /** Готовый HTML для srcdoc в режиме прокси. */
  html: string;
  loading: boolean;
  error: string;
  history: string[];
  hIndex: number;
  /** Счётчик перезапусков: меняет key у iframe. */
  reloadTick: number;
}

export const useSiteBrowser = create<SiteState>(() => ({
  open: false,
  url: '',
  title: '',
  source: 'none',
  mode: 'proxy',
  html: '',
  loading: false,
  error: '',
  history: [],
  hIndex: -1,
  reloadTick: 0
}));

/** Показать пустую карточку браузера с адресной строкой (кнопка «Сайт» в чате). */
export function showSiteBar(): void {
  useSiteBrowser.setState((s) => ({
    open: true,
    loading: false,
    error: '',
    ...(s.url ? {} : { title: '' })
  }));
}

export interface OpenSiteResult {
  ok: boolean;
  summary: string;
}

function hostTitle(url: string): string {
  return hostOf(url);
}

const SOURCE_HOW: Record<SiteSource, string> = {
  direct: 'напрямую (сайт отдал CORS)',
  server: 'через свой сервер',
  allorigins: 'через прокси allorigins',
  codetabs: 'через прокси codetabs',
  corsproxy: 'через прокси corsproxy',
  reader: 'через прокси-читалку (упрощённый вид)'
};

function directNotice(url: string): string {
  return (
    'открыта напрямую (оригинал): консоль и команды агента недоступны. ' +
    'Чтобы работать через прокси — вызови browser action=open url=' +
    url +
    ' mode=proxy.'
  );
}

/** Открыть сайт в окне браузера в чате. */
export async function openSite(
  rawUrl: string,
  opts: { mode?: SiteMode | 'auto'; push?: boolean } = {}
): Promise<OpenSiteResult> {
  const url = normalizeSiteUrl(rawUrl);
  if (!url) return { ok: false, summary: 'Некорректная ссылка: ' + String(rawUrl ?? '') };
  const st = useSiteBrowser.getState();
  const key = siteFrameKey(url);
  let hist = { history: st.history, hIndex: st.hIndex };
  if (opts.push !== false) {
    const list = st.history.slice(0, st.hIndex + 1);
    if (list[list.length - 1] !== url) list.push(url);
    hist = { history: list, hIndex: list.length - 1 };
  }
  if (opts.mode === 'direct') {
    const title = hostTitle(url);
    useSiteBrowser.setState({
      open: true,
      url,
      title,
      source: 'none',
      mode: 'direct',
      html: '',
      loading: false,
      error: '',
      ...hist,
      reloadTick: st.reloadTick + 1
    });
    markLiveDirect(key, title, directNotice(url));
    return {
      ok: true,
      summary:
        'Открыл сайт ' + url + ' напрямую (оригинал, без прокси). Окно браузера — в чате под перепиской. Консоль и команды агента в этом режиме недоступны; чтобы работать через прокси — browser action=open url=' + url + ' mode=proxy.'
    };
  }
  useSiteBrowser.setState({
    open: true,
    url,
    title: st.url === url && st.mode === 'proxy' ? st.title : hostTitle(url),
    mode: 'proxy',
    loading: true,
    error: '',
    ...hist
  });
  try {
    const fetched = await fetchSiteHtml(url);
    const finalUrl = fetched.finalUrl || url;
    const html = prepareSiteHtml(fetched.html, finalUrl);
    const rawTitle = liveTitle(html);
    const title = rawTitle && rawTitle !== 'Живая страница' ? rawTitle : hostOf(finalUrl);
    const cur = useSiteBrowser.getState();
    if (!cur.open || normalizeSiteUrl(cur.url) !== url) {
      return { ok: true, summary: 'Страница ' + url + ' загружена, но окно уже переключилось на другой адрес.' };
    }
    let extra: { history?: string[]; hIndex?: number } = {};
    if (finalUrl !== url && opts.push !== false) {
      const list = cur.history.slice(0, cur.hIndex + 1);
      if (list[list.length - 1] !== finalUrl) list.push(finalUrl);
      extra = { history: list, hIndex: list.length - 1 };
    }
    useSiteBrowser.setState({
      url: finalUrl,
      html,
      title,
      source: fetched.source,
      loading: false,
      error: '',
      ...extra
    });
    // Даём окну смонтироваться и странице загрузиться, чтобы следующие команды агента
    // (logs, eval, click) попали уже в работающую страницу.
    await whenLiveReady(key, 6000);
    return {
      ok: true,
      summary:
        'Открыл сайт «' + title + '» (' + finalUrl + ') ' + SOURCE_HOW[fetched.source] +
        ' — окно браузера в чате под перепиской. Дальше по нему: browser action=snapshot (кнопки и ссылки), text (что на экране), eval (выполнить JS в странице), click (selector или text; клик по ссылке откроется в этом же окне), logs (консоль и ошибки), reload.'
    };
  } catch (err) {
    const cur = useSiteBrowser.getState();
    const title = hostTitle(url);
    const why = (err as Error)?.message || 'ошибка';
    useSiteBrowser.setState({
      open: true,
      url,
      title,
      source: 'none',
      mode: 'direct',
      html: '',
      loading: false,
      error: 'Прокси не отдали страницу (' + why + ') — открываю оригинал напрямую, без консоли и команд агента.',
      ...hist,
      reloadTick: cur.reloadTick + 1
    });
    markLiveDirect(key, title, 'открыта напрямую (оригинал): прокси не отдали страницу, консоль и команды агента недоступны.');
    return {
      ok: false,
      summary:
        'Не удалось получить HTML через прокси (' + why + ') — открыл сайт ' + url +
        ' напрямую (оригинал, без консоли и команд агента).'
    };
  }
}

/** Переход по ссылке/из адресной строки (добавляет запись в историю). */
export function navigateSite(rawUrl: string): void {
  const url = normalizeSiteUrl(rawUrl);
  if (url) void openSite(url);
}

export function siteBack(): void {
  const st = useSiteBrowser.getState();
  if (st.hIndex <= 0) return;
  const idx = st.hIndex - 1;
  const url = st.history[idx];
  if (!url) return;
  useSiteBrowser.setState({ hIndex: idx });
  void openSite(url, { push: false });
}

export function siteForward(): void {
  const st = useSiteBrowser.getState();
  if (st.hIndex < 0 || st.hIndex >= st.history.length - 1) return;
  const idx = st.hIndex + 1;
  const url = st.history[idx];
  if (!url) return;
  useSiteBrowser.setState({ hIndex: idx });
  void openSite(url, { push: false });
}

export function reloadSite(): void {
  const st = useSiteBrowser.getState();
  if (!st.url) return;
  if (st.mode === 'direct') {
    useSiteBrowser.setState({ reloadTick: st.reloadTick + 1 });
    return;
  }
  if (st.html) {
    // Уже скачанный HTML перезапускаем без похода в сеть.
    useSiteBrowser.setState({ reloadTick: st.reloadTick + 1, error: '' });
    return;
  }
  void openSite(st.url, { push: false });
}

/** Переключить «через прокси» ↔ «оригинал напрямую». */
export async function toggleSiteMode(): Promise<void> {
  const st = useSiteBrowser.getState();
  if (!st.url) return;
  if (st.mode === 'proxy') {
    const key = siteFrameKey(st.url);
    useSiteBrowser.setState({ mode: 'direct', loading: false, error: '', reloadTick: st.reloadTick + 1 });
    const title = st.title || hostTitle(st.url);
    markLiveDirect(key, title, directNotice(st.url));
    return;
  }
  if (st.html) {
    useSiteBrowser.setState({ mode: 'proxy', error: '', reloadTick: st.reloadTick + 1 });
    return;
  }
  await openSite(st.url, { push: false });
}

export function closeSite(): void {
  useSiteBrowser.setState({
    open: false,
    url: '',
    title: '',
    source: 'none',
    mode: 'proxy',
    html: '',
    loading: false,
    error: '',
    history: [],
    hIndex: -1,
    reloadTick: 0
  });
}
