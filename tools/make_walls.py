#!/usr/bin/env python3
"""Draws the chat wallpapers' patterns (our own simple shapes) and writes them into app/app.css between the
two "walls" marks. Run: python3 tools/make_walls.py"""
import math, random, re, urllib.parse
from pathlib import Path

CSS = Path(__file__).resolve().parent.parent / 'app' / 'app.css'
# each in a 24×24 box, lines only
SHAPES = [
    'M4 5h16v11h-9l-4 4v-4H4z', 'M12 20C3 13 4 5 9 5c2 0 3 2 3 3 0-1 1-3 3-3 5 0 6 8-3 15z', 'M12 3l2.6 6 6.4.6-4.8 4.3 1.4 6.4L12 17l-5.6 3.3 1.4-6.4L3 9.6 9.4 9z',
    'M3 19c5 0 6-3 8-14 5 3 8 8 8 14zM2 22c2-2 4 1 6-.5s4 1 6-.5 4 1 6-.5', 'M7 8h10c4 0 5 9 3 9s-3-3-4-3H8c-1 0-2 3-4 3s-1-9 3-9zM8 10v3M6.500 11.500h3M16 10.500v.1M18 12v.1', 'M7 3h10v18H7zM11 18h2',
    'M3 6h18v12H3zM3 7l9 6 9-6', 'M9 18V5l10-2v13M9 18a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0zM19 16a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0z', 'M3 8h4l2-3h6l2 3h4v11H3zM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0z',
    'M3 12l9-8 9 8M6 10v10h12V10M10 20v-5h4v5', 'M18 15A8 8 0 1 1 11 4a6.500 6.500 0 0 0 7 11z', 'M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 10h2a2 2 0 0 1 0 5h-2M8 3v3M12 3v3',
    'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3M12 14v3', 'M4 11a11 11 0 0 1 16 0M7 14a7 7 0 0 1 10 0M12 18v.1', 'M3 13l18-9-7 17-3-7zM11 14l10-10', 'M12 3v18M3 12h18M6 6l12 12M18 6L6 18',
    'M12 21V10M12 10C8 4 4 6 4 10c3-1 6-1 8 0zM12 10c4-6 8-4 8 0-3-1-6-1-8 0zM9 21h6',
]


def svg(w, h, body, width=1.5):
    return (f"<svg xmlns='http://www.w3.org/2000/svg' width='{w}' height='{h}' viewBox='0 0 {w} {h}' fill='none' stroke='#000' "
            f"stroke-width='{width}' stroke-linecap='round' stroke-linejoin='round'>{body}</svg>")


