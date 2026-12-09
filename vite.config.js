import { defineConfig } from 'vite';

// base './' so the build works on GitHub Pages under /MySweetHome/
export default defineConfig({
  base: './',
  build: { chunkSizeWarningLimit: 1200 },
});
