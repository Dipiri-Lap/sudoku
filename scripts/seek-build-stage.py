"""Tiny Seek stage pipeline helpers (Codex scenes in generated-images/seek-stages/).

    python scripts/seek-build-stage.py prep <id>     # icon source crops + Codex isolate manifest
    python scripts/seek-build-stage.py publish <id>  # scene webp + icons -> public/, print stages.ts entry

Inputs per stage:
  generated-images/seek-stages/<id>.png            scene (from scene-jobs.json)
  generated-images/seek-stages/<id>.boxes.json     [{name, boxes:[[x0,y0,x1,y1],...], note}]
  generated-images/seek-stages/targets.json        English target descriptions (same order)
  generated-images/seek-stages/icons/<id>/<i>.png  isolated icons (Codex edit results, collected by hand)
"""
import json, os, sys
from PIL import Image

ROOT = 'generated-images/seek-stages'
META = {
    's01': ('공원 소풍', '#5fc98a'),
    's02': ('여름 해변', '#4fb3e0'),
    's03': ('동네 빵집', '#e0a35b'),
    's04': ('시골 농장', '#8cc152'),
    's05': ('장난감 방', '#b08be0'),
    's06': ('숲속 캠핑', '#3f9e6e'),
    's07': ('바닷속 탐험', '#2f7fc4'),
    's08': ('기차역', '#d9735b'),
    's09': ('눈 내리는 마을', '#6fa8dc'),
    's10': ('신나는 놀이공원', '#ef7fa6'),
    's11': ('꽃 피는 정원', '#7cc46b'),
    's12': ('두근두근 동물원', '#e3ad48'),
    's13': ('우주 정거장', '#5b5fb0'),
    's14': ('해적선 대모험', '#c98a52'),
    's15': ('조용한 도서관', '#4fa39a'),
    's16': ('달콤한 과자 나라', '#f39ab9'),
    's17': ('공룡 박물관', '#a8a35a'),
    's18': ('뚝딱뚝딱 공사장', '#f0a63a'),
    's19': ('마법사의 성', '#7a52b8'),
    's20': ('신선한 슈퍼마켓', '#5cbf8f'),
    's21': ('왁자지껄 교실', '#e5b85a'),
    's22': ('정글 탐험', '#5aa83a'),
    's23': ('얼음 나라 북극', '#7ec3e6'),
    's24': ('출동! 소방서', '#e0574a'),
    's25': ('레스토랑 주방', '#e98b5a'),
}


def load(stage_id):
    boxes = json.load(open(f'{ROOT}/{stage_id}.boxes.json', encoding='utf-8'))
    en = next(s for s in json.load(open(f'{ROOT}/targets.json', encoding='utf-8')) if s['id'] == stage_id)['targets']
    return boxes, en


def prep(stage_id):
    boxes, en = load(stage_id)
    im = Image.open(f'{ROOT}/{stage_id}.png').convert('RGB')
    src_dir = f'{ROOT}/icon-src/{stage_id}'
    out_dir = f'{ROOT}/icons/{stage_id}'
    os.makedirs(src_dir, exist_ok=True)
    os.makedirs(out_dir, exist_ok=True)
    jobs = []
    for i, t in enumerate(boxes):
        x0, y0, x1, y1 = t['boxes'][0]
        p = max(14, int(max(x1 - x0, y1 - y0) * 0.15))
        c = im.crop((max(0, x0 - p), max(0, y0 - p), min(im.width, x1 + p), min(im.height, y1 + p)))
        s = max(c.size)
        sq = Image.new('RGB', (s, s), (255, 255, 255))
        sq.paste(c, ((s - c.width) // 2, (s - c.height) // 2))
        sq.resize((512, 512), Image.LANCZOS).save(f'{src_dir}/{i}.png')
        jobs.append({
            'prompt': f'Isolate only the single {en[i]} from this image as a game icon on a transparent background. '
                      'Remove everything else (people, animals, furniture, other objects, background). Keep the exact same '
                      'drawing style, colors, outline thickness, angle and shape as in the source; complete any part that '
                      'was covered by other objects. Centered, nothing else in the image.',
            'mode': 'edit',
            'edit_target': f'{src_dir}/{i}.png',
            'background': 'transparent',
            'out': f'{out_dir}/{i}.png',
        })
    json.dump({'jobs': jobs}, open(f'{ROOT}/icon-jobs-{stage_id}.json', 'w'), indent=1)
    print(f'{len(jobs)} jobs -> {ROOT}/icon-jobs-{stage_id}.json')


def publish(stage_id):
    boxes, _ = load(stage_id)
    im = Image.open(f'{ROOT}/{stage_id}.png').convert('RGB')
    im.save(f'public/images/seek/{stage_id}.webp', quality=88)
    pub = f'public/images/seek/{stage_id}'
    os.makedirs(pub, exist_ok=True)
    for i in range(len(boxes)):
        ic = Image.open(f'{ROOT}/icons/{stage_id}/{i}.png').convert('RGBA')
        ic = ic.crop(ic.getbbox())
        ic.thumbnail((320, 320), Image.LANCZOS)
        ic.save(f'{pub}/{i}.png')
    title, bg = META[stage_id]
    rows = ',\n'.join(
        f"            {{ name: '{t['name']}', boxes: [{', '.join('[' + ', '.join(str(round(v)) for v in b) + ']' for b in t['boxes'])}] }}"
        for t in boxes)
    print(f"""    {{
        id: '{stage_id}',
        title: '{title}',
        image: '/images/seek/{stage_id}.webp',
        size: {im.width},
        height: {im.height},
        bg: '{bg}',
        targets: [
{rows},
        ],
    }},""")


if __name__ == '__main__':
    {'prep': prep, 'publish': publish}[sys.argv[1]](sys.argv[2])
