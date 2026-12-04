"""Find where grok segment PNGs (cropped, transparent) sit in the full scene.

    python scripts/seek-match-segments.py <scene> <seg.png> [<seg.png> ...]

Masked SSD over a range of scales (the segments are cut from a slightly larger render).
Prints: file scale x0 y0 x1 y1 score   (scene pixel box of the segment's opaque pixels)
"""
import sys
import numpy as np
from PIL import Image
from scipy.signal import fftconvolve

scene = np.asarray(Image.open(sys.argv[1]).convert('RGB')).astype(np.float32) / 255
H, W = scene.shape[:2]
DS = 2  # coarse search on a half-size scene
small = np.asarray(Image.fromarray((scene * 255).astype(np.uint8)).resize((W // DS, H // DS), Image.BILINEAR)).astype(np.float32) / 255


def ssd_map(img, tpl, m):
    """masked SSD of tpl over img for every top-left position (valid region)."""
    out = 0
    for c in range(3):
        I, T = img[..., c], tpl[..., c]
        mT = m * T
        out = out + fftconvolve(I * I, m[::-1, ::-1], mode='valid') \
                  - 2 * fftconvolve(I, mT[::-1, ::-1], mode='valid') + (mT * T).sum()
    return out / m.sum()


def prep(seg, scale):
    w, h = max(4, round(seg.width * scale)), max(4, round(seg.height * scale))
    a = np.asarray(seg.resize((w, h), Image.BILINEAR)).astype(np.float32) / 255
    return a[..., :3], (a[..., 3] > 0.6).astype(np.float32)


for path in sys.argv[2:]:
    seg = Image.open(path).convert('RGBA')
    best = None
    for scale in np.arange(0.80, 1.06, 0.02):
        tpl, m = prep(seg, scale / DS)
        if m.sum() < 20 or tpl.shape[0] >= small.shape[0] or tpl.shape[1] >= small.shape[1]:
            continue
        d = ssd_map(small, tpl, m)
        y, x = np.unravel_index(np.argmin(d), d.shape)
        if best is None or d[y, x] < best[0]:
            best = (d[y, x], scale, x * DS, y * DS)
    _, scale, x, y = best
    # refine at full resolution around the coarse hit
    tpl, m = prep(seg, scale)
    r = 6
    y0, x0 = max(0, y - r), max(0, x - r)
    win = scene[y0:y + tpl.shape[0] + r, x0:x + tpl.shape[1] + r]
    d = ssd_map(win, tpl, m)
    yy, xx = np.unravel_index(np.argmin(d), d.shape)
    X, Y = x0 + xx, y0 + yy
    ys, xs = np.nonzero(m)
    print(path, f'{scale:.2f}', X + xs.min(), Y + ys.min(), X + xs.max() + 1, Y + ys.max() + 1, f'{d[yy, xx]:.4f}')
