# Candlelight Manor — World, Story, Architecture & Puzzle Bible

> **Document Scope:** Master narrative, architectural layout, interlocking puzzle graph, scripted world-reaction beats, and visual/material cohesion contract for **Candlelight Manor** (*"The Frozen Hour"*).  
> **Coordinate Convention:** Right-handed, Y-up, **`1.0 unit = 1.0 meter`**, floor datum `Y = 0.00 m`. Shared structural partition walls are **`0.24 m`** thick.  
> **Existing Baseline:** Preserves **Wing 1** (`zone_a`, `zone_b`, `zone_c`) and the full 8-step v1 escape puzzle from [`PUZZLE.md`](../engine/PUZZLE.md), [`puzzleConfig.js`](../engine/src/puzzleConfig.js), [`items.js`](../engine/src/items.js), and [`generate_scene_spec.py`](../tools/generate_scene_spec.py) with **zero breaking ID changes**.  
> **Cross-References:** Movement, gloved-hand rig, firearms, AI archetypes, and spatial audio live in `02_gameplay_ai_and_feel.md`. Package stack, shader/skinning architecture, Blender + Banana Pro 3 SOP, and budgets live in `03_tech_and_asset_pipeline.md`.

---

## 1. Core Premise, Protagonist & Gothic-Fantasy Lore (*The Frozen Hour*)

### 1.1 High Concept & Tone
**Candlelight Manor** is a grounded, hyper-realistic first-person survival-horror game set inside an abandoned 18th/19th-century European palazzo—**Palazzo Bellamore**, known to local carriage drivers only as *Casa della Lepre* (House of the Hare). Inspired by the physical weight and tactile dread of *Resident Evil 4 Remake* and *Resident Evil Village*, it treats architecture, optics, beeswax, brass, and silence as primary horror instruments rather than loud jumpscares.

> **Core Dramatic Question:** *Why would a dying nobleman drop his own ninety-six-candle chandelier—and leave every flame burning at thirteen minutes to midnight?*

### 1.2 The Protagonist
- **Identity:** An unnamed **antiquarian estate surveyor** (kept quiet and lightly characterized in first person so the player inhabits the gloved hands directly).
- **Attire (visible in first-person rig & examine mirror):** Dark oiled-wool greatcoat cuffs, crisp unbleached linen shirt edge, and **dark calfskin riding gloves** worn smooth across the palms and knuckles.
- **Why You Are Here:** Summoned by a sealed late-autumn codicil offering a substantial appraisal fee to inventory an eccentric estate sealed since *"an accident in the hall."* You carry only your surveyor's leather satchel, a plain brass **chamberstick** (`candle`) lit before the outer gates closed behind you, and an unshaking habit of reading craftsmanship carefully.
- **Voice Rule:** The protagonist never quips, narrates tutorials aloud, or breaks tension with modern phrasing. Player guidance happens through tactile inspection text, found correspondence, and physical reactions from the house itself.

### 1.3 Lore Pillars — Anchored in Existing Props & Clues
Every mystery in the campaign grows directly out of the objects already standing in **Wing 1**:

| Existing Anchor | Repo Evidence | Lore Significance in *The Frozen Hour* |
|---|---|---|
| **Collapsed Chandelier** | `OBJ_01`, `generate_scene_spec.py` (96 classic arm sockets; 98 arm candles + 10 spilled floor candles = 108 live flames in Phase 3 rendering) | On the night the palazzo shut, the master (**Count Anselmo Bellamore**) cut the main counterweight pin so the monumental crystal chandelier fell diagonally across the Grand Hall without extinguishing its wax. He believed **unbroken firelight** would pin down whatever had slipped inside through the glasshouse at dusk. |
| **Pocket Watch Frozen at 11:47** | `items.js` `watch` at `[6.52, 1.526, -11.04]`; `CODE = '1147'` | The moment the chandelier struck the diamond tiles, the palazzo's clocks jammed at **11:47**—thirteen minutes before midnight. Count Anselmo refused to wind them again. The mantel watch stopped at the exact instant the house sealed itself; the letter names it *"the only honest clock in the house."* |
| **Bronze Leaping Hare Crest** | `OBJ_09` pedestal `[5.42, 0, -1.08]`; `puzzleProps.js` door knocker (`ears rubbed bright`) | The Bellamore heraldic mark: a leaping hare, symbol of vigilance and waking sleep. Servants rubbed its bronze ears for safe passage through the dark; on the locked doors, the same rubbed brass ears mark every threshold still bound by the Count's pact. |
| **Faceless Mason's Bust** | `bustClue.js` (leaning `0.14 rad` / `~8°` toward the hearth on north bookcase, etched base) | **Master Mason Pietro Valdi** carved the limestone reliefs and built the hidden chambers. Before refusing to return, he left one bust unfinished—no eyes, no mouth, tipped toward the fire *"as if to listen"*—and chiseled his warning underneath: *"What opens one small lock will not open them all."* |
| **Wife's Raking-Light Portrait** | `OBJ_11` frame at `[6.65, 2.18, -0.07]` (`studyParlorBuilder.js:717`), canvas plane at `Z = -0.095` (`portraitClue.js:9`; no nameplate, no screw holes, `1 1 4 7` hidden under glaze) | **Countess Elena Bellamore**, painted the autumn before she vanished from the manor rolls. Her oil portrait hangs without a brass nameplate—and without screw holes where one would have been—because Anselmo ordered her name struck from the rooms once he realized the dark wore familiar faces. Before leaving, Elena (or the fleeing painter) sealed `1 1 4 7` beneath the matte skirt varnish so only **a narrow glancing light** could coax it out. |
| **The Workmen Who Fled** | `items.js` `letter` (*"Three times I sent for men to clear it, and three times they would not come back a second day."*) | Three crews of laborers were hired over the next winter to haul the broken crystal from the hall. Each crew stayed past sunset once—hearing brass gears turn behind walls that held no staircase, finding candle stubs still wet and unshrunk at dawn, and glimpsing a servant's silhouette tending tallow tapers with wax fused over its eyes. None returned for a second day's wage. |

> **Continuity Footnote (96 vs. 108 Candles):** Lore, letters, and carved plaques consistently speak of *"the ninety-six-candle chandelier"* (its historic forged socket count across the six cascading tiers before the fall). The runtime engine (`generate_scene_spec.py`) renders **98 arm tapers plus 10 spilled floor candles (108 flames)** because the Count crowded extra emergency beeswax stubs into cracked bobeches and onto the stone apron around the wreck to keep the light unbroken.

### 1.4 The Gothic-Fantasy Rules of *The Frozen Hour*
1. **Fire Pins; Cold Moonlight Wakes:** Warm beeswax and hearth flame (`1840K–2400K`) preserve the suspended instant of 11:47—preventing the house from advancing toward midnight and holding the manor's trapped things sluggish and half-blind. Cold moonlight (`6800K–7200K`) leaking through cracked shutters and the Conservatory roof **unfreezes the stone**, letting the palazzo breathe again—and waking what waits inside the shadows.
2. **The House Wants to Be Read, Not Forced:** Brute force jams locks and attracts acoustic attention. Every seal yields to **observation of craft**—glancing light, flipped bases, counterweighted stone, refracted beams, and struck bronze chimes.
3. **Why You Cannot Simply Wait:** The longer you linger after disturbing Wing 1's locks, the lower the old drafts eat at the chandelier's remaining chain links. The **Wax-Bound** are already slipping past the extinguished thresholds in Wing 2. Only by reaching the **Horologist's Reliquary** (`zone_i`), restoring the honest clock past `11:47`, and withdrawing the **Hare Signet Key** can you safely break the seal on the Grand Hall's south exit.

