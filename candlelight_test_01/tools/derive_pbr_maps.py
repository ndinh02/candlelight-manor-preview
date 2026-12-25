#!/usr/bin/env python3
"""
Candlelight Manor — PBR Material Map Derivation Pipeline
Derives tileable Height, OpenGL Tangent-Space Normal (+Y), Calibrated Roughness,
and Multi-Scale Cavity Ambient Occlusion maps from flat-lit Banana albedo maps.
Uses Pillow's C-accelerated filters + per-material physical BRDF roughness ranges.
"""

import json
import math
import os
from pathlib import Path
from PIL import Image, ImageChops, ImageEnhance, ImageFilter, ImageOps

BASE_DIR = Path(__file__).resolve().parent.parent
TEX_DIR = BASE_DIR / "textures"
ALBEDO_DIR = TEX_DIR / "albedo"

# Physically calibrated material profiles for GLSL Cook-Torrance GGX BRDF.
# Dielectric metallic rule (bible/03_tech_and_asset_pipeline.md §3.1):
# keep metallic = 0.0 for plaster, stucco, wood, stone, leather, and woven fabric
# unless explicitly masked in a packed ORM metalness channel for genuine gold leaf/foil.
MATERIAL_PROFILES = {
    "diamond_stone_floor": {
        "normal_strength": 2.8,
        "roughness_range": (0.16, 0.78),  # Polished tile faces vs dusty mortar seams
        "metallic": 0.0,
        "ior": 1.54,
        "ao_strength": 0.65,
        "invert_rough_from_height": True,  # Higher tile faces = smoother; recessed grout = rougher
        "tile_meters": (2.2, 2.2),
        "notes": "Aged palazzo basalt & limestone diamond tiles; drives elongated chandelier specular streaks."
    },
    "baroque_fresco_wall": {
        "normal_strength": 2.4,
        "roughness_range": (0.70, 0.95),  # Matte lime stucco & weathered fresco
        "metallic": 0.0,
        "ior": 1.48,
        "ao_strength": 0.72,
        "invert_rough_from_height": True,
        "tile_meters": (3.2, 4.6),
        "notes": "Weathered Venetian plaster fresco; high diffuse albedo for warm multi-bounce GI."
    },
    "dark_walnut_boiserie": {
        "normal_strength": 3.4,
        "roughness_range": (0.26, 0.58),  # Hand-waxed carved walnut with crisp molding edge sheen
        "metallic": 0.0,
        "ior": 1.52,
        "ao_strength": 0.78,
        "invert_rough_from_height": True,
        "tile_meters": (2.4, 3.65),
        "notes": "Carved Victorian walnut wainscoting & stiles; catches grazing candlelight along bevels."
    },
    "antique_bookshelf_spines": {
        "normal_strength": 3.8,
        "roughness_range": (0.34, 0.76),  # Burnished calfskin & gold-tooled bands vs deep shelf recesses
        "metallic": 0.0,
        "ior": 1.50,
        "ao_strength": 0.85,
        "invert_rough_from_height": True,
        "tile_meters": (1.6, 1.4),
        "notes": "Tightly packed Victorian leather-bound volumes on dark mahogany shelves."
    },
    "persian_rug_crimson": {
        "normal_strength": 2.0,
        "roughness_range": (0.84, 0.97),  # Matte hand-knotted wool pile
        "metallic": 0.0,
        "ior": 1.45,
        "ao_strength": 0.55,
        "invert_rough_from_height": False,
        "tile_meters": (3.6, 3.6),
        "notes": "Woven crimson/navy Persian wool carpet; absorbs direct glare and bounces warm red-amber GI."
    },
    "aged_hardwood_planks": {
        "normal_strength": 2.6,
        "roughness_range": (0.20, 0.58),  # Waxed oak planks reflecting hearth fire vs rough dark seams
        "metallic": 0.0,
        "ior": 1.52,
        "ao_strength": 0.65,
        "invert_rough_from_height": True,
        "tile_meters": (2.0, 2.0),
        "notes": "Wide tongue-and-groove antique oak/walnut floorboards."
    },
    "patinated_antique_brass": {
        "normal_strength": 1.5,
        "roughness_range": (0.16, 0.44),  # Burnished cast brass vs dark umber oxidation pockets
        "metallic": 0.92,
        "ior": 1.0,
        "ao_strength": 0.42,
        "invert_rough_from_height": True,
        "tile_meters": (0.5, 0.5),
        "notes": "Hand-rubbed antique cast brass for 6-arm chandelier, banker lamp, and baroque hardware."
    },
    "parlor_oil_portrait": {
        "normal_strength": 0.85,
        "roughness_range": (0.28, 0.50),  # Oil varnish sheen over subtle canvas impasto
        "metallic": 0.0,
        "ior": 1.53,
        "ao_strength": 0.25,
        "invert_rough_from_height": True,
        "tile_meters": (0.95, 1.25),
        "notes": "De-warped archival extraction of parlor portrait canvas with subtle oil brushwork normal."
    },
    "melted_beeswax_texture": {
        "normal_strength": 3.4,
        "roughness_range": (0.38, 0.72),  # Waxy semi-matte surface with smoother freshly-melted drip tips
        "metallic": 0.0,
        "ior": 1.44,
        "ao_strength": 0.60,
        "invert_rough_from_height": True,
        "tile_meters": (0.09, 0.14),
        "notes": "Aged rough beeswax with frozen vertical drip rivulets; paired with physical SSS transmission."
    },
    "baroque_ormolu_texture": {
        "normal_strength": 3.8,
        "roughness_range": (0.16, 0.64),  # Burnished raised gold rims (0.16) vs oxidized bronze crevices (0.64)
        "metallic": 0.90,
        "ior": 1.0,
        "ao_strength": 0.82,
        "invert_rough_from_height": True,
        "tile_meters": (0.24, 0.24),
        "notes": "Chased gilded baroque bronze/ormolu relief; catches molten fire-orange rim speculars."
    },
    "fresco_vault_ceiling": {
        "normal_strength": 2.6,
        "roughness_range": (0.68, 0.94),  # Matte weathered fresco stucco with faint gilded cartouche sheen
        "metallic": 0.0,
        "ior": 1.48,
        "ao_strength": 0.72,
        "invert_rough_from_height": True,
        "tile_meters": (4.0, 4.0),
        "notes": "Weathered Italian baroque vaulted ceiling frescoes illuminated exclusively by multi-bounce GI."
    },
    "aged_stucco_rubble": {
        "normal_strength": 4.0,
        "roughness_range": (0.76, 0.98),  # Dry powdery dust & fractured plaster chunks along floor borders
        "metallic": 0.0,
        "ior": 1.50,
        "ao_strength": 0.85,
        "invert_rough_from_height": False,
        "tile_meters": (1.8, 1.8),
        "notes": "Dusty palazzo perimeter debris blending over the diamond stone floor edges."
    },
    "carved_limestone_ashlar": {
        "normal_strength": 2.4,
        "roughness_range": (0.62, 0.90),
        "metallic": 0.0,
        "ior": 1.52,
        "ao_strength": 0.65,
        "invert_rough_from_height": True,
        "tile_meters": (1.6, 1.6),
        "notes": "Pale cream-ivory carved Tudor limestone for fireplace surround, pedestal, and urn."
    },
    "tufted_oxblood_leather": {
        "normal_strength": 3.0,
        "roughness_range": (0.28, 0.56),
        "metallic": 0.0,
        "ior": 1.48,
        "ao_strength": 0.72,
        "invert_rough_from_height": True,
        "tile_meters": (0.75, 0.75),
        "notes": "Vintage deep oxblood-chestnut diamond-tufted leather upholstery."
    },
    "champagne_velvet_fabric": {
        "normal_strength": 1.4,
        "roughness_range": (0.78, 0.96),
        "metallic": 0.0,
        "ior": 1.42,
        "ao_strength": 0.48,
        "invert_rough_from_height": False,
        "tile_meters": (1.2, 1.2),
        "notes": "Heavy champagne-ivory silk velvet drapery with soft nap sheen."
    },
    "patinated_dark_bronze": {
        "normal_strength": 2.2,
        "roughness_range": (0.22, 0.58),
        "metallic": 0.88,
        "ior": 1.0,
        "ao_strength": 0.68,
        "invert_rough_from_height": True,
        "tile_meters": (0.6, 0.6),
        "notes": "Antique patinated dark bronze sculpture metal for leaping hare statue."
    },
    "vintage_damask_green": {
        "normal_strength": 2.0,
        "roughness_range": (0.64, 0.90),
        "metallic": 0.0,
        "ior": 1.46,
        "ao_strength": 0.55,
        "invert_rough_from_height": True,
        "tile_meters": (1.4, 1.4),
        "notes": "Low-key vintage muted sage-hunter green and antique gold woven Victorian damask."
    },
    "kentia_palm_frond": {
        "normal_strength": 2.2,
        "roughness_range": (0.36, 0.64),
        "metallic": 0.0,
        "ior": 1.45,
        "ao_strength": 0.50,
        "invert_rough_from_height": True,
        "tile_meters": (0.8, 0.8),
        "notes": "Botanical Kentia palm frond surface with fine parallel leaf veins."
    },
}


