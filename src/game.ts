import { uid } from './ids'
import {
  DEFAULT_TARGET,
  FLIP7_BONUS,
  MAX_NAME,
  MAX_PLAYERS,
  MAX_QUICK_SCORE,
  MIN_PLAYERS,
  clampTarget,
  handError,
  isNumberValue,
  isPlusModifier,
  scoreHand,
} from './scoring'
import type { Backup, Game, GameMode, Player, PlayerDraft, Round, RoundEntry, Settings } from './types'
import { scoreVengeance, settlePenalties, vengeanceError } from './vengeance'

export type Phase = 'playing' | 'tiebreak' | 'complete'

export type Evaluation = {
  phase: Phase
  totals: Map<string, number>
  leaderIds: string[]
  max: number
}

export type Standing = {
  player: Player
  total: number
  rank: number
  gap: number
  leading: boolean
  seat: number
}

export type PlayerStat = {
  name: string
  wins: number
  games: number
  highestRound: number
  flip7s: number
  busts: number
  rounds: number
  bustRate: number
}

export function defaultSettings(): Settings {
  return {
    recentNames: [],
    keepAwake: true,
    lastTarget: DEFAULT_TARGET,
  }
}

export function freshPlayerDraft(): PlayerDraft {
  return {
    mode: 'cards',
    numbers: [],
    modifiers: [],
    double: false,
    quickScore: '',
    quickFlip7: false,
    bust: false,
    committed: false,
  }
}

export function freshDraft(players: Player[]): Record<string, PlayerDraft> {
  const draft: Record<string, PlayerDraft> = {}
  for (const player of players) draft[player.id] = freshPlayerDraft()
  return draft
}

export function bustDraft(): PlayerDraft {
  return {
    mode: 'cards',
    numbers: [],
    modifiers: [],
    double: false,
    quickScore: '',
    quickFlip7: false,
    bust: true,
    committed: true,
  }
}

export function copyDraft(draft: PlayerDraft): PlayerDraft {
  return {
    ...draft,
    numbers: [...draft.numbers],
    modifiers: [...draft.modifiers],
  }
}

export function createGame(input: {
  players: Player[]
  target: number
  startingDealerId: string
  now?: number
  id?: string
  mode?: GameMode
  brutal?: boolean
}): Game {
  const now = input.now ?? Date.now()
  const players = input.players.map((player) => ({ id: player.id, name: player.name.trim() }))
  if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) {
    throw new Error(`Seat ${MIN_PLAYERS} to ${MAX_PLAYERS} players.`)
  }
  const seen = new Set<string>()
  for (const player of players) {
    if (!player.name || player.name.length > MAX_NAME) {
      throw new Error(`Names need 1 to ${MAX_NAME} characters.`)
    }
    const key = player.name.toLocaleLowerCase()
    if (seen.has(key)) throw new Error(`${player.name} is already at the table.`)
    seen.add(key)
  }
  if (!players.some((player) => player.id === input.startingDealerId)) {
    throw new Error('Pick the first dealer from the table.')
  }
  const mode: GameMode = input.mode === 'vengeance' ? 'vengeance' : 'classic'
  return {
    id: input.id ?? uid(),
    players,
    target: clampTarget(input.target),
    startingDealerId: input.startingDealerId,
    rounds: [],
    draft: freshDraft(players),
    status: 'active',
    winnerIds: [],
    createdAt: now,
    updatedAt: now,
    mode,
    brutal: mode === 'vengeance' && input.brutal === true,
  }
}

export function dealerForRound(game: Game, roundIndex: number): Player {
  const start = Math.max(
    0,
    game.players.findIndex((player) => player.id === game.startingDealerId),
  )
  const index = (start + roundIndex) % game.players.length
  return game.players[index]
}

export function evaluate(game: Game): Evaluation {
  const totals = new Map<string, number>()
  for (const player of game.players) totals.set(player.id, 0)
  for (const round of game.rounds) {
    for (const entry of round.entries) {
      if (!totals.has(entry.playerId)) continue
      totals.set(entry.playerId, (totals.get(entry.playerId) ?? 0) + entry.score)
    }
  }
  let max = game.rounds.length === 0 ? 0 : Number.NEGATIVE_INFINITY
  for (const player of game.players) max = Math.max(max, totals.get(player.id) ?? 0)
  if (!Number.isFinite(max)) max = 0
  const leaderIds =
    game.rounds.length === 0
      ? []
      : game.players.filter((player) => (totals.get(player.id) ?? 0) === max).map((player) => player.id)
  if (game.rounds.length === 0 || max < game.target || leaderIds.length === 0) {
    return { phase: 'playing', totals, leaderIds, max }
  }
  if (leaderIds.length > 1) return { phase: 'tiebreak', totals, leaderIds, max }
  return { phase: 'complete', totals, leaderIds, max }
}

