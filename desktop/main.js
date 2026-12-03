// شارك — GT-SHARIK desktop shell (Electron).
// The interface (app/) runs sandboxed with no Node access; this process only offers raw LAN networking
// and file saving through a narrow IPC surface. Nothing is ever loaded from the internet.
'use strict';
const { app, BrowserWindow, ipcMain, protocol, session, shell, Notification, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { Net } = require('./net');
const { Updater } = require('./updater');

// several copies on one computer (for testing): SHARIK_PROFILE=name keeps separate data
const profile = (process.env.SHARIK_PROFILE || '').replace(/[^a-zA-Z0-9_-]/g, '');
app.setName('gt-sharik');
app.setPath('userData', path.join(app.getPath('appData'), 'gt-sharik', profile || 'default'));
if (!profile && !app.requestSingleInstanceLock()) { app.quit(); }
try { fs.mkdirSync(app.getPath('userData'), { recursive: true, mode: 0o700 }); fs.chmodSync(app.getPath('userData'), 0o700); } catch (e) {}

const APP_DIR = path.join(__dirname, 'app');
// calls stay on the local network: let WebRTC use the real LAN addresses instead of mDNS names
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns');
if (process.env.SHARIK_FAKE_MEDIA) {   // automated tests only: a fake camera and microphone
  app.commandLine.appendSwitch('use-fake-device-for-media-stream');
  app.commandLine.appendSwitch('use-fake-ui-for-media-stream');
}
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json' };
let win = null;
let network = null;
const files = new Map();      // handle → {fd, tmp, final}
let fileSeq = 1;

function emit(ch, ...args) { if (win && !win.isDestroyed()) win.webContents.send(ch, ...args); }

function downloadsDir() {
  let base = app.getPath('downloads');
  if (path.resolve(base) === path.resolve(os.homedir())) base = path.join(os.homedir(), 'Downloads');   // no XDG downloads folder set
  const dir = path.join(base, 'GT-SHARIK');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function safeName(n) {
  n = String(n || 'file').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '').replace(/^\.+/, '').trim();
  if (!n) n = 'file';
  while (Buffer.byteLength(n) > 200) n = n.slice(0, -1);
  return n;
}

const RISKY = /\.(desktop|sh|bash|zsh|csh|run|bin|appimage|exe|msi|bat|cmd|com|scr|ps1|vbs|js|jar|py|pl|rb|php|deb|rpm|flatpakref|snap|apk|lnk|html?|svg|xhtml)$/i;
function inDownloads(p) {
  if (typeof p !== 'string' || !p) return false;
  const d = downloadsDir();
  const r = path.resolve(p);
  return r.startsWith(d + path.sep) && fs.existsSync(r);
}

function uniquePath(dir, name) {
  let p = path.join(dir, name);
  if (!fs.existsSync(p)) return p;
  const ext = path.extname(name), base = name.slice(0, name.length - ext.length);
  for (let i = 2; ; i++) { p = path.join(dir, `${base} (${i})${ext}`); if (!fs.existsSync(p)) return p; }
}

/** Only our own window may use the IPC surface. */
function fromApp(e) { return e.senderFrame && typeof e.senderFrame.url === 'string' && e.senderFrame.url.startsWith('app://sharik/'); }
function handle(ch, fn) { ipcMain.handle(ch, (e, ...a) => { if (!fromApp(e)) throw new Error('denied'); return fn(...a); }); }
function on(ch, fn) { ipcMain.on(ch, (e, ...a) => { if (fromApp(e)) fn(...a); }); }

function setupIpc() {
  network = new Net(emit);

  handle('app:info', () => ({ version: app.getVersion(), platform: process.platform, host: os.hostname(), user: os.userInfo().username, debug: !!process.env.SHARIK_DEBUG,
    profile, downloads: downloadsDir() }));
  handle('net:listen', p => network.listen(p));
  handle('net:connect', (h, p) => network.connect(h, p));
  handle('net:drain', id => network.drain(id));
  on('net:write', (id, data) => network.write(id, data));
  on('net:close', id => network.close(id));
  handle('net:addresses', () => network.addresses());
  handle('disc:start', info => network.startDiscovery(info));
  on('disc:update', info => network.updateInfo(info));

  // received files: written to "name.part" in Downloads/GT-SHARIK, renamed when complete
  handle('fs:open', (name, size) => {
    const dir = downloadsDir();
    try { const st = fs.statfsSync(dir); if (st.bavail * st.bsize < size) throw new Error('no space'); } catch (e) { if (e.message === 'no space') throw e; }
    const final = safeName(name);
    const tmp = path.join(dir, `.sharik-${process.pid}-${fileSeq}.part`);
    const fd = fs.openSync(tmp, 'w', 0o600);
    const h = fileSeq++;
    files.set(h, { fd, tmp, final, dir });
    return h;
  });
  handle('fs:write', (h, data) => { const f = files.get(h); if (!f) throw new Error('closed'); fs.writeSync(f.fd, data); return true; });
  handle('fs:commit', h => {
    const f = files.get(h); if (!f) throw new Error('closed');
    fs.closeSync(f.fd); files.delete(h);
    const dest = uniquePath(f.dir, f.final);
    fs.renameSync(f.tmp, dest);
    fs.chmodSync(dest, 0o644);
    return dest;
  });
  handle('fs:abort', h => { const f = files.get(h); if (!f) return; try { fs.closeSync(f.fd); fs.unlinkSync(f.tmp); } catch (e) {} files.delete(h); });
  handle('fs:show', p => { if (inDownloads(p)) shell.showItemInFolder(p); else shell.openPath(downloadsDir()); });
  // a received file that could run something (script, launcher, program) is only shown in its folder, never opened
  handle('fs:open-file', p => {
    if (!inDownloads(p)) return 'denied';
    if (RISKY.test(p)) { shell.showItemInFolder(p); return 'shown'; }
    return shell.openPath(p);
  });
  on('ui:attention', (title, body) => {
    if (!win) return;
    if (!win.isFocused()) {
      win.flashFrame(true);
      if (Notification.isSupported()) {
        const n = new Notification({ title: String(title).slice(0, 80), body: String(body).slice(0, 200), icon: path.join(__dirname, 'build', 'icon.png'), silent: false });
        n.on('click', () => { win.show(); win.focus(); });
        n.show();
      }
    }
  });
  const updater = new Updater(app);
  handle('upd:check', () => updater.check());
  handle('upd:install', () => updater.install(p => emit('upd:progress', p)));
  on('ui:focus', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1100, height: 760, minWidth: 380, minHeight: 520,
    title: 'شارك — GT-SHARIK' + (profile ? ` (${profile})` : ''),
    icon: path.join(__dirname, 'build', 'icon.png'),
    backgroundColor: '#081733',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true,
      spellcheck: false, devTools: !app.isPackaged || !!process.env.SHARIK_DEVTOOLS,
    },
  });
  Menu.setApplicationMenu(null);
  win.loadURL('app://sharik/index.html');
  // never navigate away or open other windows; https links go to the real browser
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://sharik/')) e.preventDefault(); });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.on('focus', () => win.flashFrame(false));
  win.on('closed', () => { win = null; });
}

