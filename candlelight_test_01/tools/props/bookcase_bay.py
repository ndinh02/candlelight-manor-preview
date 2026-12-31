"""One bay of a wall-long mahogany library case: fluted half-pilasters, reeded shelf lips, dentilled crown cornice,
bolection-moulded base doors and a drawer line (sheets/images sheet05, bookcase)."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from prop_kit import *

K = Kit('bookcase_bay'); M_ = 'mahogany'
HX = .7125                      # the bay is 1.425 wide: x = -HX .. +HX
FY = -.18                       # front of the case; the back is at y = +.18
BK = .164                       # inner parts stop here, the closed back board covers .164 .. .18
PIL = -.215                     # front of the pilasters
INNER = .6785                   # inner width of the case (sides are 36 mm): half width
SHELVES = [.858, 1.362, 1.866, 2.370, 2.874]   # top faces of the shelf boards, 36 mm thick
REED, DEPTH = .09, .0035        # reeds on the shelf lips
FLUTE, FD = .0183, .006         # three flutes on each half pilaster


def yz(pts, z0=0.0):
    """(out, up) from the case front -> (y, z) with z0 at the bottom."""
    return [(FY - o, z0 + u) for o, u in pts]


def prism(mat, poly, axis, lo, hi, share=None, smooth=60):
    """Closed section `poly` run from lo to hi: axis 'x' takes (y, z) points, axis 'z' takes (x, y) points."""
    if axis == 'x':
        P = [[(lo, y, z) for y, z in poly], [(hi, y, z) for y, z in poly]]
    else:
        P = [[(x, y, lo) for x, y in poly], [(x, y, hi) for x, y in poly]]
    return K.grid(mat, P, None, share, close_u=True, caps=True, smooth=smooth)


def front(u):
    """Face of the pilasters at u from the joint between two bays: flutes are continuous across the joint."""
    return PIL + FD * (.5 - .5 * math.cos(2 * math.pi * u / FLUTE))


def half_pilaster(side, n=18):
    """The half of a fluted pilaster on one end of the bay. Its outer edge lies flush with the side at x = side * HX."""
    u0, u1 = (0, .055) if side < 0 else (-.055, 0)
    fr = []
    for k in range(n + 1):
        u = u0 + (u1 - u0) * k / n
        fr.append((side * HX + u, front(u)))
    return fr + [(side * HX + u1, FY - .003), (side * HX + u0, FY - .003)]


# -- base: plinth, cabinet, drawer line, waist -----------------------------------------------------------------------
prism(M_, yz([(-.003, 0), (.09, 0), (.09, .03), (.075, .035), (.075, .10), (-.003, .10)]), 'x', -HX, HX)
K.box(M_, (2 * HX, BK - FY, .10), (0, (BK + FY) / 2, .05))
K.box(M_, (2 * HX, BK - FY, .69), (0, (BK + FY) / 2, .10 + .345))
K.box(M_, (2 * INNER, BK - FY, .034), (0, (BK + FY) / 2, .79 + .017))          # board under the first shelf
prism(M_, yz(ogee(.09, .05), .79), 'x', -HX, HX)                                # moulded waist, out to y = -.267

# doors: a frame leaf, one fielded panel with a bolection moulding round it, a knob each
DZ = .3925                       # centre height of the doors and of their panels
for s in (-1, 1):
    xc = s * (.0035 + .689 / 2)
    K.box(M_, (.689, .023, .575), (xc, -.1885, .3925))
    P = move(xc, -.20, DZ) @ rot(x=90)
    K.panel(M_, .509, .395, P, raise_=.012, bevel=.04)
    K.rect(M_, bolection(.022, .012), .509, .395, P, out=1)
    knob = move(s * .048, -.20, .38) @ rot(x=90)
    K.lathe('brass', [(.011, -.002), (.011, .003), (.005, .007), (.009, .011), (.009, .015), (.004, .019), (0, .02)], knob, 10, 'knob')
K.keyhole(move(-.048, -.20, .47) @ rot(x=90), h=.034, share='key')

# drawer line: two drawer fronts with a bail pull each
def pull(M, span=.10):
    for s in (-1, 1):
        K.lathe('brass', [(.007, 0), (.007, .002), (.004, .004), (.002, .005)], M @ move(s * span / 2, 0, 0), 8, 'rose')
    pts = [(-span / 2 + span * i / 8, 0, .002 + .012 * math.sin(math.pi * i / 8)) for i in range(9)]
    K.tube('brass', pts, [(.0032, .0032)] * 9, M, 4, 'bail', side=(0, 1, 0))


for s in (-1, 1):
    K.box(M_, (.685, .023, .09), (s * .35, -.1885, .735), grain='x')
    pull(move(s * .35, -.20, .735) @ rot(x=90))

# -- the open upper case ------------------------------------------------------------------------------------------
for s in (-1, 1):
    K.box(M_, (.036, BK - FY, 2.57), (s * (HX - .018), (BK + FY) / 2, .79 + 2.57 / 2))   # sides
K.box(M_, (2 * INNER, BK - FY, .036), (0, (BK + FY) / 2, 3.342))                     # top board
K.box(M_, (2 * HX, .016, 2.57), (0, .172, .79 + 2.57 / 2))                             # closed back board

lip_front = []
N = int(round(2 * INNER / REED * 4))
for k in range(N + 1):
    x = -INNER + 2 * INNER * k / N
    lip_front.append((x, -.20 + DEPTH * (.5 - .5 * math.cos(2 * math.pi * x / REED))))
LIP = lip_front + [(INNER, FY + .003), (-INNER, FY + .003)]
for top in SHELVES:
    K.box(M_, (2 * INNER, BK - FY, .036), (0, (BK + FY) / 2, top - .018), share='shelf', bevel=.002)
    prism(M_, LIP, 'z', top - .036, top, share='lip', smooth=50)

# crown cornice 3.36 .. 3.54: bed, dentils under it, cove and a nose
CORN = [(-.003, 0), (.095, 0), (.095, .035), (.12, .035), (.12, .05), (.11, .058), (.11, .068), (.12, .078),
        (.12, .092), (.095, .118), (.105, .132), (.12, .146), (.12, .18), (-.003, .18)]
prism(M_, yz(CORN, 3.36), 'x', -HX, HX)
for i in range(31):
    K.box(M_, (.02, .02, .037), (-.675 + i * .045, FY - .102, 3.36 + .0185), share='dentil', bevel=0)

# half pilasters: a fluted shaft, a brass base on the plinth and a brass capital under the cornice
for s in (-1, 1):
    prism(M_, half_pilaster(s), 'z', .13, 3.30, smooth=60)
    xc = s * (HX - .027)
    K.box('brass', (.052, .04, .022), (xc, -.195, .109))
    K.box('brass', (.05, .036, .014), (xc, -.193, .126))
    K.box('brass', (.052, .04, .064), (xc, -.195, 3.328))

K.finish(2048)
