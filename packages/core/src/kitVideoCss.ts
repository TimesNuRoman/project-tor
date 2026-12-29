// Стили видео-блоков кита (mk-video). Исходник — /workspace/tools/kit-video.css.
export const KIT_VIDEO_CSS_MARK = '/* mk-video v1 */';
export const KIT_VIDEO_CSS = `/* mk-video v1 */
.mk-video{display:block;max-width:1040px;margin:0 auto;padding:clamp(20px,3.4vw,34px) clamp(16px,3vw,30px);background:var(--mk-card,#fff);border:1px solid var(--mk-line,#e6eaf1);border-radius:var(--mk-radius,20px);box-shadow:0 8px 28px rgba(20,22,28,.05);color:var(--mk-ink,#14161c);font-family:var(--mk-font,inherit)}
.mk-video *,.mk-video *::before,.mk-video *::after{box-sizing:border-box}
.mk-video [hidden]{display:none!important}
.mk-video video{display:block;max-width:100%;background:#0b0d12}
.mk-video-head{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:6px 14px;margin-bottom:16px}
.mk-video-title{margin:0;font-size:clamp(19px,2.4vw,24px);line-height:1.15;font-weight:800;letter-spacing:-.02em;color:var(--mk-ink,#14161c)}
.mk-video-sub{font-size:12.5px;font-weight:600;color:var(--mk-muted,#5f6675);white-space:nowrap}

/* --- видео-хиро: видео на весь первый экран --- */
.mk-vhero{position:relative;max-width:1100px;padding:0;overflow:hidden;border-radius:var(--mk-radius,24px);background:#0b0d12;border-color:transparent;box-shadow:0 18px 50px rgba(10,14,30,.22);min-height:var(--mk-vh,520px);display:flex;align-items:flex-end}
.mk-vhero-vid{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:0}
.mk-vhero-shade{position:absolute;inset:0;z-index:1;background:linear-gradient(180deg,rgba(6,8,14,.12) 0%,rgba(6,8,14,.5) 55%,rgba(6,8,14,var(--mk-shade,.55)) 100%);pointer-events:none}
.mk-vhero-copy{position:relative;z-index:2;max-width:min(640px,100%);padding:clamp(24px,4vw,56px);color:#fff}
.mk-vhero-badge{display:inline-flex;align-items:center;gap:7px;padding:6px 12px;border-radius:999px;background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.26);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);font-size:11.5px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;line-height:1.2}
.mk-vhero-badge::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--mk-accent,#2f5fe0);box-shadow:0 0 0 4px rgba(255,255,255,.14)}
.mk-vhero-title{margin:14px 0 0;font-size:clamp(26px,5.4vw,54px);line-height:1.04;letter-spacing:-.03em;font-weight:800;color:#fff}
.mk-vhero-text{margin:14px 0 0;max-width:min(520px,100%);font-size:clamp(15px,1.7vw,18px);line-height:1.55;color:rgba(255,255,255,.86)}
.mk-vhero-act{margin-top:22px}
.mk-vhero-btn{display:inline-flex;align-items:center;gap:8px;padding:13px 22px;border-radius:999px;background:var(--mk-accent,#2f5fe0);color:#fff;font-size:14px;font-weight:700;text-decoration:none;line-height:1}
.mk-vhero-btn:hover{filter:brightness(1.08)}

/* --- видеоплеер --- */
.mk-vplayer-box{position:relative;border-radius:var(--mk-radius,18px);overflow:hidden;background:#0b0d12}
.mk-vplayer-vid{width:100%;aspect-ratio:16/9;height:auto;object-fit:cover;border-radius:inherit}
.mk-vplayer-note{margin:10px 0 0;font-size:13px;line-height:1.5;color:var(--mk-muted,#5f6675)}

/* --- сетка видео-карточек --- */
.mk-video.mk-vcards{position:relative}
.mk-vcards-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(max(240px,calc((100% - 14px * (var(--mk-cols,3) - 1)) / var(--mk-cols,3))),100%),1fr));gap:14px}
.mk-vcard{display:flex;flex-direction:column;gap:10px;padding:0;border:0;background:none;text-align:left;font:inherit;color:inherit;cursor:pointer}
.mk-vcard-pic{position:relative;display:block;overflow:hidden;border-radius:calc(var(--mk-radius,18px) - 4px);background:#0b0d12}
.mk-vcard-pic img{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;transition:transform .45s ease}
.mk-vcard:hover .mk-vcard-pic img{transform:scale(1.04)}
.mk-vcard-play{position:absolute;left:50%;top:50%;width:52px;height:52px;margin:-26px 0 0 -26px;border-radius:50%;background:rgba(255,255,255,.92);color:#0b0d12;display:inline-flex;align-items:center;justify-content:center;box-shadow:0 10px 26px rgba(6,8,14,.35);transition:transform .25s ease}
.mk-vcard:hover .mk-vcard-play{transform:scale(1.1)}
.mk-vcard-play svg{display:block;margin-left:3px}
.mk-vcard-dur{position:absolute;right:10px;bottom:10px;padding:4px 8px;border-radius:8px;background:rgba(6,8,14,.72);color:#fff;font-size:11.5px;font-weight:700;line-height:1;font-variant-numeric:tabular-nums}
.mk-vcard-name{display:block;font-size:14.5px;font-weight:800;line-height:1.3;letter-spacing:-.01em;color:var(--mk-ink,#14161c)}
.mk-vcard-meta{display:block;margin-top:3px;font-size:12.5px;color:var(--mk-muted,#5f6675)}

/* --- лайтбокс видео --- */
.mk-vlight{position:absolute;inset:0;z-index:20;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(6,8,14,.8);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);border-radius:inherit}
.mk-vlight-box{position:relative;width:min(860px,100%);max-height:100%;display:flex;flex-direction:column;gap:8px}
.mk-vlight-box video{width:100%;max-height:72vh;aspect-ratio:16/9;height:auto;border-radius:14px;background:#000;outline:none}
.mk-vlight-name{margin:0;font-size:13.5px;font-weight:700;color:#fff}
.mk-vlight-close{position:absolute;right:-6px;top:-44px;width:36px;height:36px;border:0;border-radius:50%;background:rgba(255,255,255,.92);color:#0b0d12;font-size:20px;line-height:1;cursor:pointer}
.mk-vlight-close:hover{background:#fff}

/* --- видео и текст --- */
.mk-vsplit{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(340px,100%),1fr));gap:clamp(20px,3.4vw,44px);align-items:center}
.mk-vsplit--rev .mk-vsplit-media{order:2}
.mk-vsplit-media{border-radius:var(--mk-radius,18px);overflow:hidden;background:#0b0d12}
.mk-vsplit-media video{width:100%;aspect-ratio:16/9;height:auto;object-fit:cover;display:block;border-radius:inherit}
.mk-vsplit-copy{min-width:0}
.mk-vsplit-badge{display:inline-flex;align-items:center;gap:7px;padding:6px 12px;border-radius:999px;background:var(--mk-soft,#f4f6fb);border:1px solid var(--mk-line,#e6eaf1);color:var(--mk-muted,#5f6675);font-size:11.5px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;line-height:1.2}
.mk-vsplit-title{margin:12px 0 0;font-size:clamp(22px,3.4vw,34px);line-height:1.1;letter-spacing:-.025em;font-weight:800;color:var(--mk-ink,#14161c)}
.mk-vsplit-text{margin:12px 0 0;font-size:clamp(14.5px,1.6vw,16.5px);line-height:1.55;color:var(--mk-muted,#5f6675)}
.mk-vsplit-list{list-style:none;margin:16px 0 0;padding:0;display:flex;flex-direction:column;gap:8px}
.mk-vsplit-list li{position:relative;padding-left:24px;font-size:14px;line-height:1.45;color:var(--mk-ink,#14161c)}
.mk-vsplit-list li::before{content:"";position:absolute;left:0;top:5px;width:12px;height:12px;border-radius:50%;background:var(--mk-accent,#2f5fe0);box-shadow:inset 0 0 0 3px rgba(255,255,255,.85)}
.mk-vsplit-act{margin-top:18px}
.mk-vsplit-btn{display:inline-flex;align-items:center;padding:12px 20px;border-radius:999px;background:var(--mk-accent,#2f5fe0);color:#fff;font-size:13.5px;font-weight:700;text-decoration:none;line-height:1}
.mk-vsplit-btn:hover{filter:brightness(1.08)}

.mk-video.mk-vhero,.mk-video.mk-vcards,.mk-video.mk-vsplit{container-type:inline-size}
.mk-video.mk-vhero .mk-vhero-title{font-size:clamp(26px,5.4cqi,54px)}
.mk-video.mk-vsplit .mk-vsplit-title{font-size:clamp(22px,3.6cqi,34px)}
.mk-video .mk-vcards-grid{grid-template-columns:repeat(auto-fit,minmax(min(max(240px,calc((100% - 14px * (var(--mk-cols,3) - 1)) / var(--mk-cols,3))),100%),1fr))}
@media (max-width:560px){
  .mk-video.mk-vhero{min-height:360px}
  .mk-video .mk-vhero-copy{padding:20px}
  .mk-video .mk-video-head{flex-direction:column}
}
@media (prefers-reduced-motion:reduce){
  .mk-vcard-pic img,.mk-vcard-play{transition:none}
  .mk-vcard:hover .mk-vcard-pic img,.mk-vcard:hover .mk-vcard-play{transform:none}
}
/* --- адаптивность: блок тянется по ширине вёрстки --- */
.mk-video{max-width:none;width:100%;margin-left:0;margin-right:0;padding:clamp(18px,2.4%,34px) clamp(14px,2.2%,30px)}
.mk-video.mk-vhero{max-width:none;padding:0}`;
