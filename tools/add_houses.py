"""Add (or replace) a few sprites on the house sheet without repacking the rest: for new hex buildings rendered on
their own, so the sprites already there stay exactly as they are.
Each sprite gets the same treatment as in pack_houses.py (despeckled, the 1px darkened outline, no dashed braces;
a `_g` ground layer no outline), goes in the first free slot of the sheet's last page (a new page when that's full),
and brings its walking grid, door and ground layer from the render's buildings.json, and its smoke vents.
Run (from the repo root): PYTHONPATH=tools python3 tools/add_houses.py <render dir>
(the render dir from: REPO=$PWD OUT=<dir> ONLY=k_a,k_b Blender --background --factory-startup --python tools/blender/render_buildings.py)"""
import hashlib, json, os, sys
from PIL import Image
from unbrace import unbrace

SRC = sys.argv[1]
OUT = 'public/art/houses'
meta = json.load(open(f'{OUT}/houses.json'))
W, H = meta['w'], meta['h']
COLS, ROWS = 2048 // W, 2048 // H


def outline(img, dark=0.45):
    out = img.copy(); src, dst = img.load(), out.load()
    for y in range(img.height):
        for x in range(img.width):
            if src[x, y][3]: continue
            nb = [src[x + dx, y + dy] for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)) if 0 <= x + dx < img.width and 0 <= y + dy < img.height and src[x + dx, y + dy][3]]
            if nb: dst[x, y] = tuple(int(v * dark) for v in nb[0][:3]) + (255,)
    return out


def despeckle(img, biggest=2):
    px = img.load(); w, h = img.size; seen = set()
    for y in range(h):
        for x in range(w):
            if (x, y) in seen or not px[x, y][3]: continue
            comp = [(x, y)]; seen.add((x, y)); i = 0
            while i < len(comp):
                cx, cy = comp[i]; i += 1
                for dx in (-1, 0, 1):
                    for dy in (-1, 0, 1):
                        nx, ny = cx + dx, cy + dy
                        if 0 <= nx < w and 0 <= ny < h and (nx, ny) not in seen and px[nx, ny][3]: seen.add((nx, ny)); comp.append((nx, ny))
            if len(comp) <= biggest:
                for (cx, cy) in comp: px[cx, cy] = (0, 0, 0, 0)
    return img


pages = [Image.open(f"{OUT}/{p['file']}").convert('RGBA') for p in meta['pages']]
used = {(f[2] if len(f) > 2 else 0, f[0] // W, f[1] // H) for f in meta['frames'].values()}


def slot():
    for page in range(len(pages)):
        for r in range(ROWS):
            for c in range(COLS):
                if (page, c, r) not in used: return page, c, r
    pages.append(Image.new('RGBA', (COLS * W, H))); meta['pages'].append({'file': f'houses{len(pages)}.png', 'hash': ''})
    return len(pages) - 1, 0, 0


keys = sorted(k[:-4] for k in os.listdir(SRC) if k.endswith('.png'))
for k in keys:
    raw = Image.open(os.path.join(SRC, k + '.png')).convert('RGBA')
    if raw.size != (W, H): raw = raw.convert('RGBa').resize((W, H), Image.BOX).convert('RGBA')
    else: despeckle(raw)
    sprite = raw if k.endswith(('_g', '_t')) else outline(raw)  # ground layers and colour layers: no outline
    unbrace(sprite)
    if k in meta['frames']:
        f = meta['frames'][k]; page, c, r = (f[2] if len(f) > 2 else 0), f[0] // W, f[1] // H
    else:
        page, c, r = slot()
    used.add((page, c, r))
    sheet = pages[page]
    if sheet.height < (r + 1) * H:  # the last page grows a row
        bigger = Image.new('RGBA', (sheet.width, (r + 1) * H)); bigger.alpha_composite(sheet); pages[page] = sheet = bigger
    sheet.paste((0, 0, 0, 0), (c * W, r * H, (c + 1) * W, (r + 1) * H))
    sheet.alpha_composite(sprite, (c * W, r * H))
    meta['frames'][k] = [c * W, r * H] if page == 0 else [c * W, r * H, page]
    a = raw.split()[3]
    bits = ''.join('1' if any(a.getpixel((bx * 4 + i, by * 4 + j)) > 0 for i in range(4) for j in range(4)) else '0' for by in range(24) for bx in range(16))
    meta['masks'][k] = '%096x' % int(bits, 2)

b = json.load(open(os.path.join(SRC, 'buildings.json')))
mb = meta['buildings']
mb['walk'].update(b['walk']); mb['doors'].update(b['doors'])
mb['ground'] = sorted(set(mb['ground']) | set(b['ground']))
vents = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'smoke_vents.json')))
mb['smoke'] = {k: v for k, v in vents.items() if k.startswith('k_')}

for p, sh in zip(meta['pages'], pages):
    sh.save(f"{OUT}/{p['file']}", optimize=True)
    p['hash'] = hashlib.sha1(open(f"{OUT}/{p['file']}", 'rb').read()).hexdigest()[:12]
meta['hash'] = meta['pages'][0]['hash']
json.dump(meta, open(f'{OUT}/houses.json', 'w'))
print('added', len(keys), 'sprites:', ', '.join(keys))
