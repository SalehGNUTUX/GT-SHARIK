// Video over the app's own encrypted channel, for calls over the internet by key (WebRTC cannot find its way there
// without STUN/TURN servers, and the project uses none). The camera is read about 15 times a second, compressed
// with VP8 by the browser engine (WebCodecs), and sent as pieces through the same channel as the messages: encrypted
// and authenticated end to end, nothing else on the way can read or change them.
//
// The pace follows the link: the other side confirms each picture, and a new one is taken only while few are
// unconfirmed. On a slow link fewer pictures go, and the quality steps down; on a good one it steps back up.
// What comes in is checked before use: only known kinds of pieces, a size limit, a size limit for the picture.

const T_KEY = 1, T_DELTA = 2, T_ACK = 3, T_WANTKEY = 4;
const MAX_PIECE = 400 * 1024;
const MAX_W = 640, MAX_H = 640;                  // what is sent: at most 640 on the long side
const SHOW_MAX = 1920;                           // what is accepted for showing
const FPS = 15, IN_FLIGHT = 3, KEY_EVERY = 4000;
const RATE_MIN = 120e3, RATE_MAX = 900e3, RATE_START = 450e3;

export const canVideoRelay = () => typeof VideoEncoder === 'function' && typeof VideoDecoder === 'function' && typeof VideoFrame === 'function'
  && typeof EncodedVideoChunk === 'function' && typeof HTMLCanvasElement !== 'undefined' && typeof HTMLCanvasElement.prototype.captureStream === 'function';

const u32 = (b, o) => (b[o] << 24 | b[o + 1] << 16 | b[o + 2] << 8 | b[o + 3]) >>> 0;
const put32 = (b, o, v) => { b[o] = v >>> 24; b[o + 1] = v >>> 16 & 255; b[o + 2] = v >>> 8 & 255; b[o + 3] = v & 255; };

/**
 * getTrack(): this side's camera track now (or null: nothing is sent). send(bytes): a piece to the other side.
 * onPicture(on): whether pictures are arriving (to show them or the person's photo).
 * Returns {stream (the other side's video, to show), push(bytes), keyframe(), stop()}.
 */
