// Рантайм компонентов «Медиа и фото» кита (mk-media): просмотр галереи, переключение
// скриншотов, ползунок сравнения «до и после».
export const KIT_MEDIA_JS_MARK = '/* mk-media v1 */';
export const KIT_MEDIA_JS = String.raw`/* mk-media v1 */
(function () {
  var W = window;
  if (W.__mkMedia) { try { W.__mkMedia.scan(); } catch (e) {} return; }
  var doc = document;
  function each(sel, root, fn) {
    var list = (root || doc).querySelectorAll(sel);
    for (var i = 0; i < list.length; i++) fn(list[i], i);
  }
  function toggle(el, cls, on) {
    if (!el || !el.classList) return;
    if (on) el.classList.add(cls); else el.classList.remove(cls);
  }
  function visibleFocus(el) { try { if (el && el.focus) el.focus(); } catch (e) {} }

  // ---------- галерея фото: просмотр поверх страницы, стрелки, Esc ----------
  function initGallery(box) {
    if (box.getAttribute('data-mk-ready')) return;
    box.setAttribute('data-mk-ready', '1');
    var cells = Array.prototype.slice.call(box.querySelectorAll('.mk-gallery-cell'));
    var light = box.querySelector('.mk-light');
    if (!cells.length || !light) return;
    var img = light.querySelector('.mk-light-img');
    var cap = light.querySelector('.mk-light-cap');
    var cnt = light.querySelector('.mk-light-count');
    var closeBtn = light.querySelector('.mk-light-close');
    var cur = 0;
    var lastFocus = null;
    function dataOf(i) {
      var cell = cells[i];
      var im = cell.querySelector('img');
      var tag = cell.querySelector('.mk-gallery-tag');
      return {
        src: im ? (im.getAttribute('src') || '') : '',
        alt: im ? (im.getAttribute('alt') || '') : '',
        cap: tag ? String(tag.textContent || '') : (im ? (im.getAttribute('alt') || '') : '')
      };
    }
    function show(i) {
      var n = cells.length;
      cur = ((i % n) + n) % n;
      var d = dataOf(cur);
      if (img) { img.setAttribute('src', d.src); img.setAttribute('alt', d.alt); }
      if (cap) cap.textContent = d.cap;
      if (cnt) cnt.textContent = (cur + 1) + ' / ' + n;
    }
    function onKey(e) {
      var k = e.key;
      if (k === 'Escape') { e.preventDefault(); close(); }
      else if (k === 'ArrowLeft') { e.preventDefault(); show(cur - 1); }
      else if (k === 'ArrowRight') { e.preventDefault(); show(cur + 1); }
    }
    function close() {
      light.setAttribute('hidden', '');
      toggle(light, 'is-open', false);
      doc.removeEventListener('keydown', onKey);
      visibleFocus(lastFocus);
    }
    function open(i, from) {
      lastFocus = from || doc.activeElement || null;
      show(i);
      light.removeAttribute('hidden');
      toggle(light, 'is-open', true);
      doc.addEventListener('keydown', onKey);
      visibleFocus(closeBtn);
    }
    cells.forEach(function (cell, i) {
      cell.addEventListener('click', function () { open(i, cell); });
    });
    each('.mk-light-btn', light, function (b) {
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        if (b.classList.contains('mk-light-close')) { close(); return; }
        var dir = parseInt(b.getAttribute('data-mk-ldir') || '0', 10) || 0;
        if (dir) show(cur + dir);
      });
    });
    light.addEventListener('click', function (e) {
      if (e.target === light) close();
    });
  }

  // ---------- скриншоты: переключение миниатюрами, стрелками и клавиатурой ----------
  function initShots(box) {
    if (box.getAttribute('data-mk-ready')) return;
    box.setAttribute('data-mk-ready', '1');
    var thumbs = Array.prototype.slice.call(box.querySelectorAll('.mk-shots-thumb'));
    var main = box.querySelector('.mk-shots-img');
    var cap = box.querySelector('.mk-shots-cap');
    var cnt = box.querySelector('.mk-shots-count');
    if (!thumbs.length || !main) return;
    var cur = 0;
    function show(i, focus) {
      var n = thumbs.length;
      cur = ((i % n) + n) % n;
      var th = thumbs[cur];
      var im = th.querySelector('img');
      var label = th.getAttribute('aria-label') || ('Скриншот ' + (cur + 1));
      main.setAttribute('src', im ? (im.getAttribute('src') || '') : '');
      main.setAttribute('alt', label);
      if (cap) cap.textContent = label;
      if (cnt) cnt.textContent = (cur + 1) + ' / ' + n;
      for (var k = 0; k < thumbs.length; k++) {
        var on = k === cur;
        toggle(thumbs[k], 'is-on', on);
        thumbs[k].setAttribute('aria-selected', on ? 'true' : 'false');
        thumbs[k].setAttribute('tabindex', on ? '0' : '-1');
      }
      if (focus) visibleFocus(thumbs[cur]);
    }
    thumbs.forEach(function (th, i) {
      th.addEventListener('click', function () { show(i, false); });
    });
    each('.mk-shots-arrow', box, function (b) {
      b.addEventListener('click', function () {
        var dir = parseInt(b.getAttribute('data-mk-sdir') || '0', 10) || 0;
        if (dir) show(cur + dir, false);
      });
    });
    box.addEventListener('keydown', function (e) {
      var t = e.target;
      var inThumb = t && t.classList && t.classList.contains('mk-shots-thumb');
      if (!inThumb) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); show(cur - 1, true); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); show(cur + 1, true); }
    });
    show(cur, false);
  }

  // ---------- сравнение «до и после»: ползунок задаёт ширину верхнего слоя ----------
  function initCompare(box) {
    if (box.getAttribute('data-mk-ready')) return;
    box.setAttribute('data-mk-ready', '1');
    var stage = box.querySelector('.mk-compare-stage');
    var range = box.querySelector('.mk-compare-range');
    if (!stage || !range) return;
    function paint() {
      var v = parseFloat(range.value);
      if (!isFinite(v)) v = 50;
      v = Math.max(0, Math.min(100, v));
      stage.style.setProperty('--mk-pos', v + '%');
      range.setAttribute('aria-valuetext', Math.round(v) + '%');
    }
    range.addEventListener('input', paint);
    range.addEventListener('change', paint);
    paint();
  }

  function scan() {
    each('[data-mk-gallery]', doc, initGallery);
    each('[data-mk-shots]', doc, initShots);
    each('[data-mk-compare]', doc, initCompare);
  }

  W.__mkMedia = { scan: scan, version: '1' };
  scan();
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', scan);
})();`;
