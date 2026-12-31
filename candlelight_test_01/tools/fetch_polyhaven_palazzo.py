#!/usr/bin/env python3
"""
Fetches verified Poly Haven CC0 photogrammetry models and PBR surfaces using
threejs-skills/threejs-photogrammetry/scripts/fetch_scan.py, optimizes them
via Blender 4.0 into Candlelight Manor's assets/models/props/ and textures/,
and writes complete CC0 attribution into assets/PROVENANCE.md.
"""
import hashlib
import io
import json
import os
import shutil
import struct
import subprocess
import sys
from pathlib import Path
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
FETCH_SCAN = ROOT / "engine/node_modules/threejs-skills/skills/threejs-photogrammetry/scripts/fetch_scan.py"
CONVERT_PY = ROOT / "tools/blender_convert_polyhaven.py"
WIRE_AO = ROOT / "tools/wire_glb_ao.mjs"
PROPS_OUT = ROOT / "assets/models/props"
TEX_OUT = ROOT / "textures"
SCRATCH = Path(os.environ.get("MANOR_SCRATCH", ROOT / ".scratch")) / "polyhaven_raw"
SCRATCH.mkdir(parents=True, exist_ok=True)
PROPS_OUT.mkdir(parents=True, exist_ok=True)


def find_blender():
    for b in (os.environ.get("BLENDER"), shutil.which("blender"), "/Applications/Blender.app/Contents/MacOS/Blender"):
        if b and Path(b).exists():
            return b
    sys.exit("Blender not found: set BLENDER to its executable")


# (asset_id, out_file, max_tris, extra_blender_args)
MODELS = [
    ("ClassicConsole_01", "ph_classic_console.glb", 6500, []),
    ("GothicCommode_01", "ph_gothic_commode.glb", 6500, []),
    ("ArmChair_01", "ph_armchair.glb", 6500, []),
    ("brass_candleholders", "ph_brass_candleholders.glb", 5500, [
        "--keep-objects", "brass_candleholder_01",
        "--strip-materials", "brass_candleholders_flame",
    ]),
    ("brass_goblets", "ph_brass_goblets.glb", 4500, []),
    ("antique_ceramic_vase_01", "ph_antique_vase.glb", 4500, []),
    ("book_encyclopedia_set_01", "ph_book_set.glb", 4500, []),
]

SURFACES = [
    ("damaged_plaster", "aged_stucco_rubble", (0.76, 0.72, 0.66)),
    ("diagonal_parquet", "aged_hardwood_planks", (0.64, 0.56, 0.48)),
    ("brown_leather", "tufted_oxblood_leather", (0.62, 0.24, 0.22)),
]


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 16), b""):
            h.update(chunk)
    return h.hexdigest()


def recompress_glb_jpegs(glb_path: Path, quality: int = 74, max_kb: int = 180):
    data = glb_path.read_bytes()
    magic, version, total = struct.unpack_from("<4sII", data, 0)
    if magic != b"glTF" or version != 2 or total != len(data):
        raise ValueError(f"Invalid GLB header in {glb_path}")
    json_len, json_type = struct.unpack_from("<II", data, 12)
    if json_type != 0x4E4F534A:
        raise ValueError(f"Expected JSON chunk in {glb_path}")
    doc = json.loads(data[20:20 + json_len].decode("utf-8"))
    bin_off = 20 + json_len
    bin_len, bin_type = struct.unpack_from("<II", data, bin_off)
    if bin_type != 0x004E4942:
        raise ValueError(f"Expected BIN chunk in {glb_path}")
    bin_data = data[bin_off + 8:bin_off + 8 + bin_len]

    jpeg_bvs = {
        im["bufferView"]
        for im in doc.get("images", [])
        if "bufferView" in im and im.get("mimeType") == "image/jpeg"
    }
    threshold = max_kb * 1024
    new_bin = bytearray()
    saved_bytes = 0
    recompressed = 0

    for idx, bv in enumerate(doc.get("bufferViews", [])):
        if bv.get("buffer", 0) != 0:
            continue
        off = bv.get("byteOffset", 0)
        length = bv["byteLength"]
        raw = bin_data[off:off + length]
        if idx in jpeg_bvs and length > threshold:
            with Image.open(io.BytesIO(raw)) as im:
                buf = io.BytesIO()
                im.convert("RGB").save(buf, format="JPEG", quality=quality, optimize=True)
                cand = buf.getvalue()
            if len(cand) < length:
                saved_bytes += length - len(cand)
                raw = cand
                recompressed += 1
        while len(new_bin) % 4 != 0:
            new_bin.append(0)
        bv["byteOffset"] = len(new_bin)
        bv["byteLength"] = len(raw)
        new_bin.extend(raw)

    if recompressed == 0:
        return
    while len(new_bin) % 4 != 0:
        new_bin.append(0)
    doc["buffers"][0]["byteLength"] = len(new_bin)
    json_bytes = json.dumps(doc, separators=(",", ":")).encode("utf-8")
    while len(json_bytes) % 4 != 0:
        json_bytes += b" "

    total_len = 12 + 8 + len(json_bytes) + 8 + len(new_bin)
    out = bytearray()
    out.extend(struct.pack("<4sII", b"glTF", 2, total_len))
    out.extend(struct.pack("<II", len(json_bytes), 0x4E4F534A))
    out.extend(json_bytes)
    out.extend(struct.pack("<II", len(new_bin), 0x004E4942))
    out.extend(new_bin)
    glb_path.write_bytes(out)
    print(f"[JPEG] {glb_path.name}: recompressed {recompressed} map(s), saved {saved_bytes / 1024:.1f} KB -> {len(out) / 1024:.1f} KB")


