// Tests for 1.3.5: calling a device that is not connected waits for it to wake (and rings when it is back,
// or ends as "the device did not wake"); a file cut off on the way is sent again when the device is back.
// The other device is "frozen" by quitting it and starting it again with the same data.
// node test/wake.js <desktop dir> <output dir>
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
const waitFor = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(200); } return false; };
const online = d => d.page.evaluate(() => { const c = window.__sharik.core; return c.isOnline([...c.contacts.keys()][0]); });
const callStep = d => d.page.evaluate(() => { const c = window.__sharik.calls.call; return c ? c.step : null; });

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-wake-'));
  const A = await launch('a', path.join(base, 'a'));
  let B = await launch('b', path.join(base, 'b'));
  try {
    await onboard(A, 'صالح'); await onboard(B, 'عائشة');
    await pair(A, B, 'عائشة');
    check('paired and connected', await waitFor(() => online(A)));

    // ---------------------------------------------------------------- 1. a call waits for the device to wake
    console.log('\n1. calling a device that is away');
    await B.app.close();
    check('A sees B gone', await waitFor(async () => !(await online(A)), 30000));
    await A.page.locator('.head .iconbtn:not(.backbtn)').nth(0).click();                       // voice call
    check('the call waits instead of refusing', await waitFor(async () => (await callStep(A)) === 'waking', 5000));
    check('the screen says it waits for the device', await waitFor(() => A.page.locator('#call', { hasText: 'بانتظار استيقاظ' }).count().then(n => n > 0), 4000));
    await A.page.screenshot({ path: path.join(OUT, 'wake-A-waiting.png') });
    B = await launch('b', path.join(base, 'b'));                                                // the device "wakes"
    await B.page.waitForSelector('#list', { timeout: 20000 });
    check('when it is back, it rings there', await waitFor(async () => (await callStep(B)) === 'ringing', 40000), String(await callStep(B)));
    check('and A shows it calling', ['calling', 'ringing'].includes(await callStep(A)), String(await callStep(A)));
    await B.page.click('#callaccept');
    check('the call is answered', await waitFor(async () => (await callStep(A)) === 'live' && (await callStep(B)) === 'live', 20000));
    await A.page.evaluate(() => window.__sharik.calls.hangup());
    await waitFor(async () => !(await callStep(A)) && !(await callStep(B)), 8000);

    // ---------------------------------------------------------------- 2. a file cut off is sent again
    console.log('\n2. a file cut off on the way');
    const mid = await A.page.evaluate(async () => {
      const c = window.__sharik.core, peer = [...c.contacts.keys()][0];
      const big = new Blob([new Uint8Array(160 * 1024 * 1024).map((_, i) => i & 255)], { type: 'application/octet-stream' });
      const m = await c.sendFile(peer, big, 'file', 'big.bin');
      return m.id;
    });
    const stateA = () => A.page.evaluate(id => window.__sharik.S.messages.get(id).then(m => m && { state: m.state, tries: m.tries }), mid);
    check('sending starts', await waitFor(async () => (await stateA()).state === 'sending', 10000));
    await waitFor(() => B.page.evaluate(id => window.__sharik.S.messages.get(id).then(m => !!m && m.state === 'receiving'), mid), 10000);
    await B.app.close();                                                                         // frozen mid-way
    const back = await waitFor(async () => (await stateA()).state === 'pending', 60000);
    check('cut off: back in the queue, not "failed"', back, JSON.stringify(await stateA()));
    check('it shows "waiting for connection"', await A.page.locator('.bubble', { hasText: 'big.bin' }).locator('text=بانتظار الاتصال').count() > 0);
    await A.page.screenshot({ path: path.join(OUT, 'wake-A-file-pending.png') });
    B = await launch('b', path.join(base, 'b'));
    await B.page.waitForSelector('#list', { timeout: 20000 });
    const stateB = () => B.page.evaluate(id => window.__sharik.S.messages.get(id).then(m => m && { state: m.state, got: m.file && m.file.path }), mid);
    check('when it is back, the file arrives whole', await waitFor(async () => { const s = await stateB(); return s && s.state === 'unread'; }, 90000), JSON.stringify(await stateB()));
    check('and the sender sees it delivered', await waitFor(async () => ['delivered', 'read'].includes((await stateA()).state), 15000), JSON.stringify(await stateA()));
    const saved = path.join(base, 'b', 'Downloads', 'GT-SHARIK');
    const files = fs.existsSync(saved) ? fs.readdirSync(saved) : [];
    const sz = files.includes('big.bin') ? fs.statSync(path.join(saved, 'big.bin')).size : -1;
    check('one complete copy saved, no half file left', sz === 160 * 1024 * 1024 && files.length === 1, files.join(',') + ' ' + sz);

    // ---------------------------------------------------------------- 3. the user can cancel a waiting file
    console.log('\n3. cancelling a waiting file');
    await B.app.close();
    await waitFor(async () => !(await online(A)), 30000);
    const mid2 = await A.page.evaluate(async () => {
      const c = window.__sharik.core, peer = [...c.contacts.keys()][0];
      return (await c.sendFile(peer, new Blob([new Uint8Array(1000)]), 'file', 'small.bin')).id;
    });
    const card = A.page.locator('.bubble', { hasText: 'small.bin' });
    await card.locator('.acts button').first().click();
    check('a waiting file can be cancelled', await waitFor(() => A.page.evaluate(id => window.__sharik.S.messages.get(id).then(m => m.state === 'cancelled'), mid2), 4000));

    // ---------------------------------------------------------------- 4. nobody wakes: the call ends by itself
    console.log('\n4. a device that does not wake (95 s)');
    await A.page.locator('.head .iconbtn:not(.backbtn)').nth(0).click();
    check('waiting', await waitFor(async () => (await callStep(A)) === 'waking', 5000));
    check('after the wait the call ends', await waitFor(async () => !(await callStep(A)), 110000));
    check('logged as "the device did not wake"', await waitFor(() => A.page.locator('.callrow', { hasText: 'لم يستيقظ الجهاز' }).count().then(n => n > 0), 5000), JSON.stringify(await A.page.$$eval('.callrow', r => r.slice(-3).map(x => x.textContent))));
    await A.page.screenshot({ path: path.join(OUT, 'wake-A-unreachable.png') });
    B = null;
  } catch (e) { console.log('ERROR', e); failures++; }
  finally {
    await A.app.close().catch(() => {}); if (B) await B.app.close().catch(() => {});
    const errs = errors.filter(e => !/Failed to load resource|net::/.test(e));
    check('no page errors', !errs.length, errs.join(' | '));
    console.log(failures ? `\n${failures} FAILED` : '\nALL OK');
    process.exit(failures ? 1 : 0);
  }
})();
