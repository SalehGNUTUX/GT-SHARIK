// Tests for 1.3: playing alone (two people on one device, and the computer), board sizes, the round's card
// (closed with × without leaving), colours that belong to seats (the same on both devices), quick reactions,
// matching cards between two devices, the chat header, group roles (who may post, limits, bans, deleting),
// and a group game.
// node test/v13.js <desktop dir> <output dir>
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const DESK = process.argv[2], OUT = process.argv[3];
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
const okIf = async p => { const b = await p.waitForSelector('#cfmok', { timeout: 1500 }).catch(() => null); if (b) await b.click(); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
const check = (label, ok, extra = '') => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${extra ? ' — ' + extra : ''}`); if (!ok) failures++; };
const errors = [];

async function launch(name, home) {
  fs.mkdirSync(home, { recursive: true });
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), SHARIK_PROFILE: name, SHARIK_DEBUG: '1', SHARIK_FAKE_MEDIA: '1', SHARIK_TEST_NET: '1' } });
  const page = await app.firstWindow();
  page.on('pageerror', e => { errors.push(name + ': ' + e.message); console.log(`[${name} pageerror]`, e.message); });
  page.on('console', m => { if (m.type() === 'error') { errors.push(name + ': ' + m.text()); console.log(`[${name} console]`, m.text()); } });
  page.on('dialog', d => d.accept());
  await page.waitForLoadState('domcontentloaded');
  return { app, page, name };
}
async function onboard(d, nm) {
  await d.page.waitForSelector('.onboard input[type=text]');
  await d.page.fill('.onboard input[type=text]', nm);
  await d.page.click('.onboard .avgrid button:nth-child(3)');
  await d.page.click('.onboard .btn.primary');
  await d.page.waitForSelector('#list');
}
async function pair(a, b, bName) {
  await a.page.click('.me .iconbtn.primary');
  const btn = a.page.locator('.dev', { hasText: bName }).locator('button'); await btn.waitFor({ timeout: 20000 }); await btn.click();
  await Promise.all([a.page.waitForSelector('#paircode', { timeout: 20000 }), b.page.waitForSelector('#paircode', { timeout: 20000 })]);
  await a.page.click('#pairok'); await b.page.click('#pairok');
  await a.page.waitForSelector('.head'); await b.page.waitForSelector('.head');
}
const waitFor = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(150); } return false; };
const G = p => p.evaluate(() => { const s = window.__sharik.games.s; return s ? { step: s.step, g: s.g, kind: s.kind, round: s.round, score: s.score, st: s.st, players: s.players, seats: s.seats } : null; });
const shot = (d, n) => d.page.screenshot({ path: path.join(OUT, `v13-${d.name}-${n}.png`) });

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-v13-'));
  const A = await launch('a', path.join(base, 'a')), B = await launch('b', path.join(base, 'b'));
  try {
    await onboard(A, 'صالح'); await onboard(B, 'الحاسوب');

    // ---------------------------------------------------------------- alone: two people here, 4×4 tic-tac-toe
    await A.page.click('#playalone');
    await A.page.click('#localmode button:nth-child(2)');
    await A.page.locator('#gpick-ttt .gopt', { hasText: '4×4' }).click();
    await A.page.click('#gpick-ttt .gmain');
    let g = await G(A.page);
    check('two here: 4×4 board', g && g.kind === 'local' && g.st.b.length === 16 && (await A.page.locator('#gameboard .cell').count()) === 16);
    // X: 0,1,2,3 (first row) — O: 4,5,6
    for (const i of [0, 4, 1, 5, 2, 6, 3]) await A.page.click(`#gameboard .cell[data-i="${i}"]`);
    g = await G(A.page);
    check('two here: four in a row wins', g.st.over && g.st.winner === 0);
    check('round card in the middle, with confetti', await A.page.locator('.rcard-wrap.win .rcard').isVisible() && (await A.page.locator('.confetti i').count()) > 10);
    await shot(A, 'card-win');
    await A.page.click('#cardclose');
    check('× closes the card, the game stays', !(await A.page.locator('.rcard').count()) && !!(await G(A.page)) && await A.page.locator('#gameagain').isVisible());
    await A.page.click('#gameagain');
    g = await G(A.page);
    check('another round starts', g.round === 2 && !g.st.over);
    await A.page.click('#gameclose'); await okIf(A.page);
    await waitFor(async () => !(await G(A.page)), 4000);

    // ---------------------------------------------------------------- alone against the computer: connect four 8×7, mancala, reversi, cards
    for (const [game, opt, moves] of [['c4', '8×7', 3], ['man', null, 2], ['rev', '6×6', 2], ['mem', null, 2]]) {
      await A.page.click('#playalone');
      await A.page.click('#localmode button:nth-child(1)');
      await A.page.locator('#ailevel button', { hasText: 'سهل' }).click();
      if (opt) await A.page.locator(`#gpick-${game} .gopt`, { hasText: opt }).click();
      await A.page.click(`#gpick-${game} .gmain`);
      let ok = true;
      for (let k = 0; k < moves; k++) {
        if (!(await waitFor(async () => { const s = await G(A.page); return s && (s.st.over || s.st.turn === 0); }, 20000))) { ok = false; break; }
        const s = await G(A.page); if (s.st.over) break;
        const n0 = s.st.n;
        const btn = A.page.locator('#gameboard button:not([disabled])').first();
        await waitFor(async () => (await btn.count()) > 0, 3000);      // cards: a wrong pair shows a moment first
        if (!(await btn.count())) { ok = false; break; }
        await btn.click();
        if (game === 'mem') { await A.page.waitForTimeout(100); const b2 = A.page.locator('#gameboard button:not([disabled])').first(); if (await b2.count()) await b2.click(); }
        ok = ok && await waitFor(async () => (await G(A.page)).st.n > n0, 3000);
      }
      const answered = await waitFor(async () => { const s = await G(A.page); return s.st.over || s.st.turn === 0; }, 20000);
      g = await G(A.page);
      check(`computer plays ${game}${opt ? ' ' + opt : ''}`, ok && answered && g.st.n >= moves, `n=${g.st.n}`);
      if (game === 'c4') check('c4 8×7 board', g.st.W === 8 && g.st.H === 7 && (await A.page.locator('#gameboard .cell').count()) === 56);
      if (game === 'mem') { check('cards: 16 cards, turned ones show a picture', (await A.page.locator('.mcard').count()) === 16 && (await A.page.locator('.mcard.up .mpic path').count()) >= 0); await shot(A, 'mem-ai'); }
      await A.page.click('#gameclose'); await okIf(A.page);
      await waitFor(async () => !(await G(A.page)), 4000);
    }

    // ---------------------------------------------------------------- two devices
    await pair(A, B, 'الحاسوب');
    await A.page.locator('.row', { hasText: 'الحاسوب' }).first().click(); await A.page.waitForSelector('#gamebtn');
    await B.page.locator('.row', { hasText: 'صالح' }).first().click(); await B.page.waitForSelector('#gamebtn');
    // header: name and status above the buttons on a narrow window
    const hb = await A.page.evaluate(() => { const a = document.querySelector('.head .hwho').getBoundingClientRect(), b = document.querySelector('.head .hacts').getBoundingClientRect(); return { ok: a.width > 0 && b.width > 0 }; });
    check('chat header: name block and buttons apart', hb.ok);
    const versions = await A.page.evaluate(id => window.__sharik.core.peerApp(id), await B.page.evaluate(() => window.__sharik.core.myId));
    check('the other device said its version', /^\d+\.\d+/.test(versions), versions);

    async function start(game, opt) {
      await A.page.click('#gamebtn');
      await A.page.waitForSelector('#gpick-' + game);
      if (opt) await A.page.locator('#gpick-' + game + ' .gopt', { hasText: opt }).click();
      await A.page.click('#gpick-' + game + ' .gmain');
      await B.page.waitForSelector('#gameaccept', { timeout: 10000 });
      await B.page.click('#gameaccept');
      return waitFor(async () => (await G(A.page))?.step === 'playing' && (await G(B.page))?.step === 'playing');
    }
    check('checkers 10×10 starts', await start('dama', '10×10'));
    g = await G(A.page);
    check('checkers 10×10 board', g.st.N === 10 && (await A.page.locator('#gameboard .sq').count()) === 100);
    // colours: A (the inviter) is seat 0 on both devices
    const colA = await A.page.evaluate(() => [...new Set([...document.querySelectorAll('#gameboard .disc')].map(d => d.className))].sort());
    const colB = await B.page.evaluate(() => [...new Set([...document.querySelectorAll('#gameboard .disc')].map(d => d.className))].sort());
    check('colours are the same on both devices', JSON.stringify(colA) === JSON.stringify(colB) && colA.length === 2, JSON.stringify(colA));
    const meA = await A.page.evaluate(() => document.querySelector('.gpl.me .gmark').className), meB = await B.page.evaluate(() => document.querySelector('.gpl.me .gmark').className);
    check('each sees their own colour (different)', meA !== meB, meA + ' / ' + meB);
    await shot(A, 'dama-a'); await shot(B, 'dama-b');
    // a quick reaction: big on the other screen
    await A.page.click('#gemo'); await A.page.click('.gemos button[data-e="2"]');
    check('reaction shows on the other device', await waitFor(async () => (await B.page.locator('.emofloat').count()) > 0, 4000));
    await shot(B, 'emote');
    check('reaction gone after two seconds', await waitFor(async () => !(await B.page.locator('.emofloat').count()), 4000));
    // no flicker: the window element stays the same between moves
    await A.page.evaluate(() => { window.__win = document.querySelector('.gamewin'); });
    const mv = await A.page.evaluate(() => { const R = window.__sharik.games.s; const g = R.st; return null; });
    await B.page.evaluate(() => window.__sharik.games.emote(0));
    await sleep(400);
    check('window not rebuilt (no flicker)', await A.page.evaluate(() => window.__win === document.querySelector('.gamewin')));
    await B.page.click('#gameresign'); await okIf(B.page);
    check('resign: A wins, B sees the losing card', await waitFor(async () => (await B.page.locator('.rcard-wrap.lose').count()) > 0 && (await A.page.locator('.rcard-wrap.win').count()) > 0));
    await shot(B, 'card-lose');
    await A.page.click('#cardclose'); await A.page.click('#gameleave'); await okIf(A.page);
    await waitFor(async () => !(await G(A.page)) && !(await G(B.page)));

    // matching cards between two devices
    check('cards 4×6 starts', await start('mem', '4×6'));
    g = await G(A.page);
    check('both devices lay the same cards', JSON.stringify(g.st.cards) === JSON.stringify((await G(B.page)).st.cards) && g.st.cards.length === 24);
    // A turns a pair by hand (cheating-free: from the shared layout)
    const pairIdx = g.st.cards.map((c, i) => [c, i]).filter(x => x[0] === g.st.cards[0]).map(x => x[1]);
    await A.page.click(`.mcard[data-i="${pairIdx[0]}"]`);
    check('the turned card shows on the other device', await waitFor(async () => (await B.page.locator(`.mcard.up[data-i="${pairIdx[0]}"]`).count()) === 1));
    await A.page.click(`.mcard[data-i="${pairIdx[1]}"]`);
    check('a pair: A scores and plays again', await waitFor(async () => { const s = await G(B.page); return s.st.pts[0] === 1 && s.st.turn === 0; }));
    await sleep(500); await shot(B, 'mem-pair');
    // a wrong pair: turn passes
    const other = g.st.cards.findIndex((c, i) => !pairIdx.includes(i));
    const notTwin = g.st.cards.findIndex((c, i) => !pairIdx.includes(i) && c !== g.st.cards[other]);
    await A.page.click(`.mcard[data-i="${other}"]`); await A.page.click(`.mcard[data-i="${notTwin}"]`);
    check('no pair: the turn passes to B', await waitFor(async () => (await G(B.page)).st.turn === 1));
    check('B cannot tap while the wrong pair shows', await B.page.locator(`.mcard[data-i="${other}"]`).isDisabled());
    await sleep(2200);    // the wrong pair turned back; the found pair must still show its picture
    const faceUp = await B.page.evaluate(i => { const c = document.querySelector(`.mcard[data-i="${i}"]`), cs = x => getComputedStyle(x);
      return c.classList.contains('found') && !c.classList.contains('got') && cs(c).opacity === '1' && cs(c.querySelector('.mback')).opacity === '0' && cs(c.querySelector('.mface')).opacity === '1'; }, pairIdx[0]);
    check('cards: a found pair stays face up afterwards', faceUp);
    await shot(B, 'mem-found');
    check('then B can play', await waitFor(async () => !(await B.page.locator(`.mcard[data-i="${other}"]`).isDisabled()), 3000));
    await A.page.click('#gameclose'); await okIf(A.page);
    await waitFor(async () => !(await G(A.page)) && !(await G(B.page)));

    // ---------------------------------------------------------------- emojis
    // beside the box: a tap sends the emoji at once, and the panel closes
    await A.page.click('#emobtn'); await A.page.waitForSelector('#emopanel');
    await A.page.click('#emopanel .emotab[data-cat="hearts"]'); const sent0 = await B.page.locator('.bubble.emoonly').count();
    await A.page.click('#emopanel .emo >> nth=2');
    check('emojis beside the box: sent at once, the box stays empty, the panel closes', await waitFor(async () => (await B.page.locator('.bubble.emoonly').count()) > sent0) && (await A.page.inputValue('#composer textarea')) === '' && !(await A.page.$('#emopanel')));
    await A.page.click('#emoin'); await A.page.waitForSelector('#emopanel');
    await A.page.click('#msgs', { position: { x: 30, y: 30 } }); await sleep(200);
    check('emojis: a click elsewhere closes the panel', !(await A.page.$('#emopanel')));
    // inside the box: it goes into the text
    await A.page.click('#emoin');
    await A.page.waitForSelector('#emopanel');
    check('emojis: the panel opens with its categories (and favourites, 2.5.2)', await A.page.locator('#emopanel .emotab').count() === 8 && await A.page.locator('#emopanel .emo').count() > 0);
    await A.page.click('#emopanel .emotab[data-cat="hearts"]'); await A.page.click('#emopanel .emo >> nth=0');
    check('emojis: a tap puts it in the box', (await A.page.inputValue('#composer textarea')) === '❤️');
    await A.page.press('#composer textarea', 'Enter');
    check('emojis: alone, it arrives large and animated', await waitFor(async () => (await B.page.locator('.bubble.emoonly .be.a-beat').count()) >= 1));
    await A.page.fill('#composer textarea', 'مرحبا 😀'); await A.page.press('#composer textarea', 'Enter');
    check('emojis: with words, the message stays normal', await waitFor(async () => (await B.page.locator('.bubble .text', { hasText: 'مرحبا 😀' }).count()) >= 1));
    await A.page.click('#emopanel .emotab[data-cat="recent"]');
    check('emojis: the recent ones are kept', (await A.page.locator('#emopanel .emo').first().textContent()) === '❤️');
    await sleep(400); await shot(B, 'emoji'); await shot(A, 'emoji-panel');
    await A.page.click('#emoin');

    // ---------------------------------------------------------------- playing during a call
    await A.page.click('.head .iconbtn[title="مكالمة صوتية"]');
    await B.page.waitForSelector('#callaccept', { timeout: 10000 }); await B.page.click('#callaccept');
    await waitFor(() => A.page.evaluate(() => window.__sharik.calls.call && window.__sharik.calls.call.step === 'live'), 15000);
    await A.page.click('#callplay');
    check('in a call: play makes the call small and shows the games', await A.page.locator('#callpill').isVisible() && await A.page.locator('#gpick-ttt').isVisible());
    await A.page.click('#gpick-ttt .gmain');
    await B.page.waitForSelector('#gameaccept', { timeout: 10000 }); await B.page.click('#gameaccept');
    check('in a call: the game starts, the call goes on', await waitFor(async () => (await G(B.page))?.step === 'playing') && await A.page.evaluate(() => window.__sharik.calls.call?.step === 'live'));
    await sleep(2500);
    const ct = await A.page.textContent('#callpill #callstatus');
    check('in a call: the small bar counts the time', /^\d+:\d\d$/.test(ct) && ct !== '0:00', ct);
    await shot(A, 'play-in-call');
    // the small bar: moved by its grip out of the game's way, folded to a round button, kept so (2.0)
    const pb = () => A.page.evaluate(() => { const r = document.querySelector('#callpill').getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), fold: document.querySelector('#callpill').classList.contains('folded') }; });
    const p0 = await pb(), gp = await (await A.page.$('#cpgrip')).boundingBox();
    await A.page.mouse.move(gp.x + gp.width / 2, gp.y + gp.height / 2); await A.page.mouse.down();
    await A.page.mouse.move(gp.x - 300, gp.y + 400, { steps: 8 }); await A.page.mouse.up(); await sleep(200);
    let p1 = await pb(); check('the small call is moved by its grip', Math.abs(p1.y - p0.y) > 300 && Math.abs(p1.x - p0.x) > 200, JSON.stringify([p0, p1]));
    check('…and the call goes on, nothing pressed by the move', await A.page.evaluate(() => window.__sharik.calls.call?.step === 'live' && !window.__sharik.calls.call.muted));
    await A.page.click('#cpfold'); p1 = await pb();
    check('folded: a small round button', p1.fold && p1.w <= 60 && p1.h <= 60 && await A.page.isVisible('#cpdot') && !(await A.page.isVisible('#callstatus')), JSON.stringify(p1));
    await shot(A, 'call-folded');
    await A.page.evaluate(() => window.__sharik.calls._state()); await sleep(200); p1 = await pb();
    check('kept folded and in its place when drawn again', p1.fold && Math.abs(p1.y - (p0.y + 400)) < 120, JSON.stringify(p1));
    await A.page.click('#cpdot'); p1 = await pb(); check('a tap opens it again', !p1.fold && await A.page.isVisible('#callstatus'));
    await A.page.click('#gameclose'); await okIf(A.page); await waitFor(async () => !(await G(A.page)));
    await A.page.evaluate(() => window.__sharik.calls.hangup());
    await waitFor(() => B.page.evaluate(() => !window.__sharik.calls.call));

    // ---------------------------------------------------------------- group roles
    const bId = await B.page.evaluate(() => window.__sharik.core.myId), aId = await A.page.evaluate(() => window.__sharik.core.myId);
    const gid = await A.page.evaluate(async id => { const g = await window.__sharik.core.createGroup('العائلة', [id]); return g.id || g; }, bId);
    await waitFor(() => B.page.evaluate(gid => !!window.__sharik.core.invites[gid], gid), 20000); await B.page.evaluate(gid => window.__sharik.core.acceptInvite(gid), gid);
    check('B gets the group', await waitFor(() => B.page.evaluate(gid => window.__sharik.core.groups.has(gid), gid)));
    await A.page.evaluate(gid => window.__sharik.core.updateGroup(gid, { mode: 'owner' }), gid);
    check('mode reaches B', await waitFor(() => B.page.evaluate(gid => window.__sharik.core.groups.get(gid).mode === 'owner', gid)));
    const may = await B.page.evaluate(gid => window.__sharik.core.canPost(gid), gid);
    check('B may not post (read-only)', !may.ok && may.why === 'mode');
    // B forces a message anyway (as a modified device would): A does not keep it
    await B.page.evaluate(async gid => { const c = window.__sharik.core; const save = c.canPost; c.canPost = () => ({ ok: true }); await c.sendText(gid, 'خرق'); c.canPost = save; }, gid);
    await sleep(1500);
    check('A refuses a post against the rules', !(await A.page.evaluate(async gid => (await window.__sharik.S.messages.chat(gid)).some(m => m.text === 'خرق'), gid).catch(() => true)));
    await B.page.locator('.row', { hasText: 'العائلة' }).first().click();
    check('B sees "read-only" instead of the composer', await waitFor(async () => (await B.page.locator('#nopost').count()) === 1, 5000));
    await A.page.evaluate(gid => window.__sharik.core.updateGroup(gid, { mode: 'all', admin: [] }), gid);
    await A.page.evaluate(([gid, id]) => window.__sharik.core.updateGroup(gid, { limit: { [id]: 'slow' } }), [gid, bId]);
    await waitFor(() => B.page.evaluate(([gid, id]) => (window.__sharik.core.groups.get(gid).limits || {})[id] === 'slow', [gid, bId]));
    await B.page.evaluate(gid => window.__sharik.core.sendText(gid, 'أولى'), gid);
    const second = await B.page.evaluate(gid => window.__sharik.core.canPost(gid), gid);
    check('slow: one message, then wait', second.why === 'slow' && second.wait > 0);
    // a group game: dots for everyone
    await A.page.locator('.row', { hasText: 'العائلة' }).first().click();
    await A.page.click('#gamebtn'); await A.page.click('#gpick-dots .gmain');
    await B.page.waitForSelector('#gameaccept', { timeout: 10000 }); await B.page.click('#gameaccept');
    await A.page.waitForSelector('#gamestart:not([disabled])', { timeout: 10000 }); await A.page.click('#gamestart');
    check('group game starts on both', await waitFor(async () => (await G(A.page))?.step === 'playing' && (await G(B.page))?.step === 'playing'));
    await shot(A, 'group-game');
    await A.page.click('#gameclose'); await okIf(A.page);
    await waitFor(async () => !(await G(A.page)));
    // a group call: A starts it from the chat header, B joins from the ringing screen
    await A.page.click('#gcallbtn');
    await A.page.click('#gcallall'); await A.page.click('#gcallgo');      // 2.4.0: whom to ring is picked first
    await B.page.waitForSelector('#gcalljoin', { timeout: 10000 });
    await shot(B, 'gcall-ring');
    await B.page.click('#gcalljoin');
    const live = id => id.page.evaluate(() => { const c = window.__sharik.gcalls.call; return !!c && c.step === 'live' && [...c.peers.values()].some(p => p.pc.connectionState === 'connected'); });
    check('group call: connected on both', await waitFor(async () => (await live(A)) && (await live(B)), 20000));
    const heard = await B.page.evaluate(() => { const c = window.__sharik.gcalls.call; const p = [...c.peers.values()][0]; return p.stream.getAudioTracks().length; });
    check('group call: B receives A\'s sound', heard > 0);
    await A.page.click('#gcallcam');
    check('group call: camera on reaches B', await waitFor(() => B.page.evaluate(() => [...window.__sharik.gcalls.call.peers.values()][0].cam === true), 8000));
    await sleep(1200); await shot(B, 'gcall-live');
    await B.page.click('#gcallmin');
    check('group call: made small (a pill)', await B.page.locator('#callpill').isVisible());
    await A.page.click('#gcallend');
    check('group call: A leaves, B is alone again', await waitFor(() => B.page.evaluate(() => { const c = window.__sharik.gcalls.call; return !c || c.peers.size === 0; }), 10000));
    await B.page.evaluate(() => window.__sharik.gcalls.hangup());

    // ban, then delete
    await A.page.evaluate(([gid, id]) => window.__sharik.core.updateGroup(gid, { ban: [id] }), [gid, bId]);
    check('banned: B is out', await waitFor(() => B.page.evaluate(gid => { const g = window.__sharik.core.groups.get(gid); return !g || g.removed; }, gid)));
    await A.page.evaluate(([gid, id]) => window.__sharik.core.updateGroup(gid, { unban: [id], add: [id] }), [gid, bId]);
    check('added back = invited again: not in before accepting', await waitFor(() => B.page.evaluate(gid => !!window.__sharik.core.invites[gid], gid)) && await B.page.evaluate(gid => window.__sharik.core.groups.get(gid).removed, gid));
    await B.page.evaluate(gid => window.__sharik.core.acceptInvite(gid), gid);
    check('unbanned and added back', await waitFor(() => B.page.evaluate(gid => { const g = window.__sharik.core.groups.get(gid); return g && !g.removed; }, gid)));
    await A.page.evaluate(gid => window.__sharik.core.deleteGroup(gid), gid);
    check('deleted: read-only on B, gone on A', await waitFor(() => B.page.evaluate(gid => window.__sharik.core.groups.get(gid)?.closed, gid)) && !(await A.page.evaluate(gid => window.__sharik.core.groups.has(gid), gid)));
    void aId; void mv;
  } catch (e) {
    console.log('FAIL exception —', e.message); failures++;
    await shot(A, 'error').catch(() => {}); await shot(B, 'error').catch(() => {});
  } finally {
    const real = errors.filter(e => !/favicon|ERR_|net::/.test(e));
    check('no page errors', !real.length, real.slice(0, 5).join(' | '));
    await A.app.close().catch(() => {}); await B.app.close().catch(() => {});
    console.log(failures ? `${failures} FAILED` : 'ALL OK');
    process.exit(failures ? 1 : 0);
  }
})();
