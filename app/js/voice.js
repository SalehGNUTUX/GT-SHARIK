// The microphone, and how clean the voice is. Chosen in Settings → Sounds and kept on this device only (another device
// has other microphones). Used by calls, group calls, games' voice and voice messages.

const MIC = 'sharik.dev.mic', CLEAN = 'sharik.dev.voiceClean', MSG = 'sharik.dev.msgClean', DIRECT = 'sharik.dev.voiceDirect', NEXT = 'sharik.dev.voiceNext';
export const CLEAN_LEVELS = ['off', 'std', 'strong'];
export const voiceClean = () => { const v = localStorage.getItem(CLEAN); return CLEAN_LEVELS.includes(v) ? v : 'strong'; };      // on unless turned off
export const setVoiceClean = v => { if (CLEAN_LEVELS.includes(v)) { localStorage.setItem(CLEAN, v); if (v !== 'off') localStorage.setItem(CLEAN + 'On', v); } };
/** Voice messages have a choice of their own (2.1.2): cleaned unless turned off, in Settings or by holding the microphone button. */
export const msgClean = () => localStorage.getItem(MSG) !== 'off';
export const setMsgClean = on => localStorage.setItem(MSG, on ? 'on' : 'off');
/** Sent as soon as the recording ends (as always), or heard first, then sent or deleted (2.2). */
export const sendDirect = () => localStorage.getItem(DIRECT) !== 'off';
export const setSendDirect = on => localStorage.setItem(DIRECT, on ? 'on' : 'off');
/** A voice message heard to its end: the next one of the chat plays by itself, unless turned off (2.3). */
export const playNext = () => localStorage.getItem(NEXT) !== 'off';
export const setPlayNext = on => localStorage.setItem(NEXT, on ? 'on' : 'off');
/** The call screen's switch (2.1.1): off, or back to the level last chosen (strong at first). */
export const toggleVoiceClean = () => { const on = voiceClean() === 'off'; const back = localStorage.getItem(CLEAN + 'On'); setVoiceClean(on ? (CLEAN_LEVELS.includes(back) && back !== 'off' ? back : 'strong') : 'off'); return on; };

/** Opens the microphone again with the cleaning now chosen and gives the new track to swap(track), in a live call.
 *  The old one is closed first (many phones cannot open the microphone twice). → the new track, or null. */
export async function reopenMic(local, swap) {
  const old = local.getAudioTracks()[0];
  const was = old ? old.enabled : true;
  if (old) { old.stop(); local.removeTrack(old); }
  let tr = null;
  try { tr = (await micStream()).getAudioTracks()[0] || null; } catch (e) { tr = null; }
  if (tr) { tr.enabled = was; local.addTrack(tr); }
  await swap(tr);
  return tr;
}
export const micId = () => localStorage.getItem(MIC) || '';
export const setMic = id => { if (id) localStorage.setItem(MIC, String(id).slice(0, 200)); else localStorage.removeItem(MIC); };

// "Monitor of …": the computer's own sound sent back in, not a microphone. A computer whose sound card is set to output
// only (Linux) has nothing else, and its default "microphone" is then this: the other side hears the computer, not you.
const echo = d => /monitor/i.test(d.label || '');
const meta = d => d.deviceId === 'default' || d.deviceId === 'communications';

/** The real microphones (named once the app may use one). */
export async function mics() {
  try { return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && !meta(d) && !echo(d)); }
  catch (e) { return []; }
}

/** What to ask for: the chosen microphone while it is there, never the computer's own sound. Throws NoRealMic when there is none.
 *  echo: a voice message not cleaned is recorded as it sounds, unless a call is going on (the other side would be in it). */
