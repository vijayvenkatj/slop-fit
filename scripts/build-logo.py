#!/usr/bin/env python3
"""SlopFit brand asset system.

Single source of truth for the SlopFit symbol geometry, vector wordmark and
raster launcher/splash assets. Outputs:

  assets/brand/svg/*.svg      vector-first logos and variants
  assets/brand/png/*.png      app icons, adaptive foreground, splash, notification

Run from the repo root: python3 scripts/build-logo.py
"""
from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFont
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
SVG_DIR = ROOT / "assets" / "brand" / "svg"
PNG_DIR = ROOT / "assets" / "brand" / "png"
FONT_PATH = ROOT / "node_modules" / "@expo-google-fonts" / "inter-tight" / "700Bold" / "InterTight_700Bold.ttf"

# Brand palette (mirrors src/theme.ts)
INK = "#111111"
INK2 = "#6E6E69"
OFF = "#F2F2F0"
SURFACE = "#FFFFFF"
TRACK = "#E6E6E2"
EMBER = "#F25C05"

# ---------------------------------------------------------------------------
# Symbol geometry, in a 64 x 64 artboard (same coordinates as src/components/Logo.tsx)
# ---------------------------------------------------------------------------
PILL_P1 = (18.055, 46.773)
PILL_P2 = (43.648, 32.008)
PILL_W = 11.484

TOP_P1 = (16.250, 28.398)
TOP_P2 = (39.219, 14.781)
TOP_W = 10.828
# Slightly tilted vertical cut on the top stroke, matching the brand board.
CUT_POLY = [(0.0, 0.0), (34.683, 0.0), (32.127, 40.0), (0.0, 40.0)]

# Orange leaf: closed cubic Bezier path. Start point plus (c1, c2, end) segments.
LEAF_START = (36.102, 23.477)
LEAF_SEGMENTS = [
    ((35.70, 21.95), (35.78, 19.75), (36.85, 17.85)),
    ((37.85, 15.65), (39.62, 13.45), (41.95, 12.32)),
    ((44.40, 11.15), (47.65, 11.02), (50.40, 11.38)),
    ((52.10, 11.58), (53.32, 11.95), (53.30, 12.95)),
    ((53.28, 13.72), (52.90, 14.50), (52.32, 15.30)),
    ((50.60, 17.90), (48.20, 19.70), (45.62, 21.18)),
    ((42.30, 22.78), (39.00, 23.30), (36.102, 23.477)),
]


def leaf_svg_d() -> str:
    parts = [f"M{LEAF_START[0]:.3f} {LEAF_START[1]:.3f}"]
    for c1, c2, end in LEAF_SEGMENTS:
        parts.append(
            f"C{c1[0]:.3f} {c1[1]:.3f} {c2[0]:.3f} {c2[1]:.3f} {end[0]:.3f} {end[1]:.3f}"
        )
    return " ".join(parts) + " Z"


LEAF_D = leaf_svg_d()


def sample_leaf(steps: int = 24) -> list[tuple[float, float]]:
    pts: list[tuple[float, float]] = []
    cur = LEAF_START
    for c1, c2, end in LEAF_SEGMENTS:
        for i in range(steps):
            t = i / steps
            mt = 1 - t
            x = mt**3 * cur[0] + 3 * mt**2 * t * c1[0] + 3 * mt * t**2 * c2[0] + t**3 * end[0]
            y = mt**3 * cur[1] + 3 * mt**2 * t * c1[1] + 3 * mt * t**2 * c2[1] + t**3 * end[1]
            pts.append((x, y))
        cur = end
    return pts


