// The rules of the two-player games: pure functions, no screen and no network.
// Both devices run the same rules on every move, so a move the rules refuse is never applied:
// what reaches the other side is checked, not trusted.
//
// Players are 0 and 1. A state is a plain object; move() returns a new state, or null for an illegal move.
// state.over: false while playing; then state.winner is 0, 1, or -1 for a draw.
// The games and their rules follow Mishkat (GT-MISHKATKIDS) by the same author.

import { MEM_THEMES } from './cards.js';
import { pool } from './pool.js';

const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const copy = o => JSON.parse(JSON.stringify(o));

// ------------------------------------------------------------------ tic-tac-toe (3×3, or 4×4 / 5×5 with four in a line)
// Size 3 is the classic game, identical to version 1.2 (devices that do not know the sizes play only that one).
const LINES = new Map();
function linesOf(N, K) {
  const key = N + ':' + K;
  if (LINES.has(key)) return LINES.get(key);
  const out = [];
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    const er = r + dr * (K - 1), ec = c + dc * (K - 1);
    if (er < 0 || er >= N || ec < 0 || ec >= N) continue;
    out.push(Array.from({ length: K }, (_, k) => (r + dr * k) * N + c + dc * k));
  }
  LINES.set(key, out);
  return out;
}
const ttt = {
  options: o => ({ size: [3, 4, 5].includes(o && o.size) ? o.size : 3 }),
  init: (o, first) => { const N = ttt.options(o).size; return { N, K: N === 3 ? 3 : 4, b: Array(N * N).fill(-1), turn: first, n: 0, over: false, winner: null, line: null, last: null }; },
  lines: s => linesOf(s.N || 3, s.K || 3),
  move(s, p, m) {
    const N = s.N || 3;
    if (s.over || p !== s.turn || !m || !int(m.i, 0, N * N - 1) || s.b[m.i] !== -1) return null;
    const n = copy(s);
    n.b[m.i] = p; n.n++; n.last = m.i;
    const line = ttt.lines(n).find(l => l.includes(m.i) && l.every(i => n.b[i] === p));
    if (line) Object.assign(n, { over: true, winner: p, line });
    else if (n.n === N * N) Object.assign(n, { over: true, winner: -1 });
    else n.turn = 1 - p;
    return n;
  },
};

// ------------------------------------------------------------------ four in a row (7×6, 8×7 or 9×8)
const C4_W = 7, C4_H = 6;
const c4 = {
  options: o => ({ size: [7, 8, 9].includes(o && o.size) ? o.size : 7 }),
  init: (o, first) => { const W = c4.options(o).size, H = W - 1; return { W, H, b: Array(W * H).fill(-1), turn: first, n: 0, over: false, winner: null, line: null, last: null }; },
  /** The square a disc dropped in column c lands on, or -1 if the column is full. */
  drop(s, c) { const W = s.W || C4_W; let r = (s.H || C4_H) - 1; while (r >= 0 && s.b[r * W + c] !== -1) r--; return r < 0 ? -1 : r * W + c; },
  move(s, p, m) {
    const W = s.W || C4_W, H = s.H || C4_H;
    if (s.over || p !== s.turn || !m || !int(m.c, 0, W - 1)) return null;
    const at = c4.drop(s, m.c);
    if (at < 0) return null;                                  // the column is full
    const n = copy(s), r = Math.floor(at / W);
    n.b[at] = p; n.n++; n.last = at;
    for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
      const line = [at];
      for (const k of [1, -1]) {
        let rr = r + dr * k, cc = m.c + dc * k;
        while (rr >= 0 && rr < H && cc >= 0 && cc < W && n.b[rr * W + cc] === p) { line.push(rr * W + cc); rr += dr * k; cc += dc * k; }
      }
      if (line.length >= 4) { Object.assign(n, { over: true, winner: p, line }); return n; }
    }
    if (n.n === W * H) Object.assign(n, { over: true, winner: -1 });
    else n.turn = 1 - p;
    return n;
  },
};

// The winner of a game played for points by two or more players: the only one with the most, else a draw (-1).
function topOf(pts) { const best = Math.max(...pts); const who = pts.map((v, i) => v === best ? i : -1).filter(i => i >= 0); return who.length === 1 ? who[0] : -1; }

