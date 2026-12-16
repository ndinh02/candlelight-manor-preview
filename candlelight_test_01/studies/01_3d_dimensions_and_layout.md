# Candlelight Manor — 3D Spatial Dimensions & Object Asset Catalog

> **Coordinate Convention:** Right-handed, Y-up, **1.0 unit = 1.0 meter**. Floor datum = `Y = 0.00 m`.  
> **Lighting Constraint:** **Zero sunlight, zero sky light, zero exterior openings.** All illumination comes exclusively from interior chandeliers, wax candles, fireplace flames, and small incandescent lamps.

---

## 1. Architectural Proportions Derived from Reference Photography

All room dimensions are photogrammetrically estimated from real-world architectural anchors (standard European palazzo doors, Victorian desk height `0.78 m`, armchair seat height `0.45 m`, fireplace opening `1.15 m`).

### Zone A — Grand Baroque Frescoed Hall (`ref_01_palazzo_chandelier_hall.jpg`)
| Dimension | Metric Value | Photogrammetric Anchor |
|---|---|---|
| Width (`X`) | **7.60 m** (`-3.80` to `+3.80`) | ~9.5 diamond stone tiles across foreground (~0.55 m diagonal module) + 1.2 m side debris/border aprons |
| Length / Depth (`Z`) | **11.40 m** (`0.00` to `-11.40`) | 3 symmetrical wall bays per side (`3.20 m` each) + `0.90 m` corner pilasters |
| Cornice Height (`Y`) | **4.60 m** | Rear double shuttered doors (`3.25 m` H) + `1.35 m` entablature/architrave frieze |
| Vaulted Ceiling Apex (`Y`) | **5.85 m** | Coved frescoed groin/barrel vault springing from cornice at `4.60 m` |
| Rear Double Doors | `1.85 m W × 3.25 m H` | Centered on North wall (`Z = -11.40 m`), recessed `0.28 m` |
| Side Connecting Doorways | `1.20 m W × 2.55 m H` | Left (`X = -3.80 m`) & Right (`X = +3.80 m`) rear bay (`Z = -8.60 m`) — connects Zone A to Zone B! |
| Recessed Side Fireplaces | `1.50 m W × 1.15 m H × 0.42 m D` | Centered in front bay (`Z = -2.80 m`), boarded/blocked hearth beneath frescoed urn niches |
| Wall Fresco Bays | `3.20 m W × 4.60 m H` | Paired faux-marble pilasters framing stucco arch niches + gilded urn reliefs |

### Zone B — Dark Mahogany Library Study (`ref_02_manor_library_study.png`)
| Dimension | Metric Value | Photogrammetric Anchor |
|---|---|---|
| Width (`X`) | **5.80 m** (`+3.80` to `+9.60`, joined via East doorway of Zone A) | Fireplace surround (`1.75 m`) + paneled doorway (`1.05 m`) + corner built-in shelving |
| Depth (`Z`) | **6.80 m** (`-5.20` to `-12.00`) | Pedestal desk (`1.85 m × 0.92 m`) + Persian rug (`3.40 m × 4.60 m`) + walkway clearances |
| Ceiling Height (`Y`) | **3.70 m** | Built-in bookcases (`3.55 m` H) + `0.15 m` stepped mahogany crown molding |
| Built-in Bookcases | `0.38 m D × 3.55 m H` | Fluted Corinthian pilasters every `1.45 m`, 6 shelf tiers (`0.38 m` spacing), base wainscot cabinets (`0.82 m` H) |
| Tudor Limestone Fireplace | `1.75 m W × 1.48 m H × 0.46 m D` | Hearth opening `1.12 m W × 0.98 m H`, recessed firebrick chamber + wrought-iron log grate |

### Zone C — Walnut-Paneled Parlor Alcove (`ref_03_manor_parlor_corner.png`)
| Dimension | Metric Value | Photogrammetric Anchor |
|---|---|---|
| Width (`X`) | **5.20 m** (`+3.80` to `+9.00`) | Opens off South end of Library Study (`Z = 0.00` to `-5.20`) |
| Depth (`Z`) | **5.20 m** | Round crimson Persian rug (`3.60 m` dia) + perimeter seating and drapery bay |
| Ceiling Height (`Y`) | **3.65 m** | Coffered dark walnut ceiling (`0.22 m` beam depth) + carved dentil cornice |
| Boiserie Wall Paneling | `3.40 m H` | Raised rectangular walnut panels, `0.90 m` dado rail, beaded frame trim |
| Heavy Velvet Drapery Bay | `2.40 m W × 3.20 m H` | Floor-length gathered champagne velvet curtains sealing alcove (zero daylight!) |

---

## 2. Master 3D Object Asset Register ("Spreadsheets" / Turnaround Index)

Each hero 3D object has a dedicated Banana orthographic turnaround sheet in [`sheets/`](../sheets/) and calibrated PBR textures in [`textures/`](../textures/).

