import { defineConfig } from '@playwright/test';

// GPU=1 drives the real graphics card. Without it Chromium renders in software, as it does in CI.
const gpu = process.env.GPU === '1';

export default defineConfig({
  testDir: 'e2e',
  timeout: 900_000, // software rendering on a small CI machine is slow
  workers: 1,
  reporter: 'list',
  forbidOnly: !!process.env.CI,
  use: {
    baseURL: 'http://localhost:4207',
    channel: 'chromium',
    viewport: { width: 1440, height: 900 },
    launchOptions: {
      args: gpu
        ? ['--enable-gpu', '--ignore-gpu-blocklist', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])]
        : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    },
  },
  // Tests the files that ship, so build first.
  webServer: { command: 'npx vite preview --port 4207 --strictPort', port: 4207, reuseExistingServer: !process.env.CI },
});
