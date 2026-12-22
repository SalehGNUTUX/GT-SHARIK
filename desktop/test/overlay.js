// Virtual networks (phase 0 of the global edition): two copies reach each other on a "tailscale0" address only.
// It runs in a network of its own, with no real network at all: a user namespace with a dummy interface named
// tailscale0 (100.64.0.1, 100.64.0.2, 200:1::1), so nothing here can ever touch the real network or devices.
// Usage (run npm run sync-app first):
//   unshare -rn sh test/overlay-net.sh node test/overlay.js "$PWD" /tmp/shots
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os'), net = require('net');
const DESK = process.argv[2];
const OUT = process.argv[3];
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
const { Net, isOverlay } = require(path.join(DESK, 'net.js'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (...a) => console.log(...a);
let fails = 0;
const check = (what, ok, more = '') => { log(ok ? 'ok  ' : 'FAIL', what, more); if (!ok) fails++; };
const quit = async d => { const done = new Promise(r => d.app.once('close', r)); await d.app.evaluate(({ app }) => app.quit()).catch(() => {}); await done; };

async function launch(name, home, edition) {
  fs.mkdirSync(home, { recursive: true });
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), SHARIK_PROFILE: name, SHARIK_DEBUG: '1', SHARIK_FAKE_MEDIA: '1',
      LANG: 'ar_DZ.UTF-8', SHARIK_TEST_NET: '1', SHARIK_EDITION: edition } });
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
const SET = '#me > button:first-child';   // the settings (my picture)

