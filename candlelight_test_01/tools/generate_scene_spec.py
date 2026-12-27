#!/usr/bin/env python3
"""
Generates the deterministic shared scene specification (scene_spec.json) consumed by
BOTH the native C++20 Multi-Bounce GI Baker and the Three.js/WebGL2 Runtime Engine.

Coordinate system: Right-handed Y-up, 1 unit = 1 meter.
Room (Grand Baroque Frescoed Hall, matching IMG_2034.JPG):
  X: [-3.80, +3.80]  (width  = 7.60 m)
  Z: [-11.40, 0.00]  (length = 11.40 m, camera at Z ~ -0.6 looking toward -Z)
  Y: [0.00, 4.60] wall cornice, vaulted fresco ceiling curving up to Y = 5.85 m.

Hero Monumental Baroque Crystal Chandelier (collapsed / draped diagonally onto the floor):
  - Upper wrought-iron suspension chain anchored at ceiling (X = -0.15, Y = 5.85, Z = -5.70)
    sagging along a natural catenary to the tilted upper crown at (X = -0.92, Y = 2.82, Z = -5.85).
  - Spine cascades diagonally down and to the right (+X, slightly toward camera +Z) across
    4 ornate tiers, settling onto the diamond stone floor around (X = +0.15, Y = 0.14, Z = -5.15),
    with outer scrolling arms & melted candles spilling across X in [-1.35, +1.65], Z in [-6.5, -4.1].
  - 96 individual aged beeswax candles with dramatic varied burned heights (0.035 m stubs to 0.185 m tapers),
    organic tilt angles, 8 distinct wax-drip archetype IDs, and true 1850K-2150K fire power variation.
"""

import json
import math
import random
from pathlib import Path

OUT_PATH = Path(__file__).resolve().parent.parent / "engine" / "data" / "scene_spec.json"


def lerp(a, b, t):
    return a + (b - a) * t


def v_add(a, b):
    return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]


def v_sub(a, b):
    return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]


def v_scale(a, s):
    return [a[0] * s, a[1] * s, a[2] * s]


def v_norm(a):
    l = math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]) + 1e-8
    return [a[0] / l, a[1] / l, a[2] / l]


def v_cross(a, b):
    return [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]


def spine_point(t):
    """
    Collapsed chandelier central spine curve from upper crown (t=0)
    cascading down-right onto the diamond stone floor (t=1), faithfully matching
    IMG_2034.JPG's iconic compact triangular waterfall silhouette!
    """
    p0 = [-0.88, 2.78, -5.85]
    p1 = [-0.62, 1.92, -5.68]
    p2 = [-0.22, 0.96, -5.45]
    p3 = [0.22, 0.28, -5.18]
    u = 1.0 - t
    return [
        u**3 * p0[i] + 3 * u**2 * t * p1[i] + 3 * u * t**2 * p2[i] + t**3 * p3[i]
        for i in range(3)
    ]


def spine_frame(t):
    p_a = spine_point(max(0.0, t - 0.01))
    p_b = spine_point(min(1.0, t + 0.01))
    tangent = v_norm(v_sub(p_b, p_a))  # points down-right along collapsed spine
    ref = [0.0, 0.0, 1.0]
    side = v_norm(v_cross(tangent, ref))
    up_perp = v_norm(v_cross(side, tangent))
    return tangent, side, up_perp


