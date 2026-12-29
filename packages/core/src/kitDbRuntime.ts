// Рантайм компонентов «Базы данных» кита (mk-db): таблица с CRUD и хранением в браузере,
// фильтры базы клиентов/товаров/журнала, сортировка каталога по цене.
export const KIT_DB_JS_MARK = '/* mk-db v1 */';
export const KIT_DB_JS = String.raw`/* mk-db v1 */
(function () {
  var W = window;
  if (W.__mkDb) { try { W.__mkDb.scan(); } catch (e) {} return; }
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
  function txt(el) { return el ? String(el.textContent || '') : ''; }
  function norm(s) { return String(s || '').toLowerCase().replace(/ё/g, 'е'); }
  function plural(n, one, few, many) {
    var a = Math.abs(n) % 100, b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b > 1 && b < 5) return few;
    if (b === 1) return one;
    return many;
  }
  function numOf(s) {
    var m = /-?\d[\d\s\u00A0.,]*/.exec(String(s || '').replace(/[−–]/g, '-'));
    if (!m) return NaN;
    var n = parseFloat(m[0].replace(/[\s\u00A0]/g, '').replace(/,/g, '.'));
    return isFinite(n) ? n : NaN;
  }
  var ICON_EDIT = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
  var ICON_DEL = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/></svg>';

  // Хранилище: localStorage; в песочнице превью (нет своего origin) — память до перезагрузки.
  var mem = {};
  var canStore = false;
  try { W.localStorage.setItem('__mkdb', '1'); W.localStorage.removeItem('__mkdb'); canStore = true; } catch (e) { canStore = false; }
  function load(key) {
    if (!key) return null;
    try {
      var raw = canStore ? W.localStorage.getItem('mk-db:' + key) : mem[key];
      if (!raw) return null;
      var o = JSON.parse(raw);
      return o && typeof o === 'object' ? o : null;
    } catch (e) { return null; }
  }
  function save(key, data) {
    if (!key) return false;
    try {
      var raw = JSON.stringify(data);
      if (canStore) W.localStorage.setItem('mk-db:' + key, raw); else mem[key] = raw;
      return true;
    } catch (e) { return false; }
  }
  function drop(key) {
    if (!key) return;
    try { if (canStore) W.localStorage.removeItem('mk-db:' + key); else delete mem[key]; } catch (e) {}
  }

  // ---------- таблица базы: поиск, сортировка, добавление, правка, удаление, сброс ----------
  function initTable(box) {
    if (box.getAttribute('data-db-ready')) return;
    box.setAttribute('data-db-ready', '1');
    var key = box.getAttribute('data-db-key') || '';
    var tbody = box.querySelector('tbody');
    var form = box.querySelector('.mk-db-form');
    var countEl = box.querySelector('.mk-db-count');
    var emptyEl = box.querySelector('.mk-db-empty');
    var search = box.querySelector('.mk-db-search input');
    var storeEl = box.querySelector('[data-db-store]');
    var cols = [];
    var heads = [];
    each('th.mk-db-th', box, function (th) { heads.push(th); cols.push(String(th.getAttribute('data-db-col') || txt(th)).trim()); });
    var ncol = cols.length;
    var seed = [];
    if (tbody) each('tr[data-db-seed]', tbody, function (tr) {
      var cells = [];
      each('td.mk-db-td', tr, function (td) { cells.push(txt(td).trim()); });
      seed.push(cells);
    });
    function cloneRows(rows) {
      var out = [];
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i] || [];
        var row = [];
        for (var c = 0; c < ncol; c++) row.push(r[c] == null ? '' : String(r[c]));
        out.push(row);
      }
      return out;
    }
    var model = { rows: cloneRows(seed), cols: cols.slice() };
    var stored = load(key);
    if (stored && stored.rows && stored.cols && stored.cols.join('\u0001') === cols.join('\u0001')) {
      model.rows = cloneRows(stored.rows);
    }
    var sortCol = -1, sortDir = 1, query = '', editIdx = -1;

    function status(msg, warn) {
      if (!storeEl) return;
      storeEl.textContent = msg || '';
      if (warn) add(storeEl, 'is-warn'); else del(storeEl, 'is-warn');
      if (msg) storeEl.removeAttribute('hidden'); else storeEl.setAttribute('hidden', '');
    }

    function render() {
      var q = norm(query);
      var vis = [];
      for (var i = 0; i < model.rows.length; i++) {
        if (!q || norm(model.rows[i].join(' ')).indexOf(q) >= 0) vis.push(i);
      }
      if (sortCol >= 0) {
        var sc = sortCol, sd = sortDir;
        vis.sort(function (a, b) {
          var va = model.rows[a][sc] || '', vb = model.rows[b][sc] || '';
          var na = numOf(va), nb = numOf(vb);
          var r;
          if (!isNaN(na) && !isNaN(nb)) r = na - nb;
          else r = String(va).localeCompare(String(vb), 'ru', { numeric: true });
          return r * sd;
        });
      }
      for (var h = 0; h < heads.length; h++) {
        del(heads[h], 'is-asc'); del(heads[h], 'is-desc');
        if (h === sortCol) add(heads[h], sortDir > 0 ? 'is-asc' : 'is-desc');
      }
      if (tbody) {
        var frag = doc.createDocumentFragment();
        for (var k = 0; k < vis.length; k++) {
          var idx = vis[k];
          var tr = doc.createElement('tr');
          tr.setAttribute('data-db-row', String(idx));
          for (var c = 0; c < ncol; c++) {
            var td = doc.createElement('td');
            td.className = 'mk-db-td';
            td.textContent = model.rows[idx][c] == null ? '' : String(model.rows[idx][c]);
            tr.appendChild(td);
          }
          var act = doc.createElement('td');
          act.className = 'mk-db-act';
          var eb = doc.createElement('button');
          eb.type = 'button'; eb.className = 'mk-db-ico'; eb.title = 'Изменить'; eb.setAttribute('aria-label', 'Изменить запись');
          eb.setAttribute('data-db-edit', String(idx));
          eb.innerHTML = ICON_EDIT;
          var xb = doc.createElement('button');
          xb.type = 'button'; xb.className = 'mk-db-ico mk-db-ico-del'; xb.title = 'Удалить'; xb.setAttribute('aria-label', 'Удалить запись');
          xb.setAttribute('data-db-del', String(idx));
          xb.innerHTML = ICON_DEL;
          act.appendChild(eb); act.appendChild(xb);
          tr.appendChild(act);
          frag.appendChild(tr);
        }
        tbody.innerHTML = '';
        tbody.appendChild(frag);
      }
      if (emptyEl) { if (vis.length) emptyEl.setAttribute('hidden', ''); else emptyEl.removeAttribute('hidden'); }
      if (countEl) {
        var all = model.rows.length;
        countEl.textContent = vis.length === all ? all + ' ' + plural(all, 'запись', 'записи', 'записей') : vis.length + ' из ' + all + ' записей';
      }
    }

    function openForm(idx) {
      if (!form) return;
      editIdx = idx;
      each('[data-db-field]', form, function (inp) {
        var c = Number(inp.getAttribute('data-db-field') || '0');
        inp.value = idx >= 0 && model.rows[idx] ? String(model.rows[idx][c] == null ? '' : model.rows[idx][c]) : '';
      });
      form.removeAttribute('hidden');
      var first = form.querySelector('[data-db-field]');
      if (first) { try { first.focus(); } catch (e) {} }
      try { form.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) {}
    }
    function closeForm() {
      if (form) form.setAttribute('hidden', '');
      editIdx = -1;
    }
    function persist() {
      var okSave = save(key, { cols: cols, rows: model.rows });
      if (okSave) status(canStore ? 'Сохранено в браузере' : 'Превью: правки живут до перезагрузки', !canStore);
      else status('Не удалось сохранить', true);
    }

    function commitForm(e) {
      if (e && e.preventDefault) e.preventDefault();
      if (!form) return;
      var vals = [];
      var any = false;
      each('[data-db-field]', form, function (inp) {
        var c = Number(inp.getAttribute('data-db-field') || '0');
        var v = String(inp.value || '').trim();
        if (v) any = true;
        vals[c] = v;
      });
      if (!any) {
        var f0 = form.querySelector('[data-db-field]');
        if (f0) { try { f0.focus(); } catch (er) {} }
        return;
      }
      var row = [];
      for (var i = 0; i < ncol; i++) row.push(vals[i] == null ? '' : vals[i]);
      if (editIdx >= 0 && editIdx < model.rows.length) model.rows[editIdx] = row;
      else model.rows.push(row);
      persist();
      closeForm();
      render();
    }

    if (form) {
      form.addEventListener('submit', function (e) { commitForm(e); });
      // в песочнице превью (sandbox без allow-forms) submit-событие не приходит — ловим клик по кнопке
      var saveBtn = form.querySelector('[data-db-save]');
      if (saveBtn) saveBtn.addEventListener('click', function (e) { commitForm(e); });
      each('[data-db-cancel]', form, function (b) { b.addEventListener('click', function () { closeForm(); }); });
    }

    if (tbody) tbody.addEventListener('click', function (e) {
      var el = e.target;
      while (el && el !== tbody && !(el.getAttribute && (el.getAttribute('data-db-edit') !== null || el.getAttribute('data-db-del') !== null))) el = el.parentNode;
      if (!el || el === tbody) return;
      var ed = el.getAttribute('data-db-edit');
      var dl = el.getAttribute('data-db-del');
      if (ed !== null) {
        openForm(Number(ed));
      } else if (dl !== null) {
        var idx = Number(dl);
        if (idx < 0 || idx >= model.rows.length) return;
        model.rows.splice(idx, 1);
        if (editIdx === idx) closeForm();
        else if (editIdx > idx) editIdx -= 1;
        persist();
        render();
      }
    });

    each('th.mk-db-th button', box, function (b) {
      b.addEventListener('click', function () {
        var i0 = Number(b.getAttribute('data-db-sort') || '0');
        if (sortCol === i0) sortDir = -sortDir; else { sortCol = i0; sortDir = 1; }
        render();
      });
    });

    if (search) search.addEventListener('input', function () { query = String(search.value || ''); render(); });
    var addBtn = box.querySelector('[data-db-add]');
    if (addBtn) addBtn.addEventListener('click', function () { openForm(-1); });
    var resetBtn = box.querySelector('[data-db-reset]');
    var resetLabel = resetBtn ? txt(resetBtn) : '';
    if (resetBtn) resetBtn.addEventListener('click', function () {
      if (resetBtn.getAttribute('data-db-armed') === '1') {
        resetBtn.removeAttribute('data-db-armed'); del(resetBtn, 'is-arm'); resetBtn.textContent = resetLabel;
        model.rows = cloneRows(seed);
        drop(key);
        closeForm(); sortCol = -1; sortDir = 1; query = '';
        if (search) search.value = '';
        render();
        status(canStore ? 'База сброшена к исходным записям' : 'Превью: база сброшена к исходным', false);
      } else {
        resetBtn.setAttribute('data-db-armed', '1'); add(resetBtn, 'is-arm'); resetBtn.textContent = 'Точно сбросить?';
        W.setTimeout(function () {
          if (resetBtn.getAttribute('data-db-armed') === '1') {
            resetBtn.removeAttribute('data-db-armed'); del(resetBtn, 'is-arm'); resetBtn.textContent = resetLabel;
          }
        }, 4000);
      }
    });

    render();
  }

  // ---------- карточки, каталог, журнал: поиск, фильтр по чипсам, сортировка каталога ----------
  function initFilter(box, kind) {
    if (box.getAttribute('data-db-ready')) return;
    box.setAttribute('data-db-ready', '1');
    var items = [], chips = [];
    var countEl = box.querySelector('.mk-db-count');
    var emptyEl = box.querySelector('.mk-db-empty');
    var search = box.querySelector('.mk-db-search input');
    var itemSel = kind === 'catalog' ? '.mk-db-good' : kind === 'log' ? '.mk-db-loglist li' : '.mk-db-contact';
    each(itemSel, box, function (el) { items.push(el); });
    each('.mk-db-chip', box, function (c) { chips.push(c); });
    var active = '*', query = '';
    var unit = kind === 'catalog' ? ['товар', 'товара', 'товаров'] : kind === 'log' ? ['запись', 'записи', 'записей'] : ['контакт', 'контакта', 'контактов'];
    function apply() {
      var q = norm(query), shown = 0;
      for (var i = 0; i < items.length; i++) {
        var el = items[i];
        var okf = active === '*' || (el.getAttribute('data-db-f') || '') === active;
        var oks = !q || norm(el.textContent || '').indexOf(q) >= 0;
        if (okf && oks) { del(el, 'is-hide'); shown++; } else add(el, 'is-hide');
      }
      if (emptyEl) { if (shown) emptyEl.setAttribute('hidden', ''); else emptyEl.removeAttribute('hidden'); }
      if (countEl) countEl.textContent = shown === items.length ? items.length + ' ' + plural(items.length, unit[0], unit[1], unit[2]) : shown + ' из ' + items.length;
    }
    for (var c = 0; c < chips.length; c++) {
      (function (ch) {
        ch.addEventListener('click', function () {
          active = ch.getAttribute('data-db-f') || '*';
          for (var j = 0; j < chips.length; j++) { if (chips[j] === ch) add(chips[j], 'is-on'); else del(chips[j], 'is-on'); }
          apply();
        });
      })(chips[c]);
    }
    if (search) search.addEventListener('input', function () { query = String(search.value || ''); apply(); });
    if (kind === 'catalog') {
      var sbtn = box.querySelector('[data-db-sortprice]');
      var grid = box.querySelector('.mk-db-grid');
      var dir = 0;
      if (sbtn && grid) sbtn.addEventListener('click', function () {
        dir = dir === 0 ? 1 : -dir;
        items.sort(function (a, b) {
          var pa = parseFloat(a.getAttribute('data-db-price') || '0') || 0;
          var pb = parseFloat(b.getAttribute('data-db-price') || '0') || 0;
          return (pa - pb) * dir;
        });
        for (var i = 0; i < items.length; i++) grid.appendChild(items[i]);
        sbtn.textContent = dir > 0 ? 'Цена: по возрастанию' : 'Цена: по убыванию';
      });
    }
  }

  function scan() {
    each('.mk-db-table', doc, initTable);
    each('.mk-db-contacts', doc, function (b) { initFilter(b, 'contacts'); });
    each('.mk-db-catalog', doc, function (b) { initFilter(b, 'catalog'); });
    each('.mk-db-log', doc, function (b) { initFilter(b, 'log'); });
  }
  W.__mkDb = { scan: scan, version: '1' };
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', scan);
  else scan();
})();`;
