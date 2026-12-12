// Billiards (8-ball): the table, the physics, the rules and the computer player. Pure functions, no screen.
//
// Both devices must see the very same shot end the very same way, so only the shot travels on the network
// (direction, power, spin, where the cue ball is placed, the called pocket) and each device works out the rest.
// For that the physics are deterministic: a fixed time step, and only + − × ÷ and Math.sqrt (exact in every
// JavaScript engine; no sin / cos / exp / pow, whose last digits may differ). Positions are rounded at the end.
//
// Units: millimetres and seconds, on a 9-foot table (playing area 2540 × 1270). x runs from the head rail
// (where the cue ball starts, on the left) to the foot rail; y from the top rail down.

export const W = 2540, H = 1270, R = 28.6;
export const HEAD_X = W / 4;                                   // the head string: behind it after a break foul / for the break
export const FOOT = { x: W * 3 / 4, y: H / 2 };
const DT = 1 / 400, MAX_STEPS = 400 * 40;                      // 2.5 ms steps; 40 s at most
const E_BALL = 0.95, E_RAIL = 0.78;
const ROLL = 140, DRAG = 0.12, STOP = 4;                       // rolling resistance (mm/s²), drag (1/s), stopped below (mm/s)
const VMIN = 200, VMAX = 6850;                                 // the cue ball's speed at power 1 … 100
export const MAX_SHOTS = 400;

// ------------------------------------------------------------------ the table
// Cushions are segments (the noses of the rails and the angled jaws of the pockets); a ball whose centre gets
// deep enough into a pocket mouth drops. Pockets: 0 top left, 1 top middle, 2 top right, 3 bottom left, 4 bottom middle, 5 bottom right.
const C = 95, S = 65;                                          // corner mouth from the corner along each rail; half the side mouth
export const POCKETS = [
  { x: -12, y: -12, r: 50 }, { x: W / 2, y: -20, r: 44 }, { x: W + 12, y: -12, r: 50 },
  { x: -12, y: H + 12, r: 50 }, { x: W / 2, y: H + 20, r: 44 }, { x: W + 12, y: H + 12, r: 50 },
];
/** Where to aim at each pocket (a little inside its mouth). */
export const AIM = [
  { x: 14, y: 14 }, { x: W / 2, y: -6 }, { x: W - 14, y: 14 }, { x: 14, y: H - 14 }, { x: W / 2, y: H + 6 }, { x: W - 14, y: H - 14 },
];
const seg = (ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, l = Math.sqrt(dx * dx + dy * dy); return { ax, ay, bx, by, dx, dy, l2: dx * dx + dy * dy, tx: dx / l, ty: dy / l }; };
export const RAILS = [
  // rails
  seg(C, 0, W / 2 - S, 0), seg(W / 2 + S, 0, W - C, 0), seg(C, H, W / 2 - S, H), seg(W / 2 + S, H, W - C, H),
  seg(0, C, 0, H - C), seg(W, C, W, H - C),
  // corner jaws
  seg(C, 0, C - 50, -40), seg(0, C, -40, C - 50), seg(W - C, 0, W - C + 50, -40), seg(W, C, W + 40, C - 50),
  seg(C, H, C - 50, H + 40), seg(0, H - C, -40, H - C + 50), seg(W - C, H, W - C + 50, H + 40), seg(W, H - C, W + 40, H - C + 50),
  // side jaws
  seg(W / 2 - S, 0, W / 2 - S + 20, -38), seg(W / 2 + S, 0, W / 2 + S - 20, -38), seg(W / 2 - S, H, W / 2 - S + 20, H + 38), seg(W / 2 + S, H, W / 2 + S - 20, H + 38),
];

// ------------------------------------------------------------------ helpers
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const num = v => typeof v === 'number' && Number.isFinite(v);
const round2 = v => Math.round(v * 100) / 100;
export const groupOf = n => n === 0 ? 'cue' : n === 8 ? 'eight' : n < 8 ? 's' : 't';    // solids 1–7, stripes 9–15
function rng(seed) {                                           // sfc32 seeded by a string: the same rack on both devices
  let a = 0x9e3779b9, b = 0x243f6a88, c = 0xb7e15162, d = 0;
  for (const ch of String(seed)) { d = Math.imul(d ^ ch.charCodeAt(0), 0x5bd1e995); a ^= d; b = Math.imul(b ^ (d >>> 13), 0x85ebca6b); }
  return () => { a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0; let t = (a + b) | 0; a = b ^ (b >>> 9); b = (c + (c << 3)) | 0; c = (c << 21) | (c >>> 11); d = (d + 1) | 0; t = (t + d) | 0; c = (c + t) | 0; return (t >>> 0) / 4294967296; };
}

