// Group calls: every participant talks to every other one directly (a "mesh" of WebRTC connections), on the
// local network only, with no server. Fine for a family: up to 8 people.
//
// How it goes: whoever starts the call is its first participant and rings the members they choose (gcall-inv, with
// the list: since 2.4.0 not everyone rings). The others are told a call is going on and who is in it (gcall-on, said
// again every 20 s by one of those in it, and gcall-off when it ends); they may ask to join (gcall-ask), and anyone
// in the call, or only the owner and the admins (the group's choice, callJoin), lets them in (gcall-let) or not.
// Someone joining tells every online member (gcall-join); those already in the call answer (gcall-here) when the
// newcomer was rung or let in, and the newcomer opens one connection to each of them (it makes the offer). Leaving
// says goodbye to each (gcall-bye). Hung up before anyone answered: the ringing stops for all at once (gcall-cancel).
// The call goes on while two are in it, whoever started it; the last one alone ends it.
// Offers, answers and network candidates travel inside the encrypted, authenticated channel of core.js, like the
// two-person calls, so nobody can step into the middle.
import { randomId } from './crypto.js';
import { micStream, toggleVoiceClean, reopenMic } from './voice.js';

const CID_RE = /^[0-9a-f]{24}$/, GRP_RE = /^g:[0-9a-f]{24}$/;
const MAX = 8, RING = 45000, ALONE = 50000, LEFT_ALONE = 6000, SAY = 20000, FRESH = 60000, ASK_WAIT = 60000;
const ID_RE = /^[0-9a-f]{32}$/;
const CAM = facing => ({ width: { ideal: 640 }, height: { ideal: 480 }, facingMode: facing });

export class GroupCalls {
  constructor(core) {
    this.core = core;
    this.call = null;                  // the call this device is in (or is being invited to)
    this.active = new Map();           // group → { cid, from, who, at }: calls going on in my groups, as last told
    this.asking = null;                // { grp, cid, timer }: this device asked to join a call going on
    this.sayTimer = setInterval(() => this._say(), SAY);
    this.handlers = {};
    this.isBusy = () => false;         // set by the screen: a two-person call is going on
    core.on('gsignal', (from, m) => this._signal(from, m).catch(e => console.error(e)));
    core.on('conn-lost', id => { const c = this.call; if (c && c.peers.has(id)) this._drop(id); });
    core.on('presence', (id, on) => { if (on) this._say(); });
  }
  on(ev, fn) { (this.handlers[ev] ||= []).push(fn); }
  emit(ev, ...a) { for (const f of this.handlers[ev] || []) f(...a); }
  _state() {
    const c = this.call;
    this.emit('state', c ? { cid: c.cid, grp: c.grp, step: c.step, since: c.since, muted: c.muted, cam: c.cam, facing: c.facing, light: c.light, speaker: c.speaker, out: c.out || '', from: c.from,
      peers: [...c.peers.values()].map(p => ({ id: p.id, state: p.pc ? p.pc.connectionState : 'new', cam: p.cam, stream: p.stream })), asks: [...(c.asks || new Map()).keys()], invited: c.invited || null } : null);
  }
  _members(grp) { const g = this.core.groups.get(grp); return g && !g.closed && !g.removed ? g.members.filter(id => id !== this.core.myId) : []; }
  _send(id, o) { this.core.sendTo(id, { ...o, cid: this.call.cid }); }

  /** Who can be rung from here: online members on the same network (a group call does not cross the internet or Bluetooth). */
  reach(grp) { return this._members(grp).filter(id => this.core.isOnline(id) && !['net', 'bt'].includes(this.core.via(id))); }
  /** The call going on in a group, as last told (and this device not in it), or null. */
  running(grp) {
    const a = this.active.get(grp);
    if (!a || Date.now() - a.at > FRESH || (this.call && this.call.cid === a.cid)) return null;
    return { ...a, who: (a.who || [a.from]).filter(id => id !== this.core.myId) };
  }
  /** May `id` let someone into this group's call? */
  mayLet(grp, id = this.core.myId) { const g = this.core.groups.get(grp); return !!g && ((g.callJoin || 'any') === 'any' || this.core.staff(g, id)); }

