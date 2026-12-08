(function () {
  var root = document.documentElement;
  root.classList.add('js-ready');

  /* Theme initialization & toggle */
  var savedTheme = localStorage.getItem('opg-theme');
  if (savedTheme === 'dark' || savedTheme === 'light') {
    root.setAttribute('data-theme', savedTheme);
  } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
    root.setAttribute('data-theme', 'dark');
  }

  var themeBtn = document.getElementById('theme-toggle');
  if (themeBtn) {
    themeBtn.addEventListener('click', function () {
      var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      localStorage.setItem('opg-theme', next);
      updateSliderTrack();
    });
  }

  /* Mobile navigation */
  var menuBtn = document.getElementById('mobile-menu-btn');
  var navLinks = document.getElementById('nav-links');
  if (menuBtn && navLinks) {
    menuBtn.addEventListener('click', function () {
      var open = navLinks.classList.toggle('open');
      menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    navLinks.querySelectorAll('a').forEach(function (a) {
      a.addEventListener('click', function () {
        navLinks.classList.remove('open');
        menuBtn.setAttribute('aria-expanded', 'false');
      });
    });
  }

  /* Copy-to-clipboard */
  document.querySelectorAll('[data-copy]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var targetId = btn.getAttribute('data-copy');
      var el = targetId ? document.getElementById(targetId) : null;
      var text = el ? el.innerText.trim() : btn.getAttribute('data-copy-text') || '';
      if (!text) return;
      var labelEl = btn.querySelector('.copy-label') || btn;
      var orig = labelEl.textContent;
      var doneLabel = btn.getAttribute('data-copied') || 'Copied';
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          labelEl.textContent = doneLabel;
          setTimeout(function () { labelEl.textContent = orig; }, 1800);
        });
      }
    });
  });

  /* Code tabs */
  var tabBtns = document.querySelectorAll('[role="tab"]');
  var tabPanels = document.querySelectorAll('[role="tabpanel"]');
  var activeCopyBtn = document.getElementById('code-tab-copy');

  tabBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var controls = btn.getAttribute('aria-controls');
      tabBtns.forEach(function (b) {
        b.setAttribute('aria-selected', b === btn ? 'true' : 'false');
      });
      tabPanels.forEach(function (p) {
        p.hidden = p.id !== controls;
      });
      if (activeCopyBtn && controls) {
        activeCopyBtn.setAttribute('data-copy', controls);
      }
    });
  });

  /* GMV Savings Calculator + Preset Pills + Slider Track Fill */
  var slider = document.getElementById('gmv-slider');
  var gmvOut = document.getElementById('gmv-value');
  var annualSaveOut = document.getElementById('annual-save');
  var custodialCostOut = document.getElementById('custodial-cost');
  var presetBtns = document.querySelectorAll('[data-gmv]');

  function formatUsd(n) {
    return '$' + Math.round(n).toLocaleString('en-US');
  }

  function updateSliderTrack() {
    if (!slider) return;
    var min = Number(slider.min || 5000);
    var max = Number(slider.max || 500000);
    var val = Number(slider.value || 50000);
    var pct = ((val - min) / (max - min)) * 100;
    var isDark = root.getAttribute('data-theme') === 'dark';
    var trackBg = isDark ? 'rgba(248,250,252,0.14)' : 'rgba(15,23,42,0.12)';
    var fillColor = isDark ? '#818cf8' : '#4f46e5';
    slider.style.background = 'linear-gradient(to right, ' + fillColor + ' 0%, ' + fillColor + ' ' + pct + '%, ' + trackBg + ' ' + pct + '%, ' + trackBg + ' 100%)';
  }

  function updateCalc() {
    if (!slider) return;
    var monthly = Number(slider.value || 50000);
    var annualCustodial = monthly * 12 * 0.008;
    if (gmvOut) gmvOut.textContent = formatUsd(monthly);
    if (custodialCostOut) custodialCostOut.textContent = formatUsd(annualCustodial);
    if (annualSaveOut) annualSaveOut.textContent = formatUsd(annualCustodial);
    presetBtns.forEach(function (b) {
      b.classList.toggle('active', Number(b.getAttribute('data-gmv')) === monthly);
    });
    updateSliderTrack();
  }

  if (slider) {
    slider.addEventListener('input', updateCalc);
    presetBtns.forEach(function (b) {
      b.addEventListener('click', function () {
        slider.value = b.getAttribute('data-gmv');
        updateCalc();
      });
    });
    updateCalc();
  }

  /* Screenshot Lightbox Modal */
  var lightbox = document.getElementById('lightbox');
  var lightboxImg = document.getElementById('lightbox-img');
  var lightboxCap = document.getElementById('lightbox-caption');
  var lightboxClose = document.getElementById('lightbox-close');

  function closeLightbox() {
    if (!lightbox) return;
    lightbox.classList.remove('open');
    lightbox.setAttribute('aria-hidden', 'true');
  }

  if (lightbox && lightboxImg) {
    document.querySelectorAll('[data-zoom]').forEach(function (stage) {
      stage.addEventListener('click', function () {
        var img = stage.querySelector('img');
        if (!img) return;
        lightboxImg.src = img.src;
        lightboxImg.alt = img.alt;
        if (lightboxCap) {
          lightboxCap.textContent = stage.getAttribute('data-caption') || img.alt;
        }
        lightbox.classList.add('open');
        lightbox.setAttribute('aria-hidden', 'false');
      });
    });
    if (lightboxClose) lightboxClose.addEventListener('click', closeLightbox);
    lightbox.addEventListener('click', function (e) {
      if (e.target === lightbox) closeLightbox();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeLightbox();
    });
  }

  /* Scroll Reveal & Active Nav Highlight */
  if ('IntersectionObserver' in window) {
    var revealObs = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('revealed');
          revealObs.unobserve(entry.target);
        }
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -30px 0px' });

    document.querySelectorAll('[data-reveal]').forEach(function (el) {
      revealObs.observe(el);
    });

    var sections = document.querySelectorAll('section[id]');
    var navItems = document.querySelectorAll('.nav-links a[href^="#"]');
    if (sections.length && navItems.length) {
      var spyObs = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            var id = '#' + entry.target.id;
            navItems.forEach(function (a) {
              a.classList.toggle('active', a.getAttribute('href') === id);
            });
          }
        });
      }, { rootMargin: '-35% 0px -55% 0px' });
      sections.forEach(function (s) { spyObs.observe(s); });
    }
  } else {
    document.querySelectorAll('[data-reveal]').forEach(function (el) {
      el.classList.add('revealed');
    });
  }
})();