/** Recompute winner / in-progress from the rounds. Abandoned games stay abandoned. */
export function withResult(game: Game): Game {
  if (game.status === 'abandoned') return { ...game, winnerIds: [] }
  const evaluation = evaluate(game)
  if (evaluation.phase === 'complete') {
    return { ...game, status: 'complete', winnerIds: evaluation.leaderIds }
  }
  return { ...game, status: 'active', winnerIds: [] }
}

export function standings(game: Game): Standing[] {
  const evaluation = evaluate(game)
  const ranked = game.players
    .map((player, seat) => ({
      player,
      seat,
      total: evaluation.totals.get(player.id) ?? 0,
    }))
    .sort((a, b) => b.total - a.total || a.seat - b.seat)
  let rank = 0
  let lastTotal: number | null = null
  return ranked.map((row) => {
    if (lastTotal !== row.total) {
      rank += 1
      lastTotal = row.total
    }
    return {
      player: row.player,
      total: row.total,
      rank,
      gap: game.target - row.total,
      leading:
        evaluation.leaderIds.includes(row.player.id) &&
        evaluation.leaderIds.length > 0 &&
        evaluation.leaderIds.length < game.players.length,
      seat: row.seat,
    }
  })
}

export function entryFromDraft(
  playerId: string,
  draft: PlayerDraft,
  rules: { mode?: GameMode; brutal?: boolean } = {},
): RoundEntry | { error: string } {
  const mode: GameMode = rules.mode === 'vengeance' ? 'vengeance' : 'classic'
  const brutal = mode === 'vengeance' && rules.brutal === true
  if (draft.bust) {
    return {
      playerId,
      score: 0,
      bust: true,
      flip7: false,
      numbers: [],
      modifiers: [],
      double: false,
      input: 'bust',
      halve: false,
      unlucky7: false,
      lucky13: false,
      flip7PenaltyTargetId: null,
    }
  }
  if (draft.mode === 'quick') {
    const text = draft.quickScore.trim()
    const pattern = brutal ? /^-?\d+$/ : /^\d+$/
    if (!pattern.test(text)) {
      return { error: brutal ? 'Enter a whole number from −999 to 999.' : 'Enter a whole number from 0 to 999.' }
    }
    const score = Number(text)
    if (score > MAX_QUICK_SCORE || score < (brutal ? -MAX_QUICK_SCORE : 0)) {
      return { error: brutal ? 'Enter a whole number from −999 to 999.' : 'Enter a whole number from 0 to 999.' }
    }
    return {
      playerId,
      score,
      bust: false,
      flip7: draft.quickFlip7,
      numbers: [],
      modifiers: [],
      double: false,
      input: 'quick',
      halve: false,
      unlucky7: false,
      lucky13: false,
      flip7PenaltyTargetId: null,
    }
  }
  if (mode === 'vengeance') return vengeanceEntry(playerId, draft, brutal)
  const hand = {
    numbers: draft.numbers,
    modifiers: draft.modifiers,
    double: draft.double,
    bust: false,
  }
  const problem = handError(hand)
  if (problem) return { error: problem }
  if (hand.numbers.length === 0 && hand.modifiers.length === 0 && !hand.double) {
    return { error: 'Add cards, type a total, or tap Bust.' }
  }
  const score = scoreHand(hand)
  return {
    playerId,
    score: score.total,
    bust: false,
    flip7: score.flip7,
    numbers: [...hand.numbers],
    modifiers: [...hand.modifiers],
    double: hand.double,
    input: 'cards',
  }
}

