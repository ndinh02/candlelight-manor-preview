"""Carved door surround for one side of a wall: moulded architrave, plinth blocks, frieze with scrollwork, dentil cornice.
Opening 1.20 x 2.50 from z = 0; the wall is the plane y = 0 and the casing stands out towards -Y (sheets/12_palazzo_door_turnaround.jpg)."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from prop_kit import *

K = Kit('door_casing', 5); W = 'walnut'; w, h, b = 1.20, 2.50, .135
F = rot(x=90)
arch = [(-.004, -.01), (-.004, .020), (.010, .024), (.016, .018), (.060, .020), (.066, .028), (.082, .030), (.090, .040), (.104, .048), (.118, .046), (.124, .040), (b, .040), (b, -.01)]
K.mould(W, arch, [(w / 2, .235), (w / 2, h), (-w / 2, h), (-w / 2, .235)], 1, M=F)
for s in (-1, 1):
    x = s * (w / 2 + b / 2)
    K.box(W, (b + .018, .066, .22), (x, -.029, .11), share='plinth', bevel=.005, grain='z'); K.box(W, (b + .010, .058, .024), (x, -.026, .229), share='plcap', bevel=.007)
z0, wide = h + b - .004, w + 2 * b
K.box(W, (wide, .040, .135), (0, -.014, z0 + .0665), bevel=.002)
K.box(W, (wide + .012, .054, .016), (0, -.021, z0 + .004), bevel=.005)
for s in (-1, 1):                                        # corbels with a hanging leaf
    x = s * (wide / 2 - .055)
    P = [(-.052, .125), (-.075, .11), (-.072, .075), (-.050, .045), (-.046, .012), (-.036, 0)]
    K.grid(W, [[(x + u, y, z0 + z) for u, (y, z) in ((k, (py, pz)) for k in (-.045, -.025, 0, .025, .045))] for py, pz in P], share='corb', smooth=60)
    for e in (-1, 1): K.box(W, (.008, .058, .125), (x + e * .046, -.027, z0 + .066), share='cheek', bevel=.002)
    K.leaf(W, .110, .070, move(x, -.066, z0 + .118) @ rot(x=90) @ rot(z=180), .10, 5, .009, 'cleaf')
C = F @ move(0, z0 + .068, .034)
K.shell(W, .044, C @ move(0, -.018, 0), 9, .014, 210)
for s in (-1, 1):
    m = C @ Matrix.Scale(s, 4, (1, 0, 0))
    for i, x in enumerate((.050, .200, .350)):
        f = 1 if i % 2 else -1
        K.scroll(W, (x, f * .030), (x + .105, -f * .004), 1.35, .026, .0095, m, 'vine' + str(f), flip=f)
        K.leaf(W, .085, .036, m @ move(x + .02, -f * .004, 0) @ rot(z=-90 - f * 28), .04, 4, .007, 'vl')
        K.leaf(W, .050, .024, m @ move(x + .088, f * .022, 0) @ rot(z=-90 + f * 48), .05, 3, .006, 'vm')
z1 = z0 + .132
def ring(sec, z, d, grow=0):
    a = wide / 2 + grow
    K.mould(W, sec, [(-a, .004), (-a, -d), (a, -d), (a, .004)], 1, M=move(0, 0, z))
ring(ogee(.022, .022), z1 - .004, .034)
K.box(W, (wide + .03, .058, .034), (0, -.025, z1 + .032), bevel=.001)
n = 38
for i in range(n): K.box(W, (.022, .020, .026), (-(wide + .02) / 2 + .012 + (wide - .004) * i / (n - 1), -.062, z1 + .034), share='dentil', bevel=.0015)
ring(ogee(.075, .060), z1 + .046, .054, .012)
K.box(W, (wide + .03, .058, .056), (0, -.025, z1 + .076), bevel=.001)
K.box(W, (wide + .176, .137, .012), (0, -.0645, z1 + .110), bevel=.004)
K.finish(1024)
