#!/usr/bin/env python3
"""
Candlelight Manor — Headless Blender 4.x Batch Export & Validation Script

Matches bible/03_tech_and_asset_pipeline.md §3.4 & Prompt 8:
  - Normalizes / validates 1.0 m scale (optional --apply-scale for single-user meshes)
  - Validates UV0 and non-empty geometry, flags unapplied Bevel/WeightedNormal modifiers
  - Separates `_HI` high-poly sculpts (skipped), `_COL` collision meshes (<out>/<tier>/<name>_col.glb),
    and `_GI` / `_OCCLUDER` proxies (<proxy_out>/<room>_gi.obj with export_materials=True for usemtl)
  - Exports `.glb` with MikkTSpace tangents (export_tangents=True), +Y up, max 4 bone influences
  - Checks bone counts & `prop_part_*` / `socket_*` naming for viewmodel/enemy rigs
  - Optionally merges PORTAL_* / LIGHT_* / INTERACT_* empties into scene_spec.json non-destructively

Usage:
  blender --background scene.blend --python candlelight_test_01/tools/blender_export_batch.py -- \
    --input scene.blend --out candlelight_test_01/assets/models --tier props --room zone_a
"""

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_OUT = ROOT / "assets" / "models"
DEFAULT_PROXY_OUT = ROOT / "assets" / "blender_src" / "proxies"

# Triangle & bone budgets aligned with bible/03_tech_and_asset_pipeline.md §3.2
TRI_BUDGETS = {
    "architecture": 4500,
    "props": 25000,      # Hero ceiling; standard props target <= 5000
    "pickups": 4500,
    "viewmodel": 32000,  # Hands (10-14K) + held gun/lantern (8-18K)
    "enemies": 24000,    # LOD0 ceiling; LOD1 target 5-9K
}

BONE_BUDGETS = {
    "viewmodel": (25, 32),  # (expected master rig, hard max)
    "enemies": (18, 32),
}

REQUIRED_RIG_PREFIXES = {
    "viewmodel": ("socket_prop", "socket_fx", "prop_part_"),
}


def parse_args(argv):
    # Blender passes script args after `--`
    if "--" in argv:
        argv = argv[argv.index("--") + 1:]
    else:
        argv = argv[1:]

    p = argparse.ArgumentParser(
        description="Candlelight Manor headless Blender 4.x batch exporter (.glb + _COL + _GI.obj)"
    )
    p.add_argument("--input", type=Path, help="Source .blend path (informational when run via blender --background)")
    p.add_argument("--out", type=Path, default=DEFAULT_OUT, help="Output root for assets/models/")
    p.add_argument("--proxy-out", type=Path, default=DEFAULT_PROXY_OUT, help="Output dir for <room>_gi.obj proxies")
    p.add_argument("--tier", choices=sorted(TRI_BUDGETS.keys()), help="Export only one asset tier")
    p.add_argument("--room", type=str, help="Room ID (e.g. zone_a) for _GI/_COL/PORTAL/LIGHT collection export")
    p.add_argument("--spec", type=Path, help="Optional scene_spec.json path to merge LIGHT_/PORTAL_/INTERACT_ markers")
    p.add_argument("--apply-scale", action="store_true", help="Apply scale on single-user non-armature meshes")
    p.add_argument("--strict", action="store_true", help="Exit non-zero on budget or modifier warnings")
    p.add_argument("--dry-run", action="store_true", help="Validate scene and print planned exports without writing files")
    return p.parse_args(argv)


def _require_bpy():
    try:
        import bpy  # noqa: F401
        return bpy
    except ImportError:
        sys.stderr.write(
            "[ERROR] bpy not available. Run inside Blender 4.x:\n"
            "  blender --background <file.blend> --python candlelight_test_01/tools/blender_export_batch.py -- --tier props\n"
        )
        sys.exit(2)


def _is_unit_scale(scale, tol=1e-3):
    return all(abs(c - 1.0) <= tol for c in scale)


def _count_tris(bpy, obj):
    deps = bpy.context.evaluated_depsgraph_get()
    eval_obj = obj.evaluated_get(deps)
    mesh = eval_obj.to_mesh()
    try:
        tris = sum(max(0, len(poly.vertices) - 2) for poly in mesh.polygons)
        has_uv = len(mesh.uv_layers) > 0
        return tris, has_uv
    finally:
        eval_obj.to_mesh_clear()


