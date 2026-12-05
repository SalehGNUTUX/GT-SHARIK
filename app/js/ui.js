// The messenger interface. Only DOM calls and textContent: nothing a peer sends is ever parsed as HTML.
import { Core } from './core.js';
import { Calls } from './calls.js';
import { GroupCalls } from './gcalls.js';
import { Games } from './games.js';
import { initGameUi } from './game-ui.js';
import * as S from './store.js';
import { emojiPanel, onlyEmojis, bigEmojis } from './emoji.js';
import { t, getLang, setLang, applyDir, size, time, day, shortWhen, duration, SHARE_TEXT, SITE, REPO } from './i18n.js';
import { icon } from './icons.js';
import * as sounds from './sounds.js';
import { avatarUrl, builtin, AVATAR_COUNT, photoFromFile } from './avatars.js';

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
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}
const $ = s => document.querySelector(s);
const clear = el => { while (el.firstChild) el.firstChild.remove(); return el; };
const put = (el, ...kids) => { for (const k of kids.flat()) if (k != null && k !== false) el.append(k); return el; };

const native = window.sharikNative;
let core, calls, gcalls, games, gui;
const ui = { chat: null, filter: '', typing: new Map(), urls: new Map(), rec: null, dialog: null };

// ------------------------------------------------------------------ start
async function boot() {
  applyDir();
  if (window.top !== window) { document.body.textContent = 'GT-SHARIK'; return; }
  if (!native) { $('#root').append(h('div', { class: 'onboard' }, h('div', { class: 'card center' }, h('img', { class: 'logo', src: 'logo.png', alt: '' }), h('p', { text: t('noNative') })))); return; }
  sounds.initSounds(native);
  if (native.lang) native.lang(getLang());
  core = new Core(native);
  await core.init();
  calls = new Calls(core);
  gcalls = new GroupCalls(core);
  games = new Games(core);
  gui = initGameUi({ core, games, h, icon, avatar, toast, sounds, native, getLang, clear, show, listen, S, startCall: (id, v) => startCall(id, v), startGroupCall: id => startGroupCall(id), inCall: () => !!((calls && calls.call) || (gcalls && gcalls.call)) });
  if (core.info.debug) window.__sharik = { core, calls, gcalls, games, S, sounds };
  // Android calls this every few seconds: with the screen off the page's own timers are slowed down a lot
  window.__sharikTick = () => { core._tick(); return 1; };
  wire();
  if (!core.profile) onboarding(); else render();
  if (native.shareIn) { native.shareIn.onArrive(() => takeShare()); takeShare(); }
  setTimeout(() => autoCheck(), 8000);
  setInterval(() => autoCheck(), 6 * 3600 * 1000);
}

function wire() {
  core.on('contacts', () => { renderList(); if (ui.chat) renderHead(); });
  core.on('nearby', () => { renderList(); if (ui.dialog === 'add') renderAddList(); });
  core.on('presence', id => { renderList(); if (ui.chat === id) { renderHead(); renderComposer(); } });
  core.on('message', (m, notify) => onMessage(m, notify));
  core.on('deleted', m => { const el = document.getElementById('m-' + m.id); if (el) el.remove(); renderList(); });
  core.on('cleared', chat => { if (ui.chat === chat) renderMessages(); renderList(); });
  core.on('unread', () => { renderList(); updateTitle(); });
  core.on('progress', (id, p) => { const el = document.querySelector(`#m-${id} .prog i`); if (el) el.style.width = Math.round(p * 100) + '%'; });
  core.on('typing', (chat, from) => {
    ui.typing.set(chat, { from, until: Date.now() + 5000 });
    renderList(); if (ui.chat === chat) renderTyping();
    setTimeout(() => { renderList(); if (ui.chat === chat) renderTyping(); }, 5100);
  });
  core.on('pair', p => pairDialog(p));
  core.on('refused', (chat, why) => toast(refusedText(why)));
  calls.on('state', c => {
    renderCall(c);
    if (games.s && !!c !== !!ui.hadCall) { ui.hadCall = !!c; gui.render(); }
    // phones: the earpiece in voice calls, the speaker in video calls, or as the user switches it
    if (native.callAudio) {
      const live = !!(c && c.step !== 'ringing'), sp = !!(c && c.speaker), was = ui.callAudio || {};
      if (live !== !!was.live || (live && sp !== was.sp)) { ui.callAudio = { live, sp }; native.callAudio(live, sp); }
    }
    if (native.callUi) native.callUi(c ? { cid: c.cid, step: c.step, dir: c.dir, video: c.video } : null);
  });
  calls.on('notice', n => toast(t(n === 'no-cam' ? 'noCam' : n === 'no-torch' ? 'noTorch' : 'noMic')));
  gcalls.isBusy = () => !!calls.call;
  // a game comes during a call (an invitation, or it starts): the call becomes its small bar, once per game
  games.on('state', s => {
    if (!s || ui.callMinFor === s.gid || ui.callMin) return;
    const live = (calls.call && calls.call.step === 'live') || (gcalls.call && gcalls.call.step === 'live');
    if (!live || !['invited', 'ginvited', 'lobby', 'playing'].includes(s.step)) return;
    ui.callMinFor = s.gid; ui.callMin = true;
    if (calls.call) calls._state(); else renderGroupCall(gcalls._last);
  });
  gcalls.on('state', c => {
    gcalls._last = c;
    if (games.s && !!c !== !!ui.hadGCall) { ui.hadGCall = !!c; gui.render(); }
    if (!calls.call) renderGroupCall(c);
    if (native.callAudio && !calls.call) {
      const live = !!(c && c.step === 'live'), sp = !!(c && c.speaker), was = ui.callAudio || {};
      if (live !== !!was.live || (live && sp !== was.sp)) { ui.callAudio = { live, sp }; native.callAudio(live, sp); }
    }
    if (ui.chat && core.groups.has(ui.chat)) renderHead();
  });
  gcalls.on('notice', n => toast(t(n === 'no-cam' ? 'noCam' : n === 'no-torch' ? 'noTorch' : 'noMic')));
  gcalls.on('incoming', c => { const g = core.groups.get(c.grp); native.attention(t('brand'), t('groupCallFrom', core.displayName(c.from)) + (g ? ' — ' + g.name : ''), 'call'); native.focus && native.focus(); });
  gcalls.on('activity', gid => { if (ui.chat === gid) renderHead(); });
  calls.on('local', s => { const v = $('#call video.local'); if (v) { v.muted = true; v.srcObject = s; } });
  calls.on('remote', s => attachRemote(s));
  calls.on('incoming', c => {
    const who = core.displayName(c.peer);
    if (native.incomingCall) native.incomingCall({ cid: c.cid, name: who, video: c.video, labels: { answer: c.video ? t('answerVoice') : t('accept'), video: t('answerVideo'), decline: t('decline'), title: c.video ? t('incomingVideo') : t('incomingVoice') } });
    else native.attention(t('brand'), t('notifCall', who), 'call');
    native.focus && native.focus();
  });
  window.addEventListener('focus', () => { if (ui.chat) core.markRead(ui.chat); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && ui.chat) core.markRead(ui.chat); });
  document.addEventListener('click', () => closeMenu());
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const lb = $('.lightbox');
    if (!ui.dialog && !$('#menu') && !lb) { gui.back(); return; }   // nothing else open: make the game window small
    closeMenu(); closeDialog(); if (lb) lb.remove();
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
  } }, t('start'));
  clear($('#root')).append(h('div', { class: 'onboard' }, h('div', { class: 'card' },
    h('img', { class: 'logo', src: 'logo.png', alt: '' }),
    h('h1', { text: t('welcomeTitle') }), h('p', { text: t('welcomeText') }),
    h('label', { class: 'field' }, h('span', { text: t('yourName') }), name),
    h('div', { class: 'field' }, h('span', { text: t('pickAvatar') }), grid),
    h('div', { class: 'section' }, go),
    h('p', { class: 'lockline' }, icon('lock'), t('privacyText')),
  )));
  name.addEventListener('keydown', e => { if (e.key === 'Enter') go.click(); });
  name.focus();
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
        h('div', { id: 'nearby' }),
        h('div', { class: 'list', id: 'list' })),
      h('main', { class: 'main', id: 'main' }))));
  renderMe(); renderList();
  if (ui.chat) openChat(ui.chat); else renderWelcome();
}

