// Tests for 1.3.5: members met only through a group are known for the group, not privately. B and C were
// each added by A, never by each other: in A's group they talk; privately B and C must add each other with the code.
// node test/groupauth.js <desktop dir> <output dir>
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
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-gauth-'));
  const A = await launch('a', path.join(base, 'a')), B = await launch('b', path.join(base, 'b')), Cc = await launch('c', path.join(base, 'c'));
  try {
    await onboard(A, 'المسؤول'); await onboard(B, 'باء'); await onboard(Cc, 'جيم');
    await pair(A, B, 'باء');
    await A.page.click('.backbtn').catch(() => {});
    await pair(A, Cc, 'جيم');
    const id = d => ev(d, () => window.__sharik.core.myId);
    const [a, b, c] = [await id(A), await id(B), await id(Cc)];
    const gid = await ev(A, ([b, c]) => window.__sharik.core.createGroup('العائلة', [b, c]).then(g => g.id), [b, c]);
    await waitFor(() => B.page.evaluate(gid => !!window.__sharik.core.invites[gid], gid), 20000); await B.page.evaluate(gid => window.__sharik.core.acceptInvite(gid), gid);
    await waitFor(() => Cc.page.evaluate(gid => !!window.__sharik.core.invites[gid], gid), 20000); await Cc.page.evaluate(gid => window.__sharik.core.acceptInvite(gid), gid);
    check('B knows C through the group, not directly', await waitFor(() => ev(B, c => { const k = window.__sharik.core; const x = k.contacts.get(c); return !!x && x.via === 'group' && !k.isDirect(c); }, c), 20000));
    check('the group works between B and C', await waitFor(() => ev(B, c => window.__sharik.core.isOnline(c), c), 30000));
    await ev(B, gid => window.__sharik.core.sendText(gid, 'سلام للجميع'), gid);
    check('a group message from B reaches C', await waitFor(() => ev(Cc, gid => window.__sharik.S.messages.byState('unread').then(l => l.some(m => m.chat === gid && m.text === 'سلام للجميع')), gid), 15000));

    // private: refused on the sender's side…
    check('B cannot write privately to C', (await ev(B, c => window.__sharik.core.sendText(c, 'خاص').then(m => m === null), c)));
    check('nor call C', (await ev(B, c => window.__sharik.calls.start(c, false), c)) === 'pairFirst');
    check('nor invite C to a game', (await ev(B, c => window.__sharik.games.invite(c, 'ttt', {}), c)) === 'pairFirst');
    check('nor add C to a group of its own', (await ev(B, c => window.__sharik.core.createGroup('س', [c]).then(g => g.members.length), c)) === 1);
    // …and on the receiver's side, whatever the sender's device does
    await ev(Cc, b => window.__sharik.core.sendTo(b, { t: 'msg', id: 'aaaaaaaaaaaaaaaaaaaaaaaa', ts: Date.now(), kind: 'text', text: 'دخيل' }), b);
    await ev(Cc, b => window.__sharik.core.sendTo(b, { t: 'msg', id: 'bbbbbbbbbbbbbbbbbbbbbbbb', ts: Date.now(), kind: 'file', file: { name: 'x.bin', size: 10 } }), b);
    await ev(Cc, b => window.__sharik.core.sendTo(b, { t: 'call', cid: 'cccccccccccccccccccccccc', video: false }), b);
    await sleep(2500);
    check('B keeps no private message or file from C', await ev(B, () => Promise.all([window.__sharik.S.messages.get('aaaaaaaaaaaaaaaaaaaaaaaa'), window.__sharik.S.messages.get('bbbbbbbbbbbbbbbbbbbbbbbb')]).then(l => l.every(x => !x))));
    check('and no call rings at B', !(await ev(B, () => window.__sharik.calls.call)));

    // the add dialog offers to add C (it said "added" before)
    await B.page.click('.me .iconbtn.primary');
    const row = B.page.locator('.dev', { hasText: 'جيم' });
    await row.waitFor({ timeout: 20000 });
    check('the add dialog offers "Add" for C, marked "from a group"', await row.locator('button').count() === 1 && (await row.textContent()).includes('من مجموعة'));
    await B.page.screenshot({ path: path.join(OUT, 'gauth-B-add.png') });
    await row.locator('button').click();
    await Promise.all([B.page.waitForSelector('#paircode', { timeout: 20000 }), Cc.page.waitForSelector('#paircode', { timeout: 20000 })]);
    // C says yes last and is slow to write it down: what B says meanwhile must not be lost
    await ev(Cc, () => { const t = window.__sharik.S.contacts, put = t.put; t.put = async c => { await new Promise(r => setTimeout(r, 1500)); return put(c); }; setTimeout(() => { t.put = put; }, 8000); });
    await B.page.click('#pairok'); await sleep(500); await Cc.page.click('#pairok');
    check('B\'s hello during that time is heard', await waitFor(() => ev(Cc, b => [...window.__sharik.core.conns.values()].some(x => x.peerId === b && x.hi), b), 12000));
    check('after the code, B and C are direct contacts', await waitFor(() => Promise.all([ev(B, c => window.__sharik.core.isDirect(c), c), ev(Cc, b => window.__sharik.core.isDirect(b), b)]).then(r => r.every(Boolean)), 15000));
    await waitFor(() => ev(B, c => window.__sharik.core.isOnline(c), c), 20000);
    await ev(B, c => window.__sharik.core.sendText(c, 'خاص الآن'), c);
    const okP = await waitFor(() => ev(Cc, () => Promise.all(['unread', 'read'].map(st => window.__sharik.S.messages.byState(st))).then(l => l.flat().some(m => m.text === 'خاص الآن'))), 15000);
    check('now B writes privately to C', okP, okP ? '' : JSON.stringify(await ev(B, c => { const k = window.__sharik.core; return Promise.all(['pending','sent','delivered','read','failed'].map(st => window.__sharik.S.messages.byState(st))).then(ls => ({ online: k.isOnline(c), mine: ls.flat().filter(m => m.text === 'خاص الآن').map(m => m.state + ':' + m.chat.slice(0,6)), c: c.slice(0,6), conn: [...k.conns.values()].map(x => x.peerId.slice(0,6) + '/' + x.initiator.slice(0,6)) })); }, c)) + ' C:' + JSON.stringify(await ev(Cc, b => Promise.all(['unread','read','failed'].map(st => window.__sharik.S.messages.byState(st))).then(ls => ({ got: ls.flat().filter(m => m.text === 'خاص الآن').map(m => m.state), conn: [...window.__sharik.core.conns.values()].map(x => x.peerId.slice(0,6) + '/' + x.initiator.slice(0,6)), b: b.slice(0,6) })), b)));
    check('the group still works', await ev(B, gid => window.__sharik.core.groups.get(gid).members.length === 3, gid));
  } catch (e) { console.log('ERROR', e); failures++; }
  finally {
    for (const d of [A, B, Cc]) await d.app.close().catch(() => {});
    const errs = errors.filter(e => !/Failed to load resource|net::/.test(e));
    check('no page errors', !errs.length, errs.join(' | '));
    console.log(failures ? `\n${failures} FAILED` : '\nALL OK');
    process.exit(failures ? 1 : 0);
  }
})();
