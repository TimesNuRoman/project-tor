// Стили компонентов «Поля и ввод» кита (kit-inputs). Исходник — /workspace/tools/kit-inputs.css.
export const KIT_INPUTS_CSS_MARK = '/* mk-inputs v1 */';
export const KIT_INPUTS_CSS = `/* mk-inputs v1 */
.mk-inputs{display:block;max-width:780px;margin:0 auto;padding:clamp(20px,3.4vw,32px) clamp(16px,3vw,30px);background:var(--mk-card,#fff);border:1px solid var(--mk-line,#e6eaf1);border-radius:var(--mk-radius,18px);box-shadow:0 8px 28px rgba(20,22,28,.05)}
.mk-inputs,.mk-inputs *,.mk-inputs *::before,.mk-inputs *::after{box-sizing:border-box}
.mk-inputs [hidden]{display:none!important}
.mk-inputs :where(h2,h3,p){margin:0}
.mk-inputs :where(button,input,select,textarea){font:inherit;color:inherit}
.mk-in-head{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:6px 14px;margin-bottom:16px}
.mk-in-title{margin:0;font-size:clamp(18px,2.2vw,22px);line-height:1.15;font-weight:800;letter-spacing:-.02em;color:var(--mk-ink,#14161c)}
.mk-in-sub{font-size:12.5px;font-weight:600;color:var(--mk-muted,#5f6675);white-space:nowrap;font-variant-numeric:tabular-nums}
.mk-in-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px 16px}
.mk-in-grid--merge{grid-template-columns:repeat(2,minmax(0,1fr))}
.mk-in-field{display:flex;flex-direction:column;gap:6px;min-width:0}
.mk-in-field--area{grid-column:1 / -1}
.mk-in-label{display:block;font-size:12.5px;font-weight:700;letter-spacing:.01em;color:var(--mk-ink,#14161c)}
.mk-in-box{position:relative;display:flex;align-items:center;min-width:0}
.mk-in-input,.mk-in-area,.mk-in-sel{width:100%;min-width:0;border:1px solid var(--mk-line,#e6eaf1);border-radius:11px;background:#fff;font:inherit;font-size:13.5px;color:var(--mk-ink,#14161c);outline:none;transition:border-color .15s,box-shadow .15s}
.mk-in-input{height:40px;padding:0 36px 0 12px}
.mk-in-input[type="search"]::-webkit-search-cancel-button{-webkit-appearance:none;appearance:none;display:none}
.mk-in-box--pw .mk-in-clear{right:36px}
.mk-in-area{display:block;min-height:84px;padding:10px 12px 22px;line-height:1.45;resize:vertical}
.mk-in-input::placeholder,.mk-in-area::placeholder{color:#98a0b0}
.mk-in-input:focus,.mk-in-area:focus,.mk-in-sel:focus{border-color:var(--mk-accent,#2f5fe0);box-shadow:0 0 0 3px rgba(47,95,224,.14)}
.mk-in-field.is-ok .mk-in-input,.mk-in-field.is-ok .mk-in-area{border-color:#1f9d61}
.mk-in-field.is-err .mk-in-input,.mk-in-field.is-err .mk-in-area{border-color:#d6455a}
.mk-in-field.is-ok .mk-in-input:focus,.mk-in-field.is-ok .mk-in-area:focus{box-shadow:0 0 0 3px rgba(31,157,97,.16)}
.mk-in-field.is-err .mk-in-input:focus,.mk-in-field.is-err .mk-in-area:focus{box-shadow:0 0 0 3px rgba(214,69,90,.16)}
.mk-in-clear{position:absolute;right:6px;top:50%;display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;margin:0;padding:0;border:0;border-radius:50%;background:none;color:#8a92a3;font:inherit;font-size:17px;line-height:1;cursor:pointer;transform:translateY(-50%)}
.mk-in-clear:hover{background:var(--mk-soft,#f4f6fb);color:var(--mk-ink,#14161c)}
.mk-in-clear:focus-visible{outline:2px solid var(--mk-accent,#2f5fe0);outline-offset:1px}
.mk-in-eye{position:absolute;right:6px;top:50%;display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;margin:0;padding:0;border:0;border-radius:8px;background:none;color:#7a8294;cursor:pointer;transform:translateY(-50%)}
.mk-in-eye:hover{background:var(--mk-soft,#f4f6fb);color:var(--mk-ink,#14161c)}
.mk-in-eye:focus-visible{outline:2px solid var(--mk-accent,#2f5fe0);outline-offset:1px}
.mk-in-eye svg{display:block}
.mk-in-eye[aria-pressed="true"] .mk-in-eye-open{display:none}
.mk-in-eye[aria-pressed="false"] .mk-in-eye-off{display:none}
.mk-in-count{position:absolute;right:10px;bottom:6px;font-size:11px;font-weight:600;color:#98a0b0;pointer-events:none;font-variant-numeric:tabular-nums}
.mk-in-hint{display:block;font-size:11.5px;font-weight:600;line-height:1.3;color:var(--mk-muted,#5f6675)}
.mk-in-hint:empty{display:none}
.mk-in-hint.is-err{color:#c0384b}
.mk-in-hint.is-ok{color:#12804f}

/* --- выпадающий список --- */
.mk-in-box--sel{display:block}
.mk-in-sel{display:block;height:40px;padding:0 36px 0 12px;-webkit-appearance:none;appearance:none;cursor:pointer}
.mk-in-caret{position:absolute;right:12px;top:50%;display:inline-flex;color:#7a8294;pointer-events:none;transform:translateY(-50%)}
.mk-in-out{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 10px;margin:14px 0 0;padding:10px 12px;border:1px dashed var(--mk-line,#dfe4ee);border-radius:12px;background:var(--mk-soft,#f7f9fc);font-size:13px;line-height:1.45;color:var(--mk-ink,#14161c)}
.mk-in-out-tag{flex:none;padding:2px 8px;border-radius:999px;background:rgba(47,95,224,.1);color:var(--mk-accent,#2f5fe0);font-size:10.5px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;line-height:1.5}
.mk-in-out-text{flex:1 1 140px;min-width:0;font-weight:600;overflow-wrap:anywhere}

/* --- чекбоксы, радио, переключатели --- */
.mk-in-choice-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:8px}
.mk-in-choice{display:flex;align-items:center;gap:10px;min-width:0;padding:10px 12px;border:1px solid var(--mk-line,#e6eaf1);border-radius:12px;background:#fff;font-size:13.5px;font-weight:600;line-height:1.3;color:var(--mk-ink,#14161c);cursor:pointer;transition:border-color .15s,background .15s}
.mk-in-choice:hover{background:var(--mk-soft,#f7f9fc)}
.mk-in-choice:focus-within{border-color:var(--mk-accent,#2f5fe0);box-shadow:0 0 0 3px rgba(47,95,224,.12)}
.mk-in-choice input[type="checkbox"],.mk-in-choice input[type="radio"]{flex:none;width:18px;height:18px;margin:0;accent-color:var(--mk-accent,#2f5fe0);cursor:pointer}
.mk-in-choice--switch input[type="checkbox"]{position:relative;width:42px;height:24px;-webkit-appearance:none;appearance:none;border-radius:999px;background:#cfd5df;accent-color:auto;transition:background .18s}
.mk-in-choice--switch input[type="checkbox"]::after{content:"";position:absolute;top:3px;left:3px;width:18px;height:18px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(14,17,24,.3);transition:transform .18s}
.mk-in-choice--switch input[type="checkbox"]:checked{background:var(--mk-accent,#2f5fe0)}
.mk-in-choice--switch input[type="checkbox"]:checked::after{transform:translateX(18px)}
.mk-in-choice--switch input[type="checkbox"]:focus-visible{outline:2px solid var(--mk-accent,#2f5fe0);outline-offset:2px}
.mk-in-choice-text{min-width:0;overflow-wrap:break-word}

/* --- счётчик количества --- */
.mk-in-stepper-box{max-width:520px}
.mk-in-stepper{display:inline-flex;align-items:center;border:1px solid var(--mk-line,#e6eaf1);border-radius:12px;background:#fff;overflow:hidden}
.mk-in-step{display:inline-flex;align-items:center;justify-content:center;width:42px;height:40px;margin:0;padding:0;border:0;background:none;font:inherit;font-size:19px;font-weight:600;line-height:1;color:var(--mk-ink,#14161c);cursor:pointer;transition:background .15s}
.mk-in-step:hover{background:var(--mk-soft,#f4f6fb)}
.mk-in-step:disabled{opacity:.35;cursor:not-allowed;background:none}
.mk-in-step:focus-visible{outline:2px solid var(--mk-accent,#2f5fe0);outline-offset:-2px;border-radius:8px}
.mk-in-qty{width:64px;height:40px;margin:0;padding:0 4px;border:0;border-left:1px solid var(--mk-line,#e6eaf1);border-right:1px solid var(--mk-line,#e6eaf1);background:#fff;font:inherit;font-size:14px;font-weight:700;text-align:center;color:var(--mk-ink,#14161c);outline:none;font-variant-numeric:tabular-nums}
.mk-in-qty:focus{background:rgba(47,95,224,.05)}

/* --- подстановка значений --- */
.mk-in-merged-wrap{margin:16px 0 0;padding:14px 16px;border:1px dashed var(--mk-line,#dfe4ee);border-radius:14px;background:var(--mk-soft,#f7f9fc)}
.mk-in-merged{margin:8px 0 0;font-size:14px;line-height:1.6;color:var(--mk-ink,#14161c);overflow-wrap:anywhere}
.mk-in-mark{padding:1px 4px;border-radius:5px;background:rgba(47,95,224,.12);color:#1d3f9e;font-weight:700}
.mk-in-copy{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:36px;margin:12px 0 0;padding:0 14px;border:1px solid var(--mk-line,#e6eaf1);border-radius:10px;background:#fff;font:inherit;font-size:12.5px;font-weight:700;color:var(--mk-ink,#14161c);cursor:pointer;transition:background .15s,border-color .15s}
.mk-in-copy:hover{border-color:#cfd6e4;background:#fff}
.mk-in-copy:focus-visible{outline:2px solid var(--mk-accent,#2f5fe0);outline-offset:2px}
.mk-in-copied{display:inline-block;margin-left:10px;font-size:12px;font-weight:600;color:#12804f}
.mk-in-copied:empty{display:none}

@media (max-width:640px){
  .mk-in-grid,.mk-in-grid--merge{grid-template-columns:1fr}
  .mk-in-choice-list{grid-template-columns:1fr}
  .mk-in-stepper-box{max-width:none}
}
@media (prefers-reduced-motion:reduce){
  .mk-in-input,.mk-in-area,.mk-in-sel,.mk-in-choice,.mk-in-choice--switch input,.mk-in-choice--switch input::after,.mk-in-step,.mk-in-copy{transition:none}
}
/* --- адаптивность: блок тянется по ширине вёрстки --- */
.mk-inputs{max-width:none;width:100%;margin-left:0;margin-right:0;padding:clamp(18px,2.8%,32px) clamp(14px,2.4%,30px)}
.mk-in-grid,.mk-in-grid--merge{grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr))}
.mk-in-choice-list{grid-template-columns:repeat(auto-fit,minmax(min(190px,100%),1fr))}
.mk-in-stepper-box{max-width:none}

.mk-inputs{container-type:inline-size}
.mk-in-title{font-size:clamp(17px,2.2cqi,22px)}`;