def build_chandelier():
    rng = random.Random(203403)  # Deterministic seed matching IMG_2034

    # 6 tightly nested cascading baroque tiers forming IMG_2034.JPG's sumptuous crystal pyramid
    tiers = [
        {"t": 0.04, "radius": 0.24, "candles": 8,  "droop": 0.05, "spread_x": 0.95, "spread_z": 0.90},
        {"t": 0.20, "radius": 0.44, "candles": 12, "droop": 0.10, "spread_x": 1.02, "spread_z": 0.92},
        {"t": 0.39, "radius": 0.68, "candles": 16, "droop": 0.15, "spread_x": 1.08, "spread_z": 0.95},
        {"t": 0.59, "radius": 0.92, "candles": 20, "droop": 0.20, "spread_x": 1.15, "spread_z": 0.96},
        {"t": 0.78, "radius": 1.10, "candles": 24, "droop": 0.24, "spread_x": 1.22, "spread_z": 1.00},
        {"t": 0.94, "radius": 0.92, "candles": 18, "droop": 0.18, "spread_x": 1.18, "spread_z": 1.02},
    ]

    ring_data = []
    candles = []
    arm_curves = []

    for tier_idx, tier in enumerate(tiers):
        t = tier["t"]
        center = spine_point(t)
        tangent, side, up_perp = spine_frame(t)
        r = tier["radius"]
        n = tier["candles"]

        ring_points = []
        for k in range(28):
            ang = (k / 28.0) * math.tau
            ca, sa = math.cos(ang), math.sin(ang)
            local = v_add(
                v_scale(side, ca * r * 0.58 * tier["spread_x"]),
                v_scale(up_perp, sa * r * 0.58 * tier["spread_z"]),
            )
            pt = v_add(center, local)
            if pt[1] < 0.09:
                excess = 0.09 - pt[1]
                pt[1] = 0.09 + 0.03 * math.sin(ang * 3.0 + tier_idx)
                pt[0] += math.copysign(excess * 0.45, ca)
                pt[2] += math.copysign(excess * 0.40, sa)
            ring_points.append([round(x, 4) for x in pt])

        ring_data.append({
            "tier": tier_idx,
            "t": t,
            "center": [round(x, 4) for x in center],
            "radius": r,
            "points": ring_points,
        })

        for c in range(n):
            ang = (c / float(n)) * math.tau + tier_idx * 0.37 + rng.uniform(-0.08, 0.08)
            ca, sa = math.cos(ang), math.sin(ang)

            r_in = r * 0.50
            r_out = r * rng.uniform(0.92, 1.10)
            p_start = v_add(
                center,
                v_add(
                    v_scale(side, ca * r_in * tier["spread_x"]),
                    v_scale(up_perp, sa * r_in * tier["spread_z"]),
                ),
            )
            p_end = v_add(
                center,
                v_add(
                    v_scale(side, ca * r_out * tier["spread_x"]),
                    v_scale(up_perp, sa * r_out * tier["spread_z"]),
                ),
            )
            p_end[1] -= tier["droop"] * (0.50 + 0.45 * abs(sa))
            if ca > 0.15 and tier_idx >= 2:
                # Signature cascading right wing sweep matching IMG_2034.JPG
                p_end[0] += 0.28 * ca * (tier_idx / 5.0)
                p_end[1] += 0.10 * ca * (1.0 - t)

            floor_collapsed = False
            if p_end[1] < 0.065:
                floor_collapsed = True
                excess = 0.065 - p_end[1]
                p_end[1] = 0.055 + rng.uniform(0.0, 0.055)
                p_end[0] += (ca * 0.55 + 0.12) * excess * 0.78
                p_end[2] += sa * excess * 0.72

            if p_start[1] < 0.075:
                p_start[1] = 0.075 + rng.uniform(0.0, 0.035)

            mid1 = [
                lerp(p_start[0], p_end[0], 0.35),
                max(0.035, lerp(p_start[1], p_end[1], 0.35) - 0.11 * (0.55 + 0.45 * r)),
                lerp(p_start[2], p_end[2], 0.35),
            ]
            mid2 = [
                lerp(p_start[0], p_end[0], 0.74),
                max(0.035, lerp(p_start[1], p_end[1], 0.74) - 0.06 * (0.55 + 0.45 * r)),
                lerp(p_start[2], p_end[2], 0.74),
            ]

            arm_curves.append({
                "tier": tier_idx,
                "p0": [round(x, 4) for x in p_start],
                "p1": [round(x, 4) for x in mid1],
                "p2": [round(x, 4) for x in mid2],
                "p3": [round(x, 4) for x in p_end],
            })

            # Aged varied candle heights (3.5 cm stubby melted candles to 18.5 cm tall tapers!)
            height_roll = rng.random()
            if height_roll < 0.24:
                h_candle = rng.uniform(0.038, 0.068)  # heavily melted old stub
            elif height_roll < 0.65:
                h_candle = rng.uniform(0.075, 0.128)  # medium burned candle
            else:
                h_candle = rng.uniform(0.132, 0.185)  # taller dripping taper

            radius_candle = rng.uniform(0.0115, 0.0155)
            archetype = rng.randrange(0, 8)

            # Organic tilt (collapsed chandelier candles lean slightly, but flames rise straight up +Y!)
            tilt_x = rng.uniform(-0.22, 0.22) + (0.14 if floor_collapsed else 0.06)
            tilt_z = rng.uniform(-0.18, 0.18)

            # Compute candle top & flame position in world space
            up_dir = v_norm([math.sin(tilt_x), math.cos(tilt_x) * math.cos(tilt_z), math.sin(tilt_z)])
            bobeche_top = [p_end[0], p_end[1] + 0.026, p_end[2]]
            candle_top = v_add(bobeche_top, v_scale(up_dir, h_candle))
            flame_pos = [candle_top[0], candle_top[1] + 0.026, candle_top[2]]

            # Warm fire blackbody temperature variation (1840K deep amber to 2120K golden flame)
            kelvin = rng.uniform(1840.0, 2120.0)
            power = rng.uniform(0.82, 1.38) * (1.12 if floor_collapsed else 1.0)

            candles.append({
                "id": len(candles),
                "tier": tier_idx,
                "bobeche_pos": [round(x, 4) for x in p_end],
                "candle_base": [round(x, 4) for x in bobeche_top],
                "candle_top": [round(x, 4) for x in candle_top],
                "flame_pos": [round(x, 4) for x in flame_pos],
                "up_dir": [round(x, 4) for x in up_dir],
                "height": round(h_candle, 4),
                "radius": round(radius_candle, 4),
                "archetype": archetype,
                "rot_y": round(rng.uniform(0.0, math.tau), 3),
                "kelvin": round(kelvin, 1),
                "power": round(power, 3),
                "phase": round(rng.uniform(0.0, math.tau), 3),
                "floor_spill": floor_collapsed,
            })

    # Add 10 spilled floor candles pooling on the left-front edge just like IMG_2034.JPG!
    for s in range(10):
        ang = rng.uniform(-0.85, 0.65)
        dist = rng.uniform(0.75, 1.45)
        px = -0.35 - math.cos(ang) * dist * 0.78
        pz = -4.65 + math.sin(ang) * dist * 0.68
        py = 0.015 + rng.uniform(0.0, 0.03)
        h_candle = rng.uniform(0.032, 0.082)
        up_dir = v_norm([rng.uniform(-0.24, 0.12), 1.0, rng.uniform(-0.18, 0.18)])
        ctop = v_add([px, py, pz], v_scale(up_dir, h_candle))
        candles.append({
            "id": len(candles),
            "tier": 6,
            "bobeche_pos": [round(px, 4), round(py, 4), round(pz, 4)],
            "candle_base": [round(px, 4), round(py + 0.012, 4), round(pz, 4)],
            "candle_top": [round(x, 4) for x in ctop],
            "flame_pos": [round(ctop[0], 4), round(ctop[1] + 0.024, 4), round(ctop[2], 4)],
            "up_dir": [round(x, 4) for x in up_dir],
            "height": round(h_candle, 4),
            "radius": round(rng.uniform(0.012, 0.016), 4),
            "archetype": rng.randrange(0, 8),
            "rot_y": round(rng.uniform(0.0, math.tau), 3),
            "kelvin": round(rng.uniform(1820.0, 2060.0), 1),
            "power": round(rng.uniform(0.95, 1.45), 3),
            "phase": round(rng.uniform(0.0, math.tau), 3),
            "floor_spill": True,
        })

    # Select 32 spatially stratified representative specular candles (for crisp floor reflections & GLSL BRDF)
    # Sort by spatial grid / tier coverage so every wing, crown, and floor pool produces distinct reflection streaks
    rep_indices = []
    step = len(candles) / 32.0
    for i in range(32):
        rep_indices.append(int(i * step) % len(candles))

    # Spine samples for suspension chain + central gilt/iron stem
    chain_anchor = [-0.12, 5.82, -5.78]
    crown_top = spine_point(0.0)
    crown_top = [crown_top[0], crown_top[1] + 0.18, crown_top[2]]

    return {
        "chain_anchor": [round(x, 4) for x in chain_anchor],
        "crown_top": [round(x, 4) for x in crown_top],
        "spine_samples": [[round(x, 4) for x in spine_point(i / 18.0)] for i in range(19)],
        "rings": ring_data,
        "arms": arm_curves,
        "candles": candles,
        "representative_candle_indices": rep_indices,
    }


