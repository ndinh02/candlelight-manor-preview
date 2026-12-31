#!/usr/bin/env python3
"""
Candlelight Manor — Conformal Marvelous Designer / CLO 3D Cloth-Tailoring Module (Blender 4.0.2).

Preserves 100% of TRELLIS.2's sculpted head, face, wax cascades, iron gorget, shoulders,
lapels, sleeves, multi-pleat cravat, waistcoat front, wrist ruffles, wax hands, and boots,
while applying genuine 2D-pattern sewing + Blender Cloth physics where it transforms silhouette
and fabric realism:
  1. Dress-form breeches trim: tapers ONLY old fused clay lower coat-skirts (y=0.43..0.89)
     into clean anatomical breeches (never touching upper torso/shoulders/sleeves/cravat!).
  2. BVH-fitted 4-panel sewn cutaway 18th-century frock-coat skirts (y=0.46..0.945):
     top rows anchor flush to the measured waist ring r_waist(theta), side/back virtual
     sewing springs close seams cleanly with open center-back vent (y < 0.80), draped via
     Blender Cloth solver over smooth analytical thigh colliders.
  3. 2 BVH-conformal stitched hip pocket flaps (y=0.835..0.915) + 2 BVH-conformal turned-back
     gauntlet cuffs (y=0.965..1.070) raycast straight onto the real sleeve surface.
  4. High-poly upper-coat & sleeve Blender Cloth tension-fold baker (`_UpperClothHi`):
     subdivided copy of real upper coat/sleeves run through cloth physics + seam grooves,
     joined into `cloth_hi` for the 2048x2048 Atlas B normal bake!
"""
import math
import numpy as np
import bpy
import bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def _g2b(x, y, z):
    """glTF (x, y, z) -> Blender (x, -z, y)."""
    return Vector((x, -z, y))


def _smoothstep(a, b, x):
    if b == a:
        return 1.0 if x >= b else 0.0
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3.0 - 2.0 * t)


def _lerp(a, b, t):
    return a + (b - a) * t


def _lerp_vec(a, b, t):
    return a * (1.0 - t) + b * t


def _sample_polyline(pts, t):
    t = max(0.0, min(1.0, t))
    segs = [pts[i + 1] - pts[i] for i in range(len(pts) - 1)]
    lens = [s.length for s in segs]
    tot = sum(lens) or 1.0
    target = t * tot
    acc = 0.0
    for i, ln in enumerate(lens):
        if acc + ln >= target or i == len(lens) - 1:
            lt = (target - acc) / max(ln, 1e-6)
            return _lerp_vec(pts[i], pts[i + 1], max(0.0, min(1.0, lt)))
        acc += ln
    return pts[-1].copy()


def _polyline_tangent(pts, t):
    p0 = _sample_polyline(pts, max(0.0, t - 0.02))
    p1 = _sample_polyline(pts, min(1.0, t + 0.02))
    d = p1 - p0
    return d.normalized() if d.length > 1e-6 else Vector((0.0, 0.0, -1.0))


def _arm_frame(axis_pts, t, side_sgn):
    c = _sample_polyline(axis_pts, t)
    tan = _polyline_tangent(axis_pts, t)
    fwd_ref = Vector((0.0, -1.0, 0.0))
    out_dir = fwd_ref.cross(tan)
    if out_dir.length < 1e-4:
        out_dir = Vector((side_sgn, 0.0, 0.0))
    out_dir.normalize()
    if out_dir.x * side_sgn < 0.0:
        out_dir = -out_dir
    fwd_dir = tan.cross(out_dir).normalized()
    if fwd_dir.y > 0.0:
        fwd_dir = -fwd_dir
    return c, tan, out_dir, fwd_dir


def _measure_axis_centers(obj, y_low=0.35, y_high=0.42):
    out = {}
    for side, sgn in (("l", 1.0), ("r", -1.0)):
        pts = [(v.co.x, v.co.z, -v.co.y) for v in obj.data.vertices if y_low <= v.co.z <= y_high and v.co.x * sgn > 0.02]
        if pts:
            arr = np.array(pts, dtype=np.float32)
            out[side] = (float(arr[:, 0].mean()), float(arr[:, 2].mean()))
        else:
            out[side] = (sgn * 0.14, -0.01)
    return out


def _measure_arm_axes(obj):
    axes = {}
    sample_ys = [1.38, 1.30, 1.24, 1.18, 1.12, 1.06, 1.00, 0.96]
    defaults_l = [
        (0.215, 1.38, -0.020), (0.275, 1.30, 0.000), (0.285, 1.24, -0.006),
        (0.292, 1.18, 0.006), (0.305, 1.12, 0.012), (0.355, 1.06, 0.048),
        (0.365, 1.00, 0.052), (0.366, 0.96, 0.058),
    ]
    verts_g = np.array([(v.co.x, v.co.z, -v.co.y) for v in obj.data.vertices], dtype=np.float32)
    for side, sgn in (("l", 1.0), ("r", -1.0)):
        pts = []
        for i, yb in enumerate(sample_ys):
            xmin = 0.18 if yb >= 1.33 else 0.21
            m = (np.abs(verts_g[:, 1] - yb) < 0.022) & (verts_g[:, 0] * sgn > xmin)
            if m.sum() >= 6:
                sub = verts_g[m]
                cx = float(0.5 * (sub[:, 0].min() + sub[:, 0].max()))
                cz = float(0.5 * (sub[:, 2].min() + sub[:, 2].max()))
                if yb >= 1.33:
                    cx = sgn * min(abs(cx), 0.232)
                pts.append(_g2b(cx, yb, cz))
            else:
                dx, dy, dz = defaults_l[i]
                pts.append(_g2b(sgn * dx, dy, dz))
        for _ in range(2):
            sm = [pts[0]]
            for i in range(1, len(pts) - 1):
                sm.append(pts[i] * 0.5 + (pts[i - 1] + pts[i + 1]) * 0.25)
            sm.append(pts[-1])
            pts = sm
        axes[side] = pts
    return axes


