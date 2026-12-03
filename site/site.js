// Project page: language and theme switches (always visible at the top), remembered across visits.
(function () {
  var h = document.documentElement;
  function get(k, d) { try { var v = localStorage.getItem('gtm.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } }
  function set(k, v) { try { localStorage.setItem('gtm.' + k, JSON.stringify(v)); } catch (e) {} }
  var lang = get('lang', (navigator.language || '').indexOf('ar') === 0 ? 'ar' : 'en');
  var theme = get('theme', matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  function apply() {
    h.lang = lang; h.dir = lang === 'ar' ? 'rtl' : 'ltr'; h.dataset.theme = theme;
    document.querySelectorAll('[data-ar]').forEach(function (el) { el.textContent = el.getAttribute('data-' + lang); });
    var lb = document.getElementById('langBtn'), tb = document.getElementById('themeBtn');
    if (lb) lb.textContent = lang === 'ar' ? 'English' : 'العربية';
    if (tb) tb.textContent = theme === 'dark' ? (lang === 'ar' ? '☀ فاتح' : '☀ Light') : (lang === 'ar' ? '🌙 داكن' : '🌙 Dark');
    document.title = lang === 'ar' ? 'GT-MOCHARAKA — مشاركة الملفات بين أجهزتك' : 'GT-MOCHARAKA — share files between your devices';
  }
  h.dataset.theme = theme; h.lang = lang; h.dir = lang === 'ar' ? 'rtl' : 'ltr';
  document.addEventListener('DOMContentLoaded', function () {
    apply();
    document.getElementById('langBtn').onclick = function () { lang = lang === 'ar' ? 'en' : 'ar'; set('lang', lang); apply(); };
    document.getElementById('themeBtn').onclick = function () { theme = theme === 'dark' ? 'light' : 'dark'; set('theme', theme); apply(); };
  });
})();
