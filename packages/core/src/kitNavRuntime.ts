// Рантайм компонентов «Навигация» кита (mk-nav). Исходник — /workspace/tools/kit-nav.js.
export const KIT_NAV_JS_MARK = '/* mk-nav v1 */';
export const KIT_NAV_JS = String.raw`/* mk-nav v1 */
(function () {
  var W = window;
  if (W.__mkNav) { try { W.__mkNav.scan(); } catch (e) {} return; }
  var doc = document;
  function each(sel, root, fn) {
    var list = (root || doc).querySelectorAll(sel);
    for (var i = 0; i < list.length; i++) fn(list[i], i);
  }
  function focusOn(el) { try { if (el && el.focus) el.focus(); } catch (e) {} }
  function reflow(el) { try { void el.offsetWidth; } catch (e) {} }

  // ---------- навбар ----------
  function initNavbar(box) {
    if (box.getAttribute('data-mk-ready')) return;
    box.setAttribute('data-mk-ready', '1');
    var burger = box.querySelector('[data-mk-navbar-burger]');
    var mob = box.querySelector('[data-mk-navbar-mob]');
    function setOpen(open) {
      box.classList.toggle('is-open', open);
      if (mob) { if (open) mob.removeAttribute('hidden'); else mob.setAttribute('hidden', ''); }
      if (burger) burger.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
    if (burger && mob) {
      burger.addEventListener('click', function (e) {
        e.stopPropagation();
        setOpen(!box.classList.contains('is-open'));
      });
      each('.mk-navbar-mlink', mob, function (a) { a.addEventListener('click', function () { setOpen(false); }); });
      doc.addEventListener('click', function (e) {
        if (box.contains(e.target)) return;
        if (box.classList.contains('is-open')) setOpen(false);
      });
      doc.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && box.classList.contains('is-open')) { setOpen(false); focusOn(burger); }
      });
      setOpen(false);
    }
    var links = Array.prototype.slice.call(box.querySelectorAll('.mk-navbar-link, .mk-navbar-mlink'));
    var firstActive = box.querySelector('.mk-navbar-link.is-active');
    var activeHref = firstActive ? (firstActive.getAttribute('href') || '') : '';
    if (activeHref) {
      links.forEach(function (x) {
        var on = (x.getAttribute('href') || '') === activeHref;
        x.classList.toggle('is-active', on);
        if (on) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current');
      });
    }
    links.forEach(function (a) {
      a.addEventListener('click', function (e) {
        var href = a.getAttribute('href') || '';
        if (href.charAt(0) === '#' && href.length > 1 && !doc.getElementById(href.slice(1))) { e.preventDefault(); }
        links.forEach(function (x) {
          var on = (x.getAttribute('href') || '') === href;
          x.classList.toggle('is-active', on);
          if (on) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current');
        });
        box.setAttribute('data-mk-active', href);
      });
    });
    var raf = 0;
    function onScroll() {
      if (raf) return;
      raf = W.requestAnimationFrame(function () {
        raf = 0;
        var y = W.pageYOffset || doc.documentElement.scrollTop || 0;
        box.classList.toggle('is-stuck', y > 6);
      });
    }
    W.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  // ---------- сайдбар ----------
  function initSidebar(box) {
    if (box.getAttribute('data-mk-ready')) return;
    box.setAttribute('data-mk-ready', '1');
    var tog = box.querySelector('[data-mk-sidebar-toggle]');
    var items = Array.prototype.slice.call(box.querySelectorAll('.mk-sidebar-item'));
    var key = 'mk-sidebar:' + (box.getAttribute('data-mk-sid') || box.getAttribute('data-mk-id') || 'x');
    function setCol(col) {
      box.classList.toggle('is-collapsed', col);
      if (tog) {
        tog.setAttribute('aria-expanded', col ? 'false' : 'true');
        tog.setAttribute('aria-label', col ? 'Развернуть меню' : 'Свернуть меню');
      }
    }
    if (tog) {
      tog.addEventListener('click', function () {
        var col = !box.classList.contains('is-collapsed');
        setCol(col);
        try { localStorage.setItem(key, col ? '1' : '0'); } catch (e) {}
      });
      if (box.getAttribute('data-mk-sidebar-remember') !== '0') {
        try { if (localStorage.getItem(key) === '1') setCol(true); } catch (e) {}
      }
    }
    items.forEach(function (a) {
      a.addEventListener('click', function (e) {
        var href = a.getAttribute('href') || '';
        if (href.charAt(0) === '#' && href.length > 1 && !doc.getElementById(href.slice(1))) { e.preventDefault(); }
        items.forEach(function (x) { x.classList.remove('is-active'); x.removeAttribute('aria-current'); });
        a.classList.add('is-active');
        a.setAttribute('aria-current', 'page');
      });
    });
  }

  // ---------- меню-бар ----------
  function moveInd(box) {
    var list = box.querySelector('.mk-menubar-list');
    var ind = box.querySelector('.mk-menubar-ind');
    var act = box.querySelector('.mk-menubar-item.is-active');
    if (!list || !ind || !act) return;
    ind.style.width = act.offsetWidth + 'px';
    ind.style.transform = 'translateX(' + (act.offsetLeft - list.scrollLeft) + 'px)';
  }
  function initMenubar(box) {
    if (box.getAttribute('data-mk-ready')) return;
    box.setAttribute('data-mk-ready', '1');
    var list = box.querySelector('.mk-menubar-list');
    var status = box.querySelector('[data-mk-menubar-status]');
    var tpl = box.getAttribute('data-mk-menubar-tpl') || 'Раздел: {item}';
    if (!list) return;
    var items = Array.prototype.slice.call(list.querySelectorAll('.mk-menubar-item'));
    function setAct(it) {
      items.forEach(function (x) { x.classList.remove('is-active'); x.removeAttribute('aria-current'); });
      it.classList.add('is-active');
      it.setAttribute('aria-current', 'page');
      if (status) status.textContent = tpl.replace(/\{item\}/g, String(it.textContent || '').trim());
      box.setAttribute('data-mk-mb-picked', String(it.textContent || '').trim());
      moveInd(box);
      try { it.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) {}
    }
    items.forEach(function (it, i) {
      it.addEventListener('click', function (e) {
        var hr = it.getAttribute('href') || '';
        if (hr.charAt(0) === '#' && hr.length > 1 && !doc.getElementById(hr.slice(1))) { e.preventDefault(); }
        setAct(it);
      });
      it.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          var nx = items[(i + (e.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length];
          focusOn(nx); setAct(nx);
        } else if (e.key === 'Home') { e.preventDefault(); focusOn(items[0]); setAct(items[0]); }
        else if (e.key === 'End') { e.preventDefault(); focusOn(items[items.length - 1]); setAct(items[items.length - 1]); }
      });
    });
    list.addEventListener('scroll', function () { moveInd(box); }, { passive: true });
    if (W.ResizeObserver) {
      try { new W.ResizeObserver(function () { moveInd(box); }).observe(list); } catch (e) {}
    }
    W.addEventListener('resize', function () { moveInd(box); });
    reflow(box);
    moveInd(box);
    W.setTimeout(function () { moveInd(box); }, 120);
  }

  // ---------- контекстное меню ----------
  function initCtx(box) {
    if (box.getAttribute('data-mk-ready')) return;
    box.setAttribute('data-mk-ready', '1');
    var zone = box.querySelector('[data-mk-ctx-zone]');
    var menu = box.querySelector('[data-mk-ctx-menu]');
    var status = box.querySelector('[data-mk-ctx-status]');
    var tpl = box.getAttribute('data-mk-ctx-tpl') || 'Выбрано: {item}';
    if (!zone || !menu) return;
    if (menu.parentNode !== doc.body) doc.body.appendChild(menu);
    var items = Array.prototype.slice.call(menu.querySelectorAll('.mk-ctx-item'));
    function close() { menu.setAttribute('hidden', ''); zone.classList.remove('is-hot'); }
    function isOpen() { return !menu.hasAttribute('hidden'); }
    function open(x, y) {
      menu.removeAttribute('hidden');
      zone.classList.add('is-hot');
      var mw = menu.offsetWidth, mh = menu.offsetHeight;
      var vw = W.innerWidth || doc.documentElement.clientWidth;
      var vh = W.innerHeight || doc.documentElement.clientHeight;
      var px = Math.min(Math.max(8, x), Math.max(8, vw - mw - 8));
      var py = Math.min(Math.max(8, y), Math.max(8, vh - mh - 8));
      menu.style.left = px + 'px';
      menu.style.top = py + 'px';
      focusOn(items[0]);
    }
    zone.addEventListener('contextmenu', function (e) { e.preventDefault(); open(e.clientX, e.clientY); });
    zone.addEventListener('keydown', function (e) {
      if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10') || (e.key === 'Enter' && !isOpen())) {
        e.preventDefault();
        var r = zone.getBoundingClientRect();
        open(r.left + 24, r.top + 32);
      }
    });
    var lp = 0;
    zone.addEventListener('touchstart', function (e) {
      var t = e.touches && e.touches[0];
      if (!t) return;
      lp = W.setTimeout(function () { open(t.clientX, t.clientY); }, 520);
    }, { passive: true });
    zone.addEventListener('touchmove', function () { if (lp) { W.clearTimeout(lp); lp = 0; } }, { passive: true });
    zone.addEventListener('touchend', function () { if (lp) { W.clearTimeout(lp); lp = 0; } }, { passive: true });
    items.forEach(function (it, i) {
      it.addEventListener('click', function () {
        var label = String(it.textContent || '').trim();
        if (status) status.textContent = tpl.replace(/\{item\}/g, label);
        box.setAttribute('data-mk-picked', it.getAttribute('data-mk-item') || label);
        close();
        focusOn(zone);
      });
      it.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowDown') { e.preventDefault(); focusOn(items[(i + 1) % items.length]); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); focusOn(items[(i - 1 + items.length) % items.length]); }
        else if (e.key === 'Home') { e.preventDefault(); focusOn(items[0]); }
        else if (e.key === 'End') { e.preventDefault(); focusOn(items[items.length - 1]); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); focusOn(zone); }
      });
    });
    doc.addEventListener('click', function (e) { if (isOpen() && !menu.contains(e.target)) close(); });
    doc.addEventListener('keydown', function (e) { if (e.key === 'Escape' && isOpen()) { close(); focusOn(zone); } });
    W.addEventListener('resize', function () { if (isOpen()) close(); });
    W.addEventListener('scroll', function () { if (isOpen()) close(); }, true);
  }

  // ---------- поиск по странице ----------
  function normText(s) { return String(s || '').toLowerCase().replace(/ё/g, 'е'); }
  function initSearch(box) {
    if (box.getAttribute('data-mk-ready')) return;
    box.setAttribute('data-mk-ready', '1');
    var input = box.querySelector('[data-mk-search-input]');
    var clear = box.querySelector('[data-mk-search-clear]');
    var sug = box.querySelector('[data-mk-search-sug]');
    var res = box.querySelector('[data-mk-search-res]');
    var empty = box.querySelector('[data-mk-search-empty]');
    var count = box.querySelector('[data-mk-search-count]');
    if (!input || !res) return;
    var items = Array.prototype.slice.call(res.querySelectorAll('.mk-search-item'));
    function mark(el, q) {
      if (!el.getAttribute('data-full')) el.setAttribute('data-full', el.textContent || '');
      var full = el.getAttribute('data-full') || '';
      while (el.firstChild) el.removeChild(el.firstChild);
      if (!q) { el.textContent = full; return; }
      var lo = normText(full), qi = normText(q);
      var idx = lo.indexOf(qi);
      if (idx < 0) { el.textContent = full; return; }
      var pos = 0;
      while (idx >= 0) {
        if (idx > pos) el.appendChild(doc.createTextNode(full.slice(pos, idx)));
        var m = doc.createElement('mark');
        m.textContent = full.slice(idx, idx + qi.length);
        el.appendChild(m);
        pos = idx + qi.length;
        idx = lo.indexOf(qi, pos);
      }
      if (pos < full.length) el.appendChild(doc.createTextNode(full.slice(pos)));
    }
    function filter(q) {
      var query = normText(q).trim();
      var words = query ? query.split(/\s+/) : [];
      var shown = 0;
      var top = [];
      items.forEach(function (it) {
        var hay = normText(it.getAttribute('data-mk-hay') || it.textContent || '');
        var ok = true;
        for (var i = 0; i < words.length; i++) if (hay.indexOf(words[i]) < 0) { ok = false; break; }
        if (ok) { it.removeAttribute('hidden'); shown++; if (top.length < 5) top.push(it); }
        else it.setAttribute('hidden', '');
        var name = it.querySelector('.mk-search-name');
        if (name) mark(name, query);
      });
      if (empty) { if (shown) empty.setAttribute('hidden', ''); else empty.removeAttribute('hidden'); }
      if (count) count.textContent = query ? ('Найдено: ' + shown) : '';
      box.setAttribute('data-mk-search-shown', String(shown));
      if (sug) {
        while (sug.firstChild) sug.removeChild(sug.firstChild);
        if (query && shown) {
          top.forEach(function (it) {
            var li = doc.createElement('li');
            var b = doc.createElement('button');
            b.type = 'button';
            b.className = 'mk-search-sugbtn';
            var nm = it.querySelector('.mk-search-name');
            var cat = it.querySelector('.mk-search-cat');
            var t = doc.createElement('span');
            t.className = 'mk-search-sugt';
            var fullName = nm ? (nm.getAttribute('data-full') || nm.textContent || '') : '';
            t.textContent = fullName;
            b.appendChild(t);
            if (cat) {
              var c = doc.createElement('span');
              c.className = 'mk-search-sugc';
              c.textContent = cat.textContent || '';
              b.appendChild(c);
            }
            b.addEventListener('mousedown', function (e) { e.preventDefault(); });
            b.addEventListener('click', function () {
              input.value = fullName;
              if (clear) clear.removeAttribute('hidden');
              filter(input.value);
              if (sug) sug.setAttribute('hidden', '');
              focusOn(input);
            });
            li.appendChild(b);
            sug.appendChild(li);
          });
          sug.removeAttribute('hidden');
        } else sug.setAttribute('hidden', '');
      }
    }
    input.addEventListener('input', function () {
      if (clear) { if (input.value) clear.removeAttribute('hidden'); else clear.setAttribute('hidden', ''); }
      filter(input.value);
    });
    input.addEventListener('focus', function () { if (input.value) filter(input.value); });
    input.addEventListener('blur', function () { W.setTimeout(function () { if (sug) sug.setAttribute('hidden', ''); }, 140); });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown' && sug) {
        var first = sug.querySelector('.mk-search-sugbtn');
        if (first) { e.preventDefault(); focusOn(first); }
      } else if (e.key === 'Escape') { if (sug) sug.setAttribute('hidden', ''); input.blur(); }
    });
    if (sug) {
      sug.addEventListener('keydown', function (e) {
        var btns = Array.prototype.slice.call(sug.querySelectorAll('.mk-search-sugbtn'));
        var at = btns.indexOf(doc.activeElement);
        if (e.key === 'ArrowDown') { e.preventDefault(); focusOn(btns[(at + 1) % btns.length]); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); if (at <= 0) focusOn(input); else focusOn(btns[at - 1]); }
        else if (e.key === 'Escape') { e.preventDefault(); sug.setAttribute('hidden', ''); focusOn(input); }
      });
    }
    if (clear) clear.addEventListener('click', function () {
      input.value = '';
      clear.setAttribute('hidden', '');
      filter('');
      focusOn(input);
    });
    if (box.getAttribute('data-mk-search-hotkey') !== '0') {
      doc.addEventListener('keydown', function (e) {
        if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
        var t = e.target;
        var tag = (t && t.tagName ? t.tagName : '').toLowerCase();
        if (tag === 'input' || tag === 'textarea' || (t && t.isContentEditable)) return;
        e.preventDefault();
        focusOn(input);
      });
    }
    filter(input.value || '');
  }

  // ---------- командная палитра ----------
  function initCmd(box) {
    if (box.getAttribute('data-mk-ready')) return;
    box.setAttribute('data-mk-ready', '1');
    var openBtn = box.querySelector('[data-mk-cmd-open]');
    var overlay = box.querySelector('[data-mk-cmd-overlay]');
    var input = box.querySelector('[data-mk-cmd-input]');
    var list = box.querySelector('[data-mk-cmd-list]');
    var empty = box.querySelector('[data-mk-cmd-empty]');
    var status = box.querySelector('[data-mk-cmd-status]');
    if (!overlay || !input || !list) return;
    var items = Array.prototype.slice.call(list.querySelectorAll('.mk-cmd-item'));
    var shown = items.slice();
    var cur = 0;
    function setCur(i) {
      if (!shown.length) { cur = 0; return; }
      cur = (i + shown.length) % shown.length;
      items.forEach(function (it) { it.classList.remove('is-on'); });
      shown[cur].classList.add('is-on');
      try { shown[cur].scrollIntoView({ block: 'nearest' }); } catch (e) {}
    }
    function isOpen() { return !overlay.hasAttribute('hidden'); }
    function open() {
      overlay.removeAttribute('hidden');
      reflow(overlay);
      input.value = '';
      filter('');
      W.setTimeout(function () { focusOn(input); }, 30);
    }
    function close() {
      overlay.setAttribute('hidden', '');
      if (openBtn) focusOn(openBtn);
    }
    function filter(q) {
      var query = normText(q).trim();
      var words = query ? query.split(/\s+/) : [];
      shown = [];
      items.forEach(function (it) {
        var hay = normText(it.getAttribute('data-mk-hay') || it.textContent || '');
        var ok = true;
        for (var i = 0; i < words.length; i++) if (hay.indexOf(words[i]) < 0) { ok = false; break; }
        if (ok) { it.removeAttribute('hidden'); shown.push(it); }
        else it.setAttribute('hidden', '');
      });
      if (empty) { if (shown.length) empty.setAttribute('hidden', ''); else empty.removeAttribute('hidden'); }
      setCur(0);
    }
    function run(it) {
      var st = it.querySelector('strong');
      var label = String((st || it).textContent || '').trim();
      var action = it.getAttribute('data-mk-cmd-act') || label;
      box.setAttribute('data-mk-cmd-picked', action);
      if (status) status.textContent = 'Выполнено: ' + label;
      try {
        box.dispatchEvent(new CustomEvent('mk-cmd', { detail: { action: action, label: label }, bubbles: true }));
      } catch (e) {}
      close();
    }
    if (openBtn) openBtn.addEventListener('click', open);
    input.addEventListener('input', function () { filter(input.value); });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setCur(cur + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setCur(cur - 1); }
      else if (e.key === 'Enter') { e.preventDefault(); if (shown[cur]) run(shown[cur]); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    });
    items.forEach(function (it, i) {
      it.addEventListener('click', function () { run(it); });
      it.addEventListener('mousemove', function () { if (shown.indexOf(it) >= 0) setCur(shown.indexOf(it)); });
    });
    overlay.addEventListener('mousedown', function (e) { if (e.target === overlay) close(); });
    doc.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 'k') {
        e.preventDefault();
        if (isOpen()) close(); else open();
      } else if (e.key === 'Escape' && isOpen()) { e.stopPropagation(); close(); }
    });
    filter('');
  }

  function scan() {
    each('[data-mk-navbar]', doc, initNavbar);
    each('[data-mk-sidebar]', doc, initSidebar);
    each('[data-mk-menubar]', doc, initMenubar);
    each('[data-mk-ctx]', doc, initCtx);
    each('[data-mk-search]', doc, initSearch);
    each('[data-mk-cmd]', doc, initCmd);
  }
  W.__mkNav = { scan: scan };
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', scan);
  else scan();
})();
`;