def prepare_dress_form_and_trim_body(body_obj, is_wax_fn=None):
    """Trim ONLY old fused clay lower coat-skirts (y=0.43..0.89) into clean anatomical breeches.

    Does NOT touch the upper torso, shoulders, lapels, sleeves, cravat, wax cascades,
    iron gorget, head, waistcoat front, wrist ruffles, wax hands, or boots!
    """
    bm = bmesh.new()
    bm.from_mesh(body_obj.data)
    bm.verts.ensure_lookup_table()

    leg_low = _measure_axis_centers(body_obj, 0.35, 0.42)
    leg_hi = {"l": (0.095, 0.022), "r": (-0.095, 0.022)}
    arm_axes = _measure_arm_axes(body_obj)

    skirt_shifted = set()
    new_pos = [v.co.copy() for v in bm.verts]

    for v in bm.verts:
        gx, gy, gz = v.co.x, v.co.z, -v.co.y
        ax = abs(gx)
        if not (0.41 <= gy <= 0.89):
            continue
        # Protect hanging hands/fingertips (|x| > 0.265) from being pulled inward toward thighs
        if ax > 0.265:
            continue
        # Protect front waistcoat tip & inner crotch
        if gz > 0.08 and gy > 0.78 and ax < 0.095:
            continue
        w = _smoothstep(0.41, 0.46, gy) * (1.0 - _smoothstep(0.83, 0.89, gy))
        if w <= 1e-3:
            continue
        side = "l" if gx >= 0.0 else "r"
        t = max(0.0, min(1.0, (gy - 0.40) / 0.48))
        cx = _lerp(leg_low[side][0], leg_hi[side][0], t)
        cz = _lerp(leg_low[side][1], leg_hi[side][1], t)
        rx = _lerp(0.068, 0.092, t)
        rz = _lerp(0.072, 0.094, t)
        dx = (gx - cx) / rx
        dz = (gz - cz) / rz
        rad = math.hypot(dx, dz)
        if rad > 1.0:
            target_gx = cx + (dx / rad) * rx
            target_gz = cz + (dz / rad) * rz
            target_gx = max(0.008, target_gx) if side == "l" else min(-0.008, target_gx)
            if gz > 0.08 and gy > 0.76 and ax < 0.11:
                w *= 1.0 - _smoothstep(0.76, 0.85, gy)
            new_pos[v.index] = _g2b(_lerp(gx, target_gx, w * 0.96), gy, _lerp(gz, target_gz, w * 0.96))
            skirt_shifted.add(v.index)

    for v in bm.verts:
        v.co = new_pos[v.index]

    for _ in range(3):
        nxt = {}
        for vi in skirt_shifted:
            v = bm.verts[vi]
            nbs = [e.other_vert(v).co for e in v.link_edges]
            if nbs:
                nxt[vi] = v.co * 0.45 + (sum(nbs, Vector((0, 0, 0))) / len(nbs)) * 0.55
        for vi, p in nxt.items():
            bm.verts[vi].co = p

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(body_obj.data)
    bm.free()
    body_obj.data.update()
    print(f"[DRESSFORM] Trimmed breeches verts={len(skirt_shifted)} (upper torso/shoulders/sleeves/cravat kept 100% intact)", flush=True)
    return arm_axes


def _add_tube_collider(bm, pts_fn, n_u=14, n_v=10):
    rings = [[bm.verts.new(pts_fn(iu / float(n_u), iv / float(n_v - 1))) for iu in range(n_u)] for iv in range(n_v)]
    for iv in range(n_v - 1):
        for iu in range(n_u):
            inext = (iu + 1) % n_u
            bm.faces.new((rings[iv][iu], rings[iv][inext], rings[iv + 1][inext], rings[iv + 1][iu]))
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])


def _build_leg_collider():
    """Smooth analytical thigh/breeches collider tubes so draped coat tails never snag."""
    bm = bmesh.new()
    for side_sgn in (1.0, -1.0):
        def leg_pt(tu, tv, sgn=side_sgn):
            gy = _lerp(0.38, 0.92, tv)
            cx = sgn * _lerp(0.132, 0.095, tv)
            cz = _lerp(-0.008, 0.022, tv)
            rx = _lerp(0.078, 0.104, tv)
            rz = _lerp(0.082, 0.106, tv)
            ang = tu * math.pi * 2.0
            return _g2b(cx + math.sin(ang) * rx, gy, cz + math.cos(ang) * rz)

        _add_tube_collider(bm, leg_pt, n_u=14, n_v=10)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("_LegCollider_mesh")
    bm.to_mesh(mesh)
    bm.free()
    col = bpy.data.objects.new("_ClothCollider", mesh)
    bpy.context.collection.objects.link(col)
    col.hide_viewport = False
    col.hide_render = True
    mod = col.modifiers.new("Collision", "COLLISION")
    mod.settings.thickness_outer = 0.010
    mod.settings.thickness_inner = 0.018
    mod.settings.cloth_friction = 12.0
    mod.settings.damping = 0.45
    return col


