/**
 * Дев-инструменты живых страниц в чате.
 *
 * Страница из блока html живёт в iframe-песочнице, поэтому родитель не может
 * читать её DOM напрямую. Внутрь страницы добавляется зонд (LIVE_DEV_PROBE):
 * он пересылает в чат console.log/warn/error, JS-ошибки и unhandledrejection,
 * а также принимает команды от агента (eval, click, type, чтение DOM…).
 * Здесь — реестр страниц, их консоль и инструмент агента `browser`.
 */

export type DevLogKind = 'log' | 'info' | 'warn' | 'error' | 'debug';

export interface DevLogEntry {
  id: number;
  at: number;
  kind: DevLogKind;
  text: string;
}

export interface LiveReply {
  ok: boolean;
  result?: string;
  error?: string;
}

/** Зонд страницы: консоль, ошибки и приём команд. */
export const LIVE_DEV_PROBE =
  '<script>(function(){' +
  'if(window.__torDevHooked)return;window.__torDevHooked=1;' +
  // В песочнице без своего origin localStorage бросает SecurityError — подменяем
  // на память, чтобы скрипты страницы (чем бы они ни пользовались) не падали.
  'function __shim(){var d={};var s={getItem:function(k){k=String(k);return Object.prototype.hasOwnProperty.call(d,k)?d[k]:null;},setItem:function(k,v){d[String(k)]=String(v);},removeItem:function(k){delete d[String(k)];},clear:function(){d={};},key:function(i){var ks=Object.keys(d);return i>=0&&i<ks.length?ks[i]:null;}};try{Object.defineProperty(s,"length",{get:function(){return Object.keys(d).length;}});}catch(e){}return s;}' +
  'try{var __ls=window.localStorage;if(!__ls)throw new Error("no");__ls.getItem("__tor");}catch(e){try{Object.defineProperty(window,"localStorage",{configurable:true,value:__shim()});}catch(e1){}try{Object.defineProperty(window,"sessionStorage",{configurable:true,value:__shim()});}catch(e2){}}' +
  'function ser(v){try{' +
    'if(v===undefined)return "undefined";if(v===null)return "null";' +
    'var t=typeof v;' +
    'if(t==="string")return v.length>6000?v.slice(0,6000)+"…":v;' +
    'if(t==="number"||t==="boolean")return String(v);' +
    'if(t==="function")return "[function "+(v.name||"")+"]";' +
    'if(v instanceof Error)return v.name+": "+v.message;' +
    'var s=JSON.stringify(v);return s&&s.length>6000?s.slice(0,6000)+"…":s;' +
  '}catch(e){try{return String(v);}catch(e2){return "?";}}}' +
  'function ws(s){var out="",prev=false;for(var i=0;i<s.length;i++){var ch=s.charCodeAt(i);if(ch<=32){prev=true;}else{if(prev&&out)out+=" ";out+=s.charAt(i);prev=false;}}return out;}' +
  'function sendDev(o){try{parent.postMessage({__torLive:1,dev:o},"*");}catch(e){}}' +
  'function cap(k,args){try{var parts=[];for(var i=0;i<args.length;i++)parts.push(ser(args[i]));var t=parts.join(" ");sendDev({k:k,t:t.length>2000?t.slice(0,2000)+"…":t});}catch(e){}}' +
  'var c=window.console||{};var kinds=["log","info","warn","error","debug"];' +
  'for(var ki=0;ki<kinds.length;ki++){(function(k){var orig=c[k];if(typeof orig!=="function")return;c[k]=function(){cap(k,arguments);try{return orig.apply(c,arguments);}catch(e){}};})(kinds[ki]);}' +
  'window.addEventListener("error",function(e){var f=String(e.filename||"").split("/").pop();sendDev({k:"error",t:"JS error: "+(e.message||"ошибка")+(f?" ("+f+":"+e.lineno+":"+e.colno+")":"")});});' +
  'window.addEventListener("unhandledrejection",function(e){var r=e&&e.reason;sendDev({k:"error",t:"Promise: "+(r&&r.message?r.name+": "+r.message:ser(r))});});' +
  'window.addEventListener("message",function(ev){var d=ev&&ev.data;if(!d||d.__torDev!==1||!d.id)return;var id=d.id;' +
  'function rep(ok,val){try{parent.postMessage({__torDev:1,id:id,ok:ok,result:val},"*");}catch(e){}}' +
  'function repErr(err){rep(false,(err&&err.message)||String(err));}' +
  'try{var cmd=d.cmd;' +
  'if(cmd==="eval"){var r=eval(d.code);if(r&&typeof r.then==="function"){r.then(function(v){rep(true,ser(v));},function(e){repErr(e);});}else{rep(true,ser(r));}}' +
  'else if(cmd==="snapshot"){var els=document.querySelectorAll("button,a,input,select,textarea,[role=button],[onclick],[tabindex]");var out=[];for(var i=0;i<els.length&&i<80;i++){var el=els[i];var rc=el.getBoundingClientRect();out.push({tag:String(el.tagName||"").toLowerCase(),id:el.id||"",cls:String(el.className||"").slice(0,48),text:ws(String(el.innerText||el.value||el.getAttribute("aria-label")||"")).trim().slice(0,80),x:Math.round(rc.left+rc.width/2),y:Math.round(rc.top+rc.height/2),w:Math.round(rc.width),h:Math.round(rc.height)});}rep(true,JSON.stringify(out));}' +
  'else if(cmd==="text"){var te=d.sel?document.querySelector(d.sel):document.body;rep(true,ser(te?(te.innerText||""):""));}' +
  'else if(cmd==="html"){var he=d.sel?document.querySelector(d.sel):document.body;rep(true,ser(he?(d.sel?he.outerHTML:he.innerHTML):""));}' +
  'else if(cmd==="click"){var el2=null;if(d.sel){el2=document.querySelector(d.sel);}else if(d.text){var want=String(d.text).toLowerCase();var all=document.querySelectorAll("button,a,[role=button],input,label,[onclick]");for(var j=0;j<all.length;j++){var tx=ws(String(all[j].innerText||all[j].value||all[j].getAttribute("aria-label")||"")).trim();if(tx&&tx.toLowerCase().indexOf(want)>=0){el2=all[j];break;}}}if(!el2){repErr("Элемент не найден: "+(d.sel||d.text));return;}if(el2.scrollIntoView)el2.scrollIntoView({block:"center"});var desc="click: "+el2.tagName+(el2.id?"#"+el2.id:"")+" «"+ws(String(el2.innerText||el2.value||"")).trim().slice(0,50)+"»";var a2=(window.__torSiteMode&&el2.closest)?el2.closest("a[href]"):null;var nh="";if(a2){var rawH=a2.getAttribute("href")||"";if(rawH&&rawH.charAt(0)!=="#"&&!/^javascript:/i.test(rawH)){try{var u2=new URL(a2.href,document.baseURI).href;if(/^https?:/i.test(u2))nh=u2;}catch(e3){}}}if(nh){rep(true,desc+" → переход "+nh);setTimeout(function(){try{parent.postMessage({__torLive:1,nav:nh},"*");}catch(e4){}},40);return;}try{el2.click();}catch(e){repErr(e);return;}rep(true,desc);}' +
  'else if(cmd==="clickAt"){var tgt=document.elementFromPoint(Number(d.x),Number(d.y));if(!tgt){repErr("В точке ("+d.x+","+d.y+") нет элемента");return;}var cts=["pointerdown","mousedown","pointerup","mouseup","click"];for(var ci=0;ci<cts.length;ci++){try{tgt.dispatchEvent(new MouseEvent(cts[ci],{bubbles:true,cancelable:true,view:window,clientX:Number(d.x),clientY:Number(d.y)}));}catch(e){}}rep(true,"clickAt "+d.x+","+d.y+": "+tgt.tagName);}' +
  'else if(cmd==="type"){var fld=d.sel?document.querySelector(d.sel):document.activeElement;if(!fld){repErr("Поле не найдено: "+(d.sel||"activeElement"));return;}if(fld.focus)fld.focus();if("value" in fld){fld.value=String(d.value==null?"":d.value);}else{fld.textContent=String(d.value==null?"":d.value);}try{fld.dispatchEvent(new Event("input",{bubbles:true}));fld.dispatchEvent(new Event("change",{bubbles:true}));}catch(e){}rep(true,"type: "+fld.tagName+(fld.id?"#"+fld.id:""));}' +
  'else if(cmd==="key"){var kel=d.sel?document.querySelector(d.sel):(document.body||window);if(!kel){repErr("Элемент не найден");return;}if(kel.focus)kel.focus();var kts=["keydown","keypress","keyup"];for(var kt=0;kt<kts.length;kt++){try{kel.dispatchEvent(new KeyboardEvent(kts[kt],{key:String(d.key||""),bubbles:true,cancelable:true}));}catch(e){}}rep(true,"key: "+d.key);}' +
  'else if(cmd==="wait"){setTimeout(function(){rep(true,"ok");},Math.max(0,Math.min(5000,Number(d.ms)||0)));}' +
  'else{repErr("Неизвестная команда: "+cmd);}' +
  '}catch(e){repErr(e);}});' +
  'function __ready(){try{parent.postMessage({__torLive:1,ready:1},"*");}catch(e){}}' +
  'if(document.readyState==="complete"){setTimeout(__ready,30);}else{window.addEventListener("load",function(){__ready();});setTimeout(__ready,2500);}' +
  // Для сайта, открытого в чате (окно браузера): ссылки и GET-формы ведём
  // через родителя, чтобы страница открывалась заново через прокси и зонд не терялся.
  'document.addEventListener("click",function(e){if(!window.__torSiteMode)return;var a=e.target&&e.target.closest?e.target.closest("a[href]"):null;if(!a)return;var raw=a.getAttribute("href")||"";if(!raw||raw.charAt(0)==="#")return;if(/^javascript:/i.test(raw))return;var href="";try{href=new URL(a.href,document.baseURI).href;}catch(err){return;}if(!/^https?:/i.test(href))return;e.preventDefault();e.stopPropagation();setTimeout(function(){try{parent.postMessage({__torLive:1,nav:href},"*");}catch(err2){}},40);},true);' +
  'document.addEventListener("submit",function(e){if(!window.__torSiteMode)return;var f=e.target;if(!f||String(f.tagName||"").toUpperCase()!=="FORM")return;var m=String(f.method||"get").toLowerCase();if(m!=="get"){e.preventDefault();sendDev({k:"warn",t:"Форма с method=post не отправляется в этом просмотре (сайт открыт через прокси)."});return;}try{var u=new URL(f.getAttribute("action")||document.baseURI,document.baseURI);var fd=new FormData(f);fd.forEach(function(v,k){if(typeof v==="string")u.searchParams.set(k,v);});e.preventDefault();setTimeout(function(){try{parent.postMessage({__torLive:1,nav:u.href},"*");}catch(err2){}},40);}catch(err){}},true);' +
  '})();</scr' + 'ipt>';

