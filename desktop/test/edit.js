// Editing a text already sent: from its menu, in the same box, seen changed on both sides with "edited"; only one's own
// texts, only for a day; a change sent by someone else for a message not theirs is refused.
// node test/edit.js <desktop dir> <output dir>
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
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-edit-'));
  const A = await launch('a', path.join(base, 'a')), B = await launch('b', path.join(base, 'b'));
  const P = A.page, Q = B.page;
  try {
    await onboard(A, 'EditA'); await onboard(B, 'EditB');
    await P.click('.me .iconbtn.primary');
    const btn = P.locator('.dev', { hasText: 'EditB' }).locator('button'); await btn.waitFor({ timeout: 20000 }); await btn.click();
    await Promise.all([P.waitForSelector('#paircode', { timeout: 20000 }), Q.waitForSelector('#paircode', { timeout: 20000 })]);
    await P.click('#pairok'); await Q.click('#pairok'); await P.waitForSelector('.composer'); await Q.waitForSelector('.composer');
    await P.fill('.composer textarea', 'موعدنا الساعة خمسة'); await P.keyboard.press('Enter');
    await Q.waitForSelector('.msg.in >> text=موعدنا الساعة خمسة');
    await Q.fill('.composer textarea', 'حسناً'); await Q.keyboard.press('Enter'); await P.waitForSelector('.msg.in >> text=حسناً');
    await P.fill('.composer textarea', 'مسودة لم تُرسل');
    await P.click('.msg.out .bubble', { button: 'right' }); await P.waitForSelector('#menu');
    check('my own text: "edit" is in its menu', await P.locator('#menu button', { hasText: 'تعديل الرسالة' }).count() === 1);
    await P.locator('#menu button', { hasText: 'تعديل الرسالة' }).click();
    check('it opens in the box, as it was, with a bar saying so', await P.isVisible('#editbar') && await P.inputValue('.composer textarea') === 'موعدنا الساعة خمسة');
    await P.keyboard.press('Escape'); await sleep(200);
    check('Escape leaves it as it was, and the draft comes back', !(await P.$('#editbar')) && await P.inputValue('.composer textarea') === 'مسودة لم تُرسل');
    await P.click('.msg.out .bubble', { button: 'right' }); await P.locator('#menu button', { hasText: 'تعديل الرسالة' }).click();
    await P.fill('.composer textarea', 'موعدنا الساعة ستة'); await P.screenshot({ path: path.join(OUT, 'edit-bar.png') }); await P.keyboard.press('Enter'); await sleep(300);
    check('saved: changed here, marked "edited", the draft back in the box', /موعدنا الساعة ستة/.test(await P.textContent('.msg.out .bubble')) && /معدّلة/.test(await P.textContent('.msg.out .bubble')) && await P.inputValue('.composer textarea') === 'مسودة لم تُرسل' && (await P.$$('.msg.out')).length === 1);
    check('…and on the other side', await waitFor(async () => { const x = await Q.textContent('#msgs'); return /موعدنا الساعة ستة/.test(x) && /معدّلة/.test(x) && !/خمسة/.test(x); }));
    await Q.screenshot({ path: path.join(OUT, 'edit-other.png') });
    await P.click('.msg.in .bubble', { button: 'right' }); await P.waitForSelector('#menu');
    check('not someone else\'s message', await P.locator('#menu button', { hasText: 'تعديل الرسالة' }).count() === 0); if (await P.$('#menu')) await P.keyboard.press('Escape');
    const ids = await P.evaluate(async () => { const c = window.__sharik.core; const l = await (await import('./js/store.js')).messages.chat([...c.contacts.keys()][0], 50); return { mine: l.find(m => m.from === c.myId && m.kind === 'text').id, theirs: l.find(m => m.from !== c.myId).id }; });
    check('a day later it can no longer be changed', await P.evaluate(async id => { const c = window.__sharik.core, m = await (await import('./js/store.js')).messages.get(id); return c.editable(m) && !c.editable({ ...m, ts: Date.now() - 25 * 3600000 }) && !c.editable({ ...m, kind: 'image' }); }, ids.mine));
    // B sends a change for A's message, and for its own one with a forged chat
    await Q.evaluate(([mine, aId]) => { const c = window.__sharik.core; c.sendTo(aId, { t: 'edit', id: mine, text: 'تغيير مزوّر', at: Date.now() + 5000 }); }, [ids.mine, await P.evaluate(() => window.__sharik.core.myId)]);
    await sleep(1200);
    check('a change from someone else for my message is refused', !/مزوّر/.test(await P.textContent('#msgs')) && /موعدنا الساعة ستة/.test(await P.textContent('#msgs')));
    await Q.evaluate(([theirs, aId]) => window.__sharik.core.sendTo(aId, { t: 'edit', id: theirs, text: 'x'.repeat(9000), at: Date.now() + 5000 }), [ids.theirs, await P.evaluate(() => window.__sharik.core.myId)]);
    await sleep(800); check('one too long is refused too', /حسناً/.test(await P.textContent('#msgs')));
    await Q.evaluate(async () => { const c = window.__sharik.core, l = await (await import('./js/store.js')).messages.chat([...c.contacts.keys()][0], 50); await c.editText(l.find(m => m.from === c.myId).id, 'حسناً، اتفقنا'); });
    check('the other side edits its own: seen here', await waitFor(async () => /حسناً، اتفقنا/.test(await P.textContent('#msgs'))));
  } catch (e) { console.log('ERR', e.stack); fails++; }
  finally { for (const d of [A, B]) await d.app.evaluate(({ app }) => app.exit(0)).catch(() => {}); await sleep(300); try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }); } catch (e) {} }
  console.log(fails ? `\n${fails} FAILED` : '\nALL OK'); process.exit(fails ? 1 : 0);
})();