def _create_panel_grid(bm, uv_layer, part_layer, part_id, nu, nv, pos_fn, uv_rect):
    u0, v0, u1, v1 = uv_rect
    grid = [[bm.verts.new(pos_fn(iu / float(nu - 1), iv / float(nv - 1))) for iu in range(nu)] for iv in range(nv)]
    faces = []
    for iv in range(nv - 1):
        for iu in range(nu - 1):
            f = bm.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))
            f[part_layer] = part_id
            uvs = [
                (_lerp(u0, u1, iu / float(nu - 1)), _lerp(v0, v1, iv / float(nv - 1))),
                (_lerp(u0, u1, (iu + 1) / float(nu - 1)), _lerp(v0, v1, iv / float(nv - 1))),
                (_lerp(u0, u1, (iu + 1) / float(nu - 1)), _lerp(v0, v1, (iv + 1) / float(nv - 1))),
                (_lerp(u0, u1, iu / float(nu - 1)), _lerp(v0, v1, (iv + 1) / float(nv - 1))),
            ]
            for lp, uv_val in zip(f.loops, uvs):
                lp[uv_layer].uv = uv_val
            faces.append(f)
    return grid, faces


def _add_sewing_edges(bm, verts_a, verts_b, pairs_out):
    created = 0
    for va, vb in zip(verts_a, verts_b):
        if va == vb:
            continue
        if any(e.other_vert(va) == vb for e in va.link_edges):
            continue
        bm.edges.new((va, vb))
        pairs_out.append((va, vb))
        created += 1
    return created


def _simulate_cloth_object(obj, scene, frames=34, quality=7, mass=0.42, tension=18.0, comp=18.0,
                           shear=10.0, bending=1.5, sewing=True, sewing_force=22.0, shrink=0.0,
                           pin_group=None, use_collision=True):
    cm = obj.modifiers.new("Cloth", "CLOTH")
    s = cm.settings
    s.quality = quality
    s.mass = mass
    s.air_damping = 2.0
    s.tension_stiffness = tension
    s.compression_stiffness = comp
    s.shear_stiffness = shear
    s.bending_stiffness = bending
    s.tension_damping = 10.0
    s.compression_damping = 10.0
    s.shear_damping = 10.0
    s.bending_damping = 1.4
    s.use_sewing_springs = sewing
    if sewing:
        s.sewing_force_max = sewing_force
    s.shrink_min = shrink
    if pin_group:
        s.vertex_group_mass = pin_group
    cs = cm.collision_settings
    cs.use_collision = use_collision
    cs.distance_min = 0.004
    cs.collision_quality = 4
    cs.use_self_collision = False

    scene.frame_start = 1
    scene.frame_end = frames
    scene.frame_set(1)
    for f in range(2, frames + 1):
        scene.frame_set(f)

    deps = bpy.context.evaluated_depsgraph_get()
    eval_obj = obj.evaluated_get(deps)
    eval_mesh = eval_obj.to_mesh()
    coords = [v.co.copy() for v in eval_mesh.vertices]
    eval_obj.to_mesh_clear()

    obj.modifiers.remove(cm)
    for i, co in enumerate(coords):
        if i < len(obj.data.vertices):
            obj.data.vertices[i].co = co
    obj.data.update()


def _finalize_simulated_shell(obj, weld_pairs_idx=None, relax_iters=2):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()

    seam_vert_objs = set()
    bare_edges = [e for e in bm.edges if len(e.link_faces) == 0]
    for e in bare_edges:
        seam_vert_objs.add(e.verts[0])
        seam_vert_objs.add(e.verts[1])
    if bare_edges:
        bmesh.ops.delete(bm, geom=bare_edges, context="EDGES")

    merged_verts = set()
    if weld_pairs_idx:
        pair_objs = [(bm.verts[ia], bm.verts[ib]) for ia, ib in weld_pairs_idx if ia < len(bm.verts) and ib < len(bm.verts)]
        for va, vb in pair_objs:
            if not va.is_valid or not vb.is_valid or va == vb:
                continue
            if (va.co - vb.co).length < 0.055:
                mid = (va.co + vb.co) * 0.5
                bmesh.ops.pointmerge(bm, verts=[va, vb], merge_co=mid)
                if va.is_valid:
                    merged_verts.add(va)
                elif vb.is_valid:
                    merged_verts.add(vb)

    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    bm.verts.index_update()

    for _ in range(relax_iters):
        nxt = {}
        for v in bm.verts:
            if len(v.link_edges) >= 3 and not any(len(e.link_faces) == 1 for e in v.link_edges):
                nbs = [e.other_vert(v).co for e in v.link_edges]
                nxt[v.index] = v.co * 0.65 + (sum(nbs, Vector((0, 0, 0))) / len(nbs)) * 0.35
        for vi, p in nxt.items():
            bm.verts[vi].co = p

    seam_flags = np.zeros(len(bm.verts), dtype=np.float32)
    hem_flags = np.zeros(len(bm.verts), dtype=np.float32)
    for v in seam_vert_objs:
        if v.is_valid and 0 <= v.index < len(bm.verts):
            seam_flags[v.index] = 1.0
    for v in merged_verts:
        if v.is_valid and 0 <= v.index < len(bm.verts):
            seam_flags[v.index] = 1.0
    for e in bm.edges:
        if len(e.link_faces) == 1:
            hem_flags[e.verts[0].index] = 1.0
            hem_flags[e.verts[1].index] = 1.0

    for v in bm.verts:
        vi = v.index
        if seam_flags[vi] < 0.5 and any(seam_flags[e.other_vert(v).index] >= 0.99 for e in v.link_edges):
            seam_flags[vi] = 0.5
        if hem_flags[vi] < 0.5 and any(hem_flags[e.other_vert(v).index] >= 0.99 for e in v.link_edges):
            hem_flags[vi] = 0.5

    seam_l = bm.verts.layers.float.get("_seam_prox") or bm.verts.layers.float.new("_seam_prox")
    hem_l = bm.verts.layers.float.get("_hem_prox") or bm.verts.layers.float.new("_hem_prox")
    for v in bm.verts:
        v[seam_l] = float(seam_flags[v.index])
        v[hem_l] = float(hem_flags[v.index])

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()