def run_fetch(asset_id: str, dst: Path):
    if (dst / "scan.json").exists():
        print(f"[CACHE] {asset_id} already staged at {dst}")
        return
    if asset_id == asset_id.lower():
        cmd = [sys.executable, str(FETCH_SCAN), asset_id, str(dst), "--size", "1k"]
        print(f"[FETCH via fetch_scan.py] {asset_id} ...")
        subprocess.run(cmd, check=True)
        return
    # Legacy Poly Haven IDs (e.g. ClassicConsole_01) are case-sensitive on api.polyhaven.com;
    # reuse fetch_scan.py's own validated request/select/metadata/checksum functions.
    import importlib.util
    spec = importlib.util.spec_from_file_location("fetch_scan", str(FETCH_SCAN))
    fs_mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(fs_mod)
    print(f"[FETCH via fetch_scan helpers] {asset_id} ...")
    info = fs_mod.metadata("info", asset_id)
    kind = {1: "surface", 2: "model"}.get(info["type"])
    chosen = fs_mod.select(fs_mod.metadata("files", asset_id), kind, "1k", False)
    dst.mkdir(parents=True, exist_ok=True)
    record = {"asset": asset_id, "name": info["name"], "source": f"https://polyhaven.com/a/{asset_id}", "license": "CC0", "kind": kind, "variant": "1k", "files": []}
    for role, rel, item in chosen:
        target = dst / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        with fs_mod.request(item["url"]) as src, target.open("wb") as out:
            out.write(src.read())
        record["files"].append({"role": role, "path": rel, "sha256": fs_mod.checksum(target)})
    (dst / "scan.json").write_text(json.dumps(record, indent=2) + "\n")


def tint_rgb(img: Image.Image, tint):
    r, g, b = img.convert("RGB").split()
    r = r.point(lambda x: min(255, int(x * tint[0])))
    g = g.point(lambda x: min(255, int(x * tint[1])))
    b = b.point(lambda x: min(255, int(x * tint[2])))
    return Image.merge("RGB", (r, g, b))


