import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Relative base so the static build works under a GitHub Pages sub-path
// (https://<user>.github.io/<repo>/) or from any static file host.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 1600,
  },
  server: {
    // Dev server binds to loopback only (NFR-011).
    host: '127.0.0.1',
    port: 5173,
  },
  preview: {
    host: '127.0.0.1',
  },
});
