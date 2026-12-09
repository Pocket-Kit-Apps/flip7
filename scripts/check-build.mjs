import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const root = 'dist'
const files = []
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) walk(path)
    else files.push(path)
  }
}
walk(root)

function fail(message) {
  console.error(message)
  process.exit(1)
}

const manifestPath = join(root, 'manifest.json')
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
if (manifest.start_url !== '/flip7/') fail(`start_url ${manifest.start_url}`)
if (manifest.scope !== '/flip7/') fail(`scope ${manifest.scope}`)
if (manifest.display !== 'standalone') fail('display')
if (!manifest.name || !manifest.short_name) fail('name')
const icons = manifest.icons ?? []
for (const need of [
  ['192x192', 'any'],
  ['512x512', 'any'],
  ['192x192', 'maskable'],
  ['512x512', 'maskable'],
]) {
  if (!icons.some((icon) => icon.sizes === need[0] && icon.purpose === need[1])) {
    fail(`missing icon ${need.join(' ')}`)
  }
}
for (const icon of icons) {
  const file = join(root, icon.src.replace(/^\//, ''))
  if (!statSync(file, { throwIfNoEntry: false })?.isFile()) fail(`icon file missing ${icon.src}`)
}

const html = readFileSync(join(root, 'index.html'), 'utf8')
if (!html.includes('apple-touch-icon')) fail('missing apple touch link')
if (!html.includes('/flip7/')) fail('html is not prefixed with /flip7/')
if (!statSync(join(root, 'apple-touch-icon.png')).isFile()) fail('missing apple touch png')

const sw = readFileSync(join(root, 'sw.js'), 'utf8')
if (!/precache/i.test(sw)) fail('service worker has no precache')
const bundles = files.filter((file) => file.endsWith('.js')).map((file) => readFileSync(file, 'utf8')).join('\n')
if (!bundles.includes('"/flip7/sw.js"')) fail('bundle does not register /flip7/sw.js')
if (!/scope:\s*["']\/flip7\/["']/.test(bundles)) fail('service worker scope is not /flip7/')

for (const file of files) {
  const rel = relative(root, file)
  if (rel.startsWith('.') || /(^|\/)sw\.js$/.test(rel) || /workbox-/.test(rel) || rel.endsWith('.map')) continue
  const name = rel.split('/').pop() ?? rel
  if (!sw.includes(name) && !sw.includes(rel)) fail(`not precached: ${rel}`)
}

const bundled = files.filter((file) => /\.(js|css|html)$/.test(file))
for (const file of bundled) {
  const text = readFileSync(file, 'utf8')
  if (/fonts\.googleapis|cdn\.|unpkg|jsdelivr|googletagmanager|google-analytics/i.test(text)) {
    fail(`external reference in ${file}`)
  }
}

console.log(`build ok · ${files.length} files · manifest scope ${manifest.scope}`)