function topBar() {
  const dark = document.documentElement.dataset.theme !== 'light';
  return h('header', { class: 'bar' },
    h('img', { class: 'logo', src: 'mark.png', alt: '' }),
    h('div', { class: 'title' }, t('brand'), h('small', { text: 'GT-SHARIK' })),
    h('div', { class: 'grow' }),
    h('button', { class: 'chip', title: t('tipLang'), onclick: () => { setLang(getLang() === 'ar' ? 'en' : 'ar'); render(); } }, icon('translate'), h('span', { class: 'txt', text: t('lang') })),
    h('button', { class: 'chip', title: t('tipTheme'), onclick: () => { setTheme(dark ? 'light' : 'dark'); render(); } }, icon(dark ? 'sun' : 'moon'), h('span', { class: 'txt', text: dark ? t('themeLight') : t('themeDark') })),
    h('button', { class: 'chip', title: t('tipSettings'), onclick: () => settingsDialog() }, icon('gear')));
}
function setTheme(th) { document.documentElement.dataset.theme = th; localStorage.setItem('sharik.theme', th); }

function avatar(id, cls = '') {
  const isGroup = id && id.startsWith('g:');
  const wrap = h('div', { class: 'av ' + cls + (isGroup ? ' group' : '') });
  if (isGroup) wrap.append(h('div', { class: 'gav' }, icon('users')));
  else if (id === core.myId) wrap.append(h('img', { src: avatarUrl(core.profile.avatar, id), alt: '' }));
  else { const c = core.contacts.get(id); wrap.append(h('img', { src: avatarUrl(c && c.avatar, id), alt: '' })); if (core.isOnline(id)) wrap.append(h('i', { class: 'dot' })); }
  return wrap;
}

function renderMe() {
  clear($('#me')).append(
    h('button', { title: t('tipSettings'), onclick: () => settingsDialog() }, avatar(core.myId, 'sm')),
    h('div', { class: 'who' }, h('b', { text: core.profile.name }), h('span', {}, icon('wifi'), t('online'))),
    h('button', { class: 'iconbtn', id: 'playalone', title: t('tipPlay'), 'aria-label': t('tipPlay'), onclick: () => gui.pickLocal(dialog, closeDialog) }, icon('gamepad')),
    h('button', { class: 'iconbtn', title: t('tipGroup'), onclick: groupDialog }, icon('group')),
    h('button', { class: 'iconbtn primary', title: t('tipAdd'), onclick: addDialog }, icon('personAdd')));
}

let listSeq = 0;
async function renderList() {
  const el = $('#list'); if (!el) return;
  const seq = ++listSeq;
  const items = await core.chatList();
  if (seq !== listSeq) return;
  const near = [...core.nearby.values()].filter(p => !core.contacts.has(p.id) || core.contacts.get(p.id).needsRepair);
  // rebuilt in memory, then only what changed is touched on screen (no blinking pictures on every presence change)
  const banners = [];
  if (ui.share) banners.push(h('button', { class: 'banner share', id: 'sharebanner', onclick: () => shareDialog() }, icon('share'), h('span', { text: t('shareInBanner', ui.share.items.length + (ui.share.text ? 1 : 0)) })));
  if (ui.update && ui.update.available) banners.push(h('button', { class: 'banner', id: 'updbanner', onclick: updateDialog }, icon('download'), h('span', { text: t('updBanner', ui.update.latest) })));
  if (near.length) banners.push(h('button', { class: 'banner', onclick: addDialog }, icon('house'), h('span', { text: t('nearbyBanner', near.length) })));
  morphKids($('#nearby'), banners);
  const rows = [];
  const f = ui.filter.trim().toLowerCase();
  const shown = items.filter(i => !f || i.name.toLowerCase().includes(f));
  if (!items.length) {
    rows.push(h('div', { class: 'empty' }, h('img', { src: 'logo.png', alt: '' }), h('b', { text: t('noChats') }), h('p', { text: t('noChatsHint') }),
      h('button', { class: 'btn primary', onclick: addDialog }, icon('personAdd'), t('addFirst'))));
  }
  for (const it of shown) {
    const typing = ui.typing.get(it.id);
    const prev = typing && typing.until > Date.now()
      ? h('span', { class: 'prev typing', text: it.type === 'group' ? t('typingIn', core.displayName(typing.from)) : t('typing') })
      : previewOf(it);
    rows.push(h('button', { class: 'row' + (ui.chat === it.id ? ' active' : '') + (it.unread ? ' unread' : ''), 'data-chat': it.id, onclick: () => openChat(it.id) },
      avatar(it.id),
      h('div', { class: 'mid' },
        h('div', { class: 'l1' }, h('span', { class: 'name', dir: 'auto', text: it.name }), it.last ? h('span', { class: 'when', text: shortWhen(it.last.ts) }) : null),
        h('div', { class: 'l2' }, prev, it.unread ? h('span', { class: 'badge', text: String(it.unread) }) : null))));
  }
  morphKids(el, rows);
  updateTitle(items);
}

function previewOf(it) {
  const m = it.last, p = h('span', { class: 'prev' });
  if (!m) { p.textContent = it.type === 'group' ? t('members', (core.groups.get(it.id) || { members: [] }).members.length) : (core.isOnline(it.id) ? t('online') : ''); return p; }
  if (m.from === core.myId && m.kind !== 'game') p.append(stateIcon(m));
  if (it.type === 'group' && m.from !== core.myId && m.from !== 'sys') p.append(h('span', { class: 'who', text: core.displayName(m.from) + ':' }));
  const k = { text: null, image: ['image', t('photo')], voice: ['mic', t('voiceMsg')], file: ['file', m.file && m.file.name], call: ['phone', callLabel(m)], game: ['gamepad', gui.logLabel(m)] }[m.kind];
  // the text goes in its own span so a long name or line is cut with "…" instead of widening the list
  const txt = s => h('span', { class: 'pt', dir: 'auto', text: s });
  if (m.kind === 'text') p.append(txt(m.text.split('\n')[0]));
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
    h('img', { src: 'logo.png', alt: '' }), h('b', { text: t('pickChat') }), h('p', { text: t('pickChatHint') }),
    h('span', { class: 'lockline' }, icon('lock'), t('e2e'))));
}

function openChat(id) {
  if (!core.contacts.has(id) && !core.groups.has(id)) { ui.chat = null; renderWelcome(); $('#app').classList.remove('chatting'); return; }
  ui.chat = id;
  for (const u of ui.urls.values()) URL.revokeObjectURL(u);
  ui.urls.clear();
  $('#app').classList.add('chatting');
  clear($('#main')).append(
    h('header', { class: 'head', id: 'head' }),
    h('div', { class: 'msgs', id: 'msgs' }),
    h('div', { class: 'typingline', id: 'typing' }),
    h('div', { id: 'composer' }));
  renderHead(); renderMessages(); renderComposer(); renderList();
  if (document.hasFocus()) core.markRead(id);
}

// the phone's Back key: close a menu, dialog, photo or the open chat first (true = handled)
window.__sharikBack = () => {
  const lb = $('.lightbox'); if (lb) { lb.remove(); return true; }
  if ($('#menu')) { closeMenu(); return true; }
  if (ui.dialog === 'settings' && ui.setSec) { settingsDialog(); return true; }
  if (ui.dialog) { if (ui.dialog === 'pair') core.cancelPairing(); closeDialog(); return true; }
  if (gui && gui.back()) return true;
  if (ui.chat && window.innerWidth <= 760) { closeChat(); return true; }
  return false;
};

function closeChat() { ui.chat = null; $('#app').classList.remove('chatting'); renderWelcome(); renderList(); }

