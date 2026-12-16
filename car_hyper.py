#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Procedural rear-view hypercar sprite for the coastal scene.

Painted with numpy + Pillow. Supports a few paint presets used for the hero
car and the AI traffic ahead.
"""

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from car_art import _chaikin, _dilate, _erode, _blur, _value_noise

PALETTES = {
    "red": dict(
        top=(0.78, 0.045, 0.028),
        mid=(0.52, 0.010, 0.008),
        low=(0.14, 0.002, 0.002),
        rim=(1.00, 0.62, 0.38),
    ),
    "yellow": dict(
        top=(1.00, 0.76, 0.15),
        mid=(0.84, 0.52, 0.035),
        low=(0.26, 0.12, 0.008),
        rim=(1.00, 0.88, 0.55),
    ),
    "blue": dict(
        top=(0.16, 0.42, 0.95),
        mid=(0.035, 0.14, 0.55),
        low=(0.006, 0.020, 0.10),
        rim=(0.70, 0.85, 1.00),
    ),
    "silver": dict(
        top=(0.86, 0.88, 0.92),
        mid=(0.48, 0.50, 0.54),
        low=(0.10, 0.11, 0.13),
        rim=(1.00, 0.92, 0.78),
    ),
}


def build_car_sprite(paint="red", seed=7):
    CW, CH = 2400, 1500
    CX = 1200.0
    GROUND = 1495.0
    TIRE_R = 295.0
    TIRE_Y = GROUND - TIRE_R
    ARCH_R = 315.0
    TIRE_X = (430.0, 1970.0)
    pal = PALETTES[paint]

    def mask(pts, smooth=2):
        p = _chaikin(pts, smooth, True)
        im = Image.new("L", (CW, CH), 0)
        ImageDraw.Draw(im).polygon([(float(x), float(y)) for x, y in p], fill=255)
        return np.asarray(im, np.float32) / 255.0

    half = [
        (0, 380), (300, 380), (340, 396), (390, 432), (440, 476),
        (485, 522), (520, 568), (548, 614), (575, 660), (610, 702),
        (655, 738), (715, 766), (785, 790), (860, 812), (930, 838),
        (988, 872), (1030, 914), (1055, 964), (1066, 1020), (1068, 1082),
        (1064, 1140), (1055, 1192), (1040, 1238), (1018, 1275),
        (988, 1300), (948, 1320), (896, 1334), (830, 1344), (750, 1350), (650, 1355), (0, 1358),
    ]
    pts = [(CX + dx, y) for dx, y in half] + [(CX - dx, y) for dx, y in reversed(half)]
    body_raw = mask(pts, smooth=3)

    arch_im = Image.new("L", (CW, CH), 0)
    da = ImageDraw.Draw(arch_im)
    for cxx in TIRE_X:
        da.ellipse((cxx - ARCH_R, TIRE_Y - ARCH_R, cxx + ARCH_R, TIRE_Y + ARCH_R), fill=255)
    arch_m = np.asarray(arch_im, np.float32) / 255.0
    body_m = body_raw

    tire_im = Image.new("L", (CW, CH), 0)
    dtt = ImageDraw.Draw(tire_im)
    for cxx in TIRE_X:
        dtt.ellipse((cxx - TIRE_R, TIRE_Y - TIRE_R, cxx + TIRE_R, TIRE_Y + TIRE_R), fill=255)
    tire_m = np.asarray(tire_im, np.float32) / 255.0

    window_m = mask([(890, 420), (1510, 420), (1740, 590), (660, 590)], smooth=1)
    deck_m = mask([(800, 600), (1600, 600), (1660, 820), (740, 820)], smooth=2) * body_m
    fascia_m = mask([(380, 840), (2020, 840), (2020, 1005), (380, 1005)], smooth=1) * body_m
    bumper_m = mask([(360, 1000), (2040, 1000), (2040, 1150), (360, 1150)], smooth=1) * body_m
    diff_m = mask([(700, 1170), (1700, 1170), (1670, 1350), (730, 1350)], smooth=1) * body_m
    plate_m = mask([(1050, 995), (1350, 995), (1350, 1090), (1050, 1090)], smooth=1) * body_m
    bar_m = mask([(420, 862), (1980, 862), (1980, 928), (420, 928)], smooth=1) * body_m
    rain_m = mask([(1150, 1168), (1250, 1168), (1250, 1192), (1150, 1192)], smooth=1) * body_m
    scoop_m = mask([(1080, 382), (1320, 382), (1360, 448), (1040, 448)], smooth=1)
    tail_l = mask([(560, 900), (700, 900), (700, 1040), (560, 1040)], smooth=0)
    tail_r = mask([(1700, 900), (1840, 900), (1840, 1040), (1700, 1040)], smooth=0)

    wing_im = Image.new("L", (CW, CH), 0)
    dw = ImageDraw.Draw(wing_im)
    blade = [(280, 552), (760, 566), (1200, 572), (1640, 566), (2120, 552),
             (2120, 626), (1640, 646), (1200, 650), (760, 646), (280, 626)]
    dw.polygon([(float(x), float(y)) for x, y in _chaikin(blade, 2)], fill=255)
    for x0, x1 in ((215, 300), (2100, 2185)):
        dw.rounded_rectangle((x0, 500, x1, 706), radius=14, fill=255)
    for x0, x1 in ((805, 885), (1515, 1595)):
        dw.polygon([(x0, 810), (x1, 810), (x1 + 20, 646), (x0 + 20, 646)], fill=255)
    wing_m = np.asarray(wing_im, np.float32) / 255.0

    yy, xx = np.mgrid[0:CH, 0:CW].astype(np.float32)
    xn = (xx - CX) / 1100.0
    yn = yy / CH
    noise = _value_noise(CH, CW, 60, 40, seed + 3)
    fine = _value_noise(CH, CW, 380, 260, seed + 9)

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

    # ---------------- tyres / wheel wells ----------------
    well_col = np.zeros((CH, CW, 3), np.float32)
    well_col[:] = np.array([0.015, 0.014, 0.016], np.float32)
    over(well_col, arch_m)

    dist = np.minimum(
        np.sqrt((xx - TIRE_X[0]) ** 2 + (yy - TIRE_Y) ** 2),
        np.sqrt((xx - TIRE_X[1]) ** 2 + (yy - TIRE_Y) ** 2),
    )
    tire = np.zeros((CH, CW, 3), np.float32)
    tire[:] = np.array([0.035, 0.034, 0.038], np.float32)
    tire *= (0.70 + 0.55 * yn)[..., None]
    sidewall = np.exp(-((dist / TIRE_R - 0.87) / 0.020) ** 2)
    tire += np.array([0.11, 0.10, 0.105], np.float32)[None, None, :] * (sidewall * 0.65)[..., None]
    bead = np.exp(-((dist / TIRE_R - 0.99) / 0.012) ** 2)
    tire += np.array([0.20, 0.10, 0.05], np.float32)[None, None, :] * (bead * 0.55)[..., None]
    tire += np.array([0.09, 0.075, 0.08], np.float32)[None, None, :] * (
        np.clip((xn + 0.2) / 1.4, 0, 1)[..., None] * 0.25
    )
    tire_edge = _blur(np.clip((tire_m - _erode(tire_m, 9)) * 2.6, 0, 1), 1.2)
    tire += np.array([0.55, 0.34, 0.18], np.float32)[None, None, :] * (tire_edge * 0.25)[..., None]
    over(tire, tire_m)

    # ---------------- paint ----------------
    stops = [
        (0.22, pal["top"]),
        (0.34, tuple(0.75 * np.array(pal["top"]) + 0.25 * np.array(pal["mid"]))),
        (0.50, pal["mid"]),
        (0.68, tuple(0.55 * np.array(pal["mid"]) + 0.45 * np.array(pal["low"]))),
        (0.84, pal["low"]),
        (1.00, tuple(0.55 * np.array(pal["low"]))),
    ]
    body = grad_stops(np.clip(yn, 0, 1), stops)

    # glossy sky reflection on the upper surfaces
    sky = np.clip((0.56 - yn) / 0.30, 0, 1) ** 1.6
    body += np.array([0.10, 0.17, 0.25], np.float32)[None, None, :] * sky[..., None] * 0.85

    # clear-coat specular blobs (sun from the left / above)
    def blob(cx, cy, sx, sy, amt):
        return amt * np.exp(-(((xx - cx) / sx) ** 2 + ((yy - cy) / sy) ** 2))

    spec = (
        blob(250, 950, 340, 190, 0.70)
        + blob(850, 600, 260, 70, 0.50)
        + blob(2160, 980, 320, 180, 0.45)
        + blob(1500, 700, 340, 60, 0.40)
        + blob(1180, 565, 260, 34, 0.55)
    )
    body += np.array([1.0, 0.92, 0.80], np.float32)[None, None, :] * spec[..., None]

    edge = _blur(np.clip((body_m - _erode(body_m, 9)) * 2.4, 0, 1), 1.4)
    top_w = np.clip((0.52 - yn) / 0.44, 0, 1) ** 1.4
    left_w = np.clip((-xn + 0.25) / 1.25, 0, 1) ** 1.2
    right_w = np.clip((xn + 0.15) / 1.2, 0, 1) ** 1.2
    body += np.array(pal["rim"], np.float32)[None, None, :] * (
        edge * (0.95 * top_w + 0.9 * left_w)
    )[..., None] * 1.05
    body += np.array([0.55, 0.78, 1.0], np.float32)[None, None, :] * (
        edge * right_w * 0.35
    )[..., None]
    body *= (0.95 + 0.10 * noise)[..., None]

    # a bright horizontal reflection band from the sky/horizon
    band = np.exp(-((yy - 660) / 11) ** 2) * (0.4 + 0.6 * np.clip((xx - 350) / 1700, 0, 1))
    body += np.array([1.0, 0.9, 0.75], np.float32)[None, None, :] * (band * 0.18)[..., None]

    body = np.clip(body, 0, 1)
    over(body, body_m)

    # ---------------- black engine deck ----------------
    deck = np.zeros((CH, CW, 3), np.float32)
    deck[:] = np.array([0.030, 0.031, 0.036], np.float32)
    deck += 0.012 * (0.5 + 0.5 * fine)[..., None]
    over(deck, deck_m)

    # ---------------- rear window ----------------
    win_stops = [
        (0.00, (0.03, 0.06, 0.11)),
        (0.35, (0.05, 0.10, 0.18)),
        (0.65, (0.12, 0.17, 0.25)),
        (0.85, (0.45, 0.40, 0.36)),
        (1.00, (0.85, 0.62, 0.38)),
    ]
    wy = np.clip((yy - 420.0) / (590.0 - 420.0), 0, 1)
    win = grad_stops(wy, win_stops)
    cloud = (
        np.exp(-(((xx - 1050) / 260) ** 2 + ((yy - 500) / 42) ** 2)) * 0.35
        + np.exp(-(((xx - 1450) / 300) ** 2 + ((yy - 545) / 32) ** 2)) * 0.22
    )
    win += np.array([0.9, 0.95, 1.0], np.float32)[None, None, :] * cloud[..., None]
    sunst = np.exp(-(((xx - 860) / 180) ** 2 + ((yy - 470) / 60) ** 2))
    win += np.array([1.0, 0.85, 0.55], np.float32)[None, None, :] * (sunst * 0.55)[..., None]
    we = np.clip((window_m - _erode(window_m, 7)) * 3, 0, 1)
    win = win * (1 - we[..., None] * 0.9) + np.array([0.015, 0.015, 0.018], np.float32)[
        None, None, :
    ] * (we[..., None] * 0.9)
    over(win, window_m)

    # ---------------- fascia / bumper ----------------
    fascia_col = np.array([0.035, 0.012, 0.012], np.float32)[None, None, :] * np.ones_like(rgb)
    fascia_col *= (0.8 + 0.3 * np.clip((xx - 380) / 1640, 0, 1))[..., None]
    over(fascia_col, fascia_m)

    bumper_col = np.zeros((CH, CW, 3), np.float32)
    bumper_col[:] = np.array([0.020, 0.020, 0.023], np.float32)
    over(bumper_col, bumper_m)

    diff_col = np.zeros((CH, CW, 3), np.float32)
    diff_col[:] = np.array([0.018, 0.018, 0.021], np.float32)
    diff_col += 0.010 * (0.5 + 0.5 * fine)[..., None]
    over(diff_col, diff_m)

    # ---------------- wing (carbon) ----------------
    wing_col = np.zeros((CH, CW, 3), np.float32)
    wing_col[:] = np.array([0.032, 0.033, 0.040], np.float32)
    wing_col += 0.010 * (0.5 + 0.5 * fine)[..., None]
    we2 = _blur(np.clip((wing_m - _erode(wing_m, 7)) * 3, 0, 1), 1.0)
    wing_col += np.array([0.90, 0.85, 0.75], np.float32)[None, None, :] * (we2 * np.clip((710 - yy) / 100, 0, 1))[..., None] * 0.85
    wing_col += np.array([0.55, 0.30, 0.15], np.float32)[None, None, :] * (
        np.exp(-((yy - 612) / 4) ** 2) * 0.4
    )[..., None]
    over(wing_col, wing_m)

    # ---------------- plate ----------------
    plate = np.zeros((CH, CW, 3), np.float32)
    plate[:] = np.array([0.74, 0.75, 0.72], np.float32)
    over(plate, plate_m)

    # ---------------- lights ----------------
    hot = np.exp(-((xx - 500) / 110) ** 2) + np.exp(-((xx - 1900) / 110) ** 2) + 0.35
    lens = bar_m
    core = lens * hot
    glow = _blur(lens, 14)
    glow2 = _blur(lens, 52)
    rgb += np.array([1.0, 0.09, 0.03], np.float32)[None, None, :] * (lens * 1.35)[..., None]
    rgb += np.array([1.0, 0.45, 0.22], np.float32)[None, None, :] * (core * 0.85)[..., None]
    rgb += np.array([0.95, 0.06, 0.02], np.float32)[None, None, :] * (glow * 0.85)[..., None]
    rgb += np.array([0.55, 0.03, 0.01], np.float32)[None, None, :] * (glow2 * 0.55)[..., None]
    rgb += np.array([1.0, 0.12, 0.05], np.float32)[None, None, :] * (rain_m * 2.1)[..., None]

    rgb = np.clip(rgb, 0, 1.8)

    # ---------------- crisp details ----------------
    art = Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8), "RGB")
    d = ImageDraw.Draw(art)

    # plate border + characters
    d.rounded_rectangle((1050, 995, 1350, 1090), radius=8, outline=(22, 22, 20), width=3)
    for i in range(6):
        x = 1080 + i * 40
        d.rounded_rectangle((x, 1018, x + 24, 1062), radius=4, fill=(38, 38, 34))

    # engine cover: central carbon panel, silver trim, angled vents
    d.polygon([(860, 700), (1540, 700), (1620, 800), (780, 800)], fill=(10, 10, 12))
    d.line((860, 700, 1540, 700), fill=(150, 145, 132), width=4)
    d.line((780, 800, 1620, 800), fill=(120, 116, 106), width=3)
    for i in range(4):
        y = 722 + i * 18
        d.line((950, y, 1450, y + 8), fill=(34, 33, 34), width=7)
        d.line((950, y + 1, 1450, y + 9), fill=(92, 88, 80), width=1)
    d.line((1200, 610, 1200, 700), fill=(60, 58, 55), width=4)

    # door / quarter panel seams
    d.line([(420, 800), (500, 900), (560, 1050), (620, 1160)], fill=(30, 4, 4), width=4)
    d.line([(1980, 800), (1900, 900), (1840, 1050), (1780, 1160)], fill=(30, 4, 4), width=4)
    d.line((380, 842, 2020, 842), fill=(10, 10, 12), width=4)
    d.line((360, 1002, 2040, 1002), fill=(8, 8, 10), width=3)

    # rear fascia mesh
    for y in range(945, 990, 7):
        d.line((620, y, 980, y), fill=(10, 10, 12), width=2)
        d.line((1420, y, 1780, y), fill=(10, 10, 12), width=2)

    # chrome exhaust tips
    for ex in (1000, 1400):
        d.ellipse((ex - 64, 1078, ex + 64, 1206), fill=(8, 8, 10))
        d.ellipse((ex - 54, 1088, ex + 54, 1196), fill=(176, 178, 180))
        d.ellipse((ex - 45, 1097, ex + 45, 1187), fill=(38, 38, 40))
        d.ellipse((ex - 34, 1108, ex + 34, 1176), fill=(8, 8, 9))
        d.ellipse((ex - 16, 1126, ex + 16, 1158), fill=(34, 26, 20))

    # diffuser fins
    for fx in range(770, 1660, 95):
        d.line((fx, 1190, fx + 14, 1340), fill=(5, 5, 7), width=8)
        d.line((fx + 9, 1190, fx + 23, 1340), fill=(64, 56, 46), width=1)

    # wing end plate accents
    d.line((292, 520, 292, 690), fill=(160, 40, 20), width=5)
    d.line((2108, 520, 2108, 690), fill=(160, 40, 20), width=5)
    d.line((292, 566, 2108, 566), fill=(170, 164, 150), width=4)

    # roof scoop + antenna
    d.polygon([(1086, 386), (1314, 386), (1350, 446), (1050, 446)], fill=(12, 12, 14))
    d.line((1086, 386, 1314, 386), fill=(110, 100, 82), width=2)
    d.line((1188, 450, 1188, 398), fill=(8, 8, 10), width=3)

    # tow strap / accent
    d.rounded_rectangle((840, 1170, 900, 1206), radius=4, fill=(220, 40, 20))

    rgb = np.asarray(art, np.float32) / 255.0

    # slight light wrap
    halo = _blur(np.clip(_dilate(body_raw, 17) - body_raw, 0, 1), 8)
    wrap_a = halo * 0.05
    wrap_col = np.broadcast_to(np.array([0.9, 0.7, 0.5], np.float32), (CH, CW, 3)).copy()
    outa = alpha + wrap_a * (1 - alpha)
    outrgb = (rgb * alpha[..., None] + wrap_col * wrap_a[..., None] * (1 - alpha[..., None])) / np.maximum(
        outa[..., None], 1e-6
    )
    outrgb[outa < 1e-5] = 0

    rgba = np.zeros((CH, CW, 4), np.uint8)
    rgba[..., :3] = np.clip(outrgb * 255, 0, 255).astype(np.uint8)
    rgba[..., 3] = np.clip(outa * 255, 0, 255).astype(np.uint8)
    return Image.fromarray(rgba, "RGBA")