def _sample_waist_radius_curve(body_obj):
    """Build smooth BVH-measured r_waist(theta) curve around the real coat waist (y=0.91..0.95).

    Starts rays at r=0.255 (inside the air gap between torso and wrists/hands) and rejects
    any hit outside |x| < 0.245 so forearms never stretch the skirt side panels.
    """
    deps = bpy.context.evaluated_depsgraph_get()
    bvh = BVHTree.FromObject(body_obj, deps)
    thetas = np.linspace(-math.pi, math.pi, 73)
    radii = []
    for th in thetas:
        rs = []
        for y_s in (0.915, 0.935, 0.955):
            orig = _g2b(math.sin(th) * 0.255, y_s, math.cos(th) * 0.255)
            d = (_g2b(0.0, y_s, 0.0) - orig).normalized()
            hit, _, _, _ = bvh.ray_cast(orig, d, 0.20)
            if hit is not None and abs(hit.x) < 0.245:
                r_hit = math.hypot(hit.x, -hit.y)
                if 0.11 <= r_hit <= 0.240:
                    rs.append(r_hit)
        radii.append(float(np.median(rs)) if rs else 0.195)
    r_arr = np.clip(np.array(radii, dtype=np.float32), 0.135, 0.236)
    # Periodic smoothing so skirt top edge wraps seamlessly onto the waist seam with zero ripple
    for _ in range(4):
        r_arr = 0.5 * r_arr + 0.25 * (np.roll(r_arr, 1) + np.roll(r_arr, -1))
    print(f"[CLOTH] r_waist min={r_arr.min():.3f} max={r_arr.max():.3f} front={r_arr[36]:.3f} sideL={r_arr[54]:.3f} back={r_arr[0]:.3f}", flush=True)
    return thetas, r_arr


