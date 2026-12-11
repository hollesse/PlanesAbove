import os from 'node:os';
import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// ADR 0003/0004: WebKit is the required E2E engine (closest to iPad Safari). Chromium is an extra project for
// environments where WebKit cannot run (e.g. containers lacking its system libraries):
//   npm run e2e                          -> all projects (WebKit + Chromium)
//   npx playwright test --project=webkit -> the required WebKit run
const PORT = 6007;
// ADR 0037: the editor's own Chromium-only project; it writes into a throwaway directory, never into the repo.
export const EDITOR_PORT = 5174;
export const EDITOR_OUT = path.join(os.tmpdir(), 'pa-editor-out');
export const EDITOR_LOGOS_OUT = path.join(os.tmpdir(), 'pa-editor-logos-out');

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  // The Storybook projects (webkit, chromium) are independent tests against a static server and run side by side.
  // PW_WORKERS overrides the total (CI sets it to the runner's cores).
  workers: process.env.PW_WORKERS ? Number(process.env.PW_WORKERS) : '50%',
  reporter: [['list']],
  use: { baseURL: `http://127.0.0.1:${PORT}` },
  webServer: [
    { command: `node scripts/serve-static.mjs storybook-static ${PORT}`, url: `http://127.0.0.1:${PORT}/index.json`, reuseExistingServer: true },
    // never reuse: a hand-started editor would write into the repo
    { command: 'npm run editor', url: `http://127.0.0.1:${EDITOR_PORT}/`, reuseExistingServer: false, env: { LIVERY_EDITOR_OUT: EDITOR_OUT, LIVERY_EDITOR_LOGOS_OUT: EDITOR_LOGOS_OUT } },
  ],
  projects: [
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    // One worker for the editor: its specs share one editor server and one EDITOR_OUT directory (they wipe it in
    // beforeEach and assert on its whole listing), so two editor files running side by side corrupt each other.
    { name: 'editor-chromium', workers: 1, testDir: 'tests/e2e-editor', use: { ...devices['Desktop Chrome'], baseURL: `http://127.0.0.1:${EDITOR_PORT}` } },
  ],
});
