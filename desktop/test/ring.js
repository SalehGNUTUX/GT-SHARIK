// A call on a computer: the caller hears it ring (the ringback tone); the one called, with the app not in front, gets a
// small window of its own over the others (who calls; answer, video, decline, silence) that does what is pressed.
// node test/ring.js <desktop dir> <output dir>
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const DESK = process.argv[2], OUT = process.argv[3], PIC = process.argv[4] || path.join(OUT, '..', 'big.png');
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
let fails = 0;
const check = (what, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + what + (ok || !more ? '' : ' — ' + more)); if (!ok) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const waitFor = async (f, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await f()) return true; } catch (e) {} await sleep(200); } return false; };
async function launch(name, home) {
  fs.mkdirSync(home, { recursive: true });
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), SHARIK_PROFILE: name, SHARIK_DEBUG: '1', SHARIK_TEST_NET: '1' } });
  const page = await app.firstWindow(); await page.waitForLoadState('domcontentloaded');
  await page.setViewportSize({ width: 1280, height: 800 }).catch(() => {});
  return { app, page };
}
async function onboard(d, nm) {
  await d.page.waitForSelector('.onboard input[type=text]'); await d.page.fill('.onboard input[type=text]', nm);
  await d.page.click('.onboard .avgrid button:nth-child(3)'); await d.page.click('.onboard .btn.primary'); await d.page.waitForSelector('#list');
}
(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-ring-'));
  const A = await launch('a', path.join(base, 'a')), B = await launch('b', path.join(base, 'b'));
  const P = A.page, Q = B.page;
  const ringWin = async () => { for (const w of B.app.windows()) if (/^app:\/\/ring\/ring\.html$/.test(w.url())) return w; return null; };
  const away = () => B.app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows().find(x => /index\.html$/.test(x.webContents.getURL())); w.minimize(); });
  try {
    await onboard(A, 'المتصل'); await onboard(B, 'المتلقي');
    await P.click('.me .iconbtn.primary');
    const btn = P.locator('.dev', { hasText: 'المتلقي' }).locator('button'); await btn.waitFor({ timeout: 20000 }); await btn.click();
    await Promise.all([P.waitForSelector('#paircode', { timeout: 20000 }), Q.waitForSelector('#paircode', { timeout: 20000 })]);
    await P.click('#pairok'); await Q.click('#pairok'); await P.waitForSelector('.composer'); await Q.waitForSelector('.composer');
    // 1. the app in front: no extra window, its own call screen
    await P.click('.head .iconbtn[title="مكالمة صوتية"]');
    await Q.waitForSelector('#callaccept', { timeout: 10000 });
    check('the caller hears it ring while it rings over there', await waitFor(() => P.evaluate(() => window.__sharik.sounds.ringingBack())));
    await sleep(800);
    check('the app in front: its own call screen, no extra window', !(await ringWin()));
    await Q.click('#calldecline');
    check('declined: the ringback stops', await waitFor(async () => !(await P.evaluate(() => window.__sharik.sounds.ringingBack()))));
    await sleep(1500);
    // 2. the app put away: the small window comes up; silence, then answer from it
    await away(); await sleep(500);
    await P.click('.head .iconbtn[title="مكالمة صوتية"]');
    check('put away: a small ringing window comes up', await waitFor(async () => !!(await ringWin()), 10000));
    
    const R = await ringWin(); await R.waitForSelector('#name');
    check('it shows who calls, with answer, decline and silence', await waitFor(async () => (await R.textContent('#name')) === 'المتصل') && await R.isVisible('#accept') && await R.isVisible('#decline') && await R.isVisible('#silence') && !(await R.isVisible('#video')));
    check('it stays over the other windows', await waitFor(() => B.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some(w => /^app:\/\/ring\/ring\.html$/.test(w.webContents.getURL()) && w.isAlwaysOnTop() && w.isVisible())), 5000));
    await R.screenshot({ path: path.join(OUT, 'ring-win.png') });
    check('its page can reach nothing but its two words', await R.evaluate(() => typeof window.sharikNative === 'undefined' && Object.keys(window.sharikRing).sort().join() === 'act,info' && typeof require === 'undefined'));
    await R.click('#silence'); await sleep(500);
    check('silence: the ringtone stops, the call still rings', await Q.evaluate(() => !window.__sharik.sounds.playing('call') && window.__sharik.calls.call && window.__sharik.calls.call.step === 'ringing'));
    const gone = e => { if (!/has been closed/.test(e.message)) throw e; };      // the window closes at the click itself
    await R.click('#accept').catch(gone);
    check('answered from it: the call is live, the window gone, the app in front', await waitFor(async () => await Q.evaluate(() => window.__sharik.calls.call && window.__sharik.calls.call.step === 'live') && !(await ringWin()), 15000));
    check('the ringback stopped once answered', !(await P.evaluate(() => window.__sharik.sounds.ringingBack())));
    await P.evaluate(() => window.__sharik.calls.hangup()); await sleep(1500);
    // 3. put away again: decline from the small window
    await away(); await sleep(500);
    await P.click('.head .iconbtn[title="مكالمة صوتية"]');
    check('again: the small window', await waitFor(async () => !!(await ringWin()), 10000));
    await (await ringWin()).click('#decline').catch(gone);
    check('declined from it: the call ends on both sides, the window gone', await waitFor(async () => !(await Q.evaluate(() => window.__sharik.calls.call)) && !(await P.evaluate(() => window.__sharik.calls.call)) && !(await ringWin()), 10000));
    // 4. the caller hangs up while it rings: the window goes
    await away(); await sleep(500);
    await P.click('.head .iconbtn[title="مكالمة صوتية"]'); await waitFor(async () => !!(await ringWin()), 10000);
    await P.evaluate(() => window.__sharik.calls.hangup());
    check('the caller gave up: the small window goes by itself', await waitFor(async () => !(await ringWin()), 10000));
  } catch (e) { console.log('ERR', e.stack); fails++; }
  finally { for (const d of [A, B]) await d.app.evaluate(({ app }) => app.exit(0)).catch(() => {}); await sleep(300); try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }); } catch (e) {} }
  console.log(fails ? `\n${fails} FAILED` : '\nALL OK'); process.exit(fails ? 1 : 0);
})();
