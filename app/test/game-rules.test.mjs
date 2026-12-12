// The rules of the games: random games played to the end on every board, moves that must be refused,
// and known positions (fool's mate, castling, en passant, promotion, stalemate, repetition).
// node app/test/game-rules.test.mjs
const { GAMES } = await import(new URL('../js/game-rules.js', import.meta.url));
let fails = 0; const ok = (l, c, x = '') => { if (!c) { fails++; console.log('FAIL', l, x); } };
function legal(g, s) {
  const out = [];
  if (g === 'ttt') for (let i = 0; i < s.N * s.N; i++) out.push({ i });
  if (g === 'c4') for (let c = 0; c < s.W; c++) out.push({ c });
  if (g === 'rev') for (let i = 0; i < s.N * s.N; i++) out.push({ i });
  if (g === 'man') for (let i = 0; i < 6; i++) out.push({ i });
  if (g === 'mem') for (let i = 0; i < s.cards.length; i++) out.push({ i });
  if (g === 'dots') { for (let r = 0; r <= s.N; r++) for (let c = 0; c < s.N; c++) out.push({ k: 'h', r, c }); for (let r = 0; r < s.N; r++) for (let c = 0; c <= s.N; c++) out.push({ k: 'v', r, c }); }
  if (g === 'dama' || g === 'chess') for (let f = 0; f < s.b.length; f++) for (const x of GAMES[g].targets(s, f)) {
    const promo = g === 'chess' && s.b[f].t === 'p' && (x.t < 8 || x.t >= 56);
    out.push(promo ? { f, t: x.t, pr: 'qrbn'[Math.floor(Math.random() * 4)] } : { f, t: x.t });
  }
  if (g === 'odd') for (let i = -1; i < s.q.n; i++) out.push({ i });
  if (g === 'mor') out.push(...GAMES.mor.moves(s), ...GAMES.mor.moves(s).filter(m => m.x !== undefined).map(m => ({ f: m.f, t: m.t })));   // a mill with no piece removed: refused
  if (g === 'gmk') for (let i = 0; i < s.N * s.N; i++) out.push({ r: Math.floor(i / s.N), c: i % s.N });
  return out.filter(m => GAMES[g].move(s, s.turn, m));
}
const tally = {};
for (const g of Object.keys(GAMES).filter(g => g !== 'pool')) for (let k = 0; k < (g === 'chess' ? 20 : g === 'mor' ? 60 : 150); k++) {
  const sizes = { ttt: [3, 4, 5], c4: [7, 8, 9], dots: [3, 4, 5], dama: [8, 10, 8], rev: [6, 8, 10], mem: [8, 12, 18], gmk: [15, 13, 15] }[g] || [0, 0, 0];
  const np = (g === 'dots' || g === 'odd' || g === 'mem') && k % 5 === 4 ? 2 + (k % 4) : 2;
  let s = GAMES[g].init({ size: sizes[k % 3], seeds: 3 + k % 4, diff: ['easy', 'medium', 'hard'][k % 3] }, k % np, 'seed' + k, np), plies = 0;
  ok(g + ' first player', s.turn === k % np);
  while (!s.over && plies < 3000) {
    const ms = legal(g, s); ok(g + ' has a move', ms.length > 0); if (!ms.length) break;
    const m = ms[Math.floor(Math.random() * ms.length)];
    ok(g + ' wrong player refused', GAMES[g].move(s, (s.turn + 1) % np, m) === null);
    s = GAMES[g].move(s, s.turn, m); plies++;
  }
  ok(g + ' ends', s.over); tally[g + ':' + (s.why || s.winner)] = (tally[g + ':' + (s.why || s.winner)] || 0) + 1;
  ok(g + ' no move after end', legal(g, s).length === 0);
}
for (const g of Object.keys(GAMES)) { const s = GAMES[g].init({}, 0, 'x');
  for (const m of [null, {}, { i: 99 }, { i: '1' }, { c: 7 }, { c: 1.5 }, { f: 0, t: 99 }, { f: 40, t: 24 }, { i: 1e9 }, { c: NaN }, { f: 52, t: 36, pr: 'q' }, { f: 63, t: 62 }])
    ok(g + ' junk ' + JSON.stringify(m), GAMES[g].move(s, 0, m) === null); }
