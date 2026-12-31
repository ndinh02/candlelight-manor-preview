"""Rearing bronze hare on a fluted Ionic column with lion's paws (sheets/04_parlor_objects_turnarounds.jpg, asset 02).
Three runs with the same --out: `--part stone`, `--part hare`, then `--part both`, which puts the two files into obj_09_leaping_hare.glb.
The hare keeps the material name patinated_dark_bronze: that is the part the player looks at."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from prop_kit import *

PART = ARGV[ARGV.index('--part') + 1]
TOP = 1.137


def stone():
    K = Kit('carved_limestone_pedestal', 3); S = 'limestone'
    for sx in (-1, 1):
        for sy in (-1, 1):
            M = move(sx * .155, sy * .155) @ rot(z=math.degrees(math.atan2(sy, sx)))
            K.tube(S, [(-.05, 0, .085), (-.01, 0, .078), (.028, 0, .058), (.050, 0, .034)], [.034, .036, .034, .026], M, 12, 'paw', side=(0, 1, 0))
            for j in (-1.5, -.5, .5, 1.5):
                K.tube(S, [(.022, j * .017, .036), (.050, j * .019, .032), (.072, j * .020, .018), (.080, j * .020, .008)], [.010, .0125, .0125, .008], M, 8, side=(0, 1, 0))
    for w, z, h in ((.350, .068, .044), (.318, .110, .026)): K.box(S, (w, w, h), (0, 0, z), base=True, bevel=.008)
    K.lathe(S, [(.150, .134), (.158, .142), (.160, .154), (.152, .166), (.140, .170), (.134, .180), (.138, .190), (.147, .196), (.148, .206), (.140, .214), (.130, .218)], segs=40)
    def flute(a, r, z):
        e = min(1, max(0, (z - .235) / .025), max(0, (.900 - z) / .025))
        return r - .0125 * e * abs(math.cos(a * 10)) ** .8
    K.lathe(S, [(.130, .216), (.128, .235), (.1275, .260), (.126, .5), (.122, .75), (.1185, .876), (.118, .900), (.119, .912)], segs=100, shape=flute, smooth=70)
    K.lathe(S, [(.118, .908), (.127, .914), (.127, .922), (.120, .926), (.138, .946), (.152, .968), (.150, .984)], segs=40)
    for i in range(20):                                  # egg and dart
        a = i * math.pi / 10; K.lathe(S, [(.003, -.017), (.010, -.010), (.0125, 0), (.010, .010), (.004, .016)], move(.143 * math.cos(a), .143 * math.sin(a), .956) @ rot(z=math.degrees(a)) @ rot(y=22), 8, 'egg')
    for a in range(4):                                   # corner volutes and a leaf in the middle of each side
        F = rot(z=a * 90) @ move(0, -.150, .995) @ rot(x=90)
        for s in (-1, 1):
            m = F @ Matrix.Scale(s, 4, (1, 0, 0))
            K.scroll(S, (.02, .024), (.142, .000), 1.9, .038, .0125, m, 'vol', flip=-1, segs=8, n=30)
        K.leaf(S, .085, .058, F @ move(0, .030, .004) @ rot(z=180), .16, 5, .010, 'mid')
    K.lathe(S, [(.140, .980), (.150, 1.0), (.150, 1.045)], segs=32)
    for w, z, h in ((.330, 1.036, .030), (.372, 1.064, .034), (.398, 1.096, TOP - 1.096)): K.box(S, (w, w, h), (0, 0, z), base=True, bevel=.009)
    K.finish(1024)


class Clay:
    """A distance field on a fine grid: shapes are pressed together with a soft seam `k` metres wide, like modelling clay."""
    def __init__(self, lo, hi, step):
        self.lo, self.step = np.array(lo, 'f'), step
        ax = [np.arange(l, h, step, 'f') for l, h in zip(lo, hi)]
        self.P = np.stack(np.meshgrid(*ax, indexing='ij'), -1); self.d = np.full(self.P.shape[:3], 1.0, 'f')

    def put(self, e, k=.01):
        h = np.maximum(k - np.abs(self.d - e), 0) / k; self.d = np.minimum(self.d, e) - h * h * k * .25

    def cut(self, e, k=.003):
        h = np.maximum(k - np.abs(self.d + e), 0) / k; self.d = np.maximum(self.d, -e) + h * h * k * .25

    def local(self, M):
        """Grid points as seen from the frame M."""
        I = np.array(M.inverted(), 'f'); return self.P @ I[:3, :3].T + I[:3, 3]

    def egg(self, M, c, r, tilt=0):
        q = self.local(M @ move(*c) @ rot(y=tilt)); r = np.array(r, 'f')
        a = np.linalg.norm(q / r, axis=-1); b = np.linalg.norm(q / (r * r), axis=-1); return a * (a - 1) / np.maximum(b, 1e-6)

    def limb(self, M, pts, flat=1.0, n=1):
        """Tapering chain through (x, y, z, radius); flat < 1 makes it narrower across y."""
        q = self.local(M); C = np.array(curve(pts, (len(pts) - 1) * n + 1) if n > 1 else pts, 'f'); best = None
        for A, B in zip(C[:-1], C[1:]):
            ab = B[:3] - A[:3]; t = np.clip(((q - A[:3]) @ ab) / (ab @ ab), 0, 1); v = q - A[:3] - t[..., None] * ab; v[..., 1] /= flat
            e = np.linalg.norm(v, axis=-1) - (A[3] + (B[3] - A[3]) * t); best = e if best is None else np.minimum(best, e)
        return best

    def ear(self, M, L, W, cup=.62, bend=.012, thick=.0032):
        """A cupped blade growing along +Z of M, hollow towards +X."""
        q = self.local(M); t = np.clip(q[..., 2] / L, 0, 1)
        w = W * (np.sin(np.pi * np.clip(.13 + .87 * t, 0, 1) ** .80) ** .62 + .02); u = q[..., 1] / w; uu = np.clip(np.abs(u), 0, 1)
        n = q[..., 0] - cup * w * uu ** 2.2 * (1.25 - .75 * t) + bend * np.sin(t * np.pi)
        out = np.maximum(np.abs(q[..., 1]) - w, 0); end = np.maximum(np.abs(q[..., 2] - L * .5) - L * .5, 0)
        return np.sqrt(n * n * .55 + out ** 2 + end ** 2) - thick * (1.35 - .5 * uu) * (1.3 - .6 * t)

    def mesh(self):
        import openvdb
        g = openvdb.FloatGrid(1.0); g.copyFromArray(self.d)
        P, T, Q = g.convertToPolygons(isovalue=0.0, adaptivity=0.0)
        me = bpy.data.meshes.new('clay'); me.from_pydata((P * self.step + self.lo).tolist(), [], T.tolist() + Q.tolist()); return me


def hare():
    """Drawn after real hares: short neck in a ruff, arched back, a thigh as big as the chest, long hind feet, short forelegs; a deep
    head with a blunt split muzzle, round cheeks and large eyes high at the sides; ears as long as the head, broad and cupped."""
    K = Kit('patinated_dark_bronze', 9)
    c = Clay((-.200, -.125, -.012), (.235, .125, .600), .0024 if SHAPE else .0019); I = Matrix()
    # trunk: rump, loins, ribs, chest, neck
    c.put(c.limb(I, [(-.084, 0, .172, .070), (-.060, 0, .206, .080), (-.026, 0, .246, .078), (.008, 0, .284, .075), (.034, 0, .314, .066), (.052, 0, .345, .053), (.064, 0, .374, .042)], .88, 4))
    c.put(c.egg(I, (.046, 0, .284), (.052, .054, .062), 40), .03)                                      # breast
    c.put(c.egg(I, (-.006, 0, .212), (.056, .056, .062), 42), .03)                                     # belly
    for i, (x, z, r) in enumerate(((.088, .342, .021), (.098, .320, .023), (.098, .296, .022))): c.put(c.egg(I, (x, 0, z), (r, r * 1.25, r * 1.15), 25), .014)   # ruff
    for s in (-1, 1):
        lead = s < 0                                                                                  # one hind leg stands ahead, the other pushes
        dx, dz = (.026, -.004) if lead else (-.012, .004)
        c.put(c.egg(I, (-.062 + dx, s * .054, .164 + dz), (.060, .038, .076), 32), .006)               # thigh
        c.put(c.egg(I, (-.030 + dx, s * .058, .126 + dz), (.034, .027, .037), -20), .012)              # knee
        hock = (-.088 + dx, s * .056, .066 + dz)
        c.put(c.limb(I, [(-.030 + dx, s * .057, .118 + dz, .0270), (-.060 + dx, s * .057, .092 + dz, .0215), (*hock, .0160)], 1, 3), .008)
        toe = (-.002 + dx, s * .056, .032)
        c.put(c.limb(I, [(hock[0] - .003, hock[1], hock[2] + .002, .0155), (hock[0] + .032, hock[1], hock[2] - .019, .0150), (toe[0], toe[1], toe[2] + .004, .0165)], 1, 3), .006)
        for j, l in ((-1.5, .010), (-.5, .017), (.5, .017), (1.5, .010)):
            c.put(c.limb(I, [(toe[0] - .004, toe[1] + j * .0075, toe[2] + .001, .0082), (toe[0] + l * 1.2, toe[1] + j * .0092, toe[2] - .004, .0074)]), .0025)
        # foreleg: heavy shoulder, elbow close to the breast, a thin forearm, a bent wrist and a soft paw
        c.put(c.egg(I, (.042, s * .050, .294), (.037, .027, .050), 25), .008)
        if lead: arm = [(.062, s * .056, .278, .0275), (.096, s * .059, .266, .0240), (.130, s * .055, .292, .0185), (.156, s * .050, .324, .0158), (.170, s * .048, .344, .0180)]
        else: arm = [(.062, s * .056, .274, .0275), (.096, s * .059, .252, .0240), (.130, s * .054, .256, .0185), (.156, s * .049, .256, .0158), (.173, s * .047, .240, .0180)]
        c.put(c.limb(I, arm, 1, 4), .012)
        A, B = Vector(arm[-2][:3]), Vector(arm[-1][:3]); d = (B - A).normalized()
        for j in (-1.5, -.5, .5, 1.5):
            p = B + d * .002 + Vector((0, j * .0072, 0)); q = B + d * (.019 - abs(j) * .003) + Vector((0, j * .0082, 0)) + Vector((0, 0, -.003))
            c.put(c.limb(I, [(*p, .0080), (*q, .0070)]), .0025)
    c.put(c.limb(I, [(-.142, 0, .180, .020), (-.160, 0, .194, .0250), (-.162, 0, .214, .0215), (-.154, 0, .230, .012)], .95, 3), .008)   # scut, turned up

    # head, in its own frame: +x to the nose, turned a little to the side
    H = move(.092, 0, .404) @ rot(z=-14) @ rot(y=12) @ Matrix.Diagonal((1.10, 1.24, 1.22, 1))
    c.put(c.egg(H, (-.008, 0, .005), (.043, .035, .039)), .022)
    c.put(c.limb(H, [(-.004, 0, .019, .0225), (.022, 0, .011, .0185), (.043, 0, .000, .0145)], .92, 3), .012)      # forehead and bridge
    c.put(c.egg(H, (.032, 0, -.010), (.027, .0195, .0200), 8), .012)
    for s in (-1, 1):
        c.put(c.egg(H, (.002, s * .0190, -.015), (.029, .0185, .024), 10), .012)                       # cheek
        c.put(c.egg(H, (.0475, s * .0075, -.0105), (.0130, .0105, .0125), 0), .004)                    # lip pad
        c.put(c.egg(H, (.012, s * .0225, .0195), (.0165, .0090, .0075), 12), .006)                     # brow
        c.cut(c.egg(H, (.0125, s * .0350, .0085), (.0125, .0090, .0105)), .003)                        # eye socket
        c.put(c.egg(H, (.0125, s * .0262, .0085), (.0132, .0062, .0114)), .0015)                       # eyelid
        c.cut(c.limb(H, [(.0560, s * .0015, -.0175, .0010), (.045, s * .0135, -.0205, .0012), (.034, s * .0190, -.0185, .0006)]), .002)   # mouth
        c.cut(c.egg(H, (.0600, s * .0042, .0005), (.0030, .0020, .0014), 0), .0015)                    # nostril
    c.put(c.egg(H, (.0565, 0, .0010), (.0050, .0068, .0048)), .003)                                    # nose
    c.cut(c.limb(H, [(.0620, 0, -.002, .0013), (.0590, 0, -.0165, .0013)]), .002)                      # split lip
    c.put(c.egg(H, (.0390, 0, -.0235), (.0130, .0095, .0070), -6), .005)                               # chin
    for s in (-1, 1):                                                                                 # ears: +X of the ear frame is its hollow side
        E = H @ move(-.026, s * .0135, .026) @ rot(x=-s * 13) @ rot(y=-34 - s * 4) @ rot(z=s * 48)
        c.put(c.limb(E, [(0, 0, -.006, .0125), (0, 0, .014, .0090)]), .010); c.put(c.ear(E, .108, .0290), .005)

    # coat: tufts that follow the body, deepest in the ruff and down the flanks; none on the face and feet
    q = c.P; al = q[..., 0] * .66 + q[..., 2] * .75; ac = q[..., 2] * .66 - q[..., 0] * .75
    tuft = np.sin(al * 150 + 2.2 * np.sin(ac * 95) + 1.7 * np.sin(q[..., 1] * 120)) * np.sin(ac * 210 + 1.6 * np.sin(al * 60) + q[..., 1] * 140)
    on = np.clip((q[..., 2] - .10) / .05, 0, 1) * np.clip((.372 - q[..., 2]) / .03, 0, 1) * np.clip((.095 - q[..., 0]) / .015, 0, 1)
    c.d = c.d - .0011 * on * tuft
    # the rock he stands on
    rough = .0045 * np.sin(q[..., 0] * 62 + 2 * np.sin(q[..., 1] * 47)) * np.sin(q[..., 1] * 71 + 1.5) + .0022 * np.sin(q[..., 0] * 173 + q[..., 2] * 90) * np.sin(q[..., 1] * 151 + 1)
    c.put(np.maximum(c.egg(I, (-.034, 0, .000), (.118, .088, .031)) - rough, -(q[..., 2] + .008)), .005)

    me = c.mesh(); o = bpy.data.objects.new('h', me); bpy.context.scene.collection.objects.link(o); Kit.select([o])
    def mod(kind, **kw):
        m = o.modifiers.new('m', kind)
        for k, v in kw.items(): setattr(m, k, v)
        bpy.ops.object.modifier_apply(modifier='m')
    mod('SMOOTH', factor=.5, iterations=3)
    mod('DECIMATE', ratio=min(1, 11200 / (len(o.data.polygons) * 2))); mod('TRIANGULATE')
    turn = move(0, 0, TOP + .024) @ rot(z=24) @ move(.030, 0, 0); me = o.data
    V = [tuple(turn @ v.co) for v in me.vertices]; F = [tuple(p.vertices) for p in me.polygons]
    U = [Kit.box_uv(p.normal, [me.vertices[i].co for i in p.vertices], 2) for p in me.polygons]
    lift = [max(0, min(1, (v.co.z - .33) * 6)) * .6 for v in me.vertices]                             # hands have rubbed the head and paws
    K.add('bronze', V, F, U, smooth=75, wear=lift); bpy.data.objects.remove(o)
    K.lathe('bronze', [(.130, 0), (.140, .006), (.137, .016), (.124, .022), (.121, .026), (.010, .028)], move(0, 0, TOP - .001) @ rot(z=24) @ Matrix.Diagonal((1.0, .82, 1, 1)), 48)
    for s in (-1, 1):
        K.lathe('bronze', [(.0094 * math.cos(a), .0072 * math.sin(a)) for a in (0, .4, .8, 1.2, 1.5)], turn @ H @ move(.0125, s * .0258, .0085) @ rot(x=-90 * s), 16, 'eye')
    K.finish(1024)


def both():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for n in ('carved_limestone_pedestal', 'patinated_dark_bronze'): bpy.ops.import_scene.gltf(filepath=os.path.join(OUT, n + '.glb'))
    for m in bpy.data.materials: m.name = m.name.split('.')[0]; m.use_backface_culling = True
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'obj_09_leaping_hare.glb'), export_format='GLB', use_selection=True, export_yup=True, export_tangents=True,
                              export_image_format='AUTO', export_image_webp_fallback=False, export_meshopt_compression_enable=True)


{'stone': stone, 'hare': hare, 'both': both}[PART]()