// ------------------------------------------------------------------ dots and boxes (3×3, 4×4 or 5×5 boxes; 2 to 6 players)
// H[r][c]: the line above box (r, c) (r up to N); V[r][c]: the line left of it (c up to N). -1 = not drawn yet.
// Closing a box scores it and the same player plays again.
const dots = {
  options: o => ({ size: [3, 4, 5].includes(o && o.size) ? o.size : 4 }),
  init: (o, first, seed, np = 2) => {
    const N = dots.options(o).size;
    return { N, np, H: Array.from({ length: N + 1 }, () => Array(N).fill(-1)), V: Array.from({ length: N }, () => Array(N + 1).fill(-1)),
      own: Array(N * N).fill(-1), pts: Array(np).fill(0), turn: first, n: 0, over: false, winner: null, last: null };
  },
  move(s, p, m) {
    if (s.over || p !== s.turn || !m || (m.k !== 'h' && m.k !== 'v')) return null;
    const N = s.N, np = s.np || 2;
    if (m.k === 'h' ? !(int(m.r, 0, N) && int(m.c, 0, N - 1)) : !(int(m.r, 0, N - 1) && int(m.c, 0, N))) return null;
    if ((m.k === 'h' ? s.H : s.V)[m.r][m.c] !== -1) return null;
    const n = copy(s);
    (m.k === 'h' ? n.H : n.V)[m.r][m.c] = p; n.n++; n.last = { k: m.k, r: m.r, c: m.c };
    let gained = 0;
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const i = r * N + c;
      if (n.own[i] === -1 && n.H[r][c] !== -1 && n.H[r + 1][c] !== -1 && n.V[r][c] !== -1 && n.V[r][c + 1] !== -1) { n.own[i] = p; gained++; }
    }
    n.pts[p] += gained;
    if (n.pts.reduce((a, b) => a + b, 0) === N * N) Object.assign(n, { over: true, winner: topOf(n.pts) });
    else if (!gained) n.turn = (p + 1) % np;
    return n;
  },
};

// ------------------------------------------------------------------ checkers (8×8, or 10×10 with 20 pieces each)
// 12 pieces each (20 on 10×10) on the dark squares. Player 0 starts on the bottom rows and moves up; player 1 the
// other way. A piece steps or jumps diagonally forward; a king ("dama") in all four directions. A jump captures and,
// if the same piece can jump again, it must go on (unless it has just been crowned). Capturing is not forced,
// as in Mishkat. Whoever takes all the other's pieces, or leaves them no move, wins.
// 80 moves in a row with no capture is a draw (two kings could otherwise chase each other forever).
const DM = 8;
const rc = i => [Math.floor(i / DM), i % DM];
const inside = (r, c) => r >= 0 && r < DM && c >= 0 && c < DM;
const dmN = b => Math.round(Math.sqrt(b.length));
const dirs = pc => pc.k ? [[-1, -1], [-1, 1], [1, -1], [1, 1]] : pc.p === 0 ? [[-1, -1], [-1, 1]] : [[1, -1], [1, 1]];
function dmJumps(b, i) {
  const pc = b[i]; if (!pc) return [];
  const N = dmN(b), r = Math.floor(i / N), c = i % N, out = [], ins = (rr, cc) => rr >= 0 && rr < N && cc >= 0 && cc < N;
  for (const [dr, dc] of dirs(pc)) {
    const mr = r + dr, mc = c + dc, lr = r + 2 * dr, lc = c + 2 * dc;
    if (ins(lr, lc) && b[mr * N + mc] && b[mr * N + mc].p !== pc.p && !b[lr * N + lc]) out.push({ t: lr * N + lc, cap: mr * N + mc });
  }
  return out;
}
function dmSteps(b, i) {
  const pc = b[i]; if (!pc) return [];
  const N = dmN(b), r = Math.floor(i / N), c = i % N, out = [];
  for (const [dr, dc] of dirs(pc)) { const nr = r + dr, nc = c + dc; if (nr >= 0 && nr < N && nc >= 0 && nc < N && !b[nr * N + nc]) out.push({ t: nr * N + nc, cap: null }); }
  return out;
}
function dmHasMoves(b, p) { for (let i = 0; i < b.length; i++) if (b[i] && b[i].p === p && (dmJumps(b, i).length || dmSteps(b, i).length)) return true; return false; }
const dama = {
  options: o => ({ size: [8, 10].includes(o && o.size) ? o.size : 8 }),
  init: (o, first) => {
    const N = dama.options(o).size, R = N === 10 ? 4 : 3;
    const b = Array(N * N).fill(null);
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if ((r + c) % 2 === 1) { if (r < R) b[r * N + c] = { p: 1, k: false }; else if (r >= N - R) b[r * N + c] = { p: 0, k: false }; }
    return { N, b, turn: first, chain: -1, quiet: 0, n: 0, over: false, winner: null, last: null };
  },
  /** Where the piece on square i may go now, for the player whose turn it is. */
  targets(s, i) {
    if (s.over || !s.b[i] || s.b[i].p !== s.turn) return [];
    if (s.chain >= 0) return i === s.chain ? dmJumps(s.b, i) : [];
    return [...dmJumps(s.b, i), ...dmSteps(s.b, i)];
  },
  move(s, p, m) {
    const N = dmN(s.b);
    if (s.over || p !== s.turn || !m || !int(m.f, 0, N * N - 1) || !int(m.t, 0, N * N - 1)) return null;
    const go = dama.targets(s, m.f).find(x => x.t === m.t);
    if (!go) return null;
    const n = copy(s), pc = n.b[m.t] = n.b[m.f];
    n.b[m.f] = null; n.n++; n.last = { f: m.f, t: m.t };
    if (go.cap !== null) { n.b[go.cap] = null; n.quiet = 0; } else n.quiet++;
    const tr = Math.floor(m.t / N);
    let crowned = false;
    if (!pc.k && ((pc.p === 0 && tr === 0) || (pc.p === 1 && tr === N - 1))) { pc.k = true; crowned = true; }
    if (go.cap !== null && !crowned && dmJumps(n.b, m.t).length) { n.chain = m.t; return n; }   // the same piece jumps again
    n.chain = -1;
    const foe = 1 - p;
    if (!n.b.some(x => x && x.p === foe) || !dmHasMoves(n.b, foe)) Object.assign(n, { over: true, winner: p });
    else if (n.quiet >= 80) Object.assign(n, { over: true, winner: -1 });
    else n.turn = foe;
    return n;
  },
};

