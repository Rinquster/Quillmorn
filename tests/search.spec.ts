import { test, expect, type Page } from "@playwright/test";

async function chapter(page: Page, html: string) {
  await page.goto("./");
  await page.getByRole("button", { name: "HTML", exact: true }).click();
  await page.getByRole("textbox", { name: "HTML главы" }).fill(html);
  await page.getByRole("button", { name: "Текст", exact: true }).click();
}
const count = (page: Page) => page.locator("#find-count");
const query = (page: Page) => page.getByRole("textbox", { name: "Строка поиска" });

test("точные совпадения в соседних абзацах и движение по дорожке", async ({ page }) => {
  const middle = "<p>Длинная глава о дороге и городе.</p>".repeat(90);
  await chapter(page, "<p>Первый туман.</p><p>Второй ту<em>ман</em>.</p>" + middle + "<p>ТУМАН вдали.</p>");
  await page.keyboard.press("Control+f");
  await query(page).fill("туман");
  await expect(count(page)).toHaveText("1 / 3");
  const active = () =>
    page.evaluate(() => {
      const selected = CSS.highlights.get("qm-find-current");
      const range = selected && ([...selected][0] as Range | undefined);
      return [range?.toString(), range?.startContainer.parentElement?.closest("p")?.textContent];
    });
  await expect.poll(active).toEqual(["туман", "Первый туман."]);
  await query(page).press("Enter");
  await expect(count(page)).toHaveText("2 / 3");
  await expect.poll(active).toEqual(["туман", "Второй туман."]);
  await page.getByRole("button", { name: "К совпадению 3", exact: true }).click();
  await expect(count(page)).toHaveText("3 / 3");
  await expect
    .poll(() => page.locator("#document-scroll").evaluate((el) => el.scrollTop))
    .toBeGreaterThan(500);
  await expect.poll(active).toEqual(["ТУМАН", "ТУМАН вдали."]);

  await page.getByRole("button", { name: "Учитывать регистр" }).click();
  await expect(count(page)).toHaveText("1 / 2");
  await page.getByRole("button", { name: "Регулярное выражение" }).click();
  await query(page).fill("туман\\.\\nВторой");
  await expect(count(page)).toHaveText("1 / 1");
  await query(page).fill("[");
  await expect(page.locator("#find-error")).toContainText("Ошибка в выражении");
  await expect(page.locator("#find-rail")).toBeHidden();
  await query(page).fill("(?=туман)");
  await expect(page.locator("#find-error")).toContainText("нулевой длины");
  await expect(count(page)).toHaveText("Не найдено");
  await query(page).fill("ту.ан");
  await expect(count(page)).toHaveText("1 / 2");
  await query(page).press("Shift+Enter");
  await expect(count(page)).toHaveText("2 / 2");
  await query(page).press("Escape");
  await expect(page.locator("#find-bar")).toBeHidden();
  await expect(page.locator(".ProseMirror")).toBeFocused();
  expect(await page.evaluate(() => getSelection()?.toString())).toBe("туман");
});

test("HTML-исходник ищется вместе с тегами, обновляется при вводе и смене главы", async ({ page }) => {
  await chapter(page, "<p>Модель <em>текста</em>.</p>");
  await page.getByRole("button", { name: "Поиск по главе" }).click();
  await query(page).fill("<em>");
  await expect(count(page)).toHaveText("Не найдено");
  await page.getByRole("button", { name: "HTML", exact: true }).click();
  await expect(count(page)).toHaveText("1 / 1");
  const source = page.locator("#source");
  await source.fill("<p><em>Раз</em> и <em>два</em></p>");
  await expect(count(page)).toHaveText("1 / 2");
  await page.getByRole("button", { name: "Следующее совпадение" }).click();
  expect(await source.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd])).toEqual([
    18, 22,
  ]);
  expect(await page.evaluate(() => [...CSS.highlights.get("qm-find")!].map((r) => r.toString()))).toEqual([
    "<em>",
    "<em>",
  ]);
  await page.getByRole("button", { name: "Текст", exact: true }).click();
  await query(page).fill("два");
  await expect(count(page)).toHaveText("1 / 1");
  await page.getByRole("button", { name: "Добавить главу" }).click();
  await expect(count(page)).toHaveText("Не найдено");
  expect(await page.evaluate(() => CSS.highlights.get("qm-find")?.size ?? 0)).toBe(0);
});

test("поиск можно изменить или закрыть во время долгой регулярки", async ({ page }) => {
  await chapter(page, "<p>" + "а".repeat(14000) + "!</p>");
  await page.keyboard.press("Control+f");
  await page.getByRole("button", { name: "Регулярное выражение" }).click();
  const worker = page.waitForEvent("worker", (w) => w.url().includes("search.worker"));
  await query(page).fill("(а+)+$");
  await worker;
  await query(page).fill("!");
  await expect(count(page)).toHaveText("1 / 1");
  await query(page).fill("(а+)+$");
  await expect(page.locator("#find-error")).toContainText("слишком много времени", { timeout: 8000 });
  await query(page).fill("а{14000}");
  await expect(count(page)).toHaveText("1 / 1");
});

test("на узком экране панель и совпадения доступны также без CSS Highlights", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 });
  await page.addInitScript(() => {
    Object.defineProperty(window, "Highlight", { value: undefined });
  });
  await chapter(page, "<p>Сад. У дома сад.</p>");
  await page.getByRole("button", { name: "Поиск по главе" }).click();
  await query(page).fill("сад.");
  await expect(count(page)).toHaveText("1 / 2");
  await expect(page.locator("#find-overlay i")).toHaveCount(2);
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole("button", { name: "Следующее совпадение" }).click();
  await expect(count(page)).toHaveText("2 / 2");
  await expect(query(page)).toBeFocused();
});
