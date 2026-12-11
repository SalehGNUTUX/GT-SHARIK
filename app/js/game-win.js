// The game window's place and size: moved by its title bar, made bigger or smaller from its edges and corners, filled
// to the whole screen and back, so a chat can go on beside it. On a phone it opens filling the screen and can be made
// a small window over the chat. Each choice is kept on this device, for the phone's size and the computer's, and for
// billiards (a wide table) and the other games, apart. What is kept is only ever read as bounded numbers.
const MIN = { board: [260, 320], pool: [320, 400] };
const num = (v, d) => Number.isFinite(v) ? v : d;
const clamp = (v, a, b) => Math.max(a, Math.min(v, Math.max(a, b)));

export function gameWindow(game) {
  const phone = () => innerWidth <= 600;
  const keyOf = wide => 'sharik.gameWin.' + (phone() ? 'phone' : 'desk') + (wide ? '.pool' : '');
  const minW = () => MIN[wide ? 'pool' : 'board'][0], minH = () => MIN[wide ? 'pool' : 'board'][1];
  let wide = false, live = null, cacheKey = '', cache = null;      // live: the shape while it is being moved

  function usual() {
    const W = innerWidth, H = innerHeight;
    if (phone()) { const w = Math.min(wide ? 360 : 320, W - 16), h = Math.min(wide ? 400 : 430, H - 130); return { m: 'full', w, h, x: document.documentElement.dir === 'rtl' ? 8 : W - w - 8, y: 56 }; }
    const w = Math.min(wide ? 1100 : 560, W - 16), h = Math.min(820, H - 16);
    return { m: 'free', w, h, x: (W - w) / 2, y: (H - h) / 2 };
  }
  function kept() {
    const k = keyOf(wide);
    if (k !== cacheKey) { cacheKey = k; cache = null; try { cache = JSON.parse(localStorage.getItem(k)); } catch (e) {} if (typeof cache !== 'object') cache = null; }
    const u = usual(), c = cache || {};
    return { m: c.m === 'free' || c.m === 'full' ? c.m : u.m, x: num(c.x, u.x), y: num(c.y, u.y), w: num(c.w, u.w), h: num(c.h, u.h) };
  }
  const keep = o => { cacheKey = keyOf(wide); cache = { m: o.m, x: Math.round(o.x), y: Math.round(o.y), w: Math.round(o.w), h: Math.round(o.h) }; localStorage.setItem(cacheKey, JSON.stringify(cache)); };
  /** Where the screen ends for it: on a phone, above the line being written (the keyboard leaves little room). */
  function floor() {
    const c = phone() && document.activeElement && document.activeElement.closest('#composer');
    return c ? Math.max(240, c.getBoundingClientRect().top) : innerHeight;
  }
  /** Always wholly on the screen, whatever the screen has become since. */
  function fit(o) {
    const H = floor(), w = clamp(o.w, Math.min(minW(), innerWidth), innerWidth), h = clamp(o.h, Math.min(minH(), H), H);
    return { m: o.m, w, h, x: clamp(o.x, 0, innerWidth - w), y: clamp(o.y, 0, H - h) };
  }
  const shape = () => fit(live || kept());
  function paint(el, o = shape()) {
    for (const [k, v] of [['left', o.x], ['top', o.y], ['width', o.w], ['height', o.h]]) el.style[k] = o.m === 'free' ? v + 'px' : '';
  }
  const winEl = () => game().querySelector('.gamewin.free');

  let drag = null;
  function down(e) {
    if (drag || e.button) return;
    const win = e.target.closest && e.target.closest('.gamewin.free'); if (!win) return;
    const z = e.target.closest('.gz'), bar = e.target.closest('.gamewin > header');
    if (!z && (!bar || e.target.closest('button, input'))) return;
    e.preventDefault();
    if (document.activeElement && document.activeElement !== document.body && win.contains(document.activeElement)) document.activeElement.blur();
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, from: shape(), edge: z ? z.dataset.z : '' };
    document.body.classList.add('gmoving');
  }
  function move(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y, f = drag.from, o = { ...f }, z = drag.edge;
    if (!z) { o.x = f.x + dx; o.y = f.y + dy; }
    // an edge moves alone: the opposite one stays where it is
    if (z.includes('e')) o.w = clamp(f.w + dx, minW(), innerWidth - f.x);
    if (z.includes('s')) o.h = clamp(f.h + dy, minH(), innerHeight - f.y);
    if (z.includes('w')) { o.w = clamp(f.w - dx, minW(), f.x + f.w); o.x = f.x + f.w - o.w; }
    if (z.includes('n')) { o.h = clamp(f.h - dy, minH(), f.y + f.h); o.y = f.y + f.h - o.h; }
    live = fit(o);
    const el = winEl(); if (el) paint(el, live);
  }
  function up(e) {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    drag = null; document.body.classList.remove('gmoving');
    if (live) { keep(live); live = null; }
  }
  document.addEventListener('pointerdown', down);
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  const again = () => { const el = winEl(); if (el) paint(el); };
  window.addEventListener('resize', again);
  for (const ev of ['focusin', 'focusout']) document.addEventListener(ev, () => { if (phone()) setTimeout(again, 0); });

  return {
    /** Which game it is for; true: a window of its own, false: the whole screen. */
    free(isWide) { if (wide !== isWide) { wide = isWide; live = null; drag = null; document.body.classList.remove('gmoving'); } return kept().m === 'free'; },
    dress: paint,
    toggle() { const o = kept(); keep({ ...fit(o), m: o.m === 'free' ? 'full' : 'free' }); },
    EDGES: ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'],
  };
}
