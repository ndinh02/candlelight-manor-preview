"""Servants' hall settle in oak, 1.34 wide x 0.50 deep x 1.43 high: five fielded panels in the back under an arched top rail,
shaped arms on turned posts, a box seat with three front panels, iron straps and a worn leather pad with brass nails
(reference: antiques.md section 9, the oak settle)."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from prop_kit import *

K = Kit('oak_settle'); O = 'oak'
FY, BY = -.25, .25               # front and back of the settle; the back board's front face is BF
BF = .21
LID = .41                        # top of the seat lid, under the pad; the pad is 4 cm thick, so the seat is at z = .45


def prism(mat, poly, axis, lo, hi, share=None, smooth=60):
    """Closed section run from lo to hi. axis 'x': poly holds (y, z); 'y': (x, z); 'z': (x, y)."""
    if axis == 'x':
        P = [[(lo, a, b) for a, b in poly], [(hi, a, b) for a, b in poly]]
    elif axis == 'y':
        P = [[(a, lo, b) for a, b in poly], [(a, hi, b) for a, b in poly]]
    else:
        P = [[(a, b, lo) for a, b in poly], [(a, b, hi) for a, b in poly]]
    return K.grid(mat, P, None, share, close_u=True, caps=True, smooth=smooth)


# -- back: a 40 mm board with five raised panels, and the arched top rail carved with a boss --------------------------
K.box(O, (1.32, .04, .87), (0, (BF + BY) / 2, .37 + .435))
for i in range(5):
    P = move((i - 2) * .24, BF, .84) @ rot(x=90)
    K.panel(O, .20, .64, P, raise_=.012, bevel=.04, share='bpanel')
TOP = [(-.66, 1.24), (.66, 1.24), (.66, 1.34)]
for i in range(1, 13):                                    # shallow arch: 1.34 at the ends, 1.43 at the middle
    x = .66 - 1.32 * i / 12
    TOP.append((x, 1.34 + .09 * (1 - (x / .66) ** 2)))
prism(O, TOP, 'y', BF, BY, smooth=50)
K.lathe(O, [(.05, 0), (.045, .008), (.03, .018), (.012, .026), (0, .03)], move(0, BF, 1.37) @ rot(x=90), 10, 'boss')

# -- box seat: side boards that stand on the floor, a front rail, three front panels, the lid ----------------------
for s in (-1, 1):
    K.box(O, (.035, .48, LID), (s * .6525, -.01, LID / 2))            # stile feet and sides
K.box(O, (1.34, .04, .08), (0, -.22, .04))                             # bottom front rail, face at y = -.24
K.box(O, (1.27, .04, .29), (0, -.22, .08 + .145))                      # front board of the box, face at y = -.24
for xc in (-.42, 0, .42):
    P = move(xc, FY + .01, .24) @ rot(x=90)                            # panels stand 1 cm proud: out to y = -.25
    K.panel(O, .36, .24, P, raise_=.010, bevel=.035, share='fpanel')
K.box(O, (1.27, .48, .04), (0, -.01, .37 + .02))                       # lid

# pegs: round oak pegs through the side boards at the front joints
for s in (-1, 1):
    for z in (.20, .34):
        K.lathe(O, [(.0065, -.002), (.0065, .003), (.0055, .0045), (0, .0045)], move(s * .6525, FY, z) @ rot(x=90), 6, 'peg')

# -- arms: shaped, with scrolled fronts, on turned posts at the front ---------------------------------------------
ARM = [(.23, .54), (.23, .66), (0, .67), (-.16, .66), (-.23, .63), (-.25, .58), (-.22, .56), (-.19, .59), (-.20, .62),
       (-.15, .62), (-.12, .56), (-.10, .54)]
POST = [(.026, 0), (.024, .02), (.032, .045), (.018, .07), (.022, .09), (.016, .11), (.026, .13), (.027, .15)]
for s in (-1, 1):
    prism(O, ARM, 'x', .56 if s > 0 else -.64, .64 if s > 0 else -.56, share='arm')
    K.lathe(O, POST, move(s * .60, -.20, LID - .005), 12, 'post')

# -- seat pad, straps --------------------------------------------------------------------------------------------
PAD = move(0, -.04, LID)
K.cushion('leather', 1.10, .32, .04, PAD, crown=.012, n=(8, 6), power=6)
K.tack_rim(1.10, .32, PAD, .002, 6, spacing=.07, skip_back=True)
for s in (-1, 1):
    K.box('iron', (.26, .045, .004), (s * .31, .155, LID + .002))      # strap hinges on the lid, behind the pad

K.finish(1024)
