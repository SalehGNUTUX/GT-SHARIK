/*
 * GT-SHARIK — browser version.
 *
 * Two browsers meet through a PeerJS signalling server only to exchange connection details;
 * the files then go directly between them over WebRTC (encrypted by DTLS). On the same Wi-Fi
 * the data stays on the local network.
 *
 * Pairing: every page shows a 6-digit code (its PeerJS id is "gtsk-v1-c-<code>"). The other page
 * types it (or scans the QR code) to connect. After that, either side may ask to remember the
 * other: if both agree, they keep a shared secret and reconnect by themselves next time through
 * their stable ids ("gtsk-v1-d-<device id>"), proving the secret with HMAC on a fresh challenge.
 *
 * Protocol on a connection (JSON text messages; file data as binary messages, in order):
 *   challenge {n, id, name, type, via}        ← sent by the side that received the connection
 *   hello {mode: code|known, id, name, type, proof?}
 *   welcome {} | reject {why}
 *   offer {tid, files:[{name,size,type}]} → accept {tid} | decline {tid}
 *   file {tid, i} <binary chunks> file-end {tid, i} ... done {tid} → saved {tid}
 *   text {tid, text} → saved {tid}
 *   cancel {tid}
 *   remember-ask {secret} → remember-ok | remember-no      forget {}
 */
'use strict';

// never run inside another site's frame (it could trick clicks on "Accept")
if (window.top !== window.self) {
  document.body.innerHTML = '';
  document.body.textContent = 'GT-SHARIK: open this page directly / افتح هذه الصفحة مباشرة';
  throw new Error('framed');
}

const PREFIX = 'gtsk-v1-';
const CHUNK = 64 * 1024;
const HIGH_WATER = 4 * 1024 * 1024;
const LOW_WATER = 1024 * 1024;
const COMPACT = 32 * 1024 * 1024;       // join received parts into one Blob every 32 MB (the browser may keep it on disk)
const RETRY_MS = 20000;
const ICE = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }] };

// ------------------------------------------------------------------ texts