/** The rack: 8 in the middle, a solid and a stripe in the back corners, the rest shuffled from the seed. */
function rack(seed) {
  const R2 = 2 * R + 0.3, ROW = Math.sqrt(3) * (R + 0.15);
  const spots = [];
  for (let k = 0; k < 5; k++) for (let j = 0; j <= k; j++) spots.push({ x: FOOT.x + k * ROW, y: H / 2 + (j - k / 2) * R2 });
  const rnd = rng(seed + '/pool');
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const solids = shuffle([1, 2, 3, 4, 5, 6, 7]), stripes = shuffle([9, 10, 11, 12, 13, 14, 15]);
  const flip = rnd() < 0.5;
  const order = Array(15).fill(0);
  order[4] = 8;                                                // row 3, middle
  order[10] = flip ? solids.pop() : stripes.pop(); order[14] = flip ? stripes.pop() : solids.pop();   // back corners
  const rest = shuffle([...solids, ...stripes]);
  for (let i = 0; i < 15; i++) if (!order[i]) order[i] = rest.pop();
  return [{ n: 0, x: HEAD_X - 120, y: H / 2, in: false }, ...order.map((n, i) => ({ n, x: round2(spots[i].x), y: round2(spots[i].y), in: false }))];
}

// ------------------------------------------------------------------ the physics
/**
 * Plays a shot from balls (not changed). shot: { ux, uy (unit direction), v (speed), sx, sy (spin −1…1) }.
 * Returns the balls at rest and what happened. With record = true, also positions every 10 ms and the hits (for the screen).
 */
