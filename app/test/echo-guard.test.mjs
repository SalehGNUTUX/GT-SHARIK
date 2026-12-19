// The second guard against echo (js/echo-guard.js). Run: node app/test/echo-guard.test.mjs
import { EchoGuard, rms } from '../js/echo-guard.js';
let fails = 0;
const check = (what, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + what + (ok || !more ? '' : ' — ' + more)); if (!ok) fails++; };
const N = 1920, T = N / 48000;
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 * 2 - 1;
// speech-like: syllables of uneven length and loudness, with pauses between sentences; each person has their own
function speaker() {
  const ev = []; let t = 0;
  while (t < 70) { const n = 4 + Math.floor((rnd() + 1) * 5); for (let i = 0; i < n; i++) { const d = 0.12 + (rnd() + 1) * 0.1; ev.push([t, d, 0.06 + (rnd() + 1) * 0.08]); t += d + (rnd() + 1) * 0.03; } t += 0.3 + (rnd() + 1) * 0.5; }
  return t => { for (const [a, d, l] of ev) if (t >= a && t < a + d) return 0.004 + l * Math.sin(Math.PI * (t - a) / d); return 0.002; };
}
const noise = l => Float32Array.from({ length: N }, () => rnd() * l * 1.73);
/** far(t), near(t): levels; echo: how much of far comes back, late by delay. → energy out/in for each kind of moment */
function run({ far, near, echo, delay = 0.2, secs = 20, from = 3 }) {
  const g = new EchoGuard(), o = { echoIn: 0, echoOut: 0, nearIn: 0, nearOut: 0 };
  for (let i = 0; i < secs / T; i++) {
    const t = i * T, lf = far(t), ln = near(t), le = t > delay ? far(t - delay) * echo : 0;
    if (lf) g.played(lf, t, T);
    const f = noise(Math.hypot(ln, le, 0.0005)), a = rms(f); g.clean(f, t); const b = rms(f);
    if (t < from) continue;
    if (ln > 0.05) { o.nearIn += a * a; o.nearOut += b * b; } else if (!ln && le) { o.echoIn += a * a; o.echoOut += b * b; }
  }
  return { echo: o.echoIn ? 10 * Math.log10(o.echoOut / o.echoIn) : 0, near: o.nearIn ? 10 * Math.log10(o.nearOut / o.nearIn) : 0 };
}
const off = () => 0, them = speaker(), me = speaker();
let r = run({ far: them, near: off, echo: 0.4, secs: 60 }); check('a loud echo is lowered by 10 dB or more', r.echo < -10, JSON.stringify(r));
r = run({ far: them, near: off, echo: 0.1, delay: 0.35, secs: 60 }); check('a softer, later one too', r.echo < -10, JSON.stringify(r));
r = run({ far: off, near: me, echo: 0, secs: 60 }); check('speaking alone is untouched', r.near === 0, JSON.stringify(r));
r = run({ far: them, near: me, echo: 0, secs: 60 }); check('both speaking, no echo (headset, or cancelled): hardly touched', r.near > -0.5, JSON.stringify(r));
r = run({ far: them, near: t => (t % 10 > 8 ? me(t) : 0), echo: 0.15, secs: 60 }); check('speaking over the other passes', r.near > -1, JSON.stringify(r));
check('and the echo between is still lowered', r.echo < -8, JSON.stringify(r));
{ const g = new EchoGuard(); for (let i = 0; i < 200; i++) { g.played(0.2, i * T, T); g.clean(noise(0.08), i * T); } const f = noise(0.02), a = rms(f); g.clean(f, 200 * T + 1); check('once the other is silent, a soft voice passes at once', rms(f) > a * 0.9); }
console.log(fails ? fails + ' FAILED' : 'ALL OK'); process.exit(fails ? 1 : 0);
