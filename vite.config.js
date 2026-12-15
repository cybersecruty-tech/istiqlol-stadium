import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: {
    // during development the API runs separately: npm run server
    proxy: { '/api': 'http://127.0.0.1:8787' },
  },
  build: {
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      input: { main: 'index.html', admin: 'admin.html' },
    },
  },
});
