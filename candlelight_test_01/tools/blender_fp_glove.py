"""First-person riding glove, bare wrist strip and snap button, built from sheet 07 and the fp bones.

    build_glove(side, arm_obj, bone_names) -> [GloveLeather, BareWrist, GloveSnap]   (skinned to arm_obj)
    Blender -b --python-exit-code 1 --python tools/blender_fp_glove.py               (writes both GLBs)

All shape work is in the glTF frame of the rig (fingers -Z, thumb -X/+Y, back of the right hand +X).
Sheet coordinates are "crop pixels": the dorsal and palm views enlarged 4x, so one table of landmarks
drives the relief, the colour and the outline. Left hand = right hand mirrored in X, same UVs and atlas.
"""
import math
import os
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import blender_build_fp_hands as base  # noqa: E402  (bones only)

ROOT = Path(__file__).resolve().parent.parent
SHEET = ROOT / "sheets" / "07_gloved_hands_revolver_turnaround.jpg"
CACHE = base.SCRATCH / "fp_glove_cache"
OUT = base.SCRATCH / "fp_glove"
SIZE = 2048
GLOVE_TRIS = 12500
VOXEL = 0.0007
PX = 0.000192  # metres per crop pixel

FINGERS = base.FINGERS
LEN = base.LENGTHS


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def gauss(x, w):
    return np.exp(-((x / w) ** 2))


# --- bones (right hand, glTF) ------------------------------------------------------------------------------------------
_, WORLD, TDIR = base.compute_bones(1.0)
W = {k: np.array(v) for k, v in WORLD.items()}
TDIR = np.array(TDIR)

# finger: tube centre Y, half width (Y, limited so neighbours stay apart), half thickness (X)
TUBE = {"index": (0.0318, 0.0102, 0.0112), "middle": (0.0108, 0.0100, 0.0114),
        "ring": (-0.0102, 0.0098, 0.0109), "pinky": (-0.0300, 0.0090, 0.0099)}


def chain(f):
    """Joint points [mcp, pip, dip, tip] of a digit."""
    a, b, c = W[f + "_01"], W[f + "_02"], W[f + "_03"]
    d = TDIR if f == "thumb" else np.array((0.0, 0.0, -1.0))
    return [a, b, c, c + d * (LEN[f][2] + 0.002)]


# --- sheet landmarks (crop pixels) -------------------------------------------------------------------------------------
# per digit: centre line from tip back to knuckle, half width
LINES = {
    "dorsal": {
        "pinky": ([(275, 88), (450, 98), (590, 122), (690, 130)], 42),
        "ring": ([(108, 192), (300, 190), (520, 205), (655, 207)], 48),
        "middle": ([(40, 322), (250, 318), (500, 320), (632, 315)], 53),
        "index": ([(94, 478), (300, 468), (520, 455), (630, 447)], 56),
        "thumb": ([(446, 692), (560, 635), (720, 585), (930, 530)], 58),
    },
    "palm": {
        "index": ([(103, 1080), (300, 1072), (430, 1064), (620, 1075)], 50),
        "middle": ([(40, 1250), (250, 1238), (480, 1228), (620, 1228)], 55),
        "ring": ([(97, 1395), (300, 1380), (480, 1365), (640, 1350)], 50),
        "pinky": ([(266, 1515), (420, 1488), (540, 1455), (680, 1440)], 44),
        "thumb": ([(508, 818), (640, 895), (800, 950), (975, 1110)], 62),
    },
}
# (model Y, model Z) -> crop pixel, for the palm / back of hand (thin plate spline)
PALM_Y = [0.031, 0.0105, -0.010, -0.029, 0.036, -0.040, 0.043, -0.040, 0.022, 0.000, -0.022]
PALM_Z = [-0.090, -0.095, -0.091, -0.082, 0.014, 0.014, -0.045, -0.045, -0.024, -0.045, 0.000]
PALM_PX = {
    "dorsal": [(630, 447), (632, 315), (655, 207), (690, 130), (1192, 522), (1185, 128), (880, 535), (890, 122),
               (950, 505), (875, 315), (1133, 170)],
    "palm": [(620, 1075), (620, 1228), (640, 1350), (680, 1440), (1198, 1045), (1182, 1420), (930, 1030), (900, 1442),
             (975, 1110), (900, 1240), (1120, 1370)],
}


def tps_fit(src, dst):
    n = len(src)
    d = np.linalg.norm(src[:, None] - src[None], axis=2)
    k = d * d * np.log(d + 1e-9) + np.eye(n) * 2e-5
    p = np.c_[np.ones(n), src]
    a = np.block([[k, p], [p.T, np.zeros((3, 3))]])
    coef = np.linalg.solve(a, np.r_[dst, np.zeros((3, 2))])
    return src, coef


def tps_eval(model, q):
    src, coef = model
    d = np.linalg.norm(q[:, None] - src[None], axis=2)
    return (d * d * np.log(d + 1e-9)) @ coef[:len(src)] + np.c_[np.ones(len(q)), q] @ coef[len(src):]


_SRC = np.c_[PALM_Y, PALM_Z] * 20.0
TPS = {v: tps_fit(_SRC, np.array(PALM_PX[v], float)) for v in PALM_PX}


