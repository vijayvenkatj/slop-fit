#!/usr/bin/env python3
"""Render the Fitness x Health logo assets from the same geometry as Logo.tsx.

Outputs (supersampled 4x, then LANCZOS downsampled):
- assets/icon.png          1024x1024 ink tile with off-white F + ember top bar
- assets/adaptive-icon.png 512x512 transparent foreground for Android adaptive icon
- assets/splash-icon.png   512x512 transparent leaf mark on the off-white splash
"""
from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "assets"
INK = "#111111"
OFF = "#F2F2F0"
EMBER = "#F25C05"

# Coordinates in a 1024-unit artboard, matching the 64-unit SVG viewBox.
STEM_X = 318
TOP_X1 = 318
TOP_X2 = 710
MID_X2 = 600
STEM_TOP = 292
STEM_BOTTOM = 732
MID_Y = 512
STROKE = 96


def capsule(draw: ImageDraw.ImageDraw, p1: tuple[float, float], p2: tuple[float, float], width: int, fill: str) -> None:
    x1, y1 = p1
    x2, y2 = p2
    draw.line([x1, y1, x2, y2], fill=fill, width=width)
    r = width / 2
    draw.ellipse([x1 - r, y1 - r, x1 + r, y1 + r], fill=fill)
    draw.ellipse([x2 - r, y2 - r, x2 + r, y2 + r], fill=fill)


def draw_mark(draw: ImageDraw.ImageDraw, size: int, scale: float, primary: str, top: str) -> None:
    def p(x: float, y: float) -> tuple[float, float]:
        return (x * scale, y * scale)

    w = round(STROKE * scale)
    capsule(draw, p(STEM_X, STEM_TOP), p(STEM_X, STEM_BOTTOM), w, primary)
    capsule(draw, p(TOP_X1, STEM_TOP), p(TOP_X2, STEM_TOP), w, top)
    capsule(draw, p(STEM_X, MID_Y), p(MID_X2, MID_Y), w, primary)


def render(path: Path, size: int, bg: str | None, primary: str, top: str) -> None:
    supersample = 4
    canvas = size * supersample
    scale = canvas / 1024.0
    img = Image.new("RGBA", (canvas, canvas), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    if bg is not None:
        draw.rectangle([0, 0, canvas, canvas], fill=bg)
    draw_mark(draw, canvas, scale, primary, top)
    img = img.resize((size, size), Image.LANCZOS)
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path)


def main() -> None:
    render(ASSETS / "icon.png", 1024, INK, OFF, EMBER)
    render(ASSETS / "adaptive-icon.png", 512, None, OFF, EMBER)
    render(ASSETS / "splash-icon.png", 512, None, INK, EMBER)
    print("Wrote icon.png, adaptive-icon.png, splash-icon.png")


if __name__ == "__main__":
    main()
