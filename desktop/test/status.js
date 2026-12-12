// The connection line (what the device is really on), the video call's buttons that go away, steering and pulling the
// cue in one hold, and quitting with the session.
// node test/status.js <desktop dir> <output dir>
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
async function phone(d, w = 360, h = 780) {
  const cdp = await d.page.context().newCDPSession(d.page);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true });
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  // not page.screenshot(): it would undo the phone-size window
  const shot = async ({ path: f }) => fs.writeFileSync(f, Buffer.from((await cdp.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  return { shot, touch, tap: async (x, y) => { await touch('touchStart', x, y); await sleep(40); await touch('touchEnd'); await sleep(120); } };
}

(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-status-')), netFile = path.join(base, 'net.json');
  const say = o => fs.writeFileSync(netFile, JSON.stringify({ lan: null, rssi: null, ip: null, cell: false, cellLevel: null, net: null, rtt: null, ...o }));
  say({ net: false });
  const A = await launch('a', path.join(base, 'a'), { SHARIK_NET_STATE: netFile }), B = await launch('b', path.join(base, 'b'));
  try {
    await onboard(A, 'صالح'); await onboard(B, 'TestB-st');
    const ph = await phone(A); await sleep(300);

    console.log('\n1. the connection line');
    const line = () => A.page.evaluate(() => { const e = document.querySelector('#netstate span'); return { k: e.dataset.net, l: e.dataset.level, c: e.className, text: e.textContent, wide: document.documentElement.scrollWidth }; });
    const is = (k, l) => waitFor(async () => { const x = await line(); return x.k === k && x.l === String(l); }, 11000);
    check('no network at all: it says so', await is('none', ''), JSON.stringify(await line()));
    await ph.shot({ path: path.join(OUT, 'st-none.png') });
    const W = { lan: 'wifi', ip: '192.168.1.7' };
    const states = [['wifi-off', 3, { ...W, rssi: -60, net: false }], ['wifi', 4, { ...W, rssi: -50, net: true, rtt: 60 }], ['wifi', 1, { ...W, ip: '192.168.1.9', rssi: -80, net: true, rtt: 60 }], ['wifi', 1, { ...W, ip: '192.168.1.8', rssi: -50, net: true, rtt: 900 }],
      ['wifi', 2, { ...W, rssi: -72, net: null }], ['cell', 3, { cell: true, cellLevel: 3, net: true }], ['cell-off', '', { cell: true, cellLevel: 3, net: false }], ['cable-off', '', { lan: 'cable', ip: '192.168.1.7', net: false }]];
    for (const [k, l, o] of states) { say(o); const ok = await is(k, l); const x = await line(); check(`${k} with level “${l}”`, ok && x.wide === 360, JSON.stringify(x)); await ph.shot({ path: path.join(OUT, `st-${k}-${l}.png`) });
      if (k === 'cell') { await A.page.click('#netstate'); await sleep(400); check('on mobile data nothing is said of Wi-Fi or a cable', !/واي فاي|سلكية|محلية/.test(await A.page.textContent('.dialog')), await A.page.textContent('#netrows')); await ph.shot({ path: path.join(OUT, 'st-cell-dialog.png') }); await A.page.evaluate(() => window.__sharikBack()); } }
    say({ ...W, rssi: -50, net: true, rtt: 88 }); await is('wifi', 4);
    await A.page.click('#netstate'); await A.page.waitForSelector('#netrows .netrow'); await sleep(300);
    check('the window says the network, the internet and the address', (await A.page.$$('#netrows .netrow')).length >= 3 && /192\.168\.1\.7/.test(await A.page.textContent('#netrows')));
    check('and how steady it is, measured a few times in a row', await waitFor(async () => /الاستقرار.*مستقر جداً/.test(await A.page.textContent('#netrows')) && !/يُقاس/.test(await A.page.textContent('#netrows')), 15000), await A.page.textContent('#netrows'));
    await ph.shot({ path: path.join(OUT, 'st-dialog.png') });
    const st = await A.page.evaluate(async () => { const { steadiness: f } = await import('./js/net-state.js');
      return [f({ rtts: [50, 52, 49, 51, 50] }), f({ rtts: [40, 160, 60, 300, 80] }), f({ rtts: [50, null, 55, null, 52, 60] }), f({ rssis: [-50, -70, -52, -71, -55] }), f({ rtts: [50, 50, 50], drops: 3 }), f({ rtts: [50] })].map(x => x && x.level); });
    check('steady, wavering, losing, a swinging signal, drops; nothing said too early', JSON.stringify(st) === '[4,1,2,2,2,null]', JSON.stringify(st));
    await A.page.evaluate(() => window.__sharikBack());

    console.log('\n2. the buttons of a video call');
    await A.page.click('.me .iconbtn.primary');
    const btn = A.page.locator('.dev', { hasText: 'TestB-st' }).locator('button'); await btn.waitFor({ timeout: 20000 }); await btn.click();
    await Promise.all([A, B].map(d => d.page.waitForSelector('#paircode', { timeout: 20000 })));
    await A.page.click('#pairok'); await B.page.click('#pairok');
    await A.page.waitForSelector('.head'); await B.page.waitForSelector('.head');
    await A.page.evaluate(() => { const s = window.__sharik; s.calls.start([...s.core.contacts.keys()][0], true); });
    await B.page.waitForSelector('#callacceptvideo', { timeout: 20000 }); await sleep(5500);
    check('an incoming call keeps its buttons', await B.page.isVisible('#callacceptvideo') && !(await B.page.$('.callscreen.bare')));
    if (fails) console.log(await B.page.evaluate(() => { const c = window.__sharik.calls.call; return JSON.stringify([c && c.step, document.querySelector('#call').textContent, document.querySelector('#toasts').textContent, document.querySelector('#list').textContent]); }));
    await B.page.click('#callacceptvideo');
    check('the call is live', await waitFor(() => A.page.evaluate(() => window.__sharik.calls.call.step === 'live')));
    const bare = d => d.page.evaluate(() => !!document.querySelector('.callscreen.bare'));
    await sleep(400); check('the buttons show when it goes live', !(await bare(A)));
    await ph.shot({ path: path.join(OUT, 'st-call-on.png') });
    const over = () => A.page.evaluate(() => { const p = document.querySelector('.pip').getBoundingClientRect(), c = document.querySelector('.callctl').getBoundingClientRect(); return p.bottom > c.top && p.top < c.bottom; });
    await A.page.evaluate(() => { const p = document.querySelector('.pip'); p.classList.remove('tl', 'tr', 'br'); p.classList.add('bl'); }); await sleep(500);
    check('the small view in a lower corner is above the buttons, not under them', !(await over()));
    check('they go by themselves', await waitFor(() => bare(A), 7000)); await sleep(500);
    check('and can not be pressed while away', !(await A.page.isVisible('#callend')));
    await ph.shot({ path: path.join(OUT, 'st-call-off.png') });
    await ph.tap(180, 300); check('a touch brings them back', !(await bare(A)) && await A.page.isVisible('#callend'));
    await ph.tap(180, 300); check('another sends them away', await bare(A));
    await ph.tap(180, 300);
    const mb = await (await A.page.$('#callmute')).boundingBox(); await ph.tap(mb.x + mb.width / 2, mb.y + mb.height / 2);
    check('a button works and keeps them a while', await A.page.evaluate(() => window.__sharik.calls.call.muted) && !(await bare(A)));
    await waitFor(() => bare(A), 7000); await sleep(400);
    check('muted: a small sign stays', await A.page.evaluate(() => getComputedStyle(document.querySelector('.mutedmark')).opacity) === '1');
    await B.page.mouse.move(300, 300); await B.page.mouse.move(320, 320); check('a mouse move brings them on the computer', !(await bare(B)));
    await B.page.click('#callend'); await waitFor(() => A.page.evaluate(() => !window.__sharik.calls.call));

    console.log('\n3. the cue: steering and pulling in one hold');
    await A.page.waitForSelector('#callend', { state: 'detached' }); await A.page.evaluate(() => window.__sharikBack()); await sleep(300);
    await A.page.click('#playalone'); await A.page.waitForSelector('#ailevel'); await A.page.click('#gpick-pool .gmain');
    const G = () => A.page.evaluate(() => { const s = window.__sharik.games.s; return s && s.st ? { n: s.st.n, turn: s.st.turn, mine: window.__sharik.games.myTurn(), over: s.st.over, last: s.st.last, bih: s.st.bih } : null; });
    check('a round starts', await waitFor(async () => { const g = await G(); return g && g.mine; }, 30000));
    await ph.shot({ path: path.join(OUT, 'st-pool0.png') }); await sleep(800);
    const geo = () => A.page.evaluate(() => { const c = document.querySelector('.pooltable canvas'), r = c.getBoundingClientRect(), v = c.__pool(); return { l: r.left, t: r.top, ...v }; });
    const scr = (g, x, y) => g.portrait ? [g.l + (y + g.F) * g.k, g.t + (g.W + g.F - x) * g.k] : [g.l + (x + g.F) * g.k, g.t + (y + g.F) * g.k];
    const at = (g, dist, turn = 0, side = 0) => { const a = Math.atan2(g.aim.y, g.aim.x) + turn; return scr(g, g.cue.x + Math.cos(a) * dist - Math.sin(a) * side, g.cue.y + Math.sin(a) * dist + Math.cos(a) * side); };
    const drag = async pts => { await ph.touch('touchStart', ...pts[0]); for (let i = 1; i < pts.length; i++) for (let j = 1; j <= 8; j++) { const [a, b] = [pts[i - 1], pts[i]]; await ph.touch('touchMove', a[0] + (b[0] - a[0]) * j / 8, a[1] + (b[1] - a[1]) * j / 8); await sleep(12); } };
    const angle = (a, b) => { let d = Math.atan2(b.aim.y, b.aim.x) - Math.atan2(a.aim.y, a.aim.x); while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
    let g0 = await geo(), n0 = (await G()).n;
    // by the stick: hold it behind the ball and go round
    await drag([at(g0, -420), at(g0, -420, 0.15), at(g0, -420, 0.3)]);
    let g1 = await geo();
    check('holding the stick itself and moving sideways turns the cue', Math.abs(angle(g0, g1) - 0.3) < 0.05, angle(g0, g1).toFixed(3) + ' of 0.300');
    await ph.touch('touchEnd'); await sleep(200);
    check('letting go after turning does not shoot', (await G()).n === n0 && (await geo()).power === 0);
    // in front: a finger aims, steers, and then pulls back, in one hold
    g0 = await geo();
    await drag([at(g0, 900), at(g0, 900, -0.1), at(g0, 900, -0.2), at(g0, 300, -0.2)]);
    g1 = await geo();
    check('from the front: it is steered, then pulled, in one hold', Math.abs(angle(g0, g1) + 0.2) < 0.05 && g1.power > 12, `${angle(g0, g1).toFixed(3)} of -0.200, power ${g1.power}`);
    await ph.shot({ path: path.join(OUT, 'st-pool.png') });
    { const a = at(g0, 300, -0.2), b = at(g0, 1000, -0.2); for (let j = 1; j <= 10; j++) { await ph.touch('touchMove', a[0] + (b[0] - a[0]) * j / 10, a[1] + (b[1] - a[1]) * j / 10); await sleep(12); } }
    check('pushed forward again: nothing is pulled any more', (await geo()).power === 0);
    await ph.touch('touchEnd'); await sleep(200); check('and letting go there does not shoot', (await G()).n === n0);
    // the stick again: turn, then pull, then let go
    g0 = await geo(); await drag([at(g0, -420), at(g0, -420, 0.15), at(g0, -420, 0.3), at(g0, -1100, 0.3)]);
    g1 = await geo(); check('by the stick: turned, then pulled, in one hold', Math.abs(angle(g0, g1) - 0.3) < 0.05 && g1.power > 15, `${angle(g0, g1).toFixed(3)} of 0.300, power ${g1.power}`);
    await ph.touch('touchCancel').catch(() => {}); await sleep(200);
    check('a touch the system takes away does not shoot', (await G()).n === n0);
    g0 = await geo(); await drag([at(g0, -300), at(g0, -800)]); await ph.touch('touchEnd');
    check('pulled straight back and let go: it shoots', await waitFor(async () => (await G()).n > n0, 4000));
  } catch (e) { console.log('ERR', e.stack); fails++; }
  finally { for (const d of [A, B]) await d.app.evaluate(({ app }) => app.exit(0)).catch(() => {}); await sleep(300); try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }); } catch (e) {} }
  console.log(fails ? `\n${fails} FAILED` : '\nALL OK'); process.exit(fails ? 1 : 0);
})();
