#!/usr/bin/env python3
"""
Candlelight Manor — Asset PBR Map Baker for Blender GLBs
Resizes Gemini Banana Pro 3 flat-lit albedo sources in sheets/pbr_sources/ to 512x512
and derives calibrated OpenGL tangent-space Normal (+Y) maps plus glTF packed ORM maps
(R = Ambient Occlusion, G = Roughness, B = Metalness).

Never writes raw sources into assets/ or engine/public/ — Blender embeds compressed
512x512 JPEG/PNG maps directly inside the exported GLBs.
"""

from pathlib import Path
from PIL import Image, ImageChops, ImageFilter, ImageOps

BASE_DIR = Path(__file__).resolve().parent.parent
SRC_DIR = BASE_DIR / "sheets" / "pbr_sources"
OUT_DIR = SRC_DIR / "baked"
ALB_SIZE = 1024
NRM_SIZE = 1024
ORM_SIZE = 1024

# Physical BRDF profiles (metallic = 0.0 for all dielectrics; metals use realistic patina roughness).
# Keep height_gain and normal_strength delicate so tangent-space maps stay pastel periwinkle-blue
# and never create spiky specular aliasing under bright lantern light or muzzle flashes.
PROFILES = {
    "oxblood_glove_leather": {
        "height_gain": 1.15,
        "normal_strength": 0.55,
        "roughness_range": (0.48, 0.72),  # Supple satin calfskin kid leather
        "metallic": 0.0,
        "ao_strength": 0.34,
        "invert_rough": True,
    },
    "tailored_wool_sleeve": {
        "height_gain": 0.95,
        "normal_strength": 0.42,
        "roughness_range": (0.90, 0.97),  # Matte woven wool herringbone twill
        "metallic": 0.0,
        "ao_strength": 0.28,
        "invert_rough": True,
    },
    "patinated_dark_bronze": {
        "height_gain": 1.45,
        "normal_strength": 0.72,
        "roughness_range": (0.28, 0.54),  # Burnished bronze highs vs oxidized micro-pits
        "metallic": 0.90,
        "ao_strength": 0.44,
        "invert_rough": True,
    },
    "carved_limestone_marble": {
        "height_gain": 1.35,
        "normal_strength": 0.65,
        "roughness_range": (0.64, 0.88),  # Aged honed limestone/marble
        "metallic": 0.0,
        "ao_strength": 0.40,
        "invert_rough": True,
    },
    "wax_servant_brocade": {
        "height_gain": 1.55,
        "normal_strength": 0.75,
        "roughness_range": (0.84, 0.96),  # Matte damask brocade
        "metallic": 0.0,
        "ao_strength": 0.44,
        "invert_rough": True,
    },
    "melted_funerary_wax": {
        "height_gain": 1.05,
        "normal_strength": 0.46,
        "roughness_range": (0.36, 0.60),  # Smooth translucent-looking beeswax
        "metallic": 0.0,
        "ao_strength": 0.32,
        "invert_rough": True,
    },
    "warden_oxidized_iron": {
        "height_gain": 1.60,
        "normal_strength": 0.82,
        "roughness_range": (0.32, 0.58),  # Hand-forged oiled iron vs dull oxidized pits
        "metallic": 0.88,
        "ao_strength": 0.48,
        "invert_rough": True,
    },
    "vesper_mourning_silk": {
        "height_gain": 1.05,
        "normal_strength": 0.46,
        "roughness_range": (0.88, 0.96),  # Aged matte mourning silk-wool
        "metallic": 0.0,
        "ao_strength": 0.34,
        "invert_rough": True,
    },
    "holland_dust_sheet": {
        "height_gain": 1.10,
        "normal_strength": 0.50,
        "roughness_range": (0.84, 0.96),  # Unbleached heavy linen
        "metallic": 0.0,
        "ao_strength": 0.34,
        "invert_rough": True,
    },
}


def make_tileable_height(gray: Image.Image, gain: float = 1.2) -> Image.Image:
    # Smooth high-pass centered at 128 without aggressive autocontrast stretching micro-noise to 0..255.
    smooth = gray.filter(ImageFilter.GaussianBlur(radius=0.8))
    blur_lo = gray.filter(ImageFilter.GaussianBlur(radius=12))
    sp = smooth.load()
    bp = blur_lo.load()
    w, h = gray.size
    out = Image.new("L", (w, h))
    op = out.load()
    for y in range(h):
        for x in range(w):
            v = 128.0 + (sp[x, y] - bp[x, y]) * gain
            op[x, y] = max(0, min(255, int(round(v))))
    return out


