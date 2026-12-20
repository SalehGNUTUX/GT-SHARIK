#!/usr/bin/env python3
"""The music of the promotional clip, synthesised here from nothing (so it belongs to the project), with the app's own
sounds at their moments.   python3 promo/music.py out.wav        Needs numpy, scipy and ffmpeg."""
import json, os, subprocess, sys, wave
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve
SR = 48000; HERE = os.path.dirname(os.path.abspath(__file__)); T = json.load(open(os.path.join(HERE, 'timeline.json'))); BAR = T['bar']; BEAT = BAR / 4
start, at = {}, 0
for n, b in T['scenes']: start[n] = at; at += b
BARS = at; N = int((BARS * BAR) * SR); rng = np.random.default_rng(5)
L, R = np.zeros(N + SR * 6), np.zeros(N + SR * 6); wetL, wetR = L.copy(), R.copy(); duck = np.ones(len(L))
hz = lambda m: 440 * 2 ** ((m - 69) / 12)
def filt(x, f, kind): return sosfilt(butter(2, f, kind, fs=SR, output='sos'), x)
def put(x, t, g=1, pan=0, wet=0, dry=1):
    i = int(t * SR); j = min(len(L), i + len(x)); x = x[:j - i] * g; l, r = np.sqrt((1 - pan) / 2) * 1.2, np.sqrt((1 + pan) / 2) * 1.2
    L[i:j] += x * l * dry; R[i:j] += x * r * dry; wetL[i:j] += x * l * wet; wetR[i:j] += x * r * wet
def tt(s): return np.arange(int(s * SR)) / SR
def pad(m, s):
    t = tt(s + 1.2); x = sum(np.sin(2 * np.pi * hz(m) * k * (1 + d) * t + rng.uniform(0, 6)) / k ** 1.7 for k in range(1, 7) for d in (-.0025, 0, .003))
    return filt(x * np.minimum(1, t / .5) * np.clip((s + 1.2 - t) / 1.2, 0, 1), 1500, 'low')
def pluck(m, s=1.1):
    t = tt(s); f = hz(m); return (np.sin(2 * np.pi * f * t) * np.exp(-4.2 * t) + .45 * np.sin(4 * np.pi * f * t) * np.exp(-7 * t) + .2 * np.sin(2 * np.pi * 4 * f * t) * np.exp(-13 * t)) * np.minimum(1, t / .003)
def bass(m, s):
    t = tt(s); f = hz(m); return np.tanh(1.5 * (np.sin(2 * np.pi * f * t) + .3 * np.sin(4 * np.pi * f * t))) * np.minimum(1, t / .006) * np.clip((s - t) / .05, 0, 1) * np.exp(-1.1 * t)
def kick():
    t = tt(.38); return np.sin(2 * np.pi * (46 * t + 100 * (1 - np.exp(-28 * t)) / 28)) * np.exp(-9 * t)
def clap():
    t = tt(.3); e = sum(np.where(t >= d, np.exp(-(t - d) * k), 0) for d, k in ((0, 130), (.011, 130), (.022, 18))); return filt(filt(rng.standard_normal(len(t)) * e, 900, 'high'), 7500, 'low')
def hat(s=.06): t = tt(s); return filt(rng.standard_normal(len(t)) * np.exp(-t * 4 / s), 7000, 'high')
def whoosh(s=.9):
    t = tt(s); n = rng.standard_normal(len(t)); e = np.sin(np.pi * np.clip(t / s, 0, 1)) ** 2; lo, hi = filt(n, 900, 'low'), filt(filt(n, 1500, 'high'), 6000, 'low'); return (lo * (1 - t / s) + hi * (t / s)) * e