  /**
   * Start a call in a group, ringing only those picked (2.4.0). → 'ok' | 'busy' | 'offline' | 'running' (one is going
   * on there: ask to join it) | 'none' (nobody picked).
   */
  async start(grp, video = false, pick = null) {
    if (this.call || this.isBusy()) return 'busy';
    const reach = this.reach(grp);
    if (!reach.length) return 'offline';
    if (this.running(grp)) return 'running';
    const to = (pick || reach).filter(id => reach.includes(id));
    if (!to.length) return 'none';
    const c = this.call = this._fresh(randomId(), grp, 'live');
    c.since = Date.now(); c.invited = to; c.allowed = new Set([this.core.myId, ...to]); c.starter = true;
    await this._media(c, video);
    if (this.call !== c) { stop(c.local); return 'busy'; }
    this.active.set(grp, { cid: c.cid, from: this.core.myId, who: [this.core.myId], at: Date.now() });
    for (const id of to) this._send(id, { t: 'gcall-inv', grp, to, video: !!video || undefined });
    for (const id of this._members(grp)) if (!to.includes(id) && this.core.isOnline(id)) this._send(id, { t: 'gcall-on', grp, who: [this.core.myId] });
    this._alone();
    this._state();
    return 'ok';
  }

  /** Ask to join the call going on in a group: those in it who may let me in are asked. → 'ok' | 'busy' | 'offline' | 'noone' | 'far' */
  askJoin(grp) {
    const a = this.running(grp);
    if (!a) return 'offline';
    if (this.call || this.isBusy()) return 'busy';
    const who = a.who.filter(id => this.core.isOnline(id));
    if (!who.length) return 'offline';
    if (who.every(id => ['net', 'bt'].includes(this.core.via(id)))) return 'far';
    const can = who.filter(id => this.mayLet(grp, id));
    if (!can.length) return 'noone';
    if (this.asking) clearTimeout(this.asking.timer);
    const k = this.asking = { grp, cid: a.cid, at: Date.now() };
    k.timer = setTimeout(() => { if (this.asking === k) { this.asking = null; this.emit('asked', { grp, ok: false, why: 'noanswer' }); } }, ASK_WAIT);
    for (const id of who) this.core.sendTo(id, { t: 'gcall-ask', grp, cid: a.cid });
    this.emit('asked', { grp, ok: null });
    return 'ok';
  }
  cancelAsk() { const k = this.asking; if (!k) return; clearTimeout(k.timer); this.asking = null; this.emit('asked', { grp: k.grp, ok: false, why: 'cancelled' }); }

  /** Let someone who asked into the call (or not): the others in it are told, so they stop asking. */
  answerAsk(id, ok) {
    const c = this.call; if (!c || c.step !== 'live' || !c.asks || !c.asks.has(id)) return;
    c.asks.delete(id);
    if (!this.mayLet(c.grp)) { this._state(); return; }
    if (ok) c.allowed.add(id);
    this._send(id, { t: 'gcall-let', ok: !!ok });
    for (const p of c.peers.keys()) this._send(p, { t: 'gcall-asked', who: id, ok: !!ok });
    this._state();
  }

  /** Join (after an invitation, or a call already going on). */
  async join(grp, cid) {
    const c0 = this.call;
    if (c0 && !(c0.step === 'ringing' && c0.cid === cid)) return 'busy';
    const c = this.call = c0 || this._fresh(cid, grp, 'live');
    if (!c.allowed) c.allowed = new Set([this.core.myId]);
    clearTimeout(c.ringTimer);
    if (this.asking) { clearTimeout(this.asking.timer); this.asking = null; }
    c.step = 'live'; c.since = Date.now();
    this._state();
    await this._media(c, !!c.video);
    if (this.call !== c) { stop(c.local); return 'cancelled'; }
    for (const id of this._members(grp)) if (this.core.isOnline(id)) this._send(id, { t: 'gcall-join', grp });
    this._alone();
    this._state();
    return 'ok';
  }

  decline() { const c = this.call; if (!c || c.step !== 'ringing') return; this.call = null; clearTimeout(c.ringTimer); this._state(); }