const C = GAMES.chess, sq = n => (8 - +n[1]) * 8 + 'abcdefgh'.indexOf(n[0]);
const play = (s, list) => { for (const mv of list) { const [f, t, pr] = mv.split(/-|=/); const n = C.move(s, s.turn, { f: sq(f), t: sq(t), ...(pr ? { pr } : {}) }); if (!n) return { bad: mv, s }; s = n; } return s; };
let s = play(C.init({}, 1), ['f2-f3', 'e7-e5', 'g2-g4', 'd8-h4']);
ok('chess fool\'s mate: black (player 0) wins', s.over && s.why === 'mate' && s.winner === 0, JSON.stringify([s.bad, s.why, s.winner]));
ok('chess: first player is white', C.init({}, 1).turn === 1 && C.init({}, 1).white === 1);
s = play(C.init({}, 0), ['e2-e4', 'e7-e5', 'g1-f3', 'b8-c6', 'f1-c4', 'g8-f6', 'e1-g1']);
ok('chess castling king side', !s.bad && s.b[sq('g1')].t === 'k' && s.b[sq('f1')].t === 'r' && !s.cs[0][0] && !s.cs[0][1], s.bad);
s = play(C.init({}, 0), ['e2-e4', 'f7-f5', 'e4-f5', 'g7-g6', 'f5-g6', 'f8-h6', 'g6-h7', 'g8-f6', 'g1-f3', 'e8-f8']);
ok('setup', !s.bad, s.bad);
s = play(C.init({}, 0), ['e2-e4', 'e7-e5', 'f1-c4', 'd8-h4', 'g1-f3', 'h4-f2']);
ok('chess: queen takes f2 is check', !s.bad && s.check, s.bad);
s = play(C.init({}, 0), ['e2-e4', 'e7-e5', 'g1-f3', 'd7-d6', 'f1-c4', 'c8-g4', 'h2-h3', 'g4-h5', 'd2-d3', 'h5-f3', 'd1-f3', 'f8-e7', 'e1-e2', 'g8-f6', 'e2-e1']);
ok('setup 2', !s.bad, s.bad);
ok('chess: no castling after the king moved', C.move(s, s.turn, { f: sq('e8'), t: sq('g8') }) && !C.targets(play(s, ['e8-g8']), sq('e1')).some(x => x.t === sq('g1')));
s = play(C.init({}, 0), ['e2-e4', 'a7-a6', 'e4-e5', 'd7-d5', 'e5-d6']);
ok('chess en passant', !s.bad && !s.b[sq('d5')] && s.b[sq('d6')].t === 'p', s.bad);
s = play(C.init({}, 0), ['e2-e4', 'a7-a6', 'e4-e5', 'd7-d5', 'h2-h3', 'h7-h6']);
ok('chess: en passant only right away', play(s, ['e5-d6']).bad === 'e5-d6');
s = play(C.init({}, 0), ['h2-h4', 'g7-g5', 'h4-g5', 'f8-g7', 'g5-g6', 'e7-e6', 'g6-h7', 'e8-e7']);
ok('setup 3', !s.bad, s.bad);
ok('chess promotion needs a piece', C.move(s, s.turn, { f: sq('h7'), t: sq('g8') }) === null);
const pr = C.move(s, s.turn, { f: sq('h7'), t: sq('g8'), pr: 'n' }); ok('chess promotion to a knight', pr && pr.b[sq('g8')].t === 'n');
ok('chess: a pawn may not be promoted to a king', C.move(s, s.turn, { f: sq('h7'), t: sq('g8'), pr: 'k' }) === null);
// castling through check: white rook... build: black bishop on c5 attacks f2? test via custom board
s = C.init({}, 0); s.b = Array(64).fill(null); s.b[sq('e1')] = { p: 0, t: 'k' }; s.b[sq('h1')] = { p: 0, t: 'r' }; s.b[sq('e8')] = { p: 1, t: 'k' }; s.b[sq('f8')] = { p: 1, t: 'r' };
ok('chess: no castling through check', !C.targets(s, sq('e1')).some(x => x.t === sq('g1')));
s.b[sq('f8')] = null; s.b[sq('a8')] = { p: 1, t: 'r' };
ok('chess: castling allowed when safe', C.targets(s, sq('e1')).some(x => x.t === sq('g1')));
// stalemate: black king a8, white queen c7... white to move Qc7 → stalemate? setup: white K c6? K b6 and Q c7 vs black Ka8 is stalemate.
s = C.init({}, 0); s.b = Array(64).fill(null); s.b[sq('a8')] = { p: 1, t: 'k' }; s.b[sq('b6')] = { p: 0, t: 'k' }; s.b[sq('d7')] = { p: 0, t: 'q' }; s.cs = [[false, false], [false, false]];
let st = C.move(s, 0, { f: sq('d7'), t: sq('c7') }); ok('chess stalemate is a draw', st && st.over && st.winner === -1 && st.why === 'stalemate', st && st.why);
// repetition
s = play(C.init({}, 0), ['g1-f3', 'g8-f6', 'f3-g1', 'f6-g8', 'g1-f3', 'g8-f6', 'f3-g1', 'f6-g8']);
ok('chess threefold repetition', s.over && s.why === 'repeat', JSON.stringify([s.bad, s.why]));
// odd: same seed → same pictures, a hit scores
const O = GAMES.odd; const a = O.init({ diff: 'hard' }, 0, 'abc'), b = O.init({ diff: 'hard' }, 0, 'abc'), c = O.init({ diff: 'hard' }, 0, 'abd');
ok('odd: same seed same picture', JSON.stringify(a.q) === JSON.stringify(b.q));
let diffSeen = false; for (let k = 0; k < 20; k++) if (JSON.stringify(O.init({}, 0, 's' + k).q) !== JSON.stringify(O.init({}, 0, 't' + k).q)) diffSeen = true; ok('odd: seeds change the pictures', diffSeen);
const h = O.move(a, 0, { i: a.q.at }); ok('odd hit scores and passes the turn', h.pts[0] === 1 && h.turn === 1 && h.last.hit);
const mi = O.move(a, 0, { i: -1 }); ok('odd timeout scores nothing', mi.pts[0] === 0 && mi.turn === 1);
ok('odd: different difficulty sizes', O.init({ diff: 'easy' }, 0, 'q').q.n === 9 && O.init({ diff: 'hard' }, 0, 'q').q.n === 25 && O.init({ diff: 'zzz' }, 0, 'q').q.n === 16);
// nine men's morris: a mill removes a piece, but not one in a mill while another can be taken
const M = GAMES.mor; let ms = M.init({}, 0);
for (const t of [0, 8, 1, 9]) ms = M.move(ms, ms.turn, { t });
ok('mor: placing', ms && ms.hand.join() === '7,7' && ms.b[0] === 0 && ms.b[8] === 1);
ok('mor: closing a mill needs the piece to remove', M.move(ms, 0, { t: 2 }) === null);
ok('mor: a mill removes a piece', M.move(ms, 0, { t: 2, x: 8 })?.b[8] === -1);
ok('mor: no removal without a mill', M.move(ms, 0, { t: 3, x: 8 }) === null);
ok('mor: moving before all are placed is refused', M.move(ms, 0, { f: 0, t: 7 }) === null);
ok('mor: own piece cannot be removed', M.move(ms, 0, { t: 2, x: 1 }) === null);
// gomoku: five wins, four does not; occupied points refused
const Gk = GAMES.gmk; let gs = Gk.init({}, 0);
for (let c = 0; c < 4; c++) { gs = Gk.move(gs, 0, { r: 7, c }); gs = Gk.move(gs, 1, { r: 0, c }); }
ok('gmk: four is not a win', !gs.over); ok('gmk: occupied refused', Gk.move(gs, 0, { r: 7, c: 0 }) === null);
gs = Gk.move(gs, 0, { r: 7, c: 4 }); ok('gmk: five wins', gs.over && gs.winner === 0 && gs.line.length === 5);
// matching cards: 1.3's layout unchanged without the themed sets; with them, the same deck from the same seed
const Mm = GAMES.mem, c13 = Mm.init({ size: 18 }, 0, 'seed!');
ok('mem classic: the 32 pictures of 1.3', c13.cards.every(x => x < 32) && c13.theme === -1 && c13.back === 0 && JSON.stringify(Mm.options({ size: 12, deck: 'x' })) === '{"size":12}');
const d1 = Mm.init({ size: 18, deck: 1 }, 0, 'seed!'), d2 = Mm.init({ size: 18, deck: 1 }, 0, 'seed!');
ok('mem deck: same seed, same cards and back', JSON.stringify(d1) === JSON.stringify(d2));
const themesSeen = new Set(), backsSeen = new Set(); for (let k = 0; k < 60; k++) { const d = Mm.init({ size: 18, deck: 1 }, 0, 'r' + k); themesSeen.add(d.theme); backsSeen.add(d.back); ok('mem deck: 18 distinct pairs', new Set(d.cards).size === 18); }
ok('mem deck: rounds differ', themesSeen.size >= 5 && backsSeen.size >= 4, [...themesSeen] + ' / ' + [...backsSeen]);
console.log(JSON.stringify(tally)); console.log(fails ? fails + " FAILED" : "ALL OK"); process.exit(fails ? 1 : 0);