interface FrameRec {
  key: string;
  title: string;
  code: string;
  frame: HTMLIFrameElement | null;
  reload: (() => void) | null;
  logs: DevLogEntry[];
  listeners: Set<() => void>;
  /** Почему страницу нельзя щупать инструментом (например, открыта напрямую оригиналом). */
  blocked?: string;
  /** Зонд сообщил, что страница загрузилась. */
  ready?: boolean;
}

const RECS = new Map<string, FrameRec>();
const PENDING = new Map<number, { resolve: (r: LiveReply) => void; timer: ReturnType<typeof setTimeout> }>();
let reqSeq = 1;
let logSeq = 1;
const LOG_MAX = 200;

/** Короткий ключ страницы по её коду (одинаковый html → одна запись). */
export function liveKey(code: string): string {
  let h = 5381;
  for (let i = 0; i < code.length; i++) h = ((h << 5) + h + code.charCodeAt(i)) | 0;
  return 'lv' + (h >>> 0).toString(36);
}

export function liveTitle(code: string): string {
  const t = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(code);
  const h = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(code);
  const raw = (t && t[1]) || (h && h[1]) || '';
  const s = raw.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  return s ? s.slice(0, 60) : 'Живая страница';
}

function ensureRec(key: string, code = ''): FrameRec {
  let rec = RECS.get(key);
  if (!rec) {
    rec = { key, title: liveTitle(code), code, frame: null, reload: null, logs: [], listeners: new Set() };
    RECS.set(key, rec);
  }
  return rec;
}

