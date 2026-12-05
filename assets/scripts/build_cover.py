#!/usr/bin/env python3
"""Compose the 1600x900 hub cover from the game's own low-poly renders."""

from __future__ import annotations

import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[2]
ICONS = ROOT / "assets" / "models" / "icons"
OUT = ROOT / "cover.jpg"

W, H = 1600, 900
GOLD = (244, 196, 77)
GOLD_HI = (255, 233, 163)
GOLD_DARK = (120, 78, 20)
TEXT = (238, 246, 252)
MUTED = (147, 166, 184)
DIM = (95, 114, 133)

FONT_CN = "C:/Windows/Fonts/msyhbd.ttc"
FONT_CN_REG = "C:/Windows/Fonts/msyh.ttc"
FONT_LATIN = "C:/Windows/Fonts/bahnschrift.ttf"


def font(path: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, size)


def spaced(draw: ImageDraw.ImageDraw, xy, text, fnt, fill, spacing=0, anchor=None):
    """Draw letter-spaced text (PIL has no tracking)."""
    x, y = xy
    if anchor == "mm":
        width = sum(draw.textlength(ch, font=fnt) + spacing for ch in text) - spacing
        x -= width / 2
        y -= fnt.size / 2
    for ch in text:
        draw.text((x, y), ch, font=fnt, fill=fill)
        x += draw.textlength(ch, font=fnt) + spacing


def gradient_text(canvas: Image.Image, xy, text, fnt, top, bottom, stroke=None, stroke_width=0):
    mask = Image.new("L", canvas.size, 0)
    md = ImageDraw.Draw(mask)
    if stroke:
        md.text(xy, text, font=fnt, fill=255, stroke_width=stroke_width, stroke_fill=255)
    else:
        md.text(xy, text, font=fnt, fill=255)
    grad = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    gd = ImageDraw.Draw(grad)
    bbox = mask.getbbox()
    if not bbox:
        return
    y0, y1 = bbox[1], bbox[3]
    for y in range(y0, y1):
        k = (y - y0) / max(1, y1 - y0)
        col = tuple(int(top[i] + (bottom[i] - top[i]) * k) for i in range(3))
        gd.line([(0, y), (W, y)], fill=col + (255,))
    canvas.paste(grad, (0, 0), mask)
    if stroke:
        d = ImageDraw.Draw(canvas)
        d.text(xy, text, font=fnt, fill=None, stroke_width=stroke_width, stroke_fill=stroke)


def hue_shift(img: Image.Image, from_lo: float, from_hi: float, to_hue: float) -> Image.Image:
    """Shift blue team accents to red while keeping stone/skin tones."""
    out = img.copy()
    px = out.load()
    for y in range(out.height):
        for x in range(out.width):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            h, s, v = __import__("colorsys").rgb_to_hsv(r / 255, g / 255, b / 255)
            if from_lo <= h <= from_hi and s > 0.28 and v > 0.12:
                nr, ng, nb = __import__("colorsys").hsv_to_rgb(to_hue, min(1, s * 1.05), v)
                px[x, y] = (int(nr * 255), int(ng * 255), int(nb * 255), a)
    return out


