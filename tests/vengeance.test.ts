import { describe, expect, it } from 'vitest'
import { createGame, entryFromDraft, parseGame } from '../src/game'
import type { PlayerDraft } from '../src/types'
import {
  applyUnlucky7,
  discardCard,
  scoreVengeance,
  settlePenalties,
  stealCard,
  swapCards,
  vengeanceFormula,
} from '../src/vengeance'

const base = {
  modifiers: [] as number[],
  halve: false,
  bust: false,
  waiveBonus: false,
  brutal: false,
}

function cards(numbers: number[], extra: Partial<PlayerDraft> = {}): PlayerDraft {
  return {
    mode: 'cards',
    numbers,
    modifiers: [],
    double: false,
    quickScore: '',
    quickFlip7: false,
    bust: false,
    committed: true,
    halve: false,
    ...extra,
  }
}

describe('With a Vengeance scoring', () => {
  it('scores the rulebook line 48, ÷2, −4, and Flip 7 as 35', () => {
    const numbers = [13, 12, 9, 6, 4, 3, 1]
    expect(numbers.reduce((sum, value) => sum + value, 0)).toBe(48)
    const hand = { ...base, numbers, halve: true, modifiers: [4] }
    const score = scoreVengeance(hand)
    expect(score).toMatchObject({
      numberSum: 48,
      afterHalve: 24,
      afterModifiers: 20,
      flip7: true,
      bonus: 15,
      total: 35,
    })
    expect(vengeanceFormula(hand)).toBe('13+12+9+6+4+3+1 = 48 · ÷2 = 24 · −4 · +15 · 35')
  })

  it('scores 62 with ÷2 and −4 as 27', () => {
    const score = scoreVengeance({ ...base, numbers: [13, 12, 11, 10, 9, 7], halve: true, modifiers: [4] })
    expect(score.numberSum).toBe(62)
    expect(score.afterHalve).toBe(31)
    expect(score.total).toBe(27)
    expect(score.flip7).toBe(false)
  })

  it('scores a 65-point Flip 7 as 80', () => {
    const numbers = [13, 12, 11, 10, 9, 8, 2]
    expect(numbers.reduce((sum, value) => sum + value, 0)).toBe(65)
    expect(scoreVengeance({ ...base, numbers }).total).toBe(80)
  })

  it('subtracts −8 from 42 and ÷2 then −6 from 49', () => {
    expect(scoreVengeance({ ...base, numbers: [13, 12, 10, 7], modifiers: [8] }).total).toBe(34)
    const halved = scoreVengeance({ ...base, numbers: [13, 12, 11, 10, 3], halve: true, modifiers: [6] })
    expect(halved.numberSum).toBe(49)
    expect(halved.afterHalve).toBe(24)
    expect(halved.total).toBe(18)
  })

  it('rounds ÷2 down and floors a standard score at 0', () => {
    expect(scoreVengeance({ ...base, numbers: [8, 7], halve: true }).afterHalve).toBe(7)
    expect(scoreVengeance({ ...base, numbers: [5], modifiers: [10] }).total).toBe(0)
    expect(scoreVengeance({ ...base, numbers: [5], modifiers: [10], brutal: true }).total).toBe(-5)
  })

  it('lets The Zero wipe a round unless the line is a Flip 7', () => {
    expect(scoreVengeance({ ...base, numbers: [0, 13, 12], modifiers: [2] })).toMatchObject({ total: 0, zeroed: true })
    const flip = scoreVengeance({ ...base, numbers: [0, 1, 2, 3, 4, 5, 6] })
    expect(flip.flip7).toBe(true)
    expect(flip.zeroed).toBe(false)
    expect(flip.total).toBe(36)
  })

  it('counts both 13s toward Flip 7 and rejects a third', () => {
    const pair = scoreVengeance({ ...base, numbers: [1, 2, 3, 4, 5, 13, 13] })
    expect(pair.flip7).toBe(true)
    expect(pair.numberSum).toBe(41)
    expect(pair.total).toBe(56)
    expect(() => scoreVengeance({ ...base, numbers: [13, 13, 13] })).toThrow(/third 13/i)
  })

  it('does not let a penalty card count toward Flip 7, and a bust scores 0', () => {
    const six = scoreVengeance({ ...base, numbers: [1, 2, 3, 4, 5, 6], modifiers: [10] })
    expect(six.flip7).toBe(false)
    expect(six.total).toBe(11)
    expect(
      scoreVengeance({ ...base, numbers: [13, 12, 9, 6, 4, 3, 1], halve: true, modifiers: [4], bust: true }).total,
    ).toBe(0)
  })

  it('gives the Flip 7 bonus away in Brutal mode', () => {
    const numbers = [13, 12, 9, 6, 4, 3, 1]
    const score = scoreVengeance({ ...base, numbers, halve: true, modifiers: [4], waiveBonus: true, brutal: true })
    expect(score.total).toBe(20)
    expect(score.bonus).toBe(0)
    const settled = settlePenalties(
      [
        {
          playerId: 'mina',
          score: 20,
          bust: false,
          flip7: true,
          numbers,
          modifiers: [4],
          double: false,
          input: 'cards',
          halve: true,
          flip7PenaltyTargetId: 'jules',
        },
        {
          playerId: 'jules',
          score: 40,
          bust: false,
          flip7: false,
          numbers: [40],
          modifiers: [],
          double: false,
          input: 'quick',
        },
      ],
      true,
    )
    expect(settled.find((entry) => entry.playerId === 'jules')?.score).toBe(25)
    expect(settled.find((entry) => entry.playerId === 'mina')?.score).toBe(20)
  })
})

