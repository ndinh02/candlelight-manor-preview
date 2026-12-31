"""First-person forearm dressing: folded linen cuff, brass cufflink, wide wool coat sleeve.

`build_sleeve(side, arm_obj, bone_names)` adds skinned objects to the current scene and binds them to
the fp armature. Run standalone (Blender -b --python blender_fp_sleeve.py -- [out_dir]) to write
sleeve_right.glb and sleeve_left.glb.

All shape maths is in the model's glTF frame: fingers -Z, index side +Y, back of the right hand +X.
`a` is the angle round the arm: 0 = back of hand, 90 = index side, 180 = palm, 270 = little finger side.
"""
import math
import sys
import tempfile
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Vector

D = math.pi / 180.0
SEAM_A = 214.0 * D  # sleeve seam, palm side and slightly underneath; the atlas is cut along it
LAP_A = 222.0 * D   # where the cuff's two ends overlap
LINK_A = 236.0 * D
LINK_Z = 0.062
CUFF_Z0, CUFF_Z1 = 0.040, 0.116
MOUTH_Z, END_Z = 0.080, 0.346
WALL = 0.0042
TILE = 0.032  # metres covered by one repeat of the 256 px wool tile (1 mm twill)
ATLAS = 1024
V_SLEEVE, V_CUFF = (0.014, 0.690), (0.714, 0.996)  # below each island: a flat strip for hem edges


def g2b(p):
    return (p[0], -p[2], p[1])


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def wrap(a):
    return (a + math.pi) % (2.0 * math.pi) - math.pi


# --------------------------------------------------------------------------------------------- shape
ZS = [0.000, 0.080, 0.100, 0.150, 0.220, 0.270, 0.346]
RX = [0.0430, 0.0430, 0.0446, 0.0478, 0.0520, 0.0556, 0.0600]
RY = [0.0535, 0.0535, 0.0553, 0.0578, 0.0605, 0.0635, 0.0665]
CY = [-0.006, -0.008, -0.0105, -0.018, -0.0265, -0.032, -0.040]
S_R = 0.0545  # mean radius used to turn angles into arc length

# Soft creases: (angle deg, z, direction deg from the arm axis, half length, half width, height) in metres.
FOLDS = [
    (28, 0.158, 58, 0.050, 0.0080, 0.0075), (-6, 0.188, -46, 0.046, 0.0070, 0.0068),
    (8, 0.142, 20, 0.026, 0.0060, -0.0045), (180, 0.150, -58, 0.042, 0.0070, 0.0060),
    (58, 0.214, 38, 0.038, 0.0090, 0.0052), (-25, 0.228, 74, 0.050, 0.0100, 0.0050),
    (-48, 0.158, -66, 0.036, 0.0070, -0.0040), (95, 0.165, -55, 0.045, 0.0085, 0.0048),
    (135, 0.205, 58, 0.050, 0.0095, -0.0050), (172, 0.175, 66, 0.044, 0.0080, 0.0052),
    (190, 0.215, -52, 0.040, 0.0080, -0.0046), (160, 0.250, 80, 0.055, 0.0110, 0.0048),
    (250, 0.190, -68, 0.042, 0.0075, 0.0055), (285, 0.150, 72, 0.040, 0.0070, -0.0036),
    (300, 0.232, 50, 0.052, 0.0100, 0.0056), (40, 0.265, -74, 0.055, 0.0120, -0.0048),
    (230, 0.275, 62, 0.055, 0.0115, -0.0044), (110, 0.285, 70, 0.060, 0.0130, 0.0048),
    (335, 0.300, -60, 0.055, 0.0130, 0.0042), (0, 0.112, 84, 0.040, 0.0060, 0.0016),
    (200, 0.118, 78, 0.046, 0.0065, -0.0018), (80, 0.125, -76, 0.034, 0.0055, 0.0017),
]


def creases(a, z, table, radius, peak=2.0, widen=1.0):
    h = 0.0
    for a0, z0, th, ln, wd, amp in table:
        ds, dz = wrap(a - a0 * D) * radius, z - z0
        c, s = math.cos(th * D), math.sin(th * D)
        along, across = dz * c + ds * s, ds * c - dz * s
        across = across + 0.18 * along * along / ln  # bend, so no fold is a straight bar
        x = across / (wd * widen)
        # a crest with a shallower trough beside it reads as cloth rather than as a bump
        h = h + amp * (np.exp(-np.abs(x) ** peak) - 0.5 * np.exp(-((x - 1.8) ** 2))) * np.exp(-(along / ln) ** 4)
    return h


