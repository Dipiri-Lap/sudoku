"""Tiny Seek: make all of a stage's tray icons with ONE Codex edit instead of one per target.

    python scripts/seek-icon-sheet.py make <id>            # icon-sheet-src/<id>.png + icon-sheet-<id>.json (1 job)
    python scripts/seek-icon-sheet.py split <id> <png>     # cut the Codex result into icons/<id>/<i>.png

The source sheet is a 4-column grid of 256px cells (1024 wide), each holding the target's scene crop
shrunk to ~190px and centred, with wide white gutters so objects stay inside their own cell.
"""
import json, math, os, sys
import numpy as np
from scipy import ndimage
from PIL import Image

ROOT = 'generated-images/seek-stages'
CELL, COLS, FIT = 256, 4, 190


def load(sid):
    boxes = json.load(open(f'{ROOT}/{sid}.boxes.json', encoding='utf-8'))
    en = next(s for s in json.load(open(f'{ROOT}/targets.json', encoding='utf-8')) if s['id'] == sid)['targets']
    return boxes, en


def grid(n):
    rows = math.ceil(n / COLS)
    return rows, (1024, 1024) if rows <= 4 else (1024, 1536)


def make(sid):
    boxes, en = load(sid)
    n = len(boxes)
    rows, size = grid(n)
    assert rows * CELL <= size[1], 'too many targets for one sheet'
    im = Image.open(f'{ROOT}/{sid}.png').convert('RGB')
    sheet = Image.new('RGB', size, (255, 255, 255))
    oy = (size[1] - rows * CELL) // 2
    for i, t in enumerate(boxes):
        x0, y0, x1, y1 = t['boxes'][0]
        p = max(8, int(max(x1 - x0, y1 - y0) * 0.08))
        c = im.crop((max(0, x0 - p), max(0, y0 - p), min(im.width, x1 + p), min(im.height, y1 + p)))
        c.thumbnail((FIT, FIT), Image.LANCZOS) if max(c.size) > FIT else None
        if max(c.size) < FIT:
            k = FIT / max(c.size)
            c = c.resize((max(1, round(c.width * k)), max(1, round(c.height * k))), Image.LANCZOS)
        cx, cy = (i % COLS) * CELL, oy + (i // COLS) * CELL
        sheet.paste(c, (cx + (CELL - c.width) // 2, cy + (CELL - c.height) // 2))
    os.makedirs(f'{ROOT}/icon-sheet-src', exist_ok=True)
    src = f'{ROOT}/icon-sheet-src/{sid}.png'
    sheet.save(src)
    cells = '\n'.join(f'- row {i // COLS + 1}, column {i % COLS + 1}: {en[i]}' for i in range(n))
    prompt = (
        f'This image is a sheet of {n} small picture crops arranged in a grid of {COLS} columns and {rows} rows '
        f'(each cell is a {CELL}x{CELL} square{", the grid is vertically centred" if oy else ""}). '
        'Turn it into a game icon sheet: in EVERY cell keep ONLY the single object named below, remove everything else '
        '(people, hands, animals, furniture, neighbouring objects, background), and complete any part that was cut off '
        'or covered. Copy each object EXACTLY as it is drawn in its crop (same structure, same number of parts, same colours '
        'and patterns, same angle); do NOT replace it with a typical or generic version of its name, the name is only a hint. '
        'Keep each object in exactly the same cell, centred, about the same size, with clear empty space '
        'between cells; never move an object into another cell and never add new objects. Keep the exact same flat '
        'cartoon drawing style, colours, thick dark outlines, angle and shape as in the crop. Fully transparent '
        'background, no grid lines, no text.\n'
        f'Cells:\n{cells}'
    )
    job = {'jobs': [{'prompt': prompt, 'mode': 'edit', 'edit_target': src, 'background': 'transparent',
                     'size': f'{size[0]}x{size[1]}', 'out': f'{ROOT}/icon-sheet-{sid}.png'}]}
    json.dump(job, open(f'{ROOT}/icon-sheet-{sid}.json', 'w'), indent=1)
    print(f'{n} targets, {rows} rows -> {src}, {ROOT}/icon-sheet-{sid}.json')


def split(sid, png):
    boxes, _ = load(sid)
    n = len(boxes)
    rows, size = grid(n)
    out = Image.open(png).convert('RGBA')
    W, H = out.size
    if abs(W / H - size[0] / size[1]) < 0.02:
        # same layout as the source sheet (just rescaled)
        k = W / size[0]
        cw = ch = CELL * k
        ox, oy = 0, (H - rows * ch) / 2
    else:
        # Codex reflowed the sheet to another canvas: assume the same 4-column grid spread over the whole image
        cw, ch, ox, oy = W / COLS, H / rows, 0, 0
        print(f'  reflowed canvas {W}x{H}: using {COLS}x{rows} cells of {cw:.0f}x{ch:.0f}')
    os.makedirs(f'{ROOT}/icons/{sid}', exist_ok=True)
    a = out.getchannel('A')
    # objects sometimes poke into a neighbouring cell: give every connected blob to the cell holding most of it
    lab, cnt = ndimage.label(np.asarray(a) > 24, structure=np.ones((3, 3)))
    ys, xs = np.nonzero(lab)
    cell_of = np.clip(((ys - oy) // ch).astype(int), 0, rows - 1) * COLS + np.clip(((xs - ox) // cw).astype(int), 0, COLS - 1)
    votes = np.zeros((cnt + 1, rows * COLS), int)
    np.add.at(votes, (lab[ys, xs], cell_of), 1)
    owner = votes.argmax(1)
    owner[0] = -1
    for i in range(n):
        cx, cy = ox + (i % COLS) * cw, oy + (i // COLS) * ch
        cell = out.crop((round(cx), round(cy), round(cx + cw), round(cy + ch)))
        CW, CH = cell.size
        bb = cell.getchannel('A').point(lambda v: 255 if v > 24 else 0).getbbox()
        if not bb:
            print(f'  {i}: EMPTY cell')
            continue
        edge = bb[0] == 0 or bb[1] == 0 or bb[2] == CW or bb[3] == CH
        if edge:
            # cut by blobs instead of by the cell so nothing is chopped off or left over from a neighbour
            m = Image.fromarray(((owner[lab] == i) * 255).astype('uint8'))
            whole = Image.new('RGBA', out.size, (0, 0, 0, 0))
            whole.paste(out, (0, 0), m)
            fb = m.getbbox()
            if fb and fb[2] - fb[0] < cw * 1.4 and fb[3] - fb[1] < ch * 1.4:
                whole.crop(fb).save(f'{ROOT}/icons/{sid}/{i}.png')
                print(f'  {i}: {fb[2] - fb[0]}x{fb[3] - fb[1]}  crossed its cell, cut by shape')
                continue
        cell.crop(bb).save(f'{ROOT}/icons/{sid}/{i}.png')
        print(f'  {i}: {bb[2] - bb[0]}x{bb[3] - bb[1]}' + ('  TOUCHES CELL EDGE' if edge else ''))
    print('opaque pixels share:', round(sum(1 for v in a.getdata() if v > 24) / (W * H), 3))


if __name__ == '__main__':
    {'make': lambda: make(sys.argv[2]), 'split': lambda: split(sys.argv[2], sys.argv[3])}[sys.argv[1]]()
