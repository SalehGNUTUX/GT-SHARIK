// theme and language before the first paint (kept out of the page so the security policy can forbid inline scripts)
(function () {
  try {
    var t = localStorage.getItem('sharik.theme'); t = t ? JSON.parse(t) : (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
    var l = localStorage.getItem('sharik.lang'); l = l ? JSON.parse(l) : ((navigator.language || '').indexOf('ar') === 0 ? 'ar' : 'en');
    var h = document.documentElement;
    h.dataset.theme = t === 'light' ? 'light' : 'dark'; h.lang = l === 'ar' ? 'ar' : 'en'; h.dir = l === 'ar' ? 'rtl' : 'ltr';
  } catch (e) {}
})();