def fine_folds():
    rng = np.random.default_rng(7)
    return [(rng.uniform(0, 360), rng.uniform(0.10, 0.33), rng.uniform(35, 145), rng.uniform(0.012, 0.028),
             rng.uniform(0.0025, 0.0045), rng.choice([-1, 1]) * rng.uniform(0.0007, 0.0015)) for _ in range(90)]


FINE = fine_folds()


def mouth_z(a):
    return MOUTH_Z + 0.0022 * np.sin(a + 0.6) + 0.0009 * np.sin(3 * a + 2.0)


def sleeve_point(a, z, high=False):
    """Outer wool surface; returns x, y, z arrays."""
    rx, ry, cy = np.interp(z, ZS, RX), np.interp(z, ZS, RY), np.interp(z, ZS, CY)
    t = z - mouth_z(a)
    fade = smooth(0.004, 0.035, t) * (1.0 - smooth(END_Z - 0.03, END_Z, z))
    fade = fade * (1.0 - 0.3 * np.exp(-(wrap(a - 280 * D) / (50 * D)) ** 2))  # calmer outline underneath
    h = creases(a, z, FOLDS, S_R, widen=1.32) * fade
    h = h + 0.0008 * np.sin(z * 62.0 + 2.0 * np.sin(a + 1.0)) * smooth(0.02, 0.07, t)  # slack rings
    h = h + 0.0007 * (1.0 - smooth(0.011, 0.0135, t))  # turned hem stands proud
    d = wrap(a - SEAM_A) * S_R
    h = h - 0.0017 * np.exp(-(d / 0.0022) ** 2) + 0.0007 * np.exp(-((np.abs(d) - 0.0042) / 0.0022) ** 2)
    if high:
        sharp = creases(a, z, FOLDS, S_R, peak=1.2, widen=0.8) - creases(a, z, FOLDS, S_R, widen=1.32)
        h = h + 0.8 * sharp * fade + creases(a, z, FINE, S_R) * smooth(0.012, 0.03, t)
        h = h - 0.0007 * np.exp(-((t - 0.0128) / 0.0007) ** 2)  # hem stitching
        dash = 0.5 + 0.5 * np.sign(np.sin(z / 0.0040 * 2 * math.pi))
        h = h - 0.00055 * dash * np.exp(-((np.abs(d) - 0.0019) / 0.0005) ** 2)
        h = h - 0.0010 * np.exp(-(d / 0.0006) ** 2)
    return (rx + h) * np.cos(a), cy + (ry + h) * np.sin(a), z


CUFF_FOLDS = [(30, 0.062, 55, 0.016, 0.0030, 0.0011), (-15, 0.070, -50, 0.018, 0.0028, -0.0010),
              (80, 0.058, 40, 0.014, 0.0026, 0.0009), (175, 0.066, -62, 0.018, 0.0030, 0.0011),
              (205, 0.055, 48, 0.012, 0.0024, -0.0008), (290, 0.068, 58, 0.018, 0.0030, 0.0010)]


def cuff_front(a):
    d = wrap(a - LAP_A)
    return CUFF_Z0 + 0.0042 * np.exp(-(d / (7 * D)) ** 2)  # rounded corners where the ends meet


def cuff_point(a, z, high=False):
    d = wrap(a - LAP_A)
    lap = 0.0017 * smooth(-1.5 * D, 1.5 * D, d) * (1.0 - smooth(20 * D, 85 * D, d))
    t = z - cuff_front(a)
    wr = 0.00075 * np.sin(5 * a + z * 190.0) * np.sin(z * 120.0 + 2 * a + 0.7) + 0.00045 * np.sin(11 * a - z * 260.0)
    wr = wr + creases(a, z, CUFF_FOLDS, 0.037)
    h = lap + wr * smooth(0.002, 0.012, t)
    if high:
        for off in (0.0042, 0.0056):  # two rows of stitching behind the fold
            h = h - 0.00040 * np.exp(-((t - off) / 0.00045) ** 2)
        h = h + 0.00028 * np.sin(17 * a + z * 330.0) * np.sin(z * 210.0 - 7 * a) * smooth(0.006, 0.014, t)
    rx = 0.0322 + 0.05 * (z - CUFF_Z0)
    ry = 0.0412 + 0.05 * (z - CUFF_Z0)
    return (rx + h) * np.cos(a), -0.0045 + (ry + h) * np.sin(a), z


