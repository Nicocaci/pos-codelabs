import { defineConfig, defaultClientConditions, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const BRAND_INK = '#0C1618';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'VITE_');
  const apiTarget = env['VITE_API_PROXY_TARGET'] ?? 'http://localhost:3000';

  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
        manifest: {
          name: 'Codelabs POS',
          short_name: 'Codelabs POS',
          description: 'Punto de venta para kioscos, almacenes y cafeterías',
          lang: 'es-AR',
          start_url: '/',
          display: 'standalone',
          theme_color: BRAND_INK,
          background_color: BRAND_INK,
          icons: [
            { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
            { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
            {
              src: 'pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          // La api nunca se cachea: los datos de venta tienen que ser siempre los del servidor.
          navigateFallbackDenylist: [/^\/api\//, /\.xlsx$/],
        },
      }),
    ],
    resolve: {
      conditions: ['source', ...defaultClientConditions],
    },
    server: {
      port: 5173,
      strictPort: true,
      // Túnel de Cloudflare: Mercado Pago solo vuelve a direcciones https.
      allowedHosts: ['.trycloudflare.com'],
      proxy: {
        // En desarrollo, /api/* se reenvía a la api: mismo origen, sin CORS.
        '/api': {
          target: apiTarget,
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api/, ''),
        },
      },
    },
  };
});
