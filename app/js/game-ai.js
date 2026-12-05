// The computer player, for playing alone on this device. Pure functions over the same rules (game-rules.js),
// so the computer can only make moves the rules accept. Four levels: easy, medium, hard, pro.
// Runs in a worker (game-ai-worker.js) so a long think never freezes the screen.
import { GAMES, INNER } from './game-rules.js';

export const LEVELS = ['easy', 'medium', 'hard', 'pro'];
const DEPTH = {
  ttt: [1, 2, 4, 10], c4: [1, 3, 6, 12], dama: [1, 2, 4, 9], rev: [1, 2, 4, 9], man: [1, 3, 7, 14], chess: [1, 2, 3, 6], dots: [1, 2, 3, 5],
};
const TIME = [150, 400, 1000, 2200];               // milliseconds of thinking at most, by level
const RANDOM = [0.45, 0.15, 0.04, 0];              // chance of a plain random move, by level
const WIN = 1e6;

/** The computer's move for player p in state st (it must be p's turn). */
export function bestMove(g, st, p, level, rnd = Math.random) {
  const lv = Math.max(0, LEVELS.indexOf(level));
  const all = movesOf(g, st);
  if (!all.length) return null;
  if (all.length === 1) return all[0];
  if (rnd() < RANDOM[lv]) return all[Math.floor(rnd() * all.length)];
  if (g === 'chess') return chessMove(st, lv, rnd) || all[0];
  if (g === 'dots') return dotsMove(st, p, lv, rnd, all);
  return search(g, st, p, DEPTH[g][lv], Date.now() + TIME[lv], rnd, all);
}

/** Every legal move of the player whose turn it is. */
export function movesOf(g, s) {
  if (s.over) return [];
  const out = [];
  if (g === 'ttt') s.b.forEach((v, i) => { if (v === -1) out.push({ i }); });
  else if (g === 'c4') { for (let c = 0; c < s.W; c++) if (GAMES.c4.drop(s, c) >= 0) out.push({ c }); }
  else if (g === 'dots') { for (let r = 0; r <= s.N; r++) for (let c = 0; c < s.N; c++) if (s.H[r][c] === -1) out.push({ k: 'h', r, c }); for (let r = 0; r < s.N; r++) for (let c = 0; c <= s.N; c++) if (s.V[r][c] === -1) out.push({ k: 'v', r, c }); }
  else if (g === 'dama') { for (let f = 0; f < s.b.length; f++) for (const x of GAMES.dama.targets(s, f)) out.push({ f, t: x.t }); }
  else if (g === 'chess') { for (let f = 0; f < 64; f++) for (const x of GAMES.chess.targets(s, f)) out.push({ f, t: x.t, ...(s.b[f].t === 'p' && (x.t < 8 || x.t >= 56) ? { pr: 'q' } : {}) }); }
  else if (g === 'rev') for (const i of GAMES.rev.moves(s)) out.push({ i });
  else if (g === 'man') { for (let i = 0; i < 6; i++) if (s.b[GAMES.man.pit(s.turn, i)]) out.push({ i }); }
  return out;
}