### 1.5 Opening Wake-Up Beat (Grand Hall Tiles)
*Total duration: ~6–8 seconds of interactive-camera fade-in; player regains full movement immediately after standing (never locks out longer than necessary).*

1. **Black → Warm Breath (`0.0–1.5 s`):** Before any visual, the player hears **one single muffled brass tick**—then nothing—followed by soft beeswax crackle, stone echo, and the cold metallic creak of iron overhead.
2. **Low-Angle First Frame (`1.5–3.8 s`):** Camera fades in at `Y = 0.24 m` near `[0.00, 0.24, -1.20]`, cheek practically resting on the polished basalt-and-limestone diamond tiles of **`zone_a`**. Directly down the mirrored stone runway (`-Z`) lies the **collapsed chandelier**, burning furiously in warm `1950K–2120K` gold with elongated specular streaks rushing straight to the camera lens. A thin crust of pale plaster dust frames the peripheral vignette.
3. **First Hand Motion (`3.8–5.5 s`):** The player's **dark leather gloved left hand** braces flat on the cold stone tile; the **right hand** lifts slightly as the camera rolls and rises through a heavy, grounded push-up to standing eye height (`Y = 1.60 m` standing baseline, matching `main.js:735`, facing `-Z` toward the chandelier and the towering shuttered north double doors `portal_ag`). Behind you, at `Z = 0.00`, a heavy iron bolt has just seated itself with a dull thud.
4. **Control Hand-Off (`5.5 s+`):** Soft chamberstick glow (`candle`, already in satchel) warms the lower right corner as control releases seamlessly. No popup tutorial box, no objective arrow, no center-screen prompt. The glowing chandelier straight ahead, the dark open East doorway (`portal_ab`) leaking deeper hearth orange, and the bolted South door behind you teach the space wordlessly.

### 1.6 Three-Act Campaign Arc

| Act | Wing & Rooms | Dramatic Title | Narrative Movement & Horror Escalation |
|---|---|---|---|
| **Act I** | **Wing 1:** `zone_a`, `zone_b`, `zone_c` | *The First Honest Clock* | **Wonder, quiet unease, learning the language of the house.** Safe exploration under unbroken firelight. Recover the **Bull's-eye lantern**, read the last survivor's letter, tumble the faceless bust, reveal `1 1 4 7` in glancing light, and crack the study brass box to earn the **Brass key** (`key`). The house reacts for the first time (chain groan, hearth flare, footsteps behind the west door). |
| **Act II** | **Wing 2:** `zone_d`, `zone_e`, `zone_f` | *The Mason's Error* | **Dread, spatial loops, first threats, warm refuge.** Unlock `portal_ad` into the dark Portrait Cloister where firelight thins and the first **Wax-Bound** patrol prowls. Discover the **Steward's Hearth** safe room (`zone_e`), fight or slip past into the **Mason's Atelier** (`zone_f`), encounter the first sliver of `7000K` moonlight leaking through a cracked clerestory shutter, unlock the `portal_ef` shortcut, solve the **Plaster Bust Mold + Blueprint Slate** raking-light puzzle, and claim the **Mason's iron key** (`mason_key`). |
| **Act III** | **Wing 3:** `zone_g`, `zone_h`, `zone_i` → `zone_a` | *Breaking 11:47* | **Contrast, acoustic tension, revelation, final run.** Unlock the North Gate (`portal_dg`) into the monumental **Clockwork Rotunda** (`zone_g`). Immediately unbar the tall shuttered Grand Hall double doors (`portal_ag`), linking Wing 3 back to minute one. Cross the breathtaking **7000K Moonlight Threshold** into the **Conservatory** (`zone_h`), complete the outer loop (`portal_fh`), solve the **Prism Refraction + Resonance Bell** cistern puzzle, lower the iron clock-weight (waking the Wing 3 Stalker), enter the **Horologist's Reliquary** (`zone_i`), unlatch the secret Library bookcase shortcut (`portal_bi`), read Count Anselmo's confession, **place the stopped pocket watch into the cradle** to push the clock past `11:47`, seize the **Hare Signet Key**, and escape through the Grand Hall's South Door as dawn/moonlight breaks in. |

---

## 2. Multi-Room Interconnected Palazzo Floorplan

### 2.1 Wing 1 Coordinate Reconciliation Note
[`01_3d_dimensions_and_layout.md`](../studies/01_3d_dimensions_and_layout.md) records the early photogrammetric concept bounds (`zone_b` at `X: [3.80, 9.60], Z: [-12.00, -5.20]`; `zone_c` at `X: [3.80, 9.00], Z: [-5.20, 0.00]`). When the live engine introduced the **`0.24 m` masonry partition wall** (`X ∈ [3.80, 4.04]`) and aligned the north study wall flush with the hall's north wall (`Z = -11.40`), [`generate_scene_spec.py`](../tools/generate_scene_spec.py) and [`studyParlorBuilder.js`](../engine/src/studyParlorBuilder.js) locked the **canonical runtime bounds** below.

> **Single Source of Truth Rule:** All Wing 2 & Wing 3 rooms, `scene_spec.json` updates, Blender room exports, portal culling planes, and A* navigation graphs **must use the canonical runtime coordinates** in Section 2.2 (with the `01_3d_dimensions_and_layout.md` nominal values documented beside Wing 1 for traceability).

### 2.2 ASCII Planimetric Overview (Top-Down, Looking Down `-Y`)
North is `-Z` (top of diagram); South is `+Z` (bottom); West is `-X` (left); East is `+X` (right).

```text
   X = -13.44       -7.48/-7.24         -4.04/-3.80          +3.80/+4.04        +9.84
     +------------------+-------------------+---------------------+----------------+  Z = -18.44
     |                  |                                         |                |
     |    zone_h        |                 zone_g                  |    zone_i      |
     |   Moonlit        |--[portal_gh]-- Clockwork Rotunda  --[gi]|  Horologist's  |
     |  Conservatory    |                 (Y apex 7.20)           |   Reliquary    |
     |   (7000K Hero)   |                                         |   (Act III)    |
     +----[portal_fh]---+---[portal_dg]-----+----[portal_ag]------+---[portal_bi]--+  Z = -11.64 / -11.40 (wall)
     |                  |                   |                     |                |
     |    zone_f        |                   |                     |    zone_b      |
     |  Mason's Atelier |---[portal_df]--   |    zone_a           | Library Study  |
     |  (Moonlight Slit)|                   |  Grand Baroque      |  (Hearth +     |
     +---[portal_ef]----+    zone_d         |      Hall           |  Desk + Bust)  |  Z = -5.84 / -5.60 (e/f wall)
     |                  |   Portrait    [ad]|  (Collapsed         |                |  Z = -5.20 (bc arch)
     |    zone_e        |   Cloister        |   Chandelier)       +-[portal_bc]----+
     | Steward's Hearth |---[portal_de]--   |                     |    zone_c      |
     |  (SAFE ROOM)     |                   |                     | Parlor Alcove  |  X max = +9.24
     +------------------+-------------------+                     |  (Portrait +   |
     Z = -1.00                              |                     |   Hare + Letter)|
                                            +----[portal_exit]----+----------------+  Z = 0.00
```

