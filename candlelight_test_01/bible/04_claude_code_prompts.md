# 04 — Claude Code (Desktop) Implementation Playbook

> **Purpose:** Nine sequenced, **copy-paste-ready task prompts** for **Claude Code (desktop)** that evolve the current Candlelight Manor WebGL2 preview (`candlelight_test_01/`) into the full 9-room, AI-enemy, Blender-asset survival-horror game (*The Frozen Hour*) with light-reactive metals and real-time ballistic surface damage — **one clean branch / PR per prompt**, zero broken builds between milestones.
> **Authoritative Specs:** Always keep [`01_world_story_and_puzzles.md`](./01_world_story_and_puzzles.md), [`02_gameplay_ai_and_feel.md`](./02_gameplay_ai_and_feel.md), [`03_tech_and_asset_pipeline.md`](./03_tech_and_asset_pipeline.md), and [`05_reactive_materials_and_ballistics.md`](./05_reactive_materials_and_ballistics.md) in the repo alongside this playbook; each prompt cites their exact sections and contracts.
> **Path Convention:** Commands run from the repo root unless stated otherwise. Copy everything **inside** the quadruple-backtick ```` ```markdown ```` block directly into a fresh Claude Code desktop session.

---

## How to Use This Playbook

1. **One prompt = one branch = one PR.** Start each prompt from the merged `main` of the previous prompt. Do not merge two prompts into a single Claude Code session.
2. **Pre- vs Post-Vite Split:**
   - **Prompt 1** runs on the **existing** dev server (`node candlelight_test_01/engine/server.mjs` at `http://localhost:4173/engine/`) using `../vendor/three.module.min.js`.
   - **Prompt 2** migrates `engine/package.json` to `"type": "module"`, switches to **Vite** (`npm run dev` / `npm run build`), drops `vendor/three.module.min.js`, and gates `preserveDrawingBuffer` behind `?capture=1`.
   - **Prompts 3–7 & 9** use bare `'three'` imports and Vite modules.
3. **Zero-Regression Rules Across Every PR:**
   - Never break existing v1 Wing 1 test hooks on `window.__MANOR__` (`setViewpoint`, `setCamera`, `setDebugPass`, `setGI`, `setRE4Mood`, `setPost`, `setAO`, `setShadows`, `setContactShadows`, `setHandheld`, `setHeld`, `setExposure`, `toggleHUD`, `setPaused`, `getPerfStats`, `getPlayer`, `walkMap`, `interact`, `project`, `examineAudit`, `puzzleState`, `giveItem`, `puzzle`, `portraitClue`, `portraitReveal`, `heldScreenBox`, `setItemsVisible`).
   - Never break existing IDs in [`puzzleConfig.js`](../engine/src/puzzleConfig.js) (`CODE = '1147'`, `ITEM.key`/`pick`/`torch`/`letter`/`watch`, `TARGET.door`/`drawer`/`box`, `EVENT.clue`/`give`, `CLUE.*`) or the 19 existing sound event names in [`sound.js`](../engine/src/sound.js).
   - Keep `localStorage['manor-progress']` v1 compatible (or migrate cleanly forward without crashing on old saves).
   - Canonical `.glb` paths: `assets/models/viewmodel/{fp_hand_rig,bullseye_lantern,revolver_webley,coach_gun,percussion_pistol}.glb` and `assets/models/enemies/{wax_servant,vesper_stalker,wing_warden}.glb` (matching `02` and `03`).
   - Rejected dependencies — **never add**: `DRACOLoader`, `rapier3d`, `ammo.js`, `yuka`, `@recast-navigation/core`, React/Vue/Tailwind, Three.js `EffectComposer`, or `howler.js`.

```mermaid
flowchart LR
  P1["P1: FP Feel +\nSpatial Audio"] --> P2["P2: Vite + .glb +\npatchManorPhysicalMaterial"]
  P2 --> P3["P3: three-mesh-bvh +\nFP Hand & Arsenal"]
  P3 --> P4["P4: Wing 1 Story &\nWorld Reactions"]
  P4 --> P5["P5: Wing 2 Rooms,\nPortals & RGBA16F GI"]
  P5 --> P6["P6: AI System +\nwax_servant"]
  P6 --> P7["P7: Wing 3, Full Loop\n& CAMPAIGN_MODE"]
  P2 -. "can run anytime after P2" .-> P8["P8: blender_export_batch.py\n+ gltf-transform Validator"]
  P3 -. "min prereq (Wing 1 PMREM)" .-> P9["P9: Reactive Metals +\nPOM Bullet Dents"]
  P5 -. "multi-room PMREM probes" .-> P9
```

---

## Prompt Index

| # | Branch | Milestone | Key New / Modified Modules |
|---:|---|---|---|
| **1** | `feat/fp-feel-and-spatial-audio` | RE-style movement/camera feel + Web Audio HRTF/Convolver | `main.js`, `walk.js`, `sound.js`, `interact.js`, `panel.js`, `audio/sounds.json` |
| **2** | `feat/vite-glb-physical-shader` | Vite, `"type": "module"`, KTX2/Meshopt loaders, `patchManorPhysicalMaterial`, PoC `.glb` swap | `engine/package.json`, `vite.config.js`, `shaders.js`, `src/loaders.js`, `main.js` |
| **3** | `feat/bvh-collision-and-fp-arsenal` | `three-mesh-bvh` 3D collision/raycasts + gloved-hand placeholder & `bullseye_lantern`/`revolver_webley`/`shove_parry` | `src/physics.js`, `src/weapons.js`, `src/fpRig.js`, `items.js`, `portraitClue.js`, `bag.js` |
| **4** | `feat/wing1-story-and-reactivity` | Wake-up beat, 4 mid-puzzle beats, `EVT_MOONLIGHT_THRESHOLD` hook, period copy | `src/worldEvents.js`, `src/introBeat.js`, `items.js`, `puzzle.js`, `studyParlorBuilder.js`, `chandelierBuilder.js` |
| **5** | `feat/wing2-rooms-portals-gi-chunks` | Wing 2 (`zone_d`/`zone_e`/`zone_f`), portal culling, `scene_spec.json` `rooms[]`/`portals[]`, RGBA16F GI chunks | `src/portals.js`, `src/giStream.js`, `src/wing2Builder.js`, `tools/generate_scene_spec.py`, `cpp_gi/gi_baker.cpp` |
| **6** | `feat/ai-portal-nav-wax-servant` | Sensory model, Room-Portal A* + 2D SDF steering, 7-state FSM, hit zones, safe room, `wax_servant` | `src/nav.js`, `src/ai/enemyManager.js`, `src/ai/archetypes.js`, `src/ai/soundBus.js`, `src/ai/waxPlaceholder.js` |
| **7** | `feat/wing3-campaign-loop` | Wing 3 (`zone_g`/`zone_h` 7000K/`zone_i`), dual-relic loop, `vesper_stalker` + `wing_warden`, `CAMPAIGN_MODE` | `src/wing3Builder.js`, `src/wing3Puzzles.js`, `puzzleConfig.js`, `puzzle.js`, `src/worldEvents.js`, `src/ai/archetypes.js` |
| **8** | `feat/blender-export-and-validate-tools` | Headless `bpy` batch exporter + `gltf-transform` / budget validator script | `tools/blender_export_batch.py`, `tools/compress_assets.sh`, `tools/validate_assets.mjs`, `tools/derive_pbr_maps.py` |
| **9** | `feat/reactive-metals-and-bullet-dents` | Parallax-corrected PMREM, multi-scatter GGX, anisotropy/iridescence/clearcoat/sheen/SSS + POM/RNM bullet dents & ricochets | `src/shaders.js`, `src/pmremBaker.js`, `src/decals.js`, `src/physics.js`, `src/weapons.js`, `src/main.js` |

---

## Prompt 1 — First-Person Game Feel Overhaul & Spatial Audio

- **Branch:** `feat/fp-feel-and-spatial-audio`
- **Depends on:** Current `main` (uses existing `node candlelight_test_01/engine/server.mjs` — **no Vite or npm package additions yet**)
- **Primary Files:** `engine/src/main.js`, `engine/src/walk.js`, `engine/src/sound.js`, `engine/src/interact.js`, `engine/src/panel.js`, `engine/audio/sounds.json`
- **Spec Refs:** `02_gameplay_ai_and_feel.md` §1.1–1.5, §4.1–4.4

````markdown
You are working in `candlelight_test_01/` on branch `feat/fp-feel-and-spatial-audio`.
Goal: Overhaul first-person movement/camera/viewmodel feel to a grounded Resident Evil 4 Remake / Village tempo AND upgrade `engine/src/sound.js` to native Web Audio 3D spatial acoustics (zero new npm packages). Keep the current raw ES module server (`node candlelight_test_01/engine/server.mjs`) and `../vendor/three.module.min.js` imports untouched — Vite migration happens in a later PR.

### Read First
- `candlelight_test_01/bible/02_gameplay_ai_and_feel.md` (§1.1–1.5, §4.1–4.4)
- `candlelight_test_01/engine/src/main.js` (lines 700–885, 1145–1425)
- `candlelight_test_01/engine/src/walk.js`
- `candlelight_test_01/engine/src/sound.js`
- `candlelight_test_01/engine/src/interact.js` (lines 356–420)
- `candlelight_test_01/engine/src/panel.js`
- `candlelight_test_01/engine/audio/sounds.json`

### Requirements

#### 1. Heavy Grounded Movement & Directional Caps (`main.js`, `walk.js`)
Replace `speed = shift ? 3.2 : 1.75` and symmetric `grip = 1 - Math.exp(-dt * 14)` in `main.js`:
- **Speed matrix (m/s, elliptical directional blend to avoid diagonal speed exploits):**
  - Normal Walk: fwd `1.30`, strafe `1.04` (`0.80×`), backpedal `0.85` (`0.65×`), eye `1.60`, stride `L_step = 0.66 m`
  - Tense Jog (`Shift`): fwd `2.55`, strafe `1.91` (`0.75×`), backpedal disabled (`0.85`), eye `1.56`, `L_step = 0.88 m` (gentle fatigue trim `2.55 → 2.28 m/s` after `6.0 s` continuous jog, recovers in `3.0 s` walk)
  - Crouch (`Ctrl` hold or `C` toggle): fwd `0.85`, strafe `0.72`, backpedal `0.64`, eye `1.02`, `L_step = 0.50 m`
  - ADS placeholder multiplier (for future weapon/bullseye ADS): `0.55×` walk (`0.72 / 0.62 / 0.55`), `L_step = 0.48 m`; Crouch+ADS `0.52 / 0.45 / 0.40`, `L_step = 0.42 m`
  - Expose `player.crouching`, `player.isJogging`, `player.isTurning`, and `player.stridePhi` for future modules and `__MANOR__.getPlayer()`.
- **Asymmetric inertia:**
  - Accel (`tgtLen > velLen`, aligned): `k = 8.5`
  - Release / decel (`tgtLen < 0.01`): `k = 12.5`
  - Hard pivot reversal (`align < -0.25`): `k = 16.0`
  - Stance step-down (e.g. jog → walk): `k = 11.0`
  - Crouch eye height transition: `k = 9.0`
  - Keep post-collision velocity writeback `player.vx = (nx - x) / dt` guarded by `dt > 1e-4`.
- **180° Quick-Turn:**
  - Bind `Q` (when `!freeCam`) or `S + Space` (`Space` precedence: `S` held = quick-turn, standing without `S` = reserved for `shove_parry` in Prompt 3; ignored while examining, in `uiOpen()`, or during active quick-turn).
  - Duration `T_turn = 0.34 s`, cooldown `0.60 s`, cubic ease-in-out yaw `+π`, roll bank peaking `-0.0384 rad` (`-2.2°`) at `u = 0.5`, pitch eases softly toward horizon (`0.35 * pitch`), velocity damped to `0.25×` during turn, triggers `footstep-<surface>-jog` at `u = 0.30`.
  - Mouse yaw blocked during turn; pitch allowed at `0.4×`.
  - Under `prefers-reduced-motion: reduce`, shorten to `T_turn = 0.12 s` with `0` roll.
- **Stop advancing `walkCycle` when `freeCam === true`**.

#### 2. Phase-Locked 4-Axis Figure-8 Head Bob & Idle Breathing (`main.js`)
Eliminate the `+0.471 rad/step` drift bug (`Math.sin(walkCycle * 2.0)` vs `Math.PI * 0.85`):
- Single stride phase `φ` (`player.stridePhi`): `φ += Math.PI * (walked / L_step)`.
- Fire footstep whenever `Math.floor(φ / Math.PI)` increments — guaranteed exact heel-strike trough. Alternate `leftFoot = (stepIdx % 2 === 0)` for stereo pan offset `±0.08`.
- Envelope `amp` smoothed with `k = 10` (`clamp(realSpeed / refSpeed, 0, 1.35)`):
  - Walk: `M_y = 0.022`, `M_x = 0.016`, `M_roll = 0.011`, `M_pitch = 0.0065`
  - Jog: `M_y = 0.038`, `M_x = 0.026`, `M_roll = 0.020`, `M_pitch = 0.012`
  - Crouch: `M_y = 0.011`, `M_x = 0.009`, `M_roll = 0.006`, `M_pitch = 0.0035`
- Axes:
  - `shapedY = Math.pow(Math.abs(Math.sin(φ)), 0.72) * 2.0 - 1.0` (`-1` at heel strike)
  - `bobX = Math.cos(φ) * M_x * amp`
  - `strideRoll = Math.sin(φ) * M_roll * amp`, plus damped `strafeRoll` (`-ix * (isJog ? 0.028 : 0.016)`, `k = 9.0`), applied to `camera.rotation.z` with `camera.rotation.order = 'YXZ'`
  - `bobPitch = -Math.pow(Math.max(0, Math.cos(φ * 2.0 - 0.24)), 2.0) * M_pitch * amp`
  - Heel-strike impulse spring (`ω = 18`, `ζ = 0.85`), impulse `-0.14` jog / `-0.05` walk / `-0.02` crouch, scaled `0.62×` on `rug`
- Idle breathing: `0.22 Hz` calm → `0.58 Hz` at tension `1.0`, `breathY` and `breathPitch` faded to `0.3×` while moving.
- When `!headBob` / `prefers-reduced-motion`: zero camera bob/roll/impulse/breath offsets, **keep `φ` advancing** so footsteps stay locked.

#### 3. Spring-Damped Hand / Viewmodel Turn-Lag Inertia (`main.js`)
Replace rigid camera-locked placement (`main.js:1356–1421`) with a 2nd-order semi-implicit Euler spring-damper (sub-stepped when `dt > 0.025`), keeping the existing FOV-responsive `HAND_NDC_X = 0.44`, `HAND_NDC_Y = 0.95`, `handDist` framing:
- Clamp input `dYaw/dt` and `dPitch/dt` to `±12 rad/s`.
- Tunings per held tool:
  - `candle`: `k_pos=0.011`, `k_rot=0.042`, `ω0=10.5`, `ζ=0.68`, clamp `±0.055 m / ±7°` (gravity-preserved upright `0.88–1.0×`)
  - `lantern`: `k_pos=0.015`, `k_rot=0.065`, `ω0=7.2`, `ζ=0.42`, clamp `±0.080 m / ±14°` (pendulum swing driven by horizontal accel `Δv/dt`)
  - `flashlight` (`bullseye_lantern` alias): `k_pos=0.009`, `k_rot=0.036`, `ω0=12.0`, `ζ=0.78`, clamp `±0.045 m / ±6°`
- Velocity sway: `-vx_local * 0.014 rad` roll and `-vz_local * 0.008 m` tuck.
- CRITICAL: `sharedUniforms.uHandPos` and `sharedUniforms.uHandDir` MUST be read from the **final spring-solved world transform** of the held flame/lens tip, not raw `camera.position`, so cast shadows lag naturally with the wrist.

#### 4. Control Scheme & Dev Hotkey Cleanup (`main.js`, `interact.js`, `panel.js`)
Resolve hotkey collisions in Gameplay Mode (default `true`; add Inspector Mode toggle or `Alt+` chords):
- `Ctrl` (hold) / `C` (toggle) → Crouch (Contact Shadows moves to `Alt+C` + panel)
- `Q` (or `S+Space`) → Quick-Turn (`Q` free-cam down only when `freeCam === true`)
- `R` → reserved stub for Reload (RE4 film grade moves to `Alt+R` + panel)
- `V` (or standing `Space` without `S`) → reserved stub for Shove/Parry (Debug Pass cycle moves to `Alt+V` + panel)
- `F` → stow/equip active light; `E` → interact; `Tab`/`I` → bag; `Z` → examine zoom; `H` → panel toggle; `1–8` viewpoints remain active in Inspector Mode or via `Alt+1..8` / panel buttons in Gameplay Mode (update `KEYS` legend in `panel.js` accurately).
- Keep `RMB` examine zoom working for non-aimable items (`interact.js:357`), but expose a clean hook `interact.setRmbBlocked(fn)` so Prompt 3's weapon/bullseye ADS can take over `RMB` cleanly without fighting `interact.js`.
- Check `e.altKey` properly inside `main.js:857` (currently `if (e.metaKey || e.ctrlKey || e.altKey ...) return;` drops `Alt+` chords AND `Ctrl` crouch — handle `Ctrl` crouch specifically and route `Alt+C/R/V/1..8` cleanly before returning).

