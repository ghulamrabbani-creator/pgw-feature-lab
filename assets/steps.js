/* Simulator pages: heads that open one at a time. Use with assets/steps.css. */
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var heads = [].slice.call(document.querySelectorAll('.hd'));
  var group = function (h) { return h.closest('.zone').dataset.g; };
  function open(h, on) {
    heads.forEach(function (x) {
      if (group(x) !== group(h)) return;
      var o = x === h && on;
      x.setAttribute('aria-expanded', o); $(x.getAttribute('aria-controls')).hidden = !o;
    });
  }
  heads.forEach(function (h) { h.addEventListener('click', function () { open(h, h.getAttribute('aria-expanded') !== 'true'); }); });
  // A link to a section (search, documents) opens its head
  function fromHash() {
    var id = decodeURIComponent(location.hash.slice(1)), el = id && id.indexOf('=') < 0 && $(id), it = el && el.closest('.item'), h = it && it.querySelector('.hd');
    if (h && !h.disabled) { open(h, true); el.scrollIntoView(); }
  }
  addEventListener('hashchange', function () { setTimeout(fromHash); });
  addEventListener('load', fromHash);
  window.Steps = {
    heads: heads, open: open,
    closeAll: function () { heads.forEach(function (h) { open(h, false); }); },
    put: function (k, text, changed) { $('v-' + k).textContent = text; if (changed !== undefined) $('h-' + k).classList.toggle('ch', changed); }
  };
})();
