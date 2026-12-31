"""Bake wax_servant from its original scan and its turnaround sheet.

Shape comes from assets/blender_src/wax_servant_trellis2.glb, so the torn hem, cuffs, ruffles and separate
fingers survive. Colour and fine relief come from the sheet, warped onto the model by register_sheet_views.py.
Texels no sheet view can see use the scan's own texture, colour-matched to the sheet around them.

    blender -b --python-exit-code 1 --python tools/blender_bake_from_sheet.py -- --views-only
    python tools/register_sheet_views.py
    blender -b --python-exit-code 1 --python tools/blender_bake_from_sheet.py -- --out .scratch/raw/raw_wax_servant.glb

The remeshed master is cached in the views folder. Use --rebuild-mesh after changing --voxel, --hero, RELIEF, HOLLOWS or the views.
"""
import argparse
import json
import math
import os
import struct
import sys
import time
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
import blender_rig_ai_enemy as rig  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
SCRATCH = Path(os.environ.get("MANOR_SCRATCH", ROOT / ".scratch"))
TEX = ROOT / "sheets/pbr_sources/baked"
HEIGHT = 1.78
PX, VIEW_W, VIEW_H, Z0 = 1200, 1200, 2280, -0.03  # view images: px per metre, size, height of the bottom row
VIEWS = {"front": (0, -1, 0), "back": (0, 1, 0), "side": (-1, 0, 0), "left": (1, 0, 0)}  # towards the camera
INSETS = {"head": (380, 90), "handr": (60, 1060), "handl": (950, 1060)}  # top-left corner in the front view, at 2x
BACK_PITS = ((0.108, 0.905), (-0.108, 0.905))  # x, height
EYES = ((-0.031, 1.6375), (0.029, 1.640))  # x, height

# Hollows the scan is too shallow for: x, height, half width, half height, depth, all in metres. They carry the face
# in candlelight, where colour hardly shows.
HOLLOWS = ((-0.031, 1.6375, 0.017, 0.010, 0.0065), (0.029, 1.640, 0.017, 0.010, 0.0065), (0.000, 1.5450, 0.021, 0.0050, 0.0050),
           (-0.043, 1.580, 0.013, 0.022, 0.0035), (0.043, 1.580, 0.013, 0.022, 0.0035))

# Largest press-in or raise from the sheet, in metres, and how strongly brightness drives it.
RELIEF = {"head": (0.0018, 0.0070), "hand": (0.0014, 0.0060), "body": (0.0020, 0.0080)}


def parse():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--input", type=Path, default=ROOT / "assets/blender_src/wax_servant_trellis2.glb")
    p.add_argument("--shipped", type=Path, default=ROOT / "assets/models/enemies/wax_servant.glb", help="bone positions are read from here")
    p.add_argument("--views", type=Path, default=SCRATCH / "wax_servant_views")
    p.add_argument("--views-only", action="store_true")
    p.add_argument("--mesh-only", action="store_true")
    p.add_argument("--hero", type=float, default=0.6)
    p.add_argument("--uv-only", action="store_true")
    p.add_argument("--relax", type=int, default=6, help="smoothing steps before the texture seams are chosen")
    p.add_argument("--unwrap", default="MINIMUM_STRETCH", choices=["ANGLE_BASED", "CONFORMAL", "MINIMUM_STRETCH"])
    p.add_argument("--rebuild-mesh", action="store_true")
    p.add_argument("--voxel", type=float, default=0.0022)
    p.add_argument("--tris", type=int, default=22600)
    p.add_argument("--tex-size", type=int, default=2048)
    p.add_argument("--orm-size", type=int, default=1024)
    p.add_argument("--max-raw-mb", type=float, default=2.95)
    p.add_argument("--no-gates", action="store_true")
    p.add_argument("--out", type=Path)
    a = p.parse_args(argv)
    a.enemy = "wax_servant"
    return a


# ---------------------------------------------------------------------------------------------------- scan and views
def load_scan(path):
    """The scan, 1.78 m tall, standing on z=0 and centred the way the shipped model is."""
    bpy.ops.import_scene.gltf(filepath=str(path))
    o = next(o for o in bpy.data.objects if o.type == "MESH")
    bpy.context.view_layer.update()
    v = np.array([(o.matrix_world @ p.co)[:] for p in o.data.vertices])
    s = HEIGHT / np.ptp(v[:, 2])
    v = v * s
    torso = (v[:, 2] - v[:, 2].min() > HEIGHT * 0.25) & (v[:, 2] - v[:, 2].min() < HEIGHT * 0.72)
    mid = lambda a: (a.min() + a.max()) / 2
    o.data.transform(Matrix.Translation((-mid(v[:, 0]), -mid(v[torso, 1]), -v[:, 2].min())) @ Matrix.Scale(s, 4) @ o.matrix_world)
    o.parent = None
    o.matrix_world = Matrix()
    for x in [x for x in bpy.data.objects if x is not o]:
        bpy.data.objects.remove(x)
    o.name = "_Scan"
    return o


def render_views(scan, out):
    out.mkdir(parents=True, exist_ok=True)
    sc = bpy.context.scene
    nt = scan.data.materials[0].node_tree
    img, _, _ = rig.get_primary_images(scan.data.materials[0])
    nt.nodes.clear()
    em, on = nt.nodes.new("ShaderNodeEmission"), nt.nodes.new("ShaderNodeOutputMaterial")
    tex, geo = nt.nodes.new("ShaderNodeTexImage"), nt.nodes.new("ShaderNodeNewGeometry")
    tex.image = img
    nt.links.new(em.outputs[0], on.inputs["Surface"])
    sc.render.engine, sc.cycles.samples, sc.cycles.use_denoising = "CYCLES", 1, False
    sc.render.film_transparent = True
    sc.render.resolution_x, sc.render.resolution_y = VIEW_W, VIEW_H
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.type, cam.data.ortho_scale = "ORTHO", VIEW_H / PX
    fmt = sc.render.image_settings
    fmt.color_mode = "RGBA"
    for name, d in VIEWS.items():
        d = Vector(d)
        cam.location = Vector((0, 0, Z0 + VIEW_H / PX / 2)) + d * 5
        cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
        for pre, sock, view, ff, depth in (("v", tex.outputs["Color"], "Standard", "PNG", "8"), ("p", geo.outputs["Position"], "Raw", "OPEN_EXR", "32")):
            nt.links.new(sock, em.inputs["Color"])
            sc.view_settings.view_transform, fmt.file_format, fmt.color_depth = view, ff, depth
            sc.render.filepath = str(out / f"{pre}_{name}")
            bpy.ops.render.render(write_still=True)
    print(f"[VIEWS] wrote {', '.join(VIEWS)} to {out}", flush=True)


def blur(a, sigma):
    """Gaussian blur by three box passes, edges held."""
    r = max(1, int(round(math.sqrt(sigma * sigma * 12 / 3 + 1) / 2 - 0.5)))
    for _ in range(3):
        for ax in (0, 1):
            pad = [(0, 0)] * a.ndim
            pad[ax] = (r + 1, r)
            c = np.cumsum(np.pad(a, pad, mode="edge"), axis=ax, dtype=np.float64)
            hi = np.take(c, range(2 * r + 1, c.shape[ax]), axis=ax)
            lo = np.take(c, range(0, c.shape[ax] - 2 * r - 1), axis=ax)
            a = ((hi - lo) / (2 * r + 1)).astype(np.float32)
    return a


