// What this device is really connected to, and how well: the words under the person's name and the "connection" window.
// The facts come from the system (desktop/net.js state, android NetState.kt); here they are read and put in words.
const EVERY = 4000, PROBE = 60000;

/** 0 (none) … 4 (excellent) from a Wi-Fi's dBm, and from the time the internet answers in (ms). */
export const wifiLevel = dbm => typeof dbm !== 'number' ? null : dbm >= -55 ? 4 : dbm >= -66 ? 3 : dbm >= -75 ? 2 : dbm >= -85 ? 1 : 0;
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
      if (changed) this.last = { net: null, rtt: null };
      const system = s.net;                                   // Android's own verdict (null on the computer)
      const take = () => { this.s = { ...s, net: system === true || this.last.net === true ? true : system ?? this.last.net, rtt: this.last.rtt }; this.onChange(this.s); };
      take();
      if (this.mayProbe() && (force || changed || Date.now() - this.probedAt > PROBE)) {
        this.probedAt = Date.now();
        if (s.lan || s.cell || system !== false) {
          const p = await this.native.net.state(true);
          this.last = { net: p.net, rtt: p.rtt };
        } else this.last = { net: false, rtt: null };
        take();
      } else if (!this.mayProbe()) this.last = { net: null, rtt: null };
    } catch (e) {} finally { this.busy = false; }
  }
}
