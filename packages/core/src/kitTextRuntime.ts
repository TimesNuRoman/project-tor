// Рантайм компонентов «Текстовые блоки» кита (mk-text). Исходник — /workspace/tools/kit-text.js.
export const KIT_TEXT_JS_MARK = '/* mk-text v1 */';
export const KIT_TEXT_JS = String.raw`/* mk-text v1 */
(function () {
  var W = window;
  if (W.__mkText) { try { W.__mkText.scan(); } catch (e) {} return; }
  var doc = document;
  function each(sel, root, fn) {
    var list = (root || doc).querySelectorAll(sel);
    for (var i = 0; i < list.length; i++) fn(list[i], i);
  }
  function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return fallbackCopy(text); });
      }
    } catch (e) {}
    return Promise.resolve(fallbackCopy(text));
  }
  function fallbackCopy(text) {
    try {
      var ta = doc.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      doc.body.appendChild(ta);
      ta.select();
      var ok = doc.execCommand && doc.execCommand('copy');
      doc.body.removeChild(ta);
      return !!ok;
    } catch (e) { return false; }
  }
  function initQuote(box) {
    if (box.getAttribute('data-mk-ready')) return;
    box.setAttribute('data-mk-ready', '1');
    var btn = box.querySelector('[data-mk-quote-copy]');
    if (!btn) return;
    var def = btn.getAttribute('data-label') || String(btn.textContent || '').trim() || 'Скопировать';
    btn.setAttribute('data-label', def);
    btn.addEventListener('click', function () {
      var q = box.querySelector('.mk-text-q');
      var a = box.querySelector('.mk-text-aname');
      var r = box.querySelector('.mk-text-arole');
      var parts = [];
      if (q) parts.push('«' + String(q.textContent || '').trim() + '»');
      if (a) parts.push(String(a.textContent || '').trim() + (r && r.textContent ? ', ' + String(r.textContent || '').trim() : ''));
      var all = parts.join(' — ');
      Promise.resolve(copyText(all)).then(function (ok) {
        btn.textContent = ok ? 'Скопировано' : 'Не удалось';
        btn.classList.toggle('is-done', !!ok);
        W.setTimeout(function () {
          btn.textContent = def;
          btn.classList.remove('is-done');
        }, 1600);
      });
    });
  }
  function scan() {
    each('[data-mk-quote]', doc, initQuote);
  }
  W.__mkText = { scan: scan };
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', scan);
  else scan();
})();
`;