# ---------------------------------------------------------------------------
# Vector wordmark from Inter Tight Bold outlines
# ---------------------------------------------------------------------------
def build_wordmark(em: float = 64.0, tracking_em: float = -0.01) -> dict:
    font = TTFont(str(FONT_PATH))
    glyph_set = font.getGlyphSet()
    cmap = font.getBestCmap()
    hmtx = font["hmtx"]
    upm = font["head"].unitsPerEm
    scale = em / upm
    tracking = tracking_em * upm
    text = "SlopFit"
    placements: list[tuple[str, float]] = []
    x = 0.0
    for ch in text:
        name = cmap[ord(ch)]
        placements.append((name, x))
        x += hmtx[name][0] + tracking
    # Measure in font units
    min_x = float("inf")
    max_x = float("-inf")
    min_y = float("inf")
    max_y = float("-inf")
    for name, pos in placements:
        bp = BoundsPen(glyph_set)
        glyph_set[name].draw(bp)
        if not bp.bounds:
            continue
        gx0, gy0, gx1, gy1 = bp.bounds
        min_x = min(min_x, pos + gx0)
        max_x = max(max_x, pos + gx1)
        min_y = min(min_y, gy0)
        max_y = max(max_y, gy1)
    width = (max_x - min_x) * scale
    height = (max_y - min_y) * scale
    svg_pen = SVGPathPen(glyph_set, ntos=lambda v: f"{v:.2f}".rstrip("0").rstrip("."))
    for name, pos in placements:
        # font coordinates (y up) -> SVG coordinates (y down, bbox top at 0)
        matrix = (scale, 0, 0, -scale, (pos - min_x) * scale, max_y * scale)
        pen = TransformPen(svg_pen, matrix)
        glyph_set[name].draw(pen)
    return {"d": svg_pen.getCommands(), "width": width, "height": height, "em": em}


WORDMARK = build_wordmark()


def wordmark_svg(fill: str, padding: float = 0.0) -> str:
    w = WORDMARK["width"] + padding * 2
    h = WORDMARK["height"] + padding * 2
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w:.2f} {h:.2f}" width="{w:.0f}" height="{h:.0f}">\n'
        f'  <g transform="translate({padding:.2f} {padding:.2f})">\n'
        f'    <path d="{WORDMARK["d"]}" fill="{fill}"/>\n'
        f"  </g>\n</svg>\n"
    )


def symbol_svg(
    primary: str = INK,
    leaf: str = EMBER,
    *,
    clip_id: str = "slopfit-cut",
    standalone: bool = True,
    view_box: str = "0 0 64 64",
    extra_defs: str = "",
) -> str:
    body = f"""  <defs>
    <clipPath id="{clip_id}">
      <polygon points="{" ".join(f"{x:.3f},{y:.3f}" for x, y in CUT_POLY)}"/>
    </clipPath>{extra_defs}
  </defs>
  <line x1="{PILL_P1[0]:.3f}" y1="{PILL_P1[1]:.3f}" x2="{PILL_P2[0]:.3f}" y2="{PILL_P2[1]:.3f}" stroke="{primary}" stroke-width="{PILL_W:.3f}" stroke-linecap="round"/>
  <g clip-path="url(#{clip_id})">
    <line x1="{TOP_P1[0]:.3f}" y1="{TOP_P1[1]:.3f}" x2="{TOP_P2[0]:.3f}" y2="{TOP_P2[1]:.3f}" stroke="{primary}" stroke-width="{TOP_W:.3f}" stroke-linecap="round"/>
  </g>
  <path d="{LEAF_D}" fill="{leaf}"/>"""
    if standalone:
        return (
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{view_box}" width="64" height="64">\n'
            f"{body}\n</svg>\n"
        )
    return body


def symbol_group(primary: str, leaf: str, *, clip_id: str) -> str:
    return f"""  <defs>
    <clipPath id="{clip_id}">
      <polygon points="{" ".join(f"{x:.3f},{y:.3f}" for x, y in CUT_POLY)}"/>
    </clipPath>
  </defs>
  <line x1="{PILL_P1[0]:.3f}" y1="{PILL_P1[1]:.3f}" x2="{PILL_P2[0]:.3f}" y2="{PILL_P2[1]:.3f}" stroke="{primary}" stroke-width="{PILL_W:.3f}" stroke-linecap="round"/>
  <g clip-path="url(#{clip_id})">
    <line x1="{TOP_P1[0]:.3f}" y1="{TOP_P1[1]:.3f}" x2="{TOP_P2[0]:.3f}" y2="{TOP_P2[1]:.3f}" stroke="{primary}" stroke-width="{TOP_W:.3f}" stroke-linecap="round"/>
  </g>
  <path d="{LEAF_D}" fill="{leaf}"/>"""


