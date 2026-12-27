// The messenger interface. Only DOM calls and textContent: nothing a peer sends is ever parsed as HTML.
import { Core, STATUS_KEYS, cleanStatus } from './core.js';
import { openSealed } from './vault-file.js';
import { Calls } from './calls.js';
import { GroupCalls } from './gcalls.js';
import { Games } from './games.js';
import { initGameUi } from './game-ui.js';
import * as S from './store.js';
import * as A from './accounts.js';
import { Link } from './link.js';
import { emojiPanel, onlyEmojis, bigEmojis, EMOJI_SETS, currentSet, inSet } from './emoji.js';
import { openMediaSheet } from './mediasheet.js';
import { mdNodes, mdPlain, MD_HELP } from './markdown.js';
import { Walls, WALLS } from './walls.js';
import { t, getLang, setLang, applyDir, size, time, day, shortWhen, duration, shareText, SITE, REPO } from './i18n.js';
import { icon, netIcon } from './icons.js';
import { NetState, describe } from './net-state.js';
import { AppLock, MIN as LOCK_MIN, AFTER as LOCK_AFTER } from './lock.js';
import { Vault } from './vault.js';
import { patternPad, isPattern, DOTS } from './pattern.js';
import { initEar } from './ear.js';
import * as sounds from './sounds.js';
import { Recording, drafts, voiceName } from './voice-rec.js';
import { micStream, msgClean, setMsgClean, sendDirect, setSendDirect, playNext, setPlayNext, mics, micId, setMic, voiceClean, setVoiceClean, meter } from './voice.js';
import { avatarUrl, builtin, AVATAR_COUNT, photoFromFile, GROUP_EMBLEMS, groupPic, isPhoto } from './avatars.js';

// ------------------------------------------------------------------ tiny DOM helper
// Event handlers go through one listener per type that calls el.__on[type], so morph() below can hand an element
// kept on screen the handlers of the newer copy (they see the newer state).
function listen(el, type, fn) {
  if (!el.__on) el.__on = {};
  if (!(type in el.__on)) el.addEventListener(type, e => { const f = el.__on[type]; if (f) f.call(el, e); });
  el.__on[type] = fn;
}
/**
 * Brings the element on screen (old) in line with a freshly built copy (nu), changing only what differs: nothing
 * is torn down and rebuilt, so nothing blinks (pictures are not decoded again, animations do not start again).
 */
function morph(old, nu) {
  if (old.nodeType !== nu.nodeType || old.nodeName !== nu.nodeName || old.nodeType !== 1 && old.nodeType !== 3) { old.replaceWith(nu); return nu; }
  if (old.nodeType === 3) { if (old.nodeValue !== nu.nodeValue) old.nodeValue = nu.nodeValue; return old; }
  for (const a of [...old.attributes]) if (a.name !== 'style' && !nu.hasAttribute(a.name)) old.removeAttribute(a.name);
  for (const a of nu.attributes) if (a.name !== 'style' && old.getAttribute(a.name) !== a.value) old.setAttribute(a.name, a.value);
  if (old.style.cssText !== nu.style.cssText) old.style.cssText = nu.style.cssText;     // CSSOM, allowed by the CSP
  if ('value' in nu && nu.tagName !== 'BUTTON' && old.value !== nu.value) old.value = nu.value;
  if ('checked' in nu && old.checked !== nu.checked) old.checked = nu.checked;
  if (old.__on) for (const k of Object.keys(old.__on)) if (!nu.__on || !(k in nu.__on)) old.__on[k] = null;
  if (nu.__on) for (const [k, f] of Object.entries(nu.__on)) listen(old, k, f);
  const oc = [...old.childNodes], nc = [...nu.childNodes];
  for (let i = 0; i < nc.length; i++) { if (i < oc.length) morph(oc[i], nc[i]); else old.appendChild(nc[i]); }
  for (let i = nc.length; i < oc.length; i++) oc[i].remove();
  return old;
}
/** Makes box's children match `kids`, morphing the ones already there. */
function morphKids(box, kids) {
  const oc = [...box.childNodes];
  kids.forEach((k, i) => { if (i < oc.length) morph(oc[i], k); else box.appendChild(k); });
  for (let i = kids.length; i < oc.length; i++) oc[i].remove();
}
/** Shows `nu` as the only content of `box`, morphing what is already there. */
function show(box, nu) {
  const cur = box.firstChild;
  if (cur && !cur.nextSibling) return morph(cur, nu);
  clear(box).append(nu); return nu;
}

// 2.5.2: a writing field's direction. dir="auto" puts the cursor of an empty field on the left (the browser falls back to
// left-to-right), even in Arabic. Here an empty field takes the direction last written in on this device (the keyboard
// most likely still in that language), else the interface's; the first strong letter typed turns it at once.
const RTL_CH = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/, LTR_CH = /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF]/;
function dirOf(text) {
  for (const ch of String(text || '')) { if (RTL_CH.test(ch)) return 'rtl'; if (LTR_CH.test(ch)) return 'ltr'; }
  const last = localStorage.getItem('sharik.lastdir');
  return last === 'rtl' || last === 'ltr' ? last : (document.documentElement.dir === 'rtl' ? 'rtl' : 'ltr');
}
function fixDir(el) {
  if (!el || !el.dataset || el.dataset.dir !== 'auto') return;
  const d = dirOf(el.value);
  if (el.dir !== d) el.dir = d;
  if (el.value && /\S/.test(el.value)) { const typed = [...el.value].find(ch => RTL_CH.test(ch) || LTR_CH.test(ch)); if (typed) localStorage.setItem('sharik.lastdir', RTL_CH.test(typed) ? 'rtl' : 'ltr'); }
}
document.addEventListener('input', e => fixDir(e.target), true);
document.addEventListener('focusin', e => fixDir(e.target), true);
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) listen(el, k.slice(2), v);
    else if (k === 'text') el.textContent = v;
    else if (k === 'muted') { el.muted = true; el.defaultMuted = true; }   // the attribute alone does not mute an element made in code
    else if (k === 'css') for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);   // CSSOM: allowed by the CSP, unlike style=""
    else el.setAttribute(k, v === true ? '' : v);
  }
  if ((tag === 'textarea' || tag === 'input') && el.getAttribute('dir') === 'auto') { el.dataset.dir = 'auto'; el.dir = dirOf(el.value); }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}
const $ = s => document.querySelector(s);
const clear = el => { while (el.firstChild) el.firstChild.remove(); return el; };
const put = (el, ...kids) => { for (const k of kids.flat()) if (k != null && k !== false) el.append(k); return el; };

// a copy: the desktop's bridge is frozen, and the tests stand in for a phone's parts on this one
const native = window.sharikNative ? Object.assign({}, window.sharikNative) : null;
let core, calls, gcalls, games, gui, ear = { hook() {}, takeBack: async () => {}, state: {} };
const lock = new AppLock(), walls = new Walls(), vault = new Vault();
lock.onSet = v => vault.open ? vault.rewrap(v) : null;      // 2.5.3: a new password or pattern wraps the data's key again
const ui = { chat: null, filter: '', typing: new Map(), urls: new Map(), sounds: new Map(), rec: null, dialog: null };
vault.native = native; vault.on(() => { if (ui.vaultPaint) ui.vaultPaint(); });

// ------------------------------------------------------------------ start
async function boot() {
  applyDir();
  if (window.top !== window) { document.body.textContent = 'GT-SHARIK'; return; }
  if (!native) { $('#root').append(h('div', { class: 'onboard' }, h('div', { class: 'card center' }, h('img', { class: 'logo', src: 'logo.png', alt: '' }), h('p', { text: t('noNative') })))); return; }
  sounds.initSounds(native);
  if (native.sound && native.sound.endStyle) native.sound.endStyle(sounds.notesOf('end'));      // 2.5.1: the end-of-call sound chosen, for the phone
  if (native.onRing) native.onRing(a => window.__sharikCall(a));
  if (native.lang) native.lang(getLang());
  // the open account (accounts.js): its own key on the internet, nothing left connected of the one before
  if (native.net && native.net.account) await native.net.account(A.current()).catch(() => {});
  // 2.5.3: the app's data encrypted: nothing is read before the lock is opened once (as a phone after a restart)
  await lock.load();
  const sealedStart = !!(await vault.load());
  if (sealedStart) await vaultGate();
  core = new Core(native);
  core.sealFiles = () => vault.enabled;          // 2.5.4: with the app's data encrypted, the chats' files on the disk are sealed too
  await core.init();
  if (vault.meta && !vault.meta.done) vault.run().catch(e => console.error(e));      // an encryption not finished last time
  await walls.load(id => core.contacts.has(id) || core.groups.has(id));
  await drafts.load(id => core.contacts.has(id) || core.groups.has(id)).catch(e => console.error(e));
  await lock.load();
  if (sealedStart) lock.locked = false;                 // just opened, at the start
  calls = new Calls(core);
  gcalls = new GroupCalls(core);
  games = new Games(core);
  ear = initEar({ native, inCall: () => !!(calls.call || gcalls.call) });
  gui = initGameUi({ core, games, h, icon, avatar, toast, ask, sounds, native, getLang, clear, show, listen, S, startCall: (id, v) => startCall(id, v), startGroupCall: id => startGroupCall(id), bubble: (m, mine) => bubble(m, mine), markRead: id => markRead(id), inCall, holdMic: btn => holdMic(btn, () => true), recorded, dropRecording, draftBox, quiet: () => quiet(), mayPlayNext: () => mayPlayNext() });
  if (core.info.debug) window.__sharik = { core, calls, gcalls, games, S, sounds, native, lock, vault, lockNow, ui, refreshCams, ask, sealedBlob: m => sealedBlob(m), openChat: id => openChat(id), galleryDialog: () => galleryDialog(), settingsDialog: k => settingsDialog(k), typingText: c => typingText(c), popMenu: (...a) => popMenu(...a), camSheet: chat => cameraSheet(chat), earTest: n => { ear = initEar({ native: n, inCall: () => !!(calls.call || gcalls.call) }); return ear; } };
  // Android calls this every few seconds: with the screen off the page's own timers are slowed down a lot
  window.__sharikTick = () => { core._tick(); return 1; };
  wire();
  initLock();
  // 2.5.2: the app opened by a tap on a notification before the page was up: that chat now
  if (native.takeAct) setTimeout(async () => { try { const a = await native.takeAct(); if (a) window.__sharikAct(a); } catch (e) {} }, 300);
  // 2.5.4: a sealed file opened with the app on a computer (now, or what started it)
  if (native.files && native.files.onSealed) native.files.onSealed(mid => window.__sharikAct('file:' + mid));
  if (native.files && native.files.sealedPending) setTimeout(async () => { try { const mid = await native.files.sealedPending(); if (mid) window.__sharikAct('file:' + mid); } catch (e) {} }, 300);
  // a call goes on with the app off the screen: a phone may pause the other side's sound then; it plays on
  document.addEventListener('visibilitychange', () => {
    if (!(calls.call || gcalls.call)) return;
    for (const m of document.querySelectorAll('#call video, #call audio')) if (m.srcObject && m.paused) m.play().catch(() => {});
  });
  // a click anywhere else closes the emoji panel
  document.addEventListener('pointerdown', e => { if (ui.emoOpen && ui.emoClose && !e.target.closest('.emowrap, #emobtn, #emoin')) ui.emoClose(); }, true);
  document.addEventListener('dragstart', () => { ui.innerDrag = true; }); document.addEventListener('dragend', () => { ui.innerDrag = false; });
  ui.net = new NetState(native, { mayProbe: () => !!native.updates && localStorage.getItem('sharik.autoUpdate') !== '0', onChange: async () => { try { ui.irohOn = !!(native.net.iroh && (await native.net.iroh()).on); } catch (e) { ui.irohOn = false; } paintNet(); } });
  refreshCams(); if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) navigator.mediaDevices.addEventListener('devicechange', () => refreshCams());
  if (!core.profile) onboarding(); else { render(); if (!localStorage.getItem(TOUR)) localStorage.setItem(TOUR, 'old'); }   // already in use: the guide stays in the settings
  if (native.shareIn) { native.shareIn.onArrive(() => takeShare()); takeShare(); }
  setTimeout(() => autoCheck(), 8000);
  setInterval(() => autoCheck(), 6 * 3600 * 1000);
}

function wire() {
  core.on('contacts', () => { renderList(); if (ui.chat) renderHead(); });
  core.on('nearby', () => { renderList(); if (ui.dialog === 'add') renderAddList(); });
  core.on('profile', () => { refreshBar(); renderMe(); });
  core.on('presence', id => { renderList(); paintNet(); if (ui.chat === id) { renderHead(); renderComposer(); } });
  core.on('message', (m, notify) => onMessage(m, notify));
  core.on('reacted', (m, from, e) => onReacted(m, from, e));
  core.on('deleted', m => {
    const el = document.getElementById('m-' + m.id); if (el) el.remove();
    if (ui.msgMap) { const was = ui.msgMap.get(m.id); ui.msgMap.delete(m.id); if (was && was.alb) redrawAlbum(was); }
    if (ui.playing && ui.playing.mid === m.id) quiet();
    ui.sounds.delete(m.id);
    for (const v of document.querySelectorAll('.viewer')) if (v.dataset.mid === m.id) v.remove();
    if (ui.sel && ui.sel.delete(m.id)) { if (ui.sel.size) renderHead(); else exitSelect(); }
    renderList();
  });
  // deleted here or on another of this person's devices: nothing of it stays on the screen or beside the chat
  core.on('gone', async id => {
    if (ui.playing && ui.playing.chat === id) quiet();
    if (ui.drafts) delete ui.drafts[id];
    if (ui.rec && ui.rec.chat === id) { const x = ui.rec; ui.rec = null; clearInterval(x.timer); x.r.drop(); }
    if (ui.chat === id && !core.groups.has(id)) { if (ui.dialog === 'info' || ui.dialog === 'wall') closeDialog(); closeChat(); }
    await drafts.drop(id); if (walls.own(id)) await walls.set(id, null);
  });
  drafts.on(chat => { if (ui.chat === chat && !ui.rec) renderComposer(); });
  core.on('cleared', chat => { if (ui.playing && ui.playing.chat === chat) quiet(); if (ui.chat === chat) renderMessages(); renderList(); });
  core.on('unread', () => { renderList(); updateTitle(); });
  core.on('progress', (id, p) => { const el = document.querySelector(`#m-${id} .prog i, .atile[data-mid="${id}"] .prog i`); if (el) el.style.width = Math.round(p * 100) + '%'; });
  // who is typing or recording, each on their own (2.5.1: several at once in a group)
  core.on('typing', (chat, from, kind) => {
    if (!ui.typing.has(chat)) ui.typing.set(chat, new Map());
    ui.typing.get(chat).set(from, { k: kind, until: Date.now() + 5000 });
    renderList(); if (ui.chat === chat) renderTyping();
    setTimeout(() => { renderList(); if (ui.chat === chat) renderTyping(); }, 5100);
  });
  core.on('pair', p => {
    pairDialog(p);
    // 2.5.4: "allow adding me" was pressed and the person went elsewhere (the app in the background, to send the key):
    // the request to confirm calls them back wherever they are
    if (p && p.step === 'compare' && document.hidden && native.attention) native.attention(t('brand'), t('pairAskAway', (p.peer && p.peer.name) || '?'), 'pair');
  });
  core.on('addr-open', () => renderList());
  // asked to talk over the internet by a contact met at home (2.5.2), and their answer to mine
  core.on('ir-ask', from => {
    const who = core.displayName(from), local = core.info.edition !== 'global';
    if (local) {
      ask(t('farAskedLocal', who), { ok: t('farToGlobal'), cancel: t('later') }).then(go => { core.answerInternet(from, go ? 'local' : 'later'); if (go) settingsDialog('updates'); });
      return;
    }
    ask(t('farAsked', who), { ok: t('farTurnOn'), cancel: t('later') }).then(go => core.answerInternet(from, go ? 'on' : 'later'));
  });
  core.on('ir-ans', (from, a) => {
    const who = core.displayName(from);
    toast(t(a === 'ok' ? 'farOk' : a === 'local' ? 'farLocal' : 'farLater', who), 8000);
    if (ui.dialog === 'info' && ui.chat === from) infoDialog(from);
  });
  core.on('link', e => onLink(e));
  core.on('wiped', () => { closeDialog(); location.reload(); });
  core.on('refused', (chat, why) => toast(refusedText(why)));
  // a private request from a member met in a group, or the answer to mine (2.4.2)
  core.on('dm', (id, what) => {
    toast(what === 'asks' ? t('dmAskedNote', core.displayName(id)) : what === 'ok' ? t('dmNowDirect', core.displayName(id)) : t('dmRefused', core.displayName(id)), 6000);
    renderList();
    if (ui.chat && /^g:/.test(ui.chat) && document.querySelector('.dialog .profilehead')) infoDialog(ui.chat);
  });
  // the end of a call is heard (2.4.5): one that was connected, or one this device made that did not get through;
  // not one cancelled here before it was answered, nor one answered on another device of mine
  calls.on('ended', c => { if (sounds.endToneOn() && c.status !== 'elsewhere' && (c.connected || (c.dir === 'out' && c.status !== 'cancelled'))) ui.endTone = true; });
  gcalls.on('ended', c => { if (sounds.endToneOn() && c.step === 'live') ui.endTone = true; });
  calls.on('state', c => {
    if (c && !ui.quietFor) quiet(); ui.quietFor = !!c;          // a call begins: a voice message being heard waits
    renderCall(c);
    if (games.s && !!c !== !!ui.hadCall) { ui.hadCall = !!c; gui.render(); }
    // phones: the earpiece in voice calls, the speaker in video calls, or as the user switches it
    if (native.callAudio) {
      const live = !!(c && c.step !== 'ringing'), sp = !!(c && c.speaker), out = (c && c.out) || '', was = ui.callAudio || {};
      if (live !== !!was.live || (live && (sp !== was.sp || out !== was.out))) { ui.callAudio = { live, sp, out }; native.callAudio(live, sp, !live && endNow(), out); }
    }
    if (!c && !native.callAudio && endNow()) sounds.endTone();
    // a computer: a small window of its own comes up over the others while a call rings (answer, decline, silence)
    const ring = c && c.dir === 'in' && c.step === 'ringing' ? { name: core.displayName(c.peer), avatar: avatarUrl((core.contacts.get(c.peer) || {}).avatar, c.peer),
      dir: document.documentElement.dir, txt: { title: t(c.video ? 'incomingVideo' : 'incomingVoice'), accept: t('accept'), video: t('videoCall'), decline: t('decline'), silence: t('ringSilence') } } : null;
    if (native.callUi) native.callUi(c ? { cid: c.cid, step: c.step, dir: c.dir, video: c.video, ring } : null);
    // a phone: the call going on stays in Android's notifications (how long, end it, mute), sent again only when it changes
    if (native.ongoingCall) {
      const on = c && !(c.dir === 'in' && c.step === 'ringing') ? { cid: c.cid, who: c.peer, name: core.displayName(c.peer), video: !!c.video, live: c.step === 'live', since: c.since || 0, muted: !!c.muted,
        labels: { title: t(c.video ? 'videoCall' : 'voiceCall'), live: t('callLive'), calling: t('calling'), hangup: t('hangup'), mute: t('mute'), unmute: t('unmute') } } : null;
      const key = on ? [on.cid, on.live, on.since, on.muted].join('/') : '';
      if (key !== ui.ongoingKey) { ui.ongoingKey = key; native.ongoingCall(on); }
    }
  });
  calls.on('notice', n => toast(t(n === 'bt-voice' ? 'btVoice' : n === 'net-voice' ? 'netVoice' : n === 'no-cam' ? 'noCam' : n === 'no-torch' ? 'noTorch' : n === 'no-mic-real' ? 'noMicReal' : 'noMic')));
  // 2.4.9: where the call's voice is (speaker, earpiece, a wired or Bluetooth headset); a headset that comes takes it
  if (native.onRoute) native.onRoute((now, have) => {
    const before = (ui.route && ui.route.have) || [], came = have.some(k => (k === 'wired' || k === 'bt') && !before.includes(k));
    ui.route = { now, have };
    const eng = calls.call ? calls : gcalls.call ? gcalls : null;
    if (!eng) return;
    if (came && eng.call.out) eng.setOut('');
    if (calls.call) calls._state(); else renderGroupCall(gcalls._last);
  });
  gcalls.isBusy = () => !!calls.call;
  core.busy = () => !!(calls.call || gcalls.call || games.s);          // a link is not closed under a call or a game
  // a game comes during a call (an invitation, or it starts): the call becomes its small bar, once per game
  games.on('state', s => {
    if (!s || ui.callMinFor === s.gid || ui.callMin) return;
    const live = (calls.call && calls.call.step === 'live') || (gcalls.call && gcalls.call.step === 'live');
    if (!live || !['invited', 'ginvited', 'lobby', 'playing'].includes(s.step)) return;
    ui.callMinFor = s.gid; ui.callMin = true;
    if (calls.call) calls._state(); else renderGroupCall(gcalls._last);
  });
  gcalls.on('state', c => {
    if (c && !ui.quietForG) quiet(); ui.quietForG = !!c;
    gcalls._last = c;
    if (games.s && !!c !== !!ui.hadGCall) { ui.hadGCall = !!c; gui.render(); }
    if (!calls.call) renderGroupCall(c);
    if (native.callAudio && !calls.call) {
      const live = !!(c && c.step === 'live'), sp = !!(c && c.speaker), out = (c && c.out) || '', was = ui.callAudio || {};
      if (live !== !!was.live || (live && (sp !== was.sp || out !== was.out))) { ui.callAudio = { live, sp, out }; native.callAudio(live, sp, !live && endNow(), out); }
    }
    if (!c && !native.callAudio && !calls.call && endNow()) sounds.endTone();
    if (ui.chat && core.groups.has(ui.chat)) renderHead();
  });
  gcalls.on('notice', n => toast(t(n === 'bt-voice' ? 'btVoice' : n === 'net-voice' ? 'netVoice' : n === 'no-cam' ? 'noCam' : n === 'no-torch' ? 'noTorch' : n === 'no-mic-real' ? 'noMicReal' : 'noMic')));
  gcalls.on('incoming', c => {
    const g = core.groups.get(c.grp), text = t('groupCallFrom', core.displayName(c.from)) + (g ? ' — ' + g.name : '');
    if (native.popup) native.popup({ kind: 'gcall', who: c.from, ref: c.grp, title: g ? g.name : t('brand'), body: text, tag: '📞 ' + t('groupCall'),
      actions: [{ id: 'close', label: t('close'), style: 'plain' }, { id: 'open', label: '📞 ' + t('open'), style: 'ok' }], ttl: 45000 });
    else native.attention(t('brand'), text, 'call');
    native.focus && native.focus();
  });
  gcalls.on('activity', gid => { if (ui.chat === gid) renderHead(); });
  games.on('going', gid => { if (ui.chat === gid) renderHead(); });
  games.on('full', () => toast(t('gameFull'), 5000));
  // someone asks to join the call this device is in (and this device may let them in)
  gcalls.on('ask', ({ who }) => { sounds.play('msg'); toast(t('gcallWantsIn', core.displayName(who)), 6000); if (ui.callMin) { ui.callMin = false; renderGroupCall(gcalls._last); } });
  gcalls.on('asked', ({ grp, ok, why }) => {
    if (ui.chat === grp) renderHead();
    if (ok === false && why !== 'cancelled') toast(t(why === 'refused' ? 'gcallRefused' : 'gcallNoAnswer'), 5000);
  });
  // rung, then the caller hung up before anyone answered: the ringing and its card go at once
  gcalls.on('missed', () => { if (native.popupClose) native.popupClose('gcall'); });
  calls.on('local', s => { const v = $('#call video.local'); if (v) { v.muted = true; v.srcObject = s; } });
  calls.on('remote', s => attachRemote(s));
  calls.on('incoming', c => {
    const who = core.displayName(c.peer);
    if (native.incomingCall) native.incomingCall({ cid: c.cid, who: c.peer, name: who, video: c.video, labels: { answer: c.video ? t('answerVoice') : t('accept'), video: t('answerVideo'), decline: t('decline'), title: c.video ? t('incomingVideo') : t('incomingVoice') } });
    else native.attention(t('brand'), t('notifCall', who), 'call');
    native.focus && native.focus();
  });
  window.addEventListener('focus', () => { if (ui.chat) markRead(ui.chat); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && ui.chat) markRead(ui.chat); });
  document.addEventListener('click', () => closeMenu());
  core.on('pins', () => renderList());
  core.on('invites', () => { renderList(); if (ui.dialog === 'invites') invitesDialog(); });
  core.on('invited', inv => onInvited(inv));
  document.addEventListener('pointerdown', e => document.body.classList.toggle('touch', e.pointerType === 'touch'), true);
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (closeTopLayer()) return;
    if ($('#menu')) { closeMenu(); return; }
    if (ui.dialog) { closeDialog(); return; }
    if (ui.sel) { exitSelect(); return; }
    gui.back();                                                     // nothing else open: make the game window small
  });
}

// ------------------------------------------------------------------ first start
function onboarding() {
  let avatar = 'av:' + Math.floor(Math.random() * AVATAR_COUNT);
  const name = h('input', { type: 'text', maxlength: 40, placeholder: t('namePh'), value: suggestName() });
  const grid = avatarGrid(() => avatar, v => { avatar = v; });
  const go = h('button', { class: 'btn primary wide', onclick: async () => {
    if (!name.value.trim()) { name.focus(); toast(t('nameRequired')); return; }
    go.disabled = true;
    await core.saveProfile(name.value, avatar);
    render();
    if (!localStorage.getItem(TOUR) && !core.info.noTour) tour();          // the first time on this device: the guided steps
  } }, t('start'));
  clear($('#root')).append(h('div', { class: 'onboard' }, h('div', { class: 'card' },
    h('img', { class: 'logo', src: 'logo.png', alt: '' }),
    h('h1', { text: t('welcomeTitle') }), h('p', { text: te('welcomeText') }),
    h('label', { class: 'field' }, h('span', { text: t('yourName') }), name),
    h('div', { class: 'field' }, h('span', { text: t('pickAvatar') }), grid),
    h('div', { class: 'section' }, go),
    // an account already on another device: brought here, with its chats (linked devices)
    h('div', { class: 'section' }, h('button', { class: 'btn wide ghost', id: 'objoin', type: 'button', onclick: async e => {
      e.currentTarget.disabled = true;
      await core.saveProfile(name.value.trim() || suggestName(), avatar);
      render(); linkJoinDialog();
    } }, icon('smartphone'), t('acctJoinHere'))),
    A.list().length > 1 ? h('div', { class: 'section' }, h('button', { class: 'btn wide ghost', id: 'obback', type: 'button', onclick: async () => {
      if (native.net.irohForget) await native.net.irohForget().catch(() => {});
      await S.wipe(); A.forget(A.current()); location.reload();
    } }, icon('back'), t('acctBackTo', A.list().find(a => a.slot !== A.current()).name || '?'))) : null,
    h('p', { class: 'lockline' }, icon('lock'), te('privacyText')),
  )));
  name.addEventListener('keydown', e => { if (e.key === 'Enter') go.click(); });
  name.focus();
  // came from "link it in a new account": straight to the linking, the name comes from the other device
  if (localStorage.getItem(JOIN_NEXT)) { const slot = localStorage.getItem(JOIN_NEXT); localStorage.removeItem(JOIN_NEXT); if (slot === A.current()) $('#objoin').click(); }
}
function suggestName() { const u = core.info && core.info.user; return u ? u.charAt(0).toUpperCase() + u.slice(1) : ''; }

function avatarGrid(get, set) {
  const grid = h('div', { class: 'avgrid' });
  const draw = () => {
    clear(grid);
    const cur = get();
    if (cur && cur.startsWith('data:')) grid.append(h('button', { class: 'sel', type: 'button' }, h('img', { src: cur, alt: '' })));
    for (let i = 0; i < AVATAR_COUNT; i++) {
      const v = 'av:' + i;
      grid.append(h('button', { type: 'button', class: cur === v ? 'sel' : '', onclick: () => { set(v); draw(); } }, h('img', { src: builtin(i), alt: '' })));
    }
    const file = h('input', { type: 'file', accept: 'image/*', class: 'hidden', onchange: async () => {
      if (!file.files[0]) return;
      try { set(await photoFromFile(file.files[0])); draw(); } catch (e) { toast('✗'); }
    } });
    grid.append(h('button', { type: 'button', class: 'up', title: t('uploadPhoto'), onclick: () => file.click() }, icon('camera')), file);
  };
  draw();
  return grid;
}

// ------------------------------------------------------------------ frame
function render() {
  const root = clear($('#root'));
  root.append(h('div', { class: 'app', id: 'app' },
    topBar(),
    h('div', { class: 'body' },
      h('aside', { class: 'side' },
        h('div', { class: 'me', id: 'me' }),
        h('label', { class: 'search' }, icon('search'), h('input', { type: 'search', placeholder: t('search'), value: ui.filter, oninput: e => { ui.filter = e.target.value; renderList(); } })),
        h('div', { id: 'permbar' }),
        h('div', { id: 'nearby' }),
        listHands(h('div', { class: 'list', id: 'list' }))),
      h('main', { class: 'main', id: 'main' }))));
  renderMe(); renderList(); renderPermBar();
  if (ui.chat) openChat(ui.chat); else renderWelcome();
}

// ------------------------------------------------------------------ the output of a call (2.4.9)
const OUT_ICON = { speaker: 'speaker', earpiece: 'earpiece', wired: 'headphones', bt: 'bluetooth' };
const OUT_LABEL = { speaker: 'speakerOn', earpiece: 'speakerOff', wired: 'outWired', bt: 'outBt' };
/** The output button of a call: with only the earpiece and the speaker, a tap switches; with a headset, a tap lists them. */
function outButton(c, eng, btn, id) {
  const r = ui.route, have = r && r.have.length ? r.have : ['earpiece', 'speaker'];
  const now = r && OUT_ICON[r.now] ? r.now : (c.speaker ? 'speaker' : 'earpiece');
  const many = have.some(k => k === 'wired' || k === 'bt');
  const label = t(OUT_LABEL[now]);
  const b = btn(now === 'speaker' ? 'on' : now === 'bt' || now === 'wired' ? 'on' : '', OUT_ICON[now], label, e => {
    if (e) e.stopPropagation();       // 2.5.2: or the same tap reaches the page and closes the menu at once (with a headset: no choice)
    if (!many) { eng.setOut(now === 'speaker' ? 'earpiece' : 'speaker'); return; }
    const rect = (e && e.currentTarget ? e.currentTarget : document.getElementById(id)).getBoundingClientRect();
    popMenu(rect.left, rect.top - 8, ['bt', 'wired', 'earpiece', 'speaker'].filter(k => have.includes(k))
      .map(k => [OUT_ICON[k], t(OUT_LABEL[k]) + (k === now ? ' ✓' : ''), () => eng.setOut(k)]));
  }, id);
  return b;
}

function topBar() {
  const dark = document.documentElement.dataset.theme !== 'light';
  return h('header', { class: 'bar' },
    h('img', { class: 'logo white', src: 'logo-white.png', alt: '' }),      // 2.5.5: the white mark, the same as the icons
    h('div', { class: 'title' }, t('brand'), h('small', { text: 'GT-SHARIK' })),
    core && core.profile ? myStatusChip() : null,
    h('div', { class: 'grow' }),
    // 2.5.6: the buttons together, to go under the title (and wrap among themselves) when the line is too short
    h('div', { class: 'bartools' },
    lock.opens ? h('button', { class: 'chip', id: 'locknow', title: t('lockNow'), 'aria-label': t('lockNow'), onclick: () => lockNow() }, icon('lock')) : null,
    // 2.4.9: the file gallery at hand (2.5.0: behind the settings' lock when there is one)
    h('button', { class: 'chip', id: 'galbtn', title: t('secFiles'), 'aria-label': t('secFiles'), onclick: () => galleryDialog() }, icon('image')),
    h('button', { class: 'chip', title: t('tipLang'), onclick: () => { setLang(getLang() === 'ar' ? 'en' : 'ar'); render(); } }, icon('translate'), h('span', { class: 'txt', text: t('lang') })),
    h('button', { class: 'chip', title: t('tipTheme'), onclick: () => { setTheme(dark ? 'light' : 'dark'); render(); } }, icon(dark ? 'sun' : 'moon'), h('span', { class: 'txt', text: dark ? t('themeLight') : t('themeDark') })),
    h('button', { class: 'chip', id: 'setbtn', title: t('tipSettings'), 'aria-label': t('tipSettings'), onclick: () => settingsDialog() }, icon('gear'))));
}
// ------------------------------------------------------------------ my status and "invisible" (2.5.4)
// 2.5.5: none of the ready statuses' own emoji again (filtered below as well, should a ready one be added)
const STATUS_EMOJI_PICK = ['🙂', '😊', '😎', '🤓', '🥳', '😂', '🤩', '😇', '🤔', '🙏', '💪', '🙌', '❤️', '🔥', '⭐', '🎉', '🎂', '☕', '🍿', '🎮', '🎨', '🎵', '🎬', '💻', '📞', '🏠', '🏖️', '🌴', '🏃', '⚽', '👶', '🐱', '🌙', '☀️', '🌧️', '🔇'];
const STATUS_EMOJI = { meeting: '👥', work: '💼', study: '📚', busy: '⛔', sleep: '😴', travel: '✈️', drive: '🚗', gym: '🏋️', shop: '🛒', eat: '🍽️', pray: '🕌', sick: '🤒' };
/** A status as words, with its emoji: the known ones in the reader's language, one's own as it was written. */
function statusText(st) {
  if (!st) return '';
  if (st.k === 'x') return [st.e, st.x].filter(Boolean).join(' ');
  return STATUS_EMOJI[st.k] + ' ' + t('st_' + st.k);
}
/** Beside the logo: how I am shown now (online, invisible, or my status); a tap changes it. */
function myStatusChip() {
  const p = core.profile, away = !!p.away;
  const txt = p.st ? statusText(p.st) : t(away ? 'presAway' : 'presOn');
  return h('button', { class: 'stchip' + (away ? ' away' : '') + (p.st ? ' has' : ''), id: 'stchip', type: 'button', title: t('stTitle'), 'aria-label': t('stTitle') + ': ' + txt, onclick: () => statusDialog() },
    h('i', { class: 'stdot' }), h('span', { class: 'sttxt', dir: 'auto', text: txt }));
}
function statusDialog() {
  const p = core.profile;
  const save = async (st, away) => { await core.setStatus(st, away); refreshBar(); renderMe(); closeDialog(); toast(t('stSaved')); };
  const pres = h('div', { class: 'seg', id: 'stpres' },
    h('button', { class: 'btn' + (!p.away ? ' primary' : ''), id: 'preson', type: 'button', onclick: () => save(undefined, false) }, h('i', { class: 'stdot' }), t('presOn')),
    h('button', { class: 'btn' + (p.away ? ' primary' : ''), id: 'presaway', type: 'button', onclick: () => save(undefined, true) }, h('i', { class: 'stdot off' }), t('presAway')));
  const grid = h('div', { class: 'stgrid', id: 'stgrid' }, STATUS_KEYS.map(k => h('button', { class: 'stpick' + (p.st && p.st.k === k ? ' on' : ''), type: 'button', 'data-st': k,
    onclick: () => save({ k }) }, h('span', { class: 'ste', text: STATUS_EMOJI[k] }), h('span', { text: t('st_' + k) }))));
  const own = h('input', { id: 'stown', maxlength: 40, dir: 'auto', placeholder: t('stOwn'), value: p.st && p.st.k === 'x' ? p.st.x || '' : '' });
  // 2.5.5: the emoji of one's own status is picked from a few, not typed
  let pick = p.st && p.st.k === 'x' ? p.st.e || '' : '';
  const emo = h('button', { id: 'stownemo', class: 'stemo', type: 'button', title: t('stEmoji'), 'aria-label': t('stEmoji'), 'aria-expanded': 'false', text: pick || '🙂',
    onclick: () => { const open = grid2.hidden; grid2.hidden = !open; emo.setAttribute('aria-expanded', String(open)); } });
  const grid2 = h('div', { class: 'stemogrid', id: 'stemogrid', hidden: true, role: 'listbox' },
    STATUS_EMOJI_PICK.filter(e => !Object.values(STATUS_EMOJI).includes(e)).map(e => h('button', { type: 'button', class: 'stemopick' + (e === pick ? ' on' : ''), role: 'option', 'data-e': e, text: e,
      onclick: () => { pick = e; emo.textContent = e; grid2.hidden = true; emo.setAttribute('aria-expanded', 'false'); for (const b of grid2.children) b.classList.toggle('on', b.dataset.e === e); own.focus(); } })));
  dialog('status', t('stTitle'), [
    h('b', { text: t('presTitle') }), pres, h('p', { class: 'hint', text: t('presHint') }),
    h('b', { text: t('stSay') }), grid,
    h('form', { class: 'strow', onsubmit: e => { e.preventDefault(); const st = cleanStatus({ k: 'x', x: own.value, e: pick }); if (st) save(st); } }, emo, own, h('button', { class: 'btn primary', type: 'submit', id: 'stownsave' }, icon('check'))), grid2,
    p.st ? h('button', { class: 'btn wide', id: 'stclear', type: 'button', onclick: () => save(null) }, icon('close'), t('stClear')) : null,
    h('p', { class: 'hint', text: t('stHint') })]);
}
function setTheme(th) { document.documentElement.dataset.theme = th; localStorage.setItem('sharik.theme', th); }
// 2.5.2: the size of the text, for the whole interface and the writing fields (as boot.js applies it on start)
const TEXT_SIZES = { s: 0.9, m: 1, l: 1.12, xl: 1.25, xxl: 1.4 };
const textSize = () => TEXT_SIZES[localStorage.getItem('sharik.textsize')] ? localStorage.getItem('sharik.textsize') : 'm';
// 2.5.2: the look of the emoji, in the messages and the writing fields: the system's own, or a font the app carries
// (2.5.4: Twemoji, Fluent flat, OpenMoji in colour, OpenMoji in lines). Only for this device; nothing is sent.
const EMOJI_STYLES = EMOJI_SETS;
const emojiStyle = currentSet;
function setEmojiStyle(k) {
  if (!EMOJI_STYLES.includes(k)) return;
  localStorage.setItem('sharik.emoji', k);
  if (k === 'system') delete document.documentElement.dataset.emoji; else document.documentElement.dataset.emoji = k;
}
/** The styles side by side, each drawn in its own font: chosen with a tap. */
function emojiStylePicker(after) {
  const box = h('div', { class: 'emostyles', id: 'emostyles', role: 'radiogroup', 'aria-label': t('emoStyle') });
  const draw = () => {
    clear(box);
    for (const k of EMOJI_STYLES) {
      const sample = inSet(h('span', { class: 'emosample', text: '😀👍❤️🎉🐟' }), k);
      if (k === 'system') sample.style.setProperty('font-family', 'system-ui, sans-serif');
      box.append(h('button', { class: emojiStyle() === k ? 'on' : '', type: 'button', role: 'radio', 'aria-checked': String(emojiStyle() === k), 'data-emo': k,
        onclick: e => { e.stopPropagation(); setEmojiStyle(k); draw(); if (after) after(k); } }, sample, h('small', { text: t('emo_' + k) })));
    }
  };
  draw();
  return box;
}
function setTextSize(k) { if (!TEXT_SIZES[k]) return; localStorage.setItem('sharik.textsize', k); document.documentElement.style.setProperty('--ts', String(TEXT_SIZES[k])); }

function avatar(id, cls = '') {
  const isGroup = id && id.startsWith('g:');
  const wrap = h('div', { class: 'av ' + cls + (isGroup ? ' group' : '') });
  if (isGroup) { const g = core.groups.get(id); wrap.append(...groupFace(g && g.pic, !!g && core.isChannel(g))); }
  else if (id === core.myId) wrap.append(h('img', { src: avatarUrl(core.profile.avatar, id), alt: '' }));
  else { const c = core.contacts.get(id); wrap.append(h('img', { src: avatarUrl(c && c.avatar, id), alt: '' })); if (core.seenOnline(id)) wrap.append(h('i', { class: 'dot' })); }
  return wrap;
}

/** A group's or channel's face (2.4.0): its photo or emblem, always with a small mark that says "a group", or the plain one. */
function groupFace(pic, chan) {
  const mark = () => h('i', { class: 'gmark', 'aria-hidden': 'true' }, icon(chan ? 'bell' : 'users'));
  if (groupPic(pic) && isPhoto(pic)) return [h('img', { src: pic, alt: '' }), mark()];
  if (groupPic(pic)) { const [ic, a, b] = GROUP_EMBLEMS[Number(pic.slice(3))]; const e = h('div', { class: 'gav' }, icon(ic)); e.style.background = `linear-gradient(135deg, ${a}, ${b})`; return [e, mark()]; }
  return [h('div', { class: 'gav' }, icon('users'))];
}
/** The owner or an admin picks the group's picture: an emblem, a photo of their own (small: it travels with the group), or none. */
function groupPicPicker(g, get, set) {
  const chan = core.isChannel(g), box = h('div', { class: 'section', id: 'gpicbox' });
  const file = h('input', { type: 'file', accept: 'image/*', class: 'hidden', onchange: async () => {
    const f = file.files[0]; file.value = ''; if (!f) return;
    try { set(await photoFromFile(f, 160, 50000)); draw(); } catch (e) { toast(t('picBad')); }
  } });
  const draw = () => {
    const cur = get();
    clear(box).append(h('b', { text: t(chan ? 'channelPic' : 'groupPic') }),
      h('div', { class: 'gpicrow' }, h('div', { class: 'av lg group' }, ...groupFace(cur, chan)), h('p', { class: 'hint', text: t('groupPicHint') })),
      h('div', { class: 'gpicgrid' }, GROUP_EMBLEMS.map((_, i) => h('button', { type: 'button', class: 'gpicth' + (cur === 'gl:' + i ? ' on' : ''), 'data-emblem': i, 'aria-pressed': String(cur === 'gl:' + i), onclick: () => { set('gl:' + i); draw(); } }, h('div', { class: 'av md group' }, ...groupFace('gl:' + i, chan)))),
        h('button', { type: 'button', class: 'gpicth up', id: 'gpicup', title: t('uploadPhoto'), 'aria-label': t('uploadPhoto'), onclick: () => file.click() }, icon('camera')),
        cur ? h('button', { type: 'button', class: 'gpicth none', id: 'gpicnone', title: t('picNone'), 'aria-label': t('picNone'), onclick: () => { set(null); draw(); } }, icon('close')) : null), file);
  };
  draw();
  return box;
}

function renderMe() {
  A.remember(A.current(), core.profile.name, core.profile.avatar);
  put(clear($('#me')),
    h('button', { title: t('tipSettings'), onclick: () => settingsDialog() }, avatar(core.myId, 'sm')),
    h('button', { class: 'who', id: 'netstate', onclick: netDialog }, h('b', { dir: 'auto', text: core.profile.name }), h('span', {})),
    h('button', { class: 'iconbtn', id: 'acctbtn', title: t('acctMenu'), 'aria-label': t('acctMenu'), onclick: e => accountsMenu(e) }, icon('chevronDown')),     // 2.5.4: always, with the status
    // 2.5.6: the row's buttons together: on a line of their own when the name would otherwise be squeezed
    h('div', { class: 'meacts' },
    h('button', { class: 'iconbtn', id: 'playalone', title: t('tipPlay'), 'aria-label': t('tipPlay'), onclick: () => gui.pickLocal(dialog, closeDialog) }, icon('gamepad')),
    h('button', { class: 'iconbtn', id: 'newgroupbtn', title: t('tipGroup'), onclick: e => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect();
      popMenu(r.left, r.bottom, [['group', t('newGroup'), () => groupDialog('group')], ['volume', t('newChannel'), () => groupDialog('channel')]]); } }, icon('group')),
    h('button', { class: 'iconbtn primary', title: t('tipAdd'), onclick: addDialog }, icon('personAdd'))));
  paintNet();
}

// ------------------------------------------------------------------ the guide (the first time, and from the settings)
// One step at a time, each with what to do right there: the way to reach the others (home network only, or the internet
// too), the permissions, the lock, adding someone. Nothing is changed without the person choosing it.
const TOUR = 'sharik.tour';
function tour(at = 0, fromSettings = false) {
  const phone = native.platform === 'phone', global = core.info.edition === 'global' && !!native.net.setIroh;
  const steps = [
    { k: 'hello', title: t('tourHelloT'), body: () => [h('p', { text: te('tourHello') }),
      h('ul', { class: 'tourlist' }, ['tourHello1', 'tourHello2', 'tourHello3'].map(x => h('li', { text: t(x) })))] },
    { k: 'net', title: t('tourNetT'), body: () => {
      if (!global) return [h('p', { text: t('tourNetLocal') }), h('p', { class: 'hint' }, icon('info'), t('tourNetLocalMore'))];
      const box = h('div', { class: 'tournet' });
      const draw = () => {
        clear(box);
        box.append(h('div', { class: 'tourpick' },
          h('button', { class: 'tourcard' + (!core.iroh ? ' on' : ''), id: 'tourlocal', type: 'button', onclick: async () => { if (core.iroh) await core.setIroh(false); draw(); } },
            icon('house'), h('b', { text: t('tourNetHome') }), h('span', { text: t('tourNetHomeHint') })),
          h('button', { class: 'tourcard' + (core.iroh ? ' on' : ''), id: 'tournetall', type: 'button', onclick: async e => { e.currentTarget.disabled = true; if (!core.iroh) await core.setIroh(true); if (!core.iroh) toast(t('tourNetFailed'), 6000); draw(); } },
            icon('globe'), h('b', { text: t('tourNetFar') }), h('span', { text: t('tourNetFarHint') }))));
        if (core.iroh) box.append(h('div', { class: 'section notice', id: 'tournext' }, h('b', { text: t('tourNetNext') }),
          h('ol', { class: 'tourlist' }, ['tourNetStep1', 'tourNetStep2', 'tourNetStep3'].map(x => h('li', { text: t(x) }))),
          h('div', { class: 'fp irkey', dir: 'ltr', text: core.iroh.match(/.{1,8}/g).join(' ') }),
          h('button', { class: 'btn', type: 'button', onclick: () => navigator.clipboard.writeText(core.iroh).then(() => toast(t('copied'))) }, icon('copy'), t('tourCopyKey'))));
        else box.append(h('p', { class: 'hint' }, icon('shield'), t('tourNetHomeSafe')));
      };
      draw(); return [h('p', { text: t('tourNetAsk') }), box];
    } },
    { k: 'perms', title: t('tourPermsT'), body: () => {
      const media = h('div', { class: 'bglist', id: 'tourmedia' });
      const row = (k, ic, title, hint, ask) => {
        const b = h('button', { class: 'btn gold', 'data-perm': k, type: 'button', onclick: async () => { b.disabled = true; const ok = await ask().then(() => true, () => false); b.replaceWith(h('span', { class: ok ? 'okl' : 'nol', text: t(ok ? 'bgAllowed' : 'tourRefused') })); } }, t('bgAllow'));
        return h('div', { class: 'perm' }, h('span', { class: 'pi' }, icon(ic)), h('div', { class: 'pt' }, h('b', { text: t(title) }), h('span', { text: t(hint) })), b);
      };
      const stopAll = s => s.getTracks().forEach(x => x.stop());
      media.append(row('mic', 'mic', 'tourMic', 'tourMicHint', () => micStream().then(stopAll)),
        row('cam', 'video', 'tourCam', 'tourCamHint', () => navigator.mediaDevices.getUserMedia({ video: true }).then(stopAll)));
      const rest = native.background ? SECTION_BODY.background()[0] : null;
      // 2.4.4: on the phone, one button for all of them (then the step is drawn again, each with what it now is)
      const all = phone && native.background ? h('button', { class: 'btn primary wide', id: 'tourpermall', type: 'button', onclick: async () => {
        all.disabled = true; await askAllPerms(); all.replaceWith(h('p', { class: 'okl', text: t('permAllAsked') }));
        media.querySelectorAll('button[data-perm]').forEach(b => b.click());
      } }, icon('circleCheck'), t('permAllGo')) : null;
      return [h('p', { text: t(phone ? 'tourPermsPhone' : 'tourPermsPc') }), all, media, ...[rest].flat(3).filter(Boolean)];
    } },
    // three ways, each under its own heading (2.4.0): someone near (the home network or Bluetooth), someone far (by key,
    // the GLOBAL edition), and this same account on another device of yours
    { k: 'add', title: t('tourAddT'), body: () => {
      const go = (id, ic, label, fn) => h('button', { class: 'btn wide', id, type: 'button', onclick: () => { localStorage.setItem(TOUR, 'done'); closeDialog(); fn(); } }, icon(ic), label);
      const way = (id, ic, title, text, items, btn) => h('section', { class: 'tourway', id }, h('h3', {}, icon(ic), h('span', { text: title })), h('p', { text }),
        items ? h('ol', { class: 'tourlist' }, items.map(x => h('li', { text: t(x) }))) : null, btn);
      return [h('p', { class: 'muted', text: t('tourWays') }),
        way('tourwaylocal', 'house', t('tourWayLocalT'), t('tourWayLocal'), ['tourAdd1', 'tourAdd2', 'tourAdd3'], go('touradd', 'personAdd', t('tourAddNow'), addDialog)),
        way('tourwayfar', 'globe', t('tourWayFarT'), t(global ? 'tourWayFar' : 'tourWayFarLocal'), global ? ['tourNetStep1', 'tourNetStep2', 'tourNetStep3'] : null,
          global ? go('tourfar', 'globe', t('tourWayFarGo'), () => settingsDialog('remote')) : null),
        way('tourwaylink', 'link', t('tourWayLinkT'), t('tourWayLink'), ['tourWayLink1', 'tourWayLink2', 'tourWayLink3'], go('tourlink', 'link', t('tourWayLinkGo'), () => settingsDialog('devices'))),
        h('p', { class: 'hint' }, icon('shield'), t('tourAddSafe'))];
    } },
    { k: 'lock', title: t('tourLockT'), body: () => [h('p', { text: t('tourLock') }),
      h('button', { class: 'btn wide', id: 'tourlock', type: 'button', onclick: () => { localStorage.setItem(TOUR, 'done'); closeDialog(); settingsDialog('privacy'); } }, icon('lock'), t(lock.on ? 'tourLockChange' : 'tourLockNow'))] },
    { k: 'more', title: t('tourMoreT'), body: () => [h('ul', { class: 'tourlist' }, ['tourMore1', 'tourMore2', 'tourMore3', 'tourMore4'].map(x => h('li', { text: t(x) }))),
      h('p', { class: 'hint' }, icon('bulb'), t('tourAgain'))] },
  ];
  at = Math.max(0, Math.min(steps.length - 1, at));
  const s = steps[at], last = at === steps.length - 1;
  const end = () => { localStorage.setItem(TOUR, 'done'); closeDialog(); };
  const dots = h('div', { class: 'tourdots', 'aria-hidden': 'true' }, steps.map((_, i) => h('i', { class: i === at ? 'on' : i < at ? 'done' : '' })));
  dialog('tour', s.title, [h('div', { class: 'tour', 'data-step': s.k }, dots, s.body())],
    [h('button', { class: 'btn ghost', id: 'tourskip', type: 'button', onclick: end }, t(last ? 'close' : 'tourSkip')),
      at > 0 ? h('button', { class: 'btn', id: 'tourprev', type: 'button', onclick: () => tour(at - 1, fromSettings) }, t('tourPrev')) : null,
      h('button', { class: 'btn primary', id: 'tournext2', type: 'button', onclick: () => last ? end() : tour(at + 1, fromSettings) }, t(last ? 'tourDone' : 'tourNextBtn'))],
    // back: a step back; at the first step, to the settings it was opened from
    at > 0 ? () => tour(at - 1, fromSettings) : fromSettings ? () => { ui.setPass = true; settingsDialog(); } : null);
}

// ------------------------------------------------------------------ several accounts (accounts.js)
/** Another account: the app starts again on it (its own lock asks for its own password). */
function switchAccount(slot) {
  if (slot === A.current()) return;
  if (calls.call || gcalls.call || (games.s && games.s.step === 'playing')) { toast(t('acctBusy'), 5000); return; }
  A.use(slot); location.reload();
}
const JOIN_NEXT = 'sharik.joinNext';                  // the new account goes straight to linking (one time)
function addAccount(join = false) {
  if (calls.call || gcalls.call || (games.s && games.s.step === 'playing')) { toast(t('acctBusy'), 5000); return; }
  const slot = A.add(); if (!slot) { toast(t('acctFull', A.MAX_ACCOUNTS)); return; }
  if (join === true) localStorage.setItem(JOIN_NEXT, slot); else localStorage.removeItem(JOIN_NEXT);
  A.use(slot); location.reload();
}
const acctPic = a => h('div', { class: 'av sm' }, h('img', { src: avatarUrl(a.avatar, a.slot || 'main'), alt: '' }));
function accountsMenu(e) {
  e.stopPropagation();
  const others = A.list().filter(a => a.slot !== A.current());
  const p = core.profile;
  const items = [['smile', t('stTitle'), () => statusDialog()],
    ['eyeOff', p.away ? t('presBack') : t('presGoAway'), async () => { await core.setStatus(undefined, !p.away); refreshBar(); toast(t(p.away ? 'presOnNow' : 'presAwayOn')); }],
    ...others.map(a => ['user', a.name || '?', () => switchAccount(a.slot)])];
  if (A.list().length < A.MAX_ACCOUNTS) items.push(['plus', t('acctAdd'), addAccount]);
  items.push(['gear', t('acctManage'), () => settingsDialog('accounts')]);
  const r = e.currentTarget.getBoundingClientRect();
  popMenu(r.left, r.bottom, items, h('div', { class: 'menuhead' }, t('acctSwitch')));
}

/** A text that differs for a pattern. */
const tl = k => lock.pattern ? k + 'P' : k;
/** A text that differs by edition: the global one also reaches over the internet. */
const te = k => t(core.info.edition === 'global' ? k + 'G' : k);

// ------------------------------------------------------------------ the app's lock (lock.js)
const markRead = id => { if (!lock.locked) core.markRead(id); };       // nobody read what is behind the lock
/** fn now, or once the password is given. call: answering a call, which the person may allow without it. */
function unlocked(fn, call) {
  if (!lock.locked || (call && lock.rec.calls)) { fn(); return; }
  ui.lockAsk = fn; drawLock();
}
/** fn once the person has shown again who they are: the settings are not for whoever finds the app open. */
function confirmMe(fn) { if (!lock.on) { fn(); return; } ui.gate = fn; drawLock(); }
/** The same as a promise: true once the lock (or the fingerprint) was given, false when it was turned away (2.5.4). */
function askMe() { if (!lock.on) return Promise.resolve(true); return new Promise(res => { ui.gateNo = () => res(false); ui.gate = () => res(true); drawLock(); }); }
// 2.5.4: notes to myself can ask for the lock each time they are opened; leaving the app closes them again
const notesLocked = () => lock.on && localStorage.getItem('sharik.notesLock') === '1';
document.addEventListener('visibilitychange', () => { if (document.hidden && notesLocked()) { ui.notesOk = false; if (ui.chat && core.isNotes(ui.chat)) closeChat(); } });
function resetEnd() { ui.reset = 0; drawLock(true); }
function lockCancel() { if (ui.reset) { resetEnd(); return; } const no = ui.gateNo; ui.lockAsk = null; ui.gate = null; ui.gateNo = null; drawLock(); if (no) no(); }
/** Deleting (and what cannot be undone, 2.4.0): asks the lock first when the person chose so. True once shown. */
function guardDel() { if (!lock.dels) return Promise.resolve(true); return new Promise(res => { ui.gateNo = () => res(false); ui.gate = () => res(true); drawLock(); }); }
/** A password field that can be looked at before it is used. */
function pwField(id, label, auto = 'new-password') {
  const inp = h('input', { type: 'password', id, maxlength: 200, autocomplete: auto, placeholder: label, 'aria-label': label });
  const eye = h('button', { class: 'iconbtn pweye', type: 'button', title: t('pwShow'), 'aria-label': t('pwShow'), 'aria-pressed': 'false', onclick: () => {
    const on = inp.type === 'password'; inp.type = on ? 'text' : 'password';
    eye.replaceChildren(icon(on ? 'eyeOff' : 'eye')); eye.title = t(on ? 'pwHide' : 'pwShow'); eye.setAttribute('aria-label', eye.title); eye.setAttribute('aria-pressed', String(on)); inp.focus();
  } }, icon('eye'));
  return { inp, hide: () => { if (inp.type !== 'password') eye.click(); }, box: h('div', { class: 'pwf' }, inp, eye) };
}
function lockNow() {
  if (!lock.opens || lock.locked) return;
  lock.locked = true; ui.leftAt = 0; ui.lockAsk = null; ui.gate = null; ui.reset = 0; ui.setPass = false;
  // a call made small would be out of reach behind the lock: it takes the screen again, to be heard and ended
  if (ui.callMin) { ui.callMin = false; if (calls.call) calls._state(); else if (gcalls.call) renderGroupCall(gcalls._last); }
  drawLock();
}
/** The lock's screen: over everything but a call's own screen (a call can always be declined or ended). */
function drawLock(quiet) {
  const old = $('#lock'), on = lock.locked || !!ui.gate, kind = ui.reset ? 'reset' : lock.locked ? 'lock' : 'gate', ask = !!(ui.lockAsk || ui.gate);
  document.body.classList.toggle('locked', on);
  for (const s of ['#root', '#modals', '#game', '#gchatpane']) { const e = $(s); if (e) e.inert = on; }
  if (!on) { if (old) old.remove(); return; }
  if (kind === 'reset') { if (!old || old.dataset.kind !== kind) { if (old) old.remove(); document.body.append(resetScreen()); } return; }
  if (old && old.dataset.kind === kind) { old.classList.toggle('front', ask); $('#lockcancel').classList.toggle('hidden', !ask); $('#lockpw').focus(); if (ui.lockAsk) bioStart(); return; }
  if (old) old.remove();
  const msg = h('p', { class: 'lockmsg', id: 'lockmsg', role: 'alert' });
  const submit = async v => {
    if (ui.lockBusy || !v) return;
    ui.lockBusy = true; tick();
    const r = await lock.check(v).catch(() => 'wrong');
    ui.lockBusy = false;
    if (r !== 'ok') { tick(); if (r === 'wrong') msg.textContent = t(tl('lockWrong')); if (pad) { pad.clear(); pad.focus(); } else pw.focus(); return; }
    lockOpened(true);
  };
  // a pattern too short to be one is a slip of the finger, not a try
  const pad = lock.pattern ? patternPad(h, 'lockpw', t('lockPat'), v => { if (v.length < DOTS) { pad.clear(); msg.textContent = t('lockPatShort', DOTS); return; } submit(v); }) : null;
  const f = pad ? null : pwField('lockpw', t('lockPw'), 'off'), pw = pad ? pad.el : f.inp;
  const go = pad ? null : h('button', { class: 'btn primary wide', id: 'lockgo', type: 'submit' }, icon('lock'), t('lockOpen'));
  const tick = () => {
    if (!msg.isConnected) { clearInterval(timer); return; }
    const w = ui.lockBusy ? 0 : lock.wait(), no = w > 0 || !!ui.lockBusy; if (pad) pad.disable(no); else go.disabled = no;
    if (w > 0) msg.textContent = t('lockWait', duration(w)); else if (msg.dataset.wait) msg.textContent = '';
    msg.dataset.wait = w > 0 ? '1' : '';
  };
  const timer = setInterval(tick, 500);
  const box = h('form', { class: 'lockbox', onsubmit: e => { e.preventDefault(); if (pad || ui.lockBusy) return; const v = pw.value; pw.value = ''; f.hide(); submit(v); } },
    h('img', { src: 'logo.png', alt: '' }), h('b', { text: t(kind === 'gate' ? tl('lockGate') : 'lockTitle') }), pad ? pad.el : f.box, msg, go,
    lock.rec.bio && native.bio ? h('button', { class: 'lockforgot', id: 'lockforgot', type: 'button', onclick: () => bioAsk(true) }, t(tl('lockForgot'))) : null,
    h('button', { class: 'btn wide ghost' + (ask ? '' : ' hidden'), id: 'lockcancel', type: 'button', onclick: lockCancel }, t('cancel')),
    // the fingerprint at the bottom: it blinks while the sensor waits, and the pattern or the password can be given meanwhile
    lock.rec.bio && native.bio ? h('div', { class: 'lockfpbox' },
      h('button', { class: 'lockfp', id: 'lockbio', type: 'button', title: t('lockBioUse'), 'aria-label': t('lockBioUse'), onclick: () => bioAsk() }, icon('finger')),
      h('span', { class: 'lockfphint', id: 'lockfphint', text: t(native.bio.listen ? (pad ? 'lockBioHint' : 'lockBioHintPw') : 'lockBioTap') })) : null);
  document.body.append(h('div', { class: 'lockscreen' + (ask ? ' front' : ''), id: 'lock', 'data-kind': kind, role: 'dialog', 'aria-modal': 'true', 'aria-label': t(kind === 'gate' ? tl('lockGate') : 'lockTitle') }, box));
  tick(); if (quiet || !(lock.rec.bio && native.bio)) pw.focus();
  if (!quiet) bioStart();
}
/**
 * A new password or a new pattern, given twice. old: the password there is now is asked in the same form.
 * save(value, kind) once both are the same; what it answers, if anything, is said in the form.
 */
function newSecret(ids, kind, old, save) {
  const box = h('div', { class: 'newsecret' }), msg = h('p', { class: 'lockmsg', role: 'alert' });
  const say = x => { msg.textContent = x || ''; };
  const draw = k => {
    say('');
    const pick = (v, ic, label) => h('button', { class: 'btn' + (k === v ? ' primary' : ''), type: 'button', id: ids.kind + '-' + v, 'aria-pressed': String(k === v), onclick: () => { if (k !== v) draw(v); } }, icon(ic), t(label));
    clear(box).append(h('div', { class: 'seg lockkind' }, pick('pw', 'lock', 'lockPw'), pick('pattern', 'pattern', 'lockPat')));
    const fo = old && pwField(ids.old, t('lockOld'));
    const checkOld = async () => { const r = await lock.check(fo.inp.value); if (r === 'ok') return true; fo.inp.value = ''; say(t(r === 'wait' ? 'lockWaitShort' : 'lockWrong')); return false; };
    if (k === 'pw') {
      const a = pwField(ids.a, t(lock.on ? 'lockNew' : 'lockPw')), b = pwField(ids.b, t('lockAgain'));
      box.append(h('form', { class: 'lockform', onsubmit: async e => {
        e.preventDefault(); if (ui.lockBusy) return;
        const v = a.inp.value;
        if (v.length < LOCK_MIN) { say(t('lockShort', LOCK_MIN)); return; }
        if (v !== b.inp.value) { say(t('lockDiffer')); return; }
        ui.lockBusy = true;
        try { if (fo && !(await checkOld())) return; say(await save(v, 'pw')); } finally { ui.lockBusy = false; }
      } }, fo && fo.box, a.box, b.box, msg, h('button', { class: 'btn primary', id: ids.go, type: 'submit' }, icon('lock'), t('save'))));
      setTimeout(() => (fo || a).inp.focus(), 0); return;
    }
    if (fo) {       // the password first, then the drawing
      box.append(h('form', { class: 'lockform', onsubmit: async e => {
        e.preventDefault(); if (ui.lockBusy) return; ui.lockBusy = true;
        try { if (await checkOld()) { old = false; draw('pattern'); } } finally { ui.lockBusy = false; }
      } }, fo.box, msg, h('button', { class: 'btn primary', id: ids.go, type: 'submit' }, t('next'))));
      setTimeout(() => fo.inp.focus(), 0); return;
    }
    let first = '';
    const step = h('p', { class: 'lockstep', text: t('lockPatNew', DOTS) });
    const pad = patternPad(h, ids.pad, t('lockPat'), async v => {
      if (ui.lockBusy) return;
      if (!first) {
        if (!isPattern(v)) { pad.clear(); say(t('lockPatShort', DOTS)); return; }
        first = v; pad.clear(); say(''); step.textContent = t('lockPatAgain'); return;
      }
      if (v !== first) { first = ''; pad.clear(); say(t('lockPatDiffer')); step.textContent = t('lockPatNew', DOTS); return; }
      ui.lockBusy = true;
      try { say(await save(v, 'pattern')); } finally { ui.lockBusy = false; }
    });
    box.append(step, pad.el, msg); setTimeout(pad.focus, 0);
  };
  draw(kind); return box;
}
/** Forgotten, and the fingerprint given instead: a new password or pattern. It is not kept open for whoever comes next. */
function resetScreen() {
  return h('div', { class: 'lockscreen front', id: 'lock', 'data-kind': 'reset', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('lockResetTitle') }, h('div', { class: 'lockbox' },
    h('img', { src: 'logo.png', alt: '' }), h('b', { text: t('lockResetTitle') }),
    newSecret({ kind: 'lockkind', a: 'lockpw1', b: 'lockpw2', go: 'locknewgo', pad: 'lockpat1' }, lock.pattern ? 'pattern' : 'pw', false, async (v, kind) => {
      if (!resetOpen()) return '';
      await lock.set(v, kind);
      ui.reset = 0; toast(t('lockChanged')); lockOpened(); return '';
    }),
    h('button', { class: 'btn wide ghost', id: 'lockcancel', type: 'button', onclick: lockCancel }, t('cancel'))));
}
/** The new password may be given for two minutes after the fingerprint. */
function resetOpen() { if (ui.reset && Math.abs(Date.now() - ui.reset) < 120000) return true; if (ui.reset) resetEnd(); return false; }
/** Whoever is here has shown who they are: what they were about to do goes on. */
/** byHand: the password or the pattern was given, so a phone with a fingerprint may be told of the easier way. */
function lockOpened(byHand) {
  const fn = lock.locked ? ui.lockAsk : ui.gate, tip = byHand && lock.locked && !fn;
  lock.locked = false; ui.used = Date.now(); ui.leftAt = 0; ui.lockAsk = null; ui.gate = null; ui.gateNo = null;
  if (ui.bioListen && native.bio && native.bio.stop) native.bio.stop();
  drawLock();
  if (fn) fn();
  if (ui.chat && document.hasFocus()) markRead(ui.chat);
  if (tip) bioTip();
}
/** Turns the fingerprint on: → true when it is. */
async function bioEnable() {
  const r = await native.bio.enable(t('brand'), t('lockBioTitle'), t('cancel')).catch(() => 'no');
  if (r === 'ok' && lock.on) { await lock.option('bio', true); toast(t('lockBioOn')); if (vault.open) await vaultBio(); return true; }
  if (r !== 'cancel') toast(t('lockBioNo'));
  return false;
}
/** Said once: with the fingerprint Sharik opens faster, and a forgotten password or pattern can be replaced. */
async function bioTip() {
  if (!native.bio || lock.rec.bio || lock.rec.tip || (await native.bio.state().catch(() => 'no')) !== 'ok') return;
  if (!lock.on || lock.locked || ui.dialog || calls.call || gcalls.call || document.hidden) return;
  await lock.option('tip', true);
  dialog('biotip', t('lockBio'), h('p', { text: t('lockBioTip') }), [h('button', { class: 'btn', id: 'biolater', onclick: closeDialog }, t('lockBioLater')),
    h('button', { class: 'btn primary', id: 'biogo', onclick: async () => { closeDialog(); if (lock.on && !lock.locked) await bioEnable(); } }, icon('finger'), t('lockBioAdd'))]);
}
/** A finger on the sensor is waited for without covering the screen; where the phone cannot, its own question after a tap. */
async function bioStart() {
  if (!lock.rec || !lock.rec.bio || !native.bio || ui.bioBusy || ui.bioListen || document.hidden || ui.reset || !$('#lock')) return;
  if (!native.bio.listen) { bioAsk(); return; }
  const fp = () => $('#lockbio'), say = x => { const m = $('#lockmsg'); if (m) m.textContent = x; };
  ui.bioListen = true; if (fp()) fp().classList.add('listen');
  if (native.bio.onMiss) native.bio.onMiss(() => { const b = fp(); if (!b) return; b.classList.remove('miss'); void b.offsetWidth; b.classList.add('miss'); say(t('lockBioMiss')); });
  const r = await native.bio.listen().catch(() => 'no');
  ui.bioListen = false; if (fp()) fp().classList.remove('listen');
  if (!$('#lock') || ui.reset) return;
  if (r === 'ok') { await lock.passed(); lockOpened(); return; }
  if (r === 'changed') { bioChanged(); return; }
  if (r === 'lockout') say(t('lockBioLockout'));
  // this phone reads the finger only in its own window: opened by a tap on the fingerprint, never over the pattern unasked
  if (r === 'prompt' || r === 'no') { const s = $('#lockfphint'); if (s) s.textContent = t('lockBioTap'); if (fp()) fp().classList.add('tap'); }
}
/** A fingerprint added to the phone since: the password has to be given once more, and the choice made again. */
async function bioChanged() {
  await lock.option('bio', false); await vault.dropBio(native);
  for (const q of ['#lockbio', '#lockforgot', '.lockfpbox']) { const b = $(q); if (b) b.remove(); }
  $('#lockmsg').textContent = t(tl('lockBioChanged')); $('#lockpw').focus();
}
/** The phone's own fingerprint question, where the person turned it on; the password always remains. */
async function bioAsk(forgot) {
  if (!lock.rec || !lock.rec.bio || !native.bio || ui.bioBusy || document.hidden || ui.reset || !$('#lock')) return;
  ui.bioBusy = true;
  const r = await native.bio.ask(t('brand'), t(forgot === true ? 'lockForgotBio' : lock.locked ? 'lockTitle' : tl('lockGate')), t(forgot === true ? 'cancel' : tl('lockBioPw'))).catch(() => 'no');
  ui.bioBusy = false;
  if (!$('#lock')) return;
  if (r === 'ok' && forgot === true) { ui.reset = Date.now(); drawLock(); return; }
  if (r === 'ok') { await lock.passed(); lockOpened(); return; }
  if (r === 'changed') { bioChanged(); return; }
  $('#lockpw').focus();
  // the phone's window put away: the sensor is waited for again, unasked, where the phone allows it
  if (native.bio.listen && !$('#lockbio.tap')) bioStart();
}
/** 2.5.3: the fingerprint opens the encrypted data too (the phone's key, right after a real fingerprint). */
async function vaultBio() {
  if (!vault.open || !native.vault) return false;
  const ok = await vault.addBio(native);
  toast(t(ok ? 'vaultBioAdded' : 'vaultBioNot'));
  return ok;
}
/**
 * 2.5.3: the app's data is encrypted: before anything is read, the lock (or the fingerprint, where it may open the data)
 * opens the storage key. Nothing of the app runs behind it yet, so nothing else is on the screen.
 */
function vaultGate() {
  return new Promise(res => {
    document.body.classList.add('locked');
    const msg = h('p', { class: 'lockmsg', id: 'vgatemsg', role: 'alert' });
    let busy = false, sure = false;
    const finish = () => { const g = $('#vgate'); if (g) g.remove(); document.body.classList.remove('locked'); document.removeEventListener('visibilitychange', seen); res(); };
    const say = x => { msg.textContent = x || ''; };
    // while the lock is being checked: the button waits too, so a second press is not lost silently
    const hold = on => { const g = $('#vgatego'); if (g) g.disabled = on; if (pad) pad.disable(on); };
    const submit = async v => {
      if (busy || !v) return;
      if (lock.wait() > 0) { say(t('lockWait', duration(lock.wait()))); return; }
      busy = true; say(t('vaultOpening')); hold(true);
      const r = await lock.check(v).catch(() => 'wrong');
      if (r !== 'ok') { busy = false; hold(false); say(r === 'wait' ? t('lockWait', duration(lock.wait())) : t(tl('lockWrong'))); if (pad) { pad.clear(); pad.focus(); } else f.inp.focus(); return; }
      const ok = await vault.unlock(v); busy = false; hold(false);
      if (!ok) { say(t('vaultNoOpen')); return; }
      finish();
    };
    const pad = lock.pattern ? patternPad(h, 'vgatepw', t('lockPat'), v => { if (v.length < DOTS) { pad.clear(); say(t('lockPatShort', DOTS)); return; } submit(v); }) : null;
    const f = pad ? null : pwField('vgatepw', t('lockPw'), 'off');
    const bio = vault.hasBio && native.bio && native.vault ? h('button', { class: 'lockfp', id: 'vgatebio', type: 'button', title: t('lockBioUse'), 'aria-label': t('lockBioUse'), onclick: async () => {
      if (busy) return; busy = true;
      const r = await native.bio.ask(t('brand'), t('vaultTitle'), t(tl('lockBioPw'))).catch(() => 'no');
      const ok = r === 'ok' && await vault.unlockBio(native);
      busy = false;
      if (ok) { await lock.passed(); finish(); return; }
      if (r === 'changed') { await vault.dropBio(native); await lock.option('bio', false); bio.remove(); say(t(tl('lockBioChanged'))); }
      else if (r === 'ok') say(t('vaultBioFailed'));
    } }, icon('finger')) : null;
    let asked = false;
    const seen = () => { if (!document.hidden && bio && !asked && bio.isConnected) { asked = true; bio.click(); } };
    const forgot = h('button', { class: 'lockforgot', id: 'vgateforgot', type: 'button', onclick: () => {
      box.replaceChildren(h('img', { src: 'logo.png', alt: '' }), h('b', { text: t('vaultTitle') }), h('p', { class: 'hint', id: 'vgateforgottext', text: t('vaultForgotText') }), msg,
        bio ? h('div', { class: 'lockfpbox' }, bio) : null,
        h('button', { class: 'btn danger wide', id: 'vgateerase', type: 'button', onclick: async () => {
          if (!sure) { sure = true; say(t('vaultEraseSure')); return; }
          if (native.bio) native.bio.forget(); if (native.vault) native.vault.forget();
          await S.wipe(); location.reload();
        } }, t('vaultErase')),
        h('button', { class: 'btn wide ghost', id: 'vgateback', type: 'button', onclick: () => { sure = false; say(''); draw(); } }, t('cancel')));
    } }, t(tl('lockForgot')));
    const box = h('form', { class: 'lockbox', onsubmit: e => { e.preventDefault(); if (pad) return; const v = f.inp.value; f.inp.value = ''; f.hide(); submit(v); } });
    const draw = () => {
      box.replaceChildren(h('img', { src: 'logo.png', alt: '' }), h('b', { text: t('vaultTitle') }), h('p', { class: 'hint', text: t('vaultStartHint') }), pad ? pad.el : f.box, msg,
        pad ? '' : h('button', { class: 'btn primary wide', id: 'vgatego', type: 'submit' }, icon('lock'), t('lockOpen')),
        forgot, bio ? h('div', { class: 'lockfpbox' }, bio) : '');
      setTimeout(() => (pad ? pad.focus() : f.inp.focus()), 0);
    };
    draw();
    document.body.append(h('div', { class: 'lockscreen front', id: 'vgate', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('vaultTitle') }, box));
    // started by the phone in the background (after it was turned on): the person is told why no message arrives
    if (document.hidden && native.attention) native.attention(t('brand'), t('vaultWaiting'));
    document.addEventListener('visibilitychange', seen); seen();
  });
}
/** 2.5.6: "no screenshots" chosen in the privacy settings (this device only). */
const noShots = () => localStorage.getItem('sharik.noShots') === '1';
/** Locked at the start, and again after the chosen time out of the app (or five minutes untouched in front of it). */
function initLock() {
  const secret = () => { if (native.secret) native.secret(lock.on); };       // the picture of the app among the recent ones
  secret();
  if (native.noShots) native.noShots(noShots()); ui.lockSecret = secret; ui.used = Date.now();
  const out = () => { if (ui.reset) resetEnd(); if (!lock.opens || lock.locked) return; if (lock.rec.after === 0) lockNow(); else if (!ui.leftAt) ui.leftAt = Date.now(); };
  const due = () => {
    if (ui.reset) resetOpen();
    if (!lock.opens || lock.locked) return;
    const now = Date.now(), after = lock.rec.after * 60000;
    if (ui.leftAt && (now - ui.leftAt >= after || now < ui.leftAt)) { lockNow(); return; }
    if (!(calls.call || gcalls.call) && now - ui.used >= Math.max(after, 5 * 60000)) lockNow();
  };
  const back = () => { due(); ui.leftAt = 0; ui.used = Date.now(); if (lock.locked) bioStart(); };
  document.addEventListener('visibilitychange', () => document.hidden ? out() : back());
  // a computer's window: put away to the taskbar (said by the shell), or another window in front of it (from a minute on)
  if (native.onAway) native.onAway(away => away ? out() : back());
  if (native.platform === 'desktop') {
    window.addEventListener('blur', () => { if (lock.opens && !lock.locked && !ui.leftAt) ui.leftAt = Date.now() + (lock.rec.after === 0 ? 60000 : 0); });
    window.addEventListener('focus', back);
  }
  for (const ev of ['pointerdown', 'pointermove', 'keydown', 'wheel']) document.addEventListener(ev, e => {
    // a still mouse also says "moved" when what is under it changes
    if (ev === 'pointermove') { const at = e.screenX + ',' + e.screenY; if (at === ui.mouseAt) return; ui.mouseAt = at; }
    if (!lock.locked) { due(); ui.used = Date.now(); }
  }, { capture: true, passive: true });
  setInterval(due, 5000);
  if (lock.locked) drawLock();
}
function lockSection() {
  const box = h('div', { class: 'section', id: 'lockset' });
  const said = r => toast(t(r === 'wait' ? 'lockWaitShort' : tl('lockWrong')));
  const back = () => h('button', { class: 'btn', id: 'lockback', type: 'button', onclick: () => draw() }, t('cancel'));
  // forgotten: the fingerprint in place of what there is now
  const forgot = () => !(lock.rec.bio && native.bio) ? null : h('button', { class: 'lockforgot', id: 'lockforgot2', type: 'button', onclick: async () => {
    const r = await native.bio.ask(t('brand'), t('lockForgotBio'), t('cancel')).catch(() => 'no');
    if (!box.isConnected || lock.locked) return;
    if (r === 'ok') { draw('new'); return; }
    if (r === 'changed') { await lock.option('bio', false); await vault.dropBio(native); toast(t(tl('lockBioChanged'))); draw('change'); }
  } }, t(tl('lockForgot')));
  /** The pattern there is now, then fn. */
  const oldPattern = fn => {
    const pad = patternPad(h, 'lockold', t('lockOldP'), async v => {
      if (ui.lockBusy) return;
      if (v.length < DOTS) { pad.clear(); return; }
      ui.lockBusy = true; const r = await lock.check(v).finally(() => { ui.lockBusy = false; }); pad.clear();
      if (r !== 'ok') { said(r); return; }
      fn();
    });
    setTimeout(pad.focus, 0);
    return [h('p', { class: 'lockstep', text: t('lockOldP') }), pad.el];
  };
  const turnOff = async () => {
    // 2.5.3: the data is opened again first: the lock is what opens it
    if (vault.needed) { toast(t('vaultUndoing')); if (!await vault.disable(native).catch(() => false)) { toast(t('vaultUndoFailed')); draw(); return; } }
    await lock.off(); if (native.bio) native.bio.forget(); ui.lockSecret(); refreshBar(); draw();
  };
  /** The lock there is now (password or pattern), given again: fn(value) once it is right. */
  const giveLock = (title, go, fn) => {
    if (lock.pattern) {
      const pad = patternPad(h, 'vaultpw', title, async v => {
        if (ui.lockBusy) return;
        if (v.length < DOTS) { pad.clear(); return; }
        ui.lockBusy = true; const r = await lock.check(v).finally(() => { ui.lockBusy = false; }); pad.clear();
        if (r !== 'ok') { said(r); return; }
        fn(v);
      });
      setTimeout(pad.focus, 0);
      return [h('p', { class: 'lockstep', text: title }), pad.el];
    }
    const fo = pwField('vaultpw', title, 'off');
    setTimeout(() => fo.inp.focus(), 0);
    return [h('form', { class: 'lockform', onsubmit: async e => {
      e.preventDefault(); if (ui.lockBusy) return;
      const v = fo.inp.value; fo.inp.value = ''; fo.hide();
      ui.lockBusy = true; const r = await lock.check(v).finally(() => { ui.lockBusy = false; });
      if (r !== 'ok') { said(r); return; }
      fn(v);
    } }, fo.box, h('button', { class: 'btn primary', id: 'vaultgo', type: 'submit' }, icon('lock'), go))];
  };
  /** 2.5.3: the switch "encrypt the app's data", with what it is doing now. */
  const vaultRow = () => {
    const st = h('small', { id: 'vaultstate' });
    const sw = h('input', { type: 'checkbox', id: 'vaulton', onchange: e => { e.target.checked = vault.enabled; if (!vault.running) draw(vault.enabled ? 'vaultoff' : 'vaulton'); } });
    const paint = () => {
      sw.checked = vault.enabled; sw.disabled = !!vault.running;
      const p = vault.running && vault.progress;
      st.textContent = p ? t(vault.enabled ? 'vaultSealing' : 'vaultUnsealing', p.d, p.t) : t(vault.enabled ? 'vaultOnHint' : 'vaultOffHint');
    };
    paint(); ui.vaultPaint = paint;
    return h('label', { class: 'pick wide', id: 'vaultrow' }, sw, h('span', {}, h('b', { text: t('vaultName') }), st));
  };
  const draw = (mode = '') => {
    clear(box).append(h('b', { text: t('lockTitleSet') }), h('p', { class: 'hint', text: t('lockHint') }));
    if (mode === 'change' && lock.pattern) { box.append(...oldPattern(() => draw('new')), forgot() || '', back()); return; }
    if (mode === 'set' || mode === 'change' || mode === 'new') {
      const first = !lock.on;
      box.append(newSecret({ kind: 'locknewkind', old: 'lockold', a: 'locknew', b: 'lockagain', go: 'locksave', pad: 'lockpatnew' }, lock.pattern ? 'pattern' : 'pw', mode === 'change', async (v, kind) => {
        await lock.set(v, kind); ui.lockSecret(); ui.used = Date.now();
        toast(t(first ? 'lockSaved' : 'lockChanged')); refreshBar(); draw(); return '';
      }), (mode === 'change' && forgot()) || '', h('p', { class: 'hint', text: t(native.bio ? 'lockForgetBio' : 'lockForget') }), back());
      return;
    }
    if (mode === 'vaulton' || mode === 'vaultoff') {
      const on = mode === 'vaulton';
      if (on) box.append(h('p', { class: 'lockadvice', id: 'vaultwarn' }, icon('lock'), h('span', { text: t('vaultWarn') })),
        h('p', { class: 'hint', id: 'vaultweak', text: t('vaultWeak') }));
      box.append(...giveLock(t(on ? 'vaultAskOn' : 'vaultAskOff'), t(on ? 'vaultOnGo' : 'vaultOffGo'), async v => {
        if (on) {
          await vault.enable(v); draw();
          // the fingerprint opens it too, where it opens the lock: the phone asks for it once now
          if (lock.rec.bio && native.bio && native.vault) {
            const r = await native.bio.ask(t('brand'), t('vaultName'), t('cancel')).catch(() => 'no');
            if (r === 'ok') await vaultBio(); else toast(t('vaultBioNot'));
          }
          await vault.run().catch(e => console.error(e));
          toast(t('vaultOnDone'));
        } else {
          draw(); const ok = await vault.disable(native).catch(() => false);
          toast(t(ok ? 'vaultOffDone' : 'vaultUndoFailed'));
        }
        if (box.isConnected) draw();
      }), back());
      return;
    }
    if (mode === 'off') {
      if (lock.pattern) { box.append(...oldPattern(turnOff), back()); return; }
      const fo = pwField('lockold', t('lockOld')), old = fo.inp;
      box.append(h('form', { class: 'lockform', onsubmit: async e => {
        e.preventDefault();
        const r = await lock.check(old.value); old.value = '';
        if (r !== 'ok') { said(r); return; }
        await turnOff();
      } }, fo.box, h('button', { class: 'btn danger', id: 'lockoffgo', type: 'submit' }, t('lockOff')), back()));
      old.focus(); return;
    }
    // the fingerprint: always said on a phone, with the reason when it cannot be used
    const bio = h('div', { id: 'lockbiorow' });
    if (native.bio) native.bio.state().catch(() => 'no').then(st => {
      const why = { none: 'lockBioNone', weak: 'lockBioWeak', no: 'lockBioNever' }[st];
      if (!lock.on) { bio.append(h('p', { class: 'hint' }, icon('finger'), t(why || 'lockBioBefore'))); return; }
      const sw = h('input', { type: 'checkbox', id: 'lockbioon', checked: lock.rec.bio, disabled: st !== 'ok' && !lock.rec.bio, onchange: async e => {
        if (!e.target.checked) { await lock.option('bio', false); native.bio.forget(); await vault.dropBio(native); draw(); return; }
        e.target.checked = false; e.target.disabled = true;
        await bioEnable(); draw();
      } });
      if (st === 'ok' && !lock.rec.bio) bio.append(h('div', { class: 'lockadvice' }, h('p', {}, icon('finger'), h('span', { text: t('lockBioTip') })), h('button', { class: 'btn primary wide', id: 'lockbioadd', type: 'button', onclick: async e => { e.currentTarget.disabled = true; await bioEnable(); draw(); } }, t('lockBioAdd'))));
      bio.append(h('label', { class: 'pick wide' }, sw, h('span', {}, h('b', { text: t('lockBio') }), h('small', { text: t(why || 'lockBioHint') }))));
    });
    if (!lock.on) { box.append(h('button', { class: 'btn primary wide', id: 'lockset-on', onclick: () => draw('set') }, icon('lock'), t('lockOn')), bio); return; }
    box.append(bio, h('div', { class: 'field' }, h('span', { text: t('lockAfter') }), h('div', { class: 'seg', id: 'lockafter' }, LOCK_AFTER.map(n => h('button', { class: 'btn' + (lock.rec.after === n ? ' primary' : ''), type: 'button', 'data-after': String(n), 'aria-pressed': String(lock.rec.after === n), onclick: async () => { await lock.option('after', n); draw(); } }, t('lockAfterN', n))))),
      h('div', { class: 'field' }, h('span', { text: t('lockGuards') }),
        ...[['open', 'lockopen', lock.opens], ['settings', 'locksettings', lock.guards], ['dels', 'lockdels', lock.dels]].map(([k, id, on]) =>
          h('label', { class: 'pick wide' }, h('input', { type: 'checkbox', id, checked: on, onchange: async e => { await lock.option(k, e.target.checked); if (k === 'open') { refreshBar(); draw(); } } }),
            h('span', {}, h('b', { text: t('lockG_' + k) }), h('small', { text: t('lockG_' + k + 'Hint') }))))),
      h('label', { class: 'pick wide' }, h('input', { type: 'checkbox', id: 'lockcalls', checked: lock.rec.calls, onchange: e => lock.option('calls', e.target.checked) }), h('span', {}, h('b', { text: t('lockCalls') }), h('small', { text: t('lockCallsHint') }))),
      // 2.5.4: notes to myself ask for the lock each time they are opened
      h('label', { class: 'pick wide' }, h('input', { type: 'checkbox', id: 'locknotes', checked: localStorage.getItem('sharik.notesLock') === '1', onchange: e => { localStorage.setItem('sharik.notesLock', e.target.checked ? '1' : '0'); ui.notesOk = false; if (e.target.checked && ui.chat && core.isNotes(ui.chat)) closeChat(); renderList(); } }),
        h('span', {}, h('b', { text: t('lockNotes') }), h('small', { text: t('lockNotesHint') }))),
      vaultRow(),
      h('div', { class: 'seg' }, h('button', { class: 'btn', id: 'lockchange', onclick: () => draw('change') }, t('lockChange')), h('button', { class: 'btn danger', id: 'lockset-off', onclick: () => draw('off') }, t('lockOff'))));
  };
  draw();
  return box;
}
/** 2.5.4: a numbered step, and what explains it folded under "more" (closed until opened). */
function step(n, title, ...body) {
  return h('div', { class: 'step', 'data-step': n }, h('span', { class: 'stepn', text: String(n) }), h('div', { class: 'stepb' }, h('b', { text: title }), ...body));
}
function more(text, ...rest) {
  return h('details', { class: 'more' }, h('summary', {}, icon('info'), t('moreInfo')), text ? h('p', { class: 'hint', text }) : null, ...rest);
}
const refreshBar = () => { const b = $('#app .bar'); if (b) b.replaceWith(topBar()); };

// ------------------------------------------------------------------ what this device is connected to (net-state.js)
const netNow = () => describe(ui.net && ui.net.s, { remote: !!ui.irohOn, bt: [...core.contacts.keys()].some(id => core.isOnline(id) && core.via(id) === 'bt'), ir: [...core.contacts.keys()].some(id => core.isOnline(id) && core.via(id) === 'net') });
// the picture says the kind at a glance, as the phone's own bar does: waves for Wi-Fi, a staircase for mobile data
const netPic = (kind, level, off) => kind === 'wifi' || kind === 'cell' ? netIcon(kind, off ? 0 : level, off) : icon({ cable: 'cable', hotspot: 'share', bt: 'link', none: 'wifiOff' }[kind] || 'globe');
const levelWord = n => n === null ? '' : t('netLevels')[n];
function paintNet() {
  const el = $('#netstate span'); if (!el) return;
  const n = netNow();
  el.className = 'net ' + n.tone; el.dataset.net = n.kind + (n.off ? '-off' : ''); el.dataset.level = n.level === null ? '' : String(n.level);
  $('#netstate').title = t('netTitle');
  const name = t('netKinds')[n.kind];
  morphKids(el, [netPic(n.kind, n.level, n.off), h('em', { text: (n.off ? t('netOff', name) : name) + (n.level === null ? '' : ' · ' + levelWord(n.level)) })]);
  if (ui.dialog === 'net') netRows();
}
function netRows() {
  const box = $('#netrows'); if (!box) return;
  const s = (ui.net && ui.net.s) || {}, n = netNow();
  const row = (name, val, pic, tone) => h('div', { class: 'netrow ' + tone }, h('b', { text: name }), h('span', { text: val }), pic);
  const radio = s.lan ? n.lanLevel : s.cell && typeof s.cellLevel === 'number' ? s.cellLevel : null;
  // only what the device is on: on mobile data nothing is said of Wi-Fi or a cable
  const join = (...x) => x.filter(Boolean).join(' · ');
  const net = n.net === true ? join(t('netWorks'), levelWord(n.netLevel), typeof s.rtt === 'number' && t('netMs', s.rtt)) : t(n.net === false ? 'netNoNet' : 'netUnknown');
  const why = n.kind === 'cell' && n.tone === 'warn' ? t('netWhy')[core.info.edition === 'global' ? 'cellOff' : 'cellLocal'] : n.kind === 'none' ? t('netWhy').none : '';
  morphKids(box, [n.kind === 'none' ? null : row(t('netKinds')[n.kind], levelWord(radio), netPic(n.kind, radio, false), 'ok'),
    n.kind === 'net' ? null : row(t('netNetRow'), net, icon('globe'), n.net === true ? 'ok' : n.net === false ? 'bad' : 'warn'),
    steadyRow(row),
    s.ip ? row(t('netIp'), s.ip, null, '') : null, why ? h('p', { class: 'hint', text: why }) : null, h('p', { class: 'hint' }, icon('shield'), t('netPrivacy'))].filter(Boolean));
}
/** How steady it is: a word, and what it was judged from. */
function steadyRow(row) {
  const st = ui.net && ui.net.steady(), busy = ui.net && ui.net.burstOn;
  if (!st && !busy) return null;
  const join = (...x) => x.filter(Boolean).join(' · ');
  const val = !st ? t('netMeasuring') : join(t('netSteady')[st.level], st.jitter !== null && t('netJitter', st.jitter), st.loss ? t('netLoss', st.loss) : '', st.drops ? t('netDrops', st.drops) : '', busy ? t('netMeasuring') : '');
  return row(t('netSteadyRow'), val, icon('bolt'), !st ? 'warn' : st.level >= 3 ? 'ok' : st.level >= 2 ? 'warn' : 'bad');
}
function netDialog() {
  dialog('net', t('netTitle'), h('div', { id: 'netrows' })); netRows();
  if (ui.net) ui.net.look(true).then(() => ui.net.burst(5, 700, () => { if (ui.dialog === 'net') netRows(); }));
}

let listSeq = 0;
async function renderList() {
  const el = $('#list'); if (!el) return;
  const seq = ++listSeq;
  const items = await core.chatList();
  if (seq !== listSeq || ui.rowDrag) return;                        // a row is in hand: drawn again when it is put down
  const near = [...core.nearby.values()].filter(p => !core.link.isMine(p.id) && !(core.personOf(p.id) && core.personOf(p.id) !== p.id) && (!core.contacts.has(p.id) || core.contacts.get(p.id).needsRepair));
  // rebuilt in memory, then only what changed is touched on screen (no blinking pictures on every presence change)
  const banners = [];
  if (ui.share) banners.push(h('button', { class: 'banner share', id: 'sharebanner', onclick: () => shareDialog() }, icon('share'), h('span', { text: t('shareInBanner', ui.share.items.length + (ui.share.text ? 1 : 0)) })));
  if (ui.update && ui.update.available) banners.push(h('button', { class: 'banner', id: 'updbanner', onclick: () => updateDialog() }, icon('download'), h('span', { text: t('updBanner', ui.update.latest) })));
  // 2.5.4: while others may add me by my key or address: said on the main page, so nobody has to wait on the settings page
  if (core.addrOpenUntil > Date.now()) {
    const b = h('div', { class: 'banner open', id: 'openbanner' }, icon('link'), h('span', { id: 'openleft', text: t('openBanner', duration(Math.ceil((core.addrOpenUntil - Date.now()) / 1000))) }),
      h('button', { class: 'iconbtn', id: 'openclose', type: 'button', title: t('openStop'), 'aria-label': t('openStop'), onclick: () => core.openByAddress(false) }, icon('close')));
    banners.push(b);
    if (!ui.openTick) ui.openTick = setInterval(() => {
      const left = Math.ceil((core.addrOpenUntil - Date.now()) / 1000), el = document.getElementById('openleft');
      if (left <= 0) { clearInterval(ui.openTick); ui.openTick = 0; renderList(); return; }
      if (el) el.textContent = t('openBanner', duration(left));
    }, 1000);
  }
  if (near.length) banners.push(h('button', { class: 'banner', onclick: addDialog }, icon('house'), h('span', { text: t('nearbyBanner', near.length) })));
  const invs = core.pendingInvites().filter(i => !i.ok);
  if (invs.length) banners.push(h('button', { class: 'banner invite', id: 'invbanner', onclick: () => invitesDialog() }, icon('personAdd'), h('span', { text: invs.length === 1 ? inviteText(invs[0]) : t('invitesN', invs.length) })));
  morphKids($('#nearby'), banners);
  const rows = [];
  const f = ui.filter.trim().toLowerCase();
  const shown = items.filter(i => !f || (i.notes ? t('notesTitle') : i.name).toLowerCase().includes(f));
  if (!items.filter(i => !i.notes).length && !f) {
    rows.push(h('div', { class: 'empty' }, h('img', { src: 'logo.png', alt: '' }), h('b', { text: t('noChats') }), h('p', { text: t('noChatsHint') }),
      h('button', { class: 'btn primary', onclick: addDialog }, icon('personAdd'), t('addFirst'))));
  }
  for (const it of shown) {
    if (it.notes) {         // 2.5.4: notes to myself, on top
      rows.push(h('button', { class: 'nrow notesrow' + (ui.chat === it.id ? ' active' : ''), 'data-chat': it.id, id: 'notesrow', onclick: () => openChat(it.id) },
        h('div', { class: 'av notesav' }, icon(notesLocked() ? 'lock' : 'edit')),
        h('div', { class: 'mid' }, h('div', { class: 'l1' }, h('span', { class: 'name', text: t('notesTitle') })),
          h('div', { class: 'l2' }, notesLocked() ? h('span', { class: 'prev', text: t('notesLockedPrev') }) : it.last ? previewOf(it) : h('span', { class: 'prev', text: t('notesHint') })))));
      continue;
    }
    const typing = typingText(it.id);
    const prev = typing ? h('span', { class: 'prev typing', text: typing }) : previewOf(it);
    rows.push(h('button', { class: 'row' + (ui.chat === it.id ? ' active' : '') + (it.unread ? ' unread' : '') + (it.pin ? ' pinned' : ''), 'data-chat': it.id, onclick: () => openChat(it.id) },
      avatar(it.id),
      h('div', { class: 'mid' },
        h('div', { class: 'l1' }, core.isChannel(it.id) ? h('span', { class: 'chanmark', title: t('channel') }, icon('volume')) : null, h('span', { class: 'name', dir: 'auto', text: it.name }), core.isQuiet(it.id) ? h('span', { class: 'quietmark', title: t('quietOn') }, icon('volumeOff')) : null, it.last ? h('span', { class: 'when', text: shortWhen(it.last.ts) }) : null, it.pin ? h('span', { class: 'pinmark', title: t('pinned') }, icon('pin')) : null),
        h('div', { class: 'l2' }, prev, it.unread ? h('span', { class: 'badge', text: String(it.unread) }) : null))));
  }
  morphKids(el, rows);
  updateTitle(items);
}

const quietButton = id => {
  const b = h('button', { class: 'btn wide', id: 'quietinfo', type: 'button', onclick: async () => { await core.setQuiet(id, !core.isQuiet(id)); label(); renderComposer(); } });
  const label = () => b.replaceChildren(icon(core.isQuiet(id) ? 'bell' : 'volumeOff'), core.isQuiet(id) ? t('quietOff') : t('quietOn'));
  label(); return h('div', { class: 'section' }, b);
};
const pinButton = id => {
  const b = h('button', { class: 'btn wide', id: 'pinbtn', type: 'button', onclick: async () => { await core.pin(id, !core.topped.includes(id)); label(); } });
  const label = () => b.replaceChildren(icon('pin'), core.topped.includes(id) ? t('pinOff') : t('pinOn'));
  label(); return h('div', { class: 'section' }, b);
};
/** A chat's menu in the list: right click, or a long press on a phone. */
function rowMenu(x, y, id) {
  if (core.isNotes(id)) return;
  const on = core.topped.includes(id), rows = [...$('#list').querySelectorAll('.row.pinned')].map(r => r.dataset.chat), i = rows.indexOf(id);
  const swap = d => { const l = [...core.topped], a = l.indexOf(id), b = l.indexOf(rows[i + d]); if (a >= 0 && b >= 0) { [l[a], l[b]] = [l[b], l[a]]; core.setPins(l); } };
  popMenu(x, y, [['logo', t('chatOpen'), () => openChat(id)], ['pin', on ? t('pinOff') : t('pinOn'), () => core.pin(id, !on)],
    on && i > 0 && ['up', t('pinUp'), () => swap(-1)], on && i >= 0 && i < rows.length - 1 && ['down', t('pinDown'), () => swap(1)]].filter(Boolean));
}
/** The pinned chats change places by being carried: a long press then a move on a phone, a plain drag with a mouse. */
function listHands(list) {
  let d = null, hush = 0;
  const rowAt = e => e.target.closest && e.target.closest('.row[data-chat]');
  const take = (row, x, y) => ({ row, id: row.dataset.chat, x, y, y0: y, armed: false, moved: false, timer: null, can: row.classList.contains('pinned') && !ui.filter.trim() });
  const lift = () => { clearTimeout(d.timer); d.timer = null; d.armed = true; d.row.classList.add('lift'); if (navigator.vibrate) try { navigator.vibrate(15); } catch (e) {} };
  function carry(y) {
    if (!d.can) return;
    if (!d.moved) { if (Math.abs(y - d.y0) < 6) return; d.moved = true; ui.rowDrag = true; }
    const box = list.getBoundingClientRect(), row = d.row;
    if (y < box.top + 24) list.scrollTop -= 8; else if (y > box.bottom - 24) list.scrollTop += 8;
    // the neighbour gives way once the one in hand is past its middle; the starting point moves with the place
    for (;;) {
      const up = row.previousElementSibling, dn = row.nextElementSibling, off = y - d.y;
      if (up && up.classList.contains('pinned') && off < -up.offsetHeight / 2) { d.y -= up.offsetHeight; up.before(row); }
      else if (dn && dn.classList.contains('pinned') && off > dn.offsetHeight / 2) { d.y += dn.offsetHeight; dn.after(row); }
      else break;
    }
    row.style.transform = `translateY(${y - d.y}px)`;
  }
  function drop(menu, cancelled) {
    const o = d; d = null; if (!o) return;
    clearTimeout(o.timer); o.row.classList.remove('lift'); o.row.style.transform = '';
    if (o.moved) {
      hush = Date.now(); ui.rowDrag = false;
      const order = [...list.querySelectorAll('.row.pinned')].map(r => r.dataset.chat);
      if (!cancelled) core.setPins([...order, ...core.topped.filter(id => !order.includes(id))]);
      renderList();
    } else if (menu && o.armed) { hush = Date.now(); rowMenu(o.x, o.y0, o.id); }
  }
  list.addEventListener('touchstart', e => {
    if (d) drop(false, true);
    const row = rowAt(e); if (!row || e.touches.length !== 1) return;
    d = take(row, e.touches[0].clientX, e.touches[0].clientY); d.touch = true; d.timer = setTimeout(lift, 450);
  }, { passive: true });
  list.addEventListener('touchmove', e => {
    if (!d || !d.touch) return;
    const p = e.touches[0];
    if (!d.armed) { if (Math.abs(p.clientX - d.x) > 10 || Math.abs(p.clientY - d.y0) > 10) { clearTimeout(d.timer); d = null; } return; }
    if (e.cancelable) e.preventDefault();                               // in hand: the list stays still under it
    carry(p.clientY);
  }, { passive: false });
  list.addEventListener('touchend', e => { if (!d || !d.touch) return; if (d.armed && e.cancelable) e.preventDefault(); drop(true); });
  list.addEventListener('touchcancel', () => { if (d && d.touch) drop(false, true); });
  list.addEventListener('contextmenu', e => {
    const row = rowAt(e); if (!row) return;
    e.preventDefault();
    if (d && d.touch) { if (!d.armed) lift(); return; }                  // a long press the phone reports first
    if (Date.now() - hush > 900) rowMenu(e.clientX, e.clientY, row.dataset.chat);
  });
  list.addEventListener('dragstart', e => e.preventDefault());
  list.addEventListener('mousedown', e => { const row = rowAt(e); if (!d && row && e.button === 0) d = take(row, e.clientX, e.clientY); });
  window.addEventListener('mousemove', e => { if (!d || d.touch) return; if (!(e.buttons & 1)) { drop(false, true); return; } carry(e.clientY); if (d.moved) d.row.classList.add('lift'); });
  window.addEventListener('mouseup', () => { if (d && !d.touch) drop(false); });
  list.addEventListener('click', e => { if (Date.now() - hush < 400) { e.preventDefault(); e.stopPropagation(); } }, true);
  return list;
}

function previewOf(it) {
  const m = it.last, p = h('span', { class: 'prev' });
  if (!m) { p.textContent = it.type === 'group' ? t('members', (core.groups.get(it.id) || { members: [] }).members.length) : (core.statusOf(it.id).st ? statusText(core.statusOf(it.id).st) : core.seenOnline(it.id) ? t('online') : ''); return p; }
  if (m.from === core.myId && m.kind !== 'game') p.append(stateIcon(m));
  if (it.type === 'group' && m.from !== core.myId && m.from !== 'sys') p.append(h('span', { class: 'who', text: core.displayName(m.from) + ':' }));
  const k = { text: null, image: ['image', t('photo')], voice: ['mic', t('voiceMsg')], file: ['file', m.file && m.file.name], call: ['phone', callLabel(m)], game: ['gamepad', gui.logLabel(m)] }[m.kind];
  // the text goes in its own span so a long name or line is cut with "…" instead of widening the list
  const txt = s => h('span', { class: 'pt', dir: 'auto', text: s });
  if (m.kind === 'text') p.append(txt(shown(m).split('\n').find(l => l.trim()) || ''));
  else if (m.kind === 'sys') p.append(txt(sysText(m)));
  else if (k) p.append(icon(k[0]), txt(k[1] || ''));
  return p;
}

let lastUnread = 0;
async function updateTitle(items) {
  if (!items) items = await core.chatList();
  const n = items.reduce((a, i) => a + i.unread, 0);
  document.title = (n ? `(${n}) ` : '') + 'شارك — GT-SHARIK';
  lastUnread = n;
}

// ------------------------------------------------------------------ chat view
function renderWelcome() {
  clear($('#main')).append(h('div', { class: 'welcome' },
    h('img', { src: 'logo.png', alt: '' }), h('b', { text: t('pickChat') }), h('p', { text: te('pickChatHint') }),
    h('span', { class: 'lockline' }, icon('lock'), t(core.iroh ? 'e2eNet' : core.overlay ? 'e2eVpn' : 'e2e'))));
}

function openChat(id) {
  if (core.isNotes(id) && notesLocked() && !ui.notesOk) { askMe().then(y => { if (y) { ui.notesOk = true; openChat(id); } }); return; }
  if (!core.contacts.has(id) && !core.groups.has(id) && !core.isNotes(id)) { ui.chat = null; renderWelcome(); $('#app').classList.remove('chatting'); return; }
  if (ui.chat !== id) { quietDrafts(); dropMedia(); ui.sel = null; ui.reply = null; ui.edit = null; }
  ui.chat = id;
  if (native.notifClear) native.notifClear(id);          // its notifications have been seen (2.5.2)
  ui.msgMap = new Map();
  for (const [k, u] of ui.urls) if (!ui.playing || ui.playing.mid !== k) { URL.revokeObjectURL(u); ui.urls.delete(k); }      // the one being heard goes on
  for (const k of ui.sounds.keys()) if (!ui.playing || ui.playing.mid !== k) ui.sounds.delete(k);
  $('#app').classList.add('chatting');
  clear($('#main')).append(walls.node(walls.of(id)),
    h('header', { class: 'head', id: 'head' }),
    h('div', { class: 'msgs', id: 'msgs', ontouchstart: () => closeMenu(), onwheel: () => closeMenu() }),
    h('div', { class: 'typingline', id: 'typing' }),
    h('div', { id: 'composer' }));
  renderHead(); renderMessages(); renderComposer(); renderList();
  if (document.hasFocus()) markRead(id);
}

// the phone's Back key: close a menu, dialog, photo or the open chat first (true = handled)
window.__sharikBack = () => {
  if (lock.locked) { if (ui.lockAsk || ui.reset) { lockCancel(); return true; } return false; }       // nothing behind the lock moves
  if (ui.gate) { lockCancel(); return true; }
  // a call fills the screen: it becomes the small bar; one still ringing stays, and nothing hidden behind it moves
  if ($('#call .callscreen')) { const m = $('#callmin, #gcallmin'); if (m) m.click(); return !$('#call .callscreen'); }
  if (closeTopLayer()) return true;
  if ($('#menu')) { closeMenu(); return true; }
  if (ui.sel) { exitSelect(); return true; }
  if (ui.dialog && ui.dlgBack) { ui.dlgBack(); return true; }        // a step inside another window: to that window
  if (ui.dialog) { if (ui.dialog === 'pair') core.cancelPairing(); closeDialog(); return true; }
  if (gui && gui.back()) return true;
  if (ui.emoOpen && $('.emowrap *')) { ui.emoClose(); return true; }
  if (ui.edit) { endEdit(); return true; }
  if (ui.chat) { closeChat(); return true; }
  if (ui.filter) { ui.filter = ''; const s = $('.search input'); if (s) s.value = ''; renderList(); return true; }
  return false;                                                     // the main page: the shell asks for a second press
};
window.__sharikExitText = () => t('backAgain');

function closeChat() { quietDrafts(); dropMedia(); ui.sel = null; ui.reply = null; ui.edit = null; ui.chat = null; $('#app').classList.remove('chatting'); renderWelcome(); renderList(); }

function renderHead() {
  const id = ui.chat, el = $('#head'); if (!el) return;
  if (ui.sel) { renderSelBar(el); return; }
  el.classList.remove('selbar');
  if (core.isNotes(id)) {
    put(clear(el), h('div', { class: 'hwho' },
      h('button', { class: 'iconbtn backbtn', onclick: closeChat, title: '←' }, icon('back')),
      h('div', { class: 'av sm notesav' }, icon('edit')),
      h('div', { class: 'mid' }, h('b', { text: t('notesTitle') }), h('span', { text: t(core.link.linked ? 'notesSubSync' : 'notesSub') }))));
    renderTyping(); return;
  }
  const g = core.groups.get(id), c = core.contacts.get(id);
  const direct = !g && core.isDirect(id);
  let status;
  if (g && core.isChannel(g)) status = h('span', { text: t('channel') + ' · ' + t('followersN', core.followers(g)) });
  else if (g) status = h('span', { text: g.members.map(m => m === core.myId ? t('you') : core.displayName(m)).join('، ') });
  else if (core.statusOf(id).st) status = h('span', { class: 'stline', text: statusText(core.statusOf(id).st) });       // 2.5.4: what it says of itself
  else if (core.statusOf(id).off) status = h('span', { text: t('offline') });
  else if (core.isOnline(id)) status = h('span', { class: 'on', text: core.via(id) === 'bt' ? t('onlineBt') : core.via(id) === 'vpn' ? t('onlineVpn') : core.via(id) === 'net' ? t('onlineNet') : t('online') });
  else status = h('span', { text: c && c.lastSeen ? t('lastSeen', shortWhen(c.lastSeen)) : t('offline') });
  // two lines on a phone: who (name and status, full width) above the action buttons
  put(clear(el),
    h('div', { class: 'hwho' },
      h('button', { class: 'iconbtn backbtn', onclick: closeChat, title: '←' }, icon('back')),
      avatar(id, 'sm'),
      h('div', { class: 'mid', onclick: () => infoDialog(id) }, h('b', { dir: 'auto', text: g ? g.name : core.displayName(id) }), status)),
    h('div', { class: 'hacts' },
      g && !g.closed && !core.isChannel(g) ? h('button', { class: 'iconbtn', id: 'gcallbtn', title: t('groupCall'), 'aria-label': t('groupCall'), onclick: () => startGroupCall(id) }, icon('phone')) : null,
      g && !g.closed && !core.isChannel(g) ? h('button', { class: 'iconbtn', id: 'gvcallbtn', title: t('groupVideoCall'), 'aria-label': t('groupVideoCall'), onclick: () => startGroupCall(id, true) }, icon('video')) : null,
      !direct ? null : h('button', { class: 'iconbtn', title: t('voiceCall'), 'aria-label': t('voiceCall'), onclick: () => startCall(id, false) }, icon('phone')),
      !direct ? null : h('button', { class: 'iconbtn', title: t('videoCall'), 'aria-label': t('videoCall'), onclick: () => startCall(id, true) }, icon('video')),
      (g && (g.closed || core.isChannel(g))) || (!g && !direct) ? null : h('button', { class: 'iconbtn', id: 'gamebtn', title: gui.title(), 'aria-label': gui.title(), onclick: () => gui.pick(id, dialog, closeDialog) }, icon('gamepad')),
      h('button', { class: 'iconbtn', title: t('contactInfo'), 'aria-label': t('contactInfo'), onclick: () => infoDialog(id) }, icon('info'))),
    g && !g.closed && !g.removed && !core.isChannel(g) ? gcallBar(id) : null,
    g && !g.closed && !g.removed && !core.isChannel(g) ? gameBar(id) : null);
  renderTyping();
}

/** "typing…", "recording…", or in a group who does which: "A and B are typing… · C is recording…" (2.5.1). '' when no one. */
function typingText(chat) {
  const tp = ui.typing.get(chat); if (!tp) return '';
  const nowT = Date.now(), who = { type: [], rec: [] };
  for (const [from, x] of tp) { if (x.until > nowT) who[x.k === 'rec' ? 'rec' : 'type'].push(from); else tp.delete(from); }
  if (!tp.size) { ui.typing.delete(chat); return ''; }
  if (!chat.startsWith('g:')) return who.rec.length ? t('recording') : t('typing');
  const part = (ids, k) => {
    const n = ids.map(id => core.displayName(id));
    return n.length === 1 ? t(k + 'In', n[0]) : n.length === 2 ? t(k + 'In2', n[0], n[1]) : t(k + 'InMany', n[0], n.length - 1);
  };
  return [who.type.length ? part(who.type, 'typing') : '', who.rec.length ? part(who.rec, 'rec') : ''].filter(Boolean).join(' · ');
}
function renderTyping() {
  const el = $('#typing'); if (!el) return;
  const txt = typingText(ui.chat);
  el.textContent = txt;
  el.classList.toggle('rec', !!txt && [...(ui.typing.get(ui.chat) || new Map()).values()].some(x => x.k === 'rec' && x.until > Date.now()));
}

let msgSeq = 0;
async function renderMessages() {
  const el = $('#msgs'); if (!el) return;
  const seq = ++msgSeq, chat = ui.chat;
  let list = await S.messages.chat(chat, 300);
  // 2.5.5: a message to be shown (from the gallery) older than these: the chat is drawn from a little before it on
  const want = ui.jumpTarget; ui.jumpTarget = null;
  if (want && !list.some(x => x.id === want)) {
    const all = await S.messages.chat(chat, 100000);
    const at = all.findIndex(x => x.id === want);
    if (at >= 0) list = all.slice(Math.max(0, at - 60));
  }
  if (seq !== msgSeq || chat !== ui.chat) return;
  clear(el);
  el.append(h('div', { class: 'sys' }, icon('lock'), t(core.iroh ? 'e2eNet' : core.overlay ? 'e2eVpn' : 'e2e')));
  let prev = null;
  for (const m of list) ui.msgMap.set(m.id, m);                   // an album's parts are all known before its first is drawn
  for (const m of list) { el.append(...msgNodes(m, prev)); prev = m; }
  ui.lastMsg = prev;
  if (!want) el.scrollTop = el.scrollHeight;
}

function msgNodes(m, prev) {
  const out = [];
  if (!prev || day(prev.ts) !== day(m.ts)) out.push(h('div', { class: 'daysep', text: day(m.ts) }));
  if (m.kind === 'sys') { out.push(h('div', { class: 'sys', id: 'm-' + m.id }, icon('shield'), sysText(m))); return out; }
  if (ui.msgMap) ui.msgMap.set(m.id, m);
  if (m.alb) { const g = albumOf(m); if (g.length > 1 && g[0].id !== m.id) return [h('div', { class: 'msg albpart', id: 'm-' + m.id, hidden: true })]; }
  const mine = m.from === core.myId;
  const first = !prev || prev.from !== m.from || prev.kind === 'sys' || m.ts - prev.ts > 5 * 60000 || day(prev.ts) !== day(m.ts);
  const wrap = h('div', { class: `msg ${mine ? 'out' : 'in'}${first ? ' first' : ''}`, id: 'm-' + m.id, 'data-from': m.from });
  if (!mine && first && m.chat.startsWith('g:')) wrap.append(h('div', { class: 'sender', text: core.displayName(m.from) }));
  wrap.append(bubble(m, mine));
  const rx = rxChips(m); if (rx) wrap.append(rx);
  if (ui.msgMap) ui.msgMap.set(m.id, m);
  if (ui.sel && ui.sel.has(m.id)) wrap.classList.add('sel');
  msgGestures(wrap, m);
  out.push(wrap);
  return out;
}

function meta(m, mine) {
  const el = h('div', { class: 'meta' }, m.edited ? h('span', { class: 'edited', text: t('edited') }) : null, h('span', { text: time(m.ts) }));
  if (mine && m.kind !== 'call' && m.kind !== 'game') el.append(stateIcon(m));
  return el;
}

function stateIcon(m) {
  const map = { pending: ['clock', t('stPending')], sending: ['clock', t('sending')], sent: ['check', t('stSent')], delivered: ['checks', t('stDelivered')], read: ['checks', t('stRead'), 'read'], failed: ['error', t('stFailed'), 'fail'], cancelled: ['close', t('cancelled'), 'fail'] };
  let s = map[m.state] || map.sent;
  // a group (2.4.2): reached some members, still on the way to others (away, or reached only through another member)
  const waiting = /^g:/.test(m.chat) && Array.isArray(m.to) ? (m.todo || []).filter(id => m.to.includes(id)) : [];
  if ((m.state === 'pending' || m.state === 'sending') && waiting.length && waiting.length < m.to.length) s = ['check', t('stPart', waiting.map(id => '\u2068' + core.displayName(id) + '\u2069').join('، ')), 'part'];
  const i = icon(s[0], s[2] || '');
  const span = h('span', { title: s[1], class: s[2] || '' }); span.append(i);
  // 2.4.6: no tap of its own (it showed a message and kept the chat from opening from the list); the hint stays on hover
  return span;
}

function bubble(m, mine) {
  const b = h('div', { class: 'bubble' });
  if (m.fw) b.append(h('div', { class: 'fwd' }, icon('forward'), t('forwarded')));
  if (m.re) b.append(quoteBox(m.re, m.chat));
  const emo = m.kind === 'text' && !m.re && !m.fw && !m.md && onlyEmojis(m.text);   // the list of emojis, or false
  if (emo) { b.classList.add('emoonly'); b.append(bigEmojis(h, emo)); }
  else if (m.kind === 'text') b.append(m.md ? h('div', { class: 'text md', dir: 'auto' }, ...mdNodes(m.text, MD_ENV)) : h('div', { class: 'text', dir: 'auto' }, ...linkify(m.text)));
  else if (m.alb && albumOf(m).length > 1) {
    const g = albumOf(m);
    b.classList.add('media', 'albumb'); b.append(albumGrid(g));
    const order = ['failed', 'cancelled', 'pending', 'sending', 'receiving', 'sent', 'unread', 'delivered', 'read'];
    const least = g.map(x => x.state).sort((a, c) => order.indexOf(a) - order.indexOf(c))[0];
    b.append(meta({ ...m, state: least }, mine));
    return b;
  }
  else if (m.kind === 'image' && (m.state !== 'receiving' && m.state !== 'failed' && m.state !== 'cancelled' || mine)) {
    b.classList.add('media');
    const img = h('img', { class: 'photo', alt: m.file.name, onclick: () => { if (img.src) viewer(m, img.src); } });
    blobUrl(m.id).then(u => { if (u) img.src = u; });
    b.append(img);
    if (m.state === 'sending' || m.state === 'receiving') b.append(h('div', { class: 'prog' }, h('i')));
  } else if (m.kind === 'voice' && m.state !== 'receiving' && (mine || (m.state !== 'failed' && m.state !== 'cancelled'))) b.append(voicePlayer(m));   // 2.4.9: one cut off on the way is no player
  else if (m.kind === 'call') { b.classList.add('tap'); b.append(callRow(m)); b.addEventListener('click', () => callBack(m)); }
  else if (m.kind === 'game') { b.classList.add('tap'); b.append(gui.logRow(m)); b.addEventListener('click', () => playAgain(m)); }
  else if (mediaKind(m) && m.state !== 'receiving' && m.state !== 'sending' && m.state !== 'failed' && m.state !== 'cancelled' && !(mine && m.state === 'pending' && !core.outFiles.get(m.id))) { b.classList.add('mfile', mediaKind(m)); b.append(mediaBox(m, mine)); }
  else b.append(fileCard(m, mine));
  b.append(meta(m, mine));
  if (mine && (m.state === 'failed' || (m.state === 'cancelled' && m.file))) b.append(h('button', { class: 'btn', onclick: () => resend(m) }, icon('refresh'), t(m.state === 'cancelled' ? 'resend' : 'retry')));
  return b;
}

async function blobUrl(id) {
  if (ui.urls.has(id)) return ui.urls.get(id);
  const b = await S.blobs.get(id);
  if (!b) return null;
  const u = URL.createObjectURL(b);
  ui.urls.set(id, u);
  return u;
}

/**
 * A received file in an app of this device (2.4.0), any format: the one set for it, or a choice when several can open
 * it (on Android, Android's own choice). An install package only after a yes (the system's installer asks again);
 * what could run something by itself is shown in its folder instead.
 */
async function openReceived(f, sure = false, m = null) {
  if (!f || !f.path) return;
  if (f.enc) { if (m) sealedView(m); return; }        // 2.5.4: sealed: shown here; outside only as a plain copy
  const said = r => {
    if (r === 'install') { ask(t('installAsk', f.name), { ok: t('installOpen') }).then(y => { if (y) openReceived(f, true); }); return; }
    if (r === 'shown') toast(t('riskyShown'), 6000);
    else if (r === 'denied') toast(t('fileGone'), 5000);
    else if (r) toast(t('noAppFor'), 5000);
  };
  const files = native.files;
  if (!files.apps) { said(await files.openFile(f.path, sure).catch(() => 'failed')); return; }
  const apps = await files.apps(f.path).catch(() => []);
  if (apps.length < 2) { said(apps.length ? await files.openWith(f.path, apps[0].id, sure).catch(() => 'failed') : await files.openFile(f.path, sure).catch(() => 'failed')); return; }
  dialog('openwith', t('openWithApp'), [h('p', { class: 'muted', dir: 'auto', text: f.name }),
    h('div', { class: 'applist', id: 'applist' }, apps.map(a => h('button', { class: 'btn wide' + (a.def ? ' primary' : ''), 'data-app': a.id, onclick: async () => { closeDialog(); said(await files.openWith(f.path, a.id, sure).catch(() => 'failed')); } },
      h('span', { dir: 'auto', text: a.name }), a.def ? h('small', { text: ' · ' + t('defaultApp') }) : null))),
    h('button', { class: 'btn ghost wide', onclick: () => { closeDialog(); native.files.show(f.path); } }, icon('folder'), t('showFolder'))]);
}

function fileCard(m, mine) {
  const f = m.file || {};
  const busy = m.state === 'sending' || m.state === 'receiving' || (mine && m.state === 'pending');
  const status = m.state === 'receiving' ? t('receiving') : m.state === 'sending' ? t('sending') : m.state === 'cancelled' ? t('cancelled')
    : mine && m.state === 'pending' ? t('stPending')
    : !mine && m.state === 'failed' && !m.error ? t('rxCut')
    : m.state === 'failed' ? (m.error === 'space' ? t('noSpace') : m.error === 'peer-space' ? t('peerSpace') : m.error === 'peer-disk' || m.error === 'peer-size' ? t('peerDisk') : m.error === 'peer-user' ? t('peerUser') : t('stFailed')) : '';
  const acts = h('div', { class: 'acts' });
  if (busy) acts.append(h('button', { title: t('cancel'), onclick: () => core.cancelTransfer(m.id) }, icon('close')));
  if (f.path && !busy) {
    acts.append(h('button', { title: t('openWithApp'), 'aria-label': t('openWithApp'), class: 'fopen', onclick: () => openReceived(f, false, m) }, icon(f.enc ? 'lock' : 'download')),
      h('button', { title: t('showFolder'), onclick: () => native.files.show(f.path) }, icon('folder')));
  }
  const card = h('div', { class: 'filecard' },
    h('div', { class: 'fi' }, icon(m.kind === 'voice' ? 'mic' : m.kind === 'image' ? 'image' : 'file')),
    h('div', { class: 'fn' }, rollTitle(f.name), h('span', { text: size(f.size || 0) + (status ? ' · ' + status : '') })),
    acts);
  const wrap = h('div', {}, card);
  if (m.state === 'sending' || m.state === 'receiving') { const p = h('div', { class: 'prog' }, h('i')); p.firstChild.style.width = Math.round((m.progress || 0) * 100) + '%'; wrap.append(p); }
  return wrap;
}

// ------------------------------------------------------------------ sounds and videos sent as files (2.4.0)
// Played in the chat by the app's own player, whatever the chat (private, group, channel). The file stays where it was
// saved: the player reads it through the app (only a file of the app's Downloads folder, whose first bytes say it is a
// sound or a video), and the buttons to open it in another app and to show it in its folder stay.
const VIDEO_EXT = /\.(mp4|m4v|webm|mkv|mov|ogv|3gp|3g2|avi|wmv|flv|mpe?g|ts)$/i, AUDIO_EXT = /\.(mp3|m4a|m4b|aac|ogg|oga|opus|wav|flac|wma|amr|aiff?|mka)$/i;
function mediaKind(m) {
  if (m.kind !== 'file' || !m.file || typeof m.file.name !== 'string') return null;
  return VIDEO_EXT.test(m.file.name) ? 'video' : AUDIO_EXT.test(m.file.name) ? 'audio' : null;
}
/** One player for a message, kept: drawing the message again (a reaction, a read mark) neither stops it nor starts it over. */
function mediaBox(m, mine, keep = true) {
  const box0 = keep && (ui.media ||= new Map()).get(m.id);
  if (box0) return box0;
  const f = m.file, kind = mediaKind(m);
  const el = h(kind, { class: 'mplay', preload: 'metadata', ...(kind === 'video' ? { playsinline: '', poster: BLANK } : { controls: '' }) });
  if (kind === 'audio') ear.hook(el);
  const acts = h('div', { class: 'macts' });
  const outside = () => h('button', { class: 'btn fopen', onclick: () => openReceived(f, false, m) }, icon(f.enc ? 'lock' : 'play'), t(f.enc ? 'sealedOpen' : 'openOutside'));
  if (f.path) acts.append(outside(), h('button', { class: 'btn', title: t('showFolder'), onclick: () => native.files.show(f.path) }, icon('folder'), t('showFolder')));
  const head = h('div', { class: 'mhead' }, h('div', { class: 'fi' }, icon(kind === 'video' ? 'video' : 'music')),
    h('div', { class: 'fn' }, rollTitle(f.name), h('span', { text: size(f.size || 0) })));
  const box = h('div', { class: 'mbox' }, head, kind === 'video' ? videoUi(el) : el, acts);
  // the format cannot be played here (or the file is gone from its folder): only the other ways stay
  let src = null;
  const cannot = () => {
    if (!el.isConnected && !box.contains(el)) return;
    el.removeAttribute('src');
    const spot = el.closest('.vwrap') || el;
    // 2.4.6: on the phone the app's own player plays it with the phone's decoders; the picture of the video stays
    if (src && src.startsWith('/__media/') && native.files && native.files.play) {
      const go = e => { e && e.stopPropagation(); native.files.play(src, f.name).then(ok => { if (!ok) spot2.replaceWith(h('div', { class: 'mnote' }, icon('warn'), t('cantPlay'))); }, () => {}); };
      const pic = ui.thumbs && ui.thumbs.get(m.id);
      const spot2 = kind === 'video'
        ? h('div', { class: 'vwrap vnative', role: 'button', 'aria-label': t('vPlay'), onclick: go }, pic ? h('img', { src: pic, alt: '' }) : '', h('button', { class: 'vbig', type: 'button', 'aria-label': t('vPlay'), onclick: go }, icon('play')))
        : h('button', { class: 'btn fopen', type: 'button', onclick: go }, icon('play'), t('vPlay'));
      spot.replaceWith(spot2);
      if (kind === 'video' && !pic && native.files.thumb) native.files.thumb(src).then(u => { if (u && /^data:image\/(jpeg|png);base64,/.test(u)) { (ui.thumbs ||= new Map()).set(m.id, u); spot2.prepend(h('img', { src: u, alt: '' })); } }, () => {});
      return;
    }
    spot.replaceWith(h('div', { class: 'mnote' }, icon('warn'), t(f.path ? 'cantPlay' : 'cantPlayHere')));
  };
  el.addEventListener('error', cannot);
  // a video whose picture the engine cannot draw (only its sound), or one it never starts to read: the same
  el.addEventListener('loadedmetadata', () => { if (kind === 'video' && !el.videoWidth) cannot(); });
  setTimeout(() => { if (el.isConnected && el.getAttribute('src') && el.readyState === 0) cannot(); }, 12000);   // a file of this device answers at once
  el.addEventListener('play', () => quiet(el));
  (async () => {
    if (f.path && f.enc) {             // 2.5.4: sealed: opened in memory (a very large one only when asked)
      if (f.size > SEALED_AUTO) { const go = el.closest('.vwrap') || el; go.replaceWith(h('button', { class: 'btn fopen', type: 'button', onclick: () => sealedView(m) }, icon('lock'), t('sealedOpen'))); return; }
      const b = await sealedBlob(m).catch(() => null);
      if (b) { src = ui.urls.get(m.id) || URL.createObjectURL(b); ui.urls.set(m.id, src); if (kind === 'audio') ear.hook(el, () => b); }
    } else if (f.path && native.files && native.files.media) { const r = await native.files.media(f.path).catch(() => null); if (r && /^\/__media\/[0-9a-f]{24}$/.test(r.url)) src = r.url; }
    if (!src && mine) {
      const b = core.outFiles.get(m.id);
      if (b) { src = ui.urls.get(m.id) || URL.createObjectURL(b); ui.urls.set(m.id, src); if (kind === 'audio') ear.hook(el, () => b); }   // kept: the list of files being sent forgets it
    }
    if (src) { el.src = src; if (kind === 'video') posterFor(el, m.id, src); } else cannot();
  })();
  if (keep) ui.media.set(m.id, box);
  return box;
}
// ------------------------------------------------------------------ the file gallery (2.4.6)
// Every photo, video, sound and document of the chats that is still on this device, newest first, by kind. A tap shows
// or plays it here; a long press (or the right button) offers sharing it and showing it in the chat it came from. Built
// from the app's own messages: it shows nothing of the phone but what came or went through Sharik.
const IMG_EXT = /\.(jpe?g|png|webp|gif|heic|heif|bmp)$/i;
const chatTitle = id => core.isNotes(id) ? t('notesTitle') : core.groups.has(id) ? (core.groups.get(id).name || '?') : core.displayName(id);
function galKind(m) {
  const f = m.file || {};
  if (m.kind === 'image' || /^image\//.test(f.mime || '') || IMG_EXT.test(f.name || '')) return 'photo';
  if (m.kind === 'voice') return 'voice';            // 2.5.4: a tab of their own: they are kept in the app, in no folder
  if (AUDIO_EXT.test(f.name || '')) return 'audio';
  if (VIDEO_EXT.test(f.name || '')) return 'video';
  return 'doc';
}
// 2.5.0: its top (the folder, the title, the tabs) stays in view while the list scrolls under it
function fileGallery(head = []) {
  const KINDS = [['all', 'galAll'], ['photo', 'galPhotos'], ['video', 'galVideos'], ['voice', 'galVoice'], ['audio', 'galAudio'], ['doc', 'galDocs']];
  let kind = 'all', list = [], shown = 120;
  const tabs = h('div', { class: 'galtabs', role: 'tablist' });
  const grid = h('div', { class: 'galgrid', id: 'galgrid' });
  const more = h('button', { class: 'btn ghost wide', id: 'galmore', hidden: true, onclick: () => { shown += 120; draw(); } }, t('galMore'));
  const box = h('div', { class: 'section filegal', id: 'filegal' }, h('div', { class: 'galtop', id: 'galtop' }, ...head, h('b', { text: t('galTitle') }), tabs), grid, more);
  const paintTabs = () => tabs.replaceChildren(...KINDS.map(([k, label]) => {
    const n = k === 'all' ? list.length : list.filter(x => x.k === k).length;
    return h('button', { class: 'chip' + (k === kind ? ' on' : ''), role: 'tab', 'aria-selected': String(k === kind), 'data-kind': k, type: 'button', onclick: () => { kind = k; shown = 120; paintTabs(); draw(); } }, t(label) + ' ' + n);
  }));
  const thumbOf = async (m, k, img) => {
    try {
      if (k === 'photo' && m.kind === 'image') { const u = await blobUrl(m.id); if (u) img.src = u; return; }
      if (k === 'video' && m.file.path && native.files && native.files.media && native.files.thumb) {
        if (ui.thumbs && ui.thumbs.has(m.id)) { img.src = ui.thumbs.get(m.id); return; }
        const r = await native.files.media(m.file.path); if (!r || !/^\/__media\/[0-9a-f]{24}$/.test(r.url)) return;
        const u = await native.files.thumb(r.url); if (u && /^data:image\/(jpeg|png);base64,/.test(u)) { (ui.thumbs ||= new Map()).set(m.id, u); img.src = u; }
      }
    } catch (e) {}
  };
  const cell = ({ m, k }) => {
    const img = h('img', { alt: '', draggable: 'false' });
    const ic = { photo: 'image', video: 'video', voice: 'mic', audio: 'music', doc: 'file' }[k];
    const c = h('button', { class: 'galcell g' + k, type: 'button', 'data-mid': m.id, title: m.file.name, 'aria-label': m.file.name },
      (k === 'photo' || k === 'video') ? img : null, h('span', { class: 'galic' }, icon(ic)),
      (k === 'audio' || k === 'doc' || k === 'voice') ? h('span', { class: 'galname', dir: 'auto', text: m.kind === 'voice' ? (m.from === core.myId ? t('galVoiceMine') : t('voiceMsg')) + (m.file.dur ? ' · ' + duration(Math.round(m.file.dur)) : '') : m.file.name }) : null,
      h('span', { class: 'galsub', text: chatTitle(m.chat) + ' · ' + shortWhen(m.ts) }));
    if (k === 'photo' || k === 'video') thumbOf(m, k, img);
    let lt = 0, long = false;
    c.addEventListener('pointerdown', () => { long = false; clearTimeout(lt); lt = setTimeout(() => { long = true; lt = 0; galMenu(m); }, 500); });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave', 'pointermove']) c.addEventListener(ev, e => { if (ev !== 'pointermove' || e.movementX * e.movementX + e.movementY * e.movementY > 64) { clearTimeout(lt); lt = 0; } });
    c.addEventListener('contextmenu', e => { e.preventDefault(); clearTimeout(lt); lt = 0; if (!long) { long = true; galMenu(m); } });
    c.addEventListener('click', () => { if (long) { long = false; return; } galOpen(m, k, photosShown()); });
    return c;
  };
  // the photos of the tab shown, in its order: a swipe in the photo view goes through them (2.4.8)
  const photosShown = () => (kind === 'all' || kind === 'photo' ? list : []).filter(x => x.k === 'photo' && x.m.kind === 'image').map(x => x.m);
  const draw = () => {
    const l = kind === 'all' ? list : list.filter(x => x.k === kind);
    grid.replaceChildren(...(l.length ? l.slice(0, shown).map(cell) : [h('p', { class: 'muted', text: t('galEmpty') })]));
    more.hidden = l.length <= shown;
  };
  (async () => {
    let all = [];
    try { all = await S.messages.all(); } catch (e) {}
    list = all.filter(m => m && m.file && (m.kind === 'image' || m.kind === 'voice' || m.kind === 'file') && !['failed', 'cancelled', 'receiving'].includes(m.state)
        && (m.file.path || m.file.inApp) && (core.contacts.has(m.chat) || core.groups.has(m.chat) || core.isNotes(m.chat)))
      .sort((a, b) => b.ts - a.ts).map(m => ({ m, k: galKind(m) }));
    paintTabs(); draw();
  })();
  paintTabs();
  return box;
}
/** A tap in the gallery: a photo in the photo view, a video or a sound in the app's player, a document as ever. */
async function galOpen(m, k, photos = null) {
  if (k === 'photo' && m.kind === 'image') { const g = photos && photos.some(x => x.id === m.id) ? photos : [m]; const u = await blobUrl(m.id).catch(() => null); if (u) { viewer(m, u, g.length > 1 ? g : null, { gal: true }); return; } }
  if (k === 'voice' && m.kind === 'voice') {
    const u = await blobUrl(m.id).catch(() => null); if (!u) { toast(t('fileGone')); return; }
    const a = h('audio', { class: 'mplay', controls: '', src: u, autoplay: '' }); ear.hook(a);
    dialog('galplay', t('voiceMsg'), [h('p', { class: 'muted', dir: 'auto', text: chatTitle(m.chat) + ' · ' + day(m.ts) + ' ' + time(m.ts) }), a], null, galBack);
    return;
  }
  if ((k === 'video' || k === 'audio') && mediaKind(m)) {
    const box = mediaBox(m, m.from === core.myId, false);
    dialog('galplay', m.file.name, [h('p', { class: 'muted', dir: 'auto', text: chatTitle(m.chat) + ' · ' + day(m.ts) + ' ' + time(m.ts) }), box],
      [h('button', { class: 'btn', onclick: () => { closeDialog(); galToChat(m); } }, icon('logo'), t('galInChat'))], galBack);
    return;
  }
  if (m.file.path) openReceived(m.file, false, m); else toast(t('fileGone'));
}
/** The file gallery on its own, from the top bar (2.4.9); its inner views come back to where it was opened. */
function galleryDialog() {
  // 2.5.0: with the settings guarded (pattern, fingerprint), the gallery asks the same, once for all its views
  if (lock.guards && !ui.setPass) { confirmMe(() => { ui.setPass = true; galleryDialog(); }); return; }
  const body = SECTION_BODY.files()[0]; ui.galTop = true; dialog('gallery', t('secFiles'), body);
}
function galBack() { if (ui.galTop) galleryDialog(); else settingsDialog('files'); }
function galToChat(m) {
  closeDialog();
  ui.jumpTarget = m.id;                     // 2.5.5: the chat is drawn from this message on, however old it is
  if (ui.chat === m.chat) renderMessages(); else openChat(m.chat);
  let n = 0; const tryJump = () => { if (document.getElementById('m-' + m.id)) jumpTo(m.id, true); else if (++n < 40) setTimeout(tryJump, 150); };
  tryJump();
}
function galMenu(m) {
  // 2.5.5: the phone reports a long press more than once (the pointer, then its own long press): one menu only
  if (ui.galMenuAt && Date.now() - ui.galMenuAt.t < 900 && ui.galMenuAt.id === m.id) return;
  ui.galMenuAt = { t: Date.now(), id: m.id };
  sheet(m.kind === 'voice' ? t('voiceMsg') : m.file.name, [
    ['share', t('shareMsg'), '', () => shareSheet([m]), 'galshare'],
    ['logo', t('galInChat'), chatTitle(m.chat), () => galToChat(m), 'galchat'],
    m.file.path && !m.file.enc ? ['download', t('openWithApp'), '', () => openReceived(m.file, false, m), 'galopen'] : null,       // a sealed one opens here with a tap
    m.file.enc ? ['save', t('saveCopy'), t('sealedPlainHint'), () => saveCopy(m), 'galsaveplain'] : null,
    m.file.path ? ['folder', t('showFolder'), '', () => native.files.show(m.file.path), 'galfolder'] : null,
    // 2.5.4: what is kept only in the app (voice messages, photos): a copy in the Downloads folder, to keep or play elsewhere
    !m.file.path && m.file.inApp && native.files && native.files.open ? ['save', t('saveCopy'), t('galSaveHint'), () => saveCopy(m), 'galsave'] : null,
  ]);
}
// ------------------------------------------------------------------ the video player (2.4.1)
// Its own buttons, the same on a computer and a phone: play, the time, moving in it, the sound (a level that slides up
// from its button, with mute below it), and enlarging it to the whole screen (the phone may turn on its side).
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';   // no grey picture of the engine's own
const clock = s => { s = Math.max(0, Math.floor(Number.isFinite(s) ? s : 0)); const h_ = Math.floor(s / 3600), m_ = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h_ ? `${h_}:${String(m_).padStart(2, '0')}:${x}` : `${m_}:${x}`; };
function videoUi(el) {
  const btn = (cls, ic, label, fn) => h('button', { class: 'vb ' + cls, type: 'button', title: label, 'aria-label': label, onclick: e => { e.stopPropagation(); fn(); } }, icon(ic));
  const toggle = () => { if (el.paused || el.ended) el.play().catch(() => {}); else el.pause(); };
  const big = h('button', { class: 'vbig', type: 'button', 'aria-label': t('vPlay'), onclick: e => { e.stopPropagation(); toggle(); } }, icon('play'));
  const playB = btn('vplay', 'play', t('vPlay'), toggle);
  const tm = h('span', { class: 'vtime', dir: 'ltr', text: '0:00 / 0:00' });
  const seek = h('input', { type: 'range', class: 'vseek', min: '0', max: '1000', value: '0', step: '1', 'aria-label': t('vSeek'), dir: 'ltr' });
  const volR = h('input', { type: 'range', class: 'vvolr', min: '0', max: '100', value: String(Math.round((ui.vol ?? 1) * 100)), step: '1', 'aria-label': t('vVolume') });
  const muteB = btn('vmute', 'volumeOff', t('vMute'), () => { el.muted = !el.muted; if (!el.muted && el.volume === 0) el.volume = 0.5; });
  const pop = h('div', { class: 'vpop', hidden: true, onclick: e => e.stopPropagation() }, h('div', { class: 'vvolbox' }, volR), muteB);
  const volB = btn('vvol', 'volume', t('vVolume'), () => { pop.hidden = !pop.hidden; awake(); });
  const fullB = btn('vfull', 'expand', t('vFull'), () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else (wrap.requestFullscreen ? wrap.requestFullscreen() : Promise.reject()).catch(() => { if (el.webkitEnterFullscreen) el.webkitEnterFullscreen(); });
  });
  const bar = h('div', { class: 'vbar', dir: 'ltr', onclick: e => e.stopPropagation() }, playB, tm, seek, h('div', { class: 'vvolw' }, volB, pop), fullB);
  const wrap = h('div', { class: 'vwrap', onclick: () => { if (wrap.classList.contains('hide')) awake(); else toggle(); } }, el, big, bar);
  el.volume = ui.vol ?? 1;
  let dragging = false, hideT = 0;
  const awake = () => { wrap.classList.remove('hide'); clearTimeout(hideT); if (!el.paused && pop.hidden) hideT = setTimeout(() => wrap.classList.add('hide'), 2800); };
  const paint = () => {
    const d = el.duration;
    tm.textContent = clock(el.currentTime) + ' / ' + clock(d);
    if (!dragging && Number.isFinite(d) && d > 0) seek.value = String(Math.round(el.currentTime / d * 1000));
  };
  const sound = () => {
    const off = el.muted || el.volume === 0;
    volB.replaceChildren(icon(off ? 'volumeOff' : 'volume')); muteB.replaceChildren(icon(off ? 'volume' : 'volumeOff'));
    muteB.title = t(off ? 'vUnmute' : 'vMute'); muteB.setAttribute('aria-label', muteB.title); muteB.classList.toggle('on', off);
    volR.value = String(el.muted ? 0 : Math.round(el.volume * 100));
  };
  const state = () => {
    const on = !el.paused && !el.ended;
    playB.replaceChildren(icon(on ? 'pause' : 'play')); playB.title = t(on ? 'vPause' : 'vPlay'); playB.setAttribute('aria-label', playB.title);
    wrap.classList.toggle('on', on); awake();
  };
  el.addEventListener('timeupdate', paint); el.addEventListener('loadedmetadata', paint); el.addEventListener('durationchange', paint);
  for (const e of ['play', 'pause', 'ended']) el.addEventListener(e, state);
  el.addEventListener('volumechange', sound);
  seek.addEventListener('input', () => { dragging = true; const d = el.duration; if (Number.isFinite(d)) { el.currentTime = seek.value / 1000 * d; tm.textContent = clock(el.currentTime) + ' / ' + clock(d); } awake(); });
  seek.addEventListener('change', () => { dragging = false; });
  volR.addEventListener('input', () => { const v = volR.value / 100; el.volume = v; el.muted = v === 0; ui.vol = v || ui.vol || 1; awake(); });
  wrap.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') awake(); });
  document.addEventListener('fullscreenchange', () => {
    const full = document.fullscreenElement === wrap;
    wrap.classList.toggle('full', full); fullB.replaceChildren(icon(full ? 'compress' : 'expand'));
    fullB.title = t(full ? 'vFullExit' : 'vFull'); fullB.setAttribute('aria-label', fullB.title);
  });
  sound(); state();
  return wrap;
}
/** A picture of the video before it plays: the phone draws one from the file; elsewhere a frame near its start. */
async function posterFor(el, id, src) {
  ui.thumbs ||= new Map();
  const put = u => { if (u && /^data:image\/(jpeg|png);base64,/.test(u)) { ui.thumbs.set(id, u); el.poster = u; } };
  if (ui.thumbs.has(id)) { el.poster = ui.thumbs.get(id); return; }
  if (native.files && native.files.thumb && src.startsWith('/__media/')) { const u = await native.files.thumb(src).catch(() => null); if (u) return put(u); }
  const g = document.createElement('video');
  g.muted = true; g.preload = 'auto'; g.playsInline = true;
  const done = () => { g.removeAttribute('src'); g.load(); };
  const tm = setTimeout(done, 10000);
  g.addEventListener('loadedmetadata', () => { try { g.currentTime = Math.min(0.5, (g.duration || 1) / 10); } catch (e) { done(); } }, { once: true });
  g.addEventListener('seeked', () => {
    clearTimeout(tm);
    try {
      const k = Math.min(1, 480 / Math.max(g.videoWidth, g.videoHeight, 1)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(g.videoWidth * k)); c.height = Math.max(1, Math.round(g.videoHeight * k));
      if (g.videoWidth) { c.getContext('2d').drawImage(g, 0, 0, c.width, c.height); put(c.toDataURL('image/jpeg', 0.72)); }
    } catch (e) {}
    done();
  }, { once: true });
  g.addEventListener('error', () => { clearTimeout(tm); done(); }, { once: true });
  g.src = src;
}
/** A name too long for its place moves slowly back and forth to show the whole of it (still, for those who asked for less motion). */
function rollTitle(name) {
  const sp = h('span', { text: name }), b = h('b', { class: 'rollt', title: name, dir: 'auto' }, sp);
  let tries = 0;
  const look = () => {
    if (!b.isConnected) { if (tries++ < 120) requestAnimationFrame(look); return; }
    const d = Math.max(b.scrollWidth, sp.scrollWidth) - b.clientWidth;
    b.classList.toggle('roll', d > 4);
    if (d > 4) { const rtl = getComputedStyle(b).direction === 'rtl'; b.style.setProperty('--roll', (rtl ? d : -d) + 'px'); b.style.setProperty('--rt', Math.max(6, d / 25 + 4) + 's'); }
  };
  requestAnimationFrame(look);
  if (window.ResizeObserver) new ResizeObserver(() => { tries = 0; look(); }).observe(b);
  return b;
}

/** Sounds and videos of the chats stop: a voice message, a call or the microphone takes over. */
function hushMedia(keep) { for (const x of document.querySelectorAll('.mplay')) if (x !== keep) x.pause(); }
/** Another chat: the players of this one go (a video left playing would go on unseen). */
function dropMedia() { if (!ui.media) return; for (const b of ui.media.values()) { const x = b.querySelector('.mplay'); if (x) { x.pause(); x.removeAttribute('src'); x.load(); } } ui.media.clear(); }

/** The sound of a voice message: one for all the places it is drawn in, so that drawing it again (a reaction, a read mark,
 *  the chat opened again, the chat of a game) neither stops it nor leaves it playing without a button. */
// ------------------------------------------------------------------ links in messages (2.4.4)
// A web address in a message is a link; a tap asks first, showing where it really goes (its site apart, in Latin letters
// when the name was written in others), then it opens outside Sharik: the browser, or the app the phone has for it.
// Only http and https: nothing that could run something here, or reach a file of this device.
const LINK_RE = /\b(?:https?:\/\/|www\.)[^\s<>"'«»]+/gi;
// 2.4.7: a message written in Markdown, drawn with the same links (checked, asked before opening) as any message
const shown = m => m.md ? mdPlain(m.text) : m.text;
const MD_ENV = {
  h, plain: s => linkify(s),
  link: (href, label) => { const c = cleanLink(href); return c ? h('a', { class: 'mlink', href: c, dir: 'auto', text: label, rel: 'noopener noreferrer', title: c, onclick: e => { e.preventDefault(); e.stopPropagation(); openLink(c); } }) : null; },
};
function linkify(text) {
  const out = []; let last = 0;
  for (const mm of String(text).matchAll(LINK_RE)) {
    let raw = mm[0];
    raw = raw.replace(/[.,;:!?،؛؟)\]}]+$/u, '');                 // the sentence's own marks after it
    if (!raw) continue;
    const href = cleanLink(/^www\./i.test(raw) ? 'https://' + raw : raw);
    if (mm.index > last) out.push(document.createTextNode(text.slice(last, mm.index)));
    if (href) out.push(h('a', { class: 'mlink', href, dir: 'ltr', text: raw, rel: 'noopener noreferrer', onclick: e => { e.preventDefault(); e.stopPropagation(); openLink(href); } }));
    else out.push(document.createTextNode(raw));
    last = mm.index + raw.length;
  }
  if (last < text.length) out.push(document.createTextNode(text.slice(last)));
  return out;
}
/** The address as the browser would read it, only when it is http(s) without a name and password in it; else null. */
function cleanLink(s) {
  try { const u = new URL(s); return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password && u.hostname ? u.href : null; } catch (e) { return null; }
}
async function openLink(href) {
  const u = new URL(href);
  const more = h('div', { class: 'linkask' },
    h('b', { class: 'linkhost', dir: 'ltr', text: u.hostname }),
    h('code', { class: 'linkurl', dir: 'ltr', text: href.length > 300 ? href.slice(0, 300) + '…' : href }),
    u.protocol === 'http:' ? h('p', { class: 'muted', dir: 'auto', text: t('linkPlain') }) : null);
  if (!await ask(t('linkAsk'), { ok: t('linkOpen'), more })) return;
  const r = native.openLink ? await native.openLink(href).catch(() => false) : (window.open(href, '_blank', 'noopener'), true);
  if (!r) toast(t('linkFailed'), 5000);
}

function voiceSound(m) {
  let a = ui.sounds.get(m.id);
  if (!a) { a = new Audio(); ear.hook(a, () => S.blobs.get(m.id)); a.mid = m.id; a.chat = m.chat; a.addEventListener('ended', () => voiceAfter(a)); a.addEventListener('error', () => voiceAfter(a)); ui.sounds.set(m.id, a); }
  return a;
}
/** auto: after the one before it. */
async function voicePlay(audio, url, auto) {
  quiet(); ui.playing = audio;
  if (!audio.src) {
    const u = await url().catch(() => null);
    if (ui.playing !== audio) return;                        // something else began, or it was stopped, meanwhile
    if (!u) { if (auto) voiceAfter(audio); else ui.playing = null; return; }
    audio.src = u;
  }
  audio.play().catch(() => {});
}
/** One has been heard to its end: the next voice message shown in the same chat plays, whoever sent it. Never over a call or a
 *  recording, nor behind the lock, nor in a chat no longer on the screen. */
function voiceAfter(audio) {
  if (ui.playing !== audio) return;
  ui.playing = null;
  if (!mayPlayNext()) return;
  for (const box of document.querySelectorAll('#msgs, .gcmsgs')) {
    const all = [...box.querySelectorAll('.voice[data-v]')], at = all.findIndex(v => v.dataset.v === audio.mid), next = at >= 0 && all[at + 1];
    if (!next) continue;
    const was = all[at].getBoundingClientRect(), view = box.getBoundingClientRect();
    if (was.bottom > view.top && was.top < view.bottom) next.scrollIntoView({ block: 'nearest' });        // followed, unless reading elsewhere
    voicePlay(voiceSound({ id: next.dataset.v, chat: audio.chat }), () => blobUrl(next.dataset.v), true);
    return;
  }
}
const mayPlayNext = () => playNext() && !lock.locked && !inCall() && !ui.rec && !ui.recOpening;
/** Voice messages being heard are paused: something else is to be heard, or the microphone opens. */
function quiet(keep) { const a = ui.playing; ui.playing = null; if (a) a.pause(); if (ear.state.handed && ear.state.handed !== keep) ear.takeBack(); gui.hush(); hushMedia(keep); }

/** d: one not sent yet (its sound is in d.url). */
// 2.4.4: the speed of voice messages (×1, ×1.5, ×2), the same for all of them, kept on this device
const VRATES = [1, 1.5, 2];
const vrate = () => { const r = Number(localStorage.getItem('sharik.vrate')); return VRATES.includes(r) ? r : 1; };
function voicePlayer(m, d) {
  const bars = 32, wave = h('div', { class: 'wave', role: 'slider', 'aria-label': t('vSeek'), tabindex: '0' });
  let seed = 0; for (const c of m.id) seed = (seed * 31 + c.charCodeAt(0)) >>> 0;
  for (let i = 0; i < bars; i++) { seed = (seed * 1103515245 + 12345) >>> 0; const bar = h('i'); bar.style.height = (25 + (seed % 75)) + '%'; wave.append(bar); }
  const knob = h('b', { class: 'knob' }); wave.append(knob);
  const audio = d ? new Audio() : voiceSound(m); if (d) d.auds.push(audio);
  const len = () => Number.isFinite(audio.duration) && audio.duration || m.file.dur || 0;        // a recording does not say its own length
  const btn = h('button', { class: 'play', title: '▶' });
  const dur = h('span', { class: 'dur' });
  const sp = h('button', { class: 'vspeed', type: 'button', title: t('vSpeed'), 'aria-label': t('vSpeed') });
  const rtl = () => getComputedStyle(wave).direction === 'rtl';
  const paint = () => {
    const p = len() ? Math.min(1, audio.currentTime / len()) : 0, rest = audio.ended || !audio.currentTime;
    [...wave.children].forEach((b, i) => b.tagName === 'I' && b.classList.toggle('on', i / bars < p)); dur.textContent = duration(rest ? m.file.dur || 0 : audio.currentTime);
    knob.style.insetInlineStart = (p * 100) + '%';
  };
  const speedText = () => { sp.textContent = '×' + audio.playbackRate; };
  const state = () => {
    btn.replaceChildren(icon(audio.paused || audio.ended ? 'play' : 'pause')); paint();
    const going = !audio.paused || (audio.currentTime > 0 && !audio.ended);
    sp.style.visibility = going ? '' : 'hidden'; knob.hidden = !going && !audio.currentTime; speedText();      // its place kept: the waves do not move
  };
  audio.playbackRate = vrate(); audio.defaultPlaybackRate = vrate();
  audio.addEventListener('timeupdate', paint);
  for (const e of ['play', 'pause', 'ended', 'ratechange']) audio.addEventListener(e, state);
  state();
  const start = () => { audio.playbackRate = vrate(); return voicePlay(audio, async () => d ? d.url : blobUrl(m.id)); };
  btn.onclick = () => { if (audio.paused) start(); else audio.pause(); };
  sp.onclick = e => {
    e.stopPropagation();
    const r = VRATES[(VRATES.indexOf(audio.playbackRate) + 1) % VRATES.length] || 1;
    localStorage.setItem('sharik.vrate', String(r)); audio.playbackRate = r; audio.defaultPlaybackRate = r; speedText();
    for (const a of ui.sounds.values()) if (a !== audio) { a.playbackRate = r; a.defaultPlaybackRate = r; }
  };
  // a tap on the waves, or a finger drawn along them (2.4.4), moves to that moment; not yet loaded: it starts there
  const at = x => { const r = wave.getBoundingClientRect(); let f = Math.min(1, Math.max(0, (x - r.left) / r.width)); if (rtl()) f = 1 - f; return f; };
  const seek = async f => {
    if (!audio.src) { await start(); if (!audio.src) return; if (!Number.isFinite(audio.duration) && !m.file.dur) await new Promise(r => audio.addEventListener('loadedmetadata', r, { once: true })); }
    const L = len(); if (L) { audio.currentTime = Math.min(L - 0.05, f * L); paint(); }
  };
  let drag = null;
  wave.addEventListener('pointerdown', e => { if (e.button) return; drag = { id: e.pointerId, x: e.clientX, y: e.clientY, on: false }; });
  wave.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.on) { if (Math.abs(e.clientX - drag.x) < 6 || Math.abs(e.clientX - drag.x) < Math.abs(e.clientY - drag.y)) return; drag.on = true; wave.setPointerCapture(e.pointerId); wave.classList.add('drag'); }
    e.preventDefault(); seek(at(e.clientX));
  });
  const end = e => { if (!drag || e.pointerId !== drag.id) return; const was = drag; drag = null; wave.classList.remove('drag'); if (was.on) { ui.waveDragAt = Date.now(); paint(); } };
  // a tap (the message's own rules first: while selecting, or just after a long press, it picks the message instead)
  wave.addEventListener('click', e => { if (Date.now() - (ui.waveDragAt || 0) < 300) return; seek(at(e.clientX)); });
  wave.addEventListener('pointerup', end); wave.addEventListener('pointercancel', end);
  wave.addEventListener('keydown', e => { const k = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!k || !audio.src) return; e.preventDefault(); const L = len(); audio.currentTime = Math.max(0, Math.min(L, audio.currentTime + k * (rtl() ? -1 : 1) * 2)); });
  return h('div', { class: 'voice', 'data-v': d ? null : m.id }, btn, wave, sp, dur);
}

function callLabel(m) {
  const c = m.call || {};
  const st = { missed: t('callMissed'), declined: t('callDeclined'), noanswer: t('callNoAnswer'), unreachable: t('callUnreachable'), busy: t('callBusy'), failed: t('callFailed'), cancelled: t('callNoAnswer') }[c.status];
  return st || ((c.video ? t('videoCall') : t('voiceCall')) + (c.dur ? ' · ' + duration(c.dur) : ''));
}
function callRow(m) {
  const c = m.call || {};
  const missed = c.status === 'missed' || (c.dir === 'in' && c.status !== 'done');
  return h('div', { class: 'callrow' + (missed ? ' missed' : '') },
    h('div', { class: 'ci' }, icon(c.video ? 'video' : 'phone')),
    h('div', {}, h('b', { text: c.video ? t('videoCall') : t('voiceCall') }),
      h('span', {}, icon(c.dir === 'out' ? 'callOut' : 'callIn'), c.status === 'done' ? (c.dir === 'out' ? t('callOut') : t('callIn')) + ' · ' + duration(c.dur || 0) : callLabel(m))));
}

function sysText(m) {
  switch (m.text) {
    case 'added': return t('addedNote');
    case 'group-created': return t('groupCreated');
    case 'group-joined': return t('groupJoined');
    case 'channel-created': return t('channelCreated');
    case 'channel-joined': return t('channelJoined');
    case 'member-invited': return t('memberInvited', core.displayName(m.who));
    case 'member-joined': return t('memberJoined', core.displayName(m.who));
    case 'invite-declined': return t('inviteDeclined', core.displayName(m.who));
    case 'follower-joined': return t('followerJoined', core.displayName(m.who));
    case 'follower-left': return t('followerLeft', core.displayName(m.who));
    case 'member-left': return t('memberLeft', core.displayName(m.who));
    case 'member-added': return t('memberAdded', core.displayName(m.who));
    case 'member-removed': return t('memberRemoved', core.displayName(m.who));
    case 'member-banned': return t('memberBanned', core.displayName(m.who));
    case 'group-closed': return t('groupClosed');
    case 'you-removed': return t('youRemoved');
    case 'you-banned': return t('youBanned');
    case 'you-admin': return t('youAdmin');
    case 'you-muted': return t('youMuted');
    case 'you-slow': return t('youSlow');
    case 'you-free': return t('youFree');
    case 'dm-asked': return t('dmAskedNote', core.displayName(m.who));
    case 'teams-off': return t('teamsOffNote');
    case 'teams-on': return t('teamsOnNote');
    case 'group-pic': return t('groupPicNote', m.who === core.myId ? t('you') : core.displayName(m.who));
    case 'mode-all': case 'mode-admins': case 'mode-owner': case 'mode-list': return t('modeNote', t('modes')[m.text.slice(5)]);
    default: return '';
  }
}

function onMessage(m, notify) {
  const tp = ui.typing.get(m.chat);                         // their message came: no more "typing" for them
  if (tp && tp.delete(m.from)) { if (ui.chat === m.chat) renderTyping(); }
  if (m.kind === 'voice' && m.state === 'unread' && !lock.locked) gui.voiceIn(m);      // heard from inside a game too
  if (ui.chat === m.chat) {
    if (ui.msgMap) ui.msgMap.set(m.id, m);
    const el = $('#msgs');
    const old = document.getElementById('m-' + m.id);
    if (old) {
      const ob = old.querySelector('.bubble');
      const end = el.scrollHeight - el.scrollTop - el.clientHeight < 60, or = old.querySelector('.rxs'), nr = rxChips(m);
      if (or) { if (nr) or.replaceWith(nr); else or.remove(); } else if (nr && ob) ob.after(nr);
      if (ob) ob.replaceWith(bubble(m, m.from === core.myId));
      if (end && !!or !== !!nr) el.scrollTop = el.scrollHeight;
      else old.replaceWith(...msgNodes(m, m).filter(n => !n.classList.contains('daysep')));
      // a photo, voice message or file that has finished arriving in the open chat is read now (2.4.0: it stayed unread)
      if (m.from !== core.myId && m.state === 'unread' && document.hasFocus() && !document.hidden) markRead(m.chat);
    } else if (el) {
      const near = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
      el.append(...msgNodes(m, ui.lastMsg));
      ui.lastMsg = m;
      if (near || m.from === core.myId) el.scrollTop = el.scrollHeight;
      if (m.from !== core.myId && document.hasFocus() && !document.hidden) markRead(m.chat);
    }
    if (m.alb) redrawAlbum(m);
  }
  if (notify && m.from !== core.myId && !core.isQuiet(m.chat) && (ui.chat !== m.chat || !document.hasFocus() || lock.locked)) {
    const who = core.displayName(m.from);
    // with the app's lock on, an alert says who wrote, never what
    const body = lock.on ? t('newMsg') : m.kind === 'text' ? shown(m).slice(0, 120) : m.kind === 'call' ? callLabel(m) : m.kind === 'game' ? gui.logLabel(m) : m.kind === 'voice' ? t('voiceMsg') : m.kind === 'image' ? t('photo') : (m.file && m.file.name);
    if (native.popup && !document.hasFocus()) native.popup({ kind: 'msg', who: m.from, ref: m.chat, title: core.groups.has(m.chat) ? who + ' — ' + core.groups.get(m.chat).name : who, body: body || '',
      tag: '💬 ' + t('newMsg'), actions: [{ id: 'close', label: t('close'), style: 'plain' }, { id: 'open', label: t('reply'), style: 'main' }], ttl: 15000,
      // 2.5.2: a reply from the notification itself, only without the app's lock (the lock keeps the chats for whoever opens it)
      reply: !lock.on && canCompose(m.chat), replyLabel: t('reply') });
    else native.attention(t('notifMsg', who), body || '');
    if (!(calls.call && calls.call.step === 'live')) sounds.play('msg');
  }
  renderList();
}

// ------------------------------------------------------------------ reactions to a message
const QUICK = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const myRx = m => ((m.rx || {})[core.myId] || {}).e || '';
const emoLabels = () => ({ hint: t('emoHint'), fav: t('emoFav'), favHint: t('emoFavHint'), favAdded: t('emoFavAdded'), favRemoved: t('emoFavRemoved'), note: x => toast(x, 1800), recent: t('emoRecent'), faces: t('emoFaces'), hands: t('emoHands'), hearts: t('emoHearts'), nature: t('emoNature'), food: t('emoFood'), activity: t('emoActivity') });
/** My reaction to m; the same one again takes it back. */
async function react(m, e) {
  closeMenu(); exitSelect();
  const now = await S.messages.get(m.id);
  if (now) await core.react(m.id, myRx(now) === e ? '' : e);
}
/** The row of emojis at the top of a message's menu. */
function rxRow(m) {
  const mine = myRx(m), list = mine && !QUICK.includes(mine) ? [mine, ...QUICK.slice(0, 5)] : QUICK;
  return h('div', { class: 'rxrow', role: 'toolbar', 'aria-label': t('react'), onclick: e => e.stopPropagation() },
    list.map(e => h('button', { class: 'rxbtn' + (e === mine ? ' on' : ''), type: 'button', 'data-rx': e, title: e, 'aria-pressed': String(e === mine), text: e, onclick: () => react(m, e) })),
    h('button', { class: 'rxbtn more', id: 'rxmore', type: 'button', title: t('reactMore'), 'aria-label': t('reactMore'), onclick: () => rxPick(m) }, icon('plus')));
}
function rxPick(m) {
  closeMenu();
  let lay = null;
  const close = () => lay.remove();
  lay = layer(h('div', { class: 'overlay sheetov', onclick: e => { if (e.target === e.currentTarget) close(); } },
    h('div', { class: 'sheet rxsheet', role: 'dialog', 'aria-modal': 'true' },
      h('header', {}, h('b', { text: t('react') }), h('button', { class: 'iconbtn', title: t('close'), 'aria-label': t('close'), onclick: close }, icon('close'))),
      emojiPanel(h, e => { close(); if (e !== myRx(m)) react(m, e); else exitSelect(); }, emoLabels()))));
}
/** Under the bubble: each emoji once, with how many; a tap says who. */
const rxCounts = m => {
  const by = new Map(), g = core.groups.get(m.chat);
  if (g && core.isChannel(g) && !core.staff(g)) {            // a channel's follower: the counts its owner and admins send
    for (const [e, n] of Object.entries((m.rxSum || {}).s || {})) by.set(e, n);
    const mine = myRx(m); if (mine && !by.has(mine)) by.set(mine, 1);
    return by;
  }
  for (const r of Object.values(m.rx || {})) if (r.e) by.set(r.e, (by.get(r.e) || 0) + 1);
  return by;
};
function rxChips(m) {
  const by = rxCounts(m);
  if (!by.size) return null;
  const n = [...by.values()].reduce((a, b) => a + b, 0), top = [...by].sort((a, b) => b[1] - a[1]).slice(0, 4);
  return h('button', { class: 'rxs' + (myRx(m) ? ' mine' : ''), type: 'button', 'aria-label': t('reactWho'), onclick: () => rxWho(m.id) }, top.map(([e]) => h('span', { text: e })), n > 1 ? h('i', { text: String(n) }) : null);
}
async function rxWho(mid) {
  const m = await S.messages.get(mid); if (!m) return;
  let lay = null;
  const g = core.groups.get(m.chat), counts = g && core.isChannel(g) && !core.staff(g);
  const close = () => lay.remove(), can = core.reactable(m);
  const list = counts ? [] : Object.entries(m.rx || {}).filter(([, r]) => r.e).sort((a, b) => b[1].at - a[1].at);
  if (counts) {                                                      // a follower: how many for each, and mine
    const mine = myRx(m);
    lay = layer(h('div', { class: 'overlay sheetov', onclick: e => { if (e.target === e.currentTarget) close(); } },
      h('div', { class: 'sheet', id: 'rxwho', role: 'dialog', 'aria-modal': 'true' },
        h('header', {}, h('b', { text: t('reactions') }), h('button', { class: 'iconbtn', title: t('close'), 'aria-label': t('close'), onclick: close }, icon('close'))),
        h('div', { class: 'rxlist' }, [...rxCounts(m)].sort((a, b) => b[1] - a[1]).map(([e, n]) => h('div', { class: 'sheetrow rxcount' }, h('span', { class: 'rxe', text: e }), h('b', { text: String(n) }))),
          mine && can ? h('button', { class: 'sheetrow', id: 'rxmine', onclick: () => { close(); react(m, mine); } }, h('span', { class: 'rxe', text: mine }), h('span', { class: 'st' }, h('b', { text: t('you') }), h('small', { text: t('reactUndo') }))) : null),
        h('p', { class: 'hint', text: t('channelRxHint') }))));
    return;
  }
  lay = layer(h('div', { class: 'overlay sheetov', onclick: e => { if (e.target === e.currentTarget) close(); } },
    h('div', { class: 'sheet', id: 'rxwho', role: 'dialog', 'aria-modal': 'true' },
      h('header', {}, h('b', { text: t('reactWho') }), h('button', { class: 'iconbtn', title: t('close'), 'aria-label': t('close'), onclick: close }, icon('close'))),
      h('div', { class: 'rxlist' }, list.map(([id, r]) => {
        const me = id === core.myId && can;
        return h(me ? 'button' : 'div', { class: 'sheetrow', id: me ? 'rxmine' : null, onclick: me ? () => { close(); react(m, r.e); } : null },
          avatar(id, 'sm'), h('span', { class: 'st' }, h('b', { dir: 'auto', text: whoName(id) }), me ? h('small', { text: t('reactUndo') }) : null), h('span', { class: 'rxe', text: r.e }));
      })))));
}
/** Someone reacted to a message of mine while I look elsewhere: said once a minute at most for each message. */
function onReacted(m, from, e) {
  if (ui.chat === m.chat && document.hasFocus() && !document.hidden && !lock.locked) return;
  const k = from + m.id, last = (ui.rxSaid ||= new Map()).get(k) || 0;
  if (Date.now() - last < 60000) return;
  ui.rxSaid.set(k, Date.now()); if (ui.rxSaid.size > 200) ui.rxSaid.delete(ui.rxSaid.keys().next().value);
  const who = core.displayName(from), what = m.kind === 'text' ? shown(m).slice(0, 80) : m.kind === 'voice' ? t('voiceMsg') : m.kind === 'image' ? t('photo') : (m.file && m.file.name) || '';
  const body = lock.on ? t('reacted') : e + ' ' + t('reactedTo', what);
  if (native.popup && !document.hasFocus()) native.popup({ kind: 'msg', who: from, ref: m.chat, title: core.groups.has(m.chat) ? who + ' — ' + core.groups.get(m.chat).name : who, body,
    tag: '💬 ' + t('reacted'), actions: [{ id: 'close', label: t('close'), style: 'plain' }, { id: 'open', label: t('open'), style: 'main' }], ttl: 6000 });
  else native.attention(who, body);
}

// ------------------------------------------------------------------ channels: what a follower has instead of the box
function followBar(g) {
  const quiet = core.isQuiet(g.id);
  return h('div', { class: 'followbar', id: 'followbar' },
    h('span', { class: 'fcount' }, icon('users'), t('followersN', core.followers(g))),
    h('button', { class: 'btn', id: 'quietbtn', type: 'button', 'aria-pressed': String(quiet), onclick: async () => { await core.setQuiet(g.id, !quiet); renderComposer(); } }, icon(quiet ? 'volumeOff' : 'bell'), t(quiet ? 'quietOff' : 'quietOn')),
    h('button', { class: 'btn danger', id: 'unfollowbtn', type: 'button', onclick: async () => { if (await ask(t('confirmUnfollow', g.name), { ok: t('unfollow'), danger: true })) { await core.leaveGroup(g.id); closeChat(); render(); toast(t('unfollowed')); } } }, icon('leave'), t('unfollow')));
}

// ------------------------------------------------------------------ invitations to groups and channels (2.1)
function inviteText(inv) { return t(inv.kind === 'channel' ? 'inviteChannel' : 'inviteGroup', core.displayName(inv.by), inv.name); }
function invitesDialog() {
  const list = core.pendingInvites();
  if (!list.length) { if (ui.dialog === 'invites') closeDialog(); return; }
  dialog('invites', t('invitesTitle'), list.map(inv => h('div', { class: 'section invite', 'data-invite': inv.gid },
    h('div', { class: 'invhead' }, avatar(inv.by, 'sm'), h('span', { class: 'st' }, h('b', { dir: 'auto', text: inv.name }), h('small', { text: inviteText(inv) + ' · ' + t(inv.kind === 'channel' ? 'followersN' : 'members', inv.n) }))),
    inv.ok ? h('p', { class: 'hint', text: t('inviteWaiting') }) : h('div', { class: 'seg' },
      h('button', { class: 'btn primary', 'data-accept': inv.gid, onclick: async () => { await core.acceptInvite(inv.gid); invitesDialog(); } }, icon('check'), t(inv.kind === 'channel' ? 'follow' : 'join')),
      h('button', { class: 'btn', 'data-decline': inv.gid, onclick: async () => { await core.declineInvite(inv.gid); invitesDialog(); } }, icon('close'), t('decline'))))));
}
function onInvited(inv) {
  renderList();
  const title = core.displayName(inv.by), body = lock.on ? t('newInvite') : inviteText(inv);
  if (native.popup && !document.hasFocus()) native.popup({ kind: 'msg', who: inv.by, ref: inv.by, title, body, tag: '👥 ' + t('newInvite'),
    actions: [{ id: 'close', label: t('close'), style: 'plain' }, { id: 'open', label: t('open'), style: 'main' }], ttl: 8000 });
  else native.attention(title, body);
  sounds.play('msg');
}

// ------------------------------------------------------------------ composer
function renderComposer() {
  const el = $('#composer'); if (!el) return;
  clear(el);
  const id = ui.chat;
  const c = core.contacts.get(id);
  if (c && c.needsRepair) { el.append(h('div', { class: 'notice', text: t('needsRepair') })); return; }
  if (c && !core.groups.has(id) && !core.isDirect(id)) {
    // met through a group only: privately, after adding with the code
    el.append(h('div', { class: 'notice col', id: 'pairfirst' }, h('span', { text: t('pairFirstChat', core.displayName(id)) }),
      h('button', { class: 'btn primary', onclick: addDialog }, icon('personAdd'), t('add'))));
    return;
  }
  if (core.groups.has(id)) {
    const g = core.groups.get(id), may = core.canPost(id);
    if (core.isChannel(g) && may.why === 'channel') { el.append(followBar(g)); return; }
    if (!may.ok && may.why !== 'slow') { el.append(h('div', { class: 'notice', id: 'nopost', text: refusedText(may) })); return; }
  }
  if (ui.edit && ui.edit.chat === id) el.append(editBar());
  else if (ui.reply && ui.reply.chat === id) el.append(replyBar());
  if (ui.rec) return renderRecording(el);
  if (drafts.get(id) && !(ui.edit && ui.edit.chat === id)) {
    const d = drafts.get(id);
    if (d.re && !(ui.reply && ui.reply.chat === id)) el.append(h('div', { class: 'replybar' }, icon('reply'), quoteBox(d.re)));
    el.append(h('div', { class: 'composer' }, draftBox(id, 'chat'))); return;
  }
  const ta = h('textarea', { rows: 1, placeholder: t('writeMsg'), dir: 'auto', maxlength: 8000 });
  ta.value = ui.edit && ui.edit.chat === id ? ui.edit.text : ui.drafts && ui.drafts[id] || '';
  const file = h('input', { type: 'file', multiple: true, class: 'hidden', onchange: () => { sendFiles([...file.files]); file.value = ''; } });
  const action = h('button', { class: 'sendbtn' });
  const setAction = () => {
    const hasText = ta.value.trim().length > 0;
    action.replaceChildren(icon(hasText ? 'send' : 'mic'));
    action.title = hasText ? t('send') : t('record') + ' — ' + t('recHold');
    action.setAttribute('aria-label', hasText ? t('send') : t('record'));
  };
  const send = () => {
    const v = ta.value; if (!v.trim()) return;
    // changing a message already sent: the draft that was there before comes back
    if (ui.edit && ui.edit.chat === id) { const e = ui.edit; ui.edit = null; core.editText(e.id, v); (ui.drafts ||= {})[id] = e.draft || ''; renderComposer(); return; }
    ta.value = ''; (ui.drafts ||= {})[id] = ''; ui.bigNo = null; setBig(false); setPreview(false); autosize(); setAction();
    core.sendText(id, v, { ...(takeReply(id) || {}), ...(mdOn() ? { md: true } : {}) });
    sounds.sendTone();                                          // 2.5.1: the small sound of a message gone
  };
  // 2.4.7: the large writing field — square, above the keyboard — opens by itself when writing starts on a phone (not
  // again once made small for this text); its button makes it small or large at any time
  const autosize = () => { fixDir(ta); if (comp.classList.contains('big')) { ta.style.height = ''; return; } ta.style.height = 'auto'; ta.style.height = Math.min(140, ta.scrollHeight) + 'px'; };
  ta.addEventListener('input', () => {
    if (ta.value && !comp.classList.contains('big') && ui.bigNo !== id && native && native.platform === 'phone') setBig(true);
    if (ui.edit && ui.edit.chat === id) { ui.edit.text = ta.value; autosize(); setAction(); return; }
    (ui.drafts ||= {})[id] = ta.value; autosize(); setAction(); if (ta.value) core.typing(id);
  });
  ta.addEventListener('keydown', e => { if (e.key === 'Escape' && ui.edit && ui.edit.chat === id) { e.preventDefault(); e.stopPropagation(); endEdit(); } });
  // Enter sends; in the large field (a place to write at length) Enter is a new line and the button sends
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !comp.classList.contains('big')) { e.preventDefault(); send(); } });
  ta.addEventListener('paste', e => { const fs = [...(e.clipboardData && e.clipboardData.files || [])]; if (fs.length) { e.preventDefault(); sendFiles(fs); } });
  action.addEventListener('click', () => { if (ta.value.trim()) send(); else startRecording(); });
  holdMic(action, () => !ta.value.trim());
  setAction();
  // the emoji panel, above the box, two ways: the button beside the box sends the emoji at once; the one inside the box
  // puts it where the cursor is, to add words or more emojis before sending (and while changing a message, both do)
  const emoBtn = h('button', { class: 'iconbtn', id: 'emobtn', type: 'button', title: t('emoSend'), 'aria-label': t('emoSend'), 'aria-expanded': String(ui.emoOpen === 'send') }, icon('smile'));
  const emoIn = h('button', { class: 'emoin', id: 'emoin', type: 'button', title: t('emoInsert'), 'aria-label': t('emoInsert'), 'aria-expanded': String(ui.emoOpen === 'insert') }, icon('smile'));
  const insert = e => {
    const a = ta.selectionStart ?? ta.value.length, b = ta.selectionEnd ?? a;
    ta.value = ta.value.slice(0, a) + e + ta.value.slice(b);
    const at = a + e.length; ta.setSelectionRange(at, at);
    (ui.drafts ||= {})[id] = ta.value; autosize(); setAction();
    if (window.innerWidth > 760) ta.focus();
  };
  const panelBox = h('div', { class: 'emowrap' });
  const sendEmo = e => { if (ui.edit && ui.edit.chat === id) { insert(e); return; } core.sendText(id, e, takeReply(id)); sounds.sendTone(); togglePanel(false); };
  // mode: false (closed), 'send' or 'insert'
  const togglePanel = mode => {
    ui.emoOpen = mode || false;
    emoBtn.setAttribute('aria-expanded', String(mode === 'send')); emoBtn.classList.toggle('on', mode === 'send');
    emoIn.setAttribute('aria-expanded', String(mode === 'insert')); emoIn.classList.toggle('on', mode === 'insert');
    panelBox.replaceChildren(...(mode ? [emojiPanel(h, mode === 'send' ? sendEmo : insert, emoLabels())] : []));
  };
  ui.emoClose = () => togglePanel(false);
  // a long press on either emoji button: the look of the emoji (2.5.2); a tap opens the panel as before
  const emoLook = () => { togglePanel(false); dialog('emolook', t('emoStyle'), [emojiStylePicker(() => setTimeout(closeDialog, 250)), h('p', { class: 'hint', text: t('emoStyleHint') })]); };
  onHold(emoBtn, emoLook, () => togglePanel(ui.emoOpen === 'send' ? false : 'send'));
  onHold(emoIn, emoLook, () => togglePanel(ui.emoOpen === 'insert' ? false : 'insert'));
  for (const b of [emoBtn, emoIn]) b.addEventListener('click', e => e.stopPropagation());
  ta.addEventListener('focus', () => { if (ui.emoOpen && window.innerWidth <= 760) togglePanel(false); });   // phone: the keyboard or the panel, not both
  // ---- 2.4.7: two rows — the box and its send/record button, then attach, camera, emoji and Markdown
  const sizeBtn = h('button', { class: 'tasize', id: 'tasize', type: 'button' });
  const prevBox = h('div', { class: 'mdprev text md', id: 'mdprev', dir: 'auto', hidden: true });
  const prevBtn = h('button', { class: 'mdtool', id: 'mdpreview', type: 'button', title: t('mdPreview'), 'aria-label': t('mdPreview'), 'aria-pressed': 'false' }, icon('eye'));
  function setPreview(on) {
    prevBox.hidden = !on; ta.hidden = on; prevBtn.setAttribute('aria-pressed', String(on)); prevBtn.classList.toggle('on', on);
    if (on) prevBox.replaceChildren(...(ta.value.trim() ? mdNodes(ta.value, MD_ENV) : [h('p', { class: 'muted', text: t('mdNothing') })]));
  }
  prevBtn.onclick = () => setPreview(prevBox.hidden);
  function setBig(on) {
    comp.classList.toggle('big', on);
    sizeBtn.replaceChildren(icon(on ? 'compress' : 'expand'));
    sizeBtn.title = t(on ? 'taSmall' : 'taBig'); sizeBtn.setAttribute('aria-label', sizeBtn.title); sizeBtn.setAttribute('aria-expanded', String(on));
    if (!on) setPreview(false);
    ui.big = on ? id : null; autosize();
  }
  sizeBtn.onclick = () => { const on = !comp.classList.contains('big'); if (!on) ui.bigNo = id; setBig(on); ta.focus(); };
  // Markdown (off unless turned on): the MD button turns it on and off; held, it shows the basics
  const mdBtn = h('button', { class: 'iconbtn mdbtn', id: 'mdbtn', type: 'button', text: 'MD' });
  const paintMd = () => { const on = mdOn(); mdBtn.classList.toggle('on', on); mdBtn.setAttribute('aria-pressed', String(on)); mdBtn.title = t(on ? 'mdOnHint' : 'mdOffHint'); mdBtn.setAttribute('aria-label', mdBtn.title); comp.classList.toggle('mdon', on); if (!on) setPreview(false); };
  onHold(mdBtn, () => mdHelp(), () => { setMdOn(!mdOn()); paintMd(); toast(t(mdOn() ? 'mdTurnedOn' : 'mdTurnedOff')); });
  // the tools: marks around what is chosen, or at the start of its lines
  const wrap = (a, b = a, hold = '') => {
    const s0 = ta.selectionStart ?? ta.value.length, s1 = ta.selectionEnd ?? s0, sel = ta.value.slice(s0, s1) || hold;
    ta.value = ta.value.slice(0, s0) + a + sel + b + ta.value.slice(s1);
    ta.setSelectionRange(s0 + a.length, s0 + a.length + sel.length); ta.focus(); ta.dispatchEvent(new Event('input'));
  };
  const lines = (pre, numbered = false) => {
    const s0 = ta.selectionStart ?? 0, s1 = ta.selectionEnd ?? s0, from = ta.value.lastIndexOf('\n', s0 - 1) + 1;
    const toE = ta.value.indexOf('\n', s1), to = toE < 0 ? ta.value.length : toE;
    const done = ta.value.slice(from, to).split('\n').map((l, k) => (numbered ? (k + 1) + '. ' : pre) + l).join('\n');
    ta.value = ta.value.slice(0, from) + done + ta.value.slice(to);
    ta.setSelectionRange(from + done.length, from + done.length); ta.focus(); ta.dispatchEvent(new Event('input'));
  };
  const tool = (id_, label, title, fn, cls = '') => h('button', { class: 'mdtool ' + cls, id: 'md' + id_, type: 'button', title: t(title), 'aria-label': t(title), onmousedown: e => e.preventDefault(), onclick: fn }, label);
  const mdbar = h('div', { class: 'mdbar', id: 'mdbar', role: 'toolbar', 'aria-label': t('mdTools') },
    tool('b', h('b', { text: 'B' }), 'mdBold', () => wrap('**', '**', t('mdSample'))),
    tool('i', h('i', { text: 'I' }), 'mdItalic', () => wrap('*', '*', t('mdSample'))),
    tool('s', h('s', { text: 'S' }), 'mdStrike', () => wrap('~~', '~~', t('mdSample'))),
    tool('h', 'H', 'mdHeading', () => lines('# ')),
    tool('q', '❝', 'mdQuote', () => lines('> ')),
    tool('ul', '•', 'mdList', () => lines('- ')),
    tool('ol', '1.', 'mdNumbered', () => lines('', true)),
    tool('c', h('code', { text: '</>' }), 'mdCode', () => (ta.value.slice(ta.selectionStart, ta.selectionEnd).includes('\n') ? wrap('```\n', '\n```') : wrap('`', '`', 'code'))),
    tool('a', icon('link'), 'mdLink', () => { const s0 = ta.selectionStart, s1 = ta.selectionEnd, sel = ta.value.slice(s0, s1) || t('mdSample'); ta.value = ta.value.slice(0, s0) + '[' + sel + '](https://)' + ta.value.slice(s1); const at = s0 + sel.length + 3 + 8; ta.setSelectionRange(at, at); ta.focus(); ta.dispatchEvent(new Event('input')); }),
    prevBtn);
  const comp = h('div', { class: 'composer col', id: 'comp' },
    mdbar,
    h('div', { class: 'crow' }, h('div', { class: 'tawrap' }, ta, prevBox, emoIn, sizeBtn), action),
    h('div', { class: 'ctools' },
      h('button', { class: 'iconbtn', id: 'attachbtn', type: 'button', title: t('attach'), 'aria-label': t('attach'), onclick: () => file.click() }, icon('attach')), file,
      h('button', { class: 'iconbtn', id: 'cambtn', type: 'button', title: t('camera'), 'aria-label': t('camera'), onclick: () => cameraSheet(id) }, icon('camera')),
      emoBtn, mdBtn));
  setBig(ui.big === id && !!ta.value); paintMd();
  el.append(panelBox, comp);
  togglePanel(ui.emoOpen === 'send' || ui.emoOpen === 'insert' ? ui.emoOpen : false);
  // drag and drop files onto the chat
  const main = $('#main');
  main.ondragover = e => { e.preventDefault(); };
  // only what comes from outside the app: a picture dragged within it is not a new file to send
  main.ondrop = e => { e.preventDefault(); if (ui.innerDrag) { ui.innerDrag = false; return; } const fs = [...e.dataTransfer.files]; if (fs.length) sendFiles(fs); };
  setTimeout(() => { autosize(); if (window.innerWidth > 760) ta.focus(); }, 0);
}

// ------------------------------------------------------------------ shared from another app (Android)
/** A file another app shared: read in pieces when sent, never loaded whole (except photos kept in the chat). */
function sharedFile(f) {
  const piece = (o, n) => ({ arrayBuffer: async () => { const r = await fetch(native.shareIn.url(f.t, o, n), { cache: 'no-store' }); if (!r.ok) throw new Error('share ' + r.status); return r.arrayBuffer(); } });
  return { name: f.name, size: f.size, type: f.type, slice: (a, b) => piece(a, Math.min(b, f.size) - a) };
}
async function wholeFile(f) {
  const parts = [];
  for (let o = 0; o < f.size; o += 4 << 20) parts.push(await sharedFile(f).slice(o, o + (4 << 20)).arrayBuffer());
  return new File(parts, f.name, { type: f.type });
}
async function takeShare() {
  let p = null;
  try { p = await native.shareIn.pending(); } catch (e) { return; }
  if (!p || (!(p.files || []).length && !p.text)) return;
  ui.share = { items: p.files || [], text: p.text || '' };
  if (core.profile) { if (ui.chat) closeChat(); renderList(); shareDialog(); }
}
function shareDialog() {
  const sh = ui.share; if (!sh) return;
  const chosen = new Set();
  const chats = chatTargets();
  const send = h('button', { class: 'btn primary', id: 'sharesend', disabled: true, onclick: async () => {
    const list = [...chosen], s = ui.share; ui.share = null; closeDialog(); renderList();
    for (const id of list) {
      if (s.text) await core.sendText(id, s.text);
      for (const f of s.items) {
        const img = /^image\/(jpeg|png|webp|gif)$/.test(f.type) && f.size <= 25 * 1024 * 1024;
        try { await core.sendFile(id, img ? await wholeFile(f) : sharedFile(f), img ? 'image' : 'file', f.name); } catch (e) { toast(t('stFailed')); }
      }
    }
    toast(t('shareSent'));
    if (list.length === 1) openChat(list[0]);
  } }, icon('send'), t('shareSend', 0));
  const rows = pickRows(chats, chosen, () => { send.disabled = !chosen.size; send.lastChild.textContent = t('shareSend', chosen.size); });
  const what = h('div', { class: 'sharewhat' }, sh.items.map(f => h('div', { class: 'sharefile' }, icon(/^image\//.test(f.type) ? 'image' : 'file'), h('span', { dir: 'auto', text: f.name }), h('small', { text: size(f.size) }))),
    sh.text ? h('div', { class: 'sharefile' }, icon('comments'), h('span', { dir: 'auto', text: sh.text.slice(0, 200) })) : null);
  dialog('share', t('shareTitle'), [what, h('div', { class: 'section' }, rows.length ? rows : h('p', { class: 'muted', text: t('shareNone') }))],
    [h('button', { class: 'btn', onclick: () => { ui.share = null; native.shareIn.done(); closeDialog(); renderList(); } }, t('shareCancel')), send]);
}

function refusedText(may) {
  if (!may) return '';
  if (may.why === 'slow') return t('slowWait', Math.ceil((may.wait || 0) / 60000));
  return t({ closed: 'groupClosed', removed: 'youRemoved', mode: 'onlyPosters', channel: 'channelOnlyStaff', muted: 'youMuted', pairFirst: 'pairFirst' }[may.why] || 'stFailed');
}

// several photos and videos chosen together go as one message (2.4.4): an album of up to 30, the others one by one
const ALBUM_MAX = 30;
const isPhotoFile = f => /^image\/(jpeg|png|webp|gif)$/.test(f.type);
const isAlbumItem = f => isPhotoFile(f) || /^video\//.test(f.type) || VIDEO_EXT.test(f.name || '');
// ------------------------------------------------------------------ Markdown in the box (2.4.7)
const mdOn = () => localStorage.getItem('sharik.md') === '1';            // off unless the person turns it on
const setMdOn = on => localStorage.setItem('sharik.md', on ? '1' : '0');
/** A button with a tap (fn) and a long press or right click (held). */
function onHold(btn, held, tap) {
  let timer = null, fired = false;
  btn.addEventListener('pointerdown', e => { if (e.button !== 0) return; fired = false; clearTimeout(timer); timer = setTimeout(() => { fired = true; timer = null; held(); }, 500); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) btn.addEventListener(ev, () => { clearTimeout(timer); timer = null; });
  btn.addEventListener('contextmenu', e => { e.preventDefault(); if (!fired) { fired = true; held(); } });
  btn.addEventListener('click', e => { e.preventDefault(); if (fired) { fired = false; return; } tap(); });
}
/** The basics of Markdown: what is typed, and what it gives. */
function mdHelp() {
  const rows = MD_HELP.map(([typed, k]) => h('div', { class: 'mdhrow' }, h('code', { class: 'mdtyped', dir: 'auto', text: typed.replace('نص', t('mdSample')).replace('عنوان', t('mdHeadingW')).replace('اقتباس', t('mdQuoteW')).replace(/عنصر/g, t('mdItemW')) }),
    h('div', { class: 'mdgives text md', dir: 'auto' }, ...mdNodes(typed.replace('نص', t('mdSample')).replace('عنوان', t('mdHeadingW')).replace('اقتباس', t('mdQuoteW')).replace(/عنصر/g, t('mdItemW')), MD_ENV)), h('small', { class: 'muted', text: t('mdK_' + k) })));
  dialog('mdhelp', t('mdHelpT'), [h('p', { class: 'muted', text: t(mdOn() ? 'mdHelpOn' : 'mdHelpOff') }), h('div', { class: 'mdhelp', id: 'mdhelp' }, rows)]);
}
/** The camera button (2.4.6): a photo or a video taken now, or the latest of the phone, with a message. */
function cameraSheet(chat) {
  if (ui.emoClose) ui.emoClose();
  openMediaSheet({ h, t, icon, native, layer, toast, send: async (files, caption) => {
    if (ui.chat !== chat) return;
    await sendFiles(files, caption);
  } });
}
async function sendFiles(files, caption = '') {
  let meta = takeReply(ui.chat);                                  // a reply: on the first of them
  const chat = ui.chat, sent = [];
  const media = files.filter(isAlbumItem), alb = new Map();
  for (let k = 0; k < media.length; k += ALBUM_MAX) {
    const part = media.slice(k, k + ALBUM_MAX);
    if (part.length < 2) continue;
    const id = [...crypto.getRandomValues(new Uint8Array(6))].map(b => b.toString(16).padStart(2, '0')).join('');
    part.forEach((f, i) => alb.set(f, { id, i, n: part.length }));
  }
  for (const f of [...media, ...files.filter(f => !isAlbumItem(f))]) {
    sent.push(core.sendFile(chat, f, isPhotoFile(f) ? 'image' : 'file', f.name, {}, { ...meta, ...(alb.has(f) ? { alb: alb.get(f) } : {}) }).catch(() => null));
    meta = {};
  }
  if (files.length) sounds.sendTone();                            // once for all of them
  // the message typed with them (2.4.6): right after them, as a message of its own, so every version shows it
  if (caption) { await Promise.all(sent); core.sendText(chat, caption); }
}

const inCall = () => !!((calls && calls.call) || (gcalls && gcalls.call));
/** An on/off switch with its name and what it does. */
function switchRow(id, ic, title, hint, on, set) {
  return h('label', { class: 'swrow' }, h('span', { class: 'si' }, icon(ic)), h('span', { class: 'st' }, h('b', { text: title }), h('small', { text: hint })),
    h('input', { type: 'checkbox', role: 'switch', class: 'switch', id, checked: on, onchange: e => set(e.target.checked) }));
}
/** How voice messages are recorded and heard: in Settings (pre 'msg'), and by holding the microphone button (pre 'rec'). */
const voiceSwitches = pre => [switchRow(pre + 'clean', 'clean', t('msgClean'), t('msgCleanHint'), msgClean(), setMsgClean),
  switchRow(pre + 'direct', 'send', t('msgDirect'), t('msgDirectHint'), sendDirect(), v => { setSendDirect(v); renderComposerSoon(); }),
  switchRow(pre + 'next', 'playnext', t('msgNext'), t('msgNextHint'), playNext(), setPlayNext)];
/** Holding the microphone button (or a right click): the choices for voice messages. A plain press records as ever. */
function holdMic(btn, can) {
  let timer = null, held = false, x = 0, y = 0;
  const open = touch => {
    clearTimeout(timer); timer = null;
    if (!can() || ui.rec) return;
    const close = () => lay.remove();
    const lay = layer(h('div', { class: 'overlay sheetov', id: 'recsheet', onclick: e => { if (e.target === e.currentTarget) close(); } },
      h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true' },
        h('header', {}, h('b', { text: t('voiceMsgs') }), h('button', { class: 'iconbtn', title: t('close'), 'aria-label': t('close'), onclick: close }, icon('close'))), voiceSwitches('rec'))));
    if (touch) untilLifted(lay);
  };
  btn.addEventListener('pointerdown', e => {
    held = false; clearTimeout(timer); timer = null;
    if (e.button !== 0 || !can()) return;
    x = e.clientX; y = e.clientY;
    timer = setTimeout(() => { held = true; open(e.pointerType === 'touch'); }, 500);
  });
  const drop = () => { clearTimeout(timer); timer = null; };
  btn.addEventListener('pointermove', e => { if (timer && Math.hypot(e.clientX - x, e.clientY - y) > 12) drop(); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) btn.addEventListener(ev, drop);
  btn.addEventListener('contextmenu', e => {
    if (!can()) return;
    e.preventDefault(); e.stopPropagation();
    if (held) return;                                     // the hold has opened it already
    const touch = timer !== null || e.pointerType === 'touch'; if (touch) held = true;
    open(touch);
  });
  // the press that opened the menu must not also start a recording
  btn.addEventListener('click', e => { if (held) { held = false; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
}

async function startRecording() {
  if (ui.recOpening) return;                                // pressed again before the microphone opened
  ui.recOpening = true; quiet();                            // or it would be in the recording
  const chat = ui.chat;
  try {
    const r = await Recording.start({ inCall: inCall(), max: 600, onMax: () => stopRecording() });
    ui.rec = { r, chat, timer: setInterval(() => { const s = $('#rectime'); if (s) s.textContent = duration(r.seconds()); drawRecWave(r); core.typing(chat, 'rec'); }, 100) };
    core.typing(chat, 'rec');                                  // the others see "recording…" (2.5.1)
  } catch (e) { toast(t(e.name === 'NoRealMic' ? 'noMicReal' : 'noMedia')); return; }
  finally { ui.recOpening = false; }
  renderComposer();
}
/** The recording is over: sent, or kept to be heard first. */
async function stopRecording() {
  const x = ui.rec; if (!x) return;
  ui.rec = null; clearInterval(x.timer);
  const meta = x.r.seconds() >= 1 ? takeReply(x.chat) : {};
  renderComposer();
  const v = await x.r.finish();
  if (v) await recorded(x.chat, v, meta);
}
/** What was recorded, in a chat or in a game. */
async function recorded(chat, v, meta = {}) {
  if (sendDirect() && await core.sendFile(chat, v.blob, 'voice', voiceName(), { dur: v.dur }, meta)) { sounds.sendTone(); return; }
  if (!core.contacts.has(chat) && !core.groups.has(chat)) return;      // deleted meanwhile
  await drafts.set(chat, { ...v, ...meta });                  // to be heard, or it could not be sent: never lost
}
/** Nothing recorded is thrown away by mistake: the recording waits while this is asked. → true when deleted */
async function dropRecording(r) {
  if (r.seconds() >= 1) {
    r.pause();
    if (!await ask(t('confirmDelRec'), { ok: t('delete'), danger: true })) { r.resume(); return false; }
  }
  await r.drop();
  return true;
}
/** The live wave of a recording (2.5.2): the newest level at the end of the line (left in Arabic), older ones moving away;
 *  what is not recorded yet shown as small dots. Drawn on a canvas sized to the screen's pixels. */
function drawRecWave(r) {
  const cv = $('#recwave'); if (!cv || !r.levels) return;
  const dpr = window.devicePixelRatio || 1, w = Math.round(cv.clientWidth * dpr), hh = Math.round(cv.clientHeight * dpr);
  if (!w || !hh) return;
  if (cv.width !== w || cv.height !== hh) { cv.width = w; cv.height = hh; }
  const g = cv.getContext('2d'); g.clearRect(0, 0, w, hh);
  const bw = Math.max(2, Math.round(3 * dpr)), gap = Math.max(1, Math.round(2 * dpr)), step = bw + gap, n = Math.floor(w / step);
  const lv = r.levels.slice(-n), rtl = document.documentElement.dir === 'rtl';
  const col = getComputedStyle(cv).color || '#ef4444';
  g.fillStyle = col;
  for (let i = 0; i < n; i++) {
    const k = i - (n - lv.length);                       // bars fill from the start; the newest is the last
    const x = rtl ? w - (i + 1) * step : i * step;
    if (k < 0) { g.globalAlpha = 0.45; g.fillRect(x, hh / 2 - dpr, bw, 2 * dpr); continue; }
    const v = Math.min(1, Math.sqrt(lv[k]) * 1.1), bh = Math.max(2 * dpr, v * hh * 0.92);
    g.globalAlpha = 1; g.fillRect(x, (hh - bh) / 2, bw, bh);
  }
  g.globalAlpha = 1;
}
function renderRecording(el) {
  const x = ui.rec, direct = sendDirect();
  el.append(h('div', { class: 'composer' },
    h('button', { class: 'iconbtn', id: 'recdel', title: t('delete'), 'aria-label': t('delete'), onclick: async () => { if (await dropRecording(x.r) && ui.rec === x) { ui.rec = null; clearInterval(x.timer); renderComposer(); } } }, icon('trash')),
    // 2.5.2: the voice drawn as it is recorded, bar after bar, beside the red dot and the time
    h('div', { class: 'recbar', role: 'status', 'aria-label': t('recording') }, h('i', { class: 'dot' }), h('span', { id: 'rectime', text: duration(x.r.seconds()) }),
      h('canvas', { class: 'recwave', id: 'recwave', 'aria-hidden': 'true' }),
      x.r.clean ? h('span', { class: 'recclean', title: t('cleanOn'), 'aria-label': t('cleanOn') }, icon('clean')) : null),
    h('button', { class: 'sendbtn', id: 'recend', title: t(direct ? 'sendVoice' : 'recListen'), 'aria-label': t(direct ? 'sendVoice' : 'recListen'), onclick: () => stopRecording() }, icon(direct ? 'send' : 'check'))));
}
/** A voice message not sent yet: listen, then send or delete. Drawn once for each place (the chat, a game), so that
 *  drawing the place again does not stop the sound. */
function draftBox(chat, place) {
  const d = drafts.get(chat); if (!d) return null;
  if (!d.els) { d.els = {}; d.auds = []; d.url = URL.createObjectURL(d.blob); d.off = () => { d.auds.forEach(a => a.pause()); URL.revokeObjectURL(d.url); }; }
  if (d.els[place]) return d.els[place];
  const send = async () => {
    if (d.going) return; d.going = true;
    const meta = place === 'chat' && ui.reply && ui.reply.chat === chat ? takeReply(chat) : { re: d.re };
    const m = await core.sendFile(chat, d.blob, 'voice', voiceName(), { dur: d.dur }, meta);
    d.going = false;
    if (m) { sounds.sendTone(); await drafts.drop(chat); }
  };
  return d.els[place] = h('div', { class: 'vdraft', 'data-draft': chat },
    h('button', { class: 'iconbtn vdel', type: 'button', title: t('delete'), 'aria-label': t('delete'), onclick: async () => { d.auds.forEach(a => a.pause()); if (await ask(t('confirmDelRec'), { ok: t('delete'), danger: true })) await drafts.drop(chat); } }, icon('trash')),
    h('div', { class: 'vdbody' }, voicePlayer({ id: 'draft' + d.dur, file: { dur: d.dur } }, d)),
    h('button', { class: 'sendbtn vsend', type: 'button', title: t('sendVoice'), 'aria-label': t('sendVoice'), onclick: send }, icon('send')));
}
const quietDrafts = () => { for (const d of drafts.map.values()) if (d.auds) d.auds.forEach(a => a.pause()); };
const renderComposerSoon = () => { if (ui.rec) renderComposer(); };

// ------------------------------------------------------------------ menus, toasts, lightbox
/** The reactions and everything that can be done with one message. e: where it was clicked; null: beside the message (a long press). */
function msgMenu(e, m) {
  closeMenu();
  m = (ui.msgMap && ui.msgMap.get(m.id)) || m;                  // as it is now (a reaction may have come since it was drawn)
  const g = albumOf(m);
  if (g.length > 1) return albumMenu(e, m, g);
  const items = [];
  if (canReply(m)) items.push(['reply', t('reply'), () => startReply(m)]);
  if (m.kind === 'text') items.push(['copy', t('copy'), () => { navigator.clipboard.writeText(m.text).then(() => toast(t('copied'))); }]);
  if (m.chat === ui.chat && core.editable(m)) items.push(['edit', t('editMsg'), () => startEdit(m)]);
  if (shareable(m)) items.push(['forward', t('forward'), () => forwardDialog([m])], ['share', t('shareMsg'), () => shareSheet([m])]);
  if (!ui.sel) items.push(['selectAll', t('select'), () => enterSelect(m)]);
  if (m.file && m.file.path && m.kind === 'file') items.push(['download', t(m.file.enc ? 'sealedOpen' : 'openWithApp'), () => openReceived(m.file, false, m)]);
  if (m.file && m.file.enc) items.push(['save', t('saveCopy'), () => saveCopy(m)]);
  if (m.file && m.file.path) items.push(['folder', t('showFolder'), () => native.files.show(m.file.path)]);
  if (m.from === core.myId && (m.state === 'failed' || (m.state === 'cancelled' && m.file))) items.push(['refresh', t(m.state === 'cancelled' ? 'resend' : 'retry'), () => resend(m)]);
  if (m.state === 'sending' || m.state === 'receiving') items.push(['close', t('cancel'), () => core.cancelTransfer(m.id)]);
  items.push(['trash', t('delete'), async () => { if (await ask(t('confirmDelete1'), { ok: t('delete'), danger: true , guard: true })) core.deleteForMe(m.id); }, 'danger']);
  // chosen: the message is no longer picked (deleting asks first, and ends it by itself)
  if (ui.sel) for (const it of items) if (it[3] !== 'danger') { const fn = it[2]; it[2] = () => { exitSelect(); fn(); }; }
  popMenu(e ? e.clientX : 0, e ? e.clientY : 0, items, m.chat === ui.chat && core.reactable(m) ? rxRow(m) : null);
  if (!e) { besideMsg($('#menu'), m); untilLifted($('#menu')); }
}
/** Opened while the finger is still down, perhaps right under it: lifting that finger must not choose anything. */
function untilLifted(menu) {
  let ready = false;
  const up = () => { document.removeEventListener('touchend', up, true); document.removeEventListener('touchcancel', up, true); setTimeout(() => { ready = true; }, 250); };
  document.addEventListener('touchend', up, true); document.addEventListener('touchcancel', up, true);
  menu.addEventListener('click', ev => { if (!ready) { ev.preventDefault(); ev.stopPropagation(); } }, true);
}
/** Under the message or over it, so that it stays in sight; a very tall one is partly covered. */
function besideMsg(menu, m) {
  const el = document.getElementById('m-' + m.id), box = $('#msgs'); if (!el || !box) return;
  const b = el.querySelector('.bubble').getBoundingClientRect(), a = box.getBoundingClientRect(), w = menu.offsetWidth, hgt = menu.offsetHeight, chip = el.querySelector('.rxs');
  const low = (chip ? chip.getBoundingClientRect().bottom : b.bottom) + 8, high = b.top - hgt - 8;
  const top = low + hgt <= innerHeight - 8 ? low : high >= a.top ? high : high >= 8 ? high : innerHeight - hgt - 8;
  menu.style.top = Math.max(8, top) + 'px';
  menu.style.left = Math.max(8, Math.min(b.left + b.width / 2 > innerWidth / 2 ? b.right - w : b.left, innerWidth - w - 8)) + 'px';
}
function closeMenu() { const m = $('#menu'); if (m) m.remove(); ui.menuFrom = null; }

function toast(text, ms = 3500) {
  const el = h('div', { class: 'toast', text });
  $('#toasts').append(el);
  setTimeout(() => el.remove(), ms);
}

// ------------------------------------------------------------------ layers: the photo viewer, sheets, the confirmation box
// Above everything else; the Back key and Escape close the top one.
function layer(el, onClose) { el.classList.add('layer'); el.__close = onClose || (() => el.remove()); document.body.append(el); return el; }
function closeTopLayer() { const all = document.querySelectorAll('.layer'); const top = all[all.length - 1]; if (!top) return false; closeMenu(); top.__close(); return true; }

/** A yes / no question in the app's own design (never the browser's box). */
function ask(text, { ok = t('ok'), danger = false, guard = false, more = null, cancel = t('cancel') } = {}) {
  if (guard) return ask(text, { ok, danger, more, cancel }).then(y => y && guardDel());
  return new Promise(res => {
    closeMenu();
    let lay = null;
    const done = v => { if (!lay || !lay.isConnected) return; lay.remove(); res(v); };
    const okBtn = h('button', { class: 'btn ' + (danger ? 'dangerfill' : 'primary'), id: 'cfmok', onclick: () => done(true) }, ok);
    lay = layer(h('div', { class: 'overlay askov', onclick: e => { if (e.target === e.currentTarget) done(false); } },
      h('div', { class: 'dialog ask', role: 'alertdialog', 'aria-modal': 'true' },
        h('div', { class: 'content' }, h('p', { dir: 'auto', text }), more),
        h('footer', {}, h('button', { class: 'btn', id: 'cfmno', onclick: () => done(false) }, cancel), okBtn))), () => done(false));
    okBtn.focus();
  });
}

/** Choices that slide up from the bottom on a phone (a card in the middle on a wide screen). items: [icon, label, sub, fn, id] */
function sheet(title, items) {
  let lay = null;
  const close = () => lay.remove();
  lay = layer(h('div', { class: 'overlay sheetov', onclick: e => { if (e.target === e.currentTarget) close(); } },
    h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true' },
      h('header', {}, h('b', { text: title }), h('button', { class: 'iconbtn', title: t('close'), 'aria-label': t('close'), onclick: close }, icon('close'))),
      items.filter(Boolean).map(([ic, label, sub, fn, id]) => h('button', { class: 'sheetrow', id, onclick: () => { close(); fn(); } },
        h('span', { class: 'si' }, icon(ic)), h('span', { class: 'st' }, h('b', { text: label }), sub ? h('small', { text: sub }) : null))))));
}

function popMenu(x, y, items, top) {
  // the button that opened the menu closes it when pressed again (2.5.2), as everywhere else
  const from = (window.event && window.event.currentTarget instanceof Element) ? window.event.currentTarget : null;
  if (from && $('#menu') && ui.menuFrom === from) { closeMenu(); return; }
  closeMenu();
  ui.menuFrom = from;
  const menu = h('div', { class: 'menu', id: 'menu' }, top, items.map(([ic, label, fn, cls]) => h('button', { class: cls || '', onclick: ev => { ev.stopPropagation(); closeMenu(); fn(); } }, icon(ic), label)));
  document.body.append(menu);
  const r = menu.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px';
  menu.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + 'px';
}

// ------------------------------------------------------------------ replying
const whoName = id => id === core.myId ? t('you') : core.displayName(id);
const REPLYABLE = new Set(['text', 'image', 'voice', 'file']);
function canCompose(id) {
  if (core.isNotes(id)) return true;
  if (core.groups.has(id)) { const may = core.canPost(id); return may.ok || may.why === 'slow'; }
  const c = core.contacts.get(id);
  return !!c && !c.needsRepair && core.isDirect(id);
}
function canReply(m) { return REPLYABLE.has(m.kind) && m.chat === ui.chat && canCompose(m.chat); }
function startReply(m, whole = false) {
  const re = core.quote(m, whole ? albumOf(m).length : 0); if (!re) return;
  exitSelect();
  ui.reply = { chat: m.chat, re };
  renderComposer();
  const ta = $('#composer textarea'); if (ta) ta.focus();
}
/** What the next message carries: the reply being written, used once. */
function takeReply(chat) {
  if (!ui.reply || ui.reply.chat !== chat) return {};
  const re = ui.reply.re; ui.reply = null;
  const bar = $('#replybar'); if (bar) bar.remove();
  return { re };
}
function quoteBox(re, chat = ui.chat) {
  // who said it and what (2.4.5): from the message itself when it is here, not as the sender of the reply tells it;
  // a quote of something not in this chat is shown as it came, with no picture (it may not show another chat's photo)
  const here = ui.msgMap && ui.msgMap.get(re.id);
  if (here && here.chat === chat) re = { ...re, from: here.from, kind: re.kind === 'album' ? 'album' : (here.kind === 'image' || here.kind === 'voice' || here.kind === 'file') ? here.kind : 'text', text: here.kind === 'text' ? String(shown(here) || '').slice(0, 200) : here.file ? String(here.file.name || '').slice(0, 200) : re.text };
  const k = { image: 'image', voice: 'mic', file: 'file', album: 'image' }[re.kind];
  const body = re.kind === 'text' ? re.text : re.kind === 'image' ? t('photo') : re.kind === 'voice' ? t('voiceMsg') : re.kind === 'album' ? t('albumN', re.n) : (re.text || t('file'));
  const q = h('div', { class: 'quote', onclick: () => jumpTo(re.id) },
    h('div', { class: 'qt' }, h('b', { dir: 'auto', text: whoName(re.from) }), h('span', { dir: 'auto' }, k ? icon(k) : null, String(body).split('\n')[0].slice(0, 160))));
  if (re.kind === 'image' || re.kind === 'album') S.messages.get(re.id).then(o => o && o.chat === chat ? blobUrl(re.id) : null).then(u => { if (u) q.append(h('img', { class: 'qimg', src: u, alt: '' })); }).catch(() => {});
  return q;
}
/** Changing a text already sent, in the same box it was written in. */
function startEdit(m) {
  exitSelect(); ui.reply = null;
  ui.edit = { chat: m.chat, id: m.id, text: m.text, orig: m.text, draft: (ui.drafts || {})[m.chat] || '' };
  renderComposer();
  const ta = $('#composer textarea'); if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); ta.dispatchEvent(new Event('input')); }
}
function endEdit() { if (!ui.edit) return; ui.edit = null; renderComposer(); }
function editBar() {
  return h('div', { class: 'replybar editbar', id: 'editbar' }, icon('edit'),
    h('div', { class: 'quote' }, h('div', { class: 'qt' }, h('b', { text: t('editMsg') }), h('span', { dir: 'auto', text: String(ui.edit.orig).split('\n')[0].slice(0, 160) }))),
    h('button', { class: 'iconbtn', id: 'editclose', title: t('cancel'), 'aria-label': t('cancel'), onclick: endEdit }, icon('close')));
}
function replyBar() {
  return h('div', { class: 'replybar', id: 'replybar' }, icon('reply'), quoteBox(ui.reply.re),
    h('button', { class: 'iconbtn', id: 'replyclose', title: t('cancel'), 'aria-label': t('cancel'), onclick: () => { ui.reply = null; renderComposer(); } }, icon('close')));
}
/**
 * steady (2.5.5): kept in the middle for a few seconds while the photos and videos above it take their size (the
 * chat would otherwise move it away); a touch, the wheel or a key gives the chat back to the person at once.
 */
function jumpTo(id, steady = false) {
  const el = document.getElementById('m-' + id); if (!el) return;
  el.scrollIntoView({ block: 'center', behavior: steady ? 'auto' : 'smooth' });
  el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
  if (!steady) return;
  const box = $('#msgs'); if (!box) return;
  let stop = false, k = 0;
  const quit = () => { stop = true; };
  for (const ev of ['touchstart', 'wheel', 'keydown', 'mousedown']) box.addEventListener(ev, quit, { once: true, passive: true });
  const tick = () => {
    if (stop || !el.isConnected || ++k > 30) return;
    const r = el.getBoundingClientRect(), b = box.getBoundingClientRect();
    if (Math.abs((r.top + r.bottom) / 2 - (b.top + b.bottom) / 2) > 24) el.scrollIntoView({ block: 'center' });
    setTimeout(tick, 120);
  };
  setTimeout(tick, 120);
}

// ------------------------------------------------------------------ touch and mouse on a message
// Phone: a long press selects; swiping right replies, left shares. Computer: the right button opens the menu;
// Ctrl + click selects. While selecting, a tap picks the message instead of what it would otherwise do.
function msgGestures(wrap, m) {
  let press = null, fired = false, sx = 0, sy = 0, dx = 0, mode = null, hint = null, pressAt = 0, onWave = false;
  const longPress = () => {
    clearTimeout(press); press = null;
    if (fired) return;
    fired = true; mode = 'press'; pressAt = Date.now();
    if (navigator.vibrate) try { navigator.vibrate(15); } catch (e) {}
    toggleSel(m);
    closeMenu();
    if (ui.sel && ui.sel.has(m.id) && ui.sel.size === albumOf(m).length) msgMenu(null, m);
  };
  wrap.addEventListener('contextmenu', e => {
    e.preventDefault();
    if (Date.now() - pressAt < 900) return;                     // the phone's own long press, already handled
    if (press !== null || mode) { longPress(); return; }        // a long press the phone reports first
    if (ui.sel) toggleSel(m); else msgMenu(e, m);
  });
  wrap.addEventListener('click', e => {
    if (Date.now() - pressAt < 900) { e.preventDefault(); e.stopPropagation(); return; }
    if (!ui.sel && !(e.ctrlKey || e.metaKey)) return;
    e.preventDefault(); e.stopPropagation();
    toggleSel(m);
  }, true);
  wrap.addEventListener('touchstart', e => {
    clearTimeout(press); press = null;
    if (e.touches.length !== 1) return;
    sx = e.touches[0].clientX; sy = e.touches[0].clientY; dx = 0; mode = null; fired = false; onWave = !!e.target.closest('.voice .wave');
    press = setTimeout(longPress, 500);
  }, { passive: true });
  wrap.addEventListener('touchmove', e => {
    if (e.touches.length !== 1 || mode === 'press') return;
    slide(e.touches[0].clientX - sx, e.touches[0].clientY - sy);
  }, { passive: true });
  const slide = (x, y) => {
    if (!mode) {
      if (Math.abs(x) < 10 && Math.abs(y) < 10) return;
      clearTimeout(press); press = null;
      mode = !ui.sel && !onWave && Math.abs(x) > Math.abs(y) * 1.4 ? 'swipe' : 'scroll';     // along a voice message's waves: moving in it (2.4.4)
      if (mode === 'swipe') { hint = h('span', { class: 'swipehint' }); wrap.append(hint); }
    }
    if (mode !== 'swipe') return;
    dx = Math.max(-90, Math.min(90, x));
    wrap.style.transform = `translateX(${dx}px)`;
    hint.replaceChildren(icon(dx > 0 ? 'reply' : 'share'));
    hint.className = 'swipehint ' + (dx > 0 ? 'l' : 'r') + (Math.abs(dx) > 56 ? ' on' : '');
  };
  // the mouse, from a picture, a video, a file or a voice message (on text it selects words, as it should): the same slide as
  // a finger's, to reply or to share; the browser's own drag of the picture would drop it back into the chat as a new file
  wrap.addEventListener('dragstart', e => e.preventDefault());
  wrap.addEventListener('mousedown', e => {
    if (e.button !== 0 || ui.sel || e.target.closest('.voice .wave') || !e.target.closest('img, video, canvas, .filecard, .voice, .vnote, .media, .thumb')) return;
    e.preventDefault();
    sx = e.clientX; sy = e.clientY; dx = 0; mode = null;
    const mv = ev => { if (!(ev.buttons & 1)) { up(); return; } slide(ev.clientX - sx, ev.clientY - sy); };
    const up = () => { window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); const was = mode; end(); if (was === 'swipe') { pressAt = Date.now() - 500; } };
    window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
  });
  const end = () => {
    clearTimeout(press); press = null;
    if (mode === 'swipe') {
      wrap.style.transition = 'transform .18s'; wrap.style.transform = '';
      setTimeout(() => { wrap.style.transition = ''; }, 200);
      if (hint) { hint.remove(); hint = null; }
      if (dx > 56) { if (canReply(m)) startReply(m); }
      else if (dx < -56) { if (shareable(m)) shareSheet([m]); }
    }
    mode = null;
  };
  wrap.addEventListener('touchend', end);
  wrap.addEventListener('touchcancel', end);
}

// ------------------------------------------------------------------ selecting several messages
function enterSelect(m) { closeMenu(); ui.sel = new Set([m.id]); markSel(); renderHead(); }
function exitSelect() { if (!ui.sel) return; ui.sel = null; closeMenu(); markSel(); renderHead(); }
function toggleSel(m) {
  const g = albumOf(m);                                           // an album: all of it, at once
  if (!ui.sel) { enterSelect(m); for (const x of g) ui.sel.add(x.id); markSel(); renderHead(); return; }
  closeMenu();
  if (ui.sel.has(m.id)) g.forEach(x => ui.sel.delete(x.id)); else g.forEach(x => ui.sel.add(x.id));
  if (!ui.sel.size) { exitSelect(); return; }
  markSel(); renderHead();
}
function markSel() {
  const box = $('#msgs'); if (!box) return;
  box.classList.toggle('selecting', !!ui.sel);
  for (const el of box.querySelectorAll('.msg')) el.classList.toggle('sel', !!ui.sel && ui.sel.has(el.id.slice(2)));
}
function selMsgs() { return [...(ui.sel || [])].map(id => ui.msgMap && ui.msgMap.get(id)).filter(Boolean).sort((a, b) => a.ts - b.ts); }
/** One message: all that can be done with it. Several: only what goes for them all, passing on and deleting. */
function renderSelBar(el) {
  const list = selMsgs(), one = list.length === 1 ? list[0] : null;
  const texts = one && one.kind === 'text', canShare = list.some(shareable);
  const btn = (ic, title, fn, id, cls) => h('button', { class: 'iconbtn' + (cls ? ' ' + cls : ''), id, title, 'aria-label': title, onclick: fn }, icon(ic));
  el.classList.add('selbar');
  put(clear(el),
    h('div', { class: 'hwho' }, btn('close', t('cancel'), exitSelect, 'selclose'), h('b', { class: 'selcount', id: 'selcount', title: t('selectedN', list.length), text: innerWidth <= 760 ? String(list.length) : t('selectedN', list.length) })),
    h('div', { class: 'hacts' },
      one && canReply(one) ? btn('reply', t('reply'), () => startReply(one), 'selreply') : null,
      texts ? btn('copy', t('copy'), () => copyMsgs(list), 'selcopy') : null,
      canShare ? btn('forward', t('forward'), () => forwardDialog(list), 'selfwd') : null,
      canShare ? btn('share', t('shareMsg'), () => shareSheet(list), 'selshare') : null,
      btn('trash', t('delete'), () => deleteMsgs(list), 'seldel', 'danger'),
      one ? btn('dots', t('more'), e => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); msgMenu({ clientX: r.left, clientY: r.bottom + 4 }, one); }, 'selmore') : null));
}
function copyMsgs(list) {
  const text = list.length === 1 ? list[0].text : list.map(m => `[${time(m.ts)}] ${whoName(m.from)}: ${m.text}`).join('\n');
  navigator.clipboard.writeText(text).then(() => toast(t('copied')), () => toast(t('shareFailed')));
  exitSelect();
}
async function deleteMsgs(list) {
  if (!list.length) return;
  if (!await ask(list.length === 1 ? t('confirmDelete1') : t('confirmDeleteN', list.length), { ok: t('delete'), danger: true , guard: true })) return;
  exitSelect();
  for (const m of list) await core.deleteForMe(m.id);
}

// ------------------------------------------------------------------ forwarding and sharing
/** Messages that can be passed on: text, and photos / voice / files that are complete. */
function shareable(m) {
  if (m.kind === 'text') return true;
  if (!m.file || !['image', 'voice', 'file'].includes(m.kind)) return false;
  return !['receiving', 'failed', 'cancelled'].includes(m.state);
}
async function msgBlob(m) { return (m.file && m.file.inApp ? await S.blobs.get(m.id) : null) || core.outFiles.get(m.id) || (m.file && m.file.enc ? await sealedBlob(m).catch(() => null) : null) || null; }

// ------------------------------------------------------------------ sealed files (2.5.4, vault-file.js)
const SEALED_AUTO = 150 * 1024 * 1024;           // larger: opened only when asked (it is opened in memory)
const SEALED_MAX = 1024 * 1024 * 1024;
/** A message's sealed file, opened in memory; null when it is gone or not sealed. Throws when it was changed. */
async function sealedBlob(m) {
  const f = m && m.file; if (!f || !f.enc || !f.path || !native.files || !native.files.read) return null;
  const first = await native.files.read(f.path, 0, 82); if (!first) return null;
  const read = async (off, len) => { const r = await native.files.read(f.path, off, len); if (!r) throw new Error('gone'); return r.b; };
  return openSealed(f.enc.k, m.id, read, first.size, { mime: m.kind === 'image' ? (f.mime || 'image/jpeg') : sealedMime(f.name), maxBytes: SEALED_MAX });
}
const sealedMime = n => /\.(jpe?g)$/i.test(n) ? 'image/jpeg' : /\.png$/i.test(n) ? 'image/png' : /\.webp$/i.test(n) ? 'image/webp' : /\.gif$/i.test(n) ? 'image/gif'
  : /\.(mp4|m4v|mov)$/i.test(n) ? 'video/mp4' : /\.webm$/i.test(n) ? 'video/webm' : /\.(mp3)$/i.test(n) ? 'audio/mpeg' : /\.(m4a|aac)$/i.test(n) ? 'audio/mp4'
  : /\.(ogg|oga|opus)$/i.test(n) ? 'audio/ogg' : /\.wav$/i.test(n) ? 'audio/wav' : /\.pdf$/i.test(n) ? 'application/pdf' : /\.txt$/i.test(n) ? 'text/plain' : 'application/octet-stream';
/** A sealed file shown in the app: a photo, a video or a sound here; any other kind only as a plain copy, after the lock. */
async function sealedView(m) {
  const f = m.file;
  dialog('sealed', f.name, [h('div', { class: 'spinner big' }), h('p', { class: 'center', text: t('sealedOpening') })]);
  let b = null, err = '';
  try { b = await sealedBlob(m); } catch (e) { err = String(e && e.message || ''); }
  if (ui.dialog !== 'sealed') return;
  if (!b) { closeDialog(); toast(t(err === 'too big' ? 'sealedTooBig' : err ? 'sealedBroken' : 'fileGone'), 7000); return; }
  const url = URL.createObjectURL(b), kind = b.type.split('/')[0];
  const plain = h('button', { class: 'btn', id: 'sealedplain', type: 'button', onclick: async () => { closeDialog(); const p = await saveCopy(m); if (p && kind !== 'image' && kind !== 'video' && kind !== 'audio') openReceived({ path: p, name: f.name }); } }, icon('save'), t('saveCopy'));
  if (kind === 'image') { closeDialog(); viewer(m, url, null, { gal: true }); return; }
  const body = [h('p', { class: 'muted', dir: 'auto', text: chatTitle(m.chat) + ' · ' + day(m.ts) + ' ' + time(m.ts) + ' · ' + size(f.size || b.size) })];
  if (kind === 'video') body.push(h('video', { class: 'mplay', controls: '', playsinline: '', src: url }));
  else if (kind === 'audio') { const a = h('audio', { class: 'mplay', controls: '', src: url }); ear.hook(a, () => b); body.push(a); }
  else body.push(h('p', { class: 'hint' }, icon('lock'), t('sealedDocHint')));
  body.push(h('p', { class: 'hint' }, icon('shield'), t('sealedPlainHint')));
  dialog('sealed', f.name, body, [plain, h('button', { class: 'btn', type: 'button', onclick: () => { closeDialog(); galToChat(m); } }, icon('logo'), t('galInChat'))]);
}
/** A sealed file opened from the file manager: its message (and so its key) is looked for on this device. */
async function sealedFromOutside(mid) {
  const m = await S.messages.get(mid).catch(() => null);
  if (!m || !m.file || !m.file.enc) { toast(t('sealedUnknown'), 8000); return; }
  // 2.5.5: the person chooses: see it, or its place in the chat
  dialog('sealedask', m.file.name, [h('p', { class: 'muted', dir: 'auto', text: chatTitle(m.chat) + ' · ' + day(m.ts) + ' ' + time(m.ts) }), h('p', { class: 'hint' }, icon('lock'), t('sealedAsk'))],
    [h('button', { class: 'btn primary', id: 'sealedview', type: 'button', onclick: () => { closeDialog(); sealedView(m); } }, icon('eye'), t('sealedView')),
     h('button', { class: 'btn', id: 'sealedgo', type: 'button', onclick: () => { closeDialog(); galToChat(m); } }, icon('logo'), t('galInChat'))]);
}
/** Chats one can write to now: contacts added with the code, and groups that accept my messages. */
function chatTargets() {
  return [...core.contacts.values()].filter(c => !c.needsRepair && core.isDirect(c.id)).map(c => ({ id: c.id, name: c.nick || c.name }))
    .concat([...core.groups.values()].filter(g => !g.closed && !g.removed && core.canPost(g.id).ok).map(g => ({ id: g.id, name: g.name })));
}
function pickRows(chats, chosen, onChange) {
  return chats.map(c => h('label', { class: 'pick' }, h('input', { type: 'checkbox', value: c.id, onchange: e => {
    if (e.target.checked) chosen.add(c.id); else chosen.delete(c.id);
    onChange();
  } }), avatar(c.id, 'sm'), h('span', { dir: 'auto', text: c.name }), core.isOnline(c.id) || c.id.startsWith('g:') ? null : h('small', { class: 'muted', text: t('offline') })));
}
function msgLine(m) {
  const k = { image: 'image', voice: 'mic', file: 'file', text: 'comments' }[m.kind] || 'file';
  const what = m.kind === 'text' ? shown(m).split('\n')[0].slice(0, 120) : m.kind === 'image' ? t('photo') : m.kind === 'voice' ? t('voiceMsg') : m.file.name;
  return h('div', { class: 'sharefile' }, icon(k), h('span', { dir: 'auto', text: what }), m.file ? h('small', { text: size(m.file.size || 0) }) : null);
}
function forwardDialog(list) {
  list = list.filter(shareable);
  if (!list.length) { toast(t('nothingToShare')); return; }
  closeTopLayer();
  const chosen = new Set();
  const send = h('button', { class: 'btn primary', id: 'fwdsend', disabled: true, onclick: async () => {
    const to = [...chosen]; closeDialog(); exitSelect();
    let ok = 0, missing = 0;
    for (const m of list) { const r = await core.forward(m.id, to); if (r === 'ok') ok++; else if (r === 'nofile') missing++; }
    toast(missing ? (ok ? t('forwardSome') : t('forwardNoFile')) : t('forwardDone'));
    if (to.length === 1 && ok && to[0] !== ui.chat) openChat(to[0]);
  } }, icon('send'), t('shareSend', 0));
  const rows = pickRows(chatTargets(), chosen, () => { send.disabled = !chosen.size; send.lastChild.textContent = t('shareSend', chosen.size); });
  const what = h('div', { class: 'sharewhat' }, list.slice(0, 4).map(msgLine), list.length > 4 ? h('small', { class: 'muted', text: '+' + (list.length - 4) }) : null);
  dialog('forward', t('forwardTitle'), [what, h('div', { class: 'section', id: 'fwdlist' }, rows.length ? rows : h('p', { class: 'muted', text: t('shareNone') }))],
    [h('button', { class: 'btn', onclick: closeDialog }, t('cancel')), send]);
}
function shareSheet(list) {
  list = list.filter(shareable);
  if (!list.length) { toast(t('nothingToShare')); return; }
  const phone = native.platform === 'phone', one = list.length === 1 ? list[0] : null;
  sheet(t('shareMsg'), [
    ['forward', t('shareInApp'), t('shareInAppSub'), () => forwardDialog(list), 'shin'],
    phone && native.share && native.share.outSend ? ['share', t('shareOutApp'), t('shareOutAppSub'), () => shareOut(list), 'shout'] : null,
    !phone && one && one.kind === 'image' && native.share && native.share.image ? ['copy', t('copyImage'), t('copyImageSub'), () => copyImage(one), 'shcopyimg'] : null,
    !phone && list.every(m => m.kind === 'text') ? ['copy', t('copy'), '', () => copyMsgs(list), 'shcopy'] : null,
    one && one.file ? (one.file.path ? ['folder', t('showFolder'), '', () => native.files.show(one.file.path), 'shfolder'] : ['save', t('saveCopy'), t('saveCopySub'), () => saveCopy(one), 'shsave']) : null,
  ]);
}
/** To another app on the phone: text as text; files written to the app's cache in pieces, or received ones as they are. */
async function shareOut(list) {
  exitSelect();
  const texts = list.filter(m => m.kind === 'text').map(m => m.text).join('\n\n');
  const media = list.filter(m => m.kind !== 'text');
  try {
    if (!media.length) { await native.share.text(texts); return; }
    await native.share.outBegin();
    const handles = [], received = [], kinds = new Set();
    for (const m of media) {
      kinds.add(m.kind === 'image' ? 'image/*' : m.kind === 'voice' ? 'audio/*' : '*/*');
      if (m.from !== core.myId && m.file.path) { received.push(m.file.path); continue; }
      const blob = await msgBlob(m); if (!blob) continue;
      const hd = await native.share.outOpen(m.file.name);
      for (let o = 0; o < blob.size; o += 512 * 1024) await native.share.outWrite(hd, new Uint8Array(await blob.slice(o, o + 512 * 1024).arrayBuffer()));
      handles.push(hd);
    }
    if (!handles.length && !received.length) { toast(t('forwardNoFile')); return; }
    await native.share.outSend(handles, received, kinds.size === 1 ? [...kinds][0] : '*/*', texts);
  } catch (e) { toast(t('shareFailed')); }
}
async function copyImage(m) {
  const blob = await msgBlob(m); if (!blob) { toast(t('forwardNoFile')); return; }
  try { toast((await native.share.image(new Uint8Array(await blob.arrayBuffer()))) === 'copied' ? t('imageCopied') : t('shareFailed')); }
  catch (e) { toast(t('shareFailed')); }
}
/** A copy in Downloads › GT-SHARIK (where received files go), through the same safe writer. */
/** A plain copy in the Downloads folder (→ where it went, or null). */
async function saveCopy(m) {
  // 2.5.4: with the app's data encrypted, a copy in the clear outside the app is given only after the lock (or the fingerprint)
  if (vault.enabled && !(await askMe())) return;
  const blob = await msgBlob(m); if (!blob) { toast(t('forwardNoFile')); return; }
  let hd = null;
  try {
    hd = await native.files.open(m.file.name, blob.size);
    for (let o = 0; o < blob.size; o += 512 * 1024) await native.files.write(hd, new Uint8Array(await blob.slice(o, o + 512 * 1024).arrayBuffer()));
    const p = await native.files.commit(hd); hd = null;
    toast(t('savedCopy'));
    return p;
  } catch (e) {
    if (hd !== null) native.files.abort(hd).catch(() => {});
    toast(/space/.test(e && e.message) ? t('noSpace') : t('shareFailed'));
  }
}

// ------------------------------------------------------------------ the photo viewer
// Full screen, the whole photo in sight; ✕ closes, ⋮ offers reply, forward, share, save and delete. Double tap / double
// click, pinch or the wheel zoom around the pointer; when zoomed, the photo is dragged (finger or mouse) to look around.
// ------------------------------------------------------------------ albums (2.4.4)
/** The album a message is part of, as far as this chat shows it: in its order (just itself when it is no album). */
function albumOf(m) {
  if (!m || !m.alb || !ui.msgMap) return m ? [m] : [];
  const g = [...ui.msgMap.values()].filter(x => x.alb && x.alb.id === m.alb.id && x.from === m.from && x.chat === m.chat);
  return g.length ? g.sort((a, c) => a.alb.i - c.alb.i || a.ts - c.ts) : [m];
}
function redrawAlbum(m) {
  const g = albumOf(m), lead = g[0]; if (!lead) return;
  for (const x of g) { const el = document.getElementById('m-' + x.id); if (el) el.replaceWith(...msgNodes(x, x === lead ? x : lead).filter(n => !n.classList.contains('daysep'))); }
}
/** Up to four tiles, the fourth telling how many more; a tap opens that one, to go through all of them. */
function albumGrid(g) {
  const n = g.length, grid = h('div', { class: 'album a' + Math.min(n, 4) });
  g.slice(0, 4).forEach((x, k) => {
    const tile = h('button', { class: 'atile', type: 'button', 'data-mid': x.id, 'aria-label': x.file ? x.file.name : t('photo'), onclick: () => openAlbumItem(g, k) });
    if (x.kind === 'image') { const img = h('img', { alt: '', draggable: 'false' }); blobUrl(x.id).then(u => { if (u) img.src = u; }); tile.append(img); }
    else { tile.classList.add('vid'); tile.append(icon('play'), h('span', { class: 'an', dir: 'auto', text: x.file ? x.file.name : '' })); }
    if (x.state === 'sending' || x.state === 'receiving') tile.append(h('div', { class: 'prog' }, h('i')));
    if (x.state === 'failed' || x.state === 'cancelled') tile.append(h('span', { class: 'afail' }, icon('error')));
    if (k === 3 && n > 4) tile.append(h('span', { class: 'amore', dir: 'ltr', text: '+' + (n - 4) }));
    grid.append(tile);
  });
  return grid;
}
/** A photo of the file gallery, with the others to swipe through (2.4.8). */
async function galPhotoAt(g, k, more = {}) {
  const x = g[k]; if (!x) return;
  const u = await blobUrl(x.id).catch(() => null);
  if (u) viewer(x, u, g, { gal: true, ...more }); else { if (more.prev) more.prev.remove(); toast(t('fileGone')); }
}
async function openAlbumItem(g, k, more = {}) {
  const x = g[k]; if (!x) return;
  if (x.kind === 'image') { const u = await blobUrl(x.id); if (u) viewer(x, u, g, more); else { if (more.prev) more.prev.remove(); toast(t('fileGone')); } return; }
  viewer(x, null, g, more);
}
/** The menu of an album: reply to all of it, forward or share all of it, delete all of it. */
function albumMenu(e, m, g) {
  const items = [];
  if (canReply(m)) items.push(['reply', t('replyAlbum'), () => startReply(m, true)]);
  if (g.every(shareable)) items.push(['forward', t('forward'), () => forwardDialog(g)], ['share', t('shareMsg'), () => shareSheet(g)]);
  items.push(['image', t('albumOpen'), () => openAlbumItem(g, 0)]);
  if (!ui.sel) items.push(['selectAll', t('select'), () => { enterSelect(m); g.forEach(x => ui.sel.add(x.id)); markSel(); renderHead(); }]);
  items.push(['trash', t('delete'), async () => { if (await ask(t('confirmDeleteN', g.length), { ok: t('delete'), danger: true, guard: true })) { exitSelect(); for (const x of g) await core.deleteForMe(x.id); } }, 'danger']);
  if (ui.sel) for (const it of items) if (it[3] !== 'danger') { const fn = it[2]; it[2] = () => { exitSelect(); fn(); }; }
  popMenu(e ? e.clientX : 0, e ? e.clientY : 0, items, null);
  if (!e) { besideMsg($('#menu'), m); untilLifted($('#menu')); }
}

// opts.gal (2.4.8): opened from the file gallery — album is then the gallery's photos (a swipe goes through them all)
// and there is a way to the chat the photo came from
function viewer(m, src, album = null, opts = {}) {
  closeMenu();
  const at = album ? album.findIndex(x => x.id === m.id) : -1;
  // 2.4.9: the next one comes in where this one was before this one leaves (no flash of the chat between them)
  const go = d => { const k = at + d; if (!album || k < 0 || k >= album.length) return; (opts.gal ? galPhotoAt : openAlbumItem)(album, k, { prev: lay, slid: true }); };
  let z = 1, lay = null, lastTap = 0, pinch = null, drag = null, sliding = false;
  const img = h('img', { src: src || BLANK, alt: m.file ? m.file.name : '', draggable: 'false' });
  // a video of an album: its own player, in the middle
  const stage = h('div', { class: 'vstage' + (src ? '' : ' vmedia') }, src ? img : (mediaKind(m) ? mediaBox(m, m.from === core.myId) : fileCard(m, m.from === core.myId)));
  // 2.4.9: as slides — the photo goes with the finger and the one beside it comes in from its side, then glides home
  const rtl = document.documentElement.dir === 'rtl';
  const side = d => ((d > 0) !== rtl ? 1 : -1);                    // where the next (d = 1) or the one before (d = -1) waits
  const peeks = {};
  if (src && album) for (const d of [-1, 1]) {
    const x = album[at + d]; if (!x) continue;
    const el = h('div', { class: 'vpeek', 'aria-hidden': 'true' });
    if (x.kind === 'image') { const pi = h('img', { alt: '', draggable: 'false' }); el.append(pi); blobUrl(x.id).then(u => { if (u) pi.src = u; }).catch(() => {}); }
    else el.append(h('span', { class: 'vpeekplay' }, icon('play')));
    el.style.transform = 'translateX(' + side(d) * 100 + '%)';
    peeks[d] = el; stage.append(el);
  }
  const place = (dx, ease) => {
    const W = stage.clientWidth || window.innerWidth;
    for (const el of [img, peeks[-1], peeks[1]]) if (el) el.style.transition = ease ? 'transform .22s ease-out' : 'none';
    img.style.transform = dx ? 'translateX(' + dx + 'px)' : '';
    for (const d of [-1, 1]) if (peeks[d]) peeks[d].style.transform = 'translateX(' + (side(d) * W + dx) + 'px)';
  };
  const slide = d => {
    if (sliding || !album || !album[at + d]) return;
    if (!src || !peeks[d] || z > 1) { go(d); return; }
    sliding = true; place(-side(d) * (stage.clientWidth || window.innerWidth), true);
    setTimeout(() => go(d), 230);
  };
  const close = () => { if (lay) lay.remove(); };
  const more = h('button', { class: 'iconbtn', id: 'vmore', title: t('more'), 'aria-label': t('more'), onclick: e => {
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    popMenu(r.left, r.bottom + 4, [
      opts.gal ? ['logo', t('galInChat'), () => { close(); galToChat(m); }] : null,
      canReply(m) ? ['reply', t(album ? 'replyThis' : 'reply'), () => { close(); startReply(m); }] : null,
      ['forward', t('forward'), () => { close(); forwardDialog([m]); }],
      native.platform === 'phone' && native.share && native.share.outSend ? ['share', t('shareOutApp'), () => shareOut([m])] : null,
      native.platform !== 'phone' && native.share && native.share.image ? ['copy', t('copyImage'), () => copyImage(m)] : null,
      m.file && m.file.path ? ['folder', t('showFolder'), () => native.files.show(m.file.path)] : ['save', t('saveCopy'), () => saveCopy(m)],
      ['trash', t('delete'), async () => { if (await ask(t('confirmDelete1'), { ok: t('delete'), danger: true , guard: true })) { close(); core.deleteForMe(m.id); } }, 'danger'],
    ].filter(Boolean));
  } }, icon('dots'));
  lay = layer(h('div', { class: 'viewer' + (opts.slid ? ' slid' : '') + (opts.prev && opts.prev.classList.contains('bare') ? ' bare' : ''), role: 'dialog', 'aria-modal': 'true', 'data-mid': m.id },
    h('header', {},
      h('button', { class: 'iconbtn', id: 'vclose', title: t('close'), 'aria-label': t('close'), onclick: close }, icon('close')),
      h('div', { class: 'vwho' }, h('b', { dir: 'auto', text: opts.gal ? chatTitle(m.chat) + ' · ' + whoName(m.from) : whoName(m.from) }), h('small', { text: day(m.ts) + ' · ' + time(m.ts) + (album ? ' · ' + (at + 1) + '/' + album.length : '') })),
      opts.gal ? h('button', { class: 'iconbtn', id: 'vinchat', title: t('galInChat'), 'aria-label': t('galInChat'), onclick: () => { close(); galToChat(m); } }, icon('logo')) : null,
      album && canReply(m) && !opts.gal ? h('button', { class: 'iconbtn', id: 'vreply', title: t('replyThis'), 'aria-label': t('replyThis'), onclick: () => { close(); startReply(m); } }, icon('reply')) : null,
      more),
    stage,
    album && at > 0 ? h('button', { class: 'vnav vprev', id: 'vprev', type: 'button', 'aria-label': t('prevItem'), onclick: e => { e.stopPropagation(); slide(-1); } }, icon('chevron')) : null,
    album && at < album.length - 1 ? h('button', { class: 'vnav vnext', id: 'vnext', type: 'button', 'aria-label': t('nextItem'), onclick: e => { e.stopPropagation(); slide(1); } }, icon('chevron')) : null), close);
  if (opts.prev) opts.prev.remove();
  if (album) lay.addEventListener('keydown', e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d && z === 1) { e.preventDefault(); slide(rtl ? -d : d); } });
  if (!src) return;                                               // a video: nothing to zoom
  const zoom = (nz, cx, cy) => {
    const r = stage.getBoundingClientRect();
    cx = cx === undefined ? r.width / 2 : cx - r.left; cy = cy === undefined ? r.height / 2 : cy - r.top;
    const fx = (stage.scrollLeft + cx - img.offsetLeft) / (img.offsetWidth || 1), fy = (stage.scrollTop + cy - img.offsetTop) / (img.offsetHeight || 1);
    z = Math.max(1, Math.min(5, nz));
    if (z > 1 && album) place(0, false);                          // 2.5.0: zoomed, nothing of a slide is left
    stage.classList.toggle('zoomed', z > 1);
    if (z === 1) { img.style.width = img.style.height = ''; return; }
    const f = Math.min(r.width / (img.naturalWidth || 1), r.height / (img.naturalHeight || 1), 1);
    img.style.width = Math.round(img.naturalWidth * f * z) + 'px'; img.style.height = Math.round(img.naturalHeight * f * z) + 'px';
    stage.scrollLeft = fx * img.offsetWidth + img.offsetLeft - cx; stage.scrollTop = fy * img.offsetHeight + img.offsetTop - cy;
  };
  // 2.5.0: a finger's taps are taken in touchend alone (one shows or hides the bar, two at the same spot zoom); the
  // mouse keeps its click (outside the photo: close) and its double click (zoom)
  let ptr = 'mouse', tapAt = null, tapTimer = 0, quietUntil = 0;
  stage.addEventListener('pointerdown', e => { ptr = e.pointerType || 'mouse'; }, true);
  stage.addEventListener('click', e => { if (ptr === 'mouse' && e.target === stage && z === 1) close(); });
  img.addEventListener('dblclick', e => { if (ptr !== 'mouse') return; zoom(z > 1 ? 1 : 2.5, e.clientX, e.clientY); });
  stage.addEventListener('wheel', e => { e.preventDefault(); if (!e.deltaY) return; zoom(z * (e.deltaY < 0 ? 1.25 : 0.8), e.clientX, e.clientY); }, { passive: false });
  const dist = t2 => Math.hypot(t2[0].clientX - t2[1].clientX, t2[0].clientY - t2[1].clientY);
  stage.addEventListener('touchstart', e => {
    if (e.touches.length === 2) { if (album && z === 1) place(0, false); drag = null; tapAt = null; pinch = { d: dist(e.touches), z }; }
    else if (e.touches.length === 1) drag = { x: e.touches[0].clientX, y: e.touches[0].clientY, x0: e.touches[0].clientX, y0: e.touches[0].clientY, moved: false };
  }, { passive: true });
  stage.addEventListener('touchmove', e => {
    if (pinch && e.touches.length === 2) {
      e.preventDefault();
      zoom(pinch.z * dist(e.touches) / pinch.d, (e.touches[0].clientX + e.touches[1].clientX) / 2, (e.touches[0].clientY + e.touches[1].clientY) / 2);
    } else if (drag && e.touches.length === 1) {
      const x = e.touches[0].clientX, y = e.touches[0].clientY;
      if (Math.abs(x - drag.x) + Math.abs(y - drag.y) > 8) drag.moved = true;
      if (album && z === 1 && !sliding && drag.moved) {
        const dx = x - drag.x0, dy = y - drag.y0;
        if (drag.h === undefined) drag.h = Math.abs(dx) > Math.abs(dy) * 1.2;
        if (drag.h) { e.preventDefault(); const d = side(1) * dx < 0 ? 1 : -1; place(album[at + d] ? dx : dx / 3, false); }
      }
      if (z > 1) { e.preventDefault(); stage.scrollLeft -= x - drag.x; stage.scrollTop -= y - drag.y; drag.x = x; drag.y = y; }
    }
  }, { passive: false });
  stage.addEventListener('touchend', e => {
    if (e.touches.length) return;
    if (pinch) { pinch = null; drag = null; quietUntil = Date.now() + 350; if (album && z === 1) place(0, true); return; }
    // an album, not zoomed: a swipe goes to the next one or back (the way of the reading direction)
    if (album && drag && drag.moved && z === 1 && e.changedTouches.length === 1) {
      const dx = e.changedTouches[0].clientX - drag.x0, dy = e.changedTouches[0].clientY - drag.y0;
      const W = stage.clientWidth || window.innerWidth, d = side(1) * dx < 0 ? 1 : -1;
      if (drag.h && Math.abs(dx) > Math.min(80, W / 4) && album[at + d]) { slide(d); drag = null; return; }
      if (drag.h) { place(0, true); drag = null; return; }
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) { slide(d); drag = null; return; }
    }
    if (drag && !drag.moved && e.changedTouches.length === 1 && !sliding) {
      e.preventDefault();                                          // no click after it
      const p = e.changedTouches[0], now = Date.now();
      const twice = tapAt && now - tapAt.t < 300 && Math.hypot(p.clientX - tapAt.x, p.clientY - tapAt.y) < 40 && now > quietUntil;
      clearTimeout(tapTimer);
      if (twice) { tapAt = null; lastTap = now; zoom(z > 1 ? 1 : 2.5, p.clientX, p.clientY); }
      else { tapAt = { x: p.clientX, y: p.clientY, t: now }; tapTimer = setTimeout(() => { tapAt = null; if (lay.isConnected) lay.classList.toggle('bare'); }, 300); }
    } else if (drag && drag.moved) { tapAt = null; if (album && z === 1 && drag.h) place(0, true); }
    drag = null;
  });
  // a touch taken away by the system (a call, a gesture): everything back in its place
  stage.addEventListener('touchcancel', () => { drag = null; pinch = null; tapAt = null; clearTimeout(tapTimer); if (album && z === 1 && !sliding) place(0, true); });
  // the mouse drags the zoomed photo
  img.addEventListener('mousedown', e => { if (z === 1 || e.button !== 0) return; e.preventDefault(); drag = { mx: e.clientX, my: e.clientY }; stage.classList.add('grab'); });
  window.addEventListener('mousemove', function mv(e) {
    if (!lay.isConnected) { window.removeEventListener('mousemove', mv); return; }
    if (!drag || drag.mx === undefined) return;
    stage.scrollLeft -= e.clientX - drag.mx; stage.scrollTop -= e.clientY - drag.my; drag.mx = e.clientX; drag.my = e.clientY;
  });
  window.addEventListener('mouseup', function up() { if (!lay.isConnected) { window.removeEventListener('mouseup', up); return; } if (drag && drag.mx !== undefined) { drag = null; stage.classList.remove('grab'); } });
}

// ------------------------------------------------------------------ dialogs
/** Another device's key: a field as wide as the window that grows to show the whole key, with its buttons under it. */
function keyField(id, go) {
  const box = h('textarea', { id, class: 'keyin', dir: 'ltr', rows: 1, placeholder: t('irPeer'), maxlength: 200, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
  const fit = () => { box.style.height = 'auto'; if (box.value) box.style.height = box.scrollHeight + 2 + 'px'; };
  box.addEventListener('input', fit);
  box.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go.click(); } });
  // paste: the key from the clipboard, read only on this press (the native side hands back the key alone)
  const clip = native.clipKey || (native.share && native.share.clipKey);
  const paste = clip ? h('button', { class: 'btn', id: id + 'paste', type: 'button', title: t('irPaste'), onclick: async () => {
    const k = await clip().catch(() => '');
    if (k) { box.value = k.match(/.{1,8}/g).join(' '); fit(); } else toast(t('irPasteNone'));
  } }, icon('paste'), t('irPaste')) : null;
  return [box, h('div', { class: 'vpnrow keyacts' }, paste, go)];
}
const keyOf = id => { const m = $('#' + id).value.toLowerCase().replace(/\s+/g, '').match(/[0-9a-f]{64}/); return m && m[0] !== core.iroh ? m[0] : null; };

function dialog(name, title, content, footer, back) {
  const pass = ui.setPass; closeDialog(); ui.setPass = pass;       // a step further inside the settings, not a new entry
  ui.dialog = name; ui.dlgBack = back || null;
  const d = h('div', { class: 'overlay', id: 'overlay', onclick: e => { if (e.target === e.currentTarget && name !== 'pair') closeDialog(); } },
    h('div', { class: 'dialog' + (name === 'settings' ? ' tall' : ''), role: 'dialog', 'aria-modal': 'true' },
      h('header', {}, back ? h('button', { class: 'iconbtn', id: 'dlgback', title: t('back'), 'aria-label': t('back'), onclick: back }, icon('back')) : null, h('b', { text: title }), h('button', { class: 'iconbtn', title: t('close'), onclick: () => { if (name === 'pair') core.cancelPairing(); closeDialog(); } }, icon('close'))),
      h('div', { class: 'content', id: 'dlg' }, content),
      footer ? h('footer', {}, footer) : null));
  $('#modals').append(d);
  return d;
}
function closeDialog() { clear($('#modals')); ui.dialog = null; ui.dlgBack = null; ui.setPass = false; ui.setSec = null; sounds.stop('preview-call'); sounds.stop('preview-msg'); }

function addDialog() {
  // 2.5.4: the same few steps on both devices, close together; the explanations folded
  dialog('add', t('addTitle'), [
    step(1, t('addStep1'), more(t('addHint'))),
    step(2, t('addStep2'), h('div', { id: 'devs', class: 'devlist' }), h('div', { class: 'scan' }, h('i', { class: 'spinner' }), t('searching'))),
    step(3, t('addStep3'), more(t('pairWhy'))),
    btPairBox(), core.info.edition === 'global' ? h('button', { class: 'btn ghost wide', id: 'addbyaddr', onclick: () => settingsDialog('remote') }, icon('globe'), t('addByAddr')) : null]);
  if (native.bt) core.btLookNow();
  renderAddList();
}
// no shared Wi-Fi: pair the two phones over Bluetooth without going to Android's settings — one makes itself
// findable, the other finds it; then Sharik on the paired phone shows in the list above, and is added with the code
function btPairBox() {
  if (!native.bt || !native.bt.find) return null;
  const say = h('p', { class: 'hint', id: 'btsay' });
  const busy = (b, on) => { b.disabled = on; };
  const find = h('button', { class: 'btn primary', id: 'btfind', type: 'button', onclick: async () => {
    busy(find, true); say.textContent = t('btFinding');
    let r = null; try { r = await native.bt.find(); } catch (e) {}
    busy(find, false);
    if (r && r.mac) { say.textContent = t('btPaired', r.name || r.mac); core.btLookNow(); setTimeout(() => core.btLookNow(), 4000); }
    else say.textContent = t(r && r.error === 'cancelled' ? 'btCancelled' : r && r.error === 'denied' ? 'btDenied' : r && r.error === 'off' ? 'btOff' : 'btFailed');
  } }, icon('search'), t('btFind'));
  const vis = h('button', { class: 'btn ghost', id: 'btvisible', type: 'button', onclick: async () => {
    let ok = false; try { ok = await native.bt.visible(); } catch (e) {}
    say.textContent = t(ok ? 'btVisibleOn' : 'btDenied');
  } }, icon('smartphone'), t('btVisible'));
  return h('div', { class: 'btpair' }, h('b', {}, icon('link'), ' ', t('btPairTitle')), h('div', { class: 'btrow' }, vis, find), say, more(t('btPairHint')));
}

function renderAddList() {
  const el = $('#devs'); if (!el) return;
  clear(el);
  // own linked devices and a contact's other devices are not offered
  const list = [...core.nearby.values()].filter(p => !core.link.isMine(p.id) && !(core.personOf(p.id) && core.personOf(p.id) !== p.id)).sort((a, b) => a.name.localeCompare(b.name));
  if (!list.length) { el.append(h('p', { class: 'hint', text: t('noneNearby') })); return; }
  for (const p of list) {
    const c = core.contacts.get(p.id);
    const known = c && !c.needsRepair && c.via !== 'group';      // met through a group: still to be added with the code
    el.append(h('div', { class: 'dev' },
      h('div', { class: 'di' }, icon(p.type === 'phone' ? 'smartphone' : 'computer')),
      h('div', { class: 'mid' }, h('b', { text: p.name || '?' }), h('span', { text: (p.type === 'phone' ? t('phone') : t('computer')) + ' · ' + (String(p.host).startsWith('bt:') ? 'Bluetooth' : p.host) + (c && c.via === 'group' ? ' · ' + t('viaGroup') : '') })),
      known ? h('span', { class: 'muted', text: t('added') }) : h('button', { class: 'btn primary', onclick: async ev => {
        ev.currentTarget.disabled = true;
        pairDialog({ role: 'out', peer: p, step: 'wait' });
        try { const r = await core.connect(p.id, p.host, p.port, true); if (r === 'connected') { closeDialog(); toast(t('pairDone', p.name)); openChat(p.id); } }
        catch (e) { closeDialog(); toast(e.message === 'busy' ? t('pairBusy') : t('pairFailed')); }
      } }, icon('personAdd'), t('add'))));
  }
}

function pairDialog(p) {
  if (!p) return;
  if (p.step === 'end') {
    if (ui.dialog === 'pair') closeDialog();
    toast(p.error === 'busy' ? t('pairBusy') : p.error === 'failed' ? t('pairFailed') : t('pairCancelled'));
    return;
  }
  if (p.step === 'done' && p.link) {           // linking a device of mine: the rest follows in onLink
    closeDialog();
    if (p.central) toast(t('linkAdded', p.peer.name || '?')); else linkJoining(0, 0);
    return;
  }
  if (p.step === 'done') {
    closeDialog(); toast(t('pairDone', core.displayName(p.peer.id)));
    render(); openChat(p.peer.id); return;
  }
  const name = p.peer.name || '?';
  let body, foot = null;
  if (p.step === 'wait') body = [h('div', { class: 'spinner big' }), h('p', { class: 'center', text: t('pairWait') })];
  else if (p.step === 'compare' && p.qr && p.role === 'in') {        // the QR code (2.1.1): a yes to the name, no digits
    // the central device was scanned: link this new device? / this new device was scanned: join that account? (2.1.1)
    body = [h('div', { class: 'center qrask' }, icon(p.peer.type === 'phone' ? 'smartphone' : 'computer')), h('p', { class: 'center' }, h('b', { id: 'qrask', text: p.offer ? t('qrJoinAsk', name) : t('qrAsk', name) })), h('p', { class: 'hint' }, icon('shield'), p.offer ? t('qrJoinWhy') : t('qrAskWhy'))];
    foot = [h('button', { class: 'btn danger', id: 'pairno', onclick: () => core.confirmPairing(false) }, icon('close'), t('qrRefuse')),
      h('button', { class: 'btn gold', id: 'pairok', onclick: () => core.confirmPairing(true) }, icon('link'), p.offer ? t('qrJoinIt') : t('qrLinkIt'))];
  } else if (p.step === 'wait-other' && p.qr) body = [h('div', { class: 'spinner big' }), h('p', { class: 'center', id: 'qrwait', text: t('qrWaitOk') })];
  else if (p.step === 'compare') {
    body = [h('p', { class: 'center' }, h('b', { text: p.role === 'in' ? t('pairIncoming', name) : name })),
      h('div', { class: 'code', id: 'paircode', text: p.code.slice(0, 3) + ' ' + p.code.slice(3) }),
      h('p', { class: 'center', text: t('pairCompare', name) }),
      h('p', { class: 'hint' }, icon('shield'), t('pairWhy'))];
    foot = [h('button', { class: 'btn danger', onclick: () => core.confirmPairing(false) }, icon('close'), t('notMatch')),
      h('button', { class: 'btn gold', id: 'pairok', onclick: () => core.confirmPairing(true) }, icon('check'), t('match'))];
  } else if (p.step === 'wait-other') body = [h('div', { class: 'code', text: p.code.slice(0, 3) + ' ' + p.code.slice(3) }), h('div', { class: 'spinner big' }), h('p', { class: 'center', text: t('pairWaitOther') })];
  dialog('pair', p.link ? t('linkPairTitle') : t('pairTitle'), body, foot);
}

// ------------------------------------------------------------------ linked devices (see link.js)
function onLink(e) {
  if (e.step === 'joining') return linkJoining(e.got, e.total);
  if (e.step === 'joined') { closeDialog(); applyDir(); render(); renderMe(); toast(t('linkJoined'), 6000); return; }
  if (e.step === 'failed') { if (ui.dialog === 'linkjoin') closeDialog(); toast(t('linkFailed'), 6000); return; }
  if (e.removed && ui.setSec !== 'devices') toast(t('linkRemovedOk'));
  if (e.central === core.devId) toast(t('linkCentralOk'), 6000);
  if (ui.setSec === 'devices') settingsDialog('devices');
}
function linkJoining(got, total) {
  const txt = total ? t('linkJoiningN', got, total) : t('linkJoining');
  const el = document.querySelector('#linkprog');
  if (el && ui.dialog === 'linkjoin') { el.textContent = txt; return; }
  dialog('linkjoin', t('linkPairTitle'), [h('div', { class: 'spinner big' }), h('p', { class: 'center', id: 'linkprog', text: txt })]);
}
const HIST = ['all', 'year', 'month', 'week', 'none'];
const histDefault = () => { const v = localStorage.getItem('sharik.linkHistory'); return HIST.includes(v) ? v : 'month'; };
function histPicker(get, set, id) {
  return h('div', { class: 'seg wrap', id }, HIST.map(k => h('button', { class: 'btn' + (get() === k ? ' on' : ''), 'data-hist': k, type: 'button', onclick: e => { set(k); e.currentTarget.parentNode.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget)); } }, t('hist')[k])));
}
/** The central device (or a device about to become one): what the new device gets, and the password the first time. */
function linkOpenDialog() {
  let hist = histDefault();
  const first = !core.link.linked;
  const pw = h('input', { type: 'password', id: 'linkpw', maxlength: 200, autocomplete: 'new-password' });
  const pw2 = h('input', { type: 'password', id: 'linkpw2', maxlength: 200, autocomplete: 'new-password' });
  dialog('linkopen', t('linkNew'), [
    h('p', { class: 'hint', text: t('linkNewText') }),
    h('div', { class: 'field' }, h('span', { text: t('linkHistory') }), histPicker(() => hist, v => { hist = v; }, 'linkhist')),
    first ? h('div', { class: 'section' }, h('b', { text: t('linkPwTitle') }), h('p', { class: 'hint', text: t('linkPwText') }),
      h('label', { class: 'field' }, h('span', { text: t('linkPw') }), pw), h('label', { class: 'field' }, h('span', { text: t('linkPw2') }), pw2)) : null,
  ], [h('button', { class: 'btn primary', id: 'linkgo', onclick: async e => {
    if (first) {
      if ([...pw.value].length < 8) { toast(t('linkPwShort')); pw.focus(); return; }
      if (pw.value !== pw2.value) { toast(t('linkPwDiff')); pw2.focus(); return; }
    }
    e.currentTarget.disabled = true;
    try { await core.link.openLinking({ history: hist, password: first ? pw.value : undefined }); }
    catch (err) { toast(err.message === 'full' ? t('linkFull') : t('linkFailed')); }
    pw.value = pw2.value = '';
    settingsDialog('devices');
  } }, icon('link'), t('linkStart'))], () => settingsDialog('devices'));
}
/** A new device: linked to the person on another of their devices, found nearby or by its key. */
function linkJoinDialog() {
  const list = h('div', { class: 'devs', id: 'linkdevs' });
  const go = async (fn, label) => {
    pairDialog({ role: 'out', peer: { name: label }, step: 'wait', link: true });
    try { const r = await fn(); if (r === 'refused') { closeDialog(); toast(t('linkNotOpen'), 7000); } }
    catch (e) { closeDialog(); toast({ busy: t('pairBusy'), 'bad code': t('qrBad'), 'not near': t('qrNotNear'), 'internet off': t('qrNeedNet') }[e.message] || t('linkFailed'), 9000); }
  };
  const near = [...core.nearby.values()].sort((a, b) => a.name.localeCompare(b.name));
  for (const p of near) list.append(h('div', { class: 'dev' },
    h('div', { class: 'di' }, icon(p.type === 'phone' ? 'smartphone' : 'computer')),
    h('div', { class: 'mid' }, h('b', { text: p.name || '?' }), h('span', { text: String(p.host).startsWith('bt:') ? 'Bluetooth' : p.host })),
    h('button', { class: 'btn primary', 'data-link': p.id, onclick: () => go(() => core.link.join({ id: p.id, host: p.host, port: p.port }), p.name) }, icon('link'), t('linkThis'))));
  if (!near.length) list.append(h('p', { class: 'hint', text: t('noneNearby') }));
  let byKey = null;
  if (core.iroh) {
    byKey = h('div', { class: 'section' }, h('b', { text: t('linkByKey') }), keyField('linkkey', h('button', { class: 'btn primary', id: 'linkkeygo', onclick: () => {
      const k = keyOf('linkkey');
      if (!k) { toast(t('vpnBad')); return; }
      go(() => core.link.join({ key: k }), k.slice(0, 8) + '…');
    } }, icon('link'), t('linkThis'))));
  } else if (core.info.edition === 'global') byKey = h('p', { class: 'hint', text: t('linkKeyHint') });
  // the QR code first, the simplest way (2.1.1): scanning, only when this device has a camera; showing this device's own
  // code for a phone to scan, always (a computer without a camera); then the list and the key, with the six digits
  const scan = ui.hasCam ? h('div', { class: 'section' }, h('button', { class: 'btn wide primary', id: 'linkscan', onclick: () => qrScanDialog('L', text => go(() => core.link.joinQr(text), '…'), linkJoinDialog) }, icon('qr'), t('linkScan')), h('p', { class: 'hint', text: t('linkScanHint') })) : null;
  const show = h('div', { class: 'section' }, h('button', { class: 'btn wide' + (ui.hasCam ? '' : ' primary'), id: 'linkshow', onclick: () => offerDialog() }, icon('qr'), t('linkShowMine')), h('p', { class: 'hint', text: t('linkShowMineHint') }));
  dialog('linkjoin2', t('linkJoin'), [scan, show, h('p', { class: 'hint', text: t('linkOther') }), h('b', { text: t('linkNearby') }), list, byKey], null, () => settingsDialog('devices'));
}

/** Whether this device has a camera (asked of the system without opening it); kept up to date when one is plugged in. */
async function refreshCams() {
  try { ui.hasCam = (await navigator.mediaDevices.enumerateDevices()).some(d => d.kind === 'videoinput'); } catch (e) { ui.hasCam = false; }
  return ui.hasCam;
}

/** A new device shows its own code (2.1.1): the central device scans it. Closed with the dialog. */
async function offerDialog() {
  let text;
  try { text = core.link.openOffer(); } catch (e) { toast(t('linkJoinNotFresh'), 7000); return; }
  const box = h('div', { class: 'qrbox', id: 'joinqr' });
  const left = h('b', { id: 'joinleft' });
  dialog('linkoffer', t('linkShowMine'), [box, h('p', { class: 'center', text: t('linkShowMineHow') }), h('p', { class: 'center' }, left), h('p', { class: 'hint' }, icon('shield'), t('linkQrPrivate'))], null, () => { core.link.closeOffer(); linkJoinDialog(); });
  box.append(await qrSvg(text));
  const tick = () => { if (!document.body.contains(left)) return; const o = core.link.offerOpen() ? core.link.offer.until : 0; if (!o) { if (ui.dialog === 'linkoffer') { closeDialog(); linkJoinDialog(); } return; } left.textContent = duration(o - Date.now()); setTimeout(tick, 1000); };
  tick();
}

/** The key to give the new device when there is no camera and it is far: copied, or sent with another app (phones). */
function keyShareButtons() {
  if (!core.iroh) return null;
  const txt = t('linkKeyShareText', core.iroh);
  const phone = native.platform === 'phone' && native.share && native.share.text;
  return h('div', { class: 'keyshare' },
    h('button', { class: 'btn', id: 'linkkeycopy', type: 'button', onclick: () => navigator.clipboard.writeText(core.iroh).then(() => toast(t('copied')), () => toast(t('shareFailed'))) }, icon('copy'), t('linkKeyCopy')),
    phone ? h('button', { class: 'btn', id: 'linkkeyshare', type: 'button', onclick: () => native.share.text(txt).catch(() => toast(t('shareFailed'))) }, icon('share'), t('linkKeyShare')) : null);
}

/** A QR code drawn as SVG (DOM calls only), dark on white whatever the theme, so every camera reads it. */
async function qrSvg(text) {
  const { default: qrcode } = await import('../vendor/qrcode.js');
  const q = qrcode(0, 'M'); q.addData(text, 'Byte'); q.make();
  const n = q.getModuleCount(), NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `-4 -4 ${n + 8} ${n + 8}`); svg.setAttribute('shape-rendering', 'crispEdges'); svg.setAttribute('role', 'img');
  const bg = document.createElementNS(NS, 'rect'); bg.setAttribute('x', -4); bg.setAttribute('y', -4); bg.setAttribute('width', n + 8); bg.setAttribute('height', n + 8); bg.setAttribute('fill', '#fff');
  let d = ''; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  const path = document.createElementNS(NS, 'path'); path.setAttribute('d', d); path.setAttribute('fill', '#000');
  svg.append(bg, path);
  return svg;
}

/** The camera reads a linking code; found(text) once one is seen. The camera closes with the dialog. */
async function qrScanDialog(kind, found, back) {
  const video = h('video', { id: 'qrvideo', autoplay: true, playsinline: true, muted: true });
  const say = h('p', { class: 'center', id: 'qrsay', text: t('qrScanHelp') });
  let stream = null, done = false, timer = null;
  const stop = () => { done = true; clearTimeout(timer); if (stream) stream.getTracks().forEach(x => x.stop()); stream = null; };
  dialog('qrscan', t('qrScanTitle'), [h('div', { class: 'qrview' }, video, h('i', { class: 'qrframe' })), say], null, () => { stop(); back(); });
  new MutationObserver((_, o) => { if (!document.body.contains(video)) { stop(); o.disconnect(); } }).observe(document.querySelector('#modals'), { childList: true, subtree: true });
  let jsQR;
  try {
    [{ default: jsQR }, stream] = await Promise.all([import('../vendor/jsqr.js'), navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })]);
  } catch (e) { stop(); closeDialog(); toast(t('qrNoCam'), 7000); back(); return; }
  if (done || !document.body.contains(video)) { stop(); return; }
  video.srcObject = stream;
  const cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true });
  const look = () => {
    if (done) return;
    if (video.videoWidth) {
      const k = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
      cv.width = Math.round(video.videoWidth * k); cv.height = Math.round(video.videoHeight * k);
      cx.drawImage(video, 0, 0, cv.width, cv.height);
      const r = jsQR(cx.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height, { inversionAttempts: 'attemptBoth' });
      if (r && r.data) {
        const q = Link.parseQr(r.data);
        if (q && q.kind === kind) { stop(); found(r.data); return; }
        say.textContent = t('qrBad');
      }
    }
    timer = setTimeout(look, 200);
  };
  look();
}
/** The central device scanned a new device's code: it calls it; the new device's owner says yes there. */
async function admitByQr(text) {
  pairDialog({ role: 'out', peer: { name: '…' }, step: 'wait', link: true });
  try { const r = await core.link.admitQr(text); if (r === 'refused' || r === 'failed') { closeDialog(); toast(t('linkFailed'), 7000); settingsDialog('devices'); } }
  catch (e) { closeDialog(); toast({ busy: t('pairBusy'), 'bad code': t('qrBad'), 'not near': t('qrNotNear'), 'internet off': t('qrNeedNet'), full: t('linkFull') }[e.message] || t('linkFailed'), 9000); settingsDialog('devices'); }
}
/** Taking a device off (2.5.1): with the account's password a new account key is made, so the copy it kept is no use. */
function removeDevDialog(d) {
  const pw = h('input', { type: 'password', id: 'rmpw', maxlength: 200, autocomplete: 'current-password' });
  const go = async (e, withKey) => {
    const b = e.currentTarget; b.disabled = true;
    const r = await core.link.removeDevice(d.id, withKey ? pw.value : undefined);
    pw.value = '';
    if (r === 'wrong') { b.disabled = false; toast(t('linkPwWrong')); pw.focus(); return; }
    if (r === true) toast(withKey ? t('linkRmKeyDone') : t('linkRmDone'), 6000);
    settingsDialog('devices');
  };
  dialog('linkrm', t('linkRemove') + ' · ' + (d.name || '?'), [
    h('p', { class: 'hint', text: t('linkRmKeyText') }),
    h('label', { class: 'field' }, h('span', { text: t('linkPw') }), pw),
  ], [h('button', { class: 'btn danger', id: 'rmgo', onclick: e => go(e, true) }, icon('shield'), t('linkRmKey')),
      h('button', { class: 'btn', id: 'rmnokey', onclick: e => go(e, false) }, t('linkRmNoKey'))], () => settingsDialog('devices'));
  pw.addEventListener('keydown', e => { if (e.key === 'Enter') document.querySelector('#rmgo').click(); });
  pw.focus();
}
function takeOverDialog() {
  const pw = h('input', { type: 'password', id: 'takepw', maxlength: 200, autocomplete: 'current-password' });
  const old = h('input', { type: 'checkbox', id: 'takedrop' });
  dialog('linktake', t('linkTake'), [
    h('p', { class: 'hint', text: t('linkTakeText') }),
    h('label', { class: 'field' }, h('span', { text: t('linkPw') }), pw),
    h('label', { class: 'pick' }, old, h('span', { text: t('linkTakeDrop') })),
  ], [h('button', { class: 'btn primary', id: 'takego', onclick: async e => {
    e.currentTarget.disabled = true;
    const r = await core.link.takeOver(pw.value, old.checked);
    pw.value = '';
    if (r === 'ok') { settingsDialog('devices'); return; }
    e.currentTarget.disabled = false;
    toast(r === 'wait' ? t('linkPwWait') : r === 'nokey' ? t('linkNoKey') : t('linkPwWrong'));
  } }, icon('shield'), t('linkTakeGo'))], () => settingsDialog('devices'));
  pw.focus();
}

function groupDialog(kind = 'group') {
  const chan = kind === 'channel';
  const name = h('input', { type: 'text', maxlength: 40, placeholder: t(chan ? 'channelNamePh' : 'groupNamePh') });
  const picks = [...core.contacts.values()].filter(c => !c.needsRepair && core.isDirect(c.id));   // I vouch only for whom I added
  const boxes = picks.map(c => { const cb = h('input', { type: 'checkbox', value: c.id }); return h('label', { class: 'pick' }, cb, avatar(c.id, 'sm'), h('span', { text: c.nick || c.name })); });
  dialog('group', t(chan ? 'newChannel' : 'newGroup'), [h('p', { class: 'hint', id: 'grouphint', text: t(chan ? 'channelHint' : 'groupInviteHint') }),
    h('label', { class: 'field' }, h('span', { text: t(chan ? 'channelName' : 'groupName') }), name), h('div', { class: 'field' }, h('span', { text: t(chan ? 'channelInvite' : 'groupMembers') }), boxes.length ? boxes : h('p', { class: 'hint', text: t('noChatsHint') }))],
    [h('button', { class: 'btn primary', onclick: async () => {
      const ids = boxes.map(b => b.querySelector('input')).filter(i => i.checked).map(i => i.value);
      if (!name.value.trim()) { name.focus(); toast(t('nameRequired')); return; }
      if (!ids.length) { toast(t('needMembers')); return; }
      const g = await core.createGroup(name.value, ids, kind);
      closeDialog(); render(); openChat(g.id); toast(t('invitesSent', ids.length), 5000);
    } }, icon(chan ? 'volume' : 'group'), t('create'))]);
  name.focus();
}

/** Says that it is deleted only once that was checked. */
function deleted(ok, key, ...a) { toast(ok ? t(key, ...a) : t('deleteFailed'), ok ? 4000 : 8000); }

function infoDialog(id) {
  const g = core.groups.get(id);
  if (g) return groupInfo(g);
  const c = core.contacts.get(id); if (!c) return;
  const nick = h('input', { type: 'text', maxlength: 40, value: c.nick || c.name });
  dialog('info', t('contactInfo'), [
    h('div', { class: 'profilehead' }, avatar(id, 'xl'), h('b', { text: c.name }), h('span', { text: core.statusOf(id).st ? statusText(core.statusOf(id).st) : core.seenOnline(id) ? t('online') : (c.lastSeen ? t('lastSeen', shortWhen(c.lastSeen)) : t('offline')) })),
    h('label', { class: 'field' }, h('span', { text: t('nickname') }), nick),
    h('div', { class: 'section' }, h('b', { text: t('fingerprint') }), h('div', { class: 'fp', text: fp(id) })),
    h('div', { class: 'section seg' },
      h('button', { class: 'btn', onclick: () => { closeDialog(); startCall(id, false); } }, icon('phone'), t('voiceCall')),
      h('button', { class: 'btn', onclick: () => { closeDialog(); startCall(id, true); } }, icon('video'), t('videoCall'))),
    farBox(id),
    pinButton(id), wallButton(id),
    h('div', { class: 'section' },
      h('button', { class: 'btn wide danger', onclick: async () => { if (await ask(t('confirmClear'), { ok: t('clearChat'), danger: true , guard: true })) { deleted(await core.clearChat(id), 'chatCleared'); closeDialog(); } } }, icon('trash'), t('clearChat'))),
    h('div', { class: 'section' },
      h('button', { class: 'btn wide danger', id: 'cremove', onclick: async () => {
        const who = c.nick || c.name, busy = () => (calls.call && calls.call.peer === id) || (games.s && games.s.peer === id) || gcalls.call;
        if (busy()) { toast(t('removeBusy'), 5000); return; }
        const shared = core.sharedWith(id).length;
        if (!await ask(t('confirmRemove', who) + (shared ? '\n\n' + t('removeShared', shared) : ''), { ok: t('removeContact'), danger: true , guard: true })) return;
        if (busy()) { toast(t('removeBusy'), 5000); return; }
        deleted(await core.removeContact(id).catch(e => { console.error(e); return false; }), 'contactRemoved', who);
        closeDialog(); closeChat(); render();
      } }, icon('close'), t('removeContact'))),
  ], [h('button', { class: 'btn primary', onclick: async () => { await core.renameContact(id, nick.value === c.name ? '' : nick.value); closeDialog(); toast(t('saved')); } }, t('save'))]);
}

/** 2.5.2: a contact met at home, not reachable from afar yet: ask them to talk over the internet too. */
function farBox(id) {
  if (core.info.edition !== 'global' || !core.isDirect(id)) return null;
  if (core.reachesFar(id)) return h('div', { class: 'section', id: 'farbox' }, h('p', { class: 'hint ok' }, icon('globe'), t('farYes')));
  const c = core.contacts.get(id);
  const waiting = c && c.irAsk && Date.now() - c.irAsk < 7 * 86400000;
  return h('div', { class: 'section', id: 'farbox' }, h('b', { text: t('farTitle') }), h('p', { class: 'hint', text: t('farText') }),
    h('button', { class: 'btn wide', id: 'farask', onclick: () => askFar(id) }, icon('globe'), t(waiting ? 'farAgain' : 'farAsk')),
    waiting ? h('p', { class: 'hint', text: t('farWaiting') }) : null);
}
async function askFar(id) {
  if (!core.iroh) {
    if (!await ask(t('farMineOff'), { ok: t('farTurnOn') })) return;
    if (!await core.setIroh(true)) { toast(t('farFailed'), 6000); return; }
  }
  const r = await core.askInternet(id);
  if (!r) { toast(t('farFailed'), 6000); return; }
  toast(t(r === 'sent' ? 'farSent' : 'farQueued', core.displayName(id)), 7000);
  if (ui.dialog === 'info') infoDialog(id);
  // no answer from a version before 2.5.2: said once, after a while
  if (r === 'sent') setTimeout(() => { const c = core.contacts.get(id); if (c && c.irAsk && !core.reachesFar(id)) toast(t('farOld', core.displayName(id)), 9000); }, 60000);
}
function groupInfo(g) {
  const myRole = core.role(g, core.myId), owner = myRole === 'owner', admin = myRole === 'admin', manage = (owner || admin) && !g.closed && !g.removed, chan = core.isChannel(g);
  const name = h('input', { type: 'text', maxlength: 40, value: g.name, disabled: !owner || g.closed });
  const rolesOf = id => id === g.owner ? t('roleOwner') : (g.admins || []).includes(id) ? t('roleAdmin') : '';
  const limitOf = id => ({ slow: t('limitSlow'), mute: t('limitMute') })[(g.limits || {})[id]] || '';
  const again = () => { const fresh = core.groups.get(g.id); if (fresh) groupInfo(fresh); else closeDialog(); };
  const act = async ch => { await core.updateGroup(g.id, ch); again(); };
  // a member's own menu: what this device may do to them
  const memberMenu = (e, id) => {
    e.stopPropagation(); closeMenu();
    const items = [];
    const plainTarget = id !== g.owner && (owner || !(g.admins || []).includes(id)) && id !== core.myId;
    if (owner && id !== g.owner) items.push((g.admins || []).includes(id) ? ['shield', t('unmakeAdmin'), () => act({ unadmin: [id] })] : ['shield', t('makeAdmin'), () => act({ admin: [id] })]);
    if (plainTarget && !chan) {
      const lim = (g.limits || {})[id];
      if (lim !== 'slow') items.push(['clock', t('limitSlowDo'), () => act({ limit: { [id]: 'slow' } })]);
      if (lim !== 'mute') items.push(['micOff', t('limitMuteDo'), () => act({ limit: { [id]: 'mute' } })]);
      if (lim) items.push(['check', t('limitFree'), () => act({ limit: { [id]: '' } })]);
    }
    if (plainTarget) {
      items.push(['leave', t('removeMember'), async () => { if (await ask(t('confirmRemoveMember', core.displayName(id)), { ok: t('removeMember'), danger: true , guard: true })) act({ remove: [id] }); }, 'danger']);
      items.push(['ban', t('banMember'), async () => { if (await ask(t('confirmBan', core.displayName(id)), { ok: t('banMember'), danger: true , guard: true })) act({ ban: [id] }); }, 'danger']);
    }
    if (!items.length) return;
    const menu = h('div', { class: 'menu', id: 'menu' }, items.map(([ic, label, fn, cls]) => h('button', { class: cls || '', onclick: ev => { ev.stopPropagation(); closeMenu(); fn(); } }, icon(ic), label)));
    document.body.append(menu);
    const r = menu.getBoundingClientRect(), x = e.clientX || innerWidth / 2, y = e.clientY || innerHeight / 2;
    menu.style.left = Math.min(x, innerWidth - r.width - 8) + 'px';
    menu.style.top = Math.min(y, innerHeight - r.height - 8) + 'px';
  };
  const staffOf = id => id === g.owner || (g.admins || []).includes(id);
  // a member met only in this group: ask to talk privately (both say yes; the keys checked by a code both see)
  const privBtn = id => {
    const st = id === core.myId || chan ? null : core.privateState(id);
    if (st === 'none') return h('button', { class: 'btn small', 'data-dmask': id, onclick: () => askPrivate(id) }, icon('user'), t('dmAsk'));
    if (st === 'asked') return h('span', { class: 'muted small', 'data-dmwait': id, text: t('dmWaiting') });
    if (st === 'asks') return h('span', { class: 'dmans' },
      h('button', { class: 'btn small primary', 'data-dmok': id, onclick: () => answerPrivate(id, true) }, t('dmAccept')),
      h('button', { class: 'btn small', 'data-dmno': id, onclick: () => answerPrivate(id, false) }, t('dmDecline')));
    return null;
  };
  const memberRow = id => h('div', { class: 'pick member' },
    avatar(id, 'sm'), h('span', { class: 'mn' }, h('b', { dir: 'auto', text: id === core.myId ? t('you') : core.displayName(id) }), h('small', { text: [rolesOf(id), limitOf(id)].filter(Boolean).join(' · ') })),
    privBtn(id),
    manage && id !== core.myId && id !== g.owner && (owner || !(g.admins || []).includes(id)) ? h('button', { class: 'iconbtn', title: t('memberActions'), 'aria-label': t('memberActions'), 'data-member': id, onclick: e => memberMenu(e, id) }, icon('dots')) : (id === g.owner ? icon('shield') : null));
  // a channel: those who run it, then (for them only) its followers; a follower sees only how many
  const members = chan ? [h('b', { class: 'subhead', text: t('channelStaff') }), ...g.members.filter(staffOf).map(memberRow),
      manage ? h('b', { class: 'subhead', id: 'followerlist', text: t('followersN', core.followers(g)) }) : h('p', { class: 'hint', id: 'followercount', text: t('followersN', core.followers(g)) + ' · ' + t('followersHidden') }),
      ...(manage ? g.members.filter(id => !staffOf(id)).map(memberRow) : [])]
    : g.members.map(memberRow);
  const invited = manage ? (g.invited || []) : [];
  const invitedBox = invited.length ? h('div', { class: 'section', id: 'invitedlist' }, h('b', { text: t('invitedList') }), invited.map(id => h('div', { class: 'pick' }, avatar(id, 'sm'), h('span', { class: 'mn' }, h('b', { dir: 'auto', text: core.displayName(id) }), h('small', { text: core.isOnline(id) && !core._canInvite(id) ? t('inviteNeedsUpdate') : t('inviteWaitingThem') })),
    h('button', { class: 'btn', 'data-uninvite': id, onclick: () => act({ uninvite: [id] }) }, t('inviteCancel'))))) : null;
  const addable = manage ? [...core.contacts.values()].filter(c => !g.members.includes(c.id) && !invited.includes(c.id) && !c.needsRepair && core.isDirect(c.id)) : [];
  const boxes = addable.map(c => h('label', { class: 'pick' }, h('input', { type: 'checkbox', value: c.id }), avatar(c.id, 'sm'), h('span', { text: c.nick || c.name })));
  // who may post: everyone / admins / only the owner / chosen members (the owner chooses)
  let mode = g.mode || 'all';
  const posters = new Set(g.posters || []);
  const posterBox = h('div', { class: 'posters' });
  const drawPosters = () => {
    clear(posterBox);
    if (mode !== 'list') return;
    for (const id of g.members) if (id !== g.owner && !(g.admins || []).includes(id))
      posterBox.append(h('label', { class: 'pick' }, h('input', { type: 'checkbox', checked: posters.has(id), onchange: e => { if (e.target.checked) posters.add(id); else posters.delete(id); } }), avatar(id, 'sm'), h('span', { text: core.displayName(id) })));
  };
  drawPosters();
  const modes = chan ? h('p', { class: 'hint', text: t('channelRules') }) : owner && !g.closed ? h('div', { class: 'section' }, h('b', { text: t('whoPosts') }),
    h('div', { class: 'seg wrap', id: 'gmode' }, ['all', 'admins', 'owner', 'list'].map(m => h('button', { class: 'btn' + (mode === m ? ' on' : ''), 'data-mode': m, onclick: e => { mode = m; e.currentTarget.parentNode.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget)); drawPosters(); } }, t('modes')[m]))),
    posterBox, h('p', { class: 'hint', text: t('rulesHint') })) : h('p', { class: 'hint', text: t('modeNow', t('modes')[mode]) });
  const banned = (g.banned || []).filter(id => !g.members.includes(id));
  const bannedBox = manage && banned.length ? h('div', { class: 'section' }, h('b', { text: t('bannedList') }), banned.map(id => h('div', { class: 'pick' }, avatar(id, 'sm'), h('span', { text: core.displayName(id) }), h('button', { class: 'btn', onclick: () => act({ unban: [id] }) }, t('unban'))))) : null;
  let pic = g.pic || null, callJoin = g.callJoin || 'any', teams = g.teams !== false;
  // teams in the group's games for two (2.4.2): the owner may turn them off
  const teamBox = owner && !g.closed && !chan ? h('div', { class: 'section' }, h('label', { class: 'check' },
    h('input', { type: 'checkbox', id: 'gteams', checked: teams, onchange: e => { teams = e.target.checked; } }), h('span', { text: t('teamsAllow') })),
    h('p', { class: 'hint', text: t('teamsHint') })) : null;
  const picBox = manage && !g.closed ? groupPicPicker(g, () => pic, v => { pic = v; }) : null;
  const joinBox = manage && !g.closed && !chan ? h('div', { class: 'section' }, h('b', { text: t('callJoinWho') }),
    h('div', { class: 'seg wrap', id: 'gcalljoinwho' }, ['any', 'staff'].map(m => h('button', { class: 'btn' + (callJoin === m ? ' on' : ''), 'data-join': m, onclick: e => { callJoin = m; e.currentTarget.parentNode.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget)); } }, t('callJoin')[m]))),
    h('p', { class: 'hint', text: t('callJoinHint') })) : null;
  const closedNote = g.closed ? h('p', { class: 'notice', text: t('groupClosed') }) : g.removed ? h('p', { class: 'notice', text: t('youRemoved') }) : null;
  dialog('info', t('contactInfo'), [
    h('div', { class: 'profilehead' }, avatar(g.id, 'lg'), h('b', { dir: 'auto', text: g.name }), h('span', { text: (chan ? t('channel') + ' · ' + t('followersN', core.followers(g)) : t('members', g.members.length)) + (myRole === 'owner' || myRole === 'admin' ? ' · ' + rolesOf(core.myId) : '') })),
    closedNote,
    h('label', { class: 'field' }, h('span', { text: t(chan ? 'channelName' : 'groupName') }), name),
    picBox,
    modes,
    joinBox,
    teamBox,
    h('div', { class: 'section' }, chan ? null : h('b', { text: t('groupMembers') }), members),
    invitedBox,
    boxes.length ? h('div', { class: 'section' }, h('b', { text: t(chan ? 'channelInvite' : 'addMembers') }), h('p', { class: 'hint', text: t('inviteHint') }), boxes) : null,
    bannedBox,
    quietButton(g.id), pinButton(g.id), wallButton(g.id),
    h('div', { class: 'section' }, h('button', { class: 'btn wide danger', onclick: async () => { if (await ask(t('confirmClear'), { ok: t('clearChat'), danger: true , guard: true })) { deleted(await core.clearChat(g.id), 'chatCleared'); closeDialog(); } } }, icon('trash'), t('clearChat'))),
    owner && !g.closed
      ? h('div', { class: 'section' }, h('button', { class: 'btn wide danger', id: 'gdelete', onclick: async () => { if (await ask(t('confirmDeleteGroup'), { ok: t('deleteGroup'), danger: true , guard: true })) { deleted(await core.deleteGroup(g.id), 'groupDeleted'); closeDialog(); closeChat(); render(); } } }, icon('trash'), t('deleteGroup')))
      : h('div', { class: 'section' }, h('button', { class: 'btn wide danger', id: 'gleave', onclick: async () => {
        const gone = g.closed || g.removed, follow = chan && !admin;
        if (await ask(gone ? t('confirmRemoveGroup') : follow ? t('confirmUnfollow', g.name) : t('confirmLeave'), { ok: gone ? t('removeGroup') : follow ? t('unfollow') : t('leaveGroup'), danger: true })) { deleted(await core.leaveGroup(g.id), gone ? 'groupDeleted' : follow ? 'unfollowed' : 'leftGroup'); closeDialog(); closeChat(); render(); }
      } }, icon('leave'), g.closed || g.removed ? t('removeGroup') : chan && !admin ? t('unfollow') : t('leaveGroup'))),
  ], manage ? [h('button', { class: 'btn primary', id: 'gsave', onclick: async () => {
    const add = boxes.map(b => b.querySelector('input')).filter(i => i.checked).map(i => i.value);
    const ch = { add };
    if ((pic || null) !== (g.pic || null)) ch.pic = pic;
    if (!chan && callJoin !== (g.callJoin || 'any')) ch.callJoin = callJoin;
    if (owner && !chan && teams !== (g.teams !== false)) ch.teams = teams;
    if (owner) { ch.name = name.value; if (!chan) { ch.mode = mode; ch.posters = [...posters]; } }
    await core.updateGroup(g.id, ch); closeDialog(); renderHead(); renderComposer(); toast(t('saved'));
  } }, t('save'))] : null);
}

// ------------------------------------------------------------------ talking privately with a member met in a group (2.4.2)
async function askPrivate(id) {
  const code = await core.safetyCode(id);
  if (!await ask(t('dmAskConfirm', core.displayName(id), code), { ok: t('dmAsk') })) return;
  const r = await core.askPrivate(id);
  toast(r === true ? t('dmSent') : r === 'wait' ? t('dmAgainLater') : r === 'later' ? t('dmQueued') : t('dmSent'));
  if (ui.chat && /^g:/.test(ui.chat) && document.querySelector('.dialog .profilehead')) infoDialog(ui.chat);
}
async function answerPrivate(id, yes) {
  if (yes) {
    const code = await core.safetyCode(id);
    if (!await ask(t('dmAcceptConfirm', core.displayName(id), code), { ok: t('dmAccept') })) return;
    if (await core.acceptPrivate(id)) toast(t('dmNowDirect', core.displayName(id)));
  } else if (await ask(t('dmDeclineConfirm', core.displayName(id)), { ok: t('dmDecline') })) { await core.declinePrivate(id); toast(t('dmDeclined')); }
  if (ui.chat && /^g:/.test(ui.chat) && document.querySelector('.dialog .profilehead')) infoDialog(ui.chat);
}

// ------------------------------------------------------------------ chat wallpapers (walls.js)
/** The choices for one chat, or for all of them (chat null). */
function wallPicker(chat) {
  const box = h('div', { class: 'wallbox' });
  const paint = () => { const w = $('#main > .wallp'); if (w && ui.chat) w.replaceWith(walls.node(walls.of(ui.chat))); };
  const draw = () => {
    const cur = walls.own(chat), set = async w => {
      const now = walls.own(chat);
      if (now && now.img && !(w && w.img === now.img) && !await ask(t('confirmWallPhoto'), { ok: t('delete'), danger: true })) return;      // a photo of one's own goes with it
      await walls.set(chat, w); paint(); draw();
    };
    const thumb = (id, name, node, on, fn) => h('button', { class: 'wallth' + (on ? ' on' : ''), type: 'button', 'data-wall': id, 'aria-pressed': String(on), onclick: fn }, h('span', { class: 'wallpic' }, node, h('u'), h('u', { class: 'me' })), h('small', { text: name }));
    const file = h('input', { type: 'file', accept: 'image/*', class: 'hidden', id: 'wallfile', onchange: async () => {
      const f = file.files[0]; if (!f) return;
      try { await walls.photo(chat, f); } catch (e) { toast(t('wallBad')); return; } finally { file.value = ''; }
      paint(); draw();
    } });
    // how dark and how blurred, each from 0 to 100 (dark stops before black): seen at once, kept when let go
    const slider = (id, key, max) => {
      const say = h('em', { text: (cur ? cur[key] : 0) + '%' });
      const live = v => { for (const el of [box.querySelector('.wallth.on .wallp'), walls.of(ui.chat) === cur && $('#main > .wallp')]) if (el) walls.tone(el, { ...cur, [key]: v }); };
      const r = h('input', { type: 'range', id, min: 0, max, step: 5, value: cur ? cur[key] : 0, disabled: !cur, 'aria-label': t(id), oninput: () => { say.textContent = r.value + '%'; live(Number(r.value)); },
        onchange: () => set({ ...walls.own(chat), [key]: Number(r.value) }) });
      return h('label', { class: 'field walldim' }, h('span', {}, t(id), say), r);
    };
    put(clear(box), h('div', { class: 'walltone' }, slider('walldim', 'dim', 80), slider('wallblur', 'blur', 100)), h('div', { class: 'wallgrid' },
      thumb('none', t(chat ? 'wallSame' : 'wallNone'), walls.node(chat ? walls.all : null), !cur, () => set(null)),
      cur && cur.img ? thumb('photo', t('wallPhoto'), walls.node(cur), true, () => file.click()) : null,
      Object.keys(WALLS).map(k => thumb(k, t('wallNames')[k], walls.node({ w: k, dim: cur && cur.w === k ? cur.dim : 0, blur: cur && cur.w === k ? cur.blur : 0 }), !!cur && cur.w === k, () => set({ w: k, dim: cur && cur.w ? cur.dim : 0, blur: cur && cur.w ? cur.blur : 0 })))),
    file,
    h('button', { class: 'btn wide', id: 'wallown', type: 'button', onclick: () => file.click() }, icon('image'), t('wallOwn')),
    !chat && walls.custom() ? h('button', { class: 'btn wide ghost', id: 'wallclear', type: 'button', onclick: async () => { if (!await ask(t('confirmWallClear', walls.custom()), { ok: t('delete'), danger: true })) return; await walls.clearOwn(); paint(); draw(); } }, icon('refresh'), t('wallClear', walls.custom())) : null,
    h('p', { class: 'hint', text: t(chat ? 'wallHintChat' : 'wallHint') }));
  };
  draw();
  return box;
}
function wallDialog(chat) { dialog('wall', t('wallChat'), wallPicker(chat), null, () => infoDialog(chat)); }
const wallButton = chat => h('div', { class: 'section' }, h('button', { class: 'btn wide', id: 'wallbtn', type: 'button', onclick: () => wallDialog(chat) }, icon('palette'), t('wallChat')));

/** The microphone used, a test of it, and how clean the voice is sent. */
function voiceSection() {
  const box = h('div', { class: 'section', id: 'voiceset' });
  const msg = h('p', { class: 'hint', id: 'micmsg', role: 'status' });
  const level = h('i'), bar = h('div', { class: 'micmeter', 'aria-hidden': 'true' }, level);
  const sel = h('select', { id: 'micpick', 'aria-label': t('micPick'), onchange: e => { setMic(e.target.value); if (run) start(); } });
  let run = null;
  const halt = () => { if (run) { run.stop(); run.s.getTracks().forEach(x => x.stop()); run = null; } level.style.width = '0'; test.replaceChildren(icon('mic'), t('micTest')); };
  const start = async () => {
    halt();
    try {
      const s = await micStream();
      run = { s, stop: meter(s, v => { if (!box.isConnected) { halt(); return; } level.style.width = Math.round(v * 100) + '%'; }) };
      test.replaceChildren(icon('stop'), t('micStop')); msg.textContent = t('micSpeak'); fill();
    } catch (e) { msg.textContent = t(e.name === 'NoRealMic' ? 'noMicReal' : 'noMedia'); fill(); }
  };
  const test = h('button', { class: 'btn', id: 'mictest', type: 'button', onclick: () => run ? halt() : start() }, icon('mic'), t('micTest'));
  const fill = async () => {
    const list = await mics(), cur = micId();
    clear(sel).append(h('option', { value: '', text: t('micAuto') }), ...list.map((d, i) => h('option', { value: d.deviceId, text: d.label || t('micN', i + 1), selected: d.deviceId === cur })));
    sel.disabled = !list.length;
  };
  const levels = h('div', { class: 'seg', id: 'voiceclean' });
  const drawLevels = () => clear(levels).append(...[['off', 'vcOff'], ['std', 'vcStd'], ['strong', 'vcStrong']].map(([v, k]) =>
    h('button', { class: 'btn' + (voiceClean() === v ? ' primary' : ''), type: 'button', id: 'vc-' + v, 'aria-pressed': String(voiceClean() === v), onclick: () => { setVoiceClean(v); drawLevels(); if (run) start(); } }, t(k))));
  drawLevels(); fill();
  box.append(h('b', { text: t('voiceTitle') }), h('div', { class: 'field' }, h('span', { text: t('micPick') }), sel),
    h('div', { class: 'mictest' }, test, bar), msg,
    h('div', { class: 'field' }, h('span', { text: t('vcCalls') }), levels), h('p', { class: 'hint', text: t('vcHint') }),
    h('div', { class: 'swbox' }, voiceSwitches('msg')));
  return box;
}

// ------------------------------------------------------------------ settings: tiles, each opening one section
const SECTIONS = [
  { key: 'profile', icon: 'user', color: '#2ECC71', title: () => t('profile'), sub: () => t('secProfileSub') },
  { key: 'accounts', icon: 'users', color: '#AB47BC', title: () => t('secAccounts'), sub: () => t('secAccountsSub', A.list().length) },
  { key: 'sounds', icon: 'bell', color: '#F5A623', title: () => t('secSounds'), sub: () => t('secSoundsSub') },
  { key: 'background', icon: 'bolt', color: '#FF7043', title: () => t('secBackground'), sub: () => native.platform === 'phone' ? t('secBackgroundSubPhone') : t('secBackgroundSubPc'), when: () => !!native.background },
  { key: 'appearance', icon: 'palette', color: '#9C8CFF', title: () => t('appearance'), sub: () => t('secAppearanceSub') },
  { key: 'remote', icon: 'globe', color: '#5C9DFF', title: () => t('secRemote'), sub: () => t('secRemoteSub'), when: () => core.info.edition === 'global' },
  { key: 'devices', icon: 'link', color: '#26A69A', title: () => t('secDevices'), sub: () => t('secDevicesSub') },
  { key: 'privacy', icon: 'shield', color: '#4FC3F7', title: () => t('secPrivacy'), sub: () => t('secPrivacySub') },
  { key: 'files', icon: 'folder', color: '#7CB342', title: () => t('secFiles'), sub: () => t('secFilesSub') },
  { key: 'updates', icon: 'refresh', color: '#26C6DA', title: () => t('updates'), sub: () => t('secUpdatesSub'), when: () => !!native.updates },
  { key: 'share', icon: 'share', color: '#EC407A', title: () => t('secShare'), sub: () => t('secShareSub'), when: () => !!native.share },
  { key: 'guide', icon: 'bulb', color: '#FFCA28', title: () => t('secGuide'), sub: () => t('secGuideSub') },
  { key: 'about', icon: 'info', color: '#90A4AE', title: () => t('about'), sub: () => t('secAboutSub') },
];

/** With the lock on, the password (or fingerprint) is asked at every entry; moving between the sections is not an entry. */
function settingsDialog(key = null) {
  if (lock.guards && ui.dialog !== 'settings' && !ui.setPass) { confirmMe(() => { ui.setPass = true; openSettings(key); }); return; }
  openSettings(key);
}
function openSettings(key) {
  const sec = key && SECTIONS.find(x => x.key === key);
  ui.setSec = null;
  if (!sec) {
    const grid = h('div', { class: 'tiles' }, SECTIONS.filter(x => !x.when || x.when()).map(x =>
      h('button', { class: 'tile', 'data-sec': x.key, css: { '--c': x.color }, onclick: () => settingsDialog(x.key) },
        h('span', { class: 'ti' }, icon(x.icon)), h('b', { text: x.title() }), h('span', { class: 'ts', text: x.sub() }))));
    dialog('settings', t('settings'), grid);
    return;
  }
  const [content, footer] = SECTION_BODY[key]();
  dialog('settings', sec.title(), content, footer, () => settingsDialog());
  ui.setSec = key;
}

const SECTION_BODY = {
  // the tile opens the guide itself (not a section)
  guide() { setTimeout(() => tour(0, true)); return [h('i', { class: 'spinner' }), null]; },
  accounts() {
    const cur = A.current(), l = A.list();
    const out = [h('p', { class: 'hint', text: t('acctIntro') })];
    out.push(h('div', { class: 'section devs', id: 'acctlist' }, l.map(a => h('div', { class: 'dev acct' + (a.slot === cur ? ' cur' : ''), 'data-slot': a.slot || 'main' },
      acctPic(a), h('div', { class: 'mid' }, h('b', { dir: 'auto', text: a.slot === cur ? core.profile.name : a.name || '?' }), h('span', { text: a.slot === cur ? t('acctThis') : t('acctLocked') })),
      a.slot === cur ? null : h('button', { class: 'btn primary', 'data-go': a.slot || 'main', onclick: () => switchAccount(a.slot) }, t('acctOpen'))))));
    if (l.length < A.MAX_ACCOUNTS) out.push(h('div', { class: 'section' }, h('button', { class: 'btn wide', id: 'acctadd', onclick: addAccount }, icon('plus'), t('acctAdd')), h('p', { class: 'hint', text: t('acctAddHint') })));
    else out.push(h('p', { class: 'hint', text: t('acctFull', A.MAX_ACCOUNTS) }));
    out.push(h('div', { class: 'section' }, h('button', { class: 'btn wide', id: 'acctmove', onclick: () => settingsDialog('devices') }, icon('link'), t('acctMove')), h('p', { class: 'hint', text: t('acctMoveHint') })));
    if (l.length > 1) out.push(h('div', { class: 'section' }, h('button', { class: 'btn wide danger', id: 'acctdel', onclick: async () => {
      if (calls.call || gcalls.call || games.s) { toast(t('acctBusy'), 5000); return; }
      if (!(await ask(t('acctDelAsk', core.profile.name), { ok: t('acctDel'), danger: true , guard: true }))) return;
      // a device of a person's account says goodbye to the others first; the account's other devices keep it
      if (core.link.linked && !core.link.central) { await core.link.leave(); return; }
      await core.wipe('account');
    } }, icon('trash'), t('acctDel'))));
    out.push(h('p', { class: 'hint' }, icon('shield'), t('acctPrivacy')));
    return [out, null];
  },
  devices() {
    const L = core.link, live = () => ui.setSec === 'devices';
    const out = [more(t('linkIntro'), h('p', { class: 'hint' }, icon('shield'), t('linkPrivacy')))];
    let hist = histDefault();
    const histField = h('div', { class: 'field' }, h('span', { text: t('linkHistoryDefault') }), histPicker(() => hist, v => { hist = v; localStorage.setItem('sharik.linkHistory', v); }, 'linkhistdef'));
    // 2.5.4: not linked yet: the three steps, close together (which device does what); the rest folded
    const steps = !L.linked && !L.openUntil();
    if (!steps) out.push(histField);
    if (L.linked) {
      out.push(h('div', { class: 'section', id: 'linklist' }, h('b', { text: t('linkMine', L.devices().length) }), L.devices().map(d => h('div', { class: 'dev', 'data-dev': d.id },
        h('div', { class: 'di' }, icon(d.type === 'phone' ? 'smartphone' : 'computer')),
        h('div', { class: 'mid' }, h('b', { text: d.name || '?' }), h('span', { text: [d.me ? t('linkThisDev') : '', d.central ? t('linkCentral') : '', d.me ? '' : d.online ? t('online') : t('offline')].filter(Boolean).join(' · ') })),
        L.central && !d.me ? h('button', { class: 'btn danger', 'data-rm': d.id, onclick: async () => { if (await ask(t('linkRemoveAsk', d.name || '?'), { ok: t('linkRemove'), danger: true , guard: true })) removeDevDialog(d); } }, icon('close'), t('linkRemove')) : null))));
    }
    const until = L.openUntil();
    if (until) {
      const left = h('b', { id: 'linkleft' });
      const tick = first => { if ((!first && !live()) || !L.openUntil()) return; left.textContent = duration(L.openUntil() - Date.now()); setTimeout(tick, 1000); };
      tick(true);
      const qrBox = h('div', { class: 'qrbox', id: 'linkqr', 'aria-label': t('linkScan') });
      const qt = L.qrText(); if (qt) qrSvg(qt).then(s => qrBox.append(s)).catch(() => qrBox.remove());
      out.push(h('div', { class: 'section notice', id: 'linkopen' }, qt ? qrBox : null, qt ? h('p', { class: 'center', text: t('linkQrShow') }) : null, qt ? h('p', { class: 'hint' }, icon('shield'), t('linkQrPrivate')) : null, h('p', { text: t('linkWaiting') }), left,
        core.iroh ? h('div', { class: 'fp irkey', dir: 'ltr', text: core.iroh.match(/.{1,8}/g).join(' ') }) : null, keyShareButtons(),
        ui.hasCam ? h('button', { class: 'btn wide', id: 'linkscannew', onclick: () => qrScanDialog('J', text => admitByQr(text), () => settingsDialog('devices')) }, icon('qr'), t('linkScanNew')) : null,
        h('button', { class: 'btn', onclick: () => { L.closeLinking(); settingsDialog('devices'); } }, icon('close'), t('cancel'))));
    } else if (steps) out.push(step(1, t('linkStep1'), h('button', { class: 'btn wide primary', id: 'linknew', onclick: () => linkOpenDialog() }, icon('link'), t('linkNew')), more(null, histField)));
    else if (!L.linked || (L.central && L.devices().length < 4)) out.push(h('div', { class: 'section' }, h('button', { class: 'btn wide primary', id: 'linknew', onclick: () => linkOpenDialog() }, icon('link'), t('linkNew'))));
    else if (L.central) out.push(h('p', { class: 'hint', text: t('linkFull') }));
    if (!L.linked) {
      const fresh = !core.contacts.size && !core.groups.size;
      const join = h('button', { class: 'btn wide', id: 'linkjoin', disabled: !fresh, onclick: () => linkJoinDialog() }, icon('smartphone'), t('linkJoin'));
      if (steps) out.push(step(2, t('linkStep2'), join, fresh ? more(t('linkJoinHint')) : h('p', { class: 'hint', text: t('linkJoinNotFresh') })), step(3, t('linkStep3')));
      else out.push(h('div', { class: 'section' }, join, h('p', { class: 'hint', text: fresh ? t('linkJoinHint') : t('linkJoinNotFresh') })));
      // this device has its own contacts: the other account comes in as a second account here, and this one stays as it is
      if (!fresh && A.list().length < A.MAX_ACCOUNTS) out.push(h('div', { class: 'section' }, h('button', { class: 'btn wide primary', id: 'linkjoinacct', onclick: () => addAccount(true) }, icon('plus'), t('linkJoinNewAcct')), h('p', { class: 'hint', text: t('linkJoinNewAcctHint') })));
    } else if (!L.central) {
      out.push(h('div', { class: 'section' }, h('button', { class: 'btn wide', id: 'linktake', onclick: () => takeOverDialog() }, icon('shield'), t('linkTake')), h('p', { class: 'hint', text: t('linkTakeHint') })));
      out.push(h('div', { class: 'section' }, h('button', { class: 'btn wide danger', id: 'linkleave', onclick: async () => { if (await ask(t('linkLeaveAsk'), { ok: t('linkLeave'), danger: true , guard: true })) await L.leave(); } }, icon('leave'), t('linkLeave'))));
    } else if (L.devices().length === 1 && !until) {
      out.push(h('div', { class: 'section' }, h('button', { class: 'btn wide ghost', id: 'linkstop', onclick: async () => { if (!await ask(t('confirmLinkStop'), { ok: t('linkStop'), danger: true })) return; await L.leave(); settingsDialog('devices'); } }, icon('close'), t('linkStop'))));
    }
    return [out, null];
  },
  profile() {
    let av = core.profile.avatar;
    const name = h('input', { type: 'text', maxlength: 40, value: core.profile.name });
    return [[
      h('label', { class: 'field' }, h('span', { text: t('yourName') }), name),
      h('div', { class: 'field' }, h('span', { text: t('pickAvatar') }), avatarGrid(() => av, v => { av = v; })),
    ], [h('button', { class: 'btn primary', onclick: async () => {
      if (!name.value.trim()) { toast(t('nameRequired')); return; }
      await core.saveProfile(name.value, av); renderMe(); toast(t('saved')); settingsDialog();
    } }, t('save'))]];
  },

  appearance() {
    const dark = document.documentElement.dataset.theme !== 'light';
    const again = () => { if (native.lang) native.lang(getLang()); render(); settingsDialog('appearance'); };
    return [[
      h('div', { class: 'section' }, h('b', { text: t('language') }), h('div', { class: 'seg' },
        h('button', { class: 'btn' + (getLang() === 'ar' ? ' on' : ''), onclick: () => { setLang('ar'); again(); } }, 'العربية'),
        h('button', { class: 'btn' + (getLang() === 'en' ? ' on' : ''), onclick: () => { setLang('en'); again(); } }, 'English'))),
      h('div', { class: 'section' }, h('b', { text: t('theme') }), h('div', { class: 'seg' },
        h('button', { class: 'btn' + (dark ? ' on' : ''), onclick: () => { setTheme('dark'); again(); } }, icon('moon'), t('themeDark')),
        h('button', { class: 'btn' + (!dark ? ' on' : ''), onclick: () => { setTheme('light'); again(); } }, icon('sun'), t('themeLight')))),
      h('div', { class: 'section', id: 'emosec' }, h('b', { text: t('emoStyle') }), emojiStylePicker(), h('p', { class: 'hint', text: t('emoStyleHint') }), h('p', { class: 'hint small', id: 'emocredits', dir: 'ltr', text: 'Twemoji (CC BY 4.0) · Fluent Emoji by Microsoft (MIT) · All emojis designed by OpenMoji – the open-source emoji and icon project. License: CC BY-SA 4.0' })),
      h('div', { class: 'section', id: 'textsize' }, h('b', { text: t('textSize') }), h('div', { class: 'seg tsseg' },
        Object.keys(TEXT_SIZES).map(k => h('button', { class: 'btn' + (textSize() === k ? ' on' : ''), 'data-ts': k, title: t('ts_' + k), 'aria-label': t('ts_' + k), css: { 'font-size': TEXT_SIZES[k] + 'em' }, onclick: () => { setTextSize(k); render(); settingsDialog('appearance'); } }, t('tsLetter')))),
        h('p', { class: 'hint', text: t('textSizeHint', t('ts_' + textSize())) })),
      h('div', { class: 'section', id: 'wallsec' }, h('b', { text: t('wallTitle') }), wallPicker(null)),
    ]];
  },

  sounds() {
    const phone = native.platform === 'phone';
    const list = kind => {
      const box = h('div', { class: 'tones', id: 'tones-' + kind });
      const draw = () => {
        clear(box);
        const cur = sounds.choice(kind);
        const opts = [];
        if (kind === 'msg') opts.push(['none', t('toneNone')]);
        if (phone) opts.push(['system', t('toneSystem')]);
        for (const n of kind === 'call' ? sounds.RINGS : sounds.MSGS) opts.push([n, t('toneNames')[n]]);
        if (sounds.customName(kind)) opts.push(['custom', t('toneCustom', sounds.customName(kind))]);
        for (const [v, label] of opts) {
          const row = h('div', { class: 'tone' + (cur === v ? ' sel' : '') },
            h('label', {}, h('input', { type: 'radio', name: 'tone-' + kind, value: v, checked: cur === v, onchange: () => { sounds.setChoice(kind, v); draw(); sounds.play(kind, v, false, true); } }),
              h('span', { dir: 'auto', text: label })),
            v === 'none' ? null : h('button', { class: 'iconbtn', title: t('preview'), 'aria-label': t('preview') + ' ' + label, onclick: () => sounds.play(kind, v, false, true) }, icon('play')));
          box.append(row);
        }
        const picks = h('div', { class: 'picks' });
        if (phone) picks.append(h('button', { class: 'btn', onclick: async () => { if (await sounds.pickOnPhone(kind, 'system')) draw(); } }, icon('music'), t('toneFromPhone')));
        const fileIn = h('input', { type: 'file', accept: 'audio/*', class: 'hidden', onchange: async e => {
          const f = e.target.files[0]; e.target.value = '';
          try { await sounds.keepCustom(kind, f); draw(); sounds.play(kind, 'custom', false, true); }
          catch (err) { toast(t(err.message === 'too-big' ? 'toneTooBig' : 'toneNotAudio')); }
        } });
        picks.append(h('button', { class: 'btn', onclick: async () => {
          if (phone) { if (await sounds.pickOnPhone(kind, 'file')) draw(); } else fileIn.click();
        } }, icon('fileAudio'), t('toneFromFile')), fileIn);
        box.append(picks);
      };
      draw();
      return box;
    };
    // 2.5.1: the end of a call and a message sent each have their sounds to choose from (made of notes, nothing to load)
    const hearEnd = v => { if (native.sound && native.sound.endTone) native.sound.endTone(sounds.notesOf('end', v)); else sounds.endTone(true, v); };
    const styles = (kind, names, withNone) => {
      const box = h('div', { class: 'tones', id: 'tones-' + kind });
      const draw = () => {
        clear(box);
        const cur = sounds.style(kind), all = Object.keys(kind === 'end' ? sounds.END_TONES : sounds.SEND_TONES);
        const hear = v => kind === 'end' ? hearEnd(v) : sounds.sendTone(v, true);
        for (const v of [...(withNone ? ['none'] : []), ...all]) {
          const label = v === 'none' ? t('toneNone') : names[v] || v;
          box.append(h('div', { class: 'tone' + (cur === v ? ' sel' : '') },
            h('label', {}, h('input', { type: 'radio', name: 'style-' + kind, value: v, checked: cur === v, onchange: () => {
              sounds.setStyle(kind, v); draw(); hear(v);
              if (kind === 'end' && native.sound && native.sound.endStyle) native.sound.endStyle(sounds.notesOf('end'));
            } }), h('span', { dir: 'auto', text: label })),
            v === 'none' ? null : h('button', { class: 'iconbtn', title: t('preview'), 'aria-label': t('preview') + ' ' + label, onclick: () => hear(v) }, icon('play'))));
        }
      };
      draw();
      return box;
    };
    const endList = styles('end', t('endNames'), false);
    endList.hidden = !sounds.endToneOn();
    const endT = h('div', {}, h('label', { class: 'pick' }, h('input', { type: 'checkbox', id: 'endtone', checked: sounds.endToneOn(), onchange: e => { sounds.setEndTone(e.target.checked); endList.hidden = !e.target.checked; if (e.target.checked) hearEnd(); } }), h('span', { text: t('endTone') })), endList);
    const vib = phone ? h('label', { class: 'pick' }, h('input', { type: 'checkbox', checked: localStorage.getItem('sharik.vibrate') !== '0', onchange: e => { localStorage.setItem('sharik.vibrate', e.target.checked ? '1' : '0'); native.sound.set('vibrate', e.target.checked ? '1' : '0'); } }), h('span', { text: t('vibrate') })) : null;
    return [[
      h('div', { class: 'section' }, h('b', { text: t('callTone') }), list('call'), vib, endT),
      h('div', { class: 'section' }, h('b', { text: t('msgTone') }), list('msg')),
      h('div', { class: 'section', id: 'sendsec' }, h('b', { text: t('sendTone') }), styles('send', t('sendNames'), true)),
      voiceSection(),
      h('p', { class: 'hint' }, icon('music'), t('toneFree')),
    ]];
  },

  background() {
    const box = h('div', { class: 'bglist' }, h('i', { class: 'spinner' }));
    const draw = async () => {
      const st = await native.background.status();
      clear(box);
      if (native.platform === 'phone') {
        box.append(h('p', { class: 'muted', text: t('bgIntro') }));
        for (const [k, title, hint] of [['battery', 'bgBattery', 'bgBatteryHint'], ['fullScreen', 'bgFull', 'bgFullHint'], ['notifications', 'bgNotif', 'bgNotifHint'], ['overlay', 'bgOverlay', 'bgOverlayHint']]) {
          if (st[k] === undefined) continue;
          const ok = !!st[k];
          box.append(h('div', { class: 'perm' + (ok ? ' ok' : '') }, h('span', { class: 'pi' }, icon(ok ? 'circleCheck' : 'warn')),
            h('div', { class: 'pt' }, h('b', { text: t(title) }), h('span', { text: t(hint) })),
            ok ? h('span', { class: 'okl', text: t('bgAllowed') }) : h('button', { class: 'btn gold', 'data-perm': k, onclick: async () => { await native.background.ask(k); draw(); } }, t('bgAllow'))));
        }
        // what keeps the phone from freezing Sharik, as GT-BMS does: Bluetooth, the location, or else a silent sound
        const sy = st.stay;
        if (sy) {
          const b = sy.bt || {}, btOk = b.permitted && b.enabled, locOk = sy.location && sy.locationOn;
          if (b.supported) box.append(h('div', { class: 'perm' + (btOk ? ' ok' : '') }, h('span', { class: 'pi' }, icon(btOk ? 'circleCheck' : 'warn')),
            h('div', { class: 'pt' }, h('b', { text: t('bgBt') }), h('span', { text: t(btOk ? 'bgBtOn' : 'bgBtHint') })),
            h('button', { class: 'btn ' + (btOk ? 'ghost' : 'gold'), 'data-perm': 'bluetooth', onclick: async () => { await native.background.ask('bluetooth'); draw(); } }, t(!b.permitted ? 'bgAllow' : !b.enabled ? 'bgTurnOn' : 'bgPair'))));
          box.append(h('div', { class: 'perm' + (locOk ? ' ok' : '') }, h('span', { class: 'pi' }, icon(locOk ? 'circleCheck' : 'warn')),
            h('div', { class: 'pt' }, h('b', { text: t('bgLoc') }), h('span', { text: t('bgLocHint') })),
            locOk ? h('span', { class: 'okl', text: t('bgAllowed') }) : h('button', { class: 'btn gold', 'data-perm': 'location', onclick: async () => { await native.background.ask('location'); draw(); } }, t(sy.location ? 'bgTurnOn' : 'bgAllow'))));
          box.append(h('p', { class: 'hint', id: 'bgsilent' }, icon(sy.silent ? 'music' : 'info'), t(sy.silent ? 'bgSilentOn' : btOk || locOk ? 'bgSilentOff' : 'bgSilentSoon')));
        }
        box.append(h('label', { class: 'pick wide' }, h('input', { type: 'checkbox', 'data-opt': 'awake', checked: st.awake !== false, onchange: async e => { await native.background.set('awake', e.target.checked); draw(); } }),
          h('span', {}, h('b', { text: t('bgAwake') }), h('small', { text: t('bgAwakeHint') }))));
        // the phone maker's own limits (Realme, Oppo, Xiaomi, Huawei…), which no permission above covers
        const strict = /realme|oppo|oneplus|xiaomi|redmi|poco|huawei|honor|vivo|samsung|tecno|infinix/.test(st.maker || '');
        const fz = st.freeze;
        box.append(h('div', { class: 'perm col' + (strict ? '' : ' ok') },
          h('div', { class: 'prow' }, h('span', { class: 'pi' }, icon(strict ? 'warn' : 'info')), h('b', { text: t('bgMaker') })),
          h('p', { class: 'ptext', text: t('bgMakerHint') }),
          h('ol', { class: 'psteps' }, ...t('bgMakerSteps').map(x => h('li', { text: x }))),
          fz && fz.n ? h('p', { class: 'pwarn', text: t('bgFrozen', fz.n, Math.max(1, Math.round(fz.max / 60)), time(fz.last)) }) : null,
          h('button', { class: 'btn gold', 'data-perm': 'appInfo', onclick: () => native.background.ask('appInfo') }, icon('gear'), t('bgOpen'))));
        // what really happened the last time the screen was off
        const d = st.diag;
        box.append(h('div', { class: 'perm' + (d && d.native >= 80 && d.page >= 80 ? ' ok' : '') }, h('span', { class: 'pi' }, icon(!d ? 'clock' : d.native >= 80 && d.page >= 80 ? 'circleCheck' : 'warn')),
          h('div', { class: 'pt' }, h('b', { text: t('bgDiag') }),
            h('span', { text: !d ? t('bgDiagNone') : t('bgDiagRes', d.mins, d.native, d.page) + ' ' + (d.native >= 80 && d.page >= 80 ? t('bgDiagOk') : t('bgDiagBad')) }))));
      } else {
        for (const [k, title, hint] of [['tray', 'bgTray', 'bgTrayHint'], ['autostart', 'bgAutostart', 'bgAutostartHint']]) {
          box.append(h('label', { class: 'pick wide' }, h('input', { type: 'checkbox', 'data-opt': k, checked: !!st[k], onchange: async e => { await native.background.set(k, e.target.checked); draw(); } }),
            h('span', {}, h('b', { text: t(title) }), h('small', { text: t(hint) }))));
        }
      }
    };
    draw();
    // the user comes back from Android's settings page: show what changed
    const again = () => { if (ui.setSec === 'background') draw(); else window.removeEventListener('focus', again); };
    window.addEventListener('focus', again);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && ui.setSec === 'background') draw(); });
    return [[box]];
  },

  privacy() {
    return [[
      h('div', { class: 'section' }, h('b', { text: t('myFingerprint') }), h('div', { class: 'fp', text: fp(core.myId) })),
      lockSection(),
      // 2.5.6: no screenshots, no screen recording of the app
      h('div', { class: 'section', id: 'noshots' }, h('label', { class: 'pick wide' },
        h('input', { type: 'checkbox', id: 'noshotsbox', checked: noShots(), onchange: e => { localStorage.setItem('sharik.noShots', e.target.checked ? '1' : '0'); if (native.noShots) native.noShots(e.target.checked); toast(t(e.target.checked ? 'noShotsOn' : 'noShotsOff')); } }),
        h('span', {}, icon('eye'), ' ', t('noShots'))), h('p', { class: 'hint', text: t(native.platform === 'desktop' ? 'noShotsHintPc' : 'noShotsHint') })),
      // 2.5.4: where the chats' files are kept, said plainly
      h('div', { class: 'section', id: 'privfiles' }, h('b', {}, icon('folder'), ' ', t('privFilesT')), h('p', { class: 'hint', text: t('privFilesVoice') }),
        h('p', { class: 'hint', text: t(vault.enabled ? 'privFilesSealed' : 'privFilesPlain') })),
      h('p', { class: 'hint' }, icon('shield'), te('privacyText')),
    ]];
  },

  // the global edition: devices away from home, over the internet by key (iroh, no server of ours) or through
  // a virtual network both have (Tailscale, ZeroTier, Yggdrasil…). Both are off until the person turns them on.
  remote() {
    const ibox = h('div', { id: 'irbox', class: 'vpnbox' });
    const box = h('div', { id: 'vpnbox', class: 'vpnbox' });
    const common = h('div', { id: 'addrbox' });
    const fmt = (a, port) => (a.includes(':') ? `[${a}]` : a) + (port && port !== 53530 ? ':' + port : '');
    const live = () => ibox.isConnected || box.isConnected || ui.setSec === 'remote';
    // the one being added opens the door for two minutes (for both ways)
    const drawCommon = () => {
      clear(common);
      if (!core.overlay && !core.iroh) return;
      const open = h('button', { class: 'btn wide', id: 'vpnopen', onclick: () => { core.openByAddress(core.addrOpenUntil <= Date.now()); tickOpen(); } });
      const tickOpen = () => {
        const left = Math.ceil((core.addrOpenUntil - Date.now()) / 1000);
        clear(open); open.classList.toggle('primary', left > 0);
        open.append(icon(left > 0 ? 'link' : 'shield'), left > 0 ? t('vpnOpenFor', duration(left)) : t('vpnOpen'));
      };
      tickOpen();
      const timer = setInterval(() => { if (!open.isConnected) { clearInterval(timer); return; } tickOpen(); }, 1000);
      common.append(h('div', { class: 'section' }, open, more(t('vpnOpenHint'))));
    };
    const adding = async (label, run, found) => {
      pairDialog({ role: 'out', peer: { name: label }, step: 'wait' });
      try {
        const r = await run();
        if (r === 'connected') { closeDialog(); const c = [...core.contacts.values()].find(found); toast(t('pairDone', c ? core.displayName(c.id) : label)); if (c) openChat(c.id); }
      } catch (e) { closeDialog(); toast(e.message === 'bad address' ? t('vpnBad') : e.message === 'busy' ? t('pairBusy') : t('pairFailedFar'), 9000); }
    };
    // the internet by key: the desktop for now (the phones get it in a later version)
    const drawIr = async () => {
      await null;          // the first time: once the section is on the screen
      if (!live()) return;
      clear(ibox);
      if (!native.net.setIroh) { ibox.append(h('p', { class: 'hint', text: t('irPhoneLater') })); return; }
      // 2.5.4: numbered steps close together; what explains them is folded away
      ibox.append(step(1, t('irStep1'),
        h('label', { class: 'pick' }, h('input', { type: 'checkbox', id: 'iron', checked: !!core.iroh, onchange: async e => {
          const want = e.target.checked; e.target.disabled = true;
          const k = await core.setIroh(want);
          if (want && !k) toast(t('vpnFailed'));
          drawIr(); drawCommon();
        } }), h('span', { text: t('irOn') })),
        more(t('irText'), h('p', { class: 'hint', id: 'irvideo' }, icon('video'), t('irVideo')), h('p', { class: 'hint' }, icon('shield'), t('irPrivacy')))));
      if (!core.iroh) { ibox.append(h('p', { class: 'hint stepnext', text: t('irStepsAfter') }), common); return; }
      const key = core.iroh;
      ibox.append(step(2, t('irStep2'), common,
        h('div', { class: 'fp irkey', id: 'irkey', dir: 'ltr', text: key.match(/.{1,8}/g).join(' ') }),
        h('div', { class: 'vpnrow' },
          h('button', { class: 'btn', id: 'ircopy', onclick: async () => { await native.share.text(key).catch(() => {}); toast(t('irCopied')); } }, icon('copy'), t('irCopy')),
          core.irohPrev ? null : h('button', { class: 'btn ghost', id: 'irrenew', onclick: async () => {
            if (!(await ask(t('irRenewAsk'), { ok: t('irRenew') }))) return;
            await core.renewIroh(); drawIr();
          } }, icon('refresh'), t('irRenew'))), more(t('irMine'))));
      if (core.irohPrev) {
        const names = core.waitingForKey().map(id => id === core.myId ? t('irMyDevices') : core.displayName(id)), who = names.slice(0, 6).join(t('irComma')) + (names.length > 6 ? '…' : '');
        ibox.append(h('div', { class: 'section notice', id: 'irprev' }, h('b', { text: t('irPrev') }), h('p', { class: 'hint', text: names.length ? t('irPrevText', who) : t('irPrevDone') }),
          names.length ? h('button', { class: 'btn ghost', id: 'irdrop', onclick: async () => {
            if (!(await ask(t('irDropAsk', who), { ok: t('irDrop'), danger: true , guard: true }))) return;
            await core.dropOldKey(); drawIr();
          } }, t('irDrop')) : null));
      }
      const go = h('button', { class: 'btn primary', id: 'iradd', onclick: () => {
        const k = keyOf('irpeer');
        if (!k) { toast(t('vpnBad')); return; }
        adding(k.slice(0, 8) + '…', () => core.pairByKey(k), x => x.ir === k);
      } }, icon('personAdd'), t('vpnAdd'));
      ibox.append(step(3, t('irStep3'), keyField('irpeer', go), more(t('irAddHint'))));
    };
    // a virtual network
    const draw = async () => {
      const o = await core.overlayInfo();
      if (!live()) return;
      clear(box);
      box.append(h('b', { text: t('vpnTitle') }), h('p', { class: 'hint', text: t('vpnText') }),
        h('label', { class: 'pick' }, h('input', { type: 'checkbox', id: 'vpnon', checked: core.overlay, onchange: async e => {
        const want = e.target.checked; e.target.disabled = true;
        const on = await core.setOverlay(want);
        if (want && !on) toast(t('vpnFailed'));
        draw(); drawCommon();
      } }), h('span', { text: t('vpnOn') })));
      if (!core.overlay) return;
      // this device's addresses, to give to the other person
      box.append(h('div', { class: 'section' }, h('b', { text: t('vpnMine') }),
        o.addrs.length ? o.addrs.map(a => h('div', { class: 'fp vpnaddr', dir: 'ltr', text: fmt(a, o.port) })) : h('p', { class: 'hint', text: t('vpnNoIf') })));
      // adding the other one by its address
      const addr = h('input', { type: 'text', id: 'vpnaddr', dir: 'ltr', placeholder: t('vpnAddr'), maxlength: 60, autocomplete: 'off', spellcheck: 'false' });
      const go = h('button', { class: 'btn primary', id: 'vpnadd', onclick: () => {
        const a = parseAddr(addr.value);
        if (!a) { toast(t('vpnBad')); return; }
        adding(a.host, () => core.pairAt(a.host, a.port), x => x.vpn === a.host);
      } }, icon('personAdd'), t('vpnAdd'));
      box.append(h('div', { class: 'section' }, h('b', { text: t('vpnAddTitle') }), h('div', { class: 'vpnrow' }, addr, go), h('p', { class: 'hint', text: t('vpnAddHint') })),
        h('p', { class: 'hint' }, icon('shield'), t('vpnPrivacy')));
    };
    drawIr(); draw(); drawCommon();
    // the virtual network is for those who have one already: folded away, open by itself when it is on
    const adv = h('details', { class: 'vpnadv', id: 'vpnadv', ...(core.overlay ? { open: true } : {}) }, h('summary', { text: t('vpnAdvanced') }), box);
    return [[more(t('remoteText')), native.net.setIroh ? null : common, ibox, adv]];
  },

  files() {
    ui.galTop = false;
    return [[fileGallery([h('div', { class: 'galfolder' }, h('span', { class: 'muted', dir: 'auto', text: core.info.downloads || '' }),
      h('button', { class: 'btn', id: 'openfolder', onclick: () => native.files.show('') }, icon('folder'), t('openFolder')))])]];
  },

  updates() {
    return [[
      h('label', { class: 'pick' }, h('input', { type: 'checkbox', checked: localStorage.getItem('sharik.autoUpdate') !== '0', onchange: e => localStorage.setItem('sharik.autoUpdate', e.target.checked ? '1' : '0') }), h('span', { text: t('updAuto') })),
      h('p', { class: 'hint', id: 'updstatus', text: ui.update ? (ui.update.available ? t('updAvailable', ui.update.latest) : t('updNone', ui.update.current)) : t('updCurrent', core.info.version) }),
      h('button', { class: 'btn wide', onclick: async e => {
        const b = e.currentTarget; b.disabled = true; const st = $('#updstatus'); if (st) st.textContent = t('updChecking');
        await checkUpdates(true); b.disabled = false;
        if (st) st.textContent = ui.update ? (ui.update.available ? t('updAvailable', ui.update.latest) : t('updNone', ui.update.current)) : t('updFailed');
        if (ui.update && ui.update.available) updateDialog();
      } }, icon('refresh'), t('updCheck')),
      h('p', { class: 'hint' }, icon('shield'), t('updPrivacy')),
      // the local edition may move up to the global one: the same app with contact over the internet by key added,
      // nothing lost (the same data stays), installed with the same checks as an update
      core.info.edition !== 'global' ? h('div', { class: 'section', id: 'upgbox' },
        h('b', { text: t('upgTitle') }),
        h('p', { class: 'hint', text: t('upgText') }),
        h('p', { class: 'hint', id: 'upgstatus', text: '' }),
        h('button', { class: 'btn wide', id: 'upgglobal', onclick: async e => {
          const b = e.currentTarget; b.disabled = true; const st = $('#upgstatus'); if (st) st.textContent = t('updChecking');
          try {
            const u = await native.updates.check('global');
            if (st) st.textContent = u.available ? '' : t('upgNone');
            if (u.available) updateDialog(u, 'global');
          } catch (err) { if (st) st.textContent = t('updFailed'); }
          b.disabled = false;
        } }, icon('globe'), t('upgGo'))) : null,
    ]];
  },

  share() {
    const phone = native.platform === 'phone';
    let lang = getLang();
    const text = h('textarea', { class: 'sharetext', readonly: true, rows: 14, dir: 'auto' });
    const seg = h('div', { class: 'seg' });
    const draw = () => {
      text.value = shareText(lang, core.info.edition);
      text.dir = lang === 'ar' ? 'rtl' : 'ltr';
      clear(seg).append(
        h('button', { class: 'btn' + (lang === 'ar' ? ' on' : ''), 'data-lang': 'ar', onclick: () => { lang = 'ar'; draw(); } }, 'العربية'),
        h('button', { class: 'btn' + (lang === 'en' ? ' on' : ''), 'data-lang': 'en', onclick: () => { lang = 'en'; draw(); } }, 'English'));
    };
    draw();
    const installer = async () => {
      try {
        const r = await native.share.installer(shareText(lang, core.info.edition));
        if (r === 'shown') toast(t('shareShown')); else if (r === 'opened') toast(t('shareOpened')); else if (r === 'failed') toast(t('shareFailed'));
      } catch (e) { toast(t('shareFailed')); }
    };
    const link = async () => {
      try { const r = await native.share.text(shareText(lang, core.info.edition)); if (r === 'copied') toast(t('shareCopied')); }
      catch (e) { toast(t('shareFailed')); }
    };
    return [[
      h('p', { class: 'muted', text: t('shareIntro') }),
      h('div', { class: 'section' }, h('b', { text: phone ? t('shareApk') : t('shareInstallerPc') }),
        h('p', { class: 'hint', text: phone ? t('shareApkHint') : t('shareInstallerPcHint') }),
        h('button', { class: 'btn wide primary', id: 'shareinstaller', onclick: installer }, icon('box'), phone ? t('shareApk') : t('shareInstallerPc'))),
      h('div', { class: 'section' }, h('b', { text: t('shareLink') }), h('span', { class: 'hint', text: t('shareLangQ') }), seg, text,
        h('button', { class: 'btn wide primary', id: 'sharelink', onclick: link }, icon(phone ? 'share' : 'copy'), phone ? t('shareSend') : t('shareCopy'))),
    ]];
  },

  about() {
    return [[
      h('div', { class: 'about' }, h('img', { src: 'logo.png', alt: '' }), h('b', { text: t('brand') + ' — GT-SHARIK' }), h('span', { text: 'v' + core.info.version + ' · ' + t(core.info.edition === 'global' ? 'editionGlobal' : 'editionLocal') })),
      h('p', { class: 'hint' }, icon('shield'), te('privacyText')),
      h('p', { class: 'hint', text: te('aboutText') }),
      h('div', { class: 'aboutlinks' },
        h('a', { class: 'btn', id: 'aboutsite', href: SITE, target: '_blank', rel: 'noopener noreferrer' }, icon('globe'), t('aboutSite')),
        h('a', { class: 'btn', id: 'aboutrepo', href: REPO, target: '_blank', rel: 'noopener noreferrer' }, icon('link'), t('aboutRepo'))),
    ]];
  },
};

const fp = id => id.match(/.{4}/g).join(' ');
/** "100.1.2.3", "100.1.2.3:53531", "[200:ab::1]:53531" or a bare IPv6 → { host, port } (null if not an address). */
function parseAddr(s) {
  s = String(s || '').trim();
  let m = /^\[([0-9a-f:]+)\](?::(\d{1,5}))?$/i.exec(s) || /^((?:\d{1,3}\.){3}\d{1,3})(?::(\d{1,5}))?$/.exec(s);
  if (m) return { host: m[1].toLowerCase(), port: m[2] ? Number(m[2]) : 53530 };
  if (/^[0-9a-f]{0,4}(:[0-9a-f]{0,4}){2,7}$/i.test(s)) return { host: s.toLowerCase(), port: 53530 };
  return null;
}

// ------------------------------------------------------------------ updates
async function checkUpdates(manual) {
  if (!native.updates) return;
  try {
    ui.update = await native.updates.check();
    localStorage.setItem('sharik.updateLast', String(Date.now()));
    renderList();
    if (manual && !ui.update.available) toast(t('updNone', ui.update.current));
  } catch (e) { if (manual) { ui.update = null; toast(t('updFailed')); } }
}
function autoCheck() {
  if (!native.updates || localStorage.getItem('sharik.autoUpdate') === '0') return;
  const last = Number(localStorage.getItem('sharik.updateLast') || 0);
  if (Date.now() - last > 20 * 3600 * 1000) checkUpdates(false);
}
/** to === 'global': the local edition moving up to the global one (u is then that check's answer). */
function updateDialog(u = ui.update, to) {
  if (!u || !u.available) return;
  const up = to === 'global';
  const bar = h('div', { class: 'prog hidden' }, h('i'));
  const status = h('p', { class: 'hint', text: '' });
  const go = h('button', { class: 'btn gold', onclick: async () => {
    go.disabled = true; bar.classList.remove('hidden'); status.textContent = t('updDownloading');
    native.updates.onProgress(p => { bar.firstChild.style.width = Math.round(p * 100) + '%'; });
    try {
      const r = await native.updates.install(up ? 'global' : undefined);
      status.textContent = r === 'ok' ? (native.platform === 'phone' ? t('updAndroidConfirm') : t('updRestart'))
        : r === 'needs-permission' ? t('updPermission') : r === 'manual' ? t('updManual') : '';
      if (r !== 'ok') go.disabled = false;
    } catch (e) {
      const why = String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
      // 2.5.0: what came is kept; the button goes on from there (not after a wrong checksum: that part is thrown away)
      const keep = !/checksum|signature|not newer|other app|not an app|no checksum/.test(why);
      status.textContent = t('updInstallFailed') + ': ' + why + (keep ? ' — ' + t('updResumeHint') : '');
      if (keep) go.replaceChildren(icon('download'), t('updResume'));
      go.disabled = false;
    }
  } }, icon('download'), t(up ? 'upgInstall' : 'updInstall'));
  dialog('update', up ? t('upgTitle') + ' · ' + u.latest : t('updAvailable', u.latest), [
    h('p', { text: t('updCurrent', u.current) + (u.size ? ' · ' + size(u.size) : '') }),
    up ? h('p', { class: 'hint', text: t('upgKeep') }) : null,
    u.notes ? h('pre', { class: 'notes', dir: 'auto', text: u.notes }) : null,
    bar, status,
    h('p', { class: 'hint' }, icon('shield'), t('updPrivacy')),
  ], [go]);
}

// ------------------------------------------------------------------ calls
/** A call in the chat: tapping it offers to call back, the same way (voice or video), after a confirmation. */
function callBack(m) {
  if (calls.call) return;
  const c = m.call || {}, who = core.displayName(m.chat);
  askAction(c.video ? t('videoCall') : t('voiceCall'), t('callBackQ', who), c.video ? 'video' : 'phone', t('callBack'), () => startCall(m.chat, !!c.video));
}
/** A game in the chat: tapping it offers to play it again. */
function playAgain(m) {
  const g = m.game || {}, who = core.displayName(m.chat);
  if (!core.isOnline(m.chat)) { toast(t('callOffline')); return; }
  askAction(gui.logLabel(m), t('playAgainQ', who), 'gamepad', t('playAgain'), async () => {
    const r = await games.invite(m.chat, g.g, g.o || {});
    if (r === 'busy') toast(t('gameBusy')); else if (r === 'offline') toast(t('callOffline')); else if (r === 'pairFirst') toast(t('pairFirst'));
  });
}
function askAction(title, text, ic, okLabel, onOk) {
  dialog('ask', title, h('p', { text }), [h('button', { class: 'btn', onclick: closeDialog }, t('cancel')),
    h('button', { class: 'btn primary', id: 'askok', onclick: () => { closeDialog(); onOk(); } }, icon(ic), okLabel)]);
}

async function startCall(id, video) {
  if (gcalls.call) { toast(t('gameBusy')); return; }
  const r = await calls.start(id, video);     // not connected: the call waits a little for the device to wake
  if (r === 'pairFirst') toast(t('pairFirst'));
}

// the phone: what Sharik still needs to reach you (notifications, the pop-ups, no battery limits, the lock screen),
// on the main screen, one tap each; gone when all is given (or put away for a day)
const PERMS = [['notifications', 'bell', 'permNotif'], ['chans', 'bell', 'permChans'], ['overlay', 'window', 'permOverlay'], ['battery', 'bolt', 'permBattery'], ['fullScreen', 'phone', 'permFull']];
async function renderPermBar() {
  const el = $('#permbar');
  if (!el || native.platform !== 'phone' || !native.background) return;
  let st; try { st = await native.background.status(); } catch (e) { return; }
  const missing = PERMS.filter(([k]) => st[k] === false);
  const later = Number(localStorage.getItem('sharik.permLater') || 0);
  clear(el);
  if (!missing.length || Date.now() < later) return;
  el.append(h('div', { class: 'permbar' },
    h('div', { class: 'permhead' }, icon('warn'), h('b', { text: t('permTitle') }),
      h('button', { class: 'iconbtn', title: t('later'), 'aria-label': t('later'), onclick: () => { localStorage.setItem('sharik.permLater', String(Date.now() + 86400000)); clear(el); } }, icon('close'))),
    h('div', { class: 'permchips' }, missing.map(([k, ic, label]) => h('button', { class: 'chip', 'data-perm': k, type: 'button',
      onclick: async () => { await native.background.ask(k); renderPermBar(); } }, icon(ic), t(label)))),
    h('button', { class: 'btn primary wide', id: 'permallopen', type: 'button', onclick: () => permsDialog() }, icon('shield'), t('permSeeAll'))));
}

// 2.4.4: every permission the phone's Sharik uses, on one screen: what each is for, whether it is given, and one button
// that asks for all of them. Android asks those of its own window together, at once; the others each have a page of
// Android's settings, which open one after the other (a switch to turn on there, then Back).
const PERMS_ALL = [
  ['mic', 'mic', 'permMic', 'permMicWhy', 'runtime'], ['cam', 'video', 'permCam', 'permCamWhy', 'runtime'],
  ['notifications', 'bell', 'permNotif', 'permNotifWhy', 'runtime'], ['chans', 'bell', 'permChans', 'permChansWhy'], ['nearby', 'smartphone', 'permNearby', 'permNearbyWhy', 'runtime'],
  ['photos', 'image', 'permPhotos', 'permPhotosWhy'],
  ['overlay', 'window', 'permOverlay', 'permOverlayWhy'], ['battery', 'bolt', 'permBattery', 'permBatteryWhy'], ['fullScreen', 'phone', 'permFull', 'permFullWhy'],
];
/** Asks for every permission still missing: Android's window first (all of its kind at once), then its pages one by one. */
async function askAllPerms(after = async () => {}, still = () => true) {
  const missing = async () => { let st; try { st = await native.background.status(); } catch (e) { st = {}; } return PERMS_ALL.filter(([k]) => st[k] === false); };
  let left = await missing();
  if (left.some(x => x[4] === 'runtime')) { await native.background.ask('runtime').catch(() => {}); await after(); left = await missing(); }
  for (const [k] of left) { if (!still()) break; await native.background.ask(k).catch(() => {}); await after(); }
}
async function permsDialog() {
  if (native.platform !== 'phone' || !native.background) return;
  const list = h('div', { class: 'permall', id: 'permall' }), go = h('button', { class: 'btn primary wide', id: 'permallgo', type: 'button' }, icon('circleCheck'), t('permAllGo'));
  const note = h('p', { class: 'muted', id: 'permallnote' });
  let busy = false;
  const draw = async () => {
    let st; try { st = await native.background.status(); } catch (e) { st = {}; }
    const items = PERMS_ALL.filter(([k]) => typeof st[k] === 'boolean');
    list.replaceChildren(...items.map(([k, ic, title, why]) => h('div', { class: 'perm' + (st[k] ? ' given' : ''), 'data-perm': k },
      h('span', { class: 'pi' }, icon(ic)), h('div', { class: 'pt' }, h('b', { text: t(title) }), h('span', { text: t(why) })),
      h('span', { class: st[k] ? 'okl' : 'nol', text: t(st[k] ? 'bgAllowed' : 'permMissing') }))));
    const left = items.filter(([k]) => !st[k]);
    go.disabled = busy || !left.length; go.hidden = !left.length;
    note.textContent = left.length ? t('permAllNote') : t('permAllDone');
    if (!left.length) renderPermBar();
    return { st, left };
  };
  go.onclick = async () => {
    if (busy) return; busy = true; go.disabled = true;
    try { await askAllPerms(draw, () => !!document.getElementById('permall')); } finally { busy = false; await draw(); }
  };
  dialog('perms', t('permAllT'), [h('p', { text: t('permAllIntro') }), list, note, go]);
  await draw();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) renderPermBar(); });

// sending again a message that failed (or a file this device cancelled); a file read from disk and not kept must be picked again
async function resend(m) {
  const r = await core.retry(m.id);
  if (r === 'nofile') toast(t('resendPick'));
}

// Android: the pop-ups over other apps carry the app's colours, the person's picture and the reading direction
async function avatarPng(id) {
  if (!id) return null;
  const src = id === core.myId ? avatarUrl(core.profile.avatar, id) : id.startsWith('g:') ? null : avatarUrl((core.contacts.get(id) || {}).avatar, id);
  if (!src) return null;
  const img = new Image();
  img.src = src;
  await img.decode();
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), k = Math.max(128 / img.naturalWidth, 128 / img.naturalHeight) || 1, w = img.naturalWidth * k, hh = img.naturalHeight * k;
  g.drawImage(img, (128 - w) / 2, (128 - hh) / 2, w, hh);
  return c.toDataURL('image/png');
}
window.__sharikLook = async o => {
  const cs = getComputedStyle(document.documentElement), v = n => cs.getPropertyValue(n).trim();
  let avatar = null;
  try { avatar = await avatarPng(o.who); } catch (e) {}
  return { ...o, avatar, rtl: document.documentElement.dir === 'rtl',
    colors: { bg: v('--panel'), fg: v('--text'), muted: v('--muted'), accent: v('--accent'), line: v('--line') } };
};

// Android: a pop-up's buttons (an invitation's "play" / "later", a message's "open")
window.__sharikAct = a => {
  a = String(a || '');
  if (a === 'game:accept') { const s = games.s; if (s && (s.step === 'invited' || s.step === 'ginvited')) unlocked(() => games.accept()); return true; }
  if (a === 'game:decline') { const s = games.s; if (s && (s.step === 'invited' || s.step === 'ginvited')) games.decline(); return true; }
  if (/^file:[0-9a-f]{24}$/.test(a)) { if (!core || !core.myId) return false; const mid = a.slice(5); unlocked(() => sealedFromOutside(mid)); return true; }
  if (a.startsWith('open:')) { const id = a.slice(5); unlocked(() => { if (core.contacts.has(id) || core.groups.has(id)) openChat(id); }); return true; }
  return false;
};

// Android: a reply written in a message notification (2.5.2) → the word the notification shows then ('' when not sent)
window.__sharikReply = (chat, text) => {
  chat = String(chat || ''); text = String(text || '').trim().slice(0, 4000);
  if (!text || lock.on || !(core.contacts.has(chat) || core.groups.has(chat)) || !canCompose(chat)) return '';
  core.sendText(chat, text);
  markRead(chat);
  return t('replySent');
};

// Android: the answer / decline buttons of the call notification; a computer: its small ringing window (also: silence)
window.__sharikCall = action => {
  const c = calls && calls.call;
  // from the notification of a call going on
  if (c && action === 'hangup') { calls.hangup(); return true; }
  if (c && action === 'mute') { calls.toggleMute(); return true; }
  if (!c || c.dir !== 'in' || c.step !== 'ringing') return false;
  if (action === 'silence') { sounds.stop('call'); return true; }
  if (action === 'decline') calls.decline();
  else unlocked(() => calls.accept(action === 'acceptVideo'), true);
  return true;
};

let ringingFor = null;
/** The voice cleaning switch on the call screens (2.1.1): lit while it cleans (the level chosen in Settings → Sounds). */
function cleanBtn(btn, toggle, id, busy) {
  const on = voiceClean() !== 'off';
  const b = btn(on ? 'on' : '', 'clean', on ? t('cleanOn') : t('cleanOff'), toggle, id);
  const el = b.querySelector('button'); el.setAttribute('aria-pressed', String(on)); if (busy) el.disabled = true;
  return b;
}

/** A call-end sound waiting for its moment (the call let go); taken once. */
function endNow() { const w = !!ui.endTone; ui.endTone = false; return w; }

function renderCall(c) {
  const el = $('#call');
  document.body.classList.remove('callsmall');
  // the ringtone sounds only while a call is coming in
  const ringNow = !!(c && c.dir === 'in' && c.step === 'ringing');
  if (ringNow && ringingFor !== c.cid) { ringingFor = c.cid; sounds.play('call'); }
  if (!ringNow && ringingFor) { ringingFor = null; sounds.stop('call'); }
  // calling out: the caller hears the other side ring
  sounds.ringback(!!(c && c.dir === 'out' && (c.step === 'calling' || c.step === 'ringing')));
  clearInterval(renderCall.timer);
  frontLight(!!(c && c.light && c.facing === 'user' && c.cam));
  if (!c) { clear(el); ui.pip = null; ui.callMin = false; if (gcalls && gcalls.call) renderGroupCall(gcalls._last); return; }
  if (!ui.pip || ui.pip.cid !== c.cid) ui.pip = { cid: c.cid, swapped: false, corner: document.documentElement.dir === 'rtl' ? 'tl' : 'tr' };
  if (ui.callMin && c.step !== 'ringing') { callPill(el, core.displayName(c.peer), c, () => calls.hangup(), () => { ui.callMin = false; calls._state(); }); return; }

  const name = core.displayName(c.peer);
  const status = { waking: t('callWaking'), calling: t('calling'), ringing: c.dir === 'in' ? (c.video ? t('incomingVideo') : t('incomingVoice')) : t('ringing'), connecting: t('connecting'), live: '' }[c.step] || '';
  const ringingIn = c.dir === 'in' && c.step === 'ringing';
  const screen = h('div', { class: 'callscreen' + (c.video ? ' video' : '') + (c.step === 'live' ? ' live' : '') });

  if (c.video && !ringingIn) {
    // two views: the big one fills the screen, the small one can be moved, and a tap swaps them
    const remote = { v: h('video', { class: 'remote', autoplay: true, playsinline: true }), on: c.remoteCam, who: c.peer };
    const local = { v: h('video', { class: 'local' + (c.facing === 'user' ? ' mirror' : ''), autoplay: true, playsinline: true, muted: true }), on: c.cam, who: core.myId };
    const [bigV, smallV] = ui.pip.swapped ? [local, remote] : [remote, local];
    const tile = (x, cls) => h('div', { class: 'tile ' + cls + (x.on ? '' : ' novid') }, x.v, h('div', { class: 'novid-av' }, avatar(x.who, cls === 'big' ? 'xl' : 'md')));
    const pip = tile(smallV, 'pip ' + ui.pip.corner);
    pip.title = t('swapViews');
    dragPip(pip);
    screen.append(tile(bigV, 'big'), pip);
  } else {
    screen.append(h('audio', { class: 'remote', autoplay: true }));
  }

  // video call in progress: name and time at the top; the picture (when there is no video) is in the big view
  const showWho = !(c.video && !ringingIn);
  screen.append(h('div', { class: 'who' + (showWho ? '' : ' small') },
    showWho ? h('div', { class: c.step === 'live' ? '' : 'ring' }, avatar(c.peer, 'xl')) : null,
    h('b', { text: name }), h('span', { id: 'callstatus', text: status })));

  const btn = (cls, ic, label, onclick, id) => h('div', { class: 'cb' }, h('button', { class: cls, title: label, 'aria-label': label, id, onclick }, icon(ic)), h('span', { class: 'lbl', text: label }));
  const ctl = h('div', { class: 'callctl' });
  if (ringingIn) {
    ctl.append(btn('end', 'hangup', t('decline'), () => calls.decline(), 'calldecline'));
    if (c.video) {
      ctl.append(btn('ok', 'phone', t('answerVoice'), () => unlocked(() => calls.accept(false), true), 'callaccept'),
        btn('ok', 'video', t('answerVideo'), () => unlocked(() => calls.accept(true), true), 'callacceptvideo'));
    } else ctl.append(btn('ok', 'phone', t('accept'), () => unlocked(() => calls.accept(true), true), 'callaccept'));
  } else {
    ctl.append(btn(c.muted ? 'off' : '', c.muted ? 'micOff' : 'mic', c.muted ? t('unmute') : t('mute'), () => calls.toggleMute(), 'callmute'));
    ctl.append(cleanBtn(btn, () => calls.toggleClean(), 'callclean', c.busyClean));
    if (c.video) ctl.append(btn(c.cam ? '' : 'off', c.cam ? 'video' : 'camOff', c.cam ? t('camOff') : t('camOn'), () => calls.toggleCam(), 'callcam'));
    if (c.video && c.canSwitch) ctl.append(btn('', 'camSwitch', t('switchCam'), () => calls.switchCam(), 'callswitch'));
    if (c.video && c.cam) ctl.append(btn(c.light ? 'on' : '', 'bulb', c.light ? t('lightOff') : t('lightOn'), () => calls.toggleLight(), 'calllight'));
    if (native.callAudio) ctl.append(outButton(c, calls, btn, 'callspeaker'));
    // play while talking: the call becomes the small bar and the games open for the same person
    ctl.append(btn('', 'gamepad', t('callPlay'), () => unlocked(() => playInCall(c.peer, () => calls._state())), 'callplay'));
    ctl.append(btn('', 'minus', t('callMinimize'), () => unlocked(() => { ui.callMin = true; calls._state(); }), 'callmin'));
    ctl.append(btn('end', 'hangup', t('hangup'), () => calls.hangup(), 'callend'));
  }
  screen.append(ctl);
  if (c.video && !ringingIn) { if (c.muted) screen.append(h('i', { class: 'mutedmark', title: t('unmute') }, icon('micOff'))); autoHideCtl(screen, ctl, c.cid + c.step); }
  clear(el).append(screen);

  const cur = calls.call;
  if (cur && cur.local) { const v = el.querySelector('video.local'); if (v) { v.muted = true; v.srcObject = cur.local; } }   // never play our own microphone
  if (cur && cur.remote) attachRemote(cur.remote);
  if (c.step === 'live') renderCall.timer = setInterval(() => { const s = $('#callstatus'); if (s && calls.call && calls.call.since) s.textContent = duration((Date.now() - calls.call.since) / 1000); }, 1000);
}
function playInCall(chat, redraw) {
  ui.callMin = true; redraw();
  if (ui.chat !== chat) openChat(chat);
  if (games.s) { gui.render(); return; }
  gui.pick(chat, dialog, closeDialog);
}

/**
 * A video call's buttons (and the name) leave the picture free: they go a few seconds after the last touch and come
 * back with a tap anywhere, a mouse move or a key. They stay while a call is coming in. A tap also sends them away.
 */
const CTL_MS = 4500;
function autoHideCtl(screen, ctl, key) {
  const st = ui.ctl && ui.ctl.key === key ? ui.ctl : (ui.ctl = { key, until: Date.now() + CTL_MS });   // redrawn for another reason: they stay as they were
  st.screen = screen; st.ctl = ctl;
  const paint = () => {
    if (ui.ctl !== st || !st.screen.isConnected) { clearInterval(st.timer); return; }
    const off = Date.now() >= st.until;
    if (!off) st.screen.style.setProperty('--ctlh', st.ctl.offsetHeight + 'px');       // the small view sits above them
    st.screen.classList.toggle('bare', off);
    st.ctl.inert = off;
  };
  const wake = () => { st.until = Date.now() + CTL_MS; paint(); };
  // a mouse that really moved: Chromium also says "moved" for a still one whenever what is under it changes (the clock, every second)
  screen.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    const at = e.screenX + ',' + e.screenY, was = st.mouse;
    st.mouse = at; if (was && was !== at) wake();
  });
  screen.addEventListener('click', e => {
    if (e.target.closest('.pip')) return;                       // the small view has its own tap: it swaps the two
    if (e.target.closest('button')) { wake(); return; }
    // with a mouse, moving already brought them; a finger's tap shows them, and the next one hides them
    if (e.pointerType !== 'mouse' && Date.now() < st.until) { st.until = 0; paint(); } else wake();
  });
  if (!ui.ctlKeys) { ui.ctlKeys = true; document.addEventListener('keydown', () => { const c = ui.ctl; if (c && c.screen.isConnected) { c.until = Date.now() + CTL_MS; c.paint(); } }); }
  st.paint = paint;
  clearInterval(st.timer); st.timer = setInterval(paint, 250);
  requestAnimationFrame(paint);
}

/** The front camera's light: a white frame around the screen and the screen at full brightness. */
function frontLight(on) {
  document.body.classList.toggle('frontlight', on);
  if (on !== !!ui.frontLight) { ui.frontLight = on; if (native.screenLight) native.screenLight(on); }
}

/**
 * A call made small (to play or chat meanwhile): a pill at the top; the sound goes on in a hidden element. It is moved by
 * its grip wherever it hides nothing, and folded to a small round button; both are kept on this device.
 */
const PILL = 'sharik.callPill';
function pillPlace() { try { const o = JSON.parse(localStorage.getItem(PILL)) || {}; return { x: Number.isFinite(o.x) ? o.x : null, y: Number.isFinite(o.y) ? o.y : null, fold: o.fold === true }; } catch (e) { return { x: null, y: null, fold: false }; } }
function pillKeep(o) { localStorage.setItem(PILL, JSON.stringify({ x: o.x === null ? null : Math.round(o.x * 1000) / 1000, y: o.y === null ? null : Math.round(o.y * 1000) / 1000, fold: !!o.fold })); }
/** Put where it was left (as parts of the screen, so a turned phone keeps it in sight), always wholly on the screen. */
function pillPut(pill) {
  const o = pillPlace();
  pill.classList.toggle('folded', o.fold);
  if (o.x === null) { pill.classList.remove('placed'); pill.style.left = pill.style.top = ''; return; }
  const r = pill.getBoundingClientRect();
  pill.classList.add('placed');
  pill.style.left = Math.max(4, Math.min(innerWidth - r.width - 4, o.x * innerWidth)) + 'px';
  pill.style.top = Math.max(4, Math.min(innerHeight - r.height - 4, o.y * innerHeight)) + 'px';
}
function pillDrag(pill, grip) {
  grip.addEventListener('pointerdown', e => {
    if (e.button) return;
    e.preventDefault(); e.stopPropagation();
    const r = pill.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top, id = e.pointerId;
    let moved = false;
    try { grip.setPointerCapture(id); } catch (x) {}
    const mv = ev => {
      if (ev.pointerId !== id) return;
      if (!moved && Math.abs(ev.clientX - e.clientX) + Math.abs(ev.clientY - e.clientY) < 6) return;
      moved = true; pill.classList.add('placed', 'moving');
      const w = pill.offsetWidth, hh = pill.offsetHeight;
      pill.style.left = Math.max(4, Math.min(innerWidth - w - 4, ev.clientX - dx)) + 'px';
      pill.style.top = Math.max(4, Math.min(innerHeight - hh - 4, ev.clientY - dy)) + 'px';
    };
    const up = ev => {
      if (ev.pointerId !== id) return;
      grip.removeEventListener('pointermove', mv); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up);
      pill.classList.remove('moving');
      if (moved) { const q = pill.getBoundingClientRect(); pillKeep({ ...pillPlace(), x: q.left / innerWidth, y: q.top / innerHeight }); grip.dataset.moved = String(Date.now()); }
    };
    grip.addEventListener('pointermove', mv); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
  });
}
window.addEventListener('resize', () => { const p = $('#callpill'); if (p) pillPut(p); });
function callPill(el, name, c, hang, open) {
  const fold = on => { pillKeep({ ...pillPlace(), fold: on }); pillPut(pill); };
  // folded: one small round button, moved by itself, opened again by a tap
  const dot = h('button', { class: 'cpdot', id: 'cpdot', type: 'button', title: t('callUnfold'), 'aria-label': t('callUnfold'), onclick: () => { if (Date.now() - Number(dot.dataset.moved || 0) < 400) return; fold(false); } }, icon(c.video ? 'video' : 'phone'));
  const grip = h('span', { class: 'cpgrip', id: 'cpgrip', title: t('callMove'), 'aria-hidden': 'true' }, h('i'), h('i'), h('i'));
  const pill = h('div', { class: 'callpill', id: 'callpill' }, grip, dot,
    h('button', { class: 'cpopen', onclick: open, title: t('callOpen') }, icon(c.video ? 'video' : 'phone'), h('b', { dir: 'auto', text: name }), h('span', { id: 'callstatus', text: c.since ? duration((Date.now() - c.since) / 1000) : t('connecting') })),
    h('button', { class: 'iconbtn' + (c.muted ? ' off' : ''), title: c.muted ? t('unmute') : t('mute'), onclick: () => c.grp ? gcalls.toggleMute() : calls.toggleMute() }, icon(c.muted ? 'micOff' : 'mic')),
    h('button', { class: 'iconbtn end', title: t('hangup'), onclick: hang }, icon('hangup')),
    h('button', { class: 'iconbtn cpfold', id: 'cpfold', type: 'button', title: t('callFold'), 'aria-label': t('callFold'), onclick: () => fold(true) }, icon('minus')));
  if (!c.grp) pill.append(h('audio', { class: 'remote', autoplay: true }));
  clear(el).append(pill);
  pillDrag(pill, grip); pillDrag(pill, dot); pillPut(pill);
  document.body.classList.add('callsmall');
  if (!c.grp) { const cur = calls.call; if (cur && cur.remote) attachRemote(cur.remote); }
  else for (const p of c.peers) { const a = h('audio', { autoplay: true }); a.srcObject = p.stream; pill.append(a); }
  renderCall.timer = setInterval(() => { const s = $('#callstatus'); const since = c.grp ? (gcalls.call && gcalls.call.since) : (calls.call && calls.call.since); if (s && since) s.textContent = duration((Date.now() - since) / 1000); }, 1000);
}

// ------------------------------------------------------------------ group calls
/**
 * A group call (2.4.0): the caller picks whom to ring; a call already going on in the group is asked to join instead.
 * Only members on the same network can be in it (a group call does not cross the internet or Bluetooth): the others
 * are listed, greyed, with why.
 */
async function startGroupCall(gid, video = false) {
  if (calls.call || gcalls.call) { toast(t('gameBusy')); return; }
  const g = core.groups.get(gid);
  if (!g || g.closed || g.removed) return;
  if (gcalls.running(gid)) { askGroupCall(gid); return; }
  const reach = gcalls.reach(gid), far = gcalls._members(gid).filter(id => core.isOnline(id) && !reach.includes(id));
  if (!reach.length) { toast(t(far.length ? 'gcallFarAll' : 'noneOnlineCall'), 5000); return; }
  const picked = new Set();
  const go = h('button', { class: 'btn primary', id: 'gcallgo', disabled: true, onclick: async () => {
    closeDialog();
    const r = await gcalls.start(gid, video, [...picked]);
    if (r === 'offline') toast(t('noneOnlineCall')); else if (r === 'busy') toast(t('gameBusy')); else if (r === 'running') askGroupCall(gid);
  } }, icon(video ? 'video' : 'phone'), t('gcallRing'));
  const boxes = reach.map(id => h('label', { class: 'pick' }, h('input', { type: 'checkbox', value: id, onchange: e => { if (e.target.checked) picked.add(id); else picked.delete(id); sync(); } }), avatar(id, 'sm'), h('span', { dir: 'auto', text: core.displayName(id) })));
  const all = h('button', { class: 'btn', id: 'gcallall', onclick: () => { const on = picked.size < reach.length; for (const b of boxes) { const i = b.querySelector('input'); i.checked = on; if (on) picked.add(i.value); else picked.delete(i.value); } sync(); } }, t('pickAll'));
  const sync = () => { go.disabled = !picked.size; all.textContent = picked.size < reach.length ? t('pickAll') : t('pickNone'); go.lastChild.textContent = picked.size ? t('gcallRingN', picked.size) : t('gcallRing'); };
  dialog('gcallpick', t(video ? 'groupVideoCall' : 'groupCall'), [
    h('p', { class: 'muted', text: t('gcallPickHint') }), all, h('div', { class: 'section', id: 'gcallpicks' }, boxes),
    far.length ? h('div', { class: 'section' }, h('p', { class: 'hint', text: t('gcallFar') }), far.map(id => h('div', { class: 'pick off' }, avatar(id, 'sm'), h('span', { dir: 'auto', text: core.displayName(id) })))) : null,
  ], [go]);
}
/** Ask to join the call going on in a group. */
function askGroupCall(gid) {
  const a = gcalls.running(gid); if (!a) return;
  const names = a.who.map(id => core.displayName(id)).join('، ');
  ask(t('gcallJoinAsk', names), { ok: t('gcallAsk') }).then(yes => {
    if (!yes) return;
    const r = gcalls.askJoin(gid);
    if (r !== 'ok') toast(t({ busy: 'gameBusy', offline: 'gcallOver', noone: 'gcallNoOne', far: 'gcallFarAll' }[r] || 'gcallOver'), 5000);
  });
}
/** The bar of a group's chat: a call going on, who is in it, and a button to ask to join (or the asking going on). */
/** A game going on in the group, this device not in it: who plays, and a button to watch (and book a turn there). */
function gameBar(gid) {
  const a = games.goingIn(gid);
  if (!a) return null;
  return h('div', { class: 'gcbar game', id: 'ggbar' }, icon('gamepad'), h('span', { dir: 'auto', text: t('gameOn', a.who.map(id => core.displayName(id)).join(' × ')) }),
    h('button', { class: 'btn primary', id: 'ggbarwatch', onclick: () => {
      const r = games.watch(gid);
      if (r === 'busy') toast(t('gameBusyHere'));
      else if (r !== 'ok') { toast(t('gameOver')); renderHead(); }
    } }, icon('eye'), t('gameWatch')));
}

function gcallBar(gid) {
  const a = gcalls.running(gid);
  if (!a) return null;
  const asking = gcalls.asking && gcalls.asking.grp === gid;
  return h('div', { class: 'gcbar', id: 'gcbar' }, icon('phone'), h('span', { dir: 'auto', text: t('gcallOn', a.who.map(id => core.displayName(id)).join('، ')) }),
    asking ? h('button', { class: 'btn', id: 'gcbarcancel', onclick: () => gcalls.cancelAsk() }, h('i', { class: 'spinner' }), t('gcallAsking'))
      : h('button', { class: 'btn primary', id: 'gcbarjoin', onclick: () => askGroupCall(gid) }, t('gcallAsk')));
}

function renderGroupCall(c) {
  const el = $('#call');
  document.body.classList.remove('callsmall');
  clearInterval(renderCall.timer);
  frontLight(!!(c && c.light && c.facing === 'user' && c.cam));
  const ringNow = !!(c && c.step === 'ringing');
  if (ringNow && ringingFor !== c.cid) { ringingFor = c.cid; sounds.play('call'); }
  if (!ringNow && ringingFor && (!c || ringingFor === c.cid)) { ringingFor = null; sounds.stop('call'); }
  if (!c) { if (!calls.call) { clear(el); ui.callMin = false; } return; }
  const g = core.groups.get(c.grp), gname = g ? g.name : '';
  if (ui.callMin && c.step === 'live') { callPill(el, gname, { ...c, grp: c.grp }, () => gcalls.hangup(), () => { ui.callMin = false; renderGroupCall(gcalls._last); }); return; }
  const screen = h('div', { class: 'callscreen group' + (c.step === 'live' ? ' live' : '') });
  const btn = (cls, ic, label, onclick, id) => h('div', { class: 'cb' }, h('button', { class: cls, title: label, 'aria-label': label, id, onclick }, icon(ic)), h('span', { class: 'lbl', text: label }));
  const ctl = h('div', { class: 'callctl' });
  if (c.step === 'ringing') {
    screen.append(h('div', { class: 'who' }, h('div', { class: 'ring' }, avatar(c.grp, 'xl')), h('b', { dir: 'auto', text: gname }), h('span', { text: t(gcalls.call && gcalls.call.video ? 'groupVideoFrom' : 'groupCallFrom', core.displayName(c.from)) })));
    ctl.append(btn('end', 'hangup', t('decline'), () => gcalls.decline(), 'gcalldecline'), btn('ok', 'phone', t('join'), () => unlocked(() => gcalls.join(c.grp, c.cid), true), 'gcalljoin'));
  } else {
    // one tile per person: their camera when it is on, their picture otherwise; mine is the first
    const tiles = [h('div', { class: 'tile me' + (c.cam ? '' : ' novid') }, h('video', { class: 'local' + (c.facing === 'user' ? ' mirror' : ''), autoplay: true, playsinline: true, muted: true }), h('div', { class: 'novid-av' }, avatar(core.myId, 'md')), h('span', { class: 'tn', text: t('you') }))];
    for (const p of c.peers) tiles.push(h('div', { class: 'tile' + (p.cam ? '' : ' novid') + (p.state === 'connected' ? '' : ' wait'), 'data-peer': p.id }, h('video', { autoplay: true, playsinline: true }), h('div', { class: 'novid-av' }, avatar(p.id, 'md')), h('span', { class: 'tn', dir: 'auto', text: core.displayName(p.id) })));
    const grid = h('div', { class: 'gcgrid n' + Math.min(tiles.length, 9) }, tiles);
    screen.append(h('div', { class: 'who small' }, h('b', { dir: 'auto', text: gname }), h('span', { id: 'callstatus', text: c.peers.length ? '' : t('gcallWaiting') })), grid);
    // those asking to join, for whoever may let them in
    if ((c.asks || []).length) screen.append(h('div', { class: 'gcasks', id: 'gcasks' }, c.asks.map(id => h('div', { class: 'gcask', 'data-ask': id }, avatar(id, 'sm'),
      h('span', { dir: 'auto', text: t('gcallWantsIn', core.displayName(id)) }),
      h('button', { class: 'btn', 'data-refuse': id, onclick: () => gcalls.answerAsk(id, false) }, t('gcallRefuse')),
      h('button', { class: 'btn primary', 'data-let': id, onclick: () => gcalls.answerAsk(id, true) }, t('gcallLet'))))));
    ctl.append(btn(c.muted ? 'off' : '', c.muted ? 'micOff' : 'mic', c.muted ? t('unmute') : t('mute'), () => gcalls.toggleMute(), 'gcallmute'),
      btn(c.cam ? '' : 'off', c.cam ? 'video' : 'camOff', c.cam ? t('camOff') : t('camOn'), () => gcalls.toggleCam(), 'gcallcam'),
      cleanBtn(btn, () => gcalls.toggleClean(), 'gcallclean', c.busyClean));
    if (c.cam) ctl.append(btn('', 'camSwitch', t('switchCam'), () => gcalls.switchCam(), 'gcallswitch'), btn(c.light ? 'on' : '', 'bulb', c.light ? t('lightOff') : t('lightOn'), () => gcalls.toggleLight(), 'gcalllight'));
    if (native.callAudio) ctl.append(outButton(c, gcalls, btn, 'gcallspeaker'));
    ctl.append(btn('', 'gamepad', t('callPlay'), () => unlocked(() => playInCall(c.grp, () => renderGroupCall(gcalls._last))), 'gcallplay'),
      btn('', 'minus', t('callMinimize'), () => unlocked(() => { ui.callMin = true; renderGroupCall(gcalls._last); }), 'gcallmin'), btn('end', 'hangup', t('hangup'), () => gcalls.hangup(), 'gcallend'));
  }
  screen.append(ctl);
  // with a camera on in the group's call; a call of voices only keeps its buttons
  if (c.step !== 'ringing' && (c.cam || c.peers.some(p => p.cam))) { if (c.muted) screen.append(h('i', { class: 'mutedmark', title: t('unmute') }, icon('micOff'))); autoHideCtl(screen, ctl, c.cid + c.step); }
  clear(el).append(screen);
  const cur = gcalls.call;
  if (cur && cur.local) { const v = el.querySelector('video.local'); if (v) v.srcObject = cur.local; }
  for (const p of c.peers) { const v = el.querySelector(`[data-peer="${p.id}"] video`); if (v && p.stream) { v.srcObject = p.stream; v.play().catch(() => {}); } }
  if (c.step === 'live') renderCall.timer = setInterval(() => { const s = $('#callstatus'); if (s && gcalls.call && gcalls.call.since && gcalls.call.peers.size) s.textContent = duration((Date.now() - gcalls.call.since) / 1000); }, 1000);
}

function attachRemote(s) { const m = $('#call .remote'); if (m && m.srcObject !== s) { m.srcObject = s; m.play && m.play().catch(() => {}); } }

/** The small view: drag it anywhere (it settles in the nearest corner); a tap without moving swaps the two views. */
function dragPip(pip) {
  let id = null, sx = 0, sy = 0, ox = 0, oy = 0, moved = false;
  pip.addEventListener('pointerdown', e => {
    id = e.pointerId; pip.setPointerCapture(id);
    const r = pip.getBoundingClientRect(); sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top; moved = false;
  });
  pip.addEventListener('pointermove', e => {
    if (e.pointerId !== id) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (!moved && Math.hypot(dx, dy) < 8) return;
    moved = true;
    pip.classList.add('drag');
    const r = pip.getBoundingClientRect();
    pip.style.left = Math.max(0, Math.min(innerWidth - r.width, ox + dx)) + 'px';
    pip.style.top = Math.max(0, Math.min(innerHeight - r.height, oy + dy)) + 'px';
  });
  const up = e => {
    if (e.pointerId !== id) return;
    id = null;
    if (!moved) { ui.pip.swapped = !ui.pip.swapped; calls._state(); return; }
    const r = pip.getBoundingClientRect();
    const corner = (r.top + r.height / 2 < innerHeight / 2 ? 't' : 'b') + (r.left + r.width / 2 < innerWidth / 2 ? 'l' : 'r');
    ui.pip.corner = corner;
    pip.classList.remove('drag', 'tl', 'tr', 'bl', 'br');
    pip.style.left = pip.style.top = '';
    pip.classList.add(corner);
  };
  pip.addEventListener('pointerup', up);
  pip.addEventListener('pointercancel', up);
}

boot();
