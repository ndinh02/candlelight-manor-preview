#!/usr/bin/env python3
"""
Candlelight Manor — Blender 4.0 Hyper-Realistic Rigged Enemy Sculptor
Builds all 3 17-bone SkinnedMesh enemy GLBs into scratch/raw_<name>.glb (then
tools/attach_enemy_clips.mjs transfers the 12 bit-exact animations from the
existing enemy GLBs by bone name, matching wax/vesper/wardenPlaceholder.js 100%).

Assets:
  - wax_servant   : Venetian sage-olive damask brocade coat, sculpted melted funerary wax head & cascades, 5 shoulder/crown candles, wrought-iron gorget
  - vesper_stalker: Tattered dark plum-charcoal mourning silk robes & deep cowl, cracked pale porcelain/wax funerary mask, elongated clawed hands, oxidized rosary
  - wing_warden   : Imposing 2.16m dark hammered oxidized-iron baroque funerary plate armor (NOT smooth pink!), charcoal-oxblood belted cassock, pot-helm T-visor, cracked bronze bell on yoke, beaked halberd

All bones point along Blender +Z so glTF Y-up export yields exact identity rest rotations [0,0,0,1].
glTF (gx, gy, gz) == Blender (gx, -gz, gy).
"""

import math
from pathlib import Path
import bpy
import bmesh
from mathutils import Vector, Matrix

ROOT = Path(__file__).resolve().parent.parent
TEX_DIR = ROOT / "sheets" / "pbr_sources" / "baked"
RAW_OUT = Path("/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/2d673fb4-8834-425b-8918-df9ff2bca32d/scratch/raw_enemies")
RAW_OUT.mkdir(parents=True, exist_ok=True)


def g2b(v):
    return Vector((v[0], -v[2], v[1]))


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def lerp(a, b, t):
    return a + (b - a) * t


def lerp3(a, b, t):
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)


def ramp(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a))) if b != a else 0.0
    return t * t * (3.0 - 2.0 * t)


def mix_w(a, b, k):
    return {a: 1.0 - k, b: k}


def make_pbr_material(name, tex_prefix, base_tint=(1.0, 1.0, 1.0), normal_strength=1.1, rough_def=0.55, metal_def=0.0, is_metal=False):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    if tex_prefix is None:
        bsdf.inputs["Base Color"].default_value = (*base_tint, 1.0)
        bsdf.inputs["Roughness"].default_value = rough_def
        bsdf.inputs["Metallic"].default_value = metal_def
        return mat

    alb_p = TEX_DIR / f"{tex_prefix}_albedo.jpg"
    if alb_p.exists():
        img = bpy.data.images.load(str(alb_p))
        img.colorspace_settings.name = "sRGB"
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = img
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

    nrm_p = TEX_DIR / f"{tex_prefix}_normal.jpg"
    if nrm_p.exists():
        img = bpy.data.images.load(str(nrm_p))
        img.colorspace_settings.name = "Non-Color"
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = img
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
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(t.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
        if is_metal:
            nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
        else:
            bsdf.inputs["Metallic"].default_value = 0.0
    return mat


def make_armature(name, bones_dict):
    arm_data = bpy.data.armatures.new(name + "_Data")
    arm_obj = bpy.data.objects.new(name, arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    ebones = {}
    for bname, (parent, gx, gy, gz) in bones_dict.items():
        eb = arm_data.edit_bones.new(bname)
        eb.head = g2b((gx, gy, gz))
        eb.tail = eb.head + Vector((0.0, 0.0, 0.08))
        eb.roll = 0.0
        eb.use_connect = False
        if parent:
            eb.parent = ebones[parent]
        ebones[bname] = eb
    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


def assign_w(v, w_layer, bone_idx, wd):
    if isinstance(wd, str):
        v[w_layer][bone_idx[wd]] = 1.0
        return
    tot = sum(k for k in wd.values() if k > 1e-4) or 1.0
    for bn, k in wd.items():
        if k > 1e-4:
            v[w_layer][bone_idx[bn]] = k / tot


def add_loft(bm, w_layer, bone_idx, rings, segs=16, close_start=True, close_end=True, deform=None, flat_axis=False, gap_rad=0.0):
    """
    rings: list of (gltf_pos, rx_side, rz_front, wdict)
    If flat_axis=True, cross-sections stay strictly horizontal (parallel to ground) for coats/robes/helms.
    """
    vrings = []
    n = len(rings)
    prev_up = Vector((0.0, 0.0, 1.0))
    for i, (gp, rx, rz, wd) in enumerate(rings):
        pt = g2b(gp)
        if flat_axis:
            right = Vector((1.0, 0.0, 0.0))
            fwd = Vector((0.0, -1.0, 0.0))  # glTF +Z
            up_v = Vector((0.0, 0.0, 1.0))
            tang = up_v
        else:
            p_prev = g2b(rings[max(0, i - 1)][0])
            p_next = g2b(rings[min(n - 1, i + 1)][0])
            tang = (p_next - p_prev).normalized()
            if tang.length < 1e-5:
                tang = Vector((0.0, 0.0, 1.0))
            fwd = prev_up - tang * prev_up.dot(tang)
            if fwd.length < 1e-4:
                fb = Vector((0.0, -1.0, 0.0)) if abs(tang.y) < 0.8 else Vector((1.0, 0.0, 0.0))
                fwd = fb - tang * fb.dot(tang)
            fwd.normalize()
            right = tang.cross(fwd).normalized()
            fwd = right.cross(tang).normalized()
            prev_up = fwd

        ring = []
        t = i / max(1, n - 1)
        count = segs + 1 if gap_rad > 0 else segs
        for s in range(count):
            if gap_rad > 0:
                # Open slit facing front (glTF +Z == angle -pi/2? Wait: fwd = glTF+Z; sin=1 -> front!)
                a = math.pi * 0.5 + gap_rad + (s / segs) * (math.tau - 2.0 * gap_rad)
                # Map cos -> right, sin -> fwd so slit opens at angle pi/2 (+fwd = front!)
                pos = pt + right * (math.cos(a) * rx) + fwd * (math.sin(a) * rz)
            else:
                a = (s / segs) * math.tau
                pos = pt + right * (math.cos(a) * rx) + fwd * (math.sin(a) * rz)
            if deform:
                pos = deform(pos, pt, right, fwd, t, a, gp)
            v = bm.verts.new(pos)
            assign_w(v, w_layer, bone_idx, wd(pos.x, pos.z, -pos.y) if callable(wd) else wd)
            ring.append(v)
        vrings.append(ring)

    cols = segs + 1 if gap_rad > 0 else segs
    for i in range(n - 1):
        r0, r1 = vrings[i], vrings[i + 1]
        for s in range(segs):
            s1 = s + 1 if gap_rad > 0 else (s + 1) % segs
            bm.faces.new((r0[s], r0[s1], r1[s1], r1[s]))

    if gap_rad == 0:
        if close_start:
            c = bm.verts.new(g2b(rings[0][0]))
            assign_w(c, w_layer, bone_idx, rings[0][3](c.co.x, c.co.z, -c.co.y) if callable(rings[0][3]) else rings[0][3])
            for s in range(segs):
                bm.faces.new((c, vrings[0][(s + 1) % segs], vrings[0][s]))
        if close_end:
            c = bm.verts.new(g2b(rings[-1][0]))
            assign_w(c, w_layer, bone_idx, rings[-1][3](c.co.x, c.co.z, -c.co.y) if callable(rings[-1][3]) else rings[-1][3])
            for s in range(segs):
                bm.faces.new((c, vrings[-1][s], vrings[-1][(s + 1) % segs]))


def add_lump(bm, w_layer, bone_idx, gltf_center, radii, wdict, u_seg=14, v_seg=10, shape=None):
    res = bmesh.ops.create_uvsphere(bm, u_segments=u_seg, v_segments=v_seg, radius=1.0)
    verts = res["verts"]
    cx, cy, cz = gltf_center
    rx, ry, rz = radii
    for v in verts:
        # Work in glTF coords for intuitive shaping
        gx = v.co.x * rx
        gy = v.co.z * ry
        gz = -v.co.y * rz
        if shape:
            gx, gy, gz = shape(gx, gy, gz)
        v.co = g2b((cx + gx, cy + gy, cz + gz))
        assign_w(v, w_layer, bone_idx, wdict(cx + gx, cy + gy, cz + gz) if callable(wdict) else wdict)


def finalize_part(bm, name, mat, bone_names, arm_obj, uv_scale=2.4, subsurf=0, decimate=1.0):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    for bn in bone_names:
        obj.vertex_groups.new(name=bn)
    for p in mesh.polygons:
        p.use_smooth = True

    if subsurf > 0:
        mod_s = obj.modifiers.new("Subsurf", "SUBSURF")
        mod_s.levels = subsurf
        mod_s.render_levels = subsurf
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod_s.name)

    if decimate < 0.99:
        mod_d = obj.modifiers.new("Decimate", "DECIMATE")
        mod_d.ratio = decimate
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod_d.name)

    # Box-continuous UVs for crisp woven brocade, hammered iron, and wax ripples.
    bm2 = bmesh.new()
    bm2.from_mesh(obj.data)
    uv = bm2.loops.layers.uv.verify()
    for f in bm2.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in f.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                loop[uv].uv = (co.x * uv_scale, co.y * uv_scale)
            elif ax >= ay:
                loop[uv].uv = (co.y * uv_scale, co.z * uv_scale)
            else:
                loop[uv].uv = (co.x * uv_scale, co.z * uv_scale)
    bmesh.ops.recalc_face_normals(bm2, faces=bm2.faces)
    bm2.to_mesh(obj.data)
    bm2.free()
    obj.data.update()

    obj.parent = arm_obj
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm_obj
    return obj