/** Регистрирует смонтированный iframe как «открытую» страницу. */
export function registerLiveFrame(
  key: string,
  code: string,
  frame: HTMLIFrameElement,
  reload: () => void
): () => void {
  const rec = ensureRec(key, code);
  rec.code = code;
  rec.title = liveTitle(code);
  rec.frame = frame;
  rec.reload = reload;
  rec.blocked = undefined;
  rec.ready = false;
  RECS.delete(key);
  RECS.set(key, rec);
  return () => {
    if (rec.frame === frame) {
      rec.frame = null;
      rec.reload = null;
    }
  };
}

export function subscribeLive(key: string, code: string, cb: () => void): () => void {
  const rec = ensureRec(key, code);
  rec.listeners.add(cb);
  return () => {
    rec.listeners.delete(cb);
  };
}

export function getLiveLogs(key: string): DevLogEntry[] {
  return RECS.get(key)?.logs ?? [];
}

function notify(rec: FrameRec): void {
  for (const cb of Array.from(rec.listeners)) {
    try {
      cb();
    } catch {
      /* подписчик не должен ломать приём логов */
    }
  }
}

function pushLiveLog(key: string, kind: DevLogKind, text: string): void {
  const rec = ensureRec(key);
  rec.logs.push({ id: logSeq++, at: Date.now(), kind, text: String(text ?? '').slice(0, 2000) });
  if (rec.logs.length > LOG_MAX) rec.logs.splice(0, rec.logs.length - LOG_MAX);
  notify(rec);
}