function renderHead() {
  const id = ui.chat, el = $('#head'); if (!el) return;
  const g = core.groups.get(id), c = core.contacts.get(id);
  const direct = !g && core.isDirect(id);
  let status;
  if (g) status = h('span', { text: g.members.map(m => m === core.myId ? t('you') : core.displayName(m)).join('، ') });
  else if (core.isOnline(id)) status = h('span', { class: 'on', text: t('online') });
  else status = h('span', { text: c && c.lastSeen ? t('lastSeen', shortWhen(c.lastSeen)) : t('offline') });
  // two lines on a phone: who (name and status, full width) above the action buttons
  put(clear(el),
    h('div', { class: 'hwho' },
      h('button', { class: 'iconbtn backbtn', onclick: closeChat, title: '←' }, icon('back')),
      avatar(id, 'sm'),
      h('div', { class: 'mid', onclick: () => infoDialog(id) }, h('b', { dir: 'auto', text: g ? g.name : core.displayName(id) }), status)),
    h('div', { class: 'hacts' },
      g && !g.closed ? h('button', { class: 'iconbtn', id: 'gcallbtn', title: t('groupCall'), 'aria-label': t('groupCall'), onclick: () => startGroupCall(id) }, icon('phone')) : null,
      !direct ? null : h('button', { class: 'iconbtn', title: t('voiceCall'), 'aria-label': t('voiceCall'), onclick: () => startCall(id, false) }, icon('phone')),
      !direct ? null : h('button', { class: 'iconbtn', title: t('videoCall'), 'aria-label': t('videoCall'), onclick: () => startCall(id, true) }, icon('video')),
      (g && g.closed) || (!g && !direct) ? null : h('button', { class: 'iconbtn', id: 'gamebtn', title: gui.title(), 'aria-label': gui.title(), onclick: () => gui.pick(id, dialog, closeDialog) }, icon('gamepad')),
      h('button', { class: 'iconbtn', title: t('contactInfo'), 'aria-label': t('contactInfo'), onclick: () => infoDialog(id) }, icon('info'))));
  renderTyping();
}

function renderTyping() {
  const el = $('#typing'); if (!el) return;
  const tp = ui.typing.get(ui.chat);
  el.textContent = tp && tp.until > Date.now() ? (ui.chat.startsWith('g:') ? t('typingIn', core.displayName(tp.from)) : t('typing')) : '';
}

let msgSeq = 0;
async function renderMessages() {
  const el = $('#msgs'); if (!el) return;
  const seq = ++msgSeq, chat = ui.chat;
  const list = await S.messages.chat(chat, 300);
  if (seq !== msgSeq || chat !== ui.chat) return;
  clear(el);
  el.append(h('div', { class: 'sys' }, icon('lock'), t('e2e')));
  let prev = null;
  for (const m of list) { el.append(...msgNodes(m, prev)); prev = m; }
  ui.lastMsg = prev;
  el.scrollTop = el.scrollHeight;
}

function msgNodes(m, prev) {
  const out = [];
  if (!prev || day(prev.ts) !== day(m.ts)) out.push(h('div', { class: 'daysep', text: day(m.ts) }));
  if (m.kind === 'sys') { out.push(h('div', { class: 'sys', id: 'm-' + m.id }, icon('shield'), sysText(m))); return out; }
  const mine = m.from === core.myId;
  const first = !prev || prev.from !== m.from || prev.kind === 'sys' || m.ts - prev.ts > 5 * 60000 || day(prev.ts) !== day(m.ts);
  const wrap = h('div', { class: `msg ${mine ? 'out' : 'in'}${first ? ' first' : ''}`, id: 'm-' + m.id, 'data-from': m.from });
  if (!mine && first && m.chat.startsWith('g:')) wrap.append(h('div', { class: 'sender', text: core.displayName(m.from) }));
  wrap.append(bubble(m, mine));
  wrap.addEventListener('contextmenu', e => { e.preventDefault(); msgMenu(e, m); });
  let pressTimer;
  wrap.addEventListener('touchstart', e => { pressTimer = setTimeout(() => msgMenu(e.touches[0], m), 550); }, { passive: true });
  wrap.addEventListener('touchend', () => clearTimeout(pressTimer));
  out.push(wrap);
  return out;
}

function meta(m, mine) {
  const el = h('div', { class: 'meta' }, h('span', { text: time(m.ts) }));
  if (mine && m.kind !== 'call' && m.kind !== 'game') el.append(stateIcon(m));
  return el;
}

function stateIcon(m) {
  const map = { pending: ['clock', t('stPending')], sending: ['clock', t('sending')], sent: ['check', t('stSent')], delivered: ['checks', t('stDelivered')], read: ['checks', t('stRead'), 'read'], failed: ['error', t('stFailed'), 'fail'], cancelled: ['close', t('cancelled'), 'fail'] };
  const s = map[m.state] || map.sent;
  const i = icon(s[0], s[2] || '');
  const span = h('span', { title: s[1], class: s[2] || '' }); span.append(i);
  return span;
}

function bubble(m, mine) {
  const b = h('div', { class: 'bubble' });
  const emo = m.kind === 'text' && onlyEmojis(m.text);
  if (emo) { b.classList.add('emoonly'); b.append(bigEmojis(h, emo)); }
  else if (m.kind === 'text') b.append(h('div', { class: 'text', dir: 'auto', text: m.text }));
  else if (m.kind === 'image' && (m.state !== 'receiving' && m.state !== 'failed' && m.state !== 'cancelled' || mine)) {
    b.classList.add('media');
    const img = h('img', { class: 'photo', alt: m.file.name, onclick: () => lightbox(img.src) });
    blobUrl(m.id).then(u => { if (u) img.src = u; });
    b.append(img);
    if (m.state === 'sending' || m.state === 'receiving') b.append(h('div', { class: 'prog' }, h('i')));
  } else if (m.kind === 'voice' && m.state !== 'receiving') b.append(voicePlayer(m));
  else if (m.kind === 'call') { b.classList.add('tap'); b.append(callRow(m)); b.addEventListener('click', () => callBack(m)); }
  else if (m.kind === 'game') { b.classList.add('tap'); b.append(gui.logRow(m)); b.addEventListener('click', () => playAgain(m)); }
  else b.append(fileCard(m, mine));
  b.append(meta(m, mine));
  if (mine && m.state === 'failed') b.append(h('button', { class: 'btn', onclick: () => core.retry(m.id) }, icon('refresh'), t('retry')));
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

function fileCard(m, mine) {
  const f = m.file || {};
  const busy = m.state === 'sending' || m.state === 'receiving' || (mine && m.state === 'pending');
  const status = m.state === 'receiving' ? t('receiving') : m.state === 'sending' ? t('sending') : m.state === 'cancelled' ? t('cancelled')
    : mine && m.state === 'pending' ? t('stPending')
    : m.state === 'failed' ? (m.error === 'space' ? t('noSpace') : t('stFailed')) : '';
  const acts = h('div', { class: 'acts' });
  if (busy) acts.append(h('button', { title: t('cancel'), onclick: () => core.cancelTransfer(m.id) }, icon('close')));
  if (!mine && f.path && !busy) {
    acts.append(h('button', { title: t('open'), onclick: () => native.files.openFile(f.path) }, icon('download')),
      h('button', { title: t('showFolder'), onclick: () => native.files.show(f.path) }, icon('folder')));
  }
  const card = h('div', { class: 'filecard' },
    h('div', { class: 'fi' }, icon(m.kind === 'voice' ? 'mic' : m.kind === 'image' ? 'image' : 'file')),
    h('div', { class: 'fn' }, h('b', { text: f.name, title: f.name, dir: 'auto' }), h('span', { text: size(f.size || 0) + (status ? ' · ' + status : '') })),
    acts);
  const wrap = h('div', {}, card);
  if (m.state === 'sending' || m.state === 'receiving') { const p = h('div', { class: 'prog' }, h('i')); p.firstChild.style.width = Math.round((m.progress || 0) * 100) + '%'; wrap.append(p); }
  return wrap;
}

function voicePlayer(m) {
  const bars = 32, wave = h('div', { class: 'wave' });
  let seed = 0; for (const c of m.id) seed = (seed * 31 + c.charCodeAt(0)) >>> 0;
  for (let i = 0; i < bars; i++) { seed = (seed * 1103515245 + 12345) >>> 0; const bar = h('i'); bar.style.height = (25 + (seed % 75)) + '%'; wave.append(bar); }
  const audio = new Audio();
  const btn = h('button', { class: 'play', title: '▶' }, icon('play'));
  const dur = h('span', { class: 'dur', text: duration(m.file.dur || 0) });
  const paint = () => { const p = audio.duration ? audio.currentTime / audio.duration : 0; [...wave.children].forEach((b, i) => b.classList.toggle('on', i / bars < p)); };
  audio.ontimeupdate = () => { paint(); dur.textContent = duration(audio.currentTime); };
  audio.onpause = () => btn.replaceChildren(icon('play'));
  audio.onended = () => { btn.replaceChildren(icon('play')); paint(); dur.textContent = duration(m.file.dur || 0); };
  btn.onclick = async () => {
    if (!audio.src) { const u = await blobUrl(m.id); if (!u) return; audio.src = u; }
    if (audio.paused) { if (ui.playing && ui.playing !== audio) ui.playing.pause(); ui.playing = audio; audio.play(); btn.replaceChildren(icon('pause')); }
    else { audio.pause(); btn.replaceChildren(icon('play')); }
  };
  wave.onclick = e => { if (!audio.duration) return; const r = wave.getBoundingClientRect(); let x = (e.clientX - r.left) / r.width; if (getLang() === 'ar') x = 1 - x; audio.currentTime = x * audio.duration; };
  return h('div', { class: 'voice' }, btn, wave, dur);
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
    case 'group-joined': return t('groupCreated');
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
    case 'mode-all': case 'mode-admins': case 'mode-owner': case 'mode-list': return t('modeNote', t('modes')[m.text.slice(5)]);
    default: return '';
  }
}

