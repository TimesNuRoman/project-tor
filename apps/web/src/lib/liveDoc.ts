import { withHeadSnippet } from './liveBlocks';
import { LIVE_DEV_PROBE } from './liveDev';

/** Песочница живой страницы: скрипты и формы разрешены, доступ к родителю — нет. */
export const LIVE_SANDBOX =
  'allow-scripts allow-forms allow-modals allow-popups allow-downloads allow-pointer-lock';

/** Сторож внутри страницы: после загрузки и изменений говорит чату высоту содержимого. */
const LIVE_PROBE =
  '<script>(function(){var last=-1;function send(){try{var d=document.documentElement,b=document.body;' +
  'var h=Math.max(d?d.scrollHeight:0,b?b.scrollHeight:0,d?d.offsetHeight:0);if(!h||Math.abs(h-last)<2)return;last=h;' +
  "parent.postMessage({__torLive:1,h:h},'*');}catch(e){}}send();window.addEventListener('load',send);" +
  'window.addEventListener("resize",send);setTimeout(send,60);setTimeout(send,400);setTimeout(send,1200);' +
  'window.addEventListener("keydown",function(e){if(e.key==="Escape"){try{parent.postMessage({__torLive:1,esc:1},"*");}catch(err){}}});' +
  'if(window.ResizeObserver){try{var ro=new ResizeObserver(send);if(document.documentElement)ro.observe(document.documentElement);' +
  'if(document.body)ro.observe(document.body);}catch(e){}}})();</scr' +
  'ipt>';

/** Документ для iframe: код страницы + зонд дев-инструментов и сторож высоты. */
export function liveDoc(code: string): string {
  return withHeadSnippet(code, LIVE_DEV_PROBE) + '\n' + LIVE_PROBE;
}
