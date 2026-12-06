// The computer player, for playing alone on this device. Pure functions over the same rules (game-rules.js);
// whatever it picks is checked by the rules before it is played. Four levels: easy, medium, hard, pro.
// Runs in a worker (game-ai-worker.js) so a long think never freezes the screen; every search stops at a
// deadline (iterative deepening), so a slow phone plays a little weaker, never slower.
//
// How the levels differ: how deep and how long it looks ahead, and how much it misjudges what it sees. Easy and
// medium add "noise" to the value of each move, so they make the mistakes people make (missing a threat, a
// weaker square), not random nonsense: a move that wins at once, or loses at once, is still seen for what it is
// as far as that level looks. Hard and pro never play a move they think is worse.
import { GAMES, INNER } from './game-rules.js';
import { poolAi } from './pool.js';

export const LEVELS = ['easy', 'medium', 'hard', 'pro'];
const WIN = 1e6;
// random keys for hashing positions (Zobrist), from a fixed generator: the same on every run
let zs = 0x9e3779b9;
const z32 = () => { zs ^= zs << 13; zs ^= zs >>> 17; zs ^= zs << 5; return zs | 0; };

// depth: the deepest search; ms: thinking time at most; noise: the misjudgement, in units of the game's `unit`
const PLAN = {
  ttt: { depth: [1, 2, 4, 16], ms: [150, 300, 800, 2000], noise: [2, 0.6, 0, 0], unit: 100 },
  c4: { depth: [1, 4, 7, 42], ms: [200, 500, 1300, 2600], noise: [1.5, 0.5, 0, 0], unit: 50 },
  dama: { depth: [1, 3, 6, 40], ms: [200, 500, 1300, 2600], noise: [1.2, 0.4, 0, 0], unit: 100 },
  rev: { depth: [1, 2, 5, 60], ms: [200, 500, 1300, 2600], noise: [1.5, 0.5, 0, 0], unit: 40 },
  man: { depth: [1, 3, 6, 40], ms: [200, 500, 1300, 2600], noise: [1.5, 0.5, 0, 0], unit: 20 },
  mor: { depth: [1, 2, 4, 30], ms: [200, 500, 1300, 2600], noise: [1.2, 0.4, 0, 0], unit: 100 },
  gmk: { depth: [1, 2, 4, 10], ms: [250, 600, 1500, 2600], noise: [1.5, 0.5, 0, 0], unit: 300, width: [6, 8, 10, 12] },
};

/**
 * The computer's move for player p in state st (it must be p's turn).
 * opt.scale: thinking time multiplied by this (the self-play checks use less time).
 */
export function bestMove(g, st, p, level, rnd = Math.random, opt = {}) {
  if (g === 'pool') return st.over ? null : poolAi(st, p, level, rnd);   // a shot, not a list of moves: see pool.js
  const lv = Math.max(0, LEVELS.indexOf(level)), scale = opt.scale || 1;
  const all = movesOf(g, st);
  if (!all.length) return null;
  if (all.length === 1) return all[0];
  let mv;
  if (g === 'chess') mv = chessMove(st, lv, rnd, scale);
  else if (g === 'c4') mv = c4Move(st, p, lv, rnd, scale);
  else if (g === 'dots') mv = dotsMove(st, p, lv, rnd, all, scale);
  else if (ENG[g]) mv = search(g, st, p, lv, rnd, scale, all);
  // never a move the rules refuse (a bug here must not end the game): fall back to a legal one
  return mv && GAMES[g].move(st, st.turn, mv) ? mv : all[Math.floor(rnd() * all.length)];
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
  else if (g === 'mor') return INNER.morMoves(s);
  else if (g === 'gmk') s.b.forEach((v, i) => { if (v === -1) out.push({ r: Math.floor(i / s.N), c: i % s.N }); });
  return out;
}

// A bell-shaped random number (mean 0, spread about 1), for the misjudgement.
const gauss = rnd => (rnd() + rnd() + rnd() + rnd() - 2) * 1.7;
/** The move to play among scored ones: the best, as this level judges it. */
function choose(scored, sd, rnd) {
  let top = null, tv = -Infinity;
  for (const x of scored) { const v = x.v + (Math.abs(x.v) < WIN / 2 ? gauss(rnd) * sd : 0); if (v > tv) { tv = v; top = x; } }
  return top.m;
}

// ------------------------------------------------------------------ minimax with alpha-beta, by deepening
// Values are from the computer's side (me). A player who moves again (a chain of jumps, a seed in the store, the
// other passing) is handled because the side to move is read from each state. A table of positions already
// searched (when the game gives a key) saves work and puts the best move found before first next time.
function search(g, st, me, lv, rnd, scale, rootMoves) {
  const E = ENG[g], P = PLAN[g], deadline = Date.now() + P.ms[lv] * scale, maxD = P.depth[lv], noisy = P.noise[lv] > 0;
  const tt = new Map();
  let out = false, nodes = 0;
  const ab = (s, d, a, b, ply) => {
    if ((++nodes & 63) === 0 && Date.now() > deadline) out = true;
    if (out) return 0;
    if (s.over) return s.winner === me ? WIN - ply : s.winner === -1 ? 0 : -WIN + ply;
    if (d <= 0) return E.eval(s, me);
    const key = E.key ? E.key(s) : null, e = key !== null ? tt.get(key) : null;
    if (e && e.d >= d && (e.f === 0 || (e.f > 0 ? e.v >= b : e.v <= a))) return e.v;
    const ms = E.moves(s, lv);
    if (!ms.length) return E.eval(s, me);
    const idx = ms.map((_, k) => k);
    if (e && e.m > 0 && e.m < ms.length) { idx.splice(e.m, 1); idx.unshift(e.m); }
    const max = s.turn === me, a0 = a, b0 = b;
    let best = max ? -Infinity : Infinity, bi = idx[0];
    for (const k of idx) {
      const v = ab(E.next(s, ms[k]), d - 1, a, b, ply + 1);
      if (out) return 0;
      if (max ? v > best : v < best) { best = v; bi = k; }
      if (max) { if (v > a) a = v; } else if (v < b) b = v;
      if (a >= b) break;
    }
    if (key !== null) { if (tt.size > 400000) tt.clear(); tt.set(key, { d, v: best, f: best <= a0 ? -1 : best >= b0 ? 1 : 0, m: bi }); }
    return best;
  };
  const kids = E.moves(st, lv, true).map(m => ({ m, s: E.next(st, m), v: 0 }));
  for (let i = kids.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [kids[i], kids[j]] = [kids[j], kids[i]]; }   // equal moves: not always the same
  if (E.first) kids.sort((x, y) => E.first(st, y.m) - E.first(st, x.m));
  let scored = null;
  for (let d = 1; d <= maxD; d++) {
    let a = -Infinity, k = 0;
    for (; k < kids.length; k++) {
      const x = kids[k];
      x.v = ab(x.s, d - 1, noisy ? -Infinity : a, Infinity, 1);
      if (out) break;
      if (x.v > a) a = x.v;
    }
    if (out) {
      // stopped half-way: a move already found better than last time's best is still worth taking
      if (scored && k > 1 && !noisy) { const best = kids.slice(0, k).reduce((p, q) => q.v > p.v ? q : p); if (best.v > kids[0].v && best !== kids[0]) scored = [{ m: best.m, v: best.v }]; }
      break;
    }
    scored = kids.map(x => ({ m: x.m, v: x.v }));
    kids.sort((p, q) => q.v - p.v);
    if (kids[0].v > WIN / 2 || kids.every(x => Math.abs(x.v) > WIN / 2)) break;   // won, or every line decided
  }
  if (!scored) scored = kids.map(x => ({ m: x.m, v: x.s.over ? (x.s.winner === me ? WIN : x.s.winner === -1 ? 0 : -WIN) : E.eval(x.s, me) }));
  return choose(scored, P.noise[lv] * P.unit, rnd);
}

