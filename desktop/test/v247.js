// 2.4.7: the composer in two rows, the large writing field, Markdown (off unless turned on, its help, its tools, a safe
// drawing), and the camera: a one-tap video button, no grey frame, dragging the panel up.
// node test/v247.js <desktop dir> <output dir>
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const DESK = process.argv[2], OUT = process.argv[3];
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
let fails = 0;
const check = (what, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + what + (ok || !more ? '' : ' — ' + more)); if (!ok) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function launch(name, home) {
  fs.mkdirSync(home, { recursive: true });
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), SHARIK_PROFILE: name, SHARIK_DEBUG: '1', SHARIK_FAKE_MEDIA: '1', SHARIK_TEST_NET: '1' } });
  const page = await app.firstWindow(); await page.waitForLoadState('domcontentloaded');
  await page.setViewportSize({ width: 1280, height: 860 }).catch(() => {});
  page.on('pageerror', e => { console.log('pageerror', name, e.message); fails++; });
  await page.evaluate(() => { document.hasFocus = () => true; });
  return { app, page, home };
}
async function onboard(d, nm) {
  await d.page.waitForSelector('.onboard input[type=text]'); await d.page.fill('.onboard input[type=text]', nm);
  await d.page.click('.onboard .avgrid button:nth-child(3)'); await d.page.click('.onboard .btn.primary'); await d.page.waitForSelector('#list');
}
const lastMsgs = (page, n) => page.evaluate(n => [...document.querySelectorAll('#msgs .msg')].slice(-n).map(m => ({
  photo: !!m.querySelector('img.photo'), video: !!m.querySelector('.mbox'), text: (m.querySelector('.bubble .txt, .bubble .text') || {}).textContent || m.querySelector('.bubble')?.innerText || '' })), n);
const camLive = page => page.waitForFunction(() => { const v = document.querySelector('#msheet .mscamv'); return v && v.readyState >= 2 && v.videoWidth > 0; }, null, { timeout: 20000 }).then(() => true, () => false);
const box = async (page, sel) => (await page.$(sel)).boundingBox();
const lastIn = page => page.evaluate(() => { const m = [...document.querySelectorAll('#msgs .msg.in')].pop(); const t = m && m.querySelector('.bubble .text'); return t ? { md: t.classList.contains('md'), html: t.innerHTML, text: t.textContent, tags: [...t.querySelectorAll('*')].map(e => e.tagName.toLowerCase()) } : null; });
async function sendAndGet(P, Q, txt, viaButton = true) {
  const n = await Q.evaluate(() => document.querySelectorAll('#msgs .msg.in').length);
  await P.fill('.composer textarea', txt);
  if (viaButton) await P.click('.composer .sendbtn'); else await P.press('.composer textarea', 'Enter');
  await Q.waitForFunction(n => document.querySelectorAll('#msgs .msg.in').length > n, n, { timeout: 30000 }).catch(() => {});
  await sleep(300);
  return lastIn(Q);
}

