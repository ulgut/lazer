import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:8096';
export default defineConfig({
  testDir: './tests/browser',
  timeout: 120_000,
  workers: process.env.CI ? 1 : undefined,
  use: {
    baseURL,
    browserName: 'chromium',
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
      args: process.platform === 'darwin'
        ? ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist']
        : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node serve.mjs',
    env: { PORT: '8096', HOST: '127.0.0.1' },
    url: baseURL,
  },
});
