"""Render the hex buildings (windmills, lodges, mines, palisades, orc stockades...) with the village houses'
camera and flat materials: one 64x96 sprite per building type, ground point at (32, 80), hex radius 1 = 32 px.
Each is named `k_<building id>` (or `k_lair_<kind>` for a monster camp) and packed into the house sheet by
tools/pack_houses.py, next to the houses.
Run: REPO=$PWD OUT=<dir> Blender --background --factory-startup --python tools/blender/render_buildings.py
     (ONLY=k_mill,k_lair to render some)"""
import bpy, bmesh, math, os, json, random
from mathutils import Vector, Matrix
REPO = os.environ['REPO']; OUT = os.environ['OUT']
# the house helpers (and, through them, the tile renderer's camera, box, cone...), without their render loop
_hsrc = open(REPO + '/tools/blender/render_houses.py').read()
_hsrc = _hsrc[:_hsrc.index('\nSIZES=')]
_env_out = OUT
exec(compile(_hsrc, REPO + '/tools/blender/render_houses.py', 'exec'), globals())
OUT = _env_out

# ------------------------------------------------------------------ colours
DIRT = '#b89466'; DIRT2 = '#a07c50'; MUD = '#7c6440'
WOOD = ('#b07a48', '#8e5c32', '#643e20'); LOG = ('#9a6a3c', '#7a5028', '#56361a'); LOGEND = '#e0b880'
DKWOOD = ('#6e5038', '#54392a', '#3a271c')
BRICK = ('#d0704c', '#b05438', '#803a26'); CLAY = ('#c89060', '#a87048', '#7a5030')
ROCK = ('#a8a294', '#888274', '#5e5a50'); DARK = '#1c140e'; IRON = '#4a4a52'
CLOTH = ('#e8e0c8', '#cfc4a6', '#a89c80'); HIDE = ('#a07850', '#80603c', '#5a4028')
WATER = '#4f8fd8'; FIRE = ('#ffd060', '#f08020', '#c04010')
LEAF = ('#6cbc48', '#4c9c34', '#347424'); WHEAT = ('#f0d070', '#d8b450', '#a88430')
ORC = ('#5c4a3a', '#46382c', '#2e241c'); BONE = '#ece4cc'; RED = '#c8302c'


# ------------------------------------------------------------------ roofs with a dark band under the edge
EAVE_DROP = 0.06  # how far the dark band hangs below a roof's edge, where the roof meets the wall
def _band_colour(pal):
    c = pal[2].lstrip('#'); r, g, b = (int(c[i:i + 2], 16) for i in (0, 2, 4))
    return '#%02x%02x%02x' % (int(r * 0.55), int(g * 0.55), int(b * 0.55))
def _roof(name, verts, faces, pal, skirt):
    """A roof solid (as `solid`) plus a dark band hanging from the quads in `skirt` (pairs of top-edge points)."""
    bm = bmesh.new(); vs = [bm.verts.new(Vector(v)) for v in verts]
    for f in faces: bm.faces.new([vs[i] for i in f])
    bm.normal_update()
    for f in bm.faces: f.material_index = lvl(f.normal)
    for (p0, p1) in skirt:
        q = [bm.verts.new(Vector(p0)), bm.verts.new(Vector(p1)), bm.verts.new(Vector((p1[0], p1[1], p1[2] - EAVE_DROP))), bm.verts.new(Vector((p0[0], p0[1], p0[2] - EAVE_DROP)))]
        bm.faces.new(q).material_index = 3
    return link(bm, name, [mat(c) for c in tuple(pal) + (_band_colour(pal),)])
def gable(xe, ye, z0, z1, pal, hip=0.0, ends=True):
    xr = xe - hip
    verts = [(-xe, -ye, z0), (xe, -ye, z0), (xr, 0, z1), (-xr, 0, z1), (-xe, ye, z0), (xe, ye, z0)]
    faces = [(0, 1, 2, 3), (3, 2, 5, 4)] + ([(0, 3, 4), (1, 5, 2)] if ends else [])
    skirt = [((-xe, -ye, z0), (xe, -ye, z0)), ((xe, ye, z0), (-xe, ye, z0))] + ([((xe, -ye, z0), (xe, ye, z0)), ((-xe, ye, z0), (-xe, -ye, z0))] if ends else [])
    return _roof('roof', verts, faces, pal, skirt)
def pyramid(c, half, z0, z1, pal):
    x, y, _ = c
    v = [(x - half, y - half, z0), (x + half, y - half, z0), (x + half, y + half, z0), (x - half, y + half, z0), (x, y, z1)]
    sk = [(v[0], v[1]), (v[1], v[2]), (v[2], v[3]), (v[3], v[0])]
    return _roof('pyr', v, [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)], pal, sk)

# ------------------------------------------------------------------ helpers
def T(objs, dx, dy, rz=0.0):
    """Move (and turn) a group of objects already built about the origin."""
    m = Matrix.Translation((dx, dy, 0)) @ Matrix.Rotation(rz, 4, 'Z')
    for ob in objs: ob.matrix_world = m @ ob.matrix_world
    return objs
def tag(objs, **kw):
    """Mark objects: ground=1 (drawn under roads, walked over), pit=1 (under roads, not walked into), sail=1."""
    for ob in objs:
        for k, v in kw.items(): ob[k] = v
    return objs
def G(objs): return tag(objs, ground=1)
def patch(x, y, w, d, color, z=0.0, h=0.008):
    return [box((x, y, z), (w, d, h), color, (color, color, color))]
def pit(x, y, w, d, depth, col=ROCK, floor='#56524a'):
    """A hole dug into the ground: its floor and the three inner walls the camera sees (the front one faces away)."""
    x0, x1, y0, y1, zb = x - w / 2, x + w / 2, y - d / 2, y + d / 2, -depth
    o = [solid('pitfloor', [(x0, y0, zb), (x1, y0, zb), (x1, y1, zb), (x0, y1, zb)], [(0, 1, 2, 3)], (floor, floor, floor)),
         solid('pitback', [(x0, y1, zb), (x1, y1, zb), (x1, y1, 0), (x0, y1, 0)], [(0, 1, 2, 3)], (col[0], col[0], col[0])),
         solid('pitleft', [(x0, y0, zb), (x0, y1, zb), (x0, y1, 0), (x0, y0, 0)], [(3, 2, 1, 0)], (col[0], col[0], col[0])),
         solid('pitright', [(x1, y0, zb), (x1, y1, zb), (x1, y1, 0), (x1, y0, 0)], [(0, 1, 2, 3)], (col[2], col[2], col[2]))]
    o.append(box((x, y0 - 0.012, 0), (w + 0.02, 0.024, 0.006), '#5a4632', ('#5a4632',) * 3))  # the near lip, worn bare
    return tag(o, pit=1)
def pit_poly(x, y, rx, ry, depth, n=13, col=('#9c8c72', '#7c6c56', '#5c4e3e'), deep=('#6c5e4a', '#54483a', '#3a3026'), floor='#2e2820', seed=5):
    """An irregular sunk pit with two terraces cut down into the ground: only the walls the camera sees, the ledge, the floor."""
    rnd = random.Random(seed); jit = [1 + rnd.uniform(-0.2, 0.2) for _ in range(n)]
    def ring(sc, z): return [(x + math.cos(2 * math.pi * k / n) * rx * sc * jit[k], y + math.sin(2 * math.pi * k / n) * ry * sc * jit[k], z) for k in range(n)]
    r0, r1 = ring(1.0, 0.0), ring(1.0, -depth * 0.5); r2 = ring(0.68, -depth * 0.5); r3 = ring(0.68, -depth)
    o = []
    def wall(top, bot, name, pal):
        for k in range(n):
            a, b = k, (k + 1) % n
            ex, ey = top[b][0] - top[a][0], top[b][1] - top[a][1]
            ln = math.hypot(ex, ey) or 1
            inx, iny = -ey / ln, ex / ln  # into the pit
            if iny > 0.25: continue  # the near side faces away
            o.append(solid(name, _toward([bot[a], bot[b], top[b], top[a]], (inx, iny, 0)), [(0, 1, 2, 3)], pal))
    wall(r0, r1, 'pitwall1', col); wall(r2, r3, 'pitwall2', deep)
    for k in range(n):  # the ledge between the two walls, and the floor
        a, b = k, (k + 1) % n
        o.append(solid('pitledge', _toward([r1[a], r1[b], r2[b], r2[a]], (0, 0, 1)), [(0, 1, 2, 3)], ('#b0a488',) * 3))
    o.append(solid('pitfloor', _toward(r3, (0, 0, 1)), [tuple(range(n))], (floor,) * 3))
    for k in range(n):  # a pale worn rim all round the mouth, so it reads as an opening
        a, b = k, (k + 1) % n
        rim_o = ring(1.12, 0.004); rim_x = ring(1.2, 0.003)
        o.append(solid('pitrim', _toward([r0[a], r0[b], rim_o[b], rim_o[a]], (0, 0, 1)), [(0, 1, 2, 3)], ('#d4c8a8',) * 3))
        o.append(solid('pitedge', _toward([rim_o[a], rim_o[b], rim_x[b], rim_x[a]], (0, 0, 1)), [(0, 1, 2, 3)], ('#4a3a26',) * 3))  # a faint dark outline round it
    for k in range(n):  # the near lip: a rough kerb of tumbled stone
        px, py, _z = r0[k]
        ex, ey = r0[(k + 1) % n][0] - px, r0[(k + 1) % n][1] - py
        if ex / (math.hypot(ex, ey) or 1) > 0.25:  # the near side, where the walls face away
            o.append(box((px, py - 0.02, 0), (0.09 + 0.04 * rnd.random(), 0.05, 0.03 + 0.03 * rnd.random()), STONE[0], STONE))
    return tag(o, pit=1)
def hut(x, y, A, B, h, r, roof='thatch', wall=PLASTER, timber=0, face='long', chim=1, hip=None, rz=0.0, open_=False):
    spec = dict(kind='cottage', A=A, B=B, h=h, r=r, roof=roof, timber=timber, hip=(roof == 'thatch') if hip is None else hip,
                face=face, chim=chim, dx=0.0, wall=wall, open=open_)
    return T(house(spec), x, y, rz)
def hall(x, y, A, B, h1, h2, r, roof='slate', wall=PLASTER, chim=1):
    return T(house(dict(kind='hall', A=A, B=B, h=h1 + h2, h1=h1, r=r, roof=roof, timber=1, hip=False, face='long', chim=chim, dx=0.0, wall=wall)), x, y)
def nochim_hut(x, y, A, B, h, r, roof, wall):
    """A plain wall box under a gable roof, no chimney or windows (sheds, barns)."""
    return [box((x, y, 0), (2 * A, 2 * B, h), wall[1], wall)] + T([gable(A + 0.03, B + 0.04, h - 0.01, h + r, ROOFS[roof] if isinstance(roof, str) else roof)], x, y)
def shed(x, y, A, B, h, r, roof='shingle', posts=WOOD, back=True):
    """An open-fronted shed: posts at the front, a back wall, a gable roof."""
    o = []
    for sx in (-A, A):
        o.append(bar((x + sx, y - B, 0), (x + sx, y - B, h), 0.022, posts[1]))
    if back: o.append(box((x, y + B - 0.02, 0), (2 * A, 0.04, h), posts[1], posts))
    o.append(box((x - A + 0.01, y, 0), (0.03, 2 * B, h), posts[0], posts))
    o += T([gable(A + 0.04, B + 0.05, h - 0.01, h + r, ROOFS[roof])], x, y)
    return o
def logs(x, y, n=3, L=0.32, t=0.05, axis='x'):
    """A pile of logs, n on the bottom row, ends showing."""
    o = []; k = 0
    for row in range(n):
        for j in range(n - row):
            off = (j - (n - row - 1) / 2) * t * 1.05
            z = row * t * 0.9
            if axis == 'x': o.append(box((x, y + off, z), (L, t, t), LOG[0], (LOGEND, LOG[1], LOGEND)))
            else: o.append(box((x + off, y, z), (t, L, t), LOG[0], (LOG[0], LOGEND, LOG[2])))
    return o
def planks(x, y, n=4, L=0.28):
    return [box((x, y, k * 0.018), (L, 0.11, 0.016), '#e2b47c', ('#d0a068', '#b88048', '#906030')) for k in range(n)]
def crate(x, y, s=0.07, z=0.0):
    return [box((x, y, z), (s, s, s), '#c89058', ('#b07a48', '#9a6a3c', '#7a5028'))]
def barrel(x, y, r=0.035, h=0.075, col=WOOD, z=0.0):
    return [cone((x, y, z), r * 0.9, h / 2, col[1], segs=8, r_top=r, shade=(col[0], col[2])),
            cone((x, y, z + h / 2), r, h / 2, col[1], segs=8, r_top=r * 0.9, shade=(col[0], col[2]))]
def sack(x, y, s=0.04, col=CLOTH):
    return [cone((x, y, 0), s, s * 1.4, col[1], segs=6, r_top=s * 0.5, shade=(col[0], col[2]))]
def stump(x, y, r=0.03):
    return [cone((x, y, 0), r, 0.03, LOG[1], segs=6, r_top=r * 0.9, shade=(LOG[0], LOG[2]))]
def stake(x, y, h=0.22, t=0.04, col=LOG, lean=0.0):
    tip = h + t * 1.2
    o = [box((x, y, 0), (t, t, h), col[0], col)]
    o.append(pyramid((x, y, 0), t / 2, h, tip, col))
    return o
def pine(x, y, s=1.0):
    return [cone((x, y, 0), 0.02 * s, 0.08 * s, LOG[1], segs=4),
            cone((x, y, 0.05 * s), 0.12 * s, 0.22 * s, LEAF[1], segs=6, shade=(LEAF[0], LEAF[2])),
            cone((x, y, 0.16 * s), 0.085 * s, 0.18 * s, LEAF[1], segs=6, shade=(LEAF[0], LEAF[2]))]
def broadleaf(x, y, s=1.0, fruit=None):
    o = [cone((x, y, 0), 0.022 * s, 0.12 * s, LOG[1], segs=4)]
    o += _blob((x, y, 0.08 * s), 0.11 * s, 0.17 * s, LEAF)
    if fruit:
        rnd = random.Random(int(x * 1000 + y * 100))
        for k in range(5):
            a = rnd.uniform(-2.6, -0.4); rr = 0.1 * s
            o.append(box((x + math.cos(a) * rr, y + math.sin(a) * rr * 0.6, 0.12 * s + rnd.uniform(0, 0.08) * s), (0.018, 0.018, 0.018), fruit, (fruit, fruit, fruit)))
    return o
def _blob(loc, r, h, col, segs=8):
    x, y, z = loc
    return [cone((x, y, z), r * 0.75, h * 0.35, col[1], segs=segs, r_top=r, shade=(col[0], col[2])),
            cone((x, y, z + h * 0.35), r, h * 0.65, col[1], segs=segs, r_top=r * 0.55, shade=(col[0], col[2]))]
def mound(x, y, r, h, col, segs=8, top=0.35):
    return [cone((x, y, 0), r, h, col[1], segs=segs, r_top=r * top, shade=(col[0], col[2]))]
def fire(x, y, s=1.0):
    o = []
    for k in range(6):
        a = k * math.pi / 3
        o.append(box((x + math.cos(a) * 0.04 * s, y + math.sin(a) * 0.04 * s, 0), (0.02 * s, 0.02 * s, 0.015 * s), ROCK[0], ROCK))
    o.append(cone((x, y, 0), 0.03 * s, 0.07 * s, FIRE[1], segs=5, shade=(FIRE[0], FIRE[2])))
    return o
def fence(pts, h=0.07, col=WOOD, closed=True, gaps=()):
    """Posts at each point, two rails between neighbours (skipping the gaps: indices of edges left open)."""
    o = []; n = len(pts)
    for (x, y) in pts: o.append(bar((x, y, 0), (x, y, h + 0.01), 0.016, col[2]))
    for i in range(n if closed else n - 1):
        if i in gaps: continue
        (x0, y0), (x1, y1) = pts[i], pts[(i + 1) % n]
        for z in (h * 0.45, h):
            o.append(bar((x0, y0, z), (x1, y1, z), 0.01, col[0]))
    return o
def ring(r, n, sy=0.9, start=0.0):
    return [(r * math.cos(start + 2 * math.pi * k / n), r * sy * math.sin(start + 2 * math.pi * k / n)) for k in range(n)]
def rect(x0, y0, x1, y1, step=0.12):
    """Points round a rectangle, one every `step`."""
    pts = []
    for (ax, ay, bx, by) in ((x0, y0, x1, y0), (x1, y0, x1, y1), (x1, y1, x0, y1), (x0, y1, x0, y0)):
        L = math.hypot(bx - ax, by - ay); k = max(1, round(L / step))
        pts += [(ax + (bx - ax) * j / k, ay + (by - ay) * j / k) for j in range(k)]
    return pts
def wheel(x, y, z, R, w=0.04, plane='xz', col=WOOD, spokes=8, paddles=True, rot=0.0, th=1.0):
    """A wheel standing upright: in the x-z plane (facing the camera) or the y-z plane (side on)."""
    o = []
    def P(a, r):
        return (x + math.cos(a) * r, y, z + math.sin(a) * r) if plane == 'xz' else (x, y + math.cos(a) * r, z + math.sin(a) * r)
    segs = 12
    for k in range(segs):
        a0, a1 = 2 * math.pi * k / segs, 2 * math.pi * (k + 1) / segs
        o.append(bar(P(a0, R), P(a1, R), 0.016 * th, col[1]))
    for k in range(spokes):
        a = 2 * math.pi * k / spokes + 0.2 + rot
        o.append(bar(P(a, 0), P(a, R), 0.01 * th, col[2]))
        if paddles:
            p0, p1 = P(a, R * 0.8), P(a, R * 1.12)
            if plane == 'xz': o.append(box(((p0[0] + p1[0]) / 2, y, (p0[2] + p1[2]) / 2 - w / 2), (0.02, w, w), col[0], col))
            else: o.append(box((x, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2 - w / 2), (w, 0.02, w), col[0], col))
    return o
def chimney(x, y, z0, h, w=0.05, col=STONE):
    return [box((x, y, z0), (w, w, h), col[1], col)]
def stairs_rock(x, y, w, d, steps, hs, col=ROCK):
    """A quarry face: stepped terraces cut back into the rock."""
    o = []
    for k in range(steps):
        o.append(box((x, y + k * d * 0.5 + d * 0.25 * k, 0), (w - k * 0.06, d, hs * (k + 1)), col[0], col))
    return o
