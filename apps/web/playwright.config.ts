import { defineConfig, devices } from "@playwright/test";
import { resolve } from "node:path";
import { resolveE2eDatabaseUrl } from "./e2e/database-url";

const ROOT = resolve(__dirname, "../..");
const E2E_DATABASE_URL = resolveE2eDatabaseUrl();
const API_PORT = process.env.E2E_API_PORT ?? "3310";
const WEB_PORT = process.env.E2E_WEB_PORT ?? "5174";
const API_URL = `http://localhost:${API_PORT}`;
const WEB_URL = `http://localhost:${WEB_PORT}`;

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: WEB_URL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "visiteur",
      testMatch: /auth\.spec\.ts/,
      use: { ...devices["Desktop Edge"], channel: "msedge" },
    },
    {
      name: "client",
      testMatch: /portal\.spec\.ts/,
      use: {
        ...devices["Desktop Edge"],
        channel: "msedge",
        storageState: resolve(__dirname, "e2e/.auth/portal.json"),
      },
    },
  ],
  webServer: [
    {
      command: "npm run dev -w @camera-ftp/api",
      cwd: ROOT,
      url: `${API_URL}/api/v1/health`,
      timeout: 120_000,
      reuseExistingServer: !process.env.CI,
      env: {
        DATABASE_URL: E2E_DATABASE_URL,
        REDIS_URL: "redis://localhost:6379/15",
        NODE_ENV: "test",
        API_PORT,
        APP_URL: WEB_URL,
        COOKIE_DOMAIN: "localhost",
        COOKIE_SECURE: "false",
        JWT_ACCESS_SECRET: "e2e-access-secret-not-for-prod",
        JWT_REFRESH_SECRET: "e2e-refresh-secret-not-for-prod",
        SFTPGO_WEBHOOK_SECRET: "e2e-webhook-secret-not-for-prod",
        EMAIL_DISABLED: "true",
        WHATSAPP_PROVIDER: "mock",
        SMS_PROVIDER: "mock",
        MOCK_WHATSAPP_FAIL: "false",
        MINIO_ENDPOINT: "localhost",
        MINIO_PORT: "9000",
        MINIO_USE_SSL: "false",
        MINIO_ACCESS_KEY: "cameraftp",
        MINIO_SECRET_KEY: "cameraftp-secret",
        MINIO_BUCKET: "cameraftp",
      },
    },
    {
      command: "npm run dev -w @camera-ftp/web",
      cwd: ROOT,
      url: WEB_URL,
      timeout: 120_000,
      reuseExistingServer: !process.env.CI,
      env: {
        WEB_PORT,
        VITE_API_PROXY_TARGET: API_URL,
        VITE_USE_MOCKS: "false",
      },
    },
  ],
});
