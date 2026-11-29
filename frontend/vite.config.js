import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  build: {
    sourcemap: false,
  },
  esbuild:
    mode === 'production'
      ? { drop: ['console', 'debugger'] }
      : undefined,
  server: {
    port: 5174,
    strictPort: true, // fail fast instead of silently moving to 5175
    proxy: {
      '/api': {
        target: 'http://localhost:5001',
        changeOrigin: true,
      },
      '/uploads': {
        target: 'http://localhost:5001',
        changeOrigin: true,
      },
      '/socket.io': {
        target: 'http://localhost:5001',
        ws: true,
      },
    },
  },
}));
