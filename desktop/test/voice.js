// The microphone and the voice's clean-up: a real microphone is chosen, the computer's own sound ("Monitor of …") never
// is, a computer with nothing else is told so plainly, and the strong clean-up gives a working track.
// node test/voice.js <desktop dir> <output dir>
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const DESK = process.argv[2], OUT = process.argv[3];
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
let fails = 0;
const check = (what, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + what + (ok || !more ? '' : ' — ' + more)); if (!ok) fails++; };

(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-voice-')), home = path.join(base, 'a'); fs.mkdirSync(home);
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), SHARIK_PROFILE: 'a', SHARIK_DEBUG: '1', SHARIK_TEST_NET: '1', SHARIK_FAKE_MEDIA: '1' } });
  const page = await app.firstWindow();
  const ev = (f, a) => page.evaluate(f, a);
  try {
    await page.waitForSelector('.onboard input[type=text]'); await page.fill('.onboard input[type=text]', 'Mic-T'); await page.click('.onboard .avgrid button:nth-child(3)'); await page.click('.onboard .btn.primary'); await page.waitForSelector('#list');
    // the devices as a Linux computer gives them; the real enumerateDevices is kept for the fake microphone itself
    const fake = list => ev(l => {
      const md = navigator.mediaDevices; md.__real = md.__real || md.enumerateDevices.bind(md);
      md.enumerateDevices = async () => l.map(d => ({ kind: 'audioinput', groupId: d.g, deviceId: d.id, label: d.label }));
      window.__asked = []; md.__gum = md.__gum || md.getUserMedia.bind(md);
      md.getUserMedia = async c => { window.__asked.push(JSON.parse(JSON.stringify(c))); return md.__gum({ audio: true }); };
    }, list);
    const ask = () => ev(async () => { const v = await import('./js/voice.js'); try { const s = await v.micStream(); const tr = s.getAudioTracks()[0]; const r = { ok: tr.readyState, id: (window.__asked.at(-1).audio.deviceId || {}).exact || '', ns: window.__asked.at(-1).audio.noiseSuppression, ec: window.__asked.at(-1).audio.echoCancellation }; tr.stop(); return r; } catch (e) { return { err: e.name }; } });
    const MON = { id: 'm1', g: 'g1', label: 'Monitor of Built-in Audio Analog Stereo' };
    await fake([{ id: 'default', g: 'g1', label: 'Default' }, MON]);
    check('voice isolation is on from the start', await ev(async () => (await import('./js/voice.js')).voiceClean()) === 'strong');
    check('only the computer\'s own sound: not used, said plainly', (await ask()).err === 'NoRealMic');
    await fake([{ id: 'default', g: 'g1', label: 'Default' }, MON, { id: 'r1', g: 'g2', label: 'Built-in Audio Analog Stereo' }]);
    let r = await ask(); check('a default that is the computer\'s own sound: the real microphone instead', r.id === 'r1' && r.ok === 'live', JSON.stringify(r));
    await fake([{ id: 'default', g: 'g2', label: 'Default' }, MON, { id: 'r1', g: 'g2', label: 'Built-in Audio Analog Stereo' }, { id: 'r2', g: 'g3', label: 'USB headset' }]);
    // 2.5.2: where RNNoise cleans the voice, the browser's own noise suppression is left off (one cleaning, not two)
    const rn = await ev(async () => !!(await (await import('./js/voice.js')).rnnoiseModule()));
    r = await ask(); check('a real default stays the default', r.id === '' && r.ns === !rn, JSON.stringify(r));
    await ev(() => localStorage.setItem('sharik.dev.mic', 'r2')); r = await ask(); check('the one chosen is used', r.id === 'r2', JSON.stringify(r));
    await ev(() => localStorage.setItem('sharik.dev.mic', 'gone')); r = await ask(); check('a chosen one now unplugged: back to the default', r.id === '', JSON.stringify(r));
    await ev(() => localStorage.setItem('sharik.dev.voiceClean', 'off')); r = await ask(); check('no clean-up: the browser\'s own off too, but never the echo canceller', r.ns === false && r.ec === true, JSON.stringify(r));
    await ev(() => localStorage.setItem('sharik.dev.voiceClean', 'strong')); r = await ask(); check('the strong clean-up gives a live track (the browser does not clean it again under RNNoise)', r.ok === 'live' && r.ns === !rn, JSON.stringify(r));
    check('it is kept on this device only, not sent to linked ones', await ev(async () => { const s = await (await fetch('js/link.js')).text(); const m = s.match(/const SETTINGS = (\/.*\/);/); return !!m && !new RegExp(m[1].slice(1, -1)).test('sharik.dev.mic') && !new RegExp(m[1].slice(1, -1)).test('sharik.dev.voiceClean'); }));
    // voice messages (2.1.2): a choice of their own, on from the start; what is recorded is measured
    const asked = on => ev(async on => { const v = await import('./js/voice.js'); if (on !== null) v.setMsgClean(on); const m = await v.messageMic(); m.stream.getTracks().forEach(t => t.stop()); const a = window.__asked.at(-1).audio; return { on: v.msgClean(), ns: a.noiseSuppression, ec: a.echoCancellation, gc: a.autoGainControl, tail: m.tail }; }, on);
    await ev(() => localStorage.setItem('sharik.dev.voiceClean', 'off'));
    let q = await asked(null); check('voice messages are cleaned from the start, whatever was chosen for calls', q.on && q.ns === !rn && q.tail > 0, JSON.stringify(q));
    // 2.5.6: under RNNoise, out of a call, the microphone as it is (the phone\'s call path pumped and cut the voice)
    check('…by RNNoise alone: no echo canceller and no automatic gain out of a call', rn ? !q.ec && !q.gc : q.ec && q.gc, JSON.stringify(q));
    q = await asked(false); check('turned off: recorded as it sounds', !q.on && !q.ns && !q.ec && !q.gc && q.tail === 0, JSON.stringify(q));
    check('during a call the echo canceller stays even then', await ev(async () => { const v = await import('./js/voice.js'); const m = await v.messageMic(true); m.stream.getTracks().forEach(t => t.stop()); return window.__asked.at(-1).audio.echoCancellation; }));
    check('and calls are not touched by it', await ev(async () => (await import('./js/voice.js')).voiceClean()) === 'off');
    await ev(() => localStorage.setItem('sharik.dev.voiceClean', 'strong'));
    const heard = on => ev(async on => {
      const v = await import('./js/voice.js'); v.setMsgClean(on);
      // steady noise, and four "words" of 400 ms, as a microphone would give them
      const md = navigator.mediaDevices, before = md.getUserMedia, ctx = new AudioContext(), dest = ctx.createMediaStreamDestination();
      const nb = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * 0.012;
      const n = ctx.createBufferSource(); n.buffer = nb; n.loop = true; n.connect(dest); n.start();
      // a voiced sound, as speech is (2.4.5: the isolation keeps a voice, not a pure tone): a pitch of 150 Hz and its
      // harmonics, the pitch moving a little as a voice does
      const g = ctx.createGain(); g.gain.value = 0; g.connect(dest);
      const lfo = ctx.createOscillator(), dep = ctx.createGain(); lfo.frequency.value = 3; dep.gain.value = 60; lfo.connect(dep); lfo.start();
      for (let h = 1; h <= 10; h++) { const o = ctx.createOscillator(), a = ctx.createGain(); o.frequency.value = 150 * h; a.gain.value = 0.5 / h; dep.connect(o.detune); o.connect(a).connect(g); o.start(); }
      md.getUserMedia = async () => dest.stream;
      const { stream, tail } = await v.messageMic(); md.getUserMedia = before;
      const rec = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 32000 }), parts = []; rec.ondataavailable = e => parts.push(e.data);
      rec.start(250);
      const t0 = ctx.currentTime + 1.2; for (let k = 0; k < 4; k++) { g.gain.setValueAtTime(0.25, t0 + k * 1.2); g.gain.setValueAtTime(0, t0 + k * 1.2 + 0.4); }
      await new Promise(r => setTimeout(r, (t0 - ctx.currentTime + 4 * 1.2 - 0.8) * 1000 + tail));           // stopped just as the last word ends, plus the tail
      await new Promise(r => { rec.onstop = r; rec.stop(); });
      const a = (await ctx.decodeAudioData(await new Blob(parts).arrayBuffer())), x = a.getChannelData(0), w = Math.round(a.sampleRate / 100), lv = [];
      for (let i = 0; i + w <= x.length; i += w) { let s = 0; for (let j = 0; j < w; j++) s += x[i + j] ** 2; lv.push(Math.sqrt(s / w)); }
      stream.getTracks().forEach(t => t.stop()); ctx.close();
      const words = [], at = []; let from = -1; lv.forEach((l, i) => { if (l > 0.08 && from < 0) from = i; if ((l <= 0.08 || i === lv.length - 1) && from >= 0) { words.push((i - from) * 10); at.push(from * 10); from = -1; } });
      const quiet = lv.slice(30, 90).sort((p, q) => p - q); return { words, at, noise: quiet[quiet.length >> 1] };
    }, on);
    const raw = await heard(false), cl = await heard(true);
    console.log('recorded', JSON.stringify({ raw, cl }));
    check('the noise between the words is at least 12 dB lower', cl.noise < raw.noise / 4, JSON.stringify([raw.noise, cl.noise]));
    check('no word loses its beginning or its end, and nothing else is heard', cl.words.length === 4 && cl.words.every((ms, i) => ms >= raw.words[i] - 30), JSON.stringify([raw, cl]));
    await ev(() => localStorage.removeItem('sharik.dev.msgClean'));

    // Settings → Sounds
    await page.click('.bar .chip:last-of-type'); await page.click('[data-sec=sounds]'); await page.waitForSelector('#voiceset');
    const opts = await ev(() => [...document.querySelectorAll('#micpick option')].map(o => o.textContent));
    check('the list has the real microphones only', opts.length === 3 && !opts.some(o => /monitor/i.test(o)), opts.join(' | '));
    await page.selectOption('#micpick', 'r1'); check('picking one keeps it', await ev(() => localStorage.getItem('sharik.dev.mic')) === 'r1');
    await page.click('#vc-std'); check('the level is kept', await ev(() => localStorage.getItem('sharik.dev.voiceClean')) === 'std' && await ev(() => document.querySelector('#vc-std').getAttribute('aria-pressed')) === 'true');
    await ev(() => { navigator.mediaDevices.enumerateDevices = navigator.mediaDevices.__real; navigator.mediaDevices.getUserMedia = navigator.mediaDevices.__gum; localStorage.removeItem('sharik.dev.mic'); });
    check('voice messages have their own switch there, on', await page.isChecked('#msgclean'));
    await page.uncheck('#msgclean'); check('turned off there', await ev(() => localStorage.getItem('sharik.dev.msgClean')) === 'off'); await page.check('#msgclean');
    await page.click('#mictest');
    const moved = await (async () => { for (let i = 0; i < 30; i++) { const w = await ev(() => parseFloat(document.querySelector('.micmeter i').style.width) || 0); if (w > 0) return w; await page.waitForTimeout(100); } return 0; })();
    check('the test shows the voice moving', moved > 0, String(moved));
    await page.screenshot({ path: path.join(OUT, 'voice-set.png') });
    await page.click('#mictest'); check('and stops', await ev(() => document.querySelector('.micmeter i').style.width === '0px' || document.querySelector('.micmeter i').style.width === '0'));
    await ev(() => { const md = navigator.mediaDevices; md.enumerateDevices = async () => [{ kind: 'audioinput', groupId: 'g', deviceId: 'default', label: 'Default' }, { kind: 'audioinput', groupId: 'g', deviceId: 'm', label: 'Monitor of X' }]; });
    await page.click('#mictest'); await page.waitForTimeout(300);
    check('no real microphone: the reason is in the section', /صوت الحاسوب|computer's own sound/.test(await page.textContent('#micmsg')));
  } catch (e) { console.log('ERR', e.stack); fails++; }
  finally { await app.evaluate(({ app }) => app.exit(0)).catch(() => {}); try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }); } catch (e) {} }
  console.log(fails ? `\n${fails} FAILED` : '\nALL OK'); process.exit(fails ? 1 : 0);
})();
