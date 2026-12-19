// Voice over the app's own encrypted channel, for calls over Bluetooth (no network addresses there, so WebRTC
// cannot connect). The microphone is cut into 40 ms pieces, compressed with Opus when the browser engine can
// (about 3 KB/s), or sent as 16 kHz samples otherwise (32 KB/s), and played on the other side with a small buffer
// that absorbs Bluetooth's uneven pace. The channel already encrypts and authenticates every piece.

import { EchoGuard, rms } from './echo-guard.js';

const RATE = 48000, FRAME = 1920;            // 40 ms at 48 kHz
const PCM_RATE = 16000;
const T_OPUS = 1, T_PCM = 2;
export const canOpus = () => typeof AudioEncoder === 'function' && typeof AudioDecoder === 'function';
const LEAD = 0.12, MAX_LAG = 0.6;             // play 120 ms behind; never let more than 600 ms pile up

/** peerOpus: the other side can decode Opus (it said so when the call was set up). */
export function relayAudio(track, send, peerOpus = true) {
  const ac = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: RATE });
  let stopped = false, enc = null, dec = null, ts = 0, next = 0, muted = false;
  const opus = typeof AudioEncoder === 'function' && typeof AudioDecoder === 'function';

  const guard = new EchoGuard();

  // ---- out: microphone → pieces
  let src = null, proc = null;
  // a new microphone track in the same call (the cleaning switched on or off): the same piece maker goes on
  const setTrack = t => {
    if (!proc || stopped) return;
    try { src && src.disconnect(); } catch (e) {}
    src = t ? ac.createMediaStreamSource(new MediaStream([t])) : null;
    if (src) src.connect(proc);
  };
  if (track) {
    src = ac.createMediaStreamSource(new MediaStream([track]));
    proc = ac.createScriptProcessor(2048, 1, 1);
    let acc = new Float32Array(0);
    if (opus && peerOpus) {
      enc = new AudioEncoder({ output: chunk => { const b = new Uint8Array(1 + chunk.byteLength); b[0] = T_OPUS; chunk.copyTo(b.subarray(1)); send(b); }, error: () => { enc = null; } });
      try { enc.configure({ codec: 'opus', sampleRate: RATE, numberOfChannels: 1, bitrate: 24000 }); } catch (e) { enc = null; }
    }
    proc.onaudioprocess = e => {
      if (stopped) return;
      const inp = e.inputBuffer.getChannelData(0);
      const all = new Float32Array(acc.length + inp.length); all.set(acc); all.set(inp, acc.length);
      let o = 0;
      for (; o + FRAME <= all.length; o += FRAME) {
        const f = all.slice(o, o + FRAME);
        if (muted) { ts += FRAME; continue; }
        guard.clean(f, ac.currentTime);
        if (enc && enc.state === 'configured') {
          enc.encode(new AudioData({ format: 'f32-planar', sampleRate: RATE, numberOfFrames: FRAME, numberOfChannels: 1, timestamp: Math.round(ts * 1e6 / RATE), data: f }));
        } else {
          // 48 → 16 kHz (the average of each three samples), as 16-bit numbers
          const n = FRAME / 3, b = new Uint8Array(1 + n * 2), dv = new DataView(b.buffer);
          b[0] = T_PCM;
          for (let i = 0; i < n; i++) { const v = (f[3 * i] + f[3 * i + 1] + f[3 * i + 2]) / 3; dv.setInt16(1 + 2 * i, Math.max(-1, Math.min(1, v)) * 32767, true); }
          send(b);
        }
        ts += FRAME;
      }
      acc = all.slice(o);
      e.outputBuffer.getChannelData(0).fill(0);
    };
    src.connect(proc); proc.connect(ac.destination);       // a script node only runs when connected; it outputs silence
  }

  // ---- in: pieces → speaker
  const play = (samples, rate) => {
    if (stopped) return;
    const buf = ac.createBuffer(1, samples.length, rate);
    buf.copyToChannel(samples, 0);
    const now = ac.currentTime;
    if (next < now + 0.02 || next > now + MAX_LAG) next = now + LEAD;     // started, ran dry, or fell too far behind
    const s = ac.createBufferSource(); s.buffer = buf; s.connect(ac.destination); s.start(next);
    guard.played(rms(samples), next, buf.duration);
    next += buf.duration;
  };
  if (opus) {
    try {
      dec = new AudioDecoder({ output: d => { const f = new Float32Array(d.numberOfFrames); d.copyTo(f, { planeIndex: 0, format: 'f32-planar' }); const r = d.sampleRate; d.close(); play(f, r); }, error: () => { dec = null; } });
      dec.configure({ codec: 'opus', sampleRate: RATE, numberOfChannels: 1 });
    } catch (e) { dec = null; }
  }
  let rts = 0;
  return {
    /** A piece from the other side. */
    push(b) {
      if (stopped || !(b instanceof Uint8Array) || b.length < 2 || b.length > 8000) return;
      if (b[0] === T_OPUS && dec && dec.state === 'configured') {
        try { dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: rts, data: b.subarray(1) })); } catch (e) {}
        rts += 40000;
      } else if (b[0] === T_PCM && b.length % 2 === 1) {
        const n = (b.length - 1) / 2, f = new Float32Array(n), dv = new DataView(b.buffer, b.byteOffset + 1, n * 2);
        for (let i = 0; i < n; i++) f[i] = dv.getInt16(2 * i, true) / 32768;
        play(f, PCM_RATE);
      }
    },
    mute(on) { muted = !!on; },
    setTrack,
    resume() { if (ac.state === 'suspended') ac.resume().catch(() => {}); },
    stop() {
      stopped = true;
      try { proc && proc.disconnect(); src && src.disconnect(); } catch (e) {}
      try { enc && enc.state !== 'closed' && enc.close(); } catch (e) {}
      try { dec && dec.state !== 'closed' && dec.close(); } catch (e) {}
      ac.close().catch(() => {});
    },
  };
}
