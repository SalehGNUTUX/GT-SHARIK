// Voice and video calls with WebRTC, local network only: no STUN/TURN servers at all.
// The offer/answer (which carry the DTLS fingerprints that protect the media) travel inside the encrypted,
// authenticated channel of core.js, so nobody can step into the middle of a call.
//
// A call never fails for want of a camera or a microphone: the device then only receives. In a video call both
// sides always negotiate a two-way video line, so a camera can be switched on later (answering by voice first,
// or a computer without a camera) without a new negotiation; a camera that is off sends nothing, and the other
// side shows the picture of the person instead.
import { randomId } from './crypto.js';
import { micStream, toggleVoiceClean, reopenMic } from './voice.js';
import { relayAudio, canOpus } from './relay-audio.js';
import { relayVideo, canVideoRelay } from './relay-video.js';

const RING_TIMEOUT = 45000;
// Calling a device that is not connected: phones that freeze apps in the background (Realme, Oppo, Xiaomi…) wake
// Sharik about once a minute (android Wake.kt); the call waits that long, then rings as soon as the device is back.
const WAKE_WAIT = 95000;
const CID_RE = /^[0-9a-f]{24}$/;
const CAM = facing => ({ width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: facing });

/** Links on which a call's voice goes through the channel instead of WebRTC. */
const viaRelay = v => v === 'bt' || v === 'net';
/** Over the internet the video goes through the channel too (relay-video.js); Bluetooth is too slow for it. */
const videoOk = v => v !== 'bt' && canVideoRelay();

export class Calls {
  constructor(core) {
    this.core = core;
    this.call = null;                  // the current call
    this.handlers = {};
    this.cams = 0;                     // cameras on this device (for the switch button)
    core.on('signal', (from, m) => this._signal(from, m));
    core.on('voice', (from, cid, b) => { const c = this.call; if (c && c.relay && c.cid === cid && c.peer === from && c.rx) c.rx.push(b); });
    core.on('video', (from, cid, b) => { const c = this.call; if (c && c.relay && c.video && c.cid === cid && c.peer === from && c.vx) c.vx.push(b); });
    core.on('presence', (id, up) => { const c = this.call; if (up && c && c.step === 'waking' && c.peer === id) this._ring(c); });
    core.on('conn-lost', id => {
      const c = this.call;
      if (!c || c.peer !== id || c.step === 'waking') return;
      // frozen again before it could ring: wait for its next wake, within the same time limit
      const left = c.ts + WAKE_WAIT - Date.now();
      if (c.dir === 'out' && c.step === 'calling' && !c.connected && left > 0) {
        clearTimeout(c.timer); c.step = 'waking'; this._state();
        c.timer = setTimeout(() => { if (this.call === c && c.step === 'waking') this._finish('unreachable'); }, left);
        return;
      }
      this._finish(c.connected ? 'done' : 'failed');
    });
  }
  on(ev, fn) { (this.handlers[ev] ||= []).push(fn); }
  emit(ev, ...a) { for (const f of this.handlers[ev] || []) f(...a); }
  _state() { const c = this.call; this.emit('state', c ? { ...c, canSwitch: this.cams > 1 && c.cam } : null); }

