"""Cut each Tiny Seek target out of its scene as a transparent PNG (tray icon).

    python scripts/seek-cutouts.py <stage id>            # all targets of the stage
    python scripts/seek-cutouts.py <stage id> --sheet x.png   # also write a preview sheet

Reads src/features/seek/data/stages.ts, writes public/images/seek/<id>/<index>.png.
The art has dark outlines: light pixels connected to the crop border are background;
what the outlines enclose is the object. Per-target tuning lives in CUT_TUNING below
(grow = how many px to thicken outlines to close gaps; pad = extra crop margin;
erase = image-space rectangles [x0,y0,x1,y1] to wipe from the mask, for neighbours that stick on;
drop = [[r,g,b,tol], ...] colours to wipe, for background showing through gaps in the object;
gray_only = keep only colourless pixels, for grey/black objects with a tinted fringe;
segment = path of a ready-made cutout (e.g. a grok.com segment PNG) to use as the icon instead).
"""
import json, re, sys
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

# stage id -> target index -> overrides
CUT_TUNING: dict[str, dict[int, dict]] = {
    'kitchen': {
        3: {'grow': 1},                                                # 국자: keep the rail off
        6: {'drop': [[150, 105, 165, 55]]},                            # 화분: window tree between leaves
        9: {'erase': [[0, 340, 64, 420], [0, 401, 220, 420]]},         # 냄비: lettuce, stove
    },
    'market': {  # all icons isolated from scene crops with a Codex edit (icon-jobs.json)
        0: {'segment': 'generated-images/seek-codex2/icons/umbrella.png'},
        1: {'segment': 'generated-images/seek-codex2/icons/crown.png'},
        2: {'segment': 'generated-images/seek-codex2/icons/trumpet.png'},
        3: {'segment': 'generated-images/seek-codex2/icons/magnifier.png'},
        4: {'segment': 'generated-images/seek-codex2/icons/hourglass.png'},
        5: {'segment': 'generated-images/seek-codex2/icons/kite.png'},
        6: {'segment': 'generated-images/seek-codex2/icons/balloon.png'},
        7: {'segment': 'generated-images/seek-codex2/icons/teapot.png'},
        8: {'segment': 'generated-images/seek-codex2/icons/banana.png'},
        9: {'segment': 'generated-images/seek-codex2/icons/carrot.png'},
        10: {'segment': 'generated-images/seek-codex2/icons/mushroom.png'},
        11: {'segment': 'generated-images/seek-codex2/icons/fish.png'},
        12: {'segment': 'generated-images/seek-codex2/icons/glasses.png'},
        13: {'segment': 'generated-images/seek-codex2/icons/watch.png'},
        14: {'segment': 'generated-images/seek-codex2/icons/boot.png'},
    },
    'toyshop': {
        0: {'segment': 'generated-images/seek-grok1/hanging-black-sunglasses.png'},
        1: {'segment': 'generated-images/seek-grok1/hanging-paper-airplane/hanging-paper-airplane-1.png'},
        2: {'segment': 'generated-images/seek-grok1/toy-sailboat/toy-sailboat-1.png'},
        3: {'segment': 'generated-images/seek-grok1/toy-horse.png'},
        # no grok segment for these: isolated from scene crops with a Codex edit (icon-jobs.json)
        4: {'segment': 'generated-images/seek-grok1/icons/key.png'},
        5: {'segment': 'generated-images/seek-grok1/icons/anchor.png'},
        6: {'segment': 'generated-images/seek-grok1/icons/button.png'},
        7: {'segment': 'generated-images/seek-grok1/icons/feather.png'},
        8: {'segment': 'generated-images/seek-grok1/icons/envelope.png'},
        9: {'segment': 'generated-images/seek-grok1/icons/hanger.png'},
        10: {'segment': 'generated-images/seek-grok1/icons/dice.png'},
        11: {'segment': 'generated-images/seek-grok1/icons/shovel.png'},
        12: {'segment': 'generated-images/seek-grok1/icons/lollipop.png'},
        13: {'segment': 'generated-images/seek-grok1/icons/whistle.png'},
        14: {'segment': 'generated-images/seek-grok1/icons/cherry.png'},
    },
    'attic': {
        9: {'gray_only': True},                                        # 호루라기: brown shelf fringe
        13: {'drop': [[222, 163, 104, 18]]},                           # 옷걸이: floor inside the triangle
    },
}