### 2.3 Canonical Room Registry (`scene_spec.json` & Portal Culling Bounds)
Total palazzo bounding envelope: **`X ∈ [-13.44, +9.84]` (`23.28 m W`) × `Z ∈ [-18.44, 0.00]` (`18.44 m D`) × `Y ∈ [0.00, 7.20]` (`7.20 m` max apex)**. Zero overlapping room volumes.

| Room ID | Wing | Name | `x_min .. x_max` (W) | `z_min .. z_max` (D) | `y_min .. y_max` (H) | Primary Floor / Acoustics | Lighting Character (K) | Threat / Role |
|---|---|---|---|---|---|---|---|---|
| `zone_a` | **1** | **Grand Baroque Frescoed Hall** *(Existing)* | `-3.80 .. +3.80` (`7.60 m`) | `-11.40 .. 0.00` (`11.40 m`) | `0.00 .. 4.60 / 5.85` (vault) | Diamond limestone/basalt; **high stone reverb** | `1820K–2120K` (98+10 candles; **0% sky/moon**) | Hub, wake-up, final escape exit |
| `zone_b` | **1** | **Dark Mahogany Library Study** *(Existing)*\* | `+4.04 .. +9.84` (`5.80 m`) | `-11.40 .. -5.20` (`6.20 m`) | `0.00 .. 3.70` | Hardwood planks + Persian rug; **warm damped wood** | `1840K–2380K` (hearth, 6-arm chandelier, banker lamp) | Puzzle hub (bust, watch, desk box) |
| `zone_c` | **1** | **Walnut-Paneled Parlor Alcove** *(Existing)*\* | `+4.04 .. +9.24` (`5.20 m`) | `-5.20 .. 0.00` (`5.20 m`) | `0.00 .. 3.65` | Hardwood planks + round crimson rug; **soft plush** | `2050K–2280K` (beaded pendant, side candle) | Story hub (letter, portrait, hare) |
| `zone_d` | **2** | **Portrait & Servants' Cloister** | `-7.24 .. -4.04` (`3.20 m`) | `-11.40 .. -1.00` (`10.40 m`) | `0.00 .. 3.60` (ribbed arch) | Worn diamond stone runner over mortar; **long narrow echo** | `2000K–2200K` sparse dying sconces; heavy shadow pockets | First patrol corridor, tactical loop |
| `zone_e` | **2** | **Steward's Hearth Room** *(SAFE ROOM)* | `-12.04 .. -7.48` (`4.56 m`) | `-5.60 .. -1.00` (`4.60 m`) | `0.00 .. 3.10` | Wide aged oak planks + hearth rug; **intimate deadened warmth** | `1900K–2200K` cast-iron brazier + tallow desk lamp (bright, safe) | **Save Ledger, Item Trunk, zero AI entry** |
| `zone_f` | **2** | **Mason's Atelier & Restoration Workshop** | `-13.44 .. -7.48` (`5.96 m`) | `-11.40 .. -5.84` (`5.56 m`) | `0.00 .. 4.10` | Dusty stone slabs + sawdust patches; **dry crisp plaster** | `2100K` bench lantern + **1× `7000K` cracked clerestory moonlight slit** | Optical/tumble puzzle (`mason_key`), combat room |
| `zone_g` | **3** | **Clockwork & Bell Rotunda** | `-7.24 .. +3.80` (`11.04 m`) | `-18.44 .. -11.64` (`6.80 m`) | `0.00 .. 5.20 / 7.20` (cupola) | Radial basalt/limestone pavers; **metallic cavern resonance** | `2050K–2250K` low iron braziers + **cold `7000K` bleed** from `portal_gh` | Central Wing 3 hub, clock-weight winch, Stalker arena |
| `zone_h` | **3** | **Moonlit Conservatory & Cistern Loggia** | `-13.44 .. -7.48` (`5.96 m`) | `-18.44 .. -11.64` (`6.80 m`) | `0.00 .. 5.20` (iron glass vault) | Wet black basalt + shallow cistern (`-0.10 m`); **slap echo + water drip** | **Dominant `7000K` moonlight** through glass ribs + minimal `2150K` wall sconces | Prism/acoustic bell puzzle, `winch_crank`, `chime_clapper` |
| `zone_i` | **3** | **Horologist's Reliquary & Chime Vault** | `+4.04 .. +9.84` (`5.80 m`) | `-18.44 .. -11.64` (`6.80 m`) | `0.00 .. 4.40` | Inlaid limestone & brass floor rings; **tight vaulted ring** | `1950K–2300K` golden votive ring around central pedestal | Act III climax, confession ledger, `hare_signet_key` |

*\*Nominal values in `01_3d_dimensions_and_layout.md`: Zone B `X: [3.80, 9.60], Z: [-12.00, -5.20]`; Zone C `X: [3.80, 9.00], Z: [-5.20, 0.00]`. Runtime shifted `+0.24 m` in `X` to accommodate the East Hall wall and trimmed Zone B north depth to flush with `Z = -11.40`.*

### 2.4 Doorway Portal Coordinates & Lock/Loop Topology
All portals are axis-aligned rectangles suited directly for **analytical doorway portal visibility culling**, `three-mesh-bvh` occlusion portals, and **room-portal A\*** enemy pathfinding.

