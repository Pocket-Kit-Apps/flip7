import { describe, expect, it } from 'vitest'
import {
  bustDraft,
  commitRound,
  computeStats,
  createGame,
  dealerForRound,
  defaultSettings,
  draftFromEntry,
  entryFromDraft,
  evaluate,
  freshPlayerDraft,
  rememberNames,
  replaceEntry,
  standings,
  undoLastRound,
  validateBackup,
  withResult,
} from '../src/game'
import type { Game, Player, PlayerDraft, RoundEntry } from '../src/types'

const players: Player[] = [
  { id: 'mina', name: 'Mina' },
  { id: 'jules', name: 'Jules' },
  { id: 'sam', name: 'Sam' },
]

function table(target = 200): Game {
  return createGame({
    players,
    target,
    startingDealerId: 'mina',
    now: 1_000,
    id: 'game-1',
  })
}

function cards(numbers: number[], modifiers: number[] = [], double = false): PlayerDraft {
  return {
    mode: 'cards',
    numbers,
    modifiers,
    double,
    quickScore: '',
    quickFlip7: false,
    bust: false,
    committed: true,
  }
}

function quick(playerIdScore: number, flip7 = false): PlayerDraft {
  return {
    mode: 'quick',
    numbers: [],
    modifiers: [],
    double: false,
    quickScore: String(playerIdScore),
    quickFlip7: flip7,
    bust: false,
    committed: true,
  }
}

function fill(game: Game, drafts: Record<string, PlayerDraft>): Game {
  return { ...game, draft: { ...game.draft, ...drafts } }
}

describe('round entry', () => {
  it('builds the rulebook 32 and the Flip 7 95 from the card picker', () => {
    const sam = entryFromDraft('sam', cards([11, 5, 12], [4]))
    expect(sam).toMatchObject({ score: 32, flip7: false, bust: false, input: 'cards' })
    const clara = entryFromDraft('mina', cards([0, 1, 3, 5, 7, 9, 12], [6], true))
    expect(clara).toMatchObject({ score: 95, flip7: true, double: true })
  })

  it('keeps a typed total as-is and does not add another 15 for the Flip 7 flag', () => {
    const entry = entryFromDraft('mina', quick(80, true))
    expect(entry).toMatchObject({ score: 80, flip7: true, input: 'quick', bust: false })
  })

  it('records a one-tap bust as 0 and restores it as a bust draft', () => {
    const entry = entryFromDraft('jules', bustDraft())
    expect(entry).toMatchObject({ score: 0, bust: true, flip7: false, input: 'bust' })
    if ('error' in entry) throw new Error(entry.error)
    expect(draftFromEntry(entry).bust).toBe(true)
  })

  it('refuses an empty line and a blank quick total', () => {
    expect(entryFromDraft('mina', freshPlayerDraft())).toEqual({
      error: 'Add cards, type a total, or tap Bust.',
    })
    const blank = freshPlayerDraft()
    blank.mode = 'quick'
    blank.committed = true
    expect(entryFromDraft('mina', blank)).toEqual({ error: 'Enter a whole number from 0 to 999.' })
  })

  it('allows a stay on ×2 alone', () => {
    const draft = cards([], [], true)
    expect(entryFromDraft('mina', draft)).toMatchObject({ score: 0, bust: false, double: true })
  })
})

