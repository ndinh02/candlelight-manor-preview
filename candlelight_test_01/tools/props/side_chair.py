"""High-back walnut chair: twisted posts, carved crest, oxblood leather and brass nails (sheets/13_side_chair_turnaround.jpg)."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from prop_kit import *

K = Kit('side_chair'); W = 'walnut'
hx, fy, by, seat = .205, -.205, .205, .40   # leg centres, underside of the cushion

BALL = [(.012, 0), (.021, .006), (.025, .020), (.021, .034), (.013, .040)]
NECK = [(.021, 0), (.022, .004), (.015, .010), (.022, .022), (.024, .032), (.015, .044), (.017, .050)]
for s in (-1, 1):
    # front leg: bun foot, block, twist, block, turned neck
    K.lathe(W, BALL, move(s * hx, fy, 0), 14, 'bun')
    K.box(W, (.044, .044, .062), (s * hx, fy, .070), share='block', grain='z', bevel=.004)
    K.twist(W, .150, .0205, 2.0, move(s * hx, fy, .101), share='legtwist')
    K.box(W, (.044, .044, .056), (s * hx, fy, .279), share='blockb', grain='z', bevel=.004)
    K.lathe(W, NECK, move(s * hx, fy, .306), 14, 'neck'); K.box(W, (.046, .046, .05), (s * hx, fy, .378), share='blockc', grain='z')
    # back leg: one square swept timber up to the seat
    P = curve([(s * hx, by + .062, .006), (s * hx, by + .022, .12), (s * hx, by, .26), (s * hx, by, .475)], 9)
    K.tube(W, P, [(.021, .021)] * 9, segs=4, share='backleg', side=(1, 0, 0), power=20, smooth=30)

# back frame, raked about seven degrees
B = move(0, by, .470) @ rot(x=-7)
for s in (-1, 1):
    K.lathe(W, NECK, B @ move(s * hx, 0, 0), 14, 'neck')
    K.box(W, (.044, .040, .050), (s * hx, 0, .072), B, share='blockd', grain='z', bevel=.004)
    K.twist(W, .372, .0195, 4.6, B @ move(s * hx, 0, .097), share='backtwist')
    K.box(W, (.046, .042, .085), (s * hx, 0, .511), B, share='blocke', grain='z', bevel=.004)
    K.lathe(W, [(.021, 0), (.024, .006), (.012, .014), (.017, .022), (.010, .032), (.002, .036)], B @ move(s * hx, 0, .553), 12, 'knop')
K.box(W, (.37, .028, .036), (0, 0, .070), B, bevel=.006)
K.box(W, (.37, .030, .030), (0, 0, .512), B, bevel=.006)
K.box(W, (.026, .026, .42), (-.170, 0, .29), B, share='inner'); K.box(W, (.026, .026, .42), (.170, 0, .29), B, share='inner')
F = B @ move(0, -.010, .291) @ rot(x=90)            # plane of the back pad, +Z to the sitter
K.cushion('leather', .325, .415, .020, F, crown=.022, n=(10, 12), power=9)
K.box('leather', (.325, .010, .415), (0, .012, .291), B, bevel=.003)
K.tack_rim(.325, .415, F, .006, 9, spacing=.0165, bulge=1.025)
K.tacks([B @ Vector(p) for p in ((-.156, .018, .092), (.156, .018, .092), (.156, .018, .490), (-.156, .018, .490))], .0175, normal=(B.to_3x3() @ Vector((0, 1, 0))), closed=True)

# crest: pierced board of scrolls and leaves round a shell
C = B @ move(0, -.008, .527) @ rot(x=90)
K.box(W, (.36, .022, .022), (0, 0, .531), B, bevel=.006)
for s in (-1, 1):
    m = C @ Matrix.Scale(s, 4, (1, 0, 0))
    K.scroll(W, (.180, .006), (.118, .030), 1.35, .021, .0115, m, 'crA', flip=1)
    K.scroll(W, (.030, .004), (.086, .052), 1.3, .024, .0120, m, 'crB', flip=-1)
    K.scroll(W, (.020, .060), (.058, .092), 1.2, .015, .0090, m, 'crC', flip=-1)
    K.leaf(W, .062, .036, m @ move(.100, .042, .006) @ rot(z=-38), .18, 4, .007, 'lfA')
    K.leaf(W, .058, .030, m @ move(.142, .016, .006) @ rot(z=-72), .16, 4, .006, 'lfB')
    K.leaf(W, .066, .032, m @ move(.034, .062, .004) @ rot(z=-24), .15, 4, .007, 'lfC')
K.shell(W, .050, C @ move(0, .086, .006), 9, .015, 205)
K.leaf(W, .080, .046, C @ move(0, .006, .010), .10, 4, .009)
K.box(W, (.070, .080, .012), (0, .045, 0), C, bevel=.005)

# seat: rails, stuffed cushion, nails along the lower edge
K.box(W, (.40, .024, .045), (0, fy, .378)); K.box(W, (.40, .024, .045), (0, by, .378))
for s in (-1, 1): K.box(W, (.024, .40, .045), (s * hx, 0, .378), share='rail')
K.cushion('leather', .490, .490, .074, move(0, -.008, seat - .012), crown=.030, n=(14, 14), power=7, seat=.012, taper=.04)
K.tack_rim(.490, .490, move(0, -.008, seat - .012), .010, 7, .04, .0175, bulge=1.027)

# stretchers: twisted, with a square block in the middle of the low side ones
def stretcher(a, b, turns, r=.0145, share=None):
    a, b = Vector(a), Vector(b); L = (b - a).length
    K.twist(W, L, r, turns, aim(a, b), share=share, segs=12)
i = .022
stretcher((-hx + i, fy, .279), (hx - i, fy, .279), 5.0, share='sa'); stretcher((-hx + i, by - .004, .262), (hx - i, by - .004, .262), 5.0, share='sa')
stretcher((-hx + i, by + .020, .110), (hx - i, by + .020, .110), 5.0, share='sa')
for s in (-1, 1):
    K.box(W, (.034, .060, .034), (s * hx, .008, .072), share='mid', bevel=.004)
    stretcher((s * hx, fy + i, .072), (s * hx, -.022, .072), 2.4, share='sb'); stretcher((s * hx, .038, .072), (s * hx, by + .018, .080), 2.4, share='sc')
K.finish(1024)
