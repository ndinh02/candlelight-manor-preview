#!/usr/bin/env python3
"""
Candlelight Manor — Post-build texture optimizer for dist/textures/.

Optimizes ONLY the copied build textures inside dist/textures/ (raw source
textures/ remain untouched in git) and rewrites dist/textures/material_manifest.json
so vite preview / static hosts serve the optimized files with zero 404s.

Encoding choices (measured against source maps):
  - albedo    : full res, RGB WebP q=82 (parlor_oil_portrait q=90)
  - normal    : full res, RGB JPEG 4:4:4 (subsampling=0) q=84
                (avoids WebP/JPEG 4:2:0 chroma bleeding that doubles angular error)
  - ao        : half res, grayscale WebP q=84
  - roughness : half res, grayscale WebP q=84
  - height    : USED_HEIGHTS only, half res, grayscale WebP q=88

Requires Python 3 + Pillow (with libwebp). Zero other dependencies.
"""

from __future__ import annotations

import argparse
from concurrent.futures import ProcessPoolExecutor
import json
import os
from pathlib import Path
import sys

from PIL import Image, ImageFile, features

# Allow Pillow's libjpeg encoder to optimize large 1024px progressive/Huffman tables cleanly.
ImageFile.MAXBLOCK = 16 * 1024 * 1024

USED_HEIGHTS = {
    "patinated_antique_brass_height",
    "patinated_dark_bronze_height",
    "baroque_ormolu_texture_height",
    "melted_beeswax_texture_height",
}

BUCKETS = ("albedo", "normal", "ao", "roughness", "height")
SOURCE_EXTS = {".jpg", ".jpeg", ".png", ".webp"}


def _optimize_one(task: tuple[str, str]) -> tuple[str, str, str, int, int]:
    bucket, src_str = task
    src = Path(src_str)
    orig_bytes = src.stat().st_size

    with Image.open(src) as raw:
        if bucket == "albedo":
            im = raw.convert("RGB")
            dst = src.with_suffix(".webp")
            q = 90 if src.stem == "parlor_oil_portrait" else 82
            im.save(dst, "WEBP", quality=q, method=5)
        elif bucket == "normal":
            im = raw.convert("RGB")
            dst = src.with_suffix(".jpg")
            im.save(dst, "JPEG", quality=84, subsampling=0, optimize=True)
        elif bucket in ("ao", "roughness", "height"):
            im = raw.convert("L")
            new_w = max(1, im.width // 2)
            new_h = max(1, im.height // 2)
            if (new_w, new_h) != im.size:
                im = im.resize((new_w, new_h), Image.Resampling.LANCZOS)
            dst = src.with_suffix(".webp")
            q = 88 if bucket == "height" else 84
            im.save(dst, "WEBP", quality=q, method=5)
        else:
            return bucket, src.name, src.name, orig_bytes, orig_bytes

    new_bytes = dst.stat().st_size
    if dst.resolve() != src.resolve() and src.exists():
        src.unlink()
    return bucket, src.name, dst.name, orig_bytes, new_bytes


def _rewrite_manifest(manifest_path: Path, mapping: dict[tuple[str, str], str]) -> None:
    if not manifest_path.is_file():
        return
    data = json.loads(manifest_path.read_text(encoding="utf-8"))
    materials = data.get("materials", {})
    for mat_entry in materials.values():
        if not isinstance(mat_entry, dict):
            continue
        for bucket in BUCKETS:
            rel = mat_entry.get(bucket)
            if not isinstance(rel, str):
                continue
            name = Path(rel).name
            if (bucket, name) in mapping:
                mat_entry[bucket] = f"textures/{bucket}/{mapping[(bucket, name)]}"
            elif bucket == "height":
                # Drop unshipped height references from the dist manifest.
                mat_entry.pop("height", None)
    manifest_path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")


def optimize_dist_textures(tex_dir: Path) -> int:
    if not tex_dir.is_dir():
        print(f"[optimize_dist_textures] ERROR: directory not found: {tex_dir}", file=sys.stderr)
        return 1
    if not features.check("webp"):
        print("[optimize_dist_textures] ERROR: Pillow build lacks WebP support", file=sys.stderr)
        return 1

    # Guard against running directly on the raw source textures directory by mistake.
    parts = tex_dir.resolve().parts
    if "dist" not in parts:
        print(
            f"[optimize_dist_textures] REFUSING to mutate non-dist directory: {tex_dir}",
            file=sys.stderr,
        )
        return 2

    tasks: list[tuple[str, str]] = []
    removed_heights = 0
    removed_bytes = 0
    for bucket in BUCKETS:
        bdir = tex_dir / bucket
        if not bdir.is_dir():
            continue
        for f in sorted(bdir.iterdir()):
            if not f.is_file() or f.suffix.lower() not in SOURCE_EXTS:
                continue
            if bucket == "height" and f.stem not in USED_HEIGHTS:
                removed_bytes += f.stat().st_size
                f.unlink()
                removed_heights += 1
                continue
            tasks.append((bucket, str(f)))

    if not tasks:
        print(f"[optimize_dist_textures] No textures found under {tex_dir}")
        return 0

    workers = min(8, max(1, os.cpu_count() or 1), len(tasks))
    results: list[tuple[str, str, str, int, int]] = []
    with ProcessPoolExecutor(max_workers=workers) as pool:
        for res in pool.map(_optimize_one, tasks):
            results.append(res)

    mapping: dict[tuple[str, str], str] = {}
    totals: dict[str, list[int]] = {b: [0, 0] for b in BUCKETS}
    for bucket, old_name, new_name, orig_b, new_b in results:
        mapping[(bucket, old_name)] = new_name
        totals[bucket][0] += orig_b
        totals[bucket][1] += new_b

    _rewrite_manifest(tex_dir / "material_manifest.json", mapping)

    orig_all = sum(v[0] for v in totals.values()) + removed_bytes
    new_all = sum(v[1] for v in totals.values())
    print(f"[optimize_dist_textures] Optimized {len(results)} textures in {tex_dir} ({workers} workers):")
    for bucket in BUCKETS:
        o, n = totals[bucket]
        if o or n:
            pct = (1.0 - n / o) * 100.0 if o else 0.0
            print(f"  {bucket:<10s}: {o / (1024 * 1024):5.2f} MB -> {n / (1024 * 1024):5.2f} MB (-{pct:.1f}%)")
    if removed_heights:
        print(f"  height(rm): {removed_heights} unused file(s), -{removed_bytes / (1024 * 1024):.2f} MB")
    pct_all = (1.0 - new_all / orig_all) * 100.0 if orig_all else 0.0
    print(f"  TOTAL     : {orig_all / (1024 * 1024):5.2f} MB -> {new_all / (1024 * 1024):5.2f} MB (-{pct_all:.1f}%)")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Optimize copied textures in dist/textures/.")
    parser.add_argument("tex_dir", nargs="?", default="dist/textures", help="Path to dist/textures")
    args = parser.parse_args()
    return optimize_dist_textures(Path(args.tex_dir))


if __name__ == "__main__":
    raise SystemExit(main())
