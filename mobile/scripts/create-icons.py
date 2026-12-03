"""Render Monthwell's line mark as native icon and launch assets."""

from math import hypot
from pathlib import Path
import struct
import zlib

ROOT = Path(__file__).resolve().parent.parent
LIME = (201, 244, 71)
INK = (39, 56, 17)
CANVAS = (243, 245, 239)
PATHS = [
    [(4.8, 16), (4.8, 11.8), (8.4, 8.2), (12, 11.8), (15.6, 8.2), (19.2, 11.8), (19.2, 16)],
    [(8.4, 8.2), (8.4, 16)],
    [(15.6, 8.2), (15.6, 16)],
]
SEGMENTS = [(start, end) for points in PATHS for start, end in zip(points, points[1:])]


def segment_distance(x, y, start, end):
    ax, ay = start
    dx, dy = end[0] - ax, end[1] - ay
    projection = min(1, max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)))
    return hypot(x - ax - dx * projection, y - ay - dy * projection)


def blend(back, front, coverage):
    return tuple(round(a + (b - a) * coverage) for a, b in zip(back, front))


def icon(size, kind="square"):
    transparent = kind in {"round", "foreground"}
    rows = []
    tile_scale = 0.80 if kind == "foreground" else 1
    smoothing = 24 / (size * tile_scale)
    for yp in range(size):
        y = 12 + (((yp + 0.5) / size) * 24 - 12) / tile_scale
        row = bytearray()
        for xp in range(size):
            x = 12 + (((xp + 0.5) / size) * 24 - 12) / tile_scale
            mark = 0
            if 3.5 < x < 20.5 and 7 < y < 17.5:
                distance = min(segment_distance(x, y, start, end) for start, end in SEGMENTS)
                mark = max(0, min(1, 0.5 + (0.75 - distance) / smoothing))
            if kind == "foreground":
                row.extend((*INK, round(255 * mark)))
            elif kind == "round":
                edge = max(0, min(1, 0.5 + (11.9 - hypot(x - 12, y - 12)) / smoothing))
                row.extend((*blend(LIME, INK, mark), round(255 * edge)))
            else:
                row.extend(blend(LIME, INK, mark))
        rows.append(bytes(row))
    return rows, transparent


def write_png(path, width, height, rows, transparent=False):
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))

    header = struct.pack(">IIBBBBB", width, height, 8, 6 if transparent else 2, 0, 0, 0)
    data = zlib.compress(b"".join(b"\x00" + row for row in rows), 9)
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", data) + chunk(b"IEND", b""))


app = ROOT / "ios/App/App/Assets.xcassets"
rows, transparent = icon(1024)
write_png(app / "AppIcon.appiconset/AppIcon-512@2x.png", 1024, 1024, rows, transparent)

splash = app / "Splash.imageset"
for name, size in [("splash-2732x2732-2.png", 450), ("splash-2732x2732-1.png", 900), ("splash-2732x2732.png", 1350)]:
    tile = size // 5
    image, _ = icon(tile)
    inset = (size - tile) // 2
    background = bytes(CANVAS)
    blank_row = background * size
    rows = [blank_row] * inset + [background * inset + line + background * (size - inset - tile) for line in image]
    rows += [blank_row] * (size - len(rows))
    write_png(splash / name, size, size, rows)

for density, size, foreground in [("mdpi", 48, 108), ("hdpi", 72, 162), ("xhdpi", 96, 216), ("xxhdpi", 144, 324), ("xxxhdpi", 192, 432)]:
    folder = ROOT / "android/app/src/main/res" / ("mipmap-" + density)
    for filename, scale, kind in [
        ("ic_launcher.png", size, "square"),
        ("ic_launcher_round.png", size, "round"),
        ("ic_launcher_foreground.png", foreground, "foreground"),
    ]:
        rows, transparent = icon(scale, kind)
        write_png(folder / filename, scale, scale, rows, transparent)
