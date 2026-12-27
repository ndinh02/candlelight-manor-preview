# Open prompts for Gemini Neon and Banana Pro 3

What the code cannot make for itself. Everything below has a stand-in built in code, so the game runs without it; a file that
appears under the given name is picked up at the next load, with no code change unless the entry says so.

The long modelling checklists for sheets 06 to 09 are in [`BANANA_PRO_3_PROMPTS.md`](BANANA_PRO_3_PROMPTS.md). This list holds what came up
while Prompts 2 to 9 were built: exact file names, node names and sizes that the engine looks for.

## Rules for every model

- 1 unit = 1 m, Y up, glTF binary, tangents on, **normals recalculated outside** (`inward=0` — all 9 in-repo `.glb`s now verify with zero inward triangles).
- No Draco. Raw files go through `tools/compress_assets.sh`, then `tools/validate_assets.mjs`.
- One ORM texture per material: R occlusion, G roughness, B metalness.
- Nothing may glow blue, nothing may look modern.

## 1. Models the engine already asks for (status vs. bespoke Blender sculpts)

All **9** `.glb`s below marked **Generated (`inward=0`)** are live zero-dependency MikkTSpace binary glTF 2.0 files (**`3.87 MB` total**, verified by `validate_assets.mjs`) that pass every engine pivot, clip, and hit-zone contract. Bespoke high-detail Blender sculpts can drop right over the same paths when authored from sheets `06–13`:

| File under `assets/models/` | Status (`b9c977e`) | From sheet | What it must contain | Budget |
|---|---|---|---|---|
| `viewmodel/fp_hand_rig.glb` | **Open (procedural fallback)** | 07 | right hand, the 25 bones that `engine/src/fpRig.js` lists, incl. `socket_prop`, `prop_part_a`, `prop_part_b`; own clips by the same names replace ours, missing ones are filled in | 12k tris |
| `viewmodel/revolver_webley.glb` | Generated (`293.3 KB`, `4,616` tris, `inward=0`) | 07 | nodes `part_a`, `part_b`, `hammer`, `muzzle`, `round_0` to `round_5` (ready for Blender upgrade) | 14k tris |
| `viewmodel/bullseye_lantern.glb` | Generated (`225.2 KB`, `5,092` tris, `inward=0`) | 06 | node `shutter` turning about Y; stands on y = 0, lens towards +X (ready for Blender upgrade) | 9k tris |
| `viewmodel/coach_gun.glb` | Generated (`219.6 KB`, `2,312` tris, `inward=0`) | 12 | nodes `part_a`, `barrel_group`, `hammer`, `round_0..1`, `muzzle`, `socket_fx` (ready for Blender upgrade) | 14k tris |
| `viewmodel/percussion_pistol.glb` | Generated (`156.2 KB`, `1,472` tris, `inward=0`) | 12 | nodes `part_a`, `part_b`, `hammer`, `round_0`, `muzzle`, `socket_fx` (ready for Blender upgrade) | 10k tris |
| `viewmodel/test_skinned_hand.glb` | Generated (`53.9 KB`, `528` tris, `inward=0`) | — | 2-bone `SkinnedMesh` fixture (`fp_test_idle` clip) | fixture |
| `enemies/wax_servant.glb` | Generated (`959.5 KB`, `15,128` tris, `inward=0`) | 08 | 17 bones, 3 mats, 12 `wax_*` clips, 5 taper flames wired (ready for Blender upgrade) | 24k tris |
| `enemies/vesper_stalker.glb` | Generated (`838.8 KB`, `12,636` tris, `inward=0`) | 10 | 17 bones, 3 mats, 12 `vesper_*` clips (ready for Blender upgrade) | 24k tris |
| `enemies/wing_warden.glb` | Generated (`1,104.3 KB`, `18,458` tris, `inward=0`) | 11 | 17 bones, 3 mats, 12 `warden_*` clips, `visor` zone wired (ready for Blender upgrade) | 24k tris |
| `props/obj_09_leaping_hare.glb` | Generated (`116.3 KB`, `2,264` tris, `inward=0`) | — | bronze hare on 16-flute limestone pedestal (`extras.propId = "OBJ_09"`) | as it is |

Not yet wired as `.glb` slots (still procedural in scene builders): clock movement, heliostat, resonance bells, reliquary altar, plus ground-pickup/examine models for `coach_gun` & `percussion_pistol`.

## 2. Banana Pro 3: turnaround sheets (still open for final Blender sculpts)

Common tail for each: `Four strictly orthographic views on one horizontal line (front, left side, back, three-quarter), flat neutral studio light, solid #808080 background, no cast shadows, no text, no labels, photographic material detail, 16:9, highest resolution.`

**2.1 `sheets/10_vesper_stalker_turnaround.jpg`**
```text
A 19th-century choir nun of a decayed Venetian palazzo, seen as a character modeling turnaround in a neutral A-pose. Tall and gaunt, 1.78 m, long neck bent forward, very long forearms and thin fingers. A threadbare plum-black habit of heavy wool with damp salt-stained hems, a torn dark veil that hides the brow, bare bloodless feet. Skin like old tallow, cracked at the joints. Two milk-white cataract eyes, large and wide open, the only bright thing on the figure. No blood, no gore, no weapons, no religious lettering.
```

