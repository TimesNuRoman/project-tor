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
