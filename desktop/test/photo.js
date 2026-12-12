// Pictures on a computer: the bubble as wide as the picture, a picture slid with the mouse replies or shares (never sent
// again), and the viewer shows the whole picture at first, zooms with the wheel and is dragged to look around.
// node test/photo.js <desktop dir> <output dir> [picture]
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const DESK = process.argv[2], OUT = process.argv[3], PIC = process.argv[4] || path.join(OUT, '..', 'big.png');
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
let fails = 0;
const check = (what, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + what + (ok || !more ? '' : ' — ' + more)); if (!ok) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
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
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-photo-'));
  const A = await launch('a', path.join(base, 'a')), B = await launch('b', path.join(base, 'b'));
  const P = A.page, count = () => P.evaluate(() => document.querySelectorAll('#msgs .msg').length);
  try {
    await onboard(A, 'PhotoA'); await onboard(B, 'PhotoB');
    await P.click('.me .iconbtn.primary');
    const btn = P.locator('.dev', { hasText: 'PhotoB' }).locator('button'); await btn.waitFor({ timeout: 20000 }); await btn.click();
    await Promise.all([P.waitForSelector('#paircode', { timeout: 20000 }), B.page.waitForSelector('#paircode', { timeout: 20000 })]);
    await P.click('#pairok'); await B.page.click('#pairok'); await P.waitForSelector('.composer');
    await P.setInputFiles('.composer input[type=file]', { name: 'wide.png', mimeType: 'image/png', buffer: fs.readFileSync(PIC) });
    await P.waitForSelector('.bubble.media img.photo'); await P.waitForFunction(() => { const i = document.querySelector('img.photo'); return i && i.complete && i.naturalWidth > 0; }); await sleep(600);
    const fit = await P.evaluate(() => { const i = document.querySelector('img.photo'), b = i.closest('.bubble'); return { img: Math.round(i.getBoundingClientRect().width), bubble: Math.round(b.getBoundingClientRect().width) }; });
    check('the bubble is as wide as its picture', fit.bubble - fit.img <= 12 && fit.img > 200, JSON.stringify(fit));
    await P.screenshot({ path: path.join(OUT, 'photo-bubble.png') });
    const n0 = await count();
    const box = await (await P.$('img.photo')).boundingBox(), cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    const slide = async dx => { await P.mouse.move(cx, cy); await P.mouse.down(); for (let i = 1; i <= 8; i++) { await P.mouse.move(cx + dx * i / 8, cy + 2); await sleep(20); } await P.mouse.up(); await sleep(700); };
    await slide(-140);
    check('slid with the mouse to one side: nothing sent again', await count() === n0);
    check('…and no viewer opened by the same press', !(await P.$('.viewer')));
    const opened = await P.evaluate(() => !!document.querySelector('.dialog, .sheet, #menu')); check('…it offers to share it', opened); if (opened) await P.evaluate(() => window.__sharikBack()); await sleep(300);
    console.log('open after closing:', await P.evaluate(() => [...document.querySelectorAll('.dialog, .sheet, #menu, .layer')].map(e => e.className).join()));
    await slide(140); await P.screenshot({ path: path.join(OUT, 'photo-slide.png') });
    check('to the other side: a reply to it', await P.isVisible('#replybar') && await count() === n0, 'share opened: ' + opened);
    await P.evaluate(() => document.querySelector('#replyclose').click());
    // a picture of the app dragged by the browser's own way and dropped on the chat
    const dropped = await P.evaluate(async () => { const i = document.querySelector('img.photo'); const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(64)], 'x.png', { type: 'image/png' }));
      i.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt })); document.querySelector('#msgs').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })); return true; });
    await sleep(800); check('a picture dragged within the app is not sent as a new file', dropped && await count() === n0);
    // the viewer
    await P.click('img.photo'); await P.waitForSelector('.viewer .vstage img'); await sleep(400);
    const whole = () => P.evaluate(() => { const s = document.querySelector('.vstage').getBoundingClientRect(), i = document.querySelector('.vstage img').getBoundingClientRect(); return { inside: i.left >= s.left - 1 && i.right <= s.right + 1 && i.top >= s.top - 1 && i.bottom <= s.bottom + 1, big: Math.max(i.width / s.width, i.height / s.height), zoomed: document.querySelector('.vstage').classList.contains('zoomed') }; });
    let w = await whole(); check('the viewer shows the whole picture at first, filling the screen', w.inside && w.big > 0.9 && !w.zoomed, JSON.stringify(w));
    await P.screenshot({ path: path.join(OUT, 'photo-viewer.png') });
    const s = await (await P.$('.vstage')).boundingBox(); await P.mouse.move(s.x + s.width / 2, s.y + s.height / 2);
    await P.mouse.wheel(0, -120); await sleep(200); await P.mouse.wheel(0, -120); await sleep(300);
    w = await whole(); check('the wheel zooms in, with no Ctrl', w.zoomed && !w.inside, JSON.stringify(w));
    const before = await P.evaluate(() => [document.querySelector('.vstage').scrollLeft, document.querySelector('.vstage').scrollTop]);
    await P.mouse.down(); await P.mouse.move(s.x + s.width / 2 - 150, s.y + s.height / 2 - 100, { steps: 6 }); await P.mouse.up(); await sleep(200);
    const after = await P.evaluate(() => [document.querySelector('.vstage').scrollLeft, document.querySelector('.vstage').scrollTop]);
    check('dragged to look around', after[0] !== before[0] || after[1] !== before[1], JSON.stringify([before, after]));
    for (let i = 0; i < 4; i++) { await P.mouse.wheel(0, 120); await sleep(150); }
    w = await whole(); check('and the wheel back gives the whole picture again', !w.zoomed && w.inside, JSON.stringify(w));
  } catch (e) { console.log('ERR', e.stack); fails++; }
  finally { for (const d of [A, B]) await d.app.evaluate(({ app }) => app.exit(0)).catch(() => {}); await sleep(300); try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }); } catch (e) {} }
  console.log(fails ? `\n${fails} FAILED` : '\nALL OK'); process.exit(fails ? 1 : 0);
})();
