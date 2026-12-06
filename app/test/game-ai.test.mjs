// The computer player: always a legal move, on every board and level; it beats random play; and how long it thinks.
// node app/test/game-ai.test.mjs
const { GAMES } = await import(new URL('../js/game-rules.js', import.meta.url));
const { bestMove, movesOf, LEVELS } = await import(new URL('../js/game-ai.js', import.meta.url));
let fails = 0; const ok = (l, c, x = '') => { if (!c) { fails++; console.log('FAIL', l, x); } };
const opts = { ttt: [{ size: 3 }, { size: 4 }, { size: 5 }], c4: [{ size: 7 }, { size: 9 }], dots: [{ size: 3 }, { size: 4 }], dama: [{ size: 8 }, { size: 10 }], chess: [{}], rev: [{ size: 6 }, { size: 8 }], man: [{ seeds: 4 }, { seeds: 6 }], mor: [{}], gmk: [{ size: 13 }] };
const report = {};
for (const g of Object.keys(opts)) for (const o of opts[g]) for (const level of LEVELS) {
  const games = g === 'chess' ? 1 : 2;
  let wins = 0, slow = 0;
  for (let k = 0; k < games; k++) {
    const ai = k % 2;
    let s = GAMES[g].init(o, 0, 'x' + k), plies = 0;
    while (!s.over && plies < 400) {
      let mv;
      if (s.turn === ai) { const t = Date.now(); mv = bestMove(g, s, ai, level); slow = Math.max(slow, Date.now() - t); }
      else { const ms = movesOf(g, s); mv = ms[Math.floor(Math.random() * ms.length)]; }
      const n = GAMES[g].move(s, s.turn, mv);
      ok(`${g} ${JSON.stringify(o)} ${level}: legal move`, !!n, JSON.stringify(mv));
      if (!n) break;
      s = n; plies++;
    }
    if (s.winner === ai) wins++;
  }
  report[`${g}${o.size || o.seeds || ''}:${level}`] = `${wins}/${games} won, slowest ${slow} ms`;
  if (level === 'pro' && g !== 'chess') ok(`${g} pro beats random`, wins >= games - 1, wins + '/' + games);
}
console.log(report);
console.log(fails ? `${fails} FAILED` : 'ALL OK');
process.exit(fails ? 1 : 0);
