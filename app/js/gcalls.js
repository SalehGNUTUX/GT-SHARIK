// Group calls: every participant talks to every other one directly (a "mesh" of WebRTC connections), on the
// local network only, with no server. Fine for a family: up to 8 people.
//
// How it goes: whoever starts the call is its first participant and tells the group's online members (gcall-inv).
// Someone joining tells every online member (gcall-join); those already in the call answer (gcall-here), and the
// newcomer opens one connection to each of them (it makes the offer). Leaving says goodbye to each (gcall-bye).
// Offers, answers and network candidates travel inside the encrypted, authenticated channel of core.js, like the
// two-person calls, so nobody can step into the middle.
import { randomId } from './crypto.js';
import { micStream, toggleVoiceClean, reopenMic } from './voice.js';

const CID_RE = /^[0-9a-f]{24}$/, GRP_RE = /^g:[0-9a-f]{24}$/;
const MAX = 8, RING = 45000, ALONE = 90000;
const CAM = facing => ({ width: { ideal: 640 }, height: { ideal: 480 }, facingMode: facing });

export class GroupCalls {
  constructor(core) {
    this.core = core;
    this.call = null;                  // the call this device is in (or is being invited to)
    this.active = new Map();           // group → { cid, from, at }: calls going on in my groups (to join later)
    this.handlers = {};
    this.isBusy = () => false;         // set by the screen: a two-person call is going on
    core.on('gsignal', (from, m) => this._signal(from, m).catch(e => console.error(e)));
    core.on('conn-lost', id => { const c = this.call; if (c && c.peers.has(id)) this._drop(id); });
  }
  on(ev, fn) { (this.handlers[ev] ||= []).push(fn); }
  emit(ev, ...a) { for (const f of this.handlers[ev] || []) f(...a); }
  _state() {
    const c = this.call;
    this.emit('state', c ? { cid: c.cid, grp: c.grp, step: c.step, since: c.since, muted: c.muted, cam: c.cam, facing: c.facing, light: c.light, speaker: c.speaker, from: c.from,
      peers: [...c.peers.values()].map(p => ({ id: p.id, state: p.pc ? p.pc.connectionState : 'new', cam: p.cam, stream: p.stream })) } : null);
  }
  _members(grp) { const g = this.core.groups.get(grp); return g && !g.closed && !g.removed ? g.members.filter(id => id !== this.core.myId) : []; }
  _send(id, o) { this.core.sendTo(id, { ...o, cid: this.call.cid }); }

  /** Start a call in a group, or join the one going on there. */
  async start(grp, video = false) {
    if (this.call || this.isBusy()) return 'busy';
    if (!this._members(grp).some(id => this.core.isOnline(id))) return 'offline';
    const known = this.active.get(grp);
    if (known && Date.now() - known.at < 6 * 3600e3) return this.join(grp, known.cid);
    const c = this.call = this._fresh(randomId(), grp, 'live');
    c.since = Date.now();
    await this._media(c, video);
    this.active.set(grp, { cid: c.cid, from: this.core.myId, at: Date.now() });
    for (const id of this._members(grp)) if (this.core.isOnline(id)) this._send(id, { t: 'gcall-inv', grp });
    this._alone();
    this._state();
    return 'ok';
  }

  /** Join (after an invitation, or a call already going on). */
  async join(grp, cid) {
    const c0 = this.call;
    if (c0 && !(c0.step === 'ringing' && c0.cid === cid)) return 'busy';
    const c = this.call = c0 || this._fresh(cid, grp, 'live');
    clearTimeout(c.ringTimer);
    c.step = 'live'; c.since = Date.now();
    this._state();
    await this._media(c, false);
    if (this.call !== c) { stop(c.local); return 'cancelled'; }
    for (const id of this._members(grp)) if (this.core.isOnline(id)) this._send(id, { t: 'gcall-join', grp });
    this._alone();
    this._state();
    return 'ok';
  }