def make_normal_map(height: Image.Image, strength: float) -> Image.Image:
    w, h = height.size
    hp = height.load()
    out = Image.new("RGB", (w, h))
    op = out.load()
    for y in range(h):
        ym = (y - 1) % h
        yp = (y + 1) % h
        for x in range(w):
            xm = (x - 1) % w
            xp = (x + 1) % w
            dx = ((hp[xp, y] - hp[xm, y]) / 255.0) * strength
            dy = ((hp[x, yp] - hp[x, ym]) / 255.0) * strength
            # OpenGL tangent-space +Y up (canvas rows go down, so flip dy).
            nx = -dx
            ny = dy
            nz = 1.0
            inv = 1.0 / ((nx * nx + ny * ny + nz * nz) ** 0.5)
            op[x, y] = (
                max(0, min(255, int(round((nx * inv * 0.5 + 0.5) * 255)))),
                max(0, min(255, int(round((ny * inv * 0.5 + 0.5) * 255)))),
                max(0, min(255, int(round((nz * inv * 0.5 + 0.5) * 255)))),
            )
    return out


def make_orm_map(height: Image.Image, cfg: dict) -> Image.Image:
    w, h = height.size
    blur_mid = height.filter(ImageFilter.GaussianBlur(radius=5))
    r_lo, r_hi = cfg["roughness_range"]
    ao_k = cfg["ao_strength"]
    metal_b = max(0, min(255, int(round(cfg["metallic"] * 255))))
    inv_r = cfg.get("invert_rough", True)

    hp = height.load()
    mp = blur_mid.load()
    orm = Image.new("RGB", (w, h))
    op = orm.load()
    for y in range(h):
        for x in range(w):
            hv = hp[x, y] / 255.0
            mv = mp[x, y] / 255.0
            cavity = max(0.0, mv - hv)
            ao = max(0.45, min(1.0, 1.0 - cavity * ao_k * 2.0))
            t = (1.0 - hv) if inv_r else hv
            rough = r_lo + (r_hi - r_lo) * max(0.0, min(1.0, t))
            op[x, y] = (
                int(round(ao * 255)),
                int(round(rough * 255)),
                metal_b,
            )
    return orm


def process(name: str, cfg: dict) -> None:
    src = None
    for ext in (".jpg", ".jpeg", ".png", ".webp"):
        cand = SRC_DIR / f"{name}{ext}"
        if cand.exists():
            src = cand
            break
    if src is None:
        print(f"[SKIP] Missing source for {name}")
        return

    raw = Image.open(src).convert("RGB")
    alb = raw.resize((ALB_SIZE, ALB_SIZE), Image.Resampling.LANCZOS)
    nrm_src = raw.resize((NRM_SIZE, NRM_SIZE), Image.Resampling.LANCZOS)
    height = make_tileable_height(ImageOps.grayscale(nrm_src), cfg.get("height_gain", 1.2))
    normal = make_normal_map(height, cfg["normal_strength"])
    orm = make_orm_map(height.resize((ORM_SIZE, ORM_SIZE), Image.Resampling.LANCZOS), cfg)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    alb.save(OUT_DIR / f"{name}_albedo.jpg", "JPEG", quality=76, optimize=True)
    normal.save(OUT_DIR / f"{name}_normal.jpg", "JPEG", quality=74, optimize=True)
    orm.save(OUT_DIR / f"{name}_orm.jpg", "JPEG", quality=72, optimize=True)
    print(f"[OK] {name}: albedo={(OUT_DIR / f'{name}_albedo.jpg').stat().st_size // 1024}KB, normal={(OUT_DIR / f'{name}_normal.jpg').stat().st_size // 1024}KB, orm={(OUT_DIR / f'{name}_orm.jpg').stat().st_size // 1024}KB")


def main() -> None:
    for name, cfg in PROFILES.items():
        process(name, cfg)


if __name__ == "__main__":
    main()