def clamp_u8(v: float) -> int:
    return 0 if v < 0 else (255 if v > 255 else int(v + 0.5))


def build_height_map(albedo: Image.Image) -> Image.Image:
    gray = albedo.convert("L")
    # Multi-scale high-pass + tonal luminance blend so large lighting variations don't skew relief
    low_freq = gray.filter(ImageFilter.GaussianBlur(radius=18))
    mid_freq = gray.filter(ImageFilter.GaussianBlur(radius=4))
    detail = ImageChops.add(ImageChops.subtract(gray, low_freq, scale=1.0, offset=128),
                            ImageChops.subtract(mid_freq, low_freq, scale=1.5, offset=128),
                            scale=2.0, offset=0)
    blended = Image.blend(gray, detail, 0.55)
    return ImageOps.autocontrast(blended, cutoff=1)


def build_normal_map(height: Image.Image, strength: float) -> Image.Image:
    # Fast C-backed Scharr gradient via Pillow ImageFilter.Kernel, then normalized in pure Python on 1024px
    w, h = height.size
    # Use float buffers via Pillow's tobytes
    raw = height.tobytes()
    out = bytearray(w * h * 3)

    # Multi-scale height blend (fine + smoothed) for crisp yet anti-aliased bevels
    smooth = height.filter(ImageFilter.GaussianBlur(radius=1.4)).tobytes()
    s = strength / 255.0

    for y in range(h):
        ym1 = (y - 1) % h
        yp1 = (y + 1) % h
        row_m = ym1 * w
        row_0 = y * w
        row_p = yp1 * w
        for x in range(w):
            xm1 = (x - 1) % w
            xp1 = (x + 1) % w

            # Blend 60% sharp + 40% smoothed height
            h_tl = 0.6 * raw[row_m + xm1] + 0.4 * smooth[row_m + xm1]
            h_t  = 0.6 * raw[row_m + x]   + 0.4 * smooth[row_m + x]
            h_tr = 0.6 * raw[row_m + xp1] + 0.4 * smooth[row_m + xp1]
            h_l  = 0.6 * raw[row_0 + xm1] + 0.4 * smooth[row_0 + xm1]
            h_r  = 0.6 * raw[row_0 + xp1] + 0.4 * smooth[row_0 + xp1]
            h_bl = 0.6 * raw[row_p + xm1] + 0.4 * smooth[row_p + xm1]
            h_b  = 0.6 * raw[row_p + x]   + 0.4 * smooth[row_p + x]
            h_br = 0.6 * raw[row_p + xp1] + 0.4 * smooth[row_p + xp1]

            # Scharr 3x3 derivatives (OpenGL tangent space: +X right, +Y up, +Z out)
            dx = (3.0 * (h_tr - h_tl) + 10.0 * (h_r - h_l) + 3.0 * (h_br - h_bl)) * (s / 16.0)
            dy = (3.0 * (h_bl - h_tl) + 10.0 * (h_b - h_t) + 3.0 * (h_br - h_tr)) * (s / 16.0)

            nx = -dx
            ny = dy  # OpenGL +Y points up (image y increases downward)
            nz = 1.0
            inv_len = 1.0 / math.sqrt(nx * nx + ny * ny + nz * nz)
            nx *= inv_len
            ny *= inv_len
            nz *= inv_len

            idx = (row_0 + x) * 3
            out[idx]     = int((nx * 0.5 + 0.5) * 255.0 + 0.5)
            out[idx + 1] = int((ny * 0.5 + 0.5) * 255.0 + 0.5)
            out[idx + 2] = int((nz * 0.5 + 0.5) * 255.0 + 0.5)

    return Image.frombytes("RGB", (w, h), bytes(out))


