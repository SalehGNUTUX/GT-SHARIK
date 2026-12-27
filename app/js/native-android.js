// On Android, builds window.sharikNative (the same interface the desktop gives) on top of the
// origin-restricted message channel "SharikAndroid" (see android/.../Engine.kt). Does nothing elsewhere.
(function () {
  var A = window.SharikAndroid;
  if (!A || window.sharikNative) return;

  var seq = 1, pending = new Map();
  var L = { data: [], conn: [], closed: [], peer: [], upd: [], share: [], net: [], ear: [], route: [] };

  function b64(u8) { var s = ''; for (var i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
  function unb64(s) { var bin = atob(s), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
  function fire(list, args) { list.forEach(function (f) { try { f.apply(null, args); } catch (e) { console.error(e); } }); }

  A.onmessage = function (e) {
    var m; try { m = JSON.parse(e.data); } catch (x) { return; }
    if (m.r) {
      var p = pending.get(m.r); if (!p) return;
      pending.delete(m.r);
      if (m.e) p.rej(new Error(m.e)); else p.res(m.v);
      return;
    }
    if (m.ev === 'data') fire(L.data, [m.id, unb64(m.b)]);
    else if (m.ev === 'conn') fire(L.conn, [m.id, m.remote]);
    else if (m.ev === 'closed') fire(L.closed, [m.id]);
    else if (m.ev === 'peer') fire(L.peer, [m.p]);
    else if (m.ev === 'updProgress') fire(L.upd, [m.p]);
    else if (m.ev === 'share') fire(L.share, []);
    else if (m.ev === 'net') fire(L.net, []);
    else if (/^ear/.test(m.ev)) fire(L.ear, [m.ev, m]);
    else if (m.ev === 'route') fire(L.route, [String(m.now || ''), Array.isArray(m.have) ? m.have.map(String) : []]);
  };

  function call(c) {
    var a = Array.prototype.slice.call(arguments, 1);
    return new Promise(function (res, rej) { var id = seq++; pending.set(id, { res: res, rej: rej }); A.postMessage(JSON.stringify({ c: c, id: id, a: a })); });
  }
  function send(c) { A.postMessage(JSON.stringify({ c: c, a: Array.prototype.slice.call(arguments, 1) })); }

  // Is the app on the screen? The WebView is always told "visible" (android LiveWebView), or Chromium freezes a page out
  // of sight after a few minutes and nothing arrives until the app is opened again. So the activity says it instead
  // (Engine.seen), and the page reads it in the usual way: document.hidden and "visibilitychange".
  var out = false;
  Object.defineProperty(document, 'hidden', { configurable: true, get: function () { return out; } });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: function () { return out ? 'hidden' : 'visible'; } });
  window.__sharikSeen = function (on) { if (out === !on) return false; out = !on; document.dispatchEvent(new Event('visibilitychange')); return true; };

  window.sharikNative = {
    platform: 'phone',
    info: function () { return call('info'); },
    net: {
      listen: function (p) { return call('listen', p || 53530); },
      connect: function (h, p) { return call('connect', h, p); },
      write: function (id, bytes) { send('write', id, b64(bytes)); },
      drain: function (id) { return call('drain', id); },
      close: function (id) { send('close', id); },
      addresses: function () { return call('addresses'); },
      // what this phone is really connected to; probe: also measure the internet (android NetState.kt)
      state: function (probe) { return call('netState', !!probe); },
      overlay: function () { return call('overlay'); },
      setOverlay: function (on) { return call('setOverlay', !!on); },
      onNetChange: function (f) { L.net.push(f); },          // the phone moved to another network
      // the internet by key (iroh, global edition): { on, id }
      iroh: function () { return call('iroh'); },
      setIroh: function (on) { return call('setIroh', !!on); },
      irohAllow: function (keys, until, old) { return call('irohAllow', Array.isArray(keys) ? keys.slice(0, 2000).map(String) : [], Number(until) || 0, Array.isArray(old) ? old.slice(0, 2000).map(String) : []); },
      irohRenew: function () { return call('irohRenew'); },
      irohForget: function () { return call('irohForget'); },
      irohDropOld: function () { return call('irohDropOld'); },
      account: function (slot) { return call('setAccount', String(slot || '').slice(0, 12)); },
      onData: function (f) { L.data.push(f); },
      onConnection: function (f) { L.conn.push(f); },
      onClosed: function (f) { L.closed.push(f); },
    },
    discovery: {
      start: function (info) { return call('discStart', info); },
      update: function (info) { send('discUpdate', info); },
      onPeer: function (f) { L.peer.push(f); },
    },
    files: {
      open: function (name, size) { return call('fopen', name, size); },
      write: function (h, bytes) { return call('fwrite', h, b64(bytes)); },
      commit: function (h) { return call('fcommit', h); },
      abort: function (h) { return call('fabort', h); },
      show: function (p) { return call('fshow', p || ''); },
      openFile: function (p, sure) { return call('fopenfile', p, !!sure); },
      media: function (p) { return call('fmedia', p); },
      thumb: function (url) { return call('fthumb', url); },
      play: function (url, name) { return call('fplay', url, name || ''); },
      // 2.5.4: a piece of one of our sealed files (".sharik")
      read: function (p, off, len) { return call('fread', p, off, len).then(function (r) { return r && typeof r.b === 'string' ? { b: unb64(r.b), size: Number(r.size) || 0 } : null; }); },
    },
    updates: {
      check: function (to) { return call('updCheck', to === 'global' ? 'global' : ''); },
      install: function (to) { return call('updInstall', to === 'global' ? 'global' : ''); },
      onProgress: function (f) { L.upd.push(f); },
    },
    attention: function (title, body, kind) { send('attention', title, body, kind || ''); },
    // 2.5.2: a tap on a notification that opened the app before the page was up; a chat's notifications gone once it is open
    takeAct: function () { return call('takeAct'); },
    notifClear: function (chat) { send('notifClear', String(chat || '')); },
    // a card over the other apps (or Android's own alert): { kind: msg | game | gcall, who, title, body, tag, actions, ttl };
    // the app's look (colours, the person's picture, direction) is added by the page before it goes
    popup: function (o) { Promise.resolve(window.__sharikLook ? window.__sharikLook(o) : o).catch(function () { return o; }).then(function (x) { send('popup', x); }); },
    popupClose: function (kind) { send('popupClose', kind || ''); },
    // a call going on: Android's notification shows it (time, end, mute) with the app off the screen; null: gone
    ongoingCall: function (o) { if (!o) { send('ongoingCall', null); return; } Promise.resolve(window.__sharikLook ? window.__sharikLook(o) : o).catch(function () { return o; }).then(function (x) { send('ongoingCall', x); }); },
    incomingCall: function (o) { Promise.resolve(window.__sharikLook ? window.__sharikLook(o) : o).catch(function () { return o; }).then(function (x) { send('incomingCall', x); }); },
    focus: function () { send('focus'); },
    callAudio: function (active, speaker, endTone, out) { send('callAudio', !!active, !!speaker, !!endTone, /^(speaker|earpiece|wired|bt)$/.test(out || '') ? out : ''); },
    // 2.4.9: where a call's voice comes out now, and the outputs there are (speaker, earpiece, wired, bt)
    onRoute: function (fn) { L.route.push(fn); },
    // a sound at the ear (2.4.1): the sensor while one plays on the speaker; handed over at the ear; taken back
    ear: {
      watch: function (on) { return call('earWatch', !!on); },
      play: function (src, at, rate) { return call('earPlay', String(src), +at || 0, +rate || 1); },
      stop: function () { return call('earStop'); },
      on: function (fn) { L.ear.push(fn); }
    },
    // the app's lock is on: no picture of the app among the recent ones
    secret: function (on) { send('secret', !!on); },
    noShots: function (on) { send('noshots', !!on); },              // 2.5.6: no screenshots or screen recording of the app
    // the lock opened by a fingerprint: state() is 'ok', 'none' (no finger set up) or 'no'; the others answer 'ok', 'cancel', 'changed' or 'no'
    bio: {
      state: function () { return call('bioState'); },
      enable: function (title, text, cancel) { return call('bioAsk', true, title, text, cancel); },
      ask: function (title, text, cancel) { return call('bioAsk', false, title, text, cancel); },
      // a finger on the sensor without Android's own window: 'ok', 'cancel', 'changed', 'lockout', 'prompt' (only Android's window can) or 'no';
      // onMiss(f): a finger that is not the phone owner's
      listen: function () { return call('bioListen'); },
      stop: function () { send('bioStop'); },
      onMiss: function (f) { window.__sharikBioMiss = f; },
      forget: function () { send('bioForget'); },
    },
    // 2.5.3: the encrypted data's key, wrapped by a key in the phone's secure hardware that works only just after a real fingerprint
    vault: {
      wrap: function (b64) { return call('vaultWrap', String(b64)); },
      open: function (b64) { return call('vaultOpen', String(b64)); },
      forget: function () { send('vaultForget'); },
    },
    screenLight: function (on) { send('screenLight', !!on); },
    // 'landscape' turns the screen sideways (billiards), 'auto' gives it back to the phone's own setting
    orient: function (o) { send('orient', o === 'landscape' ? 'landscape' : 'auto'); },
    // a game with the phone on its side: the phone's own bars step aside (a swipe from the edge brings them for a moment)
    fullScreen: function (on) { send('fullScreen', !!on); },
    // what another app shared with Sharik: { files: [{t, name, size, type}], text } or null; files are read in pieces
    shareIn: {
      pending: function () { return call('sharePending'); },
      done: function () { return call('shareDone'); },
      onArrive: function (f) { L.share.push(f); },
      url: function (tok, o, n) { return '/share/' + encodeURIComponent(tok) + '?o=' + o + '&n=' + n; },
    },
    // 2.4.6: the phone's latest photos and videos for the camera panel: { access: all|some|none, items: [{t, type, name, size, video, dur}] }
    gallery: {
      recent: function (n) { return call('galRecent', n || 120); },
      forget: function () { return call('galForget'); },
      thumb: function (tok) { return '/gallery/' + encodeURIComponent(tok) + '/thumb'; },
      url: function (tok, o, n) { return '/gallery/' + encodeURIComponent(tok) + '?o=' + o + '&n=' + n; },
    },
    lang: function () {},
    // ringtones: played by the phone itself (screen off, silent / vibrate mode respected)
    sound: {
      play: function (kind, tone, loop, preview) { send('sndPlay', kind, tone, !!loop, !!preview); },
      stop: function (kind) { send('sndStop', kind); },
      set: function (k, v) { send('sndSet', k, String(v)); },
      pick: function (kind, from) { return call('sndPick', kind, from); },
      endTone: function (notes) { send('sndEndTone', Array.isArray(notes) ? notes : null); },          // a preview, from the settings
      endStyle: function (notes) { send('sndEndStyle', notes); },     // 2.5.1: the end-of-call sound chosen
      tone: function (notes, vol, preview) { send('sndTone', notes, Number(vol) || 0.22, !!preview); },   // a message sent
    },
    // Android's call alert, with answer / decline (and "answer with camera") buttons
    callUi: function (o) { send('callUi', o || null); },
    // Bluetooth links with paired phones (android BtNet.kt): the sockets then behave as the net ones
    bt: {
      status: function () { return call('btStatus'); },
      bonded: function () { return call('btBonded'); },
      connect: function (mac) { return call('btConnect', mac); },
      // pairing a phone from inside the app: Android's list of nearby devices → { mac, name } or { error }
      find: function () { return call('btFind'); },
      // this phone findable for two minutes (Android asks)
      visible: function () { return call('btVisible'); },
    },
    background: {
      status: function () { return call('bgStatus'); },
      ask: function (k) { return call('bgAsk', k); },
      set: function (k, v) { return call('bgSet', k, !!v); },
    },
    // a link of a message, after the person said yes: only http(s), to the phone's browser or the app for it (2.4.4)
    openLink: function (url) { return call('openLink', String(url).slice(0, 4000)); },
    share: {
      installer: function (text) { return call('shareInstaller', text); },
      text: function (text) { return call('shareText', text); },
      // a device key on the clipboard (64 hex digits), or '': nothing else of the clipboard is read
      clipKey: function () { return call('clipKey'); },
      // a message's photos or files to another app: begin, then open / write each in pieces, then send
      outBegin: function () { return call('shBegin'); },
      outOpen: function (name) { return call('shOpen', String(name)); },
      outWrite: function (h, bytes) { return call('shWrite', h, b64(bytes)); },
      outSend: function (handles, received, mime, text) { return call('shSend', handles, received, String(mime || ''), String(text || '')); },
    },
  };
})();
