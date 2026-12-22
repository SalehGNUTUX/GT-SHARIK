// The internet by key (phase 1 of the global edition): two copies reach each other through iroh, by key only.
// It runs in a network of its own with no way out (unshare -rn, loopback only), and iroh in test mode uses no relay
// and no lookup: the copies find each other's addresses in a folder on this computer.
// Usage (run npm run sync-app first):
//   unshare -rn sh test/overlay-net.sh node test/iroh.js "$PWD" /tmp/shots
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const DESK = process.argv[2];
const OUT = process.argv[3];
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
const { Net } = require(path.join(DESK, 'net.js'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (...a) => console.log(...a);
let fails = 0;
const check = (what, ok, more = '') => { log(ok ? 'ok  ' : 'FAIL', what, more); if (!ok) fails++; };
const quit = async d => { const done = new Promise(r => d.app.once('close', r)); await d.app.evaluate(({ app }) => app.quit()).catch(() => {}); await done; };
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-ir-'));
const BOOK = path.join(base, 'book'); fs.mkdirSync(BOOK);

async function launch(name, home, edition) {
  fs.mkdirSync(home, { recursive: true });
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), SHARIK_PROFILE: name, SHARIK_DEBUG: '1', SHARIK_FAKE_MEDIA: '1',
      LANG: 'ar_DZ.UTF-8', SHARIK_TEST_NET: '1', SHARIK_EDITION: edition, SHARIK_IROH_TEST: BOOK } });
  const page = await app.firstWindow();
  page.on('pageerror', e => log(`[${name} pageerror]`, e.message));
  await page.waitForLoadState('domcontentloaded');
  return { app, page, name, home };
}
async function onboard(d, nm) {
  await d.page.waitForSelector('.onboard input[type=text]');
  await d.page.fill('.onboard input[type=text]', nm);
  await d.page.click('.onboard .avgrid button:nth-child(3)');
  await d.page.click('.onboard .btn.primary');
  await d.page.waitForSelector('#list');
}
const SET = '#me > button:first-child';

