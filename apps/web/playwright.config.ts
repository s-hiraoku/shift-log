import { defineConfig, devices } from "@playwright/test";
import { API_ORIGIN, API_TOKEN, WEB_ORIGIN } from "./e2e/env";

// 開発用の 3000 / 8787 とは別のポートで、API と本番ビルドの Web を毎回起動する。
export default defineConfig({
  testDir: "./e2e",
  // Vitest（*.test.ts）と拾い合わない名前にする。
  testMatch: "**/*.e2e.ts",
  outputDir: "./test-results",
  forbidOnly: true,
  // 全テストが一つの API を共有する。
  workers: 1,
  use: {
    ...devices["Desktop Chrome"],
    channel: "chrome",
    baseURL: WEB_ORIGIN,
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      // `.env` を読む dev / start スクリプトは使わない。履歴を消すテストが、実際の記憶に触れないようにする。
      command: "node node_modules/tsx/dist/cli.mjs src/server.ts",
      cwd: "../../services/api",
      url: `${API_ORIGIN}/health`,
      reuseExistingServer: false,
      env: {
        PORT: new URL(API_ORIGIN).port,
        SHIFTLOG_API_TOKEN: API_TOKEN,
        SHIFTLOG_API_TOKENS: "",
        SHIFTLOG_BIND_HOST: "127.0.0.1",
        SHIFTLOG_PERSIST: "0",
        DATABASE_URL: "",
        SHIFTLOG_LLM_API_KEY: "",
        SHIFTLOG_RATE_LIMIT_PER_MIN: "10000",
      },
    },
    {
      command: `node node_modules/next/dist/bin/next build && node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port ${new URL(WEB_ORIGIN).port}`,
      url: WEB_ORIGIN,
      reuseExistingServer: false,
      timeout: 180_000,
      env: {
        NEXT_TELEMETRY_DISABLED: "1",
        SHIFTLOG_API_ORIGIN: API_ORIGIN,
        SHIFTLOG_API_TOKEN: API_TOKEN,
        SHIFTLOG_NEXT_DIST_DIR: "",
      },
    },
  ],
});