// ------------------------------------------------------------------ minimax with alpha-beta, by deepening
// Values are from the computer's side (me); a player who moves again (a chain of jumps, a seed in the store,
// the other passing) is handled because the side to move is read from each state.
function search(g, st, me, maxDepth, deadline, rnd, rootMoves) {
  const R = GAMES[g];
  let best = rootMoves[Math.floor(rnd() * rootMoves.length)], out = false;
  const ordered = rootMoves.map(m => ({ m, s: R.move(st, st.turn, m), v: 0 })).filter(x => x.s);
  const ab = (s, depth, a, b) => {
    if (Date.now() > deadline) { out = true; return 0; }
    if (s.over) return s.winner === me ? WIN + depth : s.winner === -1 ? 0 : -WIN - depth;
    if (depth === 0) return evaluate(g, s, me);
    const ms = order(g, s, movesOf(g, s));
    if (s.turn === me) {
      let v = -Infinity;
      for (const m of ms) { const n = R.move(s, s.turn, m); if (!n) continue; v = Math.max(v, ab(n, depth - 1, a, b)); a = Math.max(a, v); if (a >= b || out) break; }
      return v === -Infinity ? evaluate(g, s, me) : v;
    }
    let v = Infinity;
    for (const m of ms) { const n = R.move(s, s.turn, m); if (!n) continue; v = Math.min(v, ab(n, depth - 1, a, b)); b = Math.min(b, v); if (a >= b || out) break; }
    return v === Infinity ? evaluate(g, s, me) : v;
  };
  for (let d = 1; d <= maxDepth; d++) {
    let a = -Infinity, top = null;
    for (const x of ordered) {
      x.v = ab(x.s, d - 1, a, Infinity) + rnd() * 0.01;     // the tiny noise picks among equal moves
      if (out) break;
      if (!top || x.v > top.v) top = x;
      a = Math.max(a, x.v);
    }
    if (out) break;
    best = top.m;
    if (top.v > WIN / 2) break;                              // a sure win found
    ordered.sort((p, q) => q.v - p.v);                       // the best first next time: alpha-beta cuts more
  }
  return best;
}

function order(g, s, ms) {
  if (g === 'c4') { const mid = (s.W - 1) / 2; return ms.sort((a, b) => Math.abs(a.c - mid) - Math.abs(b.c - mid)); }
  if (g === 'dama') return ms.sort((a, b) => (Math.abs(b.t - b.f) > s.N + 1 ? 1 : 0) - (Math.abs(a.t - a.f) > s.N + 1 ? 1 : 0));
  return ms;
}

function evaluate(g, s, me) {
  const foe = 1 - me;
  if (g === 'ttt') {
    let v = 0;
    for (const l of INNER.linesOf(s.N, s.K)) {
      let a = 0, b = 0;
      for (const i of l) { if (s.b[i] === me) a++; else if (s.b[i] === foe) b++; }
      if (a && !b) v += 10 ** a; else if (b && !a) v -= 10 ** b;
    }
    return v;
  }
  if (g === 'c4') {
    const W = s.W, H = s.H; let v = 0;
    const cell = (r, c) => s.b[r * W + c];
    for (let r = 0; r < H; r++) { if (cell(r, Math.floor(W / 2)) === me) v += 3; else if (cell(r, Math.floor(W / 2)) === foe) v -= 3; }
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
      const er = r + 3 * dr, ec = c + 3 * dc;
      if (er < 0 || er >= H || ec < 0 || ec >= W) continue;
      let a = 0, b = 0;
      for (let k = 0; k < 4; k++) { const x = cell(r + k * dr, c + k * dc); if (x === me) a++; else if (x === foe) b++; }
      if (a && !b) v += a === 3 ? 50 : a === 2 ? 5 : 1; else if (b && !a) v -= b === 3 ? 60 : b === 2 ? 5 : 1;
    }
    return v;
  }
  if (g === 'dama') {
    const N = s.N || 8; let v = 0;
    s.b.forEach((pc, i) => {
      if (!pc) return;
      const r = Math.floor(i / N), adv = pc.k ? 0 : (pc.p === 0 ? N - 1 - r : r);
      const val = (pc.k ? 175 : 100) + adv * 4 + ((i % N === 0 || i % N === N - 1) ? 6 : 0);
      v += pc.p === me ? val : -val;
    });
    return v;
  }
  if (g === 'rev') {
    const N = s.N, edge = i => { const r = Math.floor(i / N), c = i % N; return [r === 0 || r === N - 1, c === 0 || c === N - 1]; };
    let v = 0;
    s.b.forEach((x, i) => {
      if (x === -1) return;
      const [er, ec] = edge(i), r = Math.floor(i / N), c = i % N;
      let w = er && ec ? 120 : er || ec ? 12 : 1;
      // next to an empty corner: dangerous
      const near = (rr, cc) => Math.abs(r - rr) <= 1 && Math.abs(c - cc) <= 1 && !(er && ec);
      for (const [rr, cc] of [[0, 0], [0, N - 1], [N - 1, 0], [N - 1, N - 1]]) if (near(rr, cc) && s.b[rr * N + cc] === -1) w = -40;
      v += x === me ? w : -w;
    });
    const mob = INNER.rvMoves(s.b, N, me).length - INNER.rvMoves(s.b, N, foe).length;
    return v + mob * 6;
  }
  if (g === 'man') {
    const mine = me === 0 ? 6 : 13, theirs = me === 0 ? 13 : 6;
    const side = q => (q === 0 ? s.b.slice(0, 6) : s.b.slice(7, 13)).reduce((a, x) => a + x, 0);
    return (s.b[mine] - s.b[theirs]) * 10 + (side(me) - side(foe)) * 2;
  }
  return 0;
}

