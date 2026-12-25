import { defineConfig } from '@playwright/test';

// The automatic play-through. Uses the dev server on port 5174 (5173 is for a built copy, tools/stable.sh)
// (started here if it is not running) and the real graphics card, also when hidden.
const port = Number(process.env.PORT) || 5174; // PORT: a worktree tests against its own server

export default defineConfig({
  testDir: 'tests/play',
  timeout: 300_000,
  workers: 1,
  reporter: [['list']],
  outputDir: 'test-results',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    viewport: { width: 1440, height: 810 },
    channel: 'chromium',
    launchOptions: { args: [...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--enable-gpu', '--ignore-gpu-blocklist'] },
  },
  webServer: {
    command: 'pnpm dev',
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
