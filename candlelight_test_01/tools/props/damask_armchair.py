"""Carved mahogany open-arm study armchair with ochre damask seat, back and arm pads.
Reference: sheet03.jpg OBJECT 04 (0.70 W x 0.70 D x 1.10 H, seat top z = 0.46)."""
import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from prop_kit import *

K = Kit('damask_armchair', seed=23)
M, D = 'mahogany', 'damask'


# -- helpers -------------------------------------------------------------------------------------------------------
def back_spine(t):
    """Centerline (y, z) of the slightly raked cartouche backrest (peaks around z = 1.10 with crest)."""
    z = 0.448 + 0.576 * t
    y = 0.215 + 0.095 * t + 0.013 * math.sin(t * math.pi)
    return y, z


def back_normal(t):
    eps = 0.01
    y0, z0 = back_spine(max(0.0, t - eps))
    y1, z1 = back_spine(min(1.0, t + eps))
    tang = Vector((0, y1 - y0, z1 - z0)).normalized()
    return Vector((0, -tang.z, tang.y)).normalized()


def back_curve_half(n=44):
    """Smooth continuous right-half Louis XV cartouche back curve in (x, z_local), z_local in [0, 0.590].
    One soft flowing Catmull-Rom curve from bottom upright through rounded shoulder to flat-tangent rounded crest."""
    ctrl = [
        (0.214, 0.000),
        (0.204, 0.145),
        (0.214, 0.295),
        (0.246, 0.425),
        (0.250, 0.488),
        (0.212, 0.540),
        (0.132, 0.574),
        (0.056, 0.587),
        (0.000, 0.590),
        (-0.056, 0.587),  # mirror ghost forces flat horizontal tangent at rounded top apex!
    ]
    pts = curve(ctrl, n + 6)
    out = [(float(p[0]), float(p[1])) for p in pts if p[0] > 0.002]
    out.append((0.0, 0.590))
    return out


HALF_BACK = back_curve_half(44)


def back_full_loop():
    """Closed smooth continuous loop of (x, z_local) sampled through 56 Catmull-Rom points."""
    ctrl_full = [
        (0.214, 0.000),
        (0.204, 0.145),
        (0.214, 0.295),
        (0.246, 0.425),
        (0.250, 0.488),
        (0.212, 0.540),
        (0.132, 0.574),
        (0.000, 0.590),
        (-0.132, 0.574),
        (-0.212, 0.540),
        (-0.250, 0.488),
        (-0.246, 0.425),
        (-0.214, 0.295),
        (-0.204, 0.145),
        (-0.214, 0.000),
    ]
    pts = curve(ctrl_full, 56)
    return [(float(p[0]), float(p[1])) for p in pts]


BACK_LOOP = back_full_loop()


def back_x_at_z(z_local):
    z_max = HALF_BACK[-1][1]
    z = max(0.0, min(z_max, z_local))
    for i in range(len(HALF_BACK) - 1):
        x0, z0 = HALF_BACK[i]
        x1, z1 = HALF_BACK[i + 1]
        if z0 <= z <= z1 + 1e-9:
            f = (z - z0) / max(1e-9, z1 - z0)
            return x0 + (x1 - x0) * f
    return 0.0


def back_pt_xz(x, z_local, off=0.0):
    t = max(0.0, min(1.0, z_local / 0.590))
    sy, _ = back_spine(t)
    cup = 0.022 * (min(1.0, abs(x) / 0.25) ** 2)
    n = back_normal(t)
    return Vector((x, sy - cup, 0.448 + z_local)) + n * off


def back_pt(u, t, off=0.0):
    zl = max(0.0, min(0.590, t * 0.590))
    return back_pt_xz(u * back_x_at_z(zl), zl, off)


def solid_apron_band(mat, top_pts, bot_pts, thick=0.028, share=None):
    """Thick solid scalloped mahogany apron band spanning top_pts down to bot_pts (zero slit gaps!)."""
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