def flag(x, y, z, col=RED, h=0.3, w=0.12):
    o = [bar((x, y, z), (x, y, z + h), 0.012, DKWOOD[1])]
    o.append(solid('flag', [(x, y, z + h), (x, y, z + h - 0.09), (x + w, y, z + h - 0.045), (x, y + 0.004, z + h), (x, y + 0.004, z + h - 0.09), (x + w, y + 0.004, z + h - 0.045)], [(0, 1, 2), (5, 4, 3)], (col, col, col)))
    return o
def tent(x, y, r=0.13, h=0.2, col=CLOTH, segs=4, rot=0.785):
    return [cone((x, y, 0), r, h, col[1], segs=segs, rot=rot, shade=(col[0], col[2]))]
def lean_to(x, y, w=0.24, d=0.16, h=0.16, col=LOG, roof=ROOFS['thatch']):
    """Poles leaning on a ridge: a forager's shelter."""
    o = [bar((x - w / 2, y + d / 2, 0), (x - w / 2, y + d / 2, h), 0.016, col[1]), bar((x + w / 2, y + d / 2, 0), (x + w / 2, y + d / 2, h), 0.016, col[1])]
    o.append(solid('lean', [(x - w / 2 - 0.02, y - d / 2, 0.0), (x + w / 2 + 0.02, y - d / 2, 0.0), (x + w / 2 + 0.02, y + d / 2 + 0.02, h + 0.02), (x - w / 2 - 0.02, y + d / 2 + 0.02, h + 0.02)], [(0, 1, 2, 3)], roof))
    return o
def cart(x, y, col=WOOD):
    o = [box((x, y, 0.035), (0.16, 0.09, 0.035), col[0], col)]
    for sx in (-0.045, 0.045): o += wheel(x + sx, y - 0.05, 0.035, 0.032, plane='xz', col=DKWOOD, spokes=4, paddles=False)
    o.append(bar((x - 0.08, y, 0.05), (x - 0.18, y, 0.035), 0.01, col[2]))
    return o
def rails(x0, y0, x1, y1, w=0.05):
    o = []
    for s in (-1, 1): o.append(bar((x0 + s * w / 2, y0, 0.004), (x1 + s * w / 2, y1, 0.004), 0.008, IRON))
    n = int(math.hypot(x1 - x0, y1 - y0) / 0.05)
    for k in range(n + 1):
        t = k / max(1, n); cx, cy = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
        o.append(box((cx, cy, 0), (w + 0.03, 0.012, 0.006), DKWOOD[0], DKWOOD))
    return o
def minecart(x, y, ore):
    return [box((x, y, 0.012), (0.08, 0.06, 0.05), IRON, ('#5c5c66', '#4a4a52', '#36363c')), box((x, y, 0.05), (0.066, 0.046, 0.016), ore[0], ore)]
def ore_col(name):
    return {'copper': ('#58b890', '#3c9070', '#2a6850'), 'iron': ('#b06040', '#8a4630', '#5e3020'), 'silver': ('#e0e4ec', '#b4bcc8', '#848c9a'),
            'stone': ROCK, 'coal': ('#4a4a4a', '#333333', '#222222')}[name]

# ------------------------------------------------------------------ the buildings
def b_house(_):  # the old row of cottages
    o = hut(-0.34, 0.26, 0.2, 0.15, 0.26, 0.14, 'thatch') + hut(0.36, 0.26, 0.2, 0.15, 0.26, 0.14, 'shingle', PLASTER2, 1)
    return o + hut(0.0, -0.22, 0.22, 0.16, 0.27, 0.15, 'tile', WHITE, chim=-1) + G(patch(0, 0.05, 0.5, 0.06, DIRT))
def b_granary(_):  # round granary on staddle stones
    o = []
    for (x, y) in ring(0.18, 6, 1.0): o.append(cone((x, y, 0), 0.03, 0.08, STONE[1], segs=5, r_top=0.012, shade=(STONE[0], STONE[2])))
    o.append(cone((0, 0, 0.08), 0.24, 0.26, PLANK[1], segs=10, r_top=0.24, shade=(PLANK[0], PLANK[2])))
    o.append(cone((0, 0, 0.33), 0.3, 0.26, ROOFS['thatch'][1], segs=10, shade=(ROOFS['thatch'][0], ROOFS['thatch'][2])))
    o.append(box((0, -0.235, 0.12), (0.08, 0.02, 0.13), DOORC, (DOORC,) * 3))
    return o + sack(0.36, -0.2) + sack(0.44, -0.12) + barrel(-0.38, -0.18)
def b_palisade(_):  # a ring of sharpened stakes with a gate and a watchtower
    o = []
    for k, (x, y) in enumerate(ring(0.62, 30, 0.86, 0.1)):
        if -0.13 < x < 0.13: continue  # the gates, front and back
        o += stake(x, y, 0.2 + 0.03 * ((k * 7) % 3) / 2, 0.045)
    for gy in (-0.53, 0.53):
        for sx in (-0.14, 0.14): o.append(bar((sx, gy, 0), (sx, gy, 0.3), 0.04, LOG[1]))
        o.append(bar((-0.17, gy, 0.29), (0.17, gy, 0.29), 0.04, LOG[0]))
    # watchtower at the back
    tx, ty = 0.32, 0.18
    for (dx, dy) in ((-0.08, -0.08), (0.08, -0.08), (-0.08, 0.08), (0.08, 0.08)): o.append(bar((tx + dx, ty + dy, 0), (tx + dx * 0.8, ty + dy * 0.8, 0.5), 0.045, LOG[1]))
    o.append(box((tx, ty, 0.5), (0.2, 0.2, 0.03), PLANK[0], PLANK))
    for sx in (-1, 1): o.append(box((tx + sx * 0.095, ty, 0.53), (0.012, 0.2, 0.06), PLANK[1], PLANK))
    o.append(box((tx, ty - 0.095, 0.53), (0.2, 0.012, 0.06), PLANK[1], PLANK))
    o.append(pyramid((tx, ty, 0), 0.14, 0.64, 0.8, ROOFS['shingle']))
    return o + hut(-0.3, 0.12, 0.17, 0.13, 0.22, 0.12, 'thatch') + logs(-0.32, -0.25, 2, 0.18, 0.045)
def b_chapel(_):  # small stone chapel with a bell-cote
    CST = ('#efe6cc', '#c9bc9c', '#8a7d62')
    o = [box((0, 0.05, 0), (0.62, 0.36, 0.26), CST[1], CST), gable(0.34, 0.22, 0.25, 0.46, ROOFS['slate'])]
    o[-1].location.y += 0.05
    o.append(box((-0.31, 0.05, 0), (0.1, 0.12, 0.62), CST[1], CST)); o.append(box((-0.31, -0.02, 0.48), (0.05, 0.02, 0.07), DARK, (DARK,) * 3))
    o.append(pyramid((-0.31, 0.05, 0), 0.075, 0.62, 0.74, ROOFS['slate'])); o.append(bar((-0.31, 0.05, 0.74), (-0.31, 0.05, 0.84), 0.014, '#f4ecd0'))
    o.append(bar((-0.345, 0.05, 0.8), (-0.275, 0.05, 0.8), 0.014, '#f4ecd0'))
    o.append(box((-0.31, -0.13, 0), (0.08, 0.02, 0.14), DOORC, (DOORC,) * 3))
    for wx in (-0.08, 0.1, 0.25): o.append(box((wx, -0.135, 0.1), (0.035, 0.02, 0.09), '#6f93d8', ('#6f93d8',) * 3))
    for (x, y) in ((0.45, -0.25), (0.55, -0.1), (0.38, -0.4)):  # graveyard
        o.append(box((x, y, 0), (0.04, 0.012, 0.06), STONE[0], STONE))
    return o + broadleaf(0.5, 0.35, 1.1)
def b_library(_):  # a stone hall of learning, tall windows and a scriptorium tower
    o = hall(-0.08, 0.05, 0.4, 0.22, 0.3, 0.16, 0.18, 'slate', WHITE)
    o.append(box((0.45, 0.1, 0), (0.22, 0.22, 0.62), STONE[1], STONE)); o.append(pyramid((0.45, 0.1, 0), 0.14, 0.62, 0.85, ROOFS['slate']))
    for wz in (0.18, 0.42): o.append(box((0.38, -0.012, wz), (0.04, 0.02, 0.08), WINC, (WINC,) * 3))
    return o + patch(-0.08, -0.32, 0.3, 0.14, STONE[0]) + broadleaf(-0.6, -0.2, 0.9)
def b_market(_):  # stalls round a square (on the city's cobbles)
    o = []
    for (x, y, c) in ((-0.3, 0.2, '#d83a34'), (0.3, 0.22, '#3a6ec8'), (-0.32, -0.25, '#e0a020'), (0.32, -0.22, '#4aa050')):
        o += T(stall(dict(color=c)), x, y)
    o += barrel(0.0, 0.05) + barrel(0.06, 0.0) + crate(-0.05, -0.05) + sack(0.0, -0.4)
    return o
def b_garden(_):  # vegetable plots, fenced, with a tool shed
    o = []
    for k, y in enumerate((-0.3, -0.13, 0.04, 0.21)):
        o += G(patch(-0.12, y, 0.66, 0.11, MUD))
        for j in range(6):
            col = LEAF if k % 2 else ('#8ccc58', '#6cac40', '#4c8c2c')
            o += G([cone((-0.39 + j * 0.108, y, 0.008), 0.03, 0.04, col[1], segs=5, shade=(col[0], col[2]))])
    o += fence(rect(-0.5, -0.42, 0.26, 0.32, 0.13), gaps=(0,))
    return o + nochim_hut(0.45, 0.1, 0.11, 0.09, 0.15, 0.09, 'shingle', PLANK) + barrel(0.42, -0.18)
def b_field(_):  # wheat in rows, a scarecrow
    o = []
    for k, y in enumerate((-0.5, -0.3, -0.1, 0.1, 0.3, 0.5)):
        w = 1.5 - abs(y) * 1.3
        o += G([box((0, y, 0), (w, 0.15, 0.05), WHEAT[0] if k % 2 == 0 else '#e8c460', (WHEAT[1], WHEAT[1], WHEAT[2]))])
    o.append(bar((0.2, -0.05, 0.0), (0.2, -0.05, 0.2), 0.014, LOG[1])); o.append(bar((0.14, -0.05, 0.15), (0.26, -0.05, 0.15), 0.012, LOG[1]))
    o.append(box((0.2, -0.05, 0.12), (0.05, 0.03, 0.06), '#5070b0', ('#5070b0',) * 3)); o.append(cone((0.2, -0.05, 0.19), 0.04, 0.04, WHEAT[1], segs=6))
    return o
def b_irrigation_2(_):  # level 2: manured: a steaming muck heap at the corner, the beds a deeper green
    return b_irrigation(None) + mound(0.6, -0.62, 0.13, 0.1, ('#7a5a38', '#5e4428', '#40301c'), segs=7, top=0.35)
def b_irrigation(_):  # green crop beds between bright, stone-edged water channels fed from a river-wheel, a shaduf at the corner
    WT = (WATER, '#3a70b8', '#2c5c9c'); KERB = ('#d8d2c0', '#b8b2a0', '#8a8474')
    o = []
    for k, y in enumerate((-0.42, 0.0, 0.42)):  # three beds of young green crop
        o += G([box((0.08, y, 0), (1.15 - abs(y) * 0.5, 0.22, 0.05), '#8cd058' if k % 2 == 0 else '#74bc48', ('#58963a', '#58963a', '#3c7028'))])
    for y in (-0.21, 0.21):  # the channels, edged in stone
        o += G([box((0.08, y, 0), (1.2, 0.17, 0.014), KERB[0], KERB), box((0.08, y, 0.014), (1.2, 0.11, 0.01), WATER, WT)])
    o += G([box((-0.56, 0.0, 0), (0.17, 1.0, 0.014), KERB[0], KERB), box((-0.56, 0.0, 0.014), (0.11, 1.0, 0.01), WATER, WT)])  # the feeder
    o += wheel(-0.56, -0.5, 0.2, 0.17, plane='yz', col=WOOD, spokes=8, paddles=True)  # a water wheel lifting the river into it
    o += [box((-0.56, -0.58, 0), (0.05, 0.05, 0.22), STONE[0], STONE), box((-0.56, -0.42, 0), (0.05, 0.05, 0.22), STONE[0], STONE)]
    o.append(bar((0.55, 0.62, 0), (0.55, 0.62, 0.26), 0.022, LOG[1])); o.append(bar((0.4, 0.62, 0.1), (0.7, 0.62, 0.38), 0.014, LOG[0]))  # a shaduf: pole and bucket
    o += barrel(0.4, 0.62, 0.03, 0.05, DKWOOD, z=0.08)
    return o
def b_orchard(_):
    o = patch(0, 0, 1.2, 0.8, '#90cc58')
    for (x, y) in ((-0.45, 0.3), (0.0, 0.32), (0.45, 0.3), (-0.45, -0.05), (0.0, -0.05), (0.45, -0.05), (-0.25, -0.38), (0.25, -0.38)):
        o += broadleaf(x, y, 0.95, fruit='#e03c30')
    return o + crate(0.62, -0.32) + crate(0.66, -0.25, z=0.0)
MILL = (-0.12, 0.08, 0.75)  # the tower's x, y and the height of the sails' hub
def b_mill(_):  # windmill tower and bakery (the sails are drawn by mill_sails, turning)
    tx, ty, hz = MILL
    o = [cone((tx, ty, 0), 0.22, hz, STONE[1], segs=8, r_top=0.15, shade=(STONE[0], STONE[2])),
         cone((tx, ty, hz), 0.19, 0.2, ROOFS['shingle'][1], segs=8, shade=(ROOFS['shingle'][0], ROOFS['shingle'][2]))]
    o.append(box((tx, ty - 0.215, 0.0), (0.08, 0.02, 0.15), DOORC, (DOORC,) * 3)); o.append(box((tx + 0.07, ty - 0.18, 0.42), (0.04, 0.02, 0.05), WINC, (WINC,) * 3))
    o.append(box((tx, ty - 0.2, hz - 0.03), (0.05, 0.06, 0.05), DKWOOD[0], DKWOOD))  # the windshaft
    o += hut(0.45, 0.3, 0.2, 0.15, 0.23, 0.13, 'tile', WHITE, 1)
    return o
SAIL_FRAMES = 32  # over a quarter turn (the four sails look the same every 90 degrees)
def mill_sails(turn):
    """The four sails at `turn` (0..1 of a quarter turn), standing in front of the tower."""
    tx, ty, hz = MILL; hy = ty - 0.25; R = 0.6; o = []
    o.append(box((tx, hy, hz - 0.03), (0.05, 0.04, 0.06), DKWOOD[0], DKWOOD))
    for k in range(4):
        a = math.radians(20 + 90 * k) - turn * math.pi / 2  # clockwise, seen from the front
        ex, ez = tx + math.cos(a) * R, hz + math.sin(a) * R
        o.append(bar((tx, hy - 0.01, hz), (ex, hy - 0.01, ez), 0.03, DKWOOD[1]))
        pa = a + math.pi / 2; w = 0.1
        pts = [(tx + math.cos(a) * r0 + math.cos(pa) * w * f, hy - 0.02, hz + math.sin(a) * r0 + math.sin(pa) * w * f) for (r0, f) in ((0.14, 0), (R - 0.01, 0), (R - 0.01, 1), (0.14, 1))]
        o.append(solid('sail', pts, [(3, 2, 1, 0)], ('#f4ecd8', '#f4ecd8', '#f4ecd8')))
        for r0 in (0.26, 0.38, 0.5):
            o.append(bar((tx + math.cos(a) * r0, hy - 0.025, hz + math.sin(a) * r0), (tx + math.cos(a) * r0 + math.cos(pa) * w, hy - 0.025, hz + math.sin(a) * r0 + math.sin(pa) * w), 0.006, DKWOOD[2]))
    return o
def b_shore_fishery(_):  # hut, drying racks, a boat pulled up
    o = hut(-0.3, 0.2, 0.2, 0.15, 0.22, 0.13, 'thatch')
    for x in (0.12, 0.38):
        for sx in (-0.1, 0.1): o.append(bar((x + sx, 0.05, 0), (x + sx, 0.05, 0.18), 0.012, LOG[1]))
        o.append(bar((x - 0.12, 0.05, 0.18), (x + 0.12, 0.05, 0.18), 0.01, LOG[0]))
        for k in range(4): o.append(box((x - 0.075 + k * 0.05, 0.05, 0.1), (0.014, 0.01, 0.07), '#a8b8c8', ('#a8b8c8',) * 3))
    o.append(cone((0.1, -0.4, 0.0), 0.12, 0.06, '#8a5a30', segs=4, r_top=0.17, shade=('#a87040', '#6a4020')))
    o[-1].scale = (1.4, 0.5, 1)
    return o + barrel(-0.4, -0.15) + barrel(-0.33, -0.2)
ROOFS['dark'] = ('#8a6e5c', '#6c5444', '#4a3a2e')       # smoke-stained timber shingle
ROOFS['verdigris'] = ('#8ed4b4', '#68b898', '#468a70')  # weathered copper
DECK = 0.14  # how high a pier's deck stands above the water
SHADOW = '#2f67b0'  # the shade a pier throws on the water
def lift(objs, dz):
    for ob in objs: ob.matrix_world = Matrix.Translation((0, 0, dz)) @ ob.matrix_world
    return objs
def place(objs, x, y, rz=0.0):
    """Put objects built about the origin (and not yet moved) at (x, y), turned by rz."""
    for ob in objs: ob.rotation_euler = (0, 0, rz); ob.location = (x, y, 0)
    return objs
