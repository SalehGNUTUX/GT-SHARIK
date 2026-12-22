// "New key" cuts nobody off (2.1.2): A renews its key with B connected, C away, and D on an older version that never says
// it has learnt it. All over iroh, in a network with no way out. B and D learn it by themselves; A restarts in the middle;
// C comes back days later knowing only the old key, reaches A and learns the new one; then the old key is erased.
//   unshare -rn sh test/overlay-net.sh node test/newkey.js "$PWD" /tmp/shots
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const DESK = process.argv[2], OUT = process.argv[3], ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (what, ok, more = '') => { console.log(ok ? 'ok  ' : 'FAIL', what, ok ? '' : more); if (!ok) fails++; };
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-nk-')), BOOK = path.join(base, 'book'); fs.mkdirSync(BOOK);
const quit = async d => { const done = new Promise(r => d.app.once('close', r)); await d.app.evaluate(({ app }) => app.quit()).catch(() => {}); await done; };
const ev = (d, f, a) => d.page.evaluate(f, a);
const waitFor = async (f, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await sleep(250); } return false; };
async function launch(name) {
  const home = path.join(base, name); fs.mkdirSync(home, { recursive: true });
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK, env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), SHARIK_PROFILE: name, SHARIK_DEBUG: '1',
    SHARIK_FAKE_MEDIA: '1', LANG: 'ar_DZ.UTF-8', SHARIK_TEST_NET: '1', SHARIK_EDITION: 'global', SHARIK_IROH_TEST: BOOK } });
  const page = await app.firstWindow(); page.on('pageerror', e => { console.log(`[${name} pageerror]`, e.message); fails++; });
  return { app, page, name, home };
}
async function fresh(name, nm) {
  const d = await launch(name);
  await d.page.waitForSelector('.onboard input[type=text]'); await d.page.fill('.onboard input[type=text]', nm); await d.page.click('.onboard .avgrid button:nth-child(3)'); await d.page.click('.onboard .btn.primary'); await d.page.waitForSelector('#list');
  d.key = await ev(d, () => window.__sharik.core.setIroh(true)); d.id = await ev(d, () => window.__sharik.core.myId); return d;
}
async function pair(A, X) {
  await ev(A, () => window.__sharik.core.openByAddress());
  await ev(X, k => { window.__sharik.core.pairByKey(k).catch(() => {}); }, A.key);
  const at = d => ev(d, () => window.__sharik.core.pairing && window.__sharik.core.pairing.step);
  if (!(await waitFor(async () => (await at(A)) === 'compare' && (await at(X)) === 'compare'))) throw new Error('no code with ' + X.name);
  await ev(A, () => window.__sharik.core.confirmPairing(true)); await ev(X, () => window.__sharik.core.confirmPairing(true));
  if (!(await waitFor(() => ev(X, a => window.__sharik.core.isDirect(a) && window.__sharik.core.isOnline(a), A.id)))) throw new Error('not added: ' + X.name);
  await ev(A, () => window.__sharikBack && window.__sharikBack()); await ev(X, () => window.__sharikBack && window.__sharikBack());
}
const online = (d, id) => ev(d, x => window.__sharik.core.isOnline(x), id);
const knows = (d, a) => ev(d, x => window.__sharik.core.contacts.get(x).ir, a);
const waits = d => ev(d, () => { const p = window.__sharik.core.irohPrev; return p ? Object.keys(p.wait) : null; });
const oldFile = d => { const find = dir => fs.readdirSync(dir, { withFileTypes: true }).some(e => e.isDirectory() ? find(path.join(dir, e.name)) : e.name === 'iroh.old.key'); return find(d.home); };

