import { test, expect } from "@playwright/test";
import { start, setHtml, storedBook, archive } from "./workbench";

test("автосохранение, ручное сохранение двух глав и перенос точек сравнения", async ({ page }) => {
  await start(page);
  await setHtml(page, "<p>Берег</p>");
  await page.locator("[data-action=chapter-new]").click();
  await setHtml(page, "<p>Мост</p>");
  await expect(page.locator("#save-status")).toHaveText("Есть несохранённые правки");
  await page.reload();
  await expect(page.locator("#save-status")).toHaveText("Есть несохранённые правки");
  expect((await storedBook(page)).chapters.map((c) => c.savedHtml)).toEqual(["<p></p>", "<p></p>"]);
  await page.keyboard.press("Control+s");
  await expect(page.locator("#save-status")).toHaveText("Сохранено в браузере");
  await page.locator("#review-toggle").click();
  await page.locator("[data-action=baseline]").click();
  await expect(page.locator("#review-status")).toHaveText("Правок нет");
  await page.locator("[data-mode=html]").click();
  await page.locator("#source").fill("<p>Незакончено");
  await page.keyboard.press("Control+s");
  await expect(page.locator("#mode-error")).toBeVisible();
  const { bytes } = await archive(page);
  await page.locator("[data-action=import]").click();
  await page
    .locator("#import-input")
    .setInputFiles({ name: "книга.zip", mimeType: "application/zip", buffer: bytes });
  await expect(page.locator("#dialog")).toBeHidden();
  const chapters = (await storedBook(page)).chapters;
  expect(chapters.map((c) => [c.baselineHtml, c.savedHtml, c.sourceDraft])).toEqual([
    ["<p></p>", "<p>Берег</p>", null],
    ["<p>Мост</p>", "<p>Мост</p>", "<p>Незакончено"],
  ]);
});

test("дорожки поиска и правок указывают точный повтор, Ctrl+Z и удаление имеют свои отметки", async ({
  page,
}) => {
  await start(page);
  const original = "<p>Он посмотрел на море.</p>\n<p>Он посмотрел на море.</p>";
  await setHtml(page, original);
  await page.keyboard.press("Control+s");
  await page.locator("#review-toggle").click();
  await page.locator("[data-action=baseline]").click();
  await expect(page.locator("#review-status")).toHaveText("Правок нет");
  await setHtml(page, "<p>Он посмотрел на море.</p>\n<p>Он оглянулся на море.</p>");
  const marked = (name: string) =>
    page.evaluate((key) => [...(CSS.highlights.get(key) ?? [])].map((r) => r.toString()), name);
  await expect.poll(() => marked("qm-pending")).toEqual(["оглянулся"]);
  await page.locator("#find-toggle").click();
  await page.locator("#find-query").fill("море");
  await expect(page.locator("#find-count")).toHaveText("1 / 2");
  await page.locator("#review-rail button").first().click();
  expect(await page.evaluate(() => getSelection()?.toString())).toBe("оглянулся");
  await page.keyboard.press("Control+s");
  await expect.poll(() => marked("qm-saved")).toEqual(["оглянулся"]);
  await page.locator(".ProseMirror").focus();
  await page.keyboard.press("Control+z");
  await expect.poll(() => marked("qm-pending")).toEqual(["посмотрел"]);
  await setHtml(page, "<p>Он посмотрел на море.</p>");
  await expect(page.locator("#review-overlay .deletion")).not.toHaveCount(0);
  await page.locator("[data-mode=html]").click();
  await page.locator("#source").fill("<p><em>Он</em> посмотрел на море.</p>");
  await expect.poll(async () => (await marked("qm-pending")).join("")).toContain("em");
  await page.setViewportSize({ width: 320, height: 780 });
  await expect(page.locator("#review-rail")).toBeVisible();
  await expect(page.locator("#find-rail")).toBeVisible();
});

test("ошибка ручной записи и конфликт вкладок сохраняют точки сравнения", async ({ page, context }) => {
  await start(page);
  await expect(page.locator("#save-status")).toHaveText("Сохранено в браузере");
  const second = await context.newPage();
  await start(second);
  await page.locator(".ProseMirror").fill("Версия один");
  await page.keyboard.press("Control+s");
  await expect(page.locator("#save-status")).toHaveText("Сохранено в браузере");
  await second.locator(".ProseMirror").fill("Версия два");
  await expect(second.locator("#book-header")).toContainText("(копия)");
  await expect(second.locator("#save-status")).toHaveText("Есть несохранённые правки");
  await second.evaluate(() => {
    const transaction = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (...args: Parameters<typeof transaction>) {
      if (args[1] === "readwrite") throw new Error("Пробная ошибка записи");
      return transaction.apply(this, args);
    };
  });
  await second.keyboard.press("Control+s");
  await expect(second.locator("#save-status")).toContainText("ошибка записи");
  expect((await storedBook(second)).chapters[0].savedHtml).toBe("<p></p>");
  expect((await storedBook(page)).chapters[0].savedHtml).toContain("Версия один");
});