class Sheet:
    """Looks up the warped sheet for points on the model."""

    def __init__(self, d):
        self.img, self.pos, self.rel = {}, {}, {}
        for n in (*VIEWS, *INSETS):
            f = d / f"w_{n}.png"
            if not f.exists():
                raise SystemExit(f"missing {f}: run --views-only, then register_sheet_views.py")
            im = bpy.data.images.load(str(f))
            im.colorspace_settings.name, im.alpha_mode = "Non-Color", "CHANNEL_PACKED"
            a = rig.image_to_np(im)[::-1].copy()  # top row first
            bpy.data.images.remove(im)
            a[:, :, 3] = np.clip(blur(a[:, :, 3], 3) * 4 - 3, 0, 1)  # keep clear of the paper around the figure
            k = 2 if n in INSETS else 1
            lum = a[:, :, :3] @ np.float32([0.2126, 0.7152, 0.0722])
            m = a[:, :, 3] > 0.01
            lum = np.where(m, lum, np.median(lum[m]))
            self.img[n] = a
            self.rel[n] = (blur(lum, 2.0 * k) - blur(lum, 14 * k))[:, :, None]  # relief between about 1 and 12 mm
        for n in VIEWS:
            im = bpy.data.images.load(str(d / f"p_{n}.exr"))
            im.colorspace_settings.name = "Non-Color"
            self.pos[n] = rig.image_to_np(im)[::-1].copy()
            bpy.data.images.remove(im)

        z = -self.pos["front"][:, :, 1]
        on = self.pos["front"][:, :, 3] > 0.5
        w = blur(on.astype(np.float32), 9) + 1e-3
        self.stands_out = np.where(on, z - blur(np.where(on, z, 0), 9) / w, 0)[:, :, None].astype(np.float32)  # metres

    @staticmethod
    def pick(a, x, y):
        h, w = a.shape[:2]
        x, y = np.clip(x - 0.5, 0, w - 1.001), np.clip(y - 0.5, 0, h - 1.001)
        i, j = x.astype(np.int32), y.astype(np.int32)
        fx, fy = (x - i)[:, None].astype(np.float32), (y - j)[:, None].astype(np.float32)
        return (a[j, i] * (1 - fx) + a[j, i + 1] * fx) * (1 - fy) + (a[j + 1, i] * (1 - fx) + a[j + 1, i + 1] * fx) * fy

    def look(self, p, n):
        """p, n: (N, 3) points and normals. Returns colour (sRGB), relief, and how far to trust them (0 to 1)."""
        N = len(p)
        col, rel, tot, best = np.zeros((N, 3), np.float32), np.zeros(N, np.float32), np.zeros(N, np.float32), np.zeros(N, np.float32)
        y = VIEW_H - (p[:, 2] - Z0) * PX
        for v, d in VIEWS.items():
            d = np.float32(d)
            face = n @ d
            x = VIEW_W / 2 + PX * {"front": p[:, 0], "back": -p[:, 0], "side": -p[:, 1], "left": p[:, 1]}[v]
            # Visible when the scan's front surface in this view is not nearer the camera than the point.
            near = self.pos[v][np.clip(y, 0, VIEW_H - 1).astype(int), np.clip(x, 0, VIEW_W - 1).astype(int)]
            gap = near[:, :3] @ d - p @ d
            w = rig.smoothstep_np(0.12, 0.65, face) * (1 - rig.smoothstep_np(0.006, 0.012, gap))
            s, r = self.pick(self.img[v], x, y), self.pick(self.rel[v], x, y)[:, 0]
            a = s[:, 3]
            if v == "front":
                for ins, (x0, y0) in INSETS.items():
                    h, wd = self.img[ins].shape[:2]
                    ix, iy = (x - x0) * 2, (y - y0) * 2
                    edge = np.minimum(np.minimum(ix, wd - ix), np.minimum(iy, h - iy))
                    q = self.pick(self.img[ins], ix, iy)
                    t = rig.smoothstep_np(6, 40, edge) * q[:, 3]
                    if ins == "head":  # below the collar the inset's perspective drifts from the front view
                        t = t * rig.smoothstep_np(1.36, 1.42, p[:, 2]) * (1 - rig.smoothstep_np(0.10, 0.14, np.abs(p[:, 0])))
                    s = s * (1 - t[:, None]) + q * t[:, None]
                    r = r * (1 - t) + self.pick(self.rel[ins], ix, iy)[:, 0] * t
                    a = a * (1 - t) + t
            w = w * a
            best = np.maximum(best, w)
            k = w ** 4 * (2.0 if v in ("front", "back") else 1.0)  # let one view win, or the overlap ghosts
            col += s[:, :3] * k[:, None]
            rel += r * k
            tot += k
        safe = np.maximum(tot, 1e-6)
        return col / safe[:, None], rel / safe, rig.smoothstep_np(0.05, 0.45, best)


# ------------------------------------------------------------------------------------------------------------ meshes
def new_obj(name, me):
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def only(o):
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


def arr(me, coll, attr, k=3):
    a = np.empty(len(getattr(me, coll)) * k, np.float32)
    getattr(me, coll).foreach_get(attr, a)
    return a.reshape(-1, k)


def is_hand(p):
    return (np.abs(p[:, 0]) > 0.29) & (p[:, 2] > 0.70) & (p[:, 2] < 0.955)


def is_head(p):
    return (p[:, 2] > 1.49) & (np.abs(p[:, 0]) < 0.115)


def find_candles(scan):
    """The six candles the engine lights, plus any others on the shoulders, which stay unlit."""
    lit = rig.fit_wax_servant_bones(scan)[1]
    p = arr(scan.data, "vertices", "co")
    q = np.stack([p[:, 0], p[:, 2], -p[:, 1]], 1)
    q = q[(np.abs(q[:, 0]) > 0.10) & (np.abs(q[:, 0]) < 0.225) & (q[:, 1] > 1.52) & (q[:, 1] < 1.62)]
    extra = []
    for c in q[np.argsort(-q[:, 1])]:
        if all(np.hypot(c[0] - k["pos"][0], c[2] - k["pos"][2]) > 0.036 for k in lit + extra):
            near = p[np.hypot(p[:, 0] - c[0], -p[:, 1] - c[2]) < 0.03]
            wide = lambda dz: max((np.ptp(near[np.abs(near[:, 2] - c[1] + dz) < 0.003][:, k]) for k in (0, 1)), default=0) if (np.abs(near[:, 2] - c[1] + dz) < 0.003).any() else 0
            if wide(0.004) > 0.010 or wide(0.020) < 0.025:
                continue  # a candle here is a thin flame on a wide stub; the rest is melted wax
            extra.append({"name": f"unlit_{len(extra)}", "bone": "chest", "pos": [float(v) for v in c], "unlit": True})
    return lit + extra


def trim_candles(p, candles):
    """The scan has a wax spike for each flame. Press it flat to the candle's top, where the wick goes."""
    for c in candles:
        x, top, f = c["pos"]
        d = np.hypot(p[:, 0] - x, -p[:, 1] - f)
        near = (d < 0.020) & (p[:, 2] > top - 0.05)
        cap = top
        for z in np.arange(top, top - 0.040, -0.001):
            ring = near & (np.abs(p[:, 2] - z) < 0.001)
            if ring.any() and np.ptp(p[ring, 0]) > 0.018 and np.ptp(p[ring, 1]) > 0.018:
                cap = z
                break
        over = near & (p[:, 2] > cap)
        rim = near & (np.abs(p[:, 2] - cap) < 0.002)
        c["pos"] = [round(float((p[rim, 0].min() + p[rim, 0].max()) / 2), 4), round(float(cap), 4), round(float(-(p[rim, 1].min() + p[rim, 1].max()) / 2), 4)]
        p[over, 2] = cap + (p[over, 2] - cap) * 0.06
        print(f"[CANDLE] {c['name']}: top {top:.3f} -> {cap:.3f}", flush=True)


def build_master(scan, sheet, args):
    t = time.time()
    o = new_obj("_Master", scan.data.copy())
    only(o)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bm.to_mesh(o.data)
    bm.free()
    bpy.ops.mesh.customdata_custom_splitnormals_clear()
    o.data.remesh_voxel_size = args.voxel
    bpy.ops.object.voxel_remesh()
    sm = o.modifiers.new("s", "SMOOTH")
    sm.factor, sm.iterations = 0.5, 2
    bpy.ops.object.modifier_apply(modifier="s")
    rig.remove_tiny_islands(o, min_faces=600, label="master")

    p = arr(o.data, "vertices", "co")
    candles = find_candles(scan)
    trim_candles(p, candles)
    (args.views / "candles.json").write_text(json.dumps(candles))
    o.data.vertices.foreach_set("co", p.ravel())
    o.data.update()
    n = arr(o.data, "vertices", "normal")
    _, rel, trust = sheet.look(p, n)
    d = np.zeros(len(p), np.float32)
    head, hand = is_head(p), is_hand(p)
    for m, (lim, gain) in ((head, RELIEF["head"]), (hand, RELIEF["hand"]), (~head & ~hand, RELIEF["body"])):
        d[m] = np.clip(rel[m] * gain, -lim, lim) * trust[m]
    front = p[:, 1] < -0.04
    for hx, hz, rx, rz, depth in HOLLOWS:
        p[:, 1] += np.where(front & head, depth * np.exp(-((p[:, 0] - hx) / rx) ** 2 - ((p[:, 2] - hz) / rz) ** 2), 0)
    o.data.vertices.foreach_set("co", (p + n * d[:, None]).ravel())
    o.data.update()
    o.data.polygons.foreach_set("use_smooth", np.ones(len(o.data.polygons), bool))
    print(f"[MASTER] {len(o.data.polygons)} faces, relief {d.min() * 1000:.1f} to {d.max() * 1000:.1f} mm, {time.time() - t:.0f}s", flush=True)

    pre = new_obj("_Pre", o.data.copy())
    only(pre)
    decimate(pre, 90000, args.hero)
    clean_mesh(pre)
    drop_inner_walls(pre)
    clean_mesh(pre)
    print(f"[TIME] first pass {time.time() - t:.0f}s", flush=True)
    return o, pre


def build_game_mesh(pre, tris):
    lo = new_obj("wax_servant", pre.data.copy())
    only(lo)
    decimate(lo, tris)
    clean_mesh(lo)
    print(f"[GAME MESH] {len(lo.data.polygons)} tris", flush=True)
    return lo


def decimate(o, tris, detail=1.0):
    """`detail` under 1 protects the head and hands; it compounds, so use it in one pass only."""
    p = arr(o.data, "vertices", "co")
    keep = is_head(p) | is_hand(p)
    g = o.vertex_groups.new(name="dec")
    g.add(np.nonzero(~keep)[0].tolist(), 1.0, "REPLACE")
    g.add(np.nonzero(keep)[0].tolist(), detail, "REPLACE")
    m = o.modifiers.new("d", "DECIMATE")
    now = sum(len(f.vertices) - 2 for f in o.data.polygons)
    m.ratio, m.use_collapse_triangulate, m.vertex_group, m.vertex_group_factor = tris / now, True, "dec", 1.0
    bpy.ops.object.modifier_apply(modifier="d")
    o.vertex_groups.clear()


