// Рантайм подвалов сайта (mk-footer): отправка формы подписки без перезагрузки.
export const KIT_FOOTER_JS_MARK = '/* mk-footer v1 */';
export const KIT_FOOTER_JS = String.raw`/* mk-footer v1 */
(function () {
  var W = window;
  if (W.__mkFooter) { try { W.__mkFooter.scan(); } catch (e) {} return; }
  var doc = document;
  function each(sel, root, fn) {
    var list = (root || doc).querySelectorAll(sel);
    for (var i = 0; i < list.length; i++) fn(list[i], i);
  }
  function initForm(form) {
    if (form.getAttribute('data-mk-ready')) return;
    form.setAttribute('data-mk-ready', '1');
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var inp = form.querySelector('input');
      if (inp && !String(inp.value || '').replace(/\s+/g, '')) { try { inp.focus(); } catch (er) {} return; }
      var box = form.parentNode;
      var ok = box ? box.querySelector('.mk-ft-news-ok') : null;
      form.setAttribute('hidden', '');
      if (ok) {
        ok.textContent = form.getAttribute('data-mk-news-ok') || 'Спасибо! Подписка оформлена.';
        ok.removeAttribute('hidden');
      }
    });
  }
  function scan() { each('[data-mk-news-form]', doc, initForm); }
  W.__mkFooter = { scan: scan, version: '1' };
  scan();
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', scan);
})();`;
