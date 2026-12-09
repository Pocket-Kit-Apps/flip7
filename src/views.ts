import { avatarColor, esc, formatWhen, gapLabel, initials, joinNames, percent, stripe } from './format'
import {
  computeStats,
  dealerForRound,
  entryFromDraft,
  entryLabel,
  evaluate,
  freshPlayerDraft,
  standings,
} from './game'
import { MAX_NAME, NUMBER_VALUES, PLUS_MODIFIERS, formula, handError, scoreHand } from './scoring'
import type { Backup, Game, GameMode, Player, PlayerDraft, Settings } from './types'
import { VENGEANCE_NUMBERS, VENGEANCE_PENALTIES, scoreVengeance, vengeanceError, vengeanceFormula } from './vengeance'
import type { WakeState } from './wake'

export type Screen =
  | 'home'
  | 'setup'
  | 'round'
  | 'board'
  | 'edit'
  | 'winner'
  | 'history'
  | 'historyGame'
  | 'rules'
  | 'settings'

export type Sheet =
  | { kind: 'duplicate'; number: number }
  | { kind: 'undo' }
  | { kind: 'abandon'; then: 'fresh' | 'keep' }
  | { kind: 'reset' }
  | { kind: 'import' }
  | null

export type SetupModel = {
  players: Player[]
  targetText: string
  dealerId: string | null
  name: string
  ruleset: GameMode
  brutal: boolean
}

export type TakeState =
  | null
  | { kind: 'steal' | 'discard' }
  | { kind: 'swap'; playerId?: string; piece?: string }

export type EditModel = {
  roundId: string
  playerId: string
  draft: PlayerDraft
}

export type ViewState = {
  booting: boolean
  fatal: string | null
  screen: Screen
  game: Game | null
  viewed: Game | null
  games: Game[]
  settings: Settings
  setup: SetupModel
  edit: EditModel | null
  roundPlayerId: string | null
  sheet: Sheet
  toast: string | null
  banner: string | null
  wake: WakeState
  pendingImport: Backup | null
  active: Game | null
  historyFilter: 'all' | GameMode
  take: TakeState
}

type Summary = { total: string; detail: string; flip7: boolean }

export function renderApp(view: ViewState): string {
  if (view.booting) {
    return `<div class="boot"><span class="brand-mark" aria-hidden="true"><i>7</i></span><p>Shuffling the deck…</p></div>`
  }
  if (view.fatal) {
    return `<main class="sheet" data-screen="fatal"><h1>Can't save on this phone</h1><p>${esc(view.fatal)}</p><button type="button" class="btn primary" data-action="retry-boot">Try again</button></main>`
  }
  const docked = Boolean(dock(view))
  return `
    <header class="topbar">${topbar(view)}</header>
    <main class="sheet${docked ? ' with-dock' : ''}" data-screen="${view.screen}" id="sheet">
      ${body(view)}
    </main>
    ${dock(view)}
    ${view.screen === 'winner' ? confetti() : ''}
    ${view.toast ? `<p class="toast" role="status">${esc(view.toast)}</p>` : ''}
    ${modal(view)}
  `
}

function confetti(): string {
  const colors = ['#ffc44d', '#ef4b3f', '#3ec6e0', '#7c5cff', '#1c9a72', '#ff8bd2', '#ff7a1a', '#12352c']
  const pieces = Array.from({ length: 42 }, (_, index) => {
    const left = (index * 89) % 100
    const delay = (index % 10) * 0.12
    const duration = 2.4 + (index % 5) * 0.28
    const size = 9 + (index % 4) * 3
    const color = colors[index % colors.length]
    return `<i style="left:${left}%;animation-delay:${delay}s;animation-duration:${duration}s;width:${size}px;height:${Math.round(size * 1.5)}px;background:${color};--rot:${(index * 53) % 360}deg"></i>`
  }).join('')
  return `<div class="confetti" aria-hidden="true">${pieces}</div>`
}

function topbar(view: ViewState): string {
  const spec = barSpec(view)
  return `
    <div class="topbar-inner">
      ${
        spec.back
          ? `<button type="button" class="icon-btn light" data-action="back" aria-label="Back"><span aria-hidden="true">‹</span></button>`
          : `<span class="brand-mark" aria-hidden="true"><i>7</i></span>`
      }
      <div class="topbar-copy">
        <p class="kicker">${esc(spec.kicker)}</p>
        <h1>${esc(spec.title)}</h1>
      </div>
      ${spec.extra}
    </div>
  `
}

function barSpec(view: ViewState): { kicker: string; title: string; back: boolean; extra: string } {
  const game = view.game
  switch (view.screen) {
    case 'home':
      return { kicker: 'Scorekeeper', title: 'Flip Seven', back: false, extra: '' }
    case 'setup':
      return { kicker: 'New game', title: 'Who’s at the table', back: true, extra: '' }
    case 'round': {
      const round = (game?.rounds.length ?? 0) + 1
      const dealer = game ? dealerForRound(game, game.rounds.length).name : ''
      return {
        kicker: `Round ${round}`,
        title: dealer ? `${dealer} deals` : 'Round',
        back: true,
        extra: game ? `<button type="button" class="text-btn" data-action="goto-board">Scores</button>` : '',
      }
    }
    case 'board':
      return {
        kicker: game ? phaseKicker(game) : 'Scores',
        title: 'Scoreboard',
        back: true,
        extra: game && game.status === 'active' ? `<button type="button" class="text-btn" data-action="goto-round">Round</button>` : '',
      }
    case 'edit': {
      const name = game?.players.find((player) => player.id === view.edit?.playerId)?.name ?? 'Score'
      return { kicker: 'Change a score', title: name, back: true, extra: '' }
    }
    case 'winner':
      return { kicker: game ? `Target ${game.target}` : 'Game over', title: 'Winner', back: true, extra: '' }
    case 'history':
      return { kicker: 'On this phone', title: 'History', back: true, extra: '' }
    case 'historyGame':
      return { kicker: 'Saved game', title: 'Scoreboard', back: true, extra: '' }
    case 'rules':
      return { kicker: 'Quick reference', title: 'Scoring', back: true, extra: '' }
    case 'settings':
      return { kicker: 'On this phone', title: 'Settings', back: true, extra: '' }
  }
}

