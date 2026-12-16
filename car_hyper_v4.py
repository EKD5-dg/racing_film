#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Procedural high-angle rear hypercar sprite, Forza/Jesko inspired."""

import numpy as np
from PIL import Image, ImageDraw

from car_art import _chaikin, _erode, _dilate, _blur, _value_noise

PALETTES = {
    "red": dict(top=(0.66, 0.026, 0.018), mid=(0.42, 0.009, 0.006), low=(0.10, 0.002, 0.0015),
                rim=(1.00, 0.70, 0.46)),
    "yellow": dict(top=(0.98, 0.74, 0.10), mid=(0.78, 0.47, 0.02), low=(0.20, 0.09, 0.004),
                   rim=(1.00, 0.92, 0.62)),
    "blue": dict(top=(0.12, 0.38, 0.92), mid=(0.025, 0.11, 0.48), low=(0.004, 0.012, 0.08),
                 rim=(0.70, 0.85, 1.00)),
    "silver": dict(top=(0.80, 0.84, 0.90), mid=(0.42, 0.46, 0.52), low=(0.06, 0.075, 0.09),
                   rim=(1.00, 0.94, 0.82)),
}


def build_car_sprite(paint="red", seed=17):
    CW, CH = 2400, 1600
    CX = 1200.0
    GROUND = 1550.0
    pal = PALETTES[paint]

    def mask(pts, smooth=2):
        p = _chaikin(pts, smooth, True)
        im = Image.new("L", (CW, CH), 0)
        ImageDraw.Draw(im).polygon([(float(x), float(y)) for x, y in p], fill=255)
        return np.asarray(im, np.float32) / 255.0

    # -------------------------------------------------------------- body
    half = [
        (0, 300), (420, 306), (600, 318), (760, 340), (880, 380),
        (960, 430), (1010, 500), (1040, 590), (1060, 700), (1080, 820),
        (1090, 940), (1080, 1060), (1055, 1160), (1010, 1245),
        (940, 1310), (845, 1360), (720, 1390), (560, 1402), (0, 1408),
    ]
    pts = [(CX + dx, y) for dx, y in half] + [(CX - dx, y) for dx, y in reversed(half)]
    body_m = mask(pts, smooth=3)

    engine_m = mask([(640, 330), (1760, 330), (1860, 400), (1900, 770),
                     (1760, 830), (640, 830), (500, 770), (540, 400)], smooth=3) * body_m
    glass_m = mask([(860, 380), (1540, 380), (1640, 660), (760, 660)], smooth=3) * engine_m
    fascia_m = mask([(360, 800), (2040, 800), (2040, 1110), (360, 1110)], smooth=2) * body_m
    mesh_l = mask([(430, 850), (930, 850), (930, 1085), (430, 1085)], smooth=2) * body_m
    mesh_r = mask([(1470, 850), (1970, 850), (1970, 1085), (1470, 1085)], smooth=2) * body_m
    plate_m = mask([(1070, 900), (1330, 900), (1330, 1020), (1070, 1020)], smooth=1) * body_m
    diff_m = mask([(620, 1080), (1780, 1080), (1720, 1420), (680, 1420)], smooth=1) * body_m

    wing_im = Image.new("L", (CW, CH), 0)
    dw = ImageDraw.Draw(wing_im)
    blade = [(120, 140), (700, 156), (1200, 162), (1700, 156), (2280, 140),
             (2280, 230), (1700, 256), (1200, 262), (700, 256), (120, 230)]
    dw.polygon([(float(x), float(y)) for x, y in _chaikin(blade, 2)], fill=255)
    dw.rounded_rectangle((52, 100, 176, 336), radius=14, fill=255)
    dw.rounded_rectangle((2224, 100, 2348, 336), radius=14, fill=255)
    # swan-neck supports (drawn in body colour later; keep in wing mask for shading)
    for x0, x1 in ((760, 880), (1520, 1640)):
        dw.polygon([(x0, 360), (x1, 360), (x1 - 40, 262), (x0 + 40, 262)], fill=255)
    wing_m = np.asarray(wing_im, np.float32) / 255.0

    tire_im = Image.new("L", (CW, CH), 0)
    dt = ImageDraw.Draw(tire_im)
    for cxx in (300.0, 2100.0):
        dt.ellipse((cxx - 260, 1290 - 260, cxx + 260, 1290 + 260), fill=255)
    tire_m = np.asarray(tire_im, np.float32) / 255.0

    yy, xx = np.mgrid[0:CH, 0:CW].astype(np.float32)
    xn = (xx - CX) / 1100.0
    yn = yy / CH
    noise = _value_noise(CH, CW, 64, 44, seed + 1)
    fine = _value_noise(CH, CW, 460, 320, seed + 2)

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

    # tires (body covers the tops)
    tire = np.full((CH, CW, 3), 0.0, np.float32)
    tire[:] = np.array([0.024, 0.024, 0.027], np.float32)
    dist = np.minimum(np.sqrt((xx - 300) ** 2 + (yy - 1290) ** 2),
                      np.sqrt((xx - 2100) ** 2 + (yy - 1290) ** 2))
    tire *= (0.62 + 0.55 * yn)[..., None]
    tire += np.array([0.12, 0.115, 0.12], np.float32)[None, None, :] * (
        np.exp(-((dist / 260.0 - 0.88) / 0.02) ** 2) * 0.55
    )[..., None]
    tire += np.array([0.30, 0.10, 0.05], np.float32)[None, None, :] * (
        np.exp(-((dist / 260.0 - 0.985) / 0.01) ** 2) * 0.55
    )[..., None]
    te = _blur(np.clip((tire_m - _erode(tire_m, 11)) * 2.4, 0, 1), 1.5)
    tire += np.array([0.55, 0.28, 0.14], np.float32)[None, None, :] * (te * 0.3)[..., None]
    over(tire, tire_m)

    # red paint
    stops = [
        (0.24, pal["top"]),
        (0.36, tuple(0.72 * np.array(pal["top"]) + 0.28 * np.array(pal["mid"]))),
        (0.52, pal["mid"]),
        (0.70, tuple(0.45 * np.array(pal["mid"]) + 0.55 * np.array(pal["low"]))),
        (0.86, pal["low"]),
        (1.00, tuple(0.5 * np.array(pal["low"]))),
    ]
    body = grad_stops(np.clip(yn, 0, 1), stops)

    # glossy environment reflection
    sky = np.clip((0.48 - yn) / 0.24, 0, 1) ** 1.4
    body += np.array([0.09, 0.15, 0.23], np.float32)[None, None, :] * sky[..., None] * 0.9

    def blob(cx, cy, sx, sy, amt):
        return amt * np.exp(-(((xx - cx) / sx) ** 2 + ((yy - cy) / sy) ** 2))

    spec = (
        blob(150, 980, 240, 260, 0.65)
        + blob(2250, 980, 240, 260, 0.60)
        + blob(1200, 700, 420, 70, 0.55)
        + blob(550, 470, 200, 110, 0.40)
        + blob(1850, 470, 200, 110, 0.40)
    )
    body += np.array([1.0, 0.95, 0.88], np.float32)[None, None, :] * spec[..., None]

    edge = _blur(np.clip((body_m - _erode(body_m, 11)) * 2.4, 0, 1), 1.5)
    top_w = np.clip((0.50 - yn) / 0.36, 0, 1) ** 1.2
    left_w = np.clip((-xn + 0.35) / 1.25, 0, 1) ** 1.1
    right_w = np.clip((xn + 0.25) / 1.20, 0, 1) ** 1.1
    body += np.array(pal["rim"], np.float32)[None, None, :] * (
        edge * (0.9 * top_w + 0.85 * left_w)
    )[..., None] * 1.1
    body += np.array([0.55, 0.78, 1.0], np.float32)[None, None, :] * (
        edge * right_w * 0.28
    )[..., None]
    body *= (0.95 + 0.10 * noise)[..., None]
    body = np.clip(body, 0, 1)
    over(body, body_m)

    # carbon parts
    carbon = np.full((CH, CW, 3), 0.0, np.float32)
    carbon[:] = np.array([0.026, 0.027, 0.033], np.float32)
    weave = 0.5 + 0.5 * np.sin(xx * 0.21 + yy * 0.21) * np.sin(xx * 0.21 - yy * 0.21)
    carbon += (weave * 0.010)[..., None]
    carbon += 0.009 * (0.5 + 0.5 * fine)[..., None]
    over(carbon, engine_m)

    # glass engine window
    glass = np.zeros((CH, CW, 3), np.float32)
    glass[:] = np.array([0.010, 0.012, 0.018], np.float32)
    ggrad = np.clip((yy - 380) / 280, 0, 1)
    glass += np.array([0.10, 0.12, 0.16], np.float32)[None, None, :] * (ggrad[..., None] ** 1.6)
    glass += np.array([0.30, 0.34, 0.42], np.float32)[None, None, :] * (
        np.exp(-(((xx - 1180) / 380) ** 2 + ((yy - 580) / 22) ** 2)) * 0.35
    )[..., None]
    over(glass, glass_m)

    # rear fascia + mesh
    fascia = carbon * 0.9 + np.array([0.020, 0.003, 0.002], np.float32)
    over(fascia, fascia_m)
    over(carbon * 0.7, mesh_l)
    over(carbon * 0.7, mesh_r)
    over(carbon * 1.1, diff_m)

    # wing: carbon blade, red supports and endplate accents
    wing = carbon.copy()
    we = _blur(np.clip((wing_m - _erode(wing_m, 7)) * 3, 0, 1), 1.1)
    wing += np.array([0.95, 0.92, 0.86], np.float32)[None, None, :] * (
        we * np.clip((240 - yy) / 110, 0, 1)
    )[..., None] * 0.95
    wing += np.array([0.9, 0.40, 0.16], np.float32)[None, None, :] * (
        np.exp(-((yy - 142) / 3) ** 2) * 0.6
    )[..., None]
    over(wing, wing_m)
    # red wing supports
    sup = np.zeros((CH, CW), np.float32)
    for x0, x1 in ((760, 880), (1520, 1640)):
        sup += np.clip(1 - np.abs(xx - (x0 + x1) / 2) / ((x1 - x0) / 2), 0, 1) * (
            (yy > 262) & (yy < 365)
        )
    sup = np.clip(sup, 0, 1) * (alpha > 0)
    over(body * 1.15 + 0.02, sup)

    # plate
    plate = np.zeros((CH, CW, 3), np.float32)
    plate[:] = np.array([0.84, 0.85, 0.82], np.float32)
    over(plate, plate_m)

    # taillights: red C shapes around black mesh + central bar
    led = np.zeros((CH, CW), np.float32)
    # left C
    led += np.exp(-((yy - 842) / 9) ** 2) * (np.clip((xx - 380) / 8, 0, 1) * np.clip((860 - xx) / 8, 0, 1))
    led += np.exp(-((xx - 386) / 9) ** 2) * (np.clip((yy - 842) / 8, 0, 1) * np.clip((1080 - yy) / 8, 0, 1))
    led += np.exp(-((yy - 1072) / 9) ** 2) * (np.clip((xx - 386) / 8, 0, 1) * np.clip((800 - xx) / 8, 0, 1))
    # right C
    led += np.exp(-((yy - 842) / 9) ** 2) * (np.clip((xx - 1540) / 8, 0, 1) * np.clip((2020 - xx) / 8, 0, 1))
    led += np.exp(-((xx - 2014) / 9) ** 2) * (np.clip((yy - 842) / 8, 0, 1) * np.clip((1080 - yy) / 8, 0, 1))
    led += np.exp(-((yy - 1072) / 9) ** 2) * (np.clip((xx - 1600) / 8, 0, 1) * np.clip((2014 - xx) / 8, 0, 1))
    # center strip
    led += 0.5 * np.exp(-((yy - 866) / 6) ** 2) * (
        np.clip((xx - 900) / 10, 0, 1) * np.clip((1500 - xx) / 10, 0, 1)
    )
    led = np.clip(led, 0, 1)
    glow = _blur(led, 9)
    glow2 = _blur(led, 42)
    rgb += np.array([1.0, 0.06, 0.02], np.float32)[None, None, :] * (led * 1.8)[..., None]
    rgb += np.array([1.0, 0.42, 0.18], np.float32)[None, None, :] * (led * 0.55)[..., None]
    rgb += np.array([0.95, 0.04, 0.012], np.float32)[None, None, :] * (glow * 0.9)[..., None]
    rgb += np.array([0.55, 0.02, 0.006], np.float32)[None, None, :] * (glow2 * 0.5)[..., None]
    # rain light
    rain = np.exp(-((yy - 1108) / 7) ** 2) * (
        np.clip((xx - 1140) / 8, 0, 1) * np.clip((1260 - xx) / 8, 0, 1)
    )
    rgb += np.array([1.0, 0.10, 0.04], np.float32)[None, None, :] * (rain * 2.0)[..., None]

    rgb = np.clip(rgb, 0, 1.8)

    # ------------------------------------------------------- crisp detail
    art = Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8), "RGB")
    d = ImageDraw.Draw(art)

    # engine cover silver structure
    d.polygon([(760, 380), (1640, 380), (1720, 770), (680, 770)], outline=(168, 162, 148), width=6)
    for i in range(5):
        y0 = 420 + i * 62
        d.rounded_rectangle((900, y0, 1500, y0 + 16), radius=7, fill=(5, 5, 6))
        d.line((900, y0 + 1, 1500, y0 + 1), fill=(120, 116, 108), width=1)
    d.line((1200, 330, 1200, 800), fill=(55, 53, 50), width=6)
    d.line((560, 430, 640, 800), fill=(150, 28, 16), width=5)
    d.line((1840, 430, 1760, 800), fill=(150, 28, 16), width=5)

    # plate characters
    d.rounded_rectangle((1070, 900, 1330, 1020), radius=9, outline=(20, 20, 18), width=3)
    for i in range(6):
        x = 1096 + i * 35
        d.rounded_rectangle((x, 940, x + 21, 1000), radius=4, fill=(36, 36, 33))

    # fascia seams
    d.line((370, 802, 2030, 802), fill=(8, 8, 10), width=4)
    d.line((360, 1112, 2040, 1112), fill=(6, 6, 8), width=3)
    d.line([(300, 800), (360, 980), (420, 1170)], fill=(26, 2, 2), width=4)
    d.line([(2100, 800), (2040, 980), (1980, 1170)], fill=(26, 2, 2), width=4)

    # mesh grid
    for y0 in range(860, 1080, 10):
        d.line((470, y0, 890, y0), fill=(9, 9, 11), width=2)
        d.line((1510, y0, 1930, y0), fill=(9, 9, 11), width=2)
    for x0 in range(480, 900, 24):
        d.line((x0, 860, x0, 1080), fill=(9, 9, 11), width=1)
    for x0 in range(1510, 1930, 24):
        d.line((x0, 860, x0, 1080), fill=(9, 9, 11), width=1)

    # exhaust tips (titanium blue / chrome)
    for ex in (1010, 1390):
        d.ellipse((ex - 62, 1090, ex + 62, 1214), fill=(8, 8, 10))
        d.ellipse((ex - 52, 1100, ex + 52, 1204), fill=(150, 168, 186))
        d.ellipse((ex - 46, 1106, ex + 46, 1198), fill=(58, 92, 150))
        d.ellipse((ex - 36, 1116, ex + 36, 1188), fill=(8, 8, 10))
        d.ellipse((ex - 13, 1138, ex + 13, 1166), fill=(22, 18, 14))

    # diffuser fins + red lower lip
    for fx in range(680, 1740, 92):
        d.line((fx, 1100, fx + 12, 1418), fill=(4, 4, 6), width=10)
        d.line((fx + 9, 1100, fx + 21, 1418), fill=(64, 56, 46), width=1)
    d.line((600, 1412, 1800, 1412), fill=(180, 30, 16), width=6)

    # wing details
    d.line((120, 166, 2280, 166), fill=(200, 194, 180), width=3)
    d.line((70, 130, 70, 320), fill=(170, 40, 18), width=5)
    d.line((2330, 130, 2330, 320), fill=(170, 40, 18), width=5)

    # roof scoop / engine intake
    d.polygon([(1120, 316), (1280, 316), (1320, 380), (1080, 380)], fill=(8, 8, 10))
    d.line((1120, 316, 1280, 316), fill=(130, 122, 104), width=2)

    rgb = np.asarray(art, np.float32) / 255.0

    halo = _blur(np.clip(_dilate(body_m, 15) - body_m, 0, 1), 8)
    wrap_a = halo * 0.02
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
