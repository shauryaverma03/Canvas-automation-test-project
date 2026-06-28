import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './src',
  testMatch: '**/*.ts',
  fullyParallel: false,
  // Generous timeout — Fibonacci delays (1+1+2+3+5+8s) accumulate across messages
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://localhost:3000',
    // headless: false shows the browser — essential for the screen-recording walkthrough
    headless: false,
    viewport: { width: 1280, height: 800 },
    video: 'on',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    launchOptions: {
      // slowMo adds visible pacing so actions are clearly readable in the recording
      slowMo: 30,
    },
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
