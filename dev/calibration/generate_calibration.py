#!/usr/bin/env python3
"""Generates sync-calibration.mp4: a millisecond counter with a beep on every "0".

Measures the delay between a sticker's audio and image on a phone: create a sticker from this video
(sync offset 0) and note which number shows up when you hear the beep.

Usage: python3 generate_calibration.py FONT.ttf [output.mp4]   (requires ffmpeg)
"""
import os
import subprocess
import sys
import tempfile

DEFAULT_FONT = "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf"
DEFAULT_OUTPUT = "sync-calibration.mp4"
DIGITS = 10
SIDE = 512
DURATION_SECONDS = 5

font = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_FONT
output = sys.argv[2] if len(sys.argv) > 2 else DEFAULT_OUTPUT

parts = []

for digit in range(DIGITS):
    x = 12 + digit * 49
    color = "red" if digit == 0 else "gray"
    fill = "red" if digit == 0 else "lime"
    parts.append(f"drawbox=x={x}:y=330:w=43:h=70:color={color}:t=4")
    parts.append(f"drawbox=x={x}:y=330:w=43:h=70:color={fill}:t=fill:enable='eq(floor(mod(t,1)*10),{digit})'")
    parts.append(f"drawtext=fontfile={font}:text='{digit}':x={x + 14}:y=410:fontsize=26:fontcolor=white")

parts += [
    rf"drawtext=fontfile={font}:text='%{{eif\:floor(mod(t,1)*10)*100\:d}}':x=(w-tw)/2:y=110:fontsize=150:fontcolor=white",
    rf"drawtext=fontfile={font}:text='ms':x=(w-tw)/2:y=265:fontsize=40:fontcolor=white",
    rf"drawtext=fontfile={font}:text='When you hear the beep, read the number':x=(w-tw)/2:y=30:fontsize=24:fontcolor=yellow",
    rf"drawtext=fontfile={font}:text='(x100 ms)':x=(w-tw)/2:y=455:fontsize=22:fontcolor=gray",
]
graph = (f"color=c=black:s={SIDE}x{SIDE}:r=30:d={DURATION_SECONDS},format=yuv420p," + ",".join(parts) +
         f"[v];aevalsrc=exprs='0.8*sin(2*PI*1000*t)*lt(mod(t,1),0.06)':s=48000:d={DURATION_SECONDS}[a]")

with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False) as graph_file:
    graph_file.write(graph)

try:
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-/filter_complex", graph_file.name, "-map", "[v]", "-map", "[a]",
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-c:a", "aac", "-b:a", "128k",
                    "-movflags", "+faststart", output], check=True)
finally:
    os.unlink(graph_file.name)

print("Created", output)
