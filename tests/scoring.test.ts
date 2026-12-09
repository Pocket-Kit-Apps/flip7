import { describe, expect, it } from 'vitest'
import { formula, handError, scoreHand } from '../src/scoring'

describe('scoreHand', () => {
  it('scores the rulebook line 11+5+12 with +4 as 32', () => {
    const score = scoreHand({ numbers: [11, 5, 12], modifiers: [4], double: false, bust: false })
    expect(score).toMatchObject({
      numberSum: 28,
      afterDouble: 28,
      modifierSum: 4,
      flip7: false,
      bonus: 0,
      total: 32,
      bust: false,
    })
    expect(formula({ numbers: [11, 5, 12], modifiers: [4], double: false, bust: false })).toBe(
      '11+5+12 = 28 · +4 · 32',
    )
  })

  it('scores a Flip 7 with ×2 and +6 as 95, doubling numbers only', () => {
    const hand = {
      numbers: [0, 1, 3, 5, 7, 9, 12],
      modifiers: [6],
      double: true,
      bust: false,
    }
    const score = scoreHand(hand)
    expect(score.numberSum).toBe(37)
    expect(score.afterDouble).toBe(74)
    expect(score.modifierSum).toBe(6)
    expect(score.flip7).toBe(true)
    expect(score.bonus).toBe(15)
    expect(score.total).toBe(95)
    expect(formula(hand)).toBe('0+1+3+5+7+9+12 = 37 · ×2 = 74 · +6 · +15 · 95')
  })

  it('doubles a 36-point number line to 72 and leaves +10 undoubled at 46', () => {
    const numbers = [3, 5, 7, 10, 11]
    expect(scoreHand({ numbers, modifiers: [], double: true, bust: false }).total).toBe(72)
    expect(scoreHand({ numbers, modifiers: [10], double: false, bust: false }).total).toBe(46)
  })

  it('does not double plus cards or the Flip 7 bonus', () => {
    const doubledPlus = scoreHand({ numbers: [10], modifiers: [10], double: true, bust: false })
    expect(doubledPlus.total).toBe(30)
    const doubledBonus = scoreHand({
      numbers: [0, 1, 2, 3, 4, 5, 6],
      modifiers: [],
      double: true,
      bust: false,
    })
    expect(doubledBonus.numberSum).toBe(21)
    expect(doubledBonus.afterDouble).toBe(42)
    expect(doubledBonus.bonus).toBe(15)
    expect(doubledBonus.total).toBe(57)
  })

  it('counts the 0 toward Flip 7 without adding points', () => {
    const score = scoreHand({
      numbers: [0, 1, 2, 3, 4, 5, 6],
      modifiers: [],
      double: false,
      bust: false,
    })
    expect(score.flip7).toBe(true)
    expect(score.total).toBe(36)
  })

  it('withholds the bonus at six number cards', () => {
    const score = scoreHand({ numbers: [1, 2, 3, 4, 5, 6], modifiers: [], double: false, bust: false })
    expect(score.flip7).toBe(false)
    expect(score.bonus).toBe(0)
    expect(score.total).toBe(21)
  })

  it('scores plus cards with no numbers, and scores ×2 alone as 0', () => {
    expect(scoreHand({ numbers: [], modifiers: [2, 6], double: true, bust: false }).total).toBe(8)
    expect(scoreHand({ numbers: [], modifiers: [], double: true, bust: false }).total).toBe(0)
    expect(scoreHand({ numbers: [], modifiers: [10], double: false, bust: false }).total).toBe(10)
  })

  it('scores an empty stay as 0', () => {
    expect(scoreHand({ numbers: [], modifiers: [], double: false, bust: false }).total).toBe(0)
  })

  it('scores a bust as 0 even with a would-be Flip 7, ×2, and plus cards', () => {
    const score = scoreHand({
      numbers: [0, 1, 3, 5, 7, 9, 12],
      modifiers: [2, 4, 6, 8, 10],
      double: true,
      bust: true,
    })
    expect(score).toMatchObject({ total: 0, bust: true, flip7: false, bonus: 0 })
  })

  it('rejects a duplicate, an eighth number, and a repeated plus card', () => {
    expect(handError({ numbers: [8, 8], modifiers: [], double: false, bust: false })).toMatch(/duplicate/i)
    expect(() => scoreHand({ numbers: [8, 8], modifiers: [], double: false, bust: false })).toThrow(/duplicate/i)
    expect(() =>
      scoreHand({ numbers: [0, 1, 2, 3, 4, 5, 6, 7], modifiers: [], double: false, bust: false }),
    ).toThrow(/7 number/)
    expect(() => scoreHand({ numbers: [4], modifiers: [4, 4], double: false, bust: false })).toThrow(/one of each/i)
    expect(() => scoreHand({ numbers: [13], modifiers: [], double: false, bust: false })).toThrow(/0 through 12/)
  })

  it('still zeros a bust when the cards themselves would be illegal', () => {
    expect(scoreHand({ numbers: [8, 8], modifiers: [3], double: false, bust: true }).total).toBe(0)
  })
})