export function simulate(balls0, shot, record = false) {
  const B = balls0.map(b => ({ n: b.n, x: b.x, y: b.y, vx: 0, vy: 0, in: b.in, moving: false }));
  const cue = B.find(b => b.n === 0);
  const ev = { first: -1, rails: new Set(), railAfter: false, pocketed: [], cueIn: false, hits: 0 };
  const frames = record ? [] : null, sounds = record ? [] : null;
  cue.vx = shot.ux * shot.v; cue.vy = shot.uy * shot.v; cue.moving = true;
  // spin: follow / draw takes effect after the cue ball meets the first ball; side spin at the cushions
  let follow = shot.sy, side = shot.sx, extraX = 0, extraY = 0;
  const dirX = shot.ux, dirY = shot.uy;
  let step = 0;
  const snap = () => { const f = new Float32Array(B.length * 2); B.forEach((b, i) => { f[2 * i] = b.in ? NaN : b.x; f[2 * i + 1] = b.y; }); frames.push(f); };
  if (record) snap();
  for (; step < MAX_STEPS; step++) {
    let any = false;
    // move, with resistance
    for (const b of B) {
      if (b.in || !b.moving) continue;
      if (b === cue && (extraX || extraY)) {                     // follow / draw passing into the motion
        const tx = extraX * 0.06, ty = extraY * 0.06;
        b.vx += tx; b.vy += ty; extraX -= tx; extraY -= ty;
        if (extraX * extraX + extraY * extraY < 1) { extraX = 0; extraY = 0; }
      }
      const s = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
      const ns = s - (ROLL + DRAG * s) * DT;
      if (ns <= STOP && !(b === cue && (extraX || extraY))) { b.vx = 0; b.vy = 0; b.moving = false; continue; }
      if (ns > 0) { const k = ns / s; b.vx *= k; b.vy *= k; }
      b.x += b.vx * DT; b.y += b.vy * DT;
      any = true;
    }
    if (follow) follow -= follow * 0.25 * DT;                     // the spin fades as the ball travels
    // balls on balls (in a fixed order: the same on every device)
    for (let i = 0; i < B.length; i++) {
      const a = B[i]; if (a.in) continue;
      for (let j = i + 1; j < B.length; j++) {
        const b = B[j]; if (b.in || (!a.moving && !b.moving)) continue;
        const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
        if (d2 >= 4 * R * R || d2 === 0) continue;
        const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
        const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        const push = (2 * R - d) / 2;                           // apart, half each
        a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
        if (vn >= 0) continue;
        const jn = -(1 + E_BALL) / 2 * vn;
        a.vx -= jn * nx; a.vy -= jn * ny; b.vx += jn * nx; b.vy += jn * ny;
        a.moving = b.moving = true;
        ev.hits++;
        if (a === cue || b === cue) {
          const other = a === cue ? b : a;
          if (ev.first < 0) {
            ev.first = other.n;
            // follow (+) or draw (−): a push along the shot's line, as strong as the hit
            if (follow) { const k = follow * -vn * 0.55; extraX = dirX * k; extraY = dirY * k; follow = 0; }
          }
        }
        if (record) sounds.push({ t: step * DT, k: 'ball', v: -vn });
      }
    }
    // cushions and pockets
    for (const b of B) {
      if (b.in || !b.moving) continue;
      if (b.x > R + 1 && b.x < W - R - 1 && b.y > R + 1 && b.y < H - R - 1) continue;   // nowhere near a rail
      for (let p = 0; p < POCKETS.length; p++) {
        const P = POCKETS[p], dx = b.x - P.x, dy = b.y - P.y;
        if (dx * dx + dy * dy < P.r * P.r || b.x < -70 || b.x > W + 70 || b.y < -70 || b.y > H + 70) {
          let pk = p;
          if (!(dx * dx + dy * dy < P.r * P.r)) {               // gone over a jaw: the nearest pocket
            let best = Infinity;
            POCKETS.forEach((Q, q) => { const ex = b.x - Q.x, ey = b.y - Q.y, e = ex * ex + ey * ey; if (e < best) { best = e; pk = q; } });
          }
          b.in = true; b.moving = false; b.vx = b.vy = 0;
          ev.pocketed.push({ n: b.n, p: pk });
          if (b === cue) ev.cueIn = true;
          if (record) sounds.push({ t: step * DT, k: 'pocket', v: 1 });
          break;
        }
      }
      if (b.in) continue;
      for (const s of RAILS) {
        const t = Math.max(0, Math.min(1, ((b.x - s.ax) * s.dx + (b.y - s.ay) * s.dy) / s.l2));
        const cx = s.ax + s.dx * t, cy = s.ay + s.dy * t;
        const dx = b.x - cx, dy = b.y - cy, d2 = dx * dx + dy * dy;
        if (d2 >= R * R || d2 === 0) continue;
        const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
        b.x = cx + nx * R; b.y = cy + ny * R;
        const vn = b.vx * nx + b.vy * ny;
        if (vn >= 0) continue;
        b.vx -= (1 + E_RAIL) * vn * nx; b.vy -= (1 + E_RAIL) * vn * ny;
        if (b === cue && side) {                                // side spin: off the cushion, more to the side it was struck
          const sp = Math.sqrt(b.vx * b.vx + b.vy * b.vy) || 1;
          const rx = -b.vy / sp, ry = b.vx / sp;                // to the right of its new direction
          const tdot = rx * -ny + ry * nx;                      // that side, along the cushion
          const k = side * -vn * 0.35;
          b.vx += -ny * tdot * k; b.vy += nx * tdot * k;
          side *= 0.5;
        }
        if (ev.first >= 0) { ev.railAfter = true; if (b.n !== 0) ev.rails.add(b.n); }
        if (record) sounds.push({ t: step * DT, k: 'rail', v: -vn });
      }
    }
    if (record && step % 4 === 3) snap();
    if (!any && !extraX && !extraY) break;
  }
  if (record) snap();
  const out = B.map(b => ({ n: b.n, x: b.in ? 0 : round2(b.x), y: b.in ? 0 : round2(b.y), in: b.in }));
  return { balls: out, ev: { first: ev.first, rails: ev.rails.size, railAfter: ev.railAfter, pocketed: ev.pocketed, cueIn: ev.cueIn, hits: ev.hits }, frames, sounds, steps: step };
}

/** A move's shot in physical terms: the integers that travel, made into a unit direction, a speed and spin. */
export function shotOf(m) {
  if (!m || !Number.isFinite(m.dx) || !Number.isFinite(m.dy) || (!m.dx && !m.dy) || !Number.isFinite(m.p)) throw new Error('not a shot');
  const l = Math.sqrt(m.dx * m.dx + m.dy * m.dy), q = m.p / 100;
  return { ux: m.dx / l, uy: m.dy / l, v: VMIN + (VMAX - VMIN) * q * Math.sqrt(q), sx: m.sx / 50, sy: m.sy / 50 };
}