| Portal ID | Connects | Orientation & Wall Center | Span (Exact Metric Bounds) | Size `W × H` | Initial State | Unlock Method / RE Loop Role |
|---|---|---|---|---|---|---|
| `portal_ab` | `zone_a ↔ zone_b` | X-normal, `x_wall = +3.92` | `Z ∈ [-9.80, -8.60]`, `Y ∈ [0.00, 2.58]` | `1.20 × 2.58 m` | **Open** *(existing)* | Open threshold linking Hall ↔ Study |
| `portal_bc` | `zone_b ↔ zone_c` | Z-normal, `z_wall = -5.20` *(0.24 m archway panel centered at `-5.20`; `0.00 m` room-bounds gap, `studyParlorBuilder.js:1051`)* | `X ∈ [4.70, 8.60]`, `Y ∈ [0.00, 3.25]` | `3.90 × 3.25 m` | **Open** *(existing)* | Grand paneled walnut archway |
| `portal_ad` | `zone_a ↔ zone_d` | X-normal, `x_wall = -3.92` | `Z ∈ [-9.80, -8.60]`, `Y ∈ [0.00, 2.58]` | `1.20 × 2.58 m` | **Locked** *(existing dark recess)* | **Full Campaign:** `key` (Brass double-bow key) → opens **Wing 2** |
| `portal_de` | `zone_d ↔ zone_e` | X-normal, `x_wall = -7.36` | `Z ∈ [-4.40, -3.30]`, `Y ∈ [0.00, 2.30]` | `1.10 × 2.30 m` | **Unlocked** *(heavy oak door)* | Safe Room entry; AI aggro breaks cleanly across sill |
| `portal_df` | `zone_d ↔ zone_f` | X-normal, `x_wall = -7.36` | `Z ∈ [-10.40, -9.20]`, `Y ∈ [0.00, 2.50]` | `1.20 × 2.50 m` | **Unlocked** *(heavy wood, latched)* | Primary access from Cloister to Atelier |
| `portal_ef` | `zone_e ↔ zone_f` | Z-normal, `z_wall = -5.72` | `X ∈ [-10.20, -9.10]`, `Y ∈ [0.00, 2.35]` | `1.10 × 2.35 m` | **Bolted** *(from `zone_f` side)* | **Shortcut 1:** Unbolt in Atelier for instant loop to Safe Room |
| `portal_dg` | `zone_d ↔ zone_g` | Z-normal, `z_wall = -11.52` | `X ∈ [-6.20, -5.00]`, `Y ∈ [0.00, 2.40]` | `1.20 × 2.40 m` | **Locked** *(iron warded lock)* | `mason_key` → opens **Wing 3** |
| `portal_ag` | `zone_a ↔ zone_g` | Z-normal, `z_wall = -11.52` | `X ∈ [-0.925, +0.925]`, `Y ∈ [0.00, 3.25]` | `1.85 × 3.25 m` | **Barred** *(from `zone_g` side)* | **Shortcut 2 (Signature):** Existing tall shuttered Hall doors; drop bar in Rotunda |
| `portal_gh` | `zone_g ↔ zone_h` | X-normal, `x_wall = -7.36` | `Z ∈ [-16.00, -14.20]`, `Y ∈ [0.00, 2.90]` | `1.80 × 2.90 m` | **Latched** *(unkeyed)* | Mullioned glass door; triggers `EVT_MOONLIGHT_THRESHOLD` |
| `portal_fh` | `zone_f ↔ zone_h` | Z-normal, `z_wall = -11.52` | `X ∈ [-11.00, -9.90]`, `Y ∈ [0.00, 2.30]` | `1.10 × 2.30 m` | **Bolted** *(from `zone_h` side)* | **Shortcut 3:** Closes full West outer ring (`zone_h → zone_f → zone_e`) |
| `portal_gi` | `zone_g ↔ zone_i` | X-normal, `x_wall = +3.92` | `Z ∈ [-16.20, -14.80]`, `Y ∈ [0.00, 2.60]` | `1.40 × 2.60 m` | **Sealed** *(Dual Relic Door)* | Requires `escapement_wheel` + `chime_clapper` |
| `portal_bi` | `zone_b ↔ zone_i` | Z-normal, `z_wall = -11.52` | `X ∈ [8.32, 9.32]`, `Y ∈ [0.00, 2.25]` | `1.00 × 2.25 m` | **Hidden** *(from `zone_i` side)* | **Shortcut 4:** Revolving east bay behind Study north bookcase (clears fireplace flue by `1.48 m`) |
| `portal_exit` | `zone_a → Exterior` | Z-normal, `z_wall = 0.00` | `X ∈ [-0.52, +0.52]`, `Y ∈ [0.00, 2.28]` | `1.04 × 2.28 m` | **Locked** *(existing `DOOR`)* | **v1 Demo:** `key`. **Full Campaign:** `hare_signet_key` |

---

## 3. Interlocking Puzzle & Progression Graph

### 3.1 Preserving Wing 1 Demo Mode vs. Full Campaign Mode
To keep the existing WebGL2 preview (`PUZZLE.md`) 100% playable without altering its shipped test hooks (`__MANOR__.puzzleState()`, `localStorage['manor-progress']`), add a single mode flag in future integration (`CAMPAIGN_MODE = 'demo' | 'full'`):
- **`'demo'` (current shipped behavior):** `key` opens `portal_exit` directly → white light flood → end card.
- **`'full'` (multi-wing campaign):** `portal_exit` displays three dormant **brass seal pins** above its double-bow plate (*"Three brass seals clamp the bolt from within. One small key will not move them."*). Meanwhile, `portal_ad` (West Hall dark doorway) bears the matching single **double-bow hare escutcheon**—so `key` cleanly unlocks **Wing 2** (`consume: false` on reusable wing keys; no item can ever be wasted).

### 3.2 Full Acyclic Progression Flowchart

```mermaid
flowchart TD
  Start["Wake on Grand Hall Tiles (zone_a) — startInBag: candle"] --> DoorCheck["Inspect portal_exit & portal_ad (clue: door-lock)"]
  DoorCheck --> StudyTools["zone_b: Collect flashlight (Bull's-eye lantern), lantern, inspect watch 11:47"]
  DoorCheck --> ParlorLetter["zone_c: Read letter (clue: letter)"]
  ParlorLetter --> BustFlip["zone_b: Flip leaning faceless bust → take pick (clue: bust-underside)"]
  BustFlip --> DrawerOpen["zone_b: Use pick on desk drawer → Brass 4-dial box"]
  StudyTools --> PortraitRake["zone_c: Glancing beam on portrait → 1 1 4 7 (clue: portrait-digits)"]
  PortraitRake --> BoxOpen["zone_b: Enter 1147 → take key (Brass double-bow key)"]
  DrawerOpen --> BoxOpen
  BoxOpen --> DemoExit{"Mode?"}
  DemoExit -- "demo (v1)" --> EndV1["Use key on portal_exit → End Card"]
  DemoExit -- "full (Act I→II)" --> Wing2Open["Use key on portal_ad → Enter zone_d (Cloister)"]

  Wing2Open --> SafeRoom["zone_e: Steward's Hearth (Save Ledger + Trunk)"]
  Wing2Open --> Atelier["zone_f: Enter Mason's Atelier → unbolt shortcut portal_ef"]
  Atelier --> SlateRake["zone_f: Glancing beam on Blueprint Slate → reveals cracked mold mark"]
  SlateRake --> MoldFlip["zone_f: Tumble Cracked Hare Bust Mold → extract mason_key"]
  MoldFlip --> Wing3Open["Use mason_key on portal_dg → Enter zone_g (Rotunda)"]

  Wing3Open --> HallShort["zone_g: Unbar portal_ag (Shortcut ↔ zone_a)"]
  Wing3Open --> Conserv["zone_h: Open portal_gh (EVT_MOONLIGHT_THRESHOLD) + unbolt portal_fh"]
  Conserv --> Crank["zone_h: Collect winch_crank on tool rail"]
  Crank --> WeightDrop["zone_g: Crank wall winch (EVT_WINCH_TOLL) → take escapement_wheel"]
  Conserv --> Prism["zone_h: Collect crystal_prism → slot in Brass Heliostat Arm"]
  Prism --> Bells["zone_h: Align 7000K moonlight → read plaque order → strike 3 Resonance Bells"]
  Bells --> Drain["Cistern drains 0.35 m → take chime_clapper"]
  WeightDrop --> ReliquaryOpen["zone_g: Slot escapement_wheel + chime_clapper in portal_gi"]
  Drain --> ReliquaryOpen

  ReliquaryOpen --> StudyShort["zone_i: Open revolving bookcase portal_bi (Shortcut ↔ zone_b)"]
  StudyShort --> Confession["zone_i: Read Count's Confession + examine pedestal collar"]
  Confession --> WatchPlace["zone_i: Place watch (11:47) in cradle → EVT_MIDNIGHT_UNBIND → take hare_signet_key"]
  WatchPlace --> FinalEscape["Sprint via unlocked loops → use hare_signet_key on portal_exit → Dawn Escape"]
```

