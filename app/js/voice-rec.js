// Recording a voice message, and the one recorded but not sent yet (when "send directly" is off, it is heard first).
// Used by the chat and by the chat of a game. An unsent one is kept on this device until it is sent or deleted, so
// closing the app, a call or the lock does not lose it.
import { messageMic, msgClean, meter } from './voice.js';
import * as S from './store.js';

export class Recording {
  /** Opens the microphone and starts. max: seconds, then onMax(). Throws like getUserMedia (and NoRealMic). */
  static async start({ inCall = false, max = 600, onMax }) {
    const { stream, tail } = await messageMic(inCall);
    return new Recording(stream, tail, max, onMax);
  }
  constructor(stream, tail, max, onMax) {
    const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '';
    this.stream = stream; this.tail = tail; this.clean = msgClean(); this.parts = []; this.before = 0; this.from = Date.now();
    this.rec = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 64000 } : {});
    this.rec.ondataavailable = e => { if (e.data.size) this.parts.push(e.data); };
    this.timer = setInterval(() => { if (this.seconds() >= max) { clearInterval(this.timer); onMax(); } }, 250);
    this.rec.start(250);
    // the voice's level as it is recorded (2.5.2), for the live wave: kept small (the last few minutes, 20 a second)
    this.levels = [];
    try { this.unmeter = meter(stream, v => { if (this.from && !this.ended) { this.levels.push(v); if (this.levels.length > 2400) this.levels.splice(0, 600); } }); } catch (e) { this.unmeter = null; }
  }
  seconds() { return (this.before + (this.from ? Date.now() - this.from : 0)) / 1000; }
  pause() { if (!this.from) return; this.before += Date.now() - this.from; this.from = 0; try { this.rec.pause(); } catch (e) {} }
  resume() { if (this.from || this.ended) return; this.from = Date.now(); try { this.rec.resume(); } catch (e) {} }
  async _stop(wait) {
    if (this.ended) return; this.ended = true;
    clearInterval(this.timer);
    if (this.unmeter) { this.unmeter(); this.unmeter = null; }
    if (wait) await new Promise(r => setTimeout(r, wait));
    if (this.rec.state !== 'inactive') await new Promise(r => { this.rec.onstop = r; this.rec.stop(); });
    this.stream.getTracks().forEach(x => x.stop());
  }
  /** → { blob, dur }, or null when shorter than a second */
  async finish() {
    const dur = Math.round(this.seconds());
    await this._stop(dur >= 1 && this.from ? this.tail : 0);        // the last word is still on its way through the cleaning
    return dur >= 1 && this.parts.length ? { blob: new Blob(this.parts, { type: 'audio/webm' }), dur } : null;
  }
  async drop() { await this._stop(0); this.parts = []; }
}

export const voiceName = () => `voice-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.webm`;

const KEY = 'vdraft:';
/** One unsent voice message for each chat: { blob, dur, re, at }. */
export const drafts = {
  map: new Map(), subs: [],
  on(fn) { this.subs.push(fn); },
  _say(chat) { for (const f of this.subs) f(chat); },
  async load(known) {
    for (const k of await S.blobs.keys()) if (typeof k === 'string' && k.startsWith(KEY)) {
      const chat = k.slice(KEY.length), d = await S.blobs.get(k);
      if (known(chat) && d && d.blob instanceof Blob && d.dur > 0) this.map.set(chat, d); else await S.blobs.del(k);
    }
  },
  get(chat) { return this.map.get(chat) || null; },
  async set(chat, d) { this.map.set(chat, d); await S.blobs.put(KEY + chat, { blob: d.blob, dur: d.dur, re: d.re, at: Date.now() }).catch(e => console.error(e)); this._say(chat); },
  async drop(chat) { const d = this.map.get(chat); this.map.delete(chat); if (d && d.off) d.off(); await S.blobs.del(KEY + chat); if (d) this._say(chat); },
};