// ------------------------------------------------------------------ chess
// Full rules: castling (not out of, through or into check), en passant, promotion to the piece the player picks,
// checkmate. Draws: stalemate, 50 moves each with no capture and no pawn move, the same position three times,
// and too little material to mate (king against king, or king and one knight or bishop against king).
// Player 0 has the white pieces on the bottom rows; white moves first, so the round's first player is white.
const CH_KN = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
const CH_KG = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
const CH_RK = [[-1, 0], [1, 0], [0, -1], [0, 1]], CH_BS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
function chAttacked(b, sq, by) {
  const [r, c] = rc(sq), at = (rr, cc) => inside(rr, cc) ? b[rr * DM + cc] : null;
  const pr = r + (by === 0 ? 1 : -1);                          // a white pawn attacks upwards, from the row below
  for (const dc of [-1, 1]) { const x = at(pr, c + dc); if (x && x.p === by && x.t === 'p') return true; }
  for (const [dr, dc] of CH_KN) { const x = at(r + dr, c + dc); if (x && x.p === by && x.t === 'n') return true; }
  for (const [dr, dc] of CH_KG) { const x = at(r + dr, c + dc); if (x && x.p === by && x.t === 'k') return true; }
  for (const [ds, ts] of [[CH_RK, 'rq'], [CH_BS, 'bq']]) for (const [dr, dc] of ds) {
    let rr = r + dr, cc = c + dc;
    while (inside(rr, cc)) { const x = b[rr * DM + cc]; if (x) { if (x.p === by && ts.includes(x.t)) return true; break; } rr += dr; cc += dc; }
  }
  return false;
}
const chKing = (b, p) => b.findIndex(x => x && x.p === p && x.t === 'k');
const chInCheck = (b, p) => { const k = chKing(b, p); return k >= 0 && chAttacked(b, k, 1 - p); };
// castling rights: cs[p] = [king side, queen side]
function chPseudo(s, i) {
  const b = s.b, pc = b[i]; if (!pc) return [];
  const [r, c] = rc(i), p = pc.p, out = [];
  const add = (tr, tc) => { if (!inside(tr, tc)) return false; const x = b[tr * DM + tc]; if (x && x.p === p) return false; out.push({ t: tr * DM + tc }); return !x; };
  if (pc.t === 'p') {
    const d = p === 0 ? -1 : 1, start = p === 0 ? 6 : 1;
    if (inside(r + d, c) && !b[(r + d) * DM + c]) { out.push({ t: (r + d) * DM + c }); if (r === start && !b[(r + 2 * d) * DM + c]) out.push({ t: (r + 2 * d) * DM + c, dbl: true }); }
    for (const dc of [-1, 1]) {
      const tr = r + d, tc = c + dc; if (!inside(tr, tc)) continue;
      const x = b[tr * DM + tc];
      if (x && x.p !== p) out.push({ t: tr * DM + tc });
      else if (!x && tr * DM + tc === s.ep) out.push({ t: tr * DM + tc, ep: r * DM + tc });
    }
  } else if (pc.t === 'n') CH_KN.forEach(([dr, dc]) => add(r + dr, c + dc));
  else if (pc.t === 'k') {
    CH_KG.forEach(([dr, dc]) => add(r + dr, c + dc));
    const home = p === 0 ? 7 : 0, rook = x => x && x.p === p && x.t === 'r';
    if (r === home && c === 4) {
      if (s.cs[p][0] && !b[home * DM + 5] && !b[home * DM + 6] && rook(b[home * DM + 7])) out.push({ t: home * DM + 6, castle: 'k' });
      if (s.cs[p][1] && !b[home * DM + 3] && !b[home * DM + 2] && !b[home * DM + 1] && rook(b[home * DM])) out.push({ t: home * DM + 2, castle: 'q' });
    }
  } else (pc.t === 'r' ? CH_RK : pc.t === 'b' ? CH_BS : [...CH_RK, ...CH_BS]).forEach(([dr, dc]) => { let tr = r + dr, tc = c + dc; while (add(tr, tc)) { tr += dr; tc += dc; } });
  return out;
}
function chApply(s, f, mv, pr) {
  const b = s.b.map(x => x && { ...x }), cs = [s.cs[0].slice(), s.cs[1].slice()], pc = b[f], p = pc.p;
  const [fr, fc] = rc(f), [tr] = rc(mv.t), took = !!b[mv.t] || mv.ep !== undefined;
  if (mv.ep !== undefined) b[mv.ep] = null;
  b[mv.t] = pc; b[f] = null;
  if (pc.t === 'p' && (tr === 0 || tr === DM - 1)) b[mv.t] = { p, t: pr };
  if (mv.castle === 'k') { b[tr * DM + 5] = b[tr * DM + 7]; b[tr * DM + 7] = null; }
  if (mv.castle === 'q') { b[tr * DM + 3] = b[tr * DM]; b[tr * DM] = null; }
  if (pc.t === 'k') cs[p] = [false, false];
  // a rook that leaves its corner, or is taken there, ends that side's castling
  for (const [sq, q, side] of [[63, 0, 0], [56, 0, 1], [7, 1, 0], [0, 1, 1]]) if (f === sq || mv.t === sq) cs[q][side] = false;
  return { b, cs, ep: mv.dbl ? ((fr + tr) / 2) * DM + fc : -1, took, pawn: pc.t === 'p' };
}
function chLegal(s, i) {
  const pc = s.b[i]; if (!pc) return [];
  return chPseudo(s, i).filter(mv => {
    if (mv.castle) { const [r] = rc(i), mid = r * DM + (mv.castle === 'k' ? 5 : 3); if (chInCheck(s.b, pc.p) || chAttacked(s.b, mid, 1 - pc.p)) return false; }
    return !chInCheck(chApply(s, i, mv, 'q').b, pc.p);
  });
}
const chAny = (s, p) => s.b.some((x, i) => x && x.p === p && chLegal(s, i).length);
const chKey = (b, turn, cs, ep) => b.map(x => x ? (x.p ? x.t : x.t.toUpperCase()) : '.').join('') + turn + cs.flat().map(Number).join('') + ep;
function chThin(b) {                                           // nobody can mate any more
  const rest = b.filter(x => x && x.t !== 'k');
  return rest.length === 0 || (rest.length === 1 && (rest[0].t === 'n' || rest[0].t === 'b'));
}
const chess = {
  options: () => ({}),
  init: (o, first) => {
    const b = Array(DM * DM).fill(null), back = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];
    // the round's first player plays white (index 0 in the pieces); colour = which player owns which side
    for (let c = 0; c < DM; c++) { b[c] = { p: 1, t: back[c] }; b[DM + c] = { p: 1, t: 'p' }; b[6 * DM + c] = { p: 0, t: 'p' }; b[7 * DM + c] = { p: 0, t: back[c] }; }
    const s = { b, white: first, side: 0, turn: first, cs: [[true, true], [true, true]], ep: -1, half: 0, seen: {}, n: 0, over: false, winner: null, why: null, check: false, last: null };
    s.seen[chKey(b, 0, s.cs, -1)] = 1;
    return s;
  },
  /** The squares the piece on i can go to now (only for the side to move). */
  targets: (s, i) => s.over || !s.b[i] || s.b[i].p !== s.side ? [] : chLegal(s, i),
  /** The side (0 white, 1 black) a player has this round. */
  sideOf: (s, p) => p === s.white ? 0 : 1,
  move(s, p, m) {
    if (s.over || !m || p !== s.turn || !int(m.f, 0, 63) || !int(m.t, 0, 63)) return null;
    const pc = s.b[m.f];
    if (!pc || pc.p !== s.side) return null;
    const mv = chLegal(s, m.f).find(x => x.t === m.t);
    if (!mv) return null;
    const promo = pc.t === 'p' && (rc(m.t)[0] === 0 || rc(m.t)[0] === DM - 1);
    if (promo ? !['q', 'r', 'b', 'n'].includes(m.pr) : m.pr !== undefined) return null;
    const a = chApply(s, m.f, mv, m.pr);
    const n = { ...s, b: a.b, cs: a.cs, ep: a.ep, half: a.took || a.pawn ? 0 : s.half + 1, seen: { ...s.seen }, n: s.n + 1, side: 1 - s.side, turn: 1 - s.turn, last: { f: m.f, t: m.t } };
    // an en-passant square counts in the position only if a capture there is really possible
    const epReal = n.ep >= 0 && n.b.some((x, i) => x && x.p === n.side && x.t === 'p' && chLegal(n, i).some(v => v.t === n.ep)) ? n.ep : -1;
    const key = chKey(n.b, n.side, n.cs, epReal);
    n.seen[key] = (n.seen[key] || 0) + 1;
    n.check = chInCheck(n.b, n.side);
    if (!chAny(n, n.side)) Object.assign(n, n.check ? { over: true, winner: p, why: 'mate' } : { over: true, winner: -1, why: 'stalemate' });
    else if (chThin(n.b)) Object.assign(n, { over: true, winner: -1, why: 'material' });
    else if (n.seen[key] >= 3) Object.assign(n, { over: true, winner: -1, why: 'repeat' });
    else if (n.half >= 100) Object.assign(n, { over: true, winner: -1, why: 'fifty' });
    return n;
  },
};