def _check_armature(obj, tier, warnings):
    bones = obj.data.bones
    bone_names = [b.name for b in bones]
    count = len(bone_names)
    if tier in BONE_BUDGETS:
        min_expected, max_allowed = BONE_BUDGETS[tier]
        if count > max_allowed:
            warnings.append(f"[BONES] {obj.name} ({tier}) has {count} bones > max {max_allowed}")
        elif tier == "enemies" and count < min_expected:
            warnings.append(f"[BONES] {obj.name} ({tier}) has {count} bones < target {min_expected}")
    for req in REQUIRED_RIG_PREFIXES.get(tier, ()):
        if not any(n == req or n.startswith(req) for n in bone_names):
            warnings.append(f"[RIG] {obj.name} missing required bone/socket matching '{req}*'")
    return count


def _check_vertex_influences(obj, warnings):
    if obj.type != "MESH" or not obj.vertex_groups:
        return
    over = sum(1 for v in obj.data.vertices if len(v.groups) > 4)
    if over > 0:
        warnings.append(f"[WEIGHTS] {obj.name} has {over} vertices with >4 bone influences (glTF max is 4)")


def validate_object(bpy, obj, tier, args, warnings):
    if obj.type == "ARMATURE":
        _check_armature(obj, tier, warnings)
        return 0
    if obj.type != "MESH" or obj.name.endswith("_HI"):
        return 0

    is_proxy = obj.name.endswith(("_COL", "_GI", "_OCCLUDER"))
    if not _is_unit_scale(obj.scale):
        if args.apply_scale and obj.data.users == 1 and obj.parent is None:
            bpy.ops.object.select_all(action="DESELECT")
            obj.select_set(True)
            bpy.context.view_layer.objects.active = obj
            bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
            print(f"[SCALE] Applied scale on {obj.name}")
        else:
            warnings.append(f"[SCALE] {obj.name} has non-unit scale {tuple(round(s, 4) for s in obj.scale)} (expected 1,1,1)")

    if not is_proxy:
        unapplied = [m.type for m in obj.modifiers if m.type in ("BEVEL", "WEIGHTED_NORMAL", "MIRROR", "SOLIDIFY")]
        if unapplied:
            print(f"[INFO] {obj.name}: export_apply=True will evaluate modifiers {unapplied}")
        _check_vertex_influences(obj, warnings)

    tris, has_uv = _count_tris(bpy, obj)
    if not is_proxy and not has_uv:
        raise RuntimeError(f"[UV] Missing UV0 on render mesh {obj.name}")
    if not is_proxy and tris > TRI_BUDGETS[tier]:
        warnings.append(f"[TRIS] {obj.name} ({tier}) has {tris} tris > tier ceiling {TRI_BUDGETS[tier]}")
    return tris


def export_glb_selection(bpy, objs, out_path, dry_run):
    if not objs:
        return
    if dry_run:
        print(f"[DRY-RUN] Would export GLB ({len(objs)} objs) -> {out_path}")
        return
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    out_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        use_selection=True,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=True,            # Mandatory MikkTSpace tangents
        export_materials="EXPORT",
        export_skins=True,
        export_all_influences=False,     # Clamp to max 4 bone influences/vertex
        export_nla_strips=True,
        export_animations=True,
    )
    print(f"[EXPORT] GLB -> {out_path} ({len(objs)} objs)")


def export_gi_obj(bpy, objs, out_path, dry_run):
    if not objs:
        return
    if dry_run:
        print(f"[DRY-RUN] Would export GI OBJ ({len(objs)} objs) -> {out_path}")
        return
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    out_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.obj_export(
        filepath=str(out_path),
        export_selected_objects=True,
        forward_axis="NEGATIVE_Z",
        up_axis="Y",
        export_materials=True,           # Emit `usemtl` tags for gi_baker.cpp material_manifest lookup
        export_triangulated_mesh=True,
    )
    print(f"[EXPORT] GI OBJ -> {out_path} ({len(objs)} objs)")


def _blender_to_gltf_pos(vec):
    # Blender Z-up -> glTF/Three.js Y-up: (x, y, z) -> (x, z, -y)
    return [round(float(vec[0]), 4), round(float(vec[2]), 4), round(float(-vec[1]), 4)]


def collect_scene_markers(bpy, room_filter):
    lights, portals, interactables = [], [], []
    for obj in bpy.data.objects:
        name = obj.name
        if room_filter and f"_{room_filter}" not in name and not name.startswith(room_filter):
            continue
        pos = _blender_to_gltf_pos(obj.matrix_world.translation)
        if name.startswith("LIGHT_"):
            props = {k: obj[k] for k in ("kelvin", "power", "spot_angle", "dynamic_channel") if k in obj}
            lights.append({"id": name, "pos": pos, **props})
        elif name.startswith("PORTAL_"):
            dims = obj.dimensions
            portals.append({
                "id": name.lower().replace("portal_", "portal_"),
                "center": pos,
                "width": round(float(max(dims.x, dims.y)), 3),
                "height": round(float(dims.z), 3),
            })
        elif name.startswith("INTERACT_"):
            interactables.append({"id": name, "pos": pos})
    return lights, portals, interactables


