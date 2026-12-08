import { describe, expect, it } from 'vitest'
import { generateWorld } from '../world/generate'
import { apply, newGame } from './reducer'
import type { GameState } from './types'

const world = generateWorld('test-seed')
const sites = world.regions[world.startRegion].sites

function setup(): GameState {
  const s = newGame(world, '2026-11-15')
  apply(s, world, { t: 'join', id: 'ja', at: '2026-11-16T08:00:00Z', playerId: 'ann', name: 'Annabel', site: sites[0], resetHour: 0, tz: 0 })
  apply(s, world, { t: 'join', id: 'jb', at: '2026-11-16T09:00:00Z', playerId: 'bob', name: 'Bob', site: sites[1], resetHour: 0, tz: 0 })
  apply(s, world, { t: 'rename', id: 'r1', at: '2026-11-16T10:00:00Z', playerId: 'ann', name: 'Nan' })
  return s
}

describe('deleting an account (abandon with forget)', () => {
  it('takes the village and every trace of the names, old and new, and keeps everyone else', () => {
    const s = setup()
    s.log.push({ at: '2026-11-16T11:00:00Z', playerId: 'bob', text: "Bob's caravan reached {v:v_ann|Annabel's Village}.", kind: 'good' })
    apply(s, world, { t: 'abandon', id: 'x', at: '2026-11-17T08:00:00Z', playerId: 'ann', forget: true })
    expect(s.players.ann).toBeUndefined()
    expect(s.villages.v_ann).toBeUndefined()
    const text = s.log.map((l) => l.text).join('\n')
    expect(text).not.toMatch(/Annabel|Nan\b/)
    expect(text).toMatch(/a village since abandoned/)
    expect(text).toMatch(/Bob/)
    expect(s.log.some((l) => l.playerId === 'ann')).toBe(false)
    expect(s.players.bob).toBeDefined()
  })

  it('a plain abandon still names them', () => {
    const s = setup()
    apply(s, world, { t: 'abandon', id: 'x', at: '2026-11-17T08:00:00Z', playerId: 'ann' })
    expect(s.log.at(-1)!.text).toMatch(/\{p:ann\|Nan\} abandoned/)
  })
})
