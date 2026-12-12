// The small window of a call that rings on this computer: who calls, and answer / video / decline / silence.
// It only shows what the app gave it and says which button was pressed (ring-preload.js); nothing else.
(async () => {
  const R = window.sharikRing, $ = id => document.getElementById(id);
  const s = await R.info(); if (!s) return;
  document.documentElement.dir = s.dir; document.documentElement.lang = s.dir === 'rtl' ? 'ar' : 'en';
  $('name').textContent = s.name; $('title').textContent = s.txt.title;
  if (s.avatar) $('av').src = s.avatar;
  $('taccept').textContent = s.txt.accept; $('tdecline').textContent = s.txt.decline; $('tvideo').textContent = s.txt.video;
  $('silence').title = s.txt.silence; $('silence').setAttribute('aria-label', s.txt.silence);
  $('video').hidden = !s.video;
  $('accept').onclick = () => R.act('accept');
  $('video').onclick = () => R.act('acceptVideo');
  $('decline').onclick = () => R.act('decline');
  $('silence').onclick = () => { $('silence').classList.add('on'); R.act('silence'); };
  document.addEventListener('keydown', e => { if (e.key === 'Escape') R.act('silence'); });
  $('accept').focus();
})();
