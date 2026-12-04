/* studioCALX demo motion layer: scroll reveal + hero crossfade/parallax.
   Design samples only. Respects prefers-reduced-motion. Fails open:
   if anything goes wrong, all content is revealed by the safety timer. */
(function () {
  'use strict';
  try {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    var style = document.createElement('style');
    style.textContent =
      'html{scroll-behavior:smooth}' +
      '.dm-reveal{opacity:0;transform:translateY(26px);transition:opacity .85s ease,transform .85s cubic-bezier(.22,.61,.36,1)}' +
      '.dm-reveal.dm-in{opacity:1;transform:none}' +
      '.dm-hero{transition:opacity .9s ease}';
    document.head.appendChild(style);

    /* ---- scroll reveal ---- */
    var candidates = document.querySelectorAll(
      'main section, main article, main figure, section, article, figure, ' +
      '[class*="card"], [class*="Card"]'
    );
    var targets = [];
    var seen = new Set();
    candidates.forEach(function (el) {
      if (seen.has(el)) return;
      // skip tiny inline elements and anything inside the header/nav
      if (el.closest('header, nav')) return;
      var r = el.getBoundingClientRect();
      if (r.height < 24) return;
      seen.add(el);
      targets.push(el);
    });
    targets = targets.slice(0, 120);
    targets.forEach(function (el, i) {
      el.classList.add('dm-reveal');
      el.style.transitionDelay = (i % 4) * 70 + 'ms';
    });

    function revealAll() {
      targets.forEach(function (el) { el.classList.add('dm-in'); });
    }
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) {
          if (e.isIntersecting) {
            e.target.classList.add('dm-in');
            io.unobserve(e.target);
          }
        });
      }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
      targets.forEach(function (el) { io.observe(el); });
    } else {
      revealAll();
    }
    /* safety: never leave content hidden */
    setTimeout(revealAll, 3000);

    /* ---- hero crossfade + gentle parallax ---- */
    var imgs = Array.prototype.slice.call(document.querySelectorAll('img'));
    var hero = null;
    for (var i = 0; i < imgs.length; i++) {
      var rc = imgs[i].getBoundingClientRect();
      if (rc.width >= 280 && rc.height >= 160 && rc.top < window.innerHeight) { hero = imgs[i]; break; }
    }
    if (hero) {
      hero.classList.add('dm-hero');
      var srcs = [];
      imgs.forEach(function (im) {
        if (im.src && srcs.indexOf(im.src) === -1) srcs.push(im.src);
      });
      if (srcs.length > 1) {
        var idx = Math.max(0, srcs.indexOf(hero.src));
        setInterval(function () {
          if (document.hidden) return;
          idx = (idx + 1) % srcs.length;
          hero.style.opacity = '0';
          setTimeout(function () {
            hero.src = srcs[idx];
            hero.style.opacity = '1';
          }, 450);
        }, 4200);
      }
      var ticking = false;
      window.addEventListener('scroll', function () {
        if (ticking) return;
        ticking = true;
        requestAnimationFrame(function () {
          var y = window.scrollY || 0;
          var hr = hero.getBoundingClientRect();
          if (hr.bottom > 0 && hr.top < window.innerHeight) {
            hero.style.transform = 'scale(1.08) translateY(' + Math.min(y * 0.05, 42) + 'px)';
          }
          ticking = false;
        });
      }, { passive: true });
    }
  } catch (err) {
    /* fail open: content stays visible */
  }
})();
