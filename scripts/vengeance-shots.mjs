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

async function see(snippet) {
  const body = await page.evaluate(() => document.body.innerText)
  if (!body.includes(snippet)) throw new Error(`Missing “${snippet}”\n${body.slice(0, 700)}`)
}
async function tap(selector) {
  await page.evaluate((sel) => {
    const el = document.querySelector(sel)
    if (!el) throw new Error(`Missing ${sel}`)
    el.scrollIntoView({ block: 'center' })
    el.click()
  }, selector)
}
async function add(name) {
  await page.click('#new-name', { clickCount: 3 })
  await page.type('#new-name', name)
  await page.click('#add-player button[type="submit"]')
  await see(name)
}

try {
  await page.goto(base, { waitUntil: 'networkidle0' })
  await page.click('[data-action="new-game"]')
  await tap('[data-action="ruleset"][data-ruleset="vengeance"]')
  await see('Brutal mode')
  for (const name of ['Mina', 'Jules', 'Sam']) await add(name)
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: `${out}/vengeance-setup.png` })

  await tap('[data-action="primary"]')
  await see('Mina deals')
  for (const value of [13, 12, 9, 6, 4, 3, 1]) await tap(`[data-action="number"][data-n="${value}"]`)
  await tap('[data-action="modifier"][data-n="4"]')
  await tap('[data-action="halve"]')
  await see('Flip 7')
  const total = await page.$eval('[data-testid="live-total"]', (el) => el.textContent.trim())
  if (total !== '35') throw new Error(`Expected 35, got ${total}`)
  await page.waitForFunction(() => !document.querySelector('.toast'), { timeout: 4000 }).catch(() => undefined)
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: `${out}/vengeance-round.png` })

  await tap('[data-action="primary"]')
  await tap('[data-action="mode"][data-mode="quick"]')
  await page.click('#quick-score')
  await page.type('#quick-score', '20')
  await tap('[data-action="primary"]')
  await tap('[data-action="mode"][data-mode="quick"]')
  await page.click('#quick-score')
  await page.type('#quick-score', '10')
  await tap('[data-action="primary"]')
  await see('Lock in round')
  await tap('[data-action="primary"]')
  await see('With a Vengeance')
  await see('35')
  await page.waitForFunction(() => !document.querySelector('.toast'), { timeout: 4000 }).catch(() => undefined)
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: `${out}/vengeance-scoreboard.png` })
  console.log('vengeance shots ok')
} finally {
  await browser.close()
}