def drop_inner_walls(o):
    """The scan is hollow. Remove what no line of sight reaches, even from below, and close the cuts."""
    bvh = BVHTree.FromObject(o, bpy.context.evaluated_depsgraph_get())
    dirs = [Vector((math.cos(i * 2.39996) * math.sqrt(1 - h * h), math.sin(i * 2.39996) * math.sqrt(1 - h * h), h)) for i, h in ((i, (2 * i + 1) / 96 - 1) for i in range(96))]
    def clear(p, n):
        return any(d.dot(n) > 0.02 and bvh.ray_cast(p + n * 3e-4, d)[0] is None for d in dirs)

    src = o.data.copy()
    n = len(src.polygons)
    seen = np.array([clear(f.center, f.normal) for f in src.polygons])
    tri = arr(src, "polygons", "vertices").astype(int)

    def grow(verts):
        return verts[tri].any(1)

    def verts_of(faces):
        v = np.zeros(len(src.vertices), bool)
        v[tri[faces]] = True
        return v

    for _ in range(3):  # keep a margin, so cuts sit well out of sight when the coat moves
        seen = grow(verts_of(seen))
    # The skirt swings free of the legs in the game. A lid between the two would stretch into a web, so their inner walls stay.
    mid = arr(src, "polygons", "center")
    seen |= (mid[:, 2] > 0.44) & (mid[:, 2] < COAT_TOP - 0.03) & (np.abs(mid[:, 0]) < 0.30) & ~is_hand(mid)
    for attempt in range(40):
        bm = bmesh.new()
        bm.from_mesh(src)
        tag = bm.verts.layers.int.new("src")
        for v in bm.verts:
            v[tag] = v.index
        bm.faces.ensure_lookup_table()
        bmesh.ops.delete(bm, geom=[bm.faces[i] for i in np.nonzero(~seen)[0]], context="FACES")
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
        caps = bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)["faces"]
        caps = bmesh.ops.triangulate(bm, faces=caps)["faces"] if caps else []
        # A lid the player could see is a web across open air. Keep more of the inner wall there and try again.
        bad = np.zeros(len(src.vertices), bool)
        for f in caps:
            c = f.calc_center_median()
            pts = [c] + [c.lerp(v.co, 0.6) for v in f.verts]
            if any(clear(p, s_ * f.normal) for p in pts for s_ in (1, -1)):
                bad[[v[tag] for v in f.verts]] = True
        webs = int(bad.sum())
        for v in bm.verts:  # nor may a lid tangle with the surface: repairing that would dent what can be seen
            if not v.is_manifold or any(f.calc_area() < 1e-10 for f in v.link_faces):
                bad[v[tag]] = True
        print(f"[INNER] try {attempt + 1}: {len(bm.faces)} faces, {webs} web and {int(bad.sum()) - webs} tangled vertices", flush=True)
        if not bad.any():
            break
        for _ in range(2):
            bad = verts_of(grow(bad))
        seen |= grow(bad)
        bm.free()
    else:
        raise RuntimeError("inner walls could not be closed out of sight")
    bm.verts.layers.int.remove(tag)
    bm.to_mesh(o.data)
    print(f"[INNER] {n} -> {len(bm.faces)} faces, {len(caps)} lids, {attempt + 1} tries", flush=True)
    bm.free()


def clean_mesh(o):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=2e-5)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    for _ in range(6):  # decimation can leave edges shared by more than two faces: cut those spots out and close them
        bad = {f for e in bm.edges if len(e.link_faces) != 2 for f in e.link_faces} | {f for f in bm.faces if f.calc_area() < 1e-10}
        bad |= {f for v in bm.verts if v.link_faces and not v.is_manifold for f in v.link_faces}
        if not bad:
            break
        print(f"[CLEAN] {o.name}: cut out and closed {len(bad)} faces", flush=True)
        bmesh.ops.delete(bm, geom=list(bad), context="FACES")
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
        bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)
        bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()
    o.data.polygons.foreach_set("use_smooth", np.ones(len(o.data.polygons), bool))
    o.data.update()


def shipped_bones(path):
    """Rest positions of the shipped rig, so its animation clips fit exactly."""
    b = path.read_bytes()
    j = json.loads(b[20:20 + struct.unpack_from("<I", b, 12)[0]])
    nodes, parent = j["nodes"], {c: i for i, nd in enumerate(j["nodes"]) for c in nd.get("children", [])}
    joints = j["skins"][0]["joints"]

    def world(i):
        m = Matrix.LocRotScale(Vector(nodes[i].get("translation", (0, 0, 0))), None, None)
        q = nodes[i].get("rotation", (0, 0, 0, 1))
        if max(abs(x) for x in q[:3]) > 1e-3:
            raise SystemExit(f"bone {nodes[i]['name']} has a rest rotation; this reader expects none")
        return world(parent[i]) @ m if i in parent else m

    return {nodes[i]["name"]: ((nodes[parent[i]]["name"] if parent.get(i) in joints else None), *world(i).to_translation()) for i in joints
            if not nodes[i]["name"].startswith("coat_")}


def add_back_buttons(o):
    """The scan has two pits low on the back where buttons belong."""
    p = arr(o.data, "vertices", "co")
    bm = bmesh.new()
    bm.from_mesh(o.data)
    made, idx = [], []
    for x, z in BACK_PITS:
        rim = p[(np.hypot(p[:, 0] - x, p[:, 2] - z) < 0.034) & (p[:, 1] > 0)]
        rim = rim[rim[:, 1] > rim[:, 1].max() - 0.02]
        A = np.c_[rim[:, 0] - x, rim[:, 2] - z, np.ones(len(rim))]
        a, b, y = np.linalg.lstsq(A, rim[:, 1], rcond=None)[0]
        c, n = Vector((x, y - 0.001, z)), Vector((-a, 1.0, -b)).normalized()
        vs, _ = rig.add_oriented_dome_to_bm(bm, c, n, radius=0.0185, depth=0.0065, seg=12, rings=3)
        made.append(tuple(c))
        idx.append(vs)
    bm.verts.index_update()
    idx = [v.index for vs in idx for v in vs]
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()
    o.vertex_groups.new(name="_AddedBtnHips").add(idx, 1.0, "REPLACE")
    return made


def add_wicks(o, candles, bones):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    groups = {"_AddedWickHead": [], "_AddedWickChest": []}
    segs = []
    for i, c in enumerate(candles):
        x, y, z = c["pos"]
        lx, lz = (0.0022 if i % 2 else -0.0020), (0.0016 if i % 3 else -0.0018)
        rings = [(x, y - 0.006, z, 0.0021, 0.0021), (x + lx * 0.2, y + 0.004, z + lz * 0.2, 0.0017, 0.0017),
                 (x + lx * 0.6, y + 0.009, z + lz * 0.6, 0.0014, 0.0014), (x + lx, y + 0.0125, z + lz, 0.0010, 0.0010)]
        vs, _ = rig.add_closed_lathe_to_bm(bm, rings, seg=7)
        groups["_AddedWickHead" if c["bone"] == "head" else "_AddedWickChest"].extend(vs)
        h = bones[c["bone"]][1:]
        c["offset"] = [round(a - b, 4) for a, b in zip((x + lx, y + 0.0125, z + lz), h)]
        segs.append(((x, y - 0.006, z), (x + lx, y + 0.0125, z + lz)))
    bm.verts.index_update()
    idx = {k: [v.index for v in vs] for k, vs in groups.items()}
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()
    o.data.polygons.foreach_set("use_smooth", np.ones(len(o.data.polygons), bool))
    for k, v in idx.items():
        o.vertex_groups.new(name=k).add(v, 1.0, "REPLACE")
    return segs


def harden_folds(o):
    """On thin torn cloth a smooth normal averages both sides and can point inwards. Give those folds hard edges."""
    me = o.data
    bm = bmesh.new()
    bm.from_mesh(me)
    n = 0
    for e in bm.edges:
        if e.is_manifold and e.calc_face_angle(0) > math.radians(95):
            e.smooth = False
            n += 1
    bm.to_mesh(me)
    bm.free()
    me.update()
    flat = 0
    for _ in range(3):
        cn = arr(me, "corner_normals", "vector").reshape(-1, 3, 3).sum(1)
        bad = (cn * arr(me, "polygons", "normal")).sum(1) < 0.15
        if not bad.any():
            break
        flat += int(bad.sum())
        for i in np.nonzero(bad)[0]:
            me.polygons[i].use_smooth = False
        me.update()
    print(f"[FOLDS] {n} hard edges, {flat} flat faces", flush=True)


def assign_slots(o, bones, wick_from, sheet, scan):
    """Colour is continuous across slots, so a slot only picks the shader's sheen, clear coat and fine detail."""
    names = ["wax_skin", "corroded_iron", "brocade_coat", "worn_leather"]
    rig.assign_four_materials(o, bones)  # makes the four materials; the faces are set again below
    c = arr(o.data, "polygons", "center")
    x, y, z = np.abs(c[:, 0]), c[:, 1], c[:, 2]
    neck = np.hypot(c[:, 0], -c[:, 1] - 0.025)
    cravat = (x < 0.062) & (-y > 0.048) & (z < 1.425)
    slot = np.full(len(c), 2)
    slot[(z >= 1.345) & (z < 1.515) & (neck <= 0.155) & ~cravat] = 1
    # Wax glows and cloth does not, so on the shoulders the border has to follow the wax itself.
    n = arr(o.data, "polygons", "normal")
    col, _, trust = sheet.look(c, n)
    lum = col @ np.float32([0.2126, 0.7152, 0.0722])
    waxy = (lum > 0.50) & (col[:, 0] - col[:, 2] > 0.10) & (trust > 0.4)
    old = rig.build_hi_wax_checker(scan, rig.get_primary_images(scan.data.materials[0])[0])
    zone = (z > 1.17) & (z < 1.62) & (x > 0.075) & (neck > 0.115)
    for i in np.nonzero(zone)[0]:
        if waxy[i] or old(*map(float, c[i])):
            slot[i] = 0
    slot[(z >= 1.50) | ((z > 1.43) & (neck < 0.080))] = 0
    slot[is_hand(c) & (z < 0.94)] = 0
    slot[z < 0.415] = 3
    tri = arr(o.data, "polygons", "vertices").astype(int)
    for _ in range(4):  # settle ragged borders by majority of touching faces
        votes = np.zeros((len(o.data.vertices), 4))
        for k in range(3):
            np.add.at(votes, (tri[:, k], slot), 1)
        slot = (votes[tri].sum(1) + 0.5 * np.eye(4)[slot]).argmax(1)
    slot[wick_from:] = 0
    o.data.polygons.foreach_set("material_index", slot.astype(np.int32))
    for m in o.data.materials:
        b = m.node_tree.nodes["Principled BSDF"]
        if m.name == "brocade_coat":  # a whisper of sheen; more turns the green chalky
            b.inputs["Sheen Weight"].default_value = 0.10
            b.inputs["Sheen Tint"].default_value = (0.05, 0.07, 0.05, 1.0)
    o.data.update()
    print("[SLOTS] " + " ".join(f"{n}={int((slot == i).sum())}" for i, n in enumerate(names)), flush=True)