def digit_coords(P, f):
    """s = metres along the digit from its knuckle, t = lateral offset in half widths, r = 3D distance in radii."""
    pts = chain(f)
    a, tip = pts[0].copy(), pts[3]
    if f == "thumb":
        hy, hx = 0.0140, 0.0140
    else:
        cy, hy, hx = TUBE[f]
        a = np.array((a[0], cy, a[2]))
        tip = np.array((tip[0], cy, tip[2]))
    d = tip - a
    length = np.linalg.norm(d)
    d /= length
    rel = P - a
    s = rel @ d
    side = np.cross(np.array((1.0, 0.0, 0.0)), d)  # in the YZ plane, towards +Y for a finger
    side /= np.linalg.norm(side)
    if side[1] < 0:
        side = -side
    t = (rel @ side) / hy
    near = rel - np.clip(s, -0.012, length)[:, None] * d
    up = np.array((1.0, 0.0, 0.0)) - d * d[0]
    up /= np.linalg.norm(up)
    r = np.sqrt(((near @ side) / hy) ** 2 + ((near @ up) / hx) ** 2 + ((near @ d) / hy) ** 2)
    return s, t, r, length + 0.007


def warp(P, view):
    """Model points (N,3) -> crop pixels (N,2) on the dorsal or palm view."""
    out = tps_eval(TPS[view], P[:, 1:] * 20.0)
    best = np.full(len(P), 1e9)
    col = out.copy()
    mix = np.zeros(len(P))
    for f, (pts, hw) in LINES[view].items():
        s, t, r, length = digit_coords(P, f)
        line = np.array(pts, float)[::-1]  # knuckle -> tip
        seg = np.linalg.norm(np.diff(line, axis=0), axis=1)
        cum = np.r_[0, np.cumsum(seg)]
        u = np.clip(s / length, -0.3, 1.0) * cum[-1]
        i = np.clip(np.searchsorted(cum, u, side="right") - 1, 0, len(seg) - 1)
        dirs = (line[i + 1] - line[i]) / seg[i][:, None]
        c = line[i] + dirs * (u - cum[i])[:, None]
        nrm = np.c_[-dirs[:, 1], dirs[:, 0]]
        want = 1.0 if view == "dorsal" else -1.0  # +Y of the model is image-down on the back, image-up on the palm
        nrm *= np.where(nrm[:, 1] * want < 0, -1.0, 1.0)[:, None]
        q = c + nrm * (np.clip(t, -1.15, 1.15) * hw * 0.9)[:, None]
        lo, hi = (0.012, 0.040) if f == "thumb" else (-0.006, 0.012)
        m = smooth(lo, hi, s) * (1.0 - smooth(1.25, 1.8, r))
        upd = (r < best) & (m > 0)
        best[upd], col[upd], mix[upd] = r[upd], q[upd], m[upd]
    return out + (col - out) * mix[:, None]


# --- the sheet ---------------------------------------------------------------------------------------------------------
def load_pixels(path):
    im = bpy.data.images.load(str(path), check_existing=False)
    w, h = im.size
    a = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(a)
    bpy.data.images.remove(im)
    return a.reshape(h, w, 4)[::-1, :, :3].copy()  # sRGB values, row 0 = top


def blur(a, r):
    for axis in (0, 1):
        for _ in range(2):
            pad = [(0, 0)] * a.ndim
            pad[axis] = (r + 1, r)
            c = np.cumsum(np.pad(a, pad, mode="edge"), axis=axis, dtype=np.float64)
            n = c.shape[axis]
            a = ((np.take(c, range(2 * r + 1, n), axis) - np.take(c, range(0, n - 2 * r - 1), axis)) / (2 * r + 1)).astype(np.float32)
    return a


