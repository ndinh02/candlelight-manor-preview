# Candlelight Manor — Canonical Binary Assets (`assets/`)

Drop-in directory for Blender-exported `.glb` meshes, KTX2 compressed textures, and baked maps matching [`bible/03_tech_and_asset_pipeline.md`](../bible/03_tech_and_asset_pipeline.md).

## Directory Layout

| Folder | Purpose |
|---|---|
| `models/architecture/` | Modular palazzo room kits (`zone_a..i`), doors, arches, vaults, `_COL` collision meshes |
| `models/props/` | Hero & standard furnishings (`obj_09_leaping_hare.glb`, chandeliers, desks, urns) |
| `models/pickups/` | Inspectable key items & pickups (`pocket_watch.glb`, brass keys, ammo boxes) |
| `models/viewmodel/` | First-person gloved hand rig (`fp_hand_rig.glb`), lantern, firearms, skinning fixtures |
| `models/enemies/` | Rigged Gothic enemy archetypes (`wax_servant.glb`, stalker, warden) |
| `textures/tileable/` | Flat-lit seamless albedo sources from Banana Pro 3 (`1024²–2048²`) |
| `textures/baked/` | High-to-low Cycles baked intermediate maps (AO, curvature, macro normal, linear PNG) |
| `textures/ktx2/` | Runtime compressed textures (`ETC1S` albedo, `UASTC + Zstd` normal & packed ORM) |
| `textures/lut/` | Color grading LUTs |

## Naming & Export Conventions

- **Scale & Orientation:** `1.0 unit = 1.0 m`, `+Y Up`, origins seated cleanly at floor contact (`y = 0.0` for standing props).
- **Mandatory Vertex Attributes:** `POSITION`, `NORMAL`, `TEXCOORD_0`, and **MikkTSpace `VEC4` `TANGENT`** (Export Tangents = ON in Blender).
- **Proxies & Hooks:**
  - `<name>_COL` — simplified collision bounds (`three-mesh-bvh`)
  - `<name>_GI` — watertight bounce shell exported as `.obj` for `engine/cpp_gi/gi_baker.cpp`
  - `PORTAL_<id>`, `LIGHT_<room>_<type>_<n>`, `INTERACT_<id>` — metadata empties/planes
- **Dielectric Rule:** Non-metals (stone, plaster, wood, leather, linen, damask, wax) **must** keep `metallic = 0.0`.
- **Packed ORM:** `R = AO`, `G = Roughness`, `B = Metalness` (linear).

## Tier Budgets (`03_tech_and_asset_pipeline.md` §3.2)

| Tier Folder | Tris (LOD0 / LOD1) | Texture Res | Packed `.glb` Budget | Max Slots |
|---|---|---|---|---|
| `architecture/` (per bay) | `1.5K – 4.5K` / `0.6K – 1.5K` | `1024²–2048²` shared | `60 – 250 KB` | `1 – 2` |
| `props/` (hero) | `8K – 25K` / `3.5K – 9K` | `2048²` (`1024²` std) | `0.8 – 2.2 MB` | `2 – 4` |
| `props/` (standard) | `1.5K – 5K` / `0.6K – 1.8K` | `1024²` | `150 – 500 KB` | `1 – 2` |
| `pickups/` | `1.2K – 4.5K` | `1024²` | `200 – 650 KB` | `1 – 2` |
| `viewmodel/` (hands + item) | `18K – 32K` combined | `2048²` | `1.5 – 2.8 MB` | `2 – 3` |
| `enemies/` | `12K – 24K` / `5K – 9K` | `2048²` body / `1024²` prop | `1.2 – 2.4 MB` | `2 – 3` |

## Included PoC Fixtures (Prompt 2)

- `models/props/obj_09_leaping_hare.glb` — Beveled bronze leaping hare on a 16-flute limestone pedestal (`~0.42 × 0.42 × 1.54 m`, 2 PBR materials, MikkTSpace `TANGENT`, `extras.propId = "OBJ_09"`).
- `models/viewmodel/test_skinned_hand.glb` — 2-bone `SkinnedMesh` fixture (`bone_forearm` → `bone_hand`, normalized `WEIGHTS_0`, `JOINTS_0`, `inverseBindMatrices`, `TANGENT`, `1.0 s` `fp_test_idle` clip).

## Pipeline Commands

```bash
# Regenerate PoC binary glTF 2.0 fixtures (zero deps)
node candlelight_test_01/tools/generate_poc_glbs.mjs

# Headless Blender 4.x export (applies modifiers, MikkTSpace tangents, _COL/_GI split)
blender --background <scene>.blend --python candlelight_test_01/tools/blender_export_batch.py -- --input <collection> --out candlelight_test_01/assets/models/props --tier hero_prop

# Compress raw .glb -> ETC1S albedo / UASTC normal+ORM / Meshopt geometry & anims
candlelight_test_01/tools/compress_assets.sh input_raw.glb output.glb

# Validate magic, tangents, triangle/bone budgets (optional --dist <dir> size cap check)
node candlelight_test_01/tools/validate_assets.mjs
```