// ------------------------------------------------------------------ the games, as the search sees them
// moves(s, lv): the moves to look at; next(s, m): the state after a (legal) move, made faster than the rules'
// checked move where it matters; eval(s, me): how good the state looks for me; key(s): the position, when it fits.
const R = g => (s, m) => GAMES[g].move(s, s.turn, m);
const lineVal = (a, b) => a && !b ? 10 ** a : b && !a ? -(10 ** b) : 0;
const ENG = {
  ttt: {
    moves: s => movesOf('ttt', s), next: R('ttt'), key: s => s.b.join(',') + s.turn,
    eval(s, me) { let v = 0; for (const l of INNER.linesOf(s.N, s.K)) { let a = 0, b = 0; for (const i of l) { if (s.b[i] === me) a++; else if (s.b[i] === 1 - me) b++; } v += lineVal(a, b); } return v; },
  },
  dama: {
    // jumps first: they are the moves that change the most
    moves: s => movesOf('dama', s).sort((a, b) => (Math.abs(b.t - b.f) > s.N + 1) - (Math.abs(a.t - a.f) > s.N + 1)),
    next: R('dama'),
    key: s => s.b.map(x => x ? (x.k ? 'Kk' : 'Pp')[x.p] : '.').join('') + s.turn + s.chain,
    eval(s, me) {
      const N = s.N || 8; let v = 0;
      s.b.forEach((pc, i) => {
        if (!pc) return;
        const r = Math.floor(i / N), c = i % N, adv = pc.k ? 0 : (pc.p === 0 ? N - 1 - r : r);
        const back = !pc.k && (pc.p === 0 ? r === N - 1 : r === 0);       // the back row keeps the other from crowning
        const centre = c > 1 && c < N - 2 && r > 1 && r < N - 2;
        const val = (pc.k ? 180 : 100) + adv * 5 + (c === 0 || c === N - 1 ? 6 : 0) + (back ? 8 : 0) + (centre ? 4 : 0);
        v += pc.p === me ? val : -val;
      });
      return v;
    },
  },
  rev: {
    moves: s => movesOf('rev', s),
    next(s, m) {
      const N = s.N, p = s.turn, fl = INNER.rvFlips(s.b, N, m.i, p), b = s.b.slice();
      b[m.i] = p; for (const i of fl) b[i] = p;
      const n = { N, b, turn: 1 - p, n: s.n + 1, over: false, winner: null };
      if (!INNER.rvMoves(b, N, 1 - p).length) {
        if (INNER.rvMoves(b, N, p).length) n.turn = p;
        else { const a = b.filter(x => x === 0).length, z = b.filter(x => x === 1).length; n.over = true; n.winner = a > z ? 0 : z > a ? 1 : -1; }
      }
      return n;
    },
    key: s => s.b.join('') + s.turn,
    eval(s, me) {
      // corners, then edges; the squares next to an empty corner give it away; being able to move matters most
      const N = s.N, b = s.b, foe = 1 - me, empty = b.filter(x => x === -1).length;
      let v = 0, discs = 0;
      const corner = [[0, 0], [0, N - 1], [N - 1, 0], [N - 1, N - 1]];
      for (let i = 0; i < b.length; i++) {
        const x = b[i]; if (x === -1) continue;
        const r = Math.floor(i / N), c = i % N, er = r === 0 || r === N - 1, ec = c === 0 || c === N - 1;
        let w = er && ec ? 100 : er || ec ? 8 : 1;
        if (!(er && ec)) for (const [cr, cc] of corner) if (Math.abs(r - cr) <= 1 && Math.abs(c - cc) <= 1 && b[cr * N + cc] === -1) w = r !== cr && c !== cc ? -50 : -20;
        v += x === me ? w : -w; discs += x === me ? 1 : -1;
      }
      const mm = INNER.rvMoves(b, N, me).length, fm = INNER.rvMoves(b, N, foe).length;
      return v + (mm - fm) * 8 + (empty < N * N / 4 ? discs * 3 : 0);
    },
  },
  man: {
    moves: s => movesOf('man', s), key: s => s.b.join(',') + s.turn,
    next(s, m) {                                              // the rules' sowing, on a bare copy of the board
      const p = s.turn, b = s.b.slice(), mine = p ? 13 : 6, theirs = p ? 6 : 13, from = p ? 7 + m.i : m.i;
      let seeds = b[from], at = from; b[from] = 0;
      while (seeds) { at = (at + 1) % 14; if (at === theirs) continue; b[at]++; seeds--; }
      if ((p ? at >= 7 && at <= 12 : at <= 5) && b[at] === 1 && b[12 - at] > 0) { b[mine] += b[12 - at] + 1; b[at] = 0; b[12 - at] = 0; }
      const n = { b, turn: at === mine ? p : 1 - p, over: false, winner: null };
      let s0 = 0, s1 = 0; for (let i = 0; i < 6; i++) { s0 += b[i]; s1 += b[7 + i]; }
      if (!s0 || !s1) { b[6] += s0; b[13] += s1; for (let i = 0; i < 6; i++) b[i] = b[7 + i] = 0; n.over = true; n.winner = b[6] > b[13] ? 0 : b[13] > b[6] ? 1 : -1; }
      return n;
    },
    eval(s, me) {
      const mine = me === 0 ? 6 : 13, theirs = me === 0 ? 13 : 6;
      const side = q => (q === 0 ? s.b.slice(0, 6) : s.b.slice(7, 13)).reduce((a, x) => a + x, 0);
      return (s.b[mine] - s.b[theirs]) * 10 + (side(me) - side(1 - me)) * 2 + (s.turn === me ? 3 : -3);
    },
  },
  mor: {
    // removals first; in the search the record of past positions is left behind (it only grows)
    moves: s => INNER.morMoves(s).sort((a, b) => (b.x !== undefined) - (a.x !== undefined)),
    next: (s, m) => INNER.morApply({ ...s, seen: {} }, m),
    key: s => s.b.join(',') + s.hand + s.turn,
    first: (s, m) => m.x !== undefined ? 1 : 0,
    eval(s, me) {
      const b = s.b, foe = 1 - me, cnt = [0, 0], two = [0, 0], mills = [0, 0], mob = [0, 0];
      for (let i = 0; i < 24; i++) if (b[i] >= 0) { cnt[b[i]]++; for (const t of GAMES.mor.adj[i]) if (b[t] === -1) mob[b[i]]++; }
      for (const m of GAMES.mor.mills) {
        const a = m.filter(i => b[i] === me).length, o = m.filter(i => b[i] === foe).length;
        if (a === 3) mills[me]++; else if (o === 3) mills[foe]++;
        else if (a === 2 && !o) two[me]++; else if (o === 2 && !a) two[foe]++;
      }
      const tot = q => cnt[q] + s.hand[q], moving = !s.hand[0] && !s.hand[1];
      // a player with three pieces flies: mobility means nothing for them
      const mb = q => moving && cnt[q] > 3 ? mob[q] : 0;
      return (tot(me) - tot(foe)) * 100 + (two[me] - two[foe]) * 18 + (mills[me] - mills[foe]) * 12 + (mb(me) - mb(foe)) * 5 + (moving && cnt[foe] > 3 && !mob[foe] ? 400 : 0);
    },
  },
  gmk: {
    // only the empty points near stones, the most promising first, and only so many of them
    moves(s, lv, root) {
      const N = s.N, b = s.b, out = [];
      if (s.n === 0) return [{ r: N >> 1, c: N >> 1 }];
      for (let i = 0; i < b.length; i++) {
        if (b[i] !== -1) continue;
        const r = Math.floor(i / N), c = i % N; let near = false;
        for (let dr = -2; dr <= 2 && !near; dr++) for (let dc = -2; dc <= 2; dc++) { const rr = r + dr, cc = c + dc; if (rr >= 0 && rr < N && cc >= 0 && cc < N && b[rr * N + cc] !== -1) { near = true; break; } }
        if (near) out.push({ r, c, v: gmkPoint(b, N, i, s.turn) + 0.9 * gmkPoint(b, N, i, 1 - s.turn) });
      }
      out.sort((a, b) => b.v - a.v);
      // a five to make, or one to stop: nothing else needs looking at
      if (out.length && out[0].v >= 9e5) return out.filter(x => x.v >= 9e5).slice(0, 2).map(({ r, c }) => ({ r, c }));
      return out.slice(0, PLAN.gmk.width[lv] + (root ? 4 : 0)).map(({ r, c }) => ({ r, c }));
    },
    next(s, m) {
      const N = s.N, i = m.r * N + m.c, b = s.b.slice(); b[i] = s.turn;
      const n = { N, b, turn: 1 - s.turn, n: s.n + 1, over: false, winner: null };
      if (INNER.gmkLine(b, N, i)) { n.over = true; n.winner = s.turn; } else if (n.n === N * N) { n.over = true; n.winner = -1; }
      return n;
    },
    eval(s, me) {
      const a = gmkLines(s.b, s.N, me), o = gmkLines(s.b, s.N, 1 - me);
      return s.turn === me ? a * 1.25 - o : a - o * 1.25;          // the side to move is a tempo ahead
    },
  },
};

