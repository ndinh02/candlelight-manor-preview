#!/usr/bin/env python3
"""
Candlelight Manor — Blender 4.0 Sculpted Floor Statue Builder
Exports:
  1. candlelight_test_01/assets/models/props/obj_09_leaping_hare.glb
     - Fluted classical limestone pedestal (16 concave flutes, molded base/capital)
     - Sculpted anatomical dark patinated bronze leaping hare (material: 'patinated_dark_bronze')
  2. candlelight_test_01/assets/models/props/cloister_sheeted_statue.glb
     - Stepped carved limestone plinth (0.66 x 0.66 m)
     - Sculpted draped Holland linen dust sheet with asymmetric gravity folds, gathered pleats,
       braided hemp throat cord, and pooling hem over plinth edges.

Uses Gemini Banana Pro 3 PBR maps baked by tools/bake_asset_pbr.py into sheets/pbr_sources/baked/.
Coordinate mapping: Blender (x, y, z) -> glTF (x, z, -y) via export_yup=True.
"""

import math
import os
from pathlib import Path
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

ROOT = Path(__file__).resolve().parent.parent
TEX_DIR = ROOT / "sheets" / "pbr_sources" / "baked"
OUT_DIR = ROOT / "assets" / "models" / "props"
OUT_DIR.mkdir(parents=True, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_pbr_material(name, tex_prefix, rough_scale=1.0, metal_scale=1.0, normal_strength=1.0, uv_scale=(1.0, 1.0), base_tint=(1.0, 1.0, 1.0), is_metal=False):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    # UV mapping node for tiling if needed
    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (uv_scale[0], uv_scale[1], 1.0)
    nt.links.new(tex_coord.outputs["UV"], mapping.inputs["Vector"])

    # Albedo
    alb_path = TEX_DIR / f"{tex_prefix}_albedo.jpg"
    if alb_path.exists():
        img = bpy.data.images.load(str(alb_path))
        img.colorspace_settings.name = "sRGB"
        tex_alb = nt.nodes.new("ShaderNodeTexImage")
        tex_alb.image = img
        nt.links.new(mapping.outputs["Vector"], tex_alb.inputs["Vector"])
        if base_tint != (1.0, 1.0, 1.0):
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.blend_type = "MULTIPLY"
            mix.inputs["Factor"].default_value = 1.0
            mix.inputs["B"].default_value = (base_tint[0], base_tint[1], base_tint[2], 1.0)
            nt.links.new(tex_alb.outputs["Color"], mix.inputs["A"])
            nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
        else:
            nt.links.new(tex_alb.outputs["Color"], bsdf.inputs["Base Color"])
    else:
        bsdf.inputs["Base Color"].default_value = (base_tint[0], base_tint[1], base_tint[2], 1.0)

    # Normal
    nrm_path = TEX_DIR / f"{tex_prefix}_normal.jpg"
    if nrm_path.exists():
        img_n = bpy.data.images.load(str(nrm_path))
        img_n.colorspace_settings.name = "Non-Color"
        tex_n = nt.nodes.new("ShaderNodeTexImage")
        tex_n.image = img_n
        nt.links.new(mapping.outputs["Vector"], tex_n.inputs["Vector"])
        nrm_node = nt.nodes.new("ShaderNodeNormalMap")
        nrm_node.inputs["Strength"].default_value = normal_strength
        nt.links.new(tex_n.outputs["Color"], nrm_node.inputs["Color"])
        nt.links.new(nrm_node.outputs["Normal"], bsdf.inputs["Normal"])

    # Packed ORM (R=AO, G=Roughness, B=Metalness)
    orm_path = TEX_DIR / f"{tex_prefix}_orm.jpg"
    if orm_path.exists():
        img_o = bpy.data.images.load(str(orm_path))
        img_o.colorspace_settings.name = "Non-Color"
        tex_o = nt.nodes.new("ShaderNodeTexImage")
        tex_o.image = img_o
        nt.links.new(mapping.outputs["Vector"], tex_o.inputs["Vector"])
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(tex_o.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
        bsdf.inputs["Roughness"].default_value = rough_scale
        if is_metal:
            nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
            bsdf.inputs["Metallic"].default_value = metal_scale
        else:
            bsdf.inputs["Metallic"].default_value = 0.0
    else:
        bsdf.inputs["Roughness"].default_value = 0.5 * rough_scale
        bsdf.inputs["Metallic"].default_value = metal_scale if is_metal else 0.0

    return mat


def make_beveled_box_bm(bm, w, d, h, z_center, bevel_width=0.008, segs=2, uv_scale=1.6):
    res = bmesh.ops.create_cube(bm, size=1.0)
    verts = res["verts"]
    bmesh.ops.scale(bm, vec=(w, d, h), verts=verts)
    bmesh.ops.translate(bm, vec=(0.0, 0.0, z_center), verts=verts)
    edges = list({e for v in verts for e in v.link_edges})
    bmesh.ops.bevel(bm, geom=edges, offset=bevel_width, segments=segs, affect="EDGES", clamp_overlap=True)
    return bm


def make_lathe_bm(bm, profile_rz, segs=48, flute_fn=None, cap_bottom=True, cap_top=True):
    """profile_rz: list of (radius, z) from bottom to top."""
    rings = []
    for r, z in profile_rz:
        ring = []
        for s in range(segs):
            a = (s / segs) * math.tau
            rr = r + (flute_fn(a, r, z) if flute_fn else 0.0)
            v = bm.verts.new((math.cos(a) * rr, math.sin(a) * rr, z))
            ring.append(v)
        rings.append(ring)
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for s in range(segs):
            s1 = (s + 1) % segs
            bm.faces.new((r0[s], r0[s1], r1[s1], r1[s]))
    if cap_bottom and profile_rz[0][0] > 1e-4:
        c = bm.verts.new((0.0, 0.0, profile_rz[0][1]))
        for s in range(segs):
            s1 = (s + 1) % segs
            bm.faces.new((c, rings[0][s1], rings[0][s]))
    if cap_top and profile_rz[-1][0] > 1e-4:
        c = bm.verts.new((0.0, 0.0, profile_rz[-1][1]))
        for s in range(segs):
            s1 = (s + 1) % segs
            bm.faces.new((c, rings[-1][s], rings[-1][s1]))


def make_tube_loft(bm, points_radii, segs=18, closed_start=True, closed_end=True, deform_fn=None):
    """
    points_radii: list of (Vector(x,y,z), rx, ry) where rx is local-right, ry is local-up/normal.
    Produces smooth quad rings with outward-facing normals.
    """
    rings = []
    n = len(points_radii)
    prev_up = Vector((0.0, 0.0, 1.0))
    for i, (pt, rx, ry) in enumerate(points_radii):
        if i == 0:
            tangent = (points_radii[1][0] - pt).normalized()
        elif i == n - 1:
            tangent = (pt - points_radii[i - 1][0]).normalized()
        else:
            tangent = (points_radii[i + 1][0] - points_radii[i - 1][0]).normalized()
        if tangent.length < 1e-6:
            tangent = Vector((0.0, 1.0, 0.0))

        # Parallel transport frame to prevent twisting
        up = prev_up - tangent * prev_up.dot(tangent)
        if up.length < 1e-4:
            fallback = Vector((1.0, 0.0, 0.0)) if abs(tangent.x) < 0.8 else Vector((0.0, 0.0, 1.0))
            up = fallback - tangent * fallback.dot(tangent)
        up.normalize()
        right = tangent.cross(up).normalized()
        up = right.cross(tangent).normalized()
        prev_up = up

        ring = []
        t = i / max(1, n - 1)
        for s in range(segs):
            a = (s / segs) * math.tau
            dx = math.cos(a) * rx
            dy = math.sin(a) * ry
            pos = pt + right * dx + up * dy
            if deform_fn:
                pos = deform_fn(pos, pt, right, up, tangent, t, a)
            ring.append(bm.verts.new(pos))
        rings.append(ring)

    for i in range(n - 1):
        r0, r1 = rings[i], rings[i + 1]
        for s in range(segs):
            s1 = (s + 1) % segs
            bm.faces.new((r0[s], r0[s1], r1[s1], r1[s]))
    if closed_start:
        p0 = points_radii[0][0]
        t0 = (points_radii[1][0] - p0).normalized()
        tip = bm.verts.new(p0 - t0 * min(points_radii[0][1], points_radii[0][2]) * 0.45)
        for s in range(segs):
            s1 = (s + 1) % segs
            bm.faces.new((tip, rings[0][s1], rings[0][s]))
    if closed_end:
        p1 = points_radii[-1][0]
        t1 = (p1 - points_radii[-2][0]).normalized()
        tip = bm.verts.new(p1 + t1 * min(points_radii[-1][1], points_radii[-1][2]) * 0.45)
        for s in range(segs):
            s1 = (s + 1) % segs
            bm.faces.new((tip, rings[-1][s], rings[-1][s1]))


def finalize_mesh(bm, name, mat, smooth=True, uv_scale=1.0, box_uv=True, subsurf=0):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    if smooth:
        for p in mesh.polygons:
            p.use_smooth = True

    if subsurf > 0:
        mod = obj.modifiers.new("Subsurf", "SUBSURF")
        mod.levels = subsurf
        mod.render_levels = subsurf
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)

    # Clean box/triplanar-like continuous UV projection so textures never stretch across tubes/flutes.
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
    return obj


def export_glb(filepath):
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=str(filepath),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=True,
        export_materials="EXPORT",
        export_image_format="JPEG",
        export_image_quality=70,
        export_draco_mesh_compression_enable=False,
    )
    size_kb = filepath.stat().st_size / 1024
    print(f"[EXPORT] {filepath.name}: {size_kb:.1f} KB")


