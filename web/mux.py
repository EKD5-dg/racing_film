#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Mux rendered PNG frames + raw PCM audio into H.264/AAC MP4."""
import os
import subprocess
import imageio_ffmpeg

HERE = os.path.dirname(os.path.abspath(__file__))
FRAMES = os.path.join(HERE, "frames", "f_%04d.jpg")
AUDIO = os.path.join(HERE, "audio.pcm")
OUT = os.path.join(HERE, "coast_web.mp4")
FF = imageio_ffmpeg.get_ffmpeg_exe()

cmd = [
    FF, "-y",
    "-framerate", "24", "-i", FRAMES,
    "-f", "s16le", "-ar", "48000", "-ac", "2", "-i", AUDIO,
    "-c:v", "libx264", "-preset", "medium", "-crf", "18",
    "-pix_fmt", "yuv420p", "-profile:v", "high", "-movflags", "+faststart",
    "-c:a", "aac", "-b:a", "192k",
    "-shortest", OUT,
]
print(" ".join(cmd))
r = subprocess.run(cmd, capture_output=True, text=True)
print(r.stderr[-1600:])
print("rc", r.returncode)
print("out", OUT, os.path.getsize(OUT) if os.path.exists(OUT) else None)
