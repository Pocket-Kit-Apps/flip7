/**
 * Flip 7: With a Vengeance scoring.
 *
 * Ruleset Edition 1 (The Op / USAopoly, 2026), page 6:
 * 1. Add the number cards.
 * 2. If ÷2 is in the line, divide that sum by 2 and round down.
 * 3. Subtract −2/−4/−6/−8/−10. In the standard game the result cannot go below 0.
 * 4. If the line is a Flip 7, add 15.
 * The Zero scores 0 for the round unless that same line is a Flip 7.
 * A duplicate number busts and scores 0. Modifiers are not numbers.
 *
 * Sources:
 * - Ruleset Edition 1, file 26_FLIP_7_VENGEANCE_RULES_C (publisher text)
 * - https://theop.games/pages/flip-7-wav-faqs
 */

import type { PlayerDraft, RoundEntry } from './types'

export const VENGEANCE_NUMBERS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13] as const
export const VENGEANCE_PENALTIES = [2, 4, 6, 8, 10] as const
export const FLIP7_BONUS = 15

export type VengeanceHand = {
  numbers: number[]
  modifiers: number[]
  halve: boolean
  bust: boolean
  /** Brutal Flip 7 can give the 15 away instead of scoring it. */
  waiveBonus: boolean
  brutal: boolean
}

export type VengeanceScore = {
  numberSum: number
  afterHalve: number
  modifierSum: number
  afterModifiers: number
  flip7: boolean
  bonus: number
  total: number
  bust: boolean
  zeroed: boolean
}

const PENALTY_SET = new Set<number>(VENGEANCE_PENALTIES)