def build_leaping_hare():
    clear_scene()
    mat_stone = make_pbr_material("carved_limestone_pedestal", "carved_limestone_marble", normal_strength=0.68, uv_scale=(1.0, 1.0), is_metal=False)
    mat_bronze = make_pbr_material("patinated_dark_bronze", "patinated_dark_bronze", normal_strength=0.72, uv_scale=(1.0, 1.0), is_metal=True)

    # --- 1. Fluted Classical Limestone Pedestal (Blender Z = height 0..1.14 m) ---
    bm_ped = bmesh.new()
    # Stepped plinth base (0.44 x 0.44 m footprint blocks player radius cleanly)
    make_beveled_box_bm(bm_ped, 0.44, 0.44, 0.10, 0.05, bevel_width=0.012, segs=2)
    make_beveled_box_bm(bm_ped, 0.37, 0.37, 0.05, 0.125, bevel_width=0.008, segs=2)
    # Molded classical Attic base + 16-flute concave column shaft + echinus capital
    shaft_profile = [
        (0.175, 0.150),
        (0.184, 0.168),  # lower torus
        (0.168, 0.188),
        (0.148, 0.205),  # scotia
        (0.160, 0.222),  # upper torus
        (0.150, 0.240),
        (0.147, 0.360),
        (0.143, 0.560),
        (0.137, 0.780),
        (0.130, 0.945),
        (0.144, 0.962),  # astragal necking ring
        (0.132, 0.978),
        (0.156, 1.005),  # echinus flare
        (0.178, 1.028),
    ]
    def flute(a, r, z):
        if 0.255 < z < 0.930:
            fade = min(1.0, (z - 0.255) / 0.035, (0.930 - z) / 0.035)
            # 16 concave classical Doric/Ionic flutes with crisp fillets
            c = math.cos(a * 16.0)
            return -0.0105 * fade * max(0.0, c) ** 0.75
        return 0.0

    make_lathe_bm(bm_ped, shaft_profile, segs=48, flute_fn=flute, cap_bottom=True, cap_top=True)
    make_beveled_box_bm(bm_ped, 0.38, 0.38, 0.055, 1.055, bevel_width=0.009, segs=1)
    make_beveled_box_bm(bm_ped, 0.42, 0.42, 0.055, 1.110, bevel_width=0.010, segs=1)
    finalize_mesh(bm_ped, "Pedestal", mat_stone, smooth=True, uv_scale=1.8, subsurf=0)

    # --- 2. Sculpted Bronze Plinth & Anatomical Leaping Hare (Blender Y forward -> glTF -Z) ---
    bm_hare = bmesh.new()

    # Molded oval bronze plaque seated on pedestal top (z = 1.137..1.178)
    plaque_prof = [
        (0.135, 1.136), (0.145, 1.148), (0.138, 1.162), (0.122, 1.172), (0.118, 1.178)
    ]
    tmp_bm = bmesh.new()
    make_lathe_bm(tmp_bm, plaque_prof, segs=28, cap_bottom=True, cap_top=True)
    bmesh.ops.scale(tmp_bm, vec=(0.82, 1.28, 1.0), verts=tmp_bm.verts)
    bmesh.ops.rotate(tmp_bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(-22), 3, "Z"), verts=tmp_bm.verts)
    for v in tmp_bm.verts:
        bm_hare.verts.new(v.co)
    bm_hare.verts.ensure_lookup_table()
    offset = len(bm_hare.verts) - len(tmp_bm.verts)
    for f in tmp_bm.faces:
        bm_hare.faces.new([bm_hare.verts[offset + v.index] for v in f.verts])
    tmp_bm.free()

    # Transform matrix so hare leaps dynamically across the plaque
    yaw = Matrix.Rotation(math.radians(-22), 3, "Z")
    base_z = 1.176

    def pt(x, y, z):
        return yaw @ Vector((x, y, base_z + z))

    # Sculpted arched torso + ribcage + narrow loin + neck + lagomorph cranium
    def torso_deform(pos, center, right, up, tang, t, a):
        # Flatten underside subtly along ribcage, add spine ridge on back (up > 0)
        d = pos - center
        su = d.dot(up)
        sr = d.dot(right)
        if su > 0 and 0.1 < t < 0.72:
            # Dorsal spine ridge
            ridge = math.exp(-((sr / 0.018) ** 2)) * 0.008 * math.sin(t * math.pi)
            pos = pos + up * ridge
        if 0.05 < t < 0.35:
            # Slight pelvic lateral swell for haunches
            pos = pos + right * math.copysign(0.009 * math.sin(((t - 0.05) / 0.30) * math.pi), sr)
        return pos

    body_pts = [
        (pt(0.0, -0.172, 0.145), 0.022, 0.024),   # rump tip
        (pt(0.0, -0.135, 0.172), 0.052, 0.054),   # pelvis / haunches
        (pt(0.0, -0.075, 0.210), 0.048, 0.048),   # muscular lower back
        (pt(0.0, -0.010, 0.232), 0.036, 0.038),   # pinched leaping loin
        (pt(0.0, 0.055, 0.258), 0.046, 0.056),    # deep ribcage rear
        (pt(0.0, 0.115, 0.292), 0.050, 0.062),    # broad chest / scapulae
        (pt(0.0, 0.158, 0.335), 0.036, 0.042),    # base of arched neck
        (pt(0.0, 0.184, 0.372), 0.030, 0.033),    # upper neck
        (pt(0.0, 0.212, 0.394), 0.035, 0.035),    # cranium / cheekbones
        (pt(0.0, 0.246, 0.395), 0.025, 0.026),    # eye brow / snout bridge
        (pt(0.0, 0.278, 0.386), 0.016, 0.017),    # muzzle
        (pt(0.0, 0.292, 0.382), 0.009, 0.010),    # nose tip
    ]
    make_tube_loft(bm_hare, body_pts, segs=12, closed_start=True, closed_end=True, deform_fn=torso_deform)

    # Alert swept-back cupped long ears
    for s in (-1.0, 1.0):
        def ear_cup(pos, center, right, up, tang, t, a, sx=s):
            # Flatten front-to-back and cup gently inward
            d = pos - center
            sr = d.dot(right)
            su = d.dot(up)
            # Inner concavity facing slightly forward-outward
            cup = 0.0045 * (1.0 - (sr / 0.016) ** 2) * math.sin(t * math.pi)
            if su > 0:
                pos = pos - up * cup * 1.4
            return pos
        ear_pts = [
            (pt(s * 0.016, 0.195, 0.415), 0.010, 0.007),
            (pt(s * 0.024, 0.172, 0.455), 0.015, 0.007),
            (pt(s * 0.030, 0.140, 0.500), 0.016, 0.006),
            (pt(s * 0.034, 0.106, 0.535), 0.012, 0.005),
            (pt(s * 0.036, 0.080, 0.556), 0.006, 0.003),
        ]
        make_tube_loft(bm_hare, ear_pts, segs=8, closed_start=True, closed_end=True, deform_fn=ear_cup)

    # Powerful muscular hindquarters (thigh -> hock -> braced long hind foot planted on bronze plaque)
    for s in (-1.0, 1.0):
        hind_pts = [
            (pt(s * 0.038, -0.108, 0.192), 0.038, 0.048),  # hip muscle mass
            (pt(s * 0.049, -0.118, 0.142), 0.034, 0.040),  # bulging thigh
            (pt(s * 0.052, -0.155, 0.095), 0.021, 0.025),  # tapered gaskin
            (pt(s * 0.048, -0.178, 0.044), 0.014, 0.016),  # angular hock joint
            (pt(s * 0.046, -0.140, 0.015), 0.014, 0.011),  # metatarsus braced down
            (pt(s * 0.045, -0.090, 0.006), 0.016, 0.009),  # broad hare paw on plaque
            (pt(s * 0.045, -0.068, 0.005), 0.012, 0.007),  # toes
        ]
        make_tube_loft(bm_hare, hind_pts, segs=8, closed_start=True, closed_end=True)

    # Athletic reaching forelegs suspended mid-leap
    for s in (-1.0, 1.0):
        off_y = 0.020 if s > 0 else -0.015
        off_z = 0.012 if s > 0 else -0.008
        fore_pts = [
            (pt(s * 0.036, 0.108, 0.278), 0.024, 0.028),          # scapula / shoulder
            (pt(s * 0.044, 0.132, 0.228), 0.018, 0.020),          # humerus
            (pt(s * 0.042, 0.186 + off_y, 0.195 + off_z), 0.013, 0.014),  # slender forearm
            (pt(s * 0.038, 0.238 + off_y, 0.178 + off_z), 0.010, 0.011),  # wrist
            (pt(s * 0.037, 0.262 + off_y, 0.156 + off_z), 0.012, 0.009),  # arched reaching paw
            (pt(s * 0.037, 0.275 + off_y, 0.140 + off_z), 0.009, 0.006),  # toes
        ]
        make_tube_loft(bm_hare, fore_pts, segs=8, closed_start=True, closed_end=True)

    # Tufted upturned scut tail
    tail_pts = [
        (pt(0.0, -0.165, 0.156), 0.018, 0.018),
        (pt(0.0, -0.198, 0.178), 0.022, 0.024),
        (pt(0.0, -0.215, 0.205), 0.016, 0.018),
        (pt(0.0, -0.210, 0.228), 0.009, 0.010),
    ]
    make_tube_loft(bm_hare, tail_pts, segs=8, closed_start=True, closed_end=True)

    # Small raised brow/eye bosses and muzzle cheeks for believable close-up relief
    for s in (-1.0, 1.0):
        res = bmesh.ops.create_uvsphere(bm_hare, u_segments=8, v_segments=6, radius=0.011)
        bmesh.ops.scale(bm_hare, vec=(0.65, 1.15, 0.90), verts=res["verts"])
        bmesh.ops.translate(bm_hare, vec=pt(s * 0.024, 0.236, 0.402), verts=res["verts"])

    finalize_mesh(bm_hare, "BronzeHare", mat_bronze, smooth=True, uv_scale=4.2, subsurf=1)

    export_glb(OUT_DIR / "obj_09_leaping_hare.glb")


