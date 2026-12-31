#!/usr/bin/env python3
"""
Candlelight Manor — Blender 4.0 AI 3D Enemy Normalizer, Dual-Atlas Hero PBR Baker & 21-Bone Auto-Rigger.

Supports both single-atlas mode and RE4-Remake-in-WebGL2 `--dual-atlas` mode:
  - 4 physical named materials:
      0: wax_skin      (Atlas A, KHR_materials_clearcoat)
      1: corroded_iron (Atlas A, metallic rusted iron + brass hardware)
      2: brocade_coat  (Atlas B, KHR_materials_sheen)
      3: worn_leather  (Atlas B, KHR_materials_clearcoat)
  - BVH raycast-seated sculpted hero micro-pieces (wax_servant):
      6 charred candle wicks, 8 wider-root fingertip wax drips (+7mm embedded),
      7 wrought-iron gorget rivets, 2 horizontal side cross-pins,
      7 tarnished brass front buttons/clasp, 2 brass boot ankle buckles,
      2 deeply recessed glossy wet corpse eyes.
  - Back-of-crown jagged spike trimmer (removes raw TRELLIS.2 rear crown ticks).
  - Independent dual 2048x2048 WebP atlases + cross-occluded 24-sample Cycles AO.
"""
import argparse
import json
import math
import sys
import time
from collections import deque
from pathlib import Path
import numpy as np
import bpy
import bmesh
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

_TOOLS_DIR = str(Path(__file__).resolve().parent)
if _TOOLS_DIR not in sys.path:
    sys.path.insert(0, _TOOLS_DIR)
from blender_cloth_tailor import prepare_dress_form_and_trim_body, build_wax_servant_tailored_clothes

TARGET_HEIGHTS = {
    "wax_servant": 1.78,
    "vesper_stalker": 1.84,
    "wing_warden": 2.16,
}


def parse_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--input", required=True)
    p.add_argument("--enemy", default="wax_servant")
    p.add_argument("--yaw-deg", type=float, default=0.0)
    p.add_argument("--height", type=float, default=None)
    p.add_argument("--target-tris", type=int, default=20200)
    p.add_argument("--tex-size", type=int, default=2048)
    p.add_argument("--orm-size", type=int, default=1024)
    p.add_argument("--voxel-size", type=float, default=0.0034)
    p.add_argument("--smooth-factor", type=float, default=0.15)
    p.add_argument("--normal-strength", type=float, default=1.05)
    p.add_argument("--image-format", choices=["WEBP", "JPEG"], default="WEBP")
    p.add_argument("--dual-atlas", action="store_true", default=None)
    p.add_argument("--no-dual-atlas", action="store_true")
    p.add_argument("--cloth-sim", action="store_true", default=None)
    p.add_argument("--no-cloth-sim", action="store_true")
    p.add_argument("--preview-cloth-only", action="store_true")
    p.add_argument("--add-wax-details", action="store_true", default=None)
    p.add_argument("--no-wax-details", action="store_true")
    p.add_argument("--detail-brocade", default=None)
    p.add_argument("--detail-wax", default=None)
    p.add_argument("--detail-iron", default=None)
    p.add_argument("--detail-leather", default=None)
    p.add_argument("--out", required=True)
    p.add_argument("--stats-json", default=None)
    p.add_argument("--max-raw-mb", type=float, default=3.10)
    p.add_argument("--no-gates", action="store_true", help="report failed limits without stopping")
    args = p.parse_args(argv)
    if args.no_wax_details:
        args.add_wax_details = False
    elif args.add_wax_details is None:
        args.add_wax_details = (args.enemy == "wax_servant")
    if args.no_dual_atlas:
        args.dual_atlas = False
    elif args.dual_atlas is None:
        args.dual_atlas = (args.enemy == "wax_servant")
    if args.no_cloth_sim:
        args.cloth_sim = False
    elif args.cloth_sim is None:
        args.cloth_sim = (args.enemy == "wax_servant")
    return args


def gate(args, **limits):
    """Stops the run when a limit is broken. Each value is (measured, ok). Run Blender with --python-exit-code 1."""
    bad = [f"{name}={value}" for name, (value, ok) in limits.items() if not ok]
    print(f"[GATE] {'FAIL ' + ', '.join(bad) if bad else 'ok ' + ', '.join(limits)}", flush=True)
    if bad and not args.no_gates:
        raise RuntimeError(f"limit broken: {', '.join(bad)}")


def g2b(v):
    """glTF (x, y, z) -> Blender (x, -z, y)."""
    return Vector((v[0], -v[2], v[1]))


def build_hi_wax_checker(hi_obj, alb_src):
    """Return fast callable is_wax(bx, by, bz) sampling original hi-poly albedo UVs."""
    arr = image_to_np(alb_src)
    H, W = arr.shape[0], arr.shape[1]
    me = hi_obj.data
    uv_layer = me.uv_layers.active
    if uv_layer is None:
        return None
    uv_data = uv_layer.data
    bvh = BVHTree.FromPolygons([v.co[:] for v in me.vertices], [p.vertices[:] for p in me.polygons])
    polys = me.polygons

    def _check(bx, by, bz):
        if bz < 1.21:
            return False
        _, _, fi, _ = bvh.find_nearest(Vector((bx, by, bz)), 0.03)
        if fi is None:
            return False
        p = polys[fi]
        u = sum(uv_data[li].uv[0] for li in p.loop_indices) / len(p.loop_indices)
        v = sum(uv_data[li].uv[1] for li in p.loop_indices) / len(p.loop_indices)
        px = int(max(0, min(W - 1, (u % 1.0) * (W - 1))))
        py = int(max(0, min(H - 1, (v % 1.0) * (H - 1))))
        r, g, b = float(arr[py, px, 0]), float(arr[py, px, 1]), float(arr[py, px, 2])
        luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
        return (luma > 0.44) and ((r - b) > 0.045)

    return _check


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def image_to_np(img):
    w, h = img.size[0], img.size[1]
    buf = np.empty(h * w * 4, dtype=np.float32)
    img.pixels.foreach_get(buf)
    return buf.reshape((h, w, 4))


def np_to_image(name, arr, colorspace="Non-Color"):
    h, w, _ = arr.shape
    old = bpy.data.images.get(name)
    if old:
        bpy.data.images.remove(old)
    img = bpy.data.images.new(name, width=w, height=h, alpha=False)
    img.colorspace_settings.name = colorspace
    out = np.clip(arr, 0.0, 1.0).astype(np.float32)
    if out.shape[2] == 3:
        rgba = np.ones((h, w, 4), dtype=np.float32)
        rgba[:, :, :3] = out
        out = rgba
    img.pixels.foreach_set(out.ravel())
    img.pack()
    return img


def load_detail_tex_np(path_str):
    if not path_str:
        return None
    p = Path(path_str)
    if not p.exists():
        print(f"[DETAIL] WARN: missing texture {p}", flush=True)
        return None
    img = bpy.data.images.load(str(p), check_existing=False)
    img.colorspace_settings.name = "Non-Color"
    arr = image_to_np(img)[:, :, :3].copy()
    bpy.data.images.remove(img)
    print(f"[DETAIL] Loaded {p.name} shape={arr.shape}", flush=True)
    return arr


def srgb_to_lin(x):
    x = np.clip(x, 0.0, 1.0)
    return np.where(x <= 0.04045, x / 12.92, np.power((x + 0.055) / 1.055, 2.4))


def lin_to_srgb(x):
    x = np.clip(x, 0.0, 1.0)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(np.maximum(x, 1e-8), 1.0 / 2.4) - 0.055)


