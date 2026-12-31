# 02 — Gameplay, Combat AI & First-Person Feel Bible

> **Scope:** Engineer-ready specification for Candlelight Manor's survival-horror movement, camera feel, ~25-bone first-person gloved hand rig, 19th-century arsenal, multi-room Gothic-fantasy AI architecture, and Web Audio spatial acoustics.
> **Target:** WebGL2 browser build, **60 FPS desktop**, 1–4 simultaneous active enemies, zero heavy physics/audio dependencies.
> **Baseline Code Audited:** `engine/src/main.js`, `engine/src/walk.js`, `engine/src/interact.js`, `engine/src/bag.js`, `engine/src/sound.js`, `engine/src/items.js`, `engine/src/roomBuilder.js`, `engine/src/studyParlorBuilder.js`, `engine/src/portraitClue.js`, `engine/audio/README.md`.

---

## 0. Shared Contract & Quick Reference IDs

Use these canonical IDs across Blender exports, `items.js`, `puzzleConfig.js`, `sounds.json`, and AI configs. Legacy IDs are preserved as aliases where noted so the existing Wing 1 escape puzzle never breaks.

| Domain | Canonical IDs | Notes |
|---|---|---|
| **Light Tools** | `candle`, `lantern`, `bullseye_lantern` | `bullseye_lantern` restyles legacy `flashlight` (`ITEM.torch` alias retained during migration) |
| **Firearms** | `revolver_webley`, `coach_gun` *(optional)*, `percussion_pistol` *(optional)* | `revolver_webley` is the primary Wing 1–3 weapon |
| **Defensive Action** | `shove_parry` | Not a bag slot; dedicated quick-action (`V` / `Space`) |
| **Consumables & Ammo** | `ammo_revolver_455`, `ammo_shells_12g`, `ammo_percussion_ball`, `lamp_oil_flask`, `laudanum_tonic` | Ammo stacks inside a single bag slot or dedicated belt strip |
| **Enemy Archetypes** | `wax_servant`, `vesper_stalker`, `wing_warden` | Hard cap: **4 active** skinned/ticking instances total |
| **Floor Materials** | `stone`, `wood`, `rug` | Mapped from `roomBuilder.js` / `studyParlorBuilder.js` bounds + `userData.floorMaterial` |
| **FP Rig File** | `assets/models/viewmodel/fp_hand_rig.glb` | 1 master **25-bone** right-hand rig (+ optional mirrored left-hand helper); tools at `assets/models/viewmodel/{bullseye_lantern,revolver_webley,coach_gun,percussion_pistol}.glb` |
| **Enemy Models** | `assets/models/enemies/{wax_servant,vesper_stalker,wing_warden}.glb` | 18–32 bones; `12–24K` LOD0 / `5–9K` LOD1 (`03` §3.2) |
| **Audio Manifest** | `candlelight_test_01/audio/sounds.json` *(served at `./audio/`)* | Migrates from `engine/audio/sounds.json`; prefer Opus `.webm` + `.m4a`/`.ogg` for Safari |

---

## 1. RE-Style First-Person Movement & Camera Feel Spec

### 1.1 Diagnosis of Current Prototype (`engine/src/main.js` & `walk.js`)

Auditing `candlelight_test_01/engine/src/main.js` (lines 735–736, 860–875, 1255–1421) and `walk.js` identifies **seven concrete feel defects** preventing the grounded, heavy *Resident Evil 4 Remake / RE Village* weight:

| # | Current Code Location | Defect | Impact on Player Feel |
|---|---|---|---|
| 1 | `main.js:1265` | `speed = shift ? 3.2 : 1.75` m/s, **zero** directional multipliers (`move.normalize().multiplyScalar(speed)`) | Walking feels brisk/floaty (museum fly-through pace). Strafing and backpedaling at full `1.75–3.2 m/s` destroys horror tension and lets players effortlessly kite enemies. |
| 2 | `main.js:1287–1289` | Symmetric exponential damping: `grip = 1 - Math.exp(-dt * 14)` for both accel and decel | Reaches 95% speed in `~0.21 s` equally starting and stopping (`τ ≈ 71 ms`). Feels slippery/hockey-like on direction reversals and lacks weighted torso mass on start-up. |
| 3 | `main.js:1296–1301` vs `1311` | **Phase drift bug:** `footstep` fires every `π * 0.85 ≈ 2.670 rad`, while vertical bob runs at `Math.sin(walkCycle * 2.0)` (period `π ≈ 3.142 rad`) | Bob and footstep audio drift out of phase by **+0.471 rad (~17%) per step**. By step ~3.3, footsteps play at the *crest* of the head bob instead of the heel strike trough. |
| 4 | `main.js:1311`, `1322–1324` | 1D vertical pure sine only (`0.012 m` amplitude); `camera.rotation.z` never written; zero X sway, pitch dip, or idle breathing | Camera feels mounted on a dolly rail. Zero lateral weight transfer, zero strafe bank, zero living breath stillness in dark rooms. |
| 5 | `main.js:1307` | `bobTarget = Math.min(1, walked / dt / 1.75)` hardcoded divisor; `freeCam` advances `walkCycle` on line 1270 | Head-bob scale breaks when changing speed caps, crouching, or ADS; wall-sliding spikes can briefly slam bob amplitude. |
| 6 | `main.js:1356–1421` | Held items (`handheld`, `heldTorch`, `heldLantern`) attach rigidly to `camera.quaternion` on the same frame; `swayX/Y` has no turn-lag inertia | Rotating the mouse snaps the candle/torch instantaneously like a painted HUD sticker. No wrist lag, no weight, no recoil layer, no draw/holster tween. |
| 7 | `main.js:865–871`, `interact.js:357,412` | **Input collisions:** `C` = contact shadows, `Q` = free-cam down, `R` = RE4 mood, `V` = debug pass; RMB & `Z` force `HOLD_ZOOM = 2.2×` unconditionally | Blocks standard FPS bindings (Crouch, Quick-Turn, Reload, Shove, ADS). Dev toggles must migrate behind a debug flag or modifier chord when gameplay mode is active. |

---

### 1.2 Heavy Grounded Movement Tuning & Equations

All speeds are horizontal plane velocities (m/s) applied **before** `walkMap.move(...)` (or future `three-mesh-bvh` capsule slide). Keep `main.js`'s post-collision velocity writeback pattern (`player.vx = (nx - x) / dt`), guarded by `dt > 1e-4`, so pushing into walls never stores phantom momentum or spins the stride clock.

#### Movement Speed Matrix

| State | Forward (`W`) | Strafe (`A`/`D`) | Backpedal (`S`) | Eye Height (m) | Stride Length `L_step` (m) | Sound Class |
|---|---:|---:|---:|---:|---:|---|
| **Crouch Walk** | `0.85 m/s` (`0.65×` walk) | `0.72 m/s` (`0.85×`) | `0.64 m/s` (`0.75×`) | `1.02 m` | `0.50 m` | Quiet (`crouch`) |
| **Normal Walk** | **`1.30 m/s`** (`1.00×`) | **`1.04 m/s`** (`0.80×`) | **`0.85 m/s`** (`0.65×`) | `1.60 m` | `0.66 m` | Normal (`walk`) |
| **Tense Jog (`Shift`)** | **`2.55 m/s`** (`1.96×`) | **`1.91 m/s`** (`0.75×`) | *Disabled* → drops to Walk (`0.85 m/s`) | `1.56 m` | `0.88 m` | Loud (`jog`) |
| **ADS / Aiming (`RMB`)** | **`0.72 m/s`** (`0.55×` walk) | **`0.62 m/s`** (`0.86×` ADS) | **`0.55 m/s`** (`0.76×` ADS) | `1.60 m` (`1.02 m` crouch) | `0.48 m` | Quiet (`walk` × 0.65 gain) |
| **Crouch + ADS** | `0.52 m/s` (`0.40×` walk) | `0.45 m/s` | `0.40 m/s` | `1.02 m` | `0.42 m` | Near-silent |
| **Reloading (non-ADS)** | `0.78 m/s` (`0.60×` walk) | `0.62 m/s` | `0.52 m/s` | Current | `0.50 m` | Normal (plus metallic latch cues) |
| **Shove / Guard Recovery** | `0.35 m/s` (`0.27×` walk) | `0.35 m/s` | `0.35 m/s` | Current | — | `shove-whoosh` |

*Optional Stamina:* Keep movement **unlimited** outside combat panic (RE4 Remake / RE Village feel — no annoying jog meter while exploring puzzles). Optional breath fatigue audio kicks in smoothly after `6.0 s` of continuous jogging, trimming jog cap gently from `2.55` → `2.28 m/s` over `2.0 s` and recovering in `3.0 s` of walking.

#### Directional Input Blending Equation

Compute local input vector `(ix, iz)` where `iz = +1` (forward `W`), `iz = -1` (back `S`), `ix = +1` (right `D`), `ix = -1` (left `A`). Normalize `(ix, iz)` when length > 1, then scale by the directional ellipse rather than uniform circle:

```js
// Given local desired unit dir (ix, iz) and stance baseSpeed (walk=1.30, jog=2.55, crouch=0.85):
const fwdScale  = iz >= 0 ? 1.0 : (isJog ? 0.333 : 0.65);   // backpedal never jogs
const sideScale = isADS ? 0.86 : (isJog ? 0.75 : 0.80);
const adsMult   = isADS ? 0.55 : 1.0;

// Smooth elliptical speed cap prevents diagonal corner boosts:
const speedX = ix * sideScale;
const speedZ = iz * fwdScale;
const dirMult = Math.hypot(ix, iz) > 1e-4
  ? Math.hypot(speedX, speedZ) / Math.hypot(ix, iz)
  : 0;
const targetSpeed = stanceBaseSpeed * adsMult * dirMult;
const moveVec = worldDir.multiplyScalar(targetSpeed);
```

> **Note:** For diagonal `W+D` at walk (`ix=0.707, iz=0.707`), `dirMult = hypot(0.566, 0.707) ≈ 0.906` → `1.18 m/s` (naturally between straight walk `1.30` and strafe `1.04`, zero speed-glitch exploit).

#### Asymmetric Acceleration, Deceleration & Pivot Braking

Replace the symmetric `grip = 1 - Math.exp(-dt * 14)` with three distinct inertial rates:

| Transition | Condition | Rate constant `k` (`s⁻¹`) | 95% Settle Time | Feel Rationale |
|---|---|---:|---:|---|
| **Start-up / Accel** | `moveMag > curSpeed` and `dot(vel, move) >= 0` | `8.5` | `~0.35 s` | Boots push weight off stone; deliberate, heavy commit |
| **Release / Decel** | `moveMag < 0.01` | `12.5` | `~0.24 s` | Planted heel-stop without feeling arcade-glued or icy |
| **Hard Pivot / Reversal** | `dot(velDir, moveDir) < -0.25` | `16.0` | `~0.19 s` | Crisp weight-plant brake before accelerating opposite way |
| **Crouch Vertical Transition** | `player.eye → targetEye` | `9.0` | `~0.33 s` | Smooth knee bend (uses damped spring or exp lerp) |
| **Hurt / Recoil Slow** | `hitStunTimer > 0` | `20.0` (clamp to `0.25×` speed) | `~0.15 s` | Visceral stagger impulse on enemy hit |

```js
const velLen = Math.hypot(player.vx, player.vz);
const tgtLen = Math.hypot(moveVec.x, moveVec.z);
let k = 12.5; // decel default
if (tgtLen > 0.01) {
  const align = velLen > 0.05 ? (player.vx * moveVec.x + player.vz * moveVec.z) / (velLen * tgtLen) : 1.0;
  if (align < -0.25) k = 16.0;         // pivot brake
  else if (tgtLen > velLen) k = 8.5;   // heavy accel
  else k = 11.0;                       // stance step-down (e.g., jog -> walk / ADS)
}
const alpha = 1 - Math.exp(-dt * k);
player.vx += (moveVec.x - player.vx) * alpha;
player.vz += (moveVec.z - player.vz) * alpha;
```

