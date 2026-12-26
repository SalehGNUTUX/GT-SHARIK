// 2.5.3: the app's data encrypted with the app lock. Turned on from the settings: everything kept is sealed (nothing of
// the messages, the contacts or the files left readable on the disk), the app goes on as before, and after a restart
// nothing runs until the lock is given. A new password wraps the key again; a migration stopped half way leaves every
// record whole and goes on at the next start; turning the lock off opens everything again; forgotten: erase and start.
// node test/v253.js <desktop dir> <output dir>
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const DESK = process.argv[2], OUT = process.argv[3];
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
let fails = 0;
const check = (what, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + what + (ok || !more ? '' : ' — ' + more)); if (!ok) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PW = 'كلمة-سر-قوية-9', PW2 = 'أخرى-أقوى-2026';
async function launch(name, home) {
  fs.mkdirSync(home, { recursive: true });
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), SHARIK_PROFILE: name, SHARIK_DEBUG: '1', SHARIK_FAKE_MEDIA: '1', SHARIK_TEST_NET: '1' } });
  const page = await app.firstWindow(); await page.waitForLoadState('domcontentloaded');
  await page.setViewportSize({ width: 1280, height: 860 }).catch(() => {});
  page.on('pageerror', e => { console.log('pageerror', name, e.message); fails++; });
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log(`[${name} ${m.type()}]`, m.text().slice(0, 400)); });
  return { app, page, home };
}
async function onboard(d, nm) {
  await d.page.waitForSelector('.onboard input[type=text]'); await d.page.fill('.onboard input[type=text]', nm);
  await d.page.click('.onboard .avgrid button:nth-child(3)'); await d.page.click('.onboard .btn.primary'); await d.page.waitForSelector('#list');
}
const waitFor = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn().catch(() => false)) return true; await sleep(250); } return false; };

