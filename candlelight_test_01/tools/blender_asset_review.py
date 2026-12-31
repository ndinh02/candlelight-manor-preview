"""Blender half of review_asset.py: neutral studio views plus geometry, texture and UV measurements.

  blender -b --factory-startup --python-exit-code 1 -P blender_asset_review.py -- in.glb out_dir enemy|hand|prop [size]

Writes <view>.png files and metrics.json. It only measures; review_asset.py decides what passes.
"""
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

GAP = 0.002  # parts further apart than this, with no triangles crossing, count as separate


def meshes():
    shapes = {b.custom_shape for a in bpy.data.objects if a.type == "ARMATURE" for b in a.pose.bones if b.custom_shape}
    return [o for o in bpy.data.objects if o.type == "MESH" and o not in shapes and not any(c.name == "glTF_not_exported" for c in o.users_collection)]


def islands(obs):
    """Connected pieces of the welded meshes, in world space, plus edge and face faults."""
    out, faults = [], dict(boundary_edges=0, non_manifold_edges=0, zero_area_faces=0, tris=0)
    for o in obs:
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bm.transform(o.matrix_world)
        bmesh.ops.triangulate(bm, faces=bm.faces[:])
        faults["tris"] += len(bm.faces)
        faults["zero_area_faces"] += sum(f.calc_area() < 1e-10 for f in bm.faces)
        bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
        for e in bm.edges:
            n = len(e.link_faces)
            faults["boundary_edges"] += n == 1
            faults["non_manifold_edges"] += n > 2
        bm.verts.index_update()
        co, seen = [v.co.copy() for v in bm.verts], set()
        for f in bm.faces:
            if f in seen:
                continue
            stack, tris = [f], []
            seen.add(f)
            while stack:
                c = stack.pop()
                tris.append(tuple(v.index for v in c.verts))
                for g in (g for e in c.edges for g in e.link_faces if g not in seen):
                    seen.add(g)
                    stack.append(g)
            used = sorted({i for t in tris for i in t})
            at = {v: i for i, v in enumerate(used)}
            pts = [co[i] for i in used]
            mat = o.material_slots[f.material_index].name if o.material_slots else o.name
            out.append(dict(mat=mat, pts=pts, tris=len(tris), bvh=BVHTree.FromPolygons(pts, [tuple(at[i] for i in t) for t in tris]),
                            lo=[min(p[k] for p in pts) for k in range(3)], hi=[max(p[k] for p in pts) for k in range(3)]))
        bm.free()
    return out, faults


def distance(a, b, limit):
    if any(a["lo"][k] - limit > b["hi"][k] or b["lo"][k] - limit > a["hi"][k] for k in range(3)):
        return limit
    if a["bvh"].overlap(b["bvh"]):
        return 0.0
    best = limit
    for p, q in ((a, b), (b, a)):
        for v in p["pts"]:
            d = q["bvh"].find_nearest(v, best)[3]
            if d is not None and d < best:
                best = d
    return best


def buried(group, body):
    """True when every way out of the group's middle runs into the back of the body's surface: it is under the skin, unseen."""
    pts = [v for p in group for v in p["pts"]]
    mid = sum(pts, Vector()) / len(pts)
    for way in ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)):
        way = Vector(way)
        hits = [h for q in body if (h := q["bvh"].ray_cast(mid, way))[0] is not None]
        if not hits or min(hits, key=lambda h: h[3])[1].dot(way) <= 0:
            return False
    return True


def floating(parts):
    """Groups of pieces that touch each other but not the largest group."""
    root = list(range(len(parts)))

    def find(i):
        while root[i] != i:
            i = root[i]
        return i

    for i in range(len(parts)):
        for j in range(i):
            if find(i) != find(j) and distance(parts[i], parts[j], GAP * 1.001) <= GAP:
                root[find(i)] = find(j)
    groups = defaultdict(list)
    for i in range(len(parts)):
        groups[find(i)].append(parts[i])
    ranked = sorted(groups.values(), key=lambda g: -sum(p["tris"] for p in g))
    out = []
    for g in ranked[1:]:
        others = [q for h in ranked if h is not g for q in h]
        gap = min(distance(p, q, 0.5) for p in g for q in others)
        out.append(dict(material=g[0]["mat"], pieces=len(g), tris=sum(p["tris"] for p in g), gap_mm=round(gap * 1000, 1), buried=buried(g, ranked[0]),
                        centre=[round(sum(p[k] for q in g for p in q["pts"]) / sum(len(q["pts"]) for q in g), 3) for k in range(3)]))
    return out