# --------------------------------------------------------------------------------------------------------- textures
def bake_from(scene, target, src, kind, sz, samples, image=None, cage=0.005, ray=0.018):
    keep = src.data.materials[0] if src.data.materials else None
    if image is not None:
        m = bpy.data.materials.new("_emit")
        m.use_nodes = True
        nt = m.node_tree
        nt.nodes.clear()
        t, e, out = nt.nodes.new("ShaderNodeTexImage"), nt.nodes.new("ShaderNodeEmission"), nt.nodes.new("ShaderNodeOutputMaterial")
        t.image = image
        nt.links.new(t.outputs[0], e.inputs[0])
        nt.links.new(e.outputs[0], out.inputs[0])
        src.data.materials.clear()
        src.data.materials.append(m)
    dst = bpy.data.images.new(f"_b{kind}", sz, sz, alpha=True, float_buffer=True)
    dst.colorspace_settings.name = "Non-Color"
    rig.bake_pass(scene, target, kind, dst, selected_to_active=True, src_obj=src, samples=samples, margin=0, cage=cage, max_ray=ray)
    a = rig.image_to_np(dst).copy()
    bpy.data.images.remove(dst)
    if image is not None and keep:
        src.data.materials[0] = keep
    return a


def merge_small_islands(me, hidden, limits, least=40):
    """Give every island under `least` triangles to the neighbour it shares the longest border with."""
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    group = [-1] * len(bm.faces)
    members = {}
    for f0 in bm.faces:
        if group[f0.index] >= 0:
            continue
        g, stack = f0.index, [f0]
        group[g] = g
        members[g] = []
        while stack:
            f = stack.pop()
            members[g].append(f)
            for e in f.edges:
                if not e.seam:
                    for h in e.link_faces:
                        if group[h.index] < 0 and hidden[h.index] == hidden[g]:
                            group[h.index] = g
                            stack.append(h)
    def holes(faces):  # 1 for a disc; every hole or handle lowers it
        return len(faces) - len({e for f in faces for e in f.edges}) + len({v for f in faces for v in f.verts})

    def facing(faces):
        return sum((f.normal * f.calc_area() for f in faces), Vector()).normalized()

    def connected(faces):
        left, out = set(faces), []
        while left:
            stack, part = [left.pop()], []
            while stack:
                f = stack.pop()
                part.append(f)
                for e in f.edges:
                    for h in e.link_faces:
                        if h in left:
                            left.remove(h)
                            stack.append(h)
            out.append(part)
        return out

    # An island with a hole cannot be flattened without crushing part of it: halve it until every piece is a disc.
    todo, members = list(members.values()), {}
    while todo:
        faces = todo.pop()
        if holes(faces) == 1 or len(faces) < 3:
            members[faces[0].index] = faces
            continue
        c = np.array([f.calc_center_median()[:] for f in faces])
        axis = np.linalg.svd(c - c.mean(0), full_matrices=False)[2][0]
        side = (c - c.mean(0)) @ axis
        side = side > np.median(side)
        for half in (True, False):
            todo += connected([f for f, k in zip(faces, side) if k == half])
    for g, faces in members.items():
        for f in faces:
            group[f.index] = g

    for limit in limits:  # join small pieces, those facing the same way first
        for g in sorted(members, key=lambda g: len(members[g])):
            while g in members and len(members[g]) < least:
                touch = {}
                for f in members[g]:
                    for e in f.edges:
                        for h in e.link_faces:
                            k = group[h.index]
                            if k != g and hidden[k] == hidden[g]:
                                touch[k] = touch.get(k, 0) + e.calc_length()
                way = facing(members[g])
                fits = (k for k in sorted(touch, key=touch.get, reverse=True)[:6] if way.dot(facing(members[k])) > limit and holes(members[k] + members[g]) == 1)
                to = next(fits, None)
                if to is None or (limit < 0 and len(members[g]) > 12):
                    break
                for f in members[g]:
                    group[f.index] = to
                members[to] += members.pop(g)
                g = to
    for e in bm.edges:
        e.seam = len({group[f.index] for f in e.link_faces}) > 1 or e.is_boundary
    bm.to_mesh(me)
    bm.free()


def islands_of(bm):
    seen = set()
    for f0 in bm.faces:
        if f0 in seen:
            continue
        isl, stack = [], [f0]
        seen.add(f0)
        while stack:
            f = stack.pop()
            isl.append(f)
            for e in f.edges:
                if not e.seam:
                    for g in e.link_faces:
                        if g not in seen:
                            seen.add(g)
                            stack.append(g)
        yield isl


def two_facings(faces):
    """Split a curled piece into the two directions it mostly faces, with a smooth border between them."""
    n = np.array([f.normal[:] for f in faces])
    w = np.array([f.calc_area() for f in faces])[:, None]
    axis = np.linalg.eigh((n * w).T @ n - (n * w).sum(0)[:, None] @ (n * w).sum(0)[None] / w.sum())[1][:, -1]
    d = n @ axis
    a, b = n[d.argmin()], n[d.argmax()]
    for _ in range(8):
        k = (n @ b) > (n @ a)
        if k.all() or not k.any():
            return np.arange(len(faces)) >= len(faces) // 2
        a, b = ((n * w)[m].sum(0) for m in (~k, k))
        a, b = a / (np.linalg.norm(a) + 1e-9), b / (np.linalg.norm(b) + 1e-9)
    at = {f: i for i, f in enumerate(faces)}
    near = [[at[g] for e in f.edges for g in e.link_faces if g in at and g is not f] for f in faces]
    for _ in range(4):
        k = np.array([k[i] if not nb else (sum(k[j] for j in nb) + 0.5 * k[i]) > (len(nb) + 0.5) / 2 for i, nb in enumerate(near)])
    if k.all() or not k.any():
        return np.arange(len(faces)) >= len(faces) // 2
    return k


def split_folded_islands(me, px=192):
    """Draw each island on its own small grid. Where two triangles claim one cell it folds: halve it."""
    bm = bmesh.new()
    bm.from_mesh(me)
    uv, cut = bm.loops.layers.uv.active, 0
    for isl in list(islands_of(bm)):
        t = np.array([[lp[uv].uv[:] for lp in f.loops] for f in isl])
        lo = t.min((0, 1))
        t = (t - lo) / max(np.ptp(t.reshape(-1, 2), 0).max(), 1e-9) * (px - 1)
        grid, twice = np.zeros((px, px), np.uint16), 0
        for tri in t:
            x0, y0 = np.floor(tri.min(0)).astype(int)
            x1, y1 = np.ceil(tri.max(0)).astype(int) + 1
            X, Y = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(y0, y1) + 0.5)
            s = [(tri[(k + 1) % 3, 0] - tri[k, 0]) * (Y - tri[k, 1]) - (tri[(k + 1) % 3, 1] - tri[k, 1]) * (X - tri[k, 0]) for k in range(3)]
            inside = ((s[0] > 1e-6) & (s[1] > 1e-6) & (s[2] > 1e-6)) | ((s[0] < -1e-6) & (s[1] < -1e-6) & (s[2] < -1e-6))
            cell = grid[y0:y1, x0:x1]
            cell += inside[:cell.shape[0], :cell.shape[1]].astype(np.uint16)
        twice = int((grid > 1).sum())
        if twice > 2 and len(isl) > 1:
            cut += 1
            side = two_facings(isl)
            where = {f: int(k) for f, k in zip(isl, side)}
            for f in isl:
                for e in f.edges:
                    if len({where[g] for g in e.link_faces if g in where}) > 1:
                        e.seam = True
    bm.to_mesh(me)
    bm.free()
    return cut


def seen_share(me, body):
    """For each face, the share of outside directions with a clear line of sight."""
    bvh = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())
    dirs = [Vector((math.cos(i * 2.4) * math.sqrt(1 - h * h), math.sin(i * 2.4) * math.sqrt(1 - h * h), h)) for i, h in ((i, (i + 0.5) / 16 - 0.5) for i in range(24))]
    out = np.zeros(len(me.polygons), np.float32)
    for f in me.polygons:
        ds = [d for d in dirs if d.dot(f.normal) > 0.1]
        out[f.index] = sum(bvh.ray_cast(f.center + f.normal * 2e-4, d)[0] is None for d in ds) / max(1, len(ds))
    return out