const T = {
  ar: {
    brand: 'شارك', sub: 'شارك ملفاتك مباشرة بين أجهزتك', switchLang: 'English', light: '☀ فاتح', dark: '🌙 داكن',
    thisDevice: 'هذا الجهاز', deviceName: 'اسم الجهاز (يراه الطرف الآخر)', yourCode: 'رمز هذا الجهاز',
    copyLink: 'نسخ رابط الاتصال', newCode: 'رمز جديد', linkCopied: 'نُسخ الرابط ✓',
    codeHint: 'على الجهاز الآخر: افتح هذه الصفحة واكتب هذا الرمز، أو امسح رمز QR بكاميرا الهاتف.',
    connectTitle: 'الاتصال بجهاز', connect: 'اتصال', devices: 'الأجهزة',
    noDevices: 'لا يوجد جهاز متصل بعد.\nاكتب رمز الجهاز الآخر في الأعلى.',
    transfers: 'عمليات النقل', clearFinished: 'مسح المنتهية', noTransfers: 'لا توجد عمليات بعد',
    autoSave: 'حفظ الملفات المستلمة تلقائياً في التنزيلات',
    howItWorks: 'الملفات تنتقل مباشرة بين الجهازين ومشفّرة، ولا تمرّ بأي خادم. يُستعمل الإنترنت فقط لتعارف الجهازين. أبقِ الصفحة مفتوحة والشاشة مضاءة أثناء النقل.',
    license: 'مفتوح المصدر بترخيص GNU AGPL v3 — GNUTUX', projectPage: 'صفحة المشروع',
    netConnecting: 'جارٍ الاتصال بخادم التعارف…', netReady: 'جاهز ✓', netOffline: 'غير متصل بالإنترنت — يُعاد المحاولة…',
    otherTab: 'هذه الصفحة مفتوحة في تبويب آخر. أغلقه ثم أعد التحميل.',
    badCode: 'اكتب الرمز من 6 أرقام', ownCode: 'هذا رمز هذا الجهاز نفسه', notFound: 'لم يُعثر على جهاز بهذا الرمز. تأكد منه وأن الصفحة مفتوحة على الجهاز الآخر.',
    connecting: 'جارٍ الاتصال…', connectedTo: n => `تم الاتصال بـ «${n}»`, disconnected: n => `انقطع الاتصال بـ «${n}»`,
    online: 'متصل', offline: 'غير متصل', remembered: 'محفوظ',
    sendFiles: 'إرسال ملفات', sendText: 'إرسال نص', remember: 'تذكّر', forget: 'نسيان', dropHere: 'أو اسحب الملفات إلى هنا',
    rememberAskTitle: 'تذكّر الجهاز', rememberAsk: n => `«${n}» يطلب أن يتذكّر الجهازان بعضهما، فيتصلان تلقائياً في المرات القادمة بلا رمز. موافق؟`,
    rememberWait: n => `بانتظار موافقة «${n}»…`, rememberDone: n => `حُفظ «${n}»: لن يُطلب الرمز بعد الآن`, rememberRefused: n => `«${n}» لم يوافق على الحفظ`,
    forgetConfirm: n => `نسيان «${n}»؟ سيُطلب الرمز مرة أخرى.`, forgotten: n => `«${n}» نسي هذا الجهاز`,
    yes: 'موافق', no: 'لا', cancel: 'إلغاء', close: 'إغلاق', send: 'إرسال', accept: 'قبول', decline: 'رفض', copy: 'نسخ', copied: 'نُسخ ✓', save: 'حفظ',
    offerTitle: 'ملفات واردة', offerBody: (n, c, s) => `«${n}» يريد إرسال ${c} ${c === 1 ? 'ملف' : 'ملفات'} (${s}):`, andMore: c => `و ${c} غيرها…`,
    textTitle: 'نص وارد', textFrom: n => `من «${n}»:`, textToSend: n => `نص إلى «${n}»`,
    to: n => `إلى «${n}»`, from: n => `من «${n}»`, textMsg: 'رسالة نصية', nFiles: c => `${c} ملفات`,
    st_waiting: 'في الانتظار', st_offer: 'بانتظار قبول المستلم', st_ask: 'بانتظار قرارك', st_running: 'جارٍ النقل',
    st_done: 'اكتمل ✓', st_declined: 'رُفض', st_cancelled: 'أُلغي', st_failed: 'فشل — انقطع الاتصال',
    rejected: 'الجهاز الآخر لا يتذكّر هذا الجهاز. استعمل الرمز.', busyTab: 'جهاز آخر بنفس الهوية متصل',
    units: ['بايت', 'ك.ب', 'م.ب', 'ج.ب'], perSec: '/ث',
    approveTitle: 'طلب اتصال', approveBody: n => `«${n}» يريد الاتصال بهذا الجهاز. اقبل فقط إن كنت أنت من كتب الرمز على ذلك الجهاز، وتأكد أن رمز التحقق نفسه ظاهر عليه:`,
    waitApproveTitle: 'بانتظار الموافقة', waitApprove: n => `اقبل الطلب على «${n}». يجب أن يظهر عليه رمز التحقق نفسه:`,
    verifyHint: 'إن اختلف الرمزان فهناك من يتوسّط الاتصال: ارفض.',
    declinedConn: 'رفض الجهاز الآخر الاتصال', busyConn: 'الجهاز الآخر مشغول بطلب آخر، أعد المحاولة بعد قليل',
    staleNote: 'لم يعد يتعرّف على هذا الجهاز — استعمل الرمز', framed: 'افتح هذه الصفحة مباشرة من عنوانها.',
    privacy: 'الخصوصية: خادم التعارف (PeerJS) وخادمَا STUN يرون عنوان IP العام ووقت الاتصال فقط، ولا يرون الملفات ولا أسماءها. لا حسابات ولا تتبّع.',
  },
  en: {
    brand: 'GT-SHARIK', sub: 'Share files directly between your devices', switchLang: 'العربية', light: '☀ Light', dark: '🌙 Dark',
    thisDevice: 'This device', deviceName: 'Device name (seen by the other side)', yourCode: 'This device’s code',
    copyLink: 'Copy connect link', newCode: 'New code', linkCopied: 'Link copied ✓',
    codeHint: 'On the other device: open this page and type this code, or scan the QR code with the phone camera.',
    connectTitle: 'Connect to a device', connect: 'Connect', devices: 'Devices',
    noDevices: 'No device connected yet.\nType the other device’s code above.',
    transfers: 'Transfers', clearFinished: 'Clear finished', noTransfers: 'No transfers yet',
    autoSave: 'Save received files to Downloads automatically',
    howItWorks: 'Files go directly between the two devices, encrypted, through no server. The internet is only used for the two devices to find each other. Keep the page open and the screen on while transferring.',
    license: 'Free software under GNU AGPL v3 — GNUTUX', projectPage: 'Project page',
    netConnecting: 'Reaching the meeting server…', netReady: 'Ready ✓', netOffline: 'No internet — retrying…',
    otherTab: 'This page is open in another tab. Close it, then reload.',
    badCode: 'Type the 6-digit code', ownCode: 'That is this device’s own code', notFound: 'No device with this code. Check it, and that the page is open on the other device.',
    connecting: 'Connecting…', connectedTo: n => `Connected to “${n}”`, disconnected: n => `Disconnected from “${n}”`,
    online: 'Online', offline: 'Offline', remembered: 'Remembered',
    sendFiles: 'Send files', sendText: 'Send text', remember: 'Remember', forget: 'Forget', dropHere: 'or drop files here',
    rememberAskTitle: 'Remember device', rememberAsk: n => `“${n}” asks that both devices remember each other and reconnect by themselves next time, without a code. OK?`,
    rememberWait: n => `Waiting for “${n}” to agree…`, rememberDone: n => `“${n}” remembered: no code from now on`, rememberRefused: n => `“${n}” did not agree`,
    forgetConfirm: n => `Forget “${n}”? The code will be needed again.`, forgotten: n => `“${n}” forgot this device`,
    yes: 'OK', no: 'No', cancel: 'Cancel', close: 'Close', send: 'Send', accept: 'Accept', decline: 'Decline', copy: 'Copy', copied: 'Copied ✓', save: 'Save',
    offerTitle: 'Incoming files', offerBody: (n, c, s) => `“${n}” wants to send ${c} file${c === 1 ? '' : 's'} (${s}):`, andMore: c => `and ${c} more…`,
    textTitle: 'Incoming text', textFrom: n => `From “${n}”:`, textToSend: n => `Text to “${n}”`,
    to: n => `To “${n}”`, from: n => `From “${n}”`, textMsg: 'Text message', nFiles: c => `${c} files`,
    st_waiting: 'Queued', st_offer: 'Waiting for the receiver to accept', st_ask: 'Waiting for your answer', st_running: 'Transferring',
    st_done: 'Done ✓', st_declined: 'Declined', st_cancelled: 'Cancelled', st_failed: 'Failed — connection lost',
    rejected: 'The other device does not remember this one. Use the code.', busyTab: 'Another device with the same identity is connected',
    units: ['B', 'KB', 'MB', 'GB'], perSec: '/s',
    approveTitle: 'Connection request', approveBody: n => `“${n}” wants to connect to this device. Accept only if you typed the code on that device yourself, and check it shows the same verification code:`,
    waitApproveTitle: 'Waiting for approval', waitApprove: n => `Accept the request on “${n}”. It must show the same verification code:`,
    verifyHint: 'If the two codes differ, someone is in the middle of the connection: decline.',
    declinedConn: 'The other device declined', busyConn: 'The other device is busy with another request, try again shortly',
    staleNote: 'No longer recognises this device — use the code', framed: 'Open this page directly from its address.',
    privacy: 'Privacy: the meeting server (PeerJS) and the STUN servers only see your public IP address and when you connect, never the files or their names. No accounts, no tracking.',
  },
};

// ------------------------------------------------------------------ storage & state