def export_raw(name):
    bpy.ops.object.select_all(action="SELECT")
    out_p = RAW_OUT / f"raw_{name}.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(out_p),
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
    print(f"[RAW EXPORT] {out_p.name}: {out_p.stat().st_size / 1024:.1f} KB")


def add_wax_drip(bm, wl, bi, gltf_top, length, r, wdict):
    x, y, z = gltf_top
    pts = [
        ((x, y, z), r * 0.85, r * 0.72, wdict),
        ((x + 0.004 * math.sin(x * 80), y - length * 0.25, z + 0.003), r * 0.65, r * 0.60, wdict),
        ((x - 0.003 * math.sin(x * 50), y - length * 0.62, z + 0.004), r * 0.52, r * 0.50, wdict),
        ((x, y - length * 0.88, z + 0.003), r * 0.84, r * 0.82, wdict),  # thick wax bead
        ((x, y - length, z + 0.002), r * 0.30, r * 0.30, wdict),
    ]
    add_loft(bm, wl, bi, pts, segs=7, close_start=True, close_end=True)


SDF_DIR = Path("/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/2d673fb4-8834-425b-8918-df9ff2bca32d/scratch/sdf_bases")


def add_sdf_head(bm, wl, bi, obj_name, target_center_gltf, w_fn, scale_xyz=(1.0, 1.0, 1.0), sculpt_fn=None):
    """Imports a high-detail seamless SDF anatomical head/face/ears/neck mesh into bm."""
    p = SDF_DIR / obj_name
    verts = []
    faces = []
    for line in p.read_text().splitlines():
        if line.startswith("v "):
            _, xs, ys, zs = line.split()
            verts.append((float(xs), float(ys), float(zs)))
        elif line.startswith("f "):
            idx = [int(tok.split("/")[0]) - 1 for tok in line.split()[1:]]
            if len(idx) == 3:
                faces.append(idx)
    if not verts:
        return
    xs = [v[0] for v in verts]; ys = [v[1] for v in verts]; zs = [v[2] for v in verts]
    cx = (min(xs) + max(xs)) * 0.5
    cy = (min(ys) + max(ys)) * 0.5
    cz = (min(zs) + max(zs)) * 0.5
    tx, ty, tz = target_center_gltf
    sx, sy, sz = scale_xyz
    bm_v = []
    for x, y, z in verts:
        lx = (x - cx) * sx
        ly = (y - cy) * sy
        lz = (z - cz) * sz
        if sculpt_fn:
            lx, ly, lz = sculpt_fn(lx, ly, lz)
        gx, gy, gz = tx + lx, ty + ly, tz + lz
        v = bm.verts.new(g2b((gx, gy, gz)))
        assign_w(v, wl, bi, w_fn(gx, gy, gz) if callable(w_fn) else w_fn)
        bm_v.append(v)
    for a, b, c in faces:
        try:
            bm.faces.new((bm_v[a], bm_v[b], bm_v[c]))
        except ValueError:
            pass