function body(view: ViewState): string {
  switch (view.screen) {
    case 'home':
      return home(view)
    case 'setup':
      return setup(view)
    case 'round':
      return view.game ? round(view, view.game) : missing()
    case 'board':
      return view.game ? board(view.game, true) : missing()
    case 'edit':
      return view.game && view.edit ? edit(view) : missing()
    case 'winner':
      return view.game ? winner(view.game) : missing()
    case 'history':
      return history(view)
    case 'historyGame':
      return view.viewed ? board(view.viewed, false) : missing()
    case 'rules':
      return rules(view.game?.target ?? view.settings.lastTarget, view.game?.mode === 'vengeance')
    case 'settings':
      return settings(view)
  }
}

function home(view: ViewState): string {
  const active = view.active
  const latest = view.games
    .filter((game) => game.status === 'complete')
    .sort((a, b) => b.updatedAt - a.updatedAt)[0]
  const activeCard = active
    ? (() => {
        const leader = standings(active).find((row) => row.leading)
        const saved = active.players.filter((player) => active.draft[player.id]?.committed).length
        const openRound = saved > 0 || active.rounds.length === 0
        const roundLabel = openRound ? `Round ${active.rounds.length + 1}` : `After round ${active.rounds.length}`
        const detail = leader
          ? `${leader.player.name} leads with ${leader.total}`
          : saved > 0
            ? `${saved} of ${active.players.length} entered`
            : 'Ready for the first card'
        return `<button type="button" class="continue" data-action="continue">
          <span class="kicker dark">In progress · ${roundLabel}</span>
          <strong>${esc(detail)}</strong>
          <span>${active.players.length} players · to ${active.target}</span>
        </button>`
      })()
    : ''
  const lastCard =
    !active && latest
      ? `<button type="button" class="menu-btn" data-action="open-game" data-id="${esc(latest.id)}">
          <span><strong>${esc(winnerName(latest))}</strong><small>Last game · ${esc(formatWhen(latest.updatedAt))}</small></span>
          <span aria-hidden="true">›</span>
        </button>`
      : ''
  return `
    <p class="lede">A pocket scoresheet for the press-your-luck card game. Big buttons, no account, and it keeps working when the connection doesn’t.</p>
    ${activeCard}
    <div class="menu">
      <button type="button" class="menu-btn emphasis" data-action="new-game"><span><strong>New game</strong><small>Names, target, first dealer</small></span><span aria-hidden="true">›</span></button>
      ${lastCard}
      <button type="button" class="menu-btn" data-action="goto-history"><span><strong>History and stats</strong><small>Wins, Flip 7s, busts</small></span><span aria-hidden="true">›</span></button>
      <button type="button" class="menu-btn" data-action="goto-rules"><span><strong>How scoring works</strong><small>Busts, ×2, and the 15</small></span><span aria-hidden="true">›</span></button>
      <button type="button" class="menu-btn" data-action="goto-settings"><span><strong>Settings</strong><small>Backup, screen awake, reset</small></span><span aria-hidden="true">›</span></button>
    </div>
    <p class="fine">Install it from the browser menu for a full-screen icon. Scores never leave this phone.</p>
  `
}

function setup(view: ViewState): string {
  const { setup, settings } = view
  const seated = new Set(setup.players.map((player) => player.name.toLocaleLowerCase()))
  const recent = settings.recentNames.filter((name) => !seated.has(name.toLocaleLowerCase()))
  const seats = setup.players
    .map((player, index) => {
      const dealer = player.id === setup.dealerId
      return `<article class="seat">
        <div class="seat-id">
          <span class="avatar" style="background:${avatarColor(index)}">${esc(initials(player.name))}</span>
          <div>
            <strong>${esc(player.name)}</strong>
            <em>${dealer ? 'Deals first' : `Seat ${index + 1}`}</em>
          </div>
        </div>
        <div class="seat-actions">
          <button type="button" class="icon-btn" data-action="move" data-dir="-1" data-id="${esc(player.id)}" aria-label="Move ${esc(player.name)} up" ${index === 0 ? 'disabled' : ''}>↑</button>
          <button type="button" class="icon-btn" data-action="move" data-dir="1" data-id="${esc(player.id)}" aria-label="Move ${esc(player.name)} down" ${index === setup.players.length - 1 ? 'disabled' : ''}>↓</button>
          <button type="button" class="icon-btn ${dealer ? 'is-on' : ''}" data-action="deal" data-id="${esc(player.id)}" aria-pressed="${dealer}">Deal</button>
          <button type="button" class="icon-btn danger" data-action="remove" data-id="${esc(player.id)}" aria-label="Remove ${esc(player.name)}">✕</button>
        </div>
      </article>`
    })
    .join('')
  return `
    <div class="seg" role="group" aria-label="Game" data-testid="game-mode">
      <button type="button" data-action="ruleset" data-ruleset="classic" aria-pressed="${setup.ruleset !== 'vengeance'}">Classic</button>
      <button type="button" data-action="ruleset" data-ruleset="vengeance" aria-pressed="${setup.ruleset === 'vengeance'}">Vengeance</button>
    </div>
    ${
      setup.ruleset === 'vengeance'
        ? `<button type="button" class="switch-row" data-action="toggle-brutal" role="switch" aria-checked="${setup.brutal}">
            <span><strong>Brutal mode</strong><small>Round scores can go below zero. A Flip 7 can be +15, or −15 for someone else.</small></span>
            <span class="switch${setup.brutal ? ' on' : ''}" aria-hidden="true"><i></i></span>
          </button>`
        : `<p class="hint">Classic keeps ×2 and the plus cards. Vengeance uses 0–13, penalties, and take-that cards.</p>`
    }
    <form id="add-player" class="field-row" autocomplete="off">
      <label class="sr" for="new-name">Player name</label>
      <input id="new-name" name="name" maxlength="${MAX_NAME}" enterkeyhint="done" autocapitalize="words" autocomplete="off" placeholder="Player name" value="${esc(setup.name)}" />
      <button type="submit" class="btn ink">Add</button>
    </form>
    ${
      recent.length
        ? `<div class="recent" aria-label="Recent names">${recent
            .map((name) => {
              const index = settings.recentNames.indexOf(name)
              return `<button type="button" data-action="chip" data-i="${index}" class="pill">${esc(name)}</button>`
            })
            .join('')}</div>`
        : ''
    }
    <p class="hint">${setup.players.length} seated · put them in seat order. The deal passes down the list.</p>
    ${seats || `<p class="empty">Add at least two players. Recent names stay on this phone.</p>`}
    <h2>Target</h2>
    <div class="stepper">
      <button type="button" data-action="target-step" data-delta="-50" aria-label="Decrease target by 50">−50</button>
      <button type="button" data-action="target-step" data-delta="-10" aria-label="Decrease target by 10">−10</button>
      <label class="sr" for="target">Target score</label>
      <input id="target" inputmode="numeric" value="${esc(setup.targetText)}" />
      <button type="button" data-action="target-step" data-delta="10" aria-label="Increase target by 10">+10</button>
      <button type="button" data-action="target-step" data-delta="50" aria-label="Increase target by 50">+50</button>
    </div>
    <p class="hint">Official games race to 200. Any whole number from 1 to 5000 works for a shorter table.</p>
    ${banner(view.banner)}
  `
}