function onMessage(m, notify) {
  if (m.kind === 'voice' && m.state === 'unread') gui.voiceIn(m);      // heard from inside a game too
  if (ui.chat === m.chat) {
    const el = $('#msgs');
    const old = document.getElementById('m-' + m.id);
    if (old) {
      const ob = old.querySelector('.bubble');
      if (ob) ob.replaceWith(bubble(m, m.from === core.myId));
      else old.replaceWith(...msgNodes(m, m).filter(n => !n.classList.contains('daysep')));
    } else if (el) {
      const near = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
      el.append(...msgNodes(m, ui.lastMsg));
      ui.lastMsg = m;
      if (near || m.from === core.myId) el.scrollTop = el.scrollHeight;
      if (m.from !== core.myId && document.hasFocus() && !document.hidden) core.markRead(m.chat);
    }
  }
  if (notify && m.from !== core.myId && (ui.chat !== m.chat || !document.hasFocus())) {
    const who = core.displayName(m.from);
    const body = m.kind === 'text' ? m.text.slice(0, 120) : m.kind === 'call' ? callLabel(m) : m.kind === 'game' ? gui.logLabel(m) : m.kind === 'voice' ? t('voiceMsg') : m.kind === 'image' ? t('photo') : (m.file && m.file.name);
    native.attention(t('notifMsg', who), body || '');
    if (!(calls.call && calls.call.step === 'live')) sounds.play('msg');
  }
  renderList();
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
    const may = core.canPost(id);
    if (!may.ok && may.why !== 'slow') { el.append(h('div', { class: 'notice', id: 'nopost', text: refusedText(may) })); return; }
  }
  if (ui.rec) return renderRecording(el);
  const ta = h('textarea', { rows: 1, placeholder: t('writeMsg'), dir: 'auto', maxlength: 8000 });
  ta.value = ui.drafts && ui.drafts[id] || '';
  const file = h('input', { type: 'file', multiple: true, class: 'hidden', onchange: () => { sendFiles([...file.files]); file.value = ''; } });
  const action = h('button', { class: 'sendbtn' });
  const setAction = () => {
    const hasText = ta.value.trim().length > 0;
    action.replaceChildren(icon(hasText ? 'send' : 'mic'));
    action.title = hasText ? t('send') : t('record');
  };
  const send = () => { const v = ta.value; if (!v.trim()) return; ta.value = ''; (ui.drafts ||= {})[id] = ''; autosize(); setAction(); core.sendText(id, v); };
  const autosize = () => { ta.style.height = 'auto'; ta.style.height = Math.min(140, ta.scrollHeight) + 'px'; };
  ta.addEventListener('input', () => { (ui.drafts ||= {})[id] = ta.value; autosize(); setAction(); if (ta.value) core.typing(id); });
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
  ta.addEventListener('paste', e => { const fs = [...(e.clipboardData && e.clipboardData.files || [])]; if (fs.length) { e.preventDefault(); sendFiles(fs); } });
  action.addEventListener('click', () => { if (ta.value.trim()) send(); else startRecording(); });
  setAction();
  // the emoji panel, above the box; a tap puts the emoji where the cursor is
  const emoBtn = h('button', { class: 'iconbtn', id: 'emobtn', title: t('emojis'), 'aria-label': t('emojis'), 'aria-expanded': String(!!ui.emoOpen) }, icon('smile'));
  const insert = e => {
    const a = ta.selectionStart ?? ta.value.length, b = ta.selectionEnd ?? a;
    ta.value = ta.value.slice(0, a) + e + ta.value.slice(b);
    const at = a + e.length; ta.setSelectionRange(at, at);
    (ui.drafts ||= {})[id] = ta.value; autosize(); setAction();
    if (window.innerWidth > 760) ta.focus();
  };
  const panelBox = h('div', { class: 'emowrap' });
  const togglePanel = open => {
    ui.emoOpen = open; emoBtn.setAttribute('aria-expanded', String(open)); emoBtn.classList.toggle('on', open);
    panelBox.replaceChildren(...(open ? [emojiPanel(h, insert, { hint: t('emoHint'), recent: t('emoRecent'), faces: t('emoFaces'), hands: t('emoHands'), hearts: t('emoHearts'), nature: t('emoNature'), food: t('emoFood'), activity: t('emoActivity') })] : []));
  };
  emoBtn.addEventListener('click', () => togglePanel(!ui.emoOpen));
  ta.addEventListener('focus', () => { if (ui.emoOpen && window.innerWidth <= 760) togglePanel(false); });   // phone: the keyboard or the panel, not both
  el.append(panelBox, h('div', { class: 'composer' },
    h('button', { class: 'iconbtn', title: t('attach'), onclick: () => file.click() }, icon('attach')), file, emoBtn, ta, action));
  togglePanel(!!ui.emoOpen);
  // drag and drop files onto the chat
  const main = $('#main');
  main.ondragover = e => { e.preventDefault(); };
  main.ondrop = e => { e.preventDefault(); const fs = [...e.dataTransfer.files]; if (fs.length) sendFiles(fs); };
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
  const chats = [...core.contacts.values()].filter(c => !c.needsRepair && core.isDirect(c.id)).map(c => ({ id: c.id, name: c.nick || c.name }))
    .concat([...core.groups.values()].filter(g => !g.closed && !g.removed && core.canPost(g.id).ok).map(g => ({ id: g.id, name: g.name })));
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
  const rows = chats.map(c => h('label', { class: 'pick' }, h('input', { type: 'checkbox', value: c.id, onchange: e => {
    if (e.target.checked) chosen.add(c.id); else chosen.delete(c.id);
    send.disabled = !chosen.size; send.lastChild.textContent = t('shareSend', chosen.size);
  } }), avatar(c.id, 'sm'), h('span', { dir: 'auto', text: c.name }), core.isOnline(c.id) || c.id.startsWith('g:') ? null : h('small', { class: 'muted', text: t('offline') })));
  const what = h('div', { class: 'sharewhat' }, sh.items.map(f => h('div', { class: 'sharefile' }, icon(/^image\//.test(f.type) ? 'image' : 'file'), h('span', { dir: 'auto', text: f.name }), h('small', { text: size(f.size) }))),
    sh.text ? h('div', { class: 'sharefile' }, icon('comments'), h('span', { dir: 'auto', text: sh.text.slice(0, 200) })) : null);
  dialog('share', t('shareTitle'), [what, h('div', { class: 'section' }, rows.length ? rows : h('p', { class: 'muted', text: t('shareNone') }))],
    [h('button', { class: 'btn', onclick: () => { ui.share = null; native.shareIn.done(); closeDialog(); renderList(); } }, t('shareCancel')), send]);
}

function refusedText(may) {
  if (!may) return '';
  if (may.why === 'slow') return t('slowWait', Math.ceil((may.wait || 0) / 60000));
  return t({ closed: 'groupClosed', removed: 'youRemoved', mode: 'onlyPosters', muted: 'youMuted', pairFirst: 'pairFirst' }[may.why] || 'stFailed');
}

function sendFiles(files) {
  for (const f of files) {
    const kind = /^image\/(jpeg|png|webp|gif)$/.test(f.type) ? 'image' : 'file';
    core.sendFile(ui.chat, f, kind, f.name);
  }
}

async function startRecording() {
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch (e) { toast(t('noMedia')); return; }
  const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '';
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 32000 } : {});
  const parts = [];
  rec.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
  ui.rec = { rec, stream, parts, started: Date.now(), chat: ui.chat, timer: setInterval(() => { const s = $('#rectime'); if (s) s.textContent = duration((Date.now() - ui.rec.started) / 1000); if (Date.now() - ui.rec.started > 10 * 60000) stopRecording(true); }, 250) };
  rec.start(250);
  renderComposer();
}
function stopRecording(send) {
  const r = ui.rec; if (!r) return;
  ui.rec = null; clearInterval(r.timer);
  r.rec.onstop = () => {
    r.stream.getTracks().forEach(x => x.stop());
    const dur = Math.round((Date.now() - r.started) / 1000);
    if (send && dur >= 1) core.sendFile(r.chat, new Blob(r.parts, { type: 'audio/webm' }), 'voice', `voice-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.webm`, { dur });
  };
  r.rec.stop();
  renderComposer();
}
function renderRecording(el) {
  el.append(h('div', { class: 'composer' },
    h('button', { class: 'iconbtn', title: t('cancel'), onclick: () => stopRecording(false) }, icon('trash')),
    h('div', { class: 'recbar' }, h('i', { class: 'dot' }), h('span', { text: t('recording') }), h('span', { id: 'rectime', text: '0:00' })),
    h('button', { class: 'sendbtn', title: t('sendVoice'), onclick: () => stopRecording(true) }, icon('send'))));
}

