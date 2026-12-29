// Стили компонентов «Текстовые блоки» кита (mk-text). Исходник — /workspace/tools/kit-text.css.
export const KIT_TEXT_CSS_MARK = '/* mk-text v1 */';
export const KIT_TEXT_CSS = `/* mk-text v1 */
.mk-text{position:relative;display:block;max-width:860px;margin:0 auto;padding:clamp(22px,3.6vw,38px) clamp(18px,3.2vw,34px);background:var(--mk-card,#fff);border:1px solid var(--mk-line,#e6eaf1);border-radius:var(--mk-radius,18px);box-shadow:0 8px 28px rgba(20,22,28,.05);font-family:inherit;color:var(--mk-ink,#14161c)}
.mk-text,.mk-text *,.mk-text *::before,.mk-text *::after{box-sizing:border-box}
.mk-text [hidden]{display:none!important}
.mk-text :where(h2,h3,p,ul,ol,li,blockquote,figure){margin:0}
.mk-text :where(button){font:inherit;color:inherit}
.mk-text :where(a){color:var(--mk-accent,#2f5fe0);text-decoration:none}
.mk-text-label{display:inline-flex;align-items:center;gap:7px;margin-bottom:12px;padding:5px 11px;border:1px solid var(--mk-line,#e6eaf1);border-radius:999px;background:var(--mk-soft,#f4f6fb);font-size:11px;font-weight:700;letter-spacing:.06em;line-height:1.2;text-transform:uppercase;color:var(--mk-muted,#5f6675)}
.mk-text-label::before{content:"";flex:none;width:6px;height:6px;border-radius:50%;background:var(--mk-accent,#2f5fe0)}
.mk-text-title{margin:0;font-size:clamp(24px,3.6vw,38px);font-weight:800;line-height:1.08;letter-spacing:-.03em;color:var(--mk-ink,#14161c);text-wrap:balance;overflow-wrap:break-word}
.mk-text-lead{margin:14px 0 0;max-width:680px;font-size:clamp(15px,1.6vw,18px);font-weight:500;line-height:1.55;color:var(--mk-muted,#5f6675)}
.mk-text-body{margin-top:14px}
.mk-text-p{margin:10px 0 0;max-width:700px;font-size:14.5px;line-height:1.68;color:#3d4452}
.mk-text-lead + .mk-text-body .mk-text-p:first-child{margin-top:0}
.mk-text-list{display:flex;flex-direction:column;gap:9px;margin:18px 0 0;padding:0;list-style:none}
.mk-text-list li{position:relative;margin:0;padding:0 0 0 28px;font-size:14px;font-weight:600;line-height:1.5;color:var(--mk-ink,#14161c)}
.mk-text-list li::before{content:"";position:absolute;left:0;top:3px;width:18px;height:18px;border-radius:50%;background:var(--mk-accent,#2f5fe0) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='%23fff' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4 8.4l2.6 2.6L12 5.6'/%3E%3C/svg%3E") center/12px 12px no-repeat}
.mk-text-act{display:flex;flex-wrap:wrap;gap:10px;margin-top:22px}
.mk-text-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;margin:0;padding:11px 22px;border:0;border-radius:999px;background:var(--mk-accent,#2f5fe0);font-size:14px;font-weight:700;line-height:1.2;color:#fff;cursor:pointer;transition:filter .15s,-webkit-transform .15s,transform .15s;-webkit-appearance:none;appearance:none}
.mk-text-btn:hover{filter:brightness(1.07);transform:translateY(-1px)}
.mk-text-btn:focus-visible{outline:2px solid var(--mk-ink,#14161c);outline-offset:2px}
.mk-text-block--center{text-align:center}
.mk-text-block--center .mk-text-lead,.mk-text-block--center .mk-text-p{margin-left:auto;margin-right:auto}
.mk-text-block--center .mk-text-list{align-items:center}
.mk-text-block--center .mk-text-list li{text-align:left}
.mk-text-block--center .mk-text-act{justify-content:center}

/* --- текст в колонки --- */
.mk-text-cols-head{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:6px 14px;margin-bottom:16px}
.mk-text-cols-t{margin:0;font-size:clamp(20px,2.6vw,26px);font-weight:800;line-height:1.15;letter-spacing:-.02em;color:var(--mk-ink,#14161c)}
.mk-text-cols-s{font-size:12.5px;font-weight:600;color:var(--mk-muted,#5f6675)}
.mk-text-cols{--cols:2;display:grid;grid-template-columns:repeat(var(--cols,2),minmax(0,1fr));gap:clamp(16px,2.6vw,28px)}
.mk-text-col{min-width:0;padding-top:14px;border-top:2px solid var(--mk-ink,#14161c)}
.mk-text-col-n{display:block;margin-bottom:7px;font-size:11px;font-weight:800;letter-spacing:.08em;color:var(--mk-accent,#2f5fe0);font-variant-numeric:tabular-nums}
.mk-text-col-t{margin:0 0 8px;font-size:15.5px;font-weight:800;line-height:1.25;letter-spacing:-.01em;color:var(--mk-ink,#14161c)}
.mk-text-col-p{margin:0;font-size:13.5px;line-height:1.62;color:#3d4452}

/* --- цитата / отзыв --- */
.mk-text-quote{position:relative;max-width:780px;margin:0 auto;padding:clamp(24px,3.6vw,38px) clamp(20px,3.4vw,36px);overflow:hidden;background:var(--mk-card,#fff);border:1px solid var(--mk-line,#e6eaf1);border-radius:var(--mk-radius,20px);box-shadow:0 8px 28px rgba(20,22,28,.05)}
.mk-text-quote::before{content:"\\201C";position:absolute;right:20px;top:-14px;font-family:Georgia,"Times New Roman",serif;font-size:132px;font-weight:700;line-height:1;color:var(--mk-accent,#2f5fe0);opacity:.1;pointer-events:none}
.mk-text-q{margin:0;font-size:clamp(17px,2.1vw,22px);font-weight:600;line-height:1.42;letter-spacing:-.015em;color:var(--mk-ink,#14161c);text-wrap:pretty}
.mk-text-author{display:flex;align-items:center;gap:12px;margin-top:20px}
.mk-text-ava{flex:none;display:inline-flex;align-items:center;justify-content:center;width:42px;height:42px;border-radius:50%;background:var(--mk-soft,#eef1f7);font-size:13px;font-weight:800;line-height:1;color:var(--mk-ink,#14161c);letter-spacing:.02em}
.mk-text-ameta{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1 1 auto}
.mk-text-aname{font-size:14px;font-weight:800;line-height:1.25;color:var(--mk-ink,#14161c)}
.mk-text-arole{font-size:12.5px;font-weight:600;line-height:1.3;color:var(--mk-muted,#5f6675)}
.mk-text-copy{flex:none;display:inline-flex;align-items:center;gap:6px;min-height:34px;margin:0;padding:0 12px;border:1px solid var(--mk-line,#e6eaf1);border-radius:999px;background:#fff;font-size:12px;font-weight:700;line-height:1;color:var(--mk-muted,#5f6675);cursor:pointer;-webkit-appearance:none;appearance:none;transition:background .15s,color .15s}
.mk-text-copy:hover{background:var(--mk-soft,#f4f6fb);color:var(--mk-ink,#14161c)}
.mk-text-copy.is-done{background:var(--mk-soft,#eef1f7);color:var(--mk-ink,#14161c)}
.mk-text-copy:focus-visible{outline:2px solid var(--mk-accent,#2f5fe0);outline-offset:2px}
.mk-text-quote--accent{background:var(--mk-ink,#14161c);border-color:var(--mk-ink,#14161c);color:#fff}
.mk-text-quote--accent .mk-text-q{color:#fff}
.mk-text-quote--accent .mk-text-aname{color:#fff}
.mk-text-quote--accent .mk-text-arole{color:rgba(255,255,255,.66)}
.mk-text-quote--accent .mk-text-ava{background:rgba(255,255,255,.14);color:#fff}
.mk-text-quote--accent .mk-text-copy{border-color:rgba(255,255,255,.22);background:rgba(255,255,255,.08);color:#fff}
.mk-text-quote--accent .mk-text-copy:hover{background:rgba(255,255,255,.18)}
.mk-text-quote--accent::before{opacity:.22}
.mk-text-quote--accent .mk-text-q{position:relative;z-index:1}

/* --- чеклист --- */
.mk-text-checks{--cols:1;display:grid;grid-template-columns:repeat(var(--cols,1),minmax(0,1fr));gap:10px;margin:16px 0 0;padding:0;list-style:none}
.mk-text-checks li{display:flex;align-items:flex-start;gap:10px;margin:0;padding:11px 13px;border:1px solid var(--mk-line,#e6eaf1);border-radius:12px;background:var(--mk-soft,#f7f9fc);font-size:13.5px;font-weight:600;line-height:1.45;color:var(--mk-ink,#14161c)}
.mk-text-checks .mk-text-check{flex:none;display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;margin-top:1px;border-radius:50%;background:var(--mk-accent,#2f5fe0);color:#fff;font-size:11px;font-weight:800;line-height:1}
.mk-text-checks li.is-no{color:var(--mk-muted,#5f6675)}
.mk-text-checks li.is-no .mk-text-check{background:#c3cad6;color:#fff}
.mk-text-checks .mk-text-check svg{display:block;width:12px;height:12px}
.mk-text-check-sub{display:block;margin-top:2px;font-size:12px;font-weight:500;line-height:1.4;color:var(--mk-muted,#5f6675)}

/* --- врезка-выноска --- */
.mk-text-callout{display:flex;align-items:flex-start;gap:12px;max-width:780px;margin:0 auto;padding:16px 18px;background:var(--mk-card,#fff);border:1px solid var(--mk-line,#e6eaf1);border-left:4px solid var(--mk-accent,#2f5fe0);border-radius:14px;box-shadow:0 8px 24px rgba(20,22,28,.05);font-family:inherit}
.mk-text-callout-ico{flex:none;display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:9px;background:var(--mk-accent,#2f5fe0);color:#fff;font-size:14px;font-weight:800;line-height:1}
.mk-text-callout-in{min-width:0;flex:1 1 auto}
.mk-text-callout-t{margin:0;font-size:14.5px;font-weight:800;line-height:1.3;letter-spacing:-.01em;color:var(--mk-ink,#14161c)}
.mk-text-callout-p{margin:5px 0 0;font-size:13.5px;line-height:1.58;color:#3d4452}
.mk-text-callout-act{margin-top:10px}
.mk-text-callout--ok{border-left-color:#1f9d61}
.mk-text-callout--ok .mk-text-callout-ico{background:#1f9d61}
.mk-text-callout--warn{border-left-color:#d9822b}
.mk-text-callout--warn .mk-text-callout-ico{background:#d9822b}
.mk-text-callout--info{border-left-color:#2f5fe0}
.mk-text-callout--info .mk-text-callout-ico{background:#2f5fe0}
.mk-text-callout--accent{border-left-color:var(--mk-accent,#2f5fe0)}
.mk-text-callout--accent .mk-text-callout-ico{background:var(--mk-accent,#2f5fe0)}

@media (max-width:620px){
  .mk-text-cols{grid-template-columns:1fr}
  .mk-text-checks{grid-template-columns:1fr}
}
@media (prefers-reduced-motion:reduce){
  .mk-text-btn,.mk-text-copy{transition:none}
}
/* --- адаптивность: блок тянется по ширине вёрстки --- */
.mk-text,.mk-text-quote,.mk-text-callout{max-width:none;width:100%;margin-left:0;margin-right:0}
.mk-text-callout,.mk-text-callout *{box-sizing:border-box}
.mk-text{padding:clamp(20px,2.8%,38px) clamp(16px,2.4%,34px)}
.mk-text-lead{max-width:min(680px,100%)}
.mk-text-p{max-width:min(700px,100%)}
.mk-text-quote{padding:clamp(20px,2.8%,38px) clamp(18px,2.4%,36px)}
.mk-text-cols{grid-template-columns:repeat(auto-fit,minmax(min(max(200px,calc((100% - 28px * (var(--cols,2) - 1)) / var(--cols,2))),100%),1fr))}
.mk-text-checks{grid-template-columns:repeat(auto-fit,minmax(min(max(220px,calc((100% - 10px * (var(--cols,1) - 1)) / var(--cols,1))),100%),1fr))}

.mk-text,.mk-text-quote{container-type:inline-size}
.mk-text-title{font-size:clamp(22px,3.6cqi,38px)}
.mk-text-lead{font-size:clamp(15px,1.6cqi,18px)}
.mk-text-q{font-size:clamp(16px,2.1cqi,22px)}
.mk-text-cols-t{font-size:clamp(18px,2.6cqi,26px)}`;
