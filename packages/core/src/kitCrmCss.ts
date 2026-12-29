// Стили CRM-компонентов кита (mk-crm). Исходник — /workspace/tools/kit-crm.css.
export const KIT_CRM_CSS_MARK = '/* mk-crm v1 */';
export const KIT_CRM_CSS = `/* mk-crm v1 */
.mk-crm{display:block;max-width:860px;margin:0 auto;padding:26px 20px;background:var(--mk-card,#fff);border:1px solid var(--mk-line,#e6eaf1);border-radius:var(--mk-radius,18px);box-shadow:0 8px 28px rgba(20,22,28,.05)}
.mk-crm-head{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:6px 16px;margin-bottom:16px}
.mk-crm-title{font-size:16px;font-weight:800;letter-spacing:-.01em;color:var(--mk-ink,#14161c)}
.mk-crm-sub{font-size:12.5px;color:var(--mk-muted,#6b7280)}

/* --- дашборд --- */
.mk-crm-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}
.mk-crm-metric{display:flex;flex-direction:column;gap:3px;padding:16px 16px 15px;border:1px solid var(--mk-line,#e6eaf1);border-radius:14px;background:var(--mk-soft,#f7f9fc)}
.mk-crm-mval{font-size:clamp(22px,3.4vw,30px);font-weight:800;letter-spacing:-.03em;line-height:1.05;color:var(--mk-ink,#14161c);font-variant-numeric:tabular-nums}
.mk-crm-mlab{font-size:12.5px;color:var(--mk-muted,#6b7280)}
.mk-crm-mdelta{align-self:flex-start;margin-top:5px;padding:2px 8px;border-radius:999px;font-size:11.5px;font-weight:700;color:#12804f;background:rgba(34,160,107,.12)}
.mk-crm-mdelta.is-down{color:#c0384b;background:rgba(229,86,106,.12)}

/* --- воронка --- */
.mk-crm-fsteps{display:flex;flex-direction:column;gap:10px}
.mk-crm-frow{display:grid;grid-template-columns:minmax(96px,150px) 1fr auto;align-items:center;gap:12px}
.mk-crm-flab{font-size:13px;font-weight:600;color:var(--mk-ink,#14161c);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mk-crm-ftrack{height:30px;border-radius:9px;background:var(--mk-soft,#f1f4f9);overflow:hidden}
.mk-crm-fbar{display:flex;align-items:center;height:100%;width:var(--w,50%);min-width:44px;padding:0 10px;border-radius:9px;background:var(--c,var(--mk-accent,#2f5fe0));color:#fff;font-size:12.5px;font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;transition:width .9s cubic-bezier(.2,.75,.2,1)}
.mk-crm-fbar b{font-weight:700;overflow:hidden;text-overflow:ellipsis}
.mk-crm-funnel.mk-ready .mk-crm-fbar{width:0}
.mk-crm-funnel.mk-ready.mk-in .mk-crm-fbar{width:var(--w,50%)}
.mk-crm-fconv{min-width:44px;text-align:right;font-size:12px;font-weight:700;color:var(--mk-muted,#6b7280);font-variant-numeric:tabular-nums}

/* --- канбан --- */
.mk-crm-kanban{max-width:960px}
.mk-crm-board{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(190px,1fr);gap:12px;overflow-x:auto;padding:2px 2px 6px;-webkit-overflow-scrolling:touch}
.mk-crm-col{display:flex;flex-direction:column;min-width:0;padding:10px;background:var(--mk-soft,#f4f6fb);border:1px solid var(--mk-line,#e6eaf1);border-radius:14px;transition:border-color .2s,background .2s}
.mk-crm-col.is-over{border-color:var(--mk-accent,#2f5fe0);background:rgba(47,95,224,.06)}
.mk-crm-col-h{display:flex;align-items:center;gap:8px;padding:2px 4px 10px;font-size:12.5px;font-weight:700;color:var(--mk-ink,#14161c)}
.mk-crm-col-h i{flex:none;width:8px;height:8px;border-radius:50%;background:var(--c,var(--mk-accent,#2f5fe0))}
.mk-crm-col-n{margin-left:auto;display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:20px;padding:0 6px;border-radius:999px;background:rgba(20,22,28,.07);color:var(--mk-muted,#5f6675);font-style:normal;font-size:11.5px;font-weight:700}
.mk-crm-col-body{display:flex;flex-direction:column;gap:8px;flex:1 1 auto;min-height:74px}
.mk-crm-deal{display:flex;flex-direction:column;gap:5px;padding:11px 12px;border-radius:11px;background:var(--mk-card,#fff);border:1px solid var(--mk-line,#e6eaf1);box-shadow:0 2px 8px rgba(20,22,28,.05);cursor:grab;transition:box-shadow .2s,opacity .2s}
.mk-crm-deal:hover{box-shadow:0 6px 16px rgba(20,22,28,.09)}
.mk-crm-deal:active{cursor:grabbing}
.mk-crm-deal.is-drag{opacity:.45}
.mk-crm-deal-sum{font-size:14px;font-weight:800;letter-spacing:-.01em;color:var(--mk-ink,#14161c);font-variant-numeric:tabular-nums}
.mk-crm-deal-name{font-size:12.5px;line-height:1.35;color:var(--mk-muted,#5f6675)}
.mk-crm-deal-mgr{font-size:11.5px;color:var(--mk-muted,#7b8394)}

/* --- лиды --- */
.mk-crm-leads{max-width:900px}
.mk-crm-lfilter{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}
.mk-crm-lf{height:30px;padding:0 12px;border:1px solid var(--mk-line,#dbe1ec);border-radius:999px;background:var(--mk-card,#fff);color:var(--mk-muted,#5f6675);font-size:12.5px;font-weight:600;cursor:pointer;white-space:nowrap;transition:background .18s,color .18s,border-color .18s}
.mk-crm-lf:hover{color:var(--mk-ink,#14161c);border-color:#c5cddd}
.mk-crm-lf.is-on{background:var(--mk-ink,#14161c);border-color:var(--mk-ink,#14161c);color:#fff}
.mk-crm-ltable-wrap{overflow-x:auto;-webkit-overflow-scrolling:touch;border:1px solid var(--mk-line,#e6eaf1);border-radius:12px}
.mk-crm table{width:100%;border-collapse:collapse;font-size:13px;min-width:480px}
.mk-crm th{padding:10px 12px;text-align:left;background:var(--mk-soft,#f4f6fb);font-size:12px;font-weight:700;color:var(--mk-ink,#14161c);white-space:nowrap}
.mk-crm td{padding:10px 12px;border-top:1px solid var(--mk-line,#edf0f6);color:var(--mk-ink,#14161c);white-space:nowrap}
.mk-crm tr.is-hide{display:none}
.mk-crm-num{font-variant-numeric:tabular-nums;font-weight:700}
.mk-crm-st{display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:999px;font-size:11.5px;font-weight:700;white-space:nowrap}
.mk-crm-st::before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor}
.mk-crm-st.is-new{color:#2f5fe0;background:rgba(47,95,224,.1)}
.mk-crm-st.is-work{color:#b26a00;background:rgba(240,160,32,.14)}
.mk-crm-st.is-win{color:#12804f;background:rgba(34,160,107,.12)}
.mk-crm-st.is-lost{color:#c0384b;background:rgba(229,86,106,.12)}
.mk-crm-st.is-other{color:#5f6675;background:rgba(95,102,117,.1)}
.mk-crm-lempty{margin:10px 2px 0;font-size:12.5px;color:var(--mk-muted,#6b7280)}
.mk-crm-lempty[hidden]{display:none}

/* --- карточка клиента --- */
.mk-crm-client{max-width:520px}
.mk-crm-cl-head{display:flex;align-items:center;gap:12px;margin-bottom:14px}
.mk-crm-avatar{flex:none;width:48px;height:48px;border-radius:14px;background:var(--mk-accent,#2f5fe0);color:#fff;font-size:16px;font-weight:800;letter-spacing:.02em;display:inline-flex;align-items:center;justify-content:center}
.mk-crm-cl-id{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px}
.mk-crm-cl-name{font-size:16px;font-weight:800;letter-spacing:-.01em;line-height:1.2;color:var(--mk-ink,#14161c)}
.mk-crm-cl-sub{font-size:12.5px;color:var(--mk-muted,#6b7280);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mk-crm-cl-stage{flex:none;padding:4px 10px;border-radius:999px;font-size:11.5px;font-weight:700;white-space:nowrap;color:#b26a00;background:rgba(240,160,32,.14)}
.mk-crm-cl-stage.is-new{color:#2f5fe0;background:rgba(47,95,224,.1)}
.mk-crm-cl-stage.is-win{color:#12804f;background:rgba(34,160,107,.12)}
.mk-crm-cl-stage.is-lost{color:#c0384b;background:rgba(229,86,106,.12)}
.mk-crm-cl-stage.is-other{color:#5f6675;background:rgba(95,102,117,.1)}
.mk-crm-cl-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-bottom:14px}
.mk-crm-cl-stat{display:flex;flex-direction:column;gap:2px;padding:10px 12px;border:1px solid var(--mk-line,#e6eaf1);border-radius:12px;background:var(--mk-soft,#f4f6fb)}
.mk-crm-cl-stat b{font-size:14px;font-weight:800;color:var(--mk-ink,#14161c);font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mk-crm-cl-stat span{font-size:11px;color:var(--mk-muted,#6b7280);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mk-crm-cl-rows{list-style:none;margin:0;padding:0;border-top:1px solid var(--mk-line,#edf0f6)}
.mk-crm-cl-rows li{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:9px 2px;border-bottom:1px solid var(--mk-line,#edf0f6);font-size:13px}
.mk-crm-cl-rows span{flex:none;color:var(--mk-muted,#6b7280)}
.mk-crm-cl-rows b{font-weight:600;color:var(--mk-ink,#14161c);text-align:right;overflow-wrap:anywhere}
.mk-crm-tags{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px}
.mk-crm-tag{padding:3px 9px;border-radius:999px;background:rgba(47,95,224,.08);color:var(--mk-accent,#2f5fe0);font-size:11.5px;font-weight:700}

@media (max-width:560px){
  .mk-crm{padding:20px 14px}
  .mk-crm-frow{grid-template-columns:minmax(84px,112px) 1fr auto;gap:8px}
  .mk-crm-flab{font-size:12px}
  .mk-crm-ftrack{height:26px}
  .mk-crm-fbar{padding:0 8px;font-size:11.5px}
  .mk-crm-board{grid-auto-columns:minmax(168px,1fr)}
  .mk-crm-cl-stats{gap:6px}
  .mk-crm-cl-stat{padding:9px 10px}
}
@media (prefers-reduced-motion:reduce){
  .mk-crm *{transition:none!important}
  .mk-crm-funnel.mk-ready .mk-crm-fbar{width:var(--w,50%)}
}
/* --- адаптивность: блок тянется по ширине вёрстки --- */
.mk-crm,.mk-crm-kanban,.mk-crm-leads,.mk-crm-client{max-width:none;width:100%;margin-left:0;margin-right:0}
.mk-crm{padding:clamp(20px,2.8%,26px) clamp(14px,2.2%,20px)}
.mk-crm-metrics{grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr))}
.mk-crm-frow{grid-template-columns:min(150px,30%) 1fr auto;gap:clamp(8px,1.4%,12px)}
.mk-crm-cl-stats{grid-template-columns:repeat(3,minmax(0,1fr))}

.mk-crm{container-type:inline-size}
.mk-crm-mval{font-size:clamp(20px,3.4cqi,30px)}`;
