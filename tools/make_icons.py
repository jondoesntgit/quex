"""Build the favicon / app icons from the 64px tile atlas: one grass hex with
a short cliff and the village on top.  python3 tools/make_icons.py"""
import json
from PIL import Image, ImageDraw
A = json.load(open('public/art/64/atlas.json'))
AT = Image.open('public/art/64/atlas.png').convert('RGBA')

def spr(n):
    f = A['frames'][n]
    return AT.crop((f['x'], f['y'], f['x'] + f['w'], f['y'] + f['h'])), f

def tile(depth=12, cy=27):
    im = Image.new('RGBA', (64, 64), (0, 0, 0, 0))
    t, f = spr('t_grass_0')
    col = Image.new('RGBA', (64, 64), (0, 0, 0, 0))
    col.alpha_composite(t, (32 - f['ax'], cy - f['ay']))
    # keep only a short prism: the top face swept down `depth` px
    mask = Image.new('L', (64, 64), 0)
    d = ImageDraw.Draw(mask)
    for dy in range(depth + 1):
        y = cy + dy
        d.polygon([(0, y), (16, y - 16), (47, y - 16), (63, y), (47, y + 16), (16, y + 16)], fill=255)
    im.paste(col, (0, 0), mask)
    v, g = spr('f_village')
    im.alpha_composite(v, (32 - g['ax'], cy - g['ay']))
    return im

icon = tile()
icon.save('public/favicon-64.png')
icon.resize((32, 32), Image.NEAREST).save('public/favicon-32.png')
# apple / android: opaque, centred with margin, crisp 3x
bg = Image.new('RGBA', (180, 180), (20, 20, 36, 255))
bg.alpha_composite(icon.resize((168, 168), Image.NEAREST) if False else icon.resize((192, 192), Image.NEAREST).crop((6, 0, 186, 180)))
bg.convert('RGB').save('public/apple-touch-icon.png')
big = Image.new('RGBA', (512, 512), (20, 20, 36, 255))
big.alpha_composite(icon.resize((448, 448), Image.NEAREST), (32, 40))
big.convert('RGB').save('public/icon-512.png')

# app stores: 1024 opaque (App Store, Play), the 64px art at x14, nearest neighbour so the pixels stay crisp
BG = (20, 20, 36, 255)
store = Image.new('RGBA', (1024, 1024), BG)
store.alpha_composite(icon.resize((896, 896), Image.NEAREST), (64, 80))
store.convert('RGB').save('public/icon-1024.png')
# the native app's icon and splash sources (npx @capacitor/assets generate, see npm run app:assets)
import os
os.makedirs('assets', exist_ok=True)
store.convert('RGB').save('assets/icon-only.png')
# Android adaptive icon: the launcher crops to a circle or squircle, so the art keeps to the middle two thirds
fg = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
fg.alpha_composite(icon.resize((576, 576), Image.NEAREST), (224, 234))
fg.save('assets/icon-foreground.png')
Image.new('RGB', (1024, 1024), BG[:3]).save('assets/icon-background.png')
for name in ('splash.png', 'splash-dark.png'):
    sp = Image.new('RGBA', (2732, 2732), BG)
    sp.alpha_composite(icon.resize((512, 512), Image.NEAREST), (1110, 1110))
    sp.convert('RGB').save(f'assets/{name}')
