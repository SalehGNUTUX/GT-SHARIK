// Tests for the two-player games: invitation, the six boards played through the screen, rounds and score,
// a move the rules refuse (sent by hand, as a cheating device would), leaving, the chat entries, and
// tapping a call or game in the chat (call back / play again, after a confirmation).
// node test/games.js <desktop dir> <output dir>
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const DESK = process.argv[2], OUT = process.argv[3];
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
const check = (label, ok, extra = '') => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${extra ? ' — ' + extra : ''}`); if (!ok) failures++; };
const errors = [];

async function launch(name, home) {
  fs.mkdirSync(home, { recursive: true });
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DOWNLOAD_DIR: path.join(home, 'Downloads'), SHARIK_PROFILE: name, SHARIK_DEBUG: '1', SHARIK_FAKE_MEDIA: '1', SHARIK_TEST_NET: '1' } });
  const page = await app.firstWindow();
  page.on('pageerror', e => { errors.push(name + ': ' + e.message); console.log(`[${name} pageerror]`, e.message); });
  page.on('console', m => { if (m.type() === 'error') { errors.push(name + ': ' + m.text()); console.log(`[${name} console]`, m.text()); } });
  page.on('dialog', d => d.accept());                  // confirm() for resign / leave
  await page.waitForLoadState('domcontentloaded');
  return { app, page, name, home };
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
const G = p => p.evaluate(() => { const s = window.__sharik.games.s; return s ? { step: s.step, g: s.g, round: s.round, score: s.score, me: window.__sharik.games.mySeat(s), st: s.st, wantMe: s.wantMe } : null; });
const sq = n => (8 - +n[1]) * 8 + 'abcdefgh'.indexOf(n[0]);

(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-games-'));
  const A = await launch('a', path.join(base, 'a')), B = await launch('b', path.join(base, 'b'));
  const both = [A, B];
  try {
    await onboard(A, 'صالح'); await onboard(B, 'الحاسوب');
    await pair(A, B, 'الحاسوب');
    await A.page.locator('.row', { hasText: 'الحاسوب' }).first().click(); await A.page.waitForSelector('#gamebtn');
    await B.page.locator('.row', { hasText: 'صالح' }).first().click(); await B.page.waitForSelector('#gamebtn');

    async function start(g, opt) {
      await A.page.click('#gamebtn');
      await A.page.waitForSelector('#gpick-' + g);
      if (opt) await A.page.locator('#gpick-' + g + ' .gopt', { hasText: opt }).click();
      await A.page.click('#gpick-' + g + ' .gmain');
      await B.page.waitForSelector('#gameaccept', { timeout: 10000 });
      await B.page.click('#gameaccept');
      return waitFor(async () => (await G(A.page))?.step === 'playing' && (await G(B.page))?.step === 'playing');
    }
    // the app's own confirmation box (never the browser's): yes
    const yes = async d => { await d.page.waitForSelector('#cfmok', { timeout: 3000 }); await d.page.click('#cfmok'); };
    async function leave() {
      await A.page.click('#gameclose');
      if ((await G(A.page))?.step === 'playing') await yes(A);
      await waitFor(async () => !(await G(A.page)) && !(await G(B.page)));
      await sleep(300);
    }
    const turnPage = async () => ((await G(A.page)).st.turn === (await G(A.page)).me ? A : B);

    // 1. tic-tac-toe: invitation, a game played by tapping, the same result on both screens, another round
    console.log('\n1. tic-tac-toe');
    await A.page.click('#gamebtn');
    await A.page.waitForSelector('.gtiles');
    check('eleven games to pick from', (await A.page.$$('.gtile')).length === 11);
    await A.page.screenshot({ path: path.join(OUT, 'g-pick.png') });
    await A.page.click('#gpick-ttt .gmain');
    await A.page.waitForSelector('#gamecancel');
    await B.page.waitForSelector('#gameaccept', { timeout: 10000 });
    check('B is invited, with accept and decline', !!(await B.page.$('#gamedecline')));
    await B.page.screenshot({ path: path.join(OUT, 'g-invite.png') });
    await B.page.click('#gameaccept');
    check('both are playing', await waitFor(async () => (await G(A.page))?.step === 'playing' && (await G(B.page))?.step === 'playing'));
    check('the one who invited begins', (await G(A.page)).st.turn === 0);
    check('B cannot play out of turn', await B.page.$$eval('#gameboard .cell', bs => bs.every(b => b.disabled)));
    for (const [d, i] of [[A, 0], [B, 3], [A, 1], [B, 4], [A, 2]]) {
      await d.page.click(`#gameboard .cell[data-i="${i}"]`);
      await waitFor(async () => (await G(A.page)).st.n === (await G(B.page)).st.n);
    }
    const a1 = await G(A.page), b1 = await G(B.page);
    check('A wins the row, on both screens', a1.st.over && a1.st.winner === 0 && b1.st.winner === 0 && JSON.stringify(a1.st.b) === JSON.stringify(b1.st.b));
    check('the score: 1–0 on both', a1.score.join() === '1,0' && b1.score.join() === '1,0');
    check('A is told it won, B that A won', (await A.page.textContent('#gamestatus')).includes('فزت') && (await B.page.textContent('#gamestatus')).includes('صالح'));
    await A.page.screenshot({ path: path.join(OUT, 'g-ttt.png') });
    await A.page.click('#cardagain');
    check('one side asking is not enough', (await G(A.page)).st.over && (await G(A.page)).wantMe);
    await B.page.click('#cardagain');
    check('round 2 starts when both ask', await waitFor(async () => (await G(A.page)).round === 2 && (await G(B.page)).round === 2 && !(await G(B.page)).st.over));
    check('the winner begins the next round', (await G(B.page)).st.turn === 0);

    // a device that cheats: a move the rules refuse, sent by hand, ends the game and is never applied
    console.log('\n2. a move the rules refuse');
    await A.page.click('#gameboard .cell[data-i="4"]');
    await waitFor(async () => (await G(B.page)).st.n === 1);
    await A.page.evaluate(() => { const g = window.__sharik.games; window.__sharik.core.sendTo(g.s.peer, { t: 'game-mv', gid: g.s.gid, r: g.s.round, n: 1, mv: { i: 4 } }); });
    check('B ends the game rather than accept it', await waitFor(async () => !(await G(B.page)) && !(await G(A.page))));
    check('and says why', await B.page.locator('.toast', { hasText: 'غير صحيحة' }).count() > 0);
    await sleep(400);
    check('the game is in the chat with its score', await A.page.locator('.gamerow', { hasText: 'دائرة وعلامة' }).count() > 0 && (await A.page.locator('.gamerow').last().textContent()).includes('1 – 0'));

    // an invitation to a game that does not exist (an inherited name) is ignored, without an error
    await A.page.evaluate(() => { const c = window.__sharik.core, id = [...c.contacts.keys()][0];
      for (const g of ['constructor', '__proto__', 'toString', 'nope']) c.sendTo(id, { t: 'game-inv', gid: 'ab'.repeat(12), g, h: 'cd'.repeat(32) }); });
    await sleep(800);
    check('an invitation to an unknown game is ignored', !(await G(B.page)) && !(await B.page.$('#gameaccept')));

    // 3. four in a row
    console.log('\n3. four in a row');
    check('started', await start('c4'));
    for (const [d, c] of [[A, 3], [B, 0], [A, 3], [B, 0], [A, 3], [B, 1], [A, 3]]) { await d.page.click(`#gameboard .cell[data-c="${c}"]`); await waitFor(async () => (await G(A.page)).st.n === (await G(B.page)).st.n); }
    const c4 = await G(B.page);
    check('four in a column wins, the disc falls to the bottom', c4.st.over && c4.st.winner === 0 && c4.st.b[5 * 7 + 3] === 0 && c4.st.line.length === 4);
    await B.page.screenshot({ path: path.join(OUT, 'g-c4.png') });
    await leave();

    // 4. dots and boxes 3×3: a box closed by tapping lines, then played to the end
    console.log('\n4. dots and boxes');
    check('started at 3×3', await start('dots', '3×3') && (await G(A.page)).st.N === 3);
    for (const [d, k, r, c] of [[A, 'h', 0, 0], [B, 'v', 0, 0], [A, 'v', 0, 1], [B, 'h', 1, 0]]) { await d.page.click(`#gameboard .hit[data-k="${k}"][data-r="${r}"][data-c="${c}"]`); await waitFor(async () => (await G(A.page)).st.n === (await G(B.page)).st.n); }
    const d1 = await G(A.page);
    check('B closed the box and plays again', d1.st.own[0] === 1 && d1.st.pts[1] === 1 && d1.st.turn === 1);
    await A.page.screenshot({ path: path.join(OUT, 'g-dots.png') });
    for (let k = 0; k < 40 && !(await G(A.page)).st.over; k++) {
      const p = await turnPage();
      const hit = p.page.locator('#gameboard .hit').first(); await hit.click();
      await waitFor(async () => (await G(A.page)).st.n === (await G(B.page)).st.n);
    }
    const d2 = await G(A.page), d2b = await G(B.page);
    check('played to the end; all 9 boxes counted the same on both', d2.st.over && d2.st.pts[0] + d2.st.pts[1] === 9 && JSON.stringify(d2.st.own) === JSON.stringify(d2b.st.own));
    await leave();

    // 5. checkers: moves by tapping, the board turned for B, then resigning
    console.log('\n5. checkers');
    check('started', await start('dama'));
    const firstSq = await B.page.$eval('#gameboard .sq', b => +b.dataset.i);
    check('B sees its own pieces at the bottom (board turned)', firstSq === 63);
    await A.page.click(`#gameboard .sq[data-i="${sq('c3')}"]`);
    check('tapping a piece shows where it can go', (await A.page.$$('#gameboard .sq.tg')).length === 2);
    await A.page.click(`#gameboard .sq[data-i="${sq('d4')}"]`);
    await waitFor(async () => (await G(B.page)).st.n === 1);
    await B.page.click(`#gameboard .sq[data-i="${sq('f6')}"]`); await B.page.click(`#gameboard .sq[data-i="${sq('e5')}"]`);
    await waitFor(async () => (await G(A.page)).st.n === 2);
    await A.page.click(`#gameboard .sq[data-i="${sq('d4')}"]`); await A.page.click(`#gameboard .sq[data-i="${sq('f6')}"]`);
    await waitFor(async () => (await G(B.page)).st.n === 3);
    const dm = await G(B.page);
    check('a jump captures the piece in between', !dm.st.b[sq('e5')] && dm.st.b[sq('f6')] && dm.st.b[sq('f6')].p === 0);
    await B.page.screenshot({ path: path.join(OUT, 'g-dama.png') });
    await B.page.click('#gameresign');
    check('resigning asks first, in the app\'s own box', !!(await B.page.waitForSelector('#cfmok', { timeout: 3000 }).catch(() => null)) && !(await G(B.page)).st.over);
    await B.page.click('#cfmok');
    check('B resigns: A wins the round', await waitFor(async () => (await G(A.page)).st.over && (await G(A.page)).score.join() === '1,0' && (await G(B.page)).score.join() === '1,0'));
    await leave();

    // 6. chess: the fool's mate, played by tapping; A (white) loses
    console.log('\n6. chess');
    check('started', await start('chess'));
    check('A has white and begins', (await G(A.page)).st.white === 0 && (await G(A.page)).st.turn === 0);
    for (const [d, f, t] of [[A, 'f2', 'f3'], [B, 'e7', 'e5'], [A, 'g2', 'g4'], [B, 'd8', 'h4']]) {
      await d.page.click(`#gameboard .sq[data-i="${sq(f)}"]`); await d.page.click(`#gameboard .sq[data-i="${sq(t)}"]`);
      await waitFor(async () => (await G(A.page)).st.n === (await G(B.page)).st.n);
    }
    const ch = await G(A.page);
    check('checkmate: B wins', ch.st.over && ch.st.why === 'mate' && ch.st.winner === 1, JSON.stringify([ch.st.n, ch.st.why]));
    check('the white king is shown in check', !!(await A.page.$('#gameboard .sq.chk')));
    check('B sees the board from black\'s side', await B.page.$eval('#gameboard .sq', b => +b.dataset.i) === 63);
    await A.page.screenshot({ path: path.join(OUT, 'g-chess.png') });
    await A.page.click('#cardagain'); await B.page.click('#cardagain');
    await waitFor(async () => (await G(A.page)).round === 2);
    check('round 2: the winner (B) has white', (await G(B.page)).st.white === 1 && (await G(B.page)).st.turn === 1);
    // promotion: a quick line where white (B) promotes, choosing a knight
    const line = [['h2', 'h4'], ['g7', 'g5'], ['h4', 'g5'], ['f8', 'g7'], ['g5', 'g6'], ['e7', 'e6'], ['g6', 'h7'], ['e8', 'e7']];
    for (let k = 0; k < line.length; k++) {
      const d = k % 2 === 0 ? B : A, [f, t] = line[k];
      await d.page.click(`#gameboard .sq[data-i="${sq(f)}"]`); await d.page.click(`#gameboard .sq[data-i="${sq(t)}"]`);
      await waitFor(async () => (await G(A.page)).st.n === k + 1 && (await G(B.page)).st.n === k + 1);
    }
    await B.page.click(`#gameboard .sq[data-i="${sq('h7')}"]`); await B.page.click(`#gameboard .sq[data-i="${sq('g8')}"]`);
    check('reaching the last row asks which piece', !!(await B.page.waitForSelector('.promo', { timeout: 3000 }).catch(() => null)));
    await B.page.screenshot({ path: path.join(OUT, 'g-promo.png') });
    await B.page.click('.promo button[aria-label="حصان"]');
    check('the pawn becomes a knight on both', await waitFor(async () => (await G(A.page)).st.b[sq('g8')]?.t === 'n' && (await G(B.page)).st.b[sq('g8')]?.t === 'n'));
    await leave();

    // 7. odd one out: the same pictures on both screens, a hit scores, time running out passes the turn
    // 7. odd one out: no longer offered (1.3 replaced it with matching cards, tested in v13.js); still played if a 1.2 device invites
    console.log('\n8. the small window');
    check('started', await start('ttt'));
    await A.page.click('#gamemin');
    check('minimized: a small button shows the game and whose turn', !!(await A.page.$('#gamepill')) && (await A.page.textContent('#gamepill')).includes('دورك'));
    await A.page.screenshot({ path: path.join(OUT, 'g-pill.png') });
    await A.page.click('#gamepill');
    check('tapping it brings the game back', !!(await A.page.$('#gameboard')));
    // a computer, the game filling the window: the chat beside it (2.0)
    if (await A.page.evaluate(() => !!document.querySelector('.gamewin.free'))) await A.page.click('#gamesize');
    const lay = () => A.page.evaluate(() => { const g = document.querySelector('.gamewin'), p = document.querySelector('#gchatpane'); const a = g.getBoundingClientRect(), b = p && p.getBoundingClientRect();
      return { full: g.classList.contains('full'), pane: !!p, apart: !!b && (b.right <= a.left + 1 || b.left >= a.right - 1), w: innerWidth, gw: Math.round(a.width) }; });
    let L = await lay(); check('filling the window on a computer: the chat beside the game, not under it', L.full && L.pane && L.apart, JSON.stringify(L));
    await B.page.evaluate(id => window.__sharik.core.sendText(id, 'نص أثناء اللعب'), await A.page.evaluate(() => window.__sharik.core.myId));
    check('a message that comes in shows there while playing', await waitFor(async () => /نص أثناء اللعب/.test(await A.page.textContent('#gchatpane').catch(() => ''))));
    await A.page.fill('#gcinput', 'ردّ من اللعبة'); await A.page.keyboard.press('Enter');
    check('and an answer goes from there', await waitFor(async () => /ردّ من اللعبة/.test(await B.page.textContent('#msgs').catch(() => ''))));
    await A.page.screenshot({ path: path.join(OUT, 'g-deskchat.png') });
    await A.page.click('#gchatbtn'); L = await lay(); check('hidden: the game takes the whole window again', !L.pane && L.gw >= L.w - 2, JSON.stringify(L));
    await A.page.click('#gchatbtn'); L = await lay(); check('and shown again', L.pane);
    await A.page.click('#gamesize'); L = await lay(); check('a window of its own: the chat of the app is beside it already', !L.pane);
    await A.page.keyboard.press('Escape');
    check('Escape makes it small again', !!(await A.page.$('#gamepill')));
    await A.page.click('#gamepill');
    await A.page.click('#gameclose');
    check('leaving asks first; cancelling keeps the game', !!(await A.page.waitForSelector('#cfmno', { timeout: 3000 }).catch(() => null)));
    await A.page.click('#cfmno');
    check('still playing after cancel', (await G(A.page))?.step === 'playing');
    await leave();
    check('leaving: B is told', await B.page.locator('.toast', { hasText: 'خرج' }).count() > 0);

    // 9. declining
    console.log('\n9. declining');
    await A.page.click('#gamebtn'); await A.page.click('#gpick-c4 .gmain');
    await B.page.waitForSelector('#gamedecline', { timeout: 10000 }); await B.page.click('#gamedecline');
    check('A is told B declined', await waitFor(async () => (await A.page.locator('.toast', { hasText: 'اعتذر' }).count()) > 0));

    // 10. the chat: tapping a game offers to play it again, tapping a call offers to call back
    console.log('\n10. tapping entries in the chat');
    await sleep(500);
    await A.page.locator('.bubble.tap', { has: A.page.locator('.gamerow', { hasText: 'الشطرنج' }) }).last().click();
    check('a game: a confirmation first', !!(await A.page.waitForSelector('#askok', { timeout: 3000 }).catch(() => null)) && !(await G(A.page)));
    await A.page.click('#askok');
    check('then the same game is offered', await waitFor(async () => (await G(B.page))?.step === 'invited') && (await G(B.page)).g === 'chess');
    await B.page.click('#gamedecline'); await sleep(500);
    await A.page.click('.head .iconbtn[title="مكالمة صوتية"]');
    await B.page.waitForSelector('#callaccept', { timeout: 10000 }); await B.page.click('#callaccept');
    await waitFor(() => A.page.evaluate(() => window.__sharik.calls.call && window.__sharik.calls.call.step === 'live'));
    await A.page.click('#callend');
    await waitFor(() => A.page.evaluate(() => !window.__sharik.calls.call));
    await sleep(600);
    await A.page.locator('.bubble.tap', { has: A.page.locator('.callrow:not(.gamerow)') }).last().click();
    check('a call: a confirmation first', !!(await A.page.waitForSelector('#askok', { timeout: 3000 }).catch(() => null)) && !(await A.page.evaluate(() => window.__sharik.calls.call)));
    await A.page.screenshot({ path: path.join(OUT, 'g-callback.png') });
    await A.page.click('#askok');
    check('then the call goes out, as a voice call', await waitFor(() => B.page.evaluate(() => { const c = window.__sharik.calls.call; return !!c && c.dir === 'in' && !c.video; })));
    await B.page.click('#calldecline');
    await sleep(500);

    // 10b. the new games between two devices: five in a row, and nine men's morris (a mill removes a piece)
    console.log('\n10b. five in a row and nine men\'s morris, two devices');
    check('five in a row started (13×13)', await start('gmk', '13×13') && (await G(B.page)).st.N === 13);
    for (let k = 0; k < 5; k++) {
      await A.page.click(`#gameboard .gx[data-r="6"][data-c="${k + 2}"]`); await waitFor(async () => (await G(B.page)).st.n === 2 * k + 1);
      if (k < 4) { await B.page.click(`#gameboard .gx[data-r="0"][data-c="${k}"]`); await waitFor(async () => (await G(A.page)).st.n === 2 * k + 2); }
    }
    const gk = await G(B.page);
    check('five in a line wins, on both screens', gk.st.over && gk.st.winner === 0 && gk.st.line.length === 5 && (await G(A.page)).st.winner === 0);
    await A.page.screenshot({ path: path.join(OUT, 'g-gmk.png') });
    await leave();
    check('morris started', await start('mor'));
    const tapMor = async (d, i) => { await d.page.click(`#gameboard .mhit[data-i="${i}"]`); };
    for (const [d, i] of [[A, 0], [B, 8], [A, 1], [B, 9]]) { await tapMor(d, i); await waitFor(async () => (await G(A.page)).st.n === (await G(B.page)).st.n && (await G(A.page)).st.turn !== (d === A ? 0 : 1)); }
    await tapMor(A, 2);
    check('closing a mill asks which piece to remove (nothing sent yet)', (await A.page.$$('#gameboard .mhit.take')).length === 2 && (await G(B.page)).st.n === 4);
    check('the status says so', (await A.page.textContent('#gamestatus')).includes('طاحونة'));
    await A.page.screenshot({ path: path.join(OUT, 'g-mor-take.png') });
    await tapMor(A, 9);
    check('the piece is removed on both screens', await waitFor(async () => (await G(B.page)).st.b[9] === -1 && (await G(A.page)).st.b[9] === -1 && (await G(B.page)).st.hand.join() === '6,7'));
    // a cheating device sends a mill without removing: refused, the game ends
    await tapMor(B, 9); await waitFor(async () => (await G(A.page)).st.n === 6);
    await B.page.evaluate(() => { const g = window.__sharik.games; window.__sharik.core.sendTo(g.s.peer, { t: 'game-mv', gid: g.s.gid, r: g.s.round, n: 6, mv: { t: 7, x: 99 } }); });
    check('a morris move the rules refuse ends the game', await waitFor(async () => !(await G(A.page)) && !(await G(B.page))));
    await sleep(500);

    // 10c. playing the computer: the level in sight and changeable, the info button, the new games to the end
    console.log('\n10c. alone against the computer');
    await A.page.click('#playalone');
    await A.page.waitForSelector('#ailevel');
    await A.page.locator('#ailevel button', { hasText: 'سهل' }).click();
    // the "i" button: the idea, the rules and the levels, in the app's sheet; closing it leaves the list as it was
    await A.page.click('#ginfo-chess');
    const info = await A.page.waitForSelector('#ginfo', { timeout: 3000 }).catch(() => null);
    const infoText = info ? await A.page.textContent('#ginfo') : '';
    check('the info sheet opens from a tile', !!info && infoText.includes('الشطرنج') && infoText.includes('التبييت') && infoText.includes('محترف'));
    await A.page.screenshot({ path: path.join(OUT, 'g-info.png') });
    await A.page.keyboard.press('Escape');
    check('Escape closes it, the game list stays', !(await A.page.$('#ginfo')) && !!(await A.page.$('#gpick-chess')));
    for (const g of ['ttt', 'c4', 'gmk', 'dots', 'mem', 'rev', 'man', 'mor', 'dama', 'chess']) {
      await A.page.click('#ginfo-' + g);
      const ok = await A.page.waitForSelector('#ginfo li', { timeout: 2000 }).then(() => true, () => false);
      check('info for ' + g, ok && (await A.page.$$('#ginfo .glv li')).length === 4);
      await A.page.click('#ginfoclose');
    }
    await A.page.click('#gpick-gmk .gmain');
    check('a local game against the computer started', await waitFor(async () => (await G(A.page))?.step === 'playing'));
    check('its level is shown in the game\'s header', (await A.page.textContent('#gamelevel')).includes('سهل'));
    check('no stray "null" in the game window', !(await A.page.textContent('#game')).includes('null'));
    await A.page.click('#gameinfo');
    check('the info button inside the game', !!(await A.page.waitForSelector('#ginfo', { timeout: 2000 }).catch(() => null)));
    await A.page.click('#ginfoclose');
    await A.page.click('#gamelevel');
    await A.page.locator('#levelpick button', { hasText: 'صعب' }).click();
    check('the level can be changed in the game', await waitFor(() => A.page.evaluate(() => window.__sharik.games.s.ai === 'hard')) && (await A.page.textContent('#gamelevel')).includes('صعب'));
    // played to the end through the screen: this side taps any free point, the computer answers
    for (let k = 0; k < 120 && !(await G(A.page)).st.over; k++) {
      if (!(await waitFor(() => A.page.evaluate(() => { const g = window.__sharik.games; return g.s.st.over || g.myTurn(); }), 15000))) break;
      if ((await G(A.page)).st.over) break;
      const free = A.page.locator('#gameboard .gx:not([disabled])');
      await free.nth(Math.floor(Math.random() * await free.count())).click();
      await sleep(100);
    }
    const lg = await G(A.page);
    check('five in a row against the computer, to the end', lg.st.over, JSON.stringify([lg.st.n, lg.st.winner]));
    await A.page.screenshot({ path: path.join(OUT, 'g-gmk-ai.png') });
    await A.page.click('#gameclose'); await yes(A); await waitFor(async () => !(await G(A.page))); await sleep(300);
    // nine men's morris against the computer (pro), this side's moves through the rules (games.play), to the end
    await A.page.click('#playalone'); await A.page.waitForSelector('#ailevel');
    await A.page.locator('#ailevel button', { hasText: 'متوسط' }).click();
    await A.page.click('#gpick-mor .gmain');
    await waitFor(async () => (await G(A.page))?.step === 'playing');
    await A.page.screenshot({ path: path.join(OUT, 'g-mor-ai.png') });
    const morEnd = await A.page.evaluate(async () => {
      const { GAMES } = await import('./js/game-rules.js'), g = window.__sharik.games;
      const t0 = Date.now();
      while (g.s && !g.s.st.over && Date.now() - t0 < 240000) {
        if (g.myTurn()) { const ms = GAMES.mor.moves(g.s.st); const take = ms.filter(m => m.x !== undefined); const pool = take.length ? take : ms; g.play(pool[Math.floor(Math.random() * pool.length)]); }
        await new Promise(r => setTimeout(r, 60));
      }
      return g.s ? { over: g.s.st.over, why: g.s.st.why, n: g.s.st.n } : null;
    });
    check('nine men\'s morris against the computer, to the end', !!morEnd && morEnd.over, JSON.stringify(morEnd));
    await A.page.screenshot({ path: path.join(OUT, 'g-mor-end.png') });
    await A.page.click('#gameclose'); await yes(A); await waitFor(async () => !(await G(A.page))); await sleep(300);

    // 10d. matching cards: the computer knows only what it saw turned, this round
    console.log('\n10d. matching cards: no cheating');
    const memCheck = await A.page.evaluate(async () => {
      const { GAMES } = await import('./js/game-rules.js'), { memMove, memSee, memMind } = await import('./js/game-ai.js');
      // an empty memory: a whole turn (two cards) finds a pair only by luck, about 1 in 15 with 16 cards
      let pairs = 0; const N = 3000;
      for (let k = 0; k < N; k++) {
        let st = GAMES.mem.init({ size: 8 }, 1, 'm' + k), mind = memMind();
        st = GAMES.mem.move(st, 1, memMove(st, mind, 'pro')); memSee(mind, st, 'pro');
        const mv = memMove(st, new Map([...mind].filter(([i]) => st.open.includes(i))), 'pro');
        if (st.cards[mv.i] === st.cards[st.open[0]]) pairs++;
      }
      // a full memory (pro) of every card seen: it does take the pair it knows
      let st = GAMES.mem.init({ size: 8 }, 1, 'x'), mind = memMind();
      const a = st.cards.indexOf(st.cards[0], 1);
      mind.set(0, st.cards[0]); mind.set(a, st.cards[a]);
      const first = memMove(st, mind, 'pro');
      return { rate: pairs / N, knownPair: first.i === 0 || first.i === a };
    });
    check('with nothing remembered, pairs only by chance', memCheck.rate < 0.12, memCheck.rate.toFixed(3));
    check('a remembered pair is taken (pro)', memCheck.knownPair);
    await A.page.click('#playalone'); await A.page.waitForSelector('#ailevel');
    await A.page.locator('#ailevel button', { hasText: 'محترف' }).click();
    await A.page.click('#gpick-mem .gmain');
    await waitFor(async () => (await G(A.page))?.step === 'playing');
    // play some turns; the computer's memory only ever holds cards turned this round
    const memRun = await A.page.evaluate(async () => {
      const g = window.__sharik.games, s = g.s; let bad = 0, t0 = Date.now();
      while (Date.now() - t0 < 25000 && !s.st.over) {
        if (g.myTurn()) { const st = s.st; const h = st.cards.map((_, i) => i).filter(i => st.found[i] === -1 && !st.open.includes(i)); g.play({ i: h[Math.floor(Math.random() * h.length)] }); }
        for (const [i, pic] of s.aiMem) if (!s.st.seen[i] || s.st.cards[i] !== pic) bad++;
        await new Promise(r => setTimeout(r, 120));
      }
      g.resign(); await new Promise(r => setTimeout(r, 200));
      g.again();
      const fresh = s.aiMem.size === 0 && s.st.seen.every(x => !x);
      return { bad, fresh, round: s.round };
    });
    check('the computer remembers only cards turned this round', memRun.bad === 0, JSON.stringify(memRun));
    check('a new round: its memory is empty again', memRun.fresh && memRun.round === 2);
    check('no stray "null" under the cards', !(await A.page.textContent('#game')).includes('null'));
    await A.page.screenshot({ path: path.join(OUT, 'g-mem-ai.png') });
    await A.page.click('#gameclose'); await yes(A); await waitFor(async () => !(await G(A.page))); await sleep(300);

    // 11. phone width: the boards fit
    console.log('\n11. phone width');
    for (const d of both) await d.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(380, 760));
    await sleep(500);
    const OPT = { dots: '5×5', mem: '6×6', rev: '10×10', c4: '9×8', ttt: '5×5', dama: '10×10', gmk: '15×15' };
    for (const g of ['chess', 'dots', 'mem', 'rev', 'man', 'c4', 'ttt', 'dama', 'mor', 'gmk']) {
      check(g + ' started', await start(g, OPT[g] || null));
      await sleep(600);
      const fits = await B.page.evaluate(() => { const w = document.querySelector('.gamewin'), b = document.querySelector('#gameboard').getBoundingClientRect(); return b.right <= innerWidth + 1 && b.left >= -1 && w.scrollWidth <= w.clientWidth + 1; });
      check(g + ': no part outside the phone screen', fits);
      if (g === 'mem') { const ma = await G(A.page), mb = await G(B.page); check('mem: both devices lay out the same themed cards', ma.st.theme >= 0 && JSON.stringify(ma.st.cards) === JSON.stringify(mb.st.cards) && ma.st.back === mb.st.back); }
      await B.page.screenshot({ path: path.join(OUT, `g-phone-${g}.png`) });
      await leave();
    }
    // on the phone, alone: the level is in the header and the info sheet fits (Escape: from the chat back to the list)
    await A.page.evaluate(() => window.__sharikBack()); await A.page.waitForSelector('#playalone', { state: 'visible' });
    await A.page.click('#playalone'); await A.page.waitForSelector('#ailevel');
    check('phone: the level choice is in sight when choosing a game', await A.page.locator('#ailevel').isVisible());
    await A.page.click('#gpick-chess .gmain');
    await waitFor(async () => (await G(A.page))?.step === 'playing');
    check('phone: the level chip is in the header', await A.page.locator('#gamelevel').isVisible() && await A.page.locator('#gameinfo').isVisible());
    await A.page.click('#gameinfo'); await A.page.waitForSelector('#ginfo');
    check('phone: the info sheet fits the width', await A.page.evaluate(() => { const r = document.querySelector('#ginfo .sheet').getBoundingClientRect(); return r.left >= -1 && r.right <= innerWidth + 1; }));
    await A.page.screenshot({ path: path.join(OUT, 'g-phone-info.png') });
    await A.page.click('#ginfoclose');
    await A.page.screenshot({ path: path.join(OUT, 'g-phone-level.png') });
    await A.page.click('#gameclose'); await yes(A); await sleep(300);
    await A.page.locator('.row', { hasText: 'الحاسوب' }).first().click(); await A.page.waitForSelector('#gamebtn');
    await A.page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    check('light theme', await start('dama'));
    await sleep(500);
    await A.page.screenshot({ path: path.join(OUT, 'g-light-dama.png') });
    await leave();

    check('no errors on either page', errors.length === 0, errors.slice(0, 3).join(' | '));
    console.log(failures ? `\n${failures} FAILED` : '\nALL OK');
  } catch (e) { console.log('ERROR', e.stack); failures++; }
  finally {
    for (const d of [A, B]) await d.app.evaluate(({ app }) => app.exit(0)).catch(() => {});
    await new Promise(r => setTimeout(r, 800));                 // the apps' last writes, after they are gone
    try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (e) { console.log('(temp folder left: ' + e.code + ')'); }
    process.exit(failures ? 1 : 0);
  }
})();
