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
    check('a billiards tile, marked beta', (await A.page.textContent('#gpick-pool')).includes('تجريبية'));
    await A.page.click('#ginfo-pool');
    await A.page.waitForSelector('#ginfo li');
    check('its info sheet: the rules and four levels', (await A.page.textContent('#ginfo')).includes('السوداء') && (await A.page.$$('#ginfo .glv li')).length === 4);
    await A.page.click('#ginfoclose');
    await A.page.click('#gpick-pool .gmain');
    check('the game started', await waitFor(async () => (await G(A.page))?.step === 'playing'));
    await A.page.waitForSelector('.poolcv'); await sleep(600);
    await A.page.screenshot({ path: path.join(OUT, 'pool-start.png') });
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
    check('no "null" text', !(await A.page.textContent('#game')).includes('null'));
    // phone size
    const cdp = await A.page.context().newCDPSession(A.page);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 820, deviceScaleFactor: 2, mobile: true });
    await sleep(700);
    await A.page.screenshot({ path: path.join(OUT, 'pool-phone.png') });
    console.log('rects', JSON.stringify(await A.page.evaluate(() => ['.gamewin', '.gbody', '.gboard', '.poolwrap', '.pooltable', '.poolcv'].map(q => { const r = document.querySelector(q).getBoundingClientRect(); return q + ' ' + Math.round(r.width) + 'x' + Math.round(r.height); }))));
    const fit = await A.page.evaluate(() => { const r = document.querySelector('.poolcv').getBoundingClientRect(), c = document.querySelector('.poolctl').getBoundingClientRect(); return { w: r.width, h: r.height, right: r.right, ctlBottom: c.bottom, vw: innerWidth, vh: innerHeight }; });
    check('phone: the table stands upright and fits', fit.h > fit.w && fit.right <= fit.vw + 1 && fit.ctlBottom <= fit.vh + 1, JSON.stringify(fit));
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
    await A.page.click('#gamebtn'); await A.page.click('#gpick-pool .gmain');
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
  } catch (e) { console.log('ERROR', e); fails++; }
  finally { await A.app.close().catch(() => {}); await B.app.close().catch(() => {}); }
  console.log(fails ? `${fails} FAILED` : 'ALL OK');
  process.exit(fails ? 1 : 0);
})();
