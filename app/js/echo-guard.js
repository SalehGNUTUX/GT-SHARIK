// A second guard against echo, for calls whose voice goes through the app's own channel (over the internet and
// Bluetooth). There the other side's voice is played by the page itself, and on some phones the system's echo
// canceller does not take it into account: the microphone hears it and sends it back. This compares how loud the
// microphone is with how loud the other side was a moment before: when the two rise and fall together, that is echo, and
// it learns how late and how loud it comes. Then a piece that holds no more than the echo is lowered; someone really
// speaking is louder than it and passes. Where the canceller does its work nothing alike is found, and nothing is touched.

const STEP = 0.04, LAGS = 14;          // the echo is looked for from 0 to about half a second late
const SPAN = 75, ENOUGH = 40;          // pieces compared (3 s), and how many are needed to judge
const ALIKE = 0.85;                    // how alike the two must be
const KEEP = 500;                      // pieces (20 s) what was learnt is kept without being seen again
const FLOOR = 0.004;                   // quieter than this is silence, not a voice
const LOW = 0.06;                      // what is left of a piece that is only echo

export const rms = f => { let s = 0; for (let i = 0; i < f.length; i++) s += f[i] * f[i]; return Math.sqrt(s / (f.length || 1)); };

export class EchoGuard {
  constructor() { this.far = []; this.rows = []; this.k = 0; this.lag = 0; this.age = 0; this.n = 0; this.gain = 1; }

  /** A piece of the other side's voice, played from at (s) for dur (s). */
  played(level, at, dur) { this.far.push([at, at + dur, level]); if (this.far.length > 200) this.far.shift(); }
  _farAt(t) { for (let i = this.far.length - 1; i >= 0; i--) { const p = this.far[i]; if (t >= p[0] && t < p[1]) return p[2]; } return 0; }

  /** Finds the delay at which the microphone follows the other side's voice best. */
  _learn() {
    const R = this.rows, n = R.length;
    let best = 0, lag = 0, k = 0, my = 0, yy = 0;
    for (const r of R) my += r.near; my /= n;
    for (const r of R) yy += (r.near - my) ** 2;
    if (yy <= 0) return;
    for (let j = 0; j < LAGS; j++) {
      let mx = 0, xx = 0, xy = 0;
      for (const r of R) mx += r.far[j]; mx /= n;
      for (const r of R) { const d = r.far[j] - mx; xx += d * d; xy += d * (r.near - my); }
      if (mx < FLOOR || xx <= 0) continue;
      const c = xy / Math.sqrt(xx * yy);
      if (c > best) { best = c; lag = j; k = xy / xx; }
    }
    if (best >= ALIKE) { this.lag = lag; this.k = Math.min(2, k); this.age = 0; }
  }

  /** A piece from the microphone, heard at now (s), changed in place. → the gain it ended with. */
  clean(f, now) {
    const near = rms(f), far = new Float32Array(LAGS);
    let any = false;
    for (let j = 0; j < LAGS; j++) { far[j] = this._farAt(now - j * STEP); if (far[j] > FLOOR) any = true; }
    let want = 1;
    if (any) {
      this.rows.push({ near, far }); if (this.rows.length > SPAN) this.rows.shift();
      if (this.rows.length >= ENOUGH && ++this.n % 5 === 0) this._learn();
      if (++this.age > KEEP) this.k = 0;
      if (this.k) {
        // the loudest of the moments around that delay: rooms and networks are not exact
        let l = 0; for (let j = Math.max(0, this.lag - 1); j <= Math.min(LAGS - 1, this.lag + 2); j++) l = Math.max(l, far[j]);
        const echo = this.k * l;
        if (echo > FLOOR / 2 && near < echo * 1.8) want = LOW;
      }
    }
    // down in two pieces, up within a few milliseconds when a voice comes: its first sound is not cut
    const from = this.gain, to = want < from ? Math.max(want, from - 0.5) : want;
    if (from !== 1 || to !== 1) for (let i = 0; i < f.length; i++) f[i] *= from + (to - from) * Math.min(1, i / 240);
    this.gain = to;
    return to;
  }
}
