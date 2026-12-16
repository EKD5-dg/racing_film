#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Generate a 12s procedural engine / wind / ocean bed and write raw PCM for muxing."""
import os
import numpy as np

SR = 48000
DUR = 12.0
N = int(SR * DUR)
t = np.arange(N, dtype=np.float64) / SR
rng = np.random.default_rng(7)


def fft_filter(x, lo=None, hi=None, order=4):
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1.0 / SR)
    H = np.ones_like(f)
    if lo is not None:
        H *= 1.0 / (1.0 + (lo / np.maximum(f, 1e-3)) ** order)
    if hi is not None:
        H *= 1.0 / (1.0 + (f / hi) ** order)
    return np.fft.irfft(X * H, len(x))


def norm(x, peak=1.0):
    m = np.max(np.abs(x)) + 1e-9
    return x / m * peak


# ---------------- engine ----------------
f0 = 178.0 + 7.0 * np.sin(2 * np.pi * 0.21 * t) + 3.0 * np.sin(2 * np.pi * 0.67 * t + 1.2)
f0 += 4.0 * np.clip((t - 4.2) / 0.8, 0, 1) * np.exp(-((t - 4.6) / 0.4) ** 2)  # tiny throttle blip
phase = 2 * np.pi * np.cumsum(f0) / SR
eng = np.zeros(N)
for k, amp in [(0.5, 0.20), (1, 0.50), (2, 0.34), (3, 0.22), (4, 0.15), (5, 0.09), (6, 0.06), (8, 0.035), (11, 0.02)]:
    eng += amp * np.sin(k * phase + rng.uniform(0, 6.28))
eng *= 0.8 + 0.2 * np.sin(2 * np.pi * 11.7 * t)
rough = norm(fft_filter(rng.normal(size=N), hi=26), 0.10)
eng *= 1.0 + 8.0 * rough
eng = fft_filter(eng, lo=38, hi=2400)
eng = norm(eng, 0.20)

# ---------------- wind ----------------
wind = fft_filter(rng.normal(size=N), lo=140, hi=1600, order=3)
gust = 0.55 + 0.45 * np.sin(2 * np.pi * 0.13 * t + 0.7) * np.sin(2 * np.pi * 0.31 * t)
wind = norm(wind, 0.065) * gust

# ---------------- tires ----------------
tire = fft_filter(rng.normal(size=N), lo=1600, hi=6500, order=3)
tire = norm(tire, 0.016) * (0.8 + 0.2 * np.sin(2 * np.pi * 0.9 * t))

# ---------------- ocean ----------------
sea = fft_filter(rng.normal(size=N), lo=55, hi=620, order=2)
surf = 0.5 + 0.5 * np.sin(2 * np.pi * 0.16 * t + 2.1) * np.sin(2 * np.pi * 0.061 * t + 0.3)
sea = norm(sea, 0.075) * (0.35 + 0.9 * surf)

# ---------------- low bed / sub ----------------
sub = 0.035 * np.sin(2 * np.pi * 46.0 * t) * (0.7 + 0.3 * np.sin(2 * np.pi * 0.09 * t))

# stereo mix
L = eng * 1.0 + wind * 0.95 + tire * 0.9 + sea * 1.15 + sub
R = eng * 0.98 + wind * 1.0 + tire * 1.0 + sea * 0.55 + sub
# width: tiny decorrelation for engine
eng_d = np.concatenate([np.zeros(9), eng[:-9]])
R += eng_d * 0.05

# gentle fades and soft clip
fade = np.minimum(1.0, np.minimum(t / 0.6, (DUR - t) / 0.9))
L *= fade
R *= fade
mix = np.stack([L, R], axis=1)
mix = np.tanh(mix * 1.25) / np.tanh(1.25)
mix = mix / (np.max(np.abs(mix)) + 1e-9) * 0.92

pcm = np.clip(mix * 32767.0, -32768, 32767).astype('<i2')
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "audio.pcm")
pcm.tofile(out)
print("wrote", out, pcm.shape, os.path.getsize(out), "bytes")