function round(view: ViewState, game: Game): string {
  const playerId = view.roundPlayerId && game.players.some((player) => player.id === view.roundPlayerId)
    ? view.roundPlayerId
    : game.players[0].id
  const draft = game.draft[playerId] ?? freshPlayerDraft()
  const saved = game.players.filter((player) => game.draft[player.id]?.committed).length
  const flips = game.players.filter((player) => committedFlip7(game.draft[player.id], game)).length
  const dealer = dealerForRound(game, game.rounds.length)
  return `
    ${phaseNote(game)}
    ${wakeNote(view.wake, view.settings.keepAwake)}
    <p class="progress" data-testid="dealer-name">${saved} of ${game.players.length} saved · dealer ${esc(dealer.name)}</p>
    <div class="player-chips" role="tablist" aria-label="Players">
      ${game.players
        .map((player, index) => {
          const mark = chipMark(game.draft[player.id], game)
          const selected = player.id === playerId
          return `<button type="button" class="player-chip" role="tab" data-action="pick-player" data-id="${esc(player.id)}" aria-selected="${selected}">
            <span class="avatar" style="background:${avatarColor(index)}">${esc(initials(player.name))}</span>
            <span class="chip-name">${esc(player.name)}</span>
            <span class="chip-score">${esc(mark)}</span>
          </button>`
        })
        .join('')}
    </div>
    ${flips > 1 ? `<p class="note">More than one Flip 7 is marked. At the table the round stops on the first.</p>` : ''}
    ${picker(draft, game, playerId)}
    ${game.mode === 'vengeance' ? takeThat(view, game, playerId) : ''}
    ${banner(view.banner)}
  `
}

function edit(view: ViewState): string {
  const game = view.game
  const model = view.edit
  if (!game || !model) return missing()
  const roundIndex = game.rounds.findIndex((roundItem) => roundItem.id === model.roundId)
  return `
    <p class="hint">Round ${roundIndex + 1}. Saving replaces only this player’s score.</p>
    ${picker(model.draft, game, model.playerId)}
    ${banner(view.banner)}
  `
}

function picker(draft: PlayerDraft, game: Game, playerId?: string): string {
  if (game.mode === 'vengeance') return vengeancePicker(draft, game, playerId)
  return classicPicker(draft)
}

function classicPicker(draft: PlayerDraft): string {
  const summary = summarize(draft)
  const locked = draft.numbers.length >= 7
  const numbers = NUMBER_VALUES.map((value) => {
    const selected = draft.numbers.includes(value)
    const disabled = locked && !selected
    return `<button type="button" class="num" style="--stripe:${stripe(value)}" data-action="number" data-n="${value}" aria-pressed="${selected}" aria-label="${selected ? `${value}, selected` : `Add ${value}`}" ${disabled ? 'disabled' : ''}>${value}</button>`
  }).join('')
  const modifiers = PLUS_MODIFIERS.map((value) => {
    const selected = draft.modifiers.includes(value)
    return `<button type="button" class="mod" data-action="modifier" data-n="${value}" aria-pressed="${selected}">+${value}</button>`
  }).join('')
  const line =
    draft.numbers.length || draft.modifiers.length || draft.double
      ? `<div class="line" aria-hidden="true">
          ${draft.numbers.map((value) => `<span class="mini" style="--stripe:${stripe(value)}">${value}</span>`).join('')}
          ${draft.modifiers.map((value) => `<span class="mini plus">+${value}</span>`).join('')}
          ${draft.double ? `<span class="mini times">×2</span>` : ''}
        </div>`
      : ''
  return `
    <div class="seg" role="group" aria-label="Entry method">
      <button type="button" data-action="mode" data-mode="cards" aria-pressed="${draft.mode === 'cards'}">Cards</button>
      <button type="button" data-action="mode" data-mode="quick" aria-pressed="${draft.mode === 'quick'}">Type total</button>
    </div>
    ${draft.bust ? `<p class="bust-banner">Bust · this round is 0. Tap a card or type a total to take that back.</p>` : ''}
    ${summary.flip7 && draft.mode === 'cards' && !draft.bust ? `<p class="flip-banner" data-testid="flip7-banner">Flip 7. The round ends and +15 is in the total.</p>` : ''}
    ${
      draft.mode === 'cards'
        ? `<div class="mods" role="group" aria-label="Modifiers">
            ${modifiers}
            <button type="button" class="mod x2" data-action="double" aria-pressed="${draft.double}">×2</button>
          </div>
          ${line}
          <div class="numbers">${numbers}</div>
          <p class="hint">Each number once. 0 still counts toward a Flip 7. Tap a picked number if it was a duplicate. ×2 doubles numbers only, then the plus cards are added.</p>`
        : `<label class="sr" for="quick-score">Round total</label>
          <input id="quick-score" class="quick" inputmode="numeric" enterkeyhint="done" placeholder="0" value="${esc(draft.quickScore)}" />
          <label class="check">
            <input id="quick-flip7" type="checkbox" ${draft.quickFlip7 ? 'checked' : ''} />
            <span>Count a Flip 7. Leave the 15 inside the total you typed.</span>
          </label>
          <p class="hint">Use this when the line is already added up. A legal card line tops out at 171.</p>`
    }
    <button type="button" class="bust-btn" data-action="bust">Bust · score 0</button>
  `
}