def crop_views():
    """Both views enlarged to crop pixels (1400 x 1580), background and cuff replaced by the nearest leather."""
    s = load_pixels(SHEET)
    canvas = np.ones((1580, 1400, 3), np.float32)
    for top, y0, h in ((90, 0, 780), (298, 780, 800)):
        part = s[top:top + h // 4, 75:425]
        ys = np.clip((np.arange(h) + 0.5) / 4 - 0.5, 0, part.shape[0] - 1)
        xs = np.clip((np.arange(1400) + 0.5) / 4 - 0.5, 0, part.shape[1] - 1)
        y1, x1 = np.floor(ys).astype(int), np.floor(xs).astype(int)
        y2, x2 = np.minimum(y1 + 1, part.shape[0] - 1), np.minimum(x1 + 1, part.shape[1] - 1)
        fy, fx = (ys - y1)[:, None, None], (xs - x1)[None, :, None]
        canvas[y0:y0 + h] = (part[y1][:, x1] * (1 - fy) * (1 - fx) + part[y1][:, x2] * (1 - fy) * fx
                             + part[y2][:, x1] * fy * (1 - fx) + part[y2][:, x2] * fy * fx)
    lum = canvas @ np.array((0.299, 0.587, 0.114), np.float32)
    mask = blur((lum < 0.72).astype(np.float32), 2) > 0.5
    mask[:, 1196:] = False
    inner = blur(mask.astype(np.float32), 5) > 0.93  # drop the drawn outline
    holes = [(693, 112), (655, 205), (628, 315), (628, 447)]
    yy, xx = np.mgrid[0:1580, 0:1400]
    for hx, hy in holes:
        inner |= ((xx - hx) / 36) ** 2 + ((yy - hy) / 19) ** 2 < 1
    filled, valid = canvas * inner[..., None], inner.astype(np.float32)
    for r in (3, 6, 12, 24, 60, 160):
        fb, vb = blur(filled, r), blur(valid, r)
        new = (valid < 0.5) & (vb > 0.02)
        filled[new] = fb[new] / vb[new][:, None]
        valid[new] = 1.0
    low = blur(filled @ np.array((0.299, 0.587, 0.114), np.float32), 40)
    return filled * ((low.mean() / np.maximum(low, 0.05)) ** 0.4)[..., None]  # soften the painted highlights


def sample(img, q):
    h, w = img.shape[:2]
    x = np.clip(q[:, 0], 0, w - 1.001)
    y = np.clip(q[:, 1], 0, h - 1.001)
    x0, y0 = x.astype(int), y.astype(int)
    fx, fy = (x - x0)[:, None], (y - y0)[:, None]
    a = img if img.ndim == 3 else img[..., None]
    return (a[y0, x0] * (1 - fx) * (1 - fy) + a[y0, x0 + 1] * fx * (1 - fy)
            + a[y0 + 1, x0] * (1 - fx) * fy + a[y0 + 1, x0 + 1] * fx * fy)


# --- features drawn in crop pixels -------------------------------------------------------------------------------------
HOLES = [(693, 112), (655, 205), (628, 315), (628, 447)]
PINTUCKS = [((742, 160), (990, 216)), ((702, 268), (978, 287)), ((708, 402), (990, 355))]
PALM_SEAMS = [  # polylines of the raised palm pads and the thumb gusset
    [(545, 1055), (640, 1045), (690, 1190), (740, 1420), (690, 1500), (640, 1480), (540, 1200), (545, 1055)],
    [(700, 1040), (690, 1120), (740, 1180), (860, 1215), (990, 1190), (1070, 1110), (1085, 1030)],
    [(780, 1360), (870, 1265), (1040, 1262), (1070, 1300), (1065, 1430), (820, 1470), (780, 1420), (780, 1360)],
]
FLAP = [(1085, 118), (1185, 112), (1192, 300), (1150, 320), (1095, 300), (1075, 190), (1085, 118)]
BUTTON = (1133, 170)


def line_dist(q, pts):
    best = np.full(len(q), 1e9)
    for a, b in zip(pts[:-1], pts[1:]):
        a, ab = np.array(a, float), np.array(b, float) - a
        t = np.clip((q - a) @ ab / (ab @ ab), 0, 1)
        best = np.minimum(best, np.linalg.norm(q - a - t[:, None] * ab, axis=1))
    return best


def hole_radius(q):
    return np.min([np.hypot((q[:, 0] - x) / 33.0, (q[:, 1] - y) / 17.0) for x, y in HOLES], axis=0)


def inside(q, poly):
    res = np.zeros(len(q), bool)
    for (x1, y1), (x2, y2) in zip(poly[:-1], poly[1:]):
        if y1 != y2:
            res ^= ((q[:, 1] > y1) != (q[:, 1] > y2)) & (q[:, 0] < x1 + (q[:, 1] - y1) * (x2 - x1) / (y2 - y1))
    return res


# --- high poly ---------------------------------------------------------------------------------------------------------
def loft(verts, faces, centres, radii_a, radii_b, axis_a, axis_b, n=40, power=2.0):
    """Closed tube of superellipse rings; both ends capped with a centre vertex."""
    base_i = len(verts)
    ang = np.linspace(0, 2 * math.pi, n, endpoint=False)
    ca, sa = np.cos(ang), np.sin(ang)
    ca = np.sign(ca) * np.abs(ca) ** (2 / power)
    sa = np.sign(sa) * np.abs(sa) ** (2 / power)
    for c, ra, rb in zip(centres, radii_a, radii_b):
        verts.extend(c + np.outer(ca * ra, axis_a) + np.outer(sa * rb, axis_b))
    m = len(centres)
    for i in range(m - 1):
        for j in range(n):
            a, b = base_i + i * n + j, base_i + i * n + (j + 1) % n
            faces.append((a, b, b + n, a + n))
    c0, c1 = len(verts), len(verts) + 1
    verts.append(centres[0])
    verts.append(centres[-1])
    for j in range(n):
        faces.append((c0, base_i + (j + 1) % n, base_i + j))
        faces.append((c1, base_i + (m - 1) * n + j, base_i + (m - 1) * n + (j + 1) % n))


def rounded(length, start, cap):
    """Stations from `start` to the tip with a half-round end; returns s and the radius factor."""
    s = np.r_[np.linspace(start, length - cap, 46), length - cap + cap * np.sin(np.linspace(0.12, 1.52, 14))]
    k = np.sqrt(np.clip(1 - (np.clip(s - (length - cap), 0, None) / cap) ** 2, 0.004, 1))
    return s, k


def hand_solid():
    V, F = [], []
    X, Y, Z = np.eye(3)
    for f in FINGERS:
        cy, hy, hx = TUBE[f]
        l0, l1, l2 = LEN[f]
        root = W[f + "_01"]
        length = l0 + l1 + l2 + 0.009
        s, k = rounded(length, -0.022, hy * 1.05)
        pad = 1 - 0.07 * gauss(s - l0, 0.0032) - 0.06 * gauss(s - l0 - l1, 0.0030)  # padded phalanges, pinched joints
        taper = np.interp(s, [0, l0, l0 + l1, length], [1.04, 1.0, 0.95, 0.89])
        centres = np.c_[np.full(len(s), root[0]), np.full(len(s), cy), root[2] - s]
        loft(V, F, centres, hx * k * taper * pad, hy * k * np.minimum(taper, 1.0) * (0.6 + 0.4 * pad), X, Y, power=2.25)

    # palm: (z, centre x, centre y, half thickness, half width)
    st = np.array([(0.019, 0.000, -0.0020, 0.0255, 0.0368), (0.012, 0.000, -0.0020, 0.0262, 0.0374),
                   (0.000, 0.000, -0.0020, 0.0238, 0.0372), (-0.012, -0.001, -0.0010, 0.0222, 0.0372),
                   (-0.028, -0.002, 0.0000, 0.0208, 0.0390), (-0.048, -0.001, 0.0005, 0.0182, 0.0410),
                   (-0.068, 0.000, 0.0008, 0.0158, 0.0418), (-0.084, 0.000, 0.0008, 0.0140, 0.0415),
                   (-0.093, 0.000, 0.0008, 0.0118, 0.0400), (-0.099, 0.000, 0.0006, 0.0070, 0.0350)])
    z = np.linspace(st[0, 0], st[-1, 0], 56)
    col = [np.interp(-z, -st[:, 0], st[:, i]) for i in range(1, 5)]
    loft(V, F, np.c_[col[0], col[1], z], col[2], col[3], X, Y, n=72, power=2.5)

    def capsule(a, b, ra, rb):
        d = (b - a) / np.linalg.norm(b - a)
        a1 = X - d * d[0]
        a1 /= np.linalg.norm(a1)
        a2 = np.cross(d, a1)
        length = np.linalg.norm(b - a)
        u = np.r_[-ra * np.cos(np.linspace(0.1, 1.4, 8)), np.linspace(0, length, 40), length + rb * np.sin(np.linspace(0.17, 1.47, 8))]
        r = np.interp(u, [0, length], [ra, rb])
        r = r * np.where(u < 0, np.sqrt(np.clip(1 - (u / ra) ** 2, 0.01, 1)), 1)
        r = r * np.where(u > length, np.sqrt(np.clip(1 - ((u - length) / rb) ** 2, 0.01, 1)), 1)
        loft(V, F, a + np.outer(u, d), r, r, a1, a2)

    t0, t1, t2, t3 = chain("thumb")
    capsule(t0 - TDIR * 0.006, t1, 0.0198, 0.0150)
    capsule(t1, t2, 0.0148, 0.0132)
    capsule(t2, t3 - TDIR * 0.004, 0.0132, 0.0112)
    capsule(np.array((-0.004, 0.012, -0.004)), t0 + TDIR * 0.032, 0.0198, 0.0146)  # ball of the thumb
    capsule(t0 + TDIR * 0.030, np.array((-0.001, 0.029, -0.074)), 0.0105, 0.0078)  # gusset web
    return V, F


def mesh_object(name, V_gltf, faces, mat=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([(float(v[0]), float(-v[2]), float(v[1])) for v in V_gltf], [], faces)
    me.update()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    if mat:
        me.materials.append(mat)
    for p in me.polygons:
        p.use_smooth = True
    return o


def positions(o):
    me = o.data
    a = np.empty(len(me.vertices) * 3, np.float64)
    co = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get("co", co)
    a[:] = co
    a = a.reshape(-1, 3)
    return np.c_[a[:, 0], a[:, 2], -a[:, 1]]  # glTF


def set_positions(o, P):
    o.data.vertices.foreach_set("co", np.c_[P[:, 0], -P[:, 2], P[:, 1]].astype(np.float32).ravel())
    o.data.update()


def normals(o):
    n = np.array([v.normal for v in o.data.vertices])
    return np.c_[n[:, 0], n[:, 2], -n[:, 1]]


def apply_mod(o, mod):
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.modifier_apply(modifier=mod.name)


def relief(P, N, creases):
    """Displacement along the normal (metres) of seams, pintucks, holes, flap, gathers and the sheet's creases."""
    total = np.zeros(len(P))
    back, front = smooth(0.25, 0.7, N[:, 0]), smooth(0.25, 0.7, -N[:, 0])
    for view, wgt in (("dorsal", back), ("palm", front)):
        q = warp(P, view)
        h = np.clip(sample(creases, q)[:, 0], -0.10, 0.10) * 0.0052  # creases and stitching as drawn
        if view == "dorsal":
            for a, b in PINTUCKS:
                d = line_dist(q, [a, b])
                h += 0.0012 * gauss(d, 8) - 0.0005 * gauss(d - 15, 6)
            r = hole_radius(q)
            h += -0.0017 * (1 - smooth(0.82, 1.08, r)) + 0.0006 * gauss(r - 1.35, 0.22)
            flap = inside(q, FLAP)
            edge = line_dist(q, FLAP)
            h += 0.0013 * np.where(flap, smooth(0, 9, edge), 0) - 0.0004 * gauss(edge - 3, 5) * ~flap
        else:
            for k, seam in enumerate(PALM_SEAMS):
                d = line_dist(q, seam)
                h += -0.0008 * gauss(d, 6) + 0.0005 * gauss(d - 13, 8)
                if k != 1:
                    h += 0.0009 * np.where(inside(q, seam), smooth(0, 40, d), 0)
        total += h * wgt
    z = P[:, 2]
    ang = np.arctan2(P[:, 1] + 0.002, P[:, 0])
    gathers = gauss(z + 0.002, 0.010) * (1 - 0.6 * back * (P[:, 1] < -0.008))
    total += 0.0011 * gathers * np.sin(ang * 17 + 2.3 * np.sin(ang * 3) + z * 260)
    total += 0.0009 * gauss(z - 0.0165, 0.0022) - 0.0006 * gauss(z - 0.0115, 0.0016)  # bound edge of the opening
    for f in FINGERS + ["thumb"]:
        s, t, r, length = digit_coords(P, f)
        on = (r < 1.45) * smooth(0.004, 0.016, s)
        l0, l1, _ = LEN[f]
        for joint in (l0, l0 + l1):
            fold = sum(gauss(s - joint - o - 0.0008 * np.sin(t * 2.2), 0.0011) for o in (-0.0034, 0.0, 0.0034))
            total -= on * 0.00050 * fold * (1 - smooth(0.55, 1.0, np.abs(t)))
        seam = gauss(np.abs(N[:, 0]) - 0.0, 0.16) * on  # raised side seams
        total += 0.00065 * seam
    return total


def build_high(creases):
    V, F = hand_solid()
    o = mesh_object("glove_high", V, F)
    m = o.modifiers.new("r", "REMESH")
    m.mode, m.voxel_size = "VOXEL", VOXEL
    apply_mod(o, m)
    m = o.modifiers.new("s", "SMOOTH")
    m.factor, m.iterations = 0.6, 8
    apply_mod(o, m)
    P, N = positions(o), normals(o)
    set_positions(o, P + N * relief(P, N, creases)[:, None])
    return o


def build_low(high):
    o = high.copy()
    o.data = high.data.copy()
    o.name = "GloveLeather"
    bpy.context.collection.objects.link(o)
    o.data.calc_loop_triangles()
    m = o.modifiers.new("d", "DECIMATE")
    m.ratio = GLOVE_TRIS / len(o.data.loop_triangles)
    apply_mod(o, m)
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def build_wrist():
    V, F = [], []
    X, Y, _ = np.eye(3)
    z = np.linspace(0.004, 0.056, 14)
    loft(V, F, np.c_[np.zeros(14), np.linspace(-0.002, -0.005, 14), z],
         np.interp(z, [0.004, 0.022, 0.056], [0.0228, 0.0222, 0.0240]),
         np.interp(z, [0.004, 0.022, 0.056], [0.0322, 0.0312, 0.0322]), X, Y, n=36, power=2.3)
    return mesh_object("BareWrist", V, F)


def build_button(P, N):
    """Domed brass snap seated on the flap."""
    c = np.array((0.03, -0.022, 0.000))
    near = (np.hypot(P[:, 1] - c[1], P[:, 2] - c[2]) < 0.004) & (N[:, 0] > 0.3)
    top = P[near][:, 0].max()
    nrm = N[near].mean(axis=0)
    nrm /= np.linalg.norm(nrm)
    a = np.array((0.0, 0.0, 1.0)) - nrm * nrm[2]
    a /= np.linalg.norm(a)
    b = np.cross(nrm, a)
    c = np.array((top - 0.0006, c[1], c[2]))
    prof = [(0.0066, -0.0010), (0.0067, 0.0010), (0.0058, 0.0021), (0.0047, 0.0015), (0.0036, 0.0022), (0.0018, 0.0030), (0.0001, 0.0032)]
    n = 24
    ang = np.linspace(0, 2 * math.pi, n, endpoint=False)
    V = [c + r * (math.cos(t) * a + math.sin(t) * b) + h * nrm for r, h in prof for t in ang]
    F = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(len(prof) - 1) for j in range(n)]
    F.append(tuple((len(prof) - 1) * n + j for j in range(n)))
    o = mesh_object("GloveSnap", V, F)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if sum((f.normal.dot(Vector((nrm[0], -nrm[2], nrm[1]))) for f in bm.faces)) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()
    return o, c


# --- weights -----------------------------------------------------------------------------------------------------------
def glove_weights(o, names):
    P = positions(o)
    n = len(P)
    col = {b: i for i, b in enumerate(names)}
    R = np.zeros((n, len(names)))

    # which finger a point belongs to: lateral position near the knuckles, nearest tube further out
    info = {f: digit_coords(P, f) for f in FINGERS + ["thumb"]}
    share = np.zeros((n, 4))
    ys = np.array([TUBE[f][0] for f in FINGERS])
    for i in range(4):
        share[:, i] = np.interp(P[:, 1], ys[::-1], np.eye(4)[::-1][:, i])
    share = smooth(0.15, 0.85, share)
    share /= share.sum(axis=1, keepdims=True)
    near = np.array([info[f][2] for f in FINGERS]).T
    hard = np.eye(4)[near.argmin(axis=1)]
    out = smooth(0.000, 0.014, -(P[:, 2] - W["middle_01"][2]) - 0.004)
    share += (hard - share) * out[:, None]

    s, _, r, _ = info["thumb"]
    l0, l1, _ = LEN["thumb"]
    member = (1 - smooth(1.05, 2.1, r)) * smooth(-0.004, 0.036, s)
    member = np.where((s > l0 - 0.008) & (r < 1.8), 1.0, member)
    b = smooth(l0 - 0.010, l0 + 0.010, s)
    c = smooth(l0 + l1 - 0.0075, l0 + l1 + 0.0075, s)
    R[:, col["thumb_01"]] += member * (1 - b)
    R[:, col["thumb_02"]] += member * (b - b * c)
    R[:, col["thumb_03"]] += member * b * c

    for i, f in enumerate(FINGERS):
        s = info[f][0]
        l0, l1, _ = LEN[f]
        a = smooth(-0.015, 0.013, s)
        b = smooth(l0 - 0.0085, l0 + 0.0085, s)
        c = smooth(l0 + l1 - 0.0070, l0 + l1 + 0.0070, s)
        k = share[:, i] * a * (1 - member)
        R[:, col[f + "_01"]] += k * (1 - b)
        R[:, col[f + "_02"]] += k * (b - b * c)
        R[:, col[f + "_03"]] += k * b * c

    rest = np.clip(1 - R.sum(axis=1), 0, 1)
    cuff = 0.3 * smooth(0.002, 0.020, P[:, 2])
    R[:, col["hand_wrist"]] += rest * (1 - cuff)
    R[:, col["cuff_linen"]] += rest * cuff

    edges = np.empty(len(o.data.edges) * 2, np.int32)
    o.data.edges.foreach_get("vertices", edges)
    e = edges.reshape(-1, 2)
    deg = np.bincount(e.ravel(), minlength=n)[:, None]
    for _ in range(6):
        acc = np.zeros_like(R)
        np.add.at(acc, e[:, 0], R[e[:, 1]])
        np.add.at(acc, e[:, 1], R[e[:, 0]])
        R = 0.5 * R + 0.5 * acc / np.maximum(deg, 1)
    drop = np.argsort(R, axis=1)[:, :-4]
    np.put_along_axis(R, drop, 0.0, axis=1)
    R[R < 0.004] = 0
    return R / R.sum(axis=1, keepdims=True)


def rigid_weights(o, names, bone):
    R = np.zeros((len(o.data.vertices), len(names)))
    R[:, names.index(bone)] = 1
    return R


def wrist_weights(o, names):
    k = smooth(0.012, 0.046, positions(o)[:, 2])
    R = np.zeros((len(k), len(names)))
    R[:, names.index("hand_wrist")] = 1 - k
    R[:, names.index("cuff_linen")] = k
    return R


# --- UVs and textures --------------------------------------------------------------------------------------------------
def unwrap(objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=0.0, area_weight=0.0)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=0.003, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")


def raster(o, size):
    """Position and normal (glTF) for every texel the object covers."""
    me = o.data
    me.calc_loop_triangles()
    P, N = positions(o), normals(o)
    uv = np.array([d.uv for d in me.uv_layers.active.data])
    pos = np.zeros((size, size, 3), np.float32)
    nrm = np.zeros((size, size, 3), np.float32)
    cov = np.zeros((size, size), bool)
    for t in me.loop_triangles:
        a, b, c = uv[list(t.loops)] * size - 0.5
        den = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
        if abs(den) < 1e-9:
            continue
        x0, x1 = int(max(min(a[0], b[0], c[0]) - 1, 0)), int(min(max(a[0], b[0], c[0]) + 2, size))
        y0, y1 = int(max(min(a[1], b[1], c[1]) - 1, 0)), int(min(max(a[1], b[1], c[1]) + 2, size))
        xx, yy = np.meshgrid(np.arange(x0, x1), np.arange(y0, y1))
        w1 = ((xx - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (yy - a[1])) / den
        w2 = ((b[0] - a[0]) * (yy - a[1]) - (xx - a[0]) * (b[1] - a[1])) / den
        w0 = 1 - w1 - w2
        e = 0.6 / math.sqrt(abs(den))
        m = (w0 > -e) & (w1 > -e) & (w2 > -e)
        if not m.any():
            continue
        ww = np.c_[w0[m], w1[m], w2[m]]
        v = list(t.vertices)
        pos[yy[m], xx[m]] = ww @ P[v]
        nrm[yy[m], xx[m]] = ww @ N[v]
        cov[yy[m], xx[m]] = True
    return pos, nrm, cov


def noise3(P, cell, seed):
    q = P / cell
    i = np.floor(q).astype(np.int64)
    f = q - i
    f = f * f * (3 - 2 * f)
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                h = (i[:, 0] + dx) * 73856093 ^ (i[:, 1] + dy) * 19349663 ^ (i[:, 2] + dz) * 83492791 ^ seed
                h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFF
                w = (f[:, 0] if dx else 1 - f[:, 0]) * (f[:, 1] if dy else 1 - f[:, 1]) * (f[:, 2] if dz else 1 - f[:, 2])
                out = out + w * (h / 0xFFFFFF)
    return out


def paint(kind, P, N, views, soft, leather, skin, button_c):
    """Colour (sRGB), roughness, metalness for texels of one part."""
    n = len(P)
    N = N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
    grain = noise3(P, 0.0011, 7) - 0.5
    patch = noise3(P, 0.012, 23) - 0.5
    if kind == "GloveSnap":
        d = P - button_c
        q = np.c_[BUTTON[0] + d[:, 2] / PX, BUTTON[1] + d[:, 1] / PX]
        rad = np.hypot(d[:, 1], d[:, 2])
        col = np.array((0.50, 0.39, 0.20)) * (1 + 0.5 * patch + 0.25 * grain)[:, None]
        col = col * 0.55 + sample(views, q) * np.where(rad < 0.0058, 0.45, 0.25)[:, None]
        col *= (1 - 0.45 * gauss(rad - 0.0046, 0.0006))[:, None]
        return col, np.full(n, 0.34) + 0.2 * patch, np.full(n, 0.9)
    if kind == "BareWrist":
        col = skin * (1 + 0.10 * patch + 0.09 * grain + 0.05 * (noise3(P, 0.003, 5) - 0.5))[:, None]
        col *= (1 - 0.28 * (1 - smooth(0.014, 0.027, P[:, 2])))[:, None]  # shade under the glove edge
        return col, np.full(n, 0.60) + 0.1 * grain, np.zeros(n)

    col = np.zeros((n, 3)) + leather
    cover = np.zeros(n)
    qd = None
    for view, sign in (("dorsal", 1.0), ("palm", -1.0)):
        q = warp(P, view)
        if view == "dorsal":
            qd = q
        c = sample(views, q)
        w = smooth(0.12, 0.62, sign * N[:, 0])
        c = c + 0.5 * (c - sample(soft, q))  # crisper seams and stitching
        col = col * (1 - w[:, None]) + c * w[:, None]
        cover += w
    col = col * (1 + 0.07 * grain + 0.14 * patch)[:, None] * np.array((0.90, 0.83, 0.79))
    rough = 0.53 + 0.12 * patch - 0.06 * grain
    r = hole_radius(qd)
    skin_in = (1 - smooth(0.86, 1.04, r)) * smooth(0.3, 0.6, N[:, 0])
    hole_col = skin * (0.72 + 0.34 * smooth(0.2, 1.0, r) + 0.10 * grain)[:, None]
    col = col * (1 - skin_in[:, None]) + hole_col * skin_in[:, None]
    col *= (1 - 0.45 * gauss(r - 1.08, 0.12) * smooth(0.3, 0.6, N[:, 0]))[:, None]
    stitch = 0.0
    for f in FINGERS + ["thumb"]:  # stitched side seams of each finger
        s, t, rr, _ = digit_coords(P, f)
        on = (rr < 1.45) * smooth(0.004, 0.016, s)
        line = gauss(N[:, 0] - 0.20, 0.045) + gauss(N[:, 0] + 0.20, 0.045)
        stitch = np.maximum(stitch, on * line * (0.55 + 0.45 * (np.sin(s / 0.0022 * 2 * math.pi) > 0)))
        col *= (1 - 0.35 * on * gauss(N[:, 0], 0.07))[:, None]
    col += (np.array((0.36, 0.27, 0.20)) - col) * (0.40 * stitch)[:, None]
    # thread along the pintucks, pads, flap and buttonhole, drawn where the relief puts them
    for view, sign, lines in (("dorsal", 1.0, [list(x) for x in PINTUCKS] + [FLAP, [(1137, 210), (1141, 255)]]),
                              ("palm", -1.0, PALM_SEAMS)):
        q = warp(P, view)
        on = smooth(0.3, 0.6, sign * N[:, 0])
        d = np.min([line_dist(q, ln) for ln in lines], axis=0)
        dash = 0.5 + 0.5 * np.clip(np.sin((q[:, 0] + q[:, 1]) / 9.0 * math.pi) * 3, -1, 1)
        col *= (1 - 0.42 * on * gauss(d - 6.5, 3.0))[:, None]
        col += (np.array((0.55, 0.44, 0.33)) - col) * (0.38 * on * dash * gauss(d, 2.8))[:, None]
    rough = rough * (1 - skin_in) + 0.62 * skin_in
    return col, rough, np.zeros(n)


def dilate(a, valid, steps=10):
    for _ in range(steps):
        acc = np.zeros_like(a)
        cnt = np.zeros(valid.shape, np.float32)
        for ax, sh in ((0, 1), (0, -1), (1, 1), (1, -1)):
            v = np.roll(valid, sh, ax)
            acc += np.roll(a, sh, ax) * v[..., None]
            cnt += v
        new = ~valid & (cnt > 0)
        a[new] = acc[new] / cnt[new][:, None]
        valid = valid | new
    a[~valid] = a[valid].mean(axis=0)
    return a


def save_png(path, rgb, colorspace="sRGB"):
    h, w = rgb.shape[:2]
    im = bpy.data.images.new(path.stem, w, h, alpha=False)
    im.colorspace_settings.name = colorspace
    im.pixels.foreach_set(np.dstack([np.clip(rgb, 0, 1), np.ones((h, w))]).astype(np.float32).ravel())
    im.filepath_raw = str(path)
    im.file_format = "PNG"
    im.save()
    bpy.data.images.remove(im)


def bake(high, lows, kind, size, samples):
    """Cycles selected-to-active bake of all low parts into one image (bottom row first)."""
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.samples = samples
    if sc.world is None:
        sc.world = bpy.data.worlds.new("w")
    sc.world.light_settings.distance = 0.018
    img = bpy.data.images.new("bake_" + kind, size, size, alpha=True, float_buffer=True)
    img.colorspace_settings.name = "Non-Color"
    img.generated_color = (0.5, 0.5, 1.0, 1.0) if kind == "NORMAL" else (1, 1, 1, 1)
    mat = bpy.data.materials.new("bake_" + kind)
    mat.use_nodes = True
    node = mat.node_tree.nodes.new("ShaderNodeTexImage")
    node.image = img
    mat.node_tree.nodes.active = node
    for i, o in enumerate(lows):
        o.data.materials.clear()
        o.data.materials.append(mat)
    for i, o in enumerate(lows):
        bpy.ops.object.select_all(action="DESELECT")
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        to_high = o.name.startswith("GloveLeather")
        if to_high:
            high.hide_render = False
            high.select_set(True)
        else:
            high.hide_render = True
        bpy.ops.object.bake(type=kind, use_selected_to_active=to_high, cage_extrusion=0.0016, max_ray_distance=0.0042,
                            margin=8, use_clear=False)
    a = np.empty(size * size * 4, np.float32)
    img.pixels.foreach_get(a)
    bpy.data.images.remove(img)
    bpy.data.materials.remove(mat)
    return a.reshape(size, size, 4)[..., :3].copy()


_MASTER = None


def master():
    """Build once per process: low parts as plain arrays (verts, faces, uv, weights) plus the atlas files."""
    global _MASTER
    if _MASTER:
        return _MASTER
    CACHE.mkdir(parents=True, exist_ok=True)
    keep = [o for o in bpy.context.scene.collection.all_objects]
    hidden = [(o, o.hide_render) for o in keep]
    for o in keep:
        o.hide_render = True
    engine = bpy.context.scene.render.engine

    views = crop_views()
    soft = blur(views, 3)
    lum = views @ np.array((0.299, 0.587, 0.114), np.float32)
    high = build_high(blur(lum, 2) - blur(lum, 9))
    low = build_low(high)
    wrist = build_wrist()
    snap, button_c = build_button(positions(low), normals(low))
    lows = [low, wrist, snap]
    unwrap(lows)

    names = [b[0] for b in base.compute_bones(1.0)[0]]
    weights = [glove_weights(low, names), wrist_weights(wrist, names), rigid_weights(snap, names, "hand_wrist")]

    leather = np.median(views[200:400, 850:1050].reshape(-1, 3), axis=0)
    skin = np.array((0.70, 0.55, 0.46))
    col = np.zeros((SIZE, SIZE, 3), np.float32)
    orm = np.zeros((SIZE, SIZE, 3), np.float32)
    cover = np.zeros((SIZE, SIZE), bool)
    for o in lows:
        pos, nrm, cov = raster(o, SIZE)
        c, r, m = paint(o.name, pos[cov].astype(np.float64), nrm[cov].astype(np.float64), views, soft, leather, skin, button_c)
        col[cov] = c
        orm[cov, 1] = r
        orm[cov, 2] = m
        cover |= cov
    nmap = bake(high, lows, "NORMAL", SIZE, 2)
    ao = bake(high, lows, "AO", SIZE // 2, 24).repeat(2, axis=0).repeat(2, axis=1)
    orm[..., 0] = 0.35 + 0.65 * np.clip(blur(ao[..., 0], 2), 0, 1)
    orm[~cover, 0] = 1
    col = dilate(col, cover)
    orm = dilate(orm, cover)
    col *= (0.82 + 0.18 * orm[..., :1])
    files = {k: CACHE / f"fp_glove_{k}.png" for k in ("color", "normal", "orm")}
    save_png(files["color"], col)
    save_png(files["normal"], nmap, "Non-Color")
    save_png(files["orm"], orm, "Non-Color")

    parts = []
    for o, R in zip(lows, weights):
        me = o.data
        uv = np.array([d.uv for d in me.uv_layers.active.data])
        faces, uvs = [], []
        for p in me.polygons:
            faces.append(list(p.vertices))
            uvs.append(uv[list(p.loop_indices)])
        parts.append({"name": o.name, "P": positions(o), "faces": faces, "uv": uvs, "R": R})
    for o in lows + [high]:
        bpy.data.objects.remove(o)
    for o, h in hidden:
        o.hide_render = h
    bpy.context.scene.render.engine = engine
    _MASTER = (parts, names, files)
    return _MASTER


def material(name, files):
    mat = bpy.data.materials.get(name)
    if mat and mat.get("fp_glove"):
        return mat
    mat = bpy.data.materials.new(name)
    mat["fp_glove"] = True
    mat.use_nodes = True
    t = mat.node_tree
    bsdf = t.nodes["Principled BSDF"]

    def tex(kind, space):
        n = t.nodes.new("ShaderNodeTexImage")
        n.image = bpy.data.images.load(str(files[kind]), check_existing=True)
        n.image.colorspace_settings.name = space
        return n

    t.links.new(tex("color", "sRGB").outputs["Color"], bsdf.inputs["Base Color"])
    orm = tex("orm", "Non-Color")
    sep = t.nodes.new("ShaderNodeSeparateColor")
    t.links.new(orm.outputs["Color"], sep.inputs["Color"])
    t.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    t.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
    group = bpy.data.node_groups.get("glTF Material Output")
    if not group:
        group = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
        group.interface.new_socket("Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    g = t.nodes.new("ShaderNodeGroup")
    g.node_tree = group
    t.links.new(sep.outputs["Red"], g.inputs["Occlusion"])
    nm = t.nodes.new("ShaderNodeNormalMap")
    t.links.new(tex("normal", "Non-Color").outputs["Color"], nm.inputs["Color"])
    t.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def build_glove(side, arm_obj, bone_names):
    """side +1 right, -1 left. Returns the glove, bare wrist and snap button, skinned to arm_obj."""
    parts, names, files = master()
    objs = []
    for part in parts:
        P = part["P"].copy()
        faces, uvs = part["faces"], part["uv"]
        if side < 0:
            P[:, 0] *= -1
            faces = [f[::-1] for f in faces]
            uvs = [u[::-1] for u in uvs]
        mat = material("hand_skin" if part["name"] == "BareWrist" else "glove_leather", files)
        o = mesh_object(part["name"], P, faces, mat)
        layer = o.data.uv_layers.new(name="UVMap")
        layer.data.foreach_set("uv", np.concatenate(uvs).astype(np.float32).ravel())
        groups = {b: o.vertex_groups.new(name=b) for b in bone_names}
        R = part["R"]
        for i, j in zip(*np.nonzero(R)):
            groups[names[j]].add([int(i)], float(R[i, j]), "REPLACE")
        o.parent = arm_obj
        o.modifiers.new("Armature", "ARMATURE").object = arm_obj
        objs.append(o)
    return objs


def export(side, path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    defs, world, tdir = base.compute_bones(side)
    names = [b[0] for b in defs]
    master()
    arm = base.make_armature("FpHandArmature", defs, world, side, tdir)
    build_glove(side, arm, names)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(filepath=str(path), export_format="GLB", use_selection=True, export_yup=True,
                              export_apply=True, export_tangents=True, export_skins=True, export_materials="EXPORT",
                              export_image_format="JPEG", export_image_quality=72)
    print(f"[glove] {path.name}: {path.stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    master()
    for s, nm in ((1.0, "glove_right.glb"), (-1.0, "glove_left.glb")):
        export(s, OUT / nm)
    parts = _MASTER[0]
    print("[glove] tris", {p["name"]: sum(len(f) - 2 for f in p["faces"]) for p in parts})
