import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const DEMO_TITLES = [
  "Safari — 10分サマリ",
  "Terminal / Slack — 10分サマリ",
  "Code / Chrome — 10分サマリ",
];

async function seedFromHome(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "有効化してデモデータを投入" }).click();
  await expect(page.getByText("準備完了")).toBeVisible();
}

const memoryTitles = (page: Page) => page.getByRole("listitem").getByRole("link");

test("収集は初期状態でオフで、記憶もない", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("デフォルトオフ", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "タイムラインへ" }).click();
  await expect(page.getByText("まだ記憶がありません")).toBeVisible();
});

test("ホームで有効化すると、記憶をタイムラインから詳細まで読める", async ({ page }) => {
  await seedFromHome(page);
  await expect(page.getByText("収集オン", { exact: true })).toBeVisible();

  await page.getByRole("link", { name: "タイムラインへ" }).click();
  await expect(memoryTitles(page)).toHaveText(DEMO_TITLES);

  await page.getByRole("link", { name: "Code / Chrome — 10分サマリ" }).click();
  await expect(page.getByRole("heading", { name: "Code / Chrome — 10分サマリ" })).toBeVisible();
  await expect(page.locator("pre.memory")).toContainText("github.com");
});

test("検索で記憶を絞り込める", async ({ page }) => {
  await seedFromHome(page);
  await page.goto("/timeline");
  await expect(memoryTitles(page)).toHaveCount(3);

  const search = page.getByPlaceholder("検索（タイトル・本文・アプリ）");
  await search.fill("Safari");
  await page.getByRole("button", { name: "検索" }).click();
  await expect(memoryTitles(page)).toHaveText(["Safari — 10分サマリ"]);

  await search.fill("volcano");
  await search.press("Enter");
  await expect(page.getByText("「volcano」に一致する記憶はありません。")).toBeVisible();
});

test("設定で変えた収集の状態は、開き直しても残る", async ({ page }) => {
  await page.goto("/settings");
  const enabled = page.getByLabel("ShiftLog を有効化");
  const memories = page.getByLabel("Memories 相当を有効化（必須）");
  const paused = page.getByLabel("一時停止");
  await expect(enabled).not.toBeChecked();

  await enabled.check();
  await memories.check();
  await paused.check();
  await page.getByRole("button", { name: "保存" }).click();
  await expect(page.getByText("保存しました")).toBeVisible();

  await page.reload();
  await expect(enabled).toBeChecked();
  await expect(memories).toBeChecked();
  await expect(paused).toBeChecked();
});

test("許可リストは、開き直しても残る", async ({ page }) => {
  await page.goto("/permissions");
  const appMode = page.getByLabel("アプリモード");
  const appsExclude = page.getByLabel("除外アプリ");
  const titleOnly = page.getByLabel("タイトル非記録アプリ");
  const sitesExclude = page.getByLabel("除外サイト");

  await appMode.selectOption("include_only");
  await appsExclude.fill("1Password\nSlack");
  await titleOnly.fill("Discord");
  await sitesExclude.fill("mail.example.test");
  await page.getByRole("button", { name: "保存" }).click();
  await expect(page.getByText("許可リストを保存しました")).toBeVisible();

  await page.reload();
  await expect(appMode).toHaveValue("include_only");
  await expect(appsExclude).toHaveValue("1Password\nSlack");
  await expect(titleOnly).toHaveValue("Discord");
  await expect(sitesExclude).toHaveValue("mail.example.test");
});

test("履歴を全部消すと、記憶が残らない", async ({ page }) => {
  await seedFromHome(page);
  await page.goto("/settings");
  await page.getByRole("button", { name: "全部" }).click();
  await expect(page.getByText("削除完了: windows=3, memories=3")).toBeVisible();

  await page.goto("/timeline");
  await expect(page.getByText("まだ記憶がありません")).toBeVisible();
});

test("許可リストを読み込めないときは、再読み込みで復帰できる", async ({ page, pageErrors }) => {
  await page.route("**/api/v1/permissions", (route) => route.fulfill({ status: 500, body: "down" }));
  await page.goto("/permissions");
  await expect(page.getByText("500: down")).toBeVisible();
  expect(pageErrors.splice(0)).toEqual([expect.stringContaining("500")]);

  await page.unroute("**/api/v1/permissions");
  await page.getByRole("button", { name: "再読み込み" }).click();
  await expect(page.getByLabel("アプリモード")).toBeVisible();
});
