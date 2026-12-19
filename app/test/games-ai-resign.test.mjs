// Giving up while the computer is thinking: the round ends, the game stays open, and another round can start.
globalThis.window ??= globalThis;
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { Games } = await import('../js/games.js');
let fails = 0; const check = (n, ok, x = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + n + (ok ? '' : ' — ' + x)); if (!ok) fails++; };
const g = new Games({ on() {}, myId: 'me', info: { version: '2.1.2' }, isOnline: () => false, logGame() {}, peerApp: () => '' });
g.startLocal('mem', {}, 'pro');
const s = g.s;
for (let k = 0; k < 40 && g.myTurn(); k++) { const st = s.st, h = st.cards.map((_, i) => i).filter(i => st.found[i] === -1 && !st.open.includes(i)); g.play({ i: h.find(i => !st.open.length || st.cards[i] !== st.cards[st.open[0]]) ?? h[0] }); }
check("it is the computer's turn", !g.myTurn() && !s.st.over);
g.resign();
await new Promise(r => setTimeout(r, 3000));
check('the game stays open after giving up', g.s === s && s.st.over, String(g.s && g.s.step));
g.again();
check('and another round starts', g.s === s && s.round === 2 && !s.st.over);
g.leave();
console.log(fails ? `\n${fails} FAILED` : '\nALL OK'); process.exit(fails ? 1 : 0);