// ------------------------------------------------------------------ the rules (8-ball, after the WPA rules, simplified where noted)
/** Is (x, y) a place where the cue ball may be put? */
export function canPlace(s, x, y) {
  if (!num(x) || !num(y) || x < R || x > W - R || y < R || y > H - R) return false;
  if (s.bih === 'kitchen' && x > HEAD_X) return false;
  return s.b.every(b => b.n === 0 || b.in || (b.x - x) * (b.x - x) + (b.y - y) * (b.y - y) >= 4 * R * R + 1);
}
const left = (s, g) => s.b.filter(b => !b.in && groupOf(b.n) === g).length;
/** What player p must hit first: 'open', 's', 't' or 'eight'. */
export function targetOf(s, p) {
  if (s.open) return 'open';
  const g = s.grp[p];
  return left(s, g) ? g : 'eight';
}
/** Puts the 8 back on the foot spot (or the nearest free place toward the foot rail). */
function respot(balls, n) {
  const b = balls.find(x => x.n === n);
  for (let x = FOOT.x; x < W - R; x += 2) {
    if (balls.every(o => o === b || o.in || (o.x - x) * (o.x - x) + (o.y - FOOT.y) * (o.y - FOOT.y) >= 4 * R * R + 1)) { Object.assign(b, { x, y: FOOT.y, in: false }); return; }
  }
  Object.assign(b, { x: FOOT.x, y: FOOT.y, in: false });
}

// the table's look, chosen by the one who invites (the same on both screens; it changes nothing in the play)
export const FELTS = ['green', 'grass', 'blue', 'red', 'wine', 'purple', 'teal', 'tan', 'black'];
export const FRAMES = ['walnut', 'oak', 'mahogany', 'black', 'white'];
// clock (since 1.3.7): seconds for each shot, 0 = open play; the time running out is a foul
export const CLOCKS = [0, 15, 30, 60];
// the cue (since 1.7.0): chosen by the one who invites, for their own cue only; the other plays with the classic one.
// Only a look: a device that does not know it simply draws the classic cue for both.
export const CUES = ['classic', 'ebony', 'royal', 'carbon', 'rose', 'gold'];

