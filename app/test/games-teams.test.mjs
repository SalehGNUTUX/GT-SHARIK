// A group's games (2.4.2): in a game for two, a member joins a player's side (teams, unless the group's owner turned
// them off): the side keeps its seat, its members take its turns one after another, any of them may move, and when
// its first player leaves the next one takes the place. In a game for many, one who books chooses: one more at the
// table, or the place of the one with the fewest points after the round.
globalThis.window ??= globalThis;
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { Games } = await import('../js/games.js');
const { GAMES } = await import('../js/game-rules.js');
let fails = 0; const check = (n, ok, x = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + n + (ok ? '' : ' — ' + x)); if (!ok) fails++; };

const [A, B, Cc, D, E] = ['a', 'b', 'c', 'd', 'e'].map(x => x.repeat(32));
const GRP = 'g:' + '1'.repeat(24), GID = 'f'.repeat(24);
let sent = [];
const games = (teams = true) => new Games({ on() {}, myId: A, info: { version: '2.4.2' }, isOnline: () => true, logGame() {}, peerApp: () => '',
  groups: new Map([[GRP, { id: GRP, members: [A, B, Cc, D, E], teams }]]), sendTo: (to, o) => { sent.push([to, o]); return true; } });
const table = (g, game, players) => {
  g.s = { kind: 'group', grp: GRP, gid: GID, t0: Date.now(), host: A, players: [...players], seats: [0, 1], g: game, o: GAMES[game].options({}), me: 0, step: 'playing',
    score: players.map(() => 0), rounds: 0, gone: [], pend: new Map(), queue: players.map((_, i) => i), seed: 'seed', watch: [], declined: [] };
  g._round(1);
  return g.s;
};
const n = s => s.st.n;

// ---- teams in a game for two
{
  const g = games(), s = table(g, 'ttt', [A, B]);
  s.watch = [Cc];
  sent = [];
  await g._signal(Cc, { t: 'game-gbook', gid: GID, as: 'team', cap: B });
  const add = sent.find(([, o]) => o.t === 'game-gadd');
  check('joining a side: told to the table, from the next round', add && add[1].as === 'team' && add[1].cap === B && add[1].r === 2, JSON.stringify(sent.map(x => x[1])));
  check('…on B\'s side, not in the queue', s.mates.length === 1 && s.mates[0].cap === 1 && !s.queue.includes(2), JSON.stringify(s.mates) + ' ' + s.queue);
  check('…still two seats', s.seats.length === 2);
  check('this round: B alone at its seat', g.mover(s, 1) === B && !g._mayMove(s, 1, Cc));
  // round 1: A (seat 0) wins on the top row
  g.play({ i: 0 }); g._gMove(B, { r: 1, n: n(s), mv: { i: 3 } }); g.play({ i: 1 }); g._gMove(B, { r: 1, n: n(s), mv: { i: 4 } }); g.play({ i: 2 });
  check('round 1 over', s.st.over && s.result.winner === 0, JSON.stringify(s.result));
  g._round(2);
  check('round 2: the side begins (B first)', s.st.turn === 1 && g.mover(s, 1) === B, g.mover(s, 1));
  g._gMove(B, { r: 2, n: n(s), mv: { i: 4 } });
  g.play({ i: 0 });
  check('…then its next member', g.mover(s, 1) === Cc, g.mover(s, 1));
  check('…any of the side may move (nobody waits), nobody else', g._mayMove(s, 1, B) && g._mayMove(s, 1, Cc) && !g._mayMove(s, 1, D) && !g._mayMove(s, 1, A));
  const before = n(s);
  g._gMove(Cc, { r: 2, n: n(s), mv: { i: 8 } });
  check('the second member\'s move counts for the side', n(s) === before + 1 && s.st.b[8] === 1 && g.s === s);
  g.play({ i: 1 });
  check('…and the turn comes back to the first', g.mover(s, 1) === B, g.mover(s, 1));
  g._gGone(B);
  check('its first player leaves: the next of the side takes the seat, the round goes on', s.seats.includes(2) && !s.seats.includes(1) && !s.st.over && s.queue.includes(2), JSON.stringify({ seats: s.seats, q: s.queue, over: s.st.over }));
  check('…and may move', g._mayMove(s, 1, Cc) && g.mover(s, 1) === Cc);
  // leaving a side: from the next round
  const g2 = games(), s2 = table(g2, 'ttt', [A, B]);
  s2.watch = [Cc]; await g2._signal(Cc, { t: 'game-gbook', gid: GID, as: 'team', cap: B }); g2._round(2);
  check('in the side from round 2', g2.teamOf(s2, 1).includes(2));
  await g2._signal(Cc, { t: 'game-gsit', gid: GID, on: false, team: 1, r: 3 });
  check('leaving it counts from the next round', g2.teamOf(s2, 1).includes(2) && !g2.teamOf(s2, 1, 3).includes(2), JSON.stringify(s2.mates));
}
// ---- a side holds three at most; teams off in the group: refused
{
  const g = games(), s = table(g, 'ttt', [A, B]);
  s.watch = [Cc, D, E];
  await g._signal(Cc, { t: 'game-gbook', gid: GID, as: 'team', cap: B });
  await g._signal(D, { t: 'game-gbook', gid: GID, as: 'team', cap: B });
  sent = [];
  await g._signal(E, { t: 'game-gbook', gid: GID, as: 'team', cap: B });
  check('a side holds three at most', g.teamOf(s, 1, 2).length === 3 && sent.some(([to, o]) => to === E && o.t === 'game-gfull'), JSON.stringify(s.mates));
  const off = games(false), s3 = table(off, 'ttt', [A, B]);
  s3.watch = [Cc]; sent = [];
  await off._signal(Cc, { t: 'game-gbook', gid: GID, as: 'team', cap: B });
  check('teams turned off by the owner: refused', !(s3.mates || []).length && sent.some(([to, o]) => to === Cc && o.t === 'game-gfull') && !off.sides(s3).length);
  check('…and the game for two keeps its queue: booked = the loser\'s place', (await off._signal(Cc, { t: 'game-gbook', gid: GID, as: 'join' }), s3.queue.length === 3 && s3.seats.length === 2));
}
// ---- a game for many: one more, or the loser's place
{
  const g = games(), s = table(g, 'mem', [A, B]);
  s.watch = [Cc, D];
  await g._signal(Cc, { t: 'game-gbook', gid: GID, as: 'swap' });
  check('booked for a place: waits, not at the table', s.wait.join() === '2' && s.bench.includes(2), JSON.stringify({ w: s.wait, b: s.bench }));
  s.st = { ...s.st, pts: [3, 1] };
  g._roundOver(0, 'end');
  check('after the round: the one with the fewest points gives the place, and waits', s.wait.join() === '1' && s.bench.includes(1) && !s.bench.includes(2), JSON.stringify({ w: s.wait, b: s.bench }));
  g._round(2);
  check('round 2: the one who waited plays, the loser watches', s.seats.includes(2) && s.seats.includes(0) && !s.seats.includes(1) && s.seats.length === 2, String(s.seats));
  await g._signal(D, { t: 'game-gbook', gid: GID, as: 'join' });
  g._round(3);
  check('booked as one more: at the table from the next round', s.seats.length === 3 && s.seats.includes(3), String(s.seats));
  // the snapshot a watcher gets keeps who waits and the sides
  const snap = g._snap(s);
  check('the watchers\' snapshot carries who waits', Array.isArray(snap.wait) && snap.wait.includes(1) && Array.isArray(snap.mates));
}
console.log(fails ? `\n${fails} FAILED` : '\nALL OK'); process.exit(fails ? 1 : 0);
