#!/usr/bin/env python3
"""Review one GLB: render it in a neutral studio, put it beside its reference sheet, and check what can be measured.

  python3 review_asset.py <model.glb> --kind enemy|hand|prop [--sheet ref.jpg] [--out dir] [--allow check=reason ...]

Writes compare.jpg (sheet on top, renders below), one PNG per view and review.json. Every check is pass, fail, allowed or
not measured. Exit 1 if a check failed. The likeness check is never passed here: someone has to look at compare.jpg.
Needs Blender ($BLENDER, PATH or /Applications), Pillow, and `npm ci` in engine/ for meshopt files.
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageDraw

TOOLS = Path(__file__).resolve().parent
MIN_TEXTURE = {"enemy": 1024, "hand": 1024, "prop": 512}


def find_blender():
    for b in (os.environ.get("BLENDER"), shutil.which("blender"), "/Applications/Blender.app/Contents/MacOS/Blender"):
        if b and Path(b).exists():
            return b
    sys.exit("Blender not found: set BLENDER to its executable")


def compare(sheet, views, out, width=1800):
    rows = []
    if sheet:
        im = Image.open(sheet).convert("RGB")
        rows.append(im.resize((width, round(im.height * width / im.width))))
    cols = 5
    w = width // cols
    for i in range(0, len(views), cols):
        row = Image.new("RGB", (width, w), (90, 90, 90))
        for k, v in enumerate(views[i:i + cols]):
            im = Image.open(v).convert("RGB").resize((w, w))
            ImageDraw.Draw(im).text((8, 8), v.stem, fill="white")
            row.paste(im, (k * w, 0))
        rows.append(row)
    page = Image.new("RGB", (width, sum(r.height for r in rows)))
    y = 0
    for r in rows:
        page.paste(r, (0, y))
        y += r.height
    page.save(out, quality=88)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("glb", type=Path)
    p.add_argument("--kind", choices=MIN_TEXTURE, required=True)
    p.add_argument("--sheet", type=Path, help="reference sheet the model is meant to match")
    p.add_argument("--out", type=Path)
    p.add_argument("--size", type=int, default=640)
    p.add_argument("--allow", action="append", default=[], metavar="CHECK=REASON", help="accept a failing check, with the reason on record")
    a = p.parse_args()
    scratch = Path(os.environ.get("MANOR_SCRATCH", TOOLS.parent / ".scratch"))
    out = (a.out or scratch / "review" / a.glb.stem).resolve()
    allow = dict(x.split("=", 1) if "=" in x else sys.exit(f"--allow {x}: give a reason, as in {x}=why") for x in a.allow)
    if a.sheet and not a.sheet.exists():
        sys.exit(f"no such sheet: {a.sheet}")
    out.mkdir(parents=True, exist_ok=True)
    for old in [*out.glob("*.png"), out / "metrics.json", out / "review.json", out / "compare.jpg"]:
        old.unlink(missing_ok=True)

    plain = out / "plain.glb"
    subprocess.run(["node", TOOLS / "decode_meshopt_glb.mjs", a.glb, plain], check=True)
    r = subprocess.run([find_blender(), "-b", "--factory-startup", "--python-exit-code", "1", "-P", TOOLS / "blender_asset_review.py",
                        "--", plain, out, a.kind, str(a.size)], capture_output=True, text=True)
    plain.unlink()
    if r.returncode or not (out / "metrics.json").exists():
        sys.exit(f"Blender failed ({r.returncode}):\n{(r.stdout + r.stderr)[-3000:]}")
    m = json.loads((out / "metrics.json").read_text())
    views = sorted(out.glob("*.png"), key=lambda v: (v.stem.startswith("clay"), v.stat().st_mtime))
    compare(a.sheet, views, out / "compare.jpg")

    raw = a.glb.read_bytes()
    gltf = json.loads(raw[20:20 + int.from_bytes(raw[12:16], "little")])
    checks = []

    def check(name, ok, detail):
        state = "not measured" if ok is None else "pass" if ok else "allowed" if name in allow else "fail"
        checks.append(dict(check=name, state=state, detail=detail, **({"reason": allow[name]} if state == "allowed" else {})))

    loose = [g for g in m["floating"] if not g["buried"]]
    hidden = [g for g in m["floating"] if g["buried"]]
    check("floating", not loose, loose or "every piece touches the body")
    check("buried", not hidden, hidden or "no piece hidden under the surface")
    check("zero_area", m["zero_area_faces"] == 0, m["zero_area_faces"])
    check("non_manifold", m["non_manifold_edges"] == 0, m["non_manifold_edges"])
    check("open_edges", m["boundary_edges"] == 0 if a.kind == "enemy" else None, m["boundary_edges"])
    bare = [n for n, v in m["materials"].items() if not v["image"]]
    check("untextured", not bare, bare)
    odd = {n: v["size"] for n, v in m["materials"].items() if v["image"] and (min(v["size"]) < MIN_TEXTURE[a.kind] or any(s & (s - 1) for s in v["size"]))}
    check("texture_size", not odd, odd or f"all at least {MIN_TEXTURE[a.kind]} px and a power of two")
    packed = {k: v for k, v in m["atlases"].items() if v["outside_pct"] < 1}
    check("uv_overlap", all(v["overlap_pct"] <= 0.5 for v in packed.values()) if packed else None, packed or "tiling UVs: nothing can be baked per part")
    sheen = {x["name"]: s["sheenColorFactor"] for x in gltf.get("materials", []) if (s := x.get("extensions", {}).get("KHR_materials_sheen")) and max(s.get("sheenColorFactor", [0])) > 0.5}
    check("sheen", not sheen, sheen or "none above 0.5")
    check("likeness", None, "look at compare.jpg" if a.sheet else "no --sheet given: nothing to compare with")

    (out / "review.json").write_text(json.dumps(dict(model=str(a.glb), kind=a.kind, sheet=str(a.sheet) if a.sheet else None, checks=checks, metrics=m), indent=1))
    for c in checks:
        print(f"{c['state'].upper():13}{c['check']:14}{json.dumps(c['detail'])}{'  (' + c['reason'] + ')' if 'reason' in c else ''}")
    print(f"look at {out / 'compare.jpg'}")
    sys.exit(any(c["state"] == "fail" for c in checks))


if __name__ == "__main__":
    main()
