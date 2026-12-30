import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [react(), VitePWA({
    registerType: 'prompt', includeAssets: ['ikona.svg', 'ikona-180.png'],
    manifest: {
      name: 'Barelo', short_name: 'Barelo', description: 'Popis pića u ugostiteljstvu', lang: 'sr-Latn', start_url: '/', scope: '/', display: 'standalone', background_color: '#5a1033', theme_color: '#5a1033',
      icons: [{ src: '/ikona-192.png', sizes: '192x192', type: 'image/png' }, { src: '/ikona-512.png', sizes: '512x512', type: 'image/png' }, { src: '/ikona-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }]
    },
    workbox: { globPatterns: ['**/*.{js,css,html,svg,png,woff2}'], navigateFallback: '/index.html', navigateFallbackDenylist: [/^\/api\//], cleanupOutdatedCaches: true }
  })],
  css: { transformer: 'lightningcss', lightningcss: { targets: { safari: 15 << 16, ios_saf: 15 << 16, chrome: 100 << 16, firefox: 100 << 16 } } },
  build: { outDir: '../dist/web', emptyOutDir: true, target: ['es2021', 'safari15', 'chrome100', 'firefox100'] },
  server: { port: 5173, proxy: { '/api': 'http://localhost:3000' } }
});