#### RE-Style 180° Quick-Turn

- **Input:** `Q` (gameplay mode, freed from free-cam) **or** `S + Space` (tap `Space` while holding `S`; `Space` precedence: `S` held = 180° quick-turn, standing without `S` = `shove_parry`). Ignored while examining, in bag/modal, or mid-reload-eject.
- **Duration:** `T_turn = 0.34 s` (fast enough to feel survival-horror essential, slow enough to keep spatial orientation readable). Cooldown: `0.60 s` after completion.
- **Easing:** Cubic ease-in-out on yaw:

$$s(u) = \begin{cases} 4u^3 & u < 0.5 \\ 1 - \frac{(-2u + 2)^3}{2} & u \ge 0.5 \end{cases}, \qquad \Delta\psi(u) = \pi \cdot s(u)$$

- **Secondary Feel:**
  - Camera roll banks `-2.2°` (clockwise turn) peaking at `u = 0.5` (`-0.0384 * Math.sin(u * Math.PI)` rad).
  - Pitch eases gently toward horizon (`0.35 × pitch`) if player was staring straight at floor/ceiling, so you never finish blind.
  - Triggers `footstep-<surface>-jog` heel pivot sound at `u = 0.30` and dampens velocity to `0.25×` during turn.
  - Mouse yaw input is queued/blocked during the `0.34 s` turn; mouse pitch remains unlocked at `0.4×` sensitivity.
  - Respects `prefers-reduced-motion`: snaps smoothly with `T_turn = 0.12 s` and zero roll.

---

### 1.3 Phase-Locked 4-Axis Figure-8 Head Bob & Idle Breathing

**Core Rule:** One single normalized stride phase `φ` drives **all four camera axes AND footstep audio**. Zero separate timers, zero drift.

- **Definition:** `φ` advances strictly by **actual realized ground distance** `walked`:

$$\Delta \phi = \pi \cdot \frac{\text{walked}}{L_{\text{step}}(s)}, \qquad \text{stride cycle (L + R)} = 2\pi$$

- **Exact Footstep Event Lock:** A footstep fires whenever `Math.floor(φ / π)` increments (`φ` crosses `k·π`), **at the exact vertical heel-strike trough**. Alternate `leftFoot = (stepIdx % 2 === 0)` to bias subtle stereo pan (`±0.08`) and asymmetric heel roll!

#### The 4-Axis Equations (`headBob === true`, scaled by `bobScale` ∈ `[0, 1]`)

First define the continuous motion envelope `amp` smoothed with `k = 10 s⁻¹` (`ampTarget = clamp(realSpeed / refSpeed, 0, 1.35)`):
- Stance multipliers:
  - Normal Walk: `M_y = 0.022 m`, `M_x = 0.016 m`, `M_roll = 0.011 rad (0.63°)`, `M_pitch = 0.0065 rad (0.37°)`
  - Tense Jog: `M_y = 0.038 m`, `M_x = 0.026 m`, `M_roll = 0.020 rad (1.15°)`, `M_pitch = 0.012 rad (0.69°)`
  - Crouch Walk: `M_y = 0.011 m`, `M_x = 0.009 m`, `M_roll = 0.006 rad (0.34°)`, `M_pitch = 0.0035 rad (0.20°)`
  - ADS Active: multiply all four amplitudes by **`0.22`** (steady aiming posture, never 0 unless reduced-motion).

1. **Axis 1 — Vertical Heel-Strike Curve (`Y`, period `π`):**
   Pure `-cos(2φ)` feels sinusoidal/bouncy. Real human gait drops *sharply* onto the planted heel at `φ = k·π`, lingers briefly, and rises gently over mid-stance. Shape it with an asymmetric rounded trough:
   ```js
   // trough = 0 at φ = kπ (heel strike), peak = 1 at φ = (k + 0.5)π (mid-stance)
   const s = Math.abs(Math.sin(phi));
   const shapedY = Math.pow(s, 0.72) * 2.0 - 1.0; // -1 at heel strike, +1 at crest, sharper bottom
   const bobY = shapedY * M_y * amp;
   ```
   *Verification:* At `φ = 0, π, 2π`: `s = 0` → `shapedY = -1` (lowest eye point = exact frame `footstep` triggers!). Zero drift at any speed or frame rate.

2. **Axis 2 — Lateral Figure-8 Weight Shift (`X`, period `2π`):**
   Half the vertical frequency, shifting over the stance foot (`-` on left step, `+` on right step):
   ```js
   const bobX = Math.cos(phi) * M_x * amp;
   ```
   Combined with `bobY`, the eye traces a natural **figure-8 (∞)** in camera-local XY.

3. **Axis 3 — Stride Roll + Lateral Strafe Tilt (`Z` roll, period `2π` + damped strafe input):**
   ```js
   const strideRoll = Math.sin(phi) * M_roll * amp;
   const strafeTarget = -ix * (isADS ? 0.006 : (isJog ? 0.028 : 0.016)); // lean into left/right strafe
   player.strafeRoll += (strafeTarget - player.strafeRoll) * (1 - Math.exp(-dt * 9.0));
   const camRoll = strideRoll + player.strafeRoll + quickTurnRoll + recoilRoll;
   ```
   Apply with `camera.rotation.order = 'YXZ'` (`y = yaw`, `x = pitch + bobPitch + recoilPitch`, `z = camRoll`).

4. **Axis 4 — Micro-Pitch Dip on Heel Strike (period `π`, slight lag):**
   ```js
   // Slight forward nod ~0.12 rad after heel hits floor (neck absorption of body weight)
   const bobPitch = -Math.pow(Math.max(0, Math.cos(phi * 2.0 - 0.24)), 2.0) * M_pitch * amp;
   ```

5. **Heel-Strike Impact Impulse:** Whenever step crosses `k·π`, trigger a tiny damped vertical impulse `stepDipVel -= (isJog ? 0.14 : isCrouch ? 0.02 : 0.05)` feeding a stiff spring (`ω = 18 rad/s, ζ = 0.85`) added to `bobY` — sells heavy leather boots hitting limestone versus soft rug (`0.65×` impulse on `rug`).

6. **Idle Breathing (all stances, fades smoothly to `0.3×` while moving):**
   - Breath rate `f_b = 0.22 Hz` (`13.2 breaths/min` calm), scaling up to `0.58 Hz` (`35 breaths/min`) with `tension` ∈ `[0, 1]` (Section 4.3) or low HP.
   - `breathPhase += dt * 2π * f_b`
   - `breathY = Math.sin(breathPhase) * (0.0045 + 0.0065 * tension) * (isADS ? 0.35 : 1.0)`
   - `breathPitch = Math.sin(breathPhase - 0.45) * (0.0018 + 0.0028 * tension) * (isADS ? 0.30 : 1.0)`

7. **Accessibility (`prefers-reduced-motion: reduce` / panel toggle `headBob = false`):**
   Zeros `bobY`, `bobX`, `strideRoll`, `bobPitch`, `strafeRoll`, and `stepDipVel`, **but keeps `φ` advancing** so footstep audio stays locked to real stride length! Keeps faint `0.2×` idle breathing only on the hand viewmodel, never the camera.

---

### 1.4 Spring-Damped Hand & Weapon Turn-Lag Inertia