function vengeancePicker(draft: PlayerDraft, game: Game, playerId?: string): string {
  const summary = summarize(draft, game)
  const locked = draft.numbers.length >= 7
  const numbers = VENGEANCE_NUMBERS.map((value) => {
    const count = draft.numbers.filter((item) => item === value).length
    const selected = count > 0
    const disabled = locked && !selected
    const label = value === 0 ? '0' : value === 7 && draft.unlucky7 ? 'U7' : String(value)
    return `<button type="button" class="num${value === 0 ? ' zero' : ''}" style="--stripe:${stripe(value)}" data-action="number" data-n="${value}" aria-pressed="${selected}" aria-label="${value === 0 ? 'The Zero' : `Add ${value}`}" ${disabled ? 'disabled' : ''}>${count > 1 ? `${label}×${count}` : label}</button>`
  }).join('')
  const modifiers = VENGEANCE_PENALTIES.map((value) => {
    const selected = draft.modifiers.includes(value)
    return `<button type="button" class="mod minus" data-action="modifier" data-n="${value}" aria-pressed="${selected}">−${value}</button>`
  }).join('')
  const line =
    draft.numbers.length || draft.modifiers.length || draft.halve
      ? `<div class="line" aria-hidden="true">
          ${draft.numbers
            .map((value) => `<span class="mini" style="--stripe:${stripe(value)}">${value === 0 ? '0' : value === 7 && draft.unlucky7 ? 'U7' : value}</span>`)
            .join('')}
          ${draft.modifiers.map((value) => `<span class="mini plus">−${value}</span>`).join('')}
          ${draft.halve ? `<span class="mini times">÷2</span>` : ''}
        </div>`
      : ''
  const penalty = draft.flip7PenaltyTargetId != null
  return `
    <div class="seg" role="group" aria-label="Entry method">
      <button type="button" data-action="mode" data-mode="cards" aria-pressed="${draft.mode === 'cards'}">Cards</button>
      <button type="button" data-action="mode" data-mode="quick" aria-pressed="${draft.mode === 'quick'}">Type total</button>
    </div>
    ${draft.bust ? `<p class="bust-banner">Bust · this round is 0. Tap a card or type a total to take that back.</p>` : ''}
    ${summary.flip7 && draft.mode === 'cards' && !draft.bust ? `<p class="flip-banner" data-testid="flip7-banner">Flip 7. ${penalty ? 'The 15 is given to someone else.' : 'The round ends and +15 is in the total.'}</p>` : ''}
    ${
      draft.mode === 'cards'
        ? `<div class="mods" role="group" aria-label="Penalties">
            ${modifiers}
            <button type="button" class="mod x2" data-action="halve" aria-pressed="${draft.halve === true}">÷2</button>
          </div>
          ${line}
          <div class="numbers">${numbers}</div>
          <p class="hint">Numbers are 0–13. 0 is The Zero. A second 13 is Lucky 13. Tap a number you already have if it was a duplicate. ÷2 rounds down, then the minus cards come off. The total cannot go below 0${game.brutal ? ' unless Brutal is on' : ''}.</p>
          <div class="take-row">
            <button type="button" class="btn ghost" data-action="unlucky">Unlucky 7</button>
            <button type="button" class="btn ghost" data-action="open-take" data-take="steal">Steal</button>
            <button type="button" class="btn ghost" data-action="open-take" data-take="swap">Swap</button>
            <button type="button" class="btn ghost" data-action="open-take" data-take="discard">Discard</button>
          </div>
          ${
            summary.flip7 && game.brutal
              ? `<div class="seg" role="group" aria-label="Flip 7 bonus">
                  <button type="button" data-action="flip-choice" data-choice="bonus" aria-pressed="${!penalty}">Take +15</button>
                  <button type="button" data-action="flip-choice" data-choice="penalty" aria-pressed="${penalty}">Give −15</button>
                </div>
                ${
                  penalty
                    ? `<div class="recent">${game.players
                        .filter((player) => player.id !== playerId)
                        .map(
                          (player) =>
                            `<button type="button" class="pill${draft.flip7PenaltyTargetId === player.id ? ' is-on' : ''}" data-action="penalty-target" data-id="${esc(player.id)}">${esc(player.name)}</button>`,
                        )
                        .join('')}</div>`
                    : ''
                }`
              : ''
          }`
        : `<label class="sr" for="quick-score">Round total</label>
          <input id="quick-score" class="quick" inputmode="${game.brutal ? 'text' : 'numeric'}" enterkeyhint="done" placeholder="0" value="${esc(draft.quickScore)}" />
          <label class="check">
            <input id="quick-flip7" type="checkbox" ${draft.quickFlip7 ? 'checked' : ''} />
            <span>Count a Flip 7. Leave the 15 inside the total you typed.</span>
          </label>
          <p class="hint">Use this when the line is already added up, or when a take-that result is easier to type than to rebuild.</p>`
    }
    <button type="button" class="bust-btn" data-action="bust">Bust · score 0</button>
  `
}

