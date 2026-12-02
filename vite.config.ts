import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// Served from https://<user>.github.io/ShoppingList/ — keep in sync with the repo name.
const base = '/ShoppingList/'

export default defineConfig({
  base,
  build: {
    // supabase-js is most of the bundle; it's cached by the service worker after first load.
    chunkSizeWarningLimit: 700,
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['icons/icon.svg', 'icons/apple-touch-icon-180x180.png', 'icons/favicon.ico'],
      manifest: {
        name: 'Shared Lists',
        short_name: 'Lists',
        description: 'Shared, live-synced lists for you and your people.',
        id: base,
        start_url: base,
        scope: base,
        display: 'standalone',
        orientation: 'portrait',
        theme_color: '#2f6fe4',
        background_color: '#f4f5f8',
        icons: [
          { src: 'icons/pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'icons/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // App shell only; Supabase API/realtime traffic always goes to the network.
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest}'],
        navigateFallback: `${base}index.html`,
        // Push notification handlers (public/push-sw.js), resolved next to sw.js.
        importScripts: ['push-sw.js'],
      },
    }),
  ],
})