export const pool = {
  // two: 1 (since 1.3.7, only between devices that both have it): after a foul the other player has two shots, from where
  // the cue ball lies (behind the line if it went in); without it (1.3.6), ball in hand anywhere
  // any8: 1 (2.0, only between devices that both have it): the last black wins in any pocket; without it, only in the called one
  options: o => ({ style: ['us', 'uk'].includes(o && o.style) ? o.style : 'us', felt: FELTS.includes(o && o.felt) ? o.felt : 'red', frame: FRAMES.includes(o && o.frame) ? o.frame : 'walnut', ...(o && o.two === 1 ? { two: 1 } : {}), ...(o && (o.any8 === 1 || o.black === 'any') ? { any8: 1 } : {}), ...(o && CLOCKS.includes(o.clock) && o.clock ? { clock: o.clock } : {}), ...(o && o.guide === 'off' ? { guide: 'off' } : {}), ...(o && CUES.includes(o.cue) && o.cue !== 'classic' ? { cue: o.cue } : {}) }),
  init: (o, first, seed) => {
    const opt = pool.options(o);
    return { ...opt, b: rack(String(seed || '')), turn: first, grp: [null, null], open: true, bih: 'kitchen', brk: true, n: 0, over: false, winner: null, why: null, last: null, extra: 0 };
  },
  /**
   * m: { dx, dy (integers, the direction), p (power 1–100), sx, sy (spin, −50…50, inside the circle),
   *      cx, cy (where the cue ball goes, when it is in hand), call (the pocket, when shooting at the 8) }
   */
  move(s, p, m) {
    if (s.over || p !== s.turn || !m || typeof m !== 'object') return null;
    if (m.timeout === 1) return timedOut(s, p);
    if (!int(m.dx, -1e6, 1e6) || !int(m.dy, -1e6, 1e6) || (!m.dx && !m.dy) || !int(m.p, 1, 100)) return null;
    if (!int(m.sx, -50, 50) || !int(m.sy, -50, 50) || m.sx * m.sx + m.sy * m.sy > 2500) return null;
    const balls = s.b.map(b => ({ ...b }));
    const cue = balls[0];
    if (s.bih) {
      if (!canPlace(s, m.cx, m.cy)) return null;
      Object.assign(cue, { x: round2(m.cx), y: round2(m.cy), in: false });
    } else if (m.cx !== undefined || m.cy !== undefined) return null;
    const target = targetOf(s, p);
    if (target === 'eight') { if (!(s.any8 && m.call === undefined) && !int(m.call, 0, 5)) return null; }
    else if (m.call !== undefined) return null;

    const r = simulate(balls, shotOf(m));
    const ev = r.ev, nb = r.balls;
    const potted = ev.pocketed.map(x => x.n).filter(n => n !== 0);
    const eight = ev.pocketed.find(x => x.n === 8);
    let foul = null;
    if (ev.cueIn) foul = 'scratch';
    else if (ev.first < 0) foul = 'nohit';
    else if (!s.brk && target === 'eight' && ev.first !== 8) foul = 'wrongfirst';
    else if (!s.brk && target !== 'open' && target !== 'eight' && groupOf(ev.first) !== target) foul = 'wrongfirst';
    else if (!s.brk && target === 'open' && ev.first === 8) foul = 'wrongfirst';
    else if (s.brk && !potted.length && ev.rails < 4) foul = 'weakbreak';
    else if (!s.brk && !potted.length && !ev.railAfter) foul = 'norail';

    const n = { ...s, b: nb, grp: s.grp.slice(), n: s.n + 1, brk: false, bih: null,
      last: { p, m, first: ev.first, pocketed: ev.pocketed, foul, target, ms: Math.round(r.steps * DT * 1000) } };
    // the 8
    if (eight) {
      if (s.brk) { respot(nb, 8); n.last.respot = true; }
      else {
        const win = target === 'eight' && !foul && (s.any8 === 1 || eight.p === m.call);
        return Object.assign(n, { over: true, winner: win ? p : 1 - p, why: win ? 'eight' : foul ? 'eightfoul' : target !== 'eight' ? 'eightearly' : 'eightwrong' });
      }
    }
    // groups: decided by the first ball legally potted after the break
    if (s.open && !s.brk && !foul) {
      const firstPot = ev.pocketed.find(x => x.n !== 0 && x.n !== 8);
      if (firstPot) { const g = groupOf(firstPot.n); n.grp[p] = g; n.grp[1 - p] = g === 's' ? 't' : 's'; n.open = false; n.last.assigned = g; }
    }
    const mine = n.open ? potted.filter(x => x !== 8).length : potted.filter(x => groupOf(x) === n.grp[p]).length;
    n.extra = 0;
    if (foul && s.two) {
      // two shots for the other player; the cue ball stays where it is, or goes behind the line if it went in
      n.turn = 1 - p; n.extra = 1;
      n.bih = ev.cueIn ? 'kitchen' : null;
    } else if (foul) {
      n.turn = 1 - p;
      n.bih = s.brk && ev.cueIn ? 'kitchen' : 'any';
    } else if (mine > 0 || (s.brk && potted.length)) { n.turn = p; n.extra = s.extra || 0; }      // a free shot not used yet is kept
    else if (s.extra) { n.turn = p; n.extra = s.extra - 1; n.last.second = true; }                // the second of two shots
    else n.turn = 1 - p;
    if (ev.cueIn) { const c = nb[0]; c.in = true; }
    if (n.n >= MAX_SHOTS) Object.assign(n, { over: true, winner: -1, why: 'long' });
    return n;
  },
};

/** The shot clock ran out (said by the player's own device): a foul; the balls stay as they are. */
function timedOut(s, p) {
  if (!s.clock) return null;
  const n = { ...s, b: s.b.map(b => ({ ...b })), grp: s.grp.slice(), n: s.n + 1, brk: false, turn: 1 - p, extra: 0,
    last: { p, m: { timeout: 1 }, first: -1, pocketed: [], foul: 'time', target: targetOf(s, p), ms: 0 } };
  if (s.two) { n.extra = 1; n.bih = s.bih === 'kitchen' || s.brk ? 'kitchen' : null; }
  else n.bih = s.brk ? 'kitchen' : 'any';
  if (n.n >= MAX_SHOTS) Object.assign(n, { over: true, winner: -1, why: 'long' });
  return n;
}

