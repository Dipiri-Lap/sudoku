"""Redo selected Tiny Seek tray icons whose drawing does not match the scene.

    python scripts/seek-icon-redo.py make <tag> s36:3 s12:5 ...   # sheet + Codex job (max 16 items)
    python scripts/seek-icon-redo.py split <tag> <png>           # cut result -> public/images/seek/<sid>/<i>.png

Crops come from the published (already cropped) webp + the first box in stages.ts, so it works for every stage.
The prompt insists on copying the object exactly as drawn in the scene, not a generic version of its name.
"""
import json, math, os, re, sys
from PIL import Image

ROOT = 'generated-images/seek-stages/redo'
CELL, COLS, FIT = 256, 4, 190


def stages():
    src = open('src/features/seek/data/stages.ts', encoding='utf-8').read()
    out = {}
    for b in src.split("        id: '")[1:]:
        sid = b[:b.index("'")]
        img = re.search(r"image: '([^'?]+)", b).group(1)
        tg = re.findall(r"\{ name: '([^']+)', boxes: \[\[(\d+), (\d+), (\d+), (\d+)\]", b)
        out[sid] = (img, [(n, tuple(map(int, q))) for n, *q in tg])
    return out


def en_name(sid, i, ko):
    try:
        t = next(s for s in json.load(open('generated-images/seek-stages/targets.json', encoding='utf-8')) if s['id'] == sid)
        return f"{t['targets'][i]} ({ko})"
    except Exception:
        return ko


def grid(n):
    rows = math.ceil(n / COLS)
    return rows, (1024, 1024) if rows <= 4 else (1024, 1536)


def make(tag, items):
    st = stages()
    assert len(items) <= 16
    rows, size = grid(len(items))
    sheet = Image.new('RGB', size, (255, 255, 255))
    oy = (size[1] - rows * CELL) // 2
    names = []
    for k, it in enumerate(items):
        sid, i = it.split(':')
        i = int(i)
        img, tg = st[sid]
        ko, (x0, y0, x1, y1) = tg[i]
        im = Image.open('public' + img).convert('RGB')
        p = max(8, int(max(x1 - x0, y1 - y0) * 0.08))
        c = im.crop((max(0, x0 - p), max(0, y0 - p), min(im.width, x1 + p), min(im.height, y1 + p)))
        kk = FIT / max(c.size)
        c = c.resize((max(1, round(c.width * kk)), max(1, round(c.height * kk))), Image.LANCZOS)
        cx, cy = (k % COLS) * CELL, oy + (k // COLS) * CELL
        sheet.paste(c, (cx + (CELL - c.width) // 2, cy + (CELL - c.height) // 2))
        names.append(en_name(sid, i, ko))
    os.makedirs(ROOT, exist_ok=True)
    src = f'{ROOT}/{tag}-src.png'
    sheet.save(src)
    json.dump(items, open(f'{ROOT}/{tag}-items.json', 'w'))
    cells = '\n'.join(f'- row {k // COLS + 1}, column {k % COLS + 1}: {n}' for k, n in enumerate(names))
    prompt = (
        f'This image is a sheet of {len(items)} small picture crops arranged in a grid of {COLS} columns and {rows} rows '
        f'(each cell is a {CELL}x{CELL} square{", the grid is vertically centred" if oy else ""}). '
        'Turn it into a game icon sheet: in EVERY cell keep ONLY the single object named below, remove everything else '
        '(people, hands, animals, furniture, neighbouring objects, background), and complete any part that was cut off '
        'or covered. IMPORTANT: copy the object EXACTLY as it is drawn in the crop - the same structure, the same number '
        'of parts, rungs, pegs, legs or pieces, the same colours and patterns, the same angle. Do NOT replace it with a '
        'typical or generic version of its name; the name is only a hint for which object to keep. '
        'Keep each object in exactly the same cell, centred, about the same size, with clear empty space between cells; '
        'never move an object into another cell and never add new objects. Same flat cartoon style with thick dark '
        'outlines. Fully transparent background, no grid lines, no text.\n'
        f'Cells:\n{cells}'
    )
    job = {'jobs': [{'prompt': prompt, 'mode': 'edit', 'edit_target': src, 'background': 'transparent',
                     'size': f'{size[0]}x{size[1]}', 'out': f'{ROOT}/{tag}-out.png'}]}
    json.dump(job, open(f'{ROOT}/{tag}.json', 'w'), indent=1)
    print(f'{len(items)} items -> {src}, {ROOT}/{tag}.json')


def split(tag, png):
    items = json.load(open(f'{ROOT}/{tag}-items.json'))
    rows, size = grid(len(items))
    out = Image.open(png).convert('RGBA')
    W, H = out.size
    if abs(W / H - size[0] / size[1]) < 0.02:
        k = W / size[0]
        cw = ch = CELL * k
        ox, oy = 0, (H - rows * ch) / 2
    else:
        cw, ch, ox, oy = W / COLS, H / rows, 0, 0
        print(f'  reflowed canvas {W}x{H}')
    for k, it in enumerate(items):
        sid, i = it.split(':')
        cx, cy = ox + (k % COLS) * cw, oy + (k // COLS) * ch
        cell = out.crop((round(cx), round(cy), round(cx + cw), round(cy + ch)))
        bb = cell.getchannel('A').point(lambda v: 255 if v > 24 else 0).getbbox()
        if not bb:
            print(f'  {it}: EMPTY')
            continue
        ic = cell.crop(bb)
        for d in (f'public/images/seek/{sid}', f'generated-images/seek-stages/icons/{sid}'):
            if os.path.isdir(d):
                ic.save(f'{d}/{i}.png')
        edge = bb[0] == 0 or bb[1] == 0 or bb[2] == cell.width or bb[3] == cell.height
        print(f'  {it}: {ic.size}' + ('  TOUCHES EDGE' if edge else ''))


if __name__ == '__main__':
    if sys.argv[1] == 'make':
        make(sys.argv[2], sys.argv[3:])
    else:
        split(sys.argv[2], sys.argv[3])
