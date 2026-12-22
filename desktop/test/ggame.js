// Group games (2.4.0), with three devices: a member who accepts late watches (told who plays) instead of waiting;
// members outside the game see it going on in the chat and watch from there; "book your turn" puts them at the back
// of the queue and they play the winner next; when the host leaves, the next player hosts and the game goes on.
// node test/ggame.js <desktop dir> <output dir>
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const DESK = process.argv[2], OUT = process.argv[3];
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (what, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + what + (ok || !more ? '' : ' — ' + more)); if (!ok) fails++; };
const waitFor = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn().catch(() => false)) return true; await sleep(200); } return false; };

async function launch(name, home) {
  fs.mkdirSync(home, { recursive: true });
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), SHARIK_PROFILE: name, SHARIK_DEBUG: '1', SHARIK_FAKE_MEDIA: '1', SHARIK_TEST_NET: '1' } });
  const page = await app.firstWindow();
  page.on('pageerror', e => { console.log(`pageerror ${name}`, e.message); });
  await page.waitForLoadState('domcontentloaded');
  await page.setViewportSize({ width: 1200, height: 820 }).catch(() => {});
  return { app, page, name };
}
async function onboard(d, nm) {
  await d.page.waitForSelector('.onboard input[type=text]'); await d.page.fill('.onboard input[type=text]', nm);
  await d.page.click('.onboard .avgrid button:nth-child(3)'); await d.page.click('.onboard .btn.primary'); await d.page.waitForSelector('#list');
}
async function pair(a, b, bName) {
  await a.page.click('.me .iconbtn.primary');
  const btn = a.page.locator('.dev', { hasText: bName }).locator('button'); await btn.waitFor({ timeout: 20000 }); await btn.click();
  await Promise.all([a.page.waitForSelector('#paircode', { timeout: 20000 }), b.page.waitForSelector('#paircode', { timeout: 20000 })]);
  await a.page.click('#pairok'); await b.page.click('#pairok');
  await a.page.waitForSelector('.head'); await b.page.waitForSelector('.head');
  await sleep(500);
}
const ev = (d, fn, arg) => d.page.evaluate(fn, arg);
const G = d => ev(d, () => { const k = window.__sharik.games, s = k.s; return s ? { step: s.step, host: s.host, players: s.players, seats: s.seats, queue: s.queue, round: s.round, b: s.st && s.st.b, over: s.st && s.st.over, watching: k.watching(s), place: k.myPlace(s), me: window.__sharik.core.myId, late: !!s.late } : null; });
const shot = (d, n) => d.page.screenshot({ path: path.join(OUT, `ggame-${d.name}-${n}.png`) });
const openChat = (d, name) => d.page.locator('#list .row', { hasText: name }).first().click();
const play = (d, i) => ev(d, i => window.__sharik.games.play({ i }), i);