def build_zone_b_lights():
    """
    Zone B — Dark Mahogany Library Study (X in [4.04, 9.84], Z in [-11.40, -5.20], Y in [0, 3.70])
    Matches ref_02_manor_library_study.png:
      - OBJ_02: Victorian 6-arm antique brass chandelier centered over desk
      - OBJ_05: Tudor limestone fireplace hearth on North wall (X=5.95, Z=-11.12)
      - OBJ_04: Spun antique brass dome banker lamp on right corner of writing desk
    """
    ch_center = [6.95, 2.86, -8.15]
    ch_radius = 0.42
    study_candles = []
    for i in range(6):
        ang = (i / 6.0) * math.tau + 0.35
        fx = ch_center[0] + math.cos(ang) * ch_radius
        fz = ch_center[2] + math.sin(ang) * ch_radius
        study_candles.append({
            "id": i,
            "flame_pos": [round(fx, 4), round(ch_center[1], 4), round(fz, 4)],
            "kelvin": 2320.0,
            "power": 0.0,  # burnt out, like every lamp whose power is 0: it stands there, unlit
            "phase": round(i * 1.13 + 0.7, 3),
        })

    hearth_emitters = [
        {"pos": [5.78, 0.38, -11.08], "kelvin": 1860.0, "power": 3.4, "phase": 0.4},
        {"pos": [5.98, 0.48, -11.04], "kelvin": 1940.0, "power": 4.2, "phase": 1.9},
        {"pos": [6.16, 0.36, -11.08], "kelvin": 1840.0, "power": 3.1, "phase": 3.6},
    ]

    banker_lamp = {
        "pos": [7.72, 1.12, -8.40],
        "dir": [0.0, -1.0, 0.0],
        "kelvin": 2380.0,
        "power": 2.4,
        "cone_cos_inner": 0.62,
        "cone_cos_outer": 0.12,
    }

    return {
        "chandelier_center": ch_center,
        "chandelier_candles": study_candles,
        "hearth_emitters": hearth_emitters,
        "banker_lamp": banker_lamp,
    }