/** Страница открыта напрямую (оригиналом, без прокси): консоль и команды недоступны. */
export function markLiveDirect(key: string, title: string, notice: string): void {
  const rec = ensureRec(key);
  rec.title = title || 'Сайт';
  rec.frame = null;
  rec.reload = null;
  rec.blocked = notice;
  pushLiveLog(key, 'info', notice);
}

/** Ждём, пока страница в окне загрузится (зонд пришлёт «ready»). */
export function whenLiveReady(key: string, timeoutMs = 5000): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const started = Date.now();
    const tick = () => {
      const rec = RECS.get(key);
      if (rec && rec.frame && rec.ready) {
        resolve(true);
        return;
      }
      if (Date.now() - started >= timeoutMs) {
        resolve(false);
        return;
      }
      setTimeout(tick, 60);
    };
    tick();
  });
}

export function clearLiveLogs(key: string): void {
  const rec = RECS.get(key);
  if (!rec) return;
  rec.logs = [];
  notify(rec);
}

/** Сообщения из iframe: вывод консоли/ошибки и ответы на команды. */
export function receiveLiveDev(key: string, data: Record<string, unknown> | null | undefined): void {
  if (!data) return;
  if (data.ready) {
    ensureRec(key).ready = true;
    return;
  }
  const dev = data.dev as { k?: string; t?: unknown } | undefined;
  if (dev && typeof dev === 'object') {
    const k = String(dev.k || 'log');
    const kind: DevLogKind = k === 'info' || k === 'warn' || k === 'error' || k === 'debug' ? k : 'log';
    pushLiveLog(key, kind, String(dev.t ?? ''));
    return;
  }
  if (data.__torDev === 1 && typeof data.id === 'number') {
    const p = PENDING.get(data.id);
    if (p) {
      PENDING.delete(data.id);
      clearTimeout(p.timer);
      p.resolve({
        ok: !!data.ok,
        result: data.result == null ? undefined : String(data.result),
        error: data.error == null ? undefined : String(data.error)
      });
    }
  }
}

