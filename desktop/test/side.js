// Games with the phone on its side: the board fills the height, nothing lies over anything, the chat opens and hides.
// node test/side.js <desktop dir> <output dir>
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const DESK = process.argv[2], OUT = process.argv[3];
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (what, ok, extra = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + what + (extra ? ' — ' + extra : '')); if (!ok) fails++; };
const waitFor = async (fn, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn().catch(() => false)) return true; await sleep(150); } return false; };

async function launch(name, home, extra = {}) {
  fs.mkdirSync(home, { recursive: true });
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DOWNLOAD_DIR: path.join(home, 'Downloads'), SHARIK_PROFILE: name, SHARIK_DEBUG: '1', SHARIK_TEST_NET: '1', SHARIK_FAKE_MEDIA: '1', ...extra } });
  const page = await app.firstWindow();
  page.on('pageerror', e => { console.log(`[${name} pageerror]`, e.message); fails++; });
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
async function phone(d, w = 360, h = 780) {
  const cdp = await d.page.context().newCDPSession(d.page);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true });
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  // not page.screenshot(): it would undo the phone-size window
  const shot = async ({ path: f }) => fs.writeFileSync(f, Buffer.from((await cdp.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  return { shot, touch, tap: async (x, y) => { await touch('touchStart', x, y); await sleep(40); await touch('touchEnd'); await sleep(120); } };
}


const GAMES = ['ttt', 'c4', 'gmk', 'dots', 'mem', 'rev', 'man', 'mor', 'dama', 'chess', 'pool'];
// what must be inside the screen and clear of the rest (only what is seen)
const overlaps = d => d.page.evaluate(() => {
  const W = innerWidth, H = innerHeight, bad = [];
  const name = e => e.id || e.className.toString().split(' ').slice(0, 2).join('.');
  const list = [...document.querySelectorAll('.gamewin.side > header .iconbtn, .gamewin.side .gboard:not(.g-pool), .gamewin.side .poolcv, .gamewin.side .gpl, .gamewin.side .gchip, .gamewin.side .gstatus, .gamewin.side .pchip, .gamewin.side .poolnote, .gamewin.side .poolctl > *, #gchatpane')]
    .filter(e => e.checkVisibility() && e.getBoundingClientRect().height > 0 && (e.textContent || !e.matches('.poolnote, .gstatus')));
  const r = list.map(e => e.getBoundingClientRect());
  r.forEach((a, i) => {
    if (a.left < -1 || a.top < -1 || a.right > W + 1 || a.bottom > H + 1) bad.push(`${name(list[i])} off screen ${[a.left, a.top, a.right, a.bottom].map(Math.round)} of ${W}x${H}`);
    for (let j = i + 1; j < r.length; j++) { const b = r[j]; if (list[i].contains(list[j])) continue; const x = Math.min(a.right, b.right) - Math.max(a.left, b.left), y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top); if (x > 1.5 && y > 1.5) bad.push(`${name(list[i])} × ${name(list[j])} ${Math.round(x)}x${Math.round(y)}`); }
  });
  // the board's own content must not spill out of it
  const g = document.querySelector('.gamewin.side .gboard:not(.g-pool)');
  if (g) for (const e of g.children) { const a = e.getBoundingClientRect(), b = g.getBoundingClientRect(); if (a.height && (a.bottom > H + 1 || a.right > b.right + 2 || a.left < b.left - 2)) { bad.push('spills: ' + name(e)); break; } }
  const t = document.querySelector('.gamewin.side .poolcv') || g, b = t && t.getBoundingClientRect();
  return { bad, board: b ? [Math.round(b.width), Math.round(b.height)] : null, W, H };
});
const playing = (d, g) => waitFor(() => d.page.evaluate(g => { const s = window.__sharik.games.s; return !!s && s.step === 'playing' && s.g === g; }, g), 12000);

(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-side-'));
  const A = await launch('a', path.join(base, 'a')), B = await launch('b', path.join(base, 'b'));
  const ev = (d, f, a) => d.page.evaluate(f, a);
  try {
    await onboard(A, 'TestA-sd'); await onboard(B, 'TestB-sd');
    await A.page.click('.me .iconbtn.primary');
    const btn = A.page.locator('.dev', { hasText: 'TestB-sd' }).locator('button'); await btn.waitFor({ timeout: 20000 }); await btn.click();
    await Promise.all([A, B].map(d => d.page.waitForSelector('#paircode', { timeout: 20000 })));
    await A.page.click('#pairok'); await B.page.click('#pairok'); await A.page.waitForSelector('.head'); await B.page.waitForSelector('.head');
    const aId = await ev(B, () => [...window.__sharik.core.contacts.keys()][0]), bId = await ev(A, () => [...window.__sharik.core.contacts.keys()][0]);
    const start = async g => {
      await ev(A, () => window.__sharik.games.s && window.__sharik.games.leave()); await sleep(250);
      await ev(A, ([b, g]) => window.__sharik.games.invite(b, g, {}), [bId, g]);
      await B.page.waitForSelector('#gameaccept', { state: 'attached', timeout: 10000 }); await ev(B, () => window.__sharik.games.accept()); await playing(A, g);
    };
    console.log('\n1. every game, on its side, with and without the chat');
    for (const [w, h] of (process.env.ONLY ? [[800, 360]] : [[800, 360], [915, 412], [667, 375], [568, 320]])) {
      const ph = await phone(A, w, h); await sleep(200);
      for (const g of GAMES) {
        await start(g); await sleep(250);
        const side = await ev(A, () => !!document.querySelector('.gamewin.side'));
        const out = [];
        for (const chat of [false, true]) {
          const on = await ev(A, () => document.body.classList.contains('gchat'));
          if (on !== chat) { await ev(A, () => document.querySelector('#gchatbtn').click()); await sleep(250); }
          const r = await overlaps(A); out.push(...r.bad.map(x => (chat ? 'chat: ' : '') + x));
          if (!chat) { const need = g === 'pool' ? 0.84 : g === 'ttt' ? 0.8 : g === 'man' ? 0.4 : 0.8; if (g === 'pool' ? r.board[1] < Math.min(h * need, (w - 180) / 1.8) : r.board[1] < h * need) out.push('small board ' + r.board); }
          if (w === 800 || g === 'pool') await ph.shot({ path: path.join(OUT, `side-${g}-${w}${chat ? '-chat' : ''}.png`) });
          if (!chat || g === 'pool') out.size = (out.size || '') + ' ' + r.board;
        }
        check(`${w}x${h} ${g}`, side && !out.length, (out.size || '') + ' ' + out.slice(0, 5).join(' | '));
      }
    }
    // alone against the computer, on a 20:9 phone: no chat, everything of the controls in sight without scrolling
    for (const [w, h] of [[800, 360], [740, 333]]) {
      const ph = await phone(A, w, h);
      for (const g of ['pool', 'chess']) {
        await ev(A, g => { const G = window.__sharik.games; if (G.s) G.leave(); G.startLocal(g, g === 'pool' ? { style: 'uk' } : {}, 'hard'); }, g); await sleep(400);
        if (g === 'pool') { await ev(A, () => { const s = window.__sharik.games.s.st; window.__sharik.games.play({ dx: 1000000, dy: 0, p: 12, sx: 0, sy: 0, cx: 500, cy: 635 }); }); await waitFor(() => ev(A, () => window.__sharik.games.myTurn() && !document.querySelector('.poolctl.off') && document.querySelector('#poolnote').textContent.length > 3), 60000); }
        const r = await overlaps(A); await ph.shot({ path: path.join(OUT, `side-alone-${g}-${w}.png`) });
        check(`${w}x${h} ${g}, alone`, !r.bad.length && !(await A.page.$('#gchatbtn')), r.board + ' ' + r.bad.slice(0, 4).join(' | '));
      }
    }
    // given up: the result, then (closed) the buttons for what comes next, in sight and over nothing
    { const ph = await phone(A, 740, 333);
      for (const g of ['pool', 'chess']) {
        await ev(A, g => { const G = window.__sharik.games; if (G.s) G.leave(); G.startLocal(g, g === 'pool' ? { style: 'uk' } : {}, 'hard'); }, g); await sleep(400);
        await ev(A, () => window.__sharik.games.resign()); await A.page.waitForSelector('#cardclose', { timeout: 15000 }); await A.page.click('#cardclose'); await sleep(300);
        const r = await ev(A, () => { const b = (document.querySelector('.poolcv') || document.querySelector('.gboard')).getBoundingClientRect(); return ['#gameleave', '#gameagain'].map(q => { const x = document.querySelector(q)?.getBoundingClientRect(); return !!x && x.width > 20 && x.bottom <= innerHeight + 1 && x.left >= -1 && x.right <= innerWidth + 1 && (x.right <= b.left + 1 || x.left >= b.right - 1); }).join(); });
        await ph.shot({ path: path.join(OUT, `side-over-${g}.png`) });
        check(`${g}, the round ended: leave and another round are beside the board`, r === 'true,true', r);
      } }
    console.log('\n2. the chat while playing');
    const ph = await phone(A, 800, 360); await start('pool'); await sleep(300);
    const open = () => ev(A, () => document.body.classList.contains('gchat'));
    if (await open()) await A.page.click('#gchathide'); await sleep(200);
    const small = () => ev(A, () => document.querySelector('.poolcv').getBoundingClientRect().width);
    const full = await small();
    await ev(B, id => window.__sharik.core.sendText(id, 'ضربة جميلة'), aId);
    check('hidden: what comes in passes by, and is counted', await waitFor(() => ev(A, () => { const p = document.querySelector('#gpeek'), b = document.querySelector('.gbadge'); return !!p && p.textContent.includes('ضربة جميلة') && !!b && b.textContent === '1'; })));
    await ph.shot({ path: path.join(OUT, 'side-peek.png') });
    await A.page.click('#gpeek');
    check('tapped: the chat opens at the right (Arabic), the table makes room', await waitFor(() => ev(A, () => { const p = document.querySelector('#gchatpane'); return !!p && p.textContent.includes('ضربة جميلة') && Math.round(p.getBoundingClientRect().right) === innerWidth; })) && await small() < full, `${full} → ${await small()}`);
    await A.page.fill('#gcinput', 'شكراً، دو'); await A.page.focus('#gcinput');
    await ev(A, () => window.__sharik.games._state()); await sleep(200);
    check('the game redrawn: what is being typed stays, with the cursor in it', await ev(A, () => document.activeElement.id === 'gcinput' && document.activeElement.value === 'شكراً، دو'));
    await A.page.fill('#gcinput', 'شكراً، دورك'); await A.page.press('#gcinput', 'Enter');
    check('sent, and read on the other side', await waitFor(() => ev(B, async id => (await window.__sharik.S.messages.chat(id, 20)).some(m => m.text === 'شكراً، دورك'), aId)) && await waitFor(() => ev(A, () => document.querySelector('#gcmsgs').textContent.includes('شكراً، دورك'))));
    await ph.shot({ path: path.join(OUT, 'side-chat.png') });
    await phone(A, 800, 150); await A.page.focus('#gcinput'); await sleep(250);
    check('the keyboard open (little height left): the chat has it all, the field in sight', await ev(A, () => { const i = document.querySelector('#gcinput').getBoundingClientRect(), p = document.querySelector('#gchatpane').getBoundingClientRect(); return i.bottom <= innerHeight && i.top >= 0 && p.width >= innerWidth - 2 && document.activeElement.id === 'gcinput'; }));
    await phone(A, 800, 360); await ev(A, () => document.activeElement.blur()); await sleep(200);
    await A.page.click('#gchathide'); await sleep(250);
    check('hidden again: the table is as large as before', Math.abs(await small() - full) < 2 && !(await A.page.$('#gchatpane')));
    console.log('\n3. the menu, upright again, English');
    await A.page.click('#gamemore'); check('the menu has the rest', await ev(A, () => ['gcall', 'gemo', 'gamemute', 'gameinfo', 'gamemin', 'gameresign'].every(i => { const r = document.querySelector('#gmenu #' + i)?.getBoundingClientRect(); return r && r.height > 20; }))); await ph.shot({ path: path.join(OUT, 'side-menu.png') });
    await ev(A, () => window.__sharikBack()); check('Back closes it', !(await A.page.$('#gmenu')) && !!(await A.page.$('.gamewin.side')));
    await phone(A, 360, 780); await sleep(300);
    check('upright: the game as it was, no chat beside it', await ev(A, () => !!document.querySelector('.gamewin:not(.side)') && !document.querySelector('#gchatpane') && !!document.querySelector('#gameresign')));
    await phone(A, 800, 360); await sleep(400); await ev(A, () => [...document.querySelectorAll('.bar .chip')].find(b => b.textContent.includes('English')).click()); await sleep(500);
    if (!(await open())) await A.page.click('#gchatbtn'); await sleep(300);
    const en = await ev(A, () => ({ dir: document.documentElement.dir, left: document.querySelector('#gchatpane')?.getBoundingClientRect().left, w: innerWidth, h: innerHeight, cls: document.body.className, win: document.querySelector('.gamewin')?.className, pref: localStorage.getItem('sharik.gameChat.pool'), step: window.__sharik.games.s?.step }));
    if (en.dir === 'ltr') { check('English: the chat is at the left', en.left === 0 && !(await overlaps(A)).bad.length, JSON.stringify(en) + (await overlaps(A)).bad.join(' | ')); await ph.shot({ path: path.join(OUT, 'side-en.png') }); } else check('English could be chosen', false, JSON.stringify(en));
    await ev(A, () => window.__sharik.games.leave()); await sleep(400);
    check('the game left: nothing of it remains', await ev(A, () => !document.querySelector('#gchatpane') && !document.body.classList.contains('gside') && !document.body.classList.contains('gchat')));
  } catch (e) { console.log('ERR', e.stack); fails++; }
  finally { for (const d of [A, B]) await d.app.evaluate(({ app }) => app.exit(0)).catch(() => {}); await sleep(300); try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }); } catch (e) {} }
  console.log(fails ? `\n${fails} FAILED` : '\nALL OK'); process.exit(fails ? 1 : 0);
})();
