// Billiards: against the computer through the screen, then between two devices (both must see every shot
// end the same way), the info sheet, the beta tag, and a phone-size window.
// node test/pool.js <desktop dir> <output dir>
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const DESK = process.argv[2], OUT = process.argv[3];
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (what, ok, extra = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + what + (extra ? ' — ' + extra : '')); if (!ok) fails++; };

async function launch(name, home) {
  fs.mkdirSync(home, { recursive: true });
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DOWNLOAD_DIR: path.join(home, 'Downloads'), SHARIK_PROFILE: name, SHARIK_DEBUG: '1', SHARIK_TEST_NET: '1' } });
  const page = await app.firstWindow();
  page.on('pageerror', e => { console.log(`[${name} pageerror]`, e.message); fails++; });
  page.on('dialog', d => { check('no browser pop-up', false, d.message()); d.dismiss(); });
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
const waitFor = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(200); } return false; };
const G = p => p.evaluate(() => { const g = window.__sharik.games, s = g.s; return s ? { step: s.step, g: s.g, st: s.st, mine: g.myTurn() } : null; });
// a shot through the controls: pull the power bar to a point and let go
async function shoot(p, frac = 0.55) {
  const b = await (await p.$('#poolpower')).boundingBox();
  const rtl = await p.evaluate(() => getComputedStyle(document.querySelector('#poolpower')).direction === 'rtl');
  const x = b.x + b.width * (rtl ? 1 - frac : frac), y = b.y + b.height / 2;
  await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.up();
}