// ------------------------------------------------------------------ odd one out (spot the different picture)
// A grid of the same picture, except one. Each picture comes from a seed both devices made together, so neither
// chooses it. Turns alternate picture by picture; a hit scores. First to 5 wins; after 30 pictures the higher
// score wins (or a draw). A move is the square tapped, or -1 when the time ran out.
const ODD_CFG = { easy: { n: 9, kinds: ['color', 'shape'] }, medium: { n: 16, kinds: ['flip', 'miss', 'color'] }, hard: { n: 25, kinds: ['miss', 'count', 'flip'] } };
export const ODD_MOTIFS = [
  { id: 'fish', asym: true, cnt: [2, 3] }, { id: 'house', asym: true }, { id: 'tree', asym: true, cnt: [3, 2] },
  { id: 'bug', cnt: [4, 2] }, { id: 'flower', cnt: [6, 5] }, { id: 'balloon', asym: true },
];
export const ODD_COLORS = 6;
const ODD_TARGET = 5, ODD_MAX = 30;
function rng(seed) {                                           // a small deterministic generator (sfc32), seeded by a string
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < seed.length; i++) { const k = seed.charCodeAt(i); h1 = h2 ^ Math.imul(h1 ^ k, 597399067); h2 = h3 ^ Math.imul(h2 ^ k, 2869860233); h3 = h4 ^ Math.imul(h3 ^ k, 951274213); h4 = h1 ^ Math.imul(h4 ^ k, 2716044179); }
  let a = h1 >>> 0, b = h2 >>> 0, c = h3 >>> 0, d = h4 >>> 0;
  return () => { a |= 0; b |= 0; c |= 0; d |= 0; const t = (a + b | 0) + d | 0; d = d + 1 | 0; a = b ^ b >>> 9; b = c + (c << 3) | 0; c = (c << 21 | c >>> 11); c = c + t | 0; return (t >>> 0) / 4294967296; };
}
function oddPicture(seed, diff, k) {
  const R = rng(seed + '/' + diff + '/' + k), pick = a => a[Math.floor(R() * a.length)];
  const cfg = ODD_CFG[diff], kind = pick(cfg.kinds);
  const pool = ODD_MOTIFS.map((m, i) => i).filter(i => kind === 'flip' ? ODD_MOTIFS[i].asym : kind === 'count' ? !!ODD_MOTIFS[i].cnt : true);
  const m = pick(pool), c = Math.floor(R() * ODD_COLORS);
  const base = { m, c, flip: false, miss: false, cnt: 0 }, odd = { ...base };
  if (kind === 'color') odd.c = (c + 1 + Math.floor(R() * (ODD_COLORS - 1))) % ODD_COLORS;
  else if (kind === 'shape') odd.m = pick(ODD_MOTIFS.map((x, i) => i).filter(i => i !== m));
  else if (kind === 'flip') odd.flip = true;
  else if (kind === 'miss') odd.miss = true;
  else odd.cnt = 1;                                            // the other count of the motif
  return { n: cfg.n, at: Math.floor(R() * cfg.n), kind, base, odd };
}
const odd = {
  options: o => ({ diff: ODD_CFG[o && o.diff] ? o.diff : 'medium' }),
  init: (o, first, seed, np = 2) => {
    const diff = odd.options(o).diff;
    return { diff, np, seed: String(seed || ''), k: 0, q: oddPicture(String(seed || ''), diff, 0), pts: Array(np).fill(0), turn: first, n: 0, over: false, winner: null, last: null };
  },
  move(s, p, m) {
    if (s.over || p !== s.turn || !m || !int(m.i, -1, s.q.n - 1)) return null;
    const np = s.np || 2, hit = m.i === s.q.at;
    const n = { ...s, pts: s.pts.slice(), n: s.n + 1, k: s.k + 1, turn: (p + 1) % np, last: { p, i: m.i, hit, at: s.q.at, kind: s.q.kind, q: s.q } };
    if (hit) n.pts[p]++;
    if (n.pts[p] >= ODD_TARGET) Object.assign(n, { over: true, winner: p });
    else if (n.k >= (np === 2 ? ODD_MAX : 15 * np)) Object.assign(n, { over: true, winner: topOf(n.pts) });
    else n.q = oddPicture(s.seed, s.diff, n.k);
    return n;
  },
};

