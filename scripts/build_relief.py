#!/usr/bin/env python3
"""Панорама рельефа для главной страницы. Запускается вручную, только если меняется ракурс.

Нужны numpy и pillow. Высоты: открытые плитки terrarium (AWS), кэш в raw/dem/.
Результат: app/assets/relief.webp, water.webp и камера в data/relief.json.
Новым станциям этот скрипт не нужен: их ставит на рельеф scripts/network.py.
"""
import json, math, os, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TILES = os.path.join(ROOT, 'raw', 'dem')
Z, X0, X1, Y0, Y1 = 8, 174, 188, 90, 97
CAM = dict(la0=45.2, la1=39.3, lo0=67.0, lo1=83.1, top=.285, p=1.8, ex=2.55e-5, s0=1.15, s1=1.0, b0=.925)
W, H, SS = 2880, 968, 2
LAKES = [(76.1, 78.45, 42.1, 42.85, 1601, 6), (77.0, 78.6, 43.6, 44.2, 475, 6), (74.9, 75.4, 41.7, 42.0, 3011, 6),
         (72.6, 73.4, 41.6, 41.95, 871, 8), (75.1, 75.5, 40.5, 40.75, 3526, 4)]
N = 2 ** Z * 256


def fetch(xy):
    p = os.path.join(TILES, f'{Z}_{xy[0]}_{xy[1]}.png')
    if not os.path.exists(p):
        with urllib.request.urlopen(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{xy[0]}/{xy[1]}.png', timeout=40) as r:
            open(p, 'wb').write(r.read())
    a = np.asarray(Image.open(p).convert('RGB')).astype(np.float32)
    return xy, a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768


def px(lon): return (np.asarray(lon) + 180) / 360 * N - X0 * 256 - .5
def py(lat): return (1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) / 2 * N - Y0 * 256 - .5


def samp(A, x, y):
    x = np.clip(x, 0, A.shape[1] - 2); y = np.clip(y, 0, A.shape[0] - 2)
    i, j = x.astype(int), y.astype(int); fx, fy = x - i, y - j
    return (A[j, i] * (1 - fx) + A[j, i + 1] * fx) * (1 - fy) + (A[j + 1, i] * (1 - fx) + A[j + 1, i + 1] * fx) * fy


def blur(a, s):
    r = int(3 * s); k = np.exp(-np.arange(-r, r + 1) ** 2 / (2 * s * s)); k /= k.sum()
    for ax in (0, 1):
        a = np.apply_along_axis(lambda v: np.convolve(np.pad(v, r, 'edge'), k, 'valid'), ax, a)
    return a.astype(np.float32)


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'app', 'assets')
    os.makedirs(TILES, exist_ok=True)
    M = np.zeros(((Y1 - Y0 + 1) * 256, (X1 - X0 + 1) * 256), np.float32)
    with ThreadPoolExecutor(8) as ex:
        for (x, y), a in ex.map(fetch, [(x, y) for x in range(X0, X1 + 1) for y in range(Y0, Y1 + 1)]):
            M[(y - Y0) * 256:(y - Y0 + 1) * 256, (x - X0) * 256:(x - X0 + 1) * 256] = a
    yy, xx = np.mgrid[0:M.shape[0], 0:M.shape[1]]
    lon = (xx + .5 + X0 * 256) / N * 360 - 180
    lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * (yy + .5 + Y0 * 256) / N))))
    wt = np.zeros_like(M)
    for a, b, c, d, h, t in LAKES: wt[(lon > a) & (lon < b) & (lat > c) & (lat < d) & (M < h + t)] = 1
    wt = blur(wt, 1.0); D = np.maximum(M, 300)
    B = blur(D, 1.5) * .72 + blur(D, 5) * .28; B2 = blur(B, 3.2)       # вдали рельеф мягче
    far = lambda d: np.clip((d - .35) / .5, 0, 1)
    c, w, h, K, K0 = CAM, W * SS, H * SS, 2700, 420
    cols = np.arange(w) + .5; Ys = np.empty((K + K0, w), np.int16); Hs = np.empty((K + K0, w), np.float32)
    ds = (np.arange(-K0, K) + .5) / K; lats = c['la0'] + (c['la1'] - c['la0']) * ds
    def lons(d): return c['lo0'] + (c['lo1'] - c['lo0']) * (1 - (.5 + (cols / w - .5) / (c['s0'] + (c['s1'] - c['s0']) * d)))
    for i, d in enumerate(ds):
        X, Y = px(lons(d)), np.full(w, py(lats[i])); t = far(d)
        Hs[i] = samp(B, X, Y) * (1 - t) + (samp(B2, X, Y) * t if t else 0)
        yb = c['b0'] - (c['b0'] - c['top']) * (1 - (1 - d) ** c['p'])
        Ys[i] = np.clip(np.round((yb - Hs[i] * c['ex'] * (1.15 - .15 * d)) * h), 0, h)
    Ym = np.minimum.accumulate(Ys, axis=0); rows = np.arange(h)
    e = np.zeros((h, w), np.float32); db = np.ones((h, w), np.float32); nx = np.zeros((h, w), np.float32); ny = nx.copy(); wa = nx.copy()
    gy, gx = np.gradient(B); gy2, gx2 = np.gradient(B2)
    for q in range(w):
        k = np.searchsorted(-Ym[:, q], -rows, side='left'); ok = k < K + K0; k = k[ok]; d = ds[k]
        X = px(c['lo0'] + (c['lo1'] - c['lo0']) * (1 - (.5 + (cols[q] / w - .5) / (c['s0'] + (c['s1'] - c['s0']) * d)))); Y = py(lats[k]); t = far(d)
        e[ok, q] = Hs[k, q]; db[ok, q] = np.maximum(d, 0); wa[ok, q] = samp(wt, X, Y)
        nx[ok, q] = (samp(gx, X, Y) * (1 - t) + samp(gx2, X, Y) * t) / 460
        ny[ok, q] = (samp(gy, X, Y) * (1 - t) + samp(gy2, X, Y) * t) / 460
    land = e > 0
    enc = lambda a: np.asarray(Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)).resize((W, H), Image.LANCZOS))
    q = lambda g: np.where(land, .5 + .5 * np.sign(g) * np.sqrt(np.minimum(np.abs(g) / 1.1, 1)), .5)
    atlas = np.vstack([enc(q(nx)), enc(q(ny)), enc(np.where(land, .2 + .8 * e / 7000, 0)), enc(db)])
    Image.fromarray(atlas).save(f'{out}/relief.webp', quality=78, method=6)
    Image.fromarray(enc(np.where(land, wa * 1.3 - .15, 0))).resize((W // 2, H // 2), Image.LANCZOS).save(f'{out}/water.webp', quality=70, method=6)
    p = os.path.join(ROOT, 'data', 'relief.json')
    json.dump(dict(camera=CAM, aspect=round(W / H, 5), sites={}), open(p, 'w'), indent=1)
    print({f: f'{os.path.getsize(f"{out}/{f}") // 1024} KB' for f in ('relief.webp', 'water.webp')}, 'atlas', atlas.shape)


if __name__ == '__main__':
    main()