def base_image(mat):
    p = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None) if mat and mat.node_tree else None
    todo = [l.from_node for l in p.inputs["Base Color"].links] if p else []
    while todo:
        n = todo.pop()
        if n.type == "TEX_IMAGE" and n.image:
            return n.image
        todo += [l.from_node for i in n.inputs for l in i.links]
    return None


def surfaces(obs, grid=1024):
    """Texture size, texel density and UV overlap per base colour image."""
    mats, hits, outside, count = {}, {}, defaultdict(int), defaultdict(int)
    dens = defaultdict(list)
    for o in obs:
        me = o.data
        me.calc_loop_triangles()
        uv = me.uv_layers.active
        for t in me.loop_triangles:
            m = o.material_slots[t.material_index].material if o.material_slots else None
            name = m.name if m else "none"
            if name not in mats:
                img = base_image(m)
                mats[name] = dict(image=img.name if img else None, size=list(img.size) if img else [0, 0])
            key = mats[name]["image"]
            if not key or not uv:
                continue
            q = np.array([uv.data[i].uv[:] for i in t.loops])
            uv_area = abs((q[1, 0] - q[0, 0]) * (q[2, 1] - q[0, 1]) - (q[2, 0] - q[0, 0]) * (q[1, 1] - q[0, 1])) / 2
            a, b, c = (o.matrix_world @ me.vertices[i].co for i in t.vertices)
            area = (b - a).cross(c - a).length / 2
            w, h = mats[name]["size"]
            if area > 1e-10:
                dens[name].append((math.sqrt(uv_area * w * h / area), area))
            count[key] += 1
            if q.min() < -0.005 or q.max() > 1.005:
                outside[key] += 1
                continue
            g = hits.setdefault(key, np.zeros((grid, grid), np.uint8))
            p = q * grid - 0.5
            x0, y0 = np.maximum(np.ceil(p.min(0)).astype(int), 0)
            x1, y1 = np.minimum(np.floor(p.max(0)).astype(int), grid - 1)
            if x1 < x0 or y1 < y0:
                continue
            X, Y = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
            s = [(p[j, 0] - p[i, 0]) * (Y - p[i, 1]) - (p[j, 1] - p[i, 1]) * (X - p[i, 0]) for i, j in ((0, 1), (1, 2), (2, 0))]
            inside = np.all([k > 1e-4 for k in s], 0) | np.all([k < -1e-4 for k in s], 0)
            g[y0:y1 + 1, x0:x1 + 1] += inside.astype(np.uint8)
    for name, v in dens.items():
        v.sort()
        half, acc = sum(a for _, a in v) / 2, 0
        for d, a in v:
            acc += a
            if acc >= half:
                mats[name]["texels_per_m"] = round(d)
                break
    atlases = {}
    for key, n in count.items():
        g = hits.get(key)
        used = int((g > 0).sum()) if g is not None else 0
        atlases[key] = dict(outside_pct=round(100 * outside[key] / n, 1), used_pct=round(100 * used / grid ** 2, 1),
                            overlap_pct=round(100 * int((g > 1).sum()) / used, 2) if used else 0.0)
    return mats, atlases


