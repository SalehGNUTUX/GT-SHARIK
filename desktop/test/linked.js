// Tests for 1.8: linked devices. A (the central device) links A2 (a new device) with "the last month" of history;
// B is A's contact. Then: B reaches both, messages and reads follow between A and A2, a call rings on both and
// stays with the one that answers, a contact on an older version gets A2's messages through A, and A2 takes over
// as the central device with the password (a wrong one refused), taking A off the list: A is erased, B refuses it.
// node test/linked.js <desktop dir> <output dir>
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const DESK = process.argv[2], OUT = process.argv[3];
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
const check = (label, ok, extra = '') => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${extra ? ' — ' + extra : ''}`); if (!ok) failures++; };
const errors = [];
const PW = 'كلمة-سر-قوية-8';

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
const waitFor = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn().catch(() => false)) return true; await sleep(250); } return false; };
const ev = (d, f, a) => d.page.evaluate(f, a);
// spec: { text, from, chat, states } (a message matching all that are given)
const hasMsg = (d, spec) => ev(d, q => window.__sharik.S.messages.all().then(l => l.some(m => (!q.text || m.text === q.text) && (!q.from || m.from === q.from) && (!q.chat || m.chat === q.chat) && (!q.states || q.states.includes(m.state)))), spec);
const DONE = ['sent', 'delivered', 'read'];

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-linked-'));
  const A = await launch('a', path.join(base, 'a')), A2 = await launch('a2', path.join(base, 'a2')), B = await launch('b', path.join(base, 'b'));
  try {
    await onboard(A, 'سارة'); await onboard(A2, 'جهاز جديد'); await onboard(B, 'باسم');
    await pair(A, B, 'باسم');
    const id = d => ev(d, () => window.__sharik.core.myId), dev = d => ev(d, () => window.__sharik.core.devId);
    const [a, a2dev, b] = [await id(A), await dev(A2), await id(B)];
    const gid = await ev(A, b => window.__sharik.core.createGroup('العائلة', [b]).then(g => g.id), b);
    await waitFor(() => B.page.evaluate(gid => !!window.__sharik.core.invites[gid], gid), 20000); await B.page.evaluate(gid => window.__sharik.core.acceptInvite(gid), gid);   // invited: in it once accepted (2.1)
    await ev(A, b => window.__sharik.core.sendText(b, 'رسالة حديثة'), b);
    check('B got the recent message', await waitFor(() => hasMsg(B, { text: 'رسالة حديثة' })));
    // an old message (two months ago) that "the last month" must leave behind
    await ev(A, b => window.__sharik.S.messages.put({ id: 'a1a1a1a1a1a1a1a1a1a1a1a1', chat: b, from: b, ts: Date.now() - 60 * 86400000, kind: 'text', text: 'رسالة قديمة', state: 'read' }), b);

    // ---------------------------------------------------------------- A opens linking from the settings (the UI)
    await A.page.keyboard.press('Escape').catch(() => {});
    await ev(A, () => document.querySelector('#modals').replaceChildren());
    await A.page.click('#me > button:first-child');
    await A.page.click('.tile[data-sec=devices]');
    await A.page.click('#linknew');
    await A.page.click('#linkhist [data-hist=month]');
    await A.page.fill('#linkpw', 'قصيرة');
    await A.page.fill('#linkpw2', 'قصيرة');
    await A.page.click('#linkgo');
    check('a short password is refused', !(await ev(A, () => window.__sharik.core.link.linked)));
    await A.page.fill('#linkpw', PW); await A.page.fill('#linkpw2', PW);
    await A.page.click('#linkgo');
    check('linking is open on A (ten minutes)', await waitFor(() => A.page.locator('#linkopen').count().then(n => n === 1)));
    check('A is now the central device of an account', await ev(A, () => { const L = window.__sharik.core.link; return L.central && L.devices().length === 1; }));
    await A.page.screenshot({ path: path.join(OUT, 'linked-A-open.png') });

    // ---------------------------------------------------------------- A2 joins
    await ev(A2, () => document.querySelector('#modals').replaceChildren());
    await A2.page.click('#me > button:first-child');
    await A2.page.click('.tile[data-sec=devices]');
    await A2.page.click('#linkjoin');
    const row = A2.page.locator(`[data-link="${a}"]`);
    await row.waitFor({ timeout: 20000 });
    await row.click();
    await Promise.all([A.page.waitForSelector('#paircode', { timeout: 20000 }), A2.page.waitForSelector('#paircode', { timeout: 20000 })]);
    check('both show the same code', (await A.page.textContent('#paircode')) === (await A2.page.textContent('#paircode')));
    await A.page.click('#pairok'); await A2.page.click('#pairok');
    check('A2 is linked: the same person as A', await waitFor(() => ev(A2, a => window.__sharik.core.myId === a && window.__sharik.core.link.linked, a), 30000));
    check('A2 has B and the group', await waitFor(() => ev(A2, ([b, g]) => window.__sharik.core.contacts.has(b) && window.__sharik.core.groups.has(g), [b, gid])));
    check('A2 has the recent message', await waitFor(() => hasMsg(A2, { text: 'رسالة حديثة' }), 20000));
    check('but not the one from two months ago', !(await hasMsg(A2, { text: 'رسالة قديمة' })));
    check('A2 has A\'s profile name', await ev(A2, () => window.__sharik.core.profile.name) === 'سارة');
    check('A lists two devices', await ev(A, () => window.__sharik.core.link.devices().length) === 2);
    check('A and A2 are linked live', await waitFor(() => ev(A, d => window.__sharik.core.link.mine.has(d), a2dev), 20000));
    await A2.page.screenshot({ path: path.join(OUT, 'linked-A2-joined.png') });

    // ---------------------------------------------------------------- B learns of A2 and reaches it
    check('B knows A2 is A\'s', await waitFor(() => ev(B, ([a, d]) => window.__sharik.core.personOf(d) === a, [a, a2dev]), 30000));
    check('B is connected to A2 too', await waitFor(() => ev(B, d => window.__sharik.core.conns.has(d), a2dev), 40000));
    await ev(A2, b => window.__sharik.core.sendText(b, 'من الجهاز الثاني'), b);
    check('B gets A2\'s message as from A', await waitFor(() => hasMsg(B, { text: 'من الجهاز الثاني', from: a })));
    check('A sees what A2 sent, delivered', await waitFor(() => hasMsg(A, { text: 'من الجهاز الثاني', states: DONE }), 20000));
    await ev(B, a => window.__sharik.core.sendText(a, 'رد باسم'), a);
    check('B\'s reply is on A', await waitFor(() => hasMsg(A, { text: 'رد باسم' })));
    check('and on A2', await waitFor(() => hasMsg(A2, { text: 'رد باسم' })));
    await ev(A2, b => window.__sharik.core.markRead(b), b);
    check('read on A2: read on A too', await waitFor(() => hasMsg(A, { text: 'رد باسم', states: ['read'] })));
    check('and B sees it read', await waitFor(() => hasMsg(B, { text: 'رد باسم', states: ['read'] })));
    await ev(A2, g => window.__sharik.core.sendText(g, 'في المجموعة'), gid);
    check('a group message from A2 reaches B', await waitFor(() => hasMsg(B, { chat: gid, text: 'في المجموعة' })));
    // reactions (1.10): the person's, whichever device they are made on or arrive at
    const rxOf = (d, who) => ev(d, async who => { const l = await window.__sharik.S.messages.all(), m = l.find(x => x.text === 'رد باسم'); return (m && m.rx && m.rx[who] || {}).e || ''; }, who);
    const bPid = await ev(B, () => window.__sharik.core.myId);
    await ev(A2, async () => { const l = await window.__sharik.S.messages.all(); await window.__sharik.core.react(l.find(x => x.text === 'رد باسم').id, '❤️'); });
    check('a reaction made on A2 is on A and at B, as A\'s', await waitFor(async () => (await rxOf(A, a)) === '❤️' && (await rxOf(B, a)) === '❤️', 20000));
    await ev(B, async () => { const l = await window.__sharik.S.messages.all(); await window.__sharik.core.react(l.find(x => x.text === 'رد باسم').id, '👍'); });
    check('B\'s reaction is on both of A\'s devices', await waitFor(async () => (await rxOf(A, bPid)) === '👍' && (await rxOf(A2, bPid)) === '👍', 20000));
    await ev(A, async () => { const l = await window.__sharik.S.messages.all(); await window.__sharik.core.react(l.find(x => x.text === 'رد باسم').id, ''); });
    check('taken back on A: gone everywhere', await waitFor(async () => !(await rxOf(A2, a)) && !(await rxOf(B, a)), 20000));

    // ---------------------------------------------------------------- a call rings on both, stays with the one that answers
    await ev(B, a => window.__sharik.calls.start(a, false), a);
    check('the call rings on A', await waitFor(() => ev(A, () => (window.__sharik.calls.call || {}).step === 'ringing')));
    check('and on A2', await waitFor(() => ev(A2, () => (window.__sharik.calls.call || {}).step === 'ringing')));
    await ev(A2, () => window.__sharik.calls.accept(false));
    check('A stops ringing once A2 answers', await waitFor(() => ev(A, () => !window.__sharik.calls.call)));
    check('the call is live between B and A2', await waitFor(() => ev(B, () => !!(window.__sharik.calls.call || {}).connected), 20000));
    await sleep(1500);
    await ev(B, () => window.__sharik.calls.hangup());
    check('the call ends on A2', await waitFor(() => ev(A2, () => !window.__sharik.calls.call)));
    check('one call in the log on A (from A2), not a missed one', await waitFor(() => ev(A, b => window.__sharik.S.messages.all().then(l => { const c = l.filter(m => m.kind === 'call' && m.chat === b); return c.length === 1 && c[0].call.status !== 'missed'; }), b)));

    // ---------------------------------------------------------------- B "on an older version": knows only A
    await ev(B, ([a, d]) => {
      const k = window.__sharik.core, c = k.contacts.get(a);
      delete c.acc; delete c.accDevs; delete c.accV; k._reindex();
      const t = k.trust.bind(k);
      k.trust = adding => { const x = t(adding); return { knows: (id, spki) => x.knows(id, spki) }; };       // ignores the account, like 1.7
      k.__old = true;
      const conn = k.conns.get(d); if (conn) conn.channel.close();
    }, [a, a2dev]);
    await sleep(1500);
    check('B is no longer connected to A2', !(await ev(B, d => window.__sharik.core.conns.has(d), a2dev)));
    await ev(A2, b => window.__sharik.core.sendText(b, 'عبر المركزي'), b);
    check('B (older) gets A2\'s message through A', await waitFor(() => hasMsg(B, { text: 'عبر المركزي', from: a }), 25000));
    check('A2 sees it delivered', await waitFor(() => hasMsg(A2, { text: 'عبر المركزي', states: DONE }), 20000));
    check('A2 does not count B as one to add again', !(await ev(A2, b => window.__sharik.core.contacts.get(b).needsRepair, b)));
    // B back to 1.8
    await ev(B, () => { const k = window.__sharik.core; delete k.trust; k.__old = false; });

    // ---------------------------------------------------------------- A2 takes over with the password; A is taken off
    check('a wrong password is refused', (await ev(A2, () => window.__sharik.core.link.takeOver('غلط-غلط-غلط', true))) === 'wrong');
    const nA = await ev(A2, () => window.__sharik.core.link.devices().length);
    check('the list is unchanged after it', nA === 2 && !(await ev(A2, () => window.__sharik.core.link.central)));
    // A stays away (lost): its links closed first
    await ev(A, () => { const k = window.__sharik.core; k._tick = () => {}; for (const c of [...k.conns.values(), ...k.link.mine.values()]) c.channel.close(); });
    await sleep(1000);
    check('the right password: A2 is the central device', (await ev(A2, p => window.__sharik.core.link.takeOver(p, true), PW)) === 'ok' && await ev(A2, () => window.__sharik.core.link.central));
    check('A is off the list', await ev(A2, a => !window.__sharik.core.link.devices().some(d => d.id === a), a));
    check('A2 is still the same person', await ev(A2, a => window.__sharik.core.myId === a, a));
    check('B learns the new list', await waitFor(() => ev(B, a => { const c = window.__sharik.core.contacts.get(a); return !!c.accDevs && !c.accDevs.some(d => d.id === a); }, a), 40000));
    check('B still reaches the person through A2', await waitFor(() => ev(B, a => window.__sharik.core.isOnline(a), a), 30000));
    // A comes back: refused by B, and erased once it hears of the new list
    check('B refuses A\'s old device', await ev(B, a => { const k = window.__sharik.core, c = k.contacts.get(a); return k.personOf(a) === null && !k.devicesOf(c).includes(a); }, a));
    await ev(A, () => { location.reload(); }).catch(() => {});
    check('A, back, is erased (starts as a new device)', await waitFor(() => A.page.locator('.onboard').count().then(n => n > 0), 60000));
    await B.page.screenshot({ path: path.join(OUT, 'linked-B.png') });
    await A2.page.screenshot({ path: path.join(OUT, 'linked-A2-central.png') });
  } catch (e) { console.log('ERROR', e); failures++; }
  finally {
    for (const d of [A, A2, B]) await d.app.close().catch(() => {});
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
  const bad = errors.filter(e => !/net::|Failed to load resource|ERR_/.test(e));
  check('no page errors', !bad.length, bad.slice(0, 3).join(' | '));
  console.log(failures ? `${failures} FAILED` : 'ALL OK');
  process.exit(failures ? 1 : 0);
})();