def smoothstep_np(a, b, x):
    t = np.clip((x - a) / max(b - a, 1e-6), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def box_downsample_2x(arr):
    h, w, c = arr.shape
    h2, w2 = h // 2, w // 2
    return arr[:h2 * 2, :w2 * 2].reshape(h2, 2, w2, 2, c).mean(axis=(1, 3)).astype(np.float32)


def blur_luma_masked(luma, valid_mask, passes=2):
    w = valid_mask.astype(np.float32)
    val = luma * w
    for _ in range(passes):
        pv = np.pad(val, 1, mode="edge")
        pw = np.pad(w, 1, mode="edge")
        num = (
            pv[:-2, :-2] + 2.0 * pv[:-2, 1:-1] + pv[:-2, 2:]
            + 2.0 * pv[1:-1, :-2] + 4.0 * pv[1:-1, 1:-1] + 2.0 * pv[1:-1, 2:]
            + pv[2:, :-2] + 2.0 * pv[2:, 1:-1] + pv[2:, 2:]
        )
        den = (
            pw[:-2, :-2] + 2.0 * pw[:-2, 1:-1] + pw[:-2, 2:]
            + 2.0 * pw[1:-1, :-2] + 4.0 * pw[1:-1, 1:-1] + 2.0 * pw[1:-1, 2:]
            + pw[2:, :-2] + 2.0 * pw[2:, 1:-1] + pw[2:, 2:]
        )
        val = np.where(den > 1e-5, num / np.maximum(den, 1e-5), 0.0)
        w = (den > 1e-5).astype(np.float32)
    return val


def bilinear_wrap_sample(tex, u, v):
    th, tw, _ = tex.shape
    uf = np.mod(u, 1.0) * tw
    vf = np.mod(v, 1.0) * th
    x0 = np.floor(uf).astype(np.int32) % tw
    y0 = np.floor(vf).astype(np.int32) % th
    x1 = (x0 + 1) % tw
    y1 = (y0 + 1) % th
    fx = (uf - np.floor(uf))[:, :, None]
    fy = (vf - np.floor(vf))[:, :, None]
    c0 = tex[y0, x0] * (1.0 - fx) + tex[y0, x1] * fx
    c1 = tex[y1, x0] * (1.0 - fx) + tex[y1, x1] * fx
    return c0 * (1.0 - fy) + c1 * fy


def triplanar_sample(tex, gx, gy, gz, nx, ny, nz, tile_m, sharpness=4.0):
    wx = np.power(np.abs(nx) + 1e-4, sharpness)
    wy = np.power(np.abs(ny) + 1e-4, sharpness)
    wz = np.power(np.abs(nz) + 1e-4, sharpness)
    ws = wx + wy + wz
    wx /= ws
    wy /= ws
    wz /= ws
    inv_t = 1.0 / max(tile_m, 1e-4)
    sx = bilinear_wrap_sample(tex, gz * inv_t, gy * inv_t)
    sy = bilinear_wrap_sample(tex, gx * inv_t, gz * inv_t)
    sz = bilinear_wrap_sample(tex, gx * inv_t, gy * inv_t)
    return sx * wx[:, :, None] + sy * wy[:, :, None] + sz * wz[:, :, None]


def height_to_tangent_bump(height_map, gx, gy, gz, valid_uv, scale=0.5, max_slope=1.1):
    hpad = np.pad(height_map, 1, mode="edge")
    dh_du = 0.5 * (hpad[1:-1, 2:] - hpad[1:-1, :-2])
    dh_dv = 0.5 * (hpad[2:, 1:-1] - hpad[:-2, 1:-1])

    def step_len(a):
        ap = np.pad(a, 1, mode="edge")
        return 0.5 * (ap[1:-1, 2:] - ap[1:-1, :-2]), 0.5 * (ap[2:, 1:-1] - ap[:-2, 1:-1])

    dxu, dxv = step_len(gx)
    dyu, dyv = step_len(gy)
    dzu, dzv = step_len(gz)
    du_w = np.sqrt(dxu * dxu + dyu * dyu + dzu * dzu)
    dv_w = np.sqrt(dxv * dxv + dyv * dyv + dzv * dzv)

    vp = np.pad(valid_uv, 1, mode="constant", constant_values=False)
    ok_u = valid_uv & vp[1:-1, 2:] & vp[1:-1, :-2] & (du_w < 0.015) & (du_w > 1e-5)
    ok_v = valid_uv & vp[2:, 1:-1] & vp[:-2, 1:-1] & (dv_w < 0.015) & (dv_w > 1e-5)
    ref_step = 0.0015
    bx = np.where(ok_u, -dh_du * (ref_step / np.maximum(du_w, 3e-4)) * scale, 0.0)
    by = np.where(ok_v, -dh_dv * (ref_step / np.maximum(dv_w, 3e-4)) * scale, 0.0)
    return np.clip(bx, -max_slope, max_slope), np.clip(by, -max_slope, max_slope)


def sobel_normal_from_luma(alb_linear, strength=0.28):
    luma = 0.2126 * alb_linear[:, :, 0] + 0.7152 * alb_linear[:, :, 1] + 0.0722 * alb_linear[:, :, 2]
    lpad = np.pad(luma, 1, mode="edge")
    gx = (
        (lpad[:-2, 2:] + 2.0 * lpad[1:-1, 2:] + lpad[2:, 2:])
        - (lpad[:-2, :-2] + 2.0 * lpad[1:-1, :-2] + lpad[2:, :-2])
    )
    gy = (
        (lpad[2:, :-2] + 2.0 * lpad[2:, 1:-1] + lpad[2:, 2:])
        - (lpad[:-2, :-2] + 2.0 * lpad[:-2, 1:-1] + lpad[:-2, 2:])
    )
    return -gx * strength, -gy * strength


def inpaint_misses(arr, hit_mask, valid_mask, passes=12):
    out = arr.copy()
    filled = hit_mask.copy()
    H, W = filled.shape
    C = out.shape[2]
    offsets = ((-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1))
    for _ in range(passes):
        todo = valid_mask & (~filled)
        if not np.any(todo):
            break
        pf = np.pad(filled, 1, mode="constant", constant_values=False)
        cnt = np.zeros((H, W), dtype=np.uint8)
        for dy, dx in offsets:
            cnt += pf[1 + dy : H + 1 + dy, 1 + dx : W + 1 + dx]
        ys, xs = np.nonzero(todo & (cnt > 0))
        if len(ys) == 0:
            break
        acc = np.zeros((len(ys), C), dtype=np.float32)
        for dy, dx in offsets:
            ny, nx_i = ys + dy, xs + dx
            ok = (ny >= 0) & (ny < H) & (nx_i >= 0) & (nx_i < W)
            if not np.any(ok):
                continue
            iy = ny[ok]
            ix = nx_i[ok]
            m = filled[iy, ix]
            if np.any(m):
                idx = np.nonzero(ok)[0][m]
                acc[idx] += out[iy[m], ix[m]]
        out[ys, xs] = acc / cnt[ys, xs, None].astype(np.float32)
        filled[ys, xs] = True
    return out, filled


def get_primary_images(mat):
    alb_img = mr_img = nrm_img = None
    if not mat or not mat.use_nodes:
        return alb_img, mr_img, nrm_img
    bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if not bsdf:
        return alb_img, mr_img, nrm_img

    def trace_tex(sock):
        if not sock or not sock.is_linked:
            return None
        node = sock.links[0].from_node
        if node.type == "TEX_IMAGE":
            return node.image
        for inp in node.inputs:
            if inp.is_linked:
                found = trace_tex(inp)
                if found:
                    return found
        return None

    return (
        trace_tex(bsdf.inputs.get("Base Color")),
        trace_tex(bsdf.inputs.get("Roughness")) or trace_tex(bsdf.inputs.get("Metallic")),
        trace_tex(bsdf.inputs.get("Normal")),
    )


def remove_tiny_islands(obj, min_faces=50, label="mesh"):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.faces.ensure_lookup_table()
    visited = set()
    comps = []
    for f in bm.faces:
        if f.index in visited:
            continue
        q = deque([f])
        visited.add(f.index)
        comp = []
        while q:
            cur = q.popleft()
            comp.append(cur)
            for e in cur.edges:
                for nf in e.link_faces:
                    if nf.index not in visited:
                        visited.add(nf.index)
                        q.append(nf)
        comps.append(comp)
    if len(comps) <= 1:
        bm.free()
        return 0
    largest = max(comps, key=len)
    drop = []
    dropped_cnt = 0
    for c in comps:
        if c is not largest and len(c) < min_faces:
            drop.extend(c)
            dropped_cnt += 1
    if drop:
        bmesh.ops.delete(bm, geom=drop, context="FACES")
        bm.to_mesh(obj.data)
        obj.data.update()
    bm.free()
    if dropped_cnt:
        print(f"[CLEAN] {label}: removed {dropped_cnt} stray islands ({len(drop)} faces); kept {len(comps) - dropped_cnt} components", flush=True)
    return dropped_cnt


def trim_rear_crown_spikes(obj):
    """Smooth/retract the tiny back-of-crown wax ticks behind the viewer-right crown candle."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    touched = 0
    for _ in range(4):
        moves = {}
        for v in bm.verts:
            gx, gy, gz = v.co.x, v.co.z, -v.co.y
            if gy > 1.705 and gz < 0.048 and abs(gx) < 0.085:
                nbs = [e.other_vert(v) for e in v.link_edges]
                if nbs:
                    avg = sum((nv.co for nv in nbs), Vector((0, 0, 0))) / len(nbs)
                    # Pull sharp upward outliers cleanly toward neighbor surface & slightly down
                    tgt = v.co.lerp(avg, 0.72)
                    if gy > 1.718:
                        tgt.z = min(tgt.z, 1.712 + (gy - 1.718) * 0.25)
                    moves[v] = tgt
        for v, tgt in moves.items():
            v.co = tgt
            touched += 1
    if touched:
        bm.to_mesh(obj.data)
        obj.data.update()
        print(f"[CLEAN] Trimmed rear crown spikes ({touched} vertex relax steps)", flush=True)
    bm.free()


def point_to_segment_dist(gx, gy, gz, p0, p1):
    ax, ay, az = p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]
    denom = max(ax * ax + ay * ay + az * az, 1e-8)
    t = np.clip(((gx - p0[0]) * ax + (gy - p0[1]) * ay + (gz - p0[2]) * az) / denom, 0.0, 1.0)
    dx = gx - (p0[0] + ax * t)
    dy = gy - (p0[1] + ay * t)
    dz = gz - (p0[2] + az * t)
    return np.sqrt(dx * dx + dy * dy + dz * dz)


def fit_wax_servant_bones(obj):
    vs_b = np.array([v.co[:] for v in obj.data.vertices], dtype=np.float32)
    gx, gy, gz = vs_b[:, 0], vs_b[:, 2], -vs_b[:, 1]

    def med_center(mask, fallback):
        idx = np.where(mask)[0]
        if len(idx) < 8:
            return fallback
        return (float(np.median(gx[idx])), float(np.median(gy[idx])), float(np.median(gz[idx])))

    def leg_fit(sx):
        side = (gx > 0.03) if sx > 0 else (gx < -0.03)
        th_c = med_center(side & (np.abs(gy - 0.85) < 0.04) & (np.abs(gx) < 0.25), (sx * 0.145, 0.90, -0.01))
        sh_c = med_center(side & (np.abs(gy - 0.48) < 0.03) & (np.abs(gx) < 0.24), (sx * 0.148, 0.485, -0.02))
        ft_c = med_center(side & (np.abs(gy - 0.11) < 0.03) & (np.abs(gx) < 0.24), (sx * 0.155, 0.085, -0.04))
        toe_m = side & (gy < 0.06) & (np.abs(gx) < 0.25)
        toe_z = float(np.percentile(gz[toe_m], 85)) if toe_m.sum() > 10 else (ft_c[2] + 0.14)
        return (
            (sx * 0.125, 0.90, th_c[2] * 0.5),
            (sh_c[0], 0.485, sh_c[2]),
            (ft_c[0], 0.085, ft_c[2]),
            (ft_c[0] + sx * 0.004, 0.024, toe_z),
        )

    th_l, sh_l, ft_l, to_l = leg_fit(+1)
    th_r, sh_r, ft_r, to_r = leg_fit(-1)

    def arm_fit(sx):
        side = (gx > 0.23) if sx > 0 else (gx < -0.23)
        hd_c = med_center(side & (gy > 0.82) & (gy < 0.96), (sx * 0.378, 0.885, 0.075))
        fa_m = (gx > 0.25 if sx > 0 else gx < -0.25) & (np.abs(gy - 1.13) < 0.04)
        fa_c = med_center(fa_m, (sx * 0.305, 1.135, 0.015))
        dx, dz, dy = fa_c[0] - hd_c[0], fa_c[2] - hd_c[2], fa_c[1] - hd_c[1]
        t_sh = (1.395 - fa_c[1]) / max(dy, 0.05)
        ua_x = sx * min(0.245, max(0.185, abs(fa_c[0] + dx * t_sh * 0.82)))
        ua_z = max(-0.04, min(0.04, fa_c[2] + dz * t_sh * 0.45))
        return (
            (sx * 0.068, 1.405, ua_z * 0.5),
            (ua_x, 1.395, ua_z),
            (fa_c[0], 1.135, fa_c[2]),
            (hd_c[0], 0.885, hd_c[2]),
        )

    co_l, ua_l, fa_l, ha_l = arm_fit(+1)
    co_r, ua_r, fa_r, ha_r = arm_fit(-1)

    def mid_z(mask, fallback):
        idx = np.where(mask)[0]
        return fallback if len(idx) < 8 else float((gz[idx].min() + gz[idx].max()) * 0.5)

    head_z = mid_z((np.abs(gy - 1.56) < 0.04) & (np.abs(gx) < 0.085), 0.02)
    neck_z = mid_z((np.abs(gy - 1.46) < 0.025) & (np.abs(gx) < 0.075) & (gz < 0.095), head_z - 0.015)

    bones = {
        "hips": (None, 0.0, 0.92, 0.0),
        "spine": ("hips", 0.0, 1.08, -0.01),
        "chest": ("spine", 0.0, 1.28, 0.00),
        "neck": ("chest", 0.0, 1.46, neck_z),
        "head": ("neck", 0.0, 1.54, head_z),
        "collar_l": ("chest", *co_l), "upper_arm_l": ("collar_l", *ua_l),
        "forearm_l": ("upper_arm_l", *fa_l), "hand_l": ("forearm_l", *ha_l),
        "collar_r": ("chest", *co_r), "upper_arm_r": ("collar_r", *ua_r),
        "forearm_r": ("upper_arm_r", *fa_r), "hand_r": ("forearm_r", *ha_r),
        "thigh_l": ("hips", *th_l), "shin_l": ("thigh_l", *sh_l),
        "foot_l": ("shin_l", *ft_l), "toe_l": ("foot_l", *to_l),
        "thigh_r": ("hips", *th_r), "shin_r": ("thigh_r", *sh_r),
        "foot_r": ("shin_r", *ft_r), "toe_r": ("foot_r", *to_r),
    }

    candles = []
    for label, xm in [("crown_r", (gx < 0.0)), ("crown_l", (gx > 0.0))]:
        m = xm & (gy > 1.69) & (np.abs(gx) < 0.11) & (gz > 0.04)
        if m.sum() >= 6:
            ymax = float(gy[m].max())
            top = m & (gy > ymax - 0.015)
            candles.append({
                "name": label, "bone": "head",
                "pos": [round(float(gx[top].mean()), 4), round(ymax, 4), round(float(gz[top].mean()), 4)],
            })
    for side_tag, s_mask in [("r", gx < -0.115), ("l", gx > 0.115)]:
        sm = s_mask & (np.abs(gx) < 0.225) & (gy > 1.47) & (gy < 1.62)
        if sm.sum() < 20:
            continue
        pts = np.stack([gx[sm], gy[sm], gz[sm]], axis=1)
        order = np.argsort(-pts[:, 1])
        peaks = []
        for min_sep in (0.042, 0.036, 0.030):
            if len(peaks) >= 2:
                break
            for idx in order:
                p = pts[idx]
                if all(math.hypot(p[0] - q[0], p[2] - q[2]) >= min_sep for q in peaks):
                    d = np.hypot(pts[:, 0] - p[0], pts[:, 2] - p[2])
                    cap = pts[(d < 0.015) & (pts[:, 1] > p[1] - 0.016)]
                    if len(cap) >= 5:
                        cpos = [round(float(cap[:, 0].mean()), 4), round(float(cap[:, 1].max()), 4), round(float(cap[:, 2].mean()), 4)]
                        if all(math.hypot(cpos[0] - q[0], cpos[2] - q[2]) >= min_sep for q in peaks):
                            peaks.append(cpos)
                if len(peaks) >= 2:
                    break
        peaks.sort(key=lambda c: -abs(c[0]))
        for k, cp in enumerate(peaks):
            candles.append({"name": f"shoulder_{side_tag}_{k}", "bone": "chest", "pos": cp})

    for c in candles:
        bh = bones[c["bone"]][1:]
        c["offset"] = [round(c["pos"][0] - bh[0], 4), round(c["pos"][1] + 0.011 - bh[1], 4), round(c["pos"][2] - bh[2], 4)]
    return bones, candles


def detect_fingertips(obj):
    vs_b = np.array([v.co[:] for v in obj.data.vertices], dtype=np.float32)
    gx, gy, gz = vs_b[:, 0], vs_b[:, 2], -vs_b[:, 1]
    tips = {"l": [], "r": []}
    for side, sx in [("l", 1.0), ("r", -1.0)]:
        m = (sx * gx > 0.30) & (gy > 0.72) & (gy < 0.87)
        if m.sum() < 12:
            continue
        pts = np.stack([gx[m], gy[m], gz[m]], axis=1)
        order = np.argsort(pts[:, 1])
        picked = []
        for idx in order:
            p = pts[idx]
            if all(math.hypot(p[0] - q[0], p[2] - q[2]) >= 0.016 for q in picked):
                d = np.hypot(pts[:, 0] - p[0], pts[:, 2] - p[2])
                nb = pts[(d < 0.010) & (pts[:, 1] < p[1] + 0.012)]
                if len(nb) >= 2:
                    picked.append([float(nb[:, 0].mean()), float(nb[:, 1].min()), float(nb[:, 2].mean())])
            if len(picked) >= 4:
                break
        tips[side] = picked
    return tips


def add_closed_lathe_to_bm(bm, rings_gltf, seg=8, micro_layer=None, tag=0):
    rings_v = []
    for (gx, gy, gz, rx, rz) in rings_gltf:
        rings_v.append([bm.verts.new(g2b((gx + math.cos(2.0 * math.pi * s / seg) * rx, gy, gz + math.sin(2.0 * math.pi * s / seg) * rz))) for s in range(seg)])
    vs_new = [v for r in rings_v for v in r]
    fs_new = []
    for ri in range(len(rings_v) - 1):
        r0, r1 = rings_v[ri], rings_v[ri + 1]
        for s in range(seg):
            sn = (s + 1) % seg
            fs_new.append(bm.faces.new((r0[s], r0[sn], r1[sn], r1[s])))
    c_bot = bm.verts.new(g2b(rings_gltf[0][:3]))
    c_top = bm.verts.new(g2b(rings_gltf[-1][:3]))
    vs_new.extend([c_bot, c_top])
    for s in range(seg):
        sn = (s + 1) % seg
        fs_new.append(bm.faces.new((rings_v[0][sn], rings_v[0][s], c_bot)))
        fs_new.append(bm.faces.new((rings_v[-1][s], rings_v[-1][sn], c_top)))
    if micro_layer is not None:
        for f in fs_new:
            f[micro_layer] = tag
    return vs_new, fs_new


def add_oriented_dome_to_bm(bm, center_b, normal_b, radius, depth, seg=8, rings=3, micro_layer=None, tag=0):
    """Closed hemispherical dome/button oriented cleanly along Blender world normal_b."""
    n = normal_b.normalized()
    up = Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((1, 0, 0))
    t = up.cross(n).normalized()
    b = n.cross(t).normalized()
    ring_vs = []
    vs_new = []
    fs_new = []
    # Back cap ring at -0.002 embedded slightly behind hit surface
    for ri in range(rings):
        frac = ri / max(1, rings - 1)
        ang = frac * (math.pi * 0.48)
        rr = radius * math.cos(ang)
        h_off = -0.002 + depth * math.sin(ang)
        r = []
        for s in range(seg):
            a = 2.0 * math.pi * s / seg
            co = center_b + n * h_off + (t * math.cos(a) + b * math.sin(a)) * rr
            v = bm.verts.new(co)
            r.append(v)
            vs_new.append(v)
        ring_vs.append(r)
    for ri in range(len(ring_vs) - 1):
        r0, r1 = ring_vs[ri], ring_vs[ri + 1]
        for s in range(seg):
            sn = (s + 1) % seg
            fs_new.append(bm.faces.new((r0[s], r0[sn], r1[sn], r1[s])))
    c_back = bm.verts.new(center_b - n * 0.0025)
    c_tip = bm.verts.new(center_b + n * (-0.002 + depth))
    vs_new.extend([c_back, c_tip])
    for s in range(seg):
        sn = (s + 1) % seg
        fs_new.append(bm.faces.new((ring_vs[0][sn], ring_vs[0][s], c_back)))
        fs_new.append(bm.faces.new((ring_vs[-1][s], ring_vs[-1][sn], c_tip)))
    if micro_layer is not None:
        for f in fs_new:
            f[micro_layer] = tag
    return vs_new, fs_new


def add_oriented_rod_to_bm(bm, p0_b, p1_b, r0, r1, seg=8, micro_layer=None, tag=0):
    axis = p1_b - p0_b
    n = axis.normalized()
    up = Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((1, 0, 0))
    t = up.cross(n).normalized()
    b = n.cross(t).normalized()
    vs_new, fs_new = [], []
    # Rod with small flanged end cap near p1_b
    stations = [
        (p0_b, r0),
        (p0_b.lerp(p1_b, 0.78), r1),
        (p0_b.lerp(p1_b, 0.84), r1 * 1.45),
        (p1_b, r1 * 1.35),
    ]
    rings = []
    for c, rad in stations:
        r = [bm.verts.new(c + (t * math.cos(2.0 * math.pi * s / seg) + b * math.sin(2.0 * math.pi * s / seg)) * rad) for s in range(seg)]
        rings.append(r)
        vs_new.extend(r)
    for ri in range(len(rings) - 1):
        ra, rb = rings[ri], rings[ri + 1]
        for s in range(seg):
            sn = (s + 1) % seg
            fs_new.append(bm.faces.new((ra[s], ra[sn], rb[sn], rb[s])))
    c0 = bm.verts.new(p0_b)
    c1 = bm.verts.new(p1_b)
    vs_new.extend([c0, c1])
    for s in range(seg):
        sn = (s + 1) % seg
        fs_new.append(bm.faces.new((rings[0][sn], rings[0][s], c0)))
        fs_new.append(bm.faces.new((rings[-1][s], rings[-1][sn], c1)))
    if micro_layer is not None:
        for f in fs_new:
            f[micro_layer] = tag
    return vs_new, fs_new


def add_uv_sphere_to_bm(bm, center_b, radius, seg=10, rings=7, micro_layer=None, tag=0):
    ret = bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=radius, matrix=Matrix.Translation(center_b))
    vs_new = ret["verts"]
    fs_new = list({f for v in vs_new for f in v.link_faces})
    if micro_layer is not None:
        for f in fs_new:
            f[micro_layer] = tag
    return vs_new, fs_new


def add_buckle_frame_to_bm(bm, center_b, normal_b, w=0.016, h=0.012, thick=0.003, micro_layer=None, tag=0):
    n = normal_b.normalized()
    up = Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((1, 0, 0))
    t = up.cross(n).normalized()
    b = n.cross(t).normalized()
    rot = Matrix((t, b, n)).transposed().to_4x4()
    vs_new, fs_new = [], []
    # Solid raised rectangular buckle plate + bevel rim
    bars = [
        (Vector((0, h * 0.5, 0)), Vector((w + thick, thick, thick * 1.4))),
        (Vector((0, -h * 0.5, 0)), Vector((w + thick, thick, thick * 1.4))),
        (Vector((w * 0.5, 0, 0)), Vector((thick, h, thick * 1.4))),
        (Vector((-w * 0.5, 0, 0)), Vector((thick, h, thick * 1.4))),
    ]
    for off, sz in bars:
        m = Matrix.Translation(center_b + rot.to_3x3() @ off) @ rot @ Matrix.Diagonal((sz.x, sz.y, sz.z, 1.0))
        ret = bmesh.ops.create_cube(bm, size=1.0, matrix=m)
        vs = ret["verts"]
        vs_new.extend(vs)
        for f in {f for v in vs for f in v.link_faces}:
            fs_new.append(f)
            if micro_layer is not None:
                f[micro_layer] = tag
    return vs_new, fs_new


def append_re4_hero_details(obj, candles, fingertips, bones):
    """Build BVH-seated sculpted hero pieces on top of wax_servant (keeps < 23,800 tris, watertight)."""
    depsgraph = bpy.context.evaluated_depsgraph_get()
    bvh = BVHTree.FromObject(obj, depsgraph)

    bm = bmesh.new()
    bm.from_mesh(obj.data)
    micro_layer = bm.faces.layers.int.new("_micro_kind")
    for f in bm.faces:
        f[micro_layer] = 0

    meta = {"wicks": [], "drips": [], "iron": [], "brass": [], "eyes": []}
    vg_buckets = {
        "_AddedWickHead": [], "_AddedWickChest": [],
        "_AddedDripL": [], "_AddedDripR": [],
        "_AddedGorgetMetal": [], "_AddedEyes": [],
        "_AddedBtnHips": [], "_AddedBtnSpine": [], "_AddedBtnChest": [],
        "_AddedBuckleL": [], "_AddedBuckleR": [],
    }

    # 1. 6 charred candle wicks (tag=1)
    for ci, c in enumerate(candles):
        px, py, pz = c["pos"]
        bx = 0.0018 * (1.0 if ci % 2 == 0 else -1.0)
        bz = 0.0014 * (1.0 if ci % 3 == 0 else -1.0)
        rings = [
            (px, py - 0.003, pz, 0.0020, 0.0020),
            (px + bx * 0.25, py + 0.002, pz + bz * 0.25, 0.0018, 0.0018),
            (px + bx * 0.70, py + 0.0065, pz + bz * 0.70, 0.0016, 0.0016),
            (px + bx, py + 0.010, pz + bz, 0.0014, 0.0014),
        ]
        vs, _ = add_closed_lathe_to_bm(bm, rings, seg=8, micro_layer=micro_layer, tag=1)
        vg_buckets["_AddedWickHead" if c["bone"] == "head" else "_AddedWickChest"].extend(vs)
        bh = bones[c["bone"]][1:]
        c["wick_tip"] = [round(px + bx, 4), round(py + 0.011, 4), round(pz + bz, 4)]
        c["offset"] = [round(px + bx - bh[0], 4), round(py + 0.011 - bh[1], 4), round(pz + bz - bh[2], 4)]
        meta["wicks"].append({"p0": [px, py - 0.003, pz], "p1": [px + bx, py + 0.0105, pz + bz], "r": 0.0032})

    # 2. 8 wider-root fingertip wax drips (+7mm embedded up into fingertip so zero neck gap!, tag=2)
    for side in ("l", "r"):
        for di, (tx, ty, tz) in enumerate(fingertips.get(side, [])):
            length = 0.014 + 0.0025 * (di % 3)
            rings = [
                (tx, ty + 0.007, tz, 0.0026, 0.0026),
                (tx, ty - length * 0.14, tz, 0.0020, 0.0020),
                (tx, ty - length * 0.50, tz, 0.0019, 0.0019),
                (tx, ty - length * 0.76, tz, 0.0027, 0.0027),
                (tx, ty - length * 0.92, tz, 0.0029, 0.0029),
                (tx, ty - length * 1.00, tz, 0.0013, 0.0013),
            ]
            vs, _ = add_closed_lathe_to_bm(bm, rings, seg=8, micro_layer=micro_layer, tag=2)
            vg_buckets["_AddedDripL" if side == "l" else "_AddedDripR"].extend(vs)
            meta["drips"].append({"p0": [tx, ty + 0.007, tz], "p1": [tx, ty - length, tz], "r": 0.0040})

    # 3. 7 BVH-seated wrought-iron gorget rivets (front apron arc, tag=3)
    rivets_placed = 0
    for deg in (-66, -44, -22, 0, 22, 44, 66):
        ang = math.radians(deg)
        gy_r = 1.408 if abs(deg) < 35 else 1.422
        origin = g2b((math.sin(ang) * 0.24, gy_r, math.cos(ang) * 0.24 + 0.015))
        dir_b = (g2b((0.0, gy_r + 0.02, 0.02)) - origin).normalized()
        hit, nrm, _, _ = bvh.ray_cast(origin, dir_b, 0.26)
        if hit is not None:
            vs, _ = add_oriented_dome_to_bm(bm, hit, nrm, radius=0.0055, depth=0.0052, seg=8, rings=3, micro_layer=micro_layer, tag=3)
            vg_buckets["_AddedGorgetMetal"].extend(vs)
            meta["iron"].append({"c": [hit.x, hit.z, -hit.y], "r": 0.0085})
            rivets_placed += 1

    # 4. 2 horizontal wrought-iron side cross-pins (matching HEAD DETAIL inset, tag=3)
    for sx in (-1.0, 1.0):
        origin = g2b((sx * 0.26, 1.495, 0.025))
        dir_b = g2b((-sx, 0.0, 0.0))
        hit, _, _, _ = bvh.ray_cast(origin, dir_b, 0.22)
        if hit is not None:
            p0 = hit - Vector((sx * 0.012, 0.0, 0.0))
            p1 = hit + Vector((sx * 0.022, 0.0, 0.0))
            vs, _ = add_oriented_rod_to_bm(bm, p0, p1, r0=0.0040, r1=0.0044, seg=8, micro_layer=micro_layer, tag=3)
            vg_buckets["_AddedGorgetMetal"].extend(vs)
            meta["iron"].append({"c": [0.5 * (p0.x + p1.x), 0.5 * (p0.z + p1.z), -0.5 * (p0.y + p1.y)], "r": 0.028, "p0": [p0.x, p0.z, -p0.y], "p1": [p1.x, p1.z, -p1.y], "rad": 0.0072})

    # 5. 7 tarnished brass front coat buttons + collar clasp (tag=4)
    btn_specs = [(-0.088, y) for y in (0.94, 1.01, 1.08, 1.15, 1.22, 1.29)] + [(0.0, 1.365)]
    btns_placed = 0
    for bx_g, by_g in btn_specs:
        origin = g2b((bx_g, by_g, 0.36))
        hit, nrm, _, _ = bvh.ray_cast(origin, g2b((0.0, 0.0, -1.0)), 0.34)
        if hit is not None:
            vs, _ = add_oriented_dome_to_bm(bm, hit, nrm, radius=0.0070, depth=0.0042, seg=8, rings=3, micro_layer=micro_layer, tag=4)
            bn = "_AddedBtnChest" if by_g >= 1.18 else ("_AddedBtnSpine" if by_g >= 1.00 else "_AddedBtnHips")
            vg_buckets[bn].extend(vs)
            meta["brass"].append({"c": [hit.x, hit.z, -hit.y], "r": 0.0095})
            btns_placed += 1

    # 6. 2 tarnished brass boot ankle buckles (outer ankles, tag=4)
    buckles_placed = 0
    for side, sx in [("l", 1.0), ("r", -1.0)]:
        origin = g2b((sx * 0.36, 0.145, -0.045))
        hit, nrm, _, _ = bvh.ray_cast(origin, g2b((-sx, 0.0, 0.0)), 0.30)
        if hit is not None:
            vs, _ = add_buckle_frame_to_bm(bm, hit + nrm * 0.001, nrm, w=0.017, h=0.013, thick=0.0032, micro_layer=micro_layer, tag=4)
            vg_buckets["_AddedBuckleL" if side == "l" else "_AddedBuckleR"].extend(vs)
            meta["brass"].append({"c": [hit.x, hit.z, -hit.y], "r": 0.016})
            buckles_placed += 1

    # 7. 2 deeply recessed glossy wet corpse eyes (nudged symmetrically up + deeper behind brow ridge, tag=5)
    for ex, ey, ez in ((0.030, 1.617, 0.1435), (-0.028, 1.618, 0.1435)):
        c_b = g2b((ex, ey, ez))
        vs, _ = add_uv_sphere_to_bm(bm, c_b, radius=0.0068, seg=10, rings=7, micro_layer=micro_layer, tag=5)
        vg_buckets["_AddedEyes"].extend(vs)
        meta["eyes"].append({"c": [ex, ey, ez], "r": 0.0080})

    bm.verts.index_update()
    vg_idx_map = {k: [v.index for v in vs] for k, vs in vg_buckets.items() if vs}
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.mesh.customdata_custom_splitnormals_clear()
    obj.data.validate(verbose=False, clean_customdata=True)
    for p in obj.data.polygons:
        p.use_smooth = True
    obj.data.update()

    for vg_name, idxs in vg_idx_map.items():
        vg = obj.vertex_groups.new(name=vg_name)
        vg.add(idxs, 1.0, "REPLACE")

    print(
        f"[MICRO] wicks={len(meta['wicks'])} drips={len(meta['drips'])} rivets={rivets_placed} "
        f"cross_pins=2 buttons={btns_placed} buckles={buckles_placed} eyes={len(meta['eyes'])} "
        f"-> faces={len(obj.data.polygons)} verts={len(obj.data.vertices)}",
        flush=True,
    )
    return meta


def assign_four_materials(obj, bones):
    """Assign 4 physical named material slots:
       0=wax_skin (Atlas A), 1=corroded_iron (Atlas A),
       2=brocade_coat (Atlas B), 3=worn_leather (Atlas B).
    """
    names = ["wax_skin", "corroded_iron", "brocade_coat", "worn_leather"]
    obj.data.materials.clear()
    mats = []
    for n in names:
        m = bpy.data.materials.new(n)
        m.use_nodes = True
        bsdf = m.node_tree.nodes.get("Principled BSDF")
        if n == "wax_skin":
            bsdf.inputs["Coat Weight"].default_value = 0.22
            bsdf.inputs["Coat Roughness"].default_value = 0.36
        elif n == "brocade_coat":
            bsdf.inputs["Sheen Weight"].default_value = 0.55
            bsdf.inputs["Sheen Roughness"].default_value = 0.74
            # The glTF exporter writes the tint and drops the weight, so the tint has to carry it.
            bsdf.inputs["Sheen Tint"].default_value = (0.76 * 0.55, 0.74 * 0.55, 0.62 * 0.55, 1.0)
        elif n == "worn_leather":
            bsdf.inputs["Coat Weight"].default_value = 0.16
            bsdf.inputs["Coat Roughness"].default_value = 0.48
        obj.data.materials.append(m)
        mats.append(m)

    bm = bmesh.new()
    bm.from_mesh(obj.data)
    micro_layer = bm.faces.layers.int.get("_micro_kind")
    cloth_layer = bm.faces.layers.int.get("_cloth_part")
    counts = [0, 0, 0, 0]
    for f in bm.faces:
        mk = f[micro_layer] if micro_layer is not None else 0
        cp = f[cloth_layer] if cloth_layer is not None else 0
        if mk in (1, 2, 5):
            slot = 0
        elif mk in (3, 4):
            slot = 1
        elif cp > 0:
            slot = 2
        else:
            c = f.calc_center_median()
            gx, gy, gz = c.x, c.z, -c.y
            ax = abs(gx)
            rad_neck = math.hypot(gx, gz - 0.025)
            is_cravat_center = (ax < 0.062 and gz > 0.048 and gy < 1.425)
            if gy >= 1.50 or (gy >= 1.44 and rad_neck > 0.115 and ax < 0.22):
                slot = 0
            elif ax > 0.295 and 0.71 < gy < 0.945:
                slot = 0
            elif 1.345 <= gy < 1.515 and rad_neck <= 0.155 and not is_cravat_center:
                slot = 1
            elif gy < 0.365:
                slot = 3
            else:
                slot = 2
        f.material_index = slot
        counts[slot] += 1
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    print(f"[MATS] Assigned 4 slots: wax_skin={counts[0]} corroded_iron={counts[1]} brocade_coat={counts[2]} worn_leather={counts[3]}", flush=True)
    return mats


def unwrap_subset_atlas(proxy_obj, hero_face_fn=None, hero_scale=1.35, label="A", keep_cloth_pattern_uv=False):
    pat_src = proxy_obj.data.uv_layers.get("UV_Pattern")
    use_pat = keep_cloth_pattern_uv and pat_src is not None

    # Create or reset UVMap as active layer while preserving UV_Pattern if present
    existing_uv = proxy_obj.data.uv_layers.get("UVMap")
    if existing_uv is not None:
        proxy_obj.data.uv_layers.remove(existing_uv)
    if not use_pat:
        for lyr in list(proxy_obj.data.uv_layers):
            if lyr.name != "UV_Pattern":
                proxy_obj.data.uv_layers.remove(lyr)
    uv_l = proxy_obj.data.uv_layers.new(name="UVMap")
    proxy_obj.data.uv_layers.active = uv_l
    proxy_obj.data.uv_layers.active_index = list(proxy_obj.data.uv_layers).index(uv_l)
    uv_l.active_render = True

    bpy.ops.object.select_all(action="DESELECT")
    proxy_obj.select_set(True)
    bpy.context.view_layer.objects.active = proxy_obj

    if use_pat:
        # Select non-cloth faces AND Solidify rim faces (_cloth_side == 2) for smart_project
        bm_s = bmesh.new()
        bm_s.from_mesh(proxy_obj.data)
        cp_l = bm_s.faces.layers.int.get("_cloth_part")
        cs_l = bm_s.faces.layers.int.get("_cloth_side")
        has_non_cloth = False
        for f in bm_s.faces:
            is_flat_cloth = (cp_l is not None and f[cp_l] > 0 and (cs_l is None or f[cs_l] < 2))
            f.select = not is_flat_cloth
            if not is_flat_cloth:
                has_non_cloth = True
        bm_s.to_mesh(proxy_obj.data)
        bm_s.free()
        if has_non_cloth:
            bpy.ops.object.mode_set(mode="EDIT")
            bpy.ops.uv.smart_project(angle_limit=math.radians(84.0), island_margin=0.002, area_weight=0.0, correct_aspect=True, scale_to_bounds=True)
            bpy.ops.object.mode_set(mode="OBJECT")
        # Copy flat UV_Pattern onto UVMap with non-overlapping outer (0.85x) vs inner lining (0.40x shifted)
        bm_c = bmesh.new()
        bm_c.from_mesh(proxy_obj.data)
        cp_l = bm_c.faces.layers.int.get("_cloth_part")
        cs_l = bm_c.faces.layers.int.get("_cloth_side")
        uv_dst_l = bm_c.loops.layers.uv.get("UVMap")
        uv_pat_l = bm_c.loops.layers.uv.get("UV_Pattern")
        cloth_f_cnt = 0
        for f in bm_c.faces:
            is_flat_cloth = (cp_l is not None and f[cp_l] > 0 and (cs_l is None or f[cs_l] < 2))
            if is_flat_cloth and uv_pat_l is not None:
                is_inner = (cs_l is not None and f[cs_l] == 1)
                for lp in f.loops:
                    if is_inner:
                        lp[uv_dst_l].uv = lp[uv_pat_l].uv * 0.40 + Vector((1.20, 0.0))
                    else:
                        lp[uv_dst_l].uv = lp[uv_pat_l].uv * 0.85
                cloth_f_cnt += 1
        bm_c.to_mesh(proxy_obj.data)
        bm_c.free()
        print(f"[UV_{label}] Preserved non-overlapping flat 2D UV_Pattern on {cloth_f_cnt} cloth faces", flush=True)
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.select_all(action="SELECT")
        bpy.ops.uv.seams_from_islands()
        bpy.ops.object.mode_set(mode="OBJECT")
    else:
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(angle_limit=math.radians(84.0), island_margin=0.002, area_weight=0.0, correct_aspect=True, scale_to_bounds=True)
        bpy.ops.uv.select_all(action="SELECT")
        bpy.ops.uv.seams_from_islands()
        bpy.ops.object.mode_set(mode="OBJECT")

    bm = bmesh.new()
    bm.from_mesh(proxy_obj.data)
    bm.faces.ensure_lookup_table()
    uvl = bm.loops.layers.uv.get("UVMap") or bm.loops.layers.uv.active
    if hero_face_fn is not None:
        vis = set()
        scaled = 0
        for f in bm.faces:
            if f.index in vis:
                continue
            q = deque([f])
            vis.add(f.index)
            comp, hits = [], 0
            while q:
                cur = q.popleft()
                comp.append(cur)
                if hero_face_fn(cur):
                    hits += 1
                for e in cur.edges:
                    if e.seam:
                        continue
                    for nf in e.link_faces:
                        if nf.index not in vis:
                            vis.add(nf.index)
                            q.append(nf)
            if hits >= max(1, len(comp) * 0.35):
                us = [l[uvl].uv.x for fc in comp for l in fc.loops]
                vs = [l[uvl].uv.y for fc in comp for l in fc.loops]
                cx, cy = 0.5 * (min(us) + max(us)), 0.5 * (min(vs) + max(vs))
                for fc in comp:
                    for l in fc.loops:
                        l[uvl].uv.x = cx + (l[uvl].uv.x - cx) * hero_scale
                        l[uvl].uv.y = cy + (l[uvl].uv.y - cy) * hero_scale
                scaled += 1
        print(f"[UV_{label}] Scaled {scaled} hero islands by {hero_scale:.2f}x", flush=True)
    for fc in bm.faces:
        for l in fc.loops:
            if bpy.app.version < (5, 0):  # 5.0 dropped this flag; select_all below covers it
                l[uvl].select = True
    bm.to_mesh(proxy_obj.data)
    bm.free()

    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=not use_pat, scale=True, margin=0.004 if use_pat else 0.002, shape_method="CONCAVE")
    bpy.ops.object.mode_set(mode="OBJECT")

    me = proxy_obj.data
    uv = (me.uv_layers.get("UVMap") or me.uv_layers.active).data
    coords = np.empty((len(uv), 2), dtype=np.float32)
    uv.foreach_get("uv", coords.ravel())
    umin, vmin = coords.min(axis=0)
    umax, vmax = coords.max(axis=0)
    span = max(umax - umin, vmax - vmin, 1e-6)
    scale = 0.992 / span
    coords[:, 0] = (coords[:, 0] - umin) * scale + 0.004
    coords[:, 1] = (coords[:, 1] - vmin) * scale + 0.004
    uv.foreach_set("uv", coords.ravel())
    me.update()

    tot_uv = face_uv = 0.0
    for p in me.polygons:
        uvs = [uv[li].uv for li in p.loop_indices]
        a = 0.5 * abs((uvs[1].x - uvs[0].x) * (uvs[2].y - uvs[0].y) - (uvs[2].x - uvs[0].x) * (uvs[1].y - uvs[0].y))
        tot_uv += a
        vs = [me.vertices[vi].co for vi in p.vertices]
        gy = sum(v.z for v in vs) / len(vs)
        gz = -sum(v.y for v in vs) / len(vs)
        if gy >= 1.50 and gz >= 0.01:
            face_uv += a
    print(f"[UV_{label}] tot_uv={tot_uv:.3f} face_px_2048={(face_uv * 2048 * 2048) ** 0.5:.0f}px tris={len(me.polygons)}", flush=True)
    return tot_uv


def make_subset_proxy(src_obj, name, allowed_slots):
    p = src_obj.copy()
    p.data = src_obj.data.copy()
    p.name = name
    bpy.context.collection.objects.link(p)
    bm = bmesh.new()
    bm.from_mesh(p.data)
    orig_l = bm.faces.layers.int.new("_orig_f")
    for i, f in enumerate(bm.faces):
        f[orig_l] = i
    drop = [f for f in bm.faces if f.material_index not in allowed_slots]
    if drop:
        bmesh.ops.delete(bm, geom=drop, context="FACES")
    bm.to_mesh(p.data)
    bm.free()
    # Single bake material slot on proxy
    bmat = bpy.data.materials.new(f"_{name}_BakeMat")
    bmat.use_nodes = True
    p.data.materials.clear()
    p.data.materials.append(bmat)
    for poly in p.data.polygons:
        poly.material_index = 0
        poly.use_smooth = True
    p.data.update()
    return p


def copy_proxy_uvs_to_main(main_obj, proxy_obj):
    uv_layer = main_obj.data.uv_layers.get("UVMap") or main_obj.data.uv_layers.new(name="UVMap")
    main_obj.data.uv_layers.active = uv_layer
    uv_layer.active_render = True
    main_uv = uv_layer.data
    bm = bmesh.new()
    bm.from_mesh(proxy_obj.data)
    bm.faces.ensure_lookup_table()
    orig_l = bm.faces.layers.int.get("_orig_f")
    uv_l = bm.loops.layers.uv.get("UVMap") or bm.loops.layers.uv.active
    for f in bm.faces:
        oi = f[orig_l]
        mp = main_obj.data.polygons[oi]
        for k, l in enumerate(f.loops):
            main_uv[mp.loop_indices[k]].uv = l[uv_l].uv
    bm.free()
    main_obj.data.update()


def bake_pass(scene, obj, bake_type, out_img, selected_to_active=False, src_obj=None, samples=16, margin=12, cage=0.004, max_ray=0.016):
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False

    mat = obj.data.materials[0]
    nt = mat.node_tree
    bake_node = nt.nodes.new("ShaderNodeTexImage")
    bake_node.image = out_img
    for n in nt.nodes:
        n.select = False
    bake_node.select = True
    nt.nodes.active = bake_node

    bpy.ops.object.select_all(action="DESELECT")
    if selected_to_active and src_obj is not None:
        src_obj.hide_viewport = False
        src_obj.hide_render = False
        src_obj.select_set(True)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    scene.render.bake.margin = margin
    scene.render.bake.use_clear = True
    scene.render.bake.use_selected_to_active = selected_to_active
    if selected_to_active:
        scene.render.bake.cage_extrusion = cage
        scene.render.bake.max_ray_distance = max_ray

    bpy.ops.object.bake(type=bake_type)
    if selected_to_active and src_obj is not None:
        src_obj.hide_viewport = True
        src_obj.hide_render = True
    nt.nodes.remove(bake_node)


def bake_position_and_normal_maps(scene, obj, tex_sz):
    orig_mat = obj.data.materials[0]

    def _emit_geom(img_name, build_fn):
        img = bpy.data.images.new(img_name, width=tex_sz, height=tex_sz, alpha=True, float_buffer=True)
        img.colorspace_settings.name = "Non-Color"
        img.generated_color = (0.0, 0.0, 0.0, 0.0)
        tmp_mat = bpy.data.materials.new(f"_{img_name}Mat")
        tmp_mat.use_nodes = True
        nt = tmp_mat.node_tree
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        emit = nt.nodes.new("ShaderNodeEmission")
        geom = nt.nodes.new("ShaderNodeNewGeometry")
        nt.links.new(build_fn(nt, geom), emit.inputs["Color"])
        nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])
        bn = nt.nodes.new("ShaderNodeTexImage")
        bn.image = img
        bn.select = True
        nt.nodes.active = bn
        obj.data.materials[0] = tmp_mat
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        scene.render.engine = "CYCLES"
        scene.cycles.device = "CPU"
        scene.cycles.samples = 1
        scene.cycles.use_denoising = False
        scene.render.bake.margin = 0
        scene.render.bake.use_clear = True
        scene.render.bake.use_selected_to_active = False
        bpy.ops.object.bake(type="EMIT")
        arr = image_to_np(img)
        obj.data.materials[0] = orig_mat
        bpy.data.materials.remove(tmp_mat)
        bpy.data.images.remove(img)
        return arr

    def _map_range(nt, sock, a, b, to_min=0.0, to_max=1.0):
        mr = nt.nodes.new("ShaderNodeMapRange")
        mr.clamp = False
        mr.inputs["From Min"].default_value = a
        mr.inputs["From Max"].default_value = b
        mr.inputs["To Min"].default_value = to_min
        mr.inputs["To Max"].default_value = to_max
        nt.links.new(sock, mr.inputs["Value"])
        return mr.outputs["Result"]

    def pos_fn(nt, geom):
        sep = nt.nodes.new("ShaderNodeSeparateXYZ")
        comb = nt.nodes.new("ShaderNodeCombineXYZ")
        nt.links.new(geom.outputs["Position"], sep.inputs["Vector"])
        nt.links.new(_map_range(nt, sep.outputs["X"], -0.6, 0.6, 0.05, 0.95), comb.inputs["X"])
        nt.links.new(_map_range(nt, sep.outputs["Y"], -0.4, 0.4, 0.05, 0.95), comb.inputs["Y"])
        nt.links.new(_map_range(nt, sep.outputs["Z"], 0.0, 2.0, 0.05, 0.95), comb.inputs["Z"])
        return comb.outputs["Vector"]

    def nrm_fn(nt, geom):
        sep = nt.nodes.new("ShaderNodeSeparateXYZ")
        comb = nt.nodes.new("ShaderNodeCombineXYZ")
        nt.links.new(geom.outputs["Normal"], sep.inputs["Vector"])
        nt.links.new(_map_range(nt, sep.outputs["X"], -1.0, 1.0), comb.inputs["X"])
        nt.links.new(_map_range(nt, sep.outputs["Y"], -1.0, 1.0), comb.inputs["Y"])
        nt.links.new(_map_range(nt, sep.outputs["Z"], -1.0, 1.0), comb.inputs["Z"])
        return comb.outputs["Vector"]

    pos_arr = _emit_geom("_BakePos", pos_fn)
    nrm_arr = _emit_geom("_BakeObjNrm", nrm_fn)
    valid = (pos_arr[:, :, 0] > 0.02) & (pos_arr[:, :, 1] > 0.02) & (pos_arr[:, :, 2] > 0.02)
    bx = ((pos_arr[:, :, 0] - 0.05) / 0.90) * 1.2 - 0.6
    by = ((pos_arr[:, :, 1] - 0.05) / 0.90) * 0.8 - 0.4
    bz = ((pos_arr[:, :, 2] - 0.05) / 0.90) * 2.0
    bnx, bny, bnz = nrm_arr[:, :, 0] * 2.0 - 1.0, nrm_arr[:, :, 1] * 2.0 - 1.0, nrm_arr[:, :, 2] * 2.0 - 1.0
    nl = np.sqrt(bnx * bnx + bny * bny + bnz * bnz) + 1e-6
    return bx, by, bz, bnx / nl, bny / nl, bnz / nl, valid


def _sample_tex_2d_uv(tex, u, v, tile=9.0):
    """Bilinearly sample an (H,W,3) tileable RGB texture directly in 2D pattern UV space."""
    H, W, _ = tex.shape
    uu = (u * tile) % 1.0
    vv = (v * tile) % 1.0
    x = np.clip((uu * (W - 1)).astype(np.int32), 0, W - 1)
    y = np.clip(((1.0 - vv) * (H - 1)).astype(np.int32), 0, H - 1)
    return tex[y, x]


def _bake_cloth_meta_maps(scene, target_obj, tex_sz):
    """Bake per-texel (cloth_part/4, seam_prox, hem_prox) and original flat UV_Pattern coords."""
    bm = bmesh.new()
    bm.from_mesh(target_obj.data)
    cp_l = bm.faces.layers.int.get("_cloth_part")
    sp_l = bm.verts.layers.float.get("_seam_prox")
    hm_l = bm.verts.layers.float.get("_hem_prox")
    col_l = bm.loops.layers.float_color.get("_ClothBakeCol") or bm.loops.layers.float_color.new("_ClothBakeCol")
    has_cloth = cp_l is not None and any(f[cp_l] > 0 for f in bm.faces)
    for f in bm.faces:
        cp = (f[cp_l] / 4.0) if cp_l is not None else 0.0
        for lp in f.loops:
            sp = lp.vert[sp_l] if sp_l is not None else 0.0
            hm = lp.vert[hm_l] if hm_l is not None else 0.0
            lp[col_l] = (cp, sp, hm, 1.0)
    bm.to_mesh(target_obj.data)
    bm.free()
    target_obj.data.update()
    if not has_cloth:
        return None, None, None, None, None

    orig_mat = target_obj.data.materials[0]

    def _emit_node(img_name, build_fn):
        img = bpy.data.images.new(img_name, width=tex_sz, height=tex_sz, alpha=True, float_buffer=True)
        img.colorspace_settings.name = "Non-Color"
        img.generated_color = (0.0, 0.0, 0.0, 0.0)
        tmp_mat = bpy.data.materials.new(f"_{img_name}Mat")
        tmp_mat.use_nodes = True
        nt = tmp_mat.node_tree
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        emit = nt.nodes.new("ShaderNodeEmission")
        nt.links.new(build_fn(nt), emit.inputs["Color"])
        nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])
        bn = nt.nodes.new("ShaderNodeTexImage")
        bn.image = img
        bn.select = True
        nt.nodes.active = bn
        target_obj.data.materials[0] = tmp_mat
        bpy.ops.object.select_all(action="DESELECT")
        target_obj.select_set(True)
        bpy.context.view_layer.objects.active = target_obj
        scene.render.engine = "CYCLES"
        scene.cycles.device = "CPU"
        scene.cycles.samples = 1
        scene.cycles.use_denoising = False
        scene.render.bake.margin = 4
        scene.render.bake.use_clear = True
        scene.render.bake.use_selected_to_active = False
        bpy.ops.object.bake(type="EMIT")
        arr = image_to_np(img)
        target_obj.data.materials[0] = orig_mat
        bpy.data.materials.remove(tmp_mat)
        bpy.data.images.remove(img)
        return arr

    attr_arr = _emit_node("_BakeClothAttr", lambda nt: (lambda a: (setattr(a, "attribute_name", "_ClothBakeCol"), a.outputs["Color"])[1])(nt.nodes.new("ShaderNodeAttribute")))
    uv_arr = _emit_node("_BakeClothPatUV", lambda nt: (lambda u: (setattr(u, "uv_map", "UV_Pattern"), u.outputs["UV"])[1])(nt.nodes.new("ShaderNodeUVMap")))

    cp_int = np.rint(np.clip(attr_arr[:, :, 0], 0.0, 1.0) * 4.0).astype(np.int32)
    seam_f = np.clip(attr_arr[:, :, 1], 0.0, 1.0)
    hem_f = np.clip(attr_arr[:, :, 2], 0.0, 1.0)
    pat_u = np.clip(uv_arr[:, :, 0], 0.0, 1.0)
    pat_v = np.clip(uv_arr[:, :, 1], 0.0, 1.0)
    return cp_int, seam_f, hem_f, pat_u, pat_v


def bake_and_synthesize_atlas(scene, target_obj, sibling_obj, hi, hi_mat, alb_src, mr_src, args, meta, textures, prefix, cloth_hi=None):
    tex_sz = args.tex_size
    target_obj.hide_viewport = False
    target_obj.hide_render = False
    target_obj.hide_set(False)
    if sibling_obj is not None:
        sibling_obj.hide_viewport = True
        sibling_obj.hide_render = True
    bx, by, bz, bnx, bny, bnz, valid_uv = bake_position_and_normal_maps(scene, target_obj, tex_sz)
    print(f"[ATLAS_{prefix}] True UV island coverage={float(valid_uv.mean()):.1%}", flush=True)
    gx_m, gy_m, gz_m = bx, bz, -by
    gnx, gny, gnz = bnx, bnz, -bny

    cp_int = seam_f = hem_f = pat_u = pat_v = None
    cloth_mask = np.zeros((tex_sz, tex_sz), dtype=bool)
    if prefix == "B" and cloth_hi is not None:
        cp_int, seam_f, hem_f, pat_u, pat_v = _bake_cloth_meta_maps(scene, target_obj, tex_sz)
        if cp_int is not None:
            cloth_mask = (cp_int > 0) & valid_uv
            print(f"[CLOTH_UV] cloth_mask={int(cloth_mask.sum())} px (coat={int(((cp_int==1)&valid_uv).sum())}, slv={int(((cp_int==2)&valid_uv).sum())}, cuff/flap={int(((cp_int==3)&valid_uv).sum())}, cravat={int(((cp_int==4)&valid_uv).sum())})", flush=True)

    def bake_hi_emit(src_img, out_name):
        if src_img is None:
            return None
        tmp_mat = bpy.data.materials.new("_TmpSrcEmit")
        tmp_mat.use_nodes = True
        snt = tmp_mat.node_tree
        snt.nodes.clear()
        so = snt.nodes.new("ShaderNodeOutputMaterial")
        se = snt.nodes.new("ShaderNodeEmission")
        st = snt.nodes.new("ShaderNodeTexImage")
        st.image = src_img
        snt.links.new(st.outputs["Color"], se.inputs["Color"])
        snt.links.new(se.outputs["Emission"], so.inputs["Surface"])
        hi.data.materials[0] = tmp_mat
        dst = bpy.data.images.new(out_name, width=tex_sz, height=tex_sz, alpha=True, float_buffer=True)
        dst.colorspace_settings.name = "Non-Color"
        bake_pass(scene, target_obj, "EMIT", dst, selected_to_active=True, src_obj=hi, samples=1, margin=12, cage=0.0042, max_ray=0.017)
        arr = image_to_np(dst)
        hi.data.materials[0] = hi_mat
        bpy.data.materials.remove(tmp_mat)
        bpy.data.images.remove(dst)
        hit = (arr[:, :, 3] > 0.5) & valid_uv
        print(f"[BAKE_{prefix}] {out_name} hit_rate={float(hit.sum()) / max(1, int(valid_uv.sum())):.2%}", flush=True)
        rgb_in, _ = inpaint_misses(arr[:, :, :3], hit, valid_uv, passes=12)
        return rgb_in

    alb_rgb_lin = bake_hi_emit(alb_src, f"_BakeAlb_{prefix}")
    if alb_rgb_lin is None:
        alb_rgb_lin = np.ones((tex_sz, tex_sz, 3), dtype=np.float32) * 0.25
    mr_rgb = bake_hi_emit(mr_src, f"_BakeMR_{prefix}")

    # Cross-occluded Cycles AO at ORM resolution (16 samples) with sibling_obj visible & hi/cloth_hi hidden!
    if sibling_obj is not None:
        sibling_obj.hide_viewport = False
        sibling_obj.hide_render = False
    ao_sz = min(tex_sz, args.orm_size)
    ao_img = bpy.data.images.new(f"_BakeAO_{prefix}", width=ao_sz, height=ao_sz, alpha=False)
    ao_img.colorspace_settings.name = "Non-Color"
    bake_pass(scene, target_obj, "AO", ao_img, selected_to_active=False, samples=16, margin=max(6, 12 * ao_sz // tex_sz))
    ao_raw = image_to_np(ao_img)[:, :, 0]
    bpy.data.images.remove(ao_img)
    if sibling_obj is not None:
        sibling_obj.hide_viewport = True
        sibling_obj.hide_render = True
    if ao_sz < tex_sz:
        rep = tex_sz // ao_sz
        ao_up = np.repeat(np.repeat(ao_raw, rep, axis=0), rep, axis=1)
        for _ in range(2):
            ao_up = (
                ao_up * 0.40
                + (np.roll(ao_up, 1, axis=0) + np.roll(ao_up, -1, axis=0) + np.roll(ao_up, 1, axis=1) + np.roll(ao_up, -1, axis=1)) * 0.15
            )
        ao_raw = ao_up.astype(np.float32)
    ao_np = np.clip(0.24 + 0.76 * ao_raw, 0.22, 1.0)

    # High->Low tangent Normal (4 samples) from original hi mesh
    nrm_bake = bpy.data.images.new(f"_BakeNrm_{prefix}", width=tex_sz, height=tex_sz, alpha=True)
    nrm_bake.colorspace_settings.name = "Non-Color"
    bake_pass(scene, target_obj, "NORMAL", nrm_bake, selected_to_active=True, src_obj=hi, samples=4, margin=12, cage=0.0042, max_ray=0.017)
    nrm_raw = image_to_np(nrm_bake)
    bpy.data.images.remove(nrm_bake)
    nrm_hit = (nrm_raw[:, :, 3] > 0.5) & valid_uv
    print(f"[BAKE_{prefix}] _BakeNrm hit_rate={float(nrm_hit.sum()) / max(1, int(valid_uv.sum())):.2%}", flush=True)
    nrm_np, _ = inpaint_misses(nrm_raw[:, :, :3], nrm_hit, valid_uv, passes=12)

    # Second normal bake from high-poly simulated cloth_hi (skirts/flaps/cuffs + _UpperClothHi);
    # composited after coat_w is computed so upper coat bodice/sleeves also receive tension folds.
    c_np, c_hit = None, None
    if cloth_hi is not None and np.any(valid_uv):
        c_nrm_bake = bpy.data.images.new("_BakeClothNrm", width=tex_sz, height=tex_sz, alpha=True)
        c_nrm_bake.colorspace_settings.name = "Non-Color"
        bake_pass(scene, target_obj, "NORMAL", c_nrm_bake, selected_to_active=True, src_obj=cloth_hi, samples=4, margin=10, cage=0.006, max_ray=0.022)
        c_raw = image_to_np(c_nrm_bake)
        bpy.data.images.remove(c_nrm_bake)
        c_hit = (c_raw[:, :, 3] > 0.5) & valid_uv
        cm_hits = (c_hit & cloth_mask).sum()
        print(f"[BAKE_{prefix}] _BakeClothNrm cloth_mask_hit={float(cm_hits) / max(1, int(cloth_mask.sum())):.2%} valid_uv_hit={float(c_hit.sum()) / max(1, int(valid_uv.sum())):.2%}", flush=True)
        if np.any(cloth_mask):
            c_in, _ = inpaint_misses(c_raw[:, :, :3], c_hit & cloth_mask, cloth_mask, passes=8)
            c_np = np.where((c_hit & (~cloth_mask))[:, :, None], c_raw[:, :, :3], c_in)
        else:
            c_np = c_raw[:, :, :3]

    nx, ny, nz = nrm_np[:, :, 0] * 2.0 - 1.0, nrm_np[:, :, 1] * 2.0 - 1.0, np.maximum(0.08, nrm_np[:, :, 2] * 2.0 - 1.0)

    rgb_lin = np.clip(alb_rgb_lin, 0.0, 1.0)
    lum_lin = (0.2126 * rgb_lin[:, :, 0] + 0.7152 * rgb_lin[:, :, 1] + 0.0722 * rgb_lin[:, :, 2])[:, :, None]
    rgb_lin = np.clip(lum_lin + (rgb_lin - lum_lin) * 1.28, 0.0, 1.0)
    rgb_srgb = lin_to_srgb(rgb_lin)
    r_raw = mr_rgb[:, :, 1] if mr_rgb is not None else np.full((tex_sz, tex_sz), 0.78, dtype=np.float32)

    al_r, al_g, al_b = rgb_srgb[:, :, 0], rgb_srgb[:, :, 1], rgb_srgb[:, :, 2]
    luma = 0.2126 * al_r + 0.7152 * al_g + 0.0722 * al_b
    warmth = al_r - al_b
    rad_neck = np.hypot(gx_m, gz_m - 0.025)

    sx_b, sy_b = sobel_normal_from_luma(rgb_lin, strength=0.28)
    nx += sx_b * (~cloth_mask).astype(np.float32)
    ny += sy_b * (~cloth_mask).astype(np.float32)
    metal = np.zeros((tex_sz, tex_sz), dtype=np.float32)
    rough = np.clip(r_raw, 0.72, 0.96)

    t_brocade, t_wax, t_iron, t_leather = textures["brocade"], textures["wax"], textures["iron"], textures["leather"]

    # Sculpted micro-piece 3D masks
    is_wick = np.zeros((tex_sz, tex_sz), dtype=bool)
    is_drip = np.zeros((tex_sz, tex_sz), dtype=bool)
    is_iron_piece = np.zeros((tex_sz, tex_sz), dtype=bool)
    is_brass_piece = np.zeros((tex_sz, tex_sz), dtype=bool)
    is_eye = np.zeros((tex_sz, tex_sz), dtype=bool)
    if meta:
        for w in meta["wicks"]:
            is_wick |= (point_to_segment_dist(gx_m, gy_m, gz_m, w["p0"], w["p1"]) < w["r"]) & valid_uv
        for d in meta["drips"]:
            is_drip |= (point_to_segment_dist(gx_m, gy_m, gz_m, d["p0"], d["p1"]) < d["r"]) & valid_uv
        for irp in meta["iron"]:
            if "p0" in irp:
                is_iron_piece |= (point_to_segment_dist(gx_m, gy_m, gz_m, irp["p0"], irp["p1"]) < irp["rad"]) & valid_uv
            else:
                cx, cy, cz = irp["c"]
                is_iron_piece |= ((gx_m - cx) ** 2 + (gy_m - cy) ** 2 + (gz_m - cz) ** 2 < irp["r"] ** 2) & valid_uv
        for bp in meta["brass"]:
            cx, cy, cz = bp["c"]
            is_brass_piece |= ((gx_m - cx) ** 2 + (gy_m - cy) ** 2 + (gz_m - cz) ** 2 < bp["r"] ** 2) & valid_uv
        for ey in meta["eyes"]:
            cx, cy, cz = ey["c"]
            is_eye |= ((gx_m - cx) ** 2 + (gy_m - cy) ** 2 + (gz_m - cz) ** 2 < ey["r"] ** 2) & valid_uv

    is_wax = (luma > 0.44) & (warmth > 0.045) & (gy_m > 1.28) & (~is_wick) & (~is_eye) & (~is_iron_piece) & (~cloth_mask) & valid_uv
    is_cravat = (np.abs(gx_m) < 0.068) & (gz_m > 0.048) & (gy_m >= 1.24) & (gy_m <= 1.43) & (~cloth_mask)
    gor_rad = 1.0 - smoothstep_np(0.135, 0.160, rad_neck)
    gor_y = smoothstep_np(1.315, 1.345, gy_m) * (1.0 - smoothstep_np(1.520, 1.545, gy_m))
    gor_w = np.where((~is_wax) & (~is_wick) & (~is_cravat) & (~cloth_mask) & valid_uv & (luma < 0.50), gor_rad * gor_y, 0.0)
    is_face = (gy_m >= 1.49) & (gy_m <= 1.69) & (np.abs(gx_m) < 0.105) & (gz_m > 0.00) & (~is_wax) & (~is_wick) & (~is_eye) & valid_uv
    is_hand = (np.abs(gx_m) > 0.295) & (gy_m > 0.71) & (gy_m < 0.96) & (~is_drip) & (~cloth_mask) & valid_uv
    is_boot = (gy_m < 0.37) & (~is_brass_piece) & (~cloth_mask) & valid_uv

    waist_excl = np.where(gz_m > 0.025, smoothstep_np(0.075, 0.102, np.abs(gx_m)) + (1.0 - smoothstep_np(0.78, 0.82, gy_m)) + smoothstep_np(1.32, 1.36, gy_m), 1.0)
    waist_excl = np.clip(waist_excl, 0.0, 1.0)
    coat_hue = smoothstep_np(-0.045, 0.008, al_g - al_r) * smoothstep_np(-0.025, 0.010, al_g - al_b)
    coat_y = smoothstep_np(0.39, 0.45, gy_m) * (1.0 - smoothstep_np(1.42, 1.47, gy_m))
    coat_excl = ((~is_cravat) & (~is_wax) & (~is_brass_piece) & (~is_hand) & (~is_wick) & (~is_drip) & (~cloth_mask) & valid_uv).astype(np.float32)
    coat_w = np.clip(coat_hue * coat_y * waist_excl * coat_excl * (1.0 - gor_w), 0.0, 1.0)

    if c_np is not None:
        c_nx = c_np[:, :, 0] * 2.0 - 1.0
        c_ny = c_np[:, :, 1] * 2.0 - 1.0
        c_nz = np.maximum(0.08, c_np[:, :, 2] * 2.0 - 1.0)
        # Floating skirts/flaps/cuffs use baked simulated normals directly
        nx = np.where(cloth_mask, c_nx, nx)
        ny = np.where(cloth_mask, c_ny, ny)
        nz = np.where(cloth_mask, c_nz, nz)
        # Preserved TRELLIS.2 upper coat/sleeves keep crisp sculpt normals + additive cloth tension folds
        upper_w = np.where((~cloth_mask) & (gy_m >= 0.90), coat_w, 0.0).astype(np.float32)
        nx += c_nx * 0.72 * upper_w
        ny += c_ny * 0.72 * upper_w

    if t_brocade is not None and np.any(coat_w > 0.02):
        br = triplanar_sample(t_brocade, gx_m, gy_m, gz_m, gnx, gny, gnz, tile_m=0.26)
        br_luma = 0.2126 * br[:, :, 0] + 0.7152 * br[:, :, 1] + 0.0722 * br[:, :, 2]
        br_hp = br_luma - float(br_luma.mean())
        br_lin = srgb_to_lin(br)
        cw3 = coat_w[:, :, None]
        rgb_lin = np.clip(rgb_lin * (1.0 + br_hp[:, :, None] * 0.90 * cw3) * (1.0 - 0.14 * cw3) + br_lin * (0.14 * cw3), 0.0, 1.0)
        bx_t, by_t = height_to_tangent_bump(br_luma, gx_m, gy_m, gz_m, valid_uv, scale=0.30)
        nx += bx_t * coat_w
        ny += by_t * coat_w
        rough = rough * (1.0 - coat_w) + np.clip(0.90 - br_hp * 0.45, 0.85, 0.96) * coat_w
        metal = metal * (1.0 - coat_w)

    # Tailored cloth-simulated garments sampled straight along flat 2D UV_Pattern warp/weft grain!
    if np.any(cloth_mask) and cp_int is not None:
        coat_sim_m = cloth_mask & (cp_int >= 1) & (cp_int <= 3) & (~is_brass_piece)
        cravat_sim_m = cloth_mask & (cp_int == 4)
        if np.any(coat_sim_m):
            ref_coat_m = (coat_w > 0.55) & (gy_m >= 0.92) & (gy_m <= 1.25)
            if int(ref_coat_m.sum()) > 500:
                base_olive = np.median(rgb_lin[ref_coat_m], axis=0).astype(np.float32)
            else:
                base_olive = srgb_to_lin(np.array([0.24, 0.25, 0.19], dtype=np.float32))
            if t_brocade is not None:
                br2 = _sample_tex_2d_uv(t_brocade, pat_u, pat_v, tile=9.5)
                br2_l = 0.2126 * br2[:, :, 0] + 0.7152 * br2[:, :, 1] + 0.0722 * br2[:, :, 2]
                br2_hp = br2_l - float(br2_l[coat_sim_m].mean())
                br2_lin = srgb_to_lin(br2)
                c_col = np.clip(base_olive * (1.0 + br2_hp[:, :, None] * 1.35) * 0.84 + br2_lin * 0.16, 0.0, 1.0)
                sx_c, sy_c = sobel_normal_from_luma(br2_lin, strength=0.65)
                nx = np.where(coat_sim_m, nx + sx_c, nx)
                ny = np.where(coat_sim_m, ny + sy_c, ny)
                c_rough = np.clip(0.90 - br2_hp * 0.40, 0.85, 0.95)
            else:
                c_col = np.broadcast_to(base_olive, rgb_lin.shape).copy()
                c_rough = np.full((tex_sz, tex_sz), 0.90, dtype=np.float32)

            # Seam groove darkening (-28%) + hem/cuff grime darkening (-22%)
            seam_dark = 1.0 - 0.28 * seam_f
            hem_dark = 1.0 - 0.22 * hem_f
            # Subtle soot gradient near bottom coat tails
            tail_soot = 0.86 + 0.14 * smoothstep_np(0.45, 0.85, gy_m)
            c_col *= (seam_dark * hem_dark * tail_soot)[:, :, None]

            # Subtle melted-wax stain on upper shoulders beneath the 4 shoulder candles
            sh_zone = smoothstep_np(1.22, 1.37, gy_m) * smoothstep_np(0.11, 0.19, np.abs(gx_m))
            wax_drip_noise = np.sin(pat_u * 85.0) * 0.5 + 0.5
            wax_stain = np.clip(sh_zone * np.clip(wax_drip_noise - 0.35, 0.0, 1.0) * 0.65, 0.0, 0.48)
            wax_col = srgb_to_lin(np.array([0.72, 0.64, 0.48], dtype=np.float32))
            c_col = c_col * (1.0 - wax_stain[:, :, None]) + wax_col * wax_stain[:, :, None]
            c_rough = c_rough * (1.0 - wax_stain) + 0.42 * wax_stain

            # Subtle cuff/flap contrast
            cuff_m = coat_sim_m & (cp_int == 3)
            c_col = np.where(cuff_m[:, :, None], c_col * 0.88, c_col)

            rgb_lin = np.where(coat_sim_m[:, :, None], np.clip(c_col, 0.0, 1.0), rgb_lin)
            rough = np.where(coat_sim_m, c_rough, rough)
            metal = np.where(coat_sim_m, 0.0, metal)

        if np.any(cravat_sim_m):
            linen_base = srgb_to_lin(np.array([0.64, 0.60, 0.51], dtype=np.float32))
            # Fine crossed linen warp/weft grain in pattern UV space
            weave = 0.5 + 0.25 * np.sin(pat_u * 260.0) + 0.25 * np.sin(pat_v * 260.0)
            grime = 0.84 + 0.16 * smoothstep_np(1.24, 1.37, gy_m)
            crv_col = linen_base * (0.90 + 0.16 * weave[:, :, None]) * grime[:, :, None]
            sx_l, sy_l = sobel_normal_from_luma(weave[:, :, None].repeat(3, axis=2).astype(np.float32), strength=0.38)
            nx = np.where(cravat_sim_m, nx + sx_l, nx)
            ny = np.where(cravat_sim_m, ny + sy_l, ny)
            rgb_lin = np.where(cravat_sim_m[:, :, None], np.clip(crv_col, 0.0, 1.0), rgb_lin)
            rough = np.where(cravat_sim_m, 0.88, rough)
            metal = np.where(cravat_sim_m, 0.0, metal)

    if t_iron is not None and np.any(gor_w > 0.02):
        ir = triplanar_sample(t_iron, gx_m, gy_m, gz_m, gnx, gny, gnz, tile_m=0.14)
        ir_luma = 0.2126 * ir[:, :, 0] + 0.7152 * ir[:, :, 1] + 0.0722 * ir[:, :, 2]
        ir_lin = srgb_to_lin(ir)
        gw3 = gor_w[:, :, None]
        rgb_lin = rgb_lin * (1.0 - gw3) + np.clip(rgb_lin * 0.34 + ir_lin * 0.42, 0.0, 1.0) * gw3
        bx_t, by_t = height_to_tangent_bump(ir_luma, gx_m, gy_m, gz_m, valid_uv, scale=0.68)
        nx += bx_t * gor_w
        ny += by_t * gor_w
        metal = metal * (1.0 - gor_w) + (0.76 * gor_w)
        rough = rough * (1.0 - gor_w) + np.clip(0.48 + (0.5 - ir_luma) * 0.34, 0.42, 0.66) * gor_w

    if t_wax is not None and np.any(is_wax):
        wx = triplanar_sample(t_wax, gx_m, gy_m, gz_m, gnx, gny, gnz, tile_m=0.14)
        wx_luma = 0.2126 * wx[:, :, 0] + 0.7152 * wx[:, :, 1] + 0.0722 * wx[:, :, 2]
        wx_lin = srgb_to_lin(wx)
        ww = is_wax.astype(np.float32)
        rgb_lin = np.where(is_wax[:, :, None], np.clip(rgb_lin * 0.80 + wx_lin * 0.20, 0.0, 1.0), rgb_lin)
        bx_t, by_t = height_to_tangent_bump(wx_luma, gx_m, gy_m, gz_m, valid_uv, scale=0.34)
        nx += bx_t * ww
        ny += by_t * ww
        rough = np.where(is_wax, np.clip(0.40 + (0.5 - wx_luma) * 0.22, 0.34, 0.50), rough)

    if t_leather is not None and np.any(is_boot):
        lt = triplanar_sample(t_leather, gx_m, gy_m, gz_m, gnx, gny, gnz, tile_m=0.18)
        lt_luma = 0.2126 * lt[:, :, 0] + 0.7152 * lt[:, :, 1] + 0.0722 * lt[:, :, 2]
        lt_lin = srgb_to_lin(np.clip(np.stack([lt_luma * 1.12, lt_luma * 0.86, lt_luma * 0.66], axis=2), 0.0, 1.0))
        bw = is_boot.astype(np.float32)
        rgb_lin = np.where(is_boot[:, :, None], np.clip(rgb_lin * 0.78 + lt_lin * 0.22, 0.0, 1.0), rgb_lin)
        bx_t, by_t = height_to_tangent_bump(lt_luma, gx_m, gy_m, gz_m, valid_uv, scale=0.45)
        nx += bx_t * bw
        ny += by_t * bw
        rough = np.where(is_boot, np.clip(0.56 + (0.5 - lt_luma) * 0.28, 0.46, 0.70), rough)

    face_hand = is_face | is_hand
    if np.any(face_hand):
        fh_luma = 0.2126 * rgb_lin[:, :, 0] + 0.7152 * rgb_lin[:, :, 1] + 0.0722 * rgb_lin[:, :, 2]
        fh_blur = blur_luma_masked(fh_luma, valid_uv, passes=2)
        fh_detail = np.clip(fh_luma - fh_blur, -0.06, 0.06)
        ao_deep = np.clip(0.74 + 0.26 * ao_raw, 0.70, 1.0)
        boost = np.clip(rgb_lin + fh_detail[:, :, None] * 0.60, 0.0, 1.0) * ao_deep[:, :, None]
        rgb_lin = np.where(face_hand[:, :, None], boost, rgb_lin)
        bx_t, by_t = height_to_tangent_bump(fh_luma, gx_m, gy_m, gz_m, valid_uv, scale=0.32)
        fhw = face_hand.astype(np.float32)
        nx += bx_t * fhw
        ny += by_t * fhw
        rough = np.where(face_hand, np.clip(0.62 - fh_detail * 1.4, 0.50, 0.74), rough)

    # Exact overrides for sculpted hero micro-pieces
    if np.any(is_iron_piece):
        ir_col = np.array([0.085, 0.072, 0.064], dtype=np.float32)
        if t_iron is not None:
            ir_p = triplanar_sample(t_iron, gx_m, gy_m, gz_m, gnx, gny, gnz, tile_m=0.08)
            ir_pl = 0.2126 * ir_p[:, :, 0] + 0.7152 * ir_p[:, :, 1] + 0.0722 * ir_p[:, :, 2]
            ir_col = np.clip(ir_col * (0.65 + 0.85 * ir_pl[:, :, None]), 0.0, 1.0)
        rgb_lin = np.where(is_iron_piece[:, :, None], ir_col, rgb_lin)
        rough = np.where(is_iron_piece, 0.44, rough)
        metal = np.where(is_iron_piece, 0.84, metal)
    if np.any(is_brass_piece):
        rgb_lin = np.where(is_brass_piece[:, :, None], np.array([0.38, 0.27, 0.11], dtype=np.float32), rgb_lin)
        rough = np.where(is_brass_piece, 0.30, rough)
        metal = np.where(is_brass_piece, 0.86, metal)
    if np.any(is_wick):
        rgb_lin = np.where(is_wick[:, :, None], np.array([0.008, 0.006, 0.005], dtype=np.float32), rgb_lin)
        rough = np.where(is_wick, 0.94, rough)
        metal = np.where(is_wick, 0.0, metal)
        nx, ny, nz = np.where(is_wick, 0.0, nx), np.where(is_wick, 0.0, ny), np.where(is_wick, 1.0, nz)
    if np.any(is_drip):
        drip_col = srgb_to_lin(np.array([0.74, 0.67, 0.52], dtype=np.float32))
        if t_wax is not None:
            wx_d = triplanar_sample(t_wax, gx_m, gy_m, gz_m, gnx, gny, gnz, tile_m=0.08)
            wx_dl = 0.2126 * wx_d[:, :, 0] + 0.7152 * wx_d[:, :, 1] + 0.0722 * wx_d[:, :, 2]
            rgb_lin = np.where(is_drip[:, :, None], np.clip(drip_col * (0.78 + 0.44 * wx_dl[:, :, None]), 0.0, 1.0), rgb_lin)
        else:
            rgb_lin = np.where(is_drip[:, :, None], drip_col, rgb_lin)
        rough = np.where(is_drip, 0.35, rough)
        metal = np.where(is_drip, 0.0, metal)
        nx, ny, nz = np.where(is_drip, 0.0, nx), np.where(is_drip, 0.0, ny), np.where(is_drip, 1.0, nz)
    if np.any(is_eye):
        rgb_lin = np.where(is_eye[:, :, None], np.array([0.015, 0.012, 0.010], dtype=np.float32), rgb_lin)
        rough = np.where(is_eye, 0.10, rough)
        metal = np.where(is_eye, 0.0, metal)
        nx, ny, nz = np.where(is_eye, 0.0, nx), np.where(is_eye, 0.0, ny), np.where(is_eye, 1.0, nz)

    nl = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
    nrm_np[:, :, 0] = np.clip((nx / nl) * 0.5 + 0.5, 0.0, 1.0)
    nrm_np[:, :, 1] = np.clip((ny / nl) * 0.5 + 0.5, 0.0, 1.0)
    nrm_np[:, :, 2] = np.clip((nz / nl) * 0.5 + 0.5, 0.0, 1.0)

    rgb_srgb_out = lin_to_srgb(rgb_lin)
    orm_np = np.stack([ao_np, rough, metal, np.ones_like(ao_np)], axis=2)
    print(
        f"[PBR_{prefix}] AO={ao_np[valid_uv].mean():.3f} Rough={rough[valid_uv].mean():.3f} "
        f"Metal={metal[valid_uv].mean():.3f} Alb={rgb_srgb_out[valid_uv].mean(0).round(3)}",
        flush=True,
    )

    all_mask = np.ones_like(valid_uv)
    rgb_srgb_out, dilated = inpaint_misses(rgb_srgb_out, valid_uv, all_mask, passes=12)
    nrm_np, _ = inpaint_misses(nrm_np, valid_uv, all_mask, passes=12)
    orm_rgb, _ = inpaint_misses(orm_np[:, :, :3], valid_uv, all_mask, passes=12)
    rgb_srgb_out[~dilated] = np.array([0.18, 0.16, 0.12], dtype=np.float32)
    nrm_np[~dilated] = np.array([0.5, 0.5, 1.0], dtype=np.float32)
    orm_rgb[~dilated] = np.array([0.80, 0.85, 0.0], dtype=np.float32)
    orm_out = np.concatenate([orm_rgb, np.ones((tex_sz, tex_sz, 1), dtype=np.float32)], axis=2)
    while orm_out.shape[0] > args.orm_size and orm_out.shape[0] % 2 == 0:
        orm_out = box_downsample_2x(orm_out)

    img_alb = np_to_image(f"{args.enemy}_{prefix}_baseColor", np.concatenate([rgb_srgb_out, np.ones((tex_sz, tex_sz, 1), dtype=np.float32)], axis=2), "sRGB")
    img_nrm = np_to_image(f"{args.enemy}_{prefix}_normal", np.concatenate([nrm_np, np.ones((tex_sz, tex_sz, 1), dtype=np.float32)], axis=2), "Non-Color")
    img_orm = np_to_image(f"{args.enemy}_{prefix}_orm", orm_out, "Non-Color")
    return img_alb, img_nrm, img_orm


def wire_mat_textures(mat, img_alb, img_nrm, img_orm, normal_strength=1.05):
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    # Preserve Coat / Sheen scalar settings while clearing old image links
    for n in list(nt.nodes):
        if n not in (bsdf, ) and n.type != "OUTPUT_MATERIAL":
            nt.nodes.remove(n)
    out_n = next((n for n in nt.nodes if n.type == "OUTPUT_MATERIAL"), None) or nt.nodes.new("ShaderNodeOutputMaterial")
    if not bsdf.outputs["BSDF"].is_linked:
        nt.links.new(bsdf.outputs["BSDF"], out_n.inputs["Surface"])
    t_a = nt.nodes.new("ShaderNodeTexImage"); t_a.image = img_alb
    nt.links.new(t_a.outputs["Color"], bsdf.inputs["Base Color"])
    t_n = nt.nodes.new("ShaderNodeTexImage"); t_n.image = img_nrm
    nm = nt.nodes.new("ShaderNodeNormalMap"); nm.inputs["Strength"].default_value = normal_strength
    nt.links.new(t_n.outputs["Color"], nm.inputs["Color"])
    nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    t_o = nt.nodes.new("ShaderNodeTexImage"); t_o.image = img_orm
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(t_o.outputs["Color"], sep.inputs["Color"])
    nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])


def anatomical_child_tail(bname, bones):
    preferred = {
        "hips": "spine", "spine": "chest", "chest": "neck", "neck": "head",
        "collar_l": "upper_arm_l", "upper_arm_l": "forearm_l", "forearm_l": "hand_l",
        "collar_r": "upper_arm_r", "upper_arm_r": "forearm_r", "forearm_r": "hand_r",
        "thigh_l": "shin_l", "shin_l": "foot_l", "foot_l": "toe_l",
        "thigh_r": "shin_r", "shin_r": "foot_r", "foot_r": "toe_r",
    }
    head = g2b(bones[bname][1:])
    if bname in preferred:
        ch = g2b(bones[preferred[bname]][1:])
        if (ch - head).length > 0.02:
            return ch
    if bname == "head": return head + Vector((0.0, 0.0, 0.22))
    if bname.startswith("hand_"): return head + Vector((0.0, 0.0, -0.14))
    if bname.startswith("toe_"): return head + Vector((0.0, -0.06, 0.0))
    return head + Vector((0.0, 0.0, 0.08))


def build_armature(name, bones):
    arm_data = bpy.data.armatures.new(name + "_Data")
    arm_obj = bpy.data.objects.new(name, arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    ebones = {}
    for bname, (parent, gx, gy, gz) in bones.items():
        eb = arm_data.edit_bones.new(bname)
        eb.head = g2b((gx, gy, gz))
        eb.tail = anatomical_child_tail(bname, bones)
        eb.roll = 0.0
        eb.use_connect = False
        if parent:
            eb.parent = ebones[parent]
        ebones[bname] = eb
    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


def pt_seg_dist_sq(p, a, b):
    ab = b - a
    denom = ab.dot(ab)
    if denom < 1e-10:
        return (p - a).length_squared
    t = max(0.0, min(1.0, (p - a).dot(ab) / denom))
    return (p - (a + ab * t)).length_squared


def verify_and_fix_weights(obj, bones):
    bnames = list(bones.keys())
    for bn in bnames:
        if bn not in obj.vertex_groups:
            obj.vertex_groups.new(name=bn)
    segs = {bn: (g2b(bones[bn][1:]), anatomical_child_tail(bn, bones)) for bn in bnames}

    rigid_locks = {}
    lock_map = [
        ("_AddedWickHead", "head"), ("_AddedWickChest", "chest"),
        ("_AddedDripL", "hand_l"), ("_AddedDripR", "hand_r"),
        ("_AddedGorgetMetal", "chest"), ("_AddedEyes", "head"),
        ("_AddedBtnHips", "hips"), ("_AddedBtnSpine", "spine"), ("_AddedBtnChest", "chest"),
        ("_AddedBuckleL", "shin_l"), ("_AddedBuckleR", "shin_r"),
    ]
    for temp_name, bone_name in lock_map:
        vg = obj.vertex_groups.get(temp_name)
        if vg is not None:
            gi = vg.index
            for v in obj.data.vertices:
                if any(g.group == gi and g.weight > 0.5 for g in v.groups):
                    rigid_locks[v.index] = bone_name
            obj.vertex_groups.remove(vg)

    # Read & remove temporary garment-part vertex groups created by blender_cloth_tailor.py
    cloth_role = {}
    for temp_name in ("_ClothBodice", "_ClothSkirt", "_ClothSleeveL", "_ClothSleeveR", "_ClothCravat"):
        vg = obj.vertex_groups.get(temp_name)
        if vg is not None:
            gi = vg.index
            for v in obj.data.vertices:
                if v.index not in rigid_locks and any(g.group == gi and g.weight > 0.5 for g in v.groups):
                    cloth_role[v.index] = temp_name
            obj.vertex_groups.remove(vg)

    def _sstep(a, b, x):
        t = max(0.0, min(1.0, (x - a) / max(b - a, 1e-6)))
        return t * t * (3.0 - 2.0 * t)

    def _cloth_wt_for(v, role):
        gx, gy, gz = v.co.x, v.co.z, -v.co.y
        if role == "_ClothCravat":
            nw = 0.15 + 0.10 * _sstep(1.33, 1.39, gy)
            return {"chest": 1.0 - nw, "neck": nw}
        if role in ("_ClothSleeveL", "_ClothSleeveR"):
            sd = "l" if role.endswith("L") else "r"
            if gy >= 1.30:
                sh = _sstep(1.30, 1.40, gy) * 0.45
                return {"chest": sh, f"upper_arm_{sd}": 1.0 - sh}
            elb = _sstep(1.20, 1.09, gy)
            return {f"upper_arm_{sd}": 1.0 - elb, f"forearm_{sd}": elb}
        if role == "_ClothSkirt":
            th = _sstep(0.93, 0.54, gy) * 0.80
            lr = _sstep(-0.04, 0.04, gx)
            wd = {"hips": 1.0 - th, "thigh_l": th * lr, "thigh_r": th * (1.0 - lr)}
            return {k: wt for k, wt in wd.items() if wt > 1e-4}
        # _ClothBodice: smooth hips -> spine -> chest matching torso
        if gy < 1.08:
            sp = _sstep(0.92, 1.08, gy)
            return {"hips": 1.0 - sp, "spine": sp}
        if gy < 1.32:
            ch = _sstep(1.08, 1.28, gy)
            return {"spine": 1.0 - ch, "chest": ch}
        nk = _sstep(1.36, 1.45, gy) * 0.25
        return {"chest": 1.0 - nk, "neck": nk}

    vg_idx_to_name = {vg.index: vg.name for vg in obj.vertex_groups if vg.name in bones}
    total = len(obj.data.vertices)
    unweighted = [v for v in obj.data.vertices if v.index not in rigid_locks and v.index not in cloth_role and sum(g.weight for g in v.groups if g.group in vg_idx_to_name) < 1e-4]
    print(f"[WEIGHTS] Bone Heat unweighted: {len(unweighted)} / {total}, rigid_micro={len(rigid_locks)}, cloth_verts={len(cloth_role)}", flush=True)
    for v in unweighted:
        best_bn = min(bnames, key=lambda bn: pt_seg_dist_sq(v.co, segs[bn][0], segs[bn][1]))
        obj.vertex_groups[best_bn].add([v.index], 1.0, "REPLACE")

    vg_map = {bn: obj.vertex_groups[bn] for bn in bnames}
    for v in obj.data.vertices:
        gx, gy = v.co.x, v.co.z
        if v.index in rigid_locks:
            for bn in bnames:
                vg_map[bn].remove([v.index])
            vg_map[rigid_locks[v.index]].add([v.index], 1.0, "REPLACE")
        elif v.index in cloth_role:
            for bn in bnames:
                vg_map[bn].remove([v.index])
            for bn, wt in _cloth_wt_for(v, cloth_role[v.index]).items():
                vg_map[bn].add([v.index], wt, "REPLACE")
        elif gy >= 1.63 and abs(gx) < 0.125:
            for bn in bnames:
                vg_map[bn].remove([v.index])
            vg_map["head"].add([v.index], 1.0, "REPLACE")
        elif gy < 0.55:
            wrong = "l" if gx < -0.02 else ("r" if gx > 0.02 else None)
            if wrong:
                for base in ("thigh", "shin", "foot", "toe"):
                    vg_map[f"{base}_{wrong}"].remove([v.index])

    nb_adj = [[] for _ in range(total)]
    for e in obj.data.edges:
        nb_adj[e.vertices[0]].append(e.vertices[1])
        nb_adj[e.vertices[1]].append(e.vertices[0])
    weights_cur = [{} for _ in range(total)]
    for v in obj.data.vertices:
        vi = v.index
        if vi in rigid_locks:
            weights_cur[vi] = {rigid_locks[vi]: 1.0}
        elif vi in cloth_role:
            weights_cur[vi] = _cloth_wt_for(v, cloth_role[vi])
        else:
            for g in v.groups:
                bn = vg_idx_to_name.get(g.group)
                if bn and g.weight > 1e-6:
                    weights_cur[vi][bn] = g.weight
    for _ in range(4 if cloth_role else 3):
        nxt = [{} for _ in range(total)]
        for v in obj.data.vertices:
            vi = v.index
            if vi in rigid_locks:
                nxt[vi] = {rigid_locks[vi]: 1.0}
                continue
            gx, gy = v.co.x, v.co.z
            if vi not in cloth_role and gy >= 1.63 and abs(gx) < 0.125:
                nxt[vi] = {"head": 1.0}
                continue
            nbs = [ni for ni in nb_adj[vi] if ni not in rigid_locks and ((ni in cloth_role) == (vi in cloth_role))]
            if not nbs:
                nxt[vi] = weights_cur[vi]
                continue
            acc = {bn: wt * 0.5 for bn, wt in weights_cur[vi].items()}
            inv = 0.5 / len(nbs)
            for ni in nbs:
                for bn, wt in weights_cur[ni].items():
                    acc[bn] = acc.get(bn, 0.0) + wt * inv
            tot_w = sum(acc.values()) or 1.0
            nxt[vi] = {bn: wt / tot_w for bn, wt in acc.items() if wt / tot_w > 1e-4}
        weights_cur = nxt

    for bn in bnames:
        vg_map[bn].remove(list(range(total)))
    for vi, wd in enumerate(weights_cur):
        for bn, wt in sorted(wd.items(), key=lambda kv: -kv[1])[:4]:
            vg_map[bn].add([vi], wt, "REPLACE")

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.vertex_group_limit_total(group_select_mode="BONE_DEFORM", limit=4)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode="BONE_DEFORM", lock_active=False)

    still_bad = 0
    vg_idx_to_name = {vg.index: vg.name for vg in obj.vertex_groups if vg.name in bones}
    for v in obj.data.vertices:
        gs = [(g.group, g.weight) for g in v.groups if g.group in vg_idx_to_name and g.weight > 1e-6]
        s = sum(wt for _, wt in gs)
        if s < 1e-4:
            still_bad += 1
            best_bn = min(bnames, key=lambda bn: pt_seg_dist_sq(v.co, segs[bn][0], segs[bn][1]))
            vg_map[best_bn].add([v.index], 1.0, "REPLACE")
        elif abs(s - 1.0) > 1e-3:
            for gid, wt in gs:
                obj.vertex_groups[gid].add([v.index], wt / s, "REPLACE")
    print(f"[WEIGHTS] Final check: fixed_residual={still_bad}, total_verts={total}", flush=True)
    return still_bad


def main():
    t0 = time.time()
    args = parse_args()
    in_path, out_path = Path(args.input), Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    target_h = args.height or TARGET_HEIGHTS.get(args.enemy, 1.78)

    clear_scene()
    bpy.ops.import_scene.gltf(filepath=str(in_path))
    for o in list(bpy.context.scene.objects):
        if o.type != "MESH":
            bpy.data.objects.remove(o, do_unlink=True)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if len(meshes) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = args.enemy
    obj.data.name = f"{args.enemy}_mesh"
    if abs(args.yaw_deg) > 1e-4:
        obj.rotation_euler = (0.0, 0.0, math.radians(args.yaw_deg))
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)

    vs = np.array([v.co[:] for v in obj.data.vertices], dtype=np.float32)
    z0, z1 = float(vs[:, 2].min()), float(vs[:, 2].max())
    s = target_h / max(z1 - z0, 1e-5)
    vs_s = vs * s
    vs_s[:, 2] -= z0 * s
    cx = float((vs_s[:, 0].min() + vs_s[:, 0].max()) * 0.5)
    torso_m = (vs_s[:, 2] > target_h * 0.25) & (vs_s[:, 2] < target_h * 0.72)
    cy = float((vs_s[torso_m, 1].min() + vs_s[torso_m, 1].max()) * 0.5)
    obj.scale = (s, s, s)
    obj.location = (-cx, -cy, -z0 * s)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    orig_tris = sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
    print(f"[NORM] height={target_h:.2f}m orig_tris={orig_tris} dual_atlas={args.dual_atlas} tex={args.tex_size} orm={args.orm_size}", flush=True)

    mat0 = obj.data.materials[0]
    mat0.use_nodes = True
    alb_src, mr_src, _ = get_primary_images(mat0)

    hi = obj.copy()
    hi.data = obj.data.copy()
    hi.name = "_HighPolySource"
    bpy.context.collection.objects.link(hi)
    hi.hide_viewport = True
    hi.hide_render = True
    hi_mat = mat0.copy()
    hi_mat.name = "_HiBakeMat"
    hi.data.materials[0] = hi_mat
    for p in hi.data.polygons:
        p.use_smooth = True

    while len(obj.data.uv_layers) > 0:
        obj.data.uv_layers.remove(obj.data.uv_layers[0])
    bm_w = bmesh.new()
    bm_w.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm_w, verts=bm_w.verts, dist=1e-4)
    bm_w.to_mesh(obj.data)
    bm_w.free()
    obj.data.update()
    remove_tiny_islands(obj, min_faces=50, label="welded")

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.mesh.customdata_custom_splitnormals_clear()
    obj.data.remesh_voxel_size = args.voxel_size
    obj.data.use_remesh_preserve_volume = True
    bpy.ops.object.voxel_remesh()

    if args.smooth_factor > 1e-4:
        mod_sm = obj.modifiers.new("Smooth", "SMOOTH")
        mod_sm.factor = args.smooth_factor
        mod_sm.iterations = 1
        bpy.ops.object.modifier_apply(modifier=mod_sm.name)
    remove_tiny_islands(obj, min_faces=120, label="voxel")
    trim_rear_crown_spikes(obj)

    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()

    is_wax_fn = None
    if args.cloth_sim and alb_src is not None:
        is_wax_fn = build_hi_wax_checker(hi, alb_src)

    arm_axes = None
    if args.cloth_sim:
        arm_axes = prepare_dress_form_and_trim_body(obj, is_wax_fn=is_wax_fn)

    body_target_tris = 17400 if args.cloth_sim else args.target_tris
    cur_tris = sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
    if cur_tris > body_target_tris * 1.02:
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        vg_col = obj.vertex_groups.new(name="_CollapseWt")
        hero_idxs, body_idxs = [], []
        for v in obj.data.vertices:
            gx, gy, gz = abs(v.co.x), v.co.z, -v.co.y
            is_hero = (gy > 1.32 and gx < 0.24) or (gx > 0.29 and 0.72 < gy < 0.96)
            if is_hero:
                hero_idxs.append(v.index)
            else:
                body_idxs.append(v.index)
        if body_idxs: vg_col.add(body_idxs, 1.0, "REPLACE")
        if hero_idxs: vg_col.add(hero_idxs, 0.38 if args.cloth_sim else 0.55, "REPLACE")
        obj.data.update()
        ratio = max(0.004, min(0.98, body_target_tris / float(cur_tris)))
        mod_d = obj.modifiers.new("Decimate", "DECIMATE")
        mod_d.decimate_type = "COLLAPSE"
        mod_d.ratio = ratio
        mod_d.delimit = set()
        mod_d.use_collapse_triangulate = True
        if hero_idxs and body_idxs:
            mod_d.vertex_group = vg_col.name
            mod_d.invert_vertex_group = False
            mod_d.vertex_group_factor = 0.50
        bpy.ops.object.modifier_apply(modifier=mod_d.name)
        vg_post = obj.vertex_groups.get("_CollapseWt")
        if vg_post: obj.vertex_groups.remove(vg_post)
        post_tris = sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
        if post_tris > body_target_tris * 1.05:
            mod_d2 = obj.modifiers.new("DecimateClamp", "DECIMATE")
            mod_d2.decimate_type = "COLLAPSE"
            mod_d2.ratio = max(0.02, body_target_tris / float(post_tris))
            mod_d2.delimit = set()
            mod_d2.use_collapse_triangulate = True
            bpy.ops.object.modifier_apply(modifier=mod_d2.name)
            post_tris = sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons)
        print(f"[DECIM] body {cur_tris} -> {post_tris} tris", flush=True)

    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    zero_f = [f for f in bm.faces if f.calc_area() < 1e-10]
    if zero_f:
        bmesh.ops.delete(bm, geom=zero_f, context="FACES")
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.mesh.customdata_custom_splitnormals_clear()
    obj.data.validate(verbose=False, clean_customdata=True)
    for p in obj.data.polygons:
        p.use_smooth = True
    obj.data.update()

    bones, candles = fit_wax_servant_bones(obj)
    fingertips = detect_fingertips(obj) if args.add_wax_details else {}

    cloth_hi = None
    if args.cloth_sim:
        cloth_lo, cloth_hi = build_wax_servant_tailored_clothes(obj, arm_axes, is_wax_fn=is_wax_fn, target_lo_tris=3300)
        cloth_hi.hide_viewport = True
        cloth_hi.hide_render = True
        # Ensure base body carries matching UV_Pattern + cloth attributes before joining
        if "UV_Pattern" not in obj.data.uv_layers:
            obj.data.uv_layers.new(name="UV_Pattern")
        bm_b = bmesh.new()
        bm_b.from_mesh(obj.data)
        if bm_b.faces.layers.int.get("_cloth_part") is None:
            bm_b.faces.layers.int.new("_cloth_part")
        if bm_b.faces.layers.int.get("_cloth_side") is None:
            bm_b.faces.layers.int.new("_cloth_side")
        if bm_b.verts.layers.float.get("_seam_prox") is None:
            bm_b.verts.layers.float.new("_seam_prox")
        if bm_b.verts.layers.float.get("_hem_prox") is None:
            bm_b.verts.layers.float.new("_hem_prox")
        bm_b.to_mesh(obj.data)
        bm_b.free()
        obj.data.update()
        # Keep material slot alignment clean across join
        cloth_lo.data.materials.clear()
        for m in obj.data.materials:
            cloth_lo.data.materials.append(m)
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        cloth_lo.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.join()
        obj.data.update()
        print(f"[TIME] cloth_sim={time.time() - t0:.1f}s", flush=True)

    meta = None
    if args.add_wax_details:
        meta = append_re4_hero_details(obj, candles, fingertips, bones)

    bm = bmesh.new()
    bm.from_mesh(obj.data)
    nm_cnt = sum(1 for e in bm.edges if not e.is_manifold)
    bd_cnt = sum(1 for e in bm.edges if e.is_boundary)
    bm.free()
    final_tris = len(obj.data.polygons)
    print(f"[RETOPO] orig_tris={orig_tris} -> final_tris={final_tris} verts={len(obj.data.vertices)} boundary={bd_cnt} non_manifold={nm_cnt}", flush=True)
    mesh_limits = dict(final_tris=(final_tris, final_tris < 23800), boundary=(bd_cnt, bd_cnt == 0), non_manifold=(nm_cnt, nm_cnt == 0))

    # Fast 30-second cloth & eye geometry visual QA gate (skips Cycles baking!)
    if args.preview_cloth_only:
        mats = assign_four_materials(obj, bones)
        pv_colors = {
            "wax_skin": (0.56, 0.50, 0.39, 1.0),
            "corroded_iron": (0.12, 0.11, 0.10, 1.0),
            "brocade_coat": (0.20, 0.24, 0.17, 1.0),
            "worn_leather": (0.14, 0.10, 0.08, 1.0),
        }
        for m in mats:
            bsdf = m.node_tree.nodes.get("Principled BSDF")
            bsdf.inputs["Base Color"].default_value = pv_colors.get(m.name, (0.5, 0.5, 0.5, 1.0))
            bsdf.inputs["Roughness"].default_value = 0.45 if m.name == "corroded_iron" else (0.55 if m.name == "wax_skin" else 0.88)
            bsdf.inputs["Metallic"].default_value = 0.75 if m.name == "corroded_iron" else 0.0
        # Give tailored cloth-simulated skirts/flaps/cuffs a distinct olive-emerald preview slot for fast QA
        m_cl = bpy.data.materials.new("cloth_preview")
        m_cl.use_nodes = True
        m_cl.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.14, 0.30, 0.19, 1.0)
        m_cl.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.86
        cl_slot = len(obj.data.materials)
        obj.data.materials.append(m_cl)
        bm_p = bmesh.new()
        bm_p.from_mesh(obj.data)
        cp_l = bm_p.faces.layers.int.get("_cloth_part")
        if cp_l is not None:
            for f in bm_p.faces:
                if f[cp_l] > 0:
                    f.material_index = cl_slot
        bm_p.to_mesh(obj.data)
        bm_p.free()
        obj.data.update()
        if cloth_hi is not None:
            bpy.data.objects.remove(cloth_hi, do_unlink=True)
        bpy.data.objects.remove(hi, do_unlink=True)
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.export_scene.gltf(
            filepath=str(out_path),
            export_format="GLB",
            use_selection=True,
            export_yup=True,
            export_apply=True,
            export_texcoords=True,
            export_normals=True,
            export_materials="EXPORT",
            export_draco_mesh_compression_enable=False,
        )
        print(f"[PREVIEW_CLOTH] Exported {out_path} ({out_path.stat().st_size / 1024:.1f} KB, tris={final_tris})", flush=True)
        gate(args, **mesh_limits)  # after the export, so a failed preview can still be looked at
        return
    gate(args, **mesh_limits)  # before the slow bake

    textures = {
        "brocade": load_detail_tex_np(args.detail_brocade),
        "wax": load_detail_tex_np(args.detail_wax),
        "iron": load_detail_tex_np(args.detail_iron),
        "leather": load_detail_tex_np(args.detail_leather),
    }
    scene = bpy.context.scene

    if args.dual_atlas:
        mats = assign_four_materials(obj, bones)
        # Drop _micro_kind layer before creating bake proxies (keep _cloth_part/_seam_prox/_hem_prox/UV_Pattern!)
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        ml = bm.faces.layers.int.get("_micro_kind")
        if ml is not None: bm.faces.layers.int.remove(ml)
        bm.to_mesh(obj.data)
        bm.free()

        proxy_a = make_subset_proxy(obj, "_BakeObjA", {0, 1})
        proxy_b = make_subset_proxy(obj, "_BakeObjB", {2, 3})

        uv_a = unwrap_subset_atlas(proxy_a, hero_face_fn=lambda f: f.calc_center_median().z >= 1.50 and (-f.calc_center_median().y) >= 0.01, hero_scale=1.55, label="A")
        uv_b = unwrap_subset_atlas(proxy_b, hero_face_fn=None, hero_scale=1.0, label="B", keep_cloth_pattern_uv=args.cloth_sim)
        gate(args, uv_area_a=(round(uv_a, 3), uv_a < 0.85), uv_area_b=(round(uv_b, 3), uv_b < 0.85))

        copy_proxy_uvs_to_main(obj, proxy_a)
        copy_proxy_uvs_to_main(obj, proxy_b)

        obj.hide_viewport = True
        obj.hide_render = True
        alb_a, nrm_a, orm_a = bake_and_synthesize_atlas(scene, proxy_a, proxy_b, hi, hi_mat, alb_src, mr_src, args, meta, textures, "A")
        print(f"[TIME] atlas_a={time.time() - t0:.1f}s", flush=True)
        alb_b, nrm_b, orm_b = bake_and_synthesize_atlas(scene, proxy_b, proxy_a, hi, hi_mat, alb_src, mr_src, args, meta, textures, "B", cloth_hi=cloth_hi)
        print(f"[TIME] atlas_b={time.time() - t0:.1f}s", flush=True)
        obj.hide_viewport = False
        obj.hide_render = False

        wire_mat_textures(mats[0], alb_a, nrm_a, orm_a, args.normal_strength)
        wire_mat_textures(mats[1], alb_a, nrm_a, orm_a, args.normal_strength)
        wire_mat_textures(mats[2], alb_b, nrm_b, orm_b, args.normal_strength)
        wire_mat_textures(mats[3], alb_b, nrm_b, orm_b, args.normal_strength)

        bpy.data.objects.remove(proxy_a, do_unlink=True)
        bpy.data.objects.remove(proxy_b, do_unlink=True)
    else:
        proxy_s = make_subset_proxy(obj, "_BakeObjS", set(range(16)))
        unwrap_subset_atlas(proxy_s, hero_face_fn=lambda f: (f.calc_center_median().z > 1.33 and abs(f.calc_center_median().x) < 0.21), hero_scale=1.75, label="S")
        copy_proxy_uvs_to_main(obj, proxy_s)
        obj.hide_viewport = True
        obj.hide_render = True
        alb_s, nrm_s, orm_s = bake_and_synthesize_atlas(scene, proxy_s, None, hi, hi_mat, alb_src, mr_src, args, meta, textures, "S")
        obj.hide_viewport = False
        obj.hide_render = False
        wire_mat_textures(mat0, alb_s, nrm_s, orm_s, args.normal_strength)
        bpy.data.objects.remove(proxy_s, do_unlink=True)

    # Clean up temporary cloth metadata layers and secondary UV_Pattern before export
    bm_c = bmesh.new()
    bm_c.from_mesh(obj.data)
    for ln in ("_cloth_part", "_cloth_side", "_micro_kind"):
        lay = bm_c.faces.layers.int.get(ln)
        if lay is not None: bm_c.faces.layers.int.remove(lay)
    for ln in ("_seam_prox", "_hem_prox"):
        lay = bm_c.verts.layers.float.get(ln)
        if lay is not None: bm_c.verts.layers.float.remove(lay)
    bm_c.to_mesh(obj.data)
    bm_c.free()
    pat_uv = obj.data.uv_layers.get("UV_Pattern")
    if pat_uv is not None and len(obj.data.uv_layers) > 1:
        obj.data.uv_layers.remove(pat_uv)
    obj.data.update()

    if cloth_hi is not None:
        bpy.data.objects.remove(cloth_hi, do_unlink=True)
    bpy.data.objects.remove(hi, do_unlink=True)

    print(f"[CANDLES] {len(candles)} stubs:", flush=True)
    for c in candles:
        print(f"  {c['name']:14s} bone={c['bone']:6s} pos={c['pos']} offset={c['offset']} wick_tip={c.get('wick_tip')}", flush=True)

    arm = build_armature(f"{args.enemy}_arm", bones)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    try:
        bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    except RuntimeError as e:
        print(f"[WEIGHTS] ARMATURE_AUTO failed: {e}", flush=True)
        obj.parent = arm
        mod = obj.modifiers.new("Armature", "ARMATURE")
        mod.object = arm

    residual = verify_and_fix_weights(obj, bones)
    gate(args, fixed_residual=(residual, residual == 0))
    print(f"[TIME] rigging={time.time() - t0:.1f}s", flush=True)

    bpy.ops.object.select_all(action="DESELECT")
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    for eb in arm.data.edit_bones:
        eb.use_connect = False
        eb.tail = eb.head + Vector((0.0, 0.0, 0.08))
        eb.roll = 0.0
    bpy.ops.object.mode_set(mode="OBJECT")

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm

    if args.image_format == "WEBP":
        quals = (76, 70, 64) if args.dual_atlas else (82, 76, 70, 64)
    else:
        quals = (78, 70, 62, 54)
    final_q = quals[0]
    for q in quals:
        final_q = q
        kw = dict(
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
            export_image_format=args.image_format,
            export_image_quality=q,
            export_draco_mesh_compression_enable=False,
        )
        if args.image_format == "WEBP":
            kw["export_image_webp_fallback"] = False
        bpy.ops.export_scene.gltf(**kw)
        sz_mb = out_path.stat().st_size / (1024 * 1024)
        print(f"[EXPORT] fmt={args.image_format} q={q} -> {out_path.name} ({sz_mb:.2f} MB)", flush=True)
        if sz_mb <= args.max_raw_mb:
            break
    print(f"[TIME] export={time.time() - t0:.1f}s", flush=True)

    if args.stats_json:
        stats = {
            "enemy": args.enemy,
            "input": str(in_path),
            "out": str(out_path),
            "orig_tris": orig_tris,
            "final_tris": final_tris,
            "verts": len(obj.data.vertices),
            "boundary_edges": bd_cnt,
            "non_manifold_edges": nm_cnt,
            "size_mb": round(out_path.stat().st_size / (1024 * 1024), 3),
            "image_format": args.image_format,
            "quality": final_q,
            "dual_atlas": args.dual_atlas,
            "cloth_sim": args.cloth_sim,
            "tex_size": args.tex_size,
            "orm_size": args.orm_size,
            "normal_strength": args.normal_strength,
            "micro": {k: len(v) for k, v in (meta or {}).items()},
            "bones": {k: list(v) for k, v in bones.items()},
            "candles": candles,
        }
        Path(args.stats_json).write_text(json.dumps(stats, indent=2))
        print(f"[STATS] Wrote {args.stats_json}", flush=True)


if __name__ == "__main__":
    main()