// ------------------------------------------------------------------ reversi (6×6, 8×8 or 10×10)
// Place a disc so that it closes a line of the other's discs, which all turn to your colour. A player with no
// such move passes (the other plays again); when neither can move, the most discs wins.
const RV_D = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
function rvFlips(b, N, i, p) {
  if (b[i] !== -1) return [];
  const r = Math.floor(i / N), c = i % N, out = [];
  for (const [dr, dc] of RV_D) {
    const run = []; let rr = r + dr, cc = c + dc;
    while (rr >= 0 && rr < N && cc >= 0 && cc < N && b[rr * N + cc] === 1 - p) { run.push(rr * N + cc); rr += dr; cc += dc; }
    if (run.length && rr >= 0 && rr < N && cc >= 0 && cc < N && b[rr * N + cc] === p) out.push(...run);
  }
  return out;
}
const rvMoves = (b, N, p) => { const out = []; for (let i = 0; i < b.length; i++) if (b[i] === -1 && rvFlips(b, N, i, p).length) out.push(i); return out; };
const rev = {
  options: o => ({ size: [6, 8, 10].includes(o && o.size) ? o.size : 8 }),
  init: (o, first) => {
    const N = rev.options(o).size, b = Array(N * N).fill(-1), h = N / 2;
    b[(h - 1) * N + h - 1] = 1 - first; b[h * N + h] = 1 - first; b[(h - 1) * N + h] = first; b[h * N + h - 1] = first;
    return { N, b, pts: [2, 2], turn: first, n: 0, over: false, winner: null, last: null, flipped: [], pass: -1 };
  },
  moves: s => s.over ? [] : rvMoves(s.b, s.N, s.turn),
  move(s, p, m) {
    if (s.over || p !== s.turn || !m || !int(m.i, 0, s.N * s.N - 1)) return null;
    const fl = rvFlips(s.b, s.N, m.i, p);
    if (!fl.length) return null;
    const n = copy(s);
    n.b[m.i] = p; for (const i of fl) n.b[i] = p;
    n.n++; n.last = m.i; n.flipped = fl; n.pass = -1;
    n.pts = [n.b.filter(x => x === 0).length, n.b.filter(x => x === 1).length];
    if (rvMoves(n.b, n.N, 1 - p).length) n.turn = 1 - p;
    else if (rvMoves(n.b, n.N, p).length) n.pass = 1 - p;          // the other has no move: same player again
    else Object.assign(n, { over: true, winner: topOf(n.pts) });
    return n;
  },
};