def shadow(base: Image.Image, center, size, alpha=90):
    layer = Image.new("RGBA", base.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    x, y = center
    d.ellipse([x - size[0] / 2, y - size[1] / 2, x + size[0] / 2, y + size[1] / 2], fill=(0, 0, 0, alpha))
    layer = layer.filter(ImageFilter.GaussianBlur(16))
    base.alpha_composite(layer)


def paste_icon(base: Image.Image, name: str, center, width: int, flip=False):
    img = Image.open(ICONS / f"{name}.png").convert("RGBA")
    if flip:
        img = img.transpose(Image.FLIP_LEFT_RIGHT)
    ratio = img.height / img.width
    img = img.resize((width, int(width * ratio)), Image.LANCZOS)
    x = int(center[0] - img.width / 2)
    y = int(center[1] - img.height / 2)
    base.alpha_composite(img, (x, y))
    return img


def main():
    img = Image.new("RGBA", (W, H), (6, 10, 16, 255))
    d = ImageDraw.Draw(img)

    # background gradient
    for y in range(H):
        k = y / H
        r = int(6 + 7 * k)
        g = int(10 + 12 * k)
        b = int(16 + 18 * k)
        d.line([(0, y), (W, y)], fill=(r, g, b, 255))

    # glows
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse([80, 40, 880, 760], fill=(120, 84, 26, 80))
    gd.ellipse([760, 100, 1650, 900], fill=(22, 86, 104, 78))
    gd.ellipse([1050, 200, 1600, 720], fill=(120, 70, 20, 38))
    glow = glow.filter(ImageFilter.GaussianBlur(110))
    img.alpha_composite(glow)

    # faint grid
    grid = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gr = ImageDraw.Draw(grid)
    for x in range(-200, W + 200, 64):
        gr.line([(x, 0), (x + 340, H)], fill=(160, 200, 230, 7), width=1)
    for y in range(0, H, 64):
        gr.line([(0, y), (W, y)], fill=(160, 200, 230, 5), width=1)
    img.alpha_composite(grid)

    # ------------------------------------------------------------ arena
    # platform with a side wall
    top = (1150, 190)
    right = (1530, 405)
    bottom = (1170, 715)
    left = (748, 500)
    d.polygon([top, right, (right[0] - 6, right[1] + 34), (bottom[0], bottom[1] + 36), (left[0] + 10, left[1] + 26), left], fill=(31, 57, 33, 255))
    d.polygon([top, right, bottom, left], fill=(66, 121, 57, 255))

    # facets
    facets = [
        [(top), (right), (1268, 452), (1100, 330), (52, 104, 48)],
        [(right), (bottom), (1230, 585), (1268, 452), (61, 117, 53)],
        [(bottom), (left), (1000, 620), (1230, 585), (72, 133, 60)],
        [(left), (top), (1000, 360), (1000, 620), (78, 143, 64)],
        [(top), (1100, 330), (1000, 360), (left), (59, 111, 52)],
        [(1100, 330), (1268, 452), (1130, 470), (1000, 360), (84, 150, 67)],
        [(1000, 620), (1130, 470), (1230, 585), (60, 115, 52)],
        [(1000, 360), (1130, 470), (1000, 620), (72, 130, 58)],
    ]
    for poly, col in [(f[:-1], f[-1]) for f in facets]:
        d.polygon(poly, fill=col)

    # river band
    river = [(818, 452), (1428, 512), (1404, 585), (796, 518)]
    d.polygon(river, fill=(35, 116, 142, 255))
    d.polygon([(818, 452), (1428, 512), (1420, 535), (812, 475)], fill=(57, 158, 181, 255))
    d.polygon([(806, 540), (1412, 605), (1404, 585), (796, 518)], fill=(28, 91, 116, 255))
    for i in range(7):
        y = 470 + i * 14
        d.line([(850 + i * 35, y + 10), (1050 + i * 30, y + 24)], fill=(120, 220, 230, 70), width=2)

    # banks
    d.line([(818, 452), (1428, 512)], fill=(199, 177, 124, 255), width=9)
    d.line([(796, 518), (1404, 585)], fill=(199, 177, 124, 255), width=9)

    # bridges
    for bx in (960, 1245):
        d.polygon([(bx - 52, 470), (bx + 48, 476), (bx + 52, 548), (bx - 48, 540)], fill=(110, 118, 126, 255))
        d.polygon([(bx - 52, 470), (bx + 48, 476), (bx + 46, 488), (bx - 50, 482)], fill=(156, 166, 172, 255))
        d.line([(bx - 46, 478), (bx - 43, 536)], fill=(190, 200, 204, 255), width=4)
        d.line([(bx + 43, 484), (bx + 47, 544)], fill=(190, 200, 204, 255), width=4)

    # arena rim light
    d.line([top, right, bottom, left, top], fill=(170, 210, 150, 55), width=3)

    # ------------------------------------------------------------ towers
    red_tower = hue_shift(Image.open(ICONS / "tower_princess.png").convert("RGBA"), 0.48, 0.72, 0.995)
    red_king = hue_shift(Image.open(ICONS / "tower_king.png").convert("RGBA"), 0.48, 0.72, 0.995)

    def paste_img(base, im, center, width):
        ratio = im.height / im.width
        im2 = im.resize((width, int(width * ratio)), Image.LANCZOS)
        base.alpha_composite(im2, (int(center[0] - im2.width / 2), int(center[1] - im2.height / 2)))

    shadow(img, (1020, 310), (190, 60), 100)
    shadow(img, (1350, 350), (190, 60), 100)
    shadow(img, (1140, 250), (240, 70), 100)
    paste_img(img, red_king, (1140, 235), 230)
    paste_img(img, red_tower, (1000, 310), 180)
    paste_img(img, red_tower, (1340, 345), 175)
    shadow(img, (900, 585), (210, 66), 100)
    shadow(img, (1260, 610), (200, 64), 100)
    paste_icon(img, "tower_princess", (890, 585), 190)
    paste_icon(img, "tower_princess", (1260, 610), 180)

    # ------------------------------------------------------------ troops
    shadow(img, (1060, 590), (120, 38), 100)
    paste_icon(img, "unit_giant", (1060, 575), 150)
    shadow(img, (960, 600), (110, 34), 100)
    paste_icon(img, "unit_knight", (960, 595), 130)
    shadow(img, (1180, 640), (95, 30), 100)
    paste_icon(img, "unit_archer", (1180, 635), 105)
    shadow(img, (1370, 610), (100, 32), 90)
    paste_icon(img, "unit_musketeer", (1370, 600), 115)
    paste_icon(img, "unit_dragon", (1420, 405), 130, flip=True)
    paste_icon(img, "unit_wizard", (1200, 470), 92)

    # tiny enemy wave at the far bank
    for x, name, size in [(930, "unit_goblin", 62), (990, "unit_goblin", 58), (1310, "unit_barbarian", 72)]:
        shadow(img, (x, 440), (size * 0.8, 16), 70)
        paste_icon(img, name, (x, 425), size)

    # ------------------------------------------------------------ cards
    def card(center, name, angle, scale=1.0, cost="3", rarity=(242, 163, 60)):
        cw, ch = int(150 * scale), int(200 * scale)
        card_img = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
        cd = ImageDraw.Draw(card_img)
        cd.rounded_rectangle([0, 0, cw - 1, ch - 1], radius=12, fill=(18, 27, 40, 245), outline=rarity + (255,), width=3)
        for y in range(20, ch - 20):
            k = (y - 20) / max(1, ch - 40)
            cd.line([(4, y), (cw - 4, y)], fill=(int(25 + 14 * k), int(36 + 18 * k), int(53 + 24 * k), 255))
        icon = Image.open(ICONS / f"{name}.png").convert("RGBA")
        icon.thumbnail((int(cw * 0.82), int(ch * 0.62)), Image.LANCZOS)
        card_img.alpha_composite(icon, ((cw - icon.width) // 2, int(ch * 0.12)))
        cd.rounded_rectangle([8, 8, 38, 38], radius=18, fill=(131, 40, 190, 255), outline=(255, 255, 255, 120), width=2)
        cd.text((18, 12), cost, font=font(FONT_LATIN, 24), fill=(255, 255, 255, 255))
        cd.rectangle([0, ch - 42, cw, ch], fill=(8, 12, 18, 235))
        label = {"unit_knight": "骑士", "unit_giant": "巨人", "spell_fireball": "火球", "unit_dragon": "飞龙宝宝"}.get(name, "卡牌")
        cd.text((cw / 2, ch - 22), label, font=font(FONT_CN, int(22 * scale)), fill=TEXT + (255,), anchor="mm")
        card_img = card_img.rotate(angle, expand=True, resample=Image.BICUBIC)
        img.alpha_composite(card_img, (int(center[0] - card_img.width / 2), int(center[1] - card_img.height / 2)))

    card((1425, 665), "spell_fireball", 11, 1.02, "4", (242, 163, 60))
    card((1285, 710), "unit_giant", -6, 0.98, "5", (242, 163, 60))
    card((1455, 520), "unit_knight", 15, 0.9, "3", (140, 180, 212))

    # ------------------------------------------------------------ copy
    # crown mark
    crown = [(92, 150), (108, 108), (126, 140), (148, 104), (170, 140), (188, 108), (204, 150), (196, 174), (100, 174)]
    d.polygon(crown, fill=GOLD + (255,))
    d.rectangle([98, 174, 198, 186], fill=GOLD_DARK + (255,))
    for cx, cy in [(108, 120), (148, 114), (188, 120)]:
        d.ellipse([cx - 5, cy - 5, cx + 5, cy + 5], fill=GOLD_HI + (255,))

    spaced(d, (92, 210), "LOWPOLY CLASH", font(FONT_LATIN, 26), GOLD, 8)
    gradient_text(img, (86, 250), "皇室战争", font(FONT_CN, 126), GOLD_HI, (214, 148, 38), GOLD_DARK, 10)
    d.text((760, 305), "3D", font=font(FONT_LATIN, 92), fill=TEXT + (255,), stroke_width=3, stroke_fill=(20, 31, 45, 255))
    d.text((94, 400), "八卡圣水对决 · 三分钟攻防", font=font(FONT_CN_REG, 31), fill=(190, 206, 220, 255))
    d.text((96, 448), "组建卡组，守住双塔，推掉国王塔。", font=font(FONT_CN_REG, 23), fill=MUTED + (255,))

    chips = [("18 张低模卡牌", 96, 520, 230), ("三档 AI", 340, 520, 130), ("完整加时赛", 484, 520, 190)]
    for text, x, y, w in chips:
        d.rounded_rectangle([x, y, x + w, y + 48], radius=8, fill=(255, 255, 255, 12), outline=(190, 210, 230, 46), width=1)
        d.text((x + w / 2, y + 24), text, font=font(FONT_CN, 20), fill=(220, 232, 242, 255), anchor="mm")

    d.text((96, 790), "非官方低模同人复刻 · 与 Supercell 无关", font=font(FONT_CN_REG, 19), fill=(150, 168, 185, 255))
    d.text((96, 820), "所有模型、图标与音效均为原创生成", font=font(FONT_CN_REG, 19), fill=(106, 125, 143, 255))

    # sparkle accents
    for x, y, r, a in [(680, 160, 3, 90), (720, 220, 2, 70), (1520, 160, 3, 80), (1560, 250, 2, 60), (620, 690, 2, 60)]:
        d.ellipse([x - r, y - r, x + r, y + r], fill=(255, 235, 180, a))

    # vignette
    vig = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    vd = ImageDraw.Draw(vig)
    for i in range(70):
        a = int(3.2 * i)
        vd.rectangle([i, i, W - i, H - i], outline=(0, 0, 0, a), width=1)
    img.alpha_composite(vig)

    img.convert("RGB").save(OUT, quality=91, optimize=True, progressive=True)
    print(f"wrote {OUT} ({OUT.stat().st_size / 1024:.1f} KB)")


if __name__ == "__main__":
    main()


