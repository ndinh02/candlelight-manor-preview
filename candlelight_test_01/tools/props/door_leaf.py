"""Panelled walnut door leaf, the same on both faces (sheets/12_palazzo_door_turnaround.jpg).
door_leaf: 1.10 x 2.40 with two columns of panels. hall_leaf (-- --hall): one tall leaf, 0.89 x 3.20, of the hall's double doors.
The hinge edge is at x = -w/2. Lock plates, rings, knocker and bolts stay the game's own: they sit on the plain lock stile."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from prop_kit import *

HALL = '--hall' in ARGV
K = Kit('hall_leaf' if HALL else 'door_leaf', 11); W = 'walnut'
w, h, t = (.89, 3.20, .070) if HALL else (1.10, 2.40, .044)
stile, mid = (.150, 0) if HALL else (.150, .105)
rows = [(.27, .92), (1.16, 2.16), (2.32, 3.04)] if HALL else [(.27, .93), (1.30, 2.25)]
cols = [0] if HALL else [-1, 1]
cw = (w - 2 * stile - mid) / len(cols)

for s in (-1, 1): K.box(W, (stile, t, h), (s * (w - stile) / 2, 0, h / 2), bevel=.004, share='stile')
edges = [0] + [z for r in rows for z in r] + [h]
for a, b in zip(edges[::2], edges[1::2]): K.box(W, (w - 2 * stile + .004, t - .001, b - a), (0, 0, (a + b) / 2), bevel=.002, grain='x')
for a, b in rows:
    if mid: K.box(W, (mid, t - .002, b - a + .004), (0, 0, (a + b) / 2), bevel=.002)
    for c in cols: K.box(W, (cw + .004, .014, b - a + .004), (c * (cw + mid) / 2, 0, (a + b) / 2), bevel=0)

for side in (0, 180):
    F = rot(z=side) @ rot(x=90)
    for i, (a, b) in enumerate(rows):
        for c in cols:
            M = F @ move(c * (cw + mid) / 2, (a + b) / 2, .005)
            K.rect(W, bolection(.046, t / 2 + .015), cw - .068, b - a - .068, M, f'bol{i}')
            K.panel('burl', cw - .066, b - a - .066, M, .013, .055, f'field{i}')
            if i == 1:                                   # carved shell and leaves at the head of the tall panels
                C = M @ move(0, (b - a) / 2 - .155, .012)
                K.shell(W, .040, C, 9, .012, 220, 'shell')
                for s in (-1, 1):
                    m = C @ Matrix.Scale(s, 4, (1, 0, 0))
                    K.scroll(W, (.006, -.012), (.070, -.004), 1.3, .015, .0075, m, 'sc', flip=1)
                    K.leaf(W, .060, .026, m @ move(.026, .006, 0) @ rot(z=-62), .06, 4, .006, 'lf')
                K.leaf(W, .085, .036, C @ rot(z=180), .05, 5, .007, 'drop')
    # a worn kicking board with a moulded top
    K.box('brass' if HALL else W, (w - .06, .006, .17), (0, 0, 0), F @ move(0, .115, t / 2) @ rot(x=-90), bevel=.002, share='kick')
for z in ((.30, 1.30, 2.30, 2.95) if HALL else (.28, 1.20, 2.12)):
    K.lathe('brass', [(.003, 0), (.008, .006), (.0095, .012), (.0095, .118), (.008, .124), (.003, .130)], move(-w / 2 + .004, -t / 2 - .004, z), 10, 'hinge')
    K.box('brass', (.040, .003, .10), (-w / 2 + .026, -t / 2 - .0005, z + .065), share='flap', bevel=.0008)
K.finish(1024 if HALL else 2048)
