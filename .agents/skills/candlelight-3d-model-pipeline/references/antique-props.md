# Antique Props Reference

How the doors, chairs, tables, shelves, clocks and the bronze rabbit were made, and what had to be done twice.

## 1. Order of work

1. **Look first.** Photos of the real object for its parts, and a turnaround sheet for the design (front, side, back, three-quarter, plain grey). Web pictures are for looking only. Enlarge the sheet: a small figure on it still shows the right masses.
2. **Write the proportions down** before modelling: which part is widest, how thick a leg is beside the body, where the eye sits.
3. **Build** in `tools/props/<piece>.py`. Read the header of `prop_kit.py`, then `side_chair.py` as the example. Build as a joiner would: posts, rails, mouldings run round a path, carved leaves, scrolls, shells.
4. **Check the form** with `--shape` (seconds). Paste the sheet above the four views in one picture and compare. Repeat until the outline matches. Do not bake to find out.
5. **Bake** (`--draft`, then in full), run `node tools/wire_glb_ao.mjs <file>`, copy to `assets/models/props/`.
6. **Place** it: name in `PIECES` (`furniture.js`), then `furniture(parent, key, {pos, rotY, scale, rooms})`. Leave copies unnamed, or they are left out of the batches. Feet go in `FEET` (`contactShadows.js`).
7. **Photograph** it in its room, before and after, from the same camera. Then the whole browser suite and `validate_assets.mjs --dist engine/dist`.

## 2. Shapes that read as cheap

| Seen | Fix |
|---|---|
| Thin, straight table legs | Full knee, thin ankle, scrolled foot; carve the knee |
| Flat board as a table front | Shaped lower edge, a bead along it, a shell and scrolls in the middle |
| Clock on four blocks | Bracket feet cut from boards, with a scalloped edge |
| Black gaps behind a dial or a moulding | Close the back; mouldings are hollow, so put a board on top |
| Blotchy inlay | Two faces in one plane. Lift the upper one at least 4 mm |
| Chair back with corners, arms like slabs | One smooth curve for the frame, a real roll for the arm |

## 3. Animals

The rabbit took three goes. The first was a thin tube with human arms and a goat's head. The second had the right parts but was too thin. The third was accepted.

- **What makes a rabbit:** a deep egg-shaped head with a blunt split muzzle and round cheeks; large eyes high at the sides; broad cupped ears set at the back of the head; a short thick neck in a ruff; an arched back; a thigh nearly as big as the chest; long hind feet; short forelegs with a bent wrist; a round scut.
- **Weight:** check front, back and side. A body that is right from the side can still be a plank from behind. Here the trunk is nearly as wide as it is deep (`flat=.88`). When in doubt, go fuller: metal in dim light looks thinner than it is.
- **Method:** `Clay` in `bronze_hare.py` blends egg shapes and tapering limbs in a distance field. Use wide seams (25-30 mm) inside the trunk and narrow ones (5-8 mm) where a thigh or shoulder must stand out.
- **Eyes on a bronze are bronze.** Dark inset eyes caught the candle and looked blind.
- **Fur is a hint.** Deep strokes looked like bark; 0.5 mm is enough.

## 4. Flat, dead or miscoloured surfaces

Find the cause before repainting:

1. **Roughness that does not vary.** Measure mean and spread. The old plank map had a spread of 0.007; multiplying it only swaps wet for chalk. Old wood and leather need about 0.1. Use the `antique_*` sets, or `tools/make_antique_surfaces.py`.
2. **Age in the bake:** dark wax in the hollows, rubbed edges, dust on top. The kit does this from the shape, so a flat shape stays flat.
3. **The grade.** Mauve wood and grey-pink silk came from `coolShadow` in `createAgxCompositeMaterial`, not from the textures.
4. **Flame light turns brown wood red.** `furniture.js` takes a little red back for every piece.
5. **Black doors:** `evalPointBRDF` tests the doorway 14 cm along the normal, so each face is lit by the room it looks into.

## 5. In the game

- **Puzzles need a clear line of sight.** A deeper clock hid the lever of the secret bookcase; only the browser suite noticed.
- **Close-up view:** it keeps its own camera (`eye` in `examine.js`). When the walking camera was written every frame as well, the picture shook. The suite now checks this.
- **Limits:** 25,000 triangles and 2.2 MB per piece, 55 MB for the built game. Repeated parts take `share='name'` to use one piece of the atlas. Delete models that nothing loads any more.

## 6. Sharing the work out

- One worker per one or two pieces, each with its own script and output folder. Nobody but the coordinator edits `prop_kit.py` or the game.
- Give each worker the sheet, the kit, one finished example and exact sizes.
- Ask what is still bad. Their own lists of flaws were honest and useful, but the coordinator still judges each piece beside the sheet and in the room.