// ------------------------------------------------------------------ menus, toasts, lightbox
function msgMenu(e, m) {
  closeMenu();
  const items = [];
  if (m.kind === 'text') items.push(['copy', t('copy'), () => { navigator.clipboard.writeText(m.text).then(() => toast(t('copied'))); }]);
  if (m.file && m.file.path) items.push(['folder', t('showFolder'), () => native.files.show(m.file.path)]);
  if (m.from === core.myId && m.state === 'failed') items.push(['refresh', t('retry'), () => core.retry(m.id)]);
  if (m.state === 'sending' || m.state === 'receiving') items.push(['close', t('cancel'), () => core.cancelTransfer(m.id)]);
  items.push(['trash', t('delete'), () => core.deleteForMe(m.id), 'danger']);
  const menu = h('div', { class: 'menu', id: 'menu' }, items.map(([ic, label, fn, cls]) => h('button', { class: cls || '', onclick: ev => { ev.stopPropagation(); closeMenu(); fn(); } }, icon(ic), label)));
  document.body.append(menu);
  const r = menu.getBoundingClientRect();
  menu.style.left = Math.min(e.clientX, innerWidth - r.width - 8) + 'px';
  menu.style.top = Math.min(e.clientY, innerHeight - r.height - 8) + 'px';
}
function closeMenu() { const m = $('#menu'); if (m) m.remove(); }

function toast(text) {
  const el = h('div', { class: 'toast', text });
  $('#toasts').append(el);
  setTimeout(() => el.remove(), 3500);
}
function lightbox(src) { if (!src) return; document.body.append(h('div', { class: 'lightbox', onclick: e => e.currentTarget.remove() }, h('img', { src, alt: '' }))); }

// ------------------------------------------------------------------ dialogs
function dialog(name, title, content, footer, back) {
  closeDialog();
  ui.dialog = name;
  const d = h('div', { class: 'overlay', id: 'overlay', onclick: e => { if (e.target === e.currentTarget && name !== 'pair') closeDialog(); } },
    h('div', { class: 'dialog' + (name === 'settings' ? ' tall' : ''), role: 'dialog', 'aria-modal': 'true' },
      h('header', {}, back ? h('button', { class: 'iconbtn', id: 'dlgback', title: t('back'), 'aria-label': t('back'), onclick: back }, icon('back')) : null, h('b', { text: title }), h('button', { class: 'iconbtn', title: t('close'), onclick: () => { if (name === 'pair') core.cancelPairing(); closeDialog(); } }, icon('close'))),
      h('div', { class: 'content', id: 'dlg' }, content),
      footer ? h('footer', {}, footer) : null));
  $('#modals').append(d);
  return d;
}
function closeDialog() { clear($('#modals')); ui.dialog = null; ui.setSec = null; sounds.stop('preview-call'); sounds.stop('preview-msg'); }