def build_zone_c_lights():
    """
    Zone C — Walnut-Paneled Parlor Alcove (X in [4.04, 9.24], Z in [-5.20, 0.00], Y in [0, 3.65])
    Matches ref_03_manor_parlor_corner.png:
      - OBJ_12: Beaded fringed vintage hanging pendant lamp near velvet drapery & portrait
      - Plus an intimate parlor table candle accent on the left side table
    """
    return {
        "pendant_lamp": {
            "pos": [8.25, 2.22, -2.35],
            "kelvin": 2280.0,
            "power": 3.8,
            "phase": 2.1,
        },
        "accent_lamp": {
            "pos": [5.25, 0.92, -1.85],
            "kelvin": 2050.0,
            "power": 0.0,
            "phase": 4.4,
        },
    }


# =============================================================================
# ROOMS, PORTALS AND GI CHUNKS
# =============================================================================
# These are the bounds the engine runs on. studies/01_3d_dimensions_and_layout.md gives nominal figures for two rooms
# (Zone B X [3.80, 9.60], Z [-12.00, -5.20]; Zone C X [3.80, 9.00]). The built rooms sit 0.24 m further east, behind the
# hall's real partition wall at X [3.80, 4.04], and Zone B stops flush with the hall at Z = -11.40. Every pair of
# neighbours has a 0.24 m wall between them, except B and C: they meet at Z = -5.20 and their archway panel is centred there.
WALL = 0.24

