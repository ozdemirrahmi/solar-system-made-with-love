import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  timeout: 30_000,
  // Rendering runs on SwiftShader (CPU). Parallel workers starve each other
  // while 4096/8192 textures are built and uploaded, so tests run serially.
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
    launchOptions: { args: ['--use-angle=swiftshader'] }
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'iphone', use: { ...devices['iPhone 13'], browserName: 'chromium' } },
    { name: 'pixel', use: { ...devices['Pixel 7'], browserName: 'chromium' } },
    // devices['iPad'] does not exist (undefined ran a plain desktop context).
    { name: 'ipad', use: { ...devices['iPad (gen 7)'], browserName: 'chromium' } },
    // Wider than 1180 px but touch: must still get the 4096 texture.
    { name: 'ipad-pro-landscape', use: { ...devices['iPad Pro 11 landscape'], browserName: 'chromium' } }
  ],
  webServer: {
    command: 'npm run dev -- --port 4173',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: true
  }
});
