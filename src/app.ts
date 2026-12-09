import { loadAll, replaceAll, resetDatabase, saveGame, saveSettings } from './db'
import {
  bustDraft,
  commitRound,
  copyDraft,
  createGame,
  dealerForRound,
  defaultSettings,
  demoteExtraActive,
  draftFromEntry,
  entryFromDraft,
  evaluate,
  freshPlayerDraft,
  nextUncommitted,
  rememberNames,
  replaceEntry,
  undoLastRound,
  validateBackup,
} from './game'
import { uid } from './ids'
import {
  clampTarget,
  isNumberValue,
  isPlusModifier,
  MAX_NAME,
  MAX_PLAYERS,
  MIN_PLAYERS,
} from './scoring'
import type { Backup, Game, GameMode, Player, PlayerDraft, Settings } from './types'
import { applyUnlucky7, discardCard, type LinePiece, stealCard, swapCards } from './vengeance'
import { createWakeController, type WakeState } from './wake'
import {
  renderApp,
  summarize,
  type EditModel,
  type Screen,
  type SetupModel,
  type Sheet,
  type TakeState,
  type ViewState,
} from './views'

const wake = createWakeController(`${import.meta.env.BASE_URL}keep-awake.mp4`)

type State = {
  booting: boolean
  fatal: string | null
  screen: Screen
  games: Game[]
  gameId: string | null
  viewId: string | null
  settings: Settings
  setup: SetupModel
  edit: EditModel | null
  roundPlayerId: string | null
  sheet: Sheet
  toast: string | null
  banner: string | null
  wake: WakeState
  pendingImport: Backup | null
  historyFilter: 'all' | GameMode
  take: TakeState
}

const state: State = {
  booting: true,
  fatal: null,
  screen: 'home',
  games: [],
  gameId: null,
  viewId: null,
  settings: defaultSettings(),
  setup: { players: [], targetText: '200', dealerId: null, name: '', ruleset: 'classic', brutal: false },
  edit: null,
  roundPlayerId: null,
  sheet: null,
  toast: null,
  banner: null,
  wake: 'off',
  pendingImport: null,
  historyFilter: 'all',
  take: null,
}

let root: HTMLElement | null = null
let toastTimer = 0
let lastScreen: Screen = 'home'

export function start(mount: HTMLElement): void {
  root = mount
  mount.addEventListener('click', onClick)
  mount.addEventListener('input', onInput)
  mount.addEventListener('change', onChange)
  mount.addEventListener('submit', onSubmit)
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && state.sheet) {
      state.sheet = null
      state.pendingImport = null
      render()
    }
  })
  wake.subscribe((next) => {
    if (state.wake === next) return
    state.wake = next
    if (!state.booting) render()
  })
  render()
  void boot()
}

async function boot(): Promise<void> {
  try {
    const loaded = await loadAll()
    state.games = demoteExtraActive(loaded.games)
    state.settings = loaded.settings
    state.booting = false
    state.fatal = null
    const active = state.games.find((game) => game.status === 'active')
    if (active) landOnGame(active)
    else state.screen = 'home'
    syncWake()
  } catch {
    state.booting = false
    state.fatal = 'Flip Seven keeps the table in this browser. Storage is blocked, so a reload would forget the scores.'
  }
  render()
}

function render(): void {
  if (!root) return
  const active = document.activeElement
  const focusId = active instanceof HTMLInputElement ? active.id : ''
  const selStart = active instanceof HTMLInputElement ? active.selectionStart : null
  const selEnd = active instanceof HTMLInputElement ? active.selectionEnd : null
  const scrollY = window.scrollY
  const keepScroll = state.screen === lastScreen
  root.innerHTML = renderApp(toView())
  document.body.classList.toggle('modal-open', Boolean(state.sheet))
  if (keepScroll) window.scrollTo(0, scrollY)
  else window.scrollTo(0, 0)
  lastScreen = state.screen
  if (focusId && !state.sheet) {
    const field = document.getElementById(focusId)
    if (field instanceof HTMLInputElement) {
      field.focus()
      if (selStart != null && selEnd != null) {
        try {
          field.setSelectionRange(selStart, selEnd)
        } catch {
          /* number inputs can reject a range */
        }
      }
    }
  } else if (state.sheet) {
    document.querySelector<HTMLElement>('.modal-card .btn')?.focus()
  }
  document.querySelector<HTMLElement>('.player-chip[aria-selected="true"]')?.scrollIntoView({
    inline: 'nearest',
    block: 'nearest',
  })
}