def unwrap(o, label, relax, method, body, hero=None, hero_scale=1.0):
    """Few, large islands: cut them on a smoothed copy of the shape, then flatten the real shape without folds."""
    only(o)
    me = o.data
    for l in list(me.uv_layers):
        me.uv_layers.remove(l)
    me.uv_layers.new(name="UVMap")
    co, e = arr(me, "vertices", "co"), arr(me, "edges", "vertices", 2).astype(int)
    deg = np.maximum(np.bincount(e.ravel(), minlength=len(co)), 1)[:, None]
    soft = co.copy()
    for _ in range(relax):
        acc = np.zeros_like(soft)
        np.add.at(acc, e[:, 0], soft[e[:, 1]])
        np.add.at(acc, e[:, 1], soft[e[:, 0]])
        soft = 0.4 * soft + 0.6 * acc / deg
    me.vertices.foreach_set("co", soft.ravel())
    me.update()
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(70), island_margin=0.002, area_weight=0.5, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.seams_from_islands()
    bpy.ops.object.mode_set(mode="OBJECT")
    me.vertices.foreach_set("co", co.ravel())
    me.update()
    tri = arr(me, "polygons", "vertices").astype(int)
    seen_by = seen_share(me, body)
    hidden = seen_by < 0.05
    for _ in range(3):  # round the outline of hidden areas, always in favour of what can be seen
        v = np.zeros(len(co))
        np.add.at(v, tri.ravel(), np.repeat(np.where(hidden, 1.0, -1.6), 3))
        hidden = (v[tri] > 0).all(1) & (seen_by < 0.05)
    merge_small_islands(me, hidden, (0.6, 0.3, -0.2))
    tidied = 0
    for attempt in range(24):
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.unwrap(method=method, margin=0.002, iterations=30, no_flip=True)
        bpy.ops.uv.select_all(action="SELECT")
        if method != "MINIMUM_STRETCH":
            bpy.ops.uv.minimize_stretch(fill_holes=True, blend=0.0, iterations=60)
        bpy.ops.object.mode_set(mode="OBJECT")
        cut = split_folded_islands(me)
        print(f"[UV {label}] {cut} islands fold over themselves" + (", cut in half" if cut else ""), flush=True)
        if not cut:
            if tidied == 2:
                break
            tidied += 1  # cutting leaves crumbs: join those that face the same way, then check again
            merge_small_islands(me, hidden, (0.8,) if tidied == 1 else (0.9,))
    else:
        raise RuntimeError("texture islands still overlap")
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode="OBJECT")

    bm = bmesh.new()
    bm.from_mesh(me)
    uv, n, shrunk = bm.loops.layers.uv.active, 0, 0.0
    for isl in islands_of(bm):
        n += 1
        size = hero_scale if hero and sum(map(hero, isl)) > 0.35 * len(isl) else 1.0
        area = sum(f.calc_area() for f in isl)
        if hidden[isl[0].index]:
            size = 0.4  # lining and other places the player never sees
            shrunk += area
        for f in isl:
            for lp in f.loops:
                lp[uv].uv *= size
    bm.to_mesh(me)
    bm.free()
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method="FRACTION", margin=0.003, shape_method="CONCAVE")
    bpy.ops.object.mode_set(mode="OBJECT")
    u = np.array([l.uv[:] for l in me.uv_layers.active.data], np.float32).reshape(-1, 3, 2)
    d1, d2 = u[:, 1] - u[:, 0], u[:, 2] - u[:, 0]
    area = float(np.abs(d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]).sum() / 2)
    # How unevenly each triangle is stretched (1 is perfect), and how many texels a metre gets.
    q = co[arr(me, "polygons", "vertices").astype(int)]
    a, b = q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]
    la = np.maximum(np.linalg.norm(a, axis=1), 1e-9)
    ax = a / la[:, None]
    bx = (b * ax).sum(1)
    by = np.maximum(np.linalg.norm(b - ax * bx[:, None], axis=1), 1e-9)
    J = np.stack([d1 / la[:, None], (d2 - d1 * (bx / la)[:, None]) / by[:, None]], 2)
    sv = np.linalg.svd(J, compute_uv=False)
    w = la * by
    stretched = float(w[sv[:, 0] > 3 * np.maximum(sv[:, 1], 1e-9)].sum() / w.sum())
    dens = np.sqrt(np.maximum(sv[:, 0] * sv[:, 1], 0))
    w = w * ~hidden
    o_ = np.argsort(dens)
    cw = np.cumsum(w[o_]) / w.sum()
    p5, p50 = (dens[o_][np.searchsorted(cw, t)] * 2048 for t in (0.05, 0.5))
    print(f"[UV {label}] {n} islands, {area:.1%} used, {shrunk:.2f} m2 shrunk as hidden, {stretched:.1%} of the surface stretched over 3x, texels/m at 2048: {p5:.0f} (worst 5%), {p50:.0f} (middle)", flush=True)
    return area, stretched, p5 / p50


def match_colour(p, scan_lin, sheet_lin, trust):
    """Recolour the scan's texture to the sheet's palette with a smooth gain measured where both are known."""
    cell = 0.05
    lo = p.min(0) - cell
    shape = tuple(np.ceil((p.max(0) - lo) / cell).astype(int) + 2)
    ijk = ((p - lo) / cell).astype(int)
    flat = np.ravel_multi_index(ijk.T, shape)
    good = trust > 0.8
    num, den = np.zeros((*shape, 3)), np.zeros((*shape, 3))
    for c in range(3):
        num[..., c] = np.bincount(flat[good], sheet_lin[good, c], np.prod(shape)).reshape(shape)
        den[..., c] = np.bincount(flat[good], scan_lin[good, c], np.prod(shape)).reshape(shape)
    n0, d0 = num.sum((0, 1, 2)) * 1e-6, den.sum((0, 1, 2)) * 1e-6
    for _ in range(3):
        for ax in range(3):
            num, den = [a * 0.5 + 0.25 * (np.roll(a, 1, ax) + np.roll(a, -1, ax)) for a in (num, den)]
    gain = np.clip((num + n0) / (den + d0), 0.3, 4.0)
    f = (p - lo) / cell - 0.5
    i0 = np.clip(np.floor(f).astype(int), 0, np.array(shape) - 2)
    t = np.clip(f - i0, 0, 1)
    out = np.zeros_like(scan_lin)
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = np.prod([t[:, k] if q else 1 - t[:, k] for k, q in enumerate((dx, dy, dz))], axis=0)
                out += gain[i0[:, 0] + dx, i0[:, 1] + dy, i0[:, 2] + dz] * w[:, None]
    return np.clip(scan_lin * out, 0, 1)


def seg_dist(p, a, b):
    a, b = np.float32(a), np.float32(b)
    t = np.clip((p - a) @ (b - a) / ((b - a) @ (b - a)), 0, 1)
    return np.linalg.norm(p - a - t[:, None] * (b - a), axis=1)


