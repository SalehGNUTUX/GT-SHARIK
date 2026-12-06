#!/usr/bin/env python3
"""Makes Sharik's ringtones and message sounds (app/sounds/*.ogg) from scratch.

Every sound here is synthesised by this script (additive synthesis and Karplus-Strong strings), so the
project owns them outright and they can ship under the project's licence. Run it again after a change:
    python3 tools/make_sounds.py
Needs numpy and ffmpeg (with libvorbis).
"""
import os
import sys
import subprocess
import tempfile
import wave

import numpy as np

SR = 32000
OUT = os.path.join(os.path.dirname(__file__), '..', 'app', 'sounds')
rng = np.random.default_rng(7)

A4 = 440.0
NOTE = {'C': -9, 'C#': -8, 'Db': -8, 'D': -7, 'D#': -6, 'Eb': -6, 'E': -5, 'F': -4, 'F#': -3, 'Gb': -3,
        'G': -2, 'G#': -1, 'Ab': -1, 'A': 0, 'A#': 1, 'Bb': 1, 'B': 2}


def hz(n):
    """'A4', 'F#5', 'Eb4' -> frequency."""
    name, octave = n[:-1], int(n[-1])
    return A4 * 2 ** ((NOTE[name] + 12 * (octave - 4)) / 12)


def silence(sec):
    return np.zeros(int(sec * SR))


def t_(sec):
    return np.arange(int(sec * SR)) / SR


def env(n, attack=0.004, decay=1.0):
    """fast attack, exponential decay (decay = seconds to fall to ~5%)"""
    t = np.arange(n) / SR
    a = np.minimum(1, t / attack)
    return a * np.exp(-3 * t / decay)


def place(track, sig, at):
    i = int(at * SR)
    end = min(len(track), i + len(sig))
    track[i:end] += sig[:end - i]


# ------------------------------------------------------------------ instruments
def marimba(f, dur=0.9):
    t = t_(dur)
    s = (np.sin(2 * np.pi * f * t) * env(len(t), 0.002, dur * 0.7)
         + 0.35 * np.sin(2 * np.pi * f * 3.93 * t) * env(len(t), 0.001, dur * 0.18)
         + 0.12 * np.sin(2 * np.pi * f * 9.2 * t) * env(len(t), 0.001, 0.05))
    return s


def bell(f, dur=2.5):
    t = t_(dur)
    parts = [(1, 1, 1.0), (2.0, .55, .6), (2.76, .45, .45), (5.4, .25, .25), (8.93, .12, .15)]
    s = sum(a * np.sin(2 * np.pi * f * r * t + rng.random() * 6) * env(len(t), 0.002, dur * d) for r, a, d in parts)
    return s / 2


def pluck(f, dur=1.2, bright=0.5):
    """Karplus-Strong string, a little like an oud"""
    n = int(dur * SR)
    p = max(2, int(SR / f))
    buf = rng.uniform(-1, 1, p)
    # soften the excitation (plectrum on gut/nylon)
    for _ in range(int((1 - bright) * 4)):
        buf = 0.5 * (buf + np.roll(buf, 1))
    out = np.zeros(n)
    for i in range(n):
        out[i] = buf[i % p]
        buf[i % p] = 0.996 * 0.5 * (buf[i % p] + buf[(i + 1) % p])
    body = np.convolve(out, np.exp(-np.arange(60) / 12) / 6, mode='same')   # small wooden body
    return (out + body) * env(n, 0.001, dur * 1.5)


def pad(f, dur=1.6):
    t = t_(dur)
    vib = 1 + 0.003 * np.sin(2 * np.pi * 5 * t)
    s = sum(a * np.sin(2 * np.pi * f * k * vib * t) for k, a in [(1, 1), (2, .3), (3, .12)])
    e = np.minimum(1, t / 0.12) * np.minimum(1, (dur - t) / 0.4)
    return s * e


def synth(f, dur=0.35):
    t = t_(dur)
    s = sum(np.sin(2 * np.pi * f * k * t) / k for k in range(1, 8, 2))       # soft square
    return s * env(len(t), 0.003, dur * 0.6)


def phone_bell(dur, f=900):
    """an old telephone: a hammer striking two small bells 20 times a second"""
    t = t_(dur)
    strikes = (np.sin(2 * np.pi * 20 * t) > 0).astype(float)
    hit = np.zeros(len(t))
    hit[1:] = np.maximum(0, np.diff(strikes))
    k = np.exp(-np.arange(int(0.05 * SR)) / (0.012 * SR))
    drive = np.convolve(hit, k)[:len(t)]
    s = sum(a * np.sin(2 * np.pi * f * r * t) for r, a in [(1, 1), (1.18, .8), (2.7, .3), (4.1, .12)])
    edge = np.minimum(1, t / 0.01) * np.minimum(1, (dur - t) / 0.02)
    return s * drive * edge


