import { describe, expect, it } from 'vitest'
import { BUILDINGS, GOODS } from './data'
import { BASE_VALUE, VALUE } from './market'
import { COPPER_PER_SILVER, DAY } from './prices'

const worth = (g: Record<string, number | undefined>) => Object.entries(g).reduce((a, [x, n]) => a + VALUE[x as keyof typeof VALUE] * (n ?? 0), 0)

describe('prices from the work in them', () => {
  it('gives every good a worth', () => {
    for (const g of GOODS) expect(VALUE[g], g).toBeGreaterThan(0)
    for (const g of GOODS) expect(Number.isFinite(VALUE[g]), g).toBe(true)
  })

  it('a worker’s day is about half a copper, and silver is ten copper', () => {
    expect(DAY / VALUE.copper).toBeGreaterThan(0.35)
    expect(DAY / VALUE.copper).toBeLessThan(0.65)
    expect(VALUE.silver).toBeCloseTo(VALUE.copper * COPPER_PER_SILVER)
  })

  it('the best way to make each good makes more than it uses up (a fallback, like plain woollens, may not)', () => {
    const best: Record<string, number> = {}
    for (const d of Object.values(BUILDINGS)) {
      if (d.legacy || d.id === 'workshop_wagon') continue
      const rs = d.recipes?.length ? d.recipes : d.consumes && d.produces ? [{ id: '-', consumes: d.consumes, produces: d.produces }] : []
      for (const r of rs) {
        if (!Object.keys(r.consumes).length) continue
        const gain = worth(r.produces) / worth(r.consumes)
        for (const g of Object.keys(r.produces)) best[g] = Math.max(best[g] ?? 0, gain)
      }
    }
    for (const [g, x] of Object.entries(best)) expect(x, g).toBeGreaterThan(1)
  })

  it('keeps the hand-set worth of what nobody makes', () => {
    for (const g of ['grain', 'wool', 'game', 'relic', 'sheep'] as const) expect(VALUE[g]).toBe(BASE_VALUE[g])
  })
})
