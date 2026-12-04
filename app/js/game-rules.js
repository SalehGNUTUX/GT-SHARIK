// The rules of the two-player games: pure functions, no screen and no network.
// Both devices run the same rules on every move, so a move the rules refuse is never applied:
// what reaches the other side is checked, not trusted.
//
// Players are 0 and 1. A state is a plain object; move() returns a new state, or null for an illegal move.
// state.over: false while playing; then state.winner is 0, 1, or -1 for a draw.
// The games and their rules follow Mishkat (GT-MISHKATKIDS) by the same author.

const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const copy = o => JSON.parse(JSON.stringify(o));

// ------------------------------------------------------------------ tic-tac-toe (3×3)
const TTT_LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
const ttt = {
  options: () => ({}),
  init: (o, first) => ({ b: Array(9).fill(-1), turn: first, n: 0, over: false, winner: null, line: null, last: null }),
  move(s, p, m) {
    if (s.over || p !== s.turn || !m || !int(m.i, 0, 8) || s.b[m.i] !== -1) return null;
    const n = copy(s);
    n.b[m.i] = p; n.n++; n.last = m.i;
    const line = TTT_LINES.find(l => l.every(i => n.b[i] === p));
    if (line) Object.assign(n, { over: true, winner: p, line });
    else if (n.n === 9) Object.assign(n, { over: true, winner: -1 });
    else n.turn = 1 - p;
    return n;
  },
};

// ------------------------------------------------------------------ four in a row (7 columns × 6 rows)
const C4_W = 7, C4_H = 6;
const c4 = {
  options: () => ({}),
  init: (o, first) => ({ b: Array(C4_W * C4_H).fill(-1), turn: first, n: 0, over: false, winner: null, line: null, last: null }),
  move(s, p, m) {
    if (s.over || p !== s.turn || !m || !int(m.c, 0, C4_W - 1)) return null;
    let r = C4_H - 1;
    while (r >= 0 && s.b[r * C4_W + m.c] !== -1) r--;
    if (r < 0) return null;                                   // the column is full
    const n = copy(s), at = r * C4_W + m.c;
    n.b[at] = p; n.n++; n.last = at;
    for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
      const line = [at];
      for (const k of [1, -1]) {
        let rr = r + dr * k, cc = m.c + dc * k;
        while (rr >= 0 && rr < C4_H && cc >= 0 && cc < C4_W && n.b[rr * C4_W + cc] === p) { line.push(rr * C4_W + cc); rr += dr * k; cc += dc * k; }
      }
      if (line.length >= 4) { Object.assign(n, { over: true, winner: p, line }); return n; }
    }
    if (n.n === C4_W * C4_H) Object.assign(n, { over: true, winner: -1 });
    else n.turn = 1 - p;
    return n;
  },
};

// ------------------------------------------------------------------ dots and boxes (3×3, 4×4 or 5×5 boxes)
// H[r][c]: the line above box (r, c) (r up to N); V[r][c]: the line left of it (c up to N). -1 = not drawn yet.
// Closing a box scores it and the same player plays again.
const dots = {
  options: o => ({ size: [3, 4, 5].includes(o && o.size) ? o.size : 4 }),
  init: (o, first) => {
    const N = dots.options(o).size;
    return { N, H: Array.from({ length: N + 1 }, () => Array(N).fill(-1)), V: Array.from({ length: N }, () => Array(N + 1).fill(-1)),
      own: Array(N * N).fill(-1), pts: [0, 0], turn: first, n: 0, over: false, winner: null, last: null };
  },
  move(s, p, m) {
    if (s.over || p !== s.turn || !m || (m.k !== 'h' && m.k !== 'v')) return null;
    const N = s.N;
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
    if (n.pts[0] + n.pts[1] === N * N) Object.assign(n, { over: true, winner: n.pts[0] === n.pts[1] ? -1 : n.pts[0] > n.pts[1] ? 0 : 1 });
    else if (!gained) n.turn = 1 - p;
    return n;
  },
};

