// Group calls and group pictures (2.4.0), with three devices: the caller picks whom to ring; the others see the call going
// on and who is in it, and ask to join; anyone in it, or only the owner and the admins (the group's choice), lets them
// in; hung up before anyone answered, the ringing stops for all at once; the call goes on while two are in it, whoever
// started it, and the last one alone ends it; a group video call; the group's picture (emblem or photo, with its mark),
// set by the owner or an admin only.
// node test/gcall.js <desktop dir> <output dir>
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const DESK = process.argv[2], OUT = process.argv[3];
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (what, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + what + (ok || !more ? '' : ' — ' + more)); if (!ok) fails++; };
const waitFor = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn().catch(() => false)) return true; await sleep(200); } return false; };

async function launch(name, home) {
  fs.mkdirSync(home, { recursive: true });
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), SHARIK_PROFILE: name, SHARIK_DEBUG: '1', SHARIK_FAKE_MEDIA: '1', SHARIK_TEST_NET: '1' } });
  const page = await app.firstWindow();
  page.on('pageerror', e => { console.log(`pageerror ${name}`, e.message); });
  await page.waitForLoadState('domcontentloaded');
  await page.setViewportSize({ width: 1200, height: 820 }).catch(() => {});
  return { app, page, name };
}
async function onboard(d, nm) {
  await d.page.waitForSelector('.onboard input[type=text]'); await d.page.fill('.onboard input[type=text]', nm);
  await d.page.click('.onboard .avgrid button:nth-child(3)'); await d.page.click('.onboard .btn.primary'); await d.page.waitForSelector('#list');
}
async function pair(a, b, bName) {
  await a.page.click('.me .iconbtn.primary');
  const btn = a.page.locator('.dev', { hasText: bName }).locator('button'); await btn.waitFor({ timeout: 20000 }); await btn.click();
  await Promise.all([a.page.waitForSelector('#paircode', { timeout: 20000 }), b.page.waitForSelector('#paircode', { timeout: 20000 })]);
  await a.page.click('#pairok'); await b.page.click('#pairok');
  await a.page.waitForSelector('.head'); await b.page.waitForSelector('.head');
  await sleep(500);
}
const ev = (d, fn, arg) => d.page.evaluate(fn, arg);
const call = d => ev(d, () => { const c = window.__sharik.gcalls.call; return c ? { step: c.step, peers: [...c.peers.values()].filter(p => p.pc && p.pc.connectionState === 'connected').map(p => p.id), cam: c.cam, asks: [...c.asks.keys()] } : null; });
const shot = (d, n) => d.page.screenshot({ path: path.join(OUT, `gcall-${d.name}-${n}.png`) });
const openChat = (d, name) => d.page.locator('#list .row', { hasText: name }).first().click();

