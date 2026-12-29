// Рантайм библиотеки компонентов макета (mk-kit): карта связей, вкладки, аккордеон,
// модальное окно, карусель, счётчики, сортировка таблиц, форма, навигация по блокам.
export const KIT_JS_MARK = '/* mk-kit v1 */';

export const KIT_JS = String.raw`/* mk-kit v1 */
(function () {
  var W = window;
  if (W.__mkKit) { try { W.__mkKit.scan(); } catch (e) {} return; }
  var doc = document;
  function each(sel, root, fn) {
    var list = (root || doc).querySelectorAll(sel);
    for (var i = 0; i < list.length; i++) fn(list[i], i);
  }
  // className у SVG-элементов — не строка, поэтому работаем через атрибут class.
  function clsof(el) { return el.getAttribute('class') || ''; }
  function has(el, cls) { return (' ' + clsof(el) + ' ').indexOf(' ' + cls + ' ') >= 0; }
  function add(el, cls) { if (!has(el, cls)) el.setAttribute('class', (clsof(el) ? clsof(el) + ' ' : '') + cls); }
  function del(el, cls) {
    if (!has(el, cls)) return;
    el.setAttribute('class', (' ' + clsof(el) + ' ').replace(' ' + cls + ' ', ' ').replace(/^\s+|\s+$/g, '').replace(/\s+/g, ' '));
  }
  var reduce = false;
  try { reduce = !!(W.matchMedia && W.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) {}
  function whenVisible(el, fn) {
    if (reduce || typeof W.IntersectionObserver !== 'function') { fn(); return; }
    var io = new W.IntersectionObserver(function (ents) {
      for (var i = 0; i < ents.length; i++) if (ents[i].isIntersecting) { io.disconnect(); fn(); return; }
    }, { threshold: 0.18 });
    io.observe(el);
  }

  // Появление графиков и полос.
  function scanReveal() {
    each('.mk-chart, .mk-hbar', doc, function (el) {
      if (el.getAttribute('data-mk-obs')) return;
      el.setAttribute('data-mk-obs', '1');
      add(el, 'mk-ready');
      whenVisible(el, function () { add(el, 'mk-in'); });
    });
  }

  // Счётчики: плавный набор чисел.
  function fmtInt(n, dec) {
    var s = dec ? n.toFixed(dec) : String(Math.round(n));
    var parts = s.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    return parts.join(',');
  }
  function scanCounters() {
    each('.mk-count', doc, function (el) {
      if (el.getAttribute('data-mk-obs')) return;
      el.setAttribute('data-mk-obs', '1');
      var to = parseFloat(el.getAttribute('data-to') || '');
      if (!isFinite(to)) return;
      var dec = parseInt(el.getAttribute('data-dec') || '0', 10) || 0;
      var pre = el.getAttribute('data-prefix') || '';
      var suf = el.getAttribute('data-suffix') || '';
      if (reduce) { el.textContent = pre + fmtInt(to, dec) + suf; return; }
      whenVisible(el, function () {
        var t0 = 0, dur = 1100, raf = W.requestAnimationFrame;
        if (!raf) { el.textContent = pre + fmtInt(to, dec) + suf; return; }
        function tick(ts) {
          if (!t0) t0 = ts;
          var p = Math.min(1, (ts - t0) / dur);
          var e = 1 - Math.pow(1 - p, 3);
          el.textContent = pre + fmtInt(to * e, dec) + suf;
          if (p < 1) raf(tick);
        }
        el.textContent = pre + fmtInt(0, dec) + suf;
        raf(tick);
      });
    });
  }

  // Вкладки.
  function scanTabs() {
    each('.mk-tabs', doc, function (box) {
      if (box.getAttribute('data-mk-ready')) return;
      box.setAttribute('data-mk-ready', '1');
      var tabs = Array.prototype.slice.call(box.querySelectorAll('.mk-tab'));
      var panels = Array.prototype.slice.call(box.querySelectorAll('.mk-tabpanel'));
      function show(idx, focus) {
        for (var i = 0; i < tabs.length; i++) {
          var on = i === idx;
          if (on) add(tabs[i], 'is-on'); else del(tabs[i], 'is-on');
          tabs[i].setAttribute('aria-selected', on ? 'true' : 'false');
          tabs[i].setAttribute('tabindex', on ? '0' : '-1');
        }
        for (var j = 0; j < panels.length; j++) {
          if (j === idx) panels[j].removeAttribute('hidden');
          else panels[j].setAttribute('hidden', '');
        }
        if (focus && tabs[idx]) { try { tabs[idx].focus(); } catch (e) {} }
      }
      tabs.forEach(function (t, i) {
        t.addEventListener('click', function () { show(i, false); });
        t.addEventListener('keydown', function (e) {
          var k = e.key;
          if (k !== 'ArrowRight' && k !== 'ArrowLeft' && k !== 'Home' && k !== 'End') return;
          e.preventDefault();
          var n = tabs.length, next = i;
          if (k === 'ArrowRight') next = (i + 1) % n;
          else if (k === 'ArrowLeft') next = (i - 1 + n) % n;
          else if (k === 'Home') next = 0;
          else next = n - 1;
          show(next, true);
        });
      });
      if (tabs.length) show(0, false);
    });
  }

  // Аккордеон: открыт только один вопрос.
  function scanFaq() {
    each('.mk-faq', doc, function (box) {
      if (box.getAttribute('data-mk-ready')) return;
      box.setAttribute('data-mk-ready', '1');
      var items = Array.prototype.slice.call(box.querySelectorAll('.mk-faq-item'));
      items.forEach(function (d) {
        d.addEventListener('toggle', function () {
          if (!d.open) return;
          items.forEach(function (o) { if (o !== d && o.open) o.open = false; });
        });
      });
    });
  }

  // Модальное окно.
  function closeDlg(dlg) {
    if (typeof dlg.close === 'function') { try { dlg.close(); return; } catch (e) {} }
    dlg.removeAttribute('open');
  }
  function scanModal() {
    each('[data-mk-open]', doc, function (btn) {
      if (btn.getAttribute('data-mk-ready')) return;
      btn.setAttribute('data-mk-ready', '1');
      btn.addEventListener('click', function () {
        var dlg = doc.getElementById(btn.getAttribute('data-mk-open') || '');
        if (!dlg) return;
        if (typeof dlg.showModal === 'function') { try { dlg.showModal(); return; } catch (e) {} }
        dlg.setAttribute('open', '');
      });
    });
    each('.mk-dialog', doc, function (dlg) {
      if (dlg.getAttribute('data-mk-ready')) return;
      dlg.setAttribute('data-mk-ready', '1');
      dlg.addEventListener('click', function (e) { if (e.target === dlg) closeDlg(dlg); });
      each('[data-mk-close]', dlg, function (b) {
        if (b.getAttribute('data-mk-ready')) return;
        b.setAttribute('data-mk-ready', '1');
        b.addEventListener('click', function () { closeDlg(dlg); });
      });
    });
  }

  // Карусель.
  function scanCarousel() {
    each('.mk-carousel', doc, function (box) {
      if (box.getAttribute('data-mk-ready')) return;
      box.setAttribute('data-mk-ready', '1');
      var track = box.querySelector('.mk-car-track');
      if (!track) return;
      var slides = Array.prototype.slice.call(track.children).filter(function (el) { return has(el, 'mk-slide'); });
      var dots = Array.prototype.slice.call(box.querySelectorAll('.mk-car-dot'));
      var btns = Array.prototype.slice.call(box.querySelectorAll('.mk-car-btn'));
      var cur = 0;
      function mark(i) {
        cur = i;
        dots.forEach(function (d, k) { if (k === i) add(d, 'is-on'); else del(d, 'is-on'); });
      }
      // Ближайший к левому краю слайд: считаем по координатам, а не по offsetLeft.
      function nearest() {
        var tl = track.getBoundingClientRect().left;
        var best = 0, bd = 1e9;
        for (var i = 0; i < slides.length; i++) {
          var d = Math.abs(slides[i].getBoundingClientRect().left - tl);
          if (d < bd) { bd = d; best = i; }
        }
        return best;
      }
      function leftOf(i) {
        var s = slides[i];
        if (!s) return 0;
        var delta = s.getBoundingClientRect().left - track.getBoundingClientRect().left;
        return Math.max(0, Math.round(track.scrollLeft + delta));
      }
      function go(i) {
        i = Math.max(0, Math.min(slides.length - 1, i));
        // Без smooth: при scroll-snap плавная прокрутка в Chromium может замереть на середине.
        var left = leftOf(i);
        try { track.scrollTo({ left: left, behavior: 'auto' }); } catch (e) { track.scrollLeft = left; }
        mark(i);
      }
      var raf = 0;
      track.addEventListener('scroll', function () {
        if (raf) return;
        var fn = function () { raf = 0; mark(nearest()); };
        if (W.requestAnimationFrame) raf = W.requestAnimationFrame(fn); else fn();
      });
      dots.forEach(function (d, k) { d.addEventListener('click', function () { go(k); }); });
      btns.forEach(function (b) {
        b.addEventListener('click', function () {
          var dir = parseInt(b.getAttribute('data-dir') || '1', 10) || 1;
          go(nearest() + dir);
        });
      });
    });
  }

  // Сортировка таблиц по клику на заголовок.
  function cellVal(tr, idx) {
    var c = tr.children[idx];
    if (!c) return '';
    var raw = c.getAttribute('data-v');
    if (raw !== null && raw !== '') {
      var n = parseFloat(String(raw).replace(/\s+/g, '').replace(',', '.'));
      if (isFinite(n)) return n;
      return raw.toLowerCase();
    }
    return (c.textContent || '').replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '').toLowerCase();
  }
  function scanTables() {
    each('.mk-table table', doc, function (table) {
      if (table.getAttribute('data-mk-ready')) return;
      table.setAttribute('data-mk-ready', '1');
      var tbody = table.querySelector('tbody');
      if (!tbody) return;
      var ths = Array.prototype.slice.call(table.querySelectorAll('thead th'));
      ths.forEach(function (th, idx) {
        var btn = th.querySelector('button');
        if (!btn) return;
        btn.addEventListener('click', function () {
          var dir = th.getAttribute('aria-sort') === 'ascending' ? -1 : 1;
          ths.forEach(function (o) {
            o.removeAttribute('aria-sort');
            var so = o.querySelector('.mk-sort');
            if (so) { del(so, 'is-asc'); del(so, 'is-desc'); }
          });
          th.setAttribute('aria-sort', dir === 1 ? 'ascending' : 'descending');
          var sc = th.querySelector('.mk-sort');
          if (sc) add(sc, dir === 1 ? 'is-asc' : 'is-desc');
          var rows = Array.prototype.slice.call(tbody.children);
          rows.sort(function (a, b) {
            var x = cellVal(a, idx), y = cellVal(b, idx);
            var xn = typeof x === 'number', yn = typeof y === 'number';
            if (xn && yn) return (x - y) * dir;
            if (xn !== yn) return xn ? -1 : 1;
            var s = 0;
            try { s = String(x).localeCompare(String(y), 'ru'); } catch (e) { s = String(x) < String(y) ? -1 : String(x) > String(y) ? 1 : 0; }
            return s * dir;
          });
          rows.forEach(function (r) { tbody.appendChild(r); });
        });
      });
    });
  }

  // Круговая диаграмма: выбор сегмента.
  function scanDonut() {
    each('.mk-donut', doc, function (box) {
      if (box.getAttribute('data-mk-ready')) return;
      box.setAttribute('data-mk-ready', '1');
      var total = box.querySelector('.mk-donut-total');
      var cap = box.querySelector('.mk-donut-cap');
      var segs = Array.prototype.slice.call(box.querySelectorAll('.mk-seg'));
      var rows = Array.prototype.slice.call(box.querySelectorAll('.mk-legend li'));
      var baseTotal = total ? total.textContent : '';
      var baseCap = cap ? cap.textContent : '';
      var picked = -1;
      function pick(i) {
        if (picked === i) i = -1;
        picked = i;
        if (i < 0) {
          del(box, 'mk-has');
          segs.forEach(function (s) { del(s, 'is-on'); });
          rows.forEach(function (r) { del(r, 'is-on'); });
          if (total) total.textContent = baseTotal;
          if (cap) cap.textContent = baseCap;
          return;
        }
        add(box, 'mk-has');
        segs.forEach(function (s, k) { if (k === i) add(s, 'is-on'); else del(s, 'is-on'); });
        rows.forEach(function (r, k) { if (k === i) add(r, 'is-on'); else del(r, 'is-on'); });
        var seg = segs[i], row = rows[i];
        if (total && seg) total.textContent = (seg.getAttribute('data-val') || '') + (seg.getAttribute('data-unit') || '');
        if (cap && row) { var sp = row.querySelector('span'); cap.textContent = sp ? sp.textContent : ''; }
      }
      segs.forEach(function (s, i) { s.addEventListener('click', function () { pick(i); }); });
      rows.forEach(function (r, i) { r.addEventListener('click', function () { pick(i); }); });
    });
  }

  // Форма с проверкой полей.
  function errText(field, msg) {
    var err = field.querySelector('.mk-err');
    if (err) {
      if (msg) { err.textContent = msg; err.removeAttribute('hidden'); }
      else { err.textContent = ''; err.setAttribute('hidden', ''); }
    }
    if (msg) add(field, 'is-bad'); else del(field, 'is-bad');
  }
  function checkField(field) {
    var inp = field.querySelector('input, textarea');
    if (!inp) return true;
    var v = String(inp.value || '').replace(/^\s+|\s+$/g, '');
    var tag = inp.tagName.toLowerCase();
    var type = tag === 'textarea' ? 'textarea' : (inp.getAttribute('type') || 'text').toLowerCase();
    var msg = '';
    if (!v) msg = 'Заполните поле';
    else if (type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) msg = 'Проверьте адрес почты';
    else if (type === 'tel' && v.replace(/\D/g, '').length < 7) msg = 'Проверьте номер телефона';
    else if (type === 'textarea' && v.length < 5) msg = 'Чуть подробнее — минимум 5 символов';
    errText(field, msg);
    return !msg;
  }
  function scanForms() {
    each('.mk-form', doc, function (form) {
      if (form.getAttribute('data-mk-ready')) return;
      form.setAttribute('data-mk-ready', '1');
      var fields = Array.prototype.slice.call(form.querySelectorAll('.mk-field'));
      fields.forEach(function (f) {
        var inp = f.querySelector('input, textarea');
        if (inp) inp.addEventListener('input', function () { if (has(f, 'is-bad')) errText(f, ''); });
      });
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var ok = true, first = null;
        fields.forEach(function (f) {
          if (!checkField(f)) { ok = false; if (!first) first = f; }
        });
        if (!ok) {
          var bad = first && first.querySelector('input, textarea');
          if (bad) { try { bad.focus(); } catch (er) {} }
          return;
        }
        add(form, 'is-sent');
        var done = form.querySelector('.mk-form-done');
        if (done) done.removeAttribute('hidden');
        try { W.dispatchEvent(new W.CustomEvent('mk-form-sent', { detail: { form: form } })); } catch (er) {}
      });
    });
  }

  // Карта связей: кривые между узлами и подсветка связей по клику.
  function scanMaps() {
    each('.mk-map', doc, function (box) {
      if (box.getAttribute('data-mk-ready')) return;
      box.setAttribute('data-mk-ready', '1');
      var stage = box.querySelector('.mk-map-stage');
      var svg = box.querySelector('.mk-map-svg');
      var out = box.querySelector('.mk-map-out');
      var nodes = Array.prototype.slice.call(box.querySelectorAll('.mk-map-node'));
      var edges = Array.prototype.slice.call(box.querySelectorAll('.mk-map-edge'));
      var arrows = Array.prototype.slice.call(box.querySelectorAll('.mk-map-arrow'));
      if (!stage || !svg) return;
      var hint = out ? out.textContent : '';
      function byId(id) {
        for (var i = 0; i < nodes.length; i++) if (nodes[i].getAttribute('data-node') === id) return nodes[i];
        return null;
      }
      function layout() {
        var sr = stage.getBoundingClientRect();
        edges.forEach(function (p, k) {
          var a = byId(p.getAttribute('data-a')), b = byId(p.getAttribute('data-b'));
          var q = arrows[k];
          if (!a || !b) return;
          var ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
          var ax = ra.left - sr.left + ra.width / 2, ay = ra.top - sr.top + ra.height / 2;
          var bx = rb.left - sr.left + rb.width / 2, by = rb.top - sr.top + rb.height / 2;
          var dx = bx - ax, dy = by - ay;
          var len = Math.sqrt(dx * dx + dy * dy) || 1;
          var ux = dx / len, uy = dy / len;
          function edgeT(r) {
            var tx = Math.abs(ux) > 0.000001 ? (r.width / 2) / Math.abs(ux) : 100000;
            var ty = Math.abs(uy) > 0.000001 ? (r.height / 2) / Math.abs(uy) : 100000;
            return Math.min(tx, ty);
          }
          var tA = edgeT(ra) + 6, tB = edgeT(rb) + 10;
          var sx = ax + ux * tA, sy = ay + uy * tA;
          var ex = bx - ux * tB, ey = by - uy * tB;
          if ((ex - sx) * ux + (ey - sy) * uy < 2) { p.setAttribute('d', ''); if (q) q.setAttribute('d', ''); return; }
          var mx = (sx + ex) / 2 - uy * 16, my = (sy + ey) / 2 + ux * 16;
          p.setAttribute('d', 'M ' + sx.toFixed(1) + ' ' + sy.toFixed(1) + ' Q ' + mx.toFixed(1) + ' ' + my.toFixed(1) + ' ' + ex.toFixed(1) + ' ' + ey.toFixed(1));
          if (q) {
            var px = -uy, py = ux, w = 4.4;
            var b1x = ex - ux * 9 + px * w, b1y = ey - uy * 9 + py * w;
            var b2x = ex - ux * 9 - px * w, b2y = ey - uy * 9 - py * w;
            q.setAttribute('d', 'M ' + ex.toFixed(1) + ' ' + ey.toFixed(1) + ' L ' + b1x.toFixed(1) + ' ' + b1y.toFixed(1) + ' L ' + b2x.toFixed(1) + ' ' + b2y.toFixed(1) + ' Z');
          }
        });
      }
      function unhook() {
        if (out) out.textContent = hint;
      }
      var picked = '';
      function pick(node) {
        var id = node.getAttribute('data-node') || '';
        if (picked === id) {
          picked = '';
          nodes.forEach(function (n) { del(n, 'is-on'); del(n, 'is-picked'); del(n, 'is-dim'); });
          edges.forEach(function (p) { del(p, 'is-on'); del(p, 'is-dim'); });
          arrows.forEach(function (p) { del(p, 'is-on'); del(p, 'is-dim'); });
          unhook();
          return;
        }
        picked = id;
        var linked = {};
        edges.forEach(function (p, k) {
          var a = p.getAttribute('data-a'), b = p.getAttribute('data-b');
          var on = a === id || b === id;
          if (on) {
            linked[a] = 1; linked[b] = 1;
            add(p, 'is-on'); del(p, 'is-dim');
            if (arrows[k]) { add(arrows[k], 'is-on'); del(arrows[k], 'is-dim'); }
          } else {
            del(p, 'is-on'); add(p, 'is-dim');
            if (arrows[k]) { del(arrows[k], 'is-on'); add(arrows[k], 'is-dim'); }
          }
        });
        nodes.forEach(function (n) {
          var nid = n.getAttribute('data-node');
          if (nid === id) { add(n, 'is-on'); add(n, 'is-picked'); del(n, 'is-dim'); }
          else if (linked[nid]) { add(n, 'is-on'); del(n, 'is-picked'); del(n, 'is-dim'); }
          else { del(n, 'is-on'); del(n, 'is-picked'); add(n, 'is-dim'); }
        });
        if (out) {
          var names = [];
          nodes.forEach(function (n) {
            var nid = n.getAttribute('data-node');
            if (nid !== id && linked[nid]) names.push('«' + (n.textContent || '').replace(/^\s+|\s+$/g, '') + '»');
          });
          var label = (node.textContent || '').replace(/^\s+|\s+$/g, '');
          out.textContent = names.length
            ? '«' + label + '» связан с: ' + names.join(', ') + '. Нажми на узел ещё раз, чтобы сбросить.'
            : 'У узла «' + label + '» пока нет связей.';
        }
      }
      nodes.forEach(function (n) { n.addEventListener('click', function () { pick(n); }); });
      var rq = 0;
      function relayout() {
        if (rq) return;
        var fn = function () { rq = 0; layout(); };
        if (W.requestAnimationFrame) rq = W.requestAnimationFrame(fn); else fn();
      }
      layout();
      if (typeof W.ResizeObserver === 'function') {
        try { new W.ResizeObserver(relayout).observe(stage); } catch (e) {}
      }
      W.addEventListener('resize', relayout);
      if (doc.fonts && doc.fonts.ready && doc.fonts.ready.then) {
        try { doc.fonts.ready.then(relayout); } catch (e) {}
      }
      W.setTimeout(relayout, 80);
      W.setTimeout(relayout, 420);
    });
  }

  // Навигация по смысловым блокам.
  function scanSnav() {
    each('.mk-snav', doc, function (nav) {
      if (nav.getAttribute('data-mk-ready')) return;
      nav.setAttribute('data-mk-ready', '1');
      var links = Array.prototype.slice.call(nav.querySelectorAll('.mk-snav-item'));
      function activate(id) {
        links.forEach(function (a) {
          var on = a.getAttribute('href') === '#' + id;
          if (on) add(a, 'is-on'); else del(a, 'is-on');
        });
      }
      links.forEach(function (a) {
        a.addEventListener('click', function (e) {
          var href = a.getAttribute('href') || '';
          if (href.charAt(0) !== '#') return;
          var el = doc.getElementById(href.slice(1));
          if (!el) return;
          e.preventDefault();
          try { el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' }); } catch (er) { el.scrollIntoView(); }
          activate(href.slice(1));
          if (W.history && W.history.replaceState) { try { W.history.replaceState(null, '', href); } catch (er) {} }
        });
      });
      if (links.length && typeof W.IntersectionObserver === 'function') {
        var targets = [];
        links.forEach(function (a) {
          var t = doc.getElementById((a.getAttribute('href') || '').slice(1));
          if (t) targets.push(t);
        });
        if (targets.length) {
          var io = new W.IntersectionObserver(function (ents) {
            ents.forEach(function (en) { if (en.isIntersecting) activate(en.target.id); });
          }, { rootMargin: '-40% 0px -55% 0px', threshold: 0 });
          targets.forEach(function (t) { io.observe(t); });
        }
      } else if (links.length) { add(links[0], 'is-on'); }
    });
  }

  function scan() {
    scanReveal(); scanCounters(); scanDonut(); scanMaps(); scanTabs(); scanFaq(); scanModal(); scanCarousel(); scanTables(); scanForms(); scanSnav();
  }
  W.__mkKit = { scan: scan, version: '1' };
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', scan);
  else scan();
})();`;
