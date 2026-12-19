// 2.2: what is deleted is really gone. A chat cleared and a contact removed take their photos and voice messages with
// them; a linked device that was off does not bring the contact back; one half done is finished at the next start; a
// person still in a shared group stays known for it only; added again, everything is as new.
// node test/deletes.js <desktop dir> <output dir>
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const DESK = process.argv[2], OUT = process.argv[3];
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
const check = (label, ok, extra = '') => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${!ok && extra ? ' — ' + extra : ''}`); if (!ok) failures++; };
const waitFor = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await Promise.resolve(fn()).catch(() => false)) return true; await sleep(150); } return false; };
const ev = (d, f, a) => d.page.evaluate(f, a);
async function launch(name, home) {
  fs.mkdirSync(home, { recursive: true });
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), SHARIK_PROFILE: name, SHARIK_DEBUG: '1', SHARIK_FAKE_MEDIA: '1', SHARIK_TEST_NET: '1' } });
  const page = await app.firstWindow();
  page.on('pageerror', e => { failures++; console.log(`FAIL [${name} pageerror]`, e.stack || e.message); });
  await page.waitForLoadState('domcontentloaded');
  return { app, page, name, home };
}
const quit = async d => { const done = new Promise(r => d.app.once('close', r)); await d.app.evaluate(({ app }) => app.quit()).catch(() => {}); await done; };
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
const myId = d => ev(d, () => window.__sharik.core.myId);
const NAME = 'deletes', PW = 'كلمة-سر-قوية-8';
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-deletes-')), home = n => path.join(base, n);
  let A, A2, B; const all = () => [A, A2, B].filter(Boolean);
  try {
    [A, A2, B] = await Promise.all(['a', 'a2', 'b'].map(n => launch(n, home(n))));
    await Promise.all([onboard(A, 'سارة'), onboard(A2, 'ثانٍ'), onboard(B, 'باسم')]); await pair(A, B, 'باسم');
    const a = await myId(A), b = await myId(B), a2 = await ev(A2, () => window.__sharik.core.devId);
    const ans = async (d, yes) => { const q = yes ? '#cfmok' : '#cfmno'; await d.page.waitForSelector(q); await d.page.click(q); await d.page.waitForSelector('.askov', { state: 'detached' }); };
    // everything this device still has of a chat, read from the storage itself
    const left = (d, chat) => ev(d, async chat => {
      const S = window.__sharik.S, k = window.__sharik.core, ms = (await S.messages.all()).filter(m => m.chat === chat), all = new Set((await S.messages.all()).map(m => m.id));
      const blobs = (await S.blobs.keys()).filter(x => typeof x === 'string' && (x.includes(chat) || (/^[0-9a-f]{24}$/.test(x) && (!all.has(x) || ms.some(m => m.id === x)))));
      const c = await S.contacts.get(chat) || await S.groups.get(chat);
      return { msgs: ms.length, blobs: blobs.length, kept: c ? c.via || 'group' : '', known: k.contacts.has(chat) || k.groups.has(chat) };
    }, chat);
    const none = x => !x.msgs && !x.blobs && !x.kept && !x.known;
    const voice = (d, to) => ev(d, to => window.__sharik.core.sendFile(to, new Blob([new Uint8Array(5000)], { type: 'audio/webm' }), 'voice', 'v.webm', { dur: 2 }).then(m => m && m.id), to);
    const has = (d, mid) => ev(d, m => window.__sharik.S.blobs.get(m).then(x => !!x && x.size === 5000), mid);
    const online = (d, id) => ev(d, i => window.__sharik.core.isOnline(i), id);
    const info = async () => { await ev(A, () => { document.querySelector('#modals').replaceChildren(); }); await A.page.click(`#list .row[data-chat="${b}"]`); await A.page.click('.head .mid'); await A.page.waitForSelector('#cremove'); };

    // ---- A2 linked to A
    await ev(A, pw => window.__sharik.core.link.linked, PW);
    await ev(A, () => document.querySelector('#modals').replaceChildren()); await A.page.click('#me > button:first-child'); await A.page.click('.tile[data-sec=devices]'); await A.page.click('#linknew');
    await A.page.click('#linkhist [data-hist=all]'); await A.page.fill('#linkpw', PW); await A.page.fill('#linkpw2', PW); await A.page.click('#linkgo'); await A.page.waitForSelector('#linkopen');
    await A2.page.click('#me > button:first-child'); await A2.page.click('.tile[data-sec=devices]'); await A2.page.click('#linkjoin');
    const row = A2.page.locator(`[data-link="${a}"]`); await row.waitFor({ timeout: 20000 }); await row.click();
    await Promise.all([A, A2].map(d => d.page.waitForSelector('#paircode', { timeout: 20000 }))); await A.page.click('#pairok'); await A2.page.click('#pairok');
    const linked = () => waitFor(() => ev(A, d => window.__sharik.core.link.mine.has(d), a2), 40000);
    check('A2 is linked, with B', await waitFor(() => ev(A2, b => window.__sharik.core.contacts.has(b), b), 30000) && await linked());

    // ---- a chat cleared
    const v1 = await voice(B, a); check('a voice message is on both of A\'s devices', await waitFor(async () => await has(A, v1) && await has(A2, v1), 30000));
    await info(); await A.page.locator('.dialog .btn.danger', { hasText: 'مسح سجل' }).click(); await ans(A, false); check('clearing is asked; no: all stays', await has(A, v1));
    await A.page.locator('.dialog .btn.danger', { hasText: 'مسح سجل' }).click(); await ans(A, true);
    check('cleared: its messages and what they carried', await waitFor(async () => { const x = await left(A, b); return !x.msgs && !x.blobs && x.known; }), JSON.stringify(await left(A, b)));
    // what older versions left behind, and what must not be touched
    await ev(A, async () => { const S = window.__sharik.S; await S.blobs.put('abababababababababababab', new Blob(['x'])); await S.blobs.put('tone-x', 1); });
    const v2 = await voice(B, a); await waitFor(async () => await has(A, v2) && await has(A2, v2), 30000);
    await A.page.reload(); await A.page.waitForSelector('#list .row');
    check('the next start clears what no message owns, and only that', await ev(A, () => window.__sharik.S.blobs.keys().then(k => !k.includes('abababababababababababab') && k.includes('tone-x'))) && await has(A, v2));

    // ---- groups: one shared, a channel, one to be deleted
    await waitFor(() => online(A, b), 40000); await linked();
    const mk = async (n, kind) => { const g = await ev(A, ([n, b, k]) => window.__sharik.core.createGroup(n, [b], k).then(g => g.id), [n, b, kind]); await waitFor(() => ev(B, g => !!window.__sharik.core.invites[g], g), 20000); await ev(B, g => window.__sharik.core.acceptInvite(g), g); await waitFor(() => ev(B, g => window.__sharik.core.groups.has(g), g), 20000); return g; };
    const chan = await mk('قناة', 'channel'), gone = await mk('ستحذف', 'group');
    check('a channel is a channel on the linked device too', await waitFor(() => ev(A2, c => window.__sharik.core.isChannel(c), chan), 20000));
    await waitFor(() => ev(A2, g => window.__sharik.core.groups.has(g), gone), 20000);
    await voice(B, gone); await waitFor(async () => (await left(A, gone)).blobs === 1 && (await left(A2, gone)).blobs === 1, 30000);

    // ---- removed while the linked device is off
    await quit(A2); A2 = null;
    await ev(A, c => window.__sharik.core.deleteGroup(c), chan); check('a group deleted: nothing of it is left', await ev(A, g => window.__sharik.core.deleteGroup(g), gone) === true && none(await left(A, gone)), JSON.stringify(await left(A, gone)));
    await info(); await A.page.click('#cremove'); const said = await A.page.textContent('.askov p'); await ans(A, false); check('removing is asked, by name; no: still there', said.includes('باسم') && (await left(A, b)).known);
    await A.page.click('#cremove'); await ans(A, true);
    check('said done only once checked', !!(await A.page.waitForSelector('.toast', { timeout: 5000 }).catch(() => null)) && (await A.page.textContent('.toast')).includes('حُذف'));
    check('removed: no contact, message, photo or voice is left', none(await left(A, b)), JSON.stringify(await left(A, b)));
    check('it is off the list and the chat is closed', !(await A.page.$(`#list .row[data-chat="${b}"]`)) && !(await A.page.$('#composer')));
    check('B is told to add again', await waitFor(() => ev(B, a => window.__sharik.core.contacts.get(a).needsRepair, a)));
    await sleep(3500); check('and still nothing a little later', none(await left(A, b)), JSON.stringify(await left(A, b)));

    // ---- the linked device comes back
    A2 = await launch('a2', home('a2')); await A2.page.waitForSelector('#list'); check('A2 is back', await linked());
    check('A2 removes it too, with everything', await waitFor(async () => none(await left(A2, b)) && none(await left(A2, gone)), 20000), JSON.stringify([await left(A2, b), await left(A2, gone)]));
    check('A did not get it back', none(await left(A, b)) && none(await left(A, gone)), JSON.stringify([await left(A, b), await left(A, gone)]));
    // a linked device before 2.2 sends the contact and a message of it again: refused, and told
    const told = await ev(A, async ([b, a2, spki]) => {
      const L = window.__sharik.core.link, conn = L.mine.get(a2), said = [], send = L._send.bind(L); L._send = (c, m) => { said.push(m.t); return send(c, m); };
      await L._onMessage(conn, { t: 'self-state', contacts: [{ id: b, ct: Date.now() + 1000, spki, name: 'باسم', via: 'code', added: 1 }], groups: [] });
      await L._onMessage(conn, { t: 'self-msg', m: { id: 'cdcdcdcdcdcdcdcdcdcdcdcd', chat: b, from: b, ts: Date.now(), kind: 'text', text: 'قديمة', state: 'unread' } });
      L._send = send; return said;
    }, [b, a2, await ev(B, () => window.__sharik.core.me.spki).then(() => ev(B, () => { const s = window.__sharik.core.me.spki; return btoa(String.fromCharCode(...new Uint8Array(s))); }))]);
    check('an older linked device cannot bring it back, and is told', none(await left(A, b)) && told.includes('self-cdel'), JSON.stringify([await left(A, b), told]));

    // ---- added again: as new, on both, and it stays
    await ev(A, () => document.querySelector('#modals').replaceChildren()); await pair(A, B, 'باسم');
    check('added again: on both devices', await waitFor(async () => (await left(A2, b)).kept === 'code' && (await left(A, b)).kept === 'code', 20000));
    const v3 = await voice(B, a); check('and messages come', await waitFor(async () => await has(A, v3) && await has(A2, v3), 30000));
    await A2.page.reload(); await A2.page.waitForSelector('#list .row'); await linked(); await sleep(1500);
    check('it stays after the devices meet again', (await left(A, b)).kept === 'code' && (await left(A2, b)).kept === 'code' && await has(A, v3) && await has(A2, v3));

    // ---- someone still in a shared group
    const g = await mk('مشتركة', 'group'); await waitFor(() => ev(A2, g => window.__sharik.core.groups.has(g), g), 20000);
    await info(); await A.page.click('#cremove'); check('the question says that a group is shared', /مشتركة/.test(await A.page.textContent('.askov p'))); await ans(A, true);
    const only = d => waitFor(async () => { const x = await left(d, b); return x.kept === 'group' && !x.msgs && !x.blobs && await ev(d, b => !window.__sharik.core.isDirect(b), b); }, 20000);
    check('known for the group only, on both devices', await only(A) && await only(A2), JSON.stringify([await left(A, b), await left(A2, b)]));
    await waitFor(() => online(A, b), 40000);
    await ev(B, ([a, g]) => { const k = window.__sharik.core; k.sendText(g, 'في المشتركة'); k.sendText(a, 'خاصة'); }, [a, g]);
    check('the group goes on', await waitFor(() => ev(A, g => window.__sharik.S.messages.chat(g).then(l => l.some(m => m.text === 'في المشتركة')), g), 20000));
    check('but nothing private is taken', !(await left(A, b)).msgs);

    // ---- cut off half way: written down, not done yet
    await pair(A, B, 'باسم'); const v4 = await voice(B, a); await waitFor(() => has(A, v4), 20000);
    await ev(A, async b => { const S = window.__sharik.S, g = await S.kv.get('gone'); await S.kv.set('gone', { ...g, [b]: Date.now() + 5 }); }, b);
    await A.page.reload(); await A.page.waitForSelector('#list');
    check('the next start finishes it', await waitFor(async () => { const x = await left(A, b); return !x.msgs && !x.blobs && x.kept !== 'code'; }), JSON.stringify(await left(A, b)));
  } catch (e) { console.log('ERR', e.stack); failures++; for (const d of all()) await d.page.screenshot({ path: path.join(OUT, NAME + '-err-' + d.name + '.png') }).catch(() => {}); }
  finally { for (const d of all()) await quit(d).catch(() => {}); fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }); }
  console.log(failures ? failures + ' FAILED' : 'ALL OK'); process.exit(failures ? 1 : 0);
})();
