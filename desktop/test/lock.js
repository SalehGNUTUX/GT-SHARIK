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
    // a fingerprint (the phone's part imitated)
    await ev(A, async () => { const n = window.__sharik.native; window.__bio = 'cancel'; window.__asked = 0; n.bio = { state: async () => 'ok', enable: async () => 'ok', ask: async () => { window.__asked++; return window.__bio; }, forget() { window.__forgot = true; } }; });
    await A.page.click('#lockchange'); await A.page.click('#lockset .btn:not(.primary):last-of-type'); await A.page.waitForSelector('#lockbioon'); await A.page.click('#lockbioon');
    check('the fingerprint is offered where there is one, off at first, and can be turned on', await waitFor(() => ev(A, () => window.__sharik.lock.rec.bio === true && document.querySelector('#lockbioon').checked)));
    await A.page.click('.dialog header .iconbtn:last-of-type'); await ev(A, () => window.__sharik.lockNow()); await sleep(300);
    check('locked: the fingerprint is asked by itself; refused: still locked, the password remains', await ev(A, () => window.__asked === 1) && (await L()).locked && await A.page.isVisible('#lockpw'));
    await ev(A, () => { window.__bio = 'ok'; }); await A.page.click('#lockbio'); check('accepted: opened', await waitFor(async () => !(await L()).locked));
    await ev(A, () => { window.__bio = 'changed'; window.__sharik.lockNow(); }); await sleep(400);
    check('fingerprints changed on the phone: only the password opens', (await L()).locked && await ev(A, () => window.__sharik.lock.rec.bio === false && !document.querySelector('#lockbio')));
    await open('جديدة-1357'); await ev(A, async () => { await window.__sharik.lock.set('سرّي-2468'); window.__sharik.native.bio = null; });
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
  } catch (e) { console.log('ERR', e.stack); fails++; }
  finally { for (const d of [A, B]) await d.app.evaluate(({ app }) => app.exit(0)).catch(() => {}); await sleep(300); try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }); } catch (e) {} }
  console.log(fails ? `\n${fails} FAILED` : '\nALL OK'); process.exit(fails ? 1 : 0);
})();
