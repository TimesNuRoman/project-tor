// Стили компонентов «Базы данных» кита (mk-db). Исходник — /workspace/tools/kit-db.css.
export const KIT_DB_CSS_MARK = '/* mk-db v1 */';
export const KIT_DB_CSS = `/* mk-db v1 */
.mk-db{display:block;max-width:860px;margin:0 auto;padding:26px 20px;background:var(--mk-card,#fff);border:1px solid var(--mk-line,#e6eaf1);border-radius:var(--mk-radius,18px);box-shadow:0 8px 28px rgba(20,22,28,.05)}
.mk-db,.mk-db *,.mk-db *::before,.mk-db *::after{box-sizing:border-box}
.mk-db [hidden],.mk-db .is-hide{display:none!important}
.mk-db-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px 16px;margin-bottom:14px}
.mk-db-ht{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 10px;min-width:0}
.mk-db-title{margin:0;font-size:16px;font-weight:800;letter-spacing:-.01em;color:var(--mk-ink,#14161c)}
.mk-db-count{padding:2px 9px;border-radius:999px;background:var(--mk-soft,#f1f4f9);font-size:11.5px;font-weight:700;color:var(--mk-muted,#6b7280);white-space:nowrap;font-variant-numeric:tabular-nums}
.mk-db-tools{display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-width:0}
.mk-db-search{position:relative;display:flex;align-items:center;flex:1 1 200px;min-width:0}
.mk-db-sico{position:absolute;left:10px;top:50%;transform:translateY(-50%);color:var(--mk-muted,#6b7280);pointer-events:none}
.mk-db-search input{width:100%;min-width:0;height:34px;padding:0 10px 0 30px;border:1px solid var(--mk-line,#e6eaf1);border-radius:10px;background:#fff;font:inherit;font-size:13px;color:var(--mk-ink,#14161c);outline:none;-webkit-appearance:none;appearance:none}
.mk-db-search input::placeholder{color:#98a0b0}
.mk-db-search input:focus{border-color:var(--mk-accent,#2f5fe0);box-shadow:0 0 0 3px rgba(47,95,224,.14)}
.mk-db-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:34px;padding:0 12px;border:1px solid var(--mk-line,#e6eaf1);border-radius:10px;background:#fff;font:inherit;font-size:12.5px;font-weight:700;color:var(--mk-ink,#14161c);white-space:nowrap;cursor:pointer;transition:background .15s,border-color .15s,transform .15s}
.mk-db-btn:hover{background:var(--mk-soft,#f4f6fb)}
.mk-db-btn:active{transform:translateY(1px)}
.mk-db-btn:focus-visible{outline:2px solid var(--mk-accent,#2f5fe0);outline-offset:2px}
.mk-db-btn--pri{border-color:var(--mk-accent,#2f5fe0);background:var(--mk-accent,#2f5fe0);color:#fff}
.mk-db-btn--pri:hover{background:#2751c4;border-color:#2751c4}
.mk-db-btn svg{flex:none}
.mk-db-sortbtn{height:34px;padding:0 12px;border:1px solid var(--mk-line,#e6eaf1);border-radius:10px;background:#fff;font:inherit;font-size:12.5px;font-weight:600;color:var(--mk-muted,#6b7280);white-space:nowrap;cursor:pointer;transition:background .15s,color .15s,border-color .15s}
.mk-db-sortbtn:hover{background:var(--mk-soft,#f4f6fb);color:var(--mk-ink,#14161c)}
.mk-db-sortbtn:focus-visible{outline:2px solid var(--mk-accent,#2f5fe0);outline-offset:2px}
.mk-db-chips{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 14px}
.mk-db-chip{padding:6px 12px;border:1px solid var(--mk-line,#e6eaf1);border-radius:999px;background:#fff;font:inherit;font-size:12.5px;font-weight:600;color:var(--mk-muted,#6b7280);cursor:pointer;transition:background .15s,color .15s,border-color .15s}
.mk-db-chip:hover{background:var(--mk-soft,#f4f6fb);color:var(--mk-ink,#14161c)}
.mk-db-chip.is-on{border-color:var(--mk-ink,#14161c);background:var(--mk-ink,#14161c);color:#fff}
.mk-db-chip:focus-visible{outline:2px solid var(--mk-accent,#2f5fe0);outline-offset:2px}
.mk-db-empty{margin:12px 0 0;padding:10px;font-size:12.5px;color:var(--mk-muted,#6b7280);text-align:center}

/* --- таблица базы --- */
.mk-db-tablewrap{overflow-x:auto;-webkit-overflow-scrolling:touch;border:1px solid var(--mk-line,#e6eaf1);border-radius:12px}
.mk-db-table table{width:100%;border-collapse:collapse;font-size:13.5px;min-width:520px}
.mk-db-table th,.mk-db-table td{padding:10px 14px;text-align:left;border-bottom:1px solid var(--mk-line,#edf0f6);white-space:nowrap}
.mk-db-table tbody tr:last-child td{border-bottom:0}
.mk-db-table thead th{background:var(--mk-soft,#f4f6fb);font-weight:700;color:var(--mk-ink,#14161c);font-size:12.5px;letter-spacing:.01em;padding-top:7px;padding-bottom:7px}
.mk-db-th button{display:inline-flex;align-items:center;gap:6px;border:0;background:none;padding:4px 0;font:inherit;font-weight:700;color:inherit;cursor:pointer}
.mk-db-th button:hover{color:var(--mk-accent,#2f5fe0)}
.mk-db-th button:focus-visible{outline:2px solid var(--mk-accent,#2f5fe0);outline-offset:2px;border-radius:4px}
.mk-db-car{display:inline-block;width:0;height:0;border-left:4px solid transparent;border-right:4px solid transparent;border-top:5px solid currentColor;opacity:.32;transition:opacity .15s}
.mk-db-th.is-asc .mk-db-car{border-top:0;border-bottom:5px solid currentColor;opacity:1;color:var(--mk-accent,#2f5fe0)}
.mk-db-th.is-desc .mk-db-car{opacity:1;color:var(--mk-accent,#2f5fe0)}
.mk-db-table tbody tr:hover td{background:rgba(47,95,224,.045)}
.mk-db-td{max-width:260px;overflow:hidden;text-overflow:ellipsis;color:var(--mk-ink,#14161c)}
.mk-db-td:first-child{font-weight:600}
.mk-db-act,.mk-db-acth{width:1%;text-align:right;white-space:nowrap}
.mk-db-ico{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;margin-left:2px;border:0;border-radius:8px;background:none;color:var(--mk-muted,#6b7280);cursor:pointer;transition:background .15s,color .15s}
.mk-db-ico:hover{background:var(--mk-soft,#eef1f7);color:var(--mk-ink,#14161c)}
.mk-db-ico:focus-visible{outline:2px solid var(--mk-accent,#2f5fe0);outline-offset:1px}
.mk-db-ico-del:hover{background:rgba(229,86,106,.12);color:#c0384b}
.mk-db-form{margin:14px 0 0;padding:14px 16px 16px;border:1px solid var(--mk-line,#e6eaf1);border-radius:14px;background:var(--mk-soft,#f7f9fc)}
.mk-db-form-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px 12px}
.mk-db-form label{display:flex;flex-direction:column;gap:5px;min-width:0}
.mk-db-form label span{font-size:11.5px;font-weight:700;color:var(--mk-muted,#6b7280);letter-spacing:.01em}
.mk-db-form input{width:100%;height:36px;padding:0 11px;border:1px solid var(--mk-line,#e6eaf1);border-radius:10px;background:#fff;font:inherit;font-size:13.5px;color:var(--mk-ink,#14161c);outline:none}
.mk-db-form input:focus{border-color:var(--mk-accent,#2f5fe0);box-shadow:0 0 0 3px rgba(47,95,224,.14)}
.mk-db-form-act{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.mk-db-foot{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 12px;margin-top:12px;min-height:18px}
.mk-db-store{font-size:12px;font-weight:600;color:#12804f}
.mk-db-store.is-warn{color:#8a5f00}
.mk-db-reset{margin-left:auto;border:0;background:none;padding:0;font:inherit;font-size:12px;font-weight:600;color:var(--mk-muted,#6b7280);text-decoration:underline;text-underline-offset:2px;cursor:pointer}
.mk-db-reset:hover{color:var(--mk-ink,#14161c)}
.mk-db-reset.is-arm{color:#c0384b;text-decoration:none}
.mk-db-reset:focus-visible{outline:2px solid var(--mk-accent,#2f5fe0);outline-offset:2px;border-radius:4px}

/* --- база клиентов и каталог --- */
.mk-db-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px}
.mk-db-contact{display:flex;align-items:flex-start;gap:12px;padding:14px;border:1px solid var(--mk-line,#e6eaf1);border-radius:14px;background:#fff;min-width:0}
.mk-db-ava{display:inline-flex;align-items:center;justify-content:center;flex:none;width:38px;height:38px;border-radius:50%;background:rgba(47,95,224,.1);font-size:12.5px;font-weight:800;color:var(--mk-accent,#2f5fe0);letter-spacing:.02em}
.mk-db-cbody{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1}
.mk-db-cname{font-size:13.5px;font-weight:700;color:var(--mk-ink,#14161c);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mk-db-csub{font-size:12px;color:var(--mk-muted,#6b7280);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mk-db-cmeta{font-size:12px;color:var(--mk-muted,#6b7280);font-variant-numeric:tabular-nums;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mk-db-seg{flex:none;align-self:flex-start;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700;white-space:nowrap;background:rgba(107,114,128,.12);color:#4b5563}
.mk-db-seg.is-vip{background:rgba(226,179,60,.2);color:#8a5f00}
.mk-db-seg.is-opt{background:rgba(34,160,107,.12);color:#12804f}
.mk-db-seg.is-new{background:rgba(47,95,224,.1);color:#2f5fe0}
.mk-db-good{display:flex;flex-direction:column;gap:7px;padding:14px;border:1px solid var(--mk-line,#e6eaf1);border-radius:14px;background:#fff;min-width:0}
.mk-db-gtop{display:flex;align-items:baseline;justify-content:space-between;gap:10px}
.mk-db-pname{font-size:13.5px;font-weight:700;color:var(--mk-ink,#14161c);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mk-db-gprice{flex:none;font-size:13.5px;font-weight:800;letter-spacing:-.01em;color:var(--mk-ink,#14161c);font-variant-numeric:tabular-nums;white-space:nowrap}
.mk-db-gcat{align-self:flex-start;padding:2px 8px;border-radius:999px;background:var(--mk-soft,#f1f4f9);font-size:11px;font-weight:700;color:var(--mk-muted,#6b7280)}
.mk-db-gstock{font-size:12px;font-weight:600;color:#12804f}
.mk-db-gstock.is-out{color:#c0384b}
.mk-db-gstock.is-wait{color:#8a5f00}

/* --- журнал событий --- */
.mk-db-loglist{list-style:none;margin:0;padding:0;border:1px solid var(--mk-line,#e6eaf1);border-radius:12px;overflow:hidden}
.mk-db-loglist li{display:grid;grid-template-columns:54px 96px minmax(0,1fr);align-items:center;gap:10px;padding:10px 14px;border-bottom:1px solid var(--mk-line,#edf0f6);font-size:13px;color:var(--mk-ink,#14161c)}
.mk-db-loglist li:last-child{border-bottom:0}
.mk-db-time{font-size:12px;font-weight:700;color:var(--mk-muted,#6b7280);font-variant-numeric:tabular-nums;white-space:nowrap}
.mk-db-lev{justify-self:start;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700;white-space:nowrap;background:rgba(107,114,128,.12);color:#4b5563}
.mk-db-lev.is-win{background:rgba(34,160,107,.12);color:#12804f}
.mk-db-lev.is-lost{background:rgba(229,86,106,.12);color:#c0384b}
.mk-db-lev.is-work{background:rgba(226,179,60,.2);color:#8a5f00}
.mk-db-lev.is-new{background:rgba(47,95,224,.1);color:#2f5fe0}
.mk-db-msg{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}

/* --- схема базы --- */
.mk-db-tables{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px;align-items:start}
.mk-db-tbl{border:1px solid var(--mk-line,#e6eaf1);border-radius:14px;overflow:hidden;background:#fff;min-width:0}
.mk-db-tbl-h{display:flex;align-items:center;gap:8px;padding:10px 13px;background:var(--mk-soft,#f4f6fb);border-bottom:1px solid var(--mk-line,#e6eaf1);color:var(--mk-ink,#14161c)}
.mk-db-tbl-h svg{flex:none;color:var(--mk-muted,#6b7280)}
.mk-db-tbl-h b{font-size:13px;font-weight:800;letter-spacing:.01em;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mk-db-tbl-h span{margin-left:auto;flex:none;font-size:11px;font-weight:600;color:var(--mk-muted,#6b7280);white-space:nowrap}
.mk-db-fields{list-style:none;margin:0;padding:5px 0}
.mk-db-fields li{display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:center;gap:8px;padding:6px 13px;font-size:12.5px}
.mk-db-fname{font-weight:600;color:var(--mk-ink,#14161c);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mk-db-fkey{padding:1px 6px;border-radius:6px;font-size:10px;font-weight:800;letter-spacing:.04em;font-style:normal}
.mk-db-fkey.is-pk{background:rgba(226,179,60,.22);color:#8a5f00}
.mk-db-fkey.is-fk{background:rgba(47,95,224,.1);color:#2f5fe0}
.mk-db-fkey.is-uq{background:rgba(107,114,128,.14);color:#4b5563}
.mk-db-ftype{font-size:11px;color:var(--mk-muted,#6b7280);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:nowrap}
.mk-db-links{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;margin-top:12px;font-size:12px;color:var(--mk-muted,#6b7280)}
.mk-db-link{padding:3px 9px;border-radius:999px;background:var(--mk-soft,#f1f4f9);font-size:11.5px;font-weight:600;color:var(--mk-ink,#14161c);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:nowrap}

@media (max-width:560px){
  .mk-db{padding:20px 14px}
  .mk-db-head{align-items:flex-start;flex-direction:column;gap:10px}
  .mk-db-tools{width:100%}
  .mk-db-search{flex:1 1 100%}
  .mk-db-btn--add{flex:1 1 auto}
  .mk-db-grid{grid-template-columns:1fr}
  .mk-db-loglist li{grid-template-columns:46px 84px minmax(0,1fr);gap:8px;padding:9px 11px;font-size:12.5px}
  .mk-db-tables{grid-template-columns:1fr}
  .mk-db-form{padding:12px}
}
@media (prefers-reduced-motion:reduce){
  .mk-db-btn,.mk-db-chip,.mk-db-ico,.mk-db-car,.mk-db-sortbtn{transition:none}
}
/* --- адаптивность: блок тянется по ширине вёрстки --- */
.mk-db{max-width:none;width:100%;margin-left:0;margin-right:0;padding:clamp(20px,2.8%,26px) clamp(14px,2.2%,20px)}
.mk-db-grid{grid-template-columns:repeat(auto-fill,minmax(min(250px,100%),1fr))}
.mk-db-tables{grid-template-columns:repeat(auto-fit,minmax(min(190px,100%),1fr))}
.mk-db-form-grid{grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr))}
.mk-db-loglist li{grid-template-columns:minmax(40px,54px) minmax(70px,96px) minmax(0,1fr)}
.mk-db-search{flex:1 1 180px}

.mk-db{container-type:inline-size}`;