function takeThat(view: ViewState, game: Game, playerId: string): string {
  const take = view.take
  if (!take) return ''
  const cards = (id: string) => pieceButtons(game.draft[id], id, take.kind)
  if (take.kind === 'swap') {
    return `<section class="take-panel" data-testid="take-panel">
      <h2>Swap two cards</h2>
      <p class="hint">${take.piece ? 'Pick the card to swap with.' : 'Pick the first card.'}</p>
      ${game.players.map((player) => `<h3>${esc(player.name)}</h3>${cards(player.id)}`).join('')}
      <button type="button" class="btn ghost wide" data-action="close-take">Done</button>
    </section>`
  }
  const others = game.players.filter((player) => (take.kind === 'steal' ? player.id !== playerId : true))
  return `<section class="take-panel" data-testid="take-panel">
    <h2>${take.kind === 'steal' ? 'Steal a card' : 'Discard a card'}</h2>
    ${others.map((player) => `<h3>${esc(player.name)}</h3>${cards(player.id)}`).join('')}
    <button type="button" class="btn ghost wide" data-action="close-take">Done</button>
  </section>`
}

function pieceButtons(draft: PlayerDraft | undefined, playerId: string, kind: 'steal' | 'swap' | 'discard'): string {
  if (!draft || draft.bust) return `<p class="hint">No face-up cards.</p>`
  const numbers = draft.numbers
    .map(
      (value, index) =>
        `<button type="button" class="pill" data-action="take-card" data-take="${kind}" data-id="${esc(playerId)}" data-piece="n:${index}">${value === 0 ? 'Zero' : value === 7 && draft.unlucky7 ? 'Unlucky 7' : value}</button>`,
    )
    .join('')
  const modifiers = draft.modifiers
    .map(
      (value) =>
        `<button type="button" class="pill" data-action="take-card" data-take="${kind}" data-id="${esc(playerId)}" data-piece="m:${value}">−${value}</button>`,
    )
    .join('')
  const halve = draft.halve
    ? `<button type="button" class="pill" data-action="take-card" data-take="${kind}" data-id="${esc(playerId)}" data-piece="h">÷2</button>`
    : ''
  const all = `${numbers}${modifiers}${halve}`
  return all ? `<div class="recent">${all}</div>` : `<p class="hint">No face-up cards.</p>`
}

function board(game: Game, editable: boolean): string {
  const rows = standings(game)
  const evaluation = evaluate(game)
  const rounds = game.rounds
  const modeLine =
    game.mode === 'vengeance' ? (game.brutal ? 'With a Vengeance · Brutal' : 'With a Vengeance') : 'Classic'
  return `
    ${phaseNote(game)}
    <p class="hint" data-testid="mode-label">${modeLine}</p>
    <ol class="standings" data-testid="standings">
      ${rows
        .map((row) => {
          const dealer = game.status === 'active' && dealerForRound(game, game.rounds.length).id === row.player.id
          return `<li class="standing${row.leading ? ' is-leader' : ''}">
            <span class="rank">${row.rank}</span>
            <span class="avatar" style="background:${avatarColor(row.seat)}">${esc(initials(row.player.name))}</span>
            <span class="standing-copy">
              <strong>${esc(row.player.name)}</strong>
              <small>${esc(gapLabel(row.gap))}${row.leading ? ' · leading' : ''}</small>
            </span>
            ${dealer ? `<span class="dealer-pill">Dealer</span>` : ''}
            <b>${row.total}</b>
          </li>`
        })
        .join('')}
    </ol>
    ${
      rounds.length
        ? `<h2>Round by round</h2>
          <div class="table-scroll">
            <table class="sheet-table">
              <thead>
                <tr>
                  <th>Player</th>
                  ${rounds.map((_, index) => `<th>R${index + 1}</th>`).join('')}
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                ${game.players
                  .map((player) => {
                    const total = evaluation.totals.get(player.id) ?? 0
                    const cells = rounds
                      .map((roundItem) => {
                        const entry = roundItem.entries.find((item) => item.playerId === player.id)
                        if (!entry) return `<td>—</td>`
                        const dealer = roundItem.dealerId === player.id
                        const klass = entry.bust ? 'bust' : entry.flip7 ? 'f7' : ''
                        return `<td class="${klass}">${esc(entryLabel(entry))}${entry.flip7 ? '<span class="f7-mark">F7</span>' : ''}${dealer ? '<span class="dealer-mark">D</span>' : ''}</td>`
                      })
                      .join('')
                    return `<tr><th>${esc(player.name)}</th>${cells}<td class="total">${total}</td></tr>`
                  })
                  .join('')}
              </tbody>
            </table>
          </div>
          <p class="hint">F7 is a Flip 7. D is the dealer that round. Busts score nothing.</p>`
        : `<p class="empty">No rounds yet. The first deal is still open.</p>`
    }
    ${
      editable && rounds.length
        ? `<h2>Change a score</h2>
          <div class="edit-list">
            ${rounds
              .map((roundItem, index) => {
                const dealer = game.players.find((player) => player.id === roundItem.dealerId)?.name ?? 'Dealer'
                const entries = game.players
                  .map((player) => {
                    const entry = roundItem.entries.find((item) => item.playerId === player.id)
                    if (!entry) return ''
                    return `<button type="button" class="row-btn" data-action="edit-entry" data-round="${esc(roundItem.id)}" data-player="${esc(player.id)}">
                      <span>${esc(player.name)}</span>
                      <strong>${esc(entry.bust ? 'Bust' : entry.flip7 ? `${entry.score} · Flip 7` : String(entry.score))}</strong>
                    </button>`
                  })
                  .join('')
                return `<section><h3>Round ${index + 1} · ${esc(dealer)} dealt</h3>${entries}</section>`
              })
              .join('')}
          </div>
          <button type="button" class="btn ghost wide" data-action="undo">Undo round ${rounds.length}</button>`
        : ''
    }
  `
}

