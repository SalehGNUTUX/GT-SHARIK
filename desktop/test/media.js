// Sounds and videos sent as files (2.4.0): played in the chat by the app's own player on both sides, read through the app
// in pieces (ranges), only for files of the app's Downloads folder whose first bytes say they are sounds or videos; a format
// it cannot play offers another player. And a photo arriving in the open chat is read at once (it stayed unread in 2.3.0).
// node test/media.js <desktop dir> <output dir>
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const DESK = process.argv[2], OUT = process.argv[3];
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
let fails = 0;
const check = (what, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + what + (ok || !more ? '' : ' — ' + more)); if (!ok) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function launch(name, home) {
  fs.mkdirSync(home, { recursive: true });
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), SHARIK_PROFILE: name, SHARIK_DEBUG: '1', SHARIK_TEST_NET: '1' } });
  const page = await app.firstWindow(); await page.waitForLoadState('domcontentloaded');
  await page.setViewportSize({ width: 1280, height: 860 }).catch(() => {});
  page.on('pageerror', e => console.log('pageerror', name, e.message));
  await page.evaluate(() => { document.hasFocus = () => true; });
  return { app, page, home };
}
async function onboard(d, nm) {
  await d.page.waitForSelector('.onboard input[type=text]'); await d.page.fill('.onboard input[type=text]', nm);
  await d.page.click('.onboard .avgrid button:nth-child(3)'); await d.page.click('.onboard .btn.primary'); await d.page.waitForSelector('#list');
}
/** Two seconds of a tone, as a WAV file. */
function wav(sec = 2, rate = 16000) {
  const n = sec * rate, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i * 2 * Math.PI * 440 / rate) * 8000), 44 + i * 2);
  return b;
}
const waitMsgs = (page, n) => page.waitForFunction(n => document.querySelectorAll('#msgs .msg').length >= n, n, { timeout: 60000 });
const player = (page, name) => page.evaluate(name => {
  const box = [...document.querySelectorAll('.mbox')].find(b => b.querySelector('.fn b').textContent === name);
  if (!box) return null;
  const el = box.querySelector('.mplay');
  return { el: el ? el.tagName.toLowerCase() : null, src: el ? el.getAttribute('src') || '' : '', ready: el ? el.readyState : -1, dur: el ? el.duration : 0,
    note: !!box.querySelector('.mnote'), outside: box.querySelectorAll('.macts .btn').length };
}, name);