/** Where to put the cue ball when the player does not say: behind the head string or anywhere, the first free place. */
export function defaultSpot(s) {
  const tries = [[HEAD_X - 120, H / 2], [HEAD_X - 200, H / 2 - 150], [HEAD_X - 200, H / 2 + 150], [W / 2, H / 2]];
  for (const [x, y] of tries) if (canPlace(s, x, y)) return { x, y };
  for (let x = R + 2; x < (s.bih === 'kitchen' ? HEAD_X : W - R); x += 30) for (let y = R + 2; y < H - R; y += 30) if (canPlace(s, x, y)) return { x, y };
  return { x: HEAD_X - 120, y: H / 2 };
}

// ------------------------------------------------------------------ the computer player
// It thinks like a player: for each ball it may pot and each pocket, the "ghost ball" aim; it skips shots
// with something in the way, plays the promising ones through the physics, and keeps the best (by level:
// the easy one aims badly and thinks little; the pro thinks of where the cue ball stops, and plays safe).
const LV = { easy: { err: 0.035, tries: 6, look: false }, medium: { err: 0.016, tries: 14, look: false }, hard: { err: 0.006, tries: 26, look: true }, pro: { err: 0.0018, tries: 40, look: true } };

function clear(balls, ax, ay, bx, by, skip) {                   // no ball within 2R of the segment a→b (but those in skip)
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
  for (const o of balls) {
    if (o.in || skip.includes(o.n)) continue;
    const t = Math.max(0, Math.min(1, ((o.x - ax) * dx + (o.y - ay) * dy) / l2));
    const cx = ax + dx * t - o.x, cy = ay + dy * t - o.y;
    if (cx * cx + cy * cy < 4 * R * R * 0.98) return false;
  }
  return true;
}
/** The shots worth trying from state s for player p (cue ball at (cx, cy)), easiest first. */
function candidates(s, p, cx, cy) {
  const target = targetOf(s, p), out = [];
  const ok = n => target === 'open' ? n !== 0 && n !== 8 : target === 'eight' ? n === 8 : groupOf(n) === target;
  const balls = s.b.map(b => b.n === 0 ? { ...b, x: cx, y: cy, in: false } : b);
  for (const o of balls) {
    if (o.in || !ok(o.n)) continue;
    for (let k = 0; k < 6; k++) {
      const P = AIM[k], px = P.x - o.x, py = P.y - o.y, pl = Math.sqrt(px * px + py * py);
      const gx = o.x - px / pl * 2 * R, gy = o.y - py / pl * 2 * R;        // the ghost ball
      const ax = gx - cx, ay = gy - cy, al = Math.sqrt(ax * ax + ay * ay);
      if (al < 1) continue;
      const cut = (ax * px + ay * py) / (al * pl);                          // 1 = straight in
      if (cut < 0.2) continue;
      if (!clear(balls, cx, cy, gx, gy, [0, o.n]) || !clear(balls, o.x, o.y, P.x, P.y, [o.n])) continue;
      const ease = cut * cut / (1 + al / 1500 + pl / 1200);
      // enough speed to get there, a little more
      const need = Math.sqrt(2 * ROLL * (al + pl / (cut * cut + 0.05))) * 1.5 + 300;
      out.push({ ball: o.n, pocket: k, ux: ax / al, uy: ay / al, ease, need });
    }
  }
  return out.sort((a, b) => b.ease - a.ease);
}
const powerFor = v => { for (let p = 1; p <= 100; p++) { const q = p / 100; if (VMIN + (VMAX - VMIN) * q * Math.sqrt(q) >= v) return p; } return 100; };
const toMove = (ux, uy, p, sx, sy, extra) => ({ dx: Math.round(ux * 1e6), dy: Math.round(uy * 1e6), p, sx, sy, ...extra });
function rotate(ux, uy, a) { const c = Math.cos(a), sn = Math.sin(a); return [ux * c - uy * sn, ux * sn + uy * c]; }

