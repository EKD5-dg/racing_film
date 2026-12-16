#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Procedural hypercar rear sprite, Forza-inspired (red Jesko-like car)."""

import numpy as np
from PIL import Image, ImageDraw

from car_art import _chaikin, _erode, _dilate, _blur, _value_noise

PALETTES = {
    "red": dict(top=(0.72, 0.030, 0.020), mid=(0.46, 0.010, 0.008), low=(0.12, 0.002, 0.002),
                rim=(1.00, 0.66, 0.42)),
    "yellow": dict(top=(1.00, 0.78, 0.12), mid=(0.80, 0.50, 0.02), low=(0.22, 0.10, 0.005),
                   rim=(1.00, 0.92, 0.60)),
    "blue": dict(top=(0.14, 0.40, 0.95), mid=(0.03, 0.13, 0.52), low=(0.005, 0.015, 0.09),
                 rim=(0.72, 0.86, 1.00)),
    "silver": dict(top=(0.82, 0.86, 0.92), mid=(0.45, 0.49, 0.55), low=(0.07, 0.09, 0.11),
                   rim=(1.00, 0.94, 0.82)),
}


def build_car_sprite(paint="red", seed=11):
    CW, CH = 2400, 1500
    CX = 1200.0
    GROUND = 1400.0
    pal = PALETTES[paint]

    def mask(pts, smooth=2):
        p = _chaikin(pts, smooth, True)
        im = Image.new("L", (CW, CH), 0)
        ImageDraw.Draw(im).polygon([(float(x), float(y)) for x, y in p], fill=255)
        return np.asarray(im, np.float32) / 255.0

    # ---------------------------------------------------------------- body
    body_pts = [
        (1200, 296), (1500, 298), (1700, 308), (1880, 328), (2020, 362),
        (2120, 408), (2180, 470), (2210, 560), (2220, 660), (2216, 780),
        (2196, 900), (2150, 1010), (2080, 1110), (1995, 1195), (1890, 1258),
        (1755, 1305), (1600, 1334), (1400, 1350), (1200, 1353),
        (1000, 1350), (800, 1334), (645, 1305), (510, 1258), (405, 1195),
        (320, 1110), (250, 1010), (204, 900), (184, 780), (180, 660),
        (190, 560), (220, 470), (280, 408), (380, 362), (520, 328),
        (700, 308), (900, 298),
    ]
    body_m = mask(body_pts, smooth=3)

    engine_m = mask([(700, 318), (1700, 318), (1830, 370), (1880, 580),
                     (1720, 625), (680, 625), (520, 580), (570, 370)], smooth=2) * body_m
    wing_im = Image.new("L", (CW, CH), 0)
    dw = ImageDraw.Draw(wing_im)
    blade = [(96, 140), (700, 158), (1200, 166), (1700, 158), (2304, 140),
             (2304, 224), (1700, 250), (1200, 256), (700, 250), (96, 224)]
    dw.polygon([(float(x), float(y)) for x, y in _chaikin(blade, 2)], fill=255)
    dw.rounded_rectangle((44, 96, 168, 316), radius=14, fill=255)
    dw.rounded_rectangle((2232, 96, 2356, 316), radius=14, fill=255)
    for x0, x1 in ((760, 852), (1548, 1640)):
        dw.polygon([(x0, 360), (x1, 360), (x0 + 56, 236), (x0 + 104, 236)], fill=255)
    wing_m = np.asarray(wing_im, np.float32) / 255.0

    fascia_m = mask([(360, 790), (2040, 790), (2040, 1110), (360, 1110)], smooth=2) * body_m
    mesh_l = mask([(400, 840), (930, 840), (930, 1080), (400, 1080)], smooth=2) * body_m
    mesh_r = mask([(1470, 840), (2000, 840), (2000, 1080), (1470, 1080)], smooth=2) * body_m
    plate_m = mask([(1075, 905), (1325, 905), (1325, 1030), (1075, 1030)], smooth=1) * body_m
    diff_m = mask([(650, 1080), (1750, 1080), (1700, 1358), (700, 1358)], smooth=1) * body_m

    tire_im = Image.new("L", (CW, CH), 0)
    dt = ImageDraw.Draw(tire_im)
    for cxx in (300.0, 2100.0):
        dt.ellipse((cxx - 250, 1150 - 250, cxx + 250, 1150 + 250), fill=255)
    tire_m = np.asarray(tire_im, np.float32) / 255.0

    yy, xx = np.mgrid[0:CH, 0:CW].astype(np.float32)
    xn = (xx - CX) / 1100.0
    yn = yy / CH
    noise = _value_noise(CH, CW, 60, 40, seed + 1)
    fine = _value_noise(CH, CW, 430, 300, seed + 2)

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

    # tires first (body covers the tops)
    tire = np.full((CH, CW, 3), 0.0, np.float32)
    tire[:] = np.array([0.022, 0.022, 0.025], np.float32)
    dist = np.minimum(np.sqrt((xx - 300) ** 2 + (yy - 1150) ** 2),
                      np.sqrt((xx - 2100) ** 2 + (yy - 1150) ** 2))
    tire *= (0.65 + 0.55 * yn)[..., None]
    tire += np.array([0.10, 0.095, 0.10], np.float32)[None, None, :] * (
        np.exp(-((dist / 250.0 - 0.9) / 0.02) ** 2) * 0.7
    )[..., None]
    tire += np.array([0.25, 0.10, 0.05], np.float32)[None, None, :] * (
        np.exp(-((dist / 250.0 - 0.995) / 0.01) ** 2) * 0.55
    )[..., None]
    te = _blur(np.clip((tire_m - _erode(tire_m, 11)) * 2.4, 0, 1), 1.5)
    tire += np.array([0.55, 0.30, 0.16], np.float32)[None, None, :] * (te * 0.25)[..., None]
    over(tire, tire_m)

    # red paint
    stops = [
        (0.20, pal["top"]),
        (0.34, tuple(0.72 * np.array(pal["top"]) + 0.28 * np.array(pal["mid"]))),
        (0.50, pal["mid"]),
        (0.68, tuple(0.45 * np.array(pal["mid"]) + 0.55 * np.array(pal["low"]))),
        (0.86, pal["low"]),
        (1.00, tuple(0.5 * np.array(pal["low"]))),
    ]
    body = grad_stops(np.clip(yn, 0, 1), stops)

    # glossy sky reflection on top surfaces
    sky = np.clip((0.52 - yn) / 0.28, 0, 1) ** 1.5
    body += np.array([0.10, 0.16, 0.24], np.float32)[None, None, :] * sky[..., None] * 0.85

    def blob(cx, cy, sx, sy, amt):
        return amt * np.exp(-(((xx - cx) / sx) ** 2 + ((yy - cy) / sy) ** 2))

    spec = (
        blob(210, 900, 300, 220, 0.55)
        + blob(2200, 900, 300, 220, 0.50)
        + blob(1200, 640, 380, 70, 0.45)
        + blob(500, 430, 220, 90, 0.35)
        + blob(1900, 430, 220, 90, 0.35)
    )
    body += np.array([1.0, 0.94, 0.86], np.float32)[None, None, :] * spec[..., None]

    edge = _blur(np.clip((body_m - _erode(body_m, 11)) * 2.4, 0, 1), 1.5)
    top_w = np.clip((0.55 - yn) / 0.42, 0, 1) ** 1.2
    left_w = np.clip((-xn + 0.30) / 1.22, 0, 1) ** 1.2
    right_w = np.clip((xn + 0.20) / 1.20, 0, 1) ** 1.2
    body += np.array(pal["rim"], np.float32)[None, None, :] * (
        edge * (0.95 * top_w + 0.9 * left_w)
    )[..., None] * 1.15
    body += np.array([0.55, 0.78, 1.0], np.float32)[None, None, :] * (
        edge * right_w * 0.3
    )[..., None]
    body *= (0.95 + 0.10 * noise)[..., None]
    body = np.clip(body, 0, 1)
    over(body, body_m)

    # carbon engine cover
    carbon = np.full((CH, CW, 3), 0.0, np.float32)
    carbon[:] = np.array([0.028, 0.029, 0.034], np.float32)
    weave = 0.5 + 0.5 * np.sin(xx * 0.22 + yy * 0.22) * np.sin(xx * 0.22 - yy * 0.22)
    carbon += (weave * 0.010)[..., None]
    carbon += 0.009 * (0.5 + 0.5 * fine)[..., None]
    over(carbon, engine_m)

    # front-ish red lip above engine
    lip = np.exp(-((yy - 300) / 8) ** 2)
    rgb += np.array([1.0, 0.75, 0.5], np.float32)[None, None, :] * (lip * 0.20)[..., None]

    # black rear fascia + mesh
    fascia = carbon * 0.9 + np.array([0.03, 0.004, 0.003], np.float32)
    over(fascia, fascia_m)
    over(carbon * 0.75, mesh_l)
    over(carbon * 0.75, mesh_r)

    # diffuser / lower
    over(carbon * 1.1, diff_m)

    # wing (carbon with silver top edge)
    wing = carbon.copy()
    we = _blur(np.clip((wing_m - _erode(wing_m, 7)) * 3, 0, 1), 1.1)
    wing += np.array([0.95, 0.92, 0.86], np.float32)[None, None, :] * (
        we * np.clip((260 - yy) / 120, 0, 1)
    )[..., None] * 0.95
    wing += np.array([0.9, 0.45, 0.2], np.float32)[None, None, :] * (
        np.exp(-((yy - 143) / 3) ** 2) * 0.55
    )[..., None]
    over(wing, wing_m)

    # plate
    plate = np.zeros((CH, CW, 3), np.float32)
    plate[:] = np.array([0.82, 0.83, 0.80], np.float32)
    over(plate, plate_m)

    # taillights: C-shaped LED strips + center bar
    led = np.zeros((CH, CW), np.float32)
    # left C
    led += np.exp(-((yy - 842) / 9) ** 2) * (np.clip((xx - 390) / 8, 0, 1) * np.clip((820 - xx) / 8, 0, 1))
    led += np.exp(-((xx - 396) / 9) ** 2) * (np.clip((yy - 842) / 8, 0, 1) * np.clip((1055 - yy) / 8, 0, 1))
    led += np.exp(-((yy - 1050) / 9) ** 2) * (np.clip((xx - 396) / 8, 0, 1) * np.clip((760 - xx) / 8, 0, 1))
    # right C
    led += np.exp(-((yy - 842) / 9) ** 2) * (np.clip((xx - 1580) / 8, 0, 1) * np.clip((2010 - xx) / 8, 0, 1))
    led += np.exp(-((xx - 2004) / 9) ** 2) * (np.clip((yy - 842) / 8, 0, 1) * np.clip((1055 - yy) / 8, 0, 1))
    led += np.exp(-((yy - 1050) / 9) ** 2) * (np.clip((xx - 1640) / 8, 0, 1) * np.clip((2004 - xx) / 8, 0, 1))
    # central brake strip
    led += 0.45 * np.exp(-((yy - 872) / 6) ** 2) * (
        np.clip((xx - 850) / 10, 0, 1) * np.clip((1550 - xx) / 10, 0, 1)
    )
    led = np.clip(led, 0, 1)
    glow = _blur(led, 10)
    glow2 = _blur(led, 46)
    rgb += np.array([1.0, 0.06, 0.015], np.float32)[None, None, :] * (led * 1.9)[..., None]
    rgb += np.array([1.0, 0.45, 0.20], np.float32)[None, None, :] * (led * 0.55)[..., None]
    rgb += np.array([0.95, 0.04, 0.012], np.float32)[None, None, :] * (glow * 1.0)[..., None]
    rgb += np.array([0.55, 0.02, 0.006], np.float32)[None, None, :] * (glow2 * 0.55)[..., None]
    # small rain light
    rain = np.exp(-((yy - 1105) / 7) ** 2) * (
        np.clip((xx - 1140) / 8, 0, 1) * np.clip((1260 - xx) / 8, 0, 1)
    )
    rgb += np.array([1.0, 0.10, 0.04], np.float32)[None, None, :] * (rain * 2.0)[..., None]

    rgb = np.clip(rgb, 0, 1.8)

    # ------------------------------------------------------ crisp details
    art = Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8), "RGB")
    d = ImageDraw.Draw(art)

    # engine cover: silver trim + vents + central spine
    d.polygon([(760, 350), (1640, 350), (1720, 600), (680, 600)], outline=(150, 145, 132), width=5)
    for i in range(4):
        y0 = 385 + i * 44
        d.rounded_rectangle((860, y0, 1540, y0 + 18), radius=8, fill=(6, 6, 7))
        d.line((860, y0 + 1, 1540, y0 + 1), fill=(110, 106, 98), width=1)
    d.line((1200, 318, 1200, 625), fill=(60, 58, 54), width=6)
    d.line((560, 372, 620, 600), fill=(160, 30, 20), width=5)
    d.line((1840, 372, 1780, 600), fill=(160, 30, 20), width=5)

    # plate + characters
    d.rounded_rectangle((1075, 905, 1325, 1030), radius=10, outline=(22, 22, 20), width=3)
    for i in range(6):
        x = 1100 + i * 35
        d.rounded_rectangle((x, 945, x + 21, 1008), radius=4, fill=(36, 36, 33))

    # fascia seams
    d.line((370, 792, 2030, 792), fill=(8, 8, 10), width=4)
    d.line((360, 1112, 2040, 1112), fill=(6, 6, 8), width=3)
    d.line([(300, 800), (360, 980), (420, 1160)], fill=(28, 2, 2), width=4)
    d.line([(2100, 800), (2040, 980), (1980, 1160)], fill=(28, 2, 2), width=4)

    # mesh grid
    for y0 in range(850, 1075, 10):
        d.line((430, y0, 900, y0), fill=(9, 9, 11), width=2)
        d.line((1500, y0, 1970, y0), fill=(9, 9, 11), width=2)
    for x0 in range(440, 910, 24):
        d.line((x0, 850, x0, 1075), fill=(9, 9, 11), width=1)
    for x0 in range(1500, 1970, 24):
        d.line((x0, 850, x0, 1075), fill=(9, 9, 11), width=1)

    # twin chrome exhausts
    for ex in (1020, 1380):
        d.ellipse((ex - 62, 1070, ex + 62, 1194), fill=(8, 8, 10))
        d.ellipse((ex - 52, 1080, ex + 52, 1184), fill=(186, 188, 190))
        d.ellipse((ex - 44, 1088, ex + 44, 1176), fill=(30, 30, 32))
        d.ellipse((ex - 34, 1098, ex + 34, 1166), fill=(7, 7, 8))
        d.ellipse((ex - 14, 1116, ex + 14, 1148), fill=(28, 22, 16))

    # diffuser fins + red lower lip
    for fx in range(700, 1700, 90):
        d.line((fx, 1090, fx + 12, 1352), fill=(4, 4, 6), width=9)
        d.line((fx + 8, 1090, fx + 20, 1352), fill=(68, 60, 48), width=1)
    d.line((620, 1348, 1780, 1348), fill=(190, 34, 18), width=6)

    # wing details
    d.line((100, 166, 2300, 166), fill=(196, 190, 178), width=3)
    d.line((60, 120, 60, 300), fill=(160, 40, 20), width=5)
    d.line((2340, 120, 2340, 300), fill=(160, 40, 20), width=5)

    # roof scoop / camera pod on engine cover
    d.polygon([(1140, 330), (1260, 330), (1290, 372), (1110, 372)], fill=(10, 10, 12))

    rgb = np.asarray(art, np.float32) / 255.0

    # tiny light wrap
    halo = _blur(np.clip(_dilate(body_m, 15) - body_m, 0, 1), 8)
    wrap_a = halo * 0.03
    wrap_col = np.broadcast_to(np.array([1.0, 0.72, 0.5], np.float32), (CH, CW, 3)).copy()
    outa = alpha + wrap_a * (1 - alpha)
    outrgb = (rgb * alpha[..., None] + wrap_col * wrap_a[..., None] * (1 - alpha[..., None])) / np.maximum(
        outa[..., None], 1e-6
    )
    outrgb[outa < 1e-5] = 0

    rgba = np.zeros((CH, CW, 4), np.uint8)
    rgba[..., :3] = np.clip(outrgb * 255, 0, 255).astype(np.uint8)
    rgba[..., 3] = np.clip(outa * 255, 0, 255).astype(np.uint8)
    return Image.fromarray(rgba, "RGBA")
