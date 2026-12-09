/// <reference types="vitest/config" />
import { defineConfig } from 'vitest/config'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: '/flip7/',
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      scope: '/flip7/',
      manifestFilename: 'manifest.json',
      manifest: {
        name: 'Flip Seven Scorekeeper',
        short_name: 'Flip Seven',
        description:
          'Offline scorekeeper for Flip 7. Track busts, Flip 7 bonuses, and the race to the target.',
        theme_color: '#0b3f32',
        background_color: '#fff6e4',
        display: 'standalone',
        scope: '/flip7/',
        start_url: '/flip7/',
        id: '/flip7/',
        lang: 'en',
        categories: ['games', 'utilities'],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest,json,mp4}'],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        runtimeCaching: [],
      },
    }),
  ],
})
