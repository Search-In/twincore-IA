import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: 'http://localhost:4400', changeOrigin: true },
      '/ngsi-ld': { target: 'http://localhost:4400', changeOrigin: true },
      '/metrics': { target: 'http://localhost:4400', changeOrigin: true },
      '/ws': { target: 'ws://localhost:4400', ws: true },
    },
  },
  build: {
    chunkSizeWarningLimit: 2600, // Cloudscape + three.js are intentionally bundled for offline demo rooms (§23.2)
  },
});
