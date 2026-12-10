import math, random, os
from PIL import Image, ImageDraw, ImageFilter, ImageChops, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
FD = os.environ.get('CANVAS_FONTS', os.path.join(HERE, 'fonts')) + '/'
W, H, S, M = 3000, 4200, 2, 240
PINK = (226, 137, 179)
INK = (52, 92, 54)
CREAM = (243, 239, 228)
WASH = (247, 208, 225)
HALO = 9  # cream rim width (1x px)

img = Image.new('RGB', (W * S, H * S), PINK)
d = ImageDraw.Draw(img)


def wob(seed):
    r = random.Random(seed)
    ph = [r.uniform(0, 6.28) for _ in range(3)]
    fr = [r.uniform(2, 4), r.uniform(6, 9), r.uniform(13, 19)]
    return lambda t: 0.55 * math.sin(fr[0] * t + ph[0]) + 0.3 * math.sin(fr[1] * t + ph[1]) + 0.15 * math.sin(fr[2] * t + ph[2])


def resample(pts):
    L = [0.0]
    for a, b in zip(pts, pts[1:]):
        L.append(L[-1] + math.dist(a, b))
    return L


def stroke(pts, prof, color=INK, grow=0.0, seed=1, jit=0.10, step=1.0):
    """Brush stroke: stamp discs along a polyline; prof(t)->width in 1x px."""
    L = resample(pts)
    tot = L[-1]
    if tot == 0:
        return
    n = max(2, int(tot * S / step))
    nz = wob(seed)
    j = 0
    for i in range(n):
        s = tot * i / (n - 1)
        while j < len(L) - 2 and L[j + 1] < s:
            j += 1
        seg = L[j + 1] - L[j] or 1
        u = (s - L[j]) / seg
        x = pts[j][0] + (pts[j + 1][0] - pts[j][0]) * u
        y = pts[j][1] + (pts[j + 1][1] - pts[j][1]) * u
        t = s / tot
        w = prof(t) * (1 + jit * nz(t * 6))
        r = (w / 2 + grow) * S
        if r <= 0.3:
            continue
        d.ellipse([x * S - r, y * S - r, x * S + r, y * S + r], fill=color)


def inked(pts, prof, seed=1, jit=0.10):
    stroke(pts, prof, CREAM, HALO, seed, jit)
    stroke(pts, prof, INK, 0, seed, jit)


def taper(w, a=0.12, b=0.12, lo=0.12):
    def f(t):
        k = 1.0
        if t < a:
            k = lo + (1 - lo) * math.sin(t / a * math.pi / 2)
        elif t > 1 - b:
            k = lo + (1 - lo) * math.sin((1 - t) / b * math.pi / 2)
        return w * k
    return f


def poly(points, fill):
    d.polygon([(x * S, y * S) for x, y in points], fill=fill)


def ell(cx, cy, rx, ry, fill):
    d.ellipse([(cx - rx) * S, (cy - ry) * S, (cx + rx) * S, (cy + ry) * S], fill=fill)


def bez(p0, p1, p2, n=80):
    return [((1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0],
             (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1]) for t in (i / n for i in range(n + 1))]


def petal_pts(L, Wd):
    left, right = [], []
    for i in range(41):
        t = i / 40
        hw = Wd * math.sqrt(t) * (1 - 0.32 * t)
        left.append((-hw, t * L))
        right.append((hw, t * L))
    tip = [(0, L * 0.84)]
    return left + tip + right[::-1]


def rot(pts, ang, ox, oy):
    c, s = math.cos(ang), math.sin(ang)
    return [(ox + x * c - y * s, oy + x * s + y * c) for x, y in pts]


def blossom(cx, cy, R, ang, fill, center=None):
    for k in range(5):
        a = ang + k * 2 * math.pi / 5
        poly(rot(petal_pts(R, R * 0.62), a - math.pi / 2, cx, cy), fill)
    if center:
        ell(cx, cy, R * 0.16, R * 0.16, center)
        for k in range(5):
            a = ang + k * 2 * math.pi / 5 + math.pi / 5
            ell(cx + math.cos(a) * R * 0.3, cy + math.sin(a) * R * 0.3, R * 0.05, R * 0.05, center)