def build_cloister_sheeted_statue():
    clear_scene()
    mat_stone = make_pbr_material("carved_limestone_pedestal", "carved_limestone_marble", normal_strength=0.68)
    mat_linen = make_pbr_material("dust_sheet_linen", "holland_dust_sheet", normal_strength=0.62)
    mat_cord = make_pbr_material("hemp_cord", "holland_dust_sheet", normal_strength=0.72, base_tint=(0.76, 0.67, 0.50))

    # --- 1. Classical Stepped Limestone Plinth (0.66 x 0.66 m, height 0..0.34 m) ---
    bm_p = bmesh.new()
    make_beveled_box_bm(bm_p, 0.66, 0.66, 0.08, 0.04, bevel_width=0.014, segs=1)
    make_beveled_box_bm(bm_p, 0.58, 0.58, 0.21, 0.185, bevel_width=0.012, segs=1)
    make_beveled_box_bm(bm_p, 0.62, 0.62, 0.05, 0.315, bevel_width=0.012, segs=1)
    finalize_mesh(bm_p, "StatuePlinth", mat_stone, smooth=True, uv_scale=1.5, subsurf=0)

    # --- 2. Sculpted Draped Holland Linen Sheet Over Classical Human Figure ---
    # Silhouette matches wing2Builder.js bounds cleanly (~y=0.34..2.14 m -> glTF Y)
    bm_s = bmesh.new()
    segs = 44
    rings = 38
    z_bot = 0.28   # slight overhang pooling onto plinth bevel!
    z_top = 2.13
    ring_verts = []

    def body_radius(a, t):
        """Classical contrapposto human figure under heavy draped linen, t=0 bottom, t=1 crown."""
        z = z_bot + t * (z_top - z_bot)
        # Base human envelope
        if t > 0.91:  # rounded head crown
            ht = (t - 0.91) / 0.09
            r = 0.118 * math.sqrt(max(0.0, 1.0 - ht * ht))
            rx, ry = r * 0.90, r * 1.06
        elif t > 0.82:  # veiled head, chin, face curve
            ht = (t - 0.82) / 0.09
            r = 0.088 + 0.036 * math.sin(ht * math.pi * 0.82)
            # Subtle nose/brow ridge facing +Y (which maps to glTF -Z) or -Y (glTF +Z facing cloister)
            brow = 0.022 * math.exp(-(((a + math.pi / 2) % math.tau - math.pi) ** 2) * 0.0)
            face = 0.026 * max(0.0, -math.sin(a)) * math.sin(ht * math.pi)
            rx, ry = r * 0.92, r * 1.08 + face
        elif t > 0.78:  # tightly corded throat neck pinch
            nt = (t - 0.78) / 0.04
            r = 0.084 + 0.012 * abs(nt - 0.4)
            rx, ry = r * 0.95, r * 0.95
        elif t > 0.66:  # draped shoulders & folded elbows beneath cloth
            st = (t - 0.66) / 0.12
            swell = math.sin(st * math.pi)
            # Broad shoulders across X axis
            rx = 0.235 - 0.03 * (1.0 - st) + 0.035 * (1.0 - abs(st - 0.65))
            ry = 0.148 + 0.022 * swell
            # Slight forward offset for bent right forearm clutching chest
            r = rx * (math.cos(a) ** 2) + ry * (math.sin(a) ** 2)
            arm_bump = 0.032 * max(0.0, -math.sin(a)) * math.exp(-((a + 1.15) ** 2) * 1.6) * (1.0 - st * 0.7)
            return r + arm_bump, 0.0
        elif t > 0.36:  # flowing torso & hip contrapposto
            mt = (t - 0.36) / 0.30
            rx = 0.228 + 0.032 * (1.0 - mt)
            ry = 0.168 + 0.025 * (1.0 - mt)
            # Subtle contrapposto hip shift toward +X
            cx_shift = 0.018 * math.sin(mt * math.pi)
            r = rx * (math.cos(a) ** 2) + ry * (math.sin(a) ** 2)
            return r, cx_shift
        else:  # flared draped gown/sheet pooling onto plinth cap
            bt = t / 0.36
            flare = (1.0 - bt) ** 1.35
            rx = 0.260 + 0.092 * flare
            ry = 0.195 + 0.088 * flare
            r = rx * (math.cos(a) ** 2) + ry * (math.sin(a) ** 2)
            # Edge drape falls slightly lower over the plinth lip
            return r, 0.0

        return rx * (math.cos(a) ** 2) + ry * (math.sin(a) ** 2), 0.0

    for j in range(rings):
        t = j / (rings - 1)
        z = z_bot + t * (z_top - z_bot)
        neck_dist = abs(t - 0.80)
        cinch = math.exp(-((neck_dist / 0.045) ** 2))
        low = max(0.0, 0.82 - t) / 0.82
        ring = []
        for s in range(segs):
            a = (s / segs) * math.tau
            r, cx_shift = body_radius(a, t)
            # Multi-frequency asymmetric vertical gravity pleats radiating downward from shoulders & throat cord
            p1 = math.sin(a * 7.0 + 0.4 + 0.7 * (1.0 - t))
            p2 = math.sin(a * 13.0 - 1.1 + 1.5 * (1.0 - t))
            p3 = math.cos(a * 21.0 + 2.3 + 2.2 * (1.0 - t))
            pleat_amp = (0.012 + 0.036 * (low ** 0.85)) * (1.0 - 0.65 * cinch)
            # Sharp tucked folds radiating just below the hemp throat cord
            cord_pleats = 0.014 * math.sin(a * 18.0) * math.exp(-(((t - 0.74) / 0.055) ** 2))
            drape_r = max(0.008, r + pleat_amp * (0.58 * p1 + 0.28 * p2 + 0.14 * p3) + cord_pleats)
            # Hem undulation & subtle plinth-top pooling tuck
            hem_z = z
            if t < 0.08:
                pool = (1.0 - t / 0.08)
                drape_r += 0.020 * pool * (0.5 + 0.5 * p1)
                # Keep hem seated neatly at z >= 0.295 (top of plinth edge is 0.34, lip drops to 0.29)
                hem_z = 0.305 + 0.038 * (1.0 - pool) + 0.016 * (0.5 + 0.5 * math.sin(a * 6.0 + 0.7)) * pool
            elif t > 0.999:
                drape_r = 0.003
            v = bm_s.verts.new((cx_shift + math.cos(a) * drape_r, math.sin(a) * drape_r, hem_z))
            ring.append(v)
        ring_verts.append(ring)

    for j in range(rings - 1):
        r0, r1 = ring_verts[j], ring_verts[j + 1]
        for s in range(segs):
            s1 = (s + 1) % segs
            bm_s.faces.new((r0[s], r0[s1], r1[s1], r1[s]))
    # Close crown and bottom hem cleanly
    top_c = bm_s.verts.new((0.0, 0.0, z_top + 0.003))
    for s in range(segs):
        bm_s.faces.new((top_c, ring_verts[-1][s], ring_verts[-1][(s + 1) % segs]))
    bot_c = bm_s.verts.new((0.0, 0.0, 0.335))
    for s in range(segs):
        bm_s.faces.new((bot_c, ring_verts[0][(s + 1) % segs], ring_verts[0][s]))
    finalize_mesh(bm_s, "DustSheet", mat_linen, smooth=True, uv_scale=2.2, subsurf=0)

    # --- 3. Braided Hemp Cord Cinched Tightly Around Throat + Hanging Knotted Tails ---
    bm_c = bmesh.new()
    cord_pts = []
    cord_z = z_bot + 0.80 * (z_top - z_bot)
    for s in range(44):
        a = (s / 44) * math.tau
        rr = 0.095 + 0.002 * math.sin(a * 18.0)
        cord_pts.append((Vector((math.cos(a) * rr, math.sin(a) * rr, cord_z + 0.003 * math.cos(a * 2.0))), 0.0085, 0.0085))
    # Close torus manually with make_tube_loft + seam bridge
    cord_pts.append(cord_pts[0])
    make_tube_loft(bm_c, cord_pts, segs=10, closed_start=False, closed_end=False)
    # Two trailing knotted cord tails hanging down the front (-Y in Blender = +Z glTF)
    for side, lng in [(-1.0, 0.28), (1.0, 0.22)]:
        tail = [
            (Vector((side * 0.012, -0.096, cord_z - 0.005)), 0.0075, 0.0075),
            (Vector((side * 0.026, -0.132, cord_z - lng * 0.35)), 0.007, 0.007),
            (Vector((side * 0.032, -0.158, cord_z - lng * 0.72)), 0.0065, 0.0065),
            (Vector((side * 0.036, -0.165, cord_z - lng)), 0.008, 0.008),  # frayed knot end
        ]
        make_tube_loft(bm_c, tail, segs=8, closed_start=True, closed_end=True)
    finalize_mesh(bm_c, "ThroatCord", mat_cord, smooth=True, uv_scale=6.0, subsurf=0)

    export_glb(OUT_DIR / "cloister_sheeted_statue.glb")


if __name__ == "__main__":
    build_leaping_hare()
    build_cloister_sheeted_statue()
    print("[DONE] Both sculpted statues exported cleanly.")
