// The lock's pattern: nine dots, joined with a finger, the mouse, or the keys 1 to 9 and Enter. Its value is the order of
// the dots ('0'..'8'). A dot passed over on the way is taken too, as on phones.

export const DOTS = 4;                               // the shortest pattern
export const isPattern = v => /^[0-8]{4,9}$/.test(v) && new Set(v).size === v.length;

/** done(value) once the finger is lifted. The drawing stays until clear(), or until the next one starts. */
export function patternPad(h, id, label, done) {
  const NS = 'http://www.w3.org/2000/svg', at = i => [50 + (i % 3) * 100, 50 + Math.floor(i / 3) * 100];
  const el = (n, a) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); return e; };
  const svg = el('svg', { viewBox: '0 0 300 300', 'aria-hidden': 'true' }), line = el('polyline', { points: '' }), dots = [];
  svg.append(line);
  for (let i = 0; i < 9; i++) { const [x, y] = at(i), g = el('g', {}); g.append(el('circle', { class: 'halo', cx: x, cy: y, r: 32 }), el('circle', { class: 'dot', cx: x, cy: y, r: 9 })); dots.push(g); svg.append(g); }
  let seq = [], finger = null, off = false;
  const draw = tip => { line.setAttribute('points', seq.map(i => at(i).join(',')).concat(tip ? [tip.join(',')] : []).join(' ')); dots.forEach((g, i) => g.classList.toggle('on', seq.includes(i))); };
  const clear = () => { seq = []; finger = null; draw(); };
  const add = i => {
    if (seq.includes(i)) return;
    if (seq.length) {
      const a = seq[seq.length - 1], mid = (a + i) / 2;
      if ((a % 3 + i % 3) % 2 === 0 && (Math.floor(a / 3) + Math.floor(i / 3)) % 2 === 0 && !seq.includes(mid)) seq.push(mid);
    }
    seq.push(i);
  };
  const point = e => { const r = svg.getBoundingClientRect(); return [(e.clientX - r.left) * 300 / r.width, (e.clientY - r.top) * 300 / r.height]; };
  const touch = p => { for (let i = 0; i < 9; i++) { const [x, y] = at(i); if (Math.hypot(p[0] - x, p[1] - y) <= 36) { add(i); return; } } };
  const end = () => { finger = null; draw(); if (seq.length) done(seq.join('')); };
  const pad = h('div', { class: 'pattern', id, tabindex: '0', role: 'application', 'aria-label': label,
    onpointerdown: e => { if (off || finger !== null || e.button) return; clear(); finger = e.pointerId; try { pad.setPointerCapture(finger); } catch (x) {} touch(point(e)); draw(point(e)); e.preventDefault(); pad.focus(); },
    onpointermove: e => { if (e.pointerId !== finger) return; const all = e.getCoalescedEvents ? e.getCoalescedEvents() : []; for (const m of all.length ? all : [e]) touch(point(m)); draw(point(e)); },
    onpointerup: e => { if (e.pointerId === finger) end(); },
    onpointercancel: e => { if (e.pointerId === finger) clear(); },
    onkeydown: e => {
      if (off || finger !== null || e.ctrlKey || e.altKey || e.metaKey) return;
      if (/^[1-9]$/.test(e.key)) { if (pad.dataset.keys !== '1') clear(); pad.dataset.keys = '1'; add(Number(e.key) - 1); draw(); }
      else if (e.key === 'Enter' && pad.dataset.keys === '1') { pad.dataset.keys = ''; end(); }
      else if (e.key === 'Backspace') { pad.dataset.keys = ''; clear(); } else return;
      e.preventDefault();
    } }, svg);
  return { el: pad, clear, focus: () => pad.focus({ preventScroll: true }), disable: b => { if (b === off) return; off = b; pad.classList.toggle('off', b); pad.setAttribute('aria-disabled', String(b)); if (b) clear(); } };
}
