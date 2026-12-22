// Voice isolation (2.4.5): a real voice (espeak-ng, Arabic and English) with noise under it (a fan, a street, hum and
// hiss), through the app's own isolation (RNNoise on the audio thread), measured both ways:
//   the noise taken out — between the words AND under them (the gate before it could only do the first);
//   the voice kept — the same sound as the clean voice, its high part (clarity) kept, its words not cut at the ends;
// and fast enough for a call (well under real time), and a live microphone really goes through it.
// node test/isolate.js <desktop dir> <output dir>
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');
const DESK = process.argv[2], OUT = process.argv[3];
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
let fails = 0;
const check = (what, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + what + (ok || !more ? '' : ' — ' + more)); if (!ok) fails++; };

(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-iso-')), home = path.join(base, 'a'); fs.mkdirSync(home);
  // the voice: two sentences, with the pauses of real speech
  execFileSync('espeak-ng', ['-v', 'ar', '-s', '140', '-w', path.join(base, 'ar.wav'), 'مرحبا، هذه رسالة صوتية من شارك. هل تسمعني جيدا؟']);
  execFileSync('espeak-ng', ['-v', 'en', '-s', '150', '-w', path.join(base, 'en.wav'), 'Hello, this is a voice message. Can you hear me clearly?']);
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), SHARIK_PROFILE: 'a', SHARIK_DEBUG: '1', SHARIK_TEST_NET: '1', SHARIK_FAKE_MEDIA: '1' } });
  const page = await app.firstWindow();
  const ev = (f, a) => page.evaluate(f, a);
  try {
    await page.waitForSelector('.onboard input[type=text]'); await page.fill('.onboard input[type=text]', 'Iso-T'); await page.click('.onboard .avgrid button:nth-child(3)'); await page.click('.onboard .btn.primary'); await page.waitForSelector('#list');
    check('RNNoise can run here (WebAssembly SIMD, the audio thread)', await ev(async () => !!(await (await import('./js/voice.js')).rnnoiseModule())));
    const voices = ['ar', 'en'].map(k => fs.readFileSync(path.join(base, k + '.wav')).toString('base64'));
    const res = await ev(async ({ voices }) => {
      const v = await import('./js/voice.js');
      const SR = 48000;
      const dec = async b64 => { const b = Uint8Array.from(atob(b64), c => c.charCodeAt(0)).buffer; const c = new OfflineAudioContext(1, 1, SR); return (await c.decodeAudioData(b)).getChannelData(0); };
      // the voice: Arabic, a pause, English; at a speaking level
      const a = await dec(voices[0]), e = await dec(voices[1]), gap = SR * 0.6;
      const s = new Float32Array(SR * 0.5 + a.length + gap + e.length + SR * 0.5); s.set(a, SR * 0.5); s.set(e, SR * 0.5 + a.length + gap);
      let pk = 0; for (const x of s) pk = Math.max(pk, Math.abs(x)); for (let i = 0; i < s.length; i++) s[i] *= 0.5 / pk;
      let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff * 2 - 1; };
      const NOISES = {
        fan: () => { let b0 = 0, b1 = 0, b2 = 0; return () => { const w = rnd(); b0 = 0.997 * b0 + 0.029 * w; b1 = 0.985 * b1 + 0.032 * w; b2 = 0.95 * b2 + 0.048 * w; return b0 + b1 + b2 + 0.02 * w; }; },
        street: () => { let r = 0, t = 0; return () => { t++; r = 0.999 * r + 0.02 * rnd(); return r * 2 + (Math.random() < 0.0004 ? rnd() * 0.8 : 0) + 0.15 * Math.sin(t / SR * 2 * Math.PI * 90) * rnd(); }; },
        humhiss: () => { let t = 0; return () => { t++; return 0.5 * Math.sin(t / SR * 2 * Math.PI * 50) + 0.25 * Math.sin(t / SR * 2 * Math.PI * 150) + 0.35 * rnd(); }; },
      };
      const rms = (x, a = 0, b = x.length) => { let q = 0; for (let i = a; i < b; i++) q += x[i] * x[i]; return Math.sqrt(q / Math.max(1, b - a)); };
      const db = r => 20 * Math.log10(r + 1e-12);
      // a high-pass at 4 kHz (two biquads): the voice's clarity
      const hp = x => { const w = 2 * Math.PI * 4000 / SR, al = Math.sin(w) / (2 * 0.707), c = Math.cos(w), b0 = (1 + c) / 2 / (1 + al), b1 = -(1 + c) / (1 + al), a1 = -2 * c / (1 + al), a2 = (1 - al) / (1 + al); let y = x; for (let k = 0; k < 2; k++) { const o = new Float32Array(y.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0; for (let i = 0; i < y.length; i++) { const v = b0 * y[i] + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = y[i]; y2 = y1; y1 = v; o[i] = v; } y = o; } return y; };
      const F = 480, frames = Math.floor(s.length / F) - 3;
      const sp = []; for (let f = 0; f < frames; f++) sp.push(rms(s, f * F, f * F + F));
      const loud = Math.max(...sp), speech = sp.map(r => r > loud * 0.1), quiet = sp.map(r => r < loud * 0.003);
      const out = {};
      for (const [name, make] of Object.entries(NOISES)) {
        const gen = make(), n = new Float32Array(s.length); for (let i = 0; i < n.length; i++) n[i] = gen();
        const k = rms(s) / rms(n) / Math.pow(10, 10 / 20); for (let i = 0; i < n.length; i++) n[i] *= k;       // the noise 10 dB under the voice
        const m = new Float32Array(s.length); for (let i = 0; i < m.length; i++) m[i] = s[i] + n[i];
        const t0 = performance.now();
        const y0 = await v.isolateBuffer(m), ms = performance.now() - t0;
        // put back in time with the voice: the delay found, not assumed (RNNoise's 20 ms and the frames being gathered)
        let lag = 0, bestc = -1;
        for (let d = 0; d <= 2400; d += 16) { let c = 0; for (let i = SR; i < SR * 3; i += 4) c += s[i] * y0[i + d]; if (c > bestc) { bestc = c; lag = d; } }
        for (let d = Math.max(0, lag - 16); d <= lag + 16; d++) { let c = 0; for (let i = SR; i < SR * 3; i++) c += s[i] * y0[i + d]; if (c > bestc) { bestc = c; lag = d; } }
        const y = y0.subarray(lag);
        const L = y.length;
        // the voice in y: the best gain on s; what is left is the noise (and any harm to the voice)
        let sy = 0, ss = 0; for (let i = 0; i < L; i++) { sy += s[i] * y[i]; ss += s[i] * s[i]; }
        const g = sy / ss, rest = new Float32Array(L); for (let i = 0; i < L; i++) rest[i] = y[i] - g * s[i];
        let under = [0, 0], between = [0, 0], cut = 0, nsp = 0;
        for (let f = 0; f < frames - 2; f++) {
          const a = f * F, b = a + F;
          if (speech[f]) { under[0] += rms(n, a, b) ** 2; under[1] += rms(rest, a, b) ** 2; nsp++; if (rms(y, a, b) < g * rms(s, a, b) * 0.4) cut++; }
          if (quiet[f]) { between[0] += rms(n, a, b) ** 2; between[1] += rms(y, a, b) ** 2; }
        }
        let c = 0, aa = 0, bb = 0; for (let i = 0; i < L; i++) { c += s[i] * y[i]; aa += s[i] * s[i]; bb += y[i] * y[i]; }
        const corrIn = (() => { let c = 0, aa = 0, bb = 0; for (let i = 0; i < L; i++) { c += s[i] * m[i]; aa += s[i] * s[i]; bb += m[i] * m[i]; } return c / Math.sqrt(aa * bb); })();
        const hs = hp(s.subarray(0, L)), hy = hp(y);
        let hc = 0; for (let i = 0; i < L; i++) hc += hs[i] * hy[i];
        out[name] = {
          underDb: +(10 * Math.log10(under[0] / under[1])).toFixed(1),            // noise under the words, taken out
          betweenDb: +(10 * Math.log10(between[0] / between[1])).toFixed(1),      // noise between them
          corr: +(c / Math.sqrt(aa * bb)).toFixed(3), corrBefore: +corrIn.toFixed(3),
          highDb: +(db(rms(hy)) - db(g * rms(hs))).toFixed(1),                   // the voice's high part, kept (0 = all of it)
          cutPct: +(100 * cut / nsp).toFixed(1),                                  // speech frames much quieter than the voice
          gain: +g.toFixed(2), lagMs: +(lag / 48).toFixed(1), rtf: +(ms / (s.length / SR * 1000)).toFixed(3),
        };
      }
      return out;
    }, { voices });
    console.log(JSON.stringify(res));
    for (const [n, r] of Object.entries(res)) {
      // under the words: the voice hides most of the noise, and any small change to the voice counts here as noise too;
      // the gate before it gave 0 (open while speaking). The part above 4 kHz below shows the hiss gone from under them.
      check(`${n}: the noise UNDER the words is taken out (≥ 2 dB; the gate before: 0)`, r.underDb >= 2, JSON.stringify(r));
      check(`${n}: the noise between the words (≥ 18 dB)`, r.betweenDb >= 18, JSON.stringify(r));
      check(`${n}: the voice is the same voice (closer to the clean one than before)`, r.corr >= 0.95 && r.corr > r.corrBefore, JSON.stringify(r));
      check(`${n}: above 4 kHz, the clean voice's own (its clarity kept, the hiss gone: within 3 dB)`, Math.abs(r.highDb) <= 3, JSON.stringify(r));
      check(`${n}: no words cut (under 5% of the speech much quieter)`, r.cutPct < 5, JSON.stringify(r));
      check(`${n}: its level kept (0.6 to 1.2)`, r.gain >= 0.6 && r.gain <= 1.2, JSON.stringify(r));
      check(`${n}: the delay it adds is small (under 40 ms)`, r.lagMs < 40, JSON.stringify(r));
      check(`${n}: fast enough for a call (under a fifth of real time)`, r.rtf < 0.2, JSON.stringify(r));
    }
    // a live microphone (the fake one) really goes through it; "no clean-up" leaves it alone
    const live = await ev(async () => {
      const v = await import('./js/voice.js');
      localStorage.setItem('sharik.dev.voiceClean', 'strong'); const s = await v.micStream(); const a = { on: v.isolation, st: s.getAudioTracks()[0].readyState, iso: !!s.isolated };
      await new Promise(r => setTimeout(r, 600)); s.getAudioTracks()[0].stop();
      const m = await v.messageMic(false); const b = { on: v.isolation, iso: !!m.stream.isolated, tail: m.tail }; m.stream.getAudioTracks()[0].stop();
      localStorage.setItem('sharik.dev.msgClean', 'off'); const m2 = await v.messageMic(false); const c = { iso: !!m2.stream.isolated, tail: m2.tail }; m2.stream.getAudioTracks()[0].stop(); localStorage.removeItem('sharik.dev.msgClean');
      return { a, b, c };
    });
    check('a call\'s microphone goes through RNNoise', live.a.on === 'rnnoise' && live.a.iso && live.a.st === 'live', JSON.stringify(live));
    check('a voice message\'s too, its end waited for', live.b.on === 'rnnoise' && live.b.iso && live.b.tail >= 30, JSON.stringify(live));
    check('a voice message with clean-up off: untouched', !live.c.iso && live.c.tail === 0, JSON.stringify(live));
    // nothing fetched from outside, and the file is the one built from the source (its hash is checked in rnnoise.yml)
    check('the RNNoise file comes from the app itself', await ev(async () => (await fetch('vendor/rnnoise.wasm')).ok));
  } catch (e) { console.log('ERR', e.message); fails++; }
  finally { await app.evaluate(({ app }) => app.exit(0)).catch(() => {}); fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); }
  console.log(fails ? `${fails} FAILED` : 'ALL OK');
  process.exit(fails ? 1 : 0);
})();