const store = {
  get(k, d) { try { const v = localStorage.getItem('sharik.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('sharik.' + k, JSON.stringify(v)); } catch (e) {} },
};

const $ = id => document.getElementById(id);
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
const randHex = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const randCode = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isMobile = /Android|iPhone|iPad|Mobi/i.test(navigator.userAgent);

function guessName() {
  const ua = navigator.userAgent;
  const os = /Android/i.test(ua) ? 'Android' : /iPhone|iPad/i.test(ua) ? 'iPhone' : /Windows/i.test(ua) ? 'Windows'
    : /Mac OS/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : 'Web';
  return os + '-' + randHex(1).toUpperCase();
}

const S = {
  lang: store.get('lang', (navigator.language || '').startsWith('ar') ? 'ar' : 'en'),
  theme: document.documentElement.dataset.theme,
  deviceId: store.get('deviceId', null) || (() => { const id = randHex(12); store.set('deviceId', id); return id; })(),
  name: store.get('name', null) || (() => { const n = guessName(); store.set('name', n); return n; })(),
  type: isMobile ? 'phone' : 'desktop',
  remembered: store.get('remembered', []).map(r => ({ id: r.id, name: r.name, type: r.type, stale: !!r.stale })),   // keys are in IndexedDB
  autoSave: store.get('autoSave', true),
  code: null,
  mainPeer: null, codePeer: null,
  net: 'connecting',
  peers: new Map(),       // device id → {id, name, type, conn, initiator, out: [], outActive, inActive, rememberPending}
  transfers: [],
  modals: [],
};
const t = () => T[S.lang];
const dbg = (...a) => { if (window.__gtmDebug) console.log('[gtm]', ...a); };

// ------------------------------------------------------------------ crypto helpers
//
// Remembered devices share a secret key. It is kept in IndexedDB as a non-extractable CryptoKey:
// scripts can use it but can never read its bytes, even other pages on the same github.io origin.

const keyStore = {
  db: null,
  open() {
    return this.db || (this.db = new Promise((res, rej) => {
      const r = indexedDB.open('sharik', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('keys');
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    }));
  },
  async run(mode, fn) {
    const db = await this.open();
    return new Promise((res, rej) => {
      const tx = db.transaction('keys', mode); const req = fn(tx.objectStore('keys'));
      tx.oncomplete = () => res(req && req.result); tx.onerror = () => rej(tx.error);
    });
  },
  get(id) { return this.run('readonly', st => st.get(id)); },
  put(id, key) { return this.run('readwrite', st => st.put(key, id)); },
  del(id) { return this.run('readwrite', st => st.delete(id)); },
};

const enc = s => new TextEncoder().encode(s);
const unhex = h => new Uint8Array(h.match(/../g).map(x => parseInt(x, 16)));
const importSecret = secretHex => crypto.subtle.importKey('raw', unhex(secretHex), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
async function macSign(key, msg) { return hex(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc(msg)))); }
async function macVerify(key, msg, sigHex) {
  if (typeof sigHex !== 'string' || !/^[0-9a-f]{64}$/.test(sigHex)) return false;
  return crypto.subtle.verify('HMAC', key, unhex(sigHex), enc(msg));   // constant time
}
async function sha256hex(s) { return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', enc(s)))); }

/**
 * The DTLS certificate fingerprints of this very connection (ours and theirs, sorted).
 * Whoever sits in the middle (for example the signalling server) has a different one on each side,
 * so proofs that include it, and the verification code made from it, do not match.
 */
function dtlsBinding(conn) {
  const pc = conn.peerConnection;
  const fp = d => { const m = d && d.sdp && d.sdp.match(/a=fingerprint:(\S+) ([0-9A-Fa-f:]+)/); return m ? (m[1] + ' ' + m[2]).toUpperCase() : ''; };
  const a = fp(pc && pc.localDescription), b = fp(pc && pc.remoteDescription);
  return a && b ? [a, b].sort().join('|') : null;
}
async function verifyCode(binding) { const h = await sha256hex('sharik-verify|' + binding); return String(parseInt(h.slice(0, 8), 16) % 10000).padStart(4, '0'); }

// ------------------------------------------------------------------ PeerJS

function makePeer(id, onOpen, onTaken) {
  const p = new Peer(id, { config: ICE, debug: 0 });
  p.on('open', () => { onOpen && onOpen(); render(); });
  p.on('connection', conn => incoming(conn, p === S.codePeer ? 'code' : 'device'));
  p.on('disconnected', () => {
    if (p._retired) return;
    setNet('offline'); setTimeout(() => { if (!p.destroyed && !p._retired) p.reconnect(); }, 3000);
  });
  p.on('error', err => {
    if (err.type === 'unavailable-id') { onTaken && onTaken(); return; }
    if (err.type === 'peer-unavailable') { pendingFail(err); return; }
    if (err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error' || err.type === 'socket-closed') setNet('offline');
    console.warn('peer error', err.type, err);
  });
  return p;
}

function setNet(v) { S.net = v; renderStatus(); }

function startMain(tries = 0) {
  // after a reload the server may still hold our id for a few seconds: retry before blaming another tab
  S.mainPeer = makePeer(PREFIX + 'd-' + S.deviceId, () => { setNet('ready'); reconnectRemembered(); }, () => {
    S.mainPeer.destroy();
    if (tries < 4) setTimeout(() => startMain(tries + 1), 2500); else setNet('tab');
  });
}

function startCode(code) {
  const old = S.codePeer;
  if (old) {
    // the old code stops working at once, but a device that just connected through it stays connected
    old._retired = true;
    const live = Object.values(old.connections || {}).some(list => list.some(c => c.open));
    if (live) old.disconnect(); else old.destroy();
    S.codePeer = null;
  }
  S.code = code || randCode();
  renderCode();
  const p = makePeer(PREFIX + 'c-' + S.code, () => { if (S.net !== 'tab') setNet('ready'); }, () => startCode());
  S.codePeer = p;
}

// outgoing connections waiting to open: peerjs id → {resolve/reject, timer}
const pending = new Map();
function pendingFail(err) {
  const m = String(err.message || '').match(/gtsk-v1-[a-z]-[0-9a-f]+/);
  const key = m ? m[0] : null;
  for (const [id, p] of pending) if (!key || id === key) { p.fail('notfound'); }
}

function connectTo(peerjsId, mode) {
  return new Promise((resolve, reject) => {
    if (!S.mainPeer || S.mainPeer.disconnected) return reject(new Error('offline'));
    const conn = S.mainPeer.connect(peerjsId, { serialization: 'raw', reliable: true });
    let timer = setTimeout(() => entry.fail('timeout'), 15000);
    let waitModal = null;
    const entry = {
      fail(why) {
        clearTimeout(timer); pending.delete(peerjsId); if (waitModal) closeModalFor(waitModal);
        try { conn.close(); } catch (e) {} reject(new Error(why));
      },
      ok(info) { clearTimeout(timer); pending.delete(peerjsId); if (waitModal) closeModalFor(waitModal); resolve(info); },
    };
    pending.set(peerjsId, entry);
    conn.on('error', () => entry.fail('error'));
    conn.on('close', () => { if (pending.get(peerjsId) === entry) entry.fail('closed'); });
    let stage = 'challenge', nonceC = randHex(16), challenge = null, key = null, binding = null;
    conn.on('data', async raw => {
      if (stage === 'live' || stage === 'busy') return;
      const m = parse(raw); if (!m) return;
      if (stage === 'challenge' && m.t === 'challenge') {
        if (typeof m.n !== 'string' || typeof m.id !== 'string' || !/^[0-9a-f]{24}$/.test(m.id)) return entry.fail('protocol');
        stage = 'busy';
        challenge = m;
        binding = dtlsBinding(conn);
        if (!binding) return entry.fail('protocol');
        const hello = { t: 'hello', mode, id: S.deviceId, name: S.name, type: S.type, nc: nonceC };
        if (mode === 'known') {
          key = await keyStore.get(m.id).catch(() => null);
          if (!key) return entry.fail('nokey');
          hello.proof = await macSign(key, ['c', m.n, nonceC, S.deviceId, m.id, binding].join('|'));
        } else {
          // the other device must approve; meanwhile both screens show the same verification code
          clearTimeout(timer); timer = setTimeout(() => entry.fail('timeout'), 120000);
          const vc = await verifyCode(binding);
          waitModal = {};
          const c = t();
          openModal({ tr: waitModal, html: `<h3>${esc(c.waitApproveTitle)}</h3><p>${esc(c.waitApprove(String(m.name || '?').slice(0, 40)))}</p>
            <div class="vcode" dir="ltr">${vc}</div><p class="muted">${esc(c.verifyHint)}</p>`,
            buttons: [{ label: c.cancel, cls: 'ghost', act: () => entry.fail('cancelled') }] });
        }
        sendJ(conn, hello);
        stage = 'welcome';
      } else if (stage === 'welcome' && m.t === 'welcome') {
        if (mode === 'known' && !(await macVerify(key, ['s', challenge.n, nonceC, challenge.id, S.deviceId, binding].join('|'), m.proof))) {
          return entry.fail('impostor');      // it answered on the stable id but does not hold our shared key
        }
        stage = 'live';
        const info = { id: challenge.id, name: String(challenge.name || '?').slice(0, 40), type: challenge.type === 'phone' ? 'phone' : 'desktop' };
        entry.ok(info);
        attach(conn, info, true, mode === 'known');
      } else if (m.t === 'reject') {
        entry.fail(['unknown', 'declined', 'busy'].includes(m.why) ? m.why : 'rejected');
      }
    });
  });
}

let approving = 0, declines = 0;

/** A connection arrived on one of our two ids. We send a challenge and wait for hello. */
function incoming(conn, via) {
  if (conn.serialization !== 'raw') { conn.close(); return; }
  const nonce = randHex(16);
  let done = false;
  const timer = setTimeout(() => { if (!done) conn.close(); }, 15000);
  const reject = why => { sendJ(conn, { t: 'reject', why }); setTimeout(() => conn.close(), 500); };
  conn.on('open', () => sendJ(conn, { t: 'challenge', n: nonce, id: S.deviceId, name: S.name, type: S.type, via }));
  conn.on('data', async raw => {
    if (done) return;
    const m = parse(raw);
    if (!m || m.t !== 'hello' || typeof m.id !== 'string' || !/^[0-9a-f]{24}$/.test(m.id) || m.id === S.deviceId
      || typeof m.nc !== 'string' || !/^[0-9a-f]{32}$/.test(m.nc)) return;
    done = true; clearTimeout(timer);
    const info = { id: m.id, name: String(m.name || '?').slice(0, 40), type: m.type === 'phone' ? 'phone' : 'desktop' };
    const binding = dtlsBinding(conn);
    if (!binding) return reject('protocol');
    if (m.mode === 'code' && via === 'code') {
      if (approving) return reject('busy');          // one request at a time
      approving++;
      const vc = await verifyCode(binding);
      const c = t();
      const token = {};
      let answered = false;
      const answer = ok => {
        if (answered) return; answered = true; approving--;
        if (!conn.open) return;
        if (ok) {
          declines = 0;
          sendJ(conn, { t: 'welcome' });
          attach(conn, info, false, false);
        } else {
          reject('declined');
        }
        startCode();          // a code is good for one connection
      };
      conn.on('close', () => { if (!answered) { closeModalFor(token); answered = true; approving--; } });
      openModal({ tr: token, html: `<h3>${esc(c.approveTitle)}</h3><p>${esc(c.approveBody(info.name))}</p>
          <div class="vcode" dir="ltr">${vc}</div><p class="muted">${esc(c.verifyHint)}</p>`,
        buttons: [{ label: c.decline, cls: 'ghost', act: () => answer(false) }, { label: c.accept, act: () => answer(true) }] });
      setTimeout(() => { if (!answered) { closeModalFor(token); answer(false); } }, 110000);
    } else if (m.mode === 'known' && via === 'device') {
      const r = S.remembered.find(x => x.id === m.id);
      const key = r ? await keyStore.get(r.id).catch(() => null) : null;
      if (key && await macVerify(key, ['c', nonce, m.nc, m.id, S.deviceId, binding].join('|'), m.proof)) {
        sendJ(conn, { t: 'welcome', proof: await macSign(key, ['s', nonce, m.nc, S.deviceId, m.id, binding].join('|')) });
        if (r.name !== info.name) { r.name = info.name; saveRemembered(); }
        attach(conn, info, false, true);
      } else {
        reject('unknown');
      }
    } else {
      reject('mode');
    }
  });
}

function reconnectRemembered() {
  for (const r of S.remembered) {
    const p = S.peers.get(r.id);
    if (p && p.conn && p.conn.open) continue;
    if (pending.has(PREFIX + 'd-' + r.id)) continue;
    connectTo(PREFIX + 'd-' + r.id, 'known').then(() => { if (r.stale) { r.stale = false; saveRemembered(); } }).catch(e => {
      // never delete a key because of what an unauthenticated answer says: only mark it, the user decides
      if ((e.message === 'unknown' || e.message === 'impostor') && !r.stale) { r.stale = true; saveRemembered(); render(); }
    });
  }
}
setInterval(() => { if (S.net === 'ready') reconnectRemembered(); }, RETRY_MS);

// ------------------------------------------------------------------ a live connection with a device

function attach(conn, info, initiator, known) {
  dbg('attach', info.id, 'initiator', initiator, 'known', known);
  const old = S.peers.get(info.id);
  if (old && old.conn && old.conn.open && old.conn !== conn) {
    // both sides connected at once: keep the connection started by the smaller id
    const keepNew = (initiator ? S.deviceId : info.id) < (old.initiator ? S.deviceId : info.id);
    dbg('duplicate', info.id, 'keepNew', keepNew);
    if (!keepNew) { conn.close(); return; }
    old.conn.removeAllListeners && old.conn.removeAllListeners('close');
    old.conn.close();
  }
  const p = old || { out: [], outActive: null, inActive: null };
  Object.assign(p, info, { conn, initiator, lastSeen: Date.now() });
  S.peers.set(info.id, p);
  conn.removeAllListeners && conn.removeAllListeners('data');
  conn.on('data', raw => onData(p, raw));
  conn.on('close', () => onClose(p, conn));
  conn.on('error', () => onClose(p, conn));
  if (!known) toast(t().connectedTo(p.name));
  render();
  pump(p);
}

function onClose(p, conn) {
  dbg('close', p.id, 'current', p.conn === conn, new Error().stack.split('\n')[2]);
  if (p.conn !== conn) return;
  p.conn = null;
  for (const tr of S.transfers) if (tr.peer === p.id && !finished(tr)) { tr.state = 'failed'; abortIncoming(tr); closeModalFor(tr); }
  p.outActive = null; p.inActive = null; p.out = [];
  if (!isRemembered(p.id)) S.peers.delete(p.id);
  toast(t().disconnected(p.name));
  render();
  releaseWakeLock();
}

// heartbeat: a device that vanished without closing (screen off, Wi-Fi lost) is noticed within 20 s
setInterval(() => {
  for (const p of S.peers.values()) {
    if (!p.conn || !p.conn.open) continue;
    if (Date.now() - p.lastSeen > 20000) { const c = p.conn; try { c.close(); } catch (e) {} onClose(p, c); continue; }
    sendJ(p.conn, { t: 'ping' });
  }
}, 5000);
// tell the others at once when this page goes away
window.addEventListener('pagehide', () => { for (const p of S.peers.values()) if (p.conn) try { p.conn.close(); } catch (e) {} });

const isRemembered = id => S.remembered.some(r => r.id === id);
function saveRemembered() { store.set('remembered', S.remembered.map(r => ({ id: r.id, name: r.name, type: r.type, stale: r.stale }))); }

function parse(raw) {
  if (typeof raw !== 'string') return null;
  try { const m = JSON.parse(raw); return m && typeof m.t === 'string' ? m : null; } catch (e) { return null; }
}
function sendJ(conn, obj) { try { conn.send(JSON.stringify(obj)); } catch (e) {} }

async function onData(p, raw) {
  p.lastSeen = Date.now();
  if (typeof raw !== 'string') { onChunk(p, raw); return; }
  const m = parse(raw); if (!m) return;
  const tr = m.tid ? S.transfers.find(x => x.tid === m.tid && x.peer === p.id) : null;
  switch (m.t) {
    case 'offer': return onOffer(p, m);
    case 'text': {
      const x = newTransfer(p, false, { tid: m.tid, text: String(m.text).slice(0, 100000), state: 'done' });
      sendJ(p.conn, { t: 'saved', tid: m.tid });
      showText(p, x.text);
      return render();
    }
    case 'accept': if (tr && tr.out && tr.state === 'offer') sendFiles(p, tr); return;
    case 'decline': if (tr && tr.out) { tr.state = 'declined'; p.outActive = null; render(); pump(p); } return;
    case 'saved': if (tr && tr.out) { tr.state = 'done'; tr.doneBytes = tr.total; tr.blobs = null; p.outActive = null; render(); pump(p); releaseWakeLock(); } return;
    case 'cancel':
      if (tr && !finished(tr)) {
        tr.state = 'cancelled'; abortIncoming(tr);
        if (p.outActive === tr) p.outActive = null;
        if (p.inActive === tr) p.inActive = null;
        closeModalFor(tr); render(); pump(p);
      }
      return;
    case 'file': if (tr && p.inActive === tr) { tr.cur = m.i; tr.curGot = 0; tr.parts = []; tr.partsBytes = 0; } return;
    case 'file-end': if (tr && p.inActive === tr) finishFile(p, tr, m.i); return;
    case 'done':
      if (tr && p.inActive === tr) { tr.state = 'done'; p.inActive = null; sendJ(p.conn, { t: 'saved', tid: tr.tid }); render(); releaseWakeLock(); }
      return;
    case 'remember-ask': return onRememberAsk(p, m);
    case 'remember-ok':
      if (p.rememberPending) {
        const sec = p.rememberPending; p.rememberPending = null;
        addRemembered(p, sec).then(() => { toast(t().rememberDone(p.name)); render(); });
      }
      return;
    case 'remember-no': p.rememberPending = null; toast(t().rememberRefused(p.name)); render(); return;
    case 'forget':
      S.remembered = S.remembered.filter(r => r.id !== p.id); saveRemembered(); keyStore.del(p.id).catch(() => {});
      toast(t().forgotten(p.name)); render(); return;
  }
}

// ------------------------------------------------------------------ transfers

let tidSeq = 0;
function newTransfer(p, out, extra) {
  const tr = Object.assign({ tid: extra && extra.tid || randHex(8), peer: p.id, peerName: p.name, out, files: [], total: 0, doneBytes: 0,
    state: 'waiting', saved: [], started: Date.now(), seq: ++tidSeq }, extra);
  S.transfers.unshift(tr);
  return tr;
}
const finished = tr => ['done', 'declined', 'cancelled', 'failed'].includes(tr.state);

function queueFiles(p, fileList) {
  const files = Array.from(fileList).filter(f => f && f.size >= 0);
  if (!files.length) return;
  const tr = newTransfer(p, true, { files: files.map(f => ({ name: f.name, size: f.size, type: f.type })), total: files.reduce((a, f) => a + f.size, 0) });
  tr.blobs = files;
  p.out.push(tr);
  render();
  pump(p);
}

function queueText(p, text) {
  const tr = newTransfer(p, true, { text });
  p.out.push(tr);
  render();
  pump(p);
}

function pump(p) {
  if (!p.conn || !p.conn.open || p.outActive) return;
  const tr = p.out.shift();
  if (!tr) return;
  if (finished(tr)) return pump(p);
  p.outActive = tr;
  if (tr.text !== undefined) {
    tr.state = 'offer';
    sendJ(p.conn, { t: 'text', tid: tr.tid, text: tr.text });
  } else {
    tr.state = 'offer';
    sendJ(p.conn, { t: 'offer', tid: tr.tid, files: tr.files });
  }
  render();
}

function waitDrain(dc) {
  if (!dc || dc.bufferedAmount < HIGH_WATER) return Promise.resolve();
  return new Promise(res => {
    dc.bufferedAmountLowThreshold = LOW_WATER;
    const done = () => { dc.removeEventListener('bufferedamountlow', done); clearInterval(iv); res(); };
    const iv = setInterval(() => { if (!dc || dc.readyState !== 'open' || dc.bufferedAmount < LOW_WATER) done(); }, 250);
    dc.addEventListener('bufferedamountlow', done);
  });
}

async function sendFiles(p, tr) {
  tr.state = 'running'; tr.started = Date.now(); render();
  holdWakeLock();
  const conn = p.conn;
  try {
    for (let i = 0; i < tr.blobs.length; i++) {
      const f = tr.blobs[i];
      sendJ(conn, { t: 'file', tid: tr.tid, i });
      for (let off = 0; off < f.size; off += CHUNK) {
        if (tr.state !== 'running' || p.conn !== conn) return;
        await waitDrain(conn.dataChannel);
        const buf = await f.slice(off, off + CHUNK).arrayBuffer();
        if (tr.state !== 'running' || p.conn !== conn) return;
        conn.send(buf);
        tr.doneBytes += buf.byteLength;
        tick();
      }
      sendJ(conn, { t: 'file-end', tid: tr.tid, i });
    }
    sendJ(conn, { t: 'done', tid: tr.tid });
    tr.state = 'running';     // until the receiver says "saved"
    render();
  } catch (e) {
    console.warn(e);
    if (!finished(tr)) { tr.state = 'failed'; sendJ(conn, { t: 'cancel', tid: tr.tid }); p.outActive = null; render(); pump(p); }
  }
}

function onOffer(p, m) {
  if (!Array.isArray(m.files) || m.files.length > 10000 || p.inActive) { sendJ(p.conn, { t: 'decline', tid: m.tid }); return; }
  const files = m.files.map(f => ({ name: safeName(f.name), size: Math.max(0, Number(f.size) || 0), type: String(f.type || '') }));
  const tr = newTransfer(p, false, { tid: String(m.tid), files, total: files.reduce((a, f) => a + f.size, 0), state: 'ask' });
  render();
  const answer = ok => {
    if (finished(tr) || !p.conn) return;
    if (ok) {
      tr.state = 'running'; tr.started = Date.now(); p.inActive = tr; holdWakeLock();
      sendJ(p.conn, { t: 'accept', tid: tr.tid });
    } else {
      tr.state = 'declined'; sendJ(p.conn, { t: 'decline', tid: tr.tid });
    }
    render();
  };
  const c = t();
  const list = files.slice(0, 6).map(f => `<li>${esc(f.name)} <span class="muted">(${size(f.size)})</span></li>`).join('')
    + (files.length > 6 ? `<li class="muted">${esc(c.andMore(files.length - 6))}</li>` : '');
  openModal({
    tr,
    html: `<h3>${esc(c.offerTitle)}</h3><p>${esc(c.offerBody(p.name, files.length, size(tr.total)))}</p><ul>${list}</ul>`,
    buttons: [{ label: c.decline, cls: 'ghost', act: () => answer(false) }, { label: c.accept, act: () => answer(true) }],
  });
}

function onChunk(p, data) {
  const tr = p.inActive;
  if (!tr || tr.cur === undefined) return;
  const buf = data instanceof ArrayBuffer ? data : (data.buffer || data);
  const f = tr.files[tr.cur];
  tr.curGot += buf.byteLength;
  if (tr.curGot > f.size) { cancelTransfer(tr); return; }
  tr.parts.push(buf);
  tr.partsBytes += buf.byteLength;
  if (tr.partsBytes >= COMPACT) { tr.parts = [new Blob(tr.parts)]; tr.partsBytes = 0; }
  tr.doneBytes += buf.byteLength;
  tick();
}

function finishFile(p, tr, i) {
  const f = tr.files[i];
  if (!f || tr.curGot !== f.size) { cancelTransfer(tr); return; }
  // always plain bytes: a received "text/html" must never open as a page of this site (it could read our keys)
  const blob = new Blob(tr.parts, { type: 'application/octet-stream' });
  tr.parts = []; tr.partsBytes = 0; tr.cur = undefined;
  const url = URL.createObjectURL(blob);
  tr.saved.push({ name: f.name, url, size: f.size });
  if (S.autoSave) download(url, f.name);
  render();
}

function abortIncoming(tr) { tr.parts = []; tr.partsBytes = 0; tr.cur = undefined; }

function cancelTransfer(tr) {
  if (finished(tr)) return;
  const p = S.peers.get(tr.peer);
  tr.state = 'cancelled';
  abortIncoming(tr);
  if (p) {
    if (p.conn) sendJ(p.conn, { t: 'cancel', tid: tr.tid });
    if (p.outActive === tr) p.outActive = null;
    if (p.inActive === tr) p.inActive = null;
    p.out = p.out.filter(x => x !== tr);
    pump(p);
  }
  closeModalFor(tr);
  render();
}

function download(url, name) {
  const a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
}

function safeName(n) {
  n = String(n || 'file').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '').replace(/^\.+/, '').trim();
  return (n || 'file').slice(0, 200);
}

function size(b) {
  const u = t().units;
  if (b < 1024) return b + ' ' + u[0];
  if (b < 1048576) return (b / 1024).toFixed(1) + ' ' + u[1];
  if (b < 1073741824) return (b / 1048576).toFixed(1) + ' ' + u[2];
  return (b / 1073741824).toFixed(2) + ' ' + u[3];
}

// keep the screen on during transfers where the browser allows it
let wakeLock = null;
async function holdWakeLock() { try { if (!wakeLock && navigator.wakeLock) wakeLock = await navigator.wakeLock.request('screen'); } catch (e) {} }
function releaseWakeLock() {
  if (S.transfers.some(tr => tr.state === 'running')) return;
  if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
}

// ------------------------------------------------------------------ remembering

function askRemember(p) {
  if (!p.conn || p.rememberPending) return;
  p.rememberPending = randHex(32);
  sendJ(p.conn, { t: 'remember-ask', secret: p.rememberPending });
  toast(t().rememberWait(p.name));
  render();
}

function onRememberAsk(p, m) {
  if (typeof m.secret !== 'string' || !/^[0-9a-f]{64}$/.test(m.secret)) return;
  const c = t();
  openModal({
    html: `<h3>${esc(c.rememberAskTitle)}</h3><p>${esc(c.rememberAsk(p.name))}</p>`,
    buttons: [
      { label: c.no, cls: 'ghost', act: () => sendJ(p.conn, { t: 'remember-no' }) },
      { label: c.yes, act: () => addRemembered(p, m.secret).then(() => { sendJ(p.conn, { t: 'remember-ok' }); toast(c.rememberDone(p.name)); render(); })
        .catch(() => sendJ(p.conn, { t: 'remember-no' })) },
    ],
  });
}

async function addRemembered(p, secretHex) {
  await keyStore.put(p.id, await importSecret(secretHex));
  S.remembered = S.remembered.filter(r => r.id !== p.id);
  S.remembered.push({ id: p.id, name: p.name, type: p.type, stale: false });
  saveRemembered();
}

function forgetDevice(id) {
  const r = S.remembered.find(x => x.id === id);
  const p = S.peers.get(id);
  if (!confirm(t().forgetConfirm(r ? r.name : (p && p.name) || '?'))) return;
  if (p && p.conn) sendJ(p.conn, { t: 'forget' });
  S.remembered = S.remembered.filter(x => x.id !== id);
  saveRemembered();
  keyStore.del(id).catch(() => {});
  if (p && !p.conn) S.peers.delete(id);
  render();
}

// ------------------------------------------------------------------ connecting by code

async function connectByCode(raw) {
  const code = String(raw).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/\D/g, '');
  const err = $('connectError');
  err.textContent = '';
  if (code.length !== 6) { err.textContent = t().badCode; return; }
  if (code === S.code) { err.textContent = t().ownCode; return; }
  $('connectBtn').disabled = true;
  err.textContent = '';
  $('connectBtn').textContent = t().connecting;
  try {
    await connectTo(PREFIX + 'c-' + code, 'code');
    $('codeInput').value = '';
  } catch (e) {
    const c = t();
    err.textContent = e.message === 'offline' ? c.netOffline : e.message === 'declined' ? c.declinedConn : e.message === 'busy' ? c.busyConn
      : e.message === 'cancelled' ? '' : c.notFound;
  } finally {
    $('connectBtn').disabled = false;
    $('connectBtn').textContent = t().connect;
  }
}

// ------------------------------------------------------------------ interface

function toast(msg) {
  const el = $('toast');
  el.textContent = msg; el.classList.add('show');
  clearTimeout(toast.timer); toast.timer = setTimeout(() => el.classList.remove('show'), 3500);
}

function openModal(m) { S.modals.push(m); showModal(); }
function closeModalFor(tr) {
  const top = S.modals[0];
  S.modals = S.modals.filter(m => m.tr !== tr);
  if (top && top.tr === tr) showModal();
}
function showModal() {
  const box = $('modal'), dlg = $('dialog');
  const m = S.modals[0];
  if (!m) { box.hidden = true; dlg.innerHTML = ''; return; }
  dlg.innerHTML = m.html + '<div class="row"></div>';
  const row = dlg.querySelector('.row:last-child');
  m.buttons.forEach(b => {
    const el = document.createElement('button');
    el.className = 'btn ' + (b.cls || ''); el.type = 'button'; el.textContent = b.label;
    el.onclick = () => { if (b.keep && b.act() === false) return; S.modals.shift(); if (!b.keep) b.act(); showModal(); };
    row.appendChild(el);
  });
  box.hidden = false;
  if (m.onShow) m.onShow(dlg);
  const focus = dlg.querySelector('textarea, .btn:last-child'); focus && focus.focus();
}

function showText(p, text) {
  const c = t();
  openModal({
    html: `<h3>${esc(c.textTitle)}</h3><p class="muted">${esc(c.textFrom(p.name))}</p><pre>${esc(text)}</pre>`,
    buttons: [{ label: c.close, cls: 'ghost', act: () => {} },
      { label: c.copy, keep: true, act: () => { navigator.clipboard && navigator.clipboard.writeText(text); toast(c.copied); return false; } }],
  });
}

function askText(p) {
  const c = t();
  openModal({
    html: `<h3>${esc(c.textToSend(p.name))}</h3><textarea id="textToSend" maxlength="100000"></textarea>`,
    buttons: [{ label: c.cancel, cls: 'ghost', act: () => {} },
      { label: c.send, keep: true, act: () => {
        const v = $('textToSend').value;
        if (!v.trim()) return false;
        queueText(p, v);
        return true;
      } }],
  });
}

let pickFor = null;
function pickFiles(p) { pickFor = p.id; $('filePicker').value = ''; $('filePicker').click(); }

function applyTexts() {
  const c = t();
  document.documentElement.lang = S.lang;
  document.documentElement.dir = S.lang === 'ar' ? 'rtl' : 'ltr';
  document.querySelectorAll('[data-i18n]').forEach(el => { const v = c[el.dataset.i18n]; if (typeof v === 'string') el.textContent = v; });
  $('langBtn').textContent = c.switchLang;
  $('themeBtn').textContent = S.theme === 'dark' ? c.light : c.dark;
  document.title = S.lang === 'ar' ? 'شارك — GT-SHARIK' : 'GT-SHARIK — شارك';
}

function renderStatus() {
  const el = $('netStatus'), c = t();
  el.className = 'status ' + (S.net === 'ready' ? 'ok' : S.net === 'connecting' ? '' : 'bad');
  el.textContent = S.net === 'ready' ? c.netReady : S.net === 'tab' ? c.otherTab : S.net === 'offline' ? c.netOffline : c.netConnecting;
}

function connectLink() { return location.origin + location.pathname + '?c=' + S.code; }

function renderCode() {
  $('myCode').textContent = S.code ? S.code.slice(0, 3) + ' ' + S.code.slice(3) : '··· ···';
  const box = $('qr');
  box.innerHTML = '';
  if (S.code && typeof qrcode === 'function') {
    const q = qrcode(0, 'M'); q.addData(connectLink()); q.make();
    box.innerHTML = q.createSvgTag({ cellSize: 3, margin: 0, scalable: true });
  }
}

function typeIcon(type) { return type === 'phone' ? '📱' : '💻'; }

function renderDevices() {
  const c = t(), box = $('devices');
  const ids = new Set([...S.peers.keys(), ...S.remembered.map(r => r.id)]);
  if (!ids.size) { box.innerHTML = `<div class="empty">${esc(c.noDevices)}</div>`; return; }
  box.innerHTML = [...ids].map(id => {
    const p = S.peers.get(id), r = S.remembered.find(x => x.id === id);
    const on = !!(p && p.conn && p.conn.open);
    const name = (p && p.name) || (r && r.name) || '?';
    const type = (p && p.type) || (r && r.type);
    const sub = (on ? `<span class="sub ok">● ${esc(c.online)}</span>` : `<span class="sub">○ ${esc(c.offline)}</span>`)
      + (r ? ` <span class="sub">· ✓ ${esc(c.remembered)}</span>` : '')
      + (r && r.stale && !on ? `<div class="sub bad">${esc(c.staleNote)}</div>` : '');
    const acts = on
      ? `<button class="btn small" data-act="files" data-id="${id}">${esc(c.sendFiles)}</button>
         <button class="btn small ghost" data-act="text" data-id="${id}">${esc(c.sendText)}</button>
         ${r ? `<button class="btn small danger" data-act="forget" data-id="${id}">${esc(c.forget)}</button>`
             : `<button class="btn small ghost" data-act="remember" data-id="${id}" ${p.rememberPending ? 'disabled' : ''}>${esc(c.remember)}</button>`}`
      : `<button class="btn small danger" data-act="forget" data-id="${id}">${esc(c.forget)}</button>`;
    return `<div class="item ${on ? '' : 'off'}" data-drop="${on ? id : ''}">
      <span class="ic">${typeIcon(type)}</span>
      <div class="main"><div class="name">${esc(name)}</div><div>${sub}</div>${on && !isMobile ? `<div class="sub">${esc(c.dropHere)}</div>` : ''}</div>
      <div class="acts">${acts}</div></div>`;
  }).join('');
}

function transferLine(tr) {
  const c = t();
  if (tr.text !== undefined) return c.textMsg;
  if (tr.files.length === 1) return tr.files[0].name + ' · ' + size(tr.total);
  return c.nFiles(tr.files.length) + ' · ' + size(tr.total);
}

function renderTransfers() {
  const c = t(), box = $('transfers');
  $('clearBtn').hidden = !S.transfers.some(finished);
  if (!S.transfers.length) { box.innerHTML = `<div class="empty">${esc(c.noTransfers)}</div>`; return; }
  box.innerHTML = S.transfers.map(tr => {
    const pct = tr.total ? Math.min(100, tr.doneBytes / tr.total * 100) : 0;
    const secs = (Date.now() - tr.started) / 1000;
    const speed = tr.state === 'running' && secs > 0.5 ? ' · ' + size(Math.round(tr.doneBytes / secs)) + c.perSec : '';
    const bad = ['failed', 'declined', 'cancelled'].includes(tr.state);
    const status = tr.state === 'running' && tr.total ? `${size(tr.doneBytes)} / ${size(tr.total)}${speed}` : c['st_' + tr.state];
    const saved = tr.saved.length ? `<div class="saved">${tr.saved.map(s => `<a href="${s.url}" download="${esc(s.name)}">⬇ ${esc(s.name)}</a>`).join('')}</div>` : '';
    return `<div class="item" data-tid="${esc(tr.tid)}">
      <span class="ic">${tr.out ? '⬆' : '⬇'}</span>
      <div class="main"><div class="name">${esc(tr.out ? c.to(tr.peerName) : c.from(tr.peerName))}</div>
        <div class="sub">${esc(transferLine(tr))}</div>
        <div class="sub ${bad ? 'bad' : tr.state === 'done' ? 'ok' : ''}" data-status>${esc(status)}</div>
        ${tr.state === 'running' && tr.total ? `<div class="bar"><i style="width:${pct.toFixed(1)}%"></i></div>` : ''}</div>
      <div class="acts">${finished(tr) ? '' : `<button class="btn small ghost" data-act="cancel" data-tid="${esc(tr.tid)}">${esc(c.cancel)}</button>`}</div>
      ${saved}</div>`;
  }).join('');
}

function render() { applyTexts(); renderStatus(); renderDevices(); renderTransfers(); }

// progress without rebuilding the whole list too often
let tickTimer = null;
function tick() { if (!tickTimer) tickTimer = setTimeout(() => { tickTimer = null; renderTransfers(); }, 250); }

// ------------------------------------------------------------------ events

$('langBtn').onclick = () => { S.lang = S.lang === 'ar' ? 'en' : 'ar'; store.set('lang', S.lang); render(); showModal(); };
$('themeBtn').onclick = () => {
  S.theme = S.theme === 'dark' ? 'light' : 'dark'; store.set('theme', S.theme);
  document.documentElement.dataset.theme = S.theme;
  document.querySelector('meta[name=theme-color]').content = S.theme === 'dark' ? '#081733' : '#eef5ff';
  applyTexts();
};
$('nameInput').value = S.name;
$('nameInput').onchange = e => { const v = e.target.value.trim().slice(0, 40); if (v) { S.name = v; store.set('name', v); } else e.target.value = S.name; };
$('copyLinkBtn').onclick = () => { navigator.clipboard && navigator.clipboard.writeText(connectLink()).then(() => toast(t().linkCopied)); };
$('newCodeBtn').onclick = () => startCode();
$('connectForm').onsubmit = e => { e.preventDefault(); connectByCode($('codeInput').value); };
$('codeInput').oninput = e => { const d = e.target.value.replace(/[^\d٠-٩۰-۹]/g, ''); e.target.value = d.length > 3 ? d.slice(0, 3) + ' ' + d.slice(3, 6) : d; };
$('clearBtn').onclick = () => {
  S.transfers.filter(finished).forEach(tr => tr.saved.forEach(s => URL.revokeObjectURL(s.url)));
  S.transfers = S.transfers.filter(tr => !finished(tr)); render();
};
$('autoSave').checked = S.autoSave;
$('autoSave').onchange = e => { S.autoSave = e.target.checked; store.set('autoSave', S.autoSave); };
$('filePicker').onchange = e => { const p = S.peers.get(pickFor); if (p) queueFiles(p, e.target.files); };

$('devices').onclick = e => {
  const b = e.target.closest('button[data-act]'); if (!b) return;
  const p = S.peers.get(b.dataset.id);
  if (b.dataset.act === 'files' && p) pickFiles(p);
  if (b.dataset.act === 'text' && p) askText(p);
  if (b.dataset.act === 'remember' && p) askRemember(p);
  if (b.dataset.act === 'forget') forgetDevice(b.dataset.id);
};
$('transfers').onclick = e => {
  const b = e.target.closest('button[data-act=cancel]'); if (!b) return;
  const tr = S.transfers.find(x => x.tid === b.dataset.tid); if (tr) cancelTransfer(tr);
};
// drag files onto a connected device
$('devices').addEventListener('dragover', e => { const it = e.target.closest('[data-drop]'); if (it && it.dataset.drop) { e.preventDefault(); it.classList.add('drop'); } });
$('devices').addEventListener('dragleave', e => { const it = e.target.closest('[data-drop]'); it && it.classList.remove('drop'); });
$('devices').addEventListener('drop', e => {
  const it = e.target.closest('[data-drop]'); if (!it || !it.dataset.drop) return;
  e.preventDefault(); it.classList.remove('drop');
  const p = S.peers.get(it.dataset.drop); if (p && e.dataTransfer.files.length) queueFiles(p, e.dataTransfer.files);
});
window.addEventListener('beforeunload', e => { if (S.transfers.some(tr => tr.state === 'running')) { e.preventDefault(); e.returnValue = ''; } });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.transfers.some(tr => tr.state === 'running')) holdWakeLock(); });

// ------------------------------------------------------------------ start

render();
startMain();
startCode();
// a code that stays on screen for long is easier to guess: change it every 10 minutes when nobody is asking
setInterval(() => { if (!approving) startCode(); }, 10 * 60 * 1000);
const linkCode = new URLSearchParams(location.search).get('c');
if (linkCode) {
  history.replaceState(null, '', location.pathname);
  $('codeInput').value = linkCode.slice(0, 3) + ' ' + linkCode.slice(3, 6);
  const tryConnect = () => S.net === 'ready' ? connectByCode(linkCode) : setTimeout(tryConnect, 500);
  tryConnect();
}
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

// for the automated test
if (window.__gtmDebug) window.__gtm = { S, queueFiles, queueText, connectByCode };   // automated tests only
