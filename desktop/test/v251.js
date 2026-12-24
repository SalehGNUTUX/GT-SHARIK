// 2.5.1: a small sound when a message of mine goes (a choice of sounds in the settings, or none), more sounds for the
// end of a call; "recording…" shown to the others while a voice message is recorded, and in a group who types and who
// records, several at once.
// node test/v251.js <desktop dir> <output dir>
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
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), SHARIK_PROFILE: name, SHARIK_DEBUG: '1', SHARIK_FAKE_MEDIA: '1', SHARIK_TEST_NET: '1' } });
  const page = await app.firstWindow(); await page.waitForLoadState('domcontentloaded');
  await page.setViewportSize({ width: 1280, height: 860 }).catch(() => {});
  page.on('pageerror', e => { console.log('pageerror', name, e.message); fails++; });
  await page.evaluate(() => { document.hasFocus = () => true; });
  return { app, page, home };
}
async function onboard(d, nm) {
  await d.page.waitForSelector('.onboard input[type=text]'); await d.page.fill('.onboard input[type=text]', nm);
  await d.page.click('.onboard .avgrid button:nth-child(3)'); await d.page.click('.onboard .btn.primary'); await d.page.waitForSelector('#list');
}
const waitFor = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn().catch(() => false)) return true; await sleep(250); } return false; };

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-v251-'));
  const A = await launch('a', path.join(base, 'a')), B = await launch('b', path.join(base, 'b'));
  const P = A.page, Q = B.page;
  try {
    await onboard(A, 'صوتA'); await onboard(B, 'صوتB');
    await P.click('.me .iconbtn.primary');
    const btn = P.locator('.dev', { hasText: 'صوتB' }).locator('button'); await btn.waitFor({ timeout: 20000 }); await btn.click();
    await Promise.all([P.waitForSelector('#paircode', { timeout: 20000 }), Q.waitForSelector('#paircode', { timeout: 20000 })]);
    await P.click('#pairok'); await Q.click('#pairok'); await P.waitForSelector('.composer');
    await Q.waitForSelector('#list .row'); await Q.click('#list .row'); await Q.waitForSelector('.composer');

    // ---------------------------------------------------------------- the sound of a message sent
    const at = () => P.evaluate(() => __sharik.sounds.sendToneAt());
    check('a sending sound chosen by default', await P.evaluate(() => __sharik.sounds.style('send')) === 'pop');
    const t0 = await at();
    await P.fill('.composer textarea', 'مرحبا'); await P.keyboard.press('Enter');
    check('sending a message plays its sound', await waitFor(async () => (await at()) > t0, 3000));
    check('the message arrives', await waitFor(() => Q.evaluate(() => [...document.querySelectorAll('#msgs .msg.in')].some(m => m.textContent.includes('مرحبا')))));
    // the settings: the sounds to choose from, each heard when chosen
    await P.click('#me > button:first-child'); await P.click('.tile[data-sec="sounds"]'); await P.waitForSelector('#tones-send');
    const n = await P.evaluate(() => ({ send: document.querySelectorAll('#tones-send input[type=radio]').length, end: document.querySelectorAll('#tones-end input[type=radio]').length, endHidden: document.querySelector('#tones-end').hidden, on: document.querySelector('#endtone').checked }));
    check('six sending choices (none and five sounds), six for the end of a call', n.send === 6 && n.end === 6, JSON.stringify(n));
    check('the end-of-call sounds shown while that sound is on', n.on ? !n.endHidden : n.endHidden, JSON.stringify(n));
    await P.screenshot({ path: path.join(OUT, 'v251-sounds.png') });
    const t1 = await at();
    await P.click('#tones-send input[value="bubble"]');
    check('choosing a sending sound keeps it and plays it', await P.evaluate(() => localStorage.getItem('sharik.sendtone')) === 'bubble' && await waitFor(async () => (await at()) > t1, 2000));
    if (!n.on) await P.click('#endtone');
    await P.click('#tones-end input[value="bell"]');
    check('an end-of-call sound kept', await P.evaluate(() => localStorage.getItem('sharik.endtone.style') === 'bell' && __sharik.sounds.style('end') === 'bell'));
    check('its notes are the bell\'s', await P.evaluate(() => JSON.stringify(__sharik.sounds.notesOf('end')) === JSON.stringify(__sharik.sounds.END_TONES.bell)));
    const e0 = await P.evaluate(() => __sharik.sounds.endToneAt());
    await P.click('#tones-end .tone:nth-child(3) .iconbtn');
    check('the preview button plays it', await waitFor(() => P.evaluate(e => __sharik.sounds.endToneAt() > e, e0), 2000));
    await P.evaluate(() => localStorage.setItem('sharik.sendtone', 'nonsense'));
    check('a stored value that is no sound: back to the default', await P.evaluate(() => __sharik.sounds.style('send')) === 'pop');
    await P.click('#tones-send input[value="none"]');
    await P.keyboard.press('Escape'); await P.evaluate(() => document.querySelector('#modals').replaceChildren());
    const t2 = await at();
    await P.fill('.composer textarea', 'بلا صوت'); await P.keyboard.press('Enter');
    await sleep(1200);
    check('"none": no sound when sending', (await at()) === t2);

    // ---------------------------------------------------------------- typing, then recording, seen on the other side
    const line = () => Q.evaluate(() => document.querySelector('#typing').textContent);
    await P.fill('.composer textarea', 'أكتب'); await P.type('.composer textarea', 'ب');
    check('B sees "typing…"', await waitFor(async () => /يكتب/.test(await line())));
    await P.fill('.composer textarea', ''); await P.evaluate(() => __sharik.ui.typing.clear());
    await sleep(5500);
    check('it goes after a while', !(await line()));
    await P.click('.composer .sendbtn');
    await P.waitForSelector('#recend', { timeout: 10000 });
    check('B sees "recording a voice message…"', await waitFor(async () => /يسجّل/.test(await line())), await line());
    check('…in the chat list too', await Q.evaluate(() => /يسجّل/.test(document.querySelector('#list .row .prev.typing') ? document.querySelector('#list .row .prev.typing').textContent : '')));
    await Q.screenshot({ path: path.join(OUT, 'v251-recording.png') });
    await sleep(6000);
    check('still shown while the recording goes on (told again)', /يسجّل/.test(await line()), await line());
    await P.click('#recend');
    check('the voice message comes and the line is cleared', await waitFor(async () => !(await line()) && await Q.evaluate(() => !!document.querySelector('#msgs .msg.in .voice, #msgs .msg.in audio, #msgs .msg.in [data-kind=voice]'))), await line());

    // ---------------------------------------------------------------- in a group: several at once
    const txt = await Q.evaluate(() => {
      const ui = __sharik.ui, core = __sharik.core, g = 'g:' + 'a'.repeat(24), ids = ['1', '2', '3', '4', '5'].map(c => c.repeat(32));
      const nm = { [ids[0]]: 'سالم', [ids[1]]: 'علي', [ids[2]]: 'سارة', [ids[3]]: 'منى', [ids[4]]: 'هدى' };
      const real = core.displayName.bind(core); core.displayName = id => nm[id] || real(id);
      const say = list => { ui.typing.set(g, new Map(list.map(([i, k]) => [ids[i], { k, until: Date.now() + 5000 }]))); return __sharik.typingText(g); };
      const out = {
        one: say([[0, 'type']]), two: say([[0, 'type'], [1, 'type']]), many: say([[0, 'type'], [1, 'type'], [2, 'type']]),
        rec1: say([[0, 'rec']]), rec2: say([[0, 'rec'], [1, 'rec']]),
        mixed: say([[0, 'type'], [1, 'type'], [2, 'rec']]), mixed2: say([[0, 'type'], [1, 'rec'], [2, 'rec'], [3, 'rec']]),
      };
      ui.typing.set(g, new Map([[ids[0], { k: 'type', until: Date.now() - 1 }]])); out.old = __sharik.typingText(g); out.gone = !ui.typing.has(g);
      core.displayName = real;
      return out;
    });
    check('one typing', txt.one === 'سالم يكتب…', txt.one);
    check('two typing', txt.two === 'سالم وعلي يكتبان…', txt.two);
    check('three typing', txt.many === 'سالم و2 آخرون يكتبون…', txt.many);
    check('one recording, two recording', txt.rec1 === 'سالم يسجّل صوتاً…' && txt.rec2 === 'سالم وعلي يسجّلان صوتاً…', txt.rec1 + ' | ' + txt.rec2);
    check('some typing and some recording, both told', txt.mixed === 'سالم وعلي يكتبان… · سارة يسجّل صوتاً…' && txt.mixed2 === 'سالم يكتب… · علي و2 آخرون يسجّلون صوتاً…', txt.mixed + ' | ' + txt.mixed2);
    check('an old mark is dropped', txt.old === '' && txt.gone);
    // a "typing" from someone not in the group: not shown (as before)
    const outsider = await Q.evaluate(async () => {
      const core = __sharik.core, conn = [...core.conns.values()][0];
      let seen = false; const f = () => { seen = true; }; core.on('typing', f);
      await core._onMessage(conn, { t: 'typing', g: 'g:' + 'b'.repeat(24), k: 'rec' });
      return seen;
    });
    check('"recording" for a group the sender is not in: ignored', !outsider);
  } catch (e) { console.log('ERROR', e); fails++; }
  finally { for (const d of [A, B]) await d.app.close().catch(() => {}); fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); }
  console.log(fails ? `${fails} FAILED` : 'all passed');
  process.exit(fails ? 1 : 0);
})();
