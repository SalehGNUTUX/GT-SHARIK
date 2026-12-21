// The guide: right after the first profile, one step at a time (the way to connect, the permissions, adding, the lock),
// once only; then from the settings whenever wanted. node test/tour.js <desktop dir> <output dir>
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const DESK = process.argv[2], OUT = process.argv[3], PIC = process.argv[4] || path.join(OUT, '..', 'big.png');
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
let fails = 0;
const check = (what, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + what + (ok || !more ? '' : ' — ' + more)); if (!ok) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const waitFor = async (f, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await f()) return true; } catch (e) {} await sleep(200); } return false; };
async function launch(name, home) {
  fs.mkdirSync(home, { recursive: true });
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), SHARIK_PROFILE: name, SHARIK_DEBUG: '1', SHARIK_TEST_NET: '1', SHARIK_TOUR: '1', SHARIK_FAKE_MEDIA: '1',
      // TOUR_GLOBAL=1: the global edition (the internet by key, through a local stand-in as in iroh.js)
      ...(process.env.TOUR_GLOBAL ? { SHARIK_EDITION: 'global', SHARIK_IROH_TEST: (fs.mkdirSync(path.join(home, 'book'), { recursive: true }), path.join(home, 'book')) } : {}) } });
  const page = await app.firstWindow(); await page.waitForLoadState('domcontentloaded');
  await page.setViewportSize({ width: 1280, height: 800 }).catch(() => {});
  return { app, page };
}
async function onboard(d, nm) {
  await d.page.waitForSelector('.onboard input[type=text]'); await d.page.fill('.onboard input[type=text]', nm);
  await d.page.click('.onboard .avgrid button:nth-child(3)'); await d.page.click('.onboard .btn.primary'); await d.page.waitForSelector('#list');
}
(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-tour-'));
  const A = await launch('a', path.join(base, 'a'));
  const P = A.page;
  const step = () => P.getAttribute('.tour', 'data-step').catch(() => null);
  const next = async () => { await P.click('#tournext2'); await sleep(250); };
  try {
    await P.waitForSelector('.onboard input[type=text]'); await P.fill('.onboard input[type=text]', 'جديد');
    await P.click('.onboard .avgrid button:nth-child(3)'); await P.click('.onboard .btn.primary');
    await P.waitForSelector('.tour', { timeout: 10000 });
    check('a first profile: the guide comes up by itself, at its first step', await step() === 'hello' && (await P.$$('.tourdots i')).length === 6 && !(await P.$('#tourprev')));
    await P.screenshot({ path: path.join(OUT, 'tour-1.png') });
    await next();
    const global = await P.evaluate(() => window.__sharik.core.info.edition === 'global');
    check('the way to connect: ' + (global ? 'home or internet, to pick' : 'the home network explained'), await step() === 'net' && (global ? !!(await P.$('#tourlocal')) && !!(await P.$('#tournetall')) : /الشبكة/.test(await P.textContent('.tour'))));
    if (global) {
      await P.click('#tournetall');
      check('internet chosen: on, with the next steps and the key', await waitFor(async () => !!(await P.$('#tournext')) && await P.evaluate(() => !!window.__sharik.core.iroh), 20000));
      await P.click('#tourlocal'); check('back to the home network: off again', await waitFor(() => P.evaluate(() => !window.__sharik.core.iroh)));
    }
    await P.screenshot({ path: path.join(OUT, 'tour-2.png') });
    await next();
    check('the permissions: microphone and camera, each asked on its own', await step() === 'perms' && !!(await P.$('#tourmedia [data-perm=mic]')) && !!(await P.$('#tourmedia [data-perm=cam]')));
    await P.click('#tourmedia [data-perm=mic]');
    check('the microphone asked: allowed', await waitFor(async () => (await P.textContent('#tourmedia .perm:first-child .okl').catch(() => '')) === 'مسموح'));
    check('the rest of the permissions of this device are listed too (no stray text)', !/\[object /.test(await P.textContent('.tour')) && !!(await P.$('.tour .bglist:not(#tourmedia)')));
    await P.screenshot({ path: path.join(OUT, 'tour-3.png') });
    await P.click('#tourprev'); check('back goes one step back', await step() === 'net'); await next();
    await next(); check('adding a contact, with a button to do it now', await step() === 'add' && !!(await P.$('#touradd')));
    check('three ways, each with its heading: near, far, this account on another device', !!(await P.$('#tourwaylocal h3')) && !!(await P.$('#tourwayfar h3')) && !!(await P.$('#tourwaylink h3')) && !!(await P.$('#tourlink')));
    await P.screenshot({ path: require('path').join(process.argv[3], 'tour-ways.png') }).catch(() => {});
    await next(); check('the lock', await step() === 'lock' && !!(await P.$('#tourlock')));
    await next(); check('the last step says where to find the guide again', await step() === 'more' && /الإعدادات/.test(await P.textContent('.tour')));
    await P.click('#tournext2'); await sleep(300);
    check('done: closed, and kept as done', !(await P.$('.tour')) && await P.evaluate(() => localStorage.getItem('sharik.tour')) === 'done');
    await P.reload(); await P.waitForSelector('#list'); await sleep(800);
    check('not again at the next start', !(await P.$('.tour')));
    await P.click('#me button:first-child'); await P.waitForSelector('.tile[data-sec=guide]'); await P.click('.tile[data-sec=guide]');
    check('from the settings: the guide again, from the start', await waitFor(async () => await step() === 'hello'));
    await P.click('#dlgback'); check('opened from the settings: back returns to them', await waitFor(async () => !!(await P.$('.tiles'))) && !(await P.$('.tour')));
    await P.click('.tile[data-sec=guide]'); await P.waitForSelector('.tour');
    await P.click('#tourskip'); check('skip closes it', !(await P.$('.tour')));
  } catch (e) { console.log('ERR', e.stack); fails++; }
  finally { await A.app.evaluate(({ app }) => app.exit(0)).catch(() => {}); await sleep(300); try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }); } catch (e) {} }
  console.log(fails ? `\n${fails} FAILED` : '\nALL OK'); process.exit(fails ? 1 : 0);
})();
