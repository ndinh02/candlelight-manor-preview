"""Walnut-carved console table with a moulded, serpentine-fronted marble top (sheets/14_clock_console_turnaround.jpg)."""
import os, sys, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from prop_kit import *

K = Kit('console_table'); W = 'walnut'
ZS, TOP = .788, .820                      # slab underside and top: 32 mm, top exactly at 0.820
HX, HY = .630, .220                       # core half width; the back edge is flat for the wall
SLAB = TOP - ZS
XS = [-HX + 2 * HX * i / 28 for i in range(29)]
FRONT = lambda x: -.176 - .024 * (1 - (x / HX) ** 2)     # serpentine front: centre -0.200, ends -0.176


def prism(mat, P, o, a, b, n, d0, d1, share=None, smooth=5):
    """Polygon P (u, v) in the plane o + a*u + b*v, pushed along n from distance d0 to d1."""
    o, a, b, n = Vector(o), Vector(a), Vector(b), Vector(n); m = len(P)
    V = [o + a * u + b * v + n * d0 for u, v in P] + [o + a * u + b * v + n * d1 for u, v in P]
    s = [0.0]
    for i in range(m): s.append(s[-1] + math.dist(P[i], P[(i + 1) % m]))
    F = [tuple(range(m))[::-1], tuple(range(m, 2 * m))]
    U = [[P[m - 1 - k] for k in range(m)], list(P)]
    for i in range(m):
        j = (i + 1) % m
        F.append((i, j, m + j, m + i)); U.append([(s[i], d0), (s[i + 1], d0), (s[i + 1], d1), (s[i], d1)])
    return K.add(mat, V, F, U, None, share, smooth)


CX, CY = .570, .143                       # middle of each leg at the top


def cabriole(sx, sy):
    """One S-curved leg: a full knee under the slab, a thin ankle, a scrolled foot; acanthus down the knee."""
    Z = [.010, .030, .075, .18, .34, .50, .62, .71, ZS]
    B = [.026, .018, -.004, -.020, -.010, .014, .027, .018, 0]     # outward bow, metres
    R = [.024, .027, .0195, .0185, .0240, .0345, .0430, .0450, .0430]
    pts = [(sx * (CX + .707 * b), sy * (CY + .707 * b * (.8 if sy < 0 else .55)), z) for z, b in zip(Z, B)]
    path = curve(pts, 34); zs = [float(p[2]) for p in path]; r = np.interp(zs, Z, R)
    K.tube(W, path, [(q, q) for q in r], None, segs=16, share=f'leg{sy}', side=(1, 0, 0), power=2.7, smooth=60)
    out = Vector((sx, sy, 0)).normalized(); down = Vector((0, 0, -1)); x = down.cross(out)
    def on(z, d):
        p = Vector((sx * CX, sy * CY, z)) + out * d
        return Matrix(((x.x, down.x, out.x, p.x), (x.y, down.y, out.y, p.y), (x.z, down.z, out.z, p.z), (0, 0, 0, 1)))
    if sy < 0:
        K.leaf(W, .24, .074, on(.735, .058), -.12, 5, .012, 'knee')
        K.shell(W, .030, on(.742, .058) @ rot(z=180), 7, .014, 210, 'kneeshell')
        K.leaf(W, .075, .036, on(.095, .012) , .30, 3, .008, 'toe')
    K.lathe(W, [(.027, 0), (.029, .006), (.024, .013)], move(sx * (CX + .018), sy * (CY + .013), 0), 14, 'foot')


# -- marble top: a moulded slab, flat at z = 0.820 --------------------------------------------------------------
core = [(-HX, HY)] + [(x, FRONT(x)) for x in XS] + [(HX, HY)]
prism('marble', core, (0, 0, 0), (1, 0, 0), (0, 1, 0), (0, 0, 1), ZS, TOP, smooth=5)
K.mould('marble', ogee(.02, SLAB), [(-HX, HY, ZS)] + [(x, FRONT(x), ZS) for x in XS] + [(HX, HY, ZS)], 1, False, None, 'slabedge')

# -- carved apron: a deep shaped front with a beaded lower edge, plainer sides and back ------------------------------
def low(x):
    """Bottom edge of the front: drops to a tongue in the middle, rises, and drops again to meet the knees."""
    a = abs(x) / .53
    return .692 - .052 * math.exp(-(a / .30) ** 2) - .034 * a ** 5 + .012 * math.sin(a * math.pi) ** 2
XA = [-.53 + 1.06 * i / 60 for i in range(61)]
prism(W, [(-.53, .79), (.53, .79)] + [(x, low(x)) for x in reversed(XA)], (0, 0, 0), (1, 0, 0), (0, 0, 1), (0, -1, 0), .140, .166, smooth=5)
FR = move(0, -.166, 0) @ rot(x=90)
K.tube(W, [(x, low(x) + .006, 0) for x in XA], [(.0065, .0065)] * 61, FR, 8, side=(0, 0, 1))
K.tube(W, [(x, .776, 0) for x in XA[::6]], [(.005, .005)] * 11, FR, 6, side=(0, 0, 1))
side = lambda y: .700 - .030 * (abs(y) / .11) ** 4
YA = [-.11 + .22 * i / 20 for i in range(21)]
for sx in (-1, 1):
    prism(W, [(-.11, .79), (.11, .79)] + [(y, side(y)) for y in reversed(YA)], (0, 0, 0), (0, 1, 0), (0, 0, 1), (sx, 0, 0), .568, .592, smooth=5)
prism(W, [(-.53, .79), (.53, .79), (.53, .70), (-.53, .70)], (0, 0, 0), (1, 0, 0), (0, 0, 1), (0, 1, 0), .150, .170, smooth=5)

# cartouche: a shell over a boss, C-scrolls and acanthus running out along the rail
CM = FR @ move(0, .712, .002)
K.shell(W, .062, CM @ move(0, .002, .004), 9, .022, 200)
K.lathe('burl', [(.030, 0), (.029, .010), (.020, .017), (.001, .020)], CM @ move(0, -.018, .004), 24)
K.lathe(W, [(.040, 0), (.040, .008), (.034, .013), (.029, .008)], CM @ move(0, -.018, .002), 24)
K.leaf(W, .062, .044, CM @ move(0, -.042, .004) @ rot(z=180), .16, 4, .010, 'lfC')
for s in (-1, 1):
    m = CM @ Matrix.Scale(s, 4, (1, 0, 0))
    K.scroll(W, (.040, -.030), (.112, .020), 1.35, .030, .015, m, 'cA', flip=-1)
    K.scroll(W, (.330, .040), (.215, .012), 1.30, .024, .012, m, 'cB', flip=1)
    K.leaf(W, .115, .052, m @ move(.118, .012, .002) @ rot(z=-84), .14, 5, .012, 'lfA')
    K.leaf(W, .110, .044, m @ move(.225, .026, .000) @ rot(z=-92), .10, 5, .010, 'lfB')
    K.leaf(W, .090, .036, m @ move(.330, .030, .000) @ rot(z=-96), .08, 4, .008, 'lfD')

for sx in (-1, 1):
    for sy in (-1, 1):
        cabriole(sx, sy)

K.finish(1024)
