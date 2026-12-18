import { defineConfig } from 'vite';
export default defineConfig({
  server: { watch: { ignored: ['**/assets-src/**', '**/docs/**', '**/tools/**', '**/tmp/**'] } },
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
});