def make_atlas(scene, target, sibling, scan, master, sheet, detail, wicks, buttons, args, prefix):
    sz = args.tex_size
    for o in (sibling, scan, master):
        o.hide_render = True
    target.hide_render = False
    bx, by, bz, nx_, ny_, nz_, valid = rig.bake_position_and_normal_maps(scene, target, sz)
    P, Nn = np.stack([bx, by, bz], 2)[valid].astype(np.float32), np.stack([nx_, ny_, nz_], 2)[valid].astype(np.float32)
    img, mr, _ = rig.get_primary_images(scan.data.materials[0])
    a = bake_from(scene, target, scan, "EMIT", sz, 1, image=img)
    hit = (a[:, :, 3] > 0.5) & valid
    scan_lin, _ = rig.inpaint_misses(a[:, :, :3], hit, valid, passes=24)
    scan_lin = scan_lin[valid]
    nm = bake_from(scene, target, master, "NORMAL", sz, 4)
    nhit = (nm[:, :, 3] > 0.5) & valid
    flat_n = np.where(nhit[:, :, None], nm[:, :, :3], np.float32([0.5, 0.5, 1.0])) * 2 - 1
    print(f"[ATLAS {prefix}] used={valid.mean():.1%} colour_hits={hit.sum() / valid.sum():.1%} normal_hits={nhit.sum() / valid.sum():.1%}", flush=True)

    col, _, trust = sheet.look(P, Nn)
    sheet_lin = rig.srgb_to_lin(col).astype(np.float32)
    back = match_colour(P, scan_lin, sheet_lin, trust)
    ss = rig.lin_to_srgb(scan_lin)
    lum = lambda c: c @ np.float32([0.2126, 0.7152, 0.0722])
    x, z, f = P[:, 0], P[:, 2], -P[:, 1]
    # Wax that is modelled on the shoulders must stay wax where the drawing has cloth at that spot.
    scan_wax = rig.smoothstep_np(0.36, 0.46, lum(ss)) * rig.smoothstep_np(0.03, 0.055, ss[:, 0] - ss[:, 2]) * rig.smoothstep_np(1.17, 1.22, z) * (1 - rig.smoothstep_np(1.60, 1.63, z)) * rig.smoothstep_np(0.075, 0.095, np.abs(x))
    # So must the drips modelled beside the face, which stand out from the skin but not in colour.
    out = sheet.pick(sheet.stands_out, VIEW_W / 2 + x * PX, VIEW_H - (z - Z0) * PX)[:, 0]
    drip = rig.smoothstep_np(0.0012, 0.0024, out) * (f > 0.03) * (z > 1.535) * (z < 1.70) * (np.abs(x) > 0.060) * (np.abs(x) < 0.082)
    scan_wax = np.maximum(scan_wax, drip)
    wax_col = np.float32([0.60, 0.50, 0.31]) * np.clip(lum(scan_lin) / 0.22, 0.45, 1.35)[:, None]
    k = (scan_wax * (1 - rig.smoothstep_np(0.40, 0.55, lum(col)) * trust))[:, None]
    lin = back * (1 - trust[:, None]) + sheet_lin * trust[:, None]
    lin = lin * (1 - k) + wax_col * k
    # Inside the collar no view reaches, and the skin next to it bleeds in. The scan is dark there: make it iron.
    r_neck = np.hypot(x, f - 0.025)
    inner = (1 - trust) * rig.smoothstep_np(0.060, 0.068, r_neck) * (r_neck < 0.16) * rig.smoothstep_np(1.40, 1.42, z) * (1 - rig.smoothstep_np(1.60, 1.61, z)) * (1 - rig.smoothstep_np(0.36, 0.46, lum(ss)))
    lin = lin * (1 - inner[:, None]) + np.float32([0.050, 0.038, 0.030]) * np.clip(lum(scan_lin) / 0.05, 0.5, 1.6)[:, None] * inner[:, None]

    # Which stuff is this texel made of? Soft masks from colour and place.
    s = rig.lin_to_srgb(lin)
    L, warm, green = lum(s), s[:, 0] - s[:, 2], s[:, 1] - np.maximum(s[:, 0], s[:, 2])
    neck = np.hypot(x, f - 0.025)
    head, hand = (z > 1.50) & (neck < 0.13), is_hand(P)
    wax = rig.smoothstep_np(0.50, 0.62, L) * rig.smoothstep_np(0.10, 0.17, warm) * (z > 1.15)
    wax = np.maximum(np.where(hand, rig.smoothstep_np(0.58, 0.70, L) * rig.smoothstep_np(0.10, 0.17, warm), wax), k[:, 0])
    iron = (1 - rig.smoothstep_np(0.150, 0.172, neck)) * rig.smoothstep_np(1.335, 1.350, z) * (1 - rig.smoothstep_np(1.53, 1.56, z)) * rig.smoothstep_np(0.082, 0.092, neck) * (1 - wax)
    iron *= 1 - ((np.abs(x) < 0.066) & (z < 1.375) & (L > 0.40))
    boot = 1 - rig.smoothstep_np(0.405, 0.420, z)
    skin = np.where(head | hand, 1 - np.maximum(wax, iron), 0)
    coat = np.clip(1 - np.maximum.reduce([wax, iron, boot, skin]), 0, 1)
    eye = np.zeros(len(P))
    for ex, ez in EYES:
        eye = np.maximum(eye, (((x - ex) / 0.0125) ** 2 + ((z - ez) / 0.0055) ** 2 < 1) & (f > 0.05))

    grid = lambda v, fill=0.0: rig_fill(valid, v, fill)
    gx, gy, gz = bx, bz, -by
    tx = ty = 0.0
    lum_s = grid(lum(rig.lin_to_srgb(lin)).astype(np.float32))
    bu, bv = rig.height_to_tangent_bump(lum_s, gx, gy, gz, valid, scale=1.0, max_slope=0.45)
    amount = grid((0.18 * skin + 0.22 * wax + 0.6 * iron + 0.5 * boot + 0.45 * coat).astype(np.float32))
    tx, ty = bu * amount, bv * amount
    for key, mask, tile, tone, bump in (("wax", wax, 0.14, 0.10, 0.15), ("iron", iron, 0.14, 0.45, 0.45), ("leather", boot, 0.18, 0.35, 0.35), ("brocade", coat * (green > -0.03), 0.26, 0.45, 0.22)):
        g = grid(mask.astype(np.float32))
        t = rig.triplanar_sample(detail[key], gx, gy, gz, nx_, nz_, -ny_, tile_m=tile)
        tl = lum(t)
        lin *= (1 + tone * (tl[valid] - tl[valid].mean()) * 2 * mask)[:, None]
        bu, bv = rig.height_to_tangent_bump(tl, gx, gy, gz, valid, scale=bump)
        tx, ty = tx + bu * g, ty + bv * g
    # The sheet is a lit picture, so its colours are brighter than bare cloth. The lantern would bleach them.
    lin = np.clip(lin * (0.72 * coat + 0.85 * (1 - coat))[:, None], 0, 1)

    rough = np.clip(0.88 * coat + 0.48 * wax + 0.60 * skin + 0.52 * iron + 0.58 * boot + (0.45 - L) * 0.18, 0.30, 0.95)
    metal = 0.62 * iron
    brass = coat * rig.smoothstep_np(0.16, 0.24, warm) * rig.smoothstep_np(0.36, 0.46, L) * (f > 0) * (z < 1.40)
    rough = rough - 0.22 * brass
    rough = np.where(eye > 0, 0.12, rough)
    lin = np.where(eye[:, None] > 0, lin * 0.70, lin)
    for c in buttons:
        r = np.linalg.norm(P - np.float32(c), axis=1)
        b = (r < 0.0205) & (Nn[:, 1] > 0.15) & (P[:, 1] > c[1] - 0.001)
        lin[b] = np.float32([0.17, 0.115, 0.042]) * (0.55 + 0.45 * (1 - rig.smoothstep_np(0.013, 0.019, r[b])))[:, None]
        rough[b], metal[b] = 0.42, 0.7
    if wicks:
        W = np.minimum.reduce([seg_dist(np.stack([x, z, f], 1), p0, p1) for p0, p1 in wicks]) < 0.0030
        W &= np.minimum.reduce([np.where(np.hypot(x - p0[0], f - p0[2]) < 0.006, p0[1] + 0.0045 - z, 9) for p0, _ in wicks]) < 0
        lin[W], rough[W], metal[W] = (0.010, 0.008, 0.007), 0.95, 0.0

    # occlusion, with the other half of the body in place
    sibling.hide_render = False
    ao_sz = min(sz, args.orm_size)
    ao_img = bpy.data.images.new(f"_ao{prefix}", ao_sz, ao_sz, alpha=False)
    ao_img.colorspace_settings.name = "Non-Color"
    rig.bake_pass(scene, target, "AO", ao_img, samples=48, margin=8)
    ao = np.clip(0.18 + 0.82 * rig.image_to_np(ao_img)[:, :, 0], 0, 1)
    bpy.data.images.remove(ao_img)

    nrm = np.stack([flat_n[:, :, 0] + tx, flat_n[:, :, 1] + ty, np.maximum(flat_n[:, :, 2], 0.08)], 2)
    nrm /= np.linalg.norm(nrm, axis=2, keepdims=True)
    full = np.ones_like(valid)
    fin = lambda a, bg: rig_dilate(a, valid, full, bg)
    base = fin(rig_fill(valid, rig.lin_to_srgb(lin).astype(np.float32), 0.0), (0.18, 0.16, 0.12))
    nmap = fin((nrm * 0.5 + 0.5).astype(np.float32), (0.5, 0.5, 1.0))
    rm = fin(rig_fill(valid, np.stack([rough, metal], 1).astype(np.float32), 0.0), (0.85, 0.0))
    while rm.shape[0] > ao_sz:
        rm = rig.box_downsample_2x(rm)
    orm = np.dstack([ao, rm])
    print(f"[ATLAS {prefix}] sheet covers {(trust > 0.5).mean():.0%} of texels; mean colour {rig.lin_to_srgb(lin).mean(0).round(3)}", flush=True)
    return (rig.np_to_image(f"wax_servant_{prefix}_baseColor", base, "sRGB"),
            rig.np_to_image(f"wax_servant_{prefix}_normal", nmap),
            rig.np_to_image(f"wax_servant_{prefix}_orm", orm))


def rig_fill(valid, v, fill):
    out = np.full(valid.shape + v.shape[1:], fill, np.float32)
    out[valid] = v
    return out


def rig_dilate(a, valid, full, bg):
    out, done = rig.inpaint_misses(a, valid, full, passes=12)
    out[~done] = np.float32(bg)
    return out


# ---------------------------------------------------------------------------------------------------------- weights
def skirt_vertices(o, bones):
    """Coat below the waist: the leg is hit first from inside the leg. Pieces that hang together get one answer."""
    bvh = BVHTree.FromObject(o, bpy.context.evaluated_depsgraph_get())
    p = arr(o.data, "vertices", "co")
    zone = (p[:, 2] > 0.49) & (p[:, 2] < COAT_TOP) & (np.abs(p[:, 0]) < 0.30) & ~is_hand(p)
    ids = np.nonzero(zone)[0]
    score = np.zeros(len(p))
    for i in ids.tolist():
        co = Vector(p[i])
        sd = "l" if co.x > 0 else "r"
        top, knee = rig.g2b(bones[f"thigh_{sd}"][1:]), rig.g2b(bones[f"shin_{sd}"][1:])
        axis = top.lerp(knee, max(0.0, min(1.0, (top.z - co.z) / (top.z - knee.z))))
        axis.z = co.z
        ray = co - axis
        h = bvh.ray_cast(axis, ray.normalized(), ray.length + 0.01)[0]
        score[i] = h is not None and (h - axis).length < ray.length - 0.006
    e = arr(o.data, "edges", "vertices", 2).astype(int)
    e = e[zone[e].all(1)]
    deg = np.maximum(np.bincount(e.ravel(), minlength=len(p)), 1)
    for _ in range(12):
        near = (np.bincount(e[:, 0], score[e[:, 1]], len(p)) + np.bincount(e[:, 1], score[e[:, 0]], len(p))) / deg
        score[ids] = 0.5 * score[ids] + 0.5 * near[ids]
    coat = score > 0.5
    hangs = coat & (p[:, 2] > COAT_TOP - 0.10)  # cloth is coat only if it hangs from the waist; the rest are folds of the breeches
    own = e[coat[e].all(1)]
    for _ in range(400):
        more = hangs.copy()
        more[own[hangs[own].any(1)]] = True
        if (more == hangs).all():
            break
        hangs = more
    return zone, hangs