function addDialog() {
  dialog('add', t('addTitle'), [h('p', { class: 'muted', text: t('addHint') }), h('div', { id: 'devs', class: 'devlist' }), h('div', { class: 'scan' }, h('i', { class: 'spinner' }), t('searching')),
    h('p', { class: 'hint' }, icon('shield'), t('pairWhy'))]);
  renderAddList();
}
function renderAddList() {
  const el = $('#devs'); if (!el) return;
  clear(el);
  const list = [...core.nearby.values()].sort((a, b) => a.name.localeCompare(b.name));
  if (!list.length) { el.append(h('p', { class: 'hint', text: t('noneNearby') })); return; }
  for (const p of list) {
    const c = core.contacts.get(p.id);
    const known = c && !c.needsRepair && c.via !== 'group';      // met through a group: still to be added with the code
    el.append(h('div', { class: 'dev' },
      h('div', { class: 'di' }, icon(p.type === 'phone' ? 'smartphone' : 'computer')),
      h('div', { class: 'mid' }, h('b', { text: p.name || '?' }), h('span', { text: (p.type === 'phone' ? t('phone') : t('computer')) + ' · ' + p.host + (c && c.via === 'group' ? ' · ' + t('viaGroup') : '') })),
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
  if (p.step === 'done') {
    closeDialog(); toast(t('pairDone', core.displayName(p.peer.id)));
    render(); openChat(p.peer.id); return;
  }
  const name = p.peer.name || '?';
  let body, foot = null;
  if (p.step === 'wait') body = [h('div', { class: 'spinner big' }), h('p', { class: 'center', text: t('pairWait') })];
  else if (p.step === 'compare') {
    body = [h('p', { class: 'center' }, h('b', { text: p.role === 'in' ? t('pairIncoming', name) : name })),
      h('div', { class: 'code', id: 'paircode', text: p.code.slice(0, 3) + ' ' + p.code.slice(3) }),
      h('p', { class: 'center', text: t('pairCompare', name) }),
      h('p', { class: 'hint' }, icon('shield'), t('pairWhy'))];
    foot = [h('button', { class: 'btn danger', onclick: () => core.confirmPairing(false) }, icon('close'), t('notMatch')),
      h('button', { class: 'btn gold', id: 'pairok', onclick: () => core.confirmPairing(true) }, icon('check'), t('match'))];
  } else if (p.step === 'wait-other') body = [h('div', { class: 'code', text: p.code.slice(0, 3) + ' ' + p.code.slice(3) }), h('div', { class: 'spinner big' }), h('p', { class: 'center', text: t('pairWaitOther') })];
  dialog('pair', t('pairTitle'), body, foot);
}

function groupDialog() {
  const name = h('input', { type: 'text', maxlength: 40, placeholder: t('groupNamePh') });
  const picks = [...core.contacts.values()].filter(c => !c.needsRepair && core.isDirect(c.id));   // I vouch only for whom I added
  const boxes = picks.map(c => { const cb = h('input', { type: 'checkbox', value: c.id }); return h('label', { class: 'pick' }, cb, avatar(c.id, 'sm'), h('span', { text: c.nick || c.name })); });
  dialog('group', t('newGroup'), [h('label', { class: 'field' }, h('span', { text: t('groupName') }), name), h('div', { class: 'field' }, h('span', { text: t('groupMembers') }), boxes.length ? boxes : h('p', { class: 'hint', text: t('noChatsHint') }))],
    [h('button', { class: 'btn primary', onclick: async () => {
      const ids = boxes.map(b => b.querySelector('input')).filter(i => i.checked).map(i => i.value);
      if (!name.value.trim()) { name.focus(); toast(t('nameRequired')); return; }
      if (!ids.length) { toast(t('needMembers')); return; }
      const g = await core.createGroup(name.value, ids);
      closeDialog(); render(); openChat(g.id);
    } }, icon('group'), t('create'))]);
  name.focus();
}

function infoDialog(id) {
  const g = core.groups.get(id);
  if (g) return groupInfo(g);
  const c = core.contacts.get(id); if (!c) return;
  const nick = h('input', { type: 'text', maxlength: 40, value: c.nick || c.name });
  dialog('info', t('contactInfo'), [
    h('div', { class: 'profilehead' }, avatar(id, 'xl'), h('b', { text: c.name }), h('span', { text: core.isOnline(id) ? t('online') : (c.lastSeen ? t('lastSeen', shortWhen(c.lastSeen)) : t('offline')) })),
    h('label', { class: 'field' }, h('span', { text: t('nickname') }), nick),
    h('div', { class: 'section' }, h('b', { text: t('fingerprint') }), h('div', { class: 'fp', text: fp(id) })),
    h('div', { class: 'section seg' },
      h('button', { class: 'btn', onclick: () => { closeDialog(); startCall(id, false); } }, icon('phone'), t('voiceCall')),
      h('button', { class: 'btn', onclick: () => { closeDialog(); startCall(id, true); } }, icon('video'), t('videoCall'))),
    h('div', { class: 'section' },
      h('button', { class: 'btn wide danger', onclick: async () => { if (confirm(t('confirmClear'))) { await core.clearChat(id); closeDialog(); } } }, icon('trash'), t('clearChat'))),
    h('div', { class: 'section' },
      h('button', { class: 'btn wide danger', onclick: async () => { if (confirm(t('confirmRemove', c.nick || c.name))) { await core.removeContact(id); closeDialog(); closeChat(); render(); } } }, icon('close'), t('removeContact'))),
  ], [h('button', { class: 'btn primary', onclick: async () => { await core.renameContact(id, nick.value === c.name ? '' : nick.value); closeDialog(); toast(t('saved')); } }, t('save'))]);
}

function groupInfo(g) {
  const myRole = core.role(g, core.myId), owner = myRole === 'owner', admin = myRole === 'admin', manage = (owner || admin) && !g.closed && !g.removed;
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
    if (plainTarget) {
      const lim = (g.limits || {})[id];
      if (lim !== 'slow') items.push(['clock', t('limitSlowDo'), () => act({ limit: { [id]: 'slow' } })]);
      if (lim !== 'mute') items.push(['micOff', t('limitMuteDo'), () => act({ limit: { [id]: 'mute' } })]);
      if (lim) items.push(['check', t('limitFree'), () => act({ limit: { [id]: '' } })]);
      items.push(['leave', t('removeMember'), () => { if (confirm(t('confirmRemoveMember', core.displayName(id)))) act({ remove: [id] }); }, 'danger']);
      items.push(['ban', t('banMember'), () => { if (confirm(t('confirmBan', core.displayName(id)))) act({ ban: [id] }); }, 'danger']);
    }
    if (!items.length) return;
    const menu = h('div', { class: 'menu', id: 'menu' }, items.map(([ic, label, fn, cls]) => h('button', { class: cls || '', onclick: ev => { ev.stopPropagation(); closeMenu(); fn(); } }, icon(ic), label)));
    document.body.append(menu);
    const r = menu.getBoundingClientRect(), x = e.clientX || innerWidth / 2, y = e.clientY || innerHeight / 2;
    menu.style.left = Math.min(x, innerWidth - r.width - 8) + 'px';
    menu.style.top = Math.min(y, innerHeight - r.height - 8) + 'px';
  };
  const members = g.members.map(id => h('div', { class: 'pick member' },
    avatar(id, 'sm'), h('span', { class: 'mn' }, h('b', { dir: 'auto', text: id === core.myId ? t('you') : core.displayName(id) }), h('small', { text: [rolesOf(id), limitOf(id)].filter(Boolean).join(' · ') })),
    manage && id !== core.myId && id !== g.owner && (owner || !(g.admins || []).includes(id)) ? h('button', { class: 'iconbtn', title: t('memberActions'), 'aria-label': t('memberActions'), 'data-member': id, onclick: e => memberMenu(e, id) }, icon('dots')) : (id === g.owner ? icon('shield') : null)));
  const addable = manage ? [...core.contacts.values()].filter(c => !g.members.includes(c.id) && !c.needsRepair && core.isDirect(c.id)) : [];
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
  const modes = owner && !g.closed ? h('div', { class: 'section' }, h('b', { text: t('whoPosts') }),
    h('div', { class: 'seg wrap', id: 'gmode' }, ['all', 'admins', 'owner', 'list'].map(m => h('button', { class: 'btn' + (mode === m ? ' on' : ''), 'data-mode': m, onclick: e => { mode = m; e.currentTarget.parentNode.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget)); drawPosters(); } }, t('modes')[m]))),
    posterBox, h('p', { class: 'hint', text: t('rulesHint') })) : h('p', { class: 'hint', text: t('modeNow', t('modes')[mode]) });
  const banned = (g.banned || []).filter(id => !g.members.includes(id));
  const bannedBox = manage && banned.length ? h('div', { class: 'section' }, h('b', { text: t('bannedList') }), banned.map(id => h('div', { class: 'pick' }, avatar(id, 'sm'), h('span', { text: core.displayName(id) }), h('button', { class: 'btn', onclick: () => act({ unban: [id] }) }, t('unban'))))) : null;
  const closedNote = g.closed ? h('p', { class: 'notice', text: t('groupClosed') }) : g.removed ? h('p', { class: 'notice', text: t('youRemoved') }) : null;
  dialog('info', t('contactInfo'), [
    h('div', { class: 'profilehead' }, avatar(g.id, 'lg'), h('b', { dir: 'auto', text: g.name }), h('span', { text: t('members', g.members.length) + (myRole === 'owner' || myRole === 'admin' ? ' · ' + rolesOf(core.myId) : '') })),
    closedNote,
    h('label', { class: 'field' }, h('span', { text: t('groupName') }), name),
    modes,
    h('div', { class: 'section' }, h('b', { text: t('groupMembers') }), members),
    boxes.length ? h('div', { class: 'section' }, h('b', { text: t('addMembers') }), boxes) : null,
    bannedBox,
    h('div', { class: 'section' }, h('button', { class: 'btn wide danger', onclick: async () => { if (confirm(t('confirmClear'))) { await core.clearChat(g.id); closeDialog(); } } }, icon('trash'), t('clearChat'))),
    owner && !g.closed
      ? h('div', { class: 'section' }, h('button', { class: 'btn wide danger', id: 'gdelete', onclick: async () => { if (confirm(t('confirmDeleteGroup'))) { await core.deleteGroup(g.id); closeDialog(); closeChat(); render(); toast(t('groupDeleted')); } } }, icon('trash'), t('deleteGroup')))
      : h('div', { class: 'section' }, h('button', { class: 'btn wide danger', onclick: async () => { if (confirm(g.closed || g.removed ? t('confirmRemoveGroup') : t('confirmLeave'))) { await core.leaveGroup(g.id); closeDialog(); closeChat(); render(); if (!g.closed && !g.removed) toast(t('leftGroup')); } } }, icon('leave'), g.closed || g.removed ? t('removeGroup') : t('leaveGroup'))),
  ], manage ? [h('button', { class: 'btn primary', id: 'gsave', onclick: async () => {
    const add = boxes.map(b => b.querySelector('input')).filter(i => i.checked).map(i => i.value);
    const ch = { add };
    if (owner) { ch.name = name.value; ch.mode = mode; ch.posters = [...posters]; }
    await core.updateGroup(g.id, ch); closeDialog(); renderHead(); renderComposer(); toast(t('saved'));
  } }, t('save'))] : null);
}

