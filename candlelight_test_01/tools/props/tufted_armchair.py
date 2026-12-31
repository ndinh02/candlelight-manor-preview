"""Baroque tufted oxblood leather armchair: diamond-tufted arched back, gilt shell-and-scroll crest,
rolled leather arms with sculpted bulging side panels & walnut rail, cabriole legs, brass nails.
Reference: sheet04.jpg ASSET 01 (0.78 W x 0.76 D x 1.12 H, seat top z = 0.45)."""
import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from prop_kit import *

K = Kit('tufted_armchair', seed=17)
W, L, G, B = 'walnut', 'leather', 'gilt', 'brass'


# -- helpers -------------------------------------------------------------------------------------------------------
def back_spine(t):
    """Centerline (y, z) of the arched backrest, raked ~11 deg back with gentle lumbar bow."""
    z = 0.415 + 0.598 * t
    y = 0.205 + 0.112 * t + 0.016 * math.sin(t * math.pi) ** 1.2
    return y, z


def back_normal(t):
    """Unit forward-facing normal (-Y direction, slightly tilted up) of the backrest at height t."""
    eps = 0.01
    y0, z0 = back_spine(max(0.0, t - eps))
    y1, z1 = back_spine(min(1.0, t + eps))
    tang = Vector((0, y1 - y0, z1 - z0)).normalized()
    return Vector((0, -tang.z, tang.y)).normalized()


def back_curve_half(n=44):
    """Smooth continuous right-half Baroque back curve in (x, z_local), z_local in [0, 0.598].
    One soft flowing Catmull-Rom curve from bottom upright through broad rounded shoulder to flat-tangent dome apex."""
    ctrl = [
        (0.222, 0.000),
        (0.214, 0.145),
        (0.222, 0.295),
        (0.258, 0.425),
        (0.264, 0.488),
        (0.226, 0.542),
        (0.142, 0.578),
        (0.062, 0.594),
        (0.000, 0.598),
        (-0.062, 0.594),  # mirror ghost forces flat horizontal tangent at rounded apex
    ]
    pts = curve(ctrl, n + 6)
    out = [(float(p[0]), float(p[1])) for p in pts if p[0] > 0.002]
    out.append((0.0, 0.598))
    return out


HALF_BACK = back_curve_half(44)


def back_full_loop():
    """Closed CCW continuous curve loop of (x, z_local) sampled through 56 Catmull-Rom points (zero corners)."""
    ctrl_full = [
        (0.222, 0.000),
        (0.214, 0.145),
        (0.222, 0.295),
        (0.258, 0.425),
        (0.264, 0.488),
        (0.226, 0.542),
        (0.142, 0.578),
        (0.000, 0.598),
        (-0.142, 0.578),
        (-0.226, 0.542),
        (-0.264, 0.488),
        (-0.258, 0.425),
        (-0.222, 0.295),
        (-0.214, 0.145),
        (-0.222, 0.000),
    ]
    pts = curve(ctrl_full, 56)
    return [(float(p[0]), float(p[1])) for p in pts]


BACK_LOOP = back_full_loop()


def back_x_at_z(z_local):
    """Exact right-side half-width x interpolated directly from the smooth HALF_BACK curve."""
    z_max = HALF_BACK[-1][1]
    z = max(0.0, min(z_max, z_local))
    for i in range(len(HALF_BACK) - 1):
        x0, z0 = HALF_BACK[i]
        x1, z1 = HALF_BACK[i + 1]
        if z0 <= z <= z1 + 1e-9:
            f = (z - z0) / max(1e-9, z1 - z0)
            return x0 + (x1 - x0) * f
    return 0.0


def back_pt_xz(x, z_local, thick_offset=0.0):
    """World 3D point on the raked, gently cupped backrest given exact (x, z_local) from the curve."""
    t = max(0.0, min(1.0, z_local / 0.598))
    sy, _ = back_spine(t)
    cup = 0.032 * (min(1.0, abs(x) / 0.26) ** 2) * (0.45 + 0.55 * (1.0 - abs(t - 0.48)))
    n = back_normal(t)
    return Vector((x, sy - cup, 0.415 + z_local)) + n * thick_offset