def add_sdf_enemy_hand(bm, wl, bi, wrist_gltf, sx, bone_name, scale=0.96, finger_stretch=1.0, curl=0.22):
    """
    Imports fp_hand_sdf_right.obj (wrist=0, fingers -Z, palm -X, thumb +Y) and orients it
    to hang naturally from an enemy wrist bone (fingers -Y, palm facing inward -sx, thumb +Z).
    sx = +1 for left hand (x>0), -1 for right hand (x<0).
    """
    p = SDF_DIR / "fp_hand_sdf_right.obj"
    verts = []
    faces = []
    for line in p.read_text().splitlines():
        if line.startswith("v "):
            _, xs, ys, zs = line.split()
            verts.append((float(xs), float(ys), float(zs)))
        elif line.startswith("f "):
            idx = [int(tok.split("/")[0]) - 1 for tok in line.split()[1:]]
            if len(idx) == 3:
                faces.append(idx)
    wx, wy, wz = wrist_gltf
    bm_v = []
    keep_idx = {}
    for i, (rx, ry, rz) in enumerate(verts):
        if rz > 0.032:  # trim forearm inside coat cuff
            continue
        # Stretch fingers slightly forward along -Z for gaunt horror silhouettes
        fz = rz
        if fz < -0.075:
            fz = -0.075 + (fz + 0.075) * finger_stretch
        # Slight natural inward grip curl toward the palm (-X in fpRig space)
        fx = rx
        if fz < -0.04:
            dist = -(fz + 0.04)
            fx -= curl * dist * dist * 4.5
        # Rotate from fpRig right-hand (palm -X, thumb +Y, fingers -Z)
        # into enemy hanging hand (fingers -Y, thumb +Z, palm facing inward toward body centerline = -sx):
        lx = sx * (fx * scale)          # for right (sx=-1): -fx -> +X (palm faces +X inward!)
        ly = fz * scale                 # fingers hang down -Y
        lz = ry * scale                 # thumb points forward +Z
        # Mirror winding cleanly when sx > 0 (left hand) so normals stay outward
        v = bm.verts.new(g2b((wx + lx, wy + ly, wz + lz)))
        assign_w(v, wl, bi, bone_name)
        keep_idx[i] = v
        bm_v.append(v)
    for a, b, c in faces:
        if a in keep_idx and b in keep_idx and c in keep_idx:
            va, vb, vc = keep_idx[a], keep_idx[b], keep_idx[c]
            try:
                if sx > 0:
                    bm.faces.new((va, vc, vb))
                else:
                    bm.faces.new((va, vb, vc))
            except ValueError:
                pass



