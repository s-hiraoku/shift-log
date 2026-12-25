import { expect, test as base } from "@playwright/test";
import { API_ORIGIN, API_TOKEN } from "./env";

/** 各テストを初期状態（収集オフ・記憶なし）から始め、終わりに画面のエラーがないことを確かめる。 */
export const test = base.extend<{ resetApi: void; pageErrors: string[] }>({
  resetApi: [
    async ({ request }, use) => {
      const headers = { authorization: `Bearer ${API_TOKEN}` };
      await expect(
        await request.put(`${API_ORIGIN}/v1/permissions`, { headers, data: {} }),
      ).toBeOK();
      await expect(
        await request.post(`${API_ORIGIN}/v1/history/delete`, { headers, data: { scope: "all" } }),
      ).toBeOK();
      await use();
    },
    { auto: true },
  ],
  /** 失敗を起こすテストは、想定したエラーを確かめてから空にする。 */
  pageErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => {
        // アイコンは未設定なので、ブラウザが自動で取りに行く favicon の 404 は数えない。
        if (message.location().url.endsWith("/favicon.ico")) return;
        if (message.type() === "error") errors.push(message.text());
      });
      await use(errors);
      expect(errors, "画面のエラー").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
