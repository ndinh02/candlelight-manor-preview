"""Walnut longcase clock: carved arched hood with turned columns, a moulded trunk with an arched burl door, a panelled base
on bracket feet, and an arched brass dial with a bone chapter ring, reading 11:47 (sheets/14_clock_console_turnaround.jpg)."""
import os, sys, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from prop_kit import *

K = Kit('longcase_clock'); W = 'walnut'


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


def ring(mat, r0, r1, c, a, b, n, d0, d1, N=72):
    """Flat annulus centred on c in the plane spanned by a, b, from distance d0 to d1 along n."""
    c, a, b, n = Vector(c), Vector(a), Vector(b), Vector(n)
    def pt(r, t, d): return c + a * (r * math.cos(t)) + b * (r * math.sin(t)) + n * d
    ts = [2 * math.pi * j / N for j in range(N)]
    V = [pt(r1, t, d0) for t in ts] + [pt(r1, t, d1) for t in ts] + [pt(r0, t, d0) for t in ts] + [pt(r0, t, d1) for t in ts]
    O0, O1, I0, I1 = 0, N, 2 * N, 3 * N; F = []
    for j in range(N):
        k = (j + 1) % N
        F += [(O0 + j, O0 + k, O1 + k, O1 + j), (I0 + j, I1 + j, I1 + k, I0 + k), (O1 + j, O1 + k, I1 + k, I1 + j), (O0 + j, I0 + j, I0 + k, O0 + k)]
    U = [[((V[q] - c).dot(a), (V[q] - c).dot(b)) for q in f] for f in F]
    return K.add(mat, V, F, U, None, None, 10)


def arch(hw, z0, zc, n=14):
    """Rectangle of half width hw from z0, topped by a half circle centred at zc (counter-clockwise)."""
    return [(-hw, z0), (hw, z0)] + [(hw * math.cos(math.pi * i / n), zc + hw * math.sin(math.pi * i / n)) for i in range(n + 1)]


def face(P, d0, d1, mat=W, y0=0.0):
    """Polygon of (x, z), pushed towards the front."""
    return prism(mat, P, (0, -y0, 0), (1, 0, 0), (0, 0, 1), (0, -1, 0), d0, d1)


def flipped(sec, h): return [(o, h - u) for o, u in sec][::-1]      # a moulding that is wide at the bottom


FRONT = lambda y: move(0, -y, 0) @ rot(x=90)                        # x across, y up, z towards the viewer
BACK = .12                                                          # flat against the wall

# -- plinth on bracket feet: boards cut to a shaped bottom edge ------------------------------------------------------
def bracket(hw, foot, h=.105, rise=.058):
    """Board half as wide as hw, standing on two feet `foot` wide, scalloped between them."""
    P = [(-hw, h), (-hw, 0), (-hw + foot * .72, 0)]
    L = -hw + foot
    P += [(L - .006, .022), (L + .010, .036), (L + .034, .040), (L + .046, rise)]
    P += [(-x, z) for x, z in P[2:][::-1]] + [(hw, 0), (hw, h)]
    return P
face(bracket(.262, .085), .130, .152)
for sx in (-1, 1):
    prism(W, bracket(.134, .06), (0, -.018, 0), (0, 1, 0), (0, 0, 1), (sx, 0, 0), .240, .262)
K.rect(W, flipped(ogee(.018, .022), .022), .488, .268, move(0, -.012, .098))

# -- base: a panelled body with a burl field ------------------------------------------------------------------------
K.box(W, (.49, .27, .42), (0, -.013, .085), base=True, bevel=.005)
K.mould(W, bolection(.024, .013), [(-.185, .17), (.185, .17), (.185, .44), (-.185, .44)], 1, True, FRONT(.147))
K.panel('burl', .372, .272, FRONT(.147) @ move(0, .305, 0), .009, .022)
K.rect(W, flipped(ogee(.034, .044), .044), .42, .235, move(0, 0, .503))