def dist_to_seg(px, py, ax, ay, bx, by):
    vx, vy = bx - ax, by - ay
    wx, wy = px - ax, py - ay
    denom = vx * vx + vy * vy
    if denom < 1e-10:
        return math.hypot(px - ax, py - ay)
    t = max(0.0, min(1.0, (wx * vx + wy * vy) / denom))
    return math.hypot(px - (ax + t * vx), py - (ay + t * vy))


def solid_apron_band(mat, top_pts, bot_pts, thick=0.030, share=None):
    """Thick solid scalloped wood apron band spanning top_pts down to bot_pts (zero slit gaps!)."""
    n = len(top_pts)
    rows = []
    for i in range(n):
        tp = Vector(top_pts[i])
        bp = Vector(bot_pts[i])
        mp = tp.lerp(bp, 0.45)
        tang = (Vector(top_pts[min(i + 1, n - 1)]) - Vector(top_pts[max(i - 1, 0)])).normalized()
        out = Vector((tang.y, -tang.x, 0.0)).normalized()
        if out.x * tp.x + out.y * tp.y < 0:
            out = -out
        ht = thick * 0.5
        rows.append([
            tp + out * (ht * 0.95),
            tp.lerp(mp, 0.45) + out * (ht * 1.15),
            mp + out * (ht * 0.95),
            bp + out * (ht * 0.85),
            bp - out * ht,
            tp - out * ht,
        ])
    return K.grid(mat, rows, share=share, close_u=True, caps=True, smooth=48)


def tufted_back(nx=34, ny=38):
    """Deep Baroque diamond-tufted leather back cut cleanly to the EXACT smooth BACK_LOOP curve."""
    dx_pitch = 0.112
    dz_pitch = 0.128
    buttons, edges, btn_map = [], [], {}
    for row in range(1, 5):
        zc = 0.100 + (row - 1) * dz_pitch
        hw_avail = back_x_at_z(zc)
        xs = [-dx_pitch, 0.0, dx_pitch] if row % 2 == 1 else [-1.5 * dx_pitch, -0.5 * dx_pitch, 0.5 * dx_pitch, 1.5 * dx_pitch]
        for xb in xs:
            if abs(xb) < hw_avail - 0.056 and 0.080 < zc < 0.505:
                btn_map[(row, round(xb / (dx_pitch * 0.5)))] = len(buttons)
                buttons.append((xb, zc, hw_avail))

    for (r, c), i in btn_map.items():
        for dr, dc in ((1, -1), (1, 1)):
            j = btn_map.get((r + dr, c + dc))
            if j is not None:
                edges.append((buttons[i][0], buttons[i][1], buttons[j][0], buttons[j][1]))

    extra_folds = []
    for xb, zc, hw_a in buttons:
        if zc < 0.13:
            extra_folds.append((xb, zc, xb, 0.020))
        if abs(xb) > hw_a - 0.13:
            sgn = 1.0 if xb > 0 else -1.0
            extra_folds.append((xb, zc, sgn * hw_a * 0.96, zc + 0.042))
            extra_folds.append((xb, zc, sgn * hw_a * 0.96, zc - 0.042))

    z_max = HALF_BACK[-1][1]
    P, W_attr = [], []
    base_thick = 0.074
    for iy in range(ny + 1):
        vf = iy / ny
        # Denser rows near top curve for silky smooth dome outline
        z_local = z_max * (1.0 - math.cos(vf * math.pi * 0.5)) if vf > 0.72 else z_max * (vf / 0.72 * (1.0 - math.cos(0.72 * math.pi * 0.5)))
        hw = max(0.015, back_x_at_z(z_local) * 0.975)
        row_pts = []
        for ix in range(nx + 1):
            uf = -1.0 + 2.0 * ix / nx
            x_local = uf * hw
            edge_u = 1.0 - abs(uf)
            edge_v = min(vf, 1.0 - vf) * 2.6
            rim = max(0.0, min(1.0, min(edge_u * 2.4, edge_v)))
            rim_smooth = rim ** 0.52
            depth = base_thick * (0.20 + 0.80 * rim_smooth)

            dent_total = 0.0
            for xb, zb, _ in buttons:
                d = math.hypot(x_local - xb, z_local - zb)
                dent_total = max(dent_total, 0.048 * math.exp(-((d / 0.034) ** 1.35)))
                dent_total += 0.012 * math.exp(-((d / 0.068) ** 1.8))

            fold_total = 0.0
            for ax, ay, bx, by in edges:
                ds = dist_to_seg(x_local, z_local, ax, ay, bx, by)
                fold_total = max(fold_total, 0.024 * math.exp(-((ds / 0.012) ** 1.5)))
            for ax, ay, bx, by in extra_folds:
                ds = dist_to_seg(x_local, z_local, ax, ay, bx, by)
                fold_total = max(fold_total, 0.015 * math.exp(-((ds / 0.013) ** 1.5)))

            puff = 0.011 * rim_smooth if (dent_total < 0.018 and fold_total < 0.008) else 0.0
            h_pad = max(0.010, depth + puff - min(0.048, dent_total * 0.86) - fold_total * 0.72)

            p_base = back_pt_xz(x_local, z_local, thick_offset=0.0)
            n = back_normal(z_local / z_max)
            row_pts.append(p_base + n * (h_pad - 0.012))
            W_attr.append(max(0.0, min(1.0, (h_pad - 0.022) / 0.048)) * rim_smooth)
        P.append(row_pts)

    K.grid(L, P, smooth=85, wear=W_attr)

    for xb, zb, _ in buttons:
        p_btn = back_pt_xz(xb, zb, thick_offset=0.015)
        n = back_normal(zb / z_max)
        q = n.to_track_quat('Z', 'Y').to_matrix().to_4x4()
        K.lathe(L, [(0.0095, 0.0), (0.012, 0.003), (0.0105, 0.0075), (0.005, 0.0105), (0.0005, 0.0115)],
                Matrix.Translation(p_btn) @ q, segs=10, share='tuftbtn', smooth=80)