def unpack_surface(asset_id: str, out_name: str, tint, dst: Path):
    diff_candidates = list(dst.glob("*diff*.jpg")) + list(dst.glob("*Diffuse*.jpg")) + list(dst.glob("*diff*.png"))
    nrm_candidates = list(dst.glob("*nor_gl*.jpg")) + list(dst.glob("*nor_gl*.png"))
    arm_candidates = list(dst.glob("*arm*.jpg")) + list(dst.glob("*arm*.png"))
    if not (diff_candidates and nrm_candidates and arm_candidates):
        raise RuntimeError(f"Missing PBR maps for {asset_id} in {dst}: {list(dst.iterdir())}")

    diff = Image.open(diff_candidates[0]).convert("RGB").resize((1024, 1024), Image.LANCZOS)
    nrm = Image.open(nrm_candidates[0]).convert("RGB").resize((1024, 1024), Image.LANCZOS)
    arm = Image.open(arm_candidates[0]).convert("RGB").resize((1024, 1024), Image.LANCZOS)
    ao_ch, rough_ch, _metal_ch = arm.split()

    alb_out = TEX_OUT / "albedo" / f"{out_name}.png"
    nrm_out = TEX_OUT / "normal" / f"{out_name}_normal.png"
    ao_out = TEX_OUT / "ao" / f"{out_name}_ao.png"
    rgh_out = TEX_OUT / "roughness" / f"{out_name}_roughness.png"
    for p in (alb_out, nrm_out, ao_out, rgh_out):
        p.parent.mkdir(parents=True, exist_ok=True)

    tint_rgb(diff, tint).save(alb_out, optimize=True)
    nrm.save(nrm_out, optimize=True)
    ao_ch.save(ao_out, optimize=True)
    rough_ch.save(rgh_out, optimize=True)
    print(f"[SURF] {asset_id} -> textures/*/{out_name}.png (1024x1024)")


def main():
    provenance = [
        "# Candlelight Manor — Photogrammetry Asset Provenance",
        "",
        "All third-party scans below were fetched offline via `threejs-skills/threejs-photogrammetry/scripts/fetch_scan.py` from **Poly Haven** under **CC0 1.0 Universal** (public domain dedication; no runtime network dependency).",
        "",
        "## 3D Models (`assets/models/props/`)",
        "",
        "| Game GLB | Poly Haven ID | License | SHA256 (GLB) | Notes |",
        "| --- | --- | --- | --- | --- |",
    ]

    blender = find_blender()
    blender_env = {**os.environ, "PATH": "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"}
    blender_env.pop("PYENV_VERSION", None)

    glbs_to_ao = []
    for asset_id, out_file, max_tris, extra_args in MODELS:
        stage_dir = SCRATCH / "models" / asset_id
        run_fetch(asset_id, stage_dir)
        model_gltf = stage_dir / "model.gltf"
        if not model_gltf.exists():
            matches = sorted(stage_dir.glob("*.gltf")) + sorted(stage_dir.glob("*.glb"))
            if not matches:
                raise RuntimeError(f"No .gltf/.glb found for {asset_id} in {stage_dir}")
            model_gltf = matches[0]
        out_glb = PROPS_OUT / out_file
        subprocess.run([
            blender, "-b", "--factory-startup", "-t", "2", "--python-exit-code", "1",
            "-P", str(CONVERT_PY), "--", str(model_gltf), str(out_glb), str(max_tris), *extra_args,
        ], check=True, env=blender_env)
        recompress_glb_jpegs(out_glb, quality=74, max_kb=180)
        glbs_to_ao.append(str(out_glb))

    subprocess.run(["node", str(WIRE_AO), *glbs_to_ao], check=True)
    for asset_id, out_file, max_tris, extra_args in MODELS:
        out_glb = PROPS_OUT / out_file
        note = f"Centered, grounded Y=0, <= {max_tris} tris, 1K JPEG PBR"
        if extra_args:
            note += f" ({' '.join(extra_args)})"
        provenance.append(f"| `{out_file}` | [{asset_id}](https://polyhaven.com/a/{asset_id}) | CC0 1.0 | `{sha256_file(out_glb)[:16]}…` | {note} |")

    provenance.extend([
        "",
        "## PBR Surfaces (`textures/`)",
        "",
        "| Texture Slot | Poly Haven ID | License | Modifications |",
        "| --- | --- | --- | --- |",
    ])
    for asset_id, out_name, tint in SURFACES:
        stage_dir = SCRATCH / "surfaces" / asset_id
        run_fetch(asset_id, stage_dir)
        unpack_surface(asset_id, out_name, tint, stage_dir)
        provenance.append(f"| `{out_name}` | [{asset_id}](https://polyhaven.com/a/{asset_id}) | CC0 1.0 | 1024×1024 PNG, tint `{tint}`, unpacked ARM → AO/Roughness |")

    (ROOT / "assets/PROVENANCE.md").write_text("\n".join(provenance) + "\n")
    print("[DONE] Poly Haven CC0 models, surfaces, and PROVENANCE.md ready.")


if __name__ == "__main__":
    main()
