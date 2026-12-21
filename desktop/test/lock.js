// The app's lock: nothing to see or do behind it, calls and messages still arrive, wrong tries wait.
// node test/lock.js <desktop dir> <output dir>
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const DESK = process.argv[2], OUT = process.argv[3];
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (what, ok, extra = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + what + (extra ? ' — ' + extra : '')); if (!ok) fails++; };
const waitFor = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn().catch(() => false)) return true; await sleep(150); } return false; };

async function launch(name, home, extra = {}) {
  fs.mkdirSync(home, { recursive: true });
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DOWNLOAD_DIR: path.join(home, 'Downloads'), SHARIK_PROFILE: name, SHARIK_DEBUG: '1', SHARIK_TEST_NET: '1', SHARIK_FAKE_MEDIA: '1', ...extra } });
  const page = await app.firstWindow();
  page.on('pageerror', e => { console.log(`[${name} pageerror]`, e.message); fails++; });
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

(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-lock-'));
  let A = await launch('a', path.join(base, 'a')); const B = await launch('b', path.join(base, 'b'));
  try {
    await onboard(A, 'TestA-lk'); await onboard(B, 'TestB-lk');
    await A.page.click('.me .iconbtn.primary');
    const btn = A.page.locator('.dev', { hasText: 'TestB-lk' }).locator('button'); await btn.waitFor({ timeout: 20000 }); await btn.click();
    await Promise.all([A, B].map(d => d.page.waitForSelector('#paircode', { timeout: 20000 })));
    await A.page.click('#pairok'); await B.page.click('#pairok');
    await A.page.waitForSelector('.head'); await B.page.waitForSelector('.head');
    const ev = (d, f, a) => d.page.evaluate(f, a);
    const aId = await ev(B, () => [...window.__sharik.core.contacts.keys()][0]), bId = await ev(A, () => [...window.__sharik.core.contacts.keys()][0]);
    const sec = async () => { await A.page.click('.bar .chip:last-of-type'); await A.page.click('[data-sec=privacy]'); await A.page.waitForSelector('#lockset'); };
    const L = () => ev(A, () => ({ on: window.__sharik.lock.on, locked: window.__sharik.lock.locked, n: window.__sharik.lock.rec && window.__sharik.lock.rec.n }));
    const open = async pw => { await A.page.fill('#lockpw', pw); await A.page.press('#lockpw', 'Enter'); await waitFor(() => ev(A, () => !document.querySelector('#lockgo') || !document.querySelector('#lockgo').disabled || window.__sharik.lock.wait() > 0), 8000); };

    console.log('\n1. turning it on');
    check('off until the person turns it on', !(await L()).on && !(await A.page.$('#locknow')));
    for (const st of ['ok', 'none', 'weak', 'no']) {      // a phone: the fingerprint is spoken of before the lock is on, with the reason when it cannot be used
      await ev(A, st => { window.__sharik.native.bio = { state: async () => st, enable: async () => 'ok', ask: async () => 'cancel', forget() {} }; }, st);
      await sec(); await sleep(100); const said = await A.page.textContent('#lockbiorow'); await A.page.click('.dialog header .iconbtn:last-of-type');
      check('before the lock is on, the fingerprint is spoken of: ' + st, said.length > 20, said);
    }
    await ev(A, () => { window.__sharik.native.bio = null; });
    await sec(); await A.page.click('#lockset-on');
    await A.page.fill('#locknew', 'abc');
    const eye = '.pwf:has(#locknew) .pweye'; await A.page.click(eye);
    check('the password can be looked at, and hidden again', await A.page.getAttribute('#locknew', 'type') === 'text' && await (async () => { await A.page.click(eye); return await A.page.getAttribute('#locknew', 'type') === 'password'; })());
    await A.page.fill('#locknew', '12'); await A.page.fill('#lockagain', '12'); await A.page.click('#locksave'); await sleep(200);
    check('too short: refused', !(await L()).on);
    await A.page.fill('#locknew', 'سرّي-2468'); await A.page.fill('#lockagain', 'سرّي-2469'); await A.page.click('#locksave'); await sleep(200);
    check('two different ones: refused', !(await L()).on);
    await A.page.fill('#lockagain', 'سرّي-2468'); await A.page.click('#locksave');
    check('the same twice: on', await waitFor(async () => (await L()).on)); await sleep(300);
    await A.page.screenshot({ path: path.join(OUT, 'lock-set.png') });
    const kept = await ev(A, async () => JSON.stringify(await window.__sharik.S.kv.get('lock')));
    check('the password itself is not kept', !kept.includes('2468'), kept.slice(0, 120));

    console.log('\n2. behind the lock');
    await ev(A, () => window.__sharikBack()); await ev(A, () => window.__sharikBack());
    if (!(await A.page.$('.head'))) await A.page.locator('.row').first().click();
    await A.page.click('.bar .chip:last-of-type');
    check('the settings ask for it at every entry', await A.page.isVisible('#lock[data-kind=gate]') && !(await A.page.$('[data-sec=privacy]')) && !(await L()).locked);
    await A.page.screenshot({ path: path.join(OUT, 'lock-gate.png') });
    await open('خطأ-خطأ'); check('a wrong one does not open them', !(await A.page.$('[data-sec=privacy]')) && await A.page.isVisible('#lock'));
    await A.page.click('#lockcancel'); check('given up: back in the app, no settings', !(await A.page.$('#lock')) && !(await A.page.$('#overlay')));
    await A.page.click('.bar .chip:last-of-type'); await open('سرّي-2468');
    check('the right one opens them', await waitFor(async () => !!(await A.page.$('[data-sec=privacy]'))));
    await A.page.click('[data-sec=privacy]'); check('moving inside them does not ask again', !(await A.page.$('#lock')) && !!(await A.page.waitForSelector('#lockset')));
    await A.page.click('#lockchange'); await A.page.fill('#lockold', 'غلط-غلط'); await A.page.fill('#locknew', 'جديدة-1357'); await A.page.fill('#lockagain', 'جديدة-1357'); await A.page.click('#locksave'); await sleep(1200);
    check('changing it needs the old one', await ev(A, () => window.__sharik.lock.check('سرّي-2468')) === 'ok');
    await A.page.fill('#lockold', 'سرّي-2468'); await A.page.fill('#lockagain', 'جديدة-1358'); await A.page.click('#locksave'); await sleep(300);
    check('and the new one twice the same', await ev(A, () => window.__sharik.lock.check('سرّي-2468')) === 'ok');
    await A.page.fill('#lockagain', 'جديدة-1357'); await A.page.click('#locksave'); await waitFor(async () => !(await A.page.$('#locknew')));
    check('changed: the new one works, the old one does not', await ev(A, async () => [await window.__sharik.lock.check('سرّي-2468'), await window.__sharik.lock.check('جديدة-1357')].join()) === 'wrong,ok');
    // what the lock guards (2.4.0): opening the app, the settings, deleting — each on its own
    await waitFor(() => A.page.isVisible('#lockdels'), 5000);
    check('three switches: opening and the settings on, deleting off at first', await A.page.isChecked('#lockopen') && await A.page.isChecked('#locksettings') && !(await A.page.isChecked('#lockdels')));
    await A.page.screenshot({ path: path.join(OUT, 'lock-guards.png') });
    await A.page.click('#lockdels'); await A.page.click('#locksettings');
    check('switched: kept', await waitFor(() => ev(A, () => { const r = window.__sharik.lock.rec; return r.dels === true && r.settings === false; })));
    await ev(A, () => window.__sharikBack()); await ev(A, () => window.__sharikBack()); await sleep(300);
    await A.page.click('.bar .chip:last-of-type');
    check('the settings no longer ask', await waitFor(async () => !!(await A.page.$('[data-sec=privacy]')), 4000) && !(await A.page.$('#lock')));
    await ev(A, () => window.__sharikBack()); await sleep(300);
    let gd = ev(A, () => window.__sharik.ask('?', { guard: true }));
    await A.page.click('#cfmok');
    check('deleting: the lock asks after the yes', await waitFor(() => A.page.isVisible('#lock[data-kind=gate]'), 4000));
    await A.page.click('#lockcancel');
    check('…given up: nothing deleted', (await gd) === false);
    gd = ev(A, () => window.__sharik.ask('?', { guard: true }));
    await A.page.click('#cfmok'); await A.page.waitForSelector('#lock[data-kind=gate]'); await open('جديدة-1357');
    check('…shown: deleted', (await gd) === true);
    await ev(A, () => window.__sharik.lock.option('open', false)); await ev(A, () => window.__sharik.lockNow()); await sleep(300);
    check('opening not guarded: "lock now" does nothing', !(await L()).locked && !(await A.page.$('#lock')));
    await ev(A, async () => { const l = window.__sharik.lock; await l.option('open', true); await l.option('settings', true); await l.option('dels', false); });
    await A.page.click('.bar .chip:last-of-type'); await open('جديدة-1357'); await waitFor(async () => !!(await A.page.$('[data-sec=privacy]')));
    await A.page.click('[data-sec=privacy]'); await A.page.waitForSelector('#lockset');
    // a fingerprint (the phone's part imitated)
    await ev(A, async () => { const n = window.__sharik.native; window.__bio = 'cancel'; window.__asked = 0; n.bio = { state: async () => 'ok', enable: async () => 'ok', ask: async () => { window.__asked++; return window.__bio; }, forget() { window.__forgot = true; } }; });
    await A.page.click('#lockchange'); await A.page.click('#lockback'); await A.page.waitForSelector('#lockbioon');
    check('turning the fingerprint on is advised, in plain sight', await A.page.isVisible('#lockbioadd')); await A.page.screenshot({ path: path.join(OUT, 'lock-advice.png') });
    await A.page.click('#lockbioadd');
    check('the fingerprint is offered where there is one, off at first, and can be turned on', await waitFor(() => ev(A, () => window.__sharik.lock.rec.bio === true && document.querySelector('#lockbioon').checked)));
    await A.page.click('.dialog header .iconbtn:last-of-type'); await ev(A, () => window.__sharik.lockNow()); await sleep(300);
    check('locked: the fingerprint is asked by itself; refused: still locked, the password remains', await ev(A, () => window.__asked === 1) && (await L()).locked && await A.page.isVisible('#lockpw'));
    await ev(A, () => { window.__bio = 'ok'; }); await A.page.click('#lockbio'); check('accepted: opened', await waitFor(async () => !(await L()).locked));
    // forgotten: the fingerprint, then a new password
    await ev(A, () => { window.__bio = 'cancel'; window.__sharik.lockNow(); }); await sleep(400);
    await A.page.click('#lockforgot'); await sleep(300);
    check('forgotten, the fingerprint refused: no new password, still locked', (await L()).locked && !(await A.page.$('#lockpw1')) && await A.page.isVisible('#lockpw'));
    await ev(A, () => { window.__bio = 'ok'; }); await A.page.click('#lockforgot'); await A.page.waitForSelector('#lockpw1');
    check('the fingerprint given: a new password is asked, the app still behind the lock', (await L()).locked && await ev(A, () => document.querySelector('#root').inert && document.querySelector('#lock').dataset.kind === 'reset'));
    await A.page.screenshot({ path: path.join(OUT, 'lock-reset.png') });
    await ev(A, () => window.__sharikBack()); check('Back gives that up: the lock again', (await L()).locked && !(await A.page.$('#lockpw1')) && await A.page.isVisible('#lockpw'));
    await A.page.click('#lockforgot'); await A.page.waitForSelector('#lockpw1');
    await A.page.fill('#lockpw1', 'منسية-9753'); await A.page.fill('#lockpw2', 'منسية-9754'); await A.page.click('#locknewgo'); await sleep(200);
    check('twice the same, or it is not taken', (await L()).locked && await ev(A, () => window.__sharik.lock.check('جديدة-1357')) === 'ok');
    await A.page.click('#lockcancel'); await A.page.click('#lockforgot'); await A.page.waitForSelector('#lockpw1');
    await ev(A, () => { const D = Date.now; window.__D = D; Date.now = () => D() + 130000; }); await A.page.fill('#lockpw1', 'منسية-9753'); await A.page.fill('#lockpw2', 'منسية-9753');
    await ev(A, () => document.querySelector('#locknewgo')?.click()); await sleep(1200); await ev(A, () => { Date.now = window.__D; });
    check('left for more than two minutes: the fingerprint is needed again', (await L()).locked && !(await A.page.$('#lockpw1')) && await ev(A, () => window.__sharik.lock.check('جديدة-1357')) === 'ok');
    await ev(A, async () => { const r = window.__sharik.lock.rec; r.n = 6; r.at = Date.now(); r.until = r.at + 60000; });
    await A.page.click('#lockforgot'); await A.page.waitForSelector('#lockpw1'); await A.page.fill('#lockpw1', 'منسية-9753'); await A.page.fill('#lockpw2', 'منسية-9753'); await A.page.click('#locknewgo');
    check('set: opened, the new one works, the forgotten one does not, the fingerprint stays on', await waitFor(async () => !(await L()).locked) && await ev(A, async () => [await window.__sharik.lock.check('جديدة-1357'), await window.__sharik.lock.check('منسية-9753'), window.__sharik.lock.rec.bio].join()) === 'wrong,ok,true');
    // the same from "change" in the settings
    await A.page.click('.bar .chip:last-of-type'); await A.page.waitForSelector('[data-sec=privacy]'); await A.page.click('[data-sec=privacy]'); await A.page.click('#lockchange'); await A.page.click('#lockforgot2');
    check('in the settings too: the fingerprint in place of the old password', await waitFor(async () => !(await A.page.$('#lockold')) && !!(await A.page.$('#locknew'))));
    await A.page.fill('#locknew', 'جديدة-1357'); await A.page.fill('#lockagain', 'جديدة-1357'); await A.page.click('#locksave');
    check('and changed', await waitFor(() => ev(A, async () => await window.__sharik.lock.check('جديدة-1357') === 'ok')));
    await A.page.click('.dialog header .iconbtn:last-of-type');
    await ev(A, () => { window.__bio = 'changed'; window.__sharik.lockNow(); }); await sleep(400);
    check('fingerprints changed on the phone: only the password opens', (await L()).locked && await ev(A, () => window.__sharik.lock.rec.bio === false && !document.querySelector('#lockbio') && !document.querySelector('#lockforgot')));
    await open('جديدة-1357');
    check('opened by the password with the fingerprint off: it is advised', !!(await A.page.waitForSelector('#biogo', { timeout: 5000 }).catch(() => null))); await A.page.screenshot({ path: path.join(OUT, 'lock-tip.png') });
    await A.page.click('#biolater'); await ev(A, () => window.__sharik.lockNow()); await open('جديدة-1357'); await sleep(500);
    check('once, not every time', !(await L()).locked && !(await A.page.$('#biogo')));
    await ev(A, async () => { await window.__sharik.lock.set('سرّي-2468'); window.__sharik.native.bio = null; });
    await waitFor(async () => !(await L()).locked);
    await A.page.waitForSelector('.head');
    await A.page.click('#locknow'); await A.page.waitForSelector('#lock');
    const seen = () => ev(A, () => [...document.querySelectorAll('#root *, #modals *, #game *')].filter(e => e.checkVisibility({ opacityProperty: true, visibilityProperty: true })).length);
    check('nothing of the app is visible', (await seen()) === 0, String(await seen()));
    check('nor reachable with the keyboard', await ev(A, () => { document.querySelector('#root button').focus(); return !document.querySelector('#root').contains(document.activeElement); }));
    await A.page.screenshot({ path: path.join(OUT, 'lock-screen.png') });
    await ev(A, () => { window.__said = []; const n = window.__sharik.native; n.popup = null; n.attention = (a, b) => window.__said.push(a + ' | ' + b); });
    await ev(B, id => window.__sharik.core.sendText(id, 'نص-سرّي-جداً'), aId);
    check('a message still arrives', await waitFor(() => ev(A, async id => (await window.__sharik.S.messages.chat(id, 50)).some(m => m.text === 'نص-سرّي-جداً'), bId)));
    await sleep(800);
    const said = await ev(A, () => window.__said.join(' ; '));
    check('its alert names the sender, not the words', said.includes('TestB-lk') && !said.includes('سرّي'), said);
    check('and it is not marked as read', !(await ev(B, async id => JSON.stringify((await window.__sharik.S.messages.chat(id, 50)).find(m => m.text === 'نص-سرّي-جداً')), aId)).includes('"read"'));
    check('the Back key and a notification button do not pass it', await ev(A, id => { window.__sharikBack(); window.__sharikAct('open:' + id); return window.__sharik.lock.locked && !!document.querySelector('#lock.front'); }, bId));
    await A.page.click('#lockcancel');

    console.log('\n3. a call while locked');
    await ev(B, id => { window.__sharik.calls.start(id, false); }, aId);
    await A.page.waitForSelector('#callaccept', { timeout: 15000 });
    check('it rings, above the lock', await A.page.isVisible('#callaccept'));
    await A.page.click('#callaccept'); await sleep(500);
    check('answering asks for the password', (await ev(A, () => window.__sharik.calls.call.step)) === 'ringing' && await A.page.isVisible('#lockpw'));
    await A.page.screenshot({ path: path.join(OUT, 'lock-call.png') });
    await open('خطأ-خطأ'); await sleep(200);
    check('a wrong one does not answer', (await ev(A, () => window.__sharik.calls.call.step)) === 'ringing' && (await L()).locked);
    await open('سرّي-2468');
    check('the right one answers', await waitFor(() => ev(A, () => window.__sharik.calls.call && window.__sharik.calls.call.step === 'live')) && !(await L()).locked);
    await ev(A, () => window.__sharik.lockNow()); await sleep(300);
    check('locked during the call: the call goes on and can be ended', (await ev(A, () => window.__sharik.calls.call.step)) === 'live' && (await seen()) === 0 && await A.page.isVisible('#callend'));
    await A.page.click('#callmin'); await sleep(300); check('making it small asks for the password', await A.page.isVisible('#lock.front')); await A.page.click('#lockcancel');
    await A.page.click('#callend'); await sleep(500);
    await ev(A, () => window.__sharik.lock.option('calls', true));
    await ev(B, id => { window.__sharik.calls.start(id, false); }, aId);
    await A.page.waitForSelector('#callaccept', { timeout: 15000 }); await A.page.click('#callaccept');
    check('with “answer without the password”: it answers, the chats stay locked', await waitFor(() => ev(A, () => window.__sharik.calls.call && window.__sharik.calls.call.step === 'live')) && (await L()).locked && (await seen()) === 0);
    await A.page.click('#callend'); await sleep(400);
    await open('سرّي-2468'); check('opened again: the message is now read', !(await L()).locked && await waitFor(() => ev(B, async id => JSON.stringify((await window.__sharik.S.messages.chat(id, 50)).find(m => m.text === 'نص-سرّي-جداً')).includes('read'), aId), 6000));

    console.log('\n4. leaving the app, and wrong tries');
    await ev(A, () => window.__sharik.lock.option('after', 0));
    await A.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
    check('put away: locked at once', await waitFor(async () => (await L()).locked, 5000));
    await A.app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; w.restore(); w.show(); }); await sleep(500);
    for (let i = 0; i < 5; i++) { await open('غلط' + i); await sleep(150); }
    check('five wrong ones: it must wait', await A.page.isDisabled('#lockgo') && (await ev(A, () => window.__sharik.lock.wait())) > 40, await A.page.textContent('#lockmsg'));
    check('the right one is not even looked at meanwhile', (await ev(A, () => window.__sharik.lock.check('سرّي-2468'))) === 'wait');
    await A.page.screenshot({ path: path.join(OUT, 'lock-wait.png') });
    check('the clock turned back does not help', await ev(A, () => { const D = Date.now; Date.now = () => D() - 7200000; const w = window.__sharik.lock.wait(); Date.now = D; return w > 30; }));
    await ev(A, async () => { const r = window.__sharik.lock.rec; r.at = Date.now(); r.until = r.at + 60000; await window.__sharik.S.kv.set('lock', r); });
    await sleep(500);
    await A.app.evaluate(({ app }) => app.quit()).catch(() => {}); await sleep(1500);
    A = await launch('a', path.join(base, 'a'));
    await A.page.waitForSelector('#lock', { timeout: 10000 });
    check('started again: locked, and still waiting', (await L()).locked && (await ev(A, () => window.__sharik.lock.wait())) > 0 && (await seen()) === 0);
    await ev(A, async () => { const r = window.__sharik.lock.rec; r.until = 0; await window.__sharik.S.kv.set('lock', r); });
    await waitFor(() => A.page.isEnabled('#lockgo')); await open('سرّي-2468'); check('after the wait: the right one opens', await waitFor(async () => !(await L()).locked, 5000));

    console.log('\n5. turning it off');
    await A.page.click('.bar .chip:last-of-type'); await open('سرّي-2468'); await A.page.click('[data-sec=privacy]'); await A.page.waitForSelector('#lockset'); await A.page.click('#lockset-off'); await A.page.fill('#lockold', 'غلط'); await A.page.click('#lockoffgo'); await sleep(1200);
    check('not without the password', (await L()).on);
    await A.page.fill('#lockold', 'سرّي-2468'); await A.page.click('#lockoffgo'); check('with it: off', await waitFor(async () => !(await L()).on, 5000));

    console.log('\n6. a pattern in place of the password');
    // the mouse joins the dots of the pad; '0'..'8', row by row
    const draw = async (id, seq) => {
      await A.page.waitForSelector(id + ':not(.off)', { timeout: 8000 }); await A.page.locator(id).scrollIntoViewIfNeeded();
      const b = await A.page.locator(id + ' svg').boundingBox(), at = i => [b.x + b.width * (1 + 2 * (i % 3)) / 6, b.y + b.height * (1 + 2 * Math.floor(i / 3)) / 6];
      await A.page.mouse.move(...at(Number(seq[0]))); await A.page.mouse.down(); for (const c of seq.slice(1)) await A.page.mouse.move(...at(Number(c)), { steps: 8 });
      if (draw.shot) { await A.page.screenshot({ path: path.join(OUT, draw.shot) }); draw.shot = ''; }
      await A.page.mouse.up(); await sleep(150);
    };
    const is = v => ev(A, v => window.__sharik.lock.check(v), v);
    await A.page.click('#lockset-on'); await A.page.click('#locknewkind-pattern');
    await draw('#lockpatnew', '012'); check('three dots are too few', !(await L()).on && (await A.page.textContent('#lockset .lockmsg')).length > 3);
    await draw('#lockpatnew', '01258'); await draw('#lockpatnew', '01254'); check('two different ones: refused, from the start again', !(await L()).on && (await A.page.textContent('#lockset .lockmsg')).length > 3);
    draw.shot = 'pattern-set.png'; await draw('#lockpatnew', '01258'); await draw('#lockpatnew', '01258');
    check('the same twice: on', await waitFor(async () => (await L()).on) && await ev(A, () => window.__sharik.lock.rec.kind === 'pattern'));
    check('the pattern itself is not kept', !(await ev(A, async () => JSON.stringify(await window.__sharik.S.kv.get('lock')))).includes('01258'));
    await A.page.click('.dialog header .iconbtn:last-of-type'); await ev(A, () => window.__sharik.lockNow());
    check('locked: the pad, no password field', !!(await A.page.$('#lock .pattern')) && !(await A.page.$('#lock input')));
    await draw('#lockpw', '01'); check('a slip of the finger is not counted as a try', (await L()).n === 0);
    draw.shot = 'pattern-lock.png'; await draw('#lockpw', '0367'); check('a wrong one does not open', await waitFor(async () => (await L()).n === 1) && (await L()).locked);
    await draw('#lockpw', '01258'); check('the right one opens', await waitFor(async () => !(await L()).locked));
    await ev(A, () => window.__sharik.lockNow()); await sleep(200); await A.page.focus('#lockpw'); for (const k of '12369') await A.page.keyboard.press(k); await A.page.keyboard.press('Enter');
    check('and with the keys 1 to 9', await waitFor(async () => !(await L()).locked));
    await A.page.click('.bar .chip:last-of-type'); check('the settings ask for the pattern', await A.page.isVisible('#lock[data-kind=gate] .pattern')); await draw('#lockpw', '01258');
    await A.page.click('[data-sec=privacy]'); await A.page.click('#lockchange'); await draw('#lockold', '0367'); await sleep(900); check('changing it needs the old one', !!(await A.page.$('#lockold')) && !(await A.page.$('#lockpatnew')));
    await draw('#lockold', '01258'); await A.page.waitForSelector('#lockpatnew'); await draw('#lockpatnew', '0268'); await draw('#lockpatnew', '0268');      // 0→2 passes over 1, 2→6 over 4, 6→8 over 7
    check('changed; a dot passed over is taken too', await waitFor(async () => await is('0124678') === 'ok'));
    await ev(A, async () => { const n = window.__sharik.native; window.__bio = 'ok'; n.bio = { state: async () => 'ok', enable: async () => 'ok', ask: async () => window.__bio, forget() { window.__forgot = 2; } }; await window.__sharik.lock.option('bio', true); window.__bio = 'cancel'; window.__sharik.lockNow(); }); await sleep(300);
    await ev(A, () => { window.__bio = 'ok'; }); await A.page.click('#lockforgot'); await A.page.waitForSelector('#lockpat1'); await A.page.screenshot({ path: path.join(OUT, 'pattern-reset.png') });
    await draw('#lockpat1', '0147'); await draw('#lockpat1', '0147');
    check('forgotten: the fingerprint, then a new pattern', await waitFor(async () => !(await L()).locked) && await is('0124678') === 'wrong' && await is('0147') === 'ok');
    await ev(A, () => { window.__bio = 'cancel'; window.__sharik.lockNow(); }); await sleep(300); await ev(A, () => { window.__bio = 'ok'; }); await A.page.click('#lockforgot'); await A.page.click('#lockkind-pw');
    await A.page.fill('#lockpw1', 'كلمة-8642'); await A.page.fill('#lockpw2', 'كلمة-8642'); await A.page.click('#locknewgo');
    check('or a password in its place', await waitFor(async () => !(await L()).locked) && await ev(A, () => window.__sharik.lock.rec.kind === 'pw') && await is('كلمة-8642') === 'ok');
    // the sensor waited for in silence (2.0): no window over the pattern
    await ev(A, async () => { await window.__sharik.lock.set('0147', 'pattern'); const n = window.__sharik.native; window.__asked = 0; window.__stopped = 0;
      n.bio = { state: async () => 'ok', enable: async () => 'ok', ask: async () => { window.__asked++; return 'cancel'; }, forget() {}, listen: () => new Promise(r => { window.__fin = r; }), stop() { window.__stopped++; if (window.__fin) window.__fin('cancel'); }, onMiss(f) { window.__miss = f; } };
      await window.__sharik.lock.option('bio', true); window.__sharik.lockNow(); }); await sleep(500);
    const fpAt = () => ev(A, () => { const f = document.querySelector('#lockbio'), p = document.querySelector('#lockpw'); if (!f || !p) return null; const a = f.getBoundingClientRect(), b = p.getBoundingClientRect(); return { listen: f.classList.contains('listen'), tap: f.classList.contains('tap'), below: a.top >= b.bottom, low: a.bottom > innerHeight * 0.75, asked: window.__asked }; });
    let q = await fpAt(); check('the sensor waits, no window over the pattern: the fingerprint blinks at the bottom', !!q && q.listen && q.below && q.low && q.asked === 0, JSON.stringify(q));
    await A.page.screenshot({ path: path.join(OUT, 'lock-fp.png') });
    await ev(A, () => window.__miss()); check('a strange finger: said, the pattern still there', await ev(A, () => document.querySelector('#lockbio').classList.contains('miss') && !!document.querySelector('#lockmsg').textContent && !!document.querySelector('#lockpw')));
    await draw('#lockpw', '0147'); check('the pattern opens meanwhile, and the sensor is let go', await waitFor(async () => !(await L()).locked) && await ev(A, () => window.__stopped >= 1));
    await ev(A, () => window.__sharik.lockNow()); await sleep(400); await ev(A, () => window.__fin('ok'));
    check('or the finger opens it, with no tap', await waitFor(async () => !(await L()).locked));
    await ev(A, () => window.__sharik.lockNow()); await sleep(400); await ev(A, () => window.__fin('prompt')); await sleep(300);
    q = await fpAt(); check('a phone that reads the finger only in its own window: not opened unasked, a tap opens it', !!q && q.tap && q.asked === 0, JSON.stringify(q));
    await A.page.click('#lockbio'); check('…once tapped', await waitFor(() => ev(A, () => window.__asked === 1)));
    await ev(A, async () => { await window.__sharik.lock.set('0147', 'pattern'); window.__sharik.native.bio = null; window.__sharik.lock.option('after', 5); window.__sharik.lockNow(); });
    for (let i = 0; i < 5; i++) { await draw('#lockpw', '0367'); await waitFor(async () => (await L()).n === i + 1); await sleep(700); }
    check('five wrong ones: it must wait, the pad does not take a drawing', (await ev(A, () => window.__sharik.lock.wait())) > 30 && await A.page.isVisible('#lockpw.off') && await is('0147') === 'wait');
  } catch (e) { console.log('ERR', e.stack); fails++; }
  finally { for (const d of [A, B]) await d.app.evaluate(({ app }) => app.exit(0)).catch(() => {}); await sleep(300); try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }); } catch (e) {} }
  console.log(fails ? `\n${fails} FAILED` : '\nALL OK'); process.exit(fails ? 1 : 0);
})();
