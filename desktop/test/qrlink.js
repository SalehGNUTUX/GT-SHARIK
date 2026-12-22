// 2.1.1: linking a device that has no camera. The new device N shows its own QR code and the central device A scans it
// (the other way round from irlink.js). Also: without a camera the "scan" button is not offered, a wrong secret and a
// refused code are not taken, a refused code is not offered again, and the key can be copied when the two are far.
// Run in a network of its own (no way out), iroh in test mode:
//   unshare -rn sh test/overlay-net.sh node test/qrlink.js "$PWD" /tmp/shots
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const DESK = process.argv[2], OUT = process.argv[3];
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (what, ok, more = '') => { console.log(ok ? 'ok  ' : 'FAIL', what, more); if (!ok) fails++; };
const quit = async d => { const done = new Promise(r => d.app.once('close', r)); await d.app.evaluate(({ app }) => app.quit()).catch(() => {}); await done; };
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-qrl-'));
const BOOK = path.join(base, 'book'); fs.mkdirSync(BOOK);
const PW = 'كلمة-سر-قوية-8';

async function launch(name) {
  const home = path.join(base, name);
  fs.mkdirSync(home, { recursive: true });
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), SHARIK_PROFILE: name, SHARIK_DEBUG: '1', SHARIK_FAKE_MEDIA: '1',
      LANG: 'ar_DZ.UTF-8', SHARIK_TEST_NET: '1', SHARIK_EDITION: 'global', SHARIK_IROH_TEST: BOOK } });
  const page = await app.firstWindow();
  page.on('pageerror', e => console.log(`[${name} pageerror]`, e.message));
  page.on('dialog', d => d.accept());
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
const ev = (d, f, a) => d.page.evaluate(f, a);
const waitFor = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn().catch(() => false)) return true; await sleep(300); } return false; };
const SET = '#me > button:first-child';
const clear = d => ev(d, () => document.querySelector('#modals').replaceChildren());
const devices = async d => { await clear(d); await d.page.click(SET); await d.page.click('.tile[data-sec=devices]'); };
// reads a drawn QR code back, as a camera would
const readQr = (d, sel) => ev(d, async sel => {
  const svg = document.querySelector(sel + ' svg'); if (!svg) return null;
  const img = new Image(); img.src = 'data:image/svg+xml;base64,' + btoa(new XMLSerializer().serializeToString(svg)); await img.decode();
  const c = document.createElement('canvas'); c.width = c.height = 400; const x = c.getContext('2d'); x.drawImage(img, 0, 0, 400, 400);
  const { default: jsQR } = await import('./vendor/jsqr.js'); const r = jsQR(x.getImageData(0, 0, 400, 400).data, 400, 400); return r && r.data;
}, sel);

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  check('runs inside its own network (no way out)', Object.keys(os.networkInterfaces()).every(n => n === 'lo' || n === 'tailscale0'));
  const A = await launch('a'), N = await launch('n');
  try {
    await onboard(A, 'صالح'); await onboard(N, 'حاسوب المكتب');
    for (const d of [A, N]) await ev(d, () => window.__sharik.core.setIroh(true));
    const aKey = await ev(A, () => window.__sharik.core.iroh);

    // ---------------------------------------------------------------- N has no camera: no scan button, its own code first
    await ev(N, async () => { navigator.mediaDevices.enumerateDevices = async () => [{ kind: 'audioinput', deviceId: 'x', label: '', groupId: '' }]; return window.__sharik.refreshCams(); });
    await devices(N); await N.page.click('#linkjoin');
    await N.page.waitForSelector('#linkshow');
    check('no camera: the scan button is not offered', !(await N.page.$('#linkscan')));
    check('no camera: "show this device\'s code" is the main button', await ev(N, () => document.querySelector('#linkshow').classList.contains('primary')));
    check('the list and the key are still there (the six digits way)', !!(await N.page.$('#linkdevs')) && !!(await N.page.$('#linkkey')));
    await N.page.screenshot({ path: path.join(OUT, 'qrlink-nocam.png') });

    // ---------------------------------------------------------------- A: linking open, with the key to copy and the scan button
    await ev(A, pw => window.__sharik.core.link.openLinking({ history: 'all', password: pw }), PW);
    await devices(A);
    await A.page.waitForSelector('#linkqr svg', { timeout: 10000 });
    check('A (with a camera) offers to scan the new device\'s code', !!(await A.page.$('#linkscannew')));
    check('A offers to copy its key (a computer: no share sheet)', !!(await A.page.$('#linkkeycopy')) && !(await A.page.$('#linkkeyshare')));
    await A.page.click('#linkkeycopy');
    check('copied: said on the screen', !!(await A.page.waitForSelector('.toast', { timeout: 4000 }).catch(() => null)));
    const clip = await A.app.evaluate(({ clipboard }) => clipboard.readText());
    check('the clipboard holds the key alone', clip === aKey, clip);

    // ---------------------------------------------------------------- N shows its code
    await N.page.click('#linkshow');
    await N.page.waitForSelector('#joinqr svg', { timeout: 10000 });
    const t1 = await ev(N, () => window.__sharik.core.link.offerText());
    check('N\'s code names N, a fresh secret and N\'s key', new RegExp(`^GTSHARIK1:J:${await ev(N, () => window.__sharik.core.devId)}:[A-Za-z0-9_-]{22}:[0-9a-f]{64}$`).test(t1), t1);
    check('the code on N\'s screen reads back as the same text', (await readQr(N, '#joinqr')) === t1);
    check('a countdown shows how long the code lives', /\d/.test(await N.page.textContent('#joinleft')));
    await N.page.screenshot({ path: path.join(OUT, 'qrlink-show.png') });

    // the central device's code cannot be used the wrong way round, nor N's code by a new device
    const wrongKind = await ev(A, t => window.__sharik.core.link.admitQr(t.replace(':J:', ':L:')).then(x => x, e => 'error ' + e.message), t1);
    check('A refuses a code of the wrong kind', wrongKind === 'error bad code', String(wrongKind));

    // ---------------------------------------------------------------- a wrong secret: N shows nothing
    const sec = t1.split(':')[3];
    const bad = t1.replace(':' + sec + ':', ':' + (sec[0] === 'A' ? 'B' : 'A') + sec.slice(1) + ':');
    const r1 = await ev(A, t => window.__sharik.core.link.admitQr(t).then(x => x, e => 'error ' + e.message), bad);
    await sleep(1500);
    check('a wrong secret: refused, N asks nothing, nothing linked', ['refused', 'failed'].includes(r1) && !(await N.page.$('#qrask')) && !(await ev(N, () => window.__sharik.core.link.linked)), String(r1));
    await clear(A);

    // ---------------------------------------------------------------- the right code, refused on N: not linked, the code is dropped
    await ev(N, () => window.__sharik.core.link.openOffer());     // the dialog above was cleared by nothing on N: open it again to be sure
    const t2 = await ev(N, () => window.__sharik.core.link.offerText());
    await ev(A, t => { window.__sharik.core.link.admitQr(t).catch(() => {}); }, t2);
    check('N asks whether to join A\'s account, by its name', await N.page.waitForSelector('#qrask', { timeout: 20000 }).then(async () => (await N.page.textContent('#qrask')).includes('صالح'), () => false));
    check('no six digits on either side', !(await A.page.$('#paircode')) && !(await N.page.$('#paircode')));
    await N.page.screenshot({ path: path.join(OUT, 'qrlink-ask.png') });
    await N.page.click('#pairno');
    await sleep(1500);
    check('refused: N is not linked, and its code is dropped', !(await ev(N, () => window.__sharik.core.link.linked)) && !(await ev(N, () => window.__sharik.core.link.offerText())));
    const again = await ev(A, t => window.__sharik.core.link.admitQr(t).then(x => x, e => 'error ' + e.message), t2);
    await sleep(1000);
    check('the refused code does not work a second time', !(await N.page.$('#qrask')) && !(await ev(N, () => window.__sharik.core.link.linked)), String(again));
    await clear(A); await clear(N);

    // ---------------------------------------------------------------- a new code, approved on N: linked
    await devices(N); await N.page.click('#linkjoin'); await N.page.click('#linkshow');
    await N.page.waitForSelector('#joinqr svg');
    const t3 = await ev(N, () => window.__sharik.core.link.offerText());
    check('a new code has a new secret', t3 && t3 !== t2);
    await ev(A, t => { window.__sharik.core.link.admitQr(t).catch(() => {}); }, t3);
    await N.page.waitForSelector('#qrask', { timeout: 20000 });
    check('A waits for N\'s approval', await waitFor(() => A.page.$('#qrwait').then(Boolean), 8000));
    await N.page.click('#pairok');
    const aId = await ev(A, () => window.__sharik.core.myId);
    check('N is linked to A\'s account', await waitFor(() => ev(N, a => window.__sharik.core.myId === a && window.__sharik.core.link.linked, aId), 40000));
    check('A lists two devices', await waitFor(() => ev(A, () => window.__sharik.core.link.devices().length === 2)));
    check('N has A\'s name', await waitFor(() => ev(N, () => window.__sharik.core.profile.name === 'صالح')));
    check('N\'s code and A\'s linking are both closed now', !(await ev(N, () => window.__sharik.core.link.offerText())) && !(await ev(A, () => window.__sharik.core.link.openUntil())));
    check('the two stay linked live', await waitFor(() => ev(A, () => window.__sharik.core.link.mine.size === 1), 30000));
  } catch (e) { console.log('ERROR', e); fails++; }
  finally { for (const d of [A, N]) await quit(d).catch(() => {}); fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); }
  console.log(fails ? `${fails} FAILED` : 'all passed');
  process.exit(fails ? 1 : 0);
})();
