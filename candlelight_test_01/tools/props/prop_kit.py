"""Building kit for the manor's antique furniture: joinery shapes, aged surfaces, one baked atlas per prop, GLB out.

    from prop_kit import *
    K = Kit('side_chair')
    K.box('mahogany', (w, d, h), (x, y, z))            # grain follows the longest side
    K.finish(size=1024)                                # unwrap, bake, export, four-view picture

Metres. Z is up, the front of a prop looks along -Y, its feet stand on z = 0, the origin is the middle of the footprint.
Repeated parts take share='name': they use the first one's piece of the atlas, so ten equal posts cost one.
Run: Blender -b --python-exit-code 1 --python tools/props/<prop>.py -- --out <folder> [--shape | --draft]
--shape: only a picture of the form, seconds. --draft: half-size bake. Bakes wait for each other, one at a time.
--reuse: export again with the maps already in <folder> (the shapes and their order must be unchanged).
Afterwards: node tools/wire_glb_ao.mjs <file>.glb, then copy it to assets/models/props/.
"""
import bpy, bmesh, fcntl, math, os, random, sys, tempfile
import numpy as np
from mathutils import Matrix, Vector, noise

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, '..', '..', 'sheets', 'pbr_sources', 'antique')
ARGV = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
DRAFT = '--draft' in ARGV
SHAPE = '--shape' in ARGV
REUSE = '--reuse' in ARGV
OUT = ARGV[ARGV.index('--out') + 1] if '--out' in ARGV else '/tmp/props'

# img: tileable picture, m: metres one repeat covers, tint: multiplies it, rough: (polished, dull),
# wax: colour in the hollows, rub: colour of worn edges, pores: relief of the grain in metres
WOOD = dict(wax=(.012, .007, .004), metal=0, edge=1.0, pores=.00035, dust=.5)
SURFACES = {
    'mahogany': dict(WOOD, img='mahogany_old', m=.55, tint=(.95, .80, .70), rough=(.20, .50), rub=(.38, .15, .06)),
    'walnut':   dict(WOOD, img='mahogany_old', m=.50, tint=(.74, .92, .95), rough=(.24, .56), rub=(.36, .19, .085)),
    'burl':     dict(WOOD, img='walnut_burl', m=.60, tint=(.62, .52, .42), rough=(.18, .40), rub=(.30, .15, .06), edge=.5),
    'oak':      dict(WOOD, img='oak_old', m=.80, tint=(1.15, .98, .80), rough=(.50, .82), rub=(.24, .15, .085), pores=.0007),
    'leather':  dict(img='leather_oxblood', m=.55, tint=(1.0, .70, .66), smooth=1, rough=(.26, .60), wax=(.012, .003, .003), rub=(.24, .065, .035), metal=0, edge=.6, pores=.0004, dust=.25),
    'green':    dict(img='leather_green', m=.70, smooth=1, tint=(.85, .85, .75), rough=(.42, .74), wax=(.008, .012, .007), rub=(.10, .12, .06), metal=0, edge=.5, pores=.0003, dust=.3),
    'damask':   dict(img='damask_ochre', m=.50, smooth=1, tint=(.55, .45, .32), rough=(.70, .92), wax=(.03, .018, .008), rub=(.30, .21, .11), metal=0, edge=.3, pores=.0004, dust=.4),
    'brass':    dict(img=None, base=(.27, .17, .062), rough=(.24, .62), wax=(.022, .015, .007), rub=(.62, .42, .17), metal=1, edge=1.0, pores=0, dust=.3),
    'gilt':     dict(img=None, base=(.50, .30, .085), rough=(.26, .60), wax=(.055, .022, .009), rub=(.72, .47, .17), metal=1, edge=.8, pores=0, dust=.5),
    'bronze':   dict(img=None, base=(.060, .036, .019), rough=(.24, .60), wax=(.010, .012, .009), rub=(.42, .235, .095), metal=1, edge=1.0, pores=0, dust=.25, fur=.0005),
    'limestone': dict(img=None, base=(.46, .405, .315), rough=(.66, .92), wax=(.075, .055, .036), rub=(.60, .54, .43), metal=0, edge=.6, pores=0, dust=.35),
    'iron':     dict(img=None, base=(.035, .031, .028), rough=(.45, .80), wax=(.02, .009, .004), rub=(.16, .15, .14), metal=1, edge=.8, pores=0, dust=.4),
    'marble':   dict(img=None, base=(.055, .075, .058), rough=(.16, .46), wax=(.012, .014, .011), rub=(.30, .31, .27), metal=0, edge=.35, pores=0, dust=.3, veins=(.42, .45, .38)),
    'bone':     dict(img=None, base=(.50, .42, .28), rough=(.34, .6), wax=(.05, .03, .014), rub=(.62, .54, .40), metal=0, edge=.5, pores=0, dust=.3),
    'paper':    dict(img=None, base=(.50, .41, .27), rough=(.8, .95), wax=(.09, .06, .03), rub=(.5, .42, .3), metal=0, edge=.2, pores=0, dust=.4),
    'dark':     dict(img=None, base=(.010, .008, .007), rough=(.8, .95), wax=(.005, .004, .003), rub=(.02, .016, .013), metal=0, edge=.2, pores=0, dust=.2),
}


def rot(x=0, y=0, z=0):
    return (Matrix.Rotation(math.radians(z), 4, 'Z') @ Matrix.Rotation(math.radians(y), 4, 'Y') @ Matrix.Rotation(math.radians(x), 4, 'X'))


def move(x=0, y=0, z=0):
    return Matrix.Translation((x, y, z))