(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-v247-'));
  const A = await launch('a', path.join(base, 'a')), B = await launch('b', path.join(base, 'b'));
  const P = A.page, Q = B.page;
  try {
    await onboard(A, 'MdA'); await onboard(B, 'MdB');
    await P.click('.me .iconbtn.primary');
    const btn = P.locator('.dev', { hasText: 'MdB' }).locator('button'); await btn.waitFor({ timeout: 20000 }); await btn.click();
    await Promise.all([P.waitForSelector('#paircode', { timeout: 20000 }), Q.waitForSelector('#paircode', { timeout: 20000 })]);
    await P.click('#pairok'); await Q.click('#pairok'); await P.waitForSelector('.composer');
    await Q.waitForSelector('#list .row'); await Q.click('#list .row'); await Q.waitForSelector('.composer');

    // ---------------------------------------------------------------- the composer in two rows
    const ta = await box(P, '.composer textarea'), send = await box(P, '.composer .sendbtn');
    const tools = await Promise.all(['#attachbtn', '#cambtn', '#emobtn', '#mdbtn'].map(s => P.$(s).then(e => e && e.boundingBox())));
    check('the box and its send/record button share the top row', Math.abs((ta.y + ta.height) - (send.y + send.height)) < 12, JSON.stringify([ta, send]));
    check('attach, camera, emoji and MD in a row under it', tools.every(b => b && b.y > ta.y + ta.height - 2) && Math.max(...tools.map(b => b.y)) - Math.min(...tools.map(b => b.y)) < 10, JSON.stringify(tools));
    await P.screenshot({ path: path.join(OUT, 'v247-composer.png') });

    // ---------------------------------------------------------------- Markdown: off unless turned on
    check('Markdown is off at first', await P.getAttribute('#mdbtn', 'aria-pressed') === 'false');
    let got = await sendAndGet(P, Q, '**ليس غامقاً** كما كُتب', false);
    check('off: the message goes as written, marks and all', got && !got.md && got.text === '**ليس غامقاً** كما كُتب' && !got.tags.includes('strong'), JSON.stringify(got));
    // held: the basics
    await P.click('#mdbtn', { button: 'right' });
    check('a long press on MD shows the basics', await P.waitForSelector('#mdhelp .mdhrow', { timeout: 5000 }).then(() => true, () => false));
    check('…each written and as it shows', await P.evaluate(() => { const r = document.querySelectorAll('#mdhelp .mdhrow'); return r.length >= 8 && !!document.querySelector('#mdhelp .mdgives strong') && !!document.querySelector('#mdhelp .mdgives em'); }));
    check('…and the long press did not turn it on', await P.getAttribute('#mdbtn', 'aria-pressed') === 'false');
    await P.screenshot({ path: path.join(OUT, 'v247-mdhelp.png') });
    await P.keyboard.press('Escape'); await P.evaluate(() => { const o = document.querySelector('#overlay'); if (o) o.click(); }); await sleep(300);
    await P.click('#mdbtn');
    check('a tap turns it on', await P.getAttribute('#mdbtn', 'aria-pressed') === 'true');
    got = await sendAndGet(P, Q, '# عنوان\n**غامق** و *مائل* و ~~مشطوب~~ و `كود`\n- أول\n- ثان\n> اقتباس\n[الموقع](https://example.org/x)', false);
    check('on: the other side sees it formatted', got && got.md && ['div', 'strong', 'em', 'del', 'code', 'ul', 'li', 'blockquote', 'a'].every(t => got.tags.includes(t)), JSON.stringify(got && got.tags));
    check('…the link is a checked link of the app', await Q.evaluate(() => { const a = [...document.querySelectorAll('#msgs .msg.in .text.md a')].pop(); return !!a && a.classList.contains('mlink') && a.getAttribute('href') === 'https://example.org/x'; }));
    got = await sendAndGet(P, Q, '<img src=x onerror="window.__pwn=1"> [x](javascript:window.__pwn=2) <script>window.__pwn=3</script> **ok**', false);
    check('…HTML in it stays text, a javascript: link is no link', got && got.md && !got.tags.includes('img') && !got.tags.includes('script') && !got.tags.includes('a') && got.tags.includes('strong') && got.text.includes('<img src=x'), JSON.stringify(got));
    check('…and nothing of it ran', await Q.evaluate(() => !window.__pwn));
    check('the chat list shows it without the marks', await Q.waitForFunction(() => { const r = document.querySelector('#list .row .prev .pt'); return r && /ok$/.test(r.textContent) && !/\*\*/.test(r.textContent); }, null, { timeout: 5000 }).then(() => true, () => false));
    await Q.screenshot({ path: path.join(OUT, 'v247-md-in.png') });

    // ---------------------------------------------------------------- the large field and its tools
    await P.click('#tasize');
    check('the size button makes the field large', await P.evaluate(() => document.querySelector('.composer').classList.contains('big')));
    const big = await box(P, '.composer textarea');
    check('…a square place to write', big.height > 150 && big.height > ta.height * 3, JSON.stringify(big));
    check('…with the Markdown tools (it is on)', await P.isVisible('#mdbar') && await P.isVisible('#mdb'));
    await P.fill('.composer textarea', 'كلمة');
    await P.evaluate(() => { const t = document.querySelector('.composer textarea'); t.focus(); t.setSelectionRange(0, t.value.length); });
    await P.click('#mdb');
    check('B puts the chosen words in bold marks', await P.inputValue('.composer textarea') === '**كلمة**', await P.inputValue('.composer textarea'));
    await P.press('.composer textarea', 'End'); await P.press('.composer textarea', 'Enter');
    check('in the large field Enter is a new line, not a send', /\n$/.test(await P.inputValue('.composer textarea')) && await P.evaluate(() => document.querySelector('.composer').classList.contains('big')));
    await P.type('.composer textarea', 'سطر');
    await P.click('#mdul');
    check('the list tool starts the line with a mark', /\n- سطر$/.test(await P.inputValue('.composer textarea')), JSON.stringify(await P.inputValue('.composer textarea')));
    await P.click('#mdpreview');
    check('preview shows it as it will look', await P.waitForSelector('#mdprev:not([hidden]) strong', { timeout: 3000 }).then(() => true, () => false) && await P.evaluate(() => !!document.querySelector('#mdprev li')));
    await P.screenshot({ path: path.join(OUT, 'v247-big.png') });
    await P.click('#mdpreview');
    check('…and back to writing', await P.isVisible('.composer textarea'));
    const n1 = await Q.evaluate(() => document.querySelectorAll('#msgs .msg.in').length);
    await P.click('.composer .sendbtn');
    await Q.waitForFunction(n => document.querySelectorAll('#msgs .msg.in').length > n, n1, { timeout: 30000 }).catch(() => {});
    await sleep(300); got = await lastIn(Q);
    check('the button sends it, formatted', got && got.md && got.tags.includes('strong') && got.tags.includes('li'), JSON.stringify(got));
    check('…and the field is small again', await P.evaluate(() => !document.querySelector('.composer').classList.contains('big')));
    await P.click('#tasize'); await P.click('#tasize');
    check('the size button makes it small again', await P.evaluate(() => !document.querySelector('.composer').classList.contains('big')));
    await P.click('#mdbtn');
    check('MD tapped again: off', await P.getAttribute('#mdbtn', 'aria-pressed') === 'false');
    await P.click('#tasize');
    check('…the large field without the tools then', !(await P.isVisible('#mdbar')));
    await P.click('#tasize');
    // kept after a restart of the panel: the choice is the person's
    check('the choice stays (stored on this device)', await P.evaluate(() => localStorage.getItem('sharik.md') === '0'));

    // ---------------------------------------------------------------- the camera
    await P.click('#cambtn');
    await P.waitForSelector('#msheet', { timeout: 5000 });
    check('no grey frame: the camera is hidden until its picture', await P.evaluate(() => { const v = document.querySelector('#msheet .mscamv'); return getComputedStyle(v).opacity === '0' || v.classList.contains('live'); }));
    check('…and shown once it plays', await camLive(P) && await P.waitForFunction(() => document.querySelector('#msheet .mscamv.live'), null, { timeout: 5000 }).then(() => true, () => false));
    check('a separate button records a video with one tap', await P.isVisible('#msvid'));
    await P.click('#msvid');
    check('…tapped: it records, with its time', await P.waitForSelector('#msheet .msrec:not([hidden])', { timeout: 5000 }).then(() => true, () => false) && await P.getAttribute('#msvid', 'aria-pressed') === 'true');
    await sleep(2000);
    await P.click('#msvid');
    check('…tapped again: the video to look at', await P.waitForSelector('#msreview video.msview', { timeout: 10000 }).then(() => true, () => false));
    await P.click('#msback'); await camLive(P);
    // the round button still does both
    await P.click('#msshutter');
    check('the round button still takes a photo with a tap', await P.waitForSelector('#msreview img.msview', { timeout: 8000 }).then(() => true, () => false));
    await P.click('#msback'); await camLive(P);
    // dragging the panel up, with a finger
    const pb = await box(P, '#msheet .mspanel');
    const cdp = await P.context().newCDPSession(P);
    const x = pb.x + pb.width / 2, y = pb.y + Math.min(60, pb.height / 2);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let k = 1; k <= 8; k++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + k * 2, y: y - k * 22 }] }); await sleep(16); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    check('a finger dragging the panel up shows all the photos', await P.waitForFunction(() => document.querySelector('#msheet.full'), null, { timeout: 3000 }).then(() => true, () => false));
    check('…and the camera stops then', await P.evaluate(() => !document.querySelector('#msheet .mscamv').srcObject));
    await P.screenshot({ path: path.join(OUT, 'v247-full.png') });
    const pf = await box(P, '#msheet .mspanel');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: pf.y + 40 }] });
    for (let k = 1; k <= 8; k++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: pf.y + 40 + k * 22 }] }); await sleep(16); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    check('dragging down gives the camera back', await P.waitForFunction(() => !document.querySelector('#msheet.full'), null, { timeout: 3000 }).then(() => true, () => false) && await camLive(P));
    // a sideways swipe stays a scroll, not a drag
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let k = 1; k <= 8; k++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - k * 25, y: y - k * 3 }] }); await sleep(16); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(400);
    check('a sideways swipe does not open the full list', await P.evaluate(() => !document.querySelector('#msheet.full')));
    await P.click('#msclose');
  } catch (e) { console.log('ERR', e.stack || e); fails++; }
  finally {
    await A.app.close().catch(() => {}); await B.app.close().catch(() => {});
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
  console.log(fails ? fails + ' FAILED' : 'ALL OK');
  process.exit(fails ? 1 : 0);
})();
