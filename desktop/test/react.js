// 1.10: reactions to a message (menu, long press, any emoji, taken back, away and back, forged ones, groups) and wallpapers.
// node test/react.js <desktop dir> <output dir>
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const DESK = process.argv[2], OUT = process.argv[3];
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
let fails = 0;
const check = (what, ok, extra = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + what + (extra && !ok ? ' — ' + extra : '')); if (!ok) fails++; };

async function launch(name, home) {
  fs.mkdirSync(home, { recursive: true });
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DOWNLOAD_DIR: path.join(home, 'Downloads'), SHARIK_PROFILE: name, SHARIK_DEBUG: '1', SHARIK_TEST_NET: '1' } });
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  // the browser's own boxes must never appear
  page.on('dialog', d => { check('no browser pop-up (' + d.message() + ')', false); d.dismiss(); });
  page.on('pageerror', e => { console.log('pageerror', name, e.message); fails++; });
  return { app, page, name, home };
}
async function onboard(d, nm) {
  await d.page.waitForSelector('.onboard input[type=text]');
  await d.page.fill('.onboard input[type=text]', nm);
  await d.page.click('.onboard .avgrid button:nth-child(3)');
  await d.page.click('.onboard .btn.primary');
  await d.page.waitForSelector('#list');
}
// a 320×240 picture, big enough to tap beside its time label
const PNG = (() => {
  const zlib = require('zlib'), W = 320, H = 240, raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = y * (W * 3 + 1) + 1 + x * 3; raw[o] = x % 256; raw[o + 1] = y; raw[o + 2] = 160; }
  const crc = b => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } c = 0xffffffff; for (const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
})();

const sleep = ms => new Promise(r => setTimeout(r, ms));
const waitFor = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn().catch(() => false)) return true; await sleep(150); } return false; };