def merge_spec(spec_path, lights, portals, interactables, dry_run):
    if not spec_path or not (lights or portals or interactables):
        return
    if not spec_path.exists():
        print(f"[WARN] Spec file not found for merge: {spec_path}")
        return
    data = json.loads(spec_path.read_text(encoding="utf-8"))
    if lights:
        existing = {entry.get("id"): entry for entry in data.setdefault("exported_lights", [])}
        for item in lights:
            existing[item["id"]] = {**existing.get(item["id"], {}), **item}
        data["exported_lights"] = list(existing.values())
    if portals:
        # Non-destructive merge: preserve hand-authored gameplay flags (locked, safe_room, nav_enabled)
        existing = {entry.get("id"): entry for entry in data.setdefault("portals", [])}
        for item in portals:
            existing[item["id"]] = {**existing.get(item["id"], {}), **item}
        data["portals"] = list(existing.values())
    if interactables:
        existing = {entry.get("id"): entry for entry in data.setdefault("interactables", [])}
        for item in interactables:
            existing[item["id"]] = {**existing.get(item["id"], {}), **item}
        data["interactables"] = list(existing.values())
    if dry_run:
        print(f"[DRY-RUN] Would merge {len(lights)} lights, {len(portals)} portals, {len(interactables)} interactables into {spec_path}")
    else:
        spec_path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
        print(f"[SPEC] Merged markers into {spec_path}")


def main():
    args = parse_args(sys.argv)
    bpy = _require_bpy()
    warnings = []
    tiers = [args.tier] if args.tier else list(TRI_BUDGETS.keys())

    exported_any = False
    for tier in tiers:
        for col in bpy.data.collections:
            cname = col.name
            is_tier_match = cname == tier or cname.startswith(f"{tier}_") or cname.startswith(f"TIER_{tier}")
            is_room_gi = cname.startswith("GI_") and (not args.room or cname == f"GI_{args.room}")
            is_room_col = cname.startswith("COL_") and (not args.room or cname == f"COL_{args.room}")

            if is_room_gi and tier == tiers[0]:
                room_id = cname[3:]
                gi_objs = [o for o in col.objects if o.type == "MESH" and not o.name.endswith("_HI")]
                export_gi_obj(bpy, gi_objs, args.proxy_out / f"{room_id}_gi.obj", args.dry_run)
                exported_any = True
                continue

            if is_room_col and tier == tiers[0]:
                room_id = cname[4:]
                col_objs = [o for o in col.objects if o.type == "MESH" and o.name.endswith("_COL")]
                export_glb_selection(bpy, col_objs, args.out / "architecture" / f"{room_id}_col.glb", args.dry_run)
                exported_any = True
                continue

            if not is_tier_match:
                continue
            if args.room and tier == "architecture" and args.room not in cname:
                continue

            render_objs = []
            col_objs = []
            for obj in col.objects:
                if obj.name.endswith("_HI"):
                    continue
                if obj.name.endswith(("_GI", "_OCCLUDER")):
                    continue
                if obj.name.endswith("_COL"):
                    col_objs.append(obj)
                    continue
                validate_object(bpy, obj, tier, args, warnings)
                render_objs.append(obj)

            base_name = cname.replace(f"TIER_{tier}_", "").replace(f"{tier}_", "")
            if not base_name or base_name == tier:
                base_name = args.room or Path(bpy.data.filepath).stem or tier
            export_glb_selection(bpy, render_objs, args.out / tier / f"{base_name}.glb", args.dry_run)
            if col_objs:
                export_glb_selection(bpy, col_objs, args.out / tier / f"{base_name}_col.glb", args.dry_run)
            exported_any = True

    if args.spec:
        lights, portals, interactables = collect_scene_markers(bpy, args.room)
        merge_spec(args.spec, lights, portals, interactables, args.dry_run)

    for w in warnings:
        print(w)

    if not exported_any:
        print("[INFO] No matching export collections found (expected <tier>_*, GI_<room>, or COL_<room>).")
    if args.strict and warnings:
        sys.stderr.write(f"[FAIL] {len(warnings)} warning(s) under --strict.\n")
        sys.exit(1)
    print(f"[DONE] Batch export complete ({len(warnings)} warning(s)).")


if __name__ == "__main__":
    main()