# --------------------------------------------------------------------------------------------- textures
def noise(shape, cells, seed):
    """Tileable value noise."""
    rng = np.random.default_rng(seed)
    g = rng.random((cells[0], cells[1]))
    y = np.arange(shape[0]) * cells[0] / shape[0]
    x = np.arange(shape[1]) * cells[1] / shape[1]
    y0, x0 = y.astype(int), x.astype(int)
    fy, fx = smooth(0, 1, y - y0)[:, None], smooth(0, 1, x - x0)[None, :]
    at = lambda dy, dx: g[np.ix_((y0 + dy) % cells[0], (x0 + dx) % cells[1])]
    return (at(0, 0) * (1 - fx) + at(0, 1) * fx) * (1 - fy) + (at(1, 0) * (1 - fx) + at(1, 1) * fx) * fy


def image_from(name, rgb, folder, data=False):
    h, w = rgb.shape[:2]
    img = bpy.data.images.new(name, w, h, alpha=False)
    if data:
        img.colorspace_settings.name = "Non-Color"
    rgba = np.ones((h, w, 4), np.float32)
    rgba[..., :3] = np.clip(rgb, 0, 1)
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = str(Path(folder) / f"{name}.png")
    img.file_format = "PNG"
    img.save()
    img.pack()
    return img


def wool_tile(folder):
    n = 256
    y, x = np.mgrid[0:n, 0:n]
    twill = np.sin((x + y) * 2 * math.pi / 8.0)           # 1 mm diagonal rib
    thread = np.sin((x - y) * 2 * math.pi / 4.0)
    heather = noise((n, n), (128, 128), 1) - 0.5
    fleck = smooth(0.80, 0.93, noise((n, n), (96, 96), 2))
    soft = noise((n, n), (32, 32), 3) - 0.5
    k = 1.0 + 0.24 * twill + 0.05 * thread + 0.34 * heather + 0.07 * soft
    rgb = np.array([54, 48, 44]) / 255.0 * k[..., None]
    rgb += fleck[..., None] * np.array([34, 29, 22]) / 255.0
    return image_from("coat_wool_weave", rgb, folder)


def cuff_colour(folder):
    w, h = 1024, 256  # covers the cuff's atlas island; u is shifted to the cuff's UV cut
    u = (np.arange(w) + 0.5) / w
    v = (np.arange(h) + 0.5) / h
    a = SEAM_A + u[None, :] * 2 * math.pi
    z = CUFF_Z0 + v[:, None] * (CUFF_Z1 - CUFF_Z0)
    t = z - cuff_front(a)
    weave = 0.5 * (noise((h, w), (128, 512), 4) - 0.5) + 0.5 * (noise((h, w), (64, 1024), 5) - 0.5)
    mottling = noise((h, w), (8, 32), 6) - 0.5
    k = 1.0 + 0.11 * weave + 0.09 * mottling
    for off in (0.0042, 0.0056):
        dash = 0.65 + 0.35 * np.sign(np.sin(a * 0.037 / 0.0022 * 2 * math.pi))
        k = k - 0.22 * dash * np.exp(-((t - off) / 0.0004) ** 2)
    d = wrap(a - LAP_A)
    k = k - 0.30 * np.exp(-((d + 1.8 * D) / (1.6 * D)) ** 2)          # shade under the overlapping end
    k = k - 0.14 * np.exp(-((d - 7 * D) / (0.8 * D)) ** 2)            # its stitched edge
    k = k - 0.45 * np.exp(-(((a - LINK_A) * 0.037) ** 2 + (z - LINK_Z) ** 2) / 0.0062 ** 2)  # link shadow
    k = k - 0.28 * smooth(MOUTH_Z - 0.008, MOUTH_Z + 0.006, z)        # inside the sleeve mouth
    k = k + 70.0 * creases(a, z, CUFF_FOLDS, 0.037)  # soft shading in the linen's creases
    rgb = np.array([214, 204, 182]) / 255.0 * k[..., None]
    return image_from("cuff_linen_colour", rgb, folder)