export function draftFromEntry(entry: RoundEntry): PlayerDraft {
  if (entry.bust || entry.input === 'bust') return bustDraft()
  if (entry.input === 'quick') {
    return {
      mode: 'quick',
      numbers: [],
      modifiers: [],
      double: false,
      quickScore: String(entry.score),
      quickFlip7: entry.flip7,
      bust: false,
      committed: true,
      halve: false,
      unlucky7: false,
      lucky13: false,
      flip7PenaltyTargetId: null,
    }
  }
  return {
    mode: 'cards',
    numbers: [...entry.numbers],
    modifiers: [...entry.modifiers],
    double: entry.double,
    quickScore: '',
    quickFlip7: false,
    bust: false,
    committed: true,
    halve: entry.halve === true,
    unlucky7: entry.unlucky7 === true,
    lucky13: entry.lucky13 === true,
    flip7PenaltyTargetId: entry.flip7PenaltyTargetId ?? null,
  }
}

function vengeanceEntry(playerId: string, draft: PlayerDraft, brutal: boolean): RoundEntry | { error: string } {
  if (brutal && draft.flip7PenaltyTargetId === '') return { error: 'Pick who receives the −15.' }
  const waiveBonus = brutal && typeof draft.flip7PenaltyTargetId === 'string' && draft.flip7PenaltyTargetId.length > 0
  const hand = {
    numbers: draft.numbers,
    modifiers: draft.modifiers,
    halve: draft.halve === true,
    bust: false,
    waiveBonus,
    brutal,
  }
  const problem = vengeanceError(hand)
  if (problem) return { error: problem }
  if (draft.numbers.length === 0 && draft.modifiers.length === 0 && !draft.halve) {
    return { error: 'Add cards, type a total, or tap Bust.' }
  }
  if (waiveBonus && !draft.flip7PenaltyTargetId) return { error: 'Pick who receives the −15.' }
  const score = scoreVengeance(hand)
  return {
    playerId,
    score: score.total,
    bust: false,
    flip7: score.flip7,
    numbers: [...draft.numbers],
    modifiers: [...draft.modifiers],
    double: false,
    input: 'cards',
    halve: draft.halve === true,
    unlucky7: draft.unlucky7 === true,
    lucky13: draft.numbers.filter((value) => value === 13).length > 1,
    flip7PenaltyTargetId: score.flip7 && waiveBonus ? draft.flip7PenaltyTargetId ?? null : null,
  }
}

function rulesOf(game: Game): { mode: GameMode; brutal: boolean } {
  return { mode: game.mode === 'vengeance' ? 'vengeance' : 'classic', brutal: game.brutal === true }
}

export function commitRound(game: Game, now = Date.now()): { game: Game } | { error: string } {
  if (game.status !== 'active') return { error: 'This game is already closed.' }
  const entries: RoundEntry[] = []
  for (const player of game.players) {
    const draft = game.draft[player.id]
    if (!draft?.committed) return { error: `Still need a score for ${player.name}.` }
    const built = entryFromDraft(player.id, draft, rulesOf(game))
    if ('error' in built) return built
    entries.push(built)
  }
  const round: Round = {
    id: uid(),
    dealerId: dealerForRound(game, game.rounds.length).id,
    entries: settlePenalties(entries, game.mode === 'vengeance' && game.brutal === true),
    createdAt: now,
  }
  return {
    game: withResult({
      ...game,
      rounds: [...game.rounds, round],
      draft: freshDraft(game.players),
      updatedAt: now,
      status: 'active',
    }),
  }
}

export function replaceEntry(
  game: Game,
  roundId: string,
  entry: RoundEntry,
  now = Date.now(),
): Game | { error: string } {
  const index = game.rounds.findIndex((round) => round.id === roundId)
  if (index < 0) return { error: 'That round is no longer on the sheet.' }
  const round = game.rounds[index]
  if (!round.entries.some((existing) => existing.playerId === entry.playerId)) {
    return { error: 'That player was not in this round.' }
  }
  const replaced = round.entries.map((existing) => (existing.playerId === entry.playerId ? entry : existing))
  const entries = settlePenalties(replaced, game.mode === 'vengeance' && game.brutal === true)
  const rounds = game.rounds.map((item, itemIndex) => (itemIndex === index ? { ...item, entries } : item))
  const status = game.status === 'abandoned' ? 'abandoned' : 'active'
  return withResult({ ...game, rounds, updatedAt: now, status })
}

export function undoLastRound(game: Game, now = Date.now()): Game | { error: string } {
  if (game.rounds.length === 0) return { error: 'There is no round to undo.' }
  const status = game.status === 'abandoned' ? 'abandoned' : 'active'
  return withResult({
    ...game,
    rounds: game.rounds.slice(0, -1),
    updatedAt: now,
    status,
  })
}

