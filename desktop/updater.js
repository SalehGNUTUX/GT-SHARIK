// Updates from GitHub releases. This is the only thing in Sharik that talks to the internet, and the user can
// switch it off. A download is installed only if its SHA-256 matches the release's SHA256SUMS.txt.
//   AppImage: the file replaces itself (the previous one is kept in ~/.cache/gt-sharik/previous.AppImage).
//   deb / rpm: installed by the system package manager through pkexec (asks for the user's password).
//   Windows (2.4.3): its installer, for this person only (no administrator), run quietly; it starts Sharik again.
'use strict';
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn, execFile, execFileSync } = require('child_process');

const REPO = 'SalehGNUTUX/GT-SHARIK';
const HOSTS = /^(api\.github\.com|github\.com|objects\.githubusercontent\.com|release-assets\.githubusercontent\.com)$/;

function cacheDir() {
  const d = process.platform === 'win32' ? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'gt-sharik', 'updates')
    : path.join(os.homedir(), '.cache', 'gt-sharik', 'updates');
  fs.mkdirSync(d, { recursive: true, mode: 0o700 });
  return d;
}

/** HTTPS GET with redirects, only to GitHub hosts. Returns a Buffer, or streams to a file (with SHA-256). */
function get(url, opts = {}, depth = 0) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(url); } catch (e) { return reject(new Error('bad url')); }
    if (u.protocol !== 'https:' || !HOSTS.test(u.hostname)) return reject(new Error('host not allowed: ' + u.hostname));
    const headers = { 'User-Agent': 'GT-SHARIK-updater', Accept: opts.json ? 'application/vnd.github+json' : 'application/octet-stream' };
    if (opts.from > 0) headers.Range = 'bytes=' + opts.from + '-';           // 2.5.0: only the rest of a file cut off
    const req = https.get(u, { headers, timeout: 30000 }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        if (depth > 5) return reject(new Error('too many redirects'));
        return resolve(get(new URL(res.headers.location, u).toString(), opts, depth + 1));
      }
      const partial = opts.from > 0 && res.statusCode === 206;
      if (res.statusCode !== 200 && !partial) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
      if (opts.file) {
        // the rest of the file (206 starting where the part ends), or the whole of it again (200)
        let from = 0;
        if (partial) {
          const m = /^bytes (\d+)-/.exec(res.headers['content-range'] || '');
          if (!m || Number(m[1]) !== opts.from) { res.resume(); fs.rmSync(opts.file, { force: true }); return reject(new Error('range')); }
          from = opts.from;
        }
        const total = opts.size || (from + (Number(res.headers['content-length']) || 0));
        const out = fs.createWriteStream(opts.file, { mode: 0o600, flags: from ? 'a' : 'w' });
        let got = from, last = 0, done = false;
        const fail = e => { if (done) return; done = true; res.destroy(); out.destroy(); reject(e); };
        res.on('data', d => {
          got += d.length;
          if (opts.size && got > opts.size) return fail(new Error('too large'));
          if (opts.onProgress && Date.now() - last > 250) { last = Date.now(); opts.onProgress(total ? got / total : 0); }
        });
        res.pipe(out);
        res.on('aborted', () => fail(new Error('cut off')));
        out.on('finish', () => { if (done) return; done = true; if (opts.size && got !== opts.size) reject(new Error('cut off')); else resolve(got); });
        out.on('error', fail); res.on('error', fail);
      } else {
        const parts = []; let n = 0;
        res.on('data', d => { n += d.length; if (n > 4 * 1024 * 1024) { req.destroy(); reject(new Error('too large')); } else parts.push(d); });
        res.on('end', () => resolve(Buffer.concat(parts)));
        res.on('error', reject);
      }
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

/** SHA-256 of a file on disk. */
function fileSha(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file).on('data', d => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
}
/**
 * 2.5.0: a download that goes on from where it stopped — cut off, it is tried again at once a few times from the part
 * already here; closed, the next try goes on from it too, if that part is of the same file (the SHA-256 the release
 * gives for it, and its size, kept beside it). The whole file must have that SHA-256, or it is thrown away.
 */
async function download(asset, want, tmp, onProgress) {
  const metaFile = tmp + '.json';
  let meta = null; try { meta = JSON.parse(fs.readFileSync(metaFile, 'utf8')); } catch (e) {}
  if (!meta || meta.sha !== want || meta.size !== asset.size) {
    fs.rmSync(tmp, { force: true });
    fs.writeFileSync(metaFile, JSON.stringify({ sha: want, size: asset.size, name: asset.name }), { mode: 0o600 });
  }
  for (let tries = 0; ; tries++) {
    let have = 0; try { have = fs.statSync(tmp).size; } catch (e) {}
    if (asset.size && have > asset.size) { fs.rmSync(tmp, { force: true }); have = 0; }
    if (asset.size && have === asset.size) break;
    try { await get(asset.browser_download_url, { file: tmp, size: asset.size, onProgress, from: have }); break; }
    catch (e) {
      if (tries >= 6 || /host not allowed|bad url|too many redirects/.test(e.message)) throw e;
      await new Promise(r => setTimeout(r, Math.min(30000, 2000 * 2 ** tries)));      // 2, 4, 8, 16, 30, 30 s
    }
  }
  const sha = await fileSha(tmp);
  if (sha !== want) { fs.rmSync(tmp, { force: true }); fs.rmSync(metaFile, { force: true }); throw new Error('checksum mismatch'); }
  fs.rmSync(metaFile, { force: true });
  return tmp;
}