# =============================================================================
# 1. WAX SERVANT (Venetian brocade livery, melted wax mask, 5 live candles)
# =============================================================================
def build_wax_servant():
    clear_scene()
    BONES = {
        "hips": (None, 0, 0.92, 0),
        "spine": ("hips", 0, 1.08, -0.01),
        "chest": ("spine", 0, 1.28, 0.00),
        "neck": ("chest", 0, 1.46, 0.055),
        "head": ("neck", 0, 1.535, 0.105),
        "collar_l": ("chest", 0.058, 1.415, 0.015),
        "upper_arm_l": ("collar_l", 0.185, 1.405, 0.015),
        "forearm_l": ("upper_arm_l", 0.235, 1.135, 0.010),
        "hand_l": ("forearm_l", 0.250, 0.885, 0.050),
        "collar_r": ("chest", -0.058, 1.415, 0.015),
        "upper_arm_r": ("collar_r", -0.185, 1.405, 0.015),
        "forearm_r": ("upper_arm_r", -0.235, 1.135, 0.010),
        "hand_r": ("forearm_r", -0.250, 0.885, 0.050),
        "thigh_l": ("hips", 0.092, 0.90, 0),
        "shin_l": ("thigh_l", 0.100, 0.485, 0.012),
        "foot_l": ("shin_l", 0.104, 0.085, -0.010),
        "toe_l": ("foot_l", 0.104, 0.024, 0.128),
        "thigh_r": ("hips", -0.092, 0.90, 0),
        "shin_r": ("thigh_r", -0.100, 0.485, 0.012),
        "foot_r": ("shin_r", -0.104, 0.085, -0.010),
        "toe_r": ("foot_r", -0.104, 0.024, 0.128),
    }
    at = lambda n: BONES[n][1:]
    bnames = list(BONES.keys())
    bi = {n: i for i, n in enumerate(bnames)}
    arm = make_armature("WaxServantArm", BONES)

    mat_coat = make_pbr_material("servantLivery", "wax_servant_brocade", base_tint=(0.58, 0.66, 0.48), normal_strength=0.72, is_metal=False)
    mat_wax = make_pbr_material("servantWax", "melted_funerary_wax", base_tint=(0.96, 0.90, 0.80), normal_strength=0.52, is_metal=False)
    mat_iron = make_pbr_material("servantIron", "warden_oxidized_iron", base_tint=(0.72, 0.68, 0.64), normal_strength=0.78, is_metal=True)

    bm_c = bmesh.new(); wc = bm_c.verts.layers.deform.verify()
    bm_w = bmesh.new(); ww = bm_w.verts.layers.deform.verify()
    bm_i = bmesh.new(); wi = bm_i.verts.layers.deform.verify()

    torso_w = lambda x, y, z: mix_w("hips", "spine", ramp(0.92, 1.08, y)) if y < 1.08 else (mix_w("spine", "chest", ramp(1.10, 1.28, y)) if y < 1.28 else mix_w("chest", "neck", ramp(1.42, 1.50, y)))
    def coat_fold(pos, pt, r, f, t, a, gp):
        fl = 0.014 * (0.5 * math.sin(a * 9.0 + gp[1] * 2.5) + 0.3 * math.sin(a * 15.0))
        return pos + (pos - pt).normalized() * fl

    # Georgian frock coat torso
    add_loft(bm_c, wc, bi, [
        ((0, 0.88, -0.005), 0.148, 0.118, torso_w),
        ((0, 0.99, -0.008), 0.140, 0.112, torso_w),
        ((0, 1.13, -0.006), 0.148, 0.118, torso_w),
        ((0, 1.28, 0.000), 0.178, 0.132, torso_w),
        ((0, 1.40, 0.015), 0.194, 0.126, torso_w),
        ((0, 1.46, 0.040), 0.118, 0.100, torso_w),
    ], segs=24, flat_axis=True, deform=coat_fold)

    # Flared split frock coat skirts
    skirt_w = lambda x, y, z: {"hips": 1.0 - ramp(0.90, 0.50, y) * 0.65, "thigh_l": ramp(0.90, 0.50, y) * 0.65 * ramp(-0.08, 0.08, x), "thigh_r": ramp(0.90, 0.50, y) * 0.65 * (1.0 - ramp(-0.08, 0.08, x))}
    add_loft(bm_c, wc, bi, [
        ((0, 0.94, -0.006), 0.156, 0.126, skirt_w),
        ((0, 0.78, -0.016), 0.196, 0.162, skirt_w),
        ((0, 0.58, -0.028), 0.236, 0.205, skirt_w),
        ((0, 0.42, -0.036), 0.262, 0.228, skirt_w),
    ], segs=26, flat_axis=True, gap_rad=0.28, deform=lambda pos, pt, r, f, t, a, gp: pos + (pos - pt).normalized() * (0.020 * t * math.sin(a * 11.0)))

    # Ruffled Georgian jabot down the chest & waist buttons
    for k in range(5):
        y = 1.41 - k * 0.052
        add_lump(bm_c, wc, bi, (0, y, 0.132 - k * 0.004), (0.046 - k * 0.003, 0.022, 0.024), "chest", 10, 6)
    for k in range(5):
        add_lump(bm_i, wi, bi, (0.012, 1.15 - k * 0.055, 0.128), (0.009, 0.009, 0.008), "spine", 7, 5)

    # Limbs (arms + cuffs + breeches + buckled shoes)
    for s_tag, sx in [("l", 1), ("r", -1)]:
        ua, fa, ha = f"upper_arm_{s_tag}", f"forearm_{s_tag}", f"hand_{s_tag}"
        th, sh, ft = f"thigh_{s_tag}", f"shin_{s_tag}", f"foot_{s_tag}"
        A, F, H = at(ua), at(fa), at(ha)
        add_loft(bm_c, wc, bi, [
            (A, 0.068, 0.072, lambda x, y, z, u=ua: mix_w(u, "chest", 0.45)),
            (lerp3(A, F, 0.45), 0.058, 0.062, ua),
            (F, 0.054, 0.058, lambda x, y, z, u=ua, f_=fa: mix_w(u, f_, 0.5)),
            (lerp3(F, H, 0.65), 0.048, 0.052, fa),
            (lerp3(F, H, 0.90), 0.062, 0.064, fa),  # turned cuff
        ], segs=12)
        # Seamless SDF gaunt funerary wax hands (anatomical palm, knuckles, thumb & 5 fingers)
        add_sdf_enemy_hand(bm_w, ww, bi, H, sx, ha, scale=0.98, finger_stretch=1.18, curl=0.28)

        T, S, O = at(th), at(sh), at(ft)
        add_loft(bm_c, wc, bi, [
            ((T[0], T[1] + 0.02, 0), 0.088, 0.095, lambda x, y, z, t_=th: mix_w(t_, "hips", 0.4)),
            (lerp3(T, S, 0.55), 0.072, 0.076, th),
            (S, 0.056, 0.060, lambda x, y, z, t_=th, s_=sh: mix_w(t_, s_, 0.5)),
            (lerp3(S, O, 0.65), 0.046, 0.052, sh),
            ((O[0], 0.055, 0.00), 0.048, 0.055, sh),
        ], segs=12)
        add_lump(bm_c, wc, bi, (O[0], 0.048, 0.055), (0.052, 0.046, 0.135), ft, 12, 8, lambda gx, gy, gz: (gx, max(-0.046, gy), gz))
        add_lump(bm_i, wi, bi, (O[0], 0.078, 0.052), (0.022, 0.016, 0.010), ft, 7, 5)  # shoe buckle

    # Riveted wrought-iron neck gorget & candle brackets
    add_loft(bm_i, wi, bi, [
        ((0, 1.38, 0.032), 0.175, 0.136, "chest"),
        ((0, 1.43, 0.042), 0.148, 0.118, "chest"),
        ((0, 1.49, 0.056), 0.095, 0.092, "neck"),
    ], segs=22, flat_axis=True)
    for ang in range(8):
        a = ang * math.tau / 8
        add_lump(bm_i, wi, bi, (math.cos(a) * 0.155, 1.42, 0.04 + math.sin(a) * 0.122), (0.010, 0.010, 0.010), "chest", 6, 4)

    # Seamless anatomical SDF head (eye sockets, lids, cheekbones, nose, nostrils, lips, ears) with subtle melted wax slump
    def wax_head_slump(lx, ly, lz):
        if lz > 0.03 and ly < 0.02:
            ly -= 0.012 * math.exp(-((lx / 0.055) ** 2))
        if abs(lx) > 0.04 and lz > 0.01:
            lx *= 1.0 + 0.06 * math.sin(ly * 32.0)
        return lx, ly, lz

    add_sdf_head(bm_w, ww, bi, "enemy_sdf_wax_head.obj", (0, 1.608, 0.102), "head", scale_xyz=(1.02, 1.00, 1.02), sculpt_fn=wax_head_slump)
    # Shoulder wax pools + cascades dripping down coat chest & face
    for sx in (-1, 1):
        add_lump(bm_w, ww, bi, (sx * 0.145, 1.455, 0.018), (0.072, 0.036, 0.068), "chest", 12, 8)
        for dx, ln in [(0.02, 0.24), (0.05, 0.17), (-0.02, 0.20)]:
            add_wax_drip(bm_w, ww, bi, (sx * (0.13 + dx), 1.445, 0.065), ln, 0.012, "chest")
    for dx, ln in [(-0.048, 0.19), (-0.012, 0.26), (0.028, 0.22), (0.055, 0.16)]:
        add_wax_drip(bm_w, ww, bi, (dx, 1.61, 0.186 - abs(dx) * 0.4), ln, 0.010, "head")

    # 5 exact candle stubs matching waxPlaceholder.js TAPERS flame positions
    TAPERS = [
        ("chest", -0.165, 1.476, 0.012, 0.082, 0.0125),
        ("chest", -0.122, 1.480, -0.030, 0.052, 0.0115),
        ("chest", 0.150, 1.470, 0.006, 0.064, 0.0120),
        ("head", -0.036, 1.728, 0.075, 0.040, 0.0110),
        ("head", 0.044, 1.726, 0.062, 0.030, 0.0115),
    ]
    for bn, tx, ty, tz, th, tr in TAPERS:
        add_loft(bm_w, ww, bi, [((tx, ty, tz), tr, tr, bn), ((tx, ty + th, tz), tr * 0.88, tr * 0.88, bn)], segs=9)

    finalize_part(bm_c, "ServantLivery", mat_coat, bnames, arm, uv_scale=2.2, subsurf=1, decimate=0.62)
    finalize_part(bm_w, "ServantWax", mat_wax, bnames, arm, uv_scale=3.8, subsurf=0, decimate=0.145)
    finalize_part(bm_i, "ServantIron", mat_iron, bnames, arm, uv_scale=3.6, subsurf=0)
    export_raw("wax_servant")