// ------------------------------------------------------------------ settings: tiles, each opening one section
const SECTIONS = [
  { key: 'profile', icon: 'user', color: '#2ECC71', title: () => t('profile'), sub: () => t('secProfileSub') },
  { key: 'sounds', icon: 'bell', color: '#F5A623', title: () => t('secSounds'), sub: () => t('secSoundsSub') },
  { key: 'background', icon: 'bolt', color: '#FF7043', title: () => t('secBackground'), sub: () => native.platform === 'phone' ? t('secBackgroundSubPhone') : t('secBackgroundSubPc'), when: () => !!native.background },
  { key: 'appearance', icon: 'palette', color: '#9C8CFF', title: () => t('appearance'), sub: () => t('secAppearanceSub') },
  { key: 'privacy', icon: 'shield', color: '#4FC3F7', title: () => t('secPrivacy'), sub: () => t('secPrivacySub') },
  { key: 'files', icon: 'folder', color: '#7CB342', title: () => t('secFiles'), sub: () => t('secFilesSub') },
  { key: 'updates', icon: 'refresh', color: '#26C6DA', title: () => t('updates'), sub: () => t('secUpdatesSub'), when: () => !!native.updates },
  { key: 'share', icon: 'share', color: '#EC407A', title: () => t('secShare'), sub: () => t('secShareSub'), when: () => !!native.share },
  { key: 'about', icon: 'info', color: '#90A4AE', title: () => t('about'), sub: () => t('secAboutSub') },
];

function settingsDialog(key = null) {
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
    const vib = phone ? h('label', { class: 'pick' }, h('input', { type: 'checkbox', checked: localStorage.getItem('sharik.vibrate') !== '0', onchange: e => { localStorage.setItem('sharik.vibrate', e.target.checked ? '1' : '0'); native.sound.set('vibrate', e.target.checked ? '1' : '0'); } }), h('span', { text: t('vibrate') })) : null;
    return [[
      h('div', { class: 'section' }, h('b', { text: t('callTone') }), list('call'), vib),
      h('div', { class: 'section' }, h('b', { text: t('msgTone') }), list('msg')),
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
      h('p', { class: 'hint' }, icon('shield'), t('privacyText')),
    ]];
  },

  files() {
    return [[h('div', { class: 'section' }, h('p', { class: 'muted', text: core.info.downloads || '' }),
      h('button', { class: 'btn wide', onclick: () => native.files.show('') }, icon('folder'), t('openFolder')))]];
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
    ]];
  },

  share() {
    const phone = native.platform === 'phone';
    let lang = getLang();
    const text = h('textarea', { class: 'sharetext', readonly: true, rows: 9, dir: 'auto' });
    const seg = h('div', { class: 'seg' });
    const draw = () => {
      text.value = SHARE_TEXT[lang];
      text.dir = lang === 'ar' ? 'rtl' : 'ltr';
      clear(seg).append(
        h('button', { class: 'btn' + (lang === 'ar' ? ' on' : ''), 'data-lang': 'ar', onclick: () => { lang = 'ar'; draw(); } }, 'العربية'),
        h('button', { class: 'btn' + (lang === 'en' ? ' on' : ''), 'data-lang': 'en', onclick: () => { lang = 'en'; draw(); } }, 'English'));
    };
    draw();
    const installer = async () => {
      try {
        const r = await native.share.installer(SHARE_TEXT[lang]);
        if (r === 'shown') toast(t('shareShown')); else if (r === 'opened') toast(t('shareOpened')); else if (r === 'failed') toast(t('shareFailed'));
      } catch (e) { toast(t('shareFailed')); }
    };
    const link = async () => {
      try { const r = await native.share.text(SHARE_TEXT[lang]); if (r === 'copied') toast(t('shareCopied')); }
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
      h('div', { class: 'about' }, h('img', { src: 'logo.png', alt: '' }), h('b', { text: t('brand') + ' — GT-SHARIK' }), h('span', { text: 'v' + core.info.version })),
      h('p', { class: 'hint' }, icon('shield'), t('privacyText')),
      h('p', { class: 'hint', text: t('aboutText') }),
      h('div', { class: 'aboutlinks' },
        h('a', { class: 'btn', id: 'aboutsite', href: SITE, target: '_blank', rel: 'noopener noreferrer' }, icon('globe'), t('aboutSite')),
        h('a', { class: 'btn', id: 'aboutrepo', href: REPO, target: '_blank', rel: 'noopener noreferrer' }, icon('link'), t('aboutRepo'))),
    ]];
  },
};

