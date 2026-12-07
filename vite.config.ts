import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          xterm: ['@xterm/xterm', '@xterm/addon-fit', '@xterm/addon-unicode11'],
          webgl: ['@xterm/addon-webgl'],
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 14200,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/**'] },
  },
});
