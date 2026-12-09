export type Player = {
  id: string
  name: string
}

export type GameMode = 'classic' | 'vengeance'

export type EntryInput = 'cards' | 'quick' | 'bust'

export type RoundEntry = {
  playerId: string
  score: number
  bust: boolean
  flip7: boolean
  numbers: number[]
  modifiers: number[]
  double: boolean
  input: EntryInput
  /** Vengeance ÷2. Absent on Classic entries. */
  halve?: boolean
  /** The 7 in the line is Unlucky 7. */
  unlucky7?: boolean
  /** Two 13s are legal because Lucky 13 is in the line. */
  lucky13?: boolean
  /** Brutal Flip 7: this player gave −15 to that player instead of taking +15. */
  flip7PenaltyTargetId?: string | null
}

export type Round = {
  id: string
  dealerId: string
  entries: RoundEntry[]
  createdAt: number
}

export type PlayerDraft = {
  mode: 'cards' | 'quick'
  numbers: number[]
  modifiers: number[]
  double: boolean
  quickScore: string
  quickFlip7: boolean
  bust: boolean
  committed: boolean
  halve?: boolean
  unlucky7?: boolean
  lucky13?: boolean
  flip7PenaltyTargetId?: string | null
}

export type GameStatus = 'active' | 'complete' | 'abandoned'

export type Game = {
  id: string
  players: Player[]
  target: number
  startingDealerId: string
  rounds: Round[]
  draft: Record<string, PlayerDraft>
  status: GameStatus
  winnerIds: string[]
  createdAt: number
  updatedAt: number
  /** Missing on games saved before modes existed. Treat that as Classic. */
  mode?: GameMode
  /** Vengeance optional Brutal Mode. Ignored for Classic. */
  brutal?: boolean
}

export type Settings = {
  recentNames: string[]
  keepAwake: boolean
  lastTarget: number
  lastMode?: GameMode
  lastBrutal?: boolean
}

export type Backup = {
  version: 1
  exportedAt: string
  games: Game[]
  settings: Settings
}