export async function micConstraints(level = voiceClean(), echoOn = true) {
  // the echo canceller is not part of the cleaning: without it the other side hears their own voice come back (2.1.2)
  const c = level !== 'off', o = { echoCancellation: c || echoOn, noiseSuppression: c, autoGainControl: c };
  let all = [];
  try { all = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput'); } catch (e) {}
  if (!all.some(d => d.label)) return o;                // not named yet: the first use asks for the default
  const real = all.filter(d => !meta(d) && !echo(d));
  if (!real.length) { const e = new Error('no microphone'); e.name = 'NoRealMic'; throw e; }
  const mine = real.find(d => d.deviceId === micId());
  if (mine) return { ...o, deviceId: { exact: mine.deviceId } };
  // the default one, unless it is the computer's own sound
  const def = all.find(d => d.deviceId === 'default'), under = def && all.find(d => !meta(d) && d.groupId === def.groupId && d.groupId);
  if (def && !echo(def) && !(under && echo(under))) return o;
  return { ...o, deviceId: { exact: real[0].deviceId } };
}

/** An open microphone, cleaned as chosen. Its track's stop() lets everything go. */
export async function micStream() {
  const s = await navigator.mediaDevices.getUserMedia({ audio: await micConstraints() });
  return voiceClean() === 'strong' ? deeper(s) : s;
}

const AHEAD = 0.15;
/** The microphone for a voice message. Nobody waits for it live, so the sound runs a little late through the cleaning:
 *  the gate is open before a word begins and its first letter is never cut. inCall: a call is going on.
 *  → { stream, tail }: tail ms still to come when the recording is stopped. */
export async function messageMic(inCall = false) {
  const on = msgClean(), s = await navigator.mediaDevices.getUserMedia({ audio: await micConstraints(on ? 'strong' : 'off', inCall) });
  const stream = on ? deeper(s, AHEAD) : s;
  return { stream, tail: stream === s ? 0 : AHEAD * 1000 + 40 };
}

/**
 * The strong cleaning, on top of the browser's own: the hum under the voice and the hiss above it are cut, and the quiet
 * between words (a fan, the street) is lowered instead of sent. The voice is not made louder here: the browser already
 * evens it, and a compressor (until 2.1.1) also raised, by some 10 dB, the little echo the canceller leaves.
 */
function deeper(s, ahead = 0) {
  let ctx;
  try { ctx = new AudioContext(); } catch (e) { return s; }
  const inTrack = s.getAudioTracks()[0];
  const src = ctx.createMediaStreamSource(s);
  const low = ctx.createBiquadFilter(); low.type = 'highpass'; low.frequency.value = 90;
  const high = ctx.createBiquadFilter(); high.type = 'lowpass'; high.frequency.value = 7600;
  const gate = ctx.createGain();
  const ear = ctx.createAnalyser(); ear.fftSize = 512;
  const out = ctx.createMediaStreamDestination();
  src.connect(low); low.connect(high); high.connect(ear); gate.connect(out);
  if (ahead) { const late = ctx.createDelay(1); late.delayTime.value = ahead; high.connect(late); late.connect(gate); } else high.connect(gate);
  const buf = new Float32Array(ear.fftSize);
  const hold = 12 + Math.ceil(ahead * 50);
  let floor = 0.004, open = 0;
  const timer = setInterval(() => {
    ear.getFloatTimeDomainData(buf);
    let sum = 0; for (const x of buf) sum += x * x;
    const rms = Math.sqrt(sum / buf.length);
    // the room's own level, learnt slowly from the quiet moments
    if (rms < floor * 2.5) floor = floor * 0.98 + rms * 0.02;
    if (rms > Math.max(floor * 3, 0.006)) open = hold;    // a voice: open for about a quarter of a second after it
    const want = open > 0 ? 1 : 0.08; if (open > 0) open--;
    gate.gain.setTargetAtTime(want, ctx.currentTime, want === 1 ? 0.01 : 0.08);
  }, 20);
  const track = out.stream.getAudioTracks()[0];
  const stop = track.stop.bind(track);
  track.stop = () => { clearInterval(timer); stop(); inTrack.stop(); ctx.close().catch(() => {}); };
  inTrack.addEventListener('ended', () => track.stop());
  return new MediaStream([track]);
}

/** The level of a microphone, 0 to 1, given to fn about 20 times a second; → stop(). For the test in Settings. */
export function meter(stream, fn) {
  const ctx = new AudioContext(), ear = ctx.createAnalyser(); ear.fftSize = 512;
  ctx.createMediaStreamSource(stream).connect(ear);
  const buf = new Float32Array(ear.fftSize);
  const timer = setInterval(() => { ear.getFloatTimeDomainData(buf); let p = 0; for (const x of buf) p = Math.max(p, Math.abs(x)); fn(Math.min(1, p * 1.6)); }, 50);
  return () => { clearInterval(timer); ctx.close().catch(() => {}); };
}