def build_roughness_map(
    height: Image.Image, r_min: float, r_max: float, invert: bool, mode: str = "standard"
) -> Image.Image:
    if mode == "honed_stone_tiles":
        # Both dark basalt and pale limestone tiles are honed smooth (0.18-0.34);
        # high roughness (0.72-0.84) lives in grout seams, bevel cracks, and low-frequency dust patches.
        edges = height.filter(ImageFilter.FIND_EDGES).filter(ImageFilter.GaussianBlur(radius=1.2))
        edges = ImageOps.autocontrast(edges, cutoff=2)
        dust = height.filter(ImageFilter.GaussianBlur(radius=32))
        dust = ImageOps.autocontrast(dust, cutoff=5)
        micro = ImageChops.difference(height, height.filter(ImageFilter.GaussianBlur(radius=2.0)))
        # Base smooth stone (0.20..0.34) + sharp jump to 0.78 in grout lines
        w, h = height.size
        eb, db, mb = edges.tobytes(), dust.tobytes(), micro.tobytes()
        out = bytearray(w * h)
        for i in range(w * h):
            grout = min(1.0, (eb[i] / 255.0) * 1.35)
            dust_v = (db[i] / 255.0) * 0.14
            mic_v = (mb[i] / 255.0) * 0.10
            r = r_min + dust_v + mic_v + grout * (r_max - r_min - 0.16)
            out[i] = clamp_u8(min(r_max, max(r_min, r)) * 255.0)
        return Image.frombytes("L", (w, h), bytes(out))

    src = ImageOps.invert(height) if invert else height
    # Subtle micro-variation from local contrast
    micro = ImageChops.difference(height, height.filter(ImageFilter.GaussianBlur(radius=2.5)))
    combined = ImageChops.add(src, micro, scale=1.0, offset=0)
    lut = [clamp_u8((r_min + (i / 255.0) * (r_max - r_min)) * 255.0) for i in range(256)]
    return combined.point(lut)


