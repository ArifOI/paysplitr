import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(() => {
  const basePath = process.env.VITE_BASE_PATH || './';
  return {
    base: basePath,
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'FrontierForge_D.svg',
          'FrontierForge_L.svg',
          'paysplitr-dark.svg',
          'paysplitr-light.svg',
          'stormlabs-dark.png',
          'stormlabs-light.png',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'sw-notifications.js',
        ],
        manifest: {
          id: './',
          name: 'PaySplitr — Encrypted Shared Expenses',
          short_name: 'PaySplitr',
          description: 'End-to-end encrypted, offline-ready PWA for splitting trip and household expenses in INR and global currencies.',
          theme_color: '#020617',
          background_color: '#020617',
          display: 'standalone',
          start_url: './',
          scope: './',
          orientation: 'any',
          categories: ['finance', 'travel', 'productivity'],
          icons: [
            {
              src: 'pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
      workbox: {
        importScripts: ['sw-notifications.js'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-cache',
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'gstatic-fonts-cache',
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
      devOptions: {
        enabled: true,
        type: 'module',
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, '.'),
    },
  },
  build: {
    chunkSizeWarningLimit: 600,
    rolldownOptions: {
      output: {
        codeSplitting: {
          minSize: 20000,
          groups: [
            {
              name: 'vendor-firebase-auth',
              test: /node_modules\/(@?firebase\/auth)/,
            },
            {
              name: 'vendor-firebase-firestore',
              test: /node_modules\/(@?firebase\/firestore)/,
            },
            {
              name: 'vendor-firebase-core',
              test: /node_modules\/(@?firebase\/)/,
            },
            {
              name: 'vendor-ui',
              test: /node_modules\/(react|react-dom|motion|framer-motion|lucide-react)/,
            },
          ],
        },
      },
    },
  },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      ws: process.env.DISABLE_HMR === 'true' ? (false as const) : undefined,
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
      headers: {
        'Permissions-Policy': 'publickey-credentials-create=(self), publickey-credentials-get=(self)',
      },
    },
    preview: {
      headers: {
        'Permissions-Policy': 'publickey-credentials-create=(self), publickey-credentials-get=(self)',
      },
    },
  };
});