# -- trunk: reeded corner columns and an arched burl door -----------------------------------------------------------
K.box(W, (.42, .235, 1.02), (0, .0025, .50), base=True, bevel=.004)
DOOR = arch(.118, .62, 1.27, 20)
K.mould(W, bolection(.024, .015), DOOR, 1, True, FRONT(.115))
face(DOOR, .113, .123, 'burl')
INNER = arch(.092, .65, 1.27, 20)
K.mould(W, torus(.006, .006), INNER, 1, True, FRONT(.123))
K.keyhole(move(.104, -.123, .96) @ rot(x=90))
for sx in (-1, 1):
    reeds = lambda a, r, z: r * (1 - .13 * abs(math.cos(a * 4))) if .03 < z < .77 else r
    K.lathe(W, [(.017, 0), (.017, .02), (.013, .026), (.0135, .031), (.0135, .40), (.0135, .769), (.013, .774), (.017, .78), (.017, .80)], move(sx * .196, -.108, .60), 24, 'reed', reeds)
    for z in (.60, 1.392): K.lathe('brass', [(.0182, 0), (.0182, .008)], move(sx * .196, -.108, z), 16, 'reedcap')
K.rect(W, ogee(.046, .070), .42, .235, move(0, 0, 1.475))           # throat: spreads out to carry the hood
K.box(W, (.522, .305, .024), (0, -.0325, 1.543), base=True, bevel=.006)

# -- hood: arched body, arched door frame, and a cornice that runs over both ----------------------------------------
Z0, ZC, HW, SH, RO = 1.565, 1.90, .218, .085, .197                 # floor, arch centre, half width, shoulder above ZC, arch radius
N = 40
def out(t):
    c, q = math.cos(t), math.sin(t)
    r = max(RO, min(HW / max(1e-6, abs(c)), SH / max(1e-6, q)))
    return (r * c, ZC + r * q)
A = [math.pi * i / N for i in range(N + 1)]
a0 = math.atan2(SH, HW)
A = sorted(set(A + [a0, math.pi - a0]))
OUTER = [(-HW, Z0), (HW, Z0)] + [out(t) for t in A]
IN = [(-.138, Z0 + .045), (.138, Z0 + .045)] + [(.138 * math.cos(t), ZC + .138 * math.sin(t)) for t in A]
face(OUTER, -BACK, .078)
n = len(OUTER); V, F = [], []
for P, d in ((OUTER, .078), (OUTER, .112), (IN, .112), (IN, .078)): V += [(x, -d, z) for x, z in P]
for r in range(3):
    for i in range(n):
        j = (i + 1) % n; F.append((r * n + i, r * n + j, r * n + n + j, r * n + n + i))
K.add(W, V, F, [[(V[q][0], V[q][2] + V[q][1]) for q in f] for f in F], smooth=30)
K.mould('gilt', bolection(.009, .006), IN, 1, True, FRONT(.112))
k0, k1 = next(i for i, t in enumerate(A) if abs(t - a0) < 1e-6), next(i for i, t in enumerate(A) if abs(t - math.pi + a0) < 1e-6)
TOP = [(-.250, ZC + SH)] + [out(t) for t in A[k0 + 1:k1]][::-1] + [(.250, ZC + SH)]
TOP = [p for i, p in enumerate(TOP) if i in (0, len(TOP) - 1) or abs(p[0]) < HW - .004]
CORN = [(0, -.232), (0, .010), (.007, .012), (.010, .020), (.018, .024), (.026, .036), (.028, .042), (.038, .042), (.038, -.232)]
K.mould(W, CORN, TOP, -1, False, FRONT(.112))

# arched brass dial set back in the frame: silvered chapter ring with Roman hours, small moon disc in the arch
DZ = 1.765; Y1 = .083
face([(-.15, Z0 + .03), (.15, Z0 + .03)] + [(.15 * math.cos(t), ZC + .15 * math.sin(t)) for t in A], .078, Y1, 'brass')
ring('bone', .072, .112, (0, 0, DZ), (1, 0, 0), (0, 0, 1), (0, -1, 0), Y1, Y1 + .003, 64)
ring('gilt', .112, .117, (0, 0, DZ), (1, 0, 0), (0, 0, 1), (0, -1, 0), Y1, Y1 + .0045, 64)
ring('gilt', .067, .072, (0, 0, DZ), (1, 0, 0), (0, 0, 1), (0, -1, 0), Y1, Y1 + .0045, 64)
K.lathe('bone', [(.040, 0), (.040, .003), (.030, .004), (.001, .005)], FRONT(Y1) @ move(0, 1.957, 0), 32)
K.lathe('gilt', [(.046, 0), (.046, .005), (.041, .005), (.040, .002)], FRONT(Y1) @ move(0, 1.957, 0), 32)
HOURS = ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI']
for k, word in enumerate(HOURS):
    w = {'I': .0056, 'V': .0100, 'X': .0106}; x = -sum(w[c] for c in word) / 2
    base = FRONT(Y1 + .0032) @ move(0, DZ, 0) @ rot(z=-30 * k) @ move(0, .092, 0)
    for c in word:
        mid = x + w[c] / 2; x += w[c]
        for dx, turn in {'I': [(0, 0)], 'V': [(-.0021, 11), (.0021, -11)], 'X': [(0, 20), (0, -20)]}[c]:
            K.box('dark', (.0024, .023, .0010), (0, 0, 0), base @ move(mid + dx, 0, 0) @ rot(z=turn), bevel=0)
