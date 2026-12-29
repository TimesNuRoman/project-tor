// Рантайм модулей «3D и AR» кита (mk-xr): просмотр моделей (model-viewer),
// CSS-3D куб, 3D-карусель, AR-примерка в интерьере и проверка поддержки AR.
export const KIT_XR_JS_MARK = '/* mk-xr v1 */';
export const KIT_XR_JS = String.raw`/* mk-xr v1 */
(function () {
  var W = window;
  if (W.__mkXr) { try { W.__mkXr.scan(); } catch (e) {} return; }
  var doc = document;
  var reduce = false;
  try { reduce = !!(W.matchMedia && W.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) {}
  function each(sel, root, fn) {
    var list = (root || doc).querySelectorAll(sel);
    for (var i = 0; i < list.length; i++) fn(list[i], i);
  }
  function toggle(el, cls, on) {
    if (!el || !el.classList) return;
    if (on) el.classList.add(cls); else el.classList.remove(cls);
  }
  function onReady(el, fn) {
    if (el.getAttribute('data-mk-ready')) return;
    el.setAttribute('data-mk-ready', '1');
    fn();
  }
  function markReady(el, fn) {
    if (el.getAttribute('data-mk-ready')) return;
    el.setAttribute('data-mk-ready', '1');
    return fn();
  }

  // ---------- model-viewer: подключаем библиотеку один раз ----------
  var MV_SRC = 'https://cdn.jsdelivr.net/npm/@google/model-viewer@3.5.0/dist/model-viewer.min.js';
  function ensureModelViewer() {
    if (W.customElements && W.customElements.get('model-viewer')) return;
    if (doc.querySelector('script[data-mk-mv]')) return;
    try {
      var s = doc.createElement('script');
      s.type = 'module';
      s.src = MV_SRC;
      s.setAttribute('data-mk-mv', '1');
      doc.head.appendChild(s);
    } catch (e) {}
  }
  function initViewer(box) {
    onReady(box, function () {
      var mv = box.querySelector('model-viewer');
      if (!mv) return;
      ensureModelViewer();
      function loaded() { toggle(box, 'is-loaded', true); }
      if (mv.load) { mv.addEventListener('load', loaded); }
      mv.addEventListener('error', function () { toggle(box, 'is-loaded', false); });
      // если библиотека уже была подключена и модель успела загрузиться
      if (mv.loaded) loaded();
    });
  }

  // ---------- CSS-3D куб: перетаскивание и автоповорот ----------
  function initCube(box) {
    onReady(box, function () {
      var stage = box.querySelector('.mk-xrc-stage');
      var cube = box.querySelector('.mk-xrc-cube');
      if (!stage || !cube) return;
      var rx = -18, ry = -28, auto = 1, drag = false, lx = 0, ly = 0, vx = 0, raf = 0, idle = 0;
      var btnAuto = box.querySelector('[data-mk-xrc-auto]');
      var btnReset = box.querySelector('[data-mk-xrc-reset]');
      if (box.getAttribute('data-mk-auto') === '0' || reduce) auto = 0;
      function paint() { cube.style.transform = 'rotateX(' + rx.toFixed(2) + 'deg) rotateY(' + ry.toFixed(2) + 'deg)'; }
      function tick() {
        raf = 0;
        if (drag) return;
        if (auto) { ry += 0.35; idle++; }
        else if (Math.abs(vx) > 0.05) { ry += vx; vx *= 0.94; }
        paint();
        if (auto || Math.abs(vx) > 0.05) start();
      }
      function start() { if (!raf) { try { raf = W.requestAnimationFrame(tick); } catch (e) { paint(); } } }
      function down(e) {
        drag = true; lx = e.clientX; ly = e.clientY; vx = 0;
        toggle(stage, 'is-drag', true);
        try { if (stage.setPointerCapture) stage.setPointerCapture(e.pointerId); } catch (er) {}
      }
      function move(e) {
        if (!drag) return;
        var dx = e.clientX - lx, dy = e.clientY - ly;
        lx = e.clientX; ly = e.clientY;
        ry += dx * 0.42; vx = dx * 0.42;
        rx = Math.max(-82, Math.min(82, rx - dy * 0.36));
        paint();
      }
      function up(e) {
        if (!drag) return;
        drag = false;
        toggle(stage, 'is-drag', false);
        try { if (stage.releasePointerCapture) stage.releasePointerCapture(e.pointerId); } catch (er) {}
        start();
      }
      stage.addEventListener('pointerdown', down);
      stage.addEventListener('pointermove', move);
      stage.addEventListener('pointerup', up);
      stage.addEventListener('pointercancel', up);
      stage.addEventListener('dblclick', function () { rx = -18; ry = -28; vx = 0; paint(); });
      if (btnAuto) {
        function paintAuto() { btnAuto.setAttribute('aria-pressed', auto ? 'true' : 'false'); btnAuto.textContent = auto ? 'Пауза' : 'Вращать'; }
        paintAuto();
        btnAuto.addEventListener('click', function () { auto = auto ? 0 : 1; if (auto) start(); paintAuto(); });
      }
      if (btnReset) btnReset.addEventListener('click', function () { rx = -18; ry = -28; vx = 0; paint(); });
      paint();
      if (auto) start();
    });
  }

  // ---------- 3D-карусель: кольцо из карточек ----------
  function initCarousel(box) {
    onReady(box, function () {
      var stage = box.querySelector('.mk-c3d-stage');
      var ring = box.querySelector('.mk-c3d-ring');
      if (!stage || !ring) return;
      var cards = Array.prototype.slice.call(ring.querySelectorAll('.mk-c3d-card'));
      var n = cards.length;
      if (!n) return;
      var rot = 0, auto = 1, drag = false, lx = 0, raf = 0, vx = 0;
      if (box.getAttribute('data-mk-auto') === '0' || reduce) auto = 0;
      function layout() {
        var step = 360 / n;
        var w = ring.offsetWidth || 180;
        var radius = Math.round(w / 2 / Math.tan(Math.PI / n));
        for (var i = 0; i < n; i++) {
          cards[i].style.transform = 'rotateY(' + (i * step).toFixed(2) + 'deg) translateZ(' + radius + 'px)';
        }
        paint();
      }
      function paint() { ring.style.transform = 'translateZ(' + (-(ring.offsetWidth || 180) / 2) + 'px) rotateY(' + rot.toFixed(2) + 'deg)'; }
      function tick() {
        raf = 0;
        if (drag) return;
        if (auto) rot += 0.25;
        else if (Math.abs(vx) > 0.04) { rot += vx; vx *= 0.94; }
        paint();
        if (auto || Math.abs(vx) > 0.04) start();
      }
      function start() { if (!raf) { try { raf = W.requestAnimationFrame(tick); } catch (e) { paint(); } } }
      function down(e) { drag = true; lx = e.clientX; vx = 0; try { if (stage.setPointerCapture) stage.setPointerCapture(e.pointerId); } catch (er) {} }
      function move(e) {
        if (!drag) return;
        var dx = e.clientX - lx; lx = e.clientX;
        rot += dx * 0.35; vx = dx * 0.35;
        paint();
      }
      function up(e) { if (!drag) return; drag = false; try { if (stage.releasePointerCapture) stage.releasePointerCapture(e.pointerId); } catch (er) {} start(); }
      stage.addEventListener('pointerdown', down);
      stage.addEventListener('pointermove', move);
      stage.addEventListener('pointerup', up);
      stage.addEventListener('pointercancel', up);
      each('[data-mk-c3d-dir]', box, function (b) {
        b.addEventListener('click', function () {
          var d = parseFloat(b.getAttribute('data-mk-c3d-dir') || '1') || 1;
          rot += d * (360 / n); paint();
        });
      });
      var bAuto = box.querySelector('[data-mk-c3d-auto]');
      if (bAuto) {
        function paintAuto() { bAuto.setAttribute('aria-pressed', auto ? 'true' : 'false'); bAuto.textContent = auto ? 'Пауза' : 'Вращать'; }
        paintAuto();
        bAuto.addEventListener('click', function () { auto = auto ? 0 : 1; if (auto) start(); paintAuto(); });
      }
      layout();
      if (auto) start();
      if (W.addEventListener) W.addEventListener('resize', layout);
    });
  }

  // ---------- AR-примерка: предмет двигается по фото комнаты ----------
  function initArRoom(box) {
    onReady(box, function () {
      var stage = box.querySelector('.mk-arroom-stage');
      var obj = box.querySelector('.mk-arroom-obj');
      if (!stage || !obj) return;
      var x = 50, y = 64, w = parseFloat(obj.getAttribute('data-mk-w') || '28') || 28;
      var minW = 10, maxW = 62;
      function paint() {
        obj.style.left = x.toFixed(2) + '%';
        obj.style.top = y.toFixed(2) + '%';
        obj.style.width = w.toFixed(2) + '%';
      }
      var drag = false, dx = 0, dy = 0;
      function down(e) {
        drag = true;
        var r = stage.getBoundingClientRect();
        var or = obj.getBoundingClientRect();
        dx = e.clientX - (or.left + or.width / 2);
        dy = e.clientY - (or.top + or.height);
        try { if (obj.setPointerCapture) obj.setPointerCapture(e.pointerId); } catch (er) {}
        e.preventDefault();
      }
      function move(e) {
        if (!drag) return;
        var r = stage.getBoundingClientRect();
        if (!r.width || !r.height) return;
        x = Math.max(4, Math.min(96, ((e.clientX - dx - r.left) / r.width) * 100));
        y = Math.max(6, Math.min(98, ((e.clientY - dy - r.top) / r.height) * 100));
        paint();
      }
      function up(e) {
        if (!drag) return;
        drag = false;
        try { if (obj.releasePointerCapture) obj.releasePointerCapture(e.pointerId); } catch (er) {}
      }
      obj.addEventListener('pointerdown', down);
      obj.addEventListener('pointermove', move);
      obj.addEventListener('pointerup', up);
      obj.addEventListener('pointercancel', up);
      each('[data-mk-arroom-size]', box, function (b) {
        b.addEventListener('click', function () {
          var s = b.getAttribute('data-mk-arroom-size');
          if (s === '+') w = Math.min(maxW, w + 4);
          else if (s === '-') w = Math.max(minW, w - 4);
          else { x = 50; y = 64; w = 28; }
          paint();
        });
      });
      paint();
    });
  }

  // ---------- AR-витрина: проверяем, умеет ли устройство открывать AR ----------
  function initArStage(box) {
    onReady(box, function () {
      var mv = box.querySelector('model-viewer');
      if (mv) { ensureModelViewer(); }
      var st = box.querySelector('.mk-ars-status');
      if (!st) return;
      var okText = st.getAttribute('data-ok') || 'AR поддерживается: нажмите кнопку — модель встанет в комнате.';
      var noText = st.getAttribute('data-no') || 'Откройте страницу на телефоне: AR запустится в AR-браузере (Android) или через Quick Look (iPhone).';
      function set(ok) {
        st.textContent = ok ? okText : noText;
        toggle(st, 'is-ok', ok);
        toggle(st, 'is-no', !ok);
      }
      var xr = W.navigator && W.navigator.xr;
      if (xr && xr.isSessionSupported) {
        try {
          xr.isSessionSupported('immersive-ar').then(function (yes) { set(!!yes); }, function () { set(false); });
        } catch (e) { set(false); }
        return;
      }
      var ios = false;
      try {
        var a = doc.createElement('a');
        ios = !!(a.relList && a.relList.supports && a.relList.supports('ar'));
      } catch (e) {}
      set(ios);
    });
  }

  function scan() {
    each('[data-mk-xr-viewer]', doc, initViewer);
    each('[data-mk-xr-cube]', doc, initCube);
    each('[data-mk-xr-carousel]', doc, initCarousel);
    each('[data-mk-xr-arroom]', doc, initArRoom);
    each('[data-mk-xr-arstage]', doc, initArStage);
  }
  W.__mkXr = { scan: scan, version: '1' };
  scan();
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', scan);
})();`;
