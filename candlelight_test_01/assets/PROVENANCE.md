# Candlelight Manor — Photogrammetry Asset Provenance

All third-party scans below were fetched offline via `threejs-skills/threejs-photogrammetry/scripts/fetch_scan.py` from **Poly Haven** under **CC0 1.0 Universal** (public domain dedication; no runtime network dependency).

## 3D Models (`assets/models/props/`)

| Game GLB | Poly Haven ID | License | SHA256 (GLB) | Notes |
| --- | --- | --- | --- | --- |
| `ph_classic_console.glb` | [ClassicConsole_01](https://polyhaven.com/a/ClassicConsole_01) | CC0 1.0 | `4e55734512f8d929…` | Centered, grounded Y=0, <= 6500 tris, 1K JPEG PBR |
| `ph_gothic_commode.glb` | [GothicCommode_01](https://polyhaven.com/a/GothicCommode_01) | CC0 1.0 | `aa90d653a28f4f61…` | Centered, grounded Y=0, <= 6500 tris, 1K JPEG PBR |
| `ph_armchair.glb` | [ArmChair_01](https://polyhaven.com/a/ArmChair_01) | CC0 1.0 | `1e3b95d796079f96…` | Centered, grounded Y=0, <= 6500 tris, 1K JPEG PBR |
| `ph_brass_candleholders.glb` | [brass_candleholders](https://polyhaven.com/a/brass_candleholders) | CC0 1.0 | `9a9534f9802f4709…` | Centered, grounded Y=0, <= 5500 tris, 1K JPEG PBR (--keep-objects brass_candleholder_01 --strip-materials brass_candleholders_flame) |
| `ph_brass_goblets.glb` | [brass_goblets](https://polyhaven.com/a/brass_goblets) | CC0 1.0 | `7f855999c0509398…` | Centered, grounded Y=0, <= 4500 tris, 1K JPEG PBR |
| `ph_antique_vase.glb` | [antique_ceramic_vase_01](https://polyhaven.com/a/antique_ceramic_vase_01) | CC0 1.0 | `648a7816e3a86968…` | Centered, grounded Y=0, <= 4500 tris, 1K JPEG PBR |
| `ph_book_set.glb` | [book_encyclopedia_set_01](https://polyhaven.com/a/book_encyclopedia_set_01) | CC0 1.0 | `d0d5c18a67978e9e…` | Centered, grounded Y=0, <= 4500 tris, 1K JPEG PBR |

## PBR Surfaces (`textures/`)

| Texture Slot | Poly Haven ID | License | Modifications |
| --- | --- | --- | --- |
| `aged_stucco_rubble` | [damaged_plaster](https://polyhaven.com/a/damaged_plaster) | CC0 1.0 | 1024×1024 PNG, tint `(0.76, 0.72, 0.66)`, unpacked ARM → AO/Roughness |
| `aged_hardwood_planks` | [diagonal_parquet](https://polyhaven.com/a/diagonal_parquet) | CC0 1.0 | 1024×1024 PNG, tint `(0.64, 0.56, 0.48)`, unpacked ARM → AO/Roughness |
| `tufted_oxblood_leather` | [brown_leather](https://polyhaven.com/a/brown_leather) | CC0 1.0 | 1024×1024 PNG, tint `(0.62, 0.24, 0.22)`, unpacked ARM → AO/Roughness |

## Motion (`models/enemies/wax_servant.glb`, `vesper_stalker.glb`)

| Clips | Source | License | Modifications |
| --- | --- | --- | --- |
| `wax_idle`, `wax_investigate`, `wax_walk`, `wax_chase` | [The 100STYLE Dataset - Ian Mason](https://zenodo.org/records/8127870): `DragRightLeg_ID`, `LimpRight_FW`, `Zombie_FR` | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Short loops cut out, moved onto the servant's skeleton, stooped, feet held to the floor, played at the game's speeds, head turns added (`tools/build_enemy_clips.mjs`, `tools/clips/wax.mjs`) |
| the other eight `wax_*` clips | posed for this game in `tools/clips/wax.mjs` | own work | none |
| `vesper_idle`, `vesper_investigate`, `vesper_walk`, `vesper_chase` | [The 100STYLE Dataset - Ian Mason](https://zenodo.org/records/8127870): `InTheDark_ID`, `BentForward_FW`, `BentForward_FR` | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | As above, with the arms bent towards a groping pose (`tools/clips/vesper.mjs`) |
| the other eight `vesper_*` clips | posed for this game in `tools/clips/vesper.mjs` | own work | none |

## Hands (`models/viewmodel/fp_hand_rig.glb`, `fp_hand_left.glb`)

Own work: built by `tools/blender_build_fp_hands.py` with `blender_fp_glove.py` and `blender_fp_sleeve.py` from this game's own design sheet. Grips were found with `tools/solve_grip.mjs`. No outside models, pictures or recordings.

## Antique furniture (`models/props/`: chairs, armchairs, desk, tables, clock, bookcase, settle, doors, casing, bronze hare)

Own work: modelled and aged by the scripts in `tools/props/` (one per piece, on `prop_kit.py`) from this game's own turnaround sheets (`sheets/03`, `04`, `05`, `12`, `13`, `14`). The sheets 12 to 14 and the six tileable pictures in `sheets/pbr_sources/antique/` were made with an image generator (Gemini). They also feed `antique_mahogany`, `antique_oak`, `antique_hide` and `desk_hide` in `textures/`, through `tools/make_antique_surfaces.py`; `carved_stone` is made by that script alone. No outside models or photographs.