describe('take-that lines', () => {
  it('busts a steal that duplicates a number, and keeps a second 13', () => {
    const busted = stealCard(cards([10, 4]), cards([10, 2]), { kind: 'number', index: 0 })
    if ('error' in busted) throw new Error(busted.error)
    expect(busted.thief.bust).toBe(true)
    expect(busted.victim.numbers).toEqual([2])

    const lucky = stealCard(cards([13, 1]), cards([13]), { kind: 'number', index: 0 })
    if ('error' in lucky) throw new Error(lucky.error)
    expect(lucky.thief.bust).toBe(false)
    expect(lucky.thief.numbers).toEqual([13, 1, 13])
    expect(lucky.thief.lucky13).toBe(true)
  })

  it('swaps a penalty onto the other line and discards ÷2', () => {
    const swapped = swapCards(cards([8], { modifiers: [6] }), { kind: 'modifier', value: 6 }, cards([12, 3]), {
      kind: 'number',
      index: 0,
    })
    if ('error' in swapped) throw new Error(swapped.error)
    expect(swapped.left.numbers).toEqual([8, 12])
    expect(swapped.left.modifiers).toEqual([])
    expect(swapped.right.numbers).toEqual([3])
    expect(swapped.right.modifiers).toEqual([6])

    const dropped = discardCard(cards([9], { halve: true }), { kind: 'halve' })
    if ('error' in dropped) throw new Error(dropped.error)
    expect(dropped.halve).toBe(false)
    expect(dropped.numbers).toEqual([9])
  })

  it('resolves Unlucky 7 by keeping only the 7', () => {
    const next = applyUnlucky7(cards([11, 7, 2], { modifiers: [4], halve: true }))
    expect(next).toMatchObject({ numbers: [7], modifiers: [], halve: false, unlucky7: true, bust: false })
  })

  it('builds a Vengeance entry without changing a Classic typed total', () => {
    const vengeance = entryFromDraft('mina', cards([13, 12, 9, 6, 4, 3, 1], { halve: true, modifiers: [4] }), {
      mode: 'vengeance',
    })
    expect(vengeance).toMatchObject({ score: 35, flip7: true, halve: true })
    const classic = entryFromDraft('mina', {
      mode: 'quick',
      numbers: [],
      modifiers: [],
      double: false,
      quickScore: '32',
      quickFlip7: false,
      bust: false,
      committed: true,
    })
    expect(classic).toMatchObject({ score: 32, input: 'quick' })
  })
})

describe('saved Classic games', () => {
  it('reads a game saved before modes existed as Classic', () => {
    const game = createGame({
      players: [
        { id: 'mina', name: 'Mina' },
        { id: 'jules', name: 'Jules' },
      ],
      target: 200,
      startingDealerId: 'mina',
      id: 'old',
    })
    const raw = JSON.parse(JSON.stringify(game)) as Record<string, unknown>
    delete raw.mode
    delete raw.brutal
    const loaded = parseGame(raw)
    expect(loaded?.mode).toBe('classic')
    expect(loaded?.players.map((player) => player.name)).toEqual(['Mina', 'Jules'])
    expect(loaded?.target).toBe(200)
  })
})
