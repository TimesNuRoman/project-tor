// Рантайм компонентов «Попапы и шторки» кита (kit-popups). Исходник — /workspace/tools/kit-popups.js.
export const KIT_POPUPS_JS_MARK = '/* mk-popups v1 */';
export const KIT_POPUPS_JS = String.raw`/* mk-popups v1 */
(function () {
  var W = window;
  if (W.__mkPopups) { try { W.__mkPopups.scan(); } catch (e) {} return; }
  var doc = document;
  function each(sel, root, fn) {
    var list = (root || doc).querySelectorAll(sel);
    for (var i = 0; i < list.length; i++) fn(list[i], i);
  }
  function focusOn(el) { try { if (el && el.focus) el.focus(); } catch (e) {} }
  function reflow(el) { try { void el.offsetWidth; } catch (e) {} }

  // ---------- поповер и меню действий ----------
  function initPop(box) {
    if (box.getAttribute('data-mk-ready')) return;
    box.setAttribute('data-mk-ready', '1');
    var btn = box.querySelector('[data-mk-pop-btn]');
    var panel = box.querySelector('[data-mk-pop-panel]');
    if (!btn || !panel) return;
    var menu = box.getAttribute('data-mk-menu') !== null;
    var status = box.querySelector('[data-mk-pop-status]');
    var statusTpl = box.getAttribute('data-mk-status-tpl') || 'Выбрано: {item}';
    function set(open) {
      if (open) {
        panel.removeAttribute('hidden');
        box.classList.add('is-open');
        btn.setAttribute('aria-expanded', 'true');
      } else {
        panel.setAttribute('hidden', '');
        box.classList.remove('is-open');
        btn.setAttribute('aria-expanded', 'false');
      }
    }
    function isOpen() { return box.classList.contains('is-open'); }
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      set(!isOpen());
    });
    each('.mk-pop-x', panel, function (x) {
      x.addEventListener('click', function () { set(false); focusOn(btn); });
    });
    var items = Array.prototype.slice.call(panel.querySelectorAll('.mk-menu-item'));
    items.forEach(function (item) {
      item.addEventListener('click', function () {
        var label = String(item.textContent || '').trim();
        var msg = item.getAttribute('data-mk-msg') || statusTpl;
        if (status) status.textContent = msg.replace(/\{item\}/g, label);
        box.setAttribute('data-mk-picked', item.getAttribute('data-mk-item') || label);
        set(false);
        focusOn(btn);
      });
    });
    if (menu && items.length) {
      btn.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          if (!isOpen()) set(true);
          focusOn(items[0]);
        }
      });
      panel.addEventListener('keydown', function (e) {
        var at = items.indexOf(doc.activeElement);
        if (e.key === 'ArrowDown') { e.preventDefault(); focusOn(items[(at + 1 + items.length) % items.length]); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); focusOn(items[(at - 1 + items.length) % items.length]); }
        else if (e.key === 'Home') { e.preventDefault(); focusOn(items[0]); }
        else if (e.key === 'End') { e.preventDefault(); focusOn(items[items.length - 1]); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); set(false); focusOn(btn); }
      });
    }
    doc.addEventListener('click', function (e) {
      if (isOpen() && !box.contains(e.target)) set(false);
    });
    doc.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && isOpen()) { set(false); focusOn(btn); }
    });
    set(false);
  }

  // ---------- всплывающая подсказка ----------
  function initTip(wrap) {
    if (wrap.getAttribute('data-mk-ready')) return;
    wrap.setAttribute('data-mk-ready', '1');
    var btn = wrap.querySelector('.mk-tip-btn');
    var bub = wrap.querySelector('.mk-tip-bubble');
    if (!btn || !bub) return;
    var pinned = false;
    function set(on) {
      if (on) {
        bub.removeAttribute('hidden');
        btn.setAttribute('aria-expanded', 'true');
      } else {
        bub.setAttribute('hidden', '');
        btn.setAttribute('aria-expanded', 'false');
      }
    }
    function isOpen() { return !bub.hasAttribute('hidden'); }
    wrap.addEventListener('mouseenter', function () { set(true); });
    wrap.addEventListener('mouseleave', function () { if (!pinned) set(false); });
    wrap.addEventListener('focusin', function () { set(true); });
    wrap.addEventListener('focusout', function (e) {
      if (!pinned && !wrap.contains(e.relatedTarget)) set(false);
    });
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      pinned = !pinned;
      set(pinned);
    });
    doc.addEventListener('click', function (e) {
      if (!wrap.contains(e.target)) { pinned = false; set(false); }
    });
    doc.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && isOpen()) { pinned = false; set(false); focusOn(btn); }
    });
    set(false);
  }

  // ---------- тост-уведомление ----------
  function initToast(root) {
    if (root.getAttribute('data-mk-ready')) return;
    root.setAttribute('data-mk-ready', '1');
    var toast = root.querySelector('[data-mk-toast-box]');
    if (!toast) return;
    var ico = toast.querySelector('[data-mk-toast-ico]');
    var text = toast.querySelector('[data-mk-toast-text]');
    var closeBtn = toast.querySelector('[data-mk-toast-x]');
    var place = root.getAttribute('data-mk-toast-pos') || 'br';
    var time = parseInt(root.getAttribute('data-mk-toast-time') || '4500', 10);
    if (!isFinite(time) || time < 400) time = 4500;
    var timer = null;
    function clearTimer() {
      if (timer) { W.clearTimeout(timer); timer = null; }
    }
    function hideNow() {
      clearTimer();
      toast.classList.remove('is-in');
      toast.setAttribute('hidden', '');
      root.setAttribute('data-mk-toast-shown', 'none');
    }
    function show(kind, msg) {
      clearTimer();
      var k = kind === 'err' || kind === 'info' ? kind : 'ok';
      toast.className = 'mk-toast mk-toast--' + (place === 'bc' ? 'bc' : 'br') + ' mk-toast--' + k;
      if (ico) ico.textContent = k === 'err' ? '!' : k === 'info' ? 'i' : '\u2713';
      if (text) text.textContent = msg || '';
      toast.removeAttribute('hidden');
      reflow(toast);
      toast.classList.add('is-in');
      root.setAttribute('data-mk-toast-shown', k);
      timer = W.setTimeout(function () {
        toast.classList.remove('is-in');
        timer = W.setTimeout(function () {
          timer = null;
          toast.setAttribute('hidden', '');
          root.setAttribute('data-mk-toast-shown', 'none');
        }, 260);
      }, time);
    }
    each('[data-mk-toast-show]', root, function (b) {
      b.addEventListener('click', function () {
        show(b.getAttribute('data-mk-kind') || 'ok', b.getAttribute('data-mk-text') || '');
      });
    });
    if (closeBtn) closeBtn.addEventListener('click', hideNow);
    hideNow();
  }

  // ---------- нижняя шторка ----------
  function initSheet(root) {
    if (root.getAttribute('data-mk-ready')) return;
    root.setAttribute('data-mk-ready', '1');
    var openBtn = root.querySelector('[data-mk-sheet-open]');
    var scrim = root.querySelector('[data-mk-sheet-scrim]');
    var sheet = root.querySelector('[data-mk-sheet]');
    if (!openBtn || !sheet || !scrim) return;
    var closeX = sheet.querySelector('[data-mk-sheet-x]');
    var okBtn = sheet.querySelector('[data-mk-sheet-ok]');
    var grab = sheet.querySelector('[data-mk-sheet-grab]');
    var status = root.querySelector('[data-mk-sheet-status]');
    var closing = null;
    function isOpen() { return sheet.classList.contains('is-open'); }
    function open() {
      if (closing) { W.clearTimeout(closing); closing = null; }
      scrim.removeAttribute('hidden');
      sheet.removeAttribute('hidden');
      sheet.style.setProperty('--mk-drag', '0px');
      reflow(sheet);
      scrim.classList.add('is-open');
      sheet.classList.add('is-open');
      openBtn.setAttribute('aria-expanded', 'true');
      root.setAttribute('data-mk-sheet-state', 'open');
      focusOn(sheet);
    }
    function close() {
      if (!isOpen()) return;
      sheet.classList.remove('is-open');
      scrim.classList.remove('is-open');
      sheet.style.setProperty('--mk-drag', '0px');
      openBtn.setAttribute('aria-expanded', 'false');
      root.setAttribute('data-mk-sheet-state', 'closed');
      if (closing) W.clearTimeout(closing);
      closing = W.setTimeout(function () {
        closing = null;
        if (!isOpen()) {
          scrim.setAttribute('hidden', '');
          sheet.setAttribute('hidden', '');
        }
      }, 340);
      focusOn(openBtn);
    }
    openBtn.addEventListener('click', open);
    if (closeX) closeX.addEventListener('click', close);
    if (okBtn) okBtn.addEventListener('click', function () {
      if (status) status.textContent = sheet.getAttribute('data-mk-sheet-msg') || 'Готово';
      root.setAttribute('data-mk-sheet-done', '1');
      close();
    });
    scrim.addEventListener('click', close);
    doc.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && isOpen()) { close(); }
    });
    if (grab) {
      var drag = null;
      grab.addEventListener('pointerdown', function (e) {
        if (!isOpen()) return;
        drag = { id: e.pointerId, y: e.clientY, moved: 0 };
        try { grab.setPointerCapture(e.pointerId); } catch (err) {}
        e.preventDefault();
      });
      grab.addEventListener('pointermove', function (e) {
        if (!drag || e.pointerId !== drag.id) return;
        drag.moved = Math.max(0, e.clientY - drag.y);
        sheet.style.setProperty('--mk-drag', Math.round(drag.moved) + 'px');
        root.setAttribute('data-mk-sheet-drag', String(Math.round(drag.moved)));
      });
      function endDrag(e) {
        if (!drag) return;
        if (e && e.pointerId !== undefined && e.pointerId !== drag.id) return;
        var moved = drag.moved;
        drag = null;
        try { grab.releasePointerCapture(e.pointerId); } catch (err) {}
        root.removeAttribute('data-mk-sheet-drag');
        if (moved > 90) close();
        else sheet.style.setProperty('--mk-drag', '0px');
      }
      grab.addEventListener('pointerup', endDrag);
      grab.addEventListener('pointercancel', endDrag);
    }
    scrim.setAttribute('hidden', '');
    sheet.setAttribute('hidden', '');
    openBtn.setAttribute('aria-expanded', 'false');
    root.setAttribute('data-mk-sheet-state', 'closed');
  }

  function scan() {
    each('[data-mk-pop]', doc, initPop);
    each('[data-mk-tip]', doc, initTip);
    each('[data-mk-toast-demo]', doc, initToast);
    each('[data-mk-sheet-demo]', doc, initSheet);
  }

  W.__mkPopups = { scan: scan, version: '1' };
  scan();
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', scan);
})();`;
