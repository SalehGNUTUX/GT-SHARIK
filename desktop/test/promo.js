// Films the real app for the promotional clip: a computer (A), a phone (B, the same shared interface at phone size) and a
// third member (C), talking to each other. Every clip: pictures with their times, the presses, and named moments.
// bash test/ci/run.sh promo
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const DESK = process.argv[2], OUT = path.join(process.argv[3], 'clips');
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const waitFor = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await Promise.resolve(fn()).catch(() => false)) return true; await sleep(120); } throw new Error('waited in vain: ' + String(fn).slice(0, 120)); };
let failures = 0;
const EN = process.env.PROMO_LANG === 'en', say = (ar, en) => EN ? en : ar;       // the app itself, the names and the words
async function launch(name, home, size) {
  fs.mkdirSync(home, { recursive: true });
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DOWNLOAD_DIR: path.join(home, 'Downloads'), SHARIK_PROFILE: name, SHARIK_DEBUG: '1', SHARIK_FAKE_MEDIA: '1', SHARIK_TEST_NET: '1', ...(size.phone ? { SHARIK_AS_PHONE: '1' } : {}) } });
  const page = await app.firstWindow();
  page.on('pageerror', e => console.log(`[${name} pageerror]`, e.message));
  await page.waitForLoadState('domcontentloaded');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: size.w, height: size.h, deviceScaleFactor: size.k, mobile: !!size.phone });
  if (size.phone) await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await cdp.send('Emulation.setScrollbarsHidden', { hidden: true });
  // taking a picture moves the page for an instant and a press then misses: one at a time
  let turn = Promise.resolve(); const alone = fn => { const p = turn.then(fn); turn = p.catch(() => {}); return p; };
  return { app, page, cdp, name, size, alone, ev: (f, a) => page.evaluate(f, a) };
}
async function onboard(d, nm, av, theme, wall) {
  await d.ev(l => localStorage.setItem('sharik.lang', l), EN ? 'en' : 'ar'); await d.page.reload();
  await d.page.waitForSelector('.onboard input[type=text]');
  await d.page.fill('.onboard input[type=text]', nm);
  await d.page.click(`.onboard .avgrid button:nth-child(${av})`);
  await d.page.click('.onboard .btn.primary'); await d.page.waitForSelector('#list');
  await d.ev(([th, w]) => { localStorage.setItem('sharik.theme', th); return window.__sharik.S.kv.set('walls', { all: { w, dim: 20, blur: 0 }, by: {} }); }, [theme, wall]);
  await d.page.reload(); await d.page.waitForSelector('#list');
  await d.ev(() => { document.hasFocus = () => true; });                 // three windows, one focus: each is being looked at
}
/** Films the devices while fn runs. c.tap(d, selector) presses and remembers where; c.mark(name) names a moment. */
async function film(targets, fn, hold = 900) {
  const t0 = Date.now(); let stop = false; const marks = {}, now = () => Date.now() - t0;
  for (const [d] of targets) d.taps = [];
  const c = { now, mark: n => { marks[n] = now(); },
    at: (d, x, y) => { if (d.taps) d.taps.push([now(), x / d.size.w, y / d.size.h]); },
    tap: async (d, sel, o = {}) => {
      const el = typeof sel === 'string' ? d.page.locator(sel).first() : sel; await el.waitFor({ timeout: 20000 }); await sleep(o.before ?? 350);
      const b = await el.boundingBox(); c.at(d, b.x + b.width / 2, b.y + b.height / 2); await sleep(120); await d.alone(() => el.click({ timeout: 8000 })); } };
  const loops = targets.map(async ([d, name]) => {
    const dir = path.join(OUT, name); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    const frames = []; let last = '', n = 0;
    while (!stop) {
      const t = now(), r = await d.alone(() => d.cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 92 })).catch(() => null); if (!r) { await sleep(50); continue; }
      const h = crypto.createHash('md5').update(r.data).digest('hex');
      if (h !== last) { last = h; fs.writeFileSync(path.join(dir, String(++n).padStart(4, '0') + '.jpg'), Buffer.from(r.data, 'base64')); frames.push([t, n]); } else await sleep(15);
    }
    return () => fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ w: d.size.w, h: d.size.h, end: now(), frames, taps: d.taps, marks }));
  });
  let err = null;
  try { await fn(c); await sleep(hold); c.mark('end'); } catch (e) { err = e; }
  stop = true; for (const save of await Promise.all(loops)) save();
  console.log(`clip ${targets.map(x => x[1]).join('+')}: ${now()} ms, ${targets.map(x => fs.readdirSync(path.join(OUT, x[1])).length - 1).join('/')} pictures ${JSON.stringify(marks)}`);
  if (err) throw err;
}
const part = async (name, fn) => { try { await fn(); console.log('ok   ' + name); } catch (e) { failures++; console.log('FAIL ' + name + ' — ' + e.message.slice(0, 600)); for (const d of all) await d.page.screenshot({ path: path.join(OUT, `fail-${name}-${d.name}.png`) }).catch(() => {}); } };
const all = [];
const toList = async d => { for (let i = 0; i < 6; i++) if (!await d.ev(() => window.__sharikBack())) break; };
const open = async (d, nm) => {                             // the list may change its order under the press: sure of the name, or again
  for (let i = 0; i < 5; i++) {
    await toList(d); await sleep(250); const id = await d.ev(nm => { const { core } = window.__sharik; return [...core.groups.values()].find(g => g.name === nm)?.id || [...core.contacts.keys()].find(i => core.displayName(i) === nm); }, nm);
    await d.page.locator(`#list .row[data-chat="${id}"]`).click({ timeout: 5000 }).catch(() => {});
    if (await waitFor(() => d.page.locator('.head .mid b').first().textContent().then(t => t === nm), 2000).catch(() => false)) return;
  }
  throw new Error('chat not opened: ' + nm);
};
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-promo-'));
  const PC = { w: 1280, h: 800, k: 1.5 }, PH = { w: 392, h: 820, k: 2.2, phone: true };
  const [A, B, C] = await Promise.all([launch('a', base + '/a', PC), launch('b', base + '/b', PH), launch('c', base + '/c', PC)]); all.push(A, B, C);
  await onboard(A, say('يوسف', 'Adam'), 10, 'dark', 'aurora'); await onboard(B, say('أمي', 'Mom'), 2, 'light', 'doodle');
  const id = d => d.ev(() => window.__sharik.core.myId), a = await id(A), b = await id(B), c = await id(C).catch(() => null);
  const text = (d, to, s) => d.ev(([to, s]) => window.__sharik.core.sendText(to, s), [to, s]);
  const pairing = async (x, y, yName, k) => {
    await k.tap(x, '.me .iconbtn.primary'); k.mark('list');
    await k.tap(x, x.page.locator('.dev', { hasText: yName }).locator('button'), { before: 900 });
    await Promise.all([x, y].map(d => d.page.waitForSelector('#paircode', { timeout: 20000 }))); k.mark('code'); await sleep(2200);
    await k.tap(x, '#pairok'); await sleep(500); await k.tap(y, '#pairok');
    await Promise.all([x, y].map(d => d.page.waitForSelector('.head'))); k.mark('paired');
  };
  await part('pair', () => film([[A, 'pair-pc'], [B, 'pair-ph']], async k => { await sleep(700); await pairing(A, B, say('أمي', 'Mom'), k); }, 1500));
  if (failures) throw new Error('not paired');
  await onboard(C, say('جدّي', 'Grandpa'), 5, 'dark', 'deep');
  await part('pair-c', async () => { await toList(A); await pairing(A, C, say('جدّي', 'Grandpa'), { tap: (d, s) => (typeof s === 'string' ? d.page.locator(s).first() : s).click({ timeout: 20000 }), mark() {} }); });

  await text(B, a, say('متى تصل يا يوسف؟ العشاء جاهز 🍲', 'When will you be home, Adam? Dinner is ready 🍲')); await open(A, say('أمي', 'Mom')); await open(B, say('يوسف', 'Adam')); await sleep(800);
  const photo = await A.ev(() => {
    const c = document.createElement('canvas'); c.width = 1200; c.height = 800; const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 520);
    g.addColorStop(0, '#2b2a6b'); g.addColorStop(.45, '#c2477a'); g.addColorStop(.8, '#ff9a56'); g.addColorStop(1, '#ffd27a'); x.fillStyle = g; x.fillRect(0, 0, 1200, 520);
    const s = x.createRadialGradient(760, 430, 10, 760, 430, 260); s.addColorStop(0, 'rgba(255,250,220,1)'); s.addColorStop(.28, 'rgba(255,236,170,.95)'); s.addColorStop(.3, 'rgba(255,220,140,.35)'); s.addColorStop(1, 'rgba(255,200,120,0)'); x.fillStyle = s; x.fillRect(400, 120, 720, 400);
    const hill = (y, h, col, f, p) => { x.fillStyle = col; x.beginPath(); x.moveTo(0, 520); for (let i = 0; i <= 1200; i += 6) x.lineTo(i, y - h * (Math.sin(i * f + p) * .5 + .5) - h * .4 * Math.sin(i * f * 2.3 + p * 2)); x.lineTo(1200, 520); x.fill(); };
    hill(505, 130, '#6b3a78', .006, 1); hill(518, 80, '#42285f', .009, 3);
    const w = x.createLinearGradient(0, 520, 0, 800); w.addColorStop(0, '#f08b5c'); w.addColorStop(.35, '#8c4a80'); w.addColorStop(1, '#1d2355'); x.fillStyle = w; x.fillRect(0, 520, 1200, 280);
    for (let i = 0; i < 90; i++) { const y = 526 + i * 3, r = 26 + i * 1.6; x.fillStyle = `rgba(255,232,170,${.5 - i * .005})`; x.fillRect(760 - r * (.5 + .5 * Math.abs(Math.sin(i * 1.7))), y, 2 * r * (.4 + .6 * Math.abs(Math.sin(i * 2.9))), 1.6); }
    x.fillStyle = '#17183d'; x.beginPath(); x.moveTo(250, 600); x.lineTo(420, 600); x.lineTo(395, 628); x.lineTo(275, 628); x.fill(); x.beginPath(); x.moveTo(335, 596); x.lineTo(335, 470); x.lineTo(412, 588); x.fill(); x.beginPath(); x.moveTo(327, 590); x.lineTo(327, 500); x.lineTo(272, 590); x.fill();
    return c.toDataURL('image/jpeg', .92).split(',')[1];
  });
  await part('chat', () => film([[A, 'chat-pc'], [B, 'chat-ph']], async k => {
    await sleep(600); k.mark('type'); await A.page.focus('.composer textarea'); await A.page.locator('.composer textarea').pressSequentially(say('أنا في الطريق، خمس دقائق وأكون معكم', 'Almost there, five more minutes!'), { delay: 70 });
    await k.tap(A, '.composer .sendbtn'); k.mark('sent'); await B.page.waitForSelector('.msg.in .text >> text=' + say('أنا في الطريق', 'Almost there')); await sleep(900);
    k.mark('react'); await B.ev(() => { const { S, core, ui } = window.__sharik; return S.messages.chat(ui.chat, 1).then(l => core.react(l[0].id, '❤️')); }); await A.page.waitForSelector('.rxs', { timeout: 8000 }); await sleep(1000);
    await B.page.setInputFiles('.composer input[type=file]', { name: say('الغروب.jpg', 'sunset.jpg'), mimeType: 'image/jpeg', buffer: Buffer.from(photo, 'base64') }); await A.page.waitForSelector('.msg.in img.photo[src^="blob:"]', { timeout: 15000 }); k.mark('photo'); await sleep(250); await A.ev(b => window.__sharik.core.markRead(b), b); await sleep(1050);
    await A.page.focus('.composer textarea'); await A.page.locator('.composer textarea').pressSequentially(say('ما أجمل هذا الغروب! 😍', 'What a beautiful sunset! 😍'), { delay: 70 }); await k.tap(A, '.composer .sendbtn'); k.mark('sent2'); await B.page.waitForSelector('.msg.in .text >> text=' + say('ما أجمل', 'What a'));
  }, 1500));

  const clip = (d, to, ms) => d.ev(async ([to, ms]) => {
    const n = 8 * ms, v = new DataView(new ArrayBuffer(44 + n)), str = (at, x) => [...x].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
    str(0, 'RIFF'); v.setUint32(4, 36 + n, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); str(36, 'data'); v.setUint32(40, n, true);
    for (let i = 0; i < n; i++) v.setUint8(44 + i, 128);
    await window.__sharik.core.sendFile(to, new Blob([v.buffer], { type: 'audio/webm' }), 'voice', 'v.webm', { dur: Math.round(ms / 1000) });
  }, [to, ms]);
  await part('voice', async () => {
    for (const ms of [3000, 3000, 3000]) { await clip(A, b, ms); await sleep(300); } await waitFor(() => B.page.locator('.msg.in .voice').count().then(n => n === 3));
    await film([[B, 'voice-ph']], async k => { await sleep(500); await k.tap(B, '.msg.in .voice .play'); k.mark('play'); await waitFor(() => B.ev(() => { const p = window.__sharik.ui.playing; return p && p.mid === [...document.querySelectorAll('.msg.in .voice')].at(-1).dataset.v; }), 12000); k.mark('third'); await sleep(3000); }, 500);
    await film([[B, 'sheet-ph']], async k => {
      await sleep(500); const r = await B.page.locator('.composer .sendbtn').boundingBox(), x = r.x + r.width / 2, y = r.y + r.height / 2; k.at(B, x, y); k.mark('hold');
      await B.alone(async () => { await B.page.mouse.move(x, y); await B.page.mouse.down(); await sleep(560); }); await B.page.waitForSelector('#recsheet'); await B.alone(() => B.page.mouse.up()); k.mark('sheet'); await sleep(1300); await k.tap(B, '#recdirect'); k.mark('off'); await sleep(1300); await k.tap(B, '#recsheet header button');
      await k.tap(B, '.composer .sendbtn'); await B.page.waitForSelector('#recend'); k.mark('rec'); await sleep(2600); await k.tap(B, '#recend'); await B.page.waitForSelector('.vdraft'); k.mark('draft'); await sleep(900); await k.tap(B, '.vdraft .vsend'); k.mark('sent');
    }, 1500);
    await B.ev(() => localStorage.setItem('sharik.dev.voiceDirect', 'on'));
  });

  // the cameras: a drawn room with the app's own drawn people, in place of the test pattern
  const cam = (d, av, hue) => d.ev(async ([av, hue]) => {
    const { avatarUrl } = await import('./js/avatars.js'), im = new Image(); im.src = avatarUrl('av:' + av); await im.decode();
    const c = document.createElement('canvas'); c.width = 1280; c.height = 720; const x = c.getContext('2d'), pic = document.createElement('canvas'); pic.width = pic.height = 900; const px = pic.getContext('2d'); px.drawImage(im, 0, 0, 900, 900); const bg = px.getImageData(4, 4, 1, 1).data;
    const all = px.getImageData(0, 0, 900, 900); for (let i = 0; i < all.data.length; i += 4) if (Math.abs(all.data[i] - bg[0]) + Math.abs(all.data[i + 1] - bg[1]) + Math.abs(all.data[i + 2] - bg[2]) < 30) all.data[i + 3] = 0; px.putImageData(all, 0, 0);
    const draw = () => { const t = performance.now() / 1000, g = x.createLinearGradient(0, 0, 1280, 720); g.addColorStop(0, `hsl(${hue} 45% 78%)`); g.addColorStop(1, `hsl(${hue + 20} 40% 58%)`); x.fillStyle = g; x.fillRect(0, 0, 1280, 720);
      x.fillStyle = '#fff8'; x.fillRect(90, 90, 250, 300); x.fillStyle = '#9fd4ff'; x.fillRect(104, 104, 222, 272); x.fillStyle = '#fff'; x.fillRect(210, 104, 10, 272); x.fillRect(104, 235, 222, 10);
      x.fillStyle = `hsl(${hue + 10} 35% 42%)`; x.fillRect(960, 210, 240, 16); for (const [i, h] of [[0, 90], [1, 110], [2, 76], [3, 100], [4, 84]]) { x.fillStyle = `hsl(${i * 70 + hue} 55% 55%)`; x.fillRect(975 + i * 40, 210 - h, 32, h); }
      x.save(); x.translate(640, 760); x.rotate(Math.sin(t * 1.3) * .025); x.drawImage(pic, -300, -590 + Math.sin(t * 2.1) * 6, 600, 600); x.restore(); };
    draw(); setInterval(draw, 40); const md = navigator.mediaDevices, gum = md.getUserMedia.bind(md);
    md.getUserMedia = async o => { if (!o.video) return gum(o); const s = o.audio ? await gum({ audio: o.audio }) : new MediaStream(); s.addTrack(c.captureStream(25).getVideoTracks()[0]); return s; };
  }, [av, hue]);
  await part('call', async () => {
    await cam(A, 9, 205); await cam(B, 1, 35);
    await film([[A, 'call-pc'], [B, 'call-ph']], async k => {
      await sleep(400); await k.tap(A, `.head .iconbtn[title="${say('مكالمة مرئية', 'Video call')}"]`); await B.page.waitForSelector('#callaccept', { timeout: 15000 }); k.mark('ring'); await sleep(1500); await k.tap(B, '#callacceptvideo');
      for (const d of [A, B]) await waitFor(() => d.ev(() => window.__sharik.calls.call && window.__sharik.calls.call.step === 'live'), 30000); await waitFor(() => A.ev(() => { const v = document.querySelector('#call video.remote'); return v && v.videoWidth > 0; }), 15000); k.mark('live'); await sleep(6500);
    }, 300);
  });
  await A.ev(() => window.__sharik.calls.hangup()); await waitFor(() => B.ev(() => !window.__sharik.calls.call)); await sleep(2500);

  await part('group', async () => {
    const cid = await id(C), gid = await A.ev(([b, c, n]) => window.__sharik.core.createGroup(n, [b, c]).then(g => g.id), [b, cid, say('العائلة', 'Family')]);
    for (const d of [B, C]) { await toList(d); await d.page.waitForSelector('#invbanner', { timeout: 20000 }); await d.page.click('#invbanner'); await d.page.click('[data-accept]'); await sleep(400); await toList(d); }
    await waitFor(() => A.ev(() => [...window.__sharik.core.groups.values()].some(g => g.members.length === 3)), 20000); await open(A, say('العائلة', 'Family')); await sleep(1500);
    const big = path.join(base, say('صور الرحلة.zip', 'Trip photos.zip')); fs.writeFileSync(big, crypto.randomBytes(120 * 1024 * 1024));
    await text(A, gid, say('ما رأيكم في نزهة يوم الجمعة؟ 🌳', 'How about a picnic on Friday? 🌳')); await waitFor(() => C.ev(g => window.__sharik.S.messages.chat(g, 5).then(l => l.some(m => m.kind === 'text')), gid));
    await film([[A, 'group-pc']], async k => {
      await sleep(900); await text(B, gid, say('فكرة رائعة! سأحضّر الشاي والحلوى', 'Great idea! I will bring tea and sweets')); await sleep(1100); await text(C, gid, say('وأنا آتي بالقصص 😄', 'And I will bring the stories 😄')); await sleep(1100); k.mark('talk');
      await A.page.setInputFiles('.composer input[type=file]', big); await A.page.waitForSelector('.filecard'); k.mark('file'); await waitFor(() => A.ev(g => window.__sharik.S.messages.chat(g, 1).then(l => l[0].file && l[0].state !== 'sending' && l[0].state !== 'pending'), gid), 60000); k.mark('done');
    }, 1300);
  });

  await part('chess', async () => {
    await open(A, say('أمي', 'Mom')); await open(B, say('يوسف', 'Adam')); await A.page.click('#gamebtn'); await A.page.click('#gpick-chess .gmain'); await B.page.waitForSelector('#gameaccept', { timeout: 10000 }); await B.page.click('#gameaccept');
    const n = d => d.ev(() => window.__sharik.games.s.st.n), sq = s => `#gameboard .sq[data-i="${(8 - +s[1]) * 8 + 'abcdefgh'.indexOf(s[0])}"]`; await waitFor(() => B.ev(() => window.__sharik.games.s.step === 'playing')); await B.page.waitForSelector(sq('e2')); await sleep(800);
    await film([[B, 'chess-ph'], [A, 'chess-pc']], async k => {
      for (const [d, f, t] of [[A, 'e2', 'e4'], [B, 'e7', 'e5'], [A, 'g1', 'f3'], [B, 'b8', 'c6'], [A, 'f1', 'c4'], [B, 'g8', 'f6'], [A, 'd2', 'd3'], [B, 'f8', 'c5']]) { await k.tap(d, sq(f), { before: 200 }); await k.tap(d, sq(t), { before: 200 }); await waitFor(async () => await n(A) === await n(B)); }
    }, 900);
    await A.page.click('#gameclose'); await A.page.click('#cfmok'); await waitFor(() => A.ev(() => !window.__sharik.games.s)); await waitFor(() => B.ev(() => !window.__sharik.games.s)).catch(() => {}); await toList(B);
  });
  await part('pool', async () => {
    await toList(A); await A.page.click('#playalone'); await A.page.waitForSelector('#ailevel'); await A.page.locator('#ailevel button', { hasText: say('محترف', 'Pro') }).click(); await A.page.click('#gpick-pool .gmain'); await waitFor(() => A.ev(() => window.__sharik.games.s && window.__sharik.games.s.step === 'playing')); await A.page.waitForSelector('.poolcv'); await sleep(1200);
    await film([[A, 'pool-pc']], async k => {
      const cv = await (await A.page.$('.poolcv')).boundingBox(), z = cv.width / 2920, sx = w => cv.x + (w + 190) * z, sy = w => cv.y + (w + 190) * z, cx = 515, cy = 635;
      const M = (k, ...a) => A.alone(() => A.page.mouse[k](...a));
      await M('move', sx(cx + 900), sy(cy - 380)); await sleep(300); for (let i = 0; i <= 12; i++) { await M('move', sx(cx + 900), sy(cy - 380 + i * 31.6)); await sleep(60); }
      await M('move', sx(cx + 600), sy(cy)); await M('click', sx(cx + 600), sy(cy)); await sleep(200); await M('move', sx(cx - 300), sy(cy)); await M('down'); k.mark('pull'); for (let i = 1; i <= 14; i++) { await M('move', sx(cx - 300) - 170 * i / 14, sy(cy)); await sleep(40); } await sleep(300); await M('up'); k.mark('shot'); await sleep(6000);
    }, 200);
    await A.page.click('#gameclose'); if (await A.page.waitForSelector('#cfmok', { timeout: 2000 }).catch(() => null)) await A.page.click('#cfmok');
  });

  await part('lock', async () => {
    await toList(B); await B.page.click('.bar .chip:last-of-type'); await B.page.click('[data-sec=privacy]'); await B.page.click('#lockset-on'); await B.page.fill('#locknew', 'Bahr-2468'); await B.page.fill('#lockagain', 'Bahr-2468'); await B.page.click('#locksave'); await waitFor(() => B.ev(() => window.__sharik.lock.on)); await toList(B); await sleep(500);
    await film([[B, 'lock-ph']], async k => {
      await sleep(900); await B.ev(() => window.__sharik.lockNow()); await B.page.waitForSelector('#lockpw'); k.mark('locked'); await sleep(1200); await B.page.locator('#lockpw').pressSequentially('Bahr-2468', { delay: 110 }); await B.page.press('#lockpw', 'Enter'); await waitFor(() => B.ev(() => !window.__sharik.lock.locked)); k.mark('open');
    }, 1500);
  });
  await part('looks', async () => {
    await open(A, say('أمي', 'Mom')); await sleep(800);
    await film([[A, 'looks-pc']], async k => { await sleep(900); await k.tap(A, '.bar .chip:nth-last-of-type(2)'); k.mark('light'); await sleep(1500); await k.tap(A, '.bar .chip:first-of-type'); k.mark('english'); await sleep(1600); await k.tap(A, '.bar .chip:nth-last-of-type(2)'); k.mark('dark'); }, 1500);
  });
  for (const d of all) await d.app.evaluate(({ app }) => app.exit(0)).catch(() => {});
  console.log(failures ? failures + ' FAILED' : 'ALL OK'); process.exit(failures ? 1 : 0);
})().catch(e => { console.log('ERR', e.stack); process.exit(1); });
