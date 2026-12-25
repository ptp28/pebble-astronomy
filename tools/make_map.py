"""Build src/embeddedjs/assets/world.bin from an equirectangular relief image.

Usage: python make_map.py relief.tif [preview.png]
Output: 512x256 pixels, 2 bits each (first pixel in the low bits), row 0 at 90N,
column 0 at 180W. 0 = water, 1 = lowland, 2 = highland, 3 = ice.
"""
import sys
from pathlib import Path
from PIL import Image, ImageFilter

W, H = 512, 256
OUT = Path(__file__).resolve().parent.parent / "src/embeddedjs/assets/world.bin"

image = Image.open(sys.argv[1]).convert("RGB").resize((W, H))
classes = Image.new("L", (W, H))
for y in range(H):
    lat = 90 - (y + 0.5) * 180 / H
    for x in range(W):
        lon = (x + 0.5) * 360 / W - 180
        r, g, b = image.getpixel((x, y))
        if b >= max(r, g) - 12:
            kind = 0
        elif lat < -60 or (lat > 60 and -57 < lon < -20 and not (lat < 67 and lon > -30)):
            kind = 3
        elif g > r:
            kind = 1
        else:
            kind = 2
        classes.putpixel((x, y), kind)

# Smooth the land types, but keep the original coastline apart from isolated specks.
smooth = classes.filter(ImageFilter.ModeFilter(5))
result = Image.new("L", (W, H))
for y in range(H):
    for x in range(W):
        kind = classes.getpixel((x, y))
        neighbors = sum(
            classes.getpixel(((x + dx) % W, min(max(y + dy, 0), H - 1))) > 0
            for dx in (-1, 0, 1) for dy in (-1, 0, 1) if dx or dy)
        if kind and neighbors >= 2:
            result.putpixel((x, y), smooth.getpixel((x, y)) or kind)
        elif neighbors >= 6:
            result.putpixel((x, y), smooth.getpixel((x, y)))
classes = result

pixels = classes.tobytes()
OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_bytes(bytes(
    pixels[i] | pixels[i + 1] << 2 | pixels[i + 2] << 4 | pixels[i + 3] << 6
    for i in range(0, W * H, 4)))
print(OUT, OUT.stat().st_size, "bytes")

if len(sys.argv) > 2:
    colors = [(0, 85, 170), (85, 170, 0), (170, 170, 85), (255, 255, 255)]
    preview = Image.new("RGB", (W, H))
    preview.putdata([colors[p] for p in pixels])
    preview.resize((W * 2, H * 2), 0).save(sys.argv[2])