| ID | Object Name | Zone | Dimensions `W × D × H (m)` | Turnaround Sheet | Primary Materials | Light Source? |
|---|---|---|---|---|---|---|
| `OBJ_01` | **Cascading Baroque Crystal Chandelier** (Fallen / Draped Hero) | Zone A | `3.60 × 2.80 × 2.85` (chain to `Y=5.85`) | [`01_chandelier_anatomy_and_lighting.jpg`](../sheets/01_chandelier_anatomy_and_lighting.jpg) | `patinated_antique_brass`, Lead Crystal (`IOR 1.62`), Emissive Wax Flames | **YES — 96× 2200K emitters** |
| `OBJ_02` | **Victorian 6-Arm Antique Brass Chandelier** | Zone B | `0.95 × 0.95 × 1.15` (hangs `Y=2.55–3.70`) | [`01_chandelier_anatomy_and_lighting.jpg`](../sheets/01_chandelier_anatomy_and_lighting.jpg) | `patinated_antique_brass`, Wax Sleeves, Warm Bulbs | **YES — 6× 2350K emitters** |
| `OBJ_03` | **Mahogany Twin-Pedestal Writing Desk** | Zone B | `1.85 × 0.92 × 0.78` | [`03_study_furniture_turnarounds.jpg`](../sheets/03_study_furniture_turnarounds.jpg) | `dark_walnut_boiserie`, Forest-Green Leather Inlay, Brass Pulls | No (strong bounce surface) |
| `OBJ_04` | **Spun Antique Brass Dome Banker Lamp** | Zone B | `0.28 × 0.28 × 0.46` | [`03_study_furniture_turnarounds.jpg`](../sheets/03_study_furniture_turnarounds.jpg) | `patinated_antique_brass` | **YES — Downward 2400K cone** |
| `OBJ_05` | **Tudor-Arch Carved Limestone Fireplace & Log Grate** | Zone B | `1.75 × 0.46 × 1.48` | [`03_study_furniture_turnarounds.jpg`](../sheets/03_study_furniture_turnarounds.jpg) | Carved Limestone, Sooty Firebrick, Cast Iron, Glowing Logs | **YES — Animated 1900K hearth fire** |
| `OBJ_06` | **Carved Damask Upholstered Study Armchair** | Zone B | `0.68 × 0.72 × 1.08` | [`03_study_furniture_turnarounds.jpg`](../sheets/03_study_furniture_turnarounds.jpg) | Dark Walnut, Gold Damask Brocade | No |
| `OBJ_07` | **Built-In Floor-to-Ceiling Mahogany Bookcases** | Zone B | Modular `1.45 × 0.38 × 3.55` | [`02_manor_orthographic_blueprint.jpg`](../sheets/02_manor_orthographic_blueprint.jpg) | `dark_walnut_boiserie`, `antique_bookshelf_spines` | No |
| `OBJ_08` | **Baroque Gilded-Crest Tufted Leather Armchair** | Zone C | `0.78 × 0.80 × 1.18` | [`04_parlor_objects_turnarounds.jpg`](../sheets/04_parlor_objects_turnarounds.jpg) | Dark Walnut, Gilded Brass Crest, Espresso Tufted Leather | No |
| `OBJ_09` | **Bronze Leaping Hare on Fluted Stone Pedestal** | Zone C | `0.42 × 0.42 × 1.54` | [`04_parlor_objects_turnarounds.jpg`](../sheets/04_parlor_objects_turnarounds.jpg) | Patinated Dark Bronze, Aged Fluted Limestone | No |
| `OBJ_10` | **Ornate Round Mahogany Tea Table + Porcelain Teacups** | Zone C | `0.58 × 0.58 × 0.66` | [`04_parlor_objects_turnarounds.jpg`](../sheets/04_parlor_objects_turnarounds.jpg) | Carved Mahogany, Glazed Porcelain (`roughness 0.08`) | No |
| `OBJ_11` | **Gilded Baroque Portrait Frame + Oil Canvas** | Zone C | `1.15 × 0.12 × 1.45` | [`04_parlor_objects_turnarounds.jpg`](../sheets/04_parlor_objects_turnarounds.jpg) | `patinated_antique_brass`, `parlor_oil_portrait` | No |
| `OBJ_12` | **Beaded Fringed Vintage Hanging Pendant Lamp** | Zone C | `0.36 × 0.36 × 0.48` | [`04_parlor_objects_turnarounds.jpg`](../sheets/04_parlor_objects_turnarounds.jpg) | Translucent Amber Glass, Brass, Silk Fringe | **YES — Soft 2300K diffused glow** |
| `OBJ_13` | **Potted Parlor Palm in Carved Stone Urn** | Zone C | `1.10 × 1.10 × 2.25` | [`02_manor_orthographic_blueprint.jpg`](../sheets/02_manor_orthographic_blueprint.jpg) | Two-sided Subsurface Palm Fronds, Weathered Stone | No |
| `OBJ_14` | **Desk Props (Stacked Leather Books, Inkwell, Parchment Scroll)** | Zone B | Cluster `0.90 × 0.55 × 0.18` | [`03_study_furniture_turnarounds.jpg`](../sheets/03_study_furniture_turnarounds.jpg) | Leather, Crystal Glass Inkwell, Warm Matte Parchment | No (high albedo GI reflector) |
| `OBJ_15` | **Floor Debris & Broken Plaster Rubble** | Zone A | Scattered around wall edges | [`ref_01_palazzo_chandelier_hall.jpg`](../refs/ref_01_palazzo_chandelier_hall.jpg) | Crumbled Lime Stucco & Dust | No |
