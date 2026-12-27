// 2.5.6: nothing leaves the screen or overlaps, at any width, text size, language or number of top-bar buttons;
// "block screenshots" in the privacy settings protects the window.
// node test/v256.js <desktop dir> <output dir>
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const DESK = process.argv[2], OUT = process.argv[3];
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
let fails = 0;
const check = (what, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + what + (ok || !more ? '' : ' — ' + more)); if (!ok) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PW = 'كلمة-سر-قوية-9';
async function launch(name, home) {
  fs.mkdirSync(home, { recursive: true });
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DOWNLOAD_DIR: path.join(home, 'Downloads'), SHARIK_PROFILE: name, SHARIK_DEBUG: '1', SHARIK_FAKE_MEDIA: '1', SHARIK_TEST_NET: '1' } });
  const page = await app.firstWindow(); await page.waitForLoadState('domcontentloaded');
  await page.setViewportSize({ width: 1280, height: 860 }).catch(() => {});
  page.on('pageerror', e => { console.log('pageerror', name, e.message); fails++; });
  page.on('console', m => { if (m.type() === 'error') console.log(`[${name} ${m.type()}]`, m.text().slice(0, 400)); });
  return { app, page, home };
}
async function onboard(d, nm) {
  await d.page.waitForSelector('.onboard input[type=text]'); await d.page.fill('.onboard input[type=text]', nm);
  await d.page.click('.onboard .avgrid button:nth-child(3)'); await d.page.click('.onboard .btn.primary'); await d.page.waitForSelector('#list');
}
const waitFor = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn().catch(() => false)) return true; await sleep(250); } return false; };
const closeDlg = P => P.click('.dialog header .iconbtn:last-of-type').catch(() => {});
const files = home => { const out = []; const walk = d => { for (const f of fs.existsSync(d) ? fs.readdirSync(d) : []) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else out.push(p); } }; walk(home); return out; };