# --------------------------------------------------------------------------------------------- meshes
def cloth_weights(z):
    keys = [0.040, 0.072, 0.092, 0.112, 0.135, 0.170, 0.210, 0.255]
    cuff = [1.00, 0.90, 0.55, 0.15, 0.00, 0.00, 0.00, 0.00]
    upper = [0.00, 0.00, 0.00, 0.00, 0.00, 0.40, 0.78, 1.00]
    c, s = float(np.interp(z, keys, cuff)), float(np.interp(z, keys, upper))
    return {"cuff_linen": c, "forearm_twist": max(0.0, 1.0 - c - s), "sleeve_upper": s}


class Part:
    """Verts in glTF space plus faces carrying their own UVs, so UV cuts never split the surface."""

    def __init__(self, side):
        self.side, self.co, self.shade, self.faces = side, [], [], []

    def ring(self, pts, shade=1.0):
        pts, start = list(pts), len(self.co)
        shades = np.broadcast_to(shade, (len(pts),))
        for p, s in zip(pts, shades):
            self.co.append(tuple(float(c) for c in p))
            self.shade.append(float(s))
        return list(range(start, start + len(pts)))

    def bridge(self, r0, r1, uv0=None, uv1=None, mat=0):
        """r0 is nearer the hand than r1. uv rows have one more entry than the ring (the cut)."""
        n = len(r0)
        for i in range(n):
            j = (i + 1) % n
            q = [r0[i], r0[j], r1[j], r1[i]]
            uv = None if uv0 is None else [uv0[0][i], uv0[0][i + 1], uv1[0][i + 1], uv1[0][i]]
            uv2 = None if uv0 is None else [uv0[1][i], uv0[1][i + 1], uv1[1][i + 1], uv1[1][i]]
            self.faces.append((q, uv, uv2, mat))

    def fan(self, ring, centre, mat, toward_hand):
        c = self.ring([centre], self.shade[ring[0]])[0]
        n = len(ring)
        for i in range(n):
            j = (i + 1) % n
            tri = [c, ring[j], ring[i]] if toward_hand else [c, ring[i], ring[j]]
            self.faces.append((tri, None, None, mat))

    def make(self, name, mats, arm_obj, bone_names, weights):
        me = bpy.data.meshes.new(name)
        co = [g2b((self.side * p[0], p[1], p[2])) for p in self.co]
        order = (lambda x: x) if self.side > 0 else (lambda x: x[::-1])  # mirroring flips the winding
        me.from_pydata(co, [], [order(f[0]) for f in self.faces])
        me.update()
        uv0, uv1 = me.uv_layers.new(name="UVMap"), me.uv_layers.new(name="Weave")
        for poly, (_, a, b, mat) in zip(me.polygons, self.faces):
            poly.material_index, poly.use_smooth = mat, True
            for k, li in enumerate(poly.loop_indices):
                uv0.data[li].uv = order(a)[k] if a else (0.0, 0.0)
                uv1.data[li].uv = order(b)[k] if b else (0.0, 0.0)
        col = me.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
        for i, s in enumerate(self.shade):
            col.data[i].color = (s, s, s, 1.0)
        me.color_attributes.active_color_index = 0
        for m in mats:
            me.materials.append(m)
        obj = bpy.data.objects.new(name, me)
        bpy.context.collection.objects.link(obj)
        for bn in bone_names:
            obj.vertex_groups.new(name=bn)
        for i, p in enumerate(self.co):
            for bn, w in weights(p[2]).items():
                if w > 1e-3:
                    obj.vertex_groups[bn].add([i], w, "REPLACE")
        obj.parent = arm_obj
        obj.modifiers.new("Armature", "ARMATURE").object = arm_obj
        return obj


def angles(n, extra=()):
    """n angles from the cut at SEAM_A, with loops concentrated at the given offsets."""
    base = [k * 2 * math.pi / n for k in range(n)]
    for e in extra:
        e %= 2 * math.pi
        base = [b for b in base if abs(wrap(b - e)) > 1.6 * D or b == 0.0] + [e]
    off = np.array(sorted(set(round(b, 6) for b in base)))
    return SEAM_A + off, np.append(off, 2 * math.pi) / (2 * math.pi)


def uv_rows(u, v, z_tile, circ):
    return ([(float(x), float(v)) for x in u], [(float(x) * circ / TILE, float(z_tile) / TILE) for x in u])


