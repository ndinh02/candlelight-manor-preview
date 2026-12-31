"""Round mahogany tea table: burl top in a raised pie-crust rim, shaped and carved apron, four slender S-curved legs with
carved knees and scroll feet, and a shaped shelf (sheets/sheet04). Sizes and details: swarm3/reports/antiques.md section 7."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from prop_kit import *

K = Kit('tea_table'); M_ = 'mahogany'
TOP, UNDER = .667, .645                       # flat top, underside of the top board
R = .262                                      # leg centres, from the middle of the table
ANG = [math.radians(a) for a in (45, 135, 225, 315)]


def pie(a, r, z):
    """Scalloped crust on the rim only (14 scallops, about 12 mm deep at the lip)."""
    return r * (1 + .012 * math.cos(14 * a) * min(1, max(0, (r - .28) / .02)))


def apron_bottom(a):
    """Shaped bottom edge: low between the legs, high over each leg."""
    return .598 + .020 * (1 - math.cos(4 * a)) / 2


def shelf_edge(a, r, z):
    """Shelf lobes reach out at each leg."""
    return r * (1 + .03 * math.cos(4 * (a - math.pi / 4)) * min(1, r / .26) ** 4)


def fr(o, z, y):
    """Frame at origin o: local Z along z, local Y along y (made square to z), local X = Y x Z."""
    z = Vector(z).normalized(); y = Vector(y); y = (y - z * y.dot(z)).normalized(); x = y.cross(z)
    return Matrix(((x.x, y.x, z.x, o[0]), (x.y, y.y, z.y, o[1]), (x.z, y.z, z.z, o[2]), (0, 0, 0, 1)))


# -- top: a disc with its rim standing 6 mm proud of the flat top, 18 mm wide, burl veneer
prof = [(.002, UNDER), (.300, UNDER), (.306, .652), (.306, .662), (.300, .670), (.294, .673), (.290, .670), (.290, TOP), (.002, TOP)]
K.lathe('burl', prof, None, 112, 'toptable', shape=pie, smooth=30)

# -- apron: a ring 18 mm thick, from z .598 to the underside of the top, its bottom edge shaped
SEG = 96
A = [2 * math.pi * j / SEG for j in range(SEG)]
rows = [(.290, .647, False), (.290, None, True), (.272, None, True), (.272, .647, False)]
P = [[(r * math.cos(a), r * math.sin(a), apron_bottom(a) if bot else z) for a in A] for r, z, bot in rows]
P.append(P[0])
K.grid(M_, P, None, 'apron', close_u=True, caps=False, smooth=40)
# carved drops at the middle of each side, hanging from the apron
for a in (0, math.pi / 2, math.pi, 1.5 * math.pi):
    u = Vector((math.cos(a), math.sin(a), 0))
    K.shell(M_, .024, fr(tuple(u * .291 + Vector((0, 0, .600))), tuple(u), (0, 0, -1)), ribs=5, thick=.008, spread=160, share='shell')

for th in ANG:
    ur = Vector((math.cos(th), math.sin(th), 0)); tg = Vector((-math.sin(th), math.cos(th), 0))
    # S-curved leg: bulges out at the knee, pinches above and below, splays at the foot
    CP = [(0, .636), (.004, .540), (.004, .450), (0, .380), (.010, .300), (0, .220), (-.006, .140), (0, .060), (.012, .014)]
    path = curve([ur * (R + o) + Vector((0, 0, z)) for o, z in CP], 18)
    rad = lambda z: float(np.interp(z, [0, .014, .14, .30, .45, .636], [.0125, .0125, .0105, .0165, .0120, .0150]))
    K.tube(M_, path, [(rad(p[2]), rad(p[2])) for p in path], None, 8, 'leg', side=(tg.x, tg.y, tg.z))
    # scroll foot lying flat on the floor, rolling outwards
    foot = ur * (R + .012)
    K.scroll(M_, (0, 0), (.03, 0), 1.2, .018, .009, fr((foot.x, foot.y, .009), (0, 0, 1), tuple(ur)), share='foot', segs=6, n=14)
    # carved acanthus leaf down the knee
    kn = ur * (R + .0265) + Vector((0, 0, .300))
    K.leaf(M_, .050, .022, fr(tuple(kn), tuple(ur), (0, 0, -1)), .30, 4, .006, share='knee')

# -- shaped shelf joined to the legs at z .195..207
K.lathe(M_, [(.002, .195), (.260, .195), (.260, .207), (.002, .207)], None, 96, 'shelf', shape=shelf_edge, smooth=30)

K.finish(1024)