(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-react-'));
  const A = await launch('a', path.join(base, 'a')); let B = await launch('b', path.join(base, 'b'));
  const ev = (d, f, a) => d.page.evaluate(f, a);
  const chips = (d, text) => ev(d, x => { const m = [...document.querySelectorAll('.msg')].find(e => e.textContent.includes(x)); const c = m && m.querySelector('.rxs'); return c ? c.textContent : ''; }, text);
  const send = async (d, text) => { await d.page.fill('.composer textarea', text); await d.page.keyboard.press('Enter'); };
  try {
    await onboard(A, 'TestA-rx'); await onboard(B, 'TestB-rx');
    await A.page.click('.me .iconbtn.primary');
    const btn = A.page.locator('.dev', { hasText: 'TestB-rx' }).locator('button'); await btn.waitFor({ timeout: 20000 }); await btn.click();
    await Promise.all([A, B].map(d => d.page.waitForSelector('#paircode', { timeout: 20000 })));
    await A.page.click('#pairok'); await B.page.click('#pairok');
    await A.page.waitForSelector('.head'); await B.page.waitForSelector('.head');
    const aId = await ev(A, () => window.__sharik.core.myId), bId = await ev(B, () => window.__sharik.core.myId);
    await send(B, 'hello from B'); await send(B, 'two lines here'); await send(A, 'mine A');
    await A.page.waitForSelector('.msg.in >> text=two lines here'); await B.page.waitForSelector('.msg.in >> text=mine A');

    console.log('\n1. from the menu (computer)');
    await A.page.click('.msg.in >> text=hello from B', { button: 'right' });
    check('the menu starts with the emojis', (await A.page.$$('#menu .rxrow [data-rx]')).length === 6 && !!(await A.page.$('#menu #rxmore')));
    await A.page.screenshot({ path: path.join(OUT, 'rx-menu.png') });
    await A.page.click('#menu [data-rx="👍"]');
    check('mine shows under the message', await waitFor(async () => (await chips(A, 'hello from B')) === '👍') && !(await A.page.$('#menu')));
    check('the other side sees it', await waitFor(async () => (await chips(B, 'hello from B')) === '👍'));
    check('confirmed: nothing left to send', await waitFor(() => ev(A, () => Object.keys(window.__sharik.core.rxOut).length === 0)));
    await A.page.click('.msg.in >> text=hello from B', { button: 'right' });
    check('the one chosen is marked', await A.page.$eval('#menu [data-rx="👍"]', e => e.classList.contains('on')));
    await A.page.click('#menu [data-rx="❤️"]');
    check('another takes its place', await waitFor(async () => (await chips(B, 'hello from B')) === '❤️'));
    await A.page.click('.msg.in >> text=hello from B', { button: 'right' }); await A.page.click('#rxmore');
    await A.page.waitForSelector('.rxsheet #emopanel'); await A.page.click('.rxsheet [data-cat="food"]'); await A.page.click('.rxsheet .emo[title="🍉"]');
    check('any emoji from the panel', await waitFor(async () => (await chips(B, 'hello from B')) === '🍉'));
    await B.page.click('.msg.out >> text=hello from B', { button: 'right' }); await B.page.click('#menu [data-rx="😂"]');
    check('two people, two reactions', await waitFor(async () => /🍉/.test(await chips(A, 'hello from B')) && /😂/.test(await chips(A, 'hello from B')) && /2/.test(await chips(A, 'hello from B'))));
    await A.page.click('.msg.in:has-text("hello from B") .rxs'); await A.page.waitForSelector('#rxwho');
    check('a tap says who', (await A.page.textContent('#rxwho')).includes('TestB-rx') && !!(await A.page.$('#rxmine')));
    await A.page.screenshot({ path: path.join(OUT, 'rx-who.png') });
    await A.page.click('#rxmine');
    check('mine is taken back on both sides', await waitFor(async () => (await chips(A, 'hello from B')) === '😂' && (await chips(B, 'hello from B')) === '😂'));

    console.log('\n2. what must not pass');
    const mids = await ev(A, () => window.__sharik.S.messages.all().then(l => Object.fromEntries(l.filter(m => m.text).map(m => [m.text, m.id]))));
    const forge = async o => { await ev(B, ({ o, aId }) => { const c = window.__sharik.core; c._send(c._conn(aId), { t: 'react', at: Date.now() + 5, ...o }); }, { o, aId }); await sleep(500); return ev(A, id => window.__sharik.S.messages.get(id).then(m => JSON.stringify(m && m.rx || {})), mids['mine A']); };
    const was = await forge({ id: mids['mine A'], e: 'not an emoji' });
    check('text is no reaction', was === '{}', was);
    check('nor markup, nor two emojis, nor an emoji with letters or marks piled on it', (await forge({ id: mids['mine A'], e: '<img src=x>' })) === '{}' && (await forge({ id: mids['mine A'], e: '👍👍' })) === '{}' && (await forge({ id: mids['mine A'], e: '👍a' })) === '{}' && (await forge({ id: mids['mine A'], e: '👍́́́' })) === '{}' && (await forge({ id: mids['mine A'], e: '7' })) === '{}');
    check('nor for a group the message is not in', (await forge({ id: mids['mine A'], e: '👍', g: 'g:' + 'a'.repeat(24) })) === '{}');
    check('nor with a time that is no time', (await forge({ id: mids['mine A'], e: '👍', at: 'x' })) === '{}');
    check('a real one does', (await forge({ id: mids['mine A'], e: '👍🏽' })).includes(bId));
    const merged = await ev(A, async () => { const { cleanRx } = await import('./js/core.js'); return JSON.stringify(cleanRx({ ['a'.repeat(32)]: { e: '<b>', at: 1 }, __proto__x: { e: '👍', at: 1 }, ['b'.repeat(32)]: { e: '👍', at: 5 } })); });
    check('a linked device\'s list is checked the same way', merged === JSON.stringify({ ['b'.repeat(32)]: { e: '👍', at: 5 } }), merged);
    // at the same moment: a receipt and reactions do not wipe one another
    const both = await ev(A, async ({ id, bId }) => { const c = window.__sharik.core; await Promise.all([c._onAck(bId, id, 'read'), c.react(id, '😮'), c._onAck(bId, id, 'read'), c._touch(id, x => { x.probe = 1; })]); const m = await window.__sharik.S.messages.get(id); return m.state === 'read' && Object.keys(m.rx).length === 2 && m.probe === 1; }, { id: mids['mine A'], bId });
    check('changes at the same moment are all kept', both);

    console.log('\n3. away and back');
    await B.app.close(); await waitFor(() => ev(A, id => !window.__sharik.core.isOnline(id), bId));
    await A.page.click('.msg.in >> text=two lines here', { button: 'right' }); await A.page.click('#menu [data-rx="🙏"]');
    check('kept to be sent', await waitFor(() => ev(A, () => Object.keys(window.__sharik.core.rxOut).length >= 1)));
    await A.page.reload(); await A.page.waitForSelector('#list'); check('also after a restart', await waitFor(() => ev(A, () => Object.keys(window.__sharik.core.rxOut).length >= 1)));
    B = await launch('b', path.join(base, 'b')); await B.page.waitForSelector('#list .row'); await B.page.click('#list .row');
    check('it arrives when the other is back', await waitFor(async () => (await chips(B, 'two lines here')) === '🙏', 40000));
    check('and is not sent again', await waitFor(() => ev(A, () => Object.keys(window.__sharik.core.rxOut).length === 0)));
    await A.page.click('#list .row'); await A.page.waitForSelector('.msg');

    console.log('\n4. on a phone');
    const cdp = await B.page.context().newCDPSession(B.page);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true }); await sleep(400);
    const shot = async f => fs.writeFileSync(path.join(OUT, f), Buffer.from((await cdp.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const hold = async sel => { const b = await (await B.page.$(sel)).boundingBox(); const x = b.x + b.width / 2, y = b.y + b.height / 2; await touch('touchStart', x, y); await sleep(800); await touch('touchEnd'); await sleep(300); };
    const tap = async sel => { const b = await (await B.page.$(sel)).boundingBox(); await touch('touchStart', b.x + b.width / 2, b.y + b.height / 2); await touch('touchEnd'); await sleep(350); };
    const bar = () => ev(B, () => [...document.querySelectorAll('.head.selbar .hacts .iconbtn')].map(b => b.id).join());
    const size = async (w, h) => { await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true }); await sleep(400); };
    // a chat longer than the screen, at its end: the selection bar changes the height, and the list scrolls by itself
    await ev(A, async id => { for (let i = 10; i < 24; i++) await window.__sharik.core.sendText(id, 'line ' + i); }, bId);
    await B.page.waitForSelector('.msg.in >> text=line 23'); await sleep(500);
    const seen = () => ev(B, () => {
      const m = document.querySelector('#menu'); if (!m) return null;
      const r = m.getBoundingClientRect(), b = document.querySelector('.msg.sel .bubble').getBoundingClientRect();
      return { in: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, apart: r.bottom <= b.top + 1 || r.top >= b.bottom - 1, emojis: m.querySelectorAll('.rxbtn').length, items: m.querySelectorAll(':scope > button').length };
    });
    for (const t of ['line 23', 'line 20', 'line 17']) {
      await hold(`.msg.in:has-text("${t}") .bubble`); await sleep(400);
      const f = await seen();
      check(`a long press on "${t}" shows emojis and options at once, beside it, all on screen`, !!f && f.in && f.apart && f.emojis === 7 && f.items >= 4, JSON.stringify(f));
      if (t === 'line 20') await shot('rx-phone.png');
      await ev(B, () => window.__sharikBack());
      check('Back closes the menu first, the message still chosen', !(await B.page.$('#menu')) && (await B.page.$$('.msg.sel')).length === 1);
      await ev(B, () => window.__sharikBack());
      check('then lets it go', !(await B.page.$('.head.selbar')));
    }
    await hold('.msg.in:has-text("line 23") .bubble');
    const one = await bar();
    const free = await ev(B, () => {                       // another message that the menu does not cover
      const r = document.querySelector('#menu').getBoundingClientRect(), top = document.querySelector('#msgs').getBoundingClientRect().top;
      const x = [...document.querySelectorAll('.msgs .msg.in:not(.sel)')].find(e => { const q = e.querySelector('.bubble').getBoundingClientRect(); return q.top > top + 4 && q.bottom < r.top; });
      return x ? x.id : '';
    });
    check('other messages can be reached beside the menu', !!free);
    await tap('#' + free + ' .bubble');
    check('a second one: no emojis, no menu', !(await B.page.$('#menu')) && !(await B.page.$('.rxrow')) && (await B.page.$$('.msg.sel')).length === 2);
    const two = await bar();
    check('only forward, share and delete are left', two === 'selfwd,selshare,seldel' && one.split(',').length === 6, one + ' -> ' + two);
    await shot('rx-phone-two.png');
    await tap('#' + free + ' .bubble');
    check('back to one: its options again', (await bar()) === one);
    await tap('#selclose');
    await hold('.msg.in:has-text("line 22") .bubble');
    await ev(B, () => { document.querySelector('#msgs').dispatchEvent(new Event('scroll')); });
    check('the list moving by itself does not take it away', !!(await B.page.$('#menu')));
    await tap('#menu [data-rx="😢"]');
    check('a tap reacts and ends the selection', !(await B.page.$('.head.selbar')) && !(await B.page.$('#menu')) && await waitFor(async () => /😢/.test(await chips(A, 'line 22'))));
    await hold('.msg.in:has-text("line 22") .bubble');
    await tap('#menu > button:first-of-type');
    check('an option works at once and ends the selection', await B.page.isVisible('#replybar') && !(await B.page.$('.head.selbar')));
    await ev(B, () => document.querySelector('#replyclose').click());
    for (const [w, h] of [[320, 480], [740, 340], [360, 420]]) {
      await size(w, h);
      await ev(B, () => { const l = document.querySelector('#msgs'); l.scrollTop = l.scrollHeight; }); await sleep(200);
      await hold('.msg.in:has-text("line 23") .bubble');
      const q = await seen(); await shot(`rx-${w}.png`);
      if (!q) console.log(JSON.stringify(await ev(B, () => ({ sel: document.querySelectorAll('.msg.sel').length, msgs: document.querySelector('#msgs').getBoundingClientRect().toJSON(), top: document.querySelector('#app').className }))));
      check(`whole on a ${w}x${h} screen, and lifting the finger chooses nothing`, !!q && q.in && !(await B.page.$('.dialog')), JSON.stringify(q));
      await ev(B, () => { window.__sharikBack(); window.__sharikBack(); });
    }
    await size(360, 780);
    await shot('rx-phone-chat.png');

    console.log('\n5. in a group');
    await A.page.click('#newgroupbtn'); await A.page.click('#menu button:first-child'); await A.page.waitForSelector('.dialog input[type=text]'); await A.page.fill('.dialog input[type=text]', 'Family'); await A.page.check('.dialog .pick input'); await A.page.click('.dialog footer .btn.primary');
    const back = await B.page.isVisible('.backbtn'), bChat = await ev(B, () => window.__sharik.ui.chat); if (back) await B.page.click('.backbtn'); await B.page.waitForSelector('#invbanner', { timeout: 20000 }); await B.page.click('#invbanner'); await B.page.click('[data-accept]'); await waitFor(() => ev(B, () => !window.__sharik.ui.dialog), 20000); if (back && bChat) await B.page.click(`#list .row[data-chat="${bChat}"]`); await waitFor(() => ev(A, () => [...window.__sharik.core.groups.values()].some(g => g.members.length === 2)), 20000);
    await waitFor(() => ev(A, () => document.querySelector('.head .mid, .head .hwho')?.textContent.includes('Family'))); await send(A, 'to the group');
    const gid = await ev(A, () => [...window.__sharik.core.groups.keys()][0]);
    check('the group is there', await waitFor(() => ev(B, g => window.__sharik.S.messages.chat(g, 9).then(l => l.some(m => m.text === 'to the group')), gid)));
    const gm = await ev(A, g => window.__sharik.S.messages.chat(g, 9).then(l => l.find(m => m.text === 'to the group').id), gid);
    const rxOf = () => ev(A, id => window.__sharik.S.messages.get(id).then(m => Object.values(m.rx || {}).map(r => r.e).join()), gm);
    await ev(B, id => window.__sharik.core.react(id, '❤️'), gm);
    check('a member\'s reaction arrives', await waitFor(async () => (await rxOf()) === '❤️'));
    await ev(A, ({ gid, bId }) => window.__sharik.core.updateGroup(gid, { limit: { [bId]: 'mute' } }), { gid, bId }); await sleep(800);
    await ev(B, ({ gm, gid, aId }) => { const c = window.__sharik.core; c._send(c._conn(aId), { t: 'react', id: gm, g: gid, e: '😂', at: Date.now() + 9 }); }, { gm, gid, aId }); await sleep(600);
    check('a silenced member\'s does not', (await rxOf()) === '❤️', await rxOf());

    console.log('\n6. wallpapers');
    const wall = (d = A) => ev(d, () => { const w = document.querySelector('#main > .wallp'); return w ? [w.dataset.c || '', w.dataset.p || '', w.style.backgroundImage ? 'photo' : ''].join('/') : null; });
    await A.page.click('button.chip:last-of-type'); await A.page.click('.tile[data-sec="appearance"]'); await A.page.waitForSelector('#wallsec .wallgrid');
    check('ready ones in Appearance', (await A.page.$$('#wallsec .wallth')).length >= 10);
    await A.page.screenshot({ path: path.join(OUT, 'wall-settings.png') });
    const names = await A.page.$$eval('#wallsec .wallth', l => l.map(e => e.dataset.wall).slice(1));
    await A.page.click(`#wallsec [data-wall="${names[1]}"]`); const first = await waitFor(async () => (await wall()) !== '//') && await wall();
    check('a choice shows in the open chat at once', !!first, String(first));
    await ev(A, () => { window.__sharikBack(); window.__sharikBack(); });
    const open = async nm => { await A.page.locator('#list .row', { hasText: nm }).first().click(); await A.page.waitForSelector('#main .wallp'); await sleep(200); };
    await open('TestB-rx'); check('and in another chat', (await wall()) === first);
    await A.page.click('.head .mid'); await A.page.click('#wallbtn'); await A.page.waitForSelector('.wallgrid'); await A.page.click(`[data-wall="${names[3]}"]`);
    check('one chat on its own', await waitFor(async () => (await wall()) !== first));
    await A.page.setInputFiles('#wallfile', { name: 'p.png', mimeType: 'image/png', buffer: PNG });
    check('a photo from the device', await waitFor(async () => (await wall()) === 'img//photo')); await A.page.waitForSelector('#walldim');
    await ev(A, () => { const r = document.querySelector('#walldim'); r.value = 60; r.dispatchEvent(new Event('input')); r.dispatchEvent(new Event('change')); }); await sleep(300);
    check('darkened as chosen', (await ev(A, () => document.querySelector('#main > .wallp').style.getPropertyValue('--dim'))) === '0.6');
    await ev(A, () => { const r = document.querySelector('#wallblur'); r.value = 50; r.dispatchEvent(new Event('input')); r.dispatchEvent(new Event('change')); }); await sleep(300);
    const tone = () => ev(A, () => { const w = document.querySelector('#main > .wallp'), m = document.querySelector('#main').getBoundingClientRect(), r = w.getBoundingClientRect(); return { f: getComputedStyle(w).filter, dim: getComputedStyle(w.querySelector('i')).opacity, covers: r.left < m.left && r.right > m.right && r.bottom > m.bottom }; });
    const tn = await tone(); check('blurred as chosen, to the very edges', tn.f === 'blur(12px)' && tn.covers && tn.dim === '0.6', JSON.stringify(tn)); await A.page.screenshot({ path: path.join(OUT, 'wall-blur.png') });
    const bad = await (async () => { await A.page.setInputFiles('#wallfile', { name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') }); return waitFor(async () => !!(await A.page.$('.toast')), 4000); })();
    check('a file that is no picture is refused, the photo stays', bad && (await wall()) === 'img//photo');
    await ev(A, () => { window.__sharikBack(); }); check('Back returns to the contact', await A.page.isVisible('#wallbtn')); await ev(A, () => window.__sharikBack());
    await open('Family'); check('the others keep the common one', (await wall()) === first);
    await A.page.reload(); await A.page.waitForSelector('#list .row'); await open('TestB-rx');
    check('all kept after a restart', await waitFor(async () => (await wall()) === 'img//photo') && (await tone()).f === 'blur(12px)');
    await A.page.click('.head .mid'); await A.page.click('#wallbtn'); await A.page.click('[data-wall="none"]'); await A.page.click('#cfmno'); check('deleting the photo is asked first', (await wall()) === 'img//photo'); await A.page.click('[data-wall="none"]'); await A.page.click('#cfmok');
    check('back to the common one, the photo erased', await waitFor(async () => (await wall()) === first) && await ev(A, () => new Promise(r => { const q = indexedDB.open('sharik'); q.onsuccess = () => { const k = q.result.transaction('blobs').objectStore('blobs').getAllKeys(); k.onsuccess = () => { q.result.close(); r(!k.result.some(x => String(x).startsWith('wall:'))); }; }; })));
    await A.page.click('[data-wall="deep"]'); await sleep(200); await ev(A, () => { for (const [q, v] of [['#walldim', 30], ['#wallblur', 25]]) { const r = document.querySelector(q); r.value = v; r.dispatchEvent(new Event('input')); r.dispatchEvent(new Event('change')); } }); await sleep(400);
    const t2 = await tone(); check('a ready one is darkened and blurred too', t2.f === 'blur(6px)' && t2.dim === '0.3', JSON.stringify(t2)); await A.page.screenshot({ path: path.join(OUT, 'wall-tone.png') });
    await A.page.click('[data-wall="none"]'); await waitFor(async () => (await wall()) === first);
    check('nothing about it was sent to the other side', (await wall(B)) === '//');
    await ev(A, () => window.__sharikBack()); await ev(A, () => window.__sharikBack());

    if (process.env.WALL_SHOTS) {      // every ready one under a real chat, in both looks
      const ph = await A.page.context().newCDPSession(A.page); await ph.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 640, deviceScaleFactor: 1.5, mobile: true }); await open('TestB-rx').catch(() => {});
      for (const t of ['dark', 'light']) for (const n of names) {
        await ev(A, async ({ n, t }) => { const { Walls } = await import('./js/walls.js'); document.documentElement.dataset.theme = t; document.querySelector('#main > .wallp').replaceWith(new Walls().node({ w: n })); }, { n, t }); await sleep(120);
        fs.writeFileSync(path.join(OUT, `wall-${t}-${n}.png`), Buffer.from((await ph.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
      }
    }
  } catch (e) { console.log('ERROR', e); fails++; }
  finally { await A.app.close().catch(() => {}); await B.app.close().catch(() => {}); fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); }
  console.log(fails ? `${fails} FAILED` : 'ALL OK');
  process.exit(fails ? 1 : 0);
})();