function sendLiveCommand(
  key: string,
  cmd: string,
  args: Record<string, unknown>,
  timeoutMs: number
): Promise<LiveReply> {
  const rec = RECS.get(key);
  const win = rec?.frame?.contentWindow;
  if (!rec || !win) return Promise.resolve({ ok: false, error: 'страница сейчас не открыта в чате' });
  const id = reqSeq++;
  const onTimeout = timeoutMs + 800;
  return new Promise<LiveReply>((resolve) => {
    const timer = setTimeout(() => {
      PENDING.delete(id);
      resolve({ ok: false, error: 'страница не ответила за ' + onTimeout + ' мс' });
    }, onTimeout);
    PENDING.set(id, { resolve, timer });
    try {
      win.postMessage({ __torDev: 1, id, cmd, ...args }, '*');
    } catch (err) {
      PENDING.delete(id);
      clearTimeout(timer);
      resolve({ ok: false, error: (err as Error)?.message || 'не удалось отправить команду' });
    }
  });
}

function pickRec(target?: string): FrameRec | undefined {
  const all = Array.from(RECS.values());
  const mounted = all.filter((r) => r.frame);
  const withLogs = all.filter((r) => r.frame || r.logs.length);
  let pool = mounted.length ? mounted : withLogs.length ? withLogs : all;
  const t = (target || '').trim().toLowerCase();
  if (t) {
    const hit = pool.filter(
      (r) => r.key === t || r.title.toLowerCase().includes(t) || r.code.toLowerCase().includes(t)
    );
    if (hit.length) pool = hit;
  }
  return pool[pool.length - 1];
}

/** Короткая сводка для системного промпта агента: какие страницы открыты и что в их консоли. */
export function liveDevDigest(): string {
  const list = Array.from(RECS.values()).filter((r) => r.frame || r.logs.length);
  if (!list.length) return '';
  const lines: string[] = [];
  for (const rec of list.slice(-3)) {
    const errs = rec.logs.filter((l) => l.kind === 'error');
    const lastErr = errs[errs.length - 1];
    const last = rec.logs[rec.logs.length - 1];
    const state = rec.frame ? '' : rec.blocked ? ' (открыта напрямую, без дев-инструментов)' : ' (не открыта)';
    let line = '«' + rec.title + '»' + state + ': ошибок ' + errs.length + ', сообщений ' + rec.logs.length;
    if (lastErr) line += '; последняя ошибка: ' + lastErr.text.slice(0, 140);
    else if (last) line += '; последнее в консоли: [' + last.kind + '] ' + last.text.slice(0, 100);
    lines.push(line);
  }
  return (
    '\n\nДев-инструменты живых страниц (консоль браузера в чате): ' +
    lines.join(' | ') +
    '. Вывод консоли, ошибки JS и DOM страницы доступны инструментом browser (action=logs|snapshot|eval|click|type|key|text|html|reload|pages) — проверяй страницу им, а не догадками.'
  ).slice(0, 900);
}

