// Рантайм компонентов «Видео» кита (mk-video): карточки с лайтбоксом и
// воспроизведение видео в зоне видимости для видео-хиро.
export const KIT_VIDEO_JS_MARK = '/* mk-video v1 */';
export const KIT_VIDEO_JS = String.raw`/* mk-video v1 */
(function () {
  var W = window;
  if (W.__mkVideo) { try { W.__mkVideo.scan(); } catch (e) {} return; }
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
  function playSafe(v) { try { var p = v.play && v.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {} }

  // ---------- сетка видео-карточек: клик открывает плеер поверх блока ----------
  function initCards(box) {
    if (box.getAttribute('data-mk-ready')) return;
    box.setAttribute('data-mk-ready', '1');
    var cards = Array.prototype.slice.call(box.querySelectorAll('.mk-vcard'));
    var light = box.querySelector('.mk-vlight');
    var vid = light ? light.querySelector('video') : null;
    var name = light ? light.querySelector('.mk-vlight-name') : null;
    var closeBtn = light ? light.querySelector('.mk-vlight-close') : null;
    if (!cards.length || !light || !vid) return;
    var cur = -1;
    var lastFocus = null;
    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
    }
    function open(i) {
      var card = cards[i];
      if (!card) return;
      cur = i;
      var src = card.getAttribute('data-mk-vsrc') || '';
      if (!src) return;
      lastFocus = doc.activeElement;
      vid.setAttribute('poster', card.getAttribute('data-mk-vposter') || '');
      vid.setAttribute('src', src);
      if (name) name.textContent = card.getAttribute('data-mk-vname') || '';
      light.removeAttribute('hidden');
      toggle(light, 'is-open', true);
      doc.addEventListener('keydown', onKey);
      playSafe(vid);
      visibleFocus(closeBtn);
    }
    function close() {
      try { vid.pause(); } catch (e) {}
      vid.removeAttribute('src');
      try { if (vid.load) vid.load(); } catch (e) {}
      light.setAttribute('hidden', '');
      toggle(light, 'is-open', false);
      doc.removeEventListener('keydown', onKey);
      cur = -1;
      visibleFocus(lastFocus);
    }
    cards.forEach(function (card, i) {
      card.addEventListener('click', function () { open(i); });
    });
    if (closeBtn) closeBtn.addEventListener('click', close);
    light.addEventListener('click', function (e) { if (e.target === light) close(); });
  }

  // ---------- видео-хиро: играет только в зоне видимости ----------
  function initHero(box) {
    if (box.getAttribute('data-mk-vready')) return;
    box.setAttribute('data-mk-vready', '1');
    var v = box.querySelector('.mk-vhero-vid');
    if (!v) return;
    if (typeof W.IntersectionObserver !== 'function') { playSafe(v); return; }
    try {
      var io = new W.IntersectionObserver(function (ents) {
        for (var i = 0; i < ents.length; i++) {
          if (ents[i].isIntersecting) playSafe(v);
          else { try { v.pause(); } catch (e) {} }
        }
      }, { threshold: 0.15 });
      io.observe(box);
    } catch (e) { playSafe(v); }
  }

  function scan() {
    each('[data-mk-vcards]', doc, initCards);
    each('[data-mk-video="hero"]', doc, initHero);
  }
  W.__mkVideo = { scan: scan, version: '1' };
  scan();
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', scan);
})();`;