  decline() { const c = this.call; if (!c || c.step !== 'ringing') return; this.call = null; clearTimeout(c.ringTimer); this._state(); }

  hangup() {
    const c = this.call; if (!c) return;
    if (c.step === 'live') for (const id of c.peers.keys()) this._send(id, { t: 'gcall-bye' });
    this._end();
  }

  /** The voice cleaning on or off during the call (2.1.1): the microphone is opened again, sent to everyone. */
  async toggleClean() {
    const c = this.call;
    if (!c || !c.local || c.busyClean) return;
    toggleVoiceClean();
    c.busyClean = true; this._state();
    try {
      await reopenMic(c.local, async tr => {
        if (this.call !== c) { if (tr) tr.stop(); return; }
        for (const p of c.peers.values()) if (p.aTx) await p.aTx.sender.replaceTrack(tr).catch(() => {});
      });
    } finally { c.busyClean = false; }
    if (this.call === c) { this.emit('local', c.local); this._state(); }
  }
  toggleMute() { const c = this.call; if (!c || !c.local) return; c.muted = !c.muted; c.local.getAudioTracks().forEach(t => { t.enabled = !c.muted; }); this._state(); }
  toggleSpeaker() { const c = this.call; if (!c) return; c.speaker = !c.speaker; this._state(); }

  /** Camera on/off: the same video line of every connection gets the camera (or nothing). */
  async toggleCam() {
    const c = this.call; if (!c || c.step !== 'live') return;
    if (c.cam) {
      c.cam = false; c.light = false;
      c.local.getVideoTracks().forEach(t => { t.stop(); c.local.removeTrack(t); });
      for (const p of c.peers.values()) if (p.vTx) await p.vTx.sender.replaceTrack(null).catch(() => {});
    } else {
      let tr;
      try { tr = (await navigator.mediaDevices.getUserMedia({ video: CAM(c.facing) })).getVideoTracks()[0]; } catch (e) { this.emit('notice', 'no-cam'); return; }
      if (this.call !== c) { tr.stop(); return; }
      c.local.addTrack(tr); c.cam = true;
      for (const p of c.peers.values()) if (p.vTx) await p.vTx.sender.replaceTrack(tr).catch(() => {});
    }
    for (const id of c.peers.keys()) this._send(id, { t: 'gcall-cam', on: c.cam });
    this.emit('local', c.local); this._state();
  }

  async switchCam() {
    const c = this.call; if (!c || !c.cam) return;
    const want = c.facing === 'user' ? 'environment' : 'user';
    const old = c.local.getVideoTracks()[0];
    if (old) { old.stop(); c.local.removeTrack(old); }
    let tr = null;
    try { tr = (await navigator.mediaDevices.getUserMedia({ video: { ...CAM(want), facingMode: { exact: want } } })).getVideoTracks()[0]; }
    catch (e) { try { tr = (await navigator.mediaDevices.getUserMedia({ video: CAM(c.facing) })).getVideoTracks()[0]; } catch (e2) { tr = null; } }
    if (this.call !== c) { if (tr) tr.stop(); return; }
    if (tr) { c.local.addTrack(tr); c.facing = (tr.getSettings().facingMode) || want; } else c.cam = false;
    for (const p of c.peers.values()) if (p.vTx) await p.vTx.sender.replaceTrack(tr).catch(() => {});
    if (c.light) await setTorch(c, true).catch(() => {});
    this.emit('local', c.local); this._state();
  }

  /** The light: the back camera's torch, or (front camera) the screen lit white. */
  async toggleLight() {
    const c = this.call; if (!c || !c.cam) return;
    c.light = !c.light;
    if (!(await setTorch(c, c.light).catch(() => false)) && c.light && c.facing !== 'user') { c.light = false; this.emit('notice', 'no-torch'); }
    this._state();
  }

  // ------------------------------------------------------------------ inside
  _fresh(cid, grp, step) { return { cid, grp, step, peers: new Map(), muted: false, cam: false, facing: 'user', light: false, speaker: true, local: null }; }