const fp = id => id.match(/.{4}/g).join(' ');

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
function updateDialog() {
  const u = ui.update; if (!u || !u.available) return;
  const bar = h('div', { class: 'prog hidden' }, h('i'));
  const status = h('p', { class: 'hint', text: '' });
  const go = h('button', { class: 'btn gold', onclick: async () => {
    go.disabled = true; bar.classList.remove('hidden'); status.textContent = t('updDownloading');
    native.updates.onProgress(p => { bar.firstChild.style.width = Math.round(p * 100) + '%'; });
    try {
      const r = await native.updates.install();
      status.textContent = r === 'ok' ? (native.platform === 'phone' ? t('updAndroidConfirm') : t('updRestart'))
        : r === 'needs-permission' ? t('updPermission') : r === 'manual' ? t('updManual') : '';
      if (r !== 'ok') go.disabled = false;
    } catch (e) { status.textContent = t('updInstallFailed') + ': ' + e.message; go.disabled = false; }
  } }, icon('download'), t('updInstall'));
  dialog('update', t('updAvailable', u.latest), [
    h('p', { text: t('updCurrent', u.current) + (u.size ? ' · ' + size(u.size) : '') }),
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
  ask(c.video ? t('videoCall') : t('voiceCall'), t('callBackQ', who), c.video ? 'video' : 'phone', t('callBack'), () => startCall(m.chat, !!c.video));
}
/** A game in the chat: tapping it offers to play it again. */
function playAgain(m) {
  const g = m.game || {}, who = core.displayName(m.chat);
  if (!core.isOnline(m.chat)) { toast(t('callOffline')); return; }
  ask(gui.logLabel(m), t('playAgainQ', who), 'gamepad', t('playAgain'), async () => {
    const r = await games.invite(m.chat, g.g, g.o || {});
    if (r === 'busy') toast(t('gameBusy')); else if (r === 'offline') toast(t('callOffline')); else if (r === 'pairFirst') toast(t('pairFirst'));
  });
}
function ask(title, text, ic, okLabel, onOk) {
  dialog('ask', title, h('p', { text }), [h('button', { class: 'btn', onclick: closeDialog }, t('cancel')),
    h('button', { class: 'btn primary', id: 'askok', onclick: () => { closeDialog(); onOk(); } }, icon(ic), okLabel)]);
}

async function startCall(id, video) {
  if (gcalls.call) { toast(t('gameBusy')); return; }
  const r = await calls.start(id, video);     // not connected: the call waits a little for the device to wake
  if (r === 'pairFirst') toast(t('pairFirst'));
}

// Android: the answer / decline buttons of the call notification
window.__sharikCall = action => {
  const c = calls && calls.call;
  if (!c || c.dir !== 'in' || c.step !== 'ringing') return false;
  if (action === 'decline') calls.decline();
  else calls.accept(action === 'acceptVideo');
  return true;
};

let ringingFor = null;
function renderCall(c) {
  const el = $('#call');
  document.body.classList.remove('callsmall');
  // the ringtone sounds only while a call is coming in
  const ringNow = !!(c && c.dir === 'in' && c.step === 'ringing');
  if (ringNow && ringingFor !== c.cid) { ringingFor = c.cid; sounds.play('call'); }
  if (!ringNow && ringingFor) { ringingFor = null; sounds.stop('call'); }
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
      ctl.append(btn('ok', 'phone', t('answerVoice'), () => calls.accept(false), 'callaccept'),
        btn('ok', 'video', t('answerVideo'), () => calls.accept(true), 'callacceptvideo'));
    } else ctl.append(btn('ok', 'phone', t('accept'), () => calls.accept(true), 'callaccept'));
  } else {
    ctl.append(btn(c.muted ? 'off' : '', c.muted ? 'micOff' : 'mic', c.muted ? t('unmute') : t('mute'), () => calls.toggleMute(), 'callmute'));
    if (c.video) ctl.append(btn(c.cam ? '' : 'off', c.cam ? 'video' : 'camOff', c.cam ? t('camOff') : t('camOn'), () => calls.toggleCam(), 'callcam'));
    if (c.video && c.canSwitch) ctl.append(btn('', 'camSwitch', t('switchCam'), () => calls.switchCam(), 'callswitch'));
    if (c.video && c.cam) ctl.append(btn(c.light ? 'on' : '', 'bulb', c.light ? t('lightOff') : t('lightOn'), () => calls.toggleLight(), 'calllight'));
    if (native.callAudio) ctl.append(btn(c.speaker ? 'on' : '', c.speaker ? 'speaker' : 'earpiece', c.speaker ? t('speakerOn') : t('speakerOff'), () => calls.toggleSpeaker(), 'callspeaker'));
    // play while talking: the call becomes the small bar and the games open for the same person
    ctl.append(btn('', 'gamepad', t('callPlay'), () => playInCall(c.peer, () => calls._state()), 'callplay'));
    ctl.append(btn('', 'minus', t('callMinimize'), () => { ui.callMin = true; calls._state(); }, 'callmin'));
    ctl.append(btn('end', 'hangup', t('hangup'), () => calls.hangup(), 'callend'));
  }
  screen.append(ctl);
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

/** The front camera's light: a white frame around the screen and the screen at full brightness. */
function frontLight(on) {
  document.body.classList.toggle('frontlight', on);
  if (on !== !!ui.frontLight) { ui.frontLight = on; if (native.screenLight) native.screenLight(on); }
}

/** A call made small (to play or chat meanwhile): a pill at the top; the sound goes on in a hidden element. */
function callPill(el, name, c, hang, open) {
  const pill = h('div', { class: 'callpill', id: 'callpill' },
    h('button', { class: 'cpopen', onclick: open, title: t('callOpen') }, icon(c.video ? 'video' : 'phone'), h('b', { dir: 'auto', text: name }), h('span', { id: 'callstatus', text: c.since ? duration((Date.now() - c.since) / 1000) : t('connecting') })),
    h('button', { class: 'iconbtn' + (c.muted ? ' off' : ''), title: c.muted ? t('unmute') : t('mute'), onclick: () => c.grp ? gcalls.toggleMute() : calls.toggleMute() }, icon(c.muted ? 'micOff' : 'mic')),
    h('button', { class: 'iconbtn end', title: t('hangup'), onclick: hang }, icon('hangup')));
  if (!c.grp) pill.append(h('audio', { class: 'remote', autoplay: true }));
  clear(el).append(pill);
  document.body.classList.add('callsmall');
  if (!c.grp) { const cur = calls.call; if (cur && cur.remote) attachRemote(cur.remote); }
  else for (const p of c.peers) { const a = h('audio', { autoplay: true }); a.srcObject = p.stream; pill.append(a); }
  renderCall.timer = setInterval(() => { const s = $('#callstatus'); const since = c.grp ? (gcalls.call && gcalls.call.since) : (calls.call && calls.call.since); if (s && since) s.textContent = duration((Date.now() - since) / 1000); }, 1000);
}

// ------------------------------------------------------------------ group calls
async function startGroupCall(gid) {
  if (calls.call) { toast(t('gameBusy')); return; }
  const g = core.groups.get(gid);
  if (!g || g.closed || g.removed) return;
  const r = await gcalls.start(gid, false);
  if (r === 'offline') toast(t('noneOnlineCall')); else if (r === 'busy') toast(t('gameBusy'));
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
    screen.append(h('div', { class: 'who' }, h('div', { class: 'ring' }, avatar(c.grp, 'xl')), h('b', { dir: 'auto', text: gname }), h('span', { text: t('groupCallFrom', core.displayName(c.from)) })));
    ctl.append(btn('end', 'hangup', t('decline'), () => gcalls.decline(), 'gcalldecline'), btn('ok', 'phone', t('join'), () => gcalls.join(c.grp, c.cid), 'gcalljoin'));
  } else {
    // one tile per person: their camera when it is on, their picture otherwise; mine is the first
    const tiles = [h('div', { class: 'tile me' + (c.cam ? '' : ' novid') }, h('video', { class: 'local' + (c.facing === 'user' ? ' mirror' : ''), autoplay: true, playsinline: true, muted: true }), h('div', { class: 'novid-av' }, avatar(core.myId, 'md')), h('span', { class: 'tn', text: t('you') }))];
    for (const p of c.peers) tiles.push(h('div', { class: 'tile' + (p.cam ? '' : ' novid') + (p.state === 'connected' ? '' : ' wait'), 'data-peer': p.id }, h('video', { autoplay: true, playsinline: true }), h('div', { class: 'novid-av' }, avatar(p.id, 'md')), h('span', { class: 'tn', dir: 'auto', text: core.displayName(p.id) })));
    const grid = h('div', { class: 'gcgrid n' + Math.min(tiles.length, 9) }, tiles);
    screen.append(h('div', { class: 'who small' }, h('b', { dir: 'auto', text: gname }), h('span', { id: 'callstatus', text: c.peers.length ? '' : t('gcallWaiting') })), grid);
    ctl.append(btn(c.muted ? 'off' : '', c.muted ? 'micOff' : 'mic', c.muted ? t('unmute') : t('mute'), () => gcalls.toggleMute(), 'gcallmute'),
      btn(c.cam ? '' : 'off', c.cam ? 'video' : 'camOff', c.cam ? t('camOff') : t('camOn'), () => gcalls.toggleCam(), 'gcallcam'));
    if (c.cam) ctl.append(btn('', 'camSwitch', t('switchCam'), () => gcalls.switchCam(), 'gcallswitch'), btn(c.light ? 'on' : '', 'bulb', c.light ? t('lightOff') : t('lightOn'), () => gcalls.toggleLight(), 'gcalllight'));
    if (native.callAudio) ctl.append(btn(c.speaker ? 'on' : '', c.speaker ? 'speaker' : 'earpiece', c.speaker ? t('speakerOn') : t('speakerOff'), () => gcalls.toggleSpeaker(), 'gcallspeaker'));
    ctl.append(btn('', 'gamepad', t('callPlay'), () => playInCall(c.grp, () => renderGroupCall(gcalls._last)), 'gcallplay'),
      btn('', 'minus', t('callMinimize'), () => { ui.callMin = true; renderGroupCall(gcalls._last); }, 'gcallmin'), btn('end', 'hangup', t('hangup'), () => gcalls.hangup(), 'gcallend'));
  }
  screen.append(ctl);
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
