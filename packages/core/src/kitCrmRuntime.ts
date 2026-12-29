// Рантайм CRM-компонентов кита (mk-crm): воронка, канбан, фильтр лидов.
export const KIT_CRM_JS_MARK = '/* mk-crm v1 */';
export const KIT_CRM_JS = String.raw`/* mk-crm v1 */
(function () {
  var W = window;
  if (W.__mkCrm) { try { W.__mkCrm.scan(); } catch (e) {} return; }
  var doc = document;
  function each(sel, root, fn) {
    var list = (root || doc).querySelectorAll(sel);
    for (var i = 0; i < list.length; i++) fn(list[i], i);
  }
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

  // Воронка: полосы раскрываются при появлении.
  function scanFunnel() {
    each('.mk-crm-funnel', doc, function (box) {
      if (box.getAttribute('data-crm-obs')) return;
      box.setAttribute('data-crm-obs', '1');
      add(box, 'mk-ready');
      whenVisible(box, function () { add(box, 'mk-in'); });
    });
  }

  // Канбан: карточки перетаскиваются между колонками, счётчики пересчитываются.
  function scanKanban() {
    each('.mk-crm-kanban', doc, function (box) {
      if (box.getAttribute('data-crm-ready')) return;
      box.setAttribute('data-crm-ready', '1');
      var drag = null;
      function recalc() {
        each('.mk-crm-col', box, function (col) {
          var n = col.querySelector('.mk-crm-col-n');
          var body = col.querySelector('.mk-crm-col-body');
          if (n && body) n.textContent = String(body.querySelectorAll('.mk-crm-deal').length);
        });
      }
      each('.mk-crm-col', box, function (col) {
        col.addEventListener('dragover', function (e) { e.preventDefault(); add(col, 'is-over'); try { e.dataTransfer.dropEffect = 'move'; } catch (er) {} });
        col.addEventListener('dragleave', function (e) { var rt = e.relatedTarget; if (rt && col.contains(rt)) return; del(col, 'is-over'); });
        col.addEventListener('drop', function (e) {
          e.preventDefault();
          del(col, 'is-over');
          var id = '';
          try { id = e.dataTransfer.getData('text/plain') || ''; } catch (er) {}
          if (!id && drag) id = drag.getAttribute('data-crm-deal') || '';
          var card = drag;
          if (card && card.getAttribute('data-crm-deal') !== id) card = null;
          if (!card && id) each('.mk-crm-deal', box, function (c) { if (!card && c.getAttribute('data-crm-deal') === id) card = c; });
          var body = col.querySelector('.mk-crm-col-body');
          if (!card || !body || card.parentNode === body) return;
          body.appendChild(card);
          recalc();
        });
      });
      each('.mk-crm-deal', box, function (card) {
        card.setAttribute('draggable', 'true');
        card.addEventListener('dragstart', function (e) {
          drag = card;
          add(card, 'is-drag');
          try { e.dataTransfer.setData('text/plain', card.getAttribute('data-crm-deal') || ''); e.dataTransfer.effectAllowed = 'move'; } catch (er) {}
        });
        card.addEventListener('dragend', function () {
          del(card, 'is-drag');
          drag = null;
          each('.mk-crm-col', box, function (c) { del(c, 'is-over'); });
        });
      });
    });
  }

  // Лиды: фильтр по статусу.
  function scanLeads() {
    each('.mk-crm-leads', doc, function (box) {
      if (box.getAttribute('data-crm-ready')) return;
      box.setAttribute('data-crm-ready', '1');
      var btns = [];
      each('.mk-crm-lf', box, function (b) { btns.push(b); });
      var rows = [];
      each('tr[data-crm-status]', box, function (r) { rows.push(r); });
      var empty = box.querySelector('.mk-crm-lempty');
      function apply(val) {
        var shown = 0;
        for (var i = 0; i < btns.length; i++) {
          if (btns[i].getAttribute('data-crm-f') === val) add(btns[i], 'is-on'); else del(btns[i], 'is-on');
        }
        for (var j = 0; j < rows.length; j++) {
          var ok = val === '*' || (rows[j].getAttribute('data-crm-status') || '') === val;
          if (ok) { del(rows[j], 'is-hide'); shown++; } else add(rows[j], 'is-hide');
        }
        if (empty) { if (shown) empty.setAttribute('hidden', ''); else empty.removeAttribute('hidden'); }
      }
      for (var k = 0; k < btns.length; k++) {
        (function (b) {
          b.addEventListener('click', function () { apply(b.getAttribute('data-crm-f') || '*'); });
        })(btns[k]);
      }
    });
  }

  function scan() { scanFunnel(); scanKanban(); scanLeads(); }
  W.__mkCrm = { scan: scan, version: '1' };
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', scan);
  else scan();
})();`;
