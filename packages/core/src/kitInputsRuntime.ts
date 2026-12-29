// Рантайм компонентов «Поля и ввод» кита (kit-inputs). Исходник — /workspace/tools/kit-inputs.js.
export const KIT_INPUTS_JS_MARK = '/* mk-inputs v1 */';
export const KIT_INPUTS_JS = String.raw`/* mk-inputs v1 */
(function () {
  var W = window;
  if (W.__mkInputs) { try { W.__mkInputs.scan(); } catch (e) {} return; }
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
  function digitsOf(s) { return String(s || '').replace(/\D/g, ''); }
  function fmtN(n) {
    var s = String(Math.round(n * 100) / 100);
    var parts = s.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    return parts.join('.');
  }
  /** Маска: '#' — место для цифры, остальные символы — литералы. */
  function maskFmt(digits, pattern) {
    var out = '';
    var di = 0;
    for (var i = 0; i < pattern.length; i++) {
      var c = pattern.charAt(i);
      if (c === '#') {
        if (di >= digits.length) break;
        out += digits.charAt(di++);
      } else {
        if (di < digits.length) out += c; else break;
      }
    }
    return out;
  }

  // ---------- поля ввода: маска телефона, проверка, очистка, пароль, счётчик ----------
  function initFields(box) {
    if (box.getAttribute('data-mk-ready')) return;
    box.setAttribute('data-mk-ready', '1');
    each('.mk-in-field', box, function (f) {
      var input = f.querySelector('[data-in-input]');
      if (!input) return;
      var type = f.getAttribute('data-in-type') || 'text';
      var hint = f.querySelector('[data-in-hint]');
      var clear = f.querySelector('[data-in-clear]');
      var eye = f.querySelector('[data-in-eye]');
      var count = f.querySelector('[data-in-count]');
      var mask = input.getAttribute('data-in-mask') || '';
      function setHint(text, cls) {
        if (!hint) return;
        hint.textContent = text || '';
        toggle(hint, 'is-ok', cls === 'ok');
        toggle(hint, 'is-err', cls === 'err');
      }
      function applyMask() {
        if (!mask) return;
        var digits = digitsOf(input.value);
        var firstSlot = mask.indexOf('#');
        var pre = firstSlot > 0 ? digitsOf(mask.slice(0, firstSlot)) : '';
        if (pre && digits.indexOf(pre) === 0) digits = digits.slice(pre.length);
        var total = mask.split('#').length - 1;
        digits = digits.slice(0, total);
        input.value = digits ? maskFmt(digits, mask) : '';
      }
      function check() {
        var v = String(input.value || '');
        var ok = false;
        var err = '';
        var okMsg = '';
        if (type === 'email') {
          if (v.trim()) {
            if (/^[^\s@]+@[^\s@]+\.[a-zа-я]{2,}$/i.test(v.trim())) ok = true;
            else err = 'Похоже, в адресе ошибка';
          }
        } else if (type === 'tel') {
          var need = mask ? mask.split('#').length - 1 : 9;
          var d = digitsOf(v);
          if (d.length) {
            if (d.length >= need) ok = true;
            else err = 'Введите номер полностью';
          }
        } else if (type === 'password') {
          if (v) {
            if (v.length >= 6) { ok = true; okMsg = 'Надёжный пароль'; }
            else err = 'Минимум 6 символов';
          }
        } else if (type === 'textarea') {
          // только счётчик символов
        } else if (v.trim()) {
          ok = true;
        }
        toggle(f, 'is-ok', ok);
        toggle(f, 'is-err', !!err);
        setHint(err || okMsg, err ? 'err' : (okMsg ? 'ok' : ''));
        if (clear) { if (v) clear.removeAttribute('hidden'); else clear.setAttribute('hidden', ''); }
        if (count) count.textContent = v.length + ' / ' + (input.getAttribute('maxlength') || '120');
      }
      input.addEventListener('input', function () { applyMask(); check(); });
      if (clear) clear.addEventListener('click', function () { input.value = ''; applyMask(); check(); visibleFocus(input); });
      if (eye) eye.addEventListener('click', function () {
        var on = eye.getAttribute('aria-pressed') === 'true';
        eye.setAttribute('aria-pressed', on ? 'false' : 'true');
        eye.setAttribute('aria-label', on ? 'Показать пароль' : 'Скрыть пароль');
        input.setAttribute('type', on ? 'password' : 'text');
        visibleFocus(input);
      });
      applyMask();
      check();
    });
  }

  // ---------- выпадающий список: выбранный пункт подставляется в шаблон ----------
  function initSelect(box) {
    if (box.getAttribute('data-mk-ready')) return;
    box.setAttribute('data-mk-ready', '1');
    var sel = box.querySelector('[data-in-select]');
    var out = box.querySelector('[data-in-result]');
    if (!sel || !out) return;
    var tpl = box.getAttribute('data-in-tpl') || '{value}';
    function paint() {
      var opt = sel.options[sel.selectedIndex];
      var val = opt ? String(opt.textContent || '') : '';
      var key = sel.value || '';
      out.textContent = tpl.replace(/\{value\}/g, val).replace(/\{key\}/g, key);
      box.setAttribute('data-in-picked', key);
    }
    sel.addEventListener('change', paint);
    paint();
  }

  // ---------- чекбоксы, радио и переключатели: выбранные пункты в шаблоне ----------
  function initChoice(box) {
    if (box.getAttribute('data-mk-ready')) return;
    box.setAttribute('data-mk-ready', '1');
    var inputs = Array.prototype.slice.call(box.querySelectorAll('[data-in-choice]'));
    var out = box.querySelector('[data-in-result]');
    if (!inputs.length || !out) return;
    var tpl = box.getAttribute('data-in-tpl') || '{values}';
    function labelOf(inp) {
      var lab = inp.closest ? inp.closest('.mk-in-choice') : null;
      var txt = lab ? lab.querySelector('.mk-in-choice-text') : null;
      return txt ? String(txt.textContent || '').trim() : (inp.getAttribute('aria-label') || '');
    }
    function paint() {
      var picked = [];
      for (var i = 0; i < inputs.length; i++) if (inputs[i].checked) picked.push(labelOf(inputs[i]));
      var text = tpl.replace(/\{values\}/g, picked.length ? picked.join(', ') : 'ничего не выбрано').replace(/\{count\}/g, String(picked.length));
      out.textContent = text;
      box.setAttribute('data-in-picked', picked.join('|'));
    }
    inputs.forEach(function (inp) { inp.addEventListener('change', paint); });
    paint();
  }

  // ---------- счётчик количества: итог пересчитывается по шаблону ----------
  function initStepper(box) {
    if (box.getAttribute('data-mk-ready')) return;
    box.setAttribute('data-mk-ready', '1');
    var input = box.querySelector('[data-in-qty]');
    var minus = box.querySelector('[data-in-minus]');
    var plus = box.querySelector('[data-in-plus]');
    var out = box.querySelector('[data-in-result]');
    if (!input) return;
    var min = parseFloat(input.getAttribute('min'));
    if (!isFinite(min)) min = 1;
    var max = parseFloat(input.getAttribute('max'));
    if (!isFinite(max)) max = 99;
    var step = parseFloat(input.getAttribute('step'));
    if (!isFinite(step) || step <= 0) step = 1;
    var price = parseFloat(box.getAttribute('data-in-price'));
    if (!isFinite(price)) price = 0;
    var cur = box.getAttribute('data-in-cur') || '';
    var tpl = box.getAttribute('data-in-tpl') || '{qty}';
    function curVal() {
      var n = parseInt(String(input.value).replace(/[^\d-]/g, ''), 10);
      return isFinite(n) ? n : min;
    }
    function clamp(n) { return Math.max(min, Math.min(max, n)); }
    function paint() {
      var qty = clamp(curVal());
      if (out) {
        out.textContent = tpl
          .replace(/\{qty\}/g, fmtN(qty))
          .replace(/\{price\}/g, fmtN(price))
          .replace(/\{total\}/g, fmtN(qty * price))
          .replace(/\{cur\}/g, cur);
      }
      if (minus) { if (qty <= min) minus.setAttribute('disabled', ''); else minus.removeAttribute('disabled'); }
      if (plus) { if (qty >= max) plus.setAttribute('disabled', ''); else plus.removeAttribute('disabled'); }
      box.setAttribute('data-in-value', String(qty));
    }
    function set(v) { input.value = String(clamp(v)); paint(); }
    if (minus) minus.addEventListener('click', function () { set(curVal() - step); });
    if (plus) plus.addEventListener('click', function () { set(curVal() + step); });
    input.addEventListener('input', function () { paint(); });
    input.addEventListener('blur', function () { set(curVal()); });
    paint();
  }

  // ---------- подстановка значений: поля → шаблон с {ключ} ----------
  function initMerge(box) {
    if (box.getAttribute('data-mk-ready')) return;
    box.setAttribute('data-mk-ready', '1');
    var merged = box.querySelector('[data-in-merged]');
    var tpl = box.getAttribute('data-in-tpl') || '';
    var copyBtn = box.querySelector('[data-in-copy]');
    var copied = box.querySelector('[data-in-copied]');
    var inputs = {};
    each('[data-in-merge]', box, function (el) { inputs[el.getAttribute('data-in-merge') || ''] = el; });
    if (!merged || !tpl) return;
    var plain = '';
    var copiedTimer = null;
    function render() {
      while (merged.firstChild) merged.removeChild(merged.firstChild);
      var re = /\{([^{}\s]+)\}/g;
      var last = 0;
      var m;
      plain = '';
      while ((m = re.exec(tpl))) {
        var before = tpl.slice(last, m.index);
        plain += before;
        merged.appendChild(doc.createTextNode(before));
        var key = m[1];
        if (Object.prototype.hasOwnProperty.call(inputs, key)) {
          var val = String(inputs[key].value || '');
          plain += val;
          var mark = doc.createElement('mark');
          mark.className = 'mk-in-mark';
          mark.textContent = val;
          merged.appendChild(mark);
        } else {
          plain += m[0];
          merged.appendChild(doc.createTextNode(m[0]));
        }
        last = m.index + m[0].length;
      }
      var tail = tpl.slice(last);
      plain += tail;
      merged.appendChild(doc.createTextNode(tail));
      box.setAttribute('data-in-plain', plain);
    }
    for (var k in inputs) if (Object.prototype.hasOwnProperty.call(inputs, k)) inputs[k].addEventListener('input', render);
    function setCopied(text) {
      if (!copied) return;
      copied.textContent = text;
      if (copiedTimer) W.clearTimeout(copiedTimer);
      copiedTimer = W.setTimeout(function () { copied.textContent = ''; }, 2500);
    }
    function selectMerged() {
      try {
        var range = doc.createRange();
        range.selectNodeContents(merged);
        var sel = W.getSelection ? W.getSelection() : doc.getSelection();
        if (sel) { sel.removeAllRanges(); sel.addRange(range); }
      } catch (e) {}
    }
    function fallbackCopy() {
      var ok = false;
      try {
        var ta = doc.createElement('textarea');
        ta.value = plain;
        ta.setAttribute('readonly', '');
        ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
        doc.body.appendChild(ta);
        ta.select();
        ok = !!(doc.execCommand && doc.execCommand('copy'));
        doc.body.removeChild(ta);
      } catch (e) { ok = false; }
      if (!ok) selectMerged();
      setCopied(ok ? 'Скопировано' : 'Текст выделен — нажмите Ctrl+C');
    }
    if (copyBtn) copyBtn.addEventListener('click', function () {
      var done = false;
      try {
        if (W.navigator && W.navigator.clipboard && W.navigator.clipboard.writeText) {
          done = true;
          W.navigator.clipboard.writeText(plain).then(function () { setCopied('Скопировано'); }, fallbackCopy);
        }
      } catch (e) { done = false; }
      if (!done) fallbackCopy();
    });
    render();
  }

  function scan() {
    each('[data-mk-fields]', doc, initFields);
    each('[data-mk-select]', doc, initSelect);
    each('[data-mk-choice]', doc, initChoice);
    each('[data-mk-stepper]', doc, initStepper);
    each('[data-mk-merge]', doc, initMerge);
  }

  W.__mkInputs = { scan: scan, version: '1' };
  scan();
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', scan);
})();`;