(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-pool-'));
  const A = await launch('a', path.join(base, 'a')), B = await launch('b', path.join(base, 'b'));
  try {
    await onboard(A, 'TestA-pool'); await onboard(B, 'TestB-pool');

    // ---- against the computer
    await A.page.click('#playalone'); await A.page.waitForSelector('#ailevel');
    await A.page.locator('#ailevel button', { hasText: 'محترف' }).click();
    check('a billiards tile, no longer marked beta', !(await A.page.textContent('#gpick-pool')).includes('تجريبية'));
    check('the tile keeps its choices folded, like the other tiles', await A.page.isHidden('#gmore-pool') && (await A.page.getAttribute('#gfold-pool', 'aria-expanded')) === 'false');
    await A.page.click('#gfold-pool');
    check('the arrow opens them', await A.page.isVisible('#gmore-pool .glook') && (await A.page.getAttribute('#gfold-pool', 'aria-expanded')) === 'true');
    check('the tile offers cloth, frame, the cue, the shot clock, the ball paths and the last black (any pocket by default)', (await A.page.$$('#gpick-pool .glook')).length === 6 && /تفوز في أي جيب/.test(await A.page.textContent('#gpick-pool .glook:last-child .gopt.on')) && (await A.page.$$('#gpick-pool .glook .sw')).length === 20);
    await A.page.click('#gpick-pool .glook .sw[title="سوداء ذهبية"]');
    await A.page.locator('#gpick-pool .gseg:not(.glook) .gopt').nth(1).click();   // the English balls, to see the choice kept
    await A.page.click('#gpick-pool .glook .sw[title="أخضر عشبي"]'); await A.page.click('#gpick-pool .glook .sw[title="بلوط فاتح"]');
    await A.page.locator('#gpick-pool .glook .gopt', { hasText: '60 ث' }).click();
    await A.page.locator('#gpick-pool .glook .gopt', { hasText: 'مخفية' }).click();
    await A.page.click('#gfold-pool');
    check('and closes them again', await A.page.isHidden('#gmore-pool'));
    await A.page.click('#ginfo-pool');
    await A.page.waitForSelector('#ginfo li');
    check('its info sheet: the rules and four levels', (await A.page.textContent('#ginfo')).includes('السوداء') && (await A.page.$$('#ginfo .glv li')).length === 4);
    await A.page.click('#ginfoclose');
    await A.page.click('#gpick-pool .gmain');
    check('the game started', await waitFor(async () => (await G(A.page))?.step === 'playing'));
    await A.page.evaluate(() => { window.__aiAims = []; window.__sharik.games.on('aim', o => window.__aiAims.push(o.p)); });
    check('the chosen look, two shots and the clock are in the game', await A.page.evaluate(() => { const o = window.__sharik.games.s.st; return o.felt === 'grass' && o.frame === 'oak' && o.two === 1 && o.clock === 60 && o.guide === 'off' && o.cue === 'gold' && o.style === 'uk'; }));
    check('the clock counts down on my card', await waitFor(() => A.page.locator('.pchip.turn .pclock').count().then(n => n > 0), 4000));
    await A.page.waitForSelector('.poolcv'); await sleep(600);
    await A.page.screenshot({ path: path.join(OUT, 'pool-start.png') });
    // the mouse: moving aims; a click fixes the cue (it no longer follows on the way to the power bar); a click frees it
    {
      const cv = await (await A.page.$('.poolcv')).boundingBox(), pic = () => A.page.evaluate(() => document.querySelector('.poolcv').toDataURL());
      await A.page.mouse.move(cv.x + cv.width * 0.7, cv.y + cv.height * 0.3); await sleep(200);
      await A.page.mouse.click(cv.x + cv.width * 0.7, cv.y + cv.height * 0.3); await sleep(200);
      check('a click fixes the cue (said under the table)', (await A.page.textContent('#poolnote')).includes('مثبّتة'));
      const before = await pic();
      await A.page.mouse.move(cv.x + cv.width * 0.3, cv.y + cv.height * 0.8, { steps: 5 }); await sleep(200);
      check('moving the mouse then leaves the cue where it is', (await pic()) === before);
      await A.page.mouse.click(cv.x + cv.width * 0.3, cv.y + cv.height * 0.8); await sleep(200);
      check('another click frees it', !(await A.page.textContent('#poolnote')).includes('مثبّتة'));
      await A.page.mouse.move(cv.x + cv.width * 0.6, cv.y + cv.height * 0.6, { steps: 3 }); await sleep(200);
      check('and it follows the mouse again', (await pic()) !== before);
      await A.page.mouse.click(cv.x + cv.width * 0.6, cv.y + cv.height * 0.6);
      // pulling the cue itself: fix the aim to the right of the cue ball, then drag the stick (on its left) back
      if ((await A.page.textContent('#poolnote')).includes('مثبّتة')) await A.page.mouse.click(cv.x + 4, cv.y + 4);
      const st0 = (await G(A.page)).st, k = cv.width / 2920;
      const sx = wx => cv.x + (wx + 190) * k, sy = wy => cv.y + (wy + 190) * k, cx = 635 - 120, cy = 635;   // the break spot
      await A.page.mouse.move(sx(cx + 600), sy(cy)); await A.page.mouse.click(sx(cx + 600), sy(cy)); await sleep(150);
      await A.page.evaluate(() => { const g = window.__sharik.games, f = g.play.bind(g); window.__plays = []; g.play = m => { const r = f(m); window.__plays.push([JSON.stringify(m), r]); return r; }; });
      await A.page.mouse.move(sx(cx - 300), sy(cy)); await A.page.mouse.down();
      await A.page.mouse.move(sx(cx - 300) - 150, sy(cy), { steps: 6 });
      const pw = await A.page.evaluate(() => getComputedStyle(document.querySelector('#poolpower i')).width);
      await A.page.mouse.up();
      check('pulling the cue back sets the power and letting go shoots', await waitFor(async () => (await G(A.page)).st.n > st0.n, 4000), 'power ' + pw + ' ' + JSON.stringify(await A.page.evaluate(() => [window.__plays, window.__sharik.games.myTurn(), window.__sharik.games.s.st.n, window.__sharik.games.s.st.bih, document.querySelector('#poolnote').textContent])));
      // holding anywhere on the table where the mouse aims, and moving back: the cue is pulled; letting go shoots
      await waitFor(async () => { const s = await G(A.page); return s.st.over || (s.mine && !(await A.page.$('.poolctl.off')) && !(await A.page.$('#poolwrap[data-busy="1"]'))); }, 240000);       // the computer may pot several in a row
      const s3 = (await G(A.page)).st;
      if (!s3.over && !s3.bih) {
        const c0 = s3.b[0], kk = cv.width / 2920, scr = '';
        const tx = c0.x < 1270 ? c0.x + 500 : c0.x - 500;
        const to = (wx, wy) => ({ x: cv.x + (wx + 190) * kk, y: cv.y + (wy + 190) * kk });
        const P = to(tx, c0.y), Q = to(tx + (c0.x < 1270 ? -1 : 1) * 260, c0.y);
        await A.page.mouse.move(P.x, P.y); await sleep(150);
        await A.page.mouse.down(); await A.page.mouse.move(Q.x, Q.y, { steps: 8 });
        const pw2 = await A.page.evaluate(() => getComputedStyle(document.querySelector('#poolpower i')).width);
        await A.page.mouse.up();
        check('holding anywhere and moving back pulls the cue; letting go shoots', await waitFor(async () => (await G(A.page)).st.n > s3.n, 4000), 'power ' + pw2 + ' ' + JSON.stringify(scr));
      }
    }
    // a foul is explained in the middle of the table, with its penalty (two shots for the other)
    {
      await waitFor(async () => { const s = await G(A.page); return s.st.over || (s.mine && !(await A.page.$('.poolctl.off')) && !(await A.page.$('#poolwrap[data-busy="1"]'))); }, 90000);
      const s = (await G(A.page)).st;
      if (!s.over) {
        const m = { dx: -1000000, dy: 0, p: 1, sx: 0, sy: 0 };
        if (s.bih) { m.cx = s.bih === 'kitchen' ? 300 : 200; m.cy = 80; }
        await A.page.evaluate(m => window.__sharik.games.play(m), m);
        const t = await A.page.evaluate(() => { const s = window.__sharik.games.s.st; return s.n; }).then(() => G(A.page)).then(g => g.st);
        check('the other then has two shots', t.turn === 1 && (t.extra === 1 || t.last.second), JSON.stringify({ turn: t.turn, extra: t.extra, foul: t.last && t.last.foul }));
        check('the foul notice shows, with the penalty', await waitFor(() => A.page.locator('#poolfoul:not([hidden])', { hasText: 'الجزاء' }).count().then(n => n > 0), 8000), await A.page.textContent('#poolfoul'));
        await A.page.screenshot({ path: path.join(OUT, 'pool-foul.png') });
        check('the foul notice links to the official rules, opened outside', await A.page.evaluate(() => { const l = document.querySelector('#poolfoul a.poolrules'); return !!l && /^https:\/\/(wpapool\.com|www\.wepf\.org)\//.test(l.href) && l.target === '_blank' && /noopener/.test(l.rel); }));
        await A.page.evaluate(() => document.querySelector('#poolfoul .pooltipsoff').click());
        check('the explanations can be switched off, on this device', await A.page.evaluate(() => localStorage.getItem('sharik.poolTips') === 'off') && (await A.page.$('#poolfoul[hidden]')) && !!(await A.page.$('#pooltips.off')));
        await A.page.click('#pooltips');
        check('and back on with the ⓘ button', await A.page.evaluate(() => localStorage.getItem('sharik.poolTips') === 'on'));
        // now the computer's turn (two shots): its cue is seen turning, pulled back, then striking, at a person's pace
        const t0 = Date.now();
        check('on the computer\'s turn its cue shows faded, the classic one (mine is the chosen one)', await waitFor(() => A.page.evaluate(() => document.querySelector('.poolcv').dataset.cue === 'theirs:classic'), 8000), await A.page.evaluate(() => document.querySelector('.poolcv').dataset.cue));
        check('the computer\'s cue is seen moving before its shot', await waitFor(() => A.page.evaluate(() => { const p = window.__aiAims; return p.length > 30 && Math.max(...p) > 0 && p[p.length - 1] === 0; }), 20000), String(await A.page.evaluate(() => window.__aiAims.length)));
        await A.page.screenshot({ path: path.join(OUT, 'pool-ai-cue.png') });
        check('and it does not shoot at once', Date.now() - t0 > 1500 || (await A.page.evaluate(() => window.__aiAims.length)) > 40);
      }
      // the clock: left alone, my turn runs out and counts as a foul
      await waitFor(async () => { const s = await G(A.page); return s.st.over || (s.mine && !(await A.page.$('.poolctl.off')) && !(await A.page.$('#poolwrap[data-busy="1"]'))); }, 90000);
      const s2 = (await G(A.page)).st;
      if (!s2.over) check('when the time runs out it is a foul', await waitFor(async () => (await G(A.page)).st.last?.foul === 'time' || (await G(A.page)).st.over, 75000), JSON.stringify(await A.page.evaluate(() => { const g = window.__sharik.games, s = g.s.st; return { n: s.n, turn: s.turn, mine: g.myTurn(), over: s.over, last: s.last && s.last.foul, clock: s.clock, chip: (document.querySelector('.pclock') || {}).textContent, off: !!document.querySelector('.poolctl.off'), ai: [g.aiSeq, g.askSeq, g.workerWait && g.workerWait.size, s.last && s.last.ms, s.extra, s.bih, g.worker === null] }; })));
    }
    let shots = 0, myShots = 0, maxWait = 0;
    for (let k = 0; k < 14; k++) {
      const t0 = Date.now();
      if (!(await waitFor(async () => { const s = await G(A.page); return s.st.over || (s.mine && !(await A.page.$('.poolctl.off'))); }, 60000))) { check('my turn comes back', false); break; }
      maxWait = Math.max(maxWait, Date.now() - t0);
      const s = await G(A.page); if (s.st.over) break;
      const n0 = s.st.n;
      if (myShots === 0) await shoot(A.page, 0.95); else await shoot(A.page, 0.4 + 0.1 * (k % 4));
      myShots++;
      const moved = await waitFor(async () => (await G(A.page)).st.n > n0, 5000);
      if (!moved) {                                   // refused (e.g. the cue ball must be placed): the reason is shown
        const note = await A.page.textContent('#poolnote');
        check('a refused shot says why', !!note.trim(), note);
        break;
      }
      shots = (await G(A.page)).st.n;
      if (k === 1) await A.page.screenshot({ path: path.join(OUT, 'pool-play.png') });
    }
    const st = (await G(A.page)).st;
    // a game can end early (the 8 potted too soon is a real loss): then it must say why
    check('shots played against the computer', shots >= 6 || (st.over && !!st.why), `shots ${shots}, mine ${myShots}, over ${st.over} ${st.why || ''} ${JSON.stringify(st.last && { p: st.last.p, pocketed: st.last.pocketed, foul: st.last.foul })}`);
    { const tx = await A.page.textContent('#game'), at = tx.indexOf('null'); check('no "null" text', at < 0, at < 0 ? '' : JSON.stringify(tx.slice(Math.max(0, at - 120), at + 40)) + ' ' + (await A.page.evaluate(() => { const w = document.createTreeWalker(document.querySelector('#game'), NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (n.nodeValue.includes('null')) return n.parentElement.outerHTML.slice(0, 300); return ''; }))); }
    // phone size
    const cdp = await A.page.context().newCDPSession(A.page);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 820, deviceScaleFactor: 2, mobile: true });
    await sleep(700);
    await A.page.screenshot({ path: path.join(OUT, 'pool-phone.png') });
    console.log('rects', JSON.stringify(await A.page.evaluate(() => ['.gamewin', '.gbody', '.gboard', '.poolwrap', '.pooltable', '.poolcv'].map(q => { const r = document.querySelector(q).getBoundingClientRect(); return q + ' ' + Math.round(r.width) + 'x' + Math.round(r.height); }))));
    const fit = await A.page.evaluate(() => { const r = document.querySelector('.poolcv').getBoundingClientRect(), c = document.querySelector('.poolctl').getBoundingClientRect(), b = document.querySelector('.pooltable').getBoundingClientRect();
      return { w: r.width, h: r.height, right: r.right, bottom: r.bottom, boxW: b.width, boxH: b.height, ctlTop: c.top, ctlBottom: c.bottom, vw: innerWidth, vh: innerHeight }; });
    // upright or sideways: whichever shows it bigger in the room left; it fills that room one way, and stays above the controls
    check('phone: the table fits, as big as the room allows, above the controls', fit.right <= fit.vw + 1 && fit.ctlBottom <= fit.vh + 1 && fit.bottom <= fit.ctlTop + 1
      && (fit.w >= fit.boxW - 2 || fit.h >= fit.boxH - 2), JSON.stringify(fit));
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 2, mobile: true });
    await sleep(700);
    await A.page.screenshot({ path: path.join(OUT, 'pool-land.png') });
    // a round that has ended shows "leave" and "another round" in place of the controls, once the balls have stopped
    const ended = (await G(A.page)).st.over;
    if (ended) { await A.page.waitForSelector('#gameleave', { state: 'visible', timeout: 25000 }); if (await A.page.$('#cardclose')) await A.page.click('#cardclose'); await sleep(300); await A.page.screenshot({ path: path.join(OUT, 'pool-land-over.png') }); }
    const lf = await A.page.evaluate(ended => { const r = document.querySelector('.poolcv').getBoundingClientRect(), c = (ended ? ['#gameleave', '#gameagain'] : ['#poolshoot', '#poolpower', '#poolspin', '#poolleft']).map(q => document.querySelector(q).getBoundingClientRect()); return { w: r.width, h: r.height, bottom: r.bottom, ctlBottom: Math.max(...c.map(x => x.bottom)), apart: c.every(x => x.width > 20 && (x.right <= r.left + 1 || x.left >= r.right - 1)), vw: innerWidth, vh: innerHeight }; }, ended);
    check('phone sideways: a wide table, controls beside it, all in sight', lf.w > lf.h && lf.w > 600 && lf.apart && lf.bottom <= lf.vh + 1 && lf.ctlBottom <= lf.vh + 1, JSON.stringify(lf));
    await cdp.send('Emulation.clearDeviceMetricsOverride');
    await A.page.click('#gamemute');
    check('mute: game sounds off, kept', await A.page.evaluate(() => localStorage.getItem('sharik.gameSound') === 'off') && !!(await A.page.$('#gamemute.off')));
    await A.page.click('#gamemute');
    check('and back on', await A.page.evaluate(() => localStorage.getItem('sharik.gameSound') === 'on') && !(await A.page.$('#gamemute.off')));
    await A.page.evaluate(() => window.__sharik.games.leave());
    await sleep(500);

    // ---- two devices
    await A.page.keyboard.press('Escape'); await A.page.keyboard.press('Escape');
    await A.page.click('.me .iconbtn.primary');
    const btn = A.page.locator('.dev', { hasText: 'TestB-pool' }).locator('button'); await btn.waitFor({ timeout: 20000 }); await btn.click();
    await Promise.all([A.page.waitForSelector('#paircode', { timeout: 20000 }), B.page.waitForSelector('#paircode', { timeout: 20000 })]);
    await A.page.click('#pairok'); await B.page.click('#pairok');
    await A.page.waitForSelector('#gamebtn'); await B.page.waitForSelector('.head');
    await A.page.click('#gamebtn'); await A.page.click('#gfold-pool');
    check('the choices of last time are kept (cloth, frame, cue, balls)', await A.page.evaluate(() => ['أخضر عشبي', 'بلوط فاتح', 'سوداء ذهبية'].every(x => document.querySelector(`#gpick-pool .sw.on[title="${x}"]`)) && document.querySelectorAll('#gpick-pool .gseg:not(.glook) .gopt')[1].classList.contains('on')));
    await A.page.locator('#gpick-pool .gseg:not(.glook) .gopt').nth(0).click();
    await A.page.locator('#gpick-pool .glook .gopt', { hasText: 'مفتوح' }).click(); await A.page.locator('#gpick-pool .glook .gopt', { hasText: 'ظاهرة' }).click(); await A.page.click('#gpick-pool .gmain');
    await B.page.waitForSelector('#gameaccept', { timeout: 15000 }); await B.page.click('#gameaccept');
    check('the game started on both', await waitFor(async () => (await G(A.page))?.step === 'playing' && (await G(B.page))?.step === 'playing'));
    let same = true, played = 0;
    for (let k = 0; k < 10; k++) {
      const a = await G(A.page), b = await G(B.page);
      if (a.st.over) break;
      const who = a.mine ? A : B;
      await waitFor(async () => !(await who.page.$('.poolctl.off')), 30000);
      const n0 = a.st.n;
      await shoot(who.page, k === 0 ? 0.95 : 0.5);
      if (!(await waitFor(async () => (await G(A.page)).st.n > n0 && (await G(B.page)).st.n > n0, 15000))) { check('the shot reached both', false); break; }
      played++;
      const sa = JSON.stringify((await G(A.page)).st.b), sb = JSON.stringify((await G(B.page)).st.b);
      if (sa !== sb) { same = false; console.log('differs after shot', k + 1); break; }
      if (k === 2) { await A.page.screenshot({ path: path.join(OUT, 'pool-peer-a.png') }); await B.page.screenshot({ path: path.join(OUT, 'pool-peer-b.png') }); }
    }
    check('both devices see every shot end the same', same && played >= 5, `${played} shots`);
    {   // the inviter's cue is theirs only: the other plays with the classic one; the one not playing sees it faded
      const a = await G(A.page);
      if (!a.st.over) {
        const cue = x => x.page.evaluate(() => document.querySelector('.poolcv').dataset.cue || ''), both = () => Promise.all([cue(A), cue(B)]);
        const want = a.mine ? ['mine:gold', 'theirs:gold'] : ['theirs:classic', 'mine:classic'];
        await waitFor(async () => (await both()).join() === want.join(), 15000);       // the last shot may still be rolling on one side
        const [ca, cb] = await both();
        check('the inviter\'s chosen cue for the inviter only, and the other\'s turn faded on each side', ca === want[0] && cb === want[1], ca + ' / ' + cb);
      }
    }
    // a phone held upright in a game with someone (the call, voice and emoji buttons under the table): nothing overlaps,
    // and no empty bar where the "other player away" notice is not showing
    for (const [w, hgt] of [[360, 740], [390, 844]]) {
      const cdp = await A.page.context().newCDPSession(A.page);
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: hgt, deviceScaleFactor: 2, mobile: true });
      await sleep(800);
      await A.page.screenshot({ path: path.join(OUT, `pool-peer-phone-${w}.png`) });
      const lay = await A.page.evaluate(() => {
        const r = q => { const e = document.querySelector(q); if (!e || !e.offsetParent) return null; const b = e.getBoundingClientRect(); return { t: Math.round(b.top), b: Math.round(b.bottom), l: Math.round(b.left), r: Math.round(b.right) }; };
        const parts = ['.gplayers', '.gstatus', '.poolinfo', '.poolcv', '.poolnote', '.poolctl', '.gcommwrap', '.gamewin > footer'].map(q => [q, r(q)]).filter(x => x[1]);
        const bad = []; for (let i = 1; i < parts.length; i++) if (parts[i][1].t < parts[i - 1][1].b - 1) bad.push(parts[i - 1][0] + '/' + parts[i][0]);
        return { bad, stall: !!r('#gstall'), cv: r('.poolcv'), vw: innerWidth, vh: innerHeight };
      });
      check(`phone ${w}×${hgt} in a game with someone: no part over another, all on screen, no empty bar`, !lay.bad.length && !lay.stall && lay.cv.r <= lay.vw + 1 && lay.cv.b - lay.cv.t > 150, JSON.stringify(lay));
      await cdp.send('Emulation.clearDeviceMetricsOverride'); await cdp.detach();
    }
    await sleep(500);
    // the other leaves the app on their turn: said on this side, and after a while this side may take the round
    {
      const R = p => p.evaluate(() => { const s = window.__sharik.games.s; return s && { over: !!s.st.over, why: s.result && s.result.why }; });
      let a = await G(A.page);
      if (a.st.over) {                                   // the round ended by chance: another one (both ask for it)
        const r0 = await A.page.evaluate(() => window.__sharik.games.s.round);
        await A.page.evaluate(() => window.__sharik.games.again()); await B.page.evaluate(() => window.__sharik.games.again());
        await waitFor(async () => (await A.page.evaluate(() => window.__sharik.games.s.round)) > r0 && !(await G(A.page)).st.over && !(await G(B.page)).st.over, 15000);
        for (const d of [A, B]) if (await d.page.$('#gamepill')) await d.page.click('#gamepill');       // (Escape would put the new round aside)
        a = await G(A.page);
      }
      for (let k = 0; k < 8 && !a.st.over && a.mine; k++) {
        const n0 = a.st.n;
        await waitFor(async () => !(await A.page.$('.poolctl.off')), 30000);
        await A.page.evaluate(() => { const s = window.__sharik.games.s.st, m = { dx: 1, dy: 0, p: 3, sx: 0, sy: 0 }; if (s.bih) { m.cx = s.bih === 'kitchen' ? 300 : 200; m.cy = 80; } return window.__sharik.games.play(m); });
        await waitFor(async () => (await G(B.page)).st.n > n0, 15000);
        await waitFor(async () => !(await G(A.page)).mine || !(await A.page.$('.poolctl.off')), 20000);
        a = await G(A.page);
      }
      if (!a.st.over && !a.mine) {
        // their cue shows here, faded, as they aim
        await A.page.evaluate(() => { window.__aims = 0; window.__sharik.games.on('aim', () => window.__aims++); });
        await waitFor(async () => !(await B.page.$('.poolctl.off')), 20000);
        const shotA = () => A.page.locator('.poolcv').screenshot();
        const before = await shotA();
        const cvB = await B.page.locator('.poolcv').boundingBox();
        for (let i = 0; i < 6; i++) { await B.page.mouse.move(cvB.x + cvB.width * (0.2 + i * 0.12), cvB.y + cvB.height * (0.25 + i * 0.08)); await sleep(150); }
        await B.page.click('#poolright');
        check('their aim reaches this side as it moves', await waitFor(() => A.page.evaluate(() => window.__aims >= 2), 5000), String(await A.page.evaluate(() => window.__aims)));
        await sleep(300);
        check('and their cue is drawn here', !(await shotA()).equals(before));
        await A.page.screenshot({ path: path.join(OUT, 'pool-ghost.png') });
        await B.page.evaluate(() => window.__sharik.games.away(true));
        check('the other left the app: said on this side', await waitFor(() => A.page.locator('#gstall:not([hidden])', { hasText: 'خرج' }).count().then(n => n > 0), 8000), await A.page.textContent('#gstall').catch(() => ''));
        check('after a while the round can be taken', await waitFor(() => A.page.locator('#gclaim').count().then(n => n > 0), 70000), await A.page.textContent('#gstall').catch(() => ''));
        await A.page.screenshot({ path: path.join(OUT, 'pool-stall.png') });
        await A.page.click('#gclaim');
        check('the round is mine, and over on their side too', await waitFor(async () => { const x = await R(A.page), y = await R(B.page); return x.over && y.over && x.why === 'away' && y.why === 'away'; }, 8000), JSON.stringify([await R(A.page), await R(B.page)]));
      } else check('it came to the other one\'s turn', false, JSON.stringify({ over: a.st.over, mine: a.mine }));
    }
  } catch (e) {
    console.log('ERROR', e); fails++;
    for (const [n, d] of [['a', A], ['b', B]]) {
      await d.page.screenshot({ path: path.join(OUT, `pool-fail-${n}.png`) }).catch(() => {});
      console.log(n, await d.page.evaluate(() => JSON.stringify({ dialog: (document.querySelector('#dlg') || document.querySelector('#modals')).textContent.slice(0, 300), toast: [...document.querySelectorAll('.toast')].map(x => x.textContent), conns: window.__sharik.core.conns.size })).catch(x => x.message));
    }
  }
  finally { await A.app.close().catch(() => {}); await B.app.close().catch(() => {}); }
  console.log(fails ? `${fails} FAILED` : 'ALL OK');
  process.exit(fails ? 1 : 0);
})();
