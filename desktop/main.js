// شارك — GT-SHARIK desktop shell (Electron).
// The interface (app/) runs sandboxed with no Node access; this process only offers raw LAN networking
// and file saving through a narrow IPC surface. Nothing is ever loaded from the internet.
'use strict';
const { app, BrowserWindow, ipcMain, protocol, session, shell, Notification, Menu, Tray, nativeImage, clipboard, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { Net } = require('./net');
const { Updater } = require('./updater');
const { execFile } = require('child_process');
const { Readable } = require('stream');
const crypto = require('crypto');

// several copies on one computer (for testing): SHARIK_PROFILE=name keeps separate data
const profile = (process.env.SHARIK_PROFILE || '').replace(/[^a-zA-Z0-9_-]/g, '');
app.setName('gt-sharik');
app.setPath('userData', path.join(app.getPath('appData'), 'gt-sharik', profile || 'default'));
if (!profile && !app.requestSingleInstanceLock()) { app.quit(); }
try { fs.mkdirSync(app.getPath('userData'), { recursive: true, mode: 0o700 }); fs.chmodSync(app.getPath('userData'), 0o700); } catch (e) {}

const APP_DIR = path.join(__dirname, 'app'), RING_DIR = path.join(__dirname, 'ring');
// calls stay on the local network: let WebRTC use the real LAN addresses instead of mDNS names
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns');
// Linux phones (Phosh, Plasma Mobile…) and touch screens (2.4.4): the screen keyboard comes up in a text field
// (Wayland's text input), and the window is drawn by Wayland itself where there is one
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('enable-wayland-ime');
  app.commandLine.appendSwitch('wayland-text-input-version', '3');
}
// a release takes no debugger from the command line: whoever sits at the computer could walk around the app's lock with it
if (app.isPackaged && ['remote-debugging-port', 'remote-debugging-pipe'].some(s => app.commandLine.hasSwitch(s))) app.exit(1);
if (!app.isPackaged && process.env.SHARIK_FAKE_MEDIA) {   // automated tests only: a fake camera and microphone
  app.commandLine.appendSwitch('use-fake-device-for-media-stream');
  app.commandLine.appendSwitch('use-fake-ui-for-media-stream');
}
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

