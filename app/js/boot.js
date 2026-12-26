// Applies the saved theme and language before the page draws (no flash of the wrong colours).
(function () {
  var th = localStorage.getItem('sharik.theme') || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  document.documentElement.dataset.theme = th;
  // the size of the text (2.5.2), before anything is drawn: the interface and the writing fields alike
  var ts = { s: 0.9, m: 1, l: 1.12, xl: 1.25, xxl: 1.4 }[localStorage.getItem('sharik.textsize') || 'm'] || 1;
  document.documentElement.style.setProperty('--ts', String(ts));
  // the look of the emoji (2.5.2): the phone's or computer's own, or one of the fonts carried by the app
  var em = localStorage.getItem('sharik.emoji');
  if (['tw', 'noto', 'thin', 'mono', 'bold'].indexOf(em) >= 0) document.documentElement.dataset.emoji = em;
  var l = localStorage.getItem('sharik.lang') || ((navigator.language || '').indexOf('ar') === 0 ? 'ar' : 'en');
  document.documentElement.lang = l; document.documentElement.dir = l === 'ar' ? 'rtl' : 'ltr';
})();