def aim(a, b, roll=0):
    """Matrix whose Z runs from a to b, standing at a."""
    d = Vector(b) - Vector(a)
    return Matrix.Translation(a) @ d.to_track_quat('Z', 'Y').to_matrix().to_4x4() @ Matrix.Rotation(math.radians(roll), 4, 'Z')


def curve(points, n=24):
    """Smooth line through points of any dimension (Catmull-Rom)."""
    P = [np.array(p, float) for p in points]; P = [2 * P[0] - P[1]] + P + [2 * P[-1] - P[-2]]
    out = []
    for i in range(n):
        t = i / (n - 1) * (len(P) - 3); k = min(int(t), len(P) - 4); t -= k
        a, b, c, d = P[k:k + 4]
        out.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return out


# Moulding sections as (out, up) from the inner bottom corner, for a moulding `w` wide (out) and `h` high.
def ogee(w, h, n=6):
    s = [(0, 0), (w * .30, 0), (w * .30, h * .12)]
    s += [(w * (.30 + .30 * math.sin(i / n * math.pi / 2)), h * (.12 + .32 * i / n)) for i in range(1, n)]
    s += [(w * (.60 + .28 * (1 - math.cos(i / n * math.pi / 2))), h * (.44 + .34 * i / n)) for i in range(0, n + 1)]
    return s + [(w * .88, h * .82), (w, h * .82), (w, h), (0, h)]


def torus(w, h, n=8):
    return [(0, 0)] + [(w * math.sin(i / n * math.pi), h * (.5 - .5 * math.cos(i / n * math.pi))) for i in range(1, n)] + [(0, h)]


def thumb(w, h, n=6):
    """Table edge: a rounded nose over a small step."""
    return [(0, 0), (w * .55, 0), (w * .55, h * .2)] + [(w * (.7 + .3 * math.sin(i / n * math.pi)), h * (.2 + .8 * i / n)) for i in range(n + 1)] + [(0, h)]


def cove(w, h, n=6):
    return [(0, 0), (w * .12, 0), (w * .12, h * .1)] + [(w * (.12 + .78 * (1 - math.cos(i / n * math.pi / 2))), h * (.1 + .75 * math.sin(i / n * math.pi / 2))) for i in range(n + 1)] + [(w, h * .85), (w, h), (0, h)]


def bolection(w, h, n=6):
    """Raised frame round a panel: out = across the frame, up = towards the viewer."""
    return [(0, 0), (0, h * .35)] + [(w * (.05 + .45 * i / n), h * (.35 + .65 * math.sin(i / n * math.pi / 2))) for i in range(n + 1)] + \
           [(w * (.5 + .38 * i / n), h * (1 - .62 * (1 - math.cos(i / n * math.pi / 2)))) for i in range(1, n + 1)] + [(w, h * .30), (w, 0)]


