#!/usr/bin/env python3
"""Warp the wax_servant turnaround sheet onto the model's own orthographic views.

    blender -b --python-exit-code 1 --python tools/blender_bake_from_sheet.py -- --views-only
    python tools/register_sheet_views.py            # needs opencv-python-headless and numpy
    blender -b --python-exit-code 1 --python tools/blender_bake_from_sheet.py -- --out raw.glb

Reads v_<view>.png (flat colour, 1200 px/m) and writes w_<view>.png, the sheet in the same frame with a
validity alpha, plus o_<view>.png to look at: the red line is the model's outline and must hug the drawing.
"""
import argparse
import os
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
SCRATCH = Path(os.environ.get("MANOR_SCRATCH", ROOT / ".scratch"))
BG = (180, 192, 196)  # sheet paper, BGR
VIEW_BOX = {"front": (30, 350), "side": (385, 530), "left": (385, 530), "back": (575, 900)}  # x range on the sheet
ROWS = (61, 702)
# inset: (box on the sheet), (box in the front view), rough placement of the 3x inset in the 2x view box; the warp does the rest
INSETS = {
    "head": ((961, 61, 1288, 398), (380, 90, 820, 680), [[1.073, 0.008, -79.7], [-0.008, 1.073, -4.0]]),
    "handr": ((962, 460, 1112, 701), (60, 1060, 250, 1400), [[0.957, -0.087, -25.0], [0.087, 0.957, -72.1]]),
    "handl": ((1135, 460, 1287, 701), (950, 1060, 1140, 1400), [[0.957, 0.087, -31.4], [-0.087, 0.957, -32.4]]),
}
MIN_IOU = 0.92


def figure_mask(im):
    lab = cv2.cvtColor(im, cv2.COLOR_BGR2LAB).astype(np.float32)
    bg = np.median(np.concatenate([lab[:, :6].reshape(-1, 3), lab[:, -6:].reshape(-1, 3)]), 0)
    m = (np.linalg.norm((lab - bg) * [0.7, 1.5, 1.5], axis=2) > 9).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((3, 3)))
    _, lab_i, st, _ = cv2.connectedComponentsWithStats(m)
    m = (lab_i == 1 + st[1:, 4].argmax()).astype(np.uint8)
    n, lab_i, st, _ = cv2.connectedComponentsWithStats(1 - m)
    for i in range(1, n):
        if st[i, 4] < 60:
            m[lab_i == i] = 1
    return m


def paper(im):
    """Paper left showing in an inset, such as the gaps between the fingers. Wax is as bright, but warmer."""
    lab = lambda a: cv2.cvtColor(a, cv2.COLOR_BGR2LAB).astype(np.float32)
    d = np.linalg.norm((lab(cv2.GaussianBlur(im, (0, 0), 2)) - lab(np.uint8([[BG]]))) * [0.7, 1.5, 1.5], axis=2)
    m = cv2.morphologyEx((d < 10).astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5)))
    n, lab_i, st, _ = cv2.connectedComponentsWithStats(m)
    m = np.isin(lab_i, [i for i in range(1, n) if st[i, 4] > 150]).astype(np.uint8)
    return cv2.dilate(m, np.ones((7, 7))) * 255


def flatten(g, m):
    """Even out lighting so the sheet and the model's own texture can be compared."""
    g, m = g.astype(np.float32), m.astype(np.float32)
    w = cv2.GaussianBlur(m, (0, 0), 40) + 1e-3
    d = (g - cv2.GaussianBlur(g * m, (0, 0), 40) / w) * m
    sd = np.sqrt(cv2.GaussianBlur(d * d, (0, 0), 40) / w) + 4
    return np.clip(150 + d / sd * 38, 60, 255) * m


def dis(finest, alpha):
    d = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    d.setFinestScale(finest)
    d.setPatchSize(16)
    d.setVariationalRefinementAlpha(alpha)
    return d


def warp(im, f, mode=cv2.INTER_CUBIC, border=0):
    yy, xx = np.mgrid[0:f.shape[0], 0:f.shape[1]].astype(np.float32)
    return cv2.remap(im, xx + f[:, :, 0], yy + f[:, :, 1], mode, borderValue=border)


