// Project page: language and theme switches (always visible at the top), remembered across visits.
(function () {
  var h = document.documentElement;
  function get(k, d) { try { var v = localStorage.getItem('sharik.' + k); return v === null ? d : v.replace(/^"|"$/g, ''); } catch (e) { return d; } }
  function set(k, v) { try { localStorage.setItem('sharik.' + k, JSON.stringify(v)); } catch (e) {} }
  var lang = get('lang', (navigator.language || '').indexOf('ar') === 0 ? 'ar' : 'en');
  var theme = get('theme', matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  function apply() {
    h.lang = lang; h.dir = lang === 'ar' ? 'rtl' : 'ltr'; h.dataset.theme = theme;
    document.querySelectorAll('[data-ar]').forEach(function (el) { el.textContent = el.getAttribute('data-' + lang); });
    var lb = document.querySelector('#langBtn span'), tb = document.querySelector('#themeBtn span');
    if (lb) lb.textContent = lang === 'ar' ? 'English' : 'العربية';
    if (tb) tb.textContent = theme === 'dark' ? (lang === 'ar' ? 'فاتح' : 'Light') : (lang === 'ar' ? 'داكن' : 'Dark');
    // the clip speaks the language of the page; nothing of it is fetched before it is played
    var v = document.getElementById('promo'), src = 'site/video/promo-' + lang;
    if (v && v.getAttribute('src') !== src + '.mp4') { v.pause(); v.poster = src + '.jpg'; v.src = src + '.mp4'; }
    document.title = lang === 'ar' ? 'شارك — GT-SHARIK' : 'Sharik — GT-SHARIK';
  }
  h.dataset.theme = theme; h.lang = lang; h.dir = lang === 'ar' ? 'rtl' : 'ltr';
  document.addEventListener('DOMContentLoaded', function () {
    apply();
    // on the Codeberg copy of the site, downloads come from Codeberg too
    if (/\.codeberg\.page$/.test(location.hostname)) document.querySelectorAll('a[href^="https://github.com/SalehGNUTUX/GT-SHARIK/releases"]').forEach(function (a) {
      a.href = a.href.replace('https://github.com/SalehGNUTUX/GT-SHARIK', 'https://codeberg.org/gnutux/GT-SHARIK');
    });
    document.getElementById('langBtn').onclick = function () { lang = lang === 'ar' ? 'en' : 'ar'; set('lang', lang); apply(); };
    document.getElementById('themeBtn').onclick = function () { theme = theme === 'dark' ? 'light' : 'dark'; set('theme', theme); apply(); };
  });
})();
