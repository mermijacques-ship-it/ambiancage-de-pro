"""Generate crisp PWA icons (SVG + 192px & 512px PNG) with pure Python stdlib."""

from __future__ import annotations

import math
import struct
import zlib
from pathlib import Path

OUT_DIR = Path(__file__).resolve().parent.parent / "web" / "icons"

SVG_CONTENT = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="108" fill="#0E1014"/>
  <rect x="28" y="28" width="456" height="456" rx="84" fill="#161920" stroke="#2A303C" stroke-width="6"/>
  <!-- Telemetry arc -->
  <path d="M 104 338 A 164 164 0 1 1 408 338" fill="none" stroke="#262C38" stroke-width="26" stroke-linecap="round"/>
  <path d="M 104 338 A 164 164 0 0 1 256 112" fill="none" stroke="#E10600" stroke-width="26" stroke-linecap="round"/>
  <path d="M 272 113 A 164 164 0 0 1 408 338" fill="none" stroke="#F97316" stroke-width="26" stroke-linecap="round"/>
  <!-- Shield / Anti-spoiler emblem -->
  <path d="M 256 172 L 330 202 L 330 264 C 330 314 297 352 256 372 C 215 352 182 314 182 264 L 182 202 Z" fill="#0E1014" stroke="#22C55E" stroke-width="10" stroke-linejoin="round"/>
  <!-- Checkmark / safe race mark -->
  <path d="M 222 268 L 246 292 L 294 240" fill="none" stroke="#22C55E" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/>
  <!-- Racing lights strip -->
  <circle cx="196" cy="414" r="11" fill="#E10600"/>
  <circle cx="236" cy="414" r="11" fill="#E10600"/>
  <circle cx="276" cy="414" r="11" fill="#F97316"/>
  <circle cx="316" cy="414" r="11" fill="#22C55E"/>
</svg>
"""


def _chunk(tag: bytes, data: bytes) -> bytes:
    return (
        struct.pack(">I", len(data))
        + tag
        + data
        + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    )


def _write_png(path: Path, size: int) -> None:
    cx = cy = size / 2.0
    scale = size / 512.0
    rows = bytearray()

    for y in range(size):
        rows.append(0)  # filter type 0
        for x in range(size):
            px = (x + 0.5) / scale
            py = (y + 0.5) / scale

            # Rounded dark square background
            r, g, b, a = 14, 16, 20, 255
            dx = abs(px - 256.0)
            dy = abs(py - 256.0)
            in_inner = dx <= 228 and dy <= 228
            if in_inner:
                cdx = max(dx - 144, 0)
                cdy = max(dy - 144, 0)
                if math.hypot(cdx, cdy) <= 84:
                    r, g, b = 22, 25, 32
                    if 78 <= math.hypot(cdx, cdy) <= 84 or (
                        (219 <= dx <= 228 and dy <= 144) or (219 <= dy <= 228 and dx <= 144)
                    ):
                        r, g, b = 42, 48, 60

            # Telemetry arc centered at (256, 276), radius 164
            ax = px - 256.0
            ay = py - 276.0
            dist = math.hypot(ax, ay)
            ang = math.degrees(math.atan2(ay, ax))  # -180..180, top is -90
            if 150 <= dist <= 178:
                in_arc = ang <= 22 or ang >= 158
                if in_arc:
                    if ang >= 158 or ang <= -92:
                        r, g, b = 225, 6, 0  # F1 red
                    elif -84 <= ang <= 22:
                        r, g, b = 249, 115, 22  # MotoGP orange
                    else:
                        r, g, b = 38, 44, 56

            # Shield outline + dark fill
            sx = abs(px - 256.0)
            sy = py - 172.0
            if 0 <= sy <= 200:
                if sy <= 92:
                    half_w = 74.0
                    top_edge = abs(sy - sx * 0.40) < 9.5 and sx <= 78
                else:
                    t = (sy - 92.0) / 108.0
                    half_w = 74.0 * max(0.0, 1.0 - t ** 1.45)
                    top_edge = False
                if sx <= half_w:
                    if top_edge or abs(sx - half_w) < 9.5 or (sy > 190 and sx < 12):
                        r, g, b = 34, 197, 94  # Safe green border
                    else:
                        r, g, b = 14, 16, 20

            # Checkmark inside shield: (222,268)->(246,292)->(294,240)
            def _seg_dist(x0, y0, x1, y1):
                vx, vy = x1 - x0, y1 - y0
                wx, wy = px - x0, py - y0
                denom = vx * vx + vy * vy
                t = max(0.0, min(1.0, (wx * vx + wy * vy) / denom))
                return math.hypot(px - (x0 + t * vx), py - (y0 + t * vy))

            if min(_seg_dist(222, 268, 246, 292), _seg_dist(246, 292, 294, 240)) < 8.0:
                r, g, b = 34, 197, 94

            # Bottom 4 start lights
            for lx, col in [
                (196, (225, 6, 0)),
                (236, (225, 6, 0)),
                (276, (249, 115, 22)),
                (316, (34, 197, 94)),
            ]:
                if math.hypot(px - lx, py - 414) <= 12:
                    r, g, b = col

            rows.extend((r, g, b, a))

    raw = bytes(rows)
    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", ihdr) + _chunk(b"IDAT", zlib.compress(raw, 9)) + _chunk(b"IEND", b"")
    path.write_bytes(png)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    (OUT_DIR / "icon.svg").write_text(SVG_CONTENT, encoding="utf-8")
    _write_png(OUT_DIR / "icon-192.png", 192)
    _write_png(OUT_DIR / "icon-512.png", 512)
    print(f"Generated icons in {OUT_DIR}")


if __name__ == "__main__":
    main()
