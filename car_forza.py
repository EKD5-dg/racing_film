#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Procedural rear-view race car sprite, painted with numpy + Pillow."""

import numpy as np
from PIL import Image, ImageDraw, ImageFilter


def _chaikin(pts, iterations=2, closed=True):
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


def _erode(mask, size=9):
    im = Image.fromarray((np.clip(mask, 0, 1) * 255).astype(np.uint8))
    im = im.filter(ImageFilter.MinFilter(int(size)))
    return np.asarray(im, dtype=np.float32) / 255.0


def _dilate(mask, size=9):
    im = Image.fromarray((np.clip(mask, 0, 1) * 255).astype(np.uint8))
    im = im.filter(ImageFilter.MaxFilter(int(size)))
    return np.asarray(im, dtype=np.float32) / 255.0


def _blur(arr, radius):
    im = Image.fromarray((np.clip(arr, 0, 1) * 255).astype(np.uint8))
    im = im.filter(ImageFilter.GaussianBlur(max(0.0, float(radius))))
    return np.asarray(im, dtype=np.float32) / 255.0


def _value_noise(h, w, cx, cy, seed):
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


def build_car_sprite(seed=5):
    CW, CH = 2200, 1400
    CX = 1100.0
    GROUND = 1395.0
    TIRE_R = 242.0
    TIRE_Y = GROUND - TIRE_R
    ARCH_R = 252.0
    TIRE_X = (360.0, 1840.0)

    def mask(pts, smooth=2):
        p = _chaikin(pts, smooth, True)
        im = Image.new("L", (CW, CH), 0)
        ImageDraw.Draw(im).polygon([(float(x), float(y)) for x, y in p], fill=255)
        return np.asarray(im, np.float32) / 255.0

    half = [
        (0, 300), (380, 300), (400, 304), (424, 326), (444, 366),
        (458, 414), (468, 464), (474, 514), (480, 560), (488, 600),
        (505, 630), (545, 655), (600, 675), (665, 690),
        (730, 705), (800, 722), (870, 745), (930, 772), (975, 805),
        (1000, 845), (1015, 890), (1022, 940), (1022, 995), (1015, 1048),
        (1000, 1098), (978, 1140), (948, 1172), (905, 1192),
        (848, 1206), (760, 1214), (640, 1219), (0, 1222),
    ]
    pts = [(CX + dx, y) for dx, y in half] + [(CX - dx, y) for dx, y in reversed(half)]
    body_raw = mask(pts, smooth=3)

    arch_im = Image.new("L", (CW, CH), 0)
    da = ImageDraw.Draw(arch_im)
    for cxx in TIRE_X:
        da.ellipse((cxx - ARCH_R, TIRE_Y - ARCH_R, cxx + ARCH_R, TIRE_Y + ARCH_R), fill=255)
    arch_m = np.asarray(arch_im, np.float32) / 255.0
    body_m = body_raw * (1 - arch_m)

    tire_im = Image.new("L", (CW, CH), 0)
    dt = ImageDraw.Draw(tire_im)
    for cxx in TIRE_X:
        dt.ellipse((cxx - TIRE_R, TIRE_Y - TIRE_R, cxx + TIRE_R, TIRE_Y + TIRE_R), fill=255)
    tire_m = np.asarray(tire_im, np.float32) / 255.0

    window_m = mask([(800, 360), (1400, 360), (1560, 596), (640, 596)], smooth=1)
    fascia_m = mask([(400, 860), (1800, 860), (1800, 1120), (400, 1120)], smooth=1) * body_m
    bumper_m = mask([(370, 1080), (1830, 1080), (1830, 1217), (370, 1217)], smooth=1) * body_m
    diff_m = mask([(720, 1150), (1480, 1150), (1455, 1224), (745, 1224)], smooth=1) * body_m
    bar_m = mask([(600, 880), (1600, 880), (1600, 918), (600, 918)], smooth=1) * body_m
    plate_m = mask([(985, 982), (1215, 982), (1215, 1066), (985, 1066)], smooth=1) * body_m
    rain_m = mask([(1055, 1132), (1145, 1132), (1145, 1150), (1055, 1150)], smooth=1) * body_m

    wing_im = Image.new("L", (CW, CH), 0)
    dw = ImageDraw.Draw(wing_im)
    blade = [(460, 636), (780, 646), (1100, 648), (1420, 646), (1740, 636),
             (1740, 702), (1420, 716), (1100, 718), (780, 716), (460, 702)]
    dw.polygon([(float(x), float(y)) for x, y in _chaikin(blade, 2)], fill=255)
    dw.rounded_rectangle((418, 590, 488, 748), radius=12, fill=255)
    dw.rounded_rectangle((1712, 590, 1782, 748), radius=12, fill=255)
    dw.rounded_rectangle((820, 700, 866, 806), radius=8, fill=255)
    dw.rounded_rectangle((1334, 700, 1380, 806), radius=8, fill=255)
    wing_m = np.asarray(wing_im, np.float32) / 255.0

    yy, xx = np.mgrid[0:CH, 0:CW].astype(np.float32)
    xn = (xx - CX) / 1100.0
    yn = yy / CH
    noise = _value_noise(CH, CW, 52, 34, seed + 3)

    rgb = np.zeros((CH, CW, 3), np.float32)
    alpha = np.zeros((CH, CW), np.float32)

    def over(l_rgb, l_a):
        nonlocal rgb, alpha
        outa = l_a + alpha * (1 - l_a)
        rgb = (l_rgb * l_a[..., None] + rgb * alpha[..., None] * (1 - l_a[..., None])) / np.maximum(
            outa[..., None], 1e-6
        )
        alpha = outa

    def grad_stops(tv, stops):
        ps = np.array([s[0] for s in stops], np.float32)
        cs = np.array([s[1] for s in stops], np.float32)
        out = np.empty(tv.shape + (3,), np.float32)
        for k in range(3):
            out[..., k] = np.interp(tv, ps, cs[:, k])
        return out

    well_col = np.zeros((CH, CW, 3), np.float32)
    well_col[:] = np.array([0.004, 0.004, 0.006], np.float32)
    over(well_col, arch_m)

    dist = np.minimum(
        np.sqrt((xx - TIRE_X[0]) ** 2 + (yy - TIRE_Y) ** 2),
        np.sqrt((xx - TIRE_X[1]) ** 2 + (yy - TIRE_Y) ** 2),
    )
    tire_col = np.zeros((CH, CW, 3), np.float32)
    tire_col[:] = np.array([0.020, 0.021, 0.025], np.float32)
    tire_col *= (0.72 + 0.50 * yn)[..., None]
    sidewall = np.exp(-((dist / TIRE_R - 0.86) / 0.020) ** 2)
    tire_col += np.array([0.075, 0.071, 0.075], np.float32)[None, None, :] * (sidewall * 0.65)[..., None]
    bead = np.exp(-((dist / TIRE_R - 0.985) / 0.014) ** 2)
    tire_col += np.array([0.13, 0.08, 0.045], np.float32)[None, None, :] * (bead * 0.45)[..., None]
    smear = 0.5 + 0.5 * np.sin(xx * 0.031 + yy * 0.15)
    tire_col += (smear * 0.006)[..., None]
    tire_col += np.array([0.05, 0.022, 0.008], np.float32)[None, None, :] * (
        np.clip((yn - 0.91) / 0.09, 0, 1) ** 2
    )[..., None]
    tire_edge = _blur(np.clip((tire_m - _erode(tire_m, 9)) * 2.2, 0, 1), 1.5)
    tire_top = np.clip((TIRE_Y - yy + 60) / 180.0, 0, 1)
    tire_col += np.array([0.55, 0.22, 0.07], np.float32)[None, None, :] * (
        tire_edge * tire_top * 0.45
    )[..., None]
    over(tire_col, tire_m)

    body_stops = [
        (0.18, (0.500, 0.032, 0.022)),
        (0.34, (0.360, 0.018, 0.012)),
        (0.50, (0.220, 0.008, 0.006)),
        (0.66, (0.110, 0.003, 0.002)),
        (0.82, (0.050, 0.001, 0.001)),
        (1.00, (0.018, 0.0005, 0.0005)),
    ]
    body_col = grad_stops(np.clip(yn, 0, 1), body_stops)
    edge = np.clip((body_m - _erode(body_m, 9)) * 2.6, 0, 1)
    edge = _blur(edge, 1.5)
    top_w = np.clip((0.50 - yn) / 0.46, 0, 1) ** 1.5
    right_w = np.clip((xn + 0.35) / 1.35, 0, 1) ** 1.3
    warmw = np.clip(0.85 * top_w + 0.75 * right_w * (0.35 + 0.65 * top_w), 0, 1.2)
    coolw = np.clip(0.70 * (1 - np.clip((xn + 0.55) / 1.15, 0, 1)) + 0.12, 0, 1.0)
    body_col += np.array([1.0, 0.37, 0.12], np.float32)[None, None, :] * (edge * warmw)[..., None] * 1.35
    body_col += np.array([0.32, 0.60, 0.98], np.float32)[None, None, :] * (edge * coolw)[..., None] * 0.40
    body_col *= (0.94 + 0.12 * noise)[..., None]

    def blob(cx, cy, sx, sy, amt):
        return amt * np.exp(-(((xx - cx) / sx) ** 2 + ((yy - cy) / sy) ** 2))

    body_col += np.array([0.55, 0.26, 0.12], np.float32)[None, None, :] * (
        blob(300, 940, 210, 250, 0.07) + blob(1900, 940, 210, 250, 0.09)
    )[..., None]
    body_col += np.array([0.30, 0.45, 0.65], np.float32)[None, None, :] * (
        blob(1100, 330, 250, 50, 0.06)
    )[..., None]

    deck_shadow = np.clip((yy - 600) / 14, 0, 1) * np.clip((660 - yy) / 14, 0, 1)
    body_col *= (1 - 0.22 * deck_shadow)[..., None]
    body_col *= (1 + 0.16 * np.exp(-((yy - 620) / 40) ** 2))[..., None]
    body_col *= (1 - 0.30 * np.exp(-((yy - 790) / 26) ** 2))[..., None]
    crease = np.exp(-((yy - 806) / 9) ** 2)
    body_col *= (1 - 0.26 * crease)[..., None]
    body_col += np.array([1.0, 0.45, 0.16], np.float32)[None, None, :] * (
        np.exp(-((yy - 792) / 3.0) ** 2) * 0.12
    )[..., None]
    body_col = np.clip(body_col, 0, 1)

    arch_edge = np.clip((arch_m - _erode(arch_m, 11)) * 2.0, 0, 1)
    arch_edge = _blur(arch_edge, 2.0) * body_raw
    arch_top = np.clip((TIRE_Y + 40 - yy) / 200.0, 0, 1)
    body_col += np.array([1.0, 0.44, 0.15], np.float32)[None, None, :] * (
        arch_edge * arch_top * 0.65
    )[..., None]
    body_col = np.clip(body_col, 0, 1)
    over(body_col, body_m)

    win_stops = [
        (0.00, (0.010, 0.011, 0.018)),
        (0.30, (0.016, 0.018, 0.028)),
        (0.62, (0.032, 0.036, 0.050)),
        (0.86, (0.090, 0.100, 0.125)),
        (1.00, (0.170, 0.180, 0.205)),
    ]
    wy = np.clip((yy - 360.0) / (596.0 - 360.0), 0, 1)
    win_col = grad_stops(wy, win_stops)
    hotspot = np.exp(-(((xx - 1160) / 380) ** 2 + ((yy - 560) / 70) ** 2))
    win_col += np.array([0.55, 0.70, 0.95], np.float32)[None, None, :] * (hotspot * 0.10)[..., None]
    for sy in (470, 530):
        streak = np.exp(-((yy - sy) / 11) ** 2) * (0.4 + 0.6 * np.clip((xx - 560) / 1200, 0, 1))
        win_col += 0.05 * streak[..., None]
    band = np.clip((yy - 574) / 6, 0, 1) * np.clip((606 - yy) / 6, 0, 1)
    win_col *= (1 - 0.55 * band)[..., None]
    w_edge = np.clip((window_m - _erode(window_m, 7)) * 3, 0, 1)
    win_col = win_col * (1 - w_edge[..., None] * 0.85) + np.array([0.008, 0.010, 0.014], np.float32)[
        None, None, :
    ] * (w_edge[..., None] * 0.85)
    over(win_col, window_m)

    over(body_col * 0.55 + np.array([0.003, 0.003, 0.004], np.float32)[None, None, :], fascia_m)
    over(body_col * 0.26 + np.array([0.002, 0.002, 0.0025], np.float32)[None, None, :], bumper_m)

    diff_col = np.zeros((CH, CW, 3), np.float32)
    diff_col[:] = np.array([0.006, 0.006, 0.008], np.float32)
    diff_col += 0.012 * (0.5 + 0.5 * noise)[..., None]
    over(diff_col, diff_m)

    wing_col = body_col * 0.22 + np.array([0.022, 0.022, 0.028], np.float32)
    w_edge = np.clip((wing_m - _erode(wing_m, 5)) * 3, 0, 1)
    w_edge = _blur(w_edge, 1.0)
    top_band = np.clip((714 - yy) / 70, 0, 1)
    wing_col += np.array([1.0, 0.44, 0.16], np.float32)[None, None, :] * (w_edge * top_band)[..., None] * 0.75
    wing_col = np.clip(wing_col, 0, 1)
    over(wing_col, wing_m)

    plate_col = np.zeros((CH, CW, 3), np.float32)
    plate_col[:] = np.array([0.30, 0.29, 0.25], np.float32)
    plate_col *= (0.72 + 0.32 * (1 - np.clip(yn, 0, 1)))[..., None]
    over(plate_col, plate_m)

    hot = np.exp(-((xx - 740) / 95) ** 2) + np.exp(-((xx - 1460) / 95) ** 2)
    lens = bar_m
    core = lens * np.clip(hot, 0, 1.3)
    glow = _blur(lens, 12)
    glow2 = _blur(lens, 40)
    rgb += np.array([0.95, 0.045, 0.010], np.float32)[None, None, :] * (lens * 1.15)[..., None]
    rgb += np.array([1.0, 0.26, 0.050], np.float32)[None, None, :] * (core * 0.55)[..., None]
    rgb += np.array([0.70, 0.035, 0.008], np.float32)[None, None, :] * (glow * 0.70)[..., None]
    rgb += np.array([0.35, 0.015, 0.004], np.float32)[None, None, :] * (glow2 * 0.18)[..., None]
    rgb += np.array([1.0, 0.09, 0.035], np.float32)[None, None, :] * (rain_m * 1.7)[..., None]
    centre_dim = 1.0 - 0.55 * np.exp(-((xx - 1100) / 90) ** 2)
    rgb *= centre_dim[..., None]

    rgb = np.clip(rgb, 0, 1.5)

    art = Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8), "RGB")
    d = ImageDraw.Draw(art)

    d.rounded_rectangle((985, 982, 1215, 1066), radius=10, outline=(12, 12, 11), width=3)
    for i in range(6):
        x = 1002 + i * 34
        d.rounded_rectangle((x, 1006, x + 20, 1040), radius=5, fill=(64, 61, 52))

    for ex in (860, 945, 1255, 1340):
        d.ellipse((ex - 27, 1082, ex + 27, 1136), fill=(6, 6, 8))
        d.ellipse((ex - 20, 1089, ex + 20, 1129), fill=(20, 18, 16))
        d.ellipse((ex - 11, 1099, ex + 11, 1119), fill=(23, 13, 7))

    for fx in range(760, 1450, 78):
        d.line((fx, 1160, fx + 7, 1222), fill=(5, 5, 7), width=6)
        d.line((fx + 6, 1160, fx + 13, 1222), fill=(38, 28, 20), width=1)

    d.line((420, 862, 1780, 862), fill=(5, 5, 7), width=4)
    d.line((400, 1082, 1800, 1082), fill=(4, 4, 6), width=3)
    for vx in (640, 730, 1470, 1560):
        d.rounded_rectangle((vx, 1088, vx + 38, 1100), radius=5, fill=(6, 6, 8))

    win_pts = [(float(x), float(y)) for x, y in _chaikin([(800, 360), (1400, 360), (1560, 596), (640, 596)], 1, True)]
    d.line(win_pts + [win_pts[0]], fill=(5, 5, 8), width=5)

    d.line((450, 606, 450, 730), fill=(170, 68, 22), width=5)
    d.line((1750, 606, 1750, 730), fill=(170, 68, 22), width=5)
    d.line((478, 650, 1722, 650), fill=(110, 56, 28), width=3)

    d.polygon([(1086, 360), (1114, 360), (1106, 322)], fill=(9, 9, 12))
    d.rounded_rectangle((1058, 1133, 1142, 1149), radius=7, fill=(255, 42, 14))

    rgb = np.asarray(art, np.float32) / 255.0

    halo = _blur(np.clip(_dilate(body_raw, 15) - body_raw, 0, 1), 7)
    wrap_col = np.broadcast_to(np.array([0.50, 0.20, 0.08], np.float32), (CH, CW, 3)).copy()
    wrap_a = halo * 0.035
    outa = alpha + wrap_a * (1 - alpha)
    outrgb = (rgb * alpha[..., None] + wrap_col * wrap_a[..., None] * (1 - alpha[..., None])) / np.maximum(
        outa[..., None], 1e-6
    )
    outrgb[outa < 1e-5] = 0

    rgba = np.zeros((CH, CW, 4), np.uint8)
    rgba[..., :3] = np.clip(outrgb * 255, 0, 255).astype(np.uint8)
    rgba[..., 3] = np.clip(outa * 255, 0, 255).astype(np.uint8)
    return Image.fromarray(rgba, "RGBA")
