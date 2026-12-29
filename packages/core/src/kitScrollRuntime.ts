// Рантайм эффектов прокрутки (mk-scroll): появление блоков, полоса прогресса,
// параллакс-фон, бегущая строка и липкие секции (липкость — чистый CSS).
export const KIT_SCROLL_JS_MARK = '/* mk-scroll v1 */';
export const KIT_SCROLL_JS = String.raw`/* mk-scroll v1 */
(function () {
  var W = window;
  if (W.__mkScroll) { try { W.__mkScroll.scan(); } catch (e) {} return; }
  var doc = document;
  var reduce = false;
  try { reduce = !!(W.matchMedia && W.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) {}
  var ticking = false;
  function each(sel, root, fn) {
    var list = (root || doc).querySelectorAll(sel);
    for (var i = 0; i < list.length; i++) fn(list[i], i);
  }
  function onReady(el, fn) {
    if (el.getAttribute('data-mk-ready')) return;
    el.setAttribute('data-mk-ready', '1');
    fn();
  }

  // ---------- появление блоков (mk-rv): IntersectionObserver добавляет is-in ----------
  function initReveal(el) {
    onReady(el, function () {
      if (reduce || typeof W.IntersectionObserver !== 'function') { el.classList.add('is-in'); return; }
      var io = new W.IntersectionObserver(function (ents) {
        for (var i = 0; i < ents.length; i++) {
          if (ents[i].isIntersecting) {
            var t = ents[i].target;
            var d = parseInt(t.getAttribute('data-mk-rv-delay') || '0', 10) || 0;
            if (d > 0) t.style.transitionDelay = d + 'ms';
            t.classList.add('is-in');
            io.unobserve(t);
          }
        }
      }, { threshold: 0.12, rootMargin: '0px 0px -8% 0px' });
      io.observe(el);
      // если блок уже виден при загрузке — показываем сразу
      try {
        var r = el.getBoundingClientRect();
        if (r.top < (W.innerHeight || 800) && r.bottom > 0) el.classList.add('is-in');
      } catch (e) {}
    });
  }

  // ---------- прогресс прокрутки (mk-sp) ----------
  function scanProgress() {
    each('.mk-sp[data-mk-sp]', doc, function (el) {
      if (!el.getAttribute('data-mk-sp-span')) el.setAttribute('data-mk-sp-span', '1');
    });
  }
  function paintProgress() {
    var bars = doc.querySelectorAll('.mk-sp[data-mk-sp]');
    if (!bars.length) return;
    var root = doc.documentElement;
    var scroller = doc.scrollingElement || root;
    var top = W.scrollY || scroller.scrollTop || 0;
    var max = Math.max(1, (scroller.scrollHeight || root.scrollHeight) - (W.innerHeight || root.clientHeight));
    var p = Math.max(0, Math.min(1, top / max));
    for (var i = 0; i < bars.length; i++) {
      var fill = bars[i].querySelector('.mk-sp-fill');
      var num = bars[i].querySelector('.mk-sp-num');
      if (fill) fill.style.width = (p * 100).toFixed(1) + '%';
      if (num) num.textContent = Math.round(p * 100) + '%';
    }
  }

  // ---------- параллакс-фон (data-mk-par="0.35") ----------
  function paintParallax() {
    each('[data-mk-par]', doc, function (el) {
      if (reduce) return;
      var bg = el.querySelector('.mk-par-bg');
      if (!bg) return;
      var k = parseFloat(el.getAttribute('data-mk-par') || '0.35');
      if (!isFinite(k)) k = 0.35;
      k = Math.max(0, Math.min(1, k));
      var r = el.getBoundingClientRect();
      var vh = W.innerHeight || 800;
      if (r.bottom < -200 || r.top > vh + 200) return;
      var mid = r.top + r.height / 2 - vh / 2;
      var h = (r.height * 0.16);
      var y = Math.max(-h, Math.min(h, -mid * k * 0.5));
      bg.style.transform = 'translate3d(0,' + y.toFixed(1) + 'px,0)';
    });
  }

  function onScroll() {
    if (ticking) return;
    ticking = true;
    var run = function () { ticking = false; paintProgress(); paintParallax(); };
    try { W.requestAnimationFrame(run); } catch (e) { run(); }
  }

  // ---------- бегущая строка: анимация только в зоне видимости ----------
  function initMarquee(el) {
    onReady(el, function () {
      if (reduce) { el.setAttribute('data-mk-marq-play', '0'); return; }
      if (typeof W.IntersectionObserver !== 'function') return;
      var io = new W.IntersectionObserver(function (ents) {
        for (var i = 0; i < ents.length; i++) {
          var vis = ents[i].isIntersecting;
          el.setAttribute('data-mk-marq-play', vis ? '1' : '0');
        }
      }, { threshold: 0.05 });
      io.observe(el);
    });
  }

  var bound = false;
  function bind() {
    if (bound) return;
    bound = true;
    W.addEventListener('scroll', onScroll, { passive: true });
    W.addEventListener('resize', onScroll);
  }

  function scan() {
    try { doc.documentElement.classList.add('mk-rv-ready'); } catch (e) {}
    each('.mk-rv', doc, initReveal);
    each('.mk-sp', doc, function (el) { if (el.getAttribute('data-mk-sp')) scanProgress(); });
    each('.mk-marquee', doc, initMarquee);
    bind();
    paintProgress();
    paintParallax();
  }
  W.__mkScroll = { scan: scan, paint: onScroll, version: '1' };
  scan();
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', scan);
})();`;