  hangup() {
    const c = this.call; if (!c) return;
    if (c.step === 'live') {
      for (const id of c.peers.keys()) this._send(id, { t: 'gcall-bye' });
      // nobody answered yet: those still ringing stop now, not when their ringing runs out
      if (c.starter && !c.had) for (const id of c.invited || []) if (!c.peers.has(id)) this._send(id, { t: 'gcall-cancel' });
      // the last one in it: the call is over for those who saw it going on
      if (!this._live(c).length && (c.had || c.starter)) for (const id of this._members(c.grp)) if (this.core.isOnline(id)) this._send(id, { t: 'gcall-off', grp: c.grp });
    }
    this._end();
  }
  /** Those this device is talking with now. */
  _live(c) { return [...c.peers.values()].filter(p => p.pc && p.pc.connectionState === 'connected').map(p => p.id); }
  /** The call going on, said to the members not in it, by one of those in it (the smallest id): who is in it. */
  _say() {
    const c = this.call;
    if (!c || c.step !== 'live') return;
    const who = [this.core.myId, ...this._live(c)];
    if (who.length < 2 && !(c.starter && !c.had)) return;
    if (who.some(id => id < this.core.myId)) return;
    this.active.set(c.grp, { cid: c.cid, from: c.from || this.core.myId, who, at: Date.now() });
    for (const id of this._members(c.grp)) if (!who.includes(id) && !(c.peers.has(id)) && this.core.isOnline(id)) this._send(id, { t: 'gcall-on', grp: c.grp, who });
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
  toggleSpeaker() { const c = this.call; if (!c) return; c.speaker = !c.speaker; c.out = c.speaker ? 'speaker' : 'earpiece'; this._state(); }
  /** 2.4.9: the call's voice to one output (speaker, earpiece, wired, bt), or '' for the usual way (a headset first). */
  setOut(o) { const c = this.call; if (!c) return; c.out = /^(speaker|earpiece|wired|bt)$/.test(o || '') ? o : ''; c.speaker = c.out ? c.out === 'speaker' : (this._loud ? this._loud(c) : true); this._state(); }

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
  _fresh(cid, grp, step) { return { cid, grp, step, peers: new Map(), muted: false, cam: false, facing: 'user', light: false, speaker: true, local: null, asks: new Map(), allowed: null, had: false }; }

  async _media(c, video) {
    c.local = new MediaStream();
    try { (await micStream()).getAudioTracks().forEach(t => c.local.addTrack(t)); } catch (e) { this.emit('notice', e.name === 'NoRealMic' ? 'no-mic-real' : 'no-mic'); }
    if (video) { try { (await navigator.mediaDevices.getUserMedia({ video: CAM(c.facing) })).getVideoTracks().forEach(t => c.local.addTrack(t)); c.cam = true; } catch (e) { this.emit('notice', 'no-cam'); } }
    this.emit('local', c.local);
  }

  /** Alone in the call: before anyone came, it waits for them a while; once others were in it, the last one left ends it. */
  _alone() {
    const c = this.call; if (!c) return;
    clearTimeout(c.aloneTimer);
    if (this._live(c).length) return;
    c.aloneTimer = setTimeout(() => { if (this.call === c && !this._live(c).length) this.hangup(); }, c.had ? LEFT_ALONE : ALONE);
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
      if (pc.connectionState === 'connected') { const first = !c.had; c.had = true;  c.allowed.add(id); clearTimeout(c.aloneTimer); setTimeout(() => this._say(), 300); if (first) this._state(); }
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
    this._say();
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

  /** A member of the group (and this device in it), and the group open. */
  _inGroup(grp, from) {
    const g = GRP_RE.test(grp || '') && this.core.groups.get(grp);
    return !!g && g.members.includes(from) && g.members.includes(this.core.myId) && !g.closed && !g.removed;
  }
  _activity(grp, a) {
    if (a) this.active.set(grp, a); else this.active.delete(grp);
    clearTimeout(this['t' + grp]);
    if (a) this['t' + grp] = setTimeout(() => { const x = this.active.get(grp); if (x && Date.now() - x.at >= FRESH) { this.active.delete(grp); this.emit('activity', grp); } }, FRESH + 500);
    this.emit('activity', grp);
  }

  async _signal(from, m) {
    if (!CID_RE.test(m.cid || '')) return;
    const c = this.call;
    if (m.t === 'gcall-on' || m.t === 'gcall-off') {
      if (!this._inGroup(m.grp, from)) return;
      if (m.t === 'gcall-off') { const a = this.active.get(m.grp); if (a && a.cid === m.cid && (a.who || [a.from]).includes(from)) this._activity(m.grp, null); return; }
      const g = this.core.groups.get(m.grp);
      if (!Array.isArray(m.who) || m.who.length > MAX || !m.who.includes(from) || !m.who.every(id => ID_RE.test(id) && g.members.includes(id))) return;
      if (c && c.cid === m.cid) return;
      this._activity(m.grp, { cid: m.cid, from, who: [...new Set(m.who)], at: Date.now() });
      return;
    }
    if (m.t === 'gcall-let') {                               // to the one who asked: let in, or not
      const k = this.asking;
      if (!k || k.cid !== m.cid || !this._inGroup(k.grp, from) || !this.mayLet(k.grp, from)) return;
      const a = this.active.get(k.grp);
      if (!a || !(a.who || []).includes(from)) return;
      clearTimeout(k.timer); this.asking = null;
      if (m.ok === true && !this.call && !this.isBusy()) { this.emit('asked', { grp: k.grp, ok: true }); await this.join(k.grp, k.cid); }
      else this.emit('asked', { grp: k.grp, ok: false, why: 'refused' });
      return;
    }
    if (m.t === 'gcall-cancel') {                            // hung up before anyone answered
      if (c && c.cid === m.cid && c.step === 'ringing' && c.from === from) { clearTimeout(c.ringTimer); this.call = null; this._state(); this.emit('missed', c); }
      if (this.active.get(c ? c.grp : '')?.cid === m.cid) this._activity(c.grp, null);
      for (const [grp, a] of this.active) if (a.cid === m.cid && a.from === from) this._activity(grp, null);
      return;
    }
    if (m.t === 'gcall-inv' || m.t === 'gcall-join') {
      if (!this._inGroup(m.grp, from)) return;
      const g = this.core.groups.get(m.grp);
      const to = Array.isArray(m.to) ? m.to.filter(id => ID_RE.test(id) && g.members.includes(id)).slice(0, 64) : null;
      if (m.t === 'gcall-inv') this._activity(m.grp, { cid: m.cid, from, who: [from], at: Date.now() });
      else { const a = this.active.get(m.grp); if (a && a.cid === m.cid) { a.at = Date.now(); if (!(a.who || []).includes(from)) a.who = [...(a.who || [a.from]), from]; this.emit('activity', m.grp); } }
      if (c && c.cid === m.cid && c.step === 'live') {
        // the newcomer will call me: when it was rung or let in (a device before 2.4.0 rings everyone: all may come)
        if (m.t === 'gcall-join' && (c.open || c.allowed.has(from))) this._send(from, { t: 'gcall-here', allow: [...c.allowed] });
        return;
      }
      if (m.t === 'gcall-inv' && to && !to.includes(this.core.myId)) return;      // not rung: it is only going on
      if (m.t === 'gcall-inv' && !c && !this.isBusy()) {
        const n = this.call = this._fresh(m.cid, m.grp, 'ringing');
        n.from = from; n.invited = to; n.open = !to; n.allowed = new Set([from, ...(to || [])]); n.video = m.video === true;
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
      case 'gcall-here':
        if (Array.isArray(m.allow)) for (const id of m.allow.slice(0, 64)) if (ID_RE.test(id) && g.members.includes(id)) c.allowed.add(id);
        c.allowed.add(from);
        if (!c.peers.has(from)) await this._offer(c, from);
        return;
      case 'gcall-ask': {                                    // someone not in the call asks to join it
        if (c.peers.has(from) || c.asks.has(from) || c.asks.size >= 8) return;
        if (c.allowed.has(from) || c.open) { this._send(from, { t: 'gcall-let', ok: true }); return; }     // rung before, or let in by another
        if (!this.mayLet(c.grp)) return;
        c.asks.set(from, Date.now());
        setTimeout(() => { if (this.call === c && c.asks.has(from) && Date.now() - c.asks.get(from) >= ASK_WAIT) { c.asks.delete(from); this._state(); } }, ASK_WAIT + 200);
        this.emit('ask', { grp: c.grp, who: from });
        this._state();
        return;
      }
      case 'gcall-asked':                                    // another in the call answered someone who asked
        if (!c.peers.has(from) || !ID_RE.test(m.who || '') || !this.mayLet(c.grp, from)) return;
        if (m.ok === true && g.members.includes(m.who)) c.allowed.add(m.who);
        if (c.asks.delete(m.who)) this._state();
        return;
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
