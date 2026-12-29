// Стили библиотеки компонентов макета (mk-kit). Исходник — /workspace/tools/kit.css.
export const KIT_CSS_MARK = '/* mk-kit v1 */';
export const KIT_CSS = `/* mk-kit v1 */
.mk{box-sizing:border-box;color:var(--mk-ink,#14161c);font-family:var(--mk-font,inherit);-webkit-font-smoothing:antialiased;text-align:left}
.mk *,.mk *::before,.mk *::after{box-sizing:border-box}
.mk :where(h2,h3,p,ul,ol,li,table){margin:0}
.mk :where(button,input,textarea,select){font:inherit;color:inherit}
.mk :where(a){color:var(--mk-accent,#2f5fe0)}
.mk svg{display:block;max-width:100%}
.mk ul.mk-legend,.mk .mk-legend{padding:0;margin:0;list-style:none}
.mk-s1{--c:var(--mk-accent,#2f5fe0)}
.mk-s2{--c:#22a06b}
.mk-s3{--c:#f0a020}
.mk-s4{--c:#8b5cf6}
.mk-s5{--c:#e5566a}

/* --- смысловая навигация по блокам --- */
.mk-snav{position:sticky;top:12px;z-index:30;display:flex;align-items:center;gap:4px;max-width:calc(100% - 24px);width:max-content;margin:12px auto;padding:6px;overflow-x:auto;scrollbar-width:none;background:rgba(255,255,255,.9);border:1px solid var(--mk-line,#e3e7ef);border-radius:999px;box-shadow:0 10px 30px rgba(20,22,28,.1);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)}
.mk-snav::-webkit-scrollbar{display:none}
.mk-snav-item{flex:none;display:inline-flex;align-items:center;gap:6px;padding:8px 14px;border-radius:999px;font-size:13.5px;font-weight:600;line-height:1;color:var(--mk-muted,#5f6675);text-decoration:none;white-space:nowrap;transition:background .2s,color .2s}
.mk-snav-item:hover{color:var(--mk-ink,#14161c);background:var(--mk-soft,#f4f6fb)}
.mk-snav-item.is-on{color:#fff;background:var(--mk-accent,#2f5fe0)}
.mk-snav-n{font-variant-numeric:tabular-nums;opacity:.55;font-weight:700}

/* --- смысловой блок --- */
.mk-block{display:block;max-width:920px;margin:0 auto;padding:52px 24px;scroll-margin-top:84px}
.mk-block + .mk-block{border-top:1px solid var(--mk-line,#e3e7ef)}
.mk-block-head{display:flex;align-items:center;gap:10px;margin-bottom:14px;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--mk-accent,#2f5fe0)}
.mk-block-num{display:inline-flex;align-items:center;justify-content:center;min-width:26px;height:26px;padding:0 6px;border-radius:8px;background:var(--mk-accent,#2f5fe0);color:#fff;font-size:12px;letter-spacing:0}
.mk-block-label{color:var(--mk-ink,#14161c)}
.mk-block-title{font-size:clamp(26px,4.4vw,44px);line-height:1.08;letter-spacing:-.025em;font-weight:800;color:var(--mk-ink,#14161c);margin:0 0 16px;max-width:760px}
.mk-block-text{font-size:clamp(15px,1.6vw,18px);line-height:1.55;color:var(--mk-muted,#5f6675);max-width:640px;margin:0}
.mk-block-links{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:26px}
.mk-block-next,.mk-chip-link{display:inline-flex;align-items:center;gap:6px;padding:10px 16px;border-radius:999px;font-size:13.5px;font-weight:700;text-decoration:none;line-height:1}
.mk-block-next{background:var(--mk-accent,#2f5fe0);color:#fff}
.mk-block-next:hover{filter:brightness(1.06)}
.mk-chip-link{border:1px solid var(--mk-line,#e3e7ef);color:var(--mk-ink,#14161c);background:var(--mk-card,#fff)}
.mk-chip-link:hover{border-color:var(--mk-accent,#2f5fe0);color:var(--mk-accent,#2f5fe0)}

/* --- схема смысловых блоков --- */
.mk-map{display:block;max-width:920px;margin:0 auto;padding:44px 16px}
.mk-map-head{text-align:center;margin-bottom:20px}
.mk-map-title{font-size:clamp(22px,3.4vw,32px);font-weight:800;letter-spacing:-.02em;color:var(--mk-ink,#14161c)}
.mk-map-hint{margin-top:6px;font-size:13.5px;color:var(--mk-muted,#6b7280)}
.mk-map-stage{position:relative;padding:18px 6px}
.mk-map-svg{position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;overflow:visible}
.mk-map-edge{fill:none;stroke:var(--mk-line,#c3cbd9);stroke-width:1.6;transition:stroke .2s,opacity .2s,stroke-width .2s}
.mk-map-edge.is-on{stroke:var(--mk-accent,#2f5fe0);stroke-width:2.2}
.mk-map-edge.is-dim{opacity:.22}
.mk-map-arrow{fill:var(--mk-line,#c3cbd9);transition:fill .2s,opacity .2s}
.mk-map-arrow.is-on{fill:var(--mk-accent,#2f5fe0)}
.mk-map-arrow.is-dim{opacity:.22}
.mk-map-nodes{position:relative;z-index:1;display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:26px 44px}
.mk-map-node{position:relative;display:inline-flex;align-items:center;gap:8px;padding:12px 20px;border-radius:999px;border:1px solid var(--mk-line,#dbe1ec);background:var(--mk-card,#fff);color:var(--mk-ink,#14161c);font-size:13.5px;font-weight:700;line-height:1;cursor:pointer;box-shadow:0 6px 18px rgba(20,22,28,.06);transition:transform .18s,box-shadow .18s,border-color .18s,opacity .2s,background .2s,color .2s}
.mk-map-node::before{content:"";width:8px;height:8px;border-radius:50%;background:var(--c,var(--mk-accent,#2f5fe0))}
.mk-map-node:hover{transform:translateY(-2px);box-shadow:0 10px 24px rgba(20,22,28,.1)}
.mk-map-node.is-on{border-color:var(--mk-accent,#2f5fe0);box-shadow:0 0 0 3px rgba(47,95,224,.16)}
.mk-map-node.is-picked{background:var(--mk-accent,#2f5fe0);color:#fff;border-color:var(--mk-accent,#2f5fe0)}
.mk-map-node.is-picked::before{background:#fff}
.mk-map-node.is-dim{opacity:.38}
.mk-map-out{margin-top:16px;text-align:center;font-size:13px;line-height:1.5;color:var(--mk-muted,#6b7280);min-height:18px}

/* --- карточки графиков --- */
.mk-chart,.mk-spark{display:block;max-width:760px;margin:0 auto;padding:26px 20px;background:var(--mk-card,#fff);border:1px solid var(--mk-line,#e6eaf1);border-radius:var(--mk-radius,18px);box-shadow:0 8px 28px rgba(20,22,28,.05)}
.mk-chart-head{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:8px 16px;margin-bottom:14px}
.mk-chart-title{font-size:16px;font-weight:800;letter-spacing:-.01em;color:var(--mk-ink,#14161c)}
.mk-chart-legend{display:flex;flex-wrap:wrap;gap:12px;font-size:12px;color:var(--mk-muted,#6b7280)}
.mk-lg{display:inline-flex;align-items:center;gap:6px}
.mk-lg i{width:9px;height:9px;border-radius:3px;background:var(--c,var(--mk-accent,#2f5fe0));display:inline-block}
.mk-chart-box{position:relative}
.mk-chart-box svg{width:100%;height:auto;overflow:visible}
.mk-grid-line{stroke:var(--mk-line,#e6eaf1);stroke-width:1}
.mk-axis-text{fill:var(--mk-muted,#7b8394);font-size:11px;font-family:inherit}
.mk-val{fill:var(--mk-ink,#14161c);font-size:11px;font-weight:700;font-family:inherit}
.mk-bar{fill:var(--c,var(--mk-accent,#2f5fe0));transform-box:fill-box;transform-origin:center bottom;transition:transform .7s cubic-bezier(.2,.75,.2,1),opacity .2s}
.mk-chart.mk-ready .mk-bar{transform:scaleY(0)}
.mk-chart.mk-ready.mk-in .mk-bar{transform:scaleY(1)}
.mk-bar:hover{opacity:.82}
.mk-line{fill:none;stroke:var(--c,var(--mk-accent,#2f5fe0));stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round}
.mk-chart.mk-ready .mk-line{stroke-dasharray:1400;stroke-dashoffset:1400;transition:stroke-dashoffset 1.1s ease}
.mk-chart.mk-ready.mk-in .mk-line{stroke-dashoffset:0}
.mk-area{fill:var(--c,var(--mk-accent,#2f5fe0));opacity:.1}
.mk-dot{fill:var(--mk-card,#fff);stroke:var(--c,var(--mk-accent,#2f5fe0));stroke-width:2.4;transition:r .15s}
.mk-dot:hover{r:6}

/* --- круговая диаграмма --- */
.mk-donut{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:20px 34px;margin-top:6px}
.mk-donut-fig{position:relative;width:min(230px,68vw);flex:none}
.mk-donut-fig svg{width:100%;height:auto}
.mk-seg{fill:none;stroke:var(--c,var(--mk-accent,#2f5fe0));stroke-width:30;transition:opacity .2s,stroke-width .2s;cursor:pointer}
.mk-donut.mk-has .mk-seg:not(.is-on){opacity:.26}
.mk-donut-total{fill:var(--mk-ink,#14161c);font-size:30px;font-weight:800;text-anchor:middle;font-family:inherit}
.mk-donut-cap{fill:var(--mk-muted,#6b7280);font-size:12px;text-anchor:middle;font-family:inherit}
.mk-legend{list-style:none;padding:0;display:flex;flex-direction:column;gap:6px;min-width:170px}
.mk-legend li{display:flex;align-items:center;gap:8px;padding:5px 7px;border-radius:8px;font-size:13.5px;color:var(--mk-ink,#14161c);cursor:pointer;transition:opacity .2s,background .2s}
.mk-legend li:hover{background:var(--mk-soft,#f4f6fb)}
.mk-legend li i{width:10px;height:10px;border-radius:3px;background:var(--c,var(--mk-accent,#2f5fe0));flex:none}
.mk-legend li b{margin-left:auto;font-variant-numeric:tabular-nums}
.mk-donut.mk-has .mk-legend li:not(.is-on){opacity:.45}

/* --- горизонтальные столбцы --- */
.mk-hbar{display:flex;flex-direction:column;gap:12px;margin-top:4px}
.mk-hrow{display:grid;grid-template-columns:minmax(70px,120px) 1fr auto;align-items:center;gap:12px;font-size:13.5px}
.mk-hl{color:var(--mk-ink,#14161c);font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mk-htrack{height:10px;border-radius:999px;background:var(--mk-soft,#eef1f7);overflow:hidden}
.mk-hfill{height:100%;border-radius:999px;background:var(--c,var(--mk-accent,#2f5fe0));width:var(--w,50%);transition:width .9s cubic-bezier(.2,.75,.2,1)}
.mk-hbar.mk-ready .mk-hfill{width:0}
.mk-hbar.mk-ready.mk-in .mk-hfill{width:var(--w,50%)}
.mk-hv{font-weight:700;font-variant-numeric:tabular-nums;color:var(--mk-ink,#14161c);font-size:13px}

/* --- спарклайн --- */
.mk-spark{display:flex;align-items:center;gap:16px;max-width:420px}
.mk-spark-info{flex:1 1 auto;min-width:0}
.mk-spark-label{display:block;font-size:12.5px;color:var(--mk-muted,#6b7280);margin-bottom:4px}
.mk-spark-val{display:block;font-size:clamp(22px,4vw,30px);font-weight:800;letter-spacing:-.02em;line-height:1.1;color:var(--mk-ink,#14161c)}
.mk-spark-delta{display:inline-block;margin-top:6px;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:700;color:#12804f;background:rgba(34,160,107,.12)}
.mk-spark-delta.is-down{color:#c0384b;background:rgba(229,86,106,.12)}
.mk-spark svg{width:140px;height:52px;flex:none}
.mk-spark-line{fill:none;stroke:var(--mk-accent,#2f5fe0);stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
.mk-spark-area{fill:var(--mk-accent,#2f5fe0);opacity:.12}

/* --- таблицы --- */
.mk-table{display:block;max-width:860px;margin:0 auto;padding:26px 20px;background:var(--mk-card,#fff);border:1px solid var(--mk-line,#e6eaf1);border-radius:var(--mk-radius,18px);box-shadow:0 8px 28px rgba(20,22,28,.05)}
.mk-table-title{font-size:16px;font-weight:800;margin-bottom:12px;color:var(--mk-ink,#14161c)}
.mk-table-wrap{overflow-x:auto;-webkit-overflow-scrolling:touch;border-radius:12px;border:1px solid var(--mk-line,#e6eaf1)}
.mk-table table{width:100%;border-collapse:collapse;font-size:13.5px;min-width:440px}
.mk-table th,.mk-table td{padding:11px 14px;text-align:left;border-bottom:1px solid var(--mk-line,#edf0f6);white-space:nowrap;transition:background .18s}
.mk-table tbody tr:last-child td,.mk-table tbody tr:last-child th{border-bottom:0}
.mk-table thead th{background:var(--mk-soft,#f4f6fb);font-weight:700;color:var(--mk-ink,#14161c);font-size:12.5px;letter-spacing:.01em}
.mk-table thead th button{display:inline-flex;align-items:center;gap:6px;border:0;background:none;padding:0;font:inherit;font-weight:700;color:inherit;cursor:pointer}
.mk-sort{display:inline-block;width:0;height:0;border-left:4px solid transparent;border-right:4px solid transparent;border-top:5px solid #b3bac8;opacity:.7;transition:transform .18s,border-color .18s,opacity .18s}
.mk-sort.is-asc{border-top:0;border-bottom:5px solid var(--mk-accent,#2f5fe0);opacity:1}
.mk-sort.is-desc{border-top-color:var(--mk-accent,#2f5fe0);opacity:1}
.mk-table tbody tr:hover td,.mk-table tbody tr:hover th{background:rgba(47,95,224,.045)}
.mk-table td:first-child,.mk-table tbody th{font-weight:600;color:var(--mk-ink,#14161c)}
.mk-table tbody th{background:transparent}
.mk-yes,.mk-no{text-align:center}
.mk-yes span{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:50%;background:rgba(34,160,107,.14);color:#12804f;font-size:13px;font-weight:800}
.mk-no span{color:#b8bfcc;font-size:15px}
.mk-table th.is-col,.mk-table td.is-col{background:rgba(47,95,224,.06)}
.mk-table th.is-col{box-shadow:inset 0 -2px 0 var(--mk-accent,#2f5fe0)}

/* --- вкладки --- */
.mk-tabs{display:block;max-width:820px;margin:0 auto;padding:24px 20px}
.mk-tablist{display:flex;gap:4px;padding:5px;background:var(--mk-soft,#f1f3f8);border-radius:14px;overflow-x:auto;scrollbar-width:none}
.mk-tablist::-webkit-scrollbar{display:none}
.mk-tab{flex:none;border:0;background:transparent;padding:10px 16px;border-radius:10px;font-size:13.5px;font-weight:700;color:var(--mk-muted,#5f6675);cursor:pointer;transition:background .2s,color .2s,box-shadow .2s;white-space:nowrap}
.mk-tab:hover{color:var(--mk-ink,#14161c)}
.mk-tab.is-on{background:var(--mk-card,#fff);color:var(--mk-ink,#14161c);box-shadow:0 2px 8px rgba(20,22,28,.1)}
.mk-tabpanel{margin-top:16px;padding:4px 2px;font-size:15px;line-height:1.6;color:var(--mk-muted,#4b5364);animation:mk-fade .25s ease}
.mk-tabpanel[hidden]{display:none}
@keyframes mk-fade{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}

/* --- аккордеон --- */
.mk-faq{display:flex;flex-direction:column;gap:8px;max-width:760px;margin:0 auto;padding:24px 20px}
.mk-faq-item{border:1px solid var(--mk-line,#e6eaf1);border-radius:14px;background:var(--mk-card,#fff);overflow:hidden;transition:border-color .2s,box-shadow .2s}
.mk-faq-item[open]{border-color:rgba(47,95,224,.35);box-shadow:0 8px 24px rgba(20,22,28,.06)}
.mk-faq-item summary{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:16px 18px;font-size:15px;font-weight:700;color:var(--mk-ink,#14161c);cursor:pointer;list-style:none}
.mk-faq-item summary::-webkit-details-marker{display:none}
.mk-faq-ico{position:relative;flex:none;width:22px;height:22px;border-radius:50%;background:var(--mk-soft,#f1f3f8);transition:transform .25s,background .2s}
.mk-faq-ico::before,.mk-faq-ico::after{content:"";position:absolute;left:50%;top:50%;width:10px;height:2px;margin:-1px 0 0 -5px;border-radius:2px;background:var(--mk-ink,#14161c)}
.mk-faq-ico::after{transform:rotate(90deg);transition:transform .25s}
.mk-faq-item[open] .mk-faq-ico{transform:rotate(180deg);background:var(--mk-accent,#2f5fe0)}
.mk-faq-item[open] .mk-faq-ico::before,.mk-faq-item[open] .mk-faq-ico::after{background:#fff}
.mk-faq-item[open] .mk-faq-ico::after{transform:rotate(0)}
.mk-faq-body{padding:0 18px 16px;font-size:14.5px;line-height:1.6;color:var(--mk-muted,#5f6675)}

/* --- кнопка и модальное окно --- */
.mk-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:12px 22px;border:0;border-radius:12px;background:var(--mk-accent,#2f5fe0);color:#fff;font-size:14px;font-weight:700;line-height:1;cursor:pointer;text-decoration:none;transition:filter .2s,transform .15s,box-shadow .2s;box-shadow:0 8px 20px rgba(47,95,224,.25)}
.mk-btn:hover{filter:brightness(1.07);transform:translateY(-1px)}
.mk-btn:active{transform:none}
.mk-btn--wide{width:100%}
.mk-modal-demo{display:inline-block;padding:20px}
.mk-dialog{border:0;padding:0;border-radius:20px;max-width:min(400px,calc(100vw - 32px));width:100%;background:var(--mk-card,#fff);color:var(--mk-ink,#14161c);box-shadow:0 30px 80px rgba(10,14,25,.3)}
.mk-dialog::backdrop{background:rgba(12,16,26,.5)}
.mk-dialog[open]{animation:mk-pop .22s ease}
@keyframes mk-pop{from{opacity:0;transform:translateY(10px) scale(.97)}to{opacity:1;transform:none}}
.mk-dialog-box{padding:26px 24px 22px}
.mk-dialog-title{font-size:19px;font-weight:800;letter-spacing:-.01em;margin-bottom:8px}
.mk-dialog-text{font-size:14.5px;line-height:1.55;color:var(--mk-muted,#5f6675)}
.mk-dialog-actions{display:flex;justify-content:flex-end;margin-top:18px}

/* --- карусель --- */
.mk-carousel{position:relative;display:block;max-width:920px;margin:0 auto;padding:24px 0}
.mk-car-track{display:flex;gap:14px;overflow-x:auto;scroll-snap-type:x mandatory;padding:4px 20px 12px;scrollbar-width:none;-webkit-overflow-scrolling:touch}
.mk-car-track::-webkit-scrollbar{display:none}
.mk-slide{flex:0 0 min(86%,620px);scroll-snap-align:start;padding:22px;border-radius:18px;border:1px solid var(--mk-line,#e6eaf1);background:var(--mk-card,#fff);box-shadow:0 8px 24px rgba(20,22,28,.05)}
.mk-slide-n{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:10px;background:var(--mk-soft,#f1f3f8);color:var(--mk-accent,#2f5fe0);font-size:12px;font-weight:800;margin-bottom:14px}
.mk-slide h3{font-size:17px;font-weight:800;color:var(--mk-ink,#14161c);margin:0 0 6px}
.mk-slide p{font-size:14px;line-height:1.55;color:var(--mk-muted,#5f6675);margin:0}
.mk-car-nav{display:flex;align-items:center;justify-content:center;gap:14px;margin-top:6px}
.mk-car-btn{width:36px;height:36px;border-radius:50%;border:1px solid var(--mk-line,#e3e7ef);background:var(--mk-card,#fff);color:var(--mk-ink,#14161c);font-size:16px;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;transition:border-color .2s,color .2s}
.mk-car-btn:hover{border-color:var(--mk-accent,#2f5fe0);color:var(--mk-accent,#2f5fe0)}
.mk-car-dots{display:flex;gap:6px}
.mk-car-dot{width:7px;height:7px;padding:0;border:0;border-radius:50%;background:#cfd5e1;cursor:pointer;transition:width .2s,background .2s}
.mk-car-dot.is-on{width:20px;border-radius:999px;background:var(--mk-accent,#2f5fe0)}

/* --- счётчики --- */
.mk-counters{display:flex;flex-wrap:wrap;gap:14px;justify-content:center;max-width:820px;margin:0 auto;padding:26px 20px}
.mk-counter{flex:1 1 150px;max-width:230px;text-align:center;padding:22px 16px;border-radius:18px;border:1px solid var(--mk-line,#e6eaf1);background:var(--mk-card,#fff);box-shadow:0 8px 24px rgba(20,22,28,.05)}
.mk-count{display:block;font-size:clamp(28px,5vw,40px);font-weight:800;letter-spacing:-.03em;line-height:1.05;color:var(--mk-ink,#14161c);font-variant-numeric:tabular-nums}
.mk-counter span{display:block;margin-top:6px;font-size:13px;color:var(--mk-muted,#6b7280)}

/* --- форма --- */
.mk-form{display:flex;flex-direction:column;gap:12px;max-width:480px;margin:0 auto;padding:26px 22px;background:var(--mk-card,#fff);border:1px solid var(--mk-line,#e6eaf1);border-radius:var(--mk-radius,18px);box-shadow:0 10px 30px rgba(20,22,28,.06)}
.mk-form-title{font-size:18px;font-weight:800;color:var(--mk-ink,#14161c);margin:0 0 2px}
.mk-field{display:flex;flex-direction:column;gap:5px;font-size:12.5px;font-weight:600;color:var(--mk-muted,#5f6675)}
.mk-field input,.mk-field textarea{width:100%;padding:11px 13px;border:1px solid var(--mk-line,#dbe1ec);border-radius:11px;background:var(--mk-card,#fff);color:var(--mk-ink,#14161c);font-size:14.5px;font-weight:400;outline:none;transition:border-color .2s,box-shadow .2s}
.mk-field textarea{min-height:84px;resize:vertical}
.mk-field input:focus,.mk-field textarea:focus{border-color:var(--mk-accent,#2f5fe0);box-shadow:0 0 0 3px rgba(47,95,224,.14)}
.mk-field.is-bad input,.mk-field.is-bad textarea{border-color:#d64545;box-shadow:0 0 0 3px rgba(214,69,69,.12)}
.mk-err{font-style:normal;font-weight:600;font-size:12px;color:#d64545}
.mk-form-done{margin:4px 0 0;padding:16px;border-radius:12px;background:rgba(34,160,107,.1);color:#12804f;font-size:14.5px;font-weight:600;text-align:center}
.mk-form-done[hidden]{display:none}
.mk-form.is-sent .mk-field,.mk-form.is-sent .mk-btn,.mk-form.is-sent .mk-form-title{display:none}

@media (max-width:560px){
  .mk-block{padding:38px 18px}
  .mk-map-nodes{gap:18px 26px}
  .mk-map-node{padding:10px 15px;font-size:12.5px}
  .mk-chart,.mk-spark,.mk-table{padding:20px 14px}
  .mk-hrow{grid-template-columns:minmax(64px,92px) 1fr auto;gap:9px}
  .mk-spark svg{width:104px;height:44px}
  .mk-tabs,.mk-faq{padding:18px 14px}
}
@media (prefers-reduced-motion:reduce){
  .mk *{animation:none!important;transition:none!important}
  .mk-chart.mk-ready .mk-bar{transform:none}
  .mk-chart.mk-ready .mk-line{stroke-dasharray:none;stroke-dashoffset:0}
  .mk-hbar.mk-ready .mk-hfill{width:var(--w,50%)}
}
/* --- адаптивность: блок тянется по ширине вёрстки, внутренние сетки перестраиваются --- */
.mk-block,.mk-map,.mk-chart,.mk-table,.mk-tabs,.mk-faq,.mk-carousel,.mk-counters,.mk-form{max-width:none;width:100%;margin-left:0;margin-right:0}
.mk-block{padding:clamp(28px,4.2%,52px) clamp(14px,3.6%,24px)}
.mk-map{padding:clamp(26px,4.2%,44px) clamp(10px,2%,16px)}
.mk-chart{padding:clamp(20px,2.8%,26px) clamp(14px,2.2%,20px)}
.mk-table{padding:clamp(20px,2.8%,26px) clamp(14px,2.2%,20px)}
.mk-tabs{padding:clamp(16px,2.6%,24px) clamp(12px,2.2%,20px)}
.mk-faq{padding:clamp(16px,2.6%,24px) clamp(12px,2.2%,20px)}
.mk-form{padding:clamp(20px,3%,26px) clamp(14px,2.6%,22px)}
.mk-counters{padding:clamp(20px,2.8%,26px) clamp(14px,2.2%,20px)}
.mk-map-nodes{gap:clamp(14px,2.2%,26px) clamp(16px,4.8%,44px)}
.mk-map-node{padding:10px clamp(12px,1.8%,20px)}
.mk-donut{gap:16px clamp(16px,4%,34px)}
.mk-donut-fig{width:min(230px,100%)}
.mk-legend{flex:1 1 180px;min-width:0}
.mk-hrow{grid-template-columns:minmax(56px,26%) 1fr auto}
.mk-spark{max-width:none;width:100%;padding:clamp(18px,2.6%,26px) clamp(14px,2.2%,20px)}
.mk-spark svg{width:clamp(84px,26%,140px);height:auto;aspect-ratio:140/52}
.mk-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr));gap:12px}
.mk-form-title,.mk-form-done,.mk-form .mk-btn{grid-column:1 / -1}
.mk-form .mk-btn{justify-self:start}
.mk-form .mk-field:has(textarea){grid-column:1 / -1}
.mk-carousel{padding:clamp(14px,2.2%,24px) 0}
.mk-car-track::after{content:"";flex:0 0 calc(100% + 20px - min(86%,620px));min-width:0;pointer-events:none;scroll-snap-align:none}
.mk-counter{max-width:none;flex:1 1 clamp(150px,22%,230px)}

.mk-block,.mk-map,.mk-chart,.mk-spark,.mk-table,.mk-tabs,.mk-faq,.mk-carousel,.mk-counters,.mk-form{container-type:inline-size}
.mk-block-title{font-size:clamp(24px,4.8cqi,44px)}
.mk-block-text{font-size:clamp(15px,1.7cqi,18px)}
.mk-spark-val{font-size:clamp(20px,4cqi,30px)}
.mk-count{font-size:clamp(24px,5cqi,40px)}

.mk-count{font-size:clamp(24px,5cqi,40px)}

/* --- настраиваемый фон за блоком (mk-bg) --- */
.mk-bg{position:relative;isolation:isolate;overflow:hidden}
.mk-bg-layer{position:absolute;inset:0;z-index:0;pointer-events:none;background:var(--mk-bg-fill,transparent) center/cover no-repeat;border-radius:inherit}
.mk-bg-layer::after{content:"";position:absolute;inset:0;background:rgba(8,10,16,var(--mk-bg-dim,0));pointer-events:none}
.mk-bg-layer > video{position:absolute;inset:0;display:block;width:100%;height:100%;object-fit:cover}
.mk-bg[data-mk-bg="pattern"] .mk-bg-layer{background-image:radial-gradient(circle at 1px 1px,var(--mk-bg-dot,#cfd7e6) 1.1px,transparent 1.7px);background-size:22px 22px}
.mk-bg[data-mk-bg="image"] .mk-bg-layer,.mk-bg[data-mk-bg="video"] .mk-bg-layer{background-size:cover;background-position:center}
.mk-bg > .mk{position:relative;z-index:1}
.mk-bg.is-clear > .mk{background:transparent;border-color:transparent;box-shadow:none}`;