export function nextUncommitted(game: Game, afterId: string): string | null {
  const start = game.players.findIndex((player) => player.id === afterId)
  const ordered = [...game.players.slice(start + 1), ...game.players.slice(0, Math.max(0, start))]
  return ordered.find((player) => !game.draft[player.id]?.committed)?.id ?? null
}

export function rememberNames(settings: Settings, names: string[]): Settings {
  const recent: string[] = []
  const seen = new Set<string>()
  for (const name of [...names, ...settings.recentNames]) {
    const trimmed = name.trim()
    const key = trimmed.toLocaleLowerCase()
    if (!trimmed || seen.has(key)) continue
    seen.add(key)
    recent.push(trimmed)
    if (recent.length >= 24) break
  }
  return { ...settings, recentNames: recent }
}

export function computeStats(games: Game[]): PlayerStat[] {
  const rows = new Map<string, PlayerStat>()
  const ensure = (name: string) => {
    const key = name.trim().toLocaleLowerCase()
    let row = rows.get(key)
    if (!row) {
      row = {
        name: name.trim(),
        wins: 0,
        games: 0,
        highestRound: 0,
        flip7s: 0,
        busts: 0,
        rounds: 0,
        bustRate: 0,
      }
      rows.set(key, row)
    }
    return row
  }
  for (const game of games) {
    const winnerKeys = new Set(
      game.status === 'complete'
        ? game.winnerIds
            .map((id) => game.players.find((player) => player.id === id)?.name.trim().toLocaleLowerCase())
            .filter((name): name is string => Boolean(name))
        : [],
    )
    const seated = new Set<string>()
    for (const player of game.players) {
      const key = player.name.trim().toLocaleLowerCase()
      if (!key || seated.has(key)) continue
      seated.add(key)
      if (game.status !== 'complete') continue
      const row = ensure(player.name)
      row.games += 1
      if (winnerKeys.has(key)) row.wins += 1
    }
    for (const round of game.rounds) {
      for (const entry of round.entries) {
        const player = game.players.find((item) => item.id === entry.playerId)
        if (!player) continue
        const row = ensure(player.name)
        row.rounds += 1
        if (entry.bust) row.busts += 1
        if (entry.flip7) row.flip7s += 1
        if (entry.score > row.highestRound) row.highestRound = entry.score
      }
    }
  }
  return [...rows.values()]
    .map((row) => ({
      ...row,
      bustRate: row.rounds === 0 ? 0 : row.busts / row.rounds,
    }))
    .sort((a, b) => b.wins - a.wins || b.flip7s - a.flip7s || a.name.localeCompare(b.name))
}

export function entryLabel(entry: RoundEntry): string {
  if (entry.bust) return 'Bust'
  return entry.flip7 ? `${entry.score}` : String(entry.score)
}

export function flip7Count(entries: RoundEntry[]): number {
  return entries.filter((entry) => entry.flip7).length
}

export { FLIP7_BONUS }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parsePlayers(value: unknown): Player[] | null {
  if (!Array.isArray(value) || value.length < MIN_PLAYERS || value.length > MAX_PLAYERS) return null
  const players: Player[] = []
  const seen = new Set<string>()
  for (const item of value) {
    if (!isRecord(item) || typeof item.id !== 'string' || typeof item.name !== 'string') return null
    const name = item.name.trim().slice(0, MAX_NAME)
    if (!item.id || !name) return null
    const key = name.toLocaleLowerCase()
    if (seen.has(key)) return null
    seen.add(key)
    players.push({ id: item.id, name })
  }
  return players
}

function parseNumbers(value: unknown[], mode: GameMode): number[] | null {
  const numbers: number[] = []
  for (const item of value) {
    if (typeof item !== 'number' || !Number.isInteger(item)) return null
    if (mode === 'vengeance') {
      if (item < 0 || item > 13) return null
      const count = numbers.filter((current) => current === item).length
      if (item === 13 ? count >= 2 : count >= 1) return null
    } else if (!isNumberValue(item) || numbers.includes(item)) {
      return null
    }
    numbers.push(item)
  }
  if (numbers.length > 7) return null
  return numbers
}