function toView(): ViewState {
  return {
    booting: state.booting,
    fatal: state.fatal,
    screen: state.screen,
    game: currentGame(),
    viewed: state.games.find((game) => game.id === state.viewId) ?? null,
    games: state.games,
    settings: state.settings,
    setup: state.setup,
    edit: state.edit,
    roundPlayerId: state.roundPlayerId,
    sheet: state.sheet,
    toast: state.toast,
    banner: state.banner,
    wake: state.wake,
    pendingImport: state.pendingImport,
    active: state.games.find((game) => game.status === 'active') ?? null,
    historyFilter: state.historyFilter,
    take: state.take,
  }
}

function currentGame(): Game | null {
  return state.games.find((game) => game.id === state.gameId) ?? null
}

function showToast(text: string): void {
  state.toast = text
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    state.toast = null
    render()
  }, 2600)
}

function syncWake(): void {
  wake.setWant(state.settings.keepAwake && state.games.some((game) => game.status === 'active'))
}

function persistGame(game: Game): void {
  state.games = [game, ...state.games.filter((item) => item.id !== game.id)].sort((a, b) => b.updatedAt - a.updatedAt)
  state.gameId = game.id
  void saveGame(game).catch(() => {
    state.banner = 'Could not save on this phone.'
    render()
  })
}

function commitGame(next: Game): boolean {
  if (next.status === 'active') {
    const other = state.games.find((game) => game.status === 'active' && game.id !== next.id)
    if (other) {
      state.banner = 'Finish or abandon the game in progress before reopening this one.'
      return false
    }
  }
  persistGame(next)
  syncWake()
  return true
}

function persistSettings(): void {
  void saveSettings(state.settings).catch(() => {
    state.banner = 'Could not save settings on this phone.'
    render()
  })
}

function landOnGame(game: Game): void {
  state.gameId = game.id
  state.viewId = null
  if (game.status === 'abandoned') {
    state.screen = 'board'
    return
  }
  const phase = evaluate(game).phase
  if (phase === 'complete' || game.status === 'complete') {
    state.screen = 'winner'
    return
  }
  const dirty = game.players.some((player) => game.draft[player.id]?.committed)
  state.roundPlayerId = game.players.find((player) => !game.draft[player.id]?.committed)?.id ?? game.players[0]?.id ?? null
  state.screen = game.rounds.length === 0 || dirty ? 'round' : 'board'
}

function openSetup(): void {
  state.setup = {
    players: [],
    targetText: String(state.settings.lastTarget || 200),
    dealerId: null,
    name: '',
    ruleset: state.settings.lastMode === 'vengeance' ? 'vengeance' : 'classic',
    brutal: state.settings.lastBrutal === true,
  }
  state.screen = 'setup'
  state.banner = null
}

function playingDraft(): PlayerDraft | null {
  if (state.screen === 'edit' && state.edit) return state.edit.draft
  const game = currentGame()
  if (!game || !state.roundPlayerId) return null
  return game.draft[state.roundPlayerId] ?? freshPlayerDraft()
}

function updateDraft(recipe: (draft: PlayerDraft) => PlayerDraft): void {
  if (state.screen === 'edit' && state.edit) {
    state.edit = { ...state.edit, draft: recipe(state.edit.draft) }
    return
  }
  const game = currentGame()
  if (!game || !state.roundPlayerId || game.status !== 'active') return
  const prev = game.draft[state.roundPlayerId] ?? freshPlayerDraft()
  const draft = { ...game.draft, [state.roundPlayerId]: recipe(prev) }
  commitGame({ ...game, draft, updatedAt: Date.now() })
}