def free_skirt(o, bones):
    """Cut the coat from the breeches where the scan joined them, and close both sides, so that it can swing."""
    zone, coat = skirt_vertices(o, bones)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.verts.ensure_lookup_table()
    joins = [f for f in bm.faces if 0 < sum(bool(coat[v.index]) for v in f.verts) < len(f.verts) and max(v.co.z for v in f.verts) < COAT_TOP - 0.06]
    n = len(joins)
    bmesh.ops.delete(bm, geom=joins, context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()
    clean_mesh(o)
    print(f"[SKIRT] cut {n} faces between coat and breeches", flush=True)


def tag_skirt(o, bones):
    zone, coat = skirt_vertices(o, bones)
    out = np.nonzero(coat & zone & (arr(o.data, "vertices", "co")[:, 2] < COAT_TOP))[0].tolist()
    o.vertex_groups.new(name="_ClothSkirt").add(out, 1.0, "REPLACE")
    e = arr(o.data, "edges", "vertices", 2).astype(int)
    z = arr(o.data, "vertices", "co")[:, 2]
    joins = int(((coat[e[:, 0]] != coat[e[:, 1]]) & (z[e].max(1) < COAT_TOP - 0.06)).sum())
    print(f"[SKIRT] {len(out)} vertices hang free, {joins} edges still join them to the breeches", flush=True)
    return out


COAT_ANGLES = (32, 76, 120, 163)  # degrees from the front, one chain each, on both sides
COAT_TOP, COAT_STEP, COAT_JOINTS = 0.90, 0.11, 4
SLIT_TOP = 0.80


def coat_bones(o, skirt):
    """Eight chains of four bones on the cloth, hanging from the hips: coat_<chain>_<joint>, front left round the back to front right."""
    p = arr(o.data, "vertices", "co")[skirt]
    angle, radius = np.degrees(np.arctan2(p[:, 0], -p[:, 1])), np.hypot(p[:, 0], p[:, 1])
    out = {}
    for c, a in enumerate(COAT_ANGLES + tuple(-a for a in reversed(COAT_ANGLES))):
        r = 0.0
        for j in range(COAT_JOINTS):
            h = COAT_TOP - COAT_STEP * j
            w = np.exp(-((angle - a) / 16) ** 2 - ((p[:, 2] - h) / 0.05) ** 2)
            r = max(r, float((w * radius).sum() / w.sum()))  # it never hangs inwards
            out[f"coat_{c}_{j}"] = (f"coat_{c}_{j - 1}" if j else "hips", r * math.sin(math.radians(a)), h, r * math.cos(math.radians(a)))
    return out


def weight_waist(o):
    """Automatic weights let the thighs pull at the waist up to 20 cm above the hip joint, and every step then pinches it. Here the pelvis holds the belt, the spine takes over above it, and the thighs begin below it."""
    name = {g.index: g.name for g in o.vertex_groups}
    p = arr(o.data, "vertices", "co")
    ramp = lambda a, b: rig.smoothstep_np(a, b, p[:, 2])
    leg, up = 1 - ramp(0.80, 0.90), ramp(0.90, 1.12)
    # Below the armpits the sleeves hang apart from the body: what can be reached from the middle without leaving that height is body.
    e = arr(o.data, "edges", "vertices", 2).astype(int)
    low = (p[:, 2] > 0.70) & (p[:, 2] < 1.18)
    e = e[low[e].all(1)]
    body = low & (np.abs(p[:, 0]) < 0.12)
    for _ in range(400):
        more = body.copy()
        more[e[body[e].any(1)]] = True
        if (more == body).all():
            break
        body = more
    n = 0
    for i in np.nonzero((p[:, 2] > 0.80) & (p[:, 2] < 1.30) & (body | ~is_hand(p)))[0].tolist():
        w = {name[g.group]: g.weight for g in o.data.vertices[i].groups}
        total = sum(w.values()) or 1.0
        w = {k: v / total for k, v in w.items()}
        arms = {k: v for k, v in w.items() if k.split("_")[0] in ("upper", "forearm", "hand", "collar")}
        if low[i] and body[i]:
            arms = {}  # a hand hanging beside the coat does not hold it
        elif low[i] or sum(arms.values()) > 0.5:
            continue  # a sleeve, not the body
        legs = {k: v * float(leg[i]) for k, v in w.items() if k.startswith(("thigh", "shin"))}
        high = {k: v for k, v in w.items() if k in ("chest", "neck")}
        rest = 1 - sum(arms.values()) - sum(legs.values()) - sum(high.values())
        new = {**arms, **legs, **high, "spine": rest * float(up[i]), "hips": rest * float(1 - up[i])}
        best = sorted(new.items(), key=lambda kv: -kv[1])[:4]
        total = sum(v for _, v in best)
        for g in [g.group for g in o.data.vertices[i].groups]:
            o.vertex_groups[g].remove([i])
        for k, v in best:
            if v > 1e-4:
                o.vertex_groups[k].add([i], v / total, "REPLACE")
        n += 1
    print(f"[SKIRT] {n} waist vertices reweighted, body reaches {float(np.abs(p[body, 0]).max()):.2f} m from the middle", flush=True)


def weight_legs(o, skirt, bones):
    """Automatic weights gave the middle of a thigh to the shin (15 %), to the other leg (20 %) and to the spine, so the breeches fell in
    as soon as he took a step. A leg belongs to its own side: pelvis, thigh and shin follow each other down it, with one soft bend each,
    and the ankle keeps its girth."""
    p = arr(o.data, "vertices", "co")
    x, z = p[:, 0], p[:, 2]
    names, soft = {g.index: g.name for g in o.vertex_groups}, rig.smoothstep_np
    knee = float(rig.g2b(bones["shin_l"][1:])[2])
    width = 0.006 + 0.044 * soft(0.70, 0.86, z)
    left = np.clip(0.5 + x / (2 * width), 0, 1)
    pelvis, shin = soft(0.76, 0.93, z), 1 - soft(knee - 0.065, knee + 0.065, z)
    new = {"hips": pelvis}
    for s, k in (("l", left), ("r", 1 - left)):
        new[f"thigh_{s}"], new[f"shin_{s}"] = (1 - pelvis) * k * (1 - shin), (1 - pelvis) * k * shin
    foot = 1 - soft(0.075, 0.175, z)
    much = 1 - soft(0.86, 0.93, z)  # the belt keeps what it has
    skip, n = set(skirt), 0
    for i in np.nonzero((much > 0) & (np.abs(x) < 0.30) & ~is_hand(p))[0].tolist():
        if i in skip:
            continue
        old = {names[g.group]: g.weight for g in o.data.vertices[i].groups}
        if sum(v for k, v in old.items() if k.startswith(("upper", "forearm", "hand"))) > 0.3:
            continue  # a cuff
        total = sum(old.values()) or 1.0
        toe = sum(v for k, v in old.items() if k.startswith("toe"))
        toe /= toe + sum(v for k, v in old.items() if k.startswith("foot")) + 1e-6
        lows = {sd: new[f"shin_{sd}"][i] * foot[i] for sd in "lr"}
        w = {k: old.get(k, 0) / total * (1 - much[i]) + (float(new[k][i]) * much[i] if k in new else 0) for k in old.keys() | new.keys()}
        for sd, low in lows.items():
            w[f"shin_{sd}"] -= low * much[i]
            for k, share in ((f"foot_{sd}", 1 - toe), (f"toe_{sd}", toe)):
                w[k] = w.get(k, 0) + low * share * much[i]
        best = sorted(w.items(), key=lambda kv: -kv[1])[:4]
        total = sum(v for _, v in best)
        for g in [g.group for g in o.data.vertices[i].groups]:
            o.vertex_groups[g].remove([i])
        for k, v in best:
            if v > 1e-4:
                o.vertex_groups[k].add([i], float(v / total), "REPLACE")
        n += 1
    print(f"[WEIGHTS] {n} leg vertices, knee at {knee:.2f} m", flush=True)


def weight_shells(o, wicks):
    """The iron collar, the cloth and the wax are shells a few millimetres thick. If the two sides follow the bones a little
    differently, the dark inside comes through the outside as soon as he bends his neck. Iron and candles ride on the chest and do not bend;
    everywhere else on the shoulders a vertex takes the mean of what lies within 15 mm, on both sides."""
    from mathutils.kdtree import KDTree
    p = arr(o.data, "vertices", "co")
    names = [g.name for g in o.vertex_groups]
    W = np.zeros((len(p), len(names)), np.float32)
    for v in o.data.vertices:
        for g in v.groups:
            W[v.index, g.group] = g.weight
    W /= np.maximum(W.sum(1, keepdims=True), 1e-6)
    iron = np.zeros(len(p), bool)
    for f in o.data.polygons:
        if f.material_index == 1:
            iron[list(f.vertices)] = True
    for (x, z, f), _ in wicks:
        if z < 1.56:
            iron |= (np.hypot(p[:, 0] - x, -p[:, 1] - f) < 0.024) & (p[:, 2] > z - 0.050) & (p[:, 2] < z + 0.03)
    neck = np.hypot(p[:, 0], -p[:, 1] - 0.025)
    W[iron] = 0
    W[iron, names.index("chest")] = 1
    near = np.nonzero((p[:, 2] > 1.20) & (p[:, 2] < 1.56) & (neck > 0.080))[0]
    tree = KDTree(len(near))
    for i in near.tolist():
        tree.insert(p[i], i)
    tree.balance()
    new = {}
    for i in near[~iron[near]].tolist():
        hit = tree.find_range(p[i], 0.015)
        k = np.float32([1 - (d / 0.015) ** 2 + 1e-3 for _, _, d in hit])
        w = (W[[j for _, j, _ in hit]] * k[:, None]).sum(0) / k.sum()
        w[np.argsort(w)[:-4]] = 0
        new[i] = w / w.sum()
    for i, w in new.items():
        W[i] = w
    # The rest of him is hollow too, a few millimetres thick: each point meets the one straight behind it halfway.
    from mathutils.bvhtree import BVHTree
    faces = [tuple(f.vertices) for f in o.data.polygons]
    tree, pairs = BVHTree.FromPolygons([v.co for v in o.data.vertices], faces), []
    for v in o.data.vertices:
        if not iron[v.index]:
            hit, _, f, d = tree.ray_cast(v.co - v.normal * 2e-4, -v.normal, 0.009)
            if hit is not None and v.index not in faces[f]:
                k = [1 / ((hit - o.data.vertices[j].co).length + 1e-4) for j in faces[f]]
                pairs.append((v.index, faces[f], np.float32(k) / sum(k)))
    for _ in range(6):
        W2 = W.copy()
        for i, f, k in pairs:
            W2[i] = (W[i] + (W[list(f)] * k[:, None]).sum(0)) / 2
        W = W2
    for i, _, _ in pairs:
        w = W[i].copy()
        w[np.argsort(w)[:-4]] = 0
        new[i] = w / w.sum()
    for i in set(np.nonzero(iron)[0].tolist()) | set(new):
        w = new.get(i, W[i])
        for g in [g.group for g in o.data.vertices[i].groups]:
            o.vertex_groups[g].remove([i])
        for g in np.nonzero(w > 1e-4)[0].tolist():
            o.vertex_groups[g].add([i], float(w[g]), "REPLACE")
    print(f"[WEIGHTS] {int(iron.sum())} iron and candle vertices ride on the chest, {len(new)} others share weights with what lies behind them", flush=True)


def weight_coat(o, skirt):
    n = len(COAT_ANGLES)
    groups = {g.index: g for g in o.vertex_groups}
    for i in skirt:
        v = o.data.vertices[i]
        x, y, z = v.co
        for g in [g.group for g in v.groups]:
            groups[g].remove([i])
        a = math.degrees(math.atan2(abs(x), -y))
        u = float(np.interp(a, COAT_ANGLES, range(n)))
        c, k = min(int(u), n - 2), u - min(int(u), n - 2)
        side = lambda c: c if x >= 0 else 2 * n - 1 - c
        round_ = {side(c): 1 - k, side(c + 1): k}
        if a > COAT_ANGLES[-1]:  # one piece above the slit, two tails below it
            over = 0.5 * (a - COAT_ANGLES[-1]) / (180 - COAT_ANGLES[-1]) * float(rig.smoothstep_np(SLIT_TOP - 0.05, SLIT_TOP, np.array([z]))[0])
            round_ = {side(n - 1): 1 - over, 2 * n - 1 - side(n - 1): over}
        t = max(0.0, min(COAT_JOINTS - 1.0, (COAT_TOP - z) / COAT_STEP - 0.5))
        j, f = min(int(t), COAT_JOINTS - 2), t - min(int(t), COAT_JOINTS - 2)
        free = float(rig.smoothstep_np(0.0, 0.05, np.array([COAT_TOP - z]))[0])
        w = {f"coat_{c}_{jj}": wc * wj * free for c, wc in round_.items() for jj, wj in ((j, 1 - f), (j + 1, f))}
        w["hips"] = 1 - free
        best = sorted(w.items(), key=lambda kv: -kv[1])[:4]
        total = sum(k for _, k in best)
        for name, k in best:
            if k > 1e-4:
                (o.vertex_groups.get(name) or o.vertex_groups.new(name=name)).add([i], k / total, "REPLACE")


def main():
    args = parse()
    t0 = time.time()
    rig.clear_scene()
    cache = args.views / "meshes.blend"
    if args.views_only:
        return render_views(load_scan(args.input), args.views)
    sheet = Sheet(args.views)
    if args.rebuild_mesh or not cache.exists():
        scan = load_scan(args.input)
        master, pre = build_master(scan, sheet, args)
        bpy.data.libraries.write(str(cache), {scan, master, pre})
    else:
        with bpy.data.libraries.load(str(cache)) as (src, dst):
            dst.objects = src.objects
        scan, master, pre = (bpy.data.objects[n] for n in ("_Scan", "_Master", "_Pre"))
        for o in (scan, master, pre):
            bpy.context.scene.collection.objects.link(o)
    bones = shipped_bones(args.shipped)
    free_skirt(pre, bones)
    obj = build_game_mesh(pre, args.tris)
    bpy.data.objects.remove(pre)
    print(f"[TIME] meshes {time.time() - t0:.0f}s", flush=True)

    candles = json.loads((args.views / "candles.json").read_text())
    buttons = add_back_buttons(obj)
    body_faces = len(obj.data.polygons)
    wicks = add_wicks(obj, candles, bones)
    harden_folds(obj)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    open_e, nonman = sum(e.is_boundary for e in bm.edges), sum(not e.is_manifold for e in bm.edges)
    bm.free()
    tris = len(obj.data.polygons)
    rig.gate(args, final_tris=(tris, tris < 23800), boundary=(open_e, open_e == 0), non_manifold=(nonman, nonman == 0))
    assign_slots(obj, bones, body_faces, sheet, scan)
    if args.mesh_only:
        return

    detail = {k: rig.load_detail_tex_np(TEX / f"{f}_albedo.jpg") for k, f in (("wax", "melted_funerary_wax"), ("iron", "warden_oxidized_iron"), ("leather", "oxblood_glove_leather"), ("brocade", "wax_servant_brocade"))}
    scene = bpy.context.scene
    pa, pb = rig.make_subset_proxy(obj, "_A", {0, 1}), rig.make_subset_proxy(obj, "_B", {2, 3})
    normals = arr(obj.data, "corner_normals", "vector").reshape(-1, 3, 3)
    for p in (pa, pb):  # bake against the exact normals the game will use, also along material borders
        ids = np.array([d.value for d in p.data.attributes["_orig_f"].data])
        p.data.normals_split_custom_set(normals[ids].reshape(-1, 3).tolist())
    face = lambda f: f.calc_center_median().z > 1.50 and f.calc_center_median().y < -0.01
    ua = unwrap(pa, "A", args.relax, args.unwrap, obj, face, 1.4)
    ub = unwrap(pb, "B", args.relax, args.unwrap, obj)
    for k, (used, stretched, low) in (("a", ua), ("b", ub)):
        rig.gate(args, **{f"uv_area_{k}": (round(used, 3), used < 0.85), f"stretched_{k}": (round(stretched, 3), stretched < 0.03), f"thin_texels_{k}": (round(low, 2), low > 0.60)})
    if args.uv_only:
        bpy.data.libraries.write(str(args.views / "uv.blend"), {pa, pb})
        return
    rig.copy_proxy_uvs_to_main(obj, pa)
    rig.copy_proxy_uvs_to_main(obj, pb)
    obj.hide_render = True
    for target, sibling, prefix, slots in ((pa, pb, "A", (0, 1)), (pb, pa, "B", (2, 3))):
        imgs = make_atlas(scene, target, sibling, scan, master, sheet, detail, wicks if prefix == "A" else None, buttons, args, prefix)
        for s in slots:
            rig.wire_mat_textures(obj.data.materials[s], *imgs, 1.0)
        print(f"[TIME] atlas {prefix} {time.time() - t0:.0f}s", flush=True)
    obj.hide_render = False
    for o in (pa, pb, scan, master):
        bpy.data.objects.remove(o, do_unlink=True)

    arm = rig.build_armature("wax_servant_arm", bones)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    skirt = tag_skirt(obj, bones)
    left = rig.verify_and_fix_weights(obj, bones)
    rig.gate(args, fixed_residual=(left, left == 0))
    chains = coat_bones(obj, skirt)
    weight_waist(obj)
    weight_legs(obj, skirt, bones)
    weight_shells(obj, wicks)
    weight_coat(obj, skirt)
    only(arm)
    bpy.ops.object.mode_set(mode="EDIT")
    for name, (parent, *at) in chains.items():
        eb = arm.data.edit_bones.new(name)
        eb.head = rig.g2b(at)
        eb.tail = eb.head + Vector((0, 0, 0.08))
        eb.parent = arm.data.edit_bones[parent]
    for eb in arm.data.edit_bones:
        eb.use_connect = False
        eb.tail = eb.head + Vector((0, 0, 0.08))
        eb.roll = 0.0
    bpy.ops.object.mode_set(mode="OBJECT")
    obj.select_set(True)

    args.out.parent.mkdir(parents=True, exist_ok=True)
    for q in (82, 76, 70, 64, 58):
        bpy.ops.export_scene.gltf(filepath=str(args.out), export_format="GLB", use_selection=True, export_yup=True, export_apply=True,
                                  export_normals=True, export_tangents=True, export_skins=True, export_all_influences=False,
                                  export_image_format="WEBP", export_image_quality=q, export_image_webp_fallback=False)
        mb = args.out.stat().st_size / 2 ** 20
        print(f"[EXPORT] quality {q}: {mb:.2f} MB", flush=True)
        if mb <= args.max_raw_mb:
            break
    print("[CANDLES] GLB_TAPER_OFFSETS for engine/src/ai/waxPlaceholder.js:", flush=True)
    for c in (c for c in candles if not c.get("unlit")):
        print(f"  ['{c['bone']}', {', '.join(f'{v:.4f}' for v in c['offset'])}], // {c['name']}", flush=True)
    print(f"[DONE] {tris} tris, {time.time() - t0:.0f}s", flush=True)


if __name__ == "__main__":
    main()