def _create_skirt_sim_object(body_obj):
    """Draft 4-panel sewn & flared cutaway frock-coat skirts anchored flush onto r_waist(theta)."""
    thetas, r_waist = _sample_waist_radius_curve(body_obj)
    r_waist_ext = lambda th: float(np.interp(((th + math.pi) % (2.0 * math.pi)) - math.pi, thetas, r_waist))

    bm = bmesh.new()
    uv_l = bm.loops.layers.uv.new("UV_Pattern")
    part_l = bm.faces.layers.int.new("_cloth_part")

    nu, nv = 10, 12
    y_bot, y_top = 0.46, 0.945
    gap_side = 0.032
    gap_back = 0.020

    def hem_wave(ang, gy, side_sgn):
        if gy > 0.54:
            return 0.0
        w = _smoothstep(0.54, 0.46, gy)
        return w * (0.009 * math.sin(ang * 5.0 + side_sgn * 0.8) + 0.005 * math.cos(ang * 9.0))

    def panel_pt(tu, tv, side_sgn, is_back):
        gy = _lerp(y_bot, y_top, tv)
        drop_t = 1.0 - tv  # 0 at waist seam, 1 at floating hem

        if not is_back:
            # Cutaway sweeps cleanly open from +/-34° at waist to +/-68° at hem
            front_ang = _lerp(math.radians(34.0), math.radians(68.0), drop_t ** 0.85)
            ang = _lerp(front_ang, math.pi * 0.50 - gap_side, tu)
        else:
            # Open center-back vent slit below y=0.80
            vent_gap = gap_back + _smoothstep(0.82, 0.46, gy) * 0.070
            ang = _lerp(math.pi * 0.50 + gap_side, math.pi - vent_gap, tu)

        rw = r_waist_ext(side_sgn * ang)
        # Top row (tv=1.0) hugs +2 mm outside real waist seam (no bald gray band); lower skirt flares +44..58 mm over breeches
        if tv >= 0.90:
            radial_off = _lerp(0.008, 0.002, (tv - 0.90) / 0.10)
        else:
            flare = (drop_t ** 0.80) * (0.058 if is_back else 0.044)
            pleat = (drop_t ** 1.1) * (0.018 if is_back else 0.010) * math.sin(tu * math.pi) * (0.7 + 0.5 * math.sin(tu * math.pi * 3.0))
            radial_off = 0.008 + flare + pleat

        r = rw + radial_off
        gy_hem = gy + hem_wave(ang, gy, side_sgn)
        return _g2b(side_sgn * math.sin(ang) * r, gy_hem, math.cos(ang) * r)

    fl, _ = _create_panel_grid(bm, uv_l, part_l, 1, nu, nv, lambda tu, tv: panel_pt(tu, tv, 1.0, False), (0.02, 0.04, 0.24, 0.68))
    fr, _ = _create_panel_grid(bm, uv_l, part_l, 1, nu, nv, lambda tu, tv: panel_pt(tu, tv, -1.0, False), (0.26, 0.04, 0.48, 0.68))
    bl, _ = _create_panel_grid(bm, uv_l, part_l, 1, nu, nv, lambda tu, tv: panel_pt(tu, tv, 1.0, True), (0.50, 0.04, 0.73, 0.68))
    br, _ = _create_panel_grid(bm, uv_l, part_l, 1, nu, nv, lambda tu, tv: panel_pt(tu, tv, -1.0, True), (0.75, 0.04, 0.98, 0.68))

    bm.faces.ensure_lookup_table()
    for grid in (fr, br):
        for iv in range(nv - 1):
            for iu in range(nu - 1):
                f = next((fc for fc in grid[iv][iu].link_faces if grid[iv + 1][iu + 1] in fc.verts), None)
                if f is not None:
                    f.normal_flip()

    sew_pairs = []
    # Side seams full height y=0.46..0.945
    _add_sewing_edges(bm, [fl[iv][-1] for iv in range(nv)], [bl[iv][0] for iv in range(nv)], sew_pairs)
    _add_sewing_edges(bm, [fr[iv][-1] for iv in range(nv)], [br[iv][0] for iv in range(nv)], sew_pairs)
    # Center-back seam above vent slit (y=0.80..0.945)
    vent_iv_min = int((0.80 - y_bot) / (y_top - y_bot) * (nv - 1))
    _add_sewing_edges(bm, [bl[iv][-1] for iv in range(vent_iv_min, nv)], [br[iv][-1] for iv in range(vent_iv_min, nv)], sew_pairs)

    # Pin top 2 waist-seam rows EXCEPT outer seam corner endpoints so sewing springs pull shut cleanly!
    pin_verts = []
    for grid in (fl, fr, bl, br):
        pin_verts.extend(grid[-1][1:-1])
        pin_verts.extend(grid[-2][1:-1])

    bm.verts.index_update()
    weld_pairs_idx = [(va.index, vb.index) for va, vb in sew_pairs]
    pin_idxs = list({v.index for v in pin_verts if v.is_valid})

    mesh = bpy.data.meshes.new("_SkirtSim_mesh")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("_SkirtSim", mesh)
    bpy.context.collection.objects.link(obj)
    pin = obj.vertex_groups.new(name="Pin")
    pin.add(pin_idxs, 1.0, "REPLACE")
    print(f"[CLOTH] Skirts 4-panel drafted: verts={len(mesh.vertices)} faces={len(mesh.polygons)} sew_pairs={len(weld_pairs_idx)} pinned={len(pin_idxs)}", flush=True)
    return obj, weld_pairs_idx


def _create_pocket_flaps_on_skirt(skirt_obj):
    deps = bpy.context.evaluated_depsgraph_get()
    bvh = BVHTree.FromObject(skirt_obj, deps)

    bm = bmesh.new()
    uv_l = bm.loops.layers.uv.new("UV_Pattern")
    part_l = bm.faces.layers.int.new("_cloth_part")

    nu, nv = 6, 3
    uv_rects = [(0.02, 0.72, 0.24, 0.84), (0.26, 0.72, 0.48, 0.84)]
    pin_verts = []
    for idx, side_sgn in enumerate((1.0, -1.0)):
        def flap_pt(tu, tv, sgn=side_sgn):
            ang = _lerp(0.68, 1.24, tu)
            gy = _lerp(0.835, 0.915, tv) - 0.010 * (1.0 - tv) * math.sin(tu * math.pi)
            orig = _g2b(sgn * math.sin(ang) * 0.46, gy, math.cos(ang) * 0.46)
            dir_v = (_g2b(0.0, gy, 0.0) - orig).normalized()
            hit, nrm, _, _ = bvh.ray_cast(orig, dir_v, 0.40)
            if hit is not None:
                return hit + nrm * _lerp(0.0085, 0.0038, tv)
            return _g2b(sgn * math.sin(ang) * 0.23, gy, math.cos(ang) * 0.19)

        grid, _ = _create_panel_grid(bm, uv_l, part_l, 3, nu, nv, flap_pt, uv_rects[idx])
        if side_sgn < 0:
            for iv in range(nv - 1):
                for iu in range(nu - 1):
                    f = next((fc for fc in grid[iv][iu].link_faces if grid[iv + 1][iu + 1] in fc.verts), None)
                    if f is not None:
                        f.normal_flip()
        pin_verts.extend(grid[-1])

    bm.verts.index_update()
    pin_idxs = [v.index for v in pin_verts if v.is_valid]
    mesh = bpy.data.meshes.new("_FlapsSim_mesh")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("_FlapsSim", mesh)
    bpy.context.collection.objects.link(obj)
    pin = obj.vertex_groups.new(name="Pin")
    pin.add(pin_idxs, 1.0, "REPLACE")
    return obj