def studio(lo, hi, size):
    s = bpy.context.scene
    s.render.engine = "BLENDER_EEVEE" if bpy.app.version >= (5, 0) or bpy.app.version < (4, 2) else "BLENDER_EEVEE_NEXT"
    s.render.resolution_x = s.render.resolution_y = size
    s.render.image_settings.file_format = "PNG"
    s.view_settings.view_transform = "Standard"
    s.eevee.taa_render_samples = 16
    s.world = bpy.data.worlds.new("Review")
    s.world.use_nodes = True
    s.world.node_tree.nodes["Background"].inputs[0].default_value = (0.2, 0.2, 0.2, 1)
    mid, span = (lo + hi) / 2, max(hi - lo)
    # Lit from every side, below included: this is for finding faults, not for mood.
    for at, power in (((-1.4, -2.0, 1.3), 60), ((1.6, -1.6, 0.6), 32), ((1.2, 2.1, 1.2), 46), ((-1.4, 1.7, 0.5), 25), ((0, -0.4, -2.0), 22)):
        d = bpy.data.lights.new("L", "AREA")
        d.energy, d.size = power * span * span, 1.8 * span
        l = bpy.data.objects.new("L", d)
        s.collection.objects.link(l)
        l.location = mid + Vector(at) * span
        l.rotation_euler = (mid - l.location).to_track_quat("-Z", "Y").to_euler()
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    s.collection.objects.link(cam)
    cam.data.lens, cam.data.clip_start = 75, 0.005
    s.camera = cam
    return cam


def main():
    a = sys.argv[sys.argv.index("--") + 1:]
    src, out, kind, size = a[0], Path(a[1]), a[2], int(a[3]) if len(a) > 3 else 640
    out.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=src)
    arm = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
    if arm:
        arm.data.pose_position = "REST"
    bpy.context.view_layer.update()
    obs = meshes()
    parts, faults = islands(obs)
    lo = Vector([min(p["lo"][k] for p in parts) for k in range(3)])
    hi = Vector([max(p["hi"][k] for p in parts) for k in range(3)])
    mats, atlases = surfaces(obs)
    bone = {b.name: arm.matrix_world @ b.head_local for b in arm.data.bones} if arm else {}

    mid, dim = (lo + hi) / 2, hi - lo
    span = max(dim) * 1.08
    shots = {"front": (mid, (0, -1, 0.03), span), "back": (mid, (0, 1, 0.03), span), "side": (mid, (1, 0, 0.03), span),
             "three_quarter": (mid, (-0.65, -0.76, 0.2), span), "low": (mid, (-0.35, -0.85, -0.45), span), "top": (mid, (-0.3, -0.55, 1.1), span)}
    if kind == "hand":
        shots = {"dorsal": (mid, (0, 0, 1), span), "palm": (mid, (0, 0, -1), span), "side": (mid, (1, 0, 0.02), span), "other_side": (mid, (-1, 0, 0.02), span),
                 "three_quarter": (mid, (0.65, 0.45, 0.6), span), "wrist": (mid, (0.4, -0.9, 0.3), span)}
    if kind == "enemy" and "head" in bone:
        base = bone.get("neck", bone["head"]).z - 0.06
        c = Vector((bone["head"].x, bone["head"].y, (base + hi.z) / 2))
        tall = max(hi.z - base, 0.3) * 1.15
        shots["head"], shots["head_low"] = (c, (-0.18, -0.98, 0.05), tall), (c, (-0.1, -0.85, -0.55), tall)
    if kind == "enemy" and "hand_l" in bone:
        shots["hand"] = (bone["hand_l"] + Vector((0, 0, -0.05)), (0.35, -0.92, 0.12), 0.34)

    cam = studio(lo, hi, size)

    def shoot(name, at, way, wide):
        cam.location = at + Vector(way).normalized() * (wide / 2 / math.tan(cam.data.angle / 2) + wide * 0.25)
        cam.rotation_euler = (at - cam.location).to_track_quat("-Z", "Y").to_euler()
        bpy.context.scene.render.filepath = str(out / f"{name}.png")
        bpy.ops.render.render(write_still=True)

    for name, shot in shots.items():
        shoot(name, *shot)
    clay = bpy.data.materials.new("Clay")
    clay.use_nodes = True
    clay.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.35, 0.35, 0.35, 1)
    clay.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.7
    for o in obs:
        for slot in o.material_slots:
            slot.material = clay
    for name in [n for n in ("three_quarter", "back", "head", "hand") if n in shots]:
        shoot(f"clay_{name}", *shots[name])

    (out / "metrics.json").write_text(json.dumps(dict(
        blender=bpy.app.version_string, size_m=[round(v, 4) for v in dim], pieces=len(parts), floating=floating(parts),
        **faults, materials=mats, atlases=atlases), indent=1))


main()