def build_sleeve_part(side):
    p = Part(side)
    a, u = angles(48, extra=[d / S_R for d in (-0.0050, -0.0022, 0.0022, 0.0050)])
    mz = mouth_z(a)
    ts = np.array([0, 0.004, 0.009, 0.0125, 0.017, 0.025, 0.034, 0.043, 0.052, 0.061, 0.070, 0.079, 0.087, 0.095,
                   0.103, 0.1085, 0.115, 0.1215, 0.128, 0.1345, 0.141, 0.148, 0.156, 0.165, 0.175, 0.186, 0.198, 0.211, 0.226,
                   0.243, END_Z - MOUTH_Z])
    seam = np.exp(-(wrap(a - SEAM_A) * S_R / 0.0016) ** 2)
    mottle = lambda z: 1.0 + 0.07 * np.sin(3 * a + z * 41.0) * np.sin(z * 67.0 - 2 * a + 1.0)
    rows = []
    for t in ts:
        z = mz + t * (END_Z - mz) / (END_Z - MOUTH_Z)
        fold = creases(a, z, FOLDS, S_R) * smooth(0.004, 0.035, z - mz)
        # vertex shade: dark seam, shaded troughs, rubbed crests
        shade = mottle(z) * (1.0 - 0.55 * seam) * np.clip(1.0 + 75.0 * fold, 0.52, 1.45)
        ring = p.ring(zip(*sleeve_point(a, z)), shade)
        v = V_SLEEVE[0] + (V_SLEEVE[1] - V_SLEEVE[0]) * t / ts[-1]
        rows.append((ring, uv_rows(u, v, MOUTH_Z + t, 2 * math.pi * S_R)))
    for (r0, t0), (r1, t1) in zip(rows, rows[1:]):
        p.bridge(r0, r1, t0, t1)

    # rounded hem edge, then the dark inside of the sleeve
    x, y, _ = sleeve_point(a, mz)
    cy = float(np.interp(MOUTH_Z, ZS, CY))
    radial = np.stack([x, y - cy], 1)
    radial /= np.linalg.norm(radial, axis=1)[:, None]

    def offset(depth, dz, shade):
        return p.ring([(x[i] - radial[i, 0] * depth, y[i] - radial[i, 1] * depth, mz[i] + dz) for i in range(len(a))], shade)

    lip = [offset(0.0010, -0.0017, 1.18), offset(0.0031, -0.0015, 1.05), offset(WALL, 0.0004, 0.75)]
    prev = rows[0][0]
    for k, ring in enumerate(lip):
        z_tile = MOUTH_Z - 0.0018 * k
        p.bridge(ring, prev, uv_rows(u, 0.009 - 0.003 * k, z_tile - 0.0018, 2 * math.pi * S_R),
                 uv_rows(u, 0.012 - 0.003 * k, z_tile, 2 * math.pi * S_R))
        prev = ring

    inner = [prev]
    for z in (0.098, 0.116, 0.138, 0.158, 0.178, 0.205):
        zz = np.full(len(a), z)
        x, y, _ = sleeve_point(a, zz)
        cy = float(np.interp(z, ZS, CY))
        radius = np.hypot(x, y - cy)
        smooth_r = 1.0 / np.hypot(np.cos(a) / np.interp(z, ZS, RX), np.sin(a) / np.interp(z, ZS, RY))
        want = np.minimum(radius, smooth_r) - WALL - 0.0022
        if z <= CUFF_Z1:  # never inside the cuff, even where a fold dips towards it
            cx, cf, _ = cuff_point(a, zz)
            ca = np.arctan2(cf - cy, cx)
            order = np.argsort(ca)
            want = np.maximum(want, np.interp(np.arctan2(y - cy, x), ca[order], np.hypot(cx, cf - cy)[order],
                                              period=2 * math.pi) + 0.0009)
        k = want / radius
        inner.append(p.ring(zip(x * k, cy + (y - cy) * k, zz)))
    for r0, r1 in zip(inner, inner[1:]):
        p.bridge(r1, r0, mat=1)  # reversed: faces the arm
    p.fan(inner[-1], (0.0, float(np.interp(0.205, ZS, CY)), 0.207), 1, toward_hand=True)

    p.fan(rows[-1][0], (0.0, float(np.interp(END_Z, ZS, CY)), END_Z + 0.012), 1, toward_hand=False)
    return p


