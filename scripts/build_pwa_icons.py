#!/usr/bin/env python3
"""
Deterministic pure-stdlib PNG emblem generator for Vanguard PWA icons (192x192 and 512x512).
Draws a dark tactical olive/slate emblem with a gold V-chevron and tactical scope reticle ring.
"""
from __future__ import annotations

import math
import os
import struct
import zlib

OUT_DIR = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "../frontend/public/icons")
)
os.makedirs(OUT_DIR, exist_ok=True)


def _png_chunk(chunk_type: bytes, data: bytes) -> bytes:
    chunk = chunk_type + data
    crc = zlib.crc32(chunk) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + chunk + struct.pack(">I", crc)


def render_icon(size: int, out_path: str) -> None:
    cx = size * 0.5
    cy = size * 0.5
    raw = bytearray()

    for y in range(size):
        raw.append(0)  # filter type 0
        ny = (y - cy) / (size * 0.5)
        for x in range(size):
            nx = (x - cx) / (size * 0.5)
            r = math.hypot(nx, ny)

            # Deep tactical forest/slate background radial gradient
            grad = max(0.0, 1.0 - r * 0.65)
            cr = int(12 + 16 * grad)
            cg = int(20 + 28 * grad)
            cb = int(24 + 22 * grad)
            ca = 255

            # Outer subtle slate frame ring
            if 0.80 <= r <= 0.86:
                cr, cg, cb = 56, 189, 248

            # Inner amber tactical crosshair circle
            if 0.56 <= r <= 0.61:
                cr, cg, cb = 230, 157, 36

            # Scope cardinal tick marks
            if (0.42 <= r <= 0.68) and (abs(nx) < 0.025 or abs(ny) < 0.025):
                cr, cg, cb = 230, 157, 36

            # Bold Gold "V" Tactical Chevron in Center
            # Two angled arms meeting at (0, +0.34)
            v_y = ny + 0.02
            in_left_arm = (
                -0.36 <= v_y <= 0.34
                and abs(nx + (0.34 - v_y) * 0.62) < 0.085
            )
            in_right_arm = (
                -0.36 <= v_y <= 0.34
                and abs(nx - (0.34 - v_y) * 0.62) < 0.085
            )
            if in_left_arm or in_right_arm:
                cr, cg, cb = 245, 179, 66

            # Center crimson laser sight dot
            if r <= 0.065:
                cr, cg, cb = 239, 68, 68

            raw.extend((cr, cg, cb, ca))

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw), level=9)
    png_bytes = (
        b"\x89PNG\r\n\x1a\n"
        + _png_chunk(b"IHDR", ihdr)
        + _png_chunk(b"IDAT", idat)
        + _png_chunk(b"IEND", b"")
    )
    with open(out_path, "wb") as f:
        f.write(png_bytes)


def main() -> None:
    render_icon(192, os.path.join(OUT_DIR, "icon-192.png"))
    render_icon(512, os.path.join(OUT_DIR, "icon-512.png"))
    print("Generated 192x192 and 512x512 VANGUARD PWA icons.")


if __name__ == "__main__":
    main()
