---
name: quex-look
description: See a Quex map change with your own eyes, offline and on target the first time — a building's sprite, a level's look, an animation (bees, smoke, carts), a placed scene — by founding a village in a throwaway offline game, setting the scene up with code, and screenshotting a crop round the exact hex. Also covers rendering new building sprites in Blender and adding them to the house sheet. Use whenever you need to check map art or animation, or render a new hex building sprite.
---

# Looking at the Quex map

Don't hand-roll Playwright clicks and camera maths: `e2e/look.mjs` does it and lands on the hex every time
(it asks the map where the hex is: `window.quexView.screenOf(col, row)`, dev builds only).

## 1. Start the offline game (never the live database)

```sh
VITE_SUPABASE_URL= VITE_SUPABASE_ANON_KEY= npx vite --port 5199 > <scratch>/vite.log 2>&1 &
sleep 4
```
Playwright's own browsers may be missing: pass `CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"`.
Stop it afterwards: `pkill -f "vite --port 5199"`.

## 2. Write the scene, then look

The scene is a JS file: the body of `(g, v, p) => { ... }`, run in the page after founding (`g` the Game,
`v` your village, `p` your player). Push buildings straight into `v.buildings`, set `v.goods`, levels, depths.
Return `{ col, row }` to look at. The script bumps `state.version` and redraws for you.

```js
// <scratch>/scene.js: a level-3 beehive two hexes east, orchards round it
const hive = { id: 'hive', type: 'beehive', col: v.col + 2, row: v.row, progress: 1, level: 3 }
v.buildings.push(hive)
for (const [dc, dr] of [[3, 0], [4, 1], [2, 2]]) v.buildings.push({ id: `o${dc}${dr}`, type: 'orchard', col: v.col + dc, row: v.row + dr, progress: 1 })
return { col: hive.col, row: hive.row }
```

```sh
CHROME_PATH=... node e2e/look.mjs --out <scratch>/look --setup <scratch>/scene.js --zoom 3 --size 2 --frames 3 --gap 2000
```
- `--zoom 3 --size 2`: a close crop (two hexes each way). `--size` bigger than the screen gives the whole screen.
- `--frames N --gap ms`: for animations; compare frames side by side (see below).
- `--seed nomad-look`: a nomad world (any seed starting `nomad-`); default is the normal test world.
- `--desktop`: a 1280x800 window instead of a phone. `--full`: the whole screen.
- No `--setup`: `--at dc,dr` looks at an offset from the village.
It prints `{ at, files, errors }`; non-empty `errors` (page errors) exits 1.

Then `Read` the PNGs. To compare frames in one image:
```sh
python3 -c "
from PIL import Image; import glob
ims=[Image.open(f) for f in sorted(glob.glob('<scratch>/look/look-*.png'))]
o=Image.new('RGB',(sum(i.width+20 for i in ims),max(i.height for i in ims))); x=0
for i in ims: o.paste(i,(x,0)); x+=i.width+20
o.thumbnail((2400,2400)); o.save('<scratch>/look/strip.png')"
```

Things that look wrong but aren't: the village's own buildings and walkers are drawn too; a building's sprite
falls back to a generic hut when its `k_<id>` sprite isn't on the sheet (see 3).

## 3. A new or changed building sprite (Blender)

Models live in `tools/blender/render_buildings.py`: a function `b_<id>(_)` (and `b_<id>_<level>` for levels,
`_c` with mine carts, `_slope` on a mountainside). Reuse the helpers there (`box`, `bar`, `cone`, `mound`, `wheel`,
`gable`, `shed`, `sack`, `barrel`, `crate`, `T` to move a group); match scale against an existing sprite.

```sh
ONLY=k_beehive,k_beehive_2 REPO=$PWD OUT=<scratch>/render /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/blender/render_buildings.py
```
- `ONLY` matches by **prefix**: `k_mine_3` also renders `k_mine_3_c`, `k_mine_3_slope`. Delete from the render dir
  anything you didn't mean to change before adding.
- Preview beside a known sprite (render e.g. `k_store_wagon` too, then composite with PIL at 4x NEAREST) before adding.
- Add to the sheet: `PYTHONPATH=tools python3 tools/add_houses.py <scratch>/render`. It adds or replaces; it never
  removes. If a sprite used to have a `_g` ground layer and the new one doesn't, put a transparent
  `k_<id>_g.png` (same size) in the render dir so the stale one is blanked.
- Run `npx vitest run src/render/footprint.test.ts`: walkers must still cross the hex and reach the door. A new
  shed or wall at the front edge breaks it; move it to the back.
- The map picks the sprite key in `src/render/MapView.ts` (search `const key =`): levels need a branch there.

## 4. Before committing
`npx tsc --noEmit -p tsconfig.app.json`, `npx vitest run`, `npm run build`, then the CLAUDE.md steps.
