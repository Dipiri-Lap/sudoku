"""Side-by-side check sheet: scene crop (first box) vs tray icon, per target.

usage: python scripts/seek-check-icons.py <outdir> [sid ...]   (no sids = all stages)
Writes <outdir>/<sid>.png. Left of each pair = what is actually in the scene,
right = the icon the player is asked to find. Look for pairs that differ.
"""
import re, sys, os
from PIL import Image, ImageDraw, ImageFont

src = open('src/features/seek/data/stages.ts', encoding='utf-8').read()
blocks = src.split("        id: '")[1:]
out = sys.argv[1]
want = set(sys.argv[2:])
os.makedirs(out, exist_ok=True)
try:
    font = ImageFont.truetype('C:/Windows/Fonts/malgun.ttf', 18)
except OSError:
    font = ImageFont.load_default()

C = 170  # cell size
for b in blocks:
    sid = b[:b.index("'")]
    if want and sid not in want:
        continue
    img = re.search(r"image: '([^'?]+)", b).group(1)
    scene = Image.open('public' + img).convert('RGB')
    tg = re.findall(r"\{ name: '([^']+)', boxes: \[\[(\d+), (\d+), (\d+), (\d+)\]", b)
    cols = 4
    rows = (len(tg) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * (2 * C + 30), rows * (C + 34)), (70, 80, 100))
    d = ImageDraw.Draw(sheet)
    for i, (name, *q) in enumerate(tg):
        x0, y0, x1, y1 = map(int, q)
        p = int(max(x1 - x0, y1 - y0) * 0.12)
        cr = scene.crop((max(0, x0 - p), max(0, y0 - p), min(scene.width, x1 + p), min(scene.height, y1 + p)))
        cr.thumbnail((C, C))
        ic = Image.open(f'public/images/seek/{sid}/{i}.png').convert('RGBA')
        ic.thumbnail((C, C))
        ox, oy = (i % cols) * (2 * C + 30), (i // cols) * (C + 34)
        sheet.paste(cr, (ox + (C - cr.width) // 2, oy + (C - cr.height) // 2))
        bg = Image.new('RGB', (C, C), (235, 235, 235))
        sheet.paste(bg, (ox + C + 4, oy))
        sheet.paste(ic, (ox + C + 4 + (C - ic.width) // 2, oy + (C - ic.height) // 2), ic)
        d.text((ox + 4, oy + C + 4), f'{i}. {name}', fill='white', font=font)
    sheet.save(f'{out}/{sid}.png')
    print(sid, len(tg))