# =============================================================================
# 2. VESPER STALKER (Mourning silk hood/robes, cracked porcelain mask, claws)
# =============================================================================
def build_vesper_stalker():
    clear_scene()
    BONES = {
        "hips": (None, 0, 1.00, 0),
        "spine": ("hips", 0, 1.18, -0.010),
        "chest": ("spine", 0, 1.40, -0.005),
        "neck": ("chest", 0, 1.60, 0.030),
        "head": ("neck", 0, 1.69, 0.055),
        "collar_l": ("chest", 0.050, 1.540, 0.0),
        "upper_arm_l": ("collar_l", 0.160, 1.530, 0),
        "forearm_l": ("upper_arm_l", 0.200, 1.205, 0),
        "hand_l": ("forearm_l", 0.212, 0.885, 0.030),
        "collar_r": ("chest", -0.050, 1.540, 0.0),
        "upper_arm_r": ("collar_r", -0.160, 1.530, 0),
        "forearm_r": ("upper_arm_r", -0.200, 1.205, 0),
        "hand_r": ("forearm_r", -0.212, 0.885, 0.030),
        "thigh_l": ("hips", 0.080, 0.98, 0),
        "shin_l": ("thigh_l", 0.086, 0.53, 0.010),
        "foot_l": ("shin_l", 0.090, 0.085, -0.008),
        "toe_l": ("foot_l", 0.090, 0.024, 0.120),
        "thigh_r": ("hips", -0.080, 0.98, 0),
        "shin_r": ("thigh_r", -0.086, 0.53, 0.010),
        "foot_r": ("shin_r", -0.090, 0.085, -0.008),
        "toe_r": ("foot_r", -0.090, 0.024, 0.120),
    }
    at = lambda n: BONES[n][1:]
    bnames = list(BONES.keys())
    bi = {n: i for i, n in enumerate(bnames)}
    arm = make_armature("VesperArm", BONES)

    mat_robe = make_pbr_material("vesperRobe", "vesper_mourning_silk", base_tint=(0.68, 0.50, 0.64), normal_strength=0.58, is_metal=False)
    mat_mask = make_pbr_material("vesperSkin", "melted_funerary_wax", base_tint=(0.94, 0.90, 0.86), normal_strength=0.50, is_metal=False)
    mat_metal = make_pbr_material("vesperMetal", "warden_oxidized_iron", base_tint=(0.78, 0.72, 0.62), normal_strength=0.72, is_metal=True)

    bm_r = bmesh.new(); wr = bm_r.verts.layers.deform.verify()
    bm_m = bmesh.new(); wm = bm_m.verts.layers.deform.verify()
    bm_e = bmesh.new(); we = bm_e.verts.layers.deform.verify()

    tw = lambda x, y, z: mix_w("hips", "spine", ramp(1.00, 1.18, y)) if y < 1.18 else (mix_w("spine", "chest", ramp(1.20, 1.40, y)) if y < 1.40 else mix_w("chest", "neck", ramp(1.55, 1.64, y)))
    def robe_pleat(pos, pt, r, f, t, a, gp):
        fl = 0.018 * (0.55 * math.sin(a * 8.0 + gp[1] * 1.9) + 0.30 * math.cos(a * 14.0 - gp[1] * 2.4))
        return pos + (pos - pt).normalized() * fl

    # Starved tall torso robe
    add_loft(bm_r, wr, bi, [
        ((0, 0.98, -0.010), 0.105, 0.088, tw),
        ((0, 1.15, -0.012), 0.125, 0.102, tw),
        ((0, 1.35, -0.008), 0.155, 0.120, tw),
        ((0, 1.50, 0.004), 0.172, 0.118, tw),
        ((0, 1.61, 0.025), 0.102, 0.095, tw),
    ], segs=32, flat_axis=True, deform=robe_pleat)

    # Flowing tattered floor-length mourning skirt
    skw = lambda x, y, z: {"hips": 1.0 - ramp(0.95, 0.45, y) * 0.65, "thigh_l": ramp(0.95, 0.45, y) * 0.65 * ramp(-0.08, 0.08, x), "thigh_r": ramp(0.95, 0.45, y) * 0.65 * (1.0 - ramp(-0.08, 0.08, x))}
    add_loft(bm_r, wr, bi, [
        ((0, 1.02, -0.010), 0.120, 0.098, skw),
        ((0, 0.78, -0.018), 0.175, 0.155, skw),
        ((0, 0.48, -0.025), 0.228, 0.210, skw),
        ((0, 0.18, -0.032), 0.275, 0.258, skw),
        ((0, 0.04, -0.036), 0.295, 0.272, skw),
    ], segs=36, flat_axis=True, deform=lambda pos, pt, r, f, t, a, gp: pos + Vector((0, 0, -0.028 * t * max(0.0, math.sin(a * 9.0)))) + (pos - pt).normalized() * (0.028 * t * math.sin(a * 11.0 + 0.5)))

    # Deep pointed Gothic cowl/hood framing the cracked funerary mask
    add_loft(bm_r, wr, bi, [
        ((0, 1.56, 0.028), 0.165, 0.145, "neck"),
        ((0, 1.66, 0.042), 0.148, 0.148, "head"),
        ((0, 1.77, 0.048), 0.138, 0.142, "head"),
        ((0, 1.85, 0.035), 0.092, 0.105, "head"),
        ((0, 1.91, -0.025), 0.038, 0.052, "head"),
    ], segs=28, flat_axis=True, gap_rad=0.62)

    # Seamless gaunt anatomical SDF face/head inside the pointed Gothic mourning cowl
    def vesper_face_gaunt(lx, ly, lz):
        # Slightly narrower hollow cheeks for pale porcelain mourning-mask silhouette
        if lz > 0.02 and -0.04 < ly < 0.03:
            lx *= 0.90
        return lx, ly, lz

    add_sdf_head(bm_m, wm, bi, "enemy_sdf_vesper_head.obj", (0, 1.735, 0.070), "head", scale_xyz=(0.98, 1.04, 1.00), sculpt_fn=vesper_face_gaunt)

    # Oxidized iron mantle clasp & hanging rosary chain with censer
    add_lump(bm_e, we, bi, (0, 1.55, 0.115), (0.030, 0.030, 0.014), "chest", 12, 10)
    ros = [((0.0, 1.02, 0.108), 0.008, 0.008, "hips"), ((0.035, 0.86, 0.142), 0.007, 0.007, "hips"), ((0.042, 0.68, 0.165), 0.007, 0.007, "hips"), ((0.042, 0.62, 0.165), 0.028, 0.028, "hips")]
    add_loft(bm_e, we, bi, ros, segs=10)

    # Draped trailing sleeves + seamless elongated SDF clawed hands
    for s_tag, sx in [("l", 1), ("r", -1)]:
        ua, fa, ha = f"upper_arm_{s_tag}", f"forearm_{s_tag}", f"hand_{s_tag}"
        A, F, H = at(ua), at(fa), at(ha)
        add_loft(bm_r, wr, bi, [
            (A, 0.056, 0.062, lambda x, y, z, u=ua: mix_w(u, "chest", 0.45)),
            (lerp3(A, F, 0.50), 0.048, 0.056, ua),
            (F, 0.065, 0.085, fa),
            (lerp3(F, H, 0.72), 0.082, 0.105, fa),  # hanging ragged bell sleeve
        ], segs=20)
        add_loft(bm_m, wm, bi, [
            (lerp3(F, H, 0.50), 0.036, 0.038, fa),
            (lerp3(F, H, 0.85), 0.028, 0.030, lambda x, y, z, f_=fa, h_=ha: mix_w(f_, h_, 0.5)),
            (lerp3(F, H, 1.03), 0.026, 0.028, ha),
        ], segs=12)
        add_sdf_enemy_hand(bm_m, wm, bi, H, sx, ha, scale=0.94, finger_stretch=1.42, curl=0.45)
        # Feet hidden slightly under tattered hem
        O = at(f"foot_{s_tag}")
        add_lump(bm_m, wm, bi, (O[0], 0.042, 0.040), (0.042, 0.038, 0.110), f"foot_{s_tag}", 12, 8)

    finalize_part(bm_r, "VesperRobe", mat_robe, bnames, arm, uv_scale=2.2, subsurf=1, decimate=0.62)
    finalize_part(bm_m, "VesperMaskSkin", mat_mask, bnames, arm, uv_scale=4.0, subsurf=0, decimate=0.145)
    finalize_part(bm_e, "VesperMetal", mat_metal, bnames, arm, uv_scale=4.5, subsurf=1)
    export_raw("vesper_stalker")