export function vengeanceError(hand: VengeanceHand): string | null {
  if (hand.numbers.length > 7) return 'A line stops at 7 number cards.'
  const counts = new Map<number, number>()
  for (const value of hand.numbers) {
    if (!Number.isInteger(value) || value < 0 || value > 13) return 'Number cards are 0 through 13.'
    counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  for (const [value, count] of counts) {
    if (value === 13 && count > 2) return 'A third 13 busts the round.'
    if (value !== 13 && count > 1) return 'A duplicate number busts the round.'
  }
  const seen = new Set<number>()
  for (const value of hand.modifiers) {
    if (!PENALTY_SET.has(value)) return 'Penalty cards are −2, −4, −6, −8, and −10.'
    if (seen.has(value)) return 'There is only one of each penalty card.'
    seen.add(value)
  }
  return null
}

export function scoreVengeance(hand: VengeanceHand): VengeanceScore {
  if (hand.bust) {
    return {
      numberSum: 0,
      afterHalve: 0,
      modifierSum: 0,
      afterModifiers: 0,
      flip7: false,
      bonus: 0,
      total: 0,
      bust: true,
      zeroed: false,
    }
  }
  const error = vengeanceError(hand)
  if (error) throw new Error(error)
  const numberSum = hand.numbers.reduce((sum, value) => sum + value, 0)
  const flip7 = hand.numbers.length === 7
  const afterHalve = hand.halve ? Math.floor(numberSum / 2) : numberSum
  const modifierSum = hand.modifiers.reduce((sum, value) => sum + value, 0)
  const raw = afterHalve - modifierSum
  const afterModifiers = hand.brutal ? raw : Math.max(0, raw)
  const zeroed = hand.numbers.includes(0) && !flip7
  const bonus = flip7 && !hand.waiveBonus ? FLIP7_BONUS : 0
  const total = zeroed ? 0 : afterModifiers + bonus
  return {
    numberSum,
    afterHalve,
    modifierSum,
    afterModifiers,
    flip7,
    bonus,
    total,
    bust: false,
    zeroed,
  }
}

export function vengeanceFormula(hand: VengeanceHand, score = scoreVengeance(hand)): string {
  if (score.bust) return 'Bust · 0'
  if (score.zeroed) return 'The Zero · 0'
  const shown = hand.numbers.length > 0 ? hand.numbers.join('+') : '0'
  const parts = [`${shown} = ${score.numberSum}`]
  if (hand.halve) parts.push(`÷2 = ${score.afterHalve}`)
  if (score.modifierSum > 0) parts.push(`−${score.modifierSum}`)
  if (score.bonus > 0) parts.push(`+${score.bonus}`)
  if (hand.waiveBonus && score.flip7) parts.push('15 given away')
  return `${parts.join(' · ')} · ${score.total}`
}

/** Brutal Flip 7 may subtract 15 from another player's round score. */
export function settlePenalties(entries: RoundEntry[], brutal: boolean): RoundEntry[] {
  if (!brutal) return entries.map((entry) => ({ ...entry, flip7PenaltyTargetId: null }))
  const next = entries.map((entry) => ({ ...entry }))
  for (const entry of entries) {
    const targetId = entry.flip7PenaltyTargetId
    if (!entry.flip7 || !targetId || targetId === entry.playerId) continue
    const target = next.find((item) => item.playerId === targetId)
    if (target) target.score -= FLIP7_BONUS
  }
  return next
}

export type LinePiece =
  | { kind: 'number'; index: number }
  | { kind: 'modifier'; value: number }
  | { kind: 'halve' }

type Carried =
  | { kind: 'number'; value: number; unlucky: boolean }
  | { kind: 'modifier'; value: number }
  | { kind: 'halve' }

export function applyUnlucky7(draft: PlayerDraft): PlayerDraft {
  return {
    ...draft,
    mode: 'cards',
    numbers: [7],
    modifiers: [],
    double: false,
    halve: false,
    unlucky7: true,
    lucky13: false,
    bust: false,
    committed: false,
    flip7PenaltyTargetId: null,
  }
}

function busted(draft: PlayerDraft): PlayerDraft {
  return {
    ...draft,
    mode: 'cards',
    numbers: [],
    modifiers: [],
    double: false,
    halve: false,
    unlucky7: false,
    lucky13: false,
    bust: true,
    committed: false,
    flip7PenaltyTargetId: null,
  }
}

function syncLucky(draft: PlayerDraft): PlayerDraft {
  const thirteens = draft.numbers.filter((value) => value === 13).length
  return { ...draft, lucky13: thirteens > 1 }
}

export function receiveCard(draft: PlayerDraft, card: Carried): PlayerDraft {
  if (draft.bust) return draft
  if (card.kind === 'halve') return { ...draft, halve: true, bust: false, committed: false }
  if (card.kind === 'modifier') {
    if (draft.modifiers.includes(card.value)) return draft
    return { ...draft, modifiers: [...draft.modifiers, card.value], bust: false, committed: false }
  }
  if (card.unlucky) return applyUnlucky7(draft)
  if (draft.numbers.includes(card.value)) {
    if (card.value === 13 && draft.numbers.filter((value) => value === 13).length === 1) {
      return syncLucky({ ...draft, numbers: [...draft.numbers, 13], bust: false, committed: false })
    }
    return busted(draft)
  }
  if (draft.numbers.length >= 7) return draft
  return syncLucky({ ...draft, numbers: [...draft.numbers, card.value], bust: false, committed: false })
}

export function takeCard(draft: PlayerDraft, piece: LinePiece): { draft: PlayerDraft; card: Carried } | { error: string } {
  if (piece.kind === 'halve') {
    if (!draft.halve) return { error: 'No ÷2 on that line.' }
    return { draft: { ...draft, halve: false, committed: false }, card: { kind: 'halve' } }
  }
  if (piece.kind === 'modifier') {
    if (!draft.modifiers.includes(piece.value)) return { error: 'That penalty is not on the line.' }
    return {
      draft: { ...draft, modifiers: draft.modifiers.filter((value) => value !== piece.value), committed: false },
      card: { kind: 'modifier', value: piece.value },
    }
  }
  const value = draft.numbers[piece.index]
  if (value === undefined) return { error: 'That card is not on the line.' }
  const unlucky = value === 7 && draft.unlucky7 === true
  const numbers = draft.numbers.filter((_, index) => index !== piece.index)
  return {
    draft: syncLucky({ ...draft, numbers, unlucky7: unlucky ? false : draft.unlucky7, committed: false }),
    card: { kind: 'number', value, unlucky },
  }
}

export function stealCard(
  thief: PlayerDraft,
  victim: PlayerDraft,
  piece: LinePiece,
): { thief: PlayerDraft; victim: PlayerDraft } | { error: string } {
  const taken = takeCard(victim, piece)
  if ('error' in taken) return taken
  return { thief: receiveCard(thief, taken.card), victim: taken.draft }
}

export function swapCards(
  left: PlayerDraft,
  leftPiece: LinePiece,
  right: PlayerDraft,
  rightPiece: LinePiece,
): { left: PlayerDraft; right: PlayerDraft } | { error: string } {
  const fromLeft = takeCard(left, leftPiece)
  if ('error' in fromLeft) return fromLeft
  const fromRight = takeCard(right, rightPiece)
  if ('error' in fromRight) return fromRight
  return {
    left: receiveCard(fromLeft.draft, fromRight.card),
    right: receiveCard(fromRight.draft, fromLeft.card),
  }
}

export function discardCard(draft: PlayerDraft, piece: LinePiece): PlayerDraft | { error: string } {
  const taken = takeCard(draft, piece)
  if ('error' in taken) return taken
  return taken.draft
}
