import { Graphics } from 'pixi.js'

/** A shape that is drawn again every frame (a villager, a sheep, a deer). Pixi redoes the drawing list of the group a
 *  redrawn shape belongs to, and the map's group holds some 10,000 pieces: so each mover is a group of its own, and
 *  redrawing it redoes only itself. (It still sorts among the trees and houses like any other piece.) */
export function mover(): Graphics {
  const g = new Graphics()
  g.isRenderGroup = true
  return g
}

const shown = new WeakMap<Graphics, string>()
/** Paint a mover's figure only when it changes (its pose, the way it faces, its colours), drawn round (0, 0), and move
 *  the shape to (x, y) every frame. Moving a shape is nearly free; painting it again makes Pixi rebuild its triangles. */
export function place(g: Graphics, key: string, x: number, y: number, paint: (g: Graphics) => void) {
  if (shown.get(g) !== key) {
    g.clear()
    paint(g)
    shown.set(g, key)
  }
  g.position.set(x, y)
}
/** About to paint a mover at map coordinates by hand: it stands at (0, 0) again and forgets its figure. */
export function unplace(g: Graphics) {
  shown.delete(g)
  g.position.set(0, 0)
}

const ids = new WeakMap<object, number>()
let nextId = 0
/** A figure's (a pixel art array's) own number, for `place`'s key. */
export function idOf(o: object): number {
  let id = ids.get(o)
  if (id === undefined) ids.set(o, (id = nextId++))
  return id
}
