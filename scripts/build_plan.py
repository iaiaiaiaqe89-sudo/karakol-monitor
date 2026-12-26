#!/usr/bin/env python3
"""Рельеф сверху для шапки сводки и сравнения. Запускается вручную, один раз.

Нужны numpy и pillow. Высоты те же, что у панорамы (scripts/build_relief.py, кэш raw/dem/).
Результат: <папка>/plan-dark.webp и plan-light.webp, рядом половинные -s для телефона. Краски уже под тему,
чтобы браузеру не приходилось перекрашивать картинку.
Границы в долготах и широтах повторены в app/js/plan.js, проекция Меркатора.
"""
import math, os, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image
import build_relief as R

LON0, LON1, LAT0, LAT1 = 66.0, 83.5, 38.95, 45.9
# тема: низины, вершины, вода, сила тени
THEMES = {'dark': ((13, 27, 42), (66, 90, 114), (21, 66, 104), 1.5), 'light': ((232, 239, 243), (252, 253, 254), (178, 211, 235), .62)}


def main():
    out = sys.argv[1]
    M = np.zeros(((R.Y1 - R.Y0 + 1) * 256, (R.X1 - R.X0 + 1) * 256), np.float32)
    with ThreadPoolExecutor(8) as ex:
        for (x, y), a in ex.map(R.fetch, [(x, y) for x in range(R.X0, R.X1 + 1) for y in range(R.Y0, R.Y1 + 1)]):
            M[(y - R.Y0) * 256:(y - R.Y0 + 1) * 256, (x - R.X0) * 256:(x - R.X0 + 1) * 256] = a
    yy, xx = np.mgrid[0:M.shape[0], 0:M.shape[1]]
    lon = (xx + .5 + R.X0 * 256) / R.N * 360 - 180
    lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * (yy + .5 + R.Y0 * 256) / R.N))))
    wt = np.zeros_like(M)
    for a, b, c, d, h, t in R.LAKES: wt[(lon > a) & (lon < b) & (lat > c) & (lat < d) & (M < h + t)] = 1
    wt = R.blur(wt, 1.0); D = np.maximum(M, 200)
    # Свет с северо-запада, как принято на картах; мелкие складки приглушены широкой отмывкой
    m = 40075016.7 * np.cos(np.radians(lat)) / R.N
    def shade(B, k):
        gy, gx = np.gradient(B); gx, gy = gx / m * k, gy / m * k
        az, al = math.radians(315), math.radians(45); n = np.sqrt(gx * gx + gy * gy + 1)
        return np.clip((-gx * math.sin(az) * math.cos(al) + gy * math.cos(az) * math.cos(al) + math.sin(al)) / n, 0, 1)
    s = shade(R.blur(D, .8), 2.2) * .62 + shade(R.blur(D, 5), 3.4) * .38
    s = s * (1 - wt) + .7 * wt; h = np.clip((D - 300) / 4200, 0, 1) ** .7
    im = np.dstack([s, h, wt]); x0, x1 = R.px(LON0), R.px(LON1); y0, y1 = R.py(LAT1), R.py(LAT0)
    im = im[int(round(float(y0))):int(round(float(y1))), int(round(float(x0))):int(round(float(x1)))]
    print(im.shape, 'высота', float(M.min()), float(M.max()))
    for name, (lo, hi, water, g) in THEMES.items():
        lo, hi, water = (np.array(c, np.float32) for c in (lo, hi, water)); s, h, w = (im[..., k:k + 1] for k in range(3))
        v = (lo + (hi - lo) * h) * (s * 255 / 178) ** g; v = np.clip(v + (water - v) * w, 0, 255)
        P = Image.fromarray((v + .5).astype(np.uint8)); P.save(os.path.join(out, f'plan-{name}.webp'), quality=64, method=6)
        P.resize((P.width // 2, P.height // 2), Image.LANCZOS).save(os.path.join(out, f'plan-{name}-s.webp'), quality=66, method=6)


if __name__ == '__main__': main()
