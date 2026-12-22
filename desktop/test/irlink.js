// 2.1.1: a device linked while a contact is far away reaches that contact over the internet, and the QR code for linking.
// A (the central device) and S (A's contact) know each other by key only. P is linked to A by scanning A's QR code, and
// has never met S: S learns P's key from A (only for a device on A's signed list), so P and S connect directly, and P
// still talks to S with A closed. Also: a wrong QR secret or another device's id is refused, the voice cleaning switch
// on the call screen, and a device taken off the list is forgotten by S.
// Run in a network of its own (no way out), iroh in test mode (no relay, no lookup):
//   unshare -rn sh test/overlay-net.sh node test/irlink.js "$PWD" /tmp/shots
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const DESK = process.argv[2], OUT = process.argv[3];
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (what, ok, more = '') => { console.log(ok ? 'ok  ' : 'FAIL', what, more); if (!ok) fails++; };
const quit = async d => { const done = new Promise(r => d.app.once('close', r)); await d.app.evaluate(({ app }) => app.quit()).catch(() => {}); await done; };
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-irl-'));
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

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  check('runs inside its own network (no way out)', Object.keys(os.networkInterfaces()).every(n => n === 'lo' || n === 'tailscale0'));
  let A = await launch('a'); const P = await launch('p'), S = await launch('s');
  try {
    await onboard(A, 'صالح'); await onboard(P, 'هاتف'); await onboard(S, 'سيف');
    for (const d of [A, P, S]) await ev(d, () => window.__sharik.core.setIroh(true));
    const id = d => ev(d, () => window.__sharik.core.myId), dev = d => ev(d, () => window.__sharik.core.devId), key = d => ev(d, () => window.__sharik.core.iroh);
    const [a, p, s, aKey, pKey, sKey] = [await id(A), await dev(P), await id(S), await key(A), await key(P), await key(S)];

    // ---------------------------------------------------------------- A adds S by its key (they never meet at home)
    await ev(S, () => window.__sharik.core.openByAddress(true));
    await ev(A, k => { window.__sharik.core.pairByKey(k).catch(() => {}); }, sKey);
    check('A and S compare the code', await waitFor(() => Promise.all([A, S].map(d => ev(d, () => window.__sharik.core.pairing && window.__sharik.core.pairing.step === 'compare'))).then(x => x.every(Boolean))));
    for (const d of [A, S]) await ev(d, () => window.__sharik.core.confirmPairing(true));
    check('A and S are contacts, linked over the internet', await waitFor(() => ev(A, s => window.__sharik.core.via(s) === 'net', s)) && await waitFor(() => ev(S, a => window.__sharik.core.isOnline(a), a)));
    await clear(A); await clear(S);

    // ---------------------------------------------------------------- A opens linking: the QR code is shown and reads back
    await ev(A, pw => window.__sharik.core.link.openLinking({ history: 'all', password: pw }), PW);
    await A.page.click(SET); await A.page.click('.tile[data-sec=devices]');
    await A.page.waitForSelector('#linkqr svg', { timeout: 10000 });
    const text = await ev(A, () => window.__sharik.core.link.qrText());
    check('the QR text names A, a fresh secret and A\'s key', new RegExp(`^GTSHARIK1:L:${await dev(A)}:[A-Za-z0-9_-]{22}:${aKey}$`).test(text), text);
    // what a camera would read: the drawn code, turned into a picture and read back
    const read = await ev(A, async () => {
      const svg = document.querySelector('#linkqr svg'), src = 'data:image/svg+xml;base64,' + btoa(new XMLSerializer().serializeToString(svg));
      const img = new Image(); img.src = src; await img.decode();
      const c = document.createElement('canvas'); c.width = c.height = 400; const x = c.getContext('2d'); x.drawImage(img, 0, 0, 400, 400);
      const { default: jsQR } = await import('./vendor/jsqr.js');
      const r = jsQR(x.getImageData(0, 0, 400, 400).data, 400, 400); return r && r.data;
    });
    check('the code on the screen reads back as the same text', read === text, String(read));
    await A.page.screenshot({ path: path.join(OUT, 'irlink-qr.png') });

    // ---------------------------------------------------------------- what is refused
    const sec = text.split(':')[3];
    const wrong = text.replace(':' + sec + ':', ':' + (sec[0] === 'A' ? 'B' : 'A') + sec.slice(1) + ':');
    const r1 = await ev(P, t => window.__sharik.core.link.joinQr(t).then(x => x, e => 'error ' + e.message), wrong);
    await sleep(1500);
    check('a wrong secret: refused, A shows nothing, P is not linked', r1 === 'refused' && !(await A.page.$('#qrask')) && !(await ev(P, () => window.__sharik.core.link.linked)), String(r1));
    await clear(P);
    const other = text.replace(/:L:[0-9a-f]{32}:/, ':L:' + 'e'.repeat(32) + ':');
    const r2 = await ev(P, t => window.__sharik.core.link.joinQr(t).then(x => x, e => 'error ' + e.message), other);
    check('a code naming another device than the one that answers: refused', String(r2).startsWith('error') && !(await A.page.$('#qrask')), String(r2));
    await clear(P);
    const r3 = await ev(P, () => window.__sharik.core.link.joinQr('https://example.com/not-a-code').then(x => x, e => 'error ' + e.message));
    check('not a linking code: refused before any call', r3 === 'error bad code', String(r3));

    // ---------------------------------------------------------------- P scans the right code: one yes on A, no digits
    await ev(P, t => { window.__sharik.core.link.joinQr(t).catch(() => {}); }, text);
    check('A asks only to approve the new device by its name', await A.page.waitForSelector('#qrask', { timeout: 20000 }).then(() => true, () => false));
    check('no six digits to compare, on either side', !(await A.page.$('#paircode')) && !(await P.page.$('#paircode')));
    check('P waits for the approval', await waitFor(() => P.page.$('#qrwait').then(Boolean), 8000));
    await A.page.screenshot({ path: path.join(OUT, 'irlink-ask.png') });
    await A.page.click('#pairok');
    check('P is linked: the same person as A', await waitFor(() => ev(P, a => window.__sharik.core.myId === a && window.__sharik.core.link.linked, a), 40000));
    check('P has S as a contact', await waitFor(() => ev(P, s => window.__sharik.core.contacts.has(s), s)));
    check('the secret is used up: linking closed on A', !(await ev(A, () => window.__sharik.core.link.qrText())));

    // ---------------------------------------------------------------- the fix: S learns P's key from A, P and S connect directly
    check('S learnt P\'s key from A (P is on A\'s signed list)', await waitFor(() => ev(S, ([a, p, k]) => { const c = window.__sharik.core.contacts.get(a); return !!c && ((c.irv || {})[p] === k || (c.irs || {})[p] === k); }, [a, p, pKey]), 30000));
    check('P and S are connected directly over the internet', await waitFor(() => ev(S, p => { const c = window.__sharik.core.conns.get(p); return !!c && c.ir; }, p), 90000));
    check('P shows S online', await ev(P, s => window.__sharik.core.isOnline(s) && window.__sharik.core.via(s) === 'net', s));
    check('S still sees A itself too', await ev(S, a => window.__sharik.core._connsOf(a).length === 2, a));

    // a contact cannot plant a key for a device that is not on its list
    const planted = await ev(S, async a => {
      const core = window.__sharik.core, conn = core._connsOf(a)[0], before = JSON.stringify(core.contacts.get(a).irv || {});
      await core._onMessage(conn, { t: 'ir-dev', dev: 'd'.repeat(32), key: 'f'.repeat(64) });
      return before === JSON.stringify(core.contacts.get(a).irv || {});
    }, a);
    check('a key for a device not on the signed list is ignored', planted);

    // ---------------------------------------------------------------- A closed: P still talks to S
    await quit(A);
    await sleep(1500);
    await ev(P, s => window.__sharik.core.sendText(s, 'من الهاتف مباشرة'), s);
    check('with A closed, a message from P reaches S', await waitFor(() => ev(S, () => window.__sharik.S.messages.all().then(l => l.some(m => m.text === 'من الهاتف مباشرة'))), 20000));

    // ---------------------------------------------------------------- the voice cleaning switch in a call
    await ev(P, () => localStorage.setItem('sharik.dev.voiceClean', 'strong'));
    await ev(P, s => window.__sharik.calls.start(s, false), s);
    await S.page.waitForSelector('#callaccept', { timeout: 20000 }); await S.page.click('#callaccept');
    check('a call P → S is live', await waitFor(() => ev(P, () => window.__sharik.calls.call && window.__sharik.calls.call.step === 'live')));
    await P.page.waitForSelector('#callclean');
    const st = () => ev(P, () => { const b = document.querySelector('#callclean'), c = window.__sharik.calls.call, tr = c && c.local.getAudioTracks()[0];
      return { pressed: b && b.getAttribute('aria-pressed'), lit: b && b.classList.contains('on'), level: localStorage.getItem('sharik.dev.voiceClean'), track: tr ? tr.id : null, live: !!tr && tr.readyState === 'live', n: c ? c.local.getAudioTracks().length : 0 }; });
    const s0 = await st();
    check('the switch shows the cleaning on', s0.pressed === 'true' && s0.lit && s0.level === 'strong', JSON.stringify(s0));
    await P.page.screenshot({ path: path.join(OUT, 'irlink-call.png') });
    await P.page.click('#callclean');
    check('off: the microphone is opened again without cleaning', await waitFor(async () => { const x = await st(); return x.pressed === 'false' && x.level === 'off' && x.track && x.track !== s0.track && x.live && x.n === 1; }, 10000), JSON.stringify(await st()));
    await P.page.click('#callclean');
    check('on again: back to the level chosen before', await waitFor(async () => { const x = await st(); return x.pressed === 'true' && x.level === 'strong' && x.live && x.n === 1; }, 10000), JSON.stringify(await st()));
    // muted before switching: still muted after
    await P.page.click('#callmute'); await P.page.click('#callclean');
    check('muted stays muted across the switch', await waitFor(() => ev(P, () => { const tr = window.__sharik.calls.call.local.getAudioTracks()[0]; return tr && !tr.enabled && localStorage.getItem('sharik.dev.voiceClean') === 'off'; }), 10000));
    check('the call is still live on both sides', await ev(P, () => window.__sharik.calls.call && window.__sharik.calls.call.step === 'live') && await ev(S, () => window.__sharik.calls.call && window.__sharik.calls.call.step === 'live'));
    await ev(P, () => window.__sharik.calls.hangup());
    await waitFor(() => ev(S, () => !window.__sharik.calls.call), 10000);

    // ---------------------------------------------------------------- P moves to another network (2.1.2): the links are gone, the key stays
    // a message that was on its way when the link was lost: sent, as far as P knows, and never arrived
    await ev(P, async s => { const k = window.__sharik.core, real = k._send; k._send = (c, m) => m.t === 'msg' ? Promise.resolve() : real.call(k, c, m); await k.sendText(s, 'ضاعت في الطريق'); delete k._send; }, s);
    check('a message lost on the way: marked sent, not delivered', await ev(P, () => window.__sharik.S.messages.byState('sent').then(l => l.some(m => m.text === 'ضاعت في الطريق'))));
    const before = await ev(P, async () => { const k = window.__sharik.core, n = k.native.net, key = k.iroh;
      for (const dev of k.contacts.keys()) for (const d of k.devicesOf(k.contacts.get(dev))) { k.lastTry.set('ir|' + d, Date.now() + 600000); k.lastTry.set('irv|' + d, Date.now() + 600000); }      // no call of its own is due
      await n.setIroh(false); const r = await n.setIroh(true); k._irohAllow(); return { same: r.id === key }; });
    check('the same key after listening again', before.same);
    await ev(S, () => { const k = window.__sharik.core; k.__mc = k._maybeConnectDev; k._maybeConnectDev = () => {}; });       // only P calls
    check('P lost its link to S', await waitFor(() => ev(P, s => !window.__sharik.core.isOnline(s), s), 15000));
    const t0 = Date.now(); await ev(P, () => window.__sharik.core.netChanged());
    check('told of the new network, P reaches S at once', await waitFor(() => ev(P, s => window.__sharik.core.isOnline(s), s), 12000), (Date.now() - t0) + ' ms');
    const lost = () => ev(S, () => window.__sharik.S.messages.all().then(l => l.filter(m => m.text === 'ضاعت في الطريق').length));
    check('the message lost on the way arrives over the new link, once', await waitFor(async () => (await lost()) === 1, 15000), String(await lost()));
    check('and P gets its receipt', await waitFor(() => ev(P, () => window.__sharik.S.messages.all().then(l => l.some(m => m.text === 'ضاعت في الطريق' && ['delivered', 'read'].includes(m.state)))), 10000));
    await ev(P, s => window.__sharik.core.flushOutbox(s), s); await sleep(800);
    check('told twice, kept once', (await lost()) === 1);
    const doubt = await ev(P, () => { const k = window.__sharik.core, t = Date.now(), c = (rx, d) => ({ lastRx: t - rx, doubt: d ? t - d : 0 });
      return [k._silent(c(60000), t), k._silent(c(60000, 50000), t), k._silent(c(60000, 20000), t), k._silent(c(10000, 50000), t), k._silent(c(110000), t)].join(); });
    check('a link silent since the change is given up after 40 s, others as before', doubt === 'false,true,false,false,true', doubt);
    await ev(S, () => { const k = window.__sharik.core; k._maybeConnectDev = k.__mc; delete k._maybeConnectDev; });

    // ---------------------------------------------------------------- A takes P off the list: S forgets P's key
    A = await launch('a');
    await A.page.waitForSelector('#list');
    check('A comes back and reaches S', await waitFor(() => ev(A, s => window.__sharik.core.isOnline(s), s), 90000));
    await ev(A, p => window.__sharik.core.link.removeDevice(p), p);
    check('S forgets the key of the device taken off the list', await waitFor(() => ev(S, ([a, p]) => { const c = window.__sharik.core.contacts.get(a); return !!c && !(c.irv || {})[p] && !(c.irs || {})[p] && !window.__sharik.core.conns.has(p); }, [a, p]), 30000));
  } catch (e) { console.log('ERROR', e); fails++; }
  finally { for (const d of [A, P, S]) await quit(d).catch(() => {}); fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); }
  console.log(fails ? `${fails} FAILED` : 'all passed');
  process.exit(fails ? 1 : 0);
})();
