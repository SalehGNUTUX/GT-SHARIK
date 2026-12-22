// Phone-width check: a file with a very long name must not make anything wider than the screen.
// node test/narrow.js <desktop dir> <output dir>
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const DESK = process.argv[2], OUT = process.argv[3];
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
const W = 360, H = 780;

async function launch(name, home) {
  fs.mkdirSync(home, { recursive: true });
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DOWNLOAD_DIR: path.join(home, 'Downloads'), SHARIK_PROFILE: name, SHARIK_DEBUG: '1', SHARIK_TEST_NET: '1' } });
  const page = await app.firstWindow();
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
// widest element compared with the screen
const overflow = page => page.evaluate(() => {
  const w = document.documentElement.clientWidth; let worst = null;
  for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect();
    if (r.width && (r.right > w + 1 || r.left < -1)) { const o = Math.max(r.right - w, -r.left); if (!worst || o > worst.o) worst = { o: Math.round(o), el: el.tagName + '.' + el.className }; }
  }
  return { screen: w, scrollWidth: document.documentElement.scrollWidth, worst };
});

(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-narrow-'));
  const A = await launch('a', path.join(base, 'a')), B = await launch('b', path.join(base, 'b'));
  try {
    await onboard(A, 'صالح'); await onboard(B, 'TestB-7q');
    await A.page.click('.me .iconbtn.primary');
    const btn = A.page.locator('.dev', { hasText: 'TestB-7q' }).locator('button'); await btn.waitFor({ timeout: 20000 }); await btn.click();
    await Promise.all([A.page.waitForSelector('#paircode', { timeout: 20000 }), B.page.waitForSelector('#paircode', { timeout: 20000 })]);
    await A.page.click('#pairok'); await B.page.click('#pairok');
    await A.page.waitForSelector('.head'); await B.page.waitForSelector('.head');
    const long = 'GT-SIRM_سورة_الصافات_تلاوة_كاملة_بصوت_القارئ_مع_الترجمة_2026-12-03_00-35_نسخة_عالية_الجودة_جدا.mp4';
    await B.page.setInputFiles('.composer input[type=file]', { name: long, mimeType: 'video/mp4', buffer: Buffer.alloc(200000, 7) });
    await A.page.waitForSelector('.filecard, .mbox', { timeout: 30000 });
    await A.page.waitForTimeout(1500);
    { const rolled = await A.page.evaluate(() => { const b = document.querySelector('.mbox .rollt, .filecard .rollt'); return b ? [b.classList.contains('roll'), getComputedStyle(b.firstElementChild).animationName] : null; }); console.log((rolled && rolled[0] && rolled[1] === 'rollt' ? 'OK  ' : 'FAIL') + ' a long name moves to show the whole of it — ' + JSON.stringify(rolled)); if (!(rolled && rolled[0])) process.exitCode = 1; }
    // a real phone screen: mobile viewport, so a too-wide element widens the whole layout as on Android
    const cdp = await A.page.context().newCDPSession(A.page);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: true });
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await A.page.waitForTimeout(400);
    console.log('chat open  :', JSON.stringify(await overflow(A.page)));
    await A.page.screenshot({ path: path.join(OUT, 'narrow-chat.png') });
    await A.page.keyboard.press('Escape');
    await A.page.evaluate(() => window.__sharikBack && window.__sharikBack());
    await A.page.waitForTimeout(400);
    console.log('chat list  :', JSON.stringify(await overflow(A.page)));
    await A.page.screenshot({ path: path.join(OUT, 'narrow-list.png') });
    // every window, at phone width
    const dialogs = {
      settings: () => A.page.click('button.chip:last-of-type'),
      add: () => A.page.click('.me .iconbtn.primary'),
      group: () => A.page.click('.me .iconbtn:not(.primary)'),
      info: async () => { await A.page.locator('.row', { hasText: 'TestB-7q' }).first().click(); await A.page.waitForSelector('.head'); await A.page.click('.head .mid'); },
    };
    for (const [name, open] of Object.entries(dialogs)) {
      await open(); await A.page.waitForSelector('.dialog', { timeout: 5000 }); await A.page.waitForTimeout(350);
      console.log(('dialog ' + name).padEnd(11) + ':', JSON.stringify(await overflow(A.page)));
      await A.page.screenshot({ path: path.join(OUT, 'narrow-' + name + '.png') });
      await A.page.evaluate(() => window.__sharikBack()); await A.page.waitForTimeout(250);
      await A.page.evaluate(() => window.__sharikBack()); await A.page.waitForTimeout(250);
    }
    // the Back key: one step at a time up to the main page, then it says so (false) and the phone's shell asks for a second press
    const back = () => A.page.evaluate(() => window.__sharikBack()), seen = q => A.page.locator(q).first().isVisible();
    const ok = (n, c) => { console.log((c ? 'ok   ' : 'FAIL ') + n); if (!c) process.exitCode = 1; };
    while (await back()) await A.page.waitForTimeout(150);
    ok('back: on the main page nothing is left, with a text to say', await seen('#list') && !(await back()) && (await A.page.evaluate(() => window.__sharikExitText())).length > 5);
    await A.page.click('button.chip:last-of-type'); await A.page.click('.tile[data-sec="devices"]'); await A.page.click('#linknew'); await A.page.waitForSelector('#linkgo');
    ok('back: from a window inside a section to the section', await back() && !(await seen('#linkgo')) && await seen('#linknew'));
    ok('back: from the section to the settings', await back() && await seen('.tile[data-sec="devices"]'));
    ok('back: from the settings to the main page', await back() && !(await A.page.$('.dialog')) && !(await back()));
    await A.page.locator('.row', { hasText: 'TestB-7q' }).first().click(); await A.page.click('#emobtn'); await A.page.waitForSelector('.emowrap *');
    ok('back: the emoji panel first, then the chat', await back() && !(await A.page.$('.emowrap *')) && !!(await A.page.$('.composer')) && await back() && await seen('#list') && !(await back()));
    await A.page.locator('.row', { hasText: 'TestB-7q' }).first().click(); await A.page.waitForSelector('.hacts button');
    await B.page.evaluate(() => { const b = document.querySelector('.hacts button'); b.click(); });
    await A.page.waitForSelector('#callaccept', { timeout: 20000 });
    ok('back: a ringing call stays, the chat behind it too', !(await back()) && await seen('#callaccept') && !!(await A.page.$('.composer')));
    await A.page.click('#callaccept'); await A.page.waitForSelector('#callmin', { timeout: 20000 });
    ok('back: in a call it becomes the small bar, the chat stays', await back() && !(await A.page.$('.callscreen')) && !!(await A.page.$('.callpill')) && !!(await A.page.$('.composer')));
    ok('back: then the chat, then the main page', await back() && !(await back()) && !!(await A.page.$('.callpill')));
  } finally { for (const d of [A, B]) await d.app.evaluate(({ app }) => app.exit(0)).catch(() => {}); fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); }
})().catch(e => { console.log('ERR', e.message); process.exit(1); });