(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-gcall-'));
  const A = await launch('a', path.join(base, 'a')), B = await launch('b', path.join(base, 'b')), C = await launch('c', path.join(base, 'c'));
  try {
    await onboard(A, 'Owner'); await onboard(B, 'Bee'); await onboard(C, 'Cee');
    await pair(A, B, 'Bee'); await pair(A, C, 'Cee');
    const id = d => ev(d, () => window.__sharik.core.myId);
    const [aId, bId, cId] = [await id(A), await id(B), await id(C)];
    const gid = await ev(A, async ids => (await window.__sharik.core.createGroup('Family', ids)).id, [bId, cId]);
    for (const d of [B, C]) { await waitFor(() => ev(d, g => !!window.__sharik.core.invites[g], gid), 20000); await ev(d, g => window.__sharik.core.acceptInvite(g), gid); }
    check('a group of three', await waitFor(() => ev(C, g => { const x = window.__sharik.core.groups.get(g); return !!x && x.members.length === 3; }, gid), 20000)
      && await waitFor(() => ev(B, g => { const x = window.__sharik.core.groups.get(g); return !!x && x.members.length === 3; }, gid), 20000));
    // B and C know each other through the group: their devices connect for the group's calls
    check('B and C connected (through the group)', await waitFor(() => ev(B, c => window.__sharik.core.isOnline(c), cId), 30000));
    for (const [d, n] of [[A, 'Family'], [B, 'Family'], [C, 'Family']]) await openChat(d, n);

    // ---------------------------------------------------------------- ring only those picked
    await A.page.click('#gcallbtn');
    await A.page.waitForSelector('#gcallpicks');
    check('the caller picks: nobody picked, the button waits', await A.page.isDisabled('#gcallgo'));
    await shot(A, 'pick');
    await A.page.click(`#gcallpicks input[value="${bId}"]`); await A.page.click('#gcallgo');
    check('B, picked, rings', await waitFor(() => B.page.isVisible('#gcalljoin'), 10000));
    await sleep(1500);
    check('C, not picked, does not ring', !(await C.page.isVisible('#gcalljoin')) && (await call(C)) === null);
    check('…but C sees the call going on, and who is in it', await waitFor(() => C.page.isVisible('#gcbarjoin'), 10000) && (await C.page.textContent('#gcbar')).includes('Owner'));
    await shot(C, 'bar');

    // ---------------------------------------------------------------- hung up before anyone answered: stops for all at once
    const t0 = Date.now();
    await A.page.click('#gcallend');
    check('the caller hangs up first: B stops ringing at once', await waitFor(async () => (await call(B)) === null, 4000), `${Date.now() - t0} ms`);
    check('…and the bar goes from C', await waitFor(async () => !(await C.page.isVisible('#gcbar')), 6000));

    // ---------------------------------------------------------------- asked to join, let in
    await A.page.click('#gcallbtn'); await A.page.click(`#gcallpicks input[value="${bId}"]`); await A.page.click('#gcallgo');
    await B.page.waitForSelector('#gcalljoin', { timeout: 10000 }); await B.page.click('#gcalljoin');
    check('A and B talk', await waitFor(async () => (await call(A))?.peers.includes(bId) && (await call(B))?.peers.includes(aId), 25000));
    check('C sees both in the call', await waitFor(async () => { const s = await C.page.textContent('#gcbar').catch(() => ''); return s.includes('Owner') && s.includes('Bee'); }, 30000));
    // C cannot step in without asking: a join with no invitation nor leave is not answered
    const sneaked = await ev(C, ([g, cid]) => { const x = window.__sharik.gcalls; return x.join(g, cid); }, [gid, await ev(A, () => window.__sharik.gcalls.call.cid)]);
    await sleep(5000);
    check('a member who neither was rung nor let in gets no answer', !((await call(A)).peers.includes(cId)) && !((await call(B)).peers.includes(cId)), String(sneaked));
    await ev(C, () => window.__sharik.gcalls.hangup()); await sleep(1500);
    await C.page.waitForSelector('#gcbarjoin', { timeout: 30000 }); await C.page.click('#gcbarjoin'); await C.page.click('#cfmok');
    check('those in it see C asking', await waitFor(async () => (await call(A))?.asks.includes(cId), 10000) && await waitFor(() => A.page.isVisible(`[data-let="${cId}"]`), 5000));
    await shot(A, 'ask');
    await A.page.click(`[data-let="${cId}"]`);
    check('let in: C talks with both', await waitFor(async () => { const c = await call(C); return !!c && c.peers.includes(aId) && c.peers.includes(bId); }, 30000));
    check('…and B stops showing the request', await waitFor(async () => !(await call(B)).asks.includes(cId), 5000));
    await shot(C, 'three');

    // ---------------------------------------------------------------- the call goes on without the one who started it
    await A.page.click('#gcallend');
    await sleep(8000);
    const bc = await call(B), cc = await call(C);
    check('the caller left: B and C still talk', bc && cc && bc.peers.includes(cId) && cc.peers.includes(bId), JSON.stringify({ bc, cc }));
    check('A sees the call going on, without itself', await waitFor(async () => { const s = await A.page.textContent('#gcbar').catch(() => ''); return s.includes('Bee') && s.includes('Cee') && !s.includes('Owner'); }, 30000));
    await B.page.click('#gcallend');
    check('the last one alone: the call ends', await waitFor(async () => (await call(C)) === null, 15000));
    check('…and nobody sees it going on any more', await waitFor(async () => !(await A.page.isVisible('#gcbar')), 15000));

    // ---------------------------------------------------------------- only the owner and the admins let in
    await ev(A, g => window.__sharik.core.updateGroup(g, { callJoin: 'staff' }), gid);
    check('the choice reaches the members', await waitFor(() => ev(B, g => window.__sharik.core.groups.get(g).callJoin === 'staff', gid)));
    await B.page.click('#gcallbtn'); await B.page.click(`#gcallpicks input[value="${cId}"]`); await B.page.click('#gcallgo');
    await C.page.waitForSelector('#gcalljoin', { timeout: 10000 }); await C.page.click('#gcalljoin');
    await waitFor(async () => (await call(B))?.peers.includes(cId), 25000);
    await A.page.waitForSelector('#gcbarjoin', { timeout: 30000 });
    // the owner asks: B and C are plain members and may not let anyone in
    check('nobody in it may let in: told at once', await ev(A, g => window.__sharik.gcalls.askJoin(g), gid) === 'noone');
    await ev(B, () => window.__sharik.gcalls.hangup()); await ev(C, () => window.__sharik.gcalls.hangup());
    await ev(A, g => window.__sharik.core.updateGroup(g, { callJoin: 'any' }), gid);
    await sleep(2000);

    // ---------------------------------------------------------------- a group video call
    await A.page.click('#gvcallbtn'); await A.page.click('#gcallall'); await A.page.click('#gcallgo');
    await B.page.waitForSelector('#gcalljoin', { timeout: 10000 });
    check('rung for a video call', (await B.page.textContent('.callscreen .who span')).length > 0 && await ev(B, () => window.__sharik.gcalls.call.video === true));
    await B.page.click('#gcalljoin');
    check('video: both cameras on', await waitFor(async () => { const a = await call(A), b = await call(B); return a && b && a.cam && b.cam && b.peers.includes(aId); }, 25000));
    check('…each sees the other\'s picture', await waitFor(() => ev(B, () => [...window.__sharik.gcalls.call.peers.values()].some(p => p.stream.getVideoTracks().length && p.cam)), 15000));
    await sleep(1000); await shot(B, 'video');
    for (const d of [A, B, C]) await ev(d, () => window.__sharik.gcalls.call && window.__sharik.gcalls.hangup());
    await sleep(2000);

    // ---------------------------------------------------------------- the group's picture
    await ev(A, g => window.__sharik.core.updateGroup(g, { pic: 'gl:3' }), gid);
    check('an emblem reaches the members, with the group mark', await waitFor(() => ev(B, g => window.__sharik.core.groups.get(g).pic === 'gl:3', gid)) && await waitFor(() => B.page.isVisible('.head .av.group .gmark')));
    await shot(B, 'emblem');
    const photo = await ev(A, () => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); g.fillStyle = '#f80'; g.fillRect(0, 0, 64, 64); return c.toDataURL('image/jpeg', .8); });
    await ev(A, ([g, p]) => window.__sharik.core.updateGroup(g, { pic: p }), [gid, photo]);
    check('a photo reaches them too', await waitFor(() => ev(C, ([g, p]) => window.__sharik.core.groups.get(g).pic === p, [gid, photo])) && await waitFor(() => C.page.isVisible('.head .av.group img')));
    await ev(B, g => window.__sharik.core.updateGroup(g, { pic: 'gl:1' }), gid);
    await sleep(2000);
    check('a plain member cannot change it', await ev(A, ([g, p]) => window.__sharik.core.groups.get(g).pic === p, [gid, photo]));
    // a forged group (from a plain member, newer version, another picture): ignored by the others
    await ev(B, ([g, c]) => { const k = window.__sharik.core, x = k.groups.get(g); const o = k._groupMsg({ ...x, v: x.v + 5, pic: 'gl:7' }, c); k.sendTo(c, o); }, [gid, cId]);
    await sleep(2000);
    check('…nor send it around the rules', await ev(C, ([g, p]) => window.__sharik.core.groups.get(g).pic === p, [gid, photo]));
    const svg = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64');
    await ev(A, ([g, p]) => window.__sharik.core.updateGroup(g, { pic: p }), [gid, svg]);
    check('a picture that could hold a script is never taken', await ev(A, g => window.__sharik.core.groups.get(g).pic === null, gid));
    // the picker in the group's info, for the owner
    await A.page.click('.head .mid'); await A.page.waitForSelector('#gpicbox');
    await A.page.click('#gpicbox [data-emblem="5"]'); await A.page.click('#gsave');
    check('picked in the info dialog and saved', await waitFor(() => ev(C, g => window.__sharik.core.groups.get(g).pic === 'gl:5', gid)));
    await shot(A, 'picked');
  } catch (e) { console.log('ERR', e.stack); fails++; }
  await Promise.all([A, B, C].map(d => d.app.close())).catch(() => {});
  console.log(fails ? fails + ' FAILED' : 'ALL OK');
  process.exit(fails ? 1 : 0);
})();
