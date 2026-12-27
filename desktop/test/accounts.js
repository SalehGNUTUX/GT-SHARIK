// Several accounts on one computer: added from the settings, each in a database of its own, switched from the menu by
// the name, each behind its own lock; one account's contacts and chats are never seen in another; deleting one leaves
// the others. node test/accounts.js <desktop dir> <output dir>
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
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-acct-'));
  const A = await launch('a', path.join(base, 'a')), B = await launch('b', path.join(base, 'b'));
  const P = A.page, Q = B.page;
  const dbs = () => P.evaluate(async () => (await indexedDB.databases()).map(d => d.name).filter(n => /^sharik/.test(n)).sort());
  const name = () => P.textContent('#me .who b');
  try {
    await onboard(A, 'الأول'); await onboard(B, 'صديق');
    // the first account: a contact, a chat, a lock
    await P.click('.me .iconbtn.primary');
    const btn = P.locator('.dev', { hasText: 'صديق' }).locator('button'); await btn.waitFor({ timeout: 20000 }); await btn.click();
    await Promise.all([P.waitForSelector('#paircode', { timeout: 20000 }), Q.waitForSelector('#paircode', { timeout: 20000 })]);
    await P.click('#pairok'); await Q.click('#pairok'); await P.waitForSelector('.composer');
    await P.fill('.composer textarea', 'رسالة من الحساب الأول'); await P.keyboard.press('Enter'); await Q.waitForSelector('.msg.in >> text=رسالة من الحساب الأول');
    await P.evaluate(() => window.__sharik.lock.set('first-pass-1'));
    check('one account: the arrow menu is there (2.5.4), with no other account in it', !!(await P.$('#acctbtn')));
    // add a second one from the settings (the lock asks first)
    await P.evaluate(() => window.__sharikBack()); await P.click('#me button:first-child');
    if (await P.$('#lockpw')) { await P.fill('#lockpw', 'first-pass-1'); await P.press('#lockpw', 'Enter'); }
    await P.waitForSelector('.tile[data-sec=accounts]'); await P.click('.tile[data-sec=accounts]'); await P.waitForSelector('#acctlist');
    check('the accounts section: this one, open', (await P.$$('#acctlist .dev')).length === 1 && /الأول/.test(await P.textContent('#acctlist .dev.cur')));
    await P.screenshot({ path: path.join(OUT, 'acct-section.png') });
    await P.click('#acctadd');
    await P.waitForSelector('.onboard input[type=text]', { timeout: 20000 });
    check('a new account starts empty, with a way to link it and a way back', await P.isVisible('#objoin') && /الأول/.test(await P.textContent('#obback')));
    await P.screenshot({ path: path.join(OUT, 'acct-new.png') });
    await onboard(A, 'الثاني');
    const two = await dbs();
    check('two databases, the first one as it was', two.length === 2 && two.includes('sharik'), JSON.stringify(two));
    check('the second account: nothing of the first (no contact, no chat, no lock)', await name() === 'الثاني' && await P.evaluate(() => window.__sharik.core.contacts.size === 0 && !window.__sharik.lock.on) && !/رسالة من الحساب الأول/.test(await P.textContent('#list')));
    check('a different identity', await P.evaluate(() => window.__sharik.core.myId) !== await Q.evaluate(() => [...window.__sharik.core.contacts.keys()][0]));
    // switch back by the menu: the first account's lock asks for its password
    await P.click('#acctbtn'); await P.waitForSelector('#menu');
    check('the switcher lists the other account by name', await P.locator('#menu button', { hasText: 'الأول' }).count() === 1);
    await P.screenshot({ path: path.join(OUT, 'acct-menu.png') });
    await P.locator('#menu button', { hasText: 'الأول' }).click();
    await P.waitForSelector('#lockpw', { timeout: 20000 });
    check('switched: the first account is behind its own lock', await P.evaluate(() => window.__sharik.lock.locked));
    await P.fill('#lockpw', 'wrong-pass-9'); await P.press('#lockpw', 'Enter'); await sleep(700);
    check('a wrong password does not open it', await P.evaluate(() => window.__sharik.lock.locked));
    await P.fill('#lockpw', 'first-pass-1'); await P.press('#lockpw', 'Enter');
    check('its password opens it: its contact and chat are there', await waitFor(async () => !(await P.evaluate(() => window.__sharik.lock.locked)) && await name() === 'الأول' && /صديق/.test(await P.textContent('#list'))));
    check('still connected to its contact', await waitFor(() => P.evaluate(() => { const c = window.__sharik.core; return c.isOnline([...c.contacts.keys()][0]); }), 20000));
    // the second account has no lock: opened at once; deleting it leaves the first
    await P.click('#acctbtn'); await P.locator('#menu button', { hasText: 'الثاني' }).click();
    await P.waitForFunction(() => document.querySelector('#me .who b') && document.querySelector('#me .who b').textContent === 'الثاني', null, { timeout: 20000 });
    check('an account without a lock opens straight away', !(await P.$('#lockpw')));
    await P.click('#me button:first-child'); await P.waitForSelector('.tile[data-sec=accounts]'); await P.click('.tile[data-sec=accounts]');
    check('two accounts listed, the other one closed', (await P.$$('#acctlist .dev')).length === 2 && !!(await P.$('#acctlist [data-go=main]')));
    await P.click('#acctdel'); await P.waitForSelector('#cfmok'); await P.screenshot({ path: path.join(OUT, 'acct-del.png') }); await P.click('#cfmok');
    await P.waitForSelector('#lockpw', { timeout: 20000 });
    check('deleted: back on the first account (its lock)', await P.evaluate(() => window.__sharik.lock.locked));
    const one = await dbs();
    check('its database is gone, the first one kept', one.length === 1 && one[0] === 'sharik', JSON.stringify(one));
    await P.fill('#lockpw', 'first-pass-1'); await P.press('#lockpw', 'Enter');
    check('the first account as it was, (the arrow stays: status, 2.5.4)', await waitFor(async () => await name() === 'الأول' && /صديق/.test(await P.textContent('#list'))));
    // a device with contacts cannot join another account, but can bring it in as a second account and go straight to linking
    await P.click('#me button:first-child');
    if (await P.$('#lockpw')) { await P.fill('#lockpw', 'first-pass-1'); await P.press('#lockpw', 'Enter'); }
    await P.waitForSelector('.tile[data-sec=devices]'); await P.click('.tile[data-sec=devices]'); await P.waitForSelector('#linkjoin');
    check('contacts here: joining is closed, a second account is offered', await P.isDisabled('#linkjoin') && await P.isVisible('#linkjoinacct'));
    await P.click('#linkjoinacct');
    check('the new account opens straight on the linking', await waitFor(() => P.evaluate(() => !!window.__sharik && !!window.__sharik.ui && window.__sharik.ui.dialog === 'linkjoin2').catch(() => false), 20000) && await P.evaluate(() => !window.__sharik.core.contacts.size));
    check('two accounts now, the first kept', await P.evaluate(() => JSON.parse(localStorage.getItem('sharik.accounts')).length) === 2);
  } catch (e) { console.log('ERR', e.stack); fails++; }
  finally { for (const d of [A, B]) await d.app.evaluate(({ app }) => app.exit(0)).catch(() => {}); await sleep(300); try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }); } catch (e) {} }
  console.log(fails ? `\n${fails} FAILED` : '\nALL OK'); process.exit(fails ? 1 : 0);
})();