# =============================================================================
# 3. WING WARDEN (Dark forged iron baroque plate armor, cassock, bell, halberd)
# =============================================================================
def build_wing_warden():
    clear_scene()
    BONES = {
        "hips": (None, 0, 1.12, 0),
        "spine": ("hips", 0, 1.31, -0.010),
        "chest": ("spine", 0, 1.55, -0.005),
        "neck": ("chest", 0, 1.79, 0.020),
        "head": ("neck", 0, 1.87, 0.035),
        "collar_l": ("chest", 0.080, 1.715, 0.0),
        "upper_arm_l": ("collar_l", 0.262, 1.705, 0),
        "forearm_l": ("upper_arm_l", 0.320, 1.385, 0),
        "hand_l": ("forearm_l", 0.335, 1.080, 0.040),
        "collar_r": ("chest", -0.080, 1.715, 0.0),
        "upper_arm_r": ("collar_r", -0.262, 1.705, 0),
        "forearm_r": ("upper_arm_r", -0.320, 1.385, 0),
        "hand_r": ("forearm_r", -0.335, 1.080, 0.040),
        "thigh_l": ("hips", 0.120, 1.10, 0),
        "shin_l": ("thigh_l", 0.132, 0.590, 0.012),
        "foot_l": ("shin_l", 0.138, 0.110, -0.010),
        "toe_l": ("foot_l", 0.138, 0.030, 0.155),
        "thigh_r": ("hips", -0.120, 1.10, 0),
        "shin_r": ("thigh_r", -0.132, 0.590, 0.012),
        "foot_r": ("shin_r", -0.138, 0.110, -0.010),
        "toe_r": ("foot_r", -0.138, 0.030, 0.155),
    }
    at = lambda n: BONES[n][1:]
    bnames = list(BONES.keys())
    bi = {n: i for i, n in enumerate(bnames)}
    arm = make_armature("WardenArm", BONES)

    # Dark charcoal-oxblood cassock (matching sheet 11 turnaround — NO smooth pink plastic!)
    mat_coat = make_pbr_material("wardenCoat", "tailored_wool_sleeve", base_tint=(1.12, 0.20, 0.18), normal_strength=0.62, is_metal=False)
    mat_iron = make_pbr_material("servantIron", "warden_oxidized_iron", base_tint=(0.82, 0.80, 0.78), normal_strength=0.82, is_metal=True)
    mat_bronze = make_pbr_material("wardenBronze", "patinated_dark_bronze", base_tint=(1.15, 0.96, 0.70), normal_strength=0.78, is_metal=True)

    bm_c = bmesh.new(); wc = bm_c.verts.layers.deform.verify()
    bm_i = bmesh.new(); wi = bm_i.verts.layers.deform.verify()
    bm_b = bmesh.new(); wb = bm_b.verts.layers.deform.verify()

    tw = lambda x, y, z: mix_w("hips", "spine", ramp(1.12, 1.31, y)) if y < 1.31 else (mix_w("spine", "chest", ramp(1.33, 1.55, y)) if y < 1.58 else mix_w("chest", "neck", ramp(1.76, 1.84, y)))
    def q_fold(pos, pt, r, f, t, a, gp):
        return pos + (pos - pt).normalized() * (0.010 * math.sin(a * 12.0) + 0.008 * math.sin(gp[1] * 26.0))

    # Heavy quilted wool surcoat/cassock under armor
    add_loft(bm_c, wc, bi, [
        ((0, 1.08, -0.006), 0.214, 0.165, tw),
        ((0, 1.26, -0.010), 0.205, 0.158, tw),
        ((0, 1.48, -0.012), 0.236, 0.178, tw),
        ((0, 1.66, -0.006), 0.252, 0.178, tw),
        ((0, 1.79, 0.014), 0.132, 0.114, tw),
    ], segs=24, flat_axis=True, deform=q_fold)

    skw = lambda x, y, z: {"hips": 1.0 - ramp(1.06, 0.60, y) * 0.62, "thigh_l": ramp(1.06, 0.60, y) * 0.62 * ramp(-0.11, 0.11, x), "thigh_r": ramp(1.06, 0.60, y) * 0.62 * (1.0 - ramp(-0.11, 0.11, x))}
    add_loft(bm_c, wc, bi, [
        ((0, 1.15, -0.010), 0.206, 0.162, skw),
        ((0, 0.92, -0.016), 0.242, 0.200, skw),
        ((0, 0.64, -0.028), 0.286, 0.252, skw),
        ((0, 0.39, -0.036), 0.312, 0.286, skw),
    ], segs=26, flat_axis=True, gap_rad=0.25, deform=lambda pos, pt, r, f, t, a, gp: pos + (pos - pt).normalized() * (0.022 * t * math.sin(a * 11.0)))

    # Sculpted baroque cuirass with central keel ridge + bronze trim bands & belt buckle
    def cuirass(gx, gy, gz):
        if gz > 0:
            gz += 0.032 * math.exp(-((gx / 0.032) ** 2))  # pronounced breastplate keel ridge
        else:
            gz *= 0.25
        if gy < -0.07:
            gx *= 0.86
        return gx, gy, gz
    add_lump(bm_i, wi, bi, (0, 1.565, 0.095), (0.205, 0.188, 0.132), "chest", 20, 14, cuirass)
    # Belt + bronze buckle + chest rivets
    add_loft(bm_c, wc, bi, [((0, 1.148, -0.010), 0.222, 0.178, tw), ((0, 1.218, -0.010), 0.222, 0.178, tw)], segs=22, flat_axis=True)
    add_lump(bm_b, wb, bi, (0, 1.184, 0.176), (0.052, 0.044, 0.016), "hips", 10, 8)
    for y in (1.43, 1.69):
        for x in (-0.12, 0.12):
            add_lump(bm_b, wb, bi, (x, y, 0.176), (0.013, 0.013, 0.010), "chest", 7, 5)

    # Limbs: layered pauldrons, armored vambraces, articulated gauntlets, poleyns, sabatons
    for s_tag, sx in [("l", 1), ("r", -1)]:
        ua, fa, ha = f"upper_arm_{s_tag}", f"forearm_{s_tag}", f"hand_{s_tag}"
        th, sh, ft = f"thigh_{s_tag}", f"shin_{s_tag}", f"foot_{s_tag}"
        A, F, H = at(ua), at(fa), at(ha)
        add_loft(bm_c, wc, bi, [
            (A, 0.080, 0.086, lambda x, y, z, u=ua: mix_w(u, "chest", 0.5)),
            (lerp3(A, F, 0.55), 0.070, 0.076, ua),
            (F, 0.064, 0.070, lambda x, y, z, u=ua, f_=fa: mix_w(u, f_, 0.5)),
            (lerp3(F, H, 0.44), 0.060, 0.064, fa),
        ], segs=12)
        for i, rr in [(0, 1.05), (1, 0.94), (2, 0.85)]:
            add_lump(bm_i, wi, bi, (A[0] + sx * (0.014 + i * 0.015), A[1] + 0.032 - i * 0.054, A[2]), (0.118 * rr, 0.072, 0.126 * rr), ua, 14, 9, lambda gx, gy, gz: (gx, gy * (0.3 if gy < -0.01 else 1.0), gz))
            # Bronze trim band on top pauldron
            if i == 0:
                add_lump(bm_b, wb, bi, (A[0] + sx * 0.065, A[1] + 0.032, A[2] + 0.092), (0.014, 0.014, 0.010), ua, 6, 4)
        add_lump(bm_i, wi, bi, (F[0] + sx * 0.016, F[1], F[2] - 0.012), (0.068, 0.064, 0.078), fa, 10, 8)
        add_loft(bm_i, wi, bi, [
            (lerp3(F, H, 0.36), 0.082, 0.086, fa),
            (lerp3(F, H, 0.72), 0.058, 0.064, fa),
            (lerp3(F, H, 0.98), 0.052, 0.058, fa),
        ], segs=12)
        add_sdf_enemy_hand(bm_i, wi, bi, H, sx, ha, scale=1.18, finger_stretch=1.02, curl=0.35 if sx < 0 else 0.18)

        T, S, O = at(th), at(sh), at(ft)
        add_loft(bm_c, wc, bi, [((T[0], T[1] + 0.02, 0), 0.112, 0.120, th), (lerp3(T, S, 0.5), 0.096, 0.104, th), (S, 0.074, 0.080, sh)], segs=12)
        add_lump(bm_i, wi, bi, (S[0], S[1], S[2] + 0.044), (0.070, 0.078, 0.058), sh, 10, 8)
        add_loft(bm_i, wi, bi, [(lerp3(S, O, 0.1), 0.084, 0.090, sh), (lerp3(S, O, 0.6), 0.068, 0.076, sh), ((O[0], 0.06, 0.0), 0.064, 0.076, sh)], segs=12)
        add_lump(bm_i, wi, bi, (O[0], 0.055, 0.060), (0.066, 0.056, 0.165), ft, 10, 8, lambda gx, gy, gz: (gx, max(-0.052, gy), gz))

    # Sculpted funerary pot-helm with bronze brow rim & deep dark T-visor (visor zone at head + (0, 0.135, 0.105))
    add_loft(bm_i, wi, bi, [
        ((0, 1.845, 0.038), 0.118, 0.128, "head"),
        ((0, 1.868, 0.038), 0.128, 0.138, "head"),
        ((0, 1.985, 0.036), 0.122, 0.134, "head"),
        ((0, 2.075, 0.032), 0.118, 0.128, "head"),
        ((0, 2.138, 0.025), 0.082, 0.090, "head"),
        ((0, 2.172, 0.020), 0.024, 0.026, "head"),
    ], segs=22, flat_axis=True)
    # Recessed anatomical SDF face mask inside the pot-helm visor
    add_sdf_head(bm_b, wb, bi, "enemy_sdf_warden_head.obj", (0, 1.985, 0.052), "head", scale_xyz=(0.74, 0.78, 0.76))
    # Bronze crown band & nasal bar
    add_loft(bm_b, wb, bi, [((0, 2.052, 0.034), 0.126, 0.138, "head"), ((0, 2.074, 0.033), 0.126, 0.138, "head")], segs=22, flat_axis=True)
    add_loft(bm_b, wb, bi, [((0, 2.075, 0.155), 0.012, 0.012, "head"), ((0, 1.995, 0.178), 0.012, 0.012, "head"), ((0, 1.880, 0.172), 0.012, 0.012, "head")], segs=7)

    # Cracked bronze hall bell suspended on wrought-iron shoulder yoke
    add_loft(bm_i, wi, bi, [
        ((-0.150, 1.32, -0.190), 0.015, 0.015, "chest"),
        ((-0.180, 1.92, -0.200), 0.014, 0.014, "chest"),
        ((-0.240, 2.23, -0.120), 0.013, 0.013, "chest"),
        ((-0.385, 2.21, 0.030), 0.011, 0.011, "chest"),
    ], segs=8)
    add_loft(bm_b, wb, bi, [
        ((-0.392, 2.19, 0.036), 0.022, 0.022, "chest"),
        ((-0.392, 2.14, 0.036), 0.058, 0.058, "chest"),
        ((-0.392, 2.04, 0.036), 0.078, 0.078, "chest"),
        ((-0.392, 1.97, 0.036), 0.114, 0.114, "chest"),
    ], segs=18, flat_axis=True)

    # Ornate baroque beaked halberd/staff of office in hand_r
    hx, hy, hz = at("hand_r")
    X, Z, y0 = hx + 0.026, hz + 0.006, hy - 0.085
    add_loft(bm_i, wi, bi, [
        ((X, y0 - 0.90, Z), 0.014, 0.014, "hand_r"),
        ((X, y0 + 0.72, Z), 0.017, 0.017, "hand_r"),
        ((X, y0 + 0.80, Z), 0.028, 0.028, "hand_r"),
        ((X, y0 + 1.18, Z), 0.006, 0.006, "hand_r"),
    ], segs=9)
    # Crescent halberd blade & rear fluke
    add_loft(bm_i, wi, bi, [
        ((X, y0 + 0.86, Z - 0.11), 0.008, 0.036, "hand_r"),
        ((X, y0 + 0.88, Z + 0.02), 0.012, 0.032, "hand_r"),
        ((X, y0 + 0.86, Z + 0.16), 0.006, 0.042, "hand_r"),
        ((X, y0 + 0.80, Z + 0.24), 0.003, 0.008, "hand_r"),
    ], segs=8)
    add_loft(bm_b, wb, bi, [((X, y0 - 0.90, Z), 0.022, 0.022, "hand_r"), ((X, y0 - 0.81, Z), 0.024, 0.024, "hand_r")], segs=10)

    finalize_part(bm_c, "WardenCassock", mat_coat, bnames, arm, uv_scale=2.2, subsurf=1, decimate=0.68)
    finalize_part(bm_i, "WardenArmor", mat_iron, bnames, arm, uv_scale=2.8, subsurf=0, decimate=0.22)
    finalize_part(bm_b, "WardenBronze", mat_bronze, bnames, arm, uv_scale=3.4, subsurf=0, decimate=0.14)
    export_raw("wing_warden")


if __name__ == "__main__":
    build_wax_servant()
    build_vesper_stalker()
    build_wing_warden()
    print("[DONE] All 3 raw Blender enemy GLBs exported.")
