#!/usr/bin/env python3
"""
Blender 4.0 converter for staged Poly Haven CC0 glTF scans.
Usage:
  blender -b --factory-startup -t 2 --python-exit-code 1 \
    -P blender_convert_polyhaven.py -- <input_model.gltf> <output.glb> <max_tris> \
    [--keep-objects name1,name2] [--strip-materials mat1,mat2]
"""
import sys
from pathlib import Path
import bpy
import bmesh
from mathutils import Vector


def convert(in_gltf: str, out_glb: str, max_tris: int = 7500, keep_objects=None, strip_materials=None):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=in_gltf)

    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not meshes:
        raise RuntimeError(f"No meshes imported from {in_gltf}")

    if keep_objects:
        keep_set = set(keep_objects)
        dropped = [o for o in meshes if o.name not in keep_set]
        dropped_names = [o.name for o in dropped]
        kept = [o for o in meshes if o.name in keep_set]
        if not kept:
            raise RuntimeError(f"--keep-objects {keep_objects} matched none of {[o.name for o in meshes]}")
        for o in dropped:
            bpy.data.objects.remove(o, do_unlink=True)
        bpy.ops.outliner.orphans_purge(do_local_ids=True, do_linked_ids=True, do_recursive=True)
        meshes = kept
        print(f"[PH FILTER] kept objects: {[o.name for o in meshes]}, dropped: {dropped_names}")

    # Convert linked/shared data to single-user and apply transforms before bounding/centering
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

    # Join all meshes into a single multi-material object so bounding box, decimation & centering are unified
    if len(meshes) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = Path(out_glb).stem

    if strip_materials:
        strip_set = set(strip_materials)
        strip_idxs = {i for i, m in enumerate(obj.data.materials) if m and m.name in strip_set}
        if strip_idxs:
            bm = bmesh.new()
            bm.from_mesh(obj.data)
            bm.faces.ensure_lookup_table()
            del_faces = [f for f in bm.faces if f.material_index in strip_idxs]
            if del_faces:
                bmesh.ops.delete(bm, geom=del_faces, context="FACES")
            bm.to_mesh(obj.data)
            bm.free()
            obj.data.update()
            for i in sorted(strip_idxs, reverse=True):
                obj.active_material_index = i
                bpy.ops.object.material_slot_remove()
            bpy.ops.outliner.orphans_purge(do_local_ids=True, do_linked_ids=True, do_recursive=True)
            print(f"[PH FILTER] stripped materials: {sorted(strip_set)} (removed {len(del_faces)} faces)")

    # Center X/Y footprint in local vertex space (independent of node location) and rest lowest vertex on Z=0 (glTF Y=0)
    verts = obj.data.vertices
    min_x = min(v.co.x for v in verts); max_x = max(v.co.x for v in verts)
    min_y = min(v.co.y for v in verts); max_y = max(v.co.y for v in verts)
    min_z = min(v.co.z for v in verts)
    shift = Vector((-(min_x + max_x) * 0.5, -(min_y + max_y) * 0.5, -min_z))
    for v in verts:
        v.co += shift
    obj.location = Vector((0.0, 0.0, 0.0))
    obj.data.update()

    # Decimate smoothly only if above max_tris
    bpy.ops.object.mode_set(mode="OBJECT")
    cur_tris = sum(max(0, len(p.vertices) - 2) for p in obj.data.polygons)
    if cur_tris > max_tris and cur_tris > 0:
        ratio = max(0.08, min(1.0, max_tris / float(cur_tris)))
        mod = obj.modifiers.new("Decimate", "DECIMATE")
        mod.ratio = ratio
        bpy.ops.object.modifier_apply(modifier=mod.name)
    new_tris = sum(max(0, len(p.vertices) - 2) for p in obj.data.polygons)

    # Recalculate outward normals and smooth-shade
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    for p in obj.data.polygons:
        p.use_smooth = True
    obj.data.update()

    # Ensure every material has images capped to 1024x1024 (and valid Principled BSDF bindings)
    for img in bpy.data.images:
        if img.size[0] > 1024 or img.size[1] > 1024:
            img.scale(min(1024, img.size[0]), min(1024, img.size[1]))

    # Remove empty/helper objects
    for o in list(bpy.context.scene.objects):
        if o != obj:
            bpy.data.objects.remove(o, do_unlink=True)

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    out_p = Path(out_glb)
    out_p.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(out_p),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=True,
        export_materials="EXPORT",
        export_image_format="JPEG",
        export_image_quality=72,
        export_draco_mesh_compression_enable=False,
    )
    print(f"[PH CONVERT] {out_p.name}: {cur_tris} -> {new_tris} tris, {out_p.stat().st_size / 1024:.1f} KB, mats={len(obj.data.materials)}")


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:]
    in_gltf, out_glb = argv[0], argv[1]
    has_tris = len(argv) > 2 and not argv[2].startswith("--")
    max_tris = int(argv[2]) if has_tris else 7500
    keep_objects = None
    strip_materials = None
    idx = 3 if has_tris else 2
    while idx < len(argv):
        if argv[idx] == "--keep-objects" and idx + 1 < len(argv):
            keep_objects = [s.strip() for s in argv[idx + 1].split(",") if s.strip()]
            idx += 2
        elif argv[idx] == "--strip-materials" and idx + 1 < len(argv):
            strip_materials = [s.strip() for s in argv[idx + 1].split(",") if s.strip()]
            idx += 2
        else:
            raise ValueError(f"Unknown arg: {argv[idx]}")
    convert(in_gltf, out_glb, max_tris, keep_objects=keep_objects, strip_materials=strip_materials)