(async () => {
  check('runs inside its own network (no way out)', Object.keys(os.networkInterfaces()).every(n => n === 'lo' || n === 'tailscale0'));
  // ------------------------------------------------------------ the native layer alone
  {
    const opts = n => ({ keyFile: path.join(base, n + '.key'), testDir: BOOK });
    const local = new Net(() => {}, 'local', opts('l'));
    const lr = await local.setIroh(true);
    check('the local edition can never turn it on', !lr.on && !local.iroh && !fs.existsSync(path.join(base, 'l.key')), JSON.stringify(lr));
    const e0 = await local.connect('ir:' + 'a'.repeat(64), 0).then(() => 'connected', e => e.message);
    check('the local edition refuses to call a key', e0 === 'internet off', e0);
    const got = [];
    const srv = new Net((ch, ...a) => got.push([ch, ...a]), 'global', opts('iroh'));
    const cli = new Net(() => {}, 'global', opts('c'));
    const e1 = await cli.connect('ir:' + 'a'.repeat(64), 0).then(() => 'connected', e => e.message);
    check('the global edition too, while it is off', e1 === 'internet off', e1);
    const s = await srv.setIroh(true), c = await cli.setIroh(true);
    check('on: each device has its key, kept private on disk', /^[0-9a-f]{64}$/.test(s.id) && s.id !== c.id && (fs.statSync(path.join(base, 'iroh.key')).mode & 0o777) === 0o600);
    const e2 = await cli.connect('ir:' + s.id, 0).then(r => r, e => e.message);
    await sleep(800);
    check('a stranger (not a contact, adding not open) is cut before reaching the app', !got.some(g => g[0] === 'net:conn') && srv.sockets.size === 0, JSON.stringify(e2));
    srv.irohAllow([c.id], 0);
    const r = await cli.connect('ir:' + s.id, 0).then(x => x, e => e.message);
    const r1 = await new Promise(res => { const t0 = Date.now(); const k = setInterval(() => { if (got.some(g => g[0] === 'net:conn') || Date.now() - t0 > 5000) { clearInterval(k); res(); } }, 50); });
    // the other side sees the stream only once something is written on it (the app's handshake starts with a hello)
    cli.write(r.id, new TextEncoder().encode('hello'));
    await sleep(800);
    const conn = got.find(g => g[0] === 'net:conn'), data = got.find(g => g[0] === 'net:data');
    check('a contact is let in, known by its key', conn && conn[2] === 'ir:' + c.id && r.remote === 'ir:' + s.id, JSON.stringify(conn));
    check('the bytes arrive', data && new TextDecoder().decode(data[2]) === 'hello');
    srv.irohAllow([], Date.now() + 60000);
    const r2 = await cli.connect('ir:' + s.id, 0).then(x => x, e => e.message);
    cli.write(r2.id, new Uint8Array(3 * 1024 * 1024).fill(7));
    await cli.drain(r2.id);
    await sleep(1500);
    const total = got.filter(g => g[0] === 'net:data' && g[1] !== data[1]).reduce((n, g) => n + g[2].length, 0);
    check('while adding is open, anyone is let in; 3 MB arrive whole', total === 3 * 1024 * 1024, String(total));
    const key1 = s.id;
    await srv.setIroh(false);
    await sleep(500);
    check('turned off: its links over the internet are closed', srv.sockets.size === 0);
    const again = await srv.setIroh(true);
    check('on again: the same key (contacts reach it again)', again.id === key1);
    const nk = await srv.irohRenew();
    check('a new key when asked', nk.on && nk.id !== key1 && /^[0-9a-f]{64}$/.test(nk.id));
    check('the key of before answers beside it', nk.old === key1 && fs.existsSync(path.join(base, 'iroh.old.key')) && (fs.statSync(path.join(base, 'iroh.old.key')).mode & 0o777) === 0o600, JSON.stringify(nk));
    const conns = () => got.filter(g => g[0] === 'net:conn').length;
    const call = async (from, id) => { const n = conns(), x = await from.connect('ir:' + id, 0).then(y => y, () => null); if (x) from.write(x.id, new TextEncoder().encode('hi')); await sleep(900); return conns() > n; };
    srv.irohAllow([c.id], Date.now() + 60000, []);
    check('it lets in nobody but those named for it, even while adding is open', !(await call(cli, key1)));
    srv.irohAllow([c.id], 0, [c.id]);
    check('a contact that knows only the key of before is let in by it', await call(cli, key1));
    check('and by the new one', await call(cli, nk.id));
    const twice = await srv.irohRenew();
    check('a second new key waits for the first to be known', twice.id === nk.id && twice.old === key1);
    const thief = new Net(() => {}, 'global', opts('x')); await thief.setIroh(true);
    check('a stranger who has both keys gets in by neither', !(await call(thief, key1)) && !(await call(thief, nk.id)));
    srv.irohAllow([c.id], 0, []);
    check('a contact that has learnt the new key is no longer let in by the old', !(await call(cli, key1)) && await call(cli, nk.id));
    srv.irohAllow([], 0, []);
    check('a removed contact gets in by neither', !(await call(cli, key1)) && !(await call(cli, nk.id)));
    srv.irohAllow([c.id], 0, [c.id]);
    await srv.setIroh(false);
    check('the internet off: neither key answers, no link is left', !(await call(cli, key1)) && !(await call(cli, nk.id)) && srv.sockets.size === 0);
    await srv.setIroh(true); await srv.setAccount('two'); const acc2 = await srv.setIroh(true);
    check('another account: its own key, none of the first one\'s', acc2.on && !acc2.old && ![key1, nk.id].includes(acc2.id) && !(await call(cli, key1)) && !(await call(cli, nk.id)) && !(await call(cli, acc2.id)));
    const racing = srv.setIroh(false).then(() => 0); const [, r2a, r2b] = await Promise.all([racing, srv.setAccount(''), srv.setIroh(true)]);
    check('changes asked for at once happen in turn: back to the first account\'s keys', r2b.id === nk.id && r2b.old === key1, JSON.stringify(r2b));
    srv.irohAllow([c.id], 0, [c.id]); thief.stop();
    for (let i = 0; i < 7; i++) await call(cli, nk.id);
    check('one device cannot take all the places', [...srv.iroh.streams].filter(x => x.peer === c.id).length <= 4, String(srv.iroh.streams.size));
    await srv.setIroh(false); const on2 = await srv.setIroh(true);
    check('both are kept across off and on', on2.id === nk.id && on2.old === key1);
    const dropped = await srv.irohDropOld();
    check('dropped when asked: erased, the new one stays', dropped.id === nk.id && !dropped.old && !fs.existsSync(path.join(base, 'iroh.old.key')));
    await srv.irohForget();
    check('the account leaves: both its keys are erased', !fs.existsSync(path.join(base, 'iroh.key')) && !fs.existsSync(path.join(base, 'iroh.old.key')));
    for (const n of [srv, cli, local]) n.stop();
  }

  // ------------------------------------------------------------ two copies, adding by key and talking
  const A = await launch('a', path.join(base, 'a'), 'global');
  const B = await launch('b', path.join(base, 'b'), 'global');
  try {
    await onboard(A, 'سارة'); await onboard(B, 'يوسف');
    const S = (d, f, arg) => d.page.evaluate(f, arg);
    // the buttons of a video call hide by themselves: the mouse brings them back
    const stir = async d => { await d.page.mouse.move(200, 200); await d.page.mouse.move(260, 240); await d.page.waitForSelector('#callcam', { state: 'visible', timeout: 5000 }); };
    const settings = async (d, key) => { await d.page.click(SET); await d.page.click(`.tile[data-sec="${key}"]`); };
    await settings(A, 'about'); const about = await A.page.textContent('#modals');
    check('the About page speaks of the global edition, not of “no internet”', about.includes('النسخة الشاملة') && about.includes('عن بعد عبر الإنترنت') && !about.includes('ولا إنترنت'), about);
    await A.page.screenshot({ path: path.join(OUT, 'about-global.png') }); await A.page.evaluate(() => window.__sharikBack() && window.__sharikBack());
    await settings(A, 'remote'); await A.page.waitForSelector('#iron');
    check('off at first: no key shown', !(await A.page.$('#irkey')) && !(await S(A, () => window.__sharik.core.iroh)));
    await A.page.click('#iron'); await A.page.waitForSelector('#irkey');
    await settings(B, 'remote'); await B.page.click('#iron'); await B.page.waitForSelector('#irkey');
    const bKey = (await B.page.textContent('#irkey')).replace(/\s+/g, '');
    check('B shows its key', bKey === (await S(B, () => window.__sharik.core.iroh)), bKey);
    await B.page.screenshot({ path: path.join(OUT, 'ir-on.png') });
    // before B lets itself be added: refused
    await A.page.fill('#irpeer', bKey); await A.page.click('#iradd');
    await sleep(3000);
    check('before B lets itself be added: refused, B sees nothing', !(await B.page.$('#paircode')));
    await A.page.evaluate(() => document.querySelector('#modals').replaceChildren());
    await settings(A, 'remote');
    await A.page.fill('#irpeer', 'not a key'); await A.page.click('#iradd');
    check('not a key: refused before any call', !!(await A.page.waitForSelector('.toast', { timeout: 3000 }).catch(() => null)));
    // B opens the door; A adds it by its key (pasted with spaces, as copied from the screen); both see the same code
    await B.page.click('#vpnopen');
    // the paste button: only a device key comes from the clipboard, never the rest of it
    const clip = t => A.app.evaluate(({ clipboard }, t) => { clipboard.readText = () => t; }, t);   // the system clipboard is out of reach in the test's namespace
    await clip('a private note, no key in it'); await A.page.fill('#irpeer', '');
    await A.page.click('#irpeerpaste');
    check('paste with no key on the clipboard: said, the field stays empty', !!(await A.page.waitForSelector('.toast', { timeout: 3000 }).catch(() => null)) && (await A.page.inputValue('#irpeer')) === '');
    await clip('here is my key:\n' + bKey.match(/.{1,8}/g).join(' ').toUpperCase() + '\nthanks');
    await A.page.click('#irpeerpaste');
    check('paste: the key alone goes into the field', (await A.page.inputValue('#irpeer')).replace(/\s+/g, '') === bKey, await A.page.inputValue('#irpeer'));
    const box = await S(A, () => { const k = document.querySelector('#irpeer'), r = k.getBoundingClientRect(), p = document.querySelector('#irpeerpaste').getBoundingClientRect(), g = document.querySelector('#iradd').getBoundingClientRect(), d = document.querySelector('#dlg').getBoundingClientRect(); return { wide: r.width / d.width, whole: k.scrollHeight <= k.clientHeight + 1 && k.scrollWidth <= k.clientWidth + 1, under: p.top >= r.bottom && Math.abs(p.top - g.top) < 2 }; });
    check('the key field takes the whole width and shows the whole key, its buttons under it', box.wide > .8 && box.whole && box.under, JSON.stringify(box));
    await clip('');
    await A.page.click('#iradd');
    await Promise.all([A.page.waitForSelector('#paircode', { timeout: 20000 }), B.page.waitForSelector('#paircode', { timeout: 20000 })]);
    const ca = await A.page.textContent('#paircode'), cb = await B.page.textContent('#paircode');
    check('the same code on both', ca === cb, ca + ' / ' + cb);
    await A.page.click('#pairok'); await B.page.click('#pairok');
    await A.page.waitForSelector('.head', { timeout: 15000 }); await B.page.waitForSelector('.head', { timeout: 15000 });
    const st = await S(A, () => { const c = [...window.__sharik.core.contacts.values()][0]; return { via: window.__sharik.core.via(c.id), ir: c.ir, host: c.host }; });
    check('added and linked over the internet by key', st.via === 'net' && st.ir === bKey && !st.host, JSON.stringify(st));
    check('the door closed itself after one device was added', (await S(B, () => window.__sharik.core.addrOpenUntil)) === 0);
    check('the chat says "online over the internet"', (await A.page.textContent('.head')).includes('عبر الإنترنت'));
    await A.page.fill('.composer textarea', 'مرحباً من بعيد'); await A.page.press('.composer textarea', 'Enter');
    await B.page.waitForSelector('.msg.in .text', { timeout: 10000 });
    check('a message goes through', (await B.page.textContent('.msg.in .text')).includes('مرحباً من بعيد'));
    // a file of 2 MB, received whole
    await S(A, async () => { const core = window.__sharik.core, c = [...core.contacts.values()][0];
      await core.sendFile(c.id, new File([new Uint8Array(2 * 1024 * 1024).fill(9)], 'big.bin'), 'file', 'big.bin'); });
    const fst = await B.page.waitForFunction(async () => { const core = window.__sharik.core, ms = await window.__sharik.S.messages.chat([...core.contacts.keys()][0]);
      return ms.some(m => m.file && m.file.name === 'big.bin' && m.file.size === 2 * 1024 * 1024 && ['unread', 'read'].includes(m.state)); }, null, { timeout: 60000, polling: 500 }).then(() => true, () => false);
    check('a 2 MB file goes through', fst);
    // the speed of a big file over the link (here the two are on one computer: this measures the app's own cost)
    {
      const t0 = Date.now();
      await S(A, async () => { const core = window.__sharik.core, c = [...core.contacts.values()][0];
        await core.sendFile(c.id, new File([new Uint8Array(40 * 1024 * 1024).fill(7)], 'speed.bin'), 'file', 'speed.bin'); });
      // done when the sender has the receiver's word that every byte arrived
      const ok = await A.page.waitForFunction(async () => { const core = window.__sharik.core, ms = await window.__sharik.S.messages.chat([...core.contacts.keys()][0]);
        return ms.some(m => m.file && m.file.name === 'speed.bin' && ['delivered', 'read'].includes(m.state)); }, null, { timeout: 180000, polling: 250 }).then(() => true, () => false);
      const sec = (Date.now() - t0) / 1000;
      check('a 40 MB file goes through, fast (' + (40 / sec).toFixed(1) + ' MB/s)', ok && 40 / sec > 4, sec.toFixed(1) + ' s');
    }
    await A.page.screenshot({ path: path.join(OUT, 'ir-chat.png') });
    // B turns it off: the link is cut; on again: the two find each other by themselves
    await S(B, () => window.__sharik.core.setIroh(false));
    await A.page.waitForFunction(() => !window.__sharik.core.conns.size, null, { timeout: 8000 }).catch(() => {});
    check('B turned it off: the link is cut', (await S(A, () => window.__sharik.core.conns.size)) === 0);
    await S(B, () => window.__sharik.core.setIroh(true));
    const back = await A.page.waitForFunction(() => window.__sharik.core.conns.size === 1, null, { timeout: 70000 }).then(() => true, () => false);
    check('on again: the two find each other again by themselves', back);
    // a call over the internet: voice and video through the encrypted channel (no WebRTC, no STUN/TURN)
    const call = await S(A, async () => { const c = [...window.__sharik.core.contacts.values()][0]; return window.__sharik.calls.start(c.id, true); });
    check('a video call over the internet starts through the channel', (await S(A, () => { const c = window.__sharik.calls.call; return !!(c && c.relay && c.video); })), String(call));
    const rang = await B.page.waitForSelector('#callacceptvideo', { timeout: 20000 }).then(() => true, () => false);
    check('it rings on the other side as a video call', rang);
    if (rang) {
      await B.page.click('#callacceptvideo');
      const live = await A.page.waitForFunction(() => { const c = window.__sharik.calls.call; return c && c.step === 'live' && c.remoteCam; }, null, { timeout: 30000 }).then(() => true, () => false);
      const liveB = await B.page.waitForFunction(() => { const c = window.__sharik.calls.call; return c && c.step === 'live' && c.remoteCam; }, null, { timeout: 30000 }).then(() => true, () => false);
      check('pictures arrive both ways', live && liveB, JSON.stringify(await S(A, () => { const c = window.__sharik.calls.call; return c && { step: c.step, cam: c.cam, peerCam: c.peerCam, pic: c.picture }; })));
      await sleep(2500);
      // the picture shown is the other camera's (the fake camera draws a moving, coloured picture), not empty
      const px = await S(A, () => new Promise(res => { const v = document.querySelector('#call video.remote'); if (!v || !v.videoWidth) return res(null);
        const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; const x = c.getContext('2d'); x.drawImage(v, 0, 0);
        const d = x.getImageData(0, 0, c.width, c.height).data; let sum = 0; for (let i = 0; i < d.length; i += 4 * 97) sum += d[i] + d[i + 1] + d[i + 2]; res({ w: c.width, h: c.height, sum }); }));
      check('the other camera is seen on this screen', !!px && px.w >= 160 && px.sum > 1000, JSON.stringify(px));
      await A.page.screenshot({ path: path.join(OUT, 'ir-video.png') });
      // the camera off on B: A shows B's photo instead
      await stir(B); await B.page.click('#callcam');
      const off = await A.page.waitForFunction(() => { const c = window.__sharik.calls.call; return c && !c.remoteCam; }, null, { timeout: 10000 }).then(() => true, () => false);
      check('the camera off on one side: the other shows the photo', off);
      await stir(B); await B.page.click('#callcam');
      const on = await A.page.waitForFunction(() => { const c = window.__sharik.calls.call; return c && c.remoteCam; }, null, { timeout: 15000 }).then(() => true, () => false);
      check('and back on: the picture returns', on);
      // only the person in the call can send pictures into it: a piece for another call is ignored
      const forged = await S(A, () => { const c = window.__sharik.calls.call, before = c.picture; window.__sharik.core.emit('video', 'f'.repeat(32), c.cid, new Uint8Array([1, 0, 0, 0, 9, 0, 0, 0, 0, 1, 2, 3])); return c.picture === before; });
      check('pieces from anyone else are ignored', forged);
      await S(A, () => window.__sharik.calls.hangup());
      check('the call ends on both sides', await B.page.waitForFunction(() => !window.__sharik.calls.call, null, { timeout: 10000 }).then(() => true, () => false));
    }
    // the setting and the key are kept after a restart
    await quit(B);
    const B2 = await launch('b', path.join(base, 'b'), 'global');
    await B2.page.waitForSelector('#list');
    check('kept after a restart, with the same key', (await S(B2, () => window.__sharik.core.iroh)) === bKey);
    const back2 = await A.page.waitForFunction(() => window.__sharik.core.conns.size === 1, null, { timeout: 70000 }).then(() => true, () => false);
    check('and they link again after the restart', back2);
    await quit(B2);
    // the same profile opened as the local edition: no key, nothing linked
    const L = await launch('b', path.join(base, 'b'), 'local');
    await L.page.waitForSelector('#list');
    await sleep(30000);
    check('the local edition: off and not linked, though it kept the key', (await S(L, () => [window.__sharik.core.iroh, window.__sharik.core.conns.size, window.__sharik.core.info.edition])).join() === ',0,local');
    await quit(L);
  } catch (e) { log('ERROR', e); fails++; }
  finally { await quit(A).catch(() => {}); fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); }
  log(fails ? `${fails} FAILED` : 'all passed');
  process.exit(fails ? 1 : 0);
})();