def arched_back_panel_and_frame():
    """Single smooth continuous K.tube walnut frame along BACK_LOOP + rear leather panel cut to same curve."""
    z_max = HALF_BACK[-1][1]

    ny_b, nx_b = 18, 16
    Pb, Wb = [], []
    for iy in range(ny_b + 1):
        vf = iy / ny_b
        z_local = z_max * (1.0 - math.cos(vf * math.pi * 0.5)) if vf > 0.72 else z_max * (vf / 0.72 * (1.0 - math.cos(0.72 * math.pi * 0.5)))
        hw = max(0.012, back_x_at_z(z_local) * 0.975)
        row = []
        for ix in range(nx_b + 1):
            uf = -1.0 + 2.0 * ix / nx_b
            p = back_pt_xz(uf * hw, z_local, thick_offset=-0.028)
            n = back_normal(z_local / z_max)
            crown = 0.012 * (1.0 - uf * uf) * math.sin(vf * math.pi)
            row.append(p - n * crown)
            Wb.append(0.35 * (1.0 - uf * uf) * math.sin(vf * math.pi))
        Pb.append(row)
    K.grid(L, Pb, smooth=75, wear=Wb)

    # ONE single smooth continuous K.tube through 56 Catmull-Rom points (zero corners, zero facets!)
    frame_pts, frame_rad = [], []
    for x, zl in BACK_LOOP:
        t = max(0.0, min(1.0, zl / z_max))
        frame_pts.append(back_pt_xz(x, max(0.0, zl), thick_offset=-0.008))
        swell = 1.0 + 0.18 * (t ** 1.6) + 0.14 * math.exp(-((abs(x) / 0.10) ** 2)) * (t > 0.85)
        frame_rad.append((0.026 * swell, 0.032 * swell))
    frame_pts.append(frame_pts[0])
    frame_rad.append(frame_rad[0])
    K.tube(W, frame_pts, frame_rad, segs=10, side=(0, 1, 0), power=2.4, caps=False, smooth=65)

    p_bot_l = back_pt_xz(-0.220, 0.0, thick_offset=-0.016)
    p_bot_r = back_pt_xz(0.220, 0.0, thick_offset=-0.016)
    K.tube(W, [p_bot_l, Vector((0, p_bot_l.y, p_bot_l.z - 0.006)), p_bot_r],
           [(0.026, 0.028), (0.028, 0.030), (0.026, 0.028)], segs=8, side=(0, 1, 0), power=2.6)

    # Evenly spaced brass nails following the smooth curved rear leather perimeter
    back_nail_pts = [back_pt_xz(x * 0.915, zl * 0.955 + 0.016, thick_offset=-0.034)
                     for x, zl in BACK_LOOP if zl >= 0.025]
    n_avg = -back_normal(0.55)
    L_acc = [0.0]
    for a, b in zip(back_nail_pts, back_nail_pts[1:]):
        L_acc.append(L_acc[-1] + (b - a).length)
    count = max(1, round(L_acc[-1] / 0.040))
    for i in range(count + 1):
        s_len = L_acc[-1] * i / count
        k = max(j for j in range(len(L_acc) - 1) if L_acc[j] <= s_len + 1e-9)
        frac = (s_len - L_acc[k]) / max(1e-9, L_acc[k + 1] - L_acc[k])
        p = back_nail_pts[k].lerp(back_nail_pts[k + 1], frac)
        K.tacks([p, p + Vector((0.0001, 0, 0))], 1, 0.0046, normal=n_avg, only_one=True)

    # Brass nails along front tufted leather rim (aligned cleanly outside pad crown)
    front_nail_pts = [back_pt_xz(x * 0.96, zl * 0.97 + 0.014, thick_offset=0.024)
                      for x, zl in BACK_LOOP if zl >= 0.025]
    n_fwd = back_normal(0.55)
    L_acc = [0.0]
    for a, b in zip(front_nail_pts, front_nail_pts[1:]):
        L_acc.append(L_acc[-1] + (b - a).length)
    count = max(1, round(L_acc[-1] / 0.042))
    for i in range(count + 1):
        s_len = L_acc[-1] * i / count
        k = max(j for j in range(len(L_acc) - 1) if L_acc[j] <= s_len + 1e-9)
        frac = (s_len - L_acc[k]) / max(1e-9, L_acc[k + 1] - L_acc[k])
        p = front_nail_pts[k].lerp(front_nail_pts[k + 1], frac)
        K.tacks([p, p + Vector((0.0001, 0, 0))], 1, 0.0045, normal=n_fwd, only_one=True)


