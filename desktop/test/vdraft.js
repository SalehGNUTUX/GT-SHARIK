// 2.2: a voice message heard before it is sent. The switches (a long press on the microphone button, and Settings), an
// unsent one kept through a restart, nothing deleted without asking, and the same in the chat of a game.
// node test/vdraft.js <desktop dir> <output dir>
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const DESK = process.argv[2], OUT = process.argv[3];
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
const check = (label, ok, extra = '') => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${!ok && extra ? ' — ' + extra : ''}`); if (!ok) failures++; };
const waitFor = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await Promise.resolve(fn()).catch(() => false)) return true; await sleep(150); } return false; };
const ev = (d, f, a) => d.page.evaluate(f, a);
async function launch(name, home) {
  fs.mkdirSync(home, { recursive: true });
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), SHARIK_PROFILE: name, SHARIK_DEBUG: '1', SHARIK_FAKE_MEDIA: '1', SHARIK_TEST_NET: '1' } });
  const page = await app.firstWindow();
  page.on('pageerror', e => { failures++; console.log(`FAIL [${name} pageerror]`, e.stack || e.message); });
  await page.waitForLoadState('domcontentloaded');
  return { app, page, name, home };
}
const quit = async d => { const done = new Promise(r => d.app.once('close', r)); await d.app.evaluate(({ app }) => app.quit()).catch(() => {}); await done; };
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
const myId = d => ev(d, () => window.__sharik.core.myId);
const NAME = 'vdraft';
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-vdraft-'));
  let A, B; const all = () => [A, B].filter(Boolean);
  try {
    [A, B] = await Promise.all([launch('a', path.join(base, 'a')), launch('b', path.join(base, 'b'))]);
    await Promise.all([onboard(A, 'صالح'), onboard(B, 'باسم')]); await pair(A, B, 'باسم');
    const b = await myId(B), a = await myId(A);
    const voices = d => ev(d, () => window.__sharik.S.messages.all().then(l => l.filter(m => m.kind === 'voice' && m.state !== 'receiving').length));
    const kept = () => ev(A, b => window.__sharik.S.blobs.get('vdraft:' + b).then(x => !!x), b);
    const ans = async yes => { await A.page.waitForSelector(yes ? '#cfmok' : '#cfmno'); await A.page.click(yes ? '#cfmok' : '#cfmno'); await A.page.waitForSelector('.askov', { state: 'detached' }); };
    const mic = '.composer .sendbtn';
    const record = async ms => { await A.page.click(mic); await A.page.waitForSelector('#recend'); await sleep(ms); };

    // ---- the choices
    const r = await (await A.page.$(mic)).boundingBox();
    await A.page.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await A.page.mouse.down(); await A.page.waitForSelector('#recsheet'); await A.page.mouse.up();
    check('a long press shows the switches, all on', await A.page.isChecked('#recclean') && await A.page.isChecked('#recdirect') && await A.page.isChecked('#recnext') && (await A.page.$$('#recsheet [role=switch]')).length === 3);
    await A.page.screenshot({ path: path.join(OUT, 'vdraft-sheet.png') });
    await A.page.click('#recdirect'); check('"send directly" turned off and kept', await ev(A, () => localStorage.getItem('sharik.dev.voiceDirect')) === 'off' && await ev(A, () => localStorage.getItem('sharik.dev.msgClean')) !== 'off');
    await ev(A, () => window.__sharikBack()); check('Back closes it, nothing was recorded', !(await A.page.$('#recsheet')) && !(await A.page.$('.recbar')));

    // ---- recorded, heard, not sent
    await record(1800); await A.page.click('#recend'); await A.page.waitForSelector('.vdraft');
    check('it waits, nothing is sent', await voices(A) === 0 && await kept());
    await A.page.screenshot({ path: path.join(OUT, 'vdraft-wait.png') });
    await A.page.click('.vdraft .play');
    check('it plays', await waitFor(async () => (await A.page.$$('.vdraft .wave i.on')).length > 3, 6000));
    await A.page.click('.vdraft .vdel'); await ans(false); check('deleting it is asked first; no: it stays', !!(await A.page.$('.vdraft')) && await kept());
    await A.page.reload(); await A.page.waitForSelector('#list .row'); await A.page.locator('#list .row', { hasText: 'باسم' }).first().click();
    check('the app closed and opened: still there', !!(await A.page.waitForSelector('.vdraft', { timeout: 5000 }).catch(() => null)));
    await waitFor(() => ev(A, b => window.__sharik.core.isOnline(b), b), 30000);
    await A.page.click('.vdraft .vsend');
    check('sent: B has it', await waitFor(async () => await voices(B) === 1, 20000));
    check('once, and no longer waiting', await voices(A) === 1 && !(await A.page.$('.vdraft')) && !(await kept()));
    const dur = await ev(B, () => window.__sharik.S.messages.all().then(l => l.find(m => m.kind === 'voice').file.dur)); check('its length is right', dur >= 2 && dur <= 3, String(dur));

    // ---- deleting
    await record(1300); await A.page.click('#recdel'); const t1 = await A.page.textContent('#rectime'); await sleep(1500);
    check('asked while recording: the recording waits', (await A.page.textContent('#rectime')) === t1); await ans(false);
    check('no: it goes on', await waitFor(async () => (await A.page.textContent('#rectime')) !== t1, 4000));
    await A.page.click('#recdel'); await ans(true); check('yes: gone, nothing kept or sent', await waitFor(async () => !(await A.page.$('.recbar')), 3000) && !(await kept()) && await voices(A) === 1);
    await record(1300); await A.page.click('#recend'); await A.page.waitForSelector('.vdraft'); await A.page.click('.vdraft .vdel'); await ans(true);
    check('an unsent one deleted, once asked', await waitFor(async () => !(await A.page.$('.vdraft')), 3000) && !(await kept()) && await voices(A) === 1);

    // ---- in a game
    await A.page.click('#gamebtn'); await A.page.click('#gpick-ttt .gmain'); await B.page.waitForSelector('#gameaccept', { timeout: 10000 }); await B.page.click('#gameaccept');
    await waitFor(() => ev(A, () => window.__sharik.games.s.step === 'playing'));
    const bar = await A.page.isVisible('#gvoice'), go = bar ? '#gvoice' : '#gcsend';
    await A.page.click(go); await A.page.waitForSelector('#gvdel'); await sleep(1400); await A.page.click('#gvdel'); await ans(false); check('in a game: asked too, and it goes on', await A.page.isVisible('#gvdel'));
    await A.page.click(go); const box = bar ? '.gcommwrap .vdraft' : '.gcdraft .vdraft'; await A.page.waitForSelector(box);
    await A.page.screenshot({ path: path.join(OUT, 'vdraft-game.png') });
    check('in a game: heard first too', await voices(A) === 1); await A.page.click(box + ' .vsend');
    check('and sent from there', await waitFor(async () => await voices(B) === 2, 20000) && !(await A.page.$('.vdraft')));
    await A.page.click('#gameclose'); if (await A.page.$('#cfmok')) await ans(true); await waitFor(() => ev(A, () => !window.__sharik.games.s));

    // ---- Settings, and back to sending directly
    await A.page.click('button.chip:last-of-type'); await A.page.click('[data-sec=sounds]'); await A.page.waitForSelector('#voiceset');
    check('the same switch in Settings, off', !(await A.page.isChecked('#msgdirect'))); await A.page.locator('#msgdirect').scrollIntoViewIfNeeded(); await A.page.screenshot({ path: path.join(OUT, 'vdraft-set.png') }); await A.page.click('#msgdirect');
    await ev(A, () => { window.__sharikBack(); window.__sharikBack(); });
    await record(1300); await A.page.click('#recend'); check('on again: sent as soon as it ends', await waitFor(async () => await voices(B) === 3, 20000) && !(await A.page.$('.vdraft')));
  } catch (e) { console.log('ERR', e.stack); failures++; for (const d of all()) await d.page.screenshot({ path: path.join(OUT, NAME + '-err-' + d.name + '.png') }).catch(() => {}); }
  finally { for (const d of all()) await quit(d).catch(() => {}); fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }); }
  console.log(failures ? failures + ' FAILED' : 'ALL OK'); process.exit(failures ? 1 : 0);
})();