function onClick(event: Event): void {
  const target = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-action]')
  if (!target || (target instanceof HTMLButtonElement && target.disabled)) return
  const action = target.dataset.action ?? ''
  if (action !== 'noop') state.banner = null
  try {
    runAction(action, target)
  } catch (error) {
    state.banner = error instanceof Error ? error.message : 'Something went wrong.'
  }
  render()
}

function runAction(action: string, target: HTMLElement): void {
  switch (action) {
    case 'noop':
      return
    case 'dismiss':
      state.sheet = null
      state.pendingImport = null
      return
    case 'retry-boot':
      state.booting = true
      state.fatal = null
      void boot()
      return
    case 'back':
      goBack()
      return
    case 'goto-home':
      state.screen = 'home'
      return
    case 'goto-history':
      state.screen = 'history'
      return
    case 'goto-rules':
      state.screen = 'rules'
      return
    case 'goto-settings':
      state.screen = 'settings'
      return
    case 'goto-board':
      if (currentGame()) state.screen = 'board'
      return
    case 'goto-round':
      openRound()
      return
    case 'continue':
      if (state.games.find((game) => game.status === 'active')) {
        landOnGame(state.games.find((game) => game.status === 'active') as Game)
      }
      return
    case 'new-game':
      if (state.games.some((game) => game.status === 'active')) state.sheet = { kind: 'abandon', then: 'fresh' }
      else openSetup()
      return
    case 'open-game':
      openSaved(target.dataset.id ?? '')
      return
    case 'chip':
      addRecent(Number(target.dataset.i))
      return
    case 'move':
      movePlayer(target.dataset.id ?? '', Number(target.dataset.dir) === -1 ? -1 : 1)
      return
    case 'deal':
      state.setup.dealerId = target.dataset.id ?? state.setup.dealerId
      return
    case 'remove':
      removePlayer(target.dataset.id ?? '')
      return
    case 'target-step':
      stepTarget(Number(target.dataset.delta))
      return
    case 'primary':
      primary()
      return
    case 'pick-player':
      state.roundPlayerId = target.dataset.id ?? state.roundPlayerId
      return
    case 'mode':
      setMode(target.dataset.mode === 'quick' ? 'quick' : 'cards')
      return
    case 'number':
      tapNumber(Number(target.dataset.n))
      return
    case 'modifier':
      tapModifier(Number(target.dataset.n))
      return
    case 'double':
      updateDraft((draft) => ({ ...copyDraft(draft), double: !draft.double, bust: false, committed: false }))
      return
    case 'ruleset':
      state.setup.ruleset = target.dataset.ruleset === 'vengeance' ? 'vengeance' : 'classic'
      if (state.setup.ruleset !== 'vengeance') state.setup.brutal = false
      return
    case 'toggle-brutal':
      state.setup.brutal = !state.setup.brutal
      return
    case 'halve':
      updateDraft((draft) => ({ ...copyDraft(draft), halve: !draft.halve, bust: false, committed: false }))
      return
    case 'unlucky':
      updateDraft((draft) => applyUnlucky7(draft))
      showToast('Unlucky 7 · other cards discarded')
      return
    case 'open-take': {
      const kind = target.dataset.take
      state.take = kind === 'swap' ? { kind: 'swap' } : kind === 'discard' ? { kind: 'discard' } : { kind: 'steal' }
      return
    }
    case 'close-take':
      state.take = null
      return
    case 'take-card':
      applyTake(target.dataset.id ?? '', target.dataset.piece ?? '')
      return
    case 'flip-choice':
      updateDraft((draft) => ({
        ...copyDraft(draft),
        flip7PenaltyTargetId: target.dataset.choice === 'penalty' ? draft.flip7PenaltyTargetId ?? '' : null,
        bust: false,
        committed: false,
      }))
      return
    case 'penalty-target':
      updateDraft((draft) => ({
        ...copyDraft(draft),
        flip7PenaltyTargetId: target.dataset.id ?? null,
        bust: false,
        committed: false,
      }))
      return
    case 'history-filter': {
      const filter = target.dataset.filter
      state.historyFilter = filter === 'classic' || filter === 'vengeance' ? filter : 'all'
      return
    }
    case 'bust':
      applyBust()
      return
    case 'confirm-bust':
      state.sheet = null
      applyBust()
      return
    case 'remove-number':
      if (state.sheet?.kind === 'duplicate') {
        const number = state.sheet.number
        state.sheet = null
        updateDraft((draft) => {
          const index = draft.numbers.indexOf(number)
          const numbers = index < 0 ? draft.numbers : draft.numbers.filter((_, item) => item !== index)
          return {
            ...copyDraft(draft),
            numbers,
            lucky13: numbers.filter((value) => value === 13).length > 1,
            bust: false,
            committed: false,
          }
        })
      }
      return
    case 'undo':
      state.sheet = { kind: 'undo' }
      return
    case 'confirm-undo':
      confirmUndo()
      return
    case 'confirm-abandon':
      confirmAbandon()
      return
    case 'edit-entry':
      beginEdit(target.dataset.round ?? '', target.dataset.player ?? '')
      return
    case 'toggle-awake':
      state.settings = { ...state.settings, keepAwake: !state.settings.keepAwake }
      persistSettings()
      syncWake()
      return
    case 'export':
      exportBackup()
      return
    case 'import-pick':
      document.querySelector<HTMLInputElement>('#import-file')?.click()
      return
    case 'reset':
      state.sheet = { kind: 'reset' }
      return
    case 'confirm-reset':
      void confirmReset()
      return
    case 'confirm-import':
      void confirmImport()
      return
    default:
      return
  }
}

