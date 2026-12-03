// Applies the saved theme and language before the page draws (no flash of the wrong colours).
(function () {
  var th = localStorage.getItem('sharik.theme') || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  document.documentElement.dataset.theme = th;
  var l = localStorage.getItem('sharik.lang') || ((navigator.language || '').indexOf('ar') === 0 ? 'ar' : 'en');
  document.documentElement.lang = l; document.documentElement.dir = l === 'ar' ? 'rtl' : 'ltr';
})();