#### 5. Floor-Material Lookup (`walk.js`)
Add `getFloorMaterial(x, z, roomId)` returning `'stone' | 'wood' | 'rug'` with exact runtime bounds from `02_gameplay_ai_and_feel.md` §4.1:
- Zone A (`x < 3.92`): `'stone'`
- Zone B (`x >= 3.92 && z < -5.20`): `'rug'` inside `X ∈ [5.25, 8.65]`, `Z ∈ [-10.50, -6.00]`; `'stone'` on hearth apron (`buildTudorFireplace` at `[5.96, 0, -11.40]`, `2.04 × 0.74 m` slab at `z + 0.35` → `X ∈ [4.94, 6.98]`, `Z ∈ [-11.40, -10.68]`, matching `studyParlorBuilder.js:280,1042`); otherwise `'wood'`
- Zone C (`x >= 3.92 && z >= -5.20`): `'rug'` where `(x - 6.64)^2 + (z + 2.55)^2 <= 3.312` (`r = 1.82 m`); otherwise `'wood'`
- Expose `getFloorMaterial` on the object returned by `buildWalkMap(...)` (so `window.__MANOR__.walkMap.getFloorMaterial` works).

#### 6. Native Web Audio 3D Spatial Upgrade (`sound.js`, `engine/audio/sounds.json`)
Extend `engine/src/sound.js` keeping **zero new deps** and **100% backward compatibility** with `sound.play('event')` (no opts) and all 19 existing `SOUND_EVENTS`:
- Add all new event IDs listed in `02_gameplay_ai_and_feel.md` §4.4 (surface steps `footstep-{stone,wood,rug}{,-jog,-crouch}`, `land-soft`, `crouch-cloth`, tools, weapons, enemy foley, tension loops, room ambiences `ambience-{hall,study,parlor,safe-room}`).
- Routing graph:
  - `masterGain → DynamicsCompressorNode → ctx.destination`
  - `uiGain → masterGain` (2D UI/HUD)
  - `tensionGain → masterGain` (`heartbeat-slow`, `heartbeat-fast`, `player-breath-tense`)
  - Pooled spatial voices (max `16` concurrent, priority stealing with `5 ms` fade-out): `BufferSource → voiceGain → PannerNode(HRTF, inverse, refDistance=1.6, rolloffFactor=1.35, maxDistance=38) → occFilter(BiquadFilterNode lowpass) → dryGain + wetSend`
  - Dual-slot `ConvolverNode` (`convA`, `convB`) crossfaded over `0.85 s` on room changes, supporting optional `"reverbs"` URLs from `sounds.json` **plus** a deterministic exponentially-decayed velvet-noise procedural IR fallback when `.wav` files are missing (canonical presets matching `01`/`02`: `hall 1.85s`, `study 0.75s`, `parlor 0.62s`, `safe_room 0.48s`, plus Wing 2–3 presets `cloister`, `atelier`, `rotunda`, `conservatory`, `reliquary` — read exact RT60/pre-delay values from `02` §4.2!).
  - Player footsteps (`footstep-*`) use `StereoPannerNode` (`±0.08` alternating boot) bypassing `PannerNode` distance rolloff while still feeding `wetSend` into the active room `ConvolverNode`!
  - Occlusion LPF helper mapping presets: same room `18000 Hz / 1.00`, adj open `6500 Hz / 0.85`, ajar `3200 Hz / 0.68`, closed oak `650 Hz / 0.48`, wall/locked `320 Hz / 0.30` (via `setTargetAtTime(hz, ctx.currentTime, 0.08)`).
  - Fallback rule: if `footstep-stone` (etc.) has no file in `sounds.json`, gracefully fall back to `footstep` so existing audio packs keep playing.
- Extended API returned by `createSound()`:
  - `play(name, { pos, gain = 1, pitch = 1, rateJitter = 0, roomId, occlusion = 0, priority = 1, panOffset = 0, maxDist, refDist } = {})`
  - `setListener(camera)` (sync `positionX/Y/Z`, `forwardX/Y/Z`, `upX/Y/Z` every frame with legacy `setPosition`/`setOrientation` fallback)
  - `setRoom(roomId)` (also switch `ambience-*` crossfade)
  - `setTension(t, hpNorm)` (`heartbeat-slow` 0.28→0.62, `heartbeat-fast` 0.60→0.95, `player-breath-tense`, ambience `-6 dB` / `3200 Hz` duck)
  - `duckAmbience(targetDb, sec)`
- Update `engine/audio/sounds.json` so it remains valid JSON (keep it empty `{}` or commented/documented via `engine/audio/README.md` if no `.ogg`/`.wav` files exist yet — do **not** put broken 404 filenames in `sounds.json`!).

### Non-Goals / Guardrails
- Do NOT add Vite, npm dependencies, Three.js addons, or remove `vendor/three.module.min.js`.
- Do NOT alter `shaders.js`, `gi_baker.cpp`, `scene_spec.json`, `puzzle.js` puzzle logic, or `portraitClue.js` reveal math.
- Do NOT allocate `new THREE.Vector3()` per frame inside `animate()` hot loops — reuse preallocated scratch vectors.
- Keep `window.__MANOR__` hooks backwards compatible (and add `getFeelState()` or fields on `getPlayer()` for testing).

### Verification Steps
1. Syntax check every edited JS module (using `--input-type=module` since `engine/package.json` stays `"type": "commonjs"` until Prompt 2): `for f in main walk sound interact panel; do node --input-type=module --check < "candlelight_test_01/engine/src/$f.js" || exit 1; done` and validate JSON: `node -e "JSON.parse(require('fs').readFileSync('candlelight_test_01/engine/audio/sounds.json','utf8'))"`.
2. Start `node candlelight_test_01/engine/server.mjs` and open `http://localhost:4173/engine/` in a browser / Playwright script (zero console errors, zero 404s on `sounds.json`).
3. Verify via console / Playwright:
   - `walkMap.getFloorMaterial(0, -5)` === `'stone'`, `(6.95, -8.25)` === `'rug'`, `(4.4, -8.25)` === `'wood'`, `(6.64, -2.55)` === `'rug'`, `(4.5, -2.55)` === `'wood'`.
   - Hold `W` for 1.5 s from standing → realized speed settles near `1.30 m/s` (not `1.75 m/s`); `Shift+W` ≈ `2.55 m/s`; `S` ≈ `0.85 m/s`; `Ctrl`/`C` drops `getPlayer().y` smoothly to `~1.02 m`.
   - Press `Q` → camera yaw rotates exactly `±π` over `~0.34 s` with transient roll bank and no stuck mouse yaw.
   - Rapidly flick camera yaw while holding `candle`, `lantern`, `flashlight` → `heldScreenBox()` lags smoothly behind turn and settles with zero snapping; `uHandPos` tracks the lagged tip.
   - Verify footstep trigger phase: log `(stridePhi / Math.PI) % 1` on each footstep event → strictly `~0.0` (heel-strike trough) across 20+ steps at walk, jog, and crouch speeds.
   - Check `sound.state()` includes `context`, `decoded`, `loops`, `roomId`, `activeVoices <= 16`; `sound.setRoom('study')` and `sound.setTension(0.8, 0.5)` run cleanly even with empty `sounds.json`.
   - Verify `Alt+C`, `Alt+R`, `Alt+V` still toggle contact shadows, RE4 mood, and debug passes; `capture_audit.py` (or manual screenshot of viewpoints 0, 5, 6) shows zero visual regressions.
````

---

## Prompt 2 — Lightweight Web Tooling & Blender `.glb` Pipeline

- **Branch:** `feat/vite-glb-physical-shader`
- **Depends on:** Prompt 1 merged (`PR #3` + `d1472cc`) + Wave B assets/tools merged
- **Primary Files:** `candlelight_test_01/engine/package.json`, `engine/vite.config.js`, `engine/index.html`, `engine/src/loaders.js`, `engine/src/shaders.js`, `engine/src/main.js`, all `engine/src/*.js` + `engine/lab/lab.js` import lines, `engine/audio/` → `candlelight_test_01/audio/`
- **Spec Refs:** `03_tech_and_asset_pipeline.md` §1.1–1.2, §2.1–2.2, §2.6, §3.1

````markdown
You are working in `candlelight_test_01/` on branch `feat/vite-glb-physical-shader`.
Goal: Migrate the engine to a lean Vite + ES-module toolchain with `GLTFLoader` + `MeshoptDecoder` + `KTX2Loader`, implement the hybrid `MeshPhysicalMaterial` + `onBeforeCompile` shader (`patchManorPhysicalMaterial`) fixing the 16/16 WebGL2 sampler exhaustion and enabling skeletal skinning / MikkTSpace tangents, gate `preserveDrawingBuffer` behind `?capture=1`, preserve the active starter audio pack and `engine/lab/` sandbox under Vite, and prove the `.glb` asset pipeline against the **already-committed** PoC `.glb` fixtures.

### Read First
- `candlelight_test_01/bible/03_tech_and_asset_pipeline.md` (§1.1–1.2, §2.1–2.2, §2.6, §3.1)
- `candlelight_test_01/engine/package.json`
- `candlelight_test_01/engine/server.mjs`
- `candlelight_test_01/engine/index.html`
- `candlelight_test_01/engine/src/shaders.js` (lines 1–600)
- `candlelight_test_01/engine/src/main.js` (lines 1–435, 580–625)
- `candlelight_test_01/engine/lab/lab.js` (line 1 import)
- `candlelight_test_01/assets/README.md` (canonical drop-in rules & PoC `.glb` fixtures)

### Already on `main` (Do NOT Recreate or Overwrite)
- **Prompt 1 + active starter audio pack (`PR #3` + `d1472cc`):** `engine/audio/sounds.json` is ALREADY populated from `sounds.starter.json` (`63` events + `85` `.wav` files under `engine/audio/starter/`, incl. `4` stereo IRs under `engine/audio/starter/ir/`).
- **Canonical `assets/` scaffold & PoC `.glb` fixtures (Wave B):**
  - `candlelight_test_01/assets/models/{architecture,props,pickups,viewmodel,enemies}/.gitkeep`, `candlelight_test_01/assets/textures/{tileable,baked,ktx2,lut}/.gitkeep`, and `candlelight_test_01/assets/README.md`
  - `candlelight_test_01/assets/models/props/obj_09_leaping_hare.glb` (`116.3 KB`, `2,264` tris, `0.42 × 0.42 × 1.54 m`, seated at `y = 0.0`, 2 PBR mats `carved_limestone_ashlar` & `patinated_dark_bronze`, MikkTSpace `VEC4` `TANGENT`s, `extras: { propId: 'OBJ_09', floorMaterial: 'stone' }`)
  - `candlelight_test_01/assets/models/viewmodel/test_skinned_hand.glb` (`53.9 KB`, `528` tris, `2` bones `bone_forearm`/`bone_hand`, `JOINTS_0`/`WEIGHTS_0`/`inverseBindMatrices`, `TANGENT`s, `1.0 s` `fp_test_idle` clip)
- **Pipeline & PBR tooling (Wave B):**
  - `tools/derive_pbr_maps.py` (4 dielectric `metallic` entries — `baroque_fresco_wall`, `vintage_damask_green`, `fresco_vault_ceiling`, `antique_bookshelf_spines` — are **already zeroed** and `--pack-orm` is **already implemented**) & `textures/material_manifest.json` (already updated)
  - `tools/blender_export_batch.py`, `tools/compress_assets.sh`, and `tools/validate_assets.mjs` already exist on `main`.

### Requirements