Replace the rigid frame-locked viewmodel offset in `main.js:1356–1421` with a **2nd-order spring-damper** mounted on a dedicated `viewmodelPivot` (keeping `main.js`'s FOV-responsive `HAND_NDC_X / HAND_NDC_Y / handDist` math as the base hip rest anchor so items stay properly framed on narrow screens).

- **Inputs per frame:**
  - `dYaw = wrapAngle(yaw - prevYaw)`, `dPitch = pitch - prevPitch` (normalized angular velocity `dYaw / dt`, `dPitch / dt`, clamped to `±12 rad/s` to avoid tab-switch snaps).
  - Local camera-space velocity `(vx_local, vy_local, vz_local)`.
- **Critical-Underdamped Spring Equations (semi-implicit Euler, sub-stepped if `dt > 0.025`):**

$$\mathbf{a} = \omega_0^2 (\mathbf{x}_{\text{target}} - \mathbf{x}) - 2\zeta\omega_0 \mathbf{v}$$

| Held Category | Position Lag `k_pos` (m per rad/s) | Rot Lag `k_rot` (rad per rad/s) | Natural Freq `ω₀` (rad/s) | Damping `ζ` | Clamp (Pos m / Rot °) | Feel |
|---|---:|---:|---:|---:|---|---|
| **Chamberstick (`candle`)** | `0.011` | `0.042` | `10.5` | `0.68` | `±0.055 m` / `±7°` | Delicate, flame stays upright via gravity counter-tilt |
| **Oil Lantern (`lantern`)** | `0.015` | `0.065` | `7.2` | `0.42` | `±0.080 m` / `±14°` | Hanging pendulum on bail; lags behind then swings back |
| **Bull's-Eye (`bullseye_lantern`)** | `0.009` | `0.036` | `12.0` | `0.78` | `±0.045 m` / `±6°` | Weighted brass cylinder, crisp aim-beam follow |
| **Revolver (`revolver_webley`)** | `0.007` | `0.032` | `14.0` | `0.76` | `±0.040 m` / `±5.5°` | Heavy blued steel; snappy wrist catch |
| **Coach Gun (`coach_gun`)** | `0.012` | `0.048` | `10.0` | `0.72` | `±0.055 m` / `±8°` | Long heavy twin barrels, sluggish sweep |
| **ADS Multiplier (any aimable)** | `0.35×` | `0.35×` | `1.35×` | `0.90` | `±0.018 m` / `±2.5°` | Tight shoulder-braced lock while preserving alive inertia |

- **Velocity Sway:** Add small strafe counter-roll (`-vx_local * 0.014 rad`) and forward/back longitudinal tuck (`-vz_local * 0.008 m`) into `targetOffset`.
- **Gravity Preservation:** For `candle` and `lantern`, cancel camera `pitch` and `roll` at `0.88–1.0×` weight (`lantern` adds spring pendulum `θ_z, θ_x` driven by horizontal acceleration `Δv / dt`) so molten wax and burning oil never tip sideways absurdly!
- **Dynamic Light Attachment:** `sharedUniforms.uHandPos` and `uHandDir` MUST read the **final spring-solved world matrix** of the flame/lens bone socket (`socket_flame` / `socket_muzzle`), never raw `camera.position`, so cast shadows lag authentically with the gloved wrist.

---

### 1.5 Control Scheme Reconciliation (Migrating Existing Dev Hotkeys)

Current `main.js:854–875` & `panel.js:33–39` bind single letters to debug passes. In **Gameplay Mode** (default when enemies/combat active), preserve `F`, `E`, `Tab`/`I`, `WASD`, `Shift`, `1–8`? Reassign safely:

| Input | Gameplay Binding | Legacy Conflict Resolution |
|---|---|---|
| `WASD` | Move (weighted + directional caps) | Unchanged |
| `Shift` | Tense Jog (forward/diagonal only) | Speed lowered `3.2 → 2.55 m/s` |
| `Ctrl` (hold) or `C` (toggle) | **Crouch** | Move Contact Shadows toggle to `Alt+C` / control panel |
| `Q` (or `S + Space`) | **180° Quick-Turn** | `Q` free-cam down only active when `freeCam === true` |
| `RMB` (hold) | **ADS / Focus Aim** (if `revolver_webley`, `coach_gun`, `percussion_pistol`, or `bullseye_lantern` equipped); otherwise **Examine Zoom** (`2.2×`) | Resolves `interact.js:357` conflict cleanly; `Z` always remains Examine Zoom |
| `LMB` (click) | **Fire** (in ADS or hip) / **Interact** (when unarmed, light-only, or hovering in-reach prop without holding ADS) | Keeps click-to-examine effortless while exploring |
| `R` | **Reload** equipped firearm | Move RE4 Film Grade toggle to `Alt+R` / control panel |
| `V` (or `Space` without `S`) | **Shove / Timed Parry** (`shove_parry`; `S + Space` takes precedence for 180° quick-turn) | Move Debug Render Pass cycle to `Alt+V` / control panel |
| `F` | Toggle / stow active Light Tool (`candle` / `lantern` / `bullseye_lantern`) | Unchanged |
| `X` (or `MMB`) | **Bull's-Eye Shutter Toggle** (open/close hood) — stealth vs beam | Zero conflict |
| `1` / `2` / `3` / `4` | Quick-draw slots: `1` Light, `2` Revolver, `3` Coach Gun, `4` Percussion Pistol | Viewpoints move to `F1–F8` or `Alt+1..8` when in Gameplay Mode |
| `Tab` or `I` | Bag & Notes (`bag.js`, 12 slots) | Unchanged |
| `E` | Interact / Examine / Open Door / Pickup | Unchanged |
| `G`, `O`, `K`, `P` | Dev toggles (panel-synced; gated behind `Alt+` in Gameplay Mode or dev build) | Preserved in Inspector Mode |

---

## 2. First-Person Gloved Hand Rig & 19th-Century Arsenal

### 2.1 Single Master ~25-Bone Gloved Hand Rig

Visual aesthetic: **18th/19th-century gentleman's dark oxblood/charcoal riding-leather glove** (subtle stitched knuckles, brass cuff stud, worn grain catching 2000K candlelight specular) emerging from a **creased ivory linen shirt cuff** and **heavy charcoal wool frock-coat sleeve**.

Using **one master 25-bone right-hand rig** (`assets/models/viewmodel/fp_hand_rig.glb`) keeps draw calls to 1 skinned mesh (+ held tool mesh), vertex transform budget ultra-low (<0.15 ms CPU/GPU), and Blender rigging/weight-painting workload minimal. For two-handed moments (`coach_gun` forend brace, `revolver_webley` thumb-loading, `shove_parry` palm guard), a **mirrored left-hand instance** reuses the exact same geometry, material, and 25-bone hierarchy flipped across `-X` (with inverted winding fixed in Blender export, NOT negative runtime scale).

#### Exact 25-Bone Hierarchy (`fp_hand_rig`)

| # | Bone Name | Parent | Role / Deformation |
|---:|---|---|---|
| 1 | `rig_root` | *(root)* | World/viewmodel anchor (zeroed at rest) |
| 2 | `sleeve_upper` | `rig_root` | Wool coat sleeve entering lower-right screen border |
| 3 | `forearm_twist` | `sleeve_upper` | Auto-twist (50% wrist roll) prevents candy-wrapper collapse |
| 4 | `cuff_linen` | `forearm_twist` | Secondary subtle lag bone for stiff pleated linen cuff |
| 5 | `hand_wrist` | `forearm_twist` | Primary wrist pivot (`XYZ` flex/deviation/roll) |
| 6 | `thumb_01` | `hand_wrist` | Metacarpal base (opposable wrap for lantern bail & revolver hammer) |
| 7 | `thumb_02` | `thumb_01` | Proximal phalanx |
| 8 | `thumb_03` | `thumb_02` | Distal phalanx (triggers hammer cock, shutter slide, safety latch) |
| 9 | `index_01` | `hand_wrist` | Proximal (trigger finger) |
| 10 | `index_02` | `index_01` | Intermediate |
| 11 | `index_03` | `index_02` | Distal |
| 12 | `middle_01` | `hand_wrist` | Proximal (primary grip finger) |
| 13 | `middle_02` | `middle_01` | Intermediate |
| 14 | `middle_03` | `middle_02` | Distal |
| 15 | `ring_01` | `hand_wrist` | Proximal |
| 16 | `ring_02` | `ring_01` | Intermediate |
| 17 | `ring_03` | `ring_02` | Distal |
| 18 | `pinky_01` | `hand_wrist` | Proximal |
| 19 | `pinky_02` | `pinky_01` | Intermediate |
| 20 | `pinky_03` | `pinky_02` | Distal |
| 21 | `socket_prop` | `hand_wrist` | Hard parent for equipped weapon/tool `.glb` origin |
| 22 | `prop_part_a` | `socket_prop` | Animated mechanical child (revolver top-latch/break hinge, lantern bail swing, bull's-eye shutter ring) |
| 23 | `prop_part_b` | `socket_prop` | Secondary mechanical child (revolver cylinder spin, coach-gun break barrel, bull's-eye wick knob) |
| 24 | `prop_hammer` | `socket_prop` | Revolver hammer / percussion cock / chamberstick candle tip wobble |
| 25 | `socket_fx` | `socket_prop` | Exact world locator for `uHandPos` / `uHandDir` (flame tip, lens center, or muzzle flash origin) |

*Skinning Constraints:* Max **4 bone influences/vertex**, vertex budget **`10–14K` tris** for glove+cuff+sleeve plus **`8–18K` tris** for held gun/lantern (`18–32K` LOD0 total per `03` §3.2; a lighter `4.5–6K` sleeve/glove fallback is acceptable for low-spec), rendered with the project's primary PBR skinning shader (`03_tech_and_asset_pipeline.md`) using `MikkTSpace` tangents and 2K/1K KTX2 leather/wool/linen textures.

---

### 2.2 Arsenal & Light Tool Specifications

#### A. Light Tools (Stealth, Visibility & Puzzle Synergy)

| ID | Display Name | Light Geometry & Color Temp | Radius / Cone | Stealth Vis Factor `L_tool` | Key Gameplay Role |
|---|---|---|---|---:|---|
| `candle` | **Chamberstick** *(existing)* | Omni bare flame (`2000 K`, flicker `±14%`), live spot shadow | `~5.5 m` soft falloff | **`0.85`** (flickers, bright halo) | Starter light (always in bag). Warm 360° room reading, reveals immediate surroundings, **high** detection profile. Zero fuel cost. |
| `lantern` | **Hurricane Oil Lantern** *(existing)* | Omni glass-enclosed flame (`2280 K`, steady `±3%`) | `~8.0 m` smooth reach | **`1.00`** (broadest silhouette) | Safe exploration light; illuminates high vaults & multi-door rooms cleanly. Pendulum sway. Highest visual visibility to enemies. Optional oil drain (`lamp_oil_flask`, `0` drain in Story/default mode, `8 min/flask` in Hardcore). |
| `bullseye_lantern` | **Brass Bull's-Eye Dark Lantern** *(restyle of legacy `flashlight` / `ITEM.torch`)* | Focused plano-convex lens cone (`2400 K`, **`~25.7°` inner / `~55.5°` outer**, `uHandSpot = 1.0`) | **`~14.0 m`** forward beam | **Shutter Open: `0.60`** (narrow, blinds front!) / **Shutter Closed: `0.08`** (near-black slit!) | **Signature tactical tool.** Preserves exact `portraitClue.js` raking-light cone reveal (`cosθ` `smoothstep(0.885, 0.975)` = `2·arccos(0.975) ≈ 25.7°` inner / `2·arccos(0.885) ≈ 55.5°` outer, grazing `0.02–0.60`). Sliding brass hood (`X` / `MMB`) cuts beam instantaneously for hiding in shadows. Holding **ADS (`RMB`)** narrows beam (`~18°`, `+35%` candela) for a **`3.2 s` eye-glare stun** on `vesper_stalker` and brief flinch (`0.8 s`) on `wax_servant`. |

> **Migration Note (`portraitClue.js`):** Restyling `'flashlight'` to `bullseye_lantern` keeps `uHandPos`, `uHandDir`, and `uHandSpot = 1.0` identical. Alias `held === 'flashlight' || held === 'bullseye_lantern'` during transition so the Zone C oil-portrait numeral clue (`1147`) continues to trigger seamlessly!

#### B. Period Firearms (19th-Century Tactile Survival-Horror)

All firearms use **hitscan raycasts** (exact-triangle BVH once `three-mesh-bvh` lands, fallback mesh raycast before) with zero projectile tunneling, **no auto-aim**, and **high acoustic emission** (shooting is a tactical commitment that echoes between rooms!).

| Stat | `revolver_webley` *(Primary — 1887 .455 Top-Break Revolver)* | `coach_gun` *(Optional — 1880s SxS 12-Gauge)* | `percussion_pistol` *(Optional — 1840s Rifled Cap-Lock)* |
|---|---|---|---|
| **Capacity / Chamber** | **6 rounds** (cylinder) | **2 shells** (left + right barrels) | **1 ball** (single muzzle-loaded barrel) |
| **Fire Mode** | Double-action (0.08 s trigger stage) | Single trigger L/R, or double-tap `LMB` | Single cap-lock snap (0.11 s cap ignition lag!) |
| **Base Damage (Torso)** | `38` | `95` (8 pellets × `12`, tight spread) | `110` (heavy lead slug) |
| **Headshot Mult** | `2.6×` (`99` dmg) | `1.6×` per pellet | `2.8×` (`308` dmg — pierces weak masks) |
| **Stagger Power** | `42` (head: `95`) | `135` (< 4 m), `70` (4–7 m) | `120` (plus smoke screen) |
| **Rate of Fire** | `0.58 s` / shot (`103 RPM`) | `0.38 s` between barrels | Single shot |
| **Effective Range / Falloff** | Full `0–10 m`, `0.55×` at `22 m` | Full `0–4.5 m`, steep drop by `10 m` | Full `0–14 m`, `0.60×` at `25 m` |
| **Acoustic Alert Radius** | **`24 m`** (pierces 1 closed door at `14 m`) | **`34 m`** (draws Wing Warden across wing!) | **`26 m`** (+ black-powder flash) |
| **Reload Style & Time** | **Staged break-open:** open `0.75 s` → auto-eject + **`0.52 s` × missing rounds** → close `0.55 s` (**`4.42 s`** full 6-round reload; `134 frames @ 30fps ≈ 4.47 s` baked: `22f + 6×16f + 16f`) | Two-hand break `0.65 s` → eject `0.40 s` → load L `0.68 s` → load R `0.68 s` → snap `0.49 s` (**`2.90 s`** full) | Ram powder `1.3 s` → patch+ball `1.1 s` → ramrod `1.1 s` → cap `0.7 s` (**`4.20 s`**!) |
| **Muzzle Light Flash** | `16.0` linear HDR amber, `0.065 s` decay | `28.0` HDR white-orange, `0.095 s` decay | `22.0` HDR + thick gray smoke puff (`1.8 s` fade) |
| **Bag Role / Unlock** | Wing 2 entry (`zone_d` Portrait Cloister locked cabinet at `[-6.95, 1.05, -6.40]`, per `01` §5.2) | Wing 2 study/trophy rack (optional exploration reward) | Wing 1/2 hidden curio (emergency heavy burst) |

> **Interruptible Reload Rule:** Pressing `Shift` (jog) or `V` (shove) cancels `reload` **after any completed shell beat**. Rounds already thumbed in stay chambered; next `R` skips straight to loading the remaining empty chambers. Ejecting spent brass spawns a brief particle arc (`max 6` pooled shells, zero physics library).

#### C. Defensive Action: `shove_parry` (`V` / `Space`)

Because ammo is scarce and rooms are cramped, players are **never helpless**:
- **Regular Shove:** Extended gloved left palm (mirrored rig) strikes `1.35 m` forward arc (`±38°`). Costs `0.65 s` total (`0.14 s` windup, `0.12 s` active, `0.39 s` recovery). Pushes `wax_servant` / `vesper_stalker` back **`0.95 m`**, deals `8` dmg + `45` stagger, breaks grab windups. (`wing_warden` resists push → `0.25 m` nudge + metallic clang unless hit during stagger!).
- **Timed Guard-Parry:** Pressing `V` within **`0.24 s` before** an enemy melee impact lands (visual telegraph flash/arm raise + audio breath intake) executes a **forearm parry** (cuff brass guard/iron weapon barrel cross):
  - Zero HP damage taken; `parry-clang` + `45 ms` hitstop freeze-frame + micro camera shake.
  - Instantly pushes attacker into **`Staggered`** state (`2.6 s` open window for headshot or follow-up shove!).
  - Cooldown on whiff: `0.90 s` (discourages button-mashing).

---

### 2.3 ADS Mechanics, Reticle Sway & Recoil Curves

#### Aim-Down-Sights (`RMB` hold)

| Parameter | Hip-Ready | ADS (`revolver_webley`) | ADS (`coach_gun`) | ADS (`percussion_pistol`) | ADS (`bullseye_lantern`) |
|---|---:|---:|---:|---:|---:|
| **Camera FOV** | `55°` (`walkFov`) | **`41°`** (`-14°`) | **`44°`** | **`40°`** | **`46°`** |
| **Transition Time (`k`)** | `11 s⁻¹` out | `13 s⁻¹` in (`~0.23 s`) | `10 s⁻¹` (`~0.30 s`) | `11 s⁻¹` | `12 s⁻¹` (`~0.25 s`) |
| **Mouse Sensitivity** | `1.00×` | `0.62×` | `0.68×` | `0.60×` | `0.78×` |
| **Head-Bob Scale** | `1.00×` | **`0.22×`** | `0.28×` | `0.22×` | `0.35×` |
| **Turn-Lag Scale** | `1.00×` | **`0.35×`** | `0.40×` | `0.35×` | `0.45×` |
| **Movement Speed** | `1.00×` | `0.55×` | `0.52×` | `0.50×` | `0.70×` |

#### RE4-Style Dynamic Reticle Focus & Sway

- **Hip-fire:** No persistent FPS crosshairs! Display only a faint `2 px` ivory dot when hovering interactables (existing `interact.js` label/glint), or minimal faded brackets only during **ADS**.
- **ADS Focus Reticle:** Four delicate thin brass-ivory hairlines that **converge inward over `0.85 s`** while standing still after entering ADS (rewarding calm breathing under terror!):

$$\text{spread}(t) = \theta_{\text{min}} + (\theta_{\text{hip}} - \theta_{\text{min}})\,\text{bloom} + \theta_{\text{move}} + \theta_{\text{breath}}$$

- `revolver_webley`: `θ_min = 0.35°` (pinpoint when settled for `0.85 s` standing), `θ_start = 2.6°`, `θ_move = +1.9°`, `θ_shot_bloom = +2.8°` (decays at `2.4 °/s`).
- **Low-Frequency Figure-8 Aim Sway** (camera-subtle, gun-pronounced):
  `swayYaw = sin(t * 1.15) * A`, `swayPitch = sin(t * 2.30) * 0.55 * A` where `A = (0.0022 rad calm + 0.0045 rad × tension) × (isCrouch ? 0.55 : 1.0)`.
- **Diegetic Ammo Check:** No floating `6/6` neon counter! Holding `R` (or quick `fp_revolver_inspect` tap when full) rotates the gun slightly so the player literally sees gleaming brass rims in the rear cylinder chambers, paired with a subtle bottom-right fading pip indicator during ADS only (`6` small dots, auto-hides `2.0 s` after exiting ADS).

#### Recoil Curves (Procedural Camera + Viewmodel Kick)

Additive layer summed **after** mouse look & head bob, driven by a spring-impulse state `(recoilPitch, recoilYaw, recoilRoll, kickZ)`:

| Weapon | Camera Pitch Kick | Camera Yaw Drift | Camera Roll Punch | Viewmodel Kickback (`-Z`) | Viewmodel Rise (`+pitch`) | Recovery Rate `k_rec` | Hitstop |
|---|---:|---:|---:|---:|---:|---:|---:|
| `revolver_webley` | **`+4.6°`** | `±1.1°` rand | `±1.4°` | `0.065 m` | `+16°` | `7.5 s⁻¹` (`~0.40 s`) | `20 ms` (head/kill) |
| `coach_gun` *(1 bbl)* | **`+7.8°`** | `±2.0°` rand | `±2.8°` | `0.115 m` | `+24°` | `5.8 s⁻¹` (`~0.52 s`) | `35 ms` |
| `percussion_pistol` | **`+6.2°`** | `±1.6°` rand | `±2.1°` | `0.090 m` | `+21°` | `6.4 s⁻¹` (`~0.47 s`) | `30 ms` |

Curve shape per shot (normalized `t` from `0 → T_rec`):
- **Attack (first `0.045 s`):** Fast cubic snap-up `1 - (1 - t/0.045)^3` to peak kick (snappy firearm recoil, never sluggish).
- **Settle (`0.045 s → end`):** Exponential return `exp(-k_rec * (t - 0.045))` with **45% permanent pitch climb** retained until player counters or pauses firing for `0.6 s` (gives *resident-evil* weight where dumping a cylinder pulls sightlines upward).
- **FOV Punch:** Instant `+1.8°` (`+3.2°` coach gun) FOV kick decaying at `14 s⁻¹`.

---

### 2.4 Scarce Ammo Economy & Anti-Soft-Lock Policy

- **Philosophy:** Every shot is a decision between *spend scarce lead + ring a 24 m dinner bell* vs *hood the bull's-eye shutter and slip past*.
- **Target Encounter Ratios (Standard Mode):**
  - Average `wax_servant`: `2–3` revolver headshots or `5` torso shots (or `1` headshot → `shove_parry` finish to save bullets!).
  - Average `vesper_stalker`: `1` revolver shot while blinded (critical `1.8×`), or `2` coach shells.
  - `wing_warden`: **Not intended to be killed in Wing 1–2** (`~750` armored HP, drops to knee kneel at `160` visor stagger dmg for `6.0 s` escape window; killable only via late-game ammo spend or environmental drop/puzzle trap).
- **Carry & Pickup Budgets (Across Full 3-Wing Palazzo):**
  - `ammo_revolver_455`: Pickup boxes hold **`3–5` rounds** (never 20-round shooter crates). Total placed across Wings 1–3: **~42–48 rounds** (`~1.25×` ammo needed for non-Warden threats if aiming well). Max stack: `24` reserve + `6` loaded.
  - `ammo_shells_12g`: Pickup pairs hold **`2` shells**. Total placed: **~10–12 shells**. Max stack: `8` reserve + `2` loaded.
  - `ammo_percussion_ball`: Single paper cartridges (**`1–2`** per find). Total placed: **~6–8 balls**. Max stack: `6` reserve + `1` loaded.
  - `laudanum_tonic`: Restores `+55` HP (player max `100` HP; hits deal `22–38` HP). Total placed: **~5–6 bottles** across all wings.
- **Anti-Soft-Lock Guarantee:** Zero enemies permanently gate puzzle keys inside inescapable dead-end closets. Every enemy can be **shoved past, blinded by `bullseye_lantern` ADS, or looped around central furniture** (Zone A chandelier island, Zone B desk, Zone C round rug/tea table).

---

### 2.5 Exact Blender Animation Clip List (`assets/models/viewmodel/fp_hand_rig.glb`)

**Export Rules:** 30 FPS authoring (sampled smoothly at 60 FPS in Three.js via `AnimationMixer`), **NO root motion** on `rig_root` (camera/script owns transform), linear/quaternion rotation keys cleanly baked, every action pushed onto an NLA strip with exact name below. Event markers exported as JSON sidecar (`fp_hand_clips.json`) synced by normalized clip time `u ∈ [0, 1]`.

| Clip Name | Tool | Frames (@30fps) | Duration | Loop | Event Markers (`frame` → cue) |
|---|---|---:|---:|:---:|---|
| `fp_idle_empty` | Unarmed | 90 | 3.00 s | Yes | — |
| `fp_walk_empty` | Unarmed | 40 | 1.33 s | Yes | Phase-locked to `φ` |
| `fp_interact_reach` | Shared | 24 | 0.80 s | No | `f10`: trigger pickup/door |
| `fp_shove_parry` | Shared (L) | 20 | 0.67 s | No | `f4`: `shove-whoosh` + active hitbox start, `f8`: hitbox end, `f0–f7`: parry window |
| `fp_shove_connect` | Shared (L) | 16 | 0.53 s | No | `f1`: hitstop + `parry-clang`/`shove-hit` |
| `fp_guard_loop` | Shared (L) | 30 | 1.00 s | Yes | Active low-chip guard pose |
| `fp_candle_draw` | `candle` | 28 | 0.93 s | No | `f8`: `equip-candle` match strike, `f16`: flame enable |
| `fp_candle_idle` | `candle` | 90 | 3.00 s | Yes | Subtle finger steadiness |
| `fp_candle_walk` | `candle` | 40 | 1.33 s | Yes | Slight forearm brace |
| `fp_candle_holster` | `candle` | 18 | 0.60 s | No | `f12`: `candle-extinguish` |
| `fp_lantern_draw` | `lantern` | 30 | 1.00 s | No | `f10`: `equip-lantern`, `f18`: flame enable |
| `fp_lantern_idle` | `lantern` | 90 | 3.00 s | Yes | Bail thumb balance |
| `fp_lantern_walk` | `lantern` | 40 | 1.33 s | Yes | Secondary bail swing driven by script |
| `fp_lantern_raise` | `lantern` | 22 | 0.73 s | No | High inspect/vault-lighting pose |
| `fp_lantern_holster` | `lantern` | 20 | 0.67 s | No | — |
| `fp_bullseye_draw` | `bullseye_lantern` | 24 | 0.80 s | No | `f6`: `equip-bullseye_lantern`, `f14`: light enable |
| `fp_bullseye_idle` | `bullseye_lantern` | 90 | 3.00 s | Yes | — |
| `fp_bullseye_walk` | `bullseye_lantern` | 40 | 1.33 s | Yes | — |
| `fp_bullseye_ads_in` | `bullseye_lantern` | 12 | 0.40 s | No | Focus lens aligned near center-right |
| `fp_bullseye_ads_loop` | `bullseye_lantern` | 60 | 2.00 s | Yes | Braced glare beam |
| `fp_bullseye_shutter_close` | `bullseye_lantern` | 10 | 0.33 s | No | `f4`: `shutter-close`, `f5`: cone intensity → `0` |
| `fp_bullseye_shutter_open` | `bullseye_lantern` | 10 | 0.33 s | No | `f4`: `shutter-open`, `f5`: cone intensity → `1` |
| `fp_bullseye_holster` | `bullseye_lantern` | 18 | 0.60 s | No | — |
| `fp_revolver_draw` | `revolver_webley` | 24 | 0.80 s | No | `f7`: `equip-revolver` |
| `fp_revolver_idle` | `revolver_webley` | 90 | 3.00 s | Yes | Trigger finger indexed along frame |
| `fp_revolver_walk` | `revolver_webley` | 40 | 1.33 s | Yes | Heavy barrel carry |
| `fp_revolver_ads_in` | `revolver_webley` | 10 | 0.33 s | No | Align iron sights on screen axis |
| `fp_revolver_ads_loop` | `revolver_webley` | 60 | 2.00 s | Yes | — |
| `fp_revolver_fire_hip` | `revolver_webley` | 18 | 0.60 s | No | `f2`: `revolver-fire` + muzzle FX + raycast, `f4`: cylinder advance |
| `fp_revolver_fire_ads` | `revolver_webley` | 18 | 0.60 s | No | `f2`: `revolver-fire` + muzzle FX + raycast, `f5`: hammer return |
| `fp_revolver_fire_dry` | `revolver_webley` | 10 | 0.33 s | No | `f2`: `revolver-dry` |
| `fp_revolver_reload_open` | `revolver_webley` | 22 | 0.73 s | No | `f8`: `revolver-open` top-break latch, `f16`: brass shell eject |
| `fp_revolver_reload_shell` | `revolver_webley` | 16 | 0.53 s | Yes | `f9`: `revolver-shell` + increment loaded count (`L` hand feeds) |
| `fp_revolver_reload_close` | `revolver_webley` | 16 | 0.53 s | No | `f7`: `revolver-close` latch snap |
| `fp_revolver_inspect` | `revolver_webley` | 54 | 1.80 s | No | Tilts cylinder slightly to reveal loaded brass rims |
| `fp_revolver_holster` | `revolver_webley` | 18 | 0.60 s | No | — |
| `fp_coach_draw` | `coach_gun` *(opt)* | 28 | 0.93 s | No | `f8`: `equip-coach_gun` |
| `fp_coach_idle` | `coach_gun` *(opt)* | 90 | 3.00 s | Yes | 2H stance (L hand on forend) |
| `fp_coach_walk` | `coach_gun` *(opt)* | 40 | 1.33 s | Yes | — |
| `fp_coach_ads_in` | `coach_gun` *(opt)* | 12 | 0.40 s | No | Bead sight center |
| `fp_coach_ads_loop` | `coach_gun` *(opt)* | 60 | 2.00 s | Yes | — |
| `fp_coach_fire_left` | `coach_gun` *(opt)* | 20 | 0.67 s | No | `f1`: `coach-fire` + L muzzle FX |
| `fp_coach_fire_right` | `coach_gun` *(opt)* | 20 | 0.67 s | No | `f1`: `coach-fire` + R muzzle FX |
| `fp_coach_fire_both` | `coach_gun` *(opt)* | 26 | 0.87 s | No | `f1`: `coach-fire` (+6 dB) + dual FX |
| `fp_coach_reload_full` | `coach_gun` *(opt)* | 87 | 2.90 s | No | `f14`: `coach-break`, `f38`: `coach-shell` (L), `f58`: `coach-shell` (R), `f78`: `coach-snap` |
| `fp_coach_holster` | `coach_gun` *(opt)* | 22 | 0.73 s | No | — |
| `fp_percussion_draw` | `percussion_pistol` *(opt)* | 26 | 0.87 s | No | `f7`: `equip-percussion` |
| `fp_percussion_idle` | `percussion_pistol` *(opt)* | 90 | 3.00 s | Yes | — |
| `fp_percussion_fire` | `percussion_pistol` *(opt)* | 24 | 0.80 s | No | `f3`: `percussion-fire` + smoke plume |
| `fp_percussion_reload_full` | `percussion_pistol` *(opt)* | 126 | 4.20 s | No | `f10`: `percussion-reload`, `f105`: cap click |
| `fp_percussion_holster` | `percussion_pistol` *(opt)* | 18 | 0.60 s | No | — |

---

## 3. Multi-Room AI Enemy Design & Browser-Friendly Architecture

### 3.1 Three Gothic-Fantasy Enemy Archetypes

Every archetype reacts specifically to **candlelight vs darkness** and **footstep/gunshot acoustics** — no generic zombie AI clones.

| Property | `wax_servant` — **The Wax-Bound Servant** | `vesper_stalker` — **The Vesper Choir Stalker** | `wing_warden` — **The Wing Warden (Bell-Bearer)** |
|---|---|---|---|
| **Visual Silhouette** | Stooped 18th-c. footman in frayed livery fused with dripping ivory beeswax mounds & 2–3 dim melted shoulder tapers (1.72 m tall) | Gaunt veiled penitent in rain-darkened damask robes, milky sightless eyes, elongated pale fingers scratching walls (crouched 1.35 m / standing 1.90 m) | Towering iron-masked palazzo majordomo (2.18 m), quilted oxblood surcoat, cracked bronze hall-bell on shoulder rod, heavy wrought-iron cane/halberd |
| **Role & Placement** | Primary patrol/ambusher (Wing 1 late Hall/Parlor & Wing 2). Breaks tension in small groups (1–2). | Light/sound predator (Wing 2 galleries, dark vaulted corridors). Punishes sprinting & careless gunshots. | Relentless apex stalker (single roaming instance across connected rooms, Wings 1–3). Pushes player toward Safe Room & stealth routes. |
| **HP / Stagger Threshold** | `110 HP` / Stagger `80` | `85 HP` / Stagger `55` (high blind bonus) | `750 HP` (armor) / Kneel Stagger `160` (`6.0 s` kneel) |
| **Speed (Patrol / Chase)** | `0.78 m/s` / `1.65 m/s` (faster than walk `1.30`, slower than jog `2.55`) | `0.95 m/s` / `2.45 m/s` (burst lunge `4.2 m/s` for `0.45 s`) | `0.90 m/s` / `1.95 m/s` (relentless stride, **opens unlocked doors**) |
| **Sight Range & FOV** | `10 m`, `110°` cone (blind in dark without player light) | **`4 m`**, `90°` cone (nearly blind — relies on sound & bright beams!) | `13 m`, `120°` cone + sees candle glow through cracked doors |
| **Hearing Multiplier** | `1.00×` | **`1.85×`** (hears even normal walking through rugs!) | `1.25×` (tracks gunshots across entire wing) |
| **Light Interaction** | Drawn weakly to `candle`/`lantern`; **flinches (`0.8 s`)** when hit first time by ADS `bullseye_lantern` glare | **Photophobic:** ADS `bullseye_lantern` beam (`< 7 m`) triggers **`Blinded/Recoil` (`3.2 s`)**, opening critical `1.8×` dmg; firing loud guns cancels blind into shriek-lunge! | **Unaffected** by glare (iron visor slots). Spots open `candle`/`lantern`/`bullseye` effortlessly; **player must shutter `bullseye_lantern` & crouch** in dark corners to slip past! |
| **Melee Attack & Damage** | Grab / wax-club swipe (`1.5 m`, `0.62 s` windup, `24 HP`) | Overhead claw lunge (`2.0 m`, `0.48 s` windup, `28 HP`) | Iron cane sweep / bell-crush (`2.1 m`, `0.78 s` windup, `38 HP`, breaks weak guard) |
| **Unique Diegetic Tell** | Wet wax cracking + faint warm orange glow drifting ahead around corners | Dry scraping fingernails + irregular whispering pitch rising with suspicion | Rhythmic heavy stone bootsteps + muted cracked bronze bell toll (`10–18 m` audible warning!) |

**Enemy Blender Animation Clips (uniform naming per `<arch>` ∈ `{wax, vesper, warden}`):**
`<arch>_idle`, `<arch>_walk`, `<arch>_investigate`, `<arch>_chase`, `<arch>_attack_windup`, `<arch>_attack_strike`, `<arch>_stagger_head`, `<arch>_stagger_leg`, `<arch>_blind_recoil` *(wax/vesper)*, `<arch>_kneel_loop` *(warden)*, `<arch>_down_loop`, `<arch>_death`, `<arch>_open_door` *(warden/wax)*. Target **18–32 bones/enemy**, plus up to 32 `coat_*` bones where a coat is simulated (`engine/src/ai/coatSim.js`), `30 FPS`, root motion disabled (AI steering owns transform).

---

### 3.2 Full AI State Machine

```mermaid
stateDiagram-v2
    [*] --> Patrol
    Patrol --> Investigate: Hear sound >= thresh OR spot fleeting light
    Patrol --> Suspicious: Visibility V >= 0.25 (S rises at V >= 0.20)
    Investigate --> Suspicious: Sound repeated / close light glimpse
    Investigate --> Patrol: Reached stimulus & scan timer expired (8 s)
    Suspicious --> Chase: Suspicion S >= 1.0
    Suspicious --> Investigate: Lost sight, last-known point queued
    Suspicious --> Patrol: S decayed to 0 (safe-room or dark hide)
    Chase --> Attack: dist <= attackRange & clear LOS
    Chase --> Suspicious: LOS lost > 4.0 s (moves to lastKnownPos)
    Attack --> Chase: Attack recovery done & dist > attackRange
    Patrol --> Staggered: Stagger meter >= thresh OR Parry OR Glare-blind
    Investigate --> Staggered: Stagger meter >= thresh OR Parry OR Glare-blind
    Suspicious --> Staggered: Stagger meter >= thresh OR Parry OR Glare-blind
    Chase --> Staggered: Stagger meter >= thresh OR Parry OR Glare-blind
    Attack --> Staggered: Timed Parry / Headshot crit / Coach-gun blast
    Staggered --> Chase: Timer done & player visible
    Staggered --> Suspicious: Timer done & player hid in dark
    Staggered --> Downed: HP <= 0 OR leg cripple burst
    Downed --> Patrol: (optional Wax revives once @30% HP after 28 s if not finished)
    Downed --> [*]: Dead (ragdoll-freeze / sink after fade)
```

#### Exact Transition Timers & Hysteresis

| State | Behavior | Entry / Exit Rules |
|---|---|---|
| `Patrol` | Follows room-portal loop waypoints at `patrolSpeed`. Pauses `2.5–4.5 s` at corner inspect nodes. | Transitions on sound stimulus ≥ `hearingThresh` or visual `V >= 0.25` (suspicion `S` begins accumulating at `V >= 0.20`). |
| `Investigate` | Walks toward `lastStimulusPos` at `1.15× patrolSpeed`. Performs `8.0 s` left/right head-scan sweep upon arrival. | Any closer sound resets `lastStimulusPos` and timer. Clear sight → `Suspicious`. Timer expire → `Patrol`. |
| `Suspicious` | Raises head/lantern/bell toward `lastKnownPos`; emits archetype alert vocal (`enemy-warden-alert`, `enemy-vesper-whisper`). Suspicion meter `S ∈ [0, 1]`. | **`S >= 1.0` → `Chase`** (fires `sting-spotted` once with `12 s` cooldown). If LOS drops, walks to `lastKnownPos` before decaying `S` over `5.5 s` (`0` → `Patrol`). |
| `Chase` | Active pursuit across room portals at `chaseSpeed`, steering cleanly around furniture. | If `dist <= attackRange` & facing within `35°` & LOS clear → `Attack`. If LOS broken **> `4.0 s`** → drops to `Suspicious` (remembers exact `lastKnownPos`!). **Entering Safe Room** immediately caps `S = 0.2`, drops to `Suspicious` at portal threshold. |
| `Attack` | Commits to `windup` (parryable telegraph!) → `strike` active window (`0.14 s`) → `recovery` (`0.65–1.0 s`). Zero instant warping; subtle `1.2 m/s` forward root impulse during lunge only. | Returns to `Chase` after recovery unless staggered/parried mid-windup. |
| `Staggered` | Plays `stagger_head` (`1.9 s`), `stagger_leg` (`2.4 s`), `blind_recoil` (`3.2 s` vesper / `0.8 s` wax), or `kneel_loop` (`6.0 s` warden). **Damage taken during `Staggered` gets `1.25×` stagger-vuln bonus; `shove_parry` knocks back `1.4 m` into wall!** | Ignores re-stagger for `0.6 s` post-recovery (anti-stunlock hysteresis). |
| `Downed` | Non-blocking ground corpse pose (`BODY_RADIUS` disabled so player never gets trapped in doorways!). | `wax_servant` killed by body shots only has a `25%` **optional Hardcore** chance to rise once at `30% HP` after `28 s`; headshot kills or coach-gun finishers stay dead permanently. |

---

### 3.3 Light-and-Sound Sensory Model

#### A. Visual Detection Equation `V(e, p)` (Evaluated at `10 Hz`)

For each active enemy `e` within `sightRange_e`, check:
1. **Horizontal FOV:** `dot(enemyForward, dirToPlayer) >= cos(fov_e / 2)`.
2. **LOS Raycast:** Single ray from `enemyEyePos` to `playerChestPos` (`Y = eye - 0.25`) against room occlusion BVH + closed door planes. (Open portals pass; closed doors block completely unless ajar/cracked glass.)
3. **Illumination Visibility Score `I_vis`:**

$$I_{\text{vis}} = \text{clamp}\!\left(I_{\text{room}}(p) + L_{\text{tool}}(\text{held}, \text{shutter}),\; 0.06,\; 1.25\right) \cdot C_{\text{stance}}$$

- `I_room(p)`: Pre-tagged per-zone ambient luminance (`0.10` dark corridor, `0.25` dim Zone C parlor corner, `0.55` lit Zone A chandelier circle, `0.48` Zone B hearth pool). Can sample baked `gi_sh_r/g/b` L0 band at `player.(x, y, z)` for zero extra cost!
- `L_tool`:
  - `null` (unlit/holstered): `0.00`
  - `bullseye_lantern` (shutter **closed**): `0.08`
  - `bullseye_lantern` (shutter **open**, facing away > `90°`): `0.22` (spill)
  - `bullseye_lantern` (shutter **open**, facing enemy < `45°`): `0.95` (strong beam reveals you!)
  - `candle`: `0.85`
  - `lantern`: `1.00`
- `C_stance`: Standing `1.00`, Crouching `0.58` (near-invisible at `> 6 m` in dark rooms when shuttered!).
- **Final visibility strength:**

$$V(e, p) = I_{\text{vis}} \cdot \left(1 - \left(\frac{d}{R_{\text{sight}, e}}\right)^{1.4}\right)$$

- **Suspicion Meter Integration (inside `Patrol` / `Investigate` / `Suspicious`):**
  - If `V >= 0.20`: `S += dt * (0.45 + 1.85 * V) * archSightGain_e` (entering `Suspicious` at `V >= 0.25`; if player shines `candle`/`lantern` `< 3.5 m` straight into enemy face, `V > 0.85` fills `S` in **`< 0.55 s`**!).
  - If `V < 0.20`: `S = max(0, S - dt * 0.18)`.
- **Bull's-Eye Glare Counter-Check (reuses `portraitClue.js` cone-dot idiom):**
  If `held === 'bullseye_lantern'` (or `'flashlight'`) AND shutter is open AND `isADS`:
  ```js
  const glare = smoothstep(0.90, 0.98, dirToEnemy.dot(beamDir)) * (1 - smoothstep(4.5, 8.0, dist));
  // Requires clear LOS and enemy facing within 110° of player (beam hits eyes)
  if (glare > 0.65 && facingPlayer > -0.34) enemy.glareAccum += dt;
  if (enemy.glareAccum >= 0.32) triggerBlindRecoil(enemy); // 3.2 s vesper, 0.8 s wax
  ```

#### B. Sound Emission & Propagation Model

Every player/world action broadcasts `{ x, y, z, roomId, radius, priority, sourceTag }` to the AI Sound Bus:

| Player / World Action | Floor: `rug` | Floor: `wood` | Floor: `stone` | Priority | Notes |
|---|---:|---:|---:|---:|---|
| Crouch Walk | `1.2 m` | `2.4 m` | `2.0 m` | Low | Safe past `wax_servant` & `wing_warden` |
| Normal Walk | `3.2 m` | `5.8 m` | `5.2 m` | Low | `vesper_stalker` (`1.85×`) hears `wood` at `10.7 m`! |
| Tense Jog (`Shift`) | `7.5 m` | `12.5 m` | `11.5 m` | Med | Alerts every enemy in same room + adjacent open doorway |
| `bullseye_lantern` Shutter Snap | — | `4.0 m` | `4.0 m` | Low | Subtle brass click — don't toggle right beside a Stalker |
| Door Open / Locked Rattle | — | `8.5 m` | `8.5 m` | Med | Opening creaking door draws nearby patrols |
| Revolver Reload Latch / Shell | — | `4.8 m` | `4.8 m` | Low | Safe behind closed door |
| `revolver_webley` Shot | — | **`24.0 m`** | **`24.0 m`** | **High** | Cross-wing alert |
| `coach_gun` Shot | — | **`34.0 m`** | **`34.0 m`** | **Critical** | Pulls `wing_warden` from far portals |
| `percussion_pistol` Shot | — | **`26.0 m`** | **`26.0 m`** | **High** | Huge echo + smoke cloud |
| Shattered Glass / Puzzle Latch | — | `10.0–15.0 m` | `10.0–15.0 m` | Med | Scripted world cues |

- **Cross-Room Door Attenuation:** When computing perceived radius for enemy `e` in another room:
  - Open portal: `1.00×` radius (direct corridor path distance via portal center, NOT Euclidean through walls).
  - Closed unlocked oak door: `0.58×` effective radius.
  - Locked heavy door / solid masonry wall: `0.32×` effective radius (`revolver_webley` still audible faintly at `~7.7 m` behind wall!).
- **Effective Check:** `perceivedDist <= event.radius * doorAtten * enemy.hearingMult`.

---

### 3.4 Room-Portal Navigation & Local Steering (Zero Heavy Nav Libraries)

Aligned with the existing lightweight architecture (`walk.js` distance field + future `three-mesh-bvh`), **do NOT ship `recast-navigation` WASM**. Use a 2-tier hierarchical solver (<3 KB JS, <0.25 ms/frame total for 4 enemies):

1. **Tier 1 — Room-Portal Graph A\* (runs only when target room changes or door state flips):**
   - Nodes = rooms (`zone_a`, `zone_b`, `zone_c`, plus Wing 2–3 rooms `zone_d`..`zone_i`; `zone_e` is the Safe Room).
   - Edges = doorway portals with `{ id, pos, width, height, doorState: 'open'|'closed'|'locked'|'safe_seal', roomA, roomB }`.
   - Grounded baseline portal (`portal_ab`): `zone_a` ↔ `zone_b` doorway at **`X = 3.80..4.04 m, Z ∈ [-9.80, -8.60], width = 1.20 m, height = 2.58 m`** (matching `roomBuilder.js:184` & `studyParlorBuilder.js:1018`).
   - Traversal rules: `wing_warden` & `wax_servant` can traverse `open` and `closed` (unlocked) portals (plays `open_door` for `1.2 s` before stepping through); **no enemy** traverses `locked` puzzle doors or `safe_seal` Safe Room portals.

2. **Tier 2 — Intra-Room Steering & Obstacle Avoidance (20 Hz tick, 60 Hz velocity lerp):**
   - Steer straight toward `nextPortal.center` (or `targetPos` if in same room) while checking:
     - **Distance-field repulsion (`walk.js` `sample(x, z)`):** Follow the exact gradient `(gx, gz)` when clearance `< enemyRadius + 0.25 m` so enemies never grind on bookcases, armchairs, or chandelier debris!
     - **Local ray/whisker fan (3 rays: `0°, ±32°`, length `1.35 m`):** Steer smoothly around waist-high props (tea table, study desk) by picking the widest unobstructed side.
     - **Enemy-to-enemy separation:** Inverse-distance push force when two enemies come within `1.0 m` (prevents overlapping silhouettes in doorways).
   - **Portal Approach Funnel:** Narrow steering offset when within `1.2 m` of a doorway so enemies pass squarely through `1.20 m` frames instead of clipping jambs.
   - **Stuck Recovery:** If realized movement over `1.2 s` is `< 0.15 m` while in `Chase`/`Investigate`, inject a `0.8 s` tangential detour bias (sign flips per attempt); after 2 retries, fall back to `Investigate` last valid node.

---

### 3.5 RE-Style Hit Zones, Stagger & Safe-Room Rules

Attach simple lightweight hit-zone proxy shapes (capsules/spheres parented to enemy skeleton bones — **0.01 ms** raycast cost, far cleaner and fairer than skinning triangles):

| Hit Zone | Parent Bone | Damage Mult | Stagger Mult | Special Effect |
|---|---|---:|---:|---|
| **Head / Cranium** | `head` | **`2.6×`** *(Warden: `1.5×`)* | **`2.3×`** | Instant flinch on `wax_servant`; **blinds/interrupts** `vesper_stalker` |
| **Visor / Eye Slit** *(Warden only)* | `head` | `2.2×` | **`3.0×`** | Sparks + `bullet-impact-metal` clang; knocks off mask plate after 3 hits? (Visual payoff!) |
| **Torso / Core** | `spine_02` | `1.0×` *(Warden armor: `0.35×`)* | `1.0×` | Warden armor emits metallic ricochet spark + `bullet-impact-metal` |
| **Arms / Weapon Hand** | `upper_arm_*` | `0.85×` | `1.25×` | Interrupts `Attack` windup cleanly |
| **Legs / Knees** | `thigh_*` / `shin_*` | `0.80×` | **`1.85×`** | Forces `stagger_leg` kneel (`2.4 s`), slowing chase speed `-35%` for `10 s` |

- **Hit Reaction & Death Feedback:** Hit zones carry `userData.enemyId` and `userData.hitZone` so the shooting raycast returns exact world impact point → spawn tiny blood/wax/spark puff decal + directional `bullet-impact-*` sound.
- **Safe-Room Aggro Rules (Warm Haven Contract):**
  - Designated Safe Room portal carries `doorState: 'safe_seal'` and a trigger plane inside the threshold (`+0.3 m` deep).
  - **Rule 1 (Hard Barrier):** Enemy pathfinding treats `safe_seal` as impassable (`Infinity` edge cost). Closing the Safe Room door latches automatically behind the player.
  - **Rule 2 (De-Aggro & Acoustic Relief):** Inside the Safe Room, `tension` decays smoothly over `4.0 s` to `0.0`, `sting-safe-room` soft chord plays, `ambience-safe-room` swells warmly, and any chasing enemy halts `1.5 m` outside the door, waits `4.0 s` listening/rattling handle once (`door-slam-far` / `enemy-warden-bell`), then transitions `Suspicious → Patrol` toward a **backoff node ≥ `7.5 m` away** so the player is **never spawn-camped** upon stepping back out!
  - **Rule 3 (Save Point):** Safe Room ledger/desk saves progress (`localStorage` / JSON snapshot) + resets enemy patrol positions to non-camping nodes.

---

### 3.6 Browser 60 FPS Enemy Budget & Scheduling

| Constraint | Hard Cap / Strategy |
|---|---|
| **Active Full-AI Enemies** | **1–4 simultaneous** (typical room: `0–2`; peak climax: `4` max). Never spawn a crowd! |
| **Inactive Rooms** | Serialized lightweight state records `{ id, arch, roomId, hp, patrolIdx, state }` → **0** scene graph updates, **0** skinning, **0** draw calls. |
| **Tick Staggering** | Sensory (`V`, raycasts): **`10 Hz`** round-robin (1 enemy per frame mod 4). Steering/avoidance: **`20 Hz`**. Animation mixer + smooth velocity: **`60 Hz`**. |
| **Bone / Tri Budget** | Max `32` bones; **`12–24K` tris LOD0 / `5–9K` tris LOD1** (`03` §3.2; detail carried by baked 2K/1K normal/AO maps) |
| **Shadow Policy** | Only active enemies inside current lit zone render into dynamic handheld/key shadow casters (`dynamicShadowCaster = true` matching `main.js:1006`). Far/unlit enemies skip shadow pass. |

---

## 4. Spatial Audio & Acoustic Cohesion

### 4.1 Floor-Material Footstep Mapping

Extend `walk.js` (or `scene_spec.json` zones) with a fast `getFloorMaterial(x, z, roomId)` lookup returning `'stone' | 'wood' | 'rug'`. Zero per-step raycasting needed for flat floors!

**Current Runtime Rooms (Exact Coordinates from `roomBuilder.js` & `studyParlorBuilder.js`):**

| Zone | Material | Exact Runtime Bounds | Sound Event (`walk` / `jog` / `crouch`) | Step Impulse Mult | Acoustic Gain Mult |
|---|---|---|---|---:|---:|
| **Zone A — Grand Hall** | `stone` | `X ∈ [-3.80, +3.80]`, `Z ∈ [-11.40, 0.00]` (`DiamondStoneFloor`) | `footstep-stone*` | `1.00×` | `1.00×` |
| **Zone B — Library Study (Base)** | `wood` | `X ∈ [4.04, 9.84]`, `Z ∈ [-11.40, -5.20]` (`hardwoodFloor`) | `footstep-wood*` | `0.90×` | `1.10×` *(creak!)* |
| **Zone B — Crimson Persian Rug** | `rug` | Rect `3.40 × 4.50 m` centered `(6.95, -8.25)` → `X ∈ [5.25, 8.65]`, `Z ∈ [-10.50, -6.00]` | `footstep-rug*` | `0.62×` | `0.55×` *(quiet!)* |
| **Zone B — Hearth Stone Slab** | `stone` | Fireplace apron `X ∈ [4.94, 6.98]`, `Z ∈ [-11.40, -10.68]` (`studyParlorBuilder.js:280,1042`, `2.04 × 0.74 m` at `[5.96, 0, -11.40]` offset `+0.35 Z`) | `footstep-stone*` | `1.00×` | `1.00×` |
| **Zone C — Parlor Alcove (Base)** | `wood` | `X ∈ [4.04, 9.24]`, `Z ∈ [-5.20, 0.00]` (`hardwoodFloor`) | `footstep-wood*` | `0.90×` | `1.10×` |
| **Zone C — Round Persian Rug** | `rug` | Circle `radius = 1.82 m` centered `(6.64, -2.55)` → `(x-6.64)² + (z+2.55)² <= 3.312` | `footstep-rug*` | `0.62×` | `0.55×` |
| **Future Wings 2–3** | `userData.floorMaterial` | Read from BVH foot-ray hit face or `roomDef.floorZones[]` in `scene_spec.json` | Fallback: `footstep` | `1.00×` | `1.00×` |

> **Gameplay Tie-In:** Staying on the crimson Persian rugs in Zones B & C **genuinely halves player footstep noise** — both audibly in the player's headphones and mathematically in `vesper_stalker`'s AI hearing check!

---

### 4.2 Web Audio 3D Spatial Graph Extending `engine/src/sound.js`

Keep **0 KB** extra npm dependencies — native Web Audio API (`PannerNode` + `ConvolverNode` + `BiquadFilterNode`) handles everything cleanly at 60 FPS.

```
[2D UI / HUD / Player Foley] ──► uiGain ──────────────────────────────────────────┐
[Tension / Heartbeat Loops]  ──► tensionGain ─────────────────────────────────────┤
                                                                                  ├──► masterGain ──► DynamicsCompressor ──► destination
[Spatial Voice (pool ≤ 16)]                                                       │
  BufferSource ─► voiceGain ─► PannerNode(HRTF) ─► occFilter(LPF) ─┬─► dryGain ───┤
                                                                   └─► wetSend ───┤
                                                                                  ▼
                                      ┌─► ConvolverNode(Room A IR) ─► wetGainA ───┤
                                      └─► ConvolverNode(Room B IR) ─► wetGainB ───┘
```

#### Implementation Spec for `engine/src/sound.js`

1. **`AudioListener` Sync (called every frame in `animate()`):**
   ```js
   const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
   const up  = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
   const L = ctx.listener;
   if (L.positionX) {
     L.positionX.value = camera.position.x; L.positionY.value = camera.position.y; L.positionZ.value = camera.position.z;
     L.forwardX.value = fwd.x; L.forwardY.value = fwd.y; L.forwardZ.value = fwd.z;
     L.upX.value = up.x; L.upY.value = up.y; L.upZ.value = up.z;
   } else { // Safari legacy fallback
     L.setPosition(camera.position.x, camera.position.y, camera.position.z);
     L.setOrientation(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z);
   }
   ```
   *(Web Audio and Three.js share the exact same right-handed Y-up `-Z` forward convention!)*

2. **`PannerNode` Defaults (per spatial event):**
   - `panningModel = 'HRTF'`
   - `distanceModel = 'inverse'`
   - `refDistance = 1.6`, `rolloffFactor = 1.35`, `maxDistance = 38.0` (gunshots override: `refDistance = 4.5`, `rolloffFactor = 0.85`, `maxDistance = 55.0`).
   - Gunshots in large halls also fire a delayed **tail event** (`revolver-tail-hall` / `revolver-tail-study`) offset by `65–140 ms`.

3. **Per-Room `ConvolverNode` Reverb Crossfading (Dual-Slot):**
   Maintain **two** active convolver slots (`convA`, `convB`) and crossfade `wetGainA / wetGainB` over **`0.85 s`** whenever the player crosses a doorway portal (zero crackle, zero glitch). Supports authored mono/stereo `.wav` IRs *plus* a deterministic procedural exponentially-decayed velvet-noise IR fallback if an IR file is absent:

| Room Acoustic Preset | RT60 (s) | Pre-delay (ms) | Wet Send (Footsteps / Guns) | High-Shelf Damp (Hz) | Acoustic Character |
|---|---:|---:|---:|---:|---|
| `hall` (`zone_a` Grand Hall) | **`1.85 s`** | `24 ms` | `0.34` / `0.58` | `4200 Hz` | Tall stone barrel vault slap + long marble tail |
| `study` (`zone_b` Library Study) | **`0.75 s`** | `10 ms` | `0.18` / `0.32` | `2900 Hz` | Books & heavy rug soak highs; intimate timber warmth |
| `parlor` (`zone_c` Parlor Alcove) | **`0.62 s`** | `8 ms` | `0.15` / `0.28` | `2600 Hz` | Heavy velvet curtains + round rug swallow echo |
| `cloister` (`zone_d` Portrait Cloister) | **`1.35 s`** | `18 ms` | `0.28` / `0.48` | `3600 Hz` | Narrow masonry corridor flutter |
| `safe_room` (`zone_e` Steward's Hearth) | **`0.48 s`** | `6 ms` | `0.10` / `0.20` | `2400 Hz` | Intimate, dry, protective fireplace stillness |
| `atelier` (`zone_f` Mason's Atelier) | **`1.45 s`** | `16 ms` | `0.30` / `0.50` | `3800 Hz` | Hard plasterwork & carved stone reflections |
| `rotunda` (`zone_g` Clockwork Rotunda) | **`2.35 s`** | `30 ms` | `0.42` / `0.65` | `3400 Hz` | Tall `7.20 m` vaulted stone dome + ticking brass ring |
| `conservatory` (`zone_h` Moonlit Conservatory) | **`1.95 s`** | `22 ms` | `0.36` / `0.55` | `5000 Hz` | Crisp leaded-glass slap + cistern water shimmer |
| `reliquary` (`zone_i` Horologist's Reliquary) | **`1.10 s`** | `14 ms` | `0.24` / `0.40` | `3200 Hz` | Compact vaulted timber-and-stone study |

4. **Door & Wall Acoustic Occlusion (`BiquadFilterNode` type `'lowpass'`):**
   - Same room, clear LOS: `18000 Hz`, gain `1.00×`
   - Adjacent room, **open** portal: `6500 Hz`, gain `0.85×`
   - Adjacent room, **ajar** door: `3200 Hz`, gain `0.68×`
   - Adjacent room, **closed** oak door: **`650 Hz`**, gain `0.48×`
   - Wall / locked heavy room separation: **`320 Hz`**, gain `0.30×`
   *(Update smoothly via `setTargetAtTime(hz, ctx.currentTime, 0.08)` so opening a door literally lifts the muffle off a distant bell toll!)*

5. **Voice Pool & Priority Cap:** Max **`16` concurrent spatial voices**. Priority tiers: `3` (Gunshots, Attacks, Stings) > `2` (Enemy tells, Doors, Reloads) > `1` (Footsteps, Debris). When pool fills, steal oldest lowest-priority voice via `5 ms` fade-out. Player's own `play(name, opts)` remains backwards compatible when called with no `opts` (`sound.play('footstep')` stays 2D/player-local).

6. **Extended API Surface on `createSound()`:**
   - `play(name, { pos, gain = 1, pitch = 1, rateJitter = 0, roomId, occlusion = 0, priority = 1, panOffset = 0, maxDist, refDist } = {})`
   - `setListener(camera)`
   - `setRoom(roomId)` (crossfades `ConvolverNode` & room ambience bed)
   - `setTension(t, hpNorm)` (`t ∈ [0, 1]`)
   - `duckAmbience(targetDb, sec)` (stings/safe-room relief)

---

### 4.3 Dynamic Tension & Heartbeat Layer

Compute scalar `tension ∈ [0, 1]` every frame (smoothed `k_up = 2.8 s⁻¹`, `k_down = 0.45 s⁻¹` so panic snaps up fast and lingers heavily):

```js
const proxTerm   = closestEnemyDist < 14 ? Math.pow(1 - closestEnemyDist / 14, 1.8) : 0;
const stateTerm  = anyChase ? 0.55 : (anySuspicious ? 0.25 : 0);
const hpTerm     = playerHP < 45 ? (1 - playerHP / 45) * 0.45 : 0;
const darkTerm   = (!held || shutterClosed) ? Math.min(0.18, darkSeconds * 0.015) : 0;
const rawTension = inSafeRoom ? 0.0 : Math.min(1.0, proxTerm * 0.65 + stateTerm + hpTerm + darkTerm);
```

- **`heartbeat-slow` loop (`62 BPM`):** Fades in cleanly from `tension = 0.28` (`0.0`) → `0.62` (`0.65` gain).
- **`heartbeat-fast` loop (`118 BPM`):** Crossfades over `heartbeat-slow` from `tension = 0.60` (`0.0`) → `0.95` (`0.90` gain).
- **`player-breath-tense` loop:** Subtle close-mic shaky exhale layer fades in above `tension = 0.55` OR `playerHP < 35` OR `jogDuration > 6.0 s`.
- **Ambience Psychoacoustic Ducking:** Room ambience gently lowers by `-6 dB` and rolls high-end to `3200 Hz` as `tension → 1.0`, isolating footsteps and heartbeat right in the center of the player's skull!

---

### 4.4 Expanded `sounds.json` Event Table

All **19 existing events** from `engine/src/sound.js` are preserved verbatim. **Migration path:** move `engine/audio/sounds.json` → `candlelight_test_01/audio/sounds.json` (served at `./audio/`, matching `sound.js` relative fetch URLs). Ship compressed SFX/ambience as **Opus `.webm`** alongside **`.m4a`/`.ogg` fallback** (e.g., array or browser-probed source extension) for Safari compatibility; keep short impulse responses uncompressed mono/stereo `.wav`. `sounds.json` remains flat `event -> string | string[]` for full backward compatibility, with an optional `"reverbs"` block ignored by the legacy loader until upgraded.

#### Existing Events (Preserved Verbatim)
`ambience`, `footstep`, `pickup`, `examine-open`, `examine-close`, `bag-open`, `bag-close`, `equip-candle`, `equip-flashlight`, `equip-lantern`, `door-locked`, `pick-use`, `drawer-open`, `dial-click`, `box-wrong`, `box-open`, `key-turn`, `door-open`, `note-added`.

#### New Event IDs

| Category | Event ID | Routing | Loop | Good Length | AI Noise (m) | Trigger / Notes |
|---|---|---|:---:|---|---:|---|
| **Surface Steps** | `footstep-stone` | 2D* | No | 0.20–0.35 s | `5.2 m` | Zone A limestone, hearth slab (3–5 takes) |
| | `footstep-wood` | 2D* | No | 0.20–0.38 s | `5.8 m` | Zones B/C hardwood planks + light creak |
| | `footstep-rug` | 2D* | No | 0.18–0.30 s | `3.2 m` | Muffled Persian wool rug thump |
| | `footstep-stone-jog` | 2D* | No | 0.20–0.32 s | `11.5 m` | Heavy brisk bootstrike + stone grit |
| | `footstep-wood-jog` | 2D* | No | 0.22–0.35 s | `12.5 m` | Resonant hollow plank thud |
| | `footstep-rug-jog` | 2D* | No | 0.18–0.28 s | `7.5 m` | Muffled fast stomp |
| | `footstep-stone-crouch` | 2D* | No | 0.22–0.35 s | `2.0 m` | Soft sole roll |
| | `footstep-wood-crouch` | 2D* | No | 0.25–0.40 s | `2.4 m` | Careful quiet creak-free step |
| | `footstep-rug-crouch` | 2D* | No | 0.18–0.30 s | `1.2 m` | Barely audible brush |
| | `land-soft` | 2D* | No | 0.25 s | `4.5 m` | Stepping down plinth/low step |
| | `crouch-cloth` | 2D | No | 0.30–0.45 s | `0.8 m` | Wool coat rustle entering/leaving crouch |
| **Tools / Lights** | `equip-bullseye_lantern` | 2D | No | 0.45 s | `1.5 m` | Brass handle clink + wick slide *(aliases `equip-flashlight`)* |
| | `shutter-open` | 2D | No | 0.18 s | `4.0 m` | Crisp brass hood slide open |
| | `shutter-close` | 2D | No | 0.18 s | `4.0 m` | Metallic snap shut |
| | `oil-refill` | 2D | No | 1.10 s | `1.5 m` | Glug + cap twist |
| | `lantern-creak` | 2D | No | 0.35 s | `0.5 m` | Subtle bail wire squeak on fast turns |
| | `candle-extinguish` | 2D | No | 0.35 s | `0.5 m` | Soft breath snuff + wisp |
| **Firearms / Combat** | `equip-revolver` | 2D | No | 0.55 s | `2.0 m` | Leather holster draw + steel heft |
| | `revolver-fire` | 2D+Tail | No | 0.65 s | **`24.0 m`** | Deep black-powder crack + brass ring |
| | `revolver-dry` | 2D | No | 0.12 s | `2.5 m` | Crisp hammer click on empty chamber |
| | `revolver-open` | 2D | No | 0.35 s | `4.8 m` | Top-break latch clack + extractor ping |
| | `revolver-shell` | 2D | No | 0.22 s | `2.0 m` | Brass cartridge sliding into cylinder |
| | `revolver-close` | 2D | No | 0.28 s | `4.8 m` | Heavy top-break lock snap |
| | `revolver-tail-hall` | Wet | No | 2.10 s | — | Stone vault reflection tail |
| | `revolver-tail-study` | Wet | No | 0.95 s | — | Timber room slap tail |
| | `equip-coach_gun` | 2D | No | 0.70 s | `2.5 m` | Double-barrel heft |
| | `coach-fire` | 2D+Tail | No | 0.85 s | **`34.0 m`** | Chest-punching 12-ga roar |
| | `coach-break` | 2D | No | 0.40 s | `5.2 m` | Hinge drop + spring eject |
| | `coach-shell` | 2D | No | 0.28 s | `2.0 m` | Paper-hull slide |
| | `coach-snap` | 2D | No | 0.32 s | `5.2 m` | Heavy breech lockup |
| | `equip-percussion` | 2D | No | 0.60 s | `2.0 m` | Coat-pocket brass draw |
| | `percussion-fire` | 2D+Tail | No | 0.75 s | **`26.0 m`** | Cap pop + booming black powder |
| | `percussion-reload` | 2D | No | 1.80 s | `3.0 m` | Ramrod scrape + percussion cap pinch |
| | `shove-whoosh` | 2D | No | 0.25 s | `2.2 m` | Leather glove air swing |
| | `shove-hit` | 3D | No | 0.28 s | `4.5 m` | Dense wet leather thud |
| | `parry-clang` | 3D | No | 0.45 s | `8.5 m` | Sharp iron/brass deflect ring |
| | `bullet-impact-stone` | 3D | No | 0.30 s | `7.5 m` | Lead chip + plaster dust ping |
| | `bullet-impact-wood` | 3D | No | 0.28 s | `6.5 m` | Dry mahogany splinter thwack |
| | `bullet-impact-flesh` | 3D | No | 0.25 s | `4.0 m` | Muted wax/wet meat thud |
| | `bullet-impact-metal` | 3D | No | 0.45 s | `9.5 m` | Warden visor/armor ricochet |
| **Enemy Foley (3D HRTF)** | `enemy-wax-step` | 3D | No | 0.32 s | — | Sticky heavy shoe drag + wax crack |
| | `enemy-wax-groan` | 3D | No | 1.1–1.8 s | — | Hollow labored breath / tallow hiss |
| | `enemy-wax-attack` | 3D | No | 0.55 s | — | Telegraph lunge grunt |
| | `enemy-wax-stagger` | 3D | No | 0.60 s | — | Wet stumble + taper clatter |
| | `enemy-wax-down` | 3D | No | 0.90 s | — | Heavy heap collapse |
| | `enemy-vesper-scrape` | 3D | No | 0.45 s | — | Nails dragging on stone/wood |
| | `enemy-vesper-whisper` | 3D | No | 1.4–2.4 s | — | Dry liturgical breath hiss |
| | `enemy-vesper-shriek` | 3D | No | 1.00 s | — | Jagged vocal alert when triggered |
| | `enemy-vesper-blind` | 3D | No | 0.95 s | — | Recoil gasp covering eyes |
| | `enemy-warden-step` | 3D | No | 0.40 s | — | Sub-heavy armored boot thud |
| | `enemy-warden-bell` | 3D | No | 1.80 s | — | Cracked bronze toll (low-pass occluded!) |
| | `enemy-warden-alert` | 3D | No | 1.10 s | — | Heavy iron exhale + double bell |
| | `enemy-warden-swing` | 3D | No | 0.65 s | — | Heavy cane whoosh + chain |
| | `enemy-warden-clang` | 3D | No | 0.50 s | — | Visor knock / cane strike floor |
| **Tension / Player / Ambience** | `heartbeat-slow` | 2D | **Yes** | 4–8 s | — | Seamless ~62 BPM low thump |
| | `heartbeat-fast` | 2D | **Yes** | 4–8 s | — | Seamless ~118 BPM panic pulse |
| | `player-breath-tense` | 2D | **Yes** | 6–10 s | — | Close-mic trembling inhale/exhale |
| | `player-hurt` | 2D | No | 0.45 s | — | Low gasp + ear-ring pulse |
| | `player-heal` | 2D | No | 1.10 s | — | Cork pop + swallow + soft exhale |
| | `sting-spotted` | 2D | No | 1.80 s | — | Dissonant bowed cello/iron sting |
| | `sting-safe-room` | 2D | No | 3.20 s | — | Warm low chord release |
| | `door-slam-far` | 3D | No | 1.20 s | `16.0 m` | Heavy palazzo door boom (scripted/AI) |
| | `ambience-hall` | 2D | **Yes** | 30–60 s | — | Drafty vault air + 96-candle crackle |
| | `ambience-study` | 2D | **Yes** | 30–60 s | — | Crackling hearth fire + clock quiet |
| | `ambience-parlor` | 2D | **Yes** | 30–60 s | — | Velvet hush + faint floor settling |
| | `ambience-safe-room` | 2D | **Yes** | 30–60 s | — | Warm stove embers + calm room tone |

*\*Note: Player footsteps (`footstep-*`) use subtle stereo `StereoPannerNode` offset (`±0.08` left/right boot) and bypass `PannerNode` distance rolloff, feeding `wetSend` into the active room `ConvolverNode` so stepping in the Grand Hall blooms organically vs deadening on the Study rug.*

#### Sample Extended `sounds.json` Schema (Backwards-Compatible)

```json
{
  "ambience": "ambience-hall.ogg",
  "ambience-hall": "ambience-hall.ogg",
  "ambience-study": "ambience-study.ogg",
  "ambience-parlor": "ambience-parlor.ogg",
  "ambience-safe-room": "ambience-safe-room.ogg",
  "footstep": ["step-stone-01.ogg", "step-stone-02.ogg", "step-stone-03.ogg"],
  "footstep-stone": ["step-stone-01.ogg", "step-stone-02.ogg", "step-stone-03.ogg"],
  "footstep-wood": ["step-wood-01.ogg", "step-wood-02.ogg", "step-wood-03.ogg"],
  "footstep-rug": ["step-rug-01.ogg", "step-rug-02.ogg"],
  "shutter-open": "bullseye-open.ogg",
  "shutter-close": "bullseye-close.ogg",
  "revolver-fire": ["rev-fire-01.ogg", "rev-fire-02.ogg"],
  "enemy-warden-bell": "warden-bell.ogg",
  "heartbeat-slow": "hb-62bpm-loop.ogg",
  "heartbeat-fast": "hb-118bpm-loop.ogg",
  "reverbs": {
    "hall": "ir-hall-1850ms.wav",
    "study": "ir-study-750ms.wav",
    "parlor": "ir-parlor-620ms.wav",
    "safe_room": "ir-saferoom-480ms.wav"
  }
}
```

---

## 5. Implementation Checklist for Claude Code (Ordered Slices)

1. **Movement & Camera Feel (`main.js`, `walk.js`):** Replace `speed=1.75`/`grip=14` with the §1.2 asymmetric speed/accel solver, crouch, 180° quick-turn, §1.3 single-phase `φ` 4-axis figure-8 head bob + locked footsteps, and §1.4 spring-damped `viewmodelPivot` reading world socket positions into `uHandPos`/`uHandDir`.
2. **Spatial Audio Upgrade (`sound.js`, `candlelight_test_01/audio/sounds.json` served at `./audio/`):** Migrate manifest from `engine/audio/sounds.json`; add `AudioListener` sync, pooled `PannerNode` (HRTF), dual-slot `ConvolverNode` crossfade + procedural fallback IR, occlusion LPF, floor-material query (`stone`/`wood`/`rug` exact Zone A–C bounds), Opus `.webm` + `.m4a`/`.ogg` codec fallback, and tension/heartbeat loops.
3. **Gloved Rig & Arsenal (`items.js`, `weapons.js`, `bag.js`):** Load `assets/models/viewmodel/fp_hand_rig.glb` (25 bones), alias `bullseye_lantern` ↔ `flashlight` keeping `portraitClue.js` working, add shutter toggle (`X`/`MMB`), ADS/recoil/focus reticle, staged interruptible reload for `revolver_webley`, and `shove_parry` (`V`/`Space` without `S`).
4. **AI Core (`ai/enemyManager.js`, `src/nav.js`, `ai/archetypes.js`):** Room-portal A* (`zone_a..zone_i`, `portal_ab..portal_exit`) + `walk.js` gradient steering, 7-state FSM, `V(e,p)` light/shutter sensory check + cross-room sound bus, bone-proxy hit zones, `zone_e` safe-room barrier + backoff node, 4-active cap with staggered 10/20 Hz ticks.