def _create_bvh_cuffs_sim_object(body_obj, arm_axes):
    """Draft sleek BVH-conformal turned-back gauntlet cuffs fitted directly onto the real sleeves!

    Filters hits to reject the torso (|x| < 0.265 or dist > 0.088 or back-facing) and smooths
    each ring periodically so the cuffs never sprout inward fins toward the hips.
    """
    deps = bpy.context.evaluated_depsgraph_get()
    bvh = BVHTree.FromObject(body_obj, deps)

    bm = bmesh.new()
    uv_l = bm.loops.layers.uv.new("UV_Pattern")
    part_l = bm.faces.layers.int.new("_cloth_part")

    nu, nv = 16, 5
    uv_rects = {"l": (0.50, 0.72, 0.73, 0.96), "r": (0.75, 0.72, 0.98, 0.96)}
    pin_verts = []
    for side, sgn in (("l", 1.0), ("r", -1.0)):
        pts = arm_axes[side]
        # Pre-sample clean sleeve radii per (iv, iu) ring with torso hit rejection
        ring_frames = []
        ring_radii = []
        for iv in range(nv):
            tv = iv / float(nv - 1)
            t_axis = _lerp(0.96, 0.72, tv)
            c, _, out_dir, fwd_dir = _arm_frame(pts, t_axis, sgn)
            ring_frames.append((c, out_dir, fwd_dir, tv))
            raw_r = []
            for iu in range(nu - 1):
                ang = (iu / float(nu - 1)) * math.pi * 2.0
                radial = out_dir * math.sin(ang) + fwd_dir * math.cos(ang)
                orig = c + radial * 0.115
                hit, nrm, _, _ = bvh.ray_cast(orig, -radial, 0.095)
                if (
                    hit is not None
                    and abs(hit.x) >= 0.265
                    and (hit - c).length <= 0.088
                    and nrm.dot(radial) >= 0.15
                ):
                    r_val = (hit - c).dot(radial)
                    if 0.036 <= r_val <= 0.084:
                        raw_r.append(r_val)
                    else:
                        raw_r.append(None)
                else:
                    raw_r.append(None)
            valid = [rv for rv in raw_r if rv is not None]
            fallback = float(np.median(valid)) if valid else 0.058
            fallback = max(0.044, min(0.076, fallback))
            arr = np.array([fallback if rv is None else rv for rv in raw_r], dtype=np.float32)
            # Clamp outliers near fallback and smooth periodically around the forearm
            arr = np.clip(arr, max(0.040, fallback - 0.018), min(0.080, fallback + 0.018))
            for _ in range(2):
                arr = 0.5 * arr + 0.25 * (np.roll(arr, 1) + np.roll(arr, -1))
            ring_radii.append(arr)

        def cuff_pt(tu, tv, _rf=ring_frames, _rr=ring_radii):
            iv = min(nv - 1, max(0, int(round(tv * (nv - 1)))))
            iu = int(round(tu * (nu - 1))) % (nu - 1)
            c, out_dir, fwd_dir, rtv = _rf[iv]
            ang = (iu / float(nu - 1)) * math.pi * 2.0
            radial = out_dir * math.sin(ang) + fwd_dir * math.cos(ang)
            off = _lerp(0.004, 0.014, rtv)
            return c + radial * (float(_rr[iv][iu]) + off)

        grid, _ = _create_panel_grid(bm, uv_l, part_l, 3, nu, nv, cuff_pt, uv_rects[side])
        for iv in range(nv):
            bmesh.ops.pointmerge(bm, verts=[grid[iv][0], grid[iv][-1]], merge_co=grid[iv][0].co)
        pin_verts.extend(grid[0])

    bm.verts.index_update()
    pin_idxs = list({v.index for v in pin_verts if v.is_valid and v.index >= 0})
    mesh = bpy.data.meshes.new("_CuffsSim_mesh")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("_CuffsSim", mesh)
    bpy.context.collection.objects.link(obj)
    pin = obj.vertex_groups.new(name="Pin")
    pin.add(pin_idxs, 1.0, "REPLACE")
    return obj


