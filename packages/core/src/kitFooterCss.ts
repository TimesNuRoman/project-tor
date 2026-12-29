// Стили подвалов сайта кита (mk-footer). Исходник — /workspace/tools/kit-footer.css.
export const KIT_FOOTER_CSS_MARK = '/* mk-footer v1 */';
export const KIT_FOOTER_CSS = `/* mk-footer v1 */
.mk-footer{display:block;max-width:1100px;margin:0 auto;padding:clamp(24px,3.6vw,44px) clamp(18px,3.4vw,40px);background:var(--mk-card,#fff);border:1px solid var(--mk-line,#e6eaf1);border-radius:var(--mk-radius,20px);box-shadow:0 8px 28px rgba(20,22,28,.05);color:var(--mk-ink,#14161c);font-family:var(--mk-font,inherit);-webkit-font-smoothing:antialiased;text-align:left}
.mk-footer *,.mk-footer *::before,.mk-footer *::after{box-sizing:border-box}
.mk-footer [hidden]{display:none!important}
.mk-footer a{color:inherit;text-decoration:none}
.mk-footer a:hover{color:var(--mk-accent,#2f5fe0)}
.mk-footer :where(h2,h3,p,ul){margin:0}
.mk-footer ul{list-style:none;padding:0}
.mk-footer-brand{display:inline-flex;align-items:center;gap:10px;font-size:19px;font-weight:800;letter-spacing:-.02em;line-height:1.1;color:var(--mk-ink,#14161c)}
.mk-footer-logo{display:inline-flex;align-items:center;justify-content:center;flex:none;width:36px;height:36px;border-radius:11px;background:var(--mk-accent,#2f5fe0);color:#fff;font-size:16px;font-weight:800;line-height:1}
.mk-footer-about{margin-top:10px;max-width:330px;font-size:13.5px;line-height:1.55;color:var(--mk-muted,#5f6675)}
.mk-footer-links{display:flex;flex-wrap:wrap;gap:8px 18px}
.mk-footer-links a{font-size:13px;font-weight:600;color:var(--mk-muted,#5f6675)}
.mk-footer-links a:hover{color:var(--mk-accent,#2f5fe0)}
.mk-footer-bottom{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px 18px;margin-top:22px;padding-top:16px;border-top:1px solid var(--mk-line,#e6eaf1);font-size:12.5px;color:var(--mk-muted,#5f6675)}
.mk-footer-copy{font-variant-numeric:tabular-nums}

/* --- минимальный: одна строка --- */
.mk-ft-mini{padding:15px clamp(16px,3vw,28px)}
.mk-ft-mini .mk-footer-bottom{margin-top:0;padding-top:0;border-top:0}

/* --- простой: бренд и контакты --- */
.mk-ft-simple-top{display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:16px 28px}
.mk-ft-contact{display:flex;flex-direction:column;align-items:flex-end;gap:6px}
.mk-ft-contact a{font-size:14.5px;font-weight:700;line-height:1.3;color:var(--mk-ink,#14161c)}
.mk-ft-contact a:hover{color:var(--mk-accent,#2f5fe0)}
.mk-footer-tel{font-variant-numeric:tabular-nums}

/* --- колонки: бренд + ссылки + соцсети --- */
.mk-ft-cols-grid{display:grid;grid-template-columns:minmax(220px,1.5fr) repeat(auto-fit,minmax(140px,1fr));gap:24px 28px}
.mk-ft-col h3{font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--mk-muted,#5f6675)}
.mk-ft-col ul{margin-top:10px;display:flex;flex-direction:column;gap:8px}
.mk-ft-col a{font-size:13.5px;font-weight:600;line-height:1.35;color:var(--mk-ink,#14161c)}
.mk-ft-col a:hover{color:var(--mk-accent,#2f5fe0)}
.mk-ft-social{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}
.mk-ft-social a{display:inline-flex;align-items:center;justify-content:center;min-width:34px;height:34px;padding:0 10px;border:1px solid var(--mk-line,#e6eaf1);border-radius:10px;background:var(--mk-soft,#f4f6fb);font-size:12px;font-weight:700;line-height:1;color:var(--mk-ink,#14161c)}
.mk-ft-social a:hover{border-color:var(--mk-accent,#2f5fe0);color:var(--mk-accent,#2f5fe0)}

/* --- с призывом --- */
.mk-ft-cta-top{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(220px,1fr);gap:22px 34px;align-items:center}
.mk-ft-cta-title{font-size:clamp(24px,3.6vw,36px);line-height:1.1;letter-spacing:-.025em;font-weight:800;color:var(--mk-ink,#14161c)}
.mk-ft-cta-text{margin-top:10px;max-width:460px;font-size:14.5px;line-height:1.55;color:var(--mk-muted,#5f6675)}
.mk-ft-cta-act{margin-top:18px}
.mk-ft-cta-btn{display:inline-flex;align-items:center;padding:13px 22px;border-radius:999px;background:var(--mk-accent,#2f5fe0);color:#fff;font-size:14px;font-weight:700;line-height:1;transition:filter .18s}
.mk-ft-cta-btn:hover{filter:brightness(1.08);color:#fff}
.mk-ft-cta-list{display:flex;flex-direction:column;gap:10px;padding-left:22px;border-left:2px solid var(--mk-line,#e6eaf1)}
.mk-ft-cta-list a,.mk-ft-cta-list span{font-size:14px;line-height:1.45;color:var(--mk-ink,#14161c)}
.mk-ft-cta-list small{display:block;margin-bottom:2px;font-size:11px;font-weight:700;letter-spacing:.07em;text-transform:uppercase;color:var(--mk-muted,#5f6675)}

/* --- с подпиской --- */
.mk-ft-news-top{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(260px,1fr);gap:22px 34px;align-items:start}
.mk-ft-news-title{margin-top:14px;font-size:clamp(21px,3vw,30px);line-height:1.12;letter-spacing:-.025em;font-weight:800;color:var(--mk-ink,#14161c)}
.mk-ft-news-text{margin-top:10px;max-width:430px;font-size:14px;line-height:1.55;color:var(--mk-muted,#5f6675)}
.mk-ft-news-points{display:flex;flex-direction:column;gap:7px;margin-top:14px}
.mk-ft-news-points li{position:relative;padding-left:22px;font-size:13px;line-height:1.45;color:var(--mk-ink,#14161c)}
.mk-ft-news-points li::before{content:"";position:absolute;left:0;top:5px;width:11px;height:11px;border-radius:50%;background:var(--mk-accent,#2f5fe0);box-shadow:inset 0 0 0 3px rgba(255,255,255,.85)}
.mk-ft-news-form{display:flex;gap:8px;padding:6px;border:1px solid var(--mk-line,#dbe1ec);border-radius:14px;background:var(--mk-soft,#f4f6fb)}
.mk-ft-news-form:focus-within{border-color:var(--mk-accent,#2f5fe0);box-shadow:0 0 0 3px rgba(47,95,224,.12)}
.mk-ft-news-form input{flex:1 1 auto;min-width:0;padding:10px 12px;border:0;border-radius:10px;background:transparent;color:var(--mk-ink,#14161c);font:inherit;font-size:14px;outline:none}
.mk-ft-news-form button{flex:none;padding:11px 18px;border:0;border-radius:10px;background:var(--mk-accent,#2f5fe0);color:#fff;font:inherit;font-size:13.5px;font-weight:700;line-height:1;cursor:pointer}
.mk-ft-news-form button:hover{filter:brightness(1.08)}
.mk-ft-news-note{margin-top:9px;font-size:12px;line-height:1.45;color:var(--mk-muted,#5f6675)}
.mk-ft-news-ok{margin-top:2px;padding:12px 14px;border-radius:12px;background:rgba(47,95,224,.08);color:var(--mk-accent,#2f5fe0);font-size:13.5px;font-weight:700;line-height:1.4}

.mk-footer.mk-ft-cols,.mk-footer.mk-ft-cta,.mk-footer.mk-ft-news{container-type:inline-size}
@media (max-width:640px){
  .mk-footer .mk-ft-cta-top,.mk-footer .mk-ft-news-top{grid-template-columns:1fr}
  .mk-footer .mk-ft-contact{align-items:flex-start}
  .mk-footer .mk-ft-cta-list{padding-left:14px}
  .mk-footer .mk-ft-news-form{flex-direction:column}
  .mk-footer .mk-ft-news-form button{width:100%}
}
/* --- адаптивность: подвал тянется по ширине вёрстки --- */
.mk-footer{max-width:none;width:100%;margin-left:0;margin-right:0;padding:clamp(20px,2.8%,44px) clamp(14px,2.6%,40px)}
.mk-footer .mk-ft-cols-grid{grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr))}
.mk-footer .mk-ft-cta-top,.mk-footer .mk-ft-news-top{grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr))}`;
