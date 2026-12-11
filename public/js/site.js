// Small enhancements for the public pages. Everything still reads fine
// without JavaScript.

document.documentElement.classList.add('js');

(function () {
  // Phones: the side navigation is a top bar; the menu button opens it.
  var navEl = document.getElementById('site-nav');
  var menuBtn = navEl && navEl.querySelector('.menu-btn');
  if (menuBtn) {
    menuBtn.addEventListener('click', function () {
      var open = navEl.classList.toggle('open');
      menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && navEl.classList.contains('open')) {
        navEl.classList.remove('open');
        menuBtn.setAttribute('aria-expanded', 'false');
        menuBtn.focus();
      }
    });
  }

  // Copy a page's link
  document.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-copy]');
    if (!btn) return;
    var text = btn.getAttribute('data-copy');
    var done = function () {
      btn.setAttribute('data-copied', '');
      setTimeout(function () { btn.removeAttribute('data-copied'); }, 1800);
    };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(done, function () { window.prompt('Copy this link:', text); });
    } else {
      window.prompt('Copy this link:', text);
    }
  });

  // YouTube: nothing loads from Google until the visitor clicks play
  document.addEventListener('click', function (e) {
    var btn = e.target.closest('.yt-load');
    if (!btn) return;
    var fig = btn.closest('[data-yt]');
    var id = fig.getAttribute('data-yt');
    if (!/^[A-Za-z0-9_-]{6,20}$/.test(id)) return;
    var start = parseInt(fig.getAttribute('data-start') || '0', 10);
    var iframe = document.createElement('iframe');
    iframe.src = 'https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1&rel=0' + (start > 0 ? '&start=' + start : '');
    iframe.title = 'YouTube video';
    iframe.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    iframe.allowFullscreen = true;
    btn.replaceWith(iframe);
  });

  // Mods index: search within the list shown
  var form = document.querySelector('[data-filters]');
  if (form) {
    var cards = Array.prototype.slice.call(document.querySelectorAll('.cards .card'));
    var none = document.querySelector('[data-no-results]');
    var apply = function () {
      var words = (form.q.value || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
      var shown = 0;
      cards.forEach(function (c) {
        var hay = c.getAttribute('data-search');
        var ok = words.every(function (w) { return hay.indexOf(w) !== -1; });
        c.hidden = !ok;
        if (ok) shown++;
      });
      if (none) none.hidden = shown !== 0;
    };
    form.addEventListener('input', apply);
    form.addEventListener('submit', function (e) { e.preventDefault(); });
    apply();
  }
})();