def register_view(sheet, name, d):
    x0, x1 = VIEW_BOX[name]
    im = sheet[ROWS[0]:ROWS[1], x0:x1]
    m = figure_mask(im)
    if name == "left":  # the sheet draws one side only; mirror it for the other
        im, m = im[:, ::-1].copy(), m[:, ::-1].copy()
    ref = cv2.imread(str(d / f"v_{name}.png"), -1)
    rm = (ref[:, :, 3] > 127).astype(np.uint8)
    H, W = rm.shape
    (ay, ax), (by, bx) = np.where(m), np.where(rm)
    sx, sy = np.ptp(bx) / np.ptp(ax), np.ptp(by) / np.ptp(ay)
    A = np.float32([[sx, 0, bx.min() - ax.min() * sx], [0, sy, by.min() - ay.min() * sy]])
    big = cv2.warpAffine(im, A, (W, H), flags=cv2.INTER_LANCZOS4, borderValue=BG)
    bm = (cv2.warpAffine(m * 255, A, (W, H), flags=cv2.INTER_CUBIC) > 127).astype(np.uint8)
    g1 = flatten(cv2.cvtColor(ref[:, :, :3], cv2.COLOR_BGR2GRAY), rm)
    g2 = flatten(cv2.cvtColor(big, cv2.COLOR_BGR2GRAY), bm)
    small = lambda g: cv2.resize(cv2.GaussianBlur(g, (0, 0), 6), None, fx=0.25, fy=0.25).astype(np.uint8)
    # The front matches closely enough for a fine warp. The other views do not, and a fine warp swirls them.
    fine = name == "front"
    f = cv2.GaussianBlur(dis(0, 60).calc(small(g1), small(g2), None), (0, 0), 6 if fine else 14)
    f = cv2.resize(f, (W, H)) * 4
    if fine:
        f = dis(2, 40).calc(g1.astype(np.uint8), g2.astype(np.uint8), f.astype(np.float32))
    f = cv2.GaussianBlur(f, (0, 0), 7 if fine else 20)
    low = int(H * 0.47)  # below the waist, paper shows through the coat's vent and tears; no wax there to confuse it
    bm[low:][paper(big)[low:] > 0] = 0
    w, wm = warp(big, f, border=BG), warp(bm * 255, f, cv2.INTER_LINEAR)
    iou = ((wm > 127) & (rm > 0)).sum() / ((wm > 127) | (rm > 0)).sum()
    print(f"[VIEW] {name}: outline overlap {iou:.3f}")
    save(d, name, w, wm, ref[:, :, :3], rm * 255)
    return iou


def register_inset(sheet, name, d):
    (sx0, sy0, sx1, sy1), (x0, y0, x1, y1), start = INSETS[name]
    front, ref = cv2.imread(str(d / "w_front.png"), -1), cv2.imread(str(d / "v_front.png"), -1)
    t = cv2.resize(front[y0:y1, x0:x1, :3], None, fx=2, fy=2, interpolation=cv2.INTER_CUBIC)
    H, W = t.shape[:2]
    up = cv2.resize(sheet[sy0:sy1, sx0:sx1], None, fx=3, fy=3, interpolation=cv2.INTER_LANCZOS4)
    A = np.float32(start)
    b = cv2.warpAffine(up, A, (W, H), flags=cv2.INTER_CUBIC, borderValue=BG)
    v = cv2.warpAffine(255 - paper(up), A, (W, H))

    def norm(i):
        g = cv2.GaussianBlur(cv2.cvtColor(i, cv2.COLOR_BGR2GRAY), (0, 0), 2.5).astype(np.float32)
        d0 = g - cv2.GaussianBlur(g, (0, 0), 30)
        return np.clip(140 + d0 / (np.sqrt(cv2.GaussianBlur(d0 * d0, (0, 0), 30)) + 5) * 40, 0, 255).astype(np.uint8)

    f = cv2.GaussianBlur(dis(2, 40).calc(norm(t), norm(b), None), (0, 0), 10)
    crop = cv2.resize(ref[y0:y1, x0:x1], (W, H))
    save(d, name, warp(b, f), warp(v, f, cv2.INTER_LINEAR), crop[:, :, :3], crop[:, :, 3])
    print(f"[INSET] {name}: placed")


def save(d, name, w, alpha, ref, outline):
    cv2.imwrite(str(d / f"w_{name}.png"), np.dstack([w, alpha]))
    ov = w.copy()
    ov[cv2.dilate(cv2.Canny(outline, 50, 100), np.ones((3, 3))) > 0] = (0, 0, 255)
    cv2.imwrite(str(d / f"o_{name}.png"), np.hstack([ref, ov]))


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--sheet", default=ROOT / "sheets/08_wax_servant_enemy_turnaround.jpg")
    p.add_argument("--dir", type=Path, default=SCRATCH / "wax_servant_views")
    a = p.parse_args()
    sheet = cv2.imread(str(a.sheet))
    low = [n for n in VIEW_BOX if register_view(sheet, n, a.dir) < MIN_IOU]
    for n in INSETS:
        register_inset(sheet, n, a.dir)
    if low:
        raise SystemExit(f"[VIEW] outline overlap under {MIN_IOU}: {', '.join(low)}")