// gomoku: the value of a run of k stones with `open` free ends
const GMK_RUN = (k, open) => k >= 5 ? 1e6 : !open ? 0 : k === 4 ? (open === 2 ? 1e5 : 1e4) : k === 3 ? (open === 2 ? 5e3 : 400) : k === 2 ? (open === 2 ? 150 : 25) : open === 2 ? 8 : 2;
/** How much a stone of p on empty point i would make: the runs through it, in the four directions. */
function gmkPoint(b, N, i, p) {
  const r = Math.floor(i / N), c = i % N; let v = 0;
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    let k = 1, open = 0;
    for (const sg of [1, -1]) {
      let rr = r + dr * sg, cc = c + dc * sg;
      while (rr >= 0 && rr < N && cc >= 0 && cc < N && b[rr * N + cc] === p) { k++; rr += dr * sg; cc += dc * sg; }
      if (rr >= 0 && rr < N && cc >= 0 && cc < N && b[rr * N + cc] === -1) open++;
    }
    v += GMK_RUN(k, open);
  }
  return v;
}
/** The value of all of p's runs on the board. */
function gmkLines(b, N, p) {
  let v = 0;
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) for (let i = 0; i < b.length; i++) {
    if (b[i] !== p) continue;
    const r = Math.floor(i / N), c = i % N, pr = r - dr, pc = c - dc;
    if (pr >= 0 && pr < N && pc >= 0 && pc < N && b[pr * N + pc] === p) continue;      // not the start of a run
    let k = 0, rr = r, cc = c;
    while (rr >= 0 && rr < N && cc >= 0 && cc < N && b[rr * N + cc] === p) { k++; rr += dr; cc += dc; }
    const open = (pr >= 0 && pr < N && pc >= 0 && pc < N && b[pr * N + pc] === -1 ? 1 : 0) + (rr >= 0 && rr < N && cc >= 0 && cc < N && b[rr * N + cc] === -1 ? 1 : 0);
    v += GMK_RUN(k, open);
  }
  return v;
}

