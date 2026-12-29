// Стили компонентов «Попапы и шторки» кита (kit-popups). Исходник — /workspace/tools/kit-popups.css.
export const KIT_POPUPS_CSS_MARK = '/* mk-popups v1 */';
export const KIT_POPUPS_CSS = `/* mk-popups v1 */
.mk-popups{position:relative;display:block;max-width:760px;margin:0 auto;padding:clamp(20px,3.4vw,30px) clamp(16px,3vw,28px);background:var(--mk-card,#fff);border:1px solid var(--mk-line,#e6eaf1);border-radius:var(--mk-radius,18px);box-shadow:0 8px 28px rgba(20,22,28,.05)}
.mk-popups,.mk-popups *,.mk-popups *::before,.mk-popups *::after{box-sizing:border-box}
.mk-popups [hidden]{display:none!important}
.mk-popups :where(h2,h3,p,ul,li){margin:0}
.mk-popups :where(button){font:inherit;color:inherit}
.mk-pop{max-width:560px}
.mk-tip{max-width:640px}
.mk-toast-demo{max-width:560px}
.mk-sheet-demo{max-width:560px}
.mk-pop-wrap{position:relative;display:inline-block;max-width:100%}
.mk-pop-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:40px;margin:0;padding:10px 18px;border:1px solid var(--mk-line,#e6eaf1);border-radius:999px;background:#fff;font:inherit;font-size:13.5px;font-weight:700;line-height:1.2;color:var(--mk-ink,#14161c);cursor:pointer;transition:background .15s,border-color .15s}
.mk-pop-btn:hover{background:var(--mk-soft,#f4f6fb);border-color:#cfd6e4}
.mk-pop-btn:focus-visible{outline:2px solid var(--mk-accent,#2f5fe0);outline-offset:2px}
.mk-pop-chev{flex:none;display:block;transition:transform .18s}
.mk-pop.is-open .mk-pop-chev,.mk-menu.is-open .mk-pop-chev{transform:rotate(180deg)}

/* --- поповер --- */
.mk-pop-panel{position:absolute;left:0;z-index:40;width:min(300px,calc(100vw - 56px));padding:16px 18px;border:1px solid var(--mk-line,#e6eaf1);border-radius:14px;background:#fff;box-shadow:0 22px 50px -18px rgba(20,22,28,.35)}
.mk-pop-panel--bottom{top:calc(100% + 10px)}
.mk-pop-panel--top{bottom:calc(100% + 10px)}
.mk-pop-panel::before{content:"";position:absolute;left:22px;width:10px;height:10px;background:#fff;border:1px solid var(--mk-line,#e6eaf1);transform:rotate(45deg)}
.mk-pop-panel--bottom::before{top:-6px;border-right:0;border-bottom:0}
.mk-pop-panel--top::before{bottom:-6px;border-left:0;border-top:0}
.mk-pop-title{margin:0 0 6px;padding-right:22px;font-size:15px;font-weight:800;line-height:1.25;letter-spacing:-.01em;color:var(--mk-ink,#14161c)}
.mk-pop-text{margin:0;font-size:13px;line-height:1.5;color:var(--mk-muted,#5f6675)}
.mk-pop-x{position:absolute;top:8px;right:8px;display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;margin:0;padding:0;border:0;border-radius:8px;background:none;font:inherit;font-size:18px;line-height:1;color:var(--mk-muted,#5f6675);cursor:pointer}
.mk-pop-x:hover{background:var(--mk-soft,#f4f6fb);color:var(--mk-ink,#14161c)}
.mk-pop-x:focus-visible{outline:2px solid var(--mk-accent,#2f5fe0);outline-offset:1px}

/* --- меню действий --- */
.mk-menu-panel{padding:6px;width:auto;min-width:200px;max-width:calc(100vw - 56px)}
.mk-menu-panel::before{display:none}
.mk-menu-item{display:block;width:100%;margin:0;padding:9px 12px;border:0;border-radius:9px;background:none;font:inherit;font-size:13.5px;font-weight:600;line-height:1.3;text-align:left;color:var(--mk-ink,#14161c);white-space:nowrap;cursor:pointer}
.mk-menu-item:hover{background:var(--mk-soft,#f4f6fb)}
.mk-menu-item:focus-visible{background:var(--mk-soft,#f4f6fb);outline:none;box-shadow:inset 0 0 0 2px var(--mk-accent,#2f5fe0)}
.mk-menu-item.is-danger{color:#c0384b}
.mk-menu-item.is-danger:hover,.mk-menu-item.is-danger:focus-visible{background:rgba(229,86,106,.1)}
.mk-pop-status{margin:10px 0 0;font-size:13px;font-weight:600;line-height:1.4;color:var(--mk-ink,#14161c)}
.mk-pop-status:empty{display:none}

/* --- всплывающая подсказка --- */
.mk-tip-wrap{position:relative;display:inline-block;max-width:100%}
.mk-tip-btn{display:inline-flex;align-items:center;gap:7px;max-width:100%;margin:0;padding:0 0 2px;border:0;border-bottom:1.5px dashed #9aa3b5;border-radius:0;background:none;font:inherit;font-size:14px;font-weight:700;line-height:1.5;text-align:left;color:var(--mk-ink,#14161c);cursor:help}
.mk-tip-btn:focus-visible{outline:2px solid var(--mk-accent,#2f5fe0);outline-offset:3px;border-radius:4px}
.mk-tip-ico{flex:none;display:inline-flex;align-items:center;justify-content:center;width:17px;height:17px;border-radius:50%;background:var(--mk-soft,#eef1f7);font-size:11px;font-weight:800;line-height:1;color:var(--mk-muted,#5f6675)}
.mk-tip-bubble{position:absolute;left:0;z-index:45;width:max-content;max-width:min(260px,calc(100vw - 56px));padding:10px 13px;border-radius:12px;background:#14161c;font-size:12.5px;font-weight:500;line-height:1.45;color:#fff;box-shadow:0 16px 36px -12px rgba(8,10,16,.5)}
.mk-tip-bubble--bottom{top:calc(100% + 10px)}
.mk-tip-bubble--top{bottom:calc(100% + 10px)}
.mk-tip-bubble::before{content:"";position:absolute;left:20px;width:9px;height:9px;background:#14161c;transform:rotate(45deg)}
.mk-tip-bubble--bottom::before{top:-4px}
.mk-tip-bubble--top::before{bottom:-4px}

/* --- тост-уведомление --- */
.mk-toast{position:fixed;z-index:9994;display:flex;align-items:flex-start;gap:10px;width:min(360px,calc(100vw - 24px));margin:0;padding:13px 14px;border-radius:14px;background:#14161c;font-size:13.5px;line-height:1.45;color:#fff;box-shadow:0 20px 46px -14px rgba(8,10,16,.55);opacity:0;transform:translateY(14px);transition:transform .22s cubic-bezier(.2,.7,.2,1),opacity .2s}
.mk-toast.is-in{transform:translateY(0);opacity:1}
.mk-toast--br{right:16px;bottom:16px}
.mk-toast--bc{left:50%;bottom:16px;transform:translate(-50%,14px)}
.mk-toast--bc.is-in{transform:translate(-50%,0)}
.mk-toast-ico{flex:none;display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;margin-top:1px;border-radius:50%}
.mk-toast--ok .mk-toast-ico{background:#1f9d61;color:#fff}
.mk-toast--err .mk-toast-ico{background:#d6455a;color:#fff}
.mk-toast--info .mk-toast-ico{background:#2f5fe0;color:#fff}
.mk-toast-text{flex:1 1 auto;min-width:0;font-weight:600;overflow-wrap:anywhere}
.mk-toast-x{flex:none;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;margin:0;padding:0;border:0;border-radius:8px;background:none;font:inherit;font-size:18px;line-height:1;color:rgba(255,255,255,.75);cursor:pointer}
.mk-toast-x:hover{background:rgba(255,255,255,.14);color:#fff}
.mk-toast-x:focus-visible{outline:2px solid #fff;outline-offset:1px}

/* --- нижняя шторка --- */
.mk-sheet-scrim{position:fixed;inset:0;z-index:9995;background:rgba(8,10,16,.55);opacity:0;transition:opacity .25s}
.mk-sheet-scrim.is-open{opacity:1}
.mk-sheet{position:fixed;left:50%;bottom:0;z-index:9996;display:flex;flex-direction:column;width:min(540px,100vw);max-height:82vh;max-height:82dvh;margin:0;padding:0;border-radius:22px 22px 0 0;background:#fff;color:var(--mk-ink,#14161c);box-shadow:0 -24px 60px -18px rgba(8,10,16,.45);transform:translate(-50%,calc(100% + var(--mk-drag,0px)));transition:transform .3s cubic-bezier(.2,.8,.2,1)}
.mk-sheet.is-open{transform:translate(-50%,var(--mk-drag,0px))}
.mk-sheet-grab{flex:none;display:flex;align-items:center;justify-content:center;height:26px;cursor:grab;touch-action:none}
.mk-sheet-grab span{display:block;width:40px;height:4px;border-radius:999px;background:#cfd5df}
.mk-sheet-grab:active{cursor:grabbing}
.mk-sheet-head{flex:none;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:2px 20px 10px}
.mk-sheet-title{margin:0;font-size:18px;font-weight:800;line-height:1.2;letter-spacing:-.015em;color:var(--mk-ink,#14161c)}
.mk-sheet-x{flex:none;display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;margin:0;padding:0;border:0;border-radius:50%;background:var(--mk-soft,#f4f6fb);font:inherit;font-size:20px;line-height:1;color:var(--mk-ink,#14161c);cursor:pointer}
.mk-sheet-x:hover{background:#e8ecf4}
.mk-sheet-x:focus-visible{outline:2px solid var(--mk-accent,#2f5fe0);outline-offset:2px}
.mk-sheet-body{flex:1 1 auto;min-height:0;overflow-y:auto;padding:0 20px 4px;-webkit-overflow-scrolling:touch}
.mk-sheet-text{margin:0;font-size:13.5px;line-height:1.55;color:var(--mk-muted,#5f6675)}
.mk-sheet-list{display:flex;flex-direction:column;gap:8px;margin:12px 0 0;padding:0;list-style:none}
.mk-sheet-list li{position:relative;margin:0;padding:10px 12px 10px 30px;border:1px solid var(--mk-line,#e6eaf1);border-radius:12px;background:var(--mk-soft,#f7f9fc);font-size:13.5px;font-weight:600;line-height:1.4;color:var(--mk-ink,#14161c)}
.mk-sheet-list li::before{content:"";position:absolute;left:12px;top:50%;width:8px;height:8px;margin-top:-4px;border-radius:50%;background:var(--mk-accent,#2f5fe0)}
.mk-sheet-foot{flex:none;display:flex;gap:10px;padding:14px 20px calc(16px + env(safe-area-inset-bottom,0px))}
.mk-sheet-ok{flex:1 1 auto;display:inline-flex;align-items:center;justify-content:center;height:44px;margin:0;padding:0 20px;border:0;border-radius:12px;background:var(--mk-accent,#2f5fe0);font:inherit;font-size:14px;font-weight:700;color:#fff;cursor:pointer}
.mk-sheet-ok:hover{filter:brightness(1.06)}
.mk-sheet-ok:focus-visible{outline:2px solid var(--mk-ink,#14161c);outline-offset:2px}

/* --- вспомогательные: шапка, подпись, ряд кнопок --- */
.mk-pop-head{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:6px 14px;margin-bottom:8px}
.mk-pop-head .mk-pop-title{margin:0;padding-right:0}
.mk-pop-sub{font-size:12.5px;font-weight:600;color:var(--mk-muted,#5f6675);white-space:nowrap;font-variant-numeric:tabular-nums}
.mk-pop-act{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}
.mk-pop-text+.mk-pop-act{margin-top:12px}

@media (prefers-reduced-motion:reduce){
  .mk-pop-btn,.mk-pop-chev,.mk-toast,.mk-sheet-scrim,.mk-sheet{transition:none}
}
/* --- адаптивность: блок тянется по ширине вёрстки --- */
.mk-popups,.mk-pop,.mk-tip,.mk-toast-demo,.mk-sheet-demo{max-width:none;width:100%;margin-left:0;margin-right:0}
.mk-popups{padding:clamp(18px,2.8%,30px) clamp(14px,2.4%,28px)}`;