ROOMS = [
    # id, name, x, z, height at the wall, height at the highest point, wing, options
    ("zone_a", "Grand Baroque Frescoed Hall", (-3.80, 3.80), (-11.40, 0.00), 4.60, 5.85, 1, {}),
    ("zone_b", "Dark Mahogany Library Study", (4.04, 9.84), (-11.40, -5.20), 3.70, 3.70, 1, {}),
    ("zone_c", "Walnut-Paneled Parlor Alcove", (4.04, 9.24), (-5.20, 0.00), 3.65, 3.65, 1, {}),
    ("zone_d", "Portrait & Servants' Cloister", (-7.24, -4.04), (-11.40, -1.00), 2.55, 3.60, 2, {}),
    ("zone_e", "Steward's Hearth Room", (-12.04, -7.48), (-5.60, -1.00), 3.10, 3.10, 2, {"safe_room": True}),
    ("zone_f", "Mason's Atelier & Workshop", (-13.44, -7.48), (-11.40, -5.84), 4.10, 4.10, 2, {}),
    ("zone_g", "Clockwork & Bell Rotunda", (-7.24, 3.80), (-18.44, -11.64), 5.20, 7.20, 3, {}),
    ("zone_h", "Moonlit Conservatory & Cistern Loggia", (-13.44, -7.48), (-18.44, -11.64), 5.20, 5.20, 3, {}),
    ("zone_i", "Horologist's Reliquary & Chime Vault", (4.04, 9.84), (-18.44, -11.64), 4.40, 4.40, 3, {}),
]

PROBE_SPACING = 0.42


def build_rooms():
    rooms = []
    for rid, name, x, z, eave, apex, wing, extra in ROOMS:
        rooms.append({
            "id": rid, "name": name, "wing": wing, "enabled": True, "safe_room": False,
            "min": [x[0], 0.0, z[0]], "max": [x[1], apex, z[1]], "wall_height": eave, **extra,
        })
    return rooms


def build_portals():
    def portal(pid, rooms, axis, wall, lo, hi, height, state, **extra):
        return {"id": pid, "rooms": rooms, "axis": axis, "wall": wall, "lo": lo, "hi": hi, "height": height, "state": state, **extra}
    return [
        portal("portal_ab", ["zone_a", "zone_b"], "x", 3.92, -9.80, -8.60, 2.58, "open", leaf=False),
        portal("portal_bc", ["zone_b", "zone_c"], "z", -5.20, 4.70, 8.60, 3.25, "open", leaf=False),
        portal("portal_ad", ["zone_a", "zone_d"], "x", -3.92, -9.80, -8.60, 2.58, "locked", keyId="key"),
        portal("portal_de", ["zone_d", "zone_e"], "x", -7.36, -4.40, -3.30, 2.30, "closed", safe_seal=True),
        portal("portal_df", ["zone_d", "zone_f"], "x", -7.36, -10.40, -9.20, 2.50, "closed"),
        portal("portal_ef", ["zone_e", "zone_f"], "z", -5.72, -10.20, -9.10, 2.35, "bolted", unboltSide="zone_f"),
        portal("portal_dg", ["zone_d", "zone_g"], "z", -11.52, -6.20, -5.00, 2.40, "locked", keyId="mason_key"),
        portal("portal_ag", ["zone_a", "zone_g"], "z", -11.52, -0.925, 0.925, 3.25, "bolted", unboltSide="zone_g"),
        portal("portal_gh", ["zone_g", "zone_h"], "x", -7.36, -16.00, -14.20, 2.90, "closed"),
        portal("portal_gi", ["zone_g", "zone_i"], "x", 3.92, -16.20, -14.80, 2.60, "locked", relics=["escapement_wheel", "chime_clapper"]),
        portal("portal_fh", ["zone_f", "zone_h"], "z", -11.52, -11.00, -9.90, 2.30, "bolted", unboltSide="zone_h"),
        portal("portal_bi", ["zone_b", "zone_i"], "z", -11.52, 8.32, 9.32, 2.25, "bolted", unboltSide="zone_i", hidden=True),
        portal("portal_exit", ["zone_a", "exterior"], "z", 0.00, -0.52, 0.52, 2.28, "locked"),
    ]