function parseEntry(value: unknown, playerIds: Set<string>, mode: GameMode, brutal: boolean): RoundEntry | null {
  if (!isRecord(value) || typeof value.playerId !== 'string' || !playerIds.has(value.playerId)) return null
  const input = value.input === 'quick' || value.input === 'bust' || value.input === 'cards' ? value.input : null
  if (!input || typeof value.bust !== 'boolean' || typeof value.double !== 'boolean') return null
  if (typeof value.flip7 !== 'boolean' || typeof value.score !== 'number' || !Number.isFinite(value.score)) return null
  if (!Array.isArray(value.numbers) || !Array.isArray(value.modifiers)) return null
  const numbers = parseNumbers(value.numbers, mode)
  if (!numbers) return null
  const modifiers: number[] = []
  for (const item of value.modifiers) {
    if (typeof item !== 'number' || !isPlusModifier(item) || modifiers.includes(item)) return null
    modifiers.push(item)
  }
  const penalty =
    typeof value.flip7PenaltyTargetId === 'string' && playerIds.has(value.flip7PenaltyTargetId)
      ? value.flip7PenaltyTargetId
      : null
  if (value.bust || input === 'bust') {
    return {
      playerId: value.playerId,
      score: 0,
      bust: true,
      flip7: false,
      numbers: [],
      modifiers: [],
      double: false,
      input: 'bust',
      halve: false,
      unlucky7: false,
      lucky13: false,
      flip7PenaltyTargetId: null,
    }
  }
  if (input === 'quick') {
    const score = Math.round(value.score)
    const floor = brutal ? -MAX_QUICK_SCORE : 0
    if (score < floor || score > MAX_QUICK_SCORE) return null
    return {
      playerId: value.playerId,
      score,
      bust: false,
      flip7: value.flip7,
      numbers: [],
      modifiers: [],
      double: false,
      input: 'quick',
      halve: false,
      unlucky7: false,
      lucky13: false,
      flip7PenaltyTargetId: null,
    }
  }
  if (mode === 'vengeance') {
    const halve = value.halve === true
    const built = vengeanceEntry(
      value.playerId,
      {
        mode: 'cards',
        numbers,
        modifiers,
        double: false,
        quickScore: '',
        quickFlip7: false,
        bust: false,
        committed: true,
        halve,
        unlucky7: value.unlucky7 === true,
        lucky13: numbers.filter((item) => item === 13).length > 1,
        flip7PenaltyTargetId: brutal ? penalty : null,
      },
      brutal,
    )
    return 'error' in built ? null : built
  }
  const hand = { numbers, modifiers, double: value.double, bust: false }
  if (handError(hand)) return null
  if (numbers.length === 0 && modifiers.length === 0 && !value.double) return null
  const scored = scoreHand(hand)
  return {
    playerId: value.playerId,
    score: scored.total,
    bust: false,
    flip7: scored.flip7,
    numbers,
    modifiers,
    double: value.double,
    input: 'cards',
  }
}

function parseDraft(value: unknown, mode: GameMode): PlayerDraft | null {
  if (!isRecord(value)) return null
  if (value.mode !== 'cards' && value.mode !== 'quick') return null
  if (typeof value.double !== 'boolean' || typeof value.bust !== 'boolean' || typeof value.committed !== 'boolean') {
    return null
  }
  if (typeof value.quickScore !== 'string' || typeof value.quickFlip7 !== 'boolean') return null
  if (!Array.isArray(value.numbers) || !Array.isArray(value.modifiers)) return null
  const numbers = parseNumbers(value.numbers, mode)
  if (!numbers) return null
  const modifiers: number[] = []
  for (const item of value.modifiers) {
    if (typeof item !== 'number' || !isPlusModifier(item) || modifiers.includes(item)) return null
    modifiers.push(item)
  }
  return {
    mode: value.mode,
    numbers,
    modifiers,
    double: value.double,
    quickScore: value.quickScore.slice(0, 4),
    quickFlip7: value.quickFlip7,
    bust: value.bust,
    committed: value.committed,
    halve: value.halve === true,
    unlucky7: value.unlucky7 === true,
    lucky13: numbers.filter((item) => item === 13).length > 1,
    flip7PenaltyTargetId: typeof value.flip7PenaltyTargetId === 'string' ? value.flip7PenaltyTargetId : null,
  }
}

