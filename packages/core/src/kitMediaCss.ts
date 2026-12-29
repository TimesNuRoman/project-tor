// Стили компонентов «Медиа и фото» кита (mk-media). Исходник — /workspace/tools/kit-media.css.
export const KIT_MEDIA_CSS_MARK = '/* mk-media v1 */';
export const KIT_MEDIA_CSS = `/* mk-media v1 */
.mk-media{display:block;max-width:1040px;margin:0 auto;padding:clamp(20px,3.4vw,34px) clamp(16px,3vw,30px);background:var(--mk-card,#fff);border:1px solid var(--mk-line,#e6eaf1);border-radius:var(--mk-radius,20px);box-shadow:0 8px 28px rgba(20,22,28,.05)}
.mk-media,.mk-media *,.mk-media *::before,.mk-media *::after{box-sizing:border-box}
.mk-media [hidden]{display:none!important}
.mk-media img{display:block;max-width:100%;border:0}
.mk-media-head{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:6px 14px;margin-bottom:16px}
.mk-media-title{margin:0;font-size:clamp(19px,2.4vw,24px);line-height:1.15;font-weight:800;letter-spacing:-.02em;color:var(--mk-ink,#14161c)}
.mk-media-sub{font-size:12.5px;font-weight:600;color:var(--mk-muted,#5f6675);white-space:nowrap;font-variant-numeric:tabular-nums}

/* --- хиро с фото --- */
.mk-hero{position:relative;display:grid;grid-template-columns:minmax(0,1.08fr) minmax(0,.92fr);align-items:center;gap:clamp(20px,4vw,52px);max-width:1100px;padding:clamp(24px,4vw,56px) clamp(20px,4vw,52px);overflow:hidden}
.mk-hero-copy{min-width:0}
.mk-hero-badge{display:inline-flex;align-items:center;gap:7px;max-width:100%;padding:6px 12px;border:1px solid var(--mk-line,#e6eaf1);border-radius:999px;background:var(--mk-soft,#f4f6fb);color:var(--mk-muted,#5f6675);font-size:11.5px;font-weight:700;letter-spacing:.05em;line-height:1.2;text-transform:uppercase}
.mk-hero-badge::before{content:"";flex:none;width:6px;height:6px;border-radius:50%;background:var(--mk-accent,#2f5fe0)}
.mk-hero-title{margin:16px 0 0;font-size:clamp(30px,4.6vw,52px);line-height:1.04;letter-spacing:-.03em;font-weight:800;color:var(--mk-ink,#14161c);text-wrap:balance;overflow-wrap:break-word}
.mk-hero-text{margin:16px 0 0;max-width:500px;font-size:clamp(15px,1.5vw,18px);line-height:1.55;color:var(--mk-muted,#5f6675)}
.mk-hero-act{display:flex;flex-wrap:wrap;gap:10px;margin-top:26px}
.mk-hero-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:14px 24px;border-radius:999px;background:var(--mk-accent,#2f5fe0);color:#fff;font-size:14.5px;font-weight:700;line-height:1;text-decoration:none;box-shadow:0 12px 26px -12px rgba(47,95,224,.75);transition:transform .15s,filter .15s}
.mk-hero-btn:hover{filter:brightness(1.07);transform:translateY(-1px)}
.mk-hero-btn:focus-visible{outline:2px solid var(--mk-accent,#2f5fe0);outline-offset:3px}
.mk-hero-art{position:relative;margin:0;aspect-ratio:4/3;border-radius:16px;overflow:hidden;background:#e9ecf1;box-shadow:0 24px 50px -24px rgba(20,22,28,.4)}
.mk-hero-img{width:100%;height:100%;object-fit:cover}
/* фото на весь фон */
.mk-hero--bg{display:block;min-height:420px;padding:clamp(44px,7vw,96px) clamp(22px,5vw,64px);background:#14161c}
.mk-hero--bg .mk-hero-copy{position:relative;z-index:1;max-width:620px}
.mk-hero--bg .mk-hero-art{position:absolute;inset:0;aspect-ratio:auto;border-radius:0;box-shadow:none;background:#14161c}
.mk-hero--bg .mk-hero-art::after{content:"";position:absolute;inset:0;background:linear-gradient(100deg,rgba(10,14,24,.82) 0%,rgba(10,14,24,.56) 50%,rgba(10,14,24,.18) 100%)}
.mk-hero--bg .mk-hero-badge{border-color:rgba(255,255,255,.24);background:rgba(255,255,255,.12);color:#fff}
.mk-hero--bg .mk-hero-title{color:#fff}
.mk-hero--bg .mk-hero-text{color:rgba(255,255,255,.84)}

/* --- галерея фото --- */
.mk-gallery-grid{--mk-cols:3;display:grid;grid-template-columns:repeat(var(--mk-cols,3),minmax(0,1fr));gap:10px}
.mk-gallery-cell{position:relative;display:block;width:100%;margin:0;padding:0;border:0;border-radius:14px;overflow:hidden;background:#e9ecf1;aspect-ratio:4/3;font:inherit;color:inherit;text-align:left;cursor:zoom-in;transition:box-shadow .2s; -webkit-appearance:none;appearance:none}
.mk-gallery-cell img{width:100%;height:100%;object-fit:cover;transition:transform .45s cubic-bezier(.2,.7,.2,1)}
.mk-gallery-cell:hover img{transform:scale(1.05)}
.mk-gallery-cell:hover{box-shadow:0 16px 32px -16px rgba(20,22,28,.45)}
.mk-gallery-cell:focus-visible{outline:2px solid var(--mk-accent,#2f5fe0);outline-offset:2px}
.mk-gallery-tag{position:absolute;left:10px;bottom:10px;max-width:calc(100% - 20px);padding:5px 10px;border-radius:999px;background:rgba(14,17,24,.62);color:#fff;font-size:12px;font-weight:600;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;pointer-events:none;backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}
/* просмотр фото поверх страницы */
.mk-light{position:fixed;inset:0;z-index:9990;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(8,10,16,.88);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px)}
.mk-light-box{position:relative;display:flex;flex-direction:column;gap:10px;min-width:0;max-width:min(920px,100%);max-height:100%}
.mk-light-img{display:block;width:auto;height:auto;max-width:100%;max-height:calc(100vh - 130px);margin:0 auto;border-radius:12px;object-fit:contain;background:#111;box-shadow:0 30px 80px -20px rgba(0,0,0,.65)}
.mk-light-bar{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:20px;padding:0 2px;color:#fff;font-size:13.5px}
.mk-light-cap{min-width:0;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mk-light-count{margin-left:auto;opacity:.7;white-space:nowrap;font-variant-numeric:tabular-nums}
.mk-light-btn{position:absolute;top:50%;transform:translateY(-50%);display:inline-flex;align-items:center;justify-content:center;width:42px;height:42px;margin:0;padding:0;border:0;border-radius:50%;background:rgba(255,255,255,.14);color:#fff;font:inherit;font-size:24px;line-height:1;cursor:pointer;transition:background .15s;-webkit-appearance:none;appearance:none}
.mk-light-btn:hover{background:rgba(255,255,255,.28)}
.mk-light-btn:focus-visible{outline:2px solid #fff;outline-offset:2px}
.mk-light-prev{left:-56px}
.mk-light-next{right:-56px}
.mk-light-close{top:-44px;right:0;width:34px;height:34px;transform:none;font-size:21px}

/* --- скриншоты в рамке --- */
.mk-shots-stage{position:relative}
.mk-shots-frame{border-radius:14px;overflow:hidden;background:#0f1116;box-shadow:0 22px 44px -28px rgba(20,22,28,.6)}
.mk-shots-bar{display:flex;align-items:center;gap:10px;height:30px;padding:0 12px;background:#eef0f4;border-bottom:1px solid #e0e3ea}
.mk-shots-dots{display:inline-flex;flex:none;gap:5px}
.mk-shots-dots i{display:block;width:9px;height:9px;border-radius:50%;background:#cfd4dd}
.mk-shots-dots i:nth-child(1){background:#ff6b61}
.mk-shots-dots i:nth-child(2){background:#ffc043}
.mk-shots-dots i:nth-child(3){background:#3ecf6e}
.mk-shots-url{flex:1 1 auto;min-width:0;height:18px;padding:0 10px;border-radius:999px;background:#fff;color:#7a8190;font-size:11px;line-height:18px;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mk-shots-view{position:relative;background:#0f1116}
.mk-shots-img{width:100%;height:auto;aspect-ratio:16/10;object-fit:cover;object-position:top center;background:#0f1116}
.mk-shots-frame--phone{max-width:236px;margin:0 auto;padding:8px;border-radius:30px;background:#14161c}
.mk-shots-frame--phone .mk-shots-view{border-radius:22px;overflow:hidden}
.mk-shots-frame--phone .mk-shots-view::before{content:"";position:absolute;top:7px;left:50%;z-index:1;width:62px;height:16px;margin-left:-31px;border-radius:999px;background:#14161c}
.mk-shots-frame--phone .mk-shots-img{aspect-ratio:9/19;object-position:top center}
.mk-shots-frame--none{border-radius:12px}
.mk-shots-frame--none .mk-shots-bar{display:none}
.mk-shots-nav{display:flex;align-items:center;gap:10px;margin-top:12px}
.mk-shots-thumbs{display:flex;flex:1 1 auto;gap:8px;min-width:0;padding:2px;overflow-x:auto;scrollbar-width:none}
.mk-shots-thumbs::-webkit-scrollbar{display:none}
.mk-shots-thumb{flex:none;width:72px;height:48px;margin:0;padding:0;border:0;border-radius:8px;overflow:hidden;background:#e9ecf1;opacity:.55;cursor:pointer;transition:opacity .15s;-webkit-appearance:none;appearance:none}
.mk-shots-thumb img{width:100%;height:100%;object-fit:cover;object-position:top center}
.mk-shots-thumb:hover{opacity:.85}
.mk-shots-thumb.is-on{opacity:1;box-shadow:0 0 0 2px var(--mk-accent,#2f5fe0)}
.mk-shots-thumb:focus-visible{outline:2px solid var(--mk-accent,#2f5fe0);outline-offset:2px}
.mk-shots-arrow{flex:none;display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;margin:0;padding:0;border:1px solid var(--mk-line,#e6eaf1);border-radius:50%;background:#fff;font:inherit;font-size:18px;line-height:1;color:var(--mk-ink,#14161c);cursor:pointer;-webkit-appearance:none;appearance:none}
.mk-shots-arrow:hover{background:var(--mk-soft,#f4f6fb)}
.mk-shots-arrow:focus-visible{outline:2px solid var(--mk-accent,#2f5fe0);outline-offset:2px}
.mk-shots-foot{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-top:10px}
.mk-shots-cap{min-width:0;font-size:13px;font-weight:600;color:var(--mk-ink,#14161c);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mk-shots-count{margin-left:auto;font-size:12px;color:var(--mk-muted,#5f6675);white-space:nowrap;font-variant-numeric:tabular-nums}

/* --- карточки с фото --- */
.mk-cards-grid{--mk-cols:3;display:grid;grid-template-columns:repeat(var(--mk-cols,3),minmax(0,1fr));gap:14px}
.mk-cards-item{display:flex;flex-direction:column;min-width:0;overflow:hidden;border:1px solid var(--mk-line,#e6eaf1);border-radius:16px;background:var(--mk-card,#fff);transition:transform .2s,box-shadow .2s}
.mk-cards-item:hover{transform:translateY(-2px);box-shadow:0 18px 36px -20px rgba(20,22,28,.4)}
.mk-cards-pic{margin:0;aspect-ratio:16/10;overflow:hidden;background:#e9ecf1}
.mk-cards-pic img{width:100%;height:100%;object-fit:cover;transition:transform .45s cubic-bezier(.2,.7,.2,1)}
.mk-cards-item:hover .mk-cards-pic img{transform:scale(1.05)}
.mk-cards-body{display:flex;flex:1 1 auto;flex-direction:column;gap:6px;padding:14px 16px 18px}
.mk-cards-name{margin:0;font-size:16.5px;line-height:1.25;font-weight:800;letter-spacing:-.01em;color:var(--mk-ink,#14161c)}
.mk-cards-text{margin:0;font-size:13.5px;line-height:1.5;color:var(--mk-muted,#5f6675)}

/* --- сравнение «до и после» --- */
.mk-compare-stage{--mk-pos:50%;position:relative;aspect-ratio:16/10;border-radius:16px;overflow:hidden;background:#e9ecf1;user-select:none;-webkit-user-select:none}
.mk-compare-stage:focus-within{outline:2px solid var(--mk-accent,#2f5fe0);outline-offset:3px}
.mk-compare-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;pointer-events:none}
.mk-compare-beforeimg{clip-path:inset(0 calc(100% - var(--mk-pos,50%)) 0 0);-webkit-clip-path:inset(0 calc(100% - var(--mk-pos,50%)) 0 0)}
.mk-compare-tag{position:absolute;top:12px;z-index:1;padding:5px 11px;border-radius:999px;background:rgba(14,17,24,.62);color:#fff;font-size:11.5px;font-weight:700;letter-spacing:.03em;line-height:1.2;text-transform:uppercase;pointer-events:none;backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}
.mk-compare-tag--l{left:12px}
.mk-compare-tag--r{right:12px}
.mk-compare-line{position:absolute;top:0;bottom:0;left:var(--mk-pos,50%);z-index:2;width:2px;margin-left:-1px;background:#fff;box-shadow:0 0 0 1px rgba(14,17,24,.16);pointer-events:none}
.mk-compare-grip{position:absolute;top:50%;left:50%;display:flex;align-items:center;justify-content:center;width:40px;height:40px;border-radius:50%;background:#fff;color:#14161c;transform:translate(-50%,-50%);box-shadow:0 8px 22px rgba(14,17,24,.35)}
.mk-compare-grip svg{display:block}
.mk-compare-range{position:absolute;inset:0;z-index:3;width:100%;height:100%;margin:0;padding:0;opacity:0;cursor:ew-resize;-webkit-appearance:none;appearance:none;background:transparent}

@media (max-width:820px){
  .mk-cards-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
}
@media (max-width:760px){
  .mk-hero{grid-template-columns:1fr;gap:22px;padding:24px 18px 20px;border-radius:18px}
  .mk-hero-art{aspect-ratio:16/10;border-radius:12px}
  .mk-hero-act{margin-top:20px}
  .mk-hero-btn{flex:1 1 auto}
  .mk-hero--bg{display:block;padding:40px 20px 44px;min-height:0}
  .mk-hero--bg .mk-hero-art{aspect-ratio:auto;border-radius:0}
  .mk-gallery-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
  .mk-light{padding:12px}
  .mk-light-img{max-height:calc(100vh - 150px);border-radius:10px}
  .mk-light-prev{left:4px}
  .mk-light-next{right:4px}
  .mk-light-close{top:6px;right:6px;z-index:2}
}
@media (max-width:560px){
  .mk-cards-grid{grid-template-columns:1fr}
}
@media (prefers-reduced-motion:reduce){
  .mk-gallery-cell,.mk-gallery-cell img,.mk-cards-item,.mk-cards-pic img,.mk-hero-btn{transition:none}
  .mk-gallery-cell:hover img,.mk-cards-item:hover .mk-cards-pic img,.mk-cards-item:hover,.mk-hero-btn:hover{transform:none}
}
/* --- адаптивность: блок тянется по ширине вёрстки --- */
.mk-media,.mk-hero{max-width:none;width:100%;margin-left:0;margin-right:0}
.mk-media{padding:clamp(18px,2.4%,34px) clamp(14px,2.2%,30px)}
.mk-hero{grid-template-columns:repeat(auto-fit,minmax(min(380px,100%),1fr));gap:clamp(20px,3.4%,52px);padding:clamp(20px,3.6%,56px) clamp(16px,3.4%,52px)}
.mk-hero--bg .mk-hero-copy{max-width:min(620px,100%)}
.mk-hero-text{max-width:min(500px,100%)}
.mk-cards-grid{grid-template-columns:repeat(auto-fit,minmax(min(max(220px,calc((100% - 14px * (var(--mk-cols,3) - 1)) / var(--mk-cols,3))),100%),1fr))}
.mk-gallery-grid{grid-template-columns:repeat(auto-fit,minmax(min(max(140px,calc((100% - 10px * (var(--mk-cols,3) - 1)) / var(--mk-cols,3))),100%),1fr))}

.mk-media.mk-hero,.mk-media.mk-cards,.mk-media.mk-compare{container-type:inline-size}
.mk-hero-title{font-size:clamp(24px,5.2cqi,52px)}
.mk-hero-text{font-size:clamp(14.5px,1.7cqi,18px)}
.mk-media-title{font-size:clamp(18px,2.4cqi,24px)}`;
