// A voice message or a sound file heard at the ear (2.4.1), on a phone with an earpiece and a proximity sensor.
// While one plays on the speaker the phone watches its sensor; raised to the ear, the sound is handed to the phone's own
// player, which goes on from the earpiece (a little before where it was) while the screen goes off. Taken away from
// the ear: paused, the screen comes back; put back: it goes on. A tap on Play takes it back to the speaker from where it
// is. Nothing of this on a computer, with a headset on, or during a call (the phone says no).
//
// The page's player element stays the one that is drawn: paused while the phone plays, its time follows the phone's,
// and it ends when the phone's sound ends (so the next voice message follows, as on the speaker).
//
// 2.4.2: "near" is only what the sensor said while it was watched. Once the phone lets it go (the sound ended, taken
// back, stopped) it is forgotten, so a tap later plays on the speaker and never waits silently for an ear that is not
// there. And if the phone, given the sound, says it is not at the ear after all, the sound comes back to the speaker.

const MAX = 30e6;            // bytes handed over at most (a voice message is far less; a long sound file plays on)

export function initEar({ native, inCall }) {
  const E = native && native.ear;
  const st = { el: null, watching: false, near: false, handed: null, failed: new WeakSet(), off: 0, taking: false };
  const api = { hook: () => {}, takeBack: async () => {}, state: st };
  if (!E) return api;

  const watch = async on => {
    if (on === st.watching) return;
    st.watching = on;
    if (!on) st.near = false;
    const ok = await E.watch(on).catch(() => false);
    if (on && !ok) st.watching = false;
  };

  const srcOf = async el => {
    const u = el.currentSrc || el.src || '';
    if (!u) return null;
    try { const p = new URL(u, location.href); if (p.origin === location.origin && /^\/__media\/[0-9a-f]{24}$/.test(p.pathname)) return p.pathname; } catch (e) { return null; }
    // a sound kept in the app (a voice message, or one this device sent): its bytes, from where the app keeps them (the
    // page's rules allow no fetch of a blob: address)
    if (!u.startsWith('blob:') || !el.earBlob) return null;
    const b = await Promise.resolve().then(el.earBlob).catch(() => null);
    if (!b || b.size > MAX) return null;
    const buf = new Uint8Array(await b.arrayBuffer());
    let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return 'b64:' + btoa(s);
  };

  async function handOver(el) {
    if (st.handed || st.failed.has(el) || inCall()) return;
    st.handed = el; st.handAt = Date.now();
    st.taking = true; el.pause(); st.taking = false;
    const at = Math.max(0, (el.currentTime || 0) - 1.5);       // a little before: the first words are not lost on the way
    const src = await srcOf(el);
    const ok = src && st.handed === el && await E.play(src, at, el.playbackRate || 1).catch(() => false);
    if (ok) return;
    if (st.handed === el) st.handed = null;
    st.failed.add(el);                                          // it plays on the speaker, as before
    el.play().catch(() => {});
  }

  /** Back from the phone's player to the page's one, where the phone was. */
  api.takeBack = async () => {
    const el = st.handed;
    if (!el) return;
    st.handed = null; st.watching = false; st.near = false;   // the phone lets its sensor go with its player
    const t = await E.stop().catch(() => -1);
    if (t >= 0 && Number.isFinite(t)) try { el.currentTime = t; } catch (e) {}
  };

  E.on((ev, m) => {
    const el = st.handed;
    if (ev === 'ear') {
      st.near = !!m.near;
      if (st.near && !st.handed && st.el && !st.el.paused && !st.el.ended) handOver(st.el);
      return;
    }
    if (!el) return;
    if (ev === 'earpaused' && Date.now() - (st.handAt || 0) < 1500 && !st.near) {
      // given the sound but not at the ear (the sensor said otherwise): back on the speaker at once, not silence
      api.takeBack().then(() => { if (!inCall()) { st.el = el; el.play().catch(() => {}); } });
      return;
    }
    if ((ev === 'earpos' || ev === 'earpaused') && Number.isFinite(m.t)) { try { el.currentTime = m.t; } catch (e) {} return; }
    if (ev === 'earend') { st.handed = null; st.watching = false; st.near = false; try { el.currentTime = el.duration || el.currentTime; } catch (e) {} el.dispatchEvent(new Event('ended')); return; }
    if (ev === 'earstop') { st.handed = null; st.watching = false; st.near = false; return; }
    if (ev === 'earerr') { st.handed = null; st.watching = false; st.near = false; st.failed.add(el); return; }
  });

  /** A sound of the chats: watched while it plays. */
  api.hook = (el, blob) => {
    if (!el) return;
    if (blob) el.earBlob = blob;
    if (el.earHooked) return;
    el.earHooked = true;
    el.addEventListener('play', () => {
      if (st.taking) return;
      clearTimeout(st.off);
      if (st.handed) { api.takeBack().then(() => { if (!inCall() && st.el === el && !el.paused) watch(true); }); st.el = el; return; }
      st.el = el;
      if (inCall()) return;
      if (st.near && !st.failed.has(el)) { handOver(el); return; }
      watch(true);
    });
    const done = () => {
      if (st.taking || st.handed) return;
      if (st.el !== el) return;
      clearTimeout(st.off);
      st.off = setTimeout(() => { if (!st.handed && (!st.el || st.el.paused)) { st.el = null; watch(false); } }, 1500);
    };
    el.addEventListener('pause', done);
    el.addEventListener('ended', done);
  };
  return api;
}