def gilt_crest():
    """Ornate gilt Baroque shell-and-scroll crest crowning the smooth rounded walnut arch (sheet04)."""
    z_max = HALF_BACK[-1][1]
    apex = back_pt_xz(0.0, z_max, thick_offset=-0.004)
    C = Matrix.Translation(apex + Vector((0, -0.004, 0.014))) @ rot(x=79)

    # Arched walnut backing shell behind the gilt crown
    K.shell(W, 0.064, C @ move(0, 0.010, -0.022) @ rot(y=180), ribs=7, thick=0.016, spread=205)
    K.lathe(W, [(0.034, 0.0), (0.040, 0.010), (0.032, 0.024)], C @ move(0, 0.018, -0.024) @ rot(x=-90), segs=10)

    # Central gilt scallop shell crown (peaks around z = 1.11..1.12)
    K.shell(G, 0.066, C @ move(0, 0.022, 0.010), ribs=7, thick=0.022, spread=205)
    K.leaf(G, 0.056, 0.040, C @ move(0, 0.036, 0.012), curl=0.14, lobes=3, thick=0.009)
    K.box(G, (0.088, 0.028, 0.016), (0, 0.008, 0.012), C, bevel=0.006)

    # Cascading gilt C-scrolls & acanthus leaves hugging the smooth rounded shoulders
    for s in (-1, 1):
        m = C @ Matrix.Scale(s, 4, (1, 0, 0))
        K.scroll(G, (0.048, 0.016), (0.128, 0.004), 1.30, 0.025, 0.013, m, 'gcrA', flip=-1, segs=6, n=14)
        K.scroll(G, (0.104, -0.012), (0.192, -0.046), 1.25, 0.022, 0.012, m, 'gcrB', flip=-1, segs=6, n=14)
        K.scroll(G, (0.028, 0.036), (0.086, 0.044), 1.10, 0.016, 0.0095, m, 'gcrC', flip=1, segs=6, n=12)
        K.leaf(G, 0.064, 0.032, m @ move(0.084, 0.016, 0.008) @ rot(z=-55), 0.14, 3, 0.007, 'glfA')
        K.leaf(G, 0.062, 0.030, m @ move(0.152, -0.020, 0.006) @ rot(z=-112), 0.15, 3, 0.007, 'glfB')
        K.leaf(G, 0.052, 0.026, m @ move(0.204, -0.066, 0.002) @ rot(z=-136), 0.14, 3, 0.0065, 'glfC')