def horizontal_lockup_svg(primary: str, leaf: str, background: str | None = None) -> str:
    wm_scale = 0.78
    wm_w = WORDMARK["width"] * wm_scale
    wm_h = WORDMARK["height"] * wm_scale
    gap = 14.0
    total_w = 64 + gap + wm_w
    wm_y = (64 - wm_h) / 2
    bg = f'  <rect width="{total_w:.2f}" height="64" fill="{background}"/>\n' if background else ""
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {total_w:.2f} 64" width="{total_w:.0f}" height="64">
{bg}{symbol_group(primary, leaf, clip_id="slopfit-lockup-cut")}
  <g transform="translate({64 + gap:.2f} {wm_y:.2f}) scale({wm_scale})">
    <path d="{WORDMARK["d"]}" fill="{primary}"/>
  </g>
</svg>
"""


def app_icon_svg(background: str, primary: str, leaf: str) -> str:
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
  <rect width="64" height="64" fill="{background}"/>
  <g transform="translate(32 32) scale(0.94) translate(-32 -32)">
{symbol_group(primary, leaf, clip_id="slopfit-icon-cut")}
  </g>
</svg>
"""


def adaptive_foreground_svg() -> str:
    # Mark fits inside the 66 dp adaptive safe circle on a 108 dp canvas.
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <g transform="translate(87 87) scale(5.28125)">
{symbol_group(OFF, EMBER, clip_id="slopfit-adaptive-cut")}
  </g>
</svg>
"""


def vertical_lockup_svg(primary: str, leaf: str, background: str | None = None) -> str:
    # 512 x 512 square splash artboard with mark above wordmark.
    mark_art = 64 * 4.15  # 265.6 px artboard, mark bbox ~177 px
    mark_x = (512 - mark_art) / 2
    # Content bbox is vertically centred on the artboard so the Android 12
    # circular splash icon mask never clips the wordmark.
    mark_y = 58.0
    wm_scale = 1.47
    wm_w = WORDMARK["width"] * wm_scale
    wm_h = WORDMARK["height"] * wm_scale
    wm_x = (512 - wm_w) / 2
    wm_y = mark_y + mark_art - 8
    bg = f'  <rect width="512" height="512" fill="{background}"/>\n' if background else ""
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
{bg}  <g transform="translate({mark_x:.2f} {mark_y:.2f}) scale({mark_art / 64:.4f})">
{symbol_group(primary, leaf, clip_id="slopfit-splash-cut")}
  </g>
  <g transform="translate({wm_x:.2f} {wm_y:.2f}) scale({wm_scale})">
    <path d="{WORDMARK["d"]}" fill="{primary}"/>
  </g>
</svg>
"""


# ---------------------------------------------------------------------------
# Raster helpers (4x supersampling, then LANCZOS)
# ---------------------------------------------------------------------------
def hex_rgb(value: str) -> tuple[int, int, int]:
    value = value.lstrip("#")
    return (int(value[0:2], 16), int(value[2:4], 16), int(value[4:6], 16))


def capsule(draw: ImageDraw.ImageDraw, p1: tuple[float, float], p2: tuple[float, float], width: float, fill) -> None:
    draw.line([p1, p2], fill=fill, width=max(1, round(width)))
    r = width / 2
    for x, y in (p1, p2):
        draw.ellipse([x - r, y - r, x + r, y + r], fill=fill)


