import { defineConfig } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  base: '/',
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        id: '/',
        lang: 'en',
        name: 'MDLO Password Vault',
        short_name: 'Vault',
        description: 'Encrypted local password vault',
        theme_color: '#0d80c6',
        background_color: '#f5f8ff',
        display: 'standalone',
        scope: '/',
        start_url: '/',
        categories: ['security', 'utilities', 'productivity'],
        shortcuts: [
          { name: 'Password generator', short_name: 'Generator', url: '/?view=generator', icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }] },
          { name: 'BitLocker keys', short_name: 'BitLocker', url: '/?view=bitlocker', icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }] },
        ],
        icons: [
          { src: '/app-icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // Android checks this address itself, so it must never get the app page.
        navigateFallbackDenylist: [/^\/\.well-known\//],
      },
    }),
  ],
})
