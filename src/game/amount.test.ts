import { describe, expect, it } from 'vitest'
import { shown } from './amount'

describe('amounts as shown', () => {
  it('round down, never up', () => {
    expect(shown(2.96)).toBe(2)
    expect(shown(2.96, 0.1)).toBe(2.9)
    expect(shown(-1.5)).toBe(-1)
  })
  it('never show 0 for something there is some of: used up, or the smallest step', () => {
    expect(shown(0.004)).toBe(0) // dust: used up
    expect(shown(0.3)).toBe(1)
    expect(shown(0.03, 0.1)).toBe(0.1)
    expect(shown(0.0004, 0.1)).toBe(0)
    expect(shown(0.003, 0.01)).toBe(0.01)
    expect(shown(0)).toBe(0)
  })
})

describe('goods in hundredths: stock rounds down, costs round up', () => {
  it("1 cloth and 0.9 more from a weaver's extra shift shows as 1.9, not 1", async () => {
    const { shownStock } = await import('./units')
    expect(shownStock('cloth', 1.9)).toBe(1.9)
    expect(shownStock('cloth', 1.999)).toBe(1.99)
    expect(shownStock('timber', 2.468)).toBe(2.46)
  })
  it('a cost shows what is enough', async () => {
    const { shownCost } = await import('./amount')
    const { fmtGoods, fmtCost } = await import('./reducer')
    expect(shownCost(0.333)).toBe(0.34)
    expect(shownCost(2)).toBe(2)
    expect(fmtCost({ iron: 0.333 })).toBe('0.34 iron')
    expect(fmtGoods({ iron: 0.338 })).toBe('0.33 iron')
  })
})