def draw_symbol(
    img: Image.Image,
    draw: ImageDraw.ImageDraw,
    origin: tuple[float, float],
    unit: float,
    primary: str,
    leaf: str,
) -> None:
    """Draw the symbol with origin at the top-left of the 64-unit artboard."""
    ox, oy = origin

    def pt(p: tuple[float, float]) -> tuple[float, float]:
        return (ox + p[0] * unit, oy + p[1] * unit)

    # Top clipped stroke on its own layer so the cut stays crisp.
    top = Image.new("RGBA", img.size, (0, 0, 0, 0))
    td = ImageDraw.Draw(top)
    capsule(td, pt(TOP_P1), pt(TOP_P2), TOP_W * unit, hex_rgb(primary) + (255,))
    mask = Image.new("L", img.size, 0)
    md = ImageDraw.Draw(mask)
    md.polygon([pt(p) for p in CUT_POLY], fill=255)
    top.putalpha(ImageChops.multiply(top.getchannel("A"), mask))
    img.alpha_composite(top)

    # Bottom pill
    capsule(draw, pt(PILL_P1), pt(PILL_P2), PILL_W * unit, hex_rgb(primary) + (255,))
    # Leaf
    leaf_pts = [pt(p) for p in sample_leaf(32)]
    draw.polygon(leaf_pts, fill=hex_rgb(leaf) + (255,))


