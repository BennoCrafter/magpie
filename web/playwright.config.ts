// The end-to-end test (e2e/): a second dev magpie (dev/dev.sh) on its own ports and a fresh temp folder, so your
// own dev session and dev/data stay untouched. Search is real (your Prowlarr and TMDB), qBittorrent is the fake one.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";

const UI_PORT = 5273;
// the config is loaded again in every worker: keep the folder the first load made
const DEV_DIR = (process.env.MAGPIE_E2E_DIR ??= mkdtempSync(join(tmpdir(), "magpie-e2e-")));

export default defineConfig({
  testDir: "e2e",
  testMatch: "*.e2e.ts", // not *.test.ts, which vitest runs
  workers: 1, // one magpie, one job list: the tests build on each other
  timeout: 300_000,
  expect: { timeout: 15_000 },
  reporter: "list",
  // reduced motion: no confetti in the screenshots
  use: { baseURL: `http://localhost:${UI_PORT}`, colorScheme: "light", deviceScaleFactor: 2, reducedMotion: "reduce" },
  webServer: {
    command: "../dev/dev.sh",
    url: `http://localhost:${UI_PORT}`,
    env: { DEV_DIR, UI_PORT: String(UI_PORT), PORT: "8100", FAKE_QBIT_PORT: "8191" },
    timeout: 60_000,
  },
});
