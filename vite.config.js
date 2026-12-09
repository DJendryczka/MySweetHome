import { defineConfig } from 'vite';

// On GitHub Pages the app lives under /<RepoName>/ — case-sensitive, so take the exact
// name from the Actions environment. Locally it runs from /.
const repo = process.env.GITHUB_REPOSITORY?.split('/')[1];

export default defineConfig({
  base: repo ? `/${repo}/` : '/',
  build: { chunkSizeWarningLimit: 1200 },
});