// ------------------------------------------------------------------ mancala (Kalah: 6 pits each, 3 to 6 seeds a pit)
// b[0..5] are player 0's pits and b[6] its store; b[7..12] player 1's pits and b[13] its store. A move takes all
// the seeds of one of your pits (m.i = 0..5, from your left) and sows them one by one counter-clockwise, skipping
// the other's store. Last seed in your store: play again. Last seed in an empty pit of yours with seeds opposite:
// both go to your store. When one side is empty, each takes what is left on its side; the fuller store wins.
const man = {
  options: o => ({ seeds: [3, 4, 5, 6].includes(o && o.seeds) ? o.seeds : 4 }),
  init: (o, first) => { const k = man.options(o).seeds, b = Array(14).fill(k); b[6] = 0; b[13] = 0; return { b, pts: [0, 0], turn: first, n: 0, over: false, winner: null, last: null }; },
  pit: (p, i) => p === 0 ? i : 7 + i,
  move(s, p, m) {
    if (s.over || p !== s.turn || !m || !int(m.i, 0, 5)) return null;
    const from = man.pit(p, m.i);
    if (!s.b[from]) return null;
    const n = copy(s), b = n.b, mine = p === 0 ? 6 : 13, theirs = p === 0 ? 13 : 6;
    let seeds = b[from], at = from;
    b[from] = 0;
    while (seeds) { at = (at + 1) % 14; if (at === theirs) continue; b[at]++; seeds--; }
    let captured = 0;
    const ownPit = p === 0 ? at >= 0 && at <= 5 : at >= 7 && at <= 12;
    if (ownPit && b[at] === 1 && b[12 - at] > 0) { captured = b[12 - at] + 1; b[mine] += captured; b[at] = 0; b[12 - at] = 0; }
    n.n++; n.last = { f: from, t: at, cap: captured ? 12 - at : -1 };
    const side = q => q === 0 ? b.slice(0, 6) : b.slice(7, 13);
    if (side(0).every(x => !x) || side(1).every(x => !x)) {
      for (let i = 0; i < 6; i++) { b[6] += b[i]; b[i] = 0; b[13] += b[7 + i]; b[7 + i] = 0; }
      n.pts = [b[6], b[13]];
      Object.assign(n, { over: true, winner: topOf(n.pts) });
      return n;
    }
    n.pts = [b[6], b[13]];
    if (at !== mine) n.turn = 1 - p;
    return n;
  },
};

// ------------------------------------------------------------------ matching cards (memory): 8, 12 or 18 pairs; 2 to 6 players
// The cards lie face down, laid out from the seed both devices made together. A turn: turn one card, then another.
// A pair: it is yours, and you play again. Not a pair: both turn back and the next player plays.
// The most pairs wins. Every device sees every card turned, as the players do at a real table.
// deck: 1 (since 1.3.6, only between devices that both have it): each round its own themed set of pictures and
// its own card back, both from the seed. Without it, the 32 pictures of 1.3, exactly as 1.3 lays them out.
export const MEM_PICS = 32;                                    // the pictures of 1.3 (cards.js)
export const MEM_BACKS = 6;                                    // card-back designs
const mem = {
  options: o => ({ size: [8, 12, 18].includes(o && o.size) ? o.size : 8, ...(o && o.deck === 1 ? { deck: 1 } : {}) }),
  init: (o, first, seed, np = 2) => {
    const op = mem.options(o), pairs = op.size, R = rng(String(seed || '') + '/mem/' + pairs);
    let pool = Array.from({ length: MEM_PICS }, (_, i) => i), theme = -1, back = 0;
    if (op.deck) {
      // a set of its own (its own generator, so the classic layout above is untouched): a theme, or all mixed
      const D = rng(String(seed || '') + '/deck');
      theme = Math.floor(D() * (MEM_THEMES.length + 1));
      pool = theme < MEM_THEMES.length ? MEM_THEMES[theme].slice() : [...new Set(MEM_THEMES.flat())];
      back = Math.floor(D() * MEM_BACKS);
    }
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    const cards = [...pool.slice(0, pairs), ...pool.slice(0, pairs)];
    for (let i = cards.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [cards[i], cards[j]] = [cards[j], cards[i]]; }
    return { pairs, np, cards, theme, back, found: Array(cards.length).fill(-1), seen: Array(cards.length).fill(false), open: [], pts: Array(np).fill(0), turn: first, n: 0, over: false, winner: null, last: null };
  },
  move(s, p, m) {
    if (s.over || p !== s.turn || !m || !int(m.i, 0, s.cards.length - 1) || s.found[m.i] !== -1 || s.open.includes(m.i)) return null;
    const n = copy(s);
    n.n++; n.seen[m.i] = true;
    if (!n.open.length) { n.open = [m.i]; n.last = { p, a: m.i, b: -1 }; return n; }
    const a = n.open[0], match = n.cards[a] === n.cards[m.i];
    n.open = [];
    n.last = { p, a, b: m.i, match };
    if (match) {
      n.found[a] = n.found[m.i] = p; n.pts[p]++;
      if (n.found.every(x => x !== -1)) Object.assign(n, { over: true, winner: topOf(n.pts) });
    } else n.turn = (p + 1) % (s.np || 2);
    return n;
  },
};

