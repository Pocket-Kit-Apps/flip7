import { mkdir } from 'node:fs/promises'
import sharp from 'sharp'

await mkdir('public/icons', { recursive: true })

const any = sharp('assets/icon-any.svg')
const mask = sharp('assets/icon-maskable.svg')

await Promise.all([
  any.clone().resize(192, 192).png().toFile('public/icons/icon-192.png'),
  any.clone().resize(512, 512).png().toFile('public/icons/icon-512.png'),
  mask.clone().resize(192, 192).png().toFile('public/icons/maskable-192.png'),
  mask.clone().resize(512, 512).png().toFile('public/icons/maskable-512.png'),
  mask.clone().resize(180, 180).png().toFile('public/apple-touch-icon.png'),
])

console.log('icons written')