# ------------------------------------------------------------------ the sounds
def tone_classic():
    tr = silence(3.6)
    place(tr, phone_bell(0.4), 0.0)
    place(tr, phone_bell(0.4), 0.6)
    return tr


def tone_marimba():
    tr = silence(3.4)
    seq = [('E5', 0), ('G5', .15), ('C6', .3), ('G5', .45), ('E5', .6), ('G5', .75), ('C6', .9), ('D6', 1.05), ('E6', 1.2)]
    for n, at in seq:
        place(tr, marimba(hz(n)), at)
    return tr


def tone_chimes():
    tr = silence(4.2)
    for n, at in [('G5', 0), ('E5', .45), ('C5', .9), ('G4', 1.35), ('C5', 2.0)]:
        place(tr, bell(hz(n), 2.2) * 0.8, at)
    return tr


def tone_oud():
    # maqam hijaz on D: D Eb F# G A Bb C D
    tr = silence(4.0)
    seq = [('D4', 0), ('Eb4', .22), ('F#4', .44), ('G4', .66), ('A4', .9), ('G4', 1.2), ('F#4', 1.42), ('Eb4', 1.64), ('D4', 1.9)]
    for n, at in seq:
        place(tr, pluck(hz(n), 1.3, 0.55), at)
    place(tr, pluck(hz('D3'), 1.6, 0.4) * 0.6, 1.9)
    return tr


def tone_soft():
    tr = silence(4.4)
    for n, at in [('C5', 0), ('E5', .35), ('G5', .7), ('B5', 1.05), ('A5', 1.6), ('G5', 1.95)]:
        place(tr, pad(hz(n), 1.4) * 0.6, at)
    return tr


def tone_digital():
    tr = silence(2.6)
    seq = [('A5', 0), ('E6', .12), ('A5', .24), ('E6', .36), ('C#6', .6), ('E6', .72), ('A6', .84)]
    for n, at in seq:
        place(tr, synth(hz(n), 0.3) * 0.7, at)
    return tr


def msg_drop():
    t = t_(0.35)
    f = 700 + 900 * (t / 0.35) ** 0.5
    ph = 2 * np.pi * np.cumsum(f) / SR
    return np.sin(ph) * env(len(t), 0.002, 0.12)


def msg_ding():
    tr = silence(0.9)
    place(tr, marimba(hz('E6'), 0.6), 0)
    place(tr, marimba(hz('B6'), 0.7), 0.12)
    return tr


def msg_chime():
    tr = silence(1.4)
    place(tr, bell(hz('C6'), 1.2) * 0.7, 0)
    return tr


def game_invite():
    # a game invitation: a quick rising fanfare on marimba with a bright plucked answer, twice;
    # unlike any ringtone (no repeated ring) and unlike the short message sounds
    tr = silence(2.6)
    for rep, base in ((0, 0.0), (1, 1.15)):
        for i, n in enumerate(['G5', 'B5', 'D6', 'G6']):
            place(tr, marimba(hz(n), 0.5) * (0.75 + 0.08 * i), base + i * 0.085)
        place(tr, pluck(hz('D6' if rep == 0 else 'E6'), 0.7, 0.8) * 0.55, base + 0.42)
        place(tr, bell(hz('G6'), 0.6) * 0.25, base + 0.42)
    return tr


SOUNDS = {
    'ring-classic': tone_classic, 'ring-marimba': tone_marimba, 'ring-chimes': tone_chimes,
    'ring-oud': tone_oud, 'ring-soft': tone_soft, 'ring-digital': tone_digital,
    'msg-drop': msg_drop, 'msg-ding': msg_ding, 'msg-chime': msg_chime,
    'game-invite': game_invite,
}


def finish(x):
    x = x - np.mean(x)
    x = np.tanh(1.4 * x / (np.max(np.abs(x)) or 1))        # gentle limiter
    return x / np.max(np.abs(x)) * 0.89                      # about -1 dBFS


def main():
    os.makedirs(OUT, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        only = set(sys.argv[1:])                   # names to make again (default: all)
        for name, make in SOUNDS.items():
            if only and name not in only:
                continue
            x = finish(make())
            w = os.path.join(tmp, name + '.wav')
            with wave.open(w, 'wb') as f:
                f.setnchannels(1); f.setsampwidth(2); f.setframerate(SR)
                f.writeframes((x * 32767).astype('<i2').tobytes())
            dst = os.path.join(OUT, name + '.ogg')
            subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', w, '-c:a', 'libvorbis', '-q:a', '4',
                            '-map_metadata', '-1', dst], check=True)
            print(f'{name:14s} {len(x) / SR:4.1f}s  {os.path.getsize(dst) // 1024} KB')


if __name__ == '__main__':
    main()
