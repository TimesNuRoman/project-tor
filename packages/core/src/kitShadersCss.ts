// Стили компонентов «Шейдеры» кита (mk-shaders). Исходник — /workspace/tools/kit-shaders.css.
export const KIT_SHADERS_CSS_MARK = '/* mk-shaders v1 */';
export const KIT_SHADERS_CSS = `/* mk-shaders v1 */
.mk-shader{position:relative;display:block;max-width:1040px;margin:0 auto;font-family:inherit;color:var(--mk-ink,#14161c)}
.mk-shader,.mk-shader *,.mk-shader *::before,.mk-shader *::after{box-sizing:border-box}
.mk-shader [hidden]{display:none!important}
.mk-shader :where(h2,h3,p){margin:0}
.mk-shader :where(a){text-decoration:none}
.mk-sh-canvas{position:absolute;inset:0;display:block;width:100%;height:100%;background:radial-gradient(120% 120% at 18% 18%,var(--sh1,#ff4d2e) 0%,var(--sh2,#7c3aed) 48%,var(--sh3,#0ea5e9) 100%)}
.mk-shader.is-fallback .mk-sh-canvas{background:linear-gradient(135deg,var(--sh1,#ff4d2e) 0%,var(--sh2,#7c3aed) 50%,var(--sh3,#0ea5e9) 100%)}

/* --- хиро с шейдером --- */
.mk-sh-hero{display:flex;align-items:flex-end;min-height:var(--sh-h,460px);overflow:hidden;border-radius:var(--mk-radius,24px);background:#0f1117;isolation:isolate;box-shadow:0 24px 60px -30px rgba(15,17,23,.55)}
.mk-sh-hero::after{content:"";position:absolute;inset:0;z-index:1;background:linear-gradient(180deg,rgba(8,10,16,.06) 0%,rgba(8,10,16,.26) 52%,rgba(8,10,16,.8) 100%);pointer-events:none}
.mk-sh-copy{position:relative;z-index:2;width:100%;max-width:640px;padding:clamp(22px,4vw,46px);color:#fff}
.mk-sh-badge{display:inline-flex;align-items:center;gap:7px;margin-bottom:14px;padding:6px 12px;border:1px solid rgba(255,255,255,.26);border-radius:999px;background:rgba(255,255,255,.12);font-size:11px;font-weight:700;letter-spacing:.06em;line-height:1.2;text-transform:uppercase;color:#fff;-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}
.mk-sh-badge::before{content:"";flex:none;width:6px;height:6px;border-radius:50%;background:currentColor;opacity:.85}
.mk-sh-title{margin:0;font-size:clamp(28px,4.6vw,54px);font-weight:800;line-height:1.02;letter-spacing:-.035em;color:#fff;text-wrap:balance;overflow-wrap:break-word;text-shadow:0 2px 24px rgba(8,10,16,.25)}
.mk-sh-text{margin:14px 0 0;max-width:520px;font-size:clamp(14.5px,1.5vw,17.5px);line-height:1.55;color:rgba(255,255,255,.86)}
.mk-sh-act{display:flex;flex-wrap:wrap;gap:10px;margin-top:24px}
.mk-sh-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:46px;margin:0;padding:12px 24px;border:0;border-radius:999px;background:#fff;font-size:14px;font-weight:700;line-height:1.2;color:#14161c;cursor:pointer;transition:transform .15s,filter .15s;-webkit-appearance:none;appearance:none}
.mk-sh-btn:hover{transform:translateY(-1px);filter:brightness(.96)}
.mk-sh-btn:focus-visible{outline:2px solid #fff;outline-offset:3px}
.mk-sh-btn--ghost{border:1px solid rgba(255,255,255,.4);background:rgba(255,255,255,.12);color:#fff;-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}
.mk-sh-hero--center{align-items:center;justify-content:center;text-align:center}
.mk-sh-hero--center .mk-sh-copy{margin:0 auto}
.mk-sh-hero--center .mk-sh-text{margin-left:auto;margin-right:auto}
.mk-sh-hero--center .mk-sh-act{justify-content:center}
.mk-sh-hero--center::after{background:linear-gradient(180deg,rgba(8,10,16,.34) 0%,rgba(8,10,16,.2) 50%,rgba(8,10,16,.42) 100%)}
/* светлый вариант */
.mk-sh-hero--light::after{background:linear-gradient(180deg,rgba(255,255,255,.55) 0%,rgba(255,255,255,.78) 55%,rgba(255,255,255,.94) 100%)}
.mk-sh-hero--light .mk-sh-copy{color:var(--mk-ink,#14161c)}
.mk-sh-hero--light .mk-sh-title{color:var(--mk-ink,#14161c);text-shadow:none}
.mk-sh-hero--light .mk-sh-text{color:#3d4452}
.mk-sh-hero--light .mk-sh-badge{border-color:rgba(20,22,28,.14);background:rgba(255,255,255,.62);color:var(--mk-ink,#14161c)}
.mk-sh-hero--light .mk-sh-btn{background:var(--mk-ink,#14161c);color:#fff}
.mk-sh-hero--light .mk-sh-btn--ghost{border-color:rgba(20,22,28,.22);background:rgba(255,255,255,.5);color:var(--mk-ink,#14161c)}
.mk-sh-hero--light .mk-sh-btn:focus-visible{outline-color:var(--mk-ink,#14161c)}

/* --- карточка с шейдером --- */
.mk-sh-card{position:relative;max-width:420px;margin:0 auto;overflow:hidden;border-radius:22px;background:#0f1117;color:#fff;isolation:isolate;box-shadow:0 22px 50px -24px rgba(15,17,23,.55)}
.mk-sh-card::after{content:"";position:absolute;inset:0;z-index:1;background:linear-gradient(180deg,rgba(8,10,16,.04) 0%,rgba(8,10,16,.38) 56%,rgba(8,10,16,.86) 100%);pointer-events:none}
.mk-sh-card-in{position:relative;z-index:2;display:flex;flex-direction:column;justify-content:flex-end;min-height:var(--sh-h,250px);padding:clamp(18px,3vw,26px)}
.mk-sh-card .mk-sh-badge{margin-bottom:auto}
.mk-sh-card-t{margin:0;font-size:clamp(20px,2.6vw,26px);font-weight:800;line-height:1.1;letter-spacing:-.025em;color:#fff;text-wrap:balance}
.mk-sh-card-p{margin:8px 0 0;font-size:13.5px;line-height:1.55;color:rgba(255,255,255,.84)}
.mk-sh-card-meta{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;margin-top:14px;padding-top:12px;border-top:1px solid rgba(255,255,255,.18);font-size:12px;font-weight:700;line-height:1.2;color:rgba(255,255,255,.82)}
.mk-sh-card-meta strong{font-size:16px;font-weight:800;color:#fff;font-variant-numeric:tabular-nums}
.mk-sh-card--light{color:var(--mk-ink,#14161c)}
.mk-sh-card--light::after{background:linear-gradient(180deg,rgba(255,255,255,.42) 0%,rgba(255,255,255,.72) 55%,rgba(255,255,255,.93) 100%)}
.mk-sh-card--light .mk-sh-card-t{color:var(--mk-ink,#14161c)}
.mk-sh-card--light .mk-sh-card-p{color:#3d4452}
.mk-sh-card--light .mk-sh-card-meta{border-top-color:rgba(20,22,28,.14);color:#3d4452}
.mk-sh-card--light .mk-sh-card-meta strong{color:var(--mk-ink,#14161c)}
.mk-sh-card--light .mk-sh-badge{border-color:rgba(20,22,28,.14);background:rgba(255,255,255,.62);color:var(--mk-ink,#14161c)}

/* --- полоса-разделитель с шейдером --- */
.mk-sh-band{display:flex;align-items:center;justify-content:center;min-height:var(--sh-h,140px);overflow:hidden;padding:18px 24px;border-radius:20px;background:#0f1117;isolation:isolate;text-align:center}
.mk-sh-band::after{content:"";position:absolute;inset:0;z-index:1;background:rgba(8,10,16,.28);pointer-events:none}
.mk-sh-band-in{position:relative;z-index:2;display:flex;flex-direction:column;align-items:center;gap:5px;max-width:680px;color:#fff}
.mk-sh-band-t{margin:0;font-size:clamp(18px,2.4vw,26px);font-weight:800;line-height:1.15;letter-spacing:-.025em;color:#fff;text-wrap:balance}
.mk-sh-band-s{margin:0;font-size:13px;font-weight:600;line-height:1.45;color:rgba(255,255,255,.84)}
.mk-sh-band--light::after{background:rgba(255,255,255,.5)}
.mk-sh-band--light .mk-sh-band-t{color:var(--mk-ink,#14161c)}
.mk-sh-band--light .mk-sh-band-s{color:#3d4452}

@media (prefers-reduced-motion:reduce){
  .mk-sh-btn{transition:none}
}
/* --- адаптивность: блок тянется по ширине вёрстки --- */
.mk-shader,.mk-sh-card{max-width:none;width:100%;margin-left:0;margin-right:0}
.mk-sh-copy{max-width:min(640px,100%)}
.mk-sh-text{max-width:min(520px,100%)}
.mk-sh-band-in{max-width:min(680px,100%)}

.mk-shader{container-type:inline-size}
.mk-sh-title{font-size:clamp(24px,4.6cqi,54px)}
.mk-sh-text{font-size:clamp(14px,1.5cqi,17.5px)}
.mk-sh-card-t{font-size:clamp(18px,2.6cqi,26px)}
.mk-sh-band-t{font-size:clamp(17px,2.4cqi,26px)}`;
