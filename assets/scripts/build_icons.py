#!/usr/bin/env python3
"""Turn Sculta studio previews into transparent 256px card icons."""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
PREVIEW = ROOT / "assets" / "models" / "previews"
ICONS = ROOT / "assets" / "models" / "icons"


def key_background(img: Image.Image) -> Image.Image:
    """Make the uniform studio backdrop transparent, keep soft contact shadow."""
    img = img.convert("RGBA")
    w, h = img.size
    # Sample the four corners; Sculta's preview backdrop is a near-white gradient.
    corners = [img.getpixel((2, 2)), img.getpixel((w - 3, 2)), img.getpixel((2, h - 3)), img.getpixel((w - 3, h - 3))]
    base = tuple(sum(c[i] for c in corners) / len(corners) for i in range(3))
    px = img.load()
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            dist = abs(r - base[0]) + abs(g - base[1]) + abs(b - base[2])
            # Fade the very edge of the silhouette into transparency for a clean cutout.
            if dist < 16:
                px[x, y] = (r, g, b, 0)
            elif dist < 40:
                px[x, y] = (r, g, b, int(a * (dist - 16) / 24))
    return img


def main() -> int:
    ICONS.mkdir(parents=True, exist_ok=True)
    for src in sorted(PREVIEW.glob("*.png")):
        img = key_background(Image.open(src))
        bbox = img.getbbox()
        if not bbox:
            continue
        img = img.crop(bbox)
        # Fit into a 256 canvas with breathing room.
        canvas = Image.new("RGBA", (256, 256), (0, 0, 0, 0))
        scale = min(224 / img.width, 224 / img.height)
        img = img.resize((max(1, int(img.width * scale)), max(1, int(img.height * scale))), Image.LANCZOS)
        # Soft drop shadow.
        shadow = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
        alpha = img.split()[3].point(lambda v: int(v * 0.45))
        shadow.paste((0, 0, 0, 120), ((256 - img.width) // 2, (256 - img.height) // 2 + 6), alpha)
        shadow = shadow.filter(ImageFilter.GaussianBlur(7))
        canvas.alpha_composite(shadow)
        canvas.alpha_composite(img, ((256 - img.width) // 2, (256 - img.height) // 2))
        canvas.save(ICONS / src.name)
        print(f"icon {src.stem:24s}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