/** Инструмент агента: дев-инструменты живой страницы. */
export const BROWSER_TOOL_SCHEMA = {
  name: 'browser',
  description:
    'Браузер в чате и дев-инструменты страницы: open (открыть сайт в окне браузера под перепиской), read (открыть url и сразу вернуть текст страницы и ссылки — забрать информацию в контекст), text, html, snapshot, eval, click, logs. ' +
    'Действия: open (url; mode=proxy по умолчанию — через прокси, с консолью и командами; mode=direct — оригинал без дев-инструментов), ' +
    'read (url? selector? limit? — открыть и вернуть текст и ссылки), ' +
    'logs (вывод консоли и ошибки), eval (code — JS-выражение, вернёт значение; можно менять DOM/состояние), click (selector или text — надпись на кнопке/ссылке; переход по ссылке откроется в том же окне), ' +
    'clickAt (x, y), type (selector, value), key (key), text (selector?), html (selector?), snapshot (кнопки/поля/ссылки с координатами), reload, pages (какие страницы открыты), clear, wait (ms). ' +
    'target — часть названия/ключа страницы, если открыто несколько.',
  input_schema: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: ['open', 'read', 'logs', 'eval', 'click', 'clickAt', 'type', 'key', 'text', 'html', 'snapshot', 'reload', 'pages', 'clear', 'wait']
      },
      url: { type: 'string', description: 'Адрес сайта для open и read' },
      mode: { type: 'string', enum: ['proxy', 'direct'], description: 'Режим open: proxy (по умолчанию) или direct (оригинал)' },
      selector: { type: 'string', description: 'CSS-селектор элемента' },
      text: { type: 'string', description: 'Надпись на кнопке/ссылке для click' },
      code: { type: 'string', description: 'JS-выражение для eval (выполняется внутри страницы)' },
      value: { type: 'string', description: 'Значение для type' },
      key: { type: 'string', description: 'Клавиша для key, например Enter' },
      x: { type: 'number', description: 'X для clickAt (CSS px внутри страницы)' },
      y: { type: 'number', description: 'Y для clickAt' },
      ms: { type: 'number', description: 'Пауза для wait, мс (до 5000)' },
      target: { type: 'string', description: 'Часть названия или ключ страницы' },
      limit: { type: 'number', description: 'Сколько последних строк консоли вернуть для logs' }
    },
    required: ['action']
  }
};