const fakeEar = page => page.evaluate(() => {
  window.__earLog = [];
  window.__earApi = window.__sharik.earTest({ ear: { watch: async on => { window.__earLog.push(['watch', on]); return true; }, play: async (src, at) => { window.__earLog.push(['play', String(src).slice(0, 12), at]); return true; },
    stop: async () => { window.__earLog.push(['stop']); return 1.0; }, on: fn => { window.__earFire = fn; } } });
});
(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-media-'));
  const A = await launch('a', path.join(base, 'a')), B = await launch('b', path.join(base, 'b'));
  const P = A.page, Q = B.page;
  try {
    await onboard(A, 'MediaA'); await onboard(B, 'MediaB');
    await P.click('.me .iconbtn.primary');
    const btn = P.locator('.dev', { hasText: 'MediaB' }).locator('button'); await btn.waitFor({ timeout: 20000 }); await btn.click();
    await Promise.all([P.waitForSelector('#paircode', { timeout: 20000 }), Q.waitForSelector('#paircode', { timeout: 20000 })]);
    await P.click('#pairok'); await Q.click('#pairok'); await P.waitForSelector('.composer');
    await Q.waitForSelector('#list .row'); await Q.click('#list .row'); await Q.waitForSelector('.composer');
    const n0 = await Q.evaluate(() => document.querySelectorAll('#msgs .msg').length);
    await fakeEar(Q); await fakeEar(P);                // a phone's sensor and player, stood in for (2.4.1)

    // a short video made here (a canvas recorded as WebM), a WAV sound, and a "video" the player cannot read
    const webm = Buffer.from(await P.evaluate(async () => {
      const c = document.createElement('canvas'); c.width = 320; c.height = 240; const g = c.getContext('2d');
      const rec = new MediaRecorder(c.captureStream(25), { mimeType: 'video/webm' }), parts = [];
      rec.ondataavailable = e => parts.push(e.data); rec.start(200);
      const t0 = performance.now();
      await new Promise(r => { const f = () => { const t = performance.now() - t0; g.fillStyle = `hsl(${t / 10},70%,50%)`; g.fillRect(0, 0, 320, 240); if (t < 2500) requestAnimationFrame(f); else r(); }; f(); });
      rec.stop(); await new Promise(r => { rec.onstop = r; });
      return [...new Uint8Array(await new Blob(parts).arrayBuffer())];
    }));
    check('a test video was made', webm.length > 1000, String(webm.length));
    const files = [{ name: 'clip.webm', mimeType: 'video/webm', buffer: webm }, { name: 'song.wav', mimeType: 'audio/wav', buffer: wav() },
      { name: 'old.avi', mimeType: 'video/x-msvideo', buffer: Buffer.alloc(4096, 7) }, { name: 'fake.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('#!/bin/sh\necho not a sound\n'.repeat(40)) }];
    // one at a time: two videos chosen together would be one album (2.4.4), shown as tiles
    for (const f of files) { await P.setInputFiles('.composer input[type=file]', f); await sleep(300); }
    await waitMsgs(Q, n0 + 4);
    await Q.waitForFunction(() => [...document.querySelectorAll('#msgs .msg')].slice(-4).every(m => !m.querySelector('.prog')), null, { timeout: 60000 });
    await sleep(2500);

    // the one who received them
    let v = await player(Q, 'clip.webm');
    check('received video: the app\'s own player, read through the app', v && v.el === 'video' && /^\/__media\/[0-9a-f]{24}$/.test(v.src), JSON.stringify(v));
    check('…it knows its length (read in pieces)', v && v.ready >= 1 && v.dur > 1.5, JSON.stringify(v));
    check('…with "another player" and "show in its folder"', v && v.outside === 2, JSON.stringify(v));
    const played = await Q.evaluate(async () => {
      const el = [...document.querySelectorAll('.mbox')].find(b => b.querySelector('.fn b').textContent === 'clip.webm').querySelector('video');
      el.muted = true; await el.play(); await new Promise(r => setTimeout(r, 1200)); const t1 = el.currentTime; el.pause();
      el.currentTime = 0.4; await new Promise(r => { el.onseeked = r; setTimeout(r, 3000); });
      return { t1, seek: el.currentTime, ready: el.readyState };
    });
    check('…it plays, and can be moved to another moment', played.t1 > 0.3 && Math.abs(played.seek - 0.4) < 0.3, JSON.stringify(played));
    // 2.4.1: a picture before it plays, its own buttons, the sound level with mute, enlarged and back
    check('the video shows a picture of itself before it plays', await Q.waitForFunction(() => { const v = [...document.querySelectorAll('.mbox')].find(b => b.querySelector('.fn b').textContent === 'clip.webm').querySelector('video'); return /^data:image\/jpeg;base64,/.test(v.poster); }, null, { timeout: 15000 }).then(() => true, () => false));
    const vb = async q => Q.evaluate(q => { const w = [...document.querySelectorAll('.mbox')].find(b => b.querySelector('.fn b').textContent === 'clip.webm').querySelector('.vwrap'); return w ? eval(q) : null; }, q);
    check('…with its own buttons: play, time, position, sound, enlarge', await vb("['.vplay', '.vtime', '.vseek', '.vvol', '.vfull'].every(s => w.querySelector(s)) && !w.querySelector('video').controls"));
    await vb("w.querySelector('.vvol').click()");
    check('the sound button shows a level that slides, with mute below it', await vb("!w.querySelector('.vpop').hidden && !!w.querySelector('.vpop .vvolr') && !!w.querySelector('.vpop .vmute')"));
    const lvl = await vb("(() => { const r = w.querySelector('.vvolr'); r.value = '30'; r.dispatchEvent(new Event('input')); return w.querySelector('video').volume; })()");
    check('…sliding it sets the level', Math.abs(lvl - 0.3) < 0.02, String(lvl));
    const mute = await vb("(() => { w.querySelector('.vmute').click(); return new Promise(r => setTimeout(() => r([w.querySelector('video').muted, w.querySelector('.vvolr').value]), 100)); })()");
    check('…mute silences it, and the level shows nothing', mute[0] === true && mute[1] === '0', JSON.stringify(mute));
    await vb("w.querySelector('.vmute').click()");
    await Q.locator('.mbox', { hasText: 'clip.webm' }).locator('.vfull').click();       // a real press: a page may not enlarge by itself
    const full = await Q.waitForFunction(() => document.fullscreenElement && document.fullscreenElement.classList.contains('vwrap') && document.fullscreenElement.classList.contains('full'), null, { timeout: 5000 }).then(() => true, () => false);
    await Q.screenshot({ path: path.join(OUT, 'media-full.png') });
    check('enlarged to the whole screen, with its buttons', full);
    await Q.locator('.vwrap.full .vfull').click({ force: true }).catch(() => {});
    check('…and back', await Q.waitForFunction(() => !document.fullscreenElement, null, { timeout: 5000 }).then(() => true, () => false));
    const a = await player(Q, 'song.wav');
    check('received sound file: an audio player, not a voice message', a && a.el === 'audio' && a.dur > 1.5 && !(await Q.$('.voice[data-v]')), JSON.stringify(a));
    const avi = await player(Q, 'old.avi');
    check('a format it cannot read: a note, and "open in another player" stays', avi && avi.note && !avi.el && avi.outside === 2, JSON.stringify(avi));
    const fake = await player(Q, 'fake.mp3');
    check('a file named like a sound that is not one is never served to the page', fake && fake.note && !fake.el, JSON.stringify(fake));
    await Q.screenshot({ path: path.join(OUT, 'media-received.png') });

    // what the page may ask for
    const rules = await Q.evaluate(async () => {
      const n = window.sharikNative;
      const out = await n.files.media('/etc/passwd'), dots = await n.files.media(location.pathname + '/../../../etc/passwd');
      const r404 = (await fetch('/__media/' + '0'.repeat(24))).status;
      const bad = await fetch('/__media/../index.html').then(r => r.status, () => 'error');
      return { out, dots, r404, bad };
    });
    check('a file outside the app\'s Downloads folder is refused', rules.out === null && rules.dots === null, JSON.stringify(rules));
    check('an unknown player address finds nothing', rules.r404 === 404, JSON.stringify(rules));
    const link = path.join(B.home, 'Downloads', 'GT-SHARIK', 'link.mp4');
    try { fs.symlinkSync('/etc/hostname', link); } catch (e) {}
    check('a link in the folder pointing outside it is refused', await Q.evaluate(p => window.sharikNative.files.media(p), link) === null);
    // opening a received file with an app of this computer (2.4.0): an install package only after a yes; only apps listed for it
    const deb = path.join(B.home, 'Downloads', 'GT-SHARIK', 'tool.deb');
    fs.writeFileSync(deb, Buffer.alloc(2048, 1));
    const op = await Q.evaluate(async p => { const f = window.sharikNative.files; return { inst: await f.openFile(p), other: await f.openWith(p, 'evil.desktop', true), out: await f.openFile('/etc/passwd'), apps: await f.apps('/etc/passwd'), list: await f.apps(p) }; }, deb);
    check('an install package: asked first, never opened unasked', op.inst === 'install', JSON.stringify(op));
    check('…opened only with an app the computer listed for that file', op.other === 'denied' || op.other === 'install', JSON.stringify(op));
    check('…and nothing outside the Downloads folder', op.out === 'denied' && Array.isArray(op.apps) && op.apps.length === 0 && Array.isArray(op.list), JSON.stringify(op));
    const range = await Q.evaluate(async () => {
      const src = [...document.querySelectorAll('.mbox')].find(b => b.querySelector('.fn b').textContent === 'song.wav').querySelector('audio').getAttribute('src');
      const r = await fetch(src, { headers: { range: 'bytes=0-43' } }), b = new Uint8Array(await r.arrayBuffer());
      return { status: r.status, len: b.length, riff: String.fromCharCode(...b.slice(0, 4)), type: r.headers.get('content-type'), cr: r.headers.get('content-range'), sniff: r.headers.get('x-content-type-options') };
    });
    check('…read in pieces: 206 with only the bytes asked for', range.status === 206 && range.len === 44 && range.riff === 'RIFF' && /^bytes 0-43\/\d+$/.test(range.cr || ''), JSON.stringify(range));
    check('…served as what its bytes say, never guessed again', range.type === 'audio/wav' && range.sniff === 'nosniff', JSON.stringify(range));

    // the one who sent them: its own copy plays too (this run)
    const mine = await player(P, 'clip.webm');
    check('the sender\'s own video plays in its chat', mine && mine.el === 'video' && (mine.src.startsWith('blob:') || /^\/__media\//.test(mine.src)), JSON.stringify(mine));
    // 2.4.3: a copy of what was sent, kept in the sender's own folder, the same bytes
    const sentCopy = path.join(A.home, 'Downloads', 'GT-SHARIK', 'clip.webm');
    check('the sender keeps a copy of a sent file in its own folder', fs.existsSync(sentCopy) && fs.readFileSync(sentCopy).equals(webm), sentCopy);
    const sentPath = await P.evaluate(async () => { const { S, core } = window.__sharik; const all = await S.messages.all(); const m = all.find(x => x.file && x.file.name === 'clip.webm' && x.from === core.myId); return m && m.file.path; });
    check('…and its message knows where', typeof sentPath === 'string' && sentPath.endsWith('clip.webm'), String(sentPath));

    // one player at a time; a reaction (the message drawn again) does not start it over
    const one = await Q.evaluate(async () => {
      const box = n => [...document.querySelectorAll('.mbox')].find(b => b.querySelector('.fn b').textContent === n);
      const v = box('clip.webm').querySelector('video'), s = box('song.wav').querySelector('audio');
      v.muted = true; s.muted = true; await v.play(); await new Promise(r => setTimeout(r, 300)); await s.play(); await new Promise(r => setTimeout(r, 300));
      return { videoPaused: v.paused, soundPlaying: !s.paused, t: s.currentTime };
    });
    check('starting one pauses the other', one.videoPaused && one.soundPlaying, JSON.stringify(one));
    const msgId = await Q.evaluate(() => [...document.querySelectorAll('.mbox')].find(b => b.querySelector('.fn b').textContent === 'song.wav').closest('.msg').id.slice(2));
    await Q.evaluate(async id => { const { core } = window.__sharik; await core.react(id, '👍'); }, msgId).catch(e => console.log('react:', e.message));
    await sleep(800);
    const kept = await Q.evaluate(() => { const s = [...document.querySelectorAll('.mbox')].find(b => b.querySelector('.fn b').textContent === 'song.wav').querySelector('audio'); return { playing: !s.paused, t: s.currentTime }; });
    check('…and the message drawn again keeps it playing where it was', kept.playing && kept.t > one.t, JSON.stringify({ one, kept }));
    await Q.evaluate(() => document.querySelectorAll('.mplay').forEach(x => x.pause()));

    // 2.4.1: at the ear (the phone's parts stood in for): the sensor is asked while it plays; near: handed over a little
    // before where it was, the page's player paused; its time follows; at the end the page's player ends too
    const ear = await Q.evaluate(async () => {
      const L = window.__earLog; L.length = 0;
      const s = [...document.querySelectorAll('.mbox')].find(b => b.querySelector('.fn b').textContent === 'song.wav').querySelector('audio');
      s.muted = true; s.currentTime = 0; await s.play().catch(() => {}); await new Promise(r => setTimeout(r, 800));
      const watched = L.some(x => x[0] === 'watch' && x[1] === true) || window.__earApi.state.watching === true;
      window.__earFire('ear', { ev: 'ear', near: true }); await new Promise(r => setTimeout(r, 400));
      const handed = L.find(x => x[0] === 'play'), paused = s.paused;
      window.__earFire('earpos', { ev: 'earpos', t: 1.25 }); const t = s.currentTime;
      let ended = false; s.addEventListener('ended', () => { ended = true; }, { once: true });
      window.__earFire('earend', { ev: 'earend' }); await new Promise(r => setTimeout(r, 100));
      return { watched, handed, paused, t, ended };
    });
    check('a sound file: the sensor is watched while it plays', ear.watched, JSON.stringify(ear));
    check('…at the ear: handed over by its address, from a little before, the page\'s player paused', ear.handed && ear.handed[1].startsWith('/__media/') && ear.handed[2] >= 0 && ear.paused, JSON.stringify(ear));
    check('…its time follows the phone\'s, and it ends with it', Math.abs(ear.t - 1.25) < 0.05 && ear.ended, JSON.stringify(ear));
    const back = await Q.evaluate(async () => {
      const L = window.__earLog; L.length = 0;
      const s = [...document.querySelectorAll('.mbox')].find(b => b.querySelector('.fn b').textContent === 'song.wav').querySelector('audio');
      s.currentTime = 0; await s.play().catch(() => {}); await new Promise(r => setTimeout(r, 300));
      // 2.4.2: the sound ended, the phone let its sensor go: a tap plays on the speaker, never waiting for an ear
      const stale = { handed: L.some(x => x[0] === 'play'), playing: !s.paused };
      window.__earFire('ear', { ev: 'ear', near: true }); await new Promise(r => setTimeout(r, 400));   // the sensor, asked again, says near
      const handed = L.some(x => x[0] === 'play');
      window.__earFire('ear', { ev: 'ear', near: false }); window.__earFire('earpaused', { ev: 'earpaused', t: 0.8 });
      await s.play().catch(() => {}); await new Promise(r => setTimeout(r, 400));                          // a tap on Play: back to the speaker
      const r = { stale, handed, stopped: L.some(x => x[0] === 'stop'), playing: !s.paused, t: s.currentTime };
      s.pause(); return r;
    });
    check('…a tap after it ended plays on the speaker (no silent wait for an ear)', !back.stale.handed && back.stale.playing, JSON.stringify(back));
    check('…and at the ear again: handed over', back.handed, JSON.stringify(back));
    check('…away, then Play: back on the speaker from where the phone was', back.stopped && back.playing && back.t >= 0.95, JSON.stringify(back));
    const notEar = await Q.evaluate(async () => {
      const L = window.__earLog; L.length = 0;
      const s = [...document.querySelectorAll('.mbox')].find(b => b.querySelector('.fn b').textContent === 'song.wav').querySelector('audio');
      s.currentTime = 0; await s.play().catch(() => {}); await new Promise(r => setTimeout(r, 300));
      window.__earFire('ear', { ev: 'ear', near: true }); await new Promise(r => setTimeout(r, 300));
      const handed = L.some(x => x[0] === 'play');
      window.__earFire('ear', { ev: 'ear', near: false }); window.__earFire('earpaused', { ev: 'earpaused', t: 0.2 });   // at once: it was not the ear
      await new Promise(r => setTimeout(r, 600));
      const r = { handed, stopped: L.some(x => x[0] === 'stop'), playing: !s.paused }; s.pause(); return r;
    });
    check('given to the earpiece but not at the ear after all: back on the speaker at once', notEar.handed && notEar.stopped && notEar.playing, JSON.stringify(notEar));
    const mineEar = await P.evaluate(async () => {
      const L = window.__earLog; L.length = 0;
      const s = [...document.querySelectorAll('.mbox')].find(b => b.querySelector('.fn b').textContent === 'song.wav')?.querySelector('audio');
      if (!s) return null;
      s.muted = true; await s.play().catch(() => {}); await new Promise(r => setTimeout(r, 300));
      window.__earFire('ear', { ev: 'ear', near: true }); await new Promise(r => setTimeout(r, 800));
      const p = L.find(x => x[0] === 'play'); window.__earFire('ear', { ev: 'ear', near: false }); window.__earFire('earstop', { ev: 'earstop' }); s.pause();
      return p || { none: L, src: (s.currentSrc || '').slice(0, 8), hooked: !!s.earHooked, blob: !!s.earBlob, err: window.__earErr || null, st: { near: window.__earApi.state.near, handed: !!window.__earApi.state.handed, el: window.__earApi.state.el === s } };
    });
    check('the sender\'s own sound is handed over (its bytes, or its kept copy)', Array.isArray(mineEar) && (mineEar[1].startsWith('b64:') || mineEar[1].startsWith('/__media/')), JSON.stringify(mineEar));

    // a photo arriving in the open chat: read at once (2.3.0 kept it unread)
    const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000' + '1f15c4890000000d49444154789c6360f8cfc0f01f0005000201' + 'e2219bc30000000049454e44ae426082', 'hex');
    const nb = await Q.evaluate(() => document.querySelectorAll('#msgs .msg').length);
    await P.setInputFiles('.composer input[type=file]', { name: 'dot.png', mimeType: 'image/png', buffer: png });
    await waitMsgs(Q, nb + 1); await sleep(2500);
    const st = await Q.evaluate(async () => { const { S } = window.__sharik; const all = await S.messages.byState('unread'); return all.length; }).catch(() => -1);
    const badge = await Q.evaluate(() => { const r = document.querySelector('#list .row'); const u = r && r.querySelector('.unread, .badge'); return u ? u.textContent.trim() : ''; });
    check('a photo arriving in the open chat is read at once', st === 0 && !badge, JSON.stringify({ unread: st, badge }));
    const seen = await P.waitForFunction(() => { const m = [...document.querySelectorAll('#msgs .msg')].pop(); return m && m.querySelector('.ticks.read, .read'); }, null, { timeout: 15000 }).then(() => true, () => false);
    check('…and its sender sees it read', seen);

    // 2.4.3: the app started again (nothing left in memory): the sender's video still plays, from its kept copy
    await P.reload(); await P.waitForSelector('#list .row', { timeout: 30000 }); await P.click('#list .row'); await P.waitForSelector('.composer');
    await P.waitForFunction(() => [...document.querySelectorAll('.mbox')].some(b => b.querySelector('.fn b').textContent === 'clip.webm'), null, { timeout: 15000 }).catch(() => {});
    await sleep(1500);
    const after = await player(P, 'clip.webm');
    check('after a restart the sender\'s own video still plays, with "another player" and "show in its folder"', after && after.el === 'video' && /^\/__media\/[0-9a-f]{24}$/.test(after.src) && !after.note && after.outside === 2, JSON.stringify(after));
  } catch (e) { console.log('ERR', e.stack); fails++; }
  await Promise.all([A.app.close(), B.app.close()]).catch(() => {});
  console.log(fails ? fails + ' FAILED' : 'ALL OK');
  process.exit(fails ? 1 : 0);
})();