// ------------------------------------------------------------------ four in a row
// Its own small engine, as for chess: discs dropped and taken back in place, a table of positions searched (by
// a Zobrist hash), a win on the next move looked for first, the middle columns tried first.
const C4Z = [new Int32Array(100).map(z32), new Int32Array(100).map(z32)], C4ZH = [new Int32Array(100).map(z32), new Int32Array(100).map(z32)];
function c4Move(st, me, lv, rnd, scale) {
  const P = PLAN.c4, W = st.W, H = st.H, b = Int8Array.from(st.b), ht = new Int8Array(W);
  for (let c = 0; c < W; c++) { let k = 0; while (k < H && b[(H - 1 - k) * W + c] !== -1) k++; ht[c] = k; }
  let n = st.n, side = st.turn, hl = 0, hh = 0;
  for (let i = 0; i < W * H; i++) if (b[i] >= 0) { hl ^= C4Z[b[i]][i]; hh ^= C4ZH[b[i]][i]; }
  const order = Array.from({ length: W }, (_, c) => c).sort((x, y) => Math.abs(x - (W - 1) / 2) - Math.abs(y - (W - 1) / 2));
  const wins = []; for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    const er = r + 3 * dr, ec = c + 3 * dc; if (er >= 0 && er < H && ec >= 0 && ec < W) wins.push([0, 1, 2, 3].map(k => (r + k * dr) * W + c + k * dc));
  }
  const fours = (i, p) => {                                   // does a disc of p on i make four?
    const r = Math.floor(i / W), c = i % W;
    for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
      let k = 1;
      for (const sg of [1, -1]) { let rr = r + dr * sg, cc = c + dc * sg; while (rr >= 0 && rr < H && cc >= 0 && cc < W && b[rr * W + cc] === p) { k++; rr += dr * sg; cc += dc * sg; } }
      if (k >= 4) return true;
    }
    return false;
  };
  const at = c => (H - 1 - ht[c]) * W + c;
  const drop = c => { const i = at(c); b[i] = side; ht[c]++; n++; hl ^= C4Z[side][i]; hh ^= C4ZH[side][i]; side ^= 1; };
  const lift = c => { ht[c]--; const i = at(c); side ^= 1; hl ^= C4Z[side][i]; hh ^= C4ZH[side][i]; b[i] = -1; n--; };
  const evaluate = () => {                                    // for the side to move
    const p = side, o = side ^ 1, mid = W >> 1; let v = 0;
    for (let r = 0; r < H; r++) { const x = b[r * W + mid]; if (x === p) v += 3; else if (x === o) v -= 3; }
    for (const w of wins) {
      let a = 0, z = 0;
      for (const i of w) { const x = b[i]; if (x === p) a++; else if (x === o) z++; }
      if (a && !z) v += a === 3 ? 50 : a === 2 ? 5 : 1; else if (z && !a) v -= z === 3 ? 60 : z === 2 ? 5 : 1;
    }
    return v;
  };
  const TS = 1 << 18, TK = new Int32Array(TS), TC = new Int32Array(TS), TVv = new Int32Array(TS), TDd = new Int8Array(TS).fill(-1), TFf = new Int8Array(TS), TMm = new Int8Array(TS);
  const deadline = Date.now() + P.ms[lv] * scale;
  let nodes = 0, stop = false;
  const nega = (d, a, bb, ply) => {
    if ((++nodes & 1023) === 0 && Date.now() > deadline) stop = true;
    if (stop) return 0;
    if (n === W * H) return 0;
    for (let c = 0; c < W; c++) if (ht[c] < H && fours(at(c), side)) return WIN - ply;      // a win right now
    if (d <= 0) return evaluate();
    const ti = hl & (TS - 1); let tm = -1;
    if (TDd[ti] >= 0 && TK[ti] === hl && TC[ti] === hh) {
      tm = TMm[ti];
      if (TDd[ti] >= d) { const v = TVv[ti]; if (TFf[ti] === 0 || (TFf[ti] === 1 ? v >= bb : v <= a)) return v; }
    }
    // a threat of the other's that must be blocked: only that column is worth looking at
    let forced = -1;
    for (let c = 0; c < W; c++) if (ht[c] < H && fours(at(c), side ^ 1)) { forced = c; break; }
    const a0 = a; let best = -Infinity, bm = -1;
    const list = forced >= 0 ? [forced] : tm >= 0 ? [tm, ...order.filter(c => c !== tm)] : order;
    for (const c of list) {
      if (ht[c] >= H) continue;
      drop(c);
      const v = -nega(d - 1, -bb, -a, ply + 1);
      lift(c);
      if (stop) return 0;
      if (v > best) { best = v; bm = c; }
      if (v > a) a = v;
      if (a >= bb) break;
    }
    TK[ti] = hl; TC[ti] = hh; TDd[ti] = d; TVv[ti] = best; TMm[ti] = bm; TFf[ti] = best <= a0 ? 2 : best >= bb ? 1 : 0;
    return best;
  };
  const noisy = P.noise[lv] > 0, root = order.filter(c => ht[c] < H).map(c => ({ m: { c }, v: 0 }));
  let done = null;
  for (let d = 1; d <= P.depth[lv]; d++) {
    let a = -Infinity, k = 0;
    for (; k < root.length; k++) {
      const x = root[k], c = x.m.c, i = at(c);
      if (fours(i, side)) x.v = WIN;
      else { drop(c); x.v = -nega(d - 1, -Infinity, noisy ? Infinity : -a, 1); lift(c); }
      if (stop) break;
      if (x.v > a) a = x.v;
    }
    if (stop) { if (done && k > 1 && !noisy) { let bi = 0; for (let j = 1; j < k; j++) if (root[j].v > root[bi].v) bi = j; if (bi > 0 && root[bi].v > done[0].v) done = [root[bi]]; } break; }
    root.sort((p, q) => q.v - p.v);
    done = root.map(x => ({ ...x }));
    if (root[0].v > WIN / 2 || root.every(x => Math.abs(x.v) > WIN / 2) || d >= W * H - st.n) break;
  }
  if (!done) done = root;
  // values are for the side to move (the computer); the same scale as `choose` expects
  return choose(done, P.noise[lv] * P.unit, rnd);
}