def legs_and_apron():
    """Slender cabriole front legs, swept rear legs, and solid carved scalloped mahogany apron."""
    for s in (-1, 1):
        P_front = curve([
            (s * 0.282, -0.292, 0.016),
            (s * 0.270, -0.268, 0.058),
            (s * 0.260, -0.242, 0.146),
            (s * 0.282, -0.274, 0.256),
            (s * 0.298, -0.296, 0.326),
            (s * 0.284, -0.278, 0.386),
        ], 16)
        R_front = [
            (0.018, 0.020), (0.016, 0.018), (0.014, 0.015),
            (0.018, 0.020), (0.024, 0.026), (0.028, 0.030),
            (0.030, 0.032), (0.029, 0.031),
        ]
        R_i = []
        for i in range(16):
            k = (i / 15.0) * (len(R_front) - 1)
            j = min(int(k), len(R_front) - 2)
            fr = k - j
            R_i.append((R_front[j][0] * (1 - fr) + R_front[j + 1][0] * fr,
                        R_front[j][1] * (1 - fr) + R_front[j + 1][1] * fr))
        K.tube(M, P_front, R_i, segs=10, share='dfleg', side=(1, 0, 0), power=2.6, smooth=55)

        # Grounded scrolled French toe resting strictly on z = 0.000
        K.lathe(M, [(0.022, 0.0), (0.024, 0.008), (0.019, 0.017), (0.014, 0.022)],
                move(s * 0.284, -0.294, 0.0), segs=10, share='dffoot', smooth=55)

        # Acanthus knee leaf hugging flush along front face of cabriole leg (no sharp spike!)
        K.leaf(M, 0.084, 0.040, move(s * 0.298, -0.318, 0.340) @ rot(x=-78, z=-s * 30),
               curl=-0.10, lobes=3, thick=0.006, share='dknee')

        # Swept graceful rear cabriole leg resting strictly on z = 0.000
        P_back = curve([
            (s * 0.228, 0.330, 0.012),
            (s * 0.218, 0.296, 0.095),
            (s * 0.208, 0.252, 0.210),
            (s * 0.212, 0.222, 0.332),
            (s * 0.218, 0.215, 0.456),
        ], 12)
        R_back = [(0.016, 0.017)] * 3 + [(0.019, 0.021)] * 4 + [(0.023, 0.025)] * 5
        K.tube(M, P_back, R_back, segs=8, share='dbleg', side=(1, 0, 0), power=3.2, smooth=45)
        K.lathe(M, [(0.019, 0.0), (0.021, 0.008), (0.015, 0.016)],
                move(s * 0.228, 0.330, 0.0), segs=10, share='dbfoot', smooth=55)

    # Solid continuous bow-front scalloped mahogany apron extending cleanly inside front knees!
    f_hi = curve([
        (-0.298, -0.284, 0.388),
        (-0.150, -0.298, 0.386),
        (0.0,    -0.304, 0.386),
        (0.150,  -0.298, 0.386),
        (0.298,  -0.284, 0.388),
    ], 18)
    f_lo = curve([
        (-0.298, -0.284, 0.340),
        (-0.180, -0.294, 0.318),
        (-0.080, -0.300, 0.316),
        (0.0,    -0.304, 0.304),
        (0.080,  -0.300, 0.316),
        (0.180,  -0.294, 0.318),
        (0.298,  -0.284, 0.340),
    ], 18)
    solid_apron_band(M, f_hi, f_lo, thick=0.032)

    # Carved shell & C-scrolls on the solid front apron
    Ap = move(0.0, -0.316, 0.326) @ rot(x=90)
    K.shell(M, 0.036, Ap @ move(0, 0.002, 0.006), ribs=7, thick=0.012, spread=185)
    for s in (-1, 1):
        m = Ap @ Matrix.Scale(s, 4, (1, 0, 0))
        K.scroll(M, (0.030, 0.002), (0.118, 0.016), 1.20, 0.016, 0.009, m, 'daprS', flip=-1, segs=6, n=12)
        K.scroll(M, (0.116, 0.014), (0.196, 0.024), 1.10, 0.015, 0.008, m, 'daprS2', flip=1, segs=6, n=12)

    # Solid continuous side scalloped mahogany seat rails (zero gap!)
    for s in (-1, 1):
        s_hi = curve([
            (s * 0.294, -0.282, 0.388),
            (s * 0.268, -0.095, 0.386),
            (s * 0.244,  0.080, 0.386),
            (s * 0.222,  0.215, 0.388),
        ], 12)
        s_lo = curve([
            (s * 0.294, -0.282, 0.340),
            (s * 0.264, -0.095, 0.320),
            (s * 0.240,  0.080, 0.322),
            (s * 0.218,  0.215, 0.340),
        ], 12)
        solid_apron_band(M, s_hi, s_lo, thick=0.030, share='dsrail_band')

    # Solid raised rear rail hides seat cushion edge cleanly from behind
    K.box(M, (0.45, 0.034, 0.102), (0.0, 0.214, 0.380), bevel=0.006)
    K.box('dark', (0.40, 0.40, 0.012), (0.0, -0.026, 0.360), bevel=0.0)