// every shown element of the top bar and the row under it inside the screen, the page no wider than it, and the
// bar's parts (and its buttons) not on top of each other
// after a reload the app's lock is asked first: opened, then the main page
const reopen = async P => {
  await P.reload(); await P.waitForSelector('#me .who', { state: 'attached', timeout: 15000 }); await sleep(600);
  if (await P.evaluate(() => document.body.classList.contains('locked') && !!document.getElementById('lockpw'))) {
    await P.fill('#lockpw', PW); await P.press('#lockpw', 'Enter');
  }
  await P.waitForSelector('#me .who', { timeout: 15000 }); await P.waitForFunction(() => !document.body.classList.contains('locked'), null, { timeout: 8000 }).catch(() => {});
};
// the privacy settings (behind the lock's question when settings are locked)
const privacy = async P => {
  await P.evaluate(() => __sharik.settingsDialog('privacy'));
  await P.waitForSelector('#noshotsbox, #lockpw', { timeout: 8000 });
  if (!(await P.$('#noshotsbox')) && await P.$('#lockpw')) { await P.fill('#lockpw', PW); await P.press('#lockpw', 'Enter'); }
  return P.waitForSelector('#noshotsbox', { timeout: 8000 }).then(() => true, () => false);
};
const layoutBad = P => P.evaluate(() => {
  const W = document.documentElement.clientWidth, bad = [];
  if (document.documentElement.scrollWidth > W + 1) bad.push('page ' + document.documentElement.scrollWidth + '>' + W);
  for (const el of document.querySelectorAll('.bar *, .me *, .side .search, #list > *')) {
    const r = el.getBoundingClientRect(); if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') continue;
    if (el.closest('.title, .who, .sub, .prev, .row .t')) continue;     // texts cut with "…" inside their own box
    if (r.left < -1 || r.right > W + 1) bad.push((el.id || el.className || el.tagName) + ' ' + Math.round(r.left) + '..' + Math.round(r.right));
  }
  const parts = [...document.querySelectorAll('.bar > :not(.grow), .bartools > *, .me > *')].map(e => [e, e.getBoundingClientRect()]).filter(([, r]) => r.width && r.height);
  for (let a = 0; a < parts.length; a++) for (let b = a + 1; b < parts.length; b++) {
    const [ea, ra] = parts[a], [eb, rb] = parts[b];
    if (ea.contains(eb) || eb.contains(ea)) continue;
    const ox = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left), oy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
    if (ox > 2 && oy > 2) bad.push('overlap ' + (ea.id || ea.className) + ' / ' + (eb.id || eb.className));
  }
  return bad.slice(0, 6);
});

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-v256-'));
  const A = await launch('a', path.join(base, 'a'));
  const P = A.page;
  try {
    await onboard(A, 'صاحب الجهاز باسم طويل جداً للتجربة');
    // every button the top bar can have: the lock (with the app's lock on) and a long status of one's own
    await P.evaluate(async pw => { await __sharik.lock.set(pw, 'pw'); }, PW);
    await P.evaluate(() => __sharik.core.setStatus({ k: 'x', x: 'في رحلة طويلة إلى الجبال', e: '🎉' }, false));
    await reopen(P);
    check('the lock button is in the top bar', !!(await P.$('#locknow')));
    for (const lang of ['ar', 'en']) for (const ts of ['m', 'xl', 'xxl']) for (const w of [300, 340, 393, 600, 900]) {
      await P.evaluate(([l, k]) => { localStorage.setItem('sharik.textsize', k); localStorage.setItem('sharik.lang', l); }, [lang, ts]);
      await P.setViewportSize({ width: w, height: 800 }); await reopen(P);
      await sleep(250);
      const bad = await layoutBad(P);
      check(`${lang}, text ${ts}, ${w}px wide: nothing off the screen or overlapping`, !bad.length, bad.join(' | '));
      if (bad.length || (w === 340 && ts === 'xxl')) await P.screenshot({ path: path.join(OUT, `bar-${lang}-${ts}-${w}.png`) });
    }
    await P.evaluate(() => { localStorage.setItem('sharik.textsize', 'm'); localStorage.setItem('sharik.lang', 'ar'); });
    await P.setViewportSize({ width: 1280, height: 860 }); await reopen(P);

    // ---------------------------------------------------------------- voice messages: not clipped, not cut (2.5.6)
    const vq = await P.evaluate(async () => {
      const v = await import('./js/voice.js');
      if (!(await v.rnnoiseModule())) return { skip: true };
      // a loud voice (as the phone's automatic gain gave it), 2 s: a 150 Hz pitch and harmonics, peaks near the top
      const n = 96000, x = new Float32Array(n);
      for (let i = 0; i < n; i++) { let s = 0; for (let h = 1; h <= 8; h++) s += Math.sin(2 * Math.PI * 150 * h * i / 48000 + h) / h; x[i] = 0.75 * s * (0.6 + 0.4 * Math.sin(2 * Math.PI * 3 * i / 48000)); }
      const y = await v.isolateBuffer(x, 0.05, 0.28, true);
      let peak = 0, flat = 0, zeros = 0, run = 0;
      for (let i = 4800; i < n; i++) { const a = Math.abs(y[i]); peak = Math.max(peak, a); if (a >= 0.999) flat++; if (a < 1e-6) { if (++run === 480) zeros++; } else run = 0; }
      const cons = await v.micConstraints('strong', false, true, true), call = await v.micConstraints('strong', true, true, true);
      return { peak, flat, zeros, cons, call };
    });
    if (vq.skip) console.log('note: no RNNoise here, voice check skipped');
    else {
      check('a loud voice message: rounded under the top, never cut flat', vq.peak < 1 && vq.flat === 0, JSON.stringify(vq));
      check('…and never dead silence in the middle of it', vq.zeros === 0, JSON.stringify(vq));
      check('the microphone for a message: no echo canceller or automatic gain out of a call, both in a call', !vq.cons.echoCancellation && !vq.cons.autoGainControl && vq.call.echoCancellation && vq.call.autoGainControl, JSON.stringify(vq));
    }

    // ---------------------------------------------------------------- block screenshots
    const box = await privacy(P);
    check('privacy settings: "block screenshots", off by default', box && !(await P.isChecked('#noshotsbox')));
    if (box) {
      // Windows and macOS protect the window; Linux cannot (Electron says so): there, that the window was asked to
      const state = () => A.app.evaluate(({ BrowserWindow }) => ({ asked: global.sharikNoShots === true, plat: process.platform,
        prot: BrowserWindow.getAllWindows().some(w => !w.isDestroyed() && typeof w.isContentProtected === 'function' && w.isContentProtected()) }));
      const on = st => st.asked && (st.plat === 'linux' || st.prot);
      await P.check('#noshotsbox'); await sleep(400);
      let st = await state();
      check('…turned on, the window is protected (on Linux: asked; it has no such protection)', on(st), JSON.stringify(st));
      // forgotten by the window first, so it is the page starting again that asks once more
      await A.app.evaluate(({ BrowserWindow }) => { global.sharikNoShots = false; for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.setContentProtection(false); });
      await reopen(P); await sleep(300); st = await state();
      check('…still on after the app starts again', on(st), JSON.stringify(st));
      await privacy(P); await P.uncheck('#noshotsbox'); await sleep(400); st = await state();
      check('…turned off, the window is not protected', !st.asked && !st.prot, JSON.stringify(st));
    }
  } catch (e) { console.log('ERROR', e); fails++; }
  finally {
    await A.app.close().catch(() => {});
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
  console.log(fails ? `${fails} FAILED` : 'all passed');
  process.exit(fails ? 1 : 0);
})();
