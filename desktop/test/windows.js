// 2.4.3: Sharik on Windows. Two copies on one Windows computer find each other, pair, and send a message and a
// video; the sender keeps its copy; the folder's rules hold on Windows (names Windows changes by itself, its device
// names, the mark on received files, nothing outside the folder); starting with the sign-in.
// node test/windows.js <desktop dir> <output dir>        (on Windows, after npm run sync-app; NODE_PATH has playwright)
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const DESK = process.argv[2], OUT = process.argv[3] || os.tmpdir();
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
let fails = 0;
const check = (what, ok, extra = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + what + (extra && !ok ? ' — ' + extra : '')); if (!ok) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function launch(name) {
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK,
    env: { ...process.env, SHARIK_PROFILE: 'wintest-' + name + '-' + process.pid, SHARIK_DEBUG: '1', SHARIK_TEST_NET: '1' } });
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  page.on('dialog', d => { check('no browser pop-up (' + d.message() + ')', false); d.dismiss(); });
  page.on('pageerror', e => { console.log('pageerror', name, e.message); fails++; });
  return { app, page };
}
async function onboard(d, nm) {
  await d.page.waitForSelector('.onboard input[type=text]'); await d.page.fill('.onboard input[type=text]', nm);
  await d.page.click('.onboard .avgrid button:nth-child(3)'); await d.page.click('.onboard .btn.primary'); await d.page.waitForSelector('#list');
}

