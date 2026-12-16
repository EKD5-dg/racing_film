#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
COAST — a procedural, code-generated coastal racing shot.

Bright golden-hour sky with billowing cumulus, a sea horizon with sun glitter
and a cable-stayed bridge, orange-striped guardrails, palm-covered green hills,
a red hypercar, AI traffic ahead, and a HUD. Everything is synthesized.
"""

import argparse
import math
import os
import shutil
import subprocess
import time
import wave

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

from scene import (
    smoothstep, value_noise, fbm, value_noise_1d, fbm_1d, chaikin,
    erode, dilate, gaussian_blur, resize_arr, make_mips, bilinear,
    sample_mips_fast, make_glow_stamp, ffmpeg_exe, mux, reverb, fft_band,
)
from car_hyper_v2 import build_car_sprite

# --------------------------------------------------------------------------
BASE_W, BASE_H = 1920, 1080
FPS = 24
DURATION = 12.0
W, H, RES = BASE_W, BASE_H, 1.0
SS = 2.0

HY_FRAC = 0.385
HORIZON = None
HCAM = 2.50
FOCAL = 1500.0
CAR_Z = 8.6
CAR_W_M = 2.30
SUN_FRAC = 0.130
SUN_UP = 0.152

PALM_FONT = None

# --------------------------------------------------------------------------
def make_road_texture(seed=11):
    TW, TH = 1024, 2048
    MX, MV = 24.0, 48.0
    xs = ((np.arange(TW) + 0.5) / TW * MX - MX / 2).astype(np.float32)
    vs = ((np.arange(TH) + 0.5) / TH * MV).astype(np.float32)
    X = xs[None, :]
    V = vs[:, None]
    rng = np.random.default_rng(seed)
    f1 = fbm(TH, TW, 6, 8, 8, seed + 1)
    f2 = fbm(TH, TW, 5, 48, 48, seed + 2)
    patch = fbm(TH, TW, 4, 3, 3, seed + 7)
    speck = rng.random((TH, TW)).astype(np.float32)

    base = 0.150 + 0.040 * (f1 - 0.5) + 0.022 * (f2 - 0.5) + (speck - 0.5) * 0.030
    base *= (0.82 + 0.36 * patch)
    for c in (-4.6, -2.8, -1.0, 1.0, 2.8, 4.6):
        base -= 0.030 * np.exp(-((xs - c) / 0.34) ** 2)[None, :]
    col = base[..., None] * np.array([1.00, 0.985, 1.02], np.float32)
    au = np.abs(X)

    def band(u0, w, aa=0.012):
        return np.clip((w / 2 - np.abs(X - u0)) / aa, 0, 1)

    wear = 0.70 + 0.30 * f2
    dash = smoothstep(0.0, 0.04, np.mod(V, 12.0)) * (1 - smoothstep(6.96, 7.0, np.mod(V, 12.0)))
    m_dash = (band(-1.8, 0.16) + band(1.8, 0.16)) * dash * wear
    m_edge = (band(-5.40, 0.17) + band(5.40, 0.17)) * wear
    paint = np.array([0.84, 0.85, 0.83], np.float32)
    col = col * (1 - m_dash[..., None]) + paint * m_dash[..., None]
    col = col * (1 - m_edge[..., None]) + paint * m_edge[..., None]

    shoulder = (0.19 + 0.06 * (f1 - 0.5))[..., None] * np.array([1.0, 0.98, 0.94], np.float32)
    sh = smoothstep(5.55, 5.72, au)
    col = col * (1 - sh[..., None]) + shoulder * sh[..., None]

    gravel = (0.30 + 0.08 * (f1 - 0.5))[..., None] * np.array([1.0, 0.95, 0.82], np.float32)
    gv = smoothstep(6.02, 6.16, au)
    col = col * (1 - gv[..., None]) + gravel * gv[..., None]

    grass = (0.24 + 0.10 * (f1 - 0.5) + 0.05 * (f2 - 0.5))[..., None] * np.array(
        [0.58, 0.85, 0.30], np.float32
    )
    gr = smoothstep(6.28, 6.55, au)
    col = col * (1 - gr[..., None]) + grass * gr[..., None]
    # dry patches in the grass
    dry = (patch > 0.62).astype(np.float32) * gr * 0.35
    col = col * (1 - dry[..., None]) + np.array([0.48, 0.46, 0.22], np.float32) * dry[..., None]

    # tar seams and fine grit
    for _ in range(10):
        v0 = rng.uniform(0, MV)
        m = np.clip((0.03 - np.abs(V - v0)) / 0.01, 0, 1) * (au < 5.5)
        col *= (1 - 0.20 * m)[..., None]
    stones = (speck > 0.997) & (au > 6.0)
    col[stones] = np.array([0.52, 0.48, 0.36], np.float32)

    return (np.clip(col, 0, 1) * 255).astype(np.uint8)


def make_grass_texture(seed=21):
    TW = TH = 512
    f1 = fbm(TH, TW, 6, 6, 6, seed + 1)
    f2 = fbm(TH, TW, 4, 30, 30, seed + 2)
    rng = np.random.default_rng(seed)
    speck = rng.random((TH, TW)).astype(np.float32)
    base = 0.30 + 0.14 * (f1 - 0.5) + 0.08 * (f2 - 0.5)
    col = base[..., None] * np.array([0.55, 0.80, 0.28], np.float32)
    col *= (0.85 + 0.30 * fbm(TH, TW, 3, 2, 2, seed + 3))[..., None]
    dry = speck > 0.985
    col[dry] = np.array([0.55, 0.50, 0.22], np.float32)
    return (np.clip(col, 0, 1) * 255).astype(np.uint8)


def make_sea_texture(seed=31):
    TW = TH = 512
    f1 = fbm(TH, TW, 6, 3, 18, seed + 1)   # horizontal streaks
    f2 = fbm(TH, TW, 4, 26, 26, seed + 2)
    rng = np.random.default_rng(seed)
    speck = rng.random((TH, TW)).astype(np.float32)
    base = 0.55 + 0.30 * (f1 - 0.5) + 0.12 * (f2 - 0.5) + (speck - 0.5) * 0.10
    col = np.zeros((TH, TW, 3), np.float32)
    col[..., 0] = 0.06 + 0.05 * base
    col[..., 1] = 0.20 + 0.12 * base
    col[..., 2] = 0.30 + 0.14 * base
    # whitecap glints
    glint = np.clip((base - 0.68) / 0.12, 0, 1) ** 2
    col += glint[..., None] * np.array([0.55, 0.65, 0.70], np.float32)
    return (np.clip(col, 0, 1) * 255).astype(np.uint8)


# --------------------------------------------------------------------------
# palms
# --------------------------------------------------------------------------
def build_palm_sprite(seed=1):
    CW, CH = 600, 900
    rng = np.random.default_rng(seed)
    crown_x = 300 + rng.uniform(-20, 20)
    crown_y = 235 + rng.uniform(-15, 15)
    lean = rng.uniform(-50, 50)

    trunk_pts = []
    for t in np.linspace(0, 1, 20):
        x = 300 + lean * (t ** 1.7) - (300 - crown_x) * t * 0.2
        y = 890 - (890 - crown_y) * t
        trunk_pts.append((x, y))
    left = [(x - (26 - 15 * (y - 235) / 655), y) for x, y in trunk_pts]
    right = [(x + (26 - 15 * (y - 235) / 655), y) for x, y in reversed(trunk_pts)]

    im = Image.new("RGBA", (CW, CH), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.polygon(left + right, fill=(62, 48, 30, 255))
    # trunk light edge + rings
    for i in range(1, 18):
        t = i / 18.0
        x = 300 + lean * (t ** 1.7) - (300 - crown_x) * t * 0.2
        y = 890 - (890 - crown_y) * t
        d.line((x - 14, y, x + 14, y), fill=(94, 74, 44, 255), width=2)
    d.polygon(left + [(x + 5, y) for x, y in trunk_pts], fill=(108, 82, 46, 255))

    # fronds
    nf = 13
    for f in range(nf):
        ang = -math.pi * (0.02 + 0.96 * (f + rng.uniform(-0.22, 0.22)) / (nf - 1))
        length = rng.uniform(170, 265)
        drop = rng.uniform(55, 150)
        dirx = math.cos(ang)
        diry = math.sin(ang)
        p0 = np.array([crown_x, crown_y], np.float32)
        p1 = p0 + np.array([dirx * length * 0.55, diry * length * 0.55 - 18], np.float32)
        p2 = p0 + np.array([dirx * length, diry * length + drop], np.float32)
        pts = []
        for s in np.linspace(0, 1, 12):
            p = (1 - s) ** 2 * p0 + 2 * (1 - s) * s * p1 + s * s * p2
            pts.append(p)
        for i in range(len(pts) - 1):
            a = pts[i]
            b = pts[i + 1]
            dx = b[0] - a[0]
            dy = b[1] - a[1]
            ln = math.hypot(dx, dy) + 1e-6
            nx = -dy / ln
            ny = dx / ln
            s = i / (len(pts) - 1)
            leaf_len = 48 * (1 - 0.68 * s)
            tdirx = dx / ln
            tdiry = dy / ln
            for side in (-1, 1):
                ax = a[0] + nx * side * leaf_len * 0.55 + tdirx * 8
                ay = a[1] + ny * side * leaf_len * 0.55 + tdiry * 8
                bx = a[0] + tdirx * 18
                by = a[1] + tdiry * 18
                lit = 0.5 + 0.5 * (1 - side) * 0.5 + 0.2 * (1 - s)
                g = (0.16 + 0.26 * lit, 0.34 + 0.30 * lit, 0.10 + 0.12 * lit)
                d.polygon([(a[0], a[1]), (ax, ay), (bx, by)],
                          fill=(int(g[0] * 255), int(g[1] * 255), int(g[2] * 255), 255))
        # spine
        d.line([(p[0], p[1]) for p in pts], fill=(90, 108, 46, 255), width=4)
    # crown + coconuts
    d.ellipse((crown_x - 22, crown_y - 18, crown_x + 22, crown_y + 20), fill=(48, 54, 24, 255))
    for k in range(3):
        d.ellipse((crown_x - 18 + k * 14, crown_y + 4, crown_x - 4 + k * 14, crown_y + 20),
                  fill=(70, 52, 30, 255))
    return im


# --------------------------------------------------------------------------
# sky / clouds
# --------------------------------------------------------------------------
def build_cloud_layer(P, seed=41):
    Wc, Hc = 1600, 900
    xv = ((np.arange(Wc) + 0.5) / Wc).astype(np.float32)
    yv = ((np.arange(Hc) + 0.5) / Hc).astype(np.float32)
    Y, X = np.meshgrid(yv, xv, indexing="ij")
    hyf = P["horizon_frac"]
    q = np.clip((hyf - Y) / hyf, 0, 1.3)

    n1 = fbm(Hc, Wc, 7, 6, 4, seed, 0.56)
    n2 = fbm(Hc, Wc, 5, 24, 14, seed + 1, 0.52)
    warp = fbm(Hc, Wc, 4, 3, 2, seed + 2, 0.5) - 0.5
    wx = np.mod(X + warp * 0.075, 1.0)
    wy = np.mod(Y + warp * 0.045, 1.0)
    d1 = bilinear(n1, wx, wy)
    d2 = bilinear(n2, wx, wy)
    billow = 1.0 - np.abs(2.0 * d2 - 1.0)
    dens = 0.62 * d1 + 0.38 * billow

    band = smoothstep(0.005, 0.055, q) * (1 - smoothstep(0.48, 0.80, q))
    tower = smoothstep(0.20, 0.55, q) * (1 - smoothstep(0.70, 1.0, q)) * 0.55
    alpha = smoothstep(0.495, 0.620, dens) * (band + tower)
    alpha = np.clip(alpha, 0, 0.98)

    soft = gaussian_blur(dens, 5)
    gy, gx = np.gradient(soft)
    nx = -gx * 55.0
    ny = -gy * 55.0
    nz = np.ones_like(nx)
    norm = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
    nx /= norm
    ny /= norm
    nz /= norm

    # normalized light direction (screen space) from cloud to sun
    lx = (P["sun_frac"] - X)
    ly = ((P["sun_y"] / H) - Y)
    ln = np.sqrt(lx * lx + ly * ly) + 1e-6
    lx /= ln
    ly /= ln
    lam = np.clip(nx * lx + ny * ly + nz * 0.55, 0, 1)
    lam = 0.25 + 0.75 * lam

    sunpx = P["sun_frac"]
    sunpy = P["sun_y"] / H
    sunprox = np.exp(-(((X - sunpx) / 0.34) ** 2 + ((Y - sunpy) / 0.40) ** 2))

    shade = np.clip(0.45 + 0.90 * lam, 0, 1.35)
    shadow = np.array([0.36, 0.43, 0.55], np.float32)
    lit = np.array([1.00, 0.98, 0.94], np.float32)
    warm = np.array([1.00, 0.80, 0.52], np.float32)
    col = shadow[None, None, :] * (1 - shade[..., None]) + lit[None, None, :] * shade[..., None]
    col += warm[None, None, :] * (sunprox * 0.42)[..., None] * np.clip(0.4 + lam, 0, 1)[..., None]
    # slightly darker bottoms
    bot = np.clip((Y - 0.30) / 0.28, 0, 1)
    col *= (1 - 0.16 * bot)[..., None]
    # bright silver rim
    rim = np.clip((dens - gaussian_blur(dens, 3)) * 6.0, 0, 1)
    col += np.array([1.0, 0.95, 0.82], np.float32)[None, None, :] * (rim * 0.55)[..., None]

    # high cirrus
    cir = fbm(Hc, Wc, 5, 3, 40, seed + 9, 0.5)
    cband = smoothstep(0.38, 0.62, q) * (1 - smoothstep(0.9, 1.0, q))
    calpha = smoothstep(0.58, 0.70, cir) * cband * 0.22
    col = col * (1 - calpha[..., None]) + np.array([1.0, 0.94, 0.86], np.float32) * calpha[..., None]
    alpha = np.clip(alpha + calpha * 0.6, 0, 0.98)

    rgb8 = np.zeros((Hc, Wc, 4), np.uint8)
    rgb8[..., :3] = np.clip(col * 255, 0, 255).astype(np.uint8)
    rgb8[..., 3] = np.clip(alpha * 255, 0, 255).astype(np.uint8)
    return Image.fromarray(rgb8, "RGBA").resize((W, H), Image.Resampling.BICUBIC)


# --------------------------------------------------------------------------
# background: bridge, islands, distant ranges
# --------------------------------------------------------------------------
def build_background_layer(P):
    s = 1.0
    Wb, Hb = int(W * s), int(H * s)
    im = Image.new("RGBA", (Wb, Hb), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    hy = P["hy"] * s

    # distant blue ranges (left/center)
    rng = np.random.default_rng(77)
    n = 60
    pts = [(0, Hb)]
    for i in range(n + 1):
        x = i / n * Wb * 0.58
        h = (18 + 46 * (0.5 + 0.5 * math.sin(i * 0.31 + 1.2)) + 20 * rng.random()) * s
        pts.append((x, hy - h))
    pts.append((Wb * 0.60, Hb))
    d.polygon(pts, fill=(116, 136, 150, 190))

    # islands
    for cx, w, h in ((0.055, 0.055, 0.045), (0.105, 0.035, 0.03), (0.16, 0.03, 0.022)):
        x0 = cx * Wb
        ww = w * Wb
        hh = h * Hb
        d.polygon([(x0 - ww, hy + 2 * s), (x0 - ww * 0.4, hy - hh * 0.7),
                   (x0, hy - hh), (x0 + ww * 0.5, hy - hh * 0.5),
                   (x0 + ww, hy + 2 * s)], fill=(44, 68, 46, 235))

    # cable-stayed bridge (left)
    deck_y = hy - 6 * s
    bx0, bx1 = 0.03 * Wb, 0.43 * Wb
    d.line((bx0, deck_y, bx1, deck_y - 8 * s), fill=(196, 200, 200, 225), width=max(2, int(3 * s)))
    for px in (0.22, 0.31):
        x = px * Wb
        top = hy - 95 * s
        d.line((x, deck_y, x, top), fill=(214, 214, 208, 235), width=max(2, int(4 * s)))
        d.line((x - 36 * s, top + 18 * s, x + 36 * s, top + 18 * s),
               fill=(210, 212, 208, 220), width=max(1, int(2 * s)))
        # fan cables
        for k in range(7):
            t = k / 6.0
            dx = (t - 0.5) * 160 * s
            d.line((x, top + 22 * s, x + dx, deck_y), fill=(225, 225, 218, 150),
                   width=max(1, int(1 * s)))
        for k in range(5):
            t = k / 4.0
            dx = (t - 0.5) * 240 * s
            d.line((x + 40 * s, top + 18 * s, x + dx, deck_y), fill=(220, 220, 212, 130),
                   width=max(1, int(1 * s)))
    # bridge deck piers
    for px in (0.10, 0.18, 0.27, 0.36):
        x = px * Wb
        d.line((x, deck_y, x, hy + 6 * s), fill=(150, 152, 148, 200), width=max(1, int(2 * s)))
    # distant trees on far coast
    for i in range(90):
        x = rng.uniform(0.34, 0.62) * Wb
        h = rng.uniform(8, 22) * s
        d.ellipse((x - 6 * s, hy - h, x + 6 * s, hy - h * 0.2), fill=(46, 70, 44, 160))

    return np.asarray(im, np.float32) / 255.0, s


# --------------------------------------------------------------------------
# right hills with palms
# --------------------------------------------------------------------------
def build_hill_layer(P, A):
    s = 1.5
    Wb, Hb = int(W * s), int(H * s)
    hy = P["hy"] * s
    yy = np.arange(Hb, dtype=np.float32)[:, None] / s
    xx = np.arange(Wb, dtype=np.float32)[None, :] / s
    Y = np.repeat(yy, Wb, axis=1)
    X = np.repeat(xx, Hb, axis=0)

    # road-side edge per row (world u = +8.2)
    zr = np.where(Y > hy, P["hcam"] * P["f"] / np.maximum(Y - hy, 0.5), 1e6)
    xc = np.zeros_like(zr)
    amp = -2.0
    s1 = np.clip((zr - 26.0) / 84.0, 0, 1)
    s1 = s1 * s1 * (3 - 2 * s1)
    amp2 = -4.0
    s2 = np.clip((zr - 90.0) / 170.0, 0, 1)
    s2 = s2 * s2 * (3 - 2 * s2)
    xc = amp * (s1 ** 1.15) + amp2 * (s2 ** 1.5)
    edge = W / 2 + P["f"] * (xc + 8.2 - P["cam_u"]) / np.maximum(zr, 0.2)
    edge = np.where(Y > P["hy"], edge, P["cx"] + 0.005 * W)

    x0 = 0.50 * W
    t = np.clip((X - x0) / max(W - x0, 1.0), 0, 1)
    hyP = P["hy"]
    # 1D noise for the skyline
    nline = value_noise_1d(4096, 20, 123)
    idx = np.clip((X[0] / max(W, 1) * 4095).astype(np.int32), 0, 4095)
    top = hyP - (0.015 * H + 0.285 * H * (t ** 0.72) + 0.022 * H * (nline[idx] - 0.5))
    # above horizon: left boundary near the vanishing point
    top = np.where(X < x0, hyP, top)
    mask = (X > edge) & (Y < top + 2)

    fA = fbm(Hb, Wb, 6, 4, 4, 501, 0.55)
    fB = fbm(Hb, Wb, 5, 26, 20, 502, 0.5)
    grain = value_noise(Hb, Wb, 420, 300, 503)
    shade = np.clip(0.85 - 0.35 * t + 0.35 * (fA - 0.5) + 0.15 * (fB - 0.5), 0, 1.25)
    # sunlit from upper-left
    lit = np.clip(0.55 + 0.55 * shade, 0, 1.4)
    dark = np.array([0.20, 0.26, 0.10], np.float32)
    light = np.array([0.46, 0.50, 0.19], np.float32)
    col = dark[None, None, :] * (1 - lit[..., None]) + light[None, None, :] * lit[..., None]
    # tree clumps
    clumps = smoothstep(0.60, 0.68, fB)
    col = col * (1 - 0.55 * clumps[..., None]) + np.array([0.09, 0.16, 0.06], np.float32) * 0.55 * clumps[..., None]
    # bright grass streaks
    col += np.array([0.10, 0.12, 0.04], np.float32) * (np.clip(grain - 0.55, 0, 1)[..., None])
    # haze near horizon
    haze = np.clip(1 - (hyP - Y) / (0.12 * H), 0, 1)[..., None]
    col = col * (1 - 0.35 * haze) + np.array([0.85, 0.77, 0.62], np.float32) * 0.35 * haze

    rgba = np.zeros((Hb, Wb, 4), np.float32)
    rgba[..., :3] = np.clip(col, 0, 1)
    rgba[..., 3] = mask.astype(np.float32)
    layer = Image.fromarray((rgba * 255).astype(np.uint8), "RGBA")

    # palm sprites on the hillside
    palms = A["palms"]
    palm_places = [
        (0.985, 0.53, 0.50, 0), (0.925, 0.50, 0.44, 1), (0.865, 0.47, 0.34, 2),
        (0.815, 0.485, 0.29, 3), (0.775, 0.455, 0.24, 0), (0.735, 0.445, 0.20, 1),
        (0.705, 0.435, 0.16, 2), (0.675, 0.425, 0.13, 3), (0.955, 0.445, 0.26, 2),
        (0.885, 0.42, 0.18, 1),
    ]
    for fx, fy, fh, pi in palm_places:
        px = fx * Wb
        py = fy * Hb
        ph = fh * Hb
        sp = palms[pi]
        pw = int(sp.width * ph / sp.height)
        sp = sp.resize((max(4, pw), max(4, int(ph))), Image.Resampling.LANCZOS)
        layer.alpha_composite(sp, (int(px - pw / 2), int(py - ph)))

    # a few low bushes on the hill
    rng = np.random.default_rng(504)
    d = ImageDraw.Draw(layer)
    for i in range(80):
        bx = rng.uniform(0.62, 1.0) * Wb
        by = rng.uniform(0.45, 0.62) * Hb
        rr = rng.uniform(5, 16) * s
        d.ellipse((bx - rr, by - rr * 0.7, bx + rr, by + rr * 0.4), fill=(38, 60, 28, 235))

    return layer


# --------------------------------------------------------------------------
# sky
# --------------------------------------------------------------------------
def sky_base(P):
    W2, H2 = max(2, W // 2), max(2, H // 2)
    RES2 = RES * 0.5
    hy2 = P["hy"] * H2 / H
    ys = (np.arange(H2, dtype=np.float32) + 0.5)[:, None]
    xs = (np.arange(W2, dtype=np.float32) + 0.5)[None, :]
    q = np.clip((hy2 - ys) / max(hy2, 1.0), 0, 1)

    stops = [
        (0.00, (1.00, 0.86, 0.63)),
        (0.06, (0.97, 0.80, 0.60)),
        (0.16, (0.66, 0.75, 0.82)),
        (0.34, (0.34, 0.60, 0.86)),
        (0.62, (0.15, 0.38, 0.72)),
        (1.00, (0.05, 0.17, 0.42)),
    ]
    ps = np.array([s[0] for s in stops], np.float32)
    cs = np.array([s[1] for s in stops], np.float32)
    base = np.empty((H2, 1, 3), np.float32)
    for k in range(3):
        base[:, 0, k] = np.interp(q[:, 0], ps, cs[:, k])

    sunx = P["sun_x"] * W2 / W
    suny = P["sun_y"] * H2 / H
    prox = np.exp(-((xs - sunx) / (0.36 * W2)) ** 2) * np.exp(-q / 0.16)
    base = base * (1 - 0.45 * prox[..., None]) + np.array([1.0, 0.72, 0.42], np.float32) * (0.45 * prox[..., None])

    dx = xs - sunx
    dy = ys - suny
    r2 = dx * dx + dy * dy
    core = np.exp(-r2 / (2 * (15 * RES2) ** 2))
    halo = np.exp(-r2 / (2 * (85 * RES2) ** 2))
    wide = np.exp(-r2 / (2 * (340 * RES2) ** 2))
    base += core[..., None] * np.array([3.4, 2.9, 2.1], np.float32)
    base += halo[..., None] * np.array([1.0, 0.62, 0.30], np.float32) * 0.85
    base += wide[..., None] * np.array([0.8, 0.42, 0.18], np.float32) * 0.55

    base = resize_arr(np.clip(base * 0.25, 0, 1), (W, H)) * 4.0

    # atmosphere haze near the horizon
    haze = np.exp(-np.clip((P["hy"] - np.arange(H, dtype=np.float32)[:, None]), 0, None) / (26 * RES + 2))
    base = base * (1 - 0.35 * haze[..., None]) + np.array([0.96, 0.84, 0.66], np.float32) * 0.35 * haze[..., None]
    return base


def render_sky(P, S):
    base = sky_base(P)
    clouds = S["clouds"]
    ca = clouds[..., 3:4]
    base = base * (1 - ca) + clouds[..., :3] * ca
    bg = S["background"]
    ba = bg[..., 3:4]
    base = base * (1 - ba) + bg[..., :3] * ba
    return np.clip(base, 0, 2.2)


# --------------------------------------------------------------------------
# ground / sea
# --------------------------------------------------------------------------
def road_curve(z):
    z = np.asarray(z, np.float32)
    s1 = np.clip((z - 30.0) / 100.0, 0, 1); s1 = s1 * s1 * (3 - 2 * s1)
    s2 = np.clip((z - 120.0) / 200.0, 0, 1); s2 = s2 * s2 * (3 - 2 * s2)
    return (-2.0 * (s1 ** 1.2) - 4.0 * (s2 ** 1.5)).astype(np.float32)


def render_ground(img, P, A, fc):
    hy = P["hy"]
    y0 = max(0, int(math.ceil(hy)))
    if y0 >= H:
        return img
    ys = (np.arange(y0, H, dtype=np.float32) + 0.5)
    d = ys - hy
    zr = np.minimum(P["hcam"] * P["f"] / d, 1400.0).astype(np.float32)
    xs = (np.arange(W, dtype=np.float32) + 0.5)
    u = (xs[None, :] - P["cx"]) * zr[:, None] / P["f"] + P["cam_u"] - road_curve(zr)[:, None]
    v = zr + P["travel"]

    au = np.abs(u)
    s = (u + 12.0) / 24.0
    t = np.mod(v, 48.0) / 48.0
    dzdy = zr * zr / (P["hcam"] * P["f"])
    lvl = np.log2(np.maximum(dzdy * (2048.0 / 48.0), 1.0))
    road = sample_mips_fast(A["road_mips"], s, t, lvl)

    gx = np.mod(u, 12.0) / 12.0
    gy = np.mod(v, 12.0) / 12.0
    grass = sample_mips_fast(A["grass_mips"], gx, gy, np.log2(np.maximum(dzdy * (512 / 12.0), 1.0)))

    vg = smoothstep(11.0, 12.0, au)[..., None]
    land = road * (1 - vg) + grass * vg
    col = land * 1.06

    # ---- sea (left of the coast) ----
    zs = (P["hcam"] + 1.55) * P["f"] / np.maximum(d, 1.0)
    us = (xs[None, :] - P["cx"]) * zs[:, None] / P["f"] + P["cam_u"] - road_curve(zs)[:, None]
    sx = np.mod(us, 16.0) / 16.0
    sy = np.mod(zs + P["travel"], 16.0) / 16.0
    sea = sample_mips_fast(A["sea_mips"], sx, sy, np.log2(np.maximum(dzdy * (512 / 16.0), 1.0)))
    # sea reflection gradient
    qsea = np.clip((hy + 0.5 - ys) / max(hy, 1.0), 0, 1)[:, None]
    sea_col = np.array([0.03, 0.16, 0.26], np.float32)[None, None, :] * (1 - qsea[..., None] * 0.5)
    sea_col += np.array([0.18, 0.34, 0.46], np.float32)[None, None, :] * (0.55 - 0.25 * qsea[..., None])
    sea_col = sea_col * (0.65 + 0.7 * sea)

    # sun glitter
    tan_sun = (P["sun_x"] - P["cx"]) / P["f"]
    usun = tan_sun * zs
    sig = (0.8 + 0.05 * zs)[:, None]
    spec = np.exp(-((us - usun[:, None]) / sig) ** 2)
    fres = smoothstep(4.0, 220.0, zs)[:, None]
    glint = np.clip(sea.mean(-1) * 1.4 - 0.25, 0, 1) ** 2
    spec = spec * fres * glint
    sea_col += np.array([1.0, 0.78, 0.42], np.float32)[None, None, :] * spec[..., None] * 2.4
    # broad sun path
    broad = np.exp(-((us - usun[:, None]) / (sig * 4.0)) ** 2) * fres
    sea_col += np.array([0.9, 0.55, 0.24], np.float32)[None, None, :] * broad[..., None] * 0.55

    sea_mask = (us < -8.2)[..., None]
    coast = np.exp(-((us + 8.2) / 0.55) ** 2)[..., None]
    foam = np.clip(sea.mean(-1)[..., None] * 1.2 - 0.35, 0, 1)
    sea_col = sea_col * (1 - 0.55 * coast) + np.array([0.75, 0.80, 0.78], np.float32)[None, None, :] * (0.55 * coast * (0.4 + foam))
    col = np.where(sea_mask, sea_col, col)

    # atmospheric haze
    fog = 1 - np.exp(-((zr / 420.0) ** 1.5))
    fog = np.clip(fog, 0, 0.9)
    fcg = fc * 0.92
    col = col * (1 - fog[:, None, None]) + fcg[None, :, :] * fog[:, None, None]

    # soften the horizon slightly
    band = np.clip(1 - (ys - hy) / (12.0 * RES + 2), 0, 1)[:, None, None]
    band = band * band * (3 - 2 * band)
    col = col * (1 - 0.5 * band) + fc[None, :, :] * (0.5 * band)

    img[y0:, :, :] = np.clip(col, 0, 1)
    return img


def horizon_color(P):
    x = np.arange(W, dtype=np.float32) + 0.5
    base = np.array([0.96, 0.84, 0.66], np.float32)
    sp = np.exp(-((x - P["sun_x"]) / (0.32 * W)) ** 2)
    col = base[None, :] * (1 - 0.45 * sp[:, None]) + np.array([1.0, 0.70, 0.40], np.float32)[None, :] * (0.45 * sp[:, None])
    return np.clip(col, 0, 1).astype(np.float32)


# --------------------------------------------------------------------------
# frames / params / cache
# --------------------------------------------------------------------------
def build_params(t=0.0):
    hy = HY_FRAC * H + 2.0 * RES * math.sin(t * 0.7 + 0.3)
    cx = W / 2.0
    sun_y = hy - SUN_UP * H
    travel = 55.0 * t
    return dict(
        t=t, tau=t, hy=hy, cx=cx, horizon_frac=HY_FRAC,
        sun_frac=SUN_FRAC, sun_x=SUN_FRAC * W, sun_y=sun_y,
        hcam=HCAM, f=FOCAL * RES, travel=travel,
        cam_u=0.0 + 0.08 * math.sin(t * 0.35),
        car_z=CAR_Z, car_u=0.08 * math.sin(t * 0.7),
        car_x=None,
    )


def get_assets():
    A = {
        "road_mips": make_mips(make_road_texture(), 7),
        "grass_mips": make_mips(make_grass_texture(), 7),
        "sea_mips": make_mips(make_sea_texture(), 7),
        "palms": [build_palm_sprite(s) for s in (1, 2, 3, 4)],
        "cars": {c: build_car_sprite(c) for c in ("red", "yellow", "blue", "silver")},
        "shot_cache": {},
    }
    A["glow_red"] = make_glow_stamp(256, (1.0, 0.16, 0.04), 1.8)
    A["glow_dim"] = make_glow_stamp(256, (1.0, 0.18, 0.05), 2.2)
    return A


def shot_cache(P, A):
    key = "coast"
    if key in A["shot_cache"]:
        return A["shot_cache"][key]
    bg, _ = build_background_layer(P)
    S = {
        "clouds": np.asarray(build_cloud_layer(P), np.float32) / 255.0,
        "background": bg,
        "hills": build_hill_layer(P, A),
    }
    A["shot_cache"][key] = S
    return S


# --------------------------------------------------------------------------
# projection helpers
# --------------------------------------------------------------------------
def proj(u, h, z, P):
    x = float(road_curve(z)) + u - P["cam_u"]
    sx = P["cx"] + P["f"] * x / max(z, 1e-4)
    sy = P["hy"] + P["f"] * (P["hcam"] - h) / max(z, 1e-4)
    return sx, sy


# --------------------------------------------------------------------------
# objects
# --------------------------------------------------------------------------
def draw_guardrails(d, P, SSf):
    for side in (-1, 1):
        zs = np.geomspace(170, 4.5, 130)
        prev = None
        for z in zs:
            u = side * 6.55
            top = proj(u, 0.86, z, P)
            bot = proj(u, 0.54, z, P)
            cur = (top, bot)
            if prev:
                quad = [prev[0], cur[0], cur[1], prev[1]]
                # silver rail
                d.polygon([(x * SSf, y * SSf) for x, y in quad], fill=(176, 178, 172, 255))
                # orange-red stripe along the lower side
                t = 0.62
                stripe = [
                    (prev[0][0] * SSf, prev[0][1] * SSf),
                    (cur[0][0] * SSf, cur[0][1] * SSf),
                    ((cur[1][0] * t + cur[0][0] * (1 - t)) * SSf, (cur[1][1] * t + cur[0][1] * (1 - t)) * SSf),
                    ((prev[1][0] * t + prev[0][0] * (1 - t)) * SSf, (prev[1][1] * t + prev[0][1] * (1 - t)) * SSf),
                ]
                d.polygon(stripe, fill=(235, 74, 36, 255))
                # bright top lip
                d.line(((prev[0][0] * SSf, prev[0][1] * SSf), (cur[0][0] * SSf, cur[0][1] * SSf)),
                       fill=(240, 240, 232, 255), width=max(1, int(SSf * 0.9)))
            prev = cur

        # posts and yellow reflectors
        spacing = 4.2
        first = spacing - (P["travel"] % spacing)
        k = 0
        while True:
            z = first + k * spacing
            if z > 165:
                break
            if 3.0 < z < 162:
                u = side * 6.72
                xb, yb = proj(u, 0.0, z, P)
                xt, yt = proj(u, 1.02, z, P)
                w = max(1.2, P["f"] * 0.085 / z * SSf)
                d.line(((xb * SSf, yb * SSf), (xt * SSf, yt * SSf)),
                       fill=(226, 228, 222, 255), width=int(w))
                if int(z / spacing) % 4 == 0:
                    r = max(2.0, P["f"] * 0.055 / z * SSf)
                    yel = (xt * SSf, yt * SSf)
                    d.rectangle((yel[0] - r, yel[1] - r, yel[0] + r, yel[1] + r),
                                fill=(255, 210, 38, 255))
            k += 1


def paste_car(layer, sprite, P, u, z, width_m=2.3, y_off=0.0):
    wpx = P["f"] * width_m / z / 0.9375
    hpx = wpx * 1500.0 / 2400.0
    sp = sprite.resize((max(8, int(round(wpx))), max(8, int(round(hpx)))), Image.Resampling.LANCZOS)
    sx, sy = proj(u, 0.0, z, P)
    x = int(round(sx - sp.width / 2))
    y = int(round(sy - sp.height * (1495.0 / 1500.0) + y_off))
    layer.alpha_composite(sp, (x, y))
    return sx, sy, wpx, hpx


def draw_scene_objects(P, A):
    s = 2.0
    layer = Image.new("RGBA", (int(W * s), int(H * s)), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)

    draw_guardrails(d, P, s)

    # AI cars, far to near
    ai = [
        (-3.6, 44.0, "blue"),
        (3.6, 28.0, "yellow"),
        (-3.6, 18.0, "red"),
    ]
    ai_sorted = sorted(ai, key=lambda r: -r[1])
    for u, z, color in ai_sorted:
        sprite = A["cars"][color]
        wpx = P["f"] * 2.3 / z / 0.9375
        hpx = wpx * 1500.0 / 2400.0
        sp = sprite.resize((max(6, int(round(wpx * s))), max(6, int(round(hpx * s)))), Image.Resampling.LANCZOS)
        sx, sy = proj(u, 0.0, z, P)
        x = int(round(sx * s - sp.width / 2))
        y = int(round(sy * s - sp.height * (1495.0 / 1500.0)))
        layer.alpha_composite(sp, (x, y))
        # small taillight glow
        gsz = max(3, int(wpx * 0.7 * s))
        g = A["glow_dim"].resize((gsz, gsz), Image.Resampling.BILINEAR)
        layer.alpha_composite(g, (int(sx * s - gsz / 2), int((sy - hpx * 0.42) * s - gsz / 2)))

    # hero car
    sprite = A["cars"]["red"]
    wpx = P["f"] * CAR_W_M / P["car_z"] / 0.9375
    hpx = wpx * 1500.0 / 2400.0
    sp = sprite.resize((max(12, int(round(wpx * s))), max(12, int(round(hpx * s)))), Image.Resampling.LANCZOS)
    sx, sy = proj(P["car_u"], 0.0, P["car_z"], P)
    x = int(round(sx * s - sp.width / 2))
    y = int(round(sy * s - sp.height * (1495.0 / 1500.0)))
    layer.alpha_composite(sp, (x, y))

    # hero taillight glow
    gsz = max(6, int(wpx * 0.95 * s))
    g = A["glow_dim"].resize((gsz, gsz), Image.Resampling.BILINEAR)
    layer.alpha_composite(g, (int(sx * s - gsz / 2), int((sy - hpx * 0.45) * s - gsz / 2)))
    return layer, (sx, sy, wpx, hpx)


# --------------------------------------------------------------------------
# post
# --------------------------------------------------------------------------
def add_glow(img, cx, cy, r, color, inten):
    x0 = max(0, int(cx - 4 * r)); x1 = min(W, int(cx + 4 * r) + 1)
    y0 = max(0, int(cy - 4 * r)); y1 = min(H, int(cy + 4 * r) + 1)
    if x1 <= x0 or y1 <= y0:
        return img
    xs = np.arange(x0, x1, dtype=np.float32)[None, :]
    ys = np.arange(y0, y1, dtype=np.float32)[:, None]
    g = np.exp(-(((xs - cx) ** 2 + (ys - cy) ** 2) / (2 * r * r)))
    img[y0:y1, x0:x1] += g[..., None] * np.array(color, np.float32) * inten
    return img


def post_process(img, P, fi):
    img = np.clip(img * 1.06, 0, 5.0).astype(np.float32)
    lum = img.max(axis=2)
    knee = smoothstep(0.64, 1.02, lum)
    bright = img * knee[..., None]

    small = resize_arr(bright, (max(8, W // 4), max(8, H // 4)))
    small = gaussian_blur(small, 3.4 * RES)
    small = resize_arr(small, (W, H))
    wide = resize_arr(bright, (max(6, W // 8), max(6, H // 8)))
    wide = gaussian_blur(wide, 6.0 * RES)
    wide = resize_arr(wide, (W, H))
    img += small * 0.42 * np.array([1.0, 0.92, 0.80], np.float32)
    img += wide * 0.38 * np.array([1.0, 0.78, 0.58], np.float32)

    # subtle anamorphic streak on the sun
    st = resize_arr(bright, (max(8, W // 7), max(6, H // 7)))
    st = resize_arr(st, (W, max(6, H // 7)))
    st = gaussian_blur(st, (1.2 * RES, 14.0 * RES))
    st = resize_arr(st, (max(8, W // 7), max(6, H // 7)))
    st = resize_arr(st, (W, H))
    img += st * 0.10 * np.array([1.0, 0.75, 0.45], np.float32)

    # sun flare / glow
    img = add_glow(img, P["sun_x"], P["sun_y"], 240 * RES, (1.0, 0.72, 0.42), 0.10)
    for k, sz, col, inten in (
        (0.55, 18, (1.0, 0.8, 0.5), 0.035),
        (0.95, 50, (0.7, 0.9, 1.0), 0.022),
        (1.45, 26, (1.0, 0.7, 0.5), 0.03),
    ):
        gx = P["sun_x"] + (W / 2 - P["sun_x"]) * k
        gy = P["sun_y"] + (H / 2 - P["sun_y"]) * k
        img = add_glow(img, gx, gy, sz * RES, col, inten)

    # chromatic aberration
    img[..., 0] = np.roll(img[..., 0], 1, axis=1)
    img[..., 2] = np.roll(img[..., 2], -1, axis=1)

    # warm/cool grade
    R, G, B = img[..., 0], img[..., 1], img[..., 2]
    luma = 0.2126 * R + 0.7152 * G + 0.0722 * B
    sh = (1 - np.clip(luma, 0, 1)) ** 2
    hi = np.clip(luma, 0, 1) ** 2
    img[..., 0] += 0.020 * hi - 0.012 * sh
    img[..., 1] += 0.010 * hi + 0.014 * sh
    img[..., 2] += 0.055 * sh - 0.020 * hi
    img = 0.5 + (img - 0.5) * 1.05
    luma = 0.2126 * img[..., 0] + 0.7152 * img[..., 1] + 0.0722 * img[..., 2]
    img = luma[..., None] + (img - luma[..., None]) * 1.12
    img = np.clip(img, 0, 1)

    yy = (np.arange(H, dtype=np.float32) + 0.5) / H
    xx = (np.arange(W, dtype=np.float32) + 0.5) / W
    r2 = (((xx - 0.5) * 2) ** 2 * 0.8)[None, :] + (((yy - 0.5) * 2) ** 2 * 0.6)[:, None]
    img *= (1 - 0.16 * np.clip(r2, 0, 2.0) ** 1.2)[..., None]

    rng = np.random.default_rng(4000 + fi)
    n = rng.normal(0, 1, (H, W)).astype(np.float32)
    img += (n * 0.006)[..., None]

    # slight gate movement
    im = Image.fromarray((np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8))
    ang = math.radians(0.02 * math.sin(P["t"] * 0.7))
    zoom = 1.004
    inv = 1.0 / zoom
    a = math.cos(ang) * inv
    b = math.sin(ang) * inv
    dd = -math.sin(ang) * inv
    e = math.cos(ang) * inv
    cx, cy = W / 2, H / 2
    dx = 1.2 * RES * math.sin(P["t"] * 1.3 + 1.1)
    dy = 1.0 * RES * math.sin(P["t"] * 1.7 + 0.4)
    c = cx - a * cx - b * cy - (a * dx + b * dy)
    f = cy - dd * cx - e * cy - (dd * dx + e * dy)
    im = im.transform((W, H), Image.Transform.AFFINE, (a, b, c, dd, e, f),
                      resample=Image.Resampling.BICUBIC)
    return np.asarray(im, np.float32) / 255.0


# --------------------------------------------------------------------------
# HUD
# --------------------------------------------------------------------------
def load_font(size, bold=True):
    names = ["C:/Windows/Fonts/segoeuib.ttf" if bold else "C:/Windows/Fonts/segoeui.ttf",
             "C:/Windows/Fonts/arialbd.ttf" if bold else "C:/Windows/Fonts/arial.ttf",
             "C:/Windows/Fonts/calibrib.ttf" if bold else "C:/Windows/Fonts/calibri.ttf"]
    for nm in names:
        try:
            return ImageFont.truetype(nm, int(size))
        except Exception:
            continue
    return ImageFont.load_default()


def draw_hud(arr, t):
    im = Image.fromarray((np.clip(arr, 0, 1) * 255).astype(np.uint8), "RGB")
    hud = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(hud)
    s = RES
    f_big = load_font(int(76 * s), True)
    f_mid = load_font(int(34 * s), True)
    f_small = load_font(int(20 * s), False)
    white = (248, 248, 244, 255)
    amber = (255, 198, 35, 255)
    cyan = (78, 220, 235, 255)
    shadow = (0, 0, 0, 120)

    def text(xy, txt, font, fill=white, anchor=None):
        d.text((xy[0] + 2 * s, xy[1] + 2 * s), txt, font=font, fill=shadow, anchor=anchor)
        d.text(xy, txt, font=font, fill=fill, anchor=anchor)

    # position / timer
    text((28 * s, 22 * s), "4", f_big, amber)
    text((66 * s, 46 * s), "/ 4", f_mid, white)
    text((130 * s, 48 * s), "00:%05.2f" % (1.83 + t), f_mid, white)

    # progress bar
    bx0, bx1 = W * 0.34, W * 0.66
    by = 30 * s
    d.line((bx0, by, bx1, by), fill=(240, 240, 235, 120), width=max(1, int(2 * s)))
    d.line((bx0, by, bx0 + (bx1 - bx0) * 0.01, by), fill=(255, 255, 255, 220), width=max(2, int(3 * s)))
    text(((bx0 + bx1) / 2, by + 12 * s), "22 / 3200 M", f_small, white, anchor="ma")

    # top-right icons
    for i, kind in enumerate(("sound", "pause")):
        cx = W - (86 - i * 52) * s
        cy = 44 * s
        r = 17 * s
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(30, 30, 30, 100), outline=(240, 240, 240, 200), width=max(1, int(1.3 * s)))
        if kind == "sound":
            d.polygon([(cx - 7 * s, cy - 3 * s), (cx - 3 * s, cy - 3 * s), (cx + 2 * s, cy - 8 * s),
                       (cx + 2 * s, cy + 8 * s), (cx - 3 * s, cy + 3 * s), (cx - 7 * s, cy + 3 * s)],
                      fill=(245, 245, 245, 235))
            d.arc((cx + 1 * s, cy - 7 * s, cx + 10 * s, cy + 7 * s), -60, 60, fill=(245, 245, 245, 235), width=max(1, int(1.4 * s)))
        else:
            d.rectangle((cx - 5 * s, cy - 7 * s, cx - 1 * s, cy + 7 * s), fill=(245, 245, 245, 235))
            d.rectangle((cx + 2 * s, cy - 7 * s, cx + 6 * s, cy + 7 * s), fill=(245, 245, 245, 235))

    # speed
    speed = 86 + int(2.5 * math.sin(t * 0.8))
    text((W - 150 * s, H - 116 * s), str(speed), f_big, white, anchor="ra")
    text((W - 145 * s, H - 84 * s), "KM/H", load_font(int(20 * s), True), white, anchor="la")
    # N2O
    nx0, nx1 = W - 330 * s, W - 160 * s
    ny = H - 46 * s
    d.line((nx0, ny, nx1, ny), fill=(20, 40, 46, 160), width=max(2, int(7 * s)))
    d.line((nx0, ny, nx1, ny), fill=(80, 225, 240, 255), width=max(1, int(4 * s)))
    d.line((nx0, ny, nx1, ny), fill=(220, 255, 255, 200), width=max(1, int(1 * s)))
    # lightning
    lx, ly = nx0 - 24 * s, ny
    d.polygon([(lx, ly - 10 * s), (lx - 7 * s, ly + 2 * s), (lx - 1 * s, ly + 2 * s),
               (lx - 4 * s, ly + 12 * s), (lx + 8 * s, ly - 3 * s), (lx + 2 * s, ly - 3 * s)],
              fill=(255, 205, 40, 255))
    text((nx1 + 12 * s, ny + 2 * s), "N2O", load_font(int(17 * s), True), white, anchor="lm")

    hud = np.asarray(hud, np.float32) / 255.0
    a = hud[..., 3:4]
    out = im_arr = np.asarray(im, np.float32) / 255.0
    out = out * (1 - a) + hud[..., :3] * a
    return np.clip(out, 0, 1)


# --------------------------------------------------------------------------
# frame
# --------------------------------------------------------------------------
def render_frame(t, A, fi):
    P = build_params(t)
    S = shot_cache(P, A)
    fc = horizon_color(P)
    img = render_sky(P, S)
    img = render_ground(img, P, A, fc)

    # right hillside (background layer over the grass)
    hills = S["hills"]
    if hills.size[0] != W or hills.size[1] != H:
        hills = hills.resize((W, H), Image.Resampling.LANCZOS)
    shift_x = int(round(-P["cam_u"] * 2.0))
    hills = np.asarray(hills, np.float32) / 255.0
    if shift_x:
        hills = np.roll(hills, shift_x, axis=1)
        if shift_x > 0:
            hills[:, :shift_x] = 0
        else:
            hills[:, shift_x:] = 0
    ha = hills[..., 3:4]
    img = img * (1 - ha) + hills[..., :3] * ha

    # shadows / glows on the road
    layer, (hx, hgy, hw, hh) = draw_scene_objects(P, A)

    # red underglow and shadow under the hero
    bw, bh = hw * 1.25, hw * 0.42
    x0 = int(max(0, hx - bw)); x1 = int(min(W, hx + bw))
    y0 = int(max(0, hgy - bh * 0.45)); y1 = int(min(H, hgy + bh))
    if x1 > x0 and y1 > y0:
        xs = np.arange(x0, x1, dtype=np.float32)[None, :]
        ys = np.arange(y0, y1, dtype=np.float32)[:, None]
        sh = np.exp(-(((xs - hx) / (hw * 0.55)) ** 2 + ((ys - (hgy + hw * 0.02)) / (hw * 0.12)) ** 2) * 1.7) * 0.55
        img[y0:y1, x0:x1] *= (1 - sh[..., None])
        glow = np.exp(-(((xs - hx) / (hw * 0.55)) ** 2 + ((ys - (hgy - hw * 0.03)) / (hw * 0.15)) ** 2) * 1.5)
        glow *= 0.12
        img[y0:y1, x0:x1] = 1 - (1 - img[y0:y1, x0:x1]) * (1 - glow[..., None] * np.array([1.0, 0.05, 0.02], np.float32))

    lnp = np.asarray(layer.resize((W, H), Image.Resampling.BOX), np.float32) / 255.0
    a = lnp[..., 3:4]
    img = img * (1 - a) + lnp[..., :3] * a

    img = post_process(img, P, fi)
    img = draw_hud(img, t)
    return np.clip(img * 255 + 0.5, 0, 255).astype(np.uint8)


# --------------------------------------------------------------------------
# audio
# --------------------------------------------------------------------------
def synth_audio(path):
    sr = 48000
    n = int(DURATION * sr)
    t = np.arange(n, dtype=np.float64) / sr
    rng = np.random.default_rng(99)

    # engine: high-revving V8
    period = 1.15
    cyc = (t / period + 0.1) % 1.0
    rpm = (0.45 + 0.55 * cyc) ** 0.85
    shift = np.zeros_like(t)
    for k in range(1, 10):
        st = k * period - 0.12 * period
        shift += np.exp(-((t - st) / 0.045) ** 2)
    rpm *= (1 - 0.22 * np.clip(shift, 0, 1))
    base = 62.0 + 95.0 * rpm
    phase = 2 * np.pi * np.cumsum(base) / sr
    eng = np.zeros_like(t)
    for k in range(1, 16):
        eng += np.sin(k * phase + 0.5 * k) / (k ** 1.25)
    eng *= (0.8 + 0.2 * np.sin(2 * np.pi * 0.13 * t))
    grit = fft_band(rng.normal(0, 1, n), sr, 90, 1400) * (0.4 + 0.6 * rpm)
    eng = fft_band(eng + 0.12 * grit, sr, None, 1800)
    eng *= 0.16

    windL = fft_band(rng.normal(0, 1, n), sr, 160, 6000) * 0.065
    windR = fft_band(rng.normal(0, 1, n), sr, 160, 6000) * 0.065
    tireL = fft_band(rng.normal(0, 1, n), sr, 450, 3000) * 0.030
    tireR = fft_band(rng.normal(0, 1, n), sr, 450, 3000) * 0.030

    # ocean wash on the left
    ocean = fft_band(rng.normal(0, 1, n), sr, 60, 900)
    ocean *= 0.028 * (0.7 + 0.3 * np.sin(2 * np.pi * 0.09 * t))

    mixL = eng + windL + tireL + ocean * 1.2
    mixR = eng + windR + tireR + ocean * 0.8
    mixL = reverb(mixL, sr, 0.12)
    mixR = reverb(mixR, sr, 0.12)
    mix = np.stack([mixL, mixR], axis=1)
    mix = np.tanh(mix * 1.1) / np.tanh(1.1)
    mix *= 0.82 / (np.max(np.abs(mix)) + 1e-9)
    f = np.clip(t / 0.4, 0, 1) * np.clip((DURATION - t) / 0.7, 0, 1)
    mix *= f[:, None]

    pcm = np.clip(mix * 32767.0, -32768, 32767).astype("<i2")
    with open(os.path.splitext(path)[0] + ".pcm", "wb") as pf:
        pf.write(pcm.tobytes())
    with wave.open(path, "wb") as wf:
        wf.setnchannels(2); wf.setsampwidth(2); wf.setframerate(sr)
        wf.writeframes(pcm.tobytes())
    print("[audio]", path, flush=True)


def render_video(A, outdir, audio=True, jobs=1):
    nframes = int(round(DURATION * FPS))
    tmp = os.path.join(outdir, "coast_video_only.mp4")
    final = os.path.join(outdir, "apex_coast.mp4")
    cmd = [
        ffmpeg_exe(), "-y", "-f", "rawvideo", "-pix_fmt", "rgb24",
        "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-", "-an",
        "-c:v", "libx264", "-preset", "medium", "-crf", "16",
        "-pix_fmt", "yuv420p", "-movflags", "+faststart",
        "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
        tmp,
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    t0 = time.time()
    try:
        for i in range(nframes):
            frame = render_frame(i / FPS, A, i)
            proc.stdin.write(np.ascontiguousarray(frame).tobytes())
            if i % 12 == 0 or i == nframes - 1:
                el = time.time() - t0
                eta = el / (i + 1) * (nframes - i - 1)
                print(f"[video] {i + 1}/{nframes} elapsed {el:5.1f}s eta {eta:5.1f}s", flush=True)
    finally:
        proc.stdin.close(); proc.wait()
    if proc.returncode != 0:
        raise RuntimeError("ffmpeg failed")
    if audio:
        wav = os.path.join(outdir, "coast_soundtrack.wav")
        synth_audio(wav)
        mux(tmp, wav, final)
        print("[done]", final, flush=True)
    else:
        shutil.move(tmp, final)
        print("[done]", final, flush=True)


# --------------------------------------------------------------------------
def main():
    global W, H, RES, SS
    ap = argparse.ArgumentParser()
    ap.add_argument("--scale", type=float, default=1.0)
    ap.add_argument("--stills", type=float, nargs="*")
    ap.add_argument("--no-audio", action="store_true")
    ap.add_argument("--outdir", default=None)
    args = ap.parse_args()
    W = int(round(BASE_W * args.scale))
    H = int(round(BASE_H * args.scale))
    RES = W / float(BASE_W)
    outdir = args.outdir or os.path.join(os.path.dirname(os.path.abspath(__file__)), "out_coast")
    os.makedirs(outdir, exist_ok=True)
    A = get_assets()
    if args.stills is not None:
        times = args.stills if args.stills else [1.0, 4.0, 8.0, 11.0]
        for t in times:
            t0 = time.time()
            fr = render_frame(float(t), A, int(round(t * FPS)))
            Image.fromarray(fr).save(os.path.join(outdir, f"coast_{float(t):05.2f}.png"))
            print("[still]", t, round(time.time() - t0, 2), "s", flush=True)
        return
    A["cars"]["red"].save(os.path.join(outdir, "coast_car_red.png"))
    render_video(A, outdir, audio=not args.no_audio)


if __name__ == "__main__":
    main()