describe('the table', () => {
  it('rotates the dealer to the left and wraps', () => {
    const game = table()
    expect(dealerForRound(game, 0).id).toBe('mina')
    expect(dealerForRound(game, 1).id).toBe('jules')
    expect(dealerForRound(game, 2).id).toBe('sam')
    expect(dealerForRound(game, 3).id).toBe('mina')
  })

  it('stores the dealer and the round scores when the round locks in', () => {
    const game = fill(table(), {
      mina: cards([11, 5, 12], [4]),
      jules: bustDraft(),
      sam: cards([0, 1, 3, 5, 7, 9, 12], [6], true),
    })
    const locked = commitRound(game, 2_000)
    if ('error' in locked) throw new Error(locked.error)
    expect(locked.game.rounds).toHaveLength(1)
    expect(locked.game.rounds[0].dealerId).toBe('mina')
    const byPlayer = Object.fromEntries(locked.game.rounds[0].entries.map((entry) => [entry.playerId, entry]))
    expect(byPlayer.mina.score).toBe(32)
    expect(byPlayer.jules).toMatchObject({ score: 0, bust: true })
    expect(byPlayer.sam).toMatchObject({ score: 95, flip7: true })
    expect(locked.game.draft.mina.committed).toBe(false)
    expect(evaluate(locked.game).phase).toBe('playing')
  })

  it('does not lock a round while someone is missing', () => {
    const game = fill(table(), { mina: cards([4]) })
    expect(commitRound(game)).toEqual({ error: 'Still need a score for Jules.' })
  })

  it('ends at the target only for a single leader, including an exact 200', () => {
    let game = table(200)
    game = play(game, { mina: 199, jules: 40, sam: 10 })
    expect(evaluate(game).phase).toBe('playing')
    game = play(game, { mina: 1, jules: 0, sam: 0 })
    const exact = evaluate(game)
    expect(exact.phase).toBe('complete')
    expect(exact.leaderIds).toEqual(['mina'])
    expect(exact.max).toBe(200)
    expect(withResult(game).status).toBe('complete')
  })

  it('keeps playing when the leaders are tied at or above the target', () => {
    let game = table(200)
    game = play(game, { mina: 200, jules: 200, sam: 50 })
    expect(evaluate(game).phase).toBe('tiebreak')
    expect(withResult(game).status).toBe('active')
    game = play(game, { mina: 10, jules: 25, sam: 0 })
    const evaluation = evaluate(game)
    expect(evaluation.phase).toBe('complete')
    expect(evaluation.totals.get('jules')).toBe(225)
    expect(evaluation.leaderIds).toEqual(['jules'])
  })

  it('gives the win to the higher total when several players pass the target', () => {
    let game = table(200)
    game = play(game, { mina: 180, jules: 190, sam: 40 })
    game = play(game, { mina: 70, jules: 30, sam: 5 })
    const evaluation = evaluate(game)
    expect(evaluation.phase).toBe('complete')
    expect(evaluation.totals.get('mina')).toBe(250)
    expect(evaluation.totals.get('jules')).toBe(220)
    expect(evaluation.leaderIds).toEqual(['mina'])
  })

  it('ranks ties densely and measures the gap to the target', () => {
    const game = play(table(200), { mina: 80, jules: 80, sam: 20 })
    const rows = standings(game)
    expect(rows.map((row) => [row.player.name, row.rank, row.gap, row.leading])).toEqual([
      ['Mina', 1, 120, true],
      ['Jules', 1, 120, true],
      ['Sam', 2, 180, false],
    ])
  })

  it('undoes the last round and reopens a finished game', () => {
    let game = play(table(50), { mina: 30, jules: 10, sam: 0 })
    game = play(game, { mina: 25, jules: 5, sam: 0 })
    expect(withResult(game).status).toBe('complete')
    const undone = undoLastRound(withResult(game), 9_000)
    if ('error' in undone) throw new Error(undone.error)
    expect(undone.rounds).toHaveLength(1)
    expect(undone.status).toBe('active')
    expect(evaluate(undone).max).toBe(30)
  })

  it('edits a past entry and can change the winner or reopen the game', () => {
    let game = withResult(play(table(50), { mina: 60, jules: 55, sam: 10 }))
    expect(game.winnerIds).toEqual(['mina'])
    const replacement: RoundEntry = {
      playerId: 'mina',
      score: 0,
      bust: true,
      flip7: false,
      numbers: [],
      modifiers: [],
      double: false,
      input: 'bust',
    }
    const edited = replaceEntry(game, game.rounds[0].id, replacement, 8_000)
    if ('error' in edited) throw new Error(edited.error)
    expect(edited.status).toBe('complete')
    expect(edited.winnerIds).toEqual(['jules'])
    expect(evaluate(edited).totals.get('mina')).toBe(0)

    const under = withResult(play(table(50), { mina: 60, jules: 40, sam: 10 }))
    const reopened = replaceEntry(under, under.rounds[0].id, replacement)
    if ('error' in reopened) throw new Error(reopened.error)
    expect(reopened.status).toBe('active')
    expect(reopened.winnerIds).toEqual([])
  })
})