  /** Microphone and, if wanted, camera; whatever is missing is simply left out. */
  async _media(c, video) {
    c.local = new MediaStream();
    try { (await micStream()).getAudioTracks().forEach(t => c.local.addTrack(t)); c.mic = true; }
    catch (e) { c.mic = false; this.emit('notice', e.name === 'NoRealMic' ? 'no-mic-real' : 'no-mic'); }
    c.cam = false;
    if (video) {
      try { (await navigator.mediaDevices.getUserMedia({ video: CAM(c.facing) })).getVideoTracks().forEach(t => c.local.addTrack(t)); c.cam = true; }
      catch (e) { this.emit('notice', 'no-cam'); }
    }
    try { this.cams = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput').length; } catch (e) {}
  }

  _fresh(o) { return { light: false, muted: false, cam: false, mic: false, facing: 'user', remoteCam: false, speaker: !!o.video, out: '', ...o }; }
  _loud(c) { return !!c.video; }

  async start(peer, video) {
    if (this.call) return 'busy';
    if (!this.core.isDirect(peer)) return 'pairFirst';
    const away = !this.core.isOnline(peer);
    // over Bluetooth there is no network for WebRTC, and over the internet by key WebRTC could not find its way:
    // the voice goes through the channel (encrypted like the messages), and there is no video
    const relay = viaRelay(this.core.via(peer)) || !!window.__sharikRelayCalls;
    if (relay && video && !videoOk(this.core.via(peer))) { video = false; this.emit('notice', this.core.via(peer) === 'net' ? 'net-voice' : 'bt-voice'); }
    const c = this.call = this._fresh({ cid: randomId(), peer, video: !!video, dir: 'out', step: away ? 'waking' : 'calling', ts: Date.now(), relay });
    this._state();
    await this._media(c, c.video);
    if (this.call !== c) { stop(c.local); return 'cancelled'; }
    this.emit('local', c.local);
    if (c.step === 'waking' && this.core.isOnline(peer)) c.step = 'calling';     // came back meanwhile
    this._state();
    if (c.step === 'waking') {
      c.timer = setTimeout(() => { if (this.call === c && c.step === 'waking') this._finish('unreachable'); }, WAKE_WAIT);
      return 'waiting';
    }
    this._ring(c);
    return 'ok';
  }

  /** The call itself: it rings on the other device. */
  _ring(c) {
    clearTimeout(c.timer);
    if (c.step === 'waking') { c.step = 'calling'; this._state(); }
    if (viaRelay(this.core.via(c.peer)) && !c.relay) { c.relay = true; if (!videoOk(this.core.via(c.peer))) c.video = false; }     // came back over Bluetooth or the internet
    if (c.relay && c.video && !videoOk(this.core.via(c.peer))) c.video = false;
    this.core.sendTo(c.peer, { t: 'call', cid: c.cid, video: c.video, cam: c.cam, relay: c.relay || undefined, opus: canOpus(), vrel: c.relay && c.video ? true : undefined });
    c.timer = setTimeout(() => { if (this.call === c && !c.connected) { this.core.sendTo(c.peer, { t: 'call-end', cid: c.cid }); this._finish('noanswer'); } }, RING_TIMEOUT);
  }

  /** withVideo: in a video call, also switch this side's camera on (false = answer by voice, still see them). */
  async accept(withVideo = true) {
    const c = this.call;
    if (!c || c.dir !== 'in' || c.step !== 'ringing') return;
    c.step = 'connecting'; c.speaker = c.video; this._state();
    await this._media(c, c.video && withVideo);
    if (this.call !== c) { stop(c.local); return; }
    this.emit('local', c.local);
    if (c.relay) { this.core.sendTo(c.peer, { t: 'call-ok', cid: c.cid, cam: c.video ? c.cam : false, relay: true, opus: canOpus(), vrel: c.video ? true : undefined }); this._relay(c); return; }
    this._pc(c, false);
    this._state();
    this.core.sendTo(c.peer, { t: 'call-ok', cid: c.cid, cam: c.cam });
  }

  decline() { const c = this.call; if (!c) return; this.core.sendTo(c.peer, { t: 'call-no', cid: c.cid }); this._finish('declined'); }
  hangup() { const c = this.call; if (!c) return; if (c.step !== 'waking') this.core.sendTo(c.peer, { t: 'call-end', cid: c.cid }); this._finish(c.connected ? 'done' : (c.dir === 'out' ? 'cancelled' : 'declined')); }

  toggleMute() { const c = this.call; if (!c || !c.local) return; c.muted = !c.muted; c.local.getAudioTracks().forEach(t => { t.enabled = !c.muted; }); if (c.rx) c.rx.mute(c.muted); this._state(); }

  /** The voice cleaning on or off during the call (2.1.1): the microphone is opened again with the new choice. */
  async toggleClean() {
    const c = this.call;
    if (!c || !c.local || c.busyClean) return;
    toggleVoiceClean();
    c.busyClean = true; this._state();
    try {
      await reopenMic(c.local, async tr => {
        if (this.call !== c) { if (tr) tr.stop(); return; }
        c.mic = !!tr;
        if (c.aTx) await c.aTx.sender.replaceTrack(tr).catch(() => {});
        if (c.rx && c.rx.setTrack) c.rx.setTrack(tr);
      });
    } finally { c.busyClean = false; }
    if (this.call === c) { this.emit('local', c.local); this._state(); }
  }

  /** The call over Bluetooth: voice through the encrypted channel (relay-audio.js); live at once on both sides. */
  _relay(c) {
    c.rx = relayAudio(c.local.getAudioTracks()[0] || null, b => this.core.sendVoice(c.peer, c.cid, b), c.peerOpus !== false);
    c.rx.mute(c.muted); c.rx.resume();
    if (c.video) {
      c.vx = relayVideo(() => (c.cam && c.local && c.local.getVideoTracks()[0]) || null, b => this.core.sendVideo(c.peer, c.cid, b),
        on => { if (this.call !== c) return; c.picture = on; this._remoteCam(c); });
      c.remote = c.vx.stream;
      this.emit('remote', c.remote);
    }
    c.connected = true; c.since = Date.now(); c.step = 'live'; clearTimeout(c.timer);
    this._state();
  }
  toggleSpeaker() { const c = this.call; if (!c) return; c.speaker = !c.speaker; c.out = c.speaker ? 'speaker' : 'earpiece'; this._state(); }
  /** 2.4.9: the call's voice to one output (speaker, earpiece, wired, bt), or '' for the usual way (a headset first). */
  setOut(o) { const c = this.call; if (!c) return; c.out = /^(speaker|earpiece|wired|bt)$/.test(o || '') ? o : ''; c.speaker = c.out ? c.out === 'speaker' : (this._loud ? this._loud(c) : true); this._state(); }

  /** Camera on/off. Off really closes the camera (its light goes out) and sends nothing. */
  async toggleCam() {
    const c = this.call;
    if (!c || !c.video || !c.local) return;
    if (c.cam) {
      c.cam = false; c.light = false;
      if (c.vTx) await c.vTx.sender.replaceTrack(null).catch(() => {});
      c.local.getVideoTracks().forEach(t => { t.stop(); c.local.removeTrack(t); });
    } else {
      let tr;
      try { tr = (await navigator.mediaDevices.getUserMedia({ video: CAM(c.facing) })).getVideoTracks()[0]; }
      catch (e) { this.emit('notice', 'no-cam'); return; }
      if (this.call !== c) { tr.stop(); return; }
      c.local.addTrack(tr); c.cam = true;
      if (c.vTx) await c.vTx.sender.replaceTrack(tr).catch(() => {});
      if (!this.cams) try { this.cams = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput').length; } catch (e) {}
    }
    this._sendCam(c);
    this.emit('local', c.local);
    this._state();
  }

  /** Tells the other side whether this camera sends (a stopped video is not reliably visible in the stream itself). */
  _sendCam(c) { if (c.video) this.core.sendTo(c.peer, { t: 'call-cam', cid: c.cid, on: !!c.cam }); }
  _peerCam(c, on) { if (typeof on !== 'boolean') return; c.peerCam = on; this._remoteCam(c); }
  _remoteCam(c) {
    if (c.vx) { const on = !!c.picture && c.peerCam !== false; if (on !== c.remoteCam) { c.remoteCam = on; this._state(); } return; }
    const tr = c.remote && c.remote.getVideoTracks()[0];
    const flowing = !!tr && tr.readyState === 'live';
    const on = flowing && (c.peerCam === undefined ? !tr.muted : c.peerCam);
    if (on !== c.remoteCam) { c.remoteCam = on; this._state(); }
  }

  /**
   * The light, in both cameras: the back camera's torch (when the phone allows it), and for the front camera the
   * screen itself, lit white at full brightness around the picture (the screen does that part).
   */
  async toggleLight() {
    const c = this.call;
    if (!c || !c.cam) return;
    c.light = !c.light;
    if (!(await torch(c, c.light)) && c.light && c.facing !== 'user') { c.light = false; this.emit('notice', 'no-torch'); }
    this._state();
  }

  /** Front / back camera. The old one is closed first: many phones cannot open both at once. */
  async switchCam() {
    const c = this.call;
    if (!c || !c.cam) return;
    const want = c.facing === 'user' ? 'environment' : 'user';
    const old = c.local.getVideoTracks()[0];
    const oldId = old && old.getSettings().deviceId;
    if (old) { old.stop(); c.local.removeTrack(old); }
    let tr = null;
    try { tr = (await navigator.mediaDevices.getUserMedia({ video: { ...CAM(want), facingMode: { exact: want } } })).getVideoTracks()[0]; }
    catch (e) {
      // no facing information (computers, some phones): take the next camera in the list
      try {
        const cams = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
        const next = cams[(cams.findIndex(d => d.deviceId === oldId) + 1) % cams.length];
        tr = (await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: next.deviceId } } })).getVideoTracks()[0];
      } catch (e2) {
        try { tr = (await navigator.mediaDevices.getUserMedia({ video: CAM(c.facing) })).getVideoTracks()[0]; } catch (e3) { tr = null; }
      }
    }
    if (this.call !== c) { if (tr) tr.stop(); return; }
    if (tr) { c.local.addTrack(tr); if (tr.getSettings().facingMode !== c.facing) c.facing = tr.getSettings().facingMode || want; }
    else { c.cam = false; this._sendCam(c); }
    if (c.vTx) await c.vTx.sender.replaceTrack(tr).catch(() => {});
    if (c.light) { if (!(await torch(c, true)) && c.facing !== 'user') c.light = false; }    // the light follows to the other camera
    this.emit('local', c.local);
    this._state();
  }

  _pc(c, offerer) {
    const pc = c.pc = new RTCPeerConnection({ iceServers: [], bundlePolicy: 'max-bundle', rtcpMuxPolicy: 'require' });
    c.pendingIce = [];
    c.remote = new MediaStream();
    if (offerer) {
      const a = c.local.getAudioTracks()[0], v = c.local.getVideoTracks()[0];
      c.aTx = pc.addTransceiver(a || 'audio', { direction: 'sendrecv', streams: [c.local] });
      if (c.video) c.vTx = pc.addTransceiver(v || 'video', { direction: 'sendrecv', streams: [c.local] });
    }
    pc.onicecandidate = e => { if (e.candidate && this.call === c) this.core.sendTo(c.peer, { t: 'call-ice', cid: c.cid, c: e.candidate.toJSON() }); };
    pc.ontrack = e => {
      const tr = e.track;
      if (!c.remote.getTracks().includes(tr)) c.remote.addTrack(tr);
      if (tr.kind === 'video') {
        const upd = () => { if (this.call === c) this._remoteCam(c); };
        tr.onmute = upd; tr.onunmute = upd; tr.onended = upd; upd();
      }
      this.emit('remote', c.remote);
    };
    pc.onconnectionstatechange = () => {
      if (this.call !== c) return;
      if (pc.connectionState === 'connected' && !c.connected) { c.connected = true; c.since = Date.now(); c.step = 'live'; clearTimeout(c.timer); this._state(); }
      if (pc.connectionState === 'failed') { this.core.sendTo(c.peer, { t: 'call-end', cid: c.cid }); this._finish(c.connected ? 'done' : 'failed'); }
      if (pc.connectionState === 'disconnected') { clearTimeout(c.dropTimer); c.dropTimer = setTimeout(() => { if (this.call === c && pc.connectionState !== 'connected') this._finish(c.connected ? 'done' : 'failed'); }, 8000); }
    };
    return pc;
  }

  /** Answering side: take the lines the offer brought, and send on all of them (a missing track sends nothing). */
  async _takeOffer(c) {
    for (const tr of c.pc.getTransceivers()) {
      const kind = tr.receiver.track.kind;
      if (kind === 'video' && !c.video) continue;
      tr.direction = 'sendrecv';
      const mine = kind === 'audio' ? c.local.getAudioTracks()[0] : c.local.getVideoTracks()[0];
      if (mine) { await tr.sender.replaceTrack(mine); if (tr.sender.setStreams) tr.sender.setStreams(c.local); }
      if (kind === 'audio') c.aTx = c.aTx || tr; else c.vTx = c.vTx || tr;
    }
  }

  async _signal(from, m) {
    if (!CID_RE.test(m.cid || '')) return;
    const c = this.call;
    if (m.t === 'call') {
      if (c) { if (c.cid !== m.cid) this.core.sendTo(from, { t: 'call-busy', cid: m.cid }); return; }
      const relay = !!m.relay || viaRelay(this.core.via(from));
      // over the internet the video comes through the channel, when both sides can (older versions: voice only)
      const vid = !!m.video && (!relay || (m.vrel === true && videoOk(this.core.via(from))));
      const n = this.call = this._fresh({ cid: m.cid, peer: from, video: vid, dir: 'in', step: 'ringing', ts: Date.now(), relay, peerOpus: m.opus !== false });
      if (typeof m.cam === 'boolean') n.peerCam = m.cam;
      n.timer = setTimeout(() => { if (this.call === n && n.step === 'ringing') this._finish('missed'); }, RING_TIMEOUT + 5000);
      this._state();
      this.emit('incoming', n);
      return;
    }
    if (!c || c.cid !== m.cid || c.peer !== from) return;
    try {
      switch (m.t) {
        case 'call-ok': {
          if (c.dir !== 'out' || c.pc || c.rx) return;
          if (c.relay || m.relay) {
            c.relay = true; c.peerOpus = m.opus !== false;
            if (c.video && m.vrel !== true) { c.video = false; this.emit('notice', 'net-voice'); }       // their version: voice only
            if (typeof m.cam === 'boolean') c.peerCam = m.cam;
            this._relay(c); break;
          }
          if (typeof m.cam === 'boolean') c.peerCam = m.cam;
          c.step = 'connecting'; this._state();
          const pc = this._pc(c, true);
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
            await this._takeOffer(c);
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
        case 'call-cam': this._peerCam(c, m.on); break;
        case 'call-no': this._finish(c.dir === 'out' ? 'declined' : 'failed'); break;
        case 'call-busy': this._finish('busy'); break;
        case 'call-end': this._finish(m.other && c.dir === 'in' && !c.connected ? 'elsewhere' : c.connected ? 'done' : (c.dir === 'in' ? 'missed' : 'failed')); break;   // other: answered on another device of mine
      }
    } catch (e) { console.error(e); this.core.sendTo(from, { t: 'call-end', cid: c.cid }); this._finish('failed'); }
  }

  _finish(status, why) {
    const c = this.call;
    if (!c) return;
    this.call = null;
    clearTimeout(c.timer); clearTimeout(c.dropTimer);
    try { c.pc && c.pc.close(); } catch (e) {}
    try { c.rx && c.rx.stop(); } catch (e) {}
    try { c.vx && c.vx.stop(); } catch (e) {}
    stop(c.local);
    const dur = c.since ? Math.round((Date.now() - c.since) / 1000) : 0;
    if (status !== 'elsewhere') this.core.logCall(c.peer, { dir: c.dir, video: c.video, status, dur, ts: c.ts });
    this.emit('ended', { ...c, status, why, dur });
    this._state();
  }
}

function stop(s) { if (s) s.getTracks().forEach(t => t.stop()); }

/** The back camera's torch; true when done (the front camera's "light" is the screen, so always true there). */
async function torch(c, on) {
  if (c.facing === 'user') return true;
  const tr = c.local && c.local.getVideoTracks()[0];
  try {
    if (!tr || !tr.getCapabilities || !tr.getCapabilities().torch) return false;
    await tr.applyConstraints({ advanced: [{ torch: !!on }] });
    return true;
  } catch (e) { return false; }
}