  async _media(c, video) {
    c.local = new MediaStream();
    try { (await micStream()).getAudioTracks().forEach(t => c.local.addTrack(t)); } catch (e) { this.emit('notice', e.name === 'NoRealMic' ? 'no-mic-real' : 'no-mic'); }
    if (video) { try { (await navigator.mediaDevices.getUserMedia({ video: CAM(c.facing) })).getVideoTracks().forEach(t => c.local.addTrack(t)); c.cam = true; } catch (e) { this.emit('notice', 'no-cam'); } }
    this.emit('local', c.local);
  }

  /** Alone in the call for a while: it ends by itself. */
  _alone() {
    const c = this.call; if (!c) return;
    clearTimeout(c.aloneTimer);
    c.aloneTimer = setTimeout(() => { if (this.call === c && ![...c.peers.values()].some(p => p.pc && p.pc.connectionState === 'connected')) this.hangup(); }, ALONE);
  }

  _peer(c, id, offerer) {
    const old = c.peers.get(id);
    if (old) { try { old.pc.close(); } catch (e) {} }
    const pc = new RTCPeerConnection({ iceServers: [], bundlePolicy: 'max-bundle', rtcpMuxPolicy: 'require' });
    const p = { id, pc, stream: new MediaStream(), pendingIce: [], cam: false, aTx: null, vTx: null };
    c.peers.set(id, p);
    const a = c.local.getAudioTracks()[0], v = c.local.getVideoTracks()[0];
    if (offerer) {
      // always an audio and a video line, so a camera can be switched on later without a new negotiation
      p.aTx = pc.addTransceiver(a || 'audio', { direction: 'sendrecv', streams: [c.local] });
      p.vTx = pc.addTransceiver(v || 'video', { direction: 'sendrecv', streams: [c.local] });
    }
    pc.onicecandidate = e => { if (e.candidate && this.call === c) this._send(id, { t: 'gcall-ice', c: e.candidate.toJSON() }); };
    pc.ontrack = e => { if (!p.stream.getTracks().includes(e.track)) p.stream.addTrack(e.track); this.emit('remote', id, p.stream); this._state(); };
    pc.onconnectionstatechange = () => {
      if (this.call !== c || c.peers.get(id) !== p) return;
      if (pc.connectionState === 'failed') this._drop(id);
      else if (pc.connectionState === 'disconnected') { clearTimeout(p.dropTimer); p.dropTimer = setTimeout(() => { if (c.peers.get(id) === p && pc.connectionState !== 'connected') this._drop(id); }, 8000); }
      this._state();
    };
    return p;
  }

  async _offer(c, id) {
    if (c.peers.size >= MAX - 1) return;
    const p = this._peer(c, id, true);
    await p.pc.setLocalDescription(await p.pc.createOffer());
    this._send(id, { t: 'gcall-sdp', d: { type: p.pc.localDescription.type, sdp: p.pc.localDescription.sdp }, cam: c.cam });
  }

  _drop(id) {
    const c = this.call; if (!c) return;
    const p = c.peers.get(id); if (!p) return;
    c.peers.delete(id);
    clearTimeout(p.dropTimer);
    try { p.pc.close(); } catch (e) {}
    this.emit('left', id);
    this._alone();
    this._state();
  }

  _end() {
    const c = this.call; if (!c) return;
    this.call = null;
    clearTimeout(c.aloneTimer); clearTimeout(c.ringTimer);
    if (c.light) setTorch(c, false).catch(() => {});
    for (const p of c.peers.values()) { try { p.pc.close(); } catch (e) {} }
    stop(c.local);
    if (this.active.get(c.grp)?.cid === c.cid && !c.peers.size) this.active.delete(c.grp);
    this.emit('ended', c);
    this._state();
  }