describe('history', () => {
  it('counts wins, the highest round, Flip 7s, and bust rate by name', () => {
    const first = withResult(play(table(30), { mina: 40, jules: 10, sam: 0 }))
    const second = withResult(
      play(
        createGame({
          players: [
            { id: 'm2', name: 'mina' },
            { id: 'j2', name: 'Jules' },
          ],
          target: 30,
          startingDealerId: 'm2',
          id: 'game-2',
        }),
        { m2: 10, j2: 35 },
      ),
    )
    const flip = entryFromDraft('sam', cards([0, 1, 2, 3, 4, 5, 6]))
    if ('error' in flip) throw new Error(flip.error)
    first.rounds[0].entries = first.rounds[0].entries.map((entry) => (entry.playerId === 'sam' ? { ...flip, playerId: 'sam' } : entry))
    const stats = computeStats([first, second])
    const mina = stats.find((row) => row.name === 'Mina')
    const jules = stats.find((row) => row.name === 'Jules')
    const sam = stats.find((row) => row.name === 'Sam')
    expect(mina).toMatchObject({ wins: 1, games: 2, highestRound: 40 })
    expect(jules).toMatchObject({ wins: 1, games: 2 })
    expect(sam).toMatchObject({ wins: 0, games: 1, flip7s: 1, busts: 0, rounds: 1, bustRate: 0 })
    const busty = computeStats([
      play(table(20), { mina: 0, jules: 0, sam: 25 }, { mina: 'bust', jules: 'bust', sam: 'quick' }),
    ])
    expect(busty.find((row) => row.name === 'Mina')).toMatchObject({ busts: 1, rounds: 1, bustRate: 1 })
  })

  it('remembers names without duplicates and keeps the newest spelling first', () => {
    const settings = rememberNames(defaultSettings(), ['Mina', 'Jules'])
    const next = rememberNames(settings, ['Sam', 'mina'])
    expect(next.recentNames.slice(0, 3)).toEqual(['Sam', 'mina', 'Jules'])
  })

  it('rejects a backup that is not version 1 and repairs a bust that claims points', () => {
    expect(validateBackup({ version: 2, games: [] }).ok).toBe(false)
    expect(validateBackup({ games: [] }).ok).toBe(false)
    const game = play(table(200), { mina: 10, jules: 0, sam: 4 })
    const raw = structuredClone(game)
    const jules = raw.rounds[0].entries.find((entry) => entry.playerId === 'jules')
    if (!jules) throw new Error('missing jules')
    jules.bust = true
    jules.score = 40
    jules.flip7 = true
    const result = validateBackup({
      version: 1,
      exportedAt: '2026-11-28T00:00:00.000Z',
      games: [raw],
      settings: { recentNames: ['Mina'], keepAwake: false, lastTarget: 150 },
    })
    if (!result.ok) throw new Error(result.error)
    const repaired = result.backup.games[0].rounds[0].entries.find((entry) => entry.playerId === 'jules')
    expect(repaired).toMatchObject({ score: 0, bust: true, flip7: false })
    expect(result.backup.settings).toMatchObject({ keepAwake: false, lastTarget: 150, recentNames: ['Mina'] })
  })
})

function play(
  game: Game,
  scores: Record<string, number>,
  modes: Record<string, 'quick' | 'bust'> = {},
): Game {
  const drafts: Record<string, PlayerDraft> = {}
  for (const player of game.players) {
    drafts[player.id] = modes[player.id] === 'bust' ? bustDraft() : quick(scores[player.id] ?? 0)
  }
  const locked = commitRound(fill(game, drafts), game.rounds.length + 10)
  if ('error' in locked) throw new Error(locked.error)
  return locked.game
}
