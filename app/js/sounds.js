// Ringtones and message sounds.
//   - the app's own tones (sounds/*.ogg, made by tools/make_sounds.py, free to share);
//   - on a phone also its own ringtone and the phone's other tones;
//   - or a sound file the user picks from the device.
// A phone plays them itself (Android: right with the screen off, and following its silent / vibrate mode);
// a computer plays them here.
import * as S from './store.js';

export const RINGS = ['oud', 'marimba', 'chimes', 'soft', 'classic', 'digital'];
export const MSGS = ['ding', 'drop', 'chime'];
const MAX_CUSTOM = 8 * 1024 * 1024;

let native = null;
const players = {};            // kind -> <audio> (computer)

export function initSounds(n) { native = n; }
const phone = () => !!(native && native.sound);
const key = kind => 'sharik.tone.' + kind;

/** 'oud' … | 'none' (messages) | 'system' (phone) | 'custom' */
export function choice(kind) {
  if (kind === 'game') return localStorage.getItem(key(kind)) === 'none' ? 'none' : 'invite';   // its own tone: a game, not a call or a message
  const v = localStorage.getItem(key(kind));
  if (v && (v === 'custom' || v === 'none' || (v === 'system' && phone()) || (kind === 'call' ? RINGS : MSGS).includes(v))) return v;
  return kind === 'call' ? 'oud' : 'ding';       // Hijaz on the oud by default; the phone's own ringtone stays a choice
}
export function customName(kind) { return localStorage.getItem(key(kind) + '.name') || ''; }
export function setChoice(kind, v, name) {
  localStorage.setItem(key(kind), v);
  if (name !== undefined) localStorage.setItem(key(kind) + '.name', name);
  if (phone() && native.sound.set) native.sound.set(kind, v);
}
export const file = (kind, tone) => kind === 'game' ? 'sounds/game-invite.ogg' : `sounds/${kind === 'call' ? 'ring' : 'msg'}-${tone}.ogg`;

/** Plays the chosen sound (or `tone`, for a preview). Calls loop until stop('call'). */
export async function play(kind, tone = choice(kind), loop = kind === 'call', preview = false) {
  stop(kind);
  if (tone === 'none') return;
  if (phone()) { native.sound.play(kind, tone, !!loop, preview); return; }
  let src = kind === 'game' ? file('game') : file(kind, (kind === 'call' ? RINGS : MSGS).includes(tone) ? tone : (kind === 'call' ? 'oud' : 'ding'));
  if (tone === 'custom') {
    const c = await S.blobs.get('tone-' + kind).catch(() => null);
    if (c && c.blob) src = URL.createObjectURL(c.blob);
  }
  const a = players[kind] = new Audio(src);
  a.loop = !!loop;
  a.play().catch(() => {});
}

/** The tone the caller hears while the other side rings (made here: nothing to load). One beep of a second every four. */
let back = null;
export const ringingBack = () => !!back;
export function ringback(on) {
  if (!on) { if (back) { clearInterval(back.t); back.ctx.close().catch(() => {}); back = null; } return; }
  if (back) return;
  try {
    const ctx = new AudioContext(), g = ctx.createGain(), o = ctx.createOscillator();
    g.gain.value = 0; o.frequency.value = 425; o.connect(g); g.connect(ctx.destination); o.start();
    const beep = () => { const t = ctx.currentTime + .05; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.09, t + .04); g.gain.setValueAtTime(.09, t + 1); g.gain.linearRampToValueAtTime(0, t + 1.04); };
    ctx.resume().catch(() => {}); beep();
    back = { ctx, t: setInterval(beep, 4000) };
  } catch (e) { back = null; }
}

/** The end of a call (2.4.5): two short notes going down, so the ear knows the call is over. On by default.
 *  A phone plays it itself, on the call's own way out (earpiece, speaker, headset) before it lets the call go. */
export const endToneOn = () => localStorage.getItem('sharik.endtone') !== '0';
export function setEndTone(on) { localStorage.setItem('sharik.endtone', on ? '1' : '0'); }
export const END_NOTES = [[660, 0, 0.15], [440, 0.2, 0.22]];        // [Hz, start s, length s]