def cut(lum, grow, dark_thr=95):
    dark = ndi.binary_dilation(lum < dark_thr, iterations=grow)
    lab, _ = ndi.label(~dark)
    border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    obj = ndi.binary_fill_holes(~np.isin(lab, list(border)))
    # drop thin strokes (hanging rail, hook wires, stray lines)
    obj = ndi.binary_opening(obj, structure=np.ones((3, 3)), iterations=3)
    lab2, n2 = ndi.label(obj)
    if n2 == 0:
        return obj
    sizes = ndi.sum(obj, lab2, range(1, n2 + 1))
    keep = [k + 1 for k, s in enumerate(sizes) if s >= sizes.max() * 0.15]
    return ndi.binary_fill_holes(np.isin(lab2, keep))


def cutout(arr, box, grow=None, pad=4, dark_thr=95, erase=(), drop=(), gray_only=False):
    H, W = arr.shape[:2]
    x0, y0, x1, y1 = box
    x0, y0, x1, y1 = max(0, x0 - pad), max(0, y0 - pad), min(W, x1 + pad), min(H, y1 + pad)
    crop = arr[y0:y1, x0:x1]
    lum = crop @ np.array([0.299, 0.587, 0.114])
    if grow is None:
        for grow in (1, 2, 3):
            mask = cut(lum, grow, dark_thr)
            if mask.sum() >= crop.shape[0] * crop.shape[1] * 0.3:
                break
    else:
        mask = cut(lum, grow, dark_thr)
    for ex0, ey0, ex1, ey1 in erase:
        mask[max(0, ey0 - y0):max(0, ey1 - y0), max(0, ex0 - x0):max(0, ex1 - x0)] = False
    for r, g, b, tol in drop:
        near = np.abs(crop - np.array([r, g, b])).max(axis=2) < tol
        # only wipe sizeable blobs of that colour, not anti-aliased outline pixels
        lab, n = ndi.label(near)
        if n:
            sizes = ndi.sum(near, lab, range(1, n + 1))
            big = np.isin(lab, [k + 1 for k, s in enumerate(sizes) if s >= 30])
            mask &= ~ndi.binary_dilation(big, iterations=2)
    if gray_only:
        # colourless objects (whistle, scissors...): wipe every tinted pixel, then refill the body
        sat = crop.max(axis=2) - crop.min(axis=2)
        mask &= sat < 28
        mask = ndi.binary_opening(mask, iterations=1)
        lab3, n3 = ndi.label(mask)
        if n3:
            sizes = ndi.sum(mask, lab3, range(1, n3 + 1))
            mask = ndi.binary_fill_holes(lab3 == (int(np.argmax(sizes)) + 1))
    out = Image.fromarray(np.dstack([crop.astype(np.uint8), (mask * 255).astype(np.uint8)]), 'RGBA')
    bb = out.getbbox()
    return out.crop(bb) if bb else out


def load_stage(stage_id):
    ts = open('src/features/seek/data/stages.ts', encoding='utf-8').read()
    start = ts.index(f"id: '{stage_id}'")
    end = ts.find("\n    },", start)
    block = ts[start:end]
    image = re.search(r"image: '([^']+)'", block).group(1)
    targets = [{'name': m[0], 'boxes': json.loads(m[1])}
               for m in re.findall(r"name: '([^']+)', boxes: (\[\[.*?\]\])", block)]
    return image, targets


if __name__ == '__main__':
    stage_id = sys.argv[1]
    image, targets = load_stage(stage_id)
    arr = np.asarray(Image.open('public' + image).convert('RGB')).astype(np.int16)
    out_dir = f'public/images/seek/{stage_id}'
    import os
    os.makedirs(out_dir, exist_ok=True)
    icons = []
    for i, t in enumerate(targets):
        tune = dict(CUT_TUNING.get(stage_id, {}).get(i, {}))
        seg = tune.pop('segment', None)
        if seg:
            icon = Image.open(seg).convert('RGBA')
            icon = icon.crop(icon.getbbox())
        else:
            icon = cutout(arr, t['boxes'][0], **tune)
        icon.save(f'{out_dir}/{i}.png')
        icons.append(icon)
        print(i, t['name'], icon.size)
    if '--sheet' in sys.argv:
        cell = 160
        sheet = Image.new('RGBA', (cell * len(icons), cell + 20), (240, 169, 59, 255))
        for i, ic in enumerate(icons):
            ic = ic.copy()
            ic.thumbnail((cell - 10, cell - 10))
            sheet.alpha_composite(ic, (i * cell + (cell - ic.width) // 2, 10 + (cell - ic.height) // 2))
        sheet.save(sys.argv[sys.argv.index('--sheet') + 1])
