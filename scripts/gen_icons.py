#!/usr/bin/env python3
"""
Generates crisp vector SVG + 192x192 & 512x512 PNG icons for Android/iOS PWA
using pure Python (no Pillow dependency — writes antialiased supersampled RGBA PNGs).
"""
import math
import os
import struct
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ICONS_DIR = os.path.join(ROOT, 'icons')
os.makedirs(ICONS_DIR, exist_ok=True)

SVG = '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0f294a"/>
      <stop offset="55%" stop-color="#1b4d82"/>
      <stop offset="100%" stop-color="#2e76b8"/>
    </linearGradient>
    <linearGradient id="sun" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#fde68a"/>
      <stop offset="100%" stop-color="#f59e0b"/>
    </linearGradient>
    <linearGradient id="peak1" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="45%" stop-color="#dbeafe"/>
      <stop offset="100%" stop-color="#93c5fd"/>
    </linearGradient>
    <linearGradient id="peak2" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#f8fafc"/>
      <stop offset="100%" stop-color="#bfdbfe"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="112" fill="url(#sky)"/>
  <circle cx="152" cy="148" r="54" fill="url(#sun)" opacity="0.95"/>
  <circle cx="152" cy="148" r="78" fill="#fbbf24" opacity="0.18"/>
  <path d="M56 382 L188 188 L272 298 L352 152 L456 382 Z" fill="url(#peak1)" opacity="0.96"/>
  <path d="M188 188 L228 242 L205 248 L188 228 L166 250 L150 242 Z" fill="#ffffff"/>
  <path d="M352 152 L392 230 L368 222 L352 246 L332 224 L314 234 Z" fill="#ffffff"/>
  <path d="M96 382 L212 240 L318 382 Z" fill="url(#peak2)" opacity="0.65"/>
  <rect x="64" y="382" width="384" height="14" rx="7" fill="#38bdf8" opacity="0.7"/>
  <path d="M104 424 Q180 404 256 420 T408 416" fill="none" stroke="#93c5fd" stroke-width="10" stroke-linecap="round" opacity="0.75"/>
</svg>
'''

with open(os.path.join(ICONS_DIR, 'icon.svg'), 'w', encoding='utf-8') as f:
    f.write(SVG)


def write_png(path, size):
    # Supersampled 2x renderer of the Alpine Karakol emblem
    S = size * 2
    buf = bytearray(size * size * 4)

    def lerp(a, b, t):
        return a + (b - a) * t

    def blend(dst, src, a):
        return (
            dst[0] * (1 - a) + src[0] * a,
            dst[1] * (1 - a) + src[1] * a,
            dst[2] * (1 - a) + src[2] * a,
        )

    def in_tri(px, py, x1, y1, x2, y2, x3, y3):
        d1 = (px - x2) * (y1 - y2) - (x1 - x2) * (py - y2)
        d2 = (px - x3) * (y2 - y3) - (x2 - x3) * (py - y3)
        d3 = (px - x1) * (y3 - y1) - (x3 - x1) * (py - y1)
        has_neg = (d1 < 0) or (d2 < 0) or (d3 < 0)
        has_pos = (d1 > 0) or (d2 > 0) or (d3 > 0)
        return not (has_neg and has_pos)

    def sample(u, v):
        # Sky diagonal gradient
        t = max(0.0, min(1.0, (u * 0.55 + v * 0.65)))
        c = (lerp(15, 44, t), lerp(41, 118, t), lerp(74, 184, t))

        # Sun glow & disc at (0.30, 0.29)
        d_sun = math.hypot(u - 0.30, v - 0.29)
        if d_sun < 0.22:
            glow = max(0.0, 1.0 - d_sun / 0.22) ** 2 * 0.32
            c = blend(c, (253, 210, 90), glow)
        if d_sun < 0.105:
            st = max(0.0, min(1.0, (u - 0.20) / 0.21))
            sun_c = (253, lerp(230, 165, st), lerp(138, 18, st))
            edge = max(0.0, min(1.0, (0.105 - d_sun) / 0.008))
            c = blend(c, sun_c, edge)

        # Back right peak (Terskey Alatoo main summit)
        if in_tri(u, v, 0.38, 0.75, 0.69, 0.29, 0.90, 0.75):
            pt = max(0.0, min(1.0, (v - 0.29) / 0.46))
            pc = (lerp(255, 165, pt), lerp(255, 206, pt), lerp(255, 248, pt))
            # Subtle shadow on right slope
            if u > 0.69:
                pc = blend(pc, (115, 168, 224), 0.32)
            c = pc

        # Front left peak
        if in_tri(u, v, 0.10, 0.75, 0.37, 0.36, 0.66, 0.75):
            pt = max(0.0, min(1.0, (v - 0.36) / 0.39))
            pc = (lerp(255, 198, pt), lerp(255, 226, pt), lerp(255, 252, pt))
            if u > 0.37:
                pc = blend(pc, (140, 185, 232), 0.25)
            c = pc

        # Lake Issyk-Kul horizon band
        if 0.75 <= v <= 0.79 and 0.11 <= u <= 0.89:
            c = blend(c, (56, 189, 248), 0.80)

        # Crisp temperature wave accent below lake
        wave_y = 0.84 + 0.018 * math.sin((u - 0.18) * math.pi * 3.0)
        if 0.18 <= u <= 0.82 and abs(v - wave_y) < 0.013:
            c = blend(c, (248, 250, 252), 0.85)

        return c

    for y in range(size):
        for x in range(size):
            r = g = b = 0.0
            for dy in (0.25, 0.75):
                for dx in (0.25, 0.75):
                    cr, cg, cb = sample((x + dx) / size, (y + dy) / size)
                    r += cr
                    g += cg
                    b += cb
            idx = (y * size + x) * 4
            buf[idx] = int(round(r / 4))
            buf[idx + 1] = int(round(g / 4))
            buf[idx + 2] = int(round(b / 4))
            buf[idx + 3] = 255

    raw = bytearray()
    stride = size * 4
    for y in range(size):
        raw.append(0)
        raw.extend(buf[y * stride:(y + 1) * stride])

    def chunk(ctype, data):
        return struct.pack('>I', len(data)) + ctype + data + struct.pack('>I', zlib.crc32(ctype + data) & 0xffffffff)

    ihdr = struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0)
    png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', ihdr) + chunk(b'IDAT', zlib.compress(bytes(raw), 9)) + chunk(b'IEND', b'')
    with open(path, 'wb') as f:
        f.write(png)
    print(f'Wrote {path} ({len(png):,} bytes)')


write_png(os.path.join(ICONS_DIR, 'icon-192.png'), 192)
write_png(os.path.join(ICONS_DIR, 'icon-512.png'), 512)
