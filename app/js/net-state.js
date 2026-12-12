// What this device is really connected to, and how well: the words under the person's name and the "connection" window.
// The facts come from the system (desktop/net.js state, android NetState.kt); here they are read and put in words.
const EVERY = 4000, PROBE = 60000;

/** 0 (none) … 4 (excellent) from a Wi-Fi's dBm, and from the time the internet answers in (ms). */
export const wifiLevel = dbm => typeof dbm !== 'number' ? null : dbm >= -55 ? 4 : dbm >= -66 ? 3 : dbm >= -75 ? 2 : dbm >= -85 ? 1 : 0;

/**
 * How steady the connection is, 0 (keeps dropping) … 4 (very steady), from what was seen lately: the internet's answers
 * (how much their time wanders, how many never came), the Wi-Fi's signal (how much it swings) and the times it was lost.
 * null until there is enough to say.
 */
export function steadiness({ rtts = [], rssis = [], drops = 0 }) {
  const ok = rtts.filter(x => typeof x === 'number');
  const loss = rtts.length ? (rtts.length - ok.length) / rtts.length : 0;
  let jitter = null;
  if (ok.length >= 2) { let s = 0; for (let i = 1; i < ok.length; i++) s += Math.abs(ok[i] - ok[i - 1]); jitter = Math.round(s / (ok.length - 1)); }
  const swing = rssis.length >= 5 ? Math.max(...rssis) - Math.min(...rssis) : null;
  if (rtts.length < 3 && swing === null && !drops) return null;
  let level = 4;
  if (rtts.length >= 3) level -= loss >= 0.5 ? 3 : loss >= 0.25 ? 2 : loss > 0 ? 1 : 0;
  if (jitter !== null) level -= jitter > 150 ? 3 : jitter > 60 ? 2 : jitter > 25 ? 1 : 0;
  if (swing !== null) level -= swing > 15 ? 2 : swing > 8 ? 1 : 0;
  level -= drops >= 3 ? 2 : drops ? 1 : 0;
  return { level: Math.max(0, level), jitter, loss: rtts.length >= 3 ? Math.round(loss * 100) : null, swing, drops };
}
export const rttLevel = ms => typeof ms !== 'number' ? null : ms < 120 ? 4 : ms < 250 ? 3 : ms < 500 ? 2 : 1;

/**
 * s: the system's answer; more: { remote: this device is reached over the internet (global edition, turned on),
 * bt: someone is linked over Bluetooth, ir: someone is linked over the internet (so it works, whatever the check says) }.
 * → { kind: wifi | cable | hotspot | cell | net | bt | none | wait (what it is on: only that is said, not what it is not on),
 *     off: that network has no internet, tone: ok | warn | bad, level: 0..4 or null, lanLevel, netLevel, net }
 */
export function describe(s, more = {}) {
  if (!s) return { kind: 'wait', off: false, tone: 'warn', level: null, lanLevel: null, netLevel: null, net: null };
  const net = more.ir ? true : s.net;
  const lanLevel = s.lan === 'wifi' ? wifiLevel(s.rssi) : null;
  const radio = s.lan ? lanLevel : s.cell && typeof s.cellLevel === 'number' ? s.cellLevel : null;
  const netLevel = net === true ? rttLevel(s.rtt) ?? radio : null;
  // as good as its weakest part: a faint Wi-Fi is not "excellent" because the internet answered quickly once
  const low = (a, b) => a === null ? b : b === null ? a : Math.min(a, b);
  const out = (kind, tone, level, off = false) => ({ kind, off, tone, level, lanLevel, netLevel, net });
  if (s.lan) return out(s.lan, 'ok', net === true ? low(lanLevel, netLevel) : lanLevel, net === false);
  if (s.cell) return net === false ? out('cell', 'bad', null, true) : out('cell', more.remote ? 'ok' : 'warn', low(radio, netLevel));
  if (net === true) return out('net', more.remote ? 'ok' : 'warn', netLevel);
  return more.bt ? out('bt', 'ok', null) : out('none', 'bad', null);
}

/** Keeps the state fresh while the app is on screen; the internet is measured on a change and once a minute (if allowed). */
export class NetState {
  constructor(native, { mayProbe, onChange }) {
    this.native = native; this.mayProbe = mayProbe; this.onChange = onChange;
    this.s = null; this.sig = ''; this.probedAt = 0; this.busy = false;
    this.last = { net: null, rtt: null };
    // what steadiness is judged from: the internet's answers (half an hour), the Wi-Fi's signal (two minutes), the losses (half an hour)
    this.rtts = []; this.rssis = []; this.drops = []; this.wasOn = null; this.burstOn = false;
    if (!native || !native.net || !native.net.state) return;
    document.addEventListener('visibilitychange', () => this.look());
    for (const ev of ['online', 'offline']) window.addEventListener(ev, () => this.look(true));
    setInterval(() => this.look(), EVERY);
    this.look();
  }
  async look(force) {
    if (this.busy || document.hidden) return;
    this.busy = true;
    try {
      let s = await this.native.net.state(false);
      const sig = [s.lan, s.ip, s.cell, s.net].join('|'), changed = sig !== this.sig;
      this.sig = sig;
      if (changed) { this.last = { net: null, rtt: null }; this.rssis = []; this.rtts = []; }      // another network: judged afresh
      const on = !!(s.lan || s.cell), now = Date.now();
      if (this.wasOn === true && !on) this.drops.push(now);
      this.wasOn = on;
      if (typeof s.rssi === 'number') { this.rssis.push({ t: now, v: s.rssi }); this.rssis = this.rssis.filter(x => now - x.t < 120000).slice(-40); }
      const system = s.net;                                   // Android's own verdict (null on the computer)
      const take = () => { this.s = { ...s, net: system === true || this.last.net === true ? true : system ?? this.last.net, rtt: this.last.rtt }; this.onChange(this.s); };
      take();
      if (this.mayProbe() && (force || changed || Date.now() - this.probedAt > PROBE)) {
        this.probedAt = Date.now();
        if (s.lan || s.cell || system !== false) {
          const p = await this.native.net.state(true);
          if (this.last.net === true && p.net === false) this.drops.push(Date.now());
          this.last = { net: p.net, rtt: p.rtt }; this.keep(p.rtt);
        } else this.last = { net: false, rtt: null };
        take();
      } else if (!this.mayProbe()) this.last = { net: null, rtt: null };
    } catch (e) {} finally { this.busy = false; }
  }
  keep(rtt) { const now = Date.now(); this.rtts.push({ t: now, v: typeof rtt === 'number' ? rtt : null }); this.rtts = this.rtts.filter(x => now - x.t < 1800000).slice(-40); }
  /** A few answers in a row, when the connection window opens: enough to say how steady it is now. */
  async burst(n = 5, gap = 700, onStep) {
    if (this.burstOn || !this.mayProbe() || !this.native || !this.native.net || !this.s || !(this.s.lan || this.s.cell || this.s.net)) return;
    this.burstOn = true;
    try {
      for (let i = 0; i < n && !document.hidden; i++) {
        const p = await this.native.net.state(true).catch(() => null);
        if (p) this.keep(p.rtt);
        if (onStep) onStep();
        if (i < n - 1) await new Promise(r => setTimeout(r, gap));
      }
    } finally { this.burstOn = false; if (onStep) onStep(); }
  }
  steady() {
    const now = Date.now(); this.drops = this.drops.filter(t => now - t < 1800000);
    return steadiness({ rtts: this.rtts.filter(x => now - x.t < 600000).map(x => x.v), rssis: this.rssis.map(x => x.v), drops: this.drops.length });
  }
}