// 2.5.1: short sounds made from notes (nothing to load, nothing to share): [Hz, start s, length s, shape, to Hz]
//   shape 'flat' (held, soft edges) or 'bell' (struck, then fading); "to Hz": the note glides there.
// The same notes play on a phone (Android makes them itself: Tones.kt) and on a computer (here).
export const END_TONES = {
  down: END_NOTES,                                                     // two notes going down (since 2.4.5)
  three: [[784, 0, 0.12], [659, 0.16, 0.12], [523, 0.32, 0.22]],
  low: [[392, 0, 0.34]],
  bell: [[1046, 0, 0.55, 'bell'], [784, 0.2, 0.7, 'bell']],
  busy: [[425, 0, 0.14], [425, 0.28, 0.14], [425, 0.56, 0.14]],
  slide: [[880, 0, 0.32, 'flat', 330]],
};
export const SEND_TONES = {
  pop: [[620, 0, 0.09, 'bell', 1240]],
  swoosh: [[1500, 0, 0.2, 'flat', 380]],
  tick: [[2100, 0, 0.035, 'bell']],
  bubble: [[420, 0, 0.08, 'flat', 900], [760, 0.07, 0.08, 'flat', 1400]],
  chirp: [[1250, 0, 0.05], [1850, 0.07, 0.06]],
};
const STYLE = { end: ['sharik.endtone.style', END_TONES, 'down'], send: ['sharik.sendtone', SEND_TONES, 'pop'] };
/** The chosen end-of-call or sending sound ('none' for no sending sound; the end of a call has its own switch). */
export function style(kind) {
  const [k, all, def] = STYLE[kind]; const v = localStorage.getItem(k);
  return v && (all[v] || (kind === 'send' && v === 'none')) ? v : def;
}
export function setStyle(kind, v) { const [k, all] = STYLE[kind]; if (all[v] || (kind === 'send' && v === 'none')) localStorage.setItem(k, v); }
export const notesOf = (kind, v = style(kind)) => (kind === 'end' ? END_TONES : SEND_TONES)[v] || null;
let lastSend = 0;
export const sendToneAt = () => lastSend;        // for the tests
/** A message of mine went: its small sound (not for each file of a batch: once in a short while). */
export function sendTone(v = style('send'), preview = false) {
  if (v === 'none') return;
  const n = notesOf('send', v); if (!n) return;
  if (!preview && Date.now() - lastSend < 700) return;
  lastSend = Date.now();
  if (phone() && native.sound.tone) { native.sound.tone(n, 0.22, preview); return; }
  synth(n, 0.07);
}
/** Plays notes here (a computer, or a phone without the native player). */
export function synth(notes, vol = 0.12) {
  try {
    const ctx = new AudioContext(), t0 = ctx.currentTime + 0.05;
    let end = 0;
    for (const [f, at, len, shape, to] of notes) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(f, t0 + at); if (to) o.frequency.linearRampToValueAtTime(to, t0 + at + len);
      o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0, t0 + at); g.gain.linearRampToValueAtTime(vol, t0 + at + 0.008);
      if (shape === 'bell') g.gain.exponentialRampToValueAtTime(0.0005, t0 + at + len);
      else { g.gain.setValueAtTime(vol, t0 + at + Math.max(0.01, len - 0.02)); g.gain.linearRampToValueAtTime(0, t0 + at + len); }
      o.start(t0 + at); o.stop(t0 + at + len + 0.01); end = Math.max(end, at + len);
    }
    ctx.resume().catch(() => {});
    setTimeout(() => ctx.close().catch(() => {}), end * 1000 + 600);
  } catch (e) {}
}
export function endTone(force = false, v = style('end')) {
  if (!force && !endToneOn()) return;
  synth(notesOf('end', v) || END_NOTES, 0.12);
  lastEnd = Date.now();
}
let lastEnd = 0;
export const endToneAt = () => lastEnd;          // for the tests

export function stop(kind) {
  if (phone()) { native.sound.stop(kind); return; }
  const a = players[kind];
  if (!a) return;
  a.pause();
  if (a.src.startsWith('blob:')) URL.revokeObjectURL(a.src);
  delete players[kind];
}
export const playing = kind => phone() ? false : !!(players[kind] && !players[kind].paused);

/** A sound file from this computer, kept in the app's own storage. Returns its name, or throws 'too-big' / 'not-audio'. */
export async function keepCustom(kind, f) {
  if (!f || !/^audio\//.test(f.type)) throw new Error('not-audio');
  if (f.size > MAX_CUSTOM) throw new Error('too-big');
  // it must really play
  await new Promise((res, rej) => {
    const u = URL.createObjectURL(f), a = new Audio();
    const done = ok => { URL.revokeObjectURL(u); ok ? res() : rej(new Error('not-audio')); };
    a.oncanplaythrough = () => done(true); a.onerror = () => done(false);
    a.preload = 'auto'; a.src = u;
    setTimeout(() => done(false), 8000);
  });
  await S.blobs.put('tone-' + kind, { name: f.name, blob: f });
  setChoice(kind, 'custom', f.name);
  return f.name;
}

/** Phone: the phone's own tone picker ('system') or a sound file ('file'). Returns the name, or '' if cancelled. */
export async function pickOnPhone(kind, from) {
  const r = await native.sound.pick(kind, from);
  if (!r || !r.name) return '';
  localStorage.setItem(key(kind), 'custom');
  localStorage.setItem(key(kind) + '.name', r.name);
  return r.name;
}