const MIME = { '.wasm': 'application/wasm', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.ogg': 'audio/ogg', '.jpg': 'image/jpeg', '.ttf': 'font/ttf', '.woff2': 'font/woff2' };
const RELEASES = 'https://github.com/SalehGNUTUX/GT-SHARIK/releases/latest';
// The edition, fixed when the app is built: 'local' (the home network only, always) or 'global'
// (electron-builder -c.extraMetadata.sharikEdition=global). Unpackaged runs (the tests) may pick it with SHARIK_EDITION.
const EDITION = (!app.isPackaged && process.env.SHARIK_EDITION ? process.env.SHARIK_EDITION : require('./package.json').sharikEdition) === 'global' ? 'global' : 'local';
const START_HIDDEN = process.argv.includes('--hidden');   // started with the computer: straight to the tray
let win = null;
let network = null;
let tray = null;
// app/mark.png travels inside the package (build/ does not)
const ICON = path.join(__dirname, 'app', 'mark.png');
let quitting = false;
let uiLang = 'ar';

// ------------------------------------------------------------------ the shell's own settings
const PREFS = path.join(app.getPath('userData'), 'shell.json');
const prefs = Object.assign({ tray: true }, (() => { try { return JSON.parse(fs.readFileSync(PREFS, 'utf8')); } catch (e) { return {}; } })());
function savePrefs() { try { fs.writeFileSync(PREFS, JSON.stringify(prefs), { mode: 0o600 }); } catch (e) {} }

// start with the computer: an XDG autostart entry that opens Sharik hidden in the tray
function autostartFile() {
  const base = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(base, 'autostart', `gt-sharik${profile ? '-' + profile : ''}.desktop`);
}
// Windows (2.4.3): the system's own list of what starts with the person's sign-in, with the same "--hidden"
const WIN = process.platform === 'win32';
const LOGIN = { args: ['--hidden'] };
if (WIN) app.setAppUserModelId('io.github.salehgnutux.sharik');     // its notifications carry its name and picture
function autostartOn() { return WIN ? !!app.getLoginItemSettings(LOGIN).openAtLogin : fs.existsSync(autostartFile()); }
function setAutostart(on) {
  if (WIN) { app.setLoginItemSettings({ openAtLogin: !!on, ...LOGIN }); return; }
  const f = autostartFile();
  if (!on) { try { fs.unlinkSync(f); } catch (e) {} return; }
  const q = s => '"' + String(s).replace(/(["`$\\])/g, '\\$1') + '"';
  const exec = process.env.APPIMAGE ? q(process.env.APPIMAGE) : app.isPackaged ? q(process.execPath) : q(process.execPath) + ' ' + q(app.getAppPath());
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, ['[Desktop Entry]', 'Type=Application', 'Name=Sharik — GT-SHARIK', 'Name[ar]=شارك', 'Comment=Family messenger: messages, calls and files',
    `Exec=${exec} --hidden`, 'Icon=gt-sharik', 'Terminal=false', 'X-GNOME-Autostart-enabled=true', ''].join('\n'), { mode: 0o644 });
}

// ------------------------------------------------------------------ tray: Sharik keeps running when its window is closed
const TRAY_TEXT = { ar: { open: 'فتح شارك', quit: 'إنهاء', tip: 'شارك — يعمل في الخلفية' }, en: { open: 'Open Sharik', quit: 'Quit', tip: 'Sharik — running in the background' } };
// ------------------------------------------------------------------ the ringing window (ring/)
let ringWin = null, ringInfo = null;
const RING_ACTS = ['accept', 'acceptVideo', 'decline', 'silence'];
function ringUp(st) {
  ringInfo = { ...st.ring, video: !!st.video };
  if (ringWin && !ringWin.isDestroyed()) { ringWin.webContents.reload(); return; }
  const wa = screen.getPrimaryDisplay().workArea, W = 380, H = 170;
  ringWin = new BrowserWindow({
    width: W, height: H, x: Math.round(wa.x + wa.width - W - 16), y: Math.round(wa.y + wa.height - H - 16),
    frame: false, transparent: true, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
    alwaysOnTop: true, show: false, title: 'شارك — GT-SHARIK', icon: ICON,
    webPreferences: { preload: path.join(__dirname, 'ring', 'ring-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false, devTools: !app.isPackaged },
  });
  ringWin.setAlwaysOnTop(true, 'screen-saver'); ringWin.setVisibleOnAllWorkspaces(true);
  ringWin.webContents.on('will-navigate', e => e.preventDefault());
  ringWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // 'ready-to-show' may never come for a hidden window where nothing is drawn by the graphics card: shown anyway once loaded
  const mine = ringWin, up = () => { if (ringWin === mine && !mine.isDestroyed() && !mine.isVisible()) mine.show(); };
  ringWin.once('ready-to-show', up);
  ringWin.webContents.once('did-finish-load', () => setTimeout(up, 500));
  ringWin.on('closed', () => { ringWin = null; });
  ringWin.loadURL('app://ring/ring.html');
}
function ringDown() { const w = ringWin; ringWin = null; ringInfo = null; if (w && !w.isDestroyed()) w.destroy(); }
// only the ringing window itself asks and answers here
ipcMain.handle('ring:info', e => ringWin && e.sender === ringWin.webContents ? ringInfo : null);
// 2.5.6: "no screenshots" (Settings, privacy): only from the app's own page, for its own window
ipcMain.on('win:noshots', (e, on) => {
  if (!win || win.isDestroyed() || e.sender !== win.webContents) return;
  try { win.setContentProtection(on === true); } catch (err) {}
  global.sharikNoShots = on === true;          // what was asked (Linux has no protection to read back)
});
ipcMain.on('ring:act', (e, a) => {
  if (!ringWin || e.sender !== ringWin.webContents || !RING_ACTS.includes(a)) return;
  if (win && !win.isDestroyed()) win.webContents.send('ui:ring', a);
  if (a === 'accept' || a === 'acceptVideo') { ringDown(); showWindow(); }
  else if (a === 'decline') ringDown();
});

function showWindow() { if (!win) createWindow(); if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
// the tray icon: a click opens the window, or puts it away when it is already in front
function toggleWindow() {
  if (win && win.isVisible() && !win.isMinimized() && win.isFocused()) win.minimize();
  else showWindow();
}
function quitApp() { quitting = true; app.quit(); }
/**
 * Is the session ending now (log out, restart, shut down)? Every desktop answers in its own way, so all are asked at once:
 * KDE; GNOME and those built on its session manager (Cinnamon, MATE, Budgie, Pantheon, Unity); XFCE; and logind, for a
 * shutdown started from anywhere (Sway, Hyprland, i3, LXQt…). One that is not there, or slow, counts as "no".
 */
const SESSION_ASKS = [
  ['user', 'org.kde.ksmserver', '/KSMServer', 'org.kde.KSMServerInterface', 'isShuttingDown', /\btrue\b/],
  ['user', 'org.gnome.SessionManager', '/org/gnome/SessionManager', 'org.gnome.SessionManager', 'IsSessionRunning', /\bfalse\b/],
  ['user', 'org.xfce.SessionManager', '/org/xfce/SessionManager', 'org.xfce.Session.Manager', 'GetState', /\b(u|uint32) [34]\b/],
  ['system', 'org.freedesktop.login1', '/org/freedesktop/login1', 'org.freedesktop.login1.Manager', 'PreparingForShutdown', /\btrue\b/, 'property'],
];
const run = (cmd, args, ms = 1500) => new Promise(resolve => execFile(cmd, args, { timeout: ms, env: { ...process.env, LC_ALL: 'C' } }, (err, out) => resolve({ missing: !!err && err.code === 'ENOENT', out: err ? '' : String(out) })));
/**
 * Is there anything on this desktop to show notifications? Electron waits for its answer with the whole app standing
 * still, so on a desktop without one (a bare Sway, i3…) every message froze Sharik. Asked from outside instead: is it
 * there, or can it be started (and then it is started first). Not known (no tool to ask with): taken as there.
 */
const NOTIFY = 'org.freedesktop.Notifications', BUS = ['org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus'];
let notifySeen = { at: 0, ok: null };
async function canNotify() {
  if (process.platform !== 'linux') return true;
  if (notifySeen.ok && Date.now() - notifySeen.at < (notifySeen.ok.known ? 60000 : 0)) return notifySeen.ok.yes;
  const ask = async (member, sig, args, ms) => {
    let r = await run('busctl', ['--user', '--timeout=' + Math.ceil(ms / 1000), 'call', ...BUS, member, sig, ...args], ms + 500);
    if (r.missing) r = await run('dbus-send', ['--session', '--print-reply', '--reply-timeout=' + ms, '--dest=' + BUS[0], BUS[1], BUS[2] + '.' + member, ...args.map((a, i) => (sig[i] === 's' ? 'string:' : 'uint32:') + a)], ms + 500);
    return r;
  };
  const there = async () => { const r = await ask('NameHasOwner', 's', [NOTIFY], 1000); return r.missing || !r.out ? null : /\btrue\b/.test(r.out); };
  let yes = await there();
  if (yes === false) { await ask('StartServiceByName', 'su', [NOTIFY, '0'], 5000); yes = await there(); }
  notifySeen = { at: Date.now(), ok: { known: yes !== null, yes: yes !== false } };
  return yes !== false;
}
function sessionEnding() {
  if (process.platform !== 'linux') return Promise.resolve(false);
  const asks = SESSION_ASKS.map(async ([bus, dest, obj, iface, member, yes, prop]) => {
    let r = await run('busctl', ['--' + bus, '--auto-start=no', '--timeout=1', ...(prop ? ['get-property'] : ['call']), dest, obj, iface, member]);
    if (r.missing) {                                       // no systemd (Devuan, Void, Alpine…): D-Bus's own tool
      const call = prop ? ['org.freedesktop.DBus.Properties.Get', 'string:' + iface, 'string:' + member] : [iface + '.' + member];
      r = await run('dbus-send', [bus === 'user' ? '--session' : '--system', '--print-reply', '--reply-timeout=1000', '--dest=' + dest, obj, ...call]);
    }
    return yes.test(r.out);
  });
  return new Promise(resolve => {
    for (const a of asks) a.then(y => { if (y) resolve(true); });
    Promise.all(asks).then(all => resolve(all.includes(true)));
  });
}
function buildTray() {
  if (!prefs.tray) { if (tray) { tray.destroy(); tray = null; } return; }
  const L = TRAY_TEXT[uiLang] || TRAY_TEXT.ar;
  if (!tray) {
    const img = nativeImage.createFromPath(ICON).resize({ width: 24, height: 24 });
    tray = new Tray(img);
    tray.on('click', toggleWindow);
  }
  tray.setToolTip(L.tip);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: L.open, click: showWindow },
    { type: 'separator' },
    { label: L.quit, click: quitApp },
  ]));
}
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

/** Half-received files left by a run that was stopped mid-way (".sharik-<pid>-<n>.part" of a process that is gone). */
function cleanParts() {
  try {
    const d = downloadsDir();
    for (const f of fs.readdirSync(d)) {
      const m = /^\.sharik-(\d+)-\d+\.part$/.exec(f);
      if (!m) continue;
      let alive = Number(m[1]) === process.pid;
      if (!alive) try { process.kill(Number(m[1]), 0); alive = true; } catch (e) { alive = e.code === 'EPERM'; }
      if (!alive) fs.rmSync(path.join(d, f), { force: true });
    }
  } catch (e) {}
}

function safeName(n) {
  n = String(n || 'file').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f<>:"|?*\u202a-\u202e\u2066-\u2069]/g, '').replace(/^\.+/, '').trim();
  // Windows drops dots and spaces at the end ("x.exe." is x.exe there): gone here first, so the checks see the real kind
  n = n.replace(/[. ]+$/, '');
  // names Windows keeps for its devices (CON, NUL, COM1…, even with a kind after them)
  if (/^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)/i.test(n)) n = '_' + n;
  if (!n) n = 'file';
  while (Buffer.byteLength(n) > 200) n = n.slice(0, -1);
  return n;
}

const RISKY = /\.(desktop|sh|bash|zsh|csh|ksh|fish|run|bin|out|elf|service|appimage|exe|msi|bat|cmd|com|scr|ps1|vbs|js|jar|jnlp|hta|reg|url|py|pyw|pyz|pyc|pl|rb|php|phar|lua|tcl|deb|rpm|flatpak|flatpakref|flatpakrepo|snap|apk|lnk|html?|mht|mhtml|svg|xhtml|pif|cpl|msc|msp|mst|msix|msixbundle|appx|appxbundle|appinstaller|application|gadget|wsf|wsh|wsc|jse|vbe|psm1|psd1|ps1xml|scf|settingcontent-ms|library-ms|search-ms|searchconnector-ms|chm|hlp|inf|sys|dll|ocx|cab|iso|img|vhdx?|xll|website|diagcab|theme|themepack|webloc|appref-ms|sct|ws|shb|shs|mde|ade|adp|cer|crt|p7b|der|pfx|p12|ins|isp|vb|vbscript|mad|maf|mag|mam|maq|mar|mas|mat|mav|maw)$/i;
// install packages: opened only after the person said yes, by the system's installer (which asks again)
const INSTALL = WIN ? /\.(msi|msix|msixbundle|appx|appxbundle)$/i : /\.(deb|rpm|flatpakref|flatpak|snap)$/i;
/** Windows: a received file is marked as come from elsewhere (the "mark of the web"), so Windows warns before running it. */
function markFromOutside(p) { if (WIN) try { fs.writeFileSync(p + ':Zone.Identifier', '[ZoneTransfer]\r\nZoneId=3\r\n'); } catch (e) {} }
const openers = new Map();    // file → (desktop id → desktop file): the apps listed for it, the only ones it may be opened with

/** The apps that open a file, from the desktop's own lists (shared-mime-info and the .desktop files): its default first. */
async function appsFor(p) {
  if (WIN) return [];            // Windows asks by itself which app, when none is set for the kind
  const out = (cmd, args) => new Promise(res => execFile(cmd, args, { timeout: 8000 }, (e, so) => res(e ? '' : String(so))));
  const mime = (await out('xdg-mime', ['query', 'filetype', p])).trim();
  if (!/^[\w.+-]+\/[\w.+-]+$/.test(mime)) return [];
  const txt = await out('gio', ['mime', mime]);
  const def = (/:\s*([\w.@-]+\.desktop)\s*$/m.exec(txt.split('\n')[0] || '') || [])[1] || (await out('xdg-mime', ['query', 'default', mime])).trim();
  const ids = [...new Set([def, ...[...txt.matchAll(/^\s+([\w.@-]+\.desktop)\s*$/gm)].map(m => m[1])].filter(Boolean))].slice(0, 30);
  const dirs = [process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local/share'), ...(process.env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':'), '/var/lib/flatpak/exports/share', path.join(os.homedir(), '.local/share/flatpak/exports/share')];
  const list = [];
  for (const id of ids) {
    let file = null;
    for (const d of dirs) { for (const f of [path.join(d, 'applications', id), path.join(d, 'applications', id.replace(/-/g, '/'))]) if (!file && fs.existsSync(f)) file = f; }
    if (!file) continue;
    let txt2 = ''; try { txt2 = fs.readFileSync(file, 'utf8').split(/^\[(?!Desktop Entry)/m)[0]; } catch (e) { continue; }
    if (/^(NoDisplay|Hidden)=true/m.test(txt2) || !/^Exec=/m.test(txt2)) continue;
    const name = ((uiLang === 'ar' && /^Name\[ar\]=(.+)$/m.exec(txt2)) || /^Name=(.+)$/m.exec(txt2) || [])[1];
    if (name && !list.some(a => a.id === id)) list.push({ id, file, name: name.trim().slice(0, 60), def: id === def });
  }
  return list;
}

function inDownloads(p) {
  if (typeof p !== 'string' || !p) return false;
  const d = downloadsDir();
  const r = path.resolve(p);
  return r.startsWith(d + path.sep) && fs.existsSync(r);
}

/**
 * What a received file really is, from its first bytes (never from its name): a sound or a video the app's own player
 * can be given, or null. Only these kinds are ever served to the page (2.4.0).
 */
function mediaType(b) {
  const at = (o, s) => b.length >= o + s.length && b.toString('latin1', o, o + s.length) === s;
  if (at(4, 'ftyp')) return /^(M4A |M4B |F4A )/.test(b.toString('latin1', 8, 12)) ? 'audio/mp4' : 'video/mp4';
  if (b.length >= 4 && b.readUInt32BE(0) === 0x1a45dfa3) return 'video/webm';
  if (at(0, 'OggS')) return 'audio/ogg';
  if (at(0, 'fLaC')) return 'audio/flac';
  if (at(0, 'RIFF') && at(8, 'WAVE')) return 'audio/wav';
  if (at(0, 'ID3') || (b.length >= 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && (b[1] & 0x06) !== 0)) return 'audio/mpeg';
  if (b.length >= 2 && b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return 'audio/aac';
  return null;
}
const media = new Map();      // token → { p, type }: received sounds and videos the page may play, for this run only

/** A sound or video of Downloads/GT-SHARIK, played in the app: read in pieces (the player asks for ranges), never whole. */
function serveMedia(req, e) {
  let st;
  try { st = fs.statSync(e.p); } catch (x) { return new Response('gone', { status: 404 }); }
  const size = st.size, m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
  let a = 0, z = size - 1;
  if (m) {
    if (m[1] === '') { a = Math.max(0, size - Number(m[2] || 0)); } else { a = Number(m[1]); if (m[2] !== '') z = Math.min(z, Number(m[2])); }
    if (!(a <= z) || a >= size) return new Response('', { status: 416, headers: { 'content-range': `bytes */${size}` } });
  }
  const body = size ? Readable.toWeb(fs.createReadStream(e.p, { start: a, end: z })) : null;
  const headers = { 'content-type': e.type, 'accept-ranges': 'bytes', 'content-length': String(size ? z - a + 1 : 0), 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' };
  if (m) headers['content-range'] = `bytes ${a}-${z}/${size}`;
  return new Response(body, { status: m ? 206 : 200, headers });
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
  // contact over the internet (global edition): this device's key in its own folder; the tests use no internet at all
  const irohTest = !app.isPackaged && process.env.SHARIK_IROH_TEST ? process.env.SHARIK_IROH_TEST : null;
  network = new Net(emit, EDITION, { keyFile: path.join(app.getPath('userData'), 'iroh.key'), testDir: irohTest });
  cleanParts();

  handle('app:info', () => ({ version: app.getVersion(), platform: process.platform, host: os.hostname(), user: os.userInfo().username, debug: !app.isPackaged && !!process.env.SHARIK_DEBUG,
    // the tests: the guide comes up by itself only for the one that asks for it (never in a release)
    noTour: !app.isPackaged && !!process.env.SHARIK_DEBUG && !process.env.SHARIK_TOUR,
    edition: EDITION, profile, downloads: downloadsDir() }));
  handle('net:listen', p => network.listen(p));
  handle('net:connect', (h, p) => network.connect(h, p));
  handle('net:drain', id => network.drain(id));
  on('net:write', (id, data) => network.write(id, data));
  on('net:close', id => network.close(id));
  handle('net:addresses', () => network.addresses());
  handle('net:state', probe => network.state(probe === true));
  handle('net:overlay', () => network.overlayInfo());
  handle('net:set-overlay', on => network.setOverlay(on));
  handle('net:iroh', () => network.irohInfo());
  handle('net:set-iroh', on => network.setIroh(!!on));
  handle('net:account', slot => network.setAccount(String(slot || '')));
  handle('net:iroh-allow', (ids, until, old) => network.irohAllow(ids, until, old));
  handle('net:iroh-renew', () => network.irohRenew());
  handle('net:iroh-forget', () => network.irohForget());
  handle('net:iroh-drop-old', () => network.irohDropOld());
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
    markFromOutside(dest);
    return dest;
  });
  handle('fs:abort', h => { const f = files.get(h); if (!f) return; try { fs.closeSync(f.fd); fs.unlinkSync(f.tmp); } catch (e) {} files.delete(h); });
  // a received sound or video for the app's own player: only a file of Downloads/GT-SHARIK (its real place, after any
  // link), and only when its first bytes say it is one; a page address made for it alone, valid for this run
  handle('fs:media', p => {
    if (!inDownloads(p)) return null;
    let real, head = Buffer.alloc(16), fd;
    try { real = fs.realpathSync(p); } catch (e) { return null; }
    if (!real.startsWith(fs.realpathSync(downloadsDir()) + path.sep) || !fs.statSync(real).isFile()) return null;
    try { fd = fs.openSync(real, 'r'); head = head.subarray(0, fs.readSync(fd, head, 0, 16, 0)); } catch (e) { return null; } finally { if (fd !== undefined) fs.closeSync(fd); }
    const type = mediaType(head);
    if (!type) return null;
    for (const [k, v] of media) if (v.p === real) return { url: '/__media/' + k, type };
    const token = crypto.randomBytes(12).toString('hex');
    media.set(token, { p: real, type });
    if (media.size > 500) media.delete(media.keys().next().value);
    return { url: '/__media/' + token, type };
  });
  // 2.5.4: one of our sealed files, a piece at a time (at most 1 MiB), only from the Downloads folder and only when sealed
  handle('fs:read', (p, off, len) => {
    if (!inDownloads(p) || !String(p).endsWith('.sharik') || !(off >= 0) || !(len > 0 && len <= 1 << 20)) return null;
    const fd = fs.openSync(p, 'r');
    try {
      const size = fs.fstatSync(fd).size, head = Buffer.alloc(8);
      fs.readSync(fd, head, 0, 8, 0);
      if (head.toString('latin1') !== 'GTSHRK01') return null;
      const n = Math.max(0, Math.min(len, size - off)), b = Buffer.alloc(n);
      let got = 0; while (got < n) { const r = fs.readSync(fd, b, got, n - got, off + got); if (!r) break; got += r; }
      return { b: new Uint8Array(b.buffer, b.byteOffset, got), size };
    } finally { fs.closeSync(fd); }
  });
  handle('fs:sealed-pending', () => { const m = sealedWaiting; sealedWaiting = null; return m; });
  handle('fs:show', p => { if (inDownloads(p)) shell.showItemInFolder(p); else shell.openPath(downloadsDir()); });
  // a received file that could run something (script, launcher, program) is only shown in its folder, never opened
  // a received file in the app the system has for it (2.4.0: also install packages, after the person said yes; the
  // system's installer asks again). What would run by itself when opened (scripts, launchers, programs) is only shown.
  handle('fs:open-file', (p, sure) => {
    if (!inDownloads(p)) return 'denied';
    if (INSTALL.test(p) && !sure) return 'install';
    if (RISKY.test(p) && !INSTALL.test(p)) { shell.showItemInFolder(p); return 'shown'; }
    return shell.openPath(p);
  });
  // the apps of this computer that open such a file (its default first), to choose from
  handle('fs:apps', async p => {
    if (!inDownloads(p) || (RISKY.test(p) && !INSTALL.test(p))) return [];
    const list = await appsFor(path.resolve(p)).catch(() => []);
    openers.set(path.resolve(p), new Map(list.map(a => [a.id, a.file])));
    return list.map(({ id, name, def }) => ({ id, name, def }));
  });
  handle('fs:open-with', async (p, id, sure) => {
    if (!inDownloads(p)) return 'denied';
    if (INSTALL.test(p) && !sure) return 'install';
    const file = (openers.get(path.resolve(p)) || new Map()).get(id);      // only an app this computer listed for this very file
    if (!file) return 'denied';
    const run = (cmd, args) => new Promise(res => execFile(cmd, args, { timeout: 15000 }, e => res(!e)));
    if (await run('gio', ['launch', file, path.resolve(p)]) || await run('gtk-launch', [id.replace(/\.desktop$/, ''), path.resolve(p)])) return '';
    return shell.openPath(path.resolve(p));
  });
  on('ui:attention', (title, body) => {
    if (!win) return;
    if (!win.isFocused()) {
      win.flashFrame(true);
      canNotify().then(yes => {
        if (!yes || !win || win.isDestroyed() || win.isFocused() || !Notification.isSupported()) return;
        const n = new Notification({ title: String(title).slice(0, 80), body: String(body).slice(0, 200), icon: ICON, silent: false });
        n.on('click', () => { if (win) { win.show(); win.focus(); } });
        n.show();
      });
    }
  });
  const updater = new Updater(app, EDITION);
  // to === 'global': the local edition moving up to the global one (nothing else is accepted)
  handle('upd:check', to => updater.check(to === 'global' ? 'global' : undefined));
  handle('upd:install', to => updater.install(p => emit('upd:progress', p), to === 'global' ? 'global' : undefined));
  on('ui:focus', () => showWindow());
  on('ui:lang', l => { if (l === 'ar' || l === 'en') { uiLang = l; buildTray(); } });
  // an incoming call: unless the app is already in front, a small window of its own comes up over the others while it
  // rings (a desktop may refuse to bring the main window forward by itself, as KDE on Wayland does)
  on('ui:call', st => {
    if (!win) return;
    const ringing = !!(st && st.dir === 'in' && st.step === 'ringing');
    if (ringing) {
      win.flashFrame(true);
      if (!(win.isVisible() && !win.isMinimized() && win.isFocused()) && st.ring) ringUp(st);
    } else ringDown();
  });
  handle('bg:status', () => ({ tray: !!prefs.tray, autostart: autostartOn() }));
  handle('bg:set', (k, v) => {
    if (k === 'tray') { prefs.tray = !!v; savePrefs(); buildTray(); }
    else if (k === 'autostart') setAutostart(!!v);
    return true;
  });
  // sharing the app: the AppImage itself (shown in its folder), or the download page; the text goes to the clipboard
  handle('share:installer', () => {
    if (process.env.APPIMAGE && fs.existsSync(process.env.APPIMAGE)) { shell.showItemInFolder(process.env.APPIMAGE); return 'shown'; }
    shell.openExternal(RELEASES); return 'opened';
  });
  handle('share:text', t => { clipboard.writeText(String(t)); return 'copied'; });
  // a link of a message (2.4.4): the page asked the person first; here only http(s), no name and password in it
  handle('open:link', async url => {
    let u; try { u = new URL(String(url)); } catch (e) { return false; }
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || !u.hostname) return false;
    return shell.openExternal(u.href).then(() => true, () => false);
  });
  // "paste" in the add-by-key field: only a device key found on the clipboard goes to the page, never the rest
  handle('clip:key', () => { const m = clipboard.readText().slice(0, 4000).toLowerCase().replace(/\s+/g, '').match(/[0-9a-f]{64}/); return m ? m[0] : ''; });
  // a photo from the chat to the clipboard, to paste in another program (decoded by Electron: a bad image is just refused)
  handle('share:image', bytes => {
    if (!(bytes instanceof Uint8Array) || bytes.length > 30 * 1024 * 1024) return 'failed';
    const img = nativeImage.createFromBuffer(Buffer.from(bytes));
    if (img.isEmpty()) return 'failed';
    clipboard.writeImage(img); return 'copied';
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1100, height: 760, minWidth: 380, minHeight: 520,
    title: 'شارك — GT-SHARIK' + (profile ? ` (${profile})` : ''),
    icon: ICON,
    backgroundColor: '#081733',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true,
      spellcheck: false, devTools: !app.isPackaged,   // never in a release: it would walk around the app's lock
      backgroundThrottling: false,   // hidden in the tray, it must still keep its connections and ring
    },
    show: !(START_HIDDEN && prefs.tray),
  });
  Menu.setApplicationMenu(null);
  win.loadURL('app://sharik/index.html');
  // never navigate away or open other windows; https links go to the real browser
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://sharik/')) e.preventDefault(); });
  // no window of its own, ever; a link (even a middle click on one in a message) opens only through the app's question
  // and "open:link" (2.4.5), never straight away
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.on('focus', () => { win.flashFrame(false); if (ringWin) ringDown(); });   // the app in front: its own call screen is enough
  // closing the window only puts it down to the taskbar (a click there, or on the tray icon, brings it back);
  // Sharik keeps running; "Quit" in the tray menu ends it
  // — unless it is the computer shutting down or the session ending: KDE (Wayland) then asks every window to close
  // and waits for it, so a window that only goes down to the taskbar would hold the whole shutdown
  win.on('close', e => {
    if (quitting || !(prefs.tray && tray)) return;
    e.preventDefault();
    sessionEnding().then(ending => { if (ending) quitApp(); else if (win && !win.isDestroyed()) { win.minimize(); emit('ui:away', true); } });
  });
  // started with the computer: down in the taskbar, not in the way
  if (START_HIDDEN && prefs.tray) win.once('ready-to-show', () => { win.showInactive(); win.minimize(); });
  for (const ev of ['minimize', 'hide']) win.on(ev, () => emit('ui:away', true));
  for (const ev of ['restore', 'show', 'focus']) win.on(ev, () => emit('ui:away', false));
  win.on('closed', () => { win = null; });
}

app.whenReady().then(() => {
  // serve the interface from app:// (a secure origin, so WebCrypto, camera and microphone work)
  protocol.handle('app', req => {
    const u = new URL(req.url);
    if (u.host === 'sharik' && /^\/__media\/[0-9a-f]{24}$/.test(u.pathname)) { const e = media.get(u.pathname.slice(9)); return e ? serveMedia(req, e) : new Response('not found', { status: 404 }); }
    // app://sharik/: the app; app://ring/: the ringing window's three files only (it is not the app: none of the app's
    // channels answer it, see fromApp)
    const dir = u.host === 'sharik' ? APP_DIR : u.host === 'ring' ? RING_DIR : null;
    if (!dir || (dir === RING_DIR && !/^\/ring\.(html|css|js)$/.test(u.pathname))) return new Response('not found', { status: 404 });
    const p = path.normalize(path.join(dir, decodeURIComponent(u.pathname)));
    if (!p.startsWith(dir + path.sep)) return new Response('denied', { status: 403 });
    let body;
    try { body = fs.readFileSync(p); } catch (e) { return new Response('not found', { status: 404 }); }
    const type = MIME[path.extname(p).toLowerCase()] || 'application/octet-stream';
    return new Response(body, { headers: { 'content-type': type, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' } });
  });
  // camera, microphone and notifications for our page only; nothing else
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((wc, perm, cb, details) => {
    const ok = (details.requestingUrl || '').startsWith('app://sharik/') && ['media', 'notifications', 'clipboard-sanitized-write', 'fullscreen'].includes(perm);
    cb(ok);
  });
  ses.setPermissionCheckHandler((wc, perm, origin) => origin === 'app://sharik' && ['media', 'notifications', 'clipboard-sanitized-write', 'fullscreen'].includes(perm));
  // block every request that is not our own files (no internet at all from the interface)
  ses.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(app:|data:|blob:|devtools:)/.test(d.url) }));

  setupIpc();
  createWindow();
  buildTray();
});

/**
 * 2.5.4: a sealed file (".sharik") opened with the app: only its header is read (the format's name and its message's
 * id); the page finds the message and shows the file after the lock. Any other file given is ignored.
 */
function sealedArg(argv) {
  for (const a of argv || []) {
    if (typeof a !== 'string' || !a.endsWith('.sharik')) continue;
    try {
      const fd = fs.openSync(a, 'r'), b = Buffer.alloc(82); const n = fs.readSync(fd, b, 0, 82, 0); fs.closeSync(fd);
      if (n < 18 || b.toString('latin1', 0, 8) !== 'GTSHRK01' || b[8] !== 1) continue;
      const mid = b.toString('latin1', 10, 10 + b[9]);
      if (/^[0-9a-f]{24}$/.test(mid)) return mid;
    } catch (e) {}
  }
  return null;
}
let sealedWaiting = null;
function sealedOpen(argv) {
  const mid = sealedArg(argv); if (!mid) return;
  if (win && !win.isDestroyed() && !win.webContents.isLoading()) emit('ui:sealed', mid); else sealedWaiting = mid;
}
app.on('second-instance', (_e, argv) => { showWindow(); sealedOpen(argv); });
app.whenReady().then(() => { const mid = sealedArg(process.argv); if (mid) sealedWaiting = mid; });     // taken by the page once it is up
app.on('before-quit', () => {
  quitting = true;
  // quitting always ends: nothing left open (a link, the internet endpoint) may keep the computer waiting
  setTimeout(() => app.exit(0), 4000).unref();
});
app.on('window-all-closed', () => { if (network) network.stop(); app.quit(); });
