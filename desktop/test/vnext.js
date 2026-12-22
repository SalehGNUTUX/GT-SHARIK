// 2.3: a voice message heard to its end is followed by the next one of the chat: the order, what stops it (by hand, the
// chat left, a recording, a call, the lock), drawn again while it plays, the switch in both places, and in a game.
// node test/vnext.js <desktop dir> <output dir>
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
const NAME = 'vnext';
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-vnext-'));
  let A, B; const all = () => [A, B].filter(Boolean);
  try {
    [A, B] = await Promise.all([launch('a', path.join(base, 'a')), launch('b', path.join(base, 'b'))]);
    await Promise.all([onboard(A, 'صالح'), onboard(B, 'باسم')]); await pair(A, B, 'باسم');
    const b = await myId(B), a = await myId(A);
    // what is heard, in order: the sounds themselves tell
    await ev(A, () => { window.__heard = []; const p = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { if (this.mid) window.__heard.push(this.mid); return p.call(this); }; });
    const heard = async () => { const l = await ev(A, () => window.__heard); return l.map(x => ids.indexOf(x) + 1).join(','); };
    const reset = () => ev(A, () => { const u = window.__sharik.ui; if (u.playing) u.playing.pause(); u.playing = null; window.__heard.length = 0; });
    const playing = () => ev(A, () => { const p = window.__sharik.ui.playing; return p && !p.paused ? p.mid : null; });
    const stopped = () => waitFor(async () => !(await playing()), 15000);
    const btn = id => `#msgs .voice[data-v="${id}"] .play`;
    const icon = id => ev(A, id => { const p = document.querySelector(`#msgs .voice[data-v="${id}"] .play path`); return p && p.getAttribute('d'); }, id);
    // a tone of a known length, written out: a recorder gives next to nothing on a machine without a sound card
    const clip = (d, to, ms) => ev(d, async ([to, ms]) => {
      const n = 8 * ms, v = new DataView(new ArrayBuffer(44 + n)), str = (at, x) => [...x].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
      str(0, 'RIFF'); v.setUint32(4, 36 + n, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
      v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); str(36, 'data'); v.setUint32(40, n, true);
      for (let i = 0; i < n; i++) v.setUint8(44 + i, 128 + Math.round(20 * Math.sin(i / 3)));
      return (await window.__sharik.core.sendFile(to, new Blob([v.buffer], { type: 'audio/webm' }), 'voice', 'v.webm', { dur: Math.round(ms / 1000) })).id;
    }, [to, ms]);
    const arrived = id => waitFor(() => ev(A, id => !!document.querySelector(`#msgs .voice[data-v="${id}"]`), id), 20000);
    const ids = [];
    for (const [d, to] of [[B, a], [B, a], [A, b], [B, a]]) {
      const id = await clip(d, to, 1500); ids.push(id); if (!await arrived(id)) throw new Error('voice not there');
      if (ids.length === 2) { await ev(B, a => window.__sharik.core.sendText(a, 'نص بينهما'), a); await A.page.waitForSelector('#msgs .text'); }
    }

    // ---- on from the start
    const t0 = Date.now(); await A.page.click(btn(ids[0]));
    check('one after the other, over a text, mine too, to the last', await waitFor(async () => await heard() === '1,2,3,4', 25000), await heard());
    check('each in its own time', Date.now() - t0 > 4000, String(Date.now() - t0));
    check('then silence', await stopped() && await heard() === '1,2,3,4');
    await reset(); await A.page.click(btn(ids[1])); await sleep(500); await A.page.click(btn(ids[1])); await sleep(2500);
    check('paused by hand: nothing goes on', await heard() === '2' && !(await playing()), await heard());

    // ---- drawn again while it plays
    await reset(); await ev(A, id => { window.__sharik.ui.sounds.get(id).currentTime = 0; }, ids[1]); const idle = await icon(ids[1]); await A.page.click(btn(ids[1]));
    await waitFor(async () => await playing() === ids[1] && await icon(ids[1]) !== idle, 3000); const on = await icon(ids[1]);        // the button follows the sound's own event, a moment after
    await ev(A, id => window.__sharik.S.messages.get(id).then(m => window.__sharik.core.emit('message', m)), ids[1]);
    const after = await icon(ids[1]), still = await playing(); check('drawn again: still playing, with the pause button', on !== idle && after === on && still === ids[1], JSON.stringify({ changed: on !== idle, same: after === on, still: still === ids[1] }));
    check('and it goes on to the next', await waitFor(async () => (await heard()).startsWith('2,3'), 8000), await heard());

    // ---- what stops it
    const last = async () => { await reset(); await A.page.click(btn(ids[0])); await waitFor(async () => await playing() === ids[0]); };
    await last(); await A.page.click('.composer .sendbtn'); await A.page.waitForSelector('#recend');
    check('a recording begins: it is paused, and nothing follows', !(await playing())); await sleep(2000); check('not later either', await heard() === '1', await heard());
    await A.page.click('#recdel'); await A.page.waitForSelector('#cfmok'); await A.page.click('#cfmok'); await A.page.waitForSelector('.recbar', { state: 'detached' });
    await last(); await ev(A, () => window.__sharikBack()); await sleep(2500); check('the chat left: the next does not play', await heard() === '1' && !(await playing()), await heard());
    await A.page.locator('#list .row', { hasText: 'باسم' }).first().click(); await A.page.waitForSelector(btn(ids[0]));
    await last(); await ev(A, () => { window.__sharik.lock.locked = true; }); await sleep(2500); check('behind the lock: no', await heard() === '1', await heard()); await ev(A, () => { window.__sharik.lock.locked = false; });
    await last(); await ev(A, b => window.__sharik.calls.start(b, false), b); check('a call begins: paused', await waitFor(async () => !(await playing()), 3000)); await sleep(1800); check('and nothing plays over it', await heard() === '1', await heard());
    await ev(A, () => window.__sharik.calls.hangup()); await waitFor(() => ev(A, () => !window.__sharik.calls.call));
    await waitFor(() => ev(A, () => !document.querySelector('#call *')), 8000);

    // ---- a file that is gone is passed over
    await ev(A, id => { const { ui, S } = window.__sharik; ui.sounds.get(id).removeAttribute('src'); ui.urls.delete(id); return S.blobs.del(id); }, ids[1]);
    await last(); check('one whose file is gone is passed over', await waitFor(async () => await heard() === '1,3,4', 15000), await heard()); await stopped();

    // ---- the switch, in both places
    const box = await (await A.page.$('.composer .sendbtn')).boundingBox();
    await A.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await A.page.mouse.down(); await A.page.waitForSelector('#recsheet'); await A.page.mouse.up();
    check('a long press on the record button has it, on', await A.page.isChecked('#recnext')); await A.page.screenshot({ path: path.join(OUT, 'vnext-sheet.png') });
    await A.page.click('#recnext'); await ev(A, () => window.__sharikBack());
    await last(); await sleep(2500); check('turned off: it stops after one', await heard() === '1' && !(await playing()), await heard());
    await A.page.click('button.chip:last-of-type'); await A.page.click('[data-sec=sounds]'); await A.page.waitForSelector('#msgnext');
    check('the same in Settings, off', !(await A.page.isChecked('#msgnext'))); await A.page.locator('#msgnext').scrollIntoViewIfNeeded(); await A.page.screenshot({ path: path.join(OUT, 'vnext-set.png') });
    await A.page.click('#msgnext'); await ev(A, () => { window.__sharikBack(); window.__sharikBack(); });
    check('on again', await ev(A, () => localStorage.getItem('sharik.dev.voiceNext')) === 'on');

    // ---- in a game: those that came in during it
    await A.page.click('#gamebtn'); await A.page.click('#gpick-ttt .gmain'); await B.page.waitForSelector('#gameaccept', { timeout: 10000 }); await B.page.click('#gameaccept');
    await waitFor(() => ev(A, () => window.__sharik.games.s.step === 'playing'));
    const g = [await clip(B, a, 1500), await clip(B, a, 1500)]; for (const id of g) await arrived(id);
    if (await waitFor(() => A.page.$$('.gvoicein').then(l => l.length === 2), 5000)) {
      await A.page.click('.gvoicein'); check('in a game: both are heard with one press', await waitFor(async () => (await A.page.$$('.gvoicein')).length === 0, 12000));
    } else {
      await reset(); await A.page.click(`.gcmsgs .voice[data-v="${g[0]}"] .play`);
      check('in a game: both are heard with one press', await waitFor(async () => (await ev(A, () => window.__heard.join())) === g.join(), 12000), await ev(A, () => window.__heard.join()));
    }
    await A.page.screenshot({ path: path.join(OUT, 'vnext-game.png') });

    // ---- the window as narrow as a phone
    await A.page.click('#gameclose'); if (await A.page.$('#cfmok')) await A.page.click('#cfmok'); await waitFor(() => ev(A, () => !window.__sharik.games.s));
    await A.page.setViewportSize({ width: 360, height: 640 }); const nb = await (await A.page.waitForSelector('.composer .sendbtn')).boundingBox();
    await A.page.mouse.move(nb.x + nb.width / 2, nb.y + nb.height / 2); await A.page.mouse.down(); await A.page.waitForSelector('#recsheet'); await A.page.mouse.up();
    check('on a narrow screen the panel fits', await ev(A, () => { const r = document.querySelector('#recsheet .sheet').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight + 1; }));
    await A.page.screenshot({ path: path.join(OUT, 'vnext-narrow.png') });

    // ---- 2.4.4: the speed (×1, ×1.5, ×2, kept), and a finger or the mouse drawn along the waves moves in it
    await ev(A, () => window.__sharikBack()); await sleep(300);
    const long = await clip(B, a, 6000); if (!await arrived(long)) throw new Error('long voice not there');
    await reset();
    const W = `#msgs .voice[data-v="${long}"]`;
    await A.page.locator(W).scrollIntoViewIfNeeded();
    check('no speed button before it plays (its place kept)', await ev(A, w => getComputedStyle(document.querySelector(w + ' .vspeed')).visibility === 'hidden', W));
    // a tap on the waves of one never played: it starts there
    const wb = await (await A.page.$(W + ' .wave')).boundingBox();
    const rtl = await ev(A, w => getComputedStyle(document.querySelector(w + ' .wave')).direction === 'rtl', W);
    const xAt = f => wb.x + wb.width * (rtl ? 1 - f : f);
    await A.page.mouse.click(xAt(0.5), wb.y + wb.height / 2);
    const tapped = await waitFor(() => ev(A, () => { const p = window.__sharik.ui.playing; return p && !p.paused && p.currentTime > 2.4; }), 6000);
    check('a tap on the waves of one not yet played starts it there', tapped, JSON.stringify(await ev(A, () => { const p = window.__sharik.ui.playing; return p && [p.paused, p.currentTime]; })));
    check('…and its speed button shows, at ×1', await ev(A, w => { const b = document.querySelector(w + ' .vspeed'); return getComputedStyle(b).visibility === 'visible' && b.textContent === '×1'; }, W));
    const wb2 = await (await A.page.$(W + ' .wave')).boundingBox();
    check('…the waves stay where they were', Math.abs(wb2.x - wb.x) < 1 && Math.abs(wb2.width - wb.width) < 1, JSON.stringify([wb, wb2]));
    const sp = async () => { await A.page.click(W + ' .vspeed'); return ev(A, w => [document.querySelector(w + ' .vspeed').textContent, window.__sharik.ui.playing && window.__sharik.ui.playing.playbackRate, localStorage.getItem('sharik.vrate')], W); };
    const s1 = await sp(), s2 = await sp(), s3 = await sp();
    check('the speed goes ×1.5, ×2, back to ×1, and is kept', s1.join() === '×1.5,1.5,1.5' && s2.join() === '×2,2,2' && s3.join() === '×1,1,1', JSON.stringify([s1, s2, s3]));
    await sp();                                                                  // ×1.5 for what follows
    await ev(A, () => window.__sharik.ui.playing.pause());
    await A.page.mouse.move(xAt(0.1), wb.y + wb.height / 2); await A.page.mouse.down();
    await A.page.mouse.move(xAt(0.4), wb.y + wb.height / 2, { steps: 6 }); await A.page.mouse.move(xAt(0.8), wb.y + wb.height / 2, { steps: 6 });
    const mid = await ev(A, () => window.__sharik.ui.playing.currentTime);
    await A.page.mouse.up(); await sleep(200);
    const drag = await ev(A, w => { const p = window.__sharik.ui.playing, k = document.querySelector(w + ' .knob'); return { t: p.currentTime, sel: !!document.querySelector('.head.selbar'), knob: k && !k.hidden }; }, W);
    check('drawn along the waves: it follows to where it stops', drag.t > 4.3 && drag.t < 5.3 && mid > 4.3 && !drag.sel && drag.knob, JSON.stringify({ mid, drag }));
    await A.page.screenshot({ path: path.join(OUT, 'vnext-speed.png') });
    const next = await ev(A, w => { const a = window.__sharik.ui.sounds; return [...a.values()].map(x => x.playbackRate); }, W);
    check('…the speed chosen is the same for every voice message', next.length > 1 && next.every(r => r === 1.5), JSON.stringify(next));
    await ev(A, () => localStorage.removeItem('sharik.vrate'));
  } catch (e) { console.log('ERR', e.stack); failures++; for (const d of all()) await d.page.screenshot({ path: path.join(OUT, NAME + '-err-' + d.name + '.png') }).catch(() => {}); }
  finally { for (const d of all()) await quit(d).catch(() => {}); fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }); }
  console.log(failures ? failures + ' FAILED' : 'ALL OK'); process.exit(failures ? 1 : 0);
})();