def build_ao_map(height: Image.Image, strength: float) -> Image.Image:
    # Multi-scale cavity AO: darkens pixels recessed below their local neighborhood
    blur_s = height.filter(ImageFilter.GaussianBlur(radius=3))
    blur_m = height.filter(ImageFilter.GaussianBlur(radius=10))
    cav_s = ImageChops.subtract(blur_s, height)
    cav_m = ImageChops.subtract(blur_m, height)
    cavity = ImageChops.add(cav_s, cav_m, scale=1.4, offset=0)
    lut = [clamp_u8(255.0 - min(255.0, i * strength * 2.2)) for i in range(256)]
    return cavity.point(lut)


def pack_orm_map(ao_path: Path, rough_path: Path, metallic: float, out_path: Path) -> tuple[int, int]:
    """Pack linear RGB ORM texture: R = AO, G = Roughness, B = Metalness (pure PIL)."""
    ao_img = Image.open(ao_path).convert("L")
    rough_img = Image.open(rough_path).convert("L")
    if rough_img.size != ao_img.size:
        rough_img = rough_img.resize(ao_img.size, Image.Resampling.LANCZOS)
    metal_u8 = clamp_u8(metallic * 255.0)
    metal_img = Image.new("L", ao_img.size, metal_u8)
    orm = Image.merge("RGB", (ao_img, rough_img, metal_img))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    orm.save(out_path, optimize=True)
    return orm.size