function goBack(): void {
  switch (state.screen) {
    case 'setup':
    case 'rules':
    case 'settings':
    case 'history':
      state.viewId = null
      state.screen = 'home'
      return
    case 'historyGame':
      state.screen = 'history'
      return
    case 'winner':
      state.screen = state.viewId ? 'history' : 'home'
      if (state.screen === 'home') state.viewId = null
      return
    case 'round':
      state.screen = currentGame()?.rounds.length ? 'board' : 'home'
      return
    case 'board':
      state.screen = state.viewId ? 'history' : 'home'
      if (state.screen === 'home') state.viewId = null
      return
    case 'edit':
      state.edit = null
      state.screen = 'board'
      return
    default:
      state.screen = 'home'
  }
}

function openSaved(id: string): void {
  const game = state.games.find((item) => item.id === id)
  if (!game) return
  state.viewId = null
  if (game.status === 'active') {
    state.viewId = null
    landOnGame(game)
    return
  }
  state.viewId = game.id
  state.gameId = game.id
  state.screen = game.status === 'complete' ? 'winner' : 'board'
}

function addRecent(index: number): void {
  const name = state.settings.recentNames[index]
  if (name) addName(name)
}

function addName(raw: string): void {
  const name = raw.trim().replace(/\s+/g, ' ')
  if (!name) {
    state.banner = 'Type a name first.'
    return
  }
  if (name.length > MAX_NAME) {
    state.banner = `Keep names to ${MAX_NAME} characters.`
    return
  }
  if (state.setup.players.length >= MAX_PLAYERS) {
    state.banner = `This scoresheet holds ${MAX_PLAYERS} players.`
    return
  }
  if (state.setup.players.some((player) => player.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
    state.banner = `${name} is already seated.`
    return
  }
  const player = { id: uid(), name }
  state.setup.players = [...state.setup.players, player]
  state.setup.dealerId ??= player.id
  state.setup.name = ''
}

function removePlayer(id: string): void {
  state.setup.players = state.setup.players.filter((player) => player.id !== id)
  if (state.setup.dealerId === id) state.setup.dealerId = state.setup.players[0]?.id ?? null
}

function movePlayer(id: string, direction: -1 | 1): void {
  const index = state.setup.players.findIndex((player) => player.id === id)
  const nextIndex = index + direction
  if (index < 0 || nextIndex < 0 || nextIndex >= state.setup.players.length) return
  const players = state.setup.players.slice()
  const [player] = players.splice(index, 1)
  players.splice(nextIndex, 0, player)
  state.setup.players = players
}

function stepTarget(delta: number): void {
  const current = clampTarget(Number(state.setup.targetText) || state.settings.lastTarget || 200)
  state.setup.targetText = String(clampTarget(current + delta))
}

function primary(): void {
  if (state.screen === 'setup') startFromSetup()
  else if (state.screen === 'round') roundPrimary()
  else if (state.screen === 'edit') saveEdit()
  else if (state.screen === 'board') boardPrimary()
  else if (state.screen === 'winner') {
    const game = currentGame()
    if (game) rematch(game)
  }
}

function startFromSetup(): void {
  if (state.setup.players.length < MIN_PLAYERS) {
    state.banner = 'Add at least two players.'
    return
  }
  if (!state.setup.dealerId) {
    state.banner = 'Pick who deals first.'
    return
  }
  if (state.games.some((game) => game.status === 'active')) {
    state.sheet = { kind: 'abandon', then: 'keep' }
    return
  }
  beginGame()
}

function beginGame(): void {
  const dealerId = state.setup.dealerId
  if (!dealerId) return
  try {
    const players: Player[] = state.setup.players.map((player) => ({ id: player.id, name: player.name }))
    const target = clampTarget(Number(state.setup.targetText))
    const ruleset = state.setup.ruleset === 'vengeance' ? 'vengeance' : 'classic'
    const brutal = ruleset === 'vengeance' && state.setup.brutal
    const game = createGame({ players, target, startingDealerId: dealerId, mode: ruleset, brutal })
    state.settings = rememberNames(
      { ...state.settings, lastTarget: target, lastMode: ruleset, lastBrutal: brutal },
      players.map((player) => player.name),
    )
    persistSettings()
    state.roundPlayerId = players[0]?.id ?? null
    state.screen = 'round'
    commitGame(game)
    const dealer = players.find((player) => player.id === dealerId)?.name ?? 'The dealer'
    showToast(`${dealer} deals first`)
  } catch (error) {
    state.banner = error instanceof Error ? error.message : 'Could not start the game.'
  }
}

function confirmAbandon(): void {
  const then = state.sheet?.kind === 'abandon' ? state.sheet.then : 'fresh'
  const active = state.games.find((game) => game.status === 'active')
  state.sheet = null
  if (active) {
    persistGame({ ...active, status: 'abandoned', winnerIds: [], updatedAt: Date.now() })
    if (state.gameId === active.id) state.gameId = null
    syncWake()
  }
  if (then === 'keep') beginGame()
  else openSetup()
}

function roundPrimary(): void {
  const game = currentGame()
  if (!game || game.status !== 'active' || !state.roundPlayerId) return
  const playerId = state.roundPlayerId
  const draft = game.draft[playerId] ?? freshPlayerDraft()
  if (!draft.committed) {
    const built = entryFromDraft(playerId, draft, rulesOfGame(game))
    if ('error' in built) {
      state.banner = built.error
      return
    }
    const saved: Game = {
      ...game,
      draft: { ...game.draft, [playerId]: { ...copyDraft(draft), committed: true } },
      updatedAt: Date.now(),
    }
    if (!commitGame(saved)) return
    const following = nextUncommitted(saved, playerId)
    if (following) state.roundPlayerId = following
    return
  }
  const following = nextUncommitted(game, playerId)
  if (following) {
    state.roundPlayerId = following
    return
  }
  const locked = commitRound(game)
  if ('error' in locked) {
    state.banner = locked.error
    return
  }
  if (!commitGame(locked.game)) return
  const phase = evaluate(locked.game).phase
  if (phase === 'complete') {
    window.clearTimeout(toastTimer)
    state.toast = null
    state.screen = 'winner'
    return
  }
  state.screen = 'board'
  const round = locked.game.rounds.at(-1)
  const flipNames =
    round?.entries
      .filter((entry) => entry.flip7)
      .map((entry) => game.players.find((player) => player.id === entry.playerId)?.name)
      .filter((name): name is string => Boolean(name)) ?? []
  const note = flipNames.length ? ` · ${flipNames.join(' and ')} hit Flip 7` : ''
  showToast(`Round ${locked.game.rounds.length} saved${note}`)
}

function boardPrimary(): void {
  const game = currentGame()
  if (!game || game.status === 'abandoned') return
  if (evaluate(game).phase === 'complete') {
    state.screen = 'winner'
    return
  }
  openRound()
}

function openRound(): void {
  const game = currentGame()
  if (!game || game.status !== 'active') return
  state.roundPlayerId = game.players.find((player) => !game.draft[player.id]?.committed)?.id ?? game.players[0]?.id ?? null
  state.screen = 'round'
}

function setMode(mode: 'cards' | 'quick'): void {
  updateDraft((draft) => ({ ...copyDraft(draft), mode, bust: false, committed: false }))
}

function rulesOfGame(game: Game | null): { mode: GameMode; brutal: boolean } {
  return { mode: game?.mode === 'vengeance' ? 'vengeance' : 'classic', brutal: game?.brutal === true }
}

function tapNumber(value: number): void {
  const game = currentGame()
  if (game?.mode === 'vengeance') {
    tapVengeanceNumber(value)
    return
  }
  if (!isNumberValue(value)) return
  const draft = playingDraft()
  if (!draft) return
  if (draft.numbers.includes(value)) {
    state.sheet = { kind: 'duplicate', number: value }
    return
  }
  if (draft.numbers.length >= 7) return
  const numbers = [...draft.numbers, value]
  updateDraft((current) => ({ ...copyDraft(current), numbers, bust: false, committed: false }))
  if (numbers.length === 7) showToast('Flip 7 · +15')
  buzz(numbers.length === 7 ? 18 : 8)
}

function tapVengeanceNumber(value: number): void {
  if (!Number.isInteger(value) || value < 0 || value > 13) return
  const draft = playingDraft()
  if (!draft) return
  const count = draft.numbers.filter((item) => item === value).length
  if (value === 13 && count === 1 && draft.numbers.length < 7) {
    const numbers = [...draft.numbers, 13]
    updateDraft((current) => ({ ...copyDraft(current), numbers, lucky13: true, bust: false, committed: false }))
    if (numbers.length === 7) showToast('Flip 7 · +15')
    buzz(numbers.length === 7 ? 18 : 8)
    return
  }
  if (count > 0) {
    state.sheet = { kind: 'duplicate', number: value }
    return
  }
  if (draft.numbers.length >= 7) return
  const numbers = [...draft.numbers, value]
  updateDraft((current) => ({ ...copyDraft(current), numbers, bust: false, committed: false }))
  if (numbers.length === 7) showToast(currentGame()?.brutal ? 'Flip 7' : 'Flip 7 · +15')
  buzz(numbers.length === 7 ? 18 : 8)
}

function tapModifier(value: number): void {
  if (!isPlusModifier(value)) return
  updateDraft((draft) => ({
    ...copyDraft(draft),
    modifiers: draft.modifiers.includes(value)
      ? draft.modifiers.filter((item) => item !== value)
      : [...draft.modifiers, value],
    bust: false,
    committed: false,
  }))
}

function applyBust(): void {
  if (state.screen === 'edit') {
    if (!state.edit) return
    state.edit = { ...state.edit, draft: bustDraft() }
    saveEdit()
    buzz(24)
    return
  }
  const game = currentGame()
  if (!game || !state.roundPlayerId || game.status !== 'active') return
  const playerId = state.roundPlayerId
  const saved: Game = {
    ...game,
    draft: { ...game.draft, [playerId]: bustDraft() },
    updatedAt: Date.now(),
  }
  if (!commitGame(saved)) return
  const name = game.players.find((player) => player.id === playerId)?.name ?? 'Player'
  const following = nextUncommitted(saved, playerId)
  if (following) state.roundPlayerId = following
  showToast(`${name} busts`)
  buzz(24)
}

function beginEdit(roundId: string, playerId: string): void {
  const game = currentGame()
  if (!game) return
  const round = game.rounds.find((item) => item.id === roundId)
  const entry = round?.entries.find((item) => item.playerId === playerId)
  if (!entry) return
  state.edit = { roundId, playerId, draft: draftFromEntry(entry) }
  state.screen = 'edit'
}

function saveEdit(): void {
  const game = currentGame()
  const edit = state.edit
  if (!game || !edit) return
  const built = entryFromDraft(edit.playerId, edit.draft, rulesOfGame(game))
  if ('error' in built) {
    state.banner = built.error
    return
  }
  const result = replaceEntry(game, edit.roundId, built)
  if ('error' in result) {
    state.banner = result.error
    return
  }
  if (!commitGame(result)) return
  state.edit = null
  state.screen = evaluate(result).phase === 'complete' ? 'winner' : 'board'
  showToast('Score updated')
}

function confirmUndo(): void {
  const game = currentGame()
  state.sheet = null
  if (!game) return
  const undone = undoLastRound(game)
  if ('error' in undone) {
    state.banner = undone.error
    return
  }
  if (!commitGame(undone)) return
  state.screen = 'board'
  showToast('Last round removed')
}

function rematch(game: Game): void {
  if (state.games.some((item) => item.status === 'active')) {
    state.banner = 'Abandon the game in progress before a rematch.'
    return
  }
  state.viewId = null
  const players = game.players.map((player) => ({ id: uid(), name: player.name }))
  const lastDealer = game.rounds.at(-1)?.dealerId ?? game.startingDealerId
  const lastIndex = Math.max(0, game.players.findIndex((player) => player.id === lastDealer))
  const startingDealerId = players[(lastIndex + 1) % players.length]?.id
  if (!startingDealerId) return
  const next = createGame({ players, target: game.target, startingDealerId })
  state.settings = rememberNames(state.settings, players.map((player) => player.name))
  persistSettings()
  state.roundPlayerId = players[0]?.id ?? null
  state.screen = 'round'
  commitGame(next)
  showToast(`${dealerForRound(next, 0).name} deals the rematch`)
}

function exportBackup(): void {
  const backup: Backup = {
    version: 1,
    exportedAt: new Date().toISOString(),
    games: state.games,
    settings: state.settings,
  }
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `flip7-backup-${backup.exportedAt.slice(0, 10)}.json`
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
  showToast('Backup downloaded')
}

async function confirmImport(): Promise<void> {
  const backup = state.pendingImport
  state.sheet = null
  state.pendingImport = null
  if (!backup) return
  try {
    await replaceAll(backup)
    const loaded = await loadAll()
    state.games = loaded.games
    state.settings = loaded.settings
    state.gameId = loaded.games.find((game) => game.status === 'active')?.id ?? null
    state.screen = 'home'
    state.banner = null
    showToast('Backup imported')
    syncWake()
  } catch {
    state.banner = 'Could not store that backup.'
  }
  render()
}

async function confirmReset(): Promise<void> {
  state.sheet = null
  try {
    await resetDatabase()
    state.games = []
    state.settings = defaultSettings()
    state.gameId = null
    state.viewId = null
    state.screen = 'home'
    state.setup = { players: [], targetText: '200', dealerId: null, name: '', ruleset: 'classic', brutal: false }
    showToast('This phone is clear')
    syncWake()
  } catch (error) {
    state.banner = error instanceof Error ? error.message : 'Could not erase the saved games.'
  }
  render()
}

function onInput(event: Event): void {
  const target = event.target
  if (!(target instanceof HTMLInputElement)) return
  if (target.id === 'new-name') {
    state.setup.name = target.value
    return
  }
  if (target.id === 'target') {
    const targetText = target.value.replace(/[^\d]/g, '').slice(0, 4)
    state.setup.targetText = targetText
    if (target.value !== targetText) target.value = targetText
    const detail = document.querySelector('.dock-detail')
    if (detail) detail.textContent = `${state.setup.players.length} players · target ${targetText || '200'}`
    return
  }
  if (target.id === 'quick-score') {
    const brutal = currentGame()?.mode === 'vengeance' && currentGame()?.brutal === true
    const quickScore = brutal
      ? target.value.replace(/[^\d-]/g, '').replace(/(?!^)-/g, '').slice(0, 4)
      : target.value.replace(/[^\d]/g, '').slice(0, 3)
    if (target.value !== quickScore) target.value = quickScore
    updateDraft((draft) => ({ ...copyDraft(draft), quickScore, bust: false, committed: false }))
    const draft = playingDraft()
    if (!draft) return
    const summary = summarize(draft)
    const total = document.querySelector('[data-testid="live-total"]')
    const detail = document.querySelector('.dock-detail')
    if (total) total.textContent = summary.total
    if (detail) detail.textContent = summary.detail
  }
}

function onChange(event: Event): void {
  const target = event.target
  if (!(target instanceof HTMLInputElement)) return
  if (target.id === 'quick-flip7') {
    updateDraft((draft) => ({ ...copyDraft(draft), quickFlip7: target.checked, bust: false, committed: false }))
    render()
    return
  }
  if (target.id === 'import-file') {
    const file = target.files?.[0]
    target.value = ''
    if (file) void readImport(file)
  }
}

async function readImport(file: File): Promise<void> {
  try {
    const parsed: unknown = JSON.parse(await file.text())
    const result = validateBackup(parsed)
    if (!result.ok) {
      state.banner = result.error
      render()
      return
    }
    state.pendingImport = result.backup
    state.sheet = { kind: 'import' }
  } catch {
    state.banner = 'That file is not valid JSON.'
  }
  render()
}

function onSubmit(event: Event): void {
  const form = event.target
  if (!(form instanceof HTMLFormElement) || form.id !== 'add-player') return
  event.preventDefault()
  state.banner = null
  addName(state.setup.name)
  render()
}

function parsePiece(raw: string): LinePiece | null {
  if (raw === 'h') return { kind: 'halve' }
  if (raw.startsWith('m:')) {
    const value = Number(raw.slice(2))
    return Number.isInteger(value) ? { kind: 'modifier', value } : null
  }
  if (raw.startsWith('n:')) {
    const index = Number(raw.slice(2))
    return Number.isInteger(index) ? { kind: 'number', index } : null
  }
  return null
}

function writeDraft(playerId: string, draft: PlayerDraft): void {
  if (state.screen === 'edit' && state.edit?.playerId === playerId) {
    state.edit = { ...state.edit, draft }
    return
  }
  const game = currentGame()
  if (!game) return
  commitGame({
    ...game,
    draft: { ...game.draft, [playerId]: draft },
    updatedAt: Date.now(),
  })
}

function applyTake(playerId: string, rawPiece: string): void {
  const piece = parsePiece(rawPiece)
  const game = currentGame()
  const take = state.take
  if (!piece || !game || !take) return
  const victim = game.draft[playerId]
  if (!victim) return
  if (take.kind === 'discard') {
    const next = discardCard(victim, piece)
    if ('error' in next) {
      state.banner = next.error
      return
    }
    writeDraft(playerId, next)
    showToast('Card discarded')
    return
  }
  if (take.kind === 'steal') {
    const thiefId = state.screen === 'edit' ? state.edit?.playerId : state.roundPlayerId
    if (!thiefId || thiefId === playerId) {
      state.banner = 'Steal a card from someone else.'
      return
    }
    const thief = thiefId === state.edit?.playerId && state.screen === 'edit' ? state.edit.draft : game.draft[thiefId]
    if (!thief) return
    const moved = stealCard(thief, victim, piece)
    if ('error' in moved) {
      state.banner = moved.error
      return
    }
    writeDraft(thiefId, moved.thief)
    writeDraft(playerId, moved.victim)
    showToast(moved.thief.bust ? 'That steal busts' : 'Card stolen')
    return
  }
  if (take.kind !== 'swap') return
  const swap = take
  if (!swap.playerId || !swap.piece) {
    state.take = { kind: 'swap', playerId, piece: rawPiece }
    return
  }
  if (swap.playerId === playerId) {
    state.banner = 'Swap cards between two players.'
    return
  }
  const first = parsePiece(swap.piece)
  const left = game.draft[swap.playerId]
  if (!first || !left) return
  const moved = swapCards(left, first, victim, piece)
  state.take = { kind: 'swap' }
  if ('error' in moved) {
    state.banner = moved.error
    return
  }
  writeDraft(swap.playerId, moved.left)
  writeDraft(playerId, moved.right)
  showToast(moved.left.bust || moved.right.bust ? 'That swap busts' : 'Cards swapped')
}

function buzz(ms: number): void {
  try {
    navigator.vibrate?.(ms)
  } catch {
    /* some browsers block vibration */
  }
}