(async () => {
  // ------------------------------------------------------------ the native layer alone
  {
    const tunnel = Object.keys(os.networkInterfaces()).includes('tailscale0');
    check('runs inside its own network, with only the dummy tailscale0', tunnel && Object.keys(os.networkInterfaces()).every(n => n === 'lo' || n === 'tailscale0'));
    if (!tunnel) { log('run it as: unshare -rn sh test/overlay-net.sh node test/overlay.js …'); process.exit(1); }
    check('addresses: 100.64/10, fc00::/7, 200::/7 are virtual; the internet and link-local are not',
      isOverlay('100.64.0.1') && isOverlay('100.127.1.1') && !isOverlay('100.128.0.1') && isOverlay('fd7a:115c:a1e0::1') && isOverlay('200:1::1')
      && !isOverlay('8.8.8.8') && !isOverlay('2001:db8::1') && !isOverlay('fe80::1%tailscale0') && !isOverlay('example.com'));
    const got = [];
    const srv = new Net((ch, ...a) => got.push([ch, ...a]), 'global');
    const port = await srv.listen(0);
    const local = new Net(() => {}, 'local');
    check('the local edition can never turn the virtual networks on', local.setOverlay(true) === false && local.overlayInfo().addrs.length === 0);
    const e1 = await local.connect('100.64.0.1', port).then(() => 'connected', e => e.message);
    check('the local edition refuses to call a virtual network address', e1 === 'not a local address', e1);
    const g = new Net(() => {}, 'global');
    const e2 = await g.connect('100.64.0.1', port).then(() => 'connected', e => e.message);
    check('the global edition too, while the person has not turned them on', e2 === 'not a local address', e2);
    const e3 = await g.connect('8.8.8.8', 53).then(() => 'connected', e => e.message);
    g.setOverlay(true);
    const e4 = await g.connect('8.8.8.8', 53).then(() => 'connected', e => e.message);
    check('never the internet, on or off', e3 === 'not a local address' && e4 === 'not a local address', e3 + ' / ' + e4);
    // the listener refuses virtual network callers while off
    const raw = (host) => new Promise(res => { const s = net.connect({ host, port }); let open = true; s.on('close', () => { open = false; }); s.on('error', () => {}); setTimeout(() => { res(open); s.destroy(); }, 400); });
    check('off: a caller on the virtual network is cut at once', !(await raw('100.64.0.2')));
    srv.setOverlay(true);
    check('on: it is let in (on the tunnel interface)', await raw('100.64.0.2'));
    const r = await g.connect('100.64.0.1', port).then(x => x, e => e.message);
    check('on: the global edition calls a virtual network address', r && r.id > 0, JSON.stringify(r));
    const r6 = await g.connect('200:1::1', port).then(x => x, e => e.message);
    check('on: and a Yggdrasil (IPv6) one', r6 && r6.id > 0, JSON.stringify(r6));
    srv.setOverlay(false);
    await sleep(200);
    check('turned off: its links on the virtual network are closed', [...srv.sockets.values()].length === 0);
    check('this device on the virtual networks', JSON.stringify(srv.overlayInfo().addrs.sort()) === JSON.stringify(['100.64.0.1', '100.64.0.2', '200:1::1'].sort()), JSON.stringify(srv.overlayInfo()));
    for (const n of [srv, local, g]) n.stop();
  }

  // ------------------------------------------------------------ two copies, adding by address and talking
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-vpn-'));
  const A = await launch('a', path.join(base, 'a'), 'global');
  const B = await launch('b', path.join(base, 'b'), 'global');
  try {
    await onboard(A, 'سارة'); await onboard(B, 'يوسف');
    const S = (d, f, arg) => d.page.evaluate(f, arg);
    check('nobody is seen nearby (no home network here)', (await S(A, () => window.__sharik.core.nearby.size)) === 0);
    const settings = async (d, key) => { await d.page.click(SET); await d.page.click(`.tile[data-sec="${key}"]`); };
    await settings(A, 'remote');
    await A.page.waitForSelector('#vpnon', { state: 'attached' });
    await A.page.screenshot({ path: path.join(OUT, 'vpn-off.png') });
    check('the virtual network is folded away under "advanced" while off', !(await A.page.isVisible('#vpnon')));
    await A.page.click('#vpnadv > summary');
    await A.page.click('#vpnon'); await A.page.waitForSelector('#vpnopen');
    await settings(B, 'remote'); await B.page.click('#vpnadv > summary'); await B.page.click('#vpnon'); await B.page.waitForSelector('#vpnopen');
    const bAddr = await B.page.$$eval('.vpnaddr', l => l.map(x => x.textContent));
    check('B shows its addresses on the virtual network', bAddr.some(x => x.startsWith('100.64.0.')) && bAddr.some(x => x.startsWith('[200:1::1]')), JSON.stringify(bAddr));
    const bPort = await S(B, () => window.__sharik.core.port);
    const target = `100.64.0.2:${bPort}`;
    // B has not opened the door: refused, with no pairing on B's side
    await A.page.fill('#vpnaddr', target); await A.page.click('#vpnadd');
    await sleep(2500);
    check('before B lets itself be added: refused, B sees nothing', !(await B.page.$('#paircode')) && !(await S(A, () => !!window.__sharik.core.pairing)));
    await A.page.evaluate(() => document.querySelector('#modals').replaceChildren());
    await settings(A, 'remote');
    await A.page.fill('#vpnaddr', 'example.com'); await A.page.click('#vpnadd');
    check('a name, not an address: refused before any call', !!(await A.page.waitForSelector('.toast', { timeout: 3000 }).catch(() => null)));
    // B opens the door; A adds it by its address; both see the same code
    await B.page.click('#vpnopen');
    check('B: the door is open, with the seconds left', /\d/.test(await B.page.textContent('#vpnopen')));
    await B.page.screenshot({ path: path.join(OUT, 'vpn-open.png') });
    await A.page.fill('#vpnaddr', target); await A.page.click('#vpnadd');
    await Promise.all([A.page.waitForSelector('#paircode', { timeout: 15000 }), B.page.waitForSelector('#paircode', { timeout: 15000 })]);
    const ca = await A.page.textContent('#paircode'), cb = await B.page.textContent('#paircode');
    check('the same code on both', ca === cb, ca + ' / ' + cb);
    await A.page.click('#pairok'); await B.page.click('#pairok');
    await A.page.waitForSelector('.head', { timeout: 15000 }); await B.page.waitForSelector('.head', { timeout: 15000 });
    const st = await S(A, () => { const c = [...window.__sharik.core.contacts.values()][0]; return { via: window.__sharik.core.via(c.id), vpn: c.vpn, vport: c.vport, host: c.host }; });
    check('added and linked through the virtual network', st.via === 'vpn' && st.vpn === '100.64.0.2' && st.vport === bPort && !st.host, JSON.stringify(st));
    check('the door closed itself after one device was added', (await S(B, () => window.__sharik.core.addrOpenUntil)) === 0);
    check('the chat says "online over the virtual network"', (await A.page.textContent('.head')).includes('الشبكة الافتراضية'));
    await A.page.fill('.composer textarea', 'مرحباً من بعيد'); await A.page.press('.composer textarea', 'Enter');
    await B.page.waitForSelector('.msg.in .text', { timeout: 10000 });
    check('a message goes through', (await B.page.textContent('.msg.in .text')).includes('مرحباً من بعيد'));
    await A.page.screenshot({ path: path.join(OUT, 'vpn-chat.png') });
    // B turns the virtual networks off: the link is cut; on again: A calls back by itself on the address it keeps
    await S(B, () => window.__sharik.core.setOverlay(false));
    await A.page.waitForFunction(() => !window.__sharik.core.conns.size, null, { timeout: 8000 }).catch(() => {});
    check('B turned them off: the link is cut', (await S(A, () => window.__sharik.core.conns.size)) === 0);
    await S(B, () => window.__sharik.core.setOverlay(true));
    const back = await A.page.waitForFunction(() => window.__sharik.core.conns.size === 1, null, { timeout: 70000 }).then(() => true, () => false);
    check('on again: the two find each other again by themselves', back);
    // the setting is kept: after a restart B is still on, and the two link again
    await quit(B);
    const B2 = await launch('b', path.join(base, 'b'), 'global');
    await B2.page.waitForSelector('#list');
    check('the choice is kept after a restart', await S(B2, () => window.__sharik.core.overlay));
    const back2 = await A.page.waitForFunction(() => window.__sharik.core.conns.size === 1, null, { timeout: 70000 }).then(() => true, () => false);
    check('and they link again after the restart', back2);
    await B2.page.click(SET); await B2.page.waitForSelector('.tile'); await B2.page.click('.tile[data-sec="updates"]');
    await B2.page.waitForSelector('#updstatus');
    check('the global edition has nothing to move up to', !(await B2.page.$('#upgglobal')));
    await quit(B2);
    // the same profile opened as the local edition: no section, nothing allowed, nothing linked
    const L = await launch('b', path.join(base, 'b'), 'local');
    await L.page.waitForSelector('#list');
    await L.page.click(SET); await L.page.waitForSelector('.tile');
    check('the local edition: no "remote contact" section', !(await L.page.$('.tile[data-sec="remote"]')));
    await L.page.click('.tile[data-sec="updates"]');
    check('the local edition offers to move up to the global one, in the updates section', !!(await L.page.waitForSelector('#upgglobal', { timeout: 5000 }).catch(() => null)));
    await L.page.click('#upgglobal');
    check('no internet here: it says so, and nothing else happens', await L.page.waitForFunction(() => /تعذّر/.test(document.querySelector('#upgstatus').textContent), null, { timeout: 40000 }).then(() => true, () => false) && !(await L.page.$('.modal #updbanner')));
    await sleep(35000);
    check('the local edition: not linked, though it kept the address', (await S(L, () => [window.__sharik.core.overlay, window.__sharik.core.conns.size, window.__sharik.core.info.edition])).join() === 'false,0,local');
    await quit(L);
  } catch (e) { log('ERROR', e); fails++; }
  finally { await quit(A).catch(() => {}); fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); }
  log(fails ? `${fails} FAILED` : 'all passed');
  process.exit(fails ? 1 : 0);
})();
