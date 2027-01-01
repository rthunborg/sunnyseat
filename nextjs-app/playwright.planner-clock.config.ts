import path from 'node:path';
import { defineConfig } from '@playwright/test';
import baseConfig, { PLANNER_CLOCK_TEST_TAG } from './playwright.config';

// Keep this test-only server independent of the ordinary E2E server and all
// other projects. The tagged scenario still runs as the mobile project.
const mobileProject = baseConfig.projects?.find((project) => project.name === 'mobile');
if (!mobileProject) throw new Error('Missing ordinary mobile Playwright project');

const port = 3107;
const clockPreload = path.resolve(process.cwd(), 'test/e2e/helpers/planner-clock-preload.cjs').split(path.sep).join('/');

export default defineConfig({
  ...baseConfig,
  use: { ...baseConfig.use, baseURL: `http://localhost:${port}` },
  projects: [{
    ...mobileProject,
    testMatch: '**/map-primary.spec.ts',
    grepInvert: [],
    grep: PLANNER_CLOCK_TEST_TAG,
  }],
  webServer: {
    command: `npm run dev -- --hostname localhost --port ${port}`,
    port,
    reuseExistingServer: false,
    env: {
      NODE_ENV: 'development',
      // Isolated server only. Do not inherit provider credentials or real data.
      SUNNYSEAT_E2E: '1',
      SUNNYSEAT_E2E_PLANNER_CLOCK: '1',
      SUNNYSEAT_ADMIN: 'dev',
      SUNNYSEAT_SUN_ENGINE: 'seed',
      SUNNYSEAT_VENUE_STORE: 'seed',
      NEXT_PUBLIC_SUPABASE_URL: '',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: '',
      SUPABASE_SERVICE_ROLE_KEY: '',
      NODE_OPTIONS: `--require="${clockPreload}"`,
    },
  },
});
