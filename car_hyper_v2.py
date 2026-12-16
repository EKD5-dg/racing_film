#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Procedural rear-view hypercar sprite (Forza-style red Jesko-ish car)."""

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from car_art import _chaikin, _dilate, _erode, _blur, _value_noise

PALETTES = {
    "red": dict(
        top=(0.80, 0.070, 0.045),
        mid=(0.55, 0.020, 0.014),
        low=(0.16, 0.004, 0.003),
        rim=(1.00, 0.66, 0.42),
    ),
    "yellow": dict(
        top=(1.00, 0.80, 0.18),
        mid=(0.86, 0.55, 0.03),
        low=(0.28, 0.14, 0.01),
        rim=(1.00, 0.92, 0.62),
    ),
    "blue": dict(
        top=(0.18, 0.45, 0.98),
        mid=(0.04, 0.15, 0.58),
        low=(0.006, 0.02, 0.10),
        rim=(0.75, 0.88, 1.00),
    ),
    "silver": dict(
        top=(0.86, 0.89, 0.93),
        mid=(0.50, 0.53, 0.57),
        low=(0.09, 0.10, 0.12),
        rim=(1.00, 0.95, 0.85),
    ),
}


def build_car_sprite(paint="red", seed=7):
    CW, CH = 2400, 1500
    CX = 1200.0
    GROUND = 1495.0
    TIRE_R = 300.0
    TIRE_Y = GROUND - TIRE_R
    TIRE_X = (350.0, 2050.0)
    pal = PALETTES[paint]

    def mask(pts, smooth=2):
        p = _chaikin(pts, smooth, True)
        im = Image.new("L", (CW, CH), 0)
        ImageDraw.Draw(im).polygon([(float(x), float(y)) for x, y in p], fill=255)
        return np.asarray(im, np.float32) / 255.0

    # -------------------------------------------------------------- body
    half = [
        (0, 400), (320, 400), (380, 420), (440, 455), (500, 500),
        (540, 545), (575, 590), (605, 635), (640, 678), (690, 715),
        (750, 745), (820, 770), (900, 790), (980, 812), (1040, 840),
        (1080, 875), (1105, 915), (1120, 960), (1125, 1010), (1120, 1065),
        (1105, 1120), (1080, 1175), (1045, 1225), (1005, 1265),
        (955, 1298), (895, 1322), (825, 1340), (745, 1352), (650, 1360),
        (0, 1365),
    ]
    pts = [(CX + dx, y) for dx, y in half] + [(CX - dx, y) for dx, y in reversed(half)]
    body_m = mask(pts, smooth=3)

    tire_im = Image.new("L", (CW, CH), 0)
    dt = ImageDraw.Draw(tire_im)
    for cxx in TIRE_X:
        dt.ellipse((cxx - TIRE_R, TIRE_Y - TIRE_R, cxx + TIRE_R, TIRE_Y + TIRE_R), fill=255)
    tire_m = np.asarray(tire_im, np.float32) / 255.0

    # ------------------------------------------------------------ panels
    window_m = mask([(940, 400), (1460, 400), (1600, 470), (800, 470)], smooth=1)
    deck_m = mask([(830, 462), (1570, 462), (1660, 735), (740, 735)], smooth=2) * body_m
    fascia_m = mask([(430, 730), (1970, 730), (1970, 1010), (430, 1010)], smooth=1) * body_m
    lower_m = mask([(400, 980), (2000, 980), (2000, 1160), (400, 1160)], smooth=1) * body_m
    diff_m = mask([(700, 1090), (1700, 1090), (1670, 1362), (730, 1362)], smooth=1) * body_m
    plate_m = mask([(1080, 930), (1320, 930), (1320, 1030), (1080, 1030)], smooth=1) * body_m
    mesh_l = mask([(500, 800), (1020, 800), (1020, 990), (500, 990)], smooth=2) * body_m
    mesh_r = mask([(1380, 800), (1900, 800), (1900, 990), (1380, 990)], smooth=2) * body_m
    scoop_m = mask([(1100, 382), (1300, 382), (1340, 448), (1060, 448)], smooth=1)

    wing_im = Image.new("L", (CW, CH), 0)
    dw = ImageDraw.Draw(wing_im)
    blade = [(120, 330), (760, 352), (1200, 360), (1640, 352), (2280, 330),
             (2280, 404), (1640, 430), (1200, 436), (760, 430), (120, 404)]
    dw.polygon([(float(x), float(y)) for x, y in _chaikin(blade, 2)], fill=255)
    dw.rounded_rectangle((70, 286, 200, 474), radius=16, fill=255)
    dw.rounded_rectangle((2200, 286, 2330, 474), radius=16, fill=255)
    for x0, x1 in ((780, 870), (1530, 1620)):
        dw.polygon([(x0, 720), (x1, 720), (x0 + 52, 400), (x0 + 92, 400)], fill=255)
    wing_m = np.asarray(wing_im, np.float32) / 255.0

    yy, xx = np.mgrid[0:CH, 0:CW].astype(np.float32)
    xn = (xx - CX) / 1120.0
    yn = yy / CH
    noise = _value_noise(CH, CW, 56, 36, seed + 3)
    fine = _value_noise(CH, CW, 420, 280, seed + 9)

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

    # ------------------------------------------------------------- tires
    well = np.zeros((CH, CW, 3), np.float32)
    well[:] = np.array([0.020, 0.019, 0.022], np.float32)
    over(well, tire_m * 0.0)  # keep helper used; tires painted below

    dist = np.minimum(
        np.sqrt((xx - TIRE_X[0]) ** 2 + (yy - TIRE_Y) ** 2),
        np.sqrt((xx - TIRE_X[1]) ** 2 + (yy - TIRE_Y) ** 2),
    )
    tire = np.full((CH, CW, 3), 0.0, np.float32)
    tire[:] = np.array([0.030, 0.029, 0.033], np.float32)
    tire *= (0.65 + 0.55 * yn)[..., None]
    tire += np.array([0.12, 0.11, 0.115], np.float32)[None, None, :] * (
        np.exp(-((dist / TIRE_R - 0.87) / 0.02) ** 2) * 0.7
    )[..., None]
    tire += np.array([0.20, 0.09, 0.04], np.float32)[None, None, :] * (
        np.exp(-((dist / TIRE_R - 0.985) / 0.012) ** 2) * 0.5
    )[..., None]
    te = _blur(np.clip((tire_m - _erode(tire_m, 11)) * 2.4, 0, 1), 1.6)
    tire += np.array([0.55, 0.34, 0.18], np.float32)[None, None, :] * (te * 0.22)[..., None]
    over(tire, tire_m)

    # ------------------------------------------------------------- paint
    stops = [
        (0.26, pal["top"]),
        (0.38, tuple(0.7 * np.array(pal["top"]) + 0.3 * np.array(pal["mid"]))),
        (0.52, pal["mid"]),
        (0.70, tuple(0.45 * np.array(pal["mid"]) + 0.55 * np.array(pal["low"]))),
        (0.86, pal["low"]),
        (1.00, tuple(0.5 * np.array(pal["low"]))),
    ]
    body = grad_stops(np.clip(yn, 0, 1), stops)

    sky = np.clip((0.58 - yn) / 0.28, 0, 1) ** 1.5
    body += np.array([0.12, 0.18, 0.26], np.float32)[None, None, :] * sky[..., None] * 0.9

    def blob(cx, cy, sx, sy, amt):
        return amt * np.exp(-(((xx - cx) / sx) ** 2 + ((yy - cy) / sy) ** 2))

    spec = (
        blob(240, 980, 380, 230, 0.70)
        + blob(900, 640, 300, 70, 0.50)
        + blob(2190, 1000, 360, 230, 0.55)
        + blob(1520, 700, 360, 60, 0.40)
        + blob(1200, 600, 300, 40, 0.45)
    )
    body += np.array([1.0, 0.94, 0.84], np.float32)[None, None, :] * spec[..., None]

    edge = _blur(np.clip((body_m - _erode(body_m, 11)) * 2.4, 0, 1), 1.6)
    top_w = np.clip((0.54 - yn) / 0.42, 0, 1) ** 1.3
    left_w = np.clip((-xn + 0.3) / 1.2, 0, 1) ** 1.2
    right_w = np.clip((xn + 0.2) / 1.2, 0, 1) ** 1.2
    body += np.array(pal["rim"], np.float32)[None, None, :] * (
        edge * (1.0 * top_w + 0.9 * left_w)
    )[..., None] * 1.15
    body += np.array([0.6, 0.82, 1.0], np.float32)[None, None, :] * (
        edge * right_w * 0.35
    )[..., None]
    body *= (0.95 + 0.10 * noise)[..., None]

    band = np.exp(-((yy - 690) / 12) ** 2) * (0.35 + 0.65 * np.clip((xx - 300) / 1800, 0, 1))
    body += np.array([1.0, 0.92, 0.8], np.float32)[None, None, :] * (band * 0.22)[..., None]
    body = np.clip(body, 0, 1)
    over(body, body_m)

    # ------------------------------------------------------ carbon panels
    carbon = np.full((CH, CW, 3), 0.0, np.float32)
    carbon[:] = np.array([0.030, 0.031, 0.037], np.float32)
    weave = 0.5 + 0.5 * np.sin(xx * 0.20 + yy * 0.20) * np.sin(xx * 0.20 - yy * 0.20)
    carbon += (weave * 0.012)[..., None]
    carbon += 0.010 * (0.5 + 0.5 * fine)[..., None]

    # mesh panels
    over(carbon * 0.8, mesh_l)
    over(carbon * 0.8, mesh_r)

    # engine cover
    over(carbon, deck_m)

    # lower bumper / diffuser
    over(carbon * 0.9, lower_m)
    over(carbon * 1.1, diff_m)

    # ------------------------------------------------------------- glass
    win_stops = [
        (0.00, (0.03, 0.06, 0.10)),
        (0.45, (0.06, 0.10, 0.16)),
        (0.80, (0.20, 0.24, 0.30)),
        (1.00, (0.55, 0.52, 0.48)),
    ]
    wy = np.clip((yy - 400.0) / (470.0 - 400.0), 0, 1)
    win = grad_stops(wy, win_stops)
    win += np.array([0.9, 0.95, 1.0], np.float32)[None, None, :] * (
        np.exp(-(((xx - 1100) / 340) ** 2 + ((yy - 430) / 16) ** 2)) * 0.35
    )[..., None]
    we = np.clip((window_m - _erode(window_m, 7)) * 3, 0, 1)
    win = win * (1 - we[..., None] * 0.9) + np.array([0.01, 0.01, 0.012], np.float32)[
        None, None, :
    ] * (we[..., None] * 0.9)
    over(win, window_m)

    # ------------------------------------------------------------ fascia
    fascia = body * 0.55 + np.array([0.01, 0.003, 0.003], np.float32)
    over(fascia, fascia_m)

    # -------------------------------------------------------------- wing
    wing = carbon.copy()
    we2 = _blur(np.clip((wing_m - _erode(wing_m, 7)) * 3, 0, 1), 1.2)
    wing += np.array([0.95, 0.9, 0.82], np.float32)[None, None, :] * (
        we2 * np.clip((430 - yy) / 110, 0, 1)
    )[..., None] * 0.9
    wing += np.array([0.8, 0.35, 0.18], np.float32)[None, None, :] * (
        np.exp(-((yy - 336) / 3) ** 2) * 0.5
    )[..., None]
    over(wing, wing_m)

    # ------------------------------------------------------------- plate
    plate = np.zeros((CH, CW, 3), np.float32)
    plate[:] = np.array([0.80, 0.81, 0.78], np.float32)
    over(plate, plate_m)

    # ------------------------------------------------------------- lights
    # outer C-shaped strips
    bar_l = mask([(450, 740), (980, 740), (980, 790), (505, 790),
                  (505, 1000), (450, 1000)], smooth=1) * body_m
    bar_r = mask([(1420, 740), (1950, 740), (1950, 1000), (1895, 1000),
                  (1895, 790), (1420, 790)], smooth=1) * body_m
    strip = np.clip(bar_l + bar_r, 0, 1)
    ring_l = np.clip(1 - np.abs(np.sqrt((xx - 640) ** 2 + (yy - 870) ** 2) - 72) / 14, 0, 1)
    ring_r = np.clip(1 - np.abs(np.sqrt((xx - 1760) ** 2 + (yy - 870) ** 2) - 72) / 14, 0, 1)
    rings = np.clip(ring_l + ring_r, 0, 1)
    core = np.clip(strip + rings, 0, 1)
    glow = _blur(core, 10)
    glow2 = _blur(core, 44)

    rgb += np.array([1.0, 0.07, 0.02], np.float32)[None, None, :] * (core * 1.6)[..., None]
    rgb += np.array([1.0, 0.42, 0.18], np.float32)[None, None, :] * (core * 0.55)[..., None]
    rgb += np.array([0.95, 0.05, 0.015], np.float32)[None, None, :] * (glow * 1.1)[..., None]
    rgb += np.array([0.6, 0.025, 0.008], np.float32)[None, None, :] * (glow2 * 0.7)[..., None]

    rain = mask([(1130, 1120), (1270, 1120), (1270, 1146), (1130, 1146)], smooth=1) * body_m
    rgb += np.array([1.0, 0.10, 0.04], np.float32)[None, None, :] * (rain * 2.0)[..., None]

    rgb = np.clip(rgb, 0, 1.9)

    # ------------------------------------------------------------ details
    art = Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8), "RGB")
    d = ImageDraw.Draw(art)

    # engine cover vents + silver trim
    for i in range(5):
        y = 500 + i * 42
        d.rounded_rectangle((920, y, 1480, y + 16), radius=7, fill=(6, 6, 7))
        d.line((920, y + 1, 1480, y + 1), fill=(120, 116, 108), width=1)
    d.line((1200, 462, 1200, 720), fill=(45, 44, 42), width=6)
    d.line((830, 470, 1660, 470), fill=(120, 114, 100), width=4)
    d.line((760, 720, 1680, 720), fill=(100, 95, 84), width=3)

    # plate characters + border
    d.rounded_rectangle((1080, 930, 1320, 1030), radius=8, outline=(20, 20, 18), width=3)
    for i in range(6):
        x = 1102 + i * 34
        d.rounded_rectangle((x, 950, x + 20, 1008), radius=4, fill=(34, 34, 30))

    # door/quarter seams
    d.line([(420, 760), (500, 900), (560, 1080), (640, 1240)], fill=(28, 2, 2), width=4)
    d.line([(1980, 760), (1900, 900), (1840, 1080), (1760, 1240)], fill=(28, 2, 2), width=4)
    d.line((430, 732, 1970, 732), fill=(8, 8, 10), width=4)
    d.line((400, 982, 2000, 982), fill=(6, 6, 8), width=3)

    # mesh grid
    for y in range(805, 985, 9):
        d.line((510, y, 1010, y), fill=(12, 12, 14), width=2)
        d.line((1390, y, 1890, y), fill=(12, 12, 14), width=2)
    for x in range(520, 1020, 22):
        d.line((x, 805, x, 985), fill=(9, 9, 11), width=1)
    for x in range(1390, 1890, 22):
        d.line((x, 805, x, 985), fill=(9, 9, 11), width=1)

    # exhausts (chrome rings)
    for ex in (1000, 1400):
        d.ellipse((ex - 68, 1062, ex + 68, 1198), fill=(7, 7, 9))
        d.ellipse((ex - 57, 1073, ex + 57, 1187), fill=(188, 190, 192))
        d.ellipse((ex - 48, 1082, ex + 48, 1178), fill=(32, 32, 34))
        d.ellipse((ex - 36, 1094, ex + 36, 1166), fill=(7, 7, 8))
        d.ellipse((ex - 16, 1112, ex + 16, 1148), fill=(30, 22, 16))

    # diffuser fins
    for fx in range(760, 1660, 95):
        d.line((fx, 1100, fx + 12, 1352), fill=(4, 4, 6), width=9)
        d.line((fx + 8, 1100, fx + 20, 1352), fill=(70, 62, 50), width=1)

    # wing end-plate red accents + top highlight
    d.line((100, 320, 100, 450), fill=(180, 42, 20), width=5)
    d.line((2300, 320, 2300, 450), fill=(180, 42, 20), width=5)
    d.line((130, 352, 2270, 352), fill=(190, 184, 170), width=3)

    # roof scoop / antenna
    d.polygon([(1110, 386), (1290, 386), (1330, 444), (1070, 444)], fill=(10, 10, 12))
    d.line((1110, 386, 1290, 386), fill=(120, 112, 96), width=2)

    rgb = np.asarray(art, np.float32) / 255.0

    halo = _blur(np.clip(_dilate(body_m, 17) - body_m, 0, 1), 9)
    wrap_a = halo * 0.05
    wrap_col = np.broadcast_to(np.array([1.0, 0.75, 0.55], np.float32), (CH, CW, 3)).copy()
    outa = alpha + wrap_a * (1 - alpha)
    outrgb = (rgb * alpha[..., None] + wrap_col * wrap_a[..., None] * (1 - alpha[..., None])) / np.maximum(
        outa[..., None], 1e-6
    )
    outrgb[outa < 1e-5] = 0

    rgba = np.zeros((CH, CW, 4), np.uint8)
    rgba[..., :3] = np.clip(outrgb * 255, 0, 255).astype(np.uint8)
    rgba[..., 3] = np.clip(outa * 255, 0, 255).astype(np.uint8)
    return Image.fromarray(rgba, "RGBA")