def legs_and_apron():
    """Cabriole front legs (power=2.6) with acanthus knee relief & scroll feet; raked back legs; solid carved apron."""
    for s in (-1, 1):
        P_front = curve([
            (s * 0.282, -0.298, 0.022),
            (s * 0.270, -0.272, 0.062),
            (s * 0.258, -0.242, 0.142),
            (s * 0.288, -0.286, 0.248),
            (s * 0.312, -0.320, 0.312),
            (s * 0.292, -0.288, 0.365),
        ], 16)
        R_front = [
            (0.023, 0.025), (0.020, 0.022), (0.017, 0.018), (0.020, 0.022),
            (0.026, 0.028), (0.031, 0.033), (0.034, 0.036), (0.035, 0.037),
            (0.033, 0.035), (0.031, 0.032),
        ]
        R_i = []
        for i in range(16):
            k = (i / 15.0) * (len(R_front) - 1)
            j = min(int(k), len(R_front) - 2)
            fr = k - j
            R_i.append((R_front[j][0] * (1 - fr) + R_front[j + 1][0] * fr,
                        R_front[j][1] * (1 - fr) + R_front[j + 1][1] * fr))
        K.tube(W, P_front, R_i, segs=10, share='fleg', side=(1, 0, 0), power=2.6, smooth=55)

        K.lathe(W, [(0.028, 0.0), (0.031, 0.008), (0.025, 0.018), (0.018, 0.025)],
                move(s * 0.284, -0.300, 0.0), segs=10, share='ffoot', smooth=55)

        K.leaf(W, 0.092, 0.050, move(s * 0.312, -0.342, 0.326) @ rot(x=-78, z=-s * 30),
               curl=-0.10, lobes=3, thick=0.007, share='knee_leaf')

        P_back = curve([
            (s * 0.252, 0.322, 0.008),
            (s * 0.242, 0.292, 0.088),
            (s * 0.228, 0.254, 0.198),
            (s * 0.224, 0.228, 0.318),
            (s * 0.228, 0.214, 0.420),
        ], 10)
        R_back = [(0.020, 0.021)] * 3 + [(0.023, 0.025)] * 4 + [(0.025, 0.027)] * 3
        K.tube(W, P_back, R_back, segs=8, share='bleg', side=(1, 0, 0), power=8.0, smooth=38)
        K.box(W, (0.040, 0.042, 0.016), (s * 0.252, 0.322, 0.008), share='bfoot', bevel=0.003)

    f_top = curve([
        (-0.298, -0.286, 0.362),
        (-0.150, -0.312, 0.358),
        (0.0,    -0.320, 0.356),
        (0.150,  -0.312, 0.358),
        (0.298,  -0.286, 0.362),
    ], 18)
    f_bot = curve([
        (-0.298, -0.286, 0.326),
        (-0.185, -0.308, 0.296),
        (-0.080, -0.318, 0.288),
        (0.0,    -0.322, 0.278),
        (0.080,  -0.318, 0.288),
        (0.185,  -0.308, 0.296),
        (0.298,  -0.286, 0.326),
    ], 18)
    solid_apron_band(W, f_top, f_bot, thick=0.036)

    Ap = move(0.0, -0.336, 0.302) @ rot(x=90)
    K.shell(W, 0.038, Ap @ move(0, 0.002, 0.006), ribs=7, thick=0.013, spread=185)
    for s in (-1, 1):
        m = Ap @ Matrix.Scale(s, 4, (1, 0, 0))
        K.scroll(W, (0.032, 0.002), (0.120, 0.014), 1.20, 0.017, 0.0095, m, 'aprS', flip=-1, segs=6, n=12)
        K.scroll(W, (0.118, 0.012), (0.198, 0.026), 1.10, 0.015, 0.0085, m, 'aprS2', flip=1, segs=6, n=12)

    for s in (-1, 1):
        s_top = curve([
            (s * 0.296, -0.284, 0.362),
            (s * 0.284, -0.100, 0.358),
            (s * 0.262,  0.080, 0.358),
            (s * 0.236,  0.220, 0.364),
        ], 12)
        s_bot = curve([
            (s * 0.296, -0.284, 0.322),
            (s * 0.280, -0.100, 0.294),
            (s * 0.258,  0.080, 0.294),
            (s * 0.232,  0.220, 0.320),
        ], 12)
        solid_apron_band(W, s_top, s_bot, thick=0.034, share='srail_band')

    K.box(W, (0.48, 0.036, 0.112), (0.0, 0.222, 0.352), bevel=0.006)
    K.box('dark', (0.44, 0.42, 0.012), (0.0, -0.024, 0.326), bevel=0.0)