# Am  F  C  G: hopeful, four to the round
CH = [(45, [57, 60, 64, 71]), (41, [57, 60, 65, 67]), (48, [55, 60, 64, 67]), (43, [55, 59, 62, 69])]
LEAD = [[76, None, 74, 72, None, 71, 72, None], [72, None, 69, None, 72, 74, None, 72], [76, None, 79, None, 76, 74, None, 72], [74, None, 71, None, 74, 76, 74, None]]
drums = lambda b: start['hero'] <= b < start['anywhere'] or start['looks'] <= b < BARS - 2
full = lambda b: start['chat'] <= b < start['anywhere'] or start['looks'] <= b < BARS - 2
for b in range(BARS):
    root, notes = CH[b % 4]; t = b * BAR; end = b == BARS - 1
    if b >= BARS - 2: root, notes = CH[2]
    for i, m in enumerate(notes): put(pad(m, BAR), t, .05, (i - 1.5) * .4, .5)
    if b >= 1 and b < BARS - 1:
        for k in range(16 if full(b) else 8):
            st = BEAT / (4 if full(b) else 2); m = notes[[0, 2, 1, 3, 2, 3, 1, 2][k % 8]] + (12 if k % 4 != 3 else 24); put(pluck(m), t + k * st, .085 if k % 4 else .12, .55 * np.sin(k * 1.9), .5)
    if b >= start['hero'] and not end and not start['anywhere'] <= b < start['anywhere'] + 1:
        for k, (bt, ln) in enumerate(((0, .9), (1.5, .45), (2, .9), (3.5, .45))): put(bass(root - 12 if root > 44 else root, ln * BEAT), t + bt * BEAT, .30)
    if full(b) or b == BARS - 2:
        for k, m in enumerate(LEAD[b % 4] if b < BARS - 2 else [72, None, 76, None, 79, None, 84, None]):
            if m: put(pluck(m, 1.6), t + k * BEAT / 2, .13, .15, .8)
    if drums(b):
        for k in range(4):
            q = t + k * BEAT; put(kick(), q, .62); i = int(q * SR); d = tt(.32); duck[i:i + len(d)] = np.minimum(duck[i:i + len(d)], 1 - .42 * np.exp(-d * 9))
            if full(b) and k % 2: put(clap(), q, .13, 0, .35)
            for h in (0, .5) if not full(b) else (0, .25, .5, .75): put(hat(.1 if h == .5 else .045), q + h * BEAT, .05 if h == .5 else .026, .3)
put(pad(48, 4), (BARS - 1) * BAR, .10, 0, .6)
for n in ('intro', 'outro'): put(filt(kick(), 400, 'low'), start[n] * BAR + .12, .7, 0, .9)
for n, b in start.items():
    if b: put(whoosh(), b * BAR - .55, .085, .3 if b % 2 else -.3, .4)
L *= duck; R *= duck; wetL *= duck; wetR *= duck
t = tt(2.2); ir = lambda: filt(rng.standard_normal(len(t)) * np.exp(-3.1 * t), 5200, 'low') * .022
L += fftconvolve(wetL, ir())[:len(L)]; R += fftconvolve(wetR, ir())[:len(R)]
for n, s, f in T['sfx']:
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', os.path.join(HERE, '..', 'app', 'sounds', f + '.ogg'), '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    x = np.frombuffer(raw, np.float32).astype(float); x = x / (np.abs(x).max() + 1e-9)
    if f.startswith('ring'): x = x[:int(1.9 * SR)].copy(); k = int(.35 * SR); x[-k:] *= np.linspace(1, 0, k)
    put(x, start[n] * BAR + s, .3 if not f.startswith('ring') else .2)
m = np.stack([L[:N], R[:N]]); m = filt(m, 30, 'high'); m = np.tanh(m / np.percentile(np.abs(m), 99.7) * .8); fade = int(1.2 * SR); m[:, -fade:] *= np.linspace(1, 0, fade) ** 1.5; m *= .89 / np.abs(m).max()
with wave.open(sys.argv[1], 'wb') as w: w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((m.T * 32767).astype('<i2').tobytes())
print('music', N / SR, 's')
