// Bluetooth (simulated on the computer: a fake "bt" whose links are local TCP sockets) and the game history.
//  - looking at an unknown paired device shows nothing there, and lists it to be added;
//  - adding with the code over that link; "online over Bluetooth"; messages; a voice call through the channel;
//  - Wi-Fi seen again: the link moves to Wi-Fi by itself;
//  - the game history: kept apart from the chat, with the tally, per person and against the computer.
// node test/bt.js <desktop dir> <output dir>
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const DESK = process.argv[2], OUT = process.argv[3];
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (what, ok, extra = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + what + (extra ? ' — ' + extra : '')); if (!ok) fails++; };
const MAC = 'AA:BB:CC:DD:EE:01';

async function launch(name, home) {
  fs.mkdirSync(home, { recursive: true });
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DOWNLOAD_DIR: path.join(home, 'Downloads'), SHARIK_PROFILE: name, SHARIK_DEBUG: '1', SHARIK_FAKE_MEDIA: '1', SHARIK_TEST_NET: '1' } });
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

(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-bt-'));
  const A = await launch('a', path.join(base, 'a')), B = await launch('b', path.join(base, 'b'));
  try {
    await onboard(A, 'TestA-bt'); await onboard(B, 'TestB-bt');
    const bId = await B.page.evaluate(() => window.__sharik.core.myId);
    const bPort = await B.page.evaluate(() => window.__sharik.core.port);
    // no shared network: A and B ignore what Wi-Fi discovery tells them; A gets a fake Bluetooth reaching B
    await A.page.evaluate(([port, mac]) => {
      const core = window.__sharik.core, n = core.native;
      window.__lanSeen = core._discovered.bind(core); core._discovered = () => {};
      core.nearby.clear();
      const bt = { status: async () => ({ supported: true, permitted: true, enabled: true }), bonded: async () => [{ mac, name: 'B phone' }],
        connect: async m => { if (m !== mac) throw new Error('not paired'); const r = await n.net.connect('127.0.0.1', port); return { id: r.id, remote: 'bt:' + m }; } };
      core.native = new Proxy(n, { get: (t, k) => k === 'bt' ? bt : t[k] });
    }, [bPort, MAC]);
    await B.page.evaluate(() => { const core = window.__sharik.core; core._discovered = () => {}; core.nearby.clear(); });

    // 1. a look at the paired device: B shows nothing; A lists it as a Sharik device to add
    await A.page.evaluate(mac => window.__sharik.core._btLook(mac), MAC);
    const near = await A.page.evaluate(id => window.__sharik.core.nearby.get(id), bId);
    check('the look finds the Sharik device on the paired phone', !!near && near.host === 'bt:' + MAC && near.name === 'TestB-bt', JSON.stringify(near));
    await sleep(1500);
    check('and shows nothing on the other phone', !(await B.page.$('#paircode')) && !(await B.page.evaluate(() => window.__sharik.core.pairing)));

    // 2. added with the code over Bluetooth
    await A.page.click('.me .iconbtn.primary');
    const dev = A.page.locator('.dev', { hasText: 'TestB-bt' });
    await dev.waitFor({ timeout: 5000 });
    check('"Add a device" shows it as Bluetooth', (await dev.textContent()).includes('Bluetooth'));
    await dev.locator('button').click();
    await Promise.all([A.page.waitForSelector('#paircode', { timeout: 20000 }), B.page.waitForSelector('#paircode', { timeout: 20000 })]);
    check('the same code on both', (await A.page.textContent('#paircode')) === (await B.page.textContent('#paircode')));
    await A.page.click('#pairok'); await B.page.click('#pairok');
    await A.page.waitForSelector('.head'); await B.page.waitForSelector('.head');
    check('A is linked over Bluetooth', await waitFor(() => A.page.evaluate(id => window.__sharik.core.via(id) === 'bt', bId), 8000));
    const cA = await A.page.evaluate(id => window.__sharik.core.contacts.get(id), bId);
    check('the contact keeps its Bluetooth address apart', cA.bt === MAC && !String(cA.host || '').startsWith('bt:'), JSON.stringify({ bt: cA.bt, host: cA.host }));
    check('the chat says "online over Bluetooth"', await waitFor(() => A.page.locator('.head', { hasText: 'عبر البلوتوث' }).count().then(n => n > 0), 5000));
    await A.page.fill('#composer textarea', 'عبر البلوتوث');
    await A.page.press('#composer textarea', 'Enter');
    check('a message goes over it', await waitFor(() => B.page.locator('.bubble', { hasText: 'عبر البلوتوث' }).count().then(n => n > 0), 8000));

    // 3. a call: voice only, through the channel
    await A.page.evaluate(id => window.__sharik.calls.start(id, true), bId);
    await B.page.waitForSelector('#callaccept', { timeout: 10000 });
    const inc = await B.page.evaluate(() => { const c = window.__sharik.calls.call; return { relay: c.relay, video: c.video }; });
    check('the call arrives as a voice call over the channel', inc.relay === true && inc.video === false, JSON.stringify(inc));
    await B.page.evaluate(() => { window.__vc = 0; window.__sharik.core.on('voice', () => window.__vc++); });
    await A.page.evaluate(() => { window.__vc = 0; window.__sharik.core.on('voice', () => window.__vc++); });
    await B.page.click('#callaccept');
    const step = d => d.page.evaluate(() => window.__sharik.calls.call?.step);
    check('the call is live on both', await waitFor(async () => (await step(A)) === 'live' && (await step(B)) === 'live', 10000));
    await sleep(3000);
    const vc = [await A.page.evaluate(() => window.__vc), await B.page.evaluate(() => window.__vc)];
    check('voice flows both ways (about 25 pieces a second)', vc[0] > 30 && vc[1] > 30, JSON.stringify(vc));
    check('no WebRTC connection was made', await A.page.evaluate(() => !window.__sharik.calls.call.pc));
    await A.page.screenshot({ path: path.join(OUT, 'bt-call.png') });
    await A.page.evaluate(() => window.__sharik.calls.hangup());
    check('hung up on both', await waitFor(async () => !(await step(A)) && !(await step(B)), 8000));

    // 4. Wi-Fi again: the link moves to it by itself
    await A.page.evaluate(() => { window.__sharik.core._discovered = window.__lanSeen; });
    check('back on Wi-Fi when it is there', await waitFor(() => A.page.evaluate(id => window.__sharik.core.via(id) === 'lan', bId), 40000));

    // 5. game history: a game with B, ended; then against the computer
    await A.page.click('#gamebtn'); await A.page.click('#gpick-ttt .gmain');
    await B.page.waitForSelector('#gameaccept', { timeout: 15000 }); await B.page.click('#gameaccept');
    await waitFor(() => A.page.evaluate(() => window.__sharik.games.s?.step === 'playing'));
    // A plays 0,1,2 and B 3,4: A wins the row
    const play = (d, i) => d.page.evaluate(i => window.__sharik.games.play({ i }), i);
    for (const [d, i] of [[A, 0], [B, 3], [A, 1], [B, 4], [A, 2]]) { await waitFor(() => d.page.evaluate(() => window.__sharik.games.myTurn())); await play(d, i); await sleep(250); }
    check('A won the round', await waitFor(() => A.page.evaluate(() => window.__sharik.games.s?.rounds === 1)));
    await A.page.click('#gameclose'); const ok = await A.page.waitForSelector('#cfmok', { timeout: 1500 }).catch(() => null); if (ok) await ok.click();
    await waitFor(() => A.page.evaluate(() => !window.__sharik.games.s));
    await A.page.evaluate(id => window.__sharik.core.clearChat(id), bId);
    await A.page.click('#gamebtn');
    await A.page.waitForSelector('#ghistory');
    check('the history button shows the tally, even after clearing the chat', await waitFor(() => A.page.textContent('#ghistory').then(t => t.includes('فزت 1') && t.includes('خسرت 0'))), await A.page.textContent('#ghistory'));
    await A.page.click('#ghistory');
    await A.page.waitForSelector('#histlist li');
    const row = await A.page.textContent('#histlist li');
    check('the sitting is listed with its game, date and result', row.includes('دائرة وعلامة') && /\d/.test(row) && row.includes('فوز 1'), row);
    await A.page.screenshot({ path: path.join(OUT, 'history.png') });
    const bRow = await B.page.evaluate(() => window.__sharik.games.history().then(l => l[0]));
    check('B has its own record of the same sitting (lost 1)', bRow && bRow.wld[1] === 1 && bRow.g === 'ttt', JSON.stringify(bRow));
    await A.page.keyboard.press('Escape'); await A.page.keyboard.press('Escape');
    check('nothing is kept against the computer yet', (await A.page.evaluate(() => window.__sharik.games.history('ai'))).length === 0);

    // as on a phone: what is missing shows on the main screen, one tap each; pairing over Bluetooth from the add dialog
    await A.page.evaluate(() => {
      const n = window.__sharik.native;
      window.__asked = [];
      const st = { notifications: true, overlay: false, battery: false, fullScreen: true };
      n.platform = 'phone';
      n.background = { status: async () => ({ ...st }), ask: async k => { window.__asked.push(k); st[k] = true; }, set: async () => {} };
      n.bt = Object.assign(n.bt || {}, { find: async () => ({ mac: 'AA:BB:CC:DD:EE:01', name: 'Phone B' }), visible: async () => true, status: async () => ({ permitted: true, enabled: true }), bonded: async () => [] });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    for (let i = 0; i < 4 && !(await A.page.locator('#list').isVisible()); i++) { await A.page.evaluate(() => window.__sharikBack()); await sleep(300); }   // a narrow window: back to the list
    await A.page.waitForSelector('.permbar', { timeout: 8000 }).catch(() => {});
    const chips = await A.page.$$eval('.permbar .chip', b => b.map(x => x.dataset.perm));
    check('the main screen says what is missing (overlay, battery), not what is given', chips.join() === 'overlay,battery', chips.join());
    await A.page.screenshot({ path: path.join(OUT, 'permbar.png') });
    await A.page.click('.permbar .chip[data-perm="overlay"]');
    check('a tap asks for it, and it leaves the bar', await waitFor(async () => (await A.page.evaluate(() => window.__asked.join())) === 'overlay' && (await A.page.$$('.permbar .chip')).length === 1, 5000));
    await A.page.click('.permbar .chip[data-perm="battery"]');
    check('all given: the bar is gone', await waitFor(async () => !(await A.page.$('.permbar')), 5000));
    await A.page.click('.me .iconbtn.primary');
    await A.page.waitForSelector('#btfind', { timeout: 8000 });
    await A.page.click('#btfind');
    check('pairing over Bluetooth from the add dialog', await waitFor(() => A.page.textContent('#btsay').then(t => t.includes('Phone B')), 5000), await A.page.textContent('#btsay'));
    await A.page.screenshot({ path: path.join(OUT, 'btpair.png') });
  } catch (e) { console.log('ERROR', e); fails++; }
  finally { await A.app.close().catch(() => {}); await B.app.close().catch(() => {}); }
  console.log(fails ? `${fails} FAILED` : 'ALL OK');
  process.exit(fails ? 1 : 0);
})();