**2.2 `sheets/11_wing_warden_turnaround.jpg`**
```text
The majordomo of a Venetian palazzo turned jailer, character modeling turnaround in a neutral A-pose. Massive, 2.05 m, sloping shoulders. An oxblood tailcoat livery gone stiff with candle wax, a blackened riveted iron breastplate over it, iron pauldrons, a closed iron helm with one narrow horizontal visor slit, a ring of keys at the belt, and a cast bronze hand bell the size of a head carried in the right fist like a mace. Leather gauntlets, buckled boots. Aged iron, tarnished bronze, worn wool. No glow in the visor, no fantasy spikes.
```

**2.3 `sheets/12_coach_gun_and_pistol_turnaround.jpg`**
```text
Two antique firearms as modeling references. Top row: a short double-barrelled 12-gauge coach gun, English, 1880s, exposed hammers, heat-blued Damascus barrels 0.46 m long, walnut stock with worn chequering, shown closed and broken open. Bottom row: a single-shot .50 percussion pocket pistol, 1840s, browned octagonal barrel, engraved lock, bag-shaped walnut grip with a silver cap.
```

**2.4 `sheets/13_wing3_rooms_moodboard.jpg`**
```text
A 2x2 moodboard of three rooms in one abandoned Venetian palazzo at night, eye-level 35 mm photographs. Top left: a stone rotunda with a tall wrought-iron clock movement, bronze gears and hanging weights, two iron braziers. Top right: the same rotunda looking down at a stepped limestone floor ring. Bottom left: a wrought-iron glasshouse, half the panes gone, kentia palms in terracotta, a drained black basalt basin, cold moonlight through glazing bars, three hanging bells of different metals. Bottom right: a small vaulted reliquary with a closed tabernacle, three votive candles and a brass heliostat mirror on a stand. No people.
```

## 3. Banana Pro 3: tileable albedos (still open — save to `textures/albedo/<name>.jpg`, then `tools/derive_pbr_maps.py`)

Wing 2 and 3 borrow the Wing 1 textures with a tint. These would end the borrowing, most visible first.
Common tail: `Seamless tileable texture, straight-on orthographic, perfectly even light, no shadows, no vignette, no text, 1:1, 2048 px.`

| Name | Stands in now | Prompt |
|---|---|---|
| `wet_basalt_flagstone` | tinted limestone in the glasshouse basin | `Large black basalt flagstones, damp, thin moss in the mortar joints, faint lime scale tide marks.` |
| `cloister_ashlar_soot` | tinted limestone in the cloister | `Coarse grey limestone ashlar blocks 40 by 25 cm, soot-stained, chipped arrises, dry mortar.` |
| `blackened_iron_plate` | flat colour on the warden's armour | `Hand-hammered wrought iron plate, blackened with oil, brown rust in the hollows, bright worn high points.` |
| `heat_blued_steel` | flat colour on the guns | `Polished antique gun steel, deep midnight blue bluing worn to grey along fine parallel polishing lines.` |
| `wool_livery_oxblood` | tinted velvet on the warden | `Heavy felted oxblood wool broadcloth, fulled surface, faint moth wear, spots of old candle wax.` |
| `tallow_skin` | tinted beeswax on the stalker | `Pale translucent tallow-like skin, fine cracks, faint grey-violet veins under the surface, no hair.` |

## 4. Remaining tool, audio & real-GPU tasks

```text
Repository ndinh02/candlelight-manor-preview, folder candlelight_test_01. Read bible/03_tech_and_asset_pipeline.md and assets/README.md first.

1. KTX2 / Meshopt compression: WebP/JPEG optimization (tools/optimize_dist_textures.py) already brought engine/dist from 88.73 MB down
   to 29.96 MB (< 35 MB cap). Installing KTX-Software (toktx) + @gltf-transform/cli to run tools/compress_assets.sh (ETC1S albedo,
   UASTC normal and ORM + Meshopt geometry) will clear the remaining validate_assets.mjs WARNs and shrink dist/ further below ~20 MB.
   patchManorPhysicalMaterial (including ormolu and beeswax) already distinguishes raw NoColorSpace maps from sRGB KTX2 textures.

2. audio/starter/ (6.69 MB, 124 files / 91 events) is synthesised. Replace it with recorded foley/ambience event by event under
   the same names (audio/README.md lists them). Most wanted: revolver-fire, coach-fire, percussion-fire, the three enemies' voices,
   clock-toll, bell-bronze, hearth and wind beds.

3. On a computer with a real graphics card open the game at 1920x1080 in ?mode=full and measure frame time in zone_a, zone_h, and in
   zone_e with four servants in view. The budget is 16.6 ms. All checks so far ran on a software renderer, which says nothing about speed.
   First things to turn down if it is too slow: the 32-candle loop in manorRoomDirect, the second GI lookup in roomReflection, the decal
   shader's four parallax steps.
```