function winner(game: Game): string {
  const evaluation = evaluate(game)
  const rows = standings(game)
  const names = evaluation.leaderIds
    .map((id) => game.players.find((player) => player.id === id)?.name)
    .filter((name): name is string => Boolean(name))
  const title = names.length === 1 ? `${names[0]} takes the table` : `${joinNames(names)} tie`
  return `
    <section class="winner">
      <p class="kicker dark">Target ${game.target}</p>
      <h2 data-testid="winner-name">${esc(title)}</h2>
      <p class="winner-score">${evaluation.max}</p>
      <ol class="standings">
        ${rows
          .map(
            (row) => `<li class="standing${row.leading ? ' is-leader' : ''}">
              <span class="rank">${row.rank}</span>
              <span class="standing-copy"><strong>${esc(row.player.name)}</strong><small>${row.total} points</small></span>
            </li>`,
          )
          .join('')}
      </ol>
      <p class="hint">Rematch keeps the seats and the target. The deal passes to the next player.</p>
    </section>
  `
}

function history(view: ViewState): string {
  const games = [...view.games]
    .filter((game) => view.historyFilter === 'all' || gameMode(game) === view.historyFilter)
    .sort((a, b) => b.updatedAt - a.updatedAt)
  const stats = computeStats(games)
  const statBlocks = stats.length
    ? `<ul class="stats">${stats
        .map(
          (row) => `<li>
            <strong>${esc(row.name)}</strong>
            <span>${row.wins} ${row.wins === 1 ? 'win' : 'wins'} in ${row.games}</span>
            <span>Best round ${row.highestRound}</span>
            <span>${row.flip7s} Flip 7${row.flip7s === 1 ? '' : 's'}</span>
            <span>Busts ${row.busts} of ${row.rounds} · ${percent(row.bustRate)}</span>
          </li>`,
        )
        .join('')}</ul>`
    : `<p class="empty">Stats show up after the first round is saved.</p>`
  const list = games.length
    ? games
        .map((game) => {
          const label =
            game.status === 'complete'
              ? winnerName(game)
              : game.status === 'active'
                ? 'In progress'
                : 'Left unfinished'
          const total = Math.max(...game.players.map((player) => evaluate(game).totals.get(player.id) ?? 0))
          const modeName = game.mode === 'vengeance' ? (game.brutal ? 'Vengeance · Brutal' : 'Vengeance') : 'Classic'
          return `<button type="button" class="menu-btn" data-action="open-game" data-id="${esc(game.id)}">
            <span><strong>${esc(label)}</strong><small>${esc(modeName)} · ${esc(formatWhen(game.updatedAt))} · ${game.rounds.length} rounds · to ${game.target}${game.status === 'complete' ? ` · ${total}` : ''}</small></span>
            <span aria-hidden="true">›</span>
          </button>`
        })
        .join('')
    : `<p class="empty">Finished games land here. Nobody is signed in, and nothing is uploaded.</p>`
  return `
    <div class="seg three" role="group" aria-label="Filter by game">
      <button type="button" data-action="history-filter" data-filter="all" aria-pressed="${view.historyFilter === 'all'}">All</button>
      <button type="button" data-action="history-filter" data-filter="classic" aria-pressed="${view.historyFilter === 'classic'}">Classic</button>
      <button type="button" data-action="history-filter" data-filter="vengeance" aria-pressed="${view.historyFilter === 'vengeance'}">Vengeance</button>
    </div>
    <h2>Players</h2>${statBlocks}<h2>Games</h2><div class="menu">${list}</div>`
}

function gameMode(game: Game): GameMode {
  return game.mode === 'vengeance' ? 'vengeance' : 'classic'
}

function rules(target: number, vengeanceFirst = false): string {
  return `
    <p class="lede">Count a line in this order. Action cards never add points.</p>
    <ol class="steps">
      <li><strong>Add the number cards.</strong> They run from 0 to 12. Zero adds nothing, and it still counts as one of the seven.</li>
      <li><strong>×2 doubles that sum only.</strong> It does not double plus cards or the Flip 7 bonus. ×2 with no numbers is worth 0.</li>
      <li><strong>Add +2, +4, +6, +8, and +10.</strong> You can stay on a plus card alone and keep those points.</li>
      <li><strong>Seven different numbers is a Flip 7.</strong> The round ends for the table, and that line scores 15 more.</li>
    </ol>
    <h2>Busts</h2>
    <p>A second copy of a number you already have busts the round. The score is 0, modifiers included. Freeze, Flip Three, and Second Chance are not written down. If a Second Chance saved the line, enter the cards that stayed.</p>
    <h2>Winning</h2>
    <p>The game ends at the end of the round in which someone reaches ${target}. The highest total wins, even if more than one player crossed the target. If players share that top score, deal another round until one person is ahead.</p>
    <h2>Check the math</h2>
    <ul class="examples">
      <li><span>11, 5, 12 and +4</span><b>32</b></li>
      <li><span>0, 1, 3, 5, 7, 9, 12 with ×2 and +6</span><b>95</b></li>
      <li><span>3, 5, 7, 10, 11 with ×2</span><b>72</b></li>
      <li><span>Those numbers with +10 instead</span><b>46</b></li>
    </ul>
    <p class="fine">Dealer passes to the next seat each round. Checked against The Op’s Flip 7 FAQ and ruleset 3.1.</p>
    ${vengeanceRules(target, vengeanceFirst)}
  `
}

function vengeanceRules(target: number, first: boolean): string {
  return `
    <h2>${first ? 'This table: ' : ''}With a Vengeance</h2>
    <p>Numbers run from 0 through 13. There is one Zero, and one of the 7s and one of the 13s are special. Penalties are −2, −4, −6, −8, −10, and ÷2, one of each. Action cards are not points; Steal, Swap, and Discard change the lines before you score.</p>
    <ol class="steps">
      <li><strong>Add the number cards.</strong> The Zero is worth 0 and counts toward seven cards.</li>
      <li><strong>÷2 cuts that sum in half</strong> and rounds down. It does not touch the minus cards or the 15.</li>
      <li><strong>Subtract the minus cards.</strong> In the standard game the result stops at 0.</li>
      <li><strong>Seven number cards is a Flip 7.</strong> The round ends and that line scores 15 more. Two 13s both count when Lucky 13 is in the line.</li>
    </ol>
    <h2>Special cards</h2>
    <p>The Zero makes the round 0 unless that line is a Flip 7, and an active player holding it must keep hitting. Unlucky 7 throws away every other number and penalty and keeps the 7; receiving it does not bust, even if a 7 was already there. A later 7 does. Lucky 13 allows one extra 13. A third 13 busts.</p>
    <h2>Check the math</h2>
    <ul class="examples">
      <li><span>48, then ÷2 and −4, with Flip 7</span><b>35</b></li>
      <li><span>62, then ÷2 and −4</span><b>27</b></li>
      <li><span>65 on a Flip 7</span><b>80</b></li>
      <li><span>49, then ÷2 and −6</span><b>18</b></li>
    </ul>
    <p>The race is still to ${target}. The highest total wins. Ruleset Edition 1 does not say what a tie for that top score does, so this app keeps dealing until one player is strictly ahead, the same way Classic’s publisher FAQ settles a tie.</p>
    <p class="fine">Brutal mode, printed in the same rulebook, lets a round go below zero and lets a Flip 7 be −15 for another player instead of +15 for you. Checked against The Op’s With a Vengeance FAQ and ruleset edition 1.</p>
  `
}