def seat_cushion():
    """Bow-front ochre damask seat cushion rising cleanly to z = 0.46 inside the carved mahogany frame."""
    K.cushion(D, 0.56, 0.52, 0.072, move(0.0, -0.038, 0.382),
              crown=0.022, n=(16, 14), power=4.4, seat=0.008, taper=0.18)


def open_arms():
    """Open carved mahogany arms with whiplash S-curved supports, scrolled knuckles, and snug damask arm pads."""
    for s in (-1, 1):
        P_post = curve([
            (s * 0.266, -0.155, 0.376),
            (s * 0.284, -0.175, 0.435),
            (s * 0.296, -0.130, 0.518),
            (s * 0.304, -0.168, 0.602),
            (s * 0.312, -0.205, 0.654),
        ], 14)
        R_post = [(0.022, 0.024)] * 3 + [(0.016, 0.018)] * 7 + [(0.020, 0.022)] * 4
        K.tube(M, P_post, R_post, segs=8, share='darmpost', side=(1, 0, 0), power=2.5, smooth=55)

        P_arm = curve([
            (s * 0.232,  0.228, 0.688),
            (s * 0.278,  0.145, 0.674),
            (s * 0.314,  0.005, 0.660),
            (s * 0.322, -0.125, 0.662),
            (s * 0.316, -0.214, 0.656),
            (s * 0.308, -0.228, 0.630),
        ], 16)
        R_arm = [(0.019, 0.020)] * 4 + [(0.024, 0.020)] * 7 + [(0.026, 0.021)] * 3 + [(0.020, 0.018)] * 2
        K.tube(M, P_arm, R_arm, segs=8, share='darmrail', side=(1, 0, 0), power=2.5, smooth=55)

        # Compact curled volute knuckle hugging the scrolled arm end
        K.scroll(M, (0.0, 0.0), (0.018, -0.018), 1.25, 0.015, 0.009,
                 move(s * 0.312, -0.210, 0.648) @ rot(x=90, z=-90), 'darmscroll', flip=1, segs=6, n=12)

        # Padded ochre damask arm pad seated cleanly ON TOP of curved arm rail (zero clip)
        pad_M = move(s * 0.315, -0.032, 0.668) @ rot(y=s * 2, z=-s * 4)
        K.cushion(D, 0.054, 0.210, 0.026, pad_M, crown=0.013, n=(10, 12), power=2.8, share='darmpad')