def _deck(x0, y0, x1, y1, w=0.18):
    """A plank walkway on posts, standing clear of the water (walked along: ground layer), with its shadow on the water."""
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    sx, sy = abs(x1 - x0) + w, abs(y1 - y0) + w
    # a dark bed, and boards across the walk with a gap between them, in a few shades of wood
    o = G([box((cx, cy, DECK), (sx, sy, 0.03), '#a87444', ('#a87444',) * 3)])
    along = sy if x0 == x1 else sx; across = sx if x0 == x1 else sy
    nb = max(1, round(along / 0.085)); bt = along / nb
    tones = (PLANK[0], '#d3a46b', '#cc9d64', '#d6a870')
    for k in range(nb):
        c = tones[(k * 7 + k // 3) % 4]
        pos = (cy - along / 2 + (k + 0.5) * bt) if x0 == x1 else (cx - along / 2 + (k + 0.5) * bt)
        size = (across, bt - 0.012, 0.034) if x0 == x1 else (bt - 0.012, across, 0.034)
        o += G([box((cx, pos, DECK) if x0 == x1 else (pos, cy, DECK), size, c, (c, PLANK[1], PLANK[2]))])
    o += G([box((cx, cy - 0.04, 0.003), (sx + 0.05, sy + 0.05, 0.004), SHADOW, (SHADOW,) * 3)])
    n = max(1, round(max(sx, sy) / 0.3))
    for k in range(n + 1):
        t = k / n
        px, py = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
        for sg in (-1, 1):
            qx, qy = (px + sg * (w / 2 - 0.02), py) if x0 == x1 else (px, py + sg * (w / 2 - 0.02))
            o += G([bar((qx, qy, 0.0), (qx, qy, DECK + 0.01), 0.026, LOG[1])])
    return o
def _toward(pts, d):
    """Order a face's points so it looks along d (its normal has a positive dot with d)."""
    a, b, c = (Vector(p) for p in pts[:3]); n = (b - a).cross(c - b)
    return pts if n.dot(Vector(d)) >= 0 else pts[::-1]
def _outward(pts, centre):
    m = sum((Vector(p) for p in pts), Vector()) / len(pts)
    return _toward(pts, m - Vector(centre))
def _hull(L, B, H, pal=('#c08850', '#a87040', '#80502c'), strake='#8a5a2c', deck='#4e3018', n=10, trim=True):
    """A boat's hull about the origin, stern at -x and bow at +x: planked sides rising to a sheer, a darker upper strake,
    a deck or hold, a transom, a stem."""
    st = []
    for i in range(n + 1):
        t = i / n; x = (t - 0.5) * L
        w = B / 2 * max(0.0, math.sin(math.pi * (0.12 + 0.88 * t))) ** 0.7
        h = H * (0.85 + 0.45 * t * t); kz = 0.015 + 0.07 * t ** 3
        ch = kz + (h - kz) * 0.3
        st.append(dict(bot=(x, 0, kz), cl=(x, -w * 0.55, ch), cr=(x, w * 0.55, ch), sl=(x, -w, h), sr=(x, w, h), dl=(x, -w * 0.9, h * 0.8), dr=(x, w * 0.9, h * 0.8)))
    o = []
    cen = (0, 0, H * 0.4)
    def quad(name, pts, colours):
        o.append(solid(name, _outward(list(pts), cen), [tuple(range(len(pts)))], colours))
    for i in range(n):
        a, b = st[i], st[i + 1]
        quad('hl', (a['bot'], b['bot'], b['cl'], a['cl']), pal); quad('hr', (a['bot'], b['bot'], b['cr'], a['cr']), pal)
        quad('sl', (a['cl'], b['cl'], b['sl'], a['sl']), (strake,) * 3); quad('sr', (a['cr'], b['cr'], b['sr'], a['sr']), (strake,) * 3)
        o.append(solid('deck', _toward([a['dl'], b['dl'], b['dr'], a['dr']], (0, 0, 1)), [(0, 1, 2, 3)], (deck,) * 3))
        if trim: o += [bar(a['sl'], b['sl'], 0.014, DKWOOD[1]), bar(a['sr'], b['sr'], 0.014, DKWOOD[1])]
    t0 = st[0]
    o.append(solid('transom', _toward([t0['bot'], t0['cr'], t0['sr'], t0['sl'], t0['cl']], (-1, 0, 0)), [tuple(range(5))], (strake,) * 3))
    if trim: o.append(bar(st[-1]['bot'], (st[-1]['sl'][0], 0, H * 1.35), 0.026, DKWOOD[1]))
    return o
def _hullframe(L, B, H, planked=0.38, pal=('#e8c078', '#d0a458', '#a07838'), rib='#e8c078', n=12):
    """A hull on the stocks, stern at -x and bow at +x: keel, stem and sternpost, ribs standing open, planked up from the stern end."""
    st = []
    for i in range(n + 1):
        t = i / n; x = (t - 0.5) * L
        w = B / 2 * max(0.0, math.sin(math.pi * (0.12 + 0.88 * t))) ** 0.7
        h = H * (0.85 + 0.45 * t * t); kz = 0.015 + 0.07 * t ** 3
        st.append(dict(t=t, bot=(x, 0, kz), cl=(x, -w * 0.55, kz + (h - kz) * 0.3), cr=(x, w * 0.55, kz + (h - kz) * 0.3), sl=(x, -w, h), sr=(x, w, h)))
    o = [bar(st[0]['bot'], st[-1]['bot'], 0.04, DKWOOD[1])]
    cen = (0, 0, H * 0.4)
    for i in range(n):
        a, b = st[i], st[i + 1]
        if b['t'] <= planked:
            for side in ('l', 'r'):
                o.append(solid('pl', _outward([a['b' + 'ot'], b['bot'], b['c' + side], a['c' + side]], cen), [(0, 1, 2, 3)], pal))
                o.append(solid('pu', _outward([a['c' + side], b['c' + side], b['s' + side], a['s' + side]], cen), [(0, 1, 2, 3)], ('#9a6c34',) * 3))
        o.append(bar(a['sl'], b['sl'], 0.02, DKWOOD[1])); o.append(bar(a['sr'], b['sr'], 0.02, DKWOOD[1]))
    for p in st:
        if p['t'] > planked - 0.01 and 0 < p['t'] < 1:
            for side in ('l', 'r'):
                o.append(bar(p['bot'], p['c' + side], 0.026, rib)); o.append(bar(p['c' + side], p['s' + side], 0.026, rib))
    o.append(bar(st[-1]['bot'], (st[-1]['sl'][0], 0, H * 1.4), 0.032, DKWOOD[1]))
    o.append(bar(st[0]['bot'], (st[0]['sl'][0], 0, H * 1.1), 0.032, DKWOOD[1]))
    return o
def _boat(L=0.3, mast=False):
    o = _hull(L, L * 0.42, 0.075, ('#a87040', '#8a5a30', '#6a4020'), '#6a4020', '#a88a58')
    o.append(box((0, 0, 0.045), (0.02, L * 0.3, 0.012), WOOD[0], WOOD))  # a thwart
    if mast:
        o.append(bar((0, 0, 0.06), (0, 0, 0.45), 0.014, DKWOOD[1]))
        o.append(solid('sail', [(-0.005, -0.01, 0.12), (-0.005, -0.01, 0.42), (0.16, -0.01, 0.14)], [(0, 1, 2)], CLOTH))
    return o
def _ship(L=0.7):
    """A merchant ship about the origin, bow at +x: a deep hull, two masts under square sails, a stern cabin."""
    o = _hull(L, L * 0.36, 0.15, ('#b88048', '#9a6234', '#74441e'), '#3e2a1c', '#7a5a34', 12)
    o.append(box((-L * 0.34, 0, 0.14), (0.16, 0.16, 0.09), WOOD[0], WOOD))
    for (mx, mh) in ((0.12, 0.62), (-0.14, 0.52)):
        o.append(bar((mx, 0, 0.1), (mx, 0, mh), 0.016, DKWOOD[1]))
        ca, sa = math.cos(0.5), math.sin(0.5)  # yard and sail turned about the mast, as if the wind were on the quarter
        o.append(bar((mx - 0.13 * sa, -0.13 * ca, mh - 0.1), (mx + 0.13 * sa, 0.13 * ca, mh - 0.1), 0.012, DKWOOD[0]))
        z0, z1 = mh - 0.1, 0.17
        def pt(w, z, bil=0.0): return (mx + w * sa + bil * ca, w * ca - bil * sa, z)
        for wind in ([(0, 1, 2, 3)], [(3, 2, 1, 0)]):
            o.append(solid('sail', [pt(-0.13, z0), pt(0.13, z0), pt(0.12, z1, 0.035), pt(-0.12, z1, 0.035)], wind, CLOTH))
    o.append(bar((L * 0.45, 0, 0.1), (L * 0.62, 0, 0.17), 0.012, DKWOOD[1]))  # bowsprit
    o += flag(0.12, 0, 0.62, RED, 0.1, 0.09)
    return o
def _rack(x, y, rz=0.0):
    """Two posts and a pole with a net hung to dry."""
    o = [bar((-0.1, 0, 0), (-0.1, 0, 0.17), 0.016, LOG[1]), bar((0.1, 0, 0), (0.1, 0, 0.17), 0.016, LOG[1]), bar((-0.11, 0, 0.17), (0.11, 0, 0.17), 0.012, LOG[0])]
    o.append(box((0, 0, 0.07), (0.17, 0.008, 0.1), '#8aa0a8', ('#8aa0a8', '#6c828a', '#52666e')))
    return place(o, x, y, rz)
def b_docks_2(_):  # level 2: a smokehouse on the quay, by the shore end of the pier
    o = b_docks(None)
    return o + lift(nochim_hut(0.18, 0.66, 0.12, 0.1, 0.14, 0.08, 'shingle', PLANK) + chimney(0.24, 0.7, 0.14, 0.16, 0.03, STONE), DECK)
def b_docks_3(_):  # level 3: and a bigger fishing boat with a mast alongside
    return b_docks_2(None) + place(_boat(0.46, mast=True), -0.3, -0.05, math.pi / 2)
def b_docks(_):  # a fishing wharf: a pier from the shore (land is the +y edge; rotated for the other five), rowing boats, nets, baskets of fish
    o = _deck(0, 0.87, 0, -0.3) + _deck(-0.3, -0.3, 0.3, -0.3)
    o += place(_boat(0.3), 0.27, 0.18, math.pi / 2) + place(_boat(0.24), -0.27, 0.5, math.pi / 2) + place(_boat(0.22), 0.24, -0.5, 0.2)
    o += lift(_rack(-0.14, 0.58, math.pi / 2) + _rack(0.0, 0.1, 0) + barrel(-0.05, 0.4, 0.04, 0.07, DKWOOD) + barrel(0.06, 0.34, 0.04, 0.07, DKWOOD), DECK + 0.03)
    return o
VK = 0  # which of the six turns of a pier is being built
def b_harbour(_):  # a quay for ocean trade: a merchant ship alongside, a crane, bales and barrels, a warehouse
    o = _deck(0, 0.87, 0, -0.2, 0.24) + _deck(-0.4, -0.2, 0.4, -0.2, 0.24) + _deck(-0.34, 0.22, -0.34, 0.56, 0.3)
    o += place(_ship(0.78), 0.1, -0.5, 0.0) if VK in (1, 4) else place(_ship(0.78), 0.4, 0.2, math.pi / 2)  # moored along the quay, or (where that would point it at the camera) across the pier head
    crane = [bar((0.12, 0.06, 0), (0.12, 0.06, 0.42), 0.03, DKWOOD[1]), bar((0.12, 0.06, 0.42), (0.32, 0.06, 0.38), 0.022, DKWOOD[0]),
             bar((0.12, 0.06, 0.2), (0.22, 0.06, 0.38), 0.012, DKWOOD[0]), bar((0.3, 0.06, 0.38), (0.3, 0.06, 0.26), 0.006, '#2a2a2a')]
    crane.append(box((0.3, 0.06, 0.2), (0.07, 0.07, 0.06), CLOTH[0], CLOTH))
    o += lift(crane + [box((-0.1, 0.55, 0), (0.08, 0.08, 0.07), CLOTH[0], CLOTH), box((-0.04, 0.48, 0), (0.08, 0.08, 0.07), '#c8b88c', ('#c8b88c', '#a89c74', '#80744e'))]
              + barrel(0.1, -0.2, 0.04, 0.08) + barrel(-0.05, -0.22, 0.04, 0.08) + crate(-0.28, -0.2, 0.08) + crate(0.3, -0.2, 0.08), DECK + 0.03)
    o += lift(nochim_hut(-0.35, 0.39, 0.12, 0.12, 0.12, 0.08, 'tile2', STONE), DECK + 0.03)
    return o
HULL = ('#f0cc88', '#dcb06a', '#b48848')
def b_shipyard(_):  # on the shore (the water is the +y edge; rotated for the other five): a hull on a slipway running down into the water, a workshop behind
    o = G(patch(0, 0.45, 0.5, 0.95, '#d8c892'))  # trodden shingle and chips
    o += G([box((0, 0.5, 0.0), (0.4, 0.8, 0.02), '#4a2c14', ('#5a3a1e','#4a2c14','#3a2210'))])
    for sx in (-0.12, 0.12): o += G([bar((sx, 0.12, 0.012), (sx, 0.88, 0.012), 0.024, DKWOOD[1])])  # the ways the hull slides on
    # a planked hull on blocks, lying broadside to the water (side-launched, as on lakes and rivers)
    hull = lift(T(_hull(0.92, 0.46, 0.3, ('#f0cc88', '#dcb06a', '#b48848'), '#7a4a24', '#d8b878', 16, trim=False), 0, 0.3), 0.07)  # side-launched: the hull lies along the shore on cradles, the ways run down under it to the water
    for sx in (-0.17, 0.17):  # blocks under the keel
        for y in (0.05, 0.3, 0.5): hull.append(box((sx * 0.3, y, 0), (0.06, 0.05, 0.05), LOG[0], LOG))
    sc = []
    o += hull + sc
    o += nochim_hut(0.52, -0.1, 0.16, 0.12, 0.15, 0.1, 'shingle', WOOD)
    o += planks(-0.5, -0.1, 4, 0.22)
    return o + barrel(0.1, -0.38, 0.035, 0.07, DKWOOD) + logs(0.45, -0.4, 2, 0.2, 0.04)
def b_smokehouse(_):
    o = nochim_hut(-0.1, 0.12, 0.22, 0.17, 0.3, 0.15, 'shingle', DKWOOD)
    o += chimney(0.05, 0.12, 0.3, 0.2, 0.06) + [box((-0.1, -0.06, 0), (0.08, 0.02, 0.16), DARK, (DARK,) * 3)]
    for sx in (-0.1, 0.1): o.append(bar((0.38 + sx, -0.15, 0), (0.38 + sx, -0.15, 0.16), 0.012, LOG[1]))
    o.append(bar((0.26, -0.15, 0.16), (0.5, -0.15, 0.16), 0.01, LOG[0]))
    for k in range(4): o.append(box((0.31 + k * 0.05, -0.15, 0.09), (0.016, 0.01, 0.065), '#c88850', ('#c88850',) * 3))
    return o + logs(-0.45, -0.2, 2, 0.2, 0.045) + barrel(0.2, -0.38)
def b_salt_pans(_):  # hexagonal evaporation pans in a honeycomb, some white with salt, a heap
    r = 0.165; sp = r * math.sqrt(3); o = []
    cells = [(q, rr) for q in range(-2, 3) for rr in range(-2, 3) if abs(q + rr) <= 2]
    for n, (q, rr) in enumerate(cells):
        x = sp * (q * math.cos(math.radians(30)) + rr * 0); y = sp * (q * math.sin(math.radians(30)) + rr)
        if (q, rr) in ((2, -1), (-2, 1)):  # two spots left for the salt heaps
            o += mound(x, y, 0.13, 0.13, ('#ffffff', '#ecece8', '#c8c8c0'), segs=6, top=0.25)
            continue
        o.append(cone((x, y, 0), r, 0.024, CLAY[1], segs=6, r_top=r, shade=(CLAY[0], CLAY[2])))
        k = (n * 7 + q * 3 + rr) % 4
        c = '#f4f4f0' if k == 0 else ('#c8e0f0' if k == 1 else '#7fb6e8')
        o.append(cone((x, y, 0.016), r * 0.84, 0.012, c, segs=6, r_top=r * 0.84, shade=(c, c)))
    return o + sack(-0.62, -0.2) + sack(-0.55, -0.26) + sack(0.6, 0.25)
def b_quarry(_):  # an irregular pit cut down in two terraces, blocks stacked beside it, a derrick over it
    o = pit_poly(0.0, 0.12, 0.5, 0.34, 0.3, 13)
    o += tag([box((0.12, 0.2, -0.3), (0.12, 0.08, 0.06), STONE[0], STONE), box((-0.14, 0.1, -0.5 * 0.3), (0.1, 0.07, 0.05), STONE[0], STONE)], pit=1)
    for (x, y) in ((-0.55, -0.35), (-0.43, -0.37), (-0.49, -0.27)): o.append(box((x, y, 0), (0.1, 0.08, 0.07), STONE[0], STONE))
    o.append(box((-0.49, -0.35, 0.07), (0.1, 0.08, 0.07), STONE[0], STONE))
    dx, dy = 0.58, 0.0
    o.append(bar((dx, dy, 0), (dx, dy, 0.52), 0.03, LOG[1])); o.append(bar((dx, dy, 0.5), (0.18, 0.12, 0.55), 0.022, LOG[0]))
    o.append(bar((0.18, 0.12, 0.55), (0.18, 0.12, 0.1), 0.004, '#3a3a3a'))
    for (a, b) in (((dx - 0.1, dy - 0.08), (dx, dy)), ((dx + 0.1, dy - 0.08), (dx, dy))): o.append(bar((a[0], a[1], 0), (b[0], b[1], 0.3), 0.016, LOG[2]))
    return o + cart(0.2, -0.45)
MARBLE = ('#f6f4f0', '#dedad2', '#b2aea6')
def b_quarry_2(_):  # level 2: the pit cut a terrace deeper, a second derrick, more blocks stacked
    o = b_quarry(None)
    for (x, y) in ((-0.3, -0.48), (-0.18, -0.5), (-0.24, -0.4)): o.append(box((x, y, 0), (0.1, 0.08, 0.07), STONE[0], STONE))
    o.append(bar((-0.55, 0.35, 0), (-0.55, 0.35, 0.45), 0.026, LOG[1])); o.append(bar((-0.55, 0.35, 0.43), (-0.2, 0.2, 0.47), 0.02, LOG[0]))
    return o
def b_quarry_3(_):  # level 3: down to the marble: gleaming white blocks stacked beside the grey
    o = b_quarry_2(None)
    for (x, y, z) in ((0.14, -0.5, 0), (0.28, -0.5, 0), (0.21, -0.5, 0.09), (0.21, -0.5, 0.18)): o.append(box((x, y, z), (0.13, 0.1, 0.09), MARBLE[0], MARBLE))
    o += tag([box((-0.05, 0.05, -0.3), (0.14, 0.1, 0.06), MARBLE[0], MARBLE)], pit=1)
    return o
def b_mason(_):  # a mason's yard: an open shed over a banker (the work bench) with a block on it, rough stone and dressed blocks, a marble slab leaning
    o = shed(0.05, 0.22, 0.26, 0.16, 0.22, 0.12, 'shingle')
    o.append(box((0.05, 0.12, 0.0), (0.16, 0.1, 0.1), STONE[1], STONE)); o.append(box((0.05, 0.12, 0.1), (0.1, 0.07, 0.06), STONE[0], STONE))
    for (x, y) in ((-0.48, -0.25), (-0.36, -0.27), (-0.42, -0.17)): o.append(mound(x, y, 0.07, 0.07, ROCK, segs=6, top=0.4)[0])
    for (x, y, z) in ((0.34, -0.34, 0), (0.48, -0.34, 0), (0.41, -0.34, 0.09), (0.34, -0.2, 0), (0.48, -0.2, 0), (0.41, -0.2, 0.09)): o.append(box((x, y, z), (0.13, 0.1, 0.09), STONE[0], STONE))
    for k in range(3): o.append(T([box((0, 0, 0.0), (0.26, 0.03, 0.2), MARBLE[0], MARBLE)], -0.12 + k * 0.05, -0.42 + k * 0.03, 0.3)[0])
    return o
def b_kiln(_):  # bottle kiln and stacks of bricks
    o = [cone((0.1, 0.12, 0), 0.24, 0.3, BRICK[1], segs=10, r_top=0.2, shade=(BRICK[0], BRICK[2])),
         cone((0.1, 0.12, 0.3), 0.2, 0.25, BRICK[1], segs=10, r_top=0.07, shade=(BRICK[0], BRICK[2])),
         cone((0.1, 0.12, 0.55), 0.07, 0.08, BRICK[1], segs=10, r_top=0.08, shade=(BRICK[0], BRICK[2]))]
    o.append(box((0.1, -0.11, 0), (0.08, 0.03, 0.1), '#3a1a10', ('#3a1a10',) * 3)); o.append(cone((0.1, -0.13, 0), 0.025, 0.04, FIRE[1], segs=4))
    for (x, y) in ((-0.42, -0.2), (-0.42, 0.08), (-0.22, -0.32)):
        o.append(box((x, y, 0), (0.14, 0.12, 0.12), BRICK[0], BRICK))
    return o + logs(0.45, -0.25, 2, 0.2, 0.045) + mound(0.5, 0.35, 0.1, 0.06, CLAY)
def shaft(x, y, s=0.2):
    """A shaft: a log collar round a dark hole, a windlass over it with its rope and bucket."""
    o = tag([box((x, y, -0.004), (s - 0.04, s - 0.04, 0.008), DARK, (DARK,) * 3)], pit=1)
    for (cx, cy, w, d) in ((x, y - s / 2, s + 0.04, 0.04), (x, y + s / 2, s + 0.04, 0.04), (x - s / 2, y, 0.04, s), (x + s / 2, y, 0.04, s)):
        o.append(box((cx, cy, 0), (w, d, 0.04), LOG[0], LOG))
    for sx in (-1, 1): o.append(bar((x + sx * s * 0.55, y, 0), (x + sx * s * 0.55, y, 0.2), 0.025, LOG[1]))
    o.append(bar((x - s * 0.62, y, 0.18), (x + s * 0.62, y, 0.18), 0.03, LOG[0]))
    o.append(bar((x + s * 0.62, y, 0.18), (x + s * 0.62, y - 0.06, 0.12), 0.012, DKWOOD[2]))  # the crank
    o.append(bar((x, y, 0.17), (x, y, 0.06), 0.004, '#2a2a2a')); o.append(cone((x, y, 0.03), 0.025, 0.035, WOOD[1], segs=6, r_top=0.03))
    return o
def portal(ore, w=0.24, h=0.22):
    """A mine's way in on a mountainside: a timber frame round a dark opening, a little spoil tipped below.
    Drawn on the mountain at the height of its slope there, so it makes no hill of its own."""
    oc = ore_col(ore)
    o = [box((0, 0.02, 0), (w, 0.03, h), DARK, (DARK,) * 3)]
    for sx in (-w / 2, w / 2): o.append(bar((sx, -0.005, 0), (sx, -0.005, h + 0.01), 0.04, LOG[1]))
    o.append(bar((-w / 2 - 0.05, -0.005, h + 0.015), (w / 2 + 0.05, -0.005, h + 0.015), 0.045, LOG[0]))
    o.append(cone((0.2, -0.08, 0), 0.1, 0.05, oc[1], segs=6, r_top=0.015, shade=(oc[0], oc[2])))
    return o + T(lantern(), -0.18, -0.04)
def lantern():
    return [bar((0, 0, 0), (0, 0, 0.12), 0.01, DKWOOD[1]), box((0, 0, 0.12), (0.025, 0.025, 0.03), '#ffd060', ('#ffd060',) * 3)]
MINE_SPOIL = ('#8a8478', '#6a645a', '#4a463e')
def _spoil():  # a heap of mixed spoil with flecks of every ore in it: one mine for copper, iron and silver
    o = mound(0.42, 0.18, 0.15, 0.1, MINE_SPOIL, segs=6, top=0.25) + mound(-0.45, 0.2, 0.12, 0.07, ROCK, segs=6, top=0.2)
    for (x, y, z, c) in ((0.38, 0.14, 0.09, '#58b890'), (0.47, 0.2, 0.07, '#b06040'), (0.42, 0.1, 0.1, '#e0e4ec'), (-0.45, 0.17, 0.06, '#b06040')): o.append(box((x, y, z), (0.03, 0.025, 0.02), c, (c, c, c)))
    return o
SHAFT = dict(col=('#6a5a46', '#54483a', '#3a3026'), deep=('#3a3026', '#2a221a', '#1a140e'), floor='#0e0b08')  # a dark hole going down
def _windlass(x, y, s=0.2):
    o = [bar((x + sx * s * 0.55, y, 0), (x + sx * s * 0.55, y, 0.2), 0.025, LOG[1]) for sx in (-1, 1)]
    o.append(bar((x - s * 0.62, y, 0.2), (x + s * 0.62, y, 0.2), 0.03, LOG[0]))
    o.append(bar((x + s * 0.62, y, 0.2), (x + s * 0.62, y - 0.06, 0.14), 0.012, DKWOOD[2]))  # the crank
    return o + [bar((x, y, 0.19), (x, y, -0.05), 0.004, '#2a2a2a')]
def b_mine(_):  # level 1: a hole sunk in the ground with a windlass over it, a heap of spoil, a hut
    return pit_poly(-0.05, 0.1, 0.21, 0.15, 0.22, 10, seed=7, **SHAFT) + _windlass(-0.05, 0.2, 0.26) + _spoil() + planks(-0.45, -0.25, 3, 0.2) + T(lantern(), 0.18, -0.06) + nochim_hut(0.5, -0.15, 0.13, 0.1, 0.15, 0.09, 'shingle', PLANK)
def b_mine_2(_):  # level 2: a bigger timbered shaft under a gallows frame with a pulley, a ladder down, more spoil
    o = pit_poly(-0.05, 0.1, 0.27, 0.19, 0.3, 11, seed=9, **SHAFT)
    for sx in (-1, 1): o += [bar((-0.05 + sx * 0.2, 0.06, 0), (-0.05 + sx * 0.08, 0.12, 0.42), 0.035, DKWOOD[1]), bar((-0.05 + sx * 0.2, 0.2, 0), (-0.05 + sx * 0.08, 0.12, 0.42), 0.03, DKWOOD[1])]
    o += [bar((-0.18, 0.12, 0.42), (0.08, 0.12, 0.42), 0.035, DKWOOD[0])] + wheel(-0.05, 0.1, 0.4, 0.06, plane='xz', col=LOG, spokes=4, paddles=False, th=1.5)
    o += [bar((-0.05, 0.1, 0.36), (-0.05, 0.1, 0.0), 0.005, '#2a2a2a'), bar((0.1, 0.06, -0.1), (0.14, 0.1, 0.12), 0.014, LOG[0])]  # rope; a ladder's rail
    return o + _spoil() + mound(0.3, 0.4, 0.12, 0.08, MINE_SPOIL, segs=6, top=0.25) + planks(-0.45, -0.25, 4, 0.22) + nochim_hut(0.5, -0.15, 0.15, 0.11, 0.17, 0.1, 'shingle', PLANK)
def b_mine_3(_):  # level 3: a tall dark headframe tower over the shaft, a big winding wheel, a stone hut
    o = []  # (no square of trodden ground under it: it read as a hard shadow)
    sx, sy = -0.1, 0.1
    o.append(box((sx, sy, 0), (0.3, 0.3, 0.05), STONE[0], STONE)); o += tag([box((sx, sy, 0.045), (0.2, 0.2, 0.008), DARK, (DARK,) * 3)], pit=1)
    for (dx, dy) in ((-0.15, -0.12), (0.15, -0.12), (-0.15, 0.12), (0.15, 0.12)):
        o.append(bar((sx + dx, sy + dy, 0.03), (sx + dx * 0.3, sy + dy * 0.3, 0.85), 0.05, DKWOOD[1]))
    for z in (0.25, 0.5):
        o.append(bar((sx - 0.12, sy - 0.1, z), (sx + 0.12, sy - 0.1, z), 0.022, LOG[0])); o.append(bar((sx - 0.12, sy + 0.1, z), (sx + 0.12, sy + 0.1, z), 0.022, LOG[0]))
    o.append(box((sx, sy, 0.84), (0.16, 0.16, 0.04), DKWOOD[0], DKWOOD))
    # a small pulley wheel inside the top of the frame, under a little pitched cap (a big wheel read as horns)
    o += wheel(sx, sy - 0.1, 0.78, 0.07, plane='xz', col=LOG, spokes=6, paddles=False, th=1.6)
    o += T([gable(0.11, 0.11, 0.0, 0.09, ROOFS['dark'], 0.0)], sx, sy); o[-1].location.z += 0.88
    o.append(bar((sx, sy - 0.1, 0.78), (sx, sy - 0.02, 0.05), 0.006, '#1a1a1a'))
    o += nochim_hut(0.45, 0.25, 0.2, 0.15, 0.2, 0.12, 'dark', STONE)
    o += mound(-0.48, -0.25, 0.24, 0.2, MINE_SPOIL, segs=7, top=0.3) + mound(-0.3, -0.42, 0.12, 0.1, ROCK, segs=6, top=0.3)
    for (x, y, z, c) in ((-0.45, -0.22, 0.17, '#58b890'), (-0.52, -0.3, 0.14, '#b06040'), (-0.4, -0.28, 0.16, '#e0e4ec')): o.append(box((x, y, z), (0.04, 0.03, 0.025), c, (c, c, c)))
    return o
def b_mine_4(_):  # level 4: the headframe, a winding engine's tall brick stack by the stone hut, gems glinting in the spoil
    o = b_mine_3(None)
    o += chimney(0.6, 0.33, 0.0, 0.75, 0.05, BRICK)  # the engine's tall stack, against the stone hut at the back
    for (x, y, z, c) in ((-0.55, -0.18, 0.12, '#e04870'), (-0.36, -0.38, 0.1, '#50c0f0'), (-0.46, -0.34, 0.15, '#f0e060')): o.append(box((x, y, z), (0.035, 0.03, 0.03), c, (c, c, c)))
    return o
def b_mine_4_c(_): return b_mine_4(None) + _carts(-0.05, -0.05, 0.3, -0.42)
def b_mine_4_slope(_):  # the hoist over the portal, and lanterns either side of the way in
    o = b_mine_3_slope(None)
    for lx in (-0.24, 0.24): o += T(lantern(), lx, -0.06)
    return o
def _bigcart(x, y, ore):  # a mine cart a size up, in pale iron, so it reads at a glance
    return [box((x, y, 0.02), (0.12, 0.085, 0.07), '#9aa0aa', ('#b8bec8', '#9aa0aa', '#6a707a')), box((x, y, 0.085), (0.1, 0.065, 0.022), ore[0], ore),
            box((x - 0.04, y - 0.045, 0.0), (0.03, 0.01, 0.03), '#3a3a40', ('#3a3a40',) * 3), box((x + 0.04, y - 0.045, 0.0), (0.03, 0.01, 0.03), '#3a3a40', ('#3a3a40',) * 3)]
def _carts(x0, y0, x1, y1):  # light rails on pale sleepers out from the shaft, two loaded carts: only for a village that has mine carts
    o = []
    n = int(math.hypot(x1 - x0, y1 - y0) / 0.06)
    for k in range(n + 1):
        t = k / max(1, n); o.append(box((x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, 0), (0.09, 0.016, 0.006), '#b89a6a', ('#b89a6a',) * 3))
    for sgn in (-1, 1): o.append(bar((x0 + sgn * 0.025, y0, 0.008), (x1 + sgn * 0.025, y1, 0.008), 0.008, '#c8ccd4'))
    return G(o) + _bigcart(x0 + (x1 - x0) * 0.75, y0 + (y1 - y0) * 0.75, ore_col('iron')) + _bigcart(x0 + (x1 - x0) * 0.35, y0 + (y1 - y0) * 0.35, ore_col('copper'))
def b_mine_c(_): return b_mine(None) + _carts(0.0, -0.04, 0.15, -0.5)
def b_mine_2_c(_): return b_mine_2(None) + _carts(0.0, -0.06, 0.15, -0.5)
def b_mine_3_c(_): return b_mine_3(None) + _carts(-0.05, -0.05, 0.35, -0.32)
def b_mine_slope(_): return portal('stone', 0.26, 0.23)
def b_mine_2_slope(_): return portal('stone', 0.26, 0.23) + [bar((-0.2, -0.02, 0), (-0.14, -0.02, 0.3), 0.03, LOG[1]), bar((0.2, -0.02, 0), (0.14, -0.02, 0.3), 0.03, LOG[1])]  # props shoring the way in
def b_mine_3_slope(_):  # a hoist beam and wheel over the portal
    o = portal('stone', 0.28, 0.25)
    o += [bar((-0.16, -0.02, 0), (-0.16, -0.02, 0.42), 0.04, DKWOOD[1]), bar((0.16, -0.02, 0), (0.16, -0.02, 0.42), 0.04, DKWOOD[1]), bar((-0.2, -0.02, 0.42), (0.2, -0.02, 0.42), 0.045, DKWOOD[0])]
    return o + wheel(0.0, -0.04, 0.38, 0.09, plane='xz', col=LOG, spokes=6, paddles=False)
def b_quarry_slope(_):  # blocks cut from the mountainside, stacked on a ledge
    o = [box((-0.05, 0, 0), (0.1, 0.08, 0.07), STONE[0], STONE), box((0.07, 0.0, 0), (0.1, 0.08, 0.07), STONE[0], STONE), box((0.01, 0.0, 0.07), (0.1, 0.08, 0.07), STONE[0], STONE)]
    o += [bar((-0.18, 0.02, 0), (-0.18, 0.02, 0.3), 0.025, LOG[1]), bar((-0.18, 0.02, 0.29), (0.05, 0.05, 0.32), 0.02, LOG[0])]
    return o
def _furnace(x, y, r=0.13, h=0.42, col=STONE, glow=True):
    o = [cone((x, y, 0), r, h, col[1], segs=8, r_top=r * 0.7, shade=(col[0], col[2]))]
    if glow: o.append(box((x, y - r * 0.85, 0.02), (0.06, 0.03, 0.07), FIRE[1], (FIRE[0], FIRE[1], FIRE[2])))
    return o
def b_smelter(_):
    o = _furnace(-0.15, 0.1, 0.17, 0.5) + shed(0.25, 0.1, 0.2, 0.15, 0.22, 0.12, 'shingle')
    o += mound(-0.45, -0.25, 0.13, 0.09, ore_col('copper'), segs=6, top=0.2) + mound(0.4, -0.3, 0.1, 0.07, ('#4a4a4a', '#333333', '#222222'), 6, 0.2)
    o += [box((0.05, -0.3, 0), (0.12, 0.05, 0.03), '#d08850', ('#d08850', '#b06838', '#804828'))]  # ingots
    return o + logs(0.0, -0.45, 2, 0.2, 0.04)
def b_roasting_heap(_):  # ore piled in uneven heaps over burning wood, crusted with sulfur, smoking
    o = []
    cols = [('#7a6a5a', '#5e5040', '#40362a'), ore_col('iron'), ('#8a8a84', '#6a6a64', '#4c4c46'), ('#6a5a48', '#524434', '#3a3024')]
    for n, (x, y, r, h) in enumerate(((0.0, 0.05, 0.3, 0.22), (-0.47, 0.1, 0.18, 0.13), (0.47, 0.12, 0.19, 0.14), (-0.27, -0.18, 0.17, 0.11), (0.27, -0.2, 0.17, 0.1), (-0.25, 0.3, 0.15, 0.1), (0.25, 0.33, 0.15, 0.1))):
        o += mound(x, y, r, h, cols[n % 4], segs=5 + n % 3, top=0.35)
        o[-1].rotation_euler = (0, 0, n * 0.7)
    for (x, y, z) in ((0.1, -0.1, 0.07), (-0.45, 0.1, 0.1), (0.5, 0.14, 0.1), (-0.2, 0.3, 0.06), (0.0, 0.1, 0.21), (0.3, -0.18, 0.06)):
        o.append(box((x, y, z), (0.05, 0.04, 0.035), FIRE[1], FIRE))   # embers showing through
    for (x, y, z) in ((0.12, 0.0, 0.2), (-0.12, 0.08, 0.2), (0.55, 0.1, 0.14), (-0.55, 0.04, 0.12), (0.06, -0.3, 0.1), (-0.3, -0.2, 0.1)):
        o.append(box((x, y, z), (0.045, 0.03, 0.012), '#e8d848', ('#e8d848',) * 3))  # sulfur crust
    return o + logs(-0.55, -0.4, 3, 0.25, 0.045) + mound(0.5, -0.35, 0.12, 0.08, ore_col('copper'), 6, 0.2)
def b_bloomery(_):  # a clay shaft furnace, bellows, a smith's block
    o = _furnace(-0.1, 0.12, 0.13, 0.4, CLAY) + shed(0.3, 0.12, 0.17, 0.13, 0.2, 0.1, 'thatch')
    o.append(box((0.08, 0.02, 0), (0.1, 0.06, 0.04), HIDE[1], HIDE))
    o.append(box((0.0, -0.3, 0), (0.07, 0.07, 0.08), LOG[0], LOG)); o.append(box((0.0, -0.3, 0.08), (0.09, 0.04, 0.03), IRON, (IRON,) * 3))
    return o + mound(-0.45, -0.25, 0.12, 0.08, ore_col('iron'), 6, 0.2) + logs(0.4, -0.35, 2, 0.2, 0.04)
def b_silver_refinery(_):
    o = nochim_hut(0.05, 0.15, 0.3, 0.18, 0.26, 0.14, 'verdigris', STONE) + chimney(0.25, 0.15, 0.26, 0.24, 0.07)
    o += _furnace(-0.45, -0.1, 0.1, 0.22, BRICK) + [box((-0.15, -0.3, 0), (0.16, 0.06, 0.03), '#e0e4ec', ('#e0e4ec', '#b4bcc8', '#848c9a'))]
    return o + crate(0.4, -0.3) + barrel(0.48, -0.22)
def b_bronze_foundry(_):
    o = nochim_hut(0.15, 0.2, 0.3, 0.18, 0.24, 0.15, 'tile2', BRICK) + chimney(0.3, 0.2, 0.24, 0.3, 0.08, BRICK)
    o += _furnace(-0.35, 0.05, 0.12, 0.3, BRICK)
    o += [box((-0.1, -0.3, 0), (0.3, 0.12, 0.03), '#c8a070', ('#c8a070', '#a88050', '#806038'))]  # moulds in sand
    o += [box((0.25, -0.3, 0), (0.1, 0.05, 0.03), '#d8a040', ('#d8a040', '#b88028', '#8a5c18'))]
    return o + barrel(0.48, -0.2)
def b_forager_camp(_):  # a lean-to, a fire with a pot, a drying rack of herbs, baskets of berries, mushrooms, fruiting bushes
    o = [cone((-0.25, 0.2, 0), 0.2, 0.36, '#c8a878', segs=7, r_top=0.01, shade=('#e4c898', '#8a6c44')),
         box((-0.25, 0.0, 0), (0.07, 0.03, 0.12), '#2a1c10', ('#2a1c10',) * 3)] + [bar((-0.25, 0.2, 0.34), (-0.25, 0.2, 0.44), 0.012, LOG[1])] + fire(0.12, 0.0)
    o += [cone((0.12, 0.0, 0.0), 0.05, 0.05, '#2a2a2e', segs=8, r_top=0.045, shade=('#44444a', '#1c1c20'))]  # pot over the fire
    for sx in (0.04, 0.2): o.append(bar((sx, 0.0, 0), (sx, 0.0, 0.1), 0.01, LOG[1]))
    o.append(bar((0.04, 0.0, 0.1), (0.2, 0.0, 0.1), 0.01, LOG[0]))
    # a rack hung with bundles of herbs
    for sx in (-0.5, -0.12): o.append(bar((sx, -0.3, 0), (sx, -0.3, 0.2), 0.016, LOG[1]))
    o.append(bar((-0.5, -0.3, 0.19), (-0.12, -0.3, 0.19), 0.012, LOG[0]))
    for k, c in enumerate(('#6aa04a', '#c8a050', '#8a5a9a', '#6aa04a', '#c8a050')):
        o.append(box((-0.46 + k * 0.08, -0.3, 0.1), (0.035, 0.02, 0.085), c, (c, c, c)))
    # baskets of berries and roots, mushrooms
    for (x, y, c) in ((0.38, -0.1, '#b03050'), (0.46, -0.22, '#d0a050'), (0.28, -0.32, '#8a5a9a')):
        o += barrel(x, y, 0.045, 0.06, WOOD) + [box((x, y, 0.055), (0.07, 0.07, 0.012), c, (c, c, c))]
    for (x, y) in ((-0.05, -0.1), (0.0, -0.18), (0.55, 0.05)):
        o += [cone((x, y, 0), 0.016, 0.04, '#f0e4cc', segs=6), cone((x, y, 0.035), 0.034, 0.03, '#c04830', segs=8, r_top=0.005, shade=('#d85840', '#903020'))]
    return o + broadleaf(0.5, 0.42, 1.0, '#c02848') + broadleaf(-0.6, 0.38, 0.9, '#7040a0') + broadleaf(0.05, 0.5, 0.7, '#e0c020')
def b_lumber_camp(_):
    o = hut(-0.3, 0.25, 0.2, 0.15, 0.22, 0.13, 'shingle', WOOD)
    o += logs(0.25, -0.05, 3, 0.4, 0.055) + logs(-0.15, -0.35, 2, 0.32, 0.05)
    for (x, y) in ((0.5, 0.35), (0.6, 0.1), (-0.6, -0.1), (0.3, 0.45)): o += stump(x, y)
    o.append(box((0.45, -0.4, 0), (0.12, 0.04, 0.05), LOG[0], LOG)); o.append(bar((0.45, -0.4, 0.05), (0.5, -0.43, 0.1), 0.008, IRON))  # chopping block and axe
    return o + pine(0.65, 0.5, 0.9) + pine(-0.6, 0.45, 1.0)
def b_hunting_lodge(_):  # log lodge with antlers over the door, a hide on a frame
    o = [box((0, 0.12, 0), (0.56, 0.34, 0.24), LOG[0], LOG)]
    for z in (0.05, 0.1, 0.15, 0.2): o.append(bar((-0.28, -0.052, z), (0.28, -0.052, z), 0.012, LOG[2]))
    o.append(gable(0.33, 0.23, 0.23, 0.42, ROOFS['shingle'])); o[-1].location.y += 0.12
    o.append(box((0, -0.06, 0), (0.09, 0.02, 0.16), DOORC, (DOORC,) * 3))
    for s in (-1, 1):
        o.append(bar((0, -0.07, 0.19), (s * 0.09, -0.07, 0.3), 0.022, BONE)); o.append(bar((s * 0.05, -0.07, 0.24), (s * 0.03, -0.07, 0.32), 0.02, BONE))
    o += chimney(0.2, 0.15, 0.3, 0.16)
    # hide stretched on a frame
    o.append(bar((0.3, -0.3, 0), (0.3, -0.3, 0.24), 0.014, LOG[1])); o.append(bar((0.5, -0.3, 0), (0.5, -0.3, 0.24), 0.014, LOG[1]))
    o.append(box((0.4, -0.3, 0.05), (0.16, 0.01, 0.16), HIDE[1], (HIDE[0], HIDE[1], HIDE[2])))
    return o + logs(-0.38, -0.32, 2, 0.2, 0.045) + pine(-0.45, 0.5) + pine(0.45, 0.52, 0.8)
def b_charcoal_kiln(_):  # earth-covered clamp smoking, wood stacked to burn
    o = mound(-0.05, 0.08, 0.32, 0.28, ('#5e5040', '#4a3e30', '#302820'), segs=10, top=0.25)
    o += [cone((-0.05, 0.08, 0.28), 0.06, 0.02, '#202020', segs=6)]
    o += logs(0.4, -0.15, 3, 0.25, 0.05, 'y') + [box((-0.4, -0.35, 0), (0.18, 0.12, 0.05), '#2a2a2a', ('#333333', '#262626', '#1c1c1c'))]
    return o + T([bar((0, 0, 0), (0.0, 0.0, 0.25), 0.012, LOG[1]), bar((0, 0, 0.25), (0.08, -0.05, 0.05), 0.01, LOG[1])], -0.5, 0.1)
def b_sawmill(_):  # a mill on the stream: wheel turning the saw in an open shed
    o = shed(0.0, 0.1, 0.3, 0.18, 0.24, 0.14, 'shingle')
    o.append(box((0.0, 0.05, 0.06), (0.5, 0.06, 0.03), LOG[0], LOG))  # saw bench
    o.append(box((0.0, 0.05, 0.09), (0.36, 0.04, 0.04), LOG[0], (LOGEND, LOG[1], LOGEND)))
    o.append(box((0.0, 0.0, 0.06), (0.01, 0.01, 0.16), '#c8c8d0', ('#c8c8d0',) * 3))
    return o + planks(-0.35, -0.38) + logs(0.15, -0.4, 3, 0.32, 0.05)
SAWMILL_FRAMES = 12  # over an eighth turn (eight paddles look the same every 45 degrees)
def sawmill_wheel(turn, stream=True):
    """The sawmill's undershot water wheel at `turn` (0..1 of an eighth turn): it dips into a flowing stream along its foot
    (still water wouldn't turn it), facing the camera beside the shed."""
    WT = (WATER, '#3a70b8', '#2c5c9c'); KB = ('#d8d2c0', '#b8b2a0', '#8a8474')
    o = []
    if stream:  # its own little stream (a spring or pond nearby); on a river hex it stands in the river itself (k_sawmill_r)
        o += [box((0.5, 0.0, 0), (0.8, 0.26, 0.014), KB[0], KB), box((0.5, 0.0, 0.014), (0.8, 0.18, 0.01), WATER, WT)]  # the stream, stone-banked
        for k in range(3): o.append(box((0.22 + k * 0.28, -0.03, 0.026), (0.07, 0.012, 0.004), '#d8ecf8', ('#d8ecf8',) * 3))  # flecks of current
    o += wheel(0.5, 0.0, 0.19, 0.2, w=0.07, plane='xz', col=('#b07840', '#8a5a2c', '#5a3818'), spokes=8, paddles=True, rot=-turn * math.pi / 4, th=2.6)
    for k in range(32):  # a dark ring just outside the paddles: the same outline in every frame
        a0, a1 = 2 * math.pi * k / 32, 2 * math.pi * (k + 1) / 32
        o.append(bar((0.5 + math.cos(a0) * 0.235, -0.04, 0.19 + math.sin(a0) * 0.235), (0.5 + math.cos(a1) * 0.235, -0.04, 0.19 + math.sin(a1) * 0.235), 0.022, '#1a1008'))
    o += [bar((0.12 if stream else 0.4, 0.02, 0.19), (0.5, 0.0, 0.19), 0.03, DKWOOD[1])]  # the shaft to the saw (a stub, out in the river)
    for x in (0.3, 0.7): o.append(bar((x, 0.0, 0), (x, 0.0, 0.19), 0.0, DKWOOD[1])) if False else None
    return o
def b_pen(_):  # sheep fold: hurdles round a shelter
    o = fence(ring(0.62, 14, 0.75), h=0.08, gaps=(10,))
    return o + nochim_hut(0.1, 0.2, 0.2, 0.12, 0.13, 0.1, 'thatch', PLANK) + [box((-0.25, -0.15, 0), (0.18, 0.05, 0.05), PLANK[1], PLANK)] + sack(-0.4, 0.2, 0.035, WHEAT)
def b_dairy(_):
    o = hut(0.0, 0.15, 0.3, 0.18, 0.24, 0.15, 'tile', WHITE, 0)
    for k in range(3): o += [cone((-0.35 + k * 0.08, -0.25, 0), 0.03, 0.09, '#b4b8c0', segs=8, r_top=0.022, shade=('#d4d8e0', '#8c9098'))]
    o += [box((0.32, -0.25, 0), (0.18, 0.1, 0.06), WOOD[0], WOOD)]
    for k in range(3): o.append(cone((0.27 + k * 0.05, -0.25, 0.06), 0.022, 0.02, '#f0d070', segs=8, r_top=0.022))  # cheeses
    o += [box((-0.1, -0.42, 0), (0.34, 0.08, 0.07), WOOD[0], WOOD)] + mound(-0.5, -0.38, 0.1, 0.08, ('#ecd488', '#d4b464', '#a88a40'), 7, 0.3)  # a trough, a hay heap
    return o
def b_stable(_):  # a long low stable, stall doors open
    o = [box((0, 0.15, 0), (0.8, 0.28, 0.2), PLANK[1], PLANK), gable(0.43, 0.19, 0.19, 0.36, ROOFS['thatch'], 0.15)]
    o[-1].location.y += 0.15
    for k in range(4):
        x = -0.3 + k * 0.2
        o.append(box((x, 0.005, 0), (0.1, 0.02, 0.14), DARK, (DARK,) * 3)); o.append(box((x, -0.003, 0), (0.1, 0.02, 0.07), DOORC, (DOORC,) * 3))
    o += [box((-0.3, -0.3, 0), (0.2, 0.06, 0.06), WOOD[0], WOOD)] + mound(0.4, -0.3, 0.1, 0.08, WHEAT, 6, 0.3)
    return o + fence([(-0.65, -0.45), (-0.3, -0.45)], closed=False)
def b_stable_2(_):  # level 2: a hayloft: the stable raised a storey, a gabled loft hood out over the middle stalls with
    # its hay door open and hay showing, a hoist beam with a bale on the rope, and bales stacked by the end wall
    o = [box((0, 0.15, 0), (0.8, 0.28, 0.3), PLANK[1], PLANK), gable(0.43, 0.19, 0.29, 0.48, ROOFS['thatch'], 0.15)]
    o[-1].location.y += 0.15
    for k in range(4):
        x = -0.3 + k * 0.2
        o.append(box((x, 0.005, 0), (0.1, 0.02, 0.14), DARK, (DARK,) * 3)); o.append(box((x, -0.003, 0), (0.1, 0.02, 0.07), DOORC, (DOORC,) * 3))
    # the loft hood: a gabled box out over the stalls, ridge running toward us
    o.append(box((0.0, 0.0, 0.17), (0.26, 0.26, 0.32), PLANK[0], PLANK))
    o += T([gable(0.16, 0.15, 0.48, 0.66, ROOFS['shingle'])], 0.0, 0.0, math.pi / 2)
    o.append(box((0.0, -0.13, 0.24), (0.14, 0.02, 0.16), DARK, (DARK,) * 3))
    o.append(box((0.0, -0.138, 0.24), (0.12, 0.02, 0.08), WHEAT[0], WHEAT))
    # the hoist beam under the hood's ridge, a rope down, a bale on its way up
    o.append(bar((0.0, -0.05, 0.6), (0.0, -0.32, 0.6), 0.035, DKWOOD[2]))
    o.append(bar((0.0, -0.31, 0.6), (0.0, -0.31, 0.26), 0.012, '#e8d8b0'))
    o.append(box((0.0, -0.31, 0.18), (0.12, 0.09, 0.08), WHEAT[1], WHEAT))
    # bales stacked by the end wall
    for (x, y, z) in ((0.52, -0.08, 0), (0.52, -0.22, 0), (0.38, -0.3, 0), (0.52, -0.15, 0.08)):
        o.append(box((x, y, z), (0.12, 0.13, 0.08), WHEAT[1], WHEAT))
    o += [box((-0.3, -0.3, 0), (0.2, 0.06, 0.06), WOOD[0], WOOD)]
    return o + fence([(-0.65, -0.45), (-0.3, -0.45)], closed=False)
def b_cart_shed(_):
    o = shed(0.0, 0.15, 0.32, 0.18, 0.22, 0.12, 'shingle')
    o += cart(-0.1, 0.05) + cart(0.45, -0.3) + T(wheel(0, 0, 0.06, 0.06, plane='yz', col=DKWOOD, spokes=6, paddles=False), -0.45, -0.25)
    return o + logs(-0.3, -0.4, 2, 0.2, 0.04)
def b_nitre_beds(_):  # long dark windrows of dung and ash, white with saltpetre where it blooms, a leaching tub
    o = []
    dark = ('#6a4a32', '#523624', '#382416')
    for y in (0.05, 0.42):
        for k in range(5):
            x = -0.45 + k * 0.2 + (y * 0.15)
            o += mound(x, y, 0.15, 0.12 + 0.02 * ((k + int(y * 10)) % 2), dark, segs=7, top=0.3)
            if (k + int(y * 10)) % 2 == 0: o.append(box((x, y - 0.02, 0.115), (0.07, 0.05, 0.012), '#f4f4ee', ('#f4f4ee',) * 3))  # the white bloom
    o += barrel(0.6, -0.2, 0.07, 0.14, DKWOOD) + barrel(0.5, -0.3, 0.06, 0.12, DKWOOD)
    return o + mound(-0.62, 0.3, 0.09, 0.06, ('#a8a49c', '#8a867e', '#6a665e'), 6, 0.3)
def b_powder_mill(_):  # stone mill on a race, set apart, with a wheel
    o = nochim_hut(-0.05, 0.15, 0.26, 0.17, 0.24, 0.14, 'shingle', STONE)
    o += [box((0.32, 0.12, 0), (0.08, 0.5, 0.014), WATER, (WATER, '#3a70b8', '#2c5c9c'))] + wheel(0.27, 0.1, 0.15, 0.15, plane='yz', col=WOOD)
    for (x, y) in ((-0.45, -0.28), (-0.35, -0.32), (-0.4, -0.2)):  # powder kegs: pale staves, iron hoops, a lid
        o += barrel(x, y, 0.05, 0.12, WOOD) + [box((x, y, 0.035), (0.108, 0.108, 0.01), '#4a4a52', ('#4a4a52',) * 3), box((x, y, 0.085), (0.108, 0.108, 0.01), '#4a4a52', ('#4a4a52',) * 3)]
    o += sack(-0.25, -0.34, 0.045, ('#c8b890', '#a89870', '#80704c'))
    return o + flag(-0.55, 0.3, 0.0, RED, 0.35)
def _musket(x, y, lean=0.1, z=0.0, L=0.26):
    """A long gun stood against a rail: grey barrel over a brown stock."""
    return [bar((x, y, z), (x + lean, y, z + L), 0.014, '#5a5a62'), bar((x, y, z), (x + lean * 0.4, y, z + L * 0.42), 0.026, '#7a4a28')]
def b_gunsmith(_):  # a workshop with muskets racked outside, a big crossed-guns sign, an anvil and barrel blanks, powder kegs
    o = hall(0.0, 0.2, 0.3, 0.2, 0.26, 0.15, 0.16, 'tile', PLASTER, 0)
    for k in range(6): o += _musket(-0.4 + k * 0.07, -0.3, 0.04 + 0.01 * (k % 2), 0.0, 0.3)           # a rack of muskets
    o += [bar((-0.43, -0.3, 0.0), (-0.43, -0.3, 0.14), 0.016, LOG[1]), bar((0.01, -0.3, 0.0), (0.01, -0.3, 0.14), 0.016, LOG[1]), bar((-0.44, -0.3, 0.14), (0.02, -0.3, 0.14), 0.014, LOG[0])]
    o += [bar((0.42, -0.12, 0), (0.42, -0.12, 0.38), 0.016, DKWOOD[1]), box((0.42, -0.12, 0.26), (0.2, 0.014, 0.14), '#e8d8a0', ('#e8d8a0',) * 3)]  # the sign
    o += [bar((0.33, -0.13, 0.28), (0.51, -0.13, 0.36), 0.014, '#5a5a62'), bar((0.33, -0.13, 0.36), (0.51, -0.13, 0.28), 0.014, '#5a5a62')]  # two guns crossed on it
    o += [box((0.5, -0.32, 0), (0.1, 0.08, 0.05), IRON, ('#5c5c66', '#4a4a52', '#36363c')), box((0.5, -0.32, 0.05), (0.14, 0.05, 0.03), '#7a7a84', ('#8a8a94', '#6a6a74', '#4a4a54'))]  # anvil
    for k in range(3): o.append(bar((0.2, -0.38 + k * 0.03, 0.01 + k * 0.03), (0.38, -0.38 + k * 0.03, 0.01 + k * 0.03), 0.026, '#5a5a62'))  # barrel blanks
    return o + barrel(-0.5, 0.0, 0.04, 0.08, DKWOOD) + barrel(-0.44, 0.08, 0.04, 0.08, DKWOOD)
COALC = ('#4a4a52', '#2e2e34', '#1a1a1e')
COKEC = ('#a8a8b0', '#808088', '#5a5a62')
def b_coke_oven(_):  # a row of brick beehive ovens, each a dome with a glowing door, coal heaped behind, coke cooling in front
    o = []
    for k, x in enumerate((-0.42, -0.14, 0.14, 0.42)):
        o.append(cone((x, 0.12, 0), 0.14, 0.12, BRICK[1], segs=10, r_top=0.12, shade=(BRICK[0], BRICK[2])))
        o.append(cone((x, 0.12, 0.12), 0.12, 0.09, BRICK[1], segs=10, r_top=0.02, shade=(BRICK[0], BRICK[2])))
        o.append(box((x, -0.015, 0.0), (0.06, 0.02, 0.06), FIRE[1] if k % 2 == 0 else '#3a1a10', (FIRE[0], FIRE[1], FIRE[2]) if k % 2 == 0 else ('#3a1a10',) * 3))
    o += mound(-0.2, 0.48, 0.2, 0.12, COALC, segs=7, top=0.3) + mound(0.25, 0.48, 0.16, 0.1, COALC, segs=6, top=0.3)
    o += mound(0.0, -0.36, 0.16, 0.06, COKEC, segs=7, top=0.35) + mound(0.4, -0.38, 0.1, 0.05, COKEC, segs=6, top=0.35)
    return o + barrel(-0.5, -0.3, 0.04, 0.08, DKWOOD) + [bar((-0.35, -0.4, 0), (-0.25, -0.32, 0.2), 0.012, LOG[1])]
def b_blast_furnace(_):  # a tall tapering stone stack, a wooden charging bridge to its top, a blowing house, pig beds in the sand
    o = [cone((-0.05, 0.15, 0), 0.24, 0.62, STONE[1], segs=4, r_top=0.14, rot=math.pi / 4, shade=(STONE[0], STONE[2]))]
    o.append(box((-0.05, -0.03, 0.0), (0.1, 0.03, 0.12), '#3a1a10', ('#3a1a10',) * 3)); o.append(box((-0.05, -0.05, 0.0), (0.06, 0.02, 0.05), FIRE[1], FIRE))  # the tap hole
    o.append(box((-0.05, 0.15, 0.62), (0.2, 0.2, 0.04), STONE[0], STONE))
    o += [bar((0.12, 0.2, 0.62), (0.55, 0.3, 0.12), 0.06, PLANK[1]), bar((0.55, 0.3, 0.0), (0.55, 0.3, 0.14), 0.03, LOG[1]), bar((0.33, 0.25, 0.0), (0.33, 0.25, 0.38), 0.03, LOG[1])]  # the charging bridge
    o += nochim_hut(-0.48, 0.2, 0.16, 0.13, 0.17, 0.1, 'dark', PLANK)  # the blowing house (bellows)
    o += G([box((0.15, -0.36, 0), (0.6, 0.22, 0.01), '#d8c492', ('#d8c492',) * 3)])  # the casting floor
    for k in range(5): o += G([box((-0.05 + k * 0.1, -0.36, 0.008), (0.025, 0.18, 0.006), '#4a4a52', ('#4a4a52',) * 3)])  # pigs in their beds
    return o + mound(0.45, -0.05, 0.12, 0.08, COKEC, segs=6, top=0.35) + mound(0.55, 0.12, 0.1, 0.07, ore_col('iron'), segs=6, top=0.3)
def b_steelworks(_):  # a long brick crucible shed with two tall stacks, furnace mouths glowing, steel bars stacked outside
    o = hall(-0.05, 0.2, 0.42, 0.22, 0.26, 0.16, 0.18, 'dark', BRICK, 0)
    o += chimney(-0.3, 0.25, 0.0, 0.85, 0.08, BRICK) + chimney(0.2, 0.25, 0.0, 0.85, 0.08, BRICK)
    for x in (-0.25, -0.05, 0.15): o.append(box((x, -0.02, 0.02), (0.07, 0.02, 0.06), FIRE[1], FIRE))
    for k in range(3): o.append(box((0.45, -0.3, 0.02 + k * 0.025), (0.2, 0.08, 0.022), '#b8c0cc', ('#d0d8e4', '#b8c0cc', '#8a92a0')))  # steel bars
    return o + [box((-0.45, -0.32, 0), (0.12, 0.12, 0.1), CLAY[1], CLAY)] + mound(-0.2, -0.38, 0.1, 0.06, COKEC, segs=6, top=0.35)
def _siege(what):  # an open-sided shed; on its floor what is in production (k_siege_workshop_<order>), or nothing yet
    o = []
    for (x, y) in ((-0.5, -0.1), (0.5, -0.1), (-0.5, 0.35), (0.5, 0.35)): o.append(bar((x, y, 0), (x, y, 0.4), 0.03, LOG[1]))
    o += [bar((-0.5, -0.1, 0.4), (0.5, -0.1, 0.4), 0.03, LOG[0]), bar((-0.5, 0.35, 0.4), (0.5, 0.35, 0.4), 0.03, LOG[0])]
    o += T([gable(0.55, 0.27, 0.39, 0.55, ROOFS['shingle'], 0.0)], 0, 0.125)
    if what == 'ram':  # a ram log slung in a wheeled frame, an iron head
        o += [box((-0.08, -0.3, 0.07), (0.56, 0.16, 0.03), WOOD[0], WOOD), bar((-0.4, -0.3, 0.17), (0.2, -0.3, 0.17), 0.09, LOG[0]), box((0.25, -0.3, 0.17), (0.1, 0.09, 0.09), '#6a6a74', ('#8a8a94', '#6a6a74', '#4a4a54'))]
        o += [bar((-0.28, -0.3, 0.08), (-0.2, -0.3, 0.17), 0.016, LOG[1]), bar((0.08, -0.3, 0.08), (0.0, -0.3, 0.17), 0.016, LOG[1])]
        o += wheel(-0.24, -0.4, 0.07, 0.07, plane='xz', col=DKWOOD, spokes=6, paddles=False, th=1.6) + wheel(0.1, -0.4, 0.07, 0.07, plane='xz', col=DKWOOD, spokes=6, paddles=False, th=1.6)
    elif what == 'siege_tower':  # a broad timber tower on two big wheels: floors as ledges, a crenellated top, the drawbridge raised
        X, Y, W, D, H = 0.55, -0.28, 0.3, 0.26, 0.82
        FR = '#3a2412'
        for (dx, dy) in ((-1, -1), (1, -1), (-1, 1), (1, 1)): o.append(bar((X + dx * W / 2, Y + dy * D / 2, 0.08), (X + dx * W * 0.42, Y + dy * D * 0.42, H), 0.05, FR))
        o += [box((X, Y, 0.08), (W * 0.92, D * 0.92, H - 0.08), '#9a6a3a', ('#b07a44', '#9a6a3a', '#74502a'))]  # plank walls
        for z in (0.3, 0.55): o.append(box((X, Y, z), (W + 0.04, D + 0.04, 0.025), FR, (FR,) * 3))  # the floors, standing out as ledges
        o.append(box((X, Y, H), (W * 0.9, D * 0.9, 0.03), FR, (FR,) * 3))
        for (dx, dy) in ((-0.11, -0.1), (0.11, -0.1), (-0.11, 0.1), (0.11, 0.1), (0.0, -0.1)): o.append(box((X + dx, Y + dy, H + 0.03), (0.06, 0.05, 0.06), '#9a6a3a', ('#b07a44', '#9a6a3a', '#74502a')))  # merlons
        o.append(box((X, Y - D / 2 - 0.02, H - 0.2), (0.2, 0.02, 0.24), '#c0905a', ('#d8a870', '#c0905a', '#8a6038')))  # the drawbridge, raised
        o += [box((X, Y, 0.0), (W + 0.06, 0.06, 0.08), DKWOOD[0], DKWOOD)]  # the axle beam
        o += wheel(X - W / 2 - 0.02, Y - D / 2 - 0.01, 0.1, 0.1, plane='xz', col=LOG, spokes=6, paddles=False, th=1.6) + wheel(X + W / 2 + 0.02, Y - D / 2 - 0.01, 0.1, 0.1, plane='xz', col=LOG, spokes=6, paddles=False, th=1.6)
        o += [bar((X, Y, H + 0.09), (X, Y, H + 0.25), 0.014, FR)] + flag(X, Y, H + 0.25, RED, 0.12, 0.12)
    elif what == 'cannonballs':  # a pyramid of cast shot, a mould, a charcoal sack
        for (x, y, z, n) in ((-0.1, -0.3, 0.0, 3), (0.1, -0.3, 0.0, 2)):
            for i in range(n):
                for j in range(n - i): o.append(cone((x + (i * 0.5 + j) * 0.055 - n * 0.03, y - i * 0.0, z + i * 0.045), 0.03, 0.05, '#3a3a40', segs=6, r_top=0.022))
        o += [box((-0.4, -0.3, 0), (0.14, 0.1, 0.05), '#6a6a74', ('#6a6a74', '#54545e', '#3e3e46'))] + sack(0.35, -0.3, 0.05, ('#4a4a4a', '#333333', '#222222'))
    elif what == 'cannon':  # a bronze cannon on its carriage
        o += [bar((-0.25, -0.3, 0.1), (0.25, -0.3, 0.15), 0.11, '#d09a40'), box((0.0, -0.3, 0.03), (0.3, 0.13, 0.05), DKWOOD[0], DKWOOD)]
        o += wheel(-0.1, -0.38, 0.07, 0.07, plane='xz', col=DKWOOD, spokes=6, paddles=False) + wheel(0.1, -0.38, 0.07, 0.07, plane='xz', col=DKWOOD, spokes=6, paddles=False)
    else:  # nothing ordered yet: bare floor, a trestle and some tools
        o += [box((-0.2, -0.3, 0), (0.3, 0.12, 0.08), WOOD[0], WOOD)]
    return o + logs(0.45, -0.1, 2, 0.25, 0.045) + planks(-0.5, -0.45, 3)
def b_siege_workshop(_): return _siege('')
def b_weaver(_):  # a weaver's house, cloth drying on lines
    o = hall(-0.1, 0.18, 0.32, 0.2, 0.26, 0.15, 0.16, 'tile2', PLASTER2)
    for (x0, x1, y) in ((-0.5, 0.0, -0.3), (0.15, 0.6, -0.2)):
        o += [bar((x0, y, 0), (x0, y, 0.22), 0.012, LOG[1]), bar((x1, y, 0), (x1, y, 0.22), 0.012, LOG[1]), bar((x0, y, 0.22), (x1, y, 0.22), 0.004, '#e8e0c8')]
        for k, c in enumerate(('#c84040', '#4070c0', '#e0b030', '#6aa050')[:3]):
            xx = x0 + (k + 0.6) * (x1 - x0) / 3.4
            o.append(box((xx, y, 0.1), (0.1, 0.008, 0.12), c, (c, c, c)))
    return o + sack(0.55, 0.35, 0.05, ('#f4f0e8', '#e4dccc', '#c0b8a4'))
def b_outfitter(_):  # a leatherworker's and armourer's: hides stretched on frames, a wall of shields, bows, a mannequin in mail
    o = hut(-0.1, 0.22, 0.3, 0.19, 0.27, 0.15, 'shingle', PLASTER, 1)
    for k, c in enumerate(('#c03030', '#2c58b0', '#e0b020', '#2c58b0', '#c03030')):  # shields on a long rail
        o.append(box((-0.45 + k * 0.1, -0.3, 0.07), (0.085, 0.014, 0.1), c, (c, c, c))); o.append(box((-0.45 + k * 0.1, -0.31, 0.11), (0.03, 0.012, 0.03), '#d8d8dc', ('#d8d8dc',) * 3))
    o += [bar((-0.5, -0.3, 0), (-0.5, -0.3, 0.2), 0.016, LOG[1]), bar((0.0, -0.3, 0), (0.0, -0.3, 0.2), 0.016, LOG[1]), bar((-0.51, -0.3, 0.19), (0.01, -0.3, 0.19), 0.014, LOG[0])]
    for k in range(2):  # a hide stretched on a frame
        x = 0.28 + k * 0.17
        o += [bar((x - 0.06, -0.2, 0), (x - 0.06, -0.2, 0.22), 0.012, LOG[1]), bar((x + 0.06, -0.2, 0), (x + 0.06, -0.2, 0.22), 0.012, LOG[1]), box((x, -0.2, 0.04), (0.11, 0.01, 0.15), '#d0a070', ('#d0a070', '#b88858', '#946838'))]
    o += [bar((0.55, 0.0, 0), (0.55, 0.0, 0.3), 0.014, LOG[1]), bar((0.55, 0.0, 0.25), (0.62, 0.0, 0.2), 0.012, LOG[0]), bar((0.62, 0.0, 0.2), (0.55, 0.0, 0.1), 0.004, '#e0d8c0')]  # a bow
    o += [bar((0.45, 0.2, 0), (0.45, 0.2, 0.18), 0.014, LOG[1]), box((0.45, 0.2, 0.1), (0.09, 0.05, 0.1), '#9098a4', ('#b0b8c4', '#9098a4', '#6a707c')), cone((0.45, 0.2, 0.2), 0.032, 0.035, '#9098a4', segs=6)]  # mail on a stand
    return o + sack(-0.55, 0.0, 0.05, ('#b08858', '#8a6a40', '#6a4c2a'))
def b_smithy(_):  # an open forge under a roof, anvil in front
    o = [box((0.0, 0.25, 0), (0.6, 0.05, 0.22), STONE[1], STONE)] + shed(0.0, 0.12, 0.3, 0.17, 0.22, 0.14, 'dark', back=False)
    o += [box((-0.1, 0.17, 0), (0.18, 0.12, 0.1), STONE[1], STONE), box((-0.1, 0.17, 0.1), (0.1, 0.06, 0.008), FIRE[1], FIRE)]
    o += chimney(-0.1, 0.22, 0.1, 0.38, 0.07)
    o += [box((0.15, -0.2, 0), (0.06, 0.06, 0.06), LOG[0], LOG), box((0.15, -0.2, 0.06), (0.1, 0.04, 0.03), IRON, (IRON,) * 3)]
    return o + barrel(0.32, -0.25, col=DKWOOD) + [box((-0.4, -0.3, 0), (0.12, 0.06, 0.02), '#5a5a60', ('#5a5a60',) * 3)]

# ------------------------------------------------------------------ a nomad world: the wagon train and the places along the way
CANVAS = ('#f4ecd4', '#ddd0ae', '#ad9e7c'); OX = ('#a87850', '#8a5e3a', '#5e3e24'); OX2 = ('#ece4d0', '#cfc4aa', '#9c907a')
VARDO = ('#4c8c5c', '#3a7048', '#284e32'); VROOF = ('#d0483c', '#b0362c', '#7c241e'); BRASS = '#e8c050'
# the camp's colour: a wagon's canvas (and the hearth wagon's roof and pennant) is drawn again on its own, in greys,
# as `k_<wagon>_t`, for the game to tint with the player's colour (see TINTED below)
TINT = False
GREYS = ('#ffffff', '#d4d4d4', '#a0a0a0')
def tinted(objs):
    return tag(objs, tint=1)
def tunnel(x, y, z0, L, Wd, h, pal=CANVAS, n=8):
    """A canvas cover on hoops: a half-tube along x, its ends open (closed with a flap). In the camp's colour."""
    if TINT: pal = GREYS
    arc = [(math.cos(math.pi * k / n) * Wd / 2, z0 + math.sin(math.pi * k / n) * h) for k in range(n + 1)]
    vs = [(x - L / 2, y + a, z) for (a, z) in arc] + [(x + L / 2, y + a, z) for (a, z) in arc]
    faces = [(k, k + 1, n + 2 + k, n + 1 + k) for k in range(n)]
    faces += [tuple(range(n + 1))[::-1], tuple(range(n + 1, 2 * n + 2))]
    return tinted([solid('canvas', vs, faces, pal)])
def pennant(x, y, z, h, w):
    """A flag in the camp's colour: its pole plain, its cloth tinted."""
    f = flag(x, y, z, '#ffffff' if TINT else '#e8c050', h, w)
    return f[:1] + tinted(f[1:])
WHEEL = ('#f4dca8', '#e0bc78', '#9a7040')  # pale ash rims and spokes: they read against the dark bed and the grass
def wheels4(x, y, L, Wd, R=0.06, col=WHEEL):
    """Four big spoked wheels, the near pair standing clear in front of the bed, with a dark hub."""
    o = []
    for sx in (-L * 0.32, L * 0.32):
        for sy in (-Wd / 2 - 0.03, Wd / 2 + 0.012):
            o += wheel(x + sx, y + sy, R, R, plane='xz', col=col, spokes=6, paddles=False, th=2.0)
            o.append(box((x + sx, y + sy - 0.012, R - 0.014), (0.028, 0.012, 0.028), '#3a2a1c', ('#3a2a1c',) * 3))
    return o
def ox(x, y, col=OX, rz=0.0):
    """An ox standing side on (facing -x), yoked."""
    o = [box((0, 0, 0.05), (0.13, 0.06, 0.06), col[1], col), box((-0.08, 0, 0.07), (0.05, 0.045, 0.045), col[0], col)]
    for (lx, ly) in ((-0.05, -0.02), (-0.05, 0.02), (0.05, -0.02), (0.05, 0.02)): o.append(box((lx, ly, 0), (0.018, 0.018, 0.05), col[2], col))
    o += [bar((-0.09, -0.03, 0.1), (-0.1, -0.05, 0.12), 0.008, BONE), bar((-0.09, 0.03, 0.1), (-0.1, 0.05, 0.12), 0.008, BONE)]
    return T(o, x, y, rz)
def wagon(x, y, L=0.56, Wd=0.24, cover=CANVAS, h=0.25, bed=WOOD, oxen=True, top=True):
    """A covered wagon side on, with its tongue (and a yoke of oxen) to the left."""
    o = [box((x, y, 0.07), (L, Wd, 0.06), bed[1], bed)] + wheels4(x, y, L, Wd, 0.09)
    if top: o += tunnel(x, y, 0.12, L * 0.92, Wd * 1.08, h, cover)
    o.append(bar((x - L / 2, y, 0.06), (x - L / 2 - 0.16, y, 0.05), 0.014, bed[2]))
    if oxen: o += ox(x - L / 2 - 0.22, y - 0.05) + ox(x - L / 2 - 0.22, y + 0.06, OX2)
    return o
def b_hearth_wagon(_):  # the lead wagon: a painted caravan with a stovepipe, a fire and a pot outside, a pennant
    o = [box((0.05, 0.12, 0.08), (0.48, 0.24, 0.05), VARDO[2], VARDO)] + wheels4(0.05, 0.12, 0.48, 0.24, 0.09, ('#f8d060', '#e0a830', '#8a6420'))
    o.append(box((0.05, 0.12, 0.13), (0.44, 0.24, 0.17), VARDO[1], VARDO))
    o += tunnel(0.05, 0.12, 0.3, 0.5, 0.3, 0.12, VROOF)
    o += [box((0.05, -0.005, 0.18), (0.08, 0.01, 0.07), '#ffe080', ('#ffe080',) * 3), box((0.22, -0.005, 0.18), (0.06, 0.01, 0.07), '#ffe080', ('#ffe080',) * 3)]
    o += chimney(0.2, 0.16, 0.35, 0.16, 0.03, (IRON, IRON, '#2e2e34'))
    o += [bar((-0.2, 0.08, 0.05), (-0.3, 0.06, 0.0), 0.012, DKWOOD[1]), bar((-0.2, 0.16, 0.05), (-0.3, 0.18, 0.0), 0.012, DKWOOD[1])]  # steps
    o += fire(0.05, -0.3, 1.2)
    for a in (0.3, 2.4, 4.5): o.append(bar((0.05 + math.cos(a) * 0.08, -0.3 + math.sin(a) * 0.06, 0), (0.05, -0.3, 0.17), 0.008, DKWOOD[2]))
    o.append(cone((0.05, -0.3, 0.07), 0.035, 0.05, '#3a3a40', segs=8, r_top=0.03))
    o += pennant(0.32, 0.2, 0.32, 0.22, 0.1)
    return o + logs(-0.4, -0.2, 2, 0.16, 0.04) + ox(-0.45, 0.25) + ox(-0.5, 0.42, OX2, 0.4)
def b_living_wagon(_):  # a covered wagon to sleep in, a washing line and a bedroll out front
    o = wagon(0.12, 0.1)
    o += [bar((-0.42, -0.22, 0), (-0.42, -0.22, 0.2), 0.012, DKWOOD[1]), bar((0.3, -0.3, 0), (0.3, -0.3, 0.2), 0.012, DKWOOD[1]), bar((-0.42, -0.22, 0.19), (0.3, -0.3, 0.19), 0.004, '#e0d8c0')]
    for (k, c) in enumerate(('#c84848', '#4870c0', '#e8d070')): o.append(box((-0.25 + k * 0.17, -0.25 - k * 0.02, 0.11), (0.07, 0.01, 0.07), c, (c, c, c)))
    return o + [box((0.4, -0.12, 0), (0.12, 0.06, 0.03), '#8a5a3a', ('#8a5a3a', '#704830', '#503420'))]
def b_store_wagon(_):  # a big freight wagon, barrels and sacks and a rick of hay beside it
    o = wagon(0.12, 0.1, L=0.62, Wd=0.26, h=0.29, cover=('#e8dcbc', '#d0c098', '#a49470'))
    o += barrel(0.42, -0.15) + barrel(0.48, -0.06) + barrel(0.36, -0.06, col=DKWOOD) + crate(0.3, -0.26) + sack(0.18, -0.25) + sack(0.1, -0.28, 0.035)
    return o + mound(-0.32, -0.25, 0.12, 0.12, WHEAT, segs=7, top=0.45)
DONKEY = ('#9c948a', '#7c746a', '#58524a')
def donkey(x, y, rz=0.0):
    """A donkey side on (facing -x), in the shafts: smaller than an ox, grey, with long ears."""
    col = DONKEY
    o = [box((0, 0, 0.045), (0.11, 0.05, 0.05), col[1], col), box((-0.07, 0, 0.07), (0.045, 0.035, 0.04), col[0], col),
         box((-0.095, 0, 0.065), (0.02, 0.03, 0.025), '#d8d0c4', ('#d8d0c4', '#c0b8ac', '#908880'))]
    for (lx, ly) in ((-0.04, -0.015), (-0.04, 0.015), (0.04, -0.015), (0.04, 0.015)): o.append(box((lx, ly, 0), (0.014, 0.014, 0.045), col[2], col))
    o += [bar((-0.065, -0.012, 0.09), (-0.06, -0.018, 0.14), 0.008, col[2]), bar((-0.065, 0.012, 0.09), (-0.06, 0.018, 0.14), 0.008, col[2])]
    return T(o, x, y, rz)
def b_cart(_):  # an open two-wheeled cart, sacks and a barrel on it, a donkey in the shafts, a pennant in the camp's colour
    o = [box((0.0, 0.0, 0.13), (0.5, 0.3, 0.05), WOOD[1], WOOD)]
    o += [box((0.0, -0.15, 0.18), (0.5, 0.016, 0.07), WOOD[0], WOOD), box((0.0, 0.15, 0.18), (0.5, 0.016, 0.07), WOOD[0], WOOD)]  # sides
    o += wheel(0.0, -0.18, 0.13, 0.13, plane='xz', col=WHEEL, spokes=6, paddles=False, th=2.0)
    o += wheel(0.0, 0.17, 0.13, 0.13, plane='xz', col=WHEEL, spokes=6, paddles=False, th=2.0)
    o += [bar((-0.25, -0.1, 0.14), (-0.55, -0.06, 0.1), 0.016, WOOD[2]), bar((-0.25, 0.1, 0.14), (-0.55, 0.06, 0.1), 0.016, WOOD[2])]  # shafts
    load = sack(-0.1, 0.0, 0.07) + sack(0.06, -0.06, 0.065) + sack(0.04, 0.08, 0.06) + barrel(0.18, 0.04, r=0.05, h=0.1)
    for ob in load: ob.matrix_world = Matrix.Translation((0, 0, 0.18)) @ ob.matrix_world
    o += load
    d = donkey(0, 0)
    for ob in d: ob.matrix_world = Matrix.Translation((-0.62, 0, 0)) @ Matrix.Scale(1.5, 4) @ ob.matrix_world
    o += d
    return T(o + pennant(0.26, 0.15, 0.2, 0.26, 0.12), 0.1, 0.05)
def b_hay_barn(_):  # a roofed rick: four posts under a thatched roof, hay piled up beneath it, a pitchfork leaning on a post
    o = []
    for sx in (-0.34, 0.34):
        for sy in (-0.2, 0.26):
            o.append(bar((sx, sy, 0), (sx, sy, 0.44), 0.026, DKWOOD[1]))
    o += [gable(0.4, 0.28, 0.43, 0.6, ROOFS['shingle'])]
    o += mound(0.0, 0.05, 0.3, 0.36, WHEAT, segs=8, top=0.6) + mound(-0.2, -0.36, 0.15, 0.14, WHEAT, segs=7, top=0.4) + mound(0.18, -0.4, 0.11, 0.1, WHEAT, segs=7, top=0.4)
    o.append(bar((0.42, -0.3, 0), (0.36, -0.36, 0.3), 0.01, DKWOOD[0]))
    return o
SKEP = ('#e8c868', '#c8a448', '#8c7030')
def _apiary(spots, bench=True):
    """Straw skeps (a door at the foot of each) at `spots` (x, y, on the bench?), flowers round about."""
    o = []
    if bench:
        o.append(box((0.0, 0.05, 0.08), (0.62, 0.16, 0.03), WOOD[1], WOOD))
        for lx in (-0.26, 0.26): o.append(box((lx, 0.05, 0), (0.04, 0.12, 0.08), DKWOOD[1], DKWOOD))
    for (x, y, up, r) in spots:
        z = 0.11 if up else 0.0
        o.append(cone((x, y, z), r, r * 1.7, SKEP[1], segs=10, r_top=r * 0.18, shade=(SKEP[0], SKEP[2])))
        o.append(box((x, y - r + 0.005, z + 0.015), (0.03, 0.01, 0.02), DARK, (DARK,) * 3))
    for (k, (x, y)) in enumerate(((-0.45, 0.3), (-0.1, -0.42), (0.12, -0.46), (0.45, 0.25), (0.46, -0.12), (-0.5, -0.05), (0.0, 0.42))):
        c = ('#e05a8a', '#f0d040', '#9070e0', '#f0f0f0')[k % 4]
        o.append(box((x, y, 0.02), (0.035, 0.035, 0.03), c, (c, c, c)))
    return o
def b_beehive(_):  # level 1: two straw skeps on a plank bench, flowers round about
    return _apiary(((-0.12, 0.05, True, 0.09), (0.12, 0.05, True, 0.09)))
def b_beehive_2(_):  # level 2: three skeps on the bench and one in the grass
    return _apiary(((-0.2, 0.05, True, 0.085), (0.0, 0.05, True, 0.09), (0.2, 0.05, True, 0.085), (-0.32, -0.26, False, 0.08)))
def b_beehive_3(_):  # level 3: a full bench, skeps in the grass, and a little bee-shelter roof over the bench
    o = _apiary(((-0.2, 0.05, True, 0.085), (0.0, 0.05, True, 0.09), (0.2, 0.05, True, 0.085), (-0.32, -0.26, False, 0.08), (0.3, -0.3, False, 0.075), (0.02, -0.34, False, 0.08)))
    for lx in (-0.32, 0.32): o.append(bar((lx, 0.2, 0), (lx, 0.2, 0.34), 0.02, DKWOOD[1]))
    o += T([gable(0.36, 0.12, 0.33, 0.42, ROOFS['thatch'])], 0, 0.14)
    return o
def flatbed():
    """A workshop wagon's bed, side on, no cover, a pennant in the camp's colour at the back."""
    return wagon(0.1, 0.12, top=False) + pennant(0.42, 0.2, 0.13, 0.22, 0.1)
def b_workshop_wagon(_):  # the bare flatbed, waiting for a fitting: a few crates lashed on it
    return flatbed() + crate(0.0, 0.12, 0.08, 0.1) + crate(0.14, 0.14, 0.07, 0.1) + sack(0.25, 0.1)
def b_workshop_wagon_forge_kit(_):  # a brick forge and its chimney on the bed, bellows, an anvil on a stump beside it
    o = flatbed()
    o += [box((0.2, 0.12, 0.13), (0.16, 0.16, 0.12), BRICK[1], BRICK), box((0.2, 0.12, 0.25), (0.1, 0.1, 0.008), FIRE[1], FIRE)]
    o += chimney(0.24, 0.16, 0.25, 0.22, 0.045, BRICK)
    o += [box((-0.02, 0.12, 0.13), (0.12, 0.1, 0.05), HIDE[1], HIDE)]  # the bellows
    o += [box((0.0, -0.26, 0), (0.06, 0.06, 0.06), LOG[0], LOG), box((0.0, -0.26, 0.06), (0.11, 0.045, 0.035), IRON, (IRON,) * 3)]
    return o + barrel(0.3, -0.25, col=DKWOOD)
def b_workshop_wagon_loom(_):  # an upright loom on the bed with a half-woven cloth, wool baskets beside
    o = flatbed()
    for sx in (-0.12, 0.18): o.append(bar((sx, 0.12, 0.13), (sx, 0.12, 0.42), 0.02, WOOD[1]))
    o += [bar((-0.14, 0.12, 0.4), (0.2, 0.12, 0.4), 0.02, WOOD[0]), bar((-0.14, 0.12, 0.17), (0.2, 0.12, 0.17), 0.02, WOOD[0])]
    o.append(box((0.03, 0.115, 0.2), (0.26, 0.01, 0.17), '#c84848', ('#c84848', '#a83838', '#802828')))
    return o + sack(0.36, -0.2, 0.045, ('#f4f0e4', '#dcd6c4', '#aaa490')) + sack(0.26, -0.24, 0.04, ('#f4f0e4', '#dcd6c4', '#aaa490'))
def b_workshop_wagon_workbench(_):  # a carpenter's bench on the bed, planks stacked, a finished wheel leaning by it
    o = flatbed()
    o += [box((0.08, 0.12, 0.13), (0.3, 0.12, 0.1), WOOD[0], WOOD)]
    o += planks(0.08, 0.12, 2, 0.24)
    o += wheel(0.35, -0.2, 0.07, 0.07, plane='xz', col=('#f4dca8', '#e0bc78', '#9a7040'), spokes=6, paddles=False, th=2.0)
    return o + logs(-0.3, -0.24, 2, 0.16, 0.04)
def b_workshop_wagon_smoking_rack(_):  # a rack of poles over a smoky fire on the bed, meat and fish hung from it
    o = flatbed()
    for sx in (-0.1, 0.22): o.append(bar((sx, 0.12, 0.13), (sx, 0.12, 0.38), 0.018, LOG[1]))
    o.append(bar((-0.12, 0.12, 0.37), (0.24, 0.12, 0.37), 0.016, LOG[0]))
    for k2, x in enumerate((-0.04, 0.04, 0.12, 0.18)):
        c = '#a83c30' if k2 % 2 == 0 else '#c0b8a0'
        o.append(box((x, 0.12, 0.25), (0.035, 0.02, 0.1), c, (c, c, c)))
    o += [box((0.06, 0.12, 0.13), (0.14, 0.1, 0.03), ROCK[1], ROCK)]
    return o + barrel(0.34, -0.22, col=DKWOOD) + sack(0.22, -0.26, 0.035)
def b_workshop_wagon_field_oven(_):  # a domed clay oven with a stovepipe on the bed, loaves cooling on a board
    o = flatbed()
    o += [cone((0.1, 0.12, 0.13), 0.13, 0.17, CLAY[1], segs=10, r_top=0.03, shade=(CLAY[0], CLAY[2]))]
    o += [box((0.1, 0.0, 0.14), (0.06, 0.01, 0.05), DARK, (DARK,) * 3)]
    o += chimney(0.16, 0.16, 0.25, 0.16, 0.03, (IRON, IRON, '#2e2e34'))
    o += [box((0.32, -0.22, 0.03), (0.16, 0.08, 0.015), WOOD[0], WOOD)]
    for x in (0.27, 0.33, 0.39): o.append(cone((x, -0.22, 0.045), 0.022, 0.02, '#d8a050', segs=6, r_top=0.012, shade=('#e8b868', '#a87838')))
    return o
def b_post(_):  # a trading post: a log hall with a flag, a stall or two, a hitching rail, goods piled up
    o = hut(-0.12, 0.18, 0.26, 0.17, 0.26, 0.16, 'shingle', ('#c09060', '#a07448', '#7a5432'), timber=0)
    o += T(stall(dict(color='#d83a34')), 0.36, 0.0) + T(stall(dict(color='#3a6ec8')), -0.38, -0.22)
    o += [bar((-0.05, -0.3, 0.09), (0.28, -0.32, 0.09), 0.014, LOG[0])] + [bar((xx, -0.31, 0), (xx, -0.31, 0.1), 0.016, LOG[1]) for xx in (-0.05, 0.28)]
    o += barrel(0.1, -0.1) + barrel(0.16, -0.06) + crate(0.04, -0.16) + sack(-0.1, -0.12)
    return o + flag(0.12, 0.32, 0.3, '#e8c050', 0.3, 0.12) + mound(0.45, 0.3, 0.1, 0.1, WHEAT, segs=7, top=0.45)
def b_ferry(_):  # a ferry landing: a hut with a bell, a slipway of planks, a flat ferry raft drawn up, rope posts
    o = hut(-0.32, 0.22, 0.17, 0.13, 0.22, 0.13, 'shingle', PLASTER2)
    o += [box((0.15, -0.05, 0.0), (0.3, 0.5, 0.025), PLANK[0], PLANK)]
    o += [box((0.15, -0.12, 0.03), (0.4, 0.26, 0.04), WOOD[1], WOOD)] + [bar((xx, yy, 0.07), (xx, yy, 0.13), 0.012, WOOD[2]) for (xx, yy) in ((-0.03, -0.24), (0.33, -0.24), (-0.03, 0.0), (0.33, 0.0))]
    o += [bar((-0.03, -0.24, 0.13), (0.33, -0.24, 0.13), 0.008, WOOD[0])]
    o += [bar((0.45, 0.25, 0), (0.45, 0.25, 0.3), 0.02, DKWOOD[1]), bar((0.36, 0.25, 0.3), (0.5, 0.25, 0.3), 0.016, DKWOOD[1]), cone((0.43, 0.25, 0.2), 0.03, 0.06, BRASS, segs=8, r_top=0.012)]
    return o + crate(-0.42, -0.2) + barrel(-0.32, -0.25) + flag(-0.12, 0.3, 0.25, '#4a90d8', 0.25, 0.1)
def b_castle(_):  # a stone keep inside a curtain wall with corner towers and a gate, banners flying
    CS = ('#d8d0bc', '#b0a890', '#7a7460')
    o = []
    for (x0, y0, x1, y1) in ((-0.5, -0.38, 0.5, -0.38), (-0.5, 0.38, 0.5, 0.38), (-0.5, -0.38, -0.5, 0.38), (0.5, -0.38, 0.5, 0.38)):
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        w, d = max(abs(x1 - x0), 0.06), max(abs(y1 - y0), 0.06)
        if y0 == y1 == -0.38:  # the front wall, with its gate
            o += [box((-0.3, cy, 0), (0.4, d, 0.2), CS[1], CS), box((0.3, cy, 0), (0.4, d, 0.2), CS[1], CS), box((0, cy, 0.15), (0.2, d, 0.05), CS[1], CS), box((0, cy - 0.032, 0), (0.12, 0.006, 0.14), DOORC, (DOORC,) * 3)]
        else: o.append(box((cx, cy, 0), (w, d, 0.2), CS[1], CS))
    for (x, y) in ((-0.5, -0.38), (0.5, -0.38), (-0.5, 0.38), (0.5, 0.38)):
        o.append(cone((x, y, 0), 0.08, 0.3, CS[1], segs=8, r_top=0.08, shade=(CS[0], CS[2])))
        o.append(cone((x, y, 0.3), 0.09, 0.14, ROOFS['slate'][1], segs=8, shade=(ROOFS['slate'][0], ROOFS['slate'][2])))
    o += [box((0.0, 0.08, 0), (0.34, 0.3, 0.5), CS[1], CS)]
    for k in range(4): o.append(box((-0.13 + k * 0.087, -0.07, 0.5), (0.05, 0.02, 0.05), CS[0], CS))
    for wz in (0.2, 0.36): o.append(box((0.0, -0.075, wz), (0.04, 0.01, 0.07), DARK, (DARK,) * 3))
    return o + flag(0.1, 0.12, 0.55, '#c8302c', 0.3, 0.14) + flag(-0.5, 0.38, 0.44, '#3a6ec8', 0.16, 0.1) + flag(0.5, 0.38, 0.44, '#3a6ec8', 0.16, 0.1)
def b_goal(_):  # the town at the journey's end: a low wall round red roofs and a spire, gates with banners, room to walk round it
    CS = ('#e4dcc4', '#c0b698', '#867c62')
    o = []
    for k, (x, y) in enumerate(ring(0.5, 16, 0.8, 0.2)):
        if -0.14 < x < 0.14 or -0.12 < y < 0.12: continue  # gates on every side
        o.append(box((x, y, 0), (0.13, 0.13, 0.15), CS[1], CS))
    for (x, y) in ((-0.13, -0.4), (0.13, -0.4)):
        o.append(cone((x, y, 0), 0.055, 0.24, CS[1], segs=8, r_top=0.055, shade=(CS[0], CS[2])))
        o.append(cone((x, y, 0.24), 0.065, 0.09, ROOFS['tile'][1], segs=8, shade=(ROOFS['tile'][0], ROOFS['tile'][2])))
    # houses in three quarters and a church tower in the fourth, two streets crossing between them
    for (x, y, roof, wall) in ((-0.26, 0.22, 'tile', PLASTER), (-0.27, -0.2, 'tile2', WHITE), (0.27, -0.2, 'slate', PLASTER2)):
        o += hut(x, y, 0.09, 0.07, 0.18, 0.1, roof, wall)
    o += [box((0.26, 0.22, 0), (0.1, 0.1, 0.46), CS[1], CS), pyramid((0.26, 0.22, 0), 0.07, 0.46, 0.72, ROOFS['slate'])]
    return o + flag(-0.13, -0.4, 0.33, '#e8c050', 0.18, 0.09) + flag(0.13, -0.4, 0.33, '#e8c050', 0.18, 0.09)
def b_herders(_):  # herdsmen's camp: two hide tents, a fire, a hurdle fold with sheep in it, a dog
    o = tent(-0.36, 0.22, 0.15, 0.24, HIDE, segs=6, rot=0.3) + tent(-0.08, 0.34, 0.13, 0.2, CANVAS, segs=6) + fire(-0.25, -0.12)
    o += fence([(x + 0.36, y - 0.02) for (x, y) in ring(0.24, 10, 0.75)], h=0.06, col=LOG, gaps=(7,))
    for (x, y) in ((0.28, 0.0), (0.36, 0.1), (0.42, -0.06), (0.3, -0.1), (0.48, 0.04)):
        o += [box((x, y, 0.025), (0.07, 0.045, 0.045), '#f4f0e4', ('#f4f0e4', '#dcd6c4', '#aaa490')), box((x - 0.04, y, 0.04), (0.025, 0.025, 0.025), '#3a3030', ('#3a3030',) * 3)]
    return o + [box((0.05, -0.3, 0.02), (0.05, 0.025, 0.03), '#6a4a30', ('#6a4a30',) * 3)] + crate(-0.42, -0.25) + sack(-0.3, -0.3)
def b_moored_ship(_):  # a nomad camp's own seagoing ship at anchor offshore; its sails in the camp's colour
    o = T(_ship(0.75), 0.0, 0.05, -1.07)  # turned so its sails face the viewer
    return [tag([ob], tint=1)[0] if ob.name.startswith('sail') else ob for ob in o]
def b_tent(_):  # a ridge tent of canvas, in the camp's colour, pegged out at the middle of the sprite
    L, Wd, h = 0.34, 0.34, 0.32
    pal = GREYS if TINT else CANVAS
    vs = [(-L / 2, -Wd / 2, 0), (L / 2, -Wd / 2, 0), (L / 2, 0, h), (-L / 2, 0, h), (-L / 2, Wd / 2, 0), (L / 2, Wd / 2, 0)]
    o = [tag([solid('tentcloth', vs, [(0, 1, 2, 3), (3, 2, 5, 4), (0, 3, 4), (1, 5, 2)], pal)], tint=1)[0]]
    o.append(solid("flap", [(L / 2 + 0.004, -0.05, 0), (L / 2 + 0.004, 0.0, h * 0.9), (L / 2 + 0.004, 0.05, 0)], [(0, 1, 2)], (DARK, DARK, DARK)))  # the open door flap
    return T(o, 0, 0, -math.pi / 2)  # gable end and door to the viewer: it reads as a tent
def b_mine_old(_):  # a mine left long ago: a fallen windlass, a boarded hole, grown-over spoil, a roofless hut
    o = pit_poly(-0.05, 0.1, 0.2, 0.14, 0.18, 10, seed=11, **SHAFT)
    o += [bar((-0.22, 0.04, 0.05), (0.14, 0.18, 0.05), 0.03, DKWOOD[1]), bar((-0.2, 0.12, 0.0), (-0.2, 0.12, 0.14), 0.025, DKWOOD[2]), bar((0.12, 0.06, 0.0), (0.05, 0.02, 0.1), 0.025, DKWOOD[2])]
    o += [box((-0.05, 0.1, 0.006), (0.2, 0.03, 0.012), DKWOOD[0], DKWOOD), box((-0.05, 0.16, 0.006), (0.18, 0.03, 0.012), DKWOOD[0], DKWOOD)]
    o += mound(0.42, 0.18, 0.15, 0.08, ('#7c8a60', '#5e6c48', '#424c32'), segs=6, top=0.25) + mound(-0.45, 0.2, 0.11, 0.06, ROCK, segs=6, top=0.2)
    o += [box((0.48, -0.15, 0), (0.24, 0.18, 0.12), STONE[2], STONE), box((0.48, -0.15, 0.12), (0.18, 0.12, 0.004), DARK, (DARK,) * 3)]
    return o + broadleaf(-0.45, -0.25, 0.7) + [bar((0.2, -0.3, 0.0), (0.32, -0.26, 0.02), 0.02, LOG[1])]

# ------------------------------------------------------------------ monster camps
def b_lair_orcs(_):  # a war stockade: crude leaning stakes, hide huts, a skull-topped gate, a bonfire
    o = patch(0, 0, 1.0, 0.7, MUD)
    rnd = random.Random(7)
    for k, (x, y) in enumerate(ring(0.7, 30, 0.82)):
        if -0.14 < x < 0.14 and y < 0: continue
        o += T(stake(0, 0, 0.18 + rnd.uniform(0, 0.08), 0.05, ORC), x, y, rnd.uniform(-0.3, 0.3))
    for sx in (-0.15, 0.15):
        o.append(bar((sx, -0.58, 0), (sx, -0.58, 0.38), 0.05, ORC[1]))
        o.append(cone((sx, -0.6, 0.38), 0.03, 0.04, BONE, segs=6, r_top=0.02))
    o.append(bar((-0.19, -0.58, 0.32), (0.19, -0.58, 0.34), 0.04, ORC[0]))
    o += tent(-0.3, 0.2, 0.17, 0.24, HIDE, segs=6, rot=0.3) + tent(0.32, 0.22, 0.15, 0.22, HIDE, segs=5) + tent(-0.05, 0.42, 0.13, 0.2, ORC, 5)
    o += fire(0.05, -0.1, 1.5)
    o += flag(0.5, 0.0, 0.0, '#3a3a3a', 0.5, 0.14) + flag(-0.5, -0.05, 0.0, RED, 0.42, 0.12)
    for (x, y) in ((0.3, -0.3), (-0.3, -0.25)): o += [bar((x, y, 0), (x, y, 0.16), 0.012, ORC[1]), cone((x, y, 0.16), 0.022, 0.03, BONE, segs=6, r_top=0.015)]
    return o
def b_lair_goblins(_):  # a ring of thorns round mud huts, a lookout pole
    o = patch(0, 0, 0.9, 0.6, MUD)
    for k, (x, y) in enumerate(ring(0.62, 22, 0.8)):
        if -0.1 < x < 0.1 and y < 0: continue
        o += stake(x, y, 0.1 + 0.03 * (k % 3), 0.035, DKWOOD)
    for (x, y, s) in ((-0.25, 0.15, 1.0), (0.22, 0.2, 0.9), (0.0, -0.1, 0.75)):
        o += mound(x, y, 0.13 * s, 0.13 * s, CLAY, segs=7, top=0.15) + [box((x, y - 0.11 * s, 0), (0.04, 0.02, 0.05), DARK, (DARK,) * 3)]
    o += [bar((0.45, -0.1, 0), (0.42, -0.1, 0.45), 0.016, DKWOOD[1])] + flag(0.42, -0.1, 0.25, '#7a9a30', 0.2, 0.1) + fire(-0.25, -0.3)
    return o

# ------------------------------------------------------------------ footprints
# Where villagers can walk on the hex: a grid of cells (1/16 of a hex radius) over x -1..1 and y -0.875..0.875,
# a cell blocked where anything standing (or a pit) comes within a cell's width of its middle. Flat things (crops,
# yards, rails) don't block. The door is the free cell nearest the front middle that the hex's edges can reach:
# roads run to it and on, and villagers working there stand at it.
CELL = 1 / 16; GX0, GY0 = -1.0, -0.875; COLS, ROWS = 32, 28
FLAT = 0.035  # things no taller than this are walked over

def is_ground(ob, zmax, zmin):
    return bool(ob.get('ground')) or bool(ob.get('pit')) or (zmax <= FLAT and zmin > -0.005)

def hull(pts):
    pts = sorted(set(pts))
    if len(pts) < 3: return pts
    def cross(o, a, b): return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lo, hi = [], []
    for q in pts:
        while len(lo) >= 2 and cross(lo[-2], lo[-1], q) <= 0: lo.pop()
        lo.append(q)
    for q in reversed(pts):
        while len(hi) >= 2 and cross(hi[-2], hi[-1], q) <= 0: hi.pop()
        hi.append(q)
    return lo[:-1] + hi[:-1]

def dist_to_hull(h, x, y):
    """0 inside the convex polygon h (anticlockwise), else the distance to it."""
    if len(h) == 1: return math.hypot(x - h[0][0], y - h[0][1])
    inside = len(h) >= 3; best = 1e9
    for i in range(len(h)):
        ax, ay = h[i]; bx, by = h[(i + 1) % len(h)]
        if (bx - ax) * (y - ay) - (by - ay) * (x - ax) < 0: inside = False
        dx, dy = bx - ax, by - ay; L = dx * dx + dy * dy
        t = max(0, min(1, ((x - ax) * dx + (y - ay) * dy) / L)) if L else 0
        best = min(best, math.hypot(x - ax - dx * t, y - ay - dy * t))
    return 0 if inside else best

def in_hex(x, y, slack=0.0):
    ax, ay = abs(x), abs(y)
    return ay <= 0.866 - slack and ax <= 1 - slack - ay / math.sqrt(3)

def footprint(blockers):
    grid = [[0] * COLS for _ in range(ROWS)]
    hulls = []
    for ob in blockers:
        hulls.append(hull([(round(v.x, 4), round(v.y, 4)) for v in ((ob.matrix_world @ vt.co) for vt in ob.data.vertices)]))
    for r in range(ROWS):
        for c in range(COLS):
            x, y = GX0 + (c + 0.5) * CELL, GY0 + (r + 0.5) * CELL
            # within a cell's width of it: walkers' feet (and roads' verges) keep clear of the walls
            if any(dist_to_hull(h, x, y) <= CELL for h in hulls): grid[r][c] = 1
    return grid

def free_cells(grid):
    """Cells to stand on, as the game counts them (src/render/footprint.ts `open`): not blocked, middle on the hex top."""
    return {(r, c) for r in range(ROWS) for c in range(COLS) if not grid[r][c] and in_hex(GX0 + (c + 0.5) * CELL, GY0 + (r + 0.5) * CELL)}

def reach(free, start):
    seen = {start}; todo = [start]
    while todo:
        r, c = todo.pop()
        for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            n = (r + dr, c + dc)
            # as the game moves: diagonally only past two open cells (never across a blocked cell's corner)
            if dr and dc and ((r + dr, c) not in free or (r, c + dc) not in free): continue
            if n in free and n not in seen: seen.add(n); todo.append(n)
    return seen

def nearest(cells, x, y):
    return min(cells, key=lambda rc: math.hypot(GX0 + (rc[1] + 0.5) * CELL - x, GY0 + (rc[0] + 0.5) * CELL - y))

EDGES = [(0.8 * math.cos(math.radians(30 + 60 * k)), 0.8 * math.sin(math.radians(30 + 60 * k))) for k in range(6)]
def door_of(key, grid, prefer=(0.0, -0.45)):
    free = free_cells(grid)
    if not free: return None, 6
    ends = [nearest(free, x, y) for (x, y) in EDGES]
    # the area most edges reach
    best = max((reach(free, e) for e in ends), key=lambda area: sum(e in area for e in ends))
    cut = sum(e not in best for e in ends)
    d = nearest(best, *prefer)
    return [round(GX0 + (d[1] + 0.5) * CELL, 4), round(GY0 + (d[0] + 0.5) * CELL, 4)], cut

def pack_grid(grid):
    bits = ''.join(str(grid[r][c]) for r in range(ROWS) for c in range(COLS))
    return '%0*x' % (len(bits) // 4, int(bits, 2))

CAT = {f'k_{k[2:]}': fn for k, fn in list(globals().items()) if k.startswith('b_') and callable(fn)}
TINTED = {'k_cart', 'k_hearth_wagon', 'k_living_wagon', 'k_store_wagon', 'k_moored_ship', 'k_workshop_wagon', 'k_workshop_wagon_forge_kit', 'k_workshop_wagon_loom', 'k_workshop_wagon_workbench', 'k_workshop_wagon_smoking_rack', 'k_workshop_wagon_field_oven', 'k_tent'}
DOORS = {'k_mill': (0.1, -0.3), 'k_palisade': (0.0, -0.3)}
# docks and shipyards stand in the water with their pier running to the one shore hex that holds them up: a sprite
# for each of the six edges it can be (edge k is at 30 + 60k degrees; the model has the land at +y, edge 1)
for _w in ('ram', 'siege_tower', 'cannonballs', 'cannon'): CAT[f'k_siege_workshop_{_w}'] = (lambda _x=None, _w=_w: _siege(_w))
for _name in ('docks', 'docks_2', 'docks_3', 'harbour', 'shipyard'):
    _fn = CAT.pop(f'k_{_name}')
    for _k in range(6):
        def _make(_unused=None, _f=_fn, _k=_k):
            global VK
            VK = _k
            objs = _f(None); bpy.context.view_layer.update()
            T(objs, 0, 0, math.radians(60 * (_k - 1)))
            return objs
        CAT[f'k_{_name}_r{_k}'] = _make
        _a = math.radians(30 + 60 * _k + (180 if _name == 'shipyard' else 0)); DOORS[f'k_{_name}_r{_k}'] = (math.cos(_a) * 0.55, math.sin(_a) * 0.55)
if True:
    only = os.environ.get('ONLY'); W = 64; H = 96; ax, ay = W // 2, H - W // 4
    reset_scene(); os.makedirs(OUT, exist_ok=True); done = []
    meta = {'grid': {'cols': COLS, 'rows': ROWS, 'cell': CELL, 'x0': GX0, 'y0': GY0}, 'walk': {}, 'doors': {}, 'ground': [], 'frames': {}}
    CUT = '#ff00ff'  # the ground in front of a pit: hides what the near rim would, then cleared to transparent
    def cutter(pits):
        """Ground all round the pits' openings, so the pit shows only through its mouth."""
        xs = [(ob.matrix_world @ v.co) for ob in pits for v in ob.data.vertices]
        x0, x1, y0, y1 = min(v.x for v in xs), max(v.x for v in xs), min(v.y for v in xs), max(v.y for v in xs)
        E = 1.3; quads = [(-E, -E, E, y0), (-E, y1, E, E), (-E, y0, x0, y1), (x1, y0, E, y1)]
        return [box(((a + c) / 2, (b + d) / 2, -0.002), (c - a, d - b, 0.002), CUT, (CUT, CUT, CUT)) for (a, b, c, d) in quads]
    def clear_cut(path):
        img = bpy.data.images.load(path); px = list(img.pixels)
        for i in range(0, len(px), 4):
            if px[i] > 0.95 and px[i + 1] < 0.05 and px[i + 2] > 0.95: px[i:i + 4] = [0, 0, 0, 0]
        img.pixels = px; img.save(); bpy.data.images.remove(img)
    def shoot(name, objs, show, cut=None, ss=1):
        for ob in objs: ob.hide_render = not show(ob)
        extra = cutter(cut) if cut else []
        setup_camera(W * ss, H * ss, ax * ss, ay * ss); render(os.path.join(OUT, name + '.png')); done.append(name)
        for ob in extra: bpy.data.objects.remove(ob, do_unlink=True)
        if cut: clear_cut(os.path.join(OUT, name + '.png'))
    for key, fn in CAT.items():
        if only and not any(key.startswith(p) for p in only.split(',')): continue
        clear_objects(); objs = fn(None)
        bpy.context.view_layer.update()
        kind = {}
        for ob in objs:
            zs = [(ob.matrix_world @ v.co).z for v in ob.data.vertices]
            kind[ob.name] = is_ground(ob, max(zs), min(zs))
        ground = [ob for ob in objs if kind[ob.name]]
        shoot(key, objs, lambda ob: not kind[ob.name])
        if ground:
            deep = [ob for ob in ground if ob.get('pit') and min((ob.matrix_world @ v.co).z for v in ob.data.vertices) < -0.01]
            shoot(key + '_g', objs, lambda ob: kind[ob.name], deep or None); meta['ground'].append(key)
        if key.endswith('_slope') or key.startswith('k_lair'): continue  # mountainsides and monster camps: no walking plan
        grid = footprint([ob for ob in objs if not kind[ob.name] or ob.get('pit')])
        door, cut = door_of(key, grid, DOORS.get(key, (0.0, -0.45)))
        if cut: print(f'WARNING {key}: {cut} edge(s) cut off from the door')
        meta['walk'][key] = pack_grid(grid); meta['doors'][key] = door
        if key in TINTED:
            # the colour layer: the tinted parts in greys, everything else magenta (cleared after: what stands in
            # front of the canvas still hides it)
            TINT = True
            clear_objects(); tobjs = fn(None); bpy.context.view_layer.update()
            TINT = False
            mag = mat(CUT)
            for ob in tobjs:
                if not ob.get('tint'):
                    for k2 in range(len(ob.material_slots)): ob.material_slots[k2].material = mag
            shoot(key + '_t', tobjs, lambda ob: True)
            clear_cut(os.path.join(OUT, key + '_t.png'))
    if not only or 'k_sawmill' in only:
        for f in range(SAWMILL_FRAMES):
            clear_objects(); objs = sawmill_wheel(f / SAWMILL_FRAMES)
            shoot(f'k_sawmill_s{f}', objs, lambda ob: True, ss=4)
            clear_objects(); objs = sawmill_wheel(f / SAWMILL_FRAMES, stream=False)
            shoot(f'k_sawmill_r{f}', objs, lambda ob: True, ss=4)
        meta['frames']['k_sawmill_s'] = SAWMILL_FRAMES
        meta['frames']['k_sawmill_r'] = SAWMILL_FRAMES
    if not only or 'k_mill' in only:
        for f in range(SAIL_FRAMES):
            clear_objects(); objs = mill_sails(f / SAIL_FRAMES)
            shoot(f'k_mill_s{f}', objs, lambda ob: True, ss=4)  # 4x, shrunk by pack_houses.py: smooth edges as the sails turn
        meta['frames']['k_mill_s'] = SAIL_FRAMES
    json.dump(meta, open(os.path.join(OUT, 'buildings.json'), 'w'))
    print('rendered', len(done))
