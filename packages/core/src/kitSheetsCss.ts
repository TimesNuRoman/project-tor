// Стили компонентов «Боттом-щиты» кита (mk-sheets). Исходник — /workspace/tools/kit-sheets.css.
export const KIT_SHEETS_CSS_MARK = '/* mk-sheets v1 */';
export const KIT_SHEETS_CSS = `/* mk-sheets v1 */
.mk-sheets{position:relative;display:block;max-width:620px;margin:0 auto;padding:clamp(18px,3.2vw,28px);background:var(--mk-card,#fff);border:1px solid var(--mk-line,#e6eaf1);border-radius:var(--mk-radius,18px);box-shadow:0 8px 28px rgba(20,22,28,.05);font-family:inherit;color:var(--mk-ink,#14161c)}
.mk-sheets,.mk-sheets *,.mk-sheets *::before,.mk-sheets *::after{box-sizing:border-box}
.mk-sheets [hidden]{display:none!important}
.mk-sheets :where(h2,h3,p,ul,ol,li,figure){margin:0}
.mk-sheets :where(button,input,textarea,select){font:inherit;color:inherit}
.mk-sheets :where(a){color:var(--mk-accent,#2f5fe0);text-decoration:none}
.mk-sh-h{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:6px 14px;margin-bottom:10px}
.mk-sh-title-h{margin:0;font-size:19px;font-weight:800;line-height:1.2;letter-spacing:-.015em;color:var(--mk-ink,#14161c)}
.mk-sh-sub-h{font-size:12.5px;font-weight:600;color:var(--mk-muted,#5f6675)}
.mk-sh-hint{margin:0;font-size:13.5px;line-height:1.55;color:var(--mk-muted,#5f6675)}
.mk-sh-trig{display:flex;flex-wrap:wrap;gap:10px;margin-top:14px}
.mk-sh-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;margin:0;padding:11px 20px;border:0;border-radius:999px;background:var(--mk-accent,#2f5fe0);font-size:13.5px;font-weight:700;line-height:1.2;color:#fff;cursor:pointer;transition:filter .15s,-webkit-transform .15s,transform .15s;-webkit-appearance:none;appearance:none}
.mk-sh-btn:hover{filter:brightness(1.07);transform:translateY(-1px)}
.mk-sh-btn:focus-visible{outline:2px solid var(--mk-ink,#14161c);outline-offset:2px}
.mk-sh-btn--ghost{border:1px solid var(--mk-line,#e6eaf1);background:#fff;color:var(--mk-ink,#14161c)}
.mk-sh-btn--ghost:hover{background:var(--mk-soft,#f4f6fb);filter:none}
.mk-sh-btn--dark{background:var(--mk-ink,#14161c);color:#fff}
.mk-sh-status{margin-top:10px;font-size:13px;font-weight:600;line-height:1.4;color:var(--mk-ink,#14161c)}
.mk-sh-status:empty{display:none}

/* --- затемнение и сам щит --- */
html.mk-sh-lock,body.mk-sh-lock{overflow:hidden!important}
.mk-sh-scrim{position:fixed;inset:0;z-index:10040;background:rgba(8,10,16,.55);opacity:0;transition:opacity .26s;-webkit-backdrop-filter:blur(var(--sh-blur,0px));backdrop-filter:blur(var(--sh-blur,0px))}
.mk-sh-scrim.is-open{opacity:1}
.mk-sh-sheet{position:fixed;left:50%;bottom:0;z-index:10041;display:flex;flex-direction:column;width:min(var(--sh-w,540px),100vw);max-height:var(--sh-max,86vh);max-height:min(var(--sh-max,86vh),88dvh);overflow:hidden;border-radius:var(--sh-radius,22px) var(--sh-radius,22px) 0 0;background:#fff;color:var(--mk-ink,#14161c);box-shadow:0 -24px 60px -18px rgba(8,10,16,.45);outline:none;transform:translate(-50%,calc(100% + var(--sh-drag,0px)));transition:transform .32s cubic-bezier(.2,.8,.2,1)}
.mk-sh-sheet.is-open{transform:translate(-50%,var(--sh-drag,0px))}
.mk-sh-sheet.is-dragging{transition:none}
.mk-sh-sheet[data-mk-sh-place="center"]{top:50%;bottom:auto;max-height:var(--sh-max,86vh);border-radius:var(--sh-radius,22px);opacity:0;transform:translate(-50%,-46%) scale(.96);transition:transform .26s cubic-bezier(.2,.8,.2,1),opacity .2s}
.mk-sh-sheet[data-mk-sh-place="center"].is-open{opacity:1;transform:translate(-50%,-50%) scale(1)}
.mk-sh-sheet[data-mk-sh-grab="0"] .mk-sh-grab,.mk-sh-sheet[data-mk-sh-place="center"] .mk-sh-grab{display:none}
.mk-sh-grab{flex:none;display:flex;align-items:center;justify-content:center;height:24px;cursor:grab;touch-action:none}
.mk-sh-grab span{display:block;width:42px;height:4px;border-radius:999px;background:#cfd5df}
.mk-sh-grab:active{cursor:grabbing}
.mk-sh-head{flex:none;display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:2px 20px 10px}
.mk-sh-sheet[data-mk-sh-grab="0"] .mk-sh-head,.mk-sh-sheet[data-mk-sh-place="center"] .mk-sh-head{padding-top:18px}
.mk-sh-heading{min-width:0;flex:1 1 auto}
.mk-sh-t{margin:0;font-size:19px;font-weight:800;line-height:1.2;letter-spacing:-.015em;color:inherit}
.mk-sh-s{margin:4px 0 0;font-size:13px;font-weight:500;line-height:1.45;color:var(--mk-muted,#5f6675)}
.mk-sh-x{flex:none;display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;margin:0;padding:0;border:0;border-radius:50%;background:var(--mk-soft,#f4f6fb);font:inherit;font-size:20px;line-height:1;color:var(--mk-ink,#14161c);cursor:pointer;-webkit-appearance:none;appearance:none}
.mk-sh-x:hover{background:#e8ecf4}
.mk-sh-x:focus-visible{outline:2px solid var(--sh-accent,#2f5fe0);outline-offset:2px}
.mk-sh-body{flex:1 1 auto;min-height:0;overflow-y:auto;padding:2px 20px 6px;-webkit-overflow-scrolling:touch}
.mk-sh-p{margin:0;font-size:13.5px;line-height:1.58;color:#3d4452}
.mk-sh-points{display:flex;flex-direction:column;gap:8px;margin:14px 0 0;padding:0;list-style:none}
.mk-sh-points li{position:relative;margin:0;padding:0 0 0 26px;font-size:13.5px;font-weight:600;line-height:1.45;color:inherit}
.mk-sh-points li::before{content:"";position:absolute;left:0;top:4px;width:16px;height:16px;border-radius:50%;background:var(--sh-accent,#2f5fe0) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='%23fff' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 8.4l2.6 2.6L12 5.6'/%3E%3C/svg%3E") center/11px 11px no-repeat}
.mk-sh-foot{flex:none;display:flex;gap:10px;padding:14px 20px calc(16px + env(safe-area-inset-bottom,0px))}
.mk-sh-ok{flex:1 1 auto;display:inline-flex;align-items:center;justify-content:center;height:46px;margin:0;padding:0 20px;border:0;border-radius:14px;background:var(--sh-accent,#2f5fe0);font:inherit;font-size:14px;font-weight:700;line-height:1.2;color:#fff;cursor:pointer;transition:filter .15s;-webkit-appearance:none;appearance:none}
.mk-sh-ok:hover{filter:brightness(1.06)}
.mk-sh-ok:focus-visible{outline:2px solid var(--mk-ink,#14161c);outline-offset:2px}
.mk-sh-soft{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;height:46px;margin:0;padding:0 18px;border:1px solid var(--mk-line,#e6eaf1);border-radius:14px;background:#fff;font:inherit;font-size:13.5px;font-weight:700;line-height:1.2;color:var(--mk-ink,#14161c);cursor:pointer;-webkit-appearance:none;appearance:none}
.mk-sh-soft:hover{background:var(--mk-soft,#f4f6fb)}
.mk-sh-soft:focus-visible{outline:2px solid var(--sh-accent,#2f5fe0);outline-offset:2px}
.mk-sh-danger{background:#d6455a}
.mk-sh-foot--stack{flex-direction:column-reverse}
.mk-sh-foot--stack .mk-sh-soft{flex:1 1 auto}
.mk-sh-bot{display:flex;flex-direction:column;gap:9px;margin-top:14px}
.mk-sh-bot-a{display:inline-flex;align-items:center;gap:11px;width:100%;min-height:52px;margin:0;padding:10px 14px;border:1px solid var(--mk-line,#e6eaf1);border-radius:14px;background:#fff;font:inherit;font-size:13.5px;font-weight:700;line-height:1.25;text-align:left;color:inherit;cursor:pointer;-webkit-appearance:none;appearance:none;transition:background .15s,border-color .15s}
.mk-sh-bot-a:hover{background:var(--mk-soft,#f4f6fb)}
.mk-sh-bot-a:focus-visible{outline:2px solid var(--sh-accent,#2f5fe0);outline-offset:2px}
.mk-sh-bot-i{flex:none;display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:10px;background:var(--mk-soft,#eef1f7);font-size:13px;font-weight:800;line-height:1;color:var(--mk-muted,#5f6675)}
.mk-sh-bot-t{min-width:0;flex:1 1 auto;display:flex;flex-direction:column;gap:2px}
.mk-sh-bot-t span{display:block;font-size:12px;font-weight:500;line-height:1.35;color:var(--mk-muted,#5f6675)}
.mk-sh-bot-c{flex:none;font-size:16px;line-height:1;color:#98a0af}

/* --- форма --- */
.mk-sh-form{display:flex;flex-direction:column;gap:12px;margin-top:6px}
.mk-sh-field{display:flex;flex-direction:column;gap:5px}
.mk-sh-label{font-size:12px;font-weight:700;line-height:1.2;color:var(--mk-muted,#5f6675)}
.mk-sh-input{width:100%;height:46px;margin:0;padding:0 14px;border:1px solid var(--mk-line,#e6eaf1);border-radius:12px;background:#fff;font:inherit;font-size:14px;font-weight:500;line-height:1.3;color:var(--mk-ink,#14161c);outline:none;-webkit-appearance:none;appearance:none;transition:border-color .15s,box-shadow .15s}
textarea.mk-sh-input{height:auto;min-height:88px;padding:11px 14px;line-height:1.5;resize:vertical}
.mk-sh-input:focus{border-color:var(--sh-accent,#2f5fe0);box-shadow:0 0 0 3px rgba(47,95,224,.14)}
.mk-sh-field.is-invalid .mk-sh-input{border-color:#d6455a;box-shadow:0 0 0 3px rgba(214,69,90,.12)}
.mk-sh-err{margin:0;font-size:12px;font-weight:600;line-height:1.35;color:#c0384b}
.mk-sh-err:empty{display:none}
.mk-sh-done{display:flex;flex-direction:column;align-items:center;gap:6px;padding:22px 6px 16px;text-align:center}
.mk-sh-done-ico{display:inline-flex;align-items:center;justify-content:center;width:50px;height:50px;margin-bottom:4px;border-radius:50%;background:var(--sh-accent,#2f5fe0);font-size:22px;font-weight:800;line-height:1;color:#fff}
.mk-sh-done-t{margin:0;font-size:17px;font-weight:800;line-height:1.25;letter-spacing:-.01em;color:inherit}
.mk-sh-done-p{margin:0;max-width:360px;font-size:13.5px;line-height:1.55;color:var(--mk-muted,#5f6675)}

/* --- подтверждение --- */
.mk-sh-conf{display:flex;flex-direction:column;align-items:center;gap:8px;padding:10px 4px 4px;text-align:center}
.mk-sh-conf-ico{display:inline-flex;align-items:center;justify-content:center;width:54px;height:54px;margin-bottom:2px;border-radius:50%;background:var(--mk-soft,#eef1f7);font-size:22px;font-weight:800;line-height:1;color:var(--sh-accent,#2f5fe0)}
.mk-sh-conf--danger .mk-sh-conf-ico{background:rgba(214,69,90,.12);color:#d6455a}
.mk-sh-conf-t{margin:0;font-size:18px;font-weight:800;line-height:1.22;letter-spacing:-.015em;color:inherit}
.mk-sh-conf-p{margin:0;max-width:400px;font-size:13.5px;line-height:1.55;color:var(--mk-muted,#5f6675)}

/* --- фото в щите --- */
.mk-sh-gal{display:flex;gap:10px;overflow-x:auto;margin:4px 0 0;padding:2px 0 10px;scroll-snap-type:x mandatory;scrollbar-width:none;-webkit-overflow-scrolling:touch}
.mk-sh-gal::-webkit-scrollbar{display:none}
.mk-sh-gal-item{flex:0 0 84%;margin:0;scroll-snap-align:center;overflow:hidden;border-radius:16px;background:#e9ecf1}
.mk-sh-gal-item img{display:block;width:100%;aspect-ratio:4/3;object-fit:cover}
.mk-sh-gal-cap{padding:9px 4px 2px;font-size:12.5px;font-weight:600;line-height:1.35;color:var(--mk-muted,#5f6675)}
.mk-sh-dots{display:flex;justify-content:center;gap:6px;padding:2px 0 4px}
.mk-sh-dot{width:7px;height:7px;margin:0;padding:0;border:0;border-radius:999px;background:#cfd5df;font:inherit;cursor:pointer;transition:width .2s,background .2s;-webkit-appearance:none;appearance:none}
.mk-sh-dot.is-on{width:18px;background:var(--sh-accent,#2f5fe0)}
.mk-sh-dot:focus-visible{outline:2px solid var(--sh-accent,#2f5fe0);outline-offset:2px}

/* --- тёмная тема --- */
.mk-sh-sheet[data-mk-sh-theme="dark"]{background:#161a22;color:#fff;border:1px solid rgba(255,255,255,.08)}
.mk-sh-sheet[data-mk-sh-theme="dark"] .mk-sh-s,.mk-sh-sheet[data-mk-sh-theme="dark"] .mk-sh-p,.mk-sh-sheet[data-mk-sh-theme="dark"] .mk-sh-done-p,.mk-sh-sheet[data-mk-sh-theme="dark"] .mk-sh-conf-p,.mk-sh-sheet[data-mk-sh-theme="dark"] .mk-sh-gal-cap,.mk-sh-sheet[data-mk-sh-theme="dark"] .mk-sh-bot-t span,.mk-sh-sheet[data-mk-sh-theme="dark"] .mk-sh-label{color:#aab1bf}
.mk-sh-sheet[data-mk-sh-theme="dark"] .mk-sh-x{background:rgba(255,255,255,.1);color:#fff}
.mk-sh-sheet[data-mk-sh-theme="dark"] .mk-sh-x:hover{background:rgba(255,255,255,.18)}
.mk-sh-sheet[data-mk-sh-theme="dark"] .mk-sh-grab span{background:rgba(255,255,255,.3)}
.mk-sh-sheet[data-mk-sh-theme="dark"] .mk-sh-soft{border-color:rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:#fff}
.mk-sh-sheet[data-mk-sh-theme="dark"] .mk-sh-soft:hover{background:rgba(255,255,255,.12)}
.mk-sh-sheet[data-mk-sh-theme="dark"] .mk-sh-bot-a{border-color:rgba(255,255,255,.12);background:rgba(255,255,255,.05);color:#fff}
.mk-sh-sheet[data-mk-sh-theme="dark"] .mk-sh-bot-a:hover{background:rgba(255,255,255,.1)}
.mk-sh-sheet[data-mk-sh-theme="dark"] .mk-sh-bot-i{background:rgba(255,255,255,.1);color:#c7ccd6}
.mk-sh-sheet[data-mk-sh-theme="dark"] .mk-sh-input{border-color:rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:#fff}
.mk-sh-sheet[data-mk-sh-theme="dark"] .mk-sh-input::placeholder{color:#7f8795}
.mk-sh-sheet[data-mk-sh-theme="dark"] .mk-sh-input:focus{border-color:var(--sh-accent,#2f5fe0);box-shadow:0 0 0 3px rgba(47,95,224,.24)}
.mk-sh-sheet[data-mk-sh-theme="dark"] .mk-sh-conf-ico{background:rgba(255,255,255,.1);color:#fff}
.mk-sh-sheet[data-mk-sh-theme="dark"] .mk-sh-conf--danger .mk-sh-conf-ico{background:rgba(214,69,90,.22);color:#ff8798}

@media (max-width:520px){
  .mk-sh-sheet{width:100vw;max-height:92vh;max-height:92dvh}
  .mk-sh-gal-item{flex-basis:88%}
}
@media (prefers-reduced-motion:reduce){
  .mk-sh-scrim,.mk-sh-sheet,.mk-sh-btn,.mk-sh-ok,.mk-sh-bot-a,.mk-sh-dot{transition:none}
}
/* --- адаптивность: блок тянется по ширине вёрстки --- */
.mk-sheets{max-width:none;width:100%;margin-left:0;margin-right:0;padding:clamp(16px,2.4%,28px)}`;
