import { defineConfig, devices } from "@playwright/test";

const isCI = !!process.env.CI;

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 30_000,
  // One retry in CI with traces retained on that retry, so a flaky failure
  // still produces diagnosable artifacts instead of a bare error line.
  retries: isCI ? 1 : 0,
  forbidOnly: isCI,
  reporter: isCI
    ? [["list"], ["json", { outputFile: "test-results/results.json" }], ["html", { open: "never" }]]
    : "list",
  use: { baseURL: "http://127.0.0.1:4173", ...devices["Desktop Chrome"], trace: "on-first-retry", screenshot: "only-on-failure" },
  snapshotPathTemplate: "{testDir}/{testFilePath}-snapshots/{arg}{ext}",
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } }
  ],
  webServer: {
    command: "npm run dev -- --port 4173",
    url: "http://127.0.0.1:4173",
    reuseExistingServer: !isCI,
    timeout: 60_000
  }
});