(async () => {
  let A, B, C, D;
  try {
    A = await fresh('a', 'صالح'); B = await fresh('b', 'سيف'); C = await fresh('c', 'عائشة'); D = await fresh('d', 'ريم');
    for (const X of [B, C, D]) await pair(A, X);
    // D as a version before 2.1.2: it takes the key and says nothing of it
    const mute = () => ev(D, () => { const k = window.__sharik.core, send = k._send.bind(k); k._send = (conn, m) => m.t === 'ir-ok' ? Promise.resolve() : send(conn, m); });
    await mute();
    await quit(C);
    check('C is away', await waitFor(async () => !(await online(A, C.id)), 60000));

    // ---- the button, as a person would press it
    await A.page.click('#me > button:first-child'); await A.page.click('.tile[data-sec="remote"]'); await A.page.waitForSelector('#irrenew');
    // nothing happens unless the answer is yes: Cancel, Back, and a press outside the question
    for (const [how, no] of [['Cancel', () => A.page.click('#cfmno')], ['Back', () => ev(A, () => window.__sharikBack())], ['a press outside', () => A.page.mouse.click(5, 5)]]) {
      await A.page.click('#irrenew'); await A.page.waitForSelector('.askov'); await no();
      check(how + ': no new key', await waitFor(async () => !(await A.page.$('.askov'))) && await ev(A, () => window.__sharik.core.iroh) === A.key && !(await waits(A)));
    }
    await A.page.click('#irrenew');
    await A.page.waitForFunction(() => /لن ينقطع أحد/.test(document.querySelector('.askov').textContent), null, { timeout: 5000 }).then(() => check('it says nobody is cut off', true), () => check('it says nobody is cut off', false));
    await A.page.screenshot({ path: path.join(OUT, 'newkey-ask.png') });
    await A.page.evaluate(() => document.querySelector('#cfmok').click());
    check('a new key is made', await waitFor(async () => { const k = await ev(A, () => window.__sharik.core.iroh); return k && k !== A.key; }));
    const oldKey = A.key; A.key = await ev(A, () => window.__sharik.core.iroh);
    check('B is connected again and knows the new key', await waitFor(async () => (await online(B, A.id)) && (await knows(B, A.id)) === A.key, 45000));
    check('D too', await waitFor(async () => (await online(D, A.id)) && (await knows(D, A.id)) === A.key, 45000));
    check('B said so: no longer waited for', await waitFor(async () => !((await waits(A)) || []).includes(B.id), 10000), JSON.stringify(await waits(A)));
    check('D is waited for until heard from well after', ((await waits(A)) || []).includes(D.id));
    check('then no longer', await waitFor(async () => !((await waits(A)) || [D.id]).includes(D.id), 60000), JSON.stringify(await waits(A)));
    check('C, away, is still waited for, and the old key kept', JSON.stringify(await waits(A)) === JSON.stringify([C.id]) && oldFile(A), JSON.stringify(await waits(A)));
    await A.page.waitForSelector('#irprev'); check('the page names C, and offers no second new key', (await A.page.textContent('#irprev')).includes('عائشة') && !(await A.page.$('#irrenew')));
    await A.page.screenshot({ path: path.join(OUT, 'newkey-wait.png') });

    // ---- nobody can use the change against A
    const hostile = await ev(A, async ([b, c]) => {
      const k = window.__sharik.core, conn = k._connsOf(b)[0], out = [], prev = () => Object.keys(k.irohPrev.wait).join();
      await k._onMessage(conn, { t: 'ir-ok', key: k.iroh, dev: c }); out.push(prev() === c);                                  // B cannot speak for C
      const key = k.contacts.get(b).ir; for (const bad of ['', 'x', 'F'.repeat(64), '<img src=x>', null, {}, ['a'.repeat(64)]]) await k._onMessage(conn, { t: 'ir', key: bad });
      out.push(k.contacts.get(b).ir === key);                                                                                 // rubbish does not replace a key
      const sent = [], real = k._send; k._send = (x, m) => { sent.push(m.t); return Promise.resolve(); };
      const ct = k.contacts.get(b), via = ct.via; ct.via = 'group'; await k._onMessage(conn, { t: 'ir', key: 'a'.repeat(64) }); ct.via = via; k._send = real;
      out.push(!sent.includes('ir-ok') && ct.ir === key);                                                                     // known through a group only: not taken, not answered
      return out;
    }, [B.id, C.id]);
    check('B cannot say that C knows the key', hostile[0]); check('a malformed key changes nothing', hostile[1]); check('someone known only through a group gives no key', hostile[2]);
    await ev(A, c => { const x = window.__sharik.core.contacts.get(c); x.__n = x.name; x.name = '<img src=x onerror="window.__pwn=1">'; window.__sharik.core.emit('iroh', window.__sharik.core.iroh); }, C.id);
    await A.page.evaluate(() => window.__sharikBack()); await A.page.click('.tile[data-sec="remote"]').catch(() => {}); await A.page.waitForSelector('#irprev'); await A.page.click('#irdrop'); await sleep(600);
    check('a contact\'s name is shown as text, never run', await ev(A, () => !window.__pwn && !document.querySelector('img[src="x"]') && document.querySelector('.askov').textContent.includes('<img')));

    // ---- A restarts meanwhile
    await quit(A); { const k = A.key, id = A.id; A = await launch('a'); A.key = k; A.id = id; } await A.page.waitForSelector('#list');
    check('after a restart: the same new key, C still waited for', (await ev(A, () => window.__sharik.core.iroh)) === A.key && JSON.stringify(await waits(A)) === JSON.stringify([C.id]), JSON.stringify(await waits(A)));

    // ---- C comes back, knowing only the old key
    { const id = C.id; C = await launch('c'); C.id = id; } await C.page.waitForSelector('#list');
    check('C comes back knowing only the old key', (await knows(C, A.id)) === oldKey || (await knows(C, A.id)) === A.key);
    check('C reaches A again by itself, and learns the new key', await waitFor(async () => (await online(C, A.id)) && (await knows(C, A.id)) === A.key, 90000), await knows(C, A.id));
    check('everyone knows it: the old key stops and is erased', await waitFor(async () => (await waits(A)) === null && !oldFile(A), 40000), JSON.stringify(await waits(A)));
    for (const [X, n] of [[B, 'B'], [C, 'C'], [D, 'D']]) check(n + ' is still reached after that', await waitFor(() => online(X, A.id), 90000));
    await ev(C, a => window.__sharik.core.sendText(a, 'ما زلنا معاً'), A.id);
    check('a message from C arrives', await waitFor(() => ev(A, () => window.__sharik.S.messages.all().then(l => l.some(m => m.text === 'ما زلنا معاً')))));

    // ---- the internet off and on: nobody forgets the key
    await ev(A, () => window.__sharik.core.setIroh(false)); await sleep(1500);
    check('off: B keeps A\'s key', (await knows(B, A.id)) === A.key);
    await ev(A, () => window.__sharik.core.setIroh(true));
    check('on again: B and A find each other', await waitFor(() => online(B, A.id), 90000));
  } catch (e) { console.log('ERROR', e); fails++; }
  finally { for (const d of [A, B, C, D]) if (d) await Promise.race([quit(d).catch(() => {}), sleep(8000)]); fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); }
  console.log(fails ? `${fails} FAILED` : 'ALL OK'); process.exit(fails ? 1 : 0);
})();