// ------------------------------------------------------------------ nine men's morris (الخربقة)
// 24 points on three squares joined at their middles. Each player has 9 pieces: first they are placed one by one
// on empty points, then moved along a line to a next empty point; with only 3 left a player may jump to any empty
// point ("flying"). Three in a line along a side or a middle line is a mill: the player then removes one of the
// other's pieces, never one standing in a mill unless all of them do. A move is one message: { t } to place,
// { f, t } to move, and x, the piece removed, when (and only when) the move closes a mill.
// Fewer than 3 pieces, or no move, loses. A draw: 50 moves each with nothing removed, or the same position 3 times.
// Point 8k + j: ring k (0 outer … 2 inner), j going round from the top-left corner (odd j: the middle of a side).
const MOR_ADJ = Array.from({ length: 24 }, (_, i) => {
  const k = i >> 3, j = i & 7, out = [8 * k + (j + 1) % 8, 8 * k + (j + 7) % 8];
  if (j % 2) { if (k > 0) out.push(i - 8); if (k < 2) out.push(i + 8); }
  return out;
});
const MOR_MILLS = [];
for (let k = 0; k < 3; k++) for (const j of [0, 2, 4, 6]) MOR_MILLS.push([8 * k + j, 8 * k + j + 1, 8 * k + (j + 2) % 8]);
for (const j of [1, 3, 5, 7]) MOR_MILLS.push([j, 8 + j, 16 + j]);
const MOR_OF = Array.from({ length: 24 }, (_, i) => MOR_MILLS.filter(m => m.includes(i)));
const morMill = (b, i, p) => MOR_OF[i].some(m => m.every(x => b[x] === p));
/** The other's pieces that a mill may remove: those not in a mill, or any if all are. */
function morTakeable(b, foe) {
  const all = [], free = [];
  for (let i = 0; i < 24; i++) if (b[i] === foe) { all.push(i); if (!morMill(b, i, foe)) free.push(i); }
  return free.length ? free : all;
}
/** Every legal move of the player to move, each with its x when it closes a mill. */
function morMoves(s) {
  if (s.over) return [];
  const p = s.turn, b = s.b, out = [], own = b.filter(x => x === p).length;
  const steps = [];
  if (s.hand[p] > 0) { for (let t = 0; t < 24; t++) if (b[t] === -1) steps.push([-1, t]); }
  else for (let f = 0; f < 24; f++) if (b[f] === p) for (const t of own === 3 ? b.keys() : MOR_ADJ[f]) if (b[t] === -1) steps.push([f, t]);
  for (const [f, t] of steps) {
    const nb = b.slice(); if (f >= 0) nb[f] = -1; nb[t] = p;
    const xs = morMill(nb, t, p) ? morTakeable(nb, 1 - p) : [];
    const base = f >= 0 ? { f, t } : { t };
    if (xs.length) for (const x of xs) out.push({ ...base, x }); else out.push(base);
  }
  return out;
}
const morKey = s => s.b.map(x => x + 1).join('') + s.turn;
const MOR_QUIET = 100;
const mor = {
  options: () => ({}),
  init: (o, first) => ({ b: Array(24).fill(-1), hand: [9, 9], turn: first, quiet: 0, seen: {}, n: 0, over: false, winner: null, why: null, last: null }),
  adj: MOR_ADJ, mills: MOR_MILLS,
  moves: s => morMoves(s),
  /** Pieces of player p on the board. */
  count: (s, p) => s.b.filter(x => x === p).length,
  move(s, p, m) {
    if (s.over || p !== s.turn || !m || typeof m !== 'object' || !int(m.t, 0, 23)) return null;
    if (m.f !== undefined && !int(m.f, 0, 23)) return null;
    if (m.x !== undefined && !int(m.x, 0, 23)) return null;
    // the move must be one of the legal ones, exactly: no field more, none missing
    const ok = morMoves(s).some(v => v.t === m.t && v.f === m.f && v.x === m.x);
    if (!ok) return null;
    return morApply(s, m);
  },
};
function morApply(s, m) {
  const p = s.turn, foe = 1 - p, b = s.b.slice(), hand = s.hand.slice();
  if (m.f !== undefined) b[m.f] = -1; else hand[p]--;
  b[m.t] = p;
  if (m.x !== undefined) b[m.x] = -1;
  const n = { ...s, b, hand, turn: foe, n: s.n + 1, last: { f: m.f === undefined ? -1 : m.f, t: m.t, x: m.x === undefined ? -1 : m.x } };
  const moving = !hand[0] && !hand[1];
  n.quiet = m.x !== undefined || !moving ? 0 : s.quiet + 1;
  const left = b.filter(x => x === foe).length + hand[foe];
  if (left < 3) return Object.assign(n, { over: true, winner: p, why: 'few' });
  if (!morMoves(n).length) return Object.assign(n, { over: true, winner: p, why: 'blocked' });
  if (moving) {
    n.seen = { ...s.seen };
    const key = morKey(n);
    n.seen[key] = (n.seen[key] || 0) + 1;
    if (n.seen[key] >= 3) return Object.assign(n, { over: true, winner: -1, why: 'repeat' });
  }
  if (n.quiet >= MOR_QUIET) Object.assign(n, { over: true, winner: -1, why: 'fifty' });
  return n;
}