def scatter(shapes, n, cell, size, seed):
    """One shape in each cell of an n×n board, turned and moved a little but never over the edge, so it repeats without a seam."""
    rnd, out, last = random.Random(seed), [], []
    for i in range(n * n):
        k = rnd.choice([x for x in range(len(shapes)) if x not in last[-min(6, len(shapes) - 1):]] or [0]); last.append(k)
        s = size * rnd.uniform(.8, 1.08) / 24; free = (cell - size * 1.2) / 2
        x, y = (i % n + .5) * cell + rnd.uniform(-free, free), (i // n + .5) * cell + rnd.uniform(-free, free)
        out.append(f"<path transform='translate({x:.1f} {y:.1f}) rotate({rnd.randint(-28, 28)}) scale({s:.2f}) translate(-12 -12)' d='{shapes[k]}'/>")
    return svg(n * cell, n * cell, ''.join(out))


def star8(cx, cy, r):
    pts = [(cx + (r if i % 2 == 0 else r * .765) * math.cos(i * math.pi / 8), cy + (r if i % 2 == 0 else r * .765) * math.sin(i * math.pi / 8)) for i in range(16)]
    return 'M' + 'L'.join(f'{x:.1f} {y:.1f}' for x, y in pts) + 'z'


def zellij():
    """Eight-pointed stars that touch at their tips, and the crosses left between them."""
    c = 72; r = c / 2
    d = star8(r, r, r) + star8(r, r, r * .55) + f'M0 0L{r * .46:.1f} {r * .46:.1f}M{c} 0L{c - r * .46:.1f} {r * .46:.1f}M0 {c}L{r * .46:.1f} {c - r * .46:.1f}M{c} {c}L{c - r * .46:.1f} {c - r * .46:.1f}'
    return svg(c, c, f"<path d='{d}'/>", 1.2)


def waves():
    d = ''
    for row, off in ((0, 0), (1, 30)):
        for cx in (off - 30, off + 30, off + 90):
            for r in (30, 21, 12):
                d += f'M{cx - r} {30 + row * 30}a{r} {r} 0 0 1 {2 * r} 0'
    return svg(60, 60, f"<path d='{d}'/>", 1.2)


def dots():
    return svg(28, 28, "<g fill='#000' stroke='none'><circle cx='7' cy='7' r='1.7'/><circle cx='21' cy='21' r='1.700'/></g>")


def stars():
    rnd, b = random.Random(5), ''
    for i in range(46):
        x, y, r = rnd.uniform(6, 234), rnd.uniform(6, 234), rnd.choice([.7, .9, 1.2, 1.7])
        b += f"<circle cx='{x:.0f}' cy='{y:.0f}' r='{r}'/>"
    for x, y in ((40, 60), (170, 35), (120, 150), (205, 190)):
        b += f"<path d='M{x} {y - 6}q1 5 6 6q-5 1-6 6q-1-5-6-6q5-1 6-6z'/>"
    return svg(240, 240, f"<g fill='#000' stroke='none'>{b}</g>")


def net():
    """People joined by lines, as the app joins them: points on a repeating board, each tied to its near ones."""
    rnd, n, c = random.Random(11), 5, 64; size = n * c
    pts = {(i, j): ((i + .5) * c + rnd.uniform(-18, 18), (j + .5) * c + rnd.uniform(-18, 18)) for i in range(n) for j in range(n)}
    line, dot = '', ''
    for (i, j), (x, y) in pts.items():
        dot += f"<circle cx='{x:.0f}' cy='{y:.0f}' r='{rnd.choice([1.8, 2.4, 3.4])}'/>"
        for di, dj in ((1, 0), (0, 1), (1, 1)):
            if rnd.random() < .3: continue
            a, b = (i + di) % n, (j + dj) % n; X, Y = pts[a, b]; X += size * (i + di >= n); Y += size * (j + dj >= n)
            for ox in ((0, -size) if X > size else (0,)):
                for oy in ((0, -size) if Y > size else (0,)): line += f'M{x + ox:.0f} {y + oy:.0f}L{X + ox:.0f} {Y + oy:.0f}'
    return svg(size, size, f"<path d='{line}' stroke-opacity='.55'/><g fill='#000' stroke='none'>{dot}</g>", .8)


# scenes: they stand at the foot of the chat, in paler layers behind darker ones, and repeat sideways without a seam
SW, SH = 640, 230


def ridge(base, amps, op, sharp=False):
    pts = []
    for x in range(0, SW + 1, 8):
        y = base
        for k, a, ph in amps:
            v = math.sin(2 * math.pi * k * x / SW + ph); y -= a * (1 - abs(v)) if sharp else a * v
        pts.append(f'{x} {y:.0f}')
    return f"<path fill-opacity='{op}' d='M{'L'.join(pts)}L{SW} {SH}L0 {SH}z'/>"


def scene(body): return f"<svg xmlns='http://www.w3.org/2000/svg' width='{SW}' height='{SH}' viewBox='0 0 {SW} {SH}' fill='#000'>{body}</svg>"


def dunes(): return scene(ridge(120, [(1, 26, .4), (2, 10, 1)], .3) + ridge(160, [(1, 22, 2.6), (3, 7, 0)], .5) + ridge(196, [(1, 14, 4.4), (2, 9, 2)], .8))


def peaks(): return scene(ridge(165, [(2, 70, .3), (5, 16, 1)], .28, True) + ridge(195, [(3, 62, 1.1), (7, 12, 0)], .5, True) + ridge(212, [(2, 16, 2), (5, 5, 1)], .85))


def medina():
    """An old town: houses with arches, domes, a square minaret and palms."""
    rnd, out = random.Random(4), ''
    for op, low, high, step in ((.3, 70, 120, 64), (.62, 36, 78, 53.333)):
        x, d, holes = 0, '', ''
        while x < SW - 1:
            h = rnd.uniform(low, high); y = SH - h; w = step
            d += f'M{x:.0f} {SH}V{y:.0f}h{w:.0f}V{SH}z'
            kind = rnd.choice('dcca')
            if kind == 'd': d += f'M{x + w * .18:.0f} {y:.0f}a{w * .32:.1f} {w * .36:.1f} 0 0 1 {w * .64:.1f} 0zM{x + w / 2 - .8:.1f} {y - w * .36 - 9:.0f}h1.6v10h-1.6z'
            elif kind == 'c': d += ''.join(f'M{x + w * (.08 + .2 * i):.1f} {y + .5:.0f}v-6h{w * .1:.1f}v6z' for i in range(5))
            for i in (0, 1):
                ax, ay = x + w * (.2 + .38 * i), y + h * .34; aw = w * .18
                d += f'M{ax:.1f} {ay + 15:.0f}v-9a{aw / 2:.1f} {aw / 2:.1f} 0 0 1 {aw:.1f} 0v9z'
            x += w
        out += f"<path fill-rule='evenodd' fill-opacity='{op}' d='{d}'/>"
    for x, top in ((150, 18), (470, 48)):
        out += (f"<path fill-rule='evenodd' fill-opacity='.62' d='M{x} {SH}V{top + 34}h30V{SH}zM{x - 3} {top + 34}v-5h36v5zM{x + 8} {top + 29}V{top + 13}h14v16zM{x + 8} {top + 13}a7 8 0 0 1 14 0z"
                f"M{x + 14.2} {top - 6}h1.600v12h-1.600zM{x + 10} {top + 66}v-11a5 5 0 0 1 10 0v11z'/>")
    return scene(out)


def deep():
    """The sea floor, weeds, bubbles and the app's shark passing by."""
    shark = ("<g transform='translate({x} {y}) scale({s})' fill-opacity='{o}'><path d='M0 22C26 2 74-2 118 14L146-6Q138 16 148 38L118 25C92 38 54 42 26 34L34 30 14 29z"
             "M58 4Q70-18 90-24 84-6 92 7zM56 33Q52 50 38 60 66 56 78 35z'/></g>")
    weed = ''
    for x, h in ((60, 70), (76, 96), (92, 58), (300, 60), (316, 84), (540, 90), (556, 64), (572, 104)):
        weed += f'M{x} {SH}c-12-{h * .3:.0f} 12-{h * .45:.0f} 0-{h}q18 {h * .5:.0f} 8 {h}z'
    b = ''.join(f"<circle cx='{x}' cy='{y}' r='{r}' fill='none' stroke='#000' stroke-width='1.500' stroke-opacity='.6'/>" for x, y, r in ((330, 92, 5), (342, 70, 3.5), (334, 50, 6), (120, 60, 4), (110, 38, 2.5), (600, 70, 4.5), (590, 46, 3)))
    return scene(shark.format(x=180, y=52, s=.92, o=.6) + shark.format(x=440, y=110, s=.5, o=.34) + b + f"<path fill-opacity='.42' d='{weed}'/>" + ridge(206, [(1, 9, 1), (3, 5, 0)], .45) + ridge(219, [(2, 6, 3)], .8))


SCENES = {'deep': deep(), 'medina': medina(), 'dunes': dunes(), 'peaks': peaks()}
PATTERNS = {'doodle': (scatter(SHAPES, 8, 52, 30, 7), 416), 'hearts': (scatter([SHAPES[1], SHAPES[2], SHAPES[1]], 5, 54, 24, 3), 270),
            'zellij': (zellij(), 72), 'waves': (waves(), 60), 'dots': (dots(), 28), 'net': (net(), 320), 'stars': (stars(), 240)}
rules = ''
for name, (s, size) in PATTERNS.items():
    u = 'url("data:image/svg+xml,' + urllib.parse.quote(s, safe=" ='/:;,()-.") + '")'
    rules += f'.wallp[data-p="{name}"]::before {{ -webkit-mask-image: {u}; mask-image: {u}; -webkit-mask-size: {size}px; mask-size: {size}px; }}\n'
for name, v in SCENES.items():
    u = 'url("data:image/svg+xml,' + urllib.parse.quote(v, safe=" ='/:;,()-.") + '")'
    rules += f'.wallp[data-s="{name}"]::after {{ -webkit-mask-image: {u}; mask-image: {u}; }}\n'
css = CSS.read_text(encoding='utf8')
a, z = '/* walls: made by tools/make_walls.py */\n', '/* walls end */'
assert css.count(a) == 1 and css.count(z) == 1
css = css[:css.index(a) + len(a)] + rules + css[css.index(z):]
CSS.write_text(css, encoding='utf8')
print({k: len(v[0]) for k, v in PATTERNS.items()}, {k: len(v) for k, v in SCENES.items()})