def _build_upper_coat_cloth_hi(body_obj, is_wax_fn=None):
    """Run Blender Cloth physics on a subdivided copy of the real upper coat + sleeves
    to bake genuine cloth tension folds (elbows/armpits/chest/waist) + tailored seam grooves!
    """
    scene = bpy.context.scene
    up = body_obj.copy()
    up.data = body_obj.data.copy()
    up.name = "_UpperClothHi"
    bpy.context.collection.objects.link(up)
    up.hide_viewport = False
    up.hide_render = True

    bm = bmesh.new()
    bm.from_mesh(up.data)
    drop = []
    for f in bm.faces:
        c = f.calc_center_median()
        gx, gy, gz = c.x, c.z, -c.y
        ax = abs(gx)
        rad_n = math.hypot(gx, gz - 0.025)
        is_upper_coat = (0.90 <= gy <= 1.42)
        is_gor = (1.335 <= gy <= 1.52 and rad_n <= 0.160)
        is_cravat = (ax < 0.068 and gz > 0.048 and gy >= 1.24)
        is_waistcoat = (ax < 0.082 and gz > 0.055 and gy < 1.35)
        is_hand = (ax > 0.295 and gy < 0.965)
        is_wax = (gy >= 1.24 and is_wax_fn is not None and is_wax_fn(c.x, c.y, c.z))
        if not is_upper_coat or is_gor or is_cravat or is_waistcoat or is_hand or is_wax:
            drop.append(f)
    if drop:
        bmesh.ops.delete(bm, geom=drop, context="FACES")
    bm.to_mesh(up.data)
    bm.free()
    up.data.update()

    if len(up.data.polygons) < 100:
        bpy.data.objects.remove(up, do_unlink=True)
        return None

    bpy.ops.object.select_all(action="DESELECT")
    up.select_set(True)
    bpy.context.view_layer.objects.active = up
    sub = up.modifiers.new("Subsurf", "SUBSURF")
    sub.levels = 1
    sub.render_levels = 1
    bpy.ops.object.modifier_apply(modifier=sub.name)

    # Pin border loop + shoulder top so cloth settles into authentic tension folds without drifting!
    bm = bmesh.new()
    bm.from_mesh(up.data)
    bm.verts.index_update()
    pin_idxs = []
    for v in bm.verts:
        is_border = any(len(e.link_faces) == 1 for e in v.link_edges)
        if is_border or v.co.z >= 1.38:
            pin_idxs.append(v.index)
    bm.free()
    pin = up.vertex_groups.new(name="Pin")
    if pin_idxs:
        pin.add(pin_idxs, 1.0, "REPLACE")

    # Gentle cloth tension wrinkle pass (no heavy collision needed since pinned at border)
    _simulate_cloth_object(
        up, scene, frames=14, quality=5, mass=0.38,
        tension=16.0, comp=16.0, shear=9.0, bending=1.1,
        sewing=False, shrink=-0.018, pin_group="Pin", use_collision=False,
    )

    # Sculpt subtle recessed tailored seam grooves along side seams, center-back seam & under-arm seams
    bm = bmesh.new()
    bm.from_mesh(up.data)
    bm.normal_update()
    for v in bm.verts:
        gx, gy, gz = v.co.x, v.co.z, -v.co.y
        ax = abs(gx)
        d_back = ax if (gz < -0.02 and 0.90 <= gy <= 1.36) else 1.0
        d_side = abs(gz - 0.015) if (0.15 < ax < 0.25 and 0.90 <= gy <= 1.24) else 1.0
        if d_back < 0.006 or d_side < 0.006:
            v.co -= v.normal * 0.0012
        elif d_back < 0.012 or d_side < 0.012:
            v.co += v.normal * 0.0005
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(up.data)
    bm.free()
    for p in up.data.polygons:
        p.use_smooth = True
    up.data.update()
    up.hide_viewport = True
    print(f"[CLOTH_UPPER_HI] tris={len(up.data.polygons)} verts={len(up.data.vertices)}", flush=True)
    return up


def _tag_cloth_skin_groups(obj):
    for name in ("_ClothSkirt", "_ClothSleeveL", "_ClothSleeveR"):
        if name not in obj.vertex_groups:
            obj.vertex_groups.new(name=name)

    bm = bmesh.new()
    bm.from_mesh(obj.data)
    part_l = bm.faces.layers.int.get("_cloth_part")
    buckets = {"_ClothSkirt": set(), "_ClothSleeveL": set(), "_ClothSleeveR": set()}
    for f in bm.faces:
        pid = f[part_l] if part_l is not None else 0
        for v in f.verts:
            if pid == 1 or (pid == 3 and abs(v.co.x) < 0.27 and v.co.z < 0.96):
                buckets["_ClothSkirt"].add(v.index)
            elif pid == 3:
                buckets["_ClothSleeveL" if v.co.x >= 0 else "_ClothSleeveR"].add(v.index)
    bm.free()
    for name, idxs in buckets.items():
        if idxs:
            obj.vertex_groups[name].add(sorted(idxs), 1.0, "REPLACE")


def _make_hi_bake_source(single_shell_obj, upper_hi=None):
    hi = single_shell_obj.copy()
    hi.data = single_shell_obj.data.copy()
    hi.name = "_ClothHiBake"
    bpy.context.collection.objects.link(hi)
    hi.hide_viewport = False
    hi.hide_render = True

    bpy.ops.object.select_all(action="DESELECT")
    hi.select_set(True)
    bpy.context.view_layer.objects.active = hi

    sub = hi.modifiers.new("Subsurf", "SUBSURF")
    sub.levels = 1
    sub.render_levels = 1
    bpy.ops.object.modifier_apply(modifier=sub.name)

    bm = bmesh.new()
    bm.from_mesh(hi.data)
    bm.normal_update()
    seam_l = bm.verts.layers.float.get("_seam_prox")
    if seam_l is not None:
        for v in bm.verts:
            sp = v[seam_l]
            if sp > 0.85:
                v.co -= v.normal * 0.0014
            elif 0.30 < sp <= 0.85:
                v.co += v.normal * 0.0007
    bm.to_mesh(hi.data)
    bm.free()
    hi.data.update()

    sol = hi.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.0045
    sol.offset = 0.0
    sol.use_rim = True
    bpy.ops.object.modifier_apply(modifier=sol.name)

    bm = bmesh.new()
    bm.from_mesh(hi.data)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(hi.data)
    bm.free()
    for p in hi.data.polygons:
        p.use_smooth = True
    hi.data.update()

    if upper_hi is not None:
        upper_hi.hide_viewport = False
        bpy.ops.object.select_all(action="DESELECT")
        hi.select_set(True)
        upper_hi.select_set(True)
        bpy.context.view_layer.objects.active = hi
        bpy.ops.object.join()
    hi.hide_viewport = True
    return hi


