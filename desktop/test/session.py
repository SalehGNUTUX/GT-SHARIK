#!/usr/bin/env python3
"""Shutting the computer down with Sharik open: it must quit, not go down to the taskbar and hold the shutdown.

A KWin of its own (no screen), on a D-Bus of its own, asks the window to close the way a KDE session end does, with each
desktop's session manager imitated in turn. Then an ordinary close (it must stay), and the signals the others end with.
  dbus-run-session python3 test/session.py <desktop dir>       (needs kwin_wayland, python3-dbus, python3-gi)
"""
import os, signal, subprocess, sys, tempfile, time, shutil
import dbus, dbus.service, dbus.mainloop.glib
from gi.repository import GLib
DESK = os.path.abspath(sys.argv[1]); ELECTRON = os.path.join(DESK, 'node_modules/electron/dist/electron')
dbus.mainloop.glib.DBusGMainLoop(set_as_default=True)
bus = dbus.SessionBus(); loop = GLib.MainLoop(); fails = 0

def mock(name, path, iface, method, sig, value):
    class M(dbus.service.Object):
        pass
    def f(self): return value
    f.__name__ = method
    setattr(M, method, dbus.service.method(iface, in_signature='', out_signature=sig)(f))
    M = type('M_' + method, (dbus.service.Object,), {method: M.__dict__[method]})
    bn = dbus.service.BusName(name, bus, do_not_queue=True)
    return bn, M(bn, path)

def wait(sec, until=lambda: False):
    t = time.time(); ctx = loop.get_context()
    while time.time() - t < sec:
        while ctx.pending(): ctx.iteration(False)
        if until(): return True
        time.sleep(0.03)
    return until()

def check(what, ok, extra=''):
    global fails
    print(('ok   ' if ok else 'FAIL ') + what + (f' — {extra}' if extra else ''), flush=True)
    if not ok: fails += 1

base = tempfile.mkdtemp(prefix='sharik-session-'); sock = 'sharik-test-%d' % os.getpid()
kwin = subprocess.Popen(['kwin_wayland', '--virtual', '--no-lockscreen', '--no-global-shortcuts', '--socket', sock], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    env={**os.environ, 'HOME': base, 'XDG_CONFIG_HOME': base + '/kc', 'QT_QPA_PLATFORM': ''})
wait(15, lambda: bus.name_has_owner('org.kde.KWin')); wait(1)
n = 0
def start(extra=()):
    global n; n += 1
    home = f'{base}/h{n}'; os.makedirs(home)
    env = {**os.environ, 'HOME': home, 'XDG_CONFIG_HOME': home + '/.config', 'WAYLAND_DISPLAY': sock, 'SHARIK_PROFILE': f's{n}', 'SHARIK_TEST_NET': '1'}
    env.pop('DISPLAY', None)
    p = subprocess.Popen([ELECTRON, DESK, '--ozone-platform=wayland', *extra], cwd=DESK, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    wait(6); return p
def ask_close():
    subprocess.Popen(['busctl', '--user', '--timeout=20', 'call', 'org.kde.KWin', '/Session', 'org.kde.KWin.Session', 'closeWaylandWindows'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
def gone(p, what, sec=6):
    t = time.time(); ok = wait(sec, lambda: p.poll() is not None)
    check(what, ok, f'{time.time() - t:.1f} s' if ok else 'still running')
    if not ok: p.kill(); p.wait()

for name, *m in [('KDE Plasma', 'org.kde.ksmserver', '/KSMServer', 'org.kde.KSMServerInterface', 'isShuttingDown', 'b', True),
                 ('GNOME, Cinnamon, MATE, Budgie…', 'org.gnome.SessionManager', '/org/gnome/SessionManager', 'org.gnome.SessionManager', 'IsSessionRunning', 'b', False),
                 ('XFCE', 'org.xfce.SessionManager', '/org/xfce/SessionManager', 'org.xfce.Session.Manager', 'GetState', 'u', dbus.UInt32(3))]:
    p = start(); bn, o = mock(*m); ask_close()
    gone(p, f'{name}: the session is ending, the window is asked to close: Sharik quits')
    o.remove_from_connection(); bus.release_name(m[0]); del bn; wait(.3)
# the same managers, the session going on: closing the window only puts it away
p = start(); keep = [mock('org.kde.ksmserver', '/KSMServer', 'org.kde.KSMServerInterface', 'isShuttingDown', 'b', False), mock('org.gnome.SessionManager', '/org/gnome/SessionManager', 'org.gnome.SessionManager', 'IsSessionRunning', 'b', True),
        mock('org.xfce.SessionManager', '/org/xfce/SessionManager', 'org.xfce.Session.Manager', 'GetState', 'u', dbus.UInt32(1))]
ask_close(); wait(4); check('the session going on: closing the window keeps Sharik running', p.poll() is None)
for s in (signal.SIGTERM, signal.SIGHUP, signal.SIGINT):
    if p.poll() is not None: p = start()
    p.send_signal(s); gone(p, f'{s.name} (how the other desktops and systemd end a session): it quits')
p = start(['--hidden']); p.send_signal(signal.SIGTERM); gone(p, 'started hidden with the computer, then SIGTERM: it quits')
p = start(); kwin.terminate(); gone(p, 'the screen server itself goes away (Sway, Hyprland, i3…): it quits', 8)
kwin.kill(); shutil.rmtree(base, ignore_errors=True)
print(f'\n{fails} FAILED' if fails else '\nALL OK'); sys.exit(1 if fails else 0)
