// Рантайм компонентов «Боттом-щиты» кита (mk-sheets): window.MKSheets — открытие по id/кнопке/коду,
// жесты, фокус, формы, меню, подтверждение, галерея, тёмная тема и кастомизация на лету.
export const KIT_SHEETS_JS_MARK = '/* mk-sheets v1 */';
export const KIT_SHEETS_JS = String.raw`/* mk-sheets v1 */
(function () {
  var W = window;
  if (W.MKSheets) { try { W.MKSheets.refresh(); } catch (e) {} return; }
  var doc = document;
  var stack = [];
  var zTop = 10040;

  function each(sel, root, fn) {
    var list = (root || doc).querySelectorAll(sel);
    for (var i = 0; i < list.length; i++) fn(list[i], i);
  }
  function closest(el, sel) {
    while (el && el.nodeType === 1) {
      if (el.matches && el.matches(sel)) return el;
      el = el.parentNode;
    }
    return null;
  }
  function focusOn(el) { try { if (el && el.focus) el.focus({ preventScroll: true }); } catch (e) { try { if (el && el.focus) el.focus(); } catch (e2) {} } }
  function reflow(el) { try { void el.offsetWidth; } catch (e) {} }
  function sheetId(el) { return el.getAttribute('data-mk-sh-id') || el.id || ''; }
  function findSheet(id) {
    var raw = String(id === undefined || id === null ? '' : id).trim();
    if (!raw || raw === '*') return doc.querySelector('[data-mk-sh-sheet]');
    if (raw.charAt(0) === '#') raw = raw.slice(1);
    var byAttr = null;
    try { byAttr = doc.querySelector('[data-mk-sh-id="' + raw.replace(/"/g, '') + '"]'); } catch (e) {}
    return byAttr || doc.getElementById(raw);
  }
  function getScrim(sheet) {
    var demo = closest(sheet, '[data-mk-sh-demo]');
    var scrim = demo ? demo.querySelector('.mk-sh-scrim') : null;
    if (!scrim) {
      scrim = doc.createElement('div');
      scrim.className = 'mk-sh-scrim';
      scrim.setAttribute('data-mk-sh-scrim', '');
      scrim.setAttribute('hidden', '');
      scrim.style.setProperty('--sh-blur', sheet.style.getPropertyValue('--sh-blur') || '0px');
      doc.body.appendChild(scrim);
    }
    return scrim;
  }
  function lockScroll() {
    if (stack.length !== 1) return;
    try { doc.documentElement.classList.add('mk-sh-lock'); if (doc.body) doc.body.classList.add('mk-sh-lock'); } catch (e) {}
  }
  function unlockScroll() {
    if (stack.length) return;
    try { doc.documentElement.classList.remove('mk-sh-lock'); if (doc.body) doc.body.classList.remove('mk-sh-lock'); } catch (e) {}
  }
  function setTriggers(sheet, on) {
    each('[data-mk-sh-call]', doc, function (t) {
      var target = findSheet(t.getAttribute('data-mk-sh-call'));
      if (target === sheet) t.setAttribute('aria-expanded', on ? 'true' : 'false');
    });
  }
  function statusOf(sheet) {
    var demo = closest(sheet, '[data-mk-sh-demo]') || closest(sheet, '.mk-sheets');
    return demo ? demo.querySelector('[data-mk-sh-status]') : null;
  }
  function setStatus(sheet, text) {
    var st = statusOf(sheet);
    if (st) st.textContent = text;
  }
  function resetSent(sheet) {
    if (sheet.getAttribute('data-mk-sh-sent') !== '1') return;
    sheet.removeAttribute('data-mk-sh-sent');
    if (sheet.getAttribute('data-mk-sh-kind') !== 'form') return;
    var form = sheet.querySelector('form[data-mk-sh-form]');
    var wrap = sheet.querySelector('[data-mk-sh-form-wrap]');
    var done = sheet.querySelector('[data-mk-sh-done]');
    var foot = sheet.querySelector('[data-mk-sh-form-foot]');
    if (form) { try { form.reset(); } catch (e) {} }
    each('.mk-sh-field', sheet, function (f) { f.classList.remove('is-invalid'); var er = f.querySelector('.mk-sh-err'); if (er) er.textContent = ''; });
    if (done) done.setAttribute('hidden', '');
    if (wrap) wrap.removeAttribute('hidden');
    if (foot) foot.removeAttribute('hidden');
  }

  function openSheet(el, trigger) {
    if (!el) return false;
    for (var i = 0; i < stack.length; i++) if (stack[i].el === el) return true;
    var scrim = getScrim(el);
    if (el.__mkShHide) { try { clearTimeout(el.__mkShHide); } catch (e) {} el.__mkShHide = 0; }
    el.style.removeProperty('--sh-drag');
    el.classList.remove('is-dragging');
    var z = zTop;
    zTop += 2;
    if (scrim) { scrim.style.zIndex = String(z); scrim.classList.remove('is-open'); }
    el.style.zIndex = String(z + 1);
    el.removeAttribute('hidden');
    if (scrim) scrim.removeAttribute('hidden');
    reflow(el);
    el.classList.add('is-open');
    if (scrim) scrim.classList.add('is-open');
    el.setAttribute('aria-hidden', 'false');
    stack.push({ el: el, scrim: scrim, ret: trigger || doc.activeElement });
    lockScroll();
    setTriggers(el, true);
    var foc = el.querySelector('[data-mk-sh-autofocus]') || el.querySelector('input:not([type="hidden"]),textarea,select,button:not([disabled]),a[href]') || el;
    W.setTimeout(function () {
      var open = false;
      for (var k = 0; k < stack.length; k++) if (stack[k].el === el) open = true;
      if (open) focusOn(foc);
    }, 80);
    try { el.dispatchEvent(new CustomEvent('mk-sheet:open', { detail: { id: sheetId(el) }, bubbles: true })); } catch (e) {}
    return true;
  }

  function closeSheet(el) {
    var idx = -1;
    for (var i = stack.length - 1; i >= 0; i--) if (!el || stack[i].el === el) { idx = i; break; }
    if (idx < 0) return false;
    var rec = stack[idx];
    stack.splice(idx, 1);
    var sheet = rec.el;
    sheet.classList.remove('is-open', 'is-dragging');
    sheet.style.removeProperty('--sh-drag');
    if (rec.scrim) rec.scrim.classList.remove('is-open');
    sheet.setAttribute('aria-hidden', 'true');
    setTriggers(sheet, false);
    try { sheet.dispatchEvent(new CustomEvent('mk-sheet:close', { detail: { id: sheetId(sheet) }, bubbles: true })); } catch (e) {}
    if (sheet.__mkShHide) { try { clearTimeout(sheet.__mkShHide); } catch (e) {} }
    sheet.__mkShHide = W.setTimeout(function () {
      var stillOpen = false;
      for (var k = 0; k < stack.length; k++) if (stack[k].el === sheet) stillOpen = true;
      if (stillOpen) return;
      sheet.setAttribute('hidden', '');
      if (rec.scrim && !rec.scrim.classList.contains('is-open')) rec.scrim.setAttribute('hidden', '');
      resetSent(sheet);
    }, 340);
    unlockScroll();
    if (rec.ret && rec.ret.focus) {
      try { rec.ret.focus({ preventScroll: true }); } catch (e) { focusOn(rec.ret); }
    }
    return true;
  }
  function closeTop() {
    if (!stack.length) return false;
    return closeSheet(stack[stack.length - 1].el);
  }
  function trap(el, e) {
    var list = el.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),textarea:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])');
    var vis = [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].offsetWidth || list[i].offsetHeight || list[i].getClientRects().length) vis.push(list[i]);
    }
    if (!vis.length) { e.preventDefault(); focusOn(el); return; }
    var first = vis[0], last = vis[vis.length - 1];
    var act = doc.activeElement;
    if (e.shiftKey) { if (act === first || !el.contains(act)) { e.preventDefault(); focusOn(last); } }
    else if (act === last || !el.contains(act)) { e.preventDefault(); focusOn(first); }
  }

  function initSheet(el) {
    if (el.getAttribute('data-mk-sh-ready')) return;
    el.setAttribute('data-mk-sh-ready', '1');
    if (!el.hasAttribute('hidden')) el.setAttribute('hidden', '');
    el.setAttribute('aria-hidden', 'true');
    // перетаскивание за ручку
    var grab = el.querySelector('[data-mk-sh-grab]');
    if (grab && el.getAttribute('data-mk-sh-place') !== 'center' && el.getAttribute('data-mk-sh-grab') !== '0') {
      var startY = 0, lastY = 0, lastT = 0, drag = 0, active = false, pid = null;
      grab.addEventListener('pointerdown', function (e) {
        if (e.button && e.button !== 0) return;
        active = true; drag = 0; startY = e.clientY; lastY = e.clientY; lastT = Date.now(); pid = e.pointerId;
        try { grab.setPointerCapture(pid); } catch (err) {}
        el.classList.add('is-dragging');
      });
      grab.addEventListener('pointermove', function (e) {
        if (!active) return;
        drag = Math.max(0, e.clientY - startY);
        lastY = e.clientY; lastT = Date.now();
        el.style.setProperty('--sh-drag', drag + 'px');
      });
      var endDrag = function () {
        if (!active) return;
        active = false;
        try { grab.releasePointerCapture(pid); } catch (err) {}
        el.classList.remove('is-dragging');
        var dt = Math.max(1, Date.now() - lastT);
        var v = Math.max(0, lastY - startY) / dt;
        var far = drag > 96 || (drag > 36 && v > 0.55);
        el.style.removeProperty('--sh-drag');
        drag = 0;
        if (far) closeSheet(el);
      };
      grab.addEventListener('pointerup', endDrag);
      grab.addEventListener('pointercancel', endDrag);
    }
    // форма
    var form = el.querySelector('form[data-mk-sh-form]');
    if (form) {
      var sendForm = function () {
        var fields = form.querySelectorAll('.mk-sh-field');
        var ok = true, firstBad = null;
        for (var i = 0; i < fields.length; i++) {
          var f = fields[i];
          var ctrl = f.querySelector('input,textarea,select');
          if (!ctrl) continue;
          var err = f.querySelector('.mk-sh-err');
          var val = String(ctrl.value || '').trim();
          var msg = '';
          var req = ctrl.hasAttribute('required');
          var type = String(ctrl.getAttribute('type') || 'text').toLowerCase();
          if (req && !val) msg = 'Заполните поле';
          else if (val && type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(val)) msg = 'Проверьте адрес почты';
          else if (val && type === 'tel') {
            var digits = val.replace(/[^0-9]/g, '');
            if (digits.length < 7) msg = 'Проверьте номер телефона';
          }
          if (msg) { ok = false; f.classList.add('is-invalid'); if (err) err.textContent = msg; if (!firstBad) firstBad = ctrl; }
          else { f.classList.remove('is-invalid'); if (err) err.textContent = ''; }
        }
        if (!ok) { if (firstBad) focusOn(firstBad); return; }
        var data = {};
        var inputs = form.querySelectorAll('input,textarea,select');
        for (var j = 0; j < inputs.length; j++) if (inputs[j].name) data[inputs[j].name] = inputs[j].value;
        var doneText = el.getAttribute('data-mk-sh-done') || 'Заявка отправлена';
        var wrap = el.querySelector('[data-mk-sh-form-wrap]');
        var done = el.querySelector('[data-mk-sh-done]');
        var foot = el.querySelector('[data-mk-sh-form-foot]');
        if (wrap) wrap.setAttribute('hidden', '');
        if (foot) foot.setAttribute('hidden', '');
        if (done) done.removeAttribute('hidden');
        el.setAttribute('data-mk-sh-sent', '1');
        setStatus(el, doneText);
        try { el.dispatchEvent(new CustomEvent('mk-sheet:submit', { detail: { id: sheetId(el), data: data }, bubbles: true })); } catch (err2) {}
        var body = el.querySelector('.mk-sh-body');
        if (body) { try { body.scrollTop = 0; } catch (err3) {} }
      };
      form.addEventListener('submit', function (e) { e.preventDefault(); sendForm(); });
      var sendBtn = el.querySelector('button.mk-sh-ok[form]');
      if (sendBtn) sendBtn.addEventListener('click', function (e) { e.preventDefault(); sendForm(); });
      each('.mk-sh-input', form, function (ctrl) {
        ctrl.addEventListener('input', function () {
          var f = closest(ctrl, '.mk-sh-field');
          if (f) { f.classList.remove('is-invalid'); var er = f.querySelector('.mk-sh-err'); if (er) er.textContent = ''; }
        });
      });
    }
    // пункты меню
    each('[data-mk-sh-row]', el, function (row) {
      row.addEventListener('click', function () {
        var label = row.getAttribute('data-mk-sh-label') || String(row.textContent || '').trim();
        var tpl = el.getAttribute('data-mk-sh-tpl') || 'Выбрано: {item}';
        el.setAttribute('data-mk-sh-picked', row.getAttribute('data-mk-sh-item') || label);
        setStatus(el, tpl.replace(/\{item\}/g, label));
        try { el.dispatchEvent(new CustomEvent('mk-sheet:pick', { detail: { id: sheetId(el), item: label }, bubbles: true })); } catch (err) {}
        closeSheet(el);
      });
    });
    // подтверждение
    var yes = el.querySelector('[data-mk-sh-yes]');
    if (yes) {
      yes.addEventListener('click', function () {
        var doneText = el.getAttribute('data-mk-sh-done') || 'Готово';
        el.setAttribute('data-mk-sh-sent', '1');
        setStatus(el, doneText);
        try { el.dispatchEvent(new CustomEvent('mk-sheet:confirm', { detail: { id: sheetId(el) }, bubbles: true })); } catch (err) {}
        closeSheet(el);
      });
    }
    // галерея
    var gal = el.querySelector('[data-mk-sh-gal]');
    if (gal) {
      var items = Array.prototype.slice.call(gal.querySelectorAll('.mk-sh-gal-item'));
      var dots = Array.prototype.slice.call(el.querySelectorAll('[data-mk-sh-dot]'));
      var sync = function () {
        var mid = gal.scrollLeft + gal.clientWidth / 2;
        var best = 0, bestD = Infinity;
        for (var i = 0; i < items.length; i++) {
          var c = items[i].offsetLeft + items[i].offsetWidth / 2;
          var d = Math.abs(c - mid);
          if (d < bestD) { bestD = d; best = i; }
        }
        for (var k = 0; k < dots.length; k++) {
          dots[k].classList.toggle('is-on', k === best);
          dots[k].setAttribute('aria-current', k === best ? 'true' : 'false');
        }
      };
      gal.addEventListener('scroll', function () {
        if (gal.__mkShRaf) return;
        gal.__mkShRaf = W.requestAnimationFrame(function () { gal.__mkShRaf = 0; sync(); });
      }, { passive: true });
      dots.forEach(function (d, i) {
        d.addEventListener('click', function () {
          var it = items[i];
          if (!it) return;
          var left = it.offsetLeft - (gal.clientWidth - it.offsetWidth) / 2;
          try { gal.scrollTo({ left: left, behavior: 'smooth' }); } catch (err) { gal.scrollLeft = left; }
        });
      });
      W.setTimeout(sync, 50);
    }
  }

  doc.addEventListener('click', function (e) {
    var call = closest(e.target, '[data-mk-sh-call]');
    if (call) {
      e.preventDefault();
      var sheet = findSheet(call.getAttribute('data-mk-sh-call'));
      if (!sheet) {
        var host = closest(call, '.mk-sheets');
        var st = host ? host.querySelector('[data-mk-sh-status]') : null;
        if (st) st.textContent = 'Щит не найден — добавьте компонент щита на лист или укажите его id.';
        return;
      }
      openSheet(sheet, call);
      return;
    }
    var closeBtn = closest(e.target, '[data-mk-sh-close], [data-mk-sh-no]');
    if (closeBtn) {
      var sh = closest(closeBtn, '[data-mk-sh-sheet]');
      if (sh) { e.preventDefault(); closeSheet(sh); }
      return;
    }
    if (closest(e.target, '[data-mk-sh-scrim], .mk-sh-scrim')) {
      var sc = closest(e.target, '[data-mk-sh-scrim], .mk-sh-scrim');
      for (var i = stack.length - 1; i >= 0; i--) if (stack[i].scrim === sc) { closeSheet(stack[i].el); return; }
    }
  });
  doc.addEventListener('keydown', function (e) {
    if (!stack.length) return;
    var top = stack[stack.length - 1];
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeSheet(top.el); return; }
    if (e.key === 'Tab') trap(top.el, e);
  }, true);

  function scan() {
    each('[data-mk-sh-sheet]', doc, initSheet);
  }
  function optSheet(id) {
    if (id && id.nodeType === 1) return id;
    return findSheet(id);
  }
  W.MKSheets = {
    open: function (id, trigger) { return openSheet(optSheet(id), trigger || null); },
    close: function (id) {
      if (id === undefined || id === null || id === '') return closeTop();
      var el = optSheet(id);
      return el ? closeSheet(el) : false;
    },
    closeAll: function () { while (stack.length) closeSheet(stack[stack.length - 1].el); return true; },
    toggle: function (id, trigger) {
      var el = optSheet(id);
      if (!el) return false;
      for (var i = 0; i < stack.length; i++) if (stack[i].el === el) return closeSheet(el);
      return openSheet(el, trigger || null);
    },
    isOpen: function (id) {
      var el = optSheet(id);
      for (var i = 0; i < stack.length; i++) if (stack[i].el === el) return true;
      return false;
    },
    list: function () {
      var out = [];
      each('[data-mk-sh-sheet]', doc, function (el) { out.push(sheetId(el)); });
      return out;
    },
    set: function (id, opts) {
      var el = optSheet(id);
      if (!el || !opts) return false;
      if (opts.accent) el.style.setProperty('--sh-accent', opts.accent);
      if (opts.radius !== undefined && opts.radius !== null) el.style.setProperty('--sh-radius', String(opts.radius).replace(/px$/, '') + 'px');
      if (opts.theme) el.setAttribute('data-mk-sh-theme', opts.theme === 'dark' ? 'dark' : 'light');
      if (opts.place) el.setAttribute('data-mk-sh-place', opts.place === 'center' ? 'center' : 'bottom');
      if (opts.w !== undefined && opts.w !== null) el.style.setProperty('--sh-w', String(opts.w).replace(/px$/, '') + 'px');
      if (opts.max !== undefined && opts.max !== null) el.style.setProperty('--sh-max', String(opts.max).replace(/px$/, '') + 'px');
      if (opts.blur !== undefined && opts.blur !== null) {
        var bv = (opts.blur === 1 || opts.blur === true || opts.blur === '1') ? '6px' : '0px';
        el.style.setProperty('--sh-blur', bv);
        var sc = closest(el, '[data-mk-sh-demo]') ? closest(el, '[data-mk-sh-demo]').querySelector('.mk-sh-scrim') : null;
        if (sc) sc.style.setProperty('--sh-blur', bv);
      }
      if (opts.grab !== undefined && opts.grab !== null) el.setAttribute('data-mk-sh-grab', (opts.grab === 1 || opts.grab === true || opts.grab === '1') ? '1' : '0');
      if (opts.title !== undefined && opts.title !== null) { var t = el.querySelector('.mk-sh-t'); if (t) t.textContent = String(opts.title); }
      if (opts.text !== undefined && opts.text !== null) { var p = el.querySelector('.mk-sh-p'); if (p) p.textContent = String(opts.text); }
      return true;
    },
    refresh: function () { scan(); return true; }
  };
  W.__mkSheets = { scan: scan };
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', scan);
  else scan();
})();
`;
