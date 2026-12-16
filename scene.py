#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
APEX — a fully procedural, code-generated cinematic racing shot.

Everything is synthesized here: dusk sky, clouds, mesas, the highway and its
markings, guardrail, telephone lines, shrubs, the car (painted procedurally),
lens response, film grade, grain and the soundtrack.
"""

import argparse
import math
import os
import shutil
import subprocess
import time
import wave

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from car_art import build_car_sprite

# --------------------------------------------------------------------------
BASE_W, BASE_H = 1920, 1080
FPS = 24
DURATION = 12.0
CAR_W_M = 2.70
CAR_ART_FRAC = 1920.0 / 2200.0

W, H, RES = BASE_W, BASE_H, 1.0
SS = 2

SKY_STOPS = [
    (0.000, (0.980, 0.560, 0.340)),
    (0.045, (0.900, 0.420, 0.360)),
    (0.120, (0.620, 0.260, 0.400)),
    (0.260, (0.340, 0.160, 0.340)),
    (0.450, (0.170, 0.100, 0.260)),
    (0.700, (0.080, 0.060, 0.160)),
    (1.000, (0.030, 0.030, 0.090)),
]
WARM = np.array([1.0, 0.62, 0.36], np.float32)


# --------------------------------------------------------------------------
def smoothstep(a, b, x):
    t = np.clip((np.asarray(x, dtype=np.float32) - a) / (b - a), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def value_noise(h, w, cx, cy, seed):
    rng = np.random.default_rng(seed & 0x7FFFFFFF)
    cy, cx = max(2, int(cy)), max(2, int(cx))
    g = rng.random((cy, cx)).astype(np.float32)
    ys = np.linspace(0, cy, int(h), endpoint=False, dtype=np.float32)
    xs = np.linspace(0, cx, int(w), endpoint=False, dtype=np.float32)
    y0 = np.floor(ys).astype(np.int32) % cy
    x0 = np.floor(xs).astype(np.int32) % cx
    y1 = (y0 + 1) % cy
    x1 = (x0 + 1) % cx
    fy = ys - np.floor(ys)
    fx = xs - np.floor(xs)
    fy = (fy * fy * (3 - 2 * fy))[:, None]
    fx = (fx * fx * (3 - 2 * fx))[None, :]
    top = g[y0][:, x0] * (1 - fx) + g[y0][:, x1] * fx
    bot = g[y1][:, x0] * (1 - fx) + g[y1][:, x1] * fx
    return (top * (1 - fy) + bot * fy).astype(np.float32)


def fbm(h, w, octaves=5, cx=4, cy=4, seed=0, persistence=0.55):
    acc = np.zeros((int(h), int(w)), np.float32)
    amp, total = 1.0, 0.0
    for o in range(octaves):
        acc += amp * value_noise(h, w, cx * (2 ** o), cy * (2 ** o), seed + 7919 * o)
        total += amp
        amp *= persistence
    return (acc / total).astype(np.float32)


def value_noise_1d(n, cells, seed):
    rng = np.random.default_rng(seed & 0x7FFFFFFF)
    cells = max(2, int(cells))
    g = rng.random(cells + 1).astype(np.float32)
    xs = np.linspace(0, cells, int(n), endpoint=False, dtype=np.float32)
    i0 = np.floor(xs).astype(np.int32)
    f = xs - i0
    f = f * f * (3 - 2 * f)
    return g[i0] * (1 - f) + g[i0 + 1] * f


def fbm_1d(n, octaves=5, cells=6, seed=0, persistence=0.55):
    acc = np.zeros(int(n), np.float32)
    amp, total = 1.0, 0.0
    for o in range(octaves):
        acc += amp * value_noise_1d(n, cells * (2 ** o), seed + 104729 * o)
        total += amp
        amp *= persistence
    return (acc / total).astype(np.float32)


def chaikin(pts, iterations=2, closed=True):
    p = np.array(pts, dtype=np.float32)
    n = len(p)
    for _ in range(iterations):
        out = []
        lim = n if closed else n - 1
        for i in range(lim):
            a = p[i]
            b = p[(i + 1) % n]
            out.append(0.75 * a + 0.25 * b)
            out.append(0.25 * a + 0.75 * b)
        p = np.array(out, dtype=np.float32)
        n = len(p)
    return p


def erode(mask, size=9):
    im = Image.fromarray((np.clip(mask, 0, 1) * 255).astype(np.uint8))
    im = im.filter(ImageFilter.MinFilter(int(size)))
    return np.asarray(im, dtype=np.float32) / 255.0


def dilate(mask, size=9):
    im = Image.fromarray((np.clip(mask, 0, 1) * 255).astype(np.uint8))
    im = im.filter(ImageFilter.MaxFilter(int(size)))
    return np.asarray(im, dtype=np.float32) / 255.0


def gaussian_blur(arr, radius):
    if isinstance(radius, (tuple, list)):
        radius = (max(0.0, float(radius[0])), max(0.0, float(radius[1])))
    else:
        radius = max(0.0, float(radius))
    im = Image.fromarray((np.clip(arr, 0, 1) * 255).astype(np.uint8))
    im = im.filter(ImageFilter.GaussianBlur(radius))
    return np.asarray(im, dtype=np.float32) / 255.0


def resize_arr(arr, size, resample=Image.Resampling.BILINEAR):
    im = Image.fromarray((np.clip(arr, 0, 1) * 255).astype(np.uint8))
    im = im.resize((max(1, int(size[0])), max(1, int(size[1]))), resample)
    return np.asarray(im, dtype=np.float32) / 255.0


def make_mips(rgb8, levels=6):
    im = Image.fromarray(rgb8)
    out = []
    for i in range(levels):
        w = max(8, int(im.width / (2 ** i)))
        h = max(8, int(im.height / (2 ** i)))
        m = im if i == 0 else im.resize((w, h), Image.Resampling.BOX)
        out.append(np.asarray(m, dtype=np.float32) / 255.0)
    return out


def bilinear(tex, s, t):
    th, tw = tex.shape[0], tex.shape[1]
    s = np.asarray(s, np.float32)
    t = np.asarray(t, np.float32)
    if s.ndim == 2 and t.ndim == 1:
        t = t[:, None]
    s, t = np.broadcast_arrays(s, t)
    x = (np.mod(s, 1.0) * tw) - 0.5
    y = (np.mod(t, 1.0) * th) - 0.5
    x0 = np.floor(x)
    y0 = np.floor(y)
    fx = (x - x0).astype(np.float32)
    fy = (y - y0).astype(np.float32)
    if tex.ndim == 3:
        fx = fx[..., None]
        fy = fy[..., None]
    x0i = x0.astype(np.int64) % tw
    y0i = y0.astype(np.int64) % th
    x1i = (x0i + 1) % tw
    y1i = (y0i + 1) % th
    c00 = tex[y0i, x0i]
    c10 = tex[y0i, x1i]
    c01 = tex[y1i, x0i]
    c11 = tex[y1i, x1i]
    return (c00 * (1 - fx) + c10 * fx) * (1 - fy) + (c01 * (1 - fx) + c11 * fx) * fy


def sample_mips(mips, s, t, lvl):
    nl = len(mips)
    lvl = np.clip(lvl, 0, nl - 1 + 0.999)
    l0 = np.floor(lvl).astype(np.int32)
    frac = (lvl - l0).astype(np.float32)[:, None]
    out = np.empty(s.shape + (3,), np.float32)
    for L in np.unique(l0):
        rows = np.nonzero(l0 == L)[0]
        a = bilinear(mips[int(L)], s[rows], t[rows])
        L2 = min(int(L) + 1, nl - 1)
        if L2 != int(L):
            b = bilinear(mips[L2], s[rows], t[rows])
            f = frac[rows][:, :, None]
            out[rows] = a * (1 - f) + b * f
        else:
            out[rows] = a
    return out


def sample_mips_fast(mips, s, t, lvl):
    nl = len(mips)
    l0 = np.clip(np.floor(lvl + 0.5).astype(np.int32), 0, nl - 1)
    out = np.empty(s.shape + (3,), np.float32)
    for L in np.unique(l0):
        rows = np.nonzero(l0 == L)[0]
        out[rows] = bilinear(mips[int(L)], s[rows], t[rows])
    return out


def make_glow_stamp(size=256, color=(1.0, 0.24, 0.07), hardness=1.7):
    y, x = np.mgrid[0:size, 0:size]
    c = (size - 1) / 2.0
    r = np.sqrt((x - c) ** 2 + (y - c) ** 2) / (size / 2.0)
    a = np.clip(1 - r, 0, 1) ** hardness
    rgba = np.zeros((size, size, 4), np.uint8)
    rgba[..., 0] = int(color[0] * 255)
    rgba[..., 1] = int(color[1] * 255)
    rgba[..., 2] = int(color[2] * 255)
    rgba[..., 3] = np.clip(a * 255, 0, 255).astype(np.uint8)
    return Image.fromarray(rgba, "RGBA")


def make_flame_stamp(size=200):
    y, x = np.mgrid[0:size, 0:size]
    c = (size - 1) / 2.0
    r = np.clip(np.sqrt((x - c) ** 2 + (y - c) ** 2) / (size / 2.0), 0, 1.4)
    a = np.clip(1.0 - r, 0, 1) ** 1.4
    core = np.clip(1.0 - r * 2.6, 0, 1) ** 1.2
    rgba = np.zeros((size, size, 4), np.uint8)
    rgba[..., 0] = 255
    rgba[..., 1] = np.clip(110 + 120 * core, 0, 255).astype(np.uint8)
    rgba[..., 2] = np.clip(20 + 150 * core, 0, 255).astype(np.uint8)
    rgba[..., 3] = (np.clip(a * (0.55 + 0.45 * core), 0, 1) * 255).astype(np.uint8)
    return Image.fromarray(rgba, "RGBA")


# --------------------------------------------------------------------------
# road / desert textures
# --------------------------------------------------------------------------
def make_corridor(seed=31):
    TW, TH = 1024, 2048
    MX, MV = 18.0, 48.0
    xs = ((np.arange(TW) + 0.5) / TW * MX - MX / 2).astype(np.float32)
    vs = ((np.arange(TH) + 0.5) / TH * MV).astype(np.float32)
    X = xs[None, :]
    V = vs[:, None]
    rng = np.random.default_rng(seed)

    f1 = fbm(TH, TW, 5, 8, 8, seed + 1)
    f2 = fbm(TH, TW, 4, 40, 40, seed + 2)
    speck = rng.random((TH, TW)).astype(np.float32)

    patch = fbm(TH, TW, 4, 3, 3, seed + 9)
    base = 0.285 + 0.15 * (f1 - 0.5) + 0.08 * (f2 - 0.5) + (speck - 0.5) * 0.07
    base *= (0.80 + 0.40 * patch)
    for c in (-2.7, -1.0, 1.0, 2.7):
        base -= 0.085 * np.exp(-((xs - c) / 0.34) ** 2)[None, :]

    col = base[..., None] * np.array([1.0, 0.972, 0.945], np.float32)
    au = np.abs(X)

    def band(u0, w, aa=0.015):
        return np.clip((w / 2 - np.abs(X - u0)) / aa, 0, 1)

    wear1 = 0.55 + 0.45 * f2
    dash = smoothstep(0.0, 0.05, np.mod(V, 12.0)) * (1 - smoothstep(2.94, 3.0, np.mod(V, 12.0)))
    m_center = band(0.0, 0.15) * dash * wear1
    m_edge = band(-3.55, 0.14) * wear1 + band(3.55, 0.14) * wear1
    paint_c = np.array([0.72, 0.60, 0.36], np.float32)
    paint_e = np.array([0.68, 0.66, 0.58], np.float32)
    col = col * (1 - m_center[..., None]) + paint_c * m_center[..., None]
    col = col * (1 - m_edge[..., None]) + paint_e * m_edge[..., None]

    # dark shadow at the asphalt edge
    edge_dark = np.exp(-((au - 4.15) / 0.09) ** 2) * 0.35
    col *= (1 - edge_dark[..., None])

    gravel = (0.44 + 0.16 * (f1 - 0.5))[..., None] * np.array([1.0, 0.88, 0.66], np.float32)
    dirt = (0.255 + 0.10 * (f1 - 0.5))[..., None] * np.array([1.0, 0.83, 0.60], np.float32)
    sh = smoothstep(4.02, 4.20, au)
    col = col * (1 - sh[..., None]) + gravel * sh[..., None]
    dv = smoothstep(4.75, 5.10, au)
    col = col * (1 - dv[..., None]) + dirt * dv[..., None]

    stone = (speck > 0.986) & (au > 4.2)
    col[stone] = np.array([0.46, 0.39, 0.28], np.float32)

    for _ in range(26):
        u0 = rng.uniform(-4.0, 4.0)
        v0 = rng.uniform(0, MV)
        u = u0
        v = v0
        for _step in range(40):
            u += rng.uniform(-0.02, 0.02)
            v += rng.uniform(0.05, 0.16)
            xi = int(u / MX * TW + TW / 2) % TW
            yi = int(v % MV / MV * TH) % TH
            col[yi, xi] *= 0.52

    for _ in range(3):
        v0 = rng.uniform(0, MV)
        m = np.clip((0.035 - np.abs(V - v0)) / 0.01, 0, 1) * (au < 4.1)
        col *= (1 - 0.30 * m)[..., None]

    return (np.clip(col, 0, 1) * 255).astype(np.uint8)


def make_desert(seed=77):
    TW, TH = 1024, 1024
    rng = np.random.default_rng(seed)
    f1 = fbm(TH, TW, 6, 6, 6, seed + 1)
    f2 = fbm(TH, TW, 4, 32, 32, seed + 2)
    patch = fbm(TH, TW, 4, 3, 3, seed + 8)
    speck = rng.random((TH, TW)).astype(np.float32)
    base = 0.34 + 0.17 * (f1 - 0.5) + 0.10 * (f2 - 0.5)
    col = base[..., None] * np.array([1.0, 0.84, 0.64], np.float32)
    col *= (0.78 + 0.44 * patch)[..., None]
    col[speck > 0.995] = np.array([0.44, 0.37, 0.27], np.float32)
    col[speck < 0.004] = np.array([0.13, 0.10, 0.075], np.float32)
    # scattered rocks and dry scrub
    for _ in range(240):
        x = int(rng.integers(0, TW)); y = int(rng.integers(0, TH))
        r = int(rng.integers(2, 7))
        dark = rng.random() < 0.7
        c = np.array([0.16, 0.13, 0.10], np.float32) if dark else np.array([0.48, 0.42, 0.32], np.float32)
        yy0, yy1 = max(0, y - r), min(TH, y + r + 1)
        xx0, xx1 = max(0, x - r), min(TW, x + r + 1)
        col[yy0:yy1, xx0:xx1] = col[yy0:yy1, xx0:xx1] * 0.5 + c * 0.5
    for _ in range(90):
        x = int(rng.integers(0, TW)); y = int(rng.integers(0, TH))
        r = int(rng.integers(4, 14))
        yy0, yy1 = max(0, y - r), min(TH, y + r)
        xx0, xx1 = max(0, x - r), min(TW, x + r)
        col[yy0:yy1, xx0:xx1] *= 0.72
        col[yy0:yy1, xx0:xx1, 0] *= 0.94
        col[yy0:yy1, xx0:xx1, 1] *= 1.02
    return (np.clip(col, 0, 1) * 255).astype(np.uint8)


# --------------------------------------------------------------------------
# sky
# --------------------------------------------------------------------------
def build_cloud_layer(P):
    Wc, Hc = 1200, 675
    xv = ((np.arange(Wc) + 0.5) / Wc).astype(np.float32)
    yv = ((np.arange(Hc) + 0.5) / Hc).astype(np.float32)
    q = np.clip((P["horizon_frac"] - yv) / P["horizon_frac"], 0, 1)[:, None]

    n = fbm(Hc, Wc, 6, 8, 4, 11, 0.58)
    warp = fbm(Hc, Wc, 4, 4, 3, 23, 0.5) - 0.5
    X, Y = np.meshgrid(xv, yv)
    n2 = bilinear(n, np.mod(X + 0.07 * warp, 1.0), Y)
    d = 0.72 * n2 + 0.28 * fbm(Hc, Wc, 5, 20, 10, 41, 0.5)

    band = smoothstep(0.010, 0.09, q) * (1 - smoothstep(0.34, 0.58, q))
    band2 = smoothstep(0.42, 0.58, q) * (1 - smoothstep(0.82, 0.95, q))

    alpha = smoothstep(0.470, 0.675, d) * band * 1.30
    alpha += smoothstep(0.55, 0.75, d) * band2 * 0.38
    # long horizontal streaks just above the horizon (dramatic cloud bands)
    streak = fbm(Hc, Wc, 5, 3, 70, 77, 0.55)
    streak_band = smoothstep(0.02, 0.055, q) * (1 - smoothstep(0.16, 0.30, q))
    alpha += smoothstep(0.56, 0.72, streak) * streak_band * 0.42
    alpha = np.clip(alpha, 0, 0.96)

    warm = np.exp(-((xv[None, :] - P["sun_frac"]) / 0.30) ** 2) * np.exp(-q / 0.13)
    cool = np.array([0.17, 0.10, 0.20], np.float32)
    lit = np.array([1.00, 0.48, 0.24], np.float32)
    col = cool[None, None, :] * (1 - warm[..., None]) + lit[None, None, :] * warm[..., None]
    col *= (1.0 - 0.22 * q)[..., None]

    rgba8 = np.zeros((Hc, Wc, 4), np.uint8)
    rgba8[..., :3] = np.clip(col * 255, 0, 255).astype(np.uint8)
    rgba8[..., 3] = np.clip(alpha * 255, 0, 255).astype(np.uint8)
    im = Image.fromarray(rgba8, "RGBA").resize((W, H), Image.Resampling.BICUBIC)
    return np.asarray(im, dtype=np.float32) / 255.0


def build_star_layer(P):
    rng = np.random.default_rng(4242)
    n = 420
    xs = rng.uniform(0, W, n)
    ys = rng.uniform(0, max(1, P["hy"] - 30 * RES), n)
    q = (P["hy"] - ys) / max(1.0, P["hy"])
    keep = q > 0.34
    xs, ys, q = xs[keep], ys[keep], q[keep]
    layer = np.zeros((H, W), np.float32)
    for x, y, qq in zip(xs, ys, q):
        xi, yi = int(x), int(y)
        if 1 <= xi < W - 1 and 1 <= yi < H - 1:
            b = (0.25 + 0.75 * rng.random()) * ((qq - 0.34) / 0.66) ** 0.7
            layer[yi, xi] += b
            layer[yi - 1, xi] += b * 0.25
            layer[yi + 1, xi] += b * 0.25
            layer[yi, xi - 1] += b * 0.25
            layer[yi, xi + 1] += b * 0.25
    return gaussian_blur(layer, 0.7)


def build_ridge_profiles(P, seed=808):
    n = int(W + 600 * RES) + 4
    far = 10 * RES + (62 * RES) * (0.35 + 0.65 * fbm_1d(n, 6, 7, seed + 1)) * (
        0.55 + 0.45 * fbm_1d(n, 3, 2, seed + 2)
    )
    v = smoothstep(0.28, 0.68, fbm_1d(n, 8, 4, seed + 11))
    detail = (fbm_1d(n, 7, 42, seed + 5) - 0.5)
    near = 6 * RES + (150 * RES) * v * (0.45 + 0.55 * fbm_1d(n, 3, 2, seed + 12))
    near = np.maximum(near + detail * 16 * RES, 0.5)
    x = np.arange(n, dtype=np.float32) + 0.5
    gapn = np.exp(-((x - P["sun_x"]) / (62 * RES)) ** 2)
    gapf = np.exp(-((x - (P["sun_x"] + 18 * RES)) / (90 * RES)) ** 2)
    near = np.maximum(near - (90 * RES) * gapn, 0.5)
    far = np.maximum(far - (35 * RES) * gapf, 0.5)
    return far.astype(np.float32), near.astype(np.float32)


def draw_ridge(img, P, prof, off, base_col, warm_amt, fogc, alpha=1.0):
    off = int(off)
    seg = prof[off:off + W]
    if seg.size < W:
        seg = np.pad(seg, (0, W - seg.size), mode="edge")
    e = (P["hy"] - (np.arange(H, dtype=np.float32) + 0.5))
    a = np.clip((seg[None, :] - e[:, None]) / (1.6 * RES + 0.5), 0, 1) * alpha
    frac = np.clip(e[:, None] / np.maximum(seg[None, :], 1.0), 0, 1)
    warm = np.exp(-((np.arange(W, dtype=np.float32) + 0.5 - P["sun_x"]) / (0.25 * W)) ** 2)
    col = base_col[None, None, :] * (0.55 + 0.45 * frac[..., None])
    col = col + np.array([1.0, 0.42, 0.16], np.float32)[None, None, :] * (
        warm[None, :, None] * 0.75 * warm_amt * frac[..., None]
    )
    haze = np.clip(1.0 - frac / 0.22, 0, 1)[..., None] * 0.16
    col = col * (1 - haze) + fogc[None, :, :] * haze
    img *= (1 - a[..., None])
    img += col * a[..., None]
    return img


def sky_gradient(q):
    qs = np.array([s[0] for s in SKY_STOPS], np.float32)
    cs = np.array([s[1] for s in SKY_STOPS], np.float32)
    out = np.empty(q.shape + (3,), np.float32)
    for k in range(3):
        out[..., k] = np.interp(q, qs, cs[:, k])
    return out


def horizon_colors(P):
    x = np.arange(W, dtype=np.float32) + 0.5
    base = sky_gradient(np.zeros((1, 1), np.float32))[0, 0]
    sp = np.exp(-((x - P["sun_x"]) / (0.30 * W)) ** 2)
    col = base[None, :] * (1 - 0.55 * sp[:, None]) + WARM[None, :] * (0.55 * sp[:, None])
    dx = x - P["sun_x"]
    dy = P["hy"] - P["sun_y"]
    r2 = dx * dx + dy * dy
    halo = np.exp(-r2 / (2 * (70 * RES) ** 2))
    col += halo[:, None] * np.array([1.0, 0.50, 0.24], np.float32)[None, :] * 0.55
    return np.clip(col, 0, 1).astype(np.float32)


def render_sky(P, S):
    W2, H2 = max(2, W // 2), max(2, H // 2)
    RES2 = RES * 0.5
    ys2 = (np.arange(H2, dtype=np.float32) + 0.5)[:, None]
    xs2 = (np.arange(W2, dtype=np.float32) + 0.5)[None, :]
    hy2 = P["hy"] * H2 / H
    sx2 = P["sun_x"] * W2 / W
    sy2 = P["sun_y"] * H2 / H
    q = np.clip((hy2 - ys2) / max(hy2, 1.0), 0, 1)

    base = sky_gradient(q)
    sun_prox = np.exp(-((xs2 - sx2) / (0.30 * W2)) ** 2) * np.exp(-q / 0.08)
    base = base * (1 - 0.55 * sun_prox[..., None]) + WARM[None, None, :] * (0.55 * sun_prox[..., None])

    fc0 = horizon_colors(P) * 0.70
    idx = np.linspace(0, W - 1, W2).astype(np.int32)
    fc2 = fc0[idx]
    haze = np.exp(-q / 0.018)
    base = base * (1 - 0.90 * haze[..., None]) + fc2[None, :, :] * (0.90 * haze[..., None])

    dx = xs2 - sx2
    dy = ys2 - sy2
    r2 = dx * dx + dy * dy
    core = np.exp(-r2 / (2 * (12 * RES2) ** 2))
    halo = np.exp(-r2 / (2 * (65 * RES2) ** 2))
    wide = np.exp(-r2 / (2 * (290 * RES2) ** 2))
    base += core[..., None] * np.array([2.5, 1.95, 1.42], np.float32)
    base += halo[..., None] * np.array([1.00, 0.48, 0.22], np.float32) * 0.75
    base += wide[..., None] * np.array([0.48, 0.21, 0.09], np.float32) * 0.50

    base = resize_arr(np.clip(base * 0.25, 0, 1), (W, H)) * 4.0

    base += S["stars"][..., None] * np.array([0.85, 0.90, 1.00], np.float32) * 0.42
    cl = S["cloud"]
    ca = cl[..., 3:4]
    base = base * (1 - ca) + cl[..., :3] * ca

    off_f = 40 * RES + 4.0 * RES * P["tau"]
    off_n = 10 * RES + 9.0 * RES * P["tau"]
    base = draw_ridge(base, P, S["ridge_far"], off_f,
                      np.array([0.125, 0.100, 0.170], np.float32), 0.5, fc0)
    base = draw_ridge(base, P, S["ridge_near"], off_n,
                      np.array([0.055, 0.045, 0.082], np.float32), 1.0, fc0)
    return np.clip(base, 0, 1.5)


def road_curve_np(z, amp1, amp2):
    z = np.asarray(z, dtype=np.float32)
    s1 = np.clip((z - 26.0) / 84.0, 0.0, 1.0)
    s1 = s1 * s1 * (3 - 2 * s1)
    s2 = np.clip((z - 90.0) / 170.0, 0.0, 1.0)
    s2 = s2 * s2 * (3 - 2 * s2)
    return (amp1 * (s1 ** 1.15) + amp2 * (s2 ** 1.5)).astype(np.float32)


def render_ground(img, P, A, fc):
    hy = P["hy"]
    y0 = int(math.ceil(hy))
    if y0 >= H - 1:
        return img
    ys = (np.arange(y0, H, dtype=np.float32) + 0.5)
    d = ys - hy
    z = np.minimum(P["hcam"] * P["f"] / d, 900.0).astype(np.float32)
    xs = (np.arange(W, dtype=np.float32) + 0.5)
    xw = (xs[None, :] - P["cx"]) * z[:, None] / P["f"] + P["cam_u"]
    xc = road_curve_np(z, P["amp1"], P["amp2"])[:, None]
    u = xw - xc
    v = z + P["travel"]

    au = np.abs(u)
    s = (u + 9.0) / 18.0
    t = np.mod(v, 48.0) / 48.0
    dzdy = z * z / (P["hcam"] * P["f"])
    lvl_road = np.log2(np.maximum(dzdy * (2048.0 / 48.0), 1.0))
    road_rgb = sample_mips_fast(A["road_mips"], s, t, lvl_road)

    s2 = np.mod(xw, 16.0) / 16.0
    t2 = np.mod(v, 16.0) / 16.0
    lvl_des = np.log2(np.maximum(dzdy * (1024.0 / 16.0), 1.0))
    des_rgb = sample_mips_fast(A["desert_mips"], s2, t2, lvl_des)

    mixe = smoothstep(7.5, 8.7, au)[..., None]
    albedo = road_rgb * (1 - mixe) + des_rgb * mixe

    col = albedo * (0.82 * np.array([1.02, 0.95, 0.88], np.float32))

    sun_tan = (P["sun_x"] - P["cx"]) / P["f"]
    u_sun = (sun_tan * z)[:, None]
    sig = (0.45 + 0.030 * z)[:, None]
    spec = np.exp(-((u - u_sun) / sig) ** 2)
    fres = smoothstep(6.0, 220.0, z)[:, None]
    glitter = 0.55 + 0.45 * np.clip(albedo.mean(-1) * 3.0, 0, 1)
    spec = spec * fres * glitter * 0.65
    col += np.array([1.0, 0.42, 0.15], np.float32)[None, None, :] * spec[..., None] * 0.95

    fog = 1.0 - np.exp(-((z / 420.0) ** 1.20))
    fog = np.clip(fog, 0, 0.90)
    fcg = fc * 0.70
    col = col * (1 - fog[:, None, None]) + fcg[None, :, :] * fog[:, None, None]

    # screen-space horizon haze: softens the hard fog/ground line
    blend_h = np.clip(1.0 - (ys - hy) / (30.0 * RES + 4.0), 0, 1)[:, None, None]
    blend_h = blend_h * blend_h * (3 - 2 * blend_h)
    col = col * (1 - 0.55 * blend_h) + (fc * 0.70)[None, :, :] * (0.55 * blend_h)

    img[y0:, :, :] = np.clip(col, 0, 1)
    return img


# --------------------------------------------------------------------------
# assets
# --------------------------------------------------------------------------
def build_assets(outdir):
    t0 = time.time()
    A = {
        "road_mips": make_mips(make_corridor(), 6),
        "desert_mips": make_mips(make_desert(), 6),
        "car_img": build_car_sprite(),
        "glow_red": make_glow_stamp(256, (1.0, 0.22, 0.06), 1.8),
        "glow_dim": None,
        "glow_brake": None,
        "flame": make_flame_stamp(200),
        "dust": None,
        "shot_cache": {},
        "shrubs": [],
    }
    dim = np.asarray(make_glow_stamp(256, (1.0, 0.20, 0.05), 2.1)).copy()
    dim[..., 3] = (dim[..., 3].astype(np.float32) * 0.08).astype(np.uint8)
    A["glow_dim"] = Image.fromarray(dim, "RGBA")
    brk = np.asarray(make_glow_stamp(256, (1.0, 0.20, 0.05), 2.0)).copy()
    brk[..., 3] = (brk[..., 3].astype(np.float32) * 0.45).astype(np.uint8)
    A["glow_brake"] = Image.fromarray(brk, "RGBA")
    dust = np.asarray(make_glow_stamp(256, (0.48, 0.36, 0.26), 1.15)).copy()
    dust[..., 3] = (dust[..., 3].astype(np.float32) * 0.22).astype(np.uint8)
    A["dust"] = Image.fromarray(dust, "RGBA")
    A["car_img"].save(os.path.join(outdir, "car_sprite.png"))

    rng = np.random.default_rng(2024)
    wz = 6.0
    while wz < 400.0:
        wz += rng.uniform(4.0, 16.0)
        A["shrubs"].append((
            float(wz),
            float(rng.choice([-1, 1])),
            float(rng.uniform(1.6, 7.5)),
            float(rng.uniform(0.30, 0.95)),
            int(rng.integers(0, 3)),
        ))
    print(f"[assets] built in {time.time() - t0:.2f}s", flush=True)
    return A


# --------------------------------------------------------------------------
# asset serialisation for worker processes
# --------------------------------------------------------------------------
def save_assets(A, adir):
    os.makedirs(adir, exist_ok=True)
    data = {}
    for i, m in enumerate(A["road_mips"]):
        data[f"r{i}"] = m.astype(np.float32)
    for i, m in enumerate(A["desert_mips"]):
        data[f"d{i}"] = m.astype(np.float32)
    data["shrubs"] = np.array([[z, s, u, sz, k] for z, s, u, sz, k in A["shrubs"]], np.float64)
    np.savez(os.path.join(adir, "mips.npz"), **data)
    for key, fname in (
        ("car_img", "car.png"), ("glow_red", "glow_red.png"), ("glow_dim", "glow_dim.png"),
        ("glow_brake", "glow_brake.png"), ("flame", "flame.png"), ("dust", "dust.png"),
    ):
        A[key].save(os.path.join(adir, fname))


def load_assets(adir):
    z = np.load(os.path.join(adir, "mips.npz"))
    road = [z[f"r{i}"].astype(np.float32) for i in range(6)]
    desert = [z[f"d{i}"].astype(np.float32) for i in range(6)]
    shrub_rows = z["shrubs"]
    shrubs = [(float(r[0]), float(r[1]), float(r[2]), float(r[3]), int(r[4])) for r in shrub_rows]
    A = {
        "road_mips": road,
        "desert_mips": desert,
        "car_img": Image.open(os.path.join(adir, "car.png")).convert("RGBA"),
        "glow_red": Image.open(os.path.join(adir, "glow_red.png")).convert("RGBA"),
        "glow_dim": Image.open(os.path.join(adir, "glow_dim.png")).convert("RGBA"),
        "glow_brake": Image.open(os.path.join(adir, "glow_brake.png")).convert("RGBA"),
        "flame": Image.open(os.path.join(adir, "flame.png")).convert("RGBA"),
        "dust": Image.open(os.path.join(adir, "dust.png")).convert("RGBA"),
        "shot_cache": {},
        "shrubs": shrubs,
    }
    return A


# --------------------------------------------------------------------------
# worker pool helpers
# --------------------------------------------------------------------------
_W_A = None
_W_SHOTS = None
_W_START = 0.0


def _worker_init(adir, shots, w, h, res, ss, start):
    global W, H, RES, SS, _W_A, _W_SHOTS, _W_START
    W, H, RES, SS = w, h, res, ss
    _W_A = load_assets(adir)
    _W_SHOTS = shots
    _W_START = start


def _worker_frame(fi):
    t = _W_START + fi / FPS
    return render_frame(t, _W_A, _W_SHOTS, fi)


# --------------------------------------------------------------------------
# shots
# --------------------------------------------------------------------------
def build_shots():
    return [
        dict(
            name="A", t0=0.0, t1=5.4,
            f=1290.0, hcam=1.10, horizon_frac=0.458,
            car_z=(12.6, 8.7), car_u=(2.00, 1.75), cam_u=(-0.25, 0.30),
            amp1=(6.0, 20.0), amp2=(-30.0, -12.0),
            speed=(53.0, 61.0), travel0=0.0,
            sun_frac=0.632, sun_up=20.0,
            shake=1.0, dof=1.9,
            brake=None, pops=(),
        ),
        dict(
            name="B", t0=5.4, t1=12.0,
            f=1520.0, hcam=0.68, horizon_frac=0.444,
            car_z=(8.8, 7.4), car_u=(2.05, 1.80), cam_u=(0.95, 0.75),
            amp1=(14.0, 26.0), amp2=(-34.0, -16.0),
            speed=(58.0, 63.0), travel0=900.0,
            sun_frac=0.660, sun_up=16.0,
            shake=1.55, dof=2.7,
            brake=(4.85, 6.0), pops=(2.25, 3.45, 4.45),
        ),
    ]


def make_params(t, shots):
    sp = shots[-1]
    for s in shots:
        if s["t0"] - 1e-9 <= t < s["t1"]:
            sp = s
            break
    tau = max(0.0, min(t - sp["t0"], sp["t1"] - sp["t0"]))
    dur = sp["t1"] - sp["t0"]
    u = tau / dur
    e = u * u * (3 - 2 * u)

    def lerp(a, b):
        return a + (b - a) * e

    f = sp["f"] * RES
    hy = sp["horizon_frac"] * H + 2.5 * RES * math.sin(t * 0.9) + 1.5 * RES * math.sin(t * 2.3 + 1.7)
    hcam = sp["hcam"]
    cam_u = lerp(*sp["cam_u"])
    car_z = lerp(*sp["car_z"])
    car_u = lerp(*sp["car_u"]) + 0.02 * math.sin(t * 7.0)
    amp1 = lerp(*sp["amp1"])
    amp2 = lerp(*sp["amp2"])
    s0, s1 = sp["speed"]
    accel = (s1 - s0) / dur
    travel = sp["travel0"] + s0 * tau + 0.5 * accel * tau * tau
    cx = W / 2.0
    sun_x = sp["sun_frac"] * W
    sun_y = hy - sp["sun_up"] * RES

    xc_car = float(road_curve_np(car_z, amp1, amp2))
    car_sx = cx + f * (xc_car + car_u - cam_u) / car_z
    car_gy = hy + f * hcam / car_z
    car_w = f * CAR_W_M / car_z / CAR_ART_FRAC

    bounce = (1.1 * math.sin(t * 9.1 + 0.7) + 0.6 * math.sin(t * 17.3)) * RES
    roll = 0.20 * math.sin(t * 2.4 + 0.3) + 0.10 * math.sin(t * 5.7)
    if sp["brake"] is not None:
        b0, b1 = sp["brake"]
        brake = float(smoothstep(b0, b0 + 0.18, tau)) * (0.92 + 0.08 * math.sin(tau * 45.0))
        brake = min(1.0, brake)
        roll += 0.22 * brake
    else:
        brake = 0.0
    flames = []
    for p in sp["pops"]:
        fl = max(0.0, math.sin(math.pi * min(1.0, max(0.0, (tau - p) / 0.24)))) ** 1.2
        flames.append(fl)

    return dict(
        t=t, tau=tau, shot=sp,
        f=f, hcam=hcam, hy=hy, cx=cx, sun_x=sun_x, sun_y=sun_y,
        horizon_frac=sp["horizon_frac"], sun_frac=sp["sun_frac"],
        amp1=amp1, amp2=amp2, cam_u=cam_u, travel=travel,
        car_z=car_z, car_u=car_u, car_sx=car_sx, car_gy=car_gy + bounce * 0.6, car_w=car_w,
        brake=brake, flames=flames, bounce=bounce, roll=roll,
        dof=sp["dof"], shake=sp["shake"],
    )


def shot_cache(P, A, shots):
    sp = P["shot"]
    key = (sp["name"], W, H)
    if key in A["shot_cache"]:
        return A["shot_cache"][key]
    mid = make_params((sp["t0"] + sp["t1"]) * 0.5, shots)
    S = {
        "cloud": build_cloud_layer(mid),
        "stars": build_star_layer(mid),
    }
    S["ridge_far"], S["ridge_near"] = build_ridge_profiles(mid)
    A["shot_cache"][key] = S
    return S


# --------------------------------------------------------------------------
# post
# --------------------------------------------------------------------------
def add_glow(img, cx, cy, r, color, inten):
    if r <= 0.5:
        return img
    x0 = max(0, int(cx - 4 * r))
    x1 = min(W, int(cx + 4 * r) + 1)
    y0 = max(0, int(cy - 4 * r))
    y1 = min(H, int(cy + 4 * r) + 1)
    if x1 <= x0 or y1 <= y0:
        return img
    xs = np.arange(x0, x1, dtype=np.float32)[None, :]
    ys = np.arange(y0, y1, dtype=np.float32)[:, None]
    g = np.exp(-(((xs - cx) ** 2 + (ys - cy) ** 2) / (2 * r * r)))
    img[y0:y1, x0:x1] += g[..., None] * np.array(color, np.float32) * inten
    return img


def scale_channel(ch, factor):
    im = Image.fromarray((np.clip(ch, 0, 1) * 255).astype(np.uint8), "L")
    w2 = max(2, int(round(W * factor)))
    h2 = max(2, int(round(H * factor)))
    im = im.resize((w2, h2), Image.Resampling.BICUBIC)
    out = Image.new("L", (W, H), 0)
    out.paste(im, ((W - w2) // 2, (H - h2) // 2))
    return np.asarray(out, np.float32) / 255.0


def post_process(img, P, fi):
    img = np.clip(img * 1.06, 0, 4.0).astype(np.float32)

    lum = img.max(axis=2)
    knee = smoothstep(0.68, 1.05, lum)
    bright = img * knee[..., None]

    small = resize_arr(bright, (max(8, W // 4), max(8, H // 4)))
    small = gaussian_blur(small, max(1.0, 3.0 * RES))
    small = resize_arr(small, (W, H))

    wide = resize_arr(bright, (max(6, W // 8), max(6, H // 8)))
    wide = gaussian_blur(wide, max(1.0, 5.0 * RES))
    wide = resize_arr(wide, (W, H))

    img = img + small * 0.50 * np.array([1.0, 0.87, 0.74], np.float32)
    img = img + wide * 0.40 * np.array([1.0, 0.70, 0.52], np.float32)

    st = resize_arr(bright, (max(8, W // 6), max(6, H // 6)))
    st = resize_arr(st, (W, max(6, H // 6)))
    st = gaussian_blur(st, (1.6 * RES, 22.0 * RES))
    st = resize_arr(st, (max(8, W // 6), max(6, H // 6)))
    st = resize_arr(st, (W, H))
    img = img + st * 0.07 * np.array([1.0, 0.55, 0.30], np.float32)

    hal = resize_arr(img, (max(8, W // 2), max(8, H // 2)))
    hal = gaussian_blur(hal, 12.0 * RES)
    hal = resize_arr(hal, (W, H))
    img = img + hal * 0.08 * np.array([1.0, 0.35, 0.15], np.float32)

    cxs, cys = W / 2.0, H / 2.0
    for k, size, col, inten in (
        (0.55, 26, (1.0, 0.60, 0.30), 0.040),
        (0.90, 62, (0.40, 0.80, 1.00), 0.026),
        (1.35, 18, (1.00, 0.50, 0.40), 0.040),
        (1.75, 92, (0.50, 1.00, 0.80), 0.018),
        (2.20, 40, (1.00, 0.70, 0.40), 0.024),
    ):
        gx = P["sun_x"] + (cxs - P["sun_x"]) * k
        gy = P["sun_y"] + (cys - P["sun_y"]) * k
        img = add_glow(img, gx, gy, size * RES, col, inten)

    img[..., 0] = np.roll(img[..., 0], 1, axis=1)
    img[..., 2] = np.roll(img[..., 2], -1, axis=1)

    R, G, B = img[..., 0], img[..., 1], img[..., 2]
    luma = 0.2126 * R + 0.7152 * G + 0.0722 * B
    sh = (1.0 - np.clip(luma, 0, 1)) ** 2
    hi = np.clip(luma, 0, 1) ** 2
    img[..., 0] += 0.030 * hi - 0.008 * sh
    img[..., 1] += 0.012 * hi + 0.008 * sh
    img[..., 2] += 0.028 * sh - 0.014 * hi
    img = 0.5 + (img - 0.5) * 1.04
    luma = 0.2126 * img[..., 0] + 0.7152 * img[..., 1] + 0.0722 * img[..., 2]
    img = luma[..., None] + (img - luma[..., None]) * 1.04
    img = np.clip(img, 0, 1)

    yy = (np.arange(H, dtype=np.float32) + 0.5) / H
    xx = (np.arange(W, dtype=np.float32) + 0.5) / W
    r2 = (((xx - 0.5) * 2) ** 2 * 0.85)[None, :] + (((yy - 0.5) * 2) ** 2 * 0.6)[:, None]
    vig = 1.0 - 0.27 * np.clip(r2, 0, 2.0) ** 1.2
    img *= vig[..., None]

    rng = np.random.default_rng(1234 + fi)
    n = rng.normal(0.0, 1.0, (H, W)).astype(np.float32)
    lum2 = np.clip(0.2126 * img[..., 0] + 0.7152 * img[..., 1] + 0.0722 * img[..., 2], 0, 1)
    img += (n * 0.0125 * (0.55 + 0.45 * (1 - lum2)))[..., None]

    sh_amt = P["shake"]
    dx = (1.6 * math.sin(P["t"] * 1.7 + 0.4) + 0.9 * math.sin(P["t"] * 5.3 + 2.1)) * sh_amt * RES
    dy = (1.4 * math.sin(P["t"] * 1.3 + 1.9) + 0.7 * math.sin(P["t"] * 6.1 + 0.3)) * sh_amt * RES
    rot = (0.045 * math.sin(P["t"] * 0.8 + 0.9) + 0.02 * math.sin(P["t"] * 3.7)) * sh_amt
    zoom = 1.007
    ang = math.radians(rot)
    inv = 1.0 / zoom
    a = math.cos(ang) * inv
    b = math.sin(ang) * inv
    d = -math.sin(ang) * inv
    e = math.cos(ang) * inv
    cx2, cy2 = W / 2.0, H / 2.0
    c = cx2 - a * cx2 - b * cy2 - (a * dx + b * dy)
    f = cy2 - d * cx2 - e * cy2 - (d * dx + e * dy)
    im = Image.fromarray((np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8))
    im = im.transform((W, H), Image.Transform.AFFINE, (a, b, c, d, e, f),
                      resample=Image.Resampling.BICUBIC)
    arr = np.asarray(im, np.float32) / 255.0

    bar = int(round((H - W / 2.39) / 2.0))
    if bar > 0:
        arr[:bar, :, :] = 0
        arr[H - bar:, :, :] = 0

    fade = float(smoothstep(0.0, 0.55, P["t"]) * smoothstep(0.0, 0.75, DURATION - P["t"]))
    arr *= fade
    return np.clip(arr, 0, 1)


# --------------------------------------------------------------------------
# scene objects
# --------------------------------------------------------------------------
def draw_objects(P, A):
    layer = Image.new("RGBA", (int(W * SS), int(H * SS)), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)

    def P3(u, h, z):
        x = float(road_curve_np(z, P["amp1"], P["amp2"])) + u - P["cam_u"]
        X = P["cx"] + P["f"] * x / max(z, 1e-3)
        Y = P["hy"] + P["f"] * (P["hcam"] - h) / max(z, 1e-3)
        return X * SS, Y * SS

    travel = P["travel"]

    # shrubs
    for wz, side, uoff, size, kind in sorted(A["shrubs"], key=lambda r: -(r[0] - travel)):
        z = wz - travel
        if z < 7.0 or z > 150.0:
            continue
        u = side * (uoff + 5.0)
        bx, by = P3(u, 0.0, z)
        sc = P["f"] * size / z * SS
        if sc < 0.9:
            continue
        shade = (14, 12, 16, 255)
        if kind == 0:
            d.ellipse((bx - sc * 0.70, by - sc * 0.75, bx + sc * 0.70, by + sc * 0.10), fill=shade)
            d.ellipse((bx - sc * 0.32, by - sc * 1.10, bx + sc * 0.42, by - sc * 0.10), fill=shade)
            d.ellipse((bx - sc * 0.05, by - sc * 0.95, bx + sc * 0.72, by - sc * 0.18), fill=shade)
        elif kind == 1:
            d.ellipse((bx - sc * 0.55, by - sc * 0.55, bx + sc * 0.55, by + sc * 0.06), fill=shade)
            d.ellipse((bx - sc * 0.20, by - sc * 0.82, bx + sc * 0.30, by - sc * 0.10), fill=shade)
            d.ellipse((bx + sc * 0.15, by - sc * 0.60, bx + sc * 0.60, by - sc * 0.05), fill=shade)
        else:
            d.polygon([(bx - sc * 0.55, by), (bx - sc * 0.22, by - sc * 0.48),
                       (bx + sc * 0.28, by - sc * 0.36), (bx + sc * 0.58, by)],
                      fill=(20, 17, 15, 255))

    # telephone poles + wires
    spacing = 52.0
    first = spacing - (travel % spacing)
    poles = []
    k = 0
    while True:
        z = first + k * spacing
        if z > 165:
            break
        if 12.0 < z < 162:
            xb, yb = P3(-9.3, 0.0, z)
            xt, yt = P3(-9.3, 9.5, z)
            if yt < -0.02 * H * SS:
                k += 1
                continue
            w = max(1, int(P["f"] * 0.30 / z * SS))
            d.line((xb, yb, xt, yt), fill=(17, 16, 19, 255), width=w)
            xl, yl = P3(-10.3, 8.6, z)
            xr, _ = P3(-8.3, 8.6, z)
            d.line((xl, yl, xr, yl), fill=(20, 18, 20, 255), width=max(1, int(P["f"] * 0.09 / z * SS)))
            poles.append((z, P3(-10.1, 8.5, z), P3(-8.5, 8.5, z)))
        k += 1

    for i in range(len(poles) - 1):
        z0, a0, b0 = poles[i]
        z1, a1, b1 = poles[i + 1]
        if z0 > 140 or z1 < 2.0:
            continue
        for (pa, pb), u_off in (((a0, a1), -0.8), ((b0, b1), 0.8)):
            pts = []
            for s in np.linspace(0, 1, 10):
                zz = z0 + (z1 - z0) * s
                sag = 1.1 * math.sin(math.pi * s)
                xx, yy2 = P3(-9.3 + u_off, 8.5 - sag, zz)
                pts.append((xx, yy2))
            w = max(1, int(P["f"] * 0.022 / max(2.0, z1) * SS))
            d.line(pts, fill=(12, 11, 13, 190), width=w)

    # delineator posts
    spacing = 24.0
    first = spacing - (travel % spacing)
    k = 0
    while True:
        z = first + k * spacing
        if z > 160:
            break
        if 8.0 < z < 158:
            xb, yb = P3(-5.1, 0.0, z)
            xt, yt = P3(-5.1, 1.02, z)
            w = max(1, int(P["f"] * 0.09 / z * SS))
            d.line((xb, yb, xt, yt), fill=(146, 140, 128, 215), width=w)
            d.ellipse((xt - w * 0.65, yt - w * 0.65, xt + w * 0.65, yt + w * 0.65),
                      fill=(252, 240, 216, 235))
        k += 1

    # guardrail
    zs = np.geomspace(150.0, 4.4, 96)
    prev = None
    for z in zs:
        a_top = P3(4.95, 0.80, z)
        a_bot = P3(4.95, 0.56, z)
        cur = (a_top, a_bot)
        if prev is not None:
            d.polygon([prev[0], cur[0], cur[1], prev[1]], fill=(52, 50, 46, 235))
            lip = [prev[0], cur[0],
                   (cur[0][0], cur[0][1] + (cur[1][1] - cur[0][1]) * 0.22),
                   (prev[0][0], prev[0][1] + (prev[1][1] - prev[0][1]) * 0.22)]
            d.polygon(lip, fill=(120, 106, 90, 235))
        prev = cur

    spacing = 4.0
    first = spacing - (travel % spacing)
    k = 0
    while True:
        z = first + k * spacing
        if z > 150:
            break
        if 2.8 < z < 148:
            xb, yb = P3(5.08, 0.0, z)
            xt, yt = P3(5.08, 0.86, z)
            w = max(1, int(P["f"] * 0.075 / z * SS))
            d.line((xb, yb, xt, yt), fill=(26, 25, 25, 245), width=w)
        k += 1

    # car
    car_w, car_h = P["car_w"], P["car_w"] * 1400.0 / 2200.0
    sprite = A["car_img"].resize(
        (max(8, int(round(car_w * SS))), max(8, int(round(car_h * SS)))),
        Image.Resampling.LANCZOS,
    )
    if abs(P["roll"]) > 0.001:
        sprite = sprite.rotate(P["roll"], resample=Image.Resampling.BICUBIC, expand=False)
    cl = (P["car_sx"] - car_w / 2.0) * SS
    ct = (P["car_gy"] - 1395.0 / 1400.0 * car_h) * SS
    layer.paste(sprite, (int(round(cl)), int(round(ct))), sprite)

    s = car_w * SS / 2200.0
    for lx, ly in ((700, 898), (1500, 898)):
        gs = max(4, int(car_w * 0.38 * SS))
        g = A["glow_dim"].resize((gs, gs), Image.Resampling.BILINEAR)
        layer.paste(g, (int(round(cl + lx * s - gs / 2)),
                        int(round(ct + ly * s - gs / 2))), g)
    if P["brake"] > 0.01:
        for lx, ly in ((700, 898), (1500, 898)):
            gs = max(4, int(car_w * 0.46 * SS))
            g = A["glow_brake"].resize((gs, gs), Image.Resampling.BILINEAR)
            layer.paste(g, (int(round(cl + lx * s - gs / 2)),
                            int(round(ct + ly * s - gs / 2))), g)
        gs = max(4, int(car_w * 0.28 * SS))
        g = A["glow_brake"].resize((gs, gs), Image.Resampling.BILINEAR)
        layer.paste(g, (int(round(cl + 1100 * s - gs / 2)),
                        int(round(ct + 1141 * s - gs / 2))), g)

    # dust kicked up behind the rear wheels, trailing toward camera
    for i in range(10):
        ph = (P["tau"] * 0.9 + i * 0.29) % 1.0
        side = -1.0 if (i % 2 == 0) else 1.0
        dx = side * car_w * (0.30 + 0.06 * i) * SS + math.sin(P["tau"] * 1.7 + i) * car_w * 0.05 * SS
        dy = (P["car_gy"] + car_w * (0.02 + 0.16 * ph)) * SS
        ds = max(4, int(car_w * (0.22 + 0.55 * ph) * SS))
        g = A["dust"].resize((ds, ds), Image.Resampling.BILINEAR)
        layer.paste(g, (int(round(P["car_sx"] * SS + dx - ds / 2)),
                        int(round(dy - ds / 2))), g)

    for fl in P["flames"]:
        if fl <= 0.01:
            continue
        for tx in (890, 975, 1225, 1310):
            fs = max(4, int(car_w * (0.18 + 0.16 * fl) * SS))
            st = A["flame"].resize((fs, fs), Image.Resampling.BILINEAR)
            layer.paste(st, (int(round(cl + tx * s - fs / 2)),
                             int(round(ct + 1112 * s - fs / 2 + fs * 0.10))), st)

    return layer


# --------------------------------------------------------------------------
# frame
# --------------------------------------------------------------------------
def render_frame(t, A, shots, fi):
    P = make_params(t, shots)
    S = shot_cache(P, A, shots)
    fc = horizon_colors(P)

    img = render_sky(P, S)
    img = render_ground(img, P, A, fc)

    blurred = gaussian_blur(img, P["dof"] * RES)
    yy = (np.arange(H, dtype=np.float32) + 0.5)[:, None]
    wgt = (1.0 - smoothstep(P["car_gy"] - 330 * RES, P["car_gy"] + 30 * RES, yy)) * 0.58
    img = img * (1 - wgt[..., None]) + blurred * wgt[..., None]

    cx = P["car_sx"]
    gy = P["car_gy"]
    cw = P["car_w"]
    bw, bh = cw * 1.35, cw * 0.34
    x0 = int(max(0, cx - bw))
    x1 = int(min(W, cx + bw))
    y0 = int(max(0, gy - bh * 0.4))
    y1 = int(min(H, gy + bh))
    if x1 > x0 and y1 > y0:
        xs = np.arange(x0, x1, dtype=np.float32)[None, :]
        ys = np.arange(y0, y1, dtype=np.float32)[:, None]
        ee = ((xs - cx) / (cw * 0.55)) ** 2 + ((ys - (gy + cw * 0.02)) / (cw * 0.115)) ** 2
        sh = np.exp(-ee * 1.8) * 0.62
        img[y0:y1, x0:x1] *= (1 - sh[..., None])
        spill = np.exp(-(((xs - cx) / (cw * 0.70)) ** 2 + ((ys - (gy - cw * 0.03)) / (cw * 0.16)) ** 2) * 1.6)
        spill = spill * (0.02 + 0.09 * P["brake"])
        beam = np.exp(-(((xs - cx) / (cw * 0.10)) ** 2)) * np.clip((ys - gy) / (cw * 0.9), 0, 1)
        beam = beam * (0.006 + 0.022 * P["brake"])
        spill = spill + beam
        img[y0:y1, x0:x1] = 1 - (1 - img[y0:y1, x0:x1]) * (
            1 - spill[..., None] * np.array([1.0, 0.10, 0.02], np.float32)
        )

    layer = draw_objects(P, A)
    lnp = np.asarray(layer.resize((W, H), Image.Resampling.BOX), np.float32) / 255.0
    a = lnp[..., 3:4]
    img = img * (1 - a) + lnp[..., :3] * a

    img = post_process(img, P, fi)
    return np.clip(img * 255 + 0.5, 0, 255).astype(np.uint8)


# --------------------------------------------------------------------------
# audio
# --------------------------------------------------------------------------
def fft_band(x, sr, lo=None, hi=None):
    n = len(x)
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(n, 1.0 / sr)
    m = np.ones_like(f)
    if lo is not None:
        m *= 1.0 / (1.0 + (lo / np.maximum(f, 1e-6)) ** 4)
    if hi is not None:
        m *= 1.0 / (1.0 + (f / hi) ** 4)
    return np.fft.irfft(X * m, n)


def reverb(x, sr, wet=0.14):
    n = len(x)
    ir_len = int(1.6 * sr)
    rng = np.random.default_rng(7)
    ir = rng.normal(0, 1, ir_len) * np.exp(-np.arange(ir_len) / (0.40 * sr))
    ir = fft_band(ir, sr, 80, 3200)
    nfft = 1
    while nfft < n + ir_len:
        nfft <<= 1
    y = np.fft.irfft(np.fft.rfft(x, nfft) * np.fft.rfft(ir, nfft), nfft)[:n]
    scale = math.sqrt((np.mean(x * x) + 1e-12) / (np.mean(y * y) + 1e-12))
    return x + wet * y * scale


def synth_audio(path):
    sr = 48000
    n = int(DURATION * sr)
    t = np.arange(n, dtype=np.float64) / sr
    rng = np.random.default_rng(99)

    period = 1.85
    cyc = (t / period + 0.15) % 1.0
    rpm = (0.32 + 0.68 * cyc) ** 0.9
    shift = np.zeros_like(t)
    for mult in range(1, 8):
        st = mult * period - 0.15 * period
        shift += np.exp(-((t - st) / 0.05) ** 2)
    rpm *= (1.0 - 0.35 * np.clip(shift, 0, 1))
    base = 44.0 + 78.0 * rpm
    phase = 2 * np.pi * np.cumsum(base) / sr
    eng = np.zeros_like(t)
    for k in range(1, 13):
        eng += np.sin(k * phase + 0.7 * k) / (k ** 1.35)
    eng *= (0.75 + 0.25 * np.sin(2 * np.pi * 0.11 * t))
    grit = fft_band(rng.normal(0, 1, n), sr, 80, 900) * (0.5 + 0.5 * rpm)
    eng = fft_band(eng + 0.10 * grit, sr, None, 1200)

    windL = fft_band(rng.normal(0, 1, n), sr, 180, 5200)
    windR = fft_band(rng.normal(0, 1, n), sr, 180, 5200)
    wind_env = 0.7 + 0.3 * np.sin(2 * np.pi * 0.07 * t)
    windL *= wind_env
    windR *= (0.8 + 0.2 * np.sin(2 * np.pi * 0.09 * t + 1.3))

    drone = (
        np.sin(2 * np.pi * 55.0 * t)
        + 0.7 * np.sin(2 * np.pi * 82.41 * t + 0.4)
        + 0.5 * np.sin(2 * np.pi * 110.0 * t + 1.1)
        + 0.35 * np.sin(2 * np.pi * 130.81 * t + 2.0)
    )
    drone *= 0.6 + 0.4 * smoothstep(0.0, 3.0, t)
    drone = fft_band(drone, sr, None, 400)

    rt = np.clip((t - 4.3) / 1.1, 0, 1)
    riser_env = np.where((t > 4.3) & (t < 5.42), rt ** 1.6, 0.0)
    riser = fft_band(rng.normal(0, 1, n), sr, 300, 9000) * riser_env

    tt = np.clip(t - 5.4, 0, None)
    imp_freq = 30.0 + 55.0 * np.exp(-tt / 0.30)
    imp_phase = 2 * np.pi * np.cumsum(imp_freq) / sr
    impact = np.sin(imp_phase) * np.exp(-tt / 0.9)
    impact += fft_band(rng.normal(0, 1, n), sr, 25, 220) * np.exp(-tt / 0.16) * 0.5
    impact *= (t >= 5.4)

    bz = np.clip((t - 10.2) / 0.5, 0, 1) * (1 - smoothstep(10.9, 11.8, t))
    hiss = fft_band(rng.normal(0, 1, n), sr, 1800, 6500) * bz * 0.5

    mixL = eng * 0.16 + windL * 0.070 + drone * 0.050 + riser * 0.050 + impact * 0.22 + hiss * 0.020
    mixR = eng * 0.155 + windR * 0.075 + drone * 0.050 + riser * 0.050 + impact * 0.22 + hiss * 0.020
    mixL = reverb(mixL, sr, 0.15)
    mixR = reverb(mixR, sr, 0.15)
    mix = np.stack([mixL, mixR], axis=1)
    mix = np.tanh(mix * 1.15) / np.tanh(1.15)
    mix *= 0.82 / (np.max(np.abs(mix)) + 1e-9)

    f = np.clip(t / 0.35, 0, 1) * np.clip((DURATION - t) / 0.8, 0, 1)
    mix *= f[:, None]

    pcm = np.clip(mix * 32767.0, -32768, 32767).astype("<i2")
    with open(os.path.splitext(path)[0] + ".pcm", "wb") as pf:
        pf.write(pcm.tobytes())
    with wave.open(path, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm.tobytes())
    print(f"[audio] {path}", flush=True)


def ffmpeg_exe():
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        exe = shutil.which("ffmpeg")
        if exe:
            return exe
        raise RuntimeError("ffmpeg not found; pip install imageio-ffmpeg")


def mux(video_in, audio_in, video_out):
    pcm = os.path.splitext(audio_in)[0] + ".pcm"
    subprocess.run(
        [ffmpeg_exe(), "-y", "-i", video_in,
         "-f", "s16le", "-ar", "48000", "-ac", "2", "-i", pcm,
         "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", video_out],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )


# --------------------------------------------------------------------------
# video
# --------------------------------------------------------------------------
def render_video(A, shots, outdir, audio=True, jobs=1, start=0.0, duration=DURATION):
    nframes = int(round(duration * FPS))
    if jobs > 1:
        return render_video_parallel(A, shots, outdir, audio=audio, jobs=jobs,
                                     start=start, duration=duration)
    full = abs(duration - DURATION) < 1e-6 and abs(start) < 1e-6
    tmp_video = os.path.join(outdir, "video_only.mp4")
    final_video = os.path.join(outdir, "apex_racing.mp4" if full else "test_clip.mp4")
    cmd = [
        ffmpeg_exe(), "-y",
        "-f", "rawvideo", "-pix_fmt", "rgb24",
        "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
        "-an",
        "-c:v", "libx264", "-preset", "medium", "-crf", "16",
        "-pix_fmt", "yuv420p", "-movflags", "+faststart",
        "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
        tmp_video,
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    t0 = time.time()
    try:
        for i in range(nframes):
            frame = render_frame(start + i / FPS, A, shots, int(round((start + i / FPS) * FPS)))
            proc.stdin.write(np.ascontiguousarray(frame).tobytes())
            if i % 12 == 0 or i == nframes - 1:
                el = time.time() - t0
                eta = el / (i + 1) * (nframes - i - 1)
                print(f"[video] frame {i + 1}/{nframes}  elapsed {el:5.1f}s  eta {eta:5.1f}s", flush=True)
    finally:
        proc.stdin.close()
        proc.wait()
    if proc.returncode != 0:
        raise RuntimeError("ffmpeg failed while encoding")

    if audio:
        wav = os.path.join(outdir, "soundtrack.wav")
        synth_audio(wav)
        mux(tmp_video, wav, final_video)
        print(f"[done] {final_video}", flush=True)
    else:
        shutil.move(tmp_video, final_video)
        print(f"[done] {final_video}", flush=True)


def render_video_parallel(A, shots, outdir, audio=True, jobs=4, start=0.0, duration=DURATION):
    import multiprocessing as mp
    nframes = int(round(duration * FPS))
    full = abs(duration - DURATION) < 1e-6 and abs(start) < 1e-6
    tmp_video = os.path.join(outdir, "video_only.mp4")
    final_video = os.path.join(outdir, "apex_racing.mp4" if full else "test_clip.mp4")
    adir = os.path.join(outdir, "_assets")
    save_assets(A, adir)
    print(f"[pool] {jobs} workers, {nframes} frames", flush=True)

    cmd = [
        ffmpeg_exe(), "-y",
        "-f", "rawvideo", "-pix_fmt", "rgb24",
        "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
        "-an",
        "-c:v", "libx264", "-preset", "medium", "-crf", "16",
        "-pix_fmt", "yuv420p", "-movflags", "+faststart",
        "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
        tmp_video,
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    t0 = time.time()
    ctx = mp.get_context("spawn")
    try:
        with ctx.Pool(processes=jobs, initializer=_worker_init,
                      initargs=(adir, shots, W, H, RES, SS, start)) as pool:
            for i, frame in enumerate(pool.imap(_worker_frame, range(nframes), chunksize=1)):
                proc.stdin.write(np.ascontiguousarray(frame).tobytes())
                if i % 12 == 0 or i == nframes - 1:
                    el = time.time() - t0
                    eta = el / (i + 1) * (nframes - i - 1)
                    print(f"[video] frame {i + 1}/{nframes}  elapsed {el:5.1f}s  eta {eta:5.1f}s", flush=True)
    finally:
        proc.stdin.close()
        proc.wait()
    if proc.returncode != 0:
        raise RuntimeError("ffmpeg failed while encoding")

    if audio:
        wav = os.path.join(outdir, "soundtrack.wav")
        synth_audio(wav)
        mux(tmp_video, wav, final_video)
        print(f"[done] {final_video}", flush=True)
    else:
        shutil.move(tmp_video, final_video)
        print(f"[done] {final_video}", flush=True)


# --------------------------------------------------------------------------
def main():
    global W, H, RES
    ap = argparse.ArgumentParser(description="Procedural cinematic racing shot")
    ap.add_argument("--scale", type=float, default=1.0)
    ap.add_argument("--stills", type=float, nargs="*")
    ap.add_argument("--no-audio", action="store_true")
    ap.add_argument("--jobs", type=int, default=min(6, max(1, (os.cpu_count() or 4) - 1)))
    ap.add_argument("--start", type=float, default=0.0)
    ap.add_argument("--duration", type=float, default=DURATION)
    ap.add_argument("--outdir", default=None)
    args = ap.parse_args()

    W = int(round(BASE_W * args.scale))
    H = int(round(BASE_H * args.scale))
    RES = W / float(BASE_W)
    global SS
    SS = 2.0 if W <= 1280 else 1.5

    here = os.path.dirname(os.path.abspath(__file__))
    outdir = args.outdir or os.path.join(here, "out")
    os.makedirs(outdir, exist_ok=True)

    shots = build_shots()
    A = build_assets(outdir)

    if args.stills is not None:
        times = args.stills if args.stills else [1.0, 3.0, 6.5, 9.5, 11.2]
        for t in times:
            t0 = time.time()
            frame = render_frame(float(t), A, shots, int(round(t * FPS)))
            path = os.path.join(outdir, f"still_{float(t):05.2f}.png")
            Image.fromarray(frame).save(path)
            print(f"[still] {path}  ({time.time() - t0:.2f}s)", flush=True)
        return

    render_video(A, shots, outdir, audio=not args.no_audio, jobs=max(1, args.jobs),
                 start=args.start, duration=args.duration)


if __name__ == "__main__":
    main()