def build_cuff_part(side):
    p = Part(side)
    a, u = angles(40, extra=[LAP_A - SEAM_A + d * D for d in (-1.8, 1.8, 8.0)] + [LAP_A - SEAM_A - 8 * D])
    zf = cuff_front(a)
    ts = np.array([0, 0.0025, 0.0045, 0.0065, 0.011, 0.017, 0.023, 0.030, 0.037, 0.046, 0.058, CUFF_Z1 - CUFF_Z0])
    rows = []
    for t in ts:
        z = zf + t * (CUFF_Z1 - zf) / (CUFF_Z1 - CUFF_Z0)
        v = V_CUFF[0] + (V_CUFF[1] - V_CUFF[0]) * t / ts[-1]
        rows.append((p.ring(zip(*cuff_point(a, z))), uv_rows(u, v, z[0], 1.0)))
    for (r0, t0), (r1, t1) in zip(rows, rows[1:]):
        p.bridge(r0, r1, t0, t1)

    x, y, _ = cuff_point(a, zf)

    def offset(depth, z, shade):
        rad = np.stack([x, y + 0.0045], 1)
        rad /= np.linalg.norm(rad, axis=1)[:, None]
        return p.ring([(x[i] - rad[i, 0] * depth, y[i] - rad[i, 1] * depth, z[i]) for i in range(len(a))], shade)

    # folded edge, inner face, and a shaded end well inside the sleeve
    lip = [offset(0.0007, zf - 0.0012, 1.0), offset(0.0019, zf - 0.0012, 0.95), offset(0.0028, zf + 0.0006, 0.8),
           offset(0.0031, zf + 0.018, 0.5), offset(0.0033, zf + 0.045, 0.22)]
    prev = rows[0][0]
    for k, ring in enumerate(lip):
        p.bridge(ring, prev, uv_rows(u, 0.710 - 0.002 * k, 0, 1.0), uv_rows(u, 0.712 - 0.002 * k, 0, 1.0))
        prev = ring
    return p


def build_link_part(side):
    """Oval cufflink: rolled rim, sunk field, low central boss."""
    p = Part(side)
    pos = np.array([float(c) for c in cuff_point(LINK_A, LINK_Z)])
    n = np.array([math.cos(LINK_A) / 0.0333, math.sin(LINK_A) / 0.0423, 0.0])
    n /= np.linalg.norm(n)
    ez = np.array([0.0, 0.0, 1.0])
    eu = np.cross(n, ez)
    rings = []
    for scale, lift in ((0.86, -0.0010), (1.0, 0.0010), (0.86, 0.0024), (0.66, 0.0016), (0.36, 0.0027)):
        rings.append(p.ring([pos + n * lift + ez * math.cos(k * math.tau / 16) * 0.0062 * scale
                             + eu * math.sin(k * math.tau / 16) * 0.0047 * scale for k in range(16)]))
    for r0, r1 in zip(rings, rings[1:]):
        p.bridge(r0, r1)
    p.fan(rings[-1], tuple(pos + n * 0.0031), 0, toward_hand=False)
    return p