  async _signal(from, m) {
    if (!CID_RE.test(m.cid || '')) return;
    const c = this.call;
    if (m.t === 'gcall-inv' || m.t === 'gcall-join') {
      const g = this.core.groups.get(m.grp);
      if (!GRP_RE.test(m.grp || '') || !g || !g.members.includes(from) || !g.members.includes(this.core.myId) || g.closed || g.removed) return;
      this.active.set(m.grp, { cid: m.cid, from, at: Date.now() });
      this.emit('activity', m.grp);
      if (c && c.cid === m.cid && c.step === 'live') {
        if (m.t === 'gcall-join') this._send(from, { t: 'gcall-here' });     // the newcomer will call me
        return;
      }
      if (m.t === 'gcall-inv' && !c && !this.isBusy()) {
        const n = this.call = this._fresh(m.cid, m.grp, 'ringing');
        n.from = from;
        n.ringTimer = setTimeout(() => { if (this.call === n && n.step === 'ringing') { this.call = null; this._state(); this.emit('missed', n); } }, RING);
        this._state();
        this.emit('incoming', n);
      }
      return;
    }
    if (!c || c.cid !== m.cid || c.step !== 'live') return;
    const g = this.core.groups.get(c.grp);
    if (!g || !g.members.includes(from)) return;
    switch (m.t) {
      case 'gcall-here': if (!c.peers.has(from)) await this._offer(c, from); return;
      case 'gcall-sdp': {
        if (!m.d || !['offer', 'answer'].includes(m.d.type) || typeof m.d.sdp !== 'string' || m.d.sdp.length > 20000) return;
        let p = c.peers.get(from);
        if (m.d.type === 'offer') {
          if (c.peers.size >= MAX - 1 && !p) return;
          p = this._peer(c, from, false);
          await p.pc.setRemoteDescription(m.d);
          for (const tr of p.pc.getTransceivers()) {
            tr.direction = 'sendrecv';
            const kind = tr.receiver.track.kind, mine = kind === 'audio' ? c.local.getAudioTracks()[0] : c.local.getVideoTracks()[0];
            if (mine) { await tr.sender.replaceTrack(mine); if (tr.sender.setStreams) tr.sender.setStreams(c.local); }
            if (kind === 'audio') p.aTx ||= tr; else p.vTx ||= tr;
          }
          await p.pc.setLocalDescription(await p.pc.createAnswer());
          this._send(from, { t: 'gcall-sdp', d: { type: p.pc.localDescription.type, sdp: p.pc.localDescription.sdp }, cam: c.cam });
        } else {
          if (!p || p.pc.signalingState !== 'have-local-offer') return;
          await p.pc.setRemoteDescription(m.d);
        }
        if (typeof m.cam === 'boolean') p.cam = m.cam;
        for (const ic of p.pendingIce.splice(0)) await p.pc.addIceCandidate(ic).catch(() => {});
        this._state();
        return;
      }
      case 'gcall-ice': {
        const p = c.peers.get(from);
        if (!p || !m.c || typeof m.c.candidate !== 'string' || m.c.candidate.length > 1000) return;
        if (!p.pc.remoteDescription) p.pendingIce.push(m.c); else await p.pc.addIceCandidate(m.c).catch(() => {});
        return;
      }
      case 'gcall-cam': { const p = c.peers.get(from); if (p && typeof m.on === 'boolean') { p.cam = m.on; this._state(); } return; }
      case 'gcall-bye': this._drop(from); return;
    }
  }
}

/** Torch of the back camera (when the camera allows it); the front "light" is the white screen, shown by the screen. */
export async function setTorch(c, on) {
  const tr = c.local && c.local.getVideoTracks()[0];
  if (c.facing === 'user') return true;
  if (!tr || !tr.getCapabilities || !tr.getCapabilities().torch) return false;
  await tr.applyConstraints({ advanced: [{ torch: !!on }] });
  return true;
}

function stop(s) { if (s) s.getTracks().forEach(t => t.stop()); }