def build_gi_chunks(rooms):
    """One probe grid per built room, 0.10 m inside its walls, about 0.42 m between probes."""
    chunks = {}
    for r in rooms:
        if not r["enabled"]:
            continue
        lo = [round(r["min"][0] + 0.10, 3), 0.12, round(r["min"][2] + 0.10, 3)]
        hi = [round(r["max"][0] - 0.10, 3), round(r["max"][1] - 0.16, 3), round(r["max"][2] - 0.10, 3)]
        nx, ny, nz = (max(2, int(round((hi[k] - lo[k]) / PROBE_SPACING)) + 1) for k in range(3))
        chunks[r["id"]] = {
            "nx": nx, "ny": ny, "nz": nz, "min": lo, "max": hi, "format": "rgba16f", "sh_order": 1,
            # The fire that flickers is baked on its own, so the engine can move it. A room it never reaches has no file for it.
            "dynamic": r["id"] in ("zone_a", "zone_b", "zone_c", "zone_e"),
        }
    return chunks


def build_wing2_lights():
    """Fire at 1900-2200 K, and in the atelier one 7000 K slit of moonlight at about a fifth of the lantern's strength."""
    return {
        "zone_d_lights": {
            "sconces": [
                {"pos": [-4.30, 1.94, -6.90], "kelvin": 2080.0, "power": 1.15, "phase": 0.9},
                {"pos": [-6.98, 1.94, -8.25], "kelvin": 2020.0, "power": 0.0, "phase": 2.6},
                {"pos": [-4.30, 1.94, -2.70], "kelvin": 2120.0, "power": 0.0, "phase": 4.8},
            ],
        },
        "zone_e_lights": {
            "hearth_emitters": [
                {"pos": [-11.34, 0.66, -3.42], "kelvin": 1900.0, "power": 3.0, "phase": 1.1},
                {"pos": [-11.28, 0.74, -3.18], "kelvin": 1960.0, "power": 2.7, "phase": 2.9},
            ],
            "desk_lamp": {"pos": [-9.12, 1.02, -1.42], "kelvin": 2180.0, "power": 2.1, "phase": 0.3},
        },
        "zone_f_lights": {
            "bench_lantern": {"pos": [-11.55, 1.04, -10.88], "kelvin": 2100.0, "power": 4.0, "phase": 5.2},
            "moon_slit": {
                "pos": [-13.40, 3.34, -7.05], "dir": [0.62, -0.72, -0.27], "half_width": 0.10, "half_height": 0.46,
                "reach": 7.5, "kelvin": 7000.0, "rgb": [0.62, 0.76, 1.0], "power": 0.20,
            },
        },
    }