// everything in the app's database as it is on the disk: the words looked for in every string and every byte array
const RAW = async (page, words) => page.evaluate(async words => {
  const dbs = (await indexedDB.databases()).map(d => d.name).filter(n => /sharik/i.test(n || ''));
  const found = new Set(); let records = 0, sealed = 0;
  const dec = new TextDecoder('utf-8', { fatal: false });
  const look = s => { for (const w of words) if (s.includes(w)) found.add(w); };
  const walk = (x, depth = 0) => {
    if (depth > 12 || x === null || x === undefined) return;
    if (typeof x === 'string') { look(x); return; }
    if (x instanceof Uint8Array || x instanceof ArrayBuffer) { look(dec.decode(x)); return; }
    if (ArrayBuffer.isView(x)) { look(dec.decode(new Uint8Array(x.buffer))); return; }
    if (x instanceof Blob) return;                       // (looked at below, as bytes)
    if (typeof x === 'object') for (const k of Object.keys(x)) { look(k); walk(x[k], depth + 1); }
  };
  const blobs = [];
  for (const name of dbs) {
    const db = await new Promise((res, rej) => { const r = indexedDB.open(name); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    for (const st of db.objectStoreNames) {
      const all = await new Promise((res, rej) => { const r = db.transaction(st).objectStore(st).getAll(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
      for (const v of all) {
        records++; if (v && v.__x instanceof Uint8Array) sealed++;
        walk(v);
        const each = (x, d = 0) => { if (d > 6 || !x || typeof x !== 'object') return; if (x instanceof Blob) blobs.push(x); else for (const k of Object.keys(x)) each(x[k], d + 1); };
        each(v);
      }
    }
    db.close();
  }
  for (const b of blobs) look(dec.decode(await b.arrayBuffer()));
  return { found: [...found], records, sealed, dbs: dbs.length };
}, words);

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-v253-'));
  const A = await launch('a', path.join(base, 'a')), B = await launch('b', path.join(base, 'b'));
  const P = A.page, Q = B.page;
  try {
    await onboard(A, 'صاحبالجهاز'); await onboard(B, 'صديقسري');
    await P.click('.me .iconbtn.primary');
    const btn = P.locator('.dev', { hasText: 'صديقسري' }).locator('button'); await btn.waitFor({ timeout: 20000 }); await btn.click();
    await Promise.all([P.waitForSelector('#paircode', { timeout: 20000 }), Q.waitForSelector('#paircode', { timeout: 20000 })]);
    await P.click('#pairok'); await Q.click('#pairok'); await P.waitForSelector('.composer');
    const aId = await P.evaluate(() => __sharik.core.myId), bId = await Q.evaluate(() => __sharik.core.myId);
    const has = (page, text) => page.evaluate(t => __sharik.S.messages.all().then(l => l.some(m => m.text === t)), text);

    // ---------------------------------------------------------------- before: chats, a file kept in the app
    await P.evaluate(b => __sharik.core.sendText(b, 'نص-سري-قبل-التشفير'), bId);
    await Q.evaluate(a => __sharik.core.sendText(a, 'رد-سري-قبل-التشفير'), aId);
    check('the chats go both ways', await waitFor(() => has(Q, 'نص-سري-قبل-التشفير')) && await waitFor(() => has(P, 'رد-سري-قبل-التشفير')));
    await P.evaluate(() => __sharik.S.blobs.put('tfile', { name: 'x.txt', blob: new Blob(['محتوى-ملف-سري-جدا'], { type: 'text/plain' }) }));
    const WORDS = ['نص-سري-قبل-التشفير', 'رد-سري-قبل-التشفير', 'محتوى-ملف-سري-جدا', 'صديقسري'];
    let raw = await RAW(P, WORDS);
    check('before: the words are there on the disk, as expected (the scan works)', raw.dbs >= 1 && WORDS.every(w => raw.found.includes(w)), JSON.stringify(raw));

    // ---------------------------------------------------------------- turned on from the settings
    await P.evaluate(pw => __sharik.lock.set(pw, 'pw'), PW);
    const sec = async pw => {
      await P.click('.bar .chip:last-of-type');
      if (await P.waitForSelector('#lock[data-kind=gate]', { timeout: 3000 }).then(() => true, () => false)) { await P.fill('#lockpw', pw); await P.press('#lockpw', 'Enter'); }
      await P.waitForSelector('[data-sec=privacy]'); await P.click('[data-sec=privacy]'); await P.waitForSelector('#lockset');
    };
    await sec(PW);
    check('the switch is in the lock\'s settings, off', await P.isVisible('#vaultrow') && !(await P.isChecked('#vaulton')));
    await P.click('#vaulton');
    check('turning it on warns first (a forgotten lock cannot open it; Downloads are not encrypted)', await P.waitForSelector('#vaultwarn', { timeout: 5000 }).then(() => true, () => false) && (await P.textContent('#vaultwarn')).length > 40);
    await P.screenshot({ path: path.join(OUT, 'vault-warn.png') });
    await P.fill('#vaultpw', 'خطأ-خطأ-خطأ'); await P.press('#vaultpw', 'Enter'); await sleep(1500);
    check('a wrong lock: not turned on', !(await P.evaluate(() => __sharik.vault.enabled)));
    await P.fill('#vaultpw', PW); await P.press('#vaultpw', 'Enter');
    check('the right one: on, and everything sealed', await waitFor(() => P.evaluate(() => __sharik.vault.enabled && !__sharik.vault.running && __sharik.vault.meta.done), 30000));
    const left = await P.evaluate(async () => {
      const out = [];
      const hasKey = (x, d = 0) => d < 6 && !!x && typeof x === 'object' && (x instanceof CryptoKey || Object.values(x).some(v => hasKey(v, d + 1)));
      for (const [st, k] of await __sharik.S.inClear()) out.push({ st, k, key: st === 'kv' && hasKey(await __sharik.S.kv.get(k)) });
      return out;
    });
    check('in the clear only what holds keys the app cannot read either', left.every(x => x.key), JSON.stringify(left.filter(x => !x.key)));
    raw = await RAW(P, WORDS);
    check('on the disk: no message, no contact name, no file content readable', raw.found.length === 0 && raw.sealed > 4, JSON.stringify(raw));
    check('what the vault keeps about itself holds no key in the clear', await P.evaluate(() => { const m = __sharik.vault.meta; return !!m.w && m.w.length > 60 && !('raw' in m) && !('key' in m); }));
    await P.click('.dialog header .iconbtn:last-of-type').catch(() => {});

    // ---------------------------------------------------------------- the app goes on as before
    check('the messages read as before', await has(P, 'نص-سري-قبل-التشفير') && await has(P, 'رد-سري-قبل-التشفير'));
    check('the file kept in the app reads as before', await P.evaluate(async () => { const f = await __sharik.S.blobs.get('tfile'); return f.name === 'x.txt' && (await f.blob.text()) === 'محتوى-ملف-سري-جدا'; }));
    await Q.evaluate(a => __sharik.core.sendText(a, 'وصلت-بعد-التشفير'), aId);
    check('a new message arrives', await waitFor(() => has(P, 'وصلت-بعد-التشفير')));
    await P.evaluate(b => __sharik.core.sendText(b, 'أرسلت-بعد-التشفير'), bId);
    check('and one goes out', await waitFor(() => has(Q, 'أرسلت-بعد-التشفير')));
    await P.locator('#list .row').first().click(); await P.waitForSelector('.composer');
    check('the chat shows them', await waitFor(() => P.evaluate(() => document.querySelector('.msgs').textContent.includes('وصلت-بعد-التشفير'))));
    raw = await RAW(P, ['وصلت-بعد-التشفير', 'أرسلت-بعد-التشفير']);
    check('the new ones are sealed on the disk too', raw.found.length === 0, JSON.stringify(raw.found));

    // ---------------------------------------------------------------- after a restart: nothing runs before the lock
    await P.reload();
    check('the start asks the lock first', await P.waitForSelector('#vgate', { timeout: 15000 }).then(() => true, () => false));
    await P.screenshot({ path: path.join(OUT, 'vault-gate.png') });
    check('nothing of the app behind it (no list, not started)', !(await P.$('#list')) && await P.evaluate(() => typeof window.__sharik === 'undefined'));
    check('the screen asks in front of everything (visible, focused field)', await P.isVisible('#vgatepw'));
    await Q.evaluate(a => __sharik.core.sendText(a, 'أثناء-القفل'), aId);
    await sleep(3000);
    check('nothing taken in or written while it is closed', !(await RAW(P, ['أثناء-القفل'])).found.length);
    await P.fill('#vgatepw', 'خطأ-خطأ-خطأ'); await P.press('#vgatepw', 'Enter');
    check('a wrong lock: still closed, said so', await waitFor(async () => !(await P.isDisabled('#vgatego')) && (await P.textContent('#vgatemsg')).length > 3, 12000) && !!(await P.$('#vgate')) && !(await P.$('#list')));
    await P.fill('#vgatepw', PW); await P.press('#vgatepw', 'Enter');
    const started = await P.waitForSelector('#list', { timeout: 20000 }).then(() => true, () => false) && !(await P.$('#vgate'));
    if (!started) { await P.screenshot({ path: path.join(OUT, 'vault-stuck.png') }); console.log('stuck:', await P.evaluate(() => (document.querySelector('#vgatemsg') || {}).textContent + ' | ' + document.body.innerText.slice(0, 300))); }
    check('the right one: the app starts', started);
    check('not asked a second time', !(await P.$('#lock')) && !(await P.evaluate(() => __sharik.lock.locked)));
    check('the chats are all there', await has(P, 'نص-سري-قبل-التشفير') && await has(P, 'وصلت-بعد-التشفير'));
    check('what was sent while it was closed arrives now', await waitFor(() => has(P, 'أثناء-القفل'), 40000));

    // ---------------------------------------------------------------- a new password wraps the key again
    await P.evaluate(pw => __sharik.lock.set(pw, 'pw'), PW2);
    await P.reload(); await P.waitForSelector('#vgate', { timeout: 15000 });
    await P.fill('#vgatepw', PW); await P.press('#vgatepw', 'Enter'); await waitFor(async () => !(await P.isDisabled('#vgatego')), 12000);
    check('after a change, the old password opens nothing', !!(await P.$('#vgate')) && !(await P.$('#list')));
    await P.fill('#vgatepw', PW2); await P.press('#vgatepw', 'Enter');
    check('the new one opens it', await P.waitForSelector('#list', { timeout: 20000 }).then(() => true, () => false) && await has(P, 'أثناء-القفل'));

    // ---------------------------------------------------------------- a migration stopped half way (the app closed, the battery)
    const stopped = await P.evaluate(async () => {
      const v = __sharik.vault; v.meta.want = 'off'; v.meta.done = false; await v._save();
      __sharik.S.setVault({ key: await crypto.subtle.importKey('raw', v.raw, 'AES-GCM', false, ['encrypt', 'decrypt']), on: false });
      try { await v.run(6); return 'went on'; } catch (e) { return e.stopped ? 'stopped' : String(e); }
    });
    const mixed = await RAW(P, WORDS);
    check('stopped half way: some records opened, some still sealed', stopped === 'stopped' && mixed.sealed > 0 && mixed.sealed < mixed.records, stopped + ' ' + JSON.stringify(mixed));
    check('every record still whole and readable', await has(P, 'نص-سري-قبل-التشفير') && await has(P, 'رد-سري-قبل-التشفير') && await has(P, 'أثناء-القفل'));
    await P.reload(); await P.waitForSelector('#vgate', { timeout: 15000 });
    await P.fill('#vgatepw', PW2); await P.press('#vgatepw', 'Enter'); await P.waitForSelector('#list', { timeout: 20000 });
    check('the next start finishes it: all open, the key forgotten', await waitFor(() => P.evaluate(() => !__sharik.vault.meta && !__sharik.vault.running), 30000));
    raw = await RAW(P, WORDS);
    check('nothing sealed is left, nothing lost', raw.sealed === 0 && WORDS.every(w => raw.found.includes(w)), JSON.stringify(raw));
    await P.reload(); await P.waitForSelector('#lock, #list', { timeout: 15000, state: 'attached' }); await sleep(800);
    check('then the start no longer asks for the data (only the lock, as before)', !(await P.$('#vgate')));
    if (await P.$('#lock')) { await P.fill('#lockpw', PW2); await P.press('#lockpw', 'Enter'); await P.waitForSelector('#list'); }

    // ---------------------------------------------------------------- the lock turned off while the data is sealed: opened first
    await P.evaluate(async pw => { await __sharik.vault.enable(pw); await __sharik.vault.run(); }, PW2);
    check('on again', (await RAW(P, WORDS)).found.length === 0);
    await sec(PW2); await P.click('#lockset-off'); await P.fill('#lockold', PW2); await P.click('#lockoffgo');
    check('turning the lock off opens everything first, then the lock is off', await waitFor(() => P.evaluate(() => !__sharik.lock.on && !__sharik.vault.meta), 30000));
    raw = await RAW(P, WORDS);
    check('all readable again, nothing lost', raw.sealed === 0 && WORDS.every(w => raw.found.includes(w)), JSON.stringify(raw));
    await P.click('.dialog header .iconbtn:last-of-type').catch(() => {});

    // ---------------------------------------------------------------- forgotten: erase and start again (only this device)
    await P.evaluate(async pw => { await __sharik.lock.set(pw, 'pw'); await __sharik.vault.enable(pw); await __sharik.vault.run(); }, PW);
    await P.reload(); await P.waitForSelector('#vgate', { timeout: 15000 });
    await P.click('#vgateforgot');
    check('forgotten: it says plainly that nobody can open it, and offers to start again', (await P.textContent('#vgateforgottext')).length > 60 && await P.isVisible('#vgateerase'));
    await P.click('#vgateerase');
    check('one press is not enough', !!(await P.$('#vgate')));
    await P.click('#vgateerase');
    check('the second: erased, the app starts new', await P.waitForSelector('.onboard', { timeout: 20000 }).then(() => true, () => false));
    raw = await RAW(P, WORDS);
    check('nothing of the old account is left on this device', raw.found.length === 0 && raw.sealed === 0, JSON.stringify(raw));
    check('the contact keeps their own chats (only this device was erased)', await has(Q, 'نص-سري-قبل-التشفير'));
  } catch (e) { console.log('ERROR', e); fails++; }
  finally {
    for (const d of [A, B]) await d.app.close().catch(() => {});
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
  console.log(fails ? `${fails} FAILED` : 'all passed');
  process.exit(fails ? 1 : 0);
})();