MPL = FRONT(Y1)
for s in (-1, 1):
    m = MPL @ Matrix.Scale(s, 4, (1, 0, 0))
    K.scroll('gilt', (.128, 1.90), (.100, 1.872), 1.3, .013, .006, m, 'gsA', flip=-1)
    K.scroll('gilt', (.130, 1.628), (.098, 1.650), 1.3, .013, .006, m, 'gsB', flip=1)
    K.leaf('gilt', .05, .022, m @ move(.062, 1.915, 0) @ rot(z=-28), .1, 3, .004, 'gl')

# hands at 11:47, clear of the numerals
def hand(deg, L, w):
    m = FRONT(Y1 + .008) @ move(0, DZ, 0) @ rot(z=-deg)
    K.tube('dark', [(0, -.016, 0), (0, 0, 0), (0, L * .55, 0), (0, L * .72, 0), (0, L, 0)], [(w * .5, .0012), (w * .55, .0012), (w * .35, .0012), (w, .0012), (.0008, .0008)], m, 6)
hand((11 + 47 / 60) * 30, .064, .0065)
hand(47 * 6, .102, .0045)
K.lathe('gilt', [(.007, 0), (.006, .012), (.001, .013)], FRONT(Y1) @ move(0, DZ, 0), 12)

# -- carved crest riding on the arch, and two urn finials on the shoulders ------------------------------------------
CM = FRONT(.128) @ move(0, ZC + RO + .022, 0)
K.shell(W, .078, CM, 9, .020, 190)
for s in (-1, 1):
    m = CM @ Matrix.Scale(s, 4, (1, 0, 0))
    K.scroll(W, (.030, .004), (.098, .010), 1.35, .021, .013, m, 'crA', flip=-1)
    K.leaf(W, .085, .040, m @ move(.050, .000, .002) @ rot(z=-62), .22, 4, .010, 'crL')
    K.leaf(W, .070, .036, m @ move(.112, -.030, 0) @ rot(z=-104), .16, 4, .009, 'crM')
K.leaf(W, .055, .036, CM @ move(0, .012, .004) @ rot(z=180), .12, 3, .010, 'crD')
URN = [(.022, 0), (.022, .010), (.012, .016), (.009, .026), (.018, .036), (.026, .052), (.027, .064), (.018, .078), (.009, .084), (.012, .092), (.009, .102), (.004, .114), (.001, .124)]
for s in (-1, 1): K.lathe(W, URN, move(s * .226, -.112, ZC + SH + .036), 18, 'finial')

# -- turned columns at the front corners, with brass caps -----------------------------------------------------------
H = ZC + SH - Z0
COL = [(.018, 0), (.018, .014), (.013, .020), (.016, .030), (.011, .040), (.0135, .060), (.0165, .12), (.0150, .20), (.0115, H - .06), (.0145, H - .046), (.0110, H - .034), (.018, H - .016), (.018, H)]
for s in (-1, 1):
    K.lathe(W, COL, move(s * .226, -.134, Z0), 18, 'col')
    K.lathe('brass', [(.0190, 0), (.0195, .004), (.0190, .009)], move(s * .226, -.134, Z0 + .003), 18, 'capB')
    K.lathe('brass', [(.0190, 0), (.0195, .004), (.0190, .009)], move(s * .226, -.134, Z0 + H - .013), 18, 'capB')

K.finish(1024)
