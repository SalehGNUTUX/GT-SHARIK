// The only bridge between the sandboxed interface and the system: a few named functions, no Node objects.
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const listeners = { 'net:data': [], 'net:conn': [], 'net:closed': [], 'disc:peer': [], 'upd:progress': [], 'ui:away': [], 'ui:ring': [], 'ui:sealed': [] };
// the ringing window shows only these: plain texts, and a picture that is an image's data
const str = (x, n) => String(x == null ? '' : x).slice(0, n);
const ring = r => r && typeof r === 'object' ? { name: str(r.name, 60), avatar: /^data:image\//.test(String(r.avatar)) ? str(r.avatar, 200000) : '', dir: r.dir === 'ltr' ? 'ltr' : 'rtl',
  txt: Object.fromEntries(['title', 'accept', 'video', 'decline', 'silence'].map(k => [k, str(r.txt && r.txt[k], 60)])) } : null;
for (const ch of Object.keys(listeners)) ipcRenderer.on(ch, (_e, ...args) => listeners[ch].forEach(f => { try { f(...args); } catch (e) { console.error(e); } }));

contextBridge.exposeInMainWorld('sharikNative', {
  platform: 'desktop',
  info: () => ipcRenderer.invoke('app:info'),
  // 2.5.6: "no screenshots": the window is left out of screenshots and screen sharing (Windows and macOS; Linux cannot)
  noShots: on => ipcRenderer.send('win:noshots', !!on),
  net: {
    listen: port => ipcRenderer.invoke('net:listen', port),
    connect: (host, port) => ipcRenderer.invoke('net:connect', host, port),
    write: (id, bytes) => ipcRenderer.send('net:write', id, bytes),
    drain: id => ipcRenderer.invoke('net:drain', id),
    close: id => ipcRenderer.send('net:close', id),
    addresses: () => ipcRenderer.invoke('net:addresses'),
    // what this device is really connected to (see net.js state); probe: also measure the internet
    state: probe => ipcRenderer.invoke('net:state', probe === true),
    // virtual networks (global edition): { global, on, port, addrs }; setOverlay answers whether they are on
    overlay: () => ipcRenderer.invoke('net:overlay'),
    setOverlay: on => ipcRenderer.invoke('net:set-overlay', !!on),
    // the internet by key (iroh, global edition): { on, id }; allow: the contacts' keys and until when adding is open
    iroh: () => ipcRenderer.invoke('net:iroh'),
    setIroh: on => ipcRenderer.invoke('net:set-iroh', !!on),
    irohAllow: (ids, until, old) => ipcRenderer.invoke('net:iroh-allow', Array.isArray(ids) ? ids.slice(0, 2000).map(String) : [], Number(until) || 0, Array.isArray(old) ? old.slice(0, 2000).map(String) : []),
    irohRenew: () => ipcRenderer.invoke('net:iroh-renew'),
    irohForget: () => ipcRenderer.invoke('net:iroh-forget'),
    irohDropOld: () => ipcRenderer.invoke('net:iroh-drop-old'),
    // which of the accounts on this computer is open (its own key on the internet; the other's links are closed)
    account: slot => ipcRenderer.invoke('net:account', String(slot || '').slice(0, 12)),
    onData: f => listeners['net:data'].push(f),
    onConnection: f => listeners['net:conn'].push(f),
    onClosed: f => listeners['net:closed'].push(f),
  },
  discovery: {
    start: info => ipcRenderer.invoke('disc:start', info),
    update: info => ipcRenderer.send('disc:update', info),
    onPeer: f => listeners['disc:peer'].push(f),
  },
  files: {
    open: (name, size) => ipcRenderer.invoke('fs:open', name, size),
    write: (h, bytes) => ipcRenderer.invoke('fs:write', h, bytes),
    commit: h => ipcRenderer.invoke('fs:commit', h),
    abort: h => ipcRenderer.invoke('fs:abort', h),
    show: p => ipcRenderer.invoke('fs:show', p),
    openFile: (p, sure) => ipcRenderer.invoke('fs:open-file', p, !!sure),
    apps: p => ipcRenderer.invoke('fs:apps', p),
    openWith: (p, id, sure) => ipcRenderer.invoke('fs:open-with', p, id, !!sure),
    media: p => ipcRenderer.invoke('fs:media', p),
    // 2.5.4: a piece of one of our sealed files (".sharik"), and a sealed file opened from outside (its message id)
    read: (p, off, len) => ipcRenderer.invoke('fs:read', p, off, len),
    sealedPending: () => ipcRenderer.invoke('fs:sealed-pending'),
    onSealed: f => { if (typeof f === 'function') listeners['ui:sealed'].push(mid => f(String(mid || '').slice(0, 24))); },
  },
  // a device key on the clipboard (64 hex digits), or '': nothing else of the clipboard reaches the page
  clipKey: () => ipcRenderer.invoke('clip:key'),
  updates: {
    check: to => ipcRenderer.invoke('upd:check', to === 'global' ? 'global' : ''),
    install: to => ipcRenderer.invoke('upd:install', to === 'global' ? 'global' : ''),
    onProgress: f => listeners['upd:progress'].push(f),
  },
  attention: (title, body) => ipcRenderer.send('ui:attention', title, body),
  focus: () => ipcRenderer.send('ui:focus'),
  // the window put away (minimized, hidden) or brought back: the app's lock counts from it
  onAway: f => listeners['ui:away'].push(f),
  // the call alert comes to the front, over other windows, while it rings
  callUi: s => ipcRenderer.send('ui:call', s ? { step: String(s.step), dir: String(s.dir), video: !!s.video, ring: ring(s.ring) } : null),
  // what was chosen in the small ringing window: accept, acceptVideo, decline, silence
  onRing: f => listeners['ui:ring'].push(f),
  lang: l => ipcRenderer.send('ui:lang', String(l)),
  background: {
    status: () => ipcRenderer.invoke('bg:status'),
    set: (k, v) => ipcRenderer.invoke('bg:set', String(k), !!v),
  },
  // a link of a message, after the person said yes: only http(s), in the computer's browser (2.4.4)
  openLink: url => ipcRenderer.invoke('open:link', String(url).slice(0, 4000)),
  share: {
    installer: () => ipcRenderer.invoke('share:installer'),
    text: t => ipcRenderer.invoke('share:text', String(t).slice(0, 4000)),
    image: bytes => ipcRenderer.invoke('share:image', bytes),
  },
});
