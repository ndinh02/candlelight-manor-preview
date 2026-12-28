#!/usr/bin/env python3
"""
Candlelight Manor — Blender 4.0 Sculpted First-Person Gloved Hand Builder
Exports BOTH:
  - candlelight_test_01/assets/models/viewmodel/fp_hand_rig.glb   (right hand, side = +1)
  - candlelight_test_01/assets/models/viewmodel/fp_hand_left.glb  (left hand,  side = -1)

Matches fpRig.js 25-bone contract EXACTLY:
  rig_root, sleeve_upper, forearm_twist, cuff_linen, hand_wrist,
  thumb_01..03, index_01..03, middle_01..03, ring_01..03, pinky_01..03,
  socket_prop, prop_part_a, prop_part_b, prop_hammer, socket_fx.

Uses Gemini Banana Pro 3 PBR maps baked into sheets/pbr_sources/baked/:
  - oxblood_glove_leather (kidskin leather pores, dorsal pintucks, knuckle ridges, brass snap)
  - holland_dust_sheet tinted ivory-linen (crisp folded linen cuff + antique brass cufflink)
  - tailored_wool_sleeve (dark charcoal-umber herringbone twill overcoat sleeve + horn buttons)

Coordinate mapping: Blender (x, y, z) -> glTF (x, z, -y) via export_yup=True.
So glTF (gx, gy, gz) == Blender (gx, -gz, gy).
"""

import math
from pathlib import Path
import bpy
import bmesh
from mathutils import Vector, Matrix, Quaternion

ROOT = Path(__file__).resolve().parent.parent
TEX_DIR = ROOT / "sheets" / "pbr_sources" / "baked"
OUT_DIR = ROOT / "assets" / "models" / "viewmodel"
OUT_DIR.mkdir(parents=True, exist_ok=True)

FINGERS = ["index", "middle", "ring", "pinky"]
LENGTHS = {
    "index": [0.044, 0.027, 0.024],
    "middle": [0.048, 0.030, 0.025],
    "ring": [0.044, 0.028, 0.024],
    "pinky": [0.034, 0.021, 0.020],
    "thumb": [0.040, 0.034, 0.029],
}
RADII = {"index": 0.0108, "middle": 0.0112, "ring": 0.0107, "pinky": 0.0094, "thumb": 0.0128}

THUMB_DIR_GLTF = Vector((-0.42, 0.50, -0.76)).normalized()