def build_wing3_lights():
    """Braziers in the rotunda, 7000 K moonlight through the whole glasshouse, a ring of votives in the reliquary."""
    return {
        "zone_g_lights": {
            "braziers": [
                {"pos": [2.45, 0.98, -13.00], "kelvin": 2080.0, "power": 3.6, "phase": 0.7},
                {"pos": [-5.75, 0.98, -17.05], "kelvin": 2050.0, "power": 0.0, "phase": 2.3},
            ],
            "winch_lantern": {"pos": [-3.35, 2.05, -17.55], "kelvin": 2250.0, "power": 1.7, "phase": 4.1},
        },
        "zone_h_lights": {
            "sconces": [
                {"pos": [-12.30, 1.78, -11.92], "kelvin": 2150.0, "power": 0.0, "phase": 1.9},
                {"pos": [-7.76, 1.94, -17.35], "kelvin": 2150.0, "power": 0.0, "phase": 3.7},
            ],
            # Everything above `sill` on the west wall, and the whole roof, is glass. `dir` is the way the light travels.
            "moon_glass": {"dir": [0.74, -0.655, 0.15], "sill": 1.05, "kelvin": 7000.0, "rgb": [0.62, 0.76, 1.0], "power": 0.42,
                           "sky": 0.055, "shadow_from": [-14.70, 6.60, -15.95]},
        },
        "zone_i_lights": {
            "votives": [
                {"pos": [7.05, 0.34, -16.09], "kelvin": 2050.0, "power": 1.25, "phase": 0.2},
                {"pos": [7.96, 0.34, -14.51], "kelvin": 2100.0, "power": 0.0, "phase": 2.0},
                {"pos": [6.14, 0.34, -14.51], "kelvin": 2020.0, "power": 0.0, "phase": 3.9},
            ],
            "ledger_lamp": {"pos": [9.02, 1.62, -17.35], "kelvin": 2300.0, "power": 1.7, "phase": 5.1},
        },
    }


def validate_rooms(rooms):
    """No two rooms share any space."""
    for i, a in enumerate(rooms):
        for b in rooms[i + 1:]:
            if all(a["min"][k] < b["max"][k] - 1e-6 and b["min"][k] < a["max"][k] - 1e-6 for k in range(3)):
                raise SystemExit(f"{a['id']} and {b['id']} overlap")


def main():
    rooms = build_rooms()
    validate_rooms(rooms)
    spec = {
        "room": {
            "name": "Grand Baroque Frescoed Hall (Zone A)",
            "width": 7.60,
            "length": 11.40,
            "cornice_height": 4.60,
            "vault_apex": 5.85,
            "x_min": -3.80,
            "x_max": 3.80,
            "z_min": -11.40,
            "z_max": 0.00,
        },
        "zones": {
            "zone_a": {
                "name": "Grand Baroque Frescoed Hall",
                "x_min": -3.80, "x_max": 3.80,
                "z_min": -11.40, "z_max": 0.00,
                "y_max": 5.85,
            },
            "zone_b": {
                "name": "Dark Mahogany Library Study",
                "x_min": 4.04, "x_max": 9.84,
                "z_min": -11.40, "z_max": -5.20,
                "y_max": 3.70,
            },
            "zone_c": {
                "name": "Walnut-Paneled Parlor Alcove",
                "x_min": 4.04, "x_max": 9.24,
                "z_min": -5.20, "z_max": 0.00,
                "y_max": 3.65,
            },
            "doorway_ab": {
                "x_wall": 3.92,
                "z_min": -9.80, "z_max": -8.60,
                "y_min": 0.00, "y_max": 2.58,
            },
        },
        "gi_grid": {
            "nx": 34,
            "ny": 16,
            "nz": 28,
            "min": [-3.70, 0.12, -11.30],
            "max": [9.74, 5.65, -0.10],
        },
        "chandelier": build_chandelier(),
        "zone_b_lights": build_zone_b_lights(),
        "zone_c_lights": build_zone_c_lights(),
        "rooms": rooms,
        "portals": build_portals(),
        "gi_chunks": build_gi_chunks(rooms),
        **build_wing2_lights(),
        **build_wing3_lights(),
    }

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(spec, indent=2))
    print(
        f"Generated {OUT_PATH}: {len(spec['chandelier']['candles'])} Zone A candles, "
        f"{len(spec['zone_b_lights']['chandelier_candles'])} Zone B chandelier bulbs, "
        f"{len(spec['zone_b_lights']['hearth_emitters'])} hearth emitters, banker lamp, and Zone C pendant."
    )


if __name__ == "__main__":
    main()