# ---------------------------------------------------------------- the bowl
cx, cy, rx, ry, DP = 1290, 1870, 960, 400, 800
footT, footB, footW = cy + DP - 60, cy + DP + 110, 290

# ground: one heavy horizon stroke under the foot
inked([(cx - 560, footB + 34), (cx - 100, footB + 30), (cx + 520, footB + 40)],
      lambda t: 10 + 34 * math.sin(math.pi * t) ** 1.4, seed=11)

# foot ring
foot = [(cx - footW, footT), (cx + footW, footT), (cx + footW - 34, footB), (cx - footW + 34, footB)]
stroke(foot + [foot[0]], lambda t: 12, CREAM, HALO, seed=3)
poly(foot, CREAM)
for i in range(23):  # wood-grain hatching where the form meets the ground
    x = cx - footW + 40 + i * (2 * footW - 80) / 22
    yy0 = footT + 30 + (i * 37 % 23)
    inked_ = stroke([(x, yy0), (x - 6 + (i % 3) * 3, footB - 12)], taper(5 + (i % 4) * 1.5, .3, .3, .2), INK, 0, seed=40 + i)
stroke([foot[3], foot[0]], taper(18), seed=5)
stroke([foot[1], foot[2]], taper(26), seed=6)
stroke([foot[3], foot[2]], taper(30, .2, .2, .3), seed=7)

# body silhouette (lower half-ellipse) + rim
body = [(cx + rx * math.cos(th), cy + DP * math.sin(th) ** 1.05) for th in (math.pi * i / 240 for i in range(241))]
sil_prof = lambda t: 14 + 46 * math.sin(math.pi * t) ** 2 * (0.6 + 0.4 * t)
stroke(body, sil_prof, CREAM, HALO, seed=21)
poly(body, CREAM)
ell(cx, cy, rx, ry, CREAM)

# blossom pattern on the bowl wall (left / centre, the lit side)
rimfront = lambda x: cy + ry * math.sqrt(max(0, 1 - ((x - cx) / rx) ** 2))
bodyb = lambda x: cy + DP * math.sqrt(max(0, 1 - ((x - cx) / rx) ** 2)) ** 1.05
rnd = random.Random(5)
spots = []
for (fx, fv, br) in [(-0.72, 0.42, 34), (-0.56, 0.62, 58), (-0.40, 0.30, 40), (-0.30, 0.72, 76), (-0.14, 0.40, 46),
                     (0.02, 0.70, 60), (0.16, 0.30, 32), (0.24, 0.60, 42), (-0.62, 0.20, 22), (0.10, 0.88, 24)]:
    bx = cx + fx * rx
    top, bot = rimfront(bx), bodyb(bx)
    spots.append((bx, top + (bot - top) * fv, br))
for (bx, by, br) in spots:
    if rimfront(bx) + br + 20 < by < bodyb(bx) - br - 20:
        blossom(bx, by, br, rnd.uniform(0, 6.28), PINK, CREAM)

# throwing rings on the shaded lower right
for k in range(7):
    a = 0.93 - k * 0.055
    th0, th1 = 0.10 * math.pi + k * 0.012, 0.34 * math.pi - k * 0.01
    pts = [(cx + rx * a * math.cos(th), cy + 40 + (DP - 40) * a * math.sin(th)) for th in
           (th0 + (th1 - th0) * i / 60 for i in range(61))]
    stroke(pts, taper(9 - k * 0.6, .25, .35, .1), seed=60 + k)

# matcha surface
tcx, tcy, trx, try_ = cx + 10, cy + 40, 880, 330
ell(tcx, tcy, trx, try_, INK)
# froth spiral (the final pour)
sp = []
for i in range(400):
    t = i / 399
    r = 0.06 + 0.58 * t
    a = -0.6 + t * 2.6 * 2 * math.pi
    sp.append((tcx - 40 + trx * r * math.cos(a), tcy - 10 + try_ * r * math.sin(a)))
stroke(sp, lambda t: 6 + 30 * math.sin(math.pi * min(1, t * 1.15)) ** 0.8, CREAM, 0, seed=77, jit=0.18)
rb = random.Random(9)
for _ in range(46):  # micro-foam beads riding the outer turn
    a = rb.uniform(0, 2 * math.pi)
    r = rb.uniform(0.70, 0.92)
    bx, by = tcx + trx * r * math.cos(a), tcy + try_ * r * math.sin(a)
    br = rb.uniform(4, 11)
    ell(bx, by, br, br * 0.8, CREAM)
    ell(bx, by, br * 0.45, br * 0.36, INK)