// ------------------------------------------------------------------ dots and boxes
// Take any box that can be closed; otherwise draw a line that gives nothing away; when every line gives
// something away, give the smallest chain. "pro" also searches the end of the game exactly.
// Easy sometimes misses a box or hands one over, as a beginner does.
function dotsMove(s, me, lv, rnd, all, scale) {
  const sidesOf = (st, r, c) => (st.H[r][c] !== -1) + (st.H[r + 1][c] !== -1) + (st.V[r][c] !== -1) + (st.V[r][c + 1] !== -1);
  const boxesOf = m => m.k === 'h' ? [[m.r - 1, m.c], [m.r, m.c]] : [[m.r, m.c - 1], [m.r, m.c]];
  const valid = ([r, c]) => r >= 0 && c >= 0 && r < s.N && c < s.N;
  const closes = all.filter(m => boxesOf(m).some(b => valid(b) && sidesOf(s, b[0], b[1]) === 3));
  const safe = all.filter(m => boxesOf(m).every(b => !valid(b) || sidesOf(s, b[0], b[1]) < 2));
  const pick = a => a[Math.floor(rnd() * a.length)];
  if (lv === 3 && all.length <= 12) {
    const deep = search('dots', s, me, 3, rnd, scale, all);
    if (deep) return deep;
  }
  if (closes.length && !(lv === 0 && rnd() < 0.2)) return pick(closes);
  if (safe.length && !(lv === 0 && rnd() < 0.2)) return pick(safe);
  if (lv <= 1) return pick(lv === 0 ? all : all.filter(m => !closes.includes(m)).length ? all.filter(m => !closes.includes(m)) : all);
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
PLAN.dots = { depth: [1, 1, 1, 30], ms: [100, 100, 100, 2400], noise: [0, 0, 0, 0], unit: 1 };
ENG.dots = { moves: s => movesOf('dots', s), next: R('dots'), eval: (s, me) => s.pts[me] - s.pts.reduce((a, x) => a + x, 0) + s.pts[me] };

// ------------------------------------------------------------------ chess
// A small engine of its own, far faster than going through the checked rules for every position: the board as
// numbers, moves made and taken back in place, a hash of the position (Zobrist) for a table of positions already
// searched, iterative deepening against a deadline, principal-variation search with null-move pruning and
// late-move reductions, check extensions, the table's move then captures (most valuable victim first), killer
// and history moves first, and a search of the captures at the end of each line so that it never stops counting
// in the middle of an exchange. A position already seen in the game counts as a draw: ahead, it does not go
// round in circles; behind, it is happy to repeat. Checkmate and stalemate are scored as such.
const CHL = [
  { depth: 2, ms: 400, quies: false, prune: false, noise: 70 },     // easy: two moves ahead, captures not followed up
  { depth: 3, ms: 800, quies: true, prune: false, noise: 22 },      // medium
  { depth: 6, ms: 1500, quies: true, prune: true, noise: 0 },       // hard
  { depth: 64, ms: 2800, quies: true, prune: true, noise: 0 },      // pro
];
const PN = 1, KN = 2, BI = 3, RK = 4, QN = 5, KG = 6;
const CV = [0, 100, 320, 330, 500, 900, 0], PHASE = [0, 0, 1, 1, 2, 4, 0];
const LETTER = { p: PN, n: KN, b: BI, r: RK, q: QN, k: KG }, PRO = { [QN]: 'q', [KN]: 'n', [RK]: 'r', [BI]: 'b' };
const PST = {
  [PN]: [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5, 0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
  [KN]: [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
  [BI]: [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
  [RK]: [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
  [QN]: [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5, 0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
  [KG]: [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20],
};
// the king in the endgame: to the middle
const KEND = [-50, -40, -30, -20, -20, -30, -40, -50, -30, -20, -10, 0, 0, -10, -20, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -30, 0, 0, 0, 0, -30, -30, -50, -30, -30, -30, -30, -30, -30, -50];
const PASSED = [0, 10, 15, 25, 40, 65, 100, 0];      // by rows advanced
// the tables are written for white (square 0 = a8); for a black piece the board is mirrored top to bottom
const PSQ = new Int16Array(16 * 64), KSQ = [new Int16Array(64), new Int16Array(64), new Int16Array(64), new Int16Array(64)];
for (let t = 1; t <= 6; t++) for (let sq = 0; sq < 64; sq++) for (const c of [0, 1]) {
  const m = c ? (7 - (sq >> 3)) * 8 + (sq & 7) : sq;
  PSQ[(c << 3 | t) * 64 + sq] = CV[t] + PST[t][m];
  if (t === KG) { KSQ[c][sq] = PST[KG][m]; KSQ[2 + c][sq] = KEND[m]; }
}
const NT = [], KT = [], RAY = [];
const DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [-1, 1], [1, -1], [1, 1]];
for (let sq = 0; sq < 64; sq++) {
  const r = sq >> 3, c = sq & 7, on = (rr, cc) => rr >= 0 && rr < 8 && cc >= 0 && cc < 8;
  NT[sq] = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]].filter(([a, b]) => on(r + a, c + b)).map(([a, b]) => (r + a) * 8 + c + b);
  KT[sq] = DIRS.filter(([a, b]) => on(r + a, c + b)).map(([a, b]) => (r + a) * 8 + c + b);
  RAY[sq] = DIRS.map(([a, b]) => { const out = []; let rr = r + a, cc = c + b; while (on(rr, cc)) { out.push(rr * 8 + cc); rr += a; cc += b; } return out; });
}
const ZL = new Int32Array(16 * 64).map(z32), ZH = new Int32Array(16 * 64).map(z32);
const ZCL = new Int32Array(16).map(z32), ZCH = new Int32Array(16).map(z32), ZEL = new Int32Array(64).map(z32), ZEH = new Int32Array(64).map(z32);
const ZSL = z32(), ZSH = z32();
// castling rights as bits: 1 white king side, 2 white queen side, 4 black king side, 8 black queen side
const CSKEEP = new Int8Array(64).fill(15);
CSKEEP[60] = 12; CSKEEP[63] = 14; CSKEEP[56] = 13; CSKEEP[4] = 3; CSKEEP[7] = 11; CSKEEP[0] = 7;
const TBITS = 18, TSIZE = 1 << TBITS, TMASK = TSIZE - 1;
const TKL = new Int32Array(TSIZE), TKH = new Int32Array(TSIZE), TV = new Int16Array(TSIZE), TD = new Int8Array(TSIZE), TF = new Int8Array(TSIZE), TM = new Int32Array(TSIZE);
const MATE = 30000, INF = 32000, MAXPLY = 96;

function chessMove(st, lv, rnd, scale) {
  const L = CHL[lv];
  const bd = new Int8Array(64), kp = [0, 0];
  for (let i = 0; i < 64; i++) { const x = st.b[i]; if (x) { bd[i] = x.p << 3 | LETTER[x.t]; if (x.t === 'k') kp[x.p] = i; } }
  let side = st.side, ep = st.ep, half = st.half || 0, hl = 0, hh = 0;
  let cs = (st.cs[0][0] ? 1 : 0) | (st.cs[0][1] ? 2 : 0) | (st.cs[1][0] ? 4 : 0) | (st.cs[1][1] ? 8 : 0);
  const hashOf = (b, sd, c, e) => {
    let l = 0, h = 0;
    for (let i = 0; i < 64; i++) if (b[i]) { l ^= ZL[b[i] * 64 + i]; h ^= ZH[b[i] * 64 + i]; }
    l ^= ZCL[c]; h ^= ZCH[c];
    if (e >= 0) { l ^= ZEL[e]; h ^= ZEH[e]; }
    if (sd) { l ^= ZSL; h ^= ZSH; }
    return [l, h];
  };
  [hl, hh] = hashOf(bd, side, cs, ep);
  // the positions of the game so far (the rules keep them as text): any of them again counts as a draw
  const hist = new Map();
  for (const key of Object.keys(st.seen || {})) {
    const b = new Int8Array(64);
    for (let i = 0; i < 64; i++) { const ch = key[i]; if (ch !== '.') b[i] = (ch === ch.toUpperCase() ? 0 : 8) | LETTER[ch.toLowerCase()]; }
    const sd = +key[64], c = (+key[65]) | (+key[66]) << 1 | (+key[67]) << 2 | (+key[68]) << 3, e = +key.slice(69);
    const [l, h] = hashOf(b, sd, c, e);
    hist.set(l, h);
  }

  const attacked = (sq, by) => {
    const r = sq >> 3, c = sq & 7, pr = r + (by ? -1 : 1), bp = by << 3;
    if (pr >= 0 && pr < 8) { if (c > 0 && bd[pr * 8 + c - 1] === (bp | PN)) return true; if (c < 7 && bd[pr * 8 + c + 1] === (bp | PN)) return true; }
    for (const x of NT[sq]) if (bd[x] === (bp | KN)) return true;
    for (const x of KT[sq]) if (bd[x] === (bp | KG)) return true;
    const ray = RAY[sq];
    for (let d = 0; d < 8; d++) for (const x of ray[d]) {
      const v = bd[x]; if (!v) continue;
      if ((v >> 3) === by) { const t = v & 7; if (t === QN || (d < 4 ? t === RK : t === BI)) return true; }
      break;
    }
    return false;
  };
  const inCheck = sd => attacked(kp[sd], sd ^ 1);

  // moves: from | to << 6 | promotion << 12 | flags << 16 (1 en passant, 2 castling, 4 double step)
  const MS = new Int32Array(MAXPLY * 256), SC = new Int32Array(MAXPLY * 256);
  const gen = (n, caps) => {
    const us = side, them = us ^ 1;
    for (let f = 0; f < 64; f++) {
      const pc = bd[f]; if (!pc || (pc >> 3) !== us) continue;
      const t = pc & 7;
      if (t === PN) {
        const d = us ? 8 : -8, to = f + d, last = to >> 3 === (us ? 7 : 0), c = f & 7;
        if (!bd[to]) {
          if (last) { MS[n++] = f | to << 6 | QN << 12; if (!caps) MS[n++] = f | to << 6 | KN << 12; }
          else if (!caps) { MS[n++] = f | to << 6; if ((f >> 3) === (us ? 1 : 6) && !bd[to + d]) MS[n++] = f | (to + d) << 6 | 4 << 16; }
        }
        for (const dc of [-1, 1]) {
          if (c + dc < 0 || c + dc > 7) continue;
          const x = to + dc, v = bd[x];
          if (v && (v >> 3) === them) { if (last) { MS[n++] = f | x << 6 | QN << 12; if (!caps) MS[n++] = f | x << 6 | KN << 12; } else MS[n++] = f | x << 6; }
          else if (!v && x === ep) MS[n++] = f | x << 6 | 1 << 16;
        }
      } else if (t === KN || t === KG) {
        for (const x of (t === KN ? NT : KT)[f]) { const v = bd[x]; if (v ? (v >> 3) === us : caps) continue; MS[n++] = f | x << 6; }
        if (t === KG && !caps) {
          if (us === 0 && f === 60) {
            if ((cs & 1) && !bd[61] && !bd[62] && bd[63] === RK && !attacked(60, 1) && !attacked(61, 1)) MS[n++] = 60 | 62 << 6 | 2 << 16;
            if ((cs & 2) && !bd[59] && !bd[58] && !bd[57] && bd[56] === RK && !attacked(60, 1) && !attacked(59, 1)) MS[n++] = 60 | 58 << 6 | 2 << 16;
          } else if (us === 1 && f === 4) {
            if ((cs & 4) && !bd[5] && !bd[6] && bd[7] === (8 | RK) && !attacked(4, 0) && !attacked(5, 0)) MS[n++] = 4 | 6 << 6 | 2 << 16;
            if ((cs & 8) && !bd[3] && !bd[2] && !bd[1] && bd[0] === (8 | RK) && !attacked(4, 0) && !attacked(3, 0)) MS[n++] = 4 | 2 << 6 | 2 << 16;
          }
        }
      } else {
        const ray = RAY[f], d0 = t === BI ? 4 : 0, d1 = t === RK ? 4 : 8;
        for (let d = d0; d < d1; d++) for (const x of ray[d]) {
          const v = bd[x];
          if (!v) { if (!caps) MS[n++] = f | x << 6; continue; }
          if ((v >> 3) !== us) MS[n++] = f | x << 6;
          break;
        }
      }
    }
    return n;
  };

  // make and take back a move, in place; what is needed to take it back is kept by ply
  const U = { pc: new Int8Array(MAXPLY), cap: new Int8Array(MAXPLY), cs: new Int8Array(MAXPLY), ep: new Int8Array(MAXPLY), half: new Int16Array(MAXPLY), hl: new Int32Array(MAXPLY), hh: new Int32Array(MAXPLY) };
  const put = (sq, v) => { if (bd[sq]) { hl ^= ZL[bd[sq] * 64 + sq]; hh ^= ZH[bd[sq] * 64 + sq]; } bd[sq] = v; if (v) { hl ^= ZL[v * 64 + sq]; hh ^= ZH[v * 64 + sq]; } };
  const make = (m, ply) => {
    const f = m & 63, t = m >> 6 & 63, pr = m >> 12 & 7, fl = m >> 16, pc = bd[f], us = pc >> 3;
    U.pc[ply] = pc; U.cs[ply] = cs; U.ep[ply] = ep; U.half[ply] = half; U.hl[ply] = hl; U.hh[ply] = hh;
    let cap = bd[t];
    if (fl & 1) { const cq = t + (us ? -8 : 8); cap = bd[cq]; put(cq, 0); }
    U.cap[ply] = cap;
    put(f, 0); put(t, pr ? us << 3 | pr : pc);
    if ((pc & 7) === KG) kp[us] = t;
    if (fl & 2) { if (t === 62) { put(61, bd[63]); put(63, 0); } else if (t === 58) { put(59, bd[56]); put(56, 0); } else if (t === 6) { put(5, bd[7]); put(7, 0); } else if (t === 2) { put(3, bd[0]); put(0, 0); } }
    hl ^= ZCL[cs]; hh ^= ZCH[cs]; cs &= CSKEEP[f] & CSKEEP[t]; hl ^= ZCL[cs]; hh ^= ZCH[cs];
    if (ep >= 0) { hl ^= ZEL[ep]; hh ^= ZEH[ep]; }
    ep = fl & 4 ? (f + t) >> 1 : -1;
    if (ep >= 0) { hl ^= ZEL[ep]; hh ^= ZEH[ep]; }
    half = (pc & 7) === PN || cap ? 0 : half + 1;
    side ^= 1; hl ^= ZSL; hh ^= ZSH;
  };
  const unmake = (m, ply) => {
    const f = m & 63, t = m >> 6 & 63, fl = m >> 16, pc = U.pc[ply], us = pc >> 3;
    bd[f] = pc; bd[t] = 0;
    if (U.cap[ply]) { if (fl & 1) bd[t + (us ? -8 : 8)] = U.cap[ply]; else bd[t] = U.cap[ply]; }
    if ((pc & 7) === KG) kp[us] = f;
    if (fl & 2) { if (t === 62) { bd[63] = bd[61]; bd[61] = 0; } else if (t === 58) { bd[56] = bd[59]; bd[59] = 0; } else if (t === 6) { bd[7] = bd[5]; bd[5] = 0; } else if (t === 2) { bd[0] = bd[3]; bd[3] = 0; } }
    cs = U.cs[ply]; ep = U.ep[ply]; half = U.half[ply]; hl = U.hl[ply]; hh = U.hh[ply]; side ^= 1;
  };

  // how good the position is for the side to move, in hundredths of a pawn
  const fileMin = [new Int8Array(10), new Int8Array(10)], fileMax = [new Int8Array(10), new Int8Array(10)], fileN = [new Int8Array(10), new Int8Array(10)];
  const evaluate = () => {
    let v = 0, ph = 0, bish0 = 0, bish1 = 0;
    for (const c of [0, 1]) { fileMin[c].fill(8); fileMax[c].fill(-1); fileN[c].fill(0); }
    for (let sq = 0; sq < 64; sq++) {
      const pc = bd[sq]; if (!pc) continue;
      const t = pc & 7, c = pc >> 3;
      ph += PHASE[t];
      if (t !== KG) v += c ? -PSQ[pc * 64 + sq] : PSQ[pc * 64 + sq];
      if (t === PN) { const f = (sq & 7) + 1, r = sq >> 3; fileN[c][f]++; if (r < fileMin[c][f]) fileMin[c][f] = r; if (r > fileMax[c][f]) fileMax[c][f] = r; }
      else if (t === BI) { if (c) bish1++; else bish0++; }
    }
    if (ph > 24) ph = 24;
    const eg = 24 - ph;
    v += ((KSQ[0][kp[0]] - KSQ[1][kp[1]]) * ph + (KSQ[2][kp[0]] - KSQ[3][kp[1]]) * eg) / 24 | 0;
    if (bish0 >= 2) v += 30; if (bish1 >= 2) v -= 30;
    for (let sq = 0; sq < 64; sq++) {
      const pc = bd[sq]; if (!pc) continue;
      const t = pc & 7, c = pc >> 3, f = (sq & 7) + 1, r = sq >> 3, sg = c ? -1 : 1;
      if (t === PN) {
        if (!fileN[c][f - 1] && !fileN[c][f + 1]) v -= 12 * sg;                         // isolated
        // passed: no pawn of the other in front of it on its file or the ones beside
        const passed = c === 0 ? fileMin[1][f - 1] >= r && fileMin[1][f] >= r && fileMin[1][f + 1] >= r : fileMax[0][f - 1] <= r && fileMax[0][f] <= r && fileMax[0][f + 1] <= r;
        if (passed) v += sg * PASSED[c ? r : 7 - r] * (24 + eg) / 24 | 0;
      } else if (t === RK) {
        if (!fileN[c][f]) v += (fileN[c ^ 1][f] ? 8 : 16) * sg;                       // a rook on an open file
      }
    }
    for (let f = 1; f <= 8; f++) { if (fileN[0][f] > 1) v -= 15 * (fileN[0][f] - 1); if (fileN[1][f] > 1) v += 15 * (fileN[1][f] - 1); }   // doubled
    return side ? -v : v;
  };

  const deadline = Date.now() + L.ms * scale;
  let nodes = 0, stop = false;
  const killer = new Int32Array(MAXPLY * 2), histo = new Int32Array(16 * 64), HSL = new Int32Array(MAXPLY), HSH = new Int32Array(MAXPLY);
  const tick = () => { if ((++nodes & 1023) === 0 && Date.now() > deadline) stop = true; return stop; };
  const score = (base, n, ply, ttm) => {
    for (let k = base; k < n; k++) {
      const m = MS[k], t = m >> 6 & 63, v = bd[t], pr = m >> 12 & 7;
      if (m === ttm) SC[k] = 1e7;
      else if (v || (m >> 16) & 1) SC[k] = 1e6 + CV[v & 7 || PN] * 10 - CV[bd[m & 63] & 7] / 10;
      else if (pr) SC[k] = 9e5 + CV[pr];
      else if (m === killer[ply * 2]) SC[k] = 8e5;
      else if (m === killer[ply * 2 + 1]) SC[k] = 7e5;
      else SC[k] = histo[bd[m & 63] * 64 + t];
    }
  };
  const pickNext = (k, n) => { let b = k; for (let j = k + 1; j < n; j++) if (SC[j] > SC[b]) b = j; if (b !== k) { const m = MS[k], s = SC[k]; MS[k] = MS[b]; SC[k] = SC[b]; MS[b] = m; SC[b] = s; } return MS[k]; };
  const repeated = ply => {
    if (hist.has(hl) && hist.get(hl) === hh) return true;
    for (let k = ply - 2; k >= 0 && k >= ply - half; k -= 2) if (HSL[k] === hl && HSH[k] === hh) return true;
    return false;
  };
  const quies = (a, b, ply, qd) => {
    if (tick()) return 0;
    const stand = evaluate();
    if (!L.quies || qd > 10 || ply >= MAXPLY - 1) return stand;
    if (stand >= b) return stand;
    if (stand > a) a = stand;
    const base = ply * 256, n = gen(base, true);
    score(base, n, ply, 0);
    for (let k = base; k < n; k++) {
      const m = pickNext(k, n), victim = bd[m >> 6 & 63] & 7;
      if (!(m >> 12 & 7) && stand + CV[victim || PN] + 200 < a) continue;     // even taking it would not be enough
      make(m, ply);
      if (inCheck(side ^ 1)) { unmake(m, ply); continue; }
      const v = -quies(-b, -a, ply + 1, qd + 1);
      unmake(m, ply);
      if (stop) return 0;
      if (v >= b) return v;
      if (v > a) a = v;
    }
    return a;
  };
  const nonPawn = sd => { for (let i = 0; i < 64; i++) { const v = bd[i]; if (v && (v >> 3) === sd && (v & 7) !== PN && (v & 7) !== KG) return true; } return false; };
  const nega = (d, a, b, ply, nullOk) => {
    if (tick()) return 0;
    HSL[ply] = hl; HSH[ply] = hh;
    if (half >= 100 || repeated(ply)) return 0;
    if (ply >= MAXPLY - 2) return evaluate();
    const chk = inCheck(side);
    if (chk) d++;                                                       // a check: look one move further
    if (d <= 0) return quies(a, b, ply, 0);
    const ti = hl & TMASK; let ttm = 0;
    if (TKL[ti] === hl && TKH[ti] === hh) {
      ttm = TM[ti];
      if (TD[ti] >= d) {
        let v = TV[ti]; if (v > MATE - 200) v -= ply; else if (v < -MATE + 200) v += ply;
        if (TF[ti] === 0 || (TF[ti] === 1 ? v >= b : v <= a)) return v;
      }
    }
    const pv = b - a > 1;
    // null move: if passing still holds the position above b, a real move surely does
    if (L.prune && nullOk && !chk && !pv && d >= 3 && nonPawn(side) && evaluate() >= b) {
      const sep = ep, sl = hl, sh = hh;
      if (ep >= 0) { hl ^= ZEL[ep]; hh ^= ZEH[ep]; } ep = -1; side ^= 1; hl ^= ZSL; hh ^= ZSH;
      const v = -nega(d - 3, -b, -b + 1, ply + 1, false);
      side ^= 1; ep = sep; hl = sl; hh = sh;
      if (stop) return 0;
      if (v >= b && v < MATE - 200) return b;
    }
    const base = ply * 256, n = gen(base, false);
    score(base, n, ply, ttm);
    let legal = 0, best = -INF, bestM = 0;
    const a0 = a;
    for (let k = base; k < n; k++) {
      const m = pickNext(k, n);
      make(m, ply);
      if (inCheck(side ^ 1)) { unmake(m, ply); continue; }
      legal++;
      const quiet = !U.cap[ply] && !(m >> 12 & 7);
      let v;
      if (legal === 1) v = -nega(d - 1, -b, -a, ply + 1, true);
      else {
        // late quiet moves are looked at less deeply first, and again in full only if they look good
        const r = L.prune && d >= 3 && legal > 3 && quiet && !chk && m !== killer[ply * 2] && !inCheck(side) ? (legal > 10 ? 2 : 1) : 0;
        v = -nega(d - 1 - r, -a - 1, -a, ply + 1, true);
        if (!stop && v > a && (r || v < b)) v = -nega(d - 1, -b, -a, ply + 1, true);
      }
      unmake(m, ply);
      if (stop) return 0;
      if (v > best) {
        best = v; bestM = m;
        if (v > a) {
          a = v;
          if (a >= b) {
            if (quiet) { if (killer[ply * 2] !== m) { killer[ply * 2 + 1] = killer[ply * 2]; killer[ply * 2] = m; } const hi = bd[m & 63] * 64 + (m >> 6 & 63); histo[hi] = Math.min(6e5, histo[hi] + d * d); }
            break;
          }
        }
      }
    }
    if (!legal) return chk ? -MATE + ply : 0;                         // checkmate, or stalemate
    TKL[ti] = hl; TKH[ti] = hh; TD[ti] = d; TM[ti] = bestM;
    TV[ti] = best > MATE - 200 ? best + ply : best < -MATE + 200 ? best - ply : best;
    TF[ti] = best <= a0 ? 2 : best >= b ? 1 : 0;
    return best;
  };

  // the root: every legal move, scored; easy and medium score each fully (their misjudgement is added after)
  HSL[0] = hl; HSH[0] = hh;
  const n0 = gen(0, false), root = [];
  for (let k = 0; k < n0; k++) { const m = MS[k]; make(m, 0); if (!inCheck(side ^ 1)) root.push({ m, v: 0 }); unmake(m, 0); }
  if (!root.length) return null;
  for (let i = root.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [root[i], root[j]] = [root[j], root[i]]; }
  const noisy = L.noise > 0;
  let done = null;
  for (let d = 1; d <= L.depth; d++) {
    let a = -INF, k = 0;
    for (; k < root.length; k++) {
      const x = root[k];
      make(x.m, 0);
      if (noisy || k === 0) x.v = -nega(d - 1, -INF, noisy ? INF : -a, 1, true);
      else { x.v = -nega(d - 1, -a - 1, -a, 1, true); if (!stop && x.v > a) x.v = -nega(d - 1, -INF, -a, 1, true); }
      unmake(x.m, 0);
      if (stop) break;
      if (x.v > a) a = x.v;
    }
    if (stop) {
      if (done && k > 0 && !noisy) { let b = 0; for (let j = 1; j < k; j++) if (root[j].v > root[b].v) b = j; if (b > 0 && root[b].v > done[0].v) done = [root[b]]; }
      break;
    }
    root.sort((p, q) => q.v - p.v);
    done = root.map(x => ({ ...x }));
    if (Math.abs(root[0].v) > MATE - 200) break;                       // a mate found (for or against)
  }
  if (!done) done = root;
  const m = choose(done, L.noise, rnd);
  const f = m & 63, t = m >> 6 & 63, pr = m >> 12 & 7;
  return pr ? { f, t, pr: PRO[pr] } : { f, t };
}

// ------------------------------------------------------------------ odd one out: not a search, a pretend player
/** For "odd one out": after how long the computer taps, and whether it finds the odd picture. */
export function oddPlan(level, n, rnd = Math.random) {
  const lv = Math.max(0, LEVELS.indexOf(level));
  const [lo, hi, hit] = [[4500, 8000, 0.5], [3000, 6000, 0.7], [2000, 4200, 0.85], [1000, 2600, 0.95]][lv];
  return { after: lo + rnd() * (hi - lo), hit: rnd() < hit };
}

// ------------------------------------------------------------------ matching cards: a memory like a player's
// The computer knows only what it saw turned in this round: which place showed which picture. It never looks at
// a card it has not seen (or has forgotten). It forgets: each time a card is turned it may lose some of what it
// held, and it holds only so many cards (the oldest go first). And at the easy levels it slips now and then,
// reaching for another card even when it knows a pair.
export const MEM_MIND = {
  easy: { span: 4, keep: 0.82, slip: 0.25 }, medium: { span: 7, keep: 0.92, slip: 0.1 },
  hard: { span: 12, keep: 0.98, slip: 0.03 }, pro: { span: 36, keep: 1, slip: 0 },
};
/** A new, empty memory, for a new round: place → picture. */
export const memMind = () => new Map();
/** After every move (anyone's): remember the cards just turned (face up for everyone), and forget some. */
export function memSee(mind, st, level, rnd = Math.random) {
  const L = MEM_MIND[level] || MEM_MIND.medium, last = st.last;
  if (!last) return mind;
  for (const i of [...mind.keys()]) if (st.found[i] !== -1 || rnd() > L.keep) mind.delete(i);   // gone from the table, or forgotten
  for (const i of [last.a, last.b]) if (i >= 0 && st.found[i] === -1) { mind.delete(i); mind.set(i, st.cards[i]); }
  while (mind.size > L.span) mind.delete(mind.keys().next().value);
  return mind;
}
/** The card to turn: from what it remembers, a pair (or the twin of the card face up); else a card it does not know. */
export function memMove(st, mind, level, rnd = Math.random) {
  const L = MEM_MIND[level] || MEM_MIND.medium;
  const hidden = st.cards.map((_, i) => i).filter(i => st.found[i] === -1 && !st.open.includes(i));
  const known = [...mind].filter(([i]) => hidden.includes(i));
  const unknown = hidden.filter(i => !mind.has(i));
  const any = a => a[Math.floor(rnd() * a.length)];
  const slip = rnd() < L.slip;
  if (st.open.length === 1) {
    const pic = st.cards[st.open[0]];                          // the card face up: everyone sees it
    const twin = known.find(([, p]) => p === pic);
    if (twin && !slip) return { i: twin[0] };
    return { i: any(unknown.length ? unknown : hidden) };
  }
  if (!slip) for (const [i, p] of known) if (known.some(([j, q]) => j !== i && q === p)) return { i };
  return { i: any(unknown.length ? unknown : hidden) };
}
