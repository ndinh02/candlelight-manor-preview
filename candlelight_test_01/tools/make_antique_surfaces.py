#!/usr/bin/env python3
"""Tileable antique surfaces for the house's shared materials, from sheets/pbr_sources/antique/.

The point is the sheen: every roughness map really varies (hand polish, dull wax, smears, hair scratches), so candlelight breaks up
on the wood. A flat map times a bigger number only makes a surface evenly dull.
Writes textures/{albedo,normal,roughness,ao}/<name>* and the entries in textures/material_manifest.json.
Run: python3 tools/make_antique_surfaces.py
"""
import json
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC, TEX, N = ROOT / 'sheets' / 'pbr_sources' / 'antique', ROOT / 'textures', 1024
fx, fy = np.meshgrid(np.fft.fftfreq(N) * N, np.fft.fftfreq(N) * N)


def noise(seed, lo, hi, sx=1.0, sy=1.0, slope=1.0):
    """Tileable noise with `lo`..`hi` waves per tile, 0 mean, 1 deviation. sx, sy > 1 squeeze that axis' detail out."""
    f = np.hypot(fx * sx, fy * sy); w = np.where((f >= lo) & (f <= hi), 1 / np.maximum(f, 1) ** slope, 0)
    a = np.fft.ifft2(np.fft.fft2(np.random.default_rng(seed).standard_normal((N, N))) * w).real
    return (a - a.mean()) / a.std()


def blur(a, s):
    return np.fft.ifft2(np.fft.fft2(a, axes=(0, 1)) * np.exp(-2 * (np.pi * s / N) ** 2 * (fx ** 2 + fy ** 2))[(...,) + (None,) * (a.ndim - 2)], axes=(0, 1)).real


def step(a, lo, hi):
    t = np.clip((a - lo) / (hi - lo), 0, 1); return t * t * (3 - 2 * t)


def seamless(a, band=96):
    """Cross-fades the far edges into a shifted copy, so the picture repeats."""
    for ax in (0, 1):
        a = np.moveaxis(a, ax, 0); t = step(np.arange(band) / band, 0, 1)[:, None, None]; b = a[:band].copy(); e = a[-band:].copy()
        mid = (a[0] + a[-1]) / 2
        a = a.copy(); a[:band] = b + (mid - a[0]) * (1 - t); a[-band:] = e + (mid - e[-1]) * t
        a = np.moveaxis(a, 0, ax)
    return a


def write(name, rgb, height, rough, relief, notes, metres):
    rgb, relief = np.clip(rgb, 0, 1), relief * 2.6
    gx, gy = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / 2, (np.roll(height, -1, 0) - np.roll(height, 1, 0)) / 2
    n = np.dstack([-gx * relief, gy * relief, np.ones_like(gx)]); n /= np.linalg.norm(n, axis=2, keepdims=True)
    ao = np.clip(1 - 1.6 * np.maximum(0, blur(height, 7) - height), .35, 1)
    out = {'albedo': (f'{name}.jpg', rgb), 'normal': (f'{name}_normal.png', n * .5 + .5), 'roughness': (f'{name}_roughness.png', rough), 'ao': (f'{name}_ao.png', ao)}
    for kind, (f, a) in out.items():
        Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype('u1')).save(TEX / kind / f, **({'quality': 93} if f.endswith('jpg') else {'optimize': True}))
    p5, p95 = np.percentile(rough, (5, 95)); lin = (rgb ** 2.2).reshape(-1, 3).mean(0)
    print(f'{name}: roughness {rough.mean():.2f} (5% {p5:.2f}, 95% {p95:.2f}, deviation {rough.std():.3f}), mean colour {lin.round(3)}')
    return {'albedo_source_size': [N, N], 'pbr_map_size': [N, N], **{k: f'textures/{k}/{f}' for k, (f, _) in out.items()},
            'roughness_range': [round(float(p5), 2), round(float(p95), 2)], 'metallic': 0.0, 'ior': 1.5, 'tile_meters': [metres, metres], 'notes': notes}