// billiards: shots are not a list to enumerate; the computer plays both sides to the end, every shot checked
{
  const { poolAi } = await import('../js/pool.js');
  for (let k = 0; k < 6; k++) {
    let s = GAMES.pool.init({ style: k % 2 ? 'uk' : 'us' }, k % 2, 'pool' + k), n = 0;
    while (!s.over && n < 400) {
      const m = poolAi(s, s.turn, ['easy', 'medium', 'hard', 'pro'][k % 4], () => 0.5);
      ok('pool has a shot', !!m); if (!m) break;
      ok('pool wrong player refused', GAMES.pool.move(s, 1 - s.turn, m) === null);
      const t = GAMES.pool.move(s, s.turn, m); ok('pool shot accepted', !!t); if (!t) break;
      ok('pool same shot, same table', JSON.stringify(GAMES.pool.move(s, s.turn, m).b) === JSON.stringify(t.b));
      s = t; n++;
    }
    ok('pool ends', s.over, s.why);
  }
}

// billiards, two shots after a foul (1.3.7): the other plays twice, from where the cue ball lies (behind the line if it went in)
{
  const { poolAi } = await import('../js/pool.js');
  let fouls = 0, seconds = 0, eightLoss = 0;
  ok('pool: two shots only when asked', GAMES.pool.options({}).two === undefined && GAMES.pool.options({ two: 1 }).two === 1);
  ok('pool: the look is kept, unknown looks fall back', GAMES.pool.options({ felt: 'grass', frame: 'oak' }).felt === 'grass' && GAMES.pool.options({ felt: 'x', frame: 'y' }).frame === 'walnut');
  for (let k = 0; k < 10; k++) {
    let s = GAMES.pool.init({ two: 1 }, k % 2, 'two' + k), n = 0;
    while (!s.over && n < 400) {
      const m = poolAi(s, s.turn, ['easy', 'medium'][k % 2], () => Math.random());
      const t = GAMES.pool.move(s, s.turn, m); if (!t) { ok('pool two: shot accepted', false); break; }
      const l = t.last;
      if (l.foul && !t.over) {
        fouls++;
        ok('pool two: after a foul the other plays, with one more shot', t.turn === 1 - l.p && t.extra === 1);
        ok('pool two: no ball in hand, except behind the line after the cue ball went in', l.pocketed.some(x => x.n === 0) ? t.bih === 'kitchen' : t.bih === null);
      }
      if (!l.foul && !t.over && s.extra === 1 && !l.pocketed.some(x => x.n !== 0)) { seconds++; ok('pool two: a missed first shot keeps the turn for the second', t.turn === l.p && t.extra === 0 && l.second === true); }
      if (t.over && t.why !== 'eight' && t.why !== 'long') { eightLoss++; ok('pool two: the 8 potted wrongly loses', t.winner === 1 - l.p); }
      s = t; n++;
    }
    ok('pool two ends', s.over);
  }
  ok('pool two: fouls and second shots were seen', fouls > 3 && seconds > 0, JSON.stringify({ fouls, seconds, eightLoss }));
}