// ------------------------------------------------------------------ dots and boxes
// Take any box that can be closed; otherwise draw a line that gives nothing away; when every line gives
// something away, give the smallest chain. "pro" also searches the end of the game exactly.
function dotsMove(s, me, lv, rnd, all) {
  const sidesOf = (st, r, c) => (st.H[r][c] !== -1) + (st.H[r + 1][c] !== -1) + (st.V[r][c] !== -1) + (st.V[r][c + 1] !== -1);
  const boxesOf = m => m.k === 'h' ? [[m.r - 1, m.c], [m.r, m.c]] : [[m.r, m.c - 1], [m.r, m.c]];
  const valid = ([r, c]) => r >= 0 && c >= 0 && r < s.N && c < s.N;
  const closes = all.filter(m => boxesOf(m).some(b => valid(b) && sidesOf(s, b[0], b[1]) === 3));
  const safe = all.filter(m => boxesOf(m).every(b => !valid(b) || sidesOf(s, b[0], b[1]) < 2));
  const pick = a => a[Math.floor(rnd() * a.length)];
  if (lv === 3 && all.length <= 12) {
    const deep = search('dots', s, me, 30, Date.now() + TIME[3], rnd, all);
    if (deep) return deep;
  }
  if (closes.length) return pick(closes);
  if (safe.length) return pick(safe);
  if (lv === 0) return pick(all);
  // every move gives something: give the move after which the other can take the fewest boxes
  let best = null, bestN = Infinity;
  for (const m of all) {
    let st = GAMES.dots.move(s, s.turn, m), n = 0;
    if (!st) continue;
    // let the other side take greedily, count what they get
    for (let guard = 0; guard < 80 && !st.over; guard++) {
      const ms = movesOf('dots', st).filter(x => boxesOf(x).some(b => valid(b) && sidesOf(st, b[0], b[1]) === 3));
      if (!ms.length || st.turn === me) break;
      const before = st.pts[st.turn]; st = GAMES.dots.move(st, st.turn, ms[0]); n += st.pts[1 - me] - before;
    }
    if (n < bestN) { bestN = n; best = m; }
  }
  return best || pick(all);
}