// ------------------------------------------------------------------ checkers (8×8)
// 12 pieces each on the dark squares. Player 0 starts on the bottom rows and moves up; player 1 the other way.
// A piece steps or jumps diagonally forward; a king ("dama") in all four directions. A jump captures and,
// if the same piece can jump again, it must go on (unless it has just been crowned). Capturing is not forced,
// as in Mishkat. Whoever takes all the other's pieces, or leaves them no move, wins.
// 80 moves in a row with no capture is a draw (two kings could otherwise chase each other forever).
const DM = 8;
const rc = i => [Math.floor(i / DM), i % DM];
const inside = (r, c) => r >= 0 && r < DM && c >= 0 && c < DM;
const dirs = pc => pc.k ? [[-1, -1], [-1, 1], [1, -1], [1, 1]] : pc.p === 0 ? [[-1, -1], [-1, 1]] : [[1, -1], [1, 1]];
function dmJumps(b, i) {
  const pc = b[i]; if (!pc) return [];
  const [r, c] = rc(i), out = [];
  for (const [dr, dc] of dirs(pc)) {
    const mr = r + dr, mc = c + dc, lr = r + 2 * dr, lc = c + 2 * dc;
    if (inside(lr, lc) && b[mr * DM + mc] && b[mr * DM + mc].p !== pc.p && !b[lr * DM + lc]) out.push({ t: lr * DM + lc, cap: mr * DM + mc });
  }
  return out;
}
function dmSteps(b, i) {
  const pc = b[i]; if (!pc) return [];
  const [r, c] = rc(i), out = [];
  for (const [dr, dc] of dirs(pc)) { const nr = r + dr, nc = c + dc; if (inside(nr, nc) && !b[nr * DM + nc]) out.push({ t: nr * DM + nc, cap: null }); }
  return out;
}
function dmHasMoves(b, p) { for (let i = 0; i < b.length; i++) if (b[i] && b[i].p === p && (dmJumps(b, i).length || dmSteps(b, i).length)) return true; return false; }
const dama = {
  options: () => ({}),
  init: (o, first) => {
    const b = Array(DM * DM).fill(null);
    for (let r = 0; r < DM; r++) for (let c = 0; c < DM; c++) if ((r + c) % 2 === 1) { if (r < 3) b[r * DM + c] = { p: 1, k: false }; else if (r > 4) b[r * DM + c] = { p: 0, k: false }; }
    return { b, turn: first, chain: -1, quiet: 0, n: 0, over: false, winner: null, last: null };
  },
  /** Where the piece on square i may go now, for the player whose turn it is. */
  targets(s, i) {
    if (s.over || !s.b[i] || s.b[i].p !== s.turn) return [];
    if (s.chain >= 0) return i === s.chain ? dmJumps(s.b, i) : [];
    return [...dmJumps(s.b, i), ...dmSteps(s.b, i)];
  },
  move(s, p, m) {
    if (s.over || p !== s.turn || !m || !int(m.f, 0, DM * DM - 1) || !int(m.t, 0, DM * DM - 1)) return null;
    const go = dama.targets(s, m.f).find(x => x.t === m.t);
    if (!go) return null;
    const n = copy(s), pc = n.b[m.t] = n.b[m.f];
    n.b[m.f] = null; n.n++; n.last = { f: m.f, t: m.t };
    if (go.cap !== null) { n.b[go.cap] = null; n.quiet = 0; } else n.quiet++;
    const [tr] = rc(m.t);
    let crowned = false;
    if (!pc.k && ((pc.p === 0 && tr === 0) || (pc.p === 1 && tr === DM - 1))) { pc.k = true; crowned = true; }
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
  init: (o, first, seed) => {
    const diff = odd.options(o).diff;
    return { diff, seed: String(seed || ''), k: 0, q: oddPicture(String(seed || ''), diff, 0), pts: [0, 0], turn: first, n: 0, over: false, winner: null, last: null };
  },
  move(s, p, m) {
    if (s.over || p !== s.turn || !m || !int(m.i, -1, s.q.n - 1)) return null;
    const hit = m.i === s.q.at;
    const n = { ...s, pts: s.pts.slice(), n: s.n + 1, k: s.k + 1, turn: 1 - p, last: { p, i: m.i, hit, at: s.q.at, kind: s.q.kind, q: s.q } };
    if (hit) n.pts[p]++;
    if (n.pts[p] >= ODD_TARGET) Object.assign(n, { over: true, winner: p });
    else if (n.k >= ODD_MAX) Object.assign(n, { over: true, winner: n.pts[0] === n.pts[1] ? -1 : n.pts[0] > n.pts[1] ? 0 : 1 });
    else n.q = oddPicture(s.seed, s.diff, n.k);
    return n;
  },
};

export const GAMES = { ttt, c4, dots, dama, chess, odd };
export const GAME_IDS = Object.keys(GAMES);
export const C4 = { W: C4_W, H: C4_H };
export const DAMA_N = DM;
export const ODD_TARGET_PTS = ODD_TARGET;
