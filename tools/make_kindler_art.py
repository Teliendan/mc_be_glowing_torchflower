"""Torchflower Kindler art: the 16x16 item icon and the 8x8 particle spark.

Run from the workspace root:  python -B mods/glowing_torchflower/tools/make_kindler_art.py [--out DIR]

Icon: the bloom of the vanilla torchflower sprite on a short piece of the vanilla stick sprite (both read from
reference/vanilla/current, so the result follows the vanilla palette). Spark: a tiny flame-coloured four-point star.
Deterministic: running it twice gives the same bytes.
"""
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
VANILLA = ROOT / "reference/vanilla/current/resource_packs/vanilla/textures"
MOD = ROOT / "mods/glowing_torchflower"
FLOWER = MOD / "torchlight_rp/textures/teliendan/glowing_torchflower/blocks/torchflower.png"   # a copy of the vanilla sprite
STICK = VANILLA / "items/stick.png"

BLOOM_BOX = (6, 0, 10, 9)    # x0, y0, x1, y1 (exclusive): the flame-coloured petals of the torchflower sprite
BLOOM_SHIFT = (2, 0)         # the base of the bloom (8, 8) lands on (10, 8)
LEAVES = {(11, 8): (0x27, 0x84, 0x5d, 255), (12, 7): (0x27, 0x84, 0x5d, 255), (12, 8): (0x1c, 0x5b, 0x3a, 255),
          (11, 9): (0x13, 0x45, 0x32, 255)}
STICK_FROM_Y = 8             # keep the lower part of the stick only: a short handle
STICK_MAX_X = 9


def icon():
    flower, stick = Image.open(FLOWER).convert("RGBA"), Image.open(STICK).convert("RGBA")
    out = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    for y in range(STICK_FROM_Y, 16):
        for x in range(0, STICK_MAX_X + 1):
            if stick.getpixel((x, y))[3]:
                out.putpixel((x, y), stick.getpixel((x, y)))
    x0, y0, x1, y1 = BLOOM_BOX
    for y in range(y0, y1):
        for x in range(x0, x1):
            p = flower.getpixel((x, y))
            if p[3] and (x, y) != (6, 8):      # (6, 8) is a grey-blue stem pixel, not petal
                out.putpixel((x + BLOOM_SHIFT[0], y + BLOOM_SHIFT[1]), p)
    # two small leaves from the sprite's own greens, so the bloom reads as a flower, not a flame
    for (x, y), c in LEAVES.items():
        out.putpixel((x, y), c)
    return out


def spark():
    """8x8: a bright core, a yellow cross and orange tips; transparent corners."""
    img = Image.new("RGBA", (8, 8), (0, 0, 0, 0))
    core, mid, tip = (255, 244, 190, 255), (252, 226, 87, 255), (246, 150, 39, 255)
    for x, y in ((3, 3), (4, 3), (3, 4), (4, 4)):
        img.putpixel((x, y), core)
    for x, y in ((3, 2), (4, 2), (3, 5), (4, 5), (2, 3), (2, 4), (5, 3), (5, 4)):
        img.putpixel((x, y), mid)
    for x, y in ((3, 1), (4, 1), (3, 6), (4, 6), (1, 3), (1, 4), (6, 3), (6, 4)):
        img.putpixel((x, y), tip)
    return img


def main():
    out = Path(sys.argv[sys.argv.index("--out") + 1]) if "--out" in sys.argv else None
    targets = {
        "textures/teliendan/glowing_torchflower/items/torchflower_kindler.png": icon(),
        "textures/teliendan/glowing_torchflower/particle/kindler_spark.png": spark(),
    }
    for rel, img in targets.items():
        path = (out or MOD / "torchlight_rp") / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        img.save(path, optimize=False)
        print("wrote", path)


if __name__ == "__main__":
    main()
