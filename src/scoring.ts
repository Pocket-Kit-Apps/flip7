/**
 * Flip 7 round scoring.
 *
 * Order of operations, checked against The Op's Flip 7 FAQ and ruleset 3.1:
 * 1. Add the number cards (0–12).
 * 2. If the ×2 modifier is in the line, double that number sum only.
 * 3. Add +2 / +4 / +6 / +8 / +10.
 * 4. If the line has 7 different number cards, add 15.
 * A duplicate number busts the round: the score is 0, including modifiers.
 * Action cards (Freeze, Flip Three, Second Chance) are not scored here.
 *
 * Sources:
 * - https://theop.games/pages/flip-7-faqs
 * - https://cdn.svc.asmodee.net/production-asmodeeca/uploads/2025/12/FLIP_7-RULES.pdf
 */

export const NUMBER_VALUES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const
export const PLUS_MODIFIERS = [2, 4, 6, 8, 10] as const
export const FLIP7_BONUS = 15
export const DEFAULT_TARGET = 200
export const MIN_TARGET = 1
export const MAX_TARGET = 5000
export const MIN_PLAYERS = 2
export const MAX_PLAYERS = 18
export const MAX_NAME = 20
export const MAX_QUICK_SCORE = 999

export type NumberValue = (typeof NUMBER_VALUES)[number]
export type PlusModifier = (typeof PLUS_MODIFIERS)[number]

export type Hand = {
  numbers: number[]
  modifiers: number[]
  double: boolean
  bust: boolean
}

export type ScoreBreakdown = {
  numberSum: number
  afterDouble: number
  modifierSum: number
  flip7: boolean
  bonus: number
  total: number
  bust: boolean
}

const NUMBER_SET = new Set<number>(NUMBER_VALUES)
const PLUS_SET = new Set<number>(PLUS_MODIFIERS)

export function isNumberValue(value: number): value is NumberValue {
  return NUMBER_SET.has(value)
}

export function isPlusModifier(value: number): value is PlusModifier {
  return PLUS_SET.has(value)
}

export function clampTarget(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_TARGET
  return Math.min(MAX_TARGET, Math.max(MIN_TARGET, Math.round(value)))
}

/** Why a non-bust hand cannot be scored, or null when it is legal. */
export function handError(hand: Hand): string | null {
  if (hand.numbers.length > 7) return 'A line stops at 7 number cards.'
  const seenNumbers = new Set<number>()
  for (const value of hand.numbers) {
    if (!isNumberValue(value)) return 'Number cards are 0 through 12.'
    if (seenNumbers.has(value)) return 'A duplicate number busts the round.'
    seenNumbers.add(value)
  }
  const seenModifiers = new Set<number>()
  for (const value of hand.modifiers) {
    if (!isPlusModifier(value)) return 'Plus cards are +2, +4, +6, +8, and +10.'
    if (seenModifiers.has(value)) return 'There is only one of each plus card.'
    seenModifiers.add(value)
  }
  return null
}

export function scoreHand(hand: Hand): ScoreBreakdown {
  if (hand.bust) {
    return {
      numberSum: 0,
      afterDouble: 0,
      modifierSum: 0,
      flip7: false,
      bonus: 0,
      total: 0,
      bust: true,
    }
  }
  const error = handError(hand)
  if (error) throw new Error(error)
  const numberSum = hand.numbers.reduce((sum, value) => sum + value, 0)
  const afterDouble = hand.double ? numberSum * 2 : numberSum
  const modifierSum = hand.modifiers.reduce((sum, value) => sum + value, 0)
  const flip7 = hand.numbers.length === 7
  const bonus = flip7 ? FLIP7_BONUS : 0
  return {
    numberSum,
    afterDouble,
    modifierSum,
    flip7,
    bonus,
    total: afterDouble + modifierSum + bonus,
    bust: false,
  }
}

/** Compact arithmetic line for the round screen. */
export function formula(hand: Hand, score = scoreHand(hand)): string {
  if (score.bust) return 'Bust · 0'
  const shown = hand.numbers.length > 0 ? hand.numbers.join('+') : '0'
  const parts = [`${shown} = ${score.numberSum}`]
  if (hand.double) parts.push(`×2 = ${score.afterDouble}`)
  if (score.modifierSum > 0) parts.push(`+${score.modifierSum}`)
  if (score.flip7) parts.push(`+${score.bonus}`)
  return `${parts.join(' · ')} · ${score.total}`
}