(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-ggame-'));
  const A = await launch('a', path.join(base, 'a')), B = await launch('b', path.join(base, 'b')), C = await launch('c', path.join(base, 'c'));
  try {
    await onboard(A, 'Owner'); await onboard(B, 'Bee'); await onboard(C, 'Cee');
    await pair(A, B, 'Bee'); await pair(A, C, 'Cee');
    const id = d => ev(d, () => window.__sharik.core.myId);
    const [aId, bId, cId] = [await id(A), await id(B), await id(C)];
    const gid = await ev(A, async ids => (await window.__sharik.core.createGroup('Family', ids)).id, [bId, cId]);
    for (const d of [B, C]) { await waitFor(() => ev(d, g => !!window.__sharik.core.invites[g], gid), 20000); await ev(d, g => window.__sharik.core.acceptInvite(g), gid); }
    await waitFor(() => ev(C, g => { const x = window.__sharik.core.groups.get(g); return !!x && x.members.length === 3; }, gid), 20000);
    await waitFor(() => ev(B, c => window.__sharik.core.isOnline(c), cId), 30000);
    for (const d of [A, B, C]) await openChat(d, 'Family');

    // ---------------------------------------------------------------- A invites, B is first: the game starts without C
    await A.page.click('#gamebtn'); await A.page.click('#gpick-ttt .gmain');
    await B.page.waitForSelector('#gameaccept', { timeout: 15000 }); await C.page.waitForSelector('#gameaccept', { timeout: 15000 });
    await B.page.click('#gameaccept');
    await A.page.waitForSelector('#gamestart:not([disabled])', { timeout: 10000 }); await A.page.click('#gamestart');
    check('A and B play', await waitFor(async () => (await G(A))?.step === 'playing' && (await G(B))?.step === 'playing'));
    await play(A, 4);
    // C accepts the invitation late: told that two are playing, and watches the table as it is
    await C.page.click('#gameaccept');
    check('C, late, watches instead of waiting', await waitFor(async () => (await G(C))?.watching === true, 10000));
    const note = await C.page.textContent('#gamewatchnote').catch(() => '');
    check('…told who is playing, and that a turn can be booked', note.includes('Owner') && note.includes('Bee') && await C.page.isVisible('#gamebook'), note);
    check('…the same board, with the move already played', (await G(C)).b[4] === 0);
    await shot(C, 'late');
    await play(B, 0);
    check('C sees every move live', await waitFor(async () => (await G(C)).b[0] === 1, 8000));
    check('…and cannot play', await ev(C, () => window.__sharik.games.play({ i: 8 })) === false);

    // ---------------------------------------------------------------- C leaves; sees the game going on in the chat; watches from there
    await C.page.click('#gameclose'); await C.page.click('#cfmok', { timeout: 3000 }).catch(() => {});
    check('C left: out of the game', await waitFor(async () => (await G(C)) === null, 5000));
    check('the chat shows the game going on, and who plays', await waitFor(() => C.page.isVisible('#ggbarwatch'), 30000) && (await C.page.textContent('#ggbar')).includes('Bee'));
    await shot(C, 'bar');
    // 2.4.4: a phone held upright: the bar and its button inside the screen (it went off its edge)
    { const cdp = await C.page.context().newCDPSession(C.page);
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
      await sleep(500);
      const r = await C.page.evaluate(() => { const a = document.querySelector('#ggbar').getBoundingClientRect(), b = document.querySelector('#ggbarwatch').getBoundingClientRect(), w = document.documentElement.clientWidth; return { bar: [Math.round(a.left), Math.round(a.right)], btn: [Math.round(b.left), Math.round(b.right)], w }; });
      check('…on a phone upright, the bar and its Watch button stay inside the screen', r.bar[0] >= -1 && r.bar[1] <= r.w + 1 && r.btn[0] >= -1 && r.btn[1] <= r.w + 1 && r.btn[1] > r.btn[0], JSON.stringify(r));
      await shot(C, 'bar-phone');
      await cdp.send('Emulation.clearDeviceMetricsOverride'); await sleep(400); }
    await C.page.click('#ggbarwatch');
    check('watching again, from the bar', await waitFor(async () => (await G(C))?.watching === true && (await G(C)).b[0] === 1, 10000));

    // ---------------------------------------------------------------- C books a turn: plays the next round against the winner
    await C.page.click('#gamebook');
    check('booked: C is a player, next in the queue', await waitFor(async () => { const c = await G(C); return c && !c.watching && c.place === 2; }, 10000));
    check('…A and B see C in the queue', await waitFor(async () => (await G(A)).queue.length === 3 && (await G(B)).players.includes(cId), 8000));
    check('…"give back my turn" shown', await C.page.isVisible('#gameunbook'));
    await shot(C, 'booked');
    // A wins: 4, 1, 7 against 0, 2
    await play(A, 1); await waitFor(async () => (await G(B)).b[1] === 0); await play(B, 2); await waitFor(async () => (await G(A)).b[2] === 1); await play(A, 7);
    check('A wins the round, seen by all', await waitFor(async () => (await G(A)).over && (await G(B)).over && (await G(C)).over, 8000));
    await A.page.click('#cardclose').catch(() => {}); await A.page.click('#gameagain');
    check('next round: the winner against the one who booked', await waitFor(async () => { const c = await G(C); return c.round === 2 && c.seats.map(i => c.players[i]).sort().join() === [aId, cId].sort().join(); }, 8000));
    check('…B, the loser, waits at the back', (await G(B)).place === 2);

    // ---------------------------------------------------------------- the host leaves: the next player hosts, the game goes on
    await ev(A, () => window.__sharik.games.leave());
    check('A left: B hosts now (on every device)', await waitFor(async () => (await G(B))?.host === bId && (await G(C))?.host === bId, 8000));
    check('…and B and C go on playing', await waitFor(async () => { const c = await G(C); return c && c.step === 'playing' && c.seats.map(i => c.players[i]).includes(bId) || (c && c.over); }, 8000));
    check('…A sees the game going on, and may watch', await waitFor(() => A.page.isVisible('#ggbarwatch'), 30000));
    await A.page.click('#ggbarwatch');
    check('A watches, from the new host', await waitFor(async () => (await G(A))?.watching === true, 10000));
    await ev(B, () => window.__sharik.games.leave());
    check('two left at the table, one goes: the game ends for all', await waitFor(async () => (await G(C)) === null && (await G(A)) === null, 10000));
    check('…and the bar goes', await waitFor(async () => !(await C.page.isVisible('#ggbar')), 70000));
  } catch (e) { console.log('ERR', e.stack); fails++; }
  await Promise.all([A, B, C].map(d => d.app.close())).catch(() => {});
  console.log(fails ? fails + ' FAILED' : 'ALL OK');
  process.exit(fails ? 1 : 0);
})();
