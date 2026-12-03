// Voice and video calls with WebRTC, local network only: no STUN/TURN servers at all.
// The offer/answer (which carry the DTLS fingerprints that protect the media) travel inside the encrypted,
// authenticated channel of core.js, so nobody can step into the middle of a call.
import { randomId } from './crypto.js';

const RING_TIMEOUT = 45000;
const CID_RE = /^[0-9a-f]{24}$/;

export class Calls {
  constructor(core) {
    this.core = core;
    this.call = null;                  // the current call
    this.handlers = {};
    core.on('signal', (from, m) => this._signal(from, m));
    core.on('conn-lost', id => { if (this.call && this.call.peer === id) this._finish(this.call.connected ? 'done' : 'failed'); });
  }
  on(ev, fn) { (this.handlers[ev] ||= []).push(fn); }
  emit(ev, ...a) { for (const f of this.handlers[ev] || []) f(...a); }
  _state() { this.emit('state', this.call ? { ...this.call } : null); }

  async start(peer, video) {
    if (this.call) return 'busy';
    if (!this.core.isOnline(peer)) return 'offline';
    const c = this.call = { cid: randomId(), peer, video, dir: 'out', step: 'calling', ts: Date.now(), muted: false, camOff: false };
    this._state();
    try { c.local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: video ? { width: { ideal: 1280 }, height: { ideal: 720 } } : false }); }
    catch (e) { this.call = null; this._state(); return 'no-media'; }
    if (this.call !== c) { stop(c.local); return 'cancelled'; }
    this.emit('local', c.local);
    this.core.sendTo(peer, { t: 'call', cid: c.cid, video: !!video });
    c.timer = setTimeout(() => { if (this.call === c && !c.connected) { this.core.sendTo(peer, { t: 'call-end', cid: c.cid }); this._finish('noanswer'); } }, RING_TIMEOUT);
    return 'ok';
  }

  async accept() {
    const c = this.call;
    if (!c || c.dir !== 'in' || c.step !== 'ringing') return;
    c.step = 'connecting'; this._state();
    try { c.local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: c.video ? { width: { ideal: 1280 }, height: { ideal: 720 } } : false }); }
    catch (e) { this.core.sendTo(c.peer, { t: 'call-no', cid: c.cid }); this._finish('failed', 'no-media'); return; }
    if (this.call !== c) { stop(c.local); return; }
    this.emit('local', c.local);
    this._pc(c);
    this.core.sendTo(c.peer, { t: 'call-ok', cid: c.cid });
  }

  decline() { const c = this.call; if (!c) return; this.core.sendTo(c.peer, { t: 'call-no', cid: c.cid }); this._finish('declined'); }
  hangup() { const c = this.call; if (!c) return; this.core.sendTo(c.peer, { t: 'call-end', cid: c.cid }); this._finish(c.connected ? 'done' : (c.dir === 'out' ? 'cancelled' : 'declined')); }

  toggleMute() { const c = this.call; if (!c || !c.local) return; c.muted = !c.muted; c.local.getAudioTracks().forEach(t => { t.enabled = !c.muted; }); this._state(); }
  toggleCam() { const c = this.call; if (!c || !c.local || !c.video) return; c.camOff = !c.camOff; c.local.getVideoTracks().forEach(t => { t.enabled = !c.camOff; }); this._state(); }

  _pc(c) {
    const pc = c.pc = new RTCPeerConnection({ iceServers: [], bundlePolicy: 'max-bundle', rtcpMuxPolicy: 'require' });
    c.pendingIce = [];
    for (const t of c.local.getTracks()) pc.addTrack(t, c.local);
    pc.onicecandidate = e => { if (e.candidate && this.call === c) this.core.sendTo(c.peer, { t: 'call-ice', cid: c.cid, c: e.candidate.toJSON() }); };
    pc.ontrack = e => { c.remote = e.streams[0] || new MediaStream([e.track]); this.emit('remote', c.remote); };
    pc.onconnectionstatechange = () => {
      if (this.call !== c) return;
      if (pc.connectionState === 'connected' && !c.connected) { c.connected = true; c.since = Date.now(); c.step = 'live'; clearTimeout(c.timer); this._state(); }
      if (pc.connectionState === 'failed') { this.core.sendTo(c.peer, { t: 'call-end', cid: c.cid }); this._finish(c.connected ? 'done' : 'failed'); }
      if (pc.connectionState === 'disconnected') { clearTimeout(c.dropTimer); c.dropTimer = setTimeout(() => { if (this.call === c && pc.connectionState !== 'connected') this._finish(c.connected ? 'done' : 'failed'); }, 8000); }
    };
    return pc;
  }

  async _signal(from, m) {
    if (!CID_RE.test(m.cid || '')) return;
    const c = this.call;
    if (m.t === 'call') {
      if (c) { if (c.cid !== m.cid) this.core.sendTo(from, { t: 'call-busy', cid: m.cid }); return; }
      const n = this.call = { cid: m.cid, peer: from, video: !!m.video, dir: 'in', step: 'ringing', ts: Date.now(), muted: false, camOff: false };
      n.timer = setTimeout(() => { if (this.call === n && n.step === 'ringing') this._finish('missed'); }, RING_TIMEOUT + 5000);
      this._state();
      this.emit('incoming', n);
      return;
    }
    if (!c || c.cid !== m.cid || c.peer !== from) return;
    try {
      switch (m.t) {
        case 'call-ok': {
          if (c.dir !== 'out' || c.pc) return;
          c.step = 'connecting'; this._state();
          const pc = this._pc(c);
          await pc.setLocalDescription(await pc.createOffer());
          this.core.sendTo(from, { t: 'call-sdp', cid: c.cid, d: { type: pc.localDescription.type, sdp: pc.localDescription.sdp } });
          break;
        }
        case 'call-sdp': {
          if (!c.pc || !m.d || !['offer', 'answer'].includes(m.d.type) || typeof m.d.sdp !== 'string' || m.d.sdp.length > 20000) return;
          if (m.d.type === 'offer' && c.dir !== 'in') return;
          if (m.d.type === 'answer' && c.dir !== 'out') return;
          await c.pc.setRemoteDescription(m.d);
          for (const ic of c.pendingIce.splice(0)) await c.pc.addIceCandidate(ic).catch(() => {});
          if (m.d.type === 'offer') {
            await c.pc.setLocalDescription(await c.pc.createAnswer());
            this.core.sendTo(from, { t: 'call-sdp', cid: c.cid, d: { type: c.pc.localDescription.type, sdp: c.pc.localDescription.sdp } });
          }
          break;
        }
        case 'call-ice': {
          if (!c.pc || !m.c || typeof m.c.candidate !== 'string' || m.c.candidate.length > 1000) return;
          if (!c.pc.remoteDescription) c.pendingIce.push(m.c); else await c.pc.addIceCandidate(m.c).catch(() => {});
          break;
        }
        case 'call-no': this._finish(c.dir === 'out' ? 'declined' : 'failed'); break;
        case 'call-busy': this._finish('busy'); break;
        case 'call-end': this._finish(c.connected ? 'done' : (c.dir === 'in' ? 'missed' : 'failed')); break;
      }
    } catch (e) { console.error(e); this.core.sendTo(from, { t: 'call-end', cid: c.cid }); this._finish('failed'); }
  }

  _finish(status, why) {
    const c = this.call;
    if (!c) return;
    this.call = null;
    clearTimeout(c.timer); clearTimeout(c.dropTimer);
    try { c.pc && c.pc.close(); } catch (e) {}
    stop(c.local);
    const dur = c.since ? Math.round((Date.now() - c.since) / 1000) : 0;
    this.core.logCall(c.peer, { dir: c.dir, video: c.video, status, dur, ts: c.ts });
    this.emit('ended', { ...c, status, why, dur });
    this._state();
  }
}

function stop(s) { if (s) s.getTracks().forEach(t => t.stop()); }