test("границы логических строк учитывают UTF-16, br, таблицу и пустой абзац", async ({ page }) => {
  await start(page);
  const html =
    "<p>🌙до<em>м</em><br>мост</p><p></p><table><tbody><tr><td><p>мост</p></td></tr></tbody></table><pre><code>и\\nё</code></pre>".replace(
      "\\n",
      "\n",
    );
  await setHtml(page, html);
  const text = "🌙дом\nмост\n\nмост\nи\nё";
  await expect(page.locator("#stats")).toContainText(String(Array.from(text).length) + " зна");
  await page.locator("#find-toggle").click();
  await page.locator("#find-query").fill("мост");
  await expect(page.locator("#find-count")).toHaveText("1 / 2");
  await page.locator("#find-next").click();
  await page.locator("#find-query").press("Escape");
  expect(
    await page.evaluate(() => getSelection()?.anchorNode?.parentElement?.closest("td")?.textContent),
  ).toBe("мост");
});

test("ввод сразу после Ctrl+S сохраняется в автокопии после ручной точки", async ({ page }) => {
  await start(page);
  await setHtml(page, "<p>Первая версия</p>");
  await page.evaluate(() => {
    document.querySelector<HTMLButtonElement>('[data-action="save"]')!.click();
    document.querySelector<HTMLButtonElement>('[data-mode="html"]')!.click();
    const source = document.querySelector<HTMLTextAreaElement>("#source")!;
    source.value = "<p>Следующая версия</p>";
    source.dispatchEvent(new Event("input", { bubbles: true }));
    document.querySelector<HTMLButtonElement>('[data-mode="text"]')!.click();
  });
  await expect(page.locator("#save-status")).toHaveText("Есть несохранённые правки");
  const latest = (await storedBook(page)).chapters[0];
  expect(latest.savedHtml).toBe("<p>Первая версия</p>");
  expect(latest.html).toBe("<p>Следующая версия</p>");
});

test("рисунок из сохранённой редакции переносится в рабочем ZIP и доступен после восстановления", async ({
  page,
}) => {
  await start(page);
  await page
    .locator("#image-input")
    .setInputFiles({
      name: "pic.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0u8AAAAASUVORK5CYII=",
        "base64",
      ),
    });
  await expect(page.locator(".ProseMirror img")).toHaveCount(1);
  await page.keyboard.press("Control+s");
  await expect(page.locator("#save-status")).toHaveText("Сохранено в браузере");
  const saved = (await storedBook(page)).chapters[0].savedHtml;
  await setHtml(page, "<p>Глава без иллюстрации</p>");
  const working = await archive(page);
  expect(Object.keys(working.zip.files).filter((p) => p.endsWith(".png"))).toHaveLength(1);
  const reader = await archive(page, "reader");
  expect(Object.keys(reader.zip.files).filter((p) => p.endsWith(".png"))).toHaveLength(0);
  await page.locator("[data-action=import]").click();
  await page
    .locator("#import-input")
    .setInputFiles({ name: "versions.zip", mimeType: "application/zip", buffer: working.bytes });
  await expect(page.locator("#dialog")).toBeHidden();
  await setHtml(page, saved);
  await expect(page.locator(".ProseMirror img")).toHaveJSProperty("naturalWidth", 1);
});

test("после загрузки рисунка и перевёрстки обе дорожки сохраняют точные позиции", async ({ page }) => {
  await start(page);
  await page
    .locator("#image-input")
    .setInputFiles({
      name: "pic.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0u8AAAAASUVORK5CYII=",
        "base64",
      ),
    });
  await expect(page.locator(".ProseMirror img")).toHaveJSProperty("naturalWidth", 1);
  await page.locator("[data-mode=html]").click();
  const figure = (await page.locator("#source").inputValue()).match(/<figure[\s\S]+?<\/figure>/)![0],
    tail = "<p>Далёкий берег</p>";
  await page.locator("#source").fill(figure + tail + tail);
  await page.locator("[data-mode=text]").click();
  await page.keyboard.press("Control+s");
  await page.locator("#review-toggle").click();
  await page.locator("[data-action=baseline]").click();
  await expect(page.locator("#review-status")).toHaveText("Правок нет");
  await setHtml(page, figure + tail + "<p>Близкий берег</p>");
  await expect(page.locator(".ProseMirror img")).toHaveJSProperty("naturalWidth", 1);
  await page.locator("#find-toggle").click();
  await page.locator("#find-query").fill("берег");
  await expect(page.locator("#find-count")).toHaveText("1 / 2");
  await page.setViewportSize({ width: 390, height: 600 });
  await page.locator("#review-rail button").first().click();
  expect(await page.evaluate(() => getSelection()?.toString())).toBe("Близкий");
  await page.locator("#find-next").click();
  await page.locator("#find-query").press("Escape");
  expect(
    await page.evaluate(() => getSelection()?.anchorNode?.parentElement?.closest("p")?.textContent),
  ).toBe("Близкий берег");
});
