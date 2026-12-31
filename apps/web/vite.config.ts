import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@panel/core': fileURLToPath(new URL('../../packages/core/src/index.ts', import.meta.url))
    }
  },
  // Для Cloudflare Pages (projecttor.sparkfly.org/app/) сборка идёт с PANEL_BASE=/app/.
  base: process.env.PANEL_BASE || '/',
  server: { host: '127.0.0.1', port: 5183 },
  build: { outDir: 'dist', target: 'es2022' }
});