function settings(view: ViewState): string {
  const awake = view.settings.keepAwake
  const wakeCopy =
    view.wake === 'active'
      ? 'The screen stays on during a game.'
      : view.wake === 'fallback'
        ? 'Wake lock was blocked. A silent video is holding the screen as a fallback.'
        : view.wake === 'denied' || view.wake === 'unsupported'
          ? 'This browser did not allow a wake lock. Turn off sleep for the sitting, or tap the page once and try again.'
          : 'The screen can sleep while you are between games.'
  return `
    <button type="button" class="switch-row" data-action="toggle-awake" role="switch" aria-checked="${awake}">
      <span><strong>Keep the screen awake</strong><small>${esc(wakeCopy)}</small></span>
      <span class="switch${awake ? ' on' : ''}" aria-hidden="true"><i></i></span>
    </button>
    <h2>Backup</h2>
    <p class="hint">The file is a JSON copy of every game and setting stored here.</p>
    <button type="button" class="btn ink wide" data-action="export">Export backup</button>
    <button type="button" class="btn ghost wide" data-action="import-pick">Import backup</button>
    <input id="import-file" type="file" accept="application/json,.json" hidden />
    <h2>Erase</h2>
    <p class="hint">Reset deletes names, games, and settings on this phone.</p>
    <button type="button" class="btn danger wide" data-action="reset">Reset this phone</button>
    ${banner(view.banner)}
    <p class="fine">No account, no analytics, and no network calls. The database name on this device is flip7.</p>
  `
}

function dock(view: ViewState): string {
  if (view.booting || view.fatal) return ''
  if (view.screen === 'setup') {
    return dockShell(
      `<p class="dock-detail">${view.setup.players.length} players · target ${esc(view.setup.targetText || '200')}</p>
       <button type="button" class="btn primary" data-action="primary">Deal the first round</button>`,
    )
  }
  if (view.screen === 'round' && view.game) {
    const game = view.game
    const playerId = view.roundPlayerId && game.draft[view.roundPlayerId] ? view.roundPlayerId : game.players[0].id
    const draft = game.draft[playerId] ?? freshPlayerDraft()
    const summary = summarize(draft, game)
    const name = game.players.find((player) => player.id === playerId)?.name ?? 'player'
    let label = `Save ${name}`
    if (draft.committed) {
      const open = game.players.find((player) => player.id !== playerId && !game.draft[player.id]?.committed)
      label = open ? `Next · ${open.name}` : 'Lock in round'
    }
    return dockShell(
      `<p class="dock-kicker">Round total</p>
       <p class="dock-total" data-testid="live-total" aria-live="polite">${esc(summary.total)}</p>
       <p class="dock-detail">${esc(summary.detail)}</p>
       <button type="button" class="btn primary" data-action="primary">${esc(label)}</button>`,
      true,
    )
  }
  if (view.screen === 'edit' && view.edit) {
    const summary = summarize(view.edit.draft, view.game)
    return dockShell(
      `<p class="dock-kicker">Updated total</p>
       <p class="dock-total" data-testid="live-total">${esc(summary.total)}</p>
       <p class="dock-detail">${esc(summary.detail)}</p>
       <button type="button" class="btn primary" data-action="primary">Save change</button>`,
      true,
    )
  }
  if (view.screen === 'board' && view.game && view.game.status !== 'abandoned') {
    const game = view.game
    const phase = evaluate(game).phase
    const dirty = game.players.some((player) => game.draft[player.id]?.committed)
    const label =
      phase === 'complete'
        ? 'See the winner'
        : dirty
          ? 'Back to this round'
          : phase === 'tiebreak'
            ? 'Deal the tiebreak'
            : game.rounds.length === 0
              ? 'Start round 1'
              : `Deal round ${game.rounds.length + 1}`
    return dockShell(`<button type="button" class="btn primary" data-action="primary">${esc(label)}</button>`)
  }
  if (view.screen === 'winner' && view.game?.status === 'complete') {
    const blocked = view.active && view.active.id !== view.game.id
    return dockShell(
      `<button type="button" class="btn primary" data-action="primary" ${blocked ? 'disabled' : ''}>Rematch</button>
       <button type="button" class="btn ghost" data-action="goto-board">Fix a score</button>
       ${blocked ? `<p class="dock-detail">Finish the game in progress before a rematch.</p>` : ''}`,
    )
  }
  return ''
}

function dockShell(inner: string, split = false): string {
  return `<footer class="dock"><div class="dock-inner${split ? ' split' : ''}">${inner}</div></footer>`
}