export function relayVideo(getTrack, send, onPicture) {
  let stopped = false;

  // ---------------------------------------------------------------- out: camera → pieces
  let enc = null, encW = 0, encH = 0, rate = RATE_START, seq = 0, acked = 0, wantKey = true, lastKey = 0;
  let sent = 0, skipped = 0, tsBase = performance.now();
  const vid = document.createElement('video'); vid.muted = true; vid.playsInline = true;
  const grab = document.createElement('canvas'), gctx = grab.getContext('2d', { alpha: false });
  let curTrack = null, encFails = 0;          // a device that cannot compress video stops trying after a few failures

  const makeEnc = (w, h) => {
    try { enc && enc.state !== 'closed' && enc.close(); } catch (e) {}
    enc = new VideoEncoder({
      output: (chunk) => {
        if (stopped) return;
        const b = new Uint8Array(9 + chunk.byteLength);
        b[0] = chunk.type === 'key' ? T_KEY : T_DELTA; put32(b, 1, ++seq); put32(b, 5, Math.round(chunk.timestamp / 1000) >>> 0);
        chunk.copyTo(b.subarray(9));
        if (b.length <= MAX_PIECE) { send(b); sent++; } else wantKey = true;
      },
      error: () => { enc = null; wantKey = true; encFails++; },
    });
    enc.configure({ codec: 'vp8', width: w, height: h, bitrate: Math.round(rate), framerate: FPS, latencyMode: 'realtime' });
    encW = w; encH = h; wantKey = true;
  };

  const tick = () => {
    if (stopped || encFails > 3) return;
    const tr = getTrack();
    if (tr !== curTrack) { curTrack = tr; vid.srcObject = tr ? new MediaStream([tr]) : null; if (tr) vid.play().catch(() => {}); wantKey = true; }
    if (!tr || tr.readyState !== 'live' || !tr.enabled || vid.readyState < 2 || !vid.videoWidth) return;
    // the link is busy: this picture is left out (nothing encoded, so nothing breaks on the other side)
    if (seq - acked >= IN_FLIGHT || (enc && enc.encodeQueueSize > 1)) { skipped++; return; }
    const k = Math.min(1, MAX_W / Math.max(vid.videoWidth, vid.videoHeight));
    const w = Math.max(2, Math.round(vid.videoWidth * k / 2) * 2), h = Math.max(2, Math.round(vid.videoHeight * k / 2) * 2);
    try {
      if (!enc || enc.state === 'closed' || w !== encW || h !== encH) makeEnc(w, h);
      if (grab.width !== w || grab.height !== h) { grab.width = w; grab.height = h; }
      gctx.drawImage(vid, 0, 0, w, h);
      const f = new VideoFrame(grab, { timestamp: Math.round((performance.now() - tsBase) * 1000) });
      const key = wantKey || performance.now() - lastKey > KEY_EVERY;
      if (key) { wantKey = false; lastKey = performance.now(); }
      enc.encode(f, { keyFrame: key });
      f.close();
    } catch (e) { enc = null; wantKey = true; encFails++; }
  };
  const timer = setInterval(tick, Math.round(1000 / FPS));

  // every two seconds: many pictures left out → less quality; none → a little more
  const adapt = setInterval(() => {
    if (stopped || !enc || enc.state !== 'configured') { sent = skipped = 0; return; }
    const all = sent + skipped;
    let next = rate;
    if (all > 4 && skipped / all > 0.3) next = Math.max(RATE_MIN, rate * 0.7);
    else if (all > 4 && skipped / all < 0.05) next = Math.min(RATE_MAX, rate * 1.15);
    sent = skipped = 0;
    if (Math.abs(next - rate) / rate > 0.05) { rate = next; try { makeEnc(encW, encH); } catch (e) { enc = null; } }
  }, 2000);

  // ---------------------------------------------------------------- in: pieces → picture
  const show = document.createElement('canvas'); show.width = 2; show.height = 2;
  const sctx = show.getContext('2d', { alpha: false });
  const stream = show.captureStream(FPS);
  let dec = null, needKey = true, lastPic = 0, picOn = false, lastAsk = 0, lastSeq = 0;
  const makeDec = () => {
    try { dec && dec.state !== 'closed' && dec.close(); } catch (e) {}
    dec = new VideoDecoder({
      output: (fr) => {
        try {
          const w = fr.displayWidth, h = fr.displayHeight;
          if (!stopped && w > 0 && h > 0 && w <= SHOW_MAX && h <= SHOW_MAX) {
            if (show.width !== w || show.height !== h) { show.width = w; show.height = h; }
            sctx.drawImage(fr, 0, 0, w, h);
            lastPic = Date.now();
            if (!picOn) { picOn = true; onPicture(true); }
          }
        } finally { fr.close(); }
      },
      error: () => { dec = null; needKey = true; askKey(); },
    });
    dec.configure({ codec: 'vp8', optimizeForLatency: true });
  };
  const askKey = () => { if (Date.now() - lastAsk > 500) { lastAsk = Date.now(); send(new Uint8Array([T_WANTKEY])); } };
  const watch = setInterval(() => { if (picOn && Date.now() - lastPic > 2500) { picOn = false; onPicture(false); } }, 500);

  return {
    stream,
    /** A piece from the other side (already decrypted and checked to come from the person in this call). */
    push(b) {
      if (stopped || !(b instanceof Uint8Array) || !b.length || b.length > MAX_PIECE) return;
      const t = b[0];
      if (t === T_ACK && b.length === 5) { const n = u32(b, 1); if (n > acked && n <= seq) acked = n; return; }
      if (t === T_WANTKEY && b.length === 1) { wantKey = true; return; }
      if ((t !== T_KEY && t !== T_DELTA) || b.length < 10) return;
      const n = u32(b, 1), ts = u32(b, 5);
      const ack = new Uint8Array(5); ack[0] = T_ACK; put32(ack, 1, n); send(ack);       // confirmed even when not shown: the pace stays right
      const gap = n !== lastSeq + 1; lastSeq = n;
      if (t === T_DELTA && (needKey || gap)) { needKey = true; askKey(); return; }
      try {
        if (!dec || dec.state === 'closed') makeDec();
        if (dec.decodeQueueSize > 4) { needKey = true; askKey(); return; }              // falling behind: start again from the next full picture
        dec.decode(new EncodedVideoChunk({ type: t === T_KEY ? 'key' : 'delta', timestamp: ts * 1000, data: b.subarray(9) }));
        if (t === T_KEY) needKey = false;
      } catch (e) { needKey = true; dec = null; askKey(); }
    },
    keyframe() { wantKey = true; },
    stop() {
      stopped = true;
      clearInterval(timer); clearInterval(adapt); clearInterval(watch);
      try { enc && enc.state !== 'closed' && enc.close(); } catch (e) {}
      try { dec && dec.state !== 'closed' && dec.close(); } catch (e) {}
      vid.srcObject = null;
      stream.getTracks().forEach(t => t.stop());
    },
  };
}
