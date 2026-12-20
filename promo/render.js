// node promo/render.js sheet <out>            one small picture every 1.2 s, side by side
// node promo/render.js <part> <parts> <out>   that part of the clip, without sound
const { chromium } = require('playwright-core'), fs = require('fs'), path = require('path'), { spawn, execFileSync } = require('child_process');
(async () => {
  const [a, b, c] = process.argv.slice(2), tl = JSON.parse(fs.readFileSync(path.join(__dirname, 'timeline.json'))), dir = path.join(__dirname, '..', 'clips'), meta = {};
  for (const n of fs.readdirSync(dir)) { const f = path.join(dir, n, 'meta.json'); if (fs.existsSync(f)) meta[n] = JSON.parse(fs.readFileSync(f)); }
  const br = await chromium.launch({ channel: 'chrome', args: ['--font-render-hinting=none', '--force-color-profile=srgb'] }), page = await br.newPage({ viewport: { width: 1920, height: 1080 } }); let bad = null; page.on('pageerror', e => { bad = e; });
  await page.goto('file://' + path.join(__dirname, 'scene.html') + (process.env.PROMO_LANG === 'en' ? '#en' : '')); const total = await page.evaluate(([m, t]) => setup(m, t), [meta, tl]), shot = async t => { await page.evaluate(t => seek(t), t); if (bad) throw bad; return page.screenshot({ type: 'jpeg', quality: 96 }); };
  if (a === 'sheet') {
    fs.mkdirSync(b, { recursive: true }); let n = 0; for (let t = .6; t < total; t += 1.2) fs.writeFileSync(path.join(b, String(n++).padStart(3, '0') + '.jpg'), await shot(t));
    for (let k = 0; k * 20 < n; k++) execFileSync('ffmpeg', ['-v', 'error', '-y', '-start_number', String(k * 20), '-i', path.join(b, '%03d.jpg'), '-frames:v', '1', '-vf', 'scale=640:-1,tile=4x5:padding=6', path.join(b, `sheet-${k}.jpg`)]);
  } else {
    const all = Math.round(total * tl.fps), from = Math.floor(all * a / b), to = Math.floor(all * (+a + 1) / b), ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(tl.fps), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '10', '-pix_fmt', 'yuv420p', '-vf', 'scale=out_color_matrix=bt709:out_range=tv', '-r', String(tl.fps), c], { stdio: ['pipe', 'inherit', 'inherit'] });
    const done = new Promise((r, j) => ff.on('close', x => x ? j(new Error('ffmpeg ' + x)) : r())), t0 = Date.now();
    for (let i = from; i < to; i++) { const p = await shot(i / tl.fps); if (!ff.stdin.write(p)) await new Promise(r => ff.stdin.once('drain', r)); if (i % 100 === 0) console.log(i - from, '/', to - from, Math.round((Date.now() - t0) / 1000) + ' s'); }
    ff.stdin.end(); await done;
  }
  await br.close(); console.log('done', total);
})().catch(e => { console.error(e); process.exit(1); });
