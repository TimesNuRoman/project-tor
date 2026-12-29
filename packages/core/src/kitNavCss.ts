// Стили компонентов «Навигация» кита (mk-nav). Исходник — /workspace/tools/kit-nav.css.
export const KIT_NAV_CSS_MARK = '/* mk-nav v1 */';
export const KIT_NAV_CSS = `/* mk-nav v1 */
.mk-nav{position:relative;display:block;max-width:880px;margin:0 auto;padding:clamp(16px,3vw,26px);background:var(--mk-card,#fff);border:1px solid var(--mk-line,#e6eaf1);border-radius:var(--mk-radius,18px);box-shadow:0 8px 28px rgba(20,22,28,.05);font-family:inherit;color:var(--mk-ink,#14161c)}
.mk-nav,.mk-nav *,.mk-nav *::before,.mk-nav *::after{box-sizing:border-box}
.mk-nav [hidden]{display:none!important}
.mk-nav :where(h2,h3,p,ul,ol,li){margin:0}
.mk-nav :where(button,input){font:inherit;color:inherit}
.mk-nav :where(a){color:inherit;text-decoration:none}
.mk-nav-h{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:6px 14px;margin-bottom:12px}
.mk-nav-title{margin:0;font-size:19px;font-weight:800;line-height:1.2;letter-spacing:-.015em;color:var(--mk-ink,#14161c)}
.mk-nav-sub{font-size:12.5px;font-weight:600;color:var(--mk-muted,#5f6675)}
.mk-nav-text{margin:0;font-size:13.5px;line-height:1.55;color:var(--mk-muted,#5f6675)}
.mk-nav-status{margin-top:10px;font-size:13px;font-weight:600;line-height:1.4;color:var(--mk-ink,#14161c)}
.mk-nav-status:empty{display:none}
.mk-nav-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:42px;margin:0;padding:10px 18px;border:0;border-radius:999px;background:var(--mk-accent,#2f5fe0);font-size:13.5px;font-weight:700;line-height:1.2;color:#fff;cursor:pointer;transition:filter .15s,-webkit-transform .15s,transform .15s;-webkit-appearance:none;appearance:none}
.mk-nav-btn:hover{filter:brightness(1.06)}
.mk-nav-btn:focus-visible{outline:2px solid var(--mk-ink,#14161c);outline-offset:2px}

/* --- навбар --- */
.mk-navbar{max-width:none;padding:0;border-radius:16px}
.mk-navbar.is-sticky{position:sticky;top:0;z-index:60}
.mk-navbar.is-stuck{box-shadow:0 14px 34px -16px rgba(20,22,28,.32)}
.mk-navbar-in{display:flex;align-items:center;gap:16px;min-height:64px;padding:10px clamp(14px,2.4vw,24px);border-radius:inherit}
.mk-navbar-brand{display:inline-flex;align-items:center;gap:10px;flex:none;min-width:0;font-size:16px;font-weight:800;line-height:1.1;letter-spacing:-.02em;color:var(--mk-ink,#14161c)}
.mk-navbar-logo{flex:none;display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:10px;background:var(--mk-accent,#2f5fe0);font-size:14px;font-weight:800;line-height:1;color:#fff}
.mk-navbar-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mk-navbar-links{display:flex;align-items:center;gap:2px;margin-left:auto}
.mk-navbar-link{position:relative;display:inline-flex;align-items:center;min-height:36px;padding:0 12px;border-radius:999px;font-size:13.5px;font-weight:600;line-height:1.2;color:var(--mk-muted,#5f6675);white-space:nowrap;transition:background .15s,color .15s}
.mk-navbar-link:hover{background:var(--mk-soft,#f4f6fb);color:var(--mk-ink,#14161c)}
.mk-navbar-link.is-active{background:var(--mk-soft,#eef1f7);color:var(--mk-ink,#14161c);font-weight:700}
.mk-navbar-link:focus-visible{outline:2px solid var(--mk-accent,#2f5fe0);outline-offset:2px}
.mk-navbar-act{display:flex;align-items:center;gap:8px;flex:none}
.mk-navbar-cta{display:inline-flex;align-items:center;justify-content:center;min-height:38px;padding:0 16px;border-radius:999px;background:var(--mk-accent,#2f5fe0);font-size:13px;font-weight:700;line-height:1.2;color:#fff!important;white-space:nowrap;text-decoration:none;transition:filter .15s}
.mk-navbar-cta:hover{filter:brightness(1.07)}
.mk-navbar-cta:focus-visible{outline:2px solid var(--mk-ink,#14161c);outline-offset:2px}
.mk-navbar-burger{display:none;flex:none;align-items:center;justify-content:center;flex-direction:column;gap:4px;width:40px;height:40px;margin:0;padding:0;border:1px solid var(--mk-line,#e6eaf1);border-radius:12px;background:#fff;cursor:pointer;-webkit-appearance:none;appearance:none}
.mk-navbar-burger span{display:block;width:16px;height:2px;border-radius:2px;background:var(--mk-ink,#14161c);transition:transform .2s,opacity .2s}
.mk-navbar-burger:focus-visible{outline:2px solid var(--mk-accent,#2f5fe0);outline-offset:2px}
.mk-navbar.is-open .mk-navbar-burger span:nth-child(1){transform:translateY(6px) rotate(45deg)}
.mk-navbar.is-open .mk-navbar-burger span:nth-child(2){opacity:0}
.mk-navbar.is-open .mk-navbar-burger span:nth-child(3){transform:translateY(-6px) rotate(-45deg)}
.mk-navbar-mob{display:none;flex-direction:column;gap:2px;padding:4px 12px 14px;border-top:1px solid var(--mk-line,#e6eaf1)}
.mk-navbar.is-open .mk-navbar-mob{display:flex}
.mk-navbar-mlink{display:flex;align-items:center;min-height:44px;padding:0 12px;border-radius:10px;font-size:14px;font-weight:600;line-height:1.2;color:var(--mk-ink,#14161c)}
.mk-navbar-mlink:hover,.mk-navbar-mlink.is-active{background:var(--mk-soft,#f4f6fb)}
.mk-navbar-cta--mob{margin-top:8px;min-height:44px}
/* тёмный и стеклянный навбар */
.mk-navbar--dark{background:#14161c;border-color:#252b37;color:#fff}
.mk-navbar--dark .mk-navbar-name,.mk-navbar--dark .mk-navbar-brand{color:#fff}
.mk-navbar--dark .mk-navbar-link{color:#aab1bf}
.mk-navbar--dark .mk-navbar-link:hover{background:rgba(255,255,255,.08);color:#fff}
.mk-navbar--dark .mk-navbar-link.is-active{background:rgba(255,255,255,.14);color:#fff}
.mk-navbar--dark .mk-navbar-burger{border-color:rgba(255,255,255,.2);background:rgba(255,255,255,.08)}
.mk-navbar--dark .mk-navbar-burger span{background:#fff}
.mk-navbar--dark .mk-navbar-mob{border-top-color:rgba(255,255,255,.12)}
.mk-navbar--dark .mk-navbar-mlink{color:#fff}
.mk-navbar--dark .mk-navbar-mlink:hover,.mk-navbar--dark .mk-navbar-mlink.is-active{background:rgba(255,255,255,.1)}
.mk-navbar--glass{background:rgba(255,255,255,.72);-webkit-backdrop-filter:blur(14px) saturate(1.4);backdrop-filter:blur(14px) saturate(1.4)}

/* --- сайдбар --- */
.mk-sidebar{display:flex;flex-direction:column;gap:14px;width:100%;max-width:300px;margin:0 auto;padding:14px;border-radius:20px;transition:max-width .26s cubic-bezier(.2,.8,.2,1)}
.mk-sidebar-head{display:flex;align-items:center;gap:10px;min-width:0}
.mk-sidebar-logo{flex:none;display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;border-radius:12px;background:var(--mk-accent,#2f5fe0);font-size:15px;font-weight:800;line-height:1;color:#fff}
.mk-sidebar-id{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1 1 auto}
.mk-sidebar-name{font-size:14.5px;font-weight:800;line-height:1.15;letter-spacing:-.01em;color:var(--mk-ink,#14161c);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mk-sidebar-sub{font-size:11.5px;font-weight:600;line-height:1.2;color:var(--mk-muted,#5f6675);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mk-sidebar-toggle{flex:none;display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;margin:0;padding:0;border:1px solid var(--mk-line,#e6eaf1);border-radius:10px;background:#fff;font-size:15px;line-height:1;color:var(--mk-muted,#5f6675);cursor:pointer;-webkit-appearance:none;appearance:none}
.mk-sidebar-toggle:hover{background:var(--mk-soft,#f4f6fb);color:var(--mk-ink,#14161c)}
.mk-sidebar-toggle:focus-visible{outline:2px solid var(--mk-accent,#2f5fe0);outline-offset:2px}
.mk-sidebar-nav{display:flex;flex-direction:column;gap:3px}
.mk-sidebar-item{display:flex;align-items:center;gap:10px;min-width:0;min-height:42px;padding:4px 10px 4px 6px;border-radius:12px;font-size:13.5px;font-weight:600;line-height:1.2;color:var(--mk-muted,#5f6675);transition:background .15s,color .15s}
.mk-sidebar-item:hover{background:var(--mk-soft,#f4f6fb);color:var(--mk-ink,#14161c)}
.mk-sidebar-item.is-active{background:var(--mk-soft,#eef1f7);color:var(--mk-ink,#14161c);font-weight:700}
.mk-sidebar-item:focus-visible{outline:2px solid var(--mk-accent,#2f5fe0);outline-offset:2px}
.mk-sidebar-ico{flex:none;display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:9px;background:var(--mk-soft,#f4f6fb);color:var(--mk-muted,#5f6675)}
.mk-sidebar-ico svg{display:block;width:16px;height:16px}
.mk-sidebar-item.is-active .mk-sidebar-ico{background:var(--mk-accent,#2f5fe0);color:#fff}
.mk-sidebar-label{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mk-sidebar-badge{flex:none;display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:20px;padding:0 6px;border-radius:999px;background:var(--mk-soft,#eef1f7);font-size:11px;font-weight:700;line-height:1;color:var(--mk-muted,#5f6675);font-variant-numeric:tabular-nums}
.mk-sidebar-item.is-active .mk-sidebar-badge{background:var(--mk-accent,#2f5fe0);color:#fff}
.mk-sidebar-foot{margin-top:auto;padding-top:12px;border-top:1px solid var(--mk-line,#e6eaf1);font-size:12px;font-weight:600;line-height:1.45;color:var(--mk-muted,#5f6675)}
.mk-sidebar.is-collapsed{max-width:88px}
.mk-sidebar.is-collapsed .mk-sidebar-id,.mk-sidebar.is-collapsed .mk-sidebar-label,.mk-sidebar.is-collapsed .mk-sidebar-badge,.mk-sidebar.is-collapsed .mk-sidebar-foot{display:none}
.mk-sidebar.is-collapsed .mk-sidebar-item{justify-content:center;padding:4px}
.mk-sidebar.is-collapsed .mk-sidebar-head{flex-direction:column;gap:8px}
.mk-sidebar--dark{background:#14161c;border-color:#252b37}
.mk-sidebar--dark .mk-sidebar-name,.mk-sidebar--dark .mk-sidebar-foot{color:#fff}
.mk-sidebar--dark .mk-sidebar-sub{color:#98a0af}
.mk-sidebar--dark .mk-sidebar-item{color:#aab1bf}
.mk-sidebar--dark .mk-sidebar-item:hover{background:rgba(255,255,255,.08);color:#fff}
.mk-sidebar--dark .mk-sidebar-item.is-active{background:rgba(255,255,255,.12);color:#fff}
.mk-sidebar--dark .mk-sidebar-ico{background:rgba(255,255,255,.08);color:#c7ccd6}
.mk-sidebar--dark .mk-sidebar-toggle{border-color:rgba(255,255,255,.18);background:rgba(255,255,255,.08);color:#fff}
.mk-sidebar--dark .mk-sidebar-badge{background:rgba(255,255,255,.12);color:#fff}
.mk-sidebar--dark .mk-sidebar-foot{border-top-color:rgba(255,255,255,.12)}

/* --- меню-бар (скользящая плашка) --- */
.mk-menubar{max-width:max-content;padding:0;border:0;background:none;box-shadow:none}
.mk-menubar-list{position:relative;display:flex;align-items:center;gap:2px;padding:5px;overflow-x:auto;border:1px solid var(--mk-line,#e6eaf1);border-radius:999px;background:var(--mk-soft,#f4f6fb);scrollbar-width:none;-webkit-overflow-scrolling:touch}
.mk-menubar-list::-webkit-scrollbar{display:none}
.mk-menubar-ind{position:absolute;left:0;top:5px;bottom:5px;z-index:0;width:0;border-radius:999px;background:var(--mk-accent,#2f5fe0);box-shadow:0 8px 18px -10px rgba(47,95,224,.8);pointer-events:none;transition:transform .3s cubic-bezier(.2,.8,.2,1),width .3s cubic-bezier(.2,.8,.2,1)}
.mk-menubar-item{position:relative;z-index:1;flex:none;display:inline-flex;align-items:center;justify-content:center;min-height:38px;padding:0 16px;border:0;border-radius:999px;background:none;font:inherit;font-size:13.5px;font-weight:600;line-height:1.2;color:var(--mk-muted,#5f6675);white-space:nowrap;cursor:pointer;transition:color .18s;-webkit-appearance:none;appearance:none}
.mk-menubar-item:hover{color:var(--mk-ink,#14161c)}
.mk-menubar-item.is-active{color:#fff}
.mk-menubar-item:focus-visible{outline:2px solid var(--mk-ink,#14161c);outline-offset:2px}
.mk-menubar-status{margin-top:10px;font-size:12.5px;font-weight:600;color:var(--mk-muted,#5f6675)}
.mk-menubar-status:empty{display:none}
.mk-menubar--dark .mk-menubar-list{border-color:#252b37;background:#1b2029}

/* --- контекстное меню --- */
.mk-ctx-zone{position:relative;display:flex;flex-direction:column;gap:6px;padding:18px;border:1px dashed #cbd3e1;border-radius:14px;background:var(--mk-soft,#f7f9fc);cursor:context-menu;user-select:none;-webkit-user-select:none;transition:border-color .15s,background .15s}
.mk-ctx-zone.is-hot{border-color:var(--mk-accent,#2f5fe0);background:#fff}
.mk-ctx-zone:focus-visible{outline:2px solid var(--mk-accent,#2f5fe0);outline-offset:2px}
.mk-ctx-zone-t{font-size:14.5px;font-weight:800;line-height:1.25;letter-spacing:-.01em;color:var(--mk-ink,#14161c)}
.mk-ctx-zone-s{font-size:13px;line-height:1.5;color:var(--mk-muted,#5f6675)}
.mk-ctx-menu{position:fixed;left:0;top:0;z-index:9993;min-width:196px;max-width:calc(100vw - 16px);margin:0;padding:6px;list-style:none;border:1px solid var(--mk-line,#e6eaf1);border-radius:12px;background:#fff;box-shadow:0 18px 44px -12px rgba(20,22,28,.35);font-family:inherit}
.mk-ctx-menu li{margin:0;padding:0;list-style:none}
.mk-ctx-item{display:flex;align-items:center;gap:8px;width:100%;margin:0;padding:9px 12px;border:0;border-radius:8px;background:none;font:inherit;font-size:13.5px;font-weight:600;line-height:1.3;text-align:left;color:var(--mk-ink,#14161c);white-space:nowrap;cursor:pointer;-webkit-appearance:none;appearance:none}
.mk-ctx-item:hover,.mk-ctx-item:focus-visible{background:var(--mk-soft,#f4f6fb);outline:none}
.mk-ctx-item.is-danger{color:#c0384b}
.mk-ctx-item.is-danger:hover,.mk-ctx-item.is-danger:focus-visible{background:rgba(229,86,106,.1)}
.mk-ctx-sep{height:1px;margin:5px 6px;background:var(--mk-line,#e6eaf1)}

/* --- поиск по странице --- */
.mk-search-field{position:relative}
.mk-search-box{display:flex;align-items:center;gap:10px;min-height:48px;padding:0 12px 0 14px;border:1px solid var(--mk-line,#e6eaf1);border-radius:14px;background:#fff;transition:border-color .15s,box-shadow .15s}
.mk-search-box:focus-within{border-color:var(--mk-accent,#2f5fe0);box-shadow:0 0 0 3px rgba(47,95,224,.14)}
.mk-search-ico{flex:none;width:18px;height:18px;color:var(--mk-muted,#5f6675)}
.mk-search-input{flex:1 1 auto;min-width:0;height:46px;margin:0;padding:0;border:0;outline:none;background:none;font:inherit;font-size:14.5px;font-weight:500;line-height:1.3;color:var(--mk-ink,#14161c);-webkit-appearance:none;appearance:none}
.mk-search-input::placeholder{color:#98a0af}
.mk-search-input::-webkit-search-cancel-button{display:none}
.mk-search-kbd{flex:none;display:inline-flex;align-items:center;justify-content:center;min-width:24px;height:24px;padding:0 6px;border:1px solid var(--mk-line,#e6eaf1);border-radius:7px;background:var(--mk-soft,#f4f6fb);font-size:11px;font-weight:700;line-height:1;color:var(--mk-muted,#5f6675)}
.mk-search-clear{flex:none;display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;margin:0;padding:0;border:0;border-radius:8px;background:var(--mk-soft,#f4f6fb);font:inherit;font-size:17px;line-height:1;color:var(--mk-muted,#5f6675);cursor:pointer;-webkit-appearance:none;appearance:none}
.mk-search-clear:hover{background:#e8ecf4;color:var(--mk-ink,#14161c)}
.mk-search-clear:focus-visible{outline:2px solid var(--mk-accent,#2f5fe0);outline-offset:1px}
.mk-search-sug{position:absolute;left:0;right:0;top:calc(100% + 6px);z-index:30;margin:0;padding:6px;list-style:none;border:1px solid var(--mk-line,#e6eaf1);border-radius:12px;background:#fff;box-shadow:0 22px 50px -18px rgba(20,22,28,.35)}
.mk-search-sug li{margin:0;padding:0;list-style:none}
.mk-search-sugbtn{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;margin:0;padding:9px 11px;border:0;border-radius:9px;background:none;font:inherit;font-size:13px;font-weight:600;line-height:1.3;text-align:left;color:var(--mk-ink,#14161c);cursor:pointer;-webkit-appearance:none;appearance:none}
.mk-search-sugbtn:hover,.mk-search-sugbtn:focus-visible{background:var(--mk-soft,#f4f6fb);outline:none}
.mk-search-sugt{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mk-search-sugc{flex:none;font-size:11.5px;font-weight:600;color:var(--mk-muted,#5f6675)}
.mk-search-res{display:flex;flex-direction:column;gap:8px;margin:14px 0 0;padding:0;list-style:none}
.mk-search-res li{margin:0;padding:0;list-style:none}
.mk-search-item{display:flex;flex-direction:column;gap:4px;padding:12px 14px;border:1px solid var(--mk-line,#e6eaf1);border-radius:12px;background:#fff}
.mk-search-item-top{display:flex;align-items:center;justify-content:space-between;gap:10px}
.mk-search-name{font-size:14px;font-weight:700;line-height:1.3;color:var(--mk-ink,#14161c)}
.mk-search-cat{flex:none;padding:3px 8px;border-radius:999px;background:var(--mk-soft,#f4f6fb);font-size:11px;font-weight:700;line-height:1.2;color:var(--mk-muted,#5f6675);white-space:nowrap}
.mk-search-desc{font-size:12.5px;line-height:1.5;color:var(--mk-muted,#5f6675)}
.mk-search-item mark{background:rgba(255,214,10,.45);border-radius:3px;padding:0 1px;color:inherit}
.mk-search-empty{margin-top:14px;padding:16px;border:1px dashed #cbd3e1;border-radius:12px;font-size:13px;font-weight:600;line-height:1.45;color:var(--mk-muted,#5f6675);text-align:center}
.mk-search-count{margin-top:10px;font-size:12px;font-weight:600;color:var(--mk-muted,#5f6675)}
.mk-search-count:empty{display:none}

/* --- командная палитра --- */
.mk-cmd-act{display:flex;flex-wrap:wrap;align-items:center;gap:10px}
.mk-cmd-kbd{display:inline-flex;align-items:center;justify-content:center;min-width:26px;height:26px;padding:0 7px;border:1px solid var(--mk-line,#e6eaf1);border-radius:7px;background:var(--mk-soft,#f4f6fb);font-size:11.5px;font-weight:700;line-height:1;color:var(--mk-muted,#5f6675)}
.mk-cmd-overlay{position:fixed;inset:0;z-index:9985;display:flex;align-items:flex-start;justify-content:center;padding:12vh 16px 16px;background:rgba(8,10,16,.55);-webkit-backdrop-filter:blur(4px);backdrop-filter:blur(4px);font-family:inherit}
.mk-cmd-dialog{display:flex;flex-direction:column;width:min(560px,100%);max-height:min(460px,70vh);overflow:hidden;border:1px solid var(--mk-line,#e6eaf1);border-radius:18px;background:#fff;color:var(--mk-ink,#14161c);box-shadow:0 30px 80px -20px rgba(8,10,16,.55)}
.mk-cmd-top{flex:none;display:flex;align-items:center;gap:10px;padding:0 16px;border-bottom:1px solid var(--mk-line,#e6eaf1)}
.mk-cmd-input{flex:1 1 auto;min-width:0;height:54px;margin:0;padding:0;border:0;outline:none;background:none;font:inherit;font-size:15px;font-weight:500;line-height:1.3;color:var(--mk-ink,#14161c)}
.mk-cmd-input::placeholder{color:#98a0af}
.mk-cmd-list{flex:1 1 auto;min-height:0;overflow-y:auto;margin:0;padding:6px;list-style:none}
.mk-cmd-list li{margin:0;padding:0;list-style:none}
.mk-cmd-item{display:flex;align-items:center;gap:10px;width:100%;margin:0;padding:10px 12px;border:0;border-radius:10px;background:none;font:inherit;text-align:left;color:var(--mk-ink,#14161c);cursor:pointer;-webkit-appearance:none;appearance:none}
.mk-cmd-item:hover,.mk-cmd-item.is-on{background:var(--mk-soft,#f4f6fb)}
.mk-cmd-item:focus-visible{outline:2px solid var(--mk-accent,#2f5fe0);outline-offset:-2px}
.mk-cmd-ico{flex:none;display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:9px;background:var(--mk-soft,#eef1f7);font-size:12px;font-weight:800;line-height:1;color:var(--mk-muted,#5f6675)}
.mk-cmd-txt{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1 1 auto}
.mk-cmd-txt strong{font-size:13.5px;font-weight:700;line-height:1.25}
.mk-cmd-txt span{font-size:12px;line-height:1.35;color:var(--mk-muted,#5f6675);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mk-cmd-enter{flex:none;font-size:11.5px;font-weight:700;color:var(--mk-muted,#5f6675);opacity:0}
.mk-cmd-item.is-on .mk-cmd-enter{opacity:1}
.mk-cmd-empty{margin:0;padding:22px 16px;font-size:13px;font-weight:600;text-align:center;color:var(--mk-muted,#5f6675)}
.mk-cmd-foot{flex:none;display:flex;flex-wrap:wrap;gap:12px;padding:9px 14px;border-top:1px solid var(--mk-line,#e6eaf1);font-size:11.5px;font-weight:600;color:var(--mk-muted,#5f6675)}

@media (max-width:760px){
  .mk-navbar-links{display:none}
  .mk-navbar-act .mk-navbar-cta{display:none}
  .mk-navbar-burger{display:inline-flex}
}
@media (prefers-reduced-motion:reduce){
  .mk-navbar-link,.mk-navbar-burger span,.mk-menubar-item,.mk-menubar-ind,.mk-sidebar{transition:none}
}
/* --- адаптивность: блок тянется по ширине вёрстки --- */
.mk-navbar,.mk-ctx,.mk-search,.mk-cmd{max-width:none;width:100%;margin-left:0;margin-right:0}
.mk-navbar{padding:0;border-radius:16px}
.mk-ctx,.mk-search,.mk-cmd{padding:clamp(14px,2.2%,26px)}
.mk-sidebar{margin-left:0;margin-right:0}
.mk-navbar{container-type:inline-size}
@container (max-width:760px){
  .mk-navbar-links{display:none}
  .mk-navbar-act .mk-navbar-cta{display:none}
  .mk-navbar-burger{display:inline-flex}
}`;
