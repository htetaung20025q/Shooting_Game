import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const assetVersion =
  process.env.RAILWAY_GIT_COMMIT_SHA?.slice(0, 10) ||
  process.env.GITHUB_SHA?.slice(0, 10) ||
  String(Date.now());

export default defineConfig({
  plugins: [react()],
  define: {
    __ASSET_VERSION__: JSON.stringify(assetVersion),
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/api/mp': {
        target: 'http://127.0.0.1:2567',
        changeOrigin: true,
      },
      '/colyseus': {
        target: 'ws://127.0.0.1:2567',
        ws: true,
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/colyseus/, ''),
      },
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://127.0.0.1:8000',
        ws: true,
      },
    },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1800,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three', '@react-three/fiber', '@react-three/drei'],
          rapier: ['@dimforge/rapier3d-compat'],
        },
      },
    },
  },
});
