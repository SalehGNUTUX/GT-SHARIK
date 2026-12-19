// Groups by invitation and channels (2.1): nobody is in a group before accepting; a channel's followers see only
// those who run it and how many follow; reactions reach them as counts.
// node test/channel.js <desktop dir> <output dir>
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const DESK = process.argv[2], OUT = process.argv[3];
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
const check = (label, ok, extra = '') => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${extra ? ' — ' + extra : ''}`); if (!ok) failures++; };
const errors = [];

async function launch(name, home) {
  fs.mkdirSync(home, { recursive: true });
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), SHARIK_PROFILE: name, SHARIK_DEBUG: '1', SHARIK_FAKE_MEDIA: '1', SHARIK_TEST_NET: '1' } });
  const page = await app.firstWindow();
  page.on('pageerror', e => { errors.push(name + ': ' + e.message); console.log(`[${name} pageerror]`, e.message); });
  page.on('console', m => { if (m.type() === 'error') { errors.push(name + ': ' + m.text()); console.log(`[${name} console]`, m.text()); } });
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
async function pair(a, b, bName) {
  await a.page.click('.me .iconbtn.primary');
  const btn = a.page.locator('.dev', { hasText: bName }).locator('button'); await btn.waitFor({ timeout: 20000 }); await btn.click();
  await Promise.all([a.page.waitForSelector('#paircode', { timeout: 20000 }), b.page.waitForSelector('#paircode', { timeout: 20000 })]);
  await a.page.click('#pairok'); await b.page.click('#pairok');
  await a.page.waitForSelector('.head'); await b.page.waitForSelector('.head');
}
const waitFor = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(200); } return false; };
const online = d => d.page.evaluate(() => { const c = window.__sharik.core; return c.isOnline([...c.contacts.keys()][0]); });
const callStep = d => d.page.evaluate(() => { const c = window.__sharik.calls.call; return c ? c.step : null; });



const ev = (d, f, a) => d.page.evaluate(f, a);
const core = (d, f, a) => d.page.evaluate(([src, a]) => (0, eval)(src)(window.__sharik.core, a), [f.toString(), a]);
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-chan-'));
  const A = await launch('a', path.join(base, 'a')), B = await launch('b', path.join(base, 'b')), Cc = await launch('c', path.join(base, 'c'));
  try {
    await onboard(A, 'المالك'); await onboard(B, 'باء'); await onboard(Cc, 'جيم');
    await pair(A, B, 'باء');
    await A.page.click('.backbtn').catch(() => {});
    await pair(A, Cc, 'جيم');
    await A.page.click('.backbtn').catch(() => {});
    const id = d => ev(d, () => window.__sharik.core.myId);
    const [a, b, c] = [await id(A), await id(B), await id(Cc)];

    console.log('\n1. a group by invitation');
    await A.page.click('#newgroupbtn');
    check('the button offers a group and a channel', await A.page.locator('#menu button').count() === 2);
    await A.page.click('#menu button:first-child');
    await A.page.waitForSelector('#grouphint');
    await A.page.fill('.dialog input[type=text]', 'العائلة');
    await A.page.check(`.dialog .pick input[value="${b}"]`); await A.page.check(`.dialog .pick input[value="${c}"]`);
    await A.page.click('.dialog footer .btn.primary');
    await A.page.waitForSelector('.head .mid b >> text=العائلة');
    const gid = await core(A, k => [...k.groups.keys()][0]);
    check('nobody is in it before accepting', await core(A, (k, g) => k.groups.get(g).members.length === 1 && k.groups.get(g).invited.length === 2, gid));
    check('B gets a request, not the group', await waitFor(() => core(B, (k, g) => !!k.invites[g] && !k.groups.has(g), gid), 20000));
    await B.page.waitForSelector('#invbanner'); await B.page.screenshot({ path: path.join(OUT, 'chan-invbanner.png') });
    await B.page.click('#invbanner'); await B.page.waitForSelector('.invite [data-accept]');
    await B.page.screenshot({ path: path.join(OUT, 'chan-invite.png') });
    await B.page.click('[data-accept]');
    check('B accepted: in the group', await waitFor(() => core(B, (k, g) => k.groups.has(g) && !k.invites[g], gid), 20000));
    check('B sees only who accepted: not C (still invited)', await core(B, (k, a) => { const g = [...k.groups.values()][0]; return g.members.length === 2 && g.members.includes(a) && k.contacts.size === 1; }, a));
    check('C declines: never in it, A is told', (await waitFor(() => core(Cc, (k, g) => !!k.invites[g], gid), 20000)) && (await core(Cc, (k, g) => k.declineInvite(g), gid)) && await waitFor(() => core(A, (k, g) => !k.groups.get(g).invited.length && k.groups.get(g).members.length === 2, gid), 15000));
    check('C has no group and no request left', await core(Cc, (k, g) => !k.groups.has(g) && !k.invites[g], gid));
    // a forged group message (no invitation accepted): refused
    const push = (k, [a, how]) => {
      const l = k._connsOf(a), was = l.map(x => [x.hi, x.inv]), c = k.contacts.get(a), inv = c.inv;
      if (how === 'silent') for (const x of l) { x.hi = x.inv = undefined; }                 // a link just made: no hello yet
      if (how === 'older') for (const x of l) { x.hi = true; x.inv = false; }                // says it is an older version now
      if (how === 'silent') delete c.inv;
      return k._onGroup(a, { id: 'g:' + 'ab'.repeat(12), name: 'دخيلة', v: 1, owner: a, members: [{ id: a, spki: c.spki }, { id: k.myId, spki: 'x' }] })
        .then(() => { l.forEach((x, n) => { [x.hi, x.inv] = was[n]; }); c.inv = inv; return !k.groups.size; });
    };
    await waitFor(() => core(Cc, (k, a) => !!k.contacts.get(a).inv && k.isOnline(a), a), 20000);
    check('a group pushed without consent is refused', await core(Cc, push, [a, '']));
    check('also before its hello, on a link just made', await core(Cc, push, [a, 'silent']));
    check('also when it now says it is an older version', await core(Cc, push, [a, 'older']));

    console.log('\n2. a channel');
    await A.page.click('#newgroupbtn'); await A.page.click('#menu button:last-child');
    await A.page.fill('.dialog input[type=text]', 'أخبار العائلة');
    await A.page.check(`.dialog .pick input[value="${b}"]`); await A.page.check(`.dialog .pick input[value="${c}"]`);
    await A.page.click('.dialog footer .btn.primary');
    await A.page.waitForSelector('.head .mid b >> text=أخبار العائلة');
    const ch = await core(A, k => [...k.groups.values()].find(g => g.kind === 'channel').id);
    for (const d of [B, Cc]) { await waitFor(() => core(d, (k, g) => !!k.invites[g], ch), 20000); await core(d, (k, g) => k.acceptInvite(g), ch); }
    check('both follow', await waitFor(() => core(A, (k, g) => k.groups.get(g).members.length === 3, ch), 20000) && await waitFor(() => core(Cc, (k, g) => k.groups.has(g), ch), 15000));
    check('a follower sees the owner only, not the other follower', await waitFor(() => core(B, (k, [g, c]) => { const x = k.groups.get(g); return x && x.members.length === 2 && !x.members.includes(c) && !k.contacts.has(c); }, [ch, c]), 10000));
    check('and how many follow (2)', await waitFor(() => core(B, (k, g) => k.followers(k.groups.get(g)) === 2, ch), 10000));
    await B.page.locator('#list .row', { hasText: 'أخبار العائلة' }).click();
    check('a follower has no box: the follow bar', await B.page.waitForSelector('#followbar', { timeout: 10000 }).then(() => true).catch(() => false) && !(await B.page.$('#composer textarea')));
    check('no call nor game in a channel', !(await B.page.$('#gcallbtn')) && !(await B.page.$('#gamebtn')));
    check('the header says channel and the count', /قناة/.test(await B.page.textContent('.head .mid')) && /متابعان/.test(await B.page.textContent('.head .mid')));
    await B.page.screenshot({ path: path.join(OUT, 'chan-follower.png') });
    check('a follower cannot post', !(await core(B, (k, g) => k.canPost(g).ok, ch)));
    // a modified follower posts anyway: nobody keeps it
    await core(B, async (k, g) => { const save = k.canPost; k.canPost = () => ({ ok: true }); await k.sendText(g, 'منشور مزور'); k.canPost = save; }, ch);
    await sleep(1500);
    check('…and the owner does not keep its post', !(await core(A, (k, g) => window.__sharik.S.messages.chat(g, 20).then(l => l.some(m => m.text === 'منشور مزور')), ch)));
    await core(A, (k, g) => k.sendText(g, 'أول منشور'), ch);
    check('the post reaches both followers', await waitFor(() => core(B, (k, g) => window.__sharik.S.messages.chat(g, 20).then(l => l.some(m => m.text === 'أول منشور')), ch), 15000) && await waitFor(() => core(Cc, (k, g) => window.__sharik.S.messages.chat(g, 20).then(l => l.some(m => m.text === 'أول منشور')), ch), 15000));
    const pm = await core(A, (k, g) => window.__sharik.S.messages.chat(g, 20).then(l => l.find(m => m.text === 'أول منشور').id), ch);
    await core(B, (k, m) => k.react(m, '❤️'), pm); await core(Cc, (k, m) => k.react(m, '👍'), pm);
    check('the owner sees who reacted', await waitFor(() => core(A, (k, [m, b, c]) => window.__sharik.S.messages.get(m).then(x => x.rx && x.rx[b] && x.rx[c]), [pm, b, c]), 15000));
    check('a follower gets counts only, no names', await waitFor(() => core(B, (k, [m, c]) => window.__sharik.S.messages.get(m).then(x => x.rxSum && x.rxSum.s['👍'] === 1 && x.rxSum.s['❤️'] === 1 && !(x.rx || {})[c]), [pm, c]), 15000));
    await B.page.waitForSelector('.rxs'); await B.page.click('.rxs'); await B.page.waitForSelector('#rxwho');
    check('the reactions sheet shows numbers, not people', await B.page.locator('#rxwho .rxcount').count() === 2 && !/جيم/.test(await B.page.textContent('#rxwho')));
    await B.page.screenshot({ path: path.join(OUT, 'chan-rx.png') });
    await B.page.keyboard.press('Escape'); await B.page.evaluate(() => document.querySelector('#rxwho') && document.querySelector('#rxwho').closest('.overlay').remove());
    // mute, then unfollow
    await B.page.click('#quietbtn');
    check('mute: the channel is quiet', await waitFor(async () => await core(B, (k, g) => k.isQuiet(g), ch) && /تشغيل/.test(await B.page.textContent('#quietbtn')), 5000));
    console.log('\n3. an admin');
    await core(A, (k, [g, c]) => k.updateGroup(g, { admin: [c] }), [ch, c]);
    check('the new admin sees the followers', await waitFor(() => core(Cc, (k, [g, b]) => { const x = k.groups.get(g); return x && x.members.includes(b) && k.staff(x); }, [ch, b]), 15000));
    check('and may post', await core(Cc, (k, g) => k.canPost(g).ok, ch));
    await core(Cc, (k, g) => k.sendText(g, 'من المشرف'), ch);
    check('B gets the admin post', await waitFor(() => core(B, (k, g) => window.__sharik.S.messages.chat(g, 20).then(l => l.some(m => m.text === 'من المشرف')), ch), 15000));
    check('B now knows C only as one who runs it', await core(B, (k, [g, c]) => k.staff(k.groups.get(g), c), [ch, c]));
    await B.page.click('#unfollowbtn'); await B.page.click('#cfmok');
    check('unfollow: gone from B', await waitFor(() => core(B, (k, g) => !k.groups.has(g), ch), 10000));
    check('the owner counts one follower less', await waitFor(() => core(A, (k, g) => k.followers(k.groups.get(g)) === 0 && k.groups.get(g).members.length === 2, ch), 15000));
    console.log('\n4. inviting later, and cancelling');
    await A.page.locator('#list .row', { hasText: 'أخبار العائلة' }).click();
    await core(A, (k, [g, b]) => k.updateGroup(g, { add: [b] }), [ch, b]);
    check('B is asked again', await waitFor(() => core(B, (k, g) => !!k.invites[g], ch), 15000));
    await core(A, (k, [g, b]) => k.updateGroup(g, { uninvite: [b] }), [ch, b]);
    check('cancelled: the request is gone from B', await waitFor(() => core(B, (k, g) => !k.invites[g], ch), 15000));
  } catch (e) { console.log('ERR', e.stack); failures++; }
  finally {
    for (const d of [A, B, Cc]) await d.app.close().catch(() => {});
    try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }); } catch (e) {}
    const errs = errors.filter(e => !/Failed to load resource|net::/.test(e));
    check('no page errors', !errs.length, errs.join(' | '));
    console.log(failures ? `\n${failures} FAILED` : '\nALL OK');
    process.exit(failures ? 1 : 0);
  }
})();
