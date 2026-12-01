import { expect, test, type Page } from "@playwright/test";
import { archive, setHtml, start, storedBook } from "./workbench";

async function threeChapters(page: Page) {
  await start(page);
  for (let n = 1; n <= 3; n++) {
    if (n > 1) await page.getByRole("button", { name: "Добавить главу" }).click();
    await setHtml(page, `<p>Сцена ${n}</p>`);
  }
}

test("перетаскивание и клавиатура меняют порядок глав в книге и в ZIP, сохраняя открытый исходник", async ({
  page,
}) => {
  await threeChapters(page);
  const rows = page.locator("#chapters .chapter-row");
  const links = rows.locator(".chapter-link");
  await page.locator("[data-mode=html]").click();
  await page.locator("#source").fill("<p>Черновик третьей главы");
  await rows
    .nth(2)
    .locator(".chapter-grip")
    .dragTo(rows.first(), { targetPosition: { x: 40, y: 3 } });
  await expect(links).toHaveText(["Глава 3", "Глава 1", "Глава 2"]);
  await expect(links.first()).toHaveAttribute("aria-current", "page");
  await expect(page.locator("#source")).toHaveValue("<p>Черновик третьей главы");
  const bottom = (await rows.last().boundingBox())!.height - 2;
  await links.first().dragTo(rows.last(), { targetPosition: { x: 40, y: bottom } });
  await expect(links).toHaveText(["Глава 1", "Глава 2", "Глава 3"]);
  await links.nth(1).press("Alt+ArrowUp");
  await expect(links).toHaveText(["Глава 2", "Глава 1", "Глава 3"]);
  await expect(links.first()).toBeFocused();
  await expect(page.locator("#chapter-heading")).toHaveText("Глава 3");
  await page.reload();
  await expect(links).toHaveText(["Глава 2", "Глава 1", "Глава 3"]);
  await expect(page.locator("#source")).toHaveValue("<p>Черновик третьей главы");
  const { zip } = await archive(page);
  const manifest = JSON.parse(await zip.file("quillmorn.json")!.async("string"));
  expect(manifest.chapters.map((ch: { file: string }) => ch.file)).toEqual([
    "chapter-02.html",
    "chapter-01.html",
    "chapter-03.html",
  ]);
  expect(manifest.chapters[2].sourceDraft).toBe("<p>Черновик третьей главы");
});

test("удаление главы с подтверждением, выбор соседней главы и удаление последней", async ({ page }) => {
  await threeChapters(page);
  const rows = page.locator("#chapters .chapter-row");
  const links = rows.locator(".chapter-link");
  const confirm = page.locator("#dialog-submit");
  const erase = page.getByRole("button", { name: "Удалить текущую главу" });
  const savedId = await rows.first().getAttribute("data-chapter-id");
  await links.nth(1).click();
  await erase.click();
  await expect(page.getByRole("button", { name: "Отмена" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(links).toHaveCount(3);
  await expect(page.locator(".ProseMirror")).toHaveText("Сцена 2");
  await erase.click();
  await confirm.click();
  await expect(links).toHaveText(["Глава 1", "Глава 3"]);
  await expect(page.locator(".ProseMirror")).toHaveText("Сцена 3");
  await page.getByRole("button", { name: "Добавить главу" }).click();
  await expect(links).toHaveText(["Глава 1", "Глава 3", "Глава 4"]);
  await expect(page.locator("#filename")).toHaveText("chapter-04.html");
  await page.locator("[data-mode=html]").click();
  await page.locator("#source").fill("<p>Оставить открытым");
  await rows.nth(1).hover();
  await page.getByRole("button", { name: "Действия с главой «Глава 3»" }).click();
  await page.getByRole("button", { name: "Удалить главу", exact: true }).click();
  await confirm.click();
  await expect(page.locator("#source")).toHaveValue("<p>Оставить открытым");
  await expect(links).toHaveText(["Глава 1", "Глава 4"]);
  const { zip } = await archive(page);
  expect(
    Object.keys(zip.files)
      .filter((p) => p.endsWith(".html"))
      .sort(),
  ).toEqual(["chapter-01.html", "chapter-04.html"]);
  await erase.click();
  await confirm.click();
  await expect(page.locator(".ProseMirror")).toHaveText("Сцена 1");
  await erase.click();
  await expect(page.locator("#dialog-body")).toContainText("новая пустая глава");
  await confirm.click();
  await expect(links).toHaveText(["Глава 1"]);
  const freshId = await rows.first().getAttribute("data-chapter-id");
  expect(freshId).not.toBe(savedId);
  await page.reload();
  await expect(page.locator(".ProseMirror")).toHaveText("");
  await expect(rows.first()).toHaveAttribute("data-chapter-id", freshId!);
  await expect.poll(async () => (await storedBook(page)).chapters.map((ch) => ch.id)).toEqual([freshId]);
});

test("главу можно перетащить за ручку на сенсорном экране", async ({ page, context }) => {
  await threeChapters(page);
  await page.locator("#chapters .chapter-link").nth(1).click();
  await page.setViewportSize({ width: 390, height: 720 });
  await page.getByRole("button", { name: "Оглавление", exact: true }).click();
  const rows = page.locator("#chapters .chapter-row");
  const from = (await rows.last().locator(".chapter-grip").boundingBox())!;
  const to = (await rows.first().boundingBox())!;
  const session = await context.newCDPSession(page);
  await session.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  const x = from.x + from.width / 2,
    y = from.y + from.height / 2;
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - 12 }] });
  await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: to.y + 4 }] });
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(rows.locator(".chapter-link")).toHaveText(["Глава 3", "Глава 1", "Глава 2"]);
  await expect(page.locator("#chapter-heading")).toHaveText("Глава 2");
  await expect(rows.first()).toBeVisible();
});