# --------------------------------------------------------------------------------------------- materials
def material(name, colour=(1, 1, 1), rough=0.9, metal=0.0, base=None, base_uv="UVMap", vcol=False, normal=None, orm=None):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*colour, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal

    def tex(img, uv):
        t, m = nt.nodes.new("ShaderNodeTexImage"), nt.nodes.new("ShaderNodeUVMap")
        t.image, m.uv_map = img, uv
        nt.links.new(m.outputs["UV"], t.inputs["Vector"])
        return t

    if base:
        out = tex(base, base_uv).outputs["Color"]
        if vcol:
            attr, mix = nt.nodes.new("ShaderNodeVertexColor"), nt.nodes.new("ShaderNodeMix")
            attr.layer_name = "Col"
            mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
            mix.inputs[0].default_value = 1.0
            nt.links.new(out, mix.inputs[6])
            nt.links.new(attr.outputs["Color"], mix.inputs[7])
            out = mix.outputs[2]
        nt.links.new(out, bsdf.inputs["Base Color"])
    if normal:
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.uv_map = "UVMap"
        nt.links.new(tex(normal, "UVMap").outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    if orm:
        t = tex(orm, "UVMap")
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(t.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
        group = bpy.data.node_groups.get("glTF Material Output")
        if group is None:  # the exporter reads occlusion from this node group
            group = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
            group.interface.new_socket("Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
        g = nt.nodes.new("ShaderNodeGroup")
        g.node_tree = group
        nt.links.new(sep.outputs["Red"], g.inputs["Occlusion"])
    return mat


# --------------------------------------------------------------------------------------------- bake
def high_mesh(name, point, front, z1):
    """Dense copy of a surface with the same atlas layout, detail included."""
    na, nz = 720, 560
    off = np.linspace(0, 2 * math.pi, na + 1)
    t = np.linspace(0, 1, nz)[:, None]
    z = front(SEAM_A + off) * (1 - t) + z1 * t
    a = np.broadcast_to(SEAM_A + off, z.shape)
    x, y, z = point(a, z, high=True)
    co = np.stack([x, -z, y], -1).reshape(-1, 3)
    idx = np.arange(na * nz + nz).reshape(nz, na + 1)
    faces = np.stack([idx[:-1, :-1], idx[:-1, 1:], idx[1:, 1:], idx[1:, :-1]], -1).reshape(-1, 4)
    me = bpy.data.meshes.new(name)
    me.from_pydata(co.tolist(), [], faces.tolist())
    me.polygons.foreach_set("use_smooth", np.ones(len(faces), bool))
    obj = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(obj)
    return obj


def bake(pairs):
    """Normal and AO of the dense surfaces into one 1024 atlas on the game meshes."""
    scene = bpy.context.scene
    was = scene.render.engine
    hidden = {o: o.hide_render for o in scene.objects}
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 24
    if scene.world is None:
        scene.world = bpy.data.worlds.new("w")
    scene.world.light_settings.distance = 0.035
    out = {}
    mat = bpy.data.materials.new("bake_target")
    mat.use_nodes = True
    node = mat.node_tree.nodes.new("ShaderNodeTexImage")
    mat.node_tree.nodes.active = node
    for kind, fill in (("NORMAL", (0.5, 0.5, 1.0, 1.0)), ("AO", (1.0, 1.0, 1.0, 1.0))):
        img = bpy.data.images.new(f"bake_{kind}", ATLAS, ATLAS, alpha=False)
        img.colorspace_settings.name = "Non-Color"
        img.pixels.foreach_set(np.tile(np.array(fill, np.float32), ATLAS * ATLAS))
        node.image = img
        for low, high in pairs:
            tmp = low.copy()  # first material slot only: just the outer cloth owns atlas space
            tmp.data = low.data.copy()
            scene.collection.objects.link(tmp)
            tmp.modifiers.clear()
            bm = bmesh.new()
            bm.from_mesh(tmp.data)
            layer = bm.loops.layers.uv["UVMap"]
            islands = (V_SLEEVE[0], V_CUFF[0])
            drop = [f for f in bm.faces if f.material_index != 0
                    or min(abs(min(l[layer].uv.y for l in f.loops) - v) if max(l[layer].uv.y for l in f.loops) < v + 1e-5
                           else 1.0 for v in islands) < 0.011]  # the hem-edge strips are not baked
            bmesh.ops.delete(bm, geom=drop, context="FACES")
            bm.to_mesh(tmp.data)
            bm.free()
            tmp.data.uv_layers.active = tmp.data.uv_layers["UVMap"]
            tmp.data.materials.clear()
            tmp.data.materials.append(mat)
            for o in scene.objects:
                o.hide_render = o not in (tmp, high)
                o.select_set(False)
            high.select_set(True)
            tmp.select_set(True)
            bpy.context.view_layer.objects.active = tmp
            bpy.ops.object.bake(type=kind, use_selected_to_active=True, cage_extrusion=0.006, max_ray_distance=0.014,
                                margin=6, use_clear=False)
            bpy.data.objects.remove(tmp)
        px = np.empty(ATLAS * ATLAS * 4, np.float32)
        img.pixels.foreach_get(px)
        out[kind] = px.reshape(ATLAS, ATLAS, 4)[..., :3].copy()
        bpy.data.images.remove(img)
    for o, h in hidden.items():
        o.hide_render = h
    scene.render.engine = was
    bpy.data.materials.remove(mat)
    return out


# --------------------------------------------------------------------------------------------- build
def build_sleeve(side, arm_obj, bone_names):
    """Returns [LinenCuff, WoolSleeve, Cufflink]; side is +1/'right' or -1/'left'."""
    side = {"right": 1.0, "left": -1.0}.get(side, side)
    side = 1.0 if side > 0 else -1.0
    folder = tempfile.mkdtemp(prefix="fp_sleeve_")
    blank = [bpy.data.materials.new("tmp0"), bpy.data.materials.new("tmp1")]

    def make(builder, hand, name, mats, weights=cloth_weights):
        return builder(hand).make(name, mats, arm_obj, bone_names, weights)

    # bake on the right hand's shapes; the left mirrors them and keeps the same atlas
    cuff, sleeve = make(build_cuff_part, 1.0, "LinenCuff", blank), make(build_sleeve_part, 1.0, "WoolSleeve", blank)
    highs = [high_mesh("hi_cuff", cuff_point, cuff_front, CUFF_Z1),
             high_mesh("hi_sleeve", sleeve_point, mouth_z, END_Z)]
    baked = bake([(cuff, highs[0]), (sleeve, highs[1])])
    for o in highs + [cuff, sleeve]:
        bpy.data.objects.remove(o)
    for m in blank:
        bpy.data.materials.remove(m)

    ao = np.clip(baked["AO"][..., 0], 0, 1)
    orm = np.stack([ao, np.full_like(ao, 0.92), np.zeros_like(ao)], -1)
    normal = image_from("cloth_atlas_normal", baked["NORMAL"], folder, data=True)
    orm_img = image_from("cloth_atlas_orm", orm, folder, data=True)

    linen = material("cuff_linen", base=cuff_colour(folder), base_uv="CuffUV", vcol=True, normal=normal, orm=orm_img)
    wool = material("coat_wool", base=wool_tile(folder), base_uv="Weave", vcol=True, normal=normal, orm=orm_img)
    lining = material("coat_wool_lining", colour=(0.006, 0.005, 0.0045), rough=1.0)
    next(n for n in lining.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Specular IOR Level"].default_value = 0.0
    brass = material("hardware_brass", colour=(0.42, 0.27, 0.09), rough=0.34, metal=1.0)

    cuff = make(build_cuff_part, side, "LinenCuff", [linen])
    # the cuff's colour map covers only its own island, so it gets its own coordinates in place of the weave
    weave, atlas = cuff.data.uv_layers["Weave"], cuff.data.uv_layers["UVMap"]
    weave.name = "CuffUV"
    for i, d in enumerate(atlas.data):
        weave.data[i].uv = (d.uv.x, max(0.01, (d.uv.y - V_CUFF[0]) / (V_CUFF[1] - V_CUFF[0])))
    sleeve = make(build_sleeve_part, side, "WoolSleeve", [wool, lining])
    link = make(build_link_part, side, "Cufflink", [brass], lambda z: cloth_weights(LINK_Z))
    return [cuff, sleeve, link]


def export(path, objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=str(path), export_format="GLB", use_selection=True, export_yup=True, export_apply=False,
        export_texcoords=True, export_normals=True, export_tangents=True, export_skins=True,
        export_all_influences=False, export_materials="EXPORT", export_image_format="JPEG",
        export_image_quality=82,
    )


def main():
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from blender_build_fp_hands import SCRATCH, compute_bones, make_armature

    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = Path(argv[0]) if argv else SCRATCH / "fp_sleeve"
    out.mkdir(parents=True, exist_ok=True)
    for side, label in ((1.0, "right"), (-1.0, "left")):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        defs, world, tdir = compute_bones(side)
        arm = make_armature("FpHandArmature", defs, world, side, tdir)
        objs = build_sleeve(side, arm, [d[0] for d in defs])
        tris = {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs}
        # signed volume of the closed-ish shells is positive when normals face out
        vol = 0.0
        link = objs[2].data
        centre = sum((v.co for v in link.vertices), Vector()) / len(link.vertices)
        for poly in link.polygons:
            vs = [link.vertices[i].co - centre for i in poly.vertices]
            vol += sum(vs[0].dot(vs[k].cross(vs[k + 1])) for k in range(1, len(vs) - 1))
        sl = objs[1].data
        outer = [p for p in sl.polygons if p.material_index == 0 and -p.center.y > 0.12]
        facing = np.mean([p.normal.x * p.center.x + p.normal.z * (p.center.z + 0.02) > 0 for p in outer])
        export(out / f"sleeve_{label}.glb", [arm] + objs)
        size = (out / f"sleeve_{label}.glb").stat().st_size
        print(f"[SLEEVE] {label} tris={tris} total={sum(tris.values())} link_volume_sign={'+' if vol > 0 else '-'} "
              f"outer_facing_out={facing:.3f} bytes={size}")


if __name__ == "__main__":
    main()