# contours
rim = [(cx + rx * math.cos(a), cy + ry * math.sin(a)) for a in (2 * math.pi * i / 480 for i in range(481))]
stroke(rim, lambda t: 9 + 20 * max(0, math.sin(2 * math.pi * t)) ** 1.5, seed=31)
stroke(body, sil_prof, seed=21)

# ---------------------------------------------------------------- the leap
LX, LY = 1840, 1665
# ripples where the surface breaks
for k, (ax, ay, w) in enumerate([(150, 50, 5), (215, 74, 3.5)]):
    rp = [(LX + ax * math.cos(a), LY + ay * math.sin(a)) for a in (0.15 * math.pi + 1.7 * math.pi * i / 160 for i in range(161))]
    stroke(rp, taper(w, .3, .3, .1), CREAM, 0, seed=300 + k)
# crown: short rising tongues, each crowned with a bead
crown = [(-78, 6, 70, -0.35), (-40, -14, 118, -0.12), (4, -20, 150, 0.05), (46, -12, 112, 0.22), (82, 8, 64, 0.4)]
for i, (dx, dy, h, lean) in enumerate(crown):
    bx, by = LX + dx, LY + dy
    tx, ty = bx + h * math.sin(lean), by - h * math.cos(lean)
    pts = bez((bx, by), (bx + (tx - bx) * 0.3, by - h * 0.6), (tx, ty), 30)
    inked(pts, lambda t: 30 * (1 - t) ** 0.9 + 7, seed=200 + i, jit=0.05)
    r = 12 if i != 2 else 15
    ell(tx, ty - r * 0.6, r + HALO, r + HALO, CREAM)
    ell(tx, ty - r * 0.6, r, r, INK)

def tear(x, y, r, ang):
    # teardrop with its tail pointing back along the flight path
    c, s_ = math.cos(ang), math.sin(ang)
    pts = []
    for i in range(73):
        a = 2 * math.pi * i / 72
        rr = r * (1 + 1.25 * max(0, -math.cos(a)) ** 3)
        px, py = rr * math.cos(a), r * math.sin(a) * (1 - 0.55 * max(0, -math.cos(a)) ** 2)
        pts.append((x + px * c - py * s_, y + px * s_ + py * c))
    stroke(pts + [pts[0]], lambda t: 4, CREAM, HALO - 1, seed=int(x))
    poly(pts, INK)
    ell(x + r * 0.15 * c - r * 0.3, y - r * 0.38, r * 0.2, r * 0.2, CREAM)

# five drops thrown out on one arc, largest first
arc = [(1990, 1380, 38), (2160, 1200, 31), (2330, 1095, 24), (2490, 1040, 17), (2630, 1020, 11)]
prev = (LX + 4, LY - 190)
for (x, y, r) in arc:
    tear(x, y, r, math.atan2(y - prev[1], x - prev[0]))
    prev = (x, y)

# ---------------------------------------------------------------- drifting particles
def loose_petal(x, y, L, ang):
    pts = rot(petal_pts(L, L * 0.62), ang, x, y)
    stroke(pts + [pts[0]], lambda t: 7, CREAM, HALO, seed=int(x))
    poly(pts, WASH)
    stroke(pts + [pts[0]], lambda t: 5 + 3 * math.sin(math.pi * t), INK, 0, seed=int(y))