(async () => {
  check('running on Windows', process.platform === 'win32', process.platform);
  const A = await launch('a'), B = await launch('b');
  const P = A.page, Q = B.page;
  const made = [];
  try {
    await onboard(A, 'WinA'); await onboard(B, 'WinB');
    await P.click('.me .iconbtn.primary');
    const btn = P.locator('.dev', { hasText: 'WinB' }).locator('button');
    const found = await btn.waitFor({ timeout: 30000 }).then(() => true, () => false);
    check('the two copies find each other on the network', found);
    if (found) {
      await btn.click();
      await Promise.all([P.waitForSelector('#paircode', { timeout: 20000 }), Q.waitForSelector('#paircode', { timeout: 20000 })]);
      await P.click('#pairok'); await Q.click('#pairok'); await P.waitForSelector('.composer');
      await Q.waitForSelector('#list .row'); await Q.click('#list .row'); await Q.waitForSelector('.composer');
      await P.fill('.composer textarea', 'سلام من ويندوز');
      await P.keyboard.press('Enter');
      check('a message arrives', await Q.waitForFunction(() => [...document.querySelectorAll('#msgs .msg')].some(m => m.textContent.includes('سلام من ويندوز')), null, { timeout: 20000 }).then(() => true, () => false));

      const webm = Buffer.from(await P.evaluate(async () => {
        const c = document.createElement('canvas'); c.width = 160; c.height = 120; const g = c.getContext('2d');
        const rec = new MediaRecorder(c.captureStream(25), { mimeType: 'video/webm' }), parts = [];
        rec.ondataavailable = e => parts.push(e.data); rec.start(200);
        const t0 = performance.now();
        await new Promise(r => { const f = () => { const t = performance.now() - t0; g.fillStyle = `hsl(${t / 10},70%,50%)`; g.fillRect(0, 0, 160, 120); if (t < 1500) requestAnimationFrame(f); else r(); }; f(); });
        rec.stop(); await new Promise(r => { rec.onstop = r; });
        return [...new Uint8Array(await new Blob(parts).arrayBuffer())];
      }));
      const name = 'win-clip-' + process.pid + '.webm';
      await P.setInputFiles('.composer input[type=file]', { name, mimeType: 'video/webm', buffer: webm });
      const got = await Q.waitForFunction(n => { const b = [...document.querySelectorAll('.mbox')].find(x => x.querySelector('.fn b').textContent === n); const v = b && b.querySelector('video'); return v && /^\/__media\//.test(v.getAttribute('src') || ''); }, name, { timeout: 60000 }).then(() => true, () => false);
      check('a video arrives and plays in the app\'s own player', got);
      await sleep(2000);
      const paths = await P.evaluate(async n => { const { S, core } = window.__sharik; const m = (await S.messages.all()).find(x => x.file && x.file.name === n && x.from === core.myId); return m && m.file.path; }, name);
      check('the sender keeps its own copy of the video', typeof paths === 'string' && fs.existsSync(paths) && fs.readFileSync(paths).equals(webm), String(paths));
      if (paths) made.push(paths);
      await P.reload(); await P.waitForSelector('#list .row', { timeout: 30000 }); await P.click('#list .row'); await P.waitForSelector('.composer');
      const after = await P.waitForFunction(n => { const b = [...document.querySelectorAll('.mbox')].find(x => x.querySelector('.fn b').textContent === n); const v = b && b.querySelector('video'); return v && /^\/__media\//.test(v.getAttribute('src') || '') && b.querySelectorAll('.macts .btn').length === 2; }, name, { timeout: 20000 }).then(() => true, () => false);
      check('…and after a restart it still plays there, with "another player" and "show in its folder"', after);
    }

    // the folder's rules, on Windows
    const put = (n, text) => P.evaluate(async ({ n, text }) => { const f = window.sharikNative.files, b = new TextEncoder().encode(text); const h = await f.open(n, b.length); await f.write(h, b); return f.commit(h); }, { n, text });
    const tag = '-' + process.pid;
    const exe = await put('evil' + tag + '.exe. . ', 'MZ not really'); made.push(exe);
    check('a name Windows would shorten to ".exe" is kept as ".exe"', /\.exe$/i.test(exe), exe);
    check('…and is only shown in its folder, never run', await P.evaluate(p => window.sharikNative.files.openFile(p), exe) === 'shown');
    const con = await put('CON.txt', 'x'); made.push(con);
    check('a device name of Windows is never used as a file name', path.basename(con).toLowerCase() !== 'con.txt' && fs.existsSync(con), con);
    const stream = await put('a' + tag + '.txt:hidden', 'x'); made.push(stream);
    check('no hidden second stream through a name with ":"', !/:hidden$/.test(stream) && path.basename(stream).indexOf(':') < 0, stream);
    let zone = ''; try { zone = fs.readFileSync(exe + ':Zone.Identifier', 'utf8'); } catch (e) {}
    check('a received file is marked as come from elsewhere', /ZoneId=3/.test(zone), JSON.stringify(zone));
    const msi = await put('tool' + tag + '.msi', 'x'); made.push(msi);
    check('an installer package: asked first, never opened unasked', await P.evaluate(p => window.sharikNative.files.openFile(p), msi) === 'install');
    const win = process.env.SystemRoot || 'C:\\Windows';
    const out = await P.evaluate(async w => { const f = window.sharikNative.files; return { media: await f.media(w + '\\win.ini'), open: await f.openFile(w + '\\notepad.exe'), up: await f.openFile(w + '\\..\\Windows\\win.ini') }; }, win);
    check('nothing outside the app\'s folder is served or opened', out.media === null && out.open === 'denied' && out.up === 'denied', JSON.stringify(out));
    const apps = await P.evaluate(p => window.sharikNative.files.apps(p), con);
    check('the list of apps is left to Windows (empty, no Linux tools asked)', Array.isArray(apps) && apps.length === 0, JSON.stringify(apps));

    // starting with the sign-in: Windows' own list
    const bg = await P.evaluate(async () => { const b = window.sharikNative.background; await b.set('autostart', true); const on = (await b.status()).autostart; await b.set('autostart', false); const off = (await b.status()).autostart; return { on, off }; });
    check('start with Windows: on, then off again', bg.on === true && bg.off === false, JSON.stringify(bg));
    await P.screenshot({ path: path.join(OUT, 'windows.png') }).catch(() => {});
  } catch (e) { console.log('ERR', e.stack); fails++; }
  for (const p of made) { try { fs.unlinkSync(p); } catch (e) {} }
  await Promise.all([A.app.close(), B.app.close()]).catch(() => {});
  console.log(fails ? fails + ' FAILED' : 'ALL OK');
  process.exit(fails ? 1 : 0);
})();