#### 1. Vite + `"type": "module"` + Lean Dependencies (`engine/package.json`, `vite.config.js`)
- Switch `candlelight_test_01/engine/package.json` to `"type": "module"`.
- Dependencies: `three` (`^0.170.0`), `meshoptimizer`, `three-mesh-bvh` (`^0.8.x` — installed now or in Prompt 3; installing here keeps lockfile settled).
- DevDependencies: `vite` (`^6.x`), `@gltf-transform/cli` (optional here if peer-heavy; needed only when running `tools/compress_assets.sh` locally).
- Add npm scripts: `"dev": "vite"`, `"build": "vite build"`, `"preview": "vite preview"`, `"copy-basis": ...` (copies `node_modules/three/examples/jsm/libs/basis/*` into `engine/public/basis/`).
- Replace all `import * as THREE from '../vendor/three.module.min.js'` across **`engine/src/*.js` AND `engine/lab/lab.js` (line 1)** with `import * as THREE from 'three'`, and remove `engine/vendor/three.module.min.js`. (Keep `engine/server.mjs` deleted or marked deprecated with clear README note; prefer clean Vite config.)
- **Migrate `engine/audio/` → `candlelight_test_01/audio/` cleanly:** Move **all** of `sounds.json`, `sounds.starter.json`, `README.md`, `STARTER_PACK.md`, and `starter/` (all `85` `.wav` files incl. `starter/ir/`) so `./audio/sounds.json` and `./audio/starter/...` keep working with **zero 404s** (preferring Opus `.webm` + `.m4a`/`.ogg` for Safari when future production audio replaces the `.wav` starter pack).
- Configure `engine/vite.config.js`:
  - **Multi-page entry:** Include `index.html` **and** `lab/material_bullet_lab.html` in `build.rollupOptions.input` (and ensure `dev`, `build`, and `preview` all serve `lab/material_bullet_lab.html` cleanly!).
  - Serve static assets cleanly so `/data/...`, `/textures/...`, `/assets/...`, and `/audio/...` resolve identically in `vite dev` and `vite preview` (use a small Vite middleware plugin in dev + copy/mount plugin or `publicDir` so `engine/data/`, `candlelight_test_01/textures/`, `candlelight_test_01/assets/`, and `candlelight_test_01/audio/` resolve cleanly with zero broken relative URLs; also ensure `lab/material_bullet_lab.html`'s `../../textures/` fetches resolve cleanly).
  - `build.assetsInlineLimit: 0` (never inline `.glb`/`.ktx2`/`.wasm`/`.bin` into JS bundles).
  - Correct MIME handling for `.glb` (`model/gltf-binary`), `.ktx2` (`image/ktx2`), `.wasm` (`application/wasm`).
- **Gate `preserveDrawingBuffer` (`main.js:232`):**
  ```js
  const captureMode = new URLSearchParams(location.search).has('capture');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: captureMode, powerPreference: 'high-performance' });
  ```
  Ensure `renderer.toneMapping = THREE.NoToneMapping` and `renderer.outputColorSpace = THREE.LinearSRGBColorSpace` so AgX runs strictly once in Pass 6 composite.

#### 2. Shared Asset Loader Singleton (`engine/src/loaders.js`)
Create `engine/src/loaders.js` exposing `createAssetLoaders(renderer)`:
- Instantiates one `GLTFLoader`, attaches `MeshoptDecoder` (from `meshoptimizer`) via `setMeshoptDecoder(MeshoptDecoder)`, and attaches `KTX2Loader` (from `three/examples/jsm/loaders/KTX2Loader.js`) pointing `setTranscoderPath('./basis/')` and calling `detectSupport(renderer)`.
- Lazy-initializes `basis_transcoder.wasm` only when a `.ktx2` texture is actually requested.
- Provides `loadGLB(url, { sharedUniforms, onProgress, materialOpts } = {})`:
  - Loads `.glb`, applies `patchManorPhysicalMaterial` to every `MeshStandardMaterial` / `MeshPhysicalMaterial` in place (preserving `map`, `normalMap`, `roughnessMap`, `metalnessMap`, `aoMap`, `emissiveMap`, `clearcoat`, `sheen`, skinning, and morph targets).
  - Copies non-colliding `userData` extras from glTF nodes (e.g. `examine`, `floorMaterial`, `dynamicShadowCaster`, `propId`).
  - Returns `null` gracefully with a single `console.warn` on 404 when an optional Blender override `.glb` is not present yet — **never crashes boot**.
- Provides `createPackedORMFromMaps(aoImg, roughImg, metalScalar)` helper (or Canvas/DataTexture packer) so existing procedural materials share **1 ORM sampler** (`R=AO, G=Rough, B=Metal`) instead of 3 separate samplers!

#### 3. Hybrid Shader Architecture — `patchManorPhysicalMaterial` (`engine/src/shaders.js`)
Implement `export function patchManorPhysicalMaterial(mat, sharedUniforms, opts = {})` using `MeshPhysicalMaterial.onBeforeCompile`:
- **Program cache key:** `mat.customProgramCacheKey = () => 'manor-phys-v1:' + flags` where `flags` encodes `isFloor`, `hasReveal`, `hasClearcoat`, `hasSheen`, `isViewmodel`, `isMetal`.
- **Keep native Three.js vertex/tangent/skinning chunks untouched** (`skinning_vertex`, `morphtarget_vertex`, `project_vertex`, `normal_fragment_begin`) so rigged hands, guns, enemies, and MikkTSpace `vTBN` tangents work natively.
- **Zero `THREE.PointLight`s in scene.** Inject pure lighting helpers from `COMMON_LIGHTING_GLSL` (`evalPointBRDF`, `evalStudyParlorLights`, `sampleMultiBounceGI`, `handCone`, `evalHandheldVPL`, `evalStudioLights`, `studioResolve`) into `#include <lights_pars_begin>`, and replace the direct/indirect accumulation in `#include <lights_fragment_begin>` / `#include <lights_fragment_end>` (and debug pass outputs 1–10).
- **Sampler budget check:** Using packed ORM (`aoMap === roughnessMap === metalnessMap`), drop `createManorSurfaceMaterial` / patched `MeshPhysicalMaterial` samplers from `16/16` down to:
  - Standard asset (wall/prop/hand/gun/enemy): **`9–10` samplers** (6–7 free headroom vs WebGL2 min 16)
  - Floor variant (`isFloor`): **`12` samplers**
  - Clue canvas (`hasReveal`): **`10` samplers** (keep exact `portraitClue.js` `uRevealMap` math — note `REVEAL_BODY` must stay in sync with `portraitClue.js:19-26`!)
- Support `opts.isViewmodel`: renders cleanly in a second depth-cleared viewmodel pass (`renderer.clearDepth()`, FOV held steady at `~52°–55°` matching `walkFov = 55°` even during `40°–46°` ADS!) sampling the current room's L1-SH GI + active handheld light + muzzle flash burst so hands/weapons match room firelight without clipping walls.
- **Keep existing custom raw `ShaderMaterial`s untouched** for optical/FX specials: `createRefractCrystalMaterial`, `createCandleFlameMaterial`, `createCharredWickMaterial`, `createHearthFireMaterial`, `createEmberBedMaterial`, `createVolumetricDustMaterial`, `createDustMotesMaterial`, `createGtaoMaterial`, `createGtaoBlurMaterial`, `createBloomExtractMaterial`, `createKawaseBlurMaterial`, `createAgxCompositeMaterial`, `createContactShadowMaterial`, `createShadowDepthMaterial`, plus `createExamineGlowMaterial`, `createWarmEmitterMaterial`, and `createAmberGlassMaterial` (emitters/glow/amber glass stay raw). For the remaining 2 surface shaders — `createOrmoluMetalMaterial` and `createMeltedBeeswaxMaterial` — either migrate them to `patchManorPhysicalMaterial` (`metalness: 0.88–0.92` / SSS-compatible) or keep them raw during P2 as long as their sampler count stays `≤ 12`.
- Migrate `createManorSurfaceMaterial` callers cleanly (either backing it with `patchManorPhysicalMaterial` via packed ORM OR migrating Zone A/B/C materials in `main.js` explicitly — keep `materials.*` keys identical so `roomBuilder.js`, `studyParlorBuilder.js`, `chandelierBuilder.js`, `bustClue.js`, and `items.js` keep working; note `bustClue.js:139` reads `materials.carvedLimestone.uniforms` so expose `.uniforms` or `userData.sharedUniforms` safely!).

#### 4. Proof-of-Concept Hero Prop Swap & Skinned Hand Smoke Test (`main.js` / `loaders.js`)
- Add a clean optional override map in `main.js` (e.g. `PROP_GLB_OVERRIDES` targeting `OBJ_09` bronze leaping hare at `[5.42, 0, -1.08]` from `assets/models/props/obj_09_leaping_hare.glb` — **already committed on `main`!** — plus a reusable `trySwapPropGLB(name, url, fallbackGroup)` helper that preserves `userData` extras and falls back cleanly if a `.glb` is absent).
- Smoke-test the real `GLTFLoader` + `MeshoptDecoder` + `patchManorPhysicalMaterial` + `USE_SKINNING` + MikkTSpace `vTBN` path by loading the **already-committed** `assets/models/viewmodel/test_skinned_hand.glb` (play its `fp_test_idle` clip via `AnimationMixer`, verify zero GL shader errors and clean bone deformation; remove/hide it from the production camera frame after verification or gate behind `?testSkin=1`!).
- Do **not** modify `tools/derive_pbr_maps.py`, `textures/material_manifest.json`, or re-encode the 89 MB raw `textures/` in this PR — those dielectric fixes and `--pack-orm` are already on `main`.

### Non-Goals / Guardrails
- Do NOT add `DRACOLoader`, `EffectComposer`, `rapier3d`, React/Tailwind, or any UI framework.
- Do NOT recreate or overwrite `assets/models/props/obj_09_leaping_hare.glb`, `assets/models/viewmodel/test_skinned_hand.glb`, `assets/README.md`, `tools/derive_pbr_maps.py`, `tools/blender_export_batch.py`, `tools/compress_assets.sh`, or `tools/validate_assets.mjs`.
- Do NOT change room coordinates, puzzle mechanics, AI, or `gi_baker.cpp` yet (that's Prompt 5).
- Do NOT break `engine/lab/material_bullet_lab.html` (only update its line-1 Three.js import to `'three'` and wire it in `vite.config.js`).
- Do NOT remove or break `bustClue.js` underside etching (`materials.carvedLimestone.uniforms`!) or `portraitClue.js` raking-light reveal.
- Do NOT break `examine.js` (`uStudio > 0.5` branch must still work in patched materials).

### Verification Steps
1. `cd candlelight_test_01/engine && npm install && npm run build` exits `0` with zero missing import errors and `.bin`/`.glb`/`.wasm` not inlined as base64.
2. Print gzipped JS bundle size from `vite build` output — confirm eager JS payload is lean (`~200–280 KB` gz, excluding lazy `basis_transcoder.wasm`).
3. Run `node candlelight_test_01/tools/validate_assets.mjs` (confirm `PASS` on `obj_09_leaping_hare.glb` and `test_skinned_hand.glb`).
4. Boot `npm run preview` (and `npm run dev`) with `?capture=1` and without `?capture=1`:
   - Confirm `renderer.getContext().getContextAttributes().preserveDrawingBuffer` is `false` without `?capture=1` and `true` with `?capture=1`.
   - Confirm `./audio/sounds.json` and all **`63/63`** starter audio events + **`4/4`** stereo IRs still decode with **zero 404s**.
   - Confirm `lab/material_bullet_lab.html` loads cleanly with **zero 404s / zero shader errors** and `window.__LAB__.getStats()` reports empty `webglErrors`/`consoleErrors`.
   - Zero WebGL shader compile warnings/errors in console; log `gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS)` / active sampler count for a standard patched material (`≤ 10`), floor (`≤ 12`), and portrait reveal (`≤ 10`).
5. Run `python3 candlelight_test_01/tools/capture_audit.py` (with updated Vite URL if needed, or equivalent Playwright capture) on viewpoints `0, 1, 2, 3, 4, 5, 6, 7`: verify visual parity against current Zone A chandelier streaks, crystal refraction, Zone B hearth, Zone C `OBJ_09` `.glb` swap, Zone C portrait raking reveal (`1147`), and `examine.js` studio render (bust underside + pocket watch).
6. Confirm `bustClue.js` and `portraitClue.js` both still work cleanly (`portraitReveal` matches GPU visually, `portraitClue()` announces after `0.7 s` hold).
7. Verify `GLTFLoader` + `patchManorPhysicalMaterial` loads both `obj_09_leaping_hare.glb` (2-material MikkTSpace swap at `[5.42, 0, -1.08]`) and `test_skinned_hand.glb` (`USE_SKINNING` + `fp_test_idle` clip) with zero GL errors.
````

---

## Prompt 3 — `three-mesh-bvh` 3D Collision & Raycasts + First-Person Gloved Hand & Period Arsenal

- **Branch:** `feat/bvh-collision-and-fp-arsenal`
- **Depends on:** Prompt 2 merged
- **Primary Files:** `engine/src/physics.js`, `engine/src/fpRig.js`, `engine/src/weapons.js`, `engine/src/items.js`, `engine/src/portraitClue.js`, `engine/src/bag.js`, `engine/src/interact.js`, `engine/src/main.js`
- **Spec Refs:** `01_world_story_and_puzzles.md` §4.3, `02_gameplay_ai_and_feel.md` §2.1–2.5, `03_tech_and_asset_pipeline.md` §1.2, §2.2

````markdown
You are working in `candlelight_test_01/` on branch `feat/bvh-collision-and-fp-arsenal`.
Goal: Replace flat mesh-traversal raycasts and prepare 3D stairs/crouch clearance with `three-mesh-bvh` (`src/physics.js`), restyle `flashlight` to the 19th-century **Brass Bull's-Eye Dark Lantern** (`bullseye_lantern` alias preserving `portraitClue.js`), and build the **25-bone First-Person Gloved Hand & Period Arsenal Framework** (`revolver_webley`, `shove_parry`, optional slots for `coach_gun` / `percussion_pistol`) with a clean articulated placeholder rig until Blender's `fp_hand_rig.glb` drops in.

### Read First
- `candlelight_test_01/bible/02_gameplay_ai_and_feel.md` (§2.1–2.5)
- `candlelight_test_01/bible/01_world_story_and_puzzles.md` (§4.3)
- `candlelight_test_01/engine/src/items.js`
- `candlelight_test_01/engine/src/portraitClue.js`
- `candlelight_test_01/engine/src/interact.js`
- `candlelight_test_01/engine/src/bag.js`
- `candlelight_test_01/engine/src/main.js` (movement, viewmodel, `setHeld`, `window.__MANOR__`)
- `candlelight_test_01/engine/src/loaders.js`

### Requirements

#### 1. `three-mesh-bvh` Physics & Raycast Module (`engine/src/physics.js`)
Build a deterministic, zero-WASM physics query module backed by `three-mesh-bvh`:
- Build a merged static collision `MeshBVH` from architectural & prop meshes (excluding held viewmodel, flames, transparent dust, crystals, and pickup items that disappear on take; support marking dynamic door leaves separately so opening doors toggles their hit state cleanly).
- Expose:
  - `moveCapsule({ pos, vel, dt, radius = 0.22, height = 1.68, crouchHeight = 1.08, crouching })` — multi-iteration capsule-vs-triangle slide using `bvh.shapecast`, plus ground-height snap (max step-up `0.28 m` for future thresholds/stairs) and **crouch-ceiling check** (prevents standing up inside low lintels!). Keep `walkMap` (`walk.js`) alive alongside `physics.js` for AI 2D SDF gradient steering and `window.__MANOR__.walkMap` test compatibility!
  - `raycastWorld(origin, dir, maxDist, { ignoreIds } = {})` — exact-triangle hit returning `{ point, normal, distance, mesh, floorMaterial }`, accelerated with `acceleratedRaycast`.
  - `hasLineOfSight(a, b, { closedDoorPlanes } = {})` — fast early-exit LOS check for future AI vision (`10 Hz`) and `interact.js` occlusion.
  - `raycastShot(origin, dir, maxDist, enemyHitZones = [])` — compares nearest world triangle against bone-attached enemy hit-zone proxies (ready for Prompt 6), returning `{ kind: 'enemy' | 'world' | 'miss', ... }`.
- Upgrade `interact.js:blocked()` and `pick()` to call `physics.hasLineOfSight` / `physics.raycastWorld` instead of raw `occRay.intersectObject(scene, true)` traversal.

#### 2. Bull's-Eye Dark Lantern Restyle (`items.js`, `portraitClue.js`, `main.js`)
Keep **zero breaking ID changes**:
- In `puzzleConfig.js`: keep `ITEM.torch = 'flashlight'`.
- In `items.js`: keep `id: 'flashlight'`, `equip: 'flashlight'`, update display `name: "Bull's-eye lantern"`, and restyle `buildFlashlight(materials)` into an 1880s cylindrical brass drum (`~0.108 m Ø × 0.175 m H`), flat oil-font base, thick convex lens bezel (`~0.068 m Ø`), vented chimney dome, two-finger rear wire strap/knuckle guard, and **animated hinged curved iron dark-shutter** child (`userData.shutterPivot`). Add optional `assets/models/viewmodel/bullseye_lantern.glb` override hook.
  - Keep it oriented nicely in the examine view and pointing down the beam axis when held.
- Shutter mechanic (`X` or `MMB`): toggles `shutterOpen` smoothly (`0.33 s`), drives shutter pivot rotation, scales `uHandCol` / beam intensity to `0` when closed (`L_tool: 0.08` stealth value exposed cleanly for Prompt 6), and plays `shutter-open` / `shutter-close` (with subtle brass click).
- **Bull's-eye ADS (`RMB` hold while equipped):** narrows beam cone (`uHandSpot` + `uHandBeamCos` optional uniform or intensity `+35%`, FOV `55° → 46°`, `0.70×` move speed) and exposes glare-cone query helper `getBullseyeGlareState()` for Prompt 6 (`vesper_stalker` stun). Note: `portraitClue.js`'s base cone `smoothstep(0.885, 0.975)` corresponds to `~25.7°` inner / `~55.5°` outer full angle (`2400 K` oil lens).
- Update `portraitClue.js:43`: accept `held === 'flashlight' || held === 'bullseye_lantern'` (and ignore reveal if `shutterClosed === true`). Exact `smoothstep(0.885, 0.975, ...)` and `graze ∈ [0.02, 0.60]` math stays **unchanged**.
- Ensure `sound.js` aliases `equip-bullseye_lantern` → `equip-flashlight` when unmapped.

#### 3. First-Person 25-Bone Rig Loader & Articulated Placeholder (`engine/src/fpRig.js`)
- Attempt to load `assets/models/viewmodel/fp_hand_rig.glb` via `loaders.loadGLB`.
- **Expected canonical 25-bone contract** (`02_gameplay_ai_and_feel.md` §2.1): `rig_root`, `sleeve_upper`, `forearm_twist`, `cuff_linen`, `hand_wrist`, `thumb_01..03`, `index_01..03`, `middle_01..03`, `ring_01..03`, `pinky_01..03`, `socket_prop`, `prop_part_a`, `prop_part_b`, `prop_hammer`, `socket_fx`.
- Build an `AnimationMixer` binding the canonical clip names from `02` §2.5 (`fp_idle_empty`, `fp_candle_*`, `fp_lantern_*`, `fp_bullseye_*`, `fp_revolver_*`, `fp_shove_parry`, `fp_shove_connect`, `fp_guard_loop`, etc.) plus optional `fp_hand_clips.json` event markers.
- **Placeholder fallback (used until Blender drops in `fp_hand_rig.glb`):** Construct a crisp, proportioned articulated procedural dark-leather gloved hand + pleated ivory linen cuff + charcoal wool greatcoat sleeve with matching `socket_prop` / `socket_fx` bone groups (and a mirrored left-hand instance for `shove_parry` and reload thumb-feeding), rendered with `patchManorPhysicalMaterial(..., { isViewmodel: true })` in a **second depth-cleared viewmodel pass** (`renderer.clearDepth()`, FOV held steady at `~52°–55°` matching `walkFov = 55°` even during `40°–46°` ADS so hands NEVER clip through walls/doors!).
- Expose `fpRig.getFxWorldTransform(outPos, outDir)` reading `socket_fx` AFTER spring-damper inertia + recoil + animation so `uHandPos`/`uHandDir` and muzzle flash always come from the real bone tip.
- Add `setWeaponRigVisible()` so `heldScreenBox()` continues to return valid NDC bounds for `candle`, `flashlight`/`bullseye_lantern`, `lantern`, and firearms.

#### 4. Period Firearm & `shove_parry` Framework (`engine/src/weapons.js`, `bag.js`, `main.js`)
Build a clean weapon state machine supporting `revolver_webley` (primary, `assets/models/viewmodel/revolver_webley.glb` override hook; placed in a temporary optional Wing 1 test pickup or via `window.__MANOR__.giveItem('revolver_webley')` / `zone_d` cabinet in Prompt 5) plus stubbed definitions for `coach_gun` (`coach_gun.glb`) and `percussion_pistol` (`percussion_pistol.glb`):
- **`revolver_webley` (1887 .455 Top-Break Revolver, procedural placeholder mesh until `.glb`):**
  - `6`-round cylinder, double-action `0.08 s` trigger stage, `0.58 s` fire cadence, base dmg `38`, headshot `2.6×`, stagger `42` (head `95`), effective `0–10 m` → `0.55×` at `22 m`, acoustic radius `24.0 m` (emit custom event `manor:sound` for Prompt 6's sound bus!).
  - **Staged interruptible reload (`R`):** open `0.75 s` → eject → `0.52 s` × missing rounds → close `0.55 s` (`4.42 s` full; `134` frames @ 30fps `≈ 4.47 s`). Pressing `Shift` (jog) or `V` (shove) cancels after any completed shell beat, keeping loaded rounds!
  - **Diegetic cylinder inspect:** tap `R` when full plays `inspect` tilt (no floating `6/6` neon HUD!).
  - **Muzzle flash:** `16.0` linear HDR amber point burst decaying in `0.065 s` + pooled spent brass shell arc (`max 6`, zero physics dep).
  - **ADS (`RMB` hold):** FOV `55° → 41°` (`k = 13`), sens `0.62×`, bob `0.22×`, turn-lag `0.35×`, move speed `0.55×`. Converging 4-hairline antique ivory/brass reticle (`θ_start = 2.6° → θ_min = 0.35°` over `0.85 s` calm standing, `+1.9°` moving, `+2.8°` shot bloom decaying `2.4°/s`) + subtle figure-8 aim sway (`sin(1.15t)`, `0.55 * sin(2.30t)`). Auto-hiding 6-dot cylinder pip strip shown **only** during ADS and fading `2.0 s` after exiting ADS.
  - **Recoil curve:** `+4.6°` pitch (`45%` climb retained until countered or `0.6 s` pause), `±1.1°` yaw, `±1.4°` roll, `0.065 m` `-Z` viewmodel kick, `+16°` rise, attack `0.045 s` cubic, settle `k_rec = 7.5`, `+1.8°` FOV punch.
  - Hitscan fires through `physics.raycastShot(...)`; wall hits trigger `bullet-impact-{stone,wood,metal}` + tiny decal mark (pooled max 32 decals).
- **Quick-slots (`1` light, `2` revolver, `3` coach_gun, `4` percussion_pistol)** active in Gameplay Mode.
- **Defensive `shove_parry` (`V` or standing `Space` without `S`; `S+Space` stays 180° quick-turn!):**
  - Left-hand palm shove `1.35 m` / `±38°`, `0.65 s` (`0.14 s` windup, `0.12 s` active, `0.39 s` recovery), `0.90 s` whiff cooldown.
  - Timed parry window `0.24 s` hook (`checkParry(incomingAttack)`) ready for Prompt 6 enemies — triggers `45 ms` hitstop freeze-frame + `parry-clang` + micro camera shake.
- **Ammo & Heal items** in `items.js` / `bag.js`: `ammo_revolver_455` (max `24` reserve), `ammo_shells_12g`, `ammo_percussion_ball`, `lamp_oil_flask` (optional Hardcore oil mode default OFF / `0` drain), `laudanum_tonic` (`+55` HP, max `100`). Note: keep **no** ammo counter required for solving any puzzle!

### Non-Goals / Guardrails
- Do NOT add `rapier3d`, `ammo.js`, or any physics WASM.
- Do NOT break `puzzleConfig.js` IDs, `portraitClue.js` reveal math, or `bag.js` 12-slot layout (stack ammo inside 1 slot or belt badge).
- Do NOT build AI enemies yet (Prompt 6) — only expose clean hit-zone/parry/sound-bus interfaces (`manor:sound`).
- Do NOT add a permanent hip-fire crosshair (only faint hover dot on interactables, converging brackets during ADS only).

### Verification Steps
1. `cd candlelight_test_01/engine && npm run build` passes cleanly; bundle stays well under budget (`~260–290 KB` gz eager JS).
2. Boot `npm run preview`:
   - Walk into walls, chandelier debris, desk, and Zone A↔B doorway: `physics.moveCapsule` slides cleanly with zero wall tunneling; crouching (`C`/`Ctrl`) lowers camera height smoothly.
   - `physics.hasLineOfSight` returns `false` across the closed dividing wall `x = 3.92` (`z = -5`) and `true` through `portal_ab` (`z = -9.2`).
3. Equip `flashlight` (Bull's-eye lantern):
   - Visual check: brass drum, convex lens, vented cap, dark shutter pivot visible in hand AND examine card; name reads `"Bull's-eye lantern"`.
   - Toggle `X`: shutter slides closed, beam disappears (`uHandCol` → 0), `portraitClue` stops accumulating while closed; reopen `X` and skim Zone C portrait (`OBJ_11`) → `1 1 4 7` reveals and `portraitClue().announced` becomes `true`.
4. Give revolver (`window.__MANOR__.giveItem('revolver_webley')` + `giveItem('ammo_revolver_455')` or press `2`):
   - Viewmodel renders in depth-cleared pass with gloved hand — push nose right up against a wall and confirm gun/hand **never** clips through the wall.
   - Hold `RMB`: FOV lerps smoothly to `41°`, antique hairline reticle converges over `0.85 s`, 6-dot strip appears; fire (`LMB`) → amber muzzle flash, recoil kick, `45%` pitch climb, wall decal + `manor:sound` radius `24.0 m` emitted.
   - Reload (`R`): interrupt mid-reload with `Shift` after 2 rounds → confirm cylinder retains exactly the 2 inserted rounds.
   - Press `V`: left gloved palm shoves forward with `0.65 s` animation and `0.90 s` whiff cooldown.
5. Inspect `getPerfStats()` — verify desktop frame time stays well inside `16.6 ms` (`60 FPS`) and draw calls stay well under `180`.
````

---

## Prompt 4 — Wing 1 Story & World-Reactivity Upgrade

- **Branch:** `feat/wing1-story-and-reactivity`
- **Depends on:** Prompt 3 merged
- **Primary Files:** `engine/src/introBeat.js`, `engine/src/worldEvents.js`, `engine/src/items.js`, `engine/src/puzzle.js`, `engine/src/chandelierBuilder.js`, `engine/src/studyParlorBuilder.js`, `engine/src/main.js`, `engine/index.html`
- **Spec Refs:** `01_world_story_and_puzzles.md` §1.1–1.6, §3.5, §4.3–4.4

````markdown
You are working in `candlelight_test_01/` on branch `feat/wing1-story-and-reactivity`.
Goal: Deliver the grounded opening wake-up beat on the Grand Hall diamond tiles, implement the scripted world-reaction event system (`EVT_CHAIN_GROAN`, `EVT_HEARTH_FLARE`, `EVT_DOOR_FOOTSTEPS`, `EVT_PORTRAIT_WHISPER`, plus `EVT_MOONLIGHT_THRESHOLD` ready for Wing 3's `portal_gh`), polish period-accurate copy and diegetic UI chrome across Wing 1, while keeping the v1 escape puzzle 100% intact.

### Read First
- `candlelight_test_01/bible/01_world_story_and_puzzles.md` (§1.1–1.6, §3.5, §4.2–4.4)
- `candlelight_test_01/engine/src/items.js`
- `candlelight_test_01/engine/src/puzzle.js`
- `candlelight_test_01/engine/src/bustClue.js`
- `candlelight_test_01/engine/src/portraitClue.js`
- `candlelight_test_01/engine/src/chandelierBuilder.js` (chain `InstancedMesh` lines 367–394)
- `candlelight_test_01/engine/src/studyParlorBuilder.js` (`updateCurtain` lines 913–982)
- `candlelight_test_01/engine/index.html` (diegetic CSS)

### Requirements

#### 1. Opening Floor Wake-Up Beat (`engine/src/introBeat.js`)
Trigger once on fresh game start (`!progress.introSeen && !captureMode && !location.search.includes('skipIntro')`):
- **Total duration `~6.0–7.5 s`**, never locks player out past standing, skipped immediately if user presses `Esc` or `Space`, and compressed to a quick clean `0.8 s` fade under `prefers-reduced-motion: reduce`:
  1. `0.0–1.5 s`: Fade from black with subtle brass tick / beeswax crackle audio trigger (`sound.play('watch-tick')` optional + `ambience-hall`).
  2. `1.5–3.8 s`: Low-angle first frame at `[0.00, 0.24, -1.20]` facing `-Z` straight down the diamond basalt/limestone runway toward the collapsed chandelier (`1950K–2120K` elongated specular streaks), faint peripheral plaster-dust vignette.
  3. `3.8–5.5 s`: Gloved left hand (`fpRig`) braces flat on cold tile, right hand lifts slightly; camera rolls gently and rises through a weighted push-up to standing eye height (`Y = 1.60 m` baseline matching Prompt 1, facing `-Z`). At `Z = 0.00` behind the player, trigger heavy iron bolt thud (`door-locked` or `door-bolt`).
  4. `5.5 s+`: Seamless handoff directly into player control with chamberstick (`candle`) warmed in the lower right corner (`setHeld('candle')` if in bag). **Zero popup tutorials, zero center-screen modals, zero objective arrows.**
- Persist `introSeen: true` in `localStorage['manor-progress']` so reloads/audit scripts skip cleanly.

#### 2. World-Reaction Event System (`engine/src/worldEvents.js`)
Create a persistent once-per-playthrough event bus (`progress.worldEvents = {}` saved in `localStorage['manor-progress']`, dispatched via `window.dispatchEvent(new CustomEvent('manor:worldEvent', { detail: { id } }))` and controllable via `window.__MANOR__.triggerWorldEvent(id)` + `worldEventState()`):
1. **`EVT_CHAIN_GROAN`** (`zone_a`):
   - Trigger: Player re-enters `zone_a` (`x < 3.80`) from `zone_b` after `progress.drawerOpen || bag.includes('key')`.
   - Reaction: Refactor `chandelierBuilder.js` so the overhead suspension chain (`chainInst`, anchor near `[-0.12, 5.82, -5.78]`) sits inside a named pivot group (`chainPivot`) that sways `±1.8°` for `2.4 s`, upper crown dips `2 cm`, and a burst of pale lime-dust particles drifts downward through the chandelier rays. Spatial audio cue high at `Y = 5.6 m` (`chain-groan` / fallback creak, `priority: 2`).
2. **`EVT_HEARTH_FLARE`** (`zone_b`):
   - Trigger: Player peels tape off `pick` beneath the leaning faceless bust (`bustClue.js` emits `manor:give` `'pick'`).
   - Reaction: Multiply `sharedUniforms.uHearthFlicker` envelope (`×1.65` deep `1840K` orange surge for `0.6 s` → plunge `×0.32` ember breath for `1.4 s` → smooth recovery over `2.0 s`). Spatial chimney-draft cue at hearth `[5.98, 0.56, -10.88]`.
3. **`EVT_DOOR_FOOTSTEPS`** (`zone_a` / `zone_d`):
   - Trigger: Player approaches within `2.2 m` of closed west hall recess `portal_ad` (inner `zone_a` wall face at `[-3.80, *, -9.20]`; wall center `x_wall = -3.92`) after `CLUE.letter` is recorded or `progress.boxOpen`.
   - Reaction: Shudder door leaf (or west recess shutter mesh) `3 mm`, rattle brass plate once, puff threshold dust along bottom sill, fire **3 slow heavy wet-stone footsteps** spaced `0.78 s` apart spatially behind the door (`x = -4.6`, occlusion preset `'closed_oak'`), ending with one brass latch turn test.
4. **`EVT_PORTRAIT_WHISPER`** (`zone_c`):
   - Trigger: First time `portraitClue` exceeds `reveal > 0.65` for `≥ 0.4 s`.
   - Reaction: Expose an impulse method `impulseCurtain(force)` on `studyParlor.updateCurtain` (from `studyParlorBuilder.js`) so the champagne velvet curtain billows inward `0.08 m` as from a sudden draft; dim Zone C beaded pendant light `25%` for `0.9 s`; fire quiet spatial silk-rustle / breath cue along the south wall (`[6.65, 2.0, -0.25]`; `OBJ_11` frame sits at `Z = -0.07` per `studyParlorBuilder.js:717`, canvas at `Z = -0.095` per `portraitClue.js:9`).
5. **`EVT_MOONLIGHT_THRESHOLD`** (ready for Wing 3 `portal_gh` — **keep Wing 1 0% sky/moon pure!**):
   - Implement the reusable directional `7000K` cold moonlight slab/uniform effect (`uMoonEnabled`, `uMoonColor = (0.62, 0.76, 1.0)` linear `7000K`, `uMoonDir`, `uMoonOrigin`, `uMoonExtent`, projecting pale silver dust scatter & `3.5 m` floor slab + subtle exposure auto-balance + glasshouse wind/water-drop audio cue).
   - Register the handler inside `worldEvents.js` bound to `portal_gh` (in Prompt 7) AND callable right now via `window.__MANOR__.triggerWorldEvent('EVT_MOONLIGHT_THRESHOLD')` (with a clean `resetWorldEvent(id)` dev helper) so its optics and color-temperature shock vs `1950K` candlelight can be verified without adding exterior sky light to Wing 1 during normal play!

#### 3. Period-Accurate Copy & Diegetic UI Polish (`items.js`, `puzzle.js`, `index.html`)
- Audit every string in `items.js` and `puzzle.js` against `01_world_story_and_puzzles.md` §4.4:
  - Ensure `flashlight` copy uses **Bull's-eye lantern** (no mention of modern "torch" / "flashlight" / "LED" in player-facing text).
  - Ensure `letter`, `nudge`, `bust-underside`, `portrait-digits`, `watch-time` preserve the **19th-century literary voice** (zero banned words: *torch, flashlight, dark lantern, shutter, numbers, digits, code, password, pick, key item, shine a light, click, rotate, interact, trigger, button, puzzle*).
  - Ensure mechanical/system lines (`doorLocked`, `pickDoor`, `noFit`, `boxWrong`) stay plain, crisp, single-line.
- Verify `index.html` diegetic panel palette aligns cleanly with `rgba(14, 11, 8, 0.86)`, hairline tarnished-brass border `#8a6d3c`, serif headings, cream-parchment ink `#e9dfc6` — zero center-screen modals.
- Register new optional sound event IDs used by world beats (`chain-groan`, `hearth-flare`, `door-footstep-wet`, `portrait-whisper`, `moonlight-wind`, `watch-tick`, `door-bolt`) in `sound.js` `SOUND_EVENTS` (silent if unmapped, falling back gracefully where helpful).

### Non-Goals / Guardrails
- Do NOT break Wing 1's **0% daylight / 0% sky light / 0% moonlight** rule in normal gameplay — `EVT_MOONLIGHT_THRESHOLD` only fires if explicitly triggered on `portal_gh` (Prompt 7) or via `__MANOR__.triggerWorldEvent(...)` during visual QA.
- Do NOT alter `CODE = '1147'`, `CLUE.*` IDs, or the 8-step Wing 1 puzzle solution.
- Do NOT lock camera control during mid-puzzle world-reaction beats (`EVT_CHAIN_GROAN`, `EVT_HEARTH_FLARE`, `EVT_DOOR_FOOTSTEPS`, `EVT_PORTRAIT_WHISPER` — player keeps 100% control!).
- Keep `localStorage['manor-progress']` backwards compatible with v1 saved JSON objects (default missing `introSeen` / `worldEvents` cleanly).

### Verification Steps
1. `cd candlelight_test_01/engine && npm run build` exits `0`.
2. Clear `localStorage['manor-progress']` and load `npm run preview` (`http://localhost:4173/`, or `npm run dev` at `http://localhost:5173/`):
   - Opening wake-up beat runs `~6–7 s` from `[0, 0.24, -1.20]` rising to standing eye height `Y = 1.60 m` with gloved hand push-up; pressing `Esc` skips cleanly; reload skips cleanly because `introSeen: true` persisted.
3. Verify each world-reaction event fires **once**, persists in `localStorage`, and never locks camera:
   - `window.__MANOR__.triggerWorldEvent('EVT_CHAIN_GROAN')` → screenshot confirms chain sway + dust drift in `zone_a`.
   - Peel tape on bust underside (`bustClue.js`) → `EVT_HEARTH_FLARE` fires and `uHearthFlicker` visibly spikes `~1.65×` → dips `~0.32×` → recovers.
   - Walk within `2.2 m` of `[-3.80, 1.6, -9.20]` after reading letter → `EVT_DOOR_FOOTSTEPS` triggers once.
   - Trigger `portraitClue` reveal `> 0.65` for `0.4 s` → `EVT_PORTRAIT_WHISPER` billows curtain inward `~0.08 m` and dims pendant `25%` for `0.9 s`.
   - Trigger `EVT_MOONLIGHT_THRESHOLD` → capture screenshot verifying crisp `7000K` cold silver contrast against `1950K` firelight, then verify reset leaves Wing 1 100% warm-only.
4. Run a full Wing 1 playthrough test (via Playwright or manual): letter → bust flip → pick → drawer → portrait reveal → `1147` → key → `portal_exit` end card still completes cleanly.
5. Check `items.js` / `puzzle.js` clue text with `rg` for banned modern terms inside literary clues.
````

---

## Prompt 5 — Multi-Room Architecture, Portal Streaming & RGBA16F GI Chunks (Wing 2)

- **Branch:** `feat/wing2-rooms-portals-gi-chunks`
- **Depends on:** Prompt 4 merged
- **Primary Files:** `tools/generate_scene_spec.py`, `engine/data/scene_spec.json`, `engine/cpp_gi/gi_baker.cpp`, `engine/src/portals.js`, `engine/src/giStream.js`, `engine/src/wing2Builder.js`, `engine/src/shaders.js`, `engine/src/physics.js`, `engine/src/main.js`
- **Spec Refs:** `01_world_story_and_puzzles.md` §2.1–2.4, §3.3 (Act II), §4.1–4.2; `03_tech_and_asset_pipeline.md` §2.3–2.6

````markdown
You are working in `candlelight_test_01/` on branch `feat/wing2-rooms-portals-gi-chunks`.
Goal: Upgrade `scene_spec.json` and `gi_baker.cpp` to multi-room **L1-SH RGBA16F chunked GI** + Wavefront `.obj` proxy support, replace hardcoded `wallX = 3.92` culling/leak guards with analytical doorway portal visibility culling (`src/portals.js`), reconcile the Zone B/C bounds doc mismatch cleanly against `scene_spec.json`, and build **Wing 2** (`zone_d` Cloister, `zone_e` Steward's Hearth SAFE ROOM, `zone_f` Mason's Atelier + Act II puzzle).

### Read First
- `candlelight_test_01/bible/01_world_story_and_puzzles.md` (§2.1–2.4, §3.3 Act II, §4.1–4.2)
- `candlelight_test_01/bible/03_tech_and_asset_pipeline.md` (§2.3–2.6)
- `candlelight_test_01/tools/generate_scene_spec.py`
- `candlelight_test_01/engine/data/scene_spec.json` (note: currently uses top-level `zones`, `gi_grid`, `chandelier`, `zone_b_lights`, `zone_c_lights` — preserve those for backward compatibility while adding `rooms[]` & `portals[]`!)
- `candlelight_test_01/engine/cpp_gi/gi_baker.cpp` (lines 470–920)
- `candlelight_test_01/engine/src/shaders.js` (`doorwayVisibility`, `sampleMultiBounceGI`)
- `candlelight_test_01/engine/src/main.js` (GI loading lines 106–136, 245–270; VPL solver 162–221)

### Requirements

#### 1. Canonical `scene_spec.json` Upgrade (`tools/generate_scene_spec.py`)
Lock **runtime canonical bounds** (reconciling `studies/01_3d_dimensions_and_layout.md` nominal Zone B `X:[3.80,9.60] Z:[-12.00,-5.20]` & Zone C `X:[3.80,9.00]` with a clear comment citing the `+0.24 m` East Hall partition wall at `X ∈ [3.80, 4.04]`):
- Add `rooms[]` (all 6 Wing 1 + Wing 2 rooms now, with Wing 3 reserved/flagged `enabled: false` until Prompt 7 — **zero overlapping volumes**, `0.24 m` shared walls):
  - `zone_a`: `X[-3.80, +3.80] Z[-11.40, 0.00] Y[0, 4.60/5.85]`
  - `zone_b`: `X[+4.04, +9.84] Z[-11.40, -5.20] Y[0, 3.70]`
  - `zone_c`: `X[+4.04, +9.24] Z[-5.20, 0.00] Y[0, 3.65]`
  - `zone_d`: `X[-7.24, -4.04] Z[-11.40, -1.00] Y[0, 3.60]`
  - `zone_e` (SAFE ROOM, `safe_room: true`): `X[-12.04, -7.48] Z[-5.60, -1.00] Y[0, 3.10]`
  - `zone_f`: `X[-13.44, -7.48] Z[-11.40, -5.84] Y[0, 4.10]`
- Add `portals[]` with exact metric bounds (`01` §2.4):
  - `portal_ab` (`zone_a ↔ zone_b`, `x_wall=3.92`, `Z[-9.80,-8.60]`, `Y[0,2.58]`, `open`)
  - `portal_bc` (`zone_b ↔ zone_c`, `z_wall=-5.20`, `X[4.70,8.60]`, `Y[0,3.25]`, `open` — `0.24 m` interior archway panel centered at `Z = -5.20`, `0.00 m` room-bounds gap per `studyParlorBuilder.js:1051`)
  - `portal_ad` (`zone_a ↔ zone_d`, `x_wall=-3.92`, `Z[-9.80,-8.60]`, `Y[0,2.58]`, `locked`, `keyId: 'key'`)
  - `portal_de` (`zone_d ↔ zone_e`, `x_wall=-7.36`, `Z[-4.40,-3.30]`, `Y[0,2.30]`, `closed`, `safe_seal: true`)
  - `portal_df` (`zone_d ↔ zone_f`, `x_wall=-7.36`, `Z[-10.40,-9.20]`, `Y[0,2.50]`, `closed`)
  - `portal_ef` (`zone_e ↔ zone_f`, `z_wall=-5.72`, `X[-10.20,-9.10]`, `Y[0,2.35]`, `bolted`, `unboltSide: 'zone_f'`)
  - `portal_dg` (`zone_d ↔ zone_g`, `z_wall=-11.52`, `X[-6.20,-5.00]`, `Y[0,2.40]`, `locked`, `keyId: 'mason_key'` — solid closed door leaf until Prompt 7)
  - `portal_exit` (`zone_a → exterior`, `z_wall=0.00`, `X[-0.52,+0.52]`, `Y[0,2.28]`, `locked`)
- Keep existing `room`, `zones`, `gi_grid`, `chandelier`, `zone_b_lights`, `zone_c_lights` intact so nothing breaks during transition, and add `gi_chunks` metadata per room (`nx, ny, nz, min, max, format: 'rgba16f', sh_order: 1`).
- Also add Wing 2 light definitions (`zone_d_lights`, `zone_e_lights`, `zone_f_lights` including `zone_f`'s single `7000K` cracked clerestory moonlight slit at ~15–30% of firelight EV!).

#### 2. `gi_baker.cpp` Per-Room L1-SH `RGBA16F` + `.obj` Proxy Reader
Extend `candlelight_test_01/engine/cpp_gi/gi_baker.cpp` (keep **zero external C++ deps**, pure C++20 + OpenMP):
- Add CLI flags: `--spec <path>`, `--room <room_id>`, `--format f16|f32` (default `f16` for chunked output, preserving legacy monolithic bake when no `--room` flag is passed!).
- Keep **L1-SH (4 coeffs/channel)** and write IEEE-754 **Half-Float (`uint16_t` `RGBA16F`)** to `engine/data/gi/<room_id>_sh_{r,g,b}.bin` + optional `<room_id>_sh_dyn.bin` (hearth / moonlight dynamic channel).
- Add a compact ~50-line Wavefront `.obj` + `usemtl` parser reading optional `assets/blender_src/proxies/<room_id>_gi.obj` (looking up albedo RGB from `textures/material_manifest.json`); when absent, generate built-in architectural box shells matching `rooms[]` bounds in `scene_spec.json` for Wing 2 (`zone_d`, `zone_e`, `zone_f`) and keep existing `build_manor_geometry()` for Wing 1!
- Convert `floor_caustic_ao.bin` to `RGBA16F` (`768 KiB` vs `1,536 KiB` Float32).
- Compile & run the baker for `zone_a`..`zone_f` so real `engine/data/gi/*.bin` chunks are committed and loaded by the engine.

#### 3. Runtime Portal Culling & GI Streaming (`src/portals.js`, `src/giStream.js`, `shaders.js`)
- **`src/portals.js`:**
  - `locateRoom(pos)` with `0.05 m` doorway hysteresis.
  - Recursive NDC frustum-clip portal traversal (max depth `3` rooms); closed solid doors **immediately halt traversal** (`roomGroup.visible = visibleSet.has(room.id)`). Also hides non-visible room volumetric cones, dust motes, and candle flames.
  - Tracks door state mutations (`setPortalState(portalId, state)`) synced across rendering, physics, sound occlusion (`sound.setRoom` / door muffle!), and Prompt 6 AI nav.
  - Replaces hardcoded `x = 3.92` in `main.js:computeDynamicHandheldVPL` and `shaders.js:doorwayVisibility` / `sampleMultiBounceGI` with active-room box bounds + per-room GI bounds (`uGiMin`/`uGiMax`) + smooth `0.25 m` blend across open portals (max `2` neighbor bleed lights).
- **`src/giStream.js`:**
  - Uses `THREE.HalfFloatType` + `THREE.LinearFilter` (mandatory linear filtering in WebGL2 — fixes the legacy `NearestFilter` fallback bug forever!).
  - Keeps `activeRoom` + `1-hop` connected rooms loaded in `Data3DTexture`s; prefetches `2-hop` rooms via `requestIdleCallback` / background `fetch`.
  - Updates `sharedUniforms.uGiShR/G/B/Hearth` and `uGiMin/Max` when crossing room thresholds; updates `floorCausticAo` to `HalfFloatType`.

#### 4. Wing 2 Architectural Build & Act II Puzzle (`src/wing2Builder.js`, `puzzle.js`)
Build `zone_d`, `zone_e`, and `zone_f` using **only the 6-material palazzo palette** (`01` §4.1, reusing existing PBR textures & `patchManorPhysicalMaterial` — zero neon/modern materials):
- **`zone_d` (Portrait & Servants' Cloister):** Narrow ribbed-arch stone corridor (`3.20 × 10.40 m`), sparse dying `2000K–2200K` wall sconces, heavy shadow pockets, walnut wainscot cabinet at `[-6.95, 1.05, -6.40]` holding the optional **`revolver_webley`** + **`ammo_revolver_455`** pickup (`4` rounds), requisition slate (`CLUE.workman_fled`). Connect `portal_ad` (solid swinging oak door with double-bow escutcheon; opens in `'full'` mode or via dev toggle / test portal unlocker so Wing 2 is explorable right now while keeping v1 demo `key → portal_exit` working!).
- **`zone_e` (Steward's Hearth — SAFE ROOM):** Warm intimate aged-oak room (`4.56 × 4.60 m`), cast-iron brazier + tallow desk lamp (`1900K–2200K`), **Wax-Sealed Save Ledger** (saves snapshot + toast `"Ledger sealed."`), Item Trunk stub, safe-room door `portal_de` (auto-latches gently when closed), `sound.setRoom('safe_room')`, subtle `sting-safe-room` trigger on first entry.
- **`zone_f` (Mason's Atelier & Workshop):** Dusty stone slabs + sawdust patches (`5.96 × 5.56 m`), `2100K` bench lantern + **1× `7000K` cracked clerestory moonlight slit** (cool sculptural rim `~20%` of firelight EV), **Shortcut 1** bolted oak door `portal_ef` (`zone_f → zone_e`, permanently unbolts from Atelier side!), drafting trestle with **soot-blackened Blueprint Slate (`target_slate`)** using the exact same `portraitClue`-style raking-light shader math (`graze ∈ [0.02, 0.60]`, `CLUE.atelier_slate`), and **Cracked Hare Bust Mold** on the 3rd plaster shelf whose 3D examine underside/rear-left haunch lets the player pull two brass pins to extract **`mason_key`** (`CLUE.mold_seam` — zero soft lock even if slate is skipped!).
- Register all Wing 2 static geometry & dynamic door leaves in `physics.js` BVH and add `walk.js` floor-material bounds (`zone_d`: `stone`, `zone_e`: `wood` + hearth rug `rug`, `zone_f`: `stone`).
- Add `window.__MANOR__.portalState()`, `setPortalState(id, state)`, `getCurrentRoom()`, and `teleportToRoom(id)` for automated testing.

### Non-Goals / Guardrails
- Do NOT build Wing 3 rooms (`zone_g`, `zone_h`, `zone_i`) yet — keep `portal_dg` visually closed/locked with its iron warded escutcheon.
- Do NOT add AI enemies yet (Prompt 6).
- Do NOT break v1 demo mode (`key` still opens `portal_exit` until `CAMPAIGN_MODE` switches to `'full'` in Prompt 7; allow reaching Wing 2 for QA via `?wing2=1` OR `setPortalState('portal_ad', 'open')`).
- Do NOT leave `NearestFilter` fallback active on `HalfFloatType` GI textures.

### Verification Steps
1. Compile & bake GI chunks:
   ```bash
   g++ -O3 -std=c++20 -fopenmp candlelight_test_01/engine/cpp_gi/gi_baker.cpp -o /tmp/gi_baker
   for r in zone_a zone_b zone_c zone_d zone_e zone_f; do /tmp/gi_baker --spec candlelight_test_01/engine/data/scene_spec.json --room "$r" --format f16; done
   ```
   Confirm chunk files exist in `engine/data/gi/` and total Wing 1–2 GI + `floor_caustic_ao.bin` size dropped ~50% vs legacy `2.6 MB`.
2. `cd candlelight_test_01/engine && npm run build` passes cleanly; `scene_spec.json` validates zero overlapping room AABBs (`zone_a..zone_f`).
3. Boot `npm run preview`:
   - Confirm GI textures report `type === THREE.HalfFloatType` and `minFilter === THREE.LinearFilter`.
   - Open `portal_ad` via `?wing2=1` or `setPortalState('portal_ad', 'open')` and walk `zone_a → zone_d → zone_e → zone_d → zone_f → portal_ef → zone_e`: verify zero wall leaks, smooth GI chunk transitions, portal culling hides `zone_a`/`zone_b`/`zone_c` when doors shut (`getPerfStats().calls` drops noticeably inside closed `zone_e`).
   - Verify `zone_f` shows a crisp subtle `7000K` moonlight slit rim contrasting `2100K` bench lantern.
   - Verify Act II puzzle: Bull's-eye raking light reveals `target_slate` (`CLUE.atelier_slate`); rotating Cracked Hare Bust Mold pulls pins and grants `mason_key` (`CLUE.mold_seam`); unbolting `portal_ef` connects straight back into `zone_e`.
   - Save Ledger in `zone_e` writes `localStorage['manor-progress']` cleanly and survives reload.
4. Confirm v1 Wing 1 demo path (without `?wing2=1`) still solves `key → portal_exit` end card cleanly.
5. Verify FPS / draw calls stay within budget (`≤ 180` draw calls, `60 FPS` desktop).
````

---

## Prompt 6 — AI Enemy System, Room-Portal Navigation & `wax_servant`

- **Branch:** `feat/ai-portal-nav-wax-servant`
- **Depends on:** Prompt 5 merged
- **Primary Files:** `engine/src/nav.js`, `engine/src/walk.js`, `engine/src/ai/soundBus.js`, `engine/src/ai/archetypes.js`, `engine/src/ai/enemyManager.js`, `engine/src/ai/waxPlaceholder.js`, `engine/src/main.js`, `engine/src/weapons.js`
- **Spec Refs:** `02_gameplay_ai_and_feel.md` §3.1–3.6, §4.2–4.3; `03_tech_and_asset_pipeline.md` §1.2, §2.6

````markdown
You are working in `candlelight_test_01/` on branch `feat/ai-portal-nav-wax-servant`.
Goal: Implement the lightweight custom navigation system (`src/nav.js`: Room-Portal A* + per-room 2D SDF gradient steering + BVH whisker avoidance — zero heavy WASM nav libraries), the full light/shutter/sound sensory model, the 7-state survival-horror AI FSM with bone-attached hit zones and safe-room de-aggro/backoff rules, and ship the first palazzo enemy archetype: **`wax_servant`** (with articulated placeholder rig until `wax_servant.glb` drops in).

### Read First
- `candlelight_test_01/bible/02_gameplay_ai_and_feel.md` (§3.1–3.6, §4.2–4.3)
- `candlelight_test_01/bible/03_tech_and_asset_pipeline.md` (§1.2 navigation table, §2.6 enemy budgets)
- `candlelight_test_01/engine/src/walk.js`
- `candlelight_test_01/engine/src/portals.js`
- `candlelight_test_01/engine/src/physics.js`
- `candlelight_test_01/engine/src/weapons.js`
- `candlelight_test_01/engine/src/sound.js`

### Requirements

#### 1. Custom Room-Portal A* + Per-Room 2D SDF Steering (`engine/src/nav.js`)
Zero npm nav dependencies (`~3 KB` JS):
- Refactor `walk.js`'s Felzenszwalb-Huttenlocher exact EDT (`distanceField`) so it builds **per-room 2D SDF grids** (`CELL = 0.03–0.04 m`, `BAND_LO = 0.15 m`, `BAND_HI = 1.75 m`) keyed by `roomId` (preserving legacy `buildWalkMap` export!).
- **Tier 1 — Room-Portal Graph A\*:**
  - Nodes = `spec.rooms[]`, edges = `spec.portals[]` (state `'open' | 'closed' | 'locked' | 'bolted' | 'safe_seal'`).
  - `wax_servant` & `wing_warden` may traverse `open` and unlocked `closed` portals (plays `open_door` for `1.2 s` before stepping through); **NO enemy** may traverse `locked`, `bolted`, or `safe_seal` Safe Room portals (`cost = Infinity`).
  - Support ramp-edge height hook `(x, z) -> lerp(y0, y1, t)` for vertical transitions.
  - Re-plan **only** when target room changes or a portal state flips (`portals.onChange`).
- **Tier 2 — Intra-Room Steering (20 Hz tick, 60 Hz velocity smoothing):**
  - Steer toward `nextPortal.center` (funneling tightly within `1.2 m` of doorway jambs!) or `targetPos` in same room.
  - Per-room 2D SDF gradient repulsion when `clearance < radius + 0.25 m`.
  - 3-ray local whisker fan (`0°`, `±32°`, length `1.35 m`) via `physics.raycastWorld` to dodge desks/tea tables.
  - Enemy-to-enemy separation push inside `1.0 m`.
  - Stuck detector: if `< 0.15 m` moved in `1.2 s` during `Chase`/`Investigate`, inject `0.8 s` alternating tangential detour bias; after 2 retries fall back to `Investigate` last valid node.

#### 2. Cross-Room Sound Bus (`engine/src/ai/soundBus.js`)
- Listen for `manor:sound` events (`{ x, y, z, roomId, radius, priority, sourceTag }`) emitted by footsteps (material-aware! `rug` halves noise per `02` §3.3B table!), shutter snaps (`4.0 m`), doors (`8.5 m`), reloads (`4.8 m`), `revolver_webley` (`24.0 m`), `coach_gun` (`34.0 m`), `percussion_pistol` (`26.0 m`), world events.
- Compute portal-path distance (NOT straight Euclidean through masonry!) with door attenuation:
  - Open portal: `1.00×` radius
  - Closed unlocked oak door: `0.58×`
  - Locked heavy door / solid wall: `0.32×`
- Trigger enemy hearing if `perceivedDist <= event.radius * doorAtten * enemy.hearingMult`.

#### 3. Light/Shutter Sensory Model, 7-State FSM & Hit Zones (`engine/src/ai/enemyManager.js`, `archetypes.js`)
- **Hard cap:** **4 simultaneous active** enemies; inactive-room enemies exist strictly as lightweight records `{ id, arch, roomId, hp, patrolIdx, state }` (`0` skinning, `0` draw calls).
- **Tick staggering:** Sensory (`V`, raycasts) at **`10 Hz`** round-robin (`1` enemy/frame mod 4); steering at **`20 Hz`**; animation/velocity lerp at **`60 Hz`**.
- **Visual Detection Equation `V(e, p)`:**
  - Horizontal FOV check + `physics.hasLineOfSight(enemyEyePos, playerChestPos)`.
  - `I_vis = clamp(I_room(p) + L_tool(held, shutter), 0.06, 1.25) * C_stance` (read `I_room(p)` from zone tag or L0 band of baked GI volume; `L_tool`: unlit `0.00`, bull's-eye closed `0.08`, open facing away `0.22`, open facing enemy `< 45°` `0.95`, candle `0.85`, lantern `1.00`; `C_stance`: standing `1.00`, crouch `0.58`).
  - `V = I_vis * (1 - pow(d / sightRange, 1.4))`.
  - Suspicion `S`: if `V >= 0.20`, `S += dt * (0.45 + 1.85 * V) * archSightGain`; else `S = max(0, S - dt * 0.18)`. Enter `Suspicious` from `Patrol` at `V >= 0.25` (check unified threshold in `02` §3.2–3.3).
  - Bull's-eye ADS glare check (`held === 'flashlight' || 'bullseye_lantern'`, shutter open, `isADS`): accumulate `glareAccum` for `0.32 s` when `glare > 0.65 && facingPlayer > -0.34` → `blind_recoil` (`0.8 s` on `wax_servant`, `3.2 s` on `vesper_stalker`).
- **7-State FSM** (`Patrol`, `Investigate`, `Suspicious`, `Chase`, `Attack`, `Staggered`, `Downed`): exact timers & hysteresis from `02` §3.2 (`8.0 s` investigate scan, `5.5 s` decay, `4.0 s` LOS grace in chase, `0.6 s` post-stagger anti-stunlock, `Downed` disables body radius so doorways never block!).
- **Safe-Room Aggro Barrier (`zone_e` / `safe_seal`):**
  - When player enters `zone_e` (`+0.3 m` deep), cap `S = 0.2`, decay `tension → 0.0` over `4.0 s`, play `sting-safe-room` + `ambience-safe-room`, chasing enemies halt `1.5 m` outside `portal_de`, wait `4.0 s` rattling handle once, then transition `Suspicious → Patrol` toward a **backoff node `≥ 7.5 m` away** (zero spawn camping!).
- **Bone-Attached Hit-Zone Proxies (`userData.enemyId`, `userData.hitZone`):**
  - `head` (`2.6×` dmg / `2.3×` stagger), `torso` (`1.0×` / `1.0×`), `upper_arm_*` (`0.85×` / `1.25×`, interrupts windup), `thigh_*`/`shin_*` (`0.80×` / `1.85×`, forces `stagger_leg` `2.4 s` + `-35%` speed for `10 s`).
  - Wire directly into `weapons.js` `raycastShot` and `shove_parry` (regular shove pushes `0.95 m`, `8` dmg, `45` stagger; timed parry `0.24 s` before strike lands triggers `45 ms` hitstop + `Staggered` `2.6 s`).
- **Player HP & Damage (`0–100 HP`):**
  - Hits apply `hitStunTimer` slow (`k=20`, `0.25×` speed), `player-hurt` audio, subtle crimson vignette edge pulse (zero screen-blocking UI), and clean reload-from-Safe-Room / checkpoint option on `0 HP`. `laudanum_tonic` restores `+55 HP`.
- **Dynamic Tension Audio Wiring:** Drive `sound.setTension(tension, playerHP / 100)` every frame using the exact formula in `02` §4.3 (`proxTerm`, `stateTerm`, `hpTerm`, `darkTerm`, zeroed inside Safe Room).

#### 4. First Enemy Archetype: `wax_servant` (`src/ai/archetypes.js`, `src/ai/waxPlaceholder.js`)
- Stats from `02` §3.1: `110 HP`, stagger `80`, patrol `0.78 m/s`, chase `1.65 m/s`, sight `10 m / 110°`, hearing `1.00×`, swipe `1.5 m / 0.62 s windup / 24 HP`, flinches `0.8 s` on first ADS bull's-eye glare.
- Loads `assets/models/enemies/wax_servant.glb` via `loaders.loadGLB` if present; otherwise constructs a readable, creepy articulated placeholder (stooped `1.72 m` livery figure, fused dripping beeswax mounds, 2 dim flickering shoulder tapers casting tiny local warm orange glow) using `patchManorPhysicalMaterial` and canonical animation clips (`wax_idle`, `wax_walk`, `wax_investigate`, `wax_chase`, `wax_attack_windup`, `wax_attack_strike`, `wax_stagger_head`, `wax_stagger_leg`, `wax_blind_recoil`, `wax_down_loop`, `wax_death`, `wax_open_door`).
- Spawn **1 `wax_servant`** patrolling `zone_d` (Wing 2 Cloister) and **1 optional** patrolling `zone_f` (far side of Atelier, never trapping the `mason_key` shelf!). Also keep `zone_a..zone_c` enemy-free in Wing 1 / v1 demo mode!
- Spatial 3D HRTF audio emitters: `enemy-wax-step`, `enemy-wax-groan`, `enemy-wax-attack`, `enemy-wax-stagger`, `enemy-wax-down` routed through `portals` occlusion LPF so you hear muffled wax drags behind closed `portal_ad` / `portal_de`.
- Expose test hooks: `window.__MANOR__.enemies()`, `spawnEnemy(arch, roomId, x, z)`, `emitSound(...)`, `getTension()`, `getPlayerHP()`.

### Non-Goals / Guardrails
- Do NOT add `yuka`, `@recast-navigation/core`, or any external AI/nav dependency.
- Do NOT spawn enemies in `zone_a`/`zone_b`/`zone_c` during v1 demo mode (keep Wing 1 calm/safe as authored in `01_world_story_and_puzzles.md`).
- Do NOT exceed `4` active enemies or `12k–24k` placeholder tris.
- Do NOT allow enemies to spawn-camp outside `zone_e` Safe Room.

### Verification Steps
1. `cd candlelight_test_01/engine && npm run build` exits `0`.
2. Verify `src/nav.js` unit/Playwright checks:
   - `findRoomPath('zone_d', 'zone_e')` returns `Infinity` / blocked when `portal_de` is `safe_seal` (Safe Room barrier!).
   - `findRoomPath('zone_d', 'zone_a')` respects `portal_ad` state (`locked` blocks, `open` routes cleanly through `[-3.92, *, -9.20]`).
3. Boot `npm run preview` with `?wing2=1`:
   - Enter `zone_d`: verify `wax_servant` patrols smoothly around sconces/pillars without clipping walls or getting stuck.
   - Stealth test: crouch + shutter `bullseye_lantern` (`X`) in dark corner `> 6 m` away → `S` stays low (`< 0.20`). Open shutter + stand facing enemy `< 4 m` → `S` reaches `1.0` and transitions to `Chase` + `sting-spotted` + rising `heartbeat-fast` tension.
   - Sound test: walk on `rug` vs `wood` vs fire `revolver_webley` (`24 m`) → verify `emitSound` alerts `wax_servant` through `portal_df` at attenuated radius.
   - Combat test: headshot (`2.6×`) triggers stagger (`stagger_head`); leg shot triggers kneel (`stagger_leg`); timed parry (`V` inside `0.24 s` windup) triggers `45 ms` hitstop + `Staggered`; killing transitions to `Downed` with body radius disabled so doorways stay walkable.
   - Safe Room test: lure `wax_servant` into `Chase`, run into `zone_e` (`portal_de`) → enemy halts `1.5 m` outside door, waits `~4 s`, turns away to backoff node `≥ 7.5 m`, `tension` decays to `0.0`.
4. Confirm frame time stays `≤ 16.6 ms` with 2–4 spawned enemies (`for` loop via `spawnEnemy`), and `0` enemies tick in v1 demo mode.
````

---

## Prompt 7 — Wing 3, Dual-Relic Climax, `vesper_stalker` + `wing_warden` & `CAMPAIGN_MODE`

- **Branch:** `feat/wing3-campaign-loop`
- **Depends on:** Prompt 6 merged
- **Primary Files:** `tools/generate_scene_spec.py`, `engine/src/wing3Builder.js`, `engine/src/wing3Puzzles.js`, `engine/src/puzzleConfig.js`, `engine/src/puzzle.js`, `engine/src/worldEvents.js`, `engine/src/ai/archetypes.js`, `engine/src/ai/wardenPlaceholder.js`, `engine/src/ai/vesperPlaceholder.js`, `engine/src/portals.js`, `engine/src/main.js`
- **Spec Refs:** `01_world_story_and_puzzles.md` §1.6, §2.2–2.4, §3.1–3.5, §4.1–4.2, §5; `02_gameplay_ai_and_feel.md` §3.1–3.5

````markdown
You are working in `candlelight_test_01/` on branch `feat/wing3-campaign-loop`.
Goal: Complete the full 9-room Palazzo Bellamore campaign by building **Wing 3** (`zone_g` Clockwork Rotunda, `zone_h` **7000K Moonlit Conservatory**, `zone_i` Horologist's Reliquary), wiring all 4 interlocking shortcuts and the dual-relic Act III climax (`EVT_MOONLIGHT_THRESHOLD`, `EVT_WINCH_TOLL`, `EVT_MIDNIGHT_UNBIND`), adding **`vesper_stalker`** and **`wing_warden`**, and introducing **`CAMPAIGN_MODE = 'demo' | 'full'`** while preserving 100% of v1 demo mode behavior.

### Read First
- `candlelight_test_01/bible/01_world_story_and_puzzles.md` (§1.6, §2.2–2.4, §3.1–3.5, §4.1–4.2, §5)
- `candlelight_test_01/bible/02_gameplay_ai_and_feel.md` (§3.1–3.5)
- `candlelight_test_01/engine/src/puzzleConfig.js`
- `candlelight_test_01/engine/src/puzzle.js`
- `candlelight_test_01/engine/src/wing2Builder.js`
- `candlelight_test_01/engine/src/worldEvents.js`
- `candlelight_test_01/engine/src/ai/archetypes.js`
- `candlelight_test_01/engine/src/portals.js`

### Requirements

#### 1. `CAMPAIGN_MODE` Switch (`puzzleConfig.js`, `puzzle.js`, `main.js`)
Support `CAMPAIGN_MODE = 'demo' | 'full'` (driven by URL query `?mode=full` / `?mode=demo` and config default; confirm default stays `'demo'` so existing v1 preview links & tests never break, OR allow `'full'` entry button on the HUD / title overlay!):
- **`'demo'`:** Exact shipped v1 behavior (`key` opens `portal_exit` → warm flood → end card; Wing 2/3 stay locked, zero enemies spawn).
- **`'full'`:**
  - `portal_exit` displays three dormant brass seal pins (*"Three brass seals clamp the bolt from within. One small key will not move them."*).
  - `key` (reusable, `consume: false`) unlocks `portal_ad` (Wing 1 → Wing 2!).
  - `mason_key` (reusable) unlocks `portal_dg` (Wing 2 → Wing 3!).
  - `hare_signet_key` unlocks `portal_exit` for the **Act III moonlight/dawn escape** ending!
- Extend `puzzleConfig.js` additively with new IDs (`ITEM.*`: `mason_key`, `winch_crank`, `crystal_prism`, `escapement_wheel`, `chime_clapper`, `hare_signet_key`; `CLUE.*`: `workman_fled`, `atelier_slate`, `mold_seam`, `chime_order`, `cistern_plaques`, `midnight_truth`; `TARGET.*`: `winch`, `heliostat`, `bell_low`, `bell_mid`, `bell_high`, `portal_gi`, `cradle`). Keep all existing keys untouched!

#### 2. Wing 3 Architecture, Portals & Baked GI Chunks (`generate_scene_spec.py`, `gi_baker.cpp`, `src/wing3Builder.js`)
Enable all 9 canonical non-overlapping rooms (`X ∈ [-13.44, +9.84]`, `Z ∈ [-18.44, 0.00]`, `Y ∈ [0.00, 7.20]`):
- **`zone_g` (Clockwork & Bell Rotunda):** `X[-7.24, +3.80] Z[-18.44, -11.64] Y[0.00, 5.20/7.20]` cupola; radial basalt/limestone pavers, low `2050K–2250K` iron braziers + cold `7000K` bleed from `portal_gh`, overhead clock gearwheel & hanging lead weight + wall winch at `[-1.80, 1.10, -17.40]`.
- **`zone_h` (Moonlit Conservatory & Cistern — 7000K Hero):** `X[-13.44, -7.48] Z[-18.44, -11.64] Y[0.00, 5.20]` iron-and-glass vaulted roof, wet low-roughness black basalt (`0.06–0.28`), shallow cistern (`-0.10 m`, draining `-0.35 m` on bell triad solve), dried/silvered Kentia palm fronds (reusing `kentia_palm_frond`), **dominant `7000K` moonlight** + minimal `2150K` wall sconces so crossing `portal_gh` delivers an unforgettable color-temperature shock!
- **`zone_i` (Horologist's Reliquary & Chime Vault):** `X[+4.04, +9.84] Z[-18.44, -11.64] Y[0.00, 4.40]` inlaid limestone & brass floor rings, `1950K–2300K` golden votive ring around central pedestal `[7.05, 1.02, -15.04]`.
- **Remaining 6 portals** (`01` §2.4 exact bounds):
  - `portal_dg` (`z_wall=-11.52`, `X[-6.20,-5.00]`, `Y[0,2.40]`, `locked` → `mason_key`)
  - `portal_ag` (`z_wall=-11.52`, `X[-0.925,+0.925]`, `Y[0,3.25]`, `barred` from `zone_g` — **Shortcut 2**, connects directly to existing Grand Hall north shuttered doors!)
  - `portal_gh` (`x_wall=-7.36`, `Z[-16.00,-14.20]`, `Y[0,2.90]`, latched — triggers **`EVT_MOONLIGHT_THRESHOLD`** on first open!)
  - `portal_fh` (`z_wall=-11.52`, `X[-11.00,-9.90]`, `Y[0,2.30]`, `bolted` from `zone_h` — **Shortcut 3**, closes West outer ring!)
  - `portal_gi` (`x_wall=+3.92`, `Z[-16.20,-14.80]`, `Y[0,2.60]`, `sealed` Dual-Relic door requiring `escapement_wheel` + `chime_clapper`)
  - `portal_bi` (`z_wall=-11.52`, `X[8.32,9.32]`, `Y[0,2.25]`, hidden revolving east bay behind Study north bookcase, clearing fireplace flue by `1.48 m` — **Shortcut 4**, lever inside `zone_i` at `[8.82, 1.28, -11.90]`!)
- Bake `zone_g`, `zone_h`, `zone_i` `RGBA16F` L1-SH GI chunks via `gi_baker` (`--room ... --format f16`). Add Wing 3 floor materials (`stone` / wet `stone` in `zone_h`).

#### 3. Act III Dual-Relic Puzzles & World Reactions (`src/wing3Puzzles.js`, `src/worldEvents.js`)
Implement the exact acyclic chain from `01` §3.3 (zero soft locks!):
- **`winch_crank`** on `zone_h` wall rail `[-8.10, 1.15, -12.30]` → mount on `zone_g` **Clock-Weight Winch** (`[-1.80, 1.10, -17.40]`) → hold through **3 ratchet revolutions** emitting loud iron clangs + **`EVT_WINCH_TOLL`** (11 bronze tolls, overhead gearwheel rotates `13°`, dust vibrates, emits `34 m` acoustic alert waking `vesper_stalker`!) → weight lands at `Y = 0.72 m` → slide hatch yields **`escapement_wheel`**.
- **`crystal_prism`** on `zone_h` potting bench `[-12.60, 0.92, -13.10]` → slot in **Brass Heliostat Stand** (`[-10.46, 1.12, -15.04]`) → rotate in `30°` world-clickable detents (no center modal!) until `7000K` beam illuminates 3 submerged marble plaques in order: **First `VII` (low)**, **Second `IV` (mid)**, **Third `XI` (high)** (`CLUE.cistern_plaques`).
- Strike hanging Conservatory **Resonance Bells** (`bell_low`, `bell_mid`, `bell_high`) in order (wrong order = muted sour thud + clean reset + mild acoustic draw; correct triad drops sluice gate, drains cistern `0.35 m`, reveals **`chime_clapper`**).
- Slot `escapement_wheel` + `chime_clapper` into **`portal_gi`** → tolls once and opens into `zone_i`.
- Immediately pull lever `[8.82, 1.28, -11.90]` → swings **`portal_bi`** revolving bookcase between `zone_i` and `zone_b` (guaranteeing player can fetch `watch` even if never picked up earlier!).
- Read Count's confession ledger (`CLUE.midnight_truth`) → **Use `watch` on `target_cradle`** at `[7.05, 1.02, -15.04]` → hands advance `11:47 → 11:48 → 12:00` → **`EVT_MIDNIGHT_UNBIND`** fires (chandelier drops `12 cm` globally in `zone_a`, 12-chime clock release, warm pulse then cold drafts) → **`hare_signet_key`** releases → sprint via any unlocked route to `portal_exit` for dawn/moonlit courtyard escape ending!

#### 4. Enemies: `vesper_stalker` & `wing_warden` (`src/ai/archetypes.js`, placeholders)
Add both remaining archetypes (`02` §3.1) using `loaders.loadGLB` (`assets/models/enemies/vesper_stalker.glb`, `assets/models/enemies/wing_warden.glb`) with articulated placeholders until `.glb`s drop in:
- **`vesper_stalker` (Photophobic Sound Predator, `zone_g`/`zone_h`):**
  - `85 HP`, stagger `55`, patrol `0.95 m/s`, chase `2.45 m/s` (burst lunge `4.2 m/s` for `0.45 s`), sight `4 m / 90°`, hearing **`1.85×`** (hears normal wood footsteps at `10.7 m`!).
  - **ADS `bullseye_lantern` glare (`< 7 m`) → `blind_recoil` (`3.2 s`, `1.8×` critical dmg!)**; loud gunshot cancels blind into shriek-lunge!
  - Audio tells: `enemy-vesper-scrape`, `enemy-vesper-whisper`, `enemy-vesper-shriek`, `enemy-vesper-blind`.
- **`wing_warden` (Relentless Bell-Bearer Apex Stalker, single roaming instance in Full Campaign):**
  - `750 HP` armored (torso `0.35×` + metallic ricochet spark, visor `2.2×` dmg / `3.0×` stagger!), **Kneel stagger `160` (`6.0 s` kneel escape window)**, patrol `0.90 m/s`, chase `1.95 m/s`, sight `13 m / 120°`, hearing `1.25×`, cane strike `2.1 m / 0.78 s / 38 HP`.
  - **Unaffected by glare**; opens unlocked doors; respects `safe_seal` (`zone_e`). Only spawns/activates after Act II unlocks Wing 2/3 (or on `EVT_WINCH_TOLL` escalation), never exceeding the **`4` simultaneous active enemy cap**.
  - Audio tells: `enemy-warden-step`, `enemy-warden-bell` (occluded through portals!), `enemy-warden-alert`, `enemy-warden-swing`, `enemy-warden-clang`.
- Optional exploration caches in Wing 2/3 (never required for puzzles!): `coach_gun` (`+2` shells), `percussion_pistol`, `ammo_revolver_455` boxes (`3–5` rounds), `laudanum_tonic` (`5–6` bottles total across palace).

### Non-Goals / Guardrails
- Do NOT break `?mode=demo` (v1 8-step Wing 1 preview must remain 100% playable and pass existing audit checks).
- Do NOT allow more than `4` simultaneously active AI enemies.
- Do NOT exceed `dist/ < 35 MB` or `180` draw calls / `500K` active tris / `60 FPS` desktop baseline.
- Do NOT soft-lock `watch` (`portal_bi` must always give direct access back to `zone_b` mantel), `mason_key`, or bell retries.

### Verification Steps
1. Rebuild GI chunks for `zone_g`, `zone_h`, `zone_i` (verify all 9 rooms `RGBA16F` chunks exist and total `engine/data/gi/` + caustic map is `~1.8–2.3 MB`).
2. `cd candlelight_test_01/engine && npm run build` exits `0`. Verify `scene_spec.json` audit: **9 rooms, zero overlapping AABBs, 13 portals**.
3. Run automated Playwright end-to-end tests for **both modes**:
   - `?mode=demo`: `key` unlocks `portal_exit` → end card; `zone_d..zone_i` sealed; `0` enemies active.
   - `?mode=full`: Complete full acyclic playthrough (`zone_a → b → c → b → portal_ad → d → e [save] → f [slate + mold -> mason_key + portal_ef] → portal_dg → g [unbar portal_ag] → portal_gh [EVT_MOONLIGHT_THRESHOLD] → h [portal_fh + winch_crank + prism + VII/IV/XI bells -> chime_clapper] → g [EVT_WINCH_TOLL -> escapement_wheel] → portal_gi → i [portal_bi + watch on cradle -> EVT_MIDNIGHT_UNBIND -> hare_signet_key] → portal_exit`).
4. Visual screenshots:
   - `portal_gh` looking into `zone_h` (`7000K` moonlit conservatory vs `2100K` rotunda firelight — signature hero frame!).
   - `zone_g` cupola & clock-weight winch.
   - `zone_i` golden votive ring around pedestal.
   - `vesper_stalker` blinded by ADS `bullseye_lantern` glare; `wing_warden` halting outside `zone_e` safe room.
5. Perf check: log `getPerfStats()` in `zone_g` (largest room with portal sightlines) — confirm `calls ≤ 180`, `triangles ≤ 500K`, `frameMs ≤ 16.6 ms`.
````

---

## Prompt 8 — Blender Python Batch Exporter & `gltf-transform` Asset Validation Scripts

- **Branch:** `feat/blender-export-and-validate-tools`
- **Depends on:** Prompt 2 merged (can run in parallel with or right after Prompt 7 — **strictly authoring & CI tools**, safe to run independently!)
- **Primary Files:** `candlelight_test_01/tools/blender_export_batch.py`, `candlelight_test_01/tools/compress_assets.sh`, `candlelight_test_01/tools/validate_assets.mjs`, `candlelight_test_01/tools/derive_pbr_maps.py`, `candlelight_test_01/assets/README.md`
- **Spec Refs:** `03_tech_and_asset_pipeline.md` §2.5–2.6, §3.1–3.4, §4.1–4.2

````markdown
You are working in `candlelight_test_01/` on branch `feat/blender-export-and-validate-tools`.
Goal: Build the turnkey local **Blender 4.x Python batch-export script** (`tools/blender_export_batch.py`), the **`gltf-transform` + `toktx` compression script** (`tools/compress_assets.sh`), a **Node asset & dist budget validator** (`tools/validate_assets.mjs`), and add `--pack-orm` support to `tools/derive_pbr_maps.py` so the user can drop Banana Pro 3 sheets + Blender 4.x `.blend` files straight into the repo and receive compressed, validated `.glb` / `.ktx2` / `_gi.obj` / `scene_spec.json` updates in one command.

### Read First
- `candlelight_test_01/bible/03_tech_and_asset_pipeline.md` (§2.5–2.6, §3.1–3.4, §4.2)
- `candlelight_test_01/bible/02_gameplay_ai_and_feel.md` (§2.1 25-bone rig, §2.5 FP animation clips, §3.1 enemy clips)
- `candlelight_test_01/tools/derive_pbr_maps.py`
- `candlelight_test_01/textures/material_manifest.json`
- `candlelight_test_01/engine/data/scene_spec.json`

### Requirements

#### 1. Blender Python Batch Exporter (`candlelight_test_01/tools/blender_export_batch.py`)
Invoke headless:
```bash
blender --background candlelight_test_01/assets/blender_src/<scene>.blend \
  --python candlelight_test_01/tools/blender_export_batch.py -- \
  --room zone_a [--tier architecture|props|pickups|viewmodel|enemies|all] [--skip-compress]
```
Automate cleanly inside Blender 4.x (`bpy`, zero external Python deps beyond stdlib):
- **Pre-export validation** (raise actionable errors with object name & fix instructions):
  - Reject unapplied non-`(1,1,1)` scale (`Ctrl+A`).
  - Reject missing `UV0` (`eval_mesh.uv_layers`).
  - Warn/fail unapplied `Mirror` or `Bevel` modifiers before tangent computation (or verify `export_apply=True` yields valid tangents).
  - Verify triangle count vs tier budgets (`03` §3.2):
    - `architecture`: `4,500` tris LOD0 / bay (`1,500` LOD1)
    - `props`: `25,000` hero / `5,000` standard
    - `pickups`: `4,500`
    - `viewmodel`: `32,000` total on-screen
    - `enemies`: `24,000`
  - For rigged meshes (`fp_hand_rig`, `wax_servant`, `vesper_stalker`, `wing_warden`):
    - Verify **≤ 4 bone influences per vertex** (`export_all_influences=False`).
    - For `fp_hand_rig`, verify the **25 canonical bone names** (`rig_root` .. `socket_fx` from `02` §2.1) and warn on missing canonical NLA clip names (`02` §2.5).
    - Emit optional `fp_hand_clips.json` sidecar if timeline pose markers exist on actions!
- **glTF 2.0 `.glb` export** into `candlelight_test_01/assets/models/<tier>/<name>.glb`:
  - `export_format="GLB"`, `export_yup=True`, `export_apply=True`, `export_texcoords=True`, `export_normals=True`, **`export_tangents=True` (MikkTSpace!)**, `export_materials="EXPORT"`, `export_skins=True`, `export_all_influences=False`, `export_nla_strips=True`, `export_animations=True`.
  - Skip `*_HI`, `*_GI`, `*_COL` meshes from visual `.glb` export; export `*_COL` separately as `<room_id>_col.glb`.
- **GI Proxy `.obj` export** into `candlelight_test_01/assets/blender_src/proxies/<room_id>_gi.obj`:
  - Built-in Blender 4.x `bpy.ops.wm.obj_export` with `forward_axis="NEGATIVE_Z"`, `up_axis="Y"`, `export_triangulated_mesh=True`, **`export_materials=True`** (retaining `usemtl <material_manifest_key>` so `gi_baker.cpp` resolves exact albedos!).
- **Non-destructive `scene_spec.json` updater:**
  - Parse `PORTAL_<id>`, `LIGHT_<room>_<type>_<n>` (custom props `kelvin`, `power`, `spot_angle`, `dynamic_channel`), and `INTERACT_<id>` objects, converting Blender coords (`+Z up`) to runtime Y-up (`x, z, -y`), merging spatial coordinates cleanly while **preserving** manual gameplay flags (`locked`, `safe_room`, `keyId`, `unboltSide`, `sound_attenuation_db`).
- **One-command chaining:** Unless `--skip-compress` is passed, invoke `tools/compress_assets.sh` on each freshly exported `.glb`.

#### 2. `gltf-transform` + `toktx` Compression Pipeline (`candlelight_test_01/tools/compress_assets.sh`)
Executable POSIX/bash script accepting either a single `<input.glb> <output.glb>` or `--all` batch mode across `assets/models/` + optional `--tileables` mode encoding standalone KTX2s from `assets/textures/tileable/` / `textures/`:
- Check required tools (`npx gltf-transform` and `toktx` on `PATH`) with friendly install instructions if absent.
- Per `.glb` exact 4-step pipeline (`03` §3.1):
  1. `dedup` + `prune`
  2. `etc1s` for `(baseColorTexture|emissiveTexture)` (`--quality 208 --compression 3`) — **verify installed `@gltf-transform/cli` version's `--slots` syntax dynamically via `--help` or pin exact supported flags!**
  3. `uastc` for `(normalTexture|metallicRoughnessTexture|occlusionTexture)` (`--level 3 --rdo --rdo-lambda 1.0 --zstd 18`)
  4. `meshopt --level medium` (preserves MikkTSpace `TANGENT` + animation tracks!).
  - **NEVER** run `gltf-transform simplify` automatically on hero/pickup/viewmodel assets (only via explicit `--make-lod1` opt-in flag using `--ratio 0.45 --error 0.01`).
- `--tileables` mode: encode standalone albedos with `toktx --t2 --bcmp --qlevel 208 --assign_oetf srgb` and normals with `toktx --t2 --uastc 3 --uastc_rdo_l 1.0 --zcmp 18 --normal_mode --assign_oetf linear` into `assets/textures/ktx2/`.
- Always remove intermediate `step*.glb` files cleanly (`trap` cleanup on error).

#### 3. Asset & Dist Budget Validator (`candlelight_test_01/tools/validate_assets.mjs`)
Zero-heavy-dep Node CLI (`npm run validate:assets` added to `engine/package.json`):
- Checks every `.glb` in `assets/models/`:
  - Calls `npx gltf-transform inspect <file> --format json` (or parses glTF binary JSON chunk directly in ~40 lines of Node for zero-overhead instant checks!) to verify:
    - `TANGENT` attribute exists on every mesh with a `normalTexture` (MikkTSpace check).
    - `baseColorTexture`/`emissiveTexture` use `KHR_texture_basisu` (ETC1S/UASTC KTX2) in final mode (`--strict`), warn in raw mode.
    - Geometry uses `EXT_meshopt_compression` in `--strict` mode.
    - Per-tier size ceiling (`03` §3.2): architecture `60–250 KB`, hero prop `≤ 2.2 MB`, standard prop `≤ 500 KB`, pickup `≤ 650 KB`, viewmodel `≤ 2.8 MB`, enemy `≤ 2.4 MB`.
    - Triangle count ≤ tier ceiling.
- Checks `engine/dist/` (when present):
  - **Hard cap: total palazzo `dist/` `< 35.0 MB`**, failing exit code `1` on overrun!
  - Reports Wing 1 boot bucket size (`< 12.0 MB` target) + per-bucket breakdown (JS/WASM, `.glb`, `.ktx2`, audio, GI).
  - Fails if any forbidden dev folder (`blender_src/`, `refs/`, `sheets/`, `baked/`) leaked into `dist/`!

#### 4. Upgrade `tools/derive_pbr_maps.py` (`--pack-orm` Flag)
- Add `--pack-orm` generating linear RGB ORM PNGs (`R = AO`, `G = Roughness`, `B = Metalness`) for every material in `textures/material_manifest.json` (ready for Blender & `toktx` UASTC encoding — dropping unused runtime `height` textures saves `13 MB` immediately!).
- Confirm dielectric metallic values are `0.0` (`baroque_fresco_wall`, `vintage_damask_green`, `fresco_vault_ceiling`, `antique_bookshelf_spines` — double-check if Prompt 2 already zeroed them).

#### 5. Concise Artist Handoff Doc (`candlelight_test_01/assets/README.md`)
Write a 1-page quickstart covering exact folder targets, naming suffixes (`_GI`, `_COL`, `_HI`, `_OCCLUDER`, `PORTAL_`, `LIGHT_`, `INTERACT_`), exact Banana → Blender → export → compress → GI bake → validate commands.

### Non-Goals / Guardrails
- Do NOT require Blender or `toktx` to be installed in CI to run `validate_assets.mjs` (raw glTF JSON chunk inspection works with plain Node 22!).
- Do NOT alter runtime JS rendering code in this PR (only add `validate:assets` script to `engine/package.json`).
- Do NOT auto-simplify hero bevels or switch from `meshopt` to `draco`.
- Do NOT delete legacy `candlelight_test_01/textures/` raw assets (keep them until every surface migrates to KTX2).

### Verification Steps
1. `python3 -m py_compile candlelight_test_01/tools/blender_export_batch.py candlelight_test_01/tools/derive_pbr_maps.py` exits `0`.
2. `bash -n candlelight_test_01/tools/compress_assets.sh` exits `0`, and `chmod +x candlelight_test_01/tools/compress_assets.sh`.
3. Run `python3 candlelight_test_01/tools/derive_pbr_maps.py --pack-orm` (dry-run or into a temp output dir if you don't want to pollute `textures/` — verify output ORM image dimensions & channels `R=AO, G=rough, B=metal` with Python/PIL).
4. Run `node candlelight_test_01/tools/validate_assets.mjs` against `engine/dist/` (after `npm run build` if built) — confirm it reports bucket sizes cleanly, catches a simulated missing-`TANGENT` / oversize test `.glb` in `/tmp`, and confirms zero `blender_src/`/`refs/`/`sheets/` leak into `dist/`.
5. If `blender` or `toktx` is NOT installed on this machine, explicitly state which live subprocess lines were dry-run verified vs mocked — never fabricate Blender execution output!
````

---

## Prompt 9 — Light-Reactive Metals, Parallax PMREM & Real-Time Bullet Dents

- **Branch:** `feat/reactive-metals-and-bullet-dents`
- **Depends on:** Prompt 3 merged (`src/physics.js` + `src/weapons.js` exist); multi-room parallax-corrected PMREM probes automatically expand across Wings 2–3 when run after Prompt 5 / Prompt 7
- **Primary Files:** `engine/src/shaders.js`, `engine/src/pmremBaker.js`, `engine/src/decals.js`, `engine/src/physics.js`, `engine/src/weapons.js`, `engine/src/main.js`
- **Spec Refs:** `05_reactive_materials_and_ballistics.md` §1–4; live visual prototype: `engine/lab/material_bullet_lab.html` + `engine/lab/lab.js`

````markdown
You are working in `candlelight_test_01/` on branch `feat/reactive-metals-and-bullet-dents`.
Goal: Upgrade Candlelight Manor's surfaces from diffuse-only GI reflections and scalar metalness to **RE4 Remake / Village light-reactive metals and dielectrics** (room-local parallax-corrected PMREM specular cubemaps, multi-scatter GGX, anisotropic GGX, thin-film iridescence, per-texel ORM metalness, dual-lobe clearcoat, `Charlie` sheen, universal beeswax SSS) AND ship the **real-time 3D bullet-dent / ballistic surface damage system** (ring-buffered decal pool, packed `512×512` impact atlas, 4-step POM + secant + 3-step grazing self-shadow, RNM normal blending, per-class PBR overrides, grazing ricochet streaks, `0.9 s` cooling `2000K` rim glow) with **0 KB extra npm dependencies**.

### Read First
- `candlelight_test_01/bible/05_reactive_materials_and_ballistics.md` (§1–4 — full gap audit, equations, sampler budget, and module contracts)
- `candlelight_test_01/engine/lab/lab.js` (live-verified WebGL2 reference prototype — inspect `pomShadow`, `blendRNM`, `labAgxContrastApprox`, curved cylinder decal vertex wrapping, grazing ricochet stretch, blued-steel iridescence tuning, and `renderer.debug.onShaderError` hook; **do NOT modify `engine/lab/`!**)
- `candlelight_test_01/engine/src/shaders.js` (`patchManorPhysicalMaterial`, `evalPointBRDF`, `createOrmoluMetalMaterial`, `createMeltedBeeswaxMaterial`, `COMMON_LIGHTING_GLSL`)
- `candlelight_test_01/engine/src/physics.js` (`raycastShot`)
- `candlelight_test_01/engine/src/weapons.js` (hitscan firing & pooled wall decals)
- `candlelight_test_01/engine/src/main.js` (scene init, `worldEvents`, `window.__MANOR__`)
- `candlelight_test_01/engine/data/scene_spec.json` (`rooms[]` / `zones` bounds)

### Requirements

#### 1. Room-Local Parallax-Corrected PMREM Specular Cubemaps (`engine/src/pmremBaker.js`)
Create `engine/src/pmremBaker.js` exporting `createRoomPMREMBaker(renderer)`:
- Use Three.js r170 native `CubeCamera` (`HalfFloatType`, `RGBA16F`) → `PMREMGenerator.fromCubemap()` (**0 extra deps**, **1 `sampler2D` CubeUV atlas** per room):
  - `128 px` for intimate rooms (`zone_b`, `zone_c`, `zone_e`, `zone_f`); `256 px` for hero reflective rooms (`zone_a`, `zone_g`, `zone_h`, `zone_i`).
  - Capture centered on eye-height focal axis (e.g. `zone_a`: `[0.0, 1.85, -3.60]`), hiding `fp_hand_rig`, AI enemies, and dynamic decals during bake (`< 8 ms`/room at boot; also expose `loadRoomKtx2(roomId)` stub for optional `~180–250 KB` offline `.ktx2` probes).
- Export `bakeRoom(roomId, scene, roomSpec, { size, hideList })`, `bindActiveRoom(roomId, mat)`, `invalidateRoom(roomId)`, and `dispose()`.
- Hook `invalidateRoom(roomId)` strictly to discrete major lighting shifts (`EVT_HEARTH_FLARE`, `EVT_MOONLIGHT_THRESHOLD`, `EVT_MIDNIGHT_UNBIND`) — **never** re-render `CubeCamera` every frame! Smoothly modulate PMREM intensity (`0.96–1.04`) with aggregate candle flicker at `0.0 ms` cost, and cross-blend gently across `0.25 m` portal thresholds (`zone_g` `2050K` ↔ `zone_h` `7000K`).
- If running before Prompt 5 (`scene_spec.json` has `zones` without `rooms[]`), bake probes for `zone_a`, `zone_b`, and `zone_c` seamlessly using canonical bounds.

#### 2. Upgrade `patchManorPhysicalMaterial` (`engine/src/shaders.js`)
Extend `patchManorPhysicalMaterial(mat, sharedUniforms, opts)` reusing Three.js r170 native chunks (`DFGApprox`, `computeMultiscattering`, `evalIridescence`, `USE_ANISOTROPY` / `D_GGX_Anisotropic` / `V_GGX_SmithCorrelated_Anisotropic`, `D_Charlie`, `clearcoatNormal`, `AgXToneMapping`):
- **Options:** `{ roomPmrem, boxMin, boxMax, anisotropy, anisotropyRotation, iridescence, iridescenceIOR, iridescenceThicknessRange, clearcoat, clearcoatRoughness, sheen, sheenRoughness, sheenColor, ormMap, sssWrap }`.
- **Box-parallax correction:** Inject Lagarde-Zanuttini `boxParallaxCorrect(P, R, probePos, boxMin, boxMax)` (with `abs(R) < 1e-5` zero-guard from `05` §2.1) into `#include <envmap_physical_pars_fragment>`.
- **Multi-scatter GGX direct compensation:** Add `envDFGApprox` + `evalMultiScatterSpec` (`05` §2.2A) inside our injected `evalPointBRDF` so rough hammered iron (`rough=0.60, F0=0.56`) regains ~`1.28×` energy instead of darkening black.
- **Per-texel ORM metalness (`B` channel):** Fix the legacy scalar `uMetallic` and `createOrmoluMetalMaterial`'s unused `uRoughMap` / `[0.75, 0.96]` patina clamp — recessed verdigris/soot encodes `B=0.0, G=0.68–0.82` right beside scraped raw gold brass `B=1.0, G=0.14–0.22` on one mesh!
- **Anisotropic GGX (0 extra samplers, UV/MikkTSpace tangent-driven):**
  - `bullseye_lantern` brass drum/bezel: `anisotropy = 0.55`
  - `revolver_webley` brushed barrel flats/cylinder: `anisotropy = 0.45`
  - Brass candle collars & Zone B banker lamp dome (`OBJ_04`): `anisotropy = 0.60`
- **Thin-film oxide iridescence (0 extra samplers, masked by `metalness`):**
  - `blued_gun_steel` (`revolver_webley`, `coach_gun`): Start from `05` §2.2C spec (`iridescence = 0.85, iridescenceIOR = 1.48, [380, 520] nm`) **and visually verify under `2000K–2400K` grazing light** — empirical test in `engine/lab/lab.js` (`lines 2214–2216`) showed **`iridescence: 0.72, iridescenceIOR: 1.32, [130, 235] nm`** avoids unwanted green-shift under warm candlelight! Pick whichever range reads strictly midnight steel-blue → violet → bronze in Pass 6 AgX composite.
  - Heat-tarnished antique ormolu / candle bobeches: `iridescence = 0.35, iridescenceIOR = 1.65, [260, 440] nm`.
- **Light-reactive dielectrics (`05` §2.3):**
  - Varnished walnut/mahogany (`clearcoat: 0.75–0.90, clearcoatRoughness: 0.12–0.20`), glazed porcelain (`1.0 / 0.06`), oil portrait varnish (`0.65 / 0.24`), wet `zone_h` limestone (`0.85–1.0 / 0.06–0.14`).
  - Velvet, damask, wool sleeve, Persian rug: native `Charlie` sheen (`sheen: 0.75–1.0, sheenRoughness: 0.55–0.82, sheenColor` per textile) replacing the ad-hoc `pow(1-NoV, 3.2)` hack.
  - Beeswax & `wax_servant` crust: universal wrap + backlit SSS (`max(0.0, (NoL + 0.55) / 1.55)` + `pow(clamp(dot(V, -L), 0.0, 1.0), 3.0) * thicknessMask * vec3(1.0, 0.42, 0.08)`) replacing `vLocalY`-locked upright-only SSS.
- **GLSL3 Safety Rule (verified in `lab.js`):** Never define helper functions colliding with Three.js r170 built-in names (specifically **`agxDefaultContrastApprox`**, which caused a GLSL3 redefinition compile error in `lab.js` — prefix custom helpers if duplicating any math, and attach a `renderer.debug.onShaderError` check during dev/verification!).
- **Hard Sampler Budget Proof (`MAX_TEXTURE_IMAGE_UNITS = 16`):**
  - Standard lit asset (with PMREM + packed ORM + aniso/irid/coat/sheen): **`10/16`** (`6` free)
  - Emissive / `hasReveal` clue canvas: **`11/16`** (`5` free)
  - Floor variant (`isFloor`): **`14/16`** (`2` free)
  - Ballistic decal overlay (`createBallisticDecalMaterial`): **`8–9/16`** (`7–8` free)
- Export `blendRNM`, `pomImpactUV`, and `createBallisticDecalMaterial(sharedUniforms, impactAtlas)` from `shaders.js`. Deprecate `createOrmoluMetalMaterial` & `createMeltedBeeswaxMaterial` once all callers migrate cleanly (keep `bustClue.js` `.uniforms` / `userData.sharedUniforms` contract intact!).

#### 3. Real-Time Ballistic Decal Pool & Impact Atlas (`engine/src/decals.js`)
Create `engine/src/decals.js` exporting `createDecalPool({ maxDecals = 96, lowTierMax = 64, sharedUniforms, atlasMode = 'procedural' })`:
- **Fixed zero-GC ring buffer:** `96` persistent decals (`64` low tier); wraps cleanly overwriting oldest slot with **zero** `new THREE.ShaderMaterial()` / `new THREE.Texture()` allocations per shot.
- **Procedural `512×512` linear `uImpactAtlas` (`4×4` grid, `128×128 px` cells, `4 px` gutter margin; optional `1024×1024` split NH+Mask variant if desired inside `≤ 9/16` samplers!):**
  - Rows: `0 = metal_dent` (`metal_brass`/`metal_steel`/`metal_iron`), `1 = stone_crater`, `2 = wood_splinter`, `3 = wax_gouge` (+ radial SDF / Fresnel `glass_crack` alt).
  - Channels: `RG` = OpenGL `+Y` tangent normal (crater + raised burr rim), `B` = crater height (`1.0` flat, `0.6–0.99` raised lip, `0.0` pit floor), `A` = packed zone ramp (`<0.05` transparent, `0.05–0.38` outer soot/dust halo, `0.38–0.65` sheared raised rim, `>=0.65` exposed fresh core).
- **3-Stage Light-Reactive Decal Shader (`createBallisticDecalMaterial`):**
  1. **4-step tangent-space POM + 1 secant refinement** (`pomImpactUV` from `05` §3.3, safe `dAfter = dBefore = 0` guard) **+ 3-step grazing tangent-space self-shadowing** (`pomShadow` pattern from `lab.js:1114–1126` darkening pit floor under raking `2400K` lantern light!).
  2. **RNM normal blending** (`blendRNM`, Barré-Brisebois & Hill 2012) combining crater wall + raised outer burr rim inside `TBN` space.
  3. **Per-material PBR override + live lighting:** Evaluated against the **same** candles, `bullseye_lantern` cone, and room PMREM (`uEnvCube`):
     - `metal_brass`: stripped patina (`metalness → 1.0`, `roughness → 0.10–0.15`, raw gold `(0.98, 0.78, 0.34)`) + matte gunpowder soot halo (`metalness → 0.0`, `roughness → 0.88`).
     - `metal_steel` / `metal_iron`: raw pewter-silver steel (`metalness → 1.0`, `roughness → 0.12–0.18`, `iridescence → 0.0`) + carbon soot halo.
     - `stone`: deep POM chip (`depthScale = 0.045`), pale chalky core (`roughness → 0.94`, `metalness = 0.0`).
     - `wood`: shattered lacquer (**`clearcoat → 0.0`**!), raw pale sapwood (`roughness → 0.85`).
     - `wax`: concave gouge (`depthScale = 0.055`, `roughness → 0.24`), `1.6×` boosted warm SSS glow.
     - Velvet tear (`sheen → 0.0`); Glass spiderweb crack with crisp Fresnel glints.
     - **`0.9 s` `2000K` hot-metal cooling rim:** `exp(-age * 3.8)` HDR amber lip radiance (`6.5` ricochet / `10.5` direct) feeding directly into existing Dual-Kawase bloom + AgX!
- **Flat vs Curved Geometry:**
  - Flat hits (`!hit.isCurved`): instanced oriented quads (`2` tris/decal, `≤ 5` draw calls for all 96 decals), `+1.5 mm` normal bias + `polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2`, `depthWrite: false`.
  - Curved hero props / barrels / enemies (`hit.isCurved`): capped **`16`-slot** curved buffer using radial vertex wrapping (per `lab.js:2526–2575`) or `DecalGeometry` parented to the hit mesh/bone so dents **move with animated enemies and swinging doors**!
- **Scale & Grazing Ricochet:** `.455` revolver `0.042–0.056 m` Ø (`12g` `6–8×` `0.022–0.030 m`); if `isMetal && Math.abs(rayDir.dot(normal)) < 0.309` (`θ > 72°`), stretch **`2.8–3.8×`** along projected tangent ray (`0.45×` depth, suppress circular soot, bright scraped furrow, ricochet spark cone).
- Expose `spawnBulletDecal`, `update(dt, now)`, `clearRoom(roomId)`, `clearAll()`, `getStats()`.

#### 4. Integration Hooks (`physics.js`, `weapons.js`, `main.js`)
- **`physics.js`:** Ensure `raycastShot(origin, dir, maxDist)` returns `{ point, normal, tangent, faceIndex, mesh, matClass, roomId, dist, isCurved, hitZone }` resolving `matClass` via `mesh.userData.matClass` → `material.name` prefix → `'stone'`. Use non-enumerable `userData` helpers for any circular object back-references (prevent `Object3D.clone()` JSON errors).
- **`weapons.js`:** Replace Prompt 3's simple wall decal stub with `decalPool.spawnBulletDecal(...)`, grazing ricochet check (`cosInc < 0.309`), pitched `bullet-impact-{stone,wood,flesh,metal}` (`+0.25` pitch on ricochet), and pooled radial soft spark/dust/splinter burst (`max 128` shared particles, zero physics lib, **no hard square quads**!).
- **`main.js`:** Initialize `pmremBaker` and `decalPool` after renderer init; wire `invalidateRoom` into `worldEvents.js`; expose `window.__MANOR__.decalStats()`, `window.__MANOR__.clearDecals()`, and `window.__MANOR__.rebakePMREM(roomId)`.

### Non-Goals / Guardrails
- Do NOT edit `candlelight_test_01/engine/lab/*` (keep it intact as the standalone visual benchmark).
- Do NOT add any npm packages (no decal libraries, no physics WASM, no `EffectComposer`).
- Do NOT exceed `14/16` samplers on any material (`≤ 10` standard, `≤ 9` decal), `≤ 2.0 MB` PMREM VRAM total (active + 1-hop probes), `< 0.35 ms` decal GPU cost, `≤ 16.6 ms` (`60 FPS`) frame time, or `dist/ < 35 MB`.
- Do NOT break `portraitClue.js` raking reveal (`hasReveal` keeps `11/16` samplers and exact `smoothstep(0.885, 0.975)` / `graze ∈ [0.02, 0.60]` math!), `bustClue.js`, or `examine.js` (`uStudio > 0.5`).
- Do NOT re-render `CubeCamera` inside `animate()` every frame.

### Verification Steps
1. `cd candlelight_test_01/engine && npm run build` exits `0` with zero new dependencies added to `package.json`.
2. Boot `npm run preview` (`http://localhost:4173/`):
   - Zero WebGL shader compile errors (`renderer.debug.onShaderError`) and zero console errors.
   - Log exact WebGL active sampler count per variant: standard (`≤ 10`), emissive / `hasReveal` (`≤ 11`), floor (`≤ 14`), decal (`≤ 9`).
3. Visual & PMREM checks:
   - Compare polished ormolu chandelier collar, `bullseye_lantern` brass drum, and `revolver_webley` blued steel against `http://localhost:4173/engine/lab/material_bullet_lab.html` (via legacy `server.mjs`): verify sharp golden chandelier reflections (not flat orange GI smudges), anisotropic streaks, and non-green midnight blue → bronze iridescence shift under raking `2400K` lantern light.
   - Trigger `EVT_HEARTH_FLARE` (or `window.__MANOR__.rebakePMREM('zone_b')`) and confirm clean probe update with zero hitching or black frames.
4. Ballistics & decal stress test via `revolver_webley`:
   - Fire direct + grazing (`> 72°`) shots into brass, blued steel/iron, fresco stone, varnished walnut, and beeswax: verify POM depth + 3-step self-shadowing when sweeping `bullseye_lantern` across craters at `10°` grazing angle, `0.9 s` HDR `2000K` cooling rim glow fading cleanly, shattered walnut clearcoat, elongated grazing metal furrow, zero z-fighting, and zero square spark artifacts.
   - Fire `110` shots rapidly: verify `window.__MANOR__.decalStats().active <= 96` (ring buffer wraps cleanly, `0` leaked geometries/materials in `getPerfStats()`).
   - Call `window.__MANOR__.clearDecals()` → active drops to `0`.
5. Confirm `portraitClue()` (`1 1 4 7`), `examineAudit()`, `getPerfStats()` (`frameMs ≤ 16.6`, `calls ≤ 180`), and `npm run validate:assets` (if Prompt 8 merged) all pass cleanly.
````

---

## Post-Prompt-8 Local Artist Asset Drop-In Workflow

Once Prompts 1–8 are merged, replacing any placeholder with a final hyper-real Blender + Banana Pro 3 asset requires **zero runtime code changes**:

1. **Generate reference & flat-lit tileable swatches** in Banana Pro 3 using the 4 templates in [`03_tech_and_asset_pipeline.md`](./03_tech_and_asset_pipeline.md) §3.3 → save under `candlelight_test_01/sheets/` and `candlelight_test_01/assets/textures/tileable/`.
2. **Model, bevel (`2–8 mm` + Weighted Normal), sculpt, bake OpenGL `+Y` Normal/AO/Curvature, and pack ORM** in Blender 4.x (`1.0 unit = 1.0 m`, apply scale, tag `_COL` / `_GI` / `PORTAL_` / `LIGHT_`, name NLA strips canonically per `02` §2.5 / §3.1).
3. **Export + compress + validate locally:**
   ```bash
   blender --background candlelight_test_01/assets/blender_src/<scene>.blend \
     --python candlelight_test_01/tools/blender_export_batch.py -- --room <room_id>
   node candlelight_test_01/tools/validate_assets.mjs --strict
   ```
4. **Re-bake only the touched room's GI chunk (`RGBA16F`):**
   ```bash
   g++ -O3 -std=c++20 -fopenmp candlelight_test_01/engine/cpp_gi/gi_baker.cpp -o /tmp/gi_baker
   /tmp/gi_baker --spec candlelight_test_01/engine/data/scene_spec.json --room <room_id> --format f16
   ```
5. **Rebuild & verify budget:**
   ```bash
   cd candlelight_test_01/engine && npm run build && npm run validate:assets
   ```
   Confirm total `dist/` stays **`< 35.0 MB`**, Wing 1 boot **`< 12.0 MB`**, desktop frame time **`≤ 16.6 ms` (`60 FPS`)**, and **zero** GL shader warnings in browser console.
