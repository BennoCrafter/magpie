// End to end, with real search: a typo still finds the film, a sure match lands in Jellyfin on its own, an unsure one
// waits until you review it, and the download is cleaned up after seeding. Only open films (Blender's), so the
// pictures can go on a public page: `pnpm shots` also saves each step as the portfolio screenshots.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";

const SHOTS = process.env.SHOTS; // folder for the .webp screenshots, or unset to only test
const DEV_DIR = process.env.MAGPIE_E2E_DIR!;
const VERSION = execFileSync("git", ["describe", "--tags", "--abbrev=0"]).toString().trim(); // as the release image reports it
const WIDE = { width: 1440, height: 900 };
const NARROW = { width: 1120, height: 700 };

type Job = { id: number; title: string; status: string; cleaned: number; linked: string[] | null };

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ request }) => {
  const res = await request.get("/api/indexers");
  test.skip(!res.ok(), `Prowlarr isn't reachable: ${await res.text()}`);
});

/** The app with these appearance settings (Settings → Appearance), showing the release version instead of "dev". */
async function openApp(page: Page, appearance: Record<string, unknown>, viewport = NARROW) {
  await page.setViewportSize(viewport);
  await page.addInitScript((a) => localStorage.setItem("magpie.appearance.v2", JSON.stringify(a)), appearance);
  await page.route("**/api/version", (r) => r.fulfill({ json: { version: VERSION } }));
  await page.goto("/");
}

async function search(page: Page, text: string, expected: string) {
  const input = page.getByRole("combobox", { name: "Search" });
  await input.fill(text);
  await input.press("Enter");
  await expect(page.getByText(expected, { exact: true }).first()).toBeVisible({ timeout: 60_000 });
}

async function download(page: Page, release: string) {
  const row = page.getByText(release, { exact: true }).first().locator('xpath=ancestor::*[.//button[normalize-space()="Download"]][1]');
  await row.getByRole("button", { name: "Download", exact: true }).click();
  await expect(row.getByText("Added")).toBeVisible();
}

const card = (page: Page, title: string) => page.locator("article", { has: page.getByRole("heading", { name: title, exact: true }) });

async function jobs(page: Page): Promise<Job[]> {
  return (await page.request.get("/api/jobs")).json();
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.mouse.move(0, 0); // no hover states
  const png = join(mkdtempSync(join(tmpdir(), "magpie-shot-")), `${name}.png`);
  await page.screenshot({ path: png, style: ".toast { display: none !important }" }); // "Downloading" toasts cover the page
  execFileSync("cwebp", ["-quiet", "-q", "92", "-sharp_yuv", png, "-o", join(SHOTS, `${name}.webp`)]); // full 2x size: text stays crisp
}

test("a typo still finds the film", async ({ page }) => {
  await openApp(page, { searchLog: true });
  await search(page, "big buck buny", "Big Buck Bunny 4K UHD HFR 60fps ENG FLAC WEBDL 2160p X264 ZMachine");
  await expect(page.getByRole("list").filter({ hasText: "answered" })).toContainText("“big buck bunny”");
  await shot(page, "search");
});

test("an unsure match waits for review, says why, and you pick the right one", async ({ page }) => {
  await openApp(page, { layout: "tabs" });
  await search(page, "big buck bunny", "Big Buck Bunny 4K UHD HFR 60fps ENG FLAC WEBDL 2160p X264 ZMachine");
  await download(page, "Big Buck Bunny 4K UHD HFR 60fps ENG FLAC WEBDL 2160p X264 ZMachine");
  await page.getByRole("button", { name: /^Downloads/ }).click();
  const bunny = page.locator("article", { hasText: "Big Buck Bunny 4K UHD HFR 60fps" });
  // the doubt shows as soon as the release is identified, the download needn't finish
  await expect(bunny).toContainText("2 titles named “Big Buck Bunny” and no year in the name", { timeout: 60_000 });

  await bunny.getByRole("button", { name: "Review…" }).click();
  const dialog = page.getByRole("dialog", { name: "Which one is it?" });
  await expect(dialog.getByRole("listitem").filter({ hasText: "magpie's guess" })).toContainText("→ movies/Big Buck Bunny");
  const film = dialog.getByRole("listitem").filter({ hasText: "2008" });
  await expect(film).toBeVisible();
  await shot(page, "identify");

  await film.getByRole("button").click();
  await expect(dialog).toBeHidden();
  await expect(bunny.getByRole("heading")).toHaveText("Big Buck Bunny (2008)");
  await expect(bunny).toContainText("approved");
  await expect(bunny).toContainText("In Jellyfin", { timeout: 150_000 });
  const job = (await jobs(page)).find((j) => j.title.startsWith("Big Buck Bunny"))!;
  expect(job.linked).toEqual(["movies/Big Buck Bunny (2008) [tmdbid-10378]/Big Buck Bunny (2008).mkv"]);
});