def render_symbol_png(
    path: Path,
    size: int,
    art_scale: float,
    primary: str,
    leaf: str,
    background: str | None = None,
) -> None:
    ss = 4
    canvas = size * ss
    img = Image.new("RGBA", (canvas, canvas), hex_rgb(background) + (255,) if background else (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    art = canvas * art_scale
    unit = art / 64.0
    offset = (canvas - art) / 2
    draw_symbol(img, draw, (offset, offset), unit, primary, leaf)
    img = img.resize((size, size), Image.LANCZOS)
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path)


def load_word_font(px: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(FONT_PATH), px)


def draw_wordmark(
    img: Image.Image,
    x: float,
    baseline_y: float,
    font_px: int,
    fill: str,
    tracking_px: float | None = None,
) -> float:
    draw = ImageDraw.Draw(img)
    font = load_word_font(font_px)
    tracking = (-0.01 * font_px) if tracking_px is None else tracking_px
    cursor = x
    for ch in "SlopFit":
        draw.text((cursor, baseline_y), ch, font=font, fill=hex_rgb(fill) + (255,), anchor="ls")
        cursor += font.getlength(ch) + tracking
    return cursor - x


def render_app_icon_png(path: Path, size: int, background: str, primary: str, leaf: str) -> None:
    ss = 4
    canvas = size * ss
    img = Image.new("RGBA", (canvas, canvas), hex_rgb(background) + (255,))
    draw = ImageDraw.Draw(img)
    art = canvas * 0.94
    unit = art / 64.0
    offset = (canvas - art) / 2
    draw_symbol(img, draw, (offset, offset), unit, primary, leaf)
    img.resize((size, size), Image.LANCZOS).save(path)


def render_splash_png(path: Path, primary: str, leaf: str, background: str | None = None) -> None:
    # 512 x 512 artboard matching vertical_lockup_svg.
    ss = 4
    size = 512
    canvas = size * ss
    img = Image.new("RGBA", (canvas, canvas), hex_rgb(background) + (255,) if background else (0, 0, 0, 0))
    mark_art = 64 * 4.15
    mark_unit = (mark_art * ss) / 64.0
    mark_x = (canvas - mark_art * ss) / 2
    mark_y = 58.0 * ss
    draw = ImageDraw.Draw(img)
    draw_symbol(img, draw, (mark_x, mark_y), mark_unit, primary, leaf)
    # Wordmark: scale the font so its cap/bbox matches the SVG's 1.47x wordmark.
    font_px = round(64 * 1.47 * ss)
    # Draw once on a scratch layer to know the baseline-relative ink bbox.
    scratch = Image.new("RGBA", (canvas, canvas), (0, 0, 0, 0))
    draw_wordmark(scratch, 0, font_px * 1.5, font_px, INK)
    b = scratch.getbbox()
    assert b
    ink_top_off = b[1] - font_px * 1.5  # negative offset from baseline to ink top
    ink_left = b[0]
    wm_w = b[2] - b[0]
    wm_h = b[3] - b[1]
    # Match the SVG vertical placement: wordmark starts at mark bottom - small overlap.
    target_top = (mark_y + mark_art * ss) - 8.0 * ss
    baseline = target_top - ink_top_off
    x = (canvas - wm_w) / 2 - ink_left
    draw_wordmark(img, x, baseline, font_px, primary)
    img.resize((size, size), Image.LANCZOS).save(path)


def main() -> None:
    SVG_DIR.mkdir(parents=True, exist_ok=True)
    PNG_DIR.mkdir(parents=True, exist_ok=True)

    # ---- SVG deliverables ----
    (SVG_DIR / "slopfit-symbol.svg").write_text(symbol_svg(INK, EMBER, clip_id="slopfit-symbol-cut"), encoding="utf-8")
    (SVG_DIR / "slopfit-symbol-light-bg.svg").write_text(
        symbol_svg(INK, EMBER, clip_id="slopfit-symbol-light-cut"), encoding="utf-8"
    )
    (SVG_DIR / "slopfit-symbol-dark-bg.svg").write_text(
        symbol_svg(OFF, EMBER, clip_id="slopfit-symbol-dark-cut"), encoding="utf-8"
    )
    (SVG_DIR / "slopfit-symbol-monochrome.svg").write_text(
        symbol_svg(INK, INK, clip_id="slopfit-symbol-mono-cut"), encoding="utf-8"
    )
    (SVG_DIR / "slopfit-wordmark.svg").write_text(wordmark_svg(INK), encoding="utf-8")
    (SVG_DIR / "slopfit-wordmark-dark-bg.svg").write_text(wordmark_svg(OFF), encoding="utf-8")
    (SVG_DIR / "slopfit-primary.svg").write_text(horizontal_lockup_svg(INK, EMBER), encoding="utf-8")
    (SVG_DIR / "slopfit-primary-dark-bg.svg").write_text(horizontal_lockup_svg(OFF, EMBER, background=INK), encoding="utf-8")
    (SVG_DIR / "slopfit-app-icon-light.svg").write_text(app_icon_svg(OFF, INK, EMBER), encoding="utf-8")
    (SVG_DIR / "slopfit-app-icon-dark.svg").write_text(app_icon_svg(INK, OFF, EMBER), encoding="utf-8")
    (SVG_DIR / "slopfit-adaptive-foreground.svg").write_text(adaptive_foreground_svg(), encoding="utf-8")
    (SVG_DIR / "slopfit-splash.svg").write_text(vertical_lockup_svg(INK, EMBER), encoding="utf-8")
    (SVG_DIR / "slopfit-splash-dark-bg.svg").write_text(vertical_lockup_svg(OFF, EMBER, background=INK), encoding="utf-8")

    # ---- PNG deliverables ----
    for size in (1024, 512, 192, 96, 48):
        render_app_icon_png(PNG_DIR / f"slopfit-app-icon-light-{size}.png", size, OFF, INK, EMBER)
        render_app_icon_png(PNG_DIR / f"slopfit-app-icon-dark-{size}.png", size, INK, OFF, EMBER)

    # Android adaptive foreground: transparent, offwhite mark + ember leaf, safe-zone scale.
    render_symbol_png(PNG_DIR / "slopfit-adaptive-foreground.png", 512, 0.66015625, OFF, EMBER)
    # Monochrome notification/status icon: white alpha silhouette on transparent (Android tints it).
    render_symbol_png(PNG_DIR / "slopfit-notification-monochrome.png", 96, 0.78, SURFACE, SURFACE)
    render_symbol_png(PNG_DIR / "slopfit-notification-monochrome-192.png", 192, 0.78, SURFACE, SURFACE)
    # Light and dark splash lockups.
    render_splash_png(PNG_DIR / "slopfit-splash-light.png", INK, EMBER)
    render_splash_png(PNG_DIR / "slopfit-splash-dark.png", OFF, EMBER, background=INK)

    print("SlopFit brand assets written to assets/brand/svg and assets/brand/png")
    print(f"Wordmark vector bounds: {WORDMARK['width']:.2f} x {WORDMARK['height']:.2f}")


if __name__ == "__main__":
    main()