export function parseGame(value: unknown): Game | null {
  if (!isRecord(value) || typeof value.id !== 'string' || !value.id) return null
  const players = parsePlayers(value.players)
  if (!players) return null
  const playerIds = new Set(players.map((player) => player.id))
  if (typeof value.startingDealerId !== 'string' || !playerIds.has(value.startingDealerId)) return null
  if (typeof value.target !== 'number') return null
  if (!Array.isArray(value.rounds) || value.rounds.length > 500) return null
  const mode: GameMode = value.mode === 'vengeance' ? 'vengeance' : 'classic'
  const brutal = mode === 'vengeance' && value.brutal === true
  const rounds: Round[] = []
  for (const item of value.rounds) {
    if (!isRecord(item) || typeof item.id !== 'string' || typeof item.dealerId !== 'string') return null
    if (!playerIds.has(item.dealerId) || typeof item.createdAt !== 'number') return null
    if (!Array.isArray(item.entries) || item.entries.length !== players.length) return null
    const entries: RoundEntry[] = []
    const seen = new Set<string>()
    for (const entryValue of item.entries) {
      const entry = parseEntry(entryValue, playerIds, mode, brutal)
      if (!entry || seen.has(entry.playerId)) return null
      seen.add(entry.playerId)
      entries.push(entry)
    }
    rounds.push({
      id: item.id,
      dealerId: item.dealerId,
      entries: settlePenalties(entries, brutal),
      createdAt: item.createdAt,
    })
  }
  const draft: Record<string, PlayerDraft> = {}
  const rawDraft = isRecord(value.draft) ? value.draft : {}
  for (const player of players) {
    draft[player.id] = parseDraft(rawDraft[player.id], mode) ?? freshPlayerDraft()
  }
  const createdAt = typeof value.createdAt === 'number' ? value.createdAt : Date.now()
  const updatedAt = typeof value.updatedAt === 'number' ? value.updatedAt : createdAt
  const abandoned = value.status === 'abandoned'
  return withResult({
    id: value.id,
    players,
    target: clampTarget(value.target),
    startingDealerId: value.startingDealerId,
    rounds,
    draft,
    status: abandoned ? 'abandoned' : 'active',
    winnerIds: [],
    createdAt,
    updatedAt,
    mode,
    brutal,
  })
}

export function parseSettings(value: unknown): Settings {
  const settings = defaultSettings()
  if (!isRecord(value)) return settings
  if (Array.isArray(value.recentNames)) {
    settings.recentNames = rememberNames(settings, value.recentNames.filter((name) => typeof name === 'string')).recentNames
  }
  if (typeof value.keepAwake === 'boolean') settings.keepAwake = value.keepAwake
  if (typeof value.lastTarget === 'number') settings.lastTarget = clampTarget(value.lastTarget)
  if (value.lastMode === 'vengeance' || value.lastMode === 'classic') settings.lastMode = value.lastMode
  if (typeof value.lastBrutal === 'boolean') settings.lastBrutal = value.lastBrutal
  return settings
}

export function demoteExtraActive(games: Game[]): Game[] {
  const active = games.filter((game) => game.status === 'active').sort((a, b) => b.updatedAt - a.updatedAt)
  if (active.length <= 1) return games
  const keep = active[0]?.id
  return games.map((game) =>
    game.status === 'active' && game.id !== keep ? { ...game, status: 'abandoned', winnerIds: [] } : game,
  )
}

export function validateBackup(value: unknown): { ok: true; backup: Backup } | { ok: false; error: string } {
  if (!isRecord(value)) return { ok: false, error: 'That file is not a Flip Seven backup.' }
  if (value.version !== 1) return { ok: false, error: 'This app reads backup version 1.' }
  if (!Array.isArray(value.games)) return { ok: false, error: 'The backup has no games list.' }
  if (value.games.length > 500) return { ok: false, error: 'That backup has too many games.' }
  const games: Game[] = []
  const ids = new Set<string>()
  for (const item of value.games) {
    const game = parseGame(item)
    if (!game) return { ok: false, error: 'A game in the backup is missing players or rounds.' }
    if (ids.has(game.id)) return { ok: false, error: 'The backup repeats a game id.' }
    ids.add(game.id)
    games.push(game)
  }
  return {
    ok: true,
    backup: {
      version: 1,
      exportedAt: typeof value.exportedAt === 'string' ? value.exportedAt : new Date().toISOString(),
      games: demoteExtraActive(games),
      settings: parseSettings(value.settings),
    },
  }
}