const ver = s => { const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(s || ''); return m ? m.slice(1).map(Number) : null; };
const newer = (a, b) => { for (let i = 0; i < 3; i++) { if (a[i] !== b[i]) return a[i] > b[i]; } return false; };

function kind(app) {
  if (process.env.FLATPAK_ID || fs.existsSync('/.flatpak-info')) return 'flatpak';     // updated by Flatpak itself, or by a new file from the page
  if (process.env.APPIMAGE) return 'appimage';
  if (!app.isPackaged) return 'dev';
  // Windows (2.4.4): put in by the .exe (it leaves "Uninstall …exe" beside the program) or by the .msi (it does not)
  if (process.platform === 'win32') {
    try { if (!fs.readdirSync(path.dirname(process.execPath)).some(f => /^Uninstall .*\.exe$/i.test(f))) return 'msi'; } catch (e) {}
    return 'win';
  }
  if (fs.existsSync('/var/lib/dpkg/info/gt-sharik.list')) return 'deb';
  try { execFileSync('rpm', ['-q', 'gt-sharik'], { stdio: 'ignore' }); return 'rpm'; } catch (e) {}
  return 'unknown';
}
// each edition updates only to its own files: the global ones are named so that no pattern of the local edition
// (nor of the versions before 1.4, which knew only the local one) can ever match them
// phones and boards with ARM (2.4.4): their own files, never the x86 ones
const ARM = {
  local: { appimage: /^GT-SHARIK-\d[\d.]*-arm64\.AppImage$/, deb: /^gt-sharik_\d[\d.]*_arm64\.deb$/, rpm: /^gt-sharik-\d[\d.]*\.aarch64\.rpm$/ },
  global: { appimage: /^Sharik-Global-\d[\d.]*-arm64\.AppImage$/, deb: /^sharik-global_\d[\d.]*_arm64\.deb$/, rpm: /^sharik-global-\d[\d.]*\.aarch64\.rpm$/ },
};
const X86 = {
  local: { appimage: /^GT-SHARIK-\d[\d.]*\.AppImage$/, deb: /^gt-sharik_\d[\d.]*_amd64\.deb$/, rpm: /^gt-sharik-\d[\d.]*\.x86_64\.rpm$/, win: /^GT-SHARIK-Setup-\d[\d.]*\.exe$/, msi: /^GT-SHARIK-\d[\d.]*\.msi$/ },
  global: { appimage: /^Sharik-Global-\d[\d.]*\.AppImage$/, deb: /^sharik-global_\d[\d.]*_amd64\.deb$/, rpm: /^sharik-global-\d[\d.]*\.x86_64\.rpm$/, win: /^Sharik-Global-Setup-\d[\d.]*\.exe$/, msi: /^Sharik-Global-\d[\d.]*\.msi$/ },
};
const ASSETS = process.arch === 'arm64' ? ARM : X86;

class Updater {
  constructor(app, edition) { this.app = app; this.found = null; this.edition = edition === 'global' ? 'global' : 'local'; this.asset = ASSETS[this.edition]; }

  /** The files to look for: this edition's, or the global edition's when the local one asks to move up to it
   *  (only that way round; the same version counts then, since the edition is what changes). */
  pick(to) {
    const up = to === 'global' && this.edition === 'local';
    return { up, asset: up ? ASSETS.global : this.asset };
  }

  async check(to) {
    const { up, asset: pattern } = this.pick(to);
    const list = JSON.parse((await get(`https://api.github.com/repos/${REPO}/releases?per_page=20`, { json: true })).toString('utf8'));
    const cur = ver(this.app.getVersion()) || [0, 0, 0];
    const k = kind(this.app);
    let best = null;
    for (const r of Array.isArray(list) ? list : []) {
      const v = ver(r.tag_name);
      if (!v || r.draft) continue;
      if (up && r.prerelease) continue; // moving up only ever to a stable release
      const asset = (r.assets || []).find(a => (pattern[k] || (k === 'win' ? pattern.win : pattern.appimage)).test(a.name)); // unknown kind: still report it
      const sums = (r.assets || []).find(a => a.name === 'SHA256SUMS.txt');
      if (!asset || !sums) continue;
      if (!best || newer(v, best.v)) best = { v, r, asset, sums };
    }
    const res = { current: this.app.getVersion(), kind: k, available: false, edition: up ? 'global' : this.edition };
    if (best) {
      res.latest = best.v.join('.');
      res.notes = String(best.r.body || '').slice(0, 3000);
      res.size = best.asset.size;
      res.prerelease = !!best.r.prerelease;
      res.available = newer(best.v, cur) || (up && !newer(cur, best.v));
    }
    this.found = res.available ? { ...best, up } : null;
    return res;
  }

