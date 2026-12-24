// 2.4.6: the camera button of a chat. One panel: the camera at the top (a tap of the round button takes a photo, holding
// it records a video for as long as it is held), the phone's latest photos and videos below it. Dragged up, the panel
// shows all of them. A tap on one picks it at once (a look at it, a message with it, send); a long press starts choosing
// several (numbered in the order chosen), then a tap adds or removes one; a message goes with them.
// Nothing is read before the person opens the panel; the photos are read only with Android's own permission, asked
// here; the page never sees a path, only tokens of this panel (see Gallery.kt). On a computer: the camera, and choosing
// files.

const PICK_MAX = 100, HOLD_MS = 380, LONG_MS = 450;
const pad = n => String(n).padStart(2, '0');
const stamp = () => { const d = new Date(); return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`; };
const clock = ms => { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + pad(s % 60); };
const REC_TYPES = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];

/**
 * opts: { h, t, icon, native, layer, toast, send(files, caption) }
 * send gets File-like objects (photos whole, videos read in pieces) and the message typed with them.
 */
export function openMediaSheet(o) {
  const { h, t, icon, native } = o;
  const gal = native.gallery || null;
  let stream = null, facing = 'environment', rec = null, recT0 = 0, recTimer = 0, closed = false;
  let items = [], access = gal ? 'none' : 'computer';
  const chosen = [];                                         // tokens, in the order chosen
  const urls = new Set();
  const lay = h('div', { class: 'msheet', id: 'msheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('camera') });

  // ------------------------------------------------------------------ the camera
  const video = h('video', { class: 'mscamv', autoplay: '', muted: '', playsinline: '' });
  video.muted = true;
  // 2.4.7: hidden until the camera's picture is there — no grey frame with a play sign before it
  video.addEventListener('playing', () => video.classList.add('live'));
  const camNote = h('div', { class: 'msnote', hidden: true });
  const recClock = h('div', { class: 'msrec', hidden: true, dir: 'ltr' });
  const shutter = h('button', { class: 'msshutter', id: 'msshutter', type: 'button', title: t('msShutter'), 'aria-label': t('msShutter') }, h('i'));
  const flip = h('button', { class: 'iconbtn msflip', id: 'msflip', type: 'button', title: t('msFlip'), 'aria-label': t('msFlip'), onclick: () => { facing = facing === 'user' ? 'environment' : 'user'; startCam(); } }, icon('camSwitch'));
  const pickIn = h('input', { type: 'file', multiple: true, accept: 'image/*,video/*', class: 'hidden', onchange: () => { const fs = [...pickIn.files]; pickIn.value = ''; if (fs.length) review(fs.map(f => ({ file: f, type: f.type, name: f.name }))); } });
  // 2.4.7: a video with one tap (tap again to stop), beside the round button that still does both
  const vidBtn = h('button', { class: 'iconbtn msvid', id: 'msvid', type: 'button', title: t('msVideo'), 'aria-label': t('msVideo'), 'aria-pressed': 'false',
    onclick: () => { if (rec) stopRec(false); else startRec(); } }, icon('video'));
  const galBtn = h('button', { class: 'iconbtn msgal', id: 'msgal', type: 'button', title: t('msGallery'), 'aria-label': t('msGallery'), onclick: () => pickIn.click() }, icon('image'));
  // 2.4.9: the flash — off, auto (only when the picture is dark, for the photo or the video) or always on. The camera in use
  // gives its own torch when it has one (back, and front on the phones that have one); a front camera without one lights
  // the screen instead: a white frame while it is on, and the whole screen white for a photo (as the light of a call).
  const FLASH = ['off', 'auto', 'on'];
  let flash = 'off', burst = false, recLight = false;
  try { const f = localStorage.getItem('sharik.flash'); if (FLASH.includes(f)) flash = f; } catch (e) {}
  const flashScr = h('div', { class: 'msflashscr', hidden: true });
  const flashBtn = h('button', { class: 'iconbtn msflash', id: 'msflash', type: 'button', onclick: () => {
    flash = FLASH[(FLASH.indexOf(flash) + 1) % FLASH.length];
    try { localStorage.setItem('sharik.flash', flash); } catch (e) {}
    paintFlash(); light();
    o.toast(t(flash === 'on' ? 'msFlashOn' : flash === 'auto' ? 'msFlashAuto' : 'msFlashOff') + (flash !== 'off' && !hasTorch() && facing === 'user' ? ' — ' + t('msFlashScreen') : ''));
  } });
  function paintFlash() {
    const lbl = t(flash === 'on' ? 'msFlashOn' : flash === 'auto' ? 'msFlashAuto' : 'msFlashOff');
    flashBtn.replaceChildren(icon('flashOn'), flash === 'auto' ? h('small', { class: 'msA', text: 'A' }) : '');
    flashBtn.dataset.mode = flash; flashBtn.title = lbl; flashBtn.setAttribute('aria-label', lbl);
  }
  paintFlash();
  const camTrack = () => (stream && stream.getVideoTracks()[0]) || null;
  function hasTorch() { const tr = camTrack(); try { return !!(tr && tr.getCapabilities && tr.getCapabilities().torch); } catch (e) { return false; } }
  let torchOn = false, screenOn = false;
  async function torch(on) {
    const tr = camTrack(); if (!tr || !hasTorch() || torchOn === on) return;
    torchOn = on;
    try { await tr.applyConstraints({ advanced: [{ torch: on }] }); } catch (e) { torchOn = false; }
  }
  function screenLight(frame, whole) {
    lay.classList.toggle('mslight', frame);
    flashScr.hidden = !whole;
    const on = frame || whole;
    if (on !== screenOn) { screenOn = on; if (native.screenLight) try { native.screenLight(on); } catch (e) {} }
  }
  /** Puts the light where it should be now. */
  function light() {
    const live = !!stream && !closed, want = live && (flash === 'on' || burst || recLight);
    if (hasTorch()) { torch(want); screenLight(false, false); }
    else { torchOn = false; screenLight(want && facing === 'user' && !burst, want && facing === 'user' && burst); }
  }
  /** Is the picture dark? (a few pixels of it, here only) */
  function dark() {
    try {
      const w = 32, hh = 24, c = document.createElement('canvas'); c.width = w; c.height = hh;
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(video, 0, 0, w, hh);
      const d = g.getImageData(0, 0, w, hh).data; let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
      return sum / (w * hh) < 70;
    } catch (e) { return false; }
  }
  const wait = ms => new Promise(r => setTimeout(r, ms));
  async function withFlash(fn) {
    const need = flash === 'on' || (flash === 'auto' && dark());
    if (!need || (!hasTorch() && facing !== 'user')) return fn();
    burst = true; light(); await wait(hasTorch() ? 450 : 350);
    try { return await fn(); } finally { burst = false; light(); }
  }
  const close = () => {
    if (closed) return; closed = true;
    stopRec(true); stopCam(); screenLight(false, false); for (const u of urls) URL.revokeObjectURL(u);
    if (gal) gal.forget().catch(() => {});
    lay.remove();
  };
  const cam = h('div', { class: 'mscam' }, video, camNote, recClock,
    h('div', { class: 'mstop' }, h('button', { class: 'iconbtn', id: 'msclose', type: 'button', title: t('close'), 'aria-label': t('close'), onclick: close }, icon('close')), h('span', { class: 'grow' }), flashBtn),
    h('div', { class: 'msctl' }, galBtn, vidBtn, shutter, flip), h('div', { class: 'mshint', text: t('msHint') }), pickIn);

  async function startCam() {
    stopCam(); camNote.hidden = true;
    if (closed || lay.classList.contains('full')) return;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      if (closed || lay.classList.contains('full')) { stopCam(); return; }
      video.srcObject = stream; video.classList.toggle('mirror', facing === 'user');
      torchOn = false;
      await video.play().catch(() => {});
      light();
    } catch (e) { camNote.textContent = t('msNoCam'); camNote.hidden = false; }
  }
  function stopCam() { if (stream) stream.getTracks().forEach(k => k.stop()); stream = null; torchOn = false; video.srcObject = null; video.classList.remove('live'); light(); }

  async function photo() {
    if (!stream) return;
    const track = stream.getVideoTracks()[0];
    let blob = null;
    await withFlash(async () => {
    try { if (window.ImageCapture && track && !(burst && !hasTorch())) blob = await new window.ImageCapture(track).takePhoto(); } catch (e) { blob = null; }
    if (!blob || !blob.size) {
      const w = video.videoWidth, hh = video.videoHeight; if (!w || !hh) return;
      const c = document.createElement('canvas'); c.width = w; c.height = hh;
      const g = c.getContext('2d'); if (facing === 'user') { g.translate(w, 0); g.scale(-1, 1); }
      g.drawImage(video, 0, 0, w, hh);
      blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.92));
    }
    });
    if (!blob) return;
    const f = new File([blob], 'IMG_' + stamp() + '.jpg', { type: 'image/jpeg' });
    review([{ file: f, type: f.type, name: f.name }]);
  }
  async function startRec() {
    if (!stream || rec || !window.MediaRecorder) return;
    let mic = null;
    try { mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); } catch (e) { mic = null; }
    if (closed || !stream) { if (mic) mic.getTracks().forEach(k => k.stop()); return; }
    const type = REC_TYPES.find(x => MediaRecorder.isTypeSupported(x)) || '';
    const both = new MediaStream([...stream.getVideoTracks(), ...(mic ? mic.getAudioTracks() : [])]);
    let r;
    try { r = new MediaRecorder(both, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 4_000_000, audioBitsPerSecond: 128_000 }); } catch (e) { if (mic) mic.getTracks().forEach(k => k.stop()); return; }
    const parts = [];
    r.ondataavailable = e => { if (e.data && e.data.size) parts.push(e.data); };
    r.onstop = () => {
      if (mic) mic.getTracks().forEach(k => k.stop());
      if (r.cancelled || closed || !parts.length) return;
      const mime = (r.mimeType || type || 'video/webm').split(';')[0];
      const f = new File(parts, 'VID_' + stamp() + (mime === 'video/mp4' ? '.mp4' : '.webm'), { type: mime });
      review([{ file: f, type: mime, name: f.name }]);
    };
    rec = r; r.start(1000); recT0 = Date.now();
    if (flash === 'auto' && dark()) { recLight = true; light(); }
    shutter.classList.add('rec'); recClock.hidden = false; recClock.textContent = '● 0:00';
    vidBtn.classList.add('rec'); vidBtn.setAttribute('aria-pressed', 'true'); vidBtn.title = t('msVideoStop'); vidBtn.setAttribute('aria-label', vidBtn.title); vidBtn.replaceChildren(icon('stop'));
    recTimer = setInterval(() => { recClock.textContent = '● ' + clock(Date.now() - recT0); }, 500);
  }
  function stopRec(cancel) {
    clearInterval(recTimer); recClock.hidden = true; shutter.classList.remove('rec');
    vidBtn.classList.remove('rec'); vidBtn.setAttribute('aria-pressed', 'false'); vidBtn.title = t('msVideo'); vidBtn.setAttribute('aria-label', vidBtn.title); vidBtn.replaceChildren(icon('video'));
    if (recLight) { recLight = false; light(); }
    const r = rec; rec = null; if (!r) return;
    r.cancelled = !!cancel; try { r.stop(); } catch (e) {}
  }
  // the round button: a tap is a photo, a hold is a video for as long as it is held
  let holdT = 0, held = false;
  shutter.addEventListener('pointerdown', e => {
    if (e.button !== 0) return; held = false;
    try { shutter.setPointerCapture(e.pointerId); } catch (x) {}
    holdT = setTimeout(() => { if (rec) return; held = true; startRec(); }, HOLD_MS);
  });
  let tapRec = false;                                         // a video started with the video button, not by holding
  shutter.addEventListener('pointerdown', () => { tapRec = !!rec && !held; }, true);
  const release = () => { clearTimeout(holdT); if (held) { held = false; stopRec(false); } else if (holdT) { if (tapRec) stopRec(false); else photo(); } holdT = 0; tapRec = false; };
  shutter.addEventListener('pointerup', release);
  shutter.addEventListener('pointercancel', () => { clearTimeout(holdT); holdT = 0; if (held) { held = false; stopRec(false); } });
  shutter.addEventListener('contextmenu', e => e.preventDefault());
  shutter.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); photo(); } });

  // ------------------------------------------------------------------ the latest photos and videos
  const handle = h('button', { class: 'mshandle', id: 'mshandle', type: 'button', title: t('msMore'), 'aria-label': t('msMore'), onclick: () => setFull(!lay.classList.contains('full')) }, h('i'));
  const head = h('div', { class: 'mshead' },
    h('button', { class: 'iconbtn', type: 'button', title: t('back'), 'aria-label': t('back'), onclick: () => setFull(false) }, icon('chevronDown')),
    h('b', { text: t('msRecent') }),
    h('button', { class: 'iconbtn', id: 'msgal2', type: 'button', title: t('msGallery'), 'aria-label': t('msGallery'), onclick: () => pickIn.click() }, icon('image')),
    h('button', { class: 'iconbtn', type: 'button', title: t('close'), 'aria-label': t('close'), onclick: close }, icon('close')));
  const grid = h('div', { class: 'msgrid', id: 'msgrid' });
  const caption = h('input', { type: 'text', class: 'mscap', id: 'mscap', dir: 'auto', maxlength: 4000, placeholder: t('msCaption') });
  const count = h('span', { class: 'mscount' });
  const sendBtn = h('button', { class: 'sendbtn', id: 'mssend', type: 'button', title: t('send'), 'aria-label': t('send'), onclick: () => sendChosen() }, icon('send'), count);
  const bar = h('div', { class: 'msbar', hidden: true }, caption, sendBtn);
  const panel = h('div', { class: 'mspanel' }, handle, head, grid, bar);
  lay.append(cam, panel, flashScr);

  // 2.4.8: the panel follows the finger. Up from the small panel, it grows with it; let go past a quarter of the way (or
  // 120 px) and it fills the screen (else it goes back). Down from the top of the full list, it comes down with the finger; let go
  // past 90 px and the camera comes back. Both glide to their place. The list itself scrolls as any list.
  const SMALL = () => Math.round(window.innerHeight * 0.34);
  let anim = 0;
  function glide(on, from) {
    clearTimeout(anim);
    const full = lay.classList.contains('full'), H = window.innerHeight;
    panel.style.transition = 'none';
    if (on && !full) {
      panel.style.maxHeight = 'none'; panel.style.height = (from || panel.getBoundingClientRect().height) + 'px'; panel.getBoundingClientRect();
      panel.style.transition = 'height .22s ease-out'; panel.style.height = H + 'px';
      stopRec(true);
      anim = setTimeout(() => { lay.classList.add('full'); panel.style.transition = panel.style.maxHeight = panel.style.height = ''; stopCam(); }, 230);
    } else if (!on && full) {
      const y = from || 0;
      panel.style.transform = 'translateY(' + y + 'px)'; panel.getBoundingClientRect();
      panel.style.transition = 'transform .2s ease-in'; panel.style.transform = 'translateY(' + (H - SMALL()) + 'px)';
      anim = setTimeout(() => {
        lay.classList.remove('full'); panel.style.transition = 'none'; panel.style.transform = ''; panel.style.maxHeight = panel.style.height = '';
        grid.scrollTop = 0; grid.scrollLeft = 0; startCam();
      }, 210);
    } else {
      // back where it was: from where the finger left it
      const h0 = panel.getBoundingClientRect().height;
      panel.style.transition = 'none'; panel.style.height = ''; panel.style.maxHeight = ''; const end = panel.getBoundingClientRect().height;
      panel.style.maxHeight = 'none'; panel.style.height = h0 + 'px'; panel.getBoundingClientRect();
      panel.style.transition = 'transform .18s, height .18s'; panel.style.transform = ''; panel.style.height = end + 'px';
      anim = setTimeout(() => { panel.style.transition = panel.style.height = panel.style.maxHeight = ''; }, 200);
    }
  }
  function setFull(on) { glide(on); }
  let t0 = null, skipTap = 0;
  panel.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) { t0 = null; return; }
    const p = e.touches[0];
    t0 = { x: p.clientX, y: p.clientY, full: lay.classList.contains('full'), top: grid.scrollTop <= 0, h: panel.getBoundingClientRect().height, mode: null, dy: 0 };
  }, { passive: true });
  panel.addEventListener('touchmove', e => {
    if (!t0 || e.touches.length !== 1) return;
    const p = e.touches[0], dx = p.clientX - t0.x, dy = p.clientY - t0.y;
    if (!t0.mode) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      const vertical = Math.abs(dy) > Math.abs(dx) * 1.2;
      // up from the small panel, or down from the top of the full list (else: the list's own scroll)
      t0.mode = vertical && ((!t0.full && dy < 0) || (t0.full && dy > 0 && t0.top && grid.scrollTop <= 0)) ? 'drag' : 'scroll';
      if (t0.mode === 'drag') { clearTimeout(anim); panel.style.transition = 'none'; }
    }
    if (t0.mode !== 'drag') return;
    if (e.cancelable) e.preventDefault();
    t0.dy = dy;
    if (!t0.full) { panel.style.maxHeight = 'none'; panel.style.height = Math.min(window.innerHeight, t0.h - dy) + 'px'; }
    else panel.style.transform = 'translateY(' + Math.max(0, dy) + 'px)';
  }, { passive: false });
  const endTouch = cancel => {
    if (!t0) return; const d = t0; t0 = null;
    if (d.mode !== 'drag') return;
    skipTap = Date.now();
    if (!d.full) glide(!cancel && -d.dy > Math.min(120, (window.innerHeight - d.h) / 4), d.h - d.dy);   // a quarter of the way, or 120 px
    else glide(!(!cancel && d.dy > 90), Math.max(0, d.dy));
  };
  panel.addEventListener('touchend', () => endTouch(false), { passive: true });
  panel.addEventListener('touchcancel', () => endTouch(true), { passive: true });
  // a mouse (computer): a drag on the panel, decided when let go
  let m0 = null;
  panel.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') m0 = { y: e.clientY, x: e.clientX, top: grid.scrollTop <= 0 }; }, true);
  panel.addEventListener('pointerup', e => {
    if (!m0) return; const d = m0; m0 = null; const dy = e.clientY - d.y, dx = e.clientX - d.x;
    if (Math.abs(dy) < 40 || Math.abs(dy) < Math.abs(dx) * 1.2) return;
    const full = lay.classList.contains('full');
    if (dy < 0 && !full) { skipTap = Date.now(); glide(true); } else if (dy > 0 && full && d.top) { skipTap = Date.now(); glide(false); }
  }, true);
  panel.addEventListener('click', e => { if (Date.now() - skipTap < 400) { e.stopPropagation(); e.preventDefault(); } }, true);

  const byTok = new Map();
  function paintChosen() {
    for (const [tok, cell] of byTok) {
      const k = chosen.indexOf(tok);
      cell.classList.toggle('on', k >= 0);
      cell.querySelector('.msnum').textContent = k >= 0 ? String(k + 1) : '';
      cell.setAttribute('aria-pressed', String(k >= 0));
    }
    lay.classList.toggle('choosing', chosen.length > 0);
    bar.hidden = chosen.length === 0;
    count.textContent = chosen.length ? String(chosen.length) : '';
  }
  function toggle(tok) {
    const k = chosen.indexOf(tok);
    if (k >= 0) chosen.splice(k, 1); else if (chosen.length < PICK_MAX) chosen.push(tok); else o.toast(t('msMax', PICK_MAX));
    paintChosen();
  }
  function cellOf(it) {
    const cell = h('button', { class: 'mscell', type: 'button', 'aria-pressed': 'false', 'aria-label': it.name },
      h('img', { src: gal.thumb(it.t), alt: '', loading: 'lazy', draggable: 'false' }),
      it.video ? h('span', { class: 'msdur', dir: 'ltr' }, icon('video'), it.dur ? clock(it.dur) : '') : '',
      h('span', { class: 'msnum' }));
    let lt = 0, long = false, sx = 0, sy = 0;
    cell.addEventListener('pointerdown', e => { long = false; sx = e.clientX; sy = e.clientY; lt = setTimeout(() => { long = true; lt = 0; if (navigator.vibrate) navigator.vibrate(15); toggle(it.t); }, LONG_MS); });
    cell.addEventListener('pointermove', e => { if (lt && Math.hypot(e.clientX - sx, e.clientY - sy) > 10) { clearTimeout(lt); lt = 0; } });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) cell.addEventListener(ev, () => { clearTimeout(lt); lt = 0; });
    cell.addEventListener('contextmenu', e => { e.preventDefault(); if (!long) { long = true; toggle(it.t); } });
    cell.addEventListener('click', e => {
      e.preventDefault();
      if (long) { long = false; return; }                          // the long press chose it already
      if (chosen.length) toggle(it.t);                              // choosing several: a tap adds or removes one
      else review([{ tok: it.t, type: it.type, name: it.name, size: it.size, video: it.video }]);   // a tap: this one, at once
    });
    byTok.set(it.t, cell);
    return cell;
  }
  async function load() {
    grid.replaceChildren();
    byTok.clear();
    if (!gal) {                                                    // a computer: choosing files
      grid.append(h('button', { class: 'mstile', id: 'mschoose', type: 'button', onclick: () => pickIn.click() }, icon('image'), h('span', { text: t('msChoose') })));
      return;
    }
    let r = null;
    try { r = await gal.recent(150); } catch (e) { r = null; }
    if (closed) return;
    access = r && r.access || 'none';
    items = r && Array.isArray(r.items) ? r.items.filter(x => x && /^[0-9a-f]{32}$/.test(x.t)) : [];
    const ask = h('button', { class: 'mstile', id: 'msallow', type: 'button', onclick: async () => { await native.background.ask('photos').catch(() => {}); load(); } },
      icon('image'), h('span', { text: access === 'some' ? t('msSome') : t('msAllow') }));
    if (access !== 'all') grid.append(ask);
    grid.append(...items.map(cellOf));
    if (!items.length && access === 'all') grid.append(h('div', { class: 'msnote', text: t('msEmpty') }));
    paintChosen();
  }

  // ------------------------------------------------------------------ a look before sending, with a message
  function review(list) {
    stopRec(true);
    const back = () => { rv.remove(); if (!lay.classList.contains('full')) startCam(); };
    const cap = h('input', { type: 'text', class: 'mscap', id: 'mscap2', dir: 'auto', maxlength: 4000, placeholder: t('msCaption'), value: caption.value });
    const one = list[0];
    const src = one.file ? keepUrl(URL.createObjectURL(one.file)) : one.tok ? gal.thumb(one.tok) : '';
    const isVid = /^video\//.test(one.type || '') || one.video;
    let view;
    if (one.file && isVid) view = h('video', { class: 'msview', src, controls: '', playsinline: '' });
    else if (one.tok && isVid) view = h('div', { class: 'msview msvid' }, h('img', { src, alt: '' }), h('span', { class: 'msplay' }, icon('play')));
    else if (one.tok) { view = h('img', { class: 'msview', src, alt: '' }); fullPhoto(one, view); }
    else view = h('img', { class: 'msview', src, alt: '' });
    const go = h('button', { class: 'sendbtn', id: 'mssend2', type: 'button', title: t('send'), 'aria-label': t('send'), onclick: async () => { go.disabled = true; await finish(list, cap.value); } }, icon('send'), list.length > 1 ? h('span', { class: 'mscount', text: String(list.length) }) : '');
    const rv = h('div', { class: 'msreview', id: 'msreview' },
      h('div', { class: 'mstop' }, h('button', { class: 'iconbtn', id: 'msback', type: 'button', title: t('back'), 'aria-label': t('back'), onclick: back }, icon('back')),
        h('span', { class: 'msname', dir: 'auto', text: list.length > 1 ? t('albumN', list.length) : (one.name || '') })),
      view, h('div', { class: 'msbar' }, cap, go));
    stopCam(); lay.append(rv);
    setTimeout(() => { if (window.innerWidth > 760) cap.focus(); }, 0);
  }
  function keepUrl(u) { urls.add(u); return u; }
  // a photo of the phone, whole, for the look (a small picture shows first)
  async function fullPhoto(it, img) {
    if (!(it.size <= 25 * 1024 * 1024)) return;
    try { const f = await whole(it); if (!closed && img.isConnected) img.src = keepUrl(URL.createObjectURL(f)); } catch (e) {}
  }
  const lazyFile = it => {
    const piece = (a, n) => ({ arrayBuffer: async () => { const r = await fetch(gal.url(it.tok, a, n), { cache: 'no-store' }); if (!r.ok) throw new Error('gallery ' + r.status); return r.arrayBuffer(); } });
    return { name: it.name, size: it.size, type: it.type, slice: (a, b) => piece(a, Math.min(b, it.size) - a) };
  };
  async function whole(it) {
    const parts = [], f = lazyFile(it);
    for (let a = 0; a < it.size; a += 4 << 20) parts.push(await f.slice(a, a + (4 << 20)).arrayBuffer());
    return new File(parts, it.name, { type: it.type });
  }
  async function finish(list, text) {
    const files = [];
    for (const it of list) {
      if (it.file) { files.push(it.file); continue; }
      const photo = /^image\/(jpeg|png|webp|gif)$/.test(it.type) && it.size <= 25 * 1024 * 1024;
      try { files.push(photo ? await whole(it) : lazyFile(it)); } catch (e) { o.toast(t('stFailed')); }
    }
    if (closed) return;
    if (files.length) await o.send(files, String(text || '').trim());
    close();
  }
  function sendChosen() {
    const list = chosen.map(tok => items.find(x => x.t === tok)).filter(Boolean).map(it => ({ tok: it.t, type: it.type, name: it.name, size: it.size, video: it.video }));
    if (!list.length) return;
    sendBtn.disabled = true;
    finish(list, caption.value).finally(() => { sendBtn.disabled = false; });
  }

  o.layer(lay, close);
  startCam(); load();
  return { close };
}