def g2b(v):
    """glTF (x, y, z) -> Blender (x, -z, y)."""
    return Vector((v[0], -v[2], v[1]))


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_pbr_material(name, tex_prefix, base_tint=(1.0, 1.0, 1.0), normal_strength=1.0, rough_default=0.5, metal_default=0.0, uv_scale=(1.0, 1.0), is_metal=False):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    if tex_prefix is None:
        bsdf.inputs["Base Color"].default_value = (*base_tint, 1.0)
        bsdf.inputs["Roughness"].default_value = rough_default
        bsdf.inputs["Metallic"].default_value = metal_default
        return mat

    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (uv_scale[0], uv_scale[1], 1.0)
    nt.links.new(tc.outputs["UV"], mp.inputs["Vector"])

    alb_p = TEX_DIR / f"{tex_prefix}_albedo.jpg"
    if alb_p.exists():
        img = bpy.data.images.load(str(alb_p))
        img.colorspace_settings.name = "sRGB"
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = img
        nt.links.new(mp.outputs["Vector"], t.inputs["Vector"])
        if base_tint != (1.0, 1.0, 1.0):
            mx = nt.nodes.new("ShaderNodeMix")
            mx.data_type = "RGBA"
            mx.blend_type = "MULTIPLY"
            mx.inputs["Factor"].default_value = 1.0
            mx.inputs["B"].default_value = (*base_tint, 1.0)
            nt.links.new(t.outputs["Color"], mx.inputs["A"])
            nt.links.new(mx.outputs["Result"], bsdf.inputs["Base Color"])
        else:
            nt.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
    else:
        bsdf.inputs["Base Color"].default_value = (*base_tint, 1.0)

    nrm_p = TEX_DIR / f"{tex_prefix}_normal.jpg"
    if nrm_p.exists():
        img = bpy.data.images.load(str(nrm_p))
        img.colorspace_settings.name = "Non-Color"
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = img
        nt.links.new(mp.outputs["Vector"], t.inputs["Vector"])
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = normal_strength
        nt.links.new(t.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])

    orm_p = TEX_DIR / f"{tex_prefix}_orm.jpg"
    if orm_p.exists():
        img = bpy.data.images.load(str(orm_p))
        img.colorspace_settings.name = "Non-Color"
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = img
        nt.links.new(mp.outputs["Vector"], t.inputs["Vector"])
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(t.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
        if is_metal:
            nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
        else:
            bsdf.inputs["Metallic"].default_value = 0.0
    else:
        bsdf.inputs["Roughness"].default_value = rough_default
        bsdf.inputs["Metallic"].default_value = metal_default
    return mat


def compute_bones(side):
    """Exact fpRig.js bone hierarchy in glTF coordinates + world positions."""
    defs = [
        ("rig_root", None, (0.0, 0.0, 0.0)),
        ("sleeve_upper", "rig_root", (0.0, -0.035, 0.30)),
        ("forearm_twist", "sleeve_upper", (0.0, 0.017, -0.15)),
        ("cuff_linen", "forearm_twist", (0.0, 0.013, -0.10)),
        ("hand_wrist", "forearm_twist", (0.0, 0.018, -0.15)),
        ("thumb_01", "hand_wrist", (side * -0.012, 0.020, -0.024)),
        ("index_01", "hand_wrist", (side * -0.003, 0.031, -0.090)),
        ("middle_01", "hand_wrist", (0.0, 0.0105, -0.095)),
        ("ring_01", "hand_wrist", (0.0, -0.010, -0.091)),
        ("pinky_01", "hand_wrist", (side * -0.003, -0.029, -0.082)),
        ("socket_prop", "hand_wrist", (side * -0.031, 0.002, -0.078)),
        ("prop_part_a", "socket_prop", (0.0, 0.0, 0.0)),
        ("prop_part_b", "socket_prop", (0.0, 0.0, 0.0)),
        ("prop_hammer", "socket_prop", (0.0, 0.0, 0.0)),
        ("socket_fx", "socket_prop", (0.0, 0.05, -0.20)),
    ]
    for f in FINGERS + ["thumb"]:
        for k in (2, 3):
            defs.append((f"{f}_0{k}", f"{f}_0{k-1}", (0.0, 0.0, -LENGTHS[f][k - 2])))

    # World positions in glTF space (mirroring thumb_01 direction properly)
    tdir = Vector((side * THUMB_DIR_GLTF.x, THUMB_DIR_GLTF.y, THUMB_DIR_GLTF.z)).normalized()
    world_gltf = {}
    for name, parent, lp in defs:
        if parent is None:
            world_gltf[name] = Vector(lp)
        elif name in ("thumb_02", "thumb_03"):
            world_gltf[name] = world_gltf[parent] + tdir * abs(lp[2])
        else:
            world_gltf[name] = world_gltf[parent] + Vector(lp)
    return defs, world_gltf, tdir


def make_armature(name, bone_defs, world_gltf, side, tdir_gltf):
    arm_data = bpy.data.armatures.new(name + "_Data")
    arm_obj = bpy.data.objects.new(name, arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    ebones = {}
    for bname, parent, _lp in bone_defs:
        eb = arm_data.edit_bones.new(bname)
        head = g2b(world_gltf[bname])
        # Every bone points along Blender +Z (tail = head + (0,0,0.04)) so exported glTF rotation == identity [0,0,0,1]!
        # For thumb_01..03, we keep identity here too? NO: fpRig.js buildClips premultiplies THUMB_Q onto thumb_01.
        # Compute thumb local axes in Blender so glTF rotation of thumb_01 matches mirrorQ(THUMB_Q, side) cleanly.
        eb.head = head
        if bname in ("thumb_01", "thumb_02", "thumb_03"):
            # Build exact orientation matching THREE.Quaternion().setFromUnitVectors((0,0,-1), THUMB_DIR)
            fwd_g = Vector((0.0, 0.0, -1.0))
            q_thumb_g = fwd_g.rotation_difference(tdir_gltf)
            # Local +Y axis of bone in glTF is rotated (0, 1, 0)
            up_g = q_thumb_g @ Vector((0.0, 1.0, 0.0))
            eb.tail = head + g2b(up_g) * 0.04
            # Align roll so bone's X axis matches rotated (1, 0, 0)
            x_b = g2b(q_thumb_g @ Vector((1.0, 0.0, 0.0)))
            eb.align_roll(x_b.cross(eb.tail - eb.head))
        else:
            eb.tail = head + Vector((0.0, 0.0, 0.04))
            eb.roll = 0.0
        eb.use_connect = False
        if parent:
            eb.parent = ebones[parent]
        ebones[bname] = eb

    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


def add_weighted_tube(bm, w_layer, bone_idx, rings, segs=16, close_start=True, close_end=True, uv_scale=(4.0, 4.0)):
    """
    rings: list of (center_b: Vector, rx: float, ry: float, weights: dict[str,float], deform_fn|None)
    Tube local axis runs along consecutive centers; right/up computed via parallel transport.
    """
    verts_rings = []
    n = len(rings)
    prev_up = Vector((0.0, 0.0, 1.0))
    for i, entry in enumerate(rings):
        pt, rx, ry, wdict = entry[0], entry[1], entry[2], entry[3]
        deform_fn = entry[4] if len(entry) > 4 else None
        if i == 0:
            tang = (rings[1][0] - pt).normalized()
        elif i == n - 1:
            tang = (pt - rings[i - 1][0]).normalized()
        else:
            tang = (rings[i + 1][0] - rings[i - 1][0]).normalized()
        if tang.length < 1e-6:
            tang = Vector((0.0, 1.0, 0.0))

        up = prev_up - tang * prev_up.dot(tang)
        if up.length < 1e-4:
            fb = Vector((1.0, 0.0, 0.0)) if abs(tang.x) < 0.8 else Vector((0.0, 0.0, 1.0))
            up = fb - tang * fb.dot(tang)
        up.normalize()
        right = tang.cross(up).normalized()
        up = right.cross(tang).normalized()
        prev_up = up

        ring = []
        t = i / max(1, n - 1)
        for s in range(segs):
            a = (s / segs) * math.tau
            pos = pt + right * (math.cos(a) * rx) + up * (math.sin(a) * ry)
            if deform_fn:
                pos = deform_fn(pos, pt, right, up, tang, t, a)
            v = bm.verts.new(pos)
            # Assign normalized skin weights
            tot = sum(wdict.values()) or 1.0
            for bn, wt in wdict.items():
                if wt > 1e-4:
                    v[w_layer][bone_idx[bn]] = wt / tot
            ring.append(v)
        verts_rings.append(ring)

    for i in range(n - 1):
        r0, r1 = verts_rings[i], verts_rings[i + 1]
        for s in range(segs):
            s1 = (s + 1) % segs
            bm.faces.new((r0[s], r0[s1], r1[s1], r1[s]))

    if close_start:
        p0, r0x, r0y, w0 = rings[0][0], rings[0][1], rings[0][2], rings[0][3]
        t0 = (rings[1][0] - p0).normalized()
        tip = bm.verts.new(p0 - t0 * min(r0x, r0y) * 0.45)
        tot = sum(w0.values()) or 1.0
        for bn, wt in w0.items():
            if wt > 1e-4:
                tip[w_layer][bone_idx[bn]] = wt / tot
        for s in range(segs):
            bm.faces.new((tip, verts_rings[0][(s + 1) % segs], verts_rings[0][s]))

    if close_end:
        p1, r1x, r1y, w1 = rings[-1][0], rings[-1][1], rings[-1][2], rings[-1][3]
        t1 = (p1 - rings[-2][0]).normalized()
        tip = bm.verts.new(p1 + t1 * min(r1x, r1y) * 0.45)
        tot = sum(w1.values()) or 1.0
        for bn, wt in w1.items():
            if wt > 1e-4:
                tip[w_layer][bone_idx[bn]] = wt / tot
        for s in range(segs):
            bm.faces.new((tip, verts_rings[-1][s], verts_rings[-1][(s + 1) % segs]))


def finalize_weighted_part(bm, name, mat, bone_names, arm_obj, uv_scale=4.0, subsurf=0):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    # Create vertex groups in exact bone index order so bmesh deform layers map cleanly.
    for bn in bone_names:
        obj.vertex_groups.new(name=bn)

    for p in mesh.polygons:
        p.use_smooth = True

    if subsurf > 0:
        mod = obj.modifiers.new("Subsurf", "SUBSURF")
        mod.levels = subsurf
        mod.render_levels = subsurf
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)

    # Box-continuous UV projection for crisp leather pores, woven linen, and herringbone wool.
    bm2 = bmesh.new()
    bm2.from_mesh(obj.data)
    uv_layer = bm2.loops.layers.uv.verify()
    for f in bm2.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in f.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                u, v = co.x * uv_scale, co.y * uv_scale
            elif ax >= ay:
                u, v = co.y * uv_scale, co.z * uv_scale
            else:
                u, v = co.x * uv_scale, co.z * uv_scale
            loop[uv_layer].uv = (u, v)
    bmesh.ops.recalc_face_normals(bm2, faces=bm2.faces)
    bm2.to_mesh(obj.data)
    bm2.free()
    obj.data.update()

    # Bind to armature
    obj.parent = arm_obj
    amod = obj.modifiers.new("Armature", "ARMATURE")
    amod.object = arm_obj
    return obj


def build_hand_glb(side, filename):
    clear_scene()
    bone_defs, world_gltf, tdir_gltf = compute_bones(side)
    bone_names = [b[0] for b in bone_defs]
    bone_idx = {n: i for i, n in enumerate(bone_names)}

    arm_obj = make_armature("FpHandArmature", bone_defs, world_gltf, side, tdir_gltf)

    embed = side > 0
    mat_leather = make_pbr_material("glove_leather", "oxblood_glove_leather" if embed else None, base_tint=(1.22, 0.90, 0.82) if embed else (0.36, 0.14, 0.10), normal_strength=0.65, rough_default=0.56)
    mat_linen = make_pbr_material("cuff_linen", "holland_dust_sheet" if embed else None, base_tint=(1.08, 1.04, 0.98) if embed else (0.68, 0.62, 0.52), normal_strength=0.55, rough_default=0.88)
    mat_wool = make_pbr_material("coat_wool", "tailored_wool_sleeve" if embed else None, base_tint=(0.82, 0.78, 0.75) if embed else (0.14, 0.12, 0.10), normal_strength=0.55, rough_default=0.90)
    mat_brass = make_pbr_material("hardware_brass", None, base_tint=(0.76, 0.58, 0.28), rough_default=0.30, metal_default=0.92)

    # =========================================================================
    # 1. SCULPTED OXBLOOD KID-LEATHER GLOVE (Palm + 4 Articulated Fingers + Thumb + Pintucks)
    # =========================================================================
    bm_g = bmesh.new()
    w_g = bm_g.verts.layers.deform.verify()

    # Seamless anatomical palm loft from wrist gauntlet flare (gz = +0.045) to knuckle arch (gz = -0.095)
    palm_stations = [
        (0.042, 0.002, 0.029, 0.038, {"forearm_twist": 0.45, "hand_wrist": 0.55}),
        (0.018, 0.001, 0.025, 0.035, {"forearm_twist": 0.18, "hand_wrist": 0.82}),
        (0.000, 0.000, 0.022, 0.036, {"hand_wrist": 1.0}),
        (-0.022, 0.000, 0.023, 0.041, {"hand_wrist": 1.0}),
        (-0.048, -0.001, 0.022, 0.045, {"hand_wrist": 1.0}),
        (-0.072, -0.001, 0.020, 0.047, {"hand_wrist": 1.0}),
        (-0.088, -0.002, 0.017, 0.046, {"hand_wrist": 0.92, "middle_01": 0.08}),
        (-0.097, -0.003, 0.012, 0.041, {"hand_wrist": 0.72, "middle_01": 0.28}),
    ]
    palm_rings = []
    for gz, gx_off, rx, ry, wd in palm_stations:
        def palm_sculpt(pos, center, right, up, tang, t, a, zval=gz):
            d = pos - center
            sx = d.x * side  # + = dorsal (back of hand), - = palmar
            sy = d.z         # + = index/thumb side, - = pinky side
            # Thenar (thumb-side palm) & hypothenar (pinky-side palm) muscle pads + central hollow
            if sx < 0 and 0.20 < t < 0.72:
                thenar = math.exp(-(((sy - 0.020) / 0.018) ** 2)) * 0.0065
                hypothenar = math.exp(-(((sy + 0.022) / 0.015) ** 2)) * 0.0045
                hollow = -math.exp(-((sy / 0.014) ** 2)) * 0.0028
                pos = pos + Vector((-side * (thenar + hypothenar + hollow), 0.0, 0.0))
            # Back-of-hand dorsal raised stitched pintucks (3 traditional Victorian dress-glove ribs)
            if sx > 0.006 and 0.24 < t < 0.88:
                rib = 0.0
                for ry0 in (-0.018, 0.002, 0.022):
                    rib = max(rib, math.exp(-(((sy - ry0) / 0.0028) ** 2)))
                pos = pos + Vector((side * 0.0020 * rib, 0.0, 0.0))
            # 4 prominent dorsal knuckle bosses near the MCP line (t ~ 0.86..0.98)
            if sx > 0.004 and t > 0.74:
                kf = math.exp(-(((t - 0.90) / 0.11) ** 2))
                knuck = 0.0
                for ky in (0.029, 0.010, -0.010, -0.028):
                    knuck = max(knuck, math.exp(-(((sy - ky) / 0.0075) ** 2)))
                pos = pos + Vector((side * 0.0042 * kf * knuck, 0.0, 0.0))
            # Slight leather hem flare at the gauntlet wrist
            if t < 0.14:
                pos = pos + Vector((math.copysign(0.0025 * (1.0 - t / 0.14), d.x), 0.0, math.copysign(0.002 * (1.0 - t / 0.14), d.z)))
            return pos

        # Note: in Blender, width along hand height (+Z) is ry, thickness (+X) is rx.
        palm_rings.append((g2b((side * gx_off, 0.0, gz)), ry, rx, wd, palm_sculpt))

    # Flip rx/ry? Wait: check tang direction = Blender +Y. prev_up = (0,0,1) -> up = +Z (glTF +Y), right = tang x up = (1,0,0) = +X!
    # So first radius = along X (thickness ~ rx), second radius = along Z (palm width ~ ry)!
    palm_rings = [(p, r_thick, r_wide, wd, fn) for (p, r_wide, r_thick, wd, fn) in palm_rings]
    add_weighted_tube(bm_g, w_g, bone_idx, palm_rings, segs=18, close_start=True, close_end=True)

    # 4 Articulated Tapered Fingers with subtle joint-crease swells & slightly rounded fingernails
    for f in FINGERS:
        p0 = world_gltf[f"{f}_01"]
        l0, l1, l2 = LENGTHS[f]
        r = RADII[f]
        f_rings = []
        pts = [
            (-0.006, 1.08, {f"{f}_01": 0.45, "hand_wrist": 0.55}),
            (0.004, 1.00, {f"{f}_01": 0.90, "hand_wrist": 0.10}),
            (l0 * 0.52, 0.94, {f"{f}_01": 1.0}),
            (l0, 0.98, {f"{f}_01": 0.55, f"{f}_02": 0.45}),       # PIP joint knuckle
            (l0 + l1 * 0.5, 0.87, {f"{f}_02": 1.0}),
            (l0 + l1, 0.90, {f"{f}_02": 0.52, f"{f}_03": 0.48}),   # DIP joint crease
            (l0 + l1 + l2 * 0.62, 0.78, {f"{f}_03": 1.0}),
            (l0 + l1 + l2, 0.62, {f"{f}_03": 1.0}),
        ]
        for dist, srad, wd in pts:
            def finger_sculpt(pos, center, right, up, tang, t, a, rr=r * srad):
                # Subtle dorsal knuckle crease flattening and soft palmar pad plumpness
                d = pos - center
                if d.x * side < 0:
                    pos = pos + Vector((side * 0.0008, 0.0, 0.0))
                return pos
            f_rings.append((g2b((p0.x, p0.y, p0.z - dist)), r * srad * 0.95, r * srad * 1.04, wd, finger_sculpt))
        add_weighted_tube(bm_g, w_g, bone_idx, f_rings, segs=10, close_start=True, close_end=True)

    # Articulated Thumb + webbed saddle mount
    tp0 = world_gltf["thumb_01"]
    tl0, tl1, tl2 = LENGTHS["thumb"]
    tr = RADII["thumb"]
    t_pts = [
        (-0.010, 1.38, {"hand_wrist": 0.82, "thumb_01": 0.18}),
        (0.006, 1.15, {"thumb_01": 0.78, "hand_wrist": 0.22}),
        (tl0 * 0.55, 1.02, {"thumb_01": 1.0}),
        (tl0, 1.06, {"thumb_01": 0.55, "thumb_02": 0.45}),
        (tl0 + tl1 * 0.55, 0.92, {"thumb_02": 1.0}),
        (tl0 + tl1, 0.95, {"thumb_02": 0.52, "thumb_03": 0.48}),
        (tl0 + tl1 + tl2 * 0.68, 0.82, {"thumb_03": 1.0}),
        (tl0 + tl1 + tl2, 0.64, {"thumb_03": 1.0}),
    ]
    t_rings = [(g2b(tp0 + tdir_gltf * d), tr * sr * 0.96, tr * sr * 1.05, wd) for (d, sr, wd) in t_pts]
    add_weighted_tube(bm_g, w_g, bone_idx, t_rings, segs=10, close_start=True, close_end=True)

    # Webbing bridge between thumb base and index MCP so there's no hard seam gap
    web_rings = [
        (g2b((side * -0.010, 0.022, -0.028)), 0.013, 0.015, {"hand_wrist": 0.7, "thumb_01": 0.3}),
        (g2b((side * -0.014, 0.028, -0.056)), 0.010, 0.012, {"hand_wrist": 0.6, "thumb_01": 0.4}),
        (g2b((side * -0.008, 0.031, -0.080)), 0.008, 0.009, {"hand_wrist": 0.85, "index_01": 0.15}),
    ]
    add_weighted_tube(bm_g, w_g, bone_idx, web_rings, segs=8, close_start=True, close_end=True)

    finalize_weighted_part(bm_g, "GloveLeather", mat_leather, bone_names, arm_obj, uv_scale=6.5, subsurf=1)

    # =========================================================================
    # 2. CRISP IVORY LINEN SHIRT CUFF
    # =========================================================================
    bm_c = bmesh.new()
    w_c = bm_c.verts.layers.deform.verify()
    c_rings = [
        (g2b((0.0, -0.004, 0.032)), 0.030, 0.038, {"cuff_linen": 0.75, "hand_wrist": 0.25}),
        (g2b((0.0, -0.006, 0.058)), 0.033, 0.041, {"cuff_linen": 1.0}),
        (g2b((0.0, -0.008, 0.088)), 0.034, 0.042, {"cuff_linen": 0.75, "forearm_twist": 0.25}),
    ]
    add_weighted_tube(bm_c, w_c, bone_idx, c_rings, segs=16, close_start=True, close_end=True)
    finalize_weighted_part(bm_c, "LinenCuff", mat_linen, bone_names, arm_obj, uv_scale=5.5, subsurf=0)

    # =========================================================================
    # 3. TAILORED HERRINGBONE WOOL OVERCOAT SLEEVE
    # =========================================================================
    bm_s = bmesh.new()
    w_s = bm_s.verts.layers.deform.verify()
    s_stations = [
        (0.068, -0.007, 0.041, 0.050, {"forearm_twist": 1.0}),
        (0.095, -0.011, 0.044, 0.052, {"forearm_twist": 1.0}),
        (0.145, -0.018, 0.047, 0.054, {"forearm_twist": 0.75, "sleeve_upper": 0.25}),
        (0.205, -0.025, 0.051, 0.057, {"forearm_twist": 0.30, "sleeve_upper": 0.70}),
        (0.265, -0.031, 0.056, 0.062, {"sleeve_upper": 1.0}),
        (0.320, -0.037, 0.060, 0.066, {"sleeve_upper": 1.0}),
    ]
    def sleeve_fold(pos, center, right, up, tang, t, a):
        # Gentle tailored cloth drape wrinkles near cuff & elbow
        w = 0.0022 * math.sin(a * 5.0 + t * 8.0) + 0.0014 * math.cos(t * 22.0 + a * 2.0)
        return pos + right * (math.cos(a) * w) + up * (math.sin(a) * w)
    s_rings = [(g2b((0.0, gy, gz)), rx, ry, wd, sleeve_fold) for (gz, gy, rx, ry, wd) in s_stations]
    add_weighted_tube(bm_s, w_s, bone_idx, s_rings, segs=18, close_start=True, close_end=True)
    finalize_weighted_part(bm_s, "WoolSleeve", mat_wool, bone_names, arm_obj, uv_scale=4.2, subsurf=0)

    # =========================================================================
    # 4. TINY BRASS GLOVE SNAP, CUFFLINK & SLEEVE BUTTONS
    # =========================================================================
    bm_b = bmesh.new()
    w_b = bm_b.verts.layers.deform.verify()
    def add_stud(gltf_pos, radius, thick, bname):
        p = g2b(gltf_pos)
        r = [
            (p - Vector((side * thick * 0.5, 0, 0)), radius, radius, {bname: 1.0}),
            (p + Vector((side * thick * 0.5, 0, 0)), radius * 0.85, radius * 0.85, {bname: 1.0}),
        ]
        add_weighted_tube(bm_b, w_b, bone_idx, r, segs=8, close_start=True, close_end=True)
    add_stud((side * -0.025, 0.002, 0.026), 0.0042, 0.004, "hand_wrist")   # palm snap button
    add_stud((side * 0.032, -0.018, 0.048), 0.0050, 0.004, "cuff_linen")   # brass cufflink
    add_stud((side * 0.043, -0.024, 0.095), 0.0058, 0.004, "forearm_twist")
    add_stud((side * 0.045, -0.026, 0.118), 0.0058, 0.004, "forearm_twist")
    finalize_weighted_part(bm_b, "BrassButtons", mat_brass, bone_names, arm_obj, uv_scale=8.0, subsurf=0)

    # Export GLB (no Draco, MikkTSpace tangents, JPEG 74)
    bpy.ops.object.select_all(action="SELECT")
    out_path = OUT_DIR / filename
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=True,
        export_skins=True,
        export_all_influences=False,
        export_materials="EXPORT",
        export_image_format="JPEG",
        export_image_quality=70,
        export_draco_mesh_compression_enable=False,
    )
    print(f"[EXPORT] {out_path.name}: {out_path.stat().st_size / 1024:.1f} KB")


if __name__ == "__main__":
    build_hand_glb(1.0, "fp_hand_rig.glb")
    build_hand_glb(-1.0, "fp_hand_left.glb")
    print("[DONE] Both sculpted FP gloved hands exported cleanly.")
