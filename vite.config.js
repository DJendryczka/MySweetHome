import { defineConfig } from 'vite';

// On GitHub Pages the app lives under /mysweethome/. Absolute paths there make it load
// whether the address ends with a slash or not. Locally it runs from /.
export default defineConfig({
  base: process.env.GITHUB_ACTIONS ? '/mysweethome/' : '/',
  build: { chunkSizeWarningLimit: 1200 },
});
