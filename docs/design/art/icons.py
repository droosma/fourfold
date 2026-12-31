#!/usr/bin/env python3
"""Make the app icons from the picture of the hornbeam that Home shows.

Run from anywhere: uv run --with pillow==13.0.0 python docs/design/art/icons.py
"""
import math
import pathlib

from PIL import Image, ImageDraw, ImageFilter

WEB = pathlib.Path(__file__).resolve().parents[3] / "apps/web"
SOURCE = WEB / "src/art/t-hornbeam.webp"
PUBLIC = WEB / "public"
GROUND = (0x1C, 0x28, 0x22)
ROOTS = 385

OUTLINE = [(0, 0), (420, 0), (420, 330), (330, 362), (262, 360), (232, 356), (230, 385), (234, 402),
           (246, 412), (218, 414), (205, 418), (194, 413), (172, 412), (192, 401), (198, 385),
           (198, 356), (150, 350), (90, 352), (0, 320)]

ICONS = {
    "icon.png": (48, 0.96),
    "icons/icon-192.png": (192, 0.90),
    "icons/icon-512.png": (512, 0.90),
    "icons/apple-touch-icon.png": (180, 0.86),
}
MASKABLE = ("icons/icon-maskable-512.png", 512, 0.80)


def cut_out():
    picture = Image.open(SOURCE).convert("RGB")
    width, height = picture.size
    source = picture.load()
    tree = Image.new("RGBA", picture.size)
    target = tree.load()
    outline = Image.new("L", picture.size)
    ImageDraw.Draw(outline).polygon(OUTLINE, fill=255)
    inside = outline.load()
    for y in range(height):
        edge = [source[x, y] for x in (*range(12), *range(width - 12, width))]
        ground = [sorted(channel)[len(edge) // 2] for channel in zip(*edge)]
        for x in range(width):
            if not inside[x, y]:
                continue
            pixel = source[x, y]
            distance = max(back - front for front, back in zip(pixel, ground))
            alpha = min(1.0, max(0.0, (distance - 24) / 96))
            if alpha == 0:
                continue
            if y >= ROOTS:
                target[x, y] = (*pixel, round(alpha * 255))
                continue
            color = (min(255, max(0, round((front - (1 - alpha) * back) / alpha)))
                     for front, back in zip(pixel, ground))
            target[x, y] = (*color, round(alpha * 255))
    return tree.crop(solid(tree).getbbox())


def solid(tree):
    return tree.getchannel("A").point(lambda alpha: 255 if alpha > 40 else 0)


def radius(tree):
    mask = solid(tree).load()
    cx, cy = tree.width / 2, tree.height / 2
    return max(math.hypot(x + 0.5 - cx, y + 0.5 - cy)
               for y in range(tree.height) for x in range(tree.width) if mask[x, y])


def icon(tree, side, scale):
    size = (round(tree.width * scale), round(tree.height * scale))
    small = tree.resize(size, Image.LANCZOS).filter(ImageFilter.UnsharpMask(radius=1, percent=60))
    ground = Image.new("RGBA", (side, side), (*GROUND, 255))
    ground.alpha_composite(small, ((side - size[0]) // 2, (side - size[1]) // 2))
    return ground.convert("RGB")


def save(picture, name):
    picture.quantize(256, method=Image.MEDIANCUT, dither=Image.FLOYDSTEINBERG).save(
        PUBLIC / name, optimize=True)
    print(f"{name}: {(PUBLIC / name).stat().st_size} bytes")


if __name__ == "__main__":
    tree = cut_out()
    for name, (side, fill) in ICONS.items():
        save(icon(tree, side, fill * side / max(tree.size)), name)
    name, side, safe = MASKABLE
    save(icon(tree, side, safe * side / 2 / radius(tree) * 0.99), name)