// ------------------------------------------------------------------ chess
// Alpha-beta over the board with piece values and square tables, captures searched a little further, by deepening.
const VAL = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
const PST = {
  p: [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5, 0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
  n: [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
  b: [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
  r: [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
  q: [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5, 0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
  k: [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20],
};
function chEval(b, side) {                               // from the point of view of `side` (0 white, 1 black)
  let v = 0;
  for (let i = 0; i < 64; i++) {
    const x = b[i]; if (!x) continue;
    const sq = x.p === 0 ? i : (7 - (i >> 3)) * 8 + (i & 7);    // the tables are written for white
    const w = VAL[x.t] + PST[x.t][sq];
    v += x.p === side ? w : -w;
  }
  return v;
}
function chMoves(s) {
  const out = [];
  for (let f = 0; f < 64; f++) { const x = s.b[f]; if (!x || x.p !== s.side) continue; for (const mv of INNER.chLegal(s, f)) out.push({ f, mv, cap: s.b[mv.t] ? VAL[s.b[mv.t].t] - VAL[x.t] / 10 : mv.ep !== undefined ? 90 : -1 }); }
  return out.sort((a, b) => b.cap - a.cap);
}
function chNext(s, m) { const a = INNER.chApply(s, m.f, m.mv, 'q'); return { b: a.b, cs: a.cs, ep: a.ep, side: 1 - s.side }; }
function chessMove(st, lv, rnd) {
  const deadline = Date.now() + TIME[lv] * (lv === 3 ? 1.6 : 1), maxD = DEPTH.chess[lv];
  let out = false, nodes = 0;
  const quiesce = (s, a, b, d) => {
    const stand = chEval(s.b, s.side);
    if (stand >= b || d === 0) return stand;
    if (stand > a) a = stand;
    for (const m of chMoves(s)) {
      if (m.cap < 0) break;
      const v = -quiesce(chNext(s, m), -b, -a, d - 1);
      if (v >= b) return v; if (v > a) a = v;
    }
    return a;
  };
  const nega = (s, d, a, b, ply) => {
    if ((++nodes & 255) === 0 && Date.now() > deadline) out = true;
    if (out) return 0;
    const ms = chMoves(s);
    if (!ms.length) return INNER.chInCheck(s.b, s.side) ? -WIN + ply : 0;
    if (d === 0) return lv >= 2 ? quiesce(s, a, b, 4) : chEval(s.b, s.side);
    let best = -Infinity;
    for (const m of ms) {
      const v = -nega(chNext(s, m), d - 1, -b, -a, ply + 1);
      if (out) return 0;
      if (v > best) best = v;
      if (v > a) a = v;
      if (a >= b) break;
    }
    return best;
  };
  const root = { b: st.b, cs: st.cs, ep: st.ep, side: st.side };
  let ms = chMoves(root), best = ms[0];
  for (let d = 1; d <= maxD; d++) {
    let a = -Infinity, top = null;
    const scored = [];
    for (const m of ms) {
      const v = -nega(chNext(root, m), d - 1, -Infinity, -a, 1) + rnd() * (lv === 0 ? 60 : lv === 1 ? 20 : 4);
      if (out) break;
      scored.push({ ...m, v });
      if (!top || v > top.v) top = { ...m, v };
      if (v > a) a = v;
    }
    if (out && d > 1) break;
    if (top) best = top;
    if (out) break;
    ms = scored.sort((x, y) => y.v - x.v);
    if (top && top.v > WIN / 2) break;
  }
  if (!best) return null;
  const pc = st.b[best.f], promo = pc.t === 'p' && (best.mv.t < 8 || best.mv.t >= 56);
  return promo ? { f: best.f, t: best.mv.t, pr: 'q' } : { f: best.f, t: best.mv.t };
}

// ------------------------------------------------------------------ odd one out: not a search, a pretend player
/** For "odd one out": after how long the computer taps, and whether it finds the odd picture. */
export function oddPlan(level, n, rnd = Math.random) {
  const lv = Math.max(0, LEVELS.indexOf(level));
  const [lo, hi, hit] = [[4500, 8000, 0.5], [3000, 6000, 0.7], [2000, 4200, 0.85], [1000, 2600, 0.95]][lv];
  return { after: lo + rnd() * (hi - lo), hit: rnd() < hit };
}

// ------------------------------------------------------------------ matching cards: a pretend memory
/** How likely the computer is to remember a card it has seen, by level. */
export const MEM_RECALL = { easy: 0.3, medium: 0.55, hard: 0.8, pro: 1 };
/** The card to turn: a known pair if it remembers one, else an unseen card (or a random one). */
export function memMove(st, known, rnd = Math.random) {
  const hidden = st.cards.map((_, i) => i).filter(i => st.found[i] === -1 && !st.open.includes(i));
  const mind = [...known].filter(i => st.found[i] === -1 && !st.open.includes(i));
  const pickOf = a => a[Math.floor(rnd() * a.length)];
  if (st.open.length === 1) {
    const a = st.open[0], twin = mind.find(i => st.cards[i] === st.cards[a]);
    if (twin !== undefined) return { i: twin };
    const fresh = hidden.filter(i => !st.seen[i]);
    return { i: pickOf(fresh.length ? fresh : hidden) };
  }
  for (const i of mind) if (mind.some(j => j !== i && st.cards[j] === st.cards[i])) return { i };
  const fresh = hidden.filter(i => !st.seen[i]);
  return { i: pickOf(fresh.length ? fresh : hidden) };
}
