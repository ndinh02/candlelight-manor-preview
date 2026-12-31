#!/usr/bin/env python3
"""
Candlelight Manor: the player's two hands, from sheet 07.

    blender -b --python-exit-code 1 --python tools/blender_build_fp_hands.py -- [--out <folder>]

Writes raw fp_hand_rig.glb (right) and fp_hand_left.glb (left) to the scratch folder. The left has no
pictures on purpose: fpRig.js gives it the right hand's materials, and both use the same UV atlas.
Then wire and pack each one:

    node tools/wire_glb_ao.mjs <raw.glb>
    node tools/attach_enemy_clips.mjs fp_hand_rig --pack --raw <raw.glb> --out assets/models/viewmodel/fp_hand_rig.glb

This file holds the 25 bones, which have to stay exactly as fpRig.js expects them:
  rig_root, sleeve_upper, forearm_twist, cuff_linen, hand_wrist,
  thumb_01..03, index_01..03, middle_01..03, ring_01..03, pinky_01..03,
  socket_prop, prop_part_a, prop_part_b, prop_hammer, socket_fx.
The glove is made in blender_fp_glove.py, the linen cuff and the coat sleeve in blender_fp_sleeve.py.

Coordinate mapping: Blender (x, y, z) -> glTF (x, z, -y) via export_yup=True.
So glTF (gx, gy, gz) == Blender (gx, -gz, gy).
"""

import os
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parent.parent
SCRATCH = Path(os.environ.get("MANOR_SCRATCH", ROOT / ".scratch"))

FINGERS = ["index", "middle", "ring", "pinky"]
LENGTHS = {
    "index": [0.044, 0.027, 0.024],
    "middle": [0.048, 0.030, 0.025],
    "ring": [0.044, 0.028, 0.024],
    "pinky": [0.034, 0.021, 0.020],
    "thumb": [0.040, 0.034, 0.029],
}

THUMB_DIR_GLTF = Vector((-0.42, 0.50, -0.76)).normalized()


def g2b(v):
    """glTF (x, y, z) -> Blender (x, -z, y)."""
    return Vector((v[0], -v[2], v[1]))


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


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


def build_hand_glb(side, out_path):
    from blender_fp_glove import build_glove
    from blender_fp_sleeve import build_sleeve

    clear_scene()
    bone_defs, world_gltf, tdir_gltf = compute_bones(side)
    names = [b[0] for b in bone_defs]
    arm = make_armature("FpHandArmature", bone_defs, world_gltf, side, tdir_gltf)
    parts = build_glove(side, arm, names) + build_sleeve(side, arm, names)
    for o in parts:  # a face with five corners or more makes the exporter leave out the tangents of the whole mesh
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
        bm.to_mesh(o.data)
        bm.free()
    bpy.ops.object.select_all(action="DESELECT")
    for o in [arm] + parts:
        o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=str(out_path), export_format="GLB", use_selection=True, export_yup=True, export_apply=False,
        export_tangents=True, export_skins=True, export_all_influences=False, export_materials="EXPORT",
        export_image_format="JPEG" if side > 0 else "NONE", export_image_quality=82,
    )
    tris = sum(len(p.vertices) - 2 for o in parts for p in o.data.polygons)
    print(f"[hands] {out_path.name}: {tris} triangles, {out_path.stat().st_size / 1024:.0f} KB raw")


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = Path(argv[argv.index("--out") + 1]) if "--out" in argv else SCRATCH / "raw_hands"
    out.mkdir(parents=True, exist_ok=True)
    build_hand_glb(1.0, out / "fp_hand_rig.glb")
    build_hand_glb(-1.0, out / "fp_hand_left.glb")
