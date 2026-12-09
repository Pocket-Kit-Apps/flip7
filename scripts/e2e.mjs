import { mkdir } from 'node:fs/promises'
import puppeteer from 'puppeteer-core'

const base = process.env.FLIP7_URL ?? 'http://127.0.0.1:4391/flip7/'
const out = '/opt/cursor/artifacts'
await mkdir(out, { recursive: true })

const browser = await puppeteer.launch({
  executablePath: '/usr/local/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
})

const page = await browser.newPage()
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })

async function text() {
  return page.evaluate(() => document.body.innerText)
}
async function see(snippet) {
  const body = await text()
  if (!body.includes(snippet)) throw new Error(`Missing “${snippet}”\n${body.slice(0, 800)}`)
}
async function add(name) {
  await page.click('#new-name', { clickCount: 3 })
  await page.type('#new-name', name)
  await page.click('#add-player button[type="submit"]')
  await see(name)
}
async function reachable(selector) {
  const ok = await page.evaluate((sel) => {
    const el = document.querySelector(sel)
    if (!el) return false
    const inDock = Boolean(el.closest('.dock'))
    const dock = document.querySelector('.dock')
    const limit = (dock?.getBoundingClientRect().top ?? window.innerHeight) - 8
    if (!inDock) el.scrollIntoView({ block: 'center' })
    let rect = el.getBoundingClientRect()
    if (!inDock && rect.bottom > limit) {
      window.scrollBy(0, rect.bottom - limit + 12)
      rect = el.getBoundingClientRect()
    }
    const top = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
    return top === el || Boolean(top?.closest(sel))
  }, selector)
  if (!ok) throw new Error(`Not tappable: ${selector}`)
}
async function tap(selector) {
  await page.evaluate((sel) => {
    const el = document.querySelector(sel)
    if (!el) throw new Error(`Missing ${sel}`)
    el.scrollIntoView({ block: 'center' })
    el.click()
  }, selector)
}
async function numbers(values) {
  for (const value of values) await tap(`[data-action="number"][data-n="${value}"]`)
}
async function save() {
  await tap('[data-action="primary"]')
}
async function quick(total) {
  await tap('[data-action="mode"][data-mode="quick"]')
  await page.click('#quick-score')
  await page.type('#quick-score', String(total))
  await see(String(total))
  await save()
}

try {
  await page.goto(base, { waitUntil: 'networkidle0' })
  await see('New game')
  await page.click('[data-action="new-game"]')
  await see('Who’s at the table')
  for (const name of ['Mina', 'Jules', 'Sam', 'Rio']) await add(name)
  await page.screenshot({ path: `${out}/flip7-setup.png` })
  await page.click('#add-player button[type="submit"]')
  await see('Type a name first')
  await add('Mina')
  await see('already seated')

  await save()
  await see('Mina deals')
  await reachable('[data-action="number"][data-n="12"]')
  await reachable('[data-action="modifier"][data-n="10"]')
  await reachable('[data-action="bust"]')
  await reachable('[data-action="primary"]')
  await page.evaluate(() => window.scrollTo(0, 0))
  await numbers([0, 1, 2, 3, 4, 5, 12])
  await tap('[data-action="modifier"][data-n="10"]')
  await tap('[data-action="double"]')
  await see('Flip 7')
  const total = await page.$eval('[data-testid="live-total"]', (el) => el.textContent.trim())
  if (total !== '79') throw new Error(`Expected live total 79, got ${total}`)
  await page.waitForFunction(() => !document.querySelector('.toast'), { timeout: 4000 }).catch(() => undefined)
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: `${out}/flip7-round-entry.png` })

  await save()
  await tap('[data-action="bust"]')
  await see('Jules busts')
  await numbers([11, 5, 12])
  await tap('[data-action="modifier"][data-n="4"]')
  const sam = await page.$eval('[data-testid="live-total"]', (el) => el.textContent.trim())
  if (sam !== '32') throw new Error(`Expected Sam’s 32, got ${sam}`)
  await save()
  await quick(18)
  await see('Lock in round')
  await save()
  await see('Scoreboard')
  await see('Mina')
  await see('79')
  await page.waitForFunction(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('flip7')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const games = await new Promise((resolve, reject) => {
      const request = db.transaction('games', 'readonly').objectStore('games').getAll()
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    return games.some((game) => game.rounds?.length > 0)
  })

  await page.reload({ waitUntil: 'networkidle0' })
  await see('Scoreboard')
  await see('79')

  await save()
  await quick(90)
  await quick(110)
  await quick(70)
  await quick(40)
  await see('Lock in round')
  await save()
  await see('169')
  await see('leading')
  await see('Dealer')
  await page.waitForFunction(() => !document.querySelector('.toast'), { timeout: 4000 }).catch(() => undefined)
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: `${out}/flip7-scoreboard.png` })

  await save()
  await quick(50)
  await quick(40)
  await quick(110)
  await quick(30)
  await see('Lock in round')
  await save()
  await see('Mina takes the table')
  await see('219')
  await page.evaluate(() => window.scrollTo(0, 0))
  await new Promise((resolve) => setTimeout(resolve, 500))
  await page.screenshot({ path: `${out}/flip7-winner.png` })

  await page.reload({ waitUntil: 'networkidle0' })
  await see('Mina won')

  const manifest = await page.evaluate(async () => {
    const link = document.querySelector('link[rel="manifest"]')
    const response = await fetch(link.href)
    return { href: link.href, status: response.status, body: await response.json() }
  })
  if (manifest.body.scope !== '/flip7/' || manifest.body.start_url !== '/flip7/') {
    throw new Error(`Bad manifest ${JSON.stringify(manifest.body)}`)
  }
  if (!manifest.body.icons.some((icon) => icon.sizes === '512x512' && icon.purpose === 'maskable')) {
    throw new Error('Manifest is missing the maskable 512 icon')
  }

  await page.waitForFunction(async () => {
    const reg = await navigator.serviceWorker?.ready
    return reg?.active?.state === 'activated'
  })
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope)
  if (!scope.endsWith('/flip7/')) throw new Error(`SW scope ${scope}`)

  await page.setOfflineMode(true)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForFunction(
    () => document.body.innerText.includes('New game') || document.body.innerText.includes("Can't save"),
    { timeout: 8000 },
  )
  await see('New game')
  await page.click('[data-action="new-game"]')
  await add('Offline')
  await see('Offline')
  console.log('e2e ok')
} finally {
  await browser.close()
}