def _make_lo_game_mesh(single_shell_obj):
    lo = single_shell_obj
    lo.name = "_ClothTailored"
    bpy.ops.object.select_all(action="DESELECT")
    lo.select_set(True)
    bpy.context.view_layer.objects.active = lo

    tmp_mats = []
    lo.data.materials.clear()
    for mn in ("_sol0", "_sol1", "_sol2"):
        tm = bpy.data.materials.new(mn)
        lo.data.materials.append(tm)
        tmp_mats.append(tm)

    sol = lo.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.0045
    sol.offset = 0.0
    sol.use_rim = True
    sol.material_offset = 1
    sol.material_offset_rim = 2
    bpy.ops.object.modifier_apply(modifier=sol.name)

    bm = bmesh.new()
    bm.from_mesh(lo.data)
    side_l = bm.faces.layers.int.get("_cloth_side") or bm.faces.layers.int.new("_cloth_side")
    for f in bm.faces:
        f[side_l] = int(f.material_index)
        f.material_index = 0
    bmesh.ops.triangulate(bm, faces=bm.faces)
    zero_f = [f for f in bm.faces if f.calc_area() < 1e-10]
    if zero_f:
        bmesh.ops.delete(bm, geom=zero_f, context="FACES")
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    nm = sum(1 for e in bm.edges if not e.is_manifold)
    bd = sum(1 for e in bm.edges if e.is_boundary)
    bm.to_mesh(lo.data)
    bm.free()

    lo.data.materials.clear()
    for tm in tmp_mats:
        bpy.data.materials.remove(tm)

    bpy.ops.object.select_all(action="DESELECT")
    lo.select_set(True)
    bpy.context.view_layer.objects.active = lo
    bpy.ops.mesh.customdata_custom_splitnormals_clear()
    lo.data.validate(verbose=False, clean_customdata=True)
    for p in lo.data.polygons:
        p.use_smooth = True
    lo.data.update()
    print(f"[CLOTH_LO] tris={len(lo.data.polygons)} verts={len(lo.data.vertices)} boundary={bd} non_manifold={nm}", flush=True)
    return lo


def build_wax_servant_tailored_clothes(body_obj, arm_axes, is_wax_fn=None, target_lo_tris=3300):
    scene = bpy.context.scene
    collider = _build_leg_collider()

    # 1. BVH-fitted 4-panel sewn cutaway frock-coat skirts anchored flush to real waist ring
    skirt_obj, skirt_pairs = _create_skirt_sim_object(body_obj)
    _simulate_cloth_object(
        skirt_obj, scene, frames=34, quality=7, mass=0.42,
        tension=18.0, comp=18.0, shear=10.0, bending=1.5,
        sewing=True, sewing_force=22.0, shrink=0.0,
        pin_group="Pin", use_collision=True,
    )
    _finalize_simulated_shell(skirt_obj, weld_pairs_idx=skirt_pairs, relax_iters=2)

    # 2. BVH-conformal stitched hip pocket flaps draped over the settled skirts
    flaps_obj = _create_pocket_flaps_on_skirt(skirt_obj)
    _simulate_cloth_object(
        flaps_obj, scene, frames=10, quality=5, mass=0.40,
        tension=24.0, comp=24.0, shear=12.0, bending=3.5,
        sewing=False, pin_group="Pin", use_collision=False,
    )
    _finalize_simulated_shell(flaps_obj, weld_pairs_idx=None, relax_iters=1)

    # 3. BVH-conformal turned-back gauntlet cuffs fitted directly onto the real sleeves
    cuffs_obj = _create_bvh_cuffs_sim_object(body_obj, arm_axes)
    _simulate_cloth_object(
        cuffs_obj, scene, frames=12, quality=5, mass=0.44,
        tension=26.0, comp=26.0, shear=14.0, bending=3.2,
        sewing=False, pin_group="Pin", use_collision=False,
    )
    _finalize_simulated_shell(cuffs_obj, weld_pairs_idx=None, relax_iters=1)

    scene.frame_set(1)
    bpy.data.objects.remove(collider, do_unlink=True)

    # 4. High-poly upper-coat & sleeve Blender Cloth tension-fold baker (for Atlas B normal bake!)
    upper_hi = _build_upper_coat_cloth_hi(body_obj, is_wax_fn=is_wax_fn)

    parts = [skirt_obj, flaps_obj, cuffs_obj]
    for p in parts:
        pg = p.vertex_groups.get("Pin")
        if pg:
            p.vertex_groups.remove(pg)

    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = skirt_obj
    bpy.ops.object.join()
    shell = skirt_obj

    _tag_cloth_skin_groups(shell)
    cloth_hi = _make_hi_bake_source(shell, upper_hi=upper_hi)
    cloth_lo = _make_lo_game_mesh(shell)
    print(f"[CLOTH_HI] tris={len(cloth_hi.data.polygons)} verts={len(cloth_hi.data.vertices)}", flush=True)
    return cloth_lo, cloth_hi