/** Score of the position after a shot, for player p (higher is better). */
function judge(s0, n, p, lookAhead) {
  if (!n) return -1e9;
  if (n.over) return n.winner === p ? 1e6 : n.winner === -1 ? 0 : -1e6;
  let v = 0;
  if (n.turn === p) {
    v += 1000;
    if (!n.open) v += (7 - left(n, n.grp[p])) * 60;
    if (lookAhead && !n.b[0].in) { const c = candidates(n, p, n.b[0].x, n.b[0].y); v += c.length ? 300 * c[0].ease + 20 * Math.min(c.length, 4) : -200; }
  } else {
    v -= n.last.foul ? 600 : 100;                               // a foul gives the ball in hand away
    if (lookAhead && !n.bih && !n.b[0].in) { const c = candidates(n, 1 - p, n.b[0].x, n.b[0].y); v -= c.length ? 400 * c[0].ease : -150; }   // safety: leave nothing
  }
  if (!n.open && n.grp[p]) v -= left(n, n.grp[p]) * 15;
  return v;
}

/** The computer's move for player p (it must be p's turn). */
export function poolAi(s, p, level, rnd = Math.random) {
  const L = LV[level] || LV.medium;
  let place = null;
  if (s.bih) {                                                  // ball in hand: the spot with the easiest shot
    let best = null;
    const xs = s.bih === 'kitchen' ? [HEAD_X - 60, HEAD_X - 180, HEAD_X - 320] : [W * 0.15, W * 0.3, W * 0.45, W * 0.6, W * 0.75, W * 0.88];
    const n = L.look ? 1 : 0;
    for (const x of xs) for (const y of [H * 0.2, H * 0.35, H * 0.5, H * 0.65, H * 0.8]) {
      if (!canPlace(s, x, y)) continue;
      const c = candidates(s, p, x, y);
      const e = c.length ? c[0].ease : -1 + rnd() * 0.01;
      if (!best || e > best.e) best = { x, y, e };
    }
    if (!best || (level === 'easy' && rnd() < 0.5)) best = defaultSpot(s);
    place = { cx: round2(best.x), cy: round2(best.y) };
  }
  const cx = place ? place.cx : s.b[0].x, cy = place ? place.cy : s.b[0].y;
  const extra = { ...(place || {}) };
  if (s.brk) {                                                  // the break: hard into the head of the rack
    const ax = FOOT.x - cx, ay = FOOT.y - cy + (rnd() - 0.5) * 6, l = Math.sqrt(ax * ax + ay * ay);
    return toMove(ax / l, ay / l, level === 'easy' ? 75 : 95, 0, level === 'pro' ? -10 : 0, extra);
  }
  const target = targetOf(s, p);
  const cands = candidates(s, p, cx, cy).slice(0, Math.max(3, Math.round(L.tries / 3)));
  const tries = [];
  for (const c of cands) {
    for (const [pm, sy] of [[1, 0], [1.3, 12], [1.15, -14], [1.8, 0]].slice(0, L.look ? 4 : 2)) {
      const p1 = powerFor(c.need * pm);
      tries.push(toMove(c.ux, c.uy, p1, 0, sy, { ...extra, ...(target === 'eight' ? { call: c.pocket } : {}) }));
    }
  }
  // nothing to pot: shots in many directions (a kick, a safety), judged by playing them
  const spread = Math.max(8, L.tries - tries.length);
  for (let i = 0; i < spread; i++) {
    const a = rnd() * Math.PI * 2;
    tries.push(toMove(Math.cos(a), Math.sin(a), 20 + Math.floor(rnd() * 50), 0, 0, { ...extra, ...(target === 'eight' ? { call: Math.floor(rnd() * 6) } : {}) }));
  }
  let best = null;
  const base = { ...s, b: s.b.map(b => b.n === 0 && place ? { ...b, x: cx, y: cy, in: false } : b) };
  for (const m of tries) {
    // judged as aimed, then played with the level's unsteady hand
    const n = pool.move(s, p, m);
    const v = judge(base, n, p, L.look) + rnd() * 5;
    if (!best || v > best.v) best = { m, v };
  }
  let m = best ? best.m : toMove(1, 0, 40, 0, 0, extra);
  if (L.err) {
    const l = Math.sqrt(m.dx * m.dx + m.dy * m.dy);
    const g = (rnd() + rnd() + rnd() - 1.5) * 2 * L.err;        // about normal
    const [ux, uy] = rotate(m.dx / l, m.dy / l, g);
    const p1 = Math.max(1, Math.min(100, Math.round(m.p * (1 + (rnd() - 0.5) * L.err * 8))));
    m = { ...m, dx: Math.round(ux * 1e6), dy: Math.round(uy * 1e6), p: p1 };
    if (!m.dx && !m.dy) m.dx = 1;
  }
  return m;
}
