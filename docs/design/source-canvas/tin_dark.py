import math, random, os
from PIL import Image, ImageDraw, ImageFilter, ImageChops, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
FD = os.environ.get('CANVAS_FONTS', os.path.join(HERE, 'fonts')) + '/'
W, H, S, M = 1200, 1200, 2, 0
PINK = (226, 137, 179)
INK = (52, 92, 54)
CREAM = (243, 239, 228)
WASH = (247, 208, 225)
HALO = 9  # cream rim width (1x px)

img = Image.new('RGB', (W * S, H * S), WASH)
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



import sys
bg = sys.argv[1] if len(sys.argv)>1 else 'wash'
LIDIN = (64,108,66)
if bg.startswith('dark'):
    INK = (243,239,228); CREAM = (18,32,26); PINK = (238,156,195); WASH = (59,36,49); LIDIN = (205,200,186)
    stroke.__defaults__ = (INK, 0.0, 1, 0.10, 1.0)
    d.rectangle([0,0,W*S,H*S], fill=WASH)
if bg=='pink': d.rectangle([0,0,W*S,H*S], fill=PINK)
cx, top, bot, rw = 600, 300, 960, 250
ry = 62
# shadow ground stroke
inked([(cx-330, bot+60), (cx, bot+56), (cx+340, bot+66)], lambda t: 8 + 26*math.sin(math.pi*t)**1.4, seed=11)
# body
body = [(cx-rw, top+90)] + [(cx + rw*math.cos(a), bot + ry*math.sin(a)) for a in (math.pi - math.pi*i/120 for i in range(121))][::-1] + [(cx+rw, top+90)]
body = [(cx-rw, top+90)] + [(cx - rw*math.cos(math.pi*i/120), bot + ry*math.sin(math.pi*i/120)) for i in range(121)] + [(cx+rw, top+90)]
stroke(body+[body[0]], lambda t: 16, CREAM, HALO, seed=3)
poly(body, CREAM)
# label band (pink) with blossoms
band_t, band_b = top+300, top+560
band = [(cx-rw, band_t)] + [(cx - rw*math.cos(math.pi*i/120), band_b + ry*0.9*math.sin(math.pi*i/120)) for i in range(121)] + [(cx+rw, band_t)] + [(cx + rw*math.cos(math.pi*i/120), band_t + ry*0.9*math.sin(math.pi*i/120)) for i in range(121)]
poly(band, PINK)
rnd = random.Random(4)
for (bx, by, br) in [(cx-170, band_t+150, 40), (cx-60, band_t+95, 26), (cx+150, band_t+170, 46), (cx+40, band_t+210, 30), (cx+210, band_t+70, 22), (cx-215, band_t+60, 20)]:
    blossom(bx, by, br, rnd.uniform(0, 6.28), CREAM)
stroke([(cx - rw*math.cos(math.pi*i/120), band_t + ry*0.9*math.sin(math.pi*i/120)) for i in range(121)], lambda t: 6+4*math.sin(math.pi*t), seed=8)
stroke([(cx - rw*math.cos(math.pi*i/120), band_b + ry*0.9*math.sin(math.pi*i/120)) for i in range(121)], lambda t: 6+5*math.sin(math.pi*t), seed=9)
# lid
lid_t, lid_b = top, top+110
lid = [(cx-rw-14, lid_t)] + [(cx - (rw+14)*math.cos(math.pi*i/120), lid_b + ry*math.sin(math.pi*i/120)) for i in range(121)] + [(cx+rw+14, lid_t)]
stroke(lid+[lid[0]], lambda t: 14, CREAM, HALO, seed=13)
poly(lid, INK)
ell(cx, lid_t, rw+14, ry, INK)
ell(cx, lid_t-4, rw-14, ry-14, LIDIN)
stroke([(cx-rw+40, lid_t+60), (cx-rw+160, lid_t+84)], taper(8), CREAM, 0, seed=14)
# body contours
stroke([(cx-rw, lid_b+10), (cx-rw, bot)], taper(14, .1, .1, .5), seed=21)
stroke([(cx+rw, lid_b+10), (cx+rw, bot)], taper(30, .1, .1, .5), seed=22)
stroke([(cx - rw*math.cos(math.pi*i/120), bot + ry*math.sin(math.pi*i/120)) for i in range(121)], lambda t: 10 + 30*math.sin(math.pi*t)**2, seed=23)
# vertical kanji on the cream body above band
jp = ImageFont.truetype(os.path.join(HERE, 'NotoSerifJP.ttf'), 60*S); jp.set_variation_by_axes([900])
bb=d.textbbox((0,0),'抹茶',font=jp); gw=(bb[2]-bb[0])/S; gh=(bb[3]-bb[1])/S
d.text(((cx-gw/2)*S-bb[0], ((lid_b+ry+band_t)/2 - gh/2 + 6)*S - bb[1]), '抹茶', font=jp, fill=INK)
# a little powder heap + chashaku spoon to the right
out = img.resize((W, H), Image.LANCZOS)
noise = Image.effect_noise((W, H), 40).filter(ImageFilter.GaussianBlur(0.6)).point(lambda v: 128 + (v - 128) * 0.14)
out = ImageChops.add(out, Image.merge('RGB', [noise] * 3), 1, -128)
out.save(os.path.join(HERE, f'tin-{bg}.png'))
print('ok')