function modal(view: ViewState): string {
  const sheet = view.sheet
  if (!sheet) return ''
  let title = ''
  let copy = ''
  let actions = ''
  if (sheet.kind === 'duplicate') {
    title = `Another ${sheet.number}?`
    copy = `A second ${sheet.number} busts the round. The score becomes 0.`
    actions = `
      <button type="button" class="btn danger" data-action="confirm-bust">Bust</button>
      <button type="button" class="btn ghost" data-action="remove-number">Remove ${sheet.number}</button>
      <button type="button" class="btn ghost" data-action="dismiss">Keep it</button>`
  } else if (sheet.kind === 'undo') {
    const round = view.game?.rounds.length ?? 0
    title = `Undo round ${round}?`
    copy = 'This drops the last round for every player. Earlier rounds stay put.'
    actions = `
      <button type="button" class="btn danger" data-action="confirm-undo">Undo round</button>
      <button type="button" class="btn ghost" data-action="dismiss">Keep it</button>`
  } else if (sheet.kind === 'abandon') {
    title = 'Abandon this game?'
    copy = 'The scores stay in History, and nobody is marked the winner.'
    actions = `
      <button type="button" class="btn danger" data-action="confirm-abandon">Abandon and start</button>
      <button type="button" class="btn ghost" data-action="dismiss">Keep playing</button>`
  } else if (sheet.kind === 'reset') {
    title = 'Erase everything on this phone?'
    copy = 'Games, names, and settings stored here are deleted.'
    actions = `
      <button type="button" class="btn danger" data-action="confirm-reset">Erase</button>
      <button type="button" class="btn ghost" data-action="dismiss">Cancel</button>`
  } else if (sheet.kind === 'import') {
    const count = view.pendingImport?.games.length ?? 0
    title = 'Replace this phone’s games?'
    copy = `The backup has ${count} ${count === 1 ? 'game' : 'games'}. Importing replaces what is stored here.`
    actions = `
      <button type="button" class="btn primary" data-action="confirm-import">Import</button>
      <button type="button" class="btn ghost" data-action="dismiss">Cancel</button>`
  }
  return `
    <div class="modal-back" data-action="dismiss">
      <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="dialog-title" data-action="noop">
        <h2 id="dialog-title">${esc(title)}</h2>
        <p>${esc(copy)}</p>
        ${actions}
      </div>
    </div>
  `
}

function phaseNote(game: Game): string {
  const evaluation = evaluate(game)
  if (evaluation.phase !== 'tiebreak') return ''
  const names = evaluation.leaderIds
    .map((id) => game.players.find((player) => player.id === id)?.name)
    .filter((name): name is string => Boolean(name))
  return `<p class="note">${esc(joinNames(names))} are tied at ${evaluation.max}. Deal another round until one of them is ahead.</p>`
}

function wakeNote(wake: WakeState, keepAwake: boolean): string {
  if (!keepAwake || wake === 'active' || wake === 'off') return ''
  return `<p class="note warn">The screen may sleep. Allow wake lock, or switch off auto-sleep for this sitting.</p>`
}

function phaseKicker(game: Game): string {
  const evaluation = evaluate(game)
  if (game.status === 'abandoned') return 'Left unfinished'
  if (evaluation.phase === 'complete') return 'Final'
  if (evaluation.phase === 'tiebreak') return 'Tiebreak'
  if (game.rounds.length === 0) return 'No rounds yet'
  return `After round ${game.rounds.length}`
}

function winnerName(game: Game): string {
  const names = game.winnerIds
    .map((id) => game.players.find((player) => player.id === id)?.name)
    .filter((name): name is string => Boolean(name))
  return names.length ? `${joinNames(names)} won` : 'Finished'
}

function chipMark(draft: PlayerDraft | undefined, game?: Game): string {
  if (!draft?.committed) return '·'
  if (draft.bust) return 'Bust'
  const built = entryFromDraft('x', draft, { mode: game?.mode, brutal: game?.brutal })
  if ('error' in built) return '·'
  return built.flip7 ? `${built.score}·7` : String(built.score)
}

function committedFlip7(draft: PlayerDraft | undefined, game?: Game): boolean {
  if (!draft?.committed || draft.bust) return false
  const built = entryFromDraft('x', draft, { mode: game?.mode, brutal: game?.brutal })
  return !('error' in built) && built.flip7
}

export function summarize(draft: PlayerDraft, game?: Game | null): Summary {
  const brutal = game?.mode === 'vengeance' && game.brutal === true
  if (draft.bust) return { total: '0', detail: 'Bust', flip7: false }
  if (draft.mode === 'quick') {
    const text = draft.quickScore.trim()
    const pattern = brutal ? /^-?\d+$/ : /^\d+$/
    if (!pattern.test(text)) return { total: '—', detail: 'Type the round total', flip7: false }
    return {
      total: String(Number(text)),
      detail: draft.quickFlip7 ? 'Typed total, Flip 7 included' : 'Typed total',
      flip7: draft.quickFlip7,
    }
  }
  if (game?.mode === 'vengeance') {
    const hand = {
      numbers: draft.numbers,
      modifiers: draft.modifiers,
      halve: draft.halve === true,
      bust: false,
      waiveBonus: brutal && typeof draft.flip7PenaltyTargetId === 'string' && draft.flip7PenaltyTargetId.length > 0,
      brutal,
    }
    if (hand.numbers.length === 0 && hand.modifiers.length === 0 && !hand.halve) {
      return { total: '0', detail: 'Tap the cards in the line', flip7: false }
    }
    const problem = vengeanceError(hand)
    if (problem) return { total: '—', detail: problem, flip7: false }
    const score = scoreVengeance(hand)
    return { total: String(score.total), detail: vengeanceFormula(hand, score), flip7: score.flip7 }
  }
  const hand = {
    numbers: draft.numbers,
    modifiers: draft.modifiers,
    double: draft.double,
    bust: false,
  }
  if (hand.numbers.length === 0 && hand.modifiers.length === 0 && !hand.double) {
    return { total: '0', detail: 'Tap the cards in the line', flip7: false }
  }
  const problem = handError(hand)
  if (problem) return { total: '—', detail: problem, flip7: false }
  const score = scoreHand(hand)
  return { total: String(score.total), detail: formula(hand, score), flip7: score.flip7 }
}

function banner(text: string | null): string {
  return text ? `<p class="alert" role="alert">${esc(text)}</p>` : ''
}

function missing(): string {
  return `<p class="empty">That game isn’t on this phone.</p><button type="button" class="btn primary" data-action="goto-home">Home</button>`
}
