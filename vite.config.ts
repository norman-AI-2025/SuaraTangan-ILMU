import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const proxy = { '/api/bim': { target: `http://127.0.0.1:${process.env.BIM_PORT || '18765'}`, timeout: 300000, proxyTimeout: 300000 } };
export default defineConfig({
  plugins: [react()],
  build: {
    assetsInlineLimit: 0,
    rollupOptions: { input: { main: 'index.html', design: 'frontend-design-ILMU/index.html', landing: 'landing.html' } },
  },
  server: { host: '127.0.0.1', port: 5173, strictPort: true, proxy },
  preview: { host: '127.0.0.1', port: 5173, strictPort: true, proxy },
});