test("approving the guess puts it in Jellyfin", async ({ page }) => {
  await openApp(page, { layout: "tabs" });
  await search(page, "elephants dream", "Elephants Dream [960x540]");
  await download(page, "Elephants Dream [960x540]");
  await page.getByRole("button", { name: /^Downloads/ }).click();
  const elephants = card(page, "Elephants Dream (2006)");
  await elephants.getByRole("button", { name: "Review…" }).click({ timeout: 60_000 });
  await page.getByRole("button", { name: "Approve magpie's guess" }).click();
  await expect(elephants).toContainText("approved");
  await expect(elephants).toContainText("In Jellyfin", { timeout: 150_000 }); // linked when the download is done
  const job = (await jobs(page)).find((j) => j.title === "Elephants Dream [960x540]")!;
  expect(job.linked).toEqual(["movies/Elephants Dream (2006) [tmdbid-9761]/Elephants Dream (2006).mkv"]);
  expect(existsSync(join(DEV_DIR, "media/library", job.linked![0]))).toBe(true);
});

test("a sure match lands in Jellyfin on its own, under Jellyfin's name", async ({ page }) => {
  await openApp(page, { layout: "tabs" });
  await search(page, "sintell", "Sintel 2010 1080p WEB H264 CLASSiCALHD");
  await download(page, "Sintel 2010 1080p WEB H264 CLASSiCALHD");
  await page.getByRole("button", { name: /^Downloads/ }).click();
  const sintel = card(page, "Sintel (2010)");
  await expect(sintel).toContainText("In Jellyfin", { timeout: 150_000 });
  await expect(sintel.getByRole("button", { name: "Review…" })).toHaveCount(0);

  await sintel.getByRole("button", { name: /1 file/ }).click();
  await expect(sintel).toContainText("→ movies/Sintel (2010) [tmdbid-45745]/Sintel (2010).mkv");
  await shot(page, "library");
});

test("the hero and the downloads list, with one download running", async ({ page }) => {
  await openApp(page, { layout: "column" }, WIDE);
  await search(page, "tears of steel", "Tears of Steel (2012) [1080p] [WEBRip]");
  await download(page, "Tears of Steel (2012) [1080p] [WEBRip]");
  const tears = card(page, "Tears of Steel (2012)");
  await expect(tears).toContainText(/[2-9]\d% ·/, { timeout: 30_000 }); // well under way
  await shot(page, "shot");

  const tabs = await page.context().newPage();
  await openApp(tabs, { layout: "tabs" });
  await tabs.getByRole("button", { name: /^Downloads/ }).click();
  const running = card(tabs, "Tears of Steel (2012)");
  await expect(running).toContainText(/[4-9]\d% ·/, { timeout: 30_000 });
  await shot(tabs, "downloads");
  await expect(running).toContainText("In Jellyfin", { timeout: 150_000 });
});

test("after seeding, the download is deleted and the library copy stays", async ({ page }) => {
  await openApp(page, { layout: "tabs" });
  // the demo client stops seeding 40 s after a download finishes
  await expect.poll(async () => (await jobs(page)).find((j) => j.title.startsWith("Sintel"))?.cleaned, { timeout: 120_000 }).toBe(1);
  const sintel = (await jobs(page)).find((j) => j.title.startsWith("Sintel"))!;
  expect(readdirSync(join(DEV_DIR, "media/downloads")).filter((f) => f.startsWith("Sintel"))).toEqual([]);
  expect(existsSync(join(DEV_DIR, "media/library", sintel.linked![0]))).toBe(true);
});

test("indexers: reload them by hand, and choose how long they're kept", async ({ page }) => {
  await openApp(page, {});
  await search(page, "sintel", "Sintel 2010 1080p WEB H264 CLASSiCALHD");
  await page.getByRole("button", { name: "Reload indexers" }).click();
  await expect(page.getByText(/\d+ indexers, nothing new|new indexer/)).toBeVisible();

  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByRole("spinbutton", { name: "Ask again after (minutes)" }).fill("3");
  await page.keyboard.press("Tab"); // number fields save when you leave them
  await expect(page.getByText("Saved")).toBeVisible();
  expect((await (await page.request.get("/api/settings")).json()).indexer_minutes).toBe(3);
});

test("settings: Prowlarr answers its Test, and a source's edits wait for Save", async ({ page }) => {
  await openApp(page, {});
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Search", exact: true }).click();
  const prowlarr = page.locator("li").filter({ hasText: "Prowlarr" }).first();
  await prowlarr.getByRole("button", { name: "Test" }).click();
  await expect(page.getByText(/Prowlarr .*: \d+ indexers/)).toBeVisible();
  await prowlarr.getByRole("button", { name: /Prowlarr/ }).first().click(); // open its options
  await prowlarr.getByText("More options").click();
  await page.getByRole("spinbutton", { name: "Results per indexer" }).fill("50");
  await expect(page.getByText("Unsaved changes")).toBeVisible();
  await page.keyboard.press(process.platform === "darwin" ? "Meta+s" : "Control+s");
  await expect(page.getByText("Unsaved changes")).toHaveCount(0);
  const sources = (await (await page.request.get("/api/settings")).json()).sources;
  expect(sources[0].options.limit).toBe(50);
});