def leaf(x, y, L, ang):
    pts = []
    for i in range(61):
        t = i / 60
        pts.append((t * L, 0.27 * L * math.sin(math.pi * t) ** 0.9 * (1 - 0.25 * t)))
    for i in range(60, -1, -1):
        t = i / 60
        pts.append((t * L, -0.24 * L * math.sin(math.pi * t) ** 0.9 * (1 - 0.15 * t)))
    P = rot(pts, ang, x, y)
    stroke(P, lambda t: 8, CREAM, HALO, seed=3)
    poly(P, INK)
    stroke(rot([(L * 0.06, 0), (L * 0.5, -L * 0.02), (L * 0.92, 0)], ang, x, y), taper(7, .2, .4, .2), CREAM, 0, seed=4)
    for k in range(4):
        u = 0.22 + k * 0.17
        stroke(rot([(L * u, -L * 0.01), (L * (u + 0.1), -L * 0.13)], ang, x, y), taper(4), CREAM, 0, seed=5 + k)
        stroke(rot([(L * (u + 0.05), 0), (L * (u + 0.15), L * 0.13)], ang, x, y), taper(4), CREAM, 0, seed=9 + k)
    stroke(rot([(-L * 0.12, L * 0.03), (0, 0)], ang, x, y), taper(9, .1, .5, .4), INK, 0, seed=12)


loose_petal(1420, 1190, 96, 0.9)
loose_petal(2560, 1360, 84, 2.3)
loose_petal(860, 1210, 60, -2.0)
loose_petal(2440, 2290, 70, -0.4)
leaf(2330, 1670, 220, -0.35)
leaf(2700, 2010, 150, 2.6)

# ---------------------------------------------------------------- five studies
def study(px, py, phase):
    R, rt = 168, 120
    ell(px, py, R + HALO, R + HALO, CREAM)
    ell(px, py, R, R, CREAM)
    ring = [(px + R * 0.93 * math.cos(a), py + R * 0.93 * math.sin(a)) for a in (2 * math.pi * i / 200 for i in range(201))]
    stroke(ring, lambda t: 9 + 14 * max(0, math.sin(2 * math.pi * t + 0.4)) ** 1.5, seed=100 + phase)
    # tea disk on its own layer, clipped
    sz = int(2 * rt * S)
    lay = Image.new('RGB', (sz, sz), INK)
    ld = ImageDraw.Draw(lay)
    o = rt
    r = random.Random(phase)

    def lst(pts, w):
        for i in range(len(pts) - 1):
            (x0, y0), (x1, y1) = pts[i], pts[i + 1]
            n = int(math.dist(pts[i], pts[i + 1]) * S) + 1
            for k in range(n):
                u = k / n
                x, y = (x0 + (x1 - x0) * u) * S, (y0 + (y1 - y0) * u) * S
                ww = w(i / (len(pts) - 1)) * S / 2
                ld.ellipse([x - ww, y - ww, x + ww, y + ww], fill=CREAM)

    if phase == 0:  # resting powder
        for _ in range(170):
            a, rr = r.uniform(0, 6.28), abs(r.gauss(0, 34))
            x, y = o - 22 + rr * math.cos(a), o + 18 + rr * math.sin(a) * 0.75
            q = r.uniform(1.5, 4.2) * S
            ld.ellipse([x * S - q, y * S - q, x * S + q, y * S + q], fill=CREAM)
    elif phase in (1, 2):  # first and vigorous strokes
        peaks = 3 if phase == 1 else 8
        pts = []
        for i in range(peaks * 12 + 1):
            t = i / (peaks * 12)
            x = o - 92 + 184 * t
            y = o + (46 if phase == 1 else 70) * math.sin(t * peaks * math.pi) * math.sin(math.pi * t) ** 0.4
            pts.append((x, y + r.uniform(-2, 2)))
        lst(pts, lambda t: (5 if phase == 1 else 9) * (0.4 + math.sin(math.pi * t)))
    elif phase == 3:  # foam
        for _ in range(150):
            a, rr = r.uniform(0, 6.28), rt * math.sqrt(r.uniform(0, 1))
            x, y = o + rr * math.cos(a), o + rr * math.sin(a)
            q = r.uniform(3, 10) * S
            ld.ellipse([x * S - q, y * S - q, x * S + q, y * S + q], fill=CREAM)
            ld.ellipse([x * S - q * .45, y * S - q * .45, x * S + q * .45, y * S + q * .45], fill=INK)
    else:  # the final spiral
        pts = []
        for i in range(160):
            t = i / 159
            rr = 8 + 82 * t
            a = t * 2.4 * 2 * math.pi
            pts.append((o - 6 + rr * math.cos(a), o + rr * math.sin(a)))
        lst(pts, lambda t: 3 + 11 * math.sin(math.pi * min(1, t * 1.1)) ** 0.8)
    msk = Image.new('L', (sz, sz), 0)
    ImageDraw.Draw(msk).ellipse([0, 0, sz - 1, sz - 1], fill=255)
    img.paste(lay, (int((px - rt) * S), int((py - rt) * S)), msk)


