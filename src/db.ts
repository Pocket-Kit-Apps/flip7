import { demoteExtraActive, parseGame, parseSettings } from './game'
import type { Backup, Game, Settings } from './types'

const DB_NAME = 'flip7'
const DB_VERSION = 1

let opening: Promise<IDBDatabase> | null = null
let writeChain: Promise<void> = Promise.resolve()

function openDatabase(): Promise<IDBDatabase> {
  if (opening) return opening
  opening = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains('games')) db.createObjectStore('games', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => {
      opening = null
      reject(request.error ?? new Error('Could not open flip7.'))
    }
  })
  return opening
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error ?? new Error('Storage write failed.'))
    transaction.onabort = () => reject(transaction.error ?? new Error('Storage write aborted.'))
  })
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Storage read failed.'))
  })
}

function enqueue(task: () => Promise<void>): Promise<void> {
  const run = writeChain.then(task, task)
  writeChain = run.then(
    () => undefined,
    () => undefined,
  )
  return run
}

export async function loadAll(): Promise<{ games: Game[]; settings: Settings }> {
  const db = await openDatabase()
  const transaction = db.transaction(['games', 'meta'], 'readonly')
  const gamesRequest = requestToPromise(transaction.objectStore('games').getAll())
  const settingsRequest = requestToPromise(transaction.objectStore('meta').get('settings'))
  const [rawGames, settingsRow] = await Promise.all([gamesRequest, settingsRequest])
  await transactionDone(transaction)
  const games: Game[] = []
  for (const raw of rawGames) {
    const game = parseGame(raw)
    if (game) games.push(game)
  }
  games.sort((a, b) => b.updatedAt - a.updatedAt)
  const settings = parseSettings(
    settingsRow && typeof settingsRow === 'object' && 'value' in settingsRow ? settingsRow.value : undefined,
  )
  return { games: demoteExtraActive(games), settings }
}

export function saveGame(game: Game): Promise<void> {
  return enqueue(async () => {
    const db = await openDatabase()
    const transaction = db.transaction('games', 'readwrite')
    transaction.objectStore('games').put(game)
    await transactionDone(transaction)
  })
}

export function saveSettings(settings: Settings): Promise<void> {
  return enqueue(async () => {
    const db = await openDatabase()
    const transaction = db.transaction('meta', 'readwrite')
    transaction.objectStore('meta').put({ key: 'settings', value: settings })
    await transactionDone(transaction)
  })
}

export function replaceAll(backup: Backup): Promise<void> {
  return enqueue(async () => {
    const db = await openDatabase()
    const transaction = db.transaction(['games', 'meta'], 'readwrite')
    const games = transaction.objectStore('games')
    games.clear()
    for (const game of backup.games) games.put(game)
    transaction.objectStore('meta').put({ key: 'settings', value: backup.settings })
    await transactionDone(transaction)
  })
}

export function resetDatabase(): Promise<void> {
  return enqueue(async () => {
    const db = await openDatabase()
    db.close()
    opening = null
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(DB_NAME)
      request.onsuccess = () => resolve()
      request.onerror = () => reject(request.error ?? new Error('Could not erase flip7.'))
      request.onblocked = () => reject(new Error('Storage is still open in another tab.'))
    })
  })
}