def seat_cushion():
    """Plump oxblood leather seat cushion (top crown at z = 0.45) with front & side brass nails."""
    K.cushion(L, 0.59, 0.54, 0.082, move(0, -0.044, 0.348),
              crown=0.024, n=(16, 14), power=4.6, seat=0.010, taper=0.14)
    K.tack_rim(0.59, 0.54, move(0, -0.044, 0.348), z=0.010, power=4.6, taper=0.14,
               spacing=0.032, r=0.0046, skip_back=True, bulge=1.022)


def rolled_arms():
    """Real Baroque rolled leather arms: ~9 cm thick outward-turning leather roll along the top,
    scrolled spiral bolster front cap, gently bulging side leather panel below, framed by a
    curved walnut rail studded with brass nails. Fully watertight closed ends!"""
    for s in (-1, 1):
        # 1. Bulging upholstered leather side panel (closed watertight solid loft, belly bulge outward!)
        rows, cols = 14, 14
        P_panel, W_panel = [], []
        for ir in range(rows + 1):
            t = ir / rows
            y_pos = 0.214 - 0.440 * t
            x_core = s * (0.236 + 0.036 * t)
            z_bot = 0.352
            z_top = 0.618 - 0.014 * math.sin(t * math.pi * 0.85) + 0.016 * ((1.0 - t) ** 2.4)
            len_swell = 0.25 + 0.75 * math.sin(t * math.pi)
            row_pts = []
            for ic in range(cols):
                u = ic / cols
                if u < 0.5:
                    f = u / 0.5
                    zz = z_bot + (z_top - z_bot) * f
                    xx = x_core - s * (0.044 + 0.014 * math.sin(f * math.pi) * len_swell)
                    wv = 0.25 + 0.30 * math.sin(f * math.pi)
                else:
                    f = (u - 0.5) / 0.5
                    zz = z_top - (z_top - z_bot) * f
                    belly = 0.026 * math.sin(f * math.pi) * len_swell
                    pinch = -0.008 * math.exp(-((f / 0.14) ** 2))
                    # Gently narrow rear edge so it merges cleanly behind back stile
                    rear_tuck = -0.018 * ((1.0 - t) ** 2.2)
                    xx = x_core + s * (0.042 + belly + pinch + rear_tuck)
                    wv = 0.35 + 0.50 * math.sin(f * math.pi) * len_swell
                rear_rake = ((1.0 - t) ** 3.0) * (zz - z_bot) * 0.18
                row_pts.append((xx, y_pos + rear_rake, zz))
                W_panel.append(wv)
            P_panel.append(row_pts)
        K.grid(L, P_panel, close_u=True, caps=True, smooth=85, wear=W_panel)

        # 2. ~9 cm thick outward-turning leather bolster roll running along the arm top
        roll_pts, roll_rad = [], []
        for i in range(16):
            t = i / 15.0
            y_r = 0.222 - 0.456 * t
            x_r = s * (0.256 + 0.046 * t + 0.012 * math.sin(t * math.pi))
            z_r = 0.642 - 0.012 * math.sin(t * math.pi * 0.85) + 0.016 * ((1.0 - t) ** 2.6)
            rad = 0.042 + 0.008 * (t ** 1.1)
            roll_pts.append((x_r, y_r, z_r))
            roll_rad.append((rad * 1.08, rad * 0.96))
        K.tube(L, roll_pts, roll_rad, segs=14, side=(1, 0, 0), power=2.0, caps=True, smooth=85, share='armroll')

        # 3. Sculpted front bolster scroll (capped spiral roll facing forward on front arm end)
        scroll_c = move(s * 0.312, -0.232, 0.638) @ rot(x=90, z=-s * 8)
        K.lathe(L, [(0.046, 0.0), (0.049, 0.014), (0.044, 0.026), (0.026, 0.036), (0.002, 0.039)],
                scroll_c, segs=14, share='bolstercap', smooth=85)
        K.scroll(L, (0.0, 0.0), (s * 0.024, 0.012), 1.45, 0.022, 0.009,
                 move(s * 0.304, -0.268, 0.632) @ rot(x=90), 'arm_lscroll', flip=s, segs=7, n=14)

        # 4. Exposed moulded walnut lower side rail framing bottom of bulging leather arm panel
        w_rail = curve([
            (s * 0.278,  0.220, 0.360),
            (s * 0.296,  0.070, 0.348),
            (s * 0.310, -0.095, 0.348),
            (s * 0.308, -0.224, 0.356),
        ], 12)
        K.tube(W, w_rail, [(0.016, 0.018)] * 12, segs=8, share='arm_wrail', side=(1, 0, 0), power=2.5, smooth=50)

        # 5. Carved walnut S-scroll arm-facing support sweeping from cabriole knee up under the bolster scroll
        P_sup = curve([
            (s * 0.294, -0.284, 0.348),
            (s * 0.312, -0.278, 0.415),
            (s * 0.304, -0.244, 0.502),
            (s * 0.308, -0.250, 0.572),
            (s * 0.316, -0.256, 0.606),
        ], 14)
        R_sup = [(0.024, 0.026)] * 4 + [(0.020, 0.022)] * 4 + [(0.022, 0.025)] * 4 + [(0.024, 0.024)] * 2
        K.tube(W, P_sup, R_sup, segs=8, share='armsupport', side=(1, 0, 0), power=2.5, smooth=55)

        # 6. Brass nails tracing lower outer walnut rail AND front arm face
        side_nails = [
            Vector((s * 0.292,  0.175, 0.366)),
            Vector((s * 0.308,  0.065, 0.362)),
            Vector((s * 0.318, -0.065, 0.362)),
            Vector((s * 0.318, -0.195, 0.366)),
        ]
        K.tacks(side_nails, spacing=0.048, r=0.0044, normal=(s, 0.0, 0.15))

        front_nails = [
            Vector((s * 0.318, -0.236, 0.392)),
            Vector((s * 0.318, -0.234, 0.472)),
            Vector((s * 0.318, -0.236, 0.550)),
            Vector((s * 0.326, -0.240, 0.600)),
        ]
        K.tacks(front_nails, spacing=0.038, r=0.0044, normal=(0.35 * s, -0.93, 0))


# -- build ---------------------------------------------------------------------------------------------------------
legs_and_apron()
seat_cushion()
rolled_arms()
arched_back_panel_and_frame()
tufted_back(nx=34, ny=38)
gilt_crest()

K.finish(1024)