def backrest():
    """Single smooth continuous K.tube mahogany cartouche frame + damask front/rear pads cut to exact same curve."""
    z_max = HALF_BACK[-1][1]
    nx, ny = 18, 22
    Pf, Wf = [], []
    Pb, Wb = [], []
    for iy in range(ny + 1):
        vf = iy / ny
        z_local = z_max * (1.0 - math.cos(vf * math.pi * 0.5)) if vf > 0.70 else z_max * (vf / 0.70 * (1.0 - math.cos(0.70 * math.pi * 0.5)))
        hw = max(0.012, back_x_at_z(z_local) * 0.975)
        row_f, row_b = [], []
        for ix in range(nx + 1):
            uf = -1.0 + 2.0 * ix / nx
            edge_u = 1.0 - abs(uf)
            edge_v = min(vf, 1.0 - vf) * 2.5
            rim = max(0.0, min(1.0, min(edge_u * 2.6, edge_v))) ** 0.55
            crown_f = 0.032 * rim * (0.85 + 0.15 * math.cos((vf - 0.45) * 2.5))
            pf = back_pt_xz(uf * hw, z_local, off=crown_f - 0.004)
            crown_b = 0.010 * rim
            pb = back_pt_xz(uf * hw, z_local, off=-0.022 - crown_b)
            row_f.append(pf)
            row_b.append(pb)
            Wf.append(0.70 * rim)
            Wb.append(0.25 * rim)
        Pf.append(row_f)
        Pb.append(row_b)
    K.grid(D, Pf, smooth=80, wear=Wf)
    K.grid(D, Pb, smooth=75, wear=Wb)

    # ONE single smooth continuous K.tube along 56 Catmull-Rom points (zero corners, zero facets!)
    f_pts, f_rad = [], []
    for x, zl in BACK_LOOP:
        t = max(0.0, min(1.0, zl / z_max))
        f_pts.append(back_pt_xz(x, max(0.0, zl), off=-0.008))
        swell = 1.0 + 0.16 * (t ** 1.6) + 0.14 * math.exp(-((abs(x) / 0.10) ** 2)) * (t > 0.85)
        f_rad.append((0.022 * swell, 0.026 * swell))
    f_pts.append(f_pts[0])
    f_rad.append(f_rad[0])
    K.tube(M, f_pts, f_rad, segs=10, side=(0, 1, 0), power=2.4, caps=False, smooth=65)

    # Lower horizontal back crossrail meeting rear legs cleanly
    p_bl = back_pt_xz(-0.212, 0.0, off=-0.010)
    p_br = back_pt_xz(0.212, 0.0, off=-0.010)
    K.tube(M, [p_bl, Vector((0, p_bl.y, p_bl.z)), p_br],
           [(0.024, 0.024)] * 3, segs=8, side=(0, 1, 0), power=2.6)

    # Carved mahogany crest sitting proudly atop the smooth rounded dome apex (peaks ~z = 1.10)
    apex = back_pt_xz(0.0, z_max, off=0.002)
    C = Matrix.Translation(apex + Vector((0, -0.004, 0.016))) @ rot(x=81)
    K.shell(M, 0.036, C @ move(0, 0.008, 0.008), ribs=7, thick=0.014, spread=195)
    K.leaf(M, 0.042, 0.030, C @ move(0, 0.012, 0.010), curl=0.12, lobes=3, thick=0.008)
    for s in (-1, 1):
        m = C @ Matrix.Scale(s, 4, (1, 0, 0))
        K.scroll(M, (0.024, 0.006), (0.094, -0.006), 1.25, 0.018, 0.010, m, 'dcrA', flip=-1, segs=6, n=12)
        K.scroll(M, (0.084, -0.014), (0.150, -0.040), 1.20, 0.016, 0.009, m, 'dcrB', flip=-1, segs=6, n=12)
        K.leaf(M, 0.048, 0.026, m @ move(0.068, 0.004, 0.006) @ rot(z=-72), 0.12, 3, 0.007, 'dcrLf')


# -- build ---------------------------------------------------------------------------------------------------------
legs_and_apron()
seat_cushion()
open_arms()
backrest()

K.finish(1024)
