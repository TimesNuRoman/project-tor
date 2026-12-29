// Стили модулей «3D и AR» кита (mk-xr). Исходник — /workspace/tools/kit-xr.css.
export const KIT_XR_CSS_MARK = '/* mk-xr v1 */';
export const KIT_XR_CSS = `/* mk-xr v1 */
.mk-xr{display:block;max-width:1040px;margin:0 auto;padding:clamp(20px,3.4vw,34px) clamp(16px,3vw,30px);background:var(--mk-card,#fff);border:1px solid var(--mk-line,#e6eaf1);border-radius:var(--mk-radius,20px);box-shadow:0 8px 28px rgba(20,22,28,.05);color:var(--mk-ink,#14161c);font-family:var(--mk-font,inherit);-webkit-font-smoothing:antialiased}
.mk-xr *,.mk-xr *::before,.mk-xr *::after{box-sizing:border-box}
.mk-xr [hidden]{display:none!important}
.mk-xr :where(h2,h3,p,ul){margin:0}
.mk-xr ul{list-style:none;padding:0}
.mk-xr img{display:block;max-width:100%}
.mk-xr-head{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:6px 14px;margin-bottom:16px}
.mk-xr-title{margin:0;font-size:clamp(19px,2.4vw,24px);line-height:1.15;font-weight:800;letter-spacing:-.02em;color:var(--mk-ink,#14161c)}
.mk-xr-sub{font-size:12.5px;font-weight:600;color:var(--mk-muted,#5f6675);white-space:nowrap}
.mk-xr-badge{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;background:var(--mk-soft,#f4f6fb);border:1px solid var(--mk-line,#e6eaf1);font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;line-height:1.3;color:var(--mk-muted,#5f6675)}
.mk-xr-badge::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--mk-accent,#2f5fe0)}
.mk-xr-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;padding:10px 16px;border:1px solid var(--mk-line,#dbe1ec);border-radius:999px;background:var(--mk-card,#fff);color:var(--mk-ink,#14161c);font:inherit;font-size:13px;font-weight:700;line-height:1;cursor:pointer;text-decoration:none;transition:border-color .18s,color .18s,background .18s}
.mk-xr-btn:hover{border-color:var(--mk-accent,#2f5fe0);color:var(--mk-accent,#2f5fe0)}
.mk-xr-btn--main{border-color:transparent;background:var(--mk-accent,#2f5fe0);color:#fff}
.mk-xr-btn--main:hover{color:#fff;filter:brightness(1.08)}
.mk-xr-btn svg{display:block}
.mk-xr-tools{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:12px}
.mk-xr-hint{margin-top:8px;font-size:12.5px;line-height:1.45;color:var(--mk-muted,#5f6675)}
.mk-xr-stagebox{position:relative;overflow:hidden;border-radius:calc(var(--mk-radius,18px) - 2px);background:radial-gradient(circle at 50% 36%,#eef2f9,#dbe2ee 82%);min-height:var(--mk-xr-h,360px);touch-action:none;-webkit-user-select:none;user-select:none}

/* --- 3D-просмотр модели (model-viewer) --- */
.mk-xrv-stage{background:radial-gradient(circle at 50% 34%,#1d2433,#0b0d12 78%)}
.mk-xrv-stage model-viewer{display:block;width:100%;height:var(--mk-xr-h,360px);min-height:inherit;background:transparent;--poster-color:transparent;--progress-bar-color:var(--mk-accent,#2f5fe0);--progress-bar-height:2px}
.mk-xrv-fallback{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:16px;text-align:center;font-size:13px;font-weight:600;line-height:1.5;color:rgba(255,255,255,.78);background:radial-gradient(circle at 50% 34%,#1d2433,#0b0d12 78%)}
.mk-xrv-fallback img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.55}
.mk-xrv-fallback span{position:relative;z-index:1;padding:8px 12px;border-radius:10px;background:rgba(6,8,14,.62)}
.mk-xrv-stage.is-loaded .mk-xrv-fallback{display:none}
.mk-xr-ar-slot{position:absolute;right:12px;bottom:12px;z-index:2}

/* --- CSS-3D куб с фото --- */
.mk-xrc-stage{display:flex;align-items:center;justify-content:center;perspective:1100px;cursor:grab}
.mk-xrc-stage:active{cursor:grabbing}
.mk-xrc-scene{position:relative;width:var(--mk-xrc-size,170px);height:var(--mk-xrc-size,170px);transform-style:preserve-3d}
.mk-xrc-cube{position:absolute;inset:0;transform-style:preserve-3d;will-change:transform}
.mk-xrc-face{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;overflow:hidden;border-radius:12px;background:#fff;box-shadow:inset 0 0 0 1px rgba(20,22,28,.08);backface-visibility:hidden}
.mk-xrc-face img{width:100%;height:100%;object-fit:cover}
.mk-xrc-face[data-face="front"]{transform:translateZ(calc(var(--mk-xrc-size,170px) / 2))}
.mk-xrc-face[data-face="back"]{transform:rotateY(180deg) translateZ(calc(var(--mk-xrc-size,170px) / 2))}
.mk-xrc-face[data-face="right"]{transform:rotateY(90deg) translateZ(calc(var(--mk-xrc-size,170px) / 2))}
.mk-xrc-face[data-face="left"]{transform:rotateY(-90deg) translateZ(calc(var(--mk-xrc-size,170px) / 2))}
.mk-xrc-face[data-face="top"]{transform:rotateX(90deg) translateZ(calc(var(--mk-xrc-size,170px) / 2))}
.mk-xrc-face[data-face="bottom"]{transform:rotateX(-90deg) translateZ(calc(var(--mk-xrc-size,170px) / 2))}
.mk-xrc-shadow{position:absolute;left:50%;bottom:14%;width:calc(var(--mk-xrc-size,170px) * 1.35);height:26px;margin-left:calc(var(--mk-xrc-size,170px) * -0.675);border-radius:50%;background:rgba(15,20,35,.2);filter:blur(11px);pointer-events:none}
.mk-xrc-stage.is-drag .mk-xrc-shadow{opacity:.55}

/* --- 3D-карусель фото --- */
.mk-c3d-stage{display:flex;align-items:center;justify-content:center;perspective:1000px;min-height:var(--mk-c3d-stage,320px);cursor:grab}
.mk-c3d-stage:active{cursor:grabbing}
.mk-c3d-ring{position:relative;width:var(--mk-c3d-w,180px);height:var(--mk-c3d-h,230px);transform-style:preserve-3d;will-change:transform}
.mk-c3d-card{position:absolute;inset:0;display:flex;flex-direction:column;overflow:hidden;border-radius:16px;background:#fff;box-shadow:0 16px 36px rgba(12,18,34,.2);font-size:12px}
.mk-c3d-card img{width:100%;height:100%;object-fit:cover;flex:1 1 auto}
.mk-c3d-cap{flex:none;padding:8px 10px;font-size:12px;font-weight:700;line-height:1.25;color:var(--mk-ink,#14161c);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mk-c3d-stage.is-flat .mk-c3d-ring{transform:none!important}
.mk-c3d-nav{display:flex;align-items:center;justify-content:center;gap:10px;margin-top:12px}

/* --- AR: примерить в интерьере --- */
.mk-arroom-stage{aspect-ratio:4/3;background:#0b0d12;cursor:default}
.mk-arroom-photo{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;-webkit-user-drag:none;user-drag:none;pointer-events:none}
.mk-arroom-obj{position:absolute;left:50%;top:64%;width:var(--mk-arroom-w,28%);transform:translate(-50%,-100%);cursor:grab;touch-action:none;will-change:transform,left,top;-webkit-user-drag:none}
.mk-arroom-obj:active{cursor:grabbing}
.mk-arroom-obj img{width:100%;height:auto;border-radius:12px;pointer-events:none;-webkit-user-drag:none}
.mk-arroom-obj::after{content:"";position:absolute;left:10%;right:10%;bottom:-8%;height:14px;border-radius:50%;background:rgba(8,10,16,.34);filter:blur(7px);z-index:-1}
.mk-arroom-obj.is-photo img{border-radius:16px;box-shadow:0 18px 38px rgba(8,10,16,.35)}
.mk-arroom-hud{position:absolute;left:12px;top:12px;z-index:2;display:inline-flex;align-items:center;gap:6px;padding:6px 11px;border-radius:999px;background:rgba(8,10,16,.62);color:#fff;font-size:11.5px;font-weight:700;letter-spacing:.02em;-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}
.mk-arroom-hud::before{content:"";width:7px;height:7px;border-radius:50%;background:#5be49b;box-shadow:0 0 0 3px rgba(91,228,155,.25)}

/* --- AR-витрина --- */
.mk-ars-stage{background:radial-gradient(circle at 50% 34%,#1d2433,#0b0d12 78%);min-height:var(--mk-xr-h,380px)}
.mk-ars-stage model-viewer{display:block;width:100%;height:var(--mk-xr-h,380px);background:transparent;--poster-color:transparent}
.mk-ars-bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin-top:14px}
.mk-ars-status{font-size:12.5px;line-height:1.4;color:var(--mk-muted,#5f6675)}
.mk-ars-status.is-ok{color:#12804f;font-weight:700}
.mk-ars-status.is-no{color:#a86700;font-weight:600}
.mk-ars-steps{margin-top:12px;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(180px,100%),1fr));gap:10px}
.mk-ars-step{padding:11px 13px;border:1px solid var(--mk-line,#e6eaf1);border-radius:12px;background:var(--mk-soft,#f4f6fb);font-size:12.5px;line-height:1.45;color:var(--mk-ink,#14161c)}
.mk-ars-step b{display:block;margin-bottom:2px;font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--mk-muted,#5f6675)}

.mk-xr.mk-xr-cube,.mk-xr.mk-xr-carousel,.mk-xr.mk-xr-arroom,.mk-xr.mk-xr-arstage{container-type:inline-size}
@media (max-width:560px){
  .mk-xr .mk-xr-head{flex-direction:column}
  .mk-xr .mk-xrc-stage{min-height:300px}
  .mk-xr .mk-xrc-scene{--mk-xrc-size:132px}
  .mk-xr .mk-c3d-stage{min-height:270px}
}
@media (prefers-reduced-motion:reduce){
  .mk-xr-btn{transition:none}
}
/* --- адаптивность: блок тянется по ширине вёрстки --- */
.mk-xr{max-width:none;width:100%;margin-left:0;margin-right:0;padding:clamp(18px,2.4%,34px) clamp(14px,2.2%,30px)}`;