/** Выполняет действие инструмента browser и возвращает текст для агента. */
export async function runBrowserAction(action: string, input: Record<string, unknown>): Promise<string> {
  const act = String(action || 'logs').toLowerCase();
  const target = input?.target ? String(input.target) : '';
  const rec = pickRec(target);
  if (act === 'pages') {
    const all = Array.from(RECS.values()).filter((r) => r.frame || r.logs.length);
    if (!all.length) return 'Живых страниц в чате пока нет.';
    return all
      .slice(-8)
      .map(
        (r) =>
          '«' + r.title + '» (' + r.key + (r.frame ? ', открыта' : ', не открыта') + '): ошибок ' +
          r.logs.filter((l) => l.kind === 'error').length + ', сообщений ' + r.logs.length
      )
      .join('\n');
  }
  if (!rec) {
    return 'Живая страница не найдена: в чате нет открытой живой страницы (блока html). Сначала отдай страницу блоком html.';
  }
  if (act === 'logs') {
    const limit = Math.max(1, Math.min(100, Number(input?.limit) || 40));
    const list = rec.logs.slice(-limit);
    if (!list.length) return 'Консоль страницы «' + rec.title + '» пуста: ошибок и вывода нет.';
    const errs = rec.logs.filter((l) => l.kind === 'error').length;
    const head = 'Консоль страницы «' + rec.title + '» (ошибок ' + errs + ', сообщений ' + rec.logs.length + '):';
    const body = list.map((l) => '[' + l.kind + '] ' + l.text.slice(0, 400)).join('\n');
    return (head + '\n' + body).slice(0, 4000);
  }
  if (act === 'clear') {
    clearLiveLogs(rec.key);
    return 'Консоль страницы «' + rec.title + '» очищена.';
  }
  if (act === 'reload') {
    if (!rec.frame || !rec.reload) return 'Страница «' + rec.title + '» сейчас не открыта в чате — перезапуск недоступен.';
    rec.reload();
    return 'Страница «' + rec.title + '» перезапущена.';
  }
  if (!rec.frame) {
    if (rec.blocked) return 'Страница «' + rec.title + '» ' + rec.blocked;
    return 'Живая страница «' + rec.title + '» сейчас не открыта на экране в чате (её окно не смонтировано), поэтому действия в ней недоступны.';
  }
  if (act === 'eval' || act === 'js') {
    const code = String(input?.code ?? '').trim();
    if (!code) return 'Для eval нужен параметр code — JS-выражение для выполнения в странице.';
    const r = await sendLiveCommand(rec.key, 'eval', { code }, 4000);
    return r.ok ? 'Результат: ' + String(r.result ?? 'undefined') : 'Ошибка выполнения: ' + (r.error || 'неизвестная ошибка');
  }
  if (act === 'click') {
    const sel = input?.selector ? String(input.selector) : '';
    const txt = input?.text ? String(input.text) : '';
    if (!sel && !txt) return 'Для click нужен selector или text (надпись на кнопке).';
    const r = await sendLiveCommand(rec.key, 'click', { sel, text: txt }, 4000);
    return r.ok ? 'Клик выполнен: ' + String(r.result ?? '') : 'Клик не удался: ' + (r.error || 'элемент не найден');
  }
  if (act === 'clickat') {
    const r = await sendLiveCommand(rec.key, 'clickAt', { x: Number(input?.x), y: Number(input?.y) }, 4000);
    return r.ok ? 'Клик по координатам выполнен: ' + String(r.result ?? '') : 'Клик не удался: ' + (r.error || '');
  }
  if (act === 'type') {
    const sel = input?.selector ? String(input.selector) : '';
    const value = input?.value == null ? '' : String(input.value);
    const r = await sendLiveCommand(rec.key, 'type', { sel, value }, 4000);
    return r.ok ? 'Ввод выполнен: ' + String(r.result ?? '') : 'Ввод не удался: ' + (r.error || 'поле не найдено');
  }
  if (act === 'key') {
    const k = String(input?.key ?? '');
    if (!k) return 'Для key нужен параметр key (например, Enter).';
    const r = await sendLiveCommand(rec.key, 'key', { key: k, sel: input?.selector ? String(input.selector) : '' }, 4000);
    return r.ok ? 'Клавиша отправлена: ' + String(r.result ?? '') : 'Клавиша не отправлена: ' + (r.error || '');
  }
  if (act === 'text' || act === 'html') {
    const r = await sendLiveCommand(rec.key, act, { sel: input?.selector ? String(input.selector) : '' }, 4000);
    if (!r.ok) return 'Не удалось прочитать ' + act + ': ' + (r.error || '');
    const v = String(r.result ?? '');
    const cut = v.length > 3000 ? v.slice(0, 3000) + '\n… (обрезано, всего ' + v.length + ' символов)' : v;
    return (act === 'text' ? 'Текст страницы' : 'HTML страницы') + (input?.selector ? ' (' + String(input.selector) + ')' : '') + ':\n' + cut;
  }
  if (act === 'snapshot') {
    const r = await sendLiveCommand(rec.key, 'snapshot', {}, 4000);
    if (!r.ok) return 'Не удалось снять снимок элементов: ' + (r.error || '');
    return 'Интерактивные элементы страницы «' + rec.title + '» (координаты внутри страницы, CSS px):\n' + String(r.result ?? '[]').slice(0, 4000);
  }
  if (act === 'wait') {
    const ms = Math.max(0, Math.min(5000, Number(input?.ms) || 300));
    const r = await sendLiveCommand(rec.key, 'wait', { ms }, ms + 1500);
    return r.ok ? 'Подождали ' + ms + ' мс.' : 'Пауза не удалась: ' + (r.error || '');
  }
  return 'Неизвестное действие browser: ' + act + '. Доступно: open, read, logs, eval, click, clickAt, type, key, text, html, snapshot, reload, pages, clear, wait.';
}