  async install(onProgress, to) {
    const want = this.pick(to).up;
    if (!this.found || this.found.up !== want) await this.check(to);
    const f = this.found;
    if (!f || f.up !== want) return 'none';
    const k = kind(this.app);
    if (!this.pick(to).asset[k]) return 'manual';
    const sums = (await get(f.sums.browser_download_url)).toString('utf8');
    const line = sums.split('\n').map(l => l.trim().split(/\s+/)).find(p => p[1] === f.asset.name || p[1] === '*' + f.asset.name);
    if (!line || !/^[0-9a-f]{64}$/.test(line[0])) throw new Error('no checksum for ' + f.asset.name);
    const file = path.join(cacheDir(), f.asset.name);
    const tmp = await download(f.asset, line[0], file + '.part', onProgress);
    fs.renameSync(tmp, file);
    onProgress && onProgress(1);

    if (k === 'appimage') {
      const target = process.env.APPIMAGE;
      fs.copyFileSync(target, path.join(cacheDir(), '..', 'previous.AppImage'));
      fs.copyFileSync(file, target + '.new');
      fs.chmodSync(target + '.new', 0o755);
      fs.renameSync(target + '.new', target);
      fs.rmSync(file, { force: true });
      this.restart(target);
      return 'ok';
    }
    if (k === 'win') {
      // checked above against SHA256SUMS; "/S": no questions, "--force-run": Sharik opens again once it is in place
      spawn(file, ['/S', '--force-run'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
      setTimeout(() => this.app.exit(0), 300);
      return 'ok';
    }
    if (k === 'msi') {
      // checked above against SHA256SUMS; Windows' own installer, no questions, once Sharik has closed; then Sharik again.
      // Both paths are ours (the updates folder, the program itself) and a quote cannot be in a Windows file name.
      if (/"/.test(file + process.execPath)) throw new Error('install failed');
      const sys = process.env.SystemRoot || 'C:\\Windows';
      spawn(path.join(sys, 'System32', 'cmd.exe'), ['/d', '/s', '/c', `"ping -n 3 127.0.0.1 >nul & "${path.join(sys, 'System32', 'msiexec.exe')}" /i "${file}" /qn /norestart & start "" "${process.execPath}""`],
        { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true }).unref();
      setTimeout(() => this.app.exit(0), 300);
      return 'ok';
    }
    // the same version of the other edition is the same package to the system: it must be told to put it in again
    const same = !newer(f.v, ver(this.app.getVersion()) || [0, 0, 0]);
    // 2.4.6: a package manager is never cut off (a 15-minute limit once stopped dpkg half way on a slow machine and left the
    // package half set up, so every later install failed). On Debian an install left half done before is finished first,
    // in the same password question: the file goes to the shell as an argument, never inside the command text.
    const cmd = pkgCmd(k, same, file, fs.existsSync('/usr/bin/dnf'));
    await new Promise((res, rej) => execFile('pkexec', cmd, { maxBuffer: 16 * 1024 * 1024 }, (err, out, errOut) => {
      if (!err) return res();
      if (err.code === 126 || err.code === 127) return rej(new Error('cancelled'));
      // the system's own words, last lines only, so the person (or a report) sees why
      const why = String(errOut || out || '').split('\n').map(l => l.trim()).filter(l => l && !/^(WARNING: apt does not have a stable|N: )/.test(l)).slice(-3).join(' · ').slice(0, 400);
      rej(new Error('install failed' + (why ? ': ' + why : '')));
    }));
    fs.rmSync(file, { force: true });
    this.restart(process.execPath);
    return 'ok';
  }

  /** Starts the new copy a moment after this one has quit (the single-instance lock would stop it otherwise). */
  restart(exe) {
    const env = { ...process.env };
    for (const k of Object.keys(env)) if (/^(APPIMAGE|APPDIR|OWD|ARGV0|CHROME_DESKTOP|ELECTRON_|GDK_BACKEND$)/.test(k)) delete env[k];
    spawn('/bin/sh', ['-c', 'sleep 2; exec "$0"', exe], { detached: true, stdio: 'ignore', env }).unref();
    setTimeout(() => this.app.exit(0), 300);
  }
}

// the system's install command for a checked package file (run through pkexec)
function pkgCmd(k, same, file, dnf) {
  return k === 'deb' ? ['/bin/sh', '-c', 'dpkg --configure -a; DEBIAN_FRONTEND=noninteractive exec apt-get install -y ' + (same ? '--reinstall ' : '') + '"$1"', 'sh', file]
    : dnf ? ['dnf', same ? 'reinstall' : 'install', '-y', file]
    : ['zypper', '--non-interactive', 'install', '--allow-unsigned-rpm', ...(same ? ['--force'] : []), file];
}

module.exports = { Updater, newer, ver, pkgCmd, _download: download };
