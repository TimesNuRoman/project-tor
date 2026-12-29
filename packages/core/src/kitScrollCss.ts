// Стили эффектов прокрутки кита (mk-scroll). Исходник — /workspace/tools/kit-scroll.css.
export const KIT_SCROLL_CSS_MARK = '/* mk-scroll v1 */';
export const KIT_SCROLL_CSS = `/* mk-scroll v1 */
.mk-scroll{display:block;max-width:1040px;margin:0 auto;padding:clamp(20px,3.4vw,34px) clamp(16px,3vw,30px);background:var(--mk-card,#fff);border:1px solid var(--mk-line,#e6eaf1);border-radius:var(--mk-radius,20px);box-shadow:0 8px 28px rgba(20,22,28,.05);color:var(--mk-ink,#14161c);font-family:var(--mk-font,inherit);-webkit-font-smoothing:antialiased}
.mk-scroll *,.mk-scroll *::before,.mk-scroll *::after{box-sizing:border-box}
.mk-scroll :where(h2,h3,p,ul){margin:0}
.mk-scroll ul{list-style:none;padding:0}
.mk-scroll-head{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:6px 14px;margin-bottom:16px}
.mk-scroll-title{margin:0;font-size:clamp(19px,2.4vw,24px);line-height:1.15;font-weight:800;letter-spacing:-.02em;color:var(--mk-ink,#14161c)}
.mk-scroll-sub{font-size:12.5px;font-weight:600;color:var(--mk-muted,#5f6675);white-space:nowrap}

/* --- появление по мере прокрутки (mk-rv): скрытие только когда рантайм готов --- */
.mk-rv{transition:opacity .7s cubic-bezier(.2,.75,.2,1),transform .7s cubic-bezier(.2,.75,.2,1),filter .7s ease;will-change:opacity,transform}
html.mk-rv-ready .mk-rv:not(.is-in){opacity:0;transform:translateY(28px)}
html.mk-rv-ready .mk-rv[data-mk-rv="fade"]:not(.is-in){transform:none}
html.mk-rv-ready .mk-rv[data-mk-rv="left"]:not(.is-in){transform:translateX(-40px)}
html.mk-rv-ready .mk-rv[data-mk-rv="right"]:not(.is-in){transform:translateX(40px)}
html.mk-rv-ready .mk-rv[data-mk-rv="zoom"]:not(.is-in){transform:scale(.9)}
html.mk-rv-ready .mk-rv[data-mk-rv="blur"]:not(.is-in){filter:blur(9px);transform:translateY(10px)}
html.mk-rv-ready .mk-rv.is-in{opacity:1;transform:none;filter:none}
.mk-reveal-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr));gap:12px}
.mk-reveal-card{display:flex;flex-direction:column;gap:6px;padding:18px 16px;border:1px solid var(--mk-line,#e6eaf1);border-radius:calc(var(--mk-radius,18px) - 4px);background:var(--mk-soft,#f4f6fb)}
.mk-reveal-n{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9px;background:var(--mk-accent,#2f5fe0);color:#fff;font-size:12px;font-weight:800;line-height:1}
.mk-reveal-name{margin-top:4px;font-size:14.5px;font-weight:800;line-height:1.3;color:var(--mk-ink,#14161c)}
.mk-reveal-text{font-size:12.5px;line-height:1.5;color:var(--mk-muted,#5f6675)}

/* --- полоса прогресса прокрутки (mk-sp) --- */
.mk-sp{position:sticky;top:0;z-index:30;display:block;height:var(--mk-sp-h,4px);margin:0 0 16px;border-radius:999px;background:var(--mk-soft,#eef1f6);overflow:hidden}
.mk-sp-fill{display:block;height:100%;width:0%;border-radius:inherit;background:linear-gradient(90deg,var(--mk-accent,#2f5fe0),var(--mk-accent2,#8b5cf6));transition:width .1s linear}
.mk-sp-num{position:absolute;right:0;top:calc(100% + 6px);font-size:11.5px;font-weight:700;line-height:1;color:var(--mk-muted,#5f6675);font-variant-numeric:tabular-nums}
.mk-sp-demo{display:flex;flex-direction:column;gap:8px;font-size:13px;line-height:1.55;color:var(--mk-muted,#5f6675)}

/* --- параллакс-баннер (mk-par) --- */
.mk-par{position:relative;max-width:1100px;min-height:var(--mk-par-h,420px);padding:clamp(26px,5vw,64px);overflow:hidden;border-radius:var(--mk-radius,24px);background:#0b0d12;border-color:transparent;color:#fff;display:flex;align-items:center;box-shadow:0 18px 50px rgba(10,14,30,.22);isolation:isolate}
.mk-par-bg{position:absolute;left:0;right:0;top:-16%;height:132%;z-index:0;background-position:center;background-size:cover;background-repeat:no-repeat;will-change:transform}
.mk-par-shade{position:absolute;inset:0;z-index:1;background:linear-gradient(90deg,rgba(6,8,14,.76) 0%,rgba(6,8,14,.32) 60%,rgba(6,8,14,.12) 100%)}
.mk-par-copy{position:relative;z-index:2;max-width:min(560px,100%)}
.mk-par-badge{display:inline-flex;align-items:center;gap:7px;padding:6px 12px;border-radius:999px;background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.26);font-size:11.5px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;line-height:1.2}
.mk-par-title{margin:14px 0 0;font-size:clamp(25px,4.6vw,46px);line-height:1.06;letter-spacing:-.03em;font-weight:800;color:#fff}
.mk-par-text{margin:14px 0 0;font-size:clamp(14.5px,1.7vw,17.5px);line-height:1.55;color:rgba(255,255,255,.86)}
.mk-par-act{margin-top:22px}
.mk-par-btn{display:inline-flex;align-items:center;padding:13px 22px;border-radius:999px;background:var(--mk-accent,#2f5fe0);color:#fff;font-size:14px;font-weight:700;text-decoration:none;line-height:1}
.mk-par-btn:hover{filter:brightness(1.08)}

/* --- липкая секция (mk-sticky) --- */
.mk-sticky{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(280px,100%),1fr));gap:clamp(20px,3.2vw,44px);align-items:start}
.mk-sticky-head{position:sticky;top:var(--mk-sticky-top,18px)}
.mk-sticky-title{font-size:clamp(24px,3.6vw,38px);line-height:1.08;letter-spacing:-.025em;font-weight:800;color:var(--mk-ink,#14161c)}
.mk-sticky-text{margin-top:12px;max-width:420px;font-size:14.5px;line-height:1.55;color:var(--mk-muted,#5f6675)}
.mk-sticky-steps{display:flex;flex-direction:column;gap:12px}
.mk-sticky-step{display:flex;gap:14px;padding:16px 18px;border:1px solid var(--mk-line,#e6eaf1);border-radius:16px;background:var(--mk-soft,#f7f9fc)}
.mk-sticky-num{display:inline-flex;align-items:center;justify-content:center;flex:none;width:32px;height:32px;border-radius:10px;background:var(--mk-accent,#2f5fe0);color:#fff;font-size:13px;font-weight:800;line-height:1}
.mk-sticky-step h3{font-size:14.5px;font-weight:800;line-height:1.3;color:var(--mk-ink,#14161c)}
.mk-sticky-step p{margin-top:4px;font-size:13px;line-height:1.5;color:var(--mk-muted,#5f6675)}

/* --- бегущая строка (mk-marquee) --- */
.mk-marquee{display:block;max-width:none;width:100%;margin:0;padding:14px 0;overflow:hidden;border-top:1px solid var(--mk-line,#e6eaf1);border-bottom:1px solid var(--mk-line,#e6eaf1);background:var(--mk-soft,#f4f6fb);border-radius:0;font-family:var(--mk-font,inherit)}
.mk-marquee-track{display:flex;width:max-content;animation:mk-marq var(--mk-marq-dur,26s) linear infinite}
.mk-marquee[data-mk-marq-rev="1"] .mk-marquee-track{animation-direction:reverse}
.mk-marquee[data-mk-marq-play="0"] .mk-marquee-track{animation-play-state:paused}
.mk-marquee:hover .mk-marquee-track{animation-play-state:paused}
.mk-marquee-group{display:flex;align-items:center;gap:clamp(18px,3vw,38px);padding-right:clamp(18px,3vw,38px);flex:none}
.mk-marquee-item{display:inline-flex;align-items:center;gap:clamp(18px,3vw,38px);font-size:clamp(15px,2.4vw,24px);font-weight:800;letter-spacing:-.02em;line-height:1.1;white-space:nowrap;color:var(--mk-ink,#14161c)}
.mk-marquee-item::after{content:"";display:inline-block;width:9px;height:9px;border-radius:50%;background:var(--mk-accent,#2f5fe0);flex:none}
@keyframes mk-marq{
  from{transform:translate3d(0,0,0)}
  to{transform:translate3d(-50%,0,0)}
}

.mk-scroll.mk-scroll-reveal,.mk-scroll.mk-scroll-sticky{container-type:inline-size}
.mk-scroll .mk-sticky-title{font-size:clamp(24px,4cqi,38px)}
@media (max-width:560px){
  .mk-scroll .mk-scroll-head{flex-direction:column}
  .mk-scroll .mk-sticky-head{position:static}
  .mk-scroll .mk-par{min-height:340px;padding:22px 18px}
}
@media (prefers-reduced-motion:reduce){
  html.mk-rv-ready .mk-rv:not(.is-in){opacity:1;transform:none;filter:none}
  .mk-rv{transition:none}
  .mk-marquee-track{animation:none}
  .mk-sp-fill{transition:none}
}
/* --- адаптивность: блок тянется по ширине вёрстки --- */
.mk-scroll{max-width:none;width:100%;margin-left:0;margin-right:0;padding:clamp(18px,2.4%,34px) clamp(14px,2.2%,30px)}
.mk-scroll.mk-par{max-width:none;padding:clamp(26px,5%,64px) clamp(20px,5%,64px)}`;
