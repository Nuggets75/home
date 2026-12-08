import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The panel is served by the main server under /admin. In dev (npm run dev)
// API, uploads and assets are proxied to a server running on port 8091.
export default defineConfig({
  base: '/admin/',
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  server: {
    proxy: {
      '/api': 'http://localhost:8091',
      '/uploads': 'http://localhost:8091',
      '/assets': 'http://localhost:8091'
    }
  }
});