### 3.3 Act-by-Act Puzzle Mechanics (Tactile, Optical, Acoustic)

#### Act I — Wing 1 (Exact Existing 8-Step Chain, Preserved)
| # | Room | Action | Feedback / Clue ID |
|---|---|---|---|
| 1 | `zone_a` | Inspect `portal_exit` (or `portal_ad` in full mode) | Plain line + `CLUE.door` (`door-lock`). |
| 2 | `zone_c` | Read `letter` at `[5.25, 0.668, -2.05]` | Poetic pointers to bust, portrait, and mantel watch (`CLUE.letter`). |
| 3 | `zone_b` | Take `flashlight` (Bull's-eye lantern, `[7.20, 0.787, -7.93]`) & `lantern` (`[6.55, 0.786, -8.52]`); examine `watch` (`[6.52, 1.526, -11.04]`) | `CLUE.watch` (`watch-time`). |
| 4 | `zone_b` | Examine leaning faceless bust (north bookcase, bay 0, shelf 1) and **tumble 180°** | Reads etched base + peels paper tape → `manor:give { id: 'pick' }` (`CLUE.bust`). |
| 5 | `zone_b` | Use `pick` on centre desk drawer (`[6.95, 0.65, -7.84]`) | Drawer slides `0.30 m` → reveals Brass Box with 4 rotating digit wheels. |
| 6 | `zone_c` | Stand to the side of `OBJ_11` (frame `[6.65, 2.18, -0.07]`, canvas plane `Z = -0.095`) and skim **Bull's-eye lantern** (`held === 'flashlight' \|\| held === 'bullseye_lantern'`) across canvas for `0.7 s` at `reveal > 0.6` | Numerals `1 1 4 7` emerge in the glaze (`CLUE.portrait`). Triggers `EVT_PORTRAIT_WHISPER`. *(After 3 wrong box tries, `CLUE.box` poetic nudge lands in Notes.)* |
| 7 | `zone_b` | Set dials to `1 1 4 7` → `Try` | Lid lifts → take `key` (Brass double-bow key). Triggers `EVT_DOOR_FOOTSTEPS` on approach to `portal_ad` / `EVT_CHAIN_GROAN` upon returning to `zone_a`. |
| 8 | `zone_a` | **Demo:** `key` on `portal_exit`. **Full:** `key` on `portal_ad`. | Unlocks end card (demo) or Wing 2 (full). |

#### Act II — Wing 2 (*The Atelier Raking-Light & Tumble Puzzle*)
- **Optional Survival Cache (`zone_d`):** Inside a walnut wainscot cabinet at `[-6.95, 1.05, -6.40]` rests the period **`revolver_webley`** sidearm (see `02_gameplay_ai_and_feel.md`) alongside spare tallow/cartridges (strictly optional to solve puzzles; players may sneak using the Bull's-eye lantern shutter).
- **Primary Optical Clue (`zone_f`):** On the drafting trestle sits a **soot-blackened slate tablet** (`target_slate`). Just like Countess Elena's oil portrait, it looks blank head-on—reusing a learned mental model rather than inventing a gimmick. Holding the **Bull's-eye lantern** at a glancing angle (`graze ∈ [0.02, 0.60]`, same physical shader math!) lifts chalked mason arrows pointing directly to the **third plaster shelf** and illustrating two opposed arrows around a leaping-hare seal (`CLUE.atelier_slate`).
- **Physical Tumble Examination (`zone_f`):** On the third shelf sits a **Cracked Hare Bust Mold** (heavy two-half plaster casing bound with two soft-solder brass pins). Examining and rotating it in 3D lets the player inspect the hairline seam on the **rear left haunch** and pull both brass pins (`Take key`), splitting the casing open to drop **`mason_key`** into the bag (`CLUE.mold_seam`).
- **No Soft Lock:** `mason_key` is found purely inside `zone_f` using the already-owned `flashlight`. Even if the player skips the slate tablet, the cracked mold can still be inspected and opened on the shelf!

#### Act III — Wing 3 (*The Moonlight Heliostat, Acoustic Bells & Midnight Cradle*)
- **Spatial Payoff First:** Unlocking `portal_dg` with `mason_key` drops the player straight into `zone_g` (`Clockwork Rotunda`), where the **iron drop-bar on `portal_ag`** sits right in front of them—opening the towering shuttered doors of the Grand Hall from minute one.
- **Relic A — `escapement_wheel` (Mechanical + Acoustic Tension):**
  - Collect **`winch_crank`** from the cast-iron wall rail inside `zone_h` (`[-8.10, 1.15, -12.30]`; unguarded by any lock).
  - Mount `winch_crank` on the **Clock-Weight Winch** (`target_winch`) in `zone_g` (`[-1.80, 1.10, -17.40]`). Turning it requires holding the crank through **three heavy ratchet revolutions**, emitting **loud iron clangs** and triggering **`EVT_WINCH_TOLL`** (which pulls Wing 3's Stalker toward the noise!). When the hanging lead weight settles to `Y = 0.72 m`, its rear bronze plate slides open to yield **`escapement_wheel`**.
- **Relic B — `chime_clapper` (Optical 7000K Refraction + Acoustic Puzzle):**
  - Collect **`crystal_prism`** (a thick faceted teardrop of cut lead crystal matching `OBJ_01`) from the potting bench in `zone_h` (`[-12.60, 0.92, -13.10]`).
  - Slot `crystal_prism` into the **Brass Heliostat Stand** (`target_heliostat`) beside the wet basalt cistern (`[-10.46, 1.12, -15.04]`).
  - Rotate the heliostat (`30°` detents, clickable left/right directly in the world—zero center-screen UI modal) until the **7000K moonlight beam** breaks into a pale cool spectrum across the dark water, illuminating **three submerged marble plaques** engraved with Roman bell marks in brightness/depth order: **First (`VII` — deep low bronze)**, **Second (`IV` — mid silvered bronze)**, **Third (`XI` — high bright bronze)**.
  - Strike the **three hanging Conservatory Resonance Bells** (`bell_low`, `bell_mid`, `bell_high`) in that exact order (each bell rings with realistic decay into `zone_g`—wrong order gives a sour muted *thud* and resets cleanly, zero penalty besides mild acoustic draw!). Completing the triad drops the sluice gate, draining the shallow cistern `0.35 m` to expose **`chime_clapper`** on a velvet-lined stone step.
- **Dual Relic Door (`portal_gi`) & Shortcut (`portal_bi`):**
  - Insert `escapement_wheel` (left mortise) and `chime_clapper` (right mortise) into `portal_gi`. The door tolls once and opens into `zone_i`.
  - Immediately pull the recessed brass lever on `zone_i`'s south wall (`[8.82, 1.28, -11.90]`) to swing open the **revolving bookcase (`portal_bi`)** into `zone_b`, putting the entire manor—including the **Safe Room** and **Mantel Watch**—within seconds.
- **Final Climax Puzzle (`zone_i`):**
  - On the central Horologist's Pedestal (`[7.05, 1.02, -15.04]`), **`hare_signet_key`** lies gripped inside a heavy brass **Tension Collar** whose empty semicircular cradle is engraved with a pocket-watch chain motif (`CLUE.confession` in the Count's ledger explains: *"Return the honest time to the heart of the wheel, and the pin lets go."*).
  - Retrieve **`watch`** (from bag—or walk `5 m` south through `portal_bi` to `zone_b`'s mantel if never pocketed!) and **Use `watch` on `target_cradle`**.
  - The hands twitch forward from `11:47` → `11:48` → `12:00`. **`EVT_MIDNIGHT_UNBIND`** fires, the tension collar springs open, **`hare_signet_key`** drops free, and the player carries it back through **any unlocked route** (`zone_i → zone_b → zone_a`, `zone_i → zone_g → portal_ag → zone_a`, or via Safe Room) to unlock `portal_exit` and step into the pale `7000K` dawn/moonlit courtyard.

### 3.4 Zero Soft-Lock & Dead-End Audit
| Edge Case / Risk | Guarantee |
|---|---|
| Using wrong item on wrong lock (`pick` on `portal_ad`/`portal_exit`, `key` on `drawer`/`portal_dg`, etc.) | Always displays a crisp 1-line explanation (`"The pick is too slight for this lock."`, `"It does not fit."`); never consumes the item. |
| Never picked up `watch` before reaching `zone_i` | `portal_bi` (opened immediately upon entering `zone_i`) connects directly to `zone_b` where `watch` rests undisturbed on the Tudor fireplace mantel (`[6.52, 1.526, -11.04]`). |
| Wrong dial code or wrong bell order | Infinite retries with crisp audio/visual reset (`Nothing gives.` / dull muted bronze thud). 3 wrong dial tries auto-log poetic nudge `CLUE.box`. |
| Player runs out of firearm ammo or lantern oil (if oil mechanic is enabled in `02_gameplay_ai_and_feel.md`) | **No puzzle requires combat or ammo.** The Bull's-eye lantern never empties completely below its **dim raking-light floor** (sufficient to reveal portrait/slate digits at close range). |
| Consuming a key prematurely | `pick`, `key`, `mason_key`, `winch_crank`, `crystal_prism`, and `watch` are all **non-consumable until their final socket**; `watch`, `escapement_wheel`, and `chime_clapper` slot physically onto irreversible solved mechanisms. |
| Safe Room lock-in | `portal_de` never locks behind the player; `portal_ef` only latches from the `zone_f` side and stays permanently unbolted once opened. |

### 3.5 Scripted World-Reaction Beats (Tension Without Cheap Jumpscares)
All beats fire **once** per playthrough (persisted in `localStorage` save flags), never take camera control away from the player, and layer directly on top of existing shaders, GI volumes, and Web Audio spatial emitters.

| Event ID | Zone(s) | Exact Trigger Condition | Visual / Physics / Lighting Reaction | Acoustic Cue (Hand-Off to `02`) |
|---|---|---|---|---|
| **`EVT_CHAIN_GROAN`** | `zone_a` | Player re-enters `zone_a` from `zone_b` after taking `key` (or after `drawerOpen`) | Overhead iron chain at `[-0.12, 5.82, -5.78]` sways `±1.8°` for `2.4 s`; fine lime dust drifts downward through the chandelier rays; upper crown drops `2 cm` | Heavy iron link stretch + slow resonant chain creak high at `Y = 5.6 m` |
| **`EVT_HEARTH_FLARE`** | `zone_b` | Player peels tape off `pick` beneath the leaning faceless bust | Zone B's dynamic hearth GI channel spikes `×1.65` deep `1840K` orange for `0.6 s`, plunges to `×0.32` ember breath for `1.4 s`, then recovers smoothly over `2.0 s` | Sharp upward chimney draft *whoosh* + dry wood snap |
| **`EVT_DOOR_FOOTSTEPS`** | `zone_a` / `zone_d` | Player approaches within `2.2 m` of closed `portal_ad` (inner `zone_a` wall face `[-3.80, *, -9.20]`; wall center `x_wall = -3.92`) after reading `letter` or opening Brass Box | Door leaf shudders `3 mm`; brass hare knocker plate rattles subtly once; dust line puffs along bottom threshold | Three slow, heavy wet-stone footsteps stopping squarely behind the door + one brass latch turn test |
| **`EVT_PORTRAIT_WHISPER`** | `zone_c` | First frame where `portraitClue` exceeds `reveal > 0.65` for `≥ 0.4 s` | Champagne velvet curtain (`updateCurtain` spring rig) billows inward `0.08 m` as from a sudden draft; beaded pendant dims `25%` for `0.9 s` | Heavy silk rustle + faint intake of breath along the south wall (zero cheesy scream) |
| **`EVT_MOONLIGHT_THRESHOLD`** | `zone_g → zone_h` | First opening of `portal_gh` mullioned glass doors | Cold **`7000K` directional moonlight slab** spills `3.5 m` eastward onto `zone_g`'s warm basalt floor; raymarched dust turns pale silver across the door plane; subtle camera exposure auto-balance | Hollow glasshouse wind swell + single slow drop of water hitting the cistern |
| **`EVT_WINCH_TOLL`** | `zone_g` *(audible palace-wide)* | Holding `winch_crank` past notch 1, 2, and 3 in `zone_g` | Hanging lead weight descends; overhead gearwheel rotates `13°` with grinding tremor; **11 bronze tolls** vibrate the dust volume | Deep cathedral-bell harmonic resonance reverberating into adjacent rooms + awakens Wing 3 Stalker |
| **`EVT_MIDNIGHT_UNBIND`** *(Climax)* | `zone_i` → `zone_a` | Placing `watch` into the cradle in `zone_i` | Hands snap from `11:47` to `12:00`; chandelier drops `12 cm` globally across `zone_a`; candles pulse warmly once before cold drafts press down the halls | Twelve-chime clock release, distant stone avalanche groan in `zone_a`, deep sub-bass breath settling |

---

## 4. Visual, Material & Narrative Cohesion Contract

### 4.1 Strict 6-Material Palazzo Palette
Every new Blender asset, Banana Pro 3 material sheet, and procedural surface across Wings 2 and 3 **must** belong to one of these six material families—anchored directly to the existing PBR sets in [`material_manifest.json`](../textures/material_manifest.json). No modern drywall, painted steel, glossy plastic, chrome, or sci-fi emissives are permitted.

| # | Material Family | Repo Texture Keys (`material_manifest.json`) | Typical Zones | Specular / Roughness Rule |
|---|---|---|---|---|
| **1** | **Lime-Plaster Fresco & Carved Limestone** | `baroque_fresco_wall`, `fresco_vault_ceiling`, `aged_stucco_rubble`, `carved_limestone_ashlar` | All walls, vaults, pilasters, busts, Tudor fireplace, plinths | Matte-chalky `roughness 0.62–0.98`, high diffuse albedo to carry warm multi-bounce GI |
| **2** | **Diamond Limestone / Basalt Stone Floor** | `diamond_stone_floor` *(+ damp low-roughness variant in `zone_h` cistern)* | `zone_a`, `zone_d`, `zone_g`, `zone_h`, `zone_i` | Worn stone polish `roughness 0.16–0.78` (`0.06–0.28` where wet); drives elongated candle/moon specular streaks |
| **3** | **Dark Walnut & Aged Mahogany** | `dark_walnut_boiserie`, `aged_hardwood_planks`, `antique_bookshelf_spines` | `zone_b`, `zone_c`, `zone_e`, doors, bookcases, crates, furniture | Oil-rubbed grain `roughness 0.20–0.58`; bevels catch crisp grazing firelight rim highlights |
| **4** | **Tarnished Ormolu, Brass & Dark Bronze** | `baroque_ormolu_texture`, `patinated_antique_brass`, `patinated_dark_bronze` | Chandeliers, bull's-eye lantern, key, pick, box, clockwork gears, hare statues, bells | Metallic `0.88–0.92`, `roughness 0.16–0.64`; worn edges bright, recessed flutes dark verdigris/soot |
| **5** | **Heavy Damask, Velvet & Oxblood Leather** | `vintage_damask_green`, `champagne_velvet_fabric`, `persian_rug_crimson`, `tufted_oxblood_leather` | Upholstery, drapery, rugs, study walls, gloved hands, leather satchel, book covers | Soft sheen/matte `roughness 0.64–0.97` (`0.28–0.56` on oiled tufted leather); warm deep color bounce |
| **6** | **Cut Lead Crystal, Glass & Melted Beeswax** | `melted_beeswax_texture`, IOR `1.62` lead crystal shader, blown lamp glass shader | Chandeliers, prism, oil lantern globe, bull's-eye lens, Conservatory glass, candles | Two-pass refractive crystal (`IOR 1.62`, 6-point glare); Beer-Lambert SSS beeswax (`roughness 0.38–0.72`) |

> **Tightly Scoped Archival Exceptions (Already in Repo):** `parlor_oil_portrait` (canvas hero artwork), `kentia_palm_frond` (botanical subsurface fronds in `zone_c` and dried/silvered in `zone_h`). Reuse these exact shaders; do not introduce unrelated saturated textures.

### 4.2 The Dual-Kelvin Lighting Rule (Warm Firelight vs. Cold Moonlight)
- **Indoor Firelight Band (`1820K–2400K`):** Exclusively used for **every** artificial or combustion light source in the palazzo.
  - Hearth core & deep floor embers: `1840K–1940K`
  - Aged beeswax candles & chamberstick: `1820K–2120K`
  - Beaded pendant & oil hurricane lantern: `2050K–2300K`
  - Banker lamp & **Bull's-eye dark lantern** collimated cone: `2350K–2400K` *(warm golden oil-lamp lens—**never** cool 5500K LED flashlight white!)*
- **Outdoor Moonlight Band (`6800K–7200K`, target `7000K`):** Exclusively enters through **true exterior apertures** in Wings 2 & 3 (`zone_f` cracked clerestory slit, `zone_h` vaulted glass roof, and final break-open at `portal_exit`).
  - **Luminance Ratio Rule:** Inside habitable/firelit rooms, moonlight serves purely as a **cold sculptural rim/edge contrast** (`~15%–30%` of adjacent firelight key EV). Only in **`zone_h` (Moonlit Conservatory)** does `7000K` moonlight become the dominant ambient key—making stepping through `portal_gh` an unmistakable color-temperature shock!
  - **Wing 1 Purity Preserved:** `zone_a`, `zone_b`, and `zone_c` maintain **0% daylight / 0% sky light / 0% exterior openings** until `portal_exit` opens at the climax.

### 4.3 Period Restyling: `'Brass torch'` → 19th-Century Brass Bull's-Eye Dark Lantern
The existing item in `items.js` (`id: 'flashlight'`, currently named `'Brass torch'` with a tubular knurled body evoking a 20th-century flashlight) is restyled into a hyper-authentic **1880s Brass Bull's-Eye Dark Lantern**—zero modern anachronisms while preserving **every single gameplay hook and shader contract**:

- **Internal ID & Migration Alias (UNCHANGED LEGACY HOOK):** Keep `id: 'flashlight'`, `equip: 'flashlight'`, `ITEM.torch = 'flashlight'` in the v1 baseline, and alias `flashlight ↔ bullseye_lantern` during the weapon/tool framework migration (`held === 'flashlight' || held === 'bullseye_lantern'` in [`portraitClue.js`](../engine/src/portraitClue.js)) so zero existing hooks or saves break.
- **Updated Display Copy (`items.js`):**
  - `name`: **`Bull's-eye lantern`** *(or `Dark lantern`)*
  - `text`: **`A heavy brass bull's-eye dark lantern with a hinged iron shutter and a thick convex lens. Inside, a shielded whale-oil wick throws a narrow, steady beam far across a room.`**
- **Visual Anatomy (for Blender Asset & Procedural Replacement):**
  - Cylindrical **tarnished brass drum body** (`~0.108 m Ø × 0.175 m H`, `patinated_antique_brass` + `wroughtIron` riveted seams) with flat oil-font base and tiny brass filler cap.
  - Front **plano-convex bull's-eye magnifying lens** (`~0.068 m Ø`, thick glass `IOR 1.54`, subtle amber-warm center scatter) recessed in a stepped brass bezel.
  - **Hinged curved iron dark-shutter** sliding smoothly around the bezel via a rear thumb-tab—directly powering the stealth shutter open/close mechanic specified in `02_gameplay_ai_and_feel.md`!
  - Domed **heat-vented chimney cap** with tiny stamped crescent vents leaking faint warm glow upwards onto the wool sleeve when lit.
  - Rear **two-finger brass wire strap + folded knuckle guard** so the right gloved hand grips it realistically with relaxed wrist lag.
- **Preserved Optical Mechanic & Differentiation:**
  | Handheld Light | ID | Kelvin | Beam Pattern | Raking-Light Portrait / Slate Reveal? |
  |---|---|---|---|---|
  | **Chamberstick** | `candle` | `2000K` | Soft 360° intimate pool + crisp flickering shadows | **No** (too gentle & omnidirectional) |
  | **Oil lantern** | `lantern` | `2280K` | Broad steady room-fill across a full chamber | **No** (too wide & diffuse) |
  | **Bull's-eye lantern** | `flashlight` | `2400K` | **Collimated narrow cone** (`smoothstep(0.885, 0.975, cosθ)`) | **YES** (exact `portraitClue.js` math preserved!) |

### 4.4 Diegetic UI & Literary Voice Contract
1. **Two Distinct Voices (Extending `PUZZLE.md`):**
   - **Mechanical / System Voice** (doors, locks, drawers, failures, prompts): *Plain, short, concrete, single-line.* Never theatrical.
     - Examples: `"The door is locked. The keyhole has a double bow."` · `"The pick is too slight for this lock."` · `"It does not fit."` · `"Nothing gives."` · `"Three brass seals clamp the bolt from within."`
   - **Literary / Clue Voice** (letters, etched stone, ledger entries, poetic nudges): *Oblique, calm, 19th-century cadenced prose—written as a house or tired craftsman speaks.*
     - **Banned Words Inside Clues:** *torch, flashlight, dark lantern, shutter, numbers, digits, code, password, pick, key item, shine a light, click, rotate, interact, trigger, button, puzzle.*
     - Say instead: *"a hard light that comes at her sideways"* · *"where no visitor looks"* · *"the only honest clock in the house"* · *"the pale wheel that waits beneath the water."*
2. **Diegetic HUD & Panel Rules:**
   - **Zero center-screen blocking modals**—all examination cards, dial panels, inventory satchel views, and ending cards dock cleanly to **left, right, or bottom corners** (preserving `PUZZLE.md`).
   - **Material-Native Chrome:** Warm dark walnut/charcoal translucent panes (`rgba(14, 11, 8, 0.86)`), hairline tarnished-brass borders (`#8a6d3c`), serif typography (`Georgia` / Cormorant Garamond feel), cream-parchment ink (`#e9dfc6`). Zero neon, cyan, or modern sans-serif HUD clutter.
   - **Physical World Readouts Over Bars:** Brass box wheels physically turn on the 3D mesh; oil level / flame height communicate light state; dark-shutter click communicates stealth state; safe-room **Wax-Sealed Ledger** handles saving cleanly without immersion-breaking floating glowing orbs.

---

## 5. Master Alignment Reference Index (For Downstream Workers)

### 5.1 Room IDs & Bounds
- `zone_a`: `X[-3.80, +3.80] Z[-11.40, 0.00] Y[0.00, 4.60/5.85]` — Grand Baroque Frescoed Hall (Wing 1)
- `zone_b`: `X[+4.04, +9.84] Z[-11.40, -5.20] Y[0.00, 3.70]` — Dark Mahogany Library Study (Wing 1)
- `zone_c`: `X[+4.04, +9.24] Z[-5.20, 0.00] Y[0.00, 3.65]` — Walnut-Paneled Parlor Alcove (Wing 1)
- `zone_d`: `X[-7.24, -4.04] Z[-11.40, -1.00] Y[0.00, 3.60]` — Portrait & Servants' Cloister (Wing 2)
- `zone_e`: `X[-12.04, -7.48] Z[-5.60, -1.00] Y[0.00, 3.10]` — Steward's Hearth Room / **SAFE ROOM** (Wing 2)
- `zone_f`: `X[-13.44, -7.48] Z[-11.40, -5.84] Y[0.00, 4.10]` — Mason's Atelier & Workshop (Wing 2)
- `zone_g`: `X[-7.24, +3.80] Z[-18.44, -11.64] Y[0.00, 5.20/7.20]` — Clockwork & Bell Rotunda (Wing 3)
- `zone_h`: `X[-13.44, -7.48] Z[-18.44, -11.64] Y[0.00, 5.20]` — Moonlit Conservatory & Cistern (Wing 3)
- `zone_i`: `X[+4.04, +9.84] Z[-18.44, -11.64] Y[0.00, 4.40]` — Horologist's Reliquary & Vault (Wing 3)

### 5.2 Key Item IDs (`puzzleConfig.js` Extension Contract)
| Item ID | Display Name | Existing / New | Reusable? | Location / Source | Target(s) |
|---|---|---|---|---|---|
| `candle` | Chamberstick | Existing (`startInBag`) | Yes | Satchel start | Light tool |
| `flashlight` *(alias `bullseye_lantern`)* | **Bull's-eye lantern** *(restyled)* | Existing (`ITEM.torch`) | Yes | `zone_b` desk `[7.20, 0.787, -7.93]` | Light + raking reveal (`OBJ_11`, `target_slate`) |
| `lantern` | Oil lantern | Existing | Yes | `zone_b` desk `[6.55, 0.786, -8.52]` | Light tool (wide room fill) |
| `letter` | Sealed letter | Existing | Yes | `zone_c` tea table `[5.25, 0.668, -2.05]` | Clue `letter` |
| `watch` | Pocket watch (`11:47`) | Existing (`ITEM.watch`) | Placed in climax | `zone_b` mantel `[6.52, 1.526, -11.04]` | Clue `watch-time` → `target_cradle` (`zone_i`) |
| `pick` | Brass pick | Existing (`ITEM.pick`) | Yes | `zone_b` leaning bust underside | `drawer` (`zone_b`) |
| `key` | Brass key (double-bow) | Existing (`ITEM.key`) | Yes (demo consumes on exit) | `zone_b` brass box (`1147`) | Demo: `portal_exit`; Full: `portal_ad` |
| `mason_key` | Mason's iron key | **New** | Yes | `zone_f` cracked hare bust mold | `portal_dg` (`zone_d → zone_g`) |
| `winch_crank` | Iron winch crank | **New** | Yes | `zone_h` tool rail `[-8.10, 1.15, -12.30]` | `target_winch` (`zone_g`) |
| `crystal_prism` | Lead-crystal tear | **New** | Slotted | `zone_h` potting bench `[-12.60, 0.92, -13.10]` | `target_heliostat` (`zone_h`) |
| `escapement_wheel` | Hare escapement wheel | **New** | Slotted | `zone_g` lowered clock-weight hatch | `portal_gi` left mortise (`zone_g`) |
| `chime_clapper` | Bronze bell clapper | **New** | Slotted | `zone_h` drained cistern | `portal_gi` right mortise (`zone_g`) |
| `hare_signet_key` | Hare signet key | **New** | Final exit | `zone_i` tension collar pedestal | `portal_exit` (Full Campaign final escape) |
| `revolver_webley` *(optional firearm)* | Webley break-action revolver | Cross-ref `02` | Yes | `zone_d` cabinet `[-6.95, 1.05, -6.40]` | Optional survival combat (never puzzle-required) |

### 5.3 Clue IDs & World-Reaction Event IDs
- **Existing Clue IDs:** `letter`, `bust-underside`, `portrait-digits`, `watch-time`, `door-lock`, `box-nudge`
- **New Clue IDs:** `workman-fled` (`zone_d` requisition slate), `atelier-slate` (`zone_f` raking-light blueprint), `mold-seam` (`zone_f` cracked bust mold), `chime-order` (`zone_g` horologist's log), `cistern-plaques` (`zone_h` moonlight-lit Roman bell markers), `midnight-truth` (`zone_i` Count's confession ledger)
- **World-Reaction Event IDs:** `EVT_CHAIN_GROAN`, `EVT_HEARTH_FLARE`, `EVT_DOOR_FOOTSTEPS`, `EVT_PORTRAIT_WHISPER`, `EVT_MOONLIGHT_THRESHOLD`, `EVT_WINCH_TOLL`, `EVT_MIDNIGHT_UNBIND`