// ------------------------------------------------------------------ gomoku (five in a row) on 15×15 or 13×13
// Free-style: stones are placed in turn on empty points; five or more of one colour in a line (across, down or
// diagonal) wins. No other rule; a full board is a draw. A move is { r, c }.
const gmk = {
  options: o => ({ size: [15, 13].includes(o && o.size) ? o.size : 15 }),
  init: (o, first) => { const N = gmk.options(o).size; return { N, b: Array(N * N).fill(-1), turn: first, n: 0, over: false, winner: null, line: null, last: -1 }; },
  move(s, p, m) {
    const N = s.N;
    if (s.over || p !== s.turn || !m || !int(m.r, 0, N - 1) || !int(m.c, 0, N - 1)) return null;
    const i = m.r * N + m.c;
    if (s.b[i] !== -1) return null;
    const b = s.b.slice(); b[i] = p;
    const n = { ...s, b, n: s.n + 1, last: i, turn: 1 - p };
    const line = gmkLine(b, N, i);
    if (line) return Object.assign(n, { over: true, winner: p, line, turn: p });
    if (n.n === N * N) Object.assign(n, { over: true, winner: -1 });
    return n;
  },
};
/** The line of five or more through point i (all of it), or null. */
function gmkLine(b, N, i) {
  const p = b[i], r = Math.floor(i / N), c = i % N;
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    const line = [i];
    for (const k of [1, -1]) {
      let rr = r + dr * k, cc = c + dc * k;
      while (rr >= 0 && rr < N && cc >= 0 && cc < N && b[rr * N + cc] === p) { line.push(rr * N + cc); rr += dr * k; cc += dc * k; }
    }
    if (line.length >= 5) return line.sort((a, b) => a - b);
  }
  return null;
}

export const GAMES = { ttt, c4, dots, dama, chess, odd, rev, man, mem, mor, gmk, pool };
/** Games more than two can play at once (in a group); the others are played two at a time, in turns. */
export const MULTI = new Set(['dots', 'odd', 'mem']);
/** What version 1.2 knows: a device that has not said it knows more is only offered these, at these sizes. */
export const LEGACY = { ttt: o => o.size === 3, c4: o => o.size === 7, dots: () => true, dama: o => o.size === 8, chess: () => true, odd: () => true };
/** Games added later, with the first version that has them: a device on an older version is never offered them. */
export const SINCE = { mor: '1.3.6', gmk: '1.3.6', pool: '1.3.6', 'mem:deck': '1.3.6', 'pool:two': '1.3.7', 'pool:any8': '2.0.0' };   // 'mem:deck': matching cards' themed sets
export const verCmp = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };
/**
 * Whether a device running version `peer` ('' for 1.2, which does not say) knows game g with options o.
 * A device as new as this one (`mine`) knows everything this one knows, even before the version is raised.
 */
export function peerKnows(g, o, peer, mine = '') {
  if (!Object.hasOwn(GAMES, g)) return false;
  if (!peer) return !!LEGACY[g] && LEGACY[g](GAMES[g].options(o));
  const k = g === 'mem' && o && o.deck ? 'mem:deck' : g === 'pool' && o && o.any8 ? 'pool:any8' : g === 'pool' && o && (o.two || o.clock) ? 'pool:two' : g;
  return !SINCE[k] || verCmp(peer, SINCE[k]) >= 0 || (!!mine && verCmp(peer, mine) >= 0);
}
/** Inside parts for the computer player (game-ai.js). */
export const INNER = { linesOf, rvFlips, rvMoves, dmJumps, dmSteps, morMoves, morApply, morMill, gmkLine, chLegal: (s, i) => chLegal(s, i), chApply: (s, f, mv, pr) => chApply(s, f, mv, pr), chInCheck: (b, p) => chInCheck(b, p), topOf };
export const GAME_IDS = Object.keys(GAMES);
export const C4 = { W: C4_W, H: C4_H };
export const DAMA_N = DM;
export const ODD_TARGET_PTS = ODD_TARGET;