SY = 3390
xs = [M + 300 + i * (W - 2 * M - 600) / 4 for i in range(5)]
for i, x in enumerate(xs):
    study(x, SY, i)

# ---------------------------------------------------------------- typography
def sans(size, wght):
    f = ImageFont.truetype(os.path.join(HERE, 'NotoSansJP.ttf'), int(size * S))
    f.set_variation_by_axes([wght])
    return f


def tracked(x, y, s, font, track, fill, align='l'):
    wsum = sum(d.textlength(c, font=font) for c in s) + track * S * (len(s) - 1)
    x = x * S - (wsum / 2 if align == 'c' else wsum if align == 'r' else 0)
    for c in s:
        d.text((x, y * S), c, font=font, fill=fill)
        x += d.textlength(c, font=font) + track * S
    return wsum / S


# heading: ultra-condensed, flat-cut, monoline -- stretched tall like timber posts
HEAD, HW, HH = 'MATCHA', 1840, 640
anton = ImageFont.truetype(os.path.join(HERE, 'Anton.ttf'), 1000)
bb = anton.getbbox(HEAD)
lay = Image.new('L', (bb[2] - bb[0], bb[3] - bb[1]), 0)
ImageDraw.Draw(lay).text((-bb[0], -bb[1]), HEAD, font=anton, fill=255)
lay = lay.resize((HW * S, HH * S), Image.LANCZOS)
img.paste(Image.new('RGB', lay.size, INK), (M * S, M * S), lay)
HB = M + HH  # heading baseline

# vertical kanji column, right edge, same height band as the heading
jp = ImageFont.truetype(os.path.join(HERE, 'NotoSerifJP.ttf'), 118 * S)
jp.set_variation_by_axes([900])
colx = W - M - 118
for i, ch in enumerate('一期一会'):
    b2 = d.textbbox((0, 0), ch, font=jp)
    d.text(((colx + (118 - (b2[2] - b2[0]) / S) / 2) * S - b2[0], (M + i * 168) * S - b2[1] + (168 - 118) / 2 * S * 0 ), ch, font=jp, fill=INK)

# supporting lines: wide, open, light
body = sans(46, 300)
small = sans(30, 400)
tracked(M + 6, HB + 52, 'One bowl, one meeting.', body, 1, INK)
tracked(colx + 59, M + 4 * 168 + 18, 'ICHIGO', small, 5, INK, 'c')
tracked(colx + 59, M + 4 * 168 + 58, 'ICHIE', small, 5, INK, 'c')

names = ['Powder', 'Stroke', 'Whisk', 'Foam', 'Pour']
for i, x in enumerate(xs):
    tracked(x, SY + 205, ['I', 'II', 'III', 'IV', 'V'][i], small, 6, INK, 'c')
    tracked(x, SY + 250, names[i], sans(36, 300), 1, INK, 'c')

FY = H - M - 44
foot = sans(32, 350)
tracked(M, FY, 'Jingūmae, Shibuya, Tōkyō', foot, 2, INK, 'l')
tracked(W / 2, FY, '35.6702 N   139.7027 E', foot, 2, INK, 'c')
tracked(W - M, FY, 'Open everyday   7AM – 9PM', foot, 2, INK, 'r')
d.rectangle([M * S, (SY - 300) * S, (W - M) * S, (SY - 300) * S + 2 * S], fill=INK)

# ---------------------------------------------------------------- finish
out = img.resize((W, H), Image.LANCZOS)
noise = Image.effect_noise((W, H), 40).filter(ImageFilter.GaussianBlur(0.6))
noise = noise.point(lambda v: 128 + (v - 128) * 0.16)
out = ImageChops.add(out, Image.merge('RGB', [noise] * 3), 1, -128)
out.save(os.path.join(HERE, 'ceremonial-mischief.png'), optimize=True)
out.resize((1000, 1400), Image.LANCZOS).save(os.path.join(HERE, 'preview.png'))
out.save(os.path.join(HERE, 'ceremonial-mischief.pdf'), resolution=300)
print('ok')
