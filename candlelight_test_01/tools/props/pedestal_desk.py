"""Victorian twin-pedestal writing desk: mahogany pedestals with four drawers each, a moulded top with a crossbanded border
and an inset green leather field, panelled sides and back, and an empty middle drawer space for the game (sheets/sheet03).
Sizes and details: swarm3/reports/antiques.md section 4."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from prop_kit import *

K = Kit('pedestal_desk'); M_ = 'mahogany'


def fr(o, z, y):
    """Frame at origin o: local Z along z, local Y along y (made square to z), local X = Y x Z."""
    z = Vector(z).normalized(); y = Vector(y); y = (y - z * y.dot(z)).normalized(); x = y.cross(z)
    return Matrix(((x.x, y.x, z.x, o[0]), (x.y, y.y, z.y, o[1]), (x.z, y.z, z.z, o[2]), (0, 0, 0, 1)))


# -- top: 1.88 x 0.94, flat at z .786. Crossbanded border round a leather field 1.60 x 0.70 that sits 1 mm lower.
for s in (-1, 1):
    K.box('walnut', (.10, .86, .040), (s * .85, 0, .766), share='tfs')          # side bands, z .746..786
for s in (-1, 1):
    K.box('walnut', (1.60, .08, .040), (0, s * .39, .766), share='tff')         # front and back bands
K.box('green', (1.60, .70, .039), (0, 0, .7655))                                # leather field, top z .785
for x in (-.79, .79):
    K.box('gilt', (.003, .686, .0010), (x, 0, .7855), bevel=.0003)             # thin gilt line round the field
for y in (-.343, .343):
    K.box('gilt', (1.58, .003, .0010), (0, y, .7855), bevel=.0003)
K.rect(M_, ogee(.04, .04), 1.80, .86, move(0, 0, .746), share='topmould')     # moulded edge, overhangs 40 mm

# frieze under the top, from z .715 up (the middle drawer space stops at .715)
K.box(M_, (1.80, .84, .031), (0, 0, .7305))
for a, b in ((-.90, -.42), (.42, .90)):   # half-round bead under the frieze, only over the pedestals
    K.mould(M_, torus(.008, .008), [(a, 0), (b, 0)], 1, False, fr((0, -.42, .715), (0, -1, 0), (0, 0, 1)), share=None)

for s in (-1, 1):
    xc = s * .66
    # stepped plinth: a base, then an ogee cap, then the carcass
    K.box(M_, (.44, .84, .05), (xc, 0, 0), base=True, share='plb')
    K.rect(M_, ogee(.02, .02), .42, .82, move(xc, 0, .05), share='plc')
    K.box(M_, (.48, .86, .647), (xc, 0, .07), base=True, share='body')          # z .07..717, front at y -.43
    # chamfered pilasters at the four front corners
    for k in (-.215, .215):
        K.box(M_, (.05, .05, .645), (xc + k, -.415, .07), base=True, bevel=.008, share='pil')
    # four drawers, cock-beaded, ring pulls and keyholes
    for z0, z1 in ((.591, .709), (.451, .579), (.311, .439), (.171, .299)):
        zc, h = (z0 + z1) / 2, z1 - z0
        K.box(M_, (.36, .016, h), (xc, -.434, zc), bevel=.002)
        K.rect(M_, torus(.005, .005), .36, h, fr((xc, -.442, zc), (0, -1, 0), (0, 0, 1)))
        K.ring_pull(fr((xc, -.442, zc - .012), (0, -1, 0), (0, 0, 1)), .020, 'pull')
        K.keyhole(fr((xc, -.442, zc + .034), (0, -1, 0), (0, 0, 1)), .034, 'key')
    # fielded panels: outer side, inner side (facing the knee hole), back
    K.panel(M_, .62, .56, fr((xc + s * .238, 0, .39), (s, 0, 0), (0, 0, 1)), .012, .04, share='outpan')
    K.panel(M_, .62, .56, fr((xc - s * .238, 0, .39), (-s, 0, 0), (0, 0, 1)), .012, .04, share='inpan')
    K.panel(M_, .36, .56, fr((xc, .428, .39), (0, 1, 0), (0, 0, 1)), .012, .04, share='bkpan')

# knee hole: open from the floor to z .585; closed at the back by a panelled modesty board at y +.36
K.box(M_, (.844, .02, .713), (0, .36, 0), base=True)
for x in (-.21, .21):
    K.panel(M_, .34, .56, fr((x, .352, .36), (0, -1, 0), (0, 0, 1)), .012, .04, share='mpan')
    K.panel(M_, .34, .56, fr((x, .368, .36), (0, 1, 0), (0, 0, 1)), .012, .04, share='mpan2')   # back of the board
# stop rail for the game drawer, behind y +.05 (the space from the front to y +.05 stays empty)
K.box(M_, (.86, .03, .13), (0, .065, .65))

K.finish(2048)