class Kit:
    def __init__(self, name, seed=7):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        self.name, self.rng, self.parts, self.first = name, random.Random(seed), [], {}

    # -- meshes ----------------------------------------------------------------------------------------------------
    def add(self, mat, verts, faces, uvs, M=None, share=None, smooth=40, wear=None):
        """verts: xyz; uvs: per face corner in metres, v along the grain; wear: 0..1 per vertex, extra rubbing."""
        if mat not in SURFACES:
            raise KeyError(f'no surface {mat}')
        me = bpy.data.meshes.new(self.name)
        me.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces])
        ou, ov = self.rng.random(), self.rng.random()
        layer = me.uv_layers.new(name='tex')
        layer.data.foreach_set('uv', np.array([(u + ou, v + ov) for f in uvs for u, v in f], 'f').ravel())
        me.uv_layers.new(name='bake')
        me.attributes.new('tone', 'FLOAT', 'POINT').data.foreach_set('value', np.full(len(me.vertices), self.rng.uniform(-1, 1), 'f'))
        me.attributes.new('wear', 'FLOAT', 'POINT').data.foreach_set('value', np.array(wear if wear is not None else np.zeros(len(me.vertices)), 'f'))
        if M is not None:
            me.transform(M)
            if M.to_3x3().determinant() < 0:
                me.flip_normals()
        bm = bmesh.new(); bm.from_mesh(me)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(me); bm.free()
        me.shade_smooth()
        me.set_sharp_from_angle(angle=math.radians(smooth))
        o = bpy.data.objects.new(f'{mat}_{len(self.parts)}', me)
        bpy.context.scene.collection.objects.link(o)
        me.materials.append(self.material(mat))
        o['share'] = share or ''
        self.parts.append(o)
        return o

    def box(self, mat, size, at=(0, 0, 0), M=None, grain=None, bevel=.003, share=None, base=False):
        """`at` is the middle of the box (of its underside with base=True)."""
        w, d, h = size
        g = 'xyz'.index(grain) if grain else max(range(3), key=lambda i: size[i])
        b = min(bevel, min(size) * .3)
        bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
        for v in bm.verts: v.co = Vector((v.co.x * w, v.co.y * d, v.co.z * h))
        if b > 0: bmesh.ops.bevel(bm, geom=bm.edges[:], offset=b, segments=1, affect='EDGES', profile=.5)
        bm.verts.index_update()
        V = [v.co.copy() for v in bm.verts]; F = [[v.index for v in f.verts] for f in bm.faces]
        U = [self.box_uv(f.normal, [v.co for v in f.verts], g) for f in bm.faces]
        bm.free()
        T = Matrix.Translation((at[0], at[1], at[2] + (h / 2 if base else 0)))
        return self.add(mat, V, F, U, (T if M is None else M @ T), share, smooth=50)

    @staticmethod
    def box_uv(n, cos, g):
        a = max(range(3), key=lambda i: abs(n[i]))
        rest = [i for i in range(3) if i != a]
        v = g if g in rest else rest[1]
        u = [i for i in rest if i != v][0]
        return [(c[u], c[v]) for c in cos]

    def grid(self, mat, P, M=None, share=None, close_u=False, caps=False, smooth=40, wear=None):
        """Skin over rows of points P[row][col]; rows run along the grain. Uses true lengths for the picture."""
        P = [[Vector(p) for p in row] for row in P]; R, C = len(P), len(P[0])
        cc = C if close_u else C - 1
        ring = [sum((row[(j + 1) % C] - row[j]).length for j in range(cc)) for row in P]
        width = max(ring) or 1
        v = [0.0]
        for i in range(1, R): v.append(v[-1] + sum((P[i][j] - P[i - 1][j]).length for j in range(C)) / C)
        us = [width * j / cc for j in range(cc + 1)]
        V = [p for row in P for p in row]; F, U = [], []
        for i in range(R - 1):
            for j in range(cc):
                k = (j + 1) % C
                F.append((i * C + j, i * C + k, (i + 1) * C + k, (i + 1) * C + j))
                U.append(((us[j], v[i]), (us[j + 1], v[i]), (us[j + 1], v[i + 1]), (us[j], v[i + 1])))
        if caps:
            for i in (0, R - 1):
                f = [i * C + j for j in range(C)]
                F.append(f); U.append([(V[q].x, V[q].y + V[q].z) for q in f])
        return self.add(mat, V, F, U, M, share, smooth, wear)

    def lathe(self, mat, profile, M=None, segs=16, share=None, shape=None, smooth=40):
        """profile: (radius, z) from bottom to top. shape(angle, r, z) -> r for flutes, squares, twists."""
        f = shape or (lambda a, r, z: r)
        P = [[(f(a, r, z) * math.cos(a), f(a, r, z) * math.sin(a), z) for a in (2 * math.pi * j / segs for j in range(segs))] for r, z in profile]
        return self.grid(mat, P, M, share, close_u=True, caps=True, smooth=smooth)

    def twist(self, mat, length, r, turns, M=None, starts=2, depth=.32, segs=14, share=None, rows=None):
        """Barley twist post: `starts` ropes wound round each other, run out to a round at both ends."""
        rows = rows or max(12, int(turns * 9)); P = []
        for i in range(rows + 1):
            t = i / rows; e = min(1, t / .07, (1 - t) / .07); row = []
            for j in range(segs):
                a = 2 * math.pi * j / segs
                w = abs(math.cos((a - t * turns * 2 * math.pi) * starts / 2))
                q = r * (1 - depth * e * (1 - w ** .8)) * (.72 + .28 * e)
                row.append((q * math.cos(a), q * math.sin(a), t * length))
            P.append(row)
        return self.grid(mat, P, M, share, close_u=True, caps=True, smooth=70)

    def tube(self, mat, pts, radii, M=None, segs=10, share=None, side=(1, 0, 0), power=2.0, caps=True, smooth=50):
        """Loft along pts. radii: (across, deep) per point; power > 2 squares the section (cabriole legs ~2.6)."""
        pts = [Vector(p) for p in pts]; P = []
        for i, p in enumerate(pts):
            t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            x = Vector(side); x = (x - t * x.dot(t)).normalized(); y = t.cross(x)
            ra, rb = radii[i] if hasattr(radii[i], '__len__') else (radii[i],) * 2
            row = []
            for j in range(segs):
                a = 2 * math.pi * j / segs + math.pi / segs; c, s = math.cos(a), math.sin(a)
                k = (abs(c) ** power + abs(s) ** power) ** (-1 / power)
                row.append(p + x * (ra * k * c) + y * (rb * k * s))
            P.append(row)
        return self.grid(mat, P, M, share, close_u=True, caps=caps, smooth=smooth)

    def mould(self, mat, section, path, out, closed=False, M=None, share=None, smooth=35):
        """Runs a moulding section round a flat path with mitred corners. The path lies in the XY plane of M; `out` is +1 when
        the section's first axis points to the right of travel, -1 to the left; its second axis is +Z."""
        P2 = [Vector((p[0], p[1])) for p in path]; n = len(P2); z = path[0][2] if len(path[0]) > 2 else 0
        for a in range(n if closed else n - 1):
            p, q = P2[a], P2[(a + 1) % n]; pts = []
            for k, (prev, cur, nxt) in enumerate(((P2[a - 1] if closed or a else None, p, q), (p, q, P2[(a + 2) % n] if closed or a + 2 < n else None))):
                d0 = (cur - prev).normalized() if prev is not None else (nxt - cur).normalized()
                d1 = (nxt - cur).normalized() if nxt is not None else d0
                n0, n1 = (Vector((d.y, -d.x)) * out for d in (d0, d1))
                m = (n0 + n1); m = m / max(1e-6, m.dot(n0)) if m.length > 1e-6 else n0
                pts.append([(cur.x + m.x * o, cur.y + m.y * o, z + u) for o, u in section])
            self.grid(mat, pts, M, f'{share}_{round((q - p).length, 3)}' if share else None, close_u=True, caps=True, smooth=smooth)

    def rect(self, mat, section, w, h, M=None, share=None, out=1, smooth=35):
        """Moulding round a w x h rectangle centred on M's origin, in its XY plane. out=1 grows outwards."""
        w, h = w / 2, h / 2
        self.mould(mat, section, [(-w, -h), (w, -h), (w, h), (-w, h)], out, True, M, share, smooth)

    def panel(self, mat, w, h, M=None, raise_=.012, bevel=.04, share=None, grain='y'):
        """Fielded panel in M's XY plane, face towards +Z."""
        a, b = w / 2, h / 2; V = []
        for i, zz in ((0, 0), (bevel, raise_ * .75), (bevel, raise_)):
            V += [(-a + i, -b + i, zz), (a - i, -b + i, zz), (a - i, b - i, zz), (-a + i, b - i, zz)]
        F = [(r * 4 + j, r * 4 + (j + 1) % 4, r * 4 + 4 + (j + 1) % 4, r * 4 + 4 + j) for r in (0, 1) for j in range(4)] + [(8, 9, 10, 11)]
        U = [[(V[q][0], V[q][1]) if grain == 'y' else (V[q][1], V[q][0]) for q in f] for f in F]
        return self.add(mat, V, F, U, M, share, smooth=5)

    def cushion(self, mat, w, d, h, M=None, crown=.03, n=(12, 12), power=5, share=None, seat=0, dents=None, taper=0):
        """Stuffed pad, w x d, `h` high at the rim with a domed crown. seat: how far it is sat down in the middle.
        dents: (x, y, radius, depth) for tufting. taper: how much narrower the back edge (+y) is."""
        nx, ny = n; P, W = [], []
        rows = [(-1.0, 0)] + [(-1 + 2 * i / ny, 1) for i in range(ny + 1)] + [(1.0, 0)]
        for v, up in rows:
            row = []
            for i in [-1] + list(range(nx + 1)) + [nx + 1]:
                u = max(-1, min(1, -1 + 2 * i / nx)); inside = up and 0 <= i <= nx
                q = (abs(u) ** power + abs(v) ** power) ** (1 / power)
                big = max(abs(u), abs(v)); s = big / q if q > 1e-6 else 1
                rim = max(0, 1 - big ** 4) ** .5
                x, y = u * s * w / 2, v * s * d / 2
                x *= 1 - taper * (v + 1) / 2
                bulge = 1 + (.025 if not inside else 0)
                zz = (h * .72 + h * .28 * rim + crown * rim * math.cos(u * 1.2) * math.cos(v * 1.2) - seat * math.exp(-(u * u + v * v) * 2.2)) if inside else 0
                for dx, dy, r, dep in (dents or ()):
                    if inside: zz -= dep * math.exp(-(((x - dx) ** 2 + (y - dy) ** 2) / (r * r)) ** .6)
                row.append((x * bulge, y * bulge, zz)); W.append(.9 * rim if inside else 0)
            P.append(row)
        return self.grid(mat, P, M, share, smooth=80, wear=W)

    def tack_rim(self, w, d, M=None, z=.004, power=5, taper=0, spacing=.018, r=.0048, skip_back=False, bulge=1.02):
        """Nails round the lower edge of a cushion made with the same w, d, power and taper, each facing outwards."""
        M = M or Matrix(); P = []
        for i in range(241):
            a = math.radians(-225 + 360 * i / 240); u, v = math.cos(a), math.sin(a); q = (abs(u) ** power + abs(v) ** power) ** (-1 / power); u, v = u * q, v * q
            P.append(Vector((u * w / 2 * (1 - taper * (v + 1) / 2) * bulge, v * d / 2 * bulge, z)))
        L = [0]
        for a, b in zip(P, P[1:]): L.append(L[-1] + (b - a).length)
        n = round(L[-1] / spacing)
        for i in range(n):
            s = L[-1] * i / n; k = max(j for j in range(240) if L[j] <= s + 1e-9); t = (P[k + 1] - P[k]).normalized(); out = Vector((t.y, -t.x, 0))
            p = P[k].lerp(P[k + 1], (s - L[k]) / max(1e-9, L[k + 1] - L[k]))
            if skip_back and out.y > .9: continue
            self.tacks([M @ p, M @ (p + t * 1e-4)], 1, r, M.to_3x3() @ out, only_one=True)

    def tacks(self, pts, spacing=.018, r=.0048, normal=(0, -1, 0), mat='brass', closed=False, only_one=False):
        """Row of domed upholstery nails along a line, heads facing `normal`."""
        pts = [Vector(p) for p in pts] + ([Vector(pts[0])] if closed else [])
        L = [0]
        for a, b in zip(pts, pts[1:]): L.append(L[-1] + (b - a).length)
        n = max(1, round(L[-1] / spacing)); q = Vector(normal).to_track_quat('Z', 'Y').to_matrix().to_4x4()
        for i in range(1 if only_one else n if closed else n + 1):
            s = L[-1] * i / n; k = max(j for j in range(len(L) - 1) if L[j] <= s + 1e-9)
            p = pts[k].lerp(pts[k + 1], (s - L[k]) / max(1e-9, L[k + 1] - L[k]))
            V = [(r * math.cos(a), r * math.sin(a), 0) for a in (math.pi / 3 * j for j in range(6))] + [(r * .62 * math.cos(a), r * .62 * math.sin(a), r * .55) for a in (math.pi / 3 * j for j in range(6))] + [(0, 0, r * .75)]
            F = [(j, (j + 1) % 6, 6 + (j + 1) % 6, 6 + j) for j in range(6)] + [(6 + j, 6 + (j + 1) % 6, 12) for j in range(6)]
            self.add(mat, V, F, [[(V[x][0], V[x][1]) for x in f] for f in F], Matrix.Translation(p) @ q @ Matrix.Rotation(self.rng.random() * 6, 4, 'Z'), 'tack', 80)

    # -- carving ---------------------------------------------------------------------------------------------------
    def scroll(self, mat, start, end, turns=1.25, r=.03, thick=.010, M=None, share=None, flip=1, segs=8, n=26):
        """Carved C-scroll in M's XY plane: a tapering stem from `start` that rolls up into an eye at `end`."""
        s, e = Vector((*start, 0)), Vector((*end, 0)); d = (e - s).normalized(); side = Vector((-d.y, d.x, 0)) * flip
        a0 = math.atan2(-side.y, -side.x); pts, rad = [], []
        c = e + side * r
        first = c + Vector((math.cos(a0), math.sin(a0), 0)) * r
        for i in range(8):
            t = i / 8; pts.append(s.lerp(first, t) - side * (math.sin(t * math.pi) * (first - s).length * .12)); rad.append((thick * (.45 + .55 * t), thick * (.5 + .4 * t)))
        for i in range(n):
            t = i / (n - 1); a = a0 + flip * t * turns * 2 * math.pi; q = r * (1 - .80 * t)
            pts.append(c + Vector((math.cos(a), math.sin(a), 0)) * q + Vector((0, 0, thick * .5 * t))); rad.append((thick * (1 - .45 * t), thick * (.9 + .1 * t)))
        self.tube(mat, pts, rad, M, segs, share, side=(0, 0, 1), power=1.7)

    def leaf(self, mat, length, width, M=None, curl=.35, lobes=4, thick=.008, share=None):
        """Acanthus leaf lying on M's XY plane, growing along +Y, its tip curling up to +Z."""
        rows, cols, P = 5 * lobes // 2 + 5, 7, []
        for i in range(rows):
            t = i / (rows - 1); body = math.sin(math.pi * min(1, t * .86 + .14)) ** .75
            notch = 1 - .30 * abs(math.sin(t * lobes * math.pi)) ** 3 * (t < .95); row = []
            for j in range(cols):
                u = -1 + 2 * j / (cols - 1); hw = width / 2 * max(.02, body) * (notch if abs(u) > .9 else 1)
                vein = abs(math.cos(u * math.pi * 1.5))
                z = thick * (1.1 - .8 * u * u) + thick * .55 * vein * (1 - t) + curl * length * t ** 3
                row.append((u * hw, length * (t - .10 * abs(u) + .1 * abs(u) * t), z if abs(u) < .99 else curl * length * t ** 3 - thick * .3))
            P.append(row)
        return self.grid(mat, P, M, share, smooth=60)

    def shell(self, mat, r, M=None, ribs=9, thick=.014, spread=200, share=None):
        """Scallop shell on M's XY plane, fanning towards +Y."""
        cols, rows, P = ribs * 4 + 1, 7, []
        for i in range(rows):
            t = i / (rows - 1); row = []
            for j in range(cols):
                u = j / (cols - 1); a = math.radians(90 + spread * (.5 - u)); rib = abs(math.sin(u * ribs * math.pi))
                q = r * (.12 + .88 * t) * (1 - .07 * (1 - rib) * t)
                row.append((q * math.cos(a), q * math.sin(a), 0 if i == rows - 1 else thick * (math.sin(t * math.pi * .72 + .5) * .7 + .55 * rib * t)))
            P.append(row)
        self.grid(mat, P, M, share, smooth=60)
        return self.lathe(mat, [(r * .16, 0), (r * .16, thick * .9), (r * .08, thick * 1.4)], M, 10)

    def ring_pull(self, M, r=.020, share='pull'):
        """Turned brass rose with a hanging ring. M: +Z points out of the drawer, +Y is up."""
        self.lathe('brass', [(r * .95, 0), (r * .95, .002), (r * .72, .004), (r * .60, .003), (r * .34, .007), (r * .22, .013), (.001, .014)], M, 16, share + 'rose')
        ring = [(math.sin(a) * r * .8, -r * .78 + math.cos(a) * r * .8, .010 + .004 * (1 - math.cos(a)) * .5) for a in (2 * math.pi * i / 16 for i in range(17))]
        self.tube('brass', ring, [.0024] * 17, M, 6, share + 'ring', side=(0, 0, 1))

    def keyhole(self, M, h=.034, share='key'):
        """Brass shield round a keyhole. M as for ring_pull."""
        P = [(math.sin(a) * h * .30 * (1 + .25 * math.cos(a)), math.cos(a) * h * .5) for a in (2 * math.pi * i / 14 for i in range(14))]
        V = [(x, y, 0) for x, y in P] + [(x * .85, y * .88, .0022) for x, y in P]
        F = [(i, (i + 1) % 14, 14 + (i + 1) % 14, 14 + i) for i in range(14)] + [tuple(range(14, 28))]
        self.add('brass', V, F, [[V[q][:2] for q in f] for f in F], M, share + 'plate')
        self.lathe('dark', [(h * .075, .0021), (h * .075, .0026)], M @ move(0, h * .10, 0), 8, share + 'hole')
        self.box('dark', (h * .07, h * .24, .0006), (0, -h * .04, .0025), M, bevel=0, share=share + 'slot')

    # -- surfaces --------------------------------------------------------------------------------------------------
    def material(self, key):
        if key in bpy.data.materials: return bpy.data.materials[key]
        s = SURFACES[key]; m = bpy.data.materials.new(key); m.use_nodes = True
        t = m.node_tree; N, L = t.nodes, t.links; N.clear()

        def node(kind, **kw):
            n = N.new(kind)
            for k, v in kw.items():
                if k in n.inputs.keys() if isinstance(k, str) else False: n.inputs[k].default_value = v
                else: setattr(n, k, v)
            return n

        def link(a, n, k):
            if hasattr(a, 'links'): L.new(a, n.inputs[k])
            else: n.inputs[k].default_value = a

        def f(op, a, b=0.0, clamp=False):
            n = N.new('ShaderNodeMath'); n.operation = op; n.use_clamp = clamp; link(a, n, 0); link(b, n, 1); return n.outputs[0]

        def span(x, a, b, c=0.0, d=1.0):
            n = N.new('ShaderNodeMapRange'); n.interpolation_type = 'SMOOTHSTEP'; link(x, n, 0)
            for i, v in enumerate((a, b, c, d)): n.inputs[i + 1].default_value = v
            return n.outputs[0]

        def mix(fac, a, b, blend='MIX'):
            n = N.new('ShaderNodeMix'); n.data_type = 'RGBA'; n.blend_type = blend
            link(fac, n, 0); link((*a, 1) if isinstance(a, tuple) else a, n, 6); link((*b, 1) if isinstance(b, tuple) else b, n, 7); return n.outputs[2]

        def cloud(scale, detail=4, rough=.6, stretch=None, vec=None):
            n = N.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = detail; n.inputs['Roughness'].default_value = rough
            v = vec or geo.outputs['Position']
            if stretch:
                mp = N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = stretch; L.new(v, mp.inputs[0]); v = mp.outputs[0]
            L.new(v, n.inputs['Vector']); return n.outputs['Fac']

        geo = N.new('ShaderNodeNewGeometry'); uv = node('ShaderNodeUVMap', uv_map='tex').outputs[0]
        tone = node('ShaderNodeAttribute', attribute_name='tone').outputs['Fac']; wear = node('ShaderNodeAttribute', attribute_name='wear').outputs['Fac']
        lum = .5
        if s['img']:
            path = os.path.join(SRC, s['img'] + '.jpg'); im = bpy.data.images.load(path, check_existing=True)
            tex = N.new('ShaderNodeTexImage'); tex.image = im; mp = N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (1 / s['m'],) * 3
            L.new(uv, mp.inputs[0]); L.new(mp.outputs[0], tex.inputs[0])
            colour = mix(1.0, tex.outputs[0], tuple(s['tint']), 'MULTIPLY')
            bw = N.new('ShaderNodeRGBToBW'); L.new(tex.outputs[0], bw.inputs[0])
            px = np.empty(im.size[0] * im.size[1] * 4, 'f'); im.pixels.foreach_get(px); px = px.reshape(-1, 4)[::97, :3]
            px = np.where(px <= .04045, px / 12.92, ((px + .055) / 1.055) ** 2.4)  # the nodes work on linear light
            y = px @ (.2126, .7152, .0722); lum = span(bw.outputs[0], float(np.percentile(y, 4)), float(np.percentile(y, 96)))
        else:
            colour = mix(cloud(28, 6), tuple(c * .62 for c in s['base']), tuple(min(1, c * 1.3) for c in s['base']))
            if s.get('veins'):
                w1, w2 = cloud(5, 8, .7), cloud(13, 8, .65)
                colour = mix(span(cloud(9), .3, .75), colour, tuple(c * 2.2 for c in s['base']))
                for w, wd, a in ((w1, .012, .85), (w2, .010, .45)):
                    colour = mix(f('MULTIPLY', span(f('ABSOLUTE', f('SUBTRACT', w, .5)), 0, wd, 1, 0), a), colour, tuple(s['veins']))
        # Every board, leg and drawer was cut from its own piece of timber.
        hsv = N.new('ShaderNodeHueSaturation'); L.new(colour, hsv.inputs['Color'])
        link(f('ADD', 1.0, f('MULTIPLY', tone, .20 if s['metal'] == 0 else .06)), hsv, 'Value'); link(f('ADD', .5, f('MULTIPLY', tone, .007)), hsv, 'Hue')
        colour = hsv.outputs[0]
        blot = cloud(6.5, 5); colour = mix(f('MULTIPLY', span(blot, .42, .72), .42), colour, tuple(c * 1.0 + .35 * r for c, r in zip(s['wax'], s['rub'])))

        near = node('ShaderNodeAmbientOcclusion', samples=8, Distance=.022); far = node('ShaderNodeAmbientOcclusion', samples=8, Distance=.22)
        hollow = span(f('ADD', near.outputs['AO'], f('MULTIPLY', f('SUBTRACT', cloud(38, 5), .5), .12 if s.get('smooth') else .35)), .30, .86, 1, 0)
        soft = node('ShaderNodeBevel', samples=8, Radius=.0045)
        dot = N.new('ShaderNodeVectorMath'); dot.operation = 'DOT_PRODUCT'; L.new(soft.outputs[0], dot.inputs[0]); L.new(geo.outputs['Normal'], dot.inputs[1])
        open_ = node('ShaderNodeAmbientOcclusion', samples=8, Distance=.012, inside=True)
        edge = f('MULTIPLY', f('MAXIMUM', span(dot.outputs['Value'], .90, .995, 1, 0), span(open_.outputs['AO'], .35, .80, 1, 0)), span(cloud(17, 5), .36, .60))
        rubbed = f('MULTIPLY', f('MAXIMUM', edge, f('MULTIPLY', wear, span(cloud(7, 3), .30, .70))), .62 * s['edge'], True)
        colour = mix(rubbed, colour, mix(.45, tuple(s['rub']), colour, 'MIX'))
        colour = mix(f('MULTIPLY', hollow, .86), colour, tuple(s['wax']))
        sep = N.new('ShaderNodeSeparateXYZ'); L.new(geo.outputs['Normal'], sep.inputs[0])
        dust = f('MULTIPLY', f('MULTIPLY', span(sep.outputs[2], .72, .98), span(cloud(7, 6), .34, .72)), f('MULTIPLY', s['dust'], span(near.outputs['AO'], .45, .95, 1, .30)))
        colour = mix(f('MULTIPLY', dust, .55), colour, (.115, .098, .076))
        # Sheen: polished where hands and cloths go, dull in wax, dust and scuffs. Never one number.
        lo, hi = s['rough']; hair = cloud(9, 3, .7, vec=uv, stretch=(60, 2.5, 1))
        r = f('ADD', f('MULTIPLY', span(cloud(4.5, 6, .62), .30, .70), .55), f('ADD', f('MULTIPLY', f('SUBTRACT', 1.0, lum), .28), f('MULTIPLY', span(hair, .52, .74), .30)))
        r = span(r, .10, .95, lo, hi); r = f('SUBTRACT', r, f('MULTIPLY', rubbed, .12)); r = f('ADD', r, f('ADD', f('MULTIPLY', hollow, .30), f('MULTIPLY', dust, .35)))
        r = f('MINIMUM', f('MAXIMUM', r, .12), .97)
        metal = f('MULTIPLY', float(s['metal']), f('SUBTRACT', 1.0, f('MAXIMUM', f('MULTIPLY', hollow, .7), dust)))
        orm = N.new('ShaderNodeCombineColor'); link(f('ADD', f('MULTIPLY', far.outputs['AO'], .6), f('MULTIPLY', near.outputs['AO'], .4)), orm, 0); link(r, orm, 1); link(metal, orm, 2)
        h = f('ADD', f('MULTIPLY', lum, s['pores']), f('ADD', f('MULTIPLY', span(hair, .60, .66), -.00012), f('MULTIPLY', cloud(9 if s.get('smooth') else 24, 2 if s.get('smooth') else 5), .0030 if s.get('smooth') else .0008)))
        if s.get('fur'):                                     # short strokes running up the body
            turn = N.new('ShaderNodeMapping'); turn.inputs['Rotation'].default_value = (0, math.radians(-38), 0); L.new(geo.outputs['Position'], turn.inputs[0])
            strokes = cloud(1, 3, .55, vec=turn.outputs[0], stretch=(210, 210, 26))
            h = f('ADD', h, f('MULTIPLY', span(strokes, .30, .70), s['fur']))
        bump = node('ShaderNodeBump', Strength=1.0, Distance=1.0); link(h, bump, 'Height'); L.new(soft.outputs[0], bump.inputs['Normal'])
        outp = N.new('ShaderNodeOutputMaterial')
        for name, val in (('colour', colour), ('orm', orm.outputs[0])):
            e = N.new('ShaderNodeEmission'); e.name = name; L.new(val, e.inputs[0])
        d = N.new('ShaderNodeBsdfDiffuse'); d.name = 'normal'; L.new(bump.outputs[0], d.inputs['Normal'])
        outp.name = 'out'; return m

    # -- unwrap, bake, export --------------------------------------------------------------------------------------
    def finish(self, size=1024, samples=24, views=True, ground=True):
        os.makedirs(OUT, exist_ok=True)
        if DRAFT: size, samples = size // 2, 6
        sc = bpy.context.scene
        if SHAPE:
            for o in self.parts:
                s = SURFACES[o.data.materials[0].name]; o.data.materials[0].diffuse_color = (*[min(1, 1.6 * c) for c in s['rub']], 1)
            o = self.join(self.parts, self.name); lo, hi = self.bounds(o); self.report(o, lo, hi, [], 0, 0); return self.picture(o, lo, hi)
        self.lock = open(os.path.join(tempfile.gettempdir(), 'manor_prop_bake.lock'), 'w'); fcntl.flock(self.lock, fcntl.LOCK_EX)
        sc.render.engine = 'CYCLES'; sc.cycles.samples = samples; sc.cycles.use_denoising = False
        try:
            p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'METAL'; p.get_devices()
            for d in p.devices: d.use = True
            sc.cycles.device = 'GPU'
        except Exception as e: print('CPU bake:', e)
        own, again = [], []
        for o in self.parts:
            k = o['share'] and f"{o['share']}|{o.data.materials[0].name}|{len(o.data.vertices)}|{len(o.data.loops)}"
            if k and k in self.first: again.append((o, self.first[k]))
            else:
                own.append(o)
                if k: self.first[k] = o
        self.select(own)
        for o in own:
            for q in o.data.uv_layers: q.active = q.name == 'bake'
        bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0, area_weight=.2, correct_aspect=True, scale_to_bounds=False)
        bpy.ops.uv.average_islands_scale()
        bpy.ops.uv.pack_islands(margin_method='FRACTION', margin=2.5 / size, rotate=True, shape_method='CONCAVE' if len(own) < 250 else 'AABB')
        bpy.ops.object.mode_set(mode='OBJECT')
        for o, src in again:
            a = np.empty(len(o.data.loops) * 2, 'f'); src.data.uv_layers['bake'].data.foreach_get('uv', a); o.data.uv_layers['bake'].data.foreach_set('uv', a)
        target = self.join(own, 'target'); rest = self.join([o for o, _ in again], 'rest') if again else None
        if ground:
            bpy.ops.mesh.primitive_plane_add(size=8); floor = bpy.context.object; floor.data.materials.append(bpy.data.materials.new('floor'))
        maps = {}
        for kind in ('colour', 'orm', 'normal'):
            if REUSE: maps[kind] = os.path.join(OUT, f'{self.name}_{kind}.png'); continue
            im = bpy.data.images.new(f'{self.name}_{kind}', size, size, float_buffer=kind != 'colour')
            im.colorspace_settings.name = 'sRGB' if kind == 'colour' else 'Non-Color'
            for m in target.data.materials:
                t = m.node_tree; t.links.new(t.nodes[kind].outputs[0], t.nodes['out'].inputs[0])
                n = t.nodes.get('bake') or t.nodes.new('ShaderNodeTexImage'); n.name = 'bake'; n.image = im
                for x in t.nodes: x.select = False
                n.select = True; t.nodes.active = n
            self.select([target])
            for q in target.data.uv_layers: q.active = q.name == 'bake'; q.active_render = q.name == 'bake'
            bpy.ops.object.bake(type='NORMAL' if kind == 'normal' else 'EMIT', margin=max(4, size // 128), use_clear=True)
            f = os.path.join(OUT, f'{self.name}_{kind}.png'); im.filepath_raw = f; im.file_format = 'PNG'; im.save()
            maps[kind] = f
        whole = self.join([target] + ([rest] if rest else []), self.name)
        whole.data.uv_layers.remove(whole.data.uv_layers['tex'])
        for a in ('tone', 'wear'): whole.data.attributes.remove(whole.data.attributes[a])
        whole.data.materials.clear(); whole.data.materials.append(self.shipped(maps))
        whole.data.polygons.foreach_set('material_index', np.zeros(len(whole.data.polygons), 'i'))
        bm = bmesh.new(); bm.from_mesh(whole.data); bmesh.ops.triangulate(bm, faces=bm.faces[:]); bm.to_mesh(whole.data); bm.free()
        if ground: bpy.data.objects.remove(floor)
        self.select([whole]); path = os.path.join(OUT, self.name + '.glb')
        bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_apply=True, export_tangents=True,
                                  export_materials='EXPORT', export_image_format='WEBP', export_image_quality=80, export_image_webp_fallback=False, export_meshopt_compression_enable=True)
        lo, hi = self.bounds(whole); self.report(whole, lo, hi, again, size, os.path.getsize(path) // 1024)
        if views: self.picture(whole, lo, hi)

    @staticmethod
    def bounds(o):
        a = np.empty(len(o.data.vertices) * 3, 'f'); o.data.vertices.foreach_get('co', a); a = a.reshape(-1, 3)
        return a.min(0).tolist(), a.max(0).tolist()

    def report(self, o, lo, hi, again, size, kb):
        o.data.calc_loop_triangles()
        print(f'[PROP] {self.name}: {len(o.data.loop_triangles)} tris, {len(self.parts)} parts ({len(again)} shared), min {[round(v, 3) for v in lo]}, max {[round(v, 3) for v in hi]}, '
              f'{sum(p.area for p in o.data.polygons):.2f} m2, atlas {size}, {kb} KB')

    @staticmethod
    def select(objs):
        bpy.ops.object.select_all(action='DESELECT')
        for o in objs: o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]

    def join(self, objs, name):
        if len(objs) > 1:
            self.select(objs); bpy.ops.object.join()
        o = objs[0]; o.name = o.data.name = name; return o

    def shipped(self, maps):
        m = bpy.data.materials.new(self.name); m.use_nodes = True; m.use_backface_culling = True; t = m.node_tree; b = t.nodes['Principled BSDF']

        def tex(kind, space):
            n = t.nodes.new('ShaderNodeTexImage'); n.image = bpy.data.images.load(maps[kind]); n.image.colorspace_settings.name = space; return n.outputs[0]
        t.links.new(tex('colour', 'sRGB'), b.inputs['Base Color'])
        s = t.nodes.new('ShaderNodeSeparateColor'); t.links.new(tex('orm', 'Non-Color'), s.inputs[0]); t.links.new(s.outputs[1], b.inputs['Roughness']); t.links.new(s.outputs[2], b.inputs['Metallic'])
        n = t.nodes.new('ShaderNodeNormalMap'); t.links.new(tex('normal', 'Non-Color'), n.inputs['Color']); t.links.new(n.outputs[0], b.inputs['Normal']); return m

    def picture(self, o, lo, hi):
        """Front, side, back and three-quarter view of the finished, baked prop on grey, like a design sheet."""
        sc = bpy.context.scene; H = hi[2] - lo[2]; W = max(hi[0] - lo[0], hi[1] - lo[1]) * 1.25; c = Vector([(a + b) / 2 for a, b in zip(lo, hi)])
        w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.32, .32, .33, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .8
        for at, e, s in (((-2.5, -3, 3.2), 160, 1.2), ((3, -1.5, 1.5), 50, 2), ((1, 3, 3), 120, 1)):
            l = bpy.data.lights.new('l', 'AREA'); l.energy = e; l.size = s; q = bpy.data.objects.new('l', l); sc.collection.objects.link(q); q.location = c + Vector(at); q.rotation_euler = (-Vector(at)).to_track_quat('-Z', 'Y').to_euler()
        objs = [o]
        for i, a in enumerate((90, 180, -35)):
            d = o.copy(); sc.collection.objects.link(d); objs.append(d); d.matrix_world = Matrix.Translation(((i + 1) * W, 0, 0)) @ Matrix.Rotation(math.radians(a), 4, 'Z')
        cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); cam.data.type = 'ORTHO'; cam.data.ortho_scale = max(W * 4, H * 1.1 * 1.6)
        cam.location = (1.5 * W, -9, c.z + 1.0); cam.rotation_euler = (Vector((1.5 * W, 0, c.z)) - cam.location).to_track_quat('-Z', 'Y').to_euler(); sc.camera = cam
        asp = max(.28, min(1, H * 1.15 / cam.data.ortho_scale)); sc.render.resolution_x = 1600; sc.render.resolution_y = int(1600 * asp)
        if SHAPE: sc.render.engine = 'BLENDER_WORKBENCH'; sc.display.shading.light = 'STUDIO'; sc.display.shading.show_cavity = True; sc.display.shading.color_type = 'MATERIAL'
        else: sc.cycles.samples = 24; sc.cycles.use_denoising = True
        sc.view_settings.view_transform = 'AgX'
        sc.render.image_settings.file_format = 'JPEG'; sc.render.filepath = os.path.join(OUT, self.name + '_views.jpg'); bpy.ops.render.render(write_still=True)