def main():
    import argparse

    parser = argparse.ArgumentParser(
        description="Derive PBR maps from flat-lit albedo swatches and/or pack linear RGB ORM textures (R=AO, G=Roughness, B=Metalness)."
    )
    parser.add_argument(
        "materials",
        nargs="*",
        help="Optional material keys to process (default: all keys in MATERIAL_PROFILES).",
    )
    parser.add_argument(
        "--pack-orm",
        action="store_true",
        help="Pack existing AO/Roughness + profile metallic into linear RGB ORM PNGs without re-deriving normals/heights.",
    )
    parser.add_argument(
        "--all",
        action="store_true",
        help="Re-derive height/normal/roughness/AO maps AND pack ORM PNGs.",
    )
    parser.add_argument(
        "--orm-dir",
        type=Path,
        default=None,
        help="Output directory for ORM PNGs (default: textures/orm). Custom dirs skip mutating material_manifest.json.",
    )
    args = parser.parse_args()

    do_derive = args.all or (not args.pack_orm)
    do_orm = args.all or args.pack_orm
    default_orm_dir = TEX_DIR / "orm"
    orm_dir = args.orm_dir.resolve() if args.orm_dir else default_orm_dir.resolve()
    update_manifest = do_derive or (orm_dir == default_orm_dir.resolve())

    only = set(args.materials)
    manifest_path = TEX_DIR / "material_manifest.json"
    manifest = json.loads(manifest_path.read_text()) if (manifest_path.exists() and (only or not do_derive)) else {"materials": {}}

    if do_derive:
        for sub in ("normal", "roughness", "ao", "height"):
            (TEX_DIR / sub).mkdir(parents=True, exist_ok=True)
    if do_orm:
        orm_dir.mkdir(parents=True, exist_ok=True)

    for name, prof in MATERIAL_PROFILES.items():
        if only and name not in only:
            continue

        if do_derive:
            albedo_path = ALBEDO_DIR / f"{name}.jpg"
            if not albedo_path.exists():
                print(f"[SKIP] Missing {albedo_path}")
                continue

            img = Image.open(albedo_path).convert("RGB")
            orig_size = img.size
            # Work at max 1024px for crisp real-time WebGL2/WebGPU texture budgets & fast generation
            max_dim = 1024
            if max(img.size) > max_dim:
                scale = max_dim / max(img.size)
                work = img.resize((int(img.width * scale), int(img.height * scale)), Image.Resampling.LANCZOS)
            else:
                work = img

            height = build_height_map(work)
            normal = build_normal_map(height, prof["normal_strength"])
            rough = build_roughness_map(
                height,
                prof["roughness_range"][0],
                prof["roughness_range"][1],
                prof["invert_rough_from_height"],
                mode="honed_stone_tiles" if name == "diamond_stone_floor" else "standard",
            )
            ao = build_ao_map(height, prof["ao_strength"])

            height.save(TEX_DIR / "height" / f"{name}_height.png", optimize=True)
            normal.save(TEX_DIR / "normal" / f"{name}_normal.png", optimize=True)
            rough.save(TEX_DIR / "roughness" / f"{name}_roughness.png", optimize=True)
            ao.save(TEX_DIR / "ao" / f"{name}_ao.png", optimize=True)

            manifest["materials"][name] = {
                "albedo_source_size": list(orig_size),
                "pbr_map_size": list(work.size),
                "albedo": f"textures/albedo/{name}.jpg",
                "normal": f"textures/normal/{name}_normal.png",
                "roughness": f"textures/roughness/{name}_roughness.png",
                "ao": f"textures/ao/{name}_ao.png",
                "height": f"textures/height/{name}_height.png",
                "roughness_range": list(prof["roughness_range"]),
                "metallic": prof["metallic"],
                "ior": prof["ior"],
                "tile_meters": list(prof["tile_meters"]),
                "notes": prof["notes"],
            }
            print(f"[OK] {name}: albedo={orig_size} -> derived normal/roughness/ao/height ({work.size})")

        if do_orm:
            ao_path = TEX_DIR / "ao" / f"{name}_ao.png"
            rough_path = TEX_DIR / "roughness" / f"{name}_roughness.png"
            if not ao_path.exists() or not rough_path.exists():
                print(f"[SKIP] Missing AO/roughness for ORM pack: {name}")
                continue
            orm_path = orm_dir / f"{name}_orm.png"
            orm_size = pack_orm_map(ao_path, rough_path, prof["metallic"], orm_path)
            if update_manifest and name in manifest["materials"]:
                manifest["materials"][name]["orm"] = f"textures/orm/{name}_orm.png"
                manifest["materials"][name]["metallic"] = prof["metallic"]
            print(f"[ORM] {name}: packed R=AO G=Rough B={prof['metallic']:.2f} -> {orm_path} ({orm_size})")

    if update_manifest:
        manifest_path.write_text(json.dumps(manifest, indent=2) + "\n")
        print(f"\nWrote manifest: {manifest_path}")
    else:
        print(f"\nCustom --orm-dir used ({orm_dir}); left {manifest_path} unchanged.")


if __name__ == "__main__":
    main()