def picture(src):
    return seamless(np.asarray(Image.open(SRC / f'{src}.jpg').convert('RGB').resize((N, N), Image.LANCZOS), float) / 255)


def wood(name, src, polished, dull, pores, seed, metres, notes):
    rgb = picture(src); lum = rgb @ (.3, .59, .11); fine = lum - blur(lum, 14); fine /= fine.std()
    smear = noise(seed, 1, 14, slope=1.3); hair = noise(seed + 1, 20, 400, sx=1, sy=22, slope=.2); wax = noise(seed + 2, 2, 30, slope=1.2)
    r = polished + (dull - polished) * np.clip(.42 + .24 * smear - .10 * fine + .16 * step(hair, 1.0, 2.2) + .22 * step(wax, .8, 2.0), 0, 1)
    rgb = rgb * (1 - .14 * step(wax, .4, 2.6))[..., None] * (1 + .10 * np.clip(smear, -1.5, 1.5))[..., None]
    return name, write(name, rgb, np.clip(fine, -3, 3) * .16 - .10 * step(hair, 1.4, 2.4), r, pores, notes, metres)


def leather(name, src, seed, metres, notes):
    rgb = picture(src); lum = rgb @ (.3, .59, .11); rubbed = step(blur(lum, 9), *np.percentile(blur(lum, 9), (45, 97)))
    grain = noise(seed, 90, 260, slope=.3); crease = np.abs(noise(seed + 1, 4, 60, slope=1.1)); fold = 1 - step(crease, 0, .10)
    r = np.clip(.52 - .22 * rubbed + .05 * noise(seed + 2, 2, 20) + .16 * fold + .015 * grain, .2, .85)
    return name, write(name, rgb * (1 - .35 * fold)[..., None], .10 * grain - .55 * blur(fold, 1.2) + .3 * noise(seed + 3, 3, 14), r, 1.6, notes, metres)


def stone(name, seed, metres, notes):
    """One carved piece of limestone: no joints. Tool-worn, pitted, sooty in the hollows."""
    lump, grain = noise(seed, 2, 40, slope=1.2), noise(seed + 1, 60, 400, slope=.4); pit = step(noise(seed + 2, 14, 90, slope=.6), 1.9, 2.7)
    soot = step(noise(seed + 3, 1, 24, slope=1.3), .2, 2.0); bed = noise(seed + 4, 2, 120, sx=14, sy=1, slope=.8)
    base = np.array([.735, .690, .610]) * (1 + .055 * lump + .030 * grain + .030 * bed)[..., None]
    rgb = base * (1 - .15 * soot)[..., None] * (1 - .35 * pit)[..., None] * np.array([1, 1, 1]) + soot[..., None] * np.array([.020, .010, 0])
    return name, write(name, rgb, .30 * lump + .09 * grain - .9 * blur(pit, 1.0), np.clip(.80 + .05 * lump + .08 * soot + .02 * grain, .5, 1), 1.5, notes, metres)


if __name__ == '__main__':
    made = [
        wood('antique_mahogany', 'mahogany_old', .20, .62, 1.3, 11, 1.0, 'Old waxed mahogany, grain upright. Polish wears through to dull wax.'),
        wood('antique_oak', 'oak_old', .34, .84, 2.4, 23, 1.2, 'Quarter-sawn oak, smoke-dark, waxed where hands go. Grain upright.'),
        leather('antique_hide', 'leather_oxblood', 37, .8, 'Old oxblood hide, no buttons; rubbed patches shine, creases are dull.'),
        leather('desk_hide', 'leather_green', 41, .9, 'Green desk leather, scuffed.'),
        stone('carved_stone', 53, .9, 'Limestone without joints, for anything carved from one block.'),
    ]
    f = TEX / 'material_manifest.json'; m = json.loads(f.read_text()); m['materials'].update(dict(made)); f.write_text(json.dumps(m, indent=2) + '\n')