app.whenReady().then(() => {
  // serve the interface from app:// (a secure origin, so WebCrypto, camera and microphone work)
  protocol.handle('app', req => {
    const u = new URL(req.url);
    if (u.host !== 'sharik') return new Response('not found', { status: 404 });
    const p = path.normalize(path.join(APP_DIR, decodeURIComponent(u.pathname)));
    if (!p.startsWith(APP_DIR + path.sep)) return new Response('denied', { status: 403 });
    let body;
    try { body = fs.readFileSync(p); } catch (e) { return new Response('not found', { status: 404 }); }
    const type = MIME[path.extname(p).toLowerCase()] || 'application/octet-stream';
    return new Response(body, { headers: { 'content-type': type, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' } });
  });
  // camera, microphone and notifications for our page only; nothing else
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((wc, perm, cb, details) => {
    const ok = (details.requestingUrl || '').startsWith('app://sharik/') && ['media', 'notifications', 'clipboard-sanitized-write'].includes(perm);
    cb(ok);
  });
  ses.setPermissionCheckHandler((wc, perm, origin) => origin === 'app://sharik' && ['media', 'notifications', 'clipboard-sanitized-write'].includes(perm));
  // block every request that is not our own files (no internet at all from the interface)
  ses.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(app:|data:|blob:|devtools:)/.test(d.url) }));

  setupIpc();
  createWindow();
});

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => { if (network) network.stop(); app.quit(); });
