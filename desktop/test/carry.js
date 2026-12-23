// Tests for 2.4.2: a member met only through a group, that this device cannot reach, still gets its group messages:
// carried by another member who reaches both, signed by the sender (the carrier can neither change them nor make one
// up); the receipts come back the same way; until then the tick says "on the way to some". Then: asking that member to
// talk privately, accepted by both (the same safety code on both sides). And the group owner turning teams off.
// node test/carry.js <desktop dir> <output dir>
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
// this device and that one no longer reach each other (as two members far apart, each knowing only the group's owner)
const block = (d, other) => ev(d, o => {
  const k = window.__sharik.core; k.__orig = { _conn: k._conn, isOnline: k.isOnline, _connsOf: k._connsOf };
  k._conn = function (id) { return id === o ? null : k.__orig._conn.call(k, id); };
  k.isOnline = function (id) { return id === o ? false : k.__orig.isOnline.call(k, id); };
  k._connsOf = function (id) { return id === o ? [] : k.__orig._connsOf.call(k, id); };
}, other);
const unblock = d => ev(d, () => { const k = window.__sharik.core; Object.assign(k, k.__orig); });
const has = (d, mid) => ev(d, mid => window.__sharik.S.messages.get(mid).then(m => m ? { from: m.from, text: m.text, state: m.state, kind: m.kind, size: m.file && m.file.size } : null), mid);

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-carry-'));
  const A = await launch('a', path.join(base, 'a')), B = await launch('b', path.join(base, 'b')), Cc = await launch('c', path.join(base, 'c'));
  try {
    await onboard(A, 'أنس'); await onboard(B, 'باء'); await onboard(Cc, 'إسماعيل');
    await pair(A, B, 'باء');
    await A.page.click('.backbtn').catch(() => {});
    await pair(A, Cc, 'إسماعيل');
    const id = d => ev(d, () => window.__sharik.core.myId);
    const [a, b, c] = [await id(A), await id(B), await id(Cc)];
    const gid = await ev(A, ([b, c]) => window.__sharik.core.createGroup('AIS', [b, c]).then(g => g.id), [b, c]);
    await waitFor(() => B.page.evaluate(gid => !!window.__sharik.core.invites[gid], gid), 20000); await B.page.evaluate(gid => window.__sharik.core.acceptInvite(gid), gid);
    await waitFor(() => Cc.page.evaluate(gid => !!window.__sharik.core.invites[gid], gid), 20000); await Cc.page.evaluate(gid => window.__sharik.core.acceptInvite(gid), gid);
    check('B and C know each other through the group only', await waitFor(() => ev(B, c => { const k = window.__sharik.core; const x = k.contacts.get(c); return !!x && x.via === 'group' && k.groups.get([...k.groups.keys()][0]).members.length === 3; }, c), 30000));
    await waitFor(() => ev(B, c => window.__sharik.core.isOnline(c), c), 30000);
    await block(B, c); await block(Cc, b);

    // 1. nobody carries yet: reached A, on the way to C
    await ev(A, () => { const k = window.__sharik.core; k.__onCarry = k._onCarry; k._onCarry = () => {}; });
    await B.page.locator('#list .row', { hasText: 'AIS' }).click(); await B.page.waitForSelector('.composer');
    const m1 = await ev(B, gid => window.__sharik.core.sendText(gid, 'وصلت إلى أنس فقط').then(m => m.id), gid);
    check('A has it straight from B', await waitFor(() => has(A, m1).then(x => !!x), 15000));
    check('…the tick says "reached some, on the way to C"', await B.page.waitForSelector('.meta .part', { timeout: 15000 }).then(() => true, () => false));
    check('…which names C', /إسماعيل/.test(await B.page.getAttribute('.meta .part', 'title') || ''));
    // 2.4.6: the tick has no tap of its own (it showed a note and kept the chat from opening from the list)
    check('…and no tap of its own, in the chat or in the list', await B.page.evaluate(() => [...document.querySelectorAll('.part')].every(s => !s.onclick && s.getAttribute('role') !== 'button')));
    await B.page.screenshot({ path: path.join(OUT, 'carry-part.png') });

    // 2. A carries it: C gets it from B (signed by B), its receipt comes back
    await ev(A, () => { const k = window.__sharik.core; k._onCarry = k.__onCarry; });
    await ev(B, mid => { const k = window.__sharik.core; k.carried.clear(); return k._carryPending(mid); }, m1);
    const got = await waitFor(() => has(Cc, m1).then(x => !!x && x.from === b), 20000);
    check('carried by A, C has B\'s message, from B', got, JSON.stringify(await has(Cc, m1)));
    check('…and B hears that it reached C', await waitFor(() => ev(B, ([mid, c]) => window.__sharik.S.messages.get(mid).then(m => !!m.acks[c]), [m1, c]), 20000));
    check('…the tick is whole again', await waitFor(() => B.page.evaluate(() => !document.querySelector('.meta .part')), 10000));
    await Cc.page.locator('#list .row', { hasText: 'AIS' }).click(); await Cc.page.waitForSelector('.composer');
    check('C reading it is told to B the same way', await waitFor(() => ev(B, ([mid, c]) => window.__sharik.S.messages.get(mid).then(m => m.acks[c] === 'read'), [m1, c]), 20000));

    // 3. a carrier that changes what it carries, or makes one up: refused
    await ev(A, () => { const k = window.__sharik.core; k._onCarry = (conn, m) => { if (m.env && m.env.o && m.env.o.text) m.env.o.text = 'مزوّر'; return k.__onCarry(conn, m); }; });
    const m2 = await ev(B, gid => window.__sharik.core.sendText(gid, 'نصّ أصلي').then(m => m.id), gid);
    await sleep(12000);
    check('a message changed on the way is refused', !(await has(Cc, m2)), JSON.stringify(await has(Cc, m2)));
    await ev(A, () => { const k = window.__sharik.core; k._onCarry = k.__onCarry; });
    const forged = await ev(A, ([gid, b, c]) => { const k = window.__sharik.core; const id = 'abcabcabcabcabcabcabcabc';
      return k._carryEnv(gid, { t: 'msg', id, ts: Date.now(), kind: 'text', g: gid, text: 'باسم باء' }).then(env => { env.from = b; k.sendTo(c, { t: 'g-carried', env }); return id; }); }, [gid, b, c]);
    await sleep(3000);
    check('one made up in another member\'s name is refused', !(await has(Cc, forged)));

    // 4. a voice message carried whole
    const m3 = await ev(B, gid => { const bytes = new Uint8Array(3000).map((_, i) => i % 251); return window.__sharik.core.sendFile(gid, new Blob([bytes], { type: 'audio/webm' }), 'voice', 'voice.webm', { dur: 2 }).then(m => m.id); }, gid);
    check('a voice message is carried whole', await waitFor(() => has(Cc, m3).then(x => !!x && x.kind === 'voice' && x.size === 3000 && x.state !== 'receiving'), 25000), JSON.stringify(await has(Cc, m3)));
    check('…its bytes as sent', await ev(Cc, mid => window.__sharik.S.blobs.get(mid).then(async bl => { const u = new Uint8Array(await bl.arrayBuffer()); return u.length === 3000 && u.every((v, i) => v === i % 251); }), m3));

    // 5. asking C to talk privately: both say yes, both see the same safety code
    const codes = [await ev(B, c => window.__sharik.core.safetyCode(c), c), await ev(Cc, b => window.__sharik.core.safetyCode(b), b)];
    check('the same safety code on both sides', /^\d{5}( \d{5}){5}$/.test(codes[0]) && codes[0] === codes[1], JSON.stringify(codes));
    const asked = await ev(B, c => window.__sharik.core.askPrivate(c), c);
    check('B asks C (through A)', asked === true && await ev(B, c => window.__sharik.core.privateState(c), c) === 'asked', String(asked));
    check('C is asked, and told in the group', await waitFor(() => ev(Cc, b => window.__sharik.core.privateState(b) === 'asks', b), 20000)
      && await waitFor(() => ev(Cc, gid => window.__sharik.S.messages.chat(gid, 50).then(l => l.some(m => m.text === 'dm-asked')), gid), 5000));
    check('…not yet direct on either side', !(await ev(B, c => window.__sharik.core.isDirect(c), c)) && !(await ev(Cc, b => window.__sharik.core.isDirect(b), b)));
    await ev(Cc, b => window.__sharik.core.acceptPrivate(b), b);
    check('C says yes: direct contacts on both sides', await waitFor(() => Promise.all([ev(B, c => window.__sharik.core.isDirect(c), c), ev(Cc, b => window.__sharik.core.isDirect(b), b)]).then(r => r.every(Boolean)), 20000));
    // an old request said again (by the carrier) is not news
    await unblock(B); await unblock(Cc);
    await waitFor(() => ev(B, c => window.__sharik.core.isOnline(c), c), 30000);
    await ev(B, c => window.__sharik.core.sendText(c, 'خاص بعد الموافقة'), c);
    check('now B writes privately to C', await waitFor(() => ev(Cc, () => Promise.all(['unread', 'read'].map(st => window.__sharik.S.messages.byState(st))).then(l => l.flat().some(m => m.text === 'خاص بعد الموافقة'))), 20000));

    // 6. teams in the group's games: the owner's choice
    await ev(A, gid => window.__sharik.core.updateGroup(gid, { teams: false }), gid);
    check('the owner turns teams off: every member knows', await waitFor(() => Promise.all([B, Cc].map(d => ev(d, gid => window.__sharik.core.groups.get(gid).teams === false, gid))).then(r => r.every(Boolean)), 20000));
    await ev(B, gid => window.__sharik.core.updateGroup(gid, { teams: true }).catch(() => {}), gid);
    await sleep(3000);
    check('a member cannot turn them back on', await ev(A, gid => window.__sharik.core.groups.get(gid).teams === false, gid));
  } catch (e) { console.log('ERROR', e); failures++; }
  finally {
    for (const d of [A, B, Cc]) await d.app.close().catch(() => {});
    const errs = errors.filter(e => !/Failed to load resource|net::/.test(e));
    check('no page errors', !errs.length, errs.join(' | '));
    console.log(failures ? `\n${failures} FAILED` : '\nALL OK');
    process.exit(failures ? 1 : 0);
  }
})();