// billiards, the shot clock (1.3.7): "time" from the player whose turn it is is a foul; refused without a clock
{
  const P = GAMES.pool;
  ok('pool clock: kept only for known values', P.options({ clock: 30 }).clock === 30 && P.options({ clock: 7 }).clock === undefined && P.options({ clock: 0 }).clock === undefined);
  const s0 = P.init({ two: 1, clock: 15 }, 0, 'clk');
  ok('pool clock: refused without a clock', P.move(P.init({ two: 1 }, 0, 'clk'), 0, { timeout: 1 }) === null);
  ok('pool clock: refused from the other player', P.move(s0, 1, { timeout: 1 }) === null);
  const t = P.move(s0, 0, { timeout: 1 });
  ok('pool clock: time is a foul, two shots to the other, balls untouched', t && t.turn === 1 && t.extra === 1 && t.last.foul === 'time' && JSON.stringify(t.b) === JSON.stringify(s0.b) && t.bih === 'kitchen');
}

// billiards, the last black (2.0): by default it wins in any pocket; "only the called pocket" is an option chosen before play
{
  const P = GAMES.pool, { W: TW, H: TH } = await import('../js/pool.js');
  ok('pool any8: by the choice, and only then', P.options({ black: 'any' }).any8 === 1 && P.options({ black: 'call' }).any8 === undefined && P.options({}).any8 === undefined);
  // only the 8 left for player 0 (solids down): the 8 a little off the top-left pocket, the cue ball straight behind it
  const table = o => { const s = P.init(o, 0, 'b8'); return { ...s, brk: false, open: false, bih: null, grp: ['s', 't'], turn: 0,
    b: s.b.map(b => b.n === 0 ? { ...b, x: 600, y: 600, in: false } : b.n === 8 ? { ...b, x: 300, y: 300, in: false } : b.n < 8 ? { ...b, in: true } : { ...b, x: TW - 200 + (b.n % 3) * 70, y: TH - 160 - Math.floor(b.n / 3) * 70, in: false }) }; };
  const shot = { dx: -1000, dy: -1000, p: 45, sx: 0, sy: 0 };
  const a = P.move(table({ black: 'any' }), 0, { ...shot, call: 5 });
  ok('pool any8: the 8 in another pocket than the called one wins', a && a.over && a.winner === 0 && a.why === 'eight', a && JSON.stringify({ w: a.winner, why: a.why, p: a.last.pocketed }));
  const b = P.move(table({ black: 'any' }), 0, shot);
  ok('pool any8: no pocket needs calling', b && b.over && b.winner === 0);
  const c = P.move(table({ black: 'call' }), 0, { ...shot, call: 5 });
  ok('pool called pocket (chosen): in another one it loses', c && c.over && c.winner === 1 && c.why === 'eightwrong', c && JSON.stringify({ w: c.winner, why: c.why }));
  ok('pool called pocket (chosen): a pocket must be called', P.move(table({ black: 'call' }), 0, shot) === null);
  const d = P.move(table({ black: 'call' }), 0, { ...shot, call: 0 });
  ok('pool called pocket (chosen): in that one it wins', d && d.over && d.winner === 0);
}
